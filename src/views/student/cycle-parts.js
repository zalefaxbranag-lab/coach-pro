// @ts-check
/* « Mon cycle », les images : l'anneau du jour, et la courbe du ressenti d'un cycle à l'autre. Rose : le cycle. Ni ovulation, ni fertilité. */
import { html, useRef } from "../../lib/html.js";
import { fmtDM, diffDays } from "../../lib/dates.js";
import { joinFr, plural } from "../../lib/format.js";
import { useWidth } from "../../ui/charts.js";
import { Icon } from "../../ui/icons.js";
import { feelLabel } from "./cycle-insight.js";
import { FEEL_TONE } from "./cycle-note.js";
import { NB } from "./settings-words.js";

/** @typedef {import("../../engine/cycle.js").CycleInfo} CycleInfo */
/** @typedef {import("./cycle-insight.js").CycleCurve} CycleCurve */

/**
 * Le cycle en rond : les jours de règles en plein, les jours passés en pâle, un repère sur aujourd'hui.
 * @param {{ info: CycleInfo, flow: number, size?: number }} p  flow : jours de règles notés, depuis le premier
 */
export function CycleRing({ info, flow, size = 124 }) {
  const width = 12, mid = size / 2, r = mid - width / 2 - 2, day = info.day || 0;
  const of = Math.max(info.avgLength || 28, day), c = 2 * Math.PI * r;
  const at = (/** @type {number} */ d) => { const a = -Math.PI / 2 + (2 * Math.PI * d) / of; return { x: mid + r * Math.cos(a), y: mid + r * Math.sin(a) }; };
  const now = at(day - 0.5);
  /** @param {number} days @param {string} cls */
  const arc = (days, cls) => days > 0 && html`<circle class=${cls} cx=${mid} cy=${mid} r=${r} stroke-width=${width} stroke-dasharray=${c.toFixed(1)}
    style=${`--c:${c.toFixed(1)}px;stroke-dashoffset:${(c * (1 - Math.min(1, days / of))).toFixed(1)}px`} transform=${`rotate(-90 ${mid} ${mid})`} />`;
  return html`<span class="ring rose sc-cy-ring" style=${`width:${size}px;height:${size}px`} aria-hidden="true">
    <svg width=${size} height=${size} viewBox=${`0 0 ${size} ${size}`}>
      <circle class="ring-t" cx=${mid} cy=${mid} r=${r} stroke-width=${width} />
      ${arc(day - 0.5, "ring-v soft")}
      ${arc(Math.min(flow, day), "ring-v")}
      ${day > 0 && html`<circle class="sc-cy-ring-now" cx=${now.x} cy=${now.y} r=${width / 2 + 2} />`}
    </svg>
    <span class="ring-in">${day ? html`<span class="sc-cy-ring-k">Jour</span><b class="sc-cycle-day">${day}</b>` : html`<${Icon} name="droplet" size=${34} />`}</span>
  </span>`;
}

/** « vers le 8 janv. », et le retard dit sans alarmer. @param {{ info: CycleInfo, today: string }} p */
export function NextLine({ info, today }) {
  if (!info.nextPeriod) return null;
  const late = info.nextPeriod < today, left = diffDays(today, info.nextPeriod);
  return html`<div class="sc-cy-next">
    <div class="sc-cy-next-t">${late ? "Règles attendues" : "Prochaines règles"} vers le${NB}${fmtDM(info.nextPeriod).replace(" ", NB)}</div>
    <div class="small sub">${late ? "Les cycles varient d'un mois à l'autre." : left === 0 ? "C'est une estimation : autour d'aujourd'hui." : `Estimation : dans ${plural(left, "jour")}.`}</div>
  </div>`;
}

/**
 * Le ressenti, jour par jour du cycle : trois hauteurs (Bien, Moyen, Difficile), les jours de règles en fond, les séances faites dessous.
 * @param {{ curve: CycleCurve, day?: number, coach?: boolean }} p  day : le jour d'aujourd'hui ; coach : lue par son coach
 */
export function FeelCurve({ curve, day, coach = false }) {
  const ref = useRef(/** @type {HTMLDivElement|null} */ (null)), w = useWidth(ref);
  const left = 62, right = 10, top = 12, mid = 78, H = 142, n = curve.days.length;
  const X = (/** @type {number} */ d) => left + ((w - left - right) * (d - 1)) / Math.max(1, n - 1);
  const Y = (/** @type {number} */ f) => top + ((3 - f) * (mid - top)) / 2;
  const pts = curve.days.filter(d => d.n), done = curve.days.filter(d => d.sessions);
  const flow = curve.days.filter(d => d.period).reduce((m, d) => Math.max(m, d.day), 0), half = (w - left - right) / Math.max(1, n - 1) / 2;
  const said = pts.map(d => `jour ${d.day} : ${feelLabel(Math.round(d.feel)).toLowerCase()}`).join(", ");
  const marks = [1, 7, 14, 21, 28, 35].filter(d => d <= n);
  return html`<div class="chart sc-cy-curve" ref=${ref}>
    <svg width=${w} height=${H} role="img" aria-label=${`${coach ? "Son" : "Ton"} ressenti selon le jour du cycle. ${said || "Rien de noté"}.${done.length ? ` Séances faites les jours ${joinFr(done.map(d => String(d.day)))}.` : ""}`}>
      ${flow > 0 && html`<rect class="sc-cy-curve-flow" x=${X(1) - Math.min(half, 6)} y=${top - 8} width=${X(flow) - X(1) + 2 * Math.min(half, 6)} height=${mid - top + 16} rx="8" />`}
      ${[3, 2, 1].map(f => html`<g key=${f}><line x1=${left} x2=${w - right} y1=${Y(f)} y2=${Y(f)} stroke="var(--line)" />
        <text x=${left - 12} y=${Y(f) + 4} text-anchor="end" font-size="11" fill="var(--text-3)">${feelLabel(f)}</text></g>`)}
      ${day && day <= n && html`<line x1=${X(day)} x2=${X(day)} y1=${top - 8} y2=${mid + 34} stroke="var(--text-3)" stroke-dasharray="3 4" />`}
      ${pts.length > 1 && html`<path class="sc-cy-curve-l" d=${pts.map((d, i) => `${i ? "L" : "M"}${X(d.day).toFixed(1)} ${Y(d.feel).toFixed(1)}`).join("")} />`}
      ${pts.map(d => html`<circle key=${d.day} class=${`sc-cy-curve-p ${FEEL_TONE[Math.round(d.feel)]}`} cx=${X(d.day)} cy=${Y(d.feel)} r="5" />`)}
      <text x=${left - 12} y=${mid + 28} text-anchor="end" font-size="11" fill="var(--text-3)">Séances</text>
      ${done.map(d => html`<rect key=${d.day} class="sc-cy-curve-s" x=${X(d.day) - 3.5} y=${mid + 20} width="7" height="9" rx="2.5" />`)}
      ${marks.map(d => html`<text key=${d} x=${X(d)} y=${H - 6} text-anchor="middle" font-size="11" fill="var(--text-3)" class="tnum">J${d}</text>`)}
    </svg>
    <div class="chart-legend" aria-hidden="true"><span><i class="sw sc-sw-flow"></i>Règles</span><span><i class="sw sc-sw-s"></i>Séance faite</span>${day && day <= n && html`<span><i class="sw sc-sw-now"></i>Aujourd'hui</span>`}</div>
  </div>`;
}
