/* ChessReview — "This is me": remember your own chess.com account in this browser. */
"use strict";

const ME_KEY = "cr_me";

function getMe() {
  try { return JSON.parse(localStorage.getItem(ME_KEY) || "null"); } catch { return null; }
}
function setMe(profile) {
  if (profile) localStorage.setItem(ME_KEY, JSON.stringify({ username: profile.username, avatar: profile.avatar || null, title: profile.title || null }));
  else localStorage.removeItem(ME_KEY);
  renderMe();
}
const isMe = () => {
  const me = getMe();
  return !!(me && state.user && me.username.toLowerCase() === state.user);
};

/** Home screen card + top bar shortcut + "improve" tab, all driven by who "me" is. */
function renderMe() {
  const me = getMe();
  const slot = $("#meCard");
  if (slot) {
    slot.innerHTML = me ? `
      <div class="me-card">
        ${me.avatar ? `<img class="avatar sm" src="${esc(me.avatar)}" alt="">` : `<div class="avatar sm">♟</div>`}
        <div class="me-text">
          <div class="label-eyebrow">Welcome back</div>
          <div class="me-name">${me.title ? `<span class="title-badge">${esc(me.title)}</span> ` : ""}${esc(me.username)}</div>
        </div>
        <div class="me-actions">
          <button class="btn btn-play" data-me-go="overview">My review →</button>
          <button class="btn btn-ghost" data-me-go="improve">📈 How I can improve</button>
          <button class="me-forget" data-me-forget title="Forget me on this browser">Not you?</button>
        </div>
      </div>` : "";
    slot.hidden = !me;
  }
  const top = $("#meTop");
  if (top) {
    top.hidden = !me;
    if (me) top.innerHTML = `${me.avatar ? `<img src="${esc(me.avatar)}" alt="">` : "★"}<span>Me</span>`;
  }
  // the improve tab only appears on your own profile
  const tab = $('#tabs [data-tab="improve"]');
  if (tab) tab.hidden = !isMe();
  if (!isMe() && state.tab === "improve" && $("#report") && !$("#report").hidden) { state.tab = "overview"; renderReport(); }
}

function goMe(tab) {
  const me = getMe();
  if (!me) return;
  const u = me.username.toLowerCase();
  history.pushState({}, "", `/u/${encodeURIComponent(u)}${tab && tab !== "overview" ? `?tab=${tab}` : ""}`);
  if (state.user === u) { state.tab = tab || "overview"; route(); }
  else route();
}

document.addEventListener("click", (e) => {
  const go = e.target.closest("[data-me-go]");
  if (go) { goMe(go.dataset.meGo); return; }
  if (e.target.closest("#meTop")) { goMe("overview"); return; }
  if (e.target.closest("[data-me-forget]")) { setMe(null); return; }
  const set = e.target.closest("[data-me-set]");
  if (set && state.profile) {
    if (set.dataset.meSet === "1") { setMe(state.profile); state.tab = "improve"; }
    else setMe(null);
    renderReport();
  }
});
