/* ChessReview — Player ratings: Attack, Defence, Stability, Accuracy, Endgame, Clock (1–99).
 *
 * Most parts compare results with what the rating gap predicted (Elo expectation),
 * so a strong player isn't rated highly just for being strong — it's about style.
 */
"use strict";

const RATING_META = {
  attack: { label: "Attack", icon: "⚔️", color: "#e05252", about: "Wins quickly and decisively, often by checkmate, and makes the most of the White pieces." },
  defence: { label: "Defence", icon: "🛡️", color: "#5b9bd5", about: "Hard to beat: holds up against stronger players and as Black, and rarely gets mated." },
  stability: { label: "Stability", icon: "⚓", color: "#9b7fd4", about: "Steady from game to game: doesn't tilt after losses, few bad games, doesn't drop points to weaker players." },
  accuracy: { label: "Accuracy", icon: "🎯", color: "#81b64c", about: "chess.com accuracy, and how it compares with their opponents' in the same games." },
  endgame: { label: "Endgame", icon: "♚", color: "#e6b33c", about: "Results in long games (over 40 moves) compared with what their ratings predicted." },
  clock: { label: "Clock", icon: "⏱️", color: "#4fb3a9", about: "Handles the clock well: rarely loses on time, often wins on it." },
};
const RATING_KEYS = Object.keys(RATING_META);

const expectedScore = (g) => 1 / (1 + 10 ** ((g.oppRating - g.myRating) / 400));
const actualScore = (g) => (g.outcome === "win" ? 1 : g.outcome === "draw" ? 0.5 : 0);
/** Average score above what the ratings predicted (−1…1), or null with too few games. */
function overExpected(list, min = 8) {
  const l = list.filter((g) => g.oppRating && g.myRating);
  return l.length >= min ? avg(l, (g) => actualScore(g) - expectedScore(g)) : null;
}
const share = (part, whole, min = 5) => (whole >= min ? part / whole : null);
/** Map x from [lo, hi] onto 1–99 (lo > hi flips it). */
const scale = (x, lo, hi) => (x == null || Number.isNaN(x) ? null : Math.max(1, Math.min(99, 1 + ((x - lo) / (hi - lo)) * 98)));
const signedPct = (x) => `${x >= 0 ? "+" : ""}${Math.round(x * 100)}%`;

/**
 * parts: [{ v: 1–99 or null, w: weight, text }]. Returns { value, parts } or null.
 * The value is pulled towards 50 when based on few games, so small samples don't give extremes.
 */
function combine(parts, n) {
  const ok = parts.filter((p) => p.v != null);
  if (!ok.length) return null;
  const raw = sum(ok, (p) => p.v * p.w) / sum(ok, (p) => p.w);
  const trust = Math.min(1, n / 40);
  return { value: Math.round(50 + (raw - 50) * trust), parts: ok, n };
}

function playerRatings(games) {
  if (games.length < 10) return null;
  const n = games.length;
  const wins = games.filter((g) => g.outcome === "win");
  const losses = games.filter((g) => g.outcome === "loss");
  const draws = games.filter((g) => g.outcome === "draw");
  const howN = (list, how) => list.filter((g) => g.how === how).length;
  const out = {};
  // Parts that compare a slice of games with what ratings predicted are measured
  // relative to the player's own overall result, so they describe style, not strength.
  const base = overExpected(games) || 0;
  const rel = (x) => (x == null ? null : x - base);
  const relTxt = (x, what) => {
    if (x == null) return "";
    const p = Math.round(Math.abs(x) * 100);
    return p === 0 ? `scores about as usual ${what}` : `scores ${p}% ${x > 0 ? "better" : "worse"} than usual ${what}`;
  };

  // ---- Attack
  const quick = wins.filter((g) => g.moves && g.moves <= 30).length;
  const wOver = rel(overExpected(games.filter((g) => g.color === "white")));
  out.attack = combine([
    { v: scale(share(quick, n), 0.03, 0.3), w: 2, text: `${pct(quick, n)}% of games won in 30 moves or fewer` },
    { v: scale(share(howN(wins, "Checkmate"), wins.length), 0.03, 0.3), w: 1.5, text: `${pct(howN(wins, "Checkmate"), wins.length)}% of wins by checkmate` },
    { v: scale(wOver, -0.08, 0.08), w: 1.5, text: relTxt(wOver, "as White") },
    { v: scale(1 - draws.length / n, 0.8, 0.97), w: 1, text: `${pct(draws.length, n)}% of games drawn` },
  ], n);

  // ---- Defence
  const stronger = games.filter((g) => g.oppRating - g.myRating > 50);
  const sOver = rel(overExpected(stronger, 6));
  const bOver = rel(overExpected(games.filter((g) => g.color === "black")));
  const late = losses.filter((g) => g.moves && g.moves > 40).length;
  out.defence = combine([
    { v: scale(sOver, -0.12, 0.12), w: 2, text: relTxt(sOver, `against stronger players (${stronger.length} games)`) },
    { v: scale(bOver, -0.08, 0.08), w: 1.5, text: relTxt(bOver, "as Black") },
    { v: scale(share(late, losses.length), 0.15, 0.6), w: 1, text: `${pct(late, losses.length)}% of losses lasted over 40 moves` },
    { v: scale(share(howN(losses, "Checkmate"), losses.length), 0.4, 0.05), w: 1, text: `${pct(howN(losses, "Checkmate"), losses.length)}% of losses by checkmate` },
  ], n);

  // ---- Stability
  const afterLoss = [];
  for (let i = 1; i < games.length; i++) if (games[i - 1].outcome === "loss" && games[i].end - games[i - 1].end < 2 * 3600000) afterLoss.push(games[i]);
  const tilt = afterLoss.length >= 8 ? avg(afterLoss, actualScore) - avg(games, actualScore) : null;
  const acc = games.filter((g) => g.myAcc != null).map((g) => g.myAcc);
  const accMean = acc.length ? avg(acc) : null;
  const spread = acc.length >= 10 ? Math.sqrt(avg(acc, (x) => (x - accMean) ** 2)) : null;
  const bad = acc.length >= 10 ? acc.filter((x) => x < 60).length / acc.length : null;
  const weaker = games.filter((g) => g.myRating - g.oppRating > 50);
  const wkOver = rel(overExpected(weaker, 6));
  out.stability = combine([
    { v: scale(tilt, -0.1, 0.03), w: 2, text: tilt != null ? `${signedPct(tilt)} score in the game after a loss` : "" },
    { v: scale(spread, 14, 6), w: 1, text: spread != null ? `accuracy varies by ±${spread.toFixed(1)}` : "" },
    { v: scale(bad, 0.3, 0), w: 0.75, text: bad != null ? `${Math.round(bad * 100)}% of reviewed games under 60% accuracy` : "" },
    { v: scale(wkOver, -0.1, 0.1), w: 1.5, text: relTxt(wkOver, `against weaker players (${weaker.length} games)`) },
  ], n);

  // ---- Accuracy
  const both = games.filter((g) => g.myAcc != null && g.oppAcc != null);
  const edge = both.length >= 10 ? avg(both, (g) => g.myAcc - g.oppAcc) : null;
  out.accuracy = acc.length >= 10 ? combine([
    { v: scale(accMean, 65, 90), w: 2, text: `${accMean.toFixed(1)}% average accuracy (${acc.length} reviewed games)` },
    { v: scale(edge, -6, 6), w: 1, text: edge != null ? `${edge >= 0 ? "+" : ""}${edge.toFixed(1)} accuracy vs their opponents` : "" },
  ], acc.length) : null;

  // ---- Endgame
  const long = games.filter((g) => g.moves > 40);
  const veryLong = games.filter((g) => g.moves > 60);
  // Long games are drawn more often for everyone, and each draw costs the favourite points.
  // Add back what a typical player loses that way, so heavy favourites aren't marked down.
  const drawBias = (list, gap) => (list.length ? gap * (avg(list, expectedScore) - 0.5) : 0);
  const lRaw = rel(overExpected(long)), vlRaw = rel(overExpected(veryLong, 6));
  const lOver = lRaw == null ? null : lRaw + drawBias(long, 0.1);
  const vlOver = vlRaw == null ? null : vlRaw + drawBias(veryLong, 0.15);
  out.endgame = combine([
    { v: scale(lOver, -0.08, 0.08), w: 2, text: relTxt(lOver, `in games over 40 moves (${long.length})`) },
    { v: scale(vlOver, -0.1, 0.1), w: 1, text: relTxt(vlOver, `in games over 60 moves (${veryLong.length})`) },
  ], long.length);

  // ---- Clock (daily games don't count)
  const timed = games.filter((g) => g.timeClass !== "daily");
  const tw = timed.filter((g) => g.outcome === "win"), tl = timed.filter((g) => g.outcome === "loss");
  out.clock = timed.length >= 10 ? combine([
    { v: scale(share(howN(tl, "Time"), tl.length), 0.4, 0.05), w: 2, text: `${pct(howN(tl, "Time"), tl.length)}% of losses on time` },
    { v: scale(share(howN(tw, "Time"), tw.length), 0.02, 0.3), w: 1, text: `${pct(howN(tw, "Time"), tw.length)}% of wins on time` },
  ], timed.length) : null;

  const vals = RATING_KEYS.map((k) => out[k] && out[k].value).filter((v) => v != null);
  out.overall = vals.length ? Math.round(avg(vals)) : null;
  out.archetype = archetype(out);
  return out;
}

function archetype(r) {
  const ranked = RATING_KEYS.filter((k) => r[k]).sort((a, b) => r[b].value - r[a].value);
  if (!ranked.length) return null;
  const top = ranked[0], spread = r[top].value - r[ranked[ranked.length - 1]].value;
  if (spread < 12) return { name: "All-rounder", text: "No big strengths or weaknesses — a balanced player." };
  return {
    attack: { name: "Attacker", text: "Goes for the kill and finishes games early." },
    defence: { name: "The Wall", text: "Very hard to beat, even for stronger players." },
    stability: { name: "The Rock", text: "Steady and hard to rattle — rarely has an off day." },
    accuracy: { name: "Precise", text: "Plays clean, accurate chess." },
    endgame: { name: "Grinder", text: "Comes into their own in long games and endgames." },
    clock: { name: "Speedster", text: "Uses the clock as a weapon." },
  }[top];
}

// ------------------------------------------------------------- view
function ratingTier(v) {
  return v >= 75 ? "elite" : v >= 60 ? "good" : v >= 40 ? "avg" : "weak";
}

/** Hexagon radar of the six ratings. */
function ratingRadar(r, size = 260) {
  const c = size / 2, R = size / 2 - 34;
  const pt = (i, v) => {
    const ang = -Math.PI / 2 + (i * 2 * Math.PI) / RATING_KEYS.length;
    return [c + Math.cos(ang) * R * v, c + Math.sin(ang) * R * v];
  };
  const ring = (f) => RATING_KEYS.map((_, i) => pt(i, f).map((x) => x.toFixed(1)).join(",")).join(" ");
  const shape = RATING_KEYS.map((k, i) => pt(i, (r[k] ? r[k].value : 0) / 100).map((x) => x.toFixed(1)).join(",")).join(" ");
  const labels = RATING_KEYS.map((k, i) => {
    const [x, y] = pt(i, 1.2);
    return `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="middle" class="radar-label">${RATING_META[k].label}</text>`;
  }).join("");
  const dots = RATING_KEYS.map((k, i) => {
    if (!r[k]) return "";
    const [x, y] = pt(i, r[k].value / 100);
    return `<circle cx="${x}" cy="${y}" r="4" fill="${RATING_META[k].color}"/>`;
  }).join("");
  return `<svg class="radar" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">
    <defs><linearGradient id="radarFill" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5b9bd5" stop-opacity=".45"/><stop offset="1" stop-color="#81b64c" stop-opacity=".45"/></linearGradient></defs>
    ${[1, 0.75, 0.5, 0.25].map((f) => `<polygon points="${ring(f)}" class="radar-ring"/>`).join("")}
    ${RATING_KEYS.map((_, i) => { const [x, y] = pt(i, 1); return `<line x1="${c}" y1="${c}" x2="${x}" y2="${y}" class="radar-ring"/>`; }).join("")}
    <polygon points="${shape}" fill="url(#radarFill)" stroke="#81b64c" stroke-width="2" stroke-linejoin="round"/>
    ${dots}${labels}
  </svg>`;
}

function ratingsCard(r, name) {
  if (!r) return `<div class="card"><h3>Player ratings</h3><div class="empty">Needs at least 10 games in these filters.</div></div>`;
  const rows = RATING_KEYS.map((k) => {
    const m = RATING_META[k], x = r[k];
    if (!x) return `<div class="prow muted"><span class="picon">${m.icon}</span><span class="plabel">${m.label}</span><div class="pbar"></div><b class="pval">—</b></div>`;
    const tip = `${m.about}\n\n${x.parts.map((p) => "• " + p.text).join("\n")}${x.n < 40 ? `\n\nOnly ${x.n} games, so pulled towards 50.` : ""}`;
    return `<div class="prow" data-tip="${esc(tip)}" data-prow><span class="picon">${m.icon}</span><span class="plabel">${m.label}</span>
      <div class="pbar"><div style="width:${x.value}%;background:${m.color}"></div></div><b class="pval ${ratingTier(x.value)}">${x.value}</b></div>
      <div class="pdetail">${esc(m.about)}<ul>${x.parts.map((p) => `<li>${esc(p.text)}</li>`).join("")}</ul>${x.n < 40 ? `<div class="muted">Only ${x.n} games, so pulled towards 50.</div>` : ""}</div>`;
  }).join("");
  return `<div class="card ratings-card">
    <div class="row-head"><h3>Player ratings</h3><span class="muted small">hover or tap a rating to see how it's worked out</span></div>
    <div class="ratings-body">
      <div class="ovr">
        <div class="ovr-num ${ratingTier(r.overall)}">${r.overall}</div>
        <div class="ovr-k">overall</div>
        ${r.archetype ? `<div class="ovr-type">${esc(r.archetype.name)}</div><div class="muted small">${esc(r.archetype.text)}</div>` : ""}
      </div>
      ${ratingRadar(r)}
      <div class="prows">${rows}</div>
    </div>
    <p class="muted small" style="margin:12px 0 0">1–99, from ${esc(name)}'s games in these filters. Results are measured against what the rating gap predicted, so these describe style rather than strength — 50 is typical.</p>
  </div>`;
}

// tap (or click) a rating to open its explanation — hover tooltips don't work on phones
document.addEventListener("click", (e) => {
  const row = e.target.closest("[data-prow]");
  if (row) row.classList.toggle("open");
});
