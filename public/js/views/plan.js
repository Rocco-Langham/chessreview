/* ChessReview — "How to beat them" tab. */
"use strict";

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
