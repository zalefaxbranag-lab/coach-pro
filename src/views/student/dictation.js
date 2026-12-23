// @ts-check
/**
 * « Dis-moi ce que tu as fait » : l'élève raconte (dictée du clavier ou texte), l'assistant comprend, l'élève coche,
 * l'app note tout d'un coup, au bon endroit, et tout s'annule d'un geste.
 * Étapes : saisie → analyse (IA annulable, sinon analyse locale, libellée) → aperçu (une ligne par action, cochée,
 * modifiable : toucher une série ouvre séries, répétitions ou durée, charge) → reçus (liens vers la séance, la forme,
 * la journée, les progrès, le fil). L'aperçu dit où chaque ligne sera notée (séance du jour, hors programme) et ce
 * qui ne pourra pas l'être : il ne promet que ce que « Tout noter » notera.
 * Un autre jour (« hier », « lundi », VE-12) : le texte est lu jour par jour (dictation-days.js), l'aperçu range les lignes
 * par jour, et demande le jour quand il n'est pas sûr ; rien d'un autre jour n'est noté aujourd'hui.
 * Sécurité : `healthRead` avant toute analyse (écran d'arrêt, aucun appel). Un mot d'alerte sans signe grave net (« j'ai
 * la tête qui tourne », « des vertiges », « je suis essoufflée »), une crainte (« si je fais un malaise ? ») ou un signe chez
 * quelqu'un d'autre : la même lecture que le fil et l'assistant (`healthRead`, VE-14, ELV-02), et la même carte en tête de
 * l'aperçu (health-said.js), jamais « Rien à noter » ; le reste de la dictée se note comme d'habitude.
 * Ce qui se comprend sans se noter ici (ses règles, une séance pas faite, un repas sauté…) : une carte « À savoir » dit quoi faire
 * (dictation-hints.js), jamais « Pas compris ».
 */
import { html, useState, useEffect, useLayoutEffect, useMemo, useRef } from "../../lib/html.js";
import * as E from "../../engine/index.js";
import { store, useWorld, useNow } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { cap, cleanText, num, plural } from "../../lib/format.js";
import { NB } from "./settings-words.js";
import { callAI, aiAvailable } from "../../ai/relay.js";
import { validateActions, describeAction } from "../../ai/actions.js";
import { localDictee } from "../../ai/fallback.js";
import { healthRead, isAlarm, stopFor } from "../../ai/health-read.js";
import { addDays, calendarKey, fmtLong, partsIn } from "../../lib/dates.js";
import { TopBar, Button, IconButton, TextArea, Input, Field, Check, Chip, Chips, Notice, AiBadge, Badge, Empty, List, Row, Stepper, Segmented } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { Icon } from "../../ui/icons.js";
import { useToast, useStopScreen } from "../../ui/screen.js";
import { dicteeCtx } from "./dictation-ctx.js";
import { applyActionsReport } from "./dictation-apply.js";
import { doubtOf, stillUnread, DoubtLine } from "./dictation-doubt.js";
import { getExercise } from "../../domain/exercises.js";
import { measureOf } from "../../domain/measures.js";
import { allRejected, byKind, unclearLines, lacksCount, mealSub, showMealNumbers, DUR_MAX, durScale, durField, durFromField, durHint, switchScale, painsLeft, spellNone, wasPain, PAIN_TO_RATE, PAIN_NOT_NOTED } from "./dictation-text.js";
import { HintCards, asksBack, checkAI, hintsOf, wantsMore } from "./dictation-hints.js";
import { sameLine, withSame } from "./dictation-same.js";
import { sameWhen } from "./meal-again.js";
import { useMoveFlow } from "./move-entry.js";
import { DictMic, appendSaid } from "./dictation-mic.js";
import { ctxOn, dated, dayGroups, joinReads, ratesOf, splitDays } from "./dictation-days.js";
import { DayAsk, DayHead } from "./dictation-day-ui.js";
import { ofPast, pastWord } from "./past-words.js";
import { frSpace } from "./thread-model.js";
import { PainScale } from "./session-ui.js";
import { painWord } from "./session-plan.js";
import { LS_PREFIX } from "../../config.js";
import { coachUnreached, awareLine, painDayText } from "./coach-reach.js";
import { TellCoach } from "./reach-sheet.js";
import { askWho } from "./danger-ask.js";
import { HealthSaid, useFieldSaid, saidDone } from "./health-said.js";
import { heardDark, withoutGrave } from "./listen.js";
import { stopEcho } from "./echo.js";
import { SevereAdvice, painsToTell } from "./severe-steps.js";
import { SaidAsk, SaidNotice } from "./weight-care.js";

/** @typedef {import("../../lib/types.js").Action} Action */
/** @typedef {import("./dictation-ctx.js").DicteeCtx} DicteeCtx */
/** @typedef {import("./dictation-apply.js").ApplyReport} ApplyReport */
/** @typedef {import("./dictation-days.js").DayPart} DayPart */
/** @typedef {import("./dictation-days.js").ActionDay} ActionDay */
/**
 * `note` : l'IA n'a pas répondu, l'analyse locale a pris le relais (dit dans l'aperçu, pas dans un toast qui
 * couvrirait les boutons). `parts` : le texte, jour par jour (chaque action porte le jour du sien, `day`).
 * `heard` : ce que le texte dit de la santé (mot d'alerte, crainte d'un signe, signe chez quelqu'un d'autre) : sa carte passe
 * en tête de l'aperçu. `born` : une grossesse ou un accouchement récent (E5-05) ; false : « Ce n'est pas ça ».
 * @typedef {{ text: string, ctx: DicteeCtx, actions: import("./dictation-days.js").DatedAction[], rejected: { raw?: unknown, why: string, hint?: import("../../ai/hints.js").HintSaid }[], reply: string,
 *   ai: boolean, label: string, note?: string, parts?: DayPart[], heard?: import("../../ai/health-read.js").HealthRead, answered?: boolean, born?: boolean }} Analysis
 */
/** Morceaux lus par l'IA dans une même dictée, au plus (un appel par jour dit) ; au-delà, l'analyse du téléphone. */
const MAX_CALLS = 4;

const MAX = 2000;
const PLACEHOLDER = "Squat 3 séries de 8 à 60 kg, bien dormi, midi : riz poulet";
/** Texte honnête quand le texte part à l'IA (K17). */
const AI_NOTE = "Le texte passe par l'IA d'Anthropic (États-Unis), qui peut le garder jusqu'à 30 jours sans s'en servir pour apprendre. Rien n'est noté sans ton accord.";
const LOCAL_NOTE = "Analysé sur ton téléphone. Rien n'est noté sans ton accord.";
/** Lignes modifiables dans l'aperçu. */
const EDITABLE = new Set(["serie", "poids", "mesure", "repas"]);

/* ---------- Brouillon (EQ-10) : partir sans « Tout noter » ne perd rien ---------- */
/** L'aperçu en cours (texte, analyse, cases), gardé en mémoire le temps de la visite : revenir le retrouve tel quel,
 * sans rappeler l'IA. `said` : quand le texte a été dit. @type {{ clientId: string, text: string, res: Analysis|null, checked: boolean[], at: number, said: number }|null} */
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
/** Quand le texte gardé a été dit (0 : aucun). « Bien dormi » écrit hier soir parle d'hier (VE-12). @param {string} clientId @returns {number} */
function draftSaid(clientId) {
  try { const v = JSON.parse(localStorage.getItem(`${LS_PREFIX}dictee-brouillon.${clientId}`) || "null"); return v && readDraft(clientId) ? (typeof v.said === "number" ? v.said : v.at) : 0; } catch { return 0; }
}
/** @param {string} clientId @param {string} text @param {number} [said] */
function writeDraft(clientId, text, said = Date.now()) {
  try {
    if (text.trim()) localStorage.setItem(`${LS_PREFIX}dictee-brouillon.${clientId}`, JSON.stringify({ text: text.slice(0, MAX), at: Date.now(), said }));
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
  const text = pendingDictationText(clientId), said = kept ? kept.said : draftSaid(clientId);
  if (kept) KEPT = null;
  writeDraft(clientId, "");
  return () => {
    if (kept) KEPT = { ...kept, at: Date.now() };
    if (text) writeDraft(clientId, text, said || undefined);
  };
}
/** Une réponse qui dit « c'est noté » avant « Tout noter » ment (ancienne version du relais) : texte par défaut. */
const SAYS_SAVED = /\b(?:c[’']est|j[’']ai|tout est|bien) (?:bien |tout )?(?:not[ée]e?s?|enregistr[ée]e?s?)(?![a-zà-ÿ])/i;

/** Icône, ton et destination d'une action. @param {any} a */
function look(a) {
  switch (a && a.type) {
    case "serie": return { icon: "dumbbell", tone: "accent", where: "Séance du jour" };
    case "seance_faite": return { icon: "circle-check", tone: "ok", where: "Fin de séance" };
    case "forme": return a.pain && a.pain.score > 0 ? { icon: "triangle-alert", tone: "warn", where: "Forme du jour · douleur signalée" }
      : { icon: a.pain || (a.noPain && a.sleep === undefined && a.energy === undefined && a.sleepH === undefined) ? "circle-check" : "moon", tone: "accent", where: "Forme du jour" };
    case "repas": return { icon: "utensils", tone: "accent", where: "Repas du jour" };
    case "poids": return { icon: "scale", tone: "accent", where: "Pesée" };
    case "mesure": return { icon: "ruler", tone: "accent", where: "Mensurations" };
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
  /** Le texte retrouvé et l'heure où il a été dit : tel quel, il parle encore de ce jour-là (VE-12). */
  const origin = useRef({ text, said: (kept ? kept.said : me ? draftSaid(me.id) : 0) || Date.now() });
  const [phase, setPhase] = useState(/** @type {'input'|'busy'|'preview'|'done'} */ (kept && kept.res ? "preview" : "input"));
  const [res, setRes] = useState(/** @type {Analysis|null} */ (kept ? kept.res : null));
  const [checked, setChecked] = useState(/** @type {boolean[]} */ (kept ? kept.checked : []));
  /** Douleur dite sans note, à noter depuis l'aperçu (EQ-11). `then` : demandée par « Tout noter », qui suit. */
  const [rating, setRating] = useState(/** @type {{ zone: string, said: string, day?: ActionDay, then?: boolean }|null} */ (null));
  const [score, setScore] = useState(/** @type {number|null} */ (null));
  const [done, setDone] = useState(/** @type {{ report: ApplyReport, token: any }|null} */ (null));
  const [edit, setEdit] = useState(/** @type {number|null} */ (null));
  /** La série à compléter (« j'ai fait des squats »), et son jour. */
  const [fill, setFill] = useState(/** @type {{ start: any, day?: any }|null} */ (null));
  /** Jour à choisir pour ces lignes (VE-12). `then` : demandé par « Tout noter », qui suit. */
  const [asking, setAsking] = useState(/** @type {{ ids: number[], then?: boolean }|null} */ (null));
  /** Un repas corrigé à la main qui parle d'un signe (« rien, j'ai vomi ») : la même carte, au même endroit (ELV-02). */
  const mealSaid = useFieldSaid(me);
  const ac = useRef(/** @type {AbortController|null} */ (null));
  const alive = useRef(true);
  const scroller = useRef(/** @type {HTMLDivElement|null} */ (null));
  const online = aiAvailable();
  /** « J'ai pas pu faire ma séance » : la déplacer d'ici. */
  const flow = useMoveFlow({ w, me, now, base, mode });
  useEffect(() => () => { alive.current = false; }, []);
  /** Une grossesse dite ici ou ailleurs, que l'app compte déjà. */
  const care = me ? E.pregnancyCare(me) : null;
  /** Compris, mais ça ne se note pas ici : une carte pour chaque chose. */
  const hints = useMemo(() => (res ? hintsOf(res) : []), [res]);
  /** Rien n'est à noter, et tout ce qui a été dit a eu sa suite (« Prévenir Léa », la douleur notée, la grossesse comptée, une carte « À savoir » sans question) : le texte n'attend plus. */
  const spent = !!(me && res && cleanText(text, MAX) === res.text && nothingLeft(res) && (!res.heard || saidDone(w, me, res.text, res.heard)) && (!res.born || !!care) && !hints.some(h => asksBack(h.hint)));
  // Le brouillon suit la saisie et l'aperçu ; il disparaît une fois noté (ou effacé).
  useEffect(() => {
    if (!me || phase === "busy") return;
    if (phase === "done" || spent || !text.trim()) { KEPT = null; writeDraft(me.id, phase === "done" || spent ? "" : text); return; }
    const said = text === origin.current.text ? origin.current.said : Date.now();
    KEPT = { clientId: me.id, text, res: phase === "preview" ? res : null, checked: phase === "preview" ? checked : [], at: Date.now(), said };
    writeDraft(me.id, text, said);
  }, [me && me.id, text, res, checked, phase, spent]);
  // Chaque étape (saisie, aperçu, reçu) commence en haut : le même cadre défilant sert aux trois.
  useEffect(() => { if (phase !== "busy" && scroller.current) scroller.current.scrollTop = 0; }, [phase]);

  const today = me ? E.todayOf(me, now) : "", late = !!me && calendarKey(now, E.tzOf(me)) !== today; // entre minuit et 4 h
  /** Le jour où le texte retrouvé a été dit. */
  const saidDay = me ? E.todayOf(me, origin.current.said) : "";
  const minute = Math.floor(now / 60000);
  const examples = useMemo(() => (me && mode === "demo" ? examplesFor(w, me.id, now) : []), [w, me, mode, minute]);
  // Essai à blanc (pur : rien n'est écrit) : où chaque ligne sera notée, et ce qui ne pourra pas l'être.
  const trial = useMemo(() => (me && res && phase === "preview"
    ? applyActionsReport(w, { clientId: me.id, date: res.ctx.date, text: res.text }, dated(res.actions), Math.max(now, Date.now()))
    : null), [w, me, res, phase, minute]);
  const notable = res ? res.actions.map((_, i) => !trial || !trial.skipped.some(x => x.index === i)) : [];
  // Douleurs dites sans note et pas encore notées : à noter dans l'aperçu, puis « pas notées » dans le reçu (EQ-11).
  // Chacune avec le jour du morceau où elle a été dite.
  const toRate = useMemo(() => (res && (phase === "preview" || phase === "done") ? ratesOf(res) : []), [res, phase]);

  if (!me) return html`<div class="scroll sb-dict-scroll"><${TopBar} title="Dis-moi ce que tu as fait" fallback=${base} /><div class="page"><${Empty} icon="user" title="Profil introuvable" /></div></div>`;

  /** Chiffre étonnant (« 56 kg, vraiment ? ») : la question des écrans, sur la ligne, décochée d'office (VE-11).
   * @param {any} a @param {DicteeCtx} c */
  const ask = (a, c) => doubtOf(a, { w, clientId: me.id, ctx: ctxOn(a, c), numbers: showNums });

  /** Ce que le texte dit d'autre et qui peut être noté (« j'ai fait ma séance, mais… »), sans la phrase du signe ; "" sinon. @param {string} t @param {boolean} dark */
  const restOf = (t, dark) => {
    const rest = withoutGrave(t, E.isMother(me)), ctx = rest ? dicteeCtx(store.get(), me.id, Date.now(), today) : null;
    const l = ctx ? /** @type {any} */ (localDictee(rest, /** @type {any} */ (ctx))) : null;
    return l && !l.danger && Array.isArray(l.actions) && l.actions.some((/** @type {Action} */ a) => !dark || a.type !== "note_coach") ? rest : "";
  };
  /**
   * Signe grave dans le texte : l'écran d'arrêt, qui demande de qui il s'agit (RE-05). Ces mots n'attendent plus ensuite :
   * « Oui », l'alerte les porte (trop longs pour y tenir en entier, ils restent) ; « Non », ils ne parlent pas de l'élève ; des
   * idées noires ne restent écrites nulle part, dès l'écran ouvert (E5-07). Ce qui peut être noté à côté reste dans le champ.
   * @param {any} kind @param {string} t
   */
  const halt = (kind, t) => {
    const dark = kind === "idees_noires", rest = restOf(t, dark);
    const forget = () => {
      if (!dark && !rest && t.length > 500) return;
      const said = origin.current.said;
      restart();
      if (rest) { origin.current = { text: rest, said }; setText(rest); writeDraft(me.id, rest, said); } // gardé même si l'écran se ferme aussitôt
    };
    const home = () => nav.go(base, { replace: true });
    if (dark) { heardDark(me.id); forget(); }
    stop(stopFor(kind, t, E.isMother(me)), "repos", { ...askWho({ me, kind, text: t, coach: coach ? coachName : null, reach: !!coach && !unreached, after: () => { if (!dark) forget(); home(); } }),
      onLeave: () => {
        if (dark) { home(); return; }
        forget();
        toast(rest ? "Cette phrase est retirée, le reste est gardé." : "Rien n'est noté.", { icon: "x", undo: () => { setText(t); return true; } });
      } });
  };
  /** Analyse locale (repli honnête). `dated` : le jour a été dit, et retiré de ces mots. @param {string} t @param {DicteeCtx} ctx @param {boolean} dated @returns {Analysis|null} */
  const local = (t, ctx, dated) => {
    const l = /** @type {any} */ (localDictee(t, /** @type {any} */ ({ ...ctx, dated })));
    if (l && l.danger) { halt((l.danger && l.danger.kind) || l.kind || "autre", t); return null; }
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
    const mother = E.isMother(me), read0 = healthRead(t, mother);
    if (read0 && read0.kind === "danger") { halt(read0.danger, t); return; }
    setRestored(false);
    const at = Date.now(), world = store.get(), today = E.todayOf(me, at);
    // Un texte retrouvé, dit un jour d'avant : ses mots (« bien dormi », « hier ») partent de ce jour-là. Repris
    // aujourd'hui, on ne sait plus : le jour est demandé.
    const said = E.todayOf(me, origin.current.said), late = !!origin.current.text.trim() && said < today && t.includes(cleanText(origin.current.text, MAX).slice(0, 20));
    const same = late && t === cleanText(origin.current.text, MAX);
    const from = late ? said : today;
    const cut = splitDays(t, { today: from, from: addDays(today, -E.BACK_DAYS), hour: late ? 12 : partsIn(at, E.tzOf(me)).h, coachName });
    const parts = late && !same ? cut.parts.map(p => (p.sure && p.date === from && !p.out ? { ...p, sure: false, ask: /** @type {const} */ ("jour"), options: [today, from] } : p)) : cut.parts;
    const ctx = dicteeCtx(world, me.id, at, from);
    if (!ctx) return;
    haptic("tap");
    const ctl = online ? new AbortController() : null;
    if (ctl) { setPhase("busy"); ac.current = ctl; }
    /** Un morceau, avec la séance de son jour. @param {DayPart} p @param {number} i @returns {Promise<Analysis|'arret'|'annule'|null>} */
    const read = async (p, i) => {
      if (p.out) return { text: p.text, ctx, actions: [], rejected: [], reply: "", ai: false, label: "" };
      const c = p.date === from ? ctx : dicteeCtx(world, me.id, at, p.date) || ctx;
      if (!ctl || i >= MAX_CALLS) return local(p.text, c, !cut.plain);
      const r = await callAI("dictee", { text: p.text, ctx: c }, { signal: ctl.signal });
      if (r.ok && r.result && r.result.danger) { if (alive.current) halt(r.result.kind || "autre", t); return "arret"; }
      if (r.ok && r.result) {
        const v = validateActions(r.result.actions, /** @type {any} */ (c)), own = localDictee(p.text, /** @type {any} */ ({ ...c, dated: !cut.plain })), mine = checkAI(v.ok, own.rejected || [], own.actions || []);
        return { text: p.text, ctx: c, actions: mine.actions, rejected: [...v.rejected, ...mine.hints], reply: typeof r.result.reply === "string" ? r.result.reply : "", ai: true, label: "Rédigé par l'IA" };
      }
      if (!r.ok && r.error && r.error.aborted) return "annule";
      const l = local(p.text, c, !cut.plain);
      return l ? { ...l, note: "L'IA n'a pas répondu" } : null;
    };
    const got = await Promise.all(parts.map(read));
    ac.current = null;
    if (!alive.current) return;
    if (got.some(g => !g || typeof g === "string")) { setPhase("input"); return; }
    let a = joinReads(t, ctx, parts, /** @type {Analysis[]} */ (got), cut.plain && !late);
    a = withSame(solo(a), { w: world, me, now: at, today }); // « ce midi, comme hier » : le vrai repas
    // « Aucune douleur » : une douleur déjà notée ne part qu'en la nommant, sur sa ligne.
    const lines = a.actions, each = lines.flatMap(x => spellNone(world, me.id, x, lines, today));
    a = { ...a, actions: each, ...(each.length === lines.length ? {} : { reply: "" }) };
    // « Mes règles », dit par un homme : autre chose, que l'app n'a pas compris.
    if (me.sex === "M" && !(me.cycle && me.cycle.enabled)) a = { ...a, rejected: a.rejected.map(r => (r.hint && r.hint.kind === "regles" ? { raw: r.raw, why: "texte non reconnu" } : r)) };
    // Mot d'alerte, crainte ou signe chez quelqu'un d'autre (VE-14, ELV-02) : la conduite passe en tête de l'aperçu, et la
    // phrase n'est pas « pas comprise » ; aucun mot de l'IA à côté. Une gêne que rien d'autre ne reprend (« ça gonfle ») : où
    // la noter.
    const rated = ratesOf(a).length > 0 || a.actions.some(x => x.type === "forme" && !!(/** @type {any} */ (x).pain));
    // « J'ai plus mal au genou », « mes règles et mal au ventre » : leur carte « À savoir » dit déjà quoi faire.
    const asked = (/** @type {string|null} */ zone) => hintsOf(a).some(h => (h.hint.zone ? !zone || h.hint.zone === zone : h.hint.kind === "regles" && !zone));
    const heard = read0 && (aboutHealth(read0) || (read0.kind === "gene" && !rated && !asked(read0.zone))) ? read0 : undefined;
    // Une grossesse, un accouchement récent (E5-05) : l'aperçu demande s'il faut en tenir compte ; ces mots, et la peur qui va avec, ne
    // sont pas « pas compris ».
    const who = { sex: me.sex, today }, born = E.saysPregnant(t, who);
    const rejected = stillUnread(a.rejected, a.actions, { w, clientId: me.id, ctx, numbers: showNums }).filter(r => r.hint || !born || !bornIt(r, who));
    a = { ...a, actions: /** @type {any[]} */ (byKind(/** @type {any[]} */ (a.actions))), rejected, ...(born ? { born, reply: "" } : {}),
      ...(heard ? { heard, rejected: rejected.filter(r => r.hint || !heardIt(r, heard.kind === "gene", mother)), reply: a.ai && a.actions.length && !born && !aboutHealth(heard) ? a.reply : "" } : {}) };
    setRes(a);
    const ok = a.actions.map(x => !ask(x, ctx));
    setChecked(ok);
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
    const acts = dated(all).filter((_, i) => ck[i] && notable[i] !== false);
    if (!acts.length) return;
    if (list) { setRes({ ...res, actions: all }); setChecked(ck); }
    const t = Date.now();
    const ctx = { clientId: me.id, date: res.ctx.date, text: res.text };
    /** @type {ApplyReport|null} */
    let report = null;
    const token = store.update("Dictée notée", x => {
      const r = applyActionsReport(x, ctx, acts, t);
      if (!report) report = r;
      return res.born === false ? r.world : E.noteSaid(r.world, { clientId: me.id, text: res.text, priv: true }, t); // grossesse dite ici (VE-07)
    });
    const rep = /** @type {ApplyReport} */ (report || applyActionsReport(store.get(), ctx, [], t));
    setDone({ report: rep, token });
    setPhase("done");
    const n = rep.applied.length;
    // Douleur forte ou signe grave : la consigne s'affiche, et le reçu dit déjà « noté » et « Tout annuler ». Un avis la cacherait.
    const grave = isAlarm(res.heard) || rep.applied.some(x => { const a = /** @type {any} */ (x.action); return a.type === "forme" && a.pain && E.isSeverePain(a.pain.score, a.pain.note); });
    if (token && n && grave) haptic("warn");
    else if (token && n) {
      haptic("success");
      toast(`${plural(n, "élément noté", "éléments notés")}.`, { tone: "ok", undo: () => { const ok = store.revert(token); if (ok) { setDone(null); setPhase("preview"); } return ok; } });
    } else haptic("warn");
  };
  const undoAll = () => {
    if (!done || !done.token) return;
    if (store.revert(done.token)) { haptic("tick"); toast("Annulé : rien n'est noté.", { icon: "undo-2" }); setDone(null); setPhase("preview"); }
    else toast("Impossible d'annuler : quelque chose a changé depuis.", { tone: "danger" });
  };
  /** Une ligne de plus, née d'une réponse (« c'est ma pesée », « plus mal du tout ») : cochée, sauf chiffre étonnant.
   * @param {any} raw @param {ActionDay} [day] @param {any} [more] ce que la vérification ne connaît pas (un repas refait) */
  const addLine = (raw, day, more) => {
    const [ok] = res ? validateActions([raw], /** @type {any} */ (res.ctx)).ok : [];
    if (!res || !ok) return;
    /** @type {any} */
    const a = { ...more, ...ok, ...(day ? { day } : {}) };
    haptic("success");
    setRes({ ...res, actions: [...res.actions, a], ...(res.actions.length ? {} : { reply: "" }) });
    setChecked([...checked, !ask(a, res.ctx)]);
  };
  const restart = () => { origin.current = { text: "", said: Date.now() }; setAsking(null); setText(""); setRes(null); setDone(null); setChecked([]); setEdit(null); setFill(null); setPhase("input"); KEPT = null; writeDraft(me.id, ""); };
  /**
   * Douleur notée depuis l'aperçu : une ligne « forme » de plus, cochée, sur le circuit de « J'ai mal ». Demandée par
   * « Tout noter » (EQ-11) : la douleur suivante sans note, s'il y en a une, sinon tout est noté.
   */
  const addPain = () => {
    if (!res || !rating || score === null) return;
    const v = validateActions([{ type: "forme", pain: { zone: rating.zone, score, note: rating.said } }], /** @type {any} */ (res.ctx));
    const a = v.ok[0] && rating.day ? { ...v.ok[0], day: rating.day } : v.ok[0];
    if (!a) { toast("Douleur impossible à noter ici : utilise « J'ai mal ».", { tone: "danger" }); return; }
    const actions = [...res.actions, a];
    const marks = [...checked, true];
    setRating(null);
    setScore(null);
    const next = rating.then ? painsLeft(toRate, actions)[0] : undefined;
    if (rating.then && !next) { apply(actions, marks); return; }
    setRes({ ...res, actions, ...(res.actions.length ? {} : { reply: "" }) });
    setChecked(marks);
    haptic("success");
    if (next) setRating({ ...next, then: true });
  };
  /**
   * Le jour choisi pour ces lignes (VE-12). Demandé par « Tout noter » : la question suivante, s'il en reste, sinon tout
   * est noté. @param {number[]} ids @param {string} date @param {boolean} [then]
   */
  const setDay = (ids, date, then = false) => {
    if (!res) return;
    // « Aucune douleur », une fois son jour connu : ligne par ligne si une douleur y est notée (`spellNone`), avec la même coche.
    const each = res.actions.map((x, i) => (ids.includes(i) ? { ...x, day: { date, sure: true, options: [] } } : x)).flatMap((x, i, all) => spellNone(w, me.id, x, all, today).map(a => ({ a, on: checked[i] })));
    const actions = each.map(x => x.a), marks = each.map(x => x.on);
    setRes({ ...res, actions });
    setChecked(marks);
    setAsking(null);
    if (!then) return;
    const next = unsure(actions, marks);
    if (next) { setAsking({ ids: next, then: true }); return; }
    if (toRate.length) { setScore(null); setRating({ ...toRate[0], then: true }); return; }
    apply(actions, marks);
  };
  /** Premier groupe de lignes cochées dont le jour n'est pas sûr. @param {Analysis["actions"]} actions @param {boolean[]} marks @returns {number[]|null} */
  const unsure = (actions, marks) => {
    const g = dayGroups(actions, res ? res.ctx.date : "").find(x => !x.day.sure && x.ids.some(i => marks[i]));
    return g ? g.ids : null;
  };
  /**
   * « Tout noter » : un jour pas sûr est demandé d'abord (rien n'est noté au hasard, VE-12), puis une douleur dite sans
   * note, pour ne pas la perdre sans le dire (EQ-11).
   */
  const noteAll = () => {
    const ids = res ? unsure(res.actions, checked) : null;
    if (ids) { haptic("tick"); setAsking({ ids, then: true }); return; }
    if (!toRate.length) { apply(); return; }
    haptic("tick");
    setScore(null);
    setRating({ ...toRate[0], then: true });
  };
  /** Ligne modifiée dans la feuille : revalidée (bornes), puis cochée. @param {number} i @param {any} next */
  const saveEdit = (i, next) => {
    if (!res) return;
    const v = validateActions([next], /** @type {any} */ (res.ctx));
    const was = res.actions[i];
    const a = v.ok[0] ? { ...v.ok[0], ...(was.day ? { day: was.day } : {}), ...(was.moment ? { moment: was.moment } : {}) } : null;
    if (!a) { toast("Chiffres impossibles : vérifie-les.", { tone: "danger" }); return; }
    setRes({ ...res, actions: res.actions.map((x, j) => (j === i ? a : x)) });
    setChecked(cs => cs.map((c, j) => (j === i ? !ask(a, res.ctx) : c)));
    setEdit(null);
    haptic("success");
  };
  const cancel = () => { if (ac.current) ac.current.abort(); };
  /**
   * « C'est de toi que tu parles ? » a sa réponse. Rien d'autre à noter : le texte n'attend plus (« Oui » : l'alerte porte ses mots,
   * comme après l'écran d'arrêt). Sinon l'aperçu reste, sans reposer la question. @param {boolean} mine
   */
  const answered = mine => {
    if (!res) return;
    if (onlyHeard(res)) { restart(); if (mine) nav.go(base, { replace: true }); } else if (!mine) setRes({ ...res, answered: true });
  };
  /** La conduite de ce qui a été dit (VE-14) : la même carte que dans le fil et après une séance, avec « Prévenir {coach} ». */
  const alertCard = res && res.heard && !res.answered ? html`<div class="sb-dict-alert"><${HealthSaid} key=${res.text} me=${me} text=${res.text} read=${res.heard} onAnswer=${answered}
    onPain=${(/** @type {string|null} */ zone) => nav.go(`${base}/forme?douleur=1${zone ? `&zone=${encodeURIComponent(zone)}` : ""}`)} /></div>` : null;

  /** « Oui, en tenir compte » : tout de suite, sans attendre « Tout noter ». */
  const takeBorn = () => {
    if (!res) return;
    const t = Date.now();
    const token = store.update("Grossesse prise en compte", x => E.noteSaid(x, { clientId: me.id, text: res.text, priv: true }, t));
    if (!token) { toast("Impossible de l'enregistrer. Réessaie.", { tone: "danger" }); return; }
    haptic("success");
    toast(`C'est pris en compte.`, { icon: "heart", tone: "ok", undo: () => store.revert(token) });
  };
  /** « Ce n'est pas ça » : rien n'en est retenu ; rien d'autre à noter, le texte s'en va. */
  const notBorn = () => { if (!res) return; if (onlyHeard({ ...res, born: true }) && !res.heard) restart(); else setRes({ ...res, born: false }); };
  const bornCard = res && res.born && (!care || care.said) ? html`<div class="sb-dict-alert">${care
    ? html`<${SaidNotice} me=${me} base=${base} coach=${coach ? coachName : null} onNo=${notBorn} />`
    : html`<${SaidAsk} coach=${coach ? coachName : null} reads=${res.actions.some(x => x.type === "note_coach")} onYes=${takeBorn} onNo=${() => { haptic("tick"); notBorn(); }} />`}</div>` : null;

  /** Les cartes « À savoir ». @param {boolean} done */
  const hintCards = done => html`<${HintCards} items=${done ? hints.filter(h => h.hint.kind !== "combien" && h.hint.kind !== "comme") : hints} w=${w} me=${me} base=${base} coach=${coachName} now=${now} today=${today} actions=${res ? res.actions : []} done=${done} onMove=${flow.open}
    onPain=${(/** @type {import("./dictation-hints.js").Hinted} */ h, /** @type {boolean} */ gone) => {
      const zone = h.hint.zone || "";
      if (gone) addLine({ type: "forme", pain: { zone, score: 0, note: h.text } }, h.day);
      else { haptic("tick"); setScore(null); setRating({ zone, said: h.text, ...(h.day ? { day: h.day } : {}) }); }
    }}
    onMeal=${done ? undefined : (/** @type {import("./dictation-hints.js").Hinted} */ h, /** @type {import("../../lib/types.js").Meal} */ m) => {
      const line = sameLine(m, { text: h.text, same: h.hint.again && h.hint.again.day ? `comme ${sameWhen(h.hint.again, today)}` : "", moment: h.moment || (h.hint.again && h.hint.again.to), bare: me.level === "essentiel" });
      addLine(line, h.day, line);
    }}
    onWeigh=${(/** @type {import("./dictation-hints.js").Hinted} */ h) => addLine({ type: "poids", kg: h.hint.kg }, h.day)}
    onSession=${(/** @type {import("./dictation-hints.js").Hinted} */ h) => addLine({ type: "seance_faite", ...(h.hint.rpe ? { rpe: h.hint.rpe } : {}) }, h.day)}
    onCount=${done ? undefined : (/** @type {import("./dictation-hints.js").Hinted} */ h, /** @type {any} */ serie) => addLine(serie, h.day)}
    onFill=${done ? undefined : (/** @type {import("./dictation-hints.js").Hinted} */ h, /** @type {any} */ start) => { haptic("tick"); setFill({ start, ...(h.day ? { day: h.day } : {}) }); }} />`;
  const top = html`<${TopBar} title="Dis-moi ce que tu as fait" fallback=${base} />`;
  /** Basculer une case. @param {number} i @param {boolean} v */
  const pick = (i, v) => setChecked(cs => cs.map((c, j) => (j === i ? v : c)));

  /* ---------- Reçus ---------- */
  if (phase === "done" && done && res) {
    const { report } = done;
    const n = report.applied.length;
    const main = report.applied.some(x => x.link === "seance") ? linkOf("seance", base, coachName) : null;
    const lost = unclearLines(res.rejected.filter(r => !/^pas de coach/.test(r.why) && !lacksCount(r)));
    const uncounted = hints.filter(h => h.hint.kind === "combien" || h.hint.kind === "comme");
    // Douleur forte dictée, pour aujourd'hui ou un jour passé : la conduite, dès le reçu (RE-04). Une carte par jour.
    /** @type {Map<string, { zone: string, score: number, note?: string }[]>} */
    const strong = new Map();
    for (const x of report.applied) {
      const a = /** @type {any} */ (x.action);
      if (a.type === "forme" && a.pain && E.isSeverePain(a.pain.score, a.pain.note)) strong.set(a.date || today, [...(strong.get(a.date || today) || []), a.pain]);
    }
    return html`<div class="scroll sb-dict-scroll" ref=${scroller}>${top}<div class="page sb-dict">
      <div class=${`sb-done${n ? "" : " none"}`}>
        <span class="sb-done-ico" aria-hidden="true"><${Icon} name=${n ? "circle-check" : "info"} /></span>
        <h2 class="h2">${n ? `${plural(n, "élément noté", "éléments notés")}` : "Rien n'a été noté"}</h2>
        <p class="sub">${n ? "Rangé au bon endroit. Tu peux tout annuler." : "Rien ne correspondait à ta journée : voici pourquoi."}</p>
      </div>
      ${isAlarm(res.heard) && html`<div class="mt16">${alertCard}</div>`}
      ${bornCard && html`<div class="mt16">${bornCard}</div>`}
      ${[...strong].map(([k, pains]) => html`<div class="mt16" key=${`douleur-${k}`}><${SevereAdvice} pains=${pains} when=${k === today ? undefined : pastWord(k, today)} aware=${coach ? awareLine(w, coachName) : ""}>
        <${TellCoach} coach=${coach ? coachName : null} text=${painDayText(coachName, me ? me.firstName : undefined, { pains: painsToTell(pains), when: k === today ? undefined : pastWord(k, today) })} /><//></div>`)}
      ${report.past.map(p => html`<div class="mt16" key=${p.date}><${Notice} tone="ok" icon="calendar-check" title=${`${p.name} notée ${p.date === today ? "aujourd'hui" : `pour ${pastWord(p.date, today)}`}.`}
        action=${html`<${Button} kind="secondary" iconRight="chevron-right" onClick=${() => nav.go(p.blank ? `${base}/seances?jour=${p.date}` : `${base}/seances`)}>${p.blank ? "Ajouter les chiffres" : "Voir mes séances"}<//>`}>
        ${p.blank ? "Sans les chiffres : elle compte dans ta semaine." : "Un exercice oublié ? Tu peux la compléter ou la corriger dans Séances, pendant sept jours."}
      <//></div>`)}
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
            const figures = x.action.type === "repas" ? mealSub({ .../** @type {any} */ (x.action), same: "" }, showNums) : "";
            const on = /** @type {any} */ (x.action).date;
            const sub = [on && on !== today ? cap(pastWord(on, today)) : "", x.free ? "Hors programme" : x.session || "", figures, go.label].filter(Boolean).join(" · ");
            return html`<${Row} key=${`a${x.index}`} icon=${l.icon} tone=${l.tone} title=${t} sub=${sub}
              onClick=${() => nav.go(go.to)} label=${`${t}${x.free ? ", hors programme" : ""} : ${go.label}`} />`; })}
        <//>
      </section>`}
      ${(report.skipped.length > 0 || toRate.length > 0 || uncounted.length > 0) && html`<section class="section">
        <div class="section-head"><h3 class="h3">Pas noté</h3></div>
        <${List} label="Ce qui n'a pas été noté">
          ${report.skipped.map(x => html`<${Row} key=${`s${x.index}`} icon="info" tone="neutral"
            title=${titleOf(x.action, res.ctx)} sub=${x.why} />`)}
          ${toRate.map(p => html`<${Row} key=${`p${p.zone}${p.day ? p.day.date : ""}`} icon="triangle-alert" tone="warn" title=${`Douleur ${E.zoneAu(p.zone)}`} sub=${PAIN_NOT_NOTED} />`)}
          ${uncounted.map((h, i) => html`<${Row} key=${`c${i}`} icon="info" tone="neutral" title=${h.hint.exercise || `« ${h.text} »`} sub=${h.hint.kind === "comme" ? "Il manquait lequel : dis ce que tu as mangé." : "Il manquait combien : une durée, ou des répétitions."} />`)}
        <//>
      </section>`}
      ${hintCards(true)}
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
    </div></div>
    ${flow.sheets}`;
  }

  /* ---------- Aperçu ---------- */
  if (phase === "preview" && res) {
    const total = notable.filter(Boolean).length;
    const count = checked.filter((c, i) => c && notable[i]).length;
    const all = count === total;
    const lines = unclearLines(res.rejected.filter(r => !lacksCount(r)));
    const redo = res.rejected.some(r => !r.hint && !lacksCount(r) && !/^pas de coach/.test(r.why));
    const freeAt = new Set(trial ? trial.applied.filter(x => x.free).map(x => x.index) : []);
    const whyAt = new Map(trial ? trial.skipped.map(x => [x.index, x.why]) : []);
    const editing = edit !== null && res.actions[edit] ? res.actions[edit] : null;
    // Jour par jour (VE-12) : seulement si le texte parle d'un autre jour qu'aujourd'hui.
    const groups = dayGroups(res.actions, res.ctx.date);
    const byDay = groups.length > 1 || groups.some(g => !g.day.sure || g.day.date !== today);
    const sessionAt = new Map(trial ? trial.applied.filter(x => x.session).map(x => [x.index, x.session]) : []);
    const outs = (res.parts || []).filter(p => p.out);
    /** Rien d'autre à montrer que ses mots : une seule carte, avec quoi dire et à qui. */
    const empty = !res.actions.length && !toRate.length && !outs.length && !res.heard && !res.born && !hints.length;
    const lateOn = (/** @type {string} */ d) => (trial && d !== today ? trial.past.find(p => p.date === d) : null) || null;
    const isPast = (/** @type {number} */ i) => { const d = res.actions[i].day ? res.actions[i].day.date : res.ctx.date; return d !== today; };
    return html`<div class="scroll sb-dict-scroll" ref=${scroller}>${top}<div class="page sb-dict">
      ${alertCard}${bornCard}${mealSaid.card}
      <div class="sb-ai-reply">
        <span class="sb-ai-mark" aria-hidden="true"><${Icon} name="sparkles" /></span>
        <div class="grow stack" style="--gap:6px">
          <div class="hstack wrap" style="--gap:8px"><span class="strong">${who}</span>
            ${res.ai ? html`<${AiBadge} />` : html`<${Badge} icon="scan-text">Analyse locale<//>`}</div>
          <p class="sb-ai-text">${(!SAYS_SAVED.test(res.reply) && frSpace(res.reply)) || (res.actions.length ? "Voici ce que j'ai compris. Touche une ligne pour la corriger, décoche ce qui est faux." : res.born && care && !care.said ? `C'est déjà dans Moi${NB}› Santé${NB}: l'app en tient compte.` : res.heard || res.born !== undefined ? "Rien d'autre à noter dans ce que tu as dit." : hints.length && !redo ? (hints.some(h => wantsMore(h.hint)) ? "Compris, mais il me manque un détail." : "Compris. Ça ne se note pas ici : voici quoi faire.") : "Je n'ai rien reconnu à noter.")}</p>
          ${res.ai && (res.actions.length > 0 || toRate.length > 0) && html`<p class="xs sb-dict-pending"><${Icon} name="info" />Rien n'est encore noté tant que tu ne valides pas.</p>`}
        </div>
      </div>
      ${res.note && !onlyHeard(res) && html`<div class="mt12"><${Notice} tone="info" icon="cloud-off"
          action=${online ? html`<${Button} kind="secondary" icon="rotate-ccw" onClick=${analyze}>Réessayer avec l'IA<//>` : null}>
        ${res.note} : analyse faite sur ton téléphone, en plus simple.
      <//></div>`}
      <${Said} text=${res.text} />
      ${res.actions.length > 0
        ? (byDay ? groups : [{ key: "", day: null, ids: res.actions.map((_, i) => i) }]).map((g, gi) => html`<section class="section" key=${g.key}>
            ${g.day ? html`<${DayHead} day=${g.day} today=${today} late=${late} count=${plural(g.ids.length, "élément")} onDay=${(/** @type {string} */ d) => setDay(g.ids, d)} onAsk=${() => setAsking({ ids: g.ids })} />`
              : html`<div class="section-head"><h2 class="h3">À noter</h2><span class="small muted tnum">${count} sur ${total}</span></div>`}
            <${List} label=${g.day ? `À noter, ${gi + 1} sur ${groups.length}` : "Ce que l'assistant a compris"}>
              ${g.ids.map(i => {
                const a = res.actions[i];
                const l = look(a);
                const d = titleOf(a, res.ctx);
                if (!notable[i]) {
                  return html`<${Row} key=${i} icon="circle-x" tone="neutral" title=${d} sub=${`Ne sera pas noté : ${lower1(whyAt.get(i) || "impossible aujourd'hui.")}`} />`;
                }
                const canEdit = EDITABLE.has(a.type);
                const odd = ask(a, res.ctx);
                const sub = odd ? null : a.type === "note_coach" && coachName ? `Message à ${coachName}`
                  : a.type === "repas" ? cap(mealSub(/** @type {any} */ (a), showNums)) || (isPast(i) ? "Repas de ce jour-là" : l.where)
                  : freeAt.has(i) ? (isPast(i) ? "Hors programme" : "Hors programme : ta séance du jour ne change pas")
                  : sessionAt.has(i) ? `${sessionAt.get(i)}${a.type === "seance_faite" && (trial ? trial.past : []).some(p => p.blank && p.name === sessionAt.get(i)) ? ", sans les chiffres" : ""}`
                  : wasPain(w, me.id, a, today) || (isPast(i) ? (a.type === "forme" ? "Forme de ce jour-là" : a.type === "poids" ? "Pesée de ce jour-là" : a.type === "mesure" ? "Mesure de ce jour-là" : "Ce jour-là")
                  : l.where);
                return html`<${Row} key=${i} icon=${odd ? "circle-help" : l.icon} tone=${odd ? "warn" : l.tone} title=${d} sub=${sub}
                  tap=${(/** @type {MouseEvent} */ e) => {
                    if (e.target instanceof Element && e.target.closest(".check, a, button")) return;
                    haptic("tick");
                    if (canEdit) setEdit(i); else pick(i, !checked[i]);
                  }}
                  right=${html`${canEdit && html`<${IconButton} icon="pencil" label=${`Corriger : ${d}`} onClick=${() => setEdit(i)} />`}<${Check} checked=${!!checked[i]} onChange=${v => pick(i, v)} label=${`Noter : ${d}`} />`}><${DoubtLine} odd=${odd} on=${!!checked[i]} /><//>`;
              })}
            <//>
            ${g.day && g.day.sure && lateOn(g.day.date) && !g.ids.some(i => res.actions[i].type === "seance_faite") && html`<p class="small muted sa-p sh-late-note">Ta séance ${ofPast(g.day.date, today)} sera notée faite : ${/** @type {any} */ (lateOn(g.day.date)).name}.</p>`}
          </section>`)
        : empty ? html`<div class="mt16"><${Notice} tone="neutral" icon="circle-help" title="Rien à noter dans ces mots."
            action=${coach ? html`<${Button} kind="secondary" icon="message-circle" onClick=${() => nav.go(`${base}/fil?texte=${encodeURIComponent(res.text)}`)}>Le dire à ${coachName}<//>` : null}>
            Dis ce que tu as fait, mangé ou dormi, par exemple « séance faite », « squat 3 séries de 8 », « bien dormi » ou « midi : riz, poulet ».
          <//></div>` : null}
      ${toRate.length > 0 && html`<section class="section">
        <div class="section-head"><h2 class="h3">Douleur à noter ?</h2></div>
        <${List} label="Douleurs dites sans note">
          ${toRate.map(p => html`<${Row} key=${`${p.zone}${p.day ? p.day.date : ""}`} icon="triangle-alert" tone="warn" title=${`Douleur ${E.zoneAu(p.zone)}${p.day && p.day.date !== today ? `, ${pastWord(p.day.date, today)}` : ""}`}
            sub=${PAIN_TO_RATE} onClick=${() => { haptic("tick"); setScore(null); setRating(p); }} />`)}
        <//>
      </section>`}
      ${hintCards(false)}
      ${outs.length > 0 && html`<section class="section">
        <div class="section-head"><h2 class="h3">Ne sera pas noté</h2></div>
        <${List} label="Jours qu'on ne peut pas noter">
          ${outs.map(p => html`<${Row} key=${p.text} icon="circle-x" tone="neutral" title=${`« ${cleanText(p.text, 120)} »`}
            sub=${p.out === "futur" ? "Pas encore passé : l'app note ce que tu as fait." : `${cap(fmtLong(p.date))} : trop loin, l'app garde les sept derniers jours.`} />`)}
        <//>
      </section>`}
      ${lines.length > 0 && !(empty && lines.length === 1 && lines[0] === `« ${res.text} »`) && html`<div class="sb-rejected-box">
        <ul class="sb-rejected" aria-label="Pas compris">${lines.map(l => html`<li key=${l}><${Icon} name="circle-help" /><span>Pas compris : ${l}</span></li>`)}</ul>
        ${redo && html`<p class="xs muted sb-rejected-hint">Redis-le autrement avec « Modifier le texte »${coach ? `, ou dis-le à ${coachName}${total > 0 ? " une fois le reste noté" : ""}` : ""}.</p>`}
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
      onClose=${() => setEdit(null)} onSave=${(/** @type {any} */ next) => { if (next.type === "repas" && next.label && next.label !== editing.label) mealSaid.check(next.label); saveEdit(/** @type {number} */ (edit), next); }}
      onSkip=${() => { pick(/** @type {number} */ (edit), false); setEdit(null); }} />`}
    ${fill && html`<${EditSheet} action=${fill.start} showNumbers=${showNums} add=${true} onClose=${() => setFill(null)} onSkip=${() => setFill(null)}
      onSave=${(/** @type {any} */ next) => { addLine(next, fill.day); setFill(null); }} />`}
    ${asking && res.actions[asking.ids[0]] && html`<${DayAsk} key=${`ask${asking.ids[0]}`} day=${res.actions[asking.ids[0]].day || { date: res.ctx.date, sure: true, options: [] }} today=${today} late=${late}
      days=${Array.from({ length: E.BACK_DAYS + 1 }, (_, k) => addDays(today, -k))} lines=${asking.ids.map(i => titleOf(res.actions[i], res.ctx))}
      onDay=${(/** @type {string} */ d) => setDay(asking.ids, d, asking.then)} onClose=${() => setAsking(null)}
      onSkip=${asking.then ? () => { setChecked(cs => cs.map((c, j) => (asking.ids.includes(j) ? false : c))); setAsking(null); } : null} />`}
    ${flow.sheets}
    ${rating && html`<${Sheet} open=${true} onClose=${() => setRating(null)} title=${`Douleur ${E.zoneAu(rating.zone)}`}
      footer=${rating.then
        ? html`<${Button} kind="secondary" onClick=${() => { setRating(null); apply(); }}>Ne pas la noter<//><${Button} icon="check" disabled=${score === null} onClick=${addPain}>Noter<//>`
        : html`<${Button} kind="secondary" onClick=${() => setRating(null)}>Annuler<//><${Button} icon="check" disabled=${score === null} onClick=${addPain}>Ajouter<//>`}>
      <div class="stack" style="--gap:12px">
        ${rating.then && html`<p class="small">Tu as parlé d'une douleur sans dire à quel point. Donne-lui une note pour la noter avec le reste.</p>`}
        <${Said} text=${rating.said} />
        <div class="sa-q">À quel point ? <span class="sa-q-word">${score === null ? "De 1 (gêne légère) à 10 (très forte)" : `${score}/10 · ${painWord(score)}`}</span></div>
        <${PainScale} score=${score} onPick=${setScore} />
        <p class="xs muted">${rating.day && rating.day.date !== today ? `Notée à la journée ${ofPast(rating.day.date, today)}. Aujourd'hui, l'app te demandera comment ça va.` : html`Notée dans ta forme du jour, comme avec « J'ai mal » : si elle est forte, ta séance s'adapte${coachName && !unreached ? ` et ${coachName} reçoit une alerte` : ""}.${unreached ? ` Démo${NB}: rien ne part de ce téléphone, préviens ${coachName} toi-même.` : ""}`}</p>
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
  // « Non » vient de rendre la saisie : le second toucher d'un double toucher n'y ajoute pas un exemple.
  return html`<div class="scroll sb-dict-scroll" ref=${scroller} onClickCapture=${stopEcho}>${top}<div class="page sb-dict">
    <p class="sub sb-dict-lead">Raconte comme tu parles : séance, forme, repas. ${who} range tout au bon endroit, et tu valides.</p>
    ${restored && text.trim() && !busy && html`<div class="mt12"><${Notice} tone="info" icon="file-text"
      action=${html`<${Button} kind="ghost" size="s" icon="x" onClick=${restart}>Effacer<//>`}>${saidDay < today ? `Ton texte ${ofPast(saidDay, today)} est gardé${NB}: rien n'a encore été noté. Il sera noté à ce jour-là.` : "Ton texte d'avant est gardé : rien n'a encore été noté."}<//></div>`}
    <div class=${`sb-dict-box${busy ? " busy" : ""}`}>
      <${TextArea} value=${text} onInput=${setText} rows=${6} maxLength=${MAX} placeholder=${PLACEHOLDER} autoFocus=${true}
        label="Ce que tu as fait" onSubmit=${analyze} />
      <div class="sb-dict-foot">
        <span aria-hidden="true"></span>
        <span class=${`xs tnum sb-count${len > MAX - 200 ? " warn" : ""}`}>${num(len, 0)} / ${num(MAX, 0)}</span>
      </div>
    </div>
    <${DictMic} onSaid=${(/** @type {string} */ s) => setText(t => appendSaid(t, s, MAX))} disabled=${busy} />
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

/** Un mot d'alerte, une crainte ou un signe chez quelqu'un d'autre : sa carte en tête de l'aperçu. @param {import("../../ai/health-read.js").HealthRead|null} h */
const aboutHealth = h => !!h && (h.kind === "alerte" || h.kind === "larmes" || h.kind === "si" || h.kind === "proche");
/** Rien à noter, à demander ou à redire dans ce texte, seulement des cartes. @param {Analysis} a */
const nothingLeft = a => (!!a.heard || !!a.born || a.rejected.some(r => r.hint)) && !a.actions.length && !a.rejected.some(r => !r.hint) && !ratesOf(a).length && !(a.parts || []).some(p => p.out);
/** Ce texte ne parle que de santé. @param {Analysis} a */
const onlyHeard = a => (!!a.heard || !!a.born) && !a.rejected.length && nothingLeft(a);
/** Le morceau « pas compris » est cette phrase elle-même, déjà traitée en tête. @param {{ raw?: unknown }} r @param {boolean} gene la carte parle d'une gêne @param {import("../../ai/health-read.js").Mother} mother */
const heardIt = (r, gene, mother) => { const t = r.raw && typeof r.raw === "object" ? /** @type {any} */ (r.raw).text : "", h = typeof t === "string" ? healthRead(t, mother) : null; return aboutHealth(h) || (gene && !!h && h.kind === "gene"); };

/** Le morceau « pas compris » parle de la grossesse, ou de la peur qui va avec. @param {{ raw?: unknown }} r @param {{ sex?: string, today?: string }} who */
const bornIt = (r, who) => { const t = r.raw && typeof r.raw === "object" ? /** @type {any} */ (r.raw).text : "", h = typeof t === "string" ? healthRead(t) : null; return E.saysPregnant(t, who) || (!!h && h.kind === "peur"); };

/** Première lettre en minuscule (« Ta séance… » → « ta séance… »). @param {string} t */
const lower1 = t => (t ? t[0].toLowerCase() + t.slice(1) : t);

/**
 * Ce que l'élève a dit : trois lignes, et tout le texte d'un toucher, pour le comparer à ce que l'app a compris.
 * @param {{ text: string }} p
 */
function Said({ text }) {
  const [all, setAll] = useState(false);
  const [cut, setCut] = useState(false);
  const ref = useRef(/** @type {HTMLElement|null} */ (null));
  useLayoutEffect(() => { const el = ref.current; if (el && !all) setCut(el.scrollHeight > el.clientHeight + 2); }, [text, all]);
  return html`<div>
    <blockquote ref=${ref} class=${`sb-said pre${all ? " all" : ""}`}>${text}</blockquote>
    ${(cut || all) && html`<button type="button" class="btn ghost s" aria-expanded=${String(all)} onClick=${() => { haptic("tick"); setAll(!all); }}>${all ? "Réduire" : "Relire tout ce que tu as dit"}</button>`}
  </div>`;
}

/**
 * Corriger une ligne de l'aperçu avant de la noter : séries, répétitions (ou durée, ou distance) et charge d'une série ;
 * poids d'une pesée ; centimètres d'un tour ; description et chiffres estimés d'un repas. − / + et saisie directe.
 * `add` : la série n'est pas encore dans l'aperçu, il manquait ses chiffres (« j'ai fait des squats »).
 * @param {{ action: any, showNumbers: boolean, onClose: () => void, onSave: (a: any) => void, onSkip: () => void, add?: boolean }} p
 */
function EditSheet({ action, showNumbers, onClose, onSave, onSkip, add = false }) {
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
  const [bare, setBare] = useState(false);
  const save = () => {
    if (add && ![v.reps, v.sec, v.m].some(x => Number.isFinite(x) && x > 0)) { haptic("tick"); setBare(true); return; }
    /** @type {any} */
    const next = {};
    for (const [k, x] of Object.entries(v)) if (x !== undefined && x !== null && x !== "") next[k] = x;
    onSave(next);
  };
  const tape = action.type === "mesure" ? measureOf(action.zone) : undefined;
  const title = action.type === "serie" ? (ex ? ex.name : String(action.exercise || "Série")) : tape ? tape.name : action.type === "poids" ? "Pesée" : "Repas";
  /** @param {string} k @param {any} control */
  const field = (k, control) => html`<div class="sb-field"><span class="sb-field-k">${k}</span>${control}</div>`;
  return html`<${Sheet} open=${true} onClose=${onClose} title=${title}
    footer=${html`<${Button} kind="ghost" onClick=${onSkip}>${add ? "Annuler" : "Ne pas noter"}<//><${Button} icon="check" onClick=${save}>${add ? "Ajouter" : "Valider"}<//>`}>
    <div class="stack sb-edit" style="--gap:14px">
      ${action.type === "serie" && html`
        ${field("Séries", html`<${Stepper} value=${Number.isFinite(v.sets) ? v.sets : 1} onChange=${x => set({ sets: Math.round(x || 1) })}
          step=${1} min=${1} max=${20} decimals=${0} label="Nombre de séries" />`)}
        <${Segmented} value=${unit} onChange=${measure} label="Ce que tu as compté"
          options=${[{ value: "reps", label: "Répétitions" }, { value: "sec", label: "Durée" }, { value: "m", label: "Distance" }]} />
        ${unit === "reps" && field("Répétitions", html`<${Stepper} value=${v.reps} onChange=${x => set({ reps: Math.round(x || 1) })}
          step=${1} min=${1} max=${200} decimals=${0} label="Répétitions par série" />`)}
        ${bare && !Number.isFinite(v.reps) && unit === "reps" && html`<p class="small sb-fill-miss" role="alert"><${Icon} name="info" />Dis combien de répétitions, ou choisis « Durée ».</p>`}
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
      ${tape && field("Mesure", html`<${Stepper} value=${v.cm} onChange=${x => setV(({ said, ...o }) => ({ ...o, cm: x || action.cm }))}
        step=${0.5} min=${tape.min} max=${tape.max} decimals=${1} unit="cm" label=${tape.name} />`)}
      ${tape && html`<p class="xs muted">${tape.how}</p>`}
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
