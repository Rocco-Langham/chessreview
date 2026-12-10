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
    <line class="guide" y1="${T}" y2="${H - B}" stroke="#b5bac3" stroke-dasharray="3 3" opacity="0"/><circle class="hover-dot" r="0" fill="${s.color}"/>
    <rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent"/></svg></div>`;
}

function columns(buckets, { height = 160, labelEvery = 1 } = {}) {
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
    const tip = `${b.label}: ${b.n} games${b.n ? ` · ${Math.round(b.score)}% score` : ""}`;
    const col = b.n ? (b.score >= 55 ? "var(--win)" : b.score <= 45 ? "var(--loss)" : "#c3c7ce") : "transparent";
    s += `<rect x="${x}" y="${H - B - h}" width="${w}" height="${Math.max(h, 0)}" rx="2" fill="${col}"/><rect x="${L + i * bw}" y="${T}" width="${bw}" height="${H - T - B}" fill="transparent" data-tip="${esc(tip)}"/>`;
    if (i % labelEvery === 0) s += `<text x="${x + w / 2}" y="${H - 6}" text-anchor="middle">${esc(b.short || b.label)}</text>`;
  });
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}">${s}</svg></div>`;
}

/** 0..1 -> red -> yellow -> green -> blue (blue = best) */
const HEAT_STOPS = [[229, 72, 77], [245, 197, 66], [76, 175, 80], [59, 130, 246]];
function heatColor(t) {
  const stops = HEAT_STOPS;
  const x = Math.min(0.999, Math.max(0, t)) * (stops.length - 1);
  const i = Math.floor(x), f = x - i;
  const c = stops[i].map((v, k) => Math.round(v + (stops[i + 1][k] - v) * f));
  return `rgb(${c.join(",")})`;
}

function heatmap(heat) {
  const W = 900, cell = 28, L = 36, T = 2;
  const cw = (W - L) / 24;
  let s = "";
  // colour = win percentage, stretched over this player's own worst..best hour
  // (hours with fewer than MIN games are too noisy to judge, so they're drawn faded)
  const MIN = 3;
  const winPct = (c) => (c.w || 0) / c.n;
  const judged = heat.flat().filter((c) => c.n >= MIN).map(winPct);
  const lo = judged.length ? Math.min(...judged) : 0, hi = judged.length ? Math.max(...judged) : 1;
  const span = hi - lo || 1;
  heat.forEach((row, d) => {
    s += `<text x="${L - 8}" y="${T + d * cell + cell / 2 + 4}" text-anchor="end">${DAYS[d]}</text>`;
    row.forEach((c, h) => {
      const few = c.n > 0 && c.n < MIN;
      const fill = c.n ? heatColor((winPct(c) - lo) / span) : "var(--surface2)";
      const tip = `${DAYS[d]} ${hh(h)} — ${c.n} game${c.n === 1 ? "" : "s"}${c.n ? ` · won ${Math.round(winPct(c) * 100)}%${few ? " (too few games to judge)" : ""}` : ""}`;
      s += `<rect class="heat-cell" x="${L + h * cw}" y="${T + d * cell}" width="${cw}" height="${cell}" rx="4" fill="${fill}"${few ? ` opacity=".3"` : ""} data-tip="${tip}"/>`;
    });
  });
  for (let h = 0; h < 24; h += 3) s += `<text x="${L + h * cw + cw / 2}" y="${T + 7 * cell + 16}" text-anchor="middle">${hh(h)}</text>`;
  return `<div class="chart"><svg viewBox="0 0 ${W} ${T + 7 * cell + 22}">${s}</svg></div>
    <div class="heat-legend"><span class="heat-few"><i></i>Under ${MIN} games</span><span>Won ${Math.round(lo * 100)}%</span><i style="background:linear-gradient(90deg, ${HEAT_STOPS.map((c) => `rgb(${c.join(",")})`).join(", ")})"></i><span>Won ${Math.round(hi * 100)}%</span></div>`;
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
