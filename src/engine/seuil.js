// @ts-check
/**
 * Seuil de douleur changé par le coach (VC-08), pour un élève ou pour tous : il ne vaut que pour la suite.
 * - Une douleur déjà notée garde le seuil que l'élève connaissait en la notant (`pain.seuil`, lu partout par `limitOf`,
 *   readiness.js). Baissé, il ne livre pas au coach ce qui avait été noté en confiance, même un mois avant ; relevé, il ne cache pas ce
 *   qui a été transmis, et la séance du jour garde sa protection. Revenu au seuil d'avant, la marque s'en va : les journées
 *   redeviennent celles d'avant.
 * - L'élève l'apprend dans le fil, et le lit dans « Ce que Léa voit ». Un réglage fait en plusieurs touches ne laisse qu'un mot.
 * Pur ; appelé par `setCoachRules` et `updateClient` (commands.js).
 */
import { awaitingInvite, clientOf, daysOf, isNum, rulesOf } from "./util.js";
import { arr, addMessage } from "./ops.js";
import { coachSees } from "./shared.js";
import { studentAway } from "./reach.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {import("./readiness.js").Pain} Pain */

/** Réglages faits à la suite (30 min, rien d'autre dans le fil) : un seul mot, du premier seuil au dernier. */
const MERGE_MS = 30 * 60000;

/** La même douleur, avec le seuil qui valait quand elle a été notée ; aucune marque s'il vaut encore. @template {Pain} P @param {P} p @param {number} was @param {number} next @returns {P} */
function marked(p, was, next) {
  if (!p || typeof p !== "object" || !(p.score > 0)) return p;
  const at = isNum(p.seuil) ? p.seuil : was;
  if (at !== next) return p.seuil === at ? p : { ...p, seuil: at };
  if (p.seuil === undefined) return p;
  const { seuil, ...rest } = p;
  return /** @type {P} */ (rest);
}

/** Les journées d'un élève quand le seuil passe de `was` à `next` : seules celles qui ont une douleur changent. @param {Record<string, Day>} days @param {number} was @param {number} next */
export function keepLimits(days, was, next) {
  /** @type {Record<string, Day>|null} */
  let out = null;
  for (const key in days) {
    const r = days[key] && days[key].readiness;
    if (!r || !(r.pain || Array.isArray(r.pains))) continue;
    const pain = r.pain ? marked(r.pain, was, next) : r.pain, pains = Array.isArray(r.pains) ? r.pains.map(p => marked(p, was, next)) : null;
    if (pain === r.pain && !(pains && pains.some((p, i) => p !== /** @type {Pain[]} */ (r.pains)[i]))) continue;
    if (!out) out = { ...days };
    out[key] = { ...days[key], readiness: { ...r, ...(pain ? { pain } : {}), ...(pains ? { pains } : {}) } };
  }
  return out || days;
}

/**
 * Ce que l'élève lit dans le fil, avec les mots de « Ce que Léa voit » (jamais « seuil »). `shared` : sa forme du jour est partagée ;
 * `away` : son app est sur un autre téléphone, rien n'en part (reach.js), le mot ne promet donc rien. Réglage relevé et forme gardée
 * pour soi : une douleur plus légère n'arrive plus chez le coach, il invite à l'écrire.
 * @param {string} coach @param {number} was @param {number} next @param {{ shared:boolean, away:boolean }} o
 */
export function thresholdText(coach, was, next, { shared, away }) {
  const head = `${coach} a changé un réglage : dès maintenant,`, past = "Rien ne change pour ce que tu as déjà noté.";
  if (away) return `${head} ta séance s'adapte à partir d'une douleur de ${next}/10 (avant : ${was}/10). ${past}`;
  return `${head} une douleur à partir de ${next}/10 (avant : ${was}/10) lui est transmise${shared ? "" : ", même sans partage de ta forme,"} et ta séance s'adapte.${
    !shared && next > was ? ` Une douleur plus légère t'inquiète ? Écris à ${coach === "Ton coach" ? "ton coach" : coach}.` : ""} ${past}`;
}

/** Le mot dans le fil ; revenu au seuil de départ, plus rien n'est dit. @param {World} w monde après @param {Client} c @param {number} was @param {number} next @param {number} now @returns {World} */
function tellThreshold(w, c, was, next, now) {
  if (!w.coach || c.status === "termine" || awaitingInvite(c, daysOf(w, c.id))) return w;
  const last = arr(w.messages).filter(m => m && m.clientId === c.id).pop();
  const prev = last && last.kind === "evenement" && isNum(last.seuil) && now - last.at >= 0 && now - last.at <= MERGE_MS ? last : null;
  const from = prev ? /** @type {number} */ (prev.seuil) : was, n = prev ? { ...w, messages: w.messages.filter(m => m !== prev) } : w;
  if (from === next) return n;
  const text = thresholdText(w.coach.firstName || "Ton coach", from, next, { shared: coachSees(c, "forme"), away: studentAway(w, c) });
  return addMessage(n, { clientId: c.id, from: "app", at: now, kind: "evenement", text, seuil: from }, now);
}

/** Élèves à qui ce changement vient d'écrire le nouveau seuil dans le fil : personne si le seuil est revenu où il était. @param {World} w avant @param {World} n après @returns {string[]} */
export function thresholdTold(w, n) {
  const had = new Set(arr(w.messages));
  return arr(n.messages).filter(m => m && isNum(m.seuil) && !had.has(m)).map(m => m.clientId);
}

/**
 * Le monde après un changement de règles (`n`), avec ce que les seuils de douleur qui bougent demandent : les douleurs déjà notées gardent
 * le leur, et l'élève le lit dans le fil. Seuls les élèves dont le seuil change vraiment (un seuil à part ne suit pas celui du coach).
 * @param {World} w monde d'avant @param {World} n monde d'après @param {number} now @returns {World}
 */
export function newThresholds(w, n, now) {
  let out = n;
  for (const c of arr(n.clients)) {
    if (!clientOf(w, c.id)) continue;
    const was = rulesOf(w, c.id).painThreshold, next = rulesOf(n, c.id).painThreshold;
    if (was === next) continue;
    const days = daysOf(out, c.id), kept = keepLimits(days, was, next);
    if (kept !== days) out = { ...out, days: { ...out.days, [c.id]: kept } };
    out = tellThreshold(out, c, was, next, now);
  }
  return out;
}
