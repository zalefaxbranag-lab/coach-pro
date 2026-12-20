// @ts-check
/**
 * « Ce que l'app a géré pour toi » : décisions automatiques (logistique, progression) appliquées sur une période,
 * par type, et temps gagné — une estimation, toujours libellée comme telle.
 */
import { fmtDuration } from "../lib/dates.js";
import { joinFr } from "../lib/format.js";
import { isNum, isKey, at, shift, coachTzOf } from "./util.js";
import { arr } from "./ops.js";

/** @typedef {import("../lib/types.js").World} World */

/** Libellés (un, plusieurs) et minutes estimées par type de décision ou de tâche. */
const KINDS = {
  seance_decalee: ["séance décalée", "séances décalées", 3],
  seance_sautee: ["séance réorganisée", "séances réorganisées", 2],
  rattrapage_propose: ["rattrapage proposé", "rattrapages proposés", 3],
  seance_retiree: ["séance retirée", "séances retirées", 3],
  seance_express: ["séance express proposée", "séances express proposées", 4],
  exercice_remplace: ["exercice remplacé", "exercices remplacés", 4],
  exercice_retire: ["exercice retiré", "exercices retirés", 3],
  journee_recalculee: ["journée recalculée", "journées recalculées", 5],
  hausse_charge: ["charge ajustée", "charges ajustées", 2],
  baisse_charge: ["charge allégée", "charges allégées", 2],
  bilan_prepare: ["bilan préparé", "bilans préparés", 10],
};

/** @param {World} w @param {number|string} v @param {boolean} end */
function toTs(w, v, end) {
  if (isNum(v)) return v;
  if (isKey(v)) return end ? at(shift(/** @type {string} */ (v), 1), 4, 0, coachTzOf(w)) - 1 : at(/** @type {string} */ (v), 4, 0, coachTzOf(w));
  return end ? Infinity : -Infinity;
}

/**
 * Résumé de ce que l'app a géré entre `from` et `to` (instants en ms, ou clés de jour incluses).
 * @param {World} world @param {number|string} from @param {number|string} to
 * @returns {{count:number, byKind:{kind:string, label:string, n:number}[], minutesSaved:number, minutesLabel:string, text:string, label:'estimation'}}
 */
export function autopilot(world, from, to) {
  const a = toTs(world, from, false), b = toTs(world, to, true);
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const d of arr(world && world.decisions)) {
    if (!d || !isNum(d.at) || d.at < a || d.at > b) continue;
    if (d.family !== "logistique" && d.family !== "progression") continue;
    if (d.status !== "appliquee" && d.status !== "approuvee") continue;
    if (!(d.kind in KINDS)) continue;
    counts.set(d.kind, (counts.get(d.kind) || 0) + 1);
  }
  // Bilans préparés automatiquement (chiffres + résumé), qu'ils soient validés ou non.
  let bilans = 0;
  for (const c of arr(world && world.checkins)) {
    if (!c || !isKey(c.week)) continue;
    const t = at(c.week, 12, 0, coachTzOf(world)) + 7 * 86400000;
    if (t >= a && t <= b) bilans++;
  }
  if (bilans) counts.set("bilan_prepare", bilans);
  const byKind = [...counts.entries()]
    .map(([kind, n]) => { const k = /** @type {any} */ (KINDS)[kind]; return { kind, n, label: `${n} ${n > 1 ? k[1] : k[0]}`, min: n * k[2] }; })
    .sort((x, y) => y.n - x.n || (x.kind < y.kind ? -1 : 1));
  const minutesSaved = byKind.reduce((s, k) => s + k.min, 0);
  const count = byKind.reduce((s, k) => s + k.n, 0);
  const text = count ? `${joinFr(byKind.slice(0, 3).map(k => k.label))}.` : "Rien à gérer pour l'instant.";
  return {
    count, byKind: byKind.map(({ kind, label, n }) => ({ kind, label, n })), minutesSaved,
    minutesLabel: minutesSaved ? `≈ ${fmtDuration(minutesSaved)} gagnées (estimation)` : "", text, label: "estimation",
  };
}
