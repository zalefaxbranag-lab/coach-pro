// Mon cycle : bande des 5 semaines, débuts de règles, observation, longue absence, effacement (cycle-insight.js). Pur.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { addDays } from "../../src/lib/dates.js";
import {
  periodStarts, cycleStrip, isHardSession, cycleObservation, daysSinceLastPeriod, longGap, flowLabel, feelLabel,
} from "../../src/views/student/cycle-insight.js";

const TODAY = "2026-12-20"; // dimanche

/** Règles de `len` jours à partir de chaque début. @param {string[]} starts @param {number} [len] */
function periods(starts, len = 5) {
  /** @type {Record<string, any>} */
  const days = {};
  for (const s of starts) for (let i = 0; i < len; i++) { const k = addDays(s, i); days[k] = { date: k, sessions: [], cycle: { flow: i < 2 ? "moyen" : "leger" } }; }
  return days;
}
/** @param {string} id @param {number} rpe */
const session = (id, rpe) => ({ id, sessionId: "s", name: "Séance", mode: "normale", status: "faite", startedAt: 0, sets: [], rpe, by: "eleve", subs: [] });

test("débuts de règles : un jour avec flux précédé de deux jours sans flux", () => {
  const days = periods(["2026-10-05", "2026-11-02", "2026-11-30"]);
  assert.deepEqual(periodStarts(days), ["2026-10-05", "2026-11-02", "2026-11-30"]);
  // Un jour « aucun » au milieu ne crée pas de faux début s'il n'y a qu'un jour sans flux.
  const d2 = { ...days, "2026-11-04": { date: "2026-11-04", sessions: [], cycle: { flow: "aucun" } } };
  assert.deepEqual(periodStarts(d2), ["2026-10-05", "2026-11-02", "2026-11-30"]);
  assert.deepEqual(periodStarts(null), []);
});

test("même début que le moteur (cycleInfo)", () => {
  const days = periods(["2026-10-25", "2026-11-22"]);
  const client = /** @type {any} */ ({ id: "x", cycle: { enabled: true, regular: true, share: "rien" }, timezone: "Europe/Paris" });
  const info = E.cycleInfo(client, days, TODAY);
  assert.equal(info.lastStart, periodStarts(days).at(-1));
  assert.equal(info.day, 29);
  assert.equal(info.inPeriod, false);
  assert.equal(info.nextPeriod, addDays("2026-11-22", 28));
});

test("bande : 35 jours, 5 semaines du lundi au dimanche, jusqu'à la semaine en cours", () => {
  const days = periods(["2026-11-30"]);
  days[TODAY] = { date: TODAY, sessions: [], cycle: { flow: "aucun", feel: 1 } };
  const s = cycleStrip(days, TODAY);
  assert.equal(s.length, 35);
  assert.equal(s[0].date, "2026-11-16");
  assert.equal(s[0].weekday, 1);
  assert.equal(s[34].date, TODAY);
  assert.equal(s[34].weekday, 7);
  assert.equal(s.filter(d => d.today).length, 1);
  assert.equal(s.filter(d => d.period).length, 5);
  assert.equal(s.find(d => d.date === "2026-11-30")?.start, true);
  assert.equal(s[34].logged, true);
  assert.equal(s[34].period, false);
  assert.equal(s[34].feel, 1);
  // Un mercredi : les jours suivants de la semaine sont « à venir ».
  const w = cycleStrip({}, "2026-12-16");
  assert.equal(w.filter(d => d.future).length, 4);
  assert.ok(w.every(d => !d.logged));
});

test("séance « dure »", () => {
  assert.equal(isHardSession(session("a", 8)), true);
  assert.equal(isHardSession(session("a", 6)), false);
  assert.equal(isHardSession({ ...session("a", 6), sets: [{ feel: "dur" }, { feel: "dur" }, { feel: "correct" }] }), true);
  assert.equal(isHardSession({ ...session("a", 6), sets: [{ feel: "dur" }] }), false);
  assert.equal(isHardSession({ ...session("a", 9), status: "abandonnee" }), false);
  assert.equal(isHardSession(null), false);
});

test("observation : rien avant deux cycles notés", () => {
  assert.equal(cycleObservation(periods(["2026-11-30"]), TODAY), null);
  assert.equal(cycleObservation({}, TODAY), null);
});

test("observation : séances dures avant les règles", () => {
  const days = periods(["2026-10-05", "2026-11-02", "2026-11-30"]);
  // Séances dures dans les 3 jours avant chaque début, faciles ailleurs.
  for (const s of ["2026-10-05", "2026-11-02", "2026-11-30"]) {
    const k = addDays(s, -2);
    days[k] = { date: k, sessions: [session(`h${k}`, 9)] };
  }
  for (const k of ["2026-10-12", "2026-10-15", "2026-10-20", "2026-11-10", "2026-11-14", "2026-12-08", "2026-12-12"]) days[k] = { date: k, sessions: [session(`e${k}`, 5)] };
  const o = cycleObservation(days, TODAY);
  assert.equal(o?.pattern, "dur_avant");
  assert.equal(o?.cycles, 3);
  assert.match(o?.text || "", /3 jours avant tes règles/);
});

test("observation : énergie plus basse pendant les règles, sinon « pas de lien net »", () => {
  const days = periods(["2026-10-05", "2026-11-02"]);
  for (const [k, d] of Object.entries(days)) days[k] = { ...d, readiness: { at: 0, sleep: 2, energy: 1, pain: null } };
  for (const k of ["2026-10-14", "2026-10-18", "2026-10-22", "2026-10-26", "2026-11-12", "2026-11-16"]) days[k] = { date: k, sessions: [], readiness: { at: 0, sleep: 2, energy: 3, pain: null } };
  assert.equal(cycleObservation(days, TODAY)?.pattern, "energie_regles");
  const flat = periods(["2026-10-05", "2026-11-02"]);
  const o = cycleObservation(flat, TODAY);
  assert.equal(o?.pattern, "aucun");
  assert.match(o?.text || "", /Pas de lien net/);
});

test("longue absence de règles : seulement si le cycle est déclaré régulier", () => {
  const days = periods([addDays(TODAY, -100)]);
  assert.equal(daysSinceLastPeriod(days, TODAY), 100);
  assert.equal(longGap({ enabled: true, regular: true }, days, TODAY), true);
  assert.equal(longGap({ enabled: true, regular: false }, days, TODAY), false);
  assert.equal(longGap({ enabled: false, regular: true }, days, TODAY), false);
  assert.equal(longGap({ enabled: true, regular: true }, periods([addDays(TODAY, -60)]), TODAY), false);
  assert.equal(longGap({ enabled: true, regular: true }, {}, TODAY), false);
  assert.equal(daysSinceLastPeriod({}, TODAY), null);
});

test("« Désactiver et tout effacer » (commande du moteur) : plus aucune note de cycle, le reste de la journée est gardé", () => {
  const days = periods(["2026-11-30"]);
  days["2026-12-01"] = { ...days["2026-12-01"], readiness: { at: 0, sleep: 3, energy: 2, pain: null } };
  const w = /** @type {any} */ ({ v: 1, ns: "solo", coach: null, clients: [{ id: "julie", firstName: "Julie" }], me: { clientId: "julie" },
    programs: [], days: { julie: days, autre: periods(["2026-11-30"]) }, messages: [], checkins: [] });
  const snapshot = JSON.stringify(w);
  const n = /** @type {any} */ (E.clearCycleDays(w, { clientId: "julie" }, 0));
  assert.equal(JSON.stringify(w), snapshot);
  assert.ok(Object.values(n.days.julie || {}).every((/** @type {any} */ d) => !d.cycle));
  assert.equal(n.days.julie["2026-12-01"].readiness.energy, 2);
  assert.equal(periodStarts(n.days.julie).length, 0);
});

test("libellés", () => {
  assert.equal(flowLabel("leger"), "Léger");
  assert.equal(flowLabel(undefined), "");
  assert.equal(feelLabel(1), "Difficile");
  assert.equal(feelLabel(3), "Bien");
});
