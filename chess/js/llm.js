/* gk chess: talking to local language models (ollama, or anything with an openai-style api such as lm studio).
   every request goes to a server on this machine; nothing leaves it. */
(function () {
  'use strict';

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

  // one chat turn. resolves { text, thinking, ms }
  function ask(side, messages, signal, opts) {
    opts = opts || {};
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
    var user = (o.pgn ? 'The game so far: ' + o.pgn + '\n' : 'The game is just starting.\n') +
      'Current position (FEN): ' + o.fen + '\n' +
      'You are ' + color + ' and it is your move.' + (o.inCheck ? ' You are in check.' : '') + '\n' +
      (o.showLegal ? 'Your legal moves: ' + o.legalSan.join(', ') + '\n' : '') +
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
    probe: probe, ask: ask, buildMessages: buildMessages, retryNote: retryNote,
    parseMove: parseMove, parseAny: parseAny, said: said, stripThinking: stripThinking
  };
})();
