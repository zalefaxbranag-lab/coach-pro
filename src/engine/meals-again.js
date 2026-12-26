// @ts-check
/**
 * Refaire un repas déjà noté (« je mange pareil tous les midis ») : ceux qui reviennent à ce moment de la journée, ceux dont on tape
 * les premières lettres, et « comme hier midi » (domain/meal-same.js). Rien ne se note tout seul : l'élève touche le repas, ou valide
 * l'aperçu de sa dictée. Pur.
 */
import { addDays, weekday } from "../lib/dates.js";
import { mealNums } from "../domain/plausible.js";
import { WEEK_DAYS, flatWords as flat, momentSaid, sameMealAs, withoutMoment } from "../domain/meal-same.js";
import { arr } from "./ops.js";
import { mealCheck, mealMoment } from "./nutrition.js";
import { clientOf, daysOf, isKey, isNum, todayOf, tzOf } from "./util.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Meal} Meal */
/** @typedef {import("../domain/meal-same.js").Moment} Moment */
/** @typedef {import("../domain/meal-same.js").Same} Same */
/** Un repas à refaire : tel qu'il a été noté la dernière fois, combien de jours il revient, et le dernier. @typedef {{ meal: Meal, times: number, last: string }} Again */
/**
 * `heure` : ce qui revient à cette heure-ci (deux semaines) ; `lettres` : ce que l'élève est en train de taper (deux mois) ;
 * `comme` : « comme hier midi » ; `tout` : ses repas des deux derniers mois, ceux de cette heure-ci d'abord. `day` : ce jour-là, null sinon ; `moment` : celui des repas proposés, null si ce sont tous ceux de ce
 * jour-là ; `to` : le moment du repas à noter, dit (« ce soir, pareil qu'hier midi »), choisi, ou celui de l'heure ; `sure` : une seule
 * réponse possible, « Noter » suffit.
 * @typedef {{ kind: 'heure'|'lettres'|'comme'|'tout', list: Again[], moment: Moment|null, to: Moment|null, day: string|null, sure: boolean }} AgainList
 */

/** Trois repas au plus : un coup d'œil, pas un menu. */
const MAX = 3, HABIT_DAYS = 14, FIND_DAYS = 60;
/** « Refaire un repas » : une liste à parcourir. */
const ALL = 10;

/**
 * Ce qu'un repas dit, lu une fois pour toutes (les repas ne changent pas : un repas corrigé en est un autre) : la liste se refait à
 * chaque lettre tapée. `said` : le moment écrit dans le repas ; `mine` : son moment. @typedef {{ k: string, words: string[], tz: string, said: Moment|null, mine: Moment|null, no?: boolean }} Seen
 */
/** @type {WeakMap<Meal, Seen>} */
const READ = new WeakMap();
/** @param {Meal} m @param {string} tz @returns {Seen} */
function read(m, tz) {
  const had = READ.get(m);
  if (had && had.tz === tz) return had;
  const k = flat(m.label), all = `${k} ${flat(m.text)}`, x = { k, words: all.split(" "), tz, mine: mealMoment(m, tz), said: momentSaid(all) };
  READ.set(m, x);
  return x;
}
/** Un repas noté avec un mot dur envers soi (« j'ai craqué ») ne se propose jamais à refaire, ni « pizza d'hier ». @param {Meal} m @param {string} tz */
function unfit(m, tz) {
  const x = read(m, tz);
  if (x.no === undefined) x.no = /\bhier\b/.test(x.k) || !!sameMealAs(m.label) || mealCheck(`${m.label} ${m.text || ""}`).feeling;
  return x.no;
}

/**
 * Les repas à proposer sous le champ « Noter un repas », ou pour « comme hier midi » dicté.
 * @param {World} w @param {string} clientId @param {number} now
 * @param {{ text?: string, date?: string, moment?: string|null, typing?: boolean, every?: boolean }} [o] `date`, `moment` : un jour passé, où l'heure n'est pas connue ;
 *   `typing` : le texte est en train de s'écrire ; `every` : la liste entière, même si cette heure-ci a déjà son repas (des restes, un bis)
 * @returns {AgainList}
 */
export function mealsAgain(w, clientId, now, { text = "", date, moment, typing = false, every = false } = {}) {
  const c = clientOf(w, clientId), typed = flat(text), same = typed ? sameMealAs(text, { typing }) : null;
  /** @type {AgainList} */
  const none = { kind: same ? "comme" : typed ? "lettres" : "heure", list: [], moment: null, to: null, day: null, sure: false };
  if (!c) return none;
  const today = todayOf(c, now), tz = tzOf(c), days = daysOf(w, c.id) || {}, on = date && isKey(date) ? date : today;
  const at = /** @type {Moment|null} */ (moment || (on === today ? mealMoment(/** @type {any} */ ({ label: "", at: now }), tz) : null));
  none.to = (same && same.to) || at;
  const ate = (/** @type {string} */ d) => arr((days[d] || {}).meals).filter(m => m && m.label);
  /** Les mêmes mots, un seul repas : le dernier noté. @param {(m: Meal, x: Seen) => boolean} keep @param {number} from @param {number} to */
  const gather = (keep, from, to) => {
    /** @type {Map<string, Again & { here: boolean }>} */
    const seen = new Map();
    for (let i = from; i <= to; i++) {
      const d = addDays(on, -i);
      for (const m of ate(d)) {
        const x = read(m, tz), here = x.mine === at;
        if (!x.k || !keep(m, x)) continue;
        const had = seen.get(x.k);
        if (!had) seen.set(x.k, { meal: m, times: 1, last: d, here });
        else { had.times += had.last === d ? 0 : 1; had.here = had.here || here; }
      }
    }
    return [...seen.values()];
  };
  const often = (/** @type {Again} */ a, /** @type {Again} */ b) => b.times - a.times || (a.last < b.last ? 1 : a.last > b.last ? -1 : 0);
  const pick = (/** @type {(Again & { here: boolean })[]} */ l, max = MAX) => {
    /** @type {Again[]} */
    const out = [];
    for (const { meal, times, last } of l) if (out.length < max && !unfit(meal, tz)) out.push({ meal, times, last });
    return out;
  };

  if (every) return { ...none, kind: "tout", list: pick(gather(m => !m.wait, 0, FIND_DAYS).sort((a, b) => Number(b.here) - Number(a.here) || often(a, b)), ALL), moment: at };
  if (same) return sameAs(same);
  if (typed) {
    if (typed.length < 3) return { ...none, moment: at };
    const words = typed.split(" ").filter(x => x.length > 1);
    // « Ce midi, poulet » ne se refait pas un soir : le moment écrit resterait dans le repas. Tapé en entier : « Noter » suffit.
    const all = gather((_, x) => x.k !== typed && !(x.said && x.said !== at) && words.every(y => x.words.some(z => z.startsWith(y))), 1, FIND_DAYS);
    return { ...none, list: pick(all.sort((a, b) => Number(b.here) - Number(a.here) || often(a, b))), moment: at };
  }
  // Déjà noté à cette heure-ci : rien à refaire.
  const had = ate(on), hadWords = new Set(had.map(m => read(m, tz).k));
  if (!at || had.some(m => read(m, tz).mine === at)) return { ...none, moment: at };
  const all = gather((_, x) => x.mine === at && !hadWords.has(x.k), 1, HABIT_DAYS);
  // Ce qui revient d'abord ; puis le dernier repas de ce moment-là, même mangé une seule fois (« recopier hier »).
  const back = all.filter(x => x.times > 1).sort(often), latest = all.find(x => !back.includes(x) && x.last >= addDays(on, -7) && !unfit(x.meal, tz));
  return { ...none, list: pick(latest && back.length < MAX ? [...back, latest] : back), moment: at };

  /** « Comme hier midi ». @param {Same} s @returns {AgainList} */
  function sameAs(s) {
    const when = s.moment || (s.rest ? "soir" : s.to || at);
    if (s.day) {
      let day = s.day === "jour" ? on : addDays(on, s.day === "hier" ? -1 : -2);
      if (s.day !== "jour" && s.day !== "hier" && s.day !== "avant") for (let i = 1; i <= 7; i++) if (WEEK_DAYS[weekday(addDays(on, -i)) - 1] === s.day) { day = addDays(on, -i); break; }
      const n = (Date.parse(on) - Date.parse(day)) / 864e5;
      const all = gather(() => true, n, n), mine = all.filter(x => read(x.meal, tz).mine === when), list = pick(mine);
      // Rien à ce moment-là, mais d'autres repas ce jour-là (un déjeuner noté à 16 h) : tous, à l'élève de choisir.
      return list.length ? { ...none, list, moment: when, day, sure: list.length === 1 } : { ...none, list: pick(all), moment: all.length ? null : when, day };
    }
    const all = gather((_, x) => !when || x.mine === when, 1, HABIT_DAYS), back = all.filter(x => x.times > 1 && !unfit(x.meal, tz)).sort(often), latest = all.find(x => !unfit(x.meal, tz));
    if (s.usual && back.length) return { ...none, list: pick(back), moment: when, sure: back.length === 1 };
    const list = latest ? pick([latest, ...(s.last ? [] : back.filter(x => x !== latest))]) : [];
    return { ...none, list, moment: when, sure: !!s.last && list.length === 1 && !!when };
  }
}

/**
 * Ce repas, prêt pour `logMeal` ou `logPastMeal` : les mêmes mots, les mêmes chiffres (sauf une énergie absurde d'autrefois). `to` : son
 * nouveau moment ; « Ce midi une quiche », refaite le soir, devient « Une quiche ».
 * @param {Partial<Meal> & { label: string }} m @param {string|null} [to]
 */
export function mealCopy(m, to) {
  const n = mealNums(/** @type {Meal} */ (m)), keep = isNum(m.kcal) && n.kcal === m.kcal;
  const said = to ? momentSaid(flat(`${m.label} ${m.text || ""}`)) : null, bare = (/** @type {string} */ t) => (said && said !== to ? withoutMoment(t) : t);
  return { label: bare(m.label), ...(m.text ? { text: bare(m.text) } : {}), ...(to ? { moment: to } : {}), ...(keep && m.foods && m.foods.length ? { foods: m.foods } : {}), ...(keep ? { kcal: m.kcal, ...(isNum(m.protein) ? { protein: m.protein } : {}), ...(isNum(m.carbs) ? { carbs: m.carbs } : {}), ...(isNum(m.fat) ? { fat: m.fat } : {}) } : {}), ...(m.by === "ia" ? { by: /** @type {const} */ ("ia") } : {}) };
}
