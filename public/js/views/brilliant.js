/* ChessReview — Brilliant-move scan: Stockfish reviews the player's recent games in the background. */
"use strict";

// state.bscan = { user, key, token, running, queue, done, total, scanned: [{ url, end, opp, color, labels, moves }], error }
const BSCAN_STEP = 20;

/** Which games a scan covers: the current filters (period, time control, rated). */
const bscanKey = () => `${state.user}|${state.period}|${state.tclass}|${state.rated}`;

function bscanState() {
  const b = state.bscan;
  return b && b.key === bscanKey() ? b : null;
}

async function startBrilliantScan() {
  let b = bscanState();
  if (b && b.running) return;
  if (!b) b = state.bscan = { user: state.user, key: bscanKey(), scanned: [], done: 0, total: 0 };
  const seen = new Set(b.scanned.map((x) => x.url));
  const next = filteredGames().slice().reverse().filter((g) => !seen.has(g.url) && g.archive).slice(0, BSCAN_STEP);
  if (!next.length) return;
  const token = (b.token = {});
  Object.assign(b, { running: true, done: 0, total: next.length, error: null });
  renderBrilliantCard();
  const months = new Map(); // archive url -> raw games
  for (const g of next) {
    if (b.token !== token || state.bscan !== b) return;
    try {
      const live = () => b.token === token && state.bscan === b && b.key === bscanKey();
      let r = await getCachedReview(g.url);
      if (!r || !r.labels || !r.sans) {
        if (!months.has(g.archive)) months.set(g.archive, (await api(g.archive.split("/pub/")[1])).games || []);
        const raw = months.get(g.archive).find((x) => x.url === g.url);
        if (!raw) throw new Error("missing");
        const pos = pgnPositions(raw.pgn);
        r = await reviewGame(pos.fens, pos.moves, { stop: () => !live() });
        if (!r) { b.running = false; return; }
        putCachedReview(g.url, r);
      }
      if (!live()) { b.running = false; return; }
      b.scanned.push({ url: g.url, end: g.end, opp: g.oppName, oppRating: g.oppRating, outcome: g.outcome, color: g.color, labels: r.labels, moves: r.sans });
    } catch {
      /* skip a game we couldn't load */
    }
    b.done++;
    renderBrilliantCard();
  }
  b.running = false;
  renderBrilliantCard();
}

function stopBrilliantScan() {
  const b = bscanState();
  if (!b) return;
  b.token = null;
  b.running = false;
  renderBrilliantCard();
}

function brilliantCardHtml() {
  const b = bscanState();
  const name = esc(state.profile.username);
  const head = `<div class="row-head"><h3 style="margin:0"><span class="sf-badge" style="background:${LABELS.brilliant.color}">!!</span>Brilliant moves</h3>`;
  if (!b || (!b.scanned.length && !b.running)) {
    return `${head}</div>
      <p class="muted small" style="margin:8px 0 12px">Stockfish goes through ${name}'s most recent games (in the filters above) and finds their brilliant and great moves, and their blunders. Takes about 10 seconds a game. Games you've already looked at are instant.</p>
      <button class="btn btn-play" data-bscan>🔍 Scan the last ${BSCAN_STEP} games</button>`;
  }
  const mine = (x, k) => x.labels.filter((l, i) => l === k && (i % 2 === 0) === (x.color === "white")).length;
  const total = (k) => sum(b.scanned, (x) => mine(x, k));
  const n = b.scanned.length;
  const finds = [];
  for (const x of b.scanned) x.labels.forEach((l, i) => {
    if (l === "brilliant" && (i % 2 === 0) === (x.color === "white")) finds.push({ x, i });
  });
  const tile = (k, label) => `<div class="bs-tile"><span class="sf-badge" style="background:${LABELS[k].color}">${LABELS[k].sym}</span><b>${total(k)}</b><span class="muted small">${label}</span></div>`;
  const perGame = n ? (total("brilliant") / n) : 0;
  return `${head}
      <span class="muted small">${b.running ? `Reviewing game ${Math.min(b.done + 1, b.total)} of ${b.total}…` : `${n} game${n === 1 ? "" : "s"} reviewed`}</span></div>
    ${b.running ? `<div class="progress" style="margin:10px 0 4px;width:100%"><div style="width:${Math.round((b.done / Math.max(1, b.total)) * 100)}%"></div></div>` : ""}
    <div class="bs-tiles">${tile("brilliant", "brilliant")}${tile("great", "great")}${tile("mistake", "mistakes")}${tile("blunder", "blunders")}</div>
    ${n ? `<p class="muted small" style="margin:6px 0 10px">${finds.length ? `About one brilliant move every ${Math.max(1, Math.round(1 / perGame))} game${Math.round(1 / perGame) === 1 ? "" : "s"}.` : `No brilliant moves in these ${n} games — they're rare: a good move that gives away material.`}</p>` : ""}
    ${finds.length ? `<ul class="list moments">${finds.slice().reverse().map(({ x, i }) => `<li data-view-game="${esc(x.url)}" data-vstart="${i + 1}"><span class="sf-badge" style="background:${LABELS.brilliant.color}">!!</span><span class="mono">${Math.floor(i / 2) + 1}${i % 2 === 0 ? "." : "…"}${esc(x.moves[i])}</span><span class="muted small">vs ${esc(x.opp)} (${x.oppRating}) · ${fmtDate(new Date(x.end), false)}</span></li>`).join("")}</ul>` : ""}
    <div style="display:flex;gap:8px;margin-top:10px">
      ${b.running ? `<button class="btn btn-ghost" data-bscan-stop>Stop</button>` : `<button class="btn btn-ghost" data-bscan>Scan ${BSCAN_STEP} older games</button>`}
    </div>`;
}

function renderBrilliantCard() {
  const el = $("#brilliantCard");
  if (el) el.innerHTML = brilliantCardHtml();
  renderBrilliantTile();
}

/** Tile in the profile box: their brilliant moves in the games reviewed so far. */
function brilliantTileHtml() {
  const b = bscanState();
  const c = LABELS.brilliant.color;
  if (!b || !b.scanned.length) {
    return `<div class="rating rating-brilliant" style="--c:${c}" data-tip="Stockfish looks for brilliant moves in their recent games">
      <div class="label">Brilliant !!</div><div class="value">${b && b.running ? "…" : "—"}</div>
      <div class="sub">${b && b.running ? `scanning ${b.done}/${b.total}` : `<button class="link-btn" data-bscan>scan games</button>`}</div></div>`;
  }
  const n = sum(b.scanned, (x) => x.labels.filter((l, i) => l === "brilliant" && (i % 2 === 0) === (x.color === "white")).length);
  return `<div class="rating rating-brilliant" style="--c:${c}" data-tip="Brilliant moves found by Stockfish in their ${b.scanned.length} most recent reviewed games (current filters). See the Brilliant moves card on the Overview tab.">
    <div class="label">Brilliant !!</div><div class="value">${n}</div>
    <div class="sub">${b.running ? `scanning ${b.done}/${b.total}` : `in ${b.scanned.length} game${b.scanned.length === 1 ? "" : "s"}`}</div></div>`;
}

function renderBrilliantTile() {
  const el = $("#profile .rating-brilliant");
  if (el) el.outerHTML = brilliantTileHtml();
}

/** On load: count from games Stockfish already reviewed (saved in the browser), without running it. */
let bscanRestoring = null;
async function restoreBrilliantFromCache() {
  const key = bscanKey();
  if (bscanState() || bscanRestoring === key || !state.user) return;
  bscanRestoring = key;
  const recent = filteredGames().slice().reverse().slice(0, BSCAN_STEP);
  const reviews = await Promise.all(recent.map((g) => getCachedReview(g.url)));
  if (bscanKey() !== key || bscanState()) return;
  const scanned = [];
  recent.forEach((g, i) => {
    const r = reviews[i];
    if (r && r.labels && r.sans) scanned.push({ url: g.url, end: g.end, opp: g.oppName, oppRating: g.oppRating, outcome: g.outcome, color: g.color, labels: r.labels, moves: r.sans });
  });
  if (!scanned.length) return;
  state.bscan = { user: state.user, key, scanned, done: 0, total: 0 };
  renderBrilliantCard();
}

document.addEventListener("click", (e) => {
  if (e.target.closest("[data-bscan]")) startBrilliantScan();
  else if (e.target.closest("[data-bscan-stop]")) stopBrilliantScan();
});
