/* ChessReview — Games tab. */
"use strict";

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
        <tbody>${page.map((g) => `<tr class="click" data-view-game="${esc(g.url)}" title="Click to replay this game">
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
