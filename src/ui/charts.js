// @ts-check
/* Graphiques SVG sans dépendance : une seule échelle, traits fins, infobulle au survol et au toucher, tableau
   accessible caché. Les textes utilisent les couleurs de texte, jamais la couleur de la série. */
import { html, useState, useRef, useLayoutEffect, useMemo } from "../lib/html.js";

/** Largeur réelle d'un élément (ResizeObserver). @param {{current: Element|null}} ref @param {number} [initial] */
export function useWidth(ref, initial = 320) {
  const [w, setW] = useState(initial);
  // Mesure avant l'affichage : pas de premier dessin à la mauvaise largeur.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    // clientWidth : taille de mise en page, insensible aux transformations (cadre « téléphone » mis à l'échelle).
    const set = () => { const r = /** @type {HTMLElement} */ (el).clientWidth; if (r > 0) setW(Math.round(r)); };
    set();
    if (typeof ResizeObserver !== "function") return undefined;
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return w;
}

/** Graduations « rondes ». @param {number} min @param {number} max @param {number} n */
function ticks(min, max, n = 4) {
  if (!(max > min)) return [min];
  const raw = (max - min) / n, mag = 10 ** Math.floor(Math.log10(raw)), f = raw / mag;
  const step = (f >= 5 ? 10 : f >= 2 ? 5 : f >= 1 ? 2 : 1) * mag;
  const out = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}

/**
 * Marge de gauche d'une courbe : la place de sa graduation la plus longue, écrite en 11 px. Trop étroite, elle en mangeait le début :
 * « 10,5 min » se lisait « 0,5 min ». @param {string[]} labels
 */
export const axisRoom = labels => Math.max(40, Math.ceil(Math.max(0, ...labels.map(l => String(l).length)) * 6.2) + 10);

/**
 * Petite courbe de tendance.
 * @param {{ values: (number|null|undefined)[], width?: number, height?: number, color?: string, label: string }} p
 */
export function Sparkline({ values, width = 96, height = 28, color = "var(--accent)", label }) {
  const pts = values.map((v, i) => [i, v]).filter(([, v]) => Number.isFinite(v));
  if (pts.length < 2) return html`<svg width=${width} height=${height} role="img" aria-label=${label}><line x1="0" x2=${width} y1=${height / 2} y2=${height / 2} stroke="var(--line-2)" stroke-width="2" stroke-dasharray="3 4" /></svg>`;
  const ys = pts.map(p => /** @type {number} */ (p[1]));
  const min = Math.min(...ys), max = Math.max(...ys), span = max - min || 1;
  const n = values.length - 1 || 1, pad = 3;
  const X = (/** @type {number} */ i) => pad + (i / n) * (width - pad * 2);
  const Y = (/** @type {number} */ v) => height - pad - ((v - min) / span) * (height - pad * 2);
  const d = pts.map(([i, v], k) => `${k ? "L" : "M"}${X(/** @type {number} */ (i)).toFixed(1)},${Y(/** @type {number} */ (v)).toFixed(1)}`).join("");
  const last = pts[pts.length - 1];
  return html`<svg width=${width} height=${height} viewBox=${`0 0 ${width} ${height}`} role="img" aria-label=${label}>
    <path d=${d} fill="none" stroke=${color} stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
    <circle cx=${X(/** @type {number} */ (last[0]))} cy=${Y(/** @type {number} */ (last[1]))} r="3" fill=${color} stroke="var(--surface)" stroke-width="2" />
  </svg>`;
}

/**
 * Courbe (ex. poids : pesées en points + moyenne 7 jours en trait).
 * @param {{ points: {x: string, y: number|null|undefined}[], avg?: {x: string, y: number|null|undefined}[],
 *   goal?: number|null, height?: number, fmt?: (v: number) => string, fmtY?: (v: number) => string, fmtX?: (x: string) => string, label: string,
 *   seriesLabel?: string, avgLabel?: string, color?: string, zeroBased?: boolean }} p  fmtY : l'axe, écrit plus court que le reste
 */
export function LineChart({ points, avg, goal, height = 180, fmt = v => String(Math.round(v * 10) / 10), fmtY = fmt, fmtX = x => x, label, seriesLabel = "Valeurs", avgLabel = "Moyenne", color = "var(--accent)", zeroBased = false }) {
  const ref = useRef(/** @type {HTMLDivElement|null} */ (null));
  const width = useWidth(ref);
  const [hover, setHover] = useState(/** @type {number|null} */ (null));
  const xs = points.map(p => p.x);
  const all = [...points.map(p => p.y), ...(avg || []).map(p => p.y), ...(Number.isFinite(goal) ? [goal] : [])].filter(v => Number.isFinite(v));
  const geo = useMemo(() => {
    if (!all.length) return null;
    let min = Math.min(...all), max = Math.max(...all);
    if (zeroBased) min = Math.min(0, min);
    if (max - min < 1e-9) { min -= 1; max += 1; }
    const padV = (max - min) * 0.12; min -= zeroBased && min === 0 ? 0 : padV; max += padV;
    const tk = ticks(min, max, 4);
    const left = axisRoom(tk.map(fmtY)), right = 10, top = 12, bottom = 26;
    const iw = Math.max(40, width - left - right), ih = height - top - bottom;
    const n = Math.max(1, xs.length - 1);
    const X = (/** @type {number} */ i) => left + (xs.length === 1 ? iw / 2 : (i / n) * iw);
    const Y = (/** @type {number} */ v) => top + ih - ((v - min) / (max - min)) * ih;
    return { min, max, tk, left, top, iw, ih, X, Y };
  }, [width, height, points, avg, goal]);
  if (!geo) return html`<div class="chart" ref=${ref}><div class="empty small" style="padding:24px">Pas encore de données.</div></div>`;
  const { tk, left, top, iw, ih, X, Y } = geo;
  const avgPath = (avg || []).reduce((acc, p, i) => (Number.isFinite(p.y) ? `${acc}${acc && !acc.endsWith("|") ? "L" : "M"}${X(i).toFixed(1)},${Y(/** @type {number} */ (p.y)).toFixed(1)}` : `${acc}|`), "").replace(/\|/g, "");
  const onMove = (/** @type {PointerEvent} */ e) => {
    const r = /** @type {Element} */ (e.currentTarget).getBoundingClientRect();
    const x = (e.clientX - r.left) * (width / (r.width || width));
    const i = Math.round(((x - left) / Math.max(1, iw)) * Math.max(1, xs.length - 1));
    setHover(Math.max(0, Math.min(xs.length - 1, i)));
  };
  const hv = hover != null ? points[hover] : null;
  const ha = hover != null && avg ? avg[hover] : null;
  const labelIdx = xs.length <= 1 ? [0] : [0, Math.floor((xs.length - 1) / 2), xs.length - 1];
  return html`<div class="chart" ref=${ref}>
    <svg width=${width} height=${height} role="img" aria-label=${label}
        onPointerMove=${onMove} onPointerDown=${onMove} onPointerLeave=${() => setHover(null)}>
      ${tk.map(v => html`<g key=${v}>
        <line x1=${left} x2=${left + iw} y1=${Y(v)} y2=${Y(v)} stroke="var(--line)" stroke-width="1" />
        <text x=${left - 8} y=${Y(v) + 4} text-anchor="end" font-size="11" fill="var(--text-3)" class="tnum">${fmtY(v)}</text>
      </g>`)}
      ${Number.isFinite(goal) && html`<g>
        <line x1=${left} x2=${left + iw} y1=${Y(/** @type {number} */ (goal))} y2=${Y(/** @type {number} */ (goal))} stroke="var(--text-3)" stroke-width="1.5" stroke-dasharray="5 5" />
        <text x=${left + iw} y=${Y(/** @type {number} */ (goal)) - 6} text-anchor="end" font-size="11" fill="var(--text-2)">Objectif ${fmt(/** @type {number} */ (goal))}</text>
      </g>`}
      ${labelIdx.map(i => xs[i] != null && html`<text key=${i} x=${X(i)} y=${top + ih + 18} text-anchor=${i === 0 && xs.length > 1 ? "start" : i === xs.length - 1 && xs.length > 1 ? "end" : "middle"} font-size="11" fill="var(--text-3)">${fmtX(xs[i])}</text>`)}
      ${points.map((p, i) => Number.isFinite(p.y) && html`<circle key=${i} cx=${X(i)} cy=${Y(/** @type {number} */ (p.y))} r=${avg ? 2.5 : 3.5} fill=${color} opacity=${avg ? 0.4 : 1} />`)}
      ${avgPath && html`<path d=${avgPath} fill="none" stroke=${color} stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />`}
      ${!avg && points.length > 1 && html`<path d=${points.reduce((acc, p, i) => (Number.isFinite(p.y) ? `${acc}${acc ? "L" : "M"}${X(i).toFixed(1)},${Y(/** @type {number} */ (p.y)).toFixed(1)}` : acc), "")} fill="none" stroke=${color} stroke-width="2" stroke-linejoin="round" />`}
      ${hover != null && html`<g>
        <line x1=${X(hover)} x2=${X(hover)} y1=${top} y2=${top + ih} stroke="var(--text-3)" stroke-width="1" />
        ${hv && Number.isFinite(hv.y) && html`<circle cx=${X(hover)} cy=${Y(/** @type {number} */ (hv.y))} r="5" fill=${color} stroke="var(--surface)" stroke-width="2" />`}
        ${ha && Number.isFinite(ha.y) && html`<circle cx=${X(hover)} cy=${Y(/** @type {number} */ (ha.y))} r="4" fill="var(--surface)" stroke=${color} stroke-width="2" />`}
      </g>`}
    </svg>
    ${hover != null && html`<div class="tip" style=${`left:${Math.min(Math.max(X(hover), 70), width - 70)}px`}>
      <div class="k">${fmtX(xs[hover])}</div>
      ${hv && Number.isFinite(hv.y) && html`<div>${seriesLabel} : ${fmt(/** @type {number} */ (hv.y))}</div>`}
      ${ha && Number.isFinite(ha.y) && html`<div>${avgLabel} : ${fmt(/** @type {number} */ (ha.y))}</div>`}
      ${hv && !Number.isFinite(hv.y) && !(ha && Number.isFinite(ha.y)) && html`<div>Pas de donnée</div>`}
    </div>`}
    ${avg && html`<div class="chart-legend" aria-hidden="true">
      <span><span class="sw dot" style=${`background:${color};opacity:.5`}></span>${seriesLabel}</span>
      <span><span class="sw" style=${`background:${color}`}></span>${avgLabel}</span>
    </div>`}
    <div class="sr-only"><table><caption>${label}</caption><thead><tr><th>Date</th><th>${seriesLabel}</th>${avg && html`<th>${avgLabel}</th>`}</tr></thead>
      <tbody>${points.map((p, i) => html`<tr key=${i}><td>${fmtX(p.x)}</td><td>${Number.isFinite(p.y) ? fmt(/** @type {number} */ (p.y)) : "—"}</td>${avg && html`<td>${Number.isFinite(avg[i]?.y) ? fmt(/** @type {number} */ (avg[i].y)) : "—"}</td>`}</tr>`)}</tbody>
    </table></div>
  </div>`;
}

/**
 * Barres (assiduité par semaine, tonnage…). `tone` par barre : 'accent' (défaut), 'muted', 'ok', 'warn', 'danger', ou une couleur de sens
 * ('leaf', 'sky', 'gold', 'flame', 'rose').
 * @param {{ bars: {label: string, value: number, sub?: string, tone?: string, full?: string}[], max?: number, height?: number,
 *   fmt?: (v: number) => string, label: string, goal?: number|null }} p
 */
export function BarChart({ bars, max, height = 140, fmt = v => String(v), label, goal }) {
  const ref = useRef(/** @type {HTMLDivElement|null} */ (null));
  const width = useWidth(ref);
  const [sel, setSel] = useState(/** @type {number|null} */ (null));
  const top = 16, bottom = 22, ih = height - top - bottom;
  const m = Math.max(max ?? 0, ...bars.map(b => (Number.isFinite(b.value) ? b.value : 0)), Number.isFinite(goal) ? /** @type {number} */ (goal) : 0, 1e-9);
  const n = Math.max(1, bars.length), gap = Math.max(3, Math.min(10, width / n / 4));
  const bw = Math.max(4, (width - gap * (n - 1)) / n);
  const colorOf = (/** @type {string|undefined} */ t) => ({ muted: "var(--surface-3)", ok: "var(--ok)", warn: "var(--warn)", danger: "var(--danger)", leaf: "var(--leaf)", sky: "var(--sky)", gold: "var(--gold)", flame: "var(--flame)", rose: "var(--rose)" })[t || ""] || "var(--accent)";
  const Y = (/** @type {number} */ v) => top + ih - (v / m) * ih;
  // Des étiquettes trop larges pour leur barre : une sur deux, une sur trois… en gardant toujours la dernière ; aucune ne sort du graphique.
  const wide = Math.max(...bars.map(b => b.label.length), 1) * 5.7, every = Math.max(1, Math.ceil((wide + 4 + Math.max(0, (wide - bw) / 2)) / (bw + gap)));
  const at = (/** @type {number} */ x, /** @type {string} */ s) => { const half = s.length * 2.85; return Math.min(Math.max(x + bw / 2, half), Math.max(half, width - half)); };
  return html`<div class="chart" ref=${ref}>
    <svg width=${width} height=${height} role="img" aria-label=${label} onPointerLeave=${() => setSel(null)}>
      <line x1="0" x2=${width} y1=${top + ih + 0.5} y2=${top + ih + 0.5} stroke="var(--line-2)" stroke-width="1" />
      ${Number.isFinite(goal) && html`<line x1="0" x2=${width} y1=${Y(/** @type {number} */ (goal))} y2=${Y(/** @type {number} */ (goal))} stroke="var(--text-3)" stroke-dasharray="4 4" />`}
      ${bars.map((b, i) => {
        const v = Number.isFinite(b.value) ? Math.max(0, b.value) : 0;
        const x = i * (bw + gap), h = Math.max(v > 0 ? 3 : 0, (v / m) * ih), y = top + ih - h, r = Math.min(4, bw / 2, h);
        const d = h > 0 ? `M${x},${top + ih}V${y + r}Q${x},${y} ${x + r},${y}H${x + bw - r}Q${x + bw},${y} ${x + bw},${y + r}V${top + ih}Z` : "";
        return html`<g key=${i} onPointerEnter=${() => setSel(i)} onPointerDown=${() => setSel(i)}>
          <rect x=${x - gap / 2} y=${top} width=${bw + gap} height=${ih + bottom} fill="transparent" />
          ${d && html`<path d=${d} fill=${colorOf(b.tone)} opacity=${sel != null && sel !== i ? 0.55 : 1} />`}
          ${!d && html`<rect x=${x} y=${top + ih - 2} width=${bw} height="2" rx="1" fill="var(--line-2)" />`}
          ${(n - 1 - i) % every === 0 && html`<text x=${at(x, b.label)} y=${height - 6} text-anchor="middle" font-size="11" fill=${sel === i ? "var(--text)" : "var(--text-3)"}>${b.label}</text>`}
        </g>`;
      })}
    </svg>
    ${sel != null && bars[sel] && html`<div class="tip" style=${`left:${Math.min(Math.max(sel * (bw + gap) + bw / 2, 60), width - 60)}px`}>
      <div class="k">${bars[sel].full || bars[sel].label}</div><div>${fmt(bars[sel].value)}${bars[sel].sub ? ` · ${bars[sel].sub}` : ""}</div>
    </div>`}
    <div class="sr-only"><table><caption>${label}</caption><tbody>
      ${bars.map((b, i) => html`<tr key=${i}><th>${b.full || b.label}</th><td>${fmt(b.value)}${b.sub ? ` (${b.sub})` : ""}</td></tr>`)}
    </tbody></table></div>
  </div>`;
}

/**
 * Pastilles de semaine (L M M J V S D) : faite / manquée / prévue / suggérée (rythme libre, contour en tirets) / repos /
 * aujourd'hui, ou pas notée (séance en présentiel dont personne n'a rien dit). Statut = forme + mot (lecteur d'écran) ;
 * `label` nomme la semaine (« Semaine prochaine »).
 * @param {{ days: {date: string, label: string, status: 'faite'|'manquee'|'pasnotee'|'prevue'|'suggeree'|'repos'|'aujourdhui', title?: string}[], label?: string }} p
 */
export function WeekDots({ days, label = "Semaine" }) {
  const style = {
    faite: "background:var(--ok);border-color:var(--ok);color:var(--ok-ink)",
    pasfinie: "background:transparent;border-color:var(--ok);color:var(--text-2)",
    arretee: "background:transparent;border-color:var(--ok);color:var(--text-2)",
    manquee: "background:transparent;border-color:var(--danger);color:var(--danger)",
    pasnotee: "background:transparent;border-color:var(--line-2);color:var(--text-2)",
    prevue: "background:transparent;border-color:var(--line-2);color:var(--text-2)",
    suggeree: "background:transparent;border-color:var(--line-2);border-style:dashed;color:var(--text-2)",
    repos: "background:var(--surface-3);border-color:transparent;color:var(--text-3)",
    malade: "background:var(--surface-3);border-color:transparent;color:var(--text-2)",
    arret: "background:var(--surface-3);border-color:transparent;color:var(--danger)",
    aujourdhui: "background:var(--accent-soft);border-color:var(--accent);color:var(--accent-text)",
  };
  const word = { faite: "faite", pasfinie: "pas finie", arretee: "arrêtée en route", manquee: "manquée", pasnotee: "pas notée", prevue: "prévue", suggeree: "suggérée", repos: "repos", malade: "malade, repos", arret: "douleur forte ou signe grave, repos", aujourdhui: "aujourd'hui" };
  const mark = { faite: "✓", pasfinie: "–", arretee: "–", manquee: "×", pasnotee: "?", prevue: "", suggeree: "", repos: "", malade: "", arret: "!", aujourdhui: "•" };
  return html`<div class="hstack" style="--gap:6px;justify-content:space-between" role="list" aria-label=${label}>
    ${days.map(d => html`<div key=${d.date} role="listitem" class="stack" style="--gap:4px;align-items:center;flex:1"
        aria-label=${`${d.title || d.label} : ${word[d.status] || d.status}`}>
      <span class="xs muted" aria-hidden="true">${d.label}</span>
      <span aria-hidden="true" style=${`width:30px;height:30px;border-radius:50%;border:2px solid;display:grid;place-items:center;font-weight:800;font-size:13px;${style[d.status] || style.prevue}`}>${mark[d.status] || ""}</span>
    </div>`)}
  </div>`;
}
