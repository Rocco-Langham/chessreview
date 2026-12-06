/* ChessReview — Play-twin mode. */
"use strict";

// ----------------------------------------------------------- play twin
/**
 * The twin plays the reviewed player's own moves while the position is still in their
 * games ("book"), picking each move as often as they did. Once out of book, a small
 * engine takes over, weakened to roughly their rating.
 */
function twinStrength() {
  const games = state.twin ? state.twin.games : [];
  const r = avg(games.slice(-50), (g) => g.myRating) || 1200;
  if (r < 900) return { depth: 1, noise: 150, label: "beginner" };
  if (r < 1300) return { depth: 2, noise: 80, label: "casual" };
  if (r < 1700) return { depth: 2, noise: 30, label: "club" };
  if (r < 2100) return { depth: 3, noise: 15, label: "strong club" };
  return { depth: 3, noise: 0, label: "strongest available" };
}

// Clock choices: minutes + increment (seconds). "none" = untimed.
const TWIN_CLOCKS = { none: null, "3+2": [3, 2], "5+0": [5, 0], "10+0": [10, 0], "15+10": [15, 10] };
let twinTimer = null;

function newTwinGame(userColor) {
  const twinColorName = userColor === "w" ? "black" : "white";
  const tc = TWIN_CLOCKS[state.twinClock || "none"];
  state.twin = {
    chess: new window.Chess(),
    userColor,
    games: filteredGames().filter((g) => g.color === twinColorName),
    selected: null,
    info: null,
    thinking: false,
    bookMoves: 0,
    inBook: true,
    promo: null, // { from, to } while choosing a promotion piece
    clock: tc ? { w: tc[0] * 60000, b: tc[0] * 60000, inc: tc[1] * 1000, since: null } : null,
    flagged: null, // colour that ran out of time
    clockLog: [],  // seconds left for the mover after each ply (for the game viewer)
    started: Date.now(),
  };
  startTwinTimer();
  if (userColor === "b") setTimeout(twinPlay, 400);
}

const twinOver = (t) => !!t.flagged || t.chess.isGameOver();

// ---------- clock ----------
/** Time left for a colour right now (ms). */
function clockLeft(t, color) {
  const c = t.clock;
  let ms = c[color];
  if (c.since != null && t.chess.turn() === color && !twinOver(t)) ms -= performance.now() - c.since;
  return Math.max(0, ms);
}
/** Called after every move: charge the mover, add the increment, start the other side. */
function clockAfterMove(t, mover) {
  const c = t.clock;
  if (!c || t.flagged) return;
  const now = performance.now();
  if (c.since != null) c[mover] = Math.max(0, c[mover] - (now - c.since)) + c.inc;
  // the clock starts once both sides have made a move, like on chess.com
  c.since = t.chess.history().length >= 2 ? now : null;
  t.clockLog[t.chess.history().length - 1] = c[mover] / 1000;
}
function fmtTwinClock(ms) {
  const s = ms / 1000;
  if (s < 10) return `0:0${s.toFixed(1)}`;
  const m = Math.floor(s / 60), r = Math.floor(s % 60);
  return `${m}:${String(r).padStart(2, "0")}`;
}
function startTwinTimer() {
  clearInterval(twinTimer);
  twinTimer = setInterval(() => {
    const t = state.twin;
    if (!t || !t.clock) { clearInterval(twinTimer); return; }
    if (!$("#twinBoard")) return; // tab not visible; time still counts
    if (!twinOver(t) && t.clock.since != null) {
      const side = t.chess.turn();
      if (clockLeft(t, side) <= 0) {
        t.clock[side] = 0;
        t.flagged = side;
        t.thinking = false;
        t.promo = null;
        renderTwin();
        return;
      }
    }
    for (const side of ["w", "b"]) {
      const el = $(`#twinClock-${side}`);
      if (!el) continue;
      const left = clockLeft(t, side);
      el.textContent = fmtTwinClock(left);
      el.classList.toggle("low", left < 20000);
      el.classList.toggle("running", t.clock.since != null && t.chess.turn() === side && !twinOver(t));
    }
  }, 100);
}

// ---------- the twin's moves ----------
function twinBookCandidates() {
  const t = state.twin;
  const hist = t.chess.history();
  const idx = hist.length;
  const reach = t.games.filter((g) => g.plies.length > idx && hist.every((m, i) => g.plies[i] === m));
  return { reach, counts: [...groupBy(reach, (g) => g.plies[idx]).entries()].map(([m, l]) => ({ m, n: l.length, ...wdl(l) })).sort((x, y) => y.n - x.n) };
}

function twinPlay() {
  const t = state.twin;
  if (!t || state.twin !== t || twinOver(t) || t.chess.turn() === t.userColor) return;
  const me = t.chess.turn();
  const { reach, counts } = t.inBook ? twinBookCandidates() : { reach: [], counts: [] };
  if (counts.length) {
    let r = Math.random() * reach.length;
    const pick = counts.find((c) => (r -= c.n) < 0) || counts[0];
    try {
      t.chess.move(pick.m);
      clockAfterMove(t, me);
      t.bookMoves++;
      t.info = { book: true, move: pick.m, n: pick.n, total: reach.length, others: counts.filter((c) => c !== pick).slice(0, 3) };
      renderTwin();
      return;
    } catch { /* fall through to engine */ }
  }
  t.inBook = false;
  t.thinking = true;
  renderTwin();
  setTimeout(() => {
    if (state.twin !== t || twinOver(t)) return;
    const str = twinStrength();
    // in time trouble, think less
    const opts = { ...str };
    if (t.clock && clockLeft(t, me) < 15000) opts.depth = Math.min(opts.depth, 2);
    const res = engineMove(t.chess.fen(), opts);
    t.chess.move(res.move);
    clockAfterMove(t, me);
    t.thinking = false;
    t.info = { book: false, move: res.move.san, label: str.label };
    renderTwin();
  }, 60);
}

// ---------- your moves ----------
const canUserMove = (t) => t && !t.thinking && !t.promo && !twinOver(t) && t.chess.turn() === t.userColor;

/** Try to play from → to. Returns true if it was a legal move (or opened the promotion picker). */
function twinTryMove(from, to) {
  const t = state.twin;
  if (!canUserMove(t) || from === to) return false;
  const legal = t.chess.moves({ square: from, verbose: true }).filter((m) => m.to === to);
  if (!legal.length) return false;
  if (legal.some((m) => m.promotion)) {
    t.promo = { from, to };
    t.selected = null;
    renderTwin();
    return true;
  }
  finishUserMove(from, to);
  return true;
}
function finishUserMove(from, to, promotion) {
  const t = state.twin;
  t.chess.move({ from, to, promotion });
  clockAfterMove(t, t.userColor);
  t.selected = null;
  t.promo = null;
  renderTwin();
  setTimeout(twinPlay, 350);
}
function twinPromote(piece) {
  const t = state.twin;
  if (!t || !t.promo) return;
  if (!piece) { t.promo = null; renderTwin(); return; }
  finishUserMove(t.promo.from, t.promo.to, piece);
}

function twinClick(sq) {
  const t = state.twin;
  if (!canUserMove(t)) return;
  if (t.selected && twinTryMove(t.selected, sq)) return;
  const piece = t.chess.get(sq);
  t.selected = piece && piece.color === t.userColor && t.selected !== sq ? sq : null;
  renderTwin();
}

function twinUndo() {
  const t = state.twin;
  if (!t || t.thinking || t.flagged) return;
  t.promo = null;
  t.chess.undo();
  if (t.chess.turn() !== t.userColor) t.chess.undo();
  t.selected = null; t.info = null;
  t.inBook = true; t.bookMoves = Math.min(t.bookMoves, t.chess.history().length);
  t.clockLog.length = t.chess.history().length;
  if (t.clock) t.clock.since = t.chess.history().length >= 2 ? performance.now() : null;
  renderTwin();
  if (t.chess.turn() !== t.userColor) setTimeout(twinPlay, 300);
}

// ---------- drag and drop ----------
let twinDrag = null; // { from, x, y, ghost, started }

document.addEventListener("pointerdown", (e) => {
  const sqEl = e.target.closest("#twinBoard [data-sq]");
  const t = state.twin;
  if (!sqEl || e.button !== 0 || !canUserMove(t)) return;
  const sq = sqEl.dataset.sq;
  const p = t.chess.get(sq);
  if (!p || p.color !== t.userColor) return;
  twinDrag = { from: sq, x: e.clientX, y: e.clientY, ghost: null, started: false, size: sqEl.getBoundingClientRect().width };
});
document.addEventListener("pointermove", (e) => {
  const d = twinDrag;
  if (!d) return;
  if (!d.started) {
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return;
    d.started = true;
    const t = state.twin;
    t.selected = d.from;
    renderTwin(); // shows the target dots
    const pc = $(`#twinBoard [data-sq="${d.from}"] .pc`);
    d.ghost = document.createElement("div");
    d.ghost.className = "drag-ghost";
    d.ghost.style.width = d.ghost.style.height = `${d.size}px`;
    d.ghost.innerHTML = pc ? pc.outerHTML : "";
    document.body.appendChild(d.ghost);
    if (pc) pc.classList.add("dragging");
  }
  e.preventDefault();
  d.ghost.style.transform = `translate(${e.clientX - d.size / 2}px, ${e.clientY - d.size / 2}px)`;
  $$("#twinBoard .sq.drop-over").forEach((s) => s.classList.remove("drop-over"));
  const over = document.elementFromPoint(e.clientX, e.clientY)?.closest("#twinBoard [data-sq]");
  if (over) over.classList.add("drop-over");
});
function endTwinDrag(e, cancelled) {
  const d = twinDrag;
  twinDrag = null;
  if (!d || !d.started) return;
  d.ghost.remove();
  // the click that follows a drag must not count as a second click
  window.__twinSkipClick = true;
  setTimeout(() => (window.__twinSkipClick = false), 0);
  const over = !cancelled && document.elementFromPoint(e.clientX, e.clientY)?.closest("#twinBoard [data-sq]");
  if (over && twinTryMove(d.from, over.dataset.sq)) return;
  // dropped somewhere illegal: snap back, keep it selected so a click can finish the move
  if (state.twin) { state.twin.selected = d.from; renderTwin(); }
}
document.addEventListener("pointerup", (e) => endTwinDrag(e, false));
document.addEventListener("pointercancel", (e) => endTwinDrag(e, true));

// ---------- rendering ----------
function tabTwin() {
  if (!state.twin) newTwinGame("w");
  return `<div id="twinWrap" class="${state.twinFull ? "fs" : ""}">${twinInner()}</div>`;
}

function renderTwin() {
  const wrap = $("#twinWrap");
  if (wrap) wrap.innerHTML = twinInner();
}

function promoPicker(t) {
  const { to } = t.promo;
  const color = t.userColor === "w" ? "white" : "black";
  const glyph = { q: "♛", r: "♜", b: "♝", n: "♞" };
  // place the picker over the promotion file, from the edge of the board inwards
  const fi = "abcdefgh".indexOf(to[0]);
  const col = t.userColor === "w" ? fi : 7 - fi;
  return `<div class="promo-pick" style="left:${col * 12.5}%">
    ${["q", "r", "b", "n"].map((k) => `<button data-promo="${k}" title="${{ q: "Queen", r: "Rook", b: "Bishop", n: "Knight" }[k]}"><span class="pc ${color}">${glyph[k]}&#xFE0E;</span></button>`).join("")}
    <button data-promo="" class="promo-x" title="Cancel">✕</button>
  </div>`;
}

function twinInner() {
  const t = state.twin;
  const p = esc(state.profile.username);
  const c = t.chess;
  const hist = c.history({ verbose: true });
  const last = hist[hist.length - 1];
  const targets = t.selected ? c.moves({ square: t.selected, verbose: true }).map((m) => m.to) : [];
  const check = c.inCheck() ? kingSquare(c, c.turn()) : null;
  const twinCol = t.userColor === "w" ? "b" : "w";
  let status;
  if (t.flagged) status = t.flagged === t.userColor ? `<span class="loss">You ran out of time — the twin wins.</span>` : `<span class="win">The twin ran out of time — you win! 🎉</span>`;
  else if (c.isCheckmate()) status = c.turn() === t.userColor ? `<span class="loss">Checkmate — the twin wins.</span>` : `<span class="win">Checkmate — you beat the twin! 🎉</span>`;
  else if (c.isDraw()) status = `<span>Draw${c.isStalemate() ? " by stalemate" : c.isThreefoldRepetition() ? " by repetition" : c.isInsufficientMaterial() ? " — insufficient material" : ""}.</span>`;
  else if (t.promo) status = `<b>Choose a piece to promote to</b>`;
  else if (t.thinking) status = `<span class="muted">The twin is thinking…</span>`;
  else status = c.turn() === t.userColor ? `<b>Your move</b>${c.inCheck() ? ` <span class="loss">— you're in check</span>` : ""}` : `<span class="muted">Twin to move…</span>`;

  let info = `<p class="muted" style="margin:0">The twin plays ${p}'s own opening moves, as often as they really play them. Click or drag pieces to move.</p>`;
  if (t.info && t.info.book)
    info = `<div class="twin-info book"><div class="label-eyebrow">📖 From their games</div><p>Played <b class="mono">${esc(t.info.move)}</b> — ${p} chose this in <b>${t.info.n}</b> of ${t.info.total} games from this position.${t.info.others.length ? ` Other options: ${t.info.others.map((o) => `<span class="mono">${esc(o.m)}</span> (${o.n})`).join(", ")}.` : ""}</p></div>`;
  else if (t.info)
    info = `<div class="twin-info engine"><div class="label-eyebrow">⚙️ Out of their book</div><p>This position never came up in their games, so the engine is playing (${esc(t.info.label)} strength) — last move <b class="mono">${esc(t.info.move)}</b>.</p></div>`;

  const sans = c.history();
  let moveRows = "";
  for (let i = 0; i < sans.length; i += 2)
    moveRows += `<span class="mvno">${i / 2 + 1}.</span><span class="mv-static ${i === sans.length - 1 ? "on" : ""}">${esc(sans[i])}</span><span class="mv-static ${i + 1 === sans.length - 1 ? "on" : ""}">${esc(sans[i + 1] || "")}</span>`;

  const clockEl = (side) => (t.clock
    ? `<span class="twin-clock ${clockLeft(t, side) < 20000 ? "low" : ""} ${t.clock.since != null && c.turn() === side && !twinOver(t) ? "running" : ""}" id="twinClock-${side}">${fmtTwinClock(clockLeft(t, side))}</span>`
    : "");
  const clockName = Object.keys(TWIN_CLOCKS).find((k) => k === (state.twinClock || "none"));

  return `
    <div class="twin">
      <div class="twin-board">
        <div class="player-bar"><span class="dot ${twinCol === "w" ? "white" : "black"}"></span><b>${p}'s twin</b> <span class="muted small">${t.games.length} games in its book</span>${clockEl(twinCol)}</div>
        <div class="board-wrap">
          ${renderBoard({ fen: c.fen(), orientation: t.userColor, lastMove: last, selected: t.selected, targets, check, interactive: true, id: "twinBoard" })}
          ${t.promo ? promoPicker(t) : ""}
        </div>
        <div class="player-bar"><span class="dot ${t.userColor === "w" ? "white" : "black"}"></span><b>You</b>${clockEl(t.userColor)}</div>
      </div>
      <div class="card twin-side">
        <div class="twin-title"><h3>Play ${p}'s twin</h3>
          <button class="btn btn-ghost" id="twinFullscreen" title="${state.twinFull ? "Exit full screen (Esc)" : "Full screen"}">${state.twinFull ? "✕ Exit full screen" : "⛶ Full screen"}</button></div>
        <div class="twin-status">${status}</div>
        ${info}
        <div class="twin-meta"><span>Book moves played: <b>${t.bookMoves}</b></span><span>${t.inBook ? `<span class="win">● In their book</span>` : `<span class="muted">● Engine</span>`}</span></div>
        <div class="move-grid mono">${moveRows || `<span class="muted" style="grid-column:1/-1">No moves yet.</span>`}</div>
        <div class="twin-actions">
          <div class="dropdown up">
            <button class="btn dd-btn">New game ▾</button>
            <div class="dd-menu">
              <button data-twin-new="w">♔ Play as White</button>
              <button data-twin-new="b">♚ Play as Black</button>
              <button data-twin-new="r">🎲 Random colour</button>
            </div>
          </div>
          <label class="twin-tc">⏱ <select id="twinClockSel" title="Clock for the next game">
            ${Object.keys(TWIN_CLOCKS).map((k) => `<option value="${k}" ${k === clockName ? "selected" : ""}>${k === "none" ? "No clock" : k}</option>`).join("")}
          </select></label>
          <button class="btn btn-ghost" id="twinUndo" ${sans.length < 1 || t.thinking || t.flagged ? "disabled" : ""}>Undo</button>
        </div>
        ${sans.length >= 2 ? `<div class="twin-actions">
          ${twinOver(t) || !t.clock ? `<button class="btn btn-play" data-twin-review>🔍 Review this game</button>` : ""}
          <button class="btn btn-ghost" data-twin-pgn>Copy PGN</button>
        </div>` : ""}
        <p class="muted small" style="margin:14px 0 0">Book uses ${p}'s games in the current filters (${esc($("#periodSel").selectedOptions[0].text.toLowerCase())}, ${esc($("#classSel").selectedOptions[0].text.toLowerCase())}). Change them above, then start a new game.</p>
      </div>
    </div>`;
}

// promotion picker + clock choice
document.addEventListener("click", (e) => {
  const pr = e.target.closest("#twinWrap [data-promo]");
  if (pr) { twinPromote(pr.dataset.promo); }
}, true);
document.addEventListener("change", (e) => {
  if (e.target.id !== "twinClockSel") return;
  state.twinClock = e.target.value;
  // a clock change starts a fresh game with the same colour
  newTwinGame(state.twin ? state.twin.userColor : "w");
  renderTwin();
});

// ---------- review and export ----------
function twinResult(t) {
  const c = t.chess;
  const youWhite = t.userColor === "w";
  if (t.flagged) return { res: t.flagged === "w" ? "0-1" : "1-0", outcome: t.flagged === t.userColor ? "loss" : "win", how: "Time" };
  if (c.isCheckmate()) return { res: c.turn() === "w" ? "0-1" : "1-0", outcome: c.turn() === t.userColor ? "loss" : "win", how: "Checkmate" };
  if (c.isDraw()) return { res: "1/2-1/2", outcome: "draw", how: c.isStalemate() ? "Stalemate" : c.isThreefoldRepetition() ? "Repetition" : c.isInsufficientMaterial() ? "Insufficient material" : "50-move rule" };
  return { res: "*", outcome: "ongoing", how: "", youWhite };
}

function twinPgn(t) {
  const names = { you: "You", twin: `${state.profile.username}'s twin` };
  const r = twinResult(t);
  const d = new Date(t.started);
  const headers = {
    Event: `ChessReview: vs ${state.profile.username}'s twin`,
    Site: location.origin,
    Date: `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}`,
    White: t.userColor === "w" ? names.you : names.twin,
    Black: t.userColor === "w" ? names.twin : names.you,
    Result: r.res,
  };
  const tc = twinTimeControl(t);
  if (tc) headers.TimeControl = tc;
  const head = Object.entries(headers).map(([k, v]) => `[${k} "${String(v).replace(/"/g, "'")}"]`).join("\n");
  // movetext, with clock comments when the game had a clock
  const sans = t.chess.history();
  let body = "";
  sans.forEach((m, i) => {
    if (i % 2 === 0) body += `${i / 2 + 1}. `;
    body += m + " ";
    const sec = t.clock ? t.clockLog[i] : null;
    if (sec != null) {
      const h = Math.floor(sec / 3600), mm = Math.floor((sec % 3600) / 60), ss = (sec % 60).toFixed(1);
      body += `{[%clk ${h}:${String(mm).padStart(2, "0")}:${ss.padStart(4, "0")}]} `;
    }
  });
  return `${head}\n\n${body}${r.res}\n`;
}

function twinTimeControl(t) {
  const tc = TWIN_CLOCKS[state.twinClock || "none"];
  return t.clock && tc ? `${tc[0] * 60}+${tc[1]}` : "";
}

function twinReview() {
  const t = state.twin;
  if (!t || t.chess.history().length < 1) return;
  const r = twinResult(t);
  const you = { username: "You", rating: "" };
  const twin = { username: `${state.profile.username}'s twin`, rating: "" };
  const youW = t.userColor === "w";
  const tc = twinTimeControl(t);
  openLocalGame(
    { color: youW ? "white" : "black", outcome: r.outcome, how: r.how, timeClass: "Practice game", timeControl: tc, end: Date.now(), opening: "" },
    twinPgn(t),
    youW ? you : twin,
    youW ? twin : you,
    t.clock ? t.chess.history().map((_, i) => t.clockLog[i] ?? null) : null,
  );
}

document.addEventListener("click", (e) => {
  if (e.target.closest("[data-twin-review]")) { twinReview(); return; }
  const cp = e.target.closest("[data-twin-pgn]");
  if (cp && state.twin) copyText(cp, twinPgn(state.twin));
});

// ---------- full screen ----------
/** The twin fills the window (CSS), and asks the browser for real full screen where allowed. */
function setTwinFull(on) {
  state.twinFull = on;
  document.body.classList.toggle("no-scroll", on);
  const wrap = $("#twinWrap");
  if (wrap) wrap.classList.toggle("fs", on);
  if (on && document.fullscreenEnabled && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
  if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  renderTwin();
}
document.addEventListener("click", (e) => {
  if (e.target.closest("#twinFullscreen")) setTwinFull(!state.twinFull);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && state.twinFull && !state.viewer && $("#twinWrap")) {
    if (state.twin && state.twin.promo) return; // Esc there is for the promotion picker
    setTwinFull(false);
  }
});
// leaving the browser's full screen (its own Esc) also leaves ours
document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement && state.twinFull) setTwinFull(false);
});
