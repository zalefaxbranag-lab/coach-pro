// @ts-check
/* Fiche élève : « Tendances » (charges par exercice, poids, mensurations, assiduité sur 12 semaines, records) et mini-tendances
   pour l'aperçu de la file sur grand écran. Le poids n'apparaît que si l'élève le partage. */
import { html, useMemo, useState } from "../../lib/html.js";
import { fmtDM, fmtShort, addDays, mondayOf } from "../../lib/dates.js";
import { kg as fmtKg, num, plural, signed, pct } from "../../lib/format.js";
import { muscleWork, musclesMissing, daysOf, coachDaysOf, programFor, todayOf, exerciseSeries, weightSeries, weeklyAdherence, withoutUnsaid, exercisesOf, recordsOf, metrics, studentAway, sessionsUnseen, stillAhead, unsaidSaid, hidesWeight } from "../../engine/index.js";
import { getExercise } from "../../domain/exercises.js";
import { fmtSec } from "../../domain/program.js"; // une durée se lit comme chez l'élève : « 15 min 31 », jamais « 931 s »
import { Select, Stat, Empty } from "../../ui/components.js";
import { LineChart, BarChart, Sparkline } from "../../ui/charts.js";
import { Icon } from "../../ui/icons.js";
import { MuscleBody } from "../shared/muscle-card.js";
import { NotShared } from "./client-today.js";
import { MeasuresSection } from "./client-measures.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */

const NB = "\u00a0";
/** @param {string} id */
const names = id => (getExercise(id) || { name: "Exercice" }).name;

/** Valeur suivie d'un point de série d'exercice : charge, sinon répétitions, sinon secondes. @param {{kg?:number, reps?:number, sec?:number}} p @param {'kg'|'reps'|'sec'} unit */
const pick = (p, unit) => (unit === "kg" ? p.kg : unit === "reps" ? p.reps : p.sec);
/** Séances arrêtées avant la fin : comptées, et dites à côté (VE-13). @param {number|undefined} n */
export const stoppedWord = n => (n ? ` · ${n} ${n > 1 ? "arrêtées" : "arrêtée"} avant la fin` : "");
/** Unité d'une série (la plus parlante disponible). @param {{kg?:number, reps?:number, sec?:number}[]} s @returns {'kg'|'reps'|'sec'} */
const unitOf = s => (s.some(p => Number.isFinite(p.kg) && /** @type {number} */ (p.kg) > 0) ? "kg" : s.some(p => Number.isFinite(p.reps)) ? "reps" : "sec");
/** @param {number} v @param {'kg'|'reps'|'sec'} unit */
const fmtUnit = (v, unit) => (unit === "kg" ? fmtKg(v) : unit === "reps" ? `${num(v, 0)} rép.` : fmtSec(v));
/** Écart sur la période : « +2,5 kg », « +3 rép. », « −1 min 20 ». @param {number} d @param {string} unit */
const fmtDelta = (d, unit) => (unit === "sec" ? `${d > 0 ? "+" : "−"}${fmtSec(Math.abs(d))}` : `${signed(d, unit === "kg" ? 1 : 0)}${unit === "kg" ? " kg" : unit === "reps" ? " rép." : ""}`);

/** « , 1 pas notée » : séances en présentiel dont on ne sait rien, à côté du compte. @param {number} n */
const unsaidWord = n => (n ? `, ${unsaidSaid(n)}` : "");
/** « , une encore prévue » : la semaine n'est pas finie, à côté du même total que la fiche et le bilan (V5C-07). @param {number|undefined} n */
const aheadWord = n => (n ? `, ${stillAhead(n)}` : "");

/**
 * La période des chiffres du haut : les 4 dernières semaines finies, comme chez l'élève (Progrès) et l'assiduité de l'aperçu ; celle
 * qui court, comptée pour une entière, faisait lire « 7 sur 9 en 4 semaines » à trois séances par semaine. Suivi trop récent
 * pour ça : depuis sa première semaine, celle-ci comprise.
 * @param {{ week: string, planned: number, done: number }[]} adh `weeklyAdherence`, la semaine en cours en dernier @param {string} today
 * @returns {{ from: string, to: string, title: string }}
 */
export function trendsPeriod(adh, today) {
  const monday = mondayOf(today), first = adh.findIndex(a => a.planned > 0 || a.done > 0);
  return first >= 0 && adh.length - first <= 4 ? { from: adh[first].week, to: today, title: "Depuis son arrivée" }
    : { from: addDays(monday, -28), to: addDays(monday, -1), title: "4 dernières semaines" };
}

/**
 * Les chiffres du haut de la page : séances faites sur prévues (semaine en cours comprise pour un suivi récent, V5C-07), et records, la semaine
 * en cours comprise (un record battu ce matin compte tout de suite).
 * @param {World} w @param {Client} client @param {number} now
 */
function periodOf(w, client, now) {
  const days = daysOf(w, client.id), today = todayOf(client, now), program = programFor(w, client.id);
  // Séances en présentiel pas notées : ni faites ni manquées, dites à part, comme au bilan (VC-12).
  const adh = weeklyAdherence(client, program, days, 12, today).map(a => withoutUnsaid(w, client, a)), per4 = trendsPeriod(adh, today);
  const m = withoutUnsaid(w, client, metrics(client, days, per4.from, per4.to, { program, today, viewer: "coach", names, begun: true }));
  // Semaine en cours comprise : les totaux des barres, semaine entière, et ce qui reste à venir (V5C-07).
  const since = per4.to === today ? adh.filter(a => a.week >= per4.from) : [], sum = (/** @type {'planned'|'done'|'unsaid'|'ahead'} */ f) => since.reduce((n, a) => n + (a[f] || 0), 0);
  const m4 = since.length ? { ...m, planned: sum("planned"), done: sum("done"), unsaid: sum("unsaid"), ahead: sum("ahead") } : { ...m, ahead: 0 };
  const prs = (per4.to === today ? m : metrics(client, days, per4.from, today, { program, today, viewer: "coach", names, begun: true })).prs.length;
  return { adh, per4, m4, prs };
}

/** « 11 séances sur 12 en 4 semaines, 5 records » : la ligne « Ses progrès » de la fiche, sans celles qui sont encore à venir (RC1-20 : « 2 sur
 * 4 » un mardi se lisait comme deux séances manquées). Rien de fait encore : "". @param {World} w @param {Client} client @param {number} now */
export function trendsSay(w, client, now) {
  const { per4, m4, prs } = periodOf(w, client, now), when = per4.to === todayOf(client, now) ? "depuis son arrivée" : "en 4 semaines";
  if (!m4.done) return exercisesOf(daysOf(w, client.id), names).length ? "Ses charges, son poids, sa régularité" : "";
  return `${plural(m4.done, "séance")}${m4.planned && !sessionsUnseen(w, client) ? ` sur ${Math.max(m4.done, m4.planned - m4.ahead)}` : ""} ${when}${prs ? `, ${plural(prs, "record")}` : ""}`;
}

/**
 * Page « Ses progrès ».
 * @param {{ w: World, client: Client, now: number }} props
 */
export function TrendsSection({ w, client, now }) {
  const days = daysOf(w, client.id);
  const today = todayOf(client, now);
  const consent = client.consent || /** @type {any} */ ({});
  const first = client.firstName || "Ton élève";
  const k = Math.floor(now / 60000);
  const exs = useMemo(() => exercisesOf(days, names).slice(0, 12), [days]);
  const [exId, setExId] = useState(/** @type {string|null} */ (null));
  const cur = exId && exs.some(e => e.exerciseId === exId) ? exId : exs.length ? exs[0].exerciseId : null;
  const series = useMemo(() => (cur ? exerciseSeries(days, cur).slice(-24) : []), [days, cur]);
  const unit = unitOf(series);
  // Une marche de 15 à 20 min se trace en minutes : l'axe dit « 15 min », « 20 min », pas « 1 000 s ».
  const per = unit === "sec" && series.some(p => (p.sec || 0) >= 120) ? 60 : 1;
  // Les pesées que l'élève partage, sans celles d'une période restée privée (VE-10).
  const weights = useMemo(() => (consent.corps === false ? [] : weightSeries(coachDaysOf(w, client.id), addDays(today, -89), today)), [days, today, client.consent]);
  const weighed = weights.filter(p => Number.isFinite(p.kg));
  const { adh, per4, m4, prs } = useMemo(() => periodOf(w, client, now), [w, client.id, k]);
  const recs = useMemo(() => recordsOf(days, names).slice(0, 6), [days]);
  const last = series[series.length - 1], firstP = series[0];
  const delta = last && firstP && series.length > 1 ? (pick(last, unit) || 0) - (pick(firstP, unit) || 0) : null;
  const wFirst = weighed[0], wLast = weighed[weighed.length - 1];
  const byMe = (/** @type {string} */ date) => ((days[date] || {}).weight || {}).by === "coach";
  // App sur un autre téléphone (RC-06) : ce qui s'y note n'arrive pas ici. Ni « 0 sur 8 prévues », ni assiduité, ni « pas
  // assez de pesées » : on ne sait pas. En présentiel, le coach note les séances ici, elles comptent.
  const away = studentAway(w, client), unseen = sessionsUnseen(w, client);
  const more = m4.tonnagePrev && m4.tonnage ? Math.round(((m4.tonnage - m4.tonnagePrev) / m4.tonnagePrev) * 100) : null;
  const moved = more === null ? "au total" : more === 0 ? "comme avant" : `${num(Math.abs(more), 0)} % de ${more > 0 ? "plus" : "moins"} qu'avant`;

  // Ce que ses séances ont fait travailler : la vue du coach dit aussi ce qui manque ; l'élève, jamais (views/student/progress.js).
  const worked = useMemo(() => (unseen ? null : muscleWork(w, client.id, now)), [days, k, unseen]);
  return html`<div class="stack" style="--gap:18px">
    <section class="stack" style="--gap:10px" aria-label=${per4.title}>
    <h3 class="ca-h4">${per4.title}</h3>
    <div class="kpis ca-k3 ca-prog3">
      <${Stat} k="Séances" v=${`${m4.done}`} sub=${`${unseen ? "notées ici, le reste est sur son téléphone" : m4.planned ? `sur ${m4.planned} ${m4.planned > 1 ? "prévues" : "prévue"}${m4.ahead || m4.done >= m4.planned ? "" : `, soit ${pct(m4.done / m4.planned)}`}` : "faites"}${unseen ? "" : `${aheadWord(m4.ahead)}${unsaidWord(m4.unsaid)}`}${stoppedWord(m4.abandoned)}`} />
      <${Stat} k="Records" v=${`${prs}`} sub=${per4.to === today ? "au total" : "cette semaine comprise"} />
      <${Stat} k="Total soulevé" v=${m4.tonnage ? `${num(Math.round(m4.tonnage / 100) / 10, 1)} t` : "—"} sub=${moved} />
    </div>
    </section>

    <section class="stack" style="--gap:10px" aria-label="Charges par exercice">
      <div class="between"><h3 class="ca-h4">Charges</h3>
        ${exs.length > 1 && html`<div class="ca-select"><${Select} label="Exercice" value=${cur} onChange=${(/** @type {string|null} */ v) => setExId(v)}
          options=${exs.map(e => ({ value: e.exerciseId, label: e.name }))} /></div>`}</div>
      ${series.length >= 2 ? html`<div class="card pad flat">
          <div class="between ca-mb8"><span class="small strong wrap-any">${cur ? names(cur) : ""}</span>
            ${delta !== null && html`<span class=${`small tnum ${delta > 0 ? "ca-up" : delta < 0 ? "ca-down" : "muted"}`}>${delta === 0 ? "stable" : fmtDelta(delta, unit)} depuis le ${fmtDM(firstP.date)}</span>`}</div>
          <${LineChart} points=${series.map(p => ({ x: p.date, y: Number.isFinite(pick(p, unit)) ? /** @type {number} */ (pick(p, unit)) / per : null }))} fmt=${(/** @type {number} */ v) => fmtUnit(v * per, unit)} fmtX=${fmtDM}
            fmtY=${unit === "sec" ? (/** @type {number} */ v) => `${num(v, 1)} ${per > 1 ? "min" : "s"}` : undefined}
            label=${`Meilleure série par séance : ${cur ? names(cur) : ""}`} seriesLabel="Meilleure série" height=${170} />
        </div>`
        : html`<${Empty} icon="dumbbell" title="Pas encore assez de séances" text=${`Une courbe apparaît quand ${unseen ? "un même exercice est noté ici" : `${first} a fait le même exercice`} dans deux séances.`} />`}
    </section>

    ${worked && worked.total >= 6 && html`<section class="stack" style="--gap:10px" aria-label="Muscles travaillés">
      <div class="between"><h3 class="ca-h4">Muscles travaillés</h3><span class="small muted">4 semaines</span></div>
      <${MuscleBody} work=${worked} missing=${musclesMissing(worked)} />
    </section>`}

    <section class="stack" style="--gap:10px" aria-label="Poids">
      <h3 class="ca-h4">Poids</h3>
      ${away && !weighed.length ? html`<p class="small muted">Ses pesées sont sur son téléphone : en démo, rien n'en arrive ici.</p>`
        : consent.corps === false ? html`<${NotShared} text=${`${first} ne partage ni son poids ni ses mensurations.`} />`
        : weighed.length >= 2 ? html`<div class="card pad flat">
          <div class="between ca-mb8"><span class="small strong">${wLast ? `${fmtKg(/** @type {number} */ (wLast.kg))}${wLast.date < addDays(today, -14) ? ` le ${fmtDM(wLast.date)}` : ""}` : ""}</span>
            ${wFirst && wLast && html`<span class="small tnum muted">${signed(Math.round((/** @type {number} */ (wLast.kg) - /** @type {number} */ (wFirst.kg)) * 10) / 10)} kg depuis le ${fmtDM(wFirst.date)}</span>`}</div>
          <${LineChart} points=${weights.map(p => ({ x: p.date, y: p.kg }))} avg=${weights.map(p => ({ x: p.date, y: p.avg7 }))}
            goal=${client.goal && Number.isFinite(client.goal.targetKg) ? client.goal.targetKg : null} fmt=${(/** @type {number} */ v) => fmtKg(Math.round(v * 10) / 10)} fmtX=${fmtDM}
            label="Poids sur 90 jours" seriesLabel="Pesées" avgLabel="Moyenne 7 jours" height=${170} />
        </div>`
        : wLast ? html`<div class="card pad flat stack" style="--gap:2px"><span class="mid-num">${fmtKg(/** @type {number} */ (wLast.kg))}</span>
          <span class="xs muted">${`${wLast.date === today ? "Aujourd'hui" : `Le ${fmtDM(wLast.date)}`}${byMe(wLast.date) ? ", notée par toi" : ""}. La courbe s'affiche à la pesée suivante.${away ? " Celles de son téléphone n'arrivent pas ici, en démo." : ""}`}</span></div>`
        : html`<p class="small muted">Pas encore de pesée.</p>`}
      ${hidesWeight(client) && consent.corps !== false && html`<p class="small sub ca-hides"><${Icon} name="eye-off" size=${16} /><span>${first} cache son poids dans son app${NB}: évite de lui citer un chiffre. Tes réponses prêtes n'en citent aucun.</span></p>`}
    </section>

    <${MeasuresSection} w=${w} client=${client} now=${now} />

    <section class="stack" style="--gap:10px" aria-label="Assiduité">
      <h3 class="ca-h4">Assiduité sur 12 semaines</h3>
      ${unseen ? html`<p class="small muted">Ses séances sans toi sont sur son téléphone : en démo, son assiduité ne se calcule pas ici.</p>` : html`<div class="card pad flat">
        <${BarChart} label="Séances faites par semaine" height=${130} fmt=${(/** @type {number} */ v) => `${Math.round(v)} %`} goal=${100}
          bars=${adh.map(a => ({
            label: String(Number(a.week.slice(8, 10))), full: `Semaine du ${fmtShort(a.week)}`,
            value: a.planned ? Math.min(100, Math.round((a.done / a.planned) * 100)) : a.done ? 100 : 0,
            sub: `${a.planned ? `${a.done} sur ${a.planned}` : `${a.done} faite${a.done > 1 ? "s" : ""}`}${aheadWord(a.ahead)}${unsaidWord(a.unsaid)}`,
            // Ce qui reste d'ici dimanche n'est pas manqué : la couleur se juge sur ce qui était dû.
            tone: a.done ? (a.done >= a.planned - (a.ahead || 0) ? "ok" : "warn") : a.planned - (a.ahead || 0) > 0 ? "danger" : "muted",
          }))} />
      </div>`}
    </section>

    <section class="stack" style="--gap:10px" aria-label="Records">
      <h3 class="ca-h4">Records récents</h3>
      ${recs.length ? html`<ul class="list plain">
        ${recs.map(r => html`<li key=${r.exerciseId} class="row">
          <span class="tile gold" aria-hidden="true"><${Icon} name="trophy" /></span>
          <span class="grow stack" style="--gap:2px"><span class="title wrap-any">${r.name}</span>
            <span class="subline tnum">${[Number.isFinite(r.kg) && /** @type {number} */ (r.kg) > 0 ? fmtKg(/** @type {number} */ (r.kg)) : "", Number.isFinite(r.reps) ? `${r.reps} rép.` : "", Number.isFinite(r.sec) ? fmtSec(/** @type {number} */ (r.sec)) : ""].filter(Boolean).join(" × ")}</span></span>
          <span class="meta">${fmtShort(r.date)}</span>
        </li>`)}
      </ul>` : html`<p class="small muted">${unseen ? "Pas de record dans les séances notées ici." : "Pas encore de record."}</p>`}
    </section>
  </div>`;
}

/**
 * Mini-tendance d'assiduité : les semaines finies seulement, depuis la première qui prévoyait une séance. Celle qui court
 * n'a encore rien de raté (sinon la courbe plonge chaque lundi : « 1 sur 1 », et un trait qui s'effondre). Le chiffre et la
 * courbe disent les mêmes semaines ; une seule semaine : pas de courbe.
 * @param {{ planned: number, done: number }[]} adh `weeklyAdherence`, la semaine en cours en dernier
 */
export function adherenceMini(adh) {
  const past = adh.slice(0, -1), first = past.findIndex(a => a.planned > 0), seen = first < 0 ? [] : past.slice(first), full = seen.filter(a => a.planned > 0);
  const done = full.reduce((a, x) => a + Math.min(x.done, x.planned), 0), planned = full.reduce((a, x) => a + x.planned, 0);
  return {
    label: seen.length > 1 ? `Assiduité (${seen.length} sem.)` : full.length ? "Assiduité, semaine passée" : "Assiduité",
    values: full.length > 1 ? seen.map(x => (x.planned ? Math.min(1, x.done / x.planned) : null)) : [],
    value: planned ? `${done} sur ${planned}` : "—",
  };
}

/**
 * Deux mini-tendances pour l'aperçu de la file : exercice principal et poids (ou assiduité si le poids n'est pas partagé).
 * @param {{ w: World, client: Client, now: number }} props
 */
export function MiniTrends({ w, client, now }) {
  const days = daysOf(w, client.id);
  const today = todayOf(client, now);
  const consent = client.consent || /** @type {any} */ ({});
  const data = useMemo(() => {
    const ex = exercisesOf(days, names)[0];
    const s = ex ? exerciseSeries(days, ex.exerciseId).slice(-10) : [];
    const unit = unitOf(s);
    const out = [];
    if (ex && s.length >= 2) {
      const a = pick(s[0], unit) || 0, b = pick(s[s.length - 1], unit) || 0;
      out.push({ key: "ex", label: ex.name, values: s.map(p => pick(p, unit)), value: fmtUnit(b, unit), delta: b - a, unit, good: b >= a });
    }
    if (consent.corps !== false) {
      const ws = weightSeries(coachDaysOf(w, client.id), addDays(today, -41), today);
      const pts = ws.map(p => p.avg7 ?? p.kg);
      const known = ws.filter(p => Number.isFinite(p.kg));
      if (known.length >= 2) {
        const a = /** @type {number} */ (known[0].kg), b = /** @type {number} */ (known[known.length - 1].kg);
        out.push({ key: "kg", label: "Poids (6 sem.)", values: pts, value: fmtKg(b), delta: Math.round((b - a) * 10) / 10, unit: "kg", good: null });
      }
    }
    if (out.length < 2 && !sessionsUnseen(w, client)) {
      const adh = adherenceMini(weeklyAdherence(client, programFor(w, client.id), days, 9, today).map(a => withoutUnsaid(w, client, a)));
      if (adh.value !== "—") out.push({ key: "adh", ...adh, delta: null, unit: "", good: null }); // aucune semaine finie : rien à dire, pas de tuile
    }
    return out.slice(0, 2);
  }, [w, client.id, Math.floor(now / 60000)]);
  if (!data.length) return null;
  return html`<div class="ca-minis">
    ${data.map(d => html`<div key=${d.key} class="ca-mini">
      <span class="xs muted clamp1">${d.label}</span>
      <div class="between" style="align-items:flex-end">
        <span class="strong tnum">${d.value}</span>
        ${d.values.length > 1 && html`<${Sparkline} values=${d.values} width=${96} height=${30} label=${`Tendance : ${d.label}`} />`}
      </div>
      ${d.delta !== null && d.delta !== 0 && html`<span class="xs tnum muted">${fmtDelta(d.delta, d.unit)} sur la période</span>`}
    </div>`)}
  </div>`;
}
