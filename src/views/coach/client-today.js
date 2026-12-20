// @ts-check
/* Fiche élève : « Aujourd'hui » (séance en direct, forme, poids, repas, habitudes) et « Semaine » (agenda et reçus
   des décisions, annulables). Tout respecte ce que l'élève partage. */
import { html, useMemo } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { fmtTime, fmtAgo, fmtDuration, dayShort, weekday, fmtShort } from "../../lib/dates.js";
import { kg as fmtKg, num, plural } from "../../lib/format.js";
import { todayFor, sessionInProgress, daysOf, tzOf, agendaFor, receiptsFor, undoDecision, dayWord, weightSeries } from "../../engine/index.js";
import { getExercise } from "../../domain/exercises.js";
import { zoneLabel } from "../../domain/zones.js";
import { Badge, Status, ProgressBar, Notice, Empty } from "../../ui/components.js";
import { WeekDots } from "../../ui/charts.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { asSeenBy } from "./queue-logic.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").SetLog} SetLog */
/** @typedef {import("../../lib/types.js").SessionLog} SessionLog */

/** Une série en mots : « 8 × 60 kg », « 12 répétitions », « 45 s », « 400 m ». @param {SetLog} s */
export function setText(s) {
  const parts = [];
  if (Number.isFinite(s.reps) && Number.isFinite(s.kg) && /** @type {number} */ (s.kg) > 0) parts.push(`${s.reps} × ${fmtKg(/** @type {number} */ (s.kg))}`);
  else if (Number.isFinite(s.reps)) parts.push(plural(/** @type {number} */ (s.reps), "répétition"));
  if (Number.isFinite(s.sec)) parts.push(`${s.sec} s`);
  if (Number.isFinite(s.m)) parts.push(`${num(/** @type {number} */ (s.m), 0)} m`);
  return parts.join(" · ") || "Série notée";
}
const FEEL = { facile: { word: "facile", icon: "smile" }, correct: { word: "correct", icon: "meh" }, dur: { word: "dur", icon: "frown" } };
/** @param {string|undefined} id */
const exName = id => (getExercise(id) || { name: "" }).name;

/**
 * Séance en cours, en direct : progression et séries qui arrivent (la plus récente en haut).
 * @param {{ w: World, client: Client, now: number, limit?: number }} props
 */
export function LiveSession({ w, client, now, limit = 6 }) {
  const live = sessionInProgress(w, client.id, now);
  const plan = useMemo(() => (live ? todayFor(w, client.id, now) : null), [w, client.id, live && live.setsDone]);
  if (!live) return null;
  const names = new Map((plan ? plan.items : []).map(it => [it.itemId, it.name]));
  const sets = [...(live.log.sets || [])].sort((a, b) => b.at - a.at).slice(0, limit);
  const subs = (plan ? plan.substitutions : []).slice(-2);
  const ratio = live.setsPlanned ? live.setsDone / live.setsPlanned : 0;
  return html`<div class="ca-live" aria-live="polite">
    <div class="between">
      <span class="hstack" style="--gap:8px"><span class="ca-livedot" aria-hidden="true"></span><span class="strong">En séance · ${live.name}</span></span>
      <span class="xs muted tnum">depuis ${fmtTime(live.startedAt, tzOf(client))}</span>
    </div>
    <div class="stack mt8" style="--gap:6px">
      <${ProgressBar} value=${ratio} tone="ok" label=${`${live.setsDone} séries sur ${live.setsPlanned}`} />
      <span class="xs tnum sub">${live.setsDone} ${live.setsDone > 1 ? "séries" : "série"} sur ${live.setsPlanned}</span>
    </div>
    ${sets.length > 0 && html`<ol class="ca-sets" aria-label="Dernières séries">
      ${sets.map(s => {
        const f = s.feel ? FEEL[s.feel] : null;
        return html`<li key=${`${s.itemId}-${s.set}-${s.at}`} class="ca-set">
          <span class="grow stack" style="--gap:1px">
            <span class="small strong clamp1">${names.get(s.itemId) || exName(s.exerciseId) || "Exercice"}</span>
            <span class="xs sub tnum">Série ${s.set} · ${setText(s)}</span>
          </span>
          ${s.pr && html`<${Badge} tone="ok" icon="trophy">Record<//>`}
          ${f && html`<span class="ca-feel xs" title=${`Ressenti : ${f.word}`}><${Icon} name=${f.icon} />${f.word}</span>`}
        </li>`;
      })}
    </ol>`}
    ${!sets.length && html`<p class="small sub mt8">Pas encore de série notée.</p>`}
    ${subs.map(s => html`<p key=${s.itemId} class="ca-sub xs"><${Icon} name="repeat" /><span>${asSeenBy(s.why, client.firstName)}</span></p>`)}
  </div>`;
}

/**
 * Séance faite aujourd'hui : récapitulatif.
 * @param {{ log: SessionLog, client: Client }} props
 */
function DoneRecap({ log, client }) {
  const sets = log.sets || [];
  const tonnage = sets.reduce((s, x) => s + (Number.isFinite(x.kg) && Number.isFinite(x.reps) ? /** @type {number} */ (x.kg) * /** @type {number} */ (x.reps) : 0), 0);
  const min = log.endedAt && log.startedAt ? Math.max(1, Math.round((log.endedAt - log.startedAt) / 60000)) : null;
  const prs = sets.filter(s => s.pr);
  return html`<div class="ca-done">
    <div class="between">
      <span class="hstack" style="--gap:8px"><${Icon} name="circle-check" class="ca-ok" /><span class="strong clamp1">${log.status === "abandonnee" ? "Séance arrêtée" : "Séance faite"} · ${log.name}</span></span>
      <span class="xs muted tnum">${fmtTime(log.startedAt, tzOf(client))}</span>
    </div>
    <div class="ca-chips mt8">
      ${min && html`<span class="ca-pill tnum"><${Icon} name="clock" />${fmtDuration(min)}</span>`}
      <span class="ca-pill tnum"><${Icon} name="layers" />${plural(sets.length, "série")}</span>
      ${tonnage > 0 && html`<span class="ca-pill tnum"><${Icon} name="dumbbell" />${num(Math.round(tonnage), 0)} kg soulevés</span>`}
      ${Number.isFinite(log.rpe) && html`<span class="ca-pill tnum"><${Icon} name="activity" />Effort ${log.rpe}/10</span>`}
      ${log.by === "coach" && html`<span class="ca-pill"><${Icon} name="users" />En présentiel</span>`}
    </div>
    ${prs.length > 0 && html`<p class="small mt8"><${Badge} tone="ok" icon="trophy">${prs.length > 1 ? `${prs.length} records` : "Record"}<//> ${prs.slice(0, 2).map(s => `${exName(s.exerciseId)} ${setText(s)}`).join(", ")}</p>`}
    ${log.note && html`<blockquote class="ca-quote mt8"><p class="pre wrap-any">${log.note}</p></blockquote>`}
  </div>`;
}

/** Ligne de la forme du jour. @param {{ icon: string, label: string, tone?: string }} p */
const FormLine = ({ icon, label, tone }) => html`<span class=${`ca-form${tone ? ` ${tone}` : ""}`}><${Icon} name=${icon} /><span>${label}</span></span>`;

/** Ce que l'élève ne partage pas. @param {{ text: string }} p */
export const NotShared = ({ text }) => html`<${Notice} icon="lock">${text}<//>`;

/**
 * Section « Aujourd'hui ».
 * @param {{ w: World, client: Client, now: number }} props
 */
export function TodaySection({ w, client, now }) {
  const plan = useMemo(() => todayFor(w, client.id, now), [w, client.id, Math.floor(now / 60000)]);
  const live = sessionInProgress(w, client.id, now);
  const days = daysOf(w, client.id);
  const date = plan ? plan.date : "";
  const day = days[date] || null;
  const consent = client.consent || /** @type {any} */ ({});
  const first = client.firstName || "Ton élève";
  const logs = day && Array.isArray(day.sessions) ? day.sessions.filter(l => l && l.status !== "en_cours") : [];
  const done = logs.filter(l => (l.sets || []).length || l.status === "faite");
  const nothing = !day || (!day.readiness && !(day.sessions || []).length && !day.weight && !(day.meals || []).length && !(day.habits && Object.keys(day.habits).length));
  const r = day && day.readiness;
  const series = useMemo(() => (consent.corps !== false && date ? weightSeries(days, date, date) : []), [w, client.id, date]);
  const avg7 = series.length ? series[series.length - 1].avg7 : undefined;
  const nut = plan && plan.nutrition;
  const habits = Array.isArray(client.habits) ? client.habits : [];
  const showFood = consent.nutrition !== false;
  const level = client.level || "essentiel";

  /** @type {any} */
  let session = null;
  if (live) session = html`<${LiveSession} w=${w} client=${client} now=${now} />`;
  else if (done.length) session = html`<div class="stack" style="--gap:10px">${done.map(l => html`<${DoneRecap} key=${l.id} log=${l} client=${client} />`)}</div>`;
  else if (plan && plan.kind === "seance") {
    const mode = plan.mode === "prudente" ? "mode prudent (douleur signalée)" : plan.mode === "legere" ? "version légère (forme basse)" : "";
    session = html`<div class="ca-plan">
      <span class="tile" aria-hidden="true"><${Icon} name="dumbbell" /></span>
      <div class="grow stack" style="--gap:2px">
        <span class="strong clamp1">Prévu aujourd'hui : ${plan.name || "séance"}</span>
        <span class="small sub">${[plan.minutes ? `environ ${fmtDuration(plan.minutes)}` : "", plural(plan.setsPlanned, "série"), mode].filter(Boolean).join(" · ")}</span>
      </div>
    </div>`;
  } else if (plan && plan.sick) session = html`<div class="ca-plan"><span class="tile neutral" aria-hidden="true"><${Icon} name="moon" /></span><span class="strong">${first} est malade : repos aujourd'hui.</span></div>`;
  else if (plan) {
    const nx = plan.agenda && plan.agenda.next;
    session = html`<div class="ca-plan">
      <span class="tile neutral" aria-hidden="true"><${Icon} name="moon" /></span>
      <div class="grow stack" style="--gap:2px"><span class="strong">Repos aujourd'hui</span>
        ${nx && html`<span class="small sub">Prochaine séance ${dayWord(nx.date, date)} : ${nx.name}</span>`}</div>
    </div>`;
  }

  return html`<div class="stack" style="--gap:12px">
    ${session}
    ${plan && plan.substitutions.length > 0 && !live && html`<div class="stack" style="--gap:4px">
      ${plan.substitutions.map(s => html`<p key=${s.itemId} class="ca-sub xs"><${Icon} name="repeat" /><span>${asSeenBy(s.why, client.firstName)}</span></p>`)}
    </div>`}
    ${nothing && html`<p class="small muted ca-empty-line"><${Icon} name="clock" />Pas encore de saisie aujourd'hui.</p>`}
    <div class="ca-grid2">
      <div class="card pad flat ca-tile">
        <div class="ca-tile-h"><${Icon} name="battery-medium" /><span>Forme du jour</span></div>
        ${consent.forme === false ? html`<p class="small muted"><${Icon} name="lock" class="ca-inline" />${first} ne partage pas sa forme du jour.</p>`
          : r ? html`<div class="stack" style="--gap:6px">
            <${FormLine} icon="moon" label=${`${["Mauvaise nuit", "Nuit correcte", "Bonne nuit"][r.sleep - 1] || "Nuit"}${Number.isFinite(r.sleepH) ? ` (${num(/** @type {number} */ (r.sleepH), 1)} h)` : ""}`} tone=${r.sleep === 1 ? "warn" : ""} />
            <${FormLine} icon="zap" label=${["Énergie basse", "Énergie moyenne", "Énergie haute"][r.energy - 1] || "Énergie"} tone=${r.energy === 1 ? "warn" : ""} />
            <${FormLine} icon=${r.pain && r.pain.score > 0 ? "triangle-alert" : "circle-check"} label=${r.pain && r.pain.score > 0 ? `Douleur : ${zoneLabel(r.pain.zone).toLowerCase()}, ${r.pain.score}/10` : "Aucune douleur"} tone=${r.pain && r.pain.score > 0 ? "danger" : "ok"} />
          </div>` : html`<p class="small muted">Pas de bilan de forme aujourd'hui.</p>`}
      </div>
      <div class="card pad flat ca-tile">
        <div class="ca-tile-h"><${Icon} name="scale" /><span>Poids</span></div>
        ${consent.corps === false ? html`<p class="small muted"><${Icon} name="lock" class="ca-inline" />${first} ne partage pas son poids.</p>`
          : day && day.weight ? html`<div class="stack" style="--gap:2px"><span class="mid-num">${fmtKg(day.weight.kg)}</span>
              <span class="xs muted">${Number.isFinite(avg7) ? `moyenne 7 jours : ${fmtKg(Math.round(/** @type {number} */ (avg7) * 10) / 10)}` : `pesée de ${fmtTime(day.weight.at, tzOf(client))}`}</span></div>`
          : html`<p class="small muted">Pas de pesée aujourd'hui.</p>`}
      </div>
    </div>
    ${level !== "essentiel" && html`<div class="card pad flat ca-tile">
      <div class="ca-tile-h"><${Icon} name="utensils" /><span>Repas</span></div>
      ${!showFood ? html`<p class="small muted"><${Icon} name="lock" class="ca-inline" />${first} ne partage pas ses repas.</p>`
        : nut && nut.meals > 0 ? html`<div class="stack" style="--gap:8px">
          <div class="stack" style="--gap:4px"><div class="between xs"><span>Énergie</span><span class="tnum">${num(nut.eaten.kcal, 0)} / ${num(nut.kcal, 0)} kcal</span></div>
            <${ProgressBar} value=${nut.kcal ? nut.eaten.kcal / nut.kcal : 0} tone=${nut.over > 0 ? "warn" : "accent"} label="Énergie du jour" /></div>
          <div class="stack" style="--gap:4px"><div class="between xs"><span>Protéines</span><span class="tnum">${num(nut.eaten.protein, 0)} / ${num(nut.protein, 0)} g</span></div>
            <${ProgressBar} value=${nut.protein ? nut.eaten.protein / nut.protein : 0} tone="ok" label="Protéines du jour" /></div>
          <span class="xs muted">${plural(nut.meals, "repas", "repas")} noté${nut.meals > 1 ? "s" : ""}${nut.estimated ? " · cibles estimées" : ""}</span>
        </div>` : html`<p class="small muted">Pas de repas noté aujourd'hui.</p>`}
    </div>`}
    ${habits.length > 0 && showFood && html`<div class="card pad flat ca-tile">
      <div class="ca-tile-h"><${Icon} name="circle-check" /><span>Habitudes</span></div>
      <ul class="ca-habits">
        ${habits.map(h => {
          const v = day && day.habits ? day.habits[h] : undefined;
          return html`<li key=${h} class="hstack" style="--gap:8px">
            <${Icon} name=${v === true ? "circle-check" : v === false ? "circle-x" : "circle-dot"} class=${v === true ? "ca-ok" : "ca-dim"} />
            <span class="small grow clamp1">${h}</span><span class="xs muted">${v === true ? "fait" : v === false ? "pas fait" : "pas noté"}</span>
          </li>`;
        })}
      </ul>
    </div>`}
  </div>`;
}

/** Statut d'un jour d'agenda en mots + icône + ton. @param {import("../../engine/agenda.js").AgendaDay} d */
export function dayStatus(d) {
  if (d.inProgress) return { word: "En cours", icon: "dumbbell", tone: "info" };
  if (d.sick) return { word: "Malade", icon: "moon", tone: "neutral" };
  if (d.status === "faite") return { word: d.abandoned ? "Arrêtée" : d.by === "coach" ? "Faite (présentiel)" : "Faite", icon: "circle-check", tone: "ok" };
  if (d.status === "manquee") return { word: "Manquée", icon: "circle-x", tone: "danger" };
  if (d.status === "aujourdhui") return { word: "Aujourd'hui", icon: "circle-dot", tone: "accent" };
  if (d.status === "prevue") return { word: d.optional ? "Rattrapage possible" : d.express ? "Express prévue" : "Prévue", icon: "calendar", tone: "neutral" };
  return { word: "Repos", icon: "moon", tone: "neutral" };
}

/** Pastilles de la semaine (lundi → dimanche). @param {{ ag: import("../../engine/agenda.js").Agenda }} p */
export function WeekStrip({ ag }) {
  const days = ag.week.map(d => ({
    date: d.date, label: dayShort(weekday(d.date)).slice(0, 1).toUpperCase(), title: fmtShort(d.date),
    status: /** @type {'faite'|'manquee'|'prevue'|'repos'|'aujourdhui'} */ (d.date === ag.date && d.status !== "faite" && d.status !== "manquee" ? "aujourdhui" : d.status === "faite" || d.status === "manquee" || d.status === "prevue" ? d.status : d.kind === "seance" ? "prevue" : "repos"),
  }));
  return html`<${WeekDots} days=${days} />`;
}

const DEC_ICON = { seance_decalee: "calendar-clock", seance_sautee: "calendar-x", rattrapage_propose: "calendar-check", seance_retiree: "calendar-x",
  seance_express: "zap", exercice_remplace: "repeat", exercice_retire: "minus", journee_recalculee: "utensils", hausse_charge: "trending-up",
  baisse_charge: "trending-down", calories: "utensils", semaine_allegee: "battery-medium", volume: "layers", bilan_prepare: "clipboard-list" };
/** Icône d'un type de décision. @param {string} kind */
export const decIcon = kind => /** @type {any} */ (DEC_ICON)[kind] || "sliders-horizontal";

/**
 * Section « Semaine » : agenda lundi → dimanche et reçus des décisions (annulables).
 * @param {{ w: World, client: Client, now: number }} props
 */
export function WeekSection({ w, client, now }) {
  const toast = useToast();
  const ag = useMemo(() => agendaFor(w, client.id, now), [w, client.id, Math.floor(now / 60000)]);
  const receipts = useMemo(() => receiptsFor(w, client.id, now, { by: "coach" }), [w, client.id, Math.floor(now / 60000)]);
  if (!ag) return html`<${Empty} icon="calendar" title="Pas de semaine prévue" text="Assigne un programme pour voir son agenda." />`;
  /** @param {import("../../lib/types.js").Decision} d */
  const undo = d => {
    const t = Date.now();
    const token = store.update(`Annuler : ${d.title}`, x => undoDecision(x, { decisionId: d.id, by: "coach" }, t));
    if (!token) { toast("Cette décision ne peut plus être annulée.", { tone: "danger" }); return; }
    haptic("success");
    toast("Décision annulée : l'agenda est revenu comme avant.", { tone: "ok", undo: () => store.revert(token) });
  };
  return html`<div class="stack" style="--gap:14px">
    <${WeekStrip} ag=${ag} />
    <ul class="list ca-agenda" aria-label="Agenda de la semaine">
      ${ag.week.map(d => {
        const st = dayStatus(d.date === ag.date && d.status === "prevue" ? { ...d, status: "aujourdhui" } : d);
        return html`<li key=${d.date} class=${`row ca-day${d.date === ag.date ? " today" : ""}`}>
          <span class="ca-dayname"><span class="strong">${dayShort(weekday(d.date))}</span><span class="xs muted tnum">${fmtShort(d.date).split(" ").slice(1).join(" ")}</span></span>
          <span class="grow small clamp1">${d.kind === "seance" ? d.name || "Séance" : ""}${d.catchup ? " · rattrapage" : ""}</span>
          <${Status} tone=${st.tone} icon=${st.icon} label=${st.word} />
        </li>`;
      })}
    </ul>
    ${receipts.length > 0 && html`<div class="stack" style="--gap:8px">
      <h3 class="ca-h4">Ce que l'app a ajusté (7 jours)</h3>
      <ul class="list plain">
        ${receipts.map(r => html`<li key=${r.decision.id} class=${`row ca-receipt${r.decision.status === "annulee" ? " off" : ""}`}>
          <span class=${`tile ${r.decision.status === "annulee" ? "neutral" : ""}`} aria-hidden="true"><${Icon} name=${decIcon(r.decision.kind)} /></span>
          <span class="grow stack" style="--gap:2px">
            <span class="title ca-dec-title">${r.decision.title}</span>
            <span class="subline clamp3 wrap-any">${asSeenBy(r.text, client.firstName)}</span>
            <span class="xs muted">${r.decision.rule ? `${r.decision.rule} · ` : ""}${fmtAgo(r.decision.at, now)}</span>
            ${(r.canUndo || r.decision.status === "annulee") && html`<span class="ca-decrow-foot">
              ${r.decision.status === "annulee" ? html`<${Status} tone="neutral" icon="undo-2" label="Annulée" />` : html`<span></span>`}
              ${r.canUndo && html`<button type="button" class="btn ghost ca-tap ca-undo" onClick=${() => undo(r.decision)}
                aria-label=${`Annuler : ${r.decision.title}`}><${Icon} name="undo-2" />Annuler</button>`}
            </span>`}
          </span>
        </li>`)}
      </ul>
    </div>`}
  </div>`;
}
