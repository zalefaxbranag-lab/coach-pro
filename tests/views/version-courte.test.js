// @ts-check
// « J'ai que 20 minutes », à l'écran : dans les autres actions de la séance du jour, le choix dans l'aperçu, la séance commencée courte, puis ce que
// l'historique de l'élève et la fiche du coach en disent. Jamais proposée un jour de repos, ni quand le coach ne la permet pas.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rendu } from "../rendu.js";
import { html } from "../../src/lib/html.js";
import { store } from "../../src/lib/store.js";
import { MemoryNav } from "../../src/lib/nav.js";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { DEMO_SEED } from "../../src/config.js";
import { tsAt } from "../../src/lib/dates.js";
import { checkVocabulary } from "../../src/ai/safety.js";
import { Screen } from "../../src/ui/screen.js";
import { StudentShell } from "../../src/views/student/shell.js";
import { ShortPick } from "../../src/views/student/short-ask.js";
import { progressWords, buildSteps, planRowSub } from "../../src/views/student/session-plan.js";
import { histLine } from "../../src/views/student/sessions.js";
import { HistorySheet } from "../../src/views/student/sessions-sheets.js";
import { TodaySection } from "../../src/views/coach/client-today.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Client} Client */
/** @typedef {import("../../src/engine/session.js").TodayPlan} TodayPlan */

const DAY = "2026-12-21", NOW = tsAt(DAY, 9, 30, "Europe/Paris");
const DEMO = simulate({ now: NOW, seed: DEMO_SEED });
/** @param {unknown} s */
const sp = s => String(s).replace(/[\u00a0\u202f]/g, " ").replace(/\s+/g, " ").trim();
/** @param {World} w @param {string} id */
const load = (w, id) => store.init(/** @type {any} */ ({ ...w, ns: "test", me: { clientId: id } })).catch(() => {});
const shell = (path = "") => rendu(() => html`<${MemoryNav} start=${`/eleve${path}`}><${Screen}><${StudentShell} base="/eleve" mode="demo" /><//><//>`);
/** @param {any} r @param {RegExp} re */
const button = (r, re) => r.nodes((/** @type {any} */ n) => n.type === "button" && re.test(sp(n.props["aria-label"] || n.text)));

/** Aujourd'hui, les autres actions de la carte du jour ouvertes (s'il y en a). */
const cardActions = async () => {
  const r = shell();
  if (button(r, /^Autres actions$/).length) await r.tap("Autres actions");
  return r;
};

test("autres actions de la séance du jour : la version courte et sa durée ; rien un jour de repos, ni si le coach ne la permet pas", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  await load(DEMO, "julie");
  const s = /** @type {TodayPlan} */ (E.shortVersion(DEMO, "julie", NOW));
  assert.equal(button(await cardActions(), new RegExp(`^Version courte : ${s.minutes} min`)).length, 1);
  await load(DEMO, "thomas");
  assert.equal(button(await cardActions(), /^Version courte/).length, 0, "repos : rien à raccourcir");
  await load(E.setCoachRules(DEMO, { rules: { short: false } }, NOW), "julie");
  assert.equal(button(await cardActions(), /^Version courte/).length, 0, "le coach ne la permet à personne");
  await load(E.updateClient(DEMO, { clientId: "julie", patch: { rules: { short: false } } }, NOW), "julie");
  assert.equal(button(await cardActions(), /^Version courte/).length, 0, "ni à cette élève");
  assert.doesNotMatch(sp(shell("/seance/aujourdhui?court=1").text()), /Durée de la séance|Courte ·/, "une adresse gardée ne contourne pas le coach");
});

test("l'aperçu : « En entier » ou « Courte », chacune avec sa durée ; ce qu'elle contient est dit, et le choix se reprend", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  await load(DEMO, "julie");
  const full = /** @type {TodayPlan} */ (E.todayFor(DEMO, "julie", NOW)), s = /** @type {TodayPlan} */ (E.shortVersion(DEMO, "julie", NOW));
  const r = shell("/seance/aujourdhui?court=1");
  assert.equal(button(r, new RegExp(`^En entier · ${full.minutes} min$`)).length, 1);
  assert.match(sp(r.text()), /Peu de temps : l'échauffement, puis 3 exercices, deux séries au plus\. Elle compte comme ta séance du jour\. Léa verra que c'est la version courte\./);
  assert.match(sp(r.text()), new RegExp(`${s.minutes} min · 3 exercices \\+ échauffement`));
  assert.equal(checkVocabulary(sp(r.text())).ok, true);
  await r.tap(/^En entier/);
  assert.doesNotMatch(sp(r.text()), /Peu de temps/);
  assert.match(sp(r.text()), new RegExp(`${full.minutes} min · 5 exercices`));
  await r.tap(/^Courte/);
  assert.match(sp(r.text()), /Peu de temps/);
});

test("un circuit au chrono : pas de « séries » qui n'existent pas", () => {
  const p = /** @type {any} */ (E.programFor(DEMO, "ines")), id = p.sessions.find((/** @type {any} */ x) => /^Circuit et gainage/.test(x.name)).id;
  const full = /** @type {TodayPlan} */ (E.todayFor(DEMO, "ines", NOW, { sessionId: id })), brief = /** @type {TodayPlan} */ (E.shortVersion(DEMO, "ines", NOW, { sessionId: id }));
  const said = sp(rendu(() => html`<${ShortPick} full=${full} brief=${brief} on=${true} seenBy=${null} onPick=${() => {}} />`).text());
  assert.match(said, /Peu de temps : l'échauffement, puis un circuit de 12 min\. Elle compte comme ta séance du jour\.$/);
});

test("les tours d'un circuit au chrono ne sont pas des séries prévues : jamais « série 12 sur 12 », barre pleine, avec le gainage devant soi", () => {
  /** @param {boolean} short */
  const run = short => {
    let w = E.startSession(DEMO, { clientId: "ines", short }, NOW), at = NOW;
    const plan = () => /** @type {TodayPlan} */ (E.todayFor(w, "ines", at)), id = /** @type {any} */ (plan().log).id;
    const lap = (/** @type {string} */ type, /** @type {number} */ n) => { for (const it of plan().items.filter(x => x.blockType === type)) { at += 20000; w = E.logSet(w, { clientId: "ines", logId: id, itemId: it.itemId, set: n, reps: 10 }, at); } };
    const said = (/** @type {any} */ o = {}) => { const p = plan(), pw = progressWords(p, p.setsDone, false, { warmup: false, part: E.timePart(p, at), ...o }); return { ...pw, value: Math.round(pw.value * 100) / 100 }; };
    return { lap, said, plan, coach: () => { const l = E.sessionInProgress(w, "ines", at); return E.liveWords(/** @type {any} */ (l)); } };
  };
  const whole = run(false);
  assert.deepEqual([whole.said({ laps: true }).text, whole.said().text], ["max de tours", "série 1 sur 9"]);
  const row = () => { const s = buildSteps(whole.plan()).find(x => x.kind === "amrap"); return planRowSub(/** @type {any} */ (s), "en_cours"); };
  assert.equal(row(), "Aucun tour noté");
  for (let n = 1; n <= 3; n++) whole.lap("amrap", n);
  assert.equal(row(), "3 tours complets");
  assert.deepEqual(whole.said(), { text: "série 1 sur 9", value: 0, label: "Séries faites" });
  whole.lap("circuit", 1);
  assert.deepEqual(whole.said(), { text: "série 4 sur 9", value: 0.33, label: "Séries faites" });
  assert.equal(whole.coach().text, "3 tours, 3 séries sur 9");
  assert.equal(progressWords(whole.plan(), whole.plan().setsDone, true, { warmup: false }).text, "exercice 5 sur 7", "en Essentiel : les quatre du circuit sont faits");
  // Rien d'autre qu'un chrono : ses tours, et la part du temps déjà passée.
  const brief = run(true);
  assert.deepEqual([brief.said().text, brief.coach().text], ["max de tours", "circuit au chrono en cours"]);
  for (let n = 1; n <= 2; n++) brief.lap("amrap", n);
  assert.deepEqual([brief.said().text, brief.coach().text], ["2 tours", "2 tours"]);
  assert.ok(brief.said().value > 0 && brief.said().value < 1);
});

test("« Commencer » la commence courte ; finie, l'élève et le coach lisent que c'était la version courte", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  await load(DEMO, "julie");
  const r = shell("/seance/aujourdhui?court=1");
  await r.tap("Commencer");
  // La forme du jour n'a pas encore été demandée : elle l'est ici, et se passe d'un toucher.
  if (!E.sessionInProgress(store.get(), "julie", NOW)) await r.tap("C'est parti");
  const live = E.sessionInProgress(store.get(), "julie", NOW);
  assert.ok(live && live.log.short === true, "commencée courte");
  let w = store.get();
  const plan = /** @type {TodayPlan} */ (E.todayFor(w, "julie", NOW + 1000));
  assert.ok(plan.short && plan.items.length > 0);
  for (const it of plan.items) for (const s of it.sets) w = E.logSet(w, { clientId: "julie", logId: live.log.id, itemId: it.itemId, set: s.set, ...(s.sec ? { sec: s.sec } : { reps: s.reps || 10 }), ...(s.kg ? { kg: s.kg } : {}) }, NOW + 60000);
  w = E.finishSession(w, { clientId: "julie", logId: live.log.id, rpe: 6 }, NOW + 20 * 60000);
  const log = /** @type {any} */ (E.daysOf(w, "julie")[DAY]).sessions.find((/** @type {any} */ x) => x.id === live.log.id), me = /** @type {Client} */ (E.clientOf(w, "julie"));
  assert.equal(log.status, "faite");
  const entry = { date: DAY, log, name: log.name, sets: 6, warm: 3, tonnage: 0, prs: 0, minutes: 20 };
  assert.match(sp(histLine(/** @type {any} */ (entry), DAY)), /^Aujourd'hui · version courte · 20 min/);
  await load(w, "julie");
  const mine = sp(rendu(() => html`<${MemoryNav} start="/eleve"><${Screen}><${HistorySheet} me=${me} w=${w} entry=${entry} mode="demo" base="/eleve" now=${NOW + 30 * 60000} onClose=${() => {}} /><//><//>`).text());
  assert.match(mine, /Faite Version courte/);
  const seen = sp(rendu(() => html`<${MemoryNav} start="/coach"><${Screen}><${TodaySection} w=${w} client=${me} now=${NOW + 30 * 60000} /><//><//>`).text());
  assert.match(seen, /version courte, faute de temps/i);
});
