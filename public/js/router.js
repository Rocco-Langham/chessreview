/* ChessReview — Screens, routing, recent players, landing page and loading games. */
"use strict";

// =====================================================================
// Views / routing
// =====================================================================
function show(id) {
  for (const s of ["landing", "loading", "error", "report"]) $("#" + s).classList.toggle("hidden", s !== id);
  if (id !== "report" && $("#topStats")) $("#topStats").hidden = true;
  if (id !== "report" && $("#bgLoad")) $("#bgLoad").hidden = true;
  window.scrollTo({ top: 0 });
}
function setLoading(text, progress) {
  $("#loadingText").textContent = text;
  $("#progressBar").style.width = `${Math.round((progress || 0) * 100)}%`;
}
function showError(title, text) {
  $("#errorTitle").textContent = title;
  $("#errorText").textContent = text;
  show("error");
}
function userFromLocation() {
  const m = location.pathname.match(/^\/u\/([^/]+)/);
  if (m) return decodeURIComponent(m[1]);
  return new URLSearchParams(location.search).get("u");
}
// ---------------- shareable links ----------------
// /u/hikaru?tab=openings&period=12&tc=blitz&rated=all&vs=someone&game=<chess.com game url>
const TABS = ["overview", "openings", "improve", "plan", "style", "games", "wrapped", "compare", "twin"];
const DEFAULTS = { tab: "overview", period: "3", tclass: "all", rated: "rated" };
function applyUrlParams() {
  const q = new URLSearchParams(location.search);
  const tab = q.get("tab"), period = q.get("period"), tc = q.get("tc"), rated = q.get("rated");
  if (TABS.includes(tab)) state.tab = tab;
  if (["1", "3", "6", "12", "all"].includes(period)) state.period = period;
  if (tc === "all" || CLASSES.includes(tc)) state.tclass = tc;
  if (rated === "all" || rated === "rated") state.rated = rated;
  const game = q.get("game");
  return {
    vs: (q.get("vs") || "").toLowerCase().replace(/[^a-z0-9_-]/g, "") || null,
    game: game && /^https:\/\/www\.chess\.com\/game\//.test(game) ? game : null,
  };
}
/** Keep the address bar in step with what's on screen, so it can be copied and shared. */
function syncUrl() {
  if (!state.user || !/^\/u\//.test(location.pathname)) return;
  const q = new URLSearchParams();
  if (state.tab !== DEFAULTS.tab) q.set("tab", state.tab);
  if (state.period !== DEFAULTS.period) q.set("period", state.period);
  if (state.tclass !== DEFAULTS.tclass) q.set("tc", state.tclass);
  if (state.rated !== DEFAULTS.rated) q.set("rated", state.rated);
  if (state.tab === "compare" && state.h2h && state.h2h.profile && !state.h2h.error) q.set("vs", state.h2h.user);
  if (state.viewer && state.viewer.game && state.viewer.game.url && !state.viewer.game.local) q.set("game", state.viewer.game.url);
  const url = `/u/${encodeURIComponent(state.user)}${q.toString() ? "?" + q : ""}`;
  if (url !== location.pathname + location.search) history.replaceState({}, "", url);
}

function go(username) {
  username = (username || "").trim().replace(/^@/, "");
  const urlMatch = username.match(/chess\.com\/(?:member|stats\/[a-z]+\/[a-z]+)\/([A-Za-z0-9_-]+)/i);
  if (urlMatch) username = urlMatch[1];
  if (!/^[A-Za-z0-9_-]{2,30}$/.test(username)) { alert("That doesn't look like a chess.com username."); return; }
  history.pushState({}, "", `/u/${encodeURIComponent(username.toLowerCase())}`);
  route();
}
function route() {
  if (state.twinFull) setTwinFull(false);
  const u = userFromLocation();
  if (u) loadUser(u.toLowerCase());
  else { document.title = "ChessReview — chess.com account reviews"; renderRecent(); renderLanding(); renderMe(); show("landing"); }
}

// ---------------- landing page ----------------
const FEATURED = ["hikaru", "magnuscarlsen", "gothamchess", "danielnaroditsky"];
let landingDone = false;
function renderLanding() {
  // decorative board: a Ruy Lopez with "next move" arrows
  const { chess, moves } = window.ChessUI.playLine(["e4", "e5", "Nf3", "Nc6", "Bb5", "a6"]);
  $("#heroBoard").innerHTML = window.ChessUI.renderBoard({
    fen: chess.fen(),
    lastMove: moves[moves.length - 1],
    arrows: [
      { from: "b5", to: "a4", color: "#2c9a58", width: 0.2, label: "64%" },
      { from: "b5", to: "c6", color: "#d99a2b", width: 0.14, label: "29%" },
      { from: "e1", to: "g1", color: "#5b8fc7", width: 0.14, label: "7%" },
    ],
    id: "hb",
  });
  if (landingDone) return;
  landingDone = true;
  $("#playerCards").innerHTML = FEATURED.map((u) => `<button class="player-card" data-user="${u}" id="pc-${u}"><div class="pc-top"><div class="avatar sm">♟</div><div><div class="pc-name">${u}</div><div class="muted small">Loading…</div></div></div><div class="pc-ratings"></div></button>`).join("");
  for (const u of FEATURED) {
    Promise.all([api(`player/${u}`), api(`player/${u}/stats`).catch(() => ({}))]).then(([p, s]) => {
      const el = $("#pc-" + u);
      if (!el) return;
      const r = (k) => s[k] && s[k].last ? s[k].last.rating : "—";
      el.innerHTML = `<div class="pc-top">${p.avatar ? `<img class="avatar sm" src="${esc(p.avatar)}" alt="">` : `<div class="avatar sm">♟</div>`}
        <div><div class="pc-name">${p.title ? `<span class="title-badge">${esc(p.title)}</span> ` : ""}${esc(p.username)}</div><div class="muted small">${esc(p.name || "")}</div></div></div>
        <div class="pc-ratings">
          <span style="--c:${CLASS_META.bullet.color}">Bullet <b>${r("chess_bullet")}</b></span>
          <span style="--c:${CLASS_META.blitz.color}">Blitz <b>${r("chess_blitz")}</b></span>
          <span style="--c:${CLASS_META.rapid.color}">Rapid <b>${r("chess_rapid")}</b></span>
        </div><div class="pc-cta">Review player</div>`;
    }).catch(() => {});
  }
}
function getRecent() {
  try { return JSON.parse(localStorage.getItem("cr_recent") || "[]"); } catch { return []; }
}
function addRecent(p) {
  const list = getRecent().filter((r) => r.username.toLowerCase() !== p.username.toLowerCase());
  list.unshift({ username: p.username });
  localStorage.setItem("cr_recent", JSON.stringify(list.slice(0, 6)));
}
function renderRecent() {
  const list = getRecent();
  $("#recentChips").innerHTML = list.map((r) => `<button class="chip" data-user="${esc(r.username)}">${esc(r.username)}</button>`).join("");
  $("#recentMenu .dd-menu").innerHTML = list.length
    ? list.map((r) => `<button data-user="${esc(r.username)}">${esc(r.username)}</button>`).join("")
    : `<div class="dd-empty">No recent players yet</div>`;
}

// =====================================================================
// Loading
// =====================================================================
async function loadUser(user) {
  const token = ++state.loadToken;
  if (state.user !== user) {
    Object.assign(state, { user, profile: null, stats: null, archives: [], months: new Map(), tab: "overview", gamesPage: 0, gamesQuery: "", gamesResult: "all", openSel: null, exPath: [], openLine: null, twin: null, h2h: null, viewer: null });
  }
  const linked = applyUrlParams();
  show("loading");
  setLoading(`Looking up ${user}…`, 0.02);
  try {
    if (!state.profile) {
      const [profile, stats, archives] = await Promise.all([
        api(`player/${user}`),
        api(`player/${user}/stats`).catch(() => ({})),
        // Only "no archive" means no games; if chess.com fails, say so rather than show an empty profile.
        api(`player/${user}/games/archives`).catch((err) => { if (err.status === 404) return { archives: [] }; throw err; }),
      ]);
      if (token !== state.loadToken) return;
      state.profile = profile;
      state.stats = stats;
      state.archives = (archives.archives || []).slice();
      addRecent(profile);
      renderRecent();
      document.title = `${profile.username} — ChessReview`;
      if (profile.country) {
        const code = profile.country.split("/").pop();
        api(`country/${code}`).then((c) => { state.profile.countryName = c.name; if (token === state.loadToken) renderProfile(); }).catch(() => {});
      }
    }
    await ensureGames(token);
    if (token !== state.loadToken) return;
    renderReport();
    show("report");
    startLive();
    if (linked.game && !state.viewer) openGame(linked.game);
    maybeStartTour();
    if (linked.vs && state.tab === "compare" && (!state.h2h || state.h2h.user !== linked.vs)) loadCompare(linked.vs);
  } catch (err) {
    if (token !== state.loadToken) return;
    if (err.status === 404) showError("Player not found", `There's no chess.com account called "${user}".`);
    else showError("Something went wrong", err.message || "Could not load this player.");
  }
}

function archivesForPeriod() {
  if (state.period === "all") return state.archives;
  const n = Number(state.period);
  const now = new Date();
  const cutoff = new Date(now.getFullYear(), now.getMonth() - n, 1);
  const cutKey = cutoff.getFullYear() * 100 + cutoff.getMonth() + 1;
  return state.archives.filter((u) => {
    const m = u.match(/(\d{4})\/(\d{2})$/);
    return m && +m[1] * 100 + +m[2] >= cutKey;
  });
}

/**
 * Load the months the current period needs, newest first. Only the first `foreground` of
 * them are waited for (behind the loading bar); the rest arrive in the background while
 * the page is already showing, and the page updates as they come in.
 */
const FIRST_MONTHS = 4;
async function ensureGames(token, foreground = FIRST_MONTHS) {
  const needed = archivesForPeriod().filter((u) => !state.months.has(u)).reverse();
  if (!needed.length) return;
  const first = needed.slice(0, foreground), rest = needed.slice(foreground);
  if (first.length) {
    let done = 0;
    const total = first.length;
    setLoading(`Fetching ${total} month${total > 1 ? "s" : ""} of games…`, 0.05);
    await fetchMonths(first, token, () => {
      done++;
      if (token === state.loadToken) setLoading(`Fetched ${done} of ${total} month${total > 1 ? "s" : ""}…`, 0.05 + (done / total) * 0.95);
    });
  }
  if (rest.length && token === state.loadToken) loadInBackground(rest, token);
}

/** Fetch months with a few requests at a time; onEach runs after every month. */
async function fetchMonths(urls, token, onEach) {
  const queue = urls.slice();
  const worker = async () => {
    while (queue.length) {
      if (token !== state.loadToken) return;
      const url = queue.shift();
      const games = await loadMonth(url, state.user);
      if (token !== state.loadToken) return;
      state.months.set(url, games);
      onEach(url);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
}

/** Older months: keep loading while the page is in use, show progress, refresh the page now and then. */
async function loadInBackground(urls, token) {
  const total = urls.length;
  let done = 0, lastPaint = Date.now();
  const bar = $("#bgLoad");
  const paint = () => {
    bar.hidden = false;
    bar.querySelector("span").textContent = `Loading older games · ${done} of ${total} months`;
    bar.querySelector("i").style.width = Math.round((done / total) * 100) + "%";
  };
  const refresh = () => {
    if (token !== state.loadToken || $("#report").classList.contains("hidden")) return;
    if (busyForRefresh()) return; // the page is in use: catch up on the next refresh
    window.bgRefresh = true; // numbers count from their old values, nothing else moves
    try { renderReport(); } finally { window.bgRefresh = false; }
    lastPaint = Date.now();
  };
  paint();
  try {
    await fetchMonths(urls, token, () => {
      done++;
      paint();
      if (Date.now() - lastPaint > 1500) refresh();
    });
  } catch {
    if (token === state.loadToken) toast("Couldn't load some older games, try again in a moment");
  }
  if (token !== state.loadToken) return;
  bar.hidden = true;
  refresh();
}

function filteredGames(tclass = state.tclass) {
  const list = [];
  for (const u of archivesForPeriod()) { const g = state.months.get(u); if (g) list.push(...g); }
  let since = 0;
  if (state.period !== "all") {
    const now = new Date();
    since = new Date(now.getFullYear(), now.getMonth() - Number(state.period), now.getDate()).getTime();
  }
  return list
    .filter((g) => g.end >= since && (tclass === "all" || g.timeClass === tclass) && (state.rated === "all" || g.rated))
    .sort((a, b) => a.end - b.end);
}
