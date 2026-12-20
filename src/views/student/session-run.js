// @ts-check
/* Séance guidée, pendant : en-tête (Quitter, chrono, progression, « J'ai mal »), l'étape en cours (un exercice ou
   un bloc), le repos dans le dock du bas, la navigation entre étapes et le plan. Chaque geste écrit tout de suite
   dans le monde ; rien ne bouge sous le doigt. */
import { html, useEffect, useMemo, useRef, useState } from "../../lib/html.js";
import { store, useNow } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { fmtDayRel } from "../../lib/dates.js";
import { num } from "../../lib/format.js";
import * as E from "../../engine/index.js";
import { getExercise } from "../../domain/exercises.js";
import { findItem, fmtSec } from "../../domain/program.js";
import { Button, Notice } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast, useConfirm } from "../../ui/screen.js";
import {
  buildSteps, firstOpenStep, isStepDone, stepCounts, stepState, stepTitle, groupPosition, restAfter, restLeft, lastSet,
  targetText, prescText, nextValues, plannedValues, setText, clock, lastText, isRecord, countRecords,
} from "./session-plan.js";
import { NumField, DoneRow, TodoRow, FeelPicker, SubPill, StepDone, useRunLocal } from "./session-ui.js";
import { StepEmom, StepAmrap, StepIntervals, StepMobility } from "./session-blocks.js";
import { PlanSheet, PlanList, ReplaceSheet, PainSheet, EditSetSheet } from "./session-sheets.js";
import { FinishView } from "./session-end.js";

/** @typedef {import("../../engine/session.js").TodayPlan} TodayPlan */
/** @typedef {import("../../engine/session.js").PlanItem} PlanItem */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").SessionLog} SessionLog */
/** @typedef {import("../../lib/types.js").SetLog} SetLog */
/** @typedef {import("./session-plan.js").Step} Step */
/** @typedef {import("./session-ui.js").RunLocal} RunLocal */

/**
 * Ce que reçoit chaque étape.
 * @typedef {{ step: Step, index: number, count: number, level: string, log: SessionLog, now: number,
 *   progItem: (id: string) => import("../../lib/types.js").Item|null, fresh: string,
 *   logOne: (item: PlanItem, v: {reps?:number, kg?:number, sec?:number, m?:number}, at?: number) => SetLog|null,
 *   logMany: (sets: any[], label: string) => boolean,
 *   onEdit: (s: SetLog, item: PlanItem) => void, onReplace: (item: PlanItem) => void,
 *   close: () => void, next: Step|null, goNext: () => void, run: RunLocal, setRun: (fn: (r: RunLocal) => RunLocal) => void,
 *   setAnnounce: (t: string) => void, today: string, doneNow: (itemId: string) => number }} StepProps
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
 * @param {{ base: string, mode: 'demo'|'solo', me: Client, w: World, plan: TodayPlan,
 *   onFinished: (logId: string, date: string) => void }} p
 */
export function Running({ base, mode, me, w, plan, onFinished }) {
  const nav = useNav();
  const toast = useToast();
  const confirm = useConfirm();
  const now = useNow(500);
  useWakeLock();
  const log = /** @type {SessionLog} */ (plan.log);
  const level = me.level || "essentiel";
  const program = E.programFor(w, me.id);
  /** @param {string} id */
  const progItem = id => (program ? findItem(program, id)?.item || null : null);
  const steps = useMemo(() => buildSteps(plan), [plan]);
  const [run, setRun] = useRunLocal(log.id);
  const closed = useMemo(() => new Set(run.closed), [run]);
  const openIdx = firstOpenStep(steps, closed);
  const allDone = steps.length > 0 && openIdx === -1;
  const [curKey, setCurKey] = useState(() => (steps[openIdx >= 0 ? openIdx : steps.length - 1] || { key: "" }).key);
  let cur = steps.findIndex(s => s.key === curKey);
  if (cur < 0) cur = openIdx >= 0 ? openIdx : Math.max(0, steps.length - 1);
  const step = steps[cur] || null;
  const [sheet, setSheet] = useState(/** @type {null|{kind:'plan'}|{kind:'pain'}|{kind:'replace', item: PlanItem}|{kind:'edit', s: SetLog, item: PlanItem}} */ (null));
  const [finishing, setFinishing] = useState(false);
  const [restAdj, setRestAdj] = useState({ at: 0, sec: 0, skipped: false });
  const [fresh, setFresh] = useState("");
  const [announce, setAnnounce] = useState("");
  const scrollRef = useRef(/** @type {HTMLDivElement|null} */ (null));

  const setsPlanned = Math.max(plan.setsPlanned, (log.sets || []).length);
  const setsDone = (log.sets || []).length;

  /* Après une série notée, le bouton de la saisie suivante reste visible au-dessus du repos (rien ne bouge s'il l'est déjà). */
  const prevDone = useRef(setsDone);
  useEffect(() => {
    const grew = setsDone > prevDone.current;
    prevDone.current = setsDone;
    if (!grew) return;
    const id = requestAnimationFrame(() => {
      const sc = scrollRef.current;
      const el = sc && sc.querySelector(".sa-entry .sa-do");
      if (!sc || !el) return;
      const over = el.getBoundingClientRect().bottom + 12 - sc.getBoundingClientRect().bottom;
      let smooth = true;
      try { smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { /* rien */ }
      if (over > 0) sc.scrollBy({ top: over, behavior: smooth ? "smooth" : "auto" });
    });
    return () => cancelAnimationFrame(id);
  }, [setsDone]);

  /* ---------- Écritures ---------- */
  /** @type {StepProps["logOne"]} */
  const logOne = (item, v, at) => {
    const t = at || Date.now();
    const token = store.update(`Série notée : ${item.name}`, x => E.logSet(x, { clientId: me.id, logId: log.id, itemId: item.itemId, ...v, ...(at ? { at } : {}) }, t));
    if (!token) { toast("Série non notée : vérifie les valeurs.", { tone: "danger" }); return null; }
    const l = logIn(token, me.id, log.id);
    const s = l ? setsOfItem(l, item.itemId).pop() || null : null;
    if (s && isRecord(s)) {
      haptic("success");
      setFresh(`${s.itemId}:${s.set}`);
      setAnnounce(`Record sur ${item.name} : ${setText(s)}.`);
    } else haptic("ok");
    return s;
  };
  /** @type {StepProps["logMany"]} */
  const logMany = (sets, label) => {
    const t = Date.now();
    const token = store.update(label, x => E.logSets(x, { clientId: me.id, logId: log.id, sets }, t));
    if (!token) { toast("Rien n'a été noté. Réessaie.", { tone: "danger" }); return false; }
    const l = logIn(token, me.id, log.id);
    const prs = l ? countRecords((l.sets || []).slice(-sets.length)) : 0;
    haptic(prs ? "success" : "ok");
    if (prs) setAnnounce(prs > 1 ? `${prs} records !` : "Un record !");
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
  const quit = () => {
    nav.back(base);
    toast("Séance gardée, reprends quand tu veux.", { icon: "circle-pause" });
  };
  const askFinish = async () => {
    const missing = Math.max(0, plan.setsPlanned - steps.reduce((t, s) => t + stepCounts(s).done, 0));
    if (missing > 0 && !(await confirm({
      title: "Terminer la séance ?",
      text: `Il reste ${missing} ${missing > 1 ? "séries prévues" : "série prévue"}. Ce que tu as fait est déjà noté.`,
      confirmLabel: "Terminer", cancelLabel: "Continuer",
    }))) return;
    setSheet(null);
    setFinishing(true);
  };
  const abandon = async () => {
    const ok = await confirm({
      title: "Arrêter la séance ?",
      text: setsDone ? "Les séries déjà faites restent notées. La séance sera marquée comme arrêtée en route." : "Rien n'a encore été noté : la séance sera simplement annulée.",
      confirmLabel: "Arrêter", cancelLabel: "Continuer", danger: true,
    });
    if (!ok) return;
    const t = Date.now();
    const token = store.update("Séance arrêtée", x => E.abandonSession(x, { clientId: me.id, logId: log.id }, t));
    if (!token) { toast("Impossible d'arrêter la séance.", { tone: "danger" }); return; }
    setSheet(null);
    nav.go(base, { replace: true });
    toast("Séance arrêtée.", { undo: () => store.revert(token) });
  };

  /* ---------- Repos ---------- */
  const rest = restAfter(log, steps);
  const adj = rest && restAdj.at === rest.at ? restAdj : { at: rest ? rest.at : 0, sec: 0, skipped: false };
  const left = rest ? restLeft(rest, adj.sec, now) : -Infinity;
  const showRest = !!rest && !adj.skipped && !allDone && (rest.sec === null ? now - rest.at < 8 * 60000 : left > -15000);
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
      if (it.done < it.sets.length) return `Série ${it.done + 1} : ${setText(nextValues(it, setsOfItem(log, it.itemId)))}.`;
      return nextIdx >= 0 ? `Ensuite : ${stepTitle(steps[nextIdx])}.` : "";
    }
    if (step.kind === "groupe") {
      const p = groupPosition(step);
      return p.item ? `Tour ${p.round + 1} : ${p.item.name}.` : nextIdx >= 0 ? `Ensuite : ${stepTitle(steps[nextIdx])}.` : "";
    }
    return nextIdx >= 0 && isStepDone(step, closed) ? `Ensuite : ${stepTitle(steps[nextIdx])}.` : "";
  }
  const last = lastSet(log);
  const lastItem = last ? plan.items.find(i => i.itemId === last.itemId) || null : null;

  if (finishing) {
    return html`<${FinishView} base=${base} mode=${mode} me=${me} w=${w} plan=${plan} log=${log}
      onBack=${() => setFinishing(false)} onDone=${() => onFinished(log.id, plan.date)} />`;
  }

  /** @type {StepProps|null} */
  const sp = step ? {
    step, index: cur, count: steps.length, level, log, now, progItem, fresh, logOne, logMany,
    onEdit: (s, item) => setSheet({ kind: "edit", s, item }), onReplace: item => setSheet({ kind: "replace", item }),
    close: () => closeStep(step.key), next: nextIdx >= 0 ? steps[nextIdx] : null, goNext, run, setRun, setAnnounce, today: plan.date,
    doneNow: itemId => { const l = logIn(store.get(), me.id, log.id); return l ? setsOfItem(l, itemId).length : 0; },
  } : null;
  const painItem = step && step.items.length ? (step.kind === "groupe" ? groupPosition(step).item || step.items[0] : step.items.find(i => i.done < i.sets.length) || step.items[0]) : null;
  const ratio = setsPlanned ? Math.min(1, setsDone / setsPlanned) : 0;

  return html`<div class="sa-run">
    <header class="sa-head">
      <button type="button" class="sa-head-btn" aria-label="Quitter" onClick=${quit}><${Icon} name="chevron-left" /><span>Quitter</span></button>
      <div class="sa-head-mid">
        <h1 class="sa-head-title clamp1">${plan.name || "Séance"}</h1>
        <div class="sa-head-sub tnum"><span role="timer" aria-label=${`Temps écoulé : ${clock((now - log.startedAt) / 1000)}`}>${clock((now - log.startedAt) / 1000)}</span><span aria-hidden="true"> · </span><span>${setsDone}/${setsPlanned} séries</span></div>
      </div>
      <button type="button" class="sa-head-btn r" aria-label="J'ai mal" onClick=${() => setSheet({ kind: "pain" })}><${Icon} name="hand" /><span>J'ai mal</span></button>
    </header>
    <div class="sa-progress" role="progressbar" aria-label="Séries faites" aria-valuemin="0" aria-valuemax=${setsPlanned} aria-valuenow=${setsDone}><i style=${`width:${ratio * 100}%`}></i></div>
    <div class="scroll" ref=${scrollRef}>
      <div class="sa-body">
        <div class="sa-main">
          ${plan.mode !== "normale" && html`<div class="sa-modeline"><${Icon} name=${plan.mode === "prudente" ? "shield-alert" : "footprints"} size=${16} /><span>${plan.mode === "prudente" ? "Séance prudente" : "Séance légère"}</span></div>`}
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
            <div class="section-head"><h2 class="h3">Plan de la séance</h2><span class="small muted tnum">${cur + 1} sur ${steps.length}</span></div>
            <${PlanList} steps=${steps} cur=${cur} closed=${closed} onGo=${go} />
            <div class="stack mt16" style="--gap:8px">
              <${Button} kind="secondary" block icon="flag" onClick=${askFinish}>Terminer la séance<//>
              <${Button} kind="ghost" block icon="circle-x" onClick=${abandon}>Arrêter la séance<//>
            </div>
          </div>
        </aside>
      </div>
    </div>
    <div class="sa-dock run">
      <div class="sa-dock-in">
        ${showRest && rest && html`<${RestCard} rest=${rest} left=${left} now=${now} adj=${adj} level=${level}
          last=${last} lastItem=${lastItem} nextText=${nextSetText()}
          onAdjust=${(/** @type {number} */ d) => setRestAdj({ at: rest.at, sec: Math.max(-rest.at, adj.sec + d), skipped: false })}
          onSkip=${() => setRestAdj({ at: rest.at, sec: adj.sec, skipped: true })}
          onFeel=${(/** @type {any} */ patch) => last && editSet(last, patch)} />`}
        ${allDone
          ? html`<div class="sa-nav">
              <button type="button" class="sa-nav-btn narrow-only" aria-label="Plan de la séance" onClick=${() => setSheet({ kind: "plan" })}><${Icon} name="list" /></button>
              <${Button} size="l" icon="flag" class="grow" onClick=${askFinish}>Terminer la séance<//>
            </div>`
          : steps.length > 0 && html`<div class="sa-nav">
              <button type="button" class="sa-nav-btn" aria-label="Étape précédente" disabled=${cur <= 0} onClick=${() => go(cur - 1)}><${Icon} name="chevron-left" /></button>
              <button type="button" class="sa-nav-plan" onClick=${() => setSheet({ kind: "plan" })} aria-label=${`Plan de la séance : étape ${cur + 1} sur ${steps.length}`}>
                <${Icon} name="list" /><span class="tnum">Étape ${cur + 1} sur ${steps.length}</span>
              </button>
              <button type="button" class=${cx("sa-nav-btn", step && isStepDone(step, closed) && nextIdx >= 0 && "go")} aria-label="Étape suivante"
                disabled=${cur >= steps.length - 1} onClick=${() => go(nextIdx >= 0 ? nextIdx : cur + 1)}><${Icon} name="chevron-right" /></button>
            </div>`}
      </div>
    </div>
    <div class="sr-only" role="status" aria-live="assertive">${announce}</div>
    <${PlanSheet} open=${sheet?.kind === "plan"} onClose=${() => setSheet(null)} steps=${steps} cur=${cur} closed=${closed}
      onGo=${(/** @type {number} */ i) => { setSheet(null); go(i); }} onFinish=${askFinish} onAbandon=${abandon} allDone=${allDone} />
    ${sheet?.kind === "replace" && html`<${ReplaceSheet} onClose=${() => setSheet(null)} item=${sheet.item} me=${me} w=${w} plan=${plan} logId=${log.id} />`}
    ${sheet?.kind === "pain" && html`<${PainSheet} onClose=${() => setSheet(null)} item=${painItem} me=${me} w=${w} plan=${plan} mode=${mode} />`}
    ${sheet?.kind === "edit" && html`<${EditSetSheet} onClose=${() => setSheet(null)} s=${sheet.s} item=${sheet.item} level=${level}
      onSave=${(/** @type {any} */ patch) => { if (editSet(sheet.s, patch)) { toast("Série corrigée.", { icon: "check" }); setSheet(null); } else toast("Valeurs refusées : vérifie-les.", { tone: "danger" }); }}
      onDelete=${() => { deleteSet(sheet.s, sheet.item.name); setSheet(null); }} />`}
  </div>`;
}

/**
 * Carte de repos du dock : compte à rebours (± 15 s, passer), ou temps écoulé si aucun repos n'est prévu ;
 * ressenti de la série qui vient d'être faite.
 * @param {{ rest: {at:number, sec:number|null, set:number}, left: number, now: number, adj: {sec:number}, level: string,
 *   last: SetLog|null, lastItem: PlanItem|null, nextText: string, onAdjust: (d: number) => void, onSkip: () => void,
 *   onFeel: (patch: any) => void }} p
 */
function RestCard({ rest, left, now, adj, level, last, lastItem, nextText, onAdjust, onSkip, onFeel }) {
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
          <button type="button" class="sa-rest-btn" aria-label="Retirer 15 secondes" onClick=${() => onAdjust(-15)}>−15 s</button>
          <button type="button" class="sa-rest-btn" aria-label="Ajouter 15 secondes" onClick=${() => onAdjust(15)}>+15 s</button>`}
        <button type="button" class="sa-rest-btn strong" onClick=${onSkip}>${over || !counting ? "Masquer" : "Passer"}</button>
      </div>
    </div>
    ${counting && html`<div class="sa-rest-bar" aria-hidden="true"><i style=${`width:${ratio * 100}%`}></i></div>`}
    ${nextText && html`<div class="sa-rest-next small clamp1">${nextText}</div>`}
    ${feelable && last && html`<div class="sa-rest-feel">
      <span class="small strong none">${level === "expert" ? "En réserve" : "Ressenti"}</span>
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
function StepText({ step, index, count, close, goNext, next, run }) {
  const text = step.block.text || "";
  const m = text.match(/^([^:.\n]{3,28})\s*:\s*([\s\S]+)$/);
  const title = step.block.id.startsWith("legere-") ? "Activité douce" : m ? m[1] : "Consigne";
  const body = m && !step.block.id.startsWith("legere-") ? m[2] : text;
  const done = run.closed.includes(step.key);
  return html`<div class="sa-step">
    <div class="eyebrow">Étape ${index + 1} sur ${count}</div>
    <h2 class="h1 sa-ex-name">${title}</h2>
    <div class="card pad sa-textcard"><p class="pre wrap-any">${body}</p></div>
    ${done
      ? html`<${StepDone} next=${next} goNext=${goNext} text="C'est fait." />`
      : html`<${Button} size="l" block icon="check" class="mt16" onClick=${() => { haptic("ok"); close(); goNext(); }}>C'est fait${next ? ", on continue" : ""}<//>`}
  </div>`;
}

/** En-tête d'exercice : nom, remplacer, consigne, cible du moteur et sa raison. @param {{ item: PlanItem, level: string, eyebrow: string, onReplace: () => void, prog: any, today: string, letter?: string }} p */
export function ExerciseHead({ item, level, eyebrow, onReplace, prog, today, letter }) {
  const ex = getExercise(item.exerciseId);
  const last = item.target.last && lastText(item.target.last);
  const rest = typeof item.restSec === "number" && item.restSec > 0 ? `Repos ${fmtSec(item.restSec)}` : "";
  return html`<div class="sa-exhead">
    ${eyebrow && html`<div class="eyebrow">${eyebrow}</div>`}
    <div class="sa-ex-row">
      ${letter && html`<span class="sa-letter" aria-hidden="true">${letter}</span>`}
      <h2 class="h1 sa-ex-name wrap-any grow">${item.name}</h2>
      <button type="button" class="sa-swap" onClick=${onReplace} aria-label=${`Remplacer ${item.name}`}><${Icon} name="repeat" /><span>Remplacer</span></button>
    </div>
    ${item.sub && html`<${SubPill} why=${item.sub.why} />`}
    ${ex && ex.cue && html`<p class="sa-cue">${ex.cue}</p>`}
    ${item.note && html`<p class="sa-note"><${Icon} name="message-square-text" size=${16} /><span class="wrap-any">${item.note}</span></p>`}
    <div class="sa-target">
      <span class="sa-target-v tnum">${targetText(item, prog) || "Selon la consigne"}</span>
      ${level === "expert" && typeof item.rir === "number" && html`<span class="sa-chip">RIR ${num(item.rir, 0)}</span>`}
      ${item.tempo && html`<span class="sa-chip">Tempo ${item.tempo}</span>`}
      ${rest && level !== "essentiel" && html`<span class="sa-chip"><${Icon} name="timer" size=${14} />${rest}</span>`}
    </div>
    ${item.target.why && (level !== "essentiel" || item.target.kind === "calibrage") && html`<p class="sa-why">${item.target.why}</p>`}
    ${last && level !== "essentiel" && item.target.last && html`<p class="sa-last">La dernière fois (${fmtDayRel(item.target.last.date, today)}) : <span class="tnum">${last}</span></p>`}
  </div>`;
}

/**
 * Saisie de la série en cours : valeurs proposées par le moteur, un geste pour valider « comme prévu ».
 * Essentiel : les valeurs en mots et un seul bouton ; « Modifier » ouvre la saisie.
 * @param {{ item: PlanItem, values: {reps?:number, kg?:number, sec?:number, m?:number}, level: string, title: string,
 *   onLog: (v: {reps?:number, kg?:number, sec?:number, m?:number}) => void, compact?: boolean }} p
 */
export function SetEntry({ item, values, level, title, onLog, compact }) {
  const [v, setV] = useState(values);
  const [open, setOpen] = useState(level !== "essentiel");
  const ex = getExercise(item.exerciseId);
  const loadable = !!ex && ex.load === "charge";
  const showKg = typeof values.kg === "number" || loadable;
  const step = E.incrementFor(ex || null);
  const changed = JSON.stringify(v) !== JSON.stringify(values);
  const longSec = typeof values.sec === "number" && values.sec >= 300;
  const missingKg = loadable && !(typeof v.kg === "number" && v.kg > 0) && typeof v.reps === "number";
  const label = changed || missingKg ? `Valider ${setText(v)}` : "Fait comme prévu";
  /** @param {any} patch */
  const set = patch => setV(x => ({ ...x, ...patch }));
  return html`<div class=${cx("sa-entry", compact && "compact")}>
    <div class="sa-entry-head">
      <span class="sa-entry-t">${title}</span>
      ${!open && html`<button type="button" class="sa-link" onClick=${() => setOpen(true)}><${Icon} name="pencil" size=${15} />Modifier</button>`}
    </div>
    ${open ? html`<div class="sa-entry-fields">
        ${typeof v.reps === "number" && html`<div class="sa-field"><span class="sa-field-k">Répétitions</span>
          <${NumField} value=${v.reps} onChange=${(/** @type {number} */ x) => set({ reps: Math.round(x) })} step=${1} min=${0} max=${200} unit="rép." label="Répétitions" decimals=${0} /></div>`}
        ${showKg && html`<div class="sa-field"><span class="sa-field-k">Charge</span>
          <${NumField} value=${typeof v.kg === "number" ? v.kg : null} onChange=${(/** @type {number} */ x) => set({ kg: x })} step=${step} min=${0} max=${500} unit="kg" label="Charge" decimals=${2} /></div>`}
        ${typeof v.sec === "number" && (longSec
          ? html`<div class="sa-field"><span class="sa-field-k">Durée</span>
              <${NumField} value=${Math.round(v.sec / 60)} onChange=${(/** @type {number} */ x) => set({ sec: Math.round(x) * 60 })} step=${1} min=${0} max=${600} unit="min" label="Durée en minutes" decimals=${0} /></div>`
          : html`<div class="sa-field"><span class="sa-field-k">Durée</span>
              <${NumField} value=${v.sec} onChange=${(/** @type {number} */ x) => set({ sec: Math.round(x) })} step=${5} min=${0} max=${3600} unit="s" label="Durée en secondes" decimals=${0} /></div>`)}
        ${typeof v.m === "number" && html`<div class="sa-field"><span class="sa-field-k">Distance</span>
          <${NumField} value=${v.m} onChange=${(/** @type {number} */ x) => set({ m: Math.round(x) })} step=${v.m >= 1000 ? 100 : 10} min=${0} max=${100000} unit="m" label="Distance en mètres" decimals=${0} /></div>`}
      </div>`
      : html`<div class="sa-entry-big tnum">${setText(v)}</div>`}
    ${missingKg && html`<p class="xs muted">Note la charge utilisée : elle servira pour la prochaine fois.</p>`}
    <${Button} size="l" block icon="check" class="sa-do" onClick=${() => onLog(v)}>${label}<//>
  </div>`;
}

/** Exercice en séries classiques. @param {StepProps} p */
function StepSeries(p) {
  const { step, index, count, level, log, progItem, fresh, logOne, onEdit, onReplace, next, goNext } = p;
  const item = step.items[0];
  const logged = setsOfItem(log, item.itemId);
  const planned = item.sets.length;
  const [extra, setExtra] = useState(false);
  const doneAll = logged.length >= planned;
  const entryIdx = logged.length;
  const values = nextValues(item, logged);
  const pending = [];
  for (let i = entryIdx + 1; i < planned; i++) pending.push(i);
  /** Série à venir : la prescription du moteur, avec la charge réellement utilisée jusque-là. @param {number} i */
  const pendingText = i => { const pv = plannedValues(item, i); if (typeof values.kg === "number") pv.kg = values.kg; return setText(pv); };
  return html`<div class="sa-step">
    <${ExerciseHead} item=${item} level=${level} eyebrow=${`Étape ${index + 1} sur ${count}`} onReplace=${() => onReplace(item)}
      prog=${progItem(item.itemId)} today=${p.today} />
    <div class="sa-sets" role="list" aria-label="Séries">
      ${logged.map(s => html`<div role="listitem" key=${`${s.itemId}:${s.set}`}><${DoneRow} s=${s} n=${s.set} level=${level} fresh=${fresh === `${s.itemId}:${s.set}`} onEdit=${() => onEdit(s, item)} /></div>`)}
      ${(!doneAll || extra) && html`<div role="listitem"><${SetEntry} key=${`${item.itemId}:${item.exerciseId}:${entryIdx}`} item=${item} values=${values} level=${level}
        title=${entryIdx < planned ? `Série ${entryIdx + 1} sur ${planned}` : `Série ${entryIdx + 1} (en plus)`}
        onLog=${(/** @type {any} */ v) => { if (logOne(item, v)) setExtra(false); }} /></div>`}
      ${pending.map(i => html`<div role="listitem" key=${i}><${TodoRow} n=${i + 1} text=${pendingText(i)} /></div>`)}
    </div>
    ${doneAll && !extra && html`<${StepDone} next=${next} goNext=${goNext} text=${`${item.name} : fait.`} />`}
    ${doneAll && !extra && html`<button type="button" class="sa-add" onClick=${() => setExtra(true)}><${Icon} name="plus" />Ajouter une série</button>`}
  </div>`;
}

/** Superset, circuit (et blocs à plusieurs exercices sans chrono) : tour par tour. @param {StepProps} p */
function StepGroup(p) {
  const { step, index, count, level, log, progItem, fresh, logOne, onEdit, onReplace, next, goNext, today } = p;
  const pos = groupPosition(step);
  const [showDone, setShowDone] = useState(false);
  const head = step.block.type === "superset" ? "Superset" : step.block.type === "circuit" ? "Circuit" : step.block.type === "intervalles" ? "Intervalles" : step.block.type === "emom" ? "EMOM" : "Enchaînement";
  const restTxt = typeof step.block.restSec === "number" && step.block.restSec > 0 ? `repos ${fmtSec(step.block.restSec)} après chaque tour` : "pas de repos prévu entre les tours";
  const done = pos.item === null;
  const doneSets = step.items.flatMap(it => setsOfItem(log, it.itemId).map(s => ({ s, it })))
    .sort((a, b) => a.s.set - b.s.set || step.items.indexOf(a.it) - step.items.indexOf(b.it));
  return html`<div class="sa-step">
    <div class="eyebrow">Étape ${index + 1} sur ${count} · ${head}</div>
    <h2 class="h1 sa-ex-name">${done ? `${head} fait` : `Tour ${pos.round + 1} sur ${pos.rounds}`}</h2>
    <p class="small sub">Enchaîne les exercices dans l'ordre, ${restTxt}.</p>
    <div class="stack mt12" style="--gap:10px">
      ${step.items.map((it, i) => {
        const logged = setsOfItem(log, it.itemId);
        const isCur = pos.item === it;
        const doneThisRound = !done && it.done > pos.round;
        const letter = String.fromCharCode(65 + i);
        return html`<div key=${it.itemId} class=${cx("card pad sa-gitem", isCur && "cur", doneThisRound && "ok")}>
          ${isCur
            ? html`<${ExerciseHead} item=${it} level=${level} eyebrow="" letter=${letter} onReplace=${() => onReplace(it)} prog=${progItem(it.itemId)} today=${today} />
                <${SetEntry} key=${`${it.itemId}:${it.exerciseId}:${logged.length}`} item=${it} values=${nextValues(it, logged)} level=${level} compact
                  title=${`Tour ${pos.round + 1} sur ${pos.rounds}`} onLog=${(/** @type {any} */ v) => logOne(it, v)} />`
            : html`<div class="sa-gline">
                <span class="sa-letter" aria-hidden="true">${letter}</span>
                <span class="grow stack" style="--gap:2px"><span class="strong clamp1">${it.name}</span>
                  <span class="small muted tnum">${doneThisRound || done ? `Fait : ${setText(logged[logged.length - 1] || {})}` : prescText(it, progItem(it.itemId))}</span></span>
                ${doneThisRound || done ? html`<span class="sa-okmark" aria-label="Fait"><${Icon} name="check" stroke=${3} /></span>` : html`<span class="xs muted">Ensuite</span>`}
              </div>`}
        </div>`;
      })}
    </div>
    ${doneSets.length > 0 && html`<div class="mt16">
      <button type="button" class="sa-link" aria-expanded=${String(showDone)} onClick=${() => setShowDone(!showDone)}>
        <${Icon} name=${showDone ? "chevron-up" : "chevron-down"} size=${16} />${showDone ? "Masquer" : "Voir"} les séries notées (${doneSets.length})</button>
      ${showDone && html`<div class="sa-sets mt8">${doneSets.map(({ s, it }) => html`<${DoneRow} key=${`${s.itemId}:${s.set}`} s=${s} n=${s.set} level=${level}
          label=${`T${s.set} · ${it.name}`} fresh=${fresh === `${s.itemId}:${s.set}`} onEdit=${() => onEdit(s, it)} />`)}</div>`}
    </div>`}
    ${done && html`<${StepDone} next=${next} goNext=${goNext} text=${`${head} terminé : ${pos.rounds} ${pos.rounds > 1 ? "tours" : "tour"}.`} />`}
  </div>`;
}
