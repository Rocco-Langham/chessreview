/* ChessReview — Game viewer: replay any game on the board, with clocks and a quick mistake check. */
"use strict";

// state.viewer = { game, white, black, moves, fens, clocks, spent, ply, evals, best, analysing, progress, token }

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

async function openGame(url) {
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
    evals: null,
    best: null,
  });
}

function closeViewer() {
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

// ---------- quick mistake check ----------
const CLASSES_OF_MISTAKE = [
  { min: 300, sym: "??", label: "Blunder", cls: "blunder" },
  { min: 150, sym: "?", label: "Mistake", cls: "mistake" },
  { min: 80, sym: "?!", label: "Inaccuracy", cls: "inacc" },
];
const capEval = (s) => Math.max(-1000, Math.min(1000, s));

function runCheck() {
  const v = state.viewer;
  if (!v || v.analysing || !v.fens) return;
  v.analysing = true;
  v.evals = new Array(v.fens.length).fill(null);
  v.best = new Array(v.fens.length).fill(null);
  v.progress = 0;
  const token = v.token;
  let i = 0;
  const step = () => {
    if (state.viewer?.token !== token) return;
    const t0 = performance.now();
    while (i < v.fens.length && performance.now() - t0 < 40) {
      const r = window.ChessUI.analysePosition(v.fens[i], 2);
      v.evals[i] = r.score;
      v.best[i] = r.best;
      i++;
    }
    v.progress = i / v.fens.length;
    if (i < v.fens.length) { renderViewer(); setTimeout(step, 0); return; }
    v.analysing = false;
    renderViewer();
  };
  renderViewer();
  setTimeout(step, 30);
}

/** Classify move i (from fens[i] to fens[i+1]) using the evals. */
function judgeMove(v, i) {
  if (!v.evals || v.evals[i] == null || v.evals[i + 1] == null) return null;
  const white = i % 2 === 0 ? v.fens[0].split(" ")[1] === "w" : v.fens[0].split(" ")[1] !== "w";
  const before = capEval(v.evals[i]), after = capEval(v.evals[i + 1]);
  const drop = white ? before - after : after - before;
  const mover = white ? before : -before;
  if (mover > 700 && (white ? after : -after) > 400) return null; // still clearly winning
  if (mover < -700) return null; // already lost
  const best = v.best[i];
  if (best && best === v.moves[i].san) return null;
  const c = CLASSES_OF_MISTAKE.find((k) => drop >= k.min);
  return c ? { ...c, drop, best } : null;
}

function evalGraph(v) {
  const W = 600, H = 90;
  const n = v.evals.length;
  const y = (s) => {
    if (s == null) return H / 2;
    const t = Math.tanh(capEval(s) / 400);
    return H / 2 - t * (H / 2 - 4);
  };
  const x = (i) => (n > 1 ? (i / (n - 1)) * W : 0);
  const pts = v.evals.map((s, i) => `${x(i).toFixed(1)},${y(s).toFixed(1)}`);
  const area = `M0,${H} L${pts.join(" L")} L${W},${H} Z`;
  const marks = v.moves.map((m, i) => {
    const j = judgeMove(v, i);
    return j && j.cls !== "inacc" ? `<circle cx="${x(i + 1)}" cy="${y(v.evals[i + 1])}" r="3.5" class="g-${j.cls}"/>` : "";
  }).join("");
  return `<svg class="eval-graph" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" data-graph>
    <rect width="${W}" height="${H}" fill="#2a2824"/>
    <path d="${area}" fill="#ebecd0" opacity=".9"/>
    <line x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}" stroke="#777" stroke-dasharray="3 3"/>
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
  if (v.best && v.ply < v.moves.length) {
    const j = judgeMove(v, v.ply);
    if (j && j.best) {
      try { const mv = new window.Chess(v.fens[v.ply]).move(j.best); arrows.push({ from: mv.from, to: mv.to, color: "#5b9bd5", width: 0.16, label: "best" }); } catch { /* ignore */ }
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
  let counts = { white: {}, black: {} };
  v.moves.forEach((m, i) => {
    const side = (i % 2 === 0) === whiteFirst ? "white" : "black";
    const j = judgeMove(v, i);
    if (j) counts[side][j.cls] = (counts[side][j.cls] || 0) + 1;
    if (i % 2 === 0) list += `<span class="mvno">${Math.floor(i / 2) + 1}.</span>`;
    const t = v.spent[i] != null ? `<span class="vt">${v.spent[i] >= 60 ? Math.round(v.spent[i] / 60) + "m" : v.spent[i].toFixed(v.spent[i] < 10 ? 1 : 0) + "s"}</span>` : "";
    list += `<button class="vmv ${i === v.ply - 1 ? "on" : ""} ${j ? j.cls : ""}" data-vply="${i + 1}" ${j ? `data-tip="${j.label}${j.best ? ` — better was ${esc(j.best)}` : ""}"` : ""}>${esc(m.san)}${j ? `<sup>${j.sym}</sup>` : ""}${t}</button>`;
  });
  const summary = (side) => {
    const c = counts[side];
    return `<div class="vsum"><span class="dot ${side}"></span><b>${esc(v[side].username)}</b>
      <span class="j blunder">${plural(c.blunder || 0, "blunder")}</span><span class="j mistake">${plural(c.mistake || 0, "mistake")}</span><span class="j inacc">${plural(c.inacc || 0, "inaccuracy", "inaccuracies")}</span></div>`;
  };
  const moments = v.evals && !v.analysing
    ? v.moves.map((m, i) => ({ i, j: judgeMove(v, i) })).filter((x) => x.j && x.j.cls !== "inacc").sort((a, b) => b.j.drop - a.j.drop).slice(0, 5)
    : [];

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
          <button class="viewer-close" data-vclose title="Close (Esc)">✕</button>
        </div>
      </div>
      <div class="viewer-body">
        <div class="viewer-board">
          ${bar(top)}
          ${window.ChessUI.renderBoard({ fen: v.fens[v.ply], orientation: orient, lastMove: last, check, arrows, id: "vBoard" })}
          ${bar(bottom)}
          <div class="board-controls">
            <button data-vply="0" title="Start">⏮</button><button data-vply="${v.ply - 1}" title="Back (←)">◀</button>
            <button data-vply="${v.ply + 1}" title="Forward (→)">▶</button><button data-vply="${v.moves.length}" title="End">⏭</button>
          </div>
        </div>
        <div class="viewer-side">
          ${v.evals && !v.analysing ? `
            <div class="label-eyebrow">Quick check</div>
            ${evalGraph(v)}
            ${summary("white")}${summary("black")}
            ${moments.length ? `<div class="label-eyebrow" style="margin-top:12px">Key moments</div><ul class="list moments">${moments.map(({ i, j }) => `<li data-vply="${i}"><span class="j ${j.cls}">${j.sym}</span> <span class="mono">${Math.floor(i / 2) + 1}${i % 2 === 0 ? "." : "…"}${esc(v.moves[i].san)}</span> <span class="muted small">${j.label.toLowerCase()}${j.best ? ` · better was <b class="mono">${esc(j.best)}</b>` : ""}</span></li>`).join("")}</ul>` : `<p class="muted small">No big mistakes found.</p>`}
            <p class="muted small" style="margin:10px 0 0">Built-in engine at low depth — a rough guide, not Stockfish.</p>`
          : v.analysing
            ? `<div class="label-eyebrow">Checking for mistakes…</div><div class="progress" style="margin:10px 0 16px;width:100%"><div style="width:${Math.round(v.progress * 100)}%"></div></div>`
            : `<button class="btn btn-play" data-vcheck>🔍 Check for mistakes</button><p class="muted small">Runs a quick engine pass over every move, then marks blunders (??), mistakes (?) and inaccuracies (?!) and shows the better move.</p>`}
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
  if (open && !e.target.closest("a") && !$("#viewer")) { e.preventDefault(); openGame(open.dataset.viewGame); return; }
  if (!$("#viewer")) return;
  if (e.target.closest("[data-vclose]") || e.target.id === "viewer") { closeViewer(); return; }
  if (e.target.closest("#viewer [data-go]")) { closeViewer(); return; } // let the router handle it
  const p = e.target.closest("#viewer [data-vply]");
  if (p) { viewerGoto(+p.dataset.vply); return; }
  if (e.target.closest("[data-vcheck]")) { runCheck(); return; }
  const cp = e.target.closest("#viewer [data-vcopy]");
  if (cp && state.viewer) copyText(cp, cp.dataset.vcopy === "pgn" ? state.viewer.pgn : location.origin + location.pathname + location.search);
});
document.addEventListener("keydown", (e) => {
  if (!state.viewer || !state.viewer.moves) { if (state.viewer && e.key === "Escape") closeViewer(); return; }
  const v = state.viewer;
  if (e.key === "Escape") closeViewer();
  else if (e.key === "ArrowLeft") viewerGoto(v.ply - 1);
  else if (e.key === "ArrowRight") viewerGoto(v.ply + 1);
  else if (e.key === "Home") viewerGoto(0);
  else if (e.key === "End") viewerGoto(v.moves.length);
  else return;
  e.preventDefault();
  e.stopImmediatePropagation();
});
