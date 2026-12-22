// @ts-check
// RC-04, côté bilan : une élève qui dicte « j'ai mal dormi » sept matins sans jamais dire son énergie. Le bilan le dit (résumé,
// tuile, copilote, repli sans IA), avec ce qui manque ; rien n'en sort si la forme n'est pas partagée. Node:test, sans navigateur.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { addDays, tsAt } from "../../src/lib/dates.js";
import { checkinKpis } from "../../src/views/coach/checkin-step.js";
import { aiMetrics, bilanRequests, copilotFacts } from "../../src/views/coach/queue-ai.js";
import { shareableMetrics } from "../../src/views/coach/queue-logic.js";
import { autoSummary } from "../../src/ai/fallback.js";

const TZ = "Europe/Paris", ID = "n", MON = "2026-12-14";
/** @param {string} day @param {number} h */
const T = (day, h) => tsAt(day, h, 0, TZ);
/** @param {any} s */
const sp = s => String(s || "").replace(/[\u00a0\u202f]/g, " ");

/** Une semaine de réponses (une par jour), et son bilan. @param {any[]} answers @param {any} [client] */
function week(answers, client = {}) {
  const t0 = T(addDays(MON, -42), 7);
  /** @type {any} */
  let w = { v: 1, ns: "test", createdAt: t0, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.addClient(w, { firstName: "Nadia", level: "complet", timezone: TZ, id: ID, sex: "F", templateId: "tpl-fullbody-debutant", ...client }, t0);
  w = E.acceptInvite(w, { code: w.clients[0].invite.code }, t0);
  answers.forEach((a, i) => { if (a) w = E.saveReadiness(w, { clientId: ID, ...a }, T(addDays(MON, i), 8)); });
  const now = T(addDays(MON, 7), 9), c = w.clients[0];
  return { w, c, now, b: E.weeklyCheckin(c, E.programFor(w, ID), E.daysOf(w, ID), MON, E.rulesOf(w, ID), now) };
}
const BAD = Array(7).fill({ sleep: 1 });

test("sept nuits mauvaises, énergie jamais dite : le résumé et la tuile le disent, avec ce qui manque", () => {
  const { c, b } = week(BAD);
  assert.deepEqual(b.metrics.formHalf, { sleep: 1, sleepDays: 7 });
  assert.equal(b.metrics.readinessAvg, undefined);
  assert.match(sp(b.summary.text), /Nuits plutôt mauvaises \(7 notées\), énergie pas dite\./);
  const k = checkinKpis(b.metrics, c).find(x => x.key === "forme");
  assert.deepEqual([k && k.k, k && k.v, k && k.sub], ["Nuits de la semaine", "Mauvaises", "7 notées, énergie pas dite"]);
});

test("une seule nuit, l'énergie seule, les deux des jours différents, un seul jour complet : chaque mot est vrai", () => {
  const read = (/** @type {any[]} */ a) => { const { c, b } = week(a); const k = /** @type {any} */ (checkinKpis(b.metrics, c).find(x => x.key === "forme")); return [sp(b.summary.text), k && `${k.k} : ${k.v} (${k.sub})`]; };
  let [t, k] = read([null, { sleep: 1 }]);
  assert.match(t, /Une nuit notée \(mauvaise\), énergie pas dite\./); assert.equal(k, "Nuit notée : Mauvaise (une seule, énergie pas dite)");
  [t, k] = read([{ energy: 1 }, { energy: 2 }, { energy: 1 }]);
  assert.match(t, /Énergie basse \(3 jours\), nuits pas dites\./); assert.equal(k, "Énergie de la semaine : Basse (3 jours notés, nuits pas dites)");
  [t, k] = read([{ sleep: 3 }, { sleep: 3 }, { energy: 2 }]);
  assert.match(t, /Nuits plutôt bonnes \(2 notées\), énergie moyenne \(1 jour\)\./); assert.equal(k, "Nuits de la semaine : Bonnes (2 notées, énergie moyenne)");
  // Un jour complet et bon, six nuits mauvaises : jamais « forme du jour plutôt bonne en moyenne ».
  [t] = read([{ sleep: 3, energy: 3 }, ...Array(6).fill({ sleep: 1 })]);
  assert.doesNotMatch(t, /Forme du jour/); assert.match(t, /Nuits plutôt mauvaises \(7 notées\), énergie haute \(1 jour\)\./);
  // Surtout complète : la moyenne, comme avant.
  [t, k] = read([{ sleep: 2, energy: 2 }, { sleep: 2, energy: 2 }, { sleep: 1 }]);
  assert.match(t, /Forme du jour correcte en moyenne\./); assert.equal(k, "Forme de la semaine : Correcte (moyenne de sa forme du jour)");
});

test("pas partagée, ou partage coupé depuis : ni résumé, ni tuile, ni chiffres, ni copilote n'en disent rien", () => {
  const { w, c, now, b } = week(BAD);
  const chk = /** @type {any} */ ({ id: "chk", clientId: ID, week: MON, status: "valide", metrics: b.metrics, summary: b.summary, proposals: [] });
  const off = { ...c, consent: { ...(c.consent || {}), forme: false } }, wOff = { ...w, clients: [off], checkins: [chk] };
  const seen = E.coachCheckin(off, chk, addDays(MON, 7));
  assert.equal(/** @type {any} */ (seen.metrics).formHalf, undefined);
  assert.doesNotMatch(sp(seen.summary && seen.summary.text), /[Nn]uit|[Éé]nergie|[Ff]orme/);
  assert.equal(/** @type {any} */ (E.sharedMetrics(b.metrics, off)).formHalf, undefined);
  assert.equal(/** @type {any} */ (shareableMetrics(b.metrics, off)).formHalf, undefined);
  assert.equal(checkinKpis(b.metrics, off).find(x => x.key === "forme"), undefined);
  assert.doesNotMatch(JSON.stringify(bilanRequests(wOff, chk, off, now)), /[Nn]uit|énergie|formHalf|"forme"/);
  assert.doesNotMatch(copilotFacts(wOff, ID, T(addDays(MON, 6), 20)).join(" | "), /[Nn]uit|énergie/);
  // Partagée : le copilote la reçoit en clair, jamais dans un champ que le relais ne connaît pas.
  assert.match(copilotFacts(w, ID, T(addDays(MON, 6), 20)).join(" | "), /cette semaine : nuits plutôt mauvaises \(7 notées\), énergie pas dite/);
  const sent = /** @type {any} */ (aiMetrics(b.metrics));
  assert.equal(sent.formHalf, undefined); assert.equal(sent.forme, "nuits plutôt mauvaises (7 notées), énergie pas dite");
  assert.match(sp(autoSummary(sent, {}, "Nadia").text), /Nuits plutôt mauvaises \(7 notées\), énergie pas dite\./);
});

test("semaine allégée sur signaux : trois nuits mauvaises pèsent comme une forme basse", () => {
  // Quatre semaines pleines, séances très dures, puis une semaine de nuits mauvaises : deux signaux.
  let { w } = week([], {});
  const p = /** @type {any} */ (E.programFor(w, ID));
  w = E.updateProgram(w, { program: { ...p, schedule: { mode: "fixe", days: [1, 3, 5] } } }, T(addDays(MON, -42), 8));
  for (let i = -42; i < 7; i++) {
    const k = addDays(MON, i), ag = E.agendaFor(w, ID, T(k, 18));
    w = E.syncWorld(w, T(k, 7));
    if (i >= 0) w = E.saveReadiness(w, { clientId: ID, sleep: 1 }, T(k, 8));
    if (!ag || ag.today.kind !== "seance" || ag.today.optional) continue;
    w = E.startSession(w, { clientId: ID }, T(k, 18));
    const plan = E.todayFor(w, ID, T(k, 18) + 60000);
    let n = 0;
    for (const it of (plan ? plan.items : [])) for (const s of it.sets) w = E.logSet(w, { clientId: ID, itemId: it.itemId, ...(it.unit === "sec" ? { sec: 30 } : it.unit === "m" ? { m: 200 } : { reps: 10, ...(s.kg ? { kg: s.kg } : {}) }) }, T(k, 18) + 120000 + 30000 * n++);
    w = E.finishSession(w, { clientId: ID, rpe: 9 }, T(k, 19));
  }
  const c = w.clients[0], b = E.weeklyCheckin(c, E.programFor(w, ID), E.daysOf(w, ID), MON, { ...E.rulesOf(w, ID), deload: { mode: "signaux", every: 6 } }, T(addDays(MON, 7), 9));
  const d = b.proposals.find(x => x.kind === "semaine_allegee");
  assert.ok(d, `propositions : ${b.proposals.map(x => x.kind).join()} ; ${b.summary.text}`);
  assert.match(sp(d.why), /^Nuits mauvaises et séances très dures \(RPE 9\)/);
  assert.deepEqual(d.data.cites, ["forme"]);
});
