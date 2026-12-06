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

function newTwinGame(userColor) {
  const twinColorName = userColor === "w" ? "black" : "white";
  state.twin = {
    chess: new window.Chess(),
    userColor,
    games: filteredGames().filter((g) => g.color === twinColorName),
    selected: null,
    info: null,
    thinking: false,
    bookMoves: 0,
    inBook: true,
  };
  if (userColor === "b") setTimeout(twinPlay, 400);
}

function twinBookCandidates() {
  const t = state.twin;
  const hist = t.chess.history();
  const idx = hist.length;
  const reach = t.games.filter((g) => g.plies.length > idx && hist.every((m, i) => g.plies[i] === m));
  return { reach, counts: [...groupBy(reach, (g) => g.plies[idx]).entries()].map(([m, l]) => ({ m, n: l.length, ...wdl(l) })).sort((x, y) => y.n - x.n) };
}

function twinPlay() {
  const t = state.twin;
  if (!t || t.chess.isGameOver() || t.chess.turn() === t.userColor) return;
  const { reach, counts } = t.inBook ? twinBookCandidates() : { reach: [], counts: [] };
  if (counts.length) {
    let r = Math.random() * reach.length;
    const pick = counts.find((c) => (r -= c.n) < 0) || counts[0];
    try {
      t.chess.move(pick.m);
      t.bookMoves++;
      t.info = { book: true, move: pick.m, n: pick.n, total: reach.length, others: counts.filter((c) => c !== pick).slice(0, 3) };
      t.selected = null;
      renderTwin();
      return;
    } catch { /* fall through to engine */ }
  }
  t.inBook = false;
  t.thinking = true;
  renderTwin();
  setTimeout(() => {
    if (state.twin !== t) return;
    const str = twinStrength();
    const res = engineMove(t.chess.fen(), str);
    t.chess.move(res.move);
    t.thinking = false;
    t.info = { book: false, move: res.move.san, label: str.label };
    renderTwin();
  }, 60);
}

function tabTwin() {
  if (!state.twin) newTwinGame("w");
  return `<div id="twinWrap">${twinInner()}</div>`;
}

function renderTwin() {
  const wrap = $("#twinWrap");
  if (wrap) wrap.innerHTML = twinInner();
}

function twinInner() {
  const t = state.twin;
  const p = esc(state.profile.username);
  const c = t.chess;
  const hist = c.history({ verbose: true });
  const last = hist[hist.length - 1];
  const targets = t.selected ? c.moves({ square: t.selected, verbose: true }).map((m) => m.to) : [];
  const check = c.inCheck() ? kingSquare(c, c.turn()) : null;
  let status;
  if (c.isCheckmate()) status = c.turn() === t.userColor ? `<span class="loss">Checkmate — the twin wins.</span>` : `<span class="win">Checkmate — you beat the twin! 🎉</span>`;
  else if (c.isDraw()) status = `<span>Draw${c.isStalemate() ? " by stalemate" : c.isThreefoldRepetition() ? " by repetition" : c.isInsufficientMaterial() ? " — insufficient material" : ""}.</span>`;
  else if (t.thinking) status = `<span class="muted">The twin is thinking…</span>`;
  else status = c.turn() === t.userColor ? `<b>Your move</b>${c.inCheck() ? ` <span class="loss">— you're in check</span>` : ""}` : `<span class="muted">Twin to move…</span>`;

  let info = `<p class="muted" style="margin:0">The twin plays ${p}'s own opening moves, as often as they really play them.</p>`;
  if (t.info && t.info.book)
    info = `<div class="twin-info book"><div class="label-eyebrow">📖 From their games</div><p>Played <b class="mono">${esc(t.info.move)}</b> — ${p} chose this in <b>${t.info.n}</b> of ${t.info.total} games from this position.${t.info.others.length ? ` Other options: ${t.info.others.map((o) => `<span class="mono">${esc(o.m)}</span> (${o.n})`).join(", ")}.` : ""}</p></div>`;
  else if (t.info)
    info = `<div class="twin-info engine"><div class="label-eyebrow">⚙️ Out of their book</div><p>This position never came up in their games, so the engine is playing (${esc(t.info.label)} strength) — last move <b class="mono">${esc(t.info.move)}</b>.</p></div>`;

  const sans = c.history();
  let moveRows = "";
  for (let i = 0; i < sans.length; i += 2)
    moveRows += `<span class="mvno">${i / 2 + 1}.</span><span class="mv-static ${i === sans.length - 1 ? "on" : ""}">${esc(sans[i])}</span><span class="mv-static ${i + 1 === sans.length - 1 ? "on" : ""}">${esc(sans[i + 1] || "")}</span>`;

  return `
    <div class="twin">
      <div class="twin-board">
        <div class="player-bar"><span class="dot ${t.userColor === "w" ? "black" : "white"}"></span><b>${p}'s twin</b> <span class="muted small">${t.games.length} games in its book</span></div>
        ${renderBoard({ fen: c.fen(), orientation: t.userColor, lastMove: last, selected: t.selected, targets, check, interactive: true, id: "twinBoard" })}
        <div class="player-bar"><span class="dot ${t.userColor === "w" ? "white" : "black"}"></span><b>You</b></div>
      </div>
      <div class="card twin-side">
        <h3>Play ${p}'s twin</h3>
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
          <button class="btn btn-ghost" id="twinUndo" ${sans.length < 1 || t.thinking ? "disabled" : ""}>Undo</button>
        </div>
        <p class="muted small" style="margin:14px 0 0">Book uses ${p}'s games in the current filters (${esc($("#periodSel").selectedOptions[0].text.toLowerCase())}, ${esc($("#classSel").selectedOptions[0].text.toLowerCase())}). Change them above, then start a new game.</p>
      </div>
    </div>`;
}

function twinClick(sq) {
  const t = state.twin;
  const c = t.chess;
  if (t.thinking || c.isGameOver() || c.turn() !== t.userColor) return;
  if (t.selected) {
    const legal = c.moves({ square: t.selected, verbose: true }).find((m) => m.to === sq);
    if (legal) {
      c.move({ from: t.selected, to: sq, promotion: "q" });
      t.selected = null;
      renderTwin();
      setTimeout(twinPlay, 350);
      return;
    }
  }
  const piece = c.get(sq);
  t.selected = piece && piece.color === t.userColor && t.selected !== sq ? sq : null;
  renderTwin();
}
