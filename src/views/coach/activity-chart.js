// @ts-check
/* Revenus par mois (écran Paiements) : une barre par mois, « encaissé » en plein ; le mois en cours empile ce qui reste
   « attendu », en clair. SVG sans dépendance, montant encaissé au-dessus de chaque barre, infobulle au survol et au
   toucher, tableau caché pour les lecteurs d'écran. Montants en centimes. */
import { html, useRef, useState } from "../../lib/html.js";
import { useWidth } from "../../ui/charts.js";
import { eur, num } from "../../lib/format.js";
import { monthShort, monthLabel } from "./activity-data.js";

/** @typedef {import("./activity-data.js").MonthBar} MonthBar */

/** Montant court : « 1 240 € », « 12,4 k€ » ; barres serrées : « 12 k€ ». @param {number} c centimes @param {boolean} [tight] */
export function eurShort(c, tight = false) {
  const v = Math.round(c / 100);
  return v >= 10000 ? `${num(v / 1000, tight ? 0 : 1)} k€` : eur(v);
}

/** Barre aux coins du haut arrondis. @param {number} x @param {number} y @param {number} w @param {number} h @param {number} r */
function topRounded(x, y, w, h, r) {
  if (h <= 0) return "";
  const k = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + k}Q${x},${y} ${x + k},${y}H${x + w - k}Q${x + w},${y} ${x + w},${y + k}V${y + h}Z`;
}

/** @param {{ months: MonthBar[], label: string, height?: number }} p */
export function RevenueChart({ months, label, height = 176 }) {
  const ref = useRef(/** @type {HTMLDivElement|null} */ (null));
  const width = useWidth(ref, 320);
  const [sel, setSel] = useState(/** @type {number|null} */ (null));
  const top = 24, bottom = 24, ih = height - top - bottom;
  const n = Math.max(1, months.length);
  const max = Math.max(1, ...months.map(m => m.paid + m.expected));
  const gap = Math.max(8, Math.min(22, width / n / 3));
  const bw = Math.max(10, (width - gap * (n - 1)) / n);
  const H = (/** @type {number} */ v) => (v > 0 ? Math.max(3, (v / max) * ih) : 0);
  const base = top + ih;
  const last = months.length - 1;
  /** Au-dessus de sa barre, sans sortir du graphique (première et dernière barres). @param {number} mid @param {string} t */
  const inside = (mid, t) => { const half = t.length * 3.2; return Math.min(Math.max(mid, half), Math.max(half, width - half)); };
  const tip = sel != null ? months[sel] : null;
  return html`<div class="chart cc-rev" ref=${ref}>
    <svg width=${width} height=${height} role="img" aria-label=${label} onPointerLeave=${() => setSel(null)}>
      <line x1="0" x2=${width} y1=${base + 0.5} y2=${base + 0.5} stroke="var(--line-2)" stroke-width="1" />
      ${months.map((m, i) => {
        const x = i * (bw + gap);
        const hp = H(m.paid), he = m.expected > 0 ? Math.max(3, (m.expected / max) * ih) : 0;
        const dim = sel != null && sel !== i ? 0.5 : 1;
        const cur = i === last;
        const amount = m.paid > 0 ? eurShort(m.paid, bw + gap < 54) : "";
        return html`<g key=${m.ym} onPointerEnter=${() => setSel(i)} onPointerDown=${() => setSel(i)}>
          <rect x=${x - gap / 2} y="0" width=${bw + gap} height=${height} fill="transparent" />
          ${he > 0 && html`<path d=${topRounded(x + 0.75, base - hp - he + 0.75, bw - 1.5, he - 0.75, 5)} fill="var(--accent)" fill-opacity="0.16"
            stroke="var(--accent)" stroke-opacity="0.75" stroke-width="1.5" stroke-dasharray="3 3" opacity=${dim} />`}
          ${hp > 0 && html`<path d=${topRounded(x, base - hp, bw, hp, he > 0 ? 0 : 5)} fill="var(--accent)" opacity=${dim} />`}
          ${hp === 0 && he === 0 && html`<rect x=${x} y=${base - 2} width=${bw} height="2" rx="1" fill="var(--line-2)" />`}
          ${amount && html`<text x=${inside(x + bw / 2, amount)} y=${base - hp - he - 7} text-anchor="middle" font-size="11.5" font-weight=${cur ? 700 : 600}
            fill=${cur ? "var(--text)" : "var(--text-2)"} class="tnum">${amount}</text>`}
          <text x=${x + bw / 2} y=${height - 6} text-anchor="middle" font-size="11.5" font-weight=${cur ? 700 : 500}
            fill=${cur || sel === i ? "var(--text)" : "var(--text-3)"}>${monthShort(m.ym)}</text>
        </g>`;
      })}
    </svg>
    ${tip && sel != null && html`<div class="tip" style=${`left:${Math.min(Math.max(sel * (bw + gap) + bw / 2, 78), width - 78)}px`}>
      <div class="k">${monthLabel(tip.ym)}</div>
      <div>${eur(tip.paid / 100)} encaissés${tip.expected > 0 ? ` · ${eur(tip.expected / 100)} attendus` : ""}</div>
    </div>`}
    <div class="sr-only"><table><caption>${label}</caption><tbody>
      ${months.map(m => html`<tr key=${m.ym}><th scope="row">${monthLabel(m.ym)}</th>
        <td>${eur(m.paid / 100)} encaissés${m.expected > 0 ? `, ${eur(m.expected / 100)} attendus` : ""}</td></tr>`)}
    </tbody></table></div>
  </div>`;
}
