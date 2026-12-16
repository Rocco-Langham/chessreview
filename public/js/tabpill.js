/* ChessReview — sidebar tabs: one highlight that slides to the tab you pick,
   instead of the old highlight blinking from one tab to the next. */

function moveTabPill(animate = true) {
  const nav = $("#tabs");
  if (!nav) return;
  let pill = nav.querySelector(".tab-pill");
  if (!pill) {
    pill = document.createElement("span");
    pill.className = "tab-pill";
    pill.setAttribute("aria-hidden", "true");
    nav.prepend(pill);
    nav.classList.add("has-pill");
    animate = false;
  }
  const on = nav.querySelector("button.on:not([hidden])");
  if (!on || !on.offsetWidth) { pill.style.opacity = "0"; return; }
  if (!animate) pill.classList.add("no-anim");
  Object.assign(pill.style, {
    opacity: "1",
    width: on.offsetWidth + "px",
    height: on.offsetHeight + "px",
    transform: `translate(${on.offsetLeft}px, ${on.offsetTop}px)`,
  });
  if (!animate) { void pill.offsetWidth; pill.classList.remove("no-anim"); }
  // on phones the tabs are a sideways-scrolling row: bring the picked one into view
  if (nav.scrollWidth > nav.clientWidth) {
    const left = on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2;
    nav.scrollTo({ left, behavior: animate ? "smooth" : "auto" });
  }
}

// follow layout changes (resizing, the improve tab appearing) without animating
if (window.ResizeObserver) {
  const ro = new ResizeObserver(() => moveTabPill(false));
  document.addEventListener("DOMContentLoaded", () => { const n = $("#tabs"); if (n) ro.observe(n); });
}
