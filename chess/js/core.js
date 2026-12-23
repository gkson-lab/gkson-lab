/* gk chess core: rules, the engine, move analysis and move classification.
   one function so the same source runs on the page and inside workers made from a blob
   (that keeps everything working when the page is opened straight from disk). */
function GKChessCore(asWorker) {
  'use strict';

  // ---------- pieces & board (0x88) ----------
  var PAWN = 1, KNIGHT = 2, BISHOP = 3, ROOK = 4, QUEEN = 5, KING = 6;
  var WHITE = 0, BLACK = 1;
  var INF = 32000, MATE = 30000, MATE_BOUND = 29000;
  var MAXPLY = 96;

  var F_CAP = 1, F_EP = 2, F_CASTLE = 4, F_DOUBLE = 8, F_PROMO = 16;

  var KN = [33, 31, 18, 14, -33, -31, -18, -14];
  var BI = [17, 15, -17, -15];
  var RO = [16, -16, 1, -1];
  var KI = [17, 15, -17, -15, 16, -16, 1, -1];

  var VAL = [0, 100, 320, 330, 500, 950, 20000];
  var SEEV = [0, 100, 320, 330, 500, 950, 5000];

  function sqName(sq) { return 'abcdefgh'[sq & 7] + ((sq >> 4) + 1); }
  function nameSq(s) { return (s.charCodeAt(0) - 97) + (s.charCodeAt(1) - 49) * 16; }
  function to64(sq) { return (sq >> 4) * 8 + (sq & 7); }

  // ---------- zobrist ----------
  var seed = 0x9e3779b9 | 0;
  function rnd() { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed | 0; }
  var Z1 = new Int32Array(16 * 128), Z2 = new Int32Array(16 * 128);
  for (var zi = 0; zi < 16 * 128; zi++) { Z1[zi] = rnd(); Z2[zi] = rnd(); }
  var ZS1 = rnd(), ZS2 = rnd();
  var ZC1 = new Int32Array(16), ZC2 = new Int32Array(16);
  for (zi = 0; zi < 16; zi++) { ZC1[zi] = rnd(); ZC2[zi] = rnd(); }
  var ZE1 = new Int32Array(8), ZE2 = new Int32Array(8);
  for (zi = 0; zi < 8; zi++) { ZE1[zi] = rnd(); ZE2[zi] = rnd(); }

  var CASTLE_MASK = new Int32Array(128);
  for (zi = 0; zi < 128; zi++) CASTLE_MASK[zi] = 15;
  CASTLE_MASK[4] = 15 & ~3; CASTLE_MASK[7] = 15 & ~1; CASTLE_MASK[0] = 15 & ~2;
  CASTLE_MASK[116] = 15 & ~12; CASTLE_MASK[119] = 15 & ~4; CASTLE_MASK[112] = 15 & ~8;

  // ---------- PeSTO tables (a8 first, white's point of view) ----------
  var MG_VAL = [0, 82, 337, 365, 477, 1025, 0];
  var EG_VAL = [0, 94, 281, 297, 512, 936, 0];
  var PHASE_INC = [0, 0, 1, 1, 2, 4, 0];
  var PST_MG = [null,
    [0,0,0,0,0,0,0,0,98,134,61,95,68,126,34,-11,-6,7,26,31,65,56,25,-20,-14,13,6,21,23,12,17,-23,-27,-2,-5,12,17,6,10,-25,-26,-4,-4,-10,3,3,33,-12,-35,-1,-20,-23,-15,24,38,-22,0,0,0,0,0,0,0,0],
    [-167,-89,-34,-49,61,-97,-15,-107,-73,-41,72,36,23,62,7,-17,-47,60,37,65,84,129,73,44,-9,17,19,53,37,69,18,22,-13,4,16,13,28,19,21,-8,-23,-9,12,10,19,17,25,-16,-29,-53,-12,-3,-1,18,-14,-19,-105,-21,-58,-33,-17,-28,-19,-23],
    [-29,4,-82,-37,-25,-42,7,-8,-26,16,-18,-13,30,59,18,-47,-16,37,43,40,35,50,37,-2,-4,5,19,50,37,37,7,-2,-6,13,13,26,34,12,10,4,0,15,15,15,14,27,18,10,4,15,16,0,7,21,33,1,-33,-3,-14,-21,-13,-12,-39,-21],
    [32,42,32,51,63,9,31,43,27,32,58,62,80,67,26,44,-5,19,26,36,17,45,61,16,-24,-11,7,26,24,35,-8,-20,-36,-26,-12,-1,9,-7,6,-23,-45,-25,-16,-17,3,0,-5,-33,-44,-16,-20,-9,-1,11,-6,-71,-19,-13,1,17,16,7,-37,-26],
    [-28,0,29,12,59,44,43,45,-24,-39,-5,1,-16,57,28,54,-13,-17,7,8,29,56,47,57,-27,-27,-16,-16,-1,17,-2,1,-9,-26,-9,-10,-2,-4,3,-3,-14,2,-11,-2,-5,2,14,5,-35,-8,11,2,8,15,-3,1,-1,-18,-9,10,-15,-25,-31,-50],
    [-65,23,16,-15,-56,-34,2,13,29,-1,-20,-7,-8,-4,-38,-29,-9,24,2,-16,-20,6,22,-22,-17,-20,-12,-27,-30,-25,-14,-36,-49,-1,-27,-39,-46,-44,-33,-51,-14,-14,-22,-46,-44,-30,-15,-27,1,7,-8,-64,-43,-16,9,8,-15,36,12,-54,8,-28,24,14]
  ];
  var PST_EG = [null,
    [0,0,0,0,0,0,0,0,178,173,158,134,147,132,165,187,94,100,85,67,56,53,82,84,32,24,13,5,-2,4,17,17,13,9,-3,-7,-7,-8,3,-1,4,7,-6,1,0,-5,-1,-8,13,8,8,10,13,0,2,-7,0,0,0,0,0,0,0,0],
    [-58,-38,-13,-28,-31,-27,-63,-99,-25,-8,-25,-2,-9,-25,-24,-52,-24,-20,10,9,-1,-9,-19,-41,-17,3,22,22,22,11,8,-18,-18,-6,16,25,16,17,4,-18,-23,-3,-1,15,10,-3,-20,-22,-42,-20,-10,-5,-2,-20,-23,-44,-29,-51,-23,-15,-22,-18,-50,-64],
    [-14,-21,-11,-8,-7,-9,-17,-24,-8,-4,7,-12,-3,-13,-4,-14,2,-8,0,-1,-2,6,0,4,-3,9,12,9,14,10,3,2,-6,3,13,19,7,10,-3,-9,-12,-3,8,10,13,3,-7,-15,-14,-18,-7,-1,4,-9,-15,-27,-23,-9,-23,-5,-9,-16,-5,-17],
    [13,10,18,15,12,12,8,5,11,13,13,11,-3,3,8,3,7,7,7,5,4,-3,-5,-3,4,3,13,1,2,1,-1,2,3,5,8,4,-5,-6,-8,-11,-4,0,-5,-1,-7,-12,-8,-16,-6,-6,0,2,-9,-9,-11,-3,-9,2,3,-1,-5,-13,4,-20],
    [-9,22,22,27,27,19,10,20,-17,20,32,41,58,25,30,0,-20,6,9,49,47,35,19,9,3,22,24,45,57,40,57,36,-18,28,19,47,31,34,39,23,-16,-27,15,6,9,17,10,5,-22,-23,-30,-16,-16,-23,-36,-32,-33,-28,-22,-43,-5,-32,-20,-41],
    [-74,-35,-18,-18,-11,15,4,-17,-12,17,14,17,17,38,23,11,10,17,23,15,20,45,44,13,-8,22,24,27,26,33,26,3,-18,-4,21,24,27,23,9,-11,-19,-3,11,21,23,16,7,-9,-27,-11,4,13,14,4,-5,-17,-53,-34,-21,-11,-28,-14,-24,-43]
  ];
  // per piece code (0..15) x 0x88 square -> mg / eg value, signed for white
  var EMG = new Int32Array(16 * 128), EEG = new Int32Array(16 * 128);
  (function () {
    for (var t = 1; t <= 6; t++) {
      for (var sq = 0; sq < 128; sq++) {
        if (sq & 0x88) continue;
        var r = sq >> 4, f = sq & 7;
        var wi = (7 - r) * 8 + f, bi = r * 8 + f;
        EMG[t * 128 + sq] = MG_VAL[t] + PST_MG[t][wi];
        EEG[t * 128 + sq] = EG_VAL[t] + PST_EG[t][wi];
        EMG[(t | 8) * 128 + sq] = -(MG_VAL[t] + PST_MG[t][bi]);
        EEG[(t | 8) * 128 + sq] = -(EG_VAL[t] + PST_EG[t][bi]);
      }
    }
  })();
  var PASSED_EG = [0, 10, 17, 30, 52, 85, 130, 0];
  var PASSED_MG = [0, 3, 6, 12, 22, 40, 65, 0];

  // ---------- position ----------
  function Pos() {
    this.b = new Int8Array(128);
    this.side = WHITE; this.castle = 0; this.ep = -1; this.half = 0; this.full = 1;
    this.king = [4, 116];
    this.h1 = 0; this.h2 = 0;
    // undo stacks
    var N = 1024;
    this.uMove = new Int32Array(N); this.uCap = new Int8Array(N); this.uCastle = new Int8Array(N);
    this.uEp = new Int16Array(N); this.uHalf = new Int16Array(N);
    this.uH1 = new Int32Array(N); this.uH2 = new Int32Array(N);
    this.hist1 = new Int32Array(N); // hash history for repetition
    this.sp = 0; // stack pointer (number of moves made from root of game)
  }

  var START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  var PCH = '.PNBRQK..pnbrqk';

  Pos.prototype.load = function (fen) {
    var parts = fen.trim().split(/\s+/);
    var b = this.b; b.fill(0);
    var r = 7, f = 0, rows = parts[0];
    for (var i = 0; i < rows.length; i++) {
      var c = rows[i];
      if (c === '/') { r--; f = 0; continue; }
      if (c >= '1' && c <= '8') { f += +c; continue; }
      var idx = PCH.indexOf(c);
      if (idx < 0) throw new Error('bad fen');
      var sq = r * 16 + f;
      b[sq] = idx;
      if (idx === KING) this.king[0] = sq;
      if (idx === (KING | 8)) this.king[1] = sq;
      f++;
    }
    this.side = parts[1] === 'b' ? BLACK : WHITE;
    var cs = parts[2] || '-'; this.castle = 0;
    if (cs.indexOf('K') >= 0) this.castle |= 1;
    if (cs.indexOf('Q') >= 0) this.castle |= 2;
    if (cs.indexOf('k') >= 0) this.castle |= 4;
    if (cs.indexOf('q') >= 0) this.castle |= 8;
    this.ep = parts[3] && parts[3] !== '-' ? nameSq(parts[3]) : -1;
    this.half = parseInt(parts[4] || '0', 10) || 0;
    this.full = parseInt(parts[5] || '1', 10) || 1;
    this.sp = 0;
    this.rehash();
    return this;
  };

  Pos.prototype.rehash = function () {
    var h1 = 0, h2 = 0, b = this.b;
    for (var sq = 0; sq < 128; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      if (b[sq]) { h1 ^= Z1[b[sq] * 128 + sq]; h2 ^= Z2[b[sq] * 128 + sq]; }
    }
    if (this.side) { h1 ^= ZS1; h2 ^= ZS2; }
    h1 ^= ZC1[this.castle]; h2 ^= ZC2[this.castle];
    if (this.ep >= 0) { h1 ^= ZE1[this.ep & 7]; h2 ^= ZE2[this.ep & 7]; }
    this.h1 = h1; this.h2 = h2;
  };

  Pos.prototype.fen = function () {
    var s = '', b = this.b;
    for (var r = 7; r >= 0; r--) {
      var e = 0;
      for (var f = 0; f < 8; f++) {
        var p = b[r * 16 + f];
        if (!p) { e++; continue; }
        if (e) { s += e; e = 0; }
        s += PCH[p];
      }
      if (e) s += e;
      if (r) s += '/';
    }
    var c = '';
    if (this.castle & 1) c += 'K';
    if (this.castle & 2) c += 'Q';
    if (this.castle & 4) c += 'k';
    if (this.castle & 8) c += 'q';
    return s + ' ' + (this.side ? 'b' : 'w') + ' ' + (c || '-') + ' ' + (this.ep >= 0 ? sqName(this.ep) : '-') + ' ' + this.half + ' ' + this.full;
  };

  Pos.prototype.key = function () { return this.fen().split(' ').slice(0, 4).join(' '); };

  Pos.prototype.attacked = function (sq, by) {
    var b = this.b, t, i, d, s, p;
    if (by === WHITE) {
      t = sq - 15; if (!(t & 0x88) && b[t] === PAWN) return true;
      t = sq - 17; if (!(t & 0x88) && b[t] === PAWN) return true;
    } else {
      t = sq + 15; if (!(t & 0x88) && b[t] === (PAWN | 8)) return true;
      t = sq + 17; if (!(t & 0x88) && b[t] === (PAWN | 8)) return true;
    }
    var cb = by << 3;
    for (i = 0; i < 8; i++) {
      t = sq + KN[i]; if (!(t & 0x88) && b[t] === (KNIGHT | cb)) return true;
      t = sq + KI[i]; if (!(t & 0x88) && b[t] === (KING | cb)) return true;
    }
    for (i = 0; i < 4; i++) {
      d = BI[i]; s = sq + d;
      while (!(s & 0x88)) {
        p = b[s];
        if (p) { if (p === (BISHOP | cb) || p === (QUEEN | cb)) return true; break; }
        s += d;
      }
      d = RO[i]; s = sq + d;
      while (!(s & 0x88)) {
        p = b[s];
        if (p) { if (p === (ROOK | cb) || p === (QUEEN | cb)) return true; break; }
        s += d;
      }
    }
    return false;
  };

  Pos.prototype.inCheck = function (side) {
    if (side === undefined) side = this.side;
    return this.attacked(this.king[side], side ^ 1);
  };

  function mk(from, to, promo, fl) { return from | (to << 7) | (promo << 14) | (fl << 17); }

  // generate pseudo-legal moves into arr starting at n; returns new n
  Pos.prototype.gen = function (arr, n, capsOnly) {
    var b = this.b, us = this.side, them = us ^ 1, ub = us << 3;
    var sq, p, t, i, d, s, q, fwd, startR, promoR;
    fwd = us === WHITE ? 16 : -16;
    startR = us === WHITE ? 1 : 6; promoR = us === WHITE ? 6 : 1;
    for (sq = 0; sq < 128; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      p = b[sq];
      if (!p || (p >> 3) !== us) continue;
      t = p & 7;
      if (t === PAWN) {
        var r = sq >> 4;
        s = sq + fwd;
        if (!b[s]) {
          if (r === promoR) {
            arr[n++] = mk(sq, s, QUEEN, F_PROMO);
            if (!capsOnly) { arr[n++] = mk(sq, s, KNIGHT, F_PROMO); arr[n++] = mk(sq, s, ROOK, F_PROMO); arr[n++] = mk(sq, s, BISHOP, F_PROMO); }
          } else if (!capsOnly) {
            arr[n++] = mk(sq, s, 0, 0);
            if (r === startR && !b[s + fwd]) arr[n++] = mk(sq, s + fwd, 0, F_DOUBLE);
          }
        }
        for (i = -1; i <= 1; i += 2) {
          s = sq + fwd + i;
          if (s & 0x88) continue;
          q = b[s];
          if (q && (q >> 3) === them) {
            if (r === promoR) {
              arr[n++] = mk(sq, s, QUEEN, F_PROMO | F_CAP);
              if (!capsOnly) { arr[n++] = mk(sq, s, KNIGHT, F_PROMO | F_CAP); arr[n++] = mk(sq, s, ROOK, F_PROMO | F_CAP); arr[n++] = mk(sq, s, BISHOP, F_PROMO | F_CAP); }
            } else arr[n++] = mk(sq, s, 0, F_CAP);
          } else if (s === this.ep) {
            arr[n++] = mk(sq, s, 0, F_CAP | F_EP);
          }
        }
      } else if (t === KNIGHT || t === KING) {
        var offs = t === KNIGHT ? KN : KI;
        for (i = 0; i < 8; i++) {
          s = sq + offs[i];
          if (s & 0x88) continue;
          q = b[s];
          if (!q) { if (!capsOnly) arr[n++] = mk(sq, s, 0, 0); }
          else if ((q >> 3) === them) arr[n++] = mk(sq, s, 0, F_CAP);
        }
        if (t === KING && !capsOnly) {
          if (us === WHITE && sq === 4) {
            if ((this.castle & 1) && !b[5] && !b[6] && b[7] === ROOK && !this.attacked(4, BLACK) && !this.attacked(5, BLACK) && !this.attacked(6, BLACK)) arr[n++] = mk(4, 6, 0, F_CASTLE);
            if ((this.castle & 2) && !b[3] && !b[2] && !b[1] && b[0] === ROOK && !this.attacked(4, BLACK) && !this.attacked(3, BLACK) && !this.attacked(2, BLACK)) arr[n++] = mk(4, 2, 0, F_CASTLE);
          } else if (us === BLACK && sq === 116) {
            if ((this.castle & 4) && !b[117] && !b[118] && b[119] === (ROOK | 8) && !this.attacked(116, WHITE) && !this.attacked(117, WHITE) && !this.attacked(118, WHITE)) arr[n++] = mk(116, 118, 0, F_CASTLE);
            if ((this.castle & 8) && !b[115] && !b[114] && !b[113] && b[112] === (ROOK | 8) && !this.attacked(116, WHITE) && !this.attacked(115, WHITE) && !this.attacked(114, WHITE)) arr[n++] = mk(116, 114, 0, F_CASTLE);
          }
        }
      } else {
        var dirs = t === BISHOP ? BI : t === ROOK ? RO : KI;
        var nd = t === QUEEN ? 8 : 4;
        for (i = 0; i < nd; i++) {
          d = dirs[i]; s = sq + d;
          while (!(s & 0x88)) {
            q = b[s];
            if (!q) { if (!capsOnly) arr[n++] = mk(sq, s, 0, 0); }
            else { if ((q >> 3) === them) arr[n++] = mk(sq, s, 0, F_CAP); break; }
            s += d;
          }
        }
      }
    }
    return n;
  };

  Pos.prototype.make = function (m) {
    var from = m & 127, to = (m >> 7) & 127, promo = (m >> 14) & 7, fl = m >>> 17;
    var b = this.b, us = this.side, sp = this.sp;
    var p = b[from], cap = b[to];
    this.uMove[sp] = m; this.uCastle[sp] = this.castle; this.uEp[sp] = this.ep;
    this.uHalf[sp] = this.half; this.uH1[sp] = this.h1; this.uH2[sp] = this.h2;
    this.hist1[sp] = this.h1;
    var h1 = this.h1, h2 = this.h2;
    if (this.ep >= 0) { h1 ^= ZE1[this.ep & 7]; h2 ^= ZE2[this.ep & 7]; }
    h1 ^= ZC1[this.castle]; h2 ^= ZC2[this.castle];
    if (fl & F_EP) {
      var cs = to + (us === WHITE ? -16 : 16);
      cap = b[cs]; b[cs] = 0;
      h1 ^= Z1[cap * 128 + cs]; h2 ^= Z2[cap * 128 + cs];
      this.uCap[sp] = cap;
    } else {
      this.uCap[sp] = cap;
      if (cap) { h1 ^= Z1[cap * 128 + to]; h2 ^= Z2[cap * 128 + to]; }
    }
    b[from] = 0;
    h1 ^= Z1[p * 128 + from]; h2 ^= Z2[p * 128 + from];
    var np = promo ? (promo | (us << 3)) : p;
    b[to] = np;
    h1 ^= Z1[np * 128 + to]; h2 ^= Z2[np * 128 + to];
    if ((p & 7) === KING) {
      this.king[us] = to;
      if (fl & F_CASTLE) {
        var rf, rt;
        if (to === 6) { rf = 7; rt = 5; } else if (to === 2) { rf = 0; rt = 3; }
        else if (to === 118) { rf = 119; rt = 117; } else { rf = 112; rt = 115; }
        var rk = b[rf]; b[rf] = 0; b[rt] = rk;
        h1 ^= Z1[rk * 128 + rf] ^ Z1[rk * 128 + rt]; h2 ^= Z2[rk * 128 + rf] ^ Z2[rk * 128 + rt];
      }
    }
    this.castle &= CASTLE_MASK[from] & CASTLE_MASK[to];
    h1 ^= ZC1[this.castle]; h2 ^= ZC2[this.castle];
    if (fl & F_DOUBLE) {
      this.ep = from + (us === WHITE ? 16 : -16);
      h1 ^= ZE1[this.ep & 7]; h2 ^= ZE2[this.ep & 7];
    } else this.ep = -1;
    this.half = ((p & 7) === PAWN || cap) ? 0 : this.half + 1;
    if (us === BLACK) this.full++;
    this.side = us ^ 1;
    h1 ^= ZS1; h2 ^= ZS2;
    this.h1 = h1; this.h2 = h2;
    this.sp = sp + 1;
  };

  Pos.prototype.unmake = function () {
    var sp = --this.sp;
    var m = this.uMove[sp];
    var from = m & 127, to = (m >> 7) & 127, promo = (m >> 14) & 7, fl = m >>> 17;
    var b = this.b;
    this.side ^= 1;
    var us = this.side;
    var p = b[to];
    if (promo) p = PAWN | (us << 3);
    b[from] = p;
    if (fl & F_EP) {
      b[to] = 0;
      b[to + (us === WHITE ? -16 : 16)] = this.uCap[sp];
    } else b[to] = this.uCap[sp];
    if ((p & 7) === KING) {
      this.king[us] = from;
      if (fl & F_CASTLE) {
        var rf, rt;
        if (to === 6) { rf = 7; rt = 5; } else if (to === 2) { rf = 0; rt = 3; }
        else if (to === 118) { rf = 119; rt = 117; } else { rf = 112; rt = 115; }
        b[rf] = b[rt]; b[rt] = 0;
      }
    }
    if (us === BLACK) this.full--;
    this.castle = this.uCastle[sp]; this.ep = this.uEp[sp]; this.half = this.uHalf[sp];
    this.h1 = this.uH1[sp]; this.h2 = this.uH2[sp];
  };

  Pos.prototype.makeNull = function () {
    var sp = this.sp;
    this.uMove[sp] = 0; this.uCap[sp] = 0; this.uCastle[sp] = this.castle; this.uEp[sp] = this.ep;
    this.uHalf[sp] = this.half; this.uH1[sp] = this.h1; this.uH2[sp] = this.h2; this.hist1[sp] = this.h1;
    if (this.ep >= 0) { this.h1 ^= ZE1[this.ep & 7]; this.h2 ^= ZE2[this.ep & 7]; }
    this.ep = -1; this.side ^= 1; this.h1 ^= ZS1; this.h2 ^= ZS2; this.half++;
    this.sp = sp + 1;
  };
  Pos.prototype.unmakeNull = function () {
    var sp = --this.sp;
    this.side ^= 1; this.ep = this.uEp[sp]; this.half = this.uHalf[sp];
    this.h1 = this.uH1[sp]; this.h2 = this.uH2[sp];
  };

  Pos.prototype.legalMoves = function () {
    var arr = new Int32Array(256), n = this.gen(arr, 0, false), out = [];
    var us = this.side;
    for (var i = 0; i < n; i++) {
      this.make(arr[i]);
      if (!this.attacked(this.king[us], us ^ 1)) out.push(arr[i]);
      this.unmake();
    }
    return out;
  };

  Pos.prototype.isRepetition = function (count) {
    // positions reachable for repetition: same side to move, since last irreversible move
    var c = 0, lim = Math.max(0, this.sp - this.half);
    for (var i = this.sp - 2; i >= lim; i -= 2) {
      if (this.hist1[i] === this.h1) { c++; if (c >= count) return true; }
    }
    return false;
  };

  Pos.prototype.insufficient = function () {
    var b = this.b, minors = 0, bishopsColors = [0, 0], knights = 0;
    for (var sq = 0; sq < 128; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      var t = b[sq] & 7;
      if (!t || t === KING) continue;
      if (t === PAWN || t === ROOK || t === QUEEN) return false;
      minors++;
      if (t === KNIGHT) knights++;
      else bishopsColors[((sq >> 4) + (sq & 7)) & 1]++;
    }
    if (minors <= 1) return true;
    if (knights === 0 && (bishopsColors[0] === 0 || bishopsColors[1] === 0)) return true;
    return false;
  };

  // ---------- notation ----------
  function moveUci(m) {
    var s = sqName(m & 127) + sqName((m >> 7) & 127);
    var pr = (m >> 14) & 7;
    if (pr) s += ' pnbrqk'[pr];
    return s;
  }

  Pos.prototype.findUci = function (uci) {
    var lm = this.legalMoves();
    for (var i = 0; i < lm.length; i++) if (moveUci(lm[i]) === uci) return lm[i];
    // allow missing promotion letter -> queen
    for (i = 0; i < lm.length; i++) if (moveUci(lm[i]) === uci + 'q') return lm[i];
    return 0;
  };

  // ---------- illegal moves ("anything goes" games) ----------
  Pos.prototype.hasKings = function () {
    var w = false, bk = false;
    for (var sq = 0; sq < 128; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      if (this.b[sq] === KING) w = true; else if (this.b[sq] === (KING | 8)) bk = true;
    }
    return w && bk;
  };

  // play from->to whether or not it is legal. keeps castling / en passant / promotion right when it can.
  Pos.prototype.forceMove = function (from, to, promo) {
    var arr = new Int32Array(256), n = this.gen(arr, 0, false), i;
    for (i = 0; i < n; i++) {
      var g = arr[i];
      if ((g & 127) === from && ((g >> 7) & 127) === to && (((g >> 14) & 7) === (promo || 0) || (!promo && ((g >> 14) & 7) === QUEEN))) { this.make(g); return g; }
    }
    var p = this.b[from], fl = this.b[to] ? F_CAP : 0, r = to >> 4, t = p & 7;
    if (t === PAWN && (r === 7 || r === 0)) { promo = promo || QUEEN; fl |= F_PROMO; } else promo = 0;
    if (t === KING && (from === 4 || from === 116) && (to === from + 2 || to === from - 2)) {
      var rook = to > from ? from + 3 : from - 4;
      if (this.b[rook] === (ROOK | (p & 8))) { fl = F_CASTLE; }
    }
    var m = mk(from, to, promo, fl);
    this.make(m);
    return m;
  };
  Pos.prototype.forceUci = function (u) {
    return this.forceMove(nameSq(u.slice(0, 2)), nameSq(u.slice(2, 4)), u[4] ? ' pnbrqk'.indexOf(u[4]) : 0);
  };
  function cheb(a, b) { return Math.max(Math.abs((a & 7) - (b & 7)), Math.abs((a >> 4) - (b >> 4))); }

  // read a move a model wrote (san or uci) and work out what it would do if illegal moves were allowed.
  // returns { uci, from, to, promo } or null when it can't be played at all (no such piece, off the board...)
  Pos.prototype.resolveForced = function (token) {
    var us = this.side, ub = us << 3, b = this.b;
    var t = String(token).replace(/[+#!?]+$/g, '').replace(/0/g, 'O').replace(/=/g, '').trim();
    var from = -1, to = -1, promo = 0, m;
    var ok = function (f, tt, pr) {
      if (f < 0 || tt < 0 || f === tt) return null;
      var pc = b[f];
      if (!pc || (pc >> 3) !== us) return null;
      if (b[tt] === (KING | ub)) return null; // can't take your own king
      var r = tt >> 4;
      if ((pc & 7) === PAWN && r === (us === WHITE ? 0 : 7)) return null; // a pawn can't go to its own back rank
      if (pr === KING) return null;
      return { from: f, to: tt, promo: pr, uci: sqName(f) + sqName(tt) + (pr ? ' pnbrqk'[pr] : '') };
    };
    if (t === 'O-O' || t === 'O-O-O') {
      var k = us === WHITE ? 4 : 116;
      if (b[k] !== (KING | ub)) return null;
      return ok(k, t === 'O-O' ? k + 2 : k - 2, 0);
    }
    if ((m = t.match(/^([a-h][1-8])([a-h][1-8])([qrbn])?$/))) return ok(nameSq(m[1]), nameSq(m[2]), m[3] ? ' pnbrqk'.indexOf(m[3]) : 0);
    m = t.match(/^([KQRBN])?([a-h])?([1-8])?x?([a-h][1-8])([QRBNqrbn])?$/);
    if (!m) return null;
    var type = m[1] ? ' PNBRQK'.indexOf(m[1]) : PAWN;
    to = nameSq(m[4]);
    promo = m[5] ? ' pnbrqk'.indexOf(m[5].toLowerCase()) : 0;
    var cands = [];
    for (var sq = 0; sq < 128; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      if (b[sq] !== (type | ub)) continue;
      if (m[2] && (sq & 7) !== m[2].charCodeAt(0) - 97) continue;
      if (m[3] && (sq >> 4) !== m[3].charCodeAt(0) - 49) continue;
      cands.push(sq);
    }
    if (!cands.length) return null;
    // prefer a piece that could at least make that move ignoring checks, then the nearest one
    var arr = new Int32Array(256), n = this.gen(arr, 0, false), reach = {};
    for (var i = 0; i < n; i++) if (((arr[i] >> 7) & 127) === to) reach[arr[i] & 127] = 1;
    cands.sort(function (x, y) { return ((reach[y] || 0) - (reach[x] || 0)) || (cheb(x, to) - cheb(y, to)); });
    return ok(cands[0], to, promo);
  };

  // ---------- full anarchy: board edits (summons, events) ----------
  // edits: [[sq, piece]] applied in order. passTurn: the side to move hands over the turn (a summon).
  // pieces are never removed by an edit unless the same edit puts them somewhere else (no direct killing).
  Pos.prototype.applyEdits = function (edits, passTurn) {
    var h1 = this.h1, h2 = this.h2, b = this.b;
    if (this.ep >= 0) { h1 ^= ZE1[this.ep & 7]; h2 ^= ZE2[this.ep & 7]; this.ep = -1; }
    h1 ^= ZC1[this.castle]; h2 ^= ZC2[this.castle];
    for (var i = 0; i < edits.length; i++) {
      var sq = edits[i][0], p = edits[i][1], old = b[sq];
      if (old) { h1 ^= Z1[old * 128 + sq]; h2 ^= Z2[old * 128 + sq]; }
      b[sq] = p;
      if (p) { h1 ^= Z1[p * 128 + sq]; h2 ^= Z2[p * 128 + sq]; }
      if ((p & 7) === KING) this.king[p >> 3] = sq;
      this.castle &= CASTLE_MASK[sq];
    }
    h1 ^= ZC1[this.castle]; h2 ^= ZC2[this.castle];
    if (passTurn) {
      if (this.side === BLACK) this.full++;
      this.side ^= 1; h1 ^= ZS1; h2 ^= ZS2;
    }
    this.half = 0; // repetition can't look back past an edit
    this.h1 = h1; this.h2 = h2;
  };
  var SUMMON_COST = [0, 2, 4, 4, 6, 10, 0];
  var START_POINTS = 2;
  Pos.prototype.canSummon = function (type, sq) {
    if (type < PAWN || type > QUEEN || (sq & 0x88) || this.b[sq]) return false;
    var r = sq >> 4;
    // pawns only on your own half (ranks 2-4 for white, 5-7 for black): no summoning one step from promotion
    if (type === PAWN) return this.side === WHITE ? r >= 1 && r <= 3 : r >= 4 && r <= 6;
    return true;
  };
  Pos.prototype.summon = function (type, sq) { this.applyEdits([[sq, type | (this.side << 3)]], true); };

  function encodeEdits(edits) { return edits.map(function (e) { return sqName(e[0]) + PCH[e[1]]; }).join(','); }
  function decodeEdits(str) {
    if (!str) return [];
    return str.split(',').map(function (t) { return [nameSq(t.slice(0, 2)), PCH.indexOf(t[2])]; });
  }

  // ---------- random events. none of them removes a piece, and kings never move except in mirror world ----------
  var EVENTS = {
    reinforce: { name: 'reinforcements', def: 'each side gets a free pawn on an empty square on its own half.' },
    storm: { name: 'teleport storm', def: 'one random piece of each side (not the king) jumps to a random empty square.' },
    defection: { name: 'defection', def: 'a random piece (not a king) switches sides.' },
    party: { name: 'promotion party', def: 'a random pawn of each side turns into a knight, bishop or rook.' },
    demotion: { name: 'demotion', def: 'a random knight, bishop, rook or queen of each side turns into a pawn.' },
    mirror: { name: 'mirror world', def: 'the whole board flips left to right. castling rights are gone.' },
    quake: { name: 'earthquake', def: 'every piece except the kings shakes one square in a random direction, if there is room.' },
    rain: { name: 'summon rain', def: 'both sides get 3 extra summon points.' },
    swap: { name: 'identity crisis', def: 'every knight becomes a bishop and every bishop becomes a knight.' },
    charge: { name: 'pawn charge', def: 'every pawn of one side steps forward one square, if it can.' }
  };
  function rollEvent(pos, rnd) {
    rnd = rnd || Math.random;
    var b = pos.b, ids = Object.keys(EVENTS);
    var pick = function (a) { return a[Math.floor(rnd() * a.length)]; };
    var squares = function (fn) { var out = []; for (var sq = 0; sq < 128; sq++) { if (sq & 0x88) { sq += 7; continue; } if (fn(sq, b[sq])) out.push(sq); } return out; };
    var pawnOk = function (sq) { var r = sq >> 4; return r > 0 && r < 7; };
    var name = function (p) { return (p & 8 ? 'black' : 'white') + '\'s ' + ['', 'pawn', 'knight', 'bishop', 'rook', 'queen', 'king'][p & 7]; };
    for (var tries = 0; tries < 8; tries++) {
      var id = pick(ids), edits = [], text = [], points = 0, sq, p, c, list;
      if (id === 'reinforce') {
        for (c = 0; c < 2; c++) {
          list = squares(function (s, q) { var r = s >> 4; return !q && (c === WHITE ? r >= 1 && r <= 3 : r >= 4 && r <= 6); });
          if (!list.length) continue;
          sq = pick(list); edits.push([sq, PAWN | (c << 3)]); text.push('a ' + (c ? 'black' : 'white') + ' pawn appears on ' + sqName(sq));
        }
      } else if (id === 'storm') {
        var taken = {};
        for (c = 0; c < 2; c++) {
          list = squares(function (s, q) { return q && (q >> 3) === c && (q & 7) !== KING; });
          if (!list.length) continue;
          var from = pick(list); p = b[from];
          var dests = squares(function (s, q) { return !q && !taken[s] && ((p & 7) !== PAWN || pawnOk(s)); });
          if (!dests.length) continue;
          var to = pick(dests); taken[to] = 1;
          edits.push([from, 0], [to, p]); text.push(name(p) + ' on ' + sqName(from) + ' jumps to ' + sqName(to));
        }
      } else if (id === 'defection') {
        list = squares(function (s, q) { return q && (q & 7) !== KING; });
        if (list.length) { sq = pick(list); p = b[sq]; edits.push([sq, p ^ 8]); text.push(name(p) + ' on ' + sqName(sq) + ' switches sides'); }
      } else if (id === 'party') {
        for (c = 0; c < 2; c++) {
          list = squares(function (s, q) { return q === (PAWN | (c << 3)); });
          if (!list.length) continue;
          sq = pick(list); var t = pick([KNIGHT, BISHOP, ROOK]);
          edits.push([sq, t | (c << 3)]); text.push(name(b[sq]) + ' on ' + sqName(sq) + ' becomes a ' + ['', '', 'knight', 'bishop', 'rook'][t]);
        }
      } else if (id === 'demotion') {
        for (c = 0; c < 2; c++) {
          list = squares(function (s, q) { var t = q & 7; return q && (q >> 3) === c && t >= KNIGHT && t <= QUEEN && pawnOk(s); });
          if (!list.length) continue;
          sq = pick(list); edits.push([sq, PAWN | (c << 3)]); text.push(name(b[sq]) + ' on ' + sqName(sq) + ' becomes a pawn');
        }
      } else if (id === 'mirror') {
        for (var r = 0; r < 8; r++) for (var f = 0; f < 4; f++) {
          var a1 = r * 16 + f, a2 = r * 16 + 7 - f;
          if (b[a1] !== b[a2]) { edits.push([a1, b[a2]], [a2, b[a1]]); }
        }
        if (edits.length) text.push('the board flips left to right');
      } else if (id === 'quake') {
        var nb = Array.prototype.slice.call(b), order = squares(function (s, q) { return q && (q & 7) !== KING; });
        order.sort(function () { return rnd() - 0.5; });
        var moved = 0;
        order.forEach(function (s) {
          var q = nb[s], d = pick(KI), n = s + d;
          if ((n & 0x88) || nb[n] || ((q & 7) === PAWN && !pawnOk(n))) return;
          nb[n] = q; nb[s] = 0; moved++;
        });
        for (sq = 0; sq < 128; sq++) { if (sq & 0x88) { sq += 7; continue; } if (nb[sq] !== b[sq]) edits.push([sq, nb[sq]]); }
        // clear squares first, then fill, so a piece never lands on itself mid-edit
        edits.sort(function (x, y) { return (x[1] ? 1 : 0) - (y[1] ? 1 : 0); });
        if (moved) text.push(moved + ' piece' + (moved === 1 ? '' : 's') + ' shift' + (moved === 1 ? 's' : '') + ' a square');
      } else if (id === 'rain') {
        points = 3; text.push('both sides get 3 summon points');
      } else if (id === 'swap') {
        list = squares(function (s, q) { var t = q & 7; return t === KNIGHT || t === BISHOP; });
        list.forEach(function (s) { var q = b[s]; edits.push([s, (q & 8) | ((q & 7) === KNIGHT ? BISHOP : KNIGHT)]); });
        if (list.length) text.push(list.length + ' knights and bishops trade places in the job market');
      } else if (id === 'charge') {
        c = rnd() < 0.5 ? WHITE : BLACK;
        var fwd = c === WHITE ? 16 : -16;
        list = squares(function (s, q) { return q === (PAWN | (c << 3)); });
        // front pawns first so the ones behind can follow into the gap
        list.sort(function (x, y) { return c === WHITE ? (y >> 4) - (x >> 4) : (x >> 4) - (y >> 4); });
        var occ = Array.prototype.slice.call(b), n2 = 0;
        list.forEach(function (s) { var t2 = s + fwd; if (!(t2 & 0x88) && !occ[t2] && pawnOk(t2)) { occ[t2] = occ[s]; occ[s] = 0; edits.push([s, 0], [t2, PAWN | (c << 3)]); n2++; } });
        if (n2) text.push(n2 + ' ' + (c ? 'black' : 'white') + ' pawn' + (n2 === 1 ? '' : 's') + ' charge' + (n2 === 1 ? 's' : '') + ' forward');
      }
      if (!edits.length && !points) continue;
      return { id: id, name: EVENTS[id].name, text: text.join(', ') + '.', edits: edits, points: points, code: '~' + id + ':' + encodeEdits(edits) };
    }
    return null;
  }

  // long notation for a move that may be illegal: Qd1-h5, Nb1xb5, e7-e8=Q
  Pos.prototype.longName = function (from, to, promo) {
    var p = this.b[from], t = p & 7;
    if (t === KING && (from === 4 || from === 116) && Math.abs(to - from) === 2) return to > from ? 'O-O' : 'O-O-O';
    return (t === PAWN ? '' : ' PNBRQK'[t]) + sqName(from) + (this.b[to] ? 'x' : '-') + sqName(to) + (promo ? '=' + ' PNBRQK'[promo] : ((t === PAWN && ((to >> 4) === 7 || (to >> 4) === 0)) ? '=Q' : ''));
  };

  Pos.prototype.san = function (m, legal) {
    var from = m & 127, to = (m >> 7) & 127, promo = (m >> 14) & 7, fl = m >>> 17;
    var p = this.b[from] & 7, s;
    if (fl & F_CASTLE) s = (to & 7) === 6 ? 'O-O' : 'O-O-O';
    else {
      s = '';
      if (p !== PAWN) {
        s = ' PNBRQK'[p];
        legal = legal || this.legalMoves();
        var sameFile = false, sameRank = false, amb = false;
        for (var i = 0; i < legal.length; i++) {
          var o = legal[i], of = o & 127;
          if (o === m || ((o >> 7) & 127) !== to || of === from || (this.b[of] & 7) !== p) continue;
          amb = true;
          if ((of & 7) === (from & 7)) sameFile = true;
          if ((of >> 4) === (from >> 4)) sameRank = true;
        }
        if (amb) {
          if (!sameFile) s += 'abcdefgh'[from & 7];
          else if (!sameRank) s += (from >> 4) + 1;
          else s += sqName(from);
        }
      } else if (fl & F_CAP) s = 'abcdefgh'[from & 7];
      if (fl & F_CAP) s += 'x';
      s += sqName(to);
      if (promo) s += '=' + ' PNBRQK'[promo];
    }
    this.make(m);
    if (this.inCheck()) s += this.legalMoves().length ? '+' : '#';
    this.unmake();
    return s;
  };

  // ---------- evaluation ----------
  Pos.prototype.evaluate = function () {
    var b = this.b, mg = 0, eg = 0, phase = 0, sq, p, t;
    var wb = 0, bb = 0;
    // pawn file info: min white pawn rank, max black pawn rank (per file), counts
    var wMin = [8, 8, 8, 8, 8, 8, 8, 8], bMax = [-1, -1, -1, -1, -1, -1, -1, -1];
    var wMax = [-1, -1, -1, -1, -1, -1, -1, -1], bMin = [8, 8, 8, 8, 8, 8, 8, 8];
    var wCnt = [0, 0, 0, 0, 0, 0, 0, 0], bCnt = [0, 0, 0, 0, 0, 0, 0, 0];
    for (sq = 0; sq < 128; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      p = b[sq];
      if (!p) continue;
      mg += EMG[p * 128 + sq]; eg += EEG[p * 128 + sq];
      t = p & 7;
      phase += PHASE_INC[t];
      if (t === BISHOP) { if (p & 8) bb++; else wb++; }
      else if (t === PAWN) {
        var r = sq >> 4, f = sq & 7;
        if (p & 8) { bCnt[f]++; if (r > bMax[f]) bMax[f] = r; if (r < bMin[f]) bMin[f] = r; }
        else { wCnt[f]++; if (r < wMin[f]) wMin[f] = r; if (r > wMax[f]) wMax[f] = r; }
      }
    }
    if (wb >= 2) { mg += 30; eg += 50; }
    if (bb >= 2) { mg -= 30; eg -= 50; }
    for (var f2 = 0; f2 < 8; f2++) {
      var l = f2 > 0 ? f2 - 1 : 0, rr = f2 < 7 ? f2 + 1 : 7;
      if (wCnt[f2]) {
        // most advanced white pawn on this file
        var wr = wMax[f2];
        var blocked = false;
        for (var ff = l; ff <= rr; ff++) if (bMax[ff] > wr) { blocked = true; break; }
        if (!blocked) { mg += PASSED_MG[wr]; eg += PASSED_EG[wr]; }
        if (wCnt[f2] > 1) { mg -= 10; eg -= 20; }
        if ((f2 === 0 || !wCnt[f2 - 1]) && (f2 === 7 || !wCnt[f2 + 1])) { mg -= 10; eg -= 12; }
      }
      if (bCnt[f2]) {
        var br = bMin[f2];
        var blocked2 = false;
        for (var fg = l; fg <= rr; fg++) if (wCnt[fg] && wMin[fg] < br) { blocked2 = true; break; }
        if (!blocked2) { mg -= PASSED_MG[7 - br]; eg -= PASSED_EG[7 - br]; }
        if (bCnt[f2] > 1) { mg += 10; eg += 20; }
        if ((f2 === 0 || !bCnt[f2 - 1]) && (f2 === 7 || !bCnt[f2 + 1])) { mg += 10; eg += 12; }
      }
    }
    if (phase > 24) phase = 24;
    var score = ((mg * phase) + (eg * (24 - phase))) / 24 | 0;
    // drawish endgames: scale down when the stronger side has no pawns and little extra
    score += this.side === WHITE ? 10 : -10;
    return this.side === WHITE ? score : -score;
  };

  Pos.prototype.nonPawn = function (side) {
    var b = this.b, cb = side << 3;
    for (var sq = 0; sq < 128; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      var p = b[sq];
      if (p && (p & 8) === cb) { var t = p & 7; if (t !== PAWN && t !== KING) return true; }
    }
    return false;
  };

  // ---------- static exchange ----------
  // least valuable attacker of sq belonging to side, on the current board. returns square or -1
  Pos.prototype.lva = function (sq, side) {
    var b = this.b, cb = side << 3, t, i, s, d, p;
    if (side === WHITE) {
      t = sq - 15; if (!(t & 0x88) && b[t] === PAWN) return t;
      t = sq - 17; if (!(t & 0x88) && b[t] === PAWN) return t;
    } else {
      t = sq + 15; if (!(t & 0x88) && b[t] === (PAWN | 8)) return t;
      t = sq + 17; if (!(t & 0x88) && b[t] === (PAWN | 8)) return t;
    }
    for (i = 0; i < 8; i++) { t = sq + KN[i]; if (!(t & 0x88) && b[t] === (KNIGHT | cb)) return t; }
    var best = -1, bestV = 99999;
    for (i = 0; i < 8; i++) {
      d = KI[i]; s = sq + d;
      while (!(s & 0x88)) {
        p = b[s];
        if (p) {
          if ((p & 8) === cb) {
            var pt = p & 7, diag = i < 4;
            if ((pt === QUEEN) || (diag && pt === BISHOP) || (!diag && pt === ROOK)) {
              if (SEEV[pt] < bestV) { bestV = SEEV[pt]; best = s; }
            }
          }
          break;
        }
        s += d;
      }
    }
    if (best >= 0) return best;
    for (i = 0; i < 8; i++) { t = sq + KI[i]; if (!(t & 0x88) && b[t] === (KING | cb)) return t; }
    return -1;
  };

  // SEE of side capturing on sq (the piece there). gain for 'side'.
  Pos.prototype.seeSquare = function (sq, side) {
    var b = this.b, saved = [], gain = [], dpt = 0;
    var target = b[sq];
    if (!target) return 0;
    var from = this.lva(sq, side);
    if (from < 0) return 0;
    var cur = target, s = side;
    gain[0] = SEEV[cur & 7];
    var onSq = b[from];
    saved.push(from, b[from]); b[from] = 0;
    var occupant = onSq;
    while (true) {
      dpt++;
      s ^= 1;
      var nf = this.lva(sq, s);
      if (nf < 0) break;
      gain[dpt] = SEEV[occupant & 7] - gain[dpt - 1];
      occupant = b[nf];
      saved.push(nf, b[nf]); b[nf] = 0;
      if ((occupant & 7) === KING) {
        // king can only capture if square not defended further
        var more = this.lva(sq, s ^ 1);
        if (more >= 0) { dpt++; gain[dpt] = 99999; break; }
      }
    }
    for (var i = saved.length - 2; i >= 0; i -= 2) b[saved[i]] = saved[i + 1];
    while (--dpt) gain[dpt - 1] = -Math.max(-gain[dpt - 1], gain[dpt]);
    return gain[0];
  };

  // how much material can the side to move win right away by a capture (best SEE over targets)
  Pos.prototype.maxThreat = function () {
    var b = this.b, us = this.side, them = us ^ 1, best = 0;
    for (var sq = 0; sq < 128; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      var p = b[sq];
      if (!p || (p >> 3) !== them || (p & 7) === KING) continue;
      var g = this.seeSquare(sq, us);
      if (g > best) best = g;
    }
    return best;
  };

  // ---------- transposition table ----------
  var TT_BITS = 19, TT_SIZE = 1 << TT_BITS, TT_MASK = TT_SIZE - 1;
  var ttKey = new Int32Array(TT_SIZE), ttMove = new Int32Array(TT_SIZE), ttScore = new Int16Array(TT_SIZE);
  var ttDepth = new Int8Array(TT_SIZE), ttFlag = new Int8Array(TT_SIZE);
  var TT_EXACT = 1, TT_LOWER = 2, TT_UPPER = 3;
  function ttClear() { ttKey.fill(0); ttMove.fill(0); ttFlag.fill(0); ttDepth.fill(0); }

  // ---------- search ----------
  var S = {
    pos: null, nodes: 0, stop: false, deadline: 0, nodeLimit: 0,
    killers: new Int32Array(MAXPLY * 2), history: new Int32Array(16 * 128),
    moves: new Int32Array(MAXPLY * 256), scores: new Int32Array(MAXPLY * 256),
    rootPly: 0
  };

  function now() { return (typeof performance !== 'undefined' ? performance.now() : Date.now()); }

  function checkTime() {
    if ((S.nodes & 1023) === 0) {
      if (now() > S.deadline || (S.nodeLimit && S.nodes > S.nodeLimit)) S.stop = true;
    }
  }

  function scoreMoves(pos, base, n, ttm, ply) {
    var b = pos.b, mv = S.moves, sc = S.scores;
    var k1 = S.killers[ply * 2], k2 = S.killers[ply * 2 + 1];
    for (var i = base; i < base + n; i++) {
      var m = mv[i];
      if (m === ttm) { sc[i] = 2000000; continue; }
      var fl = m >>> 17, to = (m >> 7) & 127, from = m & 127;
      if (fl & F_CAP) {
        var victim = (fl & F_EP) ? PAWN : (b[to] & 7);
        sc[i] = 1000000 + VAL[victim] * 10 - (b[from] & 7);
        if (fl & F_PROMO) sc[i] += 9000;
      } else if (fl & F_PROMO) {
        sc[i] = ((m >> 14) & 7) === QUEEN ? 950000 : -100000;
      } else if (m === k1) sc[i] = 900000;
      else if (m === k2) sc[i] = 800000;
      else sc[i] = S.history[b[from] * 128 + to];
    }
  }

  function pick(base, i, end) {
    var mv = S.moves, sc = S.scores, bi = i, bs = sc[i];
    for (var j = i + 1; j < end; j++) if (sc[j] > bs) { bs = sc[j]; bi = j; }
    if (bi !== i) {
      var t = mv[i]; mv[i] = mv[bi]; mv[bi] = t;
      t = sc[i]; sc[i] = sc[bi]; sc[bi] = t;
    }
    return mv[i];
  }

  function qsearch(pos, alpha, beta, ply) {
    S.nodes++; checkTime();
    if (S.stop) return 0;
    var inChk = pos.inCheck();
    var stand = 0;
    if (ply >= MAXPLY - 1) return pos.evaluate();
    if (!inChk) {
      stand = pos.evaluate();
      if (stand >= beta) return stand;
      if (stand > alpha) alpha = stand;
    }
    var base = ply * 256;
    var n = pos.gen(S.moves, base, !inChk) - base;
    scoreMoves(pos, base, n, 0, ply);
    var us = pos.side, legal = 0, best = inChk ? -INF : stand;
    for (var i = base; i < base + n; i++) {
      var m = pick(base, i, base + n);
      var fl = m >>> 17;
      if (!inChk && (fl & F_CAP)) {
        var victim = (fl & F_EP) ? PAWN : (pos.b[(m >> 7) & 127] & 7);
        if (stand + VAL[victim] + 200 < alpha && !(fl & F_PROMO)) continue;
        // skip clearly losing captures
        var att = pos.b[m & 127] & 7;
        if (att !== KING && VAL[att] > VAL[victim] && seeCapture(pos, m) < 0) continue;
      }
      pos.make(m);
      if (pos.attacked(pos.king[us], us ^ 1)) { pos.unmake(); continue; }
      legal++;
      var sc = -qsearch(pos, -beta, -alpha, ply + 1);
      pos.unmake();
      if (S.stop) return 0;
      if (sc > best) {
        best = sc;
        if (sc > alpha) { alpha = sc; if (sc >= beta) return sc; }
      }
    }
    if (inChk && legal === 0) return -MATE + ply;
    return best;
  }

  function seeCapture(pos, m) {
    // SEE of making capture m: value captured minus what we lose on that square afterwards
    var from = m & 127, to = (m >> 7) & 127, b = pos.b;
    var victim = b[to] & 7, mover = b[from];
    var us = pos.side;
    var savedTo = b[to];
    b[to] = mover; b[from] = 0;
    var back = pos.seeSquare(to, us ^ 1);
    b[from] = mover; b[to] = savedTo;
    return SEEV[victim] - Math.max(0, back);
  }

  function search(pos, depth, alpha, beta, ply, allowNull) {
    var pvNode = beta - alpha > 1;
    if (ply > 0) {
      if (pos.half >= 100 || pos.isRepetition(1) || pos.insufficient()) return 0;
      // mate distance pruning
      var ma = -MATE + ply, mb = MATE - ply - 1;
      if (ma > alpha) alpha = ma;
      if (mb < beta) beta = mb;
      if (alpha >= beta) return alpha;
    }
    var inChk = pos.inCheck();
    if (inChk) depth++;
    if (depth <= 0) return qsearch(pos, alpha, beta, ply);
    S.nodes++; checkTime();
    if (S.stop) return 0;
    if (ply >= MAXPLY - 2) return pos.evaluate();

    var idx = pos.h1 & TT_MASK, ttm = 0;
    if (ttKey[idx] === pos.h2) {
      ttm = ttMove[idx];
      if (ply > 0 && ttDepth[idx] >= depth && !pvNode) {
        var ts = ttScore[idx];
        if (ts > MATE_BOUND) ts -= ply; else if (ts < -MATE_BOUND) ts += ply;
        var tf = ttFlag[idx];
        if (tf === TT_EXACT || (tf === TT_LOWER && ts >= beta) || (tf === TT_UPPER && ts <= alpha)) return ts;
      }
    }

    var staticEval = inChk ? -INF : pos.evaluate();
    var us = pos.side;

    if (!pvNode && !inChk && ply > 0) {
      // reverse futility
      if (depth <= 4 && staticEval - 90 * depth >= beta && Math.abs(beta) < MATE_BOUND) return staticEval;
      // null move
      if (allowNull && depth >= 3 && staticEval >= beta && pos.nonPawn(us)) {
        var R = 3 + (depth >= 7 ? 1 : 0);
        pos.makeNull();
        var ns = -search(pos, depth - 1 - R, -beta, -beta + 1, ply + 1, false);
        pos.unmakeNull();
        if (S.stop) return 0;
        if (ns >= beta) return ns >= MATE_BOUND ? beta : ns;
      }
    }

    // internal iterative reduction: no tt move at high depth
    if (!ttm && depth >= 5 && pvNode) depth--;

    var base = ply * 256;
    var n = pos.gen(S.moves, base, false) - base;
    scoreMoves(pos, base, n, ttm, ply);
    var legal = 0, best = -INF, bestMove = 0, oldAlpha = alpha;
    var futile = !pvNode && !inChk && depth <= 3 && staticEval + 120 * depth <= alpha;

    for (var i = base; i < base + n; i++) {
      var m = pick(base, i, base + n);
      var fl = m >>> 17;
      var quiet = !(fl & (F_CAP | F_PROMO));
      pos.make(m);
      if (pos.attacked(pos.king[us], us ^ 1)) { pos.unmake(); continue; }
      legal++;
      var givesCheck = pos.attacked(pos.king[us ^ 1], us);
      if (futile && quiet && legal > 1 && !givesCheck) { pos.unmake(); continue; }
      // late move pruning at shallow depth
      if (!pvNode && !inChk && quiet && !givesCheck && depth <= 3 && legal > 4 + depth * depth * 2 && best > -MATE_BOUND) { pos.unmake(); continue; }
      var sc;
      if (legal === 1) {
        sc = -search(pos, depth - 1, -beta, -alpha, ply + 1, true);
      } else {
        var red = 0;
        if (depth >= 3 && quiet && !inChk && !givesCheck && legal > 3) {
          red = Math.floor(0.7 + Math.log(depth) * Math.log(legal) / 2.4);
          if (pvNode) red--;
          if (red < 0) red = 0;
          if (red > depth - 2) red = depth - 2;
        }
        sc = -search(pos, depth - 1 - red, -alpha - 1, -alpha, ply + 1, true);
        if (sc > alpha && red > 0) sc = -search(pos, depth - 1, -alpha - 1, -alpha, ply + 1, true);
        if (sc > alpha && sc < beta) sc = -search(pos, depth - 1, -beta, -alpha, ply + 1, true);
      }
      pos.unmake();
      if (S.stop) return 0;
      if (sc > best) {
        best = sc; bestMove = m;
        if (sc > alpha) {
          alpha = sc;
          if (sc >= beta) {
            if (quiet) {
              if (S.killers[ply * 2] !== m) { S.killers[ply * 2 + 1] = S.killers[ply * 2]; S.killers[ply * 2] = m; }
              var hi = pos.b[m & 127] * 128 + ((m >> 7) & 127);
              S.history[hi] += depth * depth;
              if (S.history[hi] > 400000) for (var h = 0; h < S.history.length; h++) S.history[h] >>= 1;
            }
            break;
          }
        }
      }
    }
    if (legal === 0) return inChk ? -MATE + ply : 0;

    var flag = best >= beta ? TT_LOWER : (best > oldAlpha ? TT_EXACT : TT_UPPER);
    if (ttKey[idx] !== pos.h2 || depth >= ttDepth[idx] || flag === TT_EXACT) {
      var st = best;
      if (st > MATE_BOUND) st += ply; else if (st < -MATE_BOUND) st -= ply;
      ttKey[idx] = pos.h2; ttMove[idx] = bestMove || ttm; ttScore[idx] = st; ttDepth[idx] = depth; ttFlag[idx] = flag;
    }
    return best;
  }

  function pvFromTT(pos, first, maxLen) {
    var line = [], made = 0;
    if (first) { line.push(first); pos.make(first); made++; }
    var seen = {};
    while (line.length < maxLen) {
      var idx = pos.h1 & TT_MASK;
      if (ttKey[idx] !== pos.h2) break;
      var m = ttMove[idx];
      if (!m || seen[pos.h1]) break;
      seen[pos.h1] = 1;
      var lm = pos.legalMoves();
      if (lm.indexOf(m) < 0) break;
      line.push(m); pos.make(m); made++;
    }
    while (made--) pos.unmake();
    return line;
  }

  function resetSearch(timeMs, nodeLimit) {
    S.nodes = 0; S.stop = false; S.deadline = now() + timeMs; S.nodeLimit = nodeLimit || 0;
    S.killers.fill(0);
    for (var i = 0; i < S.history.length; i++) S.history[i] >>= 2;
  }

  // standard best-move search with iterative deepening + aspiration windows
  function bestMove(pos, timeMs, maxDepth) {
    resetSearch(timeMs);
    var legal = pos.legalMoves();
    if (!legal.length) return null;
    var best = legal[0], bestScore = 0, done = 0, prev = 0;
    for (var d = 1; d <= maxDepth; d++) {
      var alpha = -INF, beta = INF, delta = 35;
      if (d >= 4) { alpha = prev - delta; beta = prev + delta; }
      var sc;
      while (true) {
        sc = search(pos, d, alpha, beta, 0, false);
        if (S.stop) break;
        if (sc <= alpha) { alpha = Math.max(-INF, alpha - delta * 3); delta *= 3; }
        else if (sc >= beta) { beta = Math.min(INF, beta + delta * 3); delta *= 3; }
        else break;
      }
      if (S.stop) break;
      var idx = pos.h1 & TT_MASK;
      if (ttKey[idx] === pos.h2 && ttMove[idx]) best = ttMove[idx];
      bestScore = sc; prev = sc; done = d;
      if (Math.abs(sc) > MATE_BOUND && d > 6) break;
      // stop early if we likely can't finish the next depth
      if (now() > S.deadline - (timeMs * 0.45)) break;
    }
    return { move: best, score: bestScore, depth: done, nodes: S.nodes, pv: pvFromTT(pos, best, 12) };
  }

  // search every root move with an exact score. returns [{m, score}] sorted best first
  // search every root move with an exact score. returns {list: [{m, score, depth}] sorted best first, depth}.
  // pass an earlier result as 'resume' to keep deepening from where it stopped.
  function searchAll(pos, timeMs, maxDepth, minDepth, resume) {
    resetSearch(timeMs);
    var results, completed;
    if (resume && resume.list.length) {
      results = resume.list.map(function (r) { return { m: r.m, score: r.score, depth: r.depth }; });
      completed = resume.depth;
    } else {
      var legal = pos.legalMoves();
      results = legal.map(function (m) { return { m: m, score: 0, depth: 0 }; });
      completed = 0;
      if (!legal.length) return { list: results, depth: 0 };
    }
    minDepth = minDepth || 1;
    for (var d = completed + 1; d <= maxDepth; d++) {
      var temp = [];
      // search previous best first so the tt fills well
      results.sort(function (a, b) { return b.score - a.score; });
      var top = results[0].score;
      for (var i = 0; i < results.length; i++) {
        var r = results[i];
        // after an illegal move a king can be left hanging: taking it ends the game, no search needed
        if ((pos.b[(r.m >> 7) & 127] & 7) === KING) { temp.push(MATE - 1); continue; }
        // a move already 3.5+ pawns behind gets a shallower look: its grade won't change and the time goes to the rest
        var sd = (d >= 5 && Math.abs(top) < MATE_BOUND && r.score < top - 350) ? d - 2 : d;
        pos.make(r.m);
        var sc;
        if (sd >= 3) {
          var a = r.score - 60, bt = r.score + 60, delta = 60;
          while (true) {
            sc = -search(pos, sd - 1, -bt, -a, 1, true);
            if (S.stop) break;
            if (sc <= a) { a = Math.max(-INF, a - delta * 4); delta *= 4; }
            else if (sc >= bt) { bt = Math.min(INF, bt + delta * 4); delta *= 4; }
            else break;
          }
        } else sc = -search(pos, sd - 1, -INF, INF, 1, true);
        pos.unmake();
        if (S.stop && d > minDepth) break;
        temp.push(sc);
      }
      if (temp.length === results.length && (!S.stop || d <= minDepth)) {
        for (var j = 0; j < results.length; j++) { results[j].score = temp[j]; results[j].depth = d; }
        completed = d;
      }
      if (S.stop && d >= minDepth) break;
      S.stop = false;
      if (d >= minDepth && now() > S.deadline - timeMs * 0.4) break;
      // a forced mate everywhere? no need to go deeper
      var allMate = results.every(function (x) { return Math.abs(x.score) > MATE_BOUND; });
      if (allMate && d >= 4) break;
    }
    results.sort(function (a, b) { return b.score - a.score; });
    return { list: results, depth: completed };
  }

  // ---------- win probability & classification ----------
  function scoreToCp(sc) {
    if (sc > MATE_BOUND) return 10000 - (MATE - sc);
    if (sc < -MATE_BOUND) return -10000 + (MATE + sc);
    return sc;
  }
  function winProb(sc) {
    if (sc > MATE_BOUND) return 1;
    if (sc < -MATE_BOUND) return 0;
    return 1 / (1 + Math.exp(-0.00368208 * sc));
  }
  function mateIn(sc) {
    if (sc > MATE_BOUND) return Math.ceil((MATE - sc) / 2);
    if (sc < -MATE_BOUND) return -Math.ceil((MATE + sc) / 2);
    return 0;
  }

  var CATEGORIES = [
    { id: 'brilliant', name: 'brilliant', glyph: '!!', nag: 3 },
    { id: 'great', name: 'great', glyph: '!', nag: 1 },
    { id: 'tricky', name: 'tricky', glyph: '!?', nag: 5 },
    { id: 'best', name: 'best', glyph: 'star', nag: 0 },
    { id: 'excellent', name: 'excellent', glyph: 'up', nag: 0 },
    { id: 'good', name: 'good', glyph: 'check', nag: 0 },
    { id: 'book', name: 'book', glyph: 'book', nag: 0 },
    { id: 'forced', name: 'forced', glyph: 'arrow', nag: 0 },
    { id: 'inaccuracy', name: 'inaccuracy', glyph: '?!', nag: 6 },
    { id: 'mistake', name: 'mistake', glyph: '?', nag: 2 },
    { id: 'miss', name: 'miss', glyph: 'x', nag: 2 },
    { id: 'blunder', name: 'blunder', glyph: '??', nag: 4 }
  ];

  // classify every move in an analysis. a = { moves: [{uci, score, sac, trap, capture, recapture}], book: [uci], legalCount }
  function classifyAll(a) {
    var list = a.moves;
    if (!list.length) return {};
    var bestScore = list[0].score;
    for (var i = 1; i < list.length; i++) if (list[i].score > bestScore) bestScore = list[i].score;
    var wpBest = winProb(bestScore);
    var sorted = list.slice().sort(function (x, y) { return y.score - x.score; });
    var second = sorted.length > 1 ? sorted[1].score : null;
    var out = {};
    for (i = 0; i < list.length; i++) {
      var mv = list[i];
      var wp = winProb(mv.score);
      var loss = Math.max(0, wpBest - wp);
      // a slower forced mate is still essentially best
      if (bestScore > MATE_BOUND && mv.score > MATE_BOUND) loss = Math.min(loss, 0.004 * (mateIn(mv.score) - mateIn(bestScore)));
      var isTop = mv.score >= bestScore;
      var cpDiff = Math.min(2000, scoreToCp(bestScore) - scoreToCp(mv.score));
      var cat;
      if (mv.kingCapture) cat = 'regicide';
      else if (a.legalCount === 1) cat = 'forced';
      else if (a.book && a.book.indexOf(mv.uci) >= 0) cat = 'book';
      else if (mv.sac && loss <= 0.02 && wp >= 0.5 && wpBest < 0.97 && !(mv.score > MATE_BOUND && bestScore > MATE_BOUND && mateIn(mv.score) <= 1 && false)) cat = 'brilliant';
      else if (isTop && second !== null && !mv.recapture && !mv.free && wpBest - winProb(second) >= 0.12 && wpBest >= 0.3 && wpBest < 0.985) cat = 'great';
      else if (mv.trap && loss <= 0.05) cat = 'tricky';
      // win chance flattens out in won/lost positions, so "best" and "excellent" also need the raw eval to be close
      else if (isTop || (loss <= 0.0025 && cpDiff <= 20)) cat = 'best';
      else if (loss <= 0.02 && cpDiff < 250) cat = 'excellent';
      else if (loss <= 0.05) cat = 'good';
      else if (loss >= 0.1 && wpBest >= 0.75 && wp >= 0.4) cat = 'miss';
      else if (loss <= 0.1) cat = 'inaccuracy';
      else if (loss <= 0.2) cat = 'mistake';
      else cat = 'blunder';
      out[mv.uci] = { cat: cat, loss: loss, wp: wp, wpBest: wpBest };
    }
    return out;
  }

  // grade a move played under "anything goes" rules. bestLegal: best legal score before it (mover's side).
  // after: the score after it, mover's side. ownCapture: it took one of its own pieces. kingCapture: it took a king.
  var ILLEGAL = ['rilliant', 'i-tricky', 'i-good', 'i-mistake', 'i-blunder', 'friendly-fire', 'regicide'];
  function classifyIllegal(bestLegal, after, ownCapture, kingCapture) {
    var wb = winProb(bestLegal), wa = winProb(after), d = wa - wb, cat;
    // win chance flattens out in won/lost positions, so big swings in raw eval still count
    var cpd = scoreToCp(after) - scoreToCp(bestLegal);
    if (kingCapture) cat = 'regicide';
    else if (ownCapture) cat = 'friendly-fire';
    else if (d >= 0.10) cat = 'rilliant';
    else if (d >= 0.02 || cpd >= 250) cat = 'i-tricky';
    else if (d < -0.20 || cpd <= -800) cat = 'i-blunder';
    else if (d < -0.05 || cpd <= -250) cat = 'i-mistake';
    else cat = 'i-good';
    return { cat: cat, loss: Math.max(0, -d), gain: Math.max(0, d), wp: wa, wpBest: wb };
  }

  function accuracyFromLoss(loss) {
    var l = loss * 100;
    var acc = 103.1668 * Math.exp(-0.04354 * l) - 3.1669;
    return Math.max(0, Math.min(100, acc));
  }

  // ---------- opening book (small, for "book" moves and engine variety) ----------
  var BOOK_LINES = [
    'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 d7d6',
    'e2e4 e7e5 g1f3 b8c6 f1b5 g8f6 e1g1 f6e4 d2d4 e4d6',
    'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 g8f6 d2d4 e5d4',
    'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 d2d3 f8c5 c2c3 d7d6',
    'e2e4 e7e5 g1f3 b8c6 d2d4 e5d4 f3d4 g8f6 d4c6 b7c6',
    'e2e4 e7e5 g1f3 g8f6 f3e5 d7d6 e5f3 f6e4 d2d4 d6d5',
    'e2e4 e7e5 b1c3 g8f6 g1f3 b8c6',
    'e2e4 e7e5 f2f4 e5f4 g1f3 g7g5',
    'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 a7a6 c1e3 e7e5',
    'e2e4 c7c5 g1f3 b8c6 d2d4 c5d4 f3d4 g8f6 b1c3 e7e5',
    'e2e4 c7c5 g1f3 e7e6 d2d4 c5d4 f3d4 a7a6',
    'e2e4 c7c5 b1c3 b8c6 g2g3 g7g6 f1g2 f8g7',
    'e2e4 c7c5 c2c3 g8f6 e4e5 f6d5 d2d4 c5d4',
    'e2e4 e7e6 d2d4 d7d5 b1c3 g8f6 c1g5 f8e7 e4e5 f6d7',
    'e2e4 e7e6 d2d4 d7d5 e4e5 c7c5 c2c3 b8c6',
    'e2e4 c7c6 d2d4 d7d5 b1c3 d5e4 c3e4 c8f5 e4g3 f5g6',
    'e2e4 c7c6 d2d4 d7d5 e4e5 c8f5 g1f3 e7e6',
    'e2e4 d7d5 e4d5 d8d5 b1c3 d5a5 d2d4 g8f6',
    'e2e4 g7g6 d2d4 f8g7 b1c3 d7d6',
    'e2e4 d7d6 d2d4 g8f6 b1c3 g7g6',
    'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c1g5 f8e7 e2e3 e8g8',
    'd2d4 d7d5 c2c4 c7c6 g1f3 g8f6 b1c3 d5c4 a2a4 c8f5',
    'd2d4 d7d5 c2c4 d5c4 g1f3 g8f6 e2e3 e7e6 f1c4 c7c5',
    'd2d4 d7d5 g1f3 g8f6 c1f4 e7e6 e2e3 c7c5',
    'd2d4 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6 g1f3 e8g8 f1e2 e7e5',
    'd2d4 g8f6 c2c4 e7e6 b1c3 f8b4 e2e3 e8g8 f1d3 d7d5',
    'd2d4 g8f6 c2c4 e7e6 g1f3 b7b6 g2g3 c8b7 f1g2 f8e7',
    'd2d4 g8f6 c2c4 c7c5 d4d5 e7e6 b1c3 e6d5 c4d5 d7d6',
    'd2d4 g8f6 c2c4 e7e6 g2g3 d7d5 f1g2 f8e7',
    'd2d4 f7f5 g2g3 g8f6 f1g2 g7g6',
    'c2c4 e7e5 b1c3 g8f6 g1f3 b8c6 g2g3 d7d5',
    'c2c4 g8f6 b1c3 e7e6 e2e4 d7d5',
    'c2c4 c7c5 g1f3 b8c6 b1c3 g7g6',
    'g1f3 d7d5 g2g3 g8f6 f1g2 c7c6 e1g1 c8g4',
    'g1f3 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6',
    'e2e4 e7e5 g1f3 d7d6 d2d4 g8f6 b1c3 b8d7',
    'e2e4 b8c6 d2d4 d7d5 b1c3 d5e4',
    'b2b3 e7e5 c1b2 b8c6 e2e3 g8f6',
    'g2g3 d7d5 f1g2 g8f6 g1f3 c7c6'
  ];
  var BOOK = null;
  function buildBook() {
    BOOK = {};
    var p = new Pos();
    for (var i = 0; i < BOOK_LINES.length; i++) {
      p.load(START_FEN);
      var mv = BOOK_LINES[i].split(' ');
      for (var j = 0; j < mv.length; j++) {
        var k = p.key();
        var m = p.findUci(mv[j]);
        if (!m) break;
        if (!BOOK[k]) BOOK[k] = [];
        if (BOOK[k].indexOf(mv[j]) < 0) BOOK[k].push(mv[j]);
        p.make(m);
      }
    }
  }
  function bookMoves(pos) { if (!BOOK) buildBook(); return (BOOK[pos.key()] || []).slice(); }

  // ---------- game helpers ----------
  function plainUci(tok) {
    if (!tok) return null;
    tok = tok.split('|')[0];
    if (tok[0] === '@') return null;
    return tok.replace('!', '');
  }
  function buildPos(startFen, moves) {
    var p = new Pos().load(startFen || START_FEN);
    for (var i = 0; i < moves.length; i++) {
      // a history entry: "e2e4" legal move, "!e1e5" anything-goes move, "@Nf5" summon,
      // each optionally followed by "|~event:edits" for an event that happened right after it
      var parts = moves[i].split('|'), tok = parts[0];
      if (tok[0] === '!') p.forceUci(tok.slice(1));
      else if (tok[0] === '@') p.summon(' PNBRQK'.indexOf(tok[1]), nameSq(tok.slice(2, 4)));
      else {
        var m = p.findUci(tok);
        if (!m) throw new Error('illegal move in history: ' + moves[i]);
        p.make(m);
      }
      for (var k = 1; k < parts.length; k++) {
        if (parts[k][0] === '~') p.applyEdits(decodeEdits(parts[k].slice(parts[k].indexOf(':') + 1)), false);
      }
    }
    return p;
  }

  // ---------- full position analysis (used for classification + "every move") ----------
  // onProgress (optional) gets a quick first result after ~0.1s so a grade can show right away;
  // the returned result is the deeper one, with traps checked.
  function analyze(startFen, moves, timeMs, lastMoveUci, onProgress) {
    var pos = buildPos(startFen, moves);
    if (!pos.hasKings()) return { fen: pos.fen(), side: pos.side, legalCount: 0, moves: [], depth: 0, book: [], bestPv: [], evalScore: -MATE, terminal: 'king' };
    var legal = pos.legalMoves();
    var res = { fen: pos.fen(), side: pos.side, legalCount: legal.length, moves: [], depth: 0, book: bookMoves(pos), bestPv: [], evalScore: 0 };
    if (!legal.length) {
      res.terminal = pos.inCheck() ? 'mate' : 'stalemate';
      res.evalScore = pos.inCheck() ? -MATE : 0;
      return res;
    }
    var t0 = now();
    lastMoveUci = plainUci(lastMoveUci);
    var ctx = { pos: pos, legal: legal, lastTo: lastMoveUci ? nameSq(lastMoveUci.slice(2, 4)) : -1, lastWasCapture: false, threatBefore: 0 };
    if (moves.length && lastMoveUci && moves[moves.length - 1].indexOf('|') < 0 && moves[moves.length - 1][0] !== '!') {
      // was the previous move a capture? (for "recapture" exclusion of great moves)
      var prev = buildPos(startFen, moves.slice(0, -1));
      var pm = prev.findUci(moves[moves.length - 1]);
      ctx.lastWasCapture = !!(pm && ((pm >>> 17) & F_CAP));
    }
    pos.makeNull(); ctx.threatBefore = pos.maxThreat(); pos.unmakeNull();

    var quickMs = Math.min(150, timeMs * 0.2);
    var sa = searchAll(pos, quickMs, 64, 2);
    if (onProgress && timeMs > quickMs * 2) {
      fillMoves(res, sa, ctx);
      res.provisional = true;
      onProgress(res);
    }
    sa = searchAll(pos, Math.max(20, timeMs * 0.72 - (now() - t0)), 64, 2, sa);
    res = { fen: res.fen, side: res.side, legalCount: res.legalCount, moves: [], depth: 0, book: res.book, bestPv: [], evalScore: 0 };
    fillMoves(res, sa, ctx);

    // tricky: for decent moves, look for a tempting reply that actually loses for the opponent
    var bestScore = sa.list[0].score;
    var trapDepth = Math.max(1, Math.min(sa.depth - 2, 6));
    for (var i = 0; i < res.moves.length; i++) {
      if (now() - t0 > timeMs * 1.15) break;
      var mv = res.moves[i];
      var loss = winProb(bestScore) - winProb(mv.score);
      if (loss > 0.05 || Math.abs(mv.score) > MATE_BOUND) continue;
      var trap = findTrap(pos, sa.list[i].m, mv.score, trapDepth, Math.max(40, timeMs * 0.05));
      if (trap) mv.trap = trap;
    }
    return res;
  }

  function fillMoves(res, sa, ctx) {
    var pos = ctx.pos;
    res.moves = [];
    res.depth = sa.depth;
    for (var i = 0; i < sa.list.length; i++) {
      var r = sa.list[i], m = r.m, fl = m >>> 17, to = (m >> 7) & 127;
      var captured = (fl & F_EP) ? 100 : ((fl & F_CAP) ? SEEV[pos.b[to] & 7] : 0);
      if ((pos.b[to] & 7) === KING) {
        res.moves.push({ uci: moveUci(m), san: pos.longName(m & 127, to, 0).replace('-', 'x'), score: r.score, cp: scoreToCp(r.score), mate: 1, sac: false, trap: null, capture: true, free: true, kingCapture: true, recapture: false });
        continue;
      }
      var san = pos.san(m, ctx.legal);
      pos.make(m);
      // material the opponent can now win by capturing, beyond what was already loose
      var threatAfter = pos.maxThreat();
      var givesMate = pos.inCheck() && pos.legalMoves().length === 0;
      pos.unmake();
      var promoGain = ((m >> 14) & 7) ? SEEV[(m >> 14) & 7] - 100 : 0;
      var sac = !givesMate && (threatAfter - captured - promoGain) >= 200 && threatAfter >= ctx.threatBefore + 150;
      // grabbing loose material is never "great", it's just taking what was offered
      var free = !!(fl & F_CAP) && !(fl & F_EP) && seeCapture(pos, m) >= 200;
      res.moves.push({
        uci: moveUci(m), san: san, score: r.score, cp: scoreToCp(r.score), mate: mateIn(r.score),
        sac: sac, trap: null, capture: !!(fl & F_CAP), free: free, kingCapture: (pos.b[to] & 7) === KING,
        recapture: !!(fl & F_CAP) && ctx.lastWasCapture && to === ctx.lastTo
      });
    }
    res.bestPv = pvFromTT(pos, sa.list[0].m, 10).map(moveUci);
    res.evalScore = sa.list[0].score;
  }

  // ---------- style mode: the engine plays one grade of move on purpose ----------
  var STYLE_CHAIN = {
    brilliant: ['brilliant', 'great', 'tricky', 'best', 'excellent', 'good'],
    great: ['great', 'brilliant', 'best', 'tricky', 'excellent', 'good'],
    tricky: ['tricky', 'brilliant', 'great', 'best', 'excellent', 'good'],
    best: ['best', 'great', 'brilliant', 'tricky', 'excellent', 'good'],
    excellent: ['excellent', 'good', 'best', 'tricky', 'great', 'brilliant'],
    good: ['good', 'excellent', 'inaccuracy', 'best', 'tricky'],
    inaccuracy: ['inaccuracy', 'good', 'mistake', 'miss', 'excellent', 'blunder'],
    mistake: ['mistake', 'inaccuracy', 'miss', 'blunder', 'good'],
    miss: ['miss', 'mistake', 'inaccuracy', 'blunder'],
    blunder: ['blunder', 'mistake', 'miss', 'inaccuracy', 'good']
  };
  var STYLE_TOP = { brilliant: 1, great: 1, tricky: 1, best: 1 };
  // win chance lost that a style aims for when it has to settle for a neighbouring grade
  var STYLE_AIM = { excellent: 0.01, good: 0.035, inaccuracy: 0.075, mistake: 0.15, miss: 0.15, blunder: 1 };
  function pickStyled(a, style) {
    if (!a.moves.length) return null;
    // a king left hanging by an illegal move gets taken whatever the style
    for (var k = 0; k < a.moves.length; k++) if (a.moves[k].kingCapture) return { uci: a.moves[k].uci, got: 'regicide' };
    // book moves would hide what a move really is, so the style ignores the book
    var cl = classifyAll({ moves: a.moves, book: [], legalCount: a.legalCount });
    var chain = STYLE_CHAIN[style] || [style];
    for (var c = 0; c < chain.length; c++) {
      var group = a.moves.filter(function (m) { return cl[m.uci].cat === chain[c]; });
      if (!group.length) continue;
      var pick;
      if (STYLE_TOP[style]) pick = group[0]; // good grades: the strongest of them
      else if (c === 0) pick = group[Math.floor(Math.random() * group.length)]; // any of them, so it isn't the same blunder every game
      else {
        // settling for a neighbour: the move nearest to what was asked for (for blunders, the worst move there is)
        var aim = STYLE_AIM[style];
        pick = group.slice().sort(function (x, y) { return Math.abs(cl[x.uci].loss - aim) - Math.abs(cl[y.uci].loss - aim); })[0];
      }
      return { uci: pick.uci, got: chain[c] };
    }
    var any = STYLE_TOP[style] ? a.moves[0] : a.moves[a.moves.length - 1];
    return { uci: any.uci, got: cl[any.uci].cat };
  }

  // after our move m (scored 'ours' from our side), does the opponent have a natural looking reply
  // that looks good at a glance (shallow) but is actually a big mistake for them?
  function findTrap(pos, m, ours, depth, budget) {
    var us = pos.side;
    pos.make(m);
    var replies = pos.legalMoves();
    if (replies.length < 2) { pos.unmake(); return null; }
    // shallow look (1 ply + captures), from the opponent's side
    var shallow = [];
    resetSearch(budget * 0.4);
    for (var i = 0; i < replies.length; i++) {
      pos.make(replies[i]);
      var s = -qsearch(pos, -INF, INF, 2);
      pos.unmake();
      shallow.push({ m: replies[i], s: s });
    }
    S.stop = false;
    shallow.sort(function (a, b) { return b.s - a.s; });
    var oppBest = -ours; // opponent's real best value
    var found = null;
    // check the top couple of tempting replies
    for (var k = 0; k < Math.min(2, shallow.length); k++) {
      var t = shallow[k];
      // it has to look like it gains something for them
      if (t.s < oppBest + 80) continue;
      resetSearch(budget);
      pos.make(t.m);
      var deep = -search(pos, depth, -INF, INF, 2, true);
      pos.unmake();
      if (S.stop) { S.stop = false; continue; }
      var drop = winProb(oppBest) - winProb(deep);
      if (drop >= 0.18 && t.s - deep >= 150) {
        found = { reply: moveUci(t.m), replySan: pos.san(t.m, replies), looks: scoreToCp(t.s), is: scoreToCp(deep) };
        break;
      }
    }
    pos.unmake();
    return found;
  }

  // ---------- strength model (elo -> how the engine picks moves) ----------
  function strength(elo) {
    elo = Math.max(0, Math.min(10000, elo));
    if (elo < 2000) {
      var x = elo / 2000;
      return {
        mode: 'human',
        depth: Math.max(1, Math.min(6, 1 + Math.floor(elo / 330))),
        time: 250 + elo * 0.35,
        noise: 650 * Math.pow(1 - x, 2.2) + 6,
        blunder: elo < 1400 ? 0.4 * Math.pow(1 - elo / 1400, 1.6) : 0,
        book: elo >= 500 ? Math.min(1, elo / 1500) : 0
      };
    }
    var time = elo <= 3000 ? 450 + (elo - 2000) * 1.55 : 2000 + (elo - 3000) * (4000 / 7000);
    var depth = elo < 2800 ? 7 + Math.floor((elo - 2000) / 110) : 64;
    return { mode: 'full', depth: depth, time: time, noise: 0, blunder: 0, book: 1 };
  }

  function gauss() {
    var u = 0, v = 0;
    while (u === 0) u = Math.random();
    while (v === 0) v = Math.random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  // full anarchy: the best summon the side to move can afford, judged by a short search after it
  function bestSummon(pos, points, budgetMs) {
    var types = [QUEEN, ROOK, BISHOP, KNIGHT, PAWN].filter(function (t) { return SUMMON_COST[t] <= points; });
    if (!types.length) return null;
    resetSearch(budgetMs);
    var best = null, us = pos.side, b = pos.b;
    for (var ti = 0; ti < types.length && !S.stop; ti++) {
      for (var sq = 0; sq < 128 && !S.stop; sq++) {
        if (sq & 0x88) { sq += 7; continue; }
        if (!pos.canSummon(types[ti], sq)) continue;
        // try it, then put everything back exactly
        var saved = { castle: pos.castle, ep: pos.ep, half: pos.half, full: pos.full, h1: pos.h1, h2: pos.h2, side: pos.side };
        pos.summon(types[ti], sq);
        var sc = -search(pos, 2, -INF, INF, 1, true);
        b[sq] = 0;
        pos.castle = saved.castle; pos.ep = saved.ep; pos.half = saved.half; pos.full = saved.full; pos.h1 = saved.h1; pos.h2 = saved.h2; pos.side = saved.side;
        if (S.stop) break;
        // a cheaper summon has to earn its keep: points are worth something too
        sc -= SUMMON_COST[types[ti]] * 12;
        if (!best || sc > best.score) best = { type: types[ti], sq: sq, score: sc };
      }
    }
    S.stop = false;
    return best;
  }

  function think(startFen, moves, elo, style, styleMs, anarchy) {
    var r0 = thinkMove(startFen, moves, elo, style, styleMs);
    if (!anarchy || !r0 || anarchy.points < SUMMON_COST[PAWN]) return r0;
    var pos = buildPos(startFen, moves);
    // taking a hanging king beats any summon
    if (r0.score >= MATE_BOUND) return r0;
    var t0 = now();
    // what the chosen move is worth on the same short search the summons get
    var m = r0.uci[0] === '!' ? 0 : pos.findUci(r0.uci), moveScore;
    resetSearch(400);
    if (m) { pos.make(m); moveScore = -search(pos, 2, -INF, INF, 1, true); pos.unmake(); } else moveScore = pos.evaluate();
    var bs = bestSummon(pos, anarchy.points, Math.max(300, (strength(elo).time || 600) * 0.6));
    if (bs && bs.score > moveScore + 60) {
      return { uci: '@' + ' PNBRQK'[bs.type] + sqName(bs.sq), summon: true, score: bs.score, depth: 2, nodes: S.nodes, ms: r0.ms + (now() - t0) };
    }
    return r0;
  }

  function thinkMove(startFen, moves, elo, style, styleMs) {
    if (style) {
      var t1 = now();
      var an = analyze(startFen, moves, styleMs || 900, plainUci(moves[moves.length - 1]));
      if (!an.moves.length) return null;
      var ps = pickStyled(an, style);
      return { uci: ps.uci, got: ps.got, style: style, analysis: an, score: 0, depth: an.depth, nodes: 0, ms: now() - t1 };
    }
    var pos = buildPos(startFen, moves);
    var legal = pos.legalMoves();
    if (!legal.length) return null;
    var st = strength(elo);
    var t0 = now();
    if (legal.length === 1) return { uci: moveUci(legal[0]), score: 0, depth: 0, nodes: 0, ms: 0 };
    // after an illegal move a king can be left hanging: take it
    for (var ki = 0; ki < legal.length; ki++) if ((pos.b[(legal[ki] >> 7) & 127] & 7) === KING) return { uci: moveUci(legal[ki]), score: MATE, depth: 0, nodes: 0, ms: 0 };
    var bm = bookMoves(pos);
    if (bm.length && Math.random() < st.book) {
      return { uci: bm[Math.floor(Math.random() * bm.length)], score: 0, depth: 0, nodes: 0, book: true, ms: now() - t0 };
    }
    if (st.mode === 'full') {
      var r = bestMove(pos, st.time, st.depth);
      return { uci: moveUci(r.move), score: r.score, depth: r.depth, nodes: r.nodes, pv: r.pv.map(moveUci), ms: now() - t0 };
    }
    if (Math.random() < st.blunder) {
      var rm = legal[Math.floor(Math.random() * legal.length)];
      return { uci: moveUci(rm), score: 0, depth: 0, nodes: 0, ms: now() - t0 };
    }
    var sa = searchAll(pos, st.time, st.depth, 1);
    var bestIdx = 0, bestVal = -Infinity;
    for (var i = 0; i < sa.list.length; i++) {
      var v = sa.list[i].score;
      if (Math.abs(v) < MATE_BOUND) v += gauss() * st.noise;
      else v += gauss() * st.noise * 0.5;
      if (v > bestVal) { bestVal = v; bestIdx = i; }
    }
    var ch = sa.list[bestIdx];
    return { uci: moveUci(ch.m), score: ch.score, depth: sa.depth, nodes: S.nodes, ms: now() - t0 };
  }

  // ---------- perft (for testing) ----------
  function perft(pos, depth) {
    if (depth === 0) return 1;
    var arr = new Int32Array(256), n = pos.gen(arr, 0, false), c = 0, us = pos.side;
    for (var i = 0; i < n; i++) {
      pos.make(arr[i]);
      if (!pos.attacked(pos.king[us], us ^ 1)) c += perft(pos, depth - 1);
      pos.unmake();
    }
    return c;
  }

  var api = {
    START_FEN: START_FEN, Pos: Pos, moveUci: moveUci, sqName: sqName, nameSq: nameSq, to64: to64,
    buildPos: buildPos, analyze: analyze, think: think, pickStyled: pickStyled, STYLE_CHAIN: STYLE_CHAIN, perft: perft, classifyAll: classifyAll,
    winProb: winProb, classifyIllegal: classifyIllegal, rollEvent: rollEvent, EVENTS: EVENTS, SUMMON_COST: SUMMON_COST, START_POINTS: START_POINTS, plainUci: plainUci, ILLEGAL: ILLEGAL, scoreToCp: scoreToCp, mateIn: mateIn, accuracyFromLoss: accuracyFromLoss,
    CATEGORIES: CATEGORIES, strength: strength, bookMoves: bookMoves, ttClear: ttClear,
    MATE: MATE, MATE_BOUND: MATE_BOUND,
    F_CAP: F_CAP, F_EP: F_EP, F_CASTLE: F_CASTLE, F_PROMO: F_PROMO
  };

  if (asWorker) {
    self.onmessage = function (e) {
      var d = e.data;
      try {
        var out;
        if (d.cmd === 'think') out = think(d.startFen, d.moves, d.elo, d.style, d.styleMs, d.anarchy);
        else if (d.cmd === 'analyze') out = analyze(d.startFen, d.moves, d.timeMs, d.lastMove, function (partial) {
          self.postMessage({ id: d.id, ok: true, partial: true, result: partial });
        });
        else if (d.cmd === 'clear') { ttClear(); out = true; }
        self.postMessage({ id: d.id, ok: true, result: out });
      } catch (err) {
        self.postMessage({ id: d.id, ok: false, error: String(err && err.message || err) });
      }
    };
  }
  return api;
}
if (typeof window !== 'undefined') window.GKChessCore = GKChessCore;
if (typeof module !== 'undefined') module.exports = GKChessCore;
