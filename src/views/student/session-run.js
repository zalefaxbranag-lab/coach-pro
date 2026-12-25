// @ts-check
/* Séance guidée, pendant : un exercice à la fois, en grand, et un seul bouton en bas, toujours à la même place (« Série
   faite », puis « Suivant : … », puis « Terminer la séance »). « J'ai mal » reste visible ; « exercice 1 sur 3 » ouvre le plan
   (la suite, revenir en arrière, terminer) ; « ⋯ » garde ce qui change la séance (remplacer, passer, arrêter là). Chaque geste
   écrit tout de suite dans le monde. */
import { html, useEffect, useLayoutEffect, useMemo, useRef, useState } from "../../lib/html.js";
import { store, useNow } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { fmtDayRel } from "../../lib/dates.js";
import { cap, num } from "../../lib/format.js";
import * as E from "../../engine/index.js";
import { getExercise, isPerHand, onKnees } from "../../domain/exercises.js";
import { plainOf, drawingOf } from "../../domain/beginner.js";
import { findItem, fmtSec, videoUrlOf } from "../../domain/program.js";
import { Button, Chip, Notice } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { More } from "../../ui/more.js";
import { useReveal } from "../../ui/reveal.js";
import { useToast, useConfirm } from "../../ui/screen.js";
import { linked } from "../../ui/linked.js";
import {
  buildSteps, firstOpenStep, nextStep, isStepDone, stepCounts, stepTitle, groupPosition, restAfter, restLeft, lastSet,
  targetText, prescText, isCareful, nextValues, setText, clock, lastText, isRecord, countRecords,
  itemSets, setRank, beforeText, planChanges, followSet, feelLabel, blockName, blockDoneTitle, finishGate,
  oddValues, setWords, kgText, kgPicks, modeWords, progressWords, prudentWords, avoidZones, KNEE_PAD,
} from "./session-plan.js";
import { NumField, DoneRow, FeelPicker, SubPill, StepDone, useRunLocal, useDock, useSettled, TWICE_MS } from "./session-ui.js";
import { StepEmom, StepAmrap, StepIntervals, StepMobility } from "./session-blocks.js";
import {
  PlanSheet, PlanList, ReplaceSheet, PainSheet, PainResultSheet, EditSetSheet, HowToSheet, StopSheet, LeaveSheet, WordsSheet, Figure, videoLabel,
} from "./session-sheets.js";
import { FinishView } from "./session-end.js";
import { coachReceives } from "./coach-reach.js";
import { takePainReopen } from "./emergency-mistake.js";
import { stopEcho } from "./echo.js";
import { asksCycle } from "./cycle-note.js";
import { CycleSheet } from "./cycle-sheet.js";

/** @typedef {import("../../engine/session.js").TodayPlan} TodayPlan */
/** @typedef {import("../../engine/session.js").PlanItem} PlanItem */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").SessionLog} SessionLog */
/** @typedef {import("../../lib/types.js").SetLog} SetLog */
/** @typedef {import("./session-plan.js").Step} Step */
/** @typedef {import("./session-ui.js").RunLocal} RunLocal */
/**
 * Bouton de l'étape affichée, posé dans le dock du bas (ED-30, P2-9) : « Série faite », « Mobilité faite », « Lancer le chrono ».
 * `ready` : il lance la série d'après (« Reprendre : série 2 »), il n'en note aucune.
 * @typedef {{ label: string, icon: string, disabled: boolean, ready: boolean, go: () => void }} DockDo
 */
/** @typedef {(v: DockDo|null|((prev: DockDo|null) => DockDo|null)) => void} SetDo */

/**
 * Ce que reçoit chaque étape.
 * @typedef {{ step: Step, index: number, count: number, level: string, log: SessionLog, now: number,
 *   progItem: (id: string) => import("../../lib/types.js").Item|null, fresh: string,
 *   logOne: (item: PlanItem, v: {reps?:number, kg?:number, sec?:number, m?:number}, at?: number) => SetLog|null,
 *   logMany: (sets: any[], label: string) => boolean, dropSets: (sets: {itemId: string, set: number}[], label: string) => boolean,
 *   onEdit: (s: SetLog, item: PlanItem) => void, onHowTo: (item: PlanItem) => void, video: (item: PlanItem) => string, coach: string|null,
 *   close: () => void, next: Step|null, goNext: () => void, run: RunLocal, setRun: (fn: (r: RunLocal) => RunLocal) => void,
 *   setAnnounce: (t: string) => void, today: string, doneNow: (itemId: string) => number, setDo: SetDo, planMode: string, knee?: boolean,
 *   resting: boolean, onReady: () => void, again: boolean, novice: boolean, onWords: () => void }} StepProps
 * resting : pendant le repos (`onReady` y met fin) ; again : il vient de finir tout seul ; novice : première série de sa vie dans l'app.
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
 * @param {{ base: string, mode: 'demo'|'suivi'|'solo', me: Client, w: World, plan: TodayPlan,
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
  const coachName = mode !== "solo" && w.coach ? w.coach.firstName : null;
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
  const [sheet, setSheet] = useState(/** @type {() => null|{kind:'plan'}|{kind:'cycle'}|{kind:'pain', stopping?: boolean, withdrawn?: string}|{kind:'replace', item: PlanItem}|{kind:'edit', s: SetLog, item: PlanItem}|{kind:'painres', result: import("./session-sheets.js").PainResult, note: string}|{kind:'howto', item: PlanItem}|{kind:'stop'}|{kind:'leave'}|{kind:'words'}} */ (() => { const said = takePainReopen(log.id); return said ? { kind: "pain", withdrawn: said } : null; }));
  const [finishing, setFinishing] = useState(false);
  const [restAdj, setRestAdj] = useState({ at: 0, sec: 0, skipped: false });
  const [fresh, setFresh] = useState("");
  const [announce, setAnnounce] = useState("");
  // « Valider » de la série en cours : la saisie (dans l'étape) le pose ici, le dock l'affiche.
  const [act, setAct] = useState(/** @type {DockDo|null} */ (null));
  const scrollRef = useRef(/** @type {HTMLDivElement|null} */ (null));
  // Le doigt qui insiste sur « Commencer » ne change pas le premier chiffre arrivé dessous.
  const settled = useSettled();

  // Tout ce qui est noté (échauffement compris) : la séance compte et se garde. Les compteurs, eux, disent les séries de
  // travail, sans l'échauffement ni la mobilité, comme partout (`E.setCounts`, NE-06).
  const noted = (log.sets || []).length;
  const setsDone = plan.setsDone;
  const setsPlanned = Math.max(plan.setsPlanned, setsDone);

  /* Après une série notée, la saisie suivante (valeurs et choix de poids) reste visible au-dessus du repos (rien ne bouge
     si elle l'est déjà) ; plus haute que l'écran, son bas reste visible (les choix de poids) ; « Série faite » est dans le dock. */
  const prevDone = useRef(noted), prevStep = useRef(curKey);
  useEffect(() => {
    const grew = noted > prevDone.current && prevStep.current === curKey; // étape suivante : son nom d'abord, en haut
    prevDone.current = noted;
    prevStep.current = curKey;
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
  }, [noted, curKey]);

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
  // La suite : l'étape d'après à faire ; à défaut, celle qui reste avant (exercice passé, série supprimée : `back`).
  const next = nextStep(steps, cur, closed), nextIdx = next.back ? -1 : next.index;
  // D'elle-même, la séance n'avance que vers l'avant : revenir à ce qui reste se propose, dans le dock.
  const goNext = () => { if (nextIdx >= 0) go(nextIdx); };
  /** Quitter en gardant la séance : « En cours · Reprendre ta séance » le dit sur Aujourd'hui, « En cours » dans Séances ; un message le
   * redirait par-dessus. Demain, elle se range ou se complète (carte « Séance pas terminée »). */
  const keep = () => { setSheet(null); nav.back(base); };
  // Rien de noté (séance lancée par erreur, ED-20) : continuer, ou partir ; la séance reste à faire.
  const quit = () => { if (noted) keep(); else setSheet({ kind: "leave" }); };
  /** Annuler une séance où rien n'est noté : elle ne compte pas, la séance prévue reste à faire (annulable). */
  const cancel = () => {
    const t = Date.now();
    const token = store.update("Séance annulée", x => E.abandonSession(x, { clientId: me.id, logId: log.id }, t));
    if (!token) { toast("Impossible d'annuler la séance.", { tone: "danger" }); return; }
    setSheet(null);
    nav.go(base, { replace: true });
    toast("Ta séance reste à faire.", { action: { label: "Reprendre", onClick: () => {
      if (store.revert(token)) nav.go(`${base}/seance/aujourdhui`);
      else toast("Impossible de la reprendre : quelque chose a changé depuis.", { tone: "danger" });
    } } });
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
  /** @param {boolean} [sure] ce qui reste vient d'être dit, juste au-dessus du bouton : on ne le redemande pas */
  const askFinish = async sure => {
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
    if (sure !== true && (missing > 0 || moves > 0) && !(await confirm({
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
  const over = !!step && isStepDone(step, closed);
  // Le repos se lit là où il sert : sur un exercice, ou un bloc au chrono pas encore lancé.
  const showRest = !!rest && !adj.skipped && !allDone && !blockClock && !!step && step.kind !== "mobilite" && step.kind !== "texte"
    && !(over && next.back) && (rest.sec === null ? now - rest.at < 8 * 60000 : left > 0);
  // Pendant le repos, une seule chose à faire : souffler (EL1-05). La série d'après s'annonce, sans rien à régler, et le gros bouton la lance.
  const resting = showRest && !!step && (step.kind === "series" || step.kind === "groupe");
  /** Fini tout seul, à l'instant : l'écran le dit (un iPhone ne vibre pas). */
  const again = !!rest && !adj.skipped && rest.sec !== null && rest.stepIndex === cur && left <= 0 && left > -15000;
  const endRest = () => { if (rest) setRestAdj({ at: rest.at, sec: adj.sec, skipped: true }); };
  // « Reprendre : série 2 » vient de devenir « Série faite » sans qu'on y touche : le doigt déjà parti ne note pas une série.
  const restedOn = useRef(""), flipped = useRef(0);
  if (!resting && rest && left <= 0 && !adj.skipped && step && restedOn.current === step.key) flipped.current = Date.now();
  restedOn.current = resting && step ? step.key : "";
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
    const then = next.index >= 0 ? `${next.back ? "Il te reste" : "Ensuite"} : ${stepTitle(steps[next.index], level)}.` : "";
    if (step.kind === "series") {
      const it = step.items[0];
      const { cur: logged, before, planned } = itemSets(log, it);
      // Essentiel : en mots (« 10 répétitions à 4 kg »), comme les séries notées.
      const said = level === "essentiel" ? setWords : setText;
      if (logged.length < planned) return `Série ${logged.length + 1} : ${said(nextValues(it, logged, before.length, plan.mode), isPerHand(it.exerciseId || ""))}.`;
      return then;
    }
    if (step.kind === "groupe") {
      const p = groupPosition(step);
      return p.item ? `Tour ${p.round + 1} : ${p.item.name}.` : then;
    }
    return isStepDone(step, closed) ? then : "";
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

  const painItem = step && step.items.length ? (step.kind === "groupe" ? groupPosition(step).item || step.items[0] : step.items.find(i => i.done < i.sets.length) || step.items[0]) : null;
  /** L'exercice affiché, celui que « Remplacer » change. */
  const shown = step && (step.kind === "series" || step.kind === "groupe") && !isStepDone(step, closed) ? painItem : null;
  /** @param {PlanItem} item */
  const howTo = item => setSheet({ kind: "howto", item });
  /** @type {StepProps|null} */
  const sp = step ? {
    step, index: cur, count: steps.length, level, log, now, progItem, fresh, logOne, logMany, dropSets,
    onEdit: (s, item) => setSheet({ kind: "edit", s, item }), onHowTo: howTo, video, coach: coachName,
    close: () => closeStep(step.key), next: nextIdx >= 0 ? steps[nextIdx] : null, goNext, run, setRun, setAnnounce, today: plan.date,
    onWords: () => setSheet({ kind: "words" }), doneNow: itemId => { const l = logIn(store.get(), me.id, log.id); return l ? setsOfItem(l, itemId).length : 0; }, setDo: setAct,
    planMode: plan.mode, knee: avoidZones(me, plan).includes("genou"), resting, onReady: endRest, again,
    novice: level === "essentiel" && !setsDone && !E.sessionList(E.daysOf(w, me.id), 60).some(s => s.log && s.log.id !== log.id && s.sets > 0),
  } : null;
  // Temps actif (EQ-17) : après 20 min sans rien noter, le chrono s'arrête (pause) ; un bloc minuté en cours compte.
  const idle = now - E.lastActivity(log);
  const paused = !blockClock && idle > E.PAUSE_MS;
  const elapsed = clock(E.activeMs(log, now, blockClock ? undefined : E.PAUSE_MS) / 1000);
  // Un seul compteur à l'écran (P2-5) : l'exercice à l'écran sur le nombre d'exercices (« exercice 2 sur 5 »), « mobilité »
  // ou « échauffement » tant que l'étape en est (EN-07, NE-07) ; « Série 2 sur 4 » se lit au-dessus du grand chiffre. La
  // barre avance à chaque série.
  const pos = {
    ...(step ? { warmup: E.isWarmBlock(step.block.type) || !!step.block.warmup || step.block.id.startsWith("express-") } : {}),
    ...(step && step.kind === "series" && step.items[0] ? { at: step.items[0].itemId } : {}),
    laps: !!step && step.kind === "amrap", part: E.timePart(plan, now),
  };
  const where = progressWords(plan, setsDone, true, pos).text, bar = progressWords(plan, setsDone, false, pos);
  const ratio = Math.max(0, Math.min(1, bar.value));
  const modeText = modeWords(plan);
  // Un seul bouton plein, toujours à la même place, dans tous les états de la séance (EL1-01) : ce que l'étape demande, puis la
  // suite, puis ce qui reste avant (« Il te reste : … »), puis la fin. Jamais un écran sans bouton.
  const press = () => { if (act && (act.ready || Date.now() - flipped.current >= TWICE_MS)) act.go(); };
  const finish = (/** @type {'primary'|'ghost'} */ kind) => html`<${Button} kind=${kind} size=${kind === "primary" ? "l" : "m"} block icon="flag" onClick=${() => askFinish(next.left === 1)}>Terminer la séance<//>`;
  const main = act ? html`<${Button} size="l" block icon=${act.icon} class=${act.ready ? "sa-ready" : "sa-do"} disabled=${act.disabled} onClick=${press}>${act.label}<//>`
    : nextIdx >= 0 ? html`<${Button} size="l" block iconRight="arrow-right" class="sa-next" onClick=${goNext}><span class="clamp2">Suivant : ${stepTitle(steps[nextIdx], level)}</span><//>`
      : next.back ? html`<p class="sa-left" role="status">Il te reste : <b>${stepTitle(steps[next.index], level)}</b>${next.left > 1 ? `, et ${next.left - 1} ${next.left > 2 ? "autres" : "autre"} après` : ""}</p>
          <${Button} size="l" block iconRight="arrow-right" class="sa-next" onClick=${() => { endRest(); go(next.index); }}>Le faire<//>${finish("ghost")}`
        : finish("primary");
  const counting = showRest && !!rest && rest.sec !== null && level !== "essentiel";
  const warmName = step && step.kind === "mobilite" ? (step.block.warmup ? "l'échauffement" : "la mobilité") : "";
  // « ⋯ » : ce qui change la séance. Le plan (la suite, revenir en arrière, « Terminer (j'ai fini) ») s'ouvre en touchant « exercice 1 sur 3 »,
  // et « Les mots du sport » à côté du mot « Série ».
  const more = [
    shown && { icon: "repeat", label: `Remplacer ${shown.name}`, sub: "Machine prise, trop dur, pas le matériel", onClick: () => setSheet({ kind: "replace", item: shown }) },
    warmName && !over ? { icon: "arrow-right", label: `Passer ${warmName}`, onClick: () => { closeStep(/** @type {Step} */ (step).key); goNext(); } }
      : !over && next.index >= 0 && { icon: "arrow-right", label: shown && step && step.kind === "series" ? "Passer cet exercice" : "Passer à la suite", sub: "Tu pourras y revenir", onClick: () => go(next.index) },
    counting && rest && { icon: "timer", label: "15 secondes de repos en plus", onClick: () => setRestAdj({ at: rest.at, sec: adj.sec + 15, skipped: false }) },
    asksCycle(me) && { icon: "droplet", label: "Mon cycle me gêne", sub: "Le reste de la séance s'allège", onClick: () => setSheet({ kind: "cycle" }) },
    { icon: "circle-pause", label: "Arrêter là", sub: "Ce que tu as fait reste noté", onClick: abandon },
  ];

  return html`<div class="sa-run" onClickCapture=${(/** @type {MouseEvent} */ e) => { if (!settled()) stopEcho(e); }}>
    <header class="sa-head">
      <button type="button" class="sa-head-btn" aria-label="Quitter" onClick=${quit}><${Icon} name="chevron-left" /></button>
      <div class="sa-head-mid">
        <h1 class="sa-head-title clamp1">${nameOut && step ? (step.kind === "series" ? step.items[0].name : stepTitle(step, level)) : `${plan.name || "Séance"}${plan.short ? " · courte" : ""}`}</h1>
        <div class="sa-head-sub tnum" data-sets=${`${setsDone}/${setsPlanned}`}><span class="sa-head-time"><span role="timer" aria-label=${`Temps actif : ${elapsed}${paused ? ", en pause" : ""}`}>${elapsed}</span>${paused && html`<span>· en pause</span>`}<span aria-hidden="true">·</span></span>${steps.length
          ? html`<button type="button" class="sa-head-where" aria-haspopup="dialog" aria-label=${`Plan de la séance : ${where}`} onClick=${() => setSheet({ kind: "plan" })}><span>${where}</span><${Icon} name="chevron-down" size=${14} stroke=${2.6} /></button>`
          : html`<span>${where}</span>`}</div>
      </div>
      <div class="sa-head-right">
        <button type="button" class="sa-head-btn r" aria-label="J'ai mal" onClick=${() => setSheet({ kind: "pain" })}><${Icon} name="hand" /><span>J'ai mal</span></button>
        <${More} title=${plan.name || "Séance"} items=${more} />
      </div>
    </header>
    <div class="sa-progress" data-toast-below role="progressbar" aria-label=${bar.label} aria-valuemin="0" aria-valuemax="100" aria-valuenow=${Math.round(ratio * 100)} aria-valuetext=${where}><i style=${`width:${ratio * 100}%`}></i></div>
    <div class="scroll" ref=${scrollRef}>
      <div class="sa-body">
        <div class="sa-main">
          ${modeText && html`<div class=${`sa-modeline${plan.modeBy === "reprise" ? " info" : plan.modeBy === "cycle" ? " rose" : ""}`}><${Icon} name=${plan.modeBy === "reprise" ? "circle-play" : plan.modeBy === "cycle" && plan.mode === "prudente" ? "wand-sparkles" : plan.mode === "prudente" ? "shield-alert" : "footprints"} size=${16} /><span>${modeText}</span></div>`}
          ${!steps.length && html`<${Notice} tone="warn" title="Plus rien à faire dans cette séance">
            Les exercices ont été retirés ou la séance n'existe plus dans ton programme. Ce que tu as fait est noté.<//>`}
          ${sp && html`<${StepView} key=${step.key} ...${sp} />`}
        </div>
        <aside class="sa-aside wide-only" aria-label="Plan de la séance">
          <div class="sa-aside-in">
            <div class="section-head"><h2 class="h3">Plan de la séance</h2></div>
            <${PlanList} steps=${steps} cur=${cur} closed=${closed} onGo=${go} level=${level} />
            <div class="stack mt16" style="--gap:8px">
              <${Button} kind="secondary" block icon="flag" onClick=${() => askFinish()}>Terminer (j'ai fini)<//>
              <${Button} kind="ghost" block icon="circle-pause" onClick=${abandon}>Arrêter là<//>
            </div>
          </div>
        </aside>
      </div>
    </div>
    <div class="sa-dock run">
      <div class="sa-dock-in">
        ${showRest && rest && html`<${RestCard} rest=${rest} left=${left} now=${now} adj=${adj} level=${level}
          last=${last} lastItem=${lastItem} feelLabel=${feelText}
          onFeel=${(/** @type {any} */ patch) => last && editSet(last, patch)} />`}
        ${main}
      </div>
    </div>
    <div class="sr-only" role="status" aria-live="assertive">${announce}</div>
    <${PlanSheet} open=${sheet?.kind === "plan"} onClose=${() => setSheet(null)} steps=${steps} cur=${cur} closed=${closed}
      onGo=${(/** @type {number} */ i) => { setSheet(null); go(i); }} onFinish=${() => askFinish()} onAbandon=${abandon} allDone=${allDone} level=${level} />
    ${sheet?.kind === "replace" && html`<${ReplaceSheet} onClose=${() => setSheet(null)} onPain=${() => setSheet({ kind: "pain" })} item=${sheet.item} me=${me} w=${w} plan=${plan} logId=${log.id} />`}
    ${sheet?.kind === "pain" && html`<${PainSheet} onClose=${() => setSheet(null)} item=${painItem} me=${me} w=${w} plan=${plan} mode=${mode}
      onStop=${sheet.stopping ? stopForPain : undefined} onEnd=${sheet.stopping ? undefined : stopForPain} withdrawn=${sheet.withdrawn} />`}
    ${sheet?.kind === "painres" && html`<${PainResultSheet} onClose=${() => setSheet(null)} result=${sheet.result} note=${sheet.note}
      coach=${mode !== "solo" ? w.coach : null} w=${w} session=${plan.name} onEnd=${stopForPain} setsDone=${noted} />`}
    ${sheet?.kind === "stop" && html`<${StopSheet} onClose=${() => setSheet(null)} onPain=${() => setSheet({ kind: "pain", stopping: true })}
      onStopped=${(/** @type {World} */ token, /** @type {string|null} */ _why, /** @type {boolean} */ told) => stopped(token, told)}
      me=${me} w=${w} logId=${log.id} setsDone=${setsDone} warm=${noted > setsDone ? E.warmWord(plan) : null} mode=${mode} />`}
    ${sheet?.kind === "leave" && html`<${LeaveSheet} onClose=${() => setSheet(null)} onLeave=${cancel} />`}
    ${sheet?.kind === "cycle" && html`<${CycleSheet} onClose=${() => setSheet(null)} me=${me} plan=${plan} itemId=${step && step.items[0] ? step.items[0].itemId : undefined} />`}
    ${sheet?.kind === "words" && html`<${WordsSheet} onClose=${() => setSheet(null)} w=${w} base=${base} />`}
    ${sheet?.kind === "howto" && html`<${HowToSheet} onClose=${() => setSheet(null)} item=${sheet.item} video=${video(sheet.item)} coach=${coachName}
      why=${aimLines(sheet.item, { prog: progItem(sheet.item.itemId), level, today: plan.date })} />`}
    ${sheet?.kind === "edit" && html`<${EditSetSheet} onClose=${() => setSheet(null)} s=${sheet.s} item=${sheet.item} level=${level}
      title=${`${exName(sheet.s.exerciseId, sheet.item)} · série ${setRank(log, sheet.s)}`}
      onSave=${(/** @type {any} */ patch) => { if (editSet(sheet.s, patch)) { toast("Série corrigée.", { icon: "check" }); setSheet(null); } else toast("Valeurs refusées : vérifie-les.", { tone: "danger" }); }}
      onDelete=${() => { deleteSet(sheet.s, exName(sheet.s.exerciseId, sheet.item)); setSheet(null); }} />`}
  </div>`;
}

/**
 * Repos, au-dessus du bouton qui y met fin : le temps qui reste (ou le temps écoulé si aucun repos n'est prévu), et le ressenti de la
 * série qui vient d'être faite. Rien d'autre (EL1-05).
 * @param {{ rest: {at:number, sec:number|null, set:number}, left: number, now: number, adj: {sec:number}, level: string,
 *   last: SetLog|null, lastItem: PlanItem|null, feelLabel: string, onFeel: (patch: any) => void }} p
 */
function RestCard({ rest, left, now, adj, level, last, lastItem, feelLabel, onFeel }) {
  const counting = rest.sec !== null;
  const total = counting ? Math.max(1, (/** @type {number} */ (rest.sec) + adj.sec) * 1000) : 1;
  const ratio = counting ? Math.max(0, Math.min(1, left / total)) : 0;
  const feelable = !!last && !!lastItem && (last.reps !== undefined || last.sec !== undefined) && lastItem.blockType !== "mobilite";
  return html`<div class="sa-rest">
    <div class="sa-rest-t">
      <span class="sa-rest-k">${counting ? "Repos" : "Repos depuis"}</span>
      <span class="sa-rest-v tnum" role="timer" aria-live="off">${clock(counting ? left / 1000 : (now - rest.at) / 1000)}</span>
    </div>
    ${counting && html`<div class="sa-rest-bar" aria-hidden="true"><i style=${`width:${ratio * 100}%`}></i></div>`}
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
function StepText({ step, close, goNext, run, setDo }) {
  const text = step.block.text || "";
  const m = text.match(/^(?!https?:)([^:.\n]{3,28})\s*:\s*([\s\S]+)$/i); // « Mobilité : … », pas « https://… »
  const title = step.block.id.startsWith("legere-") ? "Activité douce" : m ? m[1] : "Consigne";
  const body = m && !step.block.id.startsWith("legere-") ? m[2] : text;
  const done = run.closed.includes(step.key);
  useDock(setDo, done ? "" : "C'est fait", () => { haptic("ok"); close(); goNext(); });
  return html`<div class="sa-step">
    <h2 class="h1 sa-ex-name">${title}</h2>
    <div class="card pad sa-textcard"><p class="pre wrap-any">${linked(body)}</p></div>
    ${done && html`<${StepDone} text="C'est fait." />`}
  </div>`;
}

/**
 * Ce qu'on vise aujourd'hui, dans la fiche « Comment faire ? » : la cible, le repos, la raison du moteur et la dernière fois.
 * @param {PlanItem} item @param {{ prog: any, level: string, today: string }} o @returns {string[]}
 */
export function aimLines(item, { prog, level, today }) {
  const rest = typeof item.restSec === "number" && item.restSec > 0 ? `repos ${fmtSec(item.restSec)}` : "";
  const last = item.target.last && lastText(item.target.last);
  return [
    [targetText(item, prog, undefined, level) || "Selon la consigne", item.tempo ? `tempo ${item.tempo}` : "", typeof item.rir === "number" && level === "expert" ? `RIR ${num(item.rir, 0)}` : "", rest].filter(Boolean).join(", ") + ".",
    item.target.why || "",
    last && item.target.last ? `La dernière fois (${fmtDayRel(item.target.last.date, today)}) : ${last}.` : "",
  ].filter(Boolean);
}

/** La raison d'un chiffre se dit à l'écran quand elle apprend quelque chose : premier poids à choisir, charge qui monte ou redescend, gardée
 *  après une douleur. Sinon, elle est dans « Comment faire ? ». @param {PlanItem} item @param {string} level */
const aimSaid = (item, level) => {
  const t = item.target;
  const news = t.kind === "calibrage" || t.say || (level !== "essentiel" && (t.increase || t.held || t.kind === "baisse" || t.kind === "reprise"));
  return news && t.why ? t.why : "";
};

/**
 * En-tête d'exercice : son nom, ce que l'on fait en une phrase simple et le dessin du geste (Essentiel, ED-09, ED-31, EQ-04), « Comment
 * faire ? », le mot du coach. `knee` : le genou est à ménager ou douloureux ; un exercice en appui sur les genoux dit comment les protéger (NE-13).
 * @param {{ item: PlanItem, level: string, letter?: string, onHowTo: () => void, video?: string, coach?: string|null, knee?: boolean }} p
 */
export function ExerciseHead({ item, level, letter, onHowTo, video, coach, knee }) {
  const words = level === "essentiel";
  const cue = words ? plainOf(item.exerciseId) || (getExercise(item.exerciseId)?.cue || "") : "";
  const drawing = drawingOf(item.exerciseId);
  return html`<div class="sa-exhead">
    <div class="sa-ex-row">
      ${letter && html`<span class="sa-letter" aria-hidden="true">${letter}</span>`}
      <h2 class="h1 sa-ex-name grow">${item.name}</h2>
    </div>
    ${item.sub && html`<${SubPill} why=${item.sub.why} />`}
    ${cue && html`<p class="sa-cue">${cue}</p>`}
    ${knee && onKnees(item.exerciseId) && html`<p class="sa-note sa-knee"><${Icon} name="info" size=${16} /><span>${KNEE_PAD}</span></p>`}
    ${drawing && html`<button type="button" class="sa-figbtn" aria-label=${`Comment faire : ${item.name}`} onClick=${onHowTo}>
      <${Figure} drawing=${drawing} name=${item.name} small />
      <span class="sa-figbtn-t">Comment faire ?</span><${Icon} name="chevron-right" size=${18} class="chev" />
    </button>`}
    ${(!drawing || video) && html`<div class="sa-exlinks">
      ${!drawing && html`<button type="button" class="sa-link" onClick=${onHowTo}><${Icon} name="circle-help" size=${17} />Comment faire ?</button>`}
      ${video && html`<a class="sa-link" href=${video} target="_blank" rel="noopener noreferrer" aria-label=${`${videoLabel(coach)} (nouvel onglet)`}>
        <${Icon} name="circle-play" size=${17} />${videoLabel(coach)}<${Icon} name="external-link" size=${14} /></a>`}
    </div>`}
    ${item.note && html`<p class="sa-note"><${Icon} name="message-square-text" size=${16} /><span class="wrap-any">${linked(item.note)}</span></p>`}
  </div>`;
}

/** « Ensuite : série 2 sur 3 » pendant le repos, « C'est reparti : série 2 » quand il vient de finir. @param {StepProps} p @param {string} t @param {string} of */
const restTitle = (p, t, of) => (p.resting ? `Ensuite : ${t}${of}` : p.again ? `C'est reparti : ${t}` : `${cap(t)}${of}`);

/**
 * « Série » et « répétition », en une phrase, là où une débutante les rencontre : sur sa toute première série, une fois (EL1-12).
 * @param {{reps?:number, sec?:number, m?:number}} v
 */
export const noviceWords = v => (typeof v.reps === "number" && v.reps > 1 ? `Fais le mouvement ${v.reps} fois de suite : ${v.reps} répétitions, c'est une série.`
  : `${typeof v.sec === "number" ? `Tiens ${v.sec > 119 ? fmtSec(v.sec) : `${v.sec} secondes`}` : "Fais-le une fois"} : c'est une série.`);

/** Les séries de l'exercice, en points : faites, celle-ci, à venir. @param {{ at: number, of: number }} p */
const Dots = ({ at, of }) => (of > 1 && of <= 10 ? html`<span class="sa-dots" aria-hidden="true">${Array.from({ length: of }, (_, i) => html`<i key=${i} class=${i < at ? "ok" : i === at ? "cur" : ""}></i>`)}</span>` : null);

/**
 * La série en cours, en grand : les valeurs proposées par le moteur, un geste pour la noter : toujours « Série faite », dans le dock
 * (EL1-04) ; la carte dit ce qui sera noté. Essentiel : les valeurs en mots ; « Modifier » ouvre la saisie. Premier poids en Essentiel
 * (rien de prévu, EQ-05, ED-11) : des choix visibles « Sans poids · 2 kg · 4 kg · 6 kg · Autre », une fois ; les séries d'après le
 * reprennent. Un chiffre étonnant (999 répétitions, 200 kg au lieu de 20) est vérifié avant d'être noté (EQ-22). Sans `setDo`, le bouton
 * reste dans la carte.
 * Pendant le repos (`ready` : le nom du bouton qui y met fin), elle annonce la série d'après, sans rien à régler (EL1-05) ; hors
 * Essentiel, « Modifier » reste : la charge se règle en soufflant.
 * @param {{ item: PlanItem, values: {reps?:number, kg?:number, sec?:number, m?:number}, level: string, title: string,
 *   onLog: (v: {reps?:number, kg?:number, sec?:number, m?:number}) => void, at?: number, of?: number, setDo?: SetDo,
 *   ready?: string, onReady?: () => void, novice?: boolean, onWords?: () => void }} p  onWords : « Les mots du sport », à côté de « Série 1 sur 3 »
 */
export function SetEntry({ item, values, level, title, onLog, at = 0, of = 0, setDo, ready = "", onReady = () => {}, novice = false, onWords }) {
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
  const small = first ? kgPicks(ex) : null, picks = at ? null : small;
  // Premier poids sans choix rapides (barre, machine) : la saisie est ouverte d'office.
  const [open, setOpen] = useState(!words || (first && !at && !small));
  // Le repos se réveille sur la carte calme ; un réglage commencé en soufflant reste ouvert.
  const [early, setEarly] = useState(false), calm = !!ready && !early;
  const showKg = typeof values.kg === "number" || loadable;
  // Charge lue dans chaque main (K14) : « 12 kg par haltère ».
  const hand = isPerHand(item.exerciseId || "");
  const step = E.incrementFor(ex || null);
  const longSec = typeof values.sec === "number" && values.sec >= 300;
  const hasKg = typeof v.kg === "number" && v.kg > 0;
  const missingKg = loadable && !hasKg && typeof v.reps === "number";
  const kgWord = `${words ? "Poids" : "Charge"}${hand ? " par haltère" : ""}`;
  /** @param {any} patch */
  const set = patch => { typed.current = true; setV(x => ({ ...x, ...patch })); };
  const go = async () => {
    const odd = oddValues(v, values, hand);
    if (odd && !(await confirm({ title: odd.title, text: odd.text, confirmLabel: "Oui, c'est bien ça", cancelLabel: "Corriger" }))) { setOpen(true); return; }
    onLog(v);
  };
  useDock(setDo, ready || "Série faite", ready ? onReady : go, ready ? { icon: "play", ready: true } : undefined);
  const said = first && at ? "" : aimSaid(item, level);
  const chips = [item.tempo ? `Tempo ${item.tempo}` : "", level === "expert" && typeof item.rir === "number" ? `RIR ${num(item.rir, 0)}` : ""].filter(Boolean);
  const many = (/** @type {number|null|undefined} */ n, /** @type {string} */ word) => (typeof n === "number" && n < 2 ? word : `${word}s`);
  return html`<div class="sa-entry">
    <div class="sa-entry-head">
      <span class="sa-entry-t">${title}</span>${words && !calm && onWords && html`<button type="button" class="sa-link sa-entry-words" aria-label="Les mots du sport" aria-haspopup="dialog" onClick=${onWords}><${Icon} name="circle-help" size=${18} /></button>`}<${Dots} at=${at} of=${of} />
      ${(calm ? !words : !open) && html`<button type="button" class="sa-link sa-entry-edit" onClick=${() => { setOpen(true); setEarly(true); }}><${Icon} name="pencil" size=${15} />Modifier</button>`}
    </div>
    ${open && !calm ? html`<div class="sa-entry-fields">
        ${typeof v.reps === "number" && html`<${NumField} big value=${v.reps} onChange=${(/** @type {number} */ x) => set({ reps: Math.round(x) })} step=${1} min=${0} max=${999} unit="rép." unitText=${many(v.reps, "répétition")} label="Répétitions" decimals=${0} />`}
        ${showKg && html`<${NumField} big value=${typeof v.kg === "number" ? v.kg : null} onChange=${(/** @type {number} */ x) => set({ kg: x })} step=${step} min=${0} max=${500} unit="kg" unitText=${hand ? "kg par haltère" : "kg"} label=${kgWord} decimals=${2} placeholder="?" />`}
        ${typeof v.sec === "number" && (longSec
          ? html`<${NumField} big value=${Math.round(v.sec / 60)} onChange=${(/** @type {number} */ x) => set({ sec: Math.round(x) * 60 })} step=${1} min=${0} max=${600} unit="min" unitText=${many(Math.round(v.sec / 60), "minute")} label="Durée en minutes" decimals=${0} />`
          : html`<${NumField} big value=${v.sec} onChange=${(/** @type {number} */ x) => set({ sec: Math.round(x) })} step=${5} min=${0} max=${3600} unit="s" unitText=${many(v.sec, "seconde")} label="Durée en secondes" decimals=${0} />`)}
        ${typeof v.m === "number" && html`<${NumField} big value=${v.m} onChange=${(/** @type {number} */ x) => set({ m: Math.round(x) })} step=${v.m >= 1000 ? 100 : 10} min=${0} max=${100000} unit="m" unitText=${many(v.m, "mètre")} label="Distance en mètres" decimals=${0} />`}
      </div>`
      : html`<div class="sa-entry-big tnum">${words ? setWords({ ...v, kg: picks && !calm ? undefined : v.kg }, hand) : setText(v, hand)}</div>`}
    ${novice && !calm && html`<p class="sa-entry-say sa-entry-novice">${noviceWords(values)}</p>`}
    ${picks && !calm && html`<div class="sa-kgpick" role="group" aria-label=${kgWord}>
      <${Chip} pressed=${!hasKg} onClick=${() => set({ kg: undefined })}>Sans poids<//>
      ${picks.map(k => html`<${Chip} key=${k} pressed=${v.kg === k} onClick=${() => set({ kg: k })}>${num(k, 0)} kg<//>`)}
      <${Chip} pressed=${hasKg && !picks.includes(/** @type {number} */ (v.kg))} onClick=${() => setOpen(true)}>Autre<//>
    </div>`}
    ${chips.length > 0 && !calm && html`<div class="sa-entry-chips">${chips.map(c => html`<span class="sa-chip" key=${c}>${c}</span>`)}</div>`}
    ${calm ? null : said ? html`<p class="sa-entry-say">${said}</p>`
      : missingKg && !small && html`<p class="sa-entry-say">${words ? "Note le poids utilisé : il servira pour la prochaine fois." : "Note la charge utilisée : elle servira pour la prochaine fois."}</p>`}
    ${!setDo && html`<${Button} size="l" block icon="check" class="sa-do" onClick=${go}>Série faite<//>`}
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

/** Exercice en séries classiques : la série à faire en grand, les séries faites dessous. @param {StepProps} p */
function StepSeries(p) {
  const { step, level, log, fresh, logOne, onEdit } = p;
  const item = step.items[0];
  // Après un remplacement : seules les séries du nouvel exercice comptent ici, numérotées à partir de 1.
  const { cur: logged, before, planned } = itemSets(log, item);
  const [extra, setExtra] = useState(false);
  const doneAll = logged.length >= planned, at = logged.length;
  const doneName = !logged.length && before.length ? exName(before[before.length - 1].exerciseId, item) : item.name;
  return html`<div class="sa-step">
    <${ExerciseHead} item=${item} level=${level} onHowTo=${() => p.onHowTo(item)} video=${p.video(item)} coach=${p.coach} knee=${p.knee} />
    ${!doneAll || extra ? html`<${SetEntry} key=${`${item.itemId}:${item.exerciseId}:${at}:${p.planMode}`} item=${item} values=${nextValues(item, logged, before.length, p.planMode)} level=${level}
        title=${restTitle(p, `série ${at + 1}`, at < planned ? ` sur ${planned}` : " (en plus)")} at=${at} of=${planned} setDo=${p.setDo}
        ready=${p.resting ? `${at ? "Reprendre" : "Commencer"} : série ${at + 1}` : ""} onReady=${p.onReady} novice=${p.novice} onWords=${p.onWords}
        onLog=${(/** @type {any} */ v) => { if (logOne(item, v)) setExtra(false); }} />`
      : html`<${StepDone} text=${`${doneName} : fait`} />`}
    ${logged.length > 0 && html`<div class="sa-sets" role="list" aria-label="Séries faites">
      ${logged.map((s, i) => html`<div role="listitem" key=${`${s.itemId}:${s.set}`}><${DoneRow} s=${s} n=${i + 1} level=${level} fresh=${fresh === `${s.itemId}:${s.set}`} onEdit=${() => onEdit(s, item)} /></div>`)}
    </div>`}
    ${before.length > 0 && html`<${BeforeSets} item=${item} before=${before} log=${log} level=${level} fresh=${fresh} onEdit=${onEdit} />`}
    ${doneAll && !isCareful(p.planMode) && html`<button type="button" class="sa-add" onClick=${() => setExtra(!extra)}><${Icon} name=${extra ? "x" : "plus"} />${extra ? "Pas de série en plus" : "Ajouter une série"}</button>`}
  </div>`;
}

/** Superset, circuit (et blocs à plusieurs exercices sans chrono) : tour par tour. @param {StepProps} p */
function StepGroup(p) {
  const { step, level, log, progItem, fresh, logOne, onEdit } = p;
  const pos = groupPosition(step);
  const [showDone, setShowDone] = useState(false), doneBox = useReveal(showDone);
  // Nom du bloc selon le niveau : « Superset », « Circuit », « Chaque minute » (« EMOM » en Expert).
  const head = blockName(step.block, level);
  const restTxt = typeof step.block.restSec === "number" && step.block.restSec > 0 ? `Repos ${fmtSec(step.block.restSec)} après chaque tour.` : "Pas de repos prévu entre les tours.";
  const done = pos.item === null;
  const doneSets = step.items.flatMap(it => setsOfItem(log, it.itemId).map(s => ({ s, it })))
    .sort((a, b) => a.s.set - b.s.set || step.items.indexOf(a.it) - step.items.indexOf(b.it));
  const it = pos.item;
  // Séries de l'exercice du jour seulement (jamais la charge d'un exercice remplacé).
  const mine = it ? itemSets(log, it) : null;
  /** Les autres exercices du tour, dans l'ordre : ce qu'on a fait, ce qui vient. @param {PlanItem} x */
  const line = x => {
    const sets = itemSets(log, x).cur, ok = done || x.done > pos.round, l = sets[sets.length - 1];
    return html`<div class=${cx("row sa-gline", ok && "ok")} key=${x.itemId}>
      <span class="sa-letter" aria-hidden="true">${ok ? html`<${Icon} name="check" size=${16} stroke=${3} />` : String.fromCharCode(65 + step.items.indexOf(x))}</span>
      <span class="grow stack" style="--gap:1px"><span class="title wrap-any">${x.name}</span>
        <span class="subline tnum">${ok ? (l ? `Fait : ${level === "essentiel" ? setWords(l) : setText(l)}` : "Fait") : prescText(x, progItem(x.itemId))}</span></span>
    </div>`;
  };
  return html`<div class="sa-step">
    <div class="eyebrow">${head}</div>
    ${it && mine ? html`<${ExerciseHead} item=${it} level=${level} letter=${String.fromCharCode(65 + step.items.indexOf(it))} onHowTo=${() => p.onHowTo(it)} video=${p.video(it)} coach=${p.coach} knee=${p.knee} />
        <${SetEntry} key=${`${it.itemId}:${it.exerciseId}:${mine.cur.length}:${p.planMode}`} item=${it} values=${nextValues(it, mine.cur, mine.before.length, p.planMode)} level=${level}
          title=${restTitle(p, `tour ${pos.round + 1}`, ` sur ${pos.rounds}`)} at=${pos.round} of=${pos.rounds} setDo=${p.setDo}
          ready=${p.resting ? `${pos.round ? "Reprendre" : "Commencer"} : tour ${pos.round + 1}` : ""} onReady=${p.onReady} novice=${p.novice} onWords=${p.onWords} onLog=${(/** @type {any} */ v) => logOne(it, v)} />
        ${step.items.length > 1 && html`<h3 class="h3 sa-ground-t">Dans ce tour</h3>
        <div class="list sa-ground">${step.items.filter(x => x !== it).map(line)}</div>
        <p class="small muted sa-ground-rest">${restTxt}</p>`}`
      : html`<h2 class="h1 sa-ex-name">${blockDoneTitle(step.block.type, level, "fait")}</h2>
        <${StepDone} text=${`${pos.rounds} ${pos.rounds > 1 ? "tours" : "tour"} sur ${pos.rounds}`} />`}
    ${doneSets.length > 0 && html`<div class="mt16" ref=${doneBox}>
      <button type="button" class="sa-link" aria-expanded=${String(showDone)} onClick=${() => setShowDone(!showDone)}>
        <${Icon} name=${showDone ? "chevron-up" : "chevron-down"} size=${16} />${showDone ? "Masquer" : "Voir"} les séries notées (${doneSets.length})</button>
      ${showDone && html`<div class="sa-sets mt8">${doneSets.map(({ s, it }) => html`<${DoneRow} key=${`${s.itemId}:${s.set}`} s=${s} n=${s.set} level=${level}
          label=${`T${s.set} · ${exName(s.exerciseId, it)}`} fresh=${fresh === `${s.itemId}:${s.set}`} onEdit=${() => onEdit(s, it)} />`)}</div>`}
    </div>`}
  </div>`;
}
