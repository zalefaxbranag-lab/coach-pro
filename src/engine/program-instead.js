// @ts-check
/**
 * Ce que l'élève fait vraiment à la place des exercices de son programme, un jour ordinaire (RC1-09) : une zone à ménager, sa santé, le
 * matériel qui lui manque. Le programme écrit par le coach et la séance ouverte par l'élève racontent ainsi la même chose : la fiche et
 * l'éditeur l'écrivent sous l'exercice. Une grossesse dite dans un échange privé n'apparaît jamais (`careHushed`).
 * Pur : aucune horloge.
 */
import { usualPlan } from "./care-plan.js";
import { careHushed } from "./care.js";
import { careZonesOf, zonesOf, EQUIP_RULE, HEALTH_RULE } from "./session.js";
import { clientOf } from "./util.js";
import { PREGNANCY_RULE } from "../domain/pregnancy.js";
import { zoneLabel } from "../domain/zones.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Program} Program */

/**
 * @param {World} world @param {string|null|undefined} clientId @param {Program|null|undefined} program celui sous les yeux (brouillon compris) @param {number} now
 * @returns {Map<string, string>} exercice (`item.id`) → « En ce moment : Pont fessier (genou) », « En ce moment : retiré (genou) »
 */
export function doneInstead(world, clientId, program, now) {
  /** @type {Map<string, string>} */
  const out = new Map();
  const c = clientId ? clientOf(world, clientId) : null;
  if (!c || !program) return out;
  const zones = careZonesOf(c), hushed = careHushed(c);
  /** @param {string|undefined} rule @param {string|undefined} from */
  const because = (rule, from) => {
    if (rule === HEALTH_RULE) { const z = zonesOf(from).find(x => zones.includes(x)); return z ? zoneLabel(z).toLowerCase() : "zone à ménager"; }
    if (rule === EQUIP_RULE) return "son matériel";
    return rule === PREGNANCY_RULE && hushed ? "" : "sa santé";
  };
  for (const s of program.sessions || []) {
    const plan = s && usualPlan(world, c.id, s.id, now, program);
    if (!plan) continue;
    const ids = new Map((s.blocks || []).flatMap(b => (b.items || []).map(it => /** @type {[string, string|undefined]} */ ([it.id, it.exerciseId]))));
    /** @param {string} itemId @param {string} to @param {string|undefined} rule */
    const say = (itemId, to, rule) => { const why = because(rule, ids.get(itemId)); if (why) out.set(itemId, `En ce moment : ${to} (${why})`); };
    for (const x of plan.substitutions) say(x.itemId, x.toName, x.rule);
    for (const x of plan.removed) say(x.itemId, "retiré", x.rule);
  }
  return out;
}
