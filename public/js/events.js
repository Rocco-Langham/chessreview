/* ChessReview — Event wiring and start-up. Loaded last. */
"use strict";

// =====================================================================
// Events
// =====================================================================
function bindTab() {
  $$("#chartClassSeg button").forEach((b) => (b.onclick = () => { state.chartClass = b.dataset.v; renderTab(); }));
  $$("#chartRangeSeg button").forEach((b) => (b.onclick = () => { state.chartRange = b.dataset.v; renderTab(); }));
  $$("#openColorSeg button").forEach((b) => (b.onclick = () => { state.openColor = b.dataset.v; state.exColor = b.dataset.v; state.openSel = null; state.openLine = null; state.exPath = []; state.exSel = null; renderTab(); }));
  $$("tr[data-open]").forEach((tr) => (tr.onclick = (e) => {
    const exp = e.target.closest("[data-expand]");
    if (exp) {
      const key = state.openColor + exp.dataset.expand;
      state.openExpanded.has(key) ? state.openExpanded.delete(key) : state.openExpanded.add(key);
    } else if (state.openSel !== tr.dataset.open) { state.openSel = tr.dataset.open; state.openLine = null; }
    renderTab();
  }));
  $$("[data-open-pick]").forEach((b) => (b.onclick = () => { state.openSel = b.dataset.openPick; state.openLine = null; renderTab(); }));
  $$("[data-step]").forEach((b) => (b.onclick = () => { state.openStep = +b.dataset.step; renderTab(); }));
  $$("[data-line]").forEach((li) => (li.onclick = () => {
    const rows = analyse(filteredGames()).openings[state.openColor].find((r) => r.name === state.openSel);
    const lines = [...groupBy(rows.list.filter((g) => g.plies.length >= 8), (g) => g.plies.slice(0, 8).join(" ")).entries()].sort((x, y) => y[1].length - x[1].length);
    state.openLine = lines[+li.dataset.line][0].split(" ");
    state.openStep = state.openLine.length;
    renderTab();
  }));
  $$("th[data-sort]").forEach((th) => (th.onclick = () => { state.oppSort = th.dataset.sort; renderTab(); }));
  const gs = $("#gameSearch");
  if (gs) {
    let t;
    gs.oninput = () => {
      clearTimeout(t);
      t = setTimeout(() => {
        state.gamesQuery = gs.value; state.gamesPage = 0; renderTab();
        const el = $("#gameSearch"); el.focus(); el.setSelectionRange(el.value.length, el.value.length);
      }, 250);
    };
    $("#gameResult").onchange = (e) => { state.gamesResult = e.target.value; state.gamesPage = 0; renderTab(); };
    $("#prevPage").onclick = () => { state.gamesPage--; renderTab(); };
    $("#nextPage").onclick = () => { state.gamesPage++; renderTab(); };
  }
}

for (const id of ["#heroSearch", "#topSearch"]) {
  $(id).addEventListener("submit", (e) => {
    e.preventDefault();
    const input = e.target.querySelector("input");
    go(input.value);
    input.value = "";
    input.blur();
  });
}
document.addEventListener("click", (e) => {
  // dropdowns: toggle the clicked one, close the rest
  const ddBtn = e.target.closest(".dd-btn");
  $$(".dropdown.open").forEach((d) => { if (!ddBtn || d !== ddBtn.parentElement) d.classList.remove("open"); });
  if (ddBtn) { ddBtn.parentElement.classList.toggle("open"); return; }

  // move explorer (delegated so it keeps working inside full screen)
  const exSq = e.target.closest("#exBoard [data-sq]");
  if (exSq) { if (!window.__exSkipClick) exClick(exSq.dataset.sq); return; }
  const exMove = e.target.closest("#explorerCard [data-move]");
  if (exMove) { state.exSel = null; state.exPath = [...state.exPath, exMove.dataset.move]; renderExplorer(); return; }
  const exBack = e.target.closest("#explorerCard [data-ex]");
  if (exBack) { state.exSel = null; state.exPath = state.exPath.slice(0, +exBack.dataset.ex); renderExplorer(); return; }
  const exCol = e.target.closest("[data-excolor]");
  if (exCol) { if (state.exColor !== exCol.dataset.excolor) { state.exColor = exCol.dataset.excolor; state.exPath = []; state.exSel = null; renderExplorer(); } return; }
  if (e.target.closest("#exFullscreen")) { setExplorerFull(!state.exFull); return; }

  const goto = e.target.closest("[data-goto]");
  if (goto) { state.tab = goto.dataset.goto; renderReport(); window.scrollTo({ top: $(".toolbar-row").offsetTop - 10, behavior: "smooth" }); return; }
  const sq = e.target.closest("#twinBoard [data-sq]");
  if (sq) { if (!window.__twinSkipClick) twinClick(sq.dataset.sq); return; }
  const tn = e.target.closest("[data-twin-new]");
  if (tn) {
    const v = tn.dataset.twinNew;
    newTwinGame(v === "r" ? (Math.random() < 0.5 ? "w" : "b") : v);
    renderTwin();
    return;
  }
  if (e.target.closest("#twinUndo")) { twinUndo(); return; }
  const chip = e.target.closest("[data-user]");
  if (chip) { go(chip.dataset.user); return; }
  const link = e.target.closest("[data-go]");
  if (link && !e.metaKey && !e.ctrlKey) { e.preventDefault(); go(link.dataset.go); return; }
  const home = e.target.closest("[data-home]");
  if (home) { e.preventDefault(); history.pushState({}, "", "/"); route(); }
});
$("#periodSel").addEventListener("change", async (e) => {
  state.period = e.target.value;
  state.gamesPage = 0;
  state.twin = null;
  if (archivesForPeriod().some((u) => !state.months.has(u))) {
    const token = ++state.loadToken;
    show("loading");
    try { await ensureGames(token); } catch (err) { showError("Something went wrong", err.message); return; }
    if (token !== state.loadToken) return;
    show("report");
  }
  renderReport();
});
$("#classSel").addEventListener("change", (e) => { state.tclass = e.target.value; state.gamesPage = 0; state.twin = null; renderReport(); });
$("#ratedSel").addEventListener("change", (e) => { state.rated = e.target.value; state.gamesPage = 0; renderReport(); });
$("#tabs").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  state.tab = b.dataset.tab;
  if (state.exFull) setExplorerFull(false);
  if (state.twinFull) setTwinFull(false);
  renderReport();
});
window.addEventListener("popstate", route);
/** Full screen = the explorer fills the window; also asks the browser for real full screen where allowed. */
function setExplorerFull(on) {
  state.exFull = on;
  document.body.classList.toggle("no-scroll", on);
  const card = $("#explorerCard");
  if (card) card.classList.toggle("fs", on);
  if (on && document.fullscreenEnabled && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
  if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  renderExplorer();
}
document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && state.exFull) setExplorerFull(false); });
document.addEventListener("keydown", (e) => {
  if (!$("#explorerCard") || state.tab !== "openings" || /input|select|textarea/i.test(e.target.tagName)) return;
  if (e.key === "Escape" && state.exFull) { setExplorerFull(false); return; }
  if (e.key === "ArrowLeft" && state.exPath.length) { state.exSel = null; state.exPath = state.exPath.slice(0, -1); renderExplorer(); e.preventDefault(); }
  if (e.key === "ArrowRight") { const btn = $("#explorerCard .board-controls [data-move]"); if (btn) { btn.click(); e.preventDefault(); } }
});

renderRecent();
route();

// Sidebar "Ratings" dropdown: open/close the rating tiles, remembered in this browser.
(function () {
  const btn = $("#ratingsToggle"), side = btn && btn.closest(".side");
  if (!btn) return;
  const set = (open) => { side.classList.toggle("ratings-closed", !open); btn.setAttribute("aria-expanded", String(open)); };
  try { set(localStorage.getItem("cr.ratingsShown") === "1"); } catch { set(false); }
  btn.addEventListener("click", () => {
    const open = side.classList.contains("ratings-closed");
    set(open);
    try { localStorage.setItem("cr.ratingsShown", open ? "1" : "0"); } catch { /* ignore */ }
  });
})();

// Filters tab: open/close its little menu; close when clicking elsewhere or pressing Esc.
(function () {
  const menu = $("#filterMenu"), btn = $("#filterBtn");
  const setOpen = (on) => { menu.classList.toggle("open", on); btn.setAttribute("aria-expanded", String(on)); };
  btn.addEventListener("click", (e) => { e.stopPropagation(); setOpen(!menu.classList.contains("open")); });
  document.addEventListener("click", (e) => { if (!e.target.closest("#filterMenu")) setOpen(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") setOpen(false); });
  // after a choice the tab redraws; keep the menu open so several filters can be changed in a row
  for (const id of ["#periodSel", "#classSel", "#ratedSel"]) $(id).addEventListener("change", () => setTimeout(() => setOpen(true), 0));
})();

// Light / dark mode switch, remembered in this browser.
$("#themeBtn").addEventListener("click", () => {
  const t = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  const root = document.documentElement;
  root.classList.add("theme-fade"); // colours glide to the new theme instead of snapping
  root.dataset.theme = t;
  setTimeout(() => root.classList.remove("theme-fade"), 450);
  try { localStorage.setItem("cr.theme", t); } catch { /* ignore */ }
});

// Colour gradient picker (Solar Flare, Lemon Lime Soda, Glacier, Ultra Violet), remembered in this browser.
(function () {
  const menu = $("#gradMenu"), btn = $("#gradBtn");
  const setOpen = (o) => { menu.classList.toggle("open", o); btn.setAttribute("aria-expanded", o); };
  const mark = () => {
    const g = document.documentElement.dataset.gradient || "none";
    for (const b of menu.querySelectorAll("[data-grad]")) b.setAttribute("aria-checked", b.dataset.grad === g);
  };
  mark();
  btn.addEventListener("click", (e) => { e.stopPropagation(); setOpen(!menu.classList.contains("open")); });
  menu.addEventListener("click", (e) => {
    const b = e.target.closest("[data-grad]");
    if (!b) return;
    const root = document.documentElement, g = b.dataset.grad;
    root.classList.add("theme-fade");
    if (g === "none") delete root.dataset.gradient; else root.dataset.gradient = g;
    setTimeout(() => root.classList.remove("theme-fade"), 450);
    try { localStorage.setItem("cr.gradient", g); } catch { /* ignore */ }
    mark();
    setOpen(false);
  });
  document.addEventListener("click", (e) => { if (!menu.contains(e.target)) setOpen(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") setOpen(false); });
})();
