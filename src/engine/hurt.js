// @ts-check
/**
 * Ce qui fait mal aujourd'hui : noter plusieurs douleurs sans en perdre une (VE-04), et ne pas repartir sans nouvelles
 * d'une douleur forte ou d'un signe grave (VE-01). Lectures dans readiness.js (`painListOf`, `painsToFollow`).
 */
import { painListOf, byStrength, isSeverePain, unanswered, STRONG_DAYS } from "./readiness.js";
import { physicalAlertsOf } from "./alerts.js";
import { gap, isNum } from "./util.js";

/** @typedef {import("../lib/types.js").Readiness} Readiness */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {import("./readiness.js").Pain} Pain */
/** Ce que l'élève dit d'UNE zone : sa note (0 : aucune douleur), et ses mots (absents : ceux déjà notés restent). @typedef {{ zone:string, score:number, note?:string }} Said */

/**
 * La forme du jour avec ce que l'élève vient de dire, zone par zone : chaque réponse ne change que SA zone, les autres
 * douleurs du jour restent telles quelles. Baisser ou retirer une douleur demande donc un geste sur elle (note 0). Rien à
 * changer : la même forme. `days`, `today` : tant qu'une douleur forte d'un jour d'avant attend des nouvelles, « je n'ai plus mal »
 * pour une zone ne vaut pas « aucune douleur ».
 * @param {Readiness} r @param {readonly Said[]} said @param {Record<string, Day>} days @param {string} today @returns {Readiness}
 */
export function withPains(r, said, days, today) {
  /** @type {Pain[]} */
  let list = painListOf(r);
  if (!said.length && !list.length && !r.noPain) return unanswered(days, today, r).length ? r : { ...r, pain: null }; // rien ne fait mal
  let noPain = Array.isArray(r.noPain) ? r.noPain.slice() : [];
  for (const s of said) {
    const was = list.find(p => p.zone === s.zone);
    list = list.filter(p => p.zone !== s.zone);
    noPain = noPain.filter(z => z !== s.zone);
    if (s.score > 0) {
      const note = s.note !== undefined ? s.note : was ? was.note || "" : "";
      list.push({ zone: s.zone, score: Math.round(s.score), ...(note ? { note } : {}) });
    } else noPain.push(s.zone);
  }
  list.sort(byStrength);
  const { pain, pains, noPain: _, ...rest } = r;
  /** @type {Readiness} */
  const out = { ...rest };
  if (noPain.length) out.noPain = noPain;
  if (list.length) out.pain = list[0];
  else if (!unanswered(days, today, out).length) out.pain = null;
  if (list.length > 1) out.pains = list;
  return out;
}

/** Une douleur que le coach reçoit : à son seuil ou au-dessus, ou forte. @param {Pain} p @param {number} threshold */
export const isSignal = (p, threshold) => p.score >= threshold || isSeverePain(p.score, p.note);

/**
 * Signe grave physique d'un jour d'avant (malaise, poitrine, souffle…) dont l'élève n'a pas donné de nouvelles : « Comment
 * ça va depuis ton malaise de vendredi ? » passe avant « Commencer » (VE-01). Une réponse suffit ; ses séances restent
 * douces jusqu'au feu vert d'un médecin (`clearanceWait`). null : rien à demander (répondu, feu vert donné, trop ancien).
 * @param {Client|null|undefined} client @param {Record<string, Day>|null|undefined} days @param {string} today
 * @returns {import("./alerts.js").AlertRef|null}
 */
export function alertToFollow(client, days, today) {
  const h = client && client.health;
  const since = h && h.cleared && isNum(h.cleared.at) ? h.cleared.at : -Infinity;
  const a = physicalAlertsOf(days).filter(x => x.date < today && gap(x.date, today) <= STRONG_DAYS && x.at > since).pop();
  if (!a || !days) return null;
  for (const k in days) if (k > a.date && k <= today && days[k] && days[k].readiness && /** @type {Readiness} */ (days[k].readiness).afterAlert) return null;
  return a;
}
