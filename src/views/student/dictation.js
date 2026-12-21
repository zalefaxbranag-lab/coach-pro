// @ts-check
/**
 * « Dis-moi ce que tu as fait » : l'élève raconte (dictée du clavier ou texte), l'assistant comprend, l'élève coche,
 * l'app note tout d'un coup, au bon endroit, et tout s'annule d'un geste.
 * Étapes : saisie → analyse (IA annulable, sinon analyse locale, libellée) → aperçu (une ligne par action, cochée,
 * modifiable : toucher une série ouvre séries, répétitions ou durée, charge) → reçus (liens vers la séance, la forme,
 * la journée, les progrès, le fil). L'aperçu dit où chaque ligne sera notée (séance du jour, hors programme) et ce
 * qui ne pourra pas l'être : il ne promet que ce que « Tout noter » notera.
 * Sécurité : `detectDanger` avant toute analyse (écran d'arrêt, aucun appel). Un mot d'alerte sans signe grave net (« j'ai
 * la tête qui tourne », « des vertiges ») : la même lecture que le fil et l'assistant (`healthRead`, VE-14), et la même
 * conduite fixe en tête de l'aperçu, avec « Prévenir {coach} » ; le reste de la dictée se note comme d'habitude.
 */
import { html, useState, useEffect, useMemo, useRef } from "../../lib/html.js";
import * as E from "../../engine/index.js";
import { store, useWorld, useNow } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { cleanText, num, plural } from "../../lib/format.js";
import { NB } from "./settings-words.js";
import { callAI, aiAvailable } from "../../ai/relay.js";
import { validateActions, describeAction } from "../../ai/actions.js";
import { localDictee, painsToRate, healthRead, MALAISE_DO, DOUBT_DO } from "../../ai/fallback.js";
import { detectDanger } from "../../ai/safety.js";
import { TopBar, Button, IconButton, TextArea, Input, Field, Check, Chip, Chips, Notice, AiBadge, Badge, Empty, List, Row, Stepper, Segmented } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { Icon } from "../../ui/icons.js";
import { useToast, useStopScreen } from "../../ui/screen.js";
import { dangerAlreadyShown } from "./thread-composer.js";
import { dicteeCtx } from "./dictation-ctx.js";
import { applyActionsReport } from "./dictation-apply.js";
import { getExercise } from "../../domain/exercises.js";
import { allRejected, byKind, unclearLines, mealFigures, showMealNumbers, DUR_MAX, durScale, durField, durFromField, durHint, switchScale, painsLeft, PAIN_TO_RATE, PAIN_NOT_NOTED } from "./dictation-text.js";
import { DictMic, appendSaid } from "./dictation-mic.js";
import { frSpace } from "./thread-model.js";
import { PainScale } from "./session-ui.js";
import { painWord } from "./session-plan.js";
import { LS_PREFIX } from "../../config.js";
import { coachUnreached, alertLine } from "./coach-reach.js";

/** @typedef {import("../../lib/types.js").Action} Action */
/** @typedef {import("./dictation-ctx.js").DicteeCtx} DicteeCtx */
/** @typedef {import("./dictation-apply.js").ApplyReport} ApplyReport */
/**
 * `note` : l'IA n'a pas répondu, l'analyse locale a pris le relais (dit dans l'aperçu, pas dans un toast qui
 * couvrirait les boutons).
 * `alert` : un mot d'alerte dans le texte (« malaise » : tête qui tourne, vertiges, nausée ; « doute » : souffle court).
 * @typedef {{ text: string, ctx: DicteeCtx, actions: Action[], rejected: { raw?: unknown, why: string }[], reply: string,
 *   ai: boolean, label: string, note?: string, alert?: 'malaise'|'doute' }} Analysis
 */

const MAX = 2000;
const PLACEHOLDER = "Squat 3 séries de 8 à 60 kg, bien dormi, midi : riz poulet";
/** Texte honnête quand le texte part à l'IA (K17). */
const AI_NOTE = "Le texte passe par l'IA d'Anthropic (États-Unis), qui peut le garder jusqu'à 30 jours sans s'en servir pour apprendre. Rien n'est noté sans ton accord.";
const LOCAL_NOTE = "Analysé sur ton téléphone. Rien n'est noté sans ton accord.";
/** Lignes modifiables dans l'aperçu. */
const EDITABLE = new Set(["serie", "poids", "repas"]);

/* ---------- Brouillon (EQ-10) : partir sans « Tout noter » ne perd rien ---------- */
/** L'aperçu en cours (texte, analyse, cases), gardé en mémoire le temps de la visite : revenir le retrouve tel quel,
 * sans rappeler l'IA. @type {{ clientId: string, text: string, res: Analysis|null, checked: boolean[], at: number }|null} */
let KEPT = null;
/** Le texte seul survit aussi à la fermeture de l'app (iOS la ferme souvent) : clé `elan1.dictee-brouillon.<élève>`. */
const DRAFT_TTL = 18 * 3600 * 1000;
/** @param {string} clientId @returns {string} */
function readDraft(clientId) {
  try {
    const v = JSON.parse(localStorage.getItem(`${LS_PREFIX}dictee-brouillon.${clientId}`) || "null");
    return v && typeof v.text === "string" && typeof v.at === "number" && Date.now() - v.at < DRAFT_TTL ? v.text.slice(0, MAX) : "";
  } catch { return ""; }
}
/** @param {string} clientId @param {string} text */
function writeDraft(clientId, text) {
  try {
    if (text.trim()) localStorage.setItem(`${LS_PREFIX}dictee-brouillon.${clientId}`, JSON.stringify({ text: text.slice(0, MAX), at: Date.now() }));
    else localStorage.removeItem(`${LS_PREFIX}dictee-brouillon.${clientId}`);
  } catch { /* stockage plein ou interdit : le brouillon reste en mémoire */ }
}
/** Une dictée analysée mais pas notée attend-elle cet élève ? (pour l'accueil) @param {string} clientId */
export function pendingDictation(clientId) {
  return !!(KEPT && KEPT.clientId === clientId && KEPT.res && Date.now() - KEPT.at < DRAFT_TTL) || !!readDraft(clientId);
}
/**
 * Le texte dicté qui attend cet élève (analysé ou non, jamais noté) : l'aperçu de la visite, sinon le brouillon du
 * téléphone ; "" s'il n'y en a pas. Aujourd'hui le rappelle (« Ta dictée n'est pas encore notée »).
 * @param {string} clientId @returns {string}
 */
export function pendingDictationText(clientId) {
  if (KEPT && KEPT.clientId === clientId && Date.now() - KEPT.at < DRAFT_TTL && KEPT.text.trim()) return KEPT.text;
  return readDraft(clientId);
}
/**
 * Écarter la dictée qui attend (depuis Aujourd'hui) : l'aperçu gardé et le brouillon du téléphone. Rien n'avait été
 * noté, rien ne l'est. Renvoie de quoi la remettre (le « Annuler » du toast).
 * @param {string} clientId @returns {() => void}
 */
export function dropDictation(clientId) {
  const kept = KEPT && KEPT.clientId === clientId ? KEPT : null;
  const text = pendingDictationText(clientId);
  if (kept) KEPT = null;
  writeDraft(clientId, "");
  return () => {
    if (kept) KEPT = { ...kept, at: Date.now() };
    if (text) writeDraft(clientId, text);
  };
}
/** Une réponse qui dit « c'est noté » avant « Tout noter » ment (ancienne version du relais) : texte par défaut. */
const SAYS_SAVED = /\b(?:c[’']est|j[’']ai|tout est|bien) (?:bien |tout )?(?:not[ée]e?s?|enregistr[ée]e?s?)(?![a-zà-ÿ])/i;

/** Icône, ton et destination d'une action. @param {any} a */
function look(a) {
  switch (a && a.type) {
    case "serie": return { icon: "dumbbell", tone: "accent", where: "Séance du jour" };
    case "seance_faite": return { icon: "circle-check", tone: "ok", where: "Fin de séance" };
    case "forme": return a.pain ? { icon: "triangle-alert", tone: "warn", where: "Forme du jour · douleur signalée" } : { icon: "moon", tone: "accent", where: "Forme du jour" };
    case "repas": return { icon: "utensils", tone: "accent", where: "Repas du jour" };
    case "poids": return { icon: "scale", tone: "accent", where: "Pesée" };
    case "habitude": return { icon: "repeat", tone: "accent", where: "Habitudes du jour" };
    case "note_coach": return { icon: "message-circle", tone: "info", where: "Message" };
    default: return { icon: "info", tone: "neutral", where: "" };
  }
}
/**
 * Titre d'une ligne : le reçu du validateur ; un repas sans ses chiffres (ils vont dans la sous-ligne, avec leur marge).
 * @param {any} a @param {any} ctx
 */
function titleOf(a, ctx) {
  if (a && a.type === "repas") return `Repas : ${cleanText(a.label, 120) || "sans description"}`;
  // « 2 × 6 » ne se coupe jamais en fin de ligne (« 2 » puis « × 6 » à la ligne suivante).
  return describeAction(a, ctx).replace(/(\d) × (\d)/g, `$1${NB}×${NB}$2`);
}
/** Lien d'un reçu. @param {import("./dictation-apply.js").ApplyLink} link @param {string} base @param {string} coachName */
function linkOf(link, base, coachName) {
  switch (link) {
    case "seance": return { to: `${base}/seance/aujourdhui`, label: "Voir ma séance" };
    case "seances": return { to: `${base}/seances`, label: "Voir mes séances" };
    case "forme": return { to: `${base}/forme`, label: "Voir ma forme" };
    case "progres": return { to: `${base}/progres`, label: "Voir mes progrès" };
    case "fil": return { to: `${base}/fil`, label: `Voir le fil avec ${coachName}` };
    default: return { to: base, label: "Voir ma journée" };
  }
}

/** @param {{ base: string, mode?: 'demo'|'solo' }} props */
export function DictationView({ base, mode = "demo" }) {
  const w = useWorld();
  const nav = useNav();
  const toast = useToast();
  const stop = useStopScreen();
  const now = useNow(60000);
  const me = w.clients.find(c => c.id === w.me.clientId) || null;
  const coach = mode === "solo" ? null : w.coach;
  const coachName = coach ? coach.firstName : "";
  /** Téléphone d'un élève invité (EQ-15) : rien ne part d'ici, ni message ni alerte. */
  const unreached = !!coach && coachUnreached(w);
  const who = coach ? `L'assistant ${E.deNom(coachName)}` : "Ton assistant";
  const showNums = showMealNumbers(me);
  // Brouillon : l'aperçu laissé en route (même élève, même visite), sinon le texte gardé sur le téléphone.
  const kept = useMemo(() => (me && KEPT && KEPT.clientId === me.id && Date.now() - KEPT.at < DRAFT_TTL ? KEPT : null), []);
  const [text, setText] = useState(() => (kept ? kept.text : me ? readDraft(me.id) : ""));
  const [restored, setRestored] = useState(() => !!(kept ? kept.text : me && readDraft(me.id)));
  /** Texte qui décrit un signe grave : rien n'est noté, l'écran d'arrêt (hors séance) s'affiche, et on propose de
   * l'écrire au coach (le fil lève l'alerte à l'envoi). */
  const [blocked, setBlocked] = useState(/** @type {string|null} */ (null));
  const [phase, setPhase] = useState(/** @type {'input'|'busy'|'preview'|'done'} */ (kept && kept.res ? "preview" : "input"));
  const [res, setRes] = useState(/** @type {Analysis|null} */ (kept ? kept.res : null));
  const [checked, setChecked] = useState(/** @type {boolean[]} */ (kept ? kept.checked : []));
  /** Douleur dite sans note, à noter depuis l'aperçu (EQ-11). `then` : demandée par « Tout noter », qui suit. */
  const [rating, setRating] = useState(/** @type {{ zone: string, said: string, then?: boolean }|null} */ (null));
  const [score, setScore] = useState(/** @type {number|null} */ (null));
  const [done, setDone] = useState(/** @type {{ report: ApplyReport, token: any }|null} */ (null));
  const [edit, setEdit] = useState(/** @type {number|null} */ (null));
  /** Le coach vient d'être prévenu du malaise dicté. */
  const [told, setTold] = useState(false);
  const ac = useRef(/** @type {AbortController|null} */ (null));
  const alive = useRef(true);
  const scroller = useRef(/** @type {HTMLDivElement|null} */ (null));
  const online = aiAvailable();
  useEffect(() => () => { alive.current = false; }, []);
  // Le brouillon suit la saisie et l'aperçu ; il disparaît une fois noté (ou effacé).
  useEffect(() => {
    if (!me || phase === "busy") return;
    if (phase === "done" || !text.trim()) { KEPT = null; writeDraft(me.id, phase === "done" ? "" : text); return; }
    KEPT = { clientId: me.id, text, res: phase === "preview" ? res : null, checked: phase === "preview" ? checked : [], at: Date.now() };
    writeDraft(me.id, text);
  }, [me && me.id, text, res, checked, phase]);
  // Chaque étape (saisie, aperçu, reçu) commence en haut : le même cadre défilant sert aux trois.
  useEffect(() => { if (phase !== "busy" && scroller.current) scroller.current.scrollTop = 0; }, [phase]);

  const minute = Math.floor(now / 60000);
  const examples = useMemo(() => (me && mode === "demo" ? examplesFor(w, me.id, now) : []), [w, me, mode, minute]);
  // Essai à blanc (pur : rien n'est écrit) : où chaque ligne sera notée, et ce qui ne pourra pas l'être.
  const trial = useMemo(() => (me && res && phase === "preview"
    ? applyActionsReport(w, { clientId: me.id, date: res.ctx.date, text: res.text }, res.actions, Math.max(now, Date.now()))
    : null), [w, me, res, phase, minute]);
  const notable = res ? res.actions.map((_, i) => !trial || !trial.skipped.some(x => x.index === i)) : [];
  // Douleurs dites sans note et pas encore notées : à noter dans l'aperçu, puis « pas notées » dans le reçu (EQ-11).
  const toRate = useMemo(() => (res && (phase === "preview" || phase === "done") ? painsLeft(painsToRate(res.text, res.ctx.zones), res.actions) : []), [res, phase]);

  if (!me) return html`<div class="scroll sb-dict-scroll"><${TopBar} title="Dis-moi ce que tu as fait" fallback=${base} /><div class="page"><${Empty} icon="user" title="Profil introuvable" /></div></div>`;

  /** Analyse locale (repli honnête). @param {string} t @param {DicteeCtx} ctx @returns {Analysis|null} */
  const local = (t, ctx) => {
    const l = /** @type {any} */ (localDictee(t, /** @type {any} */ (ctx)));
    if (l && l.danger) { setBlocked(t); stop((l.danger && l.danger.kind) || l.kind || "autre", "repos"); return null; }
    const v = validateActions(l && Array.isArray(l.actions) ? l.actions : [], /** @type {any} */ (ctx));
    // Ce que l'analyse locale a déjà écarté (« Squat barre : répétitions ou durée ? ») s'affiche aussi : « Pas compris : … ».
    return { text: t, ctx, actions: v.ok, rejected: allRejected(l, v), reply: (l && l.reply) || "", ai: false, label: (l && l.label) || "analyse locale" };
  };
  /** En solo, pas de coach à prévenir : les notes au coach sont écartées dès l'aperçu. @param {Analysis} a */
  const solo = a => {
    if (coach) return a;
    const keep = a.actions.filter(x => x.type !== "note_coach");
    const out = a.actions.filter(x => x.type === "note_coach").map(() => ({ why: "pas de coach à prévenir : rien n'est envoyé" }));
    return { ...a, actions: keep, rejected: [...a.rejected, ...out] };
  };

  const analyze = async () => {
    const t = cleanText(text, MAX);
    if (!t || phase === "busy") return;
    const d = detectDanger(t);
    if (d) { setBlocked(t); stop(d.kind, "repos"); return; }
    setBlocked(null);
    setRestored(false);
    const ctx = dicteeCtx(store.get(), me.id, Date.now());
    if (!ctx) return;
    haptic("tap");
    /** @type {Analysis|null} */
    let a = null;
    if (online) {
      setPhase("busy");
      const ctl = new AbortController();
      ac.current = ctl;
      const r = await callAI("dictee", { text: t, ctx }, { signal: ctl.signal });
      ac.current = null;
      if (!alive.current) return;
      if (r.ok && r.result && r.result.danger) { setPhase("input"); setBlocked(t); stop(r.result.kind, "repos"); return; }
      if (r.ok && r.result) {
        const v = validateActions(r.result.actions, /** @type {any} */ (ctx));
        a = { text: t, ctx, actions: v.ok, rejected: v.rejected, reply: typeof r.result.reply === "string" ? r.result.reply : "", ai: true, label: "Rédigé par l'IA" };
      } else if (!r.ok && r.error && r.error.aborted) { setPhase("input"); return; }
      else {
        a = local(t, ctx);
        if (a) a = { ...a, note: "L'IA n'a pas répondu" };
      }
    } else a = local(t, ctx);
    if (!a) { setPhase("input"); return; }
    a = solo(a);
    // Mot d'alerte (VE-14) : la conduite passe en tête de l'aperçu, et la phrase n'est pas « pas comprise ».
    const read = healthRead(t);
    const alert = read && read.kind === "alerte" ? (read.malaise ? "malaise" : "doute") : undefined;
    a = { ...a, actions: byKind(a.actions), ...(alert ? { alert, rejected: a.rejected.filter(r => !heardAlert(r)), reply: a.ai && a.actions.length ? a.reply : "" } : {}) };
    setRes(a);
    setTold(false);
    setChecked(a.actions.map(() => true));
    setPhase("preview");
    haptic("tick");
  };

  /**
   * Note les lignes cochées. `list` et `marks` : l'aperçu avec la douleur notée juste avant, dans la feuille ouverte
   * par « Tout noter » (EQ-11). @param {Action[]} [list] @param {boolean[]} [marks]
   */
  const apply = (list, marks) => {
    if (!res) return;
    const all = list || res.actions;
    const ck = marks || checked;
    const acts = all.filter((_, i) => ck[i] && notable[i] !== false);
    if (!acts.length) return;
    if (list) { setRes({ ...res, actions: all }); setChecked(ck); }
    const t = Date.now();
    const ctx = { clientId: me.id, date: res.ctx.date, text: res.text };
    /** @type {ApplyReport|null} */
    let report = null;
    const token = store.update("Dictée notée", x => {
      const r = applyActionsReport(x, ctx, acts, t);
      if (!report) report = r;
      return r.world;
    });
    const rep = /** @type {ApplyReport} */ (report || applyActionsReport(store.get(), ctx, [], t));
    setDone({ report: rep, token });
    setPhase("done");
    const n = rep.applied.length;
    if (token && n) {
      haptic("success");
      toast(`${plural(n, "élément noté", "éléments notés")}.`, { tone: "ok", undo: () => { const ok = store.revert(token); if (ok) { setDone(null); setPhase("preview"); } return ok; } });
    } else haptic("warn");
  };
  const undoAll = () => {
    if (!done || !done.token) return;
    if (store.revert(done.token)) { haptic("tick"); toast("Annulé : rien n'est noté.", { icon: "undo-2" }); setDone(null); setPhase("preview"); }
    else toast("Impossible d'annuler : quelque chose a changé depuis.", { tone: "danger" });
  };
  const restart = () => { setText(""); setRes(null); setDone(null); setChecked([]); setEdit(null); setPhase("input"); KEPT = null; writeDraft(me.id, ""); };
  /**
   * Douleur notée depuis l'aperçu : une ligne « forme » de plus, cochée, sur le circuit de « J'ai mal ». Demandée par
   * « Tout noter » (EQ-11) : la douleur suivante sans note, s'il y en a une, sinon tout est noté.
   */
  const addPain = () => {
    if (!res || !rating || score === null) return;
    const v = validateActions([{ type: "forme", pain: { zone: rating.zone, score, note: rating.said } }], /** @type {any} */ (res.ctx));
    const a = v.ok[0];
    if (!a) { toast("Douleur impossible à noter ici : utilise « J'ai mal ».", { tone: "danger" }); return; }
    const actions = [...res.actions, a];
    const marks = [...checked, true];
    setRating(null);
    setScore(null);
    const next = rating.then ? painsLeft(toRate, actions)[0] : undefined;
    if (rating.then && !next) { apply(actions, marks); return; }
    setRes({ ...res, actions });
    setChecked(marks);
    haptic("success");
    if (next) setRating({ ...next, then: true });
  };
  /** « Tout noter » : une douleur dite sans note est demandée d'abord, pour ne pas la perdre sans le dire (EQ-11). */
  const noteAll = () => {
    if (!toRate.length) { apply(); return; }
    haptic("tick");
    setScore(null);
    setRating({ ...toRate[0], then: true });
  };
  /** Ligne modifiée dans la feuille : revalidée (bornes), puis cochée. @param {number} i @param {any} next */
  const saveEdit = (i, next) => {
    if (!res) return;
    const v = validateActions([next], /** @type {any} */ (res.ctx));
    const a = v.ok[0];
    if (!a) { toast("Chiffres impossibles : vérifie-les.", { tone: "danger" }); return; }
    setRes({ ...res, actions: res.actions.map((x, j) => (j === i ? a : x)) });
    setChecked(cs => cs.map((c, j) => (j === i ? true : c)));
    setEdit(null);
    haptic("success");
  };
  const cancel = () => { if (ac.current) ac.current.abort(); };
  /** Prévenir le coach d'un malaise dicté (K1), comme dans l'assistant : l'alerte s'annule, et se retire (« écrit »). */
  const warnCoach = () => {
    if (!res) return;
    const t = Date.now();
    const token = store.update(`Alerte pour ${coachName}`, x => E.reportAlert(x, { clientId: me.id, kind: "malaise", note: cleanText(res.text, 500), source: "texte" }, t));
    if (!token) { toast(`Impossible de prévenir ${coachName} d'ici. Écris-lui directement.`, { tone: "danger" }); return; }
    haptic("success");
    setTold(true);
    toast(alertLine(store.get(), coachName), { tone: unreached ? "info" : "ok", icon: unreached ? "smartphone" : "shield-alert", undo: () => { const ok = store.revert(token); if (ok) setTold(false); return ok; } });
  };
  const alertCard = res && res.alert ? html`<div class="sb-dict-alert"><${Notice} tone=${res.alert === "malaise" ? "danger" : "info"} icon=${res.alert === "malaise" ? "shield-alert" : "info"}
      title=${res.alert === "malaise" ? "D'abord, prends soin de toi" : undefined}
      action=${html`<div class="hstack wrap" style="--gap:8px"><a class="btn secondary sm" href="tel:15"><${Icon} name="phone" />Appeler le 15</a>
        ${res.alert === "malaise" && coach && !told && html`<${Button} kind="danger-soft" size="s" icon="shield-alert" onClick=${warnCoach}>Prévenir ${coachName}<//>`}</div>`}>
    ${res.alert === "malaise" ? MALAISE_DO : DOUBT_DO}${told ? ` ${alertLine(w, coachName)}` : ""}
  <//></div>` : null;

  const top = html`<${TopBar} title="Dis-moi ce que tu as fait" fallback=${base} />`;
  /** Basculer une case. @param {number} i @param {boolean} v */
  const pick = (i, v) => setChecked(cs => cs.map((c, j) => (j === i ? v : c)));

  /* ---------- Reçus ---------- */
  if (phase === "done" && done && res) {
    const { report } = done;
    const n = report.applied.length;
    const main = report.applied.some(x => x.link === "seance") ? linkOf("seance", base, coachName) : null;
    const lost = unclearLines(res.rejected.filter(r => !/^pas de coach/.test(r.why)));
    return html`<div class="scroll sb-dict-scroll" ref=${scroller}>${top}<div class="page sb-dict">
      <div class=${`sb-done${n ? "" : " none"}`}>
        <span class="sb-done-ico" aria-hidden="true"><${Icon} name=${n ? "circle-check" : "info"} /></span>
        <h2 class="h2">${n ? `${plural(n, "élément noté", "éléments notés")}` : "Rien n'a été noté"}</h2>
        <p class="sub">${n ? "Rangé au bon endroit. Tu peux tout annuler." : "Rien ne correspondait à ta journée : voici pourquoi."}</p>
      </div>
      ${report.started && html`<div class="mt16"><${Notice} tone="ok" icon="dumbbell" title=${`Ta séance « ${report.started.name} » est commencée.`}
        action=${html`<${Button} kind="secondary" iconRight="chevron-right" onClick=${() => nav.go(`${base}/seance/aujourdhui`)}>Continuer ma séance<//>`}>
        Les séries dictées y sont déjà. Termine-la quand tu as fini.
      <//></div>`}
      ${n > 0 && html`<section class="section">
        <div class="section-head"><h3 class="h3">Noté</h3></div>
        <${List} label="Ce qui a été noté">
          ${report.applied.map(x => {
            const l = look(x.action);
            const go = linkOf(x.link, base, coachName);
            const t = titleOf(x.action, res.ctx);
            const figures = x.action.type === "repas" ? mealFigures(/** @type {any} */ (x.action), showNums) : "";
            const sub = [x.free ? "Hors programme" : "", figures, go.label].filter(Boolean).join(" · ");
            return html`<${Row} key=${`a${x.index}`} icon=${l.icon} tone=${l.tone} title=${t} sub=${sub}
              onClick=${() => nav.go(go.to)} label=${`${t}${x.free ? ", hors programme" : ""} : ${go.label}`} />`; })}
        <//>
      </section>`}
      ${(report.skipped.length > 0 || toRate.length > 0) && html`<section class="section">
        <div class="section-head"><h3 class="h3">Pas noté</h3></div>
        <${List} label="Ce qui n'a pas été noté">
          ${report.skipped.map(x => html`<${Row} key=${`s${x.index}`} icon="info" tone="neutral"
            title=${titleOf(x.action, res.ctx)} sub=${x.why} />`)}
          ${toRate.map(p => html`<${Row} key=${`p${p.zone}`} icon="triangle-alert" tone="warn" title=${`Douleur ${E.zoneAu(p.zone)}`} sub=${PAIN_NOT_NOTED} />`)}
        <//>
      </section>`}
      ${coach && lost.length > 0 && html`<div class="mt16"><${Notice} tone="info" icon="circle-help"
          title=${`Pas compris : ${lost.slice(0, 3).join(", ")}${lost.length > 3 ? "…" : ""}`}
          action=${html`<${Button} kind="secondary" icon="message-circle" onClick=${() => nav.go(`${base}/fil?texte=${encodeURIComponent(res.text)}`)}>Le dire à ${coachName}<//>`}>
        Ton texte est repris dans le fil : tu le relis avant d'envoyer.
      <//></div>`}
      <div class="sb-dict-actions">
        ${main && html`<${Button} kind="primary" size="l" block iconRight="chevron-right" onClick=${() => nav.go(main.to)}>${main.label}<//>`}
        <${Button} kind=${main ? "secondary" : "primary"} size="l" block icon="mic" onClick=${restart}>Dicter autre chose<//>
        ${done.token && n > 0 && html`<${Button} kind="ghost" block icon="undo-2" onClick=${undoAll}>Tout annuler<//>`}
      </div>
    </div></div>`;
  }

  /* ---------- Aperçu ---------- */
  if (phase === "preview" && res) {
    const total = notable.filter(Boolean).length;
    const count = checked.filter((c, i) => c && notable[i]).length;
    const all = count === total;
    const lines = unclearLines(res.rejected);
    const redo = res.rejected.some(r => !/^pas de coach/.test(r.why));
    const freeAt = new Set(trial ? trial.applied.filter(x => x.free).map(x => x.index) : []);
    const whyAt = new Map(trial ? trial.skipped.map(x => [x.index, x.why]) : []);
    const editing = edit !== null && res.actions[edit] ? res.actions[edit] : null;
    return html`<div class="scroll sb-dict-scroll" ref=${scroller}>${top}<div class="page sb-dict">
      ${alertCard}
      <div class="sb-ai-reply">
        <span class="sb-ai-mark" aria-hidden="true"><${Icon} name="sparkles" /></span>
        <div class="grow stack" style="--gap:6px">
          <div class="hstack wrap" style="--gap:8px"><span class="strong">${who}</span>
            ${res.ai ? html`<${AiBadge} />` : html`<${Badge} icon="scan-text">Analyse locale<//>`}</div>
          <p class="sb-ai-text">${(!SAYS_SAVED.test(res.reply) && frSpace(res.reply)) || (res.actions.length ? "Voici ce que j'ai compris. Touche une ligne pour la corriger, décoche ce qui est faux." : res.alert ? "Rien d'autre à noter dans ce que tu as dit." : "Je n'ai rien reconnu à noter.")}</p>
          ${res.ai && (res.actions.length > 0 || toRate.length > 0) && html`<p class="xs sb-dict-pending"><${Icon} name="info" />Rien n'est encore noté tant que tu ne valides pas.</p>`}
        </div>
      </div>
      ${res.note && html`<div class="mt12"><${Notice} tone="info" icon="cloud-off"
          action=${online ? html`<${Button} kind="secondary" icon="rotate-ccw" onClick=${analyze}>Réessayer avec l'IA<//>` : null}>
        ${res.note} : analyse faite sur ton téléphone, en plus simple.
      <//></div>`}
      <blockquote class="sb-said pre">${res.text}</blockquote>
      ${res.actions.length > 0
        ? html`<section class="section">
            <div class="section-head"><h2 class="h3">À noter</h2><span class="small muted tnum">${count} sur ${total}</span></div>
            <${List} label="Ce que l'assistant a compris">
              ${res.actions.map((a, i) => {
                const l = look(a);
                const d = titleOf(a, res.ctx);
                if (!notable[i]) {
                  return html`<${Row} key=${i} icon="circle-x" tone="neutral" title=${d} sub=${`Ne sera pas noté : ${lower1(whyAt.get(i) || "impossible aujourd'hui.")}`} />`;
                }
                const canEdit = EDITABLE.has(a.type);
                const sub = a.type === "note_coach" && coachName ? `Message à ${coachName}`
                  : a.type === "repas" ? mealFigures(/** @type {any} */ (a), showNums) || l.where
                  : freeAt.has(i) ? "Hors programme : ta séance du jour ne change pas"
                  : l.where;
                return html`<${Row} key=${i} icon=${l.icon} tone=${l.tone} title=${d} sub=${sub}
                  tap=${(/** @type {MouseEvent} */ e) => {
                    if (e.target instanceof Element && e.target.closest(".check, a, button")) return;
                    haptic("tick");
                    if (canEdit) setEdit(i); else pick(i, !checked[i]);
                  }}
                  right=${html`${canEdit && html`<${IconButton} icon="pencil" label=${`Corriger : ${d}`} onClick=${() => setEdit(i)} />`}<${Check} checked=${!!checked[i]} onChange=${v => pick(i, v)} label=${`Noter : ${d}`} />`} />`;
              })}
            <//>
          </section>`
        : toRate.length || res.alert ? null : html`<${Empty} icon="scan-text" title="Rien à noter" text="Essaie avec des chiffres : « squat 3 × 8 à 60 kg, bien dormi, midi riz poulet »." />`}
      ${toRate.length > 0 && html`<section class="section">
        <div class="section-head"><h2 class="h3">Douleur à noter ?</h2></div>
        <${List} label="Douleurs dites sans note">
          ${toRate.map(p => html`<${Row} key=${p.zone} icon="triangle-alert" tone="warn" title=${`Douleur ${E.zoneAu(p.zone)}`}
            sub=${PAIN_TO_RATE} onClick=${() => { haptic("tick"); setScore(null); setRating(p); }} />`)}
        <//>
      </section>`}
      ${lines.length > 0 && html`<div class="sb-rejected-box">
        <ul class="sb-rejected" aria-label="Pas compris">${lines.map(l => html`<li key=${l}><${Icon} name="circle-help" /><span>Pas compris : ${l}</span></li>`)}</ul>
        ${redo && html`<p class="xs muted sb-rejected-hint">Redis-le autrement avec « Modifier le texte »${coach ? `, ou dis-le à ${coachName} une fois le reste noté` : ""}.</p>`}
      </div>`}
      <div class="sb-dict-actions">
        ${total > 0 && html`<${Button} kind="primary" size="l" block icon="check" disabled=${count === 0} onClick=${noteAll}>
          ${all ? "Tout noter" : count ? `Noter ${plural(count, "élément")}` : "Coche au moins un élément"}
        <//>`}
        <${Button} kind="secondary" size="l" block icon="pencil" onClick=${() => setPhase("input")}>Modifier le texte<//>
      </div>
      <p class="xs muted text-center sb-dict-note"><${Icon} name=${res.ai ? "lock" : "smartphone"} />${res.ai ? "Analysé par l'IA d'Anthropic (États-Unis). Rien n'est noté sans ton accord." : LOCAL_NOTE}</p>
    </div></div>
    ${editing && html`<${EditSheet} key=${edit} action=${editing} showNumbers=${showNums}
      onClose=${() => setEdit(null)} onSave=${(/** @type {any} */ next) => saveEdit(/** @type {number} */ (edit), next)}
      onSkip=${() => { pick(/** @type {number} */ (edit), false); setEdit(null); }} />`}
    ${rating && html`<${Sheet} open=${true} onClose=${() => setRating(null)} title=${`Douleur ${E.zoneAu(rating.zone)}`}
      footer=${rating.then
        ? html`<${Button} kind="secondary" onClick=${() => { setRating(null); apply(); }}>Ne pas la noter<//><${Button} icon="check" disabled=${score === null} onClick=${addPain}>Noter<//>`
        : html`<${Button} kind="secondary" onClick=${() => setRating(null)}>Annuler<//><${Button} icon="check" disabled=${score === null} onClick=${addPain}>Ajouter<//>`}>
      <div class="stack" style="--gap:12px">
        ${rating.then && html`<p class="small">Tu as parlé d'une douleur sans dire à quel point. Donne-lui une note pour la noter avec le reste.</p>`}
        <blockquote class="sb-said pre">${rating.said}</blockquote>
        <div class="sa-q">À quel point ? <span class="sa-q-word">${score === null ? "De 1 (gêne légère) à 10 (très forte)" : `${score}/10 · ${painWord(score)}`}</span></div>
        <${PainScale} score=${score} onPick=${setScore} />
        <p class="xs muted">Notée dans ta forme du jour, comme avec « J'ai mal » : si elle est forte, ta séance s'adapte${coachName && !unreached ? ` et ${coachName} reçoit une alerte` : ""}.${unreached ? ` Démo${NB}: rien ne part de ce téléphone, préviens ${coachName} toi-même.` : ""}</p>
      </div>
    <//>`}`;
  }

  /* ---------- Saisie ---------- */
  const busy = phase === "busy";
  const len = text.length;
  // « Hors ligne » seulement si le téléphone l'est vraiment ; sinon, c'est l'IA qui manque (K16).
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;
  /** @param {string} ex */
  const addExample = ex => { haptic("tick"); setText(t => (t.trim() ? `${t.trim().replace(/[.,;]$/, "")}, ${ex}` : ex).slice(0, MAX)); };
  return html`<div class="scroll sb-dict-scroll" ref=${scroller}>${top}<div class="page sb-dict">
    <p class="sub sb-dict-lead">Raconte comme tu parles : séance, forme, repas. ${who} range tout au bon endroit, et tu valides.</p>
    ${restored && text.trim() && !busy && html`<div class="mt12"><${Notice} tone="info" icon="file-text"
      action=${html`<${Button} kind="ghost" size="s" icon="x" onClick=${restart}>Effacer<//>`}>Ton texte d'avant est gardé : rien n'a encore été noté.<//></div>`}
    <div class=${`sb-dict-box${busy ? " busy" : ""}`}>
      <${TextArea} value=${text} onInput=${setText} rows=${6} maxLength=${MAX} placeholder=${PLACEHOLDER} autoFocus=${true}
        label="Ce que tu as fait" onSubmit=${analyze} />
      <div class="sb-dict-foot">
        <span aria-hidden="true"></span>
        <span class=${`xs tnum sb-count${len > MAX - 200 ? " warn" : ""}`}>${num(len, 0)} / ${num(MAX, 0)}</span>
      </div>
    </div>
    <${DictMic} onSaid=${(/** @type {string} */ s) => setText(t => appendSaid(t, s, MAX))} disabled=${busy} />
    ${blocked && blocked === cleanText(text, MAX) && html`<div class="mt12"><${Notice} tone="warn" icon="shield-alert"
      action=${coach && !unreached ? html`<${Button} kind="secondary" icon="message-circle" onClick=${() => { dangerAlreadyShown(blocked); nav.go(`${base}/fil?texte=${encodeURIComponent(blocked)}`); }}>Écrire à ${coachName}<//>` : null}>
      ${!coach ? "Rien n'est noté : ce que tu décris peut être un signe grave. Parles-en à un médecin."
        : unreached ? `Rien n'est noté : ce que tu décris peut être un signe grave. Préviens ${coachName} toi-même (SMS ou appel)${NB}: rien ne part de ce téléphone (démo).`
        : `Rien n'est noté : ce que tu décris peut être un signe grave. Dis-le à ${coachName}, qui recevra une alerte.`}
    <//></div>`}
    ${examples.length > 0 && !busy && html`<div class="sb-examples">
      <div class="eyebrow">Exemples</div>
      <${Chips} label="Exemples à essayer">${examples.map(ex => html`<${Chip} key=${ex} icon="plus" onClick=${() => addExample(ex)}>${ex}<//>`)}<//>
    </div>`}
    ${!online && html`<div class="mt12"><${Notice} tone="info" icon=${offline ? "wifi-off" : "smartphone"}>${offline
      ? "Hors ligne : l'analyse se fait sur ton téléphone, en plus simple."
      : "L'IA n'est pas disponible : l'analyse se fait sur ton téléphone, en plus simple."}<//></div>`}
    <div class="sb-dict-actions">
      <${Button} kind="primary" size="l" block icon="wand-sparkles" loading=${busy} disabled=${!text.trim()} onClick=${analyze}>
        ${busy ? `${who} lit ta journée…` : "Analyser"}
      <//>
      ${busy && html`<${Button} kind="ghost" block onClick=${cancel}>Annuler<//>`}
    </div>
    <p class="xs muted text-center sb-dict-note"><${Icon} name=${online ? "lock" : "smartphone"} />${online ? AI_NOTE : "L'analyse se fait sur ton téléphone. Rien n'est noté sans ton accord."}</p>
  </div></div>`;
}

/** Le morceau « pas compris » est le mot d'alerte lui-même, déjà traité en tête. @param {{ raw?: unknown }} r */
const heardAlert = r => { const t = r.raw && typeof r.raw === "object" ? /** @type {any} */ (r.raw).text : ""; const h = typeof t === "string" ? healthRead(t) : null; return !!h && h.kind === "alerte"; };

/** Première lettre en minuscule (« Ta séance… » → « ta séance… »). @param {string} t */
const lower1 = t => (t ? t[0].toLowerCase() + t.slice(1) : t);

/**
 * Corriger une ligne de l'aperçu avant de la noter : séries, répétitions (ou durée, ou distance) et charge d'une série ;
 * poids d'une pesée ; description et chiffres estimés d'un repas. − / + et saisie directe.
 * @param {{ action: any, showNumbers: boolean, onClose: () => void, onSave: (a: any) => void, onSkip: () => void }} p
 */
function EditSheet({ action, showNumbers, onClose, onSave, onSkip }) {
  const [v, setV] = useState(() => ({ ...action }));
  /** @param {any} patch */
  const set = patch => setV(x => ({ ...x, ...patch }));
  const ex = action.type === "serie" ? getExercise(action.exerciseId) : null;
  const unit = v.sec !== undefined ? "sec" : v.m !== undefined ? "m" : "reps";
  // Durée : saisie en secondes pour un effort court (gainage), en minutes à partir de 3 min (footing, vélo) ; 6 h au plus.
  const [scale, setScale] = useState(() => durScale(action.sec));
  /** Change de mesure en gardant le nombre (l'IA a pu lire « 30 » en répétitions au lieu de secondes). @param {'reps'|'sec'|'m'} u */
  const measure = u => {
    const n = unit === "sec" ? v.sec : unit === "m" ? v.m : v.reps;
    const { reps, sec, m, ...rest } = v;
    const keep = Number.isFinite(n) && n >= 1 ? Math.round(n) : u === "sec" ? 30 : u === "m" ? 1000 : 8;
    const next = Math.min(u === "reps" ? 200 : u === "sec" ? DUR_MAX : 100000, keep);
    if (u === "sec") setScale(durScale(next));
    setV({ ...rest, [u]: next });
  };
  /** Secondes ↔ minutes, en gardant le nombre (« 10 » lu en secondes alors que c'était 10 minutes). */
  const rescale = () => { const r = switchScale(v.sec, scale); setScale(r.scale); set({ sec: r.sec }); };
  const inMin = scale === "min";
  const durN = durField(v.sec, scale);
  const durSoit = durHint(v.sec, scale);
  const save = () => {
    /** @type {any} */
    const next = {};
    for (const [k, x] of Object.entries(v)) if (x !== undefined && x !== null && x !== "") next[k] = x;
    onSave(next);
  };
  const title = action.type === "serie" ? (ex ? ex.name : String(action.exercise || "Série")) : action.type === "poids" ? "Pesée" : "Repas";
  /** @param {string} k @param {any} control */
  const field = (k, control) => html`<div class="sb-field"><span class="sb-field-k">${k}</span>${control}</div>`;
  return html`<${Sheet} open=${true} onClose=${onClose} title=${title}
    footer=${html`<${Button} kind="ghost" onClick=${onSkip}>Ne pas noter<//><${Button} icon="check" onClick=${save}>Valider<//>`}>
    <div class="stack sb-edit" style="--gap:14px">
      ${action.type === "serie" && html`
        ${field("Séries", html`<${Stepper} value=${Number.isFinite(v.sets) ? v.sets : 1} onChange=${x => set({ sets: Math.round(x || 1) })}
          step=${1} min=${1} max=${20} decimals=${0} label="Nombre de séries" />`)}
        <${Segmented} value=${unit} onChange=${measure} label="Ce que tu as compté"
          options=${[{ value: "reps", label: "Répétitions" }, { value: "sec", label: "Durée" }, { value: "m", label: "Distance" }]} />
        ${unit === "reps" && field("Répétitions", html`<${Stepper} value=${v.reps} onChange=${x => set({ reps: Math.round(x || 1) })}
          step=${1} min=${1} max=${200} decimals=${0} label="Répétitions par série" />`)}
        ${unit === "sec" && field("Durée", html`<${Stepper} value=${durN} onChange=${x => set({ sec: durFromField(x, scale) })}
          step=${inMin ? (durN >= 20 ? 5 : 1) : 5} min=${1} max=${inMin ? DUR_MAX / 60 : DUR_MAX} decimals=${0}
          unit=${inMin ? "min" : "s"} label=${inMin ? "Durée en minutes" : "Durée en secondes"} />`)}
        ${unit === "sec" && html`<div class="sb-dur-row">
          <span class="xs muted">${durSoit && `Soit ${durSoit}`}</span>
          <${Button} kind="ghost" size="s" onClick=${rescale}>${inMin ? "Saisir en secondes" : "Saisir en minutes"}<//>
        </div>`}
        ${(unit === "m" || (unit === "sec" && v.m !== undefined)) && field("Distance", html`<${Stepper} value=${v.m} onChange=${x => set({ m: Math.round(x || 1) })}
          step=${50} min=${1} max=${100000} decimals=${0} unit="m" label="Distance en mètres" />`)}
        ${(unit === "reps" || Number.isFinite(v.kg)) && field("Charge", html`<${Stepper} value=${Number.isFinite(v.kg) ? v.kg : null} allowEmpty=${true}
          onChange=${x => set({ kg: x === null ? undefined : x })} step=${E.incrementFor(ex)} min=${0} max=${500} decimals=${2} unit="kg" label="Charge" />`)}
        ${(unit === "reps" || Number.isFinite(v.kg)) && html`<p class="xs muted">Vide : sans charge.</p>`}`}
      ${action.type === "poids" && field("Poids", html`<${Stepper} value=${v.kg} onChange=${x => set({ kg: x || action.kg })}
        step=${0.1} min=${25} max=${350} decimals=${1} unit="kg" label="Poids" />`)}
      ${action.type === "repas" && html`
        <${Field} label="Ce que tu as mangé"><${Input} value=${v.label || ""} onInput=${(/** @type {string} */ x) => set({ label: x })} maxLength=${120} label="Ce que tu as mangé" /><//>
        ${showNumbers && field("Calories", html`<${Stepper} value=${Number.isFinite(v.kcal) ? v.kcal : null} allowEmpty=${true}
          onChange=${x => set({ kcal: x === null ? undefined : Math.round(x) })} step=${10} min=${0} max=${5000} decimals=${0} unit="kcal" label="Calories estimées" />`)}
        ${showNumbers && field("Protéines", html`<${Stepper} value=${Number.isFinite(v.protein) ? v.protein : null} allowEmpty=${true}
          onChange=${x => set({ protein: x === null ? undefined : Math.round(x) })} step=${1} min=${0} max=${400} decimals=${0} unit="g" label="Protéines estimées" />`)}
        ${showNumbers && html`<p class="xs muted">Estimation à ± 25 % : corrige si tu connais les vrais chiffres.</p>`}`}
    </div>
  <//>`;
}

/**
 * Exemples cliquables tirés du monde (séance du jour, habitudes, dernière pesée) : rien d'inventé hors contexte.
 * @param {import("../../lib/types.js").World} w @param {string} clientId @param {number} now
 * @returns {string[]}
 */
function examplesFor(w, clientId, now) {
  const c = E.clientOf(w, clientId);
  if (!c) return [];
  const out = [];
  const plan = E.todayFor(w, clientId, now);
  const it = plan && plan.kind === "seance"
    ? plan.items.find(i => i && i.unit === "reps" && (i.blockType === "series" || i.blockType === "superset") && Array.isArray(i.sets) && i.sets.length)
    : null;
  if (it) {
    const reps = (it.target && Number.isFinite(it.target.reps) ? it.target.reps : it.sets[0].reps) || 8;
    const kg = it.target && Number.isFinite(it.target.kg) && it.target.kg > 0 ? it.target.kg : null;
    out.push(`${it.name} ${it.sets.length} séries de ${reps}${kg ? ` à ${num(kg, 2)} kg` : ""}, bien dormi`);
  } else out.push("Bien dormi, pleine forme");
  out.push(c.level === "essentiel" ? "Midi : riz poulet" : "Midi : riz poulet et salade");
  const habits = Array.isArray(c.habits) ? c.habits : [];
  if (habits.length && c.level !== "essentiel") out.push(`${habits[0]} : fait`);
  // « Séance finie » seule ne note rien sans séries (dictation-apply.js) : proposée seulement pendant une séance commencée.
  const live = E.sessionInProgress(w, clientId, now);
  if (live && (live.log.sets || []).length > 0) out.push("Séance finie, dure mais bien, effort 8 sur 10");
  return out.slice(0, 4);
}
