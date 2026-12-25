// @ts-check
// Ce que l'élève envoie est une nouvelle : son coach la lit, et rien ne dit le contraire (RC1-04, RC1-18, EL1-07, EL1-09, EL1-18).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { tsAt } from "../../src/lib/dates.js";
import { HEALTH_IDS, CLEARANCE_IDS } from "../../src/domain/health.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const TZ = "Europe/Paris", sp = (/** @type {unknown} */ s) => String(s).replace(/[   ]/g, " ");
const T = (/** @type {string} */ k, h = 9, m = 0) => tsAt(k, h, m, TZ);
const cards = (/** @type {World} */ w, /** @type {string} */ k, h = 10, id = "nadia") => E.queue(E.syncWorld(w, T(k, h)), T(k, h)).filter(c => c.clientId === id);
const quietCard = (/** @type {World} */ w, /** @type {string} */ k, h = 10) => cards(w, k, h).find(c => c.type === "decrochage");
const says = (/** @type {World} */ w, /** @type {string} */ k, h = 10) => sp(E.clientState(E.syncWorld(w, T(k, h)), "nadia", T(k, h)).sentence);

/** Samuel et Nadia (lundi, mercredi, vendredi), arrivée le 21 déc. 2026, qui a fait ses séances jusqu'au vendredi 1er janvier. @param {any} [more] @returns {World} */
function start(more = {}) {
  const t = T("2026-12-21", 8);
  /** @type {World} */
  let w = /** @type {any} */ ({ v: 1, ns: "pro", createdAt: t, clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null },
    coach: { id: "samuel", firstName: "Samuel", lastName: "Roux", brand: { color: "#1F6F54" }, word: "élève", rules: E.normRules({ ...E.DEFAULT_RULES }), timezone: TZ } });
  w = E.addClient(w, { id: "nadia", firstName: "Nadia", timezone: TZ, level: "complet", format: "distance", ...more }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (E.clientOf(w, "nadia")).invite.code }, T("2026-12-21", 8, 5));
  w = E.assignProgram(w, { templateId: "tpl-fullbody-debutant", clientIds: ["nadia"], id: "prg" }, T("2026-12-21", 8, 10));
  for (const k of ["2026-12-21", "2026-12-23", "2026-12-25", "2026-12-28", "2026-12-30", "2027-01-01"]) w = train(w, k);
  return w;
}
/** Sa séance du jour, faite. @param {World} w @param {string} k */
function train(w, k) {
  let x = E.startSession(w, { clientId: "nadia" }, T(k, 18));
  const it = E.todayFor(x, "nadia", T(k, 18, 1))?.items.find(i => i.sets.length);
  assert.ok(x !== w && it, `séance du ${k}`);
  x = E.logSet(x, { clientId: "nadia", itemId: it.itemId, ...(it.unit === "sec" ? { sec: 30 } : { reps: 10 }) }, T(k, 18, 10));
  return E.finishSession(x, { clientId: "nadia", rpe: 6 }, T(k, 18, 40));
}
const ANSWERS = { energy: 3, hunger: 3, stress: 3, sleep: 3 };

test("RC1-04 : un bilan envoyé est une nouvelle : jamais « n'a rien noté », la date de la dernière séance", () => {
  const w = start();
  // Sans aucune nouvelle, la phrase reste vraie.
  assert.equal(quietCard(w, "2027-01-08")?.title, "Nadia n'a rien noté depuis 7 jours");
  const sent = E.submitCheckin(w, { clientId: "nadia", answers: ANSWERS, week: "2026-12-28" }, T("2027-01-04", 20));
  assert.notEqual(sent, w);
  assert.equal(E.lastActivityAt(sent, /** @type {any} */ (E.clientOf(sent, "nadia")), T("2027-01-08")), T("2027-01-04", 20));
  // Plus rien depuis son bilan de lundi : c'est de ce jour-là que le silence se compte.
  const c = quietCard(sent, "2027-01-08");
  assert.equal(sp(c?.title), "Nadia n'a rien noté depuis 4 jours");
  assert.match(sp(c?.why), /^Dernière saisie lundi\. Séance manquée : /);
  // Le jour où un autre bilan arrive : de ses nouvelles, mais plus de séance ; puis plus rien à nouveau.
  const again = E.submitCheckin(sent, { clientId: "nadia", answers: ANSWERS, week: "2027-01-04" }, T("2027-01-11", 8, 30));
  assert.equal(sp(quietCard(again, "2027-01-11")?.title), "Nadia : pas de séance depuis le 1er janv.");
  assert.match(sp(quietCard(again, "2027-01-11")?.why), /^Dernière saisie aujourd'hui\. Séances manquées : /);
  assert.equal(says(again, "2027-01-11"), "Nadia : pas de séance depuis le 1er janv.", "la liste et la fiche disent comme la carte");
  assert.equal(sp(quietCard(again, "2027-01-18")?.title), "Nadia n'a rien noté depuis 7 jours", "plus rien depuis son bilan : c'est vrai");
});

test("RC1-04 : une forme, un poids, une habitude, un jour malade, une réponse santé, un feu vert : autant de nouvelles", () => {
  const w = start({ habits: ["eau"] }), k = "2027-01-06", t = T(k, 12);
  /** @type {[string, (w: World) => World][]} */
  const news = [
    ["forme", x => E.saveReadiness(x, { clientId: "nadia", sleep: 2, energy: 2 }, t)],
    ["poids", x => E.logWeight(x, { clientId: "nadia", kg: 62 }, t)],
    ["habitude", x => E.setHabit(x, { clientId: "nadia", habit: "eau", done: true }, t)],
    ["questionnaire santé", x => E.answerHealth(x, { clientId: "nadia", answers: Object.fromEntries(HEALTH_IDS.map(id => [id, false])) }, t)],
    ["feu vert", x => E.clearHealth(asked(x), { clientId: "nadia", by: "eleve" }, t)],
  ];
  /** Un « oui » au questionnaire, d'avant tout le reste. @param {World} x */
  const asked = x => E.answerHealth(x, { clientId: "nadia", answers: Object.fromEntries(HEALTH_IDS.map(id => [id, id === CLEARANCE_IDS[0]])) }, T("2026-12-21", 9));
  for (const [what, act] of news) {
    const n = act(w);
    assert.notEqual(n, w, what);
    assert.equal(E.lastActivityAt(n, /** @type {any} */ (E.clientOf(n, "nadia")), T("2027-01-08")) === null, false);
    assert.equal(sp(quietCard(n, "2027-01-08")?.title), "Nadia : pas de séance depuis le 1er janv.", what);
  }
  // Malade le 5 : pas de relance pendant trois jours, puis le silence se compte depuis ce jour-là.
  const sick = E.setSick(w, { clientId: "nadia", sick: true }, T("2027-01-05", 9));
  assert.equal(quietCard(sick, "2027-01-07"), undefined);
  assert.equal(sp(quietCard(sick, "2027-01-11")?.title), "Nadia n'a rien noté depuis 6 jours");
  // Ce que le coach fait pour elle n'est pas une nouvelle.
  const coach = E.clearHealth(asked(w), { clientId: "nadia", by: "coach" }, t);
  assert.equal(quietCard(coach, "2027-01-08")?.title, "Nadia n'a rien noté depuis 7 jours");
});
