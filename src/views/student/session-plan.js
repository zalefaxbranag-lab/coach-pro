// @ts-check
/* Séance guidée : logique pure (étapes, textes de cible, repos, horloges des blocs minutés, récapitulatif).
   Aucun accès au DOM ni à Preact : ce module est testé sous Node (tests/views/e1-session.test.js). */
import { fmtSec, fmtDist } from "../../domain/program.js";
import { getExercise } from "../../domain/exercises.js";
import { num } from "../../lib/format.js";

/** @typedef {import("../../engine/session.js").TodayPlan} TodayPlan */
/** @typedef {import("../../engine/session.js").PlanItem} PlanItem */
/** @typedef {import("../../engine/session.js").PlanBlock} PlanBlock */
/** @typedef {import("../../engine/session.js").PlanSet} PlanSet */
/** @typedef {import("../../lib/types.js").SetLog} SetLog */
/** @typedef {import("../../lib/types.js").SessionLog} SessionLog */
/** @typedef {import("../../lib/types.js").Item} Item */

/** @typedef {'series'|'groupe'|'emom'|'amrap'|'intervalles'|'mobilite'|'texte'} StepKind */
/** @typedef {{ key:string, kind:StepKind, block:PlanBlock, items:PlanItem[] }} Step */

const isNum = (/** @type {unknown} */ v) => typeof v === "number" && Number.isFinite(v);

/* ================= Mots ================= */

/** Ressenti d'une série (Essentiel, Complet). */
export const FEELS = /** @type {const} */ ([
  { value: "facile", label: "Facile" },
  { value: "correct", label: "Correct" },
  { value: "dur", label: "Dur" },
]);
/** Répétitions en réserve (Expert) : 0 à 4 et plus. */
export const RIRS = [0, 1, 2, 3, 4];
/** @param {number} r */
export const rirWord = r => (r <= 0 ? "Plus rien en réserve" : r === 1 ? "1 répétition en réserve" : r >= 4 ? "4 répétitions ou plus en réserve" : `${r} répétitions en réserve`);
/** @param {string|undefined} f */
export const feelWord = f => (f === "facile" ? "Facile" : f === "dur" ? "Dur" : f === "correct" ? "Correct" : "");

/** Effort global de la séance (RPE 1 à 10). */
export const RPE_WORDS = ["Très facile", "Facile", "Assez facile", "Modéré", "Un peu dur", "Dur", "Très dur", "Très, très dur", "Presque à fond", "Maximal"];
/** @param {number} n 1..10 */
export const rpeWord = n => RPE_WORDS[Math.max(1, Math.min(10, Math.round(n))) - 1];
/** Essentiel : cinq mots, convertis en RPE. */
export const RPE_SIMPLE = [
  { value: 2, label: "Très facile" },
  { value: 4, label: "Facile" },
  { value: 6, label: "Correct" },
  { value: 8, label: "Dur" },
  { value: 10, label: "À fond" },
];

/** Mot d'une douleur notée de 0 à 10. @param {number} s */
export function painWord(s) {
  if (!(s > 0)) return "Aucune douleur";
  if (s <= 3) return "Gêne légère";
  if (s <= 6) return "Douleur nette";
  if (s <= 8) return "Douleur forte";
  return "Douleur très forte";
}

/* ================= Textes de séries ================= */

/**
 * Une série lisible : « 10 × 42,5 kg », « 12 répétitions », « 45 s », « 200 m en 48 s », « 30 m · 20 kg ».
 * @param {{reps?:number, kg?:number, sec?:number, m?:number}} s
 */
export function setText(s) {
  if (!s) return "";
  const kg = isNum(s.kg) && /** @type {number} */ (s.kg) > 0 ? `${num(/** @type {number} */ (s.kg), 2)} kg` : "";
  if (isNum(s.reps)) {
    const r = /** @type {number} */ (s.reps);
    if (r === 0 && !kg) return "Fait";
    return kg ? `${r} × ${kg}` : `${r} ${r > 1 ? "répétitions" : "répétition"}`;
  }
  if (!kg && ((isNum(s.sec) && s.sec === 0 && !isNum(s.m)) || (isNum(s.m) && s.m === 0))) return "Fait";
  if (isNum(s.m)) {
    const d = fmtDist(/** @type {number} */ (s.m));
    const t = isNum(s.sec) && /** @type {number} */ (s.sec) > 0 ? ` en ${fmtSec(/** @type {number} */ (s.sec))}` : "";
    return kg ? `${d}${t} · ${kg}` : `${d}${t}`;
  }
  if (isNum(s.sec)) return kg ? `${fmtSec(/** @type {number} */ (s.sec))} · ${kg}` : fmtSec(/** @type {number} */ (s.sec));
  return kg;
}

/**
 * Cible d'un exercice : « 4 × 8–10 · 42,5 kg », « 3 × 45 s », « 20 min ». La fourchette de répétitions vient du
 * programme (si connue), la charge et le nombre de séries viennent du moteur.
 * @param {PlanItem} item @param {Item|null|undefined} [prog]
 */
export function targetText(item, prog) {
  const n = item.sets.length;
  const first = item.sets[0] || /** @type {PlanSet} */ ({ set: 1 });
  let what = "";
  if (item.unit === "reps" || isNum(first.reps)) {
    const range = prog && Array.isArray(prog.reps) ? prog.reps : null;
    const reps = isNum(item.target.reps) ? item.target.reps : first.reps;
    // La fourchette n'a de sens que si la cible du jour est dedans (sinon le moteur a choisi un autre nombre).
    if (range && isNum(reps) && reps >= range[0] && reps <= range[1] && item.target.kind !== "reps") what = range[0] === range[1] ? `${range[0]}` : `${range[0]}–${range[1]}`;
    else if (isNum(reps)) what = `${reps}`;
  } else if (isNum(first.m)) what = fmtDist(/** @type {number} */ (first.m));
  else if (isNum(first.sec)) what = fmtSec(/** @type {number} */ (first.sec));
  const repsUnit = item.unit === "reps" || isNum(first.reps);
  let vol = "";
  if (n > 1) vol = what ? `${n} × ${what}` : `${n} séries`;
  else if (what && repsUnit) vol = `${what} ${what === "1" ? "répétition" : "répétitions"}`;
  else vol = what;
  const kg = isNum(first.kg) && /** @type {number} */ (first.kg) > 0 ? `${num(/** @type {number} */ (first.kg), 2)} kg` : "";
  return [vol, kg].filter(Boolean).join(" · ");
}

/** Prescription d'un exercice sans séries prévues (AMRAP) : « 10 répétitions », « 30 s ». @param {PlanItem} item @param {Item|null|undefined} [prog] */
export function prescText(item, prog) {
  const p = prog || /** @type {Partial<Item>} */ ({});
  const reps = Array.isArray(p.reps) ? p.reps : null;
  const kg = isNum(item.target.kg) && /** @type {number} */ (item.target.kg) > 0 ? ` · ${num(/** @type {number} */ (item.target.kg), 2)} kg` : "";
  if (reps) return `${reps[0] === reps[1] ? reps[0] : `${reps[0]}–${reps[1]}`} ${reps[1] > 1 ? "répétitions" : "répétition"}${kg}`;
  if (isNum(p.m)) return `${fmtDist(/** @type {number} */ (p.m))}${kg}`;
  if (isNum(p.sec)) return `${fmtSec(/** @type {number} */ (p.sec))}${kg}`;
  return targetText(item, prog);
}

/** Valeurs à noter pour une série « comme prévu ». @param {PlanItem} item @param {number} idx 0-based */
export function plannedValues(item, idx) {
  const s = item.sets[Math.min(idx, item.sets.length - 1)] || /** @type {PlanSet} */ ({ set: idx + 1 });
  /** @type {{reps?:number, kg?:number, sec?:number, m?:number}} */
  const v = {};
  if (isNum(s.reps)) v.reps = s.reps;
  if (isNum(s.kg)) v.kg = s.kg;
  if (isNum(s.sec)) v.sec = s.sec;
  if (isNum(s.m)) v.m = s.m;
  if (v.reps === undefined && v.sec === undefined && v.m === undefined) {
    // Rien de chiffré (consigne libre) : on note « fait » (0), jamais un nombre inventé.
    if (item.unit === "sec") v.sec = isNum(item.target.sec) ? item.target.sec : 0;
    else if (item.unit === "m") v.m = isNum(item.target.m) ? item.target.m : 0;
    else v.reps = isNum(item.target.reps) ? item.target.reps : 0;
  }
  return v;
}

/**
 * Valeurs proposées pour la prochaine série : celles du moteur, avec la charge réellement utilisée à la série
 * précédente de cet exercice (on ne change pas de barre entre deux séries sans le vouloir).
 * @param {PlanItem} item @param {SetLog[]} logged  séries déjà notées pour cet exercice
 */
export function nextValues(item, logged) {
  const v = plannedValues(item, logged.length);
  const prev = logged[logged.length - 1];
  if (prev && isNum(prev.kg) && isNum(v.kg)) v.kg = prev.kg;
  else if (prev && isNum(prev.kg) && v.kg === undefined && item.unit === "reps" && prev.kg > 0) v.kg = prev.kg;
  return v;
}

/**
 * Ce qui a été fait la dernière fois, en court : « 10, 10, 9 × 40 kg », « 45 s · 40 s », « 12, 12 répétitions ».
 * @param {{sets?: {kg?:number, reps?:number, sec?:number, m?:number}[]}|null|undefined} last
 */
export function lastText(last) {
  const sets = last && Array.isArray(last.sets) ? last.sets.filter(Boolean) : [];
  if (!sets.length) return "";
  if (sets.every(s => isNum(s.reps))) {
    const kgs = new Set(sets.map(s => (isNum(s.kg) ? s.kg : 0)));
    if (kgs.size === 1) {
      const kg = sets[0].kg;
      const reps = sets.map(s => s.reps).join(", ");
      return isNum(kg) && /** @type {number} */ (kg) > 0 ? `${reps} × ${num(/** @type {number} */ (kg), 2)} kg` : `${reps} ${sets.length === 1 && sets[0].reps === 1 ? "répétition" : "répétitions"}`;
    }
  }
  return sets.map(setText).join(" · ");
}

/* ================= Étapes ================= */

/**
 * Découpe la séance en étapes, une chose à la fois : un exercice (séries classiques) ou un bloc entier
 * (superset, circuit, EMOM, AMRAP, intervalles, mobilité, consigne).
 * @param {TodayPlan|null} plan @returns {Step[]}
 */
export function buildSteps(plan) {
  /** @type {Step[]} */
  const steps = [];
  if (!plan) return steps;
  for (const b of plan.blocks) {
    const items = b.items || [];
    if (b.type === "texte") {
      if (b.text) steps.push({ key: `t:${b.id}`, kind: "texte", block: b, items: [] });
      for (const it of items) steps.push({ key: `i:${it.itemId}`, kind: "series", block: b, items: [it] });
      continue;
    }
    if (!items.length) continue;
    if (b.type === "superset" || b.type === "circuit") steps.push({ key: `b:${b.id}`, kind: "groupe", block: b, items });
    else if (b.type === "emom" && isNum(b.minutes)) steps.push({ key: `b:${b.id}`, kind: "emom", block: b, items });
    else if (b.type === "amrap") steps.push({ key: `b:${b.id}`, kind: "amrap", block: b, items });
    else if (b.type === "intervalles" && items.length === 1) steps.push({ key: `b:${b.id}`, kind: "intervalles", block: b, items });
    else if (b.type === "intervalles" || b.type === "emom") steps.push({ key: `b:${b.id}`, kind: "groupe", block: b, items });
    else if (b.type === "mobilite") steps.push({ key: `b:${b.id}`, kind: "mobilite", block: b, items });
    else for (const it of items) steps.push({ key: `i:${it.itemId}`, kind: "series", block: b, items: [it] });
  }
  return steps;
}

/** Séries prévues et faites d'une étape (les séries en plus ne dépassent pas le prévu). @param {Step} step */
export function stepCounts(step) {
  let planned = 0, done = 0, logged = 0;
  for (const it of step.items) {
    planned += it.sets.length;
    done += it.sets.length ? Math.min(it.done, it.sets.length) : 0;
    logged += it.done;
  }
  return { planned, done, logged };
}

/** Toutes les séries prévues sont-elles notées (ou l'étape close à la main) ? @param {Step} step @param {Set<string>} [closed] */
export function isStepDone(step, closed) {
  if (closed && closed.has(step.key)) return true;
  if (step.kind === "texte" || step.kind === "amrap") return false;
  return step.items.length > 0 && step.items.every(it => it.sets.length > 0 && it.done >= it.sets.length);
}

/**
 * Index de la première étape à faire. Une consigne ou un AMRAP suivis d'une étape déjà commencée comptent comme faits.
 * -1 : tout est fait.
 * @param {Step[]} steps @param {Set<string>} [closed]
 */
export function firstOpenStep(steps, closed) {
  const started = steps.map(s => stepCounts(s).logged > 0);
  for (let i = 0; i < steps.length; i++) {
    if (isStepDone(steps[i], closed)) continue;
    if ((steps[i].kind === "texte" || steps[i].kind === "amrap") && started.slice(i + 1).some(Boolean)) continue;
    return i;
  }
  return -1;
}

/** État d'une étape pour la liste « Plan de la séance ». @param {Step[]} steps @param {number} i @param {Set<string>} [closed] @returns {'fait'|'en_cours'|'a_faire'} */
export function stepState(steps, i, closed) {
  const s = steps[i];
  if (isStepDone(s, closed)) return "fait";
  const open = firstOpenStep(steps, closed);
  if (open === -1 || i < open) return "fait";
  return stepCounts(s).logged > 0 ? "en_cours" : "a_faire";
}

/** Titre d'une étape. @param {Step} step */
export function stepTitle(step) {
  if (step.kind === "texte") return "Consigne";
  if (step.kind === "series") return step.items[0].name;
  const names = step.items.map(i => i.name);
  if (step.kind === "groupe" || step.kind === "mobilite") {
    const head = step.block.type === "superset" ? "Superset" : step.block.type === "circuit" ? "Circuit" : step.kind === "mobilite" ? "Mobilité" : step.block.type === "intervalles" ? "Intervalles" : "EMOM";
    return names.length ? `${head} · ${names.join(", ")}` : head;
  }
  if (step.kind === "emom") return `EMOM ${step.block.minutes} min`;
  if (step.kind === "amrap") return isNum(step.block.minutes) ? `AMRAP ${step.block.minutes} min` : "AMRAP";
  return `Intervalles · ${names[0]}`;
}

/**
 * Tour en cours d'un superset ou d'un circuit (0-based) et exercice à faire dans ce tour.
 * @param {Step} step
 * @returns {{ round:number, rounds:number, item:PlanItem|null }}
 */
export function groupPosition(step) {
  const rounds = Math.max(0, ...step.items.map(i => i.sets.length));
  const round = Math.min(...step.items.map(i => i.done));
  if (round >= rounds) return { round: rounds, rounds, item: null };
  const item = step.items.find(i => i.done <= round && i.done < i.sets.length) || null;
  return { round, rounds, item };
}

/* ================= Repos ================= */

/** Dernière série notée (la plus récente). @param {SessionLog|null|undefined} log @returns {SetLog|null} */
export function lastSet(log) {
  const sets = log && Array.isArray(log.sets) ? log.sets : [];
  let best = null;
  for (const s of sets) if (s && isNum(s.at) && (!best || s.at >= best.at)) best = s;
  return best;
}

/**
 * Repos qui suit la dernière série notée : durée prescrite (exercice, sinon bloc), null si aucun repos n'est prévu
 * (on affiche alors le temps écoulé). Pas de repos dans un tour de superset pas encore fini, ni dans les blocs minutés.
 * @param {SessionLog|null|undefined} log @param {Step[]} steps
 * @returns {{ at:number, sec:number|null, itemId:string, set:number, stepIndex:number }|null}
 */
export function restAfter(log, steps) {
  const last = lastSet(log);
  if (!last) return null;
  const si = steps.findIndex(s => s.items.some(i => i.itemId === last.itemId));
  if (si < 0) return null;
  const step = steps[si];
  if (step.kind === "emom" || step.kind === "amrap" || step.kind === "intervalles" || step.kind === "mobilite") return null;
  const item = /** @type {PlanItem} */ (step.items.find(i => i.itemId === last.itemId));
  if (step.kind === "groupe") {
    if (!step.items.every(i => i.done >= last.set || i.done >= i.sets.length)) return null; // tour pas fini : on enchaîne
    const sec = isNum(step.block.restSec) ? step.block.restSec : isNum(item.restSec) ? item.restSec : null;
    return { at: last.at, sec: sec ?? null, itemId: last.itemId, set: last.set, stepIndex: si };
  }
  return { at: last.at, sec: isNum(item.restSec) ? /** @type {number} */ (item.restSec) : null, itemId: last.itemId, set: last.set, stepIndex: si };
}

/**
 * Temps de repos restant (ms), avec l'ajustement (± 15 s) choisi par l'élève. Négatif : repos terminé.
 * @param {{at:number, sec:number|null}} rest @param {number} adjustSec @param {number} now
 */
export function restLeft(rest, adjustSec, now) {
  if (rest.sec === null) return -Infinity;
  return rest.at + (rest.sec + adjustSec) * 1000 - now;
}

/* ================= Blocs minutés ================= */

/**
 * EMOM : minute en cours (0-based), secondes restantes dans la minute, exercice de la minute.
 * @param {number} minutes @param {number} nItems @param {number} start @param {number} now
 */
export function emomClock(minutes, nItems, start, now) {
  const total = Math.max(1, minutes) * 60;
  const el = Math.max(0, (now - start) / 1000);
  if (el >= total) return { over: true, minute: Math.max(1, minutes), left: 0, itemIdx: 0, total };
  const minute = Math.floor(el / 60);
  return { over: false, minute, left: 60 - (el - minute * 60), itemIdx: minute % Math.max(1, nItems), total };
}

/** AMRAP : temps restant (s). @param {number} minutes @param {number} start @param {number} now */
export function amrapClock(minutes, start, now) {
  const total = Math.max(1, minutes) * 60;
  const el = Math.max(0, (now - start) / 1000);
  return { left: Math.max(0, total - el), over: el >= total, total };
}

/** Tours complets d'un AMRAP (un tour = une série de chaque exercice). @param {PlanItem[]} items */
export const amrapRounds = items => (items.length ? Math.min(...items.map(i => i.done)) : 0);

/**
 * Répétitions en plus à la fin d'un AMRAP (tour incomplet) : réparties dans l'ordre des exercices à répétitions.
 * @param {PlanItem[]} items @param {Item[]} progs  exercices du programme (fourchettes) @param {number} extra
 * @returns {{itemId:string, reps:number, kg?:number}[]}
 */
export function amrapExtra(items, progs, extra) {
  /** @type {{itemId:string, reps:number, kg?:number}[]} */
  const out = [];
  let left = Math.max(0, Math.round(extra));
  for (const it of items) {
    if (left <= 0) break;
    if (it.unit !== "reps") continue;
    const p = progs.find(x => x && x.id === it.itemId);
    const per = p && Array.isArray(p.reps) ? p.reps[1] : isNum(it.target.reps) ? /** @type {number} */ (it.target.reps) : 10;
    const r = Math.min(left, Math.max(1, per));
    /** @type {{itemId:string, reps:number, kg?:number}} */
    const s = { itemId: it.itemId, reps: r };
    if (isNum(it.target.kg) && /** @type {number} */ (it.target.kg) > 0) s.kg = it.target.kg;
    out.push(s);
    left -= r;
  }
  return out;
}

/** Une série d'AMRAP « comme prévu » pour un exercice. @param {PlanItem} item @param {Item|null|undefined} prog */
export function amrapSet(item, prog) {
  /** @type {{itemId:string, reps?:number, kg?:number, sec?:number, m?:number}} */
  const s = { itemId: item.itemId };
  const p = prog || /** @type {Partial<Item>} */ ({});
  if (item.unit === "reps") s.reps = Array.isArray(p.reps) ? p.reps[1] : isNum(item.target.reps) ? item.target.reps : 10;
  else if (item.unit === "m") s.m = isNum(p.m) ? p.m : isNum(item.target.m) ? item.target.m : 100;
  else s.sec = isNum(p.sec) ? p.sec : isNum(item.target.sec) ? item.target.sec : 30;
  if (isNum(item.target.kg) && /** @type {number} */ (item.target.kg) > 0) s.kg = item.target.kg;
  return s;
}

/**
 * @typedef {{ phase:'idle'|'effort'|'recup'|'done', round:number, t:number, pausedAt?:number }} IvState
 * round : numéro (1-based) de l'effort en cours ou du dernier effort fait. t : début de la phase.
 * @typedef {{ rounds:number, workSec?:number, restSec:number }} IvConfig  sans workSec : effort à la distance, fini à la main
 */

/** État de départ : `done` efforts déjà notés. @param {number} done @returns {IvState} */
export const ivIdle = done => ({ phase: "idle", round: done, t: 0 });

/** Lance l'effort suivant. @param {IvState} st @param {number} now @returns {IvState} */
export const ivGo = (st, now) => ({ phase: "effort", round: st.phase === "effort" ? st.round : st.round + 1, t: now });

/**
 * Avance la machine des intervalles jusqu'à `now` (rattrape une mise en veille) et renvoie les efforts terminés à noter.
 * @param {IvState} st @param {IvConfig} cfg @param {number} now
 * @returns {{ state:IvState, logs:{round:number, at:number, sec:number}[] }}
 */
export function ivAdvance(st, cfg, now) {
  /** @type {{round:number, at:number, sec:number}[]} */
  const logs = [];
  let s = st;
  if (s.pausedAt) return { state: s, logs };
  for (let guard = 0; guard < 1000; guard++) {
    if (s.phase === "effort" && isNum(cfg.workSec) && /** @type {number} */ (cfg.workSec) > 0) {
      const end = s.t + /** @type {number} */ (cfg.workSec) * 1000;
      if (now < end) break;
      logs.push({ round: s.round, at: end, sec: /** @type {number} */ (cfg.workSec) });
      if (s.round >= cfg.rounds) { s = { phase: "done", round: s.round, t: end }; break; }
      s = cfg.restSec > 0 ? { phase: "recup", round: s.round, t: end } : { phase: "effort", round: s.round + 1, t: end };
      continue;
    }
    if (s.phase === "recup") {
      const end = s.t + cfg.restSec * 1000;
      if (now < end) break;
      s = { phase: "effort", round: s.round + 1, t: end };
      continue;
    }
    break;
  }
  return { state: s, logs };
}

/**
 * Fin d'un effort à la distance (bouton « Fait ») : note le temps et passe à la récupération.
 * @param {IvState} st @param {IvConfig} cfg @param {number} now
 * @returns {{ state:IvState, log:{round:number, at:number, sec:number}|null }}
 */
export function ivFinishEffort(st, cfg, now) {
  if (st.phase !== "effort") return { state: st, log: null };
  const log = { round: st.round, at: now, sec: Math.max(1, Math.round((now - st.t) / 1000)) };
  if (st.round >= cfg.rounds) return { state: { phase: "done", round: st.round, t: now }, log };
  return { state: cfg.restSec > 0 ? { phase: "recup", round: st.round, t: now } : { phase: "effort", round: st.round + 1, t: now }, log };
}

/** Pause / reprise (le temps passé en pause ne compte pas). @param {IvState} st @param {number} now @returns {IvState} */
export function ivTogglePause(st, now) {
  if (st.phase !== "effort" && st.phase !== "recup") return st;
  if (st.pausedAt) return { phase: st.phase, round: st.round, t: st.t + (now - st.pausedAt) };
  return { ...st, pausedAt: now };
}

/** Secondes restantes de la phase (effort minuté ou récupération) ; écoulées pour un effort à la distance. @param {IvState} st @param {IvConfig} cfg @param {number} now */
export function ivClock(st, cfg, now) {
  const t = st.pausedAt || now;
  const el = Math.max(0, (t - st.t) / 1000);
  if (st.phase === "effort") return isNum(cfg.workSec) ? { left: Math.max(0, /** @type {number} */ (cfg.workSec) - el), elapsed: el, total: /** @type {number} */ (cfg.workSec) } : { left: null, elapsed: el, total: null };
  if (st.phase === "recup") return { left: Math.max(0, cfg.restSec - el), elapsed: el, total: cfg.restSec };
  return { left: null, elapsed: 0, total: null };
}

/* ================= Récapitulatif ================= */

/** Tonnage d'une liste de séries (kg × répétitions). @param {SetLog[]} sets */
export const tonnage = sets => Math.round(sets.reduce((t, s) => t + (isNum(s.kg) && isNum(s.reps) ? /** @type {number} */ (s.kg) * /** @type {number} */ (s.reps) : 0), 0));

/**
 * Record qui a du sens pour l'élève : le moteur marque toute meilleure série, y compris en mobilité ou en
 * respiration ; on ne fête pas ceux-là.
 * @param {{pr?: boolean, exerciseId?: string}|null|undefined} s
 */
export const isRecord = s => !!(s && s.pr) && getExercise(s.exerciseId)?.region !== "mobilite";
/** Nombre de records d'une liste de séries. @param {SetLog[]|null|undefined} sets */
export const countRecords = sets => (Array.isArray(sets) ? sets : []).filter(isRecord).length;

/**
 * Records de la séance, un par exercice (la meilleure série).
 * @param {SessionLog|null|undefined} log @param {(exId: string) => string} nameOf
 * @returns {{exerciseId:string, name:string, text:string}[]}
 */
export function sessionRecords(log, nameOf) {
  /** @type {Map<string, SetLog>} */
  const best = new Map();
  for (const s of log && Array.isArray(log.sets) ? log.sets : []) {
    if (!isRecord(s)) continue;
    const id = s.exerciseId || s.itemId;
    const b = best.get(id);
    const score = (/** @type {SetLog} */ x) => (x.kg || 0) * 1000 + (x.reps || 0) + (x.sec || 0) / 1000;
    if (!b || score(s) > score(b)) best.set(id, s);
  }
  return [...best.entries()].map(([id, s]) => ({ exerciseId: id, name: nameOf(id), text: setText(s) }));
}

/** Minutes écoulées depuis le début (au moins 1). @param {number} startedAt @param {number} now */
export const minutesSince = (startedAt, now) => Math.max(1, Math.round((now - startedAt) / 60000));

/** Chrono « 12:04 » ou « 1:02:04 ». @param {number} sec */
export function clock(sec) {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const p = (/** @type {number} */ n) => String(n).padStart(2, "0");
  return h ? `${h}:${p(m)}:${p(r)}` : `${m}:${p(r)}`;
}

/** Arrondi d'une saisie de charge au quart de kilo (comme le moteur). @param {number} v */
export const snapKg = v => Math.round(v * 4) / 4;
