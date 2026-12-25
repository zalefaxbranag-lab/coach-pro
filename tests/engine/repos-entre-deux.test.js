// @ts-check
// Une séance faite en avance, la veille d'un jour prévu : la suivante n'est jamais « demain » (EL1-16). Le programme laisse un jour de
// repos entre deux séances (lundi, mercredi, vendredi) : le jour prévu juste après reste au repos, la séance attend le suivant. Rien n'est
// « pas fait », le compte de la semaine reste juste. Ce que le coach ou l'élève ont voulu ne bouge pas.
// Une séance qui rattrape (« lundi fait mardi ») ne retire rien au programme du coach : mercredi et vendredi restent prévus, 3 sur 3. Au
// niveau Essentiel, qui débute, on souffle quand même le lendemain.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { tsAt } from "../../src/lib/dates.js";
import { studentWorld } from "../lib/vrais-mondes.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const TZ = "Europe/Paris";
const T = (/** @type {string} */ k, h = 9, m = 0) => tsAt(k, h, m, TZ);

/** Nadia, dont le programme « Full body débutant » (lundi, mercredi, vendredi) commence le dimanche 27 décembre 2026. @param {{ days?: number[], since?: string, level?: string }} [o] @returns {World} */
function nadia({ days = [1, 3, 5], since = "2026-12-27", level = "essentiel" } = {}) {
  const src = /** @type {any} */ (studentWorld("julie")), c = src.clients[0];
  let w = { ...src, days: { julie: {} }, messages: [], checkins: [], decisions: [], programs: [], clients: [{ ...c, firstName: "Nadia", level, timezone: TZ, since, programId: undefined, programSince: undefined, pastPrograms: undefined, equipment: undefined, health: { answers: {}, date: since, flagged: false, zones: [] } }] };
  w = E.assignProgram(w, { templateId: "tpl-fullbody-debutant", clientIds: ["julie"], id: "p" }, T(since, 8));
  return /** @type {any} */ ({ ...w, programs: w.programs.map((/** @type {any} */ p) => (p.id === "p" ? { ...p, schedule: { mode: "fixe", days } } : p)) });
}
/** Une séance faite ce jour-là : une série par exercice. @param {World} w @param {string} day @param {any} [o] */
function did(w, day, o = {}) {
  let x = E.startSession(w, { clientId: "julie", ...o }, T(day, 18));
  for (const it of E.todayFor(x, "julie", T(day, 18, 1))?.items || []) if (!it.done && it.sets.length) { x = E.logSet(x, { clientId: "julie", itemId: it.itemId, reps: 10 }, T(day, 18, 10)); break; }
  return E.finishSession(x, { clientId: "julie", rpe: 6 }, T(day, 18, 40));
}
const ag = (/** @type {World} */ w, /** @type {string} */ day, h = 9) => /** @type {NonNullable<ReturnType<typeof E.agendaFor>>} */ (E.agendaFor(w, "julie", T(day, h)));
const planned = (/** @type {World} */ w, /** @type {string} */ day) => ag(w, day).days.filter(d => d.kind === "seance" && d.date >= day).slice(0, 3).map(d => `${d.date} ${d.name}`);
const count = (/** @type {World} */ w, /** @type {string} */ from, /** @type {string} */ to, /** @type {string} */ today) => E.plannedIn(/** @type {any} */ (E.clientOf(w, "julie")), E.programFor(w, "julie"), E.daysOf(w, "julie"), from, to, today);

test("première séance faite le dimanche, prévue le lundi : la suivante est mercredi, et lundi n'est jamais « pas fait »", () => {
  const w0 = nadia();
  assert.equal(ag(w0, "2026-12-27").next?.date, "2026-12-28", "avant : prévue demain");
  const w = did(w0, "2026-12-27");
  const sun = ag(w, "2026-12-27", 20);
  assert.deepEqual([sun.next?.date, sun.next?.name], ["2026-12-30", "Séance B"], "un jour de repos entre deux");
  const mon = ag(w, "2026-12-28");
  assert.equal(mon.today.kind, "repos");
  assert.equal(mon.today.why, "Séance A faite en avance hier. Prochaine séance mercredi : Séance B.");
  assert.deepEqual([mon.lag, mon.events], [0, []]);
  // Le lendemain, et la semaine d'après : lundi reste un repos, l'ordre du programme continue.
  assert.deepEqual(planned(w, "2026-12-29"), ["2026-12-30 Séance B", "2027-01-01 Séance C", "2027-01-04 Séance A"]);
  const done = did(did(w, "2026-12-30"), "2027-01-01");
  assert.deepEqual(ag(done, "2027-01-04").days.filter(d => d.status === "manquee"), []);
  assert.deepEqual(count(done, "2026-12-28", "2027-01-03", "2027-01-04"), { planned: 2, missed: [] });
  assert.equal(E.weekGoal(done, "julie", T("2027-01-03", 9)).text, "2 séances sur 2");
});

test("une séance avancée en pleine semaine : le jour prévu juste après passe son tour, et une vraie absence reste une absence", () => {
  const w = did(did(nadia({ since: "2026-12-28" }), "2026-12-28"), "2026-12-29");
  const wed = ag(w, "2026-12-30");
  assert.deepEqual([wed.today.kind, wed.next?.date, wed.next?.name], ["repos", "2027-01-01", "Séance C"]);
  assert.equal(wed.today.why, "Séance B faite en avance hier. Prochaine séance vendredi : Séance C.");
  assert.equal(E.weekGoal(w, "julie", T("2026-12-30", 9)).text, "2 séances sur 3", "l'objectif de la semaine ne bouge pas");
  // Vendredi pas fait : la séance de mardi tenait lieu de mercredi, pas de vendredi.
  assert.deepEqual(ag(w, "2027-01-04").days.filter(d => d.status === "manquee").map(d => d.date), ["2027-01-01"]);
  assert.deepEqual(count(w, "2026-12-28", "2027-01-03", "2027-01-04"), { planned: 3, missed: ["2027-01-01"] });
});

test("la séance de lundi faite mardi : mercredi au repos, vendredi la suivante ; ni retard, ni reproche", () => {
  const w0 = did(nadia({ since: "2026-12-21" }), "2026-12-25"), w = did(w0, "2026-12-29");
  const a = ag(w, "2026-12-29", 20);
  assert.equal(a.next?.date, "2027-01-01");
  const end = ag(did(w, "2027-01-01"), "2027-01-04");
  assert.deepEqual(end.days.filter(d => d.date >= "2026-12-28" && d.status === "manquee"), []);
  assert.equal(end.days.find(d => d.date === "2026-12-28")?.movedTo, "2026-12-29", "lundi : faite mardi");
  assert.equal(end.lag, 0);
});

test("ce que le coach a voulu ne bouge pas : jours d'affilée dans son programme, rendez-vous, présentiel, séance déplacée exprès", () => {
  const tight = did(nadia({ days: [1, 2, 4, 5], since: "2026-12-28" }), "2026-12-30");
  assert.equal(ag(tight, "2026-12-30", 20).next?.date, "2026-12-31", "lundi, mardi, jeudi, vendredi : le lendemain reste prévu");
  const w = nadia();
  const live = did({ ...w, clients: w.clients.map(c => ({ ...c, format: "hybride", coachDays: [1] })) }, "2026-12-27");
  assert.equal(ag(live, "2026-12-27", 20).next?.date, "2026-12-28", "lundi avec le coach : il attend l'élève");
  // La séance de mercredi avancée exprès à mardi, celle de vendredi déplacée exprès au mardi d'avant : les autres jours gardent les leurs.
  const mon = did(nadia({ since: "2026-12-28" }), "2026-12-28");
  const moved = E.moveSession(mon, { clientId: "julie", from: "2027-01-01", to: "2026-12-29" }, T("2026-12-29", 8));
  assert.notEqual(moved, mon, "déplacée");
  assert.equal(ag(did(moved, "2026-12-29"), "2026-12-29", 20).next?.date, "2026-12-30");
});

/* ===== Rattraper n'est pas prendre de l'avance (C42) ===== */

const all = (/** @type {World} */ w, /** @type {string[]} */ days) => days.reduce((x, d) => did(x, d), w);
/** Déjà en route : la semaine du 21 décembre, lundi, mercredi, vendredi faits. @param {string} level */
const onTheWay = level => all(nadia({ since: "2026-12-21", level }), ["2026-12-21", "2026-12-23", "2026-12-25"]);
const goal = (/** @type {World} */ w, /** @type {string} */ day) => E.weekGoal(w, "julie", T(day, 21)).text;
const ALL_WEEK = ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"];

test("niveau Complet, lundi fait mardi : mercredi et vendredi restent prévus, la semaine compte 3 sur 3 et rien n'est « pas fait »", () => {
  const w = did(onTheWay("complet"), "2026-12-29");
  assert.deepEqual(planned(w, "2026-12-30").slice(0, 2).map(x => x.slice(0, 10)), ["2026-12-30", "2027-01-01"]);
  assert.equal(ag(w, "2026-12-30").today.kind, "seance", "mercredi : sa séance est là");
  assert.equal(goal(w, "2026-12-29"), "1 séance sur 3");
  const end = all(w, ["2026-12-30", "2027-01-01"]);
  assert.deepEqual(count(end, "2026-12-28", "2027-01-03", "2027-01-04"), { planned: 3, missed: [] });
  assert.equal(goal(end, "2027-01-03"), "3 séances sur 3");
  const days = ag(end, "2027-01-04").days;
  assert.equal(days.find(d => d.date === "2026-12-28")?.movedTo, "2026-12-29");
  assert.deepEqual(days.filter(d => d.status === "manquee"), []);
});

test("niveau Essentiel, lundi fait mardi : mercredi au repos, la suivante vendredi ; et jamais « 3 séances faites (2 prévues) »", () => {
  const w = did(onTheWay("essentiel"), "2026-12-29");
  assert.equal(ag(w, "2026-12-29", 20).next?.date, "2027-01-01");
  const wed = ag(w, "2026-12-30");
  assert.equal(wed.today.kind, "repos");
  assert.doesNotMatch(wed.today.why, /en avance/, "la séance de mardi était celle de lundi");
  const end = all(w, ["2026-12-31", "2027-01-02"]);
  assert.equal(goal(end, "2027-01-03"), "3 séances sur 3", "mardi, jeudi, samedi : trois séances, comme prévu");
});

test("niveau Complet, une séance en avance : le lendemain au repos ; le dimanche aussi, sauf s'il rattrape vendredi", () => {
  const tue = all(onTheWay("complet"), ["2026-12-28", "2026-12-29"]);
  assert.deepEqual([ag(tue, "2026-12-30").today.kind, ag(tue, "2026-12-30").next?.date], ["repos", "2027-01-01"]);
  assert.equal(goal(did(tue, "2027-01-01"), "2027-01-03"), "3 séances sur 3");
  assert.equal(ag(did(onTheWay("complet"), "2026-12-27"), "2026-12-28").today.kind, "repos", "semaine faite, dimanche en avance : lundi au repos");
  const late = all(nadia({ since: "2026-12-21", level: "complet" }), ["2026-12-21", "2026-12-23", "2026-12-27"]);
  assert.equal(ag(late, "2026-12-28").today.kind, "seance", "vendredi fait dimanche : lundi reste prévu");
  // Deux dimanches de suite : lundi au repos n'est pas un jour manqué, mardi est donc en avance.
  assert.equal(ag(all(onTheWay("complet"), ["2026-12-27", "2026-12-29"]), "2026-12-30").today.kind, "repos");
});

test("un jour malade n'est pas un jour à rattraper : la séance du lendemain est en avance", () => {
  const sick = E.setSick(onTheWay("complet"), { clientId: "julie", sick: true }, T("2026-12-28", 8));
  assert.ok(E.daysOf(sick, "julie")["2026-12-28"].sick);
  const w = did(sick, "2026-12-29");
  assert.deepEqual([ag(w, "2026-12-30").today.kind, ag(w, "2026-12-30").next?.date], ["repos", "2027-01-01"]);
});

test("toutes les semaines possibles : le programme garde ses trois séances, l'agenda et le compte disent la même chose ; en débutant, jamais « demain »", () => {
  const plannedDays = [ALL_WEEK[0], ALL_WEEK[2], ALL_WEEK[4]];
  for (const level of ["complet", "essentiel"]) {
    const step = (/** @type {World} */ w, /** @type {number} */ i, /** @type {string[]} */ on) => {
      const day = ALL_WEEK[i], said = `${level}, ${on.join(" ") || "rien"}`;
      if (!day) {
        const c = count(w, ALL_WEEK[0], ALL_WEEK[6], "2027-01-04");
        if (level === "complet" || on.length >= 3) assert.equal(c.planned, 3, said);
        assert.equal(c.missed.length, Math.max(0, c.planned - on.length), said);
        assert.deepEqual(ag(w, "2027-01-04").days.filter(d => d.status === "manquee" && d.date >= ALL_WEEK[0]).map(d => d.date), c.missed, said);
        return;
      }
      step(w, i + 1, on);
      const x = did(w, day);
      if (level === "essentiel" && !plannedDays.includes(day)) assert.notEqual(ag(x, day, 21).next?.date, ALL_WEEK[i + 1] || "2027-01-04", `${said}, puis ${day} : « demain »`);
      step(x, i + 1, [...on, day]);
    };
    step(onTheWay(level), 0, []);
  }
});

test("avant sa toute première séance : lundi passé sans rien, l'objectif de mardi compte comme l'agenda (Complet : mercredi reste prévu ; Essentiel : l'un ou l'autre)", () => {
  for (const [level, of, wed] of /** @type {const} */ ([["complet", 3, "seance"], ["essentiel", 2, "repos"]])) {
    const w = nadia({ since: "2026-12-28", level });
    assert.ok(ag(w, "2026-12-29").today.first, "possible dès aujourd'hui");
    assert.equal(E.weekGoal(w, "julie", T("2026-12-29", 9)).of, of, level);
    const w2 = did(w, "2026-12-29");
    assert.equal(E.weekGoal(w2, "julie", T("2026-12-29", 21)).of, of, `${level} : le même total une fois faite`);
    assert.equal(ag(w2, "2026-12-30").today.kind, wed, level);
  }
});
