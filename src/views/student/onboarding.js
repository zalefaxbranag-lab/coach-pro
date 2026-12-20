// @ts-check
/* Accueils de l'app élève.
   - JoinFlow : l'élève invité par son coach est en ligne en 30 secondes (bienvenue → prénom → santé → partage →
     prêt). Rien n'est enregistré avant la fin ; tout part en UN seul changement du monde.
   - SoloOnboarding : « Je m'entraîne seul » (prénom → objectif → expérience → rythme → matériel → santé →
     programme → couleur). Les données restent sur le téléphone ; le monde solo est construit par
     onboarding-solo.js (pur, testé). */
import { html, useEffect, useMemo, useRef, useState } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { store, useWorld } from "../../lib/store.js";
import * as E from "../../engine/index.js";
import { Badge, Button, Card, Chip, Empty, Input, Notice } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { haptic } from "../../lib/haptics.js";
import { applyAccent } from "../../ui/theme.js";
import { saveSoloAccent, soloAccent } from "../shared/spaces.js";
import { APP_NAME, ACCENTS, DEFAULT_ACCENT, VERSION } from "../../config.js";
import { HEALTH_INTRO, HEALTH_NOTICE, HEALTH_OK, isFlagged } from "../../domain/health.js";
import { GOALS, programSummary, sessionMinutes, itemsOf } from "../../domain/program.js";
import { initials, clean, cap, plural } from "../../lib/format.js";
import { dayName, weekday } from "../../lib/dates.js";
import { FlowFrame, Chrono, StepTitle, BigChoice } from "./onboarding-flow.js";
import { HealthQuestions, allAnswered, answeredCount } from "./health-questions.js";
import { ScopeRow } from "./privacy-rows.js";
import { TOGGLE_SCOPES, consentPreset, sharedSummary, scopeOf } from "./privacy-scopes.js";
import {
  buildSoloWorld, recommendTemplates, equipmentOf, EXPERIENCE, GOAL_ICON, EQUIP_CHOICES, EQUIP_EXTRAS, equipLabel,
  SOLO_HEALTH_NOTICE,
} from "./onboarding-solo.js";
import { agree, fmtChrono, lowerFirst, NB } from "./settings-words.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Level} Level */
/** @typedef {import("../../lib/types.js").GoalType} GoalType */

/** Encore N réponses. @param {Record<string, boolean>} answers */
const remaining = answers => 7 - answeredCount(answers);

/**
 * Première séance prévue : aujourd'hui si c'est un jour de séance, sinon la prochaine.
 * @param {World} w @param {Client} me @param {number} now
 * @returns {{ when: string, name: string, minutes: number, exercises: number }|null}
 */
function firstSession(w, me, now) {
  const program = w.programs.find(p => p.id === me.programId);
  const ag = program ? E.agendaFor(w, me.id, now) : null;
  if (!program || !ag) return null;
  const today = E.todayOf(me, now);
  /** @type {{date: string, sessionId?: string, name?: string}|null} */
  let pick = null;
  if (ag.today && ag.today.kind === "seance") pick = { date: today, sessionId: ag.today.sessionId, name: ag.today.name };
  else if (ag.next) pick = ag.next;
  if (!pick) return null;
  const s = program.sessions.find(x => x.id === pick?.sessionId);
  const name = pick.name || (s && s.name) || "";
  if (!name) return null;
  const when = pick.date === today ? "Aujourd'hui" : `${cap(dayName(weekday(pick.date)))} ${Number(pick.date.slice(8, 10))}`;
  return { when, name, minutes: s ? sessionMinutes(s) : 0, exercises: s ? itemsOf(s).length : 0 };
}

/* ================================================================================================================
   Accueil de l'élève invité
   ================================================================================================================ */

const JOIN_STEPS = ["Bienvenue", "Ton prénom", "Ta santé", "Ce que ton coach voit", "C'est parti"];

/** @param {{ base: string, clientId: string }} props */
export function JoinFlow({ base, clientId }) {
  const w = useWorld();
  const nav = useNav();
  const toast = useToast();
  const me = w.clients.find(c => c.id === clientId) || null;
  const t0 = useRef(Date.now());
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [name, setName] = useState(me ? me.firstName : "");
  const [answers, setAnswers] = useState(/** @type {Record<string, boolean>} */ ({}));
  const [share, setShare] = useState(() => consentPreset(me ? me.level : undefined));
  const [sec, setSec] = useState(0);
  const [saving, setSaving] = useState(false);
  const stepNow = useMemo(() => Date.now(), [step]);
  const first = useMemo(() => (me ? firstSession(w, me, stepNow) : null), [w, me, stepNow]);

  if (!me) {
    return html`<div class="scroll"><div class="page top-safe">
      <${Empty} icon="user" title="Invitation introuvable" text="Choisis un élève dans le menu de la démo." />
    </div></div>`;
  }
  const coach = w.coach;
  const coachName = coach ? coach.firstName : "ton coach";
  const Coach = coach ? coach.firstName : "Ton coach";
  const program = w.programs.find(p => p.id === me.programId) || null;
  const flagged = isFlagged(answers);
  const last = JOIN_STEPS.length - 1;

  /** @param {number} n */
  const go = n => {
    const to = Math.max(0, Math.min(last, n));
    if (to === last) setSec(Math.max(1, Math.round((Date.now() - t0.current) / 1000)));
    setDir(to >= step ? 1 : -1);
    setStep(to);
  };
  const next = () => { haptic("tap"); go(step + 1); };

  const finish = () => {
    if (saving) return;
    const code = me.invite ? me.invite.code : "";
    setSaving(true);
    const now = Date.now();
    const first = clean(name, 40);
    store.update("Bienvenue", w0 => {
      let x = w0;
      const c = x.clients.find(k => k.id === clientId);
      if (!c) return w0;
      if (first && first !== c.firstName) x = E.updateClient(x, { clientId, patch: { firstName: first } }, now);
      x = E.answerHealth(x, { clientId, answers }, now);
      for (const s of TOGGLE_SCOPES) x = E.setConsent(x, { clientId, scope: s, value: !!share[s] }, now);
      x = E.setConsent(x, { clientId, scope: "cycle", value: "rien" }, now);
      return E.acceptInvite(x, { code }, now);
    }, { undoable: false });
    const after = store.get().clients.find(c => c.id === clientId);
    if (after && after.invite && after.invite.joinedAt) {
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
      <p class="sc-foot-note">Moins d'une minute. Ni e-mail, ni mot de passe.</p>`;
  } else if (step === 1) {
    const ok = !!clean(name, 40);
    body = html`
      <${StepTitle}>Comment <span class="sc-nowrap">veux-tu</span> qu'on <span class="sc-nowrap">t'appelle${NB}?</span><//>
      <p class="sc-lead">${Coach} a créé ton espace sous ce prénom. Tu peux le changer.</p>
      <${Input} value=${name} onInput=${setName} maxLength=${40} label="Ton prénom" placeholder="Ton prénom"
        autoComplete="given-name" enterKeyHint="next" onEnter=${() => ok && next()} class="sc-big-input" />
      <p class="sc-note"><${Icon} name="lock" />Pas d'e-mail ni de mot de passe${NB}: ton espace est déjà prêt.</p>`;
    footer = html`<${Button} kind="primary" size="l" block disabled=${!ok} onClick=${next}>Continuer<//>`;
  } else if (step === 2) {
    const done = allAnswered(answers);
    body = html`
      <div class="eyebrow">Avant de commencer</div>
      <${StepTitle}>Ta santé, en 7 questions<//>
      <p class="sc-lead">${HEALTH_INTRO.replace("ton coach", coachName)}</p>
      <${HealthQuestions} answers=${answers} onChange=${setAnswers} idPrefix="join-hq"
        flaggedText=${HEALTH_NOTICE.replace("Ton coach", Coach)} okText=${HEALTH_OK} />`;
    footer = html`<${Button} kind="primary" size="l" block disabled=${!done} onClick=${next}>
      ${done ? "Continuer" : `Encore ${plural(remaining(answers), "réponse")}`}<//>`;
  } else if (step === 3) {
    const showCycle = me.sex !== "M";
    body = html`
      <${StepTitle}>Ce que ${coachName} voit<//>
      <p class="sc-lead">Tu choisis ce que tu partages. Tu pourras changer d'avis à tout moment dans Moi.</p>
      <div class="sc-scopes">
        <${ScopeRow} scope=${scopeOf("seances")} on=${true} coach=${coachName} />
        ${TOGGLE_SCOPES.map(id => html`<${ScopeRow} key=${id} scope=${scopeOf(id)} on=${!!share[id]} coach=${coachName}
          onChange=${(/** @type {boolean} */ v) => setShare({ ...share, [id]: v })} />`)}
        ${showCycle && html`<${ScopeRow} scope=${scopeOf("cycle")} on=${false} coach=${coachName}
          what="Rien n'est partagé." why=${`Si tu suis ton cycle dans Moi, c'est toi qui choisis ce que ${coachName} en voit.`}
          right=${html`<${Badge} icon="lock">Privé<//>`} />`}
      </div>`;
    footer = html`<${Button} kind="primary" size="l" block onClick=${next}>Continuer<//>`;
  } else {
    center = true;
    const ready = `${agree(me.sex, "Prêt", "Prête", "Tout est prêt")} en ${fmtChrono(sec).replace(/ /g, NB)}`;
    const firstName = clean(name, 40) || me.firstName;
    body = html`
      <div class="sc-hero">
        <div class="sc-done-mark" aria-hidden="true"><${Icon} name="check" stroke=${2.6} /></div>
        <${StepTitle}>${ready}<//>
        <p class="sc-lead">Bienvenue, ${firstName}. ${Coach} a tout préparé.</p>
      </div>
      <div class="sc-first">
        <div class="eyebrow">Ta première séance</div>
        ${first
          ? html`<div class="sc-first-t wrap-any">${first.when} · ${first.name}</div>
            <div class="sc-first-s">${[first.minutes ? `${first.minutes} min` : "", first.exercises ? plural(first.exercises, "exercice") : ""].filter(Boolean).join(" · ")}</div>`
          : html`<div class="sc-first-t">${Coach} la prépare en ce moment.</div>`}
      </div>
      <p class="sc-note"><${Icon} name="eye" />${Coach} voit${NB}: ${lowerFirst(sharedSummary({ ...share, seances: true, cycle: "rien" }))}. Le reste est privé.</p>
      ${flagged && html`<${Notice} tone="info" icon="info">${`Tu as répondu « oui » à une question santé. Avant ta première séance, parles-en à un professionnel de santé. ${Coach} le verra dans ton suivi et adaptera ton programme.`}<//>`}`;
    footer = html`<${Button} kind="primary" size="l" block loading=${saving} iconRight="arrow-right" onClick=${finish}>C'est parti<//>`;
  }

  return html`<${FlowFrame} label=${`Accueil : ${JOIN_STEPS[step]}`} step=${step} count=${JOIN_STEPS.length} dir=${dir}
    center=${center} onBack=${step > 0 ? () => go(step - 1) : null} footer=${footer}
    aside=${step < last ? html`<${Chrono} start=${t0.current} />` : null}>${body}<//>`;
}

/* ================================================================================================================
   Accueil solo : « Je m'entraîne seul »
   ================================================================================================================ */

const SOLO_STEPS = ["Ton prénom", "Ton objectif", "Ton expérience", "Ton rythme", "Ton matériel", "Ta santé", "Ton programme", "Ta couleur"];
const RHYTHM = [
  { n: 2, sub: "Pour démarrer en douceur." },
  { n: 3, sub: "Le bon rythme pour progresser." },
  { n: 4, sub: "Pour avancer plus vite." },
  { n: 5, sub: "Si tu t'entraînes déjà beaucoup." },
  { n: 6, sub: "Pour les plus habitués." },
];
/** Fuseau de l'appareil (sinon celui par défaut du moteur). */
function deviceTz() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined; } catch { return undefined; } }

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
  const [answers, setAnswers] = useState(/** @type {Record<string, boolean>} */ ({}));
  const [picked, setPicked] = useState(/** @type {string|null} */ (null));
  const [accent, setAccent] = useState(() => soloAccent() || DEFAULT_ACCENT);
  const [creating, setCreating] = useState(false);
  const timer = useRef(/** @type {any} */ (null));
  const last = SOLO_STEPS.length - 1;

  // La couleur de l'accueil solo est la sienne (jamais celle du coach de la démo) ; aperçu en direct.
  useEffect(() => { applyAccent(accent); }, [accent]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const proposals = useMemo(() => (goal && level && days && preset
    ? recommendTemplates({ goal, level, days, equipment: equipmentOf(preset, extras) })
    : []), [goal, level, days, preset, extras]);
  const chosen = proposals.find(p => p.template.id === picked) || proposals[0] || null;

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
      firstName: clean(name, 40), goal, level, days, answers, templateId: chosen.template.id,
      timezone: deviceTz(), appVersion: VERSION,
    }, now);
    if (!world) {
      setCreating(false);
      toast("Impossible de créer ton espace. Vérifie tes réponses et réessaie.", { tone: "danger" });
      return;
    }
    saveSoloAccent(accent);
    haptic("success");
    try {
      await store.init(world);
      nav.go(base, { replace: true });
    } catch {
      setCreating(false);
      toast("Le stockage du téléphone n'a pas répondu. Réessaie.", { tone: "danger" });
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
        <div class="eyebrow">Je m'entraîne seul</div>
        <${StepTitle}>Comment <span class="sc-nowrap">t'appelles-tu${NB}?</span><//>
        <p class="sc-lead">Quelques questions, et ${APP_NAME} te propose un programme adapté.</p>
      </div>
      <${Input} value=${name} onInput=${setName} maxLength=${40} label="Ton prénom" placeholder="Ton prénom"
        autoComplete="given-name" enterKeyHint="next" onEnter=${() => ok && next()} class="sc-big-input" />
      <p class="sc-note"><${Icon} name="smartphone" />Tes données restent sur ce téléphone${NB}: ni compte, ni serveur.</p>`;
    footer = html`
      <${Button} kind="primary" size="l" block disabled=${!ok} onClick=${next}>Continuer<//>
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
      <p class="sc-lead">Réponds par oui ou par non. Tes réponses restent sur ce téléphone.</p>
      <${HealthQuestions} answers=${answers} onChange=${setAnswers} idPrefix="solo-hq" flaggedText=${SOLO_HEALTH_NOTICE} okText=${HEALTH_OK} />`;
    footer = html`<${Button} kind="primary" size="l" block disabled=${!done} onClick=${next}>
      ${done ? "Continuer" : `Encore ${plural(remaining(answers), "réponse")}`}<//>`;
  } else if (step === 6) {
    body = html`
      <${StepTitle}>Ton programme<//>
      <p class="sc-lead">${proposals.length > 1
        ? "Choisi dans la bibliothèque d'après tes réponses. Le plus adapté est en premier."
        : "Choisi dans la bibliothèque d'après tes réponses."}</p>
      <div class="stack" style="--gap:12px" role="radiogroup" aria-label="Programmes proposés">
        ${proposals.map((p, i) => html`<${ProposalCard} key=${p.template.id} p=${p} best=${i === 0 && proposals.length > 1}
          selected=${chosen ? chosen.template.id === p.template.id : false} onSelect=${() => { haptic("tick"); setPicked(p.template.id); }} />`)}
        ${!proposals.length && html`<${Empty} icon="clipboard-list" title="Aucun programme à proposer" text="Reviens en arrière et change une réponse." />`}
      </div>`;
    footer = html`<${Button} kind="primary" size="l" block disabled=${!chosen} onClick=${next}>Choisir ce programme<//>`;
  } else {
    const first = chosen ? chosen.template.sessions[0] : null;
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
        <div class="eyebrow">Aujourd'hui</div>
        <div class="h2 clamp1">${first ? first.name : "Ta première séance"}</div>
        <div class="sub small">${chosen ? `${chosen.template.name} · ${chosen.summary}` : ""}</div>
        <span class="sc-preview-btn"><${Icon} name="play" />Commencer</span>
      </div>`;
    footer = html`<${Button} kind="primary" size="l" block loading=${creating} iconRight="arrow-right" onClick=${create}>C'est parti<//>`;
  }

  return html`<${FlowFrame} label=${`Je m'entraîne seul : ${SOLO_STEPS[step]}`} step=${step} count=${SOLO_STEPS.length} dir=${dir}
    onBack=${step > 0 ? () => go(step - 1) : () => nav.go("/")} backLabel=${step > 0 ? "Retour" : "Retour à l'accueil"}
    footer=${footer}>${body}<//>`;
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
        <span class="sc-prop-t">${t.name}</span>
        <span class="sc-prop-s">${p.summary}${mins ? ` · ${mins}` : ""}</span>
      </span>
      <span class="sc-radio" aria-hidden="true"></span>
    </span>
    ${p.reasons.length > 0 && html`<span class="sc-prop-why">
      ${p.reasons.map(r => html`<span key=${r}><${Icon} name="check" />${r}</span>`)}
    </span>`}
    ${p.missing.length > 0 && html`<span class="sc-prop-miss"><${Icon} name="info" />${`${p.need} ${p.need > 1 ? "exercices" : "exercice"} sur ${p.total} ${p.need > 1 ? "demandent" : "demande"} aussi${NB}: ${p.missing.map(q => lowerFirst(equipLabel(q))).join(", ")}.`}</span>`}
    <span class="sc-prop-sessions">
      ${sessions.map(s => html`<span key=${s.id} class="sc-prop-chip clamp1">${s.name}</span>`)}
      ${t.sessions.length > sessions.length && html`<span class="sc-prop-chip">+${t.sessions.length - sessions.length}</span>`}
    </span>
  </button>`;
}
