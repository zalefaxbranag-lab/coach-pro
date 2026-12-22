// @ts-check
// Noter ce qui a été FAIT n'est pas préparer ce qui est à faire (VC-04). Une douleur forte, un signe grave ou « malade » arrêtent la
// journée ; la séance que le coach a donnée ce jour-là se note quand même, avec ses exercices d'avant (engine/noted-plan.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { beforeStop } from "../../src/engine/noted-plan.js";
import { HEALTH_QUESTIONS } from "../../src/domain/health.js";
import { simulate } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Client} Client */
const TZ = "Europe/Paris", TUE = "2026-12-22", WED = "2026-12-23", SAT = "2026-12-26", MON = "2026-12-28";
/** @param {string} k @param {number} [h] @param {number} [m] */
const T = (k, h = 9, m = 0) => tsAt(k, h, m, TZ);
const START = E.syncWorld(simulate({ seed: 20261220, now: T("2026-12-21", 9, 30) }), T("2026-12-21", 9, 30));
/** @param {World} w @param {string} id */
const C = (w, id) => /** @type {Client} */ (E.clientOf(w, id));
/** @param {World} w @param {string} id */
const P = (w, id) => /** @type {import("../../src/lib/types.js").Program} */ (E.programFor(w, id));
/** Ce que la feuille montre : une ligne par exercice. @param {World} w @param {string} id @param {string} day @param {number} now @param {string} sid */
const lines = (w, id, day, now, sid) => E.notedLines(w, id, day, now, sid).lines.map(l => `${l.planned ? "x" : "-"} ${l.name} ${l.sets.length}${l.was ? ` (${l.was.name})` : ""}`);
/** Toutes les séries prévues, cochées. @param {World} w @param {string} id @param {string} day @param {number} now @param {string} sid */
const all = (w, id, day, now, sid) => E.notedLines(w, id, day, now, sid).lines.filter(l => l.planned).flatMap(l => l.sets.map(s => ({ itemId: l.itemId, exerciseId: l.exerciseId, ...(s.reps ? { reps: s.reps } : {}), ...(s.kg ? { kg: s.kg } : {}), ...(s.sec ? { sec: s.sec } : {}), ...(s.m ? { m: s.m } : {}) })));
/** @param {World} w @param {string} id */
const paid = (w, id) => (C(w, id).billing?.payments || []).filter(p => p.status !== "annule");
/** @param {World} w @param {string} id @param {string} day */
const log = (w, id, day) => (E.daysOf(w, id)[day] || { sessions: [] }).sessions.find(l => l.by === "coach");

/** Ce qui arrête la journée, de toutes les façons. @type {Record<string, (w: World, id: string, at: number) => World>} */
const STOPS = {
  "douleur 9/10": (w, id, at) => E.reportPain(w, { clientId: id, zone: "genou", score: 9 }, at),
  "douleur 6/10 qui a craqué": (w, id, at) => E.reportPain(w, { clientId: id, zone: "genou", score: 6, note: "ça a craqué d'un coup, le genou a gonflé" }, at),
  "malaise": (w, id, at) => E.reportAlert(w, { clientId: id, kind: "malaise" }, at),
  "malade": (w, id, at) => E.setSick(w, { clientId: id, sick: true }, at),
  "forme basse, douleur forte et malade": (w, id, at) => E.setSick(E.saveReadiness(w, { clientId: id, sleep: 1, energy: 1, pains: [{ zone: "genou", score: 9 }] }, at), { clientId: id, sick: true }, at + 60000),
};

test("jour arrêté : la séance donnée se note avec tous ses exercices prévus, le jour même et le lendemain ; celle de l'élève reste arrêtée", () => {
  for (const [what, stop] of Object.entries(STOPS)) for (const [id, day, next] of [["gerard", TUE, WED], ["sophie", WED, "2026-12-24"], ["mehdi", SAT, "2026-12-27"]]) {
    const at = T(day, 10, 50), base = E.syncWorld(START, T(day, 8)), w = stop(base, id, at);
    assert.notEqual(w, base);
    assert.equal(E.todayFor(w, id, at + 60000)?.items.length, 0, `${what} : l'élève n'a pas de séance`);
    for (const se of P(w, id).sessions) {
      const was = lines(base, id, day, at, se.id);
      assert.ok(was.length >= 5 && was.every(l => l.startsWith("x ")), se.name);
      assert.deepEqual(lines(w, id, day, at + 60000, se.id), was, `${what}, ${id}, le jour même : ${se.name}`);
      const later = E.syncWorld(w, T(next, 9));
      assert.deepEqual(lines(later, id, day, T(next, 9), se.id), was, `${what}, ${id}, le lendemain : ${se.name}`);
    }
    // Sans séance choisie, celle qui était prévue.
    assert.equal(E.notedPlan(w, id, day, at + 60000)?.sessionId, E.notedPlan(base, id, day, at)?.sessionId);
  }
});

test("jour arrêté puis noté : une seule séance comptée, à payer une fois, même déjà facturée comme absence ; retirée, tout revient", () => {
  for (const [what, stop] of Object.entries(STOPS)) {
    const at = T(TUE, 10, 50), now = T(WED, 9), w = E.syncWorld(stop(E.syncWorld(START, T(TUE, 8)), "gerard", at), now), before = paid(w, "gerard").length;
    const u = E.unnotedOpen(w, C(w, "gerard"), now).find(x => x.date === TUE);
    assert.ok(u, `${what} : la question se pose`);
    const sid = u.sessionId, args = { clientId: "gerard", date: TUE, sessionId: sid, sets: all(w, "gerard", TUE, now, sid) };
    const n = E.logSessionForClient(w, args, now), l = log(n, "gerard", TUE);
    assert.ok(l && l.status === "faite" && l.sets.length === args.sets.length, what);
    assert.equal(l.mode, "prudente", `${what} : le fait compte, sans proposer de hausse`);
    assert.equal(l.rpe, undefined);
    assert.equal(paid(n, "gerard").length, before + 1);
    assert.equal(E.unnotedOpen(E.syncWorld(n, now), C(n, "gerard"), now).length, 0);
    assert.equal(E.agendaFor(n, "gerard", now)?.days.find(d => d.date === TUE)?.status, "faite");
    // Facturée d'abord depuis la carte, puis notée : le même paiement.
    const billed = E.resolveCard(w, u.id, "decompter", now), both = E.logSessionForClient(billed, args, now + 60000);
    assert.equal(paid(billed, "gerard").length, before + 1, what);
    assert.ok(log(both, "gerard", TUE), what);
    assert.deepEqual([paid(both, "gerard").length, paid(both, "gerard").reduce((t, p) => t + p.amount, 0)], [before + 1, paid(n, "gerard").reduce((t, p) => t + p.amount, 0)], what);
    // Retirée : la question revient, et rien n'est à payer.
    const back = E.syncWorld(E.removeSession(n, { clientId: "gerard", date: TUE, logId: l.id }, now + 120000), now + 120000);
    assert.equal(paid(back, "gerard").length, before, what);
    assert.deepEqual(E.unnotedOpen(back, C(back, "gerard"), now + 120000).map(x => x.date), [TUE], what);
  }
});

test("« malade » un jour de séance avec le coach : la carte demande si elle a eu lieu, et « Pas eu lieu » répond", () => {
  const now = T(WED, 9), w = E.syncWorld(E.setSick(E.syncWorld(START, T(TUE, 8)), { clientId: "gerard", sick: true }, T(TUE, 9)), now);
  const card = E.queue(w, now, { all: true }).find(c => c.clientId === "gerard" && c.ref?.kind === "absence");
  assert.ok(card);
  assert.equal(card.title, "Gérard : séance de mardi pas notée");
  assert.match(card.why, /^Gérard a noté « malade » ce jour-là\. Séance en présentiel prévue : Posture et épaules\. Rien n'est noté/);
  assert.deepEqual(card.actions.map(a => a.label), ["Séance faite : la noter", "Facturer la séance", "Pas eu lieu"]);
  const no = E.syncWorld(E.resolveCard(w, card.id, "pas_la", now), now);
  assert.equal(E.queue(no, now).filter(c => c.clientId === "gerard" && c.ref?.kind === "absence").length, 0);
  assert.equal(E.unnotedOpen(no, C(no, "gerard"), now).length, 0);
  assert.equal(E.daysOf(no, "gerard")[TUE].sick, true, "« malade » reste noté");
  // Une douleur forte ce jour-là n'est pas « malade » : la carte ne le dit pas à sa place.
  const hurt = E.syncWorld(E.reportPain(E.syncWorld(START, T(TUE, 8)), { clientId: "gerard", zone: "genou", score: 9 }, T(TUE, 9)), now);
  assert.doesNotMatch(E.queue(hurt, now, { all: true }).find(c => c.clientId === "gerard" && c.ref?.kind === "absence")?.why || "?", /malade|\?/);
});

test("pause ou fin du suivi le jour d'une séance arrêtée : l'app demande encore si elle a eu lieu", () => {
  const w0 = E.syncWorld(START, T(TUE, 8));
  assert.equal(E.todayUnnoted(w0, C(w0, "gerard"), T(TUE, 11))?.date, TUE);
  for (const [what, stop] of Object.entries(STOPS)) {
    const w = stop(w0, "gerard", T(TUE, 10, 50));
    assert.deepEqual(E.todayUnnoted(w, C(w, "gerard"), T(TUE, 11)), { date: TUE, name: "Posture et épaules" }, what);
  }
  const done = E.logSessionForClient(STOPS.malaise(w0, "gerard", T(TUE, 10, 50)), { clientId: "gerard" }, T(TUE, 11));
  assert.equal(log(done, "gerard", TUE)?.name, "Posture et épaules", "sans séance choisie : celle qui était prévue");
  assert.equal(E.todayUnnoted(done, C(done, "gerard"), T(TUE, 11, 5)), null);
});

test("séance commencée dans son app, un exercice remplacé, puis arrêtée sans une série : le remplacement vaut encore, avec l'exercice d'origine à côté", () => {
  let w = E.startSession(E.syncWorld(START, T(SAT, 8)), { clientId: "mehdi" }, T(SAT, 10));
  const sid = E.daysOf(w, "mehdi")[SAT].sessions[0].sessionId;
  w = E.reportPain(w, { clientId: "mehdi", zone: "epaule", score: 5 }, T(SAT, 10, 5));
  const subs = (E.daysOf(w, "mehdi")[SAT].sessions[0].subs || []).filter(s => s.to);
  assert.ok(subs.length > 0, "des exercices sont remplacés en séance");
  w = E.reportPain(w, { clientId: "mehdi", zone: "genou", score: 9 }, T(SAT, 10, 10));
  assert.equal(E.daysOf(w, "mehdi")[SAT].sessions[0].status, "abandonnee");
  const now = T("2026-12-27", 9), got = E.notedLines(E.syncWorld(w, now), "mehdi", SAT, now, sid);
  for (const s of subs) {
    const l = got.lines.find(x => x.itemId === s.itemId);
    assert.deepEqual([l?.exerciseId, l?.was?.exerciseId, l?.planned], [s.to, s.from, true], s.why);
  }
  assert.equal(got.lines.filter(l => l.was).length, subs.length, "la douleur forte, elle, ne remplace rien");
  assert.equal(got.stop, "douleur");
});

test("machine prise : l'exercice que l'élève avait mis à la place avant d'arrêter reste, avec celui du programme à côté", () => {
  const w0 = E.startSession(E.syncWorld(START, T(SAT, 8)), { clientId: "mehdi" }, T(SAT, 10)), sid = E.daysOf(w0, "mehdi")[SAT].sessions[0].sessionId, now = T(SAT, 12);
  const it = E.notedLines(E.syncWorld(START, T(SAT, 8)), "mehdi", SAT, now, sid).lines.slice(-1)[0];
  const w = E.substituteItem(w0, { clientId: "mehdi", itemId: it.itemId, toExerciseId: "pompes", why: "Machine prise." }, T(SAT, 10, 2));
  assert.notEqual(w, w0);
  const l = E.notedLines(E.reportPain(w, { clientId: "mehdi", zone: "genou", score: 9 }, T(SAT, 10, 10)), "mehdi", SAT, now, sid).lines;
  assert.deepEqual(l.filter(x => x.was).map(x => [x.itemId, x.exerciseId, x.was?.exerciseId]), [[it.itemId, "pompes", it.exerciseId]]);
});

test("ce qui se note depuis ne change pas la séance d'avant : zone à ménager, questionnaire, signe grave d'un autre jour", () => {
  const w = E.syncWorld(START, T(WED, 9)), now = T(WED, 9, 30), sid = P(w, "gerard").sessions[0].id, was = lines(w, "gerard", TUE, now, sid);
  const zone = E.addZone(w, { clientId: "gerard", zone: "genou" }, now);
  assert.notDeepEqual(lines(zone, "gerard", WED, now, sid), was, "la suite, elle, est ménagée");
  assert.deepEqual(lines(zone, "gerard", TUE, now, sid), was);
  // Questionnaire santé repris depuis, avec un « oui » : il vaut pour la suite.
  const health = E.answerHealth(w, { clientId: "gerard", answers: Object.fromEntries(HEALTH_QUESTIONS.map(q => [q.id, q.id === "douleur_poitrine"])) }, now);
  assert.notDeepEqual(lines(health, "gerard", WED, now, sid), was);
  assert.deepEqual(lines(health, "gerard", TUE, now, sid), was);
  assert.equal(log(E.logSessionForClient(health, { clientId: "gerard", date: TUE, sessionId: sid }, now), "gerard", TUE)?.mode, "normale");
  const alert = E.reportAlert(w, { clientId: "gerard", kind: "malaise" }, now);
  assert.ok(lines(alert, "gerard", "2026-12-24", T("2026-12-24"), sid).some(l => l.startsWith("- ")), "la suite attend un feu vert");
  assert.deepEqual(lines(alert, "gerard", TUE, now, sid), was);
  // Le jour même : une zone à ménager notée à cause de la douleur ne change pas non plus la séance qui l'a précédée.
  const hurt = E.reportPain(E.syncWorld(START, T(TUE, 8)), { clientId: "gerard", zone: "genou", score: 9 }, T(TUE, 10, 50));
  assert.deepEqual(lines(E.addZone(hurt, { clientId: "gerard", zone: "genou" }, T(TUE, 11)), "gerard", TUE, T(TUE, 11, 5), sid), was);
  // Une zone d'avant, elle, avait bien fait remplacer des exercices : le remplaçant, et l'exercice du programme à côté.
  const old = E.syncWorld(E.addZone(START, { clientId: "gerard", zone: "genou" }, T("2026-12-21", 9, 30)), T(TUE, 8));
  const l = E.notedLines(E.reportPain(old, { clientId: "gerard", zone: "epaule", score: 9 }, T(TUE, 10, 50)), "gerard", TUE, T(TUE, 11), sid).lines;
  assert.ok(l.some(x => x.was && x.planned) && l.every(x => !x.was || x.was.exerciseId !== x.exerciseId));
  assert.deepEqual(l.map(x => (x.was || x).name), E.notedLines(w, "gerard", TUE, now, sid).lines.map(x => x.name));
});

test("jour allégé (nuit difficile, mal de tête, lendemain de maladie) : la séance donnée se note en entier, pas la marche et la mobilité", () => {
  const w = E.syncWorld(START, T(TUE, 8)), now = T(TUE, 11), sid = "tpl-mobilite-sante-s1", was = lines(w, "gerard", TUE, now, sid), at = T(TUE, 9);
  const sick = E.syncWorld(E.setSick(START, { clientId: "gerard", sick: true }, T("2026-12-21", 10)), T(TUE, 8));
  /** @type {Record<string, World>} */
  const days = {
    "nuit difficile, peu d'énergie": E.saveReadiness(w, { clientId: "gerard", sleep: 1, energy: 1 }, at),
    "mal de tête": E.saveReadiness(w, { clientId: "gerard", sleep: 2, energy: 2, pain: { zone: "tete", score: 6 } }, at),
    "un peu mieux": E.answerRecovery(sick, { clientId: "gerard", answer: "unpeu" }, at),
  };
  for (const [what, x] of Object.entries(days)) {
    assert.equal(E.todayFor(x, "gerard", now, { sessionId: sid })?.mode, "legere", what);
    assert.deepEqual(lines(x, "gerard", TUE, now, sid), was, what);
  }
});

test("une douleur forte redite plus légère, ou partie, le soir : la séance du matin se note telle qu'elle était, sans exercice remplacé", () => {
  const start = E.syncWorld(START, T(TUE, 8)), hurt = E.reportPain(start, { clientId: "gerard", zone: "genou", score: 9 }, T(TUE, 10, 50));
  for (const sid of ["tpl-mobilite-sante-s1", undefined]) for (const score of [2, 0]) {
    const lines = (/** @type {World} */ w) => E.notedLines(E.syncWorld(w, T(WED, 9)), "gerard", TUE, T(WED, 9), sid).lines;
    assert.deepEqual(lines(E.reportPain(hurt, { clientId: "gerard", zone: "genou", score }, T(TUE, 19))), lines(start), `${sid} ${score}`);
  }
});

test("une douleur forte de la veille, sans nouvelles, ménageait déjà la séance : on la retrouve telle quelle, avec l'exercice du programme à côté", () => {
  const eve = E.syncWorld(E.reportPain(START, { clientId: "gerard", zone: "genou", score: 9 }, T("2026-12-21", 20)), T(TUE, 8)), now = T(TUE, 11), sid = "tpl-mobilite-sante-s1";
  const was = E.notedLines(eve, "gerard", TUE, now, sid).lines, own = E.notedLines(E.syncWorld(START, T(TUE, 8)), "gerard", TUE, now, sid).lines;
  assert.ok(was.some(l => l.was), "le genou est ménagé");
  assert.deepEqual(was.map(l => (l.was || l).name), own.map(l => l.name));
  // Redite forte après la séance : ce matin-là, la veille attendait encore des nouvelles.
  assert.deepEqual(E.notedLines(E.reportPain(eve, { clientId: "gerard", zone: "genou", score: 8 }, T(TUE, 10, 50)), "gerard", TUE, now, sid).lines, was);
});

test("la séance laissée ouverte la veille au soir, ou le matériel de l'élève, ne changent pas ce que le coach a donné", () => {
  const w = E.syncWorld(START, T(TUE, 8)), now = T(TUE, 8, 30);
  const open = E.syncWorld(E.startSession(START, { clientId: "gerard", sessionId: "tpl-mobilite-sante-s1" }, T("2026-12-21", 22)), T(TUE, 8));
  assert.equal(E.daysOf(open, "gerard")["2026-12-21"].sessions[0].status, "en_cours");
  assert.deepEqual([E.notedPlan(open, "gerard", TUE, now)?.sessionId, E.notedPlan(open, "gerard", TUE, now)?.name], [E.notedPlan(w, "gerard", TUE, now)?.sessionId, "Posture et épaules"]);
  // Chez lui, sans élastique : une variante. Avec le coach, c'est peut-être l'exercice du programme.
  const bare = E.updateClient(START, { clientId: "gerard", patch: { equipment: ["tapis"] } }, T("2026-12-21", 10)), x = E.syncWorld(bare, T(TUE, 8));
  const subs = P(x, "gerard").sessions.flatMap(se => E.notedLines(x, "gerard", TUE, now, se.id).lines.filter(l => l.was));
  assert.ok(subs.length > 0);
  for (const l of subs) assert.notEqual(l.was?.exerciseId, l.exerciseId);
});

test("feu vert d'un médecin attendu : la mobilité prévue est cochée, le reste est là sans l'être ; le feu vert donné, plus rien n'est de côté", () => {
  const w = E.syncWorld(E.reportAlert(E.syncWorld(START, T(TUE, 8)), { clientId: "gerard", kind: "malaise" }, T(TUE, 9)), T("2026-12-25", 8)), day = "2026-12-25", now = T(day, 11);
  const sid = P(w, "gerard").sessions[1].id, s = E.notedLines(w, "gerard", day, now, sid), was = E.notedLines(E.syncWorld(START, T(day, 8)), "gerard", day, now, sid);
  assert.deepEqual([s.wait, s.stop], [true, ""]);
  assert.deepEqual(s.lines.map(l => l.itemId), was.lines.map(l => l.itemId), "aucun exercice ne manque");
  assert.ok(s.lines.some(l => l.planned) && s.lines.some(l => !l.planned));
  for (const l of s.lines) assert.equal(l.planned, !!E.todayFor(w, "gerard", now, { sessionId: sid })?.items.some(i => i.itemId === l.itemId), l.name);
  const extra = s.lines.find(l => !l.planned), n = E.logSessionForClient(w, { clientId: "gerard", sessionId: sid, sets: [{ itemId: extra?.itemId, exerciseId: extra?.exerciseId, reps: 15 }] }, now);
  assert.deepEqual([log(n, "gerard", day)?.sets.length, log(n, "gerard", day)?.mode], [1, "prudente"], "ce qui a été fait se note, sans proposer de hausse");
  const ok = E.clearHealth(w, { clientId: "gerard", by: "eleve" }, T(day, 9)), after = E.notedLines(ok, "gerard", day, now, sid);
  assert.deepEqual([after.wait, after.lines.every(l => l.planned)], [false, true]);
});

test("douleur moins forte : les exercices qui la ménageaient restent ; celui du programme se note à son nom, sans faux record", () => {
  const w = E.reportPain(E.syncWorld(START, T(SAT, 8)), { clientId: "mehdi", zone: "genou", score: 6 }, T(SAT, 9)), now = T(SAT, 12);
  let seen = 0;
  for (const se of P(w, "mehdi").sessions) {
    const s = E.notedLines(w, "mehdi", SAT, now, se.id);
    assert.deepEqual([s.stop, s.wait], ["", false]);
    for (const l of s.lines.filter(x => x.was)) {
      const it = E.todayFor(w, "mehdi", now, { sessionId: se.id })?.items.find(i => i.itemId === l.itemId);
      assert.deepEqual([l.exerciseId, l.was?.exerciseId], [it?.exerciseId, it?.sub?.from], "le même remplaçant que l'élève");
      const n = E.logSessionForClient(w, { clientId: "mehdi", sessionId: se.id, sets: [{ itemId: l.itemId, exerciseId: l.was?.exerciseId, ...(l.was?.sets[0].reps ? { reps: l.was.sets[0].reps, kg: l.was.sets[0].kg } : { sec: l.was?.sets[0].sec || 30 }) }] }, now);
      assert.equal(log(n, "mehdi", SAT)?.sets[0].exerciseId, l.was?.exerciseId);
      assert.equal(log(n, "mehdi", SAT)?.sets[0].pr, undefined, "les chiffres de d'habitude ne sont pas un record");
      seen++;
    }
  }
  assert.ok(seen > 0);
});

test("règle « Avec mon accord » : une séance notée un jour arrêté ne propose aucune hausse ; un jour ordinaire, si", () => {
  const w0 = E.syncWorld(E.updateClient(START, { clientId: "mehdi", patch: { rules: { autoProgression: false } } }, T("2026-12-21", 9, 40)), T(SAT, 8)), now = T(SAT, 12);
  /** @param {World} w */
  const raises = w => {
    const sid = P(w, "mehdi").sessions[0].id, sets = all(w, "mehdi", SAT, now, sid).map(s => (s.reps ? { ...s, reps: 20 } : s));
    return E.logSessionForClient(w, { clientId: "mehdi", sessionId: sid, sets }, now).decisions.filter(d => d.kind === "hausse_charge" && d.data?.date === SAT).length;
  };
  assert.ok(raises(w0) > 0);
  for (const [what, stop] of Object.entries(STOPS)) assert.equal(raises(stop(w0, "mehdi", T(SAT, 11))), 0, what);
});

test("une séance sans exercice chiffré se note en entier, et compte", () => {
  const w = { ...START, programs: START.programs.map(p => (p.clientId !== "gerard" ? p : { ...p, sessions: p.sessions.map(s => ({ ...s, blocks: [{ id: "b", type: /** @type {const} */ ("texte"), text: "Marche ensemble au parc.", items: [] }] })) })) };
  const now = T(TUE, 11), x = E.syncWorld(w, T(TUE, 8));
  assert.deepEqual(E.notedLines(x, "gerard", TUE, now, P(x, "gerard").sessions[0].id).lines, []);
  const n = E.logSessionForClient(x, { clientId: "gerard", sessionId: P(x, "gerard").sessions[0].id, sets: [] }, now);
  assert.deepEqual([log(n, "gerard", TUE)?.status, paid(n, "gerard").length], ["faite", paid(x, "gerard").length + 1]);
});

test("un jour ordinaire : rien n'est lu deux fois, et rien n'est modifié", () => {
  const days = E.daysOf(START, "karim");
  assert.equal(beforeStop(days, "2026-12-21"), days, "rien à enlever : le même objet");
  const w = E.reportPain(START, { clientId: "karim", zone: "genou", score: 9 }, T("2026-12-21", 9)), was = JSON.stringify(E.daysOf(w, "karim"));
  assert.notEqual(beforeStop(E.daysOf(w, "karim"), "2026-12-21"), E.daysOf(w, "karim"));
  assert.equal(JSON.stringify(E.daysOf(w, "karim")), was);
});

test("effort noté par erreur : la correction l'enlève, et le reste ne bouge pas", () => {
  const now = T(TUE, 11), w = E.logSessionForClient(E.syncWorld(START, T(TUE, 8)), { clientId: "gerard", rpe: 7 }, now), l = log(w, "gerard", TUE);
  const n = E.fixSession(w, { clientId: "gerard", date: TUE, logId: l?.id, rpe: null }, now + 60000), x = log(n, "gerard", TUE);
  assert.equal(l?.rpe, 7);
  assert.ok(x && !("rpe" in x));
  assert.deepEqual({ ...l, rpe: undefined }, { ...x, rpe: undefined });
  assert.equal(E.fixSession(n, { clientId: "gerard", date: TUE, logId: l?.id, rpe: null }, now + 120000), n, "déjà enlevé : rien ne change");
  assert.equal(E.fixSession(w, { clientId: "gerard", date: TUE, logId: l?.id, rpe: 0 }, now), w);
});
