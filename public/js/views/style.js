/* ChessReview — Style tab. */
"use strict";

// ----------------------------------------------------------- style
function tabStyle(a) {
  const hourBuckets = a.hours.map((h, i) => ({ ...h, label: hh(i), short: String(i) }));
  // one win % scale for both hour charts, so a colour means the same range in each
  const winSc = winScale([...a.heat.flat(), ...hourBuckets]);
  const sorters = { n: (x, y) => y.n - x.n, score: (x, y) => y.score - x.score || y.n - x.n, rating: (x, y) => y.rating - x.rating, last: (x, y) => y.last - x.last };
  const opps = a.opponents.slice().sort(sorters[state.oppSort]).slice(0, 15);
  const th = (k, label) => `<th class="sortable num" data-sort="${k}">${label}${state.oppSort === k ? " ↓" : ""}</th>`;
  return `
    <div class="card"><h3>When they play <span class="muted">· win % by hour, your local time</span></h3>${heatmap(a.heat, winSc)}</div>
    <div class="grid g2">
      <div class="card"><h3>Score by hour <span class="muted">· height = games, colour = win %</span></h3>${columns(hourBuckets, { labelEvery: 3, winColors: winSc })}</div>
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
