/* ChessReview — Profile header, tab switching and the Overview tab. */
"use strict";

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
    p.joined ? `Joined ${fmtDate(new Date(p.joined * 1000))}` : null,
    p.last_online && !online ? `Last online ${timeAgo(p.last_online * 1000)}` : null,
    p.followers ? `${p.followers.toLocaleString()} followers` : null,
  ].filter(Boolean).map(esc);
  // country flag (chess.com codes like XE/XS/XW are England/Scotland/Wales; other X* codes have no flag)
  const cc = p.country ? p.country.split("/").pop().toUpperCase() : "";
  const flagCode = { XE: "gb-eng", XS: "gb-sct", XW: "gb-wls" }[cc] || (/^[A-Z]{2}$/.test(cc) && cc[0] !== "X" ? cc.toLowerCase() : "");
  const flag = flagCode ? `<img class="flag" src="https://flagcdn.com/w40/${flagCode}.png" alt="${esc(p.countryName || cc)}" title="${esc(p.countryName || cc)}" loading="lazy">` : "";
  const ratings = [];
  const add = (key, label) => {
    const st = s[key];
    if (!st || !st.last) return;
    const col = CLASS_META[key.replace("chess_", "")]?.color || "var(--muted)";
    ratings.push(`<div class="rating" style="--c:${col}"><div class="label">${label}</div><div class="value">${st.last.rating}</div><div class="sub">best ${st.best ? st.best.rating : "—"}</div></div>`);
  };
  add("chess_bullet", "Bullet"); add("chess_blitz", "Blitz"); add("chess_rapid", "Rapid"); add("chess_daily", "Daily");
  // games finished today (live — see today.js)
  const todayTile = todayTileHtml();
  // all-time rated game count, from chess.com's records for each time control
  const recs = Object.entries(s).filter(([k, v]) => k.startsWith("chess") && v && v.record).map(([k, v]) => {
    const r = v.record, n = (r.win || 0) + (r.loss || 0) + (r.draw || 0);
    const label = CLASS_META[k.replace("chess_", "")]?.label || k.replace("chess960_", "Chess960 ").replace("_", " ");
    return { label, n, w: r.win || 0, d: r.draw || 0, l: r.loss || 0 };
  }).filter((r) => r.n);
  if (recs.length) {
    const tot = { n: sum(recs, (r) => r.n), w: sum(recs, (r) => r.w), d: sum(recs, (r) => r.d), l: sum(recs, (r) => r.l) };
    const tip = recs.sort((x, y) => y.n - x.n).map((r) => `${r.label}: ${r.n.toLocaleString()}`).join("\n") + "\n\nRated games, all time";
    ratings.unshift(`<div class="rating rating-total" data-tip="${esc(tip)}"><div class="label">Games played</div><div class="value">${tot.n.toLocaleString()}</div><div class="sub"><span class="win">${tot.w.toLocaleString()}W</span> · ${tot.d.toLocaleString()}D · <span class="loss">${tot.l.toLocaleString()}L</span></div></div>`);
  }
  if (s.tactics && s.tactics.highest) ratings.push(`<div class="rating"><div class="label">Puzzles</div><div class="value">${s.tactics.highest.rating}</div><div class="sub">highest</div></div>`);
  if (s.fide) ratings.push(`<div class="rating"><div class="label">FIDE</div><div class="value">${s.fide}</div><div class="sub">&nbsp;</div></div>`);

  $("#profile").innerHTML = `
    <div class="profile-top">
      ${p.avatar ? `<img class="avatar" src="${esc(p.avatar)}" alt="">` : `<div class="avatar">♟</div>`}
      ${todayTile}
    </div>
    <div class="profile-main">
      <div class="profile-name">
        ${p.title ? `<span class="title-badge">${esc(p.title)}</span>` : ""}
        <h2>${esc(p.username)}</h2>
        ${flag}
        ${online ? `<span class="tag online">● online</span>` : ""}
        ${isMe() ? `<span class="tag me-tag">★ You</span>` : ""}
        ${closed ? `<span class="tag closed">account closed</span>` : ""}
      </div>
      <div class="profile-meta">${meta.map((m) => `<div>${m}</div>`).join("")}</div>
    </div>
    <div class="profile-actions">
      <button class="btn btn-play" data-goto="twin">♞ Play their twin</button>
      <div class="dropdown">
        <button class="btn btn-ghost dd-btn">More ▾</button>
        <div class="dd-menu right">
          <a href="${esc(p.url)}" target="_blank" rel="noopener">Profile on chess.com ↗</a>
          <button id="refreshData">Reload latest games</button>
          ${isMe() ? `<button data-me-set="0">✕ This isn't me</button>` : `<button data-me-set="1">⭐ This is me</button>`}
        </div>
      </div>
    </div>
    ${ratings.length ? `<div class="ratings">${ratings.join("")}</div>` : ""}`;
  $("#refreshData").onclick = reloadLatest;
}

function renderReport() {
  renderProfile();
  renderMe();
  $("#periodSel").value = state.period;
  $("#classSel").value = state.tclass;
  $("#ratedSel").value = state.rated;
  $$("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === state.tab));
  moveTabPill(!$("#report").classList.contains("hidden"));
  const onTab = $(`#tabs button[data-tab="${state.tab}"]`);
  $("#pageTitle").textContent = onTab ? onTab.textContent.trim() : "Play their twin";
  renderTab();
}

/** The filters tab: lives in the top box on Overview, next to the page title elsewhere. */
function placeFilters() {
  const fm = $("#filterMenu");
  if (!fm) return;
  const periods = { 1: "Last month", 3: "Last 3 months", 6: "Last 6 months", 12: "Last year", all: "All time" };
  const summary = [periods[state.period], state.tclass === "all" ? "All" : CLASS_META[state.tclass].label, state.rated === "all" ? "All games" : "Rated"].join(" · ");
  const sumEl = $("#filterSummary");
  if (sumEl.textContent !== summary) {
    const had = sumEl.textContent;
    sumEl.textContent = summary;
    if (had) { sumEl.classList.remove("changed"); void sumEl.offsetWidth; sumEl.classList.add("changed"); }
  }
  const host = state.tab === "overview" ? $("#tabBody .card.stats") : null;
  fm.hidden = state.tab === "wrapped"; // Wrapped always covers the whole year
  if (host) { host.classList.add("has-filters"); host.appendChild(fm); }
  else $("#reportToolbar").appendChild(fm);
}

function renderTab() {
  $("#reportToolbar").appendChild($("#filterMenu")); // keep it safe while the tab is redrawn
  const games = filteredGames();
  const a = analyse(games);
  after.length = 0;
  let html = "";
  if (!state.archives.length) html = `<div class="notice">This player hasn't played any games yet.</div>`;
  else if (!games.length) html = noGamesHtml();
  if (games.length) html += { overview: tabOverview, openings: tabOpenings, plan: tabPlan, twin: tabTwin, style: tabStyle, games: tabGames, compare: tabCompare, improve: tabImprove, wrapped: tabWrapped }[state.tab](a);
  // entrance animation only when the view really changes (new player, tab or filters),
  // not on every click inside a tab or on the quiet 15-second refresh
  const tb = $("#tabBody");
  const animKey = [state.user, state.tab, state.period, state.tclass, state.rated].join("|");
  const animate = !window.quietRender && animKey !== renderTab.lastKey;
  // same player and section, only the filters changed: refresh in place rather than enter anew
  const refilter = animate && renderTab.lastKey && animKey.split("|").slice(0, 2).join("|") === renderTab.lastKey.split("|").slice(0, 2).join("|");
  const oldNums = refilter || window.bgRefresh ? countValues(tb) : null;
  renderTab.lastKey = animKey;
  tb.classList.remove("enter", "refilter");
  tb.innerHTML = html;
  if (animate) { void tb.offsetWidth; tb.classList.add("enter"); if (refilter) tb.classList.add("refilter"); countUp(tb, oldNums); }
  else if (window.bgRefresh) countUp(tb, oldNums); // older games arrived: numbers glide to their new values
  after.forEach((f) => f());
  after.length = 0;
  placeFilters();
  bindTab();
  syncUrl();
  renderTopStats(a);
}

/** Empty filters: say which time control has nothing and offer the ones that do. */
function noGamesHtml() {
  const periods = { 1: "the last month", 3: "the last 3 months", 6: "the last 6 months", 12: "the last year", all: "any period" };
  const what = state.tclass === "all" ? "games" : `${CLASS_META[state.tclass].label.toLowerCase()} games`;
  const kind = state.rated === "all" ? "" : "rated ";
  const options = CLASSES.filter((c) => c !== state.tclass)
    .map((c) => ({ c, n: filteredGames(c).length }))
    .filter((o) => o.n)
    .sort((x, y) => y.n - x.n);
  const buttons = options.map((o) => `<button class="btn btn-ghost" data-set-class="${o.c}">${CLASS_META[o.c].label} <span class="muted">${o.n.toLocaleString()}</span></button>`);
  if (state.tclass !== "all" && options.length > 1) buttons.push(`<button class="btn btn-ghost" data-set-class="all">All time controls</button>`);
  const next = { 1: "3", 3: "6", 6: "12", 12: "all" }[state.period];
  const nextLabel = { 3: "Last 3 months", 6: "Last 6 months", 12: "Last year", all: "All time" }[next];
  return `<div class="empty-state">
    <h3>We have no ${kind}${what} for ${esc(state.profile.username)} in ${periods[state.period]}</h3>
    ${buttons.length
      ? `<p class="muted">Select a different time control:</p><div class="empty-actions">${buttons.join("")}</div>`
      : `<p class="muted">There are no ${kind}games at all in this period.</p>`}
    ${next ? `<p class="muted empty-more">Or look further back: <button class="link-btn" data-set-period="${next}">${nextLabel}</button></p>` : ""}
  </div>`;
}

const stat = (k, v, s = "", cls = "") => `<div class="stat"><div class="k">${k}</div><div class="v ${cls}">${v}</div><div class="s">${s}</div></div>`;

// ----------------------------------------------------------- overview
function tabOverview(a) {
  const insights = buildInsights(a);
  const classes = a.ratingChange.slice().sort((x, y) => y.n - x.n).map((rc) => rc.c);
  let cc = state.tclass !== "all" ? state.tclass : state.chartClass;
  if (!classes.includes(cc)) cc = classes[0];
  // range buttons on the graph: the last day, week or month of the selected period
  const ranges = [["1d", "1 day", DAY], ["7d", "7 days", 7 * DAY], ...(state.period !== "1" ? [["30d", "30 days", 30 * DAY]] : []), ["all", "All", 0]];
  const range = ranges.find((r) => r[0] === state.chartRange) || ranges[ranges.length - 1];
  const since = range[2] ? Date.now() - range[2] : 0;
  const allPts = cc ? a.games.filter((g) => g.timeClass === cc && g.rated).map((g) => ({ x: g.end, y: g.myRating, label: `${g.outcome} vs ${g.oppName}` })) : [];
  const pts = allPts.filter((p) => p.x >= since);
  let rc = a.ratingChange.find((r) => r.c === cc);
  if (rc && range[2]) rc = pts.length ? { from: pts[0].y, to: pts[pts.length - 1].y, peak: Math.max(...pts.map((p) => p.y)) } : null;
  const series = cc && { color: CLASS_META[cc].color, points: pts };
  const emptyMsg = range[2] && allPts.length ? `No rated ${CLASS_META[cc].label.toLowerCase()} games in the last ${range[1]}.` : undefined;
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
        <div class="chart-ctrls">
          ${state.tclass === "all" && classes.length > 1 ? `<div class="seg" id="chartClassSeg">${classes.map((c) => `<button data-v="${c}" class="${c === cc ? "on" : ""}">${CLASS_META[c].label}</button>`).join("")}</div>` : ""}
          <div class="seg" id="chartRangeSeg">${ranges.map(([k, label]) => `<button data-v="${k}" class="${k === range[0] ? "on" : ""}">${label}</button>`).join("")}</div>
        </div>
      </div>
      ${lineChart(series, { empty: emptyMsg })}
    </div>

    <div class="grid g2">
      <div class="card"><h3>Summary</h3>${insights.length ? `<ul class="list">${insights.map((t) => `<li>${t}</li>`).join("")}</ul>` : `<div class="empty">Not enough games for insights.</div>`}</div>
      <div class="card"><h3>Results</h3>
        ${scoreRows([{ label: "Overall", ...a }, { label: "As White", ...a.white }, { label: "As Black", ...a.black }, ...a.byClass], { labelWidth: 80 })}
        <div class="legend"><span><i style="background:var(--win)"></i>Win</span><span><i style="background:var(--draw)"></i>Draw</span><span><i style="background:var(--loss)"></i>Loss</span></div>
      </div>
    </div>`;
}
