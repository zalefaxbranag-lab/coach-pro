// @ts-check
/**
 * Dictée : les mêmes questions que sur les écrans avant de noter un chiffre étonnant (VE-11) : pesée loin de la dernière,
 * tour de taille en pouces, repas de plus de 3 000 kcal, nuit de 14 h, 200 kg au squat goblet. La ligne arrive décochée avec sa question ; la
 * cocher, c'est répondre « oui ». Les règles sont celles des écrans (domain/plausible.js, `oddValues`).
 * Pur, sauf `DoubtLine` (la question sous la ligne).
 */
import { html } from "../../lib/html.js";
import * as E from "../../engine/index.js";
import { addDays } from "../../lib/dates.js";
import { num } from "../../lib/format.js";
import { parseMeal } from "../../domain/nutrition.js";
import { getExercise, isPerHand } from "../../domain/exercises.js";
import { mealAsk, measureCheck, sleepCheck, weighCheck } from "../../domain/plausible.js";
import { measureOf } from "../../domain/measures.js";
import { oddValues } from "./session-plan.js";
import { weighNear } from "./past-words.js";
import { NB } from "./settings-words.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("./dictation-ctx.js").DicteeCtx} DicteeCtx */

/** @param {unknown} v @returns {v is number} */
const isNum = v => typeof v === "number" && Number.isFinite(v);

/** Un sport, une sortie : la durée change du tout au tout d'une fois à l'autre (dix minutes d'échauffement mardi, deux heures de vélo
 * dimanche). Elle n'étonne qu'au-delà de quatre heures. */
const LONG_SEC = 4 * 3600;

/** Le repère d'une pesée : aujourd'hui, la dernière d'avant (celle du jour, on la corrige peut-être) ; un jour passé, la plus
 * proche (`weighNear`, comme la feuille « Hier »). @param {Record<string, any>} days @param {string} date @param {string} today */
function kgAround(days, date, today) {
  if (date !== today) return weighNear(days, date);
  const w = E.lastWeighIn(days, addDays(date, -1));
  return w ? w.kg : null;
}

/** @typedef {{ ask: string, yes: string }} Doubted `ask` : ligne décochée ; `yes` : cochée quand même */
/** @param {string} q @returns {Doubted} */
const asked = q => ({ ask: `${q} Coche si c'est bien ça.`, yes: `${q} Tu as dit oui.` });

/**
 * La question d'une ligne de l'aperçu, ou null : rien d'étonnant.
 * @param {any} a action validée @param {{ w: World, clientId: string, ctx: DicteeCtx, numbers: boolean }} o
 *   `numbers` : l'élève voit des calories (sinon, on ne lui en parle pas).
 * @returns {Doubted|null}
 */
export function doubtOf(a, { w, clientId, ctx, numbers }) {
  if (!a) return null;
  const days = E.daysOf(w, clientId);
  if (a.type === "poids") { const q = weighCheck(a.kg, kgAround(days, a.day && a.day.date ? a.day.date : ctx.date, ctx.date), E.hidesWeight(E.clientOf(w, clientId))); return q ? asked(q.msg) : null; }
  if (a.type === "mesure") {
    const m = measureOf(a.zone), last = m ? E.lastMeasures(days, a.day && a.day.date ? a.day.date : ctx.date)[m.id] : null;
    const q = m ? measureCheck(m, isNum(a.said) ? a.said : a.cm, last ? last.cm : null) : null;
    // Des pouces, une virgule oubliée : la ligne porte déjà le chiffre rattrapé.
    return !q ? null : isNum(a.said) ? { ask: `${q.msg} Coche pour noter ${E.cmTxt(a.cm)}.`, yes: `Tu as dit ${num(a.said, 1)}${NB}: ce sera ${E.cmTxt(a.cm)}.` } : asked(q.msg);
  }
  if (a.type === "forme") { const q = isNum(a.sleepH) ? sleepCheck(a.sleepH) : null; return q ? asked(q.msg) : null; }
  if (a.type === "repas" && numbers) {
    const read = isNum(a.kcal) ? null : parseMeal(a.label);
    const q = mealAsk(isNum(a.kcal) ? a.kcal : read && read.kcal);
    // Au-delà du possible, le repas se garde, jamais ses calories (`logMeal`) : le dire avant.
    return !q ? null : q.keep ? asked(q.msg) : { ask: `${q.msg} Si tu le coches, il est noté sans les calories.`, yes: "Il sera noté sans les calories." };
  }
  if (a.type === "serie") {
    // Le repère, chiffre par chiffre : ce qui est prévu aujourd'hui, sinon la dernière fois que cet exercice a été fait.
    const it = ((ctx.session && ctx.session.items) || []).find(x => x.id === a.itemId || (!!a.exerciseId && x.exerciseId === a.exerciseId));
    const exId = (it && it.exerciseId) || a.exerciseId || "";
    const last = exId ? E.exerciseSeries(days, exId).pop() : undefined, ex = getExercise(exId);
    const outing = !ex || (ex.region === "cardio" && ex.pattern === "cardio");
    /** @type {Record<string, unknown>} */
    const plan = { reps: it && it.reps ? it.reps[1] : null, kg: it ? it.kg : null }, before = /** @type {any} */ (last || {});
    for (const k of ["reps", "kg", "sec"]) {
      if (!isNum(a[k]) || (k === "sec" && outing && a[k] <= LONG_SEC)) continue;
      const odd = oddValues({ [k]: a[k] }, { [k]: isNum(plan[k]) ? plan[k] : k === "sec" && outing ? undefined : before[k] }, isPerHand(exId), isNum(plan[k]) ? "prevu" : "avant");
      if (odd) return asked(`${odd.title} ${odd.text.replace(/ ?Vérifie avant de noter\.$/, "")}`.trim());
    }
    return null;
  }
  return null;
}

/**
 * Ce qui n'a pas été compris, sans les calories d'un repas quand sa ligne en parle déjà (ou quand l'élève n'en voit pas) :
 * jamais « Pas compris : les calories du repas » en plus de la question.
 * @template {{ why: string }} R @param {R[]} rejected @param {any[]} actions @param {{ w: World, clientId: string, ctx: DicteeCtx, numbers: boolean }} o @returns {R[]}
 */
export const stillUnread = (rejected, actions, o) => (actions.some(a => a.type === "repas" && (!o.numbers || doubtOf(a, o)))
  ? rejected.filter(r => !/^(?:calories|protéines) hors limites/.test(r.why)) : rejected);

/** La question, sous le titre de la ligne : entière (jamais coupée à deux lignes), lisible même décochée. @param {{ odd: Doubted|null, on: boolean }} p */
export const DoubtLine = ({ odd, on }) => (odd ? html`<span class="sc-odd">${on ? odd.yes : odd.ask}</span>` : null);
