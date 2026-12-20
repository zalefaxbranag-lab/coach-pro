// @ts-check
/**
 * Dictée « dis-moi ce que tu as fait » : application des actions (déjà validées par `validateActions`) au monde.
 * Pur : aucune horloge (l'instant arrive en argument), aucun hasard, aucun DOM, aucun store. Le store peut rejouer la
 * fonction (annulation d'un changement plus ancien) : même entrée → même sortie.
 *
 * Correspondance (src/ai/README.md §4, src/engine/README.md §3) :
 * - `forme` → `saveReadiness` (fusion avec la saisie du jour, sinon 2) ; une douleur → `reportPain` (adaptation de la
 *   séance, alerte au coach au-delà de son seuil) ;
 * - `poids` → `logWeight` ; `habitude` → `setHabit` ; `repas` → `logMeal {label, kcal, protein, by:'ia'}` ;
 * - `serie` → séance du jour commencée si besoin (`startSession`), puis `logSets` (`sets` fois la même série) sur
 *   l'exercice de la séance qui correspond (itemId, sinon exercice, sinon nom). Le moteur ne sait pas noter une série
 *   hors programme : l'action est alors rapportée, rien n'est inventé ;
 * - `seance_faite` → `finishSession {rpe, note}` (séance commencée puis finie si rien n'était en cours) ;
 * - `note_coach` → `sendMessage {from:'eleve', toCoach:true}`.
 * Ordre d'application : forme, corps et journée, séries, fin de séance, message. La séance n'est commencée que si la
 * série peut y être notée (rien d'inutile dans le monde).
 */
import * as E from "../../engine/index.js";
import { getExercise, exerciseByName, normText } from "../../domain/exercises.js";
import { itemsOf } from "../../domain/program.js";
import { isZone } from "../../domain/zones.js";
import { isKey } from "../../lib/dates.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Action} Action */
/** @typedef {'seance'|'seances'|'forme'|'jour'|'progres'|'fil'} ApplyLink */
/** @typedef {{ index:number, action:Action, link:ApplyLink }} Applied */
/** @typedef {{ index:number, action:Action, why:string }} Skipped */
/**
 * @typedef {{ world:World, applied:Applied[], skipped:Skipped[], started:{name:string}|null, finished:boolean }} ApplyReport
 */

/** Ordre d'application par type (stable à l'intérieur d'un type). */
const ORDER = { forme: 0, poids: 1, habitude: 1, repas: 1, serie: 2, seance_faite: 3, note_coach: 4 };

/** @param {unknown} v @returns {v is number} */
const isNum = v => typeof v === "number" && Number.isFinite(v);
/** @param {unknown} v @param {number} lo @param {number} hi */
const intIn = (v, lo, hi) => Number.isInteger(v) && /** @type {number} */ (v) >= lo && /** @type {number} */ (v) <= hi;

/**
 * Nom lisible de l'exercice d'une action `serie`.
 * @param {any} a
 */
export function actionExerciseName(a) {
  const ex = getExercise(a && a.exerciseId);
  if (ex) return ex.name;
  const n = a && typeof a.exercise === "string" ? a.exercise.trim() : "";
  return n || "Cet exercice";
}

/**
 * Applique les actions et rend compte de ce qui a été noté ou non.
 * @param {World} world
 * @param {{ clientId: string, date?: string }} ctx  `date` : clé du jour de l'élève au moment de l'analyse
 * @param {Action[]} actions  actions validées (`validateActions(...).ok` ou `localDictee(...).actions`)
 * @param {number} now
 * @returns {ApplyReport}
 */
export function applyActionsReport(world, ctx, actions, now) {
  /** @type {ApplyReport} */
  const rep = { world, applied: [], skipped: [], started: null, finished: false };
  const list = Array.isArray(actions) ? actions : [];
  const clientId = ctx && typeof ctx.clientId === "string" ? ctx.clientId : "";
  const client = world ? E.clientOf(world, clientId) : null;
  if (!client || !isNum(now) || now < 0) {
    list.forEach((a, index) => rep.skipped.push({ index, action: a, why: "Impossible de noter : profil introuvable." }));
    return rep;
  }
  const date = ctx && typeof ctx.date === "string" && isKey(ctx.date) ? ctx.date : undefined;
  /** @param {number} index @param {Action} action @param {string} why */
  const skip = (index, action, why) => { rep.skipped.push({ index, action, why }); };
  /** @param {number} index @param {Action} action @param {ApplyLink} link */
  const ok = (index, action, link) => { rep.applied.push({ index, action, link }); };

  const queue = list
    .map((action, index) => ({ action, index }))
    .filter(({ action, index }) => {
      if (action && typeof action === "object" && typeof action.type === "string" && Object.prototype.hasOwnProperty.call(ORDER, action.type)) return true;
      skip(index, action, "Pas compris.");
      return false;
    })
    .sort((x, y) => ORDER[x.action.type] - ORDER[y.action.type] || x.index - y.index);

  let w = world;

  for (const { action, index } of queue) {
    const a = /** @type {any} */ (action);
    switch (a.type) {
      case "forme": {
        const r = applyForme(w, client.id, a, now);
        if (r === w) skip(index, a, "Rien à noter pour ta forme.");
        else { w = r; ok(index, a, "forme"); }
        break;
      }
      case "poids": {
        const r = E.logWeight(w, { clientId: client.id, kg: a.kg, date }, now);
        if (r === w) skip(index, a, "Poids impossible à noter.");
        else { w = r; ok(index, a, "progres"); }
        break;
      }
      case "habitude": {
        const r = E.setHabit(w, { clientId: client.id, habit: a.id, done: a.done, date }, now);
        if (r === w) skip(index, a, Array.isArray(client.habits) && client.habits.includes(a.id) ? "Déjà noté aujourd'hui." : "Cette habitude n'est pas dans ton suivi.");
        else { w = r; ok(index, a, "jour"); }
        break;
      }
      case "repas": {
        /** @type {any} */
        const args = { clientId: client.id, label: a.label, by: "ia", date };
        if (isNum(a.kcal)) args.kcal = a.kcal;
        if (isNum(a.protein)) args.protein = a.protein;
        // Sans estimation de l'IA, le moteur estime lui-même (niveaux Complet et Expert seulement : aucun chiffre en Essentiel).
        if (!isNum(a.kcal) && client.level !== "essentiel" && typeof a.label === "string") args.text = a.label;
        const r = E.logMeal(w, args, now);
        if (r === w) skip(index, a, "Repas impossible à noter.");
        else { w = r; ok(index, a, "jour"); }
        break;
      }
      case "serie": {
        const s = applySerie(w, client.id, a, now);
        if (s.why) { skip(index, a, s.why); break; }
        if (s.started && !rep.started) rep.started = { name: s.name || "Séance du jour" };
        w = s.world;
        ok(index, a, "seance");
        break;
      }
      case "seance_faite": {
        const f = applyFinish(w, client.id, a, now);
        if (f.why) { skip(index, a, f.why); break; }
        w = f.world;
        rep.finished = true;
        ok(index, a, "seances");
        break;
      }
      case "note_coach": {
        if (!w.coach) { skip(index, a, "Pas de coach : message non envoyé."); break; }
        const r = E.sendMessage(w, { clientId: client.id, from: "eleve", kind: "texte", text: a.text, toCoach: true }, now);
        if (r === w) skip(index, a, "Message vide : rien envoyé.");
        else { w = r; ok(index, a, "fil"); }
        break;
      }
      default:
        skip(index, a, "Pas compris.");
    }
  }
  rep.world = w;
  rep.applied.sort((x, y) => x.index - y.index);
  rep.skipped.sort((x, y) => x.index - y.index);
  return rep;
}

/**
 * Applique les actions (tout dans un seul changement du monde) : à passer à `store.update`.
 * @param {World} world @param {{ clientId: string, date?: string }} ctx @param {Action[]} actions @param {number} now
 * @returns {World}
 */
export function applyActions(world, ctx, actions, now) {
  return applyActionsReport(world, ctx, actions, now).world;
}

/* ---------------- Forme ---------------- */

/**
 * Forme du jour : sommeil, énergie et heures fusionnés avec la saisie du jour ; une douleur passe par `reportPain`
 * (même chemin que « J'ai mal » : séance adaptée, coach prévenu au-delà de son seuil).
 * @param {World} w @param {string} clientId @param {any} a @param {number} now
 */
function applyForme(w, clientId, a, now) {
  const c = E.clientOf(w, clientId);
  if (!c) return w;
  const today = E.todayOf(c, now);
  const cur = /** @type {any} */ ((E.daysOf(w, clientId)[today] || {}).readiness || null);
  let n = w;
  const hasCore = a.sleep !== undefined || a.energy !== undefined || a.sleepH !== undefined;
  if (hasCore) {
    const pick = (/** @type {unknown} */ v, /** @type {unknown} */ old) => (intIn(v, 1, 3) ? v : intIn(old, 1, 3) ? old : 2);
    /** @type {any} */
    const args = { clientId, sleep: pick(a.sleep, cur && cur.sleep), energy: pick(a.energy, cur && cur.energy), pain: cur && cur.pain ? cur.pain : null };
    const h = isNum(a.sleepH) ? a.sleepH : cur && isNum(cur.sleepH) ? cur.sleepH : undefined;
    if (h !== undefined) args.sleepH = h;
    n = E.saveReadiness(n, args, now);
  }
  const p = a.pain;
  if (p && typeof p === "object" && isZone(p.zone) && isNum(p.score) && p.score >= 0 && p.score <= 10) {
    const score = Math.round(p.score);
    const after = /** @type {any} */ ((E.daysOf(n, clientId)[today] || {}).readiness || null);
    const curPain = after && after.pain ? after.pain : null;
    const same = curPain ? curPain.zone === p.zone && curPain.score === score : score === 0;
    if (!same) n = E.reportPain(n, { clientId, zone: p.zone, score }, now);
  }
  return n;
}

/* ---------------- Séries ---------------- */

/**
 * Exercices candidats de la séance en cours : ceux du plan du jour (remplacements compris), puis ceux de la séance du
 * programme qui ne sont ni retirés ni déjà proposés (séance légère : l'élève a quand même fait l'exercice).
 * @param {World} w @param {string} clientId @param {number} now
 */
function candidates(w, clientId, now) {
  const plan = E.todayFor(w, clientId, now);
  if (!plan || !plan.sessionId) return { plan, list: /** @type {{itemId:string, exerciseId?:string, name:string, from?:string}[]} */ ([]), removed: new Set() };
  const removed = new Set(plan.removed.map(r => r.itemId));
  const list = plan.items.map(pi => ({ itemId: pi.itemId, exerciseId: pi.exerciseId, name: pi.name, from: pi.sub ? pi.sub.from : undefined }));
  const seen = new Set(list.map(x => x.itemId));
  const prog = E.programFor(w, clientId);
  const session = prog && Array.isArray(prog.sessions) ? prog.sessions.find(s => s && s.id === plan.sessionId) : null;
  if (session) {
    for (const it of itemsOf(session)) {
      if (!it || typeof it.id !== "string" || seen.has(it.id) || removed.has(it.id)) continue;
      list.push({ itemId: it.id, exerciseId: it.exerciseId, name: it.name || "", from: undefined });
    }
  }
  return { plan, list, removed };
}

/**
 * Exercice de la séance visé par une action `serie`. `exerciseId` renseigné quand l'élève a fait l'exercice d'origine
 * alors qu'il était remplacé aujourd'hui (la série garde le bon exercice).
 * @param {ReturnType<typeof candidates>} c @param {any} a
 * @returns {{itemId:string, exerciseId?:string}|{removed:true}|null}
 */
function matchItem(c, a) {
  const { list, removed } = c;
  if (typeof a.itemId === "string") {
    const hit = list.find(x => x.itemId === a.itemId);
    if (hit) return { itemId: hit.itemId };
    if (removed.has(a.itemId)) return { removed: true };
  }
  const exId = getExercise(a.exerciseId) ? a.exerciseId : (exerciseByName(a.exercise) || { id: "" }).id;
  if (exId) {
    const same = list.find(x => x.exerciseId === exId);
    if (same) return { itemId: same.itemId };
    const orig = list.find(x => x.from === exId);
    if (orig) return { itemId: orig.itemId, exerciseId: exId };
  }
  const n = normText(a.exercise);
  if (n) {
    const byName = list.find(x => normText(x.name) === n);
    if (byName) return { itemId: byName.itemId };
  }
  return null;
}

/**
 * Note une action `serie` (séance du jour commencée si besoin).
 * @param {World} w @param {string} clientId @param {any} a @param {number} now
 * @returns {{ world: World, why?: string, started?: boolean, name?: string }}
 */
function applySerie(w, clientId, a, now) {
  const name = actionExerciseName(a);
  if (!isNum(a.reps) && !isNum(a.sec) && !isNum(a.m)) return { world: w, why: `${name} : il manque les répétitions ou la durée.` };
  let n = w;
  let started = false;
  if (!E.sessionInProgress(n, clientId, now)) {
    const can = E.canStartSession(n, clientId, now);
    if (!can.ok) return { world: w, why: startRefusal(can.why, name) };
    const s = E.startSession(n, { clientId }, now);
    if (s === n) return { world: w, why: `${name} : impossible de commencer ta séance du jour.` };
    started = true;
    n = s;
  }
  const c = candidates(n, clientId, now);
  const hit = matchItem(c, a);
  // TODO moteur : `logFreeSet(w, { clientId, date, exerciseId?, name, sets: [{ reps?, kg?, sec?, m? }] }, now)` (demandé
  // au coordinateur) pour noter une série hors programme ; en attendant, elle est rapportée, jamais inventée.
  if (!hit) return { world: w, why: `${name} : pas dans ta séance du jour.` };
  if ("removed" in hit) return { world: w, why: `${name} : retiré de ta séance aujourd'hui.` };
  /** @type {any} */
  const set = { itemId: hit.itemId };
  if (hit.exerciseId) set.exerciseId = hit.exerciseId;
  for (const k of ["reps", "kg", "sec", "m", "rir"]) if (isNum(a[k])) set[k] = a[k];
  if (a.feel === "facile" || a.feel === "correct" || a.feel === "dur") set.feel = a.feel;
  const count = intIn(a.sets, 1, 20) ? a.sets : 1;
  const sets = Array.from({ length: count }, () => ({ ...set }));
  const r = E.logSets(n, { clientId, sets }, now);
  if (r === n) return { world: w, why: `${name} : série impossible à noter.` };
  return { world: r, started, name: c.plan && c.plan.name ? c.plan.name : undefined };
}

/** Raison lisible d'un refus de commencer la séance. @param {string} why @param {string} name */
function startRefusal(why, name) {
  if (/déjà faite/i.test(why)) return `${name} : ta séance du jour est déjà finie.`;
  if (/programme/i.test(why)) return `${name} : pas encore de programme.`;
  if (/en cours/i.test(why)) return `${name} : une séance est déjà en cours.`;
  return `${name} : ${why.replace(/\.$/, "").toLowerCase()}.`;
}

/* ---------------- Fin de séance ---------------- */

/**
 * « Séance faite » : termine la séance en cours ; sans séance en cours, note la séance du jour comme faite.
 * @param {World} w @param {string} clientId @param {any} a @param {number} now
 * @returns {{ world: World, why?: string }}
 */
function applyFinish(w, clientId, a, now) {
  /** @type {any} */
  const args = { clientId };
  if (intIn(a.rpe, 1, 10)) args.rpe = a.rpe;
  if (typeof a.note === "string" && a.note.trim()) args.note = a.note;
  let n = w;
  if (!E.sessionInProgress(n, clientId, now)) {
    const can = E.canStartSession(n, clientId, now);
    if (!can.ok) return { world: w, why: /déjà faite/i.test(can.why) ? "Ta séance du jour est déjà notée." : /programme/i.test(can.why) ? "Pas encore de programme : rien à terminer." : can.why };
    const s = E.startSession(n, { clientId }, now);
    if (s === n) return { world: w, why: "Impossible de noter ta séance du jour." };
    n = s;
  }
  const r = E.finishSession(n, args, now);
  if (r === n) return { world: w, why: "Impossible de terminer ta séance." };
  return { world: r };
}
