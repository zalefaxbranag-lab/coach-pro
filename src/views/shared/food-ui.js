// @ts-check
/* Un repas, dessiné : l'assiette (une part par aliment, à la couleur de sa famille), sa photo, l'anneau du jour, ses trois barres et la
   semaine en sept pastilles. Les mêmes chez l'élève et chez son coach. « Sans chiffres » : l'assiette et les noms, rien d'autre.
   Styles : nutrition.css (préfixe `nu-`). */
import { html, useMemo } from "../../lib/html.js";
import { num, plural } from "../../lib/format.js";
import { fmtLong, fmtTime } from "../../lib/dates.js";
import { mealMacros } from "../../domain/plausible.js";
import { mealMoment, MOMENT_NAMES, noDoses, planTotal, sumFoods } from "../../engine/index.js";
import { Icon } from "../../ui/icons.js";
import { Ring } from "../../ui/ring.js";
import { CountUp } from "../../ui/count-up.js";
import { haptic } from "../../lib/haptics.js";
import { useFile } from "./use-file.js";

/** @typedef {import("../../lib/types.js").Food} Food */
/** @typedef {import("../../lib/types.js").Meal} Meal */
/** @typedef {import("../../lib/types.js").PlanMeal} PlanMeal */
/** @typedef {import("../../engine/food-week.js").FoodDay} FoodDay */
/** @typedef {{ kcal: number, protein: number, carbs: number, fat: number }} Macros */
/** Ce qu'un repas montre : rien, ses calories, ou tout. @typedef {'rien'|'kcal'|'macros'} Per */

const cx = (/** @type {any[]} */ ...a) => a.filter(Boolean).join(" ");
const NB = "\u00a0";

/** Ce que montre ce mode. @param {string|undefined} mode @returns {Per} */
export const perOf = mode => (mode === "macros" ? "macros" : mode === "calories" ? "kcal" : "rien");

/* ================= L'assiette ================= */

/** Petits traits qui disent la matière : grains, grillé, feuilles. Autour du milieu de la part. @param {string} group @param {number} x @param {number} y */
function grain(group, x, y) {
  const dots = (/** @type {[number, number][]} */ l, /** @type {number} */ r) => l.map(([dx, dy], i) => html`<circle key=${i} cx=${(x + dx).toFixed(1)} cy=${(y + dy).toFixed(1)} r=${r} />`);
  if (group === "feculent") return dots([[-5, -3], [1, -6], [5, 0], [-2, 3], [3, 6], [-7, 4]], 1.3);
  if (group === "legumineuse" || group === "fruit") return dots([[-4, -3], [4, -2], [0, 5]], 2.3);
  if (group === "proteine") return html`<path d=${`M${x - 6} ${y + 2}l6 -6M${x - 1} ${y + 5}l6 -6`} />`;
  if (group === "legume") return html`<path d=${`M${x - 5} ${y + 4}q1 -8 9 -8q0 8 -9 8`} />`;
  return null;
}
/**
 * L'assiette : une part par aliment (six au plus), à la couleur de sa famille. Vide : une assiette et ses couverts.
 * @param {{ foods?: Food[], size?: number, label?: string }} p `label` : lu à voix haute ; sans lui, le texte d'à côté suffit
 */
export function Plate({ foods = [], size = 52, label }) {
  const parts = useMemo(() => {
    const solid = foods.filter(f => f.group !== "boisson" && !(f.group === "gras" && f.g < 25)), list = (solid.length ? solid : foods).slice().sort((a, b) => b.g - a.g).slice(0, 6);
    const sum = list.reduce((s, f) => s + f.g, 0) || 1, w = list.map(f => Math.max(f.g / sum, 0.09)), all = w.reduce((s, x) => s + x, 0);
    let at = -Math.PI / 2;
    return list.map((f, i) => {
      const turn = (w[i] / all) * 2 * Math.PI, a = at + 0.07, b = at + turn - 0.07, mid = at + turn / 2, R = 33;
      at += turn;
      const p = (/** @type {number} */ t, /** @type {number} */ r) => `${(50 + r * Math.cos(t)).toFixed(2)} ${(50 + r * Math.sin(t)).toFixed(2)}`;
      const d = list.length === 1 ? "M50 17a33 33 0 1 1 -.01 0Z" : `M${p(mid, 5)}L${p(a, R)}A${R} ${R} 0 ${b - a > Math.PI ? 1 : 0} 1 ${p(b, R)}Z`;
      const r = list.length === 1 ? 0 : 21;
      return { d, group: f.group || "autre", x: 50 + r * Math.cos(mid), y: 50 + r * Math.sin(mid) };
    });
  }, [foods]);
  return html`<span class="nu-plate" style=${`width:${size}px;height:${size}px`} role=${label ? "img" : undefined} aria-label=${label} aria-hidden=${label ? undefined : "true"}>
    <svg width=${size} height=${size} viewBox="0 0 100 100" aria-hidden="true">
      <circle class="nu-rim" cx="50" cy="50" r="48" /><circle class="nu-dish" cx="50" cy="50" r="39" />
      ${parts.map((p, i) => html`<g key=${i} class=${`nu-part ${p.group}`} style=${`--i:${i}`}><path class="nu-fill" d=${p.d} />${size >= 48 && html`<g class="nu-grain">${grain(p.group, p.x, p.y)}</g>`}</g>`)}
    </svg>
    ${!parts.length && html`<${Icon} name="utensils" size=${Math.round(size * 0.36)} />`}
  </span>`;
}

/** La vignette d'un repas : sa photo, sinon son assiette. @param {{ meal: Meal, size?: number, reading?: boolean }} p */
export function MealThumb({ meal, size = 52, reading = false }) {
  const { url } = useFile(meal.blobId);
  if (meal.blobId && url) return html`<span class=${cx("nu-thumb", reading && "reading")} style=${`width:${size}px;height:${size}px`} aria-hidden="true"><img src=${url} alt="" draggable="false" /></span>`;
  return meal.blobId && meal.wait ? html`<span class=${cx("nu-thumb ph", reading && "reading")} style=${`width:${size}px;height:${size}px`} aria-hidden="true"><${Icon} name="camera" size=${20} /></span>` : html`<${Plate} foods=${meal.foods || []} size=${size} />`;
}

/* ================= Les chiffres ================= */

/** « 620 kcal », « ≈ 620 kcal » quand ils viennent d'une photo ou des mots. @param {number} v @param {boolean} [about] */
export const kcalTxt = (v, about = false) => `${about ? `≈${NB}` : ""}${num(v, 0)}${NB}kcal`;
/** Ses chiffres sont-ils estimés ? Une étiquette, un aliment de la table pesé : non ; une photo, des mots : oui. @param {Meal} m */
export const isAbout = m => m.sure !== "etiquette" && (m.by === "ia" || !!m.sure || !!m.blobId);

/** « le déjeuner », « la collation ». @param {string} moment */
export const theMeal = moment => (moment === "gouter" ? "la collation" : moment === "midi" ? "le déjeuner" : moment === "soir" ? "le dîner" : "le petit-déjeuner");
/** Le nom d'un repas, tel que le mode le montre : « Sans chiffres », les grammes qu'on y a écrits ne s'affichent pas. @param {Meal} m @param {Per} per */
export const mealName = (m, per) => (per === "rien" ? noDoses(m.label) : m.label);

/** Sous le nom d'un repas : son moment, et les chiffres seulement si le mode en montre. @param {Meal} m @param {Per} per @param {string} [tz] */
export function mealSaid(m, per, tz) {
  const at = mealMoment(m, tz), when = at ? MOMENT_NAMES[at] : typeof m.at === "number" && !m.late ? fmtTime(m.at, tz) : "";
  if (m.wait) return [when, "photo à lire"].filter(Boolean).join(" · ");
  if (per === "rien") return when;
  const n = mealMacros(m);
  if (!n.kcal) return [when, "sans chiffres"].filter(Boolean).join(" · ");
  return [when, kcalTxt(n.kcal, isAbout(m)), per === "macros" ? `${num(n.protein, 0)}${NB}g de protéines` : ""].filter(Boolean).join(" · ");
}

/** Les trois macros, leur couleur et leur nom. */
export const MACROS = /** @type {const} */ ([["protein", "Protéines", "p"], ["carbs", "Glucides", "c"], ["fat", "Lipides", "f"]]);

/**
 * Les trois barres : ce qui est mangé, face au repère quand il existe. @param {{ eaten: Macros, target?: { protein: number|null, carbs: number|null, fat: number|null }|null }} p
 */
export function MacroBars({ eaten, target }) {
  return html`<div class="nu-bars">${MACROS.map(([k, name, c]) => {
    const to = target ? target[k] : null, v = eaten[k];
    return html`<div class=${`nu-bar ${c}`} key=${k} role="img" aria-label=${`${name}${NB}: ${num(v, 0)}${to ? ` sur ${num(to, 0)}` : ""} g`}>
      <span class="nu-bar-n" aria-hidden="true">${name}</span><span class="nu-bar-v tnum" aria-hidden="true"><b>${num(v, 0)}</b>${to ? ` / ${num(to, 0)}` : ""}${NB}g</span>
      <span class="nu-bar-t" aria-hidden="true"><i style=${`width:${to ? Math.min(100, (v / to) * 100).toFixed(1) : v > 0 ? 100 : 0}%`} class=${cx(!to && "free")}></i></span>
    </div>`;
  })}</div>`;
}

/** Les macros d'un repas, en trois pastilles. @param {{ m: Macros }} p */
export const MacroChips = ({ m }) => html`<div class="nu-chips">${MACROS.map(([k, name, c]) => html`<span class=${`nu-chip ${c}`} key=${k}><i aria-hidden="true"></i><b class="tnum">${num(m[k], 0)}${NB}g</b><span>${name.toLowerCase()}</span></span>`)}</div>`;

/**
 * L'anneau des calories. Avec un repère : ce qu'il reste ; sans, ou un jour passé (`past`) : ce qui est noté. Il ne rougit jamais.
 * @param {{ kcal: number, target?: number|null, size?: number, past?: boolean }} p
 */
export function KcalRing({ kcal, target, size = 132, past = false }) {
  const left = target && !past ? target - kcal : null, shown = left !== null && left > 0 ? left : kcal;
  const word = left !== null && left > 0 ? "kcal restantes" : past && target ? `kcal sur${NB}${num(target, 0)}` : "kcal";
  return html`<${Ring} share=${target ? kcal / target : kcal > 0 ? 1 : 0} size=${size} width=${Math.round(size / 11)} class="nu-ring"
      label=${`${num(kcal, 0)} kcal notées${target ? `, pour un repère de ${num(target, 0)}` : ""}`}>
    <span class="nu-ring-n tnum"><${CountUp} to=${shown} ms=${700} fmt=${(/** @type {number} */ v) => num(v, 0)} /></span><span class="nu-ring-k">${word}</span>
  <//>`;
}

/* ================= La semaine ================= */

const LETTERS = ["D", "L", "M", "M", "J", "V", "S"];
/**
 * Sept jours, sept pastilles : une par jour, pleine quand la journée est complète (`goal` repas). Toucher un jour l'ouvre.
 * @param {{ days: { date: string, meals: number }[], goal: number, value: string, today: string, onPick: (date: string) => void }} p
 */
export function WeekStrip({ days, goal, value, today, onPick }) {
  return html`<div class="nu-week" role="group" aria-label="Choisir un jour">${days.map(d => {
    const day = new Date(`${d.date}T12:00:00Z`), full = d.meals >= goal;
    return html`<button type="button" key=${d.date} class=${cx("nu-day", d.date === value && "on", full && "full")} aria-pressed=${String(d.date === value)}
        aria-label=${`${d.date === today ? "Aujourd'hui" : fmtLong(d.date)}${NB}: ${d.meals ? plural(d.meals, "repas noté", "repas notés") : "aucun repas noté"}`} onClick=${() => { haptic("tick"); onPick(d.date); }}>
      <span class="nu-day-l" aria-hidden="true">${LETTERS[day.getUTCDay()]}</span>
      <${Ring} share=${Math.min(1, d.meals / goal)} size=${36} width=${3.5} tone="leaf">${full ? html`<${Icon} name="check" size=${16} stroke=${3} />` : html`<span class="tnum">${day.getUTCDate()}</span>`}<//>
    </button>`;
  })}</div>`;
}

/**
 * Sept jours en colonnes : les calories notées, partagées entre protéines, glucides et lipides (une couleur quand on ne montre que les
 * calories). Le trait, c'est le repère. Une journée incomplète reste pâle : elle ne dit rien de ce qui a été mangé. Toucher un jour l'ouvre.
 * @param {{ days: FoodDay[], full: number, per: Per, goal?: number|null, value: string, today: string, onPick: (date: string) => void }} p `full` : repas d'une journée complète
 */
export function WeekBars({ days, full, per, goal, value, today, onPick }) {
  const top = Math.max(1, (goal || 0) * 1.12, ...days.map(d => d.kcal));
  return html`<div class="nu-cols" role="group" aria-label="Choisir un jour">
    ${goal ? html`<span class="nu-cols-g" style=${`--g:${(goal / top).toFixed(4)}`} aria-hidden="true"></span>` : null}
    ${days.map((d, i) => {
      const day = new Date(`${d.date}T12:00:00Z`), p = d.protein * 4, c = d.carbs * 4, f = d.fat * 9, sum = p + c + f, split = per === "macros" && d.carbs + d.fat > 0;
      return html`<button type="button" key=${d.date} class=${cx("nu-col", d.date === value && "on", d.meals < full && "pale")} style=${`--i:${i}`} aria-pressed=${String(d.date === value)} onClick=${() => { haptic("tick"); onPick(d.date); }}
          aria-label=${`${d.date === today ? "Aujourd'hui" : fmtLong(d.date)}${NB}: ${d.meals ? [plural(d.meals, "repas noté", "repas notés"), d.kcal ? kcalTxt(d.kcal) : ""].filter(Boolean).join(", ") : "aucun repas noté"}`}>
        <span class="nu-col-c" aria-hidden="true">${d.kcal > 0 ? html`<span class="nu-col-s" style=${`height:${((d.kcal / top) * 100).toFixed(1)}%`}>${split ? /** @type {const} */ ([["f", f], ["c", c], ["p", p]]).map(([k, v]) => (v > 0 ? html`<i key=${k} class=${k} style=${`flex-grow:${(v / sum).toFixed(3)}`}></i>` : null)) : html`<i class="one"></i>`}</span>` : html`<span class="nu-col-0"></span>`}</span>
        <span class="nu-day-l" aria-hidden="true">${LETTERS[day.getUTCDay()]}</span><span class="nu-col-n tnum" aria-hidden="true">${day.getUTCDate()}</span>
      </button>`;
    })}</div>`;
}

/**
 * Une semaine en une carte : la moyenne, sept jours en colonnes, les macros. Le même dessin chez l'élève et chez son coach.
 * @param {{ title: string, side?: any, wk: import("../../engine/food-week.js").FoodWeek, per: Per, target?: any, value: string, today: string, onPick: (date: string) => void }} p `side` : à droite du titre
 */
export function WeekCard({ title, side, wk, per, target, value, today, onPick }) {
  const a = wk.avg, few = wk.goal === 2 ? "deux" : "trois", pale = wk.days.some(d => d.kcal > 0 && d.meals < wk.goal);
  return html`<section class="nu-card col" aria-label=${title}>
    <div class="between"><h2 class="h3">${title}</h2>${side || html`<span class="small sub">sept jours</span>`}</div>
    ${per !== "rien" && a.kcal !== null && html`<div class="nu-total left"><span class="big-num tnum">${num(a.kcal, 0)}</span><span class="sub">${`kcal par jour en moyenne${target ? `, repère ${target.about ? "environ " : ""}${num(target.kcal, 0)}` : ""}`}</span></div>`}
    ${per === "rien" ? html`<${WeekStrip} days=${wk.days} goal=${wk.goal} value=${value} today=${today} onPick=${onPick} />` : html`<${WeekBars} days=${wk.days} full=${wk.goal} per=${per} goal=${target ? target.kcal : null} value=${value} today=${today} onPick=${onPick} />`}
    ${per === "macros" && a.kcal !== null && html`<${MacroBars} eaten=${/** @type {any} */ (a)} target=${target} />`}
    ${per !== "rien" && (a.kcal === null || pale) && html`<p class="xs muted">${a.kcal === null ? `La moyenne arrive dès une journée avec ${few} repas notés.` : `En pâle${NB}: moins de ${few} repas notés, hors de la moyenne.`}</p>`}
  </section>`;
}

/* ================= Un repas en grand ================= */

/** Un repas en carte : sa photo, sinon son assiette, son nom et une ligne. @param {{ meal: Meal, per: Per, tz: string, onOpen: () => void }} p */
export function MealShot({ meal, per, tz, onOpen }) {
  const { url } = useFile(meal.blobId);
  return html`<button type="button" class="nu-pic" onClick=${() => { haptic("tap"); onOpen(); }}>
    <span class=${cx("nu-pic-p", !url && "drawn")} aria-hidden="true">${url ? html`<img src=${url} alt="" draggable="false" />` : html`<${Plate} foods=${meal.foods || []} size=${88} />`}${meal.cheer && html`<span class="nu-bravo"><${Icon} name="thumbs-up" size=${15} /></span>`}</span>
    <span class="nu-pic-n clamp2 wrap-any">${mealName(meal, per)}</span><span class="subline tnum clamp2">${mealSaid(meal, per === "macros" ? "kcal" : per, tz)}</span>
  </button>`;
}

/* ================= La journée type ================= */

/** Le total d'une journée type, face au repère. @param {{ meals: PlanMeal[], per: Per, target: { kcal: number }|null }} p */
export function PlanTotal({ meals, per, target }) {
  const s = planTotal(meals);
  if (per === "rien") return null;
  return html`<div class="nu-meal-head"><div class="nu-total"><span class="big-num tnum">${num(s.kcal, 0)}</span><span class="sub">${`kcal${target ? `, repère ${num(target.kcal, 0)}` : ""}`}</span></div>${per === "macros" && html`<${MacroChips} m=${s} />`}</div>`;
}
/** Les repas d'une journée type : assiette, nom, aliments. `tags` : un mot sous un repas (« Sauté » 4 fois en sept jours). @param {{ meals: PlanMeal[], per: Per, tags?: Record<string, string> }} p */
export const PlanList = ({ meals, per, tags = {} }) => html`<div class="list">${meals.map(m => html`<div class="row nu-row" key=${m.id}><${Plate} foods=${m.foods} size=${52} />
  <span class="grow stack" style="--gap:2px"><span class="title">${MOMENT_NAMES[m.moment]}${per !== "rien" && html`<span class="muted tnum">${` · ${kcalTxt(sumFoods(m.foods).kcal)}`}</span>`}</span>
    <span class="subline wrap-any">${m.foods.map((f, i) => { const n = i ? f.name[0].toLowerCase() + f.name.slice(1) : f.name; return per === "rien" ? n : `${n} ${num(f.g, 0)}${NB}g`; }).join(", ")}</span>${tags[m.id] && html`<span class="nu-tag">${tags[m.id]}</span>`}</span></div>`)}</div>`;
