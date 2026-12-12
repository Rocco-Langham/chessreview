/* ChessReview — pointer effects: magnetic buttons, cursor spotlight, tilt cards.
   All three only run with a real mouse, and switch off for "reduce motion". */
"use strict";

(function () {
  const fine = matchMedia("(hover: hover) and (pointer: fine)");
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const on = () => fine.matches && !still.matches;

  // Buttons that lean towards the mouse when it comes close.
  const MAGNETIC = ".home-search .search-big button";
  const PULL_RADIUS = 170; // px around the button where it starts to pull
  const PULL = 0.5;       // how far it follows (0..1)
  const MAX_PULL = 65;    // px, the most it will move

  // Small cards that tilt in 3D under the mouse.
  const TILT = ".feature, .home-players .player-card, button.open-tile, .improve-card";
  const MAX_TILT = 9; // degrees
  const BIG_TILT = 5; // degrees, for the bigger "How I can improve" cards

  let mx = -1, my = -1, queued = false, lastTilt = null;
  const root = document.documentElement;

  function frame() {
    queued = false;
    if (!on()) return;

    // cursor spotlight: CSS draws it from these two variables
    root.style.setProperty("--sx", `${mx}px`);
    root.style.setProperty("--sy", `${my}px`);

    // magnetic buttons
    for (const el of document.querySelectorAll(MAGNETIC)) {
      // measure from where the button rests, not where it has already moved to
      // (offsetLeft/Top ignore the "translate" this script adds)
      const p = el.offsetParent;
      if (!p || !el.offsetWidth) continue;
      const pr = p.getBoundingClientRect();
      const cx = pr.left + p.clientLeft + el.offsetLeft + el.offsetWidth / 2;
      const cy = pr.top + p.clientTop + el.offsetTop + el.offsetHeight / 2;
      const r = { width: el.offsetWidth, height: el.offsetHeight };
      const dx = mx - cx, dy = my - cy;
      const reach = Math.max(r.width, r.height) / 2 + PULL_RADIUS;
      const near = Math.hypot(dx, dy) < reach;
      el.classList.add("magnetic");
      // follow the mouse, but never more than MAX_PULL px, so it stays in its spot
      let tx = dx * PULL, ty = dy * PULL;
      const len = Math.hypot(tx, ty);
      if (len > MAX_PULL) { tx *= MAX_PULL / len; ty *= MAX_PULL / len; }
      el.style.translate = near ? `${tx.toFixed(1)}px ${ty.toFixed(1)}px` : "0px 0px";
    }

    // tilt cards: only the one under the mouse moves
    const hit = document.elementFromPoint(mx, my);
    const card = hit && hit.closest(TILT);
    if (lastTilt && lastTilt !== card) resetTilt(lastTilt);
    if (card) {
      const r = card.getBoundingClientRect();
      const nx = (mx - r.left) / r.width - 0.5, ny = (my - r.top) / r.height - 0.5; // -0.5..0.5
      const amount = Math.min(1, Math.hypot(nx, ny) * 2);
      card.classList.add("tilt", "tilting");
      // rotate around the axis at right angles to the mouse, so the near edge dips towards you
      card.style.rotate = `${(-ny).toFixed(3)} ${nx.toFixed(3)} 0 ${(amount * (card.matches(".improve-card") ? BIG_TILT : MAX_TILT)).toFixed(2)}deg`;
      card.style.setProperty("--gx", `${((nx + 0.5) * 100).toFixed(1)}%`);
      card.style.setProperty("--gy", `${((ny + 0.5) * 100).toFixed(1)}%`);
      lastTilt = card;
    } else lastTilt = null;
  }

  function resetTilt(card) {
    card.classList.remove("tilting");
    card.style.rotate = "";
  }

  document.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    mx = e.clientX; my = e.clientY;
    if (!queued) { queued = true; requestAnimationFrame(frame); }
  }, { passive: true });

  // mouse left the window: let everything settle back
  document.addEventListener("pointerleave", () => {
    for (const el of document.querySelectorAll(".magnetic")) el.style.translate = "0px 0px";
    if (lastTilt) { resetTilt(lastTilt); lastTilt = null; }
    root.style.setProperty("--sx", "-1000px");
    root.style.setProperty("--sy", "-1000px");
  });
})();
