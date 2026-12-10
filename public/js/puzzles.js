/* ChessReview — Tactics trainer: play Lichess puzzles right on the site.
 *
 * Puzzles come from Lichess's free, public puzzle API (no account needed): each one has a
 * position, the move that led to it, the solution moves (UCI) and its themes.
 * Open it from any button with data-puzzles="<theme>" (empty = mixed tactics).
 */
"use strict";

const PUZZLE_THEMES = [
  ["", "Mixed tactics"], ["mateIn1", "Mate in 1"], ["mateIn2", "Mate in 2"], ["fork", "Forks"], ["pin", "Pins"],
  ["hangingPiece", "Hanging pieces"], ["opening", "Opening tactics"], ["middlegame", "Middlegame"], ["endgame", "Endgames"],
  ["rookEndgame", "Rook endgames"], ["pawnEndgame", "Pawn endgames"], ["defensiveMove", "Defending"],
];
const PUZZLE_LEVELS = [["easiest", "Easiest"], ["easier", "Easier"], ["normal", "Normal"], ["harder", "Harder"], ["hardest", "Hardest"]];
const PUZZLE_GOAL_SEC = 10 * 60;

let pz = null; // { angle, level, data, chess, solution, idx, color, sel, status, msg, failed, revealed, last, hint }
let pzTick = null;

const todayKey = (k) => `cr.pz.${k}.${new Date().toDateString()}`;
function pzGet(k) { try { return Number(localStorage.getItem(todayKey(k))) || 0; } catch { return 0; } }
function pzAdd(k, n) { try { localStorage.setItem(todayKey(k), String(pzGet(k) + n)); } catch { /* ignore */ } }
const uciOf = (m) => m.from + m.to + (m.promotion || "");
const fromUci = (u) => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || undefined });

function openPuzzles(angle = "") {
  closePuzzles();
  let level = "normal";
  try { level = localStorage.getItem("cr.pz.level") || "normal"; } catch { /* ignore */ }
  pz = { angle, level, status: "loading" };
  const el = document.createElement("div");
  el.className = "viewer-overlay pz-overlay";
  el.id = "pzOverlay";
  el.innerHTML = `<div class="viewer pz"></div>`;
  document.body.appendChild(el);
  document.body.classList.add("no-scroll");
  el.addEventListener("click", (e) => { if (e.target === el) closePuzzles(); });
  pzTick = setInterval(() => {
    if (!document.hidden && pz && pz.status !== "loading") { pzAdd("time", 1); renderPzTimer(); }
  }, 1000);
  loadPuzzle();
}

function closePuzzles() {
  clearInterval(pzTick);
  pz = null;
  const el = $("#pzOverlay");
  if (el) { el.remove(); document.body.classList.remove("no-scroll"); }
}

async function loadPuzzle() {
  if (!pz) return;
  pz.status = "loading";
  renderPuzzle();
  const q = new URLSearchParams();
  if (pz.angle) q.set("angle", pz.angle);
  q.set("difficulty", pz.level);
  try {
    const res = await fetch(`https://lichess.org/api/puzzle/next?${q}`, { headers: { Accept: "application/json" } });
    if (res.status === 429) throw new Error("Lichess asked us to slow down. Wait a minute, then press Next puzzle.");
    if (!res.ok) throw new Error(`Couldn't get a puzzle from Lichess (${res.status}).`);
    const data = await res.json();
    if (!pz) return;
    const chess = new window.Chess(data.puzzle.fen);
    Object.assign(pz, {
      data, chess, solution: data.puzzle.solution, idx: 0, color: chess.turn(), sel: null, hint: null,
      status: "play", msg: null, failed: false, revealed: false, last: data.puzzle.lastMove ? fromUci(data.puzzle.lastMove) : null,
    });
  } catch (err) {
    if (!pz) return;
    pz.status = "error";
    pz.msg = err.message || "Couldn't reach Lichess. Check your connection and try again.";
  }
  renderPuzzle();
}

function pzTry(from, to) {
  const c = pz.chess;
  const want = pz.solution[pz.idx];
  const cand = c.moves({ square: from, verbose: true }).filter((m) => m.to === to);
  if (!cand.length) return false;
  // promotion: use the one the solution wants if it matches, else a queen
  const mv = cand.find((m) => want && m.promotion && uciOf(m) === want) || cand.find((m) => !m.promotion || m.promotion === "q");
  const uci = uciOf(mv);
  const test = new window.Chess(c.fen());
  test.move({ from: mv.from, to: mv.to, promotion: mv.promotion });
  const lastStep = pz.idx === pz.solution.length - 1;
  const ok = uci === want || (lastStep && test.isCheckmate());
  pz.sel = null;
  pz.hint = null;
  if (!ok) {
    if (!pz.failed) { pz.failed = true; pzAdd("missed", 1); }
    pz.msg = { kind: "bad", text: `${mv.san} isn't it. Try again.` };
    renderPuzzle();
    return true;
  }
  c.move({ from: mv.from, to: mv.to, promotion: mv.promotion });
  pz.last = { from: mv.from, to: mv.to };
  pz.idx++;
  if (pz.idx >= pz.solution.length) return pzSolved();
  pz.msg = { kind: "good", text: `${mv.san} — correct! Keep going.` };
  pz.status = "wait";
  renderPuzzle();
  setTimeout(() => {
    if (!pz || pz.status !== "wait") return;
    const reply = fromUci(pz.solution[pz.idx]);
    pz.chess.move(reply);
    pz.last = { from: reply.from, to: reply.to };
    pz.idx++;
    pz.status = "play";
    renderPuzzle();
  }, 450);
  return true;
}

function pzSolved() {
  pz.status = "done";
  if (!pz.failed && !pz.revealed) pzAdd("solved", 1);
  pz.msg = pz.failed || pz.revealed
    ? { kind: "info", text: "Puzzle finished. Have another go with the next one." }
    : { kind: "good", text: "Solved! 🎉" };
  renderPuzzle();
}

/** Plays the rest of the solution on the board, one move at a time. */
function pzReveal() {
  if (!pz || pz.status !== "play") return;
  pz.revealed = true;
  pz.status = "wait";
  const step = () => {
    if (!pz) return;
    if (pz.idx >= pz.solution.length) return pzSolved();
    const m = fromUci(pz.solution[pz.idx]);
    pz.chess.move(m);
    pz.last = { from: m.from, to: m.to };
    pz.idx++;
    renderPuzzle();
    setTimeout(step, 700);
  };
  step();
}

function pzClock(sec) { return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`; }

function renderPzTimer() {
  const el = $("#pzTimer");
  if (!el) return;
  const t = pzGet("time");
  el.innerHTML = `<div class="pz-time-row"><b>${pzClock(t)}</b><span class="muted small">${t >= PUZZLE_GOAL_SEC ? "10-minute goal done ✓" : "of your 10 minutes today"}</span></div>
    <div class="progress pz-progress"><div style="width:${Math.min(100, (t / PUZZLE_GOAL_SEC) * 100)}%"></div></div>`;
}

function renderPuzzle() {
  const box = $("#pzOverlay .pz");
  if (!box || !pz) return;
  const themeName = (PUZZLE_THEMES.find(([k]) => k === pz.angle) || [pz.angle, pz.angle])[1];
  const side = pz.color === "w" ? "White" : "Black";
  let boardHtml = `<div class="pz-board-empty">${pz.status === "error" ? esc(pz.msg) : "Fetching a puzzle from Lichess…"}</div>`;
  let status = "";
  if (pz.chess) {
    const c = pz.chess;
    const targets = pz.sel ? c.moves({ square: pz.sel, verbose: true }).map((m) => m.to) : [];
    boardHtml = renderBoard({
      fen: c.fen(), orientation: pz.color, lastMove: pz.last, selected: pz.sel || pz.hint, targets,
      check: c.inCheck() ? kingSquare(c, c.turn()) : null, interactive: pz.status === "play", id: "pzBoard",
    });
    status = pz.msg
      ? `<div class="pz-status ${pz.msg.kind}">${esc(pz.msg.text)}</div>`
      : `<div class="pz-status"><span class="dot ${pz.color === "w" ? "white" : "black"}"></span>Your move: find the best move for ${side}.</div>`;
  }
  const p = pz.data && pz.data.puzzle;
  const done = pz.status === "done";
  box.innerHTML = `
    <button class="viewer-close" data-pz-close aria-label="Close">✕</button>
    <div class="viewer-head"><div><h3 style="margin:0">🧩 ${esc(themeName)} puzzles</h3>
      <div class="muted small">From Lichess's free puzzle database${p ? ` · puzzle rating ${p.rating}` : ""}</div></div></div>
    <div class="pz-body">
      <div class="pz-left">${status}<div class="pz-board">${boardHtml}</div></div>
      <div class="pz-side">
        <div class="pz-panel" id="pzTimer"></div>
        <div class="pz-panel pz-counts"><div><b>${pzGet("solved")}</b><span>solved today</span></div><div><b>${pzGet("missed")}</b><span>missed today</span></div></div>
        <div class="pz-actions">
          ${done || pz.status === "error"
            ? `<button class="btn" data-pz-next>Next puzzle →</button>`
            : `<button class="btn btn-ghost" data-pz-hint ${pz.status !== "play" ? "disabled" : ""}>💡 Hint</button>
               <button class="btn btn-ghost" data-pz-reveal ${pz.status !== "play" ? "disabled" : ""}>Show solution</button>
               <button class="btn btn-ghost" data-pz-next>Skip →</button>`}
        </div>
        ${done && p ? `<div class="pz-panel"><div class="label-eyebrow">This puzzle was about</div><div class="pz-themes">${p.themes.map((t) => `<span class="conf">${esc(t.replace(/([A-Z])/g, " $1").toLowerCase())}</span>`).join("")}</div>
          <a class="small" href="https://lichess.org/training/${esc(p.id)}" target="_blank" rel="noopener">Open on Lichess ↗</a></div>` : ""}
        <label class="filter-field">Theme<select id="pzTheme">${PUZZLE_THEMES.map(([k, l]) => `<option value="${k}" ${k === pz.angle ? "selected" : ""}>${l}</option>`).join("")}</select></label>
        <label class="filter-field">Difficulty<select id="pzLevel">${PUZZLE_LEVELS.map(([k, l]) => `<option value="${k}" ${k === pz.level ? "selected" : ""}>${l}</option>`).join("")}</select></label>
        <p class="muted small" style="margin:0">Click a piece, then a square (or drag it). Your 10 minutes only count while this window is open.</p>
      </div>
    </div>`;
  renderPzTimer();
  $("#pzTheme").onchange = (e) => { pz.angle = e.target.value; loadPuzzle(); };
  $("#pzLevel").onchange = (e) => { pz.level = e.target.value; try { localStorage.setItem("cr.pz.level", pz.level); } catch { /* ignore */ } loadPuzzle(); };
}

// ---------- input ----------
let pzDown = null;
function pzSquareAt(x, y) { return document.elementFromPoint(x, y)?.closest("#pzBoard [data-sq]")?.dataset.sq; }
document.addEventListener("pointerdown", (e) => {
  const sq = e.target.closest("#pzBoard [data-sq]");
  if (!sq || !pz || pz.status !== "play" || e.button !== 0) return;
  const s = sq.dataset.sq;
  const p = pz.chess.get(s);
  if (pz.sel && pz.sel !== s && !(p && p.color === pz.color)) { pzTry(pz.sel, s) || ((pz.sel = null), renderPuzzle()); return; }
  if (p && p.color === pz.color) { pz.sel = s; pz.hint = null; pzDown = s; renderPuzzle(); }
});
document.addEventListener("pointerup", (e) => {
  if (!pzDown || !pz) return;
  const from = pzDown; pzDown = null;
  const to = pzSquareAt(e.clientX, e.clientY);
  if (to && to !== from && pz.status === "play") pzTry(from, to);
});
document.addEventListener("click", (e) => {
  const open = e.target.closest("[data-puzzles]");
  if (open) { e.preventDefault(); openPuzzles(open.dataset.puzzles); return; }
  if (!pz) return;
  if (e.target.closest("[data-pz-close]")) closePuzzles();
  else if (e.target.closest("[data-pz-next]")) loadPuzzle();
  else if (e.target.closest("[data-pz-reveal]")) pzReveal();
  else if (e.target.closest("[data-pz-hint]") && pz.status === "play") {
    pz.hint = fromUci(pz.solution[pz.idx]).from;
    pz.sel = null;
    pz.msg = { kind: "info", text: "Hint: move the highlighted piece." };
    if (!pz.failed) { pz.failed = true; pzAdd("missed", 1); }
    renderPuzzle();
  }
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && pz) closePuzzles(); });
