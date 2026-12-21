// @ts-check
// Mémos et raccourcis ajoutés pour garder simulate() aussi rapide qu'avant : chacun doit rendre exactement les mêmes
// réponses que le calcul complet (copies de modèle, marques, clés de jour, jours avec séance, semaine allégée, numéros
// de série, espaces des brouillons).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach, simulate } from "../../src/demo/simulate.js";
import { cloneForClient, repairProgram, templateSig, headSig, structureSig } from "../../src/domain/program.js";
import { getTemplate } from "../../src/domain/templates.js";
import { isKey as libIsKey, tsAt } from "../../src/lib/dates.js";
import { isKey, hasCounted, logsOf, countsForAgenda } from "../../src/engine/util.js";
import { addBestLog, beatsRecord, bestsBeforeSet } from "../../src/engine/progression.js";
import { isDeloadWeek } from "../../src/engine/session.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Program} Program */
/** @typedef {import("../../src/lib/types.js").Checkin} Checkin */

const TZ = "Europe/Paris";
/** @param {string} day @param {number} h @param {number} [m] */
const T = (day, h, m = 0) => tsAt(day, h, m, TZ);

test("copie d'un modèle : chaque copie est neuve, le modèle ne bouge pas, un modèle changé est relu", () => {
  const tpl = /** @type {Program} */ (getTemplate("tpl-fullbody-debutant"));
  const before = JSON.stringify(tpl);
  const a = cloneForClient(tpl, { clientId: "c1", id: "x1", now: 5 });
  // Ce que donnait la copie complète : modèle réparé, copié, avec l'empreinte de chaque exercice.
  const fixed = repairProgram(tpl);
  assert.deepEqual(a.templateItems, templateSig(fixed));
  assert.deepEqual(a.templateHead, headSig(fixed), "empreinte du nom, de la durée, des notes, de l'objectif et du niveau du modèle");
  assert.deepEqual(a.templateSessions, structureSig(fixed), "empreinte de structure : séances, blocs et ordre");
  const bare = { templateItems: undefined, templateHead: undefined, templateSessions: undefined };
  assert.deepEqual({ ...a, ...bare }, { ...JSON.parse(JSON.stringify(fixed)), id: "x1", templateId: tpl.id, templateVersion: 1, clientId: "c1", version: 1, updatedAt: 5, ...bare });
  // Modifier une copie en profondeur ne touche ni le modèle, ni la copie suivante.
  a.sessions[0].name = "Modifiée";
  a.sessions[0].blocks[0].items[0].kg = 999;
  /** @type {any} */ (a.templateItems)[a.sessions[0].blocks[0].items[0].id] = "zz";
  /** @type {any} */ (a.templateHead).weeks = "99";
  /** @type {any} */ (a.templateSessions)[0].blocks[0].items.push("zz");
  const b = cloneForClient(tpl, { clientId: "c1", id: "x1", now: 5 });
  assert.deepEqual(b.templateHead, headSig(fixed));
  assert.deepEqual(b.templateSessions, structureSig(fixed), "chaque copie a sa propre empreinte de structure");
  assert.equal(JSON.stringify(tpl), before);
  assert.notEqual(b.sessions[0].name, "Modifiée");
  assert.equal(b.sessions[0].blocks[0].items[0].kg, undefined);
  assert.deepEqual(b.templateItems, templateSig(fixed));
  assert.notEqual(b.sessions, a.sessions);
  // Nouvel objet modèle (comme après updateProgram) : relu.
  const renamed = { ...tpl, name: "Corps entier, version coach", version: 2 };
  assert.equal(cloneForClient(renamed, { clientId: "c1" }).name, "Corps entier, version coach");
  assert.equal(cloneForClient(renamed, { clientId: "c1" }).templateVersion, 2);
  assert.deepEqual(cloneForClient(renamed, { clientId: "c1" }).templateHead, headSig(repairProgram(renamed)));
  assert.notEqual(headSig(repairProgram(renamed)).name, headSig(fixed).name);
  // Même objet modifié sur place (à éviter) : la version ou la liste des séances changent, la copie suit.
  /** @type {Program} */
  const own = JSON.parse(before);
  assert.equal(cloneForClient(own, { clientId: "c2" }).sessions.length, tpl.sessions.length);
  own.sessions = own.sessions.slice(0, 1);
  own.version = 3;
  const c = cloneForClient(own, { clientId: "c2" });
  assert.equal(c.sessions.length, 1);
  assert.equal(c.templateVersion, 3);
  assert.deepEqual(Object.keys(/** @type {any} */ (c.templateItems)), Object.keys(templateSig(repairProgram(own))));
  assert.deepEqual(c.templateSessions, structureSig(repairProgram(own)));
  // Nom, durée ou notes changés sur place, même version : l'empreinte d'en-tête suit aussi.
  own.weeks = 11;
  own.name = "Full body maison";
  const d = cloneForClient(own, { clientId: "c2" });
  assert.equal(d.name, "Full body maison");
  assert.deepEqual(d.templateHead, headSig(repairProgram(own)));
  assert.equal(/** @type {any} */ (d.templateHead).weeks, "11");
  // Objectif ou niveau changés sur place : l'empreinte d'en-tête suit aussi.
  own.level = "expert";
  assert.equal(/** @type {any} */ (cloneForClient(own, { clientId: "c2" }).templateHead).level, "expert");
});

test("marques : deux séances retenues suffisent, le record reste exigé après deux séances passées", () => {
  const logs = new Set();
  addBestLog(logs, "a");
  assert.equal(logs.size, 1);
  addBestLog(logs, "a");
  assert.equal(logs.size, 1);
  for (const id of ["b", "c", "d", "e"]) addBestLog(logs, id);
  assert.deepEqual([...logs], ["a", "b"]);
  const set = /** @type {any} */ ({ itemId: "i", set: 1, at: 0, exerciseId: "squat", kg: 62.5, reps: 5 });
  assert.equal(beatsRecord(set, { kg: 60, repsAtKg: 5, reps: 0, sec: 0, logs: new Set(["a"]) }), false, "une seule séance passée : pas de record");
  assert.equal(beatsRecord(set, { kg: 60, repsAtKg: 5, reps: 0, sec: 0, logs }), true);
  // Un long historique : les marques avant une série ne gardent que deux séances, et les records tombent comme avant.
  /** @type {Record<string, any>} */
  const days = {};
  const keys = ["2026-10-05", "2026-10-07", "2026-10-09", "2026-10-12", "2026-10-14", "2026-10-16", "2026-10-19", "2026-10-21"];
  keys.forEach((k, i) => { days[k] = { date: k, sessions: [{ id: `l${i}`, sessionId: "s", status: "faite", sets: [{ itemId: "i", set: 1, at: T(k, 18), exerciseId: "squat", kg: 50 + 2.5 * i, reps: 5 }] }] }; });
  const b = bestsBeforeSet(days, "2026-10-23", "squat", T("2026-10-23", 18));
  assert.equal(b.kg, 50 + 2.5 * 7);
  assert.equal(b.logs.size, 2);
  assert.equal(beatsRecord({ ...set, kg: 70 }, b), true);
  assert.equal(beatsRecord({ ...set, kg: 67.5 }, b), false);
});

test("clé de jour (moteur, en mémo) : mêmes réponses que lib/dates, appel après appel", () => {
  const cases = ["2026-02-28", "2026-02-30", "2024-02-29", "2025-02-29", "2026-1-01", "2026-12-20 ", "", "abcd-ef-gh", "2026-13-01", "1999-12-31"];
  for (let round = 0; round < 3; round++) {
    for (const k of cases) assert.equal(isKey(k), libIsKey(k), k);
    for (const v of [null, undefined, 20260101, {}, ["2026-01-01"]]) assert.equal(isKey(/** @type {any} */ (v)), false);
  }
});

test("jour avec une séance qui compte : même réponse que logsOf(day).some(countsForAgenda)", () => {
  const days = [
    undefined, {}, { sessions: [] }, { sessions: [null, 3, "x"] }, { sessions: "oui" },
    { sessions: [{ id: "a", status: "abandonnee", sets: [] }] },
    { sessions: [{ id: "a", status: "en_cours", sets: [null] }] },
    { sessions: [{ id: "a", status: "en_cours", sets: [{ itemId: "i", set: 1, at: 0, reps: 5 }] }] },
    { sessions: [{ id: "a", status: "abandonnee", sets: [] }, { id: "b", status: "faite", sets: [] }] },
  ];
  for (const d of days) assert.equal(hasCounted(/** @type {any} */ (d)), logsOf(/** @type {any} */ (d)).some(countsForAgenda), JSON.stringify(d));
});

test("semaine allégée : du lundi au dimanche de la semaine approuvée, pas avant ni après, pour cet élève seulement", () => {
  /** @type {any[]} */
  const decisions = [
    { id: "d1", clientId: "alex", kind: "semaine_allegee", status: "approuvee", data: { week: "2026-12-07" } },
    { id: "d2", clientId: "alex", kind: "semaine_allegee", status: "proposee", data: { week: "2026-12-14" } },
    { id: "d3", clientId: "sam", kind: "semaine_allegee", status: "approuvee", data: { week: "2026-11-30" } },
  ];
  for (const k of ["2026-12-07", "2026-12-09", "2026-12-13"]) assert.equal(isDeloadWeek(decisions, "alex", k), true, k);
  for (const k of ["2026-12-06", "2026-12-14", "2026-12-16"]) assert.equal(isDeloadWeek(decisions, "alex", k), false, k);
  assert.equal(isDeloadWeek(decisions, "alex", "2026-12-01"), false, "la semaine approuvée d'un autre élève");
  assert.equal(isDeloadWeek(decisions, "sam", "2026-12-06"), true);
  assert.equal(isDeloadWeek([], "alex", "2026-12-09"), false);
  assert.equal(isDeloadWeek(null, "alex", "2026-12-09"), false);
});

test("séries notées en plusieurs fois : numérotées à la suite pour chaque exercice", () => {
  const day = "2026-12-07", t = T(day, 9);
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.addClient(w, { firstName: "Alex", level: "complet", timezone: TZ, id: "alex", templateId: "tpl-fullbody-debutant" }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  const t0 = T(day, 18);
  let n = E.startSession(w, { clientId: "alex" }, t0);
  const plan = /** @type {any} */ (E.todayFor(n, "alex", t0 + 60000));
  const [a, b] = plan.items.filter((/** @type {any} */ it) => it.unit === "reps").map((/** @type {any} */ it) => it.itemId);
  n = E.logSets(n, { clientId: "alex", sets: [{ itemId: a, reps: 10 }, { itemId: b, reps: 10 }, { itemId: a, reps: 9 }] }, t0 + 120000);
  n = E.logSets(n, { clientId: "alex", sets: [{ itemId: a, reps: 8 }] }, t0 + 240000);
  n = E.logSet(n, { clientId: "alex", itemId: b, reps: 9 }, t0 + 300000);
  const sets = /** @type {any} */ (E.daysOf(n, "alex"))[day].sessions[0].sets;
  assert.deepEqual(sets.map((/** @type {any} */ s) => [s.itemId === a ? "a" : "b", s.set]), [["a", 1], ["b", 1], ["a", 2], ["a", 3], ["b", 2]]);
});

test("brouillon de bilan : espaces normalisées (citation sur plusieurs lignes, espace fine des milliers)", () => {
  const now = Date.parse("2026-12-20T09:30:00Z");
  const w = simulate({ now });
  const ines = /** @type {Checkin} */ (w.checkins.find(k => k.id === "chk_ines_2026-12-07"));
  const k = { ...ines, answers: { ...ines.answers, hard: "Le  poids\nne bouge\u00a0plus   " } };
  const t = E.draftFor({ ...w, checkins: w.checkins.map(x => (x.id === ines.id ? k : x)) }, { type: "bilan", clientId: "ines", ref: { checkinId: k.id } }, now);
  assert.match(t, /Tu m'as écrit « Le poids ne bouge plus » : /);
  assert.doesNotMatch(t, /[^\S ]| {2}/, t);
  // Antoine, baisse de calories approuvée : « 2 350 kcal » avec une espace simple, comme le reste du texte.
  const chk = /** @type {Checkin} */ (w.checkins.filter(c => c.clientId === "antoine" && c.status === "a_valider").pop());
  const did = chk.proposals.find(id => id.startsWith("dec_antoine_calories_"));
  const y = E.approveDecision(w, { decisionId: did }, now);
  const d = E.draftFor(y, { type: "bilan", clientId: "antoine", ref: { checkinId: chk.id } }, now);
  assert.match(d, /2 350 kcal/);
  assert.doesNotMatch(d, /[^\S ]| {2}/, d);
});
