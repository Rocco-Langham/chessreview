/* ChessReview — Hand-rolled SVG charts and the tooltip. */
"use strict";

// =====================================================================
// Charts
// =====================================================================
const after = [];
let chartId = 0;

function niceStep(range, target) {
  const raw = range / target;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const n = raw / mag;
  return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * mag;
}

function lineChart(s, { height = 240, empty } = {}) {
  if (!s || !s.points.length) return `<div class="empty">${empty || "No rated games in this selection."}</div>`;
  const pts = s.points;
  const W = 900, H = height, L = 42, R = 10, T = 10, B = 26;
  let x0 = pts[0].x, x1 = pts[pts.length - 1].x;
  if (x1 === x0) { x0 -= DAY; x1 += DAY; }
  let y0 = Math.min(...pts.map((p) => p.y)), y1 = Math.max(...pts.map((p) => p.y));
  const step = niceStep(Math.max(40, y1 - y0), 4);
  y0 = Math.floor((y0 - step * 0.2) / step) * step;
  y1 = Math.ceil((y1 + step * 0.2) / step) * step;
  const sx = (x) => L + ((x - x0) / (x1 - x0)) * (W - L - R);
  const sy = (y) => T + (1 - (y - y0) / (y1 - y0)) * (H - T - B);
  let grid = "";
  for (let y = y0; y <= y1; y += step) grid += `<line class="gridline" x1="${L}" x2="${W - R}" y1="${sy(y)}" y2="${sy(y)}"/><text x="${L - 8}" y="${sy(y) + 4}" text-anchor="end">${y}</text>`;
  const span = x1 - x0;
  for (let i = 0; i <= 5; i++) {
    const t = x0 + (span * i) / 5, d = new Date(t);
    const time = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    const label = span > 400 * DAY ? `${MONTHS[d.getMonth()]} ${String(d.getFullYear()).slice(2)}` : span <= 1.5 * DAY ? time : span <= 8 * DAY ? `${DAYS[(d.getDay() + 6) % 7]} ${time}` : fmtDate(d, false);
    grid += `<text x="${sx(t)}" y="${H - 6}" text-anchor="${i === 0 ? "start" : i === 5 ? "end" : "middle"}">${label}</text>`;
  }
  const d = pts.map((p, i) => `${i ? "L" : "M"}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join("");
  const area = `${d}L${sx(pts[pts.length - 1].x).toFixed(1)},${H - B}L${sx(pts[0].x).toFixed(1)},${H - B}Z`;
  const id = "c" + ++chartId;
  after.push(() => {
    const root = document.getElementById(id);
    if (!root) return;
    const svg = root.querySelector("svg"), guide = root.querySelector(".guide"), dot = root.querySelector(".hover-dot"), tip = $("#tooltip");
    svg.addEventListener("mousemove", (e) => {
      const rect = svg.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * W;
      const t = x0 + ((x - L) / (W - L - R)) * (x1 - x0);
      let lo = 0, hi = pts.length - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (pts[mid].x < t) lo = mid + 1; else hi = mid; }
      if (lo > 0 && Math.abs(pts[lo - 1].x - t) < Math.abs(pts[lo].x - t)) lo--;
      const p = pts[lo];
      guide.setAttribute("x1", sx(p.x)); guide.setAttribute("x2", sx(p.x)); guide.setAttribute("opacity", 1);
      dot.setAttribute("cx", sx(p.x)); dot.setAttribute("cy", sy(p.y)); dot.setAttribute("r", 4);
      const pd = new Date(p.x);
      tip.innerHTML = `${fmtDate(pd)}${span <= 8 * DAY ? ` ${String(pd.getHours()).padStart(2, "0")}:${String(pd.getMinutes()).padStart(2, "0")}` : ""} · <b>${p.y}</b> ${esc(p.label || "")}`;
      tip.classList.remove("hidden");
      placeTip(e);
    });
    svg.addEventListener("mouseleave", () => { tip.classList.add("hidden"); guide.setAttribute("opacity", 0); dot.setAttribute("r", 0); });
  });
  return `<div class="chart" id="${id}"><svg viewBox="0 0 ${W} ${H}">
    <defs><linearGradient id="g${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${s.color}" stop-opacity=".18"/><stop offset="1" stop-color="${s.color}" stop-opacity="0"/></linearGradient></defs>
    ${grid}<path class="chart-area" d="${area}" fill="url(#g${id})"/><path class="chart-line" d="${d}" pathLength="1" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round"/>
    <line class="guide" y1="${T}" y2="${H - B}" stroke="#a99f95" stroke-dasharray="3 3" opacity="0"/><circle class="hover-dot" r="0" fill="${s.color}"/>
    <rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent"/></svg></div>`;
}

function columns(buckets, { height = 160, labelEvery = 1, winColors = null } = {}) {
  // winColors: a winScale() to colour bars by win %, or true to build one from these bars
  const sc = winColors === true ? winScale(buckets) : winColors || null;
  const W = 900, H = height, L = 30, R = 4, T = 8, B = 22;
  const max = Math.max(1, ...buckets.map((b) => b.n));
  const step = niceStep(max, 3);
  const top = Math.ceil(max / step) * step;
  const bw = (W - L - R) / buckets.length;
  const sy = (v) => T + (1 - v / top) * (H - T - B);
  let s = "";
  for (let v = 0; v <= top; v += step) s += `<line class="gridline" x1="${L}" x2="${W - R}" y1="${sy(v)}" y2="${sy(v)}"/><text x="${L - 6}" y="${sy(v) + 4}" text-anchor="end">${v}</text>`;
  buckets.forEach((b, i) => {
    const x = L + i * bw + bw * 0.18, w = bw * 0.64;
    const h = (b.n / top) * (H - T - B);
    const few = sc && sc.few(b);
    const tip = sc
      ? `${b.label}: ${b.n} game${b.n === 1 ? "" : "s"}${b.n ? ` · won ${Math.round(sc.winPct(b) * 100)}%${few ? " (too few games to judge)" : ""}` : ""}`
      : `${b.label}: ${b.n} games${b.n ? ` · ${Math.round(b.score)}% score` : ""}`;
    const col = !b.n ? "transparent" : sc ? sc.color(b) : b.score >= 55 ? "var(--win)" : b.score <= 45 ? "var(--loss)" : "#c9bfb4";
    s += `<rect x="${x}" y="${H - B - h}" width="${w}" height="${Math.max(h, 0)}" rx="2" fill="${col}"${few ? ` opacity=".3"` : ""}/><rect x="${L + i * bw}" y="${T}" width="${bw}" height="${H - T - B}" fill="transparent" data-tip="${esc(tip)}"/>`;
    if (i % labelEvery === 0) s += `<text x="${x + w / 2}" y="${H - 6}" text-anchor="middle">${esc(b.short || b.label)}</text>`;
  });
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}">${s}</svg></div>${sc ? sc.legend : ""}`;
}

/** 0..1 -> one of four solid colours: vermilion, honey, light green, green (green = best) */
const HEAT_COLORS = ["#e2401c", "#e0a458", "#8cc49f", "#2c9a58"];
const heatBand = (t) => Math.min(3, Math.max(0, Math.floor(t * 4)));
const heatColor = (t) => HEAT_COLORS[heatBand(t)];
const HEAT_MIN = 3; // 2 games or fewer: too few to judge
/** Shared win-% scale for "When they play" and "Score by hour": bands span this player's worst..best hour. */
function winScale(cells) {
  const winPct = (c) => (c.w || 0) / c.n;
  const judged = cells.filter((c) => c.n >= HEAT_MIN).map(winPct);
  const lo = judged.length ? Math.min(...judged) : 0, hi = judged.length ? Math.max(...judged) : 1;
  const span = hi - lo || 1;
  return {
    winPct,
    few: (c) => c.n > 0 && c.n < HEAT_MIN,
    color: (c) => heatColor((winPct(c) - lo) / span),
    legend: `<div class="heat-legend"><span class="heat-few"><i></i>${HEAT_MIN - 1} or fewer games</span>${HEAT_COLORS.map((col, i) => `<span class="heat-key"><i style="background:${col}"></i>${Math.round((lo + (span * i) / 4) * 100)}–${Math.round((lo + (span * (i + 1)) / 4) * 100)}%</span>`).join("")}</div>`,
  };
}

function heatmap(heat, scale) {
  const W = 900, cell = 28, L = 36, T = 2;
  const cw = (W - L) / 24;
  const sc = scale || winScale(heat.flat());
  const today = (new Date().getDay() + 6) % 7; // Mon = 0, like the rows
  let s = "";
  heat.forEach((row, d) => {
    s += `<text x="${L - 8}" y="${T + d * cell + cell / 2 + 4}" text-anchor="end"${d === today ? ` class="heat-today-label"` : ""}>${DAYS[d]}</text>`;
    row.forEach((c, h) => {
      const few = sc.few(c);
      const fill = c.n ? sc.color(c) : "var(--surface2)";
      const tip = `${DAYS[d]} ${hh(h)} — ${c.n} game${c.n === 1 ? "" : "s"}${c.n ? ` · won ${Math.round(sc.winPct(c) * 100)}%${few ? " (too few games to judge)" : ""}` : ""}`;
      s += `<rect class="heat-cell" x="${L + h * cw}" y="${T + d * cell}" width="${cw}" height="${cell}" rx="4" fill="${fill}"${few ? ` opacity=".3"` : ""} data-tip="${tip}"/>`;
    });
  });
  // outline today's row so it's easy to see what they usually do today
  s += `<rect class="heat-today" x="${L - 2}" y="${T + today * cell - 1}" width="${W - L + 2}" height="${cell + 2}" rx="6"/>`;
  for (let h = 0; h < 24; h += 3) s += `<text x="${L + h * cw + cw / 2}" y="${T + 7 * cell + 16}" text-anchor="middle">${hh(h)}</text>`;
  return `<div class="chart"><svg viewBox="0 0 ${W} ${T + 7 * cell + 22}" overflow="visible">${s}</svg></div>${sc.legend}`;
}

function scoreRows(rows, { labelWidth = 130 } = {}) {
  if (!rows.some((r) => r.n)) return `<div class="empty">No games.</div>`;
  return `<div class="bar-list">${rows.map((r) => `<div class="bar-row" style="grid-template-columns:${labelWidth}px 1fr 80px"><span>${r.label}</span>${wdlBar(r)}<span class="n">${r.n ? `${scoreTxt(r)} · ${r.n}` : "—"}</span></div>`).join("")}</div>`;
}

function barList(rows, total, color) {
  if (!rows.length) return `<div class="empty">None.</div>`;
  return `<div class="bar-list">${rows.slice(0, 5).map(([label, v]) => `<div class="bar-row" style="grid-template-columns:110px 1fr 44px"><span>${esc(label)}</span><div class="track"><div class="fill" style="width:${(v / total) * 100}%;background:${color}"></div></div><span class="n">${pct(v, total)}%</span></div>`).join("")}</div>`;
}

function placeTip(e) {
  const tip = $("#tooltip");
  const x = Math.min(e.clientX + 14, window.innerWidth - tip.offsetWidth - 8);
  const y = e.clientY + 16 + tip.offsetHeight > window.innerHeight ? e.clientY - tip.offsetHeight - 10 : e.clientY + 16;
  tip.style.left = x + "px";
  tip.style.top = y + "px";
}
document.addEventListener("mouseover", (e) => {
  const el = e.target.closest && e.target.closest("[data-tip]");
  const tip = $("#tooltip");
  if (!el) { if (!e.target.closest || !e.target.closest(".chart svg")) tip.classList.add("hidden"); return; }
  tip.textContent = el.getAttribute("data-tip");
  tip.classList.remove("hidden");
  placeTip(e);
});
document.addEventListener("mousemove", (e) => { if (e.target.closest && e.target.closest("[data-tip]")) placeTip(e); });
