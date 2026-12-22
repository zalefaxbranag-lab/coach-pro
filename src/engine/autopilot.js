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

/**
 * Barème unique du temps gagné (minutes par décision ou par tâche), exporté pour les vues : rien d'autre ne compte.
 * Seul ce qu'un coach ferait vraiment à la main est compté : replanifier une séance, remplacer un exercice, ajuster une
 * charge, préparer un bilan. Les « journées recalculées » (portions après un repas) ne comptent pas.
 */
export const SAVED_MINUTES = Object.freeze({
  seance_decalee: 3,
  seance_sautee: 2,
  rattrapage_propose: 3,
  seance_retiree: 3,
  seance_express: 4,
  exercice_remplace: 4,
  exercice_retire: 3,
  hausse_charge: 2,
  baisse_charge: 2,
  bilan_prepare: 10,
});
/**
 * Temps pour valider un bilan déjà préparé dans le parcours des bilans (minutes, estimation) : la file l'annonce
 * (« 5 bilans à valider · ≈ 8 min ») et le compte dans son temps estimé. Le temps gagné, lui, est `SAVED_MINUTES
 * .bilan_prepare` par bilan validé. Même barème partout (CR-08) : aucune constante dans les vues.
 */
export const BILAN_REVIEW_MINUTES = 1.5;
/** Minutes annoncées pour valider `n` bilans (« ≈ 8 min » pour 5) : entières, 1 au moins ; 0 sans bilan. @param {number} n */
export const bilansReviewMinutes = n => (Number.isFinite(n) && n > 0 ? Math.max(1, Math.round(n * BILAN_REVIEW_MINUTES)) : 0);

/** Libellés (un, plusieurs) par type compté. */
const LABELS = {
  seance_decalee: ["séance décalée", "séances décalées"],
  seance_sautee: ["séance réorganisée", "séances réorganisées"],
  rattrapage_propose: ["rattrapage proposé", "rattrapages proposés"],
  seance_retiree: ["séance retirée", "séances retirées"],
  seance_express: ["séance express proposée", "séances express proposées"],
  exercice_remplace: ["exercice remplacé", "exercices remplacés"],
  exercice_retire: ["exercice retiré", "exercices retirés"],
  hausse_charge: ["charge ajustée", "charges ajustées"],
  baisse_charge: ["charge allégée", "charges allégées"],
  bilan_prepare: ["bilan préparé", "bilans préparés"],
};

/** @param {World} w @param {number|string} v @param {boolean} end */
function toTs(w, v, end) {
  if (isNum(v)) return v;
  if (isKey(v)) return end ? at(shift(/** @type {string} */ (v), 1), 4, 0, coachTzOf(w)) - 1 : at(/** @type {string} */ (v), 4, 0, coachTzOf(w));
  return end ? Infinity : -Infinity;
}

/**
 * @typedef {{ kind:string, label:string, count:number, minutesEach:number, minutes:number }} SavedLine
 * `label` : le nom, sans le nombre, accordé (« séances décalées ») ; `minutes` = `count × minutesEach`.
 */

/**
 * Résumé de ce que l'app a géré entre `from` et `to` (instants en ms, ou clés de jour incluses), avec le temps gagné
 * calculé sur `SAVED_MINUTES` (une estimation, toujours libellée comme telle).
 * `breakdown` : le détail du calcul, par type (minutes décroissantes). `byKind` et `minutesSaved` : anciens noms.
 * @param {World} world @param {number|string} from @param {number|string} to
 * @returns {{count:number, minutes:number, breakdown:SavedLine[], byKind:{kind:string, label:string, n:number}[],
 *   minutesSaved:number, minutesLabel:string, text:string, label:'estimation'}}
 */
export function autopilot(world, from, to) {
  const a = toTs(world, from, false), b = toTs(world, to, true);
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const d of arr(world && world.decisions)) {
    if (!d || !isNum(d.at) || d.at < a || d.at > b) continue;
    if (d.family !== "logistique" && d.family !== "progression") continue;
    if (d.status !== "appliquee" && d.status !== "approuvee") continue;
    if (!(d.kind in SAVED_MINUTES) || d.kind === "bilan_prepare") continue;
    counts.set(d.kind, (counts.get(d.kind) || 0) + 1);
  }
  // Bilans préparés par l'app (chiffres, résumé, réponse), comptés quand le coach les valide : le temps est gagné à ce
  // moment-là. La fin du parcours des bilans (« ≈ 50 min gagnées ») et « gagnées cette semaine » de la file disent
  // donc la même chose, dès le retour à la file (CR-08). Un bilan pas encore validé ne compte pas encore.
  let bilans = 0;
  for (const c of arr(world && world.checkins)) {
    if (!c || c.status !== "valide" || !isNum(c.validatedAt)) continue;
    if (c.validatedAt >= a && c.validatedAt <= b) bilans++;
  }
  if (bilans) counts.set("bilan_prepare", bilans);
  /** @type {SavedLine[]} */
  const breakdown = [...counts.entries()]
    .map(([kind, n]) => {
      const each = /** @type {any} */ (SAVED_MINUTES)[kind];
      const l = /** @type {any} */ (LABELS)[kind];
      return { kind, label: n > 1 ? l[1] : l[0], count: n, minutesEach: each, minutes: n * each };
    })
    .sort((x, y) => y.minutes - x.minutes || y.count - x.count || (x.kind < y.kind ? -1 : 1));
  const minutes = breakdown.reduce((s, k) => s + k.minutes, 0);
  const count = breakdown.reduce((s, k) => s + k.count, 0);
  const byKind = breakdown.map(k => ({ kind: k.kind, label: `${k.count} ${k.label}`, n: k.count })).sort((x, y) => y.n - x.n || (x.kind < y.kind ? -1 : 1));
  // Plus de trois sortes : « Surtout … », pour que la phrase ne contredise pas le total affiché juste au-dessus.
  const text = count ? `${byKind.length > 3 ? "Surtout " : ""}${joinFr(byKind.slice(0, 3).map(k => k.label))}.` : "Rien à gérer pour l'instant.";
  return {
    count, minutes, breakdown, byKind, minutesSaved: minutes,
    minutesLabel: minutes ? `≈ ${fmtDuration(minutes)} gagnées (estimation)` : "", text, label: "estimation",
  };
}
