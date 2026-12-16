/* ChessReview — stats in the walnut header band (like the Opening trainer's header).
   Shows on a player's review only: who, their main rating, and the numbers for the current filters. */

function renderTopStats(a) {
  const el = $("#topStats");
  if (!el) return;
  const p = state.profile;
  if (!p) { el.hidden = true; return; }
  // main rating: the time control picked in the filters, else the one they play most
  const counts = {};
  for (const g of a.games) counts[g.timeClass] = (counts[g.timeClass] || 0) + 1;
  const main = state.tclass !== "all" ? state.tclass : Object.keys(counts).sort((x, y) => counts[y] - counts[x])[0];
  const st = main && state.stats && state.stats["chess_" + main];
  const since = todayStart();
  const today = allLoadedGames().filter((g) => g.end >= since && (state.tclass === "all" || g.timeClass === state.tclass));
  const t = wdl(today);
  const cell = (label, value, cls = "") => `<div class="ts-cell"><span class="ts-label">${label}</span><span class="ts-value ${cls}">${value}</span></div>`;
  el.innerHTML = `
    <div class="ts-cell ts-who"><span class="ts-label">Reviewing</span><span class="ts-value">${esc(p.username)}</span></div>
    ${st && st.last ? cell(esc(CLASS_META[main]?.label || main), st.last.rating) : ""}
    ${cell("Games", fmt(a.n))}
    ${a.n ? cell("Score", Math.round(a.score) + "%", a.score >= 50 ? "ts-good" : "") : ""}
    ${cell("Today", today.length ? `${today.length} <small>${t.w}–${t.d}–${t.l}</small>` : "0")}`;
  el.hidden = false;
}
