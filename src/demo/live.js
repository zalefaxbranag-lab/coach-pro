// @ts-check
/**
 * Scénario en direct de la démo : Julie fait sa séance pendant que le coach regarde. Dix étapes rejouables, et
 * chacune ne fait qu'appeler les commandes du moteur : forme du jour, début de séance, une série, douleur au genou à
 * 2 min de scénario (30 s à ×4 ; l'exercice est remplacé par l'alternative prévue par le coach, la carte Sécurité passe en
 * tête de file), séries sur l'exercice de remplacement, fin de séance (effort et note), message au coach. Le tout dure
 * 10 min de scénario, soit 2 min 30 à ×4.
 *
 * Pur et déterministe : l'horloge vient toujours de l'appelant (`now`). État dans `world.live` :
 * `{ running, step, startedAt, speed, elapsed?, pausedAt?, cursor? }` — `step` = nombre d'étapes jouées ; `elapsed` =
 * temps du scénario (ms à ×1) déjà écoulé à l'instant `startedAt`. Le scénario avance de (now − startedAt) × speed,
 * sauf en pause. `cursor` = la série que Julie fait en ce moment, pour que la vue de séance suive le direct :
 * `{ logId, itemId, exerciseId, setIndex }` (`setIndex` = séries déjà notées sur cet exercice ; `exerciseId` = l'exercice
 * réellement fait, remplacement compris), ou null hors séance (avant le début, après la fin).
 */
import * as C from "../engine/commands.js";
import { todayFor } from "../engine/session.js";
import { getExercise } from "../domain/exercises.js";
import { daysOf, todayOf, clientOf, isNum, openLog, logsOf, setsOf, num, secTxt } from "../engine/util.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").SetLog} SetLog */
/**
 * @typedef {{ id:string, label:string, result:string, delayMs:number, apply:(w: World, now: number) => World }} LiveStep
 * `label` : ce qui va se passer ; `result` : ce qui s'est passé ; `delayMs` : attente avant l'étape, à ×1.
 */
/** @typedef {{logId:string, itemId:string, exerciseId:string, setIndex:number}} LiveCursor */
/** @typedef {{ running:boolean, step:number, startedAt:number, speed:number, elapsed?:number, pausedAt?:number,
 *   cursor?:LiveCursor|null }} LiveRun */

const KNEE = "genou";

/** Identifiant de l'élève du scénario (« julie », sinon la première élève prénommée Julie). @param {World} w */
function julieId(w) {
  const list = w && Array.isArray(w.clients) ? w.clients : [];
  const c = list.find(x => x && x.id === "julie") || list.find(x => x && /^julie$/i.test(String(x.firstName || "").trim()));
  return c ? c.id : null;
}

/** Séance en cours de l'élève aujourd'hui. @param {World} w @param {string} id @param {number} now */
function openOf(w, id, now) {
  const c = clientOf(w, id);
  return c ? openLog(daysOf(w, id)[todayOf(c, now)]) : null;
}

/**
 * Exercice de la série suivante : on finit l'exercice commencé ; sinon, tant que le genou va bien, l'exercice qui le
 * sollicite (c'est lui que la douleur fera remplacer) ; sinon le premier exercice restant. L'échauffement est passé.
 * @param {World} w @param {number} now
 */
function upNext(w, now) {
  const id = julieId(w);
  const log = id ? openOf(w, id, now) : null;
  const plan = log && id ? todayFor(w, id, now) : null;
  if (!id || !log || !plan) return null;
  const left = plan.items.filter(it => it.sets.length > it.done);
  const main = left.filter(it => it.blockType !== "mobilite");
  const pool = main.length ? main : left;
  const it = pool.find(x => x.done > 0) || pool.find(x => x.zones.includes(KNEE)) || pool[0];
  return it ? { id, log, it } : null;
}

/** La série que Julie fait en ce moment (null hors séance). @param {World} w @param {number} now @returns {LiveCursor|null} */
function cursorOf(w, now) {
  const n = upNext(w, now);
  return n ? { logId: n.log.id, itemId: n.it.itemId, exerciseId: n.it.exerciseId || "", setIndex: n.it.done } : null;
}

/** Série suivante, aux valeurs prévues (voir `upNext`). @param {World} w @param {number} now */
function nextSet(w, now) {
  const n = upNext(w, now);
  if (!n) return w;
  const { id, log, it } = n;
  const ps = it.sets[Math.min(it.done, it.sets.length - 1)] || { set: it.done + 1 };
  /** @type {Record<string, unknown>} */
  const a = { clientId: id, logId: log.id, itemId: it.itemId, feel: it.done === 0 ? "facile" : "correct" };
  if (it.unit === "sec") a.sec = isNum(ps.sec) && ps.sec > 0 ? ps.sec : 30;
  else if (it.unit === "m") a.m = isNum(ps.m) && ps.m > 0 ? ps.m : 200;
  else a.reps = isNum(ps.reps) && ps.reps > 0 ? ps.reps : 10;
  if (isNum(ps.kg) && ps.kg > 0) a.kg = ps.kg;
  return C.logSet(w, a, now);
}

/** @param {(w: World, id: string, now: number) => World} f @returns {(w: World, now: number) => World} */
const forJulie = f => (w, now) => { const id = julieId(w); return id ? f(w, id, now) : w; };

/** Les dix étapes. @type {readonly LiveStep[]} */
export const LIVE_STEPS = Object.freeze([
  {
    id: "forme", label: "Julie remplit sa forme du jour", result: "Forme du jour notée : bonne nuit, énergie moyenne.", delayMs: 5000,
    apply: forJulie((w, id, now) => C.saveReadiness(w, { clientId: id, sleep: 3, energy: 2, sleepH: 7.5, pain: null }, now)),
  },
  {
    id: "debut", label: "Julie commence sa séance", result: "En séance.", delayMs: 10000,
    apply: forJulie((w, id, now) => C.startSession(w, { clientId: id }, now)),
  },
  { id: "serie_1", label: "Première série", result: "Première série notée.", delayMs: 40000, apply: nextSet },
  {
    id: "douleur", label: "Douleur au genou", result: "Douleur au genou (6/10) : exercice remplacé, carte Sécurité en tête de ta file.", delayMs: 65000,
    apply: forJulie((w, id, now) => C.reportPain(w, { clientId: id, zone: KNEE, score: 6, note: "Ça tire dans le genou à la descente, sur la deuxième série." }, now)),
  },
  { id: "serie_2", label: "Reprise sur l'exercice de remplacement", result: "Série notée sur l'exercice de remplacement.", delayMs: 70000, apply: nextSet },
  { id: "serie_3", label: "Série suivante", result: "Série notée.", delayMs: 80000, apply: nextSet },
  { id: "serie_4", label: "Encore une série", result: "Série notée.", delayMs: 80000, apply: nextSet },
  { id: "serie_5", label: "Dernière série du direct", result: "Dernière série notée.", delayMs: 80000, apply: nextSet },
  {
    id: "fin", label: "Fin de séance : effort et note", result: "Séance terminée : effort 7/10 et une note pour toi.", delayMs: 110000,
    apply: forJulie((w, id, now) => C.finishSession(w, { clientId: id, rpe: 7, note: "Genou sensible à la descente. L'exercice de remplacement est bien passé." }, now)),
  },
  {
    id: "message", label: "Julie t'écrit", result: "Message reçu.", delayMs: 60000,
    apply: forJulie((w, id, now) => C.sendMessage(w, { clientId: id, from: "eleve", kind: "texte", text: "Merci pour l'alternative ! Si le genou tire encore à la prochaine séance, je fais comment ?" }, now)),
  },
]);

const TOTAL = LIVE_STEPS.length;
/** Temps du scénario (ms à ×1) où chaque étape tombe. */
const DUE = LIVE_STEPS.reduce((acc, s, i) => { acc.push((i ? acc[i - 1] : 0) + s.delayMs); return acc; }, /** @type {number[]} */ ([]));

/** @param {World} w @returns {LiveRun|null} */
function runOf(w) {
  const r = w && /** @type {any} */ (w).live;
  return r && typeof r === "object" && isNum(r.step) && isNum(r.startedAt) ? /** @type {LiveRun} */ (r) : null;
}
/** @param {unknown} s */
const speedOf = s => (s === 4 ? 4 : 1);
/** Temps du scénario à l'instant now. @param {LiveRun} r @param {number} now */
const clock = (r, now) => (isNum(r.elapsed) ? r.elapsed : 0) + (isNum(r.pausedAt) || !r.running ? 0 : Math.max(0, now - r.startedAt) * speedOf(r.speed));
/** @param {World} w @param {LiveRun|null} live @returns {World} */
function withLive(w, live) {
  /** @type {any} */
  const n = { ...w };
  if (live) n.live = live; else delete n.live;
  return n;
}
/** Applique une étape sans jamais casser le monde. @param {number} i @param {World} w @param {number} t */
function play(i, w, t) {
  try { const n = LIVE_STEPS[i].apply(w, t); return n && typeof n === "object" ? n : w; } catch { return w; }
}

/**
 * Lance le direct depuis le début (vitesse 1 ou 4). Sans Julie, ou déjà en cours : monde inchangé.
 * @param {World} world @param {number} now @param {number} [speed]
 */
export function startLive(world, now, speed = 1) {
  const r = runOf(world);
  if (!world || !isNum(now) || !julieId(world) || (r && r.running && r.step < TOTAL)) return world;
  return withLive(world, { running: true, step: 0, startedAt: now, speed: speedOf(speed), elapsed: 0, cursor: null });
}

/**
 * Joue les étapes échues, chacune à l'instant où elle tombait (rattrape si l'onglet dormait). Rien d'échu : même monde.
 * @param {World} world @param {number} now
 */
export function tickLive(world, now) {
  const r = runOf(world);
  if (!r || !r.running || isNum(r.pausedAt) || !isNum(now)) return world;
  const sc = clock(r, now), sp = speedOf(r.speed), el = isNum(r.elapsed) ? r.elapsed : 0;
  let w = world, step = Math.max(0, r.step | 0);
  while (step < TOTAL && DUE[step] <= sc) {
    const t = Math.min(now, Math.max(r.startedAt, Math.round(r.startedAt + (DUE[step] - el) / sp)));
    w = play(step, w, t);
    step++;
  }
  if (step === r.step) return world;
  const last = Math.min(now, Math.max(r.startedAt, Math.round(r.startedAt + (DUE[step - 1] - el) / sp)));
  return withLive(w, { ...r, step, running: step < TOTAL, cursor: cursorOf(w, last) });
}

/**
 * Millisecondes avant la prochaine étape (null : pas lancé, en pause ou fini).
 * @param {World} world @param {number} now @returns {number|null}
 */
export function nextLiveDelay(world, now) {
  const r = runOf(world);
  if (!r || !r.running || isNum(r.pausedAt) || r.step >= TOTAL || !isNum(now)) return null;
  return Math.max(0, Math.ceil((DUE[r.step] - clock(r, now)) / speedOf(r.speed)));
}

/** Étape suivante tout de suite (bouton « Étape suivante »), même en pause. @param {World} world @param {number} now */
export function stepLive(world, now) {
  const r = runOf(world);
  if (!r || !r.running || r.step >= TOTAL || !isNum(now)) return world;
  const w = play(r.step, world, now);
  const step = r.step + 1;
  /** @type {LiveRun} */
  const next = { ...r, step, running: step < TOTAL, elapsed: Math.max(clock(r, now), DUE[r.step]), startedAt: now, cursor: cursorOf(w, now) };
  if (isNum(r.pausedAt)) next.pausedAt = now;
  return withLive(w, next);
}

/** @param {World} world @param {number} now */
export function pauseLive(world, now) {
  const r = runOf(world);
  if (!r || !r.running || isNum(r.pausedAt) || !isNum(now)) return world;
  return withLive(world, { ...r, elapsed: clock(r, now), startedAt: now, pausedAt: now });
}

/** @param {World} world @param {number} now */
export function resumeLive(world, now) {
  const r = runOf(world);
  if (!r || !r.running || !isNum(r.pausedAt) || !isNum(now)) return world;
  const { pausedAt, ...rest } = r;
  return withLive(world, { ...rest, startedAt: now });
}

/**
 * Change la vitesse (1 ou 4) sans sauter d'étape. Avant le lancement, retient la vitesse choisie.
 * @param {World} world @param {number} speed @param {number} now
 */
export function setLiveSpeed(world, speed, now) {
  if (!world || (speed !== 1 && speed !== 4) || !isNum(now)) return world;
  const r = runOf(world);
  if (!r) return julieId(world) ? withLive(world, { running: false, step: 0, startedAt: now, speed, elapsed: 0 }) : world;
  if (speedOf(r.speed) === speed) return world;
  const paused = isNum(r.pausedAt) || !r.running;
  return withLive(world, { ...r, elapsed: clock(r, now), startedAt: paused ? r.startedAt : now, speed });
}

/**
 * Remplace, dans `list`, les éléments de l'élève par ceux de `base`, à la place des premiers (ordre gardé).
 * @template {{clientId?:string}} T @param {T[]|undefined} list @param {T[]|undefined} base @param {string} id @returns {T[]}
 */
function swap(list, base, id) {
  const mine = (base || []).filter(x => x && x.clientId === id);
  /** @type {T[]} */
  const out = [];
  let put = false;
  for (const x of list || []) {
    if (x && x.clientId === id) { if (!put) { out.push(...mine); put = true; } } else out.push(x);
  }
  if (!put) out.push(...mine);
  return out;
}

/**
 * Remet Julie comme dans `base` (le monde d'avant le direct) : fiche, programme, journal, messages, bilans, décisions
 * et états de ses cartes. Le reste du monde est gardé tel quel ; le direct est effacé.
 * @param {World} world @param {World} base
 */
export function resetLive(world, base) {
  if (!world) return world;
  const id = base ? julieId(base) : null;
  if (!id || !base) return runOf(world) ? withLive(world, null) : world;
  const bc = base.clients.find(c => c && c.id === id);
  if (!bc) return withLive(world, null);
  const bp = (base.programs || []).find(p => p && p.id === bc.programId) || null;
  const has = world.clients.some(c => c && c.id === id);
  const token = new RegExp(`(^|[-_])${id.replace(/[^\w-]/g, "")}([-_]|$)`);
  const byAt = (/** @type {{at:number}} */ a, /** @type {{at:number}} */ b) => a.at - b.at;
  /** @type {World} */
  const w = {
    ...world,
    clients: has ? world.clients.map(c => (c && c.id === id ? bc : c)) : [...world.clients, bc],
    programs: !bp ? world.programs
      : world.programs.some(p => p && p.id === bp.id) ? world.programs.map(p => (p && p.id === bp.id ? bp : p)) : [...world.programs, bp],
    days: { ...world.days, [id]: (base.days && base.days[id]) || {} },
    messages: swap(world.messages, base.messages, id).sort(byAt),
    checkins: swap(world.checkins, base.checkins, id),
    decisions: swap(world.decisions, base.decisions, id).sort(byAt),
    cards: Object.fromEntries([
      ...Object.entries(world.cards || {}).filter(([k]) => !token.test(k)),
      ...Object.entries(base.cards || {}).filter(([k]) => token.test(k)),
    ]),
  };
  return withLive(w, null);
}

/** Dernière série notée par l'élève aujourd'hui, en clair. @param {World} w @param {string} id @param {number} now */
function lastSetText(w, id, now) {
  const c = clientOf(w, id);
  if (!c) return "";
  const logs = logsOf(daysOf(w, id)[todayOf(c, now)]);
  const log = logs.find(l => l.status === "en_cours") || logs[logs.length - 1];
  const sets = log ? setsOf(log) : [];
  const s = /** @type {SetLog|undefined} */ (sets[sets.length - 1]);
  if (!s) return "";
  const ex = getExercise(s.exerciseId);
  const name = ex ? ex.name : "Série";
  const what = isNum(s.reps)
    ? isNum(s.kg) && s.kg > 0 ? `${num(s.reps, 0)} × ${num(s.kg, 2)} kg` : `${num(s.reps, 0)} répétition${s.reps > 1 ? "s" : ""}`
    : isNum(s.sec) ? secTxt(s.sec) : isNum(s.m) ? `${num(s.m, 0)} m` : "";
  return what ? `${name} : ${what}.` : `${name}.`;
}

/**
 * État du direct pour l'affichage. `step` = étapes jouées ; `label` = ce qui vient de se passer (ou l'invitation à
 * lancer) ; `next` = la prochaine étape et le temps qu'il reste avant elle, à la vitesse choisie.
 * @param {World} world @param {number} [now]
 * @returns {{ running:boolean, paused:boolean, step:number, total:number, speed:number, done:boolean, label:string,
 *   next:{id:string, label:string, inMs:number}|null }}
 */
export function liveState(world, now) {
  const r = runOf(world);
  const sp = r ? speedOf(r.speed) : 1;
  const step = r ? Math.max(0, Math.min(TOTAL, r.step | 0)) : 0;
  const done = !!r && step >= TOTAL;
  const running = !!r && !!r.running && !done;
  const paused = running && isNum(/** @type {LiveRun} */ (r).pausedAt);
  const t = isNum(now) ? now : r ? r.startedAt : 0;
  const nx = done ? null : LIVE_STEPS[step];
  const inMs = nx ? Math.max(0, Math.ceil((DUE[step] - (r && running ? clock(r, t) : 0)) / sp)) : 0;
  let label;
  if (done) label = "Scénario terminé : séance, douleur et message sont dans la fiche de Julie.";
  else if (!running) label = "Julie va faire sa séance en direct.";
  else if (step === 0) label = "Direct lancé : Julie ouvre l'app.";
  else {
    const prev = LIVE_STEPS[step - 1];
    const id = julieId(world);
    const detail = prev.id.startsWith("serie_") && id ? lastSetText(world, id, t) : "";
    label = detail ? `Série notée · ${detail}` : prev.result;
  }
  return { running, paused, step, total: TOTAL, speed: sp, done, label, next: nx ? { id: nx.id, label: nx.label, inMs } : null };
}
