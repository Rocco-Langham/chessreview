/* ChessReview — "How you can improve": shown on your own profile (see me.js).
 *
 * Looks for the places where you drop the most points, ranks them by roughly how many
 * game points each one cost you in this period, and turns the top ones into a plan.
 */
"use strict";

const expectedOf = (g) => 1 / (1 + 10 ** ((g.oppRating - g.myRating) / 400));
const pointsOf = (g) => (g.outcome === "win" ? 1 : g.outcome === "draw" ? 0.5 : 0);

/** Short name for what to practise, e.g. "Endgames". */
const PRACTICE_TOPICS = {
  clock: "Time management", tilt: "Playing after a loss", session: "Shorter sessions", hour: "Playing at your best time",
  weaker: "Games against lower-rated players", colourWhite: "Your White games", colourBlack: "Your Black games",
  early: "Opening safety", blunders: "Blunder checks", endgame: "Endgames",
};
function practiceTopic(f) {
  if (f.topic) return f.topic;
  if (f.key === "colour") return f.icon === "♔" ? PRACTICE_TOPICS.colourWhite : PRACTICE_TOPICS.colourBlack;
  return PRACTICE_TOPICS[f.key] || f.title;
}

function buildImprove(a) {
  const games = a.games;
  const n = games.length;
  const minN = Math.max(5, Math.round(n * 0.03));
  const focus = [], strengths = [];
  const r = (x) => Math.round(x);

  // ---- Openings that cost you points (per colour)
  for (const [col, rows, all] of [["White", a.openings.white, a.white], ["Black", a.openings.black, a.black]]) {
    const q = rows.filter((x) => x.n >= minN && x.name !== "Unknown");
    if (!q.length || !all.n) continue;
    const bad = q.filter((x) => x.score <= all.score - 8).map((x) => ({ ...x, cost: (x.n * (all.score - x.score)) / 100 })).sort((x, y) => y.cost - x.cost)[0];
    const best = q.filter((x) => x !== bad).sort((x, y) => y.score - x.score)[0];
    if (bad) focus.push({
      key: "open" + col, icon: "♟", cost: bad.cost, n: bad.n, topic: `The ${bad.name} as ${col}`,
      title: `Fix your results in the ${bad.name} as ${col}`,
      text: `You score <b class="loss">${r(bad.score)}%</b> in it over ${bad.n} games, against ${r(all.score)}% in your other ${col} games.`,
      todo: [
        `Open it in the move explorer and find the move where your results drop.`,
        best && best.score >= all.score ? `Or steer towards the <b>${esc(best.name)}</b>, where you score ${r(best.score)}% (${best.n} games).` : `Learn the first 8–10 moves of its main line properly.`,
      ],
      action: `<button class="btn btn-ghost" data-improve-open="${col.toLowerCase()}|${esc(bad.name)}">Open in explorer →</button>`,
    });
    if (best && best.score >= all.score + 8) strengths.push(`Your <b>${esc(best.name)}</b> as ${col}: ${r(best.score)}% over ${best.n} games.`);
  }

  // ---- The clock
  const timeLoss = a.howCount(a.lossHow, "Time");
  if (a.l >= 8 && timeLoss / a.l >= 0.15) {
    const byClass = CLASSES.map((c) => [c, games.filter((g) => g.outcome === "loss" && g.how === "Time" && g.timeClass === c).length]).sort((x, y) => y[1] - x[1])[0];
    focus.push({
      key: "clock", icon: "⏱", cost: timeLoss * 0.5, n: a.l,
      title: "Stop losing on time",
      text: `<b class="loss">${pct(timeLoss, a.l)}%</b> of your losses (${timeLoss} games) were on time${byClass[1] ? `, mostly in ${CLASS_META[byClass[0]].label.toLowerCase()}` : ""}.`,
      todo: [
        `Play your opening moves quickly — save your thinking for the middlegame.`,
        `When you're under 30 seconds, make safe, simple moves instead of the best ones.`,
        `Try time controls with increment (e.g. 3+2 instead of 3+0).`,
      ],
    });
  }
  const timeWin = a.howCount(a.winHow, "Time");
  if (a.w >= 8 && timeWin / a.w >= 0.2) strengths.push(`You use the clock well: ${pct(timeWin, a.w)}% of your wins come on time.`);

  // ---- Tilt
  if (a.afterLoss.n >= 10 && a.afterLoss.score <= a.score - 4) {
    const gap = a.score - a.afterLoss.score;
    focus.push({
      key: "tilt", icon: "🧊", cost: (a.afterLoss.n * gap) / 100, n: a.afterLoss.n,
      title: "Take a break after a loss",
      text: `In the game straight after a loss you score <b class="loss">${r(a.afterLoss.score)}%</b>, against ${r(a.score)}% overall. You're tilting.`,
      todo: [`After a loss, stand up for five minutes before the next game.`, `Stop for the day after two losses in a row.`],
    });
  } else if (a.afterLoss.n >= 10 && a.afterLoss.score >= a.score) strengths.push(`You bounce back well — ${r(a.afterLoss.score)}% in the game after a loss.`);

  // ---- Long sessions
  const early = [], late = [];
  let pos = 0;
  games.forEach((g, i) => {
    pos = i && g.end - games[i - 1].end < 30 * 60000 ? pos + 1 : 0;
    if (pos <= 2) early.push(g);
    if (pos >= 6) late.push(g);
  });
  const e = wdl(early), l = wdl(late);
  if (late.length >= 15 && e.n && l.score <= e.score - 6) focus.push({
    key: "session", icon: "🔋", cost: (late.length * (e.score - l.score)) / 100, n: late.length,
    title: "Keep sessions shorter",
    text: `From the 7th game of a session you score <b class="loss">${r(l.score)}%</b>, against ${r(e.score)}% in your first three games.`,
    todo: [`Cap a session at about 6 games, then take a proper break.`],
  });

  // ---- Time of day
  const hrs = a.hours.map((h, i) => ({ i, ...h })).filter((h) => h.n >= Math.max(8, minN));
  if (hrs.length >= 4) {
    const worst = hrs.reduce((x, y) => (y.score < x.score ? y : x));
    const best = hrs.reduce((x, y) => (y.score > x.score ? y : x));
    if (a.score - worst.score >= 8) focus.push({
      key: "hour", icon: "🕒", cost: (worst.n * (a.score - worst.score)) / 100, n: worst.n,
      title: `Avoid playing around ${hh(worst.i)}`,
      text: `Between ${hh(worst.i)} and ${hh((worst.i + 1) % 24)} you score <b class="loss">${r(worst.score)}%</b> (${worst.n} games). Your best hour is ${hh(best.i)} at ${r(best.score)}%.`,
      todo: [`Play rated games at your better times, and keep the late ones casual.`],
    });
  }

  // ---- Dropping points to lower-rated players
  const weaker = games.filter((g) => g.oppRating && g.myRating - g.oppRating >= 50);
  if (weaker.length >= 15) {
    const gap = avg(weaker, expectedOf) - avg(weaker, pointsOf);
    if (gap >= 0.05) focus.push({
      key: "weaker", icon: "🎯", cost: weaker.length * gap, n: weaker.length,
      title: "Don't relax against lower-rated players",
      text: `Against players rated 50+ below you, you score <b class="loss">${r(avg(weaker, pointsOf) * 100)}%</b> — the ratings say you should get ${r(avg(weaker, expectedOf) * 100)}%.`,
      todo: [`Play these games as seriously as any other: no quick premoves or speculative attacks.`, `Check every capture and check your opponent has before you move.`],
    });
  }
  const stronger = games.filter((g) => g.oppRating && g.oppRating - g.myRating >= 50);
  if (stronger.length >= 15 && avg(stronger, pointsOf) - avg(stronger, expectedOf) >= 0.04) strengths.push(`You punch above your weight: ${r(avg(stronger, pointsOf) * 100)}% against stronger players, where ${r(avg(stronger, expectedOf) * 100)}% was expected.`);

  // ---- Colour gap
  if (a.white.n >= 15 && a.black.n >= 15 && Math.abs(a.white.score - a.black.score) >= 8) {
    const weakW = a.white.score < a.black.score;
    const weak = weakW ? a.white : a.black, strong = weakW ? a.black : a.white;
    focus.push({
      key: "colour", icon: weakW ? "♔" : "♚", cost: (weak.n * (strong.score - weak.score)) / 200, n: weak.n,
      title: `Work on your ${weakW ? "White" : "Black"} games`,
      text: `You score <b class="loss">${r(weak.score)}%</b> as ${weakW ? "White" : "Black"} but ${r(strong.score)}% as ${weakW ? "Black" : "White"}.`,
      todo: [`Spend your next opening study session on your ${weakW ? "White" : "Black"} repertoire.`],
    });
  }

  // ---- Losing early
  const shortLoss = games.filter((g) => g.outcome === "loss" && g.moves && g.moves <= 25);
  if (a.l >= 10 && shortLoss.length / a.l >= 0.25) {
    const fam = openingRows(shortLoss)[0];
    focus.push({
      key: "early", icon: "⚡", cost: shortLoss.length * 0.4, n: shortLoss.length, puzzle: "opening",
      title: "Stop losing in the opening",
      text: `<b class="loss">${pct(shortLoss.length, a.l)}%</b> of your losses (${shortLoss.length}) were over by move 25${fam && fam.name !== "Unknown" && fam.n >= 3 ? `, ${fam.n} of them in the ${esc(fam.name)}` : ""}.`,
      todo: [`Before each move, ask: what does their last move threaten?`, `Castle early and don't move the pawns in front of your king without a reason.`, `Do 10 minutes of tactics puzzles a day.`],
    });
  }

  // ---- Blunder games
  const acc = games.filter((g) => g.myAcc != null);
  const bad = acc.filter((g) => g.myAcc < 60);
  if (acc.length >= 20 && bad.length / acc.length >= 0.12) focus.push({
    key: "blunders", icon: "💥", cost: bad.length * 0.3, n: acc.length, puzzle: "hangingPiece",
    title: "Cut out the big blunders",
    text: `${pct(bad.length, acc.length)}% of your reviewed games (${bad.length}) had accuracy under 60%, and you scored ${r(wdl(bad).score)}% in them.`,
    todo: [`Use a "blunder check" before every move: is anything of mine hanging after this?`, `Open your worst games below: Stockfish marks where they went wrong.`, `Do 10 minutes of tactics puzzles a day to sharpen your eye for loose pieces.`],
  });
  if (a.avgAcc != null && acc.length >= 20 && bad.length / acc.length < 0.05) strengths.push(`Steady accuracy: only ${pct(bad.length, acc.length)}% of reviewed games under 60%.`);

  // ---- Long games / endgames
  const [short, , long] = a.lengthBuckets;
  if (long.n >= 15 && short.n >= 15 && long.score <= short.score - 8) focus.push({
    key: "endgame", icon: "♚", cost: (long.n * (short.score - long.score)) / 200, n: long.n, puzzle: "endgame",
    title: "Practise endgames",
    text: `In games over 40 moves you score <b class="loss">${r(long.score)}%</b>, against ${r(short.score)}% in short ones.`,
    todo: [`Learn the basic king-and-pawn and rook endgames, then practise them with 10 minutes of endgame puzzles a day.`, `When you're ahead, trade pieces (not pawns) to make winning easier.`],
  });
  else if (long.n >= 15 && short.n >= 15 && long.score >= short.score + 8) strengths.push(`Strong in long games: ${r(long.score)}% in games over 40 moves.`);

  // ---- Best time control
  const cls = a.byClass.filter((c) => c.n >= 20);
  if (cls.length >= 2) {
    const best = cls.reduce((x, y) => (y.score > x.score ? y : x));
    if (best.score >= a.score + 5) strengths.push(`${best.label} is your best time control: ${r(best.score)}% over ${best.n} games.`);
  }

  focus.sort((x, y) => y.cost - x.cost);

  // games worth reviewing: losses with the lowest accuracy, else losses to the lowest-rated players
  const losses = games.filter((g) => g.outcome === "loss");
  const review = (losses.some((g) => g.myAcc != null)
    ? losses.filter((g) => g.myAcc != null).sort((x, y) => x.myAcc - y.myAcc)
    : losses.slice().sort((x, y) => x.oppRating - x.myRating - (y.oppRating - y.myRating))
  ).slice(0, 6);

  return { focus, strengths: strengths.slice(0, 5), review };
}

function tabImprove(a) {
  const plan = buildImprove(a);
  const top = plan.focus.slice(0, 3);
  const rest = plan.focus.slice(3);
  const card = (f, i) => `
    <div class="card improve-card ${i === 0 ? "top" : ""}" style="--c:${TIP_COLORS[i % TIP_COLORS.length]}">
      <div class="improve-head">
        <span class="improve-rank">${i + 1}</span>
        <h4>${f.icon} ${esc(f.title)}</h4>
        <span class="improve-cost" data-tip="Roughly how many game points this cost you in this period (a win is 1, a draw ½)">≈ ${f.cost >= 10 ? Math.round(f.cost) : f.cost.toFixed(1)} pts</span>
      </div>
      <p>${f.text}</p>
      <ul class="improve-todo">${f.todo.filter(Boolean).map((t) => `<li>${t}${f.puzzle != null && /puzzles/.test(t) ? ` <button class="pz-inline" data-puzzles="${f.puzzle}">🧩 Play now</button>` : ""}</li>`).join("")}</ul>
      <div class="improve-actions">${f.puzzle != null ? `<button class="btn btn-play" data-puzzles="${f.puzzle}">🧩 ${f.puzzle === "endgame" ? "Play endgame puzzles" : "Play tactics puzzles"}</button>` : ""}${f.action || ""}</div>
    </div>`;
  return `
    <div class="plan-intro">
      <p class="muted" style="margin:0">Built from your ${a.n.toLocaleString()} games in these filters. Each problem is ranked by roughly how many points it cost you.</p>
      <button class="btn btn-play" data-goto="twin">♞ Practise against your own twin</button>
    </div>
    ${top.length ? `
      <div class="card improve-summary">
        <div class="label-eyebrow">Practice this</div>
        <div class="practice-list">${top.map((f) => `${f.puzzle != null ? `<button class="practice-chip" data-puzzles="${f.puzzle}" title="Play puzzles for this">${f.icon} ${esc(practiceTopic(f))} <span class="pz-go">🧩 Play</span></button>` : `<span class="practice-chip">${f.icon} ${esc(practiceTopic(f))}</span>`}`).join("")}</div>
      </div>
      <div class="improve-grid">${top.map(card).join("")}</div>
      ${rest.length ? `<h3 class="section-sub">Also worth a look</h3><div class="improve-grid">${rest.map((f, i) => card(f, i + 3)).join("")}</div>` : ""}`
    : `<div class="card"><div class="empty">No clear weak spots in these games — nice. Try a longer period for a bigger sample.</div></div>`}
    <div class="grid g2" style="margin-top:16px">
      <div class="card"><h3>✅ Keep doing this</h3>${plan.strengths.length ? `<ul class="list">${plan.strengths.map((s) => `<li>${s}</li>`).join("")}</ul>` : `<div class="empty">Play more games to find your strengths.</div>`}</div>
      <div class="card"><h3>🔍 Review these losses</h3>
        ${plan.review.length ? `<p class="muted small" style="margin-top:-4px">Your ${plan.review[0].myAcc != null ? "least accurate" : "most surprising"} losses. Open one to see Stockfish's review of every move.</p>
        <ul class="list">${plan.review.map((g) => `<li class="game-li" data-view-game="${esc(g.url)}">
          <span class="dot ${g.color}"></span>
          <span class="ell">vs ${esc(g.oppName)} <span class="muted small">${g.oppRating}</span></span>
          <span class="muted small nowrap" style="margin-left:auto">${g.myAcc != null ? `${fmt1(g.myAcc)}% · ` : ""}${fmtDate(new Date(g.end), false)}</span>
        </li>`).join("")}</ul>` : `<div class="empty">No losses in these games!</div>`}
      </div>
    </div>`;
}

// "Open in explorer" — jump to the Openings tab with that opening selected
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-improve-open]");
  if (!b) return;
  const [color, name] = b.dataset.improveOpen.split("|");
  Object.assign(state, { tab: "openings", openColor: color, exColor: color, openSel: name, openLine: null, exPath: [] });
  renderReport();
  window.scrollTo({ top: $(".toolbar-row").offsetTop - 10, behavior: "smooth" });
});
