/* ChessReview — "Games today" tile in the profile box: count, W/D/L, rating change, and live updates. */
"use strict";

const LIVE_EVERY_MS = 10_000; // how often to refresh the page's data while it is open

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

/** Compact "today" block that sits next to the avatar: game count and W/D/L only. */
function todayTileHtml() {
  if (!state.months.size) return "";
  const since = todayStart();
  const today = allLoadedGames().filter((g) => g.end >= since);
  const t = wdl(today);
  // tooltip: games per time control
  const lines = CLASSES.map((c) => {
    const n = today.filter((g) => g.timeClass === c).length;
    return n ? `${CLASS_META[c].label}: ${n} game${n > 1 ? "s" : ""}` : null;
  }).filter(Boolean);
  const tip = (lines.length ? lines.join("\n") : "No games yet today") + `\n\nUpdates by itself every 10 seconds${state.todayChecked ? ` · last checked ${fmtTime(new Date(state.todayChecked))}` : ""}`;
  return `<div class="rating-today" data-tip="${esc(tip)}">
    <div class="today-label"><span class="live-dot" title="Live"></span>Games today</div>
    <div class="today-n">${today.length}</div>
    <div class="today-wdl">${today.length ? `<span class="win">${t.w}W</span> · ${t.d}D · <span class="loss">${t.l}L</span>` : "none yet"}</div>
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

/** True when redrawing the open tab would interrupt the person (typing, a menu open, a game in progress…). */
function busyForRefresh() {
  const el = document.activeElement;
  if (el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) return true;
  if ($(".dropdown.open") || $("#filterMenu.open")) return true;
  if (state.viewer || state.exFull || state.twinFull || document.body.classList.contains("touring")) return true;
  if (state.tab === "twin" || state.tab === "compare" || state.tab === "wrapped" || $(".wstory")) return true;
  if (window.getSelection && String(window.getSelection())) return true;
  return false;
}

/**
 * Every 10 seconds: fetch the profile, ratings and this month's games again, and redraw what changed.
 * force (the "Reload latest games" button): skip the server's cache, run even if a check is already
 * going, and resolve to how many new games turned up (or null if it failed).
 */
async function checkToday(force = false) {
  if (!state.user || !state.profile || $("#report").classList.contains("hidden")) return null;
  if (!force && (liveBusy || document.hidden)) return null;
  liveBusy = true;
  let found = null;
  const user = state.user;
  try {
    const now = new Date();
    const url = `https://api.chess.com/pub/player/${user}/games/${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, "0")}`;
    const beforeGames = JSON.stringify((state.months.get(url) || []).map((g) => g.url));
    const beforeStats = JSON.stringify(state.stats);
    const beforeProfile = JSON.stringify(state.profile);
    const [games, profile, stats] = await Promise.all([
      loadMonth(url, user, force),
      api(`player/${user}`, 4, force).catch(() => null),
      api(`player/${user}/stats`, 4, force).catch(() => null),
    ]);
    if (state.user !== user) return;
    state.months.set(url, games);
    if (!state.archives.includes(url)) state.archives.push(url);
    if (profile) state.profile = { ...profile, countryName: state.profile.countryName };
    if (stats) state.stats = stats;
    state.todayChecked = Date.now();
    const newGames = JSON.stringify(games.map((g) => g.url)) !== beforeGames;
    const had = new Set(JSON.parse(beforeGames));
    found = games.filter((g) => !had.has(g.url)).length;
    const newStats = JSON.stringify(state.stats) !== beforeStats;
    const newProfile = JSON.stringify(state.profile) !== beforeProfile;
    // nothing changed: only refresh the "last checked" time on the Games today box,
    // so the rest of the profile (and anything under the mouse) is left alone
    if (!newGames && !newStats && !newProfile) { renderTodayTile(); return found; }
    if (busyForRefresh()) { renderTodayTile(newGames); return found; }
    window.quietRender = true;
    renderProfile();
    if (newGames) {
      const fresh = $("#profile .rating-today");
      if (fresh) { fresh.classList.add("flash"); setTimeout(() => fresh.classList.remove("flash"), 1600); }
    }
    if (newGames || newStats) renderTab();
  } catch { /* try again next time */ }
  finally { liveBusy = false; window.quietRender = false; }
  return found;
}

/** "Reload latest games": check chess.com straight away, as often as you like. */
async function reloadLatest() {
  for (const d of document.querySelectorAll(".dropdown.open")) d.classList.toggle("open", false);
  toast("Checking chess.com for new games…");
  const n = await checkToday(true);
  startLive(); // next automatic check is a full 10 seconds from now
  toast(n == null ? "Couldn't reach chess.com, try again in a moment" : n ? `${n} new game${n > 1 ? "s" : ""} loaded` : "Up to date, no new games yet");
}

/** Small message at the bottom of the screen that fades away by itself. */
function toast(text) {
  let el = document.getElementById("toast");
  if (!el) { el = document.createElement("div"); el.id = "toast"; el.setAttribute("role", "status"); document.body.append(el); }
  el.textContent = text;
  el.classList.add("show");
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.toggle("show", false), 2600);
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
