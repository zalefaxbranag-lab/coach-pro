// @ts-check
// « Arrêter mon suivi » quand la personne s'entraînait déjà seule (E5-04) : ses deux historiques sont réunis, jamais l'un à la place de
// l'autre (src/engine/solo-merge.js) ; un essai fait dans la démo ne touche pas au vrai espace de quelqu'un, et ne se fait pas passer
// pour vrai (src/views/shared/spaces.js).
import { test, before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { fakeIndexedDB } from "../lib/fake-idb.js";
import { idbGet, idbKeys, idbSet, idbReadWorld, idbWriteWorld } from "../../src/lib/idb.js";
import { repair } from "../../src/lib/store.js";
import { addDays, tsAt } from "../../src/lib/dates.js";
import { HEALTH_IDS } from "../../src/domain/health.js";
import { simulate } from "../../src/demo/simulate.js";
import { DEMO_SEED } from "../../src/config.js";
import { buildSoloWorld } from "../../src/views/student/onboarding-solo.js";
import { decodeInvite, inviteWorld } from "../../src/views/shared/invite-link.js";
import { isTrialSolo, ownFollowUp, saveSoloFrom, soloSpace } from "../../src/views/shared/spaces.js";

/** @typedef {import("../../src/lib/types.js").World} World */

const TZ = "Europe/Paris", T = { timeout: 15000 };
/** @param {string} day @param {number} h @param {number} [mi] */
const at = (day, h, mi = 0) => tsAt(day, h, mi, TZ);
const MON = "2026-11-30"; // trois semaines avant : elle commence seule
const JOIN = "2026-12-14"; // puis un coach lui envoie son lien
const NO = Object.fromEntries(HEALTH_IDS.map(id => [id, false]));
const NB = / /g;

/** Une séance du jour prévue, faite en entier. @param {World} w @param {string} day @param {number} [h] @returns {World} */
function train(w, day, h = 18) {
  const id = w.me.clientId, plan = E.todayFor(w, id, at(day, h));
  assert.ok(plan && plan.sessionId, `rien de prévu le ${day}`);
  let n = E.startSession(w, { clientId: id, sessionId: plan.sessionId }, at(day, h));
  const log = E.sessionInProgress(n, id, at(day, h));
  assert.ok(log, `séance pas ouverte le ${day}`);
  const p = E.programFor(n, id), s = p && p.sessions.find(x => x.id === plan.sessionId);
  const item = s && s.blocks.flatMap(b => b.items)[0];
  assert.ok(item);
  n = E.logSet(n, { clientId: id, logId: /** @type {any} */ (log).id, itemId: item.id, set: 1, kg: 10, reps: 10 }, at(day, h, 10));
  const done = E.finishSession(n, { clientId: id, logId: /** @type {any} */ (log).id, rpe: 6 }, at(day, h, 40));
  assert.notEqual(done, n, `séance pas finie le ${day}`);
  return done;
}
/** Seule, trois séances, une pesée et sa forme. */
function alone() {
  let w = /** @type {World} */ (/** @type {any} */ (buildSoloWorld({ firstName: "Mila", goal: "remise_en_forme", level: "essentiel", days: 2, answers: NO, templateId: "tpl-fullbody-debutant", timezone: TZ }, at(MON, 9))));
  assert.ok(w);
  const open = w.me.clientId;
  w = train(w, MON);
  w = train(w, planned(w, addDays(MON, 1)));
  w = train(w, planned(w, addDays(MON, 7)));
  w = E.logWeight(w, { clientId: open, kg: 61.4 }, at(addDays(MON, 3), 7));
  return w;
}
/** Premier jour à partir de `from` où une séance est prévue. @param {World} w @param {string} from */
function planned(w, from) {
  for (let i = 0; i < 10; i++) { const k = addDays(from, i), t = E.todayFor(w, w.me.clientId, at(k, 9)); if (t && t.kind === "seance" && t.sessionId) return k; }
  throw new Error(`aucune séance après le ${from}`);
}
/** Le suivi arrivé par un lien : une séance, une pesée. */
function followed() {
  const inv = decodeInvite({ v: "2", c: "Léa", p: "Mila" });
  assert.ok(inv);
  let w = /** @type {World} */ (/** @type {any} */ (inviteWorld(/** @type {any} */ (inv), at(JOIN, 9), TZ)));
  const id = w.me.clientId, code = /** @type {any} */ (E.clientOf(w, id)).invite.code;
  w = E.acceptInvite(w, { code }, at(JOIN, 10));
  w = E.answerHealth(w, { clientId: id, answers: NO }, at(JOIN, 10));
  w = train(w, planned(w, JOIN));
  return E.logWeight(w, { clientId: id, kg: 60.2 }, at(addDays(JOIN, 4), 7));
}
const NOW = at("2026-12-21", 9);
/** @param {World} w @param {number} [now] */
const stop = (w, now = NOW) => /** @type {World} */ (E.soloWorldFrom(w, w.me.clientId, now));
/** @param {World} w */
const sessions = w => Object.values(w.days[w.me.clientId] || {}).flatMap(d => d.sessions || []);

test("les deux historiques sont réunis : séances, pesées, début, programme d'avant ; plus aucun coach", () => {
  const solo = alone(), lien = followed(), after = stop(lien);
  assert.equal(solo.me.clientId, "moi");
  assert.match(after.me.clientId, /^inv-/);
  assert.deepEqual([E.soloSessions(solo), E.soloSessions(after)], [3, 1]);
  const w = E.joinSolo(solo, after, NOW), me = w.clients[0], days = E.daysOf(w, me.id);
  assert.deepEqual([w.ns, w.coach, w.clients.length, w.me.clientId, me.id], ["solo", null, 1, after.me.clientId, after.me.clientId]);
  assert.equal(E.soloSessions(w), 4, "trois séances seule, une avec le coach");
  assert.deepEqual([days[addDays(MON, 3)]?.weight?.kg, days[addDays(JOIN, 4)]?.weight?.kg], [61.4, 60.2]);
  assert.equal(me.since, MON);
  assert.equal(w.createdAt, solo.createdAt);
  // Le programme du suivi continue ; celui d'avant reste, et ses jours se jugent avec son rythme.
  assert.equal(me.programId, after.clients[0].programId);
  const old = solo.clients[0].programId;
  assert.ok(w.programs.some(p => p.id === old && p.clientId === me.id));
  assert.equal(new Set(w.programs.map(p => p.id)).size, w.programs.length, "aucun programme en double");
  const past = (me.pastPrograms || []).find(p => p.programId === old);
  assert.deepEqual([past?.from, past?.to], [MON, addDays(JOIN, -1)]);
  assert.deepEqual(E.programsBefore(w, me.id, NOW).map(b => b.programId), [old], "elle peut y revenir");
  // Le monde réuni vit : il se répare sans rien perdre, il a une séance à venir, aucun texte ne parle d'un coach.
  const kept = repair(w, "solo");
  assert.equal(E.soloSessions(kept), 4);
  assert.deepEqual((kept.clients[0].pastPrograms || []).length, (me.pastPrograms || []).length);
  const synced = E.syncWorld(kept, NOW);
  assert.ok(E.todayFor(synced, me.id, NOW));
  assert.doesNotMatch(JSON.stringify(E.todayFor(synced, me.id, NOW)).replace(NB, " "), /Léa/);
});

test("« C'était une erreur », puis un second arrêt : rien n'est perdu, rien n'est compté deux fois", () => {
  const solo = alone(), lien = followed();
  const one = E.joinSolo(solo, stop(lien), NOW);
  // Elle note une séance dans son espace solo réuni, puis reprend le suivi et s'y entraîne encore.
  const seule = train(one, planned(one, "2026-12-21"));
  let back = E.rejoinCoach(E.leaveCoach(lien, { clientId: lien.me.clientId }, NOW), { clientId: lien.me.clientId }, at("2026-12-22", 9));
  assert.equal(E.clientOf(back, back.me.clientId)?.status, "actif");
  back = E.syncWorld(back, at("2026-12-22", 9));
  back = train(back, planned(back, "2026-12-26"));
  const two = E.joinSolo(seule, stop(back, at("2027-01-04", 9)), at("2027-01-04", 9));
  const ids = sessions(two).map(l => l.id);
  assert.equal(new Set(ids).size, ids.length, "aucune séance en double");
  assert.equal(E.soloSessions(two), 6, "3 seule + 1 suivie + 1 seule entre-temps + 1 suivie");
  const p = (two.clients[0].pastPrograms || []).map(e => `${e.programId}|${e.from}|${e.to}`);
  assert.equal(new Set(p).size, p.length, "aucun programme d'avant en double");
  // Un arrêt répété sans rien de neuf ne change plus rien.
  const three = E.joinSolo(two, stop(back, at("2027-01-04", 9)), at("2027-01-04", 9));
  assert.deepEqual(sessions(three).map(l => l.id).sort(), ids.slice().sort());
  assert.deepEqual(three.clients[0].pastPrograms, two.clients[0].pastPrograms);
  assert.deepEqual(three.clients[0].breaks, two.clients[0].breaks);
});

test("le même jour noté des deux côtés : la dernière pesée, une forme complète, tous les repas, un oui reste un oui", () => {
  const solo = alone(), day = JOIN, a = solo.me.clientId;
  let x = E.logWeight(solo, { clientId: a, kg: 60.9 }, at(day, 7));
  x = E.saveReadiness(x, { clientId: a, sleepH: 6, sleep: 1, energy: 1, pain: { zone: "genou", score: 2 } }, at(day, 7));
  x = E.setHabit(x, { clientId: a, habitId: "eau", done: true }, at(day, 8));
  x = E.logMeal(x, { clientId: a, text: "2 œufs" }, at(day, 8));
  let y = followed();
  const b = y.me.clientId;
  y = E.logWeight(y, { clientId: b, kg: 60.7 }, at(day, 11));
  y = E.saveReadiness(y, { clientId: b, sleep: 2, energy: 3 }, at(day, 12));
  y = E.logMeal(y, { clientId: b, text: "riz et poulet" }, at(day, 13));
  const w = E.joinSolo(x, stop(y), NOW), d = /** @type {any} */ (E.daysOf(w, w.me.clientId)[day]);
  assert.equal(d.weight.kg, 60.7);
  assert.deepEqual([d.readiness.sleep, d.readiness.energy, d.readiness.sleepH, d.readiness.pain?.zone], [2, 3, 6, "genou"]);
  assert.equal(d.meals.length, 2);
  assert.ok(Object.values(d.habits || {}).every(Boolean));
});

test("le coach n'avait pas encore donné de programme : celui d'avant reprend, sans jour manqué", () => {
  const solo = alone(), inv = decodeInvite({ v: "2", c: "Léa", p: "Mila", t: "-" });
  assert.ok(inv);
  let w = /** @type {World} */ (/** @type {any} */ (inviteWorld(/** @type {any} */ ({ ...inv, student: { .../** @type {any} */ (inv).student, templateId: "-" } }), at(JOIN, 9), TZ)));
  w = E.acceptInvite(w, { code: /** @type {any} */ (E.clientOf(w, w.me.clientId)).invite.code }, at(JOIN, 10));
  assert.equal(E.programFor(w, w.me.clientId), null);
  const j = E.syncWorld(E.joinSolo(solo, stop(w), NOW), NOW), me = j.clients[0];
  assert.equal(me.programId, solo.clients[0].programId);
  assert.equal(E.soloSessions(j), 3);
  assert.deepEqual(me.breaks, [{ from: JOIN, to: "2026-12-21" }]);
  assert.ok(E.todayFor(j, me.id, NOW));
});

test("un essai né de la démo n'est pas l'espace de quelqu'un", () => {
  const demo = simulate({ seed: DEMO_SEED, now: NOW }), julie = stop(demo), lien = followed();
  assert.deepEqual([isTrialSolo(julie), isTrialSolo(alone()), isTrialSolo(stop(lien)), isTrialSolo(demo), isTrialSolo(null)], [true, false, false, false, false]);
  assert.deepEqual([ownFollowUp(lien), ownFollowUp(demo), ownFollowUp(null)], [true, false, false]);
});

/* ═════════════ Rangé sur l'appareil ═════════════ */

const fake = fakeIndexedDB(), quiet = console.error;
before(() => { /** @type {any} */ (globalThis).indexedDB = fake.indexedDB; console.error = () => {}; });
after(() => { console.error = quiet; });
beforeEach(() => { for (const n of ["worlds", "blobs", "kv"]) fake.data.get(n)?.clear(); });
const photo = () => new Blob([Uint8Array.from([1, 2, 3])], { type: "image/jpeg" });
/** @param {World} w */
const keep = w => idbWriteWorld("solo", repair(w, "solo"));
const stored = async () => (await idbReadWorld("solo")).world;

test("rangé : le vrai espace et le vrai suivi ne font plus qu'un ; les photos d'avant restent", T, async () => {
  const solo = alone();
  await keep(solo);
  await idbSet("blobs", "solo:b_avant", photo());
  assert.deepEqual(await soloSpace(), { trial: false, sessions: 3 });
  assert.equal(await saveSoloFrom(stop(followed()), "demo", NOW), "reuni");
  const w = /** @type {any} */ (await stored());
  assert.equal(E.soloSessions(w), 4);
  assert.ok(await idbGet("blobs", "solo:b_avant"), "les fichiers de l'espace d'avant sont toujours là");
  assert.deepEqual(await soloSpace(), { trial: false, sessions: 4 });
});

test("rangé : « Arrêter mon suivi » essayé avec Julie ne touche pas au vrai espace", T, async () => {
  await keep(alone());
  const was = JSON.stringify(await stored()), rev = (await idbReadWorld("solo")).rev;
  assert.equal(await saveSoloFrom(stop(simulate({ seed: DEMO_SEED, now: NOW })), "demo", NOW), "garde");
  assert.equal(JSON.stringify(await stored()), was);
  assert.equal((await idbReadWorld("solo")).rev, rev, "rien n'a été écrit");
});

test("rangé : sans espace, l'essai se range ; il laisse la place, avec ses fichiers, à un vrai suivi", T, async () => {
  const demo = simulate({ seed: DEMO_SEED, now: NOW });
  assert.equal(await soloSpace(), null);
  assert.equal(await saveSoloFrom(stop(demo), "demo", NOW), "pret");
  assert.equal((await soloSpace())?.trial, true);
  await idbSet("blobs", "solo:b_essai", photo());
  // Un second essai remplace le premier : aucun mélange de deux élèves fictifs.
  const karim = /** @type {World} */ (E.soloWorldFrom(demo, "karim", NOW));
  assert.equal(await saveSoloFrom(karim, "demo", NOW), "pret");
  assert.equal(/** @type {any} */ (await stored()).me.clientId, "karim");
  assert.equal(await saveSoloFrom(stop(followed()), "demo", NOW), "pret");
  const w = /** @type {any} */ (await stored());
  assert.deepEqual([w.clients.length, w.clients[0].firstName, E.soloSessions(w)], [1, "Mila", 1]);
  assert.deepEqual((await idbKeys("blobs")).filter(k => String(k).startsWith("solo:")), [], "les fichiers de l'essai sont partis avec lui");
});

test("rangé : stockage plein, l'arrêt échoue et l'espace d'avant est intact", T, async () => {
  await keep(alone());
  const was = JSON.stringify(await stored());
  fake.faults.quota = true;
  try { await assert.rejects(saveSoloFrom(stop(followed()), "demo", NOW)); } finally { fake.faults.quota = false; }
  assert.equal(JSON.stringify(await stored()), was);
});
