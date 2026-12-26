// @ts-check
/* Aujourd'hui : les suivis des jours d'avant, posés une fois, à la première ouverture.
   - « Ton genou aujourd'hui ? Mieux · Pareil · Pire » après une douleur à 4/10 ou plus (EQ-08), une question par zone. La
     réponse passe par `reportPain`, le même chemin que « J'ai mal » : séance prudente au-dessus du seuil du coach
     (exercices de la zone remplacés), douleur forte à 8/10 ou plus (pas de séance, quoi faire, le coach prévenu).
   - Une douleur forte, ou un signe grave (malaise, poitrine, souffle) d'un jour d'avant, sans nouvelles (VE-01,
     `StrongAsk`) : la question passe avant « Commencer », ici et dans l'aperçu de la séance (session.js). Une réponse en un
     toucher suffit ; jusque-là, la zone reste ménagée d'office (moteur).
   - « Tu vas mieux ? » le lendemain d'un jour malade (EQ-31) : séance normale, version douce, ou encore repos.
   - « Content de te revoir » après deux jours ou plus sans rien (ED-18), si quelque chose s'est vraiment arrêté
     (`realReturn`) : pas de rattrapage, pas de reproche. */
import { html, useState } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { cap } from "../../lib/format.js";
import { DAY_START, addDays, dayName, diffDays, fmtDM, mondayOf, tsAt, weekday } from "../../lib/dates.js";
import * as E from "../../engine/index.js";
import { Card, Notice } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { NB } from "./settings-words.js";
import { noSessionYet } from "./session-plan.js";
import { ExamAsk, examAsked } from "./exam-ask.js";

/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../engine/session.js").TodayPlan} TodayPlan */

/* ================= Mots ================= */

/** « hier », « lundi » (moins d'une semaine), sinon « le 3 déc. » : le jour d'un suivi. @param {string} key @param {string} today */
export function dayRef(key, today) {
  const d = diffDays(key, today);
  return d === 1 ? "hier" : d > 1 && d < 7 ? dayName(weekday(key)) : `le ${fmtDM(key)}`;
}
/** « qu'hier », « que lundi ». @param {string} ref */
const que = ref => (ref === "hier" ? "qu'hier" : `que ${ref}`);

/** « Ton genou », « Ton épaule », « Ta cheville », « Tes abdos ». @param {string} zone */
export function yourZone(zone) {
  const le = E.zoneLe(zone);
  if (le.startsWith("les ")) return `Tes ${le.slice(4)}`;
  if (le.startsWith("la ")) return `Ta ${le.slice(3)}`;
  if (le.startsWith("le ")) return `Ton ${le.slice(3)}`;
  if (le.startsWith("l'")) return `Ton ${le.slice(2)}`;
  return cap(le);
}

/**
 * Intensités proposées après « Mieux » (de 0, aucune douleur, à la douleur d'avant moins un) ou « Pire » (de la douleur
 * d'avant plus un à 10).
 * @param {number} score douleur suivie (1 à 10) @param {'mieux'|'pire'} how @returns {number[]}
 */
export function followScores(score, how) {
  const s = Math.max(1, Math.min(10, Math.round(score)));
  const out = [];
  if (how === "mieux") for (let n = 0; n < s; n++) out.push(n);
  else for (let n = s + 1; n <= 10; n++) out.push(n);
  return out;
}

/**
 * Comment va la douleur suivie aujourd'hui, une fois la réponse donnée (par ce suivi ou par la forme du jour) :
 * null si aujourd'hui ne dit rien d'elle (pas de réponse, ou seulement une douleur ailleurs : `E.painSaid`).
 * @param {{zone: string, score: number}} follow @param {import("../../lib/types.js").Readiness|null|undefined} r
 * @returns {{trend: 'partie'|'mieux'|'pareil'|'pire', score: number}|null}
 */
export function followAnswer(follow, r) {
  const score = E.painSaid(r, follow.zone);
  if (score === null) return null;
  return { trend: score <= 0 ? "partie" : score < follow.score ? "mieux" : score > follow.score ? "pire" : "pareil", score };
}

/* ================= « Ton genou aujourd'hui ? » ================= */

/** @typedef {import("../../engine/readiness.js").FollowPain} FollowPain */

const TRENDS = [
  { id: "aucune", label: "Aucune douleur", icon: "circle-check" },
  { id: "mieux", label: "Mieux", icon: "smile" },
  { id: "pareil", label: "Pareil", icon: "meh" },
  { id: "pire", label: "Pire", icon: "frown" },
];

/**
 * Note la réponse à « Ton genou aujourd'hui ? » : une seule zone, les autres douleurs restent (VE-04). « Pareil » ou « Pire »
 * après une douleur forte décrite (« ça a gonflé ») : la même note, pour garder le même signal d'arrêt.
 * @param {{ me: Client, follow: FollowPain, score: number, trend: 'mieux'|'pareil'|'pire', toast: ReturnType<typeof useToast> }} p
 * @returns {boolean}
 */
function answerPain({ me, follow, score, trend, toast }) {
  const at = Date.now();
  const note = trend !== "mieux" && follow.severe && follow.note ? follow.note : undefined;
  const token = store.update(`Suivi de douleur : ${trend}`, x => E.reportPain(x, { clientId: me.id, zone: follow.zone, score, ...(note ? { note } : {}) }, at));
  if (!token) { toast("Réponse non enregistrée. Réessaie.", { tone: "danger" }); return false; }
  haptic(trend === "pire" ? "warn" : "ok");
  const after = E.todayFor(token, me.id, at);
  const stop = !!(after && after.agenda.today.painStop);
  const text = stop ? "Douleur forte : pas de séance aujourd'hui."
    : score === 0 ? "Tant mieux ! C'est noté."
    : trend === "mieux" ? `Tant mieux. Noté : ${score}/10.`
    : `Noté : ${score}/10.${after && after.kind === "seance" && after.mode === "prudente" ? " Séance prudente aujourd'hui." : ""}`;
  toast(text, { icon: stop ? "shield-alert" : "activity", undo: () => store.revert(token) });
  return true;
}

/**
 * La question d'une douleur d'un jour d'avant, et ses réponses en un toucher : « Pareil », « Aucune douleur » (après une
 * douleur forte) ; « Mieux » et « Pire » demandent à combien.
 * @param {{ follow: FollowPain, today: string, onAnswer: (score: number, trend: 'mieux'|'pareil'|'pire') => void, more?: any, id: string }} p
 *   more : un geste de plus sous les réponses
 */
function PainAsk({ follow, today, onAnswer, more, id }) {
  const [how, setHow] = useState(/** @type {'mieux'|'pire'|null} */ (null));
  const who = yourZone(follow.zone);
  const scores = how ? followScores(follow.score, how) : [];
  /** @param {string} t */
  const pick = t => {
    haptic("tick");
    if (t === "pareil") onAnswer(follow.score, "pareil");
    else if (t === "aucune") onAnswer(0, "mieux");
    else setHow(/** @type {'mieux'|'pire'} */ (t));
  };
  return html`<section class="sc-follow-q" aria-labelledby=${id}>
    <div class="hstack" style="--gap:12px">
      <span class=${`tile ${follow.severe ? "danger" : "warn"}`} aria-hidden="true"><${Icon} name="hand" /></span>
      <div class="grow stack" style="--gap:2px">
        <h2 class="strong sc-follow-t" id=${id}>${who} aujourd'hui ?</h2>
        <div class="small sub">${cap(dayRef(follow.date, today))}, ${follow.severe ? "douleur forte" : "tu avais mal"} : ${follow.score}/10.</div>
      </div>
    </div>
    ${!how && html`<div class=${`sc-follow-opts${follow.severe ? " four" : ""}`} role="group" aria-label=${`${who} aujourd'hui ?`}>
      ${TRENDS.filter(t => (t.id !== "pire" || follow.score < 10) && (t.id !== "aucune" || follow.severe)).map(t => html`<button type="button" key=${t.id} onClick=${() => pick(t.id)}>
        <${Icon} name=${t.icon} /><span>${t.label}</span></button>`)}
    </div>`}
    ${how && html`<div class="stack" style="--gap:8px">
      <div class="between"><span class="small strong">${how === "mieux" ? "Mieux : à combien aujourd'hui ?" : "Pire : à combien aujourd'hui ?"}</span>
        <button type="button" class="sa-link" onClick=${() => setHow(null)}>Retour</button></div>
      <div class="sa-scale sc-follow-scale" role="group" aria-label="Intensité aujourd'hui">
        ${scores.map(n => html`<button type="button" key=${n} class=${n >= 7 ? "hi" : n >= 4 ? "mid" : "lo"}
            aria-label=${n === 0 ? "Aucune douleur" : `${n} sur 10`} onClick=${() => onAnswer(n, how)}>${n === 0 ? "0" : n}</button>`)}
      </div>
      ${how === "mieux" && html`<div class="xs muted">0 : aucune douleur.</div>`}
      ${how === "pire" && html`<div class="xs muted">À 8 ou plus, pas de séance aujourd'hui : on te dit quoi faire.</div>`}
    </div>`}
    ${!how && more}
  </section>`;
}

/**
 * Suivi des douleurs des jours d'avant (EQ-08) : la question tant qu'aujourd'hui n'en dit rien ; ensuite, la réponse, ce qu'elle
 * change et, si elle augmente, le conseil de se faire examiner. Une seule question à la fois (RC1-31) : la zone suivante vient quand la
 * première a sa réponse ; d'ici là, des réponses données, seul le conseil d'une douleur qui augmente reste. Une douleur forte sans
 * nouvelles a sa question plus haut (`StrongAsk`), et `ask` est faux tant qu'une autre question attend.
 * @param {{ base: string, me: Client, w: World, plan: TodayPlan, ask?: boolean }} p
 */
export function PainFollow({ base, me, w, plan, ask = true }) {
  const days = E.daysOf(w, me.id) || {};
  const today = days[plan.date] && days[plan.date].readiness;
  const list = E.painsToFollow(days, plan.date, E.rulesOf(w, me.id)).filter(f => {
    if (followAnswer(f, today)) return true;
    // Pas de nouvelles : une douleur forte est demandée plus haut ; une autre, sauf si la forme du jour est déjà remplie
    // (elle a dit ce qui fait mal aujourd'hui).
    return !f.severe && !(today && today.sleep && E.painAnswered(today));
  });
  const all = list.slice(0, 4).map(f => ({ f, ans: followAnswer(f, today) })), next = all.find(x => !x.ans);
  const shown = next ? all.filter(x => (x === next ? ask : x.ans && x.ans.trend === "pire")) : all;
  return html`${shown.map(({ f, ans }) => html`<${PainFollowOne} key=${f.zone} base=${base} me=${me} plan=${plan} follow=${f} ans=${ans} />`)}`;
}

/** @param {{ base: string, me: Client, plan: TodayPlan, follow: FollowPain, ans: ReturnType<typeof followAnswer> }} p */
function PainFollowOne({ base, me, plan, follow, ans }) {
  const nav = useNav();
  const toast = useToast();
  const [again, setAgain] = useState(false);
  const zone = follow.zone;
  const ref = dayRef(follow.date, plan.date);
  const who = yourZone(zone);
  /** @param {number} score @param {'mieux'|'pareil'|'pire'} trend */
  const answer = (score, trend) => { if (answerPain({ me, follow, score, trend, toast })) setAgain(false); };

  // Réponse donnée : ce qu'elle change aujourd'hui.
  if (ans && !again) {
    // L'intensité reste collée au jour (« lundi (5/10) ») : jamais seule sur sa ligne.
    const head = ans.trend === "partie" ? `${who} : aucune douleur aujourd'hui`
      : `${who} : ${ans.trend === "mieux" ? "mieux" : ans.trend === "pire" ? "pire" : "pareil"} ${que(ref)}${NB}(${ans.score}/10)`;
    // Séance adaptée, ou jour de repos : le héros le dit déjà (RC1-31) ; « Pareil » et « Pire » ont leur conduite à tenir juste en dessous.
    const what = ans.trend === "partie" ? "Tant mieux ! Si elle revient, dis-le dans ta forme du jour."
      : plan.kind === "seance" ? (plan.mode === "normale" ? plan.modeWhy : "")
      : ans.trend === "mieux" ? "Tant mieux. Ménage encore la zone : on refait le point demain." : "";
    return html`<${Card} class="sc-follow">
      <div class="sc-follow-done">
        <span class=${`tile ${ans.trend === "pire" ? "warn" : ans.trend === "pareil" ? "neutral" : "ok"}`} aria-hidden="true"><${Icon} name=${ans.trend === "pire" ? "trending-up" : ans.trend === "pareil" ? "minus" : "trending-down"} /></span>
        <div class="grow stack" style="--gap:4px">
          <div class="strong sc-follow-t">${head}</div>
          ${what && html`<div class="small sub">${what}</div>`}
          ${ans.trend === "pire" && html`<${Notice} tone="warn" icon="triangle-alert">${E.PAIN_WORSE}<//>`}
          ${ans.trend === "pareil" && html`<div class="small sub">${E.painAdvice(zone).watch}</div>`}
          <button type="button" class="sa-link sc-follow-edit" onClick=${() => { haptic("tick"); setAgain(true); }}>Modifier ma réponse</button>
        </div>
      </div>
    <//>`;
  }
  const more = again ? html`<button type="button" class="sa-link" onClick=${() => setAgain(false)}>Garder ma réponse</button>`
    : html`<button type="button" class="sa-link sc-follow-more" onClick=${() => nav.go(`${base}/forme?douleur=1&zone=${zone}`)}>Ailleurs, ou plus de détails<${Icon} name="chevron-right" size=${16} /></button>`;
  return html`<${Card} class="sc-follow"><${PainAsk} follow=${follow} today=${plan.date} onAnswer=${answer} more=${more} id=${`sc-follow-${zone}`} /><//>`;
}

/* ================= Une douleur forte, un signe grave, sans nouvelles ================= */

/** Le signe grave d'un jour d'avant sans nouvelles, s'il y en a un. @param {World} w @param {Client} me @param {string} today */
export const alertAsked = (w, me, today) => E.alertToFollow(me, E.daysOf(w, me.id), today);

/**
 * Avant « Commencer » (VE-01) : la question qui attend, une à la fois. D'abord un signe grave (malaise, douleur à la
 * poitrine, souffle) : « Comment ça va depuis ? » ; puis chaque douleur forte, la plus forte d'abord ; enfin, la zone a eu des
 * nouvelles, « As-tu pu faire examiner ton genou ? » (exam-ask.js). null : rien n'attend.
 * Le feu vert d'un médecin reste demandé après un signe grave, quelle que soit la réponse.
 * @param {{ me: Client, w: World, plan: TodayPlan }} p
 */
export function StrongAsk({ me, w, plan }) {
  const toast = useToast();
  const alert = alertAsked(w, me, plan.date);
  if (alert) {
    const ref = dayRef(alert.date, plan.date);
    /** @param {'oui'|'non'} answer */
    const pick = answer => {
      const at = Date.now();
      haptic("tick");
      const token = store.update("Comment ça va depuis ?", x => E.answerAlert(x, { clientId: me.id, answer }, at));
      if (!token) { toast("Réponse non enregistrée. Réessaie.", { tone: "danger" }); return; }
      const after = E.todayFor(token, me.id, at);
      toast(answer === "non" ? "Repos aujourd'hui. Parles-en à un médecin."
        : after && after.clearance ? "Tant mieux. Tes séances restent douces jusqu'au feu vert d'un médecin." : "Tant mieux ! C'est noté.",
        { icon: answer === "non" ? "heart" : "smile", undo: () => store.revert(token) });
    };
    return html`<section class="sc-follow-q" aria-labelledby="sc-ask-alert">
      <div class="hstack" style="--gap:12px">
        <span class="tile danger" aria-hidden="true"><${Icon} name="shield-alert" /></span>
        <div class="grow stack" style="--gap:2px">
          <h2 class="strong sc-follow-t" id="sc-ask-alert">Comment ça va depuis ?</h2>
          <div class="small sub">${cap(ref)}, tu as signalé ${E.alertWhat(alert.kind)}.</div>
        </div>
      </div>
      <div class="sc-follow-list" role="group" aria-label="Comment ça va depuis ?">
        <button type="button" onClick=${() => pick("oui")}><${Icon} name="smile" /><span>Ça va</span></button>
        <button type="button" onClick=${() => pick("non")}><${Icon} name="frown" /><span>Pas encore bien</span></button>
      </div>
    </section>`;
  }
  const follow = plan.ask && plan.ask[0], exam = examAsked(plan);
  if (!follow) return exam ? html`<${ExamAsk} key=${`exam-${exam.zone}`} me=${me} exam=${exam} today=${plan.date} />` : null;
  return html`<${PainAsk} key=${follow.zone} follow=${follow} today=${plan.date} id="sc-ask-pain"
    onAnswer=${(/** @type {number} */ score, /** @type {'mieux'|'pareil'|'pire'} */ trend) => answerPain({ me, follow, score, trend, toast })} />`;
}

/** Une question attend-elle avant « Commencer » ? @param {World} w @param {Client} me @param {TodayPlan} plan */
export const askPending = (w, me, plan) => !!(plan.ask && plan.ask.length) || !!examAsked(plan) || !!alertAsked(w, me, plan.date);

/* ================= « Tu vas mieux ? » ================= */

/**
 * Le lendemain d'un jour malade (EQ-31) : trois réponses, une seule fois. La réponse se voit ensuite dans la carte du
 * jour (séance normale, séance légère, ou repos).
 * @param {{ me: Client, w: World, plan: TodayPlan }} p
 */
export function RecoveryFollow({ me, w, plan }) {
  const toast = useToast();
  const rec = E.recoveryToFollow(E.daysOf(w, me.id) || {}, plan.date);
  if (!rec) return null;
  const seance = plan.kind === "seance";
  // « Séance normale » seulement si elle le serait : une douleur, un feu vert attendu la gardent prudente ou légère.
  const opts = [
    { id: "oui", icon: "smile", label: seance && plan.mode === "normale" ? "Oui, séance normale" : "Oui, ça va" },
    { id: "unpeu", icon: "meh", label: seance ? "Un peu : version douce" : "Un peu" },
    { id: "non", icon: "bed", label: seance ? "Non, encore repos" : "Non, encore malade" },
  ];
  /** @param {string} answer */
  const pick = answer => {
    const at = Date.now();
    const token = store.update("Tu vas mieux ?", x => E.answerRecovery(x, { clientId: me.id, answer }, at));
    if (!token) { toast("Réponse non enregistrée. Réessaie.", { tone: "danger" }); return; }
    haptic("ok");
    const after = E.todayFor(token, me.id, at);
    const s = !!after && after.kind === "seance";
    const text = answer === "oui" ? (s && after.mode === "normale" ? "Content que ça aille mieux ! Séance normale aujourd'hui." : "Content que ça aille mieux !")
      : answer === "unpeu" ? (s ? "On reprend en douceur : séance légère aujourd'hui." : "On y va doucement. On refait le point demain.")
      : "Repos aujourd'hui. Prends soin de toi.";
    toast(text, { icon: answer === "non" ? "heart" : "smile", undo: () => store.revert(token) });
  };
  const ref = dayRef(rec.date, plan.date);
  return html`<${Card} class="sc-follow">
    <section class="sc-follow-q" aria-labelledby="sc-rec-h">
      <div class="hstack" style="--gap:12px">
        <span class="tile info" aria-hidden="true"><${Icon} name="heart" /></span>
        <div class="grow stack" style="--gap:2px">
          <h2 class="strong sc-follow-t" id="sc-rec-h">Tu vas mieux ?</h2>
          <div class="small sub">${cap(ref)}, ${rec.still ? "tu allais un peu mieux" : "tu étais malade"}.</div>
        </div>
      </div>
      <div class="sc-follow-list" role="group" aria-label="Tu vas mieux ?">
        ${opts.map(o => html`<button type="button" key=${o.id} onClick=${() => { haptic("tick"); pick(o.id); }}>
          <${Icon} name=${o.icon} /><span>${o.label}</span></button>`)}
      </div>
    </section>
  <//>`;
}

/* ================= « Content de te revoir » ================= */

/**
 * Jours entiers sans rien juste avant aujourd'hui (ED-18) : depuis la dernière activité de l'élève (saisie, message,
 * séance) ou son arrivée, si elle est plus récente. null si rien n'est connu.
 * @param {World} w @param {Client} me @param {string} today
 * @returns {number|null}
 */
export function awayDays(w, me, today) {
  const tz = E.tzOf(me), start = tsAt(today, DAY_START, 0, tz);
  const last = E.lastActivityAt(w, me, start - 1) || 0;
  const joined = me.invite && typeof me.invite.joinedAt === "number" ? me.invite.joinedAt : 0;
  // Un jour d'avant l'arrivée, noté après coup (ses dernières règles), n'est pas une absence : on compte au plus tôt de l'arrivée.
  const came = joined || (!me.invite && me.since ? tsAt(me.since, DAY_START, 0, tz) : 0);
  if (came >= start) return null;
  const ref = last || joined ? Math.max(last, came) : 0;
  if (!ref) return null;
  return Math.max(0, diffDays(E.todayOf(me, ref), today) - 1);
}

/**
 * Un vrai retour, après au moins deux jours sans rien ? « Content de te revoir » seulement si quelque chose s'est arrêté :
 * une séance prévue pas faite pendant ces jours-là, un jour malade ou en pause, ou rien de commencé encore. Le week-end
 * d'une élève qui fait toutes ses séances n'est pas une absence : elle le lisait presque chaque lundi. Rythme libre : rien
 * n'est prévu au jour le jour ; seule une semaine finie sans toutes ses séances, ou qui ne peut plus les tenir, compte.
 * Rendez-vous en présentiel pas noté : l'app ne sait pas si l'élève est venu, elle ne dit rien avant une semaine.
 * @param {World} w @param {Client} me @param {import("../../engine/agenda.js").Agenda} ag @param {string} today
 * @param {number|null} away jours entiers sans rien (`awayDays`)
 */
export function realReturn(w, me, ag, today, away) {
  if (away === null || away < 2) return false;
  const days = E.daysOf(w, me.id) || {}, from = addDays(today, -away);
  if (noSessionYet(days)) return true;
  if (ag.days.some(d => d.date >= from && d.date < today && (d.paused || d.sick || (d.status === "manquee" && (!d.absent || away >= 7))))) return true;
  if (ag.schedule.mode !== "souple") return false;
  const program = E.programFor(w, me.id), week = mondayOf(today);
  for (let m = mondayOf(from); m < week; m = addDays(m, 7)) {
    const end = addDays(m, 6);
    if (E.sessionsCounted(days, m, end, today) < E.plannedIn(me, program, days, m, end, today).planned) return true;
  }
  return from >= week && !(me.since > week) && (ag.schedule.perWeek || 3) - E.sessionsCounted(days, week, today, today) > diffDays(today, addDays(week, 6)) + 1;
}

/**
 * Les mots du retour : « on reprend » seulement après une première séance. Une élève qui n'a encore rien fait lit tout
 * au pied de la lettre : rien n'est à reprendre, et rien n'est en retard (EN-17). « En douceur » seulement si la séance du jour
 * l'est vraiment (version découverte, séance douce ou prudente, ELV-06). `next` : la séance pas faite passe à aujourd'hui ; « Pas de
 * rattrapage » juste au-dessus se contredirait (RC1-31), et ce mot-là suffit.
 * @param {string} first @param {boolean} started une séance a déjà été faite, même en partie @param {boolean} [soft] @param {string} [next]
 */
export function welcomeWords(first, started, soft = false, next = "") {
  return { head: `Bon retour, ${first}.`, body: started ? (next ? `On reprend avec ${E.laSeance(next)}.` : "Pas de rattrapage : on reprend simplement.")
    : `Rien n'est en retard : on commence ${soft ? "en douceur" : "simplement"}.` };
}

/** La séance du jour est celle d'un jour d'avant, pas faite (agenda : « … passe à aujourd'hui. »). @param {TodayPlan} plan */
export const carried = plan => plan.kind === "seance" && / passe à aujourd'hui\.$/.test(plan.why);

/** Retour après deux jours ou plus sans rien : un mot d'accueil, sans rattrapage. @param {{ me: Client, started: boolean, soft?: boolean, next?: string }} p */
export function WelcomeBack({ me, started, soft = false, next = "" }) {
  const t = welcomeWords(me.firstName, started, soft, next);
  return html`<div class="sc-welcome" role="note">
    <span class="sc-welcome-ico" aria-hidden="true"><${Icon} name="smile" /></span>
    <p class="sa-p"><b>${t.head}</b> ${t.body}</p>
  </div>`;
}
