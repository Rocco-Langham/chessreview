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

function todayTileHtml() {
  if (!state.months.size) return "";
  const since = todayStart();
  const all = allLoadedGames();
  const today = all.filter((g) => g.end >= since);
  const t = wdl(today);
  const changes = todayRatingChange(all, since);
  const main = changes[0];

  // tooltip: games and rating change per time control
  const lines = CLASSES.map((c) => {
    const n = today.filter((g) => g.timeClass === c).length;
    if (!n) return null;
    const ch = changes.find((x) => x.c === c);
    return `${CLASS_META[c].label}: ${n} game${n > 1 ? "s" : ""}${ch ? ` · ${ch.start} → ${ch.end} (${ch.delta >= 0 ? "+" : ""}${ch.delta})` : ""}`;
  }).filter(Boolean);
  const tip = (lines.length ? lines.join("\n") : "No games yet today") + `\n\nUpdates by itself every minute${state.todayChecked ? ` · last checked ${fmtTime(new Date(state.todayChecked))}` : ""}`;

  const pill = main
    ? `<span class="elo-pill ${main.delta > 0 ? "up" : main.delta < 0 ? "down" : "flat"}" title="">${main.delta > 0 ? "▲" : main.delta < 0 ? "▼" : "●"} ${main.delta > 0 ? "+" : ""}${main.delta}${changes.length > 1 ? `<small>${esc(CLASS_META[main.c].label.toLowerCase())}</small>` : ""}</span>`
    : "";
  return `<div class="rating rating-today" data-tip="${esc(tip)}">
    <div class="label"><span class="live-dot" title="Live"></span>Games today</div>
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
