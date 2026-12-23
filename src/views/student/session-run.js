// @ts-check
/* Séance guidée, pendant : en-tête (Quitter, chrono, progression, « J'ai mal »), l'étape en cours (un exercice ou
   un bloc), le repos dans le dock du bas, la navigation entre étapes et le plan. Chaque geste écrit tout de suite
   dans le monde ; rien ne bouge sous le doigt. */
import { html, useEffect, useLayoutEffect, useMemo, useRef, useState } from "../../lib/html.js";
import { store, useNow } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { fmtDayRel } from "../../lib/dates.js";
import { num } from "../../lib/format.js";
import * as E from "../../engine/index.js";
import { getExercise, isPerHand, onKnees } from "../../domain/exercises.js";
import { plainOf, drawingOf } from "../../domain/beginner.js";
import { findItem, fmtSec, videoUrlOf } from "../../domain/program.js";
import { Button, Chip, Notice } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useReveal } from "../../ui/reveal.js";
import { useToast, useConfirm } from "../../ui/screen.js";
import {
  buildSteps, firstOpenStep, isStepDone, stepCounts, stepTitle, groupPosition, restAfter, restLeft, lastSet,
  targetText, prescText, isCareful, nextValues, plannedValues, setText, clock, lastText, isRecord, countRecords,
  itemSets, setRank, beforeText, planChanges, followSet, feelLabel, blockName, blockDoneTitle, finishGate,
  oddValues, setWords, kgText, kgPicks, modeWords, progressWords, prudentWords, avoidZones, KNEE_PAD,
} from "./session-plan.js";
import { NumField, DoneRow, TodoRow, FeelPicker, SubPill, StepDone, useRunLocal } from "./session-ui.js";
import { StepEmom, StepAmrap, StepIntervals, StepMobility } from "./session-blocks.js";
import {
  PlanSheet, PlanList, ReplaceSheet, PainSheet, PainResultSheet, EditSetSheet, HowToSheet, StopSheet, LeaveSheet, WordsSheet, Figure, videoLabel,
} from "./session-sheets.js";
import { FinishView } from "./session-end.js";
import { coachReceives } from "./coach-reach.js";
import { takePainReopen } from "./emergency-mistake.js";

/** @typedef {import("../../engine/session.js").TodayPlan} TodayPlan */
/** @typedef {import("../../engine/session.js").PlanItem} PlanItem */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").SessionLog} SessionLog */
/** @typedef {import("../../lib/types.js").SetLog} SetLog */
/** @typedef {import("./session-plan.js").Step} Step */
/** @typedef {import("./session-ui.js").RunLocal} RunLocal */
/**
 * Bouton « Valider » de la série en cours, posé dans le dock du bas (ED-30, P2-9) : jamais caché sous la barre des
 * étapes, jamais posé sur les choix de poids.
 * @typedef {{ label: string, go: () => void }} DockDo
 */
/** @typedef {(v: DockDo|null|((prev: DockDo|null) => DockDo|null)) => void} SetDo */

/**
 * Ce que reçoit chaque étape.
 * @typedef {{ step: Step, index: number, count: number, level: string, log: SessionLog, now: number,
 *   progItem: (id: string) => import("../../lib/types.js").Item|null, fresh: string,
 *   logOne: (item: PlanItem, v: {reps?:number, kg?:number, sec?:number, m?:number}, at?: number) => SetLog|null,
 *   logMany: (sets: any[], label: string) => boolean, dropSets: (sets: {itemId: string, set: number}[], label: string) => boolean,
 *   onEdit: (s: SetLog, item: PlanItem) => void, onReplace: (item: PlanItem) => void,
 *   onHowTo: (item: PlanItem) => void, onWords: () => void, video: (item: PlanItem) => string, coach: string|null,
 *   close: () => void, next: Step|null, goNext: () => void, run: RunLocal, setRun: (fn: (r: RunLocal) => RunLocal) => void,
 *   setAnnounce: (t: string) => void, today: string, doneNow: (itemId: string) => number, setDo: SetDo, planMode: string, knee?: boolean }} StepProps
 * planMode : mode de la séance (« prudente », « legere » : jamais « Ajouter une série », EN-04).
 * knee : le genou est à ménager ou douloureux ; un exercice en appui sur les genoux le dit (NE-13).
 */

const cx = (/** @type {any[]} */ ...a) => a.filter(Boolean).join(" ");

/** Journal d'une séance dans un monde donné. @param {World} w @param {string} clientId @param {string} logId */
export function logIn(w, clientId, logId) {
  const days = E.daysOf(w, clientId);
  for (const k of Object.keys(days).sort().reverse().slice(0, 3)) {
    const l = (days[k].sessions || []).find(x => x && x.id === logId);
    if (l) return l;
  }
  return null;
}

/** Séries notées d'un exercice, dans l'ordre. @param {SessionLog} log @param {string} itemId */
const setsOfItem = (log, itemId) => (log.sets || []).filter(s => s.itemId === itemId).sort((a, b) => a.set - b.set);

/** Garde l'écran allumé pendant la séance (si le navigateur le permet). */
function useWakeLock() {
  useEffect(() => {
    /** @type {any} */
    let lock = null;
    let alive = true;
    const get = async () => {
      try {
        const wl = /** @type {any} */ (navigator).wakeLock;
        if (!wl || document.visibilityState !== "visible") return;
        lock = await wl.request("screen");
        if (!alive) { lock.release().catch(() => {}); lock = null; }
      } catch { /* refusé (batterie faible…) : sans importance */ }
    };
    const onVis = () => { if (document.visibilityState === "visible" && !lock) get(); };
    get();
    document.addEventListener("visibilitychange", onVis);
    return () => { alive = false; document.removeEventListener("visibilitychange", onVis); try { lock?.release(); } catch { /* rien */ } };
  }, []);
}

/**
 * `cursor` : direct de la démo (`world.live.cursor`), la série que l'élève fait en ce moment dans cette séance (sinon null).
 * @param {{ base: string, mode: 'demo'|'solo', me: Client, w: World, plan: TodayPlan,
 *   cursor?: {logId:string, itemId:string, exerciseId:string, setIndex:number}|null,
 *   onFinished: (logId: string, date: string) => void }} p
 */
export function Running({ base, mode, me, w, plan, cursor, onFinished }) {
  const nav = useNav();
  const toast = useToast();
  const confirm = useConfirm();
  const now = useNow(500);
  useWakeLock();
  const log = /** @type {SessionLog} */ (plan.log);
  const level = me.level || "essentiel";
  const program = E.programOfLog(w, me.id, log);
  /** @param {string} id */
  const progItem = id => (program ? findItem(program, id)?.item || null : null);
  /** Démo vidéo du coach (K4) : celle de l'exercice prévu, jamais après un remplacement. @param {PlanItem} it */
  const video = it => (it.sub ? "" : videoUrlOf(progItem(it.itemId)?.videoUrl));
  const coachName = mode === "demo" && w.coach ? w.coach.firstName : null;
  const steps = useMemo(() => buildSteps(plan), [plan]);
  const [run, setRun] = useRunLocal(log.id);
  const closed = useMemo(() => new Set(run.closed), [run]);
  const openIdx = firstOpenStep(steps, closed);
  const allDone = steps.length > 0 && openIdx === -1;
  // On reprend là où on s'était arrêté : l'étape de la dernière série si elle n'est pas finie, sinon la première à faire.
  const [curKey, setCurKey] = useState(() => {
    const l = lastSet(log);
    const at = l ? steps.find(st => st.items.some(i => i.itemId === l.itemId)) : null;
    if (at && !isStepDone(at, closed)) return at.key;
    return (steps[openIdx >= 0 ? openIdx : steps.length - 1] || { key: "" }).key;
  });
  let cur = steps.findIndex(s => s.key === curKey);
  if (cur < 0) cur = openIdx >= 0 ? openIdx : Math.max(0, steps.length - 1);
  const step = steps[cur] || null;
  // Reprise après « J'ai appuyé par erreur » (écran d'urgence, NE-02) : « J'ai mal » se rouvre, avec la phrase du retrait.
  const [sheet, setSheet] = useState(/** @type {() => null|{kind:'plan'}|{kind:'pain', stopping?: boolean, withdrawn?: string}|{kind:'replace', item: PlanItem}|{kind:'edit', s: SetLog, item: PlanItem}|{kind:'painres', result: import("./session-sheets.js").PainResult, note: string}|{kind:'howto', item: PlanItem}|{kind:'stop'}|{kind:'leave'}|{kind:'words'}} */ (() => { const said = takePainReopen(log.id); return said ? { kind: "pain", withdrawn: said } : null; }));
  const [finishing, setFinishing] = useState(false);
  const [restAdj, setRestAdj] = useState({ at: 0, sec: 0, skipped: false });
  const [fresh, setFresh] = useState("");
  const [announce, setAnnounce] = useState("");
  // « Valider » de la série en cours : la saisie (dans l'étape) le pose ici, le dock l'affiche.
  const [act, setAct] = useState(/** @type {DockDo|null} */ (null));
  const scrollRef = useRef(/** @type {HTMLDivElement|null} */ (null));

  // Tout ce qui est noté (échauffement compris) : la séance compte et se garde. Les compteurs, eux, disent les séries de
  // travail, sans l'échauffement ni la mobilité, comme partout (`E.setCounts`, NE-06).
  const noted = (log.sets || []).length;
  const setsDone = plan.setsDone;
  const setsPlanned = Math.max(plan.setsPlanned, setsDone);

  /* Après une série notée, la saisie suivante (valeurs et choix de poids) reste visible au-dessus du repos (rien ne bouge
     si elle l'est déjà) ; plus haute que l'écran, son bas reste visible (les choix de poids) ; « Valider » est dans le dock. */
  const prevDone = useRef(noted);
  useEffect(() => {
    const grew = noted > prevDone.current;
    prevDone.current = noted;
    if (!grew) return;
    const id = requestAnimationFrame(() => {
      const sc = scrollRef.current;
      const el = sc && sc.querySelector(".sa-entry");
      if (!sc || !el) return;
      const box = el.getBoundingClientRect(), view = sc.getBoundingClientRect();
      const over = Math.max(0, box.bottom + 12 - view.bottom);
      let smooth = true;
      try { smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { /* rien */ }
      if (over > 0) sc.scrollBy({ top: over, behavior: smooth ? "smooth" : "auto" });
    });
    return () => cancelAnimationFrame(id);
  }, [noted]);

  /* En-tête compact : quand le nom de l'exercice sort par le haut (après une série, le défilement montre la saisie
     suivante), l'en-tête le reprend à la place du nom de la séance. */
  const [nameOut, setNameOut] = useState(false);
  const stepKey = step ? step.key : "";
  useEffect(() => {
    setNameOut(false);
    const sc = scrollRef.current;
    const el = sc && sc.querySelector(".sa-step .sa-ex-name");
    if (!sc || !el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => {
      const top = e.rootBounds ? e.rootBounds.top : sc.getBoundingClientRect().top;
      setNameOut(!e.isIntersecting && e.boundingClientRect.bottom <= top + 1);
    }, { root: sc, threshold: 0 });
    io.observe(el);
    return () => io.disconnect();
  }, [stepKey, finishing]);

  /* Séries notées ailleurs (direct de la démo, dictée, autre appareil) : l'étape affichée suit la dernière série, et
     l'échauffement passé sans rien noter est considéré comme fait. Les séries notées ici ne font jamais sauter l'écran. */
  const lastNow = lastSet(log);
  const lastKey = lastNow ? `${lastNow.itemId}:${lastNow.set}` : "";
  const seen = useRef(/** @type {Set<string>|null} */ (null));
  if (!seen.current) seen.current = new Set((log.sets || []).map(x => `${x.itemId}:${x.set}`));
  /** Va à l'étape qui contient cet exercice ; l'échauffement d'avant, resté sans rien de noté, passe en « Passée ». @param {{itemId: string}} at */
  const follow = at => {
    const f = followSet(steps, at, closed);
    if (f.index < 0) return;
    if (f.skip.length) setRun(r => ({ ...r, closed: [...new Set([...r.closed, ...f.skip])] }));
    setCurKey(steps[f.index].key);
  };
  const liveOn = !!cursor && cursor.logId === log.id;
  useEffect(() => {
    const known = /** @type {Set<string>} */ (seen.current);
    if (!lastNow || known.has(lastKey)) return;
    for (const x of log.sets || []) known.add(`${x.itemId}:${x.set}`);
    if (!liveOn) follow(lastNow); // pendant le direct, c'est le curseur qui mène (juste en dessous)
  }, [lastKey]);
  /* Direct de la démo : l'écran suit la série que l'élève fait en ce moment (`world.live.cursor`), dès le début de la
     séance (l'échauffement est passé) et dès qu'un exercice est fini. Un geste à la main n'est jamais repris tant que le
     curseur ne bouge pas. */
  const cursorKey = liveOn && cursor ? `${cursor.itemId}:${cursor.exerciseId}:${cursor.setIndex}` : "";
  useEffect(() => {
    if (cursorKey && cursor) follow(cursor);
  }, [cursorKey]);

  /* Douleur notée ailleurs (direct de la démo) : le téléphone montre aussitôt ce qui change, comme après « Signaler ». */
  const prevPlan = useRef(plan);
  useEffect(() => {
    const before = prevPlan.current;
    prevPlan.current = plan;
    const was = E.painListOf(before.readiness);
    const pain = E.painListOf(plan.readiness).find(p => !was.some(x => x.zone === p.zone && x.score === p.score));
    if (!pain || sheet?.kind === "pain") return;
    const R = E.rulesOf(w, me.id);
    const note = pain.note;
    // Douleur forte : la séance s'arrête (écran « Séance arrêtée »), rien à adapter ni à continuer.
    if (E.isSeverePain(pain.score, note)) return;
    const prudent = plan.mode === "prudente" && before.mode !== "prudente";
    setSheet({ kind: "painres", note: typeof note === "string" ? note : "", result: {
      above: E.isSignal(pain, R.painThreshold), changes: planChanges(before, plan), prudent, prudentText: prudent ? prudentWords(before, plan) : undefined,
      consult: plan.consult, zone: pain.zone, score: pain.score,
    } });
  }, [plan]);

  /* ---------- Écritures ---------- */
  /** @type {StepProps["logOne"]} */
  const logOne = (item, v, at) => {
    const t = at || Date.now();
    const token = store.update(`Série notée : ${item.name}`, x => E.logSet(x, { clientId: me.id, logId: log.id, itemId: item.itemId, ...v, ...(at ? { at } : {}) }, t));
    if (!token) { toast("Série non notée : vérifie les valeurs.", { tone: "danger" }); return null; }
    const l = logIn(token, me.id, log.id);
    const s = l ? setsOfItem(l, item.itemId).pop() || null : null;
    if (s) seen.current?.add(`${s.itemId}:${s.set}`);
    if (s && isRecord(s)) {
      haptic("success");
      setFresh(`${s.itemId}:${s.set}`);
      setAnnounce(`Record sur ${item.name} : ${level === "essentiel" ? setWords(s) : setText(s)}.`);
    } else haptic("ok");
    return s;
  };
  /** @type {StepProps["logMany"]} */
  const logMany = (sets, label) => {
    const t = Date.now();
    const token = store.update(label, x => E.logSets(x, { clientId: me.id, logId: log.id, sets }, t));
    if (!token) { toast("Rien n'a été noté. Réessaie.", { tone: "danger" }); return false; }
    const l = logIn(token, me.id, log.id);
    for (const x of l ? l.sets || [] : []) seen.current?.add(`${x.itemId}:${x.set}`);
    const prs = l ? countRecords((l.sets || []).slice(-sets.length)) : 0;
    haptic(prs ? "success" : "ok");
    if (prs) setAnnounce(prs > 1 ? `${prs} records !` : "Un record !");
    return true;
  };
  /** Retire des séries notées, en un seul geste annulable (tours d'AMRAP comptés en trop). @type {StepProps["dropSets"]} */
  const dropSets = (list, label) => {
    if (!list.length) return true;
    const t = Date.now();
    const token = store.update(label, x => list.reduce((acc, s) => E.removeSet(acc, { clientId: me.id, logId: log.id, itemId: s.itemId, set: s.set }, t), x));
    if (!token) { toast("Impossible de corriger les tours.", { tone: "danger" }); return false; }
    return true;
  };
  /** @param {SetLog} s @param {any} patch */
  const editSet = (s, patch) => {
    const t = Date.now();
    const token = store.update("Série corrigée", x => E.updateSet(x, { clientId: me.id, logId: log.id, itemId: s.itemId, set: s.set, patch }, t));
    if (!token) return false;
    const l = logIn(token, me.id, log.id);
    const n = l ? (l.sets || []).find(x => x.itemId === s.itemId && x.set === s.set) : null;
    if (n && isRecord(n) && !isRecord(s)) { haptic("success"); setFresh(`${n.itemId}:${n.set}`); }
    return true;
  };
  /** @param {SetLog} s @param {string} name */
  const deleteSet = (s, name) => {
    const t = Date.now();
    const token = store.update("Série supprimée", x => E.removeSet(x, { clientId: me.id, logId: log.id, itemId: s.itemId, set: s.set }, t));
    if (!token) { toast("Impossible de supprimer cette série.", { tone: "danger" }); return; }
    toast(`Série supprimée : ${name}.`, { icon: "trash-2", undo: () => store.revert(token) });
  };
  const closeStep = (/** @type {string} */ key) => setRun(r => (r.closed.includes(key) ? r : { ...r, closed: [...r.closed, key] }));

  /* ---------- Navigation ---------- */
  /** @param {number} i */
  const go = i => {
    const s = steps[Math.max(0, Math.min(steps.length - 1, i))];
    if (!s) return;
    setCurKey(s.key);
    haptic("tick");
    try { scrollRef.current?.scrollTo({ top: 0 }); } catch { /* rien */ }
  };
  const nextIdx = (() => {
    // Après l'étape en cours, la prochaine étape pas encore faite ; sinon simplement la suivante.
    for (let i = cur + 1; i < steps.length; i++) if (!isStepDone(steps[i], closed)) return i;
    return cur + 1 < steps.length ? cur + 1 : -1;
  })();
  const goNext = () => { if (nextIdx >= 0) go(nextIdx); };
  /** Quitter en gardant la séance pour plus tard (elle se reprend là où elle en était). */
  const keep = () => {
    setSheet(null);
    nav.back(base);
    toast("Séance gardée : tu peux la reprendre aujourd'hui.", { icon: "circle-pause" }); // demain, elle se range ou se complète (carte « Séance pas terminée »)
  };
  // Rien de noté (séance lancée par erreur, ED-20) : continuer, la garder pour plus tard, ou l'annuler.
  const quit = () => { if (noted) keep(); else setSheet({ kind: "leave" }); };
  /** Annuler une séance où rien n'est noté : elle ne compte pas, la séance prévue reste à faire (annulable). */
  const cancel = () => {
    const t = Date.now();
    const token = store.update("Séance annulée", x => E.abandonSession(x, { clientId: me.id, logId: log.id }, t));
    if (!token) { toast("Impossible d'annuler la séance.", { tone: "danger" }); return; }
    setSheet(null);
    nav.go(base, { replace: true });
    toast("Séance annulée : elle reste à faire.", { undo: () => store.revert(token) });
  };
  /**
   * Rien de noté : le moteur refuse de terminer (une séance « faite » mais vide ne compterait pour rien). On le dit, avec
   * deux choix : « Reprendre » (on reste dans la séance) ou « Annuler la séance » (elle ne compte pas et reste à faire).
   * @param {{ title: string, text: string }} g
   */
  const emptyFinish = async g => {
    const ok = await confirm({ title: g.title, text: g.text || undefined, confirmLabel: "Annuler la séance", cancelLabel: "Reprendre", danger: true });
    if (ok) cancel();
  };
  const askFinish = async () => {
    // Avant l'écran d'effort ressenti : le moteur doit accepter de terminer (au moins une série notée, s'il y en avait à noter).
    const gate = finishGate(store.get(), me.id, Date.now(), log.id);
    if (gate.kind === "empty") { setSheet(null); await emptyFinish(gate); return; }
    if (gate.kind === "none") { setSheet(null); toast(gate.title); return; }
    // Séries de travail et exercices qui restent : sans l'échauffement ni la mobilité (NE-06, NE-07).
    const missing = Math.max(0, plan.setsPlanned - steps.filter(s => !E.isWarmBlock(s.block.type)).reduce((t, s) => t + stepCounts(s).done, 0));
    // Essentiel : ce qui reste se compte en exercices, pas en séries (ED-26).
    const left = plan.items.filter(it => !E.isWarmBlock(it.blockType) && it.sets.length > it.done).length;
    // Journée légère (rien que de la mobilité) : ses mouvements qui restent.
    const moves = plan.setsPlanned ? 0 : plan.items.filter(it => E.isWarmBlock(it.blockType) && it.sets.length > it.done).length;
    if ((missing > 0 || moves > 0) && !(await confirm({
      title: "Terminer la séance ?",
      text: moves > 0
        ? `Il reste ${moves} ${moves > 1 ? "mouvements" : "mouvement"} de mobilité. Ce que tu as fait est déjà noté.`
        : level === "essentiel" && left > 0
          ? `Il reste ${left} ${left > 1 ? "exercices" : "exercice"} à finir. Ce que tu as fait est déjà noté.`
          : `Il reste ${missing} ${missing > 1 ? "séries prévues" : "série prévue"}. Ce que tu as fait est déjà noté.`,
      confirmLabel: "Terminer", cancelLabel: "Continuer",
    }))) return;
    setSheet(null);
    setFinishing(true);
  };
  // « Arrêter là » : avec des séries notées, on demande pourquoi (EQ-13) ; sans rien de noté, comme « Quitter ».
  const abandon = () => setSheet({ kind: noted ? "stop" : "leave" });
  // Séance restée ouverte des heures : « Terminer (j'ai fini) » d'Aujourd'hui ouvre la séance sur ce même geste
  // (`?geste=terminer`), effacé aussitôt de l'adresse (un rechargement ne le refait pas).
  useEffect(() => {
    if (!nav.params || nav.params.geste !== "terminer") return;
    nav.go(`${base}/seance/aujourdhui`, { replace: true });
    askFinish();
  }, []);
  /**
   * Séance arrêtée en route (raison et mot déjà transmis par le moteur) : retour à Aujourd'hui, annulable.
   * @param {World} token @param {boolean} told  le coach reçoit une raison ou un mot
   */
  const stopped = (token, told) => {
    setSheet(null);
    nav.go(base, { replace: true });
    toast(told && coachName ? `Séance arrêtée. ${coachName} verra pourquoi dans ton suivi.` : noted ? "Séance arrêtée : ce que tu as fait compte." : "Séance arrêtée : elle reste à faire.",
      { icon: "circle-pause", undo: () => store.revert(token) });
  };
  /** « J'avais mal » (Arrêter là › J'ai mal › Arrêter la séance) : la séance s'arrête avec la raison « douleur ». */
  const stopForPain = () => {
    const t = Date.now();
    const token = store.update("Séance arrêtée", x => E.abandonSession(x, { clientId: me.id, logId: log.id, why: "douleur" }, t));
    if (!token) { toast("Impossible d'arrêter la séance.", { tone: "danger" }); return; }
    haptic("ok");
    // La raison « douleur » ne part chez le coach que s'il reçoit ce qui est noté ici (EQ-15).
    stopped(token, !!coachName && coachReceives(store.get()));
  };

  /* ---------- Repos ---------- */
  const rest = restAfter(log, steps);
  const adj = rest && restAdj.at === rest.at ? restAdj : { at: rest ? rest.at : 0, sec: 0, skipped: false };
  const left = rest ? restLeft(rest, adj.sec, now) : -Infinity;
  // Un seul chrono à l'écran : dès qu'un bloc minuté (ou un maintien de mobilité) a démarré, le repos d'avant s'efface.
  const bst = step ? run.blocks[step.block.id] : null;
  const blockClock = !!step && !!bst && (step.kind === "emom" || step.kind === "amrap" ? typeof bst.start === "number"
    : step.kind === "intervalles" ? !!bst.iv && bst.iv.phase !== "idle" : step.kind === "mobilite" ? !!bst.timer : false);
  const showRest = !!rest && !adj.skipped && !allDone && !blockClock && (rest.sec === null ? now - rest.at < 8 * 60000 : left > -15000);
  const restEnded = useRef(0);
  useEffect(() => {
    if (!rest || rest.sec === null || adj.skipped) return;
    if (left <= 0 && left > -4000 && restEnded.current !== rest.at) {
      restEnded.current = rest.at;
      haptic("success");
      setAnnounce(`Repos terminé. ${nextSetText()}`);
    }
  }, [left <= 0, rest && rest.at]);
  /** Prochaine série à faire, en mots (pour l'annonce et le repos). */
  function nextSetText() {
    if (!step) return "";
    if (step.kind === "series") {
      const it = step.items[0];
      const { cur: logged, before, planned } = itemSets(log, it);
      // Essentiel : en mots (« 10 répétitions à 4 kg »), comme les séries notées.
      const said = level === "essentiel" ? setWords : setText;
      if (logged.length < planned) return `Série ${logged.length + 1} : ${said(nextValues(it, logged, before.length, plan.mode), isPerHand(it.exerciseId || ""))}.`;
      return nextIdx >= 0 ? `Ensuite : ${stepTitle(steps[nextIdx], level)}.` : "";
    }
    if (step.kind === "groupe") {
      const p = groupPosition(step);
      return p.item ? `Tour ${p.round + 1} : ${p.item.name}.` : nextIdx >= 0 ? `Ensuite : ${stepTitle(steps[nextIdx], level)}.` : "";
    }
    return nextIdx >= 0 && isStepDone(step, closed) ? `Ensuite : ${stepTitle(steps[nextIdx], level)}.` : "";
  }
  const last = lastSet(log);
  const lastItem = last ? plan.items.find(i => i.itemId === last.itemId) || null : null;
  // Le ressenti porte sur la série qui vient d'être faite (pas sur la suivante, annoncée juste au-dessus).
  const lastStep = rest ? steps[rest.stepIndex] : null;
  // Passé à l'étape suivante pendant le repos : « Série 1 » désignerait l'exercice affiché, on dit « Dernière série ».
  const feelText = !last ? "" : rest && rest.stepIndex !== cur ? feelLabel(0, false, level, true)
    : lastStep && lastStep.kind === "groupe" ? feelLabel(last.set, true, level) : feelLabel(setRank(log, last), false, level);

  if (finishing) {
    return html`<${FinishView} base=${base} mode=${mode} me=${me} w=${w} plan=${plan} log=${log}
      onBack=${() => setFinishing(false)} onDone=${() => onFinished(log.id, plan.date)} />`;
  }

  /** @type {StepProps|null} */
  const sp = step ? {
    step, index: cur, count: steps.length, level, log, now, progItem, fresh, logOne, logMany, dropSets,
    onEdit: (s, item) => setSheet({ kind: "edit", s, item }), onReplace: item => setSheet({ kind: "replace", item }),
    onHowTo: item => setSheet({ kind: "howto", item }), onWords: () => setSheet({ kind: "words" }), video, coach: coachName,
    close: () => closeStep(step.key), next: nextIdx >= 0 ? steps[nextIdx] : null, goNext, run, setRun, setAnnounce, today: plan.date,
    doneNow: itemId => { const l = logIn(store.get(), me.id, log.id); return l ? setsOfItem(l, itemId).length : 0; }, setDo: setAct,
    planMode: plan.mode, knee: avoidZones(me, plan).includes("genou"),
  } : null;
  const painItem = step && step.items.length ? (step.kind === "groupe" ? groupPosition(step).item || step.items[0] : step.items.find(i => i.done < i.sets.length) || step.items[0]) : null;
  // Temps actif (EQ-17) : après 20 min sans rien noter, le chrono s'arrête (pause) ; un bloc minuté en cours compte.
  const idle = now - E.lastActivity(log);
  const paused = !blockClock && idle > E.PAUSE_MS;
  const elapsed = clock(E.activeMs(log, now, blockClock ? undefined : E.PAUSE_MS) / 1000);
  // Un seul compteur à l'écran (P2-5), les mêmes mots que la carte d'Aujourd'hui : « exercice 3 sur 8 » en Essentiel
  // (ED-26), « série 7 sur 18 » sinon ; la barre dit la même chose. Plus d'« Étape 2 sur 6 » en bas ni dans l'étape.
  const essentiel = level === "essentiel";
  // « échauffement » (séance courte) ou « mobilité » (séance entière) tant que l'étape affichée en est, puis « exercice 1
  // sur 3 » (EN-07, NE-07) ; un exercice à l'écran dit son rang (« exercice 2 sur 3 » sur le deuxième, même si le
  // premier a été passé). Hors Essentiel : « série 1 sur 15 », les séries de travail seulement. La barre dit la même
  // chose (`value`).
  const pw = progressWords(plan, setsDone, essentiel, {
    ...(step ? { warmup: E.isWarmBlock(step.block.type) || !!step.block.warmup || step.block.id.startsWith("express-") } : {}),
    ...(step && step.kind === "series" && step.items[0] ? { at: step.items[0].itemId } : {}),
    laps: !!step && step.kind === "amrap", part: E.timePart(plan, now),
  });
  const where = pw.text;
  const ratio = Math.max(0, Math.min(1, pw.value));
  const doIt = act && !allDone && step && (step.kind === "series" || step.kind === "groupe") ? act : null;
  const modeText = modeWords(plan);

  return html`<div class="sa-run">
    <header class="sa-head">
      <button type="button" class="sa-head-btn" aria-label="Quitter" onClick=${quit}><${Icon} name="chevron-left" /><span>Quitter</span></button>
      <div class="sa-head-mid">
        <h1 class="sa-head-title clamp1">${nameOut && step ? (step.kind === "series" ? step.items[0].name : stepTitle(step, level)) : plan.name || "Séance"}</h1>
        <div class="sa-head-sub tnum" data-sets=${`${setsDone}/${setsPlanned}`}><span role="timer" aria-label=${`Temps actif : ${elapsed}${paused ? ", en pause" : ""}`}>${elapsed}</span>${paused && html`<span> · en pause</span>`}<span aria-hidden="true"> · </span><span>${where}</span></div>
      </div>
      <button type="button" class="sa-head-btn r" aria-label="J'ai mal" onClick=${() => setSheet({ kind: "pain" })}><${Icon} name="hand" /><span>J'ai mal</span></button>
    </header>
    <div class="sa-progress" data-toast-below role="progressbar" aria-label=${pw.label} aria-valuemin="0" aria-valuemax="100" aria-valuenow=${Math.round(ratio * 100)} aria-valuetext=${where}><i style=${`width:${ratio * 100}%`}></i></div>
    <div class="scroll" ref=${scrollRef}>
      <div class="sa-body">
        <div class="sa-main">
          ${modeText && html`<div class=${`sa-modeline${plan.modeBy === "reprise" ? " info" : ""}`}><${Icon} name=${plan.modeBy === "reprise" ? "circle-play" : plan.mode === "prudente" ? "shield-alert" : "footprints"} size=${16} /><span>${modeText}</span></div>`}
          ${!steps.length && html`<${Notice} tone="warn" title="Plus rien à faire dans cette séance"
              action=${html`<${Button} icon="flag" onClick=${askFinish}>Terminer la séance<//>`}>
            Les exercices ont été retirés ou la séance n'existe plus dans ton programme. Ce que tu as fait est noté.<//>`}
          ${sp && html`<${StepView} key=${step.key} ...${sp} />`}
          ${allDone && html`<div class="sa-alldone card pad">
            <div class="hstack"><span class="sa-alldone-ico"><${Icon} name="badge-check" /></span>
              <div class="grow"><div class="h3">Tout est fait</div><div class="small sub">Termine la séance pour l'enregistrer.</div></div></div>
          </div>`}
        </div>
        <aside class="sa-aside wide-only" aria-label="Plan de la séance">
          <div class="sa-aside-in">
            <div class="section-head"><h2 class="h3">Plan de la séance</h2></div>
            <${PlanList} steps=${steps} cur=${cur} closed=${closed} onGo=${go} level=${level} />
            <div class="stack mt16" style="--gap:8px">
              <${Button} kind="secondary" block icon="flag" onClick=${askFinish}>Terminer (j'ai fini)<//>
              <${Button} kind="ghost" block icon="circle-pause" onClick=${abandon}>Arrêter là<//>
            </div>
          </div>
        </aside>
      </div>
    </div>
    <div class="sa-dock run">
      <div class="sa-dock-in">
        ${showRest && rest && html`<${RestCard} rest=${rest} left=${left} now=${now} adj=${adj} level=${level}
          last=${last} lastItem=${lastItem} nextText=${nextSetText()} feelLabel=${feelText}
          onAdjust=${(/** @type {number} */ d) => setRestAdj({ at: rest.at, sec: Math.max(-rest.at, adj.sec + d), skipped: false })}
          onSkip=${() => setRestAdj({ at: rest.at, sec: adj.sec, skipped: true })}
          onFeel=${(/** @type {any} */ patch) => last && editSet(last, patch)} />`}
        ${doIt && html`<${Button} size="l" block icon="check" class="sa-do" onClick=${() => doIt.go()}>${doIt.label}<//>`}
        ${allDone
          ? html`<div class="sa-nav">
              <button type="button" class="sa-nav-btn narrow-only" aria-label="Plan de la séance" onClick=${() => setSheet({ kind: "plan" })}><${Icon} name="list" /></button>
              <${Button} size="l" icon="flag" class="grow" onClick=${askFinish}>Terminer la séance<//>
            </div>`
          : steps.length > 0 && html`<div class="sa-nav">
              <button type="button" class="sa-nav-btn" aria-label="Étape précédente" disabled=${cur <= 0} onClick=${() => go(cur - 1)}><${Icon} name="chevron-left" /></button>
              <button type="button" class="sa-nav-plan" onClick=${() => setSheet({ kind: "plan" })} aria-label="Plan de la séance">
                <${Icon} name="list" /><span>Plan<span class="sa-nav-more"> de la séance</span></span>
              </button>
              <button type="button" class=${cx("sa-nav-btn", step && isStepDone(step, closed) && nextIdx >= 0 && "go")} aria-label="Étape suivante"
                disabled=${cur >= steps.length - 1} onClick=${() => go(nextIdx >= 0 ? nextIdx : cur + 1)}><${Icon} name="chevron-right" /></button>
            </div>`}
      </div>
    </div>
    <div class="sr-only" role="status" aria-live="assertive">${announce}</div>
    <${PlanSheet} open=${sheet?.kind === "plan"} onClose=${() => setSheet(null)} steps=${steps} cur=${cur} closed=${closed}
      onGo=${(/** @type {number} */ i) => { setSheet(null); go(i); }} onFinish=${askFinish} onAbandon=${abandon} allDone=${allDone} level=${level} />
    ${sheet?.kind === "replace" && html`<${ReplaceSheet} onClose=${() => setSheet(null)} onPain=${() => setSheet({ kind: "pain" })} item=${sheet.item} me=${me} w=${w} plan=${plan} logId=${log.id} />`}
    ${sheet?.kind === "pain" && html`<${PainSheet} onClose=${() => setSheet(null)} item=${painItem} me=${me} w=${w} plan=${plan} mode=${mode}
      onStop=${sheet.stopping ? stopForPain : undefined} onEnd=${sheet.stopping ? undefined : stopForPain} withdrawn=${sheet.withdrawn} />`}
    ${sheet?.kind === "painres" && html`<${PainResultSheet} onClose=${() => setSheet(null)} result=${sheet.result} note=${sheet.note}
      coach=${mode === "demo" ? w.coach : null} w=${w} session=${plan.name} onEnd=${stopForPain} setsDone=${noted} />`}
    ${sheet?.kind === "stop" && html`<${StopSheet} onClose=${() => setSheet(null)} onPain=${() => setSheet({ kind: "pain", stopping: true })}
      onStopped=${(/** @type {World} */ token, /** @type {string|null} */ _why, /** @type {boolean} */ told) => stopped(token, told)}
      me=${me} w=${w} logId=${log.id} setsDone=${setsDone} warm=${noted > setsDone ? E.warmWord(plan) : null} mode=${mode} />`}
    ${sheet?.kind === "leave" && html`<${LeaveSheet} onClose=${() => setSheet(null)} onKeep=${keep} onCancel=${cancel} />`}
    ${sheet?.kind === "words" && html`<${WordsSheet} onClose=${() => setSheet(null)} w=${w} base=${base} />`}
    ${sheet?.kind === "howto" && html`<${HowToSheet} onClose=${() => setSheet(null)} item=${sheet.item} video=${video(sheet.item)} coach=${coachName} />`}
    ${sheet?.kind === "edit" && html`<${EditSetSheet} onClose=${() => setSheet(null)} s=${sheet.s} item=${sheet.item} level=${level}
      title=${`${exName(sheet.s.exerciseId, sheet.item)} · série ${setRank(log, sheet.s)}`}
      onSave=${(/** @type {any} */ patch) => { if (editSet(sheet.s, patch)) { toast("Série corrigée.", { icon: "check" }); setSheet(null); } else toast("Valeurs refusées : vérifie-les.", { tone: "danger" }); }}
      onDelete=${() => { deleteSet(sheet.s, exName(sheet.s.exerciseId, sheet.item)); setSheet(null); }} />`}
  </div>`;
}

/**
 * Carte de repos du dock : compte à rebours (± 15 s, passer), ou temps écoulé si aucun repos n'est prévu ;
 * ressenti de la série qui vient d'être faite.
 * @param {{ rest: {at:number, sec:number|null, set:number}, left: number, now: number, adj: {sec:number}, level: string,
 *   last: SetLog|null, lastItem: PlanItem|null, nextText: string, feelLabel: string, onAdjust: (d: number) => void, onSkip: () => void,
 *   onFeel: (patch: any) => void }} p
 */
function RestCard({ rest, left, now, adj, level, last, lastItem, nextText, feelLabel, onAdjust, onSkip, onFeel }) {
  const counting = rest.sec !== null;
  const over = counting && left <= 0;
  const total = counting ? Math.max(1, (/** @type {number} */ (rest.sec) + adj.sec) * 1000) : 1;
  const ratio = counting ? Math.max(0, Math.min(1, left / total)) : 0;
  const feelable = !!last && !!lastItem && (last.reps !== undefined || last.sec !== undefined) && lastItem.blockType !== "mobilite";
  return html`<div class=${cx("sa-rest", over && "over", !counting && "free")}>
    <div class="sa-rest-top">
      <div class="sa-rest-t">
        <span class="sa-rest-k">${over ? "C'est reparti" : counting ? "Repos" : "Repos depuis"}</span>
        <span class="sa-rest-v tnum" role="timer" aria-live="off">${over ? "0:00" : clock(counting ? left / 1000 : (now - rest.at) / 1000)}</span>
      </div>
      <div class="sa-rest-acts">
        ${counting && !over && html`
          <button type="button" class="sa-rest-btn" data-rapid aria-label="Retirer 15 secondes" onClick=${() => onAdjust(-15)}>−15 s</button>
          <button type="button" class="sa-rest-btn" data-rapid aria-label="Ajouter 15 secondes" onClick=${() => onAdjust(15)}>+15 s</button>`}
        <button type="button" class="sa-rest-btn strong" onClick=${onSkip}>${over || !counting ? "Masquer" : "Passer"}</button>
      </div>
    </div>
    ${counting && html`<div class="sa-rest-bar" aria-hidden="true"><i style=${`width:${ratio * 100}%`}></i></div>`}
    ${nextText && html`<div class="sa-rest-next small clamp2">${nextText}</div>`}
    ${feelable && last && html`<div class="sa-rest-feel">
      <span class="sa-rest-fk">${feelLabel}</span>
      <${FeelPicker} level=${level} s=${last} onFeel=${onFeel} compact />
    </div>`}
  </div>`;
}

/** Aiguille vers la bonne vue d'étape. @param {StepProps} p */
function StepView(p) {
  if (p.step.kind === "series") return html`<${StepSeries} ...${p} />`;
  if (p.step.kind === "groupe") return html`<${StepGroup} ...${p} />`;
  if (p.step.kind === "emom") return html`<${StepEmom} ...${p} />`;
  if (p.step.kind === "amrap") return html`<${StepAmrap} ...${p} />`;
  if (p.step.kind === "intervalles") return html`<${StepIntervals} ...${p} />`;
  if (p.step.kind === "mobilite") return html`<${StepMobility} ...${p} />`;
  return html`<${StepText} ...${p} />`;
}

/** Consigne du coach. @param {StepProps} p */
function StepText({ step, level, close, goNext, next, run }) {
  const text = step.block.text || "";
  const m = text.match(/^([^:.\n]{3,28})\s*:\s*([\s\S]+)$/);
  const title = step.block.id.startsWith("legere-") ? "Activité douce" : m ? m[1] : "Consigne";
  const body = m && !step.block.id.startsWith("legere-") ? m[2] : text;
  const done = run.closed.includes(step.key);
  return html`<div class="sa-step">
    <h2 class="h1 sa-ex-name">${title}</h2>
    <div class="card pad sa-textcard"><p class="pre wrap-any">${body}</p></div>
    ${done
      ? html`<${StepDone} level=${level} next=${next} goNext=${goNext} text="C'est fait." />`
      : html`<${Button} size="l" block icon="check" class="mt16" onClick=${() => { haptic("ok"); close(); goNext(); }}>C'est fait${next ? ", on continue" : ""}<//>`}
  </div>`;
}

/**
 * En-tête d'exercice : nom, remplacer, consigne, « Comment faire ? » et la démo du coach, cible du moteur et sa raison.
 * Niveau Essentiel (ED-09, ED-31, EQ-04) : ce que l'on fait en une phrase simple, le dessin du geste qui ouvre
 * « Comment faire ? », la cible en mots, et un « ? » qui ouvre les mots du sport.
 * `sets` : séries qui restent sur cet exercice quand d'autres ont été faites avant un remplacement. `knee` : le genou est
 * à ménager ou douloureux ; un exercice en appui sur les genoux dit comment les protéger (NE-13).
 * @param {{ item: PlanItem, level: string, eyebrow: string, onReplace: () => void, prog: any, today: string, letter?: string,
 *   onHowTo?: () => void, onWords?: () => void, video?: string, coach?: string|null, sets?: number, knee?: boolean }} p
 */
export function ExerciseHead({ item, level, eyebrow, onReplace, prog, today, letter, onHowTo, onWords, video, coach, sets, knee }) {
  const ex = getExercise(item.exerciseId);
  const words = level === "essentiel";
  const last = item.target.last && lastText(item.target.last);
  const rest = typeof item.restSec === "number" && item.restSec > 0 ? `Repos ${fmtSec(item.restSec)}` : "";
  const cue = (words && plainOf(item.exerciseId)) || (ex && ex.cue) || "";
  const drawing = words && onHowTo ? drawingOf(item.exerciseId) : null;
  const target = targetText(item, prog, sets, level) || "Selon la consigne";
  // Le « ? » reste collé à la fin de la cible (jamais seul sur sa ligne), avec son nombre : « 20 kg ? », « 35 s ? ».
  const unit = /\d[\d,]* (?:kg|s|m|km|min)$/.exec(target);
  const glue = unit ? unit.index : target.lastIndexOf(" ") + 1;
  return html`<div class="sa-exhead">
    ${eyebrow && html`<div class="eyebrow">${eyebrow}</div>`}
    <div class="sa-ex-row">
      ${letter && html`<span class="sa-letter" aria-hidden="true">${letter}</span>`}
      <h2 class="h1 sa-ex-name grow">${item.name}</h2>
      <button type="button" class="sa-swap" onClick=${onReplace} aria-label=${`Remplacer ${item.name}`}><${Icon} name="repeat" /><span>Remplacer</span></button>
    </div>
    ${item.sub && html`<${SubPill} why=${item.sub.why} />`}
    ${cue && html`<p class="sa-cue">${cue}</p>`}
    ${knee && onKnees(item.exerciseId) && html`<p class="sa-note sa-knee"><${Icon} name="info" size=${16} /><span>${KNEE_PAD}</span></p>`}
    ${drawing && onHowTo && html`<button type="button" class="sa-figbtn" onClick=${onHowTo}>
      <${Figure} drawing=${drawing} name=${item.name} small />
      <span class="sa-figbtn-t"><${Icon} name="circle-help" size=${17} />Comment faire ?</span>
    </button>`}
    ${((onHowTo && !drawing) || video) && html`<div class="sa-exlinks">
      ${onHowTo && !drawing && html`<button type="button" class="sa-link" onClick=${onHowTo}><${Icon} name="circle-help" size=${17} />Comment faire ?</button>`}
      ${video && html`<a class="sa-link" href=${video} target="_blank" rel="noopener noreferrer" aria-label=${`${videoLabel(coach)} (nouvel onglet)`}>
        <${Icon} name="circle-play" size=${17} />${videoLabel(coach)}<${Icon} name="external-link" size=${14} /></a>`}
    </div>`}
    ${item.note && html`<p class="sa-note"><${Icon} name="message-square-text" size=${16} /><span class="wrap-any">${item.note}</span></p>`}
    <div class="sa-target">
      <span class="sa-target-v tnum">${words && onWords
        ? html`${target.slice(0, glue)}<span class="sa-glue">${target.slice(glue)}<button type="button" class="sa-wordsbtn" aria-label="Les mots du sport" onClick=${onWords}><${Icon} name="circle-help" size=${18} /></button></span>`
        : target}</span>
      ${level === "expert" && typeof item.rir === "number" && html`<span class="sa-chip">RIR ${num(item.rir, 0)}</span>`}
      ${item.tempo && html`<span class="sa-chip">Tempo ${item.tempo}</span>`}
      ${rest && !words && html`<span class="sa-chip"><${Icon} name="timer" size=${14} />${rest}</span>`}
    </div>
    ${item.target.why && (!words || item.target.kind === "calibrage" || item.target.say) && html`<p class="sa-why">${item.target.why}</p>`}
    ${last && !words && item.target.last && html`<p class="sa-last">La dernière fois (${fmtDayRel(item.target.last.date, today)}) : <span class="tnum">${last}</span></p>`}
  </div>`;
}

/**
 * Saisie de la série en cours : valeurs proposées par le moteur, un geste pour valider « comme prévu ».
 * Essentiel : les valeurs en mots et un seul bouton ; « Modifier » ouvre la saisie. Premier poids en Essentiel (rien
 * de prévu, EQ-05, ED-11) : des choix visibles « Sans poids · 2 kg · 4 kg · 6 kg · Autre ». Un chiffre étonnant
 * (999 répétitions, 200 kg au lieu de 20) est vérifié avant d'être noté (EQ-22).
 * `setDo` : le bouton « Valider » va dans le dock du bas (ED-30, P2-9), toujours visible, jamais posé sur les choix de
 * poids ; la carte garde les valeurs. Sans `setDo`, il reste dans la carte.
 * @param {{ item: PlanItem, values: {reps?:number, kg?:number, sec?:number, m?:number}, level: string, title: string,
 *   onLog: (v: {reps?:number, kg?:number, sec?:number, m?:number}) => void, compact?: boolean, setDo?: SetDo }} p
 */
export function SetEntry({ item, values, level, title, onLog, compact, setDo }) {
  const confirm = useConfirm();
  const [v, setV] = useState(values);
  // La cible change pendant la saisie (« J'ai mal », série d'avant corrigée) : les valeurs proposées suivent, sauf celles que
  // l'élève a tapées. Le gros bouton valide toujours ce que la carte dit (ELV-04).
  const typed = useRef(false), target = JSON.stringify(values);
  useLayoutEffect(() => { if (!typed.current) setV(values); }, [target]);
  const ex = getExercise(item.exerciseId);
  const words = level === "essentiel";
  const loadable = !!ex && ex.load === "charge";
  const first = words && loadable && item.target.kind === "calibrage" && typeof values.reps === "number";
  const picks = first ? kgPicks(ex) : null;
  // Premier poids sans choix rapides (barre, machine) : la saisie est ouverte d'office.
  const [open, setOpen] = useState(!words || (first && !picks));
  const showKg = typeof values.kg === "number" || loadable;
  // Charge lue dans chaque main (K14) : « 12 kg par haltère ».
  const hand = isPerHand(item.exerciseId || "");
  const step = E.incrementFor(ex || null);
  const changed = JSON.stringify(v) !== JSON.stringify(values);
  const longSec = typeof values.sec === "number" && values.sec >= 300;
  const hasKg = typeof v.kg === "number" && v.kg > 0;
  const missingKg = loadable && !hasKg && typeof v.reps === "number";
  const kgWord = `${words ? "Poids" : "Charge"}${hand ? " par haltère" : ""}`;
  const label = picks ? (hasKg ? `Valider avec ${kgText(/** @type {number} */ (v.kg), hand)}` : "Valider sans poids")
    : changed || missingKg ? `Valider ${words ? setWords(v, hand) : setText(v, hand)}` : "Fait comme prévu";
  /** @param {any} patch */
  const set = patch => { typed.current = true; setV(x => ({ ...x, ...patch })); };
  const go = async () => {
    const odd = oddValues(v, values, hand);
    if (odd && !(await confirm({ title: odd.title, text: odd.text, confirmLabel: "Oui, c'est bien ça", cancelLabel: "Corriger" }))) { setOpen(true); return; }
    onLog(v);
  };
  const goRef = useRef(go);
  goRef.current = go;
  useLayoutEffect(() => {
    if (!setDo) return undefined;
    /** @type {DockDo} */
    const a = { label, go: () => { goRef.current(); } };
    setDo(a);
    return () => setDo(x => (x === a ? null : x));
  }, [label, setDo]);
  return html`<div class=${cx("sa-entry", compact && "compact")}>
    <div class="sa-entry-head">
      <span class="sa-entry-t">${title}</span>
      ${!open && html`<button type="button" class="sa-link" onClick=${() => setOpen(true)}><${Icon} name="pencil" size=${15} />Modifier</button>`}
    </div>
    ${open ? html`<div class="sa-entry-fields">
        ${typeof v.reps === "number" && html`<div class="sa-field"><span class="sa-field-k">Répétitions</span>
          <${NumField} value=${v.reps} onChange=${(/** @type {number} */ x) => set({ reps: Math.round(x) })} step=${1} min=${0} max=${999} unit="rép." label="Répétitions" decimals=${0} /></div>`}
        ${showKg && html`<div class="sa-field"><span class="sa-field-k">${kgWord}</span>
          <${NumField} value=${typeof v.kg === "number" ? v.kg : null} onChange=${(/** @type {number} */ x) => set({ kg: x })} step=${step} min=${0} max=${500} unit="kg" label=${kgWord} decimals=${2} /></div>`}
        ${typeof v.sec === "number" && (longSec
          ? html`<div class="sa-field"><span class="sa-field-k">Durée</span>
              <${NumField} value=${Math.round(v.sec / 60)} onChange=${(/** @type {number} */ x) => set({ sec: Math.round(x) * 60 })} step=${1} min=${0} max=${600} unit="min" label="Durée en minutes" decimals=${0} /></div>`
          : html`<div class="sa-field"><span class="sa-field-k">Durée</span>
              <${NumField} value=${v.sec} onChange=${(/** @type {number} */ x) => set({ sec: Math.round(x) })} step=${5} min=${0} max=${3600} unit="s" label="Durée en secondes" decimals=${0} /></div>`)}
        ${typeof v.m === "number" && html`<div class="sa-field"><span class="sa-field-k">Distance</span>
          <${NumField} value=${v.m} onChange=${(/** @type {number} */ x) => set({ m: Math.round(x) })} step=${v.m >= 1000 ? 100 : 10} min=${0} max=${100000} unit="m" label="Distance en mètres" decimals=${0} /></div>`}
      </div>`
      : html`<div class="sa-entry-big tnum">${words ? setWords({ ...v, kg: picks ? undefined : v.kg }, hand) : setText(v, hand)}</div>`}
    ${picks && html`<div class="sa-kgpick" role="group" aria-label=${kgWord}>
      <${Chip} pressed=${!hasKg} onClick=${() => set({ kg: undefined })}>Sans poids<//>
      ${picks.map(k => html`<${Chip} key=${k} pressed=${v.kg === k} onClick=${() => set({ kg: k })}>${num(k, 0)} kg<//>`)}
      <${Chip} pressed=${hasKg && !picks.includes(/** @type {number} */ (v.kg))} onClick=${() => setOpen(true)}>Autre<//>
    </div>`}
    ${missingKg && !picks && html`<p class="xs muted">${words ? "Note le poids utilisé : il servira pour la prochaine fois." : "Note la charge utilisée : elle servira pour la prochaine fois."}</p>`}
    ${!setDo && html`<${Button} size="l" block icon="check" class="sa-do" onClick=${go}>${label}<//>`}
  </div>`;
}

/**
 * Séries d'un autre exercice sur cette ligne (avant un remplacement) : une ligne grise, qui s'ouvre pour corriger.
 * @param {{ item: PlanItem, before: SetLog[], log: SessionLog, level: string, fresh: string, onEdit: (s: SetLog, item: PlanItem) => void }} p
 */
function BeforeSets({ item, before, log, level, fresh, onEdit }) {
  const [open, setOpen] = useState(false), box = useReveal(open);
  const text = `${item.sub ? "Avant le remplacement" : "Aussi noté"} : ${beforeText(before, id => exName(id, item))}`;
  const several = new Set(before.map(s => s.exerciseId || "")).size > 1;
  return html`<div class="sa-before" ref=${box}>
    <button type="button" class="sa-before-btn" aria-expanded=${String(open)} onClick=${() => setOpen(!open)}>
      <${Icon} name="repeat" size=${16} /><span class="grow">${text}</span><${Icon} name=${open ? "chevron-up" : "chevron-down"} size=${16} />
    </button>
    ${open && html`<div class="sa-sets mt8">${before.map(s => html`<${DoneRow} key=${`${s.itemId}:${s.set}`} s=${s} n=${setRank(log, s)} level=${level}
        label=${several ? `${exName(s.exerciseId, item)} · ${setRank(log, s)}` : `Série ${setRank(log, s)}`} fresh=${fresh === `${s.itemId}:${s.set}`} onEdit=${() => onEdit(s, item)} />`)}</div>`}
  </div>`;
}

/** Nom de l'exercice d'une série (l'ancien, après un remplacement). @param {string|undefined} id @param {PlanItem} item */
const exName = (id, item) => (id && getExercise(id)?.name) || (id && id === item.exerciseId ? item.name : item.sub?.fromName) || item.name;

/** Exercice en séries classiques. @param {StepProps} p */
function StepSeries(p) {
  const { step, level, log, progItem, fresh, logOne, onEdit, onReplace, next, goNext } = p;
  const item = step.items[0];
  // Après un remplacement : seules les séries du nouvel exercice comptent ici, numérotées à partir de 1.
  const { cur: logged, before, planned } = itemSets(log, item);
  const [extra, setExtra] = useState(false);
  const doneAll = logged.length >= planned;
  const entryIdx = logged.length;
  const values = nextValues(item, logged, before.length, p.planMode);
  const pending = [];
  for (let i = entryIdx + 1; i < planned; i++) pending.push(i);
  /** Série à venir : la prescription du moteur, avec la charge réellement utilisée jusque-là. @param {number} i */
  const pendingText = i => { const pv = plannedValues(item, before.length + i); if (typeof values.kg === "number") pv.kg = values.kg; return level === "essentiel" ? setWords(pv) : setText(pv); };
  const doneName = !logged.length && before.length ? exName(before[before.length - 1].exerciseId, item) : item.name;
  return html`<div class="sa-step">
    <${ExerciseHead} item=${item} level=${level} eyebrow="" onReplace=${() => onReplace(item)}
      prog=${progItem(item.itemId)} today=${p.today} onHowTo=${item.exerciseId ? () => p.onHowTo(item) : undefined} onWords=${p.onWords} video=${p.video(item)} coach=${p.coach}
      sets=${before.length ? planned : undefined} knee=${p.knee} />
    ${before.length > 0 && html`<${BeforeSets} item=${item} before=${before} log=${log} level=${level} fresh=${fresh} onEdit=${onEdit} />`}
    <div class="sa-sets" role="list" aria-label="Séries">
      ${logged.map((s, i) => html`<div role="listitem" key=${`${s.itemId}:${s.set}`}><${DoneRow} s=${s} n=${i + 1} level=${level} fresh=${fresh === `${s.itemId}:${s.set}`} onEdit=${() => onEdit(s, item)} /></div>`)}
      ${(!doneAll || extra) && html`<div role="listitem"><${SetEntry} key=${`${item.itemId}:${item.exerciseId}:${entryIdx}:${p.planMode}`} item=${item} values=${values} level=${level}
        title=${entryIdx < planned ? `Série ${entryIdx + 1} sur ${planned}` : `Série ${entryIdx + 1} (en plus)`} setDo=${p.setDo}
        onLog=${(/** @type {any} */ v) => { if (logOne(item, v)) setExtra(false); }} /></div>`}
      ${pending.map(i => html`<div role="listitem" key=${i}><${TodoRow} n=${i + 1} text=${pendingText(i)} words=${level === "essentiel"} /></div>`)}
    </div>
    ${doneAll && !extra && html`<${StepDone} level=${level} next=${next} goNext=${goNext} text=${`${doneName} : fait.`} />`}
    ${doneAll && !extra && !isCareful(p.planMode) && html`<button type="button" class="sa-add" onClick=${() => setExtra(true)}><${Icon} name="plus" />Ajouter une série</button>`}
  </div>`;
}

/** Superset, circuit (et blocs à plusieurs exercices sans chrono) : tour par tour. @param {StepProps} p */
function StepGroup(p) {
  const { step, level, log, progItem, fresh, logOne, onEdit, onReplace, next, goNext, today } = p;
  const pos = groupPosition(step);
  const [showDone, setShowDone] = useState(false), doneBox = useReveal(showDone);
  // Nom du bloc selon le niveau : « Superset », « Circuit », « Chaque minute » (« EMOM » en Expert).
  const head = blockName(step.block, level);
  const restTxt = typeof step.block.restSec === "number" && step.block.restSec > 0 ? `repos ${fmtSec(step.block.restSec)} après chaque tour` : "pas de repos prévu entre les tours";
  const done = pos.item === null;
  const doneSets = step.items.flatMap(it => setsOfItem(log, it.itemId).map(s => ({ s, it })))
    .sort((a, b) => a.s.set - b.s.set || step.items.indexOf(a.it) - step.items.indexOf(b.it));
  // Séries de l'exercice du jour seulement (jamais la charge d'un exercice remplacé).
  const curSets = (/** @type {PlanItem} */ it) => itemSets(log, it);
  return html`<div class="sa-step">
    <div class="eyebrow">${head}</div>
    <h2 class="h1 sa-ex-name">${done ? blockDoneTitle(step.block.type, level, "fait") : `Tour ${pos.round + 1} sur ${pos.rounds}`}</h2>
    <p class="small sub">Enchaîne les exercices dans l'ordre, ${restTxt}.</p>
    <div class="stack mt12" style="--gap:10px">
      ${step.items.map((it, i) => {
        const { cur: logged, before } = curSets(it);
        const isCur = pos.item === it;
        const doneThisRound = !done && it.done > pos.round;
        const letter = String.fromCharCode(65 + i);
        return html`<div key=${it.itemId} class=${cx("card pad sa-gitem", isCur && "cur", doneThisRound && "ok")}>
          ${isCur
            ? html`<${ExerciseHead} item=${it} level=${level} eyebrow="" letter=${letter} onReplace=${() => onReplace(it)} prog=${progItem(it.itemId)} today=${today}
                  onHowTo=${it.exerciseId ? () => p.onHowTo(it) : undefined} onWords=${p.onWords} video=${p.video(it)} coach=${p.coach} knee=${p.knee} />
                <${SetEntry} key=${`${it.itemId}:${it.exerciseId}:${logged.length}:${p.planMode}`} item=${it} values=${nextValues(it, logged, before.length, p.planMode)} level=${level} compact
                  title=${`Tour ${pos.round + 1} sur ${pos.rounds}`} setDo=${p.setDo} onLog=${(/** @type {any} */ v) => logOne(it, v)} />`
            : html`<div class="sa-gline">
                <span class="sa-letter" aria-hidden="true">${letter}</span>
                <span class="grow stack" style="--gap:2px"><span class="strong wrap-any">${it.name}</span>
                  <span class="small muted tnum">${(doneThisRound || done) && logged.length ? `Fait : ${level === "essentiel" ? setWords(logged[logged.length - 1]) : setText(logged[logged.length - 1])}` : doneThisRound || done ? "Fait" : prescText(it, progItem(it.itemId))}</span></span>
                ${doneThisRound || done ? html`<span class="sa-okmark" aria-label="Fait"><${Icon} name="check" stroke=${3} /></span>` : html`<span class="xs muted">Ensuite</span>`}
              </div>`}
        </div>`;
      })}
    </div>
    ${doneSets.length > 0 && html`<div class="mt16" ref=${doneBox}>
      <button type="button" class="sa-link" aria-expanded=${String(showDone)} onClick=${() => setShowDone(!showDone)}>
        <${Icon} name=${showDone ? "chevron-up" : "chevron-down"} size=${16} />${showDone ? "Masquer" : "Voir"} les séries notées (${doneSets.length})</button>
      ${showDone && html`<div class="sa-sets mt8">${doneSets.map(({ s, it }) => html`<${DoneRow} key=${`${s.itemId}:${s.set}`} s=${s} n=${s.set} level=${level}
          label=${`T${s.set} · ${exName(s.exerciseId, it)}`} fresh=${fresh === `${s.itemId}:${s.set}`} onEdit=${() => onEdit(s, it)} />`)}</div>`}
    </div>`}
    ${done && html`<${StepDone} level=${level} next=${next} goNext=${goNext} text=${`${blockDoneTitle(step.block.type, level, "terminé")} : ${pos.rounds} ${pos.rounds > 1 ? "tours" : "tour"}.`} />`}
  </div>`;
}
