// @ts-check
/* Fiche élève : « Aujourd'hui » (séance en direct, forme, poids, repas, habitudes) et « Semaine » (agenda et reçus
   des décisions, annulables). Tout respecte ce que l'élève partage. */
import { html, useMemo, useState } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { fmtTime, fmtAgo, fmtDuration, dayShort, weekday, fmtShort, addDays, diffDays } from "../../lib/dates.js";
import { kg as fmtKg, num, plural } from "../../lib/format.js";
import { queNom, tonMot } from "../../lib/elision.js";
import {
  todayFor, sessionInProgress, coachDaysOf, coachNutrition, tzOf, agendaFor, receiptsFor, undoDecision, dayWord, weightSeries, clientOf, nutritionModeOf,
  programOn, todayOf, absenceKnown, shownName, logSessionForClient, activeMinutes, moveOptions, aJour, deJour, firstSessionPreview, plannedWord, decisionTitle, effortWordLow, inPersonOn,
  todayTitle,
  logSetCounts, setsWords, warmWord, planWords, liveWords, // comptes d'une séance, les mêmes que chez l'élève (NE-06, NC-06)
} from "../../engine/index.js";
import { Badge, Status, ProgressBar, Notice, Empty, Button, Chips, Chip, Segmented, Select } from "../../ui/components.js";
import { WeekDots } from "../../ui/charts.js";
import { Sheet } from "../../ui/sheet.js";
import { Icon } from "../../ui/icons.js";
import { useToast, useConfirm } from "../../ui/screen.js";
import { SessionSheet, PastSessions, LeftDone, dayWords, notedOn, planOn, setName } from "./client-sessions.js";
import { EffortField, SetRows, draftOf, oddRow, setsDone } from "./sets-rows.js";
import { hurtIn, itemsOf, keptWords, restOf, rowsOf, sessionShown, stopWords, withEdit } from "./log-edits.js";
import { LeftLive, LeftNote, leftCostText, leftOn } from "./log-left.js"; // commencée par l'élève, pas terminée (V5C-05)
import { notedLines, programsOn, todayUnnoted } from "../../engine/index.js"; // la séance d'un jour arrêté se note quand même (VC-04)
import { fmtSec } from "../../domain/program.js";
import { TAP_GUARD_MS, SHORT_SAID } from "./client-status.js";
import { useHold } from "./queue-data.js";
import { asSeenBy, nothingLine, keepUnits, deNom, endDot, LEVEL_LABEL } from "./queue-logic.js";
import { daysOf, pausesOf, programFor, unnotedOpen } from "../../engine/index.js"; // séances d'avant une pause ou la fin (RC-08)
import { SessionMoney } from "./money-parts.js";
import { farAway, phoneLine } from "./away.js";
import { MoveSheet } from "../shared/move-sheet.js";
import { recordsOfSets, recordsList, breakWords, coachSwap, formOfDay, modeSaid, hiddenToday, studentAway, cmTxt } from "../../engine/index.js";
import { MEASURES } from "../../domain/measures.js";
import { cap } from "../../lib/format.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").SetLog} SetLog */
/** @typedef {import("../../lib/types.js").SessionLog} SessionLog */

/** Une série en mots : « 8 × 60 kg », « 12 répétitions », « 45 s », « 15 min 31 » (comme chez l'élève), « 400 m ». @param {SetLog} s */
export function setText(s) {
  const parts = [];
  if (Number.isFinite(s.reps) && Number.isFinite(s.kg) && /** @type {number} */ (s.kg) > 0) parts.push(`${s.reps} × ${fmtKg(/** @type {number} */ (s.kg))}`);
  else if (Number.isFinite(s.reps)) parts.push(plural(/** @type {number} */ (s.reps), "répétition"));
  if (Number.isFinite(s.sec)) parts.push(fmtSec(/** @type {number} */ (s.sec)));
  if (Number.isFinite(s.m)) parts.push(`${num(/** @type {number} */ (s.m), 0)} m`);
  return parts.join(" · ") || "Série notée";
}
const FEEL = { facile: { word: "facile", icon: "smile" }, correct: { word: "correct", icon: "meh" }, dur: { word: "dur", icon: "frown" } };

/**
 * Séance en cours, en direct : progression et séries qui arrivent (la plus récente en haut).
 * @param {{ w: World, client: Client, now: number, limit?: number }} props
 */
export function LiveSession({ w, client, now, limit = 6 }) {
  const live = sessionInProgress(w, client.id, now);
  const plan = useMemo(() => (live ? todayFor(w, client.id, now) : null), [w, client.id, live && live.setsDone]);
  if (!live) return null;
  const items = new Map((plan ? plan.items : []).map(it => [it.itemId, it]));
  const sets = [...(live.log.sets || [])].sort((a, b) => b.at - a.at).slice(0, limit);
  const subs = (plan ? plan.substitutions : []).slice(-2);
  const lw = liveWords(live); // séries de travail, comme l'en-tête de l'élève (NE-06)
  return html`<div class="ca-live" aria-live="polite">
    <div class="between">
      <span class="hstack" style="--gap:8px"><span class="ca-livedot" aria-hidden="true"></span><span class="strong">En séance · ${live.name}</span></span>
      <span class="xs muted tnum">depuis ${fmtTime(live.startedAt, tzOf(client))}</span>
    </div>
    <div class="stack mt8" style="--gap:6px">
      <${ProgressBar} value=${lw.value} tone="ok" label=${lw.text} />
      <span class="xs tnum sub">${lw.text}${live.log.short ? ` · ${SHORT_SAID}` : ""}</span>
    </div>
    ${sets.length > 0 && html`<ol class="ca-sets" aria-label="Dernières séries">
      ${sets.map(s => {
        const f = s.feel ? FEEL[s.feel] : null;
        return html`<li key=${`${s.itemId}-${s.set}-${s.at}`} class="ca-set">
          <span class="grow stack" style="--gap:1px">
            <span class="small strong wrap-any">${setName(s, items.get(s.itemId))}</span>
            <span class="xs sub tnum">Série ${s.set} · ${setText(s)}</span>
          </span>
          ${s.pr && html`<${Badge} tone="ok" icon="trophy">Record<//>`}
          ${f && html`<span class="ca-feel xs" title=${`Ressenti : ${f.word}`}><${Icon} name=${f.icon} />${f.word}</span>`}
        </li>`;
      })}
    </ol>`}
    ${!sets.length && html`<p class="small sub mt8">Pas encore de série notée.</p>`}
    ${subs.map(s => html`<p key=${s.itemId} class="ca-sub xs"><${Icon} name="repeat" /><span>${asSeenBy(coachSwap(w, client, live.date, s), client.firstName)}</span></p>`)}
  </div>`;
}

/**
 * Séance faite aujourd'hui : récapitulatif, et de quoi l'ouvrir (lire les séries ; notée par le coach : corriger, retirer).
 * @param {{ w: World, log: SessionLog, client: Client, onOpen?: () => void }} props
 */
function DoneRecap({ w, log, client, onOpen }) {
  const sets = log.sets || [];
  const tonnage = sets.reduce((s, x) => s + (Number.isFinite(x.kg) && Number.isFinite(x.reps) ? /** @type {number} */ (x.kg) * /** @type {number} */ (x.reps) : 0), 0);
  const mine = log.by === "coach", open = log.status === "en_cours"; // notée par le coach : ni heure ni durée, l'app ne les connaît pas (V5C-06)
  const min = log.endedAt && log.startedAt && !mine ? activeMinutes(log) : null; // temps actif : une séance oubliée ouverte ne dure pas des heures
  const prs = recordsOfSets(sets); // un par exercice, chacun cité : même source que la carte « Bravo » et le fil (NC-09)
  return html`<div class="ca-done">
    <div class="between">
      <span class="hstack" style="--gap:8px"><${Icon} name=${open ? "circle-pause" : "circle-check"} class=${open ? "ca-dim" : "ca-ok"} /><span class="strong wrap-any">${open ? "Séance pas terminée" : log.status === "abandonnee" ? "Séance arrêtée" : "Séance faite"} · ${log.name}</span></span>
      <span class="xs muted tnum">${mine ? "notée par toi" : log.late ? "notée après coup" : fmtTime(log.startedAt, tzOf(client))}</span>
    </div>
    <div class="ca-chips mt8">
      ${min && html`<span class="ca-pill tnum"><${Icon} name="clock" />${fmtDuration(min)}</span>`}
      ${sets.length > 0 && html`<span class="ca-pill tnum"><${Icon} name="layers" />${setsWords(logSetCounts(w, client.id, log), warmWord(log))}</span>`}
      ${tonnage > 0 && html`<span class="ca-pill tnum"><${Icon} name="dumbbell" />${num(Math.round(tonnage), 0)} kg soulevés</span>`}
      ${Number.isFinite(log.rpe) && html`<span class="ca-pill tnum"><${Icon} name="activity" />Effort ${log.rpe}/10 · ${effortWord(log.rpe)}</span>`}
      ${log.by === "coach" && html`<span class="ca-pill"><${Icon} name="users" />En présentiel</span>`}
      ${log.short && html`<span class="ca-pill"><${Icon} name="timer" />${cap(SHORT_SAID)}</span>`}
      ${log.reprise && html`<span class="ca-pill"><${Icon} name="circle-play" />Reprise après ${breakWords(log.reprise.days)}</span>`}
    </div>
    ${prs.length > 0 && html`<p class="small mt8"><${Badge} tone="ok" icon="trophy">${prs.length > 1 ? `${prs.length} records` : "Record"}<//> ${cap(recordsList(prs))}</p>`}
    ${log.note && html`<blockquote class="ca-quote mt8"><p class="pre wrap-any">${log.note}</p></blockquote>`}
    ${onOpen && html`<button type="button" class="ca-link" onClick=${() => { haptic("tap"); onOpen(); }}>${log.by === "coach" ? "Corriger ou retirer" : "Voir les séries"}</button>`}
  </div>`;
}

/** Ligne de la forme du jour. @param {{ icon: string, label: string, tone?: string }} p */
const FormLine = ({ icon, label, tone }) => html`<span class=${`ca-form${tone ? ` ${tone}` : ""}`}><${Icon} name=${icon} /><span>${label}</span></span>`;

/** Ce que l'élève ne partage pas. @param {{ text: string }} p */
export const NotShared = ({ text }) => html`<${Notice} icon="lock">${text}<//>`;

/**
 * Version courte d'une séance (moteur : `discovery`, `short`, `express`), dite pareil dans « Aujourd'hui » et dans la semaine.
 * La durée n'est pas répétée ici : « Aujourd'hui » la donne, calculée par le moteur.
 * @param {{ discovery?: boolean, short?: boolean, express?: boolean }} x
 */
export const shortWords = x => (x.discovery ? "version découverte (1re séance)" : x.short ? SHORT_SAID : x.express ? "version express (reprise en douceur)" : "");

/**
 * Ce qui attend un invité à son arrivée, d'après le moteur (`firstSessionPreview` : même calcul que l'agenda). Version
 * découverte (niveau Essentiel, CB-13) : « Dès que Nadia ouvre l'invitation, sa première séance l'attend en version
 * découverte, plus courte, car Nadia est au niveau Essentiel : Séance A en 20 min au lieu de 40 min (un échauffement,
 * puis 3 exercices). La séance entière viendra la fois suivante. » Aucun chiffre écrit à la main.
 * @param {string} f prénom (ou « ton élève ») @param {import("../../engine/preview.js").FirstSession|null} pv
 * @param {string} [level] niveau en mots (« Essentiel »)
 */
export function waitingLine(f, pv, level = "Essentiel") {
  if (!pv) return `Sa première séance l'attend dès ${queNom(f)} ouvre l'invitation.`;
  const des = `Dès ${queNom(f)} ouvre l'invitation`;
  const dur = pv.minutes ? fmtDuration(pv.minutes) : "";
  if (pv.discovery) {
    const instead = dur && pv.fullMinutes && pv.minutes && pv.fullMinutes > pv.minutes ? ` au lieu de ${fmtDuration(pv.fullMinutes)}` : "";
    return `${des}, sa première séance l'attend en version découverte, plus courte, car ${f} est au niveau ${level} : ${pv.name}${dur ? ` en ${dur}${instead}` : ""} (un échauffement, puis ${plural(pv.exercises, "exercice")}). La séance entière viendra la fois suivante.`;
  }
  return `${des}, sa première séance l'attend : ${pv.name}${dur ? `, ${dur}` : ""}.`;
}

/**
 * Section « Aujourd'hui ». `waiting` : invitation pas encore ouverte, rien n'est prévu avant son arrivée ; on dit ce qui
 * l'attendra (sa première séance, en version découverte pour un élève Essentiel). `onOpen(date, logId)` : ouvrir une séance.
 * @param {{ w: World, client: Client, now: number, waiting?: boolean, onOpen?: (date: string, logId: string) => void }} props
 */
export function TodaySection({ w, client, now, waiting = false, onOpen }) {
  const f = (!client.provisionalName && client.firstName) || tonMot(w);
  if (!waiting) return !farAway(w, client) ? html`<${TodayBody} w=${w} client=${client} now=${now} onOpen=${onOpen} />` : html`<div class="ca-plan">
    <span class="tile neutral" aria-hidden="true"><${Icon} name="smartphone" /></span>
    <div class="grow stack" style="--gap:2px"><span class="strong">Tout se note sur son téléphone</span>
      <span class="small sub">En démo, rien n'en arrive ici : ni séances, ni poids, ni bilans. Demande des nouvelles à ${f} par WhatsApp ou SMS, depuis son fil.</span></div>
  </div>`;
  const pv = firstSessionPreview(w, client.id, now);
  return html`<div class="ca-plan">
    <span class="tile neutral" aria-hidden="true"><${Icon} name="send" /></span>
    <div class="grow stack" style="--gap:2px"><span class="strong">Rien de prévu avant son arrivée</span>
      <span class="small sub">${waitingLine(f, pv, LEVEL_LABEL[client.level] || "Essentiel")}</span></div>
  </div>`;
}

/** @param {{ w: World, client: Client, now: number, onOpen?: (date: string, logId: string) => void }} props */
function TodayBody({ w, client, now, onOpen }) {
  const plan = useMemo(() => todayFor(w, client.id, now), [w, client.id, Math.floor(now / 60000)]);
  const live = sessionInProgress(w, client.id, now);
  const days = coachDaysOf(w, client.id); // seulement ce que l'élève partage (VE-10)
  const date = plan ? plan.date : "";
  const day = days[date] || null;
  const consent = client.consent || /** @type {any} */ ({});
  const first = client.firstName || "Ton élève";
  // Ouverte ce matin et jamais terminée : elle n'est plus « en séance », et elle n'est pas « prévue » non plus (V5C-05).
  const logs = day && Array.isArray(day.sessions) ? day.sessions.filter(l => l && (l.status !== "en_cours" || (!live && (l.sets || []).length > 0))) : [];
  const done = logs.filter(l => (l.sets || []).length || l.status === "faite");
  const series = useMemo(() => (consent.corps !== false && date ? weightSeries(days, date, date) : []), [w, client.id, date]);
  const avg7 = series.length ? series[series.length - 1].avg7 : undefined;
  const nut = plan && plan.nutrition ? coachNutrition(w, client.id, now) : null;
  const habits = Array.isArray(client.habits) ? client.habits : [];
  const showFood = consent.nutrition !== false;

  /** @type {any} */
  let session = null;
  if (live) session = html`<${LiveSession} w=${w} client=${client} now=${now} />`;
  else if (done.length) session = html`<div class="stack" style="--gap:10px">${done.map(l => html`<${DoneRecap} key=${l.id} w=${w} log=${l} client=${client} onOpen=${onOpen && (() => onOpen(date, l.id))} />`)}</div>`;
  else if (plan && plan.kind === "seance") {
    const mode = modeSaid(w, client, plan); // la vraie raison, sans ce que l'élève ne partage pas
    // Ce que voit l'élève, d'après l'agenda (NC-05) : « Première séance prévue demain (Séance C), possible dès
    // aujourd'hui » un jour de repos, « Rattrapage possible aujourd'hui : … », sinon « Prévu aujourd'hui : … ».
    const head = plan.agenda.today.kind === "seance" ? todayTitle(plan.agenda.today, plan.date, plan.agenda.next) : `Prévu aujourd'hui : ${plan.name || "séance"}`;
    session = html`<div class="ca-plan">
      <span class="tile" aria-hidden="true"><${Icon} name="dumbbell" /></span>
      <div class="grow stack" style="--gap:2px">
        <span class="strong wrap-any">${head}</span>
        <span class="small sub">${[plan.minutes ? `environ ${fmtDuration(plan.minutes)}` : "", planWords(plan), shortWords(plan), mode].filter(Boolean).join(" · ")}</span>
      </div>
    </div>`;
  } else if (plan && plan.sick) session = html`<div class="ca-plan"><span class="tile neutral" aria-hidden="true"><${Icon} name="moon" /></span><span class="strong">${first} est malade : repos aujourd'hui.</span></div>`;
  else if (plan) {
    const nx = plan.agenda && plan.agenda.next;
    // Suivi en pause : « Suivi en pause : rien de prévu aujourd'hui » (la date de reprise est dite en haut de la fiche).
    const paused = !!plan.agenda.today.paused;
    session = html`<div class="ca-plan">
      <span class="tile neutral" aria-hidden="true"><${Icon} name=${paused ? "circle-pause" : "moon"} /></span>
      <div class="grow stack" style="--gap:2px"><span class="strong">${paused ? todayTitle(plan.agenda.today, plan.date, nx) : "Repos aujourd'hui"}</span>
        ${nx && html`<span class="small sub">Prochaine séance ${dayWord(nx.date, date)} : ${nx.name}</span>`}</div>
    </div>`;
  }

  // Ce qui n'est pas partagé est dit une fois, en haut de la fiche ; ce qui n'est pas noté tient sur une ligne.
  const formOn = consent.forme !== false, bodyOn = consent.corps !== false, foodOn = showFood && nutritionModeOf(client) !== "aucune";
  const habitsOn = habits.length > 0 && showFood;
  // Ce qui est dit de sa forme, même à moitié, et ce qui ne l'est pas (engine/coach-day.js).
  const form = formOfDay(w, client, now);
  const hasWeight = bodyOn && !!(day && day.weight);
  const hasMeals = foodOn && !!nut && (mealCount(nut) > 0 || (nut.mode === "calories" && !!nut.week && nut.week.days > 0));
  const habitsNoted = habitsOn && !!day && !!day.habits && habits.some(h => /** @type {any} */ (day.habits)[h] !== undefined);
  // Noté pendant une période restée privée : ni « noté », ni « rien noté ». App sur un autre téléphone : on ne sait pas.
  const hid = hiddenToday(w, client, date), away = studentAway(w, client);
  const none = [formOn && !form.said ? "forme" : "", bodyOn && !hasWeight ? "poids" : "", foodOn && !hasMeals ? "repas" : "", habitsOn && !habitsNoted ? "habitudes" : ""].filter(x => x && !hid.has(x));
  const empty = away ? phoneLine(none) : nothingLine(none);

  const formTile = form.lines.length > 0 && html`<div class="card pad flat ca-tile">
    <div class="ca-tile-h"><${Icon} name="battery-medium" /><span>Forme du jour</span></div>
    <div class="stack" style="--gap:6px">${form.lines.map(l => html`<${FormLine} key=${l.key} icon=${l.icon} label=${l.text} tone=${l.tone} />`)}</div>
  </div>`;
  const weightTile = hasWeight && day && day.weight && html`<div class="card pad flat ca-tile">
    <div class="ca-tile-h"><${Icon} name="scale" /><span>Poids</span></div>
    <div class="stack" style="--gap:2px"><span class="mid-num">${fmtKg(day.weight.kg)}</span>
      <span class="xs muted">${`${Number.isFinite(avg7) ? keepUnits(`moyenne 7 jours : ${fmtKg(Math.round(/** @type {number} */ (avg7) * 10) / 10)}`) : `pesée de ${fmtTime(day.weight.at, tzOf(client))}`}${day.weight.by === "coach" ? ", notée par toi" : ""}`}</span></div>
  </div>`;
  // Mesures prises aujourd'hui, par l'élève ou par le coach ; les autres jours sont dans Tendances.
  const tape = bodyOn && day && day.measures ? MEASURES.flatMap(m => { const v = (day.measures || {})[m.id]; return v ? [{ ...m, cm: v.cm }] : []; }) : [];

  return html`<div class="stack" style="--gap:12px">
    ${session}
    ${plan && plan.substitutions.length > 0 && !live && html`<div class="stack" style="--gap:4px">
      ${plan.substitutions.map(s => html`<p key=${s.itemId} class="ca-sub xs"><${Icon} name="repeat" /><span>${asSeenBy(coachSwap(w, client, date, s), client.firstName)}</span></p>`)}
    </div>`}
    ${empty && html`<p class="small muted ca-empty-line"><${Icon} name=${away ? "smartphone" : "clock"} />${empty}</p>`}
    ${formTile && weightTile ? html`<div class="ca-grid2">${formTile}${weightTile}</div>` : formTile || weightTile}
    ${tape.length > 0 && html`<div class="card pad flat ca-tile">
      <div class="ca-tile-h"><${Icon} name="ruler" /><span>Mensurations</span></div>
      <div class="stack" style="--gap:4px">${tape.map(m => html`<div class="between small" key=${m.id}><span>${m.name}</span><span class="tnum strong">${cmTxt(m.cm)}</span></div>`)}</div>
    </div>`}
    ${hasMeals && nut && html`<div class="card pad flat ca-tile">
      <div class="ca-tile-h"><${Icon} name="utensils" /><span>Repas</span></div>
      <${MealsBody} nut=${nut} />
    </div>`}
    ${habitsNoted && html`<div class="card pad flat ca-tile">
      <div class="ca-tile-h"><${Icon} name="circle-check" /><span>Habitudes</span></div>
      <ul class="ca-habits">
        ${habits.map(h => {
          const v = day && day.habits ? day.habits[h] : undefined;
          return html`<li key=${h} class="hstack" style="--gap:8px">
            <${Icon} name=${v === true ? "circle-check" : v === false ? "circle-x" : "circle-dot"} class=${v === true ? "ca-ok" : "ca-dim"} />
            <span class="small grow wrap-any">${h}</span><span class="xs muted">${v === true ? "fait" : v === false ? "pas fait" : "pas noté"}</span>
          </li>`;
        })}
      </ul>
    </div>`}
  </div>`;
}

/** Nombre de repas notés (`meals` : nombre, ou liste dans les anciennes formes). @param {any} nut */
const mealCount = nut => (Array.isArray(nut.list) ? nut.list.length : Array.isArray(nut.meals) ? nut.meals.length : Number.isFinite(nut.meals) ? nut.meals : 0);

/**
 * Repas du jour selon le mode choisi par le coach (K6), d'après le moteur, jamais de cible inventée :
 * « habitudes » sans chiffres ; « calories » total du jour et moyenne 7 jours face à la cible, sans « reste » ni
 * verdict du jour ; « macros » énergie et protéines du jour face à la cible. Poids pas partagé : cible arrondie, « ≈ » le dit.
 * @param {{ nut: any }} props
 */
export function MealsBody({ nut }) {
  const isN = (/** @type {unknown} */ v) => typeof v === "number" && Number.isFinite(v) && v > 0;
  const eaten = nut.eaten || {};
  const n = mealCount(nut);
  const t = nut.target && isN(nut.target.kcal) ? nut.target : null, goal = (/** @type {number} */ v) => `${t && t.about ? "≈\u00a0" : ""}${num(v, 0)}`;
  const meals = html`<span class="xs muted">${n ? `${plural(n, "repas", "repas")} noté${n > 1 ? "s" : ""} aujourd'hui` : "Aucun repas noté aujourd'hui"}</span>`;
  if (nut.mode === "habitudes") return html`<div class="stack" style="--gap:4px">${meals}</div>`;
  if (nut.mode === "calories") {
    const wk = nut.week && isN(nut.week.kcalAvg) ? nut.week : null;
    return html`<div class="stack" style="--gap:8px">
      ${isN(eaten.kcal) && html`<div class="between xs"><span>Aujourd'hui</span><span class="tnum">${num(eaten.kcal, 0)} kcal</span></div>`}
      ${wk && html`<div class="stack" style="--gap:4px"><div class="between xs"><span>Moyenne sur 7 jours</span>
          <span class="tnum">${num(wk.kcalAvg, 0)}${t ? ` / ${goal(t.kcal)}` : ""} kcal</span></div>
        ${t && html`<${ProgressBar} value=${wk.kcalAvg / t.kcal} tone="accent" label="Moyenne de la semaine face à la cible" />`}
        <span class="xs muted">${plural(wk.days, "jour noté", "jours notés")} sur 7</span></div>`}
      ${!t && html`<span class="xs muted">Pas encore de cible chiffrée.</span>`}
      ${meals}
    </div>`;
  }
  if (!t) return html`<div class="stack" style="--gap:4px">${isN(eaten.kcal) ? html`<span class="small tnum">${num(eaten.kcal, 0)} kcal notées aujourd'hui</span>` : null}<span class="xs muted">Pas encore de cible chiffrée.</span>${meals}</div>`;
  const protT = isN(t.protein) ? t.protein : null;
  return html`<div class="stack" style="--gap:8px">
    <div class="stack" style="--gap:4px"><div class="between xs"><span>Énergie</span><span class="tnum">${num(eaten.kcal || 0, 0)} / ${goal(t.kcal)} kcal</span></div>
      <${ProgressBar} value=${(eaten.kcal || 0) / t.kcal} tone=${nut.over > 0 ? "warn" : "accent"} label="Énergie du jour" /></div>
    ${protT && html`<div class="stack" style="--gap:4px"><div class="between xs"><span>Protéines</span><span class="tnum">${num(eaten.protein || 0, 0)} / ${goal(protT)} g</span></div>
      <${ProgressBar} value=${(eaten.protein || 0) / protT} tone="ok" label="Protéines du jour" /></div>`}
    ${meals}
  </div>`;
}

/* ---------------- « Séance faite avec moi » (présentiel) ---------------- */

/** Mot de l'effort ressenti (échelle 1 à 10) : l'échelle unique du moteur, celle que l'élève touche (EN-05). @param {number} v */
export const effortWord = v => effortWordLow(v);

/** Jours passés proposés dans « Séance faite avec moi » (« Autre jour »). */
const LOG_BACK = 14;

/**
 * Séance proposée pour un jour : celle que l'élève y a commencée dans son app, sinon celle prévue ce jour-là, sinon la suivante du
 * programme à cette date (la même règle que `logSessionForClient` sans séance choisie).
 * @param {World} w @param {string} clientId @param {string} date @param {number} now @returns {string}
 */
function plannedSessionId(w, clientId, date, now) {
  const p = programOn(w, clientId, date);
  if (!p || !Array.isArray(p.sessions) || !p.sessions.length) return "";
  const left = leftOn(w, clientId, date, now);
  if (left && (left.log.sets || []).length && p.sessions.some(s => s.id === left.log.sessionId)) return left.log.sessionId;
  // Pas encore notée, même si le suivi s'est arrêté depuis : celle qui était prévue ce jour-là (RC-08).
  const c = clientOf(w, clientId), miss = c && unnotedOpen(w, c, now).find(u => u.date === date);
  if (miss && p.sessions.some(s => s.id === miss.sessionId)) return miss.sessionId;
  const ag = agendaFor(w, clientId, now);
  const d = ag ? ag.days.find(x => x.date === date && x.sessionId && x.status !== "faite") : null;
  if (d && d.sessionId && p.sessions.some(s => s.id === d.sessionId)) return d.sessionId;
  const plan = planOn(w, clientId, date, now);
  const id = plan && (plan.log ? "" : plan.sessionId) || (plan && plan.agenda.next && plan.agenda.next.sessionId) || "";
  return p.sessions.some(s => s.id === id) ? id : p.sessions[0].id;
}

/**
 * Les jours où une séance avec le coach peut encore se noter : aujourd'hui et les deux semaines d'avant, jamais avant
 * l'arrivée de l'élève ; plus loin, celles d'avant une pause, la fin du suivi ou un nouveau programme qui attendent encore une
 * réponse (RC-08) ;
 * `extra` : le jour d'une carte de la file, même plus ancien. Chacun dit où il en est (`absent` : prévue avec le coach, rien de
 * noté ; `left` : commencée par l'élève et pas terminée, elle se note encore, V5C-05 ; `logs` : ce qui empêche d'en noter une).
 * @param {World} w @param {Client} client @param {number} now @param {string} [extra]
 * @returns {{ date: string, logs: SessionLog[], planned: string, absent: boolean, left?: boolean }[]} du plus récent au plus ancien
 */
export function loggableDays(w, client, now, extra) {
  const today = todayOf(client, now), ag = agendaFor(w, client.id, now);
  const joined = client.invite && Number.isFinite(client.invite.joinedAt) ? todayOf(client, /** @type {number} */ (client.invite.joinedAt)) : "";
  const from = [addDays(today, -LOG_BACK), client.since || "", joined].sort().pop() || today;
  const keys = [];
  for (let d = today; d >= from; d = addDays(d, -1)) keys.push(d);
  if (!keys.length) keys.push(today);
  const end = keys[keys.length - 1], off = pausesOf(client, daysOf(w, client.id), today), prog = programFor(w, client.id);
  const waits = unnotedOpen(w, client, now), miss = new Map(waits.filter(u => client.status === "termine" || off.some(p => p.to === null || p.to > u.date) || programOn(w, client.id, u.date) !== prog).map(u => [u.date, u.name]));
  keys.push(...[...new Set([...miss.keys(), ...(extra ? [extra] : [])])].filter(k => k < end).sort().reverse());
  // Aujourd'hui arrêté (malade, douleur forte) : l'agenda dit repos, le coach peut quand même avoir donné la séance prévue.
  const here = todayUnnoted(w, client, now);
  if (here) miss.set(today, here.name);
  return keys.map(date => {
    const d = ag ? ag.days.find(x => x.date === date) : null, left = leftOn(w, client.id, date, now);
    if (left) return { date, logs: [], planned: left.log.name || "Séance", absent: date < today && waits.some(u => u.date === date), left: (left.log.sets || []).length > 0 || left.live };
    return { date, logs: notedOn(w, client.id, date), planned: miss.get(date) || (d && d.kind === "seance" && d.status !== "faite" ? d.name || "Séance" : ""), absent: date < today && (miss.has(date) || !!(d && d.absent)) };
  });
}
/**
 * Jour de la dernière séance prévue avec le coach et restée sans rien de noté (« » : aucune). Après un passage à distance, la
 * feuille s'ouvre sur elle : aujourd'hui, l'élève s'entraîne seul. @param {World} w @param {Client} client @param {number} now
 */
export const lastUnnoted = (w, client, now) => (loggableDays(w, client, now).find(d => d.absent && !d.logs.length) || { date: "" }).date;

/**
 * Feuille « Séance faite avec moi » : le jour (aujourd'hui, hier, ou un autre des deux dernières semaines : une séance
 * oubliée se note pour son jour), la séance prévue ce jour-là, cochée telle quelle ; le coach ajuste séries, répétitions,
 * charges et effort, puis note (forfait décompté ou paiement à la séance, comme le dit la feuille). Jour déjà noté : la
 * feuille le dit tout de suite et ouvre la séance, au lieu de proposer une séance neuve pour la refuser ensuite (C17).
 * Jour arrêté depuis (douleur forte, signe grave, malade) : la séance d'avant, avec tous ses exercices (VC-04, noted-plan.js).
 * Commencée par l'élève dans son app et pas terminée : ce qui y est noté se lit, le coach coche la suite (V5C-05, log-left.js) ; en
 * séance en ce moment, la feuille le demande d'abord (`taken`).
 * Changer de jour garde la séance choisie et ses réglages (RC-05, log-edits.js) ; ce qui ne peut pas suivre est dit, et gardé.
 * @param {{ w: World, clientId: string, date?: string, now: number, onClose: () => void, onDone?: () => void, onWrite?: () => void }} props
 */
export function LogSessionSheet({ w: live, clientId, date, now, onClose, onDone, onWrite }) {
  const toast = useToast();
  const confirm = useConfirm();
  // Une fois la séance notée, la feuille garde ce qu'elle montrait le temps d'absorber un second toucher.
  const [kept, setKept] = useState(/** @type {World|null} */ (null));
  const w = kept || live, closing = !!kept;
  const client = clientOf(w, clientId);
  const tz = client ? tzOf(client) : "Europe/Paris";
  const today = client ? todayOf(client, now) : "";
  const asked = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : today;
  const days = useMemo(() => (client ? loggableDays(w, client, now, asked) : []), [w, clientId, today]);
  const [day, setDay] = useState(asked);
  const [wanted, setWanted] = useState(/** @type {import("./log-edits.js").Wanted|null} */ (null));
  const [edits, setEdits] = useState(/** @type {import("./log-edits.js").LogEdits} */ ({}));
  const [seen, setSeen] = useState(false), [taken, setTaken] = useState(""), hold = useHold(taken, { atMount: false });
  const programs = programsOn(w, clientId, day), program = programs[0]; // celui de ce jour-là ; un autre l'a remplacé depuis : au choix (V5C-01)
  const all = programs.flatMap((p, i) => (p.sessions || []).filter(s => !programs.slice(0, i).some(q => q.sessions.some(x => x.id === s.id))));
  const plannedId = useMemo(() => plannedSessionId(w, clientId, day, now), [clientId, day]);
  const sid = sessionShown(all.map(s => s.id), wanted, plannedId);
  const said = useMemo(() => (sid ? notedLines(w, clientId, day, now, sid) : null), [sid, clientId, day]);
  /** Par séance : les exercices remplacés dont le coach dit que c'est celui du programme qui a été fait (VC-04). */
  const [real, setReal] = useState(/** @type {Record<string, string[]>} */ ({}));
  const left = client ? leftOn(w, clientId, day, now) : null, hers = left && left.log.sessionId === sid ? left.log : null; // la sienne, celle qu'on note
  const items = itemsOf(restOf(said ? said.lines : [], hers), real[sid]);
  const asPlanned = /** @type {Record<string, import("./sets-rows.js").RowDraft>} */ (Object.fromEntries(items.map(it => [it.itemId, { on: it.planned && !hurtIn(hers), sets: it.sets.map(s => draftOf(s)) }])));
  const rows = rowsOf(items, asPlanned, edits, sid);
  const [open, setOpen] = useState(/** @type {string|null} */ (null));
  const [rpe, setRpe] = useState(/** @type {number|null} */ (null));
  if (!client || !program) return null;
  /** Une ligne réglée par le coach : cette séance est la sienne, même s'il change de jour. @param {string} id @param {import("./sets-rows.js").RowDraft} r */
  const setRow = (id, r) => {
    const it = items.find(x => x.itemId === id);
    if (!it || closing) return;
    setEdits(e => withEdit(e, sid, it, asPlanned[id], r));
    setWanted({ sid, day });
  };
  /** Remplacé ce jour-là : c'est l'autre exercice qui a été fait. Les chiffres réglés pour l'un ne vont pas à l'autre. @param {string} id */
  const swap = id => {
    const it = items.find(x => x.itemId === id);
    if (!it || closing) return;
    setEdits(e => withEdit(e, sid, it, asPlanned[id], asPlanned[id]));
    setReal(o => { const l = o[sid] || []; return { ...o, [sid]: l.includes(id) ? l.filter(x => x !== id) : [...l, id] }; });
    setWanted({ sid, day });
  };
  const effect = leftCostText(client, day, left && left.log); // ce que coûte cette séance, absence déjà comptée comprise
  const first = shownName(w, client) || "ton élève"; // deux élèves au même prénom : l'initiale du nom
  const here = days.find(d => d.date === day) || { logs: notedOn(w, clientId, day), planned: "" };
  const noted = left ? null : here.logs[0] || null, did = !!hers && (hers.sets || []).length > 0; // `did` : l'élève y a déjà noté des séries
  const own = Object.keys(edits).length > 0 || Object.values(real).some(l => l.length > 0); // des réglages pas encore notés
  // S'il en attend pour un autre jour, la séance relue (ou retirée) rend la feuille, sans rien perdre.
  if (seen && noted) return html`<${SessionSheet} w=${w} clientId=${clientId} date=${day} logId=${noted.id} now=${now} onClose=${own ? () => setSeen(false) : onDone || onClose} onWrite=${onWrite} />`;
  /** @param {string} d */
  const pickDay = d => { if (!closing) setDay(d); };
  const yesterday = days[1] && days[1].date === addDays(today, -1) ? days[1] : null;
  const older = days.filter(d => d.date !== today && d !== yesterday);
  // « Autre jour » commence par la dernière séance prévue et pas notée.
  const firstOlder = older.find(d => d.planned && !d.logs.length) || older[0];
  const chosen = items.filter(it => rows[it.itemId] && rows[it.itemId].on && rows[it.itemId].sets.length);
  const when = dayWords(day, today), stopped = said && !(did && hurtIn(hers)) ? stopWords(said, first, day === today) : "";
  const followed = keptWords({ day, sid, planned: here.planned && sid !== plannedId ? here.planned : "", wanted, edits, items, name: (all.find(s => s.id === sid) || { name: "" }).name });
  /** Croix, fond, retour : ces réglages ne se perdent pas d'un geste de travers. « Annuler » ferme tout de suite. */
  const leave = async () => {
    if (closing) return;
    if (own && !(await confirm({ title: "Fermer sans noter la séance ?", text: "Ce que tu viens de régler sera perdu.", confirmLabel: "Fermer", cancelLabel: "Continuer" }))) return;
    onClose();
  };

  const save = async () => {
    if (closing) return;
    // Un chiffre étonnant (140 kg au lieu de 14) : la même question que dans la séance de l'élève, avant qu'il devienne un
    // record et la charge de la prochaine fois.
    /** @type {Set<string>} */
    const said = new Set();
    for (let odd = oddRow(items, rows, said); odd; odd = oddRow(items, rows, said)) {
      if (!(await confirm({ title: odd.title, text: odd.text, confirmLabel: "Oui, c'est bien ça", cancelLabel: "Corriger" }))) { setOpen(odd.item.itemId); return; }
      said.add(odd.key);
    }
    const t = Date.now();
    /** @type {any} */
    const args = { clientId, sessionId: sid, ...(rpe === null ? {} : { rpe }), sets: setsDone(items, rows) };
    if (day !== today) args.date = day;
    const token = store.update(`Séance en présentiel ${deNom(first)}`, x => logSessionForClient(x, args, t));
    if (!token) { toast(endDot(`Rien n'a été noté : une séance est déjà notée ${when} pour ${first}`), { tone: "danger" }); return; }
    haptic("success");
    setKept(live);
    setTimeout(() => {
      if (onDone) onDone(); else onClose();
      toast(endDot(`Séance notée pour ${first}${day === today ? "" : `, ${when}`}${effect ? ` · ${effect.replace(/\.$/, "")}` : ""}`), { tone: "ok", undo: () => store.revert(token) });
    }, TAP_GUARD_MS);
  };

  const which = day === today ? "auj" : yesterday && day === yesterday.date ? "hier" : "autre";
  const dayPicker = days.length > 1 && html`<div class="stack ca-log-day" style="--gap:8px">
    <${Segmented} label="Jour de la séance" value=${which} onChange=${(/** @type {string} */ v) => pickDay(v === "auj" ? today : v === "hier" && yesterday ? yesterday.date : firstOlder.date)}
      options=${[{ value: "auj", label: "Aujourd'hui" }, ...(yesterday ? [{ value: "hier", label: "Hier" }] : []), ...(older.length ? [{ value: "autre", label: "Autre jour" }] : [])]} />
    ${which === "autre" && html`<${Select} label="Autre jour" value=${day} onChange=${pickDay}
      options=${older.map(d => ({ value: d.date, label: `${cap(fmtShort(d.date))}${d.logs.length ? " · déjà notée" : d.left ? " · pas terminée" : d.planned ? " · à noter" : ""}` }))} />`}
  </div>`;

  if (noted) {
    const busy = noted.status === "en_cours", mine = noted.by === "coach";
    /** @param {() => void} say */
    const finish = say => { setKept(live); setTimeout(() => { (onDone || onClose)(); say(); }, TAP_GUARD_MS); };
    return html`<${Sheet} open=${true} onClose=${leave} title="Séance faite avec moi"
        footer=${html`<${Button} kind="secondary" onClick=${leave}>Fermer<//><${Button} kind="primary" icon="eye" onClick=${() => { haptic("tap"); setSeen(true); }}>Voir la séance<//>`}>
      <div class="stack ca-scope ca-log" style="--gap:14px">
        ${dayPicker}
        <${Notice} tone=${busy ? "info" : "ok"} icon=${busy ? "dumbbell" : "circle-check"} title=${busy ? `${first} est en séance` : `${noted.name || "Séance"}, déjà notée ${when}`}>
          ${busy ? "La séance en cours se note toute seule, dans son app."
            : `${mine ? "Tu l'as notée" : `${first} l'a faite dans son app`}${!mine && noted.endedAt && day === today ? ` (fin à ${fmtTime(noted.endedAt, tz)})` : ""}. Une seule séance par jour : ouvre-la pour la ${mine ? "corriger ou la retirer" : "revoir"}, ou choisis un autre jour${own ? " : tes réglages y sont gardés" : ""}.`}
        <//>
        <${SessionMoney} client=${client} date=${day} log=${noted} now=${now} done=${closing} finish=${finish} />
      </div>
    <//>`;
  }
  // En séance en ce moment : la noter la termine aussi dans son app, le coach le dit d'abord. Le second toucher ne note rien (`hold`).
  if (left && left.live && taken !== left.log.id) return html`<${Sheet} open=${true} onClose=${leave} title="Séance faite avec moi"
      footer=${html`<${Button} kind="secondary" onClick=${leave}>Fermer<//><${Button} kind="primary" icon="users" onClick=${() => { haptic("tap"); setTaken(left.log.id); }}>La noter faite avec moi<//>`}>
    <div class="stack ca-scope ca-log" style="--gap:14px">
      ${dayPicker}
      <${LeftLive} w=${w} client=${client} log=${left.log} first=${first} />
      ${(left.log.sets || []).length > 0 && html`<${LeftDone} w=${w} clientId=${clientId} log=${left.log} first=${first} />`}
    </div>
  <//>`;

  return html`<${Sheet} open=${true} onClose=${leave} title="Séance faite avec moi"
      footer=${html`<${Button} kind="secondary" disabled=${closing} onClick=${onClose}>Annuler<//><${Button} kind="primary" icon="check" disabled=${closing || hold.held || (items.length > 0 && !chosen.length && !did)} onClick=${save}>Noter la séance<//>`}>
    <div class="stack ca-scope ca-log" style="--gap:14px">
      <p class="small sub" style="margin:0">${first}, ${when}${day !== today && diffDays(day, today) < 7 ? ` (${fmtShort(day)})` : ""}. Coche ce qui a été fait, ajuste si besoin.</p>
      ${dayPicker}
      ${all.length > 1 && programs.map((p, i) => html`<div class="stack" key=${p.id} style="--gap:6px">
        ${programs.length > 1 && html`<p class="xs muted wrap-any" style="margin:0">${i ? `Ou avec « ${p.name} »` : `« ${p.name} »`}</p>`}
        <${Chips} label=${programs.length > 1 ? `Séance, ${p.name}` : "Séance"}>
          ${all.filter(se => p.sessions.includes(se)).map(se => html`<${Chip} key=${se.id} pressed=${se.id === sid} onClick=${() => { if (!closing) setWanted({ sid: se.id, day }); }}>${se.name}<//>`)}
        <//>
      </div>`)}
      ${followed && html`<p class="small sub" style="margin:0" role="status"><${Icon} name="info" class="ca-inline" />${followed}</p>`}
      ${stopped && html`<${Notice} icon="info">${stopped}<//>`}
      ${left && html`<${LeftNote} left=${left} first=${first} other=${!hers} rest=${items.length > 0} />`}
      ${did && hers && html`<${LeftDone} w=${w} clientId=${clientId} log=${hers} first=${first} />`}
      ${!items.length ? !did && html`<${Notice} icon="dumbbell">Rien à cocher dans cette séance : elle se note en entier.<//>`
        : html`<${SetRows} key=${sid} items=${items} rows=${rows} disabled=${closing} open=${open} onOpen=${setOpen} onRow=${setRow} onSwap=${swap} today=${day === today} />`}
      <${EffortField} value=${rpe} onChange=${setRpe} disabled=${closing} />
      ${effect && html`<p class="xs muted" style="margin:0"><${Icon} name="wallet" class="ca-inline" />${effect}</p>`}
    </div>
  <//>`;
}

/**
 * Statut d'un jour d'agenda en mots + icône + ton. Rythme libre (`mode` « souple ») : une séance à venir est
 * « Suggérée », pas « Prévue » (l'élève choisit ses jours ; même mot que chez l'élève, `plannedWord`). La version
 * courte (découverte, express) se lit sous le nom de la séance (`shortWords`), pas dans le statut.
 * @param {import("../../engine/agenda.js").AgendaDay} d @param {string} [mode] rythme de l'agenda
 * @param {boolean} [known] séance en présentiel : le coach a dit que l'élève manquait (`absenceKnown`) ; sinon « Pas notée »
 */
export function dayStatus(d, mode, known = false) {
  if (d.inProgress) return { word: "En cours", icon: "dumbbell", tone: "info" };
  if (d.sick) return { word: d.stop === "douleur" ? "Douleur forte" : d.stop ? "Signe grave" : "Malade", icon: d.stop ? "shield-alert" : "moon", tone: "neutral" };
  // Les mêmes mots que chez l'élève : quittée sans être terminée, « Pas finie » ; arrêtée en route, « Arrêtée ». Jamais « Faite » (ELV-09).
  if (d.status === "faite" && (d.unfinished || d.abandoned)) return { word: d.unfinished ? "Pas finie" : "Arrêtée", icon: "circle-pause", tone: "neutral" };
  if (d.status === "faite") return { word: d.by === "coach" ? "Faite (présentiel)" : "Faite", icon: "circle-check", tone: "ok" };
  // Pause du suivi : rien n'était prévu (src/engine/pause.js).
  if (d.paused) return { word: "En pause", icon: "circle-pause", tone: "neutral" };
  // Avant la toute première séance : rien n'était commencé, rien de manqué (l'élève y voit « Repos », EN-14).
  if (d.before && d.status === "manquee") return { word: "Avant la 1re séance", icon: "circle-dot", tone: "neutral" };
  if (d.cancelled) return { word: "Pas eu lieu", icon: "calendar-x", tone: "neutral" };
  if (d.absent && !known) return { word: "Pas notée", icon: "circle-help", tone: "neutral" };
  if (d.status === "manquee") return { word: "Manquée", icon: "circle-x", tone: "danger" };
  if (d.status === "aujourdhui") return { word: "Aujourd'hui", icon: "circle-dot", tone: "accent" };
  if (d.status === "prevue") return { word: d.optional ? "Rattrapage possible" : plannedWord(mode), icon: "calendar", tone: "neutral" };
  // Personne ne l'avait déplacée : l'élève l'a faite un autre jour de la même semaine (C15).
  if (d.movedTo && d.madeUp) return { word: d.movedTo > d.date ? "Faite plus tard" : "Faite en avance", icon: "circle-check", tone: "ok" };
  if (d.movedTo) return { word: "Déplacée", icon: "calendar-clock", tone: "neutral" };
  return { word: "Repos", icon: "moon", tone: "neutral" };
}

/**
 * Séance en présentiel ce jour-là : la règle commune du moteur (`inPersonOn`) ; une séance déplacée garde le présentiel
 * de son jour d'origine. La même que la feuille de déplacement (`moveOptions(…).inPerson`) et que l'agenda ; vérifiée
 * contre `moveOptions` dans les tests.
 * @param {Client} client @param {import("../../engine/agenda.js").AgendaDay} d
 */
export function inPersonOf(client, d) {
  if (!client || d.kind !== "seance") return false;
  return inPersonOn(client, d.date, d.movedFrom || null);
}

/**
 * Pastilles de la semaine (lundi → dimanche) : celles des jours affichés (`days`, la semaine en cours par défaut ; « La
 * suivante » : la semaine prochaine, sans « aujourd'hui »). Rythme libre : contour en tirets, « suggérée ».
 * `known` : jours dont le coach a dit que l'élève manquait (`absenceKnown`) ; les autres séances en présentiel sans rien
 * de noté sont « pas notées », jamais « manquées ».
 * @param {{ ag: import("../../engine/agenda.js").Agenda, days?: import("../../engine/agenda.js").AgendaDay[], label?: string, known?: (date: string) => boolean }} p
 */
export function WeekStrip({ ag, days, label, known }) {
  const souple = !!ag.schedule && ag.schedule.mode === "souple";
  const dots = (days || ag.week).map(d => {
    /** @type {'faite'|'pasfinie'|'arretee'|'manquee'|'pasnotee'|'prevue'|'suggeree'|'repos'|'aujourdhui'} */
    let status = d.date === ag.date && d.status !== "faite" && d.status !== "manquee" ? "aujourdhui" : d.status === "faite" || d.status === "manquee" || d.status === "prevue" ? d.status : d.kind === "seance" ? "prevue" : "repos";
    if (status === "faite" && !d.inProgress && (d.unfinished || d.abandoned)) status = d.unfinished ? "pasfinie" : "arretee";
    // Avant la toute première séance : rien de manqué (comme chez l'élève).
    if (status === "manquee" && d.before) status = "repos";
    if (status === "manquee" && d.absent && !(known && known(d.date))) status = "pasnotee";
    if (status === "prevue" && souple && !d.optional) status = "suggeree";
    return { date: d.date, label: dayShort(weekday(d.date)).slice(0, 1).toUpperCase(), title: fmtShort(d.date), status };
  });
  return html`<${WeekDots} days=${dots} label=${label} />`;
}

/**
 * La phrase sous la semaine : ce que le coach peut en faire, seulement quand elle a un objet. Jours fixes avec une
 * séance à déplacer : « Un empêchement ? … » ; rythme libre : l'élève choisit ses jours, rien à déplacer ; suivi en pause
 * ou terminé : rien n'est prévu. Sinon (rien à déplacer cette semaine) : rien.
 * @param {Client} client @param {import("../../engine/agenda.js").Agenda} ag @param {boolean} movable @param {string} [who] sans prénom connu : le mot du coach (`tonMot`)
 * @returns {{ kind: 'move'|'libre'|'pause'|'fin', text: string }|null}
 */
export function weekNote(client, ag, movable, who = "ton élève") {
  const f = (!client.provisionalName && client.firstName) || who;
  if (client.status === "en_pause") return { kind: "pause", text: "Suivi en pause : rien n'est prévu d'ici la reprise, rien à déplacer." };
  if (client.status === "termine") return { kind: "fin", text: "Suivi terminé : plus rien n'est prévu." };
  if (ag.schedule.mode === "souple") {
    const per = ag.schedule.perWeek || 0;
    return { kind: "libre", text: `Rythme libre : ${f} choisit ses jours${per > 0 ? ` (${plural(per, "séance")} par semaine)` : ""}, rien à déplacer.` };
  }
  // Texte lu par un lecteur d'écran ; à l'écran, l'icône du bouton remplace « Déplacer ».
  return movable ? { kind: "move", text: "Un empêchement ? Touche « Déplacer » pour changer une séance de jour." } : null;
}

const DEC_ICON = { seance_decalee: "calendar-clock", seance_sautee: "calendar-x", rattrapage_propose: "calendar-check", seance_retiree: "calendar-x",
  seance_express: "zap", exercice_remplace: "repeat", exercice_retire: "minus", journee_recalculee: "utensils", hausse_charge: "trending-up",
  baisse_charge: "trending-down", calories: "utensils", semaine_allegee: "battery-medium", volume: "layers", bilan_prepare: "clipboard-list" };
/** Icône d'un type de décision. @param {string} kind */
export const decIcon = kind => /** @type {any} */ (DEC_ICON)[kind] || "sliders-horizontal";

/**
 * Section « Semaine » : agenda lundi → dimanche, reçus des décisions (annulables), et toutes les séances passées. Une séance
 * faite s'ouvre (`onOpen(date, logId)`) : lire ses séries, corriger ou retirer celle que le coach a notée (C17).
 * @param {{ w: World, client: Client, now: number, onOpen?: (date: string, logId: string) => void }} props
 */
export function WeekSection({ w, client, now, onOpen }) {
  const toast = useToast();
  const [later, setLater] = useState(false);
  const [moving, setMoving] = useState(/** @type {string|null} */ (null));
  const ag = useMemo(() => agendaFor(w, client.id, now), [w, client.id, Math.floor(now / 60000)]);
  const receipts = useMemo(() => receiptsFor(w, client.id, now, { by: "coach" }), [w, client.id, Math.floor(now / 60000)]);
  const past = onOpen && html`<${PastSessions} w=${w} client=${client} now=${now} onOpen=${onOpen} />`;
  if (!ag) return html`<div class="stack" style="--gap:14px"><${Empty} icon="calendar" title="Pas de semaine prévue" text="Assigne un programme pour voir son agenda." />${past}</div>`;
  /** @param {import("../../lib/types.js").Decision} d */
  const undo = d => {
    const t = Date.now();
    const token = store.update(`Annuler : ${decisionTitle(d)}`, x => undoDecision(x, { decisionId: d.id, by: "coach" }, t));
    if (!token) { toast("Cette décision ne peut plus être annulée.", { tone: "danger" }); return; }
    haptic("success");
    toast("Décision annulée : l'agenda est revenu comme avant.", { tone: "ok", undo: () => store.revert(token) });
  };
  // Semaine prochaine (lundi → dimanche suivants) : pour déplacer une séance qui vient après dimanche.
  const nextWeek = ag.days.filter(d => d.date > ag.week[6].date).slice(0, 7);
  const fixed = ag.schedule.mode === "fixe";
  const isLater = fixed && later && nextWeek.length > 0;
  const shown = isLater ? nextWeek : ag.week;
  const rows = shown.map(d => ({ d,
    canMove: fixed && d.kind === "seance" && (d.status === "prevue" || d.status === "aujourdhui") && !d.optional && !d.inProgress
      && !!moveOptions(w, client.id, d.date, now, "coach") }));
  // La phrase sous la semaine n'apparaît que si elle a un objet (une séance à déplacer, un rythme libre, une pause).
  const note = weekNote(client, ag, rows.some(r => r.canMove), tonMot(w));
  return html`<div class="stack" style="--gap:14px">
    <${WeekStrip} ag=${ag} days=${shown} label=${isLater ? "Semaine prochaine" : "Semaine"} known=${(/** @type {string} */ k) => absenceKnown(w, client.id, k)} />
    ${fixed && nextWeek.length > 0 && html`<${Segmented} label="Semaine affichée" value=${isLater} onChange=${(/** @type {boolean} */ v) => { haptic("tick"); setLater(v); }}
      options=${[{ value: false, label: "Cette semaine" }, { value: true, label: "La suivante" }]} />`}
    <ul class="list ca-agenda" aria-label=${isLater ? "Agenda de la semaine prochaine" : "Agenda de la semaine"}>
      ${rows.map(({ d, canMove }) => {
        // Aujourd'hui, jour de repos où la toute première séance est possible (NC-05) : comme chez l'élève.
        const st = d.date === ag.date && ag.today.first && d.kind !== "seance" ? { word: "1re séance possible", icon: "calendar", tone: "neutral" }
          : dayStatus(d.date === ag.date && d.status === "prevue" ? { ...d, status: "aujourdhui" } : d, ag.schedule.mode, absenceKnown(w, client.id, d.date));
        // Jour quitté : le nom de la séance partie (en gris) et « à jeudi » ; jour d'arrivée : « de lundi ».
        const gone = d.kind !== "seance" && d.movedTo ? ag.days.find(x => x.date === d.movedTo) : null;
        const what = d.kind === "seance" || d.cancelled ? d.name || "Séance" : d.movedTo ? (gone && gone.name) || "Séance" : "";
        const moved = d.movedFrom ? deJour(d.movedFrom, ag.date) : d.movedTo ? aJour(d.movedTo, ag.date) : "";
        const short = d.kind === "seance" && d.status !== "faite" ? shortWords(d) : "";
        // Hybride : le samedi au club se voit dans la semaine (même règle que la feuille de déplacement).
        const inPerson = client.format === "hybride" && d.kind === "seance" && (d.status === "prevue" || d.status === "aujourdhui") && inPersonOf(client, d);
        const view = onOpen && d.logId && !d.inProgress ? () => { haptic("tap"); onOpen(d.date, /** @type {string} */ (d.logId)); } : null;
        // Le nom ne se coupe jamais : sur un écran étroit, les étiquettes passent à la ligne sous le nom.
        return html`<li key=${d.date} class=${`row ca-day${d.date === ag.date ? " today" : ""}${view ? " tap" : ""}`} onClick=${view || undefined}>
          <span class="ca-dayname"><span class="strong">${dayShort(weekday(d.date))}</span><span class="xs muted tnum">${fmtShort(d.date).split(" ").slice(1).join(" ")}</span></span>
          <span class="ca-day-main">
            <span class="stack ca-day-what" style="--gap:0">
              ${what && html`<span class=${`small ca-day-name${d.movedTo || d.cancelled ? " muted" : ""}`}>${what}${d.catchup ? " · rattrapage" : ""}</span>`}
              ${moved && html`<span class="xs muted ca-moved"><${Icon} name="calendar-clock" /><span><span class="sr-only">Déplacée </span>${moved}</span></span>`}
              ${short && html`<span class="xs muted ca-short">${short}</span>`}
            </span>
            <span class="ca-day-tags">
              ${inPerson && html`<${Badge} tone="info" icon="users">Présentiel<//>`}
              <${Status} tone=${st.tone} icon=${st.icon} label=${st.word} />
            </span>
          </span>
          ${canMove && html`<button type="button" class="btn ghost ca-tap ca-move" title="Déplacer"
              aria-label=${`Déplacer ${d.name || "la séance"} ${deJour(d.date, ag.date)}`}
              onClick=${() => { haptic("tick"); setMoving(d.date); }}><${Icon} name="calendar-clock" /></button>`}
          ${view && html`<button type="button" class="btn ghost ca-tap ca-move" title="Ouvrir la séance" aria-label=${`Ouvrir ${d.name || "la séance"} ${deJour(d.date, ag.date)}`}
              onClick=${(/** @type {Event} */ e) => { e.stopPropagation(); view(); }}><${Icon} name="chevron-right" /></button>`}
        </li>`;
      })}
    </ul>
    ${note && html`<p class="xs muted ca-week-note">${note.kind === "move"
      ? html`${"Un empêchement ? Touche "}<${Icon} name="calendar-clock" class="ca-inline" /><span class="sr-only">« Déplacer »</span>${" pour changer une séance de jour."}`
      : note.text}</p>`}
    ${receipts.length > 0 && html`<div class="stack" style="--gap:8px">
      <h3 class="ca-h4">Ce que l'app a ajusté (7 jours)</h3>
      <ul class="list plain">
        ${receipts.map(r => html`<li key=${r.decision.id} class=${`row ca-receipt${r.decision.status === "annulee" ? " off" : ""}`}>
          <span class=${`tile ${r.decision.status === "annulee" ? "neutral" : ""}`} aria-hidden="true"><${Icon} name=${decIcon(r.decision.kind)} /></span>
          <span class="grow stack" style="--gap:2px">
            <span class="title ca-dec-title">${decisionTitle(r.decision)}</span>
            <span class="subline wrap-any">${asSeenBy(r.text, client.firstName)}</span>
            <span class="xs muted">${r.decision.rule ? `${r.decision.rule} · ` : ""}${fmtAgo(r.decision.at, now)}</span>
            ${(r.canUndo || r.decision.status === "annulee") && html`<span class="ca-decrow-foot">
              ${r.decision.status === "annulee" ? html`<${Status} tone="neutral" icon="undo-2" label="Annulée" />` : html`<span></span>`}
              ${r.canUndo && html`<button type="button" class="btn ghost ca-tap ca-undo" onClick=${() => undo(r.decision)}
                aria-label=${`Annuler : ${decisionTitle(r.decision)}`}><${Icon} name="undo-2" />Annuler</button>`}
            </span>`}
          </span>
        </li>`)}
      </ul>
    </div>`}
    ${past}
    ${moving && html`<${MoveSheet} w=${w} clientId=${client.id} from=${moving} now=${now} by="coach" onClose=${() => setMoving(null)} />`}
  </div>`;
}
