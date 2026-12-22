// @ts-check
// Malade : un jour de maladie n'est pas un retard, la séance promise reste la prochaine, et l'app annonce le soir même celle du
// lendemain matin, quelle que soit la règle du coach (E5-09). Séance arrêtée net : sa vraie durée (E5-08).
// Une douleur qui baisse : le coach lit les deux notes, chacune à son jour (E5-11).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const TZ = "Europe/Paris";
/** @param {string} day @param {number} h @param {number} [m] */
const T = (day, h, m = 0) => tsAt(day, h, m, TZ);

/** Zoé, « corps entier débutant » lundi, mercredi, vendredi, arrivée le lundi 21 décembre. @param {{ level?: string, missed?: string }} [o] @returns {World} */
function world(o = {}) {
  const t = T("2026-12-21", 8);
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.addClient(w, { firstName: "Zoé", level: o.level || "essentiel", timezone: TZ, id: "zoe", templateId: "tpl-fullbody-debutant" }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  if (o.missed) w = E.setCoachRules(w, { rules: { missed: o.missed } }, t);
  const p = /** @type {any} */ (E.programFor(w, "zoe"));
  return E.updateProgram(w, { program: { ...p, schedule: { mode: "fixe", days: [1, 3, 5] } } }, t);
}
/** Le premier exercice à répétitions de la séance en cours. @param {World} w @param {number} at */
const itemOf = (w, at) => /** @type {any} */ (E.todayFor(w, "zoe", at)).items.find((/** @type {any} */ x) => x.unit === "reps").itemId;
/** La séance prévue ce jour-là, faite. @param {World} w @param {string} day */
function done(w, day) {
  let n = E.startSession(w, { clientId: "zoe" }, T(day, 18));
  const open = E.sessionInProgress(n, "zoe", T(day, 18));
  assert.ok(open, `rien à commencer le ${day}`);
  n = E.logSet(n, { clientId: "zoe", itemId: itemOf(n, T(day, 18, 1)), reps: 10 }, T(day, 18, 5));
  return E.finishSession(n, { clientId: "zoe" }, T(day, 18, 40));
}
/** @param {World} w @param {string} day @param {number} h */
const ag = (w, day, h) => /** @type {any} */ (E.todayFor(w, "zoe", T(day, h))).agenda;
/** @param {World} w @param {string} day */
const sick = (w, day) => E.setSick(w, { clientId: "zoe", sick: true }, T(day, 8, 30));
/** Le monde au matin : les reçus de la nuit sont écrits, comme à l'ouverture de l'app. @param {World} w @param {string} day */
const open = (w, day) => E.syncWorld(w, T(day, 8));
/** @param {World} w */
const kinds = w => w.decisions.filter(d => d.clientId === "zoe").map(d => d.kind);

test("malade mercredi et encore vendredi : la séance B promise pour lundi l'est toujours samedi, jamais « retirée »", () => {
  let w = done(world(), "2026-12-21");
  w = sick(open(w, "2026-12-23"), "2026-12-23");
  const b = ag(w, "2026-12-23", 20).next;
  assert.equal(b.date, "2026-12-25");
  w = sick(open(w, "2026-12-25"), "2026-12-25");
  const fri = ag(w, "2026-12-25", 20);
  assert.deepEqual([fri.next.date, fri.next.sessionId], ["2026-12-28", b.sessionId]);
  assert.match(fri.today.why, /on reprend quand ça va mieux\. Prochaine séance lundi : /);
  w = open(w, "2026-12-26");
  const sat = ag(w, "2026-12-26", 9);
  assert.deepEqual([sat.next.date, sat.next.sessionId], ["2026-12-28", b.sessionId]);
  assert.ok(!kinds(w).includes("seance_retiree"), kinds(w).join(", "));
  assert.ok(!kinds(w).includes("seance_express"));
});

test("une séance pas faite, puis malade : la même séance attend, elle n'est pas retirée", () => {
  let w = done(done(world(), "2026-12-21"), "2026-12-23");
  w = open(w, "2026-12-28");
  const c = ag(w, "2026-12-28", 8).today;
  w = sick(w, "2026-12-28");
  assert.deepEqual([ag(w, "2026-12-28", 20).next.date, ag(w, "2026-12-28", 20).next.sessionId], ["2026-12-30", c.sessionId]);
  w = open(w, "2026-12-29");
  assert.deepEqual([ag(w, "2026-12-29", 9).next.date, ag(w, "2026-12-29", 9).next.sessionId], ["2026-12-30", c.sessionId]);
  assert.ok(!kinds(w).includes("seance_retiree"), kinds(w).join(", "));
  // Deux séances pas faites sans être malade : là, oui, une seule attend (niveau Essentiel), et sans reproche.
  let two = open(done(world(), "2026-12-21"), "2026-12-29");
  const gone = two.decisions.find(d => d.kind === "seance_retiree");
  assert.ok(gone);
  assert.match(String(gone.why), /^Rien à rattraper : la séance . est retirée, on reprend avec la séance .\.$/);
});

test("la séance annoncée le soir d'un jour malade est celle du lendemain matin, avec les trois règles et les trois niveaux", () => {
  const days = ["2026-12-21", "2026-12-23", "2026-12-25", "2026-12-28", "2026-12-30", "2027-01-01", "2027-01-04", "2027-01-06", "2027-01-08"];
  let seed = 7, checked = 0;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (const missed of ["decaler", "sauter", "rattraper_weekend"]) for (const level of ["essentiel", "complet", "expert"]) for (let run = 0; run < 12; run++) {
    let w = done(world({ level, missed }), days[0]), trace = "faite";
    for (const day of days.slice(1)) {
      w = open(w, day);
      const r = rnd();
      if (r < .4) { w = sick(w, day); trace += " malade"; } else if (r < .75) { w = done(w, day); trace += " faite"; } else { trace += " rien"; continue; }
      if (r >= .4) continue;
      const eve = ag(w, day, 21), next = new Date(`${day}T12:00:00Z`);
      next.setUTCDate(next.getUTCDate() + 1);
      const m = next.toISOString().slice(0, 10), morning = ag(open(w, m), m, 8);
      const then = morning.today.kind === "seance" && !morning.today.optional ? { date: m, sessionId: morning.today.sessionId } : morning.next;
      assert.deepEqual([eve.next.date, eve.next.sessionId], [then.date, then.sessionId], `${missed}, ${level} : ${trace}`);
      checked++;
    }
  }
  assert.ok(checked > 200, `${checked} soirs contrôlés`);
});

test("séance quittée le matin, arrêtée net le soir : sa durée est celle de l'effort, pas neuf heures (E5-08)", () => {
  const day = "2026-12-21", w0 = world();
  let w = E.startSession(w0, { clientId: "zoe" }, T(day, 9, 30));
  const itemId = itemOf(w, T(day, 9, 31));
  const bare = w;
  w = E.logSet(w, { clientId: "zoe", itemId, reps: 10 }, T(day, 9, 34));
  const logOf = (/** @type {World} */ x) => /** @type {any} */ (E.daysOf(x, "zoe")[day].sessions)[0];
  const pain = logOf(E.reportPain(w, { clientId: "zoe", zone: "genou", score: 8 }, T(day, 18, 40)));
  assert.equal(pain.stopReason, "douleur");
  assert.equal(pain.endedAt, T(day, 18, 40), "l'heure de l'arrêt reste la vraie");
  assert.equal(E.activeMinutes(pain), 4);
  const alert = logOf(E.reportAlert(w, { clientId: "zoe", kind: "malaise" }, T(day, 18, 40)));
  assert.equal(E.activeMinutes(alert), 4);
  // Reprise le soir, une série, puis la douleur : les deux moments comptent, pas la journée entre les deux.
  const back = E.reportPain(E.logSet(w, { clientId: "zoe", itemId, reps: 10 }, T(day, 18, 45)), { clientId: "zoe", zone: "genou", score: 8 }, T(day, 18, 50));
  assert.equal(E.activeMinutes(logOf(back)), 4 + 20 + 5);
  // Rien de noté : on ne sait pas, donc on ne dit rien. Arrêtée au bout de 20 min : ça, on le sait.
  assert.equal(E.activeMinutes(logOf(E.reportPain(bare, { clientId: "zoe", zone: "genou", score: 8 }, T(day, 18, 40)))), null);
  assert.equal(E.activeMinutes(logOf(E.reportPain(bare, { clientId: "zoe", zone: "genou", score: 8 }, T(day, 9, 50)))), 20);
});

test("douleur notée 8, puis 5, puis 2 : son coach lit les deux notes, jamais « a mal au genou (8/10) » le jour où c'est 2 (E5-11)", () => {
  const pain = (/** @type {World} */ w, /** @type {string} */ day, /** @type {number} */ score) => E.reportPain(w, { clientId: "zoe", zone: "genou", score }, T(day, 9));
  const line = (/** @type {World} */ w, /** @type {string} */ day) => /** @type {any} */ (E.clientState(w, "zoe", T(day, 12))).sentence;
  let w = pain(world(), "2026-12-21", 8);
  assert.equal(line(w, "2026-12-21"), "Zoé a mal au genou (8/10) aujourd'hui.");
  w = pain(w, "2026-12-22", 5);
  assert.equal(line(w, "2026-12-22"), "Zoé a mal au genou : 8/10 hier, 5/10 aujourd'hui.");
  w = pain(w, "2026-12-23", 2);
  assert.equal(line(w, "2026-12-23"), "Zoé a mal au genou : 8/10 lundi, 2/10 aujourd'hui.");
  assert.match(line(w, "2026-12-28"), /^Zoé a mal au genou : 8\/10 .+, 2\/10 .+\.$/);
});
