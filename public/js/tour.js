/* ChessReview — guided tour: highlights one part of the page at a time with a short note.
   Runs by itself the first time someone opens a review; the "?" button in the top bar replays it. */

const TOUR_KEY = "cr.tourSeen";

/** Steps for a player's review. el: what to highlight (none = a centred card). */
function reviewSteps() {
  const who = (state.profile && state.profile.username) || "this player";
  return [
    { title: `Welcome to ${who}'s review`, text: "Everything here comes from their public chess.com games. This quick tour shows you where things are. Use the buttons or the ← → keys; Esc ends it." },
    { el: "#profile > .profile-top, #profile > .profile-main", title: "Who they are", text: "Their name, how they're playing lately, and the games they've played today. The page checks chess.com for new games every 10 seconds while it's open." },
    { el: "#profile .profile-actions", title: "Play their twin, and more", text: "<b>Play their twin</b> starts a practice game against a copy that plays their real openings. Under <b>More</b> you'll find <b>Reload latest games</b>, and <b>This is me</b> to mark your own account, which adds a <b>How you can improve</b> section." },
    { el: "#filterBtn", title: "Filters", text: "Choose the period (last month up to all time), the time control (bullet, blitz, rapid, daily) and whether casual games count. Every section uses these filters." },
    { el: "#tabs", title: "The review, section by section", text: "<b>Overview</b> sums them up. <b>Openings</b> has an explorer with the odds of every move they play. <b>How to beat them</b> is a game plan. <b>Style</b>, <b>Chess Wrapped</b> and <b>Head-to-head</b> dig deeper." },
    { el: '#tabs [data-tab="games"]', title: "Replay any game", text: "Every game, searchable by opponent or opening. Open one to replay it with a full Stockfish review: brilliant moves, mistakes and the best move at each step. Press <b>F</b> there for full screen." },
    { el: "#topSearch", title: "Look up someone else", text: "Search any chess.com username here. Players you've looked at are kept under <b>Recent</b>." },
    { el: "#tourBtn", title: "That's it", text: "Press this button any time to see the tour again. Enjoy!" },
  ];
}

/** Steps for the home page. */
function homeSteps() {
  return [
    { el: "#heroSearch", title: "Start with a username", text: "Type any public chess.com account (yours, a friend's or your next opponent's) and press <b>Review player</b>." },
    { el: "#playerCards", title: "Or try a famous player", text: "Click one of these to see what a full review looks like." },
    { el: ".feature-grid", title: "What you'll get", text: "Ratings and form, an opening explorer, a plan to beat them, a twin to practise against, Chess Wrapped, and every game with a Stockfish review." },
    { el: "#tourBtn", title: "Help is here", text: "Press this button any time for a tour of the page you're on. Once you open a review, the tour walks you through it." },
  ];
}

let tour = null; // { steps, i, raf }

function visible(el) {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
}

/** One box around every visible element the selector matches, or null. */
function targetRect(sel) {
  if (!sel) return null;
  const els = [...document.querySelectorAll(sel)].filter(visible);
  if (!els.length) return null;
  const rs = els.map((e) => e.getBoundingClientRect());
  const left = Math.min(...rs.map((r) => r.left)), top = Math.min(...rs.map((r) => r.top));
  const right = Math.max(...rs.map((r) => r.right)), bottom = Math.max(...rs.map((r) => r.bottom));
  return { left, top, right, bottom, width: right - left, height: bottom - top, first: els[0] };
}

function startTour() {
  const onReview = !$("#report").classList.contains("hidden");
  const steps = (onReview ? reviewSteps() : homeSteps()).filter((s) => !s.el || targetRect(s.el));
  if (!steps.length) return;
  endTour(false);
  for (const d of document.querySelectorAll(".dropdown.open")) d.classList.toggle("open", false);
  const root = document.createElement("div");
  root.id = "tour";
  root.innerHTML = `<div class="tour-block"></div><div class="tour-spot"></div>
    <div class="tour-card" role="dialog" aria-modal="true" aria-labelledby="tourTitle"></div>`;
  document.body.append(root);
  document.body.classList.add("touring");
  tour = { steps, i: 0, raf: 0 };
  showStep(0);
  const follow = () => { placeTour(); tour.raf = requestAnimationFrame(follow); };
  tour.raf = requestAnimationFrame(follow);
}

function endTour(markSeen = true) {
  if (!tour && !$("#tour")) return;
  if (tour) cancelAnimationFrame(tour.raf);
  tour = null;
  const el = $("#tour");
  if (el) el.remove();
  document.body.classList.remove("touring");
  if (markSeen) try { localStorage.setItem(TOUR_KEY, "1"); } catch { /* ignore */ }
}

function showStep(i) {
  if (!tour) return;
  if (i < 0) return;
  if (i >= tour.steps.length) { endTour(); return; }
  tour.i = i;
  const s = tour.steps[i], last = i === tour.steps.length - 1;
  const card = $("#tour .tour-card");
  card.innerHTML = `
    <div class="tour-count">${i + 1} of ${tour.steps.length}</div>
    <h3 id="tourTitle">${esc(s.title)}</h3>
    <p>${s.text}</p>
    <div class="tour-actions">
      <button class="link-btn tour-skip" data-tour="end">${last ? "Close" : "Skip tour"}</button>
      <span class="tour-nav">
        ${i > 0 ? `<button class="btn btn-ghost" data-tour="back">Back</button>` : ""}
        <button class="btn" data-tour="next">${last ? "Done" : "Next"}</button>
      </span>
    </div>`;
  const t = targetRect(s.el);
  if (t) t.first.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  placeTour();
  card.querySelector('[data-tour="next"]').focus({ preventScroll: true });
}

/** Keep the highlight on its target and the card next to it (runs every frame, so it follows scrolling). */
function placeTour() {
  if (!tour) return;
  const s = tour.steps[tour.i];
  const spot = $("#tour .tour-spot"), card = $("#tour .tour-card");
  const vw = innerWidth, vh = innerHeight, pad = 8, gap = 14;
  const r = targetRect(s.el);
  const cw = card.offsetWidth, ch = card.offsetHeight;
  if (!r) {
    spot.classList.add("none");
    card.style.left = Math.max(12, (vw - cw) / 2) + "px";
    card.style.top = Math.max(12, (vh - ch) / 2) + "px";
    return;
  }
  spot.classList.remove("none");
  Object.assign(spot.style, { left: r.left - pad + "px", top: r.top - pad + "px", width: r.width + pad * 2 + "px", height: r.height + pad * 2 + "px" });
  // below, above, right, left of the target, whichever fits first; else over the bottom of the screen
  let left, top;
  const clampX = (x) => Math.min(Math.max(12, x), vw - cw - 12);
  const clampY = (y) => Math.min(Math.max(12, y), vh - ch - 12);
  if (r.bottom + pad + gap + ch <= vh - 12) { top = r.bottom + pad + gap; left = clampX(r.left); }
  else if (r.top - pad - gap - ch >= 12) { top = r.top - pad - gap - ch; left = clampX(r.left); }
  else if (r.right + pad + gap + cw <= vw - 12) { left = r.right + pad + gap; top = clampY(r.top); }
  else if (r.left - pad - gap - cw >= 12) { left = r.left - pad - gap - cw; top = clampY(r.top); }
  else { left = clampX((vw - cw) / 2); top = vh - ch - 12; }
  card.style.left = left + "px";
  card.style.top = top + "px";
}

/** The first time someone opens a review, show the tour once. */
function maybeStartTour() {
  let seen = false;
  try { seen = localStorage.getItem(TOUR_KEY) === "1"; } catch { /* ignore */ }
  if (seen) return;
  setTimeout(() => {
    if (state.viewer || tour || $("#report").classList.contains("hidden")) return;
    startTour();
  }, 700);
}

document.addEventListener("click", (e) => {
  if (e.target.closest("#tourBtn")) { startTour(); return; }
  const b = e.target.closest("#tour [data-tour]");
  if (!b || !tour) return;
  const a = b.dataset.tour;
  if (a === "next") showStep(tour.i + 1);
  else if (a === "back") showStep(tour.i - 1);
  else endTour();
});

// While the tour is open, its keys win over the page's own shortcuts.
window.addEventListener("keydown", (e) => {
  if (!tour) return;
  if (e.key === "Escape") endTour();
  else if (e.key === "ArrowRight") showStep(tour.i + 1);
  else if (e.key === "ArrowLeft") showStep(tour.i - 1);
  else return;
  e.preventDefault();
  e.stopImmediatePropagation();
}, true);
