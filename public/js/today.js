/* ChessReview — "Games today" tile in the profile box: count, W/D/L, rating change, and live updates. */
"use strict";

const LIVE_EVERY_MS = 60_000; // how often to look for new games while the page is open

function todayStart() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function allLoadedGames() {
  const all = [];
  for (const list of state.months.values()) all.push(...list);
  return all.sort((a, b) => a.end - b.end);
}

/**
 * Rating change today for each time control played rated today.
 * Start = their rating after the last game before midnight (if we have it), else after the first game today.
 */
function todayRatingChange(all, since) {
  const out = [];
  for (const c of CLASSES) {
    const rated = all.filter((g) => g.rated && g.timeClass === c);
    const today = rated.filter((g) => g.end >= since);
    if (!today.length) continue;
    const before = rated.filter((g) => g.end < since).pop();
    const start = before ? before.myRating : today[0].myRating;
    const end = today[today.length - 1].myRating;
    out.push({ c, n: today.length, start, end, delta: end - start, exact: !!before });
  }
  return out.sort((a, b) => b.n - a.n);
}

/** Modes the arrows flick through: all, then each time control they play (most played today first). */
function todayModes() {
  const since = todayStart();
  const all = allLoadedGames();
  const played = CLASSES.filter((c) => all.some((g) => g.timeClass === c));
  const todayN = (c) => all.filter((g) => g.timeClass === c && g.end >= since).length;
  return ["all", ...played.sort((x, y) => todayN(y) - todayN(x))];
}

function todayTileHtml() {
  if (!state.months.size) return "";
  const since = todayStart();
  const all = allLoadedGames();
  const modes = todayModes();
  const mode = modes.includes(state.todayMode) ? state.todayMode : "all";
  const todayAll = all.filter((g) => g.end >= since);
  const today = mode === "all" ? todayAll : todayAll.filter((g) => g.timeClass === mode);
  const t = wdl(today);
  const changes = todayRatingChange(all, since);
  const main = mode === "all" ? changes[0] : changes.find((c) => c.c === mode);

  // tooltip: games and rating change per time control
  const lines = CLASSES.map((c) => {
    const n = todayAll.filter((g) => g.timeClass === c).length;
    if (!n) return null;
    const ch = changes.find((x) => x.c === c);
    return `${CLASS_META[c].label}: ${n} game${n > 1 ? "s" : ""}${ch ? ` · ${ch.start} → ${ch.end} (${ch.delta >= 0 ? "+" : ""}${ch.delta})` : ""}`;
  }).filter(Boolean);
  const tip = (lines.length ? lines.join("\n") : "No games yet today") + `\n\nUpdates by itself every minute${state.todayChecked ? ` · last checked ${fmtTime(new Date(state.todayChecked))}` : ""}`;

  const pill = main
    ? `<span class="elo-pill ${main.delta > 0 ? "up" : main.delta < 0 ? "down" : "flat"}" title="">${main.delta > 0 ? "▲" : main.delta < 0 ? "▼" : "●"} ${main.delta > 0 ? "+" : ""}${main.delta}${mode === "all" && changes.length > 1 ? `<small>${esc(CLASS_META[main.c].label.toLowerCase())}</small>` : ""}</span>`
    : "";
  const arrows = modes.length > 1
    ? `<span class="mode-flick"><button data-today-mode="-1" aria-label="Previous game mode" title="Previous game mode">‹</button><span class="mode-name">${mode === "all" ? "All" : esc(CLASS_META[mode].label)}</span><button data-today-mode="1" aria-label="Next game mode" title="Next game mode">›</button></span>`
    : "";
  return `<div class="rating rating-today" data-tip="${esc(tip)}" ${mode !== "all" ? `style="--c:${CLASS_META[mode].color}"` : ""}>
    <div class="label"><span class="live-dot" title="Live"></span>Games today${arrows}</div>
    <div class="value today-value">${pill}<span class="today-n">${today.length}</span></div>
    <div class="sub">${today.length ? `<span class="win">${t.w}W</span> · ${t.d}D · <span class="loss">${t.l}L</span>` : "none yet"}</div>
  </div>`;
}

/** Re-draw just the tile (the rest of the report is left alone). */
function renderTodayTile(flash) {
  const el = $("#profile .rating-today");
  if (!el) return;
  el.outerHTML = todayTileHtml();
  if (flash) {
    const fresh = $("#profile .rating-today");
    if (fresh) { fresh.classList.add("flash"); setTimeout(() => fresh.classList.remove("flash"), 1600); }
  }
}

// ---------- live polling ----------
let liveTimer = null;
let liveBusy = false;

/** Fetch this month's games again and merge them in. */
async function checkToday() {
  if (liveBusy || !state.user || !state.profile || document.hidden || !$("#profile .rating-today")) return;
  liveBusy = true;
  const user = state.user;
  try {
    const now = new Date();
    const url = `https://api.chess.com/pub/player/${user}/games/${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, "0")}`;
    const before = (state.months.get(url) || []).length;
    const games = await loadMonth(url, user);
    if (state.user !== user) return;
    state.months.set(url, games);
    if (!state.archives.includes(url)) state.archives.push(url);
    state.todayChecked = Date.now();
    renderTodayTile(games.length > before);
  } catch { /* try again next time */ }
  finally { liveBusy = false; }
}

function startLive() {
  clearInterval(liveTimer);
  state.todayChecked = Date.now();
  liveTimer = setInterval(checkToday, LIVE_EVERY_MS);
}
// coming back to the tab: check straight away instead of waiting
document.addEventListener("visibilitychange", () => { if (!document.hidden) checkToday(); });

// ‹ › on the tile: flick through all / bullet / blitz / rapid / daily
document.addEventListener("click", (e) => {
  const b = e.target.closest("#profile [data-today-mode]");
  if (!b) return;
  const modes = todayModes();
  const i = Math.max(0, modes.indexOf(state.todayMode || "all"));
  state.todayMode = modes[(i + +b.dataset.todayMode + modes.length) % modes.length];
  renderTodayTile();
});
