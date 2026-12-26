// @ts-check
/* Progrès (`…/progres`) : une phrase forte et vraie (progress-said.js), puis trois lignes, chacune ouvre sa page : « Mes records »
   (`progres/records` : records et charges par exercice), « Poids et photos » (`progres/poids` : poids, tendance sur 7 jours sans
   jugement, mensurations, photos privées), « Ma régularité » (`progres/regularite` : semaine par semaine depuis l'arrivée).
   Pas de courbe avant 3 séances ; en Essentiel, des mots simples (« 10 répétitions à 20 kg », EQ-28) : les mots du glossaire
   « Les mots du sport », jamais « passage » ni « mouvements » (NE-14). */
import { html, useState, useMemo } from "../../lib/html.js";
import { useWorld, useNow } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { plural, num, kg as fmtKg, signed, cap } from "../../lib/format.js";
import { fmtDayRel, fmtDM, fmtShort, addDays, diffDays, mondayOf, isKey } from "../../lib/dates.js";
import * as E from "../../engine/index.js";
import { MeButton } from "./me-button.js";
import { WeighCard, weighPlace, weighShown } from "./today-parts.js";
import { getExercise } from "../../domain/exercises.js";
import { fmtSec } from "../../domain/program.js";
import { NB } from "./settings-words.js";
import { Badge, Card, Chip, Empty, List, PageHead, Button, Row, Select, TopBar } from "../../ui/components.js";
import { BarChart, LineChart } from "../../ui/charts.js";
import { Icon } from "../../ui/icons.js";
import { Ring } from "../../ui/ring.js";
import { LoadChart } from "./progress-chart.js";
import { WeighFix } from "./past-day.js";
import { PhotosSection } from "./progress-photos.js";
import { setText } from "./session-plan.js";
import { LossNote, lossOf } from "./weight-care.js";
import { HideWeightLink, hiddenText } from "./weight-hide.js";
import { MyMeasures, measuresOffered } from "./my-measures.js";
import { useShowPart } from "./show-part.js";
import { progressSaid } from "./progress-said.js";
import { ELAN, ElanPage, MiniBars } from "./elan.js";
import { MuscleCard } from "../shared/muscle-card.js";

/** @typedef {import("../../lib/types.js").Client} Client */

/** Nom lisible d'un exercice. @param {string} id */
const nameOf = id => getExercise(id)?.name || id;

/**
 * Une série dite simplement (niveau Essentiel, EQ-28) : « 10 répétitions à 20 kg », « 12 répétitions » ; le reste
 * (durée, distance, « Fait ») comme partout.
 * @param {{reps?:number, kg?:number, sec?:number, m?:number}} s
 */
export function plainSet(s) {
  if (s && typeof s.reps === "number" && Number.isFinite(s.reps) && s.reps > 0) {
    const n = `${s.reps} ${s.reps > 1 ? "répétitions" : "répétition"}`;
    return typeof s.kg === "number" && s.kg > 0 ? `${n} à ${fmtKg(s.kg)}` : n;
  }
  return setText(/** @type {any} */ (s));
}

/** Séances qu'il faut pour tracer une courbe (avant : les chiffres seuls). */
export const CURVE_MIN = 3;
/** « Ma régularité » vient après deux semaines : le jour de l'arrivée, « 1 séance sur 2 » ne dit rien et se lit comme une note (EL1-29). */
const REGULAR_FROM = 14;

/**
 * Jour d'arrivée de l'élève : le début du suivi (`since`), ou le jour où il a rejoint s'il est plus tardif ; jamais
 * après sa première séance faite. null si rien n'est connu.
 * @param {Client} me @param {Record<string, import("../../lib/types.js").Day>} days
 * @returns {string|null}
 */
export function arrivalOf(me, days) {
  const since = isKey(me.since) ? me.since : null;
  const joined = me.invite && typeof me.invite.joinedAt === "number" ? E.todayOf(me, me.invite.joinedAt) : null;
  const start = since && joined ? (joined > since ? joined : since) : since || joined;
  // Première séance qui compte (faite, ou arrêtée / laissée ouverte avec une série) : la règle de Séances et du Bilan (P2-4).
  const first = Object.keys(days || {}).filter(k => isKey(k) && (days[k].sessions || []).some(l => l && E.countsForAgenda(l))).sort()[0] || null;
  return start && first && first < start ? first : start || first;
}

/**
 * Semaines de régularité à montrer : de la semaine d'arrivée à celle d'aujourd'hui, 12 au plus (EQ-28).
 * @param {string|null} arrival @param {string} today
 */
export function regularityWeeks(arrival, today) {
  if (!arrival || arrival > today) return 12;
  return Math.max(1, Math.min(12, Math.floor(diffDays(mondayOf(arrival), mondayOf(today)) / 7) + 1));
}

/** Les pages de Progrès, et leur titre. @type {Record<string, string>} */
const PARTS = { elan: ELAN, records: "Mes records", poids: "Poids et photos", regularite: "Ma régularité" };
/** L'assistant mène ici (`?voir=…`), la dictée aussi (`?mesures=1`) : à la page qui répond. @type {Record<string, string>} */
const SHOWS = { poids: "poids", photos: "poids" };

/** @param {{ base: string, mode: 'demo'|'suivi'|'solo', part?: string }} props `part` : la page ouverte (« records »…), vide pour la phrase et les lignes */
export function ProgressView({ base, mode, part = "" }) {
  const w = useWorld();
  const now = useNow(60000);
  const me = w.clients.find(c => c.id === w.me.clientId) || null;
  if (!me) {
    return html`<div class="scroll"><div class="page"><${PageHead} title="Progrès" />
      <${Empty} icon="user" title="Aucun profil élève" text="Choisis un élève dans le menu de la démo." /></div></div>`;
  }
  return html`<${Progress} base=${base} mode=${mode} part=${part} me=${me} now=${now} />`;
}

/** @param {{ base: string, mode: 'demo'|'suivi'|'solo', part: string, me: Client, now: number }} p */
function Progress({ base, mode, part, me, now }) {
  const w = useWorld();
  const nav = useNav();
  const page = useShowPart(nav.params.voir);
  /** « Noter mon poids », touché ici ou sous une réponse de l'assistant. */
  const [weigh, setWeigh] = useState(nav.params.voir === "poids");
  const today = E.todayOf(me, now);
  const days = E.daysOf(w, me.id) || {};
  const program = E.programFor(w, me.id);
  const level = me.level || "essentiel";
  const data = useMemo(() => {
    // Pas de « record » de mobilité ou de respiration : seulement ce qui se mesure en force ou en endurance.
    const records = E.recordsOf(days, nameOf).filter(r => getExercise(r.exerciseId)?.region !== "mobilite");
    const exercises = E.exercisesOf(days, nameOf);
    // Régularité depuis l'arrivée : pas de semaines vides avant (EQ-28).
    const arrival = arrivalOf(me, days), weeks = regularityWeeks(arrival, today);
    // Séances faites par semaine : la règle de Séances et du Bilan (arrêtée ou laissée ouverte : comptée dès sa première
    // série ; en cours aujourd'hui : pas encore), P2-4.
    // Séances avec le coach que personne n'a notées : ni faites ni manquées (VC-12).
    const adherence = program ? E.weeklyAdherence(me, program, days, weeks, today).map(a => E.withoutUnsaid(w, me, a)) : [];
    const weights = E.weightSeries(days, addDays(today, -89), today);
    const said = progressSaid({ days, today, adherence, sinceArrival: weeks < 12, gentle: !!E.pregnancyCare(me) });
    return { records, exercises, adherence, weights, said, fromArrival: weeks < 12, settled: !arrival || diffDays(arrival, today) >= REGULAR_FROM };
  }, [days, program, me, today]);
  const { records, exercises, adherence, weights, said, fromArrival, settled } = data, plain = level === "essentiel";
  // Niveau Essentiel, jamais pesé : pas de section Poids d'office (ED-04), un lien discret qui l'ouvre.
  const place = weighPlace(me, days, today, !w.coach), ask = place === "lien" && !weigh;
  const here = PARTS[part] ? part : nav.params.mesures ? "poids" : SHOWS[nav.params.voir || ""] || "";
  /** @type {Record<string, () => any>} */
  const pages = {
    elan: () => html`<${ElanPage} me=${me} w=${w} now=${now} />`,
    records: () => html`${(records.length > 0 || !exercises.length) && html`<${Records} records=${records} today=${today} plain=${plain} />`}<${Loads} exercises=${exercises} days=${days} level=${level} />`,
    poids: () => html`${!ask && html`<${Weight} me=${me} w=${w} weights=${weights} today=${today} asked=${weigh} />`}
      <${MyMeasures} base=${base} me=${me} w=${w} now=${now} />
      ${ask && measuresOffered(me, days, today) && html`<div class="sh-entry center"><button type="button" class="sa-link sh-quiet" onClick=${() => setWeigh(true)}><${Icon} name="scale" size=${16} />Noter mon poids</button></div>`}
      <${PhotosSection} base=${base} me=${me} w=${w} mode=${mode} />`,
    regularite: () => html`<${Regularity} adherence=${adherence} today=${today} streak=${E.gameOf(w, me.id, now)?.streak.now || 0} fromArrival=${fromArrival} />`,
  };
  if (here) {
    return html`<div class="scroll" ref=${page}><${TopBar} title=${here === "records" && !records.length && exercises.length ? "Mes exercices" : PARTS[here]} fallback=${`${base}/progres`} /><div class="page">${pages[here]()}</div></div>`;
  }
  const game = E.gameOf(w, me.id, now), rec = records[0], regular = settled && regularLine({ adherence, streak: E.regularWeeks(w, me.id, now).now, fromArrival, told: said.kind === "rythme" });
  const muscles = E.muscleWork(w, me.id, now);
  /** @param {string} id */
  const open = id => nav.go(`${base}/progres/${id}`);
  return html`<div class="scroll" ref=${page}>
    <div class="page wrap-rows">
      <${PageHead} title="Progrès" right=${html`<${MeButton} base=${base} />`} />
      <${Strong} said=${said} onSessions=${said.kind === "debut" && program ? () => nav.go(`${base}/seances`) : undefined} />
      ${lossOf(w, me, today) && html`<div class="mt16"><${LossNote} me=${me} w=${w} today=${today} /></div>`}
      <section class="section">
        <${List}>
          ${game && game.counts.sessions > 0 && html`<${Row} avatar=${html`<${Ring} share=${game.level.share} size=${40} width=${4}><b class="gm-lv tnum">${game.level.n}</b><//>`} title=${ELAN}
            sub=${`Niveau ${game.level.n}${game.streak.now > 1 ? `, ${game.streak.now} semaines d'affilée` : `, ${game.level.name.toLowerCase()}`}`} onClick=${() => open("elan")} />`}
          ${(rec || exercises.length > 0) && html`<${Row} icon="trophy" tone="gold" title=${rec ? html`${PARTS.records}${diffDays(rec.date, today) < 7 && html` <${Badge} tone="gold">Nouveau<//>`}` : "Mes exercices"} sub=${rec ? `${rec.name}${NB}: ${(plain ? plainSet(/** @type {any} */ (rec)) : setText(/** @type {any} */ (rec))).replace(/ /g, NB)}` : "Séance après séance"} onClick=${() => open("records")} />`}
          <${Row} icon="scale" title="Poids et photos" sub=${weightLine(me, days, weights, today, !w.coach)} onClick=${() => open("poids")} />
          ${regular && html`<${Row} icon="flame" tone="flame" title="Ma régularité" sub=${regular} right=${adherence.length > 2 && html`<${MiniBars} weeks=${adherence.slice(-6)} label="Tes six dernières semaines" />`} onClick=${() => open("regularite")} />`}
        <//>
      </section>
      <${MuscleCard} work=${muscles} title="Ce que tu as travaillé" when="4 semaines" />
    </div>
  </div>`;
}

/**
 * La phrase forte, son chiffre en couleur ; dessous, un exemple : la même chose avant et maintenant, en deux barres.
 * @param {{ said: import("./progress-said.js").Said, onSessions?: () => void }} p
 */
function Strong({ said, onSessions }) {
  const g = said.gain;
  return html`<${Card} pad="l" class="sa-strong">
    <h2 class="sa-strong-t">${said.lead}<b>${said.big}</b>${said.tail}</h2>
    ${said.sub && html`<p class="sub">${said.sub}</p>`}
    ${g && html`<div class="sa-gain" role="img" aria-label=${`${g.name} : ${g.from} ${g.since.startsWith("le ") ? "" : "en "}${g.since}, ${g.to} maintenant`}>
      <div class="sa-gain-n">${g.name}</div>
      <div class="sa-gain-l"><span class="small muted">${cap(g.since)}</span><span class="tnum">${g.from}</span></div>
      <div class="sa-gain-b"><i style=${`width:${Math.max(4, Math.round(g.share * 100))}%`}></i></div>
      <div class="sa-gain-l"><span class="small muted">Maintenant</span><span class="tnum strong">${g.to}</span></div>
      <div class="sa-gain-b now"><i></i></div>
    </div>`}
    ${onSessions && html`<${Button} class="mt16" icon="dumbbell" onClick=${onSessions}>Voir mes séances<//>`}
  <//>`;
}

/** Sous « Poids et photos » : la tendance et ce qui a bougé, ou ce qu'on y trouve. @param {Client} me @param {Record<string, any>} days
 * @param {{ date: string, kg?: number, avg7?: number }[]} weights @param {string} today @param {boolean} solo */
function weightLine(me, days, weights, today, solo) {
  if (E.scaleAside(me, days, today) === "alimentaire") return "Tes photos, pour toi";
  if (E.hidesWeight(me)) return "Ton poids est caché";
  const t = trendOf(weights, today);
  if (!t) return weighPlace(me, days, today, solo) === "lien" ? "Mensurations et photos, si tu veux" : "Pas encore de pesée";
  return `${fmtKg(t.kg)}${t.change === null || !t.since ? "" : Math.abs(t.change) < 0.3 ? ", stable" : `, ${signed(t.change, 1)}${NB}kg depuis le ${fmtDM(t.since)}`}`;
}

/** La tendance (moyenne sur 7 jours, sinon la dernière pesée) et ce qui a bougé en 5 semaines. @param {{ date: string, kg?: number, avg7?: number }[]} weights @param {string} today */
function trendOf(weights, today) {
  const has = weights.filter(x => typeof x.kg === "number"), avg = weights.filter(x => typeof x.avg7 === "number");
  if (!has.length) return null;
  const last = avg[avg.length - 1], past = avg.find(x => diffDays(x.date, today) <= 35);
  const change = last && past && last !== past ? Math.round(((last.avg7 || 0) - (past.avg7 || 0)) * 10) / 10 : null;
  return { kg: last ? Math.round((last.avg7 || 0) * 10) / 10 : /** @type {number} */ (has[has.length - 1].kg), change, since: past ? past.date : "" };
}

/** Sous « Ma régularité » : la série de semaines complètes, ou les 4 dernières semaines finies. Vide : rien à montrer. `told` : la phrase du haut l'a déjà dit.
 * @param {{ adherence: { planned: number, done: number }[], streak: number, fromArrival: boolean, told: boolean }} p */
function regularLine({ adherence, streak, fromArrival, told }) {
  if (!adherence.some(a => a.done > 0)) return "";
  if (streak > 1) return `${streak} semaines complètes d'affilée`;
  const last = fromArrival && adherence.length <= 4 ? adherence : adherence.slice(-5, -1);
  const done = last.reduce((n, a) => n + a.done, 0), planned = last.reduce((n, a) => n + a.planned, 0);
  return told || !planned ? "Semaine après semaine" : `${E.doneOf(done, planned)} ${last === adherence ? "depuis ton arrivée" : "en 4 semaines"}`;
}

/** @param {{ records: ReturnType<typeof E.recordsOf>, today: string, plain?: boolean }} p */
function Records({ records, today, plain = false }) {
  const [all, setAll] = useState(false);
  const long = records.length > 6, shown = all || !long ? records : records.slice(0, 5);
  return html`<section class="section" aria-labelledby="sa-recs-h">
    <div class="section-head"><h2 class="h3" id="sa-recs-h">Records</h2>
      ${long && html`<button type="button" class="sa-link" onClick=${() => setAll(!all)}>${all ? "Moins" : `Tous (${records.length})`}</button>`}</div>
    ${records.length
      ? html`<div class="list">
          ${shown.map(r => {
            const fresh = diffDays(r.date, today) < 7;
            return html`<div class="row" key=${r.exerciseId}>
              <span class="tile gold" aria-hidden="true"><${Icon} name="trophy" /></span>
              <span class="grow stack" style="--gap:2px">
                <span class="title wrap-any">${r.name}</span>
                <span class="subline tnum">${plain ? plainSet(/** @type {any} */ (r)) : setText(/** @type {any} */ (r))}</span>
              </span>
              <span class="stack sa-rec-meta" style="--gap:4px">
                ${fresh && html`<span class="badge gold"><span>Nouveau</span></span>`}
                <span class="xs muted">${cap(fmtDayRel(r.date, today))}</span>
              </span>
            </div>`;
          })}
        </div>`
      : html`<${Card}><p class="small muted sa-p">Pas encore de record. Ils arrivent vite les premières semaines.</p><//>`}
  </section>`;
}

/**
 * Charges : un exercice à la fois (puces), meilleure série du jour, records marqués. La courbe vient à partir de
 * 3 séances de l'exercice ; avant, les chiffres seuls (EQ-28). En Essentiel : « Ta meilleure série », en mots.
 * @param {{ exercises: ReturnType<typeof E.exercisesOf>, days: Record<string, any>, level: string }} p
 */
function Loads({ exercises, days, level }) {
  const plain = level === "essentiel";
  // Les exercices chargés d'abord (les plus pratiqués), puis le reste ; la mobilité n'est pas une courbe de progrès.
  const list = useMemo(() => {
    const all = exercises.filter(x => getExercise(x.exerciseId)?.region !== "mobilite").slice(0, 30).map(x => {
      const s = E.exerciseSeries(days, x.exerciseId);
      const metric = s.some(p => typeof p.kg === "number" && p.kg > 0) ? "kg" : s.some(p => typeof p.reps === "number") ? "reps" : s.some(p => typeof p.sec === "number") ? "sec" : null;
      return { ...x, series: s, metric };
    }).filter(x => x.metric && x.series.length >= 1);
    return [...all.filter(x => x.metric === "kg"), ...all.filter(x => x.metric !== "kg")].slice(0, 8);
  }, [exercises, days]);
  const [sel, setSel] = useState(/** @type {string|null} */ (null));
  if (!list.length) return null;
  const cur = list.find(x => x.exerciseId === sel) || list.find(x => x.metric === "kg") || list[0];
  // Une marche de 15 à 20 min se trace en minutes, comme chez le coach : l'axe dit « 15 min », pas « 1 000 ».
  const per = cur.metric === "sec" && cur.series.some(p => (p.sec || 0) >= 120) ? 60 : 1;
  const pts = cur.series
    .map(p => ({ date: p.date, y: /** @type {number} */ (cur.metric === "kg" ? p.kg : cur.metric === "reps" ? p.reps : (p.sec ?? NaN) / per), text: plain ? plainSet(/** @type {any} */ (p)) : setText(/** @type {any} */ (p)), pr: !!p.pr }))
    .filter(p => typeof p.y === "number" && Number.isFinite(p.y))
    .slice(-24);
  const first = pts[0], last = pts[pts.length - 1];
  const delta = first && last && pts.length > 1 ? last.y - first.y : 0;
  const fmt = (/** @type {number} */ v) => (cur.metric === "kg" ? num(v, 1) : cur.metric === "sec" ? `${num(v, 1)} ${per > 1 ? "min" : "s"}` : num(v, 0));
  const gain = cur.metric === "sec" ? `${delta > 0 ? "+" : "−"}${fmtSec(Math.abs(delta) * per)}` : `${signed(delta, cur.metric === "kg" ? 1 : 0)} ${cur.metric === "kg" ? "kg" : "rép."}`;
  const curve = pts.length >= CURVE_MIN;
  return html`<section class="section" aria-labelledby="sa-loads-h">
    <div class="section-head"><h2 class="h3" id="sa-loads-h">${cur.metric === "kg" && !plain ? "Charges" : "Tes exercices"}</h2></div>
    <${Card}>
      <div class="stack" style="--gap:12px">
        <div class=${list.length > 4 ? "sa-load-pick many" : "sa-load-pick"}>
          <div class="chips sa-load-chips" role="group" aria-label="Exercice">
            ${list.map(x => html`<${Chip} key=${x.exerciseId} pressed=${x.exerciseId === cur.exerciseId} onClick=${() => setSel(x.exerciseId)}>${x.name}<//>`)}
          </div>
          ${list.length > 4 && html`<div class="sa-load-select">
            <${Select} value=${cur.exerciseId} options=${list.map(x => ({ value: x.exerciseId, label: x.name }))} onChange=${(/** @type {string} */ v) => setSel(v)} label="Exercice" />
          </div>`}
        </div>
        <div class="sa-load-head">
          <div class="stack" style="--gap:2px">
            <span class="small muted">${plain ? "Ta meilleure série, la dernière fois" : "Meilleure série, dernière fois"}</span>
            <span class="mid-num">${last ? last.text : "—"}</span>
          </div>
          ${pts.length > 1 && delta !== 0 && html`<span class=${`badge ${delta > 0 ? "ok" : "neutral"}`}>
            <${Icon} name=${delta > 0 ? "trending-up" : "trending-down"} /><span class="tnum">${gain} depuis le ${fmtDM(first.date)}</span></span>`}
        </div>
        ${curve
          ? html`<${LoadChart} points=${pts} fmt=${fmt} legend=${plain ? "Ta meilleure série" : undefined}
              label=${`${cur.name} : ${plain ? "ta meilleure série à chaque séance" : "meilleure série de chaque séance"}${cur.metric === "kg" ? ", en kilos" : ""}`} />`
          : html`<p class="small sub sa-p">${pts.length === 1 ? "Une séance notée" : `${pts.length} séances notées`} : ta courbe apparaîtra après ${CURVE_MIN} séances.</p>`}
        ${curve && plain && html`<p class="xs muted sa-p">Chaque point est ta meilleure série d'une séance ; les points entourés sont tes records.</p>`}
      </div>
    <//>
  </section>`;
}

/**
 * Régularité sur 12 semaines, ou depuis l'arrivée si elle est plus récente (`fromArrival`, EQ-28) : pas de semaines
 * vides d'avant, et pas de barres avant la 3e semaine. `streak` : semaines d'affilée avec au moins une séance, le chiffre de « Mon élan ».
 * Semaine en cours : le total de Séances, et ce qui reste à côté (V5C-07).
 * @param {{ adherence: {week: string, planned: number, done: number, unsaid?: number, ahead?: number}[], today: string, streak: number, fromArrival?: boolean }} p
 */
function Regularity({ adherence, today, streak, fromArrival = false }) {
  if (!adherence.length || !adherence.some(a => a.planned > 0 || a.done > 0)) return null;
  // Arrivée il y a moins de 4 semaines : le total depuis l'arrivée. Sinon, les 4 dernières semaines finies : celle qui court,
  // comptée pour une entière, faisait lire « 7 séances sur 9 en 4 semaines » à trois séances par semaine.
  const recent = fromArrival && adherence.length <= 4;
  const last4 = recent ? adherence : adherence.slice(-5, -1);
  const done4 = last4.reduce((n, a) => n + a.done, 0), planned4 = last4.reduce((n, a) => n + a.planned, 0);
  const bars3 = !fromArrival || adherence.length >= 3, full = adherence.filter(a => a.planned > 0 && a.done >= a.planned).length;
  // La période, à droite du titre : jamais « 1 semaine » seul, qui se lit comme une semaine réussie (NE-14). Depuis
  // l'arrivée et moins de 4 semaines : la ligne « Depuis ton arrivée : … » le dit déjà.
  const head = !fromArrival ? "Sur 12 semaines" : recent ? "" : "Depuis ton arrivée";
  const bars = adherence.map(a => {
    const cur = a.week === mondayOf(today);
    return {
      label: String(Number(a.week.slice(8))),
      value: a.done,
      sub: `${!a.planned ? "aucune prévue" : a.done > a.planned ? `${a.planned} ${a.planned > 1 ? "prévues" : "prévue"}` : `sur ${a.planned}`}${a.unsaid ? `, ${E.unsaidSaid(a.unsaid)}` : ""}${a.ahead ? `, ${E.stillAhead(a.ahead)}` : cur ? ", semaine en cours" : ""}`,
      tone: a.planned > 0 && a.done >= a.planned ? "ok" : a.done > 0 ? "accent" : "muted",
      full: `Semaine du ${fmtShort(a.week)}`,
    };
  });
  return html`<section class="section" aria-label="Ma régularité">
    <div class="gm-trio two">
      <div class="card gm-stat flame"><${Icon} name="flame" size=${22} /><b class="tnum">${streak}</b><span>${streak > 1 ? "semaines d'affilée" : "semaine d'affilée"} avec au moins une séance</span></div>
      <div class="card gm-stat leaf"><${Icon} name="calendar-check" size=${22} /><b class="tnum">${full}</b><span>${full > 1 ? "semaines complètes" : "semaine complète"} sur ${adherence.length}</span></div>
    </div>
    ${head && html`<div class="section-head mt24"><h2 class="h3">${head}</h2></div>`}
    <${Card} class=${head ? "" : "mt12"}>
      <div class="stack" style="--gap:12px">
        <div class="sa-reg-head">
          ${planned4 > 0 && html`<span class="small muted tnum">${recent ? `Depuis ton arrivée : ${E.weekDone({ done: done4, planned: planned4, ahead: last4.reduce((n, a) => n + (a.ahead || 0), 0) })}` : `4 dernières semaines : ${E.doneOf(done4, planned4)}`}</span>`}
        </div>
        ${bars3 ? html`<div class="sa-clip"><${BarChart} bars=${bars} height=${130} fmt=${(/** @type {number} */ v) => plural(v, "séance")}
            label=${fromArrival ? `Séances faites par semaine, depuis ton arrivée (${plural(adherence.length, "semaine")})` : "Séances faites par semaine, sur 12 semaines"} /></div>
          <div class="chart-legend" aria-hidden="true">
            <span><span class="sw" style="background:var(--ok)"></span>Semaine complète</span>
            <span><span class="sw" style="background:var(--accent)"></span>En partie</span>
          </div>`
          : html`<p class="xs muted sa-p">Le détail semaine par semaine s'affichera à partir de ta 3e semaine.</p>`}
      </div>
    <//>
  </section>`;
}

/** Poids : pesées et tendance sur 7 jours, sans jugement ; une perte trop rapide est dite ici aussi (weight-care.js).
 * `asked` : la pesée vient d'être demandée (« Noter mon poids »). Après une alerte sur son alimentation, la carte ne vient que comme ça.
 * @param {{ me: Client, w: import("../../lib/types.js").World, weights: {date: string, kg?: number, avg7?: number}[], today: string, asked?: boolean }} p */
function Weight({ me, w, weights, today, asked = false }) {
  const has = weights.filter(x => typeof x.kg === "number");
  // Pas de pesée sur Aujourd'hui (poids gardé pour soi, niveau Essentiel) : elle se note ici, sans rien partager (ELV-12).
  const all = E.daysOf(w, me.id) || {}, here = !weighShown(me, all, today, !w.coach) && (asked || E.scaleAside(me, all, today) !== "alimentaire") ? html`<${WeighCard} me=${me} w=${w} today=${today} coach=${w.coach ? w.coach.firstName : null} />` : null;
  // « Cacher mon poids » : ni chiffre, ni courbe, ni objectif. Une perte trop rapide se dit quand même, sans chiffre : la santé passe avant.
  if (E.hidesWeight(me)) {
    return html`<section class="section" aria-labelledby="sa-wt-h" data-part="poids">
      <div class="section-head"><h2 class="h3" id="sa-wt-h">Poids</h2></div>
      <div class="sc-losswrap"><${LossNote} me=${me} w=${w} today=${today} /></div>
      ${here && html`<div style="margin-bottom:12px">${here}</div>`}
      <${Card}><p class="small sub sa-p">Ton poids est caché. ${hiddenText(w, me)}</p><div class="sh-entry"><${HideWeightLink} me=${me} /></div><//>
    </section>`;
  }
  if (!has.length) {
    return html`<section class="section" aria-labelledby="sa-wt-h" data-part="poids">
      <div class="section-head"><h2 class="h3" id="sa-wt-h">Poids</h2></div>
      ${here || html`<${Card}><p class="small muted sa-p">Pas encore de pesée. Note ton poids depuis Aujourd'hui, le matin de préférence.</p><//>`}
    </section>`;
  }
  // Jours de pesée seulement : une courbe lisible (pas de trous entre deux pesées).
  const span = has;
  const t = trendOf(weights, today);
  return html`<section class="section" aria-labelledby="sa-wt-h" data-part="poids">
    <div class="section-head"><h2 class="h3" id="sa-wt-h">Poids</h2><span class="small muted">${plural(has.length, "pesée")} en 90 jours</span></div>
    <div class="sc-losswrap"><${LossNote} me=${me} w=${w} today=${today} /></div>
    ${here && html`<div style="margin-bottom:12px">${here}</div>`}
    <${Card}>
      <div class="stack" style="--gap:12px">
        <div class="sa-load-head">
          <div class="stack" style="--gap:2px">
            <span class="small muted">Ta tendance</span>
            <span class="mid-num">${t ? fmtKg(t.kg) : "—"}</span>
          </div>
          ${t && t.change !== null && Math.abs(t.change) >= 0.05 && html`<span class="badge neutral"><span class="tnum">${signed(t.change, 1)} kg depuis le ${fmtDM(t.since)}</span></span>`}
        </div>
        <div class="sa-clip"><${LineChart} points=${span.map(x => ({ x: x.date, y: x.kg }))} avg=${span.map(x => ({ x: x.date, y: x.avg7 }))}
          goal=${me.goal && typeof me.goal.targetKg === "number" ? me.goal.targetKg : null} height=${170}
          fmt=${(/** @type {number} */ v) => num(v, 1)} fmtX=${(/** @type {string} */ x) => fmtDM(x)} label="Poids sur 90 jours, pesées et tendance sur 7 jours"
          seriesLabel="Pesée" avgLabel="Tendance 7 jours" /></div>
        <p class="xs muted sa-p">Ta tendance, plus fiable que la pesée du jour : le poids varie d'un matin à l'autre (eau, repas, sommeil).</p>
        <${WeighFix} />
        <div class="sh-entry"><${HideWeightLink} me=${me} /></div>
      </div>
    <//>
  </section>`;
}
