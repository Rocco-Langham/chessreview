/* ChessReview — client app. No dependencies. */
"use strict";

// =====================================================================
// Helpers
// =====================================================================
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pct = (n, d) => (d ? Math.round((n / d) * 100) : 0);
const fmt = (n) => (n == null || Number.isNaN(n) ? "—" : Math.round(n).toLocaleString());
const fmt1 = (n) => (n == null || Number.isNaN(n) ? "—" : (Math.round(n * 10) / 10).toFixed(1));
const sum = (arr, f = (x) => x) => arr.reduce((a, x) => a + f(x), 0);
const avg = (arr, f = (x) => x) => (arr.length ? sum(arr, f) / arr.length : null);
const DAY = 86400000;
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const CLASSES = ["bullet", "blitz", "rapid", "daily"];
const CLASS_META = {
  bullet: { label: "Bullet", color: "#e6b33c" },
  blitz: { label: "Blitz", color: "#d9584a" },
  rapid: { label: "Rapid", color: "#81b64c" },
  daily: { label: "Daily", color: "#5b9bd5" },
};

const fmtDate = (d, withYear = true) => `${d.getDate()} ${MONTHS[d.getMonth()]}${withYear ? " " + d.getFullYear() : ""}`;
const fmtTime = (d) => d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const hh = (h) => `${String(h).padStart(2, "0")}:00`;
function timeAgo(ts) {
  const s = Math.max(0, (Date.now() - ts) / 1000);
  const units = [["year", 31536000], ["month", 2592000], ["week", 604800], ["day", 86400], ["hour", 3600], ["minute", 60]];
  for (const [u, n] of units) if (s >= n) { const v = Math.floor(s / n); return `${v} ${u}${v > 1 ? "s" : ""} ago`; }
  return "just now";
}
function wdl(list) {
  const r = { w: 0, d: 0, l: 0, n: list.length };
  for (const g of list) r[g.outcome[0]]++;
  r.score = r.n ? ((r.w + r.d / 2) / r.n) * 100 : null;
  return r;
}
function wdlBar(r, cls = "") {
  if (!r.n) return `<div class="wdl ${cls}"></div>`;
  return `<div class="wdl ${cls}" data-tip="${r.w} won · ${r.d} drawn · ${r.l} lost"><div class="w" style="width:${(r.w / r.n) * 100}%"></div><div class="d" style="width:${(r.d / r.n) * 100}%"></div><div class="l" style="width:${(r.l / r.n) * 100}%"></div></div>`;
}
const scoreClass = (s) => (s == null ? "" : s >= 55 ? "win" : s <= 45 ? "loss" : "");
const scoreTxt = (r) => (r.n ? `<b class="${scoreClass(r.score)}">${Math.round(r.score)}%</b>` : "—");
function groupBy(list, key) {
  const m = new Map();
  for (const x of list) {
    const k = typeof key === "function" ? key(x) : x[key];
    if (k == null) continue;
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(x);
  }
  return m;
}
function confidence(n) {
  if (n >= 30) return `<span class="conf strong">${n} games</span>`;
  return `<span class="conf">${n} games${n < 10 ? " · small sample" : ""}</span>`;
}
/** Format SAN plies as "1.e4 e5 2.Nf3", starting at ply index `from`. */
function fmtLine(plies, from = 0) {
  const out = [];
  plies.forEach((p, i) => {
    const idx = from + i;
    const n = Math.floor(idx / 2) + 1;
    if (idx % 2 === 0) out.push(`${n}.${p}`);
    else out.push(i === 0 ? `${n}…${p}` : p);
  });
  return out.join(" ");
}

// =====================================================================
// API
// =====================================================================
async function api(path) {
  const res = await fetch("/api/" + path);
  let data = null;
  try { data = await res.json(); } catch { /* ignore */ }
  if (!res.ok) {
    const err = new Error((data && (data.error || data.message)) || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

// =====================================================================
// Game normalisation
// =====================================================================
const DRAW_RESULTS = new Set(["agreed", "repetition", "stalemate", "insufficient", "50move", "timevsinsufficient"]);
const HOW_LABEL = {
  checkmated: "Checkmate", resigned: "Resignation", timeout: "Time", abandoned: "Abandoned",
  agreed: "Agreement", repetition: "Repetition", stalemate: "Stalemate", insufficient: "Insufficient material",
  "50move": "50-move rule", timevsinsufficient: "Time vs insufficient",
};

function openingFromUrl(url) {
  if (!url) return null;
  const slug = decodeURIComponent(url.split("/openings/")[1] || "").split("?")[0];
  const words = [];
  for (const part of slug.split("-")) {
    if (/^\d/.test(part)) break; // stop at move sequences like "3.Nd2"
    const clean = part.split(/\.{2,}|\d+\./)[0]; // "Attack...3.e3" -> "Attack"
    if (clean) words.push(clean);
    if (clean !== part) break;
  }
  const name = words.join(" ");
  return !name || name === "Undefined" ? null : name;
}
const FAMILY_ENDERS = new Set(["Defense", "Opening", "Attack", "Game", "Gambit", "System", "Countergambit"]);
function openingFamily(name) {
  if (!name || name === "Unknown") return "Unknown";
  const w = name.split(" ");
  for (let i = 0; i < w.length; i++) if (FAMILY_ENDERS.has(w[i])) return w.slice(0, i + 1).join(" ");
  return w.slice(0, 3).join(" ");
}

/** First `max` plies (SAN) and the total move count from a PGN. */
function parseMoves(pgn, max = 24) {
  if (!pgn) return { plies: [], moves: 0 };
  const start = pgn.indexOf("\n\n");
  const body = start >= 0 ? pgn.slice(start) : pgn;
  // total moves: highest move number (clock comments like 2:58.7 are excluded by the lookahead)
  const re = /(\d+)\.(?!\d)/g;
  let m, moves = 0;
  while ((m = re.exec(body))) if (+m[1] > moves) moves = +m[1];
  const head = body.slice(0, 3200).replace(/\{[^}]*\}/g, " ").replace(/\([^)]*\)/g, " ").replace(/\$\d+/g, " ");
  const plies = [];
  for (let tok of head.split(/\s+/)) {
    tok = tok.replace(/^\d+\.+/, "");
    if (!tok) continue;
    if (/^(1-0|0-1|1\/2-1\/2|\*)$/.test(tok)) break;
    plies.push(tok.replace(/[!?]+$/, ""));
    if (plies.length >= max) break;
  }
  return { plies, moves };
}

function normaliseGame(g, user) {
  if (g.rules !== "chess" || !g.white || !g.black) return null;
  const isWhite = g.white.username.toLowerCase() === user;
  if (!isWhite && g.black.username.toLowerCase() !== user) return null;
  const me = isWhite ? g.white : g.black;
  const opp = isWhite ? g.black : g.white;
  const outcome = me.result === "win" ? "win" : DRAW_RESULTS.has(me.result) ? "draw" : "loss";
  const howKey = outcome === "win" ? opp.result : me.result;
  const ecoMatch = g.pgn && g.pgn.match(/\[ECO "([^"]+)"\]/);
  const ecoUrl = g.eco || (g.pgn && (g.pgn.match(/\[ECOUrl "([^"]+)"\]/) || [])[1]);
  const opening = openingFromUrl(ecoUrl) || "Unknown";
  const acc = g.accuracies || {};
  const { plies, moves } = parseMoves(g.pgn);
  return {
    url: g.url,
    end: (g.end_time || 0) * 1000,
    timeClass: g.time_class,
    timeControl: g.time_control,
    rated: !!g.rated,
    color: isWhite ? "white" : "black",
    myRating: me.rating,
    oppName: opp.username,
    oppRating: opp.rating,
    outcome,
    how: HOW_LABEL[howKey] || "Other",
    myAcc: isWhite ? acc.white ?? null : acc.black ?? null,
    oppAcc: isWhite ? acc.black ?? null : acc.white ?? null,
    opening,
    family: openingFamily(opening),
    eco: ecoMatch ? ecoMatch[1] : "",
    plies,
    moves,
  };
}

function prettyTimeControl(tc) {
  if (!tc) return "";
  if (tc.includes("/")) return `${Math.round(+tc.split("/")[1] / 86400)}d`;
  const [base, inc] = tc.split("+").map(Number);
  const mins = base >= 60 ? `${base / 60}` : `${base}s`;
  return inc ? `${mins}+${inc}` : `${mins} min`;
}

// =====================================================================
// State
// =====================================================================
const state = {
  user: null,
  profile: null,
  stats: null,
  archives: [],
  months: new Map(),
  period: "3",
  tclass: "all",
  rated: "rated",
  tab: "overview",
  chartClass: null,
  gamesPage: 0,
  gamesQuery: "",
  gamesResult: "all",
  oppSort: "n",
  openColor: "white",
  openSel: null,     // selected opening family
  exPath: [],        // move explorer path
  openLine: null,    // line shown on the opening board
  openStep: 0,
  openExpanded: new Set(),
  exFull: false,     // explorer full screen
  exColor: "white",  // explorer: the player's colour
  twin: null,        // play-twin game
  loadToken: 0,
};

// =====================================================================
// Views / routing
// =====================================================================
function show(id) {
  for (const s of ["landing", "loading", "error", "report"]) $("#" + s).classList.toggle("hidden", s !== id);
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
function go(username) {
  username = (username || "").trim().replace(/^@/, "");
  const urlMatch = username.match(/chess\.com\/(?:member|stats\/[a-z]+\/[a-z]+)\/([A-Za-z0-9_-]+)/i);
  if (urlMatch) username = urlMatch[1];
  if (!/^[A-Za-z0-9_-]{2,30}$/.test(username)) { alert("That doesn't look like a chess.com username."); return; }
  history.pushState({}, "", `/u/${encodeURIComponent(username.toLowerCase())}`);
  route();
}
function route() {
  const u = userFromLocation();
  if (u) loadUser(u.toLowerCase());
  else { document.title = "ChessReview — chess.com account reviews"; renderRecent(); renderLanding(); show("landing"); }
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
      { from: "b5", to: "a4", color: "#81b64c", width: 0.2, label: "64%" },
      { from: "b5", to: "c6", color: "#e6b33c", width: 0.14, label: "29%" },
      { from: "e1", to: "g1", color: "#5b9bd5", width: 0.14, label: "7%" },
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
        </div><div class="pc-cta">Review →</div>`;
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
    Object.assign(state, { user, profile: null, stats: null, archives: [], months: new Map(), tab: "overview", gamesPage: 0, gamesQuery: "", gamesResult: "all", openSel: null, exPath: [], openLine: null, twin: null });
  }
  show("loading");
  setLoading(`Looking up ${user}…`, 0.02);
  try {
    if (!state.profile) {
      const [profile, stats, archives] = await Promise.all([
        api(`player/${user}`),
        api(`player/${user}/stats`).catch(() => ({})),
        api(`player/${user}/games/archives`).catch(() => ({ archives: [] })),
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

async function ensureGames(token) {
  const needed = archivesForPeriod().filter((u) => !state.months.has(u));
  if (!needed.length) return;
  let done = 0;
  const total = needed.length;
  setLoading(`Fetching ${total} month${total > 1 ? "s" : ""} of games…`, 0.05);
  const queue = needed.slice().reverse();
  const worker = async () => {
    while (queue.length) {
      if (token !== state.loadToken) return;
      const url = queue.shift();
      try {
        const data = await api(url.split("/pub/")[1]);
        const games = [];
        for (const g of data.games || []) { const n = normaliseGame(g, state.user); if (n) games.push(n); }
        state.months.set(url, games);
      } catch (err) {
        if (err.status === 404) state.months.set(url, []);
        else throw err;
      }
      done++;
      if (token === state.loadToken) setLoading(`Fetched ${done} of ${total} month${total > 1 ? "s" : ""}…`, 0.05 + (done / total) * 0.95);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
}

function filteredGames() {
  const list = [];
  for (const u of archivesForPeriod()) { const g = state.months.get(u); if (g) list.push(...g); }
  let since = 0;
  if (state.period !== "all") {
    const now = new Date();
    since = new Date(now.getFullYear(), now.getMonth() - Number(state.period), now.getDate()).getTime();
  }
  return list
    .filter((g) => g.end >= since && (state.tclass === "all" || g.timeClass === state.tclass) && (state.rated === "all" || g.rated))
    .sort((a, b) => a.end - b.end);
}

// =====================================================================
// Analysis
// =====================================================================
function analyse(games) {
  const out = { games, ...wdl(games) };
  out.white = wdl(games.filter((g) => g.color === "white"));
  out.black = wdl(games.filter((g) => g.color === "black"));

  out.avgOpp = avg(games.filter((g) => g.oppRating), (g) => g.oppRating);
  out.perf = out.avgOpp != null && out.n ? out.avgOpp + (400 * (out.w - out.l)) / out.n : null;

  const acc = games.filter((g) => g.myAcc != null);
  out.accCount = acc.length;
  out.avgAcc = avg(acc, (g) => g.myAcc);

  let best = { win: 0, loss: 0 }, cur = 0, curType = null;
  for (const g of games) {
    if (g.outcome === curType) cur++;
    else { curType = g.outcome; cur = 1; }
    if (curType !== "draw" && cur > best[curType]) best[curType] = cur;
  }
  out.longestWin = best.win;
  out.currentStreak = { type: curType, n: cur };

  const afterLoss = [], afterWin = [];
  for (let i = 1; i < games.length; i++) {
    const prev = games[i - 1], g = games[i];
    if (g.end - prev.end > 2 * 3600000) continue;
    if (prev.outcome === "loss") afterLoss.push(g);
    if (prev.outcome === "win") afterWin.push(g);
  }
  out.afterLoss = wdl(afterLoss);
  out.afterWin = wdl(afterWin);

  const tally = (list) => [...groupBy(list, "how").entries()].map(([k, v]) => [k, v.length]).sort((a, b) => b[1] - a[1]);
  out.winHow = tally(games.filter((g) => g.outcome === "win"));
  out.lossHow = tally(games.filter((g) => g.outcome === "loss"));
  out.drawHow = tally(games.filter((g) => g.outcome === "draw"));
  out.howCount = (list, k) => (list.find(([h]) => h === k) || [0, 0])[1];

  out.bestWins = games.filter((g) => g.outcome === "win").sort((a, b) => b.oppRating - a.oppRating).slice(0, 5);

  const buckets = [
    ["Much lower rated", (d) => d <= -200],
    ["Lower rated", (d) => d > -200 && d <= -50],
    ["Similar rating", (d) => d > -50 && d < 50],
    ["Higher rated", (d) => d >= 50 && d < 200],
    ["Much higher rated", (d) => d >= 200],
  ];
  out.diffBuckets = buckets.map(([label, test]) => ({ label, ...wdl(games.filter((g) => test(g.oppRating - g.myRating))) }));
  out.byClass = CLASSES.map((c) => ({ c, label: CLASS_META[c].label, ...wdl(games.filter((g) => g.timeClass === c)) })).filter((x) => x.n);

  const lens = [
    ["Short (< 25 moves)", (m) => m < 25],
    ["Medium (25–40)", (m) => m >= 25 && m <= 40],
    ["Long (> 40 moves)", (m) => m > 40],
  ];
  out.lengthBuckets = lens.map(([label, test]) => ({ label, ...wdl(games.filter((g) => g.moves && test(g.moves))) }));
  out.avgMoves = avg(games.filter((g) => g.moves), (g) => g.moves);

  const heat = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => ({ n: 0, s: 0 })));
  const hours = Array.from({ length: 24 }, () => []);
  for (const g of games) {
    const d = new Date(g.end);
    const wd = (d.getDay() + 6) % 7;
    heat[wd][d.getHours()].n++;
    heat[wd][d.getHours()].s += g.outcome === "win" ? 1 : g.outcome === "draw" ? 0.5 : 0;
    hours[d.getHours()].push(g);
  }
  out.heat = heat;
  out.hours = hours.map(wdl);

  out.opponents = [...groupBy(games, (g) => g.oppName.toLowerCase()).values()].map((list) => {
    const last = list[list.length - 1];
    return { name: last.oppName, ...wdl(list), rating: last.oppRating, last: last.end };
  });

  out.ratingChange = CLASSES.map((c) => {
    const l = games.filter((g) => g.timeClass === c && g.rated);
    if (!l.length) return null;
    return { c, from: l[0].myRating, to: l[l.length - 1].myRating, peak: Math.max(...l.map((g) => g.myRating)), n: l.length };
  }).filter(Boolean);

  out.openings = { white: openingRows(games.filter((g) => g.color === "white")), black: openingRows(games.filter((g) => g.color === "black")) };
  return out;
}

function openingRows(games) {
  return [...groupBy(games, "family").entries()]
    .map(([name, list]) => ({ name, list, ...wdl(list) }))
    .sort((a, b) => b.n - a.n);
}

// --------------------------------------------------- key insights
function buildInsights(a) {
  const tips = [];
  if (!a.n) return tips;
  const minN = Math.max(5, Math.round(a.n * 0.03));
  for (const rc of a.ratingChange) {
    const diff = rc.to - rc.from;
    if (rc.n >= 10 && Math.abs(diff) >= 15)
      tips.push(`${CLASS_META[rc.c].label} rating ${diff > 0 ? `<b class="win">up ${diff}</b>` : `<b class="loss">down ${-diff}</b>`} this period (${rc.from} → ${rc.to}).`);
  }
  for (const [col, rows] of [["White", a.openings.white], ["Black", a.openings.black]]) {
    const q = rows.filter((r) => r.n >= minN && r.name !== "Unknown");
    if (q.length < 2) continue;
    const best = q.reduce((x, y) => (y.score > x.score ? y : x));
    if (best.score >= 55) tips.push(`Best opening as ${col}: <b>${esc(best.name)}</b> — ${Math.round(best.score)}% over ${best.n} games.`);
  }
  if (a.afterLoss.n >= 10 && a.n >= 30 && a.afterLoss.score - a.score <= -5)
    tips.push(`Tends to <b>tilt</b>: scores ${Math.round(a.afterLoss.score)}% in the game after a loss (vs ${Math.round(a.score)}% overall).`);
  const timeLoss = a.howCount(a.lossHow, "Time");
  if (a.l >= 10 && timeLoss / a.l >= 0.3) tips.push(`<b>${pct(timeLoss, a.l)}%</b> of losses are on time.`);
  if (a.longestWin >= 5) tips.push(`Longest winning streak: <b>${a.longestWin}</b> games.`);
  if (a.bestWins[0]) tips.push(`Best win: <b>${esc(a.bestWins[0].oppName)}</b> (${a.bestWins[0].oppRating}) on ${fmtDate(new Date(a.bestWins[0].end))}.`);
  return tips.slice(0, 6);
}

// --------------------------------------------------- how to beat them
/**
 * Builds a game plan against the player from their own games.
 * "You" = the reader, "they" = the reviewed player. Scores are always the player's.
 */
function buildPlan(a) {
  const games = a.games;
  const minN = Math.max(3, Math.round(games.length * 0.02));
  const plan = { white: null, black: null, tips: [] };

  // ---- You have White (they are Black): which first move do they handle worst?
  const asBlack = games.filter((g) => g.color === "black" && g.plies.length >= 2);
  if (asBlack.length >= 5) {
    const firsts = [...groupBy(asBlack, (g) => g.plies[0]).entries()].map(([m, l]) => ({ ...wdl(l), m, games: l })).filter((r) => r.n >= minN);
    if (firsts.length) {
      const pick = firsts.reduce((x, y) => (y.score < x.score ? y : x));
      const reply = [...groupBy(pick.games, (g) => g.plies[1]).entries()].sort((x, y) => y[1].length - x[1].length)[0];
      const line = [pick.m, reply[0]];
      let lineStats = wdl(reply[1]);
      // best 2nd move for you against their usual reply
      const seconds = [...groupBy(reply[1].filter((g) => g.plies[2]), (g) => g.plies[2]).entries()].map(([m, l]) => ({ m, ...wdl(l) })).filter((r) => r.n >= Math.max(2, Math.round(minN / 2)));
      if (seconds.length) {
        const s = seconds.reduce((x, y) => (y.score < x.score ? y : x));
        if (s.score <= lineStats.score) { line.push(s.m); lineStats = s; }
      }
      const fam = openingRows(pick.games)[0];
      plan.white = {
        plies: line,
        line: fmtLine(line),
        first: pick,
        lineStats,
        others: firsts.filter((f) => f !== pick).sort((x, y) => x.score - y.score),
        family: fam && fam.name !== "Unknown" ? fam.name : null,
        replyShare: pct(reply[1].length, pick.n),
        replyMove: reply[0],
      };
    }
  }

  // ---- You have Black (they are White): their usual first move, and your best answer
  const asWhite = games.filter((g) => g.color === "white" && g.plies.length >= 2);
  if (asWhite.length >= 5) {
    const firstGroups = [...groupBy(asWhite, (g) => g.plies[0]).entries()].sort((x, y) => y[1].length - x[1].length);
    const [theirMove, theirGames] = firstGroups[0];
    const replies = [...groupBy(theirGames, (g) => g.plies[1]).entries()].map(([m, l]) => ({ ...wdl(l), m, games: l })).filter((r) => r.n >= minN);
    if (replies.length) {
      const pick = replies.reduce((x, y) => (y.score < x.score ? y : x));
      const next = [...groupBy(pick.games.filter((g) => g.plies[2]), (g) => g.plies[2]).entries()].sort((x, y) => y[1].length - x[1].length)[0];
      const fam = openingRows(pick.games)[0];
      plan.black = {
        theirMove,
        theirShare: pct(theirGames.length, asWhite.length),
        plies: next ? [theirMove, pick.m, next[0]] : [theirMove, pick.m],
        line: fmtLine(next ? [theirMove, pick.m, next[0]] : [theirMove, pick.m]),
        pick,
        others: replies.filter((r) => r !== pick).sort((x, y) => x.score - y.score),
        family: fam && fam.name !== "Unknown" ? fam.name : null,
        otherFirsts: firstGroups.slice(1, 4).map(([m, l]) => ({ m, n: l.length })),
      };
    }
  }

  const tips = plan.tips;

  // Time control: compare current ratings
  const s = state.stats || {};
  const rated = CLASSES.filter((c) => c !== "daily")
    .map((c) => {
      const st = s["chess_" + c];
      const rec = (st && st.record) || {};
      return { c, r: st && st.last && st.last.rating, n: (rec.win || 0) + (rec.loss || 0) + (rec.draw || 0) };
    })
    .filter((x) => x.r && x.n >= 20);
  if (rated.length >= 2) {
    const lo = rated.reduce((x, y) => (y.r < x.r ? y : x));
    const hi = rated.reduce((x, y) => (y.r > x.r ? y : x));
    if (hi.r - lo.r >= 100)
      tips.push({ title: `Challenge them to ${CLASS_META[lo.c].label}`, text: `Their ${CLASS_META[lo.c].label.toLowerCase()} rating (${lo.r}) is ${hi.r - lo.r} points below their ${CLASS_META[hi.c].label.toLowerCase()} (${hi.r}). It's their weakest time control.`, n: lo.n });
  }

  // Colour
  if (a.white.n >= 10 && a.black.n >= 10 && Math.abs(a.white.score - a.black.score) >= 6) {
    const weak = a.white.score < a.black.score ? "White" : "Black";
    const strong = weak === "White" ? "Black" : "White";
    tips.push({ title: `They're weaker with ${weak}`, text: `They score ${Math.round(Math.min(a.white.score, a.black.score))}% as ${weak} vs ${Math.round(Math.max(a.white.score, a.black.score))}% as ${strong}. In a challenge, take ${strong} yourself so they get ${weak}.`, n: weak === "White" ? a.white.n : a.black.n });
  }

  // Clock
  const lostOnTime = a.howCount(a.lossHow, "Time");
  const wonOnTime = a.howCount(a.winHow, "Time");
  if (a.l >= 8 && lostOnTime / a.l >= 0.25)
    tips.push({ title: "Pressure their clock", text: `${pct(lostOnTime, a.l)}% of their losses are on time. Keep the position complicated, play quickly and make them think.`, n: a.l });
  if (a.w >= 8 && wonOnTime / a.w >= 0.25)
    tips.push({ title: "Don't get into time trouble", text: `${pct(wonOnTime, a.w)}% of their wins come from the opponent running out of time. Save time early and avoid scrambles.`, n: a.w });

  // Game length
  const [short, , long] = a.lengthBuckets;
  if (short.n >= 8 && long.n >= 8 && Math.abs(short.score - long.score) >= 7) {
    if (long.score < short.score)
      tips.push({ title: "Take it to the endgame", text: `They score ${Math.round(long.score)}% in long games but ${Math.round(short.score)}% in short ones. Trade pieces, avoid early tactics and grind.`, n: long.n });
    else
      tips.push({ title: "Attack early", text: `They score only ${Math.round(short.score)}% in games under 25 moves, but ${Math.round(long.score)}% in long ones. Go for a sharp, tactical fight before the endgame.`, n: short.n });
  }

  // Checkmate
  const mated = a.howCount(a.lossHow, "Checkmate");
  if (a.l >= 8 && mated / a.l >= 0.3)
    tips.push({ title: "Go for the king", text: `${pct(mated, a.l)}% of their losses end in checkmate — they miss mating attacks or play on in lost positions.`, n: a.l });

  // Tilt
  if (a.afterLoss.n >= 10 && a.afterLoss.score - a.score <= -4)
    tips.push({ title: "Offer a rematch after you win", text: `After a loss they score ${Math.round(a.afterLoss.score)}% in their next game (vs ${Math.round(a.score)}% normally). They tilt.`, n: a.afterLoss.n });

  // Time of day
  const hrs = a.hours.map((h, i) => ({ i, ...h })).filter((h) => h.n >= Math.max(5, minN));
  if (hrs.length >= 4) {
    const worst = hrs.reduce((x, y) => (y.score < x.score ? y : x));
    if (a.score - worst.score >= 6)
      tips.push({ title: `Play them around ${hh(worst.i)}`, text: `They score just ${Math.round(worst.score)}% between ${hh(worst.i)} and ${hh((worst.i + 1) % 24)} (your local time), vs ${Math.round(a.score)}% overall.`, n: worst.n });
  }

  // Draws
  const agreed = a.howCount(a.drawHow, "Agreement") + a.howCount(a.drawHow, "Repetition");
  if (a.n >= 30 && agreed / a.n >= 0.08)
    tips.push({ title: "They'll take a draw", text: `${pct(agreed, a.n)}% of their games end in an agreed draw or repetition. If you're worse, offer one.`, n: a.n });

  tips.sort((x, y) => y.n - x.n);
  return plan;
}

// =====================================================================
// Charts
// =====================================================================
const after = [];
let chartId = 0;

function niceStep(range, target) {
  const raw = range / target;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const n = raw / mag;
  return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * mag;
}

function lineChart(s, { height = 240 } = {}) {
  if (!s || !s.points.length) return `<div class="empty">No rated games in this selection.</div>`;
  const pts = s.points;
  const W = 900, H = height, L = 42, R = 10, T = 10, B = 26;
  let x0 = pts[0].x, x1 = pts[pts.length - 1].x;
  if (x1 === x0) { x0 -= DAY; x1 += DAY; }
  let y0 = Math.min(...pts.map((p) => p.y)), y1 = Math.max(...pts.map((p) => p.y));
  const step = niceStep(Math.max(40, y1 - y0), 4);
  y0 = Math.floor((y0 - step * 0.2) / step) * step;
  y1 = Math.ceil((y1 + step * 0.2) / step) * step;
  const sx = (x) => L + ((x - x0) / (x1 - x0)) * (W - L - R);
  const sy = (y) => T + (1 - (y - y0) / (y1 - y0)) * (H - T - B);
  let grid = "";
  for (let y = y0; y <= y1; y += step) grid += `<line class="gridline" x1="${L}" x2="${W - R}" y1="${sy(y)}" y2="${sy(y)}"/><text x="${L - 8}" y="${sy(y) + 4}" text-anchor="end">${y}</text>`;
  const span = x1 - x0;
  for (let i = 0; i <= 5; i++) {
    const t = x0 + (span * i) / 5, d = new Date(t);
    const label = span > 400 * DAY ? `${MONTHS[d.getMonth()]} ${String(d.getFullYear()).slice(2)}` : fmtDate(d, false);
    grid += `<text x="${sx(t)}" y="${H - 6}" text-anchor="${i === 0 ? "start" : i === 5 ? "end" : "middle"}">${label}</text>`;
  }
  const d = pts.map((p, i) => `${i ? "L" : "M"}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join("");
  const area = `${d}L${sx(pts[pts.length - 1].x).toFixed(1)},${H - B}L${sx(pts[0].x).toFixed(1)},${H - B}Z`;
  const id = "c" + ++chartId;
  after.push(() => {
    const root = document.getElementById(id);
    if (!root) return;
    const svg = root.querySelector("svg"), guide = root.querySelector(".guide"), dot = root.querySelector(".hover-dot"), tip = $("#tooltip");
    svg.addEventListener("mousemove", (e) => {
      const rect = svg.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * W;
      const t = x0 + ((x - L) / (W - L - R)) * (x1 - x0);
      let lo = 0, hi = pts.length - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (pts[mid].x < t) lo = mid + 1; else hi = mid; }
      if (lo > 0 && Math.abs(pts[lo - 1].x - t) < Math.abs(pts[lo].x - t)) lo--;
      const p = pts[lo];
      guide.setAttribute("x1", sx(p.x)); guide.setAttribute("x2", sx(p.x)); guide.setAttribute("opacity", 1);
      dot.setAttribute("cx", sx(p.x)); dot.setAttribute("cy", sy(p.y)); dot.setAttribute("r", 4);
      tip.innerHTML = `${fmtDate(new Date(p.x))} · <b>${p.y}</b> ${esc(p.label || "")}`;
      tip.classList.remove("hidden");
      placeTip(e);
    });
    svg.addEventListener("mouseleave", () => { tip.classList.add("hidden"); guide.setAttribute("opacity", 0); dot.setAttribute("r", 0); });
  });
  return `<div class="chart" id="${id}"><svg viewBox="0 0 ${W} ${H}">
    <defs><linearGradient id="g${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${s.color}" stop-opacity=".18"/><stop offset="1" stop-color="${s.color}" stop-opacity="0"/></linearGradient></defs>
    ${grid}<path d="${area}" fill="url(#g${id})"/><path d="${d}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round"/>
    <line class="guide" y1="${T}" y2="${H - B}" stroke="#555" stroke-dasharray="3 3" opacity="0"/><circle class="hover-dot" r="0" fill="${s.color}"/>
    <rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent"/></svg></div>`;
}

function columns(buckets, { height = 160, labelEvery = 1 } = {}) {
  const W = 900, H = height, L = 30, R = 4, T = 8, B = 22;
  const max = Math.max(1, ...buckets.map((b) => b.n));
  const step = niceStep(max, 3);
  const top = Math.ceil(max / step) * step;
  const bw = (W - L - R) / buckets.length;
  const sy = (v) => T + (1 - v / top) * (H - T - B);
  let s = "";
  for (let v = 0; v <= top; v += step) s += `<line class="gridline" x1="${L}" x2="${W - R}" y1="${sy(v)}" y2="${sy(v)}"/><text x="${L - 6}" y="${sy(v) + 4}" text-anchor="end">${v}</text>`;
  buckets.forEach((b, i) => {
    const x = L + i * bw + bw * 0.18, w = bw * 0.64;
    const h = (b.n / top) * (H - T - B);
    const tip = `${b.label}: ${b.n} games${b.n ? ` · ${Math.round(b.score)}% score` : ""}`;
    const col = b.n ? (b.score >= 55 ? "var(--win)" : b.score <= 45 ? "var(--loss)" : "#6b6b6b") : "transparent";
    s += `<rect x="${x}" y="${H - B - h}" width="${w}" height="${Math.max(h, 0)}" rx="2" fill="${col}"/><rect x="${L + i * bw}" y="${T}" width="${bw}" height="${H - T - B}" fill="transparent" data-tip="${esc(tip)}"/>`;
    if (i % labelEvery === 0) s += `<text x="${x + w / 2}" y="${H - 6}" text-anchor="middle">${esc(b.short || b.label)}</text>`;
  });
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}">${s}</svg></div>`;
}

/** 0..1 -> dark blue -> teal -> green -> gold */
function heatColor(t) {
  const stops = [[42, 74, 110], [47, 140, 140], [129, 182, 76], [230, 179, 60]];
  const x = Math.min(0.999, Math.max(0, t)) * (stops.length - 1);
  const i = Math.floor(x), f = x - i;
  const c = stops[i].map((v, k) => Math.round(v + (stops[i + 1][k] - v) * f));
  return `rgb(${c.join(",")})`;
}

function heatmap(heat) {
  const W = 900, cell = 28, L = 36, T = 2;
  const max = Math.max(1, ...heat.flat().map((c) => c.n));
  const cw = (W - L) / 24;
  let s = "";
  heat.forEach((row, d) => {
    s += `<text x="${L - 8}" y="${T + d * cell + cell / 2 + 4}" text-anchor="end">${DAYS[d]}</text>`;
    row.forEach((c, h) => {
      const fill = c.n ? heatColor(c.n / max) : "#24221f";
      const tip = `${DAYS[d]} ${hh(h)} — ${c.n} game${c.n === 1 ? "" : "s"}${c.n ? ` · ${Math.round((c.s / c.n) * 100)}% score` : ""}`;
      s += `<rect class="heat-cell" x="${L + h * cw}" y="${T + d * cell}" width="${cw}" height="${cell}" rx="4" fill="${fill}" data-tip="${tip}"/>`;
    });
  });
  for (let h = 0; h < 24; h += 3) s += `<text x="${L + h * cw + cw / 2}" y="${T + 7 * cell + 16}" text-anchor="middle">${hh(h)}</text>`;
  return `<div class="chart"><svg viewBox="0 0 ${W} ${T + 7 * cell + 22}">${s}</svg></div>`;
}

function scoreRows(rows, { labelWidth = 130 } = {}) {
  if (!rows.some((r) => r.n)) return `<div class="empty">No games.</div>`;
  return `<div class="bar-list">${rows.map((r) => `<div class="bar-row" style="grid-template-columns:${labelWidth}px 1fr 80px"><span>${r.label}</span>${wdlBar(r)}<span class="n">${r.n ? `${scoreTxt(r)} · ${r.n}` : "—"}</span></div>`).join("")}</div>`;
}

function barList(rows, total, color) {
  if (!rows.length) return `<div class="empty">None.</div>`;
  return `<div class="bar-list">${rows.slice(0, 5).map(([label, v]) => `<div class="bar-row" style="grid-template-columns:110px 1fr 44px"><span>${esc(label)}</span><div class="track"><div class="fill" style="width:${(v / total) * 100}%;background:${color}"></div></div><span class="n">${pct(v, total)}%</span></div>`).join("")}</div>`;
}

function placeTip(e) {
  const tip = $("#tooltip");
  const x = Math.min(e.clientX + 14, window.innerWidth - tip.offsetWidth - 8);
  const y = e.clientY + 16 + tip.offsetHeight > window.innerHeight ? e.clientY - tip.offsetHeight - 10 : e.clientY + 16;
  tip.style.left = x + "px";
  tip.style.top = y + "px";
}
document.addEventListener("mouseover", (e) => {
  const el = e.target.closest && e.target.closest("[data-tip]");
  const tip = $("#tooltip");
  if (!el) { if (!e.target.closest || !e.target.closest(".chart svg")) tip.classList.add("hidden"); return; }
  tip.textContent = el.getAttribute("data-tip");
  tip.classList.remove("hidden");
  placeTip(e);
});
document.addEventListener("mousemove", (e) => { if (e.target.closest && e.target.closest("[data-tip]")) placeTip(e); });

// =====================================================================
// Rendering
// =====================================================================
function renderProfile() {
  const p = state.profile;
  const s = state.stats || {};
  const online = p.last_online && Date.now() / 1000 - p.last_online < 600;
  const closed = String(p.status || "").startsWith("closed");
  const meta = [
    p.name,
    p.countryName,
    p.joined ? `Joined ${fmtDate(new Date(p.joined * 1000))}` : null,
    p.last_online && !online ? `Last online ${timeAgo(p.last_online * 1000)}` : null,
    p.followers ? `${p.followers.toLocaleString()} followers` : null,
  ].filter(Boolean).map(esc);
  const ratings = [];
  const add = (key, label) => {
    const st = s[key];
    if (!st || !st.last) return;
    const col = CLASS_META[key.replace("chess_", "")]?.color || "var(--muted)";
    ratings.push(`<div class="rating" style="--c:${col}"><div class="label">${label}</div><div class="value">${st.last.rating}</div><div class="sub">best ${st.best ? st.best.rating : "—"}</div></div>`);
  };
  add("chess_bullet", "Bullet"); add("chess_blitz", "Blitz"); add("chess_rapid", "Rapid"); add("chess_daily", "Daily");
  if (s.tactics && s.tactics.highest) ratings.push(`<div class="rating"><div class="label">Puzzles</div><div class="value">${s.tactics.highest.rating}</div><div class="sub">highest</div></div>`);
  if (s.fide) ratings.push(`<div class="rating"><div class="label">FIDE</div><div class="value">${s.fide}</div><div class="sub">&nbsp;</div></div>`);

  $("#profile").innerHTML = `
    ${p.avatar ? `<img class="avatar" src="${esc(p.avatar)}" alt="">` : `<div class="avatar">♟</div>`}
    <div class="profile-main">
      <div class="profile-name">
        ${p.title ? `<span class="title-badge">${esc(p.title)}</span>` : ""}
        <h2>${esc(p.username)}</h2>
        ${online ? `<span class="tag online">● online</span>` : ""}
        ${closed ? `<span class="tag closed">account closed</span>` : ""}
      </div>
      <div class="profile-meta">${meta.join(" · ")}</div>
    </div>
    <div class="profile-actions">
      <button class="btn btn-play" data-goto="twin">♞ Play their twin</button>
      <div class="dropdown">
        <button class="btn btn-ghost dd-btn">More ▾</button>
        <div class="dd-menu right">
          <a href="${esc(p.url)}" target="_blank" rel="noopener">Profile on chess.com ↗</a>
          <a href="https://www.chess.com/games/archive/${encodeURIComponent(p.username)}" target="_blank" rel="noopener">Game archive on chess.com ↗</a>
          <button id="copyLink">Copy link to this review</button>
          <button id="refreshData">Reload latest games</button>
        </div>
      </div>
    </div>
    ${ratings.length ? `<div class="ratings">${ratings.join("")}</div>` : ""}`;
  $("#copyLink").onclick = async () => {
    try { await navigator.clipboard.writeText(location.href); $("#copyLink").textContent = "Copied ✓"; } catch { /* ignore */ }
    setTimeout(() => $("#copyLink") && ($("#copyLink").textContent = "Copy link to this review"), 1500);
  };
  $("#refreshData").onclick = () => { state.user = null; loadUser(p.username.toLowerCase()); };
}

function renderReport() {
  renderProfile();
  $("#periodSel").value = state.period;
  $("#classSel").value = state.tclass;
  $("#ratedSel").value = state.rated;
  $$("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === state.tab));
  renderTab();
}

function renderTab() {
  const games = filteredGames();
  const a = analyse(games);
  after.length = 0;
  let html = "";
  if (!state.archives.length) html = `<div class="notice">This player hasn't played any games yet.</div>`;
  else if (!games.length) html = `<div class="notice">No games match these filters. Try a longer period or another time control.</div>`;
  if (games.length) html += { overview: tabOverview, openings: tabOpenings, plan: tabPlan, twin: tabTwin, style: tabStyle, games: tabGames }[state.tab](a);
  $("#tabBody").innerHTML = html;
  after.forEach((f) => f());
  after.length = 0;
  bindTab();
}

const stat = (k, v, s = "", cls = "") => `<div class="stat"><div class="k">${k}</div><div class="v ${cls}">${v}</div><div class="s">${s}</div></div>`;

// ----------------------------------------------------------- overview
function tabOverview(a) {
  const insights = buildInsights(a);
  const classes = a.ratingChange.slice().sort((x, y) => y.n - x.n).map((rc) => rc.c);
  let cc = state.tclass !== "all" ? state.tclass : state.chartClass;
  if (!classes.includes(cc)) cc = classes[0];
  const rc = a.ratingChange.find((r) => r.c === cc);
  const series = cc && {
    color: CLASS_META[cc].color,
    points: a.games.filter((g) => g.timeClass === cc && g.rated).map((g) => ({ x: g.end, y: g.myRating, label: `${g.outcome} vs ${g.oppName}` })),
  };
  const streak = a.currentStreak;
  return `
    <div class="card stats">
      ${stat("Games", fmt(a.n), `${a.w}W · ${a.d}D · ${a.l}L`)}
      ${stat("Score", `${Math.round(a.score)}%`, `on a ${streak.n}-game ${streak.type} streak`, scoreClass(a.score))}
      ${stat("Performance", fmt(a.perf), `avg opponent ${fmt(a.avgOpp)}`)}
      ${stat("Accuracy", a.avgAcc != null ? fmt1(a.avgAcc) + "%" : "—", a.accCount ? `${a.accCount} reviewed games` : "no reviewed games")}
    </div>

    <div class="card">
      <div class="row-head"><h3>Rating${rc ? ` <span class="muted">${rc.from} → ${rc.to} · peak ${rc.peak}</span>` : ""}</h3>
        ${state.tclass === "all" && classes.length > 1 ? `<div class="seg" id="chartClassSeg">${classes.map((c) => `<button data-v="${c}" class="${c === cc ? "on" : ""}">${CLASS_META[c].label}</button>`).join("")}</div>` : ""}
      </div>
      ${lineChart(series)}
    </div>

    <div class="grid g2">
      <div class="card"><h3>Summary</h3>${insights.length ? `<ul class="list">${insights.map((t) => `<li>${t}</li>`).join("")}</ul>` : `<div class="empty">Not enough games for insights.</div>`}</div>
      <div class="card"><h3>Results</h3>
        ${scoreRows([{ label: "Overall", ...a }, { label: "As White", ...a.white }, { label: "As Black", ...a.black }, ...a.byClass], { labelWidth: 80 })}
        <div class="legend"><span><i style="background:var(--win)"></i>Win</span><span><i style="background:var(--draw)"></i>Draw</span><span><i style="background:var(--loss)"></i>Loss</span></div>
      </div>
    </div>`;
}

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
    return vars.map((v) => `<tr class="sub"><td><span class="ellipsis" title="${esc(v.name)}">${esc(short(v.name))}</span></td><td class="num">${v.n}</td><td>${wdlBar(v)}</td><td class="num">${scoreTxt(v)}</td></tr>`).join("");
  };

  const list = `<div class="table-wrap"><table>
    <thead><tr><th>Opening</th><th class="num">Games</th><th style="width:28%"></th><th class="num">Score</th></tr></thead>
    <tbody>${rows.slice(0, 20).map((r) => {
      const open = state.openExpanded.has(color + r.name);
      return `<tr class="click ${r.name === state.openSel ? "sel" : ""}" data-open="${esc(r.name)}">
        <td><button class="caret ${open ? "open" : ""}" data-expand="${esc(r.name)}" aria-label="Show variations">▸</button><span class="ellipsis" title="${esc(r.name)}">${esc(r.name)}</span></td>
        <td class="num">${r.n} <span class="muted small">${pct(r.n, total)}%</span></td>
        <td>${wdlBar(r)}</td>
        <td class="num">${scoreTxt(r)}</td></tr>${open ? variationRows(r) : ""}`;
    }).join("")}</tbody></table></div>
    ${rows.length > 20 ? `<p class="muted small" style="margin:10px 0 0">${rows.length - 20} more openings with fewer games</p>` : ""}`;

  return `
    <div class="row-head">
      <div class="seg" id="openColorSeg">
        <button data-v="white" class="${color === "white" ? "on" : ""}">♔ As White · ${a.white.n}</button>
        <button data-v="black" class="${color === "black" ? "on" : ""}">♚ As Black · ${a.black.n}</button>
      </div>
      <span class="muted small">Click an opening to see it on the board · ▸ for variations</span>
    </div>
    <div class="grid g2">
      <div class="card"><h3>Repertoire</h3>${rows.length ? list : `<div class="empty">No games as ${color}.</div>`}</div>
      <div class="card">${sel ? openingDetail(sel, color) : `<div class="empty">Select an opening.</div>`}</div>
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
    <div class="opening-board">
      ${renderBoard({ fen: chess.fen(), orientation: color === "white" ? "w" : "b", lastMove: last, id: "openBoard" })}
      <div class="board-controls">
        <button data-step="0" title="Start">⏮</button><button data-step="${Math.max(0, step - 1)}" title="Back">◀</button>
        <button data-step="${Math.min(line.length, step + 1)}" title="Forward">▶</button><button data-step="${line.length}" title="End">⏭</button>
      </div>
      <div class="move-list mono">${moveList}</div>
    </div>
    <div class="mini-stats">
      <div><div class="k">Accuracy</div><div class="v">${acc.length ? fmt1(avg(acc, (g) => g.myAcc)) : "—"}</div></div>
      <div><div class="k">Avg length</div><div class="v">${avgMoves ? Math.round(avgMoves) : "—"}</div></div>
      ${list.length >= 8 ? `<div><div class="k" data-tip="Recent half of games vs older half">Trend</div><div class="v ${trend >= 5 ? "win" : trend <= -5 ? "loss" : ""}">${trend >= 0 ? "+" : ""}${Math.round(trend)}%</div></div>` : ""}
    </div>
    ${lines.length ? `<details class="dd-section" open><summary>Most common lines</summary>
      <ul class="list">${lines.map((l, i) => `<li class="line-row ${l.plies.join(" ") === line.join(" ") ? "on" : ""}" data-line="${i}"><span class="mono">${esc(fmtLine(l.plies))}</span><span class="muted small nowrap">${l.n} · ${scoreTxt(l)}</span></li>`).join("")}</ul></details>` : ""}
    ${losses.length >= 3 ? `<details class="dd-section"><summary>How they lose it</summary>${barList(lossHow, losses.length, "var(--loss)")}</details>` : ""}
    <details class="dd-section"><summary>Recent games</summary>
    <ul class="list">${recentGames.map((g) => `<li style="display:flex;justify-content:space-between;gap:10px"><span><span class="result ${g.outcome}">${g.outcome === "win" ? "W" : g.outcome === "loss" ? "L" : "½"}</span> vs ${userLink(g.oppName)} <span class="muted small">${g.oppRating}</span></span><a class="small" href="${esc(g.url)}" target="_blank" rel="noopener">${fmtDate(new Date(g.end), false)} ↗</a></li>`).join("")}</ul></details>`;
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
    ? `<div class="empty">No more moves recorded from here.</div>`
    : theirMove
      ? `<div class="table-wrap"><table>
          <thead><tr><th>Their move</th><th>Chance they play it</th><th class="num">Games</th><th style="width:20%"></th><th class="num">Score</th></tr></thead>
          <tbody>${next.slice(0, 10).map((r, i) => `<tr class="click" data-move="${esc(r.m)}">
            <td class="mono nowrap"><span class="arrow-key" style="background:${ARROW_COLORS[i] || "transparent"}"></span><b>${mvLabel(r.m, idx)}</b></td>
            <td style="min-width:140px">${probBar(r.prob, ARROW_COLORS[i] || "#6b6b6b")}</td>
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
        <span class="muted small">${here.n} games reach this position · they score ${scoreTxt(here)}</span>
        <button class="btn btn-ghost" id="exFullscreen" title="Full screen (Esc to exit)">${fs ? "✕ Exit full screen" : "⛶ Full screen"}</button>
      </div></div>
    <div class="explorer">
      <div class="explorer-board">
        ${renderBoard({ fen, orientation: color === "white" ? "w" : "b", lastMove: moves[moves.length - 1], arrows, id: "exBoard" })}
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

// ----------------------------------------------------------- game plan
const TIP_COLORS = ["#5b9bd5", "#e6b33c", "#d9584a", "#b07fd6", "#4fb8a8", "#e08a3c", "#81b64c"];

function planBoard(plies, orientation) {
  const { chess, moves } = playLine(plies);
  return `<details class="dd-section"><summary>Show on board</summary><div class="plan-board">${renderBoard({ fen: chess.fen(), orientation, lastMove: moves[moves.length - 1] })}</div></details>`;
}

function tabPlan(a) {
  const plan = buildPlan(a);
  const p = esc(state.profile.username);
  const em = (s) => `<b style="color:var(--text)">${s}</b>`;
  const whiteCard = plan.white
    ? `<div class="card plan-card side-white">
        <div class="label-eyebrow">♔ When you have White</div>
        <div class="plan-line">${esc(plan.white.line)}</div>
        <p>Open with ${em("1." + esc(plan.white.first.m))} — ${p} scores just <b class="${scoreClass(plan.white.first.score)}">${Math.round(plan.white.first.score)}%</b> against it (vs ${Math.round(a.score)}% overall) ${confidence(plan.white.first.n)}.
        Their ${plan.white.replyShare >= 50 ? "usual" : "most common"} answer is ${em("1…" + esc(plan.white.replyMove))} (${plan.white.replyShare}% of the time)${plan.white.family ? `, typically heading into the ${esc(plan.white.family)}` : ""}.</p>
        ${plan.white.others.length ? `<div class="why muted">Against other first moves: ${plan.white.others.slice(0, 4).map((o) => `<span class="mono">1.${esc(o.m)}</span> ${scoreTxt(o)}`).join(" · ")}</div>` : ""}
        ${planBoard(plan.white.plies, "w")}
      </div>`
    : `<div class="card plan-card side-white"><div class="label-eyebrow">♔ When you have White</div><p style="margin-top:8px">Not enough games as Black to find a weakness. Try a longer period.</p></div>`;
  const blackCard = plan.black
    ? `<div class="card plan-card side-black">
        <div class="label-eyebrow">♚ When you have Black</div>
        <div class="plan-line">${esc(plan.black.line)}</div>
        <p>Expect ${em("1." + esc(plan.black.theirMove))} (${plan.black.theirShare}% of their White games). Reply ${em("1…" + esc(plan.black.pick.m))} — they score only <b class="${scoreClass(plan.black.pick.score)}">${Math.round(plan.black.pick.score)}%</b> against it (vs ${Math.round(a.score)}% overall) ${confidence(plan.black.pick.n)}${plan.black.family ? `, usually in the ${esc(plan.black.family)}` : ""}.</p>
        ${plan.black.others.length ? `<div class="why muted">Against other replies: ${plan.black.others.slice(0, 4).map((o) => `<span class="mono">1…${esc(o.m)}</span> ${scoreTxt(o)}`).join(" · ")}</div>` : ""}
        ${plan.black.otherFirsts.length ? `<div class="why muted">They also play ${plan.black.otherFirsts.map((o) => `<span class="mono">1.${esc(o.m)}</span> (${o.n})`).join(", ")}.</div>` : ""}
        ${planBoard(plan.black.plies, "b")}
      </div>`
    : `<div class="card plan-card side-black"><div class="label-eyebrow">♚ When you have Black</div><p style="margin-top:8px">Not enough games as White to find a weakness. Try a longer period.</p></div>`;

  return `
    <div class="plan-intro">
      <p class="muted" style="margin:0">A game plan built from ${a.n.toLocaleString()} of ${p}'s games. Set the time control above to the one you'll play them in.</p>
      <button class="btn btn-play" data-goto="twin">♞ Practise against their twin</button>
    </div>
    <div class="grid g2">${whiteCard}${blackCard}</div>
    ${plan.tips.length ? `<div class="tips">${plan.tips.map((t, i) => `<div class="card tip" style="--c:${TIP_COLORS[i % TIP_COLORS.length]}"><h4>${esc(t.title)} ${confidence(t.n)}</h4><p>${t.text}</p></div>`).join("")}</div>` : `<div class="card" style="margin-top:16px"><div class="empty">No other clear weaknesses in this sample.</div></div>`}`;
}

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

// ----------------------------------------------------------- style
function tabStyle(a) {
  const hourBuckets = a.hours.map((h, i) => ({ ...h, label: hh(i), short: String(i) }));
  const sorters = { n: (x, y) => y.n - x.n, score: (x, y) => y.score - x.score || y.n - x.n, rating: (x, y) => y.rating - x.rating, last: (x, y) => y.last - x.last };
  const opps = a.opponents.slice().sort(sorters[state.oppSort]).slice(0, 15);
  const th = (k, label) => `<th class="sortable num" data-sort="${k}">${label}${state.oppSort === k ? " ↓" : ""}</th>`;
  return `
    <div class="card"><h3>When they play <span class="muted">· your local time, hover for score</span></h3>${heatmap(a.heat)}</div>
    <div class="grid g2">
      <div class="card"><h3>Score by hour <span class="muted">· green good, red bad</span></h3>${columns(hourBuckets, { labelEvery: 3 })}</div>
      <div class="card"><h3>Against</h3>${scoreRows(a.diffBuckets, { labelWidth: 130 })}</div>
    </div>
    <div class="grid g3">
      <div class="card"><h3>How they win</h3>${barList(a.winHow, a.w, "var(--win)")}</div>
      <div class="card"><h3>How they lose</h3>${barList(a.lossHow, a.l, "var(--loss)")}</div>
      <div class="card"><h3>How they draw</h3>${barList(a.drawHow, a.d, "var(--draw)")}</div>
    </div>
    <div class="grid g2">
      <div class="card"><h3>Momentum <span class="muted">· next game, same session</span></h3>${scoreRows([{ label: "Overall", ...a }, { label: "After a win", ...a.afterWin }, { label: "After a loss", ...a.afterLoss }], { labelWidth: 100 })}</div>
      <div class="card"><h3>Game length <span class="muted">· avg ${a.avgMoves ? Math.round(a.avgMoves) : "—"} moves</span></h3>${scoreRows(a.lengthBuckets, { labelWidth: 130 })}</div>
    </div>
    <div class="card"><h3>Most played opponents</h3>
      <div class="table-wrap"><table>
        <thead><tr><th>Opponent</th>${th("n", "Games")}<th style="width:28%"></th>${th("score", "Score")}${th("rating", "Rating")}${th("last", "Last")}</tr></thead>
        <tbody>${opps.map((o) => `<tr><td>${userLink(o.name)}</td><td class="num">${o.n}</td><td>${wdlBar(o)}</td><td class="num">${scoreTxt(o)}</td><td class="num">${o.rating}</td><td class="num muted">${fmtDate(new Date(o.last), false)}</td></tr>`).join("")}</tbody>
      </table></div>
    </div>`;
}

function userLink(name) {
  return `<a href="/u/${encodeURIComponent(name.toLowerCase())}" data-go="${esc(name)}">${esc(name)}</a>`;
}

// ----------------------------------------------------------- games
const PAGE = 25;
function tabGames(a) {
  const q = state.gamesQuery.toLowerCase();
  let list = a.games.slice().reverse();
  if (state.gamesResult !== "all") list = list.filter((g) => g.outcome === state.gamesResult);
  if (q) list = list.filter((g) => g.oppName.toLowerCase().includes(q) || g.opening.toLowerCase().includes(q));
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  state.gamesPage = Math.min(state.gamesPage, pages - 1);
  const page = list.slice(state.gamesPage * PAGE, state.gamesPage * PAGE + PAGE);
  return `
    <div class="card">
      <div class="table-tools">
        <input id="gameSearch" type="search" placeholder="Filter by opponent or opening" value="${esc(state.gamesQuery)}" style="flex:1;min-width:180px">
        <select id="gameResult">${[["all", "All results"], ["win", "Wins"], ["draw", "Draws"], ["loss", "Losses"]].map(([v, l]) => `<option value="${v}" ${state.gamesResult === v ? "selected" : ""}>${l}</option>`).join("")}</select>
        <span class="muted small">${list.length.toLocaleString()} games</span>
      </div>
      <div class="table-wrap"><table>
        <thead><tr><th>Date</th><th>Opponent</th><th>Result</th><th>Opening</th><th class="num">Moves</th><th class="num">Acc.</th><th></th></tr></thead>
        <tbody>${page.map((g) => `<tr>
          <td class="nowrap"><span data-tip="${fmtDate(new Date(g.end))} ${fmtTime(new Date(g.end))} · ${esc(CLASS_META[g.timeClass]?.label || g.timeClass)}${g.rated ? "" : " · casual"}">${fmtDate(new Date(g.end), false)}</span> <span class="muted small">${prettyTimeControl(g.timeControl)}</span></td>
          <td class="nowrap"><span class="dot ${g.color}" data-tip="Played ${g.color}"></span>${userLink(g.oppName)} <span class="muted small">${g.oppRating}</span></td>
          <td class="nowrap"><span class="result ${g.outcome}">${g.outcome === "win" ? "Won" : g.outcome === "loss" ? "Lost" : "Draw"}</span> <span class="muted small">${esc(g.how)}</span></td>
          <td><span class="ellipsis" style="max-width:220px" title="${esc(g.opening)}">${esc(g.opening)}</span></td>
          <td class="num">${g.moves || "—"}</td>
          <td class="num">${g.myAcc != null ? fmt1(g.myAcc) : "<span class='muted'>—</span>"}</td>
          <td class="num"><a href="${esc(g.url)}" target="_blank" rel="noopener">↗</a></td></tr>`).join("") || `<tr><td colspan="7" class="empty">No games match.</td></tr>`}</tbody>
      </table></div>
      <div class="pager">
        <button id="prevPage" ${state.gamesPage === 0 ? "disabled" : ""}>Newer</button>
        <span class="muted small">${state.gamesPage + 1} / ${pages}</span>
        <button id="nextPage" ${state.gamesPage >= pages - 1 ? "disabled" : ""}>Older</button>
      </div>
    </div>`;
}

// =====================================================================
// Events
// =====================================================================
function bindTab() {
  $$("#chartClassSeg button").forEach((b) => (b.onclick = () => { state.chartClass = b.dataset.v; renderTab(); }));
  $$("#openColorSeg button").forEach((b) => (b.onclick = () => { state.openColor = b.dataset.v; state.exColor = b.dataset.v; state.openSel = null; state.openLine = null; state.exPath = []; renderTab(); }));
  $$("tr[data-open]").forEach((tr) => (tr.onclick = (e) => {
    const exp = e.target.closest("[data-expand]");
    if (exp) {
      const key = state.openColor + exp.dataset.expand;
      state.openExpanded.has(key) ? state.openExpanded.delete(key) : state.openExpanded.add(key);
    } else if (state.openSel !== tr.dataset.open) { state.openSel = tr.dataset.open; state.openLine = null; }
    renderTab();
  }));
  $$("[data-step]").forEach((b) => (b.onclick = () => { state.openStep = +b.dataset.step; renderTab(); }));
  $$("[data-line]").forEach((li) => (li.onclick = () => {
    const rows = analyse(filteredGames()).openings[state.openColor].find((r) => r.name === state.openSel);
    const lines = [...groupBy(rows.list.filter((g) => g.plies.length >= 8), (g) => g.plies.slice(0, 8).join(" ")).entries()].sort((x, y) => y[1].length - x[1].length);
    state.openLine = lines[+li.dataset.line][0].split(" ");
    state.openStep = state.openLine.length;
    renderTab();
  }));
  $$("th[data-sort]").forEach((th) => (th.onclick = () => { state.oppSort = th.dataset.sort; renderTab(); }));
  const gs = $("#gameSearch");
  if (gs) {
    let t;
    gs.oninput = () => {
      clearTimeout(t);
      t = setTimeout(() => {
        state.gamesQuery = gs.value; state.gamesPage = 0; renderTab();
        const el = $("#gameSearch"); el.focus(); el.setSelectionRange(el.value.length, el.value.length);
      }, 250);
    };
    $("#gameResult").onchange = (e) => { state.gamesResult = e.target.value; state.gamesPage = 0; renderTab(); };
    $("#prevPage").onclick = () => { state.gamesPage--; renderTab(); };
    $("#nextPage").onclick = () => { state.gamesPage++; renderTab(); };
  }
}

for (const id of ["#heroSearch", "#topSearch"]) {
  $(id).addEventListener("submit", (e) => {
    e.preventDefault();
    const input = e.target.querySelector("input");
    go(input.value);
    input.value = "";
    input.blur();
  });
}
document.addEventListener("click", (e) => {
  // dropdowns: toggle the clicked one, close the rest
  const ddBtn = e.target.closest(".dd-btn");
  $$(".dropdown.open").forEach((d) => { if (!ddBtn || d !== ddBtn.parentElement) d.classList.remove("open"); });
  if (ddBtn) { ddBtn.parentElement.classList.toggle("open"); return; }

  // move explorer (delegated so it keeps working inside full screen)
  const exMove = e.target.closest("#explorerCard [data-move]");
  if (exMove) { state.exPath = [...state.exPath, exMove.dataset.move]; renderExplorer(); return; }
  const exBack = e.target.closest("#explorerCard [data-ex]");
  if (exBack) { state.exPath = state.exPath.slice(0, +exBack.dataset.ex); renderExplorer(); return; }
  const exCol = e.target.closest("[data-excolor]");
  if (exCol) { if (state.exColor !== exCol.dataset.excolor) { state.exColor = exCol.dataset.excolor; state.exPath = []; renderExplorer(); } return; }
  if (e.target.closest("#exFullscreen")) { setExplorerFull(!state.exFull); return; }

  const goto = e.target.closest("[data-goto]");
  if (goto) { state.tab = goto.dataset.goto; renderReport(); window.scrollTo({ top: $(".toolbar-row").offsetTop - 10, behavior: "smooth" }); return; }
  const sq = e.target.closest("#twinBoard [data-sq]");
  if (sq) { twinClick(sq.dataset.sq); return; }
  const tn = e.target.closest("[data-twin-new]");
  if (tn) {
    const v = tn.dataset.twinNew;
    newTwinGame(v === "r" ? (Math.random() < 0.5 ? "w" : "b") : v);
    renderTwin();
    return;
  }
  if (e.target.closest("#twinUndo") && state.twin && !state.twin.thinking) {
    const t = state.twin;
    t.chess.undo();
    if (t.chess.turn() !== t.userColor) t.chess.undo();
    t.selected = null; t.info = null;
    t.inBook = true; t.bookMoves = Math.min(t.bookMoves, t.chess.history().length);
    renderTwin();
    if (t.chess.turn() !== t.userColor) setTimeout(twinPlay, 300);
    return;
  }
  const chip = e.target.closest("[data-user]");
  if (chip) { go(chip.dataset.user); return; }
  const link = e.target.closest("[data-go]");
  if (link && !e.metaKey && !e.ctrlKey) { e.preventDefault(); go(link.dataset.go); return; }
  const home = e.target.closest("[data-home]");
  if (home) { e.preventDefault(); history.pushState({}, "", "/"); route(); }
});
$("#periodSel").addEventListener("change", async (e) => {
  state.period = e.target.value;
  state.gamesPage = 0;
  state.twin = null;
  if (archivesForPeriod().some((u) => !state.months.has(u))) {
    const token = ++state.loadToken;
    show("loading");
    try { await ensureGames(token); } catch (err) { showError("Something went wrong", err.message); return; }
    if (token !== state.loadToken) return;
    show("report");
  }
  renderReport();
});
$("#classSel").addEventListener("change", (e) => { state.tclass = e.target.value; state.gamesPage = 0; state.twin = null; renderReport(); });
$("#ratedSel").addEventListener("change", (e) => { state.rated = e.target.value; state.gamesPage = 0; renderReport(); });
$("#tabs").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  state.tab = b.dataset.tab;
  if (state.exFull) setExplorerFull(false);
  renderReport();
});
window.addEventListener("popstate", route);
/** Full screen = the explorer fills the window; also asks the browser for real full screen where allowed. */
function setExplorerFull(on) {
  state.exFull = on;
  document.body.classList.toggle("no-scroll", on);
  const card = $("#explorerCard");
  if (card) card.classList.toggle("fs", on);
  if (on && document.fullscreenEnabled && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
  if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  renderExplorer();
}
document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && state.exFull) setExplorerFull(false); });
document.addEventListener("keydown", (e) => {
  if (!$("#explorerCard") || state.tab !== "openings" || /input|select|textarea/i.test(e.target.tagName)) return;
  if (e.key === "Escape" && state.exFull) { setExplorerFull(false); return; }
  if (e.key === "ArrowLeft" && state.exPath.length) { state.exPath = state.exPath.slice(0, -1); renderExplorer(); e.preventDefault(); }
  if (e.key === "ArrowRight") { const btn = $("#explorerCard .board-controls [data-move]"); if (btn) { btn.click(); e.preventDefault(); } }
});

renderRecent();
route();
