// @ts-check
// Le lien entre le cycle et la séance, tel qu'il se voit : « avant, après » en chiffres, en pleine séance aussi, d'un cycle à l'autre, et
// chez le coach quand l'élève partage son ressenti. Pur : aucun écran ouvert.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { easeOf, feltSaid, cycleFeltShared } from "../../src/domain/cycle-day.js";
import { cycleCurve, curveSaid } from "../../src/views/student/cycle-insight.js";
import { asksCycle, cycleSaid } from "../../src/views/student/cycle-note.js";
import { easedLines } from "../../src/views/student/cycle-sheet.js";
import { modeWords, endModeLine } from "../../src/views/student/session-plan.js";
import { CYCLE_SHARES, cycleShareOf, cycleSeenLine, consentReceipt, isShared } from "../../src/views/student/privacy-scopes.js";
import { cycleLine, cyclePageOf, easedSaid } from "../../src/views/coach/client-cycle.js";
import { HEALTH_IDS } from "../../src/domain/health.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { tsAt, addDays } from "../../src/lib/dates.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const TZ = "Europe/Paris", MON = "2026-11-02";
/** @param {string} key @param {number} h @param {number} [m] */
const T = (key, h, m = 0) => tsAt(key, h, m, TZ);
/** @param {{ share?: string, template?: string }} [o] @returns {World} */
function nora(o = {}) {
  const t = T(MON, 8);
  /** @type {World} */
  const blank = { v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  const w = E.addClient(blank, { firstName: "Nora", level: "complet", timezone: TZ, id: "nora", sex: "F", templateId: o.template || "tpl-haut-bas" }, t);
  const n = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  return E.setCycleSettings(n, { clientId: "nora", enabled: true, regular: true, share: o.share || "rien" }, t);
}
/** @param {World} w @param {any} a @param {number} [at] */
const note = (w, a, at = T(MON, 9)) => E.logCycle(w, { clientId: "nora", ...a }, at);
const me = (/** @type {World} */ w) => /** @type {any} */ (E.clientOf(w, "nora"));

test("avant, après : les chiffres de la séance changent avec la réponse, et reviennent quand elle est retirée", () => {
  const w = nora(), t = T(MON, 10), rien = /** @type {any} */ (E.cycleEffect(w, "nora", t));
  assert.deepEqual([rien.sets.from, rien.minutes.from], [rien.sets.to, rien.minutes.to], "rien de noté : rien ne bouge");
  assert.equal(rien.swaps.length, 0);
  const dur = /** @type {any} */ (E.cycleEffect(note(w, { feel: 1, signs: ["crampes"] }), "nora", t));
  assert.equal(dur.by, true);
  assert.equal(dur.plan.mode, "prudente");
  assert.equal(dur.sets.from, rien.sets.from, "« avant » est la séance du programme");
  assert.ok(dur.sets.to < dur.sets.from, `${dur.sets.from} → ${dur.sets.to}`);
  assert.ok(dur.minutes.to < dur.minutes.from);
  const doux = /** @type {any} */ (E.cycleEffect(note(w, { feel: 1, signs: ["crampes", "fatigue"] }), "nora", t));
  assert.equal(doux.plan.mode, "legere");
  const back = note(note(w, { feel: 1, signs: ["crampes"] }), { feel: null, signs: [] }, T(MON, 9, 5));
  assert.deepEqual(/** @type {any} */ (E.cycleEffect(back, "nora", t)).sets, rien.sets);
});

test("pas de séance à faire : pas de carte (repos, commencée, faite)", () => {
  const w = note(nora(), { feel: 1 }), t = T(MON, 10);
  const run = E.startSession(w, { clientId: "nora" }, t);
  assert.equal(E.cycleEffect(run, "nora", t + 1000), null, "déjà commencée");
  const done = E.finishSession(run, { clientId: "nora", logId: /** @type {any} */ (run.days.nora[MON]).sessions[0].id }, t + 30 * 60000);
  assert.equal(E.cycleEffect(done, "nora", t + 31 * 60000), null, "déjà faite");
  const next = [...Array(6).keys()].map(i => T(addDays(MON, i + 1), 10)).find(at => /** @type {any} */ (E.todayFor(done, "nora", at)).kind !== "seance");
  if (next) assert.equal(E.cycleEffect(done, "nora", next), null, "jour de repos");
  assert.equal(E.cycleEffect(w, "personne", t), null);
});

test("énergie basse : elle ne compte qu'avec un signe coché (le coach, qui ne lit que le jour, ne devine rien)", () => {
  assert.equal(easeOf({ flow: "moyen" }, 1), null);
  assert.equal(easeOf({ signs: ["crampes"] }, 1)?.feel, 1);
});

test("la question se pose à qui la veut : suivi activé, lien pas coupé, pas pendant une grossesse", () => {
  const w = nora();
  assert.equal(asksCycle(me(w)), true);
  assert.equal(asksCycle(me(E.setCycleSettings(w, { clientId: "nora", adapt: false }, T(MON, 9)))), false);
  assert.equal(asksCycle(me(E.setCycleSettings(w, { clientId: "nora", enabled: false }, T(MON, 9)))), false);
  assert.equal(asksCycle(me(E.answerHealth(w, { clientId: "nora", answers: { ...Object.fromEntries(HEALTH_IDS.map(id => [id, false])), grossesse: true } }, T(MON, 9)))), false);
  assert.equal(asksCycle(null), false);
  assert.equal(cycleSaid({ flow: "moyen" }), false, "un flux n'est pas une réponse");
  assert.equal(cycleSaid({ signs: ["dos"] }), true);
});

test("en pleine séance : la suite s'allège, chaque changement a sa ligne, sans jargon", () => {
  const t = T(MON, 10), run = E.startSession(nora(), { clientId: "nora" }, t), was = /** @type {any} */ (E.todayFor(run, "nora", t + 1000));
  assert.equal(was.mode, "normale");
  const now = /** @type {any} */ (E.todayFor(note(run, { feel: 1, signs: ["crampes"], at: was.items[0].itemId }, t + 60000), "nora", t + 61000)), lines = easedLines(was, now).map(l => l.text);
  assert.ok(lines.includes("Une série de moins par exercice"), lines.join(" | "));
  assert.ok(lines.includes("Les charges ne montent pas"));
  for (const l of lines) assert.doesNotMatch(l, /^Cycle|undefined|\s\s/);
  assert.deepEqual(easedLines(was, was), [], "rien ne change : aucune ligne");
  // « Difficile », crampes ET fatigue une fois la séance ouverte : elle s'allège, dit sa raison, et reste une séance de travail (jamais « marche »).
  const worse = /** @type {any} */ (E.todayFor(note(run, { feel: 1, signs: ["crampes", "fatigue"] }, t + 60000), "nora", t + 61000));
  assert.deepEqual([worse.mode, worse.modeBy], ["prudente", "cycle"]);
  assert.match(worse.modeWhy, /^Crampes et fatigue aujourd'hui.*une série de moins/);
  assert.doesNotMatch(worse.modeWhy, /marche/);
});

test("les mots de la séance : adaptée ou douce, et un mot juste à la fin", () => {
  assert.equal(modeWords(/** @type {any} */ ({ modeBy: "cycle", mode: "prudente" })), "Séance adaptée à ta journée");
  assert.equal(modeWords(/** @type {any} */ ({ modeBy: "cycle", mode: "legere" })), "Séance douce, à ton rythme");
  assert.match(endModeLine(/** @type {any} */ ({ modeBy: "cycle", mode: "prudente" })) || "", /bravo/);
});

/** Trois cycles : jour 2 difficile à chaque fois, le reste bien. @param {number} n */
function cycles(n) {
  /** @type {Record<string, any>} */
  const D = {}, first = "2026-08-31";
  for (let c = 0; c < n; c++) for (let k = 0; k < 28; k += 1) {
    if (![0, 1, 2, 3, 8, 14, 20].includes(k)) continue;
    const d = addDays(first, c * 28 + k);
    D[d] = { date: d, sessions: k === 1 || k === 8 ? [{ id: `s${c}${k}`, status: "faite", sets: [] }] : [], cycle: { ...(k < 4 ? { flow: "moyen" } : {}), feel: k === 1 ? 1 : k === 0 ? 2 : 3 } };
  }
  return { D, today: addDays(first, n * 28 - 1) };
}
test("d'un cycle à l'autre : le jour qui revient dur est nommé, à l'élève et à son coach ; trop peu de notes : rien d'inventé", () => {
  const { D, today } = cycles(3), c = /** @type {any} */ (cycleCurve(D, today));
  assert.equal(c.cycles, 3);
  assert.deepEqual(c.hard, [2]);
  assert.equal(c.days[1].sessions, 3);
  assert.equal(c.days[1].period, true);
  assert.equal(c.days[8].period, false);
  assert.equal(curveSaid(c).title, "Ton jour 2 est souvent le plus dur.");
  assert.equal(curveSaid(c, true).title, "Son jour 2 est souvent le plus dur.");
  assert.match(curveSaid(c).sub, /3 cycles notés/);
  const un = cycles(1), one = /** @type {any} */ (cycleCurve(un.D, un.today));
  assert.deepEqual(one.hard, [], "une seule fois ne fait pas une règle");
  assert.match(curveSaid(one).title, /se dessine/);
  assert.match(curveSaid(one, true).title, /ses notes/);
  assert.equal(cycleCurve({}, today), null);
});

test("le partage à trois choix : rien, le jour, le jour et le ressenti ; chaque reçu dit vrai", () => {
  assert.deepEqual(CYCLE_SHARES.map(s => s.value), ["rien", "phase", "ressenti"]);
  assert.equal(cycleShareOf(/** @type {any} */ ({ cycle: "ressenti" })), "ressenti");
  assert.equal(cycleShareOf(/** @type {any} */ ({})), "rien");
  assert.equal(isShared(/** @type {any} */ ({ cycle: "ressenti" }), "cycle", true), true);
  assert.match(consentReceipt("cycle", "ressenti", "Léa"), /ressenti.*jamais les dates/);
  assert.doesNotMatch(consentReceipt("cycle", "phase", "Léa"), /ressenti/);
  assert.match(cycleSeenLine({ label: "Jour 2 du cycle, règles", feel: 1, signs: ["crampes"] }), /Jour 2/);
});

test("chez le coach : une ligne, et sa page seulement avec le ressenti ; l'effet sur la séance est dit, à faire puis faite", () => {
  const t = T(MON, 10), said = { flow: "moyen", feel: 1, signs: ["crampes", "fatigue"] };
  assert.equal(cycleLine(note(nora({ share: "rien" }), said), me(nora({ share: "rien" })), t), null);
  const jour = note(nora({ share: "phase" }), said);
  assert.deepEqual(cycleLine(jour, me(jour), t), { title: "Jour 1 du cycle, règles", sub: "", open: false });
  assert.equal(cyclePageOf(jour, me(jour), t), null);
  assert.equal(easedSaid(jour, me(jour), t), "", "l'effet non plus n'est pas dit sans le ressenti");
  const w = note(nora({ share: "ressenti" }), said), l = /** @type {any} */ (cycleLine(w, me(w), t));
  assert.equal(cycleFeltShared(me(w)), true);
  assert.equal(l.open, true);
  assert.match(l.sub, /^Difficile, crampes et fatigue\s: séance douce$/);
  assert.equal(feltSaid({ feel: 1, signs: ["crampes", "fatigue"] }), "difficile, crampes et fatigue");
  const run = E.startSession(w, { clientId: "nora" }, t), log = /** @type {any} */ (run.days.nora[MON]).sessions[0];
  const done = E.finishSession(run, { clientId: "nora", logId: log.id }, t + 20 * 60000), after = /** @type {any} */ (done.days.nora[MON]).sessions[0];
  if (after.status === "faite") assert.match(/** @type {any} */ (cycleLine(done, me(done), t + 21 * 60000)).sub, /séance douce faite$/);
  assert.equal(E.loggedForCycle(me(w), w.days.nora[MON], { mode: "legere" }), true);
  assert.equal(E.loggedForCycle(me(w), w.days.nora[MON], { mode: "normale" }), false, "gardée normale : rien à dire");
  assert.equal(E.loggedForCycle(me(w), { ...w.days.nora[MON], readiness: { pains: [{ zone: "genou", score: 6 }] } }, { mode: "legere" }), false, "une douleur décide : ce n'est pas le cycle");
});
