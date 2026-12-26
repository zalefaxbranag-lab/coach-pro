// @ts-check
/* Aujourd'hui (`/eleve`, `/solo`) : que fais-tu maintenant ? Une carte (commencer, reprendre, repos, malade, séance faite) avec un seul
   bouton ; le reste de la séance est dans son « ⋯ ». Au-dessus, seulement ce qui touche à la santé et n'attend pas (VE-01). Dessous,
   une ligne par nouvelle (message non lu, bilan, programme changé), puis « Ma journée » à cocher et « Noter quelque chose ». Rien à dire :
   rien ne s'affiche. La forme du jour se demande en touchant « Commencer » (start.js). Le jour bascule à 4 h (moteur). */
import { html, useMemo, useEffect, useState, Fragment } from "../../lib/html.js";
import { store, useWorld, useNow } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { cap } from "../../lib/format.js";
import { fmtLong, fmtDayRel, fmtDuration, fmtTime, calendarKey, diffDays } from "../../lib/dates.js";
import * as E from "../../engine/index.js";
import { Avatar, Button, Card, Empty, PageHead, ProgressBar, Notice, Row } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { More } from "../../ui/more.js";
import { Sheet } from "../../ui/sheet.js";
import { useMenu, useToast, useStopScreen } from "../../ui/screen.js";
import { useMealAdd } from "./meal-add.js";
import { MeButton } from "./me-button.js";
import { MealsAsk } from "./share-ask.js";
import { ChangesSheet, MyDay, WeighCard, DICTATE, changesLine, changesOf, changesTitle, halfWords, ownSwap, weighShown } from "./today-parts.js";
import { FormSheet } from "./form-rows.js";
import { WeekCard } from "./elan.js";
import { asksCycle, cycleSaid } from "./cycle-note.js";
import { cycleCurve } from "./cycle-insight.js";
import { useStart } from "./start.js";
import { markSeenIds, seenIds } from "./seen.js";
import { PainFollow, StrongAsk, askPending, RecoveryFollow, WelcomeBack, awayDays, carried, realReturn } from "./today-follow.js";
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
import { coachReceives, coachUnreached, awareLine, alertLine, painDayText, sickLine } from "./coach-reach.js";
import { TellCoach } from "./reach-sheet.js";
import { painsToTell } from "./severe-steps.js";
import { NB } from "./settings-words.js";
import { pendingDictationText, dropDictation } from "./dictation-kept.js";
import { LiveFollow, usePresenting } from "../shared/live-controls.js";
import { moveItem, useMoveFlow } from "./move-entry.js";
import { usePastFlow } from "./past-day.js";
import { FIRST_OFFER_TITLE, WHOLE_NEXT, firstOfferLine, midWeekLine, placeLine, planCount, shortWords, clearanceLine, planOn } from "./first-offer.js";

/** @typedef {import("../../engine/session.js").TodayPlan} TodayPlan */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Coach} Coach */
/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Message} Message */

/** Une phrase courte pour une ligne : coupée au mot, jamais au milieu. @param {string} t @param {number} [max] */
const brief = (t, max = 68) => { const x = t.trim().replace(/\s+/g, " "); return x.length <= max ? x : `${x.slice(0, max).replace(/\s+\S*$/, "")}…`; };

/** @param {{ base: string, mode: 'demo'|'suivi'|'solo' }} props */
export function TodayView({ base, mode }) {
  const w = useWorld();
  const nav = useNav();
  const menu = useMenu();
  const now = useNow(30000);
  const presenting = usePresenting();
  const me = w.clients.find(c => c.id === w.me.clientId) || null;
  const plan = useMemo(() => (me ? E.todayFor(w, me.id, now) : null), [w, me, now]);
  // Les feuilles vivent ici : la carte du jour change après un déplacement, une séance commencée, un jour corrigé.
  const flow = useMoveFlow({ w, me, now, base, mode });
  const past = usePastFlow({ w, me, now, base, mode }); // noter ou corriger un jour passé (VE-12)
  const go = useStart({ w, me, now, base });
  const add = useMealAdd({ w, me, now }); // un plat en photo, depuis l'accueil
  // L'assistant mène au poids (`?voir=pesee`) : la feuille s'ouvre d'elle-même.
  const asked = nav.params.voir === "pesee" ? "poids" : null;
  const [sheet, setSheet] = useState(/** @type {null|'poids'|'forme'|'change'} */ (asked));
  const [, redraw] = useState(0);
  useEffect(() => { if (asked) setSheet(asked); }, [asked]);
  // Journée « calme » : ni séance en cours, ni pause, ni alerte, ni douleur forte, ni malade (la carte parle seule).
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
  const coach = mode !== "solo" ? w.coach : null, coachName = coach ? coach.firstName : null;
  const today = plan.date;
  const days = E.daysOf(w, me.id) || {};
  const dark = darkText(pendingDictationText(me.id)); // écrit dans la dictée, jamais envoyé
  const program = E.programFor(w, me.id);
  const hasProgram = !!(program && program.sessions && program.sessions.length);
  // Suivis des jours d'avant (douleur, « Tu vas mieux ? ») : avant la séance du jour, ou un jour de repos (EQ-08, EQ-31).
  const followOk = calm && hasProgram && (plan.kind === "seance" || plan.kind === "repos");
  // Poids : jamais proposé d'office sans l'accord de l'élève (partage du poids), sauf s'il se pèse déjà de lui-même (ED-04).
  const showWeigh = weighShown(me, days, today, !coach);
  // Pastille du cycle : seulement si l'élève l'a demandée (K13), jamais sur l'écran projeté du mode présentation.
  const cycle = me.cycle && me.cycle.enabled ? E.cycleInfo(me, days, today) : null, cyc = cycleChipOn(me, presenting) ? cycle : null;
  // Le cycle, au bon moment : pendant les règles ou un jour souvent dur, tant que rien n'est dit. La réponse adapte la séance du jour.
  const feelAsk = calm && !presenting && !!cycle && !!cycle.day && plan.kind === "seance" && asksCycle(me) && !cycleSaid(days[today] && days[today].cycle)
    && (cycle.inPeriod || !!cycleCurve(days, today, cycle.avgLength)?.hard.includes(cycle.day));
  // Suivi allumé, encore aucune date : ses dernières règles, demandées une fois (la ligne s'ouvre, ou un jour est noté).
  const cycleAsk = calm && !presenting && !!cyc && !cyc.day && !cyc.paused && !Object.values(days).some(d => d && d.cycle) && !seenIds(w, me.id, "cycle").length;
  // Une question à la fois (RC1-31) : la douleur forte ou le signe grave, puis « Tu vas mieux ? », puis une zone après l'autre.
  const recovery = followOk && !asking && !!E.recoveryToFollow(days, today);
  // Retour après deux jours ou plus sans rien : un mot d'accueil, pas de rattrapage (ED-18). Pas après un simple week-end.
  const welcome = calm && hasProgram && plan.kind !== "faite" && realReturn(w, me, plan.agenda, today, awayDays(w, me, today));
  const fresh = coach ? w.messages.filter(m => m.clientId === me.id && m.from === "coach" && m.kind !== "reaction" && E.written(m.at, now) && !m.hiddenAt && !m.seenAt).sort((x, y) => y.at - x.at) : [];
  const said = pendingDictationText(me.id).trim().replace(/\s+/g, " ");
  // Ce qui a changé dans son programme : dit une fois, puis dans Séances.
  const changes = changesOf(w, me, now, plan.agenda), seen = seenIds(w, me.id, "change");
  const news = changes.filter(r => r.decision.status === "appliquee" && !ownSwap(r.decision) && !seen.includes(r.decision.id));
  const openNews = () => { haptic("tap"); setSheet("change"); };
  const shut = () => {
    if (sheet === "change") markSeenIds(w, me.id, "change", changes.map(r => r.decision.id));
    setSheet(null);
    if (asked) nav.go(base, { replace: true });
  };
  const restForm = calm && plan.kind === "repos" && hasProgram && !E.formDone(plan.readiness);
  const half = plan.readiness && (plan.readiness.sleep || plan.readiness.energy || plan.readiness.sleepH !== undefined || E.painListOf(plan.readiness).length) ? halfWords(plan.readiness) : "";
  const lines = [
    fresh.length > 0 && coach && html`<${CoachLine} key="coach" base=${base} coach=${coach} msgs=${fresh} quiet=${E.quietWord(w, fresh[0])} />`,
    feelAsk && html`<${Row} key="cycle" icon="droplet" tone="rose" title=${`Jour ${cycle.day}${NB}: comment tu te sens${NB}?`} sub="Ta séance s'adapte à ta réponse" onClick=${() => { haptic("tap"); nav.go(`${base}/cycle`); }} />`,
    cycleAsk && html`<${Row} key="cycle-debut" icon="droplet" tone="rose" title="Mon cycle" sub=${`C'était quand, tes dernières règles${NB}?`} onClick=${() => { haptic("tap"); markSeenIds(w, me.id, "cycle", ["debut"]); nav.go(`${base}/cycle`); }} />`,
    bilanDue(w, me, today) && html`<${Row} key="bilan" icon="clipboard-list" title="Ton bilan de la semaine" sub="2 minutes" onClick=${() => nav.go(`${base}/bilan`)} />`,
    said && !darkText(said) && html`<${WaitingLine} key="dictee" base=${base} me=${me} text=${said} onDrop=${() => redraw(n => n + 1)} />`, // ces mots-là ne se relisent pas ici (E5-07)
    restForm && html`<${Row} key="forme" icon="activity" title="Ta forme du jour" sub=${half} onClick=${() => { haptic("tap"); setSheet("forme"); }} />`,
    news.length > 0 && html`<${Row} key="change" icon="repeat" title=${changesTitle(news)} sub=${changesLine(news, today, me)} onClick=${openNews} />`,
  ].filter(Boolean);
  const note = () => {
    haptic("tap");
    menu({ title: "Noter quelque chose", items: [
      { icon: "mic", label: DICTATE, sub: dictateSub(!!plan.nutrition), onClick: () => nav.go(`${base}/dicter`) },
      plan.nutrition && { icon: "utensils", label: "Un repas", sub: "En photo ou avec tes mots", onClick: () => nav.go(`${base}/nutrition`) },
      (showWeigh || !E.scaleAside(me, days, today)) && { icon: "scale", label: "Mon poids", onClick: () => setSheet("poids") },
      { icon: "hand", label: "Une douleur", onClick: () => nav.go(`${base}/forme?douleur=1`) },
      { icon: "activity", label: "Ma forme du jour", onClick: () => (E.formDone(plan.readiness) || !calm ? nav.go(`${base}/forme`) : setSheet("forme")) },
      past.days.length > 0 && { icon: "calendar", label: "Un jour passé", sub: "Noter ou corriger", onClick: () => past.openDay(past.days[0]) },
    ] });
  };

  // Un premier repas noté d'ici : le montrer à son coach ? La question vient là où l'élève vient de toucher.
  const mealAsk = calm && !asking && !recovery && !!coachName && !!plan.nutrition && E.shareOpen(me, "nutrition") && !coachUnreached(w);

  return html`<${Fragment}><div class="scroll">
    <div class="page wide sa-today">
      ${mode === "demo" && html`<${LiveFollow} base=${base} />`}
      <${PageHead} eyebrow=${cap(fmtLong(today))} title=${`${E.greeting(now, E.tzOf(me))} ${me.firstName}`}
        right=${html`${cyc && cyc.day ? html`<button type="button" class="sa-cyclechip" onClick=${() => nav.go(`${base}/cycle`)} aria-label=${`Cycle : jour ${cyc.day}`}>
          <${Icon} name="droplet" size=${16} /><span>Jour ${cyc.day}</span></button>` : null}<${MeButton} base=${base} />`} />
      <div class="sa-today-grid">
        <div class="sa-today-main stack" style="--gap:16px">
          ${welcome && html`<${WelcomeBack} me=${me} started=${!noSessionYet(days)} soft=${plan.kind === "seance" && (!!plan.express || plan.mode !== "normale")} next=${carried(plan) ? plan.name : ""} />`}
          ${asking && html`<${Card} class="sc-follow sc-ask"><${StrongAsk} key=${`${me.id}:${today}`} me=${me} w=${w} plan=${plan} /><//>`}
          <${ListenCard} me=${me} w=${w} now=${now} dark=${dark} />
          <${SaidToday} base=${base} me=${me} w=${w} date=${today} />
          <${Hero} base=${base} mode=${mode} me=${me} w=${w} plan=${plan} now=${now} hasCoach=${flow.hasCoach} back=${welcome} onMove=${flow.open} onStart=${go.start} />
          <${SessionNotices} me=${me} w=${w} plan=${plan} now=${now} />
          ${plan.clearance && !plan.agenda.today.alert && html`<${ClearanceNotice} me=${me} coach=${coachName} />`}
          <${ExamNotice} me=${me} plan=${plan} />
          ${plan.talk && talkOnToday(me) && html`<${TalkNotice} me=${me} coach=${coachName} />`}
          <${SaidNotice} me=${me} base=${base} coach=${coachName} />
          <${LossCard} me=${me} w=${w} today=${today} />
          ${recovery && html`<${RecoveryFollow} key=${`rec:${me.id}:${today}`} me=${me} w=${w} plan=${plan} />`}
          ${followOk && html`<${PainFollow} key=${`pain:${me.id}:${today}`} base=${base} me=${me} w=${w} plan=${plan} ask=${!asking && !recovery} />`}
          ${plan.consult && html`<${Notice} tone="warn" icon="info">${plan.consult}<//>`}
          ${lines.length > 0 && html`<div class="list sa-lines">${lines}</div>`}
        </div>
        <div class="sa-today-side stack" style="--gap:16px">
          ${calm && hasProgram && html`<${WeekCard} base=${base} me=${me} w=${w} now=${now} week=${plan.agenda.week} today=${today} offer=${!!(plan.agenda.today.first && plan.agenda.next)} />`}
          <${MyDay} me=${me} w=${w} plan=${plan} now=${now} weigh=${showWeigh} onMeals=${() => nav.go(`${base}/nutrition`)} onPhoto=${() => add.photo()} onWeigh=${() => setSheet("poids")}
            onNote=${hasProgram || Object.keys(days).length > 0 ? note : null} />
          ${mealAsk && html`<${MealsAsk} w=${w} me=${me} coach=${coachName} />`}
        </div>
      </div>
    </div>
  </div>
  ${flow.sheets}${past.sheets}${go.sheets}
  ${add.node}
  ${sheet === "poids" && html`<${Sheet} open=${true} onClose=${shut} title="Mon poids">
    <${WeighCard} me=${me} w=${w} today=${today} coach=${coachName} back=${past.days} onDay=${(/** @type {string} */ d, /** @type {'poids'} */ t) => { shut(); past.openDay(d, t); }} onDone=${shut} /><//>`}
  ${sheet === "forme" && html`<${FormSheet} base=${base} me=${me} plan=${plan} onClose=${shut} />`}
  ${sheet === "change" && changes.length > 0 && html`<${ChangesSheet} me=${me} w=${w} now=${now} list=${changes} onLate=${past.openLate} onClose=${shut} />`}<//>`;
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
  const mistake = () => mistakeAgain({ me, alert, coach, reach: !!coach && coachReceives(store.get()), toast });
  const urgent = () => stop(stopFor(v.screen, alert && alert.note, E.isMother(me)), "repos", mistake());
  return html`<${Card} pad="l" class="sa-hero-soft">
    <div class="stack" style="--gap:10px" data-toast-avoid>
      <span class="sa-hero-ico danger" aria-hidden="true"><${Icon} name="shield-alert" /></span>
      <h2 class="sa-hero-title">${v.title}</h2>
      ${sent && html`<p class="strong sa-p">${sent}</p>`}
      ${v.text && html`<p class="sub sa-p">${v.text}</p>`}
      <${Button} kind="danger-soft" block icon="phone" onClick=${urgent}>${v.again}<//>
      <${TellCoach} coach=${coach} ...${tellAlert(alert, coach || "", me.firstName)} />
      <${WhichSign} key=${alert ? alert.id : ""} me=${me} alert=${alert} coach=${coach} mistake=${mistake} urgent=${urgent} />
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
    <div class="stack" style="--gap:10px" data-toast-avoid>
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

/** Ce que dit un message, en peu de mots. @param {Message} m */
const msgWords = m => (m.kind === "vocal" ? `Note vocale${m.sec ? ` · ${m.sec} s` : ""}` : m.kind === "photo" ? (m.text ? `Photo : ${brief(m.text)}` : "Photo") : brief(m.text || "Message"));

/**
 * Message du coach pas encore lu : une ligne avec son visage, partie une fois lue. `quiet` : il répond à des mots qu'un autre ne doit
 * pas lire ici. @param {{ base: string, coach: Coach, msgs: Message[], quiet?: boolean }} p
 */
function CoachLine({ base, coach, msgs, quiet = false }) {
  const nav = useNav(), ref = msgs[0].ref;
  const title = msgs.length > 1 ? `${msgs.length} messages ${E.deNom(coach.firstName)}` : ref && ref.type === "bilan" && !quiet ? `${coach.firstName} a répondu à ton bilan` : coach.firstName;
  return html`<${Row} avatar=${html`<${Avatar} person=${coach} color=${safeColor(coach)} />`} title=${title}
    sub=${quiet ? "Touche pour le lire." : msgWords(msgs[0])} onClick=${() => nav.go(`${base}/fil`)} />`;
}

/**
 * Un texte dicté pas encore noté (sans « Tout noter ») reste sur le téléphone (EQ-10) : la ligne le rouvre, « ⋯ » l'écarte (annulable).
 * @param {{ base: string, me: Client, text: string, onDrop: () => void }} p
 */
function WaitingLine({ base, me, text, onDrop }) {
  const nav = useNav();
  const toast = useToast();
  const drop = () => {
    const undo = dropDictation(me.id);
    onDrop();
    toast("Dictée écartée : rien n'a été noté.", { icon: "x", undo: () => { undo(); onDrop(); } });
  };
  return html`<div class="sa-rowmore">
    <${Row} icon="file-text" title="Ta dictée n'est pas encore notée" sub=${`« ${brief(text)} »`} onClick=${() => nav.go(`${base}/dicter`)} chevron=${false} />
    <${More} title="Ta dictée" label="Écarter ou reprendre la dictée" items=${[
      { icon: "mic", label: "Reprendre", onClick: () => nav.go(`${base}/dicter`) },
      { icon: "x", label: "Écarter", sub: "Rien ne sera noté", onClick: drop },
    ]} />
  </div>`;
}

/**
 * Sous « Dis-moi ce que tu as fait » (P2-12) : ce qu'on peut dire, et les deux gestes (dire, relire), sur une ligne ; jamais
 * « c'est noté » avant que l'élève ait touché « Tout noter ». Les repas seulement s'ils sont suivis.
 * @param {boolean} meals
 */
export function dictateSub(meals) {
  return `${meals ? "Séance, repas, sommeil" : "Séance, sommeil, douleur"}${NB}: parle et relis`;
}

/**
 * Une carte calme (repos, pause, malade, séance faite) : une icône, un titre, une phrase ; le reste dans « ⋯ ».
 * @param {{ icon: string, tone?: string, title: string, items?: any[], menu?: string, children?: any, foot?: any }} p
 */
function SoftHero({ icon, tone = "", title, items = [], menu, children, foot }) {
  return html`<${Card} pad="l" class="sa-hero-soft">
    <div class="sa-hero-top" data-toast-avoid>
      <span class=${`sa-hero-ico ${tone}`} aria-hidden="true"><${Icon} name=${icon} /></span>
      <div class="grow stack" style="--gap:4px"><h2 class="sa-hero-title">${title}</h2>${children}</div>
      <${More} title=${menu || title} items=${items} />
    </div>
    ${foot && html`<div class="stack sa-hero-foot" style="--gap:10px">${foot}</div>`}
  <//>`;
}

/**
 * L'action dominante du jour. `onMove` : « Pas possible {jour} » (move-entry.js) ; `onStart` : « Commencer » (start.js).
 * `back` : le mot de retour, juste au-dessus, dit déjà quelle séance on reprend (RC1-31).
 * @param {{ base: string, mode: 'demo'|'suivi'|'solo', me: Client, w: World, plan: TodayPlan, now: number, hasCoach: boolean, back?: boolean,
 *   onMove: (date: string) => void, onStart: (o?: import("./start.js").StartOpts) => void }} p
 */
function Hero({ base, mode, me, w, plan, now, hasCoach, back = false, onMove, onStart }) {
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
  /** « Pas possible demain », rangé dans « ⋯ ». @param {string} date */
  const move = date => moveItem({ w, me, date, now, hasCoach, onOpen: onMove });
  const sick = () => {
    const token = store.update("Malade aujourd'hui", x => E.setSick(x, { clientId: me.id, sick: true }, Date.now()));
    if (!token) return;
    haptic("ok");
    toast("Repos aujourd'hui. Prends soin de toi.", { icon: "heart", undo: () => store.revert(token) });
  };

  // Séance en cours : reprendre. Restée ouverte des heures (oubliée, quittée la veille au soir) : l'heure où elle a
  // commencé, pas une durée absurde, et la terminer en un geste (le même que « Terminer (j'ai fini) » dans la séance).
  if (plan.inProgress && plan.log) {
    const done = (plan.log.sets || []).length;
    // L'avancement, dit comme dans la séance : en exercices (« exercice 2 sur 5 », ED-26) ; la barre suit les séries de travail, sans l'échauffement (NE-06).
    const at = { part: E.timePart(plan, now) }, bar = progressWords(plan, plan.setsDone, essentiel, at);
    const since = openSince(plan.log.startedAt, now, E.tzOf(me));
    return html`<${Card} hero pad="l" class="sa-hero">
      <div class="stack" style="--gap:10px">
        <div class="eyebrow">${since.text}</div>
        <h2 class="sa-hero-title clamp2 wrap-any" data-toast-avoid>${since.long ? "Ta séance n'est pas terminée" : "Reprendre ta séance"}</h2>
        <div class="sa-hero-meta tnum wrap-any">${plan.log.name} · ${progressWords(plan, plan.setsDone, true, at).text}</div>
        <${ProgressBar} value=${bar.value} label=${bar.label} />
        <${Button} kind="inverse" size="l" block icon="play" onClick=${go}>Reprendre<//>
        ${since.long && done > 0 && html`<${Button} kind="secondary" block icon="flag"
          onClick=${() => { haptic("tap"); nav.go(`${base}/seance/aujourdhui?geste=terminer`); }}>Terminer (j'ai fini)<//>`}
      </div>
    <//>`;
  }

  if (plan.agenda.today.paused) return html`<${SoftHero} icon="circle-pause" title="Suivi en pause"><p class="sub sa-p">${plan.why}</p><//>`;

  // Alerte de sécurité aujourd'hui (K1) : pas de séance, le coach est prévenu, les numéros restent à un geste.
  if (plan.agenda.today.alert) return html`<${AlertHero} me=${me} w=${w} plan=${plan} coach=${mode !== "solo" && w.coach ? w.coach.firstName : null} />`;
  // Douleur forte aujourd'hui : pas de séance, et quoi faire.
  if (plan.agenda.today.painStop) return html`<${PainStopHero} base=${base} me=${me} w=${w} plan=${plan} coach=${mode !== "solo" && w.coach ? w.coach.firstName : null} />`;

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
    return html`<${SoftHero} icon="heart" title="Repos : prends soin de toi" foot=${html`<${Button} kind="secondary" size="l" block icon="smile" onClick=${better}>Je vais mieux<//>`}>
      <p class="sub sa-p">${plan.why}</p>
      ${hasCoach && w.coach && sickLine(w, w.coach.firstName) && html`<p class="sub sa-p">${sickLine(w, w.coach.firstName)}</p>`}
      ${plan.readiness && plan.readiness.afterAlert === "non" && html`<p class="small sa-p">${NOT_WELL}</p>`}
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
    const firstDone = ok && !care && Object.values(E.daysOf(w, me.id) || {}).reduce((n, d) => n + E.visitsOf(d).filter(l => E.countsForAgenda(l)).length, 0) === 1;
    const after = ok ? (next ? `Prochaine séance ${fmtDayRel(next.date, plan.date)} : ${nextName(next)}.` : care ? "Repose-toi aujourd'hui." : "Bien joué. Récupère bien.") : plan.why;
    // Jamais de chiffre vide sur la carte du jour (EQ-13, EQ-20) : ni « 0 série », ni « 0 record ».
    const recap = recapOf(mins, plan.setsDone, care ? 0 : prs); // séries de travail, sans l'échauffement (NE-06)
    return html`<${SoftHero} icon=${ok ? "badge-check" : "circle-pause"} tone=${ok ? "ok" : ""} title=${ok ? "Séance faite" : "Séance arrêtée en route"} menu=${log.name}
      items=${[
        { icon: "list", label: "Voir ce que j'ai fait", onClick: go },
        { icon: "calendar", label: "Voir mes séances", onClick: () => nav.go(`${base}/seances`) },
      ]}
      foot=${html`${recap.length > 1 && html`<div class="sa-recap tnum" role="list">
          ${recap.map(x => html`<span role="listitem" key=${x.k}><b>${x.v}</b><small>${x.k}</small></span>`)}
        </div>`}
        <p class="small sub sa-p">${firstDone ? `Ta base est posée : la prochaine fois, tu pourras comparer. ${after}` : after}</p>`}>
      <div class="small sub wrap-any">${[log.name, recap.length === 1 ? (recap[0].k === "durée" ? recap[0].v : `${recap[0].v} ${recap[0].k}`) : "", E.notedBy(w, log)].filter(Boolean).join(" · ")}</div>
    <//>`;
  }

  // Pas de programme : ce qui se passe, et une seule chose à faire en attendant.
  if (!program || !program.sessions || !program.sessions.length) {
    if (mode === "solo") {
      return html`<${Card} pad="l"><${Empty} icon="clipboard-list" title="Choisis un programme" text="Les plus adaptés à ton objectif sont en premier."
        action=${html`<${Button} icon="arrow-right" onClick=${() => nav.go(`${base}/moi?voir=programme`)}>Choisir mon programme<//>`} /><//>`;
    }
    const name = coachName || "Ton coach", todo = !(me.health && me.health.date);
    return html`<${Card} pad="l" class="sa-hero-soft sa-hero-wait">
      ${w.coach && html`<${Avatar} person=${w.coach} color=${safeColor(w.coach)} size="l" />`}
      <h2 class="sa-hero-title">${name} prépare ton programme</h2>
      <p class="sub sa-p">${coachUnreached(w)
        // Téléphone d'un élève invité (EQ-15) : rien n'arrive ici tout seul ; un nouveau lien apporte le programme.
        ? `Il n'arrivera pas tout seul sur ce téléphone (démo)${NB}: quand il est prêt, demande un nouveau lien à ${name}.`
        : "Tu le recevras ici."}</p>
      <${Button} size="l" block icon=${todo ? "heart" : "message-circle"} onClick=${() => nav.go(todo ? `${base}/sante` : `${base}/fil`)}>${todo ? "Répondre aux questions de santé" : `Écrire à ${name}`}<//>
    <//>`;
  }

  // Séance douce en attendant le feu vert d'un médecin : une seule phrase, avec ses vrais chiffres (EN-08) ; jamais la
  // phrase de la version découverte ou express, qui n'a pas lieu en séance douce.
  const light = clearanceLine(plan, me);
  const shortLost = !!plan.agenda.today.express && !plan.express;
  const nx = plan.agenda.next;
  // Séance légère (marche et mobilité) : pas la liste des exercices du programme, qu'on ne fera pas aujourd'hui ; en
  // attendant le feu vert, la ligne du mode le dit déjà (« Marche et mobilité, 30 min : … »).
  const focus = light ? "" : plan.mode === "legere" ? `${lightWords(plan)}, sans charge` : focusOf(sessionOf(plan.sessionId || ""), plan);
  const modeLine = plan.mode !== "normale" && html`<div class="sa-hero-mode">${modeBadge(plan.mode, plan.modeBy)}<span class="small">${light || plan.modeWhy}</span></div>`;
  const list = { icon: "list", label: "Voir les exercices", onClick: go };
  // Première séance : où, et avec quoi (EL1-13). Ensuite, on le sait.
  const place = firstEver ? placeLine(plan) : "";

  // Première séance proposée un jour de repos (agenda : `today.first`) : prévue plus tard, possible dès maintenant. C'est le premier
  // écran d'un nouvel élève : on l'invite, on ne lui parle pas de repos. Les mêmes mots à l'accueil (first-offer.js, EN-06).
  if (plan.agenda.today.first && plan.kind === "seance" && plan.sessionId && nx) {
    const meta = planCount(plan);
    // Un avis médical attendu : le jour prévu, sans inviter à la faire avant. La pastille dit « Séance légère », sa phrase la durée : une fois suffit.
    const wait = plan.clearance || plan.talk, kind = wait ? (light ? "" : "En douceur") : plan.discovery ? "Version courte" : "";
    const twice = !!plan.minutes && light.includes(`${plan.minutes} min`);
    return html`<${SoftHero} icon="flag" tone="go" title=${FIRST_OFFER_TITLE} menu=${plan.name || "Ta séance"} items=${[list, move(nx.date)]}
      foot=${html`<div class="sa-first-offer stack" style="--gap:4px">
          ${kind && html`<div class="eyebrow">${kind}</div>`}
          <div class="sa-first-offer-name wrap-any">${plan.name}</div>
          ${focus && html`<div class="small sub">${focus}</div>`}
          ${meta && !twice && html`<div class="small sub tnum">${meta}</div>`}
          ${place && html`<div class="small sub">${place}</div>`}
          ${modeLine}
        </div>
        ${midWeek && html`<p class="small sub sa-p">${midWeek}</p>`}
        <${Button} size="l" block icon="play" onClick=${() => onStart()}>Commencer<//>`}>
      <p class="sub sa-p">${wait ? `Prévue ${E.dayWord(nx.date, plan.date)}.` : firstOfferLine(nx.date, plan.date)}</p>
    <//>`;
  }

  // Séance prévue : commencer.
  if (plan.kind === "seance" && plan.sessionId) {
    const meta = planCount(plan), short = E.shortVersion(w, me.id, now);
    // La version courte voulue par l'agenda (découverte, express) n'a pas lieu en séance douce : sa phrase serait fausse.
    // Au retour, le mot d'accueil dit déjà quelle séance on reprend (RC1-31).
    const special = !shortLost && !(back && carried(plan)) && (plan.express || plan.optional || !/^Séance du jour/.test(plan.why));
    return html`<${Card} hero pad="l" class="sa-hero">
      <div class="sa-hero-top" data-toast-avoid>
        <div class="grow stack" style="--gap:6px">
          <div class="eyebrow">${sessionEyebrow(plan, { first: firstEver, fallback: "Ta séance" })}</div>
          <h2 class="sa-hero-title wrap-any">${plan.name}</h2>
        </div>
        <${More} title=${plan.name || "Ta séance"} items=${[
          short && { icon: "timer", label: `Version courte${NB}: ${short.minutes} min`, sub: "Elle compte comme ta séance", onClick: () => onStart({ short: true }) },
          plan.mode === "legere" && !plan.clearance && !plan.talk && !plan.firm && { icon: "zap", label: "Faire la séance normale quand même", onClick: () => onStart({ mode: "normale" }) },
          move(plan.date), list,
          { icon: "heart", label: "Je suis malade", sub: "Repos aujourd'hui", onClick: sick },
        ]} />
      </div>
      <div class="stack sa-hero-body" style="--gap:10px">
        ${focus && html`<div class="sa-hero-focus">${focus}</div>`}
        ${meta && html`<div class="sa-hero-meta tnum">${meta}</div>`}
        ${place && html`<div class="small sa-hero-why">${place}</div>`}
        ${modeLine}
        ${special && html`<p class="small sa-hero-why sa-p">${plan.discovery ? WHOLE_NEXT : plan.why}</p>`}
        ${midWeek && html`<p class="small sa-hero-why sa-p">${midWeek}</p>`}
        <${Button} kind="inverse" size="l" block icon="play" onClick=${() => onStart()}>Commencer<//>
        ${short && html`<${Button} kind="ghost" block class="sa-hero-quick" onClick=${() => onStart({ short: true })}>Pas le temps${NB}? ${short.minutes} min<//>`}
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
  return html`<${SoftHero} icon="bed" title="Repos aujourd'hui" menu=${next ? next.name : "Ta séance"}
    items=${next ? [{ icon: "list", label: `Voir ${next.name}`, sub: "Ou la faire dès maintenant", onClick: () => nav.go(`${base}/seance/${next.sessionId}`) }, move(next.date)] : []}>
    ${why && html`<p class="sub sa-p">${cap(why)}</p>`}
    ${next && !nextSaid && html`<p class="sub sa-p">Prochaine séance ${fmtDayRel(next.date, plan.date)} : <b>${next.name}</b>${about ? ` (${lowerFirst(about)})` : ""}</p>`}
  <//>`;
}
