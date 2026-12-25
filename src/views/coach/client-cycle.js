// @ts-check
/* Fiche élève : « Cycle », pour qui partage son ressenti. Où en est son cycle, comment ça va aujourd'hui, ce que l'app a déjà changé à sa
   séance, et quels jours reviennent durs. Jamais une date ni le flux : l'élève ne les partage pas. */
import { html, useMemo } from "../../lib/html.js";
import { cap } from "../../lib/format.js";
import * as E from "../../engine/index.js";
import { cycleFeltShared, feltSaid } from "../../domain/cycle-day.js";
import { Button } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { cycleCurve, cycleStrip, curveSaid } from "../student/cycle-insight.js";
import { CycleRing, FeelCurve } from "../student/cycle-parts.js";
import { EffectBody } from "../student/cycle-note.js";
import { NB } from "../student/settings-words.js";
import { minuteOf } from "./queue-data.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */

/** La page s'ouvre-t-elle ? Seulement avec son ressenti : le jour seul tient sur la ligne de la fiche. @param {World} w @param {Client} c @param {number} now */
export const cyclePageOf = (w, c, now) => (cycleFeltShared(c) ? E.coachCycleView(w, c.id, now) : null);

/**
 * Ce que son ressenti a fait à la séance du jour, à faire ou faite : « séance douce ». "" : rien, ou pas partagé.
 * @param {World} w @param {Client} c @param {number} now
 */
export function easedSaid(w, c, now) {
  const plan = cycleFeltShared(c) ? E.todayFor(w, c.id, now) : null, day = plan && E.coachDaysOf(w, c.id)[plan.date];
  const done = (day && day.sessions || []).find((/** @type {any} */ l) => l && l.status === "faite" && E.loggedForCycle(c, day, l));
  const mode = done ? done.mode : plan && plan.kind === "seance" && plan.modeBy === "cycle" ? plan.mode : "";
  return !mode ? "" : `séance ${mode === "legere" ? "douce" : "adaptée"}${done ? " faite" : ""}`;
}

/** @param {{ w: World, client: Client, now: number, onWrite?: (() => void)|null }} props onWrite : null quand les messages sont déjà à l'écran */
export function CycleSection({ w, client, now, onWrite = null }) {
  const k = minuteOf(now), view = cyclePageOf(w, client, now), first = client.firstName || "Ton élève";
  const today = E.todayOf(client, now), days = E.coachDaysOf(w, client.id) || {};
  const info = useMemo(() => E.cycleInfo(client, days, today), [w, client.id, today]), fx = useMemo(() => E.cycleEffect(w, client.id, now), [w, client.id, k]);
  const curve = useMemo(() => cycleCurve(days, today, info.avgLength), [w, client.id, today]);
  // Partage arrêté pendant que la page est ouverte : elle le dit, et ne garde rien à l'écran.
  if (!view) return html`<p class="small sub">${first} ne partage pas son cycle.</p>`;
  const bleed = cycleStrip(days, today).filter(d => d.period && info.lastStart && d.date >= info.lastStart).length;
  const felt = feltSaid(view), eased = !!fx && fx.by && (fx.plan.mode !== "normale" || fx.swaps.length > 0), light = !!fx && fx.plan.mode === "legere", did = easedSaid(w, client, now);
  return html`<div class="ca-tabbody">
    <div class="card sc-cy-hero" role="group" aria-label=${view.label}>
      ${!info.paused && html`<${CycleRing} info=${info} flow=${bleed} />`}
      <div class="sc-cy-hero-t">
        <h3 class="h3">${info.paused ? view.label : !info.day ? "Pas de saisie récente" : info.inPeriod ? "Règles en cours" : "Hors règles"}</h3>
        <p class="small sub">${felt ? `Aujourd'hui${NB}: ${felt}.` : "Rien de noté aujourd'hui."}${!eased && did ? ` ${cap(did)}.` : ""}</p>
        ${onWrite && html`<${Button} kind="secondary" size="s" icon="message-circle" onClick=${onWrite}>Écrire<//>`}
      </div>
    </div>
    ${eased && fx && html`<div class="card pad sc-cy-fx eased">
      <div class="sc-cy-fx-top"><span class="tile rose" aria-hidden="true"><${Icon} name=${light ? "footprints" : "wand-sparkles"} /></span>
        <div class="grow stack" style="--gap:2px"><span class="sc-cy-fx-k">${light ? "Séance douce aujourd'hui" : "Séance adaptée aujourd'hui"}</span><h3 class="h3 wrap-any">${fx.plan.name}</h3></div></div>
      <${EffectBody} fx=${fx} />
      <p class="small sub">C'est déjà fait dans son app. Son programme, lui, ne change pas.</p>
    </div>`}
    ${curve && html`<div class="card pad stack" style="--gap:12px">
      <div class="stack" style="--gap:3px"><p class="sc-obs">${curveSaid(curve, true).title}</p>
        <p class="small sub">${curveSaid(curve, true).sub}${curve.hard.length ? " Évite d'y mettre sa plus grosse séance." : ""}</p></div>
      ${curve.noted > 1 && html`<${FeelCurve} curve=${curve} day=${info.day} coach />`}
    </div>`}
  </div>`;
}

/** La ligne de la fiche, dans « Aujourd'hui » : le jour, et comment ça va si c'est partagé. @param {World} w @param {Client} c @param {number} now */
export function cycleLine(w, c, now) {
  const v = E.coachCycleView(w, c.id, now), did = v ? easedSaid(w, c, now) : "";
  return v && { title: v.label, sub: cap([feltSaid(v), did].filter(Boolean).join(`${NB}: `)), open: cycleFeltShared(c) };
}
