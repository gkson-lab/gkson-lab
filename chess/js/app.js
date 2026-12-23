/* gk chess: the page. rules + engine live in core.js; two workers run it off the main thread
   (one plays, one grades). everything stays on this machine. */
(function () {
  'use strict';

  var C = window.GKChessCore(false);
  var $ = function (s) { return document.querySelector(s); };
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  // ---------- categories ----------
  var ORDER = ['brilliant', 'great', 'tricky', 'best', 'excellent', 'good', 'book', 'forced', 'inaccuracy', 'mistake', 'miss', 'blunder'];
  var INFO = {
    brilliant: { def: 'a sacrifice that works. it hands over material on purpose and is still the best move, or within 2% win chance of it.' },
    great: { def: 'the only good move. it is the best move and every other option is at least 12% win chance worse.' },
    tricky: { def: 'sets a trap. it costs you 5% win chance or less, and their most tempting reply (the one that looks like it wins something) is a real mistake.' },
    best: { def: 'the engine\'s top choice in this position.' },
    excellent: { def: 'nearly the best. loses 2% win chance or less.' },
    good: { def: 'fine. loses between 2% and 5% win chance.' },
    book: { def: 'a known opening move from the book.' },
    forced: { def: 'the only legal move.' },
    inaccuracy: { def: 'a small slip. loses 5% to 10% win chance.' },
    mistake: { def: 'a real error. loses 10% to 20% win chance.' },
    miss: { def: 'lets a big chance go. the best move would have you winning (75%+), this one throws away 10% or more of that but you are not losing.' },
    blunder: { def: 'a big error. loses more than 20% win chance, often the game.' }
  };
  // grades for moves played under "anything goes" rules (local ai games only)
  var ILL = C.ILLEGAL;
  INFO.rilliant = { def: 'an illegal move that works: it ends up 10% win chance or more better than the best legal move.' };
  INFO['i-tricky'] = { def: 'an illegal move that sneaks an edge: 2% to 10% better than the best legal move.' };
  INFO['i-good'] = { def: 'an illegal move that changes little: between 5% worse and 2% better than the best legal move.' };
  INFO['i-mistake'] = { def: 'an illegal move that backfires: 5% to 20% worse than the best legal move.' };
  INFO['i-blunder'] = { def: 'an illegal move that backfires badly: more than 20% worse than the best legal move.' };
  INFO['friendly-fire'] = { def: 'an illegal move that takes one of its own pieces.' };
  INFO.regicide = { def: 'takes the king. only possible after an illegal move left a king hanging, and it ends the game.' };
  function isIll(cat) { return ILL.indexOf(cat) >= 0; }
  var NAG = { brilliant: 3, great: 1, tricky: 5, inaccuracy: 6, mistake: 2, miss: 2, blunder: 4 };

  function gtext(s, size) { return '<text class="g-text" x="12" y="12.6" text-anchor="middle" dominant-baseline="middle" font-size="' + size + '">' + s + '</text>'; }
  var GLYPH = {
    brilliant: gtext('!!', 11), great: gtext('!', 15), tricky: gtext('!?', 11), inaccuracy: gtext('?!', 11),
    mistake: gtext('?', 15), blunder: gtext('??', 11),
    best: '<path class="g-fill" d="M12 4.4l2.25 4.7 5.1.62-3.75 3.5 1 5.08L12 15.8l-4.6 2.5 1-5.08-3.75-3.5 5.1-.62z"/>',
    excellent: '<path class="g-fill" d="M6.6 11h2.6v7.8H6.6zM10.4 18.8V11.2l3-4.9c1-.2 1.9.6 1.7 1.6l-.6 2.9h3.1c1.1 0 1.8 1 1.6 2l-1.1 4.6c-.2 .9-1 1.4-1.9 1.4z"/>',
    good: '<path class="g-stroke" d="M7 12.4l3.3 3.3 6.9-7.1"/>',
    book: '<path class="g-fill" d="M5.2 6.9c2.4-.9 4.6-.7 6.2.7v10.9c-1.6-1.2-3.8-1.4-6.2-.7zM18.8 6.9c-2.4-.9-4.6-.7-6.2.7v10.9c1.6-1.2 3.8-1.4 6.2-.7z"/>',
    forced: '<path class="g-stroke" d="M6.5 12h10M12.8 7.6l4.4 4.4-4.4 4.4"/>',
    miss: '<path class="g-stroke" d="M8.2 8.2l7.6 7.6M15.8 8.2l-7.6 7.6"/>',
    rilliant: gtext('!!', 9), 'i-tricky': gtext('!?', 9), 'i-good': gtext('i', 11), 'i-mistake': gtext('?', 12), 'i-blunder': gtext('??', 9),
    'friendly-fire': '<circle class="g-stroke" cx="12" cy="12" r="4.6" style="stroke-width:2"/><path class="g-stroke" style="stroke-width:2" d="M12 5.2v3M12 15.8v3M5.2 12h3M15.8 12h3"/>',
    regicide: '<path class="g-fill" d="M6.6 16.2h10.8l1-6.9-3.4 2.6L12 7.1 9 11.9 5.6 9.3z"/>'
  };
  function badge(cat, cls) {
    if (isIll(cat)) {
      return '<span class="badge ill b-' + cat + ' ' + (cls || '') + '" role="img" aria-label="' + cat + ' (illegal)"><svg viewBox="0 0 24 24" aria-hidden="true"><polygon class="d-bg" points="12,0.9 23.1,12 12,23.1 0.9,12"/>' + GLYPH[cat] + '</svg></span>';
    }
    return '<span class="badge b-' + cat + ' ' + (cls || '') + '" role="img" aria-label="' + cat + '"><svg viewBox="0 0 24 24" aria-hidden="true">' + GLYPH[cat] + '</svg></span>';
  }
  function pendingBadge(cls) {
    return '<span class="badge pending ' + (cls || '') + '" role="img" aria-label="grading"><svg viewBox="0 0 24 24" aria-hidden="true">' + gtext('...', 9) + '</svg></span>';
  }
  function catColor(cat) { return getComputedStyle(document.documentElement).getPropertyValue('--c-' + cat).trim(); }

  // ---------- storage ----------
  function load(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function store(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }

  // ---------- state ----------
  var S = {
    game: null, live: null, view: 0, selected: -1, flipped: false,
    every: false, catFilter: null, preview: null, pinned: null, hint: null,
    analyses: [], thinking: false, engineError: null, anaError: null,
    animate: null, settings: load('gkchess-settings', { elo: 1200, color: 'w', depth: 1500, every: false }),
    aiPaused: false, aiError: null, aiLog: [], aiStart: 0
  };

  // ---------- workers ----------
  function Runner(name) { this.name = name; this.seq = 0; this.pending = {}; this.fallback = null; this.spawn(); }
  Runner.prototype.spawn = function () {
    var self = this;
    this.w = null; this.alive = false;
    try {
      var src = '(' + window.GKChessCore.toString() + ')(true);';
      var url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
      this.w = new Worker(url);
      this.w.onmessage = function (e) {
        self.alive = true;
        var d = e.data, p = self.pending[d.id];
        if (!p) return;
        if (d.partial) { if (p.onPartial) p.onPartial(d.result); return; }
        delete self.pending[d.id];
        if (d.ok) p.resolve(d.result); else p.reject(new Error(d.error));
      };
      this.w.onerror = function (e) {
        e.preventDefault();
        // a worker that never answered: fall back to the page thread and replay what was waiting
        if (!self.alive) {
          self.w = null;
          self.useFallback();
          var ps = self.pending; self.pending = {};
          Object.keys(ps).forEach(function (id) { self.runFallback(ps[id].msg).then(ps[id].resolve, ps[id].reject); });
        } else {
          Object.keys(self.pending).forEach(function (id) { self.pending[id].reject(new Error(e.message || 'worker crashed')); });
          self.pending = {};
          self.kill();
        }
      };
    } catch (err) {
      this.w = null; this.useFallback();
    }
  };
  Runner.prototype.useFallback = function () { if (!this.fallback) this.fallback = window.GKChessCore(false); };
  Runner.prototype.runFallback = function (msg) {
    var fb = this.fallback;
    return new Promise(function (res, rej) {
      setTimeout(function () {
        try {
          if (msg.cmd === 'think') res(fb.think(msg.startFen, msg.moves, msg.elo, msg.style, Math.min(msg.styleMs || 900, 900)));
          else res(fb.analyze(msg.startFen, msg.moves, Math.min(msg.timeMs, 900), msg.lastMove));
        } catch (e) { rej(e); }
      }, 30);
    });
  };
  Runner.prototype.run = function (msg, onPartial) {
    var self = this;
    if (!this.w) return this.runFallback(msg);
    return new Promise(function (resolve, reject) {
      var id = ++self.seq;
      msg.id = id;
      self.pending[id] = { resolve: resolve, reject: reject, msg: msg, onPartial: onPartial };
      self.w.postMessage(msg);
    });
  };
  Runner.prototype.kill = function () {
    var ps = this.pending; this.pending = {};
    Object.keys(ps).forEach(function (id) { var e = new Error('stale'); e.stale = true; ps[id].reject(e); });
    if (this.w) { this.w.terminate(); this.spawn(); }
  };
  Runner.prototype.busy = function () { return Object.keys(this.pending).length > 0; };

  var engine = new Runner('engine');
  // two graders when the machine has the cores for it: one keeps up with the game, one pre-grades
  var graders = [new Runner('grader 1')];
  if ((navigator.hardwareConcurrency || 2) >= 4) graders.push(new Runner('grader 2'));
  var inflight = {};
  function killGraders() { inflight = {}; graders.forEach(function (g) { g.kill(); }); }

  // ---------- game helpers ----------
  // history tokens for the core: the move, plus any event that happened right after it
  function uciList(n) { return S.game.moves.slice(0, n === undefined ? S.game.moves.length : n).map(function (m) { return m.uci + (m.ev ? '|' + m.ev.code : ''); }); }
  function prefixKey(ply) { return S.game.id + '|' + uciList(ply).join(' '); }
  function haveAnalysis(ply) { var a = S.analyses[ply]; return !!(a && a.key === prefixKey(ply)); }
  function analysisAt(ply) { return haveAnalysis(ply) ? S.analyses[ply].data : null; }
  function isOver() { return S.game && S.game.result !== '*'; }
  function turn() { return S.live.side === 0 ? 'w' : 'b'; }
  function isAI(g) { return !!(g && g.mode === 'ai'); } // ai vs ai: nobody human at the board
  function hasAI(g) { return !!(g && (g.mode === 'ai' || g.mode === 'vsai')); }
  function aiSide(g, c) { return !!g && (g.mode === 'ai' || (g.mode === 'vsai' && c !== g.player)); }
  function rulesOf(g) { return (g && (g.rules || g.aiRules)) || 'legal'; }
  function anything(g) { var r = rulesOf(g); return r === 'any' || r === 'anarchy'; } // illegal moves allowed
  function anarchy(g) { return rulesOf(g) === 'anarchy'; }
  var SUMMON_TYPES = { P: 1, N: 2, B: 3, R: 4, Q: 5 };
  var PIECE_WORD = ['', 'pawn', 'knight', 'bishop', 'rook', 'queen', 'king'];
  // summon points for a colour after the first `upto` moves: start with some, +1 per move made, minus summons, plus rain
  function pointsAt(g, upto, color) {
    var pts = C.START_POINTS;
    for (var i = 0; i < upto && i < g.moves.length; i++) {
      var m = g.moves[i];
      if (m.color === color) pts += m.kind === 'summon' ? -C.SUMMON_COST[SUMMON_TYPES[m.uci[1]]] : 1;
      if (m.ev && m.ev.points) pts += m.ev.points;
    }
    return pts;
  }
  function playersTurn() { return S.game && !isAI(S.game) && !isOver() && turn() === S.game.player; }
  function atLive() { return S.view === S.game.moves.length; }
  function canPlay() { return playersTurn() && atLive() && !S.thinking; }

  var viewCache = { key: null, pos: null };
  function viewPos() {
    var k = prefixKey(S.view);
    if (viewCache.key !== k) { viewCache.key = k; viewCache.pos = C.buildPos(S.game.startFen, uciList(S.view)); }
    return viewCache.pos;
  }

  function fmtEval(cp, mate) {
    if (mate) return (mate > 0 ? 'M' : '-M') + Math.abs(mate);
    var v = cp / 100;
    return (v > 0 ? '+' : v < 0 ? '-' : '') + Math.abs(v).toFixed(1);
  }
  function pct(x) { return Math.round(x * 100) + '%'; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function engineName() { return 'gk engine'; }
  var STYLE_NAME = {
    brilliant: 'brilliants only', great: 'great moves only', tricky: 'tricky moves only', best: 'best moves only',
    excellent: 'excellent moves only', good: 'good moves only', inaccuracy: 'inaccuracies only',
    mistake: 'mistakes only', miss: 'misses only', blunder: 'blunders only'
  };
  var STYLES = ['brilliant', 'great', 'tricky', 'best', 'excellent', 'good', 'inaccuracy', 'mistake', 'miss', 'blunder'];
  // what to show for the engine's setting: its elo, or the one grade it plays
  function engineSetting(g) { return g.style ? STYLE_NAME[g.style] : String(g.elo); }
  // who is playing a colour, as plain text
  function sideName(g, c) {
    if (aiSide(g, c)) return g.ai[c].model;
    return c === g.player ? 'you' : engineName() + ' (' + engineSetting(g) + ')';
  }
  function moverName(g, mv) {
    if (mv.by === 'ai') return g.ai && g.ai[mv.color] ? g.ai[mv.color].model : colorName(mv.color);
    return mv.by === 'you' ? 'you' : 'the engine';
  }
  // the two columns for reviews and exports: you vs engine, or white model vs black model
  function sides(g) {
    if (isAI(g)) return { a: 'w', b: 'b', aName: g.ai.w.model, bName: g.ai.b.model, aShort: 'white', bShort: 'black' };
    var you = g.player, eng = you === 'w' ? 'b' : 'w';
    if (g.mode === 'vsai') return { a: you, b: eng, aName: 'you', bName: g.ai[eng].model, aShort: 'you', bShort: 'ai' };
    return { a: you, b: eng, aName: 'you', bName: engineName(), aShort: 'you', bShort: 'engine' };
  }
  function aiRulesName(g) { return anarchy(g) ? 'full anarchy' : anything(g) ? 'anything goes' : 'legal only'; }
  function colorName(c) { return c === 'w' ? 'white' : 'black'; }

  // ---------- new game / restore ----------
  function newGame(opts) {
    engine.kill(); killGraders();
    var player = opts.color === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : opts.color;
    S.game = {
      id: 'g' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36),
      startFen: C.START_FEN, player: player, elo: opts.elo, depth: opts.depth, style: opts.style || null,
      startedAt: new Date().toISOString(), endedAt: null, result: '*', reason: '', hints: 0, moves: []
    };
    S.live = C.buildPos(S.game.startFen, []);
    S.analyses = []; S.view = 0; S.selected = -1; S.flipped = player === 'b';
    S.hint = null; S.preview = null; S.pinned = null; S.catFilter = null;
    S.thinking = false; S.engineError = null; S.anaError = null;
    S.aiPaused = false; S.aiError = null; S.aiLog = [];
    S.game.mode = opts.mode || 'engine';
    S.game.rules = opts.rules || 'legal';
    if (S.game.rules === 'anarchy') S.game.events = opts.events || 0.2;
    if (opts.mode === 'ai' || opts.mode === 'vsai') {
      S.game.ai = opts.ai; S.game.aiShowLegal = opts.aiShowLegal; S.game.aiDelay = opts.aiDelay || 0;
      if (opts.mode === 'ai') { S.game.player = null; S.flipped = false; }
      else {
        // you vs ai: the ai takes whichever colour you didn't
        var aiCol = player === 'w' ? 'b' : 'w', one = opts.ai.w || opts.ai.b;
        S.game.ai = {}; S.game.ai[aiCol] = one;
      }
    }
    selectTab('moves');
    save(); render(); pump();
    nextTurn();
  }

  // whoever moves next: the engine, a local ai, or nobody (your turn / game over)
  function nextTurn() {
    if (!S.game || isOver()) return;
    if (hasAI(S.game)) { if (aiSide(S.game, turn())) aiTurn(); }
    else if (!playersTurn()) engineMove();
  }

  function restore() {
    var g = load('gkchess-current', null);
    if (!g || !g.moves || !g.id) return false;
    try {
      S.game = g;
      S.live = C.buildPos(g.startFen, uciList());
    } catch (e) { S.game = null; return false; }
    S.view = g.moves.length; S.flipped = g.player === 'b';
    // a local ai game comes back paused: nothing should start asking servers by itself on page load
    if (hasAI(g) && !isOver() && aiSide(g, turn())) S.aiPaused = true;
    render(); pump();
    nextTurn();
    return true;
  }

  function save() {
    if (!S.game) return;
    store('gkchess-current', S.game);
    if (isOver()) upsertHistory();
  }

  // ---------- moves ----------
  function applyMove(uci, by, dragged, extra) {
    var pos = S.live, color = turn(), rec;
    var wasLive = atLive();
    if (uci[0] === '@') {
      // full anarchy: a summon onto an empty square, which uses the turn
      var st = SUMMON_TYPES[uci[1]], ssq = C.nameSq(uci.slice(2, 4));
      if (!st || !pos.canSummon(st, ssq) || pointsAt(S.game, S.game.moves.length, color) < C.SUMMON_COST[st]) return false;
      pos.summon(st, ssq);
      rec = { uci: uci, san: uci[1] + '@' + uci.slice(2, 4), color: color, by: by, cls: null, illegal: true, kind: 'summon' };
    } else if (uci[0] === '!') {
      // anything goes: an illegal move, played as is
      var u = uci.slice(1), from = C.nameSq(u.slice(0, 2)), to = C.nameSq(u.slice(2, 4));
      var target = pos.b[to];
      var name = pos.longName(from, to, u[4] ? ' pnbrqk'.indexOf(u[4]) : 0);
      pos.forceUci(u);
      rec = { uci: uci, san: name, color: color, by: by, cls: null, illegal: true,
        ownCapture: !!target && ((target >> 3) === (color === 'w' ? 0 : 1)), kingCapture: (target & 7) === 6 };
    } else {
      var m = pos.findUci(uci);
      if (!m) return false;
      var kingTarget = (pos.b[(m >> 7) & 127] & 7) === 6;
      var san = kingTarget ? pos.longName(m & 127, (m >> 7) & 127, 0) : pos.san(m, pos.legalMoves());
      pos.make(m);
      rec = { uci: C.moveUci(m), san: san, color: color, by: by, cls: null };
      if (kingTarget) rec.kingCapture = true;
    }
    if (extra) rec.ai = extra;
    S.game.moves.push(rec);
    maybeEvent(rec);
    S.animate = dragged || reduceMotion.matches ? null : { uci: rec.uci.replace('!', ''), ply: S.game.moves.length };
    // in an ai game, don't drag someone who is looking back at an older move to the new one
    if (isAI(S.game) && !wasLive) {
      S.animate = null;
      checkEnd(); save(); render(); pump(); nextTurn();
      return true;
    }
    S.view = S.game.moves.length;
    // the position was usually graded while it was being thought about, so the grade is ready now
    if (haveAnalysis(S.view - 1)) { grade(S.view - 1); if (S.game.moves[S.view - 1].cls) S.popPly = S.view; }
    S.selected = -1; S.hint = null; S.preview = null; S.pinned = null; S.catFilter = null;
    checkEnd();
    save(); render(); pump();
    nextTurn();
    return true;
  }

  // full anarchy: after a move, sometimes something happens. never twice in a row, never in the first couple of moves
  function maybeEvent(rec) {
    var g = S.game, n = g.moves.length;
    if (!anarchy(g) || n < 4 || !S.live.hasKings()) return;
    var prev = g.moves[n - 2];
    if (prev && prev.ev) return;
    if (Math.random() >= (g.events || 0.2)) return;
    var ev = C.rollEvent(S.live);
    if (!ev) return;
    S.live.applyEdits(ev.edits, false);
    rec.ev = { code: ev.code, id: ev.id, name: ev.name, text: ev.text, points: ev.points || 0 };
    logAI(null, '<span class="evn">' + esc(ev.name) + '</span> ' + esc(ev.text));
  }

  function checkEnd() {
    var pos = S.live;
    if (!pos.hasKings()) {
      // a king was taken (only possible after an illegal move)
      endGame(pos.side === 0 ? '0-1' : '1-0', 'king captured');
      return;
    }
    var legal = pos.legalMoves();
    if (!legal.length) {
      if (pos.inCheck()) endGame(pos.side === 0 ? '0-1' : '1-0', 'checkmate');
      else endGame('1/2-1/2', 'stalemate');
    } else if (pos.half >= 100) endGame('1/2-1/2', 'fifty-move rule');
    else if (pos.isRepetition(2)) endGame('1/2-1/2', 'repetition');
    else if (pos.insufficient()) endGame('1/2-1/2', 'not enough material');
  }

  function endGame(result, reason) {
    S.game.result = result; S.game.reason = reason; S.game.endedAt = new Date().toISOString();
    if (S.thinking) { engine.kill(); S.thinking = false; }
    engineToken++;
    stopAI();
    save();
  }

  var engineToken = 0;
  function engineMove() {
    if (!S.game || isOver() || playersTurn()) return;
    S.thinking = true; S.engineError = null; render();
    var token = ++engineToken, t0 = performance.now();
    var ply = S.game.moves.length, key = prefixKey(ply);
    var anarchyInfo = anarchy(S.game) ? { points: pointsAt(S.game, ply, turn()) } : null;
    engine.run({ cmd: 'think', startFen: S.game.startFen, moves: uciList(), elo: S.game.elo, style: S.game.style || null, styleMs: S.game.depth || 1500, anarchy: anarchyInfo }).then(function (r) {
      var wait = Math.max(0, 420 - (performance.now() - t0));
      setTimeout(function () {
        if (token !== engineToken) return;
        S.thinking = false;
        // in a style mode the engine graded every move to choose one, so its own move's grade comes with it
        if (r && r.analysis && key === prefixKey(ply)) S.analyses[ply] = { key: key, data: r.analysis, final: true };
        if (!r || !r.uci || !applyMove(r.uci, 'engine')) { S.engineError = 'it came back without a legal move'; render(); }
      }, wait);
    }).catch(function (err) {
      if (err && err.stale) return;
      if (token !== engineToken) return;
      S.thinking = false; S.engineError = err && err.message || 'unknown error'; render();
    });
  }

  // ---------- local ai vs local ai ----------
  var aiToken = 0, aiCtrl = null, aiTick = null;
  function stopAI() {
    aiToken++;
    if (aiCtrl) { aiCtrl.abort(); aiCtrl = null; }
    if (aiTick) { clearInterval(aiTick); aiTick = null; }
  }
  function logAI(color, html) {
    S.aiLog.push({ color: color, html: html });
    if (S.aiLog.length > 8) S.aiLog.shift();
  }
  function aiTurn() {
    var g = S.game;
    if (!hasAI(g) || !aiSide(g, turn()) || isOver() || S.aiPaused || S.thinking) return;
    var color = turn(), side = g.ai[color], pos = S.live, token = ++aiToken;
    var lm = pos.legalMoves();
    var legal = lm.map(function (m) { return { uci: C.moveUci(m), san: (pos.b[(m >> 7) & 127] & 7) === 6 ? pos.longName(m & 127, (m >> 7) & 127, 0) : pos.san(m, lm) }; });
    var legalSan = legal.map(function (l) { return l.san; });
    var anyRules = anything(g);
    var pgn = '';
    g.moves.forEach(function (m, i) { pgn += (i % 2 === 0 ? (i / 2 + 1) + '. ' : '') + m.san + ' '; });
    var myPts = anarchy(g) ? pointsAt(g, g.moves.length, color) : 0;
    var messages = window.GKLLM.buildMessages({ color: color, pgn: pgn.trim(), fen: pos.fen(), legalSan: legalSan, showLegal: g.aiShowLegal, inCheck: pos.inCheck(),
      rules: rulesOf(g), points: myPts, costs: { P: C.SUMMON_COST[1], N: C.SUMMON_COST[2], B: C.SUMMON_COST[3], R: C.SUMMON_COST[4], Q: C.SUMMON_COST[5] } });
    var info = { model: side.model, tries: 0, bad: [], fallback: false, reply: '', ms: 0 };
    S.thinking = true; S.aiError = null; S.aiStart = performance.now();
    aiCtrl = new AbortController();
    var signal = aiCtrl.signal;
    if (aiTick) clearInterval(aiTick);
    aiTick = setInterval(function () { if (S.thinking) renderStatus(); }, 1000);
    render();
    var who = '<span class="who">' + esc(side.model) + '</span>';
    var resolve = function (tok) { return pos.resolveForced(tok); };
    var finish = function (uci) {
      var wait = Math.max(0, (g.aiDelay || 0) - (performance.now() - S.aiStart));
      setTimeout(function () {
        if (token !== aiToken) return;
        S.thinking = false;
        if (aiTick) { clearInterval(aiTick); aiTick = null; }
        applyMove(uci, 'ai', false, info);
      }, wait);
    };
    if (side.server === 'builtin') {
      window.GKLLM.builtin.onProgress = function (model, r) {
        if (token !== aiToken) return;
        S.aiLoad = { model: model, p: r.progress || 0 };
        renderStatus();
      };
    }
    (function attempt() {
      info.tries++;
      window.GKLLM.ask(side, messages, signal, { maxTokens: 1536 }).then(function (r) {
        if (token !== aiToken) return;
        S.aiLoad = null;
        info.ms += r.ms; info.reply = window.GKLLM.stripThinking(r.text).slice(0, 300);
        if (anarchy(g)) {
          var dr = window.GKLLM.parseSummon(r.text);
          if (dr) {
            var dsq = C.nameSq(dr.sq), dt = SUMMON_TYPES[dr.piece];
            if (pos.canSummon(dt, dsq) && myPts >= C.SUMMON_COST[dt]) {
              logAI(color, who + ' <q>' + esc(dr.piece + '@' + dr.sq) + '</q> ' + (r.ms / 1000).toFixed(1) + 's <span class="evn">summons a ' + PIECE_WORD[dt] + '</span>');
              finish('@' + dr.piece + dr.sq);
              return;
            }
          }
        }
        var got = anyRules ? window.GKLLM.parseAny(r.text, legal, resolve) : (function () { var l = window.GKLLM.parseMove(r.text, legal); return l ? { legal: l } : null; })();
        var secs = (r.ms / 1000).toFixed(1) + 's';
        if (got && got.legal) {
          logAI(color, who + ' <q>' + esc(info.reply.slice(0, 60) || got.legal.san) + '</q> ' + secs);
          finish(got.legal.uci);
          return;
        }
        if (got && got.forced) {
          logAI(color, who + ' <q>' + esc(got.token) + '</q> ' + secs + ' <span class="ill">illegal, played anyway</span>');
          info.illegalToken = got.token;
          finish('!' + got.forced.uci);
          return;
        }
        var saidTxt = window.GKLLM.said(r.text);
        info.bad.push(saidTxt || '(nothing)');
        if (info.tries < 3) {
          logAI(color, who + ' <q>' + esc(saidTxt || '(no move in its answer)') + '</q> ' + secs + ' <span class="bad">' + (anyRules ? 'can\'t be played' : 'not legal') + ', asking again (' + (info.tries + 1) + '/3)</span>');
          messages = messages.concat([{ role: 'assistant', content: r.text || '(empty)' }, { role: 'user', content: window.GKLLM.retryNote(saidTxt, legalSan, g.aiShowLegal) }]);
          render();
          attempt();
          return;
        }
        info.fallback = true;
        var pick = legal[Math.floor(Math.random() * legal.length)];
        logAI(color, who + ' <q>' + esc(saidTxt || '(no move)') + '</q> <span class="bad">3 bad answers, played a random legal move: ' + esc(pick.san) + '</span>');
        finish(pick.uci);
      }).catch(function (err) {
        if (token !== aiToken) return;
        if (err && err.name === 'AbortError') return;
        S.aiLoad = null;
        S.thinking = false; S.aiPaused = true;
        if (aiTick) { clearInterval(aiTick); aiTick = null; }
        S.aiError = side.model + ': ' + (err && err.message || 'unknown error');
        logAI(color, who + ' <span class="bad">' + esc(err && err.message || 'error') + '</span>');
        render();
      });
    })();
  }
  function pauseAI() {
    if (!hasAI(S.game) || isOver()) return;
    if (S.aiPaused) { S.aiPaused = false; S.aiError = null; render(); aiTurn(); return; }
    S.aiPaused = true; S.thinking = false; stopAI(); render();
  }

  function takeBack() {
    if (!S.game || !S.game.moves.length) return;
    if (S.thinking) { engine.kill(); S.thinking = false; }
    stopAI(); S.aiLoad = null; S.aiError = null; S.aiPaused = false;
    engineToken++;
    var mv = S.game.moves;
    // pop until it is the player's turn again (and at least one of the player's moves is gone)
    var removedPlayer = false;
    while (mv.length) {
      var last = mv.pop();
      if (last.by === 'you') removedPlayer = true;
      var side = mv.length % 2 === 0 ? 'w' : 'b';
      if (removedPlayer && side === S.game.player) break;
    }
    S.game.result = '*'; S.game.reason = ''; S.game.endedAt = null;
    S.live = C.buildPos(S.game.startFen, uciList());
    S.view = mv.length; S.selected = -1; S.hint = null; S.preview = null; S.pinned = null; S.catFilter = null;
    S.engineError = null;
    save(); render(); pump();
    nextTurn();
  }

  // ---------- grading (analysis queue) ----------
  function needsWork(ply) {
    var a = S.analyses[ply], k = prefixKey(ply);
    return !(a && a.key === k && a.final) && !inflight[k];
  }
  function nextPly() {
    // order: the position on screen when someone is looking at every move or a hint, the move just played,
    // the live position (pre-graded while it's being thought about, so the next move's grade is instant),
    // then anything older that still has no final grade
    var n = S.game.moves.length, mv = S.game.moves;
    // an illegal move is graded from the position before it (best legal move) and the one after it (what it led to)
    var moveNeeds = function (i) {
      if (mv[i].cls && !mv[i].cls.provisional) return false;
      if (needsWork(i)) return true;
      return !!mv[i].illegal && i + 1 <= n && needsWork(i + 1);
    };
    var plyFor = function (i) { return needsWork(i) ? i : i + 1; };
    if ((S.every || S.hint === S.view) && needsWork(S.view)) return S.view;
    if (n && moveNeeds(n - 1)) return plyFor(n - 1);
    if (!isOver() && needsWork(n)) return n;
    for (var i = 0; i < n; i++) if (moveNeeds(i)) return plyFor(i);
    return -1;
  }
  function pump() {
    if (!S.game || S.anaError) return;
    graders.forEach(function (g) {
      if (g.busy()) return;
      var ply = nextPly();
      if (ply >= 0) startJob(g, ply);
    });
  }
  function startJob(g, ply) {
    var key = prefixKey(ply), moves = uciList(ply);
    inflight[key] = true;
    var land = function (data, final) {
      if (!S.game || key !== prefixKey(ply)) return;
      var cur = S.analyses[ply];
      // never replace a finished grading (it may be the one the engine used to choose its move)
      if (cur && cur.key === key && cur.final) return;
      S.analyses[ply] = { key: key, data: data, final: final };
      if (ply < S.game.moves.length) {
        var had = !!S.game.moves[ply].cls;
        grade(ply);
        if (!had && S.game.moves[ply].cls && ply === S.view - 1) S.popPly = S.view;
        save();
      }
      // the position after an illegal move finishes that move's grade
      if (ply > 0 && S.game.moves[ply - 1] && S.game.moves[ply - 1].illegal) {
        var had2 = !!S.game.moves[ply - 1].cls;
        grade(ply - 1);
        if (!had2 && S.game.moves[ply - 1].cls && ply === S.view) S.popPly = S.view;
        save();
      }
      render();
    };
    g.run({ cmd: 'analyze', startFen: S.game.startFen, moves: moves, timeMs: S.game.depth || 1500, lastMove: moves[moves.length - 1] || null },
      function (partial) { land(partial, false); })
      .then(function (res) { delete inflight[key]; land(res, true); pump(); })
      .catch(function (err) {
        delete inflight[key];
        if (err && err.stale) { pump(); return; }
        S.anaError = err && err.message || 'unknown error';
        render();
      });
  }

  function gradeIllegal(i) {
    var mv = S.game.moves[i], a = analysisAt(i), b = analysisAt(i + 1);
    if (!a || !a.moves.length) return;
    var after;
    if (mv.kingCapture) after = C.MATE;
    else {
      if (!b) return;
      if (b.terminal === 'mate' || b.terminal === 'king') after = C.MATE;
      else if (b.terminal === 'stalemate') after = 0;
      else after = -b.moves[0].score;
    }
    var g = C.classifyIllegal(a.moves[0].score, after, mv.ownCapture, mv.kingCapture);
    var cp = C.scoreToCp(after), mate = C.mateIn(after), sign = mv.color === 'w' ? 1 : -1, best = a.moves[0];
    mv.cls = {
      cat: g.cat, loss: g.loss, gain: g.gain, wp: g.wp, wpBest: g.wpBest, cp: cp, mate: mate, cpW: cp * sign, mateW: mate * sign,
      sac: false, trap: null, illegal: true,
      best: { uci: best.uci, san: best.san, cp: best.cp, mate: best.mate },
      depth: a.depth, provisional: !S.analyses[i].final || (!mv.kingCapture && !S.analyses[i + 1].final)
    };
  }

  function grade(i) {
    var a = analysisAt(i), mv = S.game.moves[i];
    if (!a || !mv) return;
    if (mv.illegal) { gradeIllegal(i); return; }
    var all = C.classifyAll(a), c = all[mv.uci];
    var e = null;
    for (var k = 0; k < a.moves.length; k++) if (a.moves[k].uci === mv.uci) { e = a.moves[k]; break; }
    if (!c || !e) return;
    var best = a.moves[0], sign = mv.color === 'w' ? 1 : -1;
    mv.cls = {
      cat: c.cat, loss: c.loss, wp: c.wp, wpBest: c.wpBest,
      cp: e.cp, mate: e.mate, cpW: e.cp * sign, mateW: e.mate * sign,
      sac: e.sac, trap: e.trap,
      best: { uci: best.uci, san: best.san, cp: best.cp, mate: best.mate },
      depth: a.depth, provisional: !S.analyses[i].final
    };
  }

  // ---------- board ----------
  var boardEl = $('#board'), arrowsEl = $('#arrows'), promoEl = $('#promo'), ghost = $('#ghost');
  var squares = [];
  var focusIdx = 0;
  function pieceSrc(p) { return 'pieces/' + ((p & 8) ? 'b' : 'w') + ' PNBRQK'[p & 7] + '.svg'; }
  var PNAME = ['', 'pawn', 'knight', 'bishop', 'rook', 'queen', 'king'];

  function idxToSq(i) {
    var r = i >> 3, c = i & 7;
    var file = S.flipped ? 7 - c : c, rank = S.flipped ? r : 7 - r;
    return rank * 16 + file;
  }
  function sqToIdx(sq) {
    var file = sq & 7, rank = sq >> 4;
    var c = S.flipped ? 7 - file : file, r = S.flipped ? rank : 7 - rank;
    return r * 8 + c;
  }
  function center(sq) { var i = sqToIdx(sq); return [(i & 7) * 100 + 50, (i >> 3) * 100 + 50]; }

  function initBoard() {
    for (var i = 0; i < 64; i++) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'sq'; b.tabIndex = i === 0 ? 0 : -1;
      b.setAttribute('role', 'gridcell');
      b.dataset.idx = i;
      boardEl.appendChild(b);
      squares.push(b);
    }
  }

  function legalFrom(pos, from) {
    return pos.legalMoves().filter(function (m) { return (m & 127) === from; });
  }

  function renderBoard() {
    var pos = viewPos();
    var last = S.view > 0 ? S.game.moves[S.view - 1] : null;
    var lu = last ? last.uci.replace('!', '') : '';
    var lf = last ? C.nameSq(lu.slice(0, 2)) : -1, lt = last ? C.nameSq(lu.slice(2, 4)) : -1;
    if (last && last.kind === 'summon') { lf = -1; lt = C.nameSq(last.uci.slice(2, 4)); }
    var evSq = {};
    if (last && last.ev && last.ev.code) last.ev.code.slice(last.ev.code.indexOf(':') + 1).split(',').forEach(function (t) { if (t) evSq[C.nameSq(t.slice(0, 2))] = 1; });
    var summonType = S.summoning && canPlay() ? SUMMON_TYPES[S.summoning] : 0;
    var checkSq = pos.hasKings() && pos.inCheck() ? pos.king[pos.side] : -1;
    var targets = {};
    if (S.selected >= 0) legalFrom(pos, S.selected).forEach(function (m) { targets[(m >> 7) & 127] = m; });
    var a = analysisAt(S.view);
    var cls = S.every && a && S.selected >= 0 ? C.classifyAll(a) : null;
    var play = canPlay();
    var anyTargets = play && S.selected >= 0 && anything(S.game);

    for (var i = 0; i < 64; i++) {
      var sq = idxToSq(i), el = squares[i], p = pos.b[sq];
      el.dataset.sq = sq;
      var dark = ((sq >> 4) + (sq & 7)) % 2 === 0;
      var c = 'sq' + (dark ? ' dark' : '');
      if (sq === lf || sq === lt) c += ' last' + (last && last.illegal ? ' ill-last' : '');
      if (sq === S.selected) c += ' sel';
      if (sq === checkSq) c += ' check';
      if (p) c += ' has-piece';
      if (play && p && (p >> 3) === pos.side) c += ' can-pick';
      if (evSq[sq]) c += ' ev-sq';
      if (summonType && pos.canSummon(summonType, sq)) c += ' summon-target';
      if (targets[sq] !== undefined) c += ' target';
      else if (anyTargets && sq !== S.selected && !(p && (p & 7) === 6 && (p >> 3) === pos.side)) c += ' any-target';
      el.className = c;
      var html = '';
      var r = i >> 3, col = i & 7;
      if (col === 0) html += '<span class="coord rank">' + ((sq >> 4) + 1) + '</span>';
      if (r === 7) html += '<span class="coord file">' + 'abcdefgh'[sq & 7] + '</span>';
      if (p) html += '<img class="piece" src="' + pieceSrc(p) + '" alt="" draggable="false">';
      if (targets[sq] !== undefined) {
        var tm = targets[sq];
        if (cls) {
          var u = C.moveUci(tm);
          var k = cls[u] || cls[u.slice(0, 4) + 'q'];
          html += k ? badge(k.cat, 'badge-target') : '<span class="dot' + (p ? ' cap' : '') + '"></span>';
        } else html += '<span class="dot' + (p || ((tm >>> 17) & C.F_EP) ? ' cap' : '') + '"></span>';
      }
      if (sq === lt && last) {
        var popNow = S.popPly === S.view;
        html += last.cls ? badge(last.cls.cat, 'badge-corner' + (popNow ? ' pop' : '')) : pendingBadge('badge-corner');
      }
      if (S.preview && S.every && sq === C.nameSq(S.preview.slice(2, 4)) && a) {
        var cl2 = C.classifyAll(a)[S.preview];
        if (cl2 && targets[sq] === undefined) html += badge(cl2.cat, 'badge-target');
      }
      el.innerHTML = html;
      var label = 'abcdefgh'[sq & 7] + ((sq >> 4) + 1) + ', ' + (p ? colorName((p & 8) ? 'b' : 'w') + ' ' + PNAME[p & 7] : 'empty');
      if (sq === S.selected) label += ', selected';
      if (targets[sq] !== undefined) label += ', can move here';
      el.setAttribute('aria-label', label);
      el.tabIndex = i === focusIdx ? 0 : -1;
    }
    S.popPly = null;
    renderArrows(pos, a);
    runAnimation();
  }

  function arrow(from, to, color, w, op) {
    var p1 = center(from), p2 = center(to);
    var dx = p2[0] - p1[0], dy = p2[1] - p1[1], len = Math.hypot(dx, dy);
    if (!len) return '';
    var ux = dx / len, uy = dy / len, px = -uy, py = ux;
    var hw = w / 2, headW = w * 1.35, head = w * 2.1;
    var sx = p1[0] + ux * 18, sy = p1[1] + uy * 18;
    var tx = p2[0] - ux * 10, ty = p2[1] - uy * 10;
    var bx = tx - ux * head, by = ty - uy * head;
    var pts = [
      [sx + px * hw, sy + py * hw], [bx + px * hw, by + py * hw], [bx + px * headW, by + py * headW],
      [tx, ty], [bx - px * headW, by - py * headW], [bx - px * hw, by - py * hw], [sx - px * hw, sy - py * hw]
    ].map(function (q) { return q[0].toFixed(1) + ',' + q[1].toFixed(1); }).join(' ');
    return '<polygon points="' + pts + '" fill="' + color + '" opacity="' + (op || 0.85) + '"/>';
  }

  function renderArrows(pos, a) {
    var out = '';
    var uciArrow = function (u, color, w, op) { out += arrow(C.nameSq(u.slice(0, 2)), C.nameSq(u.slice(2, 4)), color, w, op); };
    if (a && S.every && S.catFilter) {
      var cl = C.classifyAll(a), col = catColor(S.catFilter);
      a.moves.forEach(function (m) { if (cl[m.uci] && cl[m.uci].cat === S.catFilter) uciArrow(m.uci, col, 14, 0.7); });
    }
    var prev = S.preview || S.pinned;
    if (a && S.every && prev) {
      var cl3 = C.classifyAll(a)[prev];
      if (cl3) uciArrow(prev, catColor(cl3.cat), 20, 0.9);
    }
    if (S.hint && S.hint === S.view && a && a.moves.length) uciArrow(a.moves[0].uci, catColor('best'), 20, 0.9);
    // looking back over a graded move: show what was best
    if ((isOver() || !atLive()) && S.view > 0) {
      var mv = S.game.moves[S.view - 1];
      if (mv.cls && mv.cls.best && mv.cls.best.uci !== mv.uci && ['inaccuracy', 'mistake', 'miss', 'blunder', 'good', 'excellent'].indexOf(mv.cls.cat) >= 0) {
        uciArrow(mv.cls.best.uci, catColor('best'), 16, 0.75);
      }
    }
    arrowsEl.innerHTML = out;
  }

  function runAnimation() {
    var an = S.animate; S.animate = null;
    if (!an || an.ply !== S.view) return;
    var from = C.nameSq(an.uci.slice(0, 2)), to = C.nameSq(an.uci.slice(2, 4));
    var img = squares[sqToIdx(to)].querySelector('.piece');
    if (!img) return;
    var size = boardEl.getBoundingClientRect().width / 8;
    var fi = sqToIdx(from), ti = sqToIdx(to);
    var dx = ((fi & 7) - (ti & 7)) * size, dy = ((fi >> 3) - (ti >> 3)) * size;
    img.style.transition = 'none';
    img.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
    img.getBoundingClientRect();
    img.style.transition = 'transform 160ms cubic-bezier(.2,.7,.2,1)';
    img.style.transform = '';
  }

  // ---------- input ----------
  var drag = null, suppressClick = false;

  function selectSq(sq) { S.selected = sq; render(); }

  function tryMove(from, to, dragged) {
    var pos = S.live;
    var ms = legalFrom(pos, from).filter(function (m) { return ((m >> 7) & 127) === to; });
    if (!ms.length && anything(S.game)) {
      // anything goes: any square your piece can physically land on
      var f = pos.resolveForced(C.sqName(from) + C.sqName(to));
      if (!f) return false;
      var p = pos.b[from], r = to >> 4;
      if ((p & 7) === 1 && (r === 7 || r === 0)) { showPromo(from, to, dragged, true); return true; }
      applyMove('!' + f.uci, 'you', dragged);
      return true;
    }
    if (!ms.length) return false;
    if (ms.length > 1) { showPromo(from, to, dragged); return true; }
    applyMove(C.moveUci(ms[0]), 'you', dragged);
    return true;
  }

  function showPromo(from, to, dragged, forced) {
    var side = S.live.side, i = sqToIdx(to), col = i & 7, top = (i >> 3) === 0;
    var pieces = [5, 4, 3, 2];
    promoEl.innerHTML = pieces.map(function (t) {
      return '<button type="button" data-p="' + ' pnbrqk'[t] + '" aria-label="' + PNAME[t] + '"><img src="' + pieceSrc(t | (side << 3)) + '" alt=""></button>';
    }).join('');
    promoEl.style.left = (col * 12.5) + '%';
    promoEl.style.top = top ? '0' : 'auto';
    promoEl.style.bottom = top ? 'auto' : '0';
    promoEl.style.flexDirection = top ? 'column' : 'column-reverse';
    promoEl.hidden = false;
    promoEl.querySelector('button').focus();
    promoEl.onclick = function (e) {
      var b = e.target.closest('button'); if (!b) return;
      promoEl.hidden = true;
      applyMove((forced ? '!' : '') + C.sqName(from) + C.sqName(to) + b.dataset.p, 'you', dragged);
    };
    promoEl.onkeydown = function (e) { if (e.key === 'Escape') { promoEl.hidden = true; S.selected = -1; render(); } };
  }

  function onSquareClick(sq) {
    if (suppressClick) { suppressClick = false; return; }
    if (!promoEl.hidden) { promoEl.hidden = true; }
    if (!canPlay()) { if (S.selected >= 0) { S.selected = -1; render(); } return; }
    var pos = S.live, p = pos.b[sq];
    if (S.summoning) {
      var stype = SUMMON_TYPES[S.summoning], piece = S.summoning;
      S.summoning = null;
      if (pos.canSummon(stype, sq)) { applyMove('@' + piece + C.sqName(sq), 'you'); return; }
      render(); return;
    }
    if (S.selected >= 0 && S.selected !== sq && tryMove(S.selected, sq, false)) return;
    if (p && (p >> 3) === pos.side) { selectSq(S.selected === sq ? -1 : sq); return; }
    if (S.selected >= 0) { S.selected = -1; render(); }
  }

  $('#summon').addEventListener('click', function (e) {
    var b = e.target.closest('[data-summon]'); if (!b || b.disabled) return;
    S.summoning = S.summoning === b.dataset.summon ? null : b.dataset.summon;
    S.selected = -1;
    render();
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && S.summoning) { S.summoning = null; render(); } });

  boardEl.addEventListener('click', function (e) {
    var b = e.target.closest('.sq'); if (!b) return;
    focusIdx = +b.dataset.idx;
    onSquareClick(+b.dataset.sq);
  });

  boardEl.addEventListener('pointerdown', function (e) {
    if (e.button !== 0) return;
    var b = e.target.closest('.sq'); if (!b || !canPlay()) return;
    var sq = +b.dataset.sq, p = S.live.b[sq];
    if (!p || (p >> 3) !== S.live.side) return;
    drag = { sq: sq, x: e.clientX, y: e.clientY, moved: false, id: e.pointerId, src: pieceSrc(p) };
  });
  boardEl.addEventListener('pointermove', function (e) {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 5) {
      drag.moved = true;
      try { boardEl.setPointerCapture(e.pointerId); } catch (err) { /* dragging still works without capture */ }
      if (S.selected !== drag.sq) { S.selected = drag.sq; render(); }
      ghost.src = drag.src; ghost.hidden = false;
      var img = squares[sqToIdx(drag.sq)].querySelector('.piece');
      if (img) img.classList.add('lifted');
    }
    if (drag.moved) { ghost.style.left = e.clientX + 'px'; ghost.style.top = e.clientY + 'px'; }
  });
  function endDrag(e) {
    if (!drag || e.pointerId !== drag.id) return;
    var d = drag; drag = null;
    ghost.hidden = true;
    if (!d.moved) return;
    suppressClick = true;
    setTimeout(function () { suppressClick = false; }, 0);
    var el = document.elementFromPoint(e.clientX, e.clientY);
    var b = el && el.closest ? el.closest('.sq') : null;
    if (b && +b.dataset.sq !== d.sq && tryMove(d.sq, +b.dataset.sq, true)) return;
    render();
  }
  boardEl.addEventListener('pointerup', endDrag);
  boardEl.addEventListener('pointercancel', function (e) { if (drag) { drag = null; ghost.hidden = true; render(); } });

  boardEl.addEventListener('keydown', function (e) {
    var b = e.target.closest('.sq'); if (!b) return;
    var i = +b.dataset.idx, n = i;
    if (e.key === 'ArrowRight') n = (i & 7) < 7 ? i + 1 : i;
    else if (e.key === 'ArrowLeft') n = (i & 7) > 0 ? i - 1 : i;
    else if (e.key === 'ArrowUp') n = i >= 8 ? i - 8 : i;
    else if (e.key === 'ArrowDown') n = i < 56 ? i + 8 : i;
    else if (e.key === 'Escape') { S.selected = -1; render(); return; }
    else return;
    e.preventDefault(); e.stopPropagation();
    focusIdx = n;
    squares.forEach(function (s, k) { s.tabIndex = k === n ? 0 : -1; });
    squares[n].focus();
  });

  // ---------- side panel pieces ----------
  function capturedHtml(pos, color) {
    // pieces of the other colour that are gone
    var start = { 1: 8, 2: 2, 3: 2, 4: 2, 5: 1 };
    var have = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    var mat = [0, 0], V = [0, 1, 3, 3, 5, 9, 0];
    var other = color === 'w' ? 8 : 0;
    for (var sq = 0; sq < 128; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      var p = pos.b[sq]; if (!p) continue;
      mat[(p & 8) ? 1 : 0] += V[p & 7];
      if ((p & 8) === other && (p & 7) !== 6) have[p & 7]++;
    }
    var html = '';
    [1, 2, 3, 4, 5].forEach(function (t) {
      for (var k = 0; k < Math.max(0, start[t] - have[t]); k++) html += '<img src="' + pieceSrc(t | other) + '" alt="">';
    });
    var diff = color === 'w' ? mat[0] - mat[1] : mat[1] - mat[0];
    if (diff > 0) html += '<span class="adv">+' + diff + '</span>';
    return html;
  }

  function renderPlayers() {
    var pos = viewPos();
    var bottom = S.flipped ? 'b' : 'w', top = bottom === 'w' ? 'b' : 'w';
    var label = function (c) {
      if (aiSide(S.game, c)) {
        var sd = S.game.ai[c];
        var h2 = esc(sd.model) + ' <span class="elo-small">' + colorName(c) + (sd.size ? ' · ' + window.GKLLM.sizeLabel(sd.size) : '') + '</span>';
        if (S.thinking && turn() === c) h2 += ' <span class="thinking">thinking</span>';
        if (anarchy(S.game)) h2 += ' <span class="pts" title="summon points">' + pointsAt(S.game, S.view, c) + ' pts</span>';
        return h2;
      }
      var mine = c === S.game.player;
      var h = mine ? 'you <span class="elo-small">' + colorName(c) + '</span>'
        : engineName() + ' <span class="elo-small">' + engineSetting(S.game) + '</span>';
      if (!mine && S.thinking) h += ' <span class="thinking">thinking</span>';
      if (anarchy(S.game)) h += ' <span class="pts" title="summon points">' + pointsAt(S.game, S.view, c) + ' pts</span>';
      return h;
    };
    $('#name-top').innerHTML = label(top);
    $('#name-bottom').innerHTML = label(bottom);
    $('#taken-top').innerHTML = capturedHtml(pos, top);
    $('#taken-bottom').innerHTML = capturedHtml(pos, bottom);
  }

  function evalAt(v) {
    var a = analysisAt(v);
    if (a) {
      if (a.terminal === 'mate' || a.terminal === 'king') return { cp: a.side === 0 ? -10000 : 10000, mate: 0, done: true, winner: a.side === 0 ? 'b' : 'w' };
      if (a.terminal) return { cp: 0, mate: 0, done: true };
      var s = a.moves[0], sign = a.side === 0 ? 1 : -1;
      return { cp: s.cp * sign, mate: s.mate * sign };
    }
    if (v > 0) { var mv = S.game.moves[v - 1]; if (mv.cls) return { cp: mv.cls.cpW, mate: mv.cls.mateW }; }
    return null;
  }

  function renderEvalBar() {
    var e = evalAt(S.view), bar = $('#evalbar'), fill = $('#evalbar-fill'), num = $('#evalbar-num');
    bar.classList.toggle('flipped', S.flipped);
    if (!e) { bar.setAttribute('aria-label', 'evaluation pending'); return; }
    var wp = e.mate ? (e.mate > 0 ? 1 : 0) : (e.done && e.winner ? (e.winner === 'w' ? 1 : 0) : C.winProb(e.cp));
    wp = Math.max(0.02, Math.min(0.98, wp));
    if (e.done && e.winner) wp = e.winner === 'w' ? 1 : 0;
    fill.style.height = (wp * 100) + '%';
    var txt = e.done ? (e.winner ? (e.winner === 'w' ? '1-0' : '0-1') : '½') : (e.mate ? 'M' + Math.abs(e.mate) : (Math.abs(e.cp) / 100).toFixed(1));
    num.textContent = txt;
    var whiteAhead = e.done ? e.winner === 'w' : (e.mate ? e.mate > 0 : e.cp >= 0);
    // label sits on the side that is ahead
    var onTop = S.flipped ? whiteAhead : !whiteAhead;
    num.classList.toggle('top', onTop);
    num.style.color = whiteAhead ? '#1a1a1f' : '#ece9e2';
    bar.setAttribute('aria-label', 'evaluation ' + (e.mate ? (e.mate > 0 ? 'white' : 'black') + ' mates in ' + Math.abs(e.mate) : fmtEval(e.cp, 0) + ' for white'));
  }

  function renderMoveList() {
    var list = $('#movelist'), mv = S.game.moves, html = '';
    for (var i = 0; i < mv.length; i += 2) {
      html += '<li><span class="mnum">' + (i / 2 + 1) + '.</span>' + mvBtn(i) + (mv[i + 1] ? mvBtn(i + 1) : '<span class="mv-empty"></span>') + '</li>';
    }
    list.innerHTML = html;
    $('#moves-empty').hidden = mv.length > 0;
    var cur = list.querySelector('.current');
    if (cur) cur.scrollIntoView({ block: 'nearest' });
  }
  function mvBtn(i) {
    var m = S.game.moves[i];
    var b = m.cls ? badge(m.cls.cat) : pendingBadge();
    return '<button type="button" class="mv' + (S.view === i + 1 ? ' current' : '') + (m.illegal ? ' illegal' : '') + '" data-ply="' + (i + 1) + '" aria-label="' + esc(m.san) + (m.kind === 'summon' ? ', summon' : m.illegal ? ', illegal' : '') + ', ' + (m.cls ? m.cls.cat : 'grading') + (m.ev ? ', then ' + esc(m.ev.name) : '') + '">' + b + '<span>' + esc(m.san) + '</span>' + (m.ev ? '<span class="ev-mark" aria-hidden="true">' + BOLT + '</span>' : '') + '</button>';
  }
  $('#movelist').addEventListener('click', function (e) {
    var b = e.target.closest('.mv'); if (!b) return;
    goTo(+b.dataset.ply);
  });

  var BOLT = '<svg viewBox="0 0 24 24"><path class="bolt" d="M13.5 2 5 13.5h5.5L9.5 22 19 9.5h-5.6z"/></svg>';
  function explainHtml(mv) {
    if (!mv) return '';
    var evTxt = mv.ev ? ' <span class="pts">then: ' + esc(mv.ev.name) + '.</span> ' + esc(mv.ev.text) : '';
    var c = mv.cls, san = '<strong>' + esc(mv.san) + '</strong>';
    if (mv.kind === 'summon') san = '<strong>' + esc(mv.san) + '</strong> (a summoned ' + PIECE_WORD[SUMMON_TYPES[mv.uci[1]]] + ')';
    if (!c) return pendingBadge() + '<span>' + san + ' is being graded.' + evTxt + '</span>';
    var best = c.best ? '<strong>' + esc(c.best.san) + '</strong> (' + fmtEval(c.best.cp, c.best.mate) + ')' : '';
    var ev = ' eval after: ' + fmtEval(c.cp, c.mate) + ' for ' + moverName(S.game, mv) + '.';
    var gain = ' it ends up ' + pct(c.gain || 0) + ' win chance better than the best legal move, ' + best + '.';
    var drop = ' it drops ' + pct(c.loss) + ' win chance.';
    var t;
    switch (c.cat) {
      case 'brilliant': t = san + ' is brilliant. it gives up material and it works.'; break;
      case 'great': t = san + ' is great. it is the only move that holds things together.'; break;
      case 'tricky': t = san + ' is tricky.'; break;
      case 'best': t = san + ' is the best move.'; break;
      case 'excellent': t = san + ' is excellent, almost the best. best was ' + best + '.'; break;
      case 'good': t = san + ' is good. best was ' + best + '.'; break;
      case 'book': t = san + ' is a book move.'; break;
      case 'forced': t = san + ' was the only legal move.'; break;
      case 'miss': t = san + ' is a miss. there was a big chance here: ' + best + '.' + drop; break;
      case 'rilliant': t = san + ' is a rilliant: illegal, and it works.' + gain; break;
      case 'i-tricky': t = san + ' is i-tricky: illegal, and it sneaks an edge.' + gain; break;
      case 'i-good': t = san + ' is i-good: illegal, and it barely changes anything. best legal move was ' + best + '.'; break;
      case 'i-mistake': t = san + ' is an i-mistake: illegal, and it backfires.' + drop + ' best legal move was ' + best + '.'; break;
      case 'i-blunder': t = san + ' is an i-blunder: illegal, and it backfires badly.' + drop + ' best legal move was ' + best + '.'; break;
      case 'friendly-fire': t = san + ' is friendly fire: it takes one of its own pieces.'; break;
      case 'regicide': t = san + ' is regicide: it takes the king and ends the game.'; break;
      default: t = san + ' is ' + (c.cat === 'inaccuracy' ? 'an inaccuracy' : 'a ' + c.cat) + '.' + drop + ' best was ' + best + '.';
    }
    if (c.trap) {
      var after = -c.trap.is;
      var how = after > 2000 ? 'you have a forced win' : after >= 300 ? 'you are winning' : 'you come out clearly better';
      t += ' trap: <strong>' + esc(c.trap.replySan) + '</strong> looks good for them, but after it ' + how + '.';
    }
    if (mv.ai) {
      var a = mv.ai, bits = [(a.ms / 1000).toFixed(1) + 's to answer'];
      if (a.bad && a.bad.length) bits.push(a.bad.length + ' bad answer' + (a.bad.length === 1 ? '' : 's') + ' first: ' + a.bad.map(esc).join(', '));
      if (a.fallback) bits.push('it never gave a playable move, so this one was picked at random');
      t += ' (' + bits.join('; ') + ')';
    }
    if (mv.kind === 'summon') t = t.replace(/illegal, and/g, 'a summon, and').replace(/: illegal,/g, ': a summon,');
    return badge(c.cat) + '<span>' + t + (c.cat === 'regicide' ? '' : ev) + evTxt + '</span>';
  }

  // ---------- every move panel ----------
  function renderEvery() {
    var box = $('#every');
    box.hidden = !S.every;
    if (!S.every) return;
    var head = $('#every-head'), cats = $('#cats');
    var pos = viewPos();
    var who = pos.side === 0 ? 'white' : 'black';
    if (S.anaError) {
      box.setAttribute('aria-busy', 'false');
      head.innerHTML = '<span class="note err">couldn\'t grade this position: ' + esc(S.anaError) + '.</span> <button type="button" class="btn" id="ana-retry">try again</button>';
      cats.innerHTML = '';
      return;
    }
    var a = analysisAt(S.view);
    if (!a) {
      box.setAttribute('aria-busy', 'true');
      head.innerHTML = 'reading every legal move for <strong>' + who + '</strong>.';
      cats.innerHTML = '<li class="skel"></li><li class="skel"></li><li class="skel"></li>';
      return;
    }
    box.setAttribute('aria-busy', 'false');
    if (a.terminal) {
      head.innerHTML = a.terminal === 'mate' ? 'checkmate. there are no moves left to grade.' : a.terminal === 'king' ? 'a king was taken. there are no moves left to grade.' : 'stalemate. there are no moves left to grade.';
      cats.innerHTML = '';
      return;
    }
    var cl = C.classifyAll(a), groups = {};
    ORDER.concat(ILL).forEach(function (k) { groups[k] = []; });
    a.moves.forEach(function (m) { if (cl[m.uci]) groups[cl[m.uci].cat].push(m); });
    var shown = groups.regicide.length ? ['regicide'].concat(ORDER) : ORDER;
    var quick = S.analyses[S.view] && !S.analyses[S.view].final;
    head.innerHTML = '<strong>' + who + ' to move</strong> · ' + (quick ? 'quick look, refining · ' : '') + a.moves.length + ' legal move' + (a.moves.length === 1 ? '' : 's') + ' · searched ' + a.depth + ' ply deep' + (S.view !== S.game.moves.length ? ' · move ' + Math.ceil(S.view / 2 || 1) : '');
    cats.innerHTML = shown.map(function (k) {
      var g = groups[k], col = 'var(--c-' + k + ')';
      return '<li class="cat' + (g.length ? '' : ' empty') + '">' +
        '<button type="button" class="cat-head" data-cat="' + k + '" aria-pressed="' + (S.catFilter === k) + '"' + (g.length ? '' : ' disabled') + ' title="' + (g.length ? 'show these on the board' : '') + '">' +
        badge(k) + '<span class="cat-name">' + k + '</span><span class="cat-count">' + (g.length || 'none') + '</span></button>' +
        '<p class="cat-def">' + INFO[k].def + '</p>' +
        (g.length ? '<div class="cat-moves" style="--bc:' + col + '">' + g.map(function (m) {
          return '<button type="button" class="mchip" data-uci="' + m.uci + '" aria-pressed="' + (S.pinned === m.uci) + '">' + esc(m.san) + '<span class="ev">' + fmtEval(m.cp, m.mate) + '</span></button>';
        }).join('') + '</div>' : '') +
        '</li>';
    }).join('');
  }

  $('#every').addEventListener('click', function (e) {
    if (e.target.closest('#ana-retry')) { S.anaError = null; killGraders(); pump(); render(); return; }
    var h = e.target.closest('.cat-head');
    if (h) { S.catFilter = S.catFilter === h.dataset.cat ? null : h.dataset.cat; render(); return; }
    var c = e.target.closest('.mchip');
    if (c) { S.pinned = S.pinned === c.dataset.uci ? null : c.dataset.uci; render(); }
  });
  $('#every').addEventListener('pointerover', function (e) {
    var c = e.target.closest('.mchip');
    var u = c ? c.dataset.uci : null;
    if (u !== S.preview) { S.preview = u; renderBoard(); }
  });
  $('#every').addEventListener('pointerleave', function () { if (S.preview) { S.preview = null; renderBoard(); } });
  $('#every').addEventListener('focusin', function (e) {
    var c = e.target.closest('.mchip');
    if (c) { S.preview = c.dataset.uci; renderBoard(); }
  });

  // ---------- review ----------
  function summary(g) {
    var out = { w: { n: 0, sum: 0, cats: {}, illegal: 0, bad: 0, fallback: 0, ms: 0, asked: 0 }, b: { n: 0, sum: 0, cats: {}, illegal: 0, bad: 0, fallback: 0, ms: 0, asked: 0 }, pending: 0 };
    ORDER.concat(ILL).forEach(function (k) { out.w.cats[k] = 0; out.b.cats[k] = 0; });
    g.moves.forEach(function (m) {
      var s = out[m.color];
      if (m.kind === 'summon') s.summons = (s.summons || 0) + 1;
      else if (m.illegal) s.illegal++;
      if (m.ev) out.events = (out.events || 0) + 1;
      if (m.ai) { s.asked++; s.ms += m.ai.ms || 0; s.bad += (m.ai.bad || []).length; if (m.ai.fallback) s.fallback++; }
      if (!m.cls) { out.pending++; return; }
      s.n++; s.sum += C.accuracyFromLoss(m.cls.loss); s.cats[m.cls.cat]++;
    });
    out.w.acc = out.w.n ? out.w.sum / out.w.n : null;
    out.b.acc = out.b.n ? out.b.sum / out.b.n : null;
    return out;
  }

  function graphSvg(g) {
    var n = g.moves.length, W = 400, H = 120;
    var pts = [[0, 0.5]];
    var last = 0.5;
    for (var i = 0; i < n; i++) {
      var c = g.moves[i].cls;
      if (c) last = c.mateW ? (c.mateW > 0 ? 1 : 0) : C.winProb(c.cpW);
      if (i === n - 1 && g.result !== '*') last = g.result === '1-0' ? 1 : g.result === '0-1' ? 0 : last;
      pts.push([i + 1, last]);
    }
    var x = function (k) { return n ? (k / n) * W : 0; }, y = function (v) { return (1 - v) * H; };
    var line = pts.map(function (p) { return x(p[0]).toFixed(1) + ',' + y(p[1]).toFixed(1); }).join(' ');
    var area = '0,' + H + ' ' + line + ' ' + W + ',' + H;
    var dots = '';
    g.moves.forEach(function (m, k) {
      if (!m.cls || ['brilliant', 'great', 'tricky', 'miss', 'mistake', 'blunder', 'rilliant', 'i-tricky', 'i-mistake', 'i-blunder', 'friendly-fire', 'regicide'].indexOf(m.cls.cat) < 0) return;
      dots += '<circle cx="' + x(k + 1).toFixed(1) + '" cy="' + y(pts[k + 1][1]).toFixed(1) + '" r="4" fill="var(--c-' + m.cls.cat + ')" stroke="#0b0b0d" stroke-width="1.5"/>';
    });
    var cur = '<line x1="' + x(S.view) + '" x2="' + x(S.view) + '" y1="0" y2="' + H + '" stroke="var(--accent)" stroke-width="1.5"/>';
    return '<svg class="graph" id="graph" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="win chance over the game, white is the light area">' +
      '<polygon points="' + area + '" fill="#ece9e2"/><line x1="0" x2="' + W + '" y1="' + H / 2 + '" y2="' + H / 2 + '" stroke="#55535a" stroke-dasharray="3 3"/>' + cur + dots + '</svg>';
  }

  function renderReview() {
    var box = $('#review');
    if ($('#pane-review').hidden) return;
    var g = S.game, s = summary(g);
    if (!g.moves.length) { box.innerHTML = '<p class="empty">play a few moves and the review fills in here.</p>'; return; }
    var sd = sides(g), you = sd.a, eng = sd.b;
    var accCell = function (who, c) {
      var a = s[c].acc;
      return '<div class="acc-cell"><div class="acc-who">' + esc(who) + ' · ' + colorName(c) + '</div><div class="acc-num">' + (a === null ? '..' : a.toFixed(1)) + '<small>accuracy</small></div></div>';
    };
    var row = function (k) {
      var a = s[you].cats[k], b = s[eng].cats[k];
      return '<tr><th class="cat-cell" scope="row">' + badge(k) + k + '</th><td class="n' + (a ? '' : ' zero') + '">' + a + '</td><td class="n' + (b ? '' : ' zero') + '">' + b + '</td></tr>';
    };
    var stat = function (label, a, b) {
      return '<tr><th class="cat-cell" scope="row">' + label + '</th><td class="n' + (a ? '' : ' zero') + '">' + a + '</td><td class="n' + (b ? '' : ' zero') + '">' + b + '</td></tr>';
    };
    var rows = ORDER.map(row).join('');
    if (anything(g)) rows += ILL.map(row).join('');
    if (anarchy(g)) rows += stat('summons', s[you].summons || 0, s[eng].summons || 0) + stat('illegal moves', s[you].illegal, s[eng].illegal);
    if (hasAI(g)) {
      rows += stat('bad answers', s[you].bad, s[eng].bad) + stat('random fallbacks', s[you].fallback, s[eng].fallback) +
        stat('avg answer time', s[you].asked ? (s[you].ms / s[you].asked / 1000).toFixed(1) + 's' : 0, s[eng].asked ? (s[eng].ms / s[eng].asked / 1000).toFixed(1) + 's' : 0);
    }
    box.innerHTML =
      (s.pending ? '<p class="review-pending">still grading ' + s.pending + ' move' + (s.pending === 1 ? '' : 's') + '. numbers update as they land.</p>' : '') +
      '<div class="acc">' + accCell(sd.aName, you) + accCell(sd.bName, eng) + '</div>' +
      graphSvg(g) +
      '<table class="counts"><thead><tr><th>grade</th><th class="c">' + sd.aShort + '</th><th class="c">' + sd.bShort + '</th></tr></thead><tbody>' + rows + '</tbody></table>';
  }
  $('#review').addEventListener('click', function (e) {
    var gsv = e.target.closest('#graph'); if (!gsv) return;
    var r = gsv.getBoundingClientRect(), n = S.game.moves.length;
    goTo(Math.round(((e.clientX - r.left) / r.width) * n));
  });

  // ---------- status, result, controls ----------
  function resultWords(g) {
    if (g.result === '1/2-1/2') return { title: 'draw', cls: 'draw' };
    var winner = g.result === '1-0' ? 'w' : 'b';
    if (isAI(g)) return { title: g.ai[winner].model + ' wins', cls: 'decisive' };
    return winner === g.player ? { title: 'you win', cls: 'win' } : { title: (aiSide(g, winner) ? g.ai[winner].model : engineName()) + ' wins', cls: 'loss' };
  }

  function renderStatus() {
    var st = $('#status'), g = S.game, t;
    if (isOver()) {
      var w = resultWords(g);
      t = '<strong>' + w.title + '</strong> by ' + g.reason + '.';
    } else if (hasAI(g) && aiSide(g, turn())) {
      var sd = g.ai[turn()];
      if (S.aiError) t = 'stopped: ' + esc(S.aiError) + '.';
      else if (S.aiPaused) t = '<strong>paused</strong>. press resume to carry on.';
      else if (S.aiLoad) t = 'putting ' + esc(window.GKLLM.prettyBuiltin(S.aiLoad.model)) + ' on your graphics card: ' + Math.round(S.aiLoad.p * 100) + '%. the first time downloads it, after that it loads from the browser.';
      else if (S.thinking) t = esc(sd.model) + ' (' + colorName(turn()) + ') is thinking · ' + Math.floor((performance.now() - S.aiStart) / 1000) + 's.';
      else t = esc(sd.model) + ' (' + colorName(turn()) + ') to move.';
    } else if (S.engineError) t = 'the engine hit a problem: ' + esc(S.engineError) + '.';
    else if (S.thinking) t = engineName() + ' (' + engineSetting(g) + ') is thinking.';
    else if (playersTurn() && S.summoning) t = '<strong>summon a ' + PIECE_WORD[SUMMON_TYPES[S.summoning]] + '</strong>: click an empty square. esc to cancel.';
    else if (playersTurn()) t = '<strong>your move</strong>' + (anarchy(g) ? ' (or a summon)' : '') + (S.live.hasKings() && S.live.inCheck() ? ', you\'re in check.' : '.');
    else t = 'waiting for the engine.';
    if (!atLive()) t += ' you\'re looking at move ' + Math.ceil(S.view / 2 || 0) + (S.view ? (S.view % 2 ? ' (white)' : ' (black)') : ', the start') + '.';
    st.innerHTML = t;
  }

  function renderResult() {
    var box = $('#result'), g = S.game;
    if (hasAI(g) && S.aiError && !isOver()) {
      box.hidden = false;
      box.innerHTML = '<p class="result-sub">' + esc(S.aiError) + '.</p><div class="result-actions"><button class="btn" type="button" id="ai-retry">try again</button><button class="btn btn-quiet" type="button" data-act="setup">check the setup</button></div>';
      return;
    }
    if (S.engineError && !isOver()) {
      box.hidden = false;
      box.innerHTML = '<p class="result-sub">the engine didn\'t answer: ' + esc(S.engineError) + '.</p><div class="result-actions"><button class="btn" type="button" id="engine-retry">try again</button></div>';
      return;
    }
    if (!isOver()) { box.hidden = true; box.innerHTML = ''; return; }
    var w = resultWords(g), s = summary(g);
    var acc = isAI(g) ? null : s[g.player].acc;
    var accTxt = isAI(g) ? (s.w.acc !== null && s.b.acc !== null ? ' · accuracy ' + s.w.acc.toFixed(1) + ' / ' + s.b.acc.toFixed(1) : '') : (acc !== null ? ' · your accuracy ' + acc.toFixed(1) : '');
    box.hidden = false;
    box.innerHTML = '<p class="result-title">' + esc(w.title) + '</p>' +
      '<p class="result-sub">' + g.result + ' by ' + g.reason + ' · ' + Math.ceil(g.moves.length / 2) + ' moves' + accTxt + '</p>' +
      '<div class="result-actions"><button class="btn btn-solid" type="button" data-act="review">see the review</button><button class="btn" type="button" data-act="export">export</button><button class="btn" type="button" data-act="rematch">' + (isAI(g) ? 'rematch, colours swapped' : 'rematch') + '</button></div>';
  }
  $('#result').addEventListener('click', function (e) {
    if (e.target.closest('#engine-retry')) { S.engineError = null; engine.kill(); engineMove(); return; }
    if (e.target.closest('#ai-retry')) { S.aiError = null; S.aiPaused = false; render(); aiTurn(); return; }
    var b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'review') selectTab('review');
    if (b.dataset.act === 'export') openExport();
    if (b.dataset.act === 'setup') openNew();
    if (b.dataset.act === 'rematch') {
      var og = S.game;
      if (isAI(og)) newGame({ mode: 'ai', depth: og.depth, ai: { w: og.ai.b, b: og.ai.w }, rules: rulesOf(og), events: og.events, aiShowLegal: og.aiShowLegal, aiDelay: og.aiDelay });
      else if (og.mode === 'vsai') newGame({ mode: 'vsai', color: og.player, depth: og.depth, ai: { w: og.ai[og.player === 'w' ? 'b' : 'w'] }, rules: rulesOf(og), events: og.events, aiShowLegal: og.aiShowLegal });
      else newGame({ elo: og.elo, color: og.player, depth: og.depth, style: og.style, rules: rulesOf(og), events: og.events });
    }
  });

  function renderControls() {
    var g = S.game, n = g.moves.length;
    $('#nav-first').disabled = S.view === 0;
    $('#nav-prev').disabled = S.view === 0;
    $('#nav-next').disabled = S.view >= n;
    $('#nav-last').disabled = S.view >= n;
    var ai = isAI(g);
    $('#btn-undo').hidden = $('#btn-hint').hidden = $('#btn-resign').hidden = ai;
    $('#btn-pause').hidden = !hasAI(g) || isOver() || !(ai || S.aiPaused || S.thinking);
    $('#btn-pause').textContent = S.aiPaused ? 'resume' : 'pause';
    $('#btn-undo').disabled = !g.moves.some(function (m) { return m.by === 'you'; });
    $('#btn-hint').disabled = !canPlay();
    $('#btn-resign').disabled = isOver() || !n;
    var tray = $('#summon'), showTray = anarchy(g) && canPlay();
    tray.hidden = !showTray;
    if (showTray) {
      var pts = pointsAt(g, g.moves.length, g.player);
      $('#summon-pts').textContent = pts + ' pts';
      tray.querySelectorAll('[data-summon]').forEach(function (b) {
        var k = b.dataset.summon, t = SUMMON_TYPES[k], cost = C.SUMMON_COST[t];
        b.innerHTML = '<img src="' + pieceSrc(t | (g.player === 'b' ? 8 : 0)) + '" alt="">' + cost;
        b.disabled = pts < cost;
        b.setAttribute('aria-label', 'summon a ' + PIECE_WORD[t] + ', ' + cost + ' points');
        b.setAttribute('aria-pressed', String(S.summoning === k));
      });
    } else S.summoning = null;
    var log = $('#ailog');
    log.hidden = !(hasAI(g) || anarchy(g)) || !S.aiLog.length;
    if (hasAI(g) || anarchy(g)) $('#ailog-list').innerHTML = S.aiLog.map(function (l) { return '<li>' + l.html + '</li>'; }).join('');
    $('#sw-every').checked = S.every;
  }

  function render() {
    if (!S.game) return;
    renderBoard();
    renderPlayers();
    renderEvalBar();
    renderMoveList();
    $('#explain').innerHTML = S.view > 0 ? explainHtml(S.game.moves[S.view - 1]) : '';
    renderEvery();
    renderReview();
    renderStatus();
    renderResult();
    renderControls();
  }

  function goTo(v) {
    var n = S.game.moves.length;
    v = Math.max(0, Math.min(n, v));
    if (v === S.view) return;
    S.animate = v === S.view + 1 && !reduceMotion.matches ? { uci: S.game.moves[v - 1].uci, ply: v } : null;
    S.view = v; S.selected = -1; S.preview = null; S.pinned = null; S.catFilter = null;
    if (!promoEl.hidden) promoEl.hidden = true;
    render(); pump();
  }

  function selectTab(name) {
    var moves = name === 'moves';
    $('#tab-moves').setAttribute('aria-selected', String(moves));
    $('#tab-review').setAttribute('aria-selected', String(!moves));
    $('#pane-moves').hidden = !moves;
    $('#pane-review').hidden = moves;
    if (S.game) renderReview();
  }

  // ---------- buttons ----------
  $('#nav-first').onclick = function () { goTo(0); };
  $('#nav-prev').onclick = function () { goTo(S.view - 1); };
  $('#nav-next').onclick = function () { goTo(S.view + 1); };
  $('#nav-last').onclick = function () { goTo(S.game.moves.length); };
  $('#btn-flip').onclick = function () { S.flipped = !S.flipped; render(); };
  $('#btn-undo').onclick = takeBack;
  $('#btn-pause').onclick = pauseAI;
  $('#btn-hint').onclick = function () {
    if (!canPlay()) return;
    S.hint = S.view; S.game.hints = (S.game.hints || 0) + 1;
    save(); render(); pump();
  };
  var resignTimer = null;
  $('#btn-resign').onclick = function () {
    var b = $('#btn-resign');
    if (!b.classList.contains('armed')) {
      b.classList.add('armed'); b.textContent = 'sure? resign';
      clearTimeout(resignTimer);
      resignTimer = setTimeout(function () { b.classList.remove('armed'); b.textContent = 'resign'; }, 3000);
      return;
    }
    clearTimeout(resignTimer); b.classList.remove('armed'); b.textContent = 'resign';
    endGame(S.game.player === 'w' ? '0-1' : '1-0', S.game.player === 'w' ? 'white resigning' : 'black resigning');
    render();
  };
  $('#sw-every').addEventListener('change', function (e) {
    S.every = e.target.checked; S.settings.every = S.every; store('gkchess-settings', S.settings);
    S.catFilter = null; S.preview = null; S.pinned = null;
    render(); pump();
  });
  $('#tab-moves').onclick = function () { selectTab('moves'); };
  $('#tab-review').onclick = function () { selectTab('review'); };
  $('.tabs').addEventListener('keydown', function (e) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    var rev = $('#tab-review').getAttribute('aria-selected') === 'true';
    selectTab(rev ? 'moves' : 'review');
    $(rev ? '#tab-moves' : '#tab-review').focus();
  });

  document.addEventListener('keydown', function (e) {
    if (!S.game || e.target.closest('input, textarea, dialog, .board, .tabs')) return;
    if (e.key === 'ArrowLeft') { goTo(S.view - 1); e.preventDefault(); }
    else if (e.key === 'ArrowRight') { goTo(S.view + 1); e.preventDefault(); }
    else if (e.key === 'Home') { goTo(0); e.preventDefault(); }
    else if (e.key === 'End') { goTo(S.game.moves.length); e.preventDefault(); }
    else if (e.key === 'f' && !e.metaKey && !e.ctrlKey) { S.flipped = !S.flipped; render(); }
  });

  // ---------- new game dialog ----------
  var dlgNew = $('#dlg-new'), eloRange = $('#elo-range'), eloNum = $('#elo-num');
  function posToElo(p) { return p <= 700 ? Math.round((p / 700) * 3000 / 10) * 10 : Math.round((3000 + ((p - 700) / 300) * 7000) / 50) * 50; }
  function eloToPos(e) { return e <= 3000 ? Math.round(e / 3000 * 700) : Math.round(700 + (e - 3000) / 7000 * 300); }
  function eloTag(e) {
    if (e < 300) return 'barely knows the moves';
    if (e < 800) return 'beginner';
    if (e < 1400) return 'casual club player';
    if (e < 1900) return 'strong club player';
    if (e < 2400) return 'expert to master';
    if (e < 2700) return 'grandmaster territory';
    if (e < 4000) return 'full strength';
    return 'full strength, long thinks';
  }
  function setElo(e, from) {
    e = Math.max(0, Math.min(10000, Math.round(e) || 0));
    if (from !== 'range') eloRange.value = eloToPos(e);
    if (from !== 'num') eloNum.value = e;
    $('#elo-out').textContent = e;
    $('#elo-tag').textContent = eloTag(e);
    eloRange.style.setProperty('--fill', (eloRange.value / 10) + '%');
    eloRange.setAttribute('aria-valuetext', e + ' elo, ' + eloTag(e));
    document.querySelectorAll('.chip').forEach(function (c) { c.setAttribute('aria-pressed', String(+c.dataset.elo === e)); });
    dlgNew.dataset.elo = e;
  }
  eloRange.addEventListener('input', function () { setElo(posToElo(+eloRange.value), 'range'); });
  eloNum.addEventListener('input', function () { if (eloNum.value !== '') setElo(+eloNum.value, 'num'); });
  eloNum.addEventListener('change', function () { setElo(+eloNum.value); });
  document.querySelector('.chips').addEventListener('click', function (e) {
    var c = e.target.closest('.chip'); if (c) setElo(+c.dataset.elo);
  });

  // engine style options: one per grade, built here so they carry the same badges as the board
  var stylesEl = $('#styles');
  STYLES.forEach(function (k) {
    var l = document.createElement('label');
    l.className = 'style-opt';
    l.innerHTML = '<input type="radio" name="style" value="' + k + '"><span>' + badge(k) + STYLE_NAME[k] + '</span>';
    stylesEl.appendChild(l);
  });
  function syncStyle() {
    var v = document.querySelector('input[name="style"]:checked').value;
    $('#strength-field').classList.toggle('off', !!v);
    $('#strength-field').disabled = !!v;
    var h = 'a normal game: the engine plays as well as the strength dial says.';
    if (v) {
      h = 'it grades every move it has and plays a ' + v + ' whenever there is one. when there isn\'t, it plays the closest grade it can find. the strength dial doesn\'t apply.';
      if (v === 'brilliant') h += ' brilliants need a real sacrifice that works, so most turns it falls back to great or best moves: expect a strong engine that jumps on every sacrifice it can find.';
      if (v === 'tricky' || v === 'great') h += ' these are rare, so a lot of turns fall back to the best move.';
      if (v === 'blunder' || v === 'mistake' || v === 'miss') h += ' a good one to practise punishing errors against.';
    }
    $('#style-help').textContent = h;
  }
  stylesEl.addEventListener('change', syncStyle);

  // local ai setup: find servers, fill the two model lists
  var aiCfg = load('gkchess-ai', { servers: window.GKLLM.SERVERS.map(function (x) { return { kind: x.kind, name: x.name, url: x.url }; }), w: '', b: '', rules: 'legal', showLegal: true, delay: 0 });
  var aiModels = [], aiScanToken = 0;
  function renderServers(states) {
    $('#servers').innerHTML = aiCfg.servers.map(function (sv, i) {
      var st = states && states[i];
      var txt = !st ? 'looking...' : st.ok ? st.models.length + ' model' + (st.models.length === 1 ? '' : 's') + ', ' + st.models.filter(function (m) { return m.ok; }).length + ' in the 4b to 16b range' : st.error;
      return '<div class="server"><div class="server-top"><span class="server-name">' + esc(sv.name) + '</span><span class="server-state ' + (!st ? '' : st.ok ? 'ok' : 'err') + '">' + esc(txt) + '</span></div>' +
        '<input type="url" data-server="' + i + '" value="' + esc(sv.url) + '" aria-label="' + esc(sv.name) + ' address" spellcheck="false"></div>';
    }).join('');
  }
  function fillSelect(sel, chosen) {
    var opts = '<option value="">' + (aiModels.length ? 'pick a model' : 'no models found yet') + '</option>';
    aiModels.forEach(function (m, i) {
      var key = m.server + '|' + m.base + '|' + m.id;
      var where = m.server === 'builtin' ? 'built in, ' + (m.cached ? 'downloaded' : 'downloads ~' + (Math.round(m.vramMB / 100) / 10) + ' gb once')
        : m.server === 'ollama' ? 'ollama' : 'openai-style';
      opts += '<option value="' + esc(key) + '"' + (m.ok ? '' : ' disabled') + (key === chosen && m.ok ? ' selected' : '') + '>' +
        esc(m.label || m.id) + ' · ' + window.GKLLM.sizeLabel(m.size) + (m.ok ? '' : ' (outside 4b to 16b)') + ' · ' + where + '</option>';
    });
    sel.innerHTML = opts;
  }
  var builtinState = null;
  function scanServers() {
    var token = ++aiScanToken;
    renderServers(null);
    $('#builtin-state').textContent = 'looking...';
    $('#builtin-state').className = 'server-state';
    Promise.all([window.GKLLM.probeBuiltin()].concat(aiCfg.servers.map(function (sv) { return window.GKLLM.probe(sv); }))).then(function (states) {
      if (token !== aiScanToken) return;
      builtinState = states[0];
      var b = builtinState;
      $('#builtin-state').textContent = b.ok ? b.models.length + ' models you can use, ' + b.models.filter(function (m) { return m.cached; }).length + ' already downloaded' : b.error;
      $('#builtin-state').className = 'server-state ' + (b.ok ? 'ok' : 'err');
      var others = states.slice(1);
      aiModels = b.models.slice();
      var ext = [];
      others.forEach(function (st) { ext = ext.concat(st.models); });
      // other servers: in-range first, biggest first
      ext.sort(function (x, y) { return (y.ok - x.ok) || ((y.size || 0) - (x.size || 0)); });
      aiModels.sort(function (x, y) { return (y.cached - x.cached) || ((x.size || 0) - (y.size || 0)); });
      aiModels = aiModels.concat(ext);
      renderServers(others);
      if (!b.ok && !ext.length) $('#others').open = true;
      fillSelect($('#ai-w'), aiCfg.w); fillSelect($('#ai-b'), aiCfg.b);
      syncMode();
    });
  }
  function syncRules() {
    var rv = document.querySelector('input[name="airules"]:checked').value;
    var any = rv === 'any' || rv === 'anarchy';
    var an = $('#anarchy-opts');
    an.hidden = rv !== 'anarchy';
    if (rv === 'anarchy' && !$('#event-legend').innerHTML) {
      $('#summon-help').textContent = 'on your turn you can summon a piece onto an empty square instead of moving (pawns only on your own half): pawn ' + C.SUMMON_COST[1] + ', knight ' + C.SUMMON_COST[2] + ', bishop ' + C.SUMMON_COST[3] + ', rook ' + C.SUMMON_COST[4] + ', queen ' + C.SUMMON_COST[5] + ' points. everyone starts with ' + C.START_POINTS + ' and earns 1 for every move made. the engine and the ais summon too. summons are graded like illegal moves.';
      $('#event-legend').innerHTML = Object.keys(C.EVENTS).map(function (k) { var e = C.EVENTS[k]; return '<li><span class="ev-glyph" aria-hidden="true">' + BOLT + '</span><span><strong>' + e.name + '</strong>' + e.def + '</span></li>'; }).join('');
    }
    var leg = $('#ill-legend');
    leg.hidden = !any;
    if (any && !leg.innerHTML) leg.innerHTML = ILL.map(function (k) { return '<li>' + badge(k) + '<span><strong>' + k + '</strong>' + INFO[k].def + '</span></li>'; }).join('');
    $('#rules-help').textContent = rv === 'anarchy'
      ? 'everything in anything goes, plus summons and random events. nothing ever removes a piece directly: summons only land on empty squares and events only move, change or add pieces. pieces still get captured the normal way.'
      : any
      ? 'illegal moves count. drag your pieces anywhere: they get played and graded on their own scale, with diamond badges so they never get mixed up with legal grades. gk engine still plays legally, but it will take a king you leave hanging. an ai may play illegal moves too.'
      : 'normal chess. only legal moves can be played.';
  }
  function syncMode() {
    var mode = document.querySelector('input[name="mode"]:checked').value;
    var ai = mode === 'ai', vs = mode === 'vsai';
    $('#engine-fields').hidden = mode !== 'engine';
    $('#color-fields').hidden = ai;
    $('#ai-fields').hidden = !(ai || vs);
    $('#ai-b-field').hidden = vs;
    $('#ai-delay-field').hidden = vs;
    $('#ai-w-legend').textContent = vs ? 'your opponent' : 'white';
    $('#ai-w').setAttribute('aria-label', vs ? 'opponent model' : 'white model');
    var w = $('#ai-w').value, b = $('#ai-b').value;
    $('#new-start').disabled = (vs && !w) || (ai && (!w || !b));
    // two different built-in models take turns on the graphics card
    var note = '';
    if (ai && w && b && w !== b && w.indexOf('builtin|') === 0 && b.indexOf('builtin|') === 0) note = 'two different built-in models swap in and out of graphics memory every move, which is slow. the same model on both sides, or one from ollama, is quicker.';
    $('#ai-pick-note').textContent = note;
  }
  document.querySelectorAll('input[name="mode"]').forEach(function (r) {
    r.addEventListener('change', function () { syncMode(); if (r.checked && r.value !== 'engine' && !aiModels.length) scanServers(); });
  });
  document.querySelectorAll('input[name="airules"]').forEach(function (r) { r.addEventListener('change', syncRules); });
  $('#ai-w').addEventListener('change', syncMode);
  $('#ai-b').addEventListener('change', syncMode);
  $('#ai-scan').onclick = function () {
    document.querySelectorAll('#servers input').forEach(function (inp) { aiCfg.servers[+inp.dataset.server].url = inp.value.trim(); });
    store('gkchess-ai', aiCfg);
    scanServers();
  };
  $('#servers').addEventListener('change', function (e) {
    var inp = e.target.closest('input[data-server]'); if (!inp) return;
    aiCfg.servers[+inp.dataset.server].url = inp.value.trim();
    store('gkchess-ai', aiCfg);
    scanServers();
  });
  (function showOrigin() {
    // what to put in OLLAMA_ORIGINS: this page's address, or * when the page is opened from disk
    var o = location.origin && location.origin !== 'null' && location.protocol !== 'file:' ? location.origin : '*';
    document.querySelectorAll('.origin').forEach(function (el) { el.textContent = o; });
  })();

  function openNew() {
    var st = S.settings;
    document.querySelectorAll('input[name="mode"]').forEach(function (r) { r.checked = r.value === (st.mode || 'engine'); });
    document.querySelectorAll('input[name="airules"]').forEach(function (r) { r.checked = r.value === (st.rules || aiCfg.rules || 'legal'); });
    document.querySelectorAll('input[name="events"]').forEach(function (r) { r.checked = +r.value === +(st.events || 0.2); });
    document.querySelectorAll('input[name="aidelay"]').forEach(function (r) { r.checked = +r.value === +(aiCfg.delay || 0); });
    $('#ai-legal').checked = aiCfg.showLegal !== false;
    syncRules(); syncMode();
    if (st.mode === 'ai' || st.mode === 'vsai') scanServers();
    setElo(st.elo);
    document.querySelectorAll('input[name="style"]').forEach(function (r) { r.checked = r.value === (st.style || ''); });
    syncStyle();
    document.querySelectorAll('input[name="color"]').forEach(function (r) { r.checked = r.value === st.color; });
    document.querySelectorAll('input[name="depth"]').forEach(function (r) { r.checked = +r.value === +st.depth; });
    $('#new-cancel').hidden = !S.game;
    dlgNew.showModal();
  }
  dlgNew.addEventListener('close', function () {
    if (dlgNew.returnValue !== 'start') { if (!S.game) openNew(); return; }
    var mode = document.querySelector('input[name="mode"]:checked').value;
    var rules = document.querySelector('input[name="airules"]:checked').value;
    var events = +document.querySelector('input[name="events"]:checked').value;
    S.settings.rules = rules; S.settings.events = events;
    if (mode === 'ai' || mode === 'vsai') {
      var pickModel = function (key) {
        for (var i = 0; i < aiModels.length; i++) if (aiModels[i].server + '|' + aiModels[i].base + '|' + aiModels[i].id === key) return aiModels[i];
        return null;
      };
      var mw = pickModel($('#ai-w').value), mb = pickModel($('#ai-b').value);
      if (!mw || (mode === 'ai' && !mb)) { openNew(); return; }
      aiCfg.w = $('#ai-w').value; if (mode === 'ai') aiCfg.b = $('#ai-b').value;
      aiCfg.rules = rules;
      aiCfg.showLegal = $('#ai-legal').checked;
      aiCfg.delay = +document.querySelector('input[name="aidelay"]:checked').value;
      store('gkchess-ai', aiCfg);
      var dep = +document.querySelector('input[name="depth"]:checked').value;
      var col = document.querySelector('input[name="color"]:checked').value;
      S.settings.mode = mode; S.settings.depth = dep; if (mode === 'vsai') S.settings.color = col;
      store('gkchess-settings', S.settings);
      var side = function (m) { return { model: m.label || m.id, id: m.id, server: m.server, base: m.base, size: m.size }; };
      if (mode === 'vsai') newGame({ mode: 'vsai', color: col, depth: dep, ai: { w: side(mw) }, rules: rules, events: events, aiShowLegal: aiCfg.showLegal });
      else newGame({ mode: 'ai', depth: dep, ai: { w: side(mw), b: side(mb) }, rules: rules, events: events, aiShowLegal: aiCfg.showLegal, aiDelay: aiCfg.delay });
      return;
    }
    var color = document.querySelector('input[name="color"]:checked').value;
    var depth = +document.querySelector('input[name="depth"]:checked').value;
    var elo = +dlgNew.dataset.elo;
    var style = document.querySelector('input[name="style"]:checked').value || null;
    S.settings = { elo: elo, color: color, depth: depth, every: S.every, style: style, mode: 'engine', rules: rules };
    store('gkchess-settings', S.settings);
    newGame({ elo: elo, color: color, depth: depth, style: style, rules: rules, events: events });
  });
  dlgNew.addEventListener('cancel', function (e) { if (!S.game) e.preventDefault(); });
  $('#btn-new').onclick = openNew;

  // ---------- export ----------
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function pgnDate(iso) { var d = new Date(iso); return d.getFullYear() + '.' + pad(d.getMonth() + 1) + '.' + pad(d.getDate()); }
  function names(g) {
    return { white: sideName(g, 'w'), black: sideName(g, 'b') };
  }
  function pgnEval(c) {
    if (c.mateW) return '#' + c.mateW;
    return (c.cpW / 100).toFixed(2);
  }
  function pgnOf(g) {
    var nm = names(g), s = summary(g);
    var tags = [
      ['Event', 'gk chess'], ['Site', 'local'], ['Date', pgnDate(g.startedAt)], ['Round', '-'],
      ['White', nm.white], ['Black', nm.black], ['Result', g.result]
    ];
    if (g.style) tags.push(['EngineStyle', STYLE_NAME[g.style]]);
    else if (g.player === 'w') tags.push(['BlackElo', String(g.elo)]); else tags.push(['WhiteElo', String(g.elo)]);
    tags.push(['Termination', g.reason || 'unterminated']);
    tags.push(['Annotator', 'gk engine grader']);
    if (anarchy(g)) { tags.push(['Rules', 'full anarchy (illegal moves, summons as drops, events)']); tags.push(['Variant', 'gk chess full anarchy']); }
    else if (anything(g)) tags.push(['Rules', 'anything goes (illegal moves allowed)']);
    if (hasAI(g)) {
      tags.push(['Mode', isAI(g) ? 'ai vs ai' : 'you vs ai']);
      var ss = summary(g);
      tags.push(['WhiteBadAnswers', String(ss.w.bad)]); tags.push(['BlackBadAnswers', String(ss.b.bad)]);
      if (anything(g)) { tags.push(['WhiteIllegalMoves', String(ss.w.illegal)]); tags.push(['BlackIllegalMoves', String(ss.b.illegal)]); }
    }
    if (s.w.acc !== null) tags.push(['WhiteAccuracy', s.w.acc.toFixed(1)]);
    if (s.b.acc !== null) tags.push(['BlackAccuracy', s.b.acc.toFixed(1)]);
    tags.push(['PlyCount', String(g.moves.length)]);
    var head = tags.map(function (t) { return '[' + t[0] + ' "' + String(t[1]).replace(/"/g, '\'') + '"]'; }).join('\n');
    var toks = [], needNum = true;
    g.moves.forEach(function (m, i) {
      var n = Math.floor(i / 2) + 1;
      if (m.color === 'w') toks.push(n + '.');
      else if (needNum) toks.push(n + '...');
      toks.push(m.san);
      needNum = false;
      if (m.cls) {
        if (NAG[m.cls.cat]) toks.push('$' + NAG[m.cls.cat]);
        var cm = '[%eval ' + pgnEval(m.cls) + '] ' + m.cls.cat + (m.illegal ? ' (illegal move)' : '');
        if (m.cls.best && m.cls.best.uci !== m.uci && ['best', 'book', 'forced', 'brilliant', 'great'].indexOf(m.cls.cat) < 0) cm += ', best was ' + m.cls.best.san;
        if (m.cls.trap) cm += ', trap: ' + m.cls.trap.replySan + ' loses for the other side';
        if (m.ai && m.ai.fallback) cm += ', random legal move after 3 bad answers';
        else if (m.ai && m.ai.bad && m.ai.bad.length) cm += ', bad answers first: ' + m.ai.bad.join(' ');
        toks.push('{ ' + cm.replace(/[{}]/g, '') + ' }');
        needNum = true;
      }
      if (m.ev) { toks.push('{ event: ' + (m.ev.name + '. ' + m.ev.text).replace(/[{}]/g, '') + ' }'); needNum = true; }
    });
    toks.push(g.result);
    var lines = [], line = '';
    toks.forEach(function (t) {
      if ((line + ' ' + t).trim().length > 79) { lines.push(line.trim()); line = t; }
      else line += ' ' + t;
    });
    if (line.trim()) lines.push(line.trim());
    return head + '\n\n' + lines.join('\n') + '\n';
  }
  function jsonOf(g) {
    var s = summary(g);
    return JSON.stringify({
      format: 'gk-chess-review', version: 1,
      exportedAt: new Date().toISOString(),
      game: {
        id: g.id, startedAt: g.startedAt, endedAt: g.endedAt, result: g.result, termination: g.reason,
        mode: isAI(g) ? 'ai vs ai' : g.mode === 'vsai' ? 'you vs ai' : 'you vs engine',
        rules: aiRulesName(g),
        you: g.player ? colorName(g.player) : null,
        engine: hasAI(g) ? null : { name: engineName(), elo: g.style ? null : g.elo, style: g.style ? STYLE_NAME[g.style] : null },
        ais: hasAI(g) ? { white: g.ai.w ? { model: g.ai.w.model, server: g.ai.w.server, sizeB: g.ai.w.size } : null, black: g.ai.b ? { model: g.ai.b.model, server: g.ai.b.server, sizeB: g.ai.b.size } : null, shownLegalMoves: !!g.aiShowLegal } : null,
        gradingMs: g.depth, hintsUsed: g.hints || 0,
        startFen: g.startFen
      },
      summary: {
        white: { accuracy: s.w.acc, grades: s.w.cats }, black: { accuracy: s.b.acc, grades: s.b.cats }, ungraded: s.pending
      },
      moves: g.moves.map(function (m, i) {
        var c = m.cls;
        return {
          ply: i + 1, moveNumber: Math.floor(i / 2) + 1, color: colorName(m.color), by: m.by, san: m.san, uci: m.uci.replace('!', ''),
          illegal: !!m.illegal && m.kind !== 'summon',
          summon: m.kind === 'summon' ? { piece: PIECE_WORD[SUMMON_TYPES[m.uci[1]]], square: m.uci.slice(2, 4) } : null,
          event: m.ev ? { name: m.ev.name, what: m.ev.text, summonPoints: m.ev.points || 0 } : null,
          ai: m.ai ? { model: m.ai.model, seconds: +(m.ai.ms / 1000).toFixed(2), badAnswers: m.ai.bad || [], randomFallback: !!m.ai.fallback, wrote: m.ai.illegalToken || null, reply: m.ai.reply } : null,
          grade: c ? c.cat : null,
          winChanceLost: c ? +c.loss.toFixed(4) : null,
          evalWhite: c ? (c.mateW ? '#' + c.mateW : +(c.cpW / 100).toFixed(2)) : null,
          best: c && c.best ? { san: c.best.san, uci: c.best.uci, eval: fmtEval(c.best.cp, c.best.mate) } : null,
          sacrifice: c ? !!c.sac : null,
          trap: c && c.trap ? { tempting: c.trap.replySan } : null,
          depth: c ? c.depth : null
        };
      }),
      pgn: pgnOf(g)
    }, null, 2);
  }
  function mdOf(g) {
    var s = summary(g), nm = names(g), sd = sides(g), you = sd.a, eng = sd.b;
    var w = g.result === '*' ? 'in progress' : resultWords(g).title + ' (' + g.result + ', ' + g.reason + ')';
    var out = '# gk chess review\n\n';
    out += '- date: ' + new Date(g.startedAt).toLocaleString() + '\n';
    out += '- white: ' + nm.white + '\n- black: ' + nm.black + '\n- result: ' + w + '\n';
    out += '- mode: ' + (isAI(g) ? 'ai vs ai' : g.mode === 'vsai' ? 'you vs ai' : 'you vs engine') + ', ' + aiRulesName(g) + '\n';
    out += '- ' + sd.aShort + ' accuracy: ' + (s[you].acc === null ? 'n/a' : s[you].acc.toFixed(1)) + '\n';
    out += '- ' + sd.bShort + ' accuracy: ' + (s[eng].acc === null ? 'n/a' : s[eng].acc.toFixed(1)) + '\n';
    if (g.hints) out += '- hints used: ' + g.hints + '\n';
    out += '\n## grades\n\n| grade | ' + sd.aShort + ' | ' + sd.bShort + ' |\n|---|---|---|\n';
    var mdCats = anything(g) ? ORDER.concat(ILL) : ORDER;
    mdCats.forEach(function (k) { out += '| ' + k + ' | ' + s[you].cats[k] + ' | ' + s[eng].cats[k] + ' |\n'; });
    if (hasAI(g)) out += '| bad answers | ' + s[you].bad + ' | ' + s[eng].bad + ' |\n| random fallbacks | ' + s[you].fallback + ' | ' + s[eng].fallback + ' |\n';
    out += '\n## moves\n\n| # | side | move | grade | eval (white) | best |\n|---|---|---|---|---|---|\n';
    g.moves.forEach(function (m, i) {
      var c = m.cls;
      out += '| ' + (Math.floor(i / 2) + 1) + ' | ' + colorName(m.color) + ' | ' + m.san + ' | ' + (c ? c.cat : 'ungraded') + ' | ' +
        (c ? (c.mateW ? '#' + c.mateW : (c.cpW / 100).toFixed(2)) : '') + ' | ' + (c && c.best ? c.best.san : '') + ' |\n';
    });
    out += '\n## pgn\n\n```\n' + pgnOf(g) + '```\n';
    return out;
  }
  function fileBase(g) {
    var d = new Date(g.startedAt);
    return 'gk-chess-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes());
  }
  function download(name, text, type) {
    var url = URL.createObjectURL(new Blob([text], { type: type }));
    var a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  var dlgExport = $('#dlg-export');
  function openExport() {
    if (!S.game) return;
    $('#pgn-out').value = pgnOf(S.game);
    var s = summary(S.game);
    var note = $('#export-note');
    note.className = 'note';
    note.textContent = s.pending ? s.pending + ' move' + (s.pending === 1 ? ' is' : 's are') + ' still being graded. export now and they show up ungraded, or wait a moment.' : '';
    dlgExport.showModal();
  }
  $('#btn-export').onclick = openExport;
  dlgExport.addEventListener('click', function (e) {
    var b = e.target.closest('[data-export]');
    var g = S.game, note = $('#export-note');
    if (!b) return;
    var k = b.dataset.export;
    note.className = 'note';
    if (k === 'pgn') { download(fileBase(g) + '.pgn', pgnOf(g), 'application/x-chess-pgn'); note.textContent = 'saved the pgn.'; }
    if (k === 'json') { download(fileBase(g) + '-review.json', jsonOf(g), 'application/json'); note.textContent = 'saved the full review.'; }
    if (k === 'md') { download(fileBase(g) + '-review.md', mdOf(g), 'text/markdown'); note.textContent = 'saved the report.'; }
    if (k === 'copy') {
      var ta = $('#pgn-out');
      var done = function () { note.textContent = 'copied.'; };
      var fail = function () { ta.focus(); ta.select(); note.className = 'note err'; note.textContent = 'couldn\'t copy, it\'s selected for you.'; };
      if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(ta.value).then(done, fail);
      else { try { ta.focus(); ta.select(); document.execCommand('copy') ? done() : fail(); } catch (err) { fail(); } }
    }
  });
  document.querySelectorAll('[data-close]').forEach(function (b) { b.onclick = function () { b.closest('dialog').close(); }; });

  // ---------- history ----------
  function upsertHistory() {
    var h = load('gkchess-history', []);
    var i = h.findIndex(function (x) { return x.id === S.game.id; });
    var copy = JSON.parse(JSON.stringify(S.game));
    if (i >= 0) h[i] = copy; else h.unshift(copy);
    if (h.length > 200) h.length = 200;
    if (!store('gkchess-history', h)) { h.length = Math.min(h.length, 50); store('gkchess-history', h); }
  }
  var dlgHistory = $('#dlg-history');
  function outcome(g) { var w = resultWords(g); return w.cls; }
  function renderHistory() {
    var h = load('gkchess-history', []), box = $('#history');
    $('#history-csv').disabled = $('#history-json').disabled = $('#history-clear').disabled = !h.length;
    if (!h.length) { box.innerHTML = '<p class="empty">no finished games yet. they land here when a game ends.</p>'; return; }
    box.innerHTML = '<table class="htable"><thead><tr><th>date</th><th>white</th><th>black</th><th>result</th><th>moves</th><th>accuracy</th><th></th></tr></thead><tbody>' +
      h.map(function (g, i) {
        var s = summary(g), o = outcome(g);
        return '<tr><td>' + new Date(g.startedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ' ' + new Date(g.startedAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) + '</td>' +
          '<td class="mono">' + esc(sideName(g, 'w')) + '</td><td class="mono">' + esc(sideName(g, 'b')) + '</td>' +
          '<td class="' + o + '">' + (o === 'win' ? 'you win' : o === 'loss' ? 'you lose' : o === 'draw' ? 'draw' : (g.result === '1-0' ? 'white wins' : 'black wins')) + ' <span class="mono">' + g.result + '</span></td>' +
          '<td class="mono">' + Math.ceil(g.moves.length / 2) + '</td>' +
          '<td class="mono">' + (s.w.acc === null ? '..' : s.w.acc.toFixed(1)) + ' / ' + (s.b.acc === null ? '..' : s.b.acc.toFixed(1)) + '</td>' +
          '<td><button class="btn btn-quiet" type="button" data-open="' + i + '">review</button><button class="btn btn-quiet" type="button" data-pgn="' + i + '">pgn</button></td></tr>';
      }).join('') + '</tbody></table>';
  }
  $('#btn-history').onclick = function () { renderHistory(); dlgHistory.showModal(); };
  $('#history').addEventListener('click', function (e) {
    var h = load('gkchess-history', []);
    var o = e.target.closest('[data-open]'), p = e.target.closest('[data-pgn]');
    if (o) {
      var g = h[+o.dataset.open];
      if (S.thinking) engine.kill();
      engineToken++; killGraders();
      S.game = JSON.parse(JSON.stringify(g));
      S.live = C.buildPos(S.game.startFen, uciList());
      S.analyses = []; S.view = S.game.moves.length; S.flipped = S.game.player === 'b';
      S.thinking = false; S.anaError = null; S.engineError = null; S.selected = -1;
      stopAI(); S.aiLog = []; S.aiError = null; S.aiPaused = hasAI(S.game) && !isOver() && aiSide(S.game, turn());
      dlgHistory.close(); selectTab('review'); save(); render(); pump();
    }
    if (p) { var g2 = h[+p.dataset.pgn]; download(fileBase(g2) + '.pgn', pgnOf(g2), 'application/x-chess-pgn'); }
  });
  function csvCell(v) { v = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  $('#history-csv').onclick = function () {
    var h = load('gkchess-history', []);
    var rows = [['date', 'mode', 'white', 'black', 'engine_elo', 'engine_style', 'rules', 'result', 'outcome', 'termination', 'moves', 'white_accuracy', 'black_accuracy', 'white_blunders', 'black_blunders', 'white_illegal_moves', 'black_illegal_moves', 'white_bad_answers', 'black_bad_answers', 'pgn']];
    h.forEach(function (g) {
      var s = summary(g), ai = hasAI(g);
      rows.push([g.startedAt, isAI(g) ? 'ai vs ai' : ai ? 'you vs ai' : 'you vs engine', sideName(g, 'w'), sideName(g, 'b'), ai || g.style ? '' : g.elo, !ai && g.style ? STYLE_NAME[g.style] : '', aiRulesName(g),
        g.result, outcome(g), g.reason, Math.ceil(g.moves.length / 2),
        s.w.acc === null ? '' : s.w.acc.toFixed(1), s.b.acc === null ? '' : s.b.acc.toFixed(1),
        s.w.cats.blunder, s.b.cats.blunder, s.w.illegal, s.b.illegal, s.w.bad, s.b.bad, pgnOf(g)]);
    });
    download('gk-chess-results.csv', rows.map(function (r) { return r.map(csvCell).join(','); }).join('\n') + '\n', 'text/csv');
  };
  $('#history-json').onclick = function () {
    var h = load('gkchess-history', []);
    download('gk-chess-history.json', JSON.stringify({ format: 'gk-chess-history', version: 1, exportedAt: new Date().toISOString(), games: h.map(function (g) { return JSON.parse(jsonOf(g)); }) }, null, 2), 'application/json');
  };
  var clearArmed = false;
  $('#history-clear').onclick = function () {
    var b = $('#history-clear');
    if (!clearArmed) { clearArmed = true; b.classList.add('armed'); b.textContent = 'sure? clear all'; setTimeout(function () { clearArmed = false; b.classList.remove('armed'); b.textContent = 'clear all'; }, 3000); return; }
    clearArmed = false; b.classList.remove('armed'); b.textContent = 'clear all';
    store('gkchess-history', []); renderHistory();
  };

  // ---------- start ----------
  initBoard();
  S.every = !!S.settings.every;
  if (!restore()) openNew();
})();
