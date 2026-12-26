// @ts-check
/* Accueils de l'app élève.
   - JoinFlow : l'élève invité par son coach est en ligne en 2 minutes, pas plus (bienvenue → prénom → santé → partage
     → c'est parti). Le monde ne change qu'à la fin, en UN seul changement ; d'ici là, un brouillon sur ce téléphone
     (join-draft.js) et une entrée d'historique par étape : recharger ou faire « retour » ne fait rien perdre.
   - SoloOnboarding : « Je m'entraîne sans coach » (prénom → objectif → expérience → rythme → matériel → santé →
     programme → couleur). Les données restent sur le téléphone ; le monde solo est construit par
     onboarding-solo.js (pur, testé). */
import { html, useEffect, useLayoutEffect, useMemo, useRef, useState } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { store, useWorld } from "../../lib/store.js";
import { isUnavailable } from "../../lib/idb.js";
import * as E from "../../engine/index.js";
import { Badge, Button, Chip, Collapsible, Empty, Field, Input, Notice } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { UNAVAILABLE_LEAD } from "../../ui/app-overlays.js";
import { haptic } from "../../lib/haptics.js";
import { applyAccent } from "../../ui/theme.js";
import { saveSoloAccent, soloAccent } from "../shared/spaces.js";
import { useRestore } from "../shared/backup-ui.js";
import { SavedSheet } from "../shared/transfer-ui.js";
import { APP_NAME, ACCENTS, DEFAULT_ACCENT, VERSION } from "../../config.js";
import { HEALTH_IDS, HEALTH_INTRO, HEALTH_OK, UNSURE, TALK_IDS, CLEARANCE_WAIT, splitForm, formFlagged, healthAdvice, isAnswered, talkLine, talkWait } from "../../domain/health.js";
import { PREGNANCY_WITHOUT } from "../../domain/pregnancy.js";
import { isCareZone } from "../../domain/zones.js";
import { GOALS, programSummary, sessionMinutes, itemsOf } from "../../domain/program.js";
import { firstOfferLine, midWeekLine, planCount, planOn, versionOf } from "./first-offer.js";
import { initials, clean, cap, plural, properName } from "../../lib/format.js";
import { dayName, fmtDayRel, weekday, phoneTz } from "../../lib/dates.js";
import { FlowFrame, Chrono, StepTitle, BigChoice, PendingButton, pointTo, HOLD_MS } from "./onboarding-flow.js";
import { HealthQuestions, HealthAdvice, allAnswered, answeredCount, zonesAsked } from "./health-questions.js";
import { ScopeRow } from "./privacy-rows.js";
import { isLinked } from "../../lib/link.js";
import { TOGGLE_SCOPES, consentPreset, formeSafety, mealsWhat, sharedSummary, scopeOf } from "./privacy-scopes.js";
import {
  buildSoloWorld, recommendTemplates, equipmentOf, EXPERIENCE, GOAL_ICON, EQUIP_CHOICES, EQUIP_EXTRAS, equipLabel,
} from "./onboarding-solo.js";
import { agree, fmtChrono, lowerFirst, NB } from "./settings-words.js";
import { welcomeOf, welcomeFor } from "../shared/invite-link.js";
import { usePresenting } from "../shared/live-controls.js";
import { readJoinDraft, saveJoinDraft, clearJoinDraft, joinStepFor } from "./join-draft.js";
import { InstallSheet, useInstallWay } from "./install-help.js";
import { coachReceives, coachUnreached } from "./coach-reach.js";
import { CycleOffer, offersCycle, startCycle } from "./cycle-offer.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Level} Level */
/** @typedef {import("../../lib/types.js").GoalType} GoalType */

/** @typedef {import("../../domain/health.js").HealthForm} HealthForm */

/** Encore N réponses. @param {HealthForm} form */
const remaining = form => HEALTH_IDS.length - answeredCount(form);

/**
 * Première séance, telle que l'accueil la montrera ensuite (jamais « Aujourd'hui » un jour de repos) : aujourd'hui si
 * c'est un jour de séance (« quand tu veux » si elle est facultative), sinon la prochaine, avec son jour (`when` :
 * « Lundi 21 » ; `rel` : « demain », « lundi », comme l'accueil l'écrit : « Prévue demain »). Élève invité pas encore
 * arrivé : l'agenda tel qu'il sera à son arrivée (le programme commence ce jour-là). `why` : la phrase d'Aujourd'hui et
 * de Séances quand la première séance est proposée un jour de repos (« Prévue demain ; tu peux aussi la faire
 * maintenant. »), puis, arrivée en milieu de semaine, celle qui dit que rien n'est manqué (`midWeekLine`).
 * Durée et exercices : la séance que le moteur construira ce jour-là (version découverte, séance douce en attendant le
 * feu vert…), les chiffres d'Aujourd'hui (EN-07) : `minutes`, `exercises`, `count` (« 20 min · 3 exercices +
 * échauffement ») et `version` (« Version découverte », "" pour la séance entière). `due` : « Prévue demain », sans inviter à
 * la faire avant (feu vert attendu) ; "" si c'est aujourd'hui.
 * @param {World} w0 @param {Client} me0 @param {number} now
 * @returns {{ when: string, rel: string, today: boolean, why: string, due: string, name: string, minutes: number, exercises: number,
 *   count: string, version: string }|null}
 */
export function firstSession(w0, me0, now) {
  let w = w0, me = me0;
  // Invitation pas encore ouverte (K11) : rien n'est prévu avant l'arrivée. On regarde l'agenda juste après l'arrivée.
  if (me.invite && !me.invite.joinedAt) {
    const joined = E.acceptInvite(w0, { code: me.invite.code }, now);
    const after = joined !== w0 ? joined.clients.find(c => c.id === me0.id) : null;
    if (!after) return null;
    w = joined; me = after;
  }
  const program = w.programs.find(p => p.id === me.programId);
  const ag = program ? E.agendaFor(w, me.id, now) : null;
  if (!program || !ag) return null;
  const today = E.todayOf(me, now);
  /** @type {{date: string, sessionId?: string, name?: string, optional?: boolean}|null} */
  let pick = null;
  // Première séance possible dès aujourd'hui, un jour de repos (nouvel élève, `today.first`) : la phrase d'Aujourd'hui
  // et de Séances (« Prévue demain ; tu peux aussi la faire maintenant. »).
  let why = "", due = "";
  if (ag.today && ag.today.kind === "seance") {
    pick = { date: today, sessionId: ag.today.sessionId, name: ag.today.name, optional: !!ag.today.optional };
    if (ag.today.first && ag.next) { why = firstOfferLine(ag.next.date, today); due = `Prévue ${E.dayWord(ag.next.date, today)}`; }
  } else if (ag.next) pick = ag.next;
  if (!pick) return null;
  const s = program.sessions.find(x => x.id === pick?.sessionId);
  const name = pick.name || (s && s.name) || "";
  if (!name) return null;
  const isToday = pick.date === today;
  const when = isToday ? (pick.optional ? "Quand tu veux, dès aujourd'hui" : "Aujourd'hui") : `${cap(dayName(weekday(pick.date)))} ${Number(pick.date.slice(8, 10))}`;
  const day = ag.days.find(d => d.date === pick?.date);
  const plan = pick.sessionId ? planOn(w, me, { date: pick.date, sessionId: pick.sessionId, express: isToday ? !!ag.today.express : !!(day && day.express) }, now) : null;
  const minutes = plan ? plan.minutes || 0 : s ? sessionMinutes(s) : 0;
  const exercises = plan ? plan.items.length : s ? itemsOf(s).length : 0;
  const count = plan ? planCount(plan) : [minutes ? `${minutes} min` : "", exercises ? plural(exercises, "exercice") : ""].filter(Boolean).join(" · ");
  why = [why, midWeekLine(w, me, { date: today, sessionId: pick.sessionId, agenda: ag })].filter(Boolean).join(" ");
  return { when, rel: fmtDayRel(pick.date, today), today: isToday, why, due: due || (isToday ? "" : `Prévue ${fmtDayRel(pick.date, today)}`), name, minutes, exercises, count, version: plan ? versionOf(plan) : "" };
}

/**
 * Peut-elle faire sa première séance tout de suite ? La règle de domain/health.js, dite en une phrase avant la carte de la
 * première séance (EN-09) ; null si toutes les réponses sont « non ».
 * - feu vert d'un médecin attendu (un « oui » ou « je ne sais pas » à `CLEARANCE_IDS`) : séances douces seulement ;
 * - grossesse ou « autre raison » : en parler d'abord ; d'ici là, les mêmes séances douces (ELV-06) ;
 * - sinon : la première séance se fait, et on en parle à son médecin. Rien n'est adouci : l'app ne dit pas « en douceur ».
 * Jamais « quand tu veux » au-dessus d'une séance douce (`kind` : la carte s'accorde).
 * @param {HealthForm} form @param {string} coach prénom du coach (ou « ton coach »)
 * @returns {{ kind: 'feu-vert'|'avant'|'douceur', text: string }|null}
 */
export function startDecision(form, coach) {
  const f = form || {};
  if (!formFlagged(f)) return null;
  if (healthAdvice(f, null).clearance) {
    return { kind: "feu-vert", text: `Il te faut d'abord le feu vert d'un médecin. En attendant, ta première séance reste douce${NB}: marche et mobilité, sans charge.` };
  }
  /** @param {string} id */
  const said = id => f[id] === true || f[id] === UNSURE;
  // Grossesse, autre raison : la même phrase qu'Aujourd'hui et avant la séance, jusqu'à « J'en ai parlé » (EN-09).
  const talk = TALK_IDS.filter(said);
  if (talk.length) return { kind: "avant", text: talkLine(talk, coach, true) };
  return { kind: "douceur", text: `Tu peux faire ta première séance, à ton rythme. Parles-en à ton médecin dès que tu peux, et dis-le à ${coach}.` };
}

/**
 * Introduction du questionnaire santé : ce que deviennent les réponses, vrai sur ce téléphone (EN-12). Téléphone d'un
 * élève invité : le coach ne reçoit rien d'ici, l'app ne dit pas que les réponses l'aident.
 * @param {string} coach prénom du coach (ou « ton coach ») @param {boolean} unreached
 */
export function healthIntro(coach, unreached) {
  if (!unreached) return HEALTH_INTRO.replace("ton coach", coach);
  const i = HEALTH_INTRO.indexOf("Tes réponses");
  const head = (i > 0 ? HEALTH_INTRO.slice(0, i) : HEALTH_INTRO).trim();
  return `${head} Tes réponses adaptent tes séances sur ce téléphone. Démo${NB}: ${coach} ne les reçoit pas, dis-lui toi-même ce qui compte.`;
}

/**
 * L'arrivée de l'élève invité, en un seul changement du monde (pur) : prénom, santé, partage, mot de bienvenue du
 * coach (K12 : son premier message, posté avant l'arrivée, une seule fois), puis l'invitation acceptée. Invitation
 * refusée (code inconnu) : même monde, rien d'enregistré.
 * Santé : `answers` est le formulaire (oui, non ou « je ne sais pas », compté « oui ») ; `zones` : les zones choisies
 * sous « Où ? » (os et articulations), qui deviennent des zones à ménager ; `words` : ses précisions, pour son coach ; `cycle` : suivi allumé.
 * @param {World} w0 @param {{ clientId: string, firstName: string, answers: HealthForm, zones?: string[], words?: Record<string, string>,
 *   share: Record<string, boolean>, cycle?: boolean }} a @param {number} now @returns {World}
 */
export function joinWorld(w0, a, now) {
  let x = w0;
  const c = x.clients.find(k => k.id === a.clientId);
  if (!c || !c.invite) return w0;
  const clientId = c.id;
  const first = properName(clean(a.firstName, 40));
  if (first && first !== c.firstName) x = E.updateClient(x, { clientId, patch: { firstName: first } }, now);
  const { answers, unsure } = splitForm(a.answers);
  const picked = zonesAsked(a.answers) && Array.isArray(a.zones) ? a.zones : [];
  // « Je ne sais pas où », sans zone cochée : séance prudente jusqu'à ce qu'une zone soit choisie (NC-02).
  const whereUnsure = picked.includes(UNSURE) && !picked.some(isCareZone);
  x = E.answerHealth(x, { clientId, answers, unsure, whereUnsure, words: a.words || {} }, now);
  for (const z of picked) if (isCareZone(z)) x = E.addZone(x, { clientId, zone: z }, now);
  for (const s of TOGGLE_SCOPES) x = E.setConsent(x, { clientId, scope: s, value: !!a.share[s] }, now);
  x = E.setConsent(x, { clientId, scope: "cycle", value: "rien" }, now);
  if (a.cycle && offersCycle(c, a.answers)) x = startCycle(x, clientId, now);
  // Le mot automatique reprend le prénom choisi ici (« Sam »), pas celui du lien (« Nadia », ou « nadia » tapé vite) ; un mot
  // écrit par le coach reste tel quel (P2-1). Déjà posté (sous l'un ou l'autre prénom) : pas de second mot.
  const stored = c.invite.joinedAt ? "" : welcomeOf(c);
  const welcome = welcomeFor(welcomeFor(stored, c.firstName.toLowerCase(), first), c.firstName, first);
  const thread = x.messages.filter(m => m && m.clientId === clientId);
  const already = !!welcome && thread.some(m => m.from === "coach" && (m.text === welcome || m.text === stored));
  if (welcome && !already) {
    // Écrit par le coach avec l'invitation : il ouvre le fil, avant les annonces déjà posées (nouveau programme…).
    const oldest = thread.reduce((t, m) => (Number.isFinite(m.at) && m.at < t ? m.at : t), Infinity);
    x = E.sendMessage(x, { clientId, from: "coach", kind: "texte", text: welcome, opens: true }, oldest <= now ? oldest - 1 : now);
  }
  const joined = E.acceptInvite(x, first ? { code: c.invite.code, firstName: first } : { code: c.invite.code }, now);
  const after = joined.clients.find(k => k.id === clientId);
  return after && after.invite && after.invite.joinedAt && joined.me.clientId === clientId ? joined : w0;
}

/* ================================================================================================================
   Accueil de l'élève invité
   ================================================================================================================ */

const JOIN_STEPS = ["Bienvenue", "Ton prénom", "Ta santé", "Ce que ton coach voit", "C'est parti"];
/** Ce que le coach voit toujours, en une ligne : sans ça, pas de programme adapté. */
const ALWAYS = { ...scopeOf("seances"), title: "Séances et santé", what: "Ce que tu fais, ton ressenti et tes réponses santé.", why: "" };
/** Étape « Ce que ton coach voit » : un accord se lit ; « J'ai lu, continuer » attend un peu plus (ED-03). */
const SHARE_HOLD_MS = 800;
/** Aide sous le champ du prénom (ED-34) : la limite est dite avant, jamais découverte en coupant le prénom. */
export const NAME_HINT = "Ton prénom suffit (40 caractères au plus).";

/**
 * Amène à la première question santé sans réponse (bouton « Encore N réponses pour continuer »).
 * @param {HealthForm} form
 */
function showMissing(form) {
  const id = HEALTH_IDS.find(q => !isAnswered(form[q]));
  if (!id || typeof document === "undefined") return;
  const el = /** @type {HTMLElement|null} */ (document.querySelector(`.sc-flow [data-q="${id}"]`));
  pointTo(el, el ? /** @type {HTMLElement|null} */ (el.querySelector(".sc-yn")) : null);
}

/** @param {{ base: string, clientId: string }} props */
export function JoinFlow({ base, clientId }) {
  const w = useWorld();
  const nav = useNav();
  const toast = useToast();
  // Le chrono et « Prête en 48 s » servent la démonstration du coach (mode présentation), jamais l'élève (ED-21).
  const presenting = usePresenting();
  const me = w.clients.find(c => c.id === clientId) || null;
  const habits = E.habitsOf(me).length > 0; // choisies par son coach : le partage des repas les montre aussi
  const t0 = useRef(Date.now());
  // Brouillon de cet élève (rechargement, « retour », lien rouvert) : relu une fois, à l'ouverture (ED-08).
  const [draft] = useState(() => readJoinDraft(clientId));
  // Prénom provisoire (« Nouvel élève », invitation sans prénom) : champ vide, l'élève écrit le sien.
  const provisional = !!me && me.provisionalName === true;
  // Vrai lien : la page d'arrivée a déjà souhaité la bienvenue (shared/arrival.js), et le prénom est connu s'il était dans le lien.
  const real = isLinked(w.ns), open0 = !real ? 0 : me && !provisional && clean(me.firstName, 40) ? 2 : 1;
  const [name, setName] = useState(() => (draft ? draft.name : me && !provisional ? me.firstName : ""));
  const [answers, setAnswers] = useState(/** @type {HealthForm} */ (draft ? draft.answers : {}));
  const [zones, setZones] = useState(/** @type {string[]} */ (draft ? draft.zones : []));
  const [words, setWords] = useState(/** @type {Record<string, string>} */ ((draft && draft.words) || {}));
  const [share, setShare] = useState(() => ({ ...consentPreset(me ? me.level : undefined), ...(draft ? draft.share : {}) }));
  const [cycle, setCycle] = useState(() => !!(draft && draft.cycle)), offered = offersCycle(me, answers);
  const [sec, setSec] = useState(0);
  const [saving, setSaving] = useState(false);
  const [installOpen, setInstallOpen] = useState(false);
  const installWay = useInstallWay();
  // Nouveau téléphone, lien rouvert : le suivi d'avant se remet d'ici (RE-01), pas seulement depuis l'accueil.
  const [saved, setSaved] = useState(false);
  const canRestore = !presenting && coachUnreached(w);
  const lastGo = useRef({ to: -1, at: 0 });
  // Chaque étape est une entrée de l'historique (`?e=2`) : « retour » (bouton, geste, Android) ramène à l'étape d'avant.
  // Ouverture sans étape dans l'adresse avec un brouillon : on reprend à son étape (`boot`, le temps de refaire
  // l'historique des étapes d'avant).
  const [boot, setBoot] = useState(() => (nav.params.e === undefined && draft && draft.step > 0 ? draft.step : -1));
  const want = boot >= 0 ? boot : nav.params.e === undefined ? open0 : Number(nav.params.e);
  const step = Math.max(real ? 1 : 0, joinStepFor(want, { name, answers }));
  // Sens de la transition : seulement quand l'étape change (le reste du temps, la classe ne bouge pas).
  const motion = useRef({ step, dir: 1, resumeAt: draft && draft.step > 0 ? step : -1 });
  if (motion.current.step !== step) motion.current = { step, dir: step > motion.current.step ? 1 : -1, resumeAt: -1 };
  const stepNow = useMemo(() => Date.now(), [step]);
  // Dernière étape : la première séance du monde tel qu'il sera après « C'est parti », réponses santé comprises (feu vert
  // attendu, zones à ménager) : les chiffres qu'Aujourd'hui affichera (EN-07).
  const first = useMemo(() => {
    if (!me || step !== JOIN_STEPS.length - 1) return null;
    const j = joinWorld(w, { clientId, firstName: clean(name, 40), answers, zones, share }, stepNow);
    const meJ = j !== w ? j.clients.find(c => c.id === clientId) : null;
    return meJ ? firstSession(j, meJ, stepNow) : firstSession(w, me, stepNow);
  }, [w, me, stepNow, step, answers, zones, name, share, clientId]);
  /** @param {number} n */
  const pathOf = n => (n > 0 ? `${base}?e=${n}` : base);

  // Reprise : l'historique des étapes d'avant est refait, pour que « retour » y mène ; l'étape reprise reste montrée
  // jusqu'à ce que l'adresse la porte.
  useLayoutEffect(() => {
    if (boot < 0) return;
    for (let i = 1 + open0; i <= step; i++) nav.go(pathOf(i));
  }, []);
  // Adresse alignée sur l'étape montrée (étape demandée pas encore permise : prénom ou réponses manquants).
  const urlStep = nav.params.e === undefined ? 0 : Number(nav.params.e);
  useEffect(() => {
    if (boot >= 0) { if (urlStep === step) setBoot(-1); return; }
    if (urlStep !== step) nav.go(pathOf(step), { replace: true });
  }, [boot, urlStep, step]);
  // Brouillon gardé à chaque réponse, dès que l'accueil a commencé (une fois parti de « Bienvenue »).
  const started = useRef(!!draft);
  if (step > 0) started.current = true;
  useEffect(() => {
    if (!me || !started.current) return;
    saveJoinDraft({ clientId, step, name, answers, zones, words, share, cycle, at: Date.now() });
  }, [step, name, answers, zones, words, share, cycle]);

  if (!me) {
    return html`<div class="scroll"><div class="page top-safe">
      <${Empty} icon="user" title="Invitation introuvable" text=${real ? "Rouvre le lien envoyé par ton coach." : "Choisis un élève dans le menu de la démo."} />
    </div></div>`;
  }
  const coach = w.coach;
  const coachName = coach ? coach.firstName : "ton coach";
  const Coach = coach ? coach.firstName : "Ton coach";
  // Téléphone d'un élève invité (EQ-15) : rien ne part d'ici ; l'accueil ne dit jamais « {Coach} voit » ou « le verra ».
  const unreached = coachUnreached(w);
  const program = w.programs.find(p => p.id === me.programId) || null;
  const flagged = formFlagged(answers);
  const clearance = healthAdvice(answers, null).clearance;
  const last = JOIN_STEPS.length - 1;
  const resumed = motion.current.resumeAt === step && step > 0;

  /** @param {number} n */
  const go = n => {
    const to = Math.max(0, Math.min(last, n));
    if (to === step) return;
    // Deuxième tap d'un double tap arrivé avant le nouvel écran : même demande, ignorée (une seule entrée d'historique).
    const at = Date.now();
    if (lastGo.current.to === to && at - lastGo.current.at < HOLD_MS) return;
    lastGo.current = { to, at };
    if (to === last) setSec(Math.max(1, Math.round((Date.now() - t0.current) / 1000)));
    if (to > step) nav.go(pathOf(to));
    else if (nav.canBack && to === step - 1) nav.back(pathOf(to));
    else nav.go(pathOf(to), { replace: true });
  };
  const next = () => { haptic("tap"); go(step + 1); };

  const finish = () => {
    if (saving) return;
    setSaving(true);
    const now = Date.now();
    const firstName = clean(name, 40);
    store.update("Bienvenue", w0 => joinWorld(w0, { clientId, firstName, answers, zones, words, share, cycle }, now), { undoable: false });
    const after = store.get().clients.find(c => c.id === clientId);
    if (after && after.invite && after.invite.joinedAt) {
      clearJoinDraft();
      haptic("success");
      nav.go(base, { replace: true });
    } else {
      setSaving(false);
      toast("Impossible de terminer pour l'instant. Réessaie dans un instant.", { tone: "danger" });
    }
  };

  /** @type {any} */
  let body = null;
  /** @type {any} */
  let footer = null;
  let center = false;

  if (step === 0) {
    center = true;
    const goal = lowerFirst(me.goal.label || "");
    body = html`<div class="sc-hero">
      <div class="sc-coach-mark" aria-hidden="true">${coach ? initials(coach.firstName, coach.lastName) : "?"}</div>
      <div class="eyebrow">Invitation</div>
      <${StepTitle}>${Coach} t'invite sur ${APP_NAME}<//>
      <p class="sc-lead">${program
        ? `Ton programme est prêt${NB}: ${programSummary(program)} · objectif ${goal}.`
        : `${Coach} prépare ton programme · objectif ${goal}.`}</p>
      ${coach && coach.proCard && html`<${Badge} tone="ok" icon="badge-check">Carte professionnelle renseignée<//>`}
    </div>`;
    footer = html`
      <${Button} kind="primary" size="l" block iconRight="arrow-right" onClick=${next}>Commencer<//>
      ${canRestore && html`<${Button} kind="ghost" block icon="upload" onClick=${() => { haptic("tap"); setSaved(true); }}>J'ai une sauvegarde de mon suivi<//>`}
      <p class="sc-foot-note">2 minutes, pas plus. Ni e-mail, ni mot de passe.</p>`;
  } else if (step === 1) {
    const ok = !!clean(name, 40);
    body = html`
      <${StepTitle}>Comment <span class="sc-nowrap">veux-tu</span> qu'on <span class="sc-nowrap">t'appelle${NB}?</span><//>
      <p class="sc-lead">${provisional ? (coachReceives(w) ? `${Coach} le verra dans ton suivi.` : "C'est ainsi que l'app s'adressera à toi.") : `${Coach} a créé ton espace sous ce prénom. Tu peux le changer.`}</p>
      <${Field} hint=${NAME_HINT} class="sc-name-field">
        <${Input} value=${name} onInput=${setName} maxLength=${40} label="Ton prénom" placeholder="Ton prénom"
          autoComplete="given-name" enterKeyHint="next" onEnter=${() => ok && next()} class="sc-big-input" />
      <//>
      <p class="sc-note"><${Icon} name="lock" />Pas d'e-mail ni de mot de passe${NB}: ton espace est déjà prêt.</p>`;
    footer = html`<${Button} kind="primary" size="l" block disabled=${!ok} onClick=${next}>Continuer<//>`;
  } else if (step === 2) {
    const done = allAnswered(answers);
    body = html`
      <div class="eyebrow">Avant de commencer</div>
      <${StepTitle}>Ta santé, en 7 questions<//>
      <p class="sc-lead">${healthIntro(coachName, unreached)}</p>
      <${HealthQuestions} form=${answers} onChange=${setAnswers} coach=${coach ? coach.firstName : null} idPrefix="join-hq"
        okText=${HEALTH_OK} zones=${zones} onZones=${setZones} me=${me} words=${words} onWords=${setWords} />
      ${offered && html`<${CycleOffer} on=${cycle} onChange=${setCycle} coach=${coachName} />`}`;
    footer = done
      ? html`<${Button} kind="primary" size="l" block onClick=${next}>Continuer<//>`
      : html`<${PendingButton} onShow=${() => showMissing(answers)}>Encore ${plural(remaining(answers), "réponse")} pour continuer<//>`;
  } else if (step === 3) {
    const showCycle = me.sex !== "M";
    body = html`
      <${StepTitle}>Ce ${E.queNom(coachName)} voit<//>
      <p class="sc-lead">${unreached
        ? `Tu choisis ce que tu acceptes de partager. Démo${NB}: ${coachName} ne reçoit rien de ce téléphone.`
        : "Tu choisis, et tu peux changer d'avis dans Moi."}</p>
      <div class="sc-scopes">
        <${ScopeRow} scope=${ALWAYS} on=${true} coach=${coachName} />
        ${TOGGLE_SCOPES.map(id => html`<${ScopeRow} key=${id} scope=${scopeOf(id, habits)} on=${!!share[id]} coach=${coachName} why=""
          what=${id === "nutrition" ? mealsWhat(E.nutritionModeOf(me), habits) : id === "corps" ? "Ton poids et tes mensurations." : undefined}
          onChange=${(/** @type {boolean} */ v) => setShare({ ...share, [id]: v })} />`)}
      </div>
      <p class="sc-note"><${Icon} name="shield-alert" />${formeSafety(coachName, E.rulesOf(w, clientId).painThreshold, unreached)}</p>
      ${showCycle && html`<p class="sc-note"><${Icon} name="lock" />Ton cycle${cycle && offered ? "" : ", si tu le suis,"} reste privé tant que tu ne choisis pas de le partager.</p>`}`;
    footer = html`<${Button} kind="primary" size="l" block onClick=${next}>J'ai lu, continuer<//>`;
  } else {
    center = true;
    const firstName = properName(clean(name, 40)) || me.firstName;
    const ready = `${agree(me.sex, "Prêt", "Prête", "Tout est prêt")} en ${fmtChrono(sec).replace(/ /g, NB)}`;
    // Ce que disent ses réponses santé, en une phrase, avant la carte (EN-09) : jamais « quand tu veux » si elle doit
    // attendre un feu vert ou en parler d'abord.
    const decision = startDecision(answers, coachName);
    const soft = clearance || (!!decision && decision.kind === "avant"); // marche et mobilité, sans charge : le moteur aussi
    const eyebrow = !first ? "Ta première séance" : soft ? "Ta première séance, en douceur" : "Ta première séance, quand tu veux";
    body = html`
      <div class=${`sc-hero${decision ? " sc-hero-tight" : ""}`}>
        <div class="sc-done-mark" aria-hidden="true"><${Icon} name="check" stroke=${2.6} /></div>
        ${presenting
          ? html`<${StepTitle}>${ready}<//><p class="sc-lead">Bienvenue, ${firstName}. ${Coach} a tout préparé.</p>`
          : html`<${StepTitle}>Bienvenue, ${firstName}${NB}!<//><p class="sc-lead">${Coach} a tout préparé.</p>`}
      </div>
      ${decision && html`<div class=${`sc-decide ${decision.kind}`} role="note">
        <${Icon} name=${decision.kind === "douceur" ? "heart" : "shield-alert"} /><p>${decision.text}</p>
      </div>`}
      <div class="sc-first">
        <div class="eyebrow">${eyebrow}</div>
        ${first
          ? html`<div class="sc-first-t wrap-any">${first.name}</div>
            <div class="sc-first-s">${(soft ? [first.due, first.count] : [first.today ? "" : first.due, first.version, first.count]).filter(Boolean).join(" · ")}</div>
            ${/* L'encadré dit d'attendre : ni la même phrase une seconde fois, ni « tu peux aussi la faire maintenant ». */ first.why && !soft && html`<div class="sc-first-s">${first.why}</div>`}`
          : html`<div class="sc-first-t">${Coach} la prépare en ce moment.</div>`}
      </div>
      ${unreached && html`<p class="sc-note"><${Icon} name="smartphone" />Tu acceptes de partager${NB}: ${lowerFirst(sharedSummary({ ...share, seances: true, cycle: "rien" }, false, habits))}. Démo${NB}: rien ne part de ce téléphone.</p>`}
      ${/* Lus à l'instant, sous ses réponses : ici, ce qui décide est dans l'encadré, le reste se rouvre. */ flagged && html`<div class="sc-again"><${Collapsible} title="Relire les conseils"><${HealthAdvice} form=${answers} coach=${coach ? coach.firstName : null} zones=${zones} title="Avant ta première séance" /><//></div>`}`;
    // Vrai suivi : l'accueil le propose dès l'arrivée (link-tips.js). Ici, une seule chose à faire.
    footer = html`<${Button} kind="primary" size="l" block loading=${saving} iconRight="arrow-right" onClick=${finish}>C'est parti<//>
      ${!presenting && !real && installWay !== "deja" && html`<${Button} kind="ghost" block icon="smartphone" onClick=${() => setInstallOpen(true)}>Mets ${APP_NAME} sur ton écran d'accueil<//>`}`;
  }

  return html`<${FlowFrame} label=${`Accueil : ${JOIN_STEPS[step]}`} step=${step - (real ? 1 : 0)} count=${JOIN_STEPS.length - (real ? 1 : 0)} dir=${motion.current.dir}
    center=${center} onBack=${step > (real ? 1 : 0) ? () => go(step - 1) : null} footer=${footer} hold=${step === 3 ? SHARE_HOLD_MS : HOLD_MS}
    aside=${presenting && step < last ? html`<${Chrono} start=${t0.current} />` : null}>
    ${resumed && html`<div class="sc-resume" role="status"><${Icon} name="rotate-ccw" />On reprend où tu en étais${NB}: tes réponses sont gardées.</div>`}
    ${body}<//>
  <${InstallSheet} open=${installOpen} onClose=${() => setInstallOpen(false)} coach=${coach ? coach.firstName : null} />
  ${canRestore && html`<${SavedSheet} open=${saved} onClose=${() => setSaved(false)} fresh=${true} />`}`;
}

/* ================================================================================================================
   Accueil solo : « Je m'entraîne sans coach »
   ================================================================================================================ */

const SOLO_STEPS = ["Ton prénom", "Ton objectif", "Ton expérience", "Ton rythme", "Ton matériel", "Ta santé", "Ton programme", "Ta couleur"];
const RHYTHM = [
  { n: 2, sub: "Pour démarrer en douceur." },
  { n: 3, sub: "Le bon rythme pour progresser." },
  { n: 4, sub: "Pour avancer plus vite." },
  { n: 5, sub: "Si tu t'entraînes déjà beaucoup." },
  { n: 6, sub: "Pour les plus habitués." },
];
/**
 * Avant de choisir un programme : ce que seront d'abord ses séances, et quand il prend la suite ("" : rien n'attend). Les mêmes mots que
 * sur Aujourd'hui. @param {HealthForm} form
 */
export function soloWait(form) {
  const said = (/** @type {string} */ id) => form[id] === true || form[id] === UNSURE, talk = TALK_IDS.filter(said);
  const now = healthAdvice(form, null).clearance ? CLEARANCE_WAIT : talk.length ? talkWait(talk) : "";
  return now && `${now} Ensuite, le programme que tu choisis prend le relais${said("grossesse") ? `, adapté${NB}: ${PREGNANCY_WITHOUT}` : ""}.`;
}
/** Réponses santé complètes pour un aperçu (les manquantes à « non »). @param {HealthForm} a @returns {HealthForm} */
const fullAnswers = a => Object.fromEntries(HEALTH_IDS.map(id => [id, isAnswered(a[id]) ? a[id] : false]));
/** Fuseau de l'appareil (sinon celui par défaut du moteur). */

/** @param {{ base: string }} props */
export function SoloOnboarding({ base }) {
  const nav = useNav();
  const toast = useToast();
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [name, setName] = useState("");
  const [goal, setGoal] = useState(/** @type {GoalType|null} */ (null));
  const [level, setLevel] = useState(/** @type {Level|null} */ (null));
  const [days, setDays] = useState(/** @type {number|null} */ (null));
  const [preset, setPreset] = useState(/** @type {'salle'|'halteres'|'corps'|null} */ (null));
  const [extras, setExtras] = useState(/** @type {string[]} */ ([]));
  const [answers, setAnswers] = useState(/** @type {HealthForm} */ ({}));
  const [zones, setZones] = useState(/** @type {string[]} */ ([]));
  const [cycle, setCycle] = useState(false);
  const [picked, setPicked] = useState(/** @type {string|null} */ (null));
  const [accent, setAccent] = useState(() => soloAccent() || DEFAULT_ACCENT);
  const [creating, setCreating] = useState(false);
  // Nouveau téléphone : tout le suivi revient d'un fichier, sans refaire l'inscription (VE-08).
  const restoring = useRestore({ fresh: true, onDone: () => nav.go(base, { replace: true }) });
  const timer = useRef(/** @type {any} */ (null));
  const last = SOLO_STEPS.length - 1;

  // La couleur de l'accueil solo est la sienne (jamais celle du coach de la démo) ; aperçu en direct.
  useLayoutEffect(() => { applyAccent(accent); }, [accent]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const proposals = useMemo(() => (goal && level && days && preset
    ? recommendTemplates({ goal, level, days, equipment: equipmentOf(preset, extras), answers, zones })
    : []), [goal, level, days, preset, extras, answers, zones]);
  // Ses premières séances, tant qu'un feu vert ou « J'en ai parlé » manque (ELV-06) : le programme ne vient qu'ensuite.
  const wait = soloWait(answers);
  const chosen = proposals.find(p => p.template.id === picked) || proposals[0] || null;
  // Aperçu de la dernière étape : la vraie première séance du monde qui va naître (pas « Aujourd'hui » un jour de repos).
  const previewFirst = useMemo(() => {
    if (step !== last || !chosen || !goal || !level || !days) return null;
    const now = Date.now();
    const draft = buildSoloWorld({ firstName: clean(name, 40) || "Moi", goal, level, days, answers: fullAnswers(answers), zones,
      templateId: chosen.template.id, timezone: phoneTz(), equipment: equipmentOf(preset, extras) }, now);
    const me = draft ? draft.clients[0] : null;
    return draft && me ? firstSession(draft, me, now) : null;
  }, [step, chosen, goal, level, days, preset, extras, answers, zones]);

  /** @param {number} n */
  const go = n => {
    clearTimeout(timer.current);
    const to = Math.max(0, Math.min(last, n));
    setDir(to >= step ? 1 : -1);
    setStep(to);
  };
  const next = () => { haptic("tap"); go(step + 1); };
  /** Choix unique : on montre la sélection, puis on avance. @param {() => void} set */
  const pickAndGo = set => { set(); clearTimeout(timer.current); timer.current = setTimeout(() => go(step + 1), 240); };

  const create = async () => {
    if (creating || !goal || !level || !days || !chosen) return;
    setCreating(true);
    const now = Date.now();
    const world = buildSoloWorld({
      firstName: clean(name, 40), goal, level, days, answers, zones, templateId: chosen.template.id,
      timezone: phoneTz(), appVersion: VERSION, equipment: equipmentOf(preset, extras),
    }, now);
    if (!world) {
      setCreating(false);
      toast("Impossible de créer ton espace. Vérifie tes réponses et réessaie.", { tone: "danger" });
      return;
    }
    saveSoloAccent(accent);
    haptic("success");
    try {
      await store.init(cycle && world.me.clientId && offersCycle(null, answers) ? startCycle(world, world.me.clientId, now) : world);
      nav.go(base, { replace: true });
    } catch (e) {
      setCreating(false);
      // Stockage refusé (navigation privée…) : réessayer n'y changerait rien ; même phrase que le reste de l'app.
      if (isUnavailable(e)) toast(`${UNAVAILABLE_LEAD} : ton espace solo ne peut pas y être créé.`, { tone: "danger", duration: 9000 });
      else toast("Le stockage du téléphone n'a pas répondu. Réessaie.", { tone: "danger" });
    }
  };

  /** @type {any} */
  let body = null;
  /** @type {any} */
  let footer = null;

  if (step === 0) {
    const ok = !!clean(name, 40);
    body = html`
      <div class="sc-hero left">
        <div class="app-logo" aria-hidden="true">${APP_NAME.slice(0, 1).toLowerCase()}</div>
        <div class="eyebrow">Je m'entraîne sans coach</div>
        <${StepTitle}>Comment <span class="sc-nowrap">t'appelles-tu${NB}?</span><//>
        <p class="sc-lead">Quelques questions, et ${APP_NAME} te propose un programme adapté.</p>
      </div>
      <${Field} hint=${NAME_HINT} class="sc-name-field">
        <${Input} value=${name} onInput=${setName} maxLength=${40} label="Ton prénom" placeholder="Ton prénom"
          autoComplete="given-name" enterKeyHint="next" onEnter=${() => ok && next()} class="sc-big-input" />
      <//>
      <p class="sc-note"><${Icon} name="smartphone" />Tes données restent sur ce téléphone${NB}: ni compte, ni serveur.</p>`;
    footer = html`
      <${Button} kind="primary" size="l" block disabled=${!ok} onClick=${next}>Continuer<//>
      <${Button} kind="ghost" block icon="upload" onClick=${() => { haptic("tap"); restoring.pick(); }}>J'ai déjà une sauvegarde<//>
      <${Button} kind="ghost" block onClick=${() => nav.go("/")}>Retour à l'accueil<//>`;
  } else if (step === 1) {
    body = html`
      <${StepTitle}>Quel est ton objectif${NB}?<//>
      <p class="sc-lead">Le principal, pour commencer. Ton programme suivra.</p>
      <div class="sc-big-list grid" role="group" aria-label="Objectif">
        ${GOALS.map(g => html`<${BigChoice} key=${g.id} pressed=${goal === g.id} icon=${GOAL_ICON[g.id] || "target"} title=${g.label.replace(/-/g, "\u2011")}
          onClick=${() => pickAndGo(() => { haptic("tick"); setGoal(g.id); })} />`)}
      </div>`;
    footer = html`<${Button} kind="primary" size="l" block disabled=${!goal} onClick=${next}>Continuer<//>`;
  } else if (step === 2) {
    body = html`
      <${StepTitle}>Où en es-tu${NB}?<//>
      <p class="sc-lead">Pour régler le niveau de détail de tes séances.</p>
      <div class="sc-big-list" role="group" aria-label="Expérience">
        ${EXPERIENCE.map(x => html`<${BigChoice} key=${x.value} pressed=${level === x.value} icon=${x.icon} title=${x.label} sub=${x.sub}
          onClick=${() => pickAndGo(() => { haptic("tick"); setLevel(x.value); })} />`)}
      </div>`;
    footer = html`<${Button} kind="primary" size="l" block disabled=${!level} onClick=${next}>Continuer<//>`;
  } else if (step === 3) {
    body = html`
      <${StepTitle}>Combien de séances par semaine${NB}?<//>
      <p class="sc-lead">Mieux vaut un rythme que tu tiens qu'un plan trop ambitieux.</p>
      <div class="sc-big-list" role="group" aria-label="Séances par semaine">
        ${RHYTHM.map(r => html`<${BigChoice} key=${r.n} pressed=${days === r.n} title=${plural(r.n, "séance")} sub=${r.sub}
          lead=${html`<span class="sc-big-num" aria-hidden="true">${r.n}</span>`}
          onClick=${() => pickAndGo(() => { haptic("tick"); setDays(r.n); })} />`)}
      </div>`;
    footer = html`<${Button} kind="primary" size="l" block disabled=${!days} onClick=${next}>Continuer<//>`;
  } else if (step === 4) {
    body = html`
      <${StepTitle}>Avec quel matériel${NB}?<//>
      <p class="sc-lead">Pour te proposer un programme faisable avec ce que tu as.</p>
      <div class="sc-big-list" role="group" aria-label="Matériel">
        ${EQUIP_CHOICES.map(q => html`<${BigChoice} key=${q.value} pressed=${preset === q.value} icon=${q.icon} title=${q.label} sub=${q.sub}
          onClick=${() => { haptic("tick"); setPreset(q.value); }} />`)}
      </div>
      ${preset && preset !== "salle" && html`<div class="sc-extras">
        <div class="sc-extras-t">Tu as aussi${NB}? <span class="muted">Facultatif</span></div>
        <div class="sc-chip-wrap" role="group" aria-label="Matériel en plus">
          ${EQUIP_EXTRAS.map(id => html`<${Chip} key=${id} pressed=${extras.includes(id)}
            onClick=${() => setExtras(extras.includes(id) ? extras.filter(x => x !== id) : [...extras, id])}>${equipLabel(id)}<//>`)}
        </div>
      </div>`}`;
    footer = html`<${Button} kind="primary" size="l" block disabled=${!preset} onClick=${next}>Continuer<//>`;
  } else if (step === 5) {
    const done = allAnswered(answers);
    body = html`
      <div class="eyebrow">Avant de commencer</div>
      <${StepTitle}>Ta santé, en 7 questions<//>
      <p class="sc-lead">Si tu hésites, choisis «${NB}Je ne sais pas${NB}»${NB}: ça compte comme un oui, par prudence. Tes réponses restent sur ce téléphone.</p>
      <${HealthQuestions} form=${answers} onChange=${setAnswers} coach=${null} idPrefix="solo-hq" okText=${HEALTH_OK}
        zones=${zones} onZones=${setZones} />
      ${offersCycle(null, answers) && html`<${CycleOffer} on=${cycle} onChange=${setCycle} />`}`;
    footer = done
      ? html`<${Button} kind="primary" size="l" block onClick=${next}>Continuer<//>`
      : html`<${PendingButton} onShow=${() => showMissing(answers)}>Encore ${plural(remaining(answers), "réponse")} pour continuer<//>`;
  } else if (step === 6) {
    body = html`
      <${StepTitle}>Ton programme<//>
      <p class="sc-lead">${proposals.length > 1
        ? "Choisi dans la bibliothèque d'après tes réponses. Le plus adapté est en premier."
        : "Choisi dans la bibliothèque d'après tes réponses."}</p>
      ${wait && html`<${Notice} tone="info" icon="heart">${wait}<//>`}
      <div class="stack" style="--gap:12px" role="radiogroup" aria-label="Programmes proposés">
        ${proposals.map((p, i) => html`<${ProposalCard} key=${p.template.id} p=${p} best=${i === 0 && proposals.length > 1}
          selected=${chosen ? chosen.template.id === p.template.id : false} onSelect=${() => { haptic("tick"); setPicked(p.template.id); }} />`)}
        ${!proposals.length && html`<${Empty} icon="clipboard-list" title="Aucun programme à proposer" text="Reviens en arrière et change une réponse." />`}
      </div>`;
    footer = html`<${Button} kind="primary" size="l" block disabled=${!chosen} onClick=${next}>Choisir ce programme<//>`;
  } else {
    const first = previewFirst;
    body = html`
      <${StepTitle}>Ta couleur<//>
      <p class="sc-lead">Pour que l'app te ressemble. Tu pourras la changer dans Moi.</p>
      <div class="sc-swatches" role="radiogroup" aria-label="Couleur de l'app">
        ${ACCENTS.map(a => html`<button type="button" key=${a.color} class="sc-swatch" role="radio" aria-checked=${String(accent === a.color)}
            style=${`--sw:${a.color}`} onClick=${() => { haptic("tick"); setAccent(a.color); }}>
          <span class="sc-swatch-dot" aria-hidden="true"><${Icon} name="check" stroke=${3} /></span>
          <span class="sc-swatch-l">${a.name}</span>
        </button>`)}
      </div>
      <div class="card hero sc-preview" aria-hidden="true">
        <div class="eyebrow">${wait ? "Ta première séance, en douceur" : "Ta première séance, quand tu veux"}</div>
        <div class="h2 wrap-any">${first ? first.name : chosen ? chosen.template.sessions[0]?.name || "" : ""}</div>
        <div class="sub small">${first && first.why ? first.why
          : first && !first.today ? `Prévue ${first.rel}${chosen ? ` · ${chosen.name}` : ""}`
          : chosen ? `${chosen.name} · ${chosen.summary}` : ""}</div>
        <span class="sc-preview-btn"><${Icon} name="play" />Commencer</span>
      </div>`;
    footer = html`<${Button} kind="primary" size="l" block loading=${creating} iconRight="arrow-right" onClick=${create}>C'est parti<//>`;
  }

  return html`<${FlowFrame} label=${`Je m'entraîne sans coach : ${SOLO_STEPS[step]}`} step=${step} count=${SOLO_STEPS.length} dir=${dir}
    onBack=${step > 0 ? () => go(step - 1) : () => nav.go("/")} backLabel=${step > 0 ? "Retour" : "Retour à l'accueil"}
    footer=${footer}>${body}<//>${step === 0 && restoring.view}`;
}

/**
 * Carte d'un programme proposé (radio).
 * @param {{ p: import("./onboarding-solo.js").Proposal, best: boolean, selected: boolean, onSelect: () => void }} props
 */
function ProposalCard({ p, best, selected, onSelect }) {
  const t = p.template;
  const [lo, hi] = p.minutes;
  const mins = lo && hi ? (lo === hi ? `${lo} min par séance` : `${lo} à ${hi} min par séance`) : "";
  const sessions = t.sessions.slice(0, 4);
  return html`<button type="button" class=${`sc-prop${selected ? " selected" : ""}`} role="radio" aria-checked=${String(selected)} onClick=${onSelect}>
    <span class="sc-prop-head">
      <span class="grow stack" style="--gap:4px">
        ${best && html`<span class="sc-prop-best"><${Icon} name="sparkles" />Le plus adapté</span>`}
        <span class="sc-prop-t">${p.name}</span>
        <span class="sc-prop-s">${p.summary}${mins ? ` · ${mins}` : ""}</span>
      </span>
      <span class="sc-radio" aria-hidden="true"></span>
    </span>
    ${p.reasons.length > 0 && html`<span class="sc-prop-why">
      ${p.reasons.map(r => html`<span key=${r}><${Icon} name="check" />${r}</span>`)}
    </span>`}
    ${p.swaps.length > 0 && html`<span class="sc-prop-swap"><${Icon} name="repeat" />${swapLine(p.swaps)}</span>`}
    ${p.missing.length > 0 && html`<span class="sc-prop-miss"><${Icon} name="info" />${`${p.need} ${p.need > 1 ? "exercices" : "exercice"} sur ${p.total} ${p.need > 1 ? "demandent" : "demande"} aussi${NB}: ${p.missing.map(q => lowerFirst(equipLabel(q))).join(", ")}.`}</span>`}
    <span class="sc-prop-sessions">
      ${sessions.map(s => html`<span key=${s.id} class="sc-prop-chip clamp1">${s.name}</span>`)}
      ${t.sessions.length > sessions.length && html`<span class="sc-prop-chip">+${t.sessions.length - sessions.length}</span>`}
    </span>
  </button>`;
}

/**
 * Une ligne pour dire ce qui change avec ton matériel : « Adapté à ton matériel : Presse à cuisses → Squat goblet,
 * et 3 autres exercices. »
 * @param {import("./onboarding-solo.js").Swap[]} swaps
 */
function swapLine(swaps) {
  const [a] = swaps;
  const more = swaps.length - 1;
  return `Adapté à ton matériel${NB}: ${a.fromName} → ${a.toName}${more > 0 ? `, et ${plural(more, "autre exercice", "autres exercices")}` : ""}.`;
}
