/* ChessReview — Openings tab: repertoire, opening detail board and move explorer. */
"use strict";

// ----------------------------------------------------------- openings
const { renderBoard, playLine, kingSquare, engineMove } = window.ChessUI;

function tabOpenings(a) {
  const color = state.openColor;
  const rows = a.openings[color];
  const total = sum(rows, (r) => r.n);
  if (!rows.some((r) => r.name === state.openSel)) { state.openSel = rows[0] && rows[0].name; state.openLine = null; }
  const sel = rows.find((r) => r.name === state.openSel);
  const exGames = a.games.filter((g) => g.color === state.exColor);

  const variationRows = (r) => {
    const vars = [...groupBy(r.list, "opening").entries()].map(([name, l]) => ({ name, ...wdl(l) })).sort((x, y) => y.n - x.n).slice(0, 6);
    const short = (name) => (name.startsWith(r.name + " ") ? "…" + name.slice(r.name.length) : name === r.name ? "Main line" : name);
    return vars.map((v) => `<tr class="sub"><td><span class="ellipsis" title="${esc(v.name)}">${esc(short(v.name))}</span>${wdlBar(v, "rep-bar")}</td><td class="num">${v.n}</td><td class="num">${scoreTxt(v)}</td></tr>`).join("");
  };

  const list = `<div class="table-wrap"><table class="rep-table">
    <thead><tr><th>Opening</th><th class="num">Games</th><th class="num">Score</th></tr></thead>
    <tbody>${rows.slice(0, 20).map((r) => {
      const open = state.openExpanded.has(color + r.name);
      return `<tr class="click ${r.name === state.openSel ? "sel" : ""}" data-open="${esc(r.name)}">
        <td><div class="rep-name"><button class="caret ${open ? "open" : ""}" data-expand="${esc(r.name)}" aria-label="Show variations">▸</button><span class="ellipsis" title="${esc(r.name)}">${esc(r.name)}</span></div>${wdlBar(r, "rep-bar")}</td>
        <td class="num">${r.n}<div class="muted small">${pct(r.n, total)}%</div></td>
        <td class="num">${scoreTxt(r)}</td></tr>${open ? variationRows(r) : ""}`;
    }).join("")}</tbody></table></div>
    ${rows.length > 20 ? `<p class="muted small" style="margin:10px 0 0">${rows.length - 20} more openings with fewer games</p>` : ""}`;

  // headline tiles: most played, best and worst (at least 5 games)
  const solid = rows.filter((r) => r.n >= 5 && r.name !== "Unknown");
  const best = solid.slice().sort((x, y) => y.score - x.score)[0];
  const worst = solid.slice().sort((x, y) => x.score - y.score)[0];
  const tile = (label, r, note) => r
    ? `<button class="open-tile" data-open-pick="${esc(r.name)}"><span class="k">${label}</span><span class="t" title="${esc(r.name)}">${esc(r.name)}</span><span class="s">${note(r)}</span></button>`
    : `<div class="open-tile empty-tile"><span class="k">${label}</span><span class="t muted">—</span><span class="s">not enough games</span></div>`;

  return `
    <div class="row-head">
      <div class="seg" id="openColorSeg">
        <button data-v="white" class="${color === "white" ? "on" : ""}">♔ As White · ${a.white.n}</button>
        <button data-v="black" class="${color === "black" ? "on" : ""}">♚ As Black · ${a.black.n}</button>
      </div>
      <span class="muted small">${rows.length} openings · click one to study it on the board</span>
    </div>
    <div class="open-tiles">
      ${tile("Most played", rows[0], (r) => `${r.n} games · ${pct(r.n, total)}% of their ${color} games`)}
      ${tile("Best results", best, (r) => `<b class="win">${Math.round(r.score)}%</b> score · ${r.n} games`)}
      ${tile("Needs work", worst && worst !== best ? worst : null, (r) => `<b class="loss">${Math.round(r.score)}%</b> score · ${r.n} games`)}
    </div>
    <div class="open-layout">
      <div class="card open-list-card"><h3>Repertoire</h3>${rows.length ? list : `<div class="empty">No games as ${color}.</div>`}</div>
      <div class="card open-detail-card">${sel ? openingDetail(sel, color) : `<div class="empty">Select an opening.</div>`}</div>
    </div>
    <div class="card explorer-card ${state.exFull ? "fs" : ""}" id="explorerCard">${moveExplorer(exGames, state.exColor)}</div>`;
}

function openingDetail(r, color) {
  const list = r.list;
  const acc = list.filter((g) => g.myAcc != null);
  const avgMoves = avg(list.filter((g) => g.moves), (g) => g.moves);
  const half = Math.floor(list.length / 2);
  const older = wdl(list.slice(0, half)), recent = wdl(list.slice(half));
  const lines = [...groupBy(list.filter((g) => g.plies.length >= 8), (g) => g.plies.slice(0, 8).join(" ")).entries()]
    .map(([k, l]) => ({ plies: k.split(" "), ...wdl(l) })).sort((x, y) => y.n - x.n).slice(0, 4);
  const losses = list.filter((g) => g.outcome === "loss");
  const lossHow = [...groupBy(losses, "how").entries()].map(([k, v]) => [k, v.length]).sort((x, y) => y[1] - x[1]);
  const recentGames = list.slice(-4).reverse();
  const trend = recent.score - older.score;

  // board line: chosen line, else the most common one, else the first game's moves
  if (!state.openLine) {
    state.openLine = lines[0] ? lines[0].plies : (list.find((g) => g.plies.length) || { plies: [] }).plies.slice(0, 8);
    state.openStep = state.openLine.length;
  }
  const line = state.openLine;
  const step = Math.min(state.openStep, line.length);
  const { chess, moves } = playLine(line, step);
  const last = moves[moves.length - 1];
  const moveList = line.map((m, i) => `${i % 2 === 0 ? `<span class="mvno">${i / 2 + 1}.</span>` : ""}<button class="mv ${i === step - 1 ? "on" : ""}" data-step="${i + 1}">${esc(m)}</button>`).join("");

  return `
    <div class="row-head"><h3 style="margin:0">${esc(r.name)}</h3><span class="score-pill ${scoreClass(r.score)}">${Math.round(r.score)}% · ${r.n} games</span></div>
    <div class="open-detail">
    <div class="opening-board">
      ${renderBoard({ fen: chess.fen(), orientation: color === "white" ? "w" : "b", lastMove: last, id: "openBoard" })}
      <div class="board-controls">
        <button data-step="0" title="Start">⏮</button><button data-step="${Math.max(0, step - 1)}" title="Back">◀</button>
        <button data-step="${Math.min(line.length, step + 1)}" title="Forward">▶</button><button data-step="${line.length}" title="End">⏭</button>
      </div>
      <div class="move-list mono">${moveList}</div>
    </div>
    <div class="open-facts">
    <div class="mini-stats">
      <div><div class="k">Accuracy</div><div class="v">${acc.length ? fmt1(avg(acc, (g) => g.myAcc)) : "—"}</div></div>
      <div><div class="k">Avg length</div><div class="v">${avgMoves ? Math.round(avgMoves) : "—"}</div></div>
      ${list.length >= 8 ? `<div><div class="k" data-tip="Recent half of games vs older half">Trend</div><div class="v ${trend >= 5 ? "win" : trend <= -5 ? "loss" : ""}">${trend >= 0 ? "+" : ""}${Math.round(trend)}%</div></div>` : ""}
    </div>
    ${lines.length ? `<details class="dd-section" open><summary>Most common lines</summary>
      <ul class="list">${lines.map((l, i) => `<li class="line-row ${l.plies.join(" ") === line.join(" ") ? "on" : ""}" data-line="${i}"><span class="mono">${esc(fmtLine(l.plies))}</span><span class="muted small nowrap">${l.n} · ${scoreTxt(l)}</span></li>`).join("")}</ul></details>` : ""}
    ${losses.length >= 3 ? `<details class="dd-section"><summary>How they lose it</summary>${barList(lossHow, losses.length, "var(--loss)")}</details>` : ""}
    <details class="dd-section"><summary>Recent games</summary>
    <ul class="list">${recentGames.map((g) => `<li class="game-li" data-view-game="${esc(g.url)}" style="display:flex;justify-content:space-between;gap:10px"><span><span class="result ${g.outcome}">${g.outcome === "win" ? "W" : g.outcome === "loss" ? "L" : "½"}</span> vs ${userLink(g.oppName)} <span class="muted small">${g.oppRating}</span></span><a class="small" href="${esc(g.url)}" target="_blank" rel="noopener">${fmtDate(new Date(g.end), false)} ↗</a></li>`).join("")}</ul></details>
    </div>
    </div>`;
}

const ARROW_COLORS = ["#81b64c", "#e6b33c", "#5b9bd5"];

function moveExplorer(games, color) {
  const path = state.exPath;
  const reach = games.filter((g) => path.every((m, i) => g.plies[i] === m));
  const idx = path.length;
  const whiteToMove = idx % 2 === 0;
  const theirMove = (color === "white") === whiteToMove;
  const withNext = reach.filter((g) => g.plies[idx]);
  const next = [...groupBy(withNext, (g) => g.plies[idx]).entries()]
    .map(([m, l]) => {
      // their most likely reply after this move (only meaningful on the opponent's turn)
      const replies = [...groupBy(l.filter((g) => g.plies[idx + 1]), (g) => g.plies[idx + 1]).entries()].sort((x, y) => y[1].length - x[1].length);
      const replyTotal = sum(replies, (r) => r[1].length);
      return { m, ...wdl(l), prob: withNext.length ? (l.length / withNext.length) * 100 : 0, reply: replies[0] ? { m: replies[0][0], prob: (replies[0][1].length / replyTotal) * 100, n: replyTotal } : null };
    })
    .sort((x, y) => y.n - x.n);
  const here = wdl(reach);
  const moveNo = Math.floor(idx / 2) + 1;
  const { chess, moves } = playLine(path);
  const fen = chess.fen();
  const arrows = [];
  next.slice(0, 3).forEach((r, i) => {
    try {
      const mv = new window.Chess(fen).move(r.m);
      arrows.push({ from: mv.from, to: mv.to, color: ARROW_COLORS[i], width: i === 0 ? 0.2 : 0.14, label: `${Math.round(r.prob)}%` });
    } catch { /* ignore */ }
  });
  const crumbs = [`<button class="start" data-ex="0">Start</button>`]
    .concat(path.map((m, i) => `<button data-ex="${i + 1}">${i % 2 === 0 ? Math.floor(i / 2) + 1 + "." : ""}${esc(m)}</button>`)).join("");
  const posName = reach.length ? openingRows(reach)[0]?.name : null;
  const mvLabel = (m, ply) => `${ply % 2 === 0 ? Math.floor(ply / 2) + 1 + "." : Math.floor(ply / 2) + 1 + "…"}${esc(m)}`;
  const probBar = (p, col) => `<div class="prob"><div class="prob-track"><div class="prob-fill" style="width:${p}%;background:${col}"></div></div><b>${p < 1 ? "<1" : Math.round(p)}%</b></div>`;

  // headline prediction
  let predict = "";
  if (next[0]) {
    if (theirMove) {
      predict = `<div class="predict them"><span class="label-eyebrow">Most likely next move</span><div><b class="mono big">${mvLabel(next[0].m, idx)}</b><span class="predict-pct">${Math.round(next[0].prob)}%</span></div>${next[1] ? `<span class="muted small">then ${mvLabel(next[1].m, idx)} ${Math.round(next[1].prob)}%${next[2] ? ` · ${mvLabel(next[2].m, idx)} ${Math.round(next[2].prob)}%` : ""}</span>` : ""}</div>`;
    } else if (next[0].reply) {
      predict = `<div class="predict opp"><span class="label-eyebrow">If the opponent plays ${mvLabel(next[0].m, idx)}</span><div>they'll likely answer <b class="mono big">${mvLabel(next[0].reply.m, idx + 1)}</b><span class="predict-pct">${Math.round(next[0].reply.prob)}%</span></div></div>`;
    }
  }

  const table = !next.length
    ? `<div class="empty">${reach.length ? "No more moves recorded from here." : `${esc(state.profile.username)} has never reached this position. Step back with ◀ or keep moving pieces to explore.`}</div>`
    : theirMove
      ? `<div class="table-wrap"><table>
          <thead><tr><th>Their move</th><th>Chance they play it</th><th class="num">Games</th><th style="width:20%"></th><th class="num">Score</th></tr></thead>
          <tbody>${next.slice(0, 10).map((r, i) => `<tr class="click" data-move="${esc(r.m)}">
            <td class="mono nowrap"><span class="arrow-key" style="background:${ARROW_COLORS[i] || "transparent"}"></span><b>${mvLabel(r.m, idx)}</b></td>
            <td style="min-width:140px">${probBar(r.prob, ARROW_COLORS[i] || "#c3c7ce")}</td>
            <td class="num">${r.n}</td>
            <td>${wdlBar(r)}</td>
            <td class="num">${scoreTxt(r)}</td></tr>`).join("")}</tbody></table></div>`
      : `<div class="table-wrap"><table>
          <thead><tr><th>Opponent plays</th><th>How often</th><th>Their likely reply</th><th style="width:16%"></th><th class="num">Score</th></tr></thead>
          <tbody>${next.slice(0, 10).map((r, i) => `<tr class="click" data-move="${esc(r.m)}">
            <td class="mono nowrap"><span class="arrow-key" style="background:${ARROW_COLORS[i] || "transparent"}"></span><b>${mvLabel(r.m, idx)}</b></td>
            <td style="min-width:110px">${probBar(r.prob, "#5b9bd5")}</td>
            <td class="nowrap">${r.reply ? `<span class="mono"><b>${mvLabel(r.reply.m, idx + 1)}</b></span> <span class="reply-pct">${Math.round(r.reply.prob)}%</span>` : `<span class="muted">—</span>`}</td>
            <td>${wdlBar(r)}</td>
            <td class="num">${scoreTxt(r)}</td></tr>`).join("")}</tbody></table></div>`;

  const fs = state.exFull;
  return `
    <div class="row-head"><div class="row-head-left"><h3 style="margin:0">Move explorer <span class="muted">· ${esc(state.profile.username)} as</span></h3>
        <div class="seg" id="exColorSeg">
          <button data-excolor="white" class="${color === "white" ? "on" : ""}">♔ White</button>
          <button data-excolor="black" class="${color === "black" ? "on" : ""}">♚ Black</button>
        </div></div>
      <div class="row-head-right">
        <span class="muted small">Drag or click pieces to move · ${here.n} games reach this position · they score ${scoreTxt(here)}</span>
        <button class="btn btn-ghost" id="exFullscreen" title="Full screen (Esc to exit)">${fs ? "✕ Exit full screen" : "⛶ Full screen"}</button>
      </div></div>
    <div class="explorer">
      <div class="explorer-board">
        ${renderBoard({ fen, orientation: color === "white" ? "w" : "b", lastMove: moves[moves.length - 1], arrows: state.exSel ? [] : arrows, selected: state.exSel, targets: exTargets(chess), check: chess.inCheck() ? kingSquare(chess, chess.turn()) : null, interactive: true, id: "exBoard" })}
        <div class="board-controls">
          <button data-ex="0" title="Start">⏮</button><button data-ex="${Math.max(0, idx - 1)}" title="Back (←)">◀</button>
          ${next[0] ? `<button data-move="${esc(next[0].m)}" title="Most likely move (→)">▶</button>` : `<button disabled>▶</button>`}
        </div>
        ${fs ? `<p class="muted small" style="text-align:center;margin:8px 0 0">← → to step · Esc to exit</p>` : ""}
      </div>
      <div style="min-width:0">
        <div class="crumbs">${crumbs}</div>
        ${posName && path.length ? `<div class="pos-name">${esc(posName)}</div>` : ""}
        <div class="whose">${theirMove ? `<b class="who them">Their move</b> how likely they are to play each move` : `<b class="who opp">Opponent's move</b> what opponents play, and how ${esc(state.profile.username)} usually replies`} · move ${moveNo}${whiteToMove ? "" : "…"}</div>
        ${predict}
        ${table}
      </div>
    </div>`;
}

/** Re-render only the explorer, so full-screen mode survives clicks. */
function renderExplorer() {
  const card = $("#explorerCard");
  if (!card) return renderTab();
  const games = filteredGames().filter((g) => g.color === state.exColor);
  card.innerHTML = moveExplorer(games, state.exColor);
}

// ---------- moving pieces on the explorer board ----------
const exTargets = (chess) => (state.exSel ? chess.moves({ square: state.exSel, verbose: true }).map((m) => m.to) : []);

/** Plays from → to on the explorer board if legal (promotes to a queen). Returns true if played. */
function exTryMove(from, to) {
  const { chess } = playLine(state.exPath);
  const mv = chess.moves({ square: from, verbose: true }).find((m) => m.to === to && (!m.promotion || m.promotion === "q"));
  if (!mv) return false;
  state.exSel = null;
  state.exPath = [...state.exPath, mv.san];
  renderExplorer();
  return true;
}

function exClick(sq) {
  if (state.exSel && exTryMove(state.exSel, sq)) return;
  const { chess } = playLine(state.exPath);
  const p = chess.get(sq);
  state.exSel = p && p.color === chess.turn() && state.exSel !== sq ? sq : null;
  renderExplorer();
}

let exDrag = null; // { from, x, y, ghost, started, size }
document.addEventListener("pointerdown", (e) => {
  const sqEl = e.target.closest("#exBoard [data-sq]");
  if (!sqEl || e.button !== 0) return;
  const { chess } = playLine(state.exPath);
  const p = chess.get(sqEl.dataset.sq);
  if (!p || p.color !== chess.turn()) return;
  exDrag = { from: sqEl.dataset.sq, x: e.clientX, y: e.clientY, ghost: null, started: false, size: sqEl.getBoundingClientRect().width };
});
document.addEventListener("pointermove", (e) => {
  const d = exDrag;
  if (!d) return;
  if (!d.started) {
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return;
    d.started = true;
    state.exSel = d.from;
    renderExplorer(); // shows the target dots
    const pc = $(`#exBoard [data-sq="${d.from}"] .pc`);
    d.ghost = document.createElement("div");
    d.ghost.className = "drag-ghost";
    d.ghost.style.width = d.ghost.style.height = `${d.size}px`;
    d.ghost.innerHTML = pc ? pc.outerHTML : "";
    document.body.appendChild(d.ghost);
    if (pc) pc.classList.add("dragging");
  }
  e.preventDefault();
  d.ghost.style.transform = `translate(${e.clientX - d.size / 2}px, ${e.clientY - d.size / 2}px)`;
  $$("#exBoard .sq.drop-over").forEach((s) => s.classList.remove("drop-over"));
  const over = document.elementFromPoint(e.clientX, e.clientY)?.closest("#exBoard [data-sq]");
  if (over) over.classList.add("drop-over");
});
function endExDrag(e, cancelled) {
  const d = exDrag;
  exDrag = null;
  if (!d || !d.started) return;
  d.ghost.remove();
  window.__exSkipClick = true; // the click that follows a drag is not a second click
  setTimeout(() => (window.__exSkipClick = false), 0);
  const over = !cancelled && document.elementFromPoint(e.clientX, e.clientY)?.closest("#exBoard [data-sq]");
  if (over && exTryMove(d.from, over.dataset.sq)) return;
  state.exSel = d.from; // dropped somewhere illegal: snap back, keep it selected
  renderExplorer();
}
document.addEventListener("pointerup", (e) => endExDrag(e, false));
document.addEventListener("pointercancel", (e) => endExDrag(e, true));
