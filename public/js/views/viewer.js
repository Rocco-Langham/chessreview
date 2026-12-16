/* ChessReview — Game viewer: replay any game on the board, with clocks and a Stockfish review. */
"use strict";

// state.viewer = { game, white, black, moves, fens, clocks, spent, ply, review, analysing, progress, token }

function findGame(url) {
  for (const list of state.months.values()) for (const g of list) if (g.url === url) return g;
  if (state.h2h && state.h2h.games) for (const g of state.h2h.games) if (g.url === url) return g;
  return null;
}

/** "0:02:58.7" -> 178.7 seconds */
function clockSeconds(s) {
  const p = s.split(":").map(Number);
  return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1];
}
function fmtClock(sec) {
  if (sec == null) return "";
  if (sec >= 3600 * 24) return `${Math.floor(sec / 86400)}d`;
  const m = Math.floor(sec / 60), s = sec - m * 60;
  if (sec < 20) return `${m}:${s.toFixed(1).padStart(4, "0")}`;
  return `${m}:${String(Math.floor(s)).padStart(2, "0")}`;
}

async function openGame(url, startPly) {
  const game = findGame(url);
  if (!game || !game.archive) { window.open(url, "_blank", "noopener"); return; }
  const token = {};
  state.viewer = { game, loading: true, token };
  renderViewer();
  try {
    const data = await api(game.archive.split("/pub/")[1]);
    const raw = (data.games || []).find((g) => g.url === url);
    if (state.viewer?.token !== token) return;
    if (!raw) throw new Error("Couldn't find this game on chess.com.");
    setupViewer(raw.pgn, raw.white, raw.black, raw.time_control);
    if (startPly != null) state.viewer.ply = Math.min(startPly, state.viewer.moves.length);
  } catch (err) {
    if (state.viewer?.token !== token) return;
    state.viewer.loading = false;
    state.viewer.error = err.message || "Couldn't load this game.";
  }
  renderViewer();
  syncUrl();
}

/** Open a game that isn't on chess.com (e.g. one played against the twin). */
function openLocalGame(game, pgn, white, black, clocks) {
  state.viewer = { game: { ...game, local: true }, loading: true, token: {} };
  setupViewer(pgn, white, black, game.timeControl, clocks);
  renderViewer();
}

/** Parse the PGN into moves, positions and clocks. clocks (seconds per ply) can be given directly. */
function setupViewer(pgn, white, black, timeControl, givenClocks) {
  const v = state.viewer;
  const chess = new window.Chess();
  chess.loadPgn(pgn);
  const moves = chess.history({ verbose: true });
  const clkByFen = {};
  for (const c of chess.getComments()) {
    const m = c.comment && c.comment.match(/%clk\s+([\d:.]+)/);
    if (m) clkByFen[c.fen] = clockSeconds(m[1]);
  }
  const tc = String(timeControl || "");
  const inc = Number(tc.split("+")[1] || 0);
  const clocks = givenClocks || moves.map((m) => clkByFen[m.after] ?? null);
  const base = Number(tc.split(/[+/]/)[0]) || null;
  const spent = clocks.map((c, i) => {
    if (c == null) return null;
    const prev = i >= 2 ? clocks[i - 2] : base;
    return prev == null ? null : Math.max(0, prev - c + inc);
  });
  Object.assign(v, {
    loading: false,
    pgn,
    white,
    black,
    moves,
    fens: [moves[0] ? moves[0].before : chess.fen(), ...moves.map((m) => m.after)],
    clocks,
    spent,
    ply: moves.length,
    review: null,
    analysing: false,
  });
  setTimeout(startReview, 0);
}

function closeViewer() {
  if (state.viewer && state.viewer.full && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  state.viewer = null;
  const el = $("#viewer");
  if (el) el.remove();
  if (!state.twinFull && !state.exFull) document.body.classList.remove("no-scroll");
  syncUrl();
}

async function copyText(btn, text, done = "Copied ✓") {
  const label = btn.textContent;
  try { await navigator.clipboard.writeText(text); btn.textContent = done; }
  catch { btn.textContent = "Couldn't copy"; }
  setTimeout(() => { btn.textContent = label; }, 1500);
}

function viewerGoto(ply) {
  const v = state.viewer;
  if (!v || !v.moves) return;
  v.ply = Math.max(0, Math.min(v.moves.length, ply));
  renderViewer();
  const on = $("#viewer .vmv.on");
  if (on) on.scrollIntoView({ block: "nearest" });
}

/** Full screen = the viewer fills the window; also asks the browser for real full screen where allowed. */
function setViewerFull(on) {
  const v = state.viewer;
  if (!v) return;
  v.full = on;
  if (on && document.fullscreenEnabled && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
  if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  renderViewer();
}
document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && state.viewer && state.viewer.full) setViewerFull(false); });

// ---------- Stockfish review ----------
const BAD_LABELS = new Set(["inaccuracy", "mistake", "miss", "blunder"]);
const capEval = (s) => Math.max(-1000, Math.min(1000, s));

async function startReview() {
  const v = state.viewer;
  if (!v || !v.fens || v.analysing || v.review) return;
  const token = v.token;
  const url = v.game.local ? null : v.game.url;
  v.analysing = true;
  v.progress = 0;
  v.reviewError = null;
  const cached = await getCachedReview(url);
  if (state.viewer?.token !== token) return;
  if (cached && cached.labels && cached.labels.length === v.moves.length) {
    v.review = cached;
    v.analysing = false;
    renderViewer();
    return;
  }
  renderViewer();
  try {
    const r = await reviewGame(v.fens, v.moves, {
      stop: () => state.viewer?.token !== token,
      onProgress: (done, total) => {
        v.progress = done / total;
        const bar = $("#viewer .sf-progress > div");
        if (bar) bar.style.width = `${Math.round(v.progress * 100)}%`;
      },
    });
    if (!r || state.viewer?.token !== token) return;
    v.review = r;
    putCachedReview(url, r);
  } catch {
    if (state.viewer?.token !== token) return;
    v.reviewError = "Stockfish couldn't start in this browser.";
  }
  v.analysing = false;
  renderViewer();
}

/** The label for move i, with the engine's move when this one wasn't it. */
function moveLabel(v, i) {
  if (!v.review || !v.review.labels[i]) return null;
  const key = v.review.labels[i];
  const best = v.review.best[i];
  return { key, ...LABELS[key], best: best && best !== v.moves[i].san ? best : null };
}

/** Estimated accuracy (0–100) from how much winning chance each move gave away. */
function sideAccuracy(v, side) {
  const r = v.review;
  if (!r) return null;
  const acc = [];
  v.moves.forEach((m, i) => {
    if ((m.color === "w") !== (side === "white")) return;
    const a = winPct(m.color === "w" ? r.evals[i] : -r.evals[i]), b = winPct(m.color === "w" ? r.evals[i + 1] : -r.evals[i + 1]);
    acc.push(Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * Math.max(0, a - b)) - 3.1669)));
  });
  return acc.length ? avg(acc, (x) => x) : null;
}

function evalGraph(v) {
  const W = 600, H = 90;
  const evals = v.review.evals;
  const n = evals.length;
  const y = (s) => {
    if (s == null) return H / 2;
    const t = Math.tanh(capEval(s) / 400);
    return H / 2 - t * (H / 2 - 4);
  };
  const x = (i) => (n > 1 ? (i / (n - 1)) * W : 0);
  const pts = evals.map((s, i) => `${x(i).toFixed(1)},${y(s).toFixed(1)}`);
  const area = `M0,${H} L${pts.join(" L")} L${W},${H} Z`;
  const marks = v.moves.map((m, i) => {
    const k = v.review.labels[i];
    return ["brilliant", "great", "mistake", "miss", "blunder"].includes(k) ? `<circle cx="${x(i + 1)}" cy="${y(evals[i + 1])}" r="4" fill="${LABELS[k].color}" stroke="#fff" stroke-width="1"/>` : "";
  }).join("");
  return `<svg class="eval-graph" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" data-graph>
    <rect width="${W}" height="${H}" fill="#2a1b12"/>
    <path d="${area}" fill="#ecd8b4" opacity=".9"/>
    <line x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}" stroke="#a6744d" stroke-dasharray="3 3"/>
    <line x1="${x(v.ply)}" x2="${x(v.ply)}" y1="0" y2="${H}" stroke="var(--accent)" stroke-width="2"/>
    ${marks}
  </svg>`;
}

const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;

// ---------- rendering ----------
function renderViewer() {
  const v = state.viewer;
  if (!v) return;
  let el = $("#viewer");
  if (!el) {
    el = document.createElement("div");
    el.id = "viewer";
    el.className = "viewer-overlay";
    document.body.appendChild(el);
    document.body.classList.add("no-scroll");
  }
  el.classList.toggle("fs", !!v.full);
  const g = v.game;
  if (v.loading || v.error) {
    el.innerHTML = `<div class="viewer"><button class="viewer-close" data-vclose>✕</button><div class="empty">${v.error ? esc(v.error) : "Loading game…"}</div></div>`;
    return;
  }
  const orient = g.color === "white" ? "w" : "b";
  const last = v.ply > 0 ? v.moves[v.ply - 1] : null;
  const chess = new window.Chess(v.fens[v.ply]);
  const check = chess.inCheck() ? window.ChessUI.kingSquare(chess, chess.turn()) : null;
  const arrows = [];
  if (v.review && v.ply < v.moves.length) {
    const j = moveLabel(v, v.ply);
    if (j && j.best && BAD_LABELS.has(j.key)) {
      try { const mv = new window.Chess(v.fens[v.ply]).move(j.best); arrows.push({ from: mv.from, to: mv.to, color: "#2c9a58", width: 0.16, label: "best" }); } catch { /* ignore */ }
    }
  }
  // clocks shown = last clock reading for each side at this ply
  const clockAt = (side) => {
    for (let i = v.ply - 1; i >= 0; i--) if ((i % 2 === 0) === (side === (v.fens[0].split(" ")[1] === "w" ? "white" : "black"))) return v.clocks[i];
    return null;
  };
  const bar = (side) => {
    const p = v[side];
    const isMe = g.color === side;
    return `<div class="vbar"><span class="dot ${side}"></span><b>${isMe || g.local ? esc(p.username) : userLink(p.username)}</b> <span class="muted small">${p.rating}</span>
      ${isMe ? `<span class="tag online">${g.local ? "you" : "reviewed"}</span>` : ""}<span class="vclock">${fmtClock(clockAt(side))}</span></div>`;
  };
  const top = orient === "w" ? "black" : "white";
  const bottom = orient === "w" ? "white" : "black";

  // move list with judgements
  const whiteFirst = v.fens[0].split(" ")[1] === "w";
  let list = "";
  const counts = { white: {}, black: {} };
  v.moves.forEach((m, i) => {
    const side = (i % 2 === 0) === whiteFirst ? "white" : "black";
    const j = moveLabel(v, i);
    if (j) counts[side][j.key] = (counts[side][j.key] || 0) + 1;
    const mark = j && (j.key === "brilliant" || j.key === "great" || BAD_LABELS.has(j.key));
    if (i % 2 === 0) list += `<span class="mvno">${Math.floor(i / 2) + 1}.</span>`;
    const t = v.spent[i] != null ? `<span class="vt">${v.spent[i] >= 60 ? Math.round(v.spent[i] / 60) + "m" : v.spent[i].toFixed(v.spent[i] < 10 ? 1 : 0) + "s"}</span>` : "";
    list += `<button class="vmv ${i === v.ply - 1 ? "on" : ""}" data-vply="${i + 1}" ${j ? `data-tip="${j.name}${j.best ? ` — best was ${esc(j.best)}` : ""}"` : ""}>${esc(m.san)}${mark ? `<sup style="color:${j.color}">${j.sym}</sup>` : ""}${t}</button>`;
  });
  // chess.com's own accuracy when the game has one; otherwise our estimate
  const ccAcc = !g.local && g.myAcc != null && g.oppAcc != null;
  const accW = ccAcc ? (g.color === "white" ? g.myAcc : g.oppAcc) : sideAccuracy(v, "white");
  const accB = ccAcc ? (g.color === "black" ? g.myAcc : g.oppAcc) : sideAccuracy(v, "black");
  const summary = v.review ? `<table class="sf-sum">
      <thead><tr><th></th><th class="num"><span class="dot white"></span> ${esc(v.white.username)}</th><th class="num"><span class="dot black"></span> ${esc(v.black.username)}</th></tr></thead>
      <tbody><tr class="acc"><td>Accuracy <span class="muted small">${ccAcc ? "(chess.com)" : "(estimate)"}</span></td><td class="num">${accW != null ? fmt1(accW) : "—"}</td><td class="num">${accB != null ? fmt1(accB) : "—"}</td></tr>
      ${LABEL_ORDER.map((k) => `<tr><td><span class="sf-badge" style="background:${LABELS[k].color}">${LABELS[k].sym}</span>${LABELS[k].name}</td><td class="num">${counts.white[k] || 0}</td><td class="num">${counts.black[k] || 0}</td></tr>`).join("")}</tbody></table>` : "";
  const moments = v.review
    ? v.moves.map((m, i) => ({ i, j: moveLabel(v, i) })).filter((x) => x.j && ["brilliant", "great", "mistake", "miss", "blunder"].includes(x.j.key)).slice(0, 12)
    : [];
  // badge on the square the last move landed on
  let badge = "";
  const lj = v.ply > 0 ? moveLabel(v, v.ply - 1) : null;
  if (lj && last) {
    const f = "abcdefgh".indexOf(last.to[0]), r = +last.to[1];
    const col = orient === "w" ? f : 7 - f, row = orient === "w" ? 8 - r : r - 1;
    badge = `<span class="sq-badge" style="left:${(col + 1) * 12.5}%;top:${row * 12.5}%;background:${lj.color}" title="${lj.name}">${lj.sym}</span>`;
  }

  const resultTxt = g.outcome === "ongoing" ? "Unfinished" : g.outcome === "win" ? `${esc(v[g.color].username)} won` : g.outcome === "loss" ? `${esc(v[g.color === "white" ? "black" : "white"].username)} won` : "Draw";

  el.innerHTML = `
    <div class="viewer">
      <div class="viewer-head">
        <div>
          <div class="label-eyebrow">${esc(CLASS_META[g.timeClass]?.label || g.timeClass)}${g.timeControl ? ` · ${prettyTimeControl(g.timeControl)}` : ""} · ${fmtDate(new Date(g.end))}</div>
          <h3 style="margin:2px 0 0">${esc(v.white.username)} vs ${esc(v.black.username)} <span class="result ${g.outcome}">· ${resultTxt}</span> ${g.how ? `<span class="muted small">by ${esc(g.how.toLowerCase())}</span>` : ""}</h3>
          ${g.opening ? `<div class="muted small">${esc(g.opening)}</div>` : ""}
        </div>
        <div class="viewer-actions">
          <div class="dropdown">
            <button class="btn btn-ghost dd-btn">Share ▾</button>
            <div class="dd-menu right">
              <button data-vcopy="pgn">Copy PGN</button>
              ${g.local ? "" : `<button data-vcopy="link">Copy link to this game</button>
              <a href="${esc(g.url)}" target="_blank" rel="noopener">Open on chess.com ↗</a>`}
            </div>
          </div>
          <button class="btn btn-ghost" data-vfull title="${v.full ? "Exit full screen (Esc)" : "Full screen (F)"}">${v.full ? "✕ Exit full screen" : "⛶ Full screen"}</button>
          <button class="viewer-close" data-vclose title="Close (Esc)">✕</button>
        </div>
      </div>
      <div class="viewer-body">
        <div class="viewer-board">
          ${bar(top)}
          <div class="vboard-wrap">${window.ChessUI.renderBoard({ fen: v.fens[v.ply], orientation: orient, lastMove: last, check, arrows, id: "vBoard" })}${badge}</div>
          ${bar(bottom)}
          <div class="board-controls">
            <button data-vply="0" title="Start">⏮</button><button data-vply="${v.ply - 1}" title="Back (←)">◀</button>
            <button data-vply="${v.ply + 1}" title="Forward (→)">▶</button><button data-vply="${v.moves.length}" title="End">⏭</button>
          </div>
        </div>
        <div class="viewer-side">
          ${v.review ? `
            <div class="label-eyebrow">Stockfish review${lj ? ` · <span style="color:${lj.color};text-transform:none;letter-spacing:0">${esc(v.moves[v.ply - 1].san)} is ${lj.key === "excellent" || lj.key === "inaccuracy" ? "an" : "a"} ${lj.name.toLowerCase()} move${lj.best && lj.key !== "brilliant" && lj.key !== "great" ? ` · best was ${esc(lj.best)}` : ""}</span>` : ""}</div>
            ${evalGraph(v)}
            ${summary}
            ${moments.length ? `<div class="label-eyebrow" style="margin-top:12px">Key moments</div><ul class="list moments">${moments.map(({ i, j }) => `<li data-vply="${i + 1}"><span class="sf-badge" style="background:${j.color}">${j.sym}</span> <span class="mono">${Math.floor(i / 2) + 1}${i % 2 === 0 ? "." : "…"}${esc(v.moves[i].san)}</span> <span class="muted small">${j.name.toLowerCase()}${j.best && BAD_LABELS.has(j.key) ? ` · best was <b class="mono">${esc(j.best)}</b>` : ""}</span></li>`).join("")}</ul>` : ""}
            <p class="muted small" style="margin:10px 0 0">Our own Stockfish labels. Close to chess.com's Game Review, but not identical.</p>`
          : v.analysing
            ? `<div class="label-eyebrow">Stockfish is reviewing the game…</div><div class="progress sf-progress" style="margin:10px 0 6px;width:100%"><div style="width:${Math.round((v.progress || 0) * 100)}%"></div></div><p class="muted small" style="margin:0 0 12px">Finds brilliant and great moves, best moves, and mistakes. You can keep stepping through the game.</p>`
            : `<p class="muted small">${esc(v.reviewError || "")}</p>`}
          <div class="label-eyebrow" style="margin-top:14px">Moves <span class="muted" style="text-transform:none;letter-spacing:0">· small numbers are time spent</span></div>
          <div class="vmoves mono">${list}</div>
        </div>
      </div>
    </div>`;
  // clicking the eval graph jumps to that move
  const graph = el.querySelector("[data-graph]");
  if (graph) graph.onclick = (e) => {
    const r = graph.getBoundingClientRect();
    viewerGoto(Math.round(((e.clientX - r.left) / r.width) * (v.fens.length - 1)));
  };
}

// ---------- events ----------
document.addEventListener("click", (e) => {
  const open = e.target.closest("[data-view-game]");
  if (open && !e.target.closest("a") && !$("#viewer")) { e.preventDefault(); openGame(open.dataset.viewGame, open.dataset.vstart != null ? +open.dataset.vstart : undefined); return; }
  if (!$("#viewer")) return;
  if (e.target.closest("#viewer [data-vfull]")) { setViewerFull(!(state.viewer && state.viewer.full)); return; }
  if (e.target.closest("[data-vclose]") || (e.target.id === "viewer" && !(state.viewer && state.viewer.full))) { closeViewer(); return; }
  if (e.target.closest("#viewer [data-go]")) { closeViewer(); return; } // let the router handle it
  const p = e.target.closest("#viewer [data-vply]");
  if (p) { viewerGoto(+p.dataset.vply); return; }
  const cp = e.target.closest("#viewer [data-vcopy]");
  if (cp && state.viewer) copyText(cp, cp.dataset.vcopy === "pgn" ? state.viewer.pgn : location.origin + location.pathname + location.search);
});
document.addEventListener("keydown", (e) => {
  if (!state.viewer || !state.viewer.moves) { if (state.viewer && e.key === "Escape") closeViewer(); return; }
  const v = state.viewer;
  if (/input|select|textarea/i.test(e.target.tagName)) return;
  if (e.key === "Escape") { if (v.full) setViewerFull(false); else closeViewer(); }
  else if (e.key === "f" || e.key === "F") { if (e.metaKey || e.ctrlKey || e.altKey) return; setViewerFull(!v.full); }
  else if (e.key === "ArrowLeft") viewerGoto(v.ply - 1);
  else if (e.key === "ArrowRight") viewerGoto(v.ply + 1);
  else if (e.key === "Home") viewerGoto(0);
  else if (e.key === "End") viewerGoto(v.moves.length);
  else return;
  e.preventDefault();
  e.stopImmediatePropagation();
});
