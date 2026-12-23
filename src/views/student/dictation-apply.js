// @ts-check
/**
 * Dictée « dis-moi ce que tu as fait » : application des actions (déjà validées par `validateActions`) au monde.
 * Pur : aucune horloge (l'instant arrive en argument), aucun hasard, aucun DOM, aucun store. Le store peut rejouer la
 * fonction (annulation d'un changement plus ancien) : même entrée → même sortie.
 *
 * Correspondance (src/ai/README.md §4, src/engine/README.md §3) :
 * - `forme` → `saveReadiness` (fusion avec la saisie du jour), « aucune douleur » comprise ; une douleur → `reportPain` (adaptation de la
 *   séance, alerte au coach au-delà de son seuil), avec les mots de l'élève sur cette zone (`note`) ;
 * - `poids` → `logWeight` ; `mesure` → `logMeasures` (un tour) ; `habitude` → `setHabit` ; `repas` → `logMeal {label, kcal, protein, by:'ia'}` ;
 * - `serie` → séance du jour commencée si besoin (`startSession`), puis `logSets` (`sets` fois la même série) sur
 *   l'exercice de la séance qui correspond (itemId, sinon exercice, sinon nom). Sinon (exercice absent de la séance,
 *   retiré aujourd'hui, séance du jour déjà faite, jour sans séance possible) : série hors programme (`logFreeSet`),
 *   sans toucher à la séance ni à l'agenda. Une série complète est toujours notée ;
 * - `seance_faite` → `finishSession {rpe, note}` sur la séance en cours (commencée par les séries dictées, ou déjà
 *   ouverte avec des séries) ; sans séance en cours, la séance du jour est notée faite, sans ses chiffres
 *   (`logPastSession`) ; séance ouverte et vide : rien n'est noté (`NO_SETS`) ;
 * - `note_coach` → `sendMessage {from:'eleve', toCoach:true}`.
 * Un autre jour (`action.date`, ou un texte dicté la veille : `ctx.date` ; VE-12) : jamais noté aujourd'hui. Pesée, repas,
 * forme, douleur et habitude vont à leur jour (engine/hier.js) ; les séries et « séance faite » d'un même jour y notent la
 * séance d'un coup, terminée (`applyPastSession`).
 * Ordre d'application : forme, corps et journée, séries, fin de séance, message. La séance n'est commencée que si la
 * série peut y être notée (rien d'inutile dans le monde).
 */
import * as E from "../../engine/index.js";
import { getExercise, exerciseByName, normText } from "../../domain/exercises.js";
import { itemsOf } from "../../domain/program.js";
import { isZone } from "../../domain/zones.js";
import { addDays, fmtLong, isKey } from "../../lib/dates.js";
import { cap } from "../../lib/format.js";
import { painNote } from "./dictation-text.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Action} Action */
/** @typedef {'seance'|'seances'|'forme'|'jour'|'progres'|'fil'} ApplyLink */
/** `free` : série notée hors programme (pas dans la séance du jour) ; `session` : la séance d'un jour passé où elle va.
/** @typedef {{ index:number, action:Action, link:ApplyLink, free?:boolean, session?:string }} Applied */
/** @typedef {{ index:number, action:Action, why:string }} Skipped */
/** Une séance notée faite d'un coup : son jour, son nom, sans ses chiffres (`blank`). @typedef {{ date:string, name:string, blank:boolean }} PastDone */
/**
 * @typedef {{ world:World, applied:Applied[], skipped:Skipped[], started:{name:string}|null, finished:boolean, past:PastDone[] }} ApplyReport
 */

/** Ordre d'application par type (stable à l'intérieur d'un type). */
const ORDER = { forme: 0, poids: 1, mesure: 1, habitude: 1, repas: 1, serie: 2, seance_faite: 3, note_coach: 4 };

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
 * @param {{ clientId: string, date?: string, text?: string }} ctx  `date` : clé du jour de l'élève au moment de
 *   l'analyse ; `text` : le texte dicté (les mots de l'élève sur une douleur sont gardés avec elle)
 * @param {Action[]} actions  actions validées (`validateActions(...).ok` ou `localDictee(...).actions`)
 * @param {number} now
 * @returns {ApplyReport}
 */
export function applyActionsReport(world, ctx, actions, now) {
  /** @type {ApplyReport} */
  const rep = { world, applied: [], skipped: [], started: null, finished: false, past: [] };
  const list = Array.isArray(actions) ? actions : [];
  const clientId = ctx && typeof ctx.clientId === "string" ? ctx.clientId : "";
  const client = world ? E.clientOf(world, clientId) : null;
  if (!client || !isNum(now) || now < 0) {
    list.forEach((a, index) => rep.skipped.push({ index, action: a, why: "Impossible de noter : profil introuvable." }));
    return rep;
  }
  const date = ctx && typeof ctx.date === "string" && isKey(ctx.date) ? ctx.date : undefined;
  const said = ctx && typeof ctx.text === "string" ? ctx.text : "";
  /** @param {number} index @param {Action} action @param {string} why */
  const skip = (index, action, why) => { rep.skipped.push({ index, action, why }); };
  /** @param {number} index @param {Action} action @param {ApplyLink} link @param {boolean} [free] */
  const ok = (index, action, link, free) => { rep.applied.push(free ? { index, action, link, free: true } : { index, action, link }); };

  const queue = list
    .map((action, index) => ({ action, index }))
    .filter(({ action, index }) => {
      if (action && typeof action === "object" && typeof action.type === "string" && Object.prototype.hasOwnProperty.call(ORDER, action.type)) return true;
      skip(index, action, "Pas compris.");
      return false;
    })
    .sort((x, y) => ORDER[x.action.type] - ORDER[y.action.type] || x.index - y.index);

  let w = world;
  // Le jour de chaque ligne : le sien, sinon celui où le texte a été dicté. Aujourd'hui : null.
  const today = E.todayOf(client, now);
  const dayOf = (/** @type {any} */ a) => { const k = a && typeof a.date === "string" && isKey(a.date) ? a.date : date; return k && k !== today ? k : null; };
  /** Jours passés dont la séance est déjà traitée (toutes ses lignes ensemble). @type {Set<string>} */
  const seen = new Set();

  for (const { action, index } of queue) {
    const a = /** @type {any} */ (action);
    const day = dayOf(a);
    if (day) {
      if (day > today || day < addDays(today, -E.BACK_DAYS)) { skip(index, a, day > today ? "Ce jour n'est pas encore passé." : "Trop loin : l'app garde les sept derniers jours."); continue; }
      if (a.type === "serie" || a.type === "seance_faite") {
        if (seen.has(day)) continue;
        seen.add(day);
        const all = queue.filter(q => dayOf(q.action) === day && (q.action.type === "serie" || q.action.type === "seance_faite"));
        const r = applyPastSession(w, client.id, day, all, now);
        w = r.world;
        rep.applied.push(...r.applied);
        rep.skipped.push(...r.skipped);
        if (r.done) { rep.past.push(r.done); rep.finished = true; }
        continue;
      }
      const r = applyPastOther(w, client.id, day, a, now, said);
      if (r.why) skip(index, a, r.why);
      else { w = r.world; ok(index, a, r.link || "jour"); }
      continue;
    }
    switch (a.type) {
      case "forme": {
        const r = applyForme(w, client.id, a, now, said);
        if (r === w) skip(index, a, a.noPain && E.painListOf((E.daysOf(w, client.id)[today] || {}).readiness).length ? "Une douleur est notée aujourd'hui : redis-la avec son endroit, par exemple « plus mal au genou »." : "Déjà noté aujourd'hui.");
        else { w = r; ok(index, a, "forme"); }
        break;
      }
      case "poids": {
        const r = E.logWeight(w, { clientId: client.id, kg: a.kg, date }, now);
        if (r === w) skip(index, a, "Poids impossible à noter.");
        else { w = r; ok(index, a, "progres"); }
        break;
      }
      case "mesure": {
        const r = E.logMeasures(w, { clientId: client.id, values: { [a.zone]: a.cm } }, now);
        if (r === w) skip(index, a, "Déjà noté aujourd'hui.");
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
        const args = { clientId: client.id, label: a.label, by: "ia", date, ...redone(a) };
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
        const s = applySerie(w, client.id, a, now, date);
        if (s.why) { skip(index, a, s.why); break; }
        if (s.started && !rep.started) rep.started = { name: s.name || "Séance du jour" };
        w = s.world;
        if (s.free) ok(index, a, "seances", true);
        else ok(index, a, "seance");
        break;
      }
      case "seance_faite": {
        const f = applyFinish(w, client.id, a, now);
        if (f.why) { skip(index, a, f.why); break; }
        w = f.world;
        rep.finished = true;
        if (f.blank) { rep.past.push({ date: today, name: f.blank, blank: true }); rep.applied.push({ index, action: a, link: "seances", session: f.blank }); break; }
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
 * Forme du jour : sommeil, énergie et heures fusionnés avec la saisie du jour ; « aucune douleur » n'efface jamais une douleur déjà notée
 * (elle se retire en la nommant, VE-04 : l'aperçu le fait zone par zone, `spellNone`) ; une douleur passe par `reportPain`
 * (même chemin que « J'ai mal » : séance adaptée, coach prévenu au-delà de son seuil), avec la note de l'action ou,
 * à défaut, les mots du texte dicté qui parlent de cette zone.
 * @param {World} w @param {string} clientId @param {any} a @param {number} now @param {string} said
 */
function applyForme(w, clientId, a, now, said) {
  const c = E.clientOf(w, clientId);
  if (!c) return w;
  const today = E.todayOf(c, now);
  const cur = /** @type {any} */ ((E.daysOf(w, clientId)[today] || {}).readiness || null);
  let n = w;
  const hasCore = a.sleep !== undefined || a.energy !== undefined || a.sleepH !== undefined;
  const none = a.noPain === true && !E.painListOf(cur).length && !(cur && cur.pain === null);
  if (hasCore || none) {
    // Seulement ce qui est dit : « j'ai mal dormi » ne dit rien de l'énergie (l'app la demande encore), ni d'une douleur (plus bas).
    const pick = (/** @type {unknown} */ v, /** @type {unknown} */ old) => (intIn(v, 1, 3) ? v : intIn(old, 1, 3) ? old : undefined);
    const sleep = pick(a.sleep, cur && cur.sleep), energy = pick(a.energy, cur && cur.energy);
    /** @type {any} */
    const args = { clientId, ...(sleep !== undefined ? { sleep } : {}), ...(energy !== undefined ? { energy } : {}) };
    const h = isNum(a.sleepH) ? a.sleepH : cur && isNum(cur.sleepH) ? cur.sleepH : undefined;
    if (h !== undefined) args.sleepH = h;
    if (none) args.pain = null;
    n = E.saveReadiness(n, args, now);
  }
  const p = a.pain;
  if (p && typeof p === "object" && isZone(p.zone) && isNum(p.score) && p.score >= 0 && p.score <= 10) {
    const score = Math.round(p.score);
    const after = /** @type {any} */ ((E.daysOf(n, clientId)[today] || {}).readiness || null);
    const same = E.painSaid(after, p.zone) === score; // ce qu'aujourd'hui dit déjà de CETTE zone (VE-04)
    if (!same) {
      const note = typeof p.note === "string" && p.note.trim() ? p.note : painNote(said, p.zone);
      n = E.reportPain(n, note ? { clientId, zone: p.zone, score, note } : { clientId, zone: p.zone, score }, now);
    }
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
  return candidatesOf(E.todayFor(w, clientId, now), E.programFor(w, clientId));
}
/** Les mêmes, pour un plan donné (la séance d'un jour passé : `E.pastPlan`). @param {ReturnType<typeof E.todayFor>} plan @param {import("../../lib/types.js").Program|null} prog */
function candidatesOf(plan, prog) {
  if (!plan || !plan.sessionId) return { plan, list: /** @type {{itemId:string, exerciseId?:string, name:string, from?:string}[]} */ ([]), removed: new Set() };
  const removed = new Set(plan.removed.map(r => r.itemId));
  const list = plan.items.map(pi => ({ itemId: pi.itemId, exerciseId: pi.exerciseId, name: pi.name, from: pi.sub ? pi.sub.from : undefined }));
  const seen = new Set(list.map(x => x.itemId));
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
 * Note une action `serie` : dans la séance du jour (commencée si besoin) quand l'exercice y est, sinon hors programme.
 * La séance n'est commencée que si la série y entre (rien d'inutile dans le monde), et jamais une deuxième fois dans la
 * journée : une série dictée après la séance du jour est une série en plus.
 * @param {World} w @param {string} clientId @param {any} a @param {number} now @param {string|undefined} date
 * @returns {{ world: World, why?: string, started?: boolean, name?: string, free?: boolean }}
 */
function applySerie(w, clientId, a, now, date) {
  const name = actionExerciseName(a);
  if (!isNum(a.reps) && !isNum(a.sec) && !isNum(a.m)) return { world: w, why: `${name} : il manque les répétitions ou la durée.` };
  let n = w;
  let started = false;
  if (!E.sessionInProgress(n, clientId, now)) {
    // Jamais une deuxième séance par la dictée (K10 : `second`) : après la séance du jour, une série est hors programme.
    const plan = E.todayFor(n, clientId, now);
    const can = /** @type {{ ok: boolean, second?: boolean }} */ (plan && plan.kind !== "faite" ? E.canStartSession(n, clientId, now) : { ok: false });
    const s = can.ok && !can.second ? E.startSession(n, { clientId }, now) : n;
    if (s !== n) { started = true; n = s; }
  }
  if (E.sessionInProgress(n, clientId, now)) {
    const c = candidates(n, clientId, now);
    const hit = matchItem(c, a);
    if (hit && !("removed" in hit)) {
      const r = E.logSets(n, { clientId, sets: setsFor(hit, a) }, now);
      if (r !== n) return { world: r, started, name: c.plan && c.plan.name ? c.plan.name : undefined };
    }
  }
  // Hors programme : depuis le monde d'avant (une séance commencée pour rien est oubliée).
  const r = logFree(w, clientId, a, now, date, name);
  return r === w ? { world: w, why: `${name} : série impossible à noter.` } : { world: r, free: true };
}

/** Les séries d'une action, sur l'exercice de la séance. @param {{ itemId: string, exerciseId?: string }} hit @param {any} a */
function setsFor(hit, a) {
  /** @type {any} */
  const set = { itemId: hit.itemId };
  if (hit.exerciseId) set.exerciseId = hit.exerciseId;
  for (const k of ["reps", "kg", "sec", "m", "rir"]) if (isNum(a[k])) set[k] = a[k];
  if (a.feel === "facile" || a.feel === "correct" || a.feel === "dur") set.feel = a.feel;
  return Array.from({ length: intIn(a.sets, 1, 20) ? a.sets : 1 }, () => ({ ...set }));
}

/** Un repas refait (« ce midi, comme hier ») : ses mots et son origine d'alors, au moment dit. @param {any} a */
const redone = a => (a.same ? { by: a.by === "ia" ? "ia" : "eleve", ...(a.text ? { text: a.text } : {}), ...(a.moment ? { moment: a.moment } : {}) } : {});

/* ---------------- Un jour passé (VE-12) ---------------- */

/**
 * Pesée, repas, forme, douleur, habitude ou message dits d'un jour passé : à ce jour-là.
 * @param {World} w @param {string} clientId @param {string} date @param {any} a @param {number} now @param {string} said
 * @returns {{ world: World, why?: string, link?: ApplyLink }}
 */
function applyPastOther(w, clientId, date, a, now, said) {
  /** @param {World} r @param {string} why @param {ApplyLink} link */
  const out = (r, why, link) => (r === w ? { world: w, why } : { world: r, link });
  if (a.type === "poids") return out(E.setPastWeight(w, { clientId, date, kg: a.kg }, now), "Déjà noté, ou poids impossible à noter.", "progres");
  if (a.type === "mesure") return out(E.logMeasures(w, { clientId, date, values: { [a.zone]: a.cm } }, now), "Déjà noté ce jour-là.", "progres");
  if (a.type === "habitude") {
    const c = E.clientOf(w, clientId);
    return out(E.setPastHabit(w, { clientId, date, habit: a.id, done: a.done }, now), c && Array.isArray(c.habits) && c.habits.includes(a.id) ? "Déjà noté ce jour-là." : "Cette habitude n'est pas dans ton suivi.", "jour");
  }
  if (a.type === "repas") {
    const c = E.clientOf(w, clientId);
    /** @type {any} */
    const args = { clientId, date, label: a.label, by: "ia", ...redone(a), ...(a.moment ? { moment: a.moment } : {}) };
    if (isNum(a.kcal)) args.kcal = a.kcal;
    if (isNum(a.protein)) args.protein = a.protein;
    if (!isNum(a.kcal) && c && c.level !== "essentiel" && typeof a.label === "string") args.text = a.label;
    return out(E.logPastMeal(w, args, now), "Repas impossible à noter.", "jour");
  }
  if (a.type === "forme") {
    /** @type {any} */
    const core = {};
    for (const k of ["sleep", "energy", "sleepH"]) if (a[k] !== undefined) core[k] = a[k];
    let n = Object.keys(core).length ? E.setPastForm(w, { clientId, date, ...core }, now) : w;
    const p = a.pain, gone = !!p && isZone(p.zone) && p.score === 0;
    // Une douleur passée ne baisse pas après coup : c'est aujourd'hui qu'on dit comment ça va.
    const now0 = gone || (a.noPain && E.painListOf((E.daysOf(w, clientId)[date] || {}).readiness).length > 0);
    if (a.noPain && !now0) n = E.reportPastPain(n, { clientId, date, score: 0 }, now);
    if (p && !gone && isZone(p.zone) && isNum(p.score)) {
      const note = typeof p.note === "string" && p.note.trim() ? p.note : painNote(said, p.zone);
      n = E.reportPastPain(n, { clientId, date, zone: p.zone, score: Math.round(p.score), ...(note ? { note } : {}) }, now);
    }
    return out(n, now0 ? `Dis plutôt comment ça va aujourd'hui${gone ? ` (« plus mal ${E.zoneAu(p.zone)} »)` : " : une douleur est notée ce jour-là"}.` : "Déjà noté pour ce jour-là.", "jour");
  }
  if (a.type === "note_coach") {
    if (!w.coach) return { world: w, why: "Pas de coach : message non envoyé." };
    // Lu plus tard, « hier » ne veut plus rien dire : le message porte le jour.
    return out(E.sendMessage(w, { clientId, from: "eleve", kind: "texte", text: `${cap(fmtLong(date))} : ${a.text}`, toCoach: true }, now), "Message vide : rien envoyé.", "fil");
  }
  return { world: w, why: "Pas compris." };
}

/**
 * Séries et « séance faite » d'un même jour passé : la séance de ce jour-là, notée d'un coup et terminée
 * (`E.logPastSession`). Laquelle ? Celle dont le plus d'exercices ont été dits, sinon celle que l'app proposait ce
 * jour-là. Une série qui n'y est pas, ou un jour qui a déjà sa séance : hors programme, à ce jour-là. « Séance faite » sans
 * aucune série : faite, sans les chiffres.
 * @param {World} w @param {string} clientId @param {string} date @param {{ action: Action, index: number }[]} rows @param {number} now
 * @returns {{ world: World, applied: Applied[], skipped: Skipped[], done: PastDone|null }}
 */
function applyPastSession(w, clientId, date, rows, now) {
  /** @type {Applied[]} */
  const applied = [];
  /** @type {Skipped[]} */
  const skipped = [];
  const end = rows.find(r => r.action.type === "seance_faite") || null;
  const series = rows.filter(r => r.action.type === "serie").filter(r => {
    const a = /** @type {any} */ (r.action);
    if (isNum(a.reps) || isNum(a.sec) || isNum(a.m)) return true;
    skipped.push({ index: r.index, action: r.action, why: `${actionExerciseName(a)} : il manque les répétitions ou la durée.` });
    return false;
  });
  const can = E.pastSessions(w, clientId, date, now);
  /** @type {{ id: string, name: string, hits: Map<number, any> }|null} */
  let best = null;
  for (const s of can.ok ? [...can.list].sort((x, y) => Number(y.id === can.pick) - Number(x.id === can.pick)) : []) {
    const p = E.pastPlan(w, { clientId, date, sessionId: s.id }, now);
    if (!p) continue;
    const c = candidatesOf(p.plan, E.programOfLog(w, clientId, p.log));
    /** @type {Map<number, any>} */
    const hits = new Map();
    for (const r of series) { const h = matchItem(c, r.action); if (h && !("removed" in h)) hits.set(r.index, h); }
    if (!best || hits.size > best.hits.size) best = { id: s.id, name: s.name, hits };
  }
  let n = w;
  /** @type {PastDone|null} */
  let done = null;
  const inside = best ? series.filter(r => /** @type {any} */ (best).hits.has(r.index)) : [];
  if (best && (inside.length || end)) {
    const b = best, e = /** @type {any} */ (end && end.action);
    const sets = inside.flatMap(r => setsFor(b.hits.get(r.index), r.action));
    const args = { clientId, date, sessionId: b.id, ...(sets.length ? { sets } : {}), ...(e && intIn(e.rpe, 1, 10) ? { rpe: e.rpe } : {}), ...(e && typeof e.note === "string" && e.note.trim() ? { note: e.note } : {}) };
    const r = E.logPastSession(n, args, now);
    if (r !== n) {
      n = r;
      done = { date, name: b.name, blank: !sets.length };
      for (const x of inside) applied.push({ index: x.index, action: x.action, link: "seances", session: b.name });
      if (end) applied.push({ index: end.index, action: end.action, link: "seances", session: b.name });
    }
  }
  if (end && !done) skipped.push({ index: end.index, action: end.action, why: can.ok ? "Séance impossible à noter ce jour-là." : can.why || "Séance impossible à noter ce jour-là." });
  for (const r of series) {
    if (done && inside.includes(r)) continue;
    const name = actionExerciseName(r.action), x = logFree(n, clientId, r.action, now, date, name);
    if (x === n) skipped.push({ index: r.index, action: r.action, why: `${name} : série impossible à noter.` });
    else { n = x; applied.push({ index: r.index, action: r.action, link: "seances", free: true }); }
  }
  return { world: n, applied, skipped, done };
}

/**
 * Série hors programme (`logFreeSet`) : le nom de l'exercice (60 caractères au plus), l'exercice de la bibliothèque
 * s'il est reconnu (courbe de progrès), `sets` fois la même série ; au-delà de 10 séries, plusieurs entrées.
 * @param {World} w @param {string} clientId @param {any} a @param {number} now @param {string|undefined} date @param {string} name
 * @returns {World}
 */
function logFree(w, clientId, a, now, date, name) {
  const exId = getExercise(a.exerciseId) ? a.exerciseId : (exerciseByName(a.exercise) || { id: "" }).id;
  /** @type {{reps?:number, kg?:number, sec?:number, m?:number}} */
  const one = {};
  for (const k of /** @type {const} */ (["reps", "kg", "sec", "m"])) if (isNum(a[k])) one[k] = a[k];
  let left = intIn(a.sets, 1, 20) ? a.sets : 1;
  const label = name.length > 60 ? `${name.slice(0, 59).trimEnd()}…` : name;
  let n = w;
  while (left > 0) {
    const k = Math.min(10, left);
    /** @type {any} */
    const args = { clientId, name: label, sets: Array.from({ length: k }, () => ({ ...one })) };
    if (date) args.date = date;
    if (exId) args.exerciseId = exId;
    const r = E.logFreeSet(n, args, now);
    if (r === n) return w;
    n = r;
    left -= k;
  }
  return n;
}

/* ---------------- Fin de séance ---------------- */

/** « Séance faite » sans aucune série : rien n'est noté, voici ce qui manque. */
export const NO_SETS = "Il manque tes exercices. Dis par exemple « squat, 3 séries de 8 ».";

/**
 * « Séance faite » : termine la séance en cours ; sans séance en cours, note la séance du jour comme faite, sans ses
 * chiffres (`blank` : son nom).
 * @param {World} w @param {string} clientId @param {any} a @param {number} now
 * @returns {{ world: World, why?: string, blank?: string }}
 */
function applyFinish(w, clientId, a, now) {
  /** @type {any} */
  const args = { clientId };
  if (intIn(a.rpe, 1, 10)) args.rpe = a.rpe;
  if (typeof a.note === "string" && a.note.trim()) args.note = a.note;
  const live = E.sessionInProgress(w, clientId, now);
  if (!live) {
    const can = /** @type {{ ok: boolean, why: string, second?: boolean }} */ (E.canStartSession(w, clientId, now));
    // « Séance faite » dictée après la séance du jour : c'est la même, pas une deuxième (K10).
    if (can.ok && can.second) return { world: w, why: "Ta séance du jour est déjà notée." };
    if (!can.ok) return { world: w, why: /déjà faite/i.test(can.why) ? "Ta séance du jour est déjà notée." : /programme/i.test(can.why) ? "Pas encore de programme : rien à terminer." : can.why };
    // « J'ai fait ma séance », sans l'app et sans détail : c'est vrai, et ça compte. Les chiffres peuvent venir après.
    const c = /** @type {import("../../lib/types.js").Client} */ (E.clientOf(w, clientId)), today = E.todayOf(c, now);
    const r = E.logPastSession(w, { ...args, date: today }, now);
    const log = r === w ? null : ((E.daysOf(r, clientId)[today] || {}).sessions || []).slice(-1)[0];
    return log ? { world: r, blank: log.name } : { world: w, why: NO_SETS };
  }
  // Sans aucune série (ni dictée, ni déjà notée), le moteur arrête la séance au lieu de la compter (« Séance
  // arrêtée ») : le contraire de ce que l'élève dit. On ne note rien et on dit ce qui manque.
  if (!live || !(live.log.sets || []).length) return { world: w, why: NO_SETS }; // toute série notée, échauffement compris
  const r = E.finishSession(w, args, now);
  if (r === w) return { world: w, why: "Impossible de terminer ta séance." };
  return { world: r };
}
