// @ts-check
/* Courbe des charges d'un exercice, records marqués (le graphique partagé ne sait pas marquer des points).
   Toucher ou survoler un point affiche la séance ; un tableau caché reprend tout pour les lecteurs d'écran. */
import { html, useRef, useState, useMemo } from "../../lib/html.js";
import { axisRoom, useWidth } from "../../ui/charts.js";
import { fmtDM } from "../../lib/dates.js";

/** @typedef {{ date: string, y: number, text: string, pr: boolean }} LoadPoint */

/** Graduations rondes. @param {number} min @param {number} max @param {number} n */
function ticks(min, max, n = 4) {
  if (!(max > min)) return [min];
  const raw = (max - min) / n, mag = 10 ** Math.floor(Math.log10(raw)), f = raw / mag;
  const step = (f >= 5 ? 10 : f >= 2 ? 5 : f >= 1 ? 2 : 1) * mag;
  const out = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}

/**
 * `legend` : nom des points dans la légende (« Ta meilleure série » en Essentiel).
 * @param {{ points: LoadPoint[], label: string, fmt: (v: number) => string, height?: number, legend?: string }} p
 */
export function LoadChart({ points, label, fmt, height = 190, legend = "Meilleure série du jour" }) {
  const ref = useRef(/** @type {HTMLDivElement|null} */ (null));
  const width = useWidth(ref);
  const [sel, setSel] = useState(/** @type {number|null} */ (null));
  const geo = useMemo(() => {
    if (!points.length) return null;
    const ys = points.map(p => p.y);
    let min = Math.min(...ys), max = Math.max(...ys);
    if (max - min < 1e-9) { min -= 1; max += 1; }
    const pad = (max - min) * 0.15;
    min = Math.max(0, min - pad); max += pad;
    const tk = ticks(min, max, 4);
    const left = axisRoom(tk.map(fmt)), right = 14, top = 14, bottom = 26;
    const iw = Math.max(40, width - left - right), ih = height - top - bottom;
    const n = Math.max(1, points.length - 1);
    const X = (/** @type {number} */ i) => left + (points.length === 1 ? iw / 2 : (i / n) * iw);
    const Y = (/** @type {number} */ v) => top + ih - ((v - min) / (max - min)) * ih;
    return { tk, left, top, iw, ih, X, Y };
  }, [points, width, height]);
  if (!geo) return html`<div class="chart" ref=${ref}><div class="empty small" style="padding:24px">Pas encore de données.</div></div>`;
  const { tk, left, top, iw, ih, X, Y } = geo;
  const path = points.map((p, i) => `${i ? "L" : "M"}${X(i).toFixed(1)},${Y(p.y).toFixed(1)}`).join("");
  const area = `${path}L${X(points.length - 1).toFixed(1)},${(top + ih).toFixed(1)}L${X(0).toFixed(1)},${(top + ih).toFixed(1)}Z`;
  const pick = (/** @type {PointerEvent} */ e) => {
    const r = /** @type {Element} */ (e.currentTarget).getBoundingClientRect();
    const x = (e.clientX - r.left) * (width / (r.width || width));
    const i = Math.round(((x - left) / Math.max(1, iw)) * Math.max(1, points.length - 1));
    setSel(Math.max(0, Math.min(points.length - 1, i)));
  };
  const labelIdx = points.length <= 1 ? [0] : [0, points.length - 1];
  const cur = sel != null ? points[sel] : null;
  return html`<div class="chart sa-loadchart" ref=${ref}>
    <svg width=${width} height=${height} role="img" aria-label=${label}
        onPointerMove=${pick} onPointerDown=${pick} onPointerLeave=${() => setSel(null)}>
      <defs>
        <linearGradient id="sa-load-fill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stop-color="var(--accent)" stop-opacity=".22" />
          <stop offset="100%" stop-color="var(--accent)" stop-opacity="0" />
        </linearGradient>
      </defs>
      ${tk.map(v => html`<g key=${v}>
        <line x1=${left} x2=${left + iw} y1=${Y(v)} y2=${Y(v)} stroke="var(--line)" stroke-width="1" />
        <text x=${left - 8} y=${Y(v) + 4} text-anchor="end" font-size="11" fill="var(--text-3)" class="tnum">${fmt(v)}</text>
      </g>`)}
      ${labelIdx.map(i => html`<text key=${`x${i}`} x=${X(i)} y=${top + ih + 18} text-anchor=${points.length > 1 ? (i === 0 ? "start" : "end") : "middle"} font-size="11" fill="var(--text-3)">${fmtDM(points[i].date)}</text>`)}
      ${points.length > 1 && html`<path d=${area} fill="url(#sa-load-fill)" />`}
      ${points.length > 1 && html`<path d=${path} fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />`}
      ${points.map((p, i) => p.pr
        ? html`<g key=${i}>
            <circle cx=${X(i)} cy=${Y(p.y)} r="7" fill="var(--surface)" stroke="var(--warn)" stroke-width="2.5" />
            <circle cx=${X(i)} cy=${Y(p.y)} r="3" fill="var(--warn)" />
          </g>`
        : html`<circle key=${i} cx=${X(i)} cy=${Y(p.y)} r="3.5" fill="var(--accent)" stroke="var(--surface)" stroke-width="1.5" />`)}
      ${sel != null && cur && html`<g>
        <line x1=${X(sel)} x2=${X(sel)} y1=${top} y2=${top + ih} stroke="var(--text-3)" stroke-width="1" />
        <circle cx=${X(sel)} cy=${Y(cur.y)} r="6" fill="var(--accent)" stroke="var(--surface)" stroke-width="2" />
      </g>`}
    </svg>
    ${cur && sel != null && html`<div class="tip" style=${`left:${Math.min(Math.max(X(sel), 70), width - 70)}px`}>
      <div class="k">${fmtDM(cur.date)}</div><div class="tnum">${cur.text}${cur.pr ? " · record" : ""}</div>
    </div>`}
    <div class="chart-legend" aria-hidden="true">
      <span><span class="sw dot" style="background:var(--accent)"></span>${legend}</span>
      <span><span class="sa-sw-pr"></span>Record</span>
    </div>
    <div class="sr-only"><table><caption>${label}</caption><thead><tr><th>Date</th><th>${legend}</th><th>Record</th></tr></thead>
      <tbody>${points.map((p, i) => html`<tr key=${i}><td>${fmtDM(p.date)}</td><td>${p.text}</td><td>${p.pr ? "oui" : "non"}</td></tr>`)}</tbody>
    </table></div>
  </div>`;
}
