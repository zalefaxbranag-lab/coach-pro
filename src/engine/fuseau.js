// @ts-check
/**
 * L'élève voyage : sa journée suit l'heure de son téléphone (VE-12, C14). À Tokyo, mercredi 8 h, c'est mercredi, même si
 * Paris est encore mardi.
 * - Rien ne se perd ni ne se double : les jours déjà notés gardent leur date, et les heures d'avant leur fuseau
 *   (`client.tzBefore`, lu par `tzAt`).
 * - Vers l'ouest, l'heure recule : si la journée en cours a déjà quelque chose (Tokyo, mercredi 5 h, puis Paris, encore
 *   mardi 21 h), l'app reste sur cette journée-là jusqu'à ce que l'heure locale l'ait rejointe. Revenir au mardi ferait
 *   remplacer la pesée de mardi, et laisserait le mercredi en suspens.
 * - Seulement sur le téléphone de l'élève : c'est la vue qui le sait (`followPhone`, views/shared/world-sync.js).
 * Pur : l'instant arrive en argument.
 */
import { setClient } from "../lib/store.js";
import { AGENDA_KINDS } from "./agenda.js";
import { arr } from "./ops.js";
import { clientOf, daysOf, dayKeyOf, isNum, tzOf, validTz } from "./util.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Day} Day */

/** Fuseaux d'avant gardés au plus (les plus récents). */
const MAX_ZONES = 24;

/** La journée porte-t-elle quelque chose que l'élève (ou son coach) a noté ? @param {Day|undefined} d */
export function dayUsed(d) {
  if (!d || typeof d !== "object") return false;
  for (const [k, v] of Object.entries(d)) {
    if (k === "date" || k === "backAt" || v === undefined || v === null) continue;
    if (Array.isArray(v) ? v.length : typeof v === "object" ? Object.keys(v).length : v) return true;
  }
  return false;
}

/**
 * L'heure du téléphone de l'élève a changé : `{ clientId, timezone }`. Même fuseau, fuseau inconnu, ou retour en arrière
 * sur une journée déjà commencée : même monde (l'appel suivant réessaie).
 * @param {World} w @param {{ clientId: string, timezone: string }} a @param {number} now @returns {World}
 */
export function moveZone(w, a, now) {
  const c = w && a ? clientOf(w, a.clientId) : null;
  if (!c || !isNum(now) || !validTz(a.timezone) || a.timezone === c.timezone) return w;
  const was = tzOf(c), to = a.timezone;
  const today = dayKeyOf(now, was), next = dayKeyOf(now, to);
  const days = daysOf(w, c.id);
  if (next < today && Object.keys(days).some(k => k > next && dayUsed(days[k]))) return w;
  const n = setClient(w, c.id, x => ({ ...x, timezone: to, tzBefore: [...arr(x.tzBefore), { tz: was, to: now }].slice(-MAX_ZONES) }));
  // La journée recommence : ce que l'agenda en avait déjà dit (« pas faite mardi ») n'a plus lieu d'être.
  const early = (/** @type {any} */ d) => !!d && d.clientId === c.id && d.status === "appliquee" && AGENDA_KINDS.includes(d.kind) && !!d.data && d.data.date >= next;
  return next < today && arr(n.decisions).some(early) ? { ...n, decisions: n.decisions.filter(d => !early(d)) } : n;
}
