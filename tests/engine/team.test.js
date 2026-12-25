// @ts-check
// L'élan du coach : la semaine de ses élèves, ce qui mérite un bravo, les paliers. Rien d'inventé, personne montré du doigt, et jamais un
// bravo à côté d'un signe ou d'une douleur forte.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { HEALTH_IDS } from "../../src/domain/health.js";
import { demoCoach, simulate } from "../../src/demo/simulate.js";
import { tsAt, addDays } from "../../src/lib/dates.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const TZ = "Europe/Paris", MON = "2026-11-02";
/** @param {string} key @param {number} [h] */
const T = (key, h = 12) => tsAt(key, h, 0, TZ);
/** @param {number} i */
const D = i => addDays(MON, i);

let ids = 0;
/** @param {string} date @param {any} [o] une séance faite ce jour-là */
const done = (date, o = {}) => {
  const id = `l${++ids}`, sets = o.sets || [{ exerciseId: "squat", kg: 50, reps: 10 }];
  return { sessions: [{ id, sessionId: "", name: "Séance", status: "faite", startedAt: T(date, 18), endedAt: T(date, 19), sets: sets.map((/** @type {any} */ s, /** @type {number} */ i) => ({ itemId: `i${i}`, set: 1, at: T(date, 18) + i, ...s })) }] };
};
/** Un record : la charge monte. @param {string} date @param {number} kg */
const pr = (date, kg) => done(date, { sets: [{ exerciseId: "squat", kg, reps: 10, pr: true }] });
/** Un coach et ses élèves arrivés, deux séances libres par semaine et plus ; leurs journées sont écrites à la main. @param {Record<string, any>} days @param {any} [coach] @returns {World} */
function team(days, coach = {}) {
  const t = T(D(-28), 8);
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: t, coach: { ...demoCoach(), ...coach }, clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  for (const id of Object.keys(days)) {
    w = E.addClient(w, { firstName: id[0].toUpperCase() + id.slice(1), level: "complet", timezone: TZ, id, templateId: "tpl-haut-bas" }, t);
    w = E.acceptInvite(w, { code: /** @type {any} */ (/** @type {any} */ (w.clients.find(c => c.id === id)).invite).code }, t);
  }
  return { ...w, days };
}
/** @param {World} w @param {string} id @param {any} more @returns {World} */
const edit = (w, id, more) => ({ ...w, clients: w.clients.map(c => (c.id === id ? { ...c, ...more } : c)) });
/** @param {import("../../src/engine/team.js").Team} t */
const who = t => t.shines.map(s => s.clientId);

test("la semaine de tous, jour par jour : faites, à venir, prévues, et celle d'avant", () => {
  const w = team({
    ana: { [D(-7)]: done(D(-7)), [D(-5)]: done(D(-5)), [D(0)]: done(D(0)), [D(2)]: done(D(2)) },
    ben: { [D(-6)]: done(D(-6)), [D(0)]: done(D(0)) },
    eli: { [D(-6)]: done(D(-6)) },
  });
  const t = E.teamOf(w, T(D(2), 20));
  assert.deepEqual(t.days.map(d => d.done), [2, 0, 1, 0, 0, 0, 0]);
  assert.deepEqual(t.days.map(d => d.today), [false, false, true, false, false, false, false]);
  assert.deepEqual(t.days.map(d => d.ahead), [false, false, false, true, true, true, true]);
  assert.equal(t.sessions, 3);
  assert.equal(t.kilos, 1500);
  assert.equal(t.last, 4, "la semaine d'avant, entière");
  assert.equal(t.moved, 2);
  assert.equal(t.active, 3);
  assert.equal(t.planned, ["ana", "ben", "eli"].reduce((n, id) => n + /** @type {any} */ (E.weekGoal(w, id, T(D(2), 20))).of, 0));
  assert.deepEqual(t.weeks, [{ monday: D(-7), done: 4 }, { monday: MON, done: 3 }], "le graphique commence à la première séance");
  const monday = E.teamOf(w, T(D(7), 8));
  assert.equal(monday.sessions, 0);
  assert.equal(monday.last, 3);
  assert.deepEqual(monday.shines, [], "ni record ni semaine complète : rien à féliciter");
});

test("qui compte : les élèves arrivés ; en pause, ses séances restent, sa semaine n'est plus attendue ; invité, il n'est pas encore là", () => {
  const days = { ana: { [D(0)]: done(D(0)) }, ben: { [D(0)]: done(D(0)) } };
  const w = edit(team(days), "ben", { status: "en_pause" }), t = E.teamOf(w, T(D(1)));
  assert.equal(t.sessions, 2, "ce qui est fait reste fait");
  assert.deepEqual([t.moved, t.active, t.totals.clients], [1, 1, 2]);
  assert.ok(!who(t).includes("ben"));
  const more = E.addClient(w, { firstName: "Zoé", level: "essentiel", timezone: TZ, id: "zoe" }, T(D(1)));
  assert.equal(E.teamOf(more, T(D(1))).totals.clients, 2, "une invitation n'est pas un palier");
});

test("plusieurs paliers la même semaine : un bravo de chaque sorte à tour de rôle, jamais trois lignes pareilles à la suite", () => {
  const ten = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [D(i - 9), done(D(i - 9))]));
  const t = E.teamOf(team({ ana: ten, ben: ten, eli: { [D(0)]: pr(D(0), 80) }, zac: { [D(0)]: pr(D(0), 90) } }), T(D(3), 21));
  assert.deepEqual(t.shines.map(s => [s.clientId, s.kind]), [["ana", "palier"], ["eli", "record"], ["ben", "palier"], ["zac", "record"]]);
});

test("un bravo par personne, le plus rare d'abord, un mot prêt ; déjà félicité : dit, et rangé à la fin", () => {
  const ten = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [D(i - 9), done(D(i - 9))]));
  const w = team({ ana: { [D(0)]: pr(D(0), 80) }, ben: ten, eli: { [D(0)]: done(D(0)), [D(1)]: done(D(1)), [D(2)]: done(D(2)), [D(3)]: done(D(3)) }, zac: { [D(0)]: done(D(0)) } });
  const t = E.teamOf(w, T(D(3), 21));
  assert.deepEqual(t.shines.map(s => [s.clientId, s.kind, s.text]), [["ben", "palier", "10e séance"], ["ana", "record", "1 record"], ["eli", "semaine", "Semaine complète, 4 sur 4"]]);
  assert.deepEqual(t.shines.map(s => s.bravo), [
    "Bravo Ben ! 10 séances depuis le début : c'est cette régularité qui fait tout.",
    "Bravo Ana ! Un record cette semaine : ton travail paie.",
    "Bravo Eli ! Semaine complète. On continue comme ça.",
  ]);
  const said = E.sendMessage(w, { clientId: "ben", from: "coach", kind: "texte", text: "Bravo Ben ! 10 séances !" }, T(D(3), 20));
  const after = E.teamOf(said, T(D(3), 21));
  assert.deepEqual(after.shines.map(s => [s.clientId, s.sent]), [["ana", false], ["eli", false], ["ben", true]]);
  assert.equal(E.teamOf(said, T(D(3), 21)).shines.length, 3, "féliciter ne fait disparaître personne");
});

test("lundi et mardi : la semaine d'avant mérite encore un mot, sauf à qui l'a déjà reçu ; mercredi, elle est loin", () => {
  const days = { ana: { [D(-7)]: done(D(-7)), [D(4)]: pr(D(4), 80) }, eli: { [D(0)]: done(D(0)), [D(1)]: done(D(1)), [D(2)]: done(D(2)), [D(3)]: done(D(3)) }, zac: { [D(0)]: done(D(0)) } }, w = team(days);
  const t = E.teamOf(w, T(D(7), 8));
  assert.deepEqual(t.shines.map(s => [s.clientId, s.text, s.bravo]), [
    ["ana", "1 record la semaine dernière", "Bravo Ana ! Un record la semaine dernière : ton travail paie."],
    ["eli", "Semaine dernière complète, 4 sur 4", "Bravo Eli ! Semaine dernière complète. On continue comme ça."],
  ]);
  assert.deepEqual(who(E.teamOf(w, T(D(8), 20))), ["ana", "eli"], "mardi encore");
  assert.deepEqual(who(E.teamOf(w, T(D(9), 8))), [], "mercredi");
  const friday = E.sendMessage(w, { clientId: "ana", from: "coach", kind: "texte", text: "Bravo pour ce record !" }, T(D(4), 21));
  assert.deepEqual(who(E.teamOf(friday, T(D(7), 8))), ["eli"], "déjà félicitée vendredi");
  const bilan = { ...w, checkins: [/** @type {any} */ ({ id: "k1", clientId: "eli", week: D(0), status: "a_valider", at: T(D(6), 18), answers: {} })] };
  assert.deepEqual(who(E.teamOf(/** @type {World} */ (bilan), T(D(7), 8))), ["ana"], "son bilan attend : le mot partira avec la réponse");
  const now = E.sendMessage(w, { clientId: "ana", from: "coach", kind: "texte", text: "Bravo Ana !" }, T(D(7), 7));
  assert.deepEqual(E.teamOf(now, T(D(7), 8)).shines.map(s => [s.clientId, s.sent]), [["eli", false], ["ana", true]], "félicitée ce matin : dit, et rangé à la fin");
  const again = team({ ...days, ana: { ...days.ana, [D(7)]: pr(D(7), 85) } });
  assert.deepEqual(E.teamOf(again, T(D(7), 21)).shines.filter(s => s.clientId === "ana").map(s => s.text), ["1 record"], "cette semaine d'abord, une seule ligne");
});

test("jamais un bravo à côté d'un signe, d'une douleur forte ou d'une douleur écrite dans un bilan pas encore lu", () => {
  const days = () => ({ ana: { [D(0)]: pr(D(0), 80) }, ben: { [D(0)]: pr(D(0), 80) } }), at = T(D(1), 18);
  assert.deepEqual(who(E.teamOf(team(days()), at)), ["ana", "ben"]);
  const alert = E.reportAlert(team(days()), { clientId: "ana", kind: "coeur", note: "en montant les escaliers" }, T(D(1), 9));
  assert.deepEqual(who(E.teamOf(alert, at)), ["ben"], "un signe grave");
  const pain = E.reportPain(team(days()), { clientId: "ana", zone: "genou", score: 9 }, T(D(1), 9));
  assert.deepEqual(who(E.teamOf(pain, at)), ["ben"], "une douleur forte");
  const w = team(days()), hurt = { ...w, checkins: [/** @type {any} */ ({ id: "k1", clientId: "ana", week: MON, status: "a_valider", at, answers: { hard: "J'ai très mal au dos depuis mardi", win: "" } })] };
  assert.deepEqual(who(E.teamOf(/** @type {World} */ (hurt), at)), ["ben"], "une douleur écrite dans son bilan");
});

test("enceinte : on félicite la régularité, jamais une charge", () => {
  const w = team({ ana: { [D(0)]: pr(D(0), 80) } }), told = E.answerHealth(w, { clientId: "ana", answers: Object.fromEntries(HEALTH_IDS.map(id => [id, id === "grossesse"])) }, T(D(0), 8));
  const t = E.teamOf(told, T(D(1)));
  assert.equal(t.records, 1, "le record reste compté");
  assert.ok(!t.shines.some(s => s.kind === "record" || /record|charge/.test(s.bravo)), JSON.stringify(t.shines));
});

test("les paliers : le jour où ils sont atteints, le suivant de chaque famille, et le mot du coach", () => {
  const many = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [D(i - 20), done(D(i - 20))]));
  const t = E.teamOf(team({ ana: many, ben: {} }, { word: "client" }), T(D(2)));
  const of = (/** @type {string} */ id) => /** @type {any} */ (t.marks.find(m => m.id === id));
  assert.deepEqual([of("seances-1").won, of("seances-10").won, of("seances-50").won], [D(-20), D(-11), null]);
  assert.equal(of("eleves-1").title, "Premier client");
  assert.equal(of("eleves-3").title, "3 clients");
  assert.deepEqual([of("seances-50").n, of("seances-50").of], [12, 50]);
  assert.deepEqual(t.next.map(m => m.kind).sort(), ["bilans", "eleves", "records", "seances"], "un seul prochain palier par famille");
  assert.ok(t.next.every((m, i, a) => !i || a[i - 1].share >= m.share), "le plus proche d'abord");
  assert.ok(t.marks.every(m => m.share >= 0 && m.share <= 1 && m.n <= m.of));
});

test("la démo : tout se recoupe, et un compte neuf n'invente rien", () => {
  const now = Date.now(), w = simulate({ now }), t = E.teamOf(w, now);
  assert.equal(t.days.reduce((n, d) => n + d.done, 0), t.sessions);
  assert.equal(t.weeks[t.weeks.length - 1].done, t.sessions);
  assert.ok(t.weeks.length <= 12 && t.weeks.every(x => x.done > 0));
  assert.ok(t.moved <= t.active && t.planned >= t.sessions);
  assert.equal(new Set(who(t)).size, t.shines.length, "une seule ligne par personne");
  for (const s of t.shines) assert.doesNotMatch(`${s.text} ${s.bravo}`, /undefined|NaN|null|fière|fier\b|premi(er|ère) du|classement/);
  const none = E.teamOf(team({}), T(MON));
  assert.deepEqual([none.sessions, none.last, none.moved, none.active, none.shines.length, none.weeks.length], [0, 0, 0, 0, 0, 1]);
  assert.ok(none.marks.every(m => !m.won));
});
