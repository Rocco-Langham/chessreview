/* ChessReview — Shared helpers (formatting, W/D/L maths) and the API client. */
"use strict";

// =====================================================================
// Helpers
// =====================================================================
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pct = (n, d) => (d ? Math.round((n / d) * 100) : 0);
const fmt = (n) => (n == null || Number.isNaN(n) ? "—" : Math.round(n).toLocaleString());
const fmt1 = (n) => (n == null || Number.isNaN(n) ? "—" : (Math.round(n * 10) / 10).toFixed(1));
const sum = (arr, f = (x) => x) => arr.reduce((a, x) => a + f(x), 0);
const avg = (arr, f = (x) => x) => (arr.length ? sum(arr, f) / arr.length : null);
const DAY = 86400000;
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const CLASSES = ["bullet", "blitz", "rapid", "daily"];
const CLASS_META = {
  bullet: { label: "Bullet", color: "#e2401c" },
  blitz: { label: "Blitz", color: "#d99a2b" },
  rapid: { label: "Rapid", color: "#a6744d" },
  daily: { label: "Daily", color: "#5a3b26" },
};

const fmtDate = (d, withYear = true) => `${d.getDate()} ${MONTHS[d.getMonth()]}${withYear ? " " + d.getFullYear() : ""}`;
const fmtTime = (d) => d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const hh = (h) => `${String(h).padStart(2, "0")}:00`;
function timeAgo(ts) {
  const s = Math.max(0, (Date.now() - ts) / 1000);
  const units = [["year", 31536000], ["month", 2592000], ["week", 604800], ["day", 86400], ["hour", 3600], ["minute", 60]];
  for (const [u, n] of units) if (s >= n) { const v = Math.floor(s / n); return `${v} ${u}${v > 1 ? "s" : ""} ago`; }
  return "just now";
}
function wdl(list) {
  const r = { w: 0, d: 0, l: 0, n: list.length };
  for (const g of list) r[g.outcome[0]]++;
  r.score = r.n ? ((r.w + r.d / 2) / r.n) * 100 : null;
  return r;
}
function wdlBar(r, cls = "") {
  if (!r.n) return `<div class="wdl ${cls}"></div>`;
  return `<div class="wdl ${cls}" data-tip="${r.w} won · ${r.d} drawn · ${r.l} lost"><div class="w" style="width:${(r.w / r.n) * 100}%"></div><div class="d" style="width:${(r.d / r.n) * 100}%"></div><div class="l" style="width:${(r.l / r.n) * 100}%"></div></div>`;
}
const scoreClass = (s) => (s == null ? "" : s >= 55 ? "win" : s <= 45 ? "loss" : "");
const scoreTxt = (r) => (r.n ? `<b class="${scoreClass(r.score)}">${Math.round(r.score)}%</b>` : "—");
function groupBy(list, key) {
  const m = new Map();
  for (const x of list) {
    const k = typeof key === "function" ? key(x) : x[key];
    if (k == null) continue;
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(x);
  }
  return m;
}
function confidence(n) {
  if (n >= 30) return `<span class="conf strong">${n} games</span>`;
  return `<span class="conf">${n} games${n < 10 ? " · small sample" : ""}</span>`;
}
/** Format SAN plies as "1.e4 e5 2.Nf3", starting at ply index `from`. */
function fmtLine(plies, from = 0) {
  const out = [];
  plies.forEach((p, i) => {
    const idx = from + i;
    const n = Math.floor(idx / 2) + 1;
    if (idx % 2 === 0) out.push(`${n}.${p}`);
    else out.push(i === 0 ? `${n}…${p}` : p);
  });
  return out.join(" ");
}

// =====================================================================
// API
// =====================================================================
/** fresh: ask the server to skip its short cache (used by "Reload latest games"). */
async function api(path, tries = 4, fresh = false) {
  for (let i = 0; ; i++) {
    const res = await fetch("/api/" + path + (fresh ? "?fresh=1" : ""));
    let data = null;
    try { data = await res.json(); } catch { /* ignore */ }
    if (res.ok) return data;
    // the server asked us to wait: do so (up to 15s) and try again
    const wait = Number(res.headers.get("Retry-After"));
    if ((res.status === 429 || res.status === 503) && wait && i < tries - 1) {
      await new Promise((r) => setTimeout(r, Math.min(wait, 15) * 1000));
      continue;
    }
    const err = new Error((data && (data.error || data.message)) || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
}

/** The numbers countUp animates, in page order (used to count from old values after a filter change). */
const COUNT_SEL = ".stat .v, .open-tile .s b";
function countValues(root) {
  return [...root.querySelectorAll(COUNT_SEL)].map((el) => {
    const m = el.textContent.trim().match(/^([+-]?)([\d,]+(?:\.\d+)?)/);
    return m ? { sign: m[1], mag: parseFloat(m[2].replace(/,/g, "")) } : null;
  });
}

/** Numbers in big stat boxes count up when a view appears: from zero, or from `from[i]` (their old values). */
function countUp(root, from) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const els = [...root.querySelectorAll(COUNT_SEL)];
  const sameShape = from && from.length === els.length;
  for (const [idx, el] of els.entries()) {
    const txt = el.textContent.trim();
    const m = txt.match(/^([+-]?)([\d,]+(?:\.\d+)?)(.*)$/);
    if (!m) continue;
    const target = parseFloat(m[2].replace(/,/g, ""));
    const old = sameShape ? from[idx] : null;
    const start = old && old.sign === m[1] ? old.mag : 0;
    if (from && start === target) continue; // unchanged by the filter: leave it still
    const decimals = (m[2].split(".")[1] || "").length;
    const commas = m[2].includes(",") || start >= 1000;
    const t0 = performance.now(), dur = from ? 650 : 900;
    const step = (now) => {
      const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      if (p >= 1 || !el.isConnected) { if (el.isConnected) el.textContent = txt; return; }
      let v = (start + (target - start) * e).toFixed(decimals);
      if (commas) v = Number(v).toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
      el.textContent = m[1] + v + m[3];
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
}
