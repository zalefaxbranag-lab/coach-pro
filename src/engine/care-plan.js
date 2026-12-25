// @ts-check
/**
 * Une séance du programme telle qu'elle se fait un jour ordinaire (ELV-01) : ni douleur, ni fatigue, ni coupure, mais le matériel, les
 * zones à ménager et ce que dit le questionnaire santé. C'est sa durée que l'app annonce partout où aucun jour précis n'est en jeu
 * (« Ton programme », programme proposé à l'accueil) : jamais celle du programme écrit quand la séance se fait autrement.
 * Et ce qu'une grossesse change au programme, pour le coach (ELV-06) : sa fiche, l'éditeur, la file.
 * Pur : aucune horloge.
 */
import { clientOf, dayKeyOf, isKey, isNum, programFor, rulesOf, tzOf } from "./util.js";
import { sharedPlan } from "./session.js";
import { guardOf } from "./swap.js";
import { careHushed, pregnancyCare } from "./care.js";
import { CLEARANCE_IDS, TALK_IDS, talkPending } from "../domain/health.js";
import { PREGNANCY_RULE, PREGNANCY_WITHOUT } from "../domain/pregnancy.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Program} Program */
/** @typedef {import("./session.js").TodayPlan} TodayPlan */

/**
 * L'élève quand plus rien n'attend, ni feu vert ni « J'en ai parlé » : pour dire ce que seront ses séances ordinaires.
 * @param {Client} c @returns {Client}
 */
const careReady = c => (c.health ? { ...c, health: { ...c.health, talked: { at: 0, ids: [...TALK_IDS] }, cleared: { at: 0, by: "eleve", ids: [...CLEARANCE_IDS] } } } : c);
/** Cet élève-là et son journal vide, gardés : les mémos du moteur sont rangés par journal. @type {WeakMap<object, { client: Client, days: Record<string, any> }>} */
const USUAL = new WeakMap();
/** @param {Client} c */
const usualOf = c => { let u = USUAL.get(c); if (!u) USUAL.set(c, (u = { client: careReady(c), days: {} })); return u; };

/**
 * La séance `sessionId` un jour ordinaire, une fois que plus rien n'attend. `program` : un autre que celui en cours (brouillon de
 * l'éditeur, bibliothèque). null : élève ou séance inconnus.
 * @param {World} world @param {string} clientId @param {string} sessionId @param {number} now @param {Program|null} [program]
 * @returns {TodayPlan|null}
 */
export function usualPlan(world, clientId, sessionId, now, program = null) {
  const c = clientOf(world, clientId), p = c ? program || programFor(world, c.id) : null;
  if (!c || !p || !(p.sessions || []).some(s => s && s.id === sessionId)) return null;
  const u = usualOf(c);
  return sharedPlan(u.client, p, u.days, rulesOf(world, c.id), now, { sessionId, coachName: world.coach ? world.coach.firstName : undefined, solo: !world.coach });
}

/** Sa durée, en minutes ; 0 : séance inconnue. @param {World} world @param {string} clientId @param {string} sessionId @param {number} now @param {Program|null} [program] */
export const usualMinutes = (world, clientId, sessionId, now, program = null) => { const p = usualPlan(world, clientId, sessionId, now, program); return (p && p.minutes) || 0; };

/** Durée de chaque séance d'un programme pour cet élève. @param {World} world @param {string} clientId @param {Program} program @param {number} now @returns {number[]} */
export const programMinutes = (world, clientId, program, now) => (program.sessions || []).map(s => usualMinutes(world, clientId, s.id, now, program)).filter(m => m > 0);

/** Le coach choisit lui-même les exercices de cet élève (`leadPlan`). @param {Client|null|undefined} c */
export const leads = c => !!pregnancyCare(c) && isNum(c && c.health && c.health.coachPlan);

/**
 * Ce que l'app ne propose pas d'elle-même à cet élève aujourd'hui, dans « Remplacer », l'assistant et « Changer l'exercice » du coach :
 * la règle de sa séance (`guardOf`). @param {Client|null|undefined} c @param {{ mode?: string, ease?: import("../domain/cycle-day.js").Ease }|null|undefined} plan
 */
export const guardFor = (c, plan) => guardOf({ pregnant: !!pregnancyCare(c), mode: plan && plan.mode, lead: leads(c), ease: plan && plan.ease });

/**
 * Ce que l'app remplace d'office dans ce programme pour une grossesse ou un accouchement récent, exercice par exercice : une fois que
 * l'élève en a parlé à un professionnel de santé. Vide : rien à remplacer, le coach choisit lui-même, ou il n'en sait rien.
 * @param {World} world @param {string} clientId @param {number} now @param {Program|null} [program] celui en cours par défaut
 * @returns {{ sessionId: string, session: string, itemId: string, from: string, to: string }[]} `to` vide : retiré
 */
export function careSwaps(world, clientId, now, program = null) {
  const c = clientOf(world, clientId), care = pregnancyCare(c), p = c ? program || programFor(world, c.id) : null;
  if (!c || !c.health || !p || !care || care.priv || leads(c)) return [];
  const out = [];
  for (const s of p.sessions || []) {
    const plan = s && usualPlan(world, clientId, s.id, now, p);
    if (!plan) continue;
    for (const it of plan.items) if (it.sub && it.sub.rule === PREGNANCY_RULE) out.push({ sessionId: s.id, session: s.name, itemId: it.itemId, from: it.sub.fromName, to: it.sub.toName });
    for (const r of plan.removed) if (r.rule === PREGNANCY_RULE) out.push({ sessionId: s.id, session: s.name, itemId: r.itemId, from: r.name, to: "" });
  }
  return out;
}

/**
 * Ce que deviennent ses séances, dit au coach en une phrase sans point ; "" : rien de particulier, ou rien qu'il doive savoir (une
 * grossesse dite dans un échange privé). @param {Client|null|undefined} c
 */
export function careSessions(c) {
  if (!c || careHushed(c)) return "";
  if (talkPending(c.health).length) return "En attendant d'en avoir parlé à un professionnel de santé, ses séances restent douces (marche et mobilité, sans charge)";
  if (!pregnancyCare(c)) return "";
  return leads(c) ? "Tu choisis ses exercices : l'app ne les remplace plus d'office, et n'ajoute jamais de poids toute seule" : `Ses séances s'adaptent : une série de moins, aucun poids ajouté par l'app, ${PREGNANCY_WITHOUT}`;
}

/**
 * « En parler d'abord » attend depuis quand : ses séances restent douces sans limite de temps, le coach ne doit pas l'oublier (comme le
 * feu vert, `clearanceOf`). null : rien n'attend, sa carte « questionnaire » est encore là, ou il n'en sait rien. `seen` : quand il a vu le
 * questionnaire ; `told` : l'élève l'a écrit dans le fil, rien ne dit que le coach a vu ce que ça change.
 * @param {Client} c @returns {{ since: string, seen: number|null, told: boolean }|null}
 */
export function talkSince(c) {
  const h = c.health, ids = talkPending(h);
  if (!h || !ids.length || careHushed(c)) return null;
  const asked = ids.some(id => h.answers && h.answers[id] === true), told = !!(h.said && !h.said.priv) && ids.includes("grossesse") && !(h.answers && h.answers.grossesse === true);
  if (asked && !isNum(h.coachAck)) return null;
  const at = told && h.said ? h.said.at : /** @type {number} */ (h.coachAck);
  return { since: !told && isKey(h.date) ? h.date : dayKeyOf(at, tzOf(c)), seen: told ? null : at, told };
}
