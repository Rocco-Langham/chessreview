/* ChessReview — Stockfish (WASM, in a Web Worker) and move labels: brilliant, great, best … blunder. */
"use strict";

// ---------------------------------------------------------------- engine
// One engine, shared by the game viewer and the brilliant-move scan. Searches run
// one at a time; each caller asks for one position at a time, so they interleave.
const SF = { worker: null, ready: null, chain: Promise.resolve(), failed: false };
const SF_NODES = 150000; // per position: about a third of a second on a laptop

function sfReady() {
  if (SF.ready) return SF.ready;
  SF.ready = new Promise((resolve, reject) => {
    let w;
    try { w = new Worker("/vendor/stockfish.js"); } catch (err) { SF.failed = true; return reject(err); }
    SF.worker = w;
    const timer = setTimeout(() => { SF.failed = true; reject(new Error("Stockfish didn't start")); }, 20000);
    w.onerror = () => { clearTimeout(timer); SF.failed = true; reject(new Error("Stockfish couldn't load")); };
    w.onmessage = (e) => {
      const line = String(e.data);
      if (line === "uciok") {
        w.postMessage("setoption name MultiPV value 2");
        w.postMessage("setoption name Hash value 32");
        w.postMessage("isready");
      } else if (line === "readyok") {
        clearTimeout(timer);
        resolve();
      }
    };
    w.postMessage("uci");
  });
  return SF.ready;
}

/**
 * Searches one position. Returns { lines: [{ uci, score, pv }] } best first, where score is
 * centipawns for the side to move (mates are ±(100000 - distance)) and pv is the engine's
 * expected continuation in UCI moves, starting with uci.
 */
function sfAnalyse(fen, nodes = SF_NODES) {
  const run = async () => {
    await sfReady();
    return new Promise((resolve) => {
      const lines = [];
      SF.worker.onmessage = (e) => {
        const line = String(e.data);
        if (line.startsWith("info") && line.includes(" pv ")) {
          const k = +(line.match(/ multipv (\d+)/) || [0, 1])[1] - 1;
          const cp = line.match(/ score cp (-?\d+)/), mate = line.match(/ score mate (-?\d+)/);
          if (line.includes(" lowerbound") || line.includes(" upperbound")) return;
          const score = mate ? (+mate[1] > 0 ? 100000 - +mate[1] : -100000 - +mate[1]) : +cp[1];
          const pv = line.match(/ pv (.+)$/)[1].trim().split(/\s+/);
          lines[k] = { uci: pv[0], score, pv };
        } else if (line.startsWith("bestmove")) {
          resolve({ lines: lines.filter(Boolean) });
        }
      };
      SF.worker.postMessage("position fen " + fen);
      SF.worker.postMessage("go nodes " + nodes);
    });
  };
  const p = SF.chain.then(run, run);
  SF.chain = p.catch(() => {});
  return p;
}

// ---------------------------------------------------------------- labels
const LABELS = {
  brilliant: { sym: "!!", name: "Brilliant", color: "#26c2a3" },
  great: { sym: "!", name: "Great", color: "#749bbf" },
  best: { sym: "★", name: "Best", color: "#81b64c" },
  excellent: { sym: "👍", name: "Excellent", color: "#81b64c" },
  good: { sym: "✓", name: "Good", color: "#95af8a" },
  forced: { sym: "□", name: "Forced", color: "#97948f" },
  inaccuracy: { sym: "?!", name: "Inaccuracy", color: "#f7c045" },
  mistake: { sym: "?", name: "Mistake", color: "#ffa459" },
  miss: { sym: "✗", name: "Miss", color: "#ff7769" },
  blunder: { sym: "??", name: "Blunder", color: "#fa412d" },
};
const LABEL_ORDER = ["brilliant", "great", "best", "excellent", "good", "inaccuracy", "mistake", "miss", "blunder"];

/** Chance of winning (0–100) for the side with this many centipawns. */
const winPct = (cp) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * Math.max(-3000, Math.min(3000, cp)))) - 1);

const PIECE_VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/** The most material the side to move can win straight away with one capture (rough exchange check). */
function freeMaterial(chess) {
  let best = 0;
  for (const m of chess.moves({ verbose: true })) {
    if (!m.captured) continue;
    chess.move(m);
    const defended = chess.moves({ verbose: true }).some((r) => r.to === m.to);
    chess.undo();
    const gain = PIECE_VAL[m.captured] - (defended ? PIECE_VAL[m.piece] : 0);
    if (gain > best) best = gain;
  }
  return best;
}

/** Material of `side` minus the other side's, in pawns. */
function materialBalance(chess, side) {
  let s = 0;
  for (const row of chess.board()) for (const p of row) if (p) s += p.color === side ? PIECE_VAL[p.type] : -PIECE_VAL[p.type];
  return s;
}

/**
 * How much material `side` is down (in pawns, vs `base`) once things settle along an engine line.
 * fen: the position just after side's move; pv: the best line from there (opponent to move).
 * After each of the opponent's first two moves (or just the first, with firstOnly) we allow
 * side's answer (a recapture), and take the worst of those settled points. Returns null if
 * there's no line to follow.
 */
function settledLoss(fen, pv, side, base, firstOnly = false) {
  if (!pv || !pv.length) return null;
  const c = new window.Chess(fen);
  const traj = [materialBalance(c, side) - base];
  for (const u of pv.slice(0, 5)) {
    try { c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch { break; }
    traj.push(materialBalance(c, side) - base);
  }
  const settled = (firstOnly ? [1] : [1, 3]).filter((k) => k < traj.length).map((k) => Math.max(traj[k], traj[k + 1] ?? traj[k]));
  return settled.length ? -Math.min(...settled) : null;
}

/**
 * Is move m (from fens position `fen`, engine results r before and next after) a real sacrifice?
 * Falls back to the simple "can a piece be taken" check when the engine gave no line.
 */
function isSacrifice(fen, m, r, next, firstOnly = false) {
  const side = m.color;
  const base = materialBalance(new window.Chess(fen), side);
  const played = m.from + m.to + (m.promotion || "");
  const lost = settledLoss(m.after, next.lines[0] && next.lines[0].pv, side, base, firstOnly);
  if (lost == null) {
    const afterPos = new window.Chess(m.after);
    return freeMaterial(afterPos) - (m.captured ? PIECE_VAL[m.captured] : 0) >= 2;
  }
  if (lost < 2) return false;
  // the other good move: if it loses the material too, nothing was given that wasn't lost already
  const alt = r.lines.find((l) => l.uci !== played && l.pv && l.pv.length > 1);
  if (alt && winPct(alt.score) >= 45) {
    try {
      const c = new window.Chess(fen);
      c.move({ from: alt.uci.slice(0, 2), to: alt.uci.slice(2, 4), promotion: alt.uci[4] });
      const altLost = settledLoss(c.fen(), alt.pv.slice(1), side, base);
      if (altLost != null && altLost >= 2) return false;
    } catch { /* ignore a line that doesn't play */ }
  }
  return true;
}

/**
 * Labels every move of a game.
 * fens: positions (fens[i] is before move i), moves: chess.js verbose moves, res: sfAnalyse result per fen.
 * Returns { labels, evals (white's view, centipawns), best (SAN of the engine's move per position) }.
 */
function labelGame(fens, moves, res) {
  const evals = res.map((r, i) => {
    const s = r.lines[0] ? r.lines[0].score : r.mated ? -100000 : 0;
    return fens[i].split(" ")[1] === "w" ? s : -s;
  });
  const best = res.map((r, i) => {
    if (!r.lines[0]) return null;
    try { return new window.Chess(fens[i]).move(r.lines[0].uci).san; } catch { return null; }
  });
  const losses = [];
  const labels = moves.map((m, i) => {
    const r = res[i], next = res[i + 1];
    const top = r.lines[0];
    const played = m.from + m.to + (m.promotion || "");
    const white = m.color === "w";
    const before = white ? evals[i] : -evals[i];
    const after = white ? evals[i + 1] : -evals[i + 1];
    const wb = winPct(before), wa = winPct(after);
    const loss = Math.max(0, wb - wa);
    losses[i] = loss;
    if (!top) return "good";

    const chess = new window.Chess(fens[i]);
    if (chess.moves().length === 1) return "forced";
    const isBest = top.uci === played;
    const second = r.lines[1];
    const gap = second ? winPct(top.score) - winPct(second.score) : 100;

    // Brilliant: a good move that really gives material away (a sacrifice), when the game isn't
    // already won, or when it forces mate. "Really" = along Stockfish's best line the material
    // stays lost once the exchanges settle, and the other good move wouldn't have lost it anyway.
    // It must also be Stockfish's top choice and clearly better than the next option (else it's
    // just one of several equal ways, e.g. simplifying a drawn ending).
    const mateBefore = before >= 90000, afterMate = after >= 90000;
    if (isBest && gap >= 3 && (wb < 97 || afterMate) && wa >= 45 && !m.promotion) {
      const afterPos = new window.Chess(fens[i + 1]);
      // already mating: only an immediate sacrifice counts, not material dropped later in the line
      if (!afterPos.isGameOver() && isSacrifice(fens[i], m, r, next, mateBefore)) return "brilliant";
    }
    // Great: the only good move (the next best is much worse), and not a simple recapture or check escape
    const prev = moves[i - 1];
    const recapture = prev && prev.captured && m.to === prev.to;
    if (isBest && gap >= 18 && wb < 90 && wa > 30 && !recapture && !chess.inCheck()) return "great";
    if (isBest || loss < 0.5) return "best";
    // Miss: the opponent just blundered and this move lets them off
    if (i > 0 && losses[i - 1] >= 20 && loss >= 10) return "miss";
    if (loss < 2.5) return "excellent";
    if (loss < 6) return "good";
    if (loss < 12) return "inaccuracy";
    if (loss < 22) return "mistake";
    return "blunder";
  });
  return { labels, evals, best, sans: moves.map((m) => m.san) };
}

/** Analyse a whole game. onProgress(done, total); stop() returning true cancels (resolves null). */
async function reviewGame(fens, moves, { onProgress, stop } = {}) {
  const res = [];
  for (let i = 0; i < fens.length; i++) {
    if (stop && stop()) return null;
    const c = new window.Chess(fens[i]);
    if (c.isGameOver()) res.push({ lines: [], mated: c.isCheckmate() });
    else res.push(await sfAnalyse(fens[i]));
    if (onProgress) onProgress(i + 1, fens.length);
  }
  return labelGame(fens, moves, res);
}

// ---------------------------------------------------------------- cache
const REVIEW_VERSION = 2; // bump when the labelling changes
const reviewKey = (url) => `sf${REVIEW_VERSION}|${url}`;
const getCachedReview = (url) => (url ? idbDo("readonly", (s) => s.get(reviewKey(url)), "analysis") : Promise.resolve(null));
const putCachedReview = (url, r) => url && idbDo("readwrite", (s) => s.put({ ...r, at: Date.now() }, reviewKey(url)), "analysis");

/** Positions and moves from a PGN. */
function pgnPositions(pgn) {
  const chess = new window.Chess();
  chess.loadPgn(pgn);
  const moves = chess.history({ verbose: true });
  return { moves, fens: [moves[0] ? moves[0].before : chess.fen(), ...moves.map((m) => m.after)] };
}
