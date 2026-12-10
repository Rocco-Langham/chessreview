/* ChessReview — Head-to-head: compare the reviewed player with anyone else. */
"use strict";

// state.h2h = { user, profile, stats, archives, months: Map, loading, progress, error, token }

function periodArchives(archives) {
  if (state.period === "all") return archives;
  const now = new Date();
  const cutoff = new Date(now.getFullYear(), now.getMonth() - Number(state.period), 1);
  const cutKey = cutoff.getFullYear() * 100 + cutoff.getMonth() + 1;
  return archives.filter((u) => {
    const m = u.match(/(\d{4})\/(\d{2})$/);
    return m && +m[1] * 100 + +m[2] >= cutKey;
  });
}

function h2hGames() {
  const h = state.h2h;
  const list = [];
  for (const u of periodArchives(h.archives)) { const g = h.months.get(u); if (g) list.push(...g); }
  let since = 0;
  if (state.period !== "all") {
    const now = new Date();
    since = new Date(now.getFullYear(), now.getMonth() - Number(state.period), now.getDate()).getTime();
  }
  return list
    .filter((g) => g.end >= since && (state.tclass === "all" || g.timeClass === state.tclass) && (state.rated === "all" || g.rated))
    .sort((a, b) => a.end - b.end);
}

async function loadCompare(name) {
  name = name.trim().toLowerCase();
  if (!name) return;
  if (name === state.user) { state.h2h = { user: name, error: "Pick someone other than the player you're reviewing." }; renderTab(); return; }
  const token = {};
  const keep = state.h2h && state.h2h.user === name && state.h2h.profile ? state.h2h : null;
  state.h2h = keep || { user: name, months: new Map(), archives: [] };
  Object.assign(state.h2h, { token, loading: true, progress: 0, error: null });
  renderTab();
  const h = state.h2h;
  const alive = () => state.h2h === h && h.token === token;
  try {
    if (!h.profile) {
      const [profile, stats, archives] = await Promise.all([
        api(`player/${name}`),
        api(`player/${name}/stats`).catch(() => ({})),
        api(`player/${name}/games/archives`).catch(() => ({ archives: [] })),
      ]);
      if (!alive()) return;
      Object.assign(h, { profile, stats, archives: archives.archives || [] });
    }
    const queue = periodArchives(h.archives).filter((u) => !h.months.has(u)).reverse();
    const total = queue.length;
    let done = 0;
    const worker = async () => {
      while (queue.length && alive()) {
        const url = queue.shift();
        h.months.set(url, await loadMonth(url, name));
        done++;
        h.progress = done / total;
        if (alive() && state.tab === "compare") { const bar = $("#h2hProgress"); if (bar) bar.style.width = `${Math.round(h.progress * 100)}%`; }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    if (!alive()) return;
    h.loading = false;
  } catch (err) {
    if (!alive()) return;
    h.loading = false;
    h.error = err.status === 404 ? `There's no chess.com account called "${name}".` : err.message || "Couldn't load that player.";
    if (err.status === 404) h.profile = null;
  }
  if (state.tab === "compare") renderTab();
}

// ---------------------------------------------------------------- view
function tabCompare(a) {
  const h = state.h2h;
  // suggest the people they play most
  const regulars = a.opponents.slice().sort((x, y) => y.n - x.n).slice(0, 8);
  const picker = `
    <div class="card">
      <h3 style="margin-top:0">Head-to-head</h3>
      <p class="muted small" style="margin-top:-4px">Compare <b>${esc(state.profile.username)}</b> with any other chess.com player — side-by-side stats for the same period and filters, plus every game they've played each other.</p>
      <form class="h2h-form" data-h2h-form>
        <input name="u" placeholder="Another chess.com username" autocomplete="off" spellcheck="false" value="${h && !h.error ? esc(h.user) : ""}">
        <button class="btn btn-play" type="submit">Compare</button>
      </form>
      ${regulars.length ? `<div class="chips" style="margin-top:10px"><span class="muted small">Plays most often:</span> ${regulars.map((o) => `<button class="chip" data-h2h="${esc(o.name)}">${esc(o.name)} <span class="muted">${o.n}</span></button>`).join("")}</div>` : ""}
    </div>`;
  if (!h) return picker;
  if (h.error) return picker + `<div class="notice">${esc(h.error)}</div>`;
  if (h.loading) {
    // if the period changed and we only need a few months, still show a bar
    return picker + `<div class="card"><div class="label-eyebrow">Loading ${esc(h.user)}…</div><div class="progress" style="width:100%;margin:12px 0 4px"><div id="h2hProgress" style="width:${Math.round((h.progress || 0) * 100)}%"></div></div></div>`;
  }
  // a filter change may need more months for the other player
  if (periodArchives(h.archives).some((u) => !h.months.has(u))) { setTimeout(() => loadCompare(h.user), 0); return picker; }

  const b = analyse(h2hGames());
  const me = state.profile, them = h.profile;
  const mine = a.games.filter((g) => g.oppName.toLowerCase() === h.user);
  const mutual = wdl(mine);

  // ---- ratings
  const ratingRow = (c) => {
    const x = state.stats?.[`chess_${c}`], y = h.stats?.[`chess_${c}`];
    if (!x && !y) return "";
    return cmpRow(CLASS_META[c].label, x?.last?.rating, y?.last?.rating, fmt, `best ${fmt(x?.best?.rating)}`, `best ${fmt(y?.best?.rating)}`);
  };
  const r = (o, k) => (o.n ? o[k] : null);
  // average games per day across the whole period (for "all time": since their first game)
  const perDay = (games) => {
    if (!games.length) return null;
    const now = Date.now(), DAY_MS = 86400000;
    let since;
    if (state.period === "all") since = games.reduce((m, g) => Math.min(m, g.end), Infinity);
    else { const d = new Date(); since = new Date(d.getFullYear(), d.getMonth() - Number(state.period), d.getDate()).getTime(); }
    return games.length / Math.max(1, (now - since) / DAY_MS);
  };
  const activeDays = (games) => new Set(games.map((g) => new Date(g.end).toDateString())).size;
  const perDayTxt = (v) => (v >= 10 ? Math.round(v) : v.toFixed(1));
  const topOpening = (rows) => rows.filter((x) => x.name !== "Unknown")[0];
  const ow = [topOpening(a.openings.white), topOpening(b.openings.white)];
  const ob = [topOpening(a.openings.black), topOpening(b.openings.black)];

  const head = (p, cls) => `
    <div class="h2h-who ${cls}">
      ${p.avatar ? `<img src="${esc(p.avatar)}" alt="">` : `<div class="ph">${esc(p.username[0].toUpperCase())}</div>`}
      <div><div class="h2h-name">${cls === "right" ? userLink(p.username) : esc(p.username)}</div><div class="muted small">${p.title ? `<span class="title">${esc(p.title)}</span> ` : ""}${p.name ? esc(p.name) : ""}</div></div>
    </div>`;

  return picker + `
    <div class="card">
      <div class="h2h-head">${head(me, "left")}<div class="h2h-vs">vs</div>${head(them, "right")}</div>
      <div class="h2h-table">
        <div class="h2h-sec">Ratings now</div>
        ${CLASSES.map(ratingRow).join("")}
        <div class="h2h-sec">This period · ${periodLabel()}${state.tclass !== "all" ? ` · ${CLASS_META[state.tclass].label}` : ""}</div>
        ${cmpRow("Games played", a.n, b.n, fmt, "", "", "none")}
        ${cmpRow("Games per day", perDay(a.games), perDay(b.games), perDayTxt, a.n ? `played on ${activeDays(a.games)} days` : "", b.n ? `played on ${activeDays(b.games)} days` : "", "none")}
        ${cmpRow("Score", r(a, "score"), r(b, "score"), (v) => `${Math.round(v)}%`)}
        ${cmpRow("Performance rating", a.perf, b.perf, fmt)}
        ${cmpRow("Score as White", r(a.white, "score"), r(b.white, "score"), (v) => `${Math.round(v)}%`)}
        ${cmpRow("Score as Black", r(a.black, "score"), r(b.black, "score"), (v) => `${Math.round(v)}%`)}
        ${cmpRow("Avg accuracy", a.avgAcc, b.avgAcc, fmt1, a.accCount ? `${a.accCount} games` : "", b.accCount ? `${b.accCount} games` : "")}
        ${cmpRow("Avg opponent", a.avgOpp, b.avgOpp, fmt, "", "", "none")}
        ${cmpRow("Longest win streak", a.longestWin, b.longestWin, fmt)}
        ${cmpRow("Score after a loss", r(a.afterLoss, "score"), r(b.afterLoss, "score"), (v) => `${Math.round(v)}%`)}
        ${cmpRow("Losses on time", a.l ? pct(a.howCount(a.lossHow, "Time"), a.l) : null, b.l ? pct(b.howCount(b.lossHow, "Time"), b.l) : null, (v) => `${v}%`, "", "", "low")}
        ${cmpRow("Avg game length", a.avgMoves, b.avgMoves, (v) => `${Math.round(v)} moves`, "", "", "none")}
        <div class="h2h-sec">Favourite openings</div>
        ${txtRow("As White", ow[0], ow[1])}
        ${txtRow("As Black", ob[0], ob[1])}
      </div>
    </div>
    <div class="card">
      <h3 style="margin-top:0">Games against each other <span class="muted small">· ${periodLabel()}</span></h3>
      ${mutual.n ? `
        <div class="h2h-record">
          <div><div class="v win">${mutual.w}</div><div class="muted small">${esc(me.username)} wins</div></div>
          <div><div class="v draw">${mutual.d}</div><div class="muted small">draws</div></div>
          <div><div class="v loss">${mutual.l}</div><div class="muted small">${esc(them.username)} wins</div></div>
        </div>
        ${wdlBar(mutual)}
        <p class="muted small" style="margin:10px 0 6px">Click a game to replay it.</p>
        <ul class="list">${mine.slice().reverse().slice(0, 30).map((g) => `
          <li class="game-li" data-view-game="${esc(g.url)}">
            <span class="dot ${g.color}" data-tip="${esc(me.username)} had ${g.color}"></span>
            <span class="result ${g.outcome}">${g.outcome === "win" ? "Won" : g.outcome === "loss" ? "Lost" : "Draw"}</span>
            <span class="muted small">${esc(g.how.toLowerCase())}</span>
            <span class="ell">${esc(g.opening)}</span>
            <span class="muted small nowrap" style="margin-left:auto">${prettyTimeControl(g.timeControl)} · ${fmtDate(new Date(g.end))}</span>
          </li>`).join("")}</ul>`
        : `<p class="muted">They haven't played each other in this period${state.tclass !== "all" ? " at this time control" : ""}. Try "All time" in the period filter.</p>`}
    </div>`;
}

function periodLabel() {
  return { 1: "last month", 3: "last 3 months", 6: "last 6 months", 12: "last year", all: "all time" }[state.period];
}

/** One comparison row. better: "high" (bigger wins), "low", or "none". */
function cmpRow(label, x, y, f, sx = "", sy = "", better = "high") {
  let cx = "", cy = "";
  if (better !== "none" && x != null && y != null && Math.round(x * 10) !== Math.round(y * 10)) {
    const xWins = better === "high" ? x > y : x < y;
    cx = xWins ? "lead" : ""; cy = xWins ? "" : "lead";
  }
  const v = (n) => (n == null || Number.isNaN(n) ? "—" : f(n));
  return `<div class="h2h-row">
    <div class="h2h-l ${cx}"><span>${v(x)}</span>${sx ? `<small>${sx}</small>` : ""}</div>
    <div class="h2h-k">${label}</div>
    <div class="h2h-r ${cy}"><span>${v(y)}</span>${sy ? `<small>${sy}</small>` : ""}</div>
  </div>`;
}
function txtRow(label, x, y) {
  const t = (o) => (o ? `<span class="h2h-op">${esc(o.name)}</span><small>${o.n} games · ${Math.round(o.score)}%</small>` : "<span>—</span>");
  return `<div class="h2h-row"><div class="h2h-l">${t(x)}</div><div class="h2h-k">${label}</div><div class="h2h-r">${t(y)}</div></div>`;
}

document.addEventListener("submit", (e) => {
  const f = e.target.closest("[data-h2h-form]");
  if (!f) return;
  e.preventDefault();
  loadCompare(f.elements.u.value);
});
document.addEventListener("click", (e) => {
  const c = e.target.closest("[data-h2h]");
  if (c) loadCompare(c.dataset.h2h);
});
