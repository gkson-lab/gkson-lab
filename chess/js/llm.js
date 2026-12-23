/* gk chess: talking to local language models (ollama, or anything with an openai-style api such as lm studio).
   every request goes to a server on this machine; nothing leaves it. */
(function () {
  'use strict';

  // where this file lives, so the bundled model runtime can be found next to it
  var BASE = ((document.currentScript && document.currentScript.src) || '').replace(/js\/llm\.js(\?.*)?$/, '');

  var SERVERS = [
    { kind: 'ollama', name: 'ollama', url: 'http://localhost:11434' },
    { kind: 'openai', name: 'lm studio / openai-compatible', url: 'http://localhost:1234/v1' }
  ];
  var MIN_B = 3.9, MAX_B = 16.9; // "4b to 16b", with room for models that report 3.9b or 16.x b

  // parameter count in billions, from ollama's "8.0B" or from a model name like "qwen2.5-7b-instruct" / "gemma3n:e4b"
  function sizeOf(paramSize, name) {
    var m;
    if (paramSize && (m = String(paramSize).match(/([\d.]+)\s*([BM])/i))) {
      var v = parseFloat(m[1]);
      return m[2].toUpperCase() === 'M' ? v / 1000 : v;
    }
    var n = String(name || '').toLowerCase();
    // mixture-of-experts names like 8x7b don't map to one size
    if (/\d+x\d+(\.\d+)?b/.test(n)) return null;
    m = n.match(/(?:^|[^a-z0-9.])e?(\d+(?:\.\d+)?)b(?![a-z0-9])/);
    return m ? parseFloat(m[1]) : null;
  }
  function inRange(b) { return b !== null && b >= MIN_B && b <= MAX_B; }
  function sizeLabel(b) { return b === null ? 'size unknown' : (Math.round(b * 10) / 10) + 'b'; }

  function trimSlash(u) { return String(u || '').trim().replace(/\/+$/, ''); }

  function request(url, opts, timeoutMs, outer) {
    var ctrl = new AbortController(), timedOut = false;
    var t = setTimeout(function () { timedOut = true; ctrl.abort(); }, timeoutMs);
    var onOuter = function () { ctrl.abort(); };
    if (outer) { if (outer.aborted) ctrl.abort(); else outer.addEventListener('abort', onOuter); }
    opts = opts || {};
    opts.signal = ctrl.signal;
    return fetch(url, opts).then(function (res) {
      return res.text().then(function (body) {
        var data = null;
        try { data = body ? JSON.parse(body) : null; } catch (e) { /* not json */ }
        if (!res.ok) {
          var msg = (data && (data.error && (data.error.message || data.error))) || body.slice(0, 160) || ('http ' + res.status);
          var err = new Error(String(msg)); err.status = res.status; throw err;
        }
        return data;
      });
    }, function (err) {
      if (timedOut) { var e = new Error('no answer within ' + Math.round(timeoutMs / 1000) + 's'); e.timeout = true; throw e; }
      if (err && err.name === 'AbortError') throw err;
      var e2 = new Error('couldn\'t reach it (not running, or it blocks this page: see "how to connect")'); e2.unreachable = true; throw e2;
    }).finally(function () {
      clearTimeout(t);
      if (outer) outer.removeEventListener('abort', onOuter);
    });
  }

  // list the models a server has. resolves { ok, models, error }
  function probe(server) {
    var base = trimSlash(server.url);
    if (server.kind === 'ollama') {
      return request(base + '/api/tags', {}, 4000).then(function (d) {
        var models = ((d && d.models) || []).map(function (m) {
          var b = sizeOf(m.details && m.details.parameter_size, m.name);
          return { id: m.name, size: b, ok: inRange(b), server: server.kind, base: base, family: m.details && m.details.family };
        });
        return { ok: true, models: models };
      }, function (e) { return { ok: false, models: [], error: e.message }; });
    }
    return request(base + '/models', {}, 4000).then(function (d) {
      var models = ((d && d.data) || []).filter(function (m) { return !/embed/i.test(m.id); }).map(function (m) {
        var b = sizeOf(null, m.id);
        return { id: m.id, size: b, ok: b === null || inRange(b), server: server.kind, base: base };
      });
      return { ok: true, models: models };
    }, function (e) { return { ok: false, models: [], error: e.message }; });
  }

  // ---------- built in: models that run inside this browser on the graphics card (webllm + webgpu) ----------
  var B = { lib: null, libLoading: null, gpu: null, engine: null, current: null, queue: Promise.resolve(), onProgress: null };
  function loadLib() {
    if (window.webllm) return Promise.resolve(window.webllm);
    if (B.libLoading) return B.libLoading;
    B.libLoading = new Promise(function (res, rej) {
      var sc = document.createElement('script');
      sc.src = BASE + 'vendor/web-llm/web-llm.js';
      sc.onload = function () { window.webllm ? res(window.webllm) : rej(new Error('the built-in ai runtime didn\'t load')); };
      sc.onerror = function () { B.libLoading = null; rej(new Error('the built-in ai runtime (vendor/web-llm/web-llm.js) is missing')); };
      document.head.appendChild(sc);
    });
    return B.libLoading;
  }
  function gpuInfo() {
    if (B.gpu) return B.gpu;
    B.gpu = (function () {
      if (!navigator.gpu) return Promise.resolve({ ok: false, why: 'this browser has no webgpu. use an up-to-date chrome or edge, or connect ollama / lm studio below' });
      return navigator.gpu.requestAdapter().then(function (ad) {
        if (!ad) return { ok: false, why: 'webgpu is there but no usable graphics card was found' };
        return { ok: true, f16: ad.features && ad.features.has('shader-f16') };
      }, function () { return { ok: false, why: 'webgpu couldn\'t start' }; });
    })();
    return B.gpu;
  }
  function appConfig(lib) {
    // the cache api isn't always there for pages opened from disk; indexeddb is
    return { model_list: lib.prebuiltAppConfig.model_list, cacheBackend: location.protocol === 'file:' ? 'indexeddb' : 'cache' };
  }
  function prettyBuiltin(id) { return id.replace(/-q[04]f(16|32)(_1)?-MLC$/, ''); }
  function probeBuiltin() {
    return gpuInfo().then(function (gpu) {
      if (!gpu.ok) return { ok: false, models: [], error: gpu.why };
      return loadLib().then(function (lib) {
        var quant = gpu.f16 ? 'q4f16_1-MLC' : 'q4f32_1-MLC';
        var list = lib.prebuiltAppConfig.model_list.filter(function (m) {
          if (m.model_type) return false; // embeddings, vision
          if (m.model_id.slice(-quant.length) !== quant) return false; // one build per model; skips the short-context -1k builds
          if (/coder|math/i.test(m.model_id)) return false;
          return inRange(sizeOf(null, m.model_id));
        });
        var cfg = appConfig(lib);
        return Promise.all(list.map(function (m) {
          return lib.hasModelInCache(m.model_id, cfg).catch(function () { return false; }).then(function (cached) {
            return { id: m.model_id, label: prettyBuiltin(m.model_id), size: sizeOf(null, m.model_id), ok: true, server: 'builtin', base: '', vramMB: m.vram_required_MB, cached: !!cached };
          });
        })).then(function (models) { return { ok: true, models: models }; });
      });
    }).catch(function (e) { return { ok: false, models: [], error: e.message }; });
  }
  // one built-in model on the graphics card at a time: asking another model swaps it in
  function builtinEngine(model) {
    var job = B.queue.then(function () {
      if (B.engine && B.current === model) return B.engine;
      return loadLib().then(function (lib) {
        if (!B.engine) {
          B.engine = new lib.MLCEngine({
            appConfig: appConfig(lib),
            initProgressCallback: function (r) { if (B.onProgress) B.onProgress(B.loadingModel, r); }
          });
        }
        B.loadingModel = model; B.current = null;
        return B.engine.reload(model).then(function () { B.current = model; B.loadingModel = null; return B.engine; }, function (e) {
          B.loadingModel = null;
          // a lost device (usually out of graphics memory) needs a fresh engine next time
          B.engine = null;
          var msg = String(e && e.message || e);
          if (/device|memory|oom/i.test(msg)) msg = 'the graphics card ran out of memory loading ' + prettyBuiltin(model) + '. try a smaller model';
          throw new Error(msg);
        });
      });
    });
    B.queue = job.catch(function () {});
    return job;
  }
  function askBuiltin(side, messages, signal, opts) {
    var t0 = performance.now();
    var onAbort = function () { if (B.engine) { try { B.engine.interruptGenerate(); } catch (e) { /* nothing running */ } } };
    if (signal) signal.addEventListener('abort', onAbort);
    var id = side.id || side.model;
    return builtinEngine(id).then(function (engine) {
      if (signal && signal.aborted) { var ab = new Error('aborted'); ab.name = 'AbortError'; throw ab; }
      var req = { messages: messages, temperature: opts.temperature === undefined ? 0.4 : opts.temperature, max_tokens: opts.maxTokens || 512, stream: false };
      // qwen3 thinks out loud by default; for a one-word answer that only costs time
      if (/qwen3/i.test(id)) req.extra_body = { enable_thinking: false };
      return engine.resetChat().then(function () { return engine.chat.completions.create(req); });
    }).then(function (d) {
      if (signal && signal.aborted) { var ab2 = new Error('aborted'); ab2.name = 'AbortError'; throw ab2; }
      var m = (d && d.choices && d.choices[0] && d.choices[0].message) || {};
      return { text: m.content || '', thinking: '', ms: performance.now() - t0 };
    }).finally(function () { if (signal) signal.removeEventListener('abort', onAbort); });
  }

  // one chat turn. resolves { text, thinking, ms }
  function ask(side, messages, signal, opts) {
    opts = opts || {};
    if (side.server === 'builtin') return askBuiltin(side, messages, signal, opts);
    var t0 = performance.now();
    var timeout = opts.timeoutMs || 180000;
    var maxTokens = opts.maxTokens || 1536;
    var temperature = opts.temperature === undefined ? 0.4 : opts.temperature;
    var p;
    if (side.server === 'ollama') {
      p = request(side.base + '/api/chat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: side.model, messages: messages, stream: false, keep_alive: '15m', options: { temperature: temperature, num_predict: maxTokens } })
      }, timeout, signal).then(function (d) {
        var m = (d && d.message) || {};
        return { text: m.content || '', thinking: m.thinking || '' };
      });
    } else {
      p = request(side.base + '/chat/completions', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: side.model, messages: messages, temperature: temperature, max_tokens: maxTokens, stream: false })
      }, timeout, signal).then(function (d) {
        var m = (d && d.choices && d.choices[0] && d.choices[0].message) || {};
        return { text: m.content || '', thinking: m.reasoning_content || m.reasoning || '' };
      });
    }
    return p.then(function (r) { r.ms = performance.now() - t0; return r; });
  }

  // ---------- prompt ----------
  function buildMessages(o) {
    var color = o.color === 'w' ? 'white' : 'black';
    var sys = 'You are playing a game of chess as ' + color + '. When it is your turn, reply with exactly one legal move ' +
      'in standard algebraic notation (SAN), for example e4, Nf3, exd5, O-O, e8=Q. Reply with the move only, no explanation.';
    if (o.rules === 'any') sys += ' In this game illegal moves are allowed too: whatever move you write gets played if the piece exists.';
    if (o.rules === 'anarchy') {
      var cs = o.costs || {};
      sys += ' This is full anarchy chess: illegal moves are allowed and get played. Instead of moving, you may summon one of your own pieces ' +
        'onto any empty square using drop notation, for example N@f5 or Q@d4 (pawns only on your own half of the board). Summon costs in points: pawn ' + cs.P + ', knight ' + cs.N +
        ', bishop ' + cs.B + ', rook ' + cs.R + ', queen ' + cs.Q + '. Random events may change the board between turns. Pieces only leave the board when captured.';
    }
    var user = (o.pgn ? 'The game so far: ' + o.pgn + '\n' : 'The game is just starting.\n') +
      'Current position (FEN): ' + o.fen + '\n' +
      'You are ' + color + ' and it is your move.' + (o.inCheck ? ' You are in check.' : '') + '\n' +
      (o.showLegal ? 'Your legal moves: ' + o.legalSan.join(', ') + '\n' : '') +
      (o.rules === 'anarchy' ? 'You have ' + o.points + ' summon points.\n' : '') +
      'Your move:';
    return [{ role: 'system', content: sys }, { role: 'user', content: user }];
  }
  function retryNote(said, legalSan, showLegal) {
    return (said ? '"' + said + '" is not a legal move in this position.' : 'I could not find a move in that reply.') +
      (showLegal ? ' Choose one of: ' + legalSan.join(', ') + '.' : '') + ' Reply with one legal move in SAN only.';
  }

  // ---------- reading the reply ----------
  function stripThinking(text) {
    var t = String(text || '');
    t = t.replace(/<think>[\s\S]*?<\/think>/gi, '');
    var close = t.toLowerCase().lastIndexOf('</think>');
    if (close >= 0) t = t.slice(close + 8);
    if (/<think>/i.test(t)) t = ''; // ran out of room while still thinking
    return t.trim();
  }
  function norm(s) {
    return String(s).replace(/[+#!?]+$/g, '').replace(/e\.?p\.?$/i, '').replace(/0/g, 'O').replace(/=/g, '').replace(/[\s.]+$/, '');
  }
  var TOKEN = /(O-O-O|O-O|0-0-0|0-0|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=?[QRBNqrbn])?|[a-h][1-8][a-h][1-8][qrbn]?)[+#]?/g;

  // legal: [{ san, uci }]. returns { uci, san } or null
  function parseMove(reply, legal) {
    var text = stripThinking(reply);
    if (!text) return null;
    var bySan = {}, byUci = {}, byLower = {};
    legal.forEach(function (l) {
      bySan[norm(l.san)] = l; byUci[l.uci] = l;
      var k = norm(l.san).toLowerCase();
      byLower[k] = byLower[k] === undefined ? l : null; // null when ambiguous (bxc3 vs Bxc3)
    });
    var lookup = function (tok) {
      var n = norm(tok);
      if (bySan[n]) return bySan[n];
      if (byUci[tok.toLowerCase()]) return byUci[tok.toLowerCase()];
      if (byUci[tok.toLowerCase() + 'q']) return byUci[tok.toLowerCase() + 'q'];
      var low = byLower[n.toLowerCase()];
      return low || null;
    };
    // the whole reply is the move
    var whole = text.replace(/^[\s*`"'\u201c\u201d]+|[\s*`"'\u201c\u201d.!]+$/g, '').replace(/^\d+\.+\s*/, '');
    var hit = lookup(whole);
    if (hit) return hit;
    // "move: Nf3", "I play Nf3"
    var marker = /(?:my move|best move|move|play|answer)\s*(?:is|:)?\s*[*`"'\u201c]*([A-Za-z0-9=+#-]{2,7})/gi, m, last = null;
    while ((m = marker.exec(text))) { var l = lookup(m[1]); if (l) last = l; }
    if (last) return last;
    // otherwise the first legal-looking move in the text
    TOKEN.lastIndex = 0;
    while ((m = TOKEN.exec(text))) { var x = lookup(m[0]); if (x) return x; }
    return null;
  }
  // "anything goes" rules: a legal move if the reply has one, otherwise the first move-shaped thing in it that can
  // physically be played (resolve(token) -> forced move or null). returns { legal } or { forced, token } or null
  function parseAny(reply, legal, resolve) {
    var l = parseMove(reply, legal);
    if (l) return { legal: l };
    var text = stripThinking(reply);
    if (!text) return null;
    var toks = [];
    var whole = text.replace(/^[\s*`"'\u201c\u201d]+|[\s*`"'\u201c\u201d.!]+$/g, '').replace(/^\d+\.+\s*/, '');
    toks.push(whole);
    var marker = /(?:my move|best move|move|play|answer)\s*(?:is|:)?\s*[*`"'\u201c]*([A-Za-z0-9=+#-]{2,7})/gi, m, marks = [];
    while ((m = marker.exec(text))) marks.push(m[1]);
    toks = toks.concat(marks.reverse());
    TOKEN.lastIndex = 0;
    while ((m = TOKEN.exec(text))) toks.push(m[0]);
    for (var i = 0; i < toks.length; i++) {
      var f = resolve(toks[i]);
      if (f) return { forced: f, token: toks[i] };
    }
    return null;
  }

  // full anarchy: "N@f5", or "summon a knight on f5". returns { piece: 'N', sq: 'f5' } or null
  function parseSummon(reply) {
    var text = stripThinking(reply);
    if (!text) return null;
    var m = text.match(/(^|[^A-Za-z])([PNBRQ])\s*@\s*([a-h][1-8])(?![0-9])/);
    if (m) return { piece: m[2], sq: m[3] };
    m = text.match(/summon(?:s|ing)?\s+(?:a|an|my)?\s*(pawn|knight|bishop|rook|queen)\s+(?:on|at|to|onto)\s+([a-h][1-8])/i);
    if (m) return { piece: { pawn: 'P', knight: 'N', bishop: 'B', rook: 'R', queen: 'Q' }[m[1].toLowerCase()], sq: m[2].toLowerCase() };
    return null;
  }

  // what the model seemed to say, for the log
  function said(reply) {
    var text = stripThinking(reply);
    if (!text) return '';
    TOKEN.lastIndex = 0;
    var m = TOKEN.exec(text);
    return m ? m[0] : text.slice(0, 24);
  }

  window.GKLLM = {
    SERVERS: SERVERS, MIN_B: MIN_B, MAX_B: MAX_B, sizeOf: sizeOf, inRange: inRange, sizeLabel: sizeLabel,
    probe: probe, probeBuiltin: probeBuiltin, prettyBuiltin: prettyBuiltin, builtin: B, ask: ask, buildMessages: buildMessages, retryNote: retryNote,
    parseMove: parseMove, parseAny: parseAny, parseSummon: parseSummon, said: said, stripThinking: stripThinking
  };
})();
