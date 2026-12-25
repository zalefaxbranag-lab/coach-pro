// @ts-check
// Demandes de l'équipe E2 : retirer une réaction, noter une série hors programme, « N séances sur M » quand on a fait
// plus que prévu.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { doneOf } from "../../src/engine/words.js";
import { demoCoach, simulate } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";

/** @typedef {import("../../src/lib/types.js").World} World */

const NOW = Date.parse("2026-12-20T09:30:00Z");
/** Monde de démo, calculé une fois. */
const DEMO = simulate({ seed: 20261220, now: NOW });

/** Monde d'un élève (programme du modèle, rythme souple). @param {string} start @param {number} perWeek */
function soloWorld(start, perWeek) {
  const tz = "Europe/Paris";
  const t = tsAt(start, 9, 0, tz);
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.addClient(w, { firstName: "Alex", level: "complet", timezone: tz, id: "alex", templateId: "tpl-fullbody-debutant" }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  const p = E.programFor(w, "alex");
  assert.ok(p);
  return E.updateProgram(w, { program: { ...p, schedule: { mode: "souple", perWeek } } }, t);
}

/** Séance complète aux valeurs prévues, à 18 h. @param {World} w @param {string} day */
function fullSession(w, day) {
  const t0 = tsAt(day, 18, 0, "Europe/Paris");
  let n = E.startSession(w, { clientId: "alex" }, t0);
  assert.notEqual(n, w, `séance commencée le ${day}`);
  const plan = E.todayFor(n, "alex", t0 + 60000);
  assert.ok(plan);
  let k = 0;
  for (const it of plan.items) {
    for (const s of it.sets) {
      /** @type {any} */
      const a = { clientId: "alex", itemId: it.itemId };
      if (it.unit === "sec") a.sec = s.sec || 30; else if (it.unit === "m") a.m = s.m || 200; else a.reps = s.reps || 10;
      if (s.kg) a.kg = s.kg;
      n = E.logSet(n, a, t0 + 120000 + 30000 * k++);
    }
  }
  return E.finishSession(n, { clientId: "alex", rpe: 6 }, t0 + 50 * 60000);
}

/* ---------------- unreact ---------------- */

test("unreact retire la réaction de son auteur, et seulement elle", () => {
  const msg = DEMO.messages.find(m => m.clientId === "julie" && m.from === "coach" && m.kind === "texte");
  assert.ok(msg);
  const r1 = E.react(DEMO, { clientId: "julie", messageId: msg.id, emoji: "👍", from: "eleve" }, NOW);
  const r2 = E.react(r1, { clientId: "julie", messageId: msg.id, emoji: "🔥", from: "eleve" }, NOW + 1000);
  const r3 = E.react(r2, { clientId: "julie", messageId: msg.id, emoji: "👍", from: "coach" }, NOW + 2000);
  assert.equal(r3.messages.length, DEMO.messages.length + 3);

  const u = E.unreact(r3, { clientId: "julie", messageId: msg.id, emoji: " 👍 ", from: "eleve" }, NOW + 3000);
  const left = u.messages.filter(m => m.kind === "reaction" && /** @type {any} */ (m).replyTo === msg.id);
  assert.deepEqual(left.map(m => `${m.from}:${m.text}`).sort(), ["coach:👍", "eleve:🔥"]);
  assert.deepEqual(DEMO.messages, simulate({ seed: 20261220, now: NOW }).messages, "le monde reçu n'est pas modifié");

  // Rien à retirer → même monde.
  assert.equal(E.unreact(u, { clientId: "julie", messageId: msg.id, emoji: "👍", from: "eleve" }, NOW), u);
  assert.equal(E.unreact(u, { clientId: "julie", messageId: "inconnu", emoji: "🔥", from: "eleve" }, NOW), u);
  assert.equal(E.unreact(u, { clientId: "sophie", messageId: msg.id, emoji: "🔥", from: "eleve" }, NOW), u, "autre élève");
  // Arguments invalides → même monde.
  for (const a of [{}, { clientId: "julie" }, { clientId: "julie", messageId: msg.id, emoji: "🔥", from: "app" },
    { clientId: "julie", messageId: msg.id, emoji: "", from: "eleve" }, { clientId: "julie", messageId: msg.id, emoji: "x".repeat(17), from: "eleve" },
    { clientId: "julie", messageId: 42, emoji: "🔥", from: "eleve" }, { clientId: "nobody", messageId: msg.id, emoji: "🔥", from: "eleve" }]) {
    assert.equal(E.unreact(u, a, NOW), u, JSON.stringify(a));
  }
  assert.equal(E.unreact(u, { clientId: "julie", messageId: msg.id, emoji: "🔥", from: "eleve" }, NaN), u, "now invalide");
  assert.equal(E.COMMANDS.unreact, E.unreact);
  assert.equal(E.run(r3, "unreact", { clientId: "julie", messageId: msg.id, emoji: "👍", from: "coach" }, NOW).messages.length, r3.messages.length - 1);
});

/* ---------------- logFreeSet ---------------- */

test("logFreeSet note une série hors programme sans toucher à la séance du programme", () => {
  const id = "julie";
  const c = E.clientOf(DEMO, id);
  assert.ok(c);
  const today = E.todayOf(c, NOW);
  const plan0 = E.todayFor(DEMO, id, NOW);
  const ag0 = E.agendaFor(DEMO, id, NOW);
  const w = E.logFreeSet(DEMO, { clientId: id, name: "  Pompes   au sol ", exerciseId: "pompes", sets: [{ reps: 12 }, { reps: 10, kg: 0 }, { reps: 8, extra: "ignoré" }] }, NOW);
  assert.notEqual(w, DEMO);

  const day = /** @type {any} */ (E.daysOf(w, id)[today]);
  assert.equal(day.free.length, 1);
  const e = day.free[0];
  assert.deepEqual({ ...e, id: "" }, { id: "", at: NOW, name: "Pompes au sol", exerciseId: "pompes", sets: [{ reps: 12 }, { reps: 10, kg: 0 }, { reps: 8 }], by: "eleve" });
  assert.match(e.id, /^libre_julie_/);

  // Ni séance commencée, ni séance finie : agenda, plan du jour et historique des séances identiques.
  assert.deepEqual(E.todayFor(w, id, NOW), plan0);
  assert.deepEqual(E.agendaFor(w, id, NOW), ag0);
  assert.equal(E.sessionInProgress(w, id, NOW), E.sessionInProgress(DEMO, id, NOW));
  assert.deepEqual(E.canStartSession(w, id, NOW), E.canStartSession(DEMO, id, NOW));
  assert.deepEqual(E.sessionList(E.daysOf(w, id)), E.sessionList(E.daysOf(DEMO, id)));
  const m0 = E.metrics(c, E.daysOf(DEMO, id), today, today, { program: E.programFor(DEMO, id), today });
  const m1 = E.metrics(c, E.daysOf(w, id), today, today, { program: E.programFor(w, id), today });
  assert.equal(m1.done, m0.done);
  assert.equal(m1.sets, m0.sets);
  assert.equal(m1.freeSets, 3);

  // Historique de l'élève et de ce que voit le coach (séances : toujours partagées).
  const list = E.freeList(E.daysOf(w, id));
  assert.equal(list.length, 1);
  assert.deepEqual({ date: list[0].date, name: list[0].name, sets: list[0].sets, tonnage: list[0].tonnage }, { date: today, name: "Pompes au sol", sets: 3, tonnage: 0 });
  assert.deepEqual(E.freeOf(day).map(x => x.id), [e.id]);
  const serie = E.exerciseSeries(E.daysOf(w, id), "pompes");
  assert.deepEqual(serie[serie.length - 1], { date: today, pr: false, reps: 12 });
  assert.ok(E.exercisesOf(E.daysOf(w, id)).some(x => x.exerciseId === "pompes" && x.lastDate === today));
  const msg = w.messages[w.messages.length - 1];
  assert.equal(msg.clientId, id);
  assert.equal(msg.kind, "evenement");
  assert.equal(msg.text, "Hors programme : Pompes au sol, 3 séries.");
  assert.deepEqual(msg.ref, { type: "serie", id: e.id, label: "Pompes au sol" });
  const shy = /** @type {any} */ ({ ...c, consent: { ...c.consent, corps: false, forme: false, nutrition: false } });
  assert.equal(E.metrics(shy, E.daysOf(w, id), today, today, { viewer: "coach", today }).freeSets, 3, "le coach voit les séries");
  assert.equal(E.lastActivityAt(w, c, NOW + 60000), NOW, "c'est une activité de l'élève");
});

test("logFreeSet : jour passé, identifiants uniques, retrait", () => {
  const id = "julie";
  const c = E.clientOf(DEMO, id);
  assert.ok(c);
  const today = E.todayOf(c, NOW);
  const past = "2026-12-17";
  let w = E.logFreeSet(DEMO, { clientId: id, date: past, name: "Gainage", sets: [{ sec: 45 }, { sec: 1500 }] }, NOW);
  w = E.logFreeSet(w, { clientId: id, name: "Vélo", sets: [{ m: 12000, sec: 1800 }] }, NOW);
  w = E.logFreeSet(w, { clientId: id, name: "Vélo", sets: [{ m: 3000 }] }, NOW);
  const all = Object.values(E.daysOf(w, id)).flatMap(d => /** @type {any} */ (d).free || []);
  assert.equal(all.length, 3);
  assert.equal(new Set(all.map(x => x.id)).size, 3, "identifiants uniques");
  const old = /** @type {any} */ (E.daysOf(w, id)[past]).free[0];
  assert.equal(old.at, tsAt(past, 12, 0, "Europe/Paris"), "jour passé : midi");
  assert.deepEqual(old.sets, [{ sec: 45 }, { sec: 1500 }]);
  assert.ok(w.messages.some(m => m.text === "Hors programme (17 déc.) : Gainage, 2 séries."), "jour passé nommé");
  // Une seule série chronométrée ou mesurée : sa durée, sa distance, jamais « 1 série » de yoga.
  for (const [name, set, want] of /** @type {[string, any, string][]} */ ([["Yoga", { sec: 3600 }, "Yoga, 1 h."], ["Course à pied", { m: 10000, sec: 3300 }, "Course à pied, 10 km en 55 min."],
    ["Randonnée", { m: 12000 }, "Randonnée, 12 km."], ["Pompes", { reps: 20 }, "Pompes, 1 série."]])) {
    const n = E.logFreeSet(w, { clientId: "julie", name, sets: [set] }, NOW);
    assert.equal(n.messages[n.messages.length - 1].text, `Hors programme : ${want}`);
  }
  assert.deepEqual(E.freeList(E.daysOf(w, id)).map(x => `${x.date} ${x.name}`), [`${today} Vélo`, `${today} Vélo`, `${past} Gainage`]);

  const freeId = old.id;
  const ev = w.messages.find(m => m.ref && m.ref.type === "serie" && m.ref.id === freeId);
  assert.ok(ev);
  w = E.react(w, { clientId: id, from: "coach", emoji: "💪", messageId: ev.id }, NOW);
  const r = E.removeFreeSet(w, { clientId: id, date: past, freeId }, NOW);
  assert.equal(/** @type {any} */ (E.daysOf(r, id)[past]).free, undefined, "liste vide : champ retiré");
  assert.ok(!r.messages.some(m => m.id === ev.id || /** @type {any} */ (m).replyTo === ev.id), "l'événement et sa réaction partent avec");
  assert.equal(r.messages.length, w.messages.length - 2, "le reste du fil ne bouge pas");
  assert.equal(r.messages.filter(m => m.ref && m.ref.type === "serie").length, 2, "les autres saisies gardent leur événement");
  assert.equal(E.removeFreeSet(r, { clientId: id, date: past, freeId }, NOW), r, "déjà retiré : même monde");
  assert.equal(E.removeFreeSet(w, { clientId: id, freeId }, NOW), w, "pas aujourd'hui : même monde");
  assert.equal(E.removeFreeSet(w, { clientId: id, date: past }, NOW), w);
});

test("logFreeSet valide strictement : sinon, même monde", () => {
  const ok = { clientId: "julie", name: "Gainage", sets: [{ sec: 30 }] };
  assert.notEqual(E.logFreeSet(DEMO, ok, NOW), DEMO);
  const bad = [
    { name: "" }, { name: "   " }, { name: "x".repeat(61) }, { name: 42 }, { name: undefined },
    { sets: [] }, { sets: Array.from({ length: 11 }, () => ({ sec: 30 })) }, { sets: "3x10" }, { sets: [null] }, { sets: [[10]] },
    { sets: [{}] }, { sets: [{ kg: 20 }] }, { sets: [{ reps: 0 }] }, { sets: [{ reps: 2.5 }] }, { sets: [{ reps: 1001 }] },
    { sets: [{ reps: 10, kg: -1 }] }, { sets: [{ reps: 10, kg: 500.5 }] }, { sets: [{ reps: "10" }] }, { sets: [{ sec: Infinity }] },
    { sets: [{ sec: 0 }] }, { sets: [{ sec: 36001 }] }, { sets: [{ m: -5 }] }, { sets: [{ m: 100001 }] }, { sets: [{ m: NaN }] },
    { sets: [{ reps: 10 }, { reps: -1 }] },
    { exerciseId: "inconnu" }, { exerciseId: 12 }, { date: "2026-12-21" }, { date: "2026-12-01" }, { date: "hier" },
    { clientId: "nobody" }, { clientId: undefined },
  ];
  for (const b of bad) assert.equal(E.logFreeSet(DEMO, { ...ok, ...b }, NOW), DEMO, JSON.stringify(b));
  assert.equal(E.logFreeSet(DEMO, ok, -1), DEMO, "instant invalide");
  // Bornes incluses, nom de 60 caractères, exercice vide = sans exercice.
  const w = E.logFreeSet(DEMO, { ...ok, name: "y".repeat(60), exerciseId: "", sets: Array.from({ length: 10 }, () => ({ reps: 1000, kg: 500, sec: 36000, m: 100000 })) }, NOW);
  assert.notEqual(w, DEMO);
  const e = /** @type {any} */ (Object.values(E.daysOf(w, "julie")).flatMap(d => /** @type {any} */ (d).free || [])[0]);
  assert.equal(e.name.length, 60);
  assert.equal(e.exerciseId, undefined);
  assert.equal(E.COMMANDS.logFreeSet, E.logFreeSet);
  assert.equal(E.COMMANDS.removeFreeSet, E.removeFreeSet);
});

/* ---------------- « N séances sur M » ---------------- */

test("doneOf : plus de séances que prévu, sans « 2 séances sur 1 »", () => {
  assert.equal(doneOf(2, 1), "2 séances faites (1 prévue)");
  assert.equal(doneOf(5, 3), "5 séances faites (3 prévues)");
  assert.equal(doneOf(3, 0), "3 séances faites (0 prévue)");
  assert.equal(doneOf(1, 3), "1 séance sur 3");
  assert.equal(doneOf(0, 2), "0 séance sur 2");
  assert.equal(doneOf(3, 3), "3 séances sur 3");
  assert.equal(doneOf(4, 3, "série"), "4 séries faites (3 prévues)");
  assert.equal(doneOf(NaN, undefined), "0 séance sur 0");
});

test("bilan, carte et fiche : 2 séances faites pour 1 prévue", () => {
  let w = soloWorld("2026-11-30", 1);
  for (const d of ["2026-12-01", "2026-12-08", "2026-12-10"]) w = fullSession(w, d);
  const now = tsAt("2026-12-14", 10, 0, "Europe/Paris");
  w = E.syncWorld(w, now);
  const ck = w.checkins.find(x => x.clientId === "alex" && x.week === "2026-12-07");
  assert.ok(ck && ck.summary);
  assert.equal(ck.summary.text, "Alex : 2 séances faites (1 prévue).");
  // Pas envoyé : rien à valider (RC1-40). Ouvert quand même, la réponse prête dit qu'elle n'a que les chiffres.
  assert.equal(E.queue(w, now, { all: true }).some(x => x.type === "bilan"), false);
  assert.match(E.draftFor(w, { type: "bilan", clientId: "alex", ref: { checkinId: ck.id } }, now), /^Alex, je n'ai que tes chiffres pour la semaine du 7 décembre : 2 séances faites \(1 prévue\)\./); // finie : nommée (V5C-08)
  w = E.submitCheckin(w, { clientId: "alex", week: "2026-12-07", answers: { energy: 3, hunger: 3, stress: 3, sleep: 3 } }, now);
  const card = E.queue(w, now, { all: true }).find(x => x.clientId === "alex" && x.type === "bilan");
  assert.ok(card);
  assert.match(card.why, /Semaine du 7 déc\. : 2 séances faites \(1 prévue\)\./);
  // Aucun texte « N séances sur M » avec N > M, nulle part.
  const texts = [ck.summary.text, card.why, card.title, E.draftFor(w, card, now), E.clientState(w, "alex", now).sentence, E.clientState(w, "alex", now).detail,
    E.clientState(w, "alex", tsAt("2026-12-10", 20, 0, "Europe/Paris")).detail];
  for (const t of texts) for (const m of t.matchAll(/(\d+) (?:séances?|séries?) sur (\d+)/g)) assert.ok(Number(m[1]) <= Number(m[2]), t);
  assert.equal(E.clientState(w, "alex", tsAt("2026-12-10", 20, 0, "Europe/Paris")).detail, "Semaine 2 · 2 séances faites (1 prévue)");
});

test("démo : aucun « N séances sur M » avec N > M", () => {
  /** @type {string[]} */
  const texts = [];
  for (const ck of DEMO.checkins) if (ck.summary) texts.push(ck.summary.text);
  for (const card of E.queue(DEMO, NOW, { all: true })) texts.push(card.title, card.why, E.draftFor(DEMO, card, NOW));
  for (const c of DEMO.clients) { const s = E.clientState(DEMO, c.id, NOW); texts.push(s.sentence, s.detail); }
  // Le cas « 2 séances faites (1 prévue) » est vérifié sur un monde construit (test précédent).
  for (const t of texts) for (const m of t.matchAll(/(\d+) (?:séances?|séries?) sur (\d+)/g)) assert.ok(Number(m[1]) <= Number(m[2]), t);
});
