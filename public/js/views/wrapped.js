/* ChessReview — Chess Wrapped: a Spotify-Wrapped-style story of the player's year. */
"use strict";

let wrappedLoading = false;

/** This calendar year's monthly archives. */
function wrappedArchives(year) {
  return state.archives.filter((u) => { const m = u.match(/(\d{4})\/\d{2}$/); return m && +m[1] === year; });
}

/** Loads any of this year's months that the period filter hasn't loaded yet, then redraws. */
function ensureWrappedGames(year) {
  if (wrappedLoading) return;
  const missing = wrappedArchives(year).filter((u) => !state.months.has(u));
  if (!missing.length) return;
  wrappedLoading = true;
  const user = state.user;
  (async () => {
    try {
      for (const u of missing) {
        if (state.user !== user) return;
        state.months.set(u, await loadMonth(u, user));
      }
    } catch { /* show what we have */ }
    finally {
      wrappedLoading = false;
      if (state.user === user && state.tab === "wrapped") renderTab();
    }
  })();
}

/** Rough minutes at the board for one live game (both clocks), from its time control and length. */
function estMinutes(g) {
  if (!g.timeControl || g.timeControl.includes("/")) return 0;
  const [base, inc = 0] = g.timeControl.split("+").map(Number);
  const moves = g.moves || 30;
  const perSide = Math.min(base, moves * (base / 35)) + moves * inc;
  return (2 * perSide) / 60;
}

function buildWrapped(year) {
  const games = [];
  for (const u of wrappedArchives(year)) games.push(...(state.months.get(u) || []));
  const list = games.filter((g) => new Date(g.end).getFullYear() === year).sort((a, b) => a.end - b.end);
  if (!list.length) return null;
  const r = wdl(list);
  const days = new Set(list.map((g) => new Date(g.end).toDateString())).size;
  const minutes = sum(list, estMinutes);

  const byMonth = [...groupBy(list, (g) => new Date(g.end).getMonth()).entries()].sort((a, b) => b[1].length - a[1].length);
  const byDay = [...groupBy(list, (g) => new Date(g.end).toDateString()).entries()].sort((a, b) => b[1].length - a[1].length);
  const byClass = [...groupBy(list, "timeClass").entries()].filter(([c]) => CLASS_META[c]).sort((a, b) => b[1].length - a[1].length);
  const favClass = byClass[0];
  const topOpening = (col) => openingRows(list.filter((g) => g.color === col)).filter((o) => o.name !== "Unknown")[0];
  const white = topOpening("white"), black = topOpening("black");

  const wins = list.filter((g) => g.outcome === "win" && g.oppRating);
  const bestWin = wins.slice().sort((a, b) => b.oppRating - a.oppRating)[0];

  let streak = 0, best = 0;
  for (const g of list) { streak = g.outcome === "win" ? streak + 1 : 0; best = Math.max(best, streak); }

  const opps = [...groupBy(list, (g) => g.oppName.toLowerCase()).values()].sort((a, b) => b.length - a.length);
  const rival = opps[0] && opps[0].length >= 3 ? { name: opps[0][0].oppName, ...wdl(opps[0]) } : null;

  // rating journey in their most played rated time control
  const ratedClass = [...groupBy(list.filter((g) => g.rated && CLASS_META[g.timeClass]), "timeClass").entries()].sort((a, b) => b[1].length - a[1].length)[0];
  const journey = ratedClass ? { c: ratedClass[0], from: ratedClass[1][0].myRating, to: ratedClass[1][ratedClass[1].length - 1].myRating, peak: Math.max(...ratedClass[1].map((g) => g.myRating)) } : null;

  const hours = groupBy(list, (g) => new Date(g.end).getHours());
  const favHour = [...hours.entries()].sort((a, b) => b[1].length - a[1].length)[0][0];
  const night = sum([...hours.entries()].filter(([h]) => h >= 22 || h < 5), ([, l]) => l.length) / list.length;
  const clock = favHour < 5 ? "a night owl" : favHour < 12 ? "an early bird" : favHour < 17 ? "an afternoon player" : favHour < 22 ? "an evening player" : "a night owl";

  const acc = list.filter((g) => g.myAcc != null);
  const avgAcc = acc.length ? avg(acc, (g) => g.myAcc) : null;

  // their chess personality, from the strongest signal
  const share = (c) => (byClass.find(([k]) => k === c)?.[1].length || 0) / list.length;
  let persona;
  if (share("bullet") >= 0.5) persona = { name: "The Speed Demon", icon: "⚡", why: "Most of your games were bullet. Thinking is optional, premoves are not." };
  else if (night >= 0.35) persona = { name: "The Night Owl", icon: "🦉", why: "A big chunk of your chess happened after 10pm." };
  else if (list.length / Math.max(days, 1) >= 15) persona = { name: "The Grinder", icon: "🔥", why: `You averaged ${Math.round(list.length / days)} games on the days you played.` };
  else if (share("daily") + share("rapid") >= 0.5) persona = { name: "The Strategist", icon: "🧠", why: "You took your time: most of your games were rapid or daily." };
  else if (avgAcc != null && avgAcc >= 85) persona = { name: "The Machine", icon: "🤖", why: `An average accuracy of ${fmt1(avgAcc)}% is engine-like.` };
  else if (r.score >= 60) persona = { name: "The Closer", icon: "🏆", why: `You scored ${Math.round(r.score)}% across the whole year.` };
  else persona = { name: "The Battler", icon: "⚔️", why: "You kept coming back for more, win or lose." };

  return { year, list, r, days, minutes, byMonth, byDay, favClass, white, black, bestWin, best, rival, journey, favHour, clock, avgAcc, persona };
}

const WRAP_BG = [
  ["#1db954", "#0b3d20"], ["#ff4f8b", "#4a0d2b"], ["#7c5cff", "#1d1150"], ["#ffb020", "#5a2a00"],
  ["#00c2d1", "#063a49"], ["#ff6a3d", "#4d1405"], ["#b3e64a", "#24420a"], ["#e45cff", "#3a0b47"],
  ["#4d9fff", "#0c2552"], ["#ff3d5a", "#460812"], ["#2de0a5", "#063d2d"], ["#ffd84d", "#4a3a00"], ["#9b8cff", "#221a55"],
];

function wrappedSlides(w) {
  const p = esc(state.profile.username);
  const hrs = Math.round(w.minutes / 60);
  const topMonth = w.byMonth[0], topDay = w.byDay[0];
  const s = [];
  s.push({ eyebrow: `Chess Wrapped ${w.year}`, big: p, sub: "Your year on chess.com, in a few slides. Ready?", hero: "♞" });
  s.push({ eyebrow: "This year you played", big: fmt(w.list.length), unit: "games", sub: `${hrs ? `That's about <b>${fmt(hrs)} hours</b> at the board, ` : ""}across <b>${w.days}</b> different days.` });
  s.push({ eyebrow: "Your busiest month", big: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][topMonth[0]], sub: `<b>${topMonth[1].length}</b> games. Your biggest single day was <b>${fmtDate(new Date(topDay[0]), false)}</b> with <b>${topDay[1].length}</b> games.` });
  if (w.favClass) s.push({ eyebrow: "Your favourite time control", big: CLASS_META[w.favClass[0]].label, sub: `<b>${pct(w.favClass[1].length, w.list.length)}%</b> of your games were ${CLASS_META[w.favClass[0]].label.toLowerCase()}.` });
  if (w.white || w.black) s.push({ eyebrow: "Your go-to openings", big: w.white ? esc(w.white.name) : esc(w.black.name), small: true, sub: `${w.white ? `As White: <b>${esc(w.white.name)}</b> (${w.white.n} games)` : ""}${w.white && w.black ? "<br>" : ""}${w.black ? `As Black: <b>${esc(w.black.name)}</b> (${w.black.n} games)` : ""}` });
  s.push({ eyebrow: "Your results", big: `${Math.round(w.r.score)}%`, unit: "score", sub: `<b>${fmt(w.r.w)}</b> wins · <b>${fmt(w.r.d)}</b> draws · <b>${fmt(w.r.l)}</b> losses` });
  if (w.bestWin) s.push({ eyebrow: "Your best win", big: esc(w.bestWin.oppName), small: true, sub: `You beat a <b>${w.bestWin.oppRating}</b>-rated player on ${fmtDate(new Date(w.bestWin.end))}.` });
  if (w.best >= 2) s.push({ eyebrow: "Longest winning streak", big: w.best, unit: "wins in a row", sub: "Unstoppable." });
  if (w.journey) {
    const d = w.journey.to - w.journey.from;
    s.push({ eyebrow: `Your ${CLASS_META[w.journey.c].label.toLowerCase()} rating`, big: `${d >= 0 ? "+" : ""}${d}`, unit: "points", sub: `From <b>${w.journey.from}</b> to <b>${w.journey.to}</b>, peaking at <b>${w.journey.peak}</b>.` });
  }
  if (w.rival) s.push({ eyebrow: "Your biggest rival", big: esc(w.rival.name), small: true, sub: `You met <b>${w.rival.n}</b> times: ${w.rival.w}W · ${w.rival.d}D · ${w.rival.l}L.` });
  s.push({ eyebrow: "You're " + w.clock, big: hh(w.favHour), unit: "your favourite hour", sub: "That's when you played the most games." });
  if (w.avgAcc != null) s.push({ eyebrow: "Average accuracy", big: `${fmt1(w.avgAcc)}%`, sub: "Across every game chess.com reviewed." });
  s.push({ eyebrow: "Your chess personality", big: w.persona.name, small: true, hero: w.persona.icon, sub: esc(w.persona.why) });
  return s.map((x, i) => ({ ...x, bg: WRAP_BG[i % WRAP_BG.length] }));
}

const slideHtml = (x, i, n) => `
  <div class="wslide" style="--a:${x.bg[0]};--b:${x.bg[1]}">
    <div class="wslide-in">
      ${x.hero ? `<div class="whero">${x.hero}</div>` : ""}
      <div class="weyebrow">${x.eyebrow}</div>
      <div class="wbig ${x.small ? "small" : ""}">${x.big}</div>
      ${x.unit ? `<div class="wunit">${x.unit}</div>` : ""}
      <div class="wsub">${x.sub}</div>
    </div>
    ${n ? `<div class="wfoot">♞ ChessReview · ${i + 1}/${n}</div>` : ""}
  </div>`;

function tabWrapped() {
  const year = new Date().getFullYear();
  ensureWrappedGames(year);
  if (wrappedLoading) return `<div class="card"><div class="empty">Gathering every game from ${year}…</div></div>`;
  const w = buildWrapped(year);
  if (!w) return `<div class="card"><div class="empty">${esc(state.profile.username)} hasn't played any games in ${year} yet.</div></div>`;
  const slides = wrappedSlides(w);
  state.wrappedSlides = slides;
  return `
    <div class="wrap-hero" style="--a:#1db954;--b:#7c5cff">
      <div>
        <div class="weyebrow">Chess Wrapped ${year}</div>
        <h2>${esc(state.profile.username)}'s year in chess</h2>
        <p>${fmt(w.list.length)} games, ${w.days} days, one personality: <b>${esc(w.persona.name)}</b>. Play it as a story, or scroll the highlights below.</p>
        <button class="btn wrap-play" data-wrapped-play="0">▶ Play your Wrapped</button>
      </div>
      <div class="wrap-hero-icon">${w.persona.icon}</div>
    </div>
    <div class="wrap-grid">${slides.map((x, i) => `<button class="wrap-card" data-wrapped-play="${i}">${slideHtml(x, i)}</button>`).join("")}</div>
    <p class="muted small" style="margin-top:16px">Covers every standard game finished in ${year}, rated and casual, whatever the filters say. Hours are an estimate from each game's clock and length (daily games aren't counted).</p>`;
}

// ---------- story player ----------
let wrapTimer = null;
function openWrappedStory(start) {
  const slides = state.wrappedSlides || [];
  if (!slides.length) return;
  closeWrappedStory();
  let i = Math.max(0, Math.min(start, slides.length - 1));
  const el = document.createElement("div");
  el.className = "wstory";
  el.innerHTML = `<div class="wstory-box"><div class="wbars">${slides.map(() => `<i><b></b></i>`).join("")}</div><div class="wstory-slide"></div>
    <button class="wclose" aria-label="Close">✕</button><button class="wnav prev" aria-label="Previous"></button><button class="wnav next" aria-label="Next"></button></div>`;
  document.body.appendChild(el);
  document.body.classList.add("no-scroll");
  const show = (k) => {
    if (k >= slides.length) return closeWrappedStory();
    i = Math.max(0, k);
    el.querySelector(".wstory-slide").innerHTML = slideHtml(slides[i], i, slides.length);
    el.querySelectorAll(".wbars i").forEach((bar, j) => { bar.className = j < i ? "done" : j === i ? "now" : ""; });
    clearTimeout(wrapTimer);
    wrapTimer = setTimeout(() => show(i + 1), 6000);
  };
  el.querySelector(".prev").onclick = () => show(i - 1);
  el.querySelector(".next").onclick = () => show(i + 1);
  el.querySelector(".wclose").onclick = closeWrappedStory;
  el.addEventListener("click", (e) => { if (e.target === el) closeWrappedStory(); });
  el._key = (e) => { if (e.key === "Escape") closeWrappedStory(); if (e.key === "ArrowRight") show(i + 1); if (e.key === "ArrowLeft") show(i - 1); };
  document.addEventListener("keydown", el._key);
  show(i);
}
function closeWrappedStory() {
  clearTimeout(wrapTimer);
  const el = $(".wstory");
  if (!el) return;
  document.removeEventListener("keydown", el._key);
  el.remove();
  document.body.classList.remove("no-scroll");
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-wrapped-play]");
  if (b) openWrappedStory(+b.dataset.wrappedPlay);
});
