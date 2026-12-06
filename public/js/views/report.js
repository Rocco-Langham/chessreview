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
  // games finished today (local time), whatever the filters say
  const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
  const today = [];
  for (const list of state.months.values()) for (const g of list) if (g.end >= midnight.getTime()) today.push(g);
  if (state.months.size) {
    const t = wdl(today);
    const byClass = CLASSES.map((c) => [c, today.filter((g) => g.timeClass === c).length]).filter(([, n]) => n);
    const tip = today.length ? byClass.map(([c, n]) => `${CLASS_META[c].label}: ${n}`).join(" · ") : "No games yet today";
    ratings.unshift(`<div class="rating rating-today" data-tip="${esc(tip)}"><div class="label">Games today</div><div class="value">${today.length}</div><div class="sub">${today.length ? `<span class="win">${t.w}W</span> · ${t.d}D · <span class="loss">${t.l}L</span>` : "none yet"}</div></div>`);
  }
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
          <button id="copyLink" title="Includes the tab and filters you're looking at">Copy link to this review</button>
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
  if (games.length) html += { overview: tabOverview, openings: tabOpenings, plan: tabPlan, twin: tabTwin, style: tabStyle, games: tabGames, compare: tabCompare }[state.tab](a);
  $("#tabBody").innerHTML = html;
  after.forEach((f) => f());
  after.length = 0;
  bindTab();
  syncUrl();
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
