/* ChessReview — Psychology: how a player behaves around the board, read from their games.
 * Each trait is 1–99 (50 = typical). Uses helpers from ratings.js.
 */
"use strict";

const PSYCH_META = {
  tilt: {
    label: "Tilt control", color: "#9b7fd4",
    about: "How well they bounce back after a loss.",
    high: "shrugs off losses", mid: "mostly recovers after losses", low: "tilts after a loss",
  },
  confidence: {
    label: "Confidence", color: "#e6b33c",
    about: "Whether a win lifts their play in the next game.",
    high: "rides winning streaks", mid: "isn't thrown by a win", low: "gets careless after a win",
  },
  fight: {
    label: "Fighting spirit", color: "#e05252",
    about: "How long they keep going in lost positions before resigning.",
    high: "never gives up", mid: "resigns when it's clearly over", low: "resigns early",
  },
  patience: {
    label: "Patience", color: "#5b9bd5",
    about: "Happy to play long, slow games rather than force things.",
    high: "is happy to grind out long games", mid: "plays games of normal length", low: "wants games over quickly",
  },
  risk: {
    label: "Risk-taking", color: "#e69a3c",
    about: "Chooses sharp, all-or-nothing games over safe draws.",
    high: "goes all or nothing", mid: "takes measured risks", low: "plays it safe",
  },
  stamina: {
    label: "Stamina", color: "#81b64c",
    about: "Whether they keep their level late in a long session.",
    high: "gets stronger as a session goes on", mid: "stays steady through a session", low: "fades in long sessions",
  },
};
const PSYCH_KEYS = Object.keys(PSYCH_META);

function psychology(games) {
  if (games.length < 15) return null;
  const n = games.length;
  const base = overExpected(games) || 0;
  const rel = (x) => (x == null ? null : x - base);
  const relTxt = (x, what) => {
    if (x == null) return "";
    const p = Math.round(Math.abs(x) * 100);
    return p === 0 ? `scores about as usual ${what}` : `scores ${p}% ${x > 0 ? "better" : "worse"} than usual ${what}`;
  };
  const losses = games.filter((g) => g.outcome === "loss");
  const out = {};

  // games in a row: same session if less than 30 minutes apart
  const afterLoss = [], afterWin = [], early = [], late = [];
  let pos = 0;
  for (let i = 0; i < games.length; i++) {
    const g = games[i], prev = games[i - 1];
    pos = prev && g.end - prev.end < 30 * 60000 ? pos + 1 : 0;
    if (pos <= 2) early.push(g);
    if (pos >= 6) late.push(g);
    if (prev && g.end - prev.end < 2 * 3600000) {
      if (prev.outcome === "loss") afterLoss.push(g);
      if (prev.outcome === "win") afterWin.push(g);
    }
  }

  // ---- Tilt control
  const tl = rel(overExpected(afterLoss));
  out.tilt = combine([
    { v: scale(tl, -0.1, 0.06), w: 1, text: relTxt(tl, `in the game after a loss (${afterLoss.length} games)`) },
  ], afterLoss.length);

  // ---- Confidence
  const cw = rel(overExpected(afterWin));
  out.confidence = combine([
    { v: scale(cw, -0.06, 0.06), w: 1, text: relTxt(cw, `in the game after a win (${afterWin.length} games)`) },
  ], afterWin.length);

  // ---- Fighting spirit (losses that weren't on time or abandoned)
  const played = losses.filter((g) => g.how === "Resignation" || g.how === "Checkmate");
  const resigned = played.filter((g) => g.how === "Resignation");
  const resignAt = resigned.filter((g) => g.moves).map((g) => g.moves);
  const avgResign = resignAt.length >= 5 ? avg(resignAt) : null;
  const early25 = resignAt.filter((m) => m <= 25).length;
  out.fight = combine([
    { v: scale(share(resigned.length, played.length), 0.95, 0.6), w: 1.5, text: `resigns ${pct(resigned.length, played.length)}% of lost games instead of playing on` },
    { v: scale(avgResign, 26, 46), w: 1.5, text: avgResign != null ? `resigns after ${Math.round(avgResign)} moves on average` : "" },
    { v: scale(share(early25, resignAt.length), 0.35, 0.05), w: 1, text: `${pct(early25, resignAt.length)}% of resignations by move 25` },
  ], losses.length);

  // ---- Patience
  const withMoves = games.filter((g) => g.moves);
  const avgMoves = withMoves.length >= 10 ? avg(withMoves, (g) => g.moves) : null;
  const over50 = withMoves.filter((g) => g.moves > 50).length;
  out.patience = combine([
    { v: scale(avgMoves, 34, 52), w: 2, text: avgMoves != null ? `games last ${Math.round(avgMoves)} moves on average` : "" },
    { v: scale(share(over50, withMoves.length, 10), 0.12, 0.45), w: 1.5, text: `${pct(over50, withMoves.length)}% of games go past move 50` },
  ], n);

  // ---- Risk-taking
  const draws = games.filter((g) => g.outcome === "draw").length;
  const quick = withMoves.filter((g) => g.moves <= 25 && g.outcome !== "draw").length;
  out.risk = combine([
    { v: scale(1 - draws / n, 0.82, 0.98), w: 1.5, text: `only ${pct(draws, n)}% of games drawn` },
    { v: scale(share(quick, withMoves.length, 10), 0.05, 0.3), w: 1.5, text: `${pct(quick, withMoves.length)}% of games decided by move 25` },
  ], n);

  // ---- Stamina
  const eOver = overExpected(early), lOver = overExpected(late);
  const drop = eOver != null && lOver != null ? lOver - eOver : null;
  const staminaTxt = drop == null ? ""
    : Math.round(drop * 100) === 0 ? `scores about the same from game 7 of a session onwards (${late.length} games)`
    : `scores ${Math.abs(Math.round(drop * 100))}% ${drop > 0 ? "better" : "worse"} from game 7 of a session onwards than in their first few games (${late.length} games)`;
  out.stamina = late.length >= 8 ? combine([{ v: scale(drop, -0.1, 0.06), w: 3, text: staminaTxt }], late.length) : null;

  return out;
}

const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);

function psychCard(p, name) {
  if (!p) return `<div class="card"><h3>Psychology</h3><div class="empty">Needs at least 15 games in these filters.</div></div>`;
  const items = PSYCH_KEYS.map((k) => ({ label: PSYCH_META[k].label, value: p[k] ? p[k].value : null, color: PSYCH_META[k].color }));
  const verdict = (k) => {
    const v = p[k].value, m = PSYCH_META[k];
    return v >= 62 ? m.high : v <= 38 ? m.low : m.mid;
  };
  const rows = PSYCH_KEYS.map((k) => {
    const m = PSYCH_META[k], x = p[k];
    if (!x) return `<div class="psy-row muted"><span class="psy-dot" style="background:${m.color}"></span><div><b>${m.label}</b><div class="small">Not enough games</div></div><span class="psy-val">—</span></div>`;
    const tip = `${m.about}\n\n${x.parts.map((q) => "• " + q.text).join("\n")}${x.n < 40 ? `\n\nOnly ${x.n} games, so pulled towards 50.` : ""}`;
    return `<div class="psy-row" data-tip="${esc(tip)}" data-prow><span class="psy-dot" style="background:${m.color}"></span>
      <div><b>${m.label}</b><div class="small psy-verdict">${cap(verdict(k))}</div></div><span class="psy-val ${ratingTier(x.value)}">${x.value}</span></div>
      <div class="pdetail">${esc(m.about)}<ul>${x.parts.map((q) => `<li>${esc(q.text)}</li>`).join("")}</ul></div>`;
  }).join("");
  // the two strongest and weakest traits as a one-line read
  const ranked = PSYCH_KEYS.filter((k) => p[k]).sort((a, b) => p[b].value - p[a].value);
  const lowK = ranked[ranked.length - 1];
  const read = ranked.length >= 2
    ? `<b>${esc(name)}</b> ${verdict(ranked[0])}${p[lowK].value <= 45 ? `, but ${verdict(lowK)}` : ""}.`
    : "";
  return `<div class="card psych-card">
    <div class="row-head"><h3>🧠 Psychology</h3><span class="muted small">hover or tap a trait to see how it's worked out</span></div>
    ${read ? `<p class="psy-read">${read}</p>` : ""}
    <div class="psych-body">
      ${radarChart(items)}
      <div class="psy-rows">${rows}</div>
    </div>
    <p class="muted small" style="margin:12px 0 0">1–99, 50 is typical. Read from how their results, game lengths and resignations change around wins, losses and long sessions.</p>
  </div>`;
}
