// @ts-check
// Ce que l'app annonce avant l'effort (ELV-01, ELV-06, P2) : les tours d'un circuit, la durée à l'accueil, dans l'aperçu, « À venir » et
// « Ton programme », et les titres « en douceur » ; toujours la séance qui se fera vraiment.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";
import { html } from "../../src/lib/html.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { Screen } from "../../src/ui/screen.js";
import { HEALTH_IDS } from "../../src/domain/health.js";
import { TEMPLATES } from "../../src/domain/templates.js";
import { recommendTemplates, equipmentOf, buildSoloWorld } from "../../src/views/student/onboarding-solo.js";
import { joinWorld, firstSession } from "../../src/views/student/onboarding.js";
import { createInvite } from "../../src/views/coach/invite-data.js";
import { PreBlock } from "../../src/views/student/session.js";
import { SessionPreviewSheet } from "../../src/views/student/sessions-sheets.js";
import { sessionEyebrow } from "../../src/views/student/session-plan.js";
import { planOn } from "../../src/views/student/first-offer.js";
import { planSentence } from "../../src/views/student/assistant-ctx.js";
import { rendu } from "../rendu.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/engine/session.js").TodayPlan} TodayPlan */

const TZ = "Europe/Paris", T0 = tsAt("2026-12-21", 9, 0, TZ), T1 = T0 + 3600000;
const NON = Object.fromEntries(HEALTH_IDS.map(id => [id, false]));
/** @param {string} id */
const template = id => /** @type {any} */ (TEMPLATES.find(t => t.id === id));
/** @param {{ level?: string, zones?: string[], answers?: any, place?: string }} [o] @returns {World} */
function nina({ level = "essentiel", zones = [], answers = NON, place = "corps" } = {}) {
  const blank = /** @type {any} */ ({ v: 1, ns: "test", createdAt: T0, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } });
  const w = createInvite(blank, /** @type {any} */ ({ firstName: "Nina", lastName: "", goal: "perte_de_poids", level, format: "distance", formula: "mensuel", price: 50, sessions: 10, templateId: "tpl-perte-poids-circuit", nutrition: "aucune", welcome: null, place }), "nina", T0);
  return joinWorld(w, /** @type {any} */ ({ clientId: "nina", firstName: "Nina", answers: zones.length ? { ...answers, os_articulations: true } : answers, zones, share: {} }), T0);
}
/** @param {World} w */
const me = w => /** @type {any} */ (E.clientOf(w, /** @type {any} */ (w.me).clientId || "nina"));
/** @param {World} w @param {number} [now] @param {any} [o] */
const plan = (w, now = T1, o = {}) => /** @type {TodayPlan} */ (E.todayFor(w, me(w).id, now, o));
/** @param {any} view */
const page = view => rendu(() => html`<${MemoryNav} start="/eleve"><${Screen}>${view}<//><//>`).text();
/** @param {TodayPlan} p @param {string} [level] */
const preview = (p, level = "essentiel") => p.blocks.map(b => page(html`<${PreBlock} block=${b} level=${level} progItem=${() => null} />`));

test("P2 : l'aperçu annonce les tours qui se feront, pas ceux du programme", () => {
  const w = nina(), p = plan(w), prog = /** @type {any} */ (E.programFor(w, "nina"));
  assert.ok(p.discovery, "la première séance est une version découverte");
  let circuits = 0;
  p.blocks.forEach((b, i) => {
    if (b.type !== "circuit") return;
    circuits++;
    const n = b.items[0].sets.length, was = prog.sessions.flatMap((/** @type {any} */ s) => s.blocks).find((/** @type {any} */ x) => x.id === b.id).rounds;
    assert.ok(n < was, `${n} tours sur ${was} écrits`);
    const said = preview(p)[i];
    assert.match(said, new RegExp(`Circuit · ${n} tours`));
    assert.ok(!said.includes(`${was} tours`), said);
  });
  assert.ok(circuits > 0);
  // « Chaque minute · 10 min » compte aussi ce qui se fera : autant de minutes que de séries.
  for (const s of prog.sessions) for (const b of plan(w, T1, { sessionId: s.id }).blocks) if (b.type === "emom") {
    const n = b.items.reduce((t, it) => t + it.sets.length, 0);
    assert.match(page(html`<${PreBlock} block=${b} level="essentiel" progItem=${() => null} />`), new RegExp(`Chaque minute · ${n} min`));
  }
});

test("à l'accueil, « 30 à 55 min par séance » est la durée des séances construites, avec son matériel et ses zones", () => {
  for (const place of /** @type {const} */ (["halteres", "corps", "salle"])) for (const zones of [[], ["bas_dos"], ["genou", "epaule"]]) {
    const answers = zones.length ? { ...NON, os_articulations: true } : NON;
    const list = recommendTemplates(/** @type {any} */ ({ goal: "perte_de_poids", level: "essentiel", days: 3, equipment: equipmentOf(place), answers, zones }));
    assert.ok(list.length, place);
    for (const p of list) {
      const w = /** @type {World} */ (buildSoloWorld(/** @type {any} */ ({ firstName: "Nora", goal: "perte_de_poids", level: "essentiel", days: 3, answers, zones, templateId: p.template.id, timezone: TZ, equipment: equipmentOf(place) }), T0));
      const prog = /** @type {any} */ (E.programFor(w, me(w).id)), mins = prog.sessions.map((/** @type {any} */ s) => plan(w, T1, { sessionId: s.id }).minutes);
      assert.deepEqual([...p.minutes], [Math.min(...mins), Math.max(...mins)], `${p.name} · ${place} · ${zones}`);
      assert.ok(p.minutes[1] <= 75, `${p.name} : ${p.minutes[1]} min`);
    }
  }
});

test("la même durée partout : carte de l'accueil, fiche d'une séance, « À venir », « Ton programme »", () => {
  for (const w of [nina(), nina({ zones: ["bas_dos"] }), nina({ level: "complet", answers: { ...NON, grossesse: true } })]) {
    const c = me(w), prog = /** @type {any} */ (E.programFor(w, c.id));
    const first = /** @type {any} */ (firstSession(w, c, T0)), p0 = plan(w, T0);
    if (first && first.today) assert.equal(first.minutes, p0.minutes);
    for (const s of prog.sessions) {
      const sheet = page(html`<${SessionPreviewSheet} base="/eleve" w=${w} me=${c} sessionId=${s.id} now=${T1} onClose=${() => {}} />`), p = plan(w, T1, { sessionId: s.id });
      assert.ok(sheet.includes(`${p.minutes} min`), `${s.name} : ${p.minutes} min — ${sheet.slice(0, 200)}`);
      assert.ok(!/undefined|NaN/.test(sheet));
    }
    for (const d of p0.agenda.days.filter(d => d.sessionId && d.date > "2026-12-21")) {
      const p = /** @type {TodayPlan} */ (planOn(w, c, { date: d.date, sessionId: d.sessionId, express: !!d.express }, T1));
      assert.ok((p.minutes || 0) > 0 && (p.minutes || 0) <= 60, `${d.date} : ${p.minutes} min`);
      if (talking(w)) assert.equal(p.mode, "legere", d.date);
    }
  }
});
/** « En parler d'abord » attend-il encore ? @param {World} w */
const talking = w => !!(plan(w).talk || plan(w).clearance);

test("« en douceur » au-dessus d'une séance seulement quand elle est douce, quelle qu'en soit la raison", () => {
  const answers = [NON, ...HEALTH_IDS.map(id => ({ ...NON, [id]: true })), ...HEALTH_IDS.map(id => ({ ...NON, [id]: null }))];
  for (const a of answers) for (const zones of [[], ["genou"]]) {
    const w = nina({ level: "complet", answers: a, zones }), p = plan(w), said = sessionEyebrow(p, { first: true, chosen: true, fallback: "Aujourd'hui" });
    if (/douceur/.test(said)) assert.equal(p.mode, "legere", `${JSON.stringify(a)} : ${said}`);
    if (p.mode === "legere") assert.match(said, /en douceur$/, JSON.stringify(a));
    if (/en douceur/i.test(p.modeWhy)) assert.notEqual(p.mode, "normale", p.modeWhy);
  }
});

test("l'assistant reçoit la vraie durée d'une version courte, pas « 20 min » écrit d'avance", () => {
  const solo = (/** @type {string[]} */ zones) => /** @type {World} */ (buildSoloWorld(/** @type {any} */ ({ firstName: "Nora", goal: "prise_de_muscle", level: "essentiel", days: 4, answers: zones.length ? { ...NON, os_articulations: true } : NON, zones, templateId: "tpl-haut-bas", timezone: TZ, equipment: equipmentOf("corps") }), T0));
  for (const [zones, min] of /** @type {[string[], number][]} */ ([[[], 20], [["bas_dos", "epaule"], 10]])) {
    const p = plan(solo(zones));
    assert.ok(p.discovery && p.minutes === min, `${zones} : ${p.minutes} min`);
    assert.match(planSentence(p), new RegExp(`\\(version découverte de ${min} min : `));
  }
});
