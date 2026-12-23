// @ts-check
/* Aujourd'hui (`/eleve`, `/solo`) : une seule action dominante selon la journée (commencer, reprendre, repos,
   malade, séance faite), les suivis des jours d'avant (douleur, malade, retour ; une douleur forte sans nouvelles passe
   avant l'action du jour, VE-01), puis la forme du jour en trois questions (repliée les jours de repos), ce que le moteur a décidé (annulable), et le reste de la journée (pesée,
   repas, habitudes, cycle, mot du coach, bilan). Le jour bascule à 4 h (moteur). */
import { html, useMemo, useRef, useEffect, useState, Fragment } from "../../lib/html.js";
import { store, useWorld, useNow } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { plural, initials, cap } from "../../lib/format.js";
import { fmtLong, fmtDayRel, fmtAgo, fmtDuration, fmtTime, calendarKey, diffDays } from "../../lib/dates.js";
import * as E from "../../engine/index.js";
import { Button, Card, Empty, PageHead, ProgressBar, Notice } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast, useStopScreen } from "../../ui/screen.js";
import { ReadinessQuick, Receipts, WeighCard, MealsCard, HabitsCard, DICTATE, weighShown } from "./today-parts.js";
import { PainFollow, StrongAsk, askPending, RecoveryFollow, WelcomeBack, awayDays, realReturn } from "./today-follow.js";
import { useGuardTwice } from "./session-ui.js";
import { ExamNotice } from "./exam-ask.js";
import { modeBadge } from "./session.js";
import { countRecords, alertView, painWord, focusOf, sessionAbout, nameWithAbout, lowerFirst, progressWords, noSessionYet, sessionEyebrow, lightWords } from "./session-plan.js";
import { WithdrawAlert, SessionNotices, tellAlert } from "./session-end.js";
import { ClearanceNotice, TalkNotice } from "./clearance.js";
import { LossCard, SaidNotice } from "./weight-care.js";
import { talkOnToday } from "./talk-words.js";
import { mistakeAgain } from "./emergency-mistake.js";
import { SaidToday, sessionSaid } from "./health-said.js";
import { ListenCard, darkText } from "./listen.js";
import { mustCare, stopFor } from "../../ai/health-read.js";
import { WhichSign } from "./which-sign.js";
import { coachReceives, coachUnreached, awareLine, alertLine, painDayText } from "./coach-reach.js";
import { TellCoach } from "./reach-sheet.js";
import { painsToTell } from "./severe-steps.js";
import { NB } from "./settings-words.js";
import { pendingDictationText, dropDictation } from "./dictation-kept.js";
import { LiveFollow, usePresenting } from "../shared/live-controls.js";
import { MoveAsk, useMoveFlow } from "./move-entry.js";
import { ShortAsk } from "./short-ask.js";
import { usePastFlow } from "./past-day.js";
import { useShowPart } from "./show-part.js";
import { FIRST_OFFER_TITLE, firstOfferLine, midWeekLine, planCount, shortWords, clearanceLine, planOn } from "./first-offer.js";

/** @typedef {import("../../engine/session.js").TodayPlan} TodayPlan */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Coach} Coach */
/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Message} Message */

/** @param {{ base: string, mode: 'demo'|'solo' }} props */
export function TodayView({ base, mode }) {
  const w = useWorld();
  const nav = useNav();
  const now = useNow(30000);
  const presenting = usePresenting();
  const me = w.clients.find(c => c.id === w.me.clientId) || null;
  const plan = useMemo(() => (me ? E.todayFor(w, me.id, now) : null), [w, me, now]);
  // « Pas possible aujourd'hui ? » : les feuilles vivent ici (la carte du jour change après un déplacement).
  const flow = useMoveFlow({ w, me, now, base, mode });
  const past = usePastFlow({ w, me, now, base, mode }); // noter ou corriger un jour passé (VE-12)
  const page = useShowPart(nav.params.voir); // l'assistant mène à la pesée ou aux repas
  // Journée « calme » : ni séance en cours, ni pause, ni alerte, ni douleur forte, ni malade (le héros parle seul).
  const calm = !!plan && !plan.sick && !(plan.inProgress && plan.log) && !plan.agenda.today.paused && !plan.agenda.today.alert && !plan.agenda.today.painStop;
  // Une douleur forte ou un signe grave d'un jour d'avant, sans nouvelles : sa question passe avant tout le reste (VE-01).
  const asking = calm && !!me && !!plan && askPending(w, me, plan);
  useGuardTwice(asking);
  if (!me || !plan) {
    return html`<div class="scroll"><div class="page">
      <${PageHead} title="Aujourd'hui" />
      <${Empty} icon="user" title="Aucun profil élève" text="Choisis un élève dans le menu de la démo." />
    </div></div>`;
  }
  const coach = mode === "demo" ? w.coach : null;
  const level = me.level || "essentiel";
  const today = plan.date;
  const days = E.daysOf(w, me.id) || {};
  const inProgress = !!(plan.inProgress && plan.log);
  const dark = darkText(pendingDictationText(me.id)); // écrit dans la dictée, jamais envoyé
  const formDone = E.formDone(plan.readiness);
  const program = E.programFor(w, me.id);
  const hasProgram = !!(program && program.sessions && program.sessions.length);
  // Suivis des jours d'avant (douleur, « Tu vas mieux ? ») : avant la séance du jour, ou un jour de repos (EQ-08, EQ-31).
  const followOk = calm && hasProgram && (plan.kind === "seance" || plan.kind === "repos");
  // Forme du jour : jours de séance, et repliée les jours de repos (EQ-08).
  const formOk = calm && (plan.kind === "seance" || (plan.kind === "repos" && hasProgram) || (plan.kind === "faite" && !formDone));
  // Pesée : jamais sans l'accord de l'élève (partage du poids), sauf s'il se pèse déjà de lui-même (ED-04).
  const showWeigh = weighShown(me, days, today, !coach);
  // Repas : selon le mode choisi par le coach (K6) ; `plan.nutrition` est absent en mode « aucune ».
  const showMeals = !!plan.nutrition;
  // Pastille du cycle : seulement si l'élève l'a demandée (K13), jamais sur l'écran projeté du mode présentation.
  const cyc = cycleChipOn(me, presenting) ? E.cycleInfo(me, days, today) : null;
  const coachMsgs = coach ? w.messages.filter(m => m.clientId === me.id && m.from === "coach" && m.kind !== "reaction" && m.at <= now && !m.hiddenAt) : [];
  const lastMsg = coachMsgs.length ? coachMsgs.reduce((a, b) => (b.at >= a.at ? b : a)) : null;
  const unread = coachMsgs.filter(m => !m.seenAt).length;
  const bilan = bilanDue(w, me, today);
  // Retour après deux jours ou plus sans rien : un mot d'accueil, pas de rattrapage (ED-18). Pas après un simple week-end.
  const welcome = calm && plan.kind !== "faite" && realReturn(w, me, plan.agenda, today, awayDays(w, me, today));

  return html`<${Fragment}><div class="scroll" ref=${page}>
    <div class="page wide sa-today">
      ${mode === "demo" && html`<${LiveFollow} base=${base} />`}
      <${PageHead} eyebrow=${cap(fmtLong(today))} title=${`${E.greeting(now, E.tzOf(me))} ${me.firstName}`} />
      ${(coach || (cyc && cyc.day)) && html`<div class="sa-chiprow">
        ${coach && html`<button type="button" class="sa-coachchip" onClick=${() => nav.go(`${base}/fil`)}
            aria-label=${`Avec ${coach.firstName}${unread ? `, ${plural(unread, "message non lu", "messages non lus")}` : ""}`}>
          <span class="sa-coachchip-av" style=${`background:${safeColor(coach)}`} aria-hidden="true">${initials(coach.firstName, coach.lastName)}</span>
          <span class="clamp1">Avec ${coach.firstName}</span>
          ${unread > 0 && html`<span class="sa-dot" aria-hidden="true"></span>`}
        </button>`}
        ${cyc && cyc.day && html`<button type="button" class="sa-cyclechip" onClick=${() => nav.go(`${base}/cycle`)}
            aria-label=${`Cycle : jour ${cyc.day}`}>
          <${Icon} name="circle-dot" size=${16} /><span>Cycle · J${cyc.day}</span>
        </button>`}
      </div>`}
      <div class="sa-today-grid">
        <div class="sa-today-main stack" style="--gap:16px">
          ${welcome && html`<${WelcomeBack} me=${me} started=${!noSessionYet(days)} soft=${plan.kind === "seance" && (!!plan.express || plan.mode !== "normale")} />`}
          ${asking && html`<${Card} class="sc-follow sc-ask"><${StrongAsk} key=${`${me.id}:${today}`} me=${me} w=${w} plan=${plan} /><//>`}
          <${ListenCard} me=${me} w=${w} now=${now} dark=${dark} />
          <${SaidToday} base=${base} me=${me} w=${w} date=${today} />
          <${Hero} base=${base} mode=${mode} me=${me} w=${w} plan=${plan} now=${now} hasCoach=${flow.hasCoach} onMove=${flow.open} />
          <${SessionNotices} me=${me} w=${w} plan=${plan} now=${now} />
          ${plan.clearance && !plan.agenda.today.alert && html`<${ClearanceNotice} me=${me} coach=${coach ? coach.firstName : null} />`}
          <${ExamNotice} me=${me} plan=${plan} />
          ${plan.talk && talkOnToday(me) && html`<${TalkNotice} me=${me} coach=${coach ? coach.firstName : null} />`}
          <${SaidNotice} me=${me} base=${base} coach=${coach ? coach.firstName : null} />
          <${LossCard} me=${me} w=${w} today=${today} />
          ${followOk && html`<${RecoveryFollow} key=${`rec:${me.id}:${today}`} me=${me} w=${w} plan=${plan} />`}
          ${followOk && html`<${PainFollow} key=${`pain:${me.id}:${today}`} base=${base} me=${me} w=${w} plan=${plan} />`}
          ${formOk && html`<${ReadinessQuick} key=${`${me.id}:${today}`} base=${base} me=${me} plan=${plan} compact=${plan.kind === "repos"} />`}
          ${plan.consult && html`<${Notice} tone="warn" icon="info">${plan.consult}<//>`}
          <${Receipts} me=${me} w=${w} now=${now} agenda=${plan.agenda} onLate=${past.openLate} />
          ${bilan && html`<${Card} onClick=${() => nav.go(`${base}/bilan`)} label="Ton bilan de la semaine, 2 minutes">
            <div class="sa-linkcard">
              <span class="tile info" aria-hidden="true"><${Icon} name="clipboard-list" /></span>
              <span class="grow stack" style="--gap:2px">
                <span class="strong">Ton bilan de la semaine</span>
                <span class="small sub">2 min · ${coach && coachReceives(w) ? `${coach.firstName} s'en sert pour ajuster ta semaine` : "pour ajuster ta semaine"}</span>
              </span>
              <${Icon} name="chevron-right" class="muted" />
            </div>
          <//>`}
          ${coach && lastMsg && html`<${CoachWord} base=${base} coach=${coach} msg=${lastMsg} unread=${unread} now=${now} clientId=${me.id} quiet=${E.quietWord(w, lastMsg)} />`}
          <${DictateEntry} base=${base} me=${me} meals=${showMeals} />
          ${past.days.length > 0 && html`<div class="sh-entry center"><button type="button" class="sa-link sh-quiet" onClick=${() => past.openDay(past.days[0])}><${Icon} name="pencil" size=${16} />Noter ou corriger hier</button></div>`}
        </div>
        <div class="sa-today-side stack" style="--gap:16px">
          ${showWeigh && html`<div data-part="pesee"><${WeighCard} key=${`${me.id}:${today}`} me=${me} w=${w} today=${today} coach=${coach ? coach.firstName : null} back=${past.days} onDay=${past.openDay} /></div>`}
          ${showMeals && html`<div data-part="repas"><${MealsCard} key=${me.id} me=${me} w=${w} plan=${plan} coach=${coach ? coach.firstName : null} onPast=${past.days.length ? () => past.openDay(past.days[0], "repas") : null} /></div>`}
          <${HabitsCard} key=${me.id} me=${me} w=${w} today=${today} />
        </div>
      </div>
    </div>
  </div>${flow.sheets}${past.sheets}<//>`;
}

/* `focusOf` (ce qu'on travaille dans la séance) vit dans session-plan.js, avec `sessionAbout` : réexporté ici. */
export { focusOf };

/** Au-delà de 3 h, « En cours · depuis 4 h 50 » ne veut plus rien dire : la séance est restée ouverte (EQ-17). */
export const LONG_OPEN_MS = 3 * 3600000;

/**
 * Depuis quand la séance en cours est ouverte : « En cours · depuis 25 min » ; au-delà de 3 h, l'heure où elle a
 * commencé (« Commencée à 8 h 05 », « Commencée hier à 22 h 10 »), jamais une durée qui ne veut rien dire.
 * @param {number} startedAt @param {number} now @param {string} tz
 * @returns {{ long: boolean, text: string }}
 */
export function openSince(startedAt, now, tz) {
  const ms = Math.max(0, now - startedAt);
  if (ms <= LONG_OPEN_MS) return { long: false, text: `En cours · depuis ${fmtDuration(Math.max(1, Math.round(ms / 60000)))}` };
  const day = fmtDayRel(calendarKey(startedAt, tz), calendarKey(now, tz));
  return { long: true, text: `Commencée ${day === "aujourd'hui" ? "" : `${day} `}à ${fmtTime(startedAt, tz)}` };
}

/**
 * Récapitulatif de la carte « Séance faite / arrêtée » : la durée, les séries et les records, seulement ceux qui ne
 * sont pas vides (jamais « 0 série » ni « 0 record », EQ-13, EQ-20).
 * @param {number|null} mins @param {number} sets @param {number} prs @returns {{ v: string, k: string }[]}
 */
export function recapOf(mins, sets, prs) {
  /** @type {{ v: string, k: string }[]} */
  const out = [];
  if (mins && mins > 0) out.push({ v: fmtDuration(mins), k: "durée" });
  if (sets > 0) out.push({ v: String(sets), k: sets > 1 ? "séries" : "série" });
  if (prs > 0) out.push({ v: String(prs), k: prs > 1 ? "records" : "record" });
  return out;
}

/**
 * La pastille du cycle s'affiche-t-elle sur l'accueil ? Seulement si le suivi est actif et que l'élève a choisi
 * « Afficher sur l'accueil » (K13), et jamais dans le téléphone du mode présentation.
 * @param {Client} me @param {boolean} presenting
 */
export function cycleChipOn(me, presenting) {
  return !presenting && !!(me.cycle && me.cycle.enabled && me.cycle.showOnHome === true);
}

/** Couleur de marque du coach (contrôlée : jamais une chaîne arbitraire dans un style). @param {Coach} coach */
function safeColor(coach) {
  const c = coach.brand && coach.brand.color;
  return typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c) ? c : "var(--accent)";
}

/**
 * Le bilan de la semaine est-il à faire ? Échéance passée depuis 2 jours au plus, pas encore envoyé, programme actif,
 * et un bilan existe pour cette semaine (même règle que le moteur et l'écran du bilan : `E.checkinOpen`).
 * @param {World} w @param {Client} me @param {string} today
 */
function bilanDue(w, me, today) {
  if (me.status && me.status !== "actif") return false;
  if (!E.programFor(w, me.id)) return false;
  const cur = E.currentCheckin(me, today);
  if (!E.checkinOpen(me, cur.week)) return false;
  const chk = (w.checkins || []).find(x => x && x.id === E.checkinId(me.id, cur.week));
  if (chk && (chk.answers || chk.status !== "a_valider")) return false; // envoyé, validé, ou rangé par le coach
  const late = diffDays(cur.due, today);
  return late >= 0 && late <= 2;
}

/**
 * Après une alerte de sécurité du jour : séance arrêtée, alerte au coach (envoyée, ou à transmettre soi-même depuis le
 * téléphone d'un élève invité : EQ-15), écran d'arrêt à rouvrir ; après le bouton rouge, lequel des trois signes (ELV-10).
 * @param {{ me: Client, w: World, plan: TodayPlan, coach: string|null }} p
 */
function AlertHero({ me, w, plan, coach }) {
  const stop = useStopScreen();
  const toast = useToast();
  const day = E.daysOf(w, me.id)[plan.date];
  const alert = E.activeAlertsOf(day).slice(-1)[0];
  const stopped = !!(day && Array.isArray(day.sessions) && day.sessions.some(l => l && /** @type {any} */ (l).stopReason));
  const v = alertView({ kind: alert ? alert.kind : "autre", stopped, why: plan.agenda.today.why, mother: !!alert && stopFor(alert.kind, alert.note, E.isMother(me)) === "maternite" });
  const sent = coach ? alertLine(w, coach) : "";
  return html`<${Card} pad="l" class="sa-hero-soft">
    <div class="stack" style="--gap:10px">
      <span class="sa-hero-ico danger" aria-hidden="true"><${Icon} name="shield-alert" /></span>
      <h2 class="sa-hero-title">${v.title}</h2>
      ${sent && html`<p class="strong sa-p">${sent}</p>`}
      ${v.text && html`<p class="sub sa-p">${v.text}</p>`}
      <${Button} kind="danger-soft" block icon="phone"
        onClick=${() => stop(stopFor(v.screen, alert && alert.note, E.isMother(me)), "repos", mistakeAgain({ me, alert, coach, reach: !!coach && coachReceives(store.get()), toast }))}>${v.again}<//>
      <${TellCoach} coach=${coach} ...${tellAlert(alert, coach || "", me.firstName)} />
      <${WhichSign} key=${alert ? alert.id : ""} me=${me} alert=${alert} coach=${coach} />
      <${WithdrawAlert} me=${me} alert=${alert || null} coach=${coach} />
    </div>
  <//>`;
}

/**
 * Douleur forte aujourd'hui (8/10 ou plus, ou signe de blessure) : pas de séance, ou séance arrêtée, sans exercice de
 * remplacement. La conduite à tenir en une phrase ; le détail (gestes, le 15, corriger la douleur) est dans « Séance ».
 * @param {{ base: string, me: Client, w: World, plan: TodayPlan, coach: string|null }} p
 */
function PainStopHero({ base, me, w, plan, coach }) {
  const nav = useNav();
  const day = E.daysOf(w, me.id)[plan.date];
  // Toutes les douleurs fortes du jour (VE-04) ; la conduite est celle de la plus forte.
  const strong = E.painListOf(day && day.readiness).filter(p => E.isSeverePain(p.score, p.note));
  const stopped = !!(day && Array.isArray(day.sessions) && day.sessions.some(l => l && /** @type {any} */ (l).stopReason === "douleur"));
  // « {coach} est au courant » seulement s'il reçoit vraiment ce qui est noté ici (EQ-15) ; sinon, le dire.
  const aware = coach ? awareLine(w, coach) : "";
  return html`<${Card} pad="l" class="sa-hero-soft">
    <div class="stack" style="--gap:10px">
      <span class="sa-hero-ico danger" aria-hidden="true"><${Icon} name="shield-alert" /></span>
      <h2 class="sa-hero-title">${stopped ? "Séance arrêtée : douleur forte" : "Douleur forte : pas de séance aujourd'hui"}</h2>
      ${strong.map(p => html`<p class="strong sa-p" key=${p.zone}>${painWord(p.score)} ${E.zoneAu(p.zone)} · ${p.score}/10</p>`)}
      <p class="sub sa-p">${E.painAdvice(strong[0] && strong[0].zone).do}</p>
      ${aware && html`<p class="small sub sa-p">${aware}</p>`}
      <${Button} kind="secondary" block icon="clipboard-list" onClick=${() => nav.go(`${base}/seance/aujourdhui`)}>Que faire maintenant<//>
      <${TellCoach} coach=${coach} text=${coach ? painDayText(coach, me.firstName, { pains: painsToTell(strong), end: stopped ? "J'ai arrêté ma séance." : "" }) : ""} />
    </div>
  <//>`;
}

/** « Pas encore bien » depuis un malaise ou un autre signe grave (VE-01) : le conseil fixe, à côté du repos. */
const NOT_WELL = "Parles-en à un médecin. Si ça empire (douleur dans la poitrine, malaise, du mal à respirer) : appelle le 15.";

/** Mot du coach déjà montré sur cet appareil : « Nouveau » ne s'affiche qu'à la première fois (EQ-20, ED-18). */
const SHOWN_KEY = "elan1.mot-vu";
/** @param {string} clientId @param {string} key */
function shownBefore(clientId, key) {
  try { const v = JSON.parse(localStorage.getItem(SHOWN_KEY) || "{}"); return !!v && v[clientId] === key; } catch { return false; }
}
/** @param {string} clientId @param {string} key */
function markShown(clientId, key) {
  try {
    const v = JSON.parse(localStorage.getItem(SHOWN_KEY) || "{}");
    localStorage.setItem(SHOWN_KEY, JSON.stringify({ ...(v && typeof v === "object" ? v : {}), [clientId]: key }));
  } catch { /* stockage refusé : « Nouveau » reviendra à la prochaine ouverture */ }
}

/** Dernier message du coach. `quiet` : il répond à des mots qu'un autre ne doit pas lire ici. @param {{ base: string, coach: Coach, msg: Message, unread: number, now: number, clientId: string, quiet?: boolean }} p */
function CoachWord({ base, coach, msg, unread, now, clientId, quiet = false }) {
  const nav = useNav();
  // « Nouveau » tant que ce mot s'affiche pour la première fois ici ; le fil garde son « non lu » jusqu'à la lecture.
  const key = `${msg.id}@${msg.at}`;
  const first = useRef(/** @type {Record<string, boolean>} */ ({}));
  if (!(key in first.current)) first.current[key] = !shownBefore(clientId, key);
  useEffect(() => { if (unread > 0) markShown(clientId, key); }, [clientId, key, unread > 0]);
  const fresh = unread > 0 && first.current[key];
  const text = quiet ? "Ouvre votre fil pour le lire." : msg.kind === "vocal" ? `Note vocale${msg.sec ? ` · ${msg.sec} s` : ""}` : msg.kind === "photo" ? "Photo" : msg.text || "Message";
  // Réponse à un bilan : lequel (« Bilan du 14 déc. »), souvent lu la semaine d'après (V5C-08).
  const about = msg.ref && msg.ref.type === "bilan" && msg.ref.label && msg.ref.label !== "Bilan" ? msg.ref.label : "";
  return html`<${Card} onClick=${() => nav.go(`${base}/fil`)} label=${`Le mot ${E.deNom(coach.firstName)}${fresh ? ", nouveau" : ""}${about ? `, ${about}` : ""} : ${text}`}>
    <div class="sa-linkcard top">
      <span class="tile" aria-hidden="true"><${Icon} name=${msg.kind === "vocal" ? "mic" : "message-circle"} /></span>
      <span class="grow stack" style="--gap:3px">
        <span class="between sa-word-head"><span class="strong">Le mot ${E.deNom(coach.firstName)}</span>
          ${fresh && html`<span class="badge accent none"><span>${unread > 1 ? `${unread} nouveaux` : "Nouveau"}</span></span>`}</span>
        <span class="small clamp2 wrap-any">${text}</span>
        <span class="xs muted">${[about, fmtAgo(msg.at, now)].filter(Boolean).join(" · ")}</span>
      </span>
    </div>
  <//>`;
}

/**
 * « Dis-moi ce que tu as fait », et au-dessus la dictée qui attend (EQ-10) : un texte dicté pas encore noté (sans
 * « Tout noter ») reste sur le téléphone ; Aujourd'hui le rappelle, avec « Reprendre » (la dictée rouvre sur ce texte,
 * ou sur son aperçu) et « Écarter » (annulable). Le sous-titre ne promet rien avant « Tout noter » (P2-12) et ne parle
 * de repas que si l'élève suit ses repas (`meals` : pas en mode « aucun », ni en Essentiel sans repas).
 * @param {{ base: string, me: Client, meals: boolean }} p
 */
function DictateEntry({ base, me, meals }) {
  const nav = useNav();
  const toast = useToast();
  const [, redraw] = useState(0);
  const said = pendingDictationText(me.id).trim().replace(/\s+/g, " ");
  const draft = useMemo(() => (darkText(said) ? "" : said), [said]); // ces mots-là ne se relisent pas sur l'accueil (E5-07) : ils restent dans la dictée
  const drop = () => {
    const undo = dropDictation(me.id);
    haptic("tick");
    redraw(n => n + 1);
    toast("Dictée écartée : rien n'a été noté.", { icon: "x", undo: () => { undo(); redraw(n => n + 1); } });
  };
  return html`${draft && html`<section class="sa-dictwait" aria-labelledby="sa-dictwait-t">
      <div class="hstack" style="--gap:12px">
        <span class="tile" aria-hidden="true"><${Icon} name="file-text" /></span>
        <span class="grow stack" style="--gap:2px"><span class="strong" id="sa-dictwait-t">Ta dictée n'est pas encore notée</span>
          <span class="small sub clamp2 wrap-any">« ${draft.length > 140 ? `${draft.slice(0, 139).trimEnd()}…` : draft} »</span></span>
      </div>
      <div class="sa-dictwait-act">
        <${Button} kind="secondary" size="s" icon="mic" onClick=${() => nav.go(`${base}/dicter`)}>Reprendre<//>
        <${Button} kind="ghost" size="s" icon="x" onClick=${drop}>Écarter<//>
      </div>
    </section>`}
    <button type="button" class="sa-dictate" onClick=${() => nav.go(`${base}/dicter`)}>
      <span class="sa-dictate-ico" aria-hidden="true"><${Icon} name="mic" /></span>
      <span class="grow stack" style="--gap:2px"><span class="strong">${DICTATE}</span>
        <span class="small sub">${dictateSub(meals)}</span></span>
      <${Icon} name="chevron-right" class="muted" />
    </button>`;
}

/**
 * Sous-titre de « Dis-moi ce que tu as fait » (P2-12) : ce qu'on peut dire, et les trois gestes (dire, relire, noter),
 * sans « c'est noté » avant que l'élève ait relu et touché « Tout noter ». Les repas seulement s'ils sont suivis.
 * @param {boolean} meals
 */
export function dictateSub(meals) {
  return `${meals ? "Séance, repas, sommeil" : "Séance, sommeil, douleur"}${NB}: dis-le, relis, puis note-le.`;
}

/**
 * L'action dominante du jour. `onMove` : « Pas possible {jour} ? » (voir move-entry.js).
 * @param {{ base: string, mode: 'demo'|'solo', me: Client, w: World, plan: TodayPlan, now: number, hasCoach: boolean, onMove: (date: string) => void }} p
 */
function Hero({ base, mode, me, w, plan, now, hasCoach, onMove }) {
  const nav = useNav();
  const toast = useToast();
  const program = E.programFor(w, me.id);
  const go = () => { haptic("tap"); nav.go(`${base}/seance/aujourdhui`); };
  const coachName = w.coach ? w.coach.firstName : "";
  // Aucune séance encore notée : la première se fait quand l'élève veut, même un jour sans séance prévue.
  // Rien encore fait (une séance annulée sans rien noter ne compte pas) : le même test que l'aperçu (P2-3).
  const firstEver = noSessionYet(E.daysOf(w, me.id)), midWeek = firstEver ? midWeekLine(w, me, plan) : "";
  // Essentiel : « Séance B » seule ne dit rien ; on ajoute ce qu'elle travaille et sa durée (ED-26). Les noms restent
  // ceux du coach.
  const essentiel = (me.level || "essentiel") === "essentiel";
  const sessionOf = (/** @type {string} */ id) => (program && Array.isArray(program.sessions) ? program.sessions.find(x => x && x.id === id) : undefined);
  /**
   * Version prévue ce jour-là quand ce n'est pas la séance entière (découverte, express, séance douce) : les chiffres du
   * moteur pour ce jour-là (« version découverte, 20 min »), jamais la durée du programme (EN-07).
   * @param {{ sessionId: string, date: string }} n
   */
  const planOf = n => {
    const d = plan.agenda.days.find(x => x.date === n.date);
    return planOn(w, me, { date: n.date, sessionId: n.sessionId, express: !!(d && d.express) }, now);
  };
  const shortOf = (/** @type {{ sessionId: string, date: string }} */ n) => shortWords(planOf(n));
  /** Sa durée, telle qu'elle se fera (ELV-01). @param {{ sessionId: string, date: string }} n */
  const minsOf = n => { const p = planOf(n); return (p && p.minutes) || E.usualMinutes(w, me.id, n.sessionId, now); };
  /** @param {{ name: string, sessionId: string, date: string }} n */
  const nextName = n => {
    const short = shortOf(n);
    return short ? `${n.name} (${short})` : essentiel ? nameWithAbout(n.name, sessionOf(n.sessionId), minsOf(n)) : n.name;
  };

  // Séance en cours : reprendre. Restée ouverte des heures (oubliée, quittée la veille au soir) : l'heure où elle a
  // commencé, pas une durée absurde, et la terminer en un geste (le même que « Terminer (j'ai fini) » dans la séance).
  if (plan.inProgress && plan.log) {
    const done = (plan.log.sets || []).length;
    // Essentiel : l'avancement en exercices (« exercice 2 sur 8 »), pas en séries (« série 1 sur 18 », ED-26).
    const pw = progressWords(plan, plan.setsDone, essentiel, { part: E.timePart(plan, now) }); // séries de travail, sans l'échauffement (NE-06)
    const since = openSince(plan.log.startedAt, now, E.tzOf(me));
    return html`<${Card} hero pad="l" class="sa-hero">
      <div class="stack" style="--gap:10px">
        <div class="eyebrow">${since.text}</div>
        <h2 class="sa-hero-title clamp2 wrap-any">${since.long ? "Ta séance n'est pas terminée" : "Reprendre ta séance"}</h2>
        <div class="sa-hero-meta tnum wrap-any">${plan.log.name} · ${pw.text}</div>
        <${ProgressBar} value=${pw.value} label=${pw.label} />
        <${Button} kind="inverse" size="l" block icon="play" onClick=${go}>Reprendre<//>
        ${since.long && done > 0 && html`<${Button} kind="secondary" block icon="flag"
          onClick=${() => { haptic("tap"); nav.go(`${base}/seance/aujourdhui?geste=terminer`); }}>Terminer (j'ai fini)<//>`}
      </div>
    <//>`;
  }

  // Suivi en pause.
  if (plan.agenda.today.paused) {
    return html`<${Card} pad="l" class="sa-hero-soft">
      <div class="stack" style="--gap:10px">
        <span class="sa-hero-ico" aria-hidden="true"><${Icon} name="circle-pause" /></span>
        <h2 class="sa-hero-title">Suivi en pause</h2>
        <p class="sub sa-p">${plan.why}</p>
      </div>
    <//>`;
  }

  // Alerte de sécurité aujourd'hui (K1) : pas de séance, le coach est prévenu, les numéros restent à un geste.
  if (plan.agenda.today.alert) return html`<${AlertHero} me=${me} w=${w} plan=${plan} coach=${mode === "demo" && w.coach ? w.coach.firstName : null} />`;
  // Douleur forte aujourd'hui : pas de séance, et quoi faire.
  if (plan.agenda.today.painStop) return html`<${PainStopHero} base=${base} me=${me} w=${w} plan=${plan} coach=${mode === "demo" && w.coach ? w.coach.firstName : null} />`;

  // Malade : repos, et « Je vais mieux ».
  if (plan.sick) {
    const better = () => {
      const at = Date.now();
      // « Oui » à « Tu vas mieux ? » : la journée n'est plus « malade », et la question ne revient pas aujourd'hui.
      const token = store.update("Je vais mieux", x => E.answerRecovery(x, { clientId: me.id, answer: "oui" }, at));
      if (!token) return;
      haptic("ok");
      const after = E.todayFor(token, me.id, at);
      toast(after && after.kind === "seance" ? "Content que ça aille mieux. Ta séance est de retour." : "Content que ça aille mieux.",
        { icon: "heart", undo: () => store.revert(token) });
    };
    return html`<${Card} pad="l" class="sa-hero-soft">
      <div class="stack" style="--gap:10px">
        <span class="sa-hero-ico" aria-hidden="true"><${Icon} name="heart" /></span>
        <h2 class="sa-hero-title">Repos : prends soin de toi</h2>
        <p class="sub sa-p">${plan.why}</p>
        ${plan.readiness && plan.readiness.afterAlert === "non" && html`<p class="small sa-p">${NOT_WELL}</p>`}
        <${Button} kind="secondary" size="l" block icon="smile" onClick=${better}>Je vais mieux<//>
      </div>
    <//>`;
  }

  // Séance faite (ou arrêtée en route).
  if (plan.log && plan.log.status !== "en_cours") {
    const log = plan.log;
    const sets = log.sets || [];
    const prs = countRecords(sets);
    // Temps actif (EQ-17) : une séance laissée ouverte la nuit ne dure pas « 4 h 50 ».
    const mins = E.activeMinutes(log);
    const next = plan.agenda.next;
    const ok = log.status === "faite";
    // Un mot de fin qui parle d'un signe (sa carte est au-dessus) : ni « Bien joué », ni record (ELV-03).
    const said = sessionSaid(w, me.id, log), care = !!said && mustCare(said.read);
    // Première séance faite : la base est posée (jamais « 0 record », EQ-20).
    const firstDone = ok && !care && Object.values(E.daysOf(w, me.id) || {}).reduce((n, d) => n + (d && Array.isArray(d.sessions) ? d.sessions.filter(l => l && E.countsForAgenda(l)).length : 0), 0) === 1;
    const after = ok ? (next ? `Prochaine séance ${fmtDayRel(next.date, plan.date)} : ${nextName(next)}.` : care ? "Repose-toi aujourd'hui." : "Bien joué. Récupère bien.") : plan.why;
    // Jamais de chiffre vide sur la carte du jour (EQ-13, EQ-20) : ni « 0 série », ni « 0 record ».
    const recap = recapOf(mins, plan.setsDone, care ? 0 : prs); // séries de travail, sans l'échauffement (NE-06)
    return html`<${Card} pad="l" class="sa-hero-soft">
      <div class="stack" style="--gap:12px">
        <div class="hstack" style="--gap:12px">
          <span class=${`sa-hero-ico ${ok ? "ok" : ""}`} aria-hidden="true"><${Icon} name=${ok ? "badge-check" : "circle-pause"} /></span>
          <div class="grow stack" style="--gap:2px">
            <h2 class="sa-hero-title">${ok ? "Séance faite" : "Séance arrêtée en route"}</h2>
            <div class="small sub wrap-any">${[log.name, E.notedBy(w, log)].filter(Boolean).join(" · ")}</div>
          </div>
        </div>
        ${recap.length > 0 && html`<div class="sa-recap tnum" role="list">
          ${recap.map(x => html`<span role="listitem" key=${x.k}><b>${x.v}</b><small>${x.k}</small></span>`)}
        </div>`}
        <p class="small sub sa-p">${firstDone ? `Ta base est posée : la prochaine fois, tu pourras comparer. ${after}` : after}</p>
        <${Button} kind="secondary" block icon="list" onClick=${() => nav.go(`${base}/seances`)}>Voir mes séances<//>
      </div>
    <//>`;
  }

  // Pas de programme.
  if (!program || !program.sessions || !program.sessions.length) {
    return html`<${Card} pad="l">
      <${Empty} icon="clipboard-list" title=${mode === "solo" ? "Choisis un programme" : "Ton programme arrive"}
        text=${mode === "solo" ? "Quelques questions, et ton assistant te propose un programme adapté."
          // Téléphone d'un élève invité (EQ-15) : rien n'arrive ici tout seul ; un nouveau lien apporte le programme.
          : coachUnreached(w) ? `${coachName || "Ton coach"} le prépare. Il n'arrivera pas tout seul sur ce téléphone (démo)${NB}: quand il est prêt, demande un nouveau lien à ${coachName || "ton coach"}.`
          : `${coachName || "Ton coach"} le prépare. Il apparaîtra ici dès qu'il sera prêt.`}
        action=${mode === "solo" && html`<${Button} icon="arrow-right" onClick=${() => nav.go(`${base}/moi`)}>Choisir mon programme<//>`} />
    <//>`;
  }

  // Séance douce en attendant le feu vert d'un médecin : une seule phrase, avec ses vrais chiffres (EN-08) ; jamais la
  // phrase de la version découverte ou express, qui n'a pas lieu en séance douce.
  const light = clearanceLine(plan, me);
  const shortLost = !!plan.agenda.today.express && !plan.express;

  // Première séance proposée un jour de repos (agenda : `today.first`) : la journée reste un repos, et la première
  // séance est possible dès maintenant. Les mêmes mots dans Séances et à l'accueil (first-offer.js, EN-06).
  const nx = plan.agenda.next;
  if (plan.agenda.today.first && plan.kind === "seance" && plan.sessionId && nx) {
    const focus = light ? "" : plan.mode === "legere" ? `${lightWords(plan)}, sans charge` : focusOf(sessionOf(plan.sessionId), plan);
    const meta = planCount(plan);
    return html`<${Card} pad="l" class="sa-hero-soft">
      <div class="stack" style="--gap:10px">
        <span class="sa-hero-ico" aria-hidden="true"><${Icon} name="bed" /></span>
        <h2 class="sa-hero-title">${FIRST_OFFER_TITLE}</h2>
        <p class="sub sa-p">${firstOfferLine(nx.date, plan.date)}</p>
        <div class="sa-first-offer stack" style="--gap:4px">
          <div class="eyebrow">${sessionEyebrow(plan, { first: true, fallback: "Ta première séance" })}</div>
          <div class="sa-first-offer-name wrap-any">${plan.name}</div>
          ${focus && html`<div class="small sub">${focus}</div>`}
          ${meta && html`<div class="small sub tnum">${meta}</div>`}
          ${plan.mode !== "normale" && html`<div class="sa-hero-mode">${modeBadge(plan.mode, plan.modeBy)}<span class="small">${light || plan.modeWhy}</span></div>`}
        </div>
        ${midWeek && html`<p class="small sub sa-p">${midWeek}</p>`}
        <${Button} kind="secondary" size="l" block icon="play" onClick=${go}>Commencer<//>
        <${MoveAsk} w=${w} me=${me} date=${nx.date} now=${now} hasCoach=${hasCoach} onOpen=${onMove} />
      </div>
    <//>`;
  }

  // Séance prévue : commencer.
  if (plan.kind === "seance" && plan.sessionId) {
    const meta = planCount(plan);
    // Séance légère (marche et mobilité) : pas la liste des exercices du programme, qu'on ne fera pas aujourd'hui ; en
    // attendant le feu vert, la ligne du mode le dit déjà (« Marche et mobilité, 30 min : … »).
    const focus = light ? "" : plan.mode === "legere" ? `${lightWords(plan)}, sans charge` : focusOf(sessionOf(plan.sessionId), plan);
    // La version courte voulue par l'agenda (découverte, express) n'a pas lieu en séance douce : sa phrase serait fausse.
    const special = !shortLost && (plan.express || plan.optional || !/^Séance du jour/.test(plan.why));
    return html`<${Card} hero pad="l" class="sa-hero">
      <div class="stack" style="--gap:10px">
        <div class="eyebrow">${sessionEyebrow(plan, { first: firstEver, fallback: "Ta séance" })}</div>
        <h2 class="sa-hero-title wrap-any">${plan.name}</h2>
        ${focus && html`<div class="sa-hero-focus">${focus}</div>`}
        ${meta && html`<div class="sa-hero-meta tnum">${meta}</div>`}
        ${plan.mode !== "normale" && html`<div class="sa-hero-mode">${modeBadge(plan.mode, plan.modeBy)}<span class="small">${light || plan.modeWhy}</span></div>`}
        ${special && html`<p class="small sa-hero-why sa-p">${plan.why}</p>`}
        ${midWeek && html`<p class="small sa-hero-why sa-p">${midWeek}</p>`}
        <${Button} kind="inverse" size="l" block icon="play" onClick=${go}>Commencer<//>
        <div class="sa-hero-or"><${ShortAsk} w=${w} me=${me} now=${now} base=${base} />
          <${MoveAsk} w=${w} me=${me} date=${plan.date} now=${now} hasCoach=${hasCoach} onOpen=${onMove} /></div>
      </div>
    <//>`;
  }

  // Repos. La première séance proposée dès aujourd'hui, c'est le moteur qui le dit (`today.first`, plus haut) : jamais
  // ici (rendez-vous en présentiel, séance du jour déplacée), pour que Séances et Aujourd'hui disent la même chose.
  const next = nx;
  // Le titre dit déjà « Repos aujourd'hui » : l'explication ne le répète pas.
  let why = plan.why.replace(/^Repos aujourd'hui\s*[.:,]?\s*/i, "");
  // Essentiel : « … : Séance B (corps entier · 40 min). » plutôt que la lettre seule (ED-26).
  const about = next ? shortOf(next) || (essentiel ? sessionAbout(sessionOf(next.sessionId), minsOf(next)) : "") : "";
  if (next && about && why.endsWith(`${next.name}.`)) why = `${why.slice(0, why.length - next.name.length - 1)}${nextName(next)}.`;
  // L'explication nomme déjà la prochaine séance (« Prochaine séance demain : B. », « Séance déplacée à demain : B. ») :
  // pas de seconde ligne qui le redit.
  const nextSaid = !!next && (/prochaine séance/i.test(plan.why) || plan.why.endsWith(`${next.name}.`));
  return html`<${Card} pad="l" class="sa-hero-soft">
    <div class="stack" style="--gap:10px">
      <span class="sa-hero-ico" aria-hidden="true"><${Icon} name="bed" /></span>
      <h2 class="sa-hero-title">Repos aujourd'hui</h2>
      ${why && html`<p class="sub sa-p">${cap(why)}</p>`}
      ${next && !nextSaid && html`<div class="sa-next-line"><${Icon} name="calendar" size=${16} />
        <span>Prochaine séance ${fmtDayRel(next.date, plan.date)} : <b>${next.name}</b>${about ? ` (${lowerFirst(about)})` : ""}</span></div>`}
      ${next && html`<${Button} kind="secondary" block icon="eye" onClick=${() => nav.go(`${base}/seance/${next.sessionId}`)}>Voir ${next.name}<//>`}
      ${next && html`<${MoveAsk} w=${w} me=${me} date=${next.date} now=${now} hasCoach=${hasCoach} onOpen=${onMove} />`}
    </div>
  <//>`;
}
