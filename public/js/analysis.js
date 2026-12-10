/* ChessReview — Statistics, key insights and the "how to beat them" plan. */
"use strict";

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

  const heat = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => ({ n: 0, s: 0, w: 0 })));
  const hours = Array.from({ length: 24 }, () => []);
  for (const g of games) {
    const d = new Date(g.end);
    const wd = (d.getDay() + 6) % 7;
    heat[wd][d.getHours()].n++;
    if (g.outcome === "win") heat[wd][d.getHours()].w++;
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

  // Resigning
  const resigned = a.howCount(a.lossHow, "Resignation");
  if (a.l >= 8 && resigned / a.l >= 0.4) {
    const moves = games.filter((g) => g.outcome === "loss" && g.how === "Resignation" && g.moves).map((g) => g.moves).sort((x, y) => x - y);
    const median = moves.length ? moves[Math.floor(moves.length / 2)] : null;
    tips.push({ title: "Win material and they'll resign", text: `${pct(resigned, a.l)}% of their losses end with them resigning${median ? `, usually around move ${median}` : ""}. Win one of their major pieces (a rook or the queen) and they might resign.`, n: a.l });
  }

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
