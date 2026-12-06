/* Chessboard rendering + a small search engine for the "Play twin" mode.
 * Depends on window.Chess (chess.js), loaded as a module in index.html. */
(() => {
"use strict";

// =====================================================================
// Board rendering (pure HTML/SVG string, events handled by the caller)
// =====================================================================
const GLYPH = { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" };
const FILES = "abcdefgh";

function fenPieces(fen) {
  const map = {};
  const rows = fen.split(" ")[0].split("/");
  rows.forEach((row, r) => {
    let f = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) f += +ch;
      else { map[FILES[f] + (8 - r)] = { type: ch.toLowerCase(), color: ch === ch.toUpperCase() ? "w" : "b" }; f++; }
    }
  });
  return map;
}

/**
 * opts: { fen, orientation: 'w'|'b', lastMove: {from,to}, arrows: [{from,to,color,opacity}],
 *         selected: 'e2', targets: ['e3','e4'], check: 'e1', interactive: bool, id }
 */
function renderBoard(opts) {
  const { fen, orientation = "w", lastMove, arrows = [], selected, targets = [], check, interactive = false, id = "" } = opts;
  const pieces = fenPieces(fen);
  const ranks = orientation === "w" ? [8, 7, 6, 5, 4, 3, 2, 1] : [1, 2, 3, 4, 5, 6, 7, 8];
  const files = orientation === "w" ? FILES.split("") : FILES.split("").reverse();
  let cells = "";
  ranks.forEach((rank, ri) => {
    files.forEach((file, fi) => {
      const sq = file + rank;
      const dark = (FILES.indexOf(file) + rank) % 2 === 1; // a1 is dark
      const cls = ["sq", dark ? "dark" : "light"];
      if (lastMove && (lastMove.from === sq || lastMove.to === sq)) cls.push("last");
      if (selected === sq) cls.push("selected");
      if (check === sq) cls.push("check");
      const p = pieces[sq];
      const isTarget = targets.includes(sq);
      cells += `<div class="${cls.join(" ")}" data-sq="${sq}">
        ${fi === 0 ? `<span class="coord rank">${rank}</span>` : ""}${ri === 7 ? `<span class="coord file">${file}</span>` : ""}
        ${p ? `<span class="pc ${p.color === "w" ? "white" : "black"}">${GLYPH[p.type]}&#xFE0E;</span>` : ""}
        ${isTarget ? `<span class="${p ? "hint-cap" : "hint"}"></span>` : ""}
      </div>`;
    });
  });
  const xy = (sq) => {
    const f = FILES.indexOf(sq[0]), r = +sq[1];
    const x = orientation === "w" ? f : 7 - f;
    const y = orientation === "w" ? 8 - r : r - 1;
    return [x + 0.5, y + 0.5];
  };
  const arrowSvg = arrows.map((a, i) => {
    const [x1, y1] = xy(a.from), [x2, y2] = xy(a.to);
    const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy);
    const ex = x2 - (dx / len) * 0.38, ey = y2 - (dy / len) * 0.38;
    return `<line x1="${x1}" y1="${y1}" x2="${ex}" y2="${ey}" stroke="${a.color}" stroke-width="${a.width || 0.16}" stroke-linecap="round" opacity="${a.opacity ?? 0.85}" marker-end="url(#ah${id}${i})"/>
      ${a.label ? `<g class="arrow-label"><rect x="${x2 + 0.08}" y="${y2 - 0.47}" width="0.4" height="0.22" rx="0.07" fill="${a.color}"/><text x="${x2 + 0.28}" y="${y2 - 0.31}" text-anchor="middle" font-size="0.15" font-weight="700" fill="#111">${a.label}</text></g>` : ""}
      <defs><marker id="ah${id}${i}" markerWidth="3" markerHeight="3" refX="1.2" refY="1.5" orient="auto" markerUnits="strokeWidth"><path d="M0,0 L3,1.5 L0,3 z" fill="${a.color}" opacity="${a.opacity ?? 0.85}"/></marker></defs>`;
  }).join("");
  return `<div class="board ${interactive ? "interactive" : ""}" ${id ? `id="${id}"` : ""}>${cells}<svg class="arrows" viewBox="0 0 8 8">${arrowSvg}</svg></div>`;
}

/** Plays SAN moves from the start; returns { chess, moves (verbose), ok } */
function playLine(sans, upto = sans.length) {
  const chess = new window.Chess();
  const moves = [];
  for (let i = 0; i < upto && i < sans.length; i++) {
    try { moves.push(chess.move(sans[i])); } catch { return { chess, moves, ok: false }; }
  }
  return { chess, moves, ok: true };
}

function kingSquare(chess, color) {
  const b = chess.board();
  for (const row of b) for (const p of row) if (p && p.type === "k" && p.color === color) return p.square;
  return null;
}

// =====================================================================
// Engine: negamax + alpha-beta + quiescence, material + piece-square tables
// =====================================================================
const VAL = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
// PSTs from white's point of view, a8..h8 first row (standard "simplified evaluation function")
const PST = {
  p: [0,0,0,0,0,0,0,0, 50,50,50,50,50,50,50,50, 10,10,20,30,30,20,10,10, 5,5,10,25,25,10,5,5, 0,0,0,20,20,0,0,0, 5,-5,-10,0,0,-10,-5,5, 5,10,10,-20,-20,10,10,5, 0,0,0,0,0,0,0,0],
  n: [-50,-40,-30,-30,-30,-30,-40,-50, -40,-20,0,0,0,0,-20,-40, -30,0,10,15,15,10,0,-30, -30,5,15,20,20,15,5,-30, -30,0,15,20,20,15,0,-30, -30,5,10,15,15,10,5,-30, -40,-20,0,5,5,0,-20,-40, -50,-40,-30,-30,-30,-30,-40,-50],
  b: [-20,-10,-10,-10,-10,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,10,10,5,0,-10, -10,5,5,10,10,5,5,-10, -10,0,10,10,10,10,0,-10, -10,10,10,10,10,10,10,-10, -10,5,0,0,0,0,5,-10, -20,-10,-10,-10,-10,-10,-10,-20],
  r: [0,0,0,0,0,0,0,0, 5,10,10,10,10,10,10,5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, 0,0,0,5,5,0,0,0],
  q: [-20,-10,-10,-5,-5,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,5,5,5,0,-10, -5,0,5,5,5,5,0,-5, 0,0,5,5,5,5,0,-5, -10,5,5,5,5,5,0,-10, -10,0,5,0,0,0,0,-10, -20,-10,-10,-5,-5,-10,-10,-20],
  k: [-30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -20,-30,-30,-40,-40,-30,-30,-20, -10,-20,-20,-20,-20,-20,-20,-10, 20,20,0,0,0,0,20,20, 20,30,10,0,0,10,30,20],
};

// The search uses chess.js internals (_moves/_makeMove/_undoMove/_board): the public API
// builds SAN strings for every move, which is ~20x slower.
const sqName = (sq) => FILES[sq & 7] + (8 - (sq >> 4));

function evaluate(c) {
  // score from the side to move's perspective
  let s = 0;
  const board = c._board;
  for (let sq = 0; sq < 120; sq++) {
    if (sq & 0x88) { sq += 7; continue; }
    const p = board[sq];
    if (!p) continue;
    const r = sq >> 4, f = sq & 7;
    const idx = p.color === "w" ? r * 8 + f : (7 - r) * 8 + f;
    const v = VAL[p.type] + PST[p.type][idx];
    s += p.color === "w" ? v : -v;
  }
  return c._turn === "w" ? s : -s;
}

const moveKey = (m) => (m.captured ? VAL[m.captured] * 10 - VAL[m.piece] + 1000 : 0) + (m.promotion ? 900 : 0);
function orderMoves(moves) {
  return moves.sort((a, b) => moveKey(b) - moveKey(a));
}

function quiesce(c, alpha, beta, depth, ctx) {
  ctx.nodes++;
  const stand = evaluate(c);
  if (stand >= beta) return beta;
  if (alpha < stand) alpha = stand;
  if (depth === 0) return alpha;
  const caps = orderMoves(c._moves({ legal: true }).filter((m) => m.captured || m.promotion));
  for (const m of caps) {
    c._makeMove(m);
    const score = -quiesce(c, -beta, -alpha, depth - 1, ctx);
    c._undoMove();
    if (score >= beta) return beta;
    if (score > alpha) alpha = score;
  }
  return alpha;
}

function negamax(c, depth, alpha, beta, ply, ctx) {
  ctx.nodes++;
  const moves = c._moves({ legal: true });
  if (!moves.length) return c._isKingAttacked(c._turn) ? -100000 + ply : 0;
  if (depth === 0) return quiesce(c, alpha, beta, 4, ctx);
  orderMoves(moves);
  let best = -Infinity;
  for (const m of moves) {
    c._makeMove(m);
    const score = -negamax(c, depth - 1, -beta, -alpha, ply + 1, ctx);
    c._undoMove();
    if (score > best) best = score;
    if (score > alpha) alpha = score;
    if (alpha >= beta) break;
  }
  return best;
}

/**
 * Pick a move for the side to move. `depth` 1–3; `noise` (centipawns) makes weaker play
 * by choosing randomly among moves within that margin of the best.
 * Returns { move: verbose chess.js move, eval, nodes }.
 */
function engineMove(fen, { depth = 2, noise = 0 } = {}) {
  const c = new window.Chess(fen);
  const ctx = { nodes: 0 };
  const scored = [];
  for (const m of orderMoves(c._moves({ legal: true }))) {
    c._makeMove(m);
    // full window per root move so "noise" compares honest scores
    const s = -negamax(c, depth - 1, -Infinity, Infinity, 1, ctx);
    c._undoMove();
    scored.push({ m, s });
  }
  scored.sort((a, b) => b.s - a.s);
  const best = scored[0].s;
  const pool = scored.filter((x) => x.s >= best - noise);
  const pick = pool[Math.floor(Math.random() * pool.length)];
  const verbose = c.moves({ verbose: true }).find((v) => v.from === sqName(pick.m.from) && v.to === sqName(pick.m.to) && (v.promotion || undefined) === (pick.m.promotion || undefined));
  return { move: verbose, eval: pick.s, nodes: ctx.nodes };
}

/**
 * Evaluate a position: { score (centipawns, White's point of view), best (SAN) }.
 * Mate is reported as ±10000.
 */
function analysePosition(fen, depth = 2) {
  const c = new window.Chess(fen);
  const white = c.turn() === "w";
  if (!c._moves({ legal: true }).length) {
    const mated = c._isKingAttacked(c._turn);
    return { score: mated ? (white ? -10000 : 10000) : 0, best: null };
  }
  const r = engineMove(fen, { depth, noise: 0 });
  let s = Math.max(-10000, Math.min(10000, r.eval));
  if (Math.abs(r.eval) > 90000) s = r.eval > 0 ? 10000 : -10000;
  return { score: white ? s : -s, best: r.move.san };
}

window.ChessUI = { renderBoard, playLine, kingSquare, engineMove, fenPieces, analysePosition };
})();
