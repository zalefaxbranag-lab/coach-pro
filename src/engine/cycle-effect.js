// @ts-check
/**
 * Ce que la note de cycle du jour change à la séance, en chiffres : avant, après. « Mon cycle » le montre sous les réponses, au moment où
 * elles sont données ; la forme du jour aussi, avant de commencer. Rien n'est écrit : le plan du jour est calculé avec et sans la note.
 */
import { clientOf, daysOf } from "./util.js";
import { todayFor } from "./session.js";
import { isCycleWhy } from "../domain/cycle-day.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("./session.js").TodayPlan} TodayPlan */
/**
 * plan : la séance telle qu'elle est maintenant ; before : la même, sans la note ; by : la séance suit la note (sinon une douleur, un avis
 * médical ou une reprise décide déjà) ; swaps : « Saut sur box » → « Montée sur banc », « sans saut » (`to` vide : retiré).
 * @typedef {{ plan: TodayPlan, before: TodayPlan, by: boolean, sets: { from: number, to: number }, minutes: { from: number, to: number },
 *   swaps: { from: string, to: string, tail: string }[] }} CycleEffect
 */

/** « …, sans saut. » → « sans saut » @param {string} why */
const tailOf = why => { const i = why.lastIndexOf(", "); return i < 0 ? "" : why.slice(i + 2).replace(/\.$/, ""); };

/**
 * null : pas de séance à faire aujourd'hui (repos, faite, en cours). Sans note du jour, `plan` et `before` sont la même séance.
 * @param {World} world @param {string} clientId @param {number} now @returns {CycleEffect|null}
 */
export function cycleEffect(world, clientId, now) {
  const c = clientOf(world, clientId), plan = c && todayFor(world, clientId, now);
  if (!c || !plan || plan.kind !== "seance" || !plan.sessionId || plan.log) return null;
  const days = daysOf(world, clientId) || {}, day = days[plan.date];
  let before = plan;
  if (plan.ease && day) {
    const { cycle: _, ...rest } = day;
    before = todayFor({ ...world, days: { ...world.days, [clientId]: { ...days, [plan.date]: rest } } }, clientId, now) || plan;
  }
  const swaps = [
    ...plan.items.filter(it => it.sub && isCycleWhy(it.sub)).map(it => ({ from: /** @type {any} */ (it.sub).fromName, to: /** @type {any} */ (it.sub).toName, tail: tailOf(/** @type {any} */ (it.sub).why) })),
    ...plan.removed.filter(isCycleWhy).map(r => ({ from: r.name, to: "", tail: "" })),
  ];
  return {
    plan, before, swaps, by: plan.modeBy === "cycle" || (!!plan.ease && !plan.ease.level && plan.mode === "normale"),
    sets: { from: before.setsPlanned, to: plan.setsPlanned }, minutes: { from: before.minutes || 0, to: plan.minutes || 0 },
  };
}
