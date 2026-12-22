// @ts-check
// La journée d'un élève, dite à son coach (engine/coach-day.js) : une forme donnée à moitié (RC-04 = RE-09), plusieurs douleurs
// (RE-11), une douleur forte sans nouvelles à côté d'une autre qui est finie (RE-03), et la vraie raison d'une séance adaptée.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { tsAt, addDays } from "../../src/lib/dates.js";
import { HEALTH_QUESTIONS, JOINT_ID } from "../../src/domain/health.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Client} Client */
const TZ = "Europe/Paris", MON = "2026-11-02";
/** @param {number} n @param {number} h @param {number} [m] */
const T = (n, h, m = 0) => tsAt(addDays(MON, n), h, m, TZ);

/** Sam, lundi, mercredi, vendredi, arrivé le 26 octobre. @param {any} [extra] @returns {World} */
function sam(extra = {}) {
  const t = T(-7, 8);
  /** @type {World} */
  const blank = { v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  let w = E.addClient(blank, { firstName: "Sam", level: "complet", format: "distance", timezone: TZ, id: "sam", templateId: "tpl-fullbody-debutant", ...extra }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  const p = E.programFor(w, "sam");
  assert.ok(p);
  return E.updateProgram(w, { program: { ...p, schedule: { mode: "fixe", days: [1, 3, 5] } } }, t);
}
/** @param {World} w */
const S = w => /** @type {Client} */ (E.clientOf(w, "sam"));
/** @param {World} w @param {number} now */
const tile = (w, now) => E.formOfDay(w, S(w), now);
/** @param {World} w @param {number} now */
const texts = (w, now) => tile(w, now).lines.map(l => l.text);
/** @param {World} w @param {number} now */
const mode = (w, now) => { const p = E.todayFor(w, "sam", now); assert.ok(p); return E.modeSaid(w, S(w), p); };
/** @param {World} w @param {any} a @param {number} t */
const form = (w, a, t) => { const n = E.saveReadiness(w, { clientId: "sam", ...a }, t); assert.notEqual(n, w); return n; };
/** @param {World} w @param {string} zone @param {number} score @param {number} t @param {string} [note] */
const hurts = (w, zone, score, t, note) => { const n = E.reportPain(w, { clientId: "sam", zone, score, ...(note ? { note } : {}) }, t); assert.notEqual(n, w); return n; };

test("forme donnée à moitié : ce qui est dit se lit, ce qui ne l'est pas aussi, jamais « Aucune douleur » à la place de l'élève", () => {
  const w = sam(), at = T(0, 8), now = T(0, 9);
  assert.deepEqual(tile(w, now), { lines: [], said: false }, "rien de dit : pas de tuile");
  /** @type {[any, string[]][]} */
  const cases = [
    [{ sleep: 1 }, ["Mauvaise nuit", "Pas dit : énergie et douleur"]],
    [{ energy: 1 }, ["Énergie basse", "Pas dit : nuit et douleur"]],
    [{ sleepH: 7.5 }, ["Nuit de 7\u00a0h\u00a030", "Pas dit : énergie et douleur"]],
    [{ sleep: 1, sleepH: 4.25, energy: 1 }, ["Mauvaise nuit (4\u00a0h\u00a015)", "Énergie basse", "Pas dit : douleur"]],
    [{ sleep: 3, energy: 3, pain: null }, ["Bonne nuit", "Énergie haute", "Aucune douleur"]],
    [{ sleep: 2, energy: 2, pains: [{ zone: "genou", score: 6 }] }, ["Nuit correcte", "Énergie moyenne", "Douleur : genou, 6/10"]],
  ];
  for (const [a, want] of cases) {
    const n = form(w, a, at);
    assert.deepEqual([texts(n, now), tile(n, now).said], [want, true], JSON.stringify(a));
  }
  // « J'ai mal » seul : la nuit et l'énergie restent à dire.
  assert.deepEqual(texts(hurts(w, "epaule", 3, at), now), ["Douleur : épaule, 3/10", "Pas dit : nuit et énergie"]);
  // Une réponse à « Tu vas mieux ? » seule n'est pas une forme du jour.
  const sick = E.setSick(w, { clientId: "sam", sick: true }, T(-1, 9));
  assert.deepEqual(tile(E.answerRecovery(sick, { clientId: "sam", answer: "oui" }, at), now), { lines: [], said: false });
});

test("plusieurs douleurs le même jour : une ligne chacune, la plus forte d'abord, un signal en rouge, une gêne en orange", () => {
  const w = form(sam(), { sleep: 2, energy: 2, pains: [{ zone: "epaule", score: 2 }, { zone: "genou", score: 6 }, { zone: "bas_dos", score: 5 }] }, T(0, 8));
  const pains = tile(w, T(0, 9)).lines.filter(l => l.key.startsWith("mal-"));
  assert.deepEqual(pains.map(l => [l.text, l.tone]), [["Douleur : genou, 6/10", "danger"], ["Douleur : bas du dos, 5/10", "danger"], ["Douleur : épaule, 2/10", "warn"]]);
});

test("deux douleurs fortes hier, des nouvelles d'une seule ce matin : l'autre passe avant, et rien ne dit « Aucune douleur » (RE-03)", () => {
  let w = hurts(sam(), "bas_dos", 9, T(0, 19));
  w = hurts(w, "nuque", 8, T(0, 19, 1));
  const now = T(1, 9);
  // Rien de dit ce matin : la tuile est là quand même, pour ce qui attend.
  assert.deepEqual([texts(w, now), tile(w, now).said], [["Bas du dos : pas de nouvelles depuis hier (9/10)", "Nuque : pas de nouvelles depuis hier (8/10)"], false]);
  w = hurts(w, "bas_dos", 0, T(1, 8));
  // Et le dos, qui va mieux : personne ne l'a encore examiné (ELV-08).
  assert.deepEqual(texts(w, now), ["Nuque : pas de nouvelles depuis hier (8/10)", "Bas du dos : pas encore d'avis médical depuis hier (9/10)", "Bas du dos : plus de douleur", "Pas dit : nuit et énergie"]);
  assert.equal(tile(w, now).lines[0].tone, "danger");
  // Le bandeau, la liste et la file citent d'abord celle qui attend, pas celle qui est finie.
  assert.equal(E.clientState(w, "sam", now).sentence, "Sam a mal à la nuque (8/10) depuis hier.");
  assert.deepEqual(E.painsOf(w, S(w), now).map(p => p.zone), ["nuque", "bas_dos"]);
  // La nuit notée ensuite n'y change rien ; « plus mal » pour la nuque, et tout est dit.
  const night = form(w, { sleep: 3, energy: 3 }, T(1, 8, 10));
  assert.ok(texts(night, now).includes("Nuque : pas de nouvelles depuis hier (8/10)") && !texts(night, now).includes("Aucune douleur"));
  let over = hurts(w, "nuque", 0, T(1, 8, 20));
  assert.deepEqual(texts(over, now).slice(2), ["Aucune douleur", "Pas dit : nuit et énergie"]);
  for (const zone of ["nuque", "bas_dos"]) over = E.answerExam(over, { clientId: "sam", zone, answer: "oui" }, T(1, 8, 30));
  assert.deepEqual(texts(over, now), ["Aucune douleur", "Pas dit : nuit et énergie"]);
  assert.equal(E.clientState(over, "sam", now).sentence, "Sam a eu mal au bas du dos (9/10) hier.");
  // Trois jours après, toujours sans nouvelles de la nuque : le jour est dit.
  assert.equal(texts(w, T(3, 9))[0], "Nuque : pas de nouvelles depuis lundi (8/10)");
});

test("forme pas partagée : aucune ligne ; notée pendant une période restée privée : ni « noté », ni « rien noté »", () => {
  const off = E.setConsent(form(sam(), { sleep: 1, energy: 1, pains: [{ zone: "genou", score: 9 }] }, T(0, 8)), { clientId: "sam", scope: "forme", value: false }, T(0, 8, 5));
  assert.deepEqual(tile(off, T(0, 9)), { lines: [], said: false });
  let w = E.setConsent(sam(), { clientId: "sam", scope: "forme", value: false }, T(0, 7));
  w = E.setConsent(form(w, { sleep: 1 }, T(0, 8)), { clientId: "sam", scope: "forme", value: true }, T(0, 8, 30));
  assert.deepEqual(tile(w, T(0, 9)), { lines: [], said: false });
  assert.deepEqual([...E.hiddenToday(w, S(w), addDays(MON, 0))], ["forme"]);
  assert.equal(E.hiddenToday(sam(), S(sam()), addDays(MON, 0)).size, 0);
});

test("ancien monde : une douleur notée 0 se lit « plus de douleur » pour sa zone, sans rien casser", () => {
  const w = sam(), d = addDays(MON, 0);
  const old = { ...w, days: { ...w.days, sam: { [d]: { date: d, sessions: [], readiness: /** @type {any} */ ({ at: T(0, 8), sleep: 2, energy: 2, pain: { zone: "genou", score: 0 } }) } } } };
  assert.deepEqual(texts(old, T(0, 9)), ["Nuit correcte", "Énergie moyenne", "Genou : plus de douleur"]);
});

test("pourquoi la séance est adaptée : la vraie raison, dans l'ordre où elle se décide", () => {
  const w = sam(), at = T(0, 8), now = T(0, 9), tired = { sleep: 1, energy: 1, pain: null };
  assert.equal(mode(w, now), "");
  assert.equal(mode(form(w, { sleep: 3, energy: 3, pain: null }, at), now), "");
  assert.equal(mode(form(w, tired, at), now), "version légère (forme basse)");
  assert.equal(mode(form(w, { sleep: 2, energy: 2, pains: [{ zone: "tete", score: 7 }] }, at), now), "version légère (mal de tête)");
  assert.equal(mode(form(w, { sleep: 2, energy: 2, pains: [{ zone: "genou", score: 6 }] }, at), now), "mode prudent (douleur signalée)");
  // Un malaise vendredi : le feu vert d'un médecin est attendu, sans rien noter ce matin, et même avec une bonne nuit.
  const ill = E.reportAlert(w, { clientId: "sam", kind: "malaise" }, T(-3, 18));
  assert.equal(mode(ill, now), "version légère (feu vert d'un médecin attendu)");
  assert.equal(mode(form(ill, tired, at), now), "version légère (feu vert d'un médecin attendu)");
  // Malade hier, « un peu » mieux ce matin.
  const sick = E.answerRecovery(E.setSick(w, { clientId: "sam", sick: true }, T(-1, 9)), { clientId: "sam", answer: "unpeu" }, at);
  assert.equal(mode(sick, now), "version légère (se remet d'un jour malade)");
  // Genou à 9/10 vendredi, sans nouvelles : rien n'est signalé aujourd'hui, c'est l'attente qui adapte.
  assert.equal(mode(hurts(w, "genou", 9, T(-3, 18)), now), "mode prudent (douleur forte, sans nouvelles)");
});

test("forme pas partagée : la séance adaptée se dit sans sa raison, sauf celle que le coach a déjà (feu vert, questionnaire)", () => {
  const at = T(0, 8), now = T(0, 9);
  const off = (/** @type {World} */ w) => E.setConsent(w, { clientId: "sam", scope: "forme", value: false }, T(0, 8, 30));
  assert.equal(mode(off(form(sam(), { sleep: 1, energy: 1, pain: null }, at)), now), "version légère (adaptée aujourd'hui)");
  assert.equal(mode(off(form(sam(), { sleep: 2, energy: 2, pains: [{ zone: "genou", score: 6 }] }, at)), now), "version adaptée aujourd'hui");
  assert.equal(mode(off(E.reportAlert(sam(), { clientId: "sam", kind: "malaise" }, T(-3, 18))), now), "version légère (feu vert d'un médecin attendu)");
  const answers = Object.fromEntries(HEALTH_QUESTIONS.map(q => [q.id, q.id === JOINT_ID]));
  const joint = E.answerHealth(sam(), { clientId: "sam", answers, whereUnsure: true }, T(-2, 9));
  assert.deepEqual([mode(joint, now), mode(off(joint), now)], ["mode prudent (os ou articulation, sans savoir où)", "mode prudent (os ou articulation, sans savoir où)"]);
});

test("deux douleurs pendant la même séance : la carte de chacune ne compte que ses exercices à elle (RE-11 c)", () => {
  let w = E.startSession(sam(), { clientId: "sam" }, T(0, 18));
  w = hurts(w, "genou", 5, T(0, 18, 5));
  const knee = E.daysOf(w, "sam")[addDays(MON, 0)].sessions[0].subs.length;
  w = hurts(w, "bas_dos", 5, T(0, 18, 10));
  const subs = E.daysOf(w, "sam")[addDays(MON, 0)].sessions[0].subs;
  assert.ok(knee > 0 && subs.length > knee, "chacune change au moins un exercice");
  const cards = E.queue(w, T(0, 18, 12)).filter(c => c.clientId === "sam" && c.type === "securite");
  const of = (/** @type {string} */ zone) => { const c = cards.find(x => x.ref.zone === zone); assert.ok(c, zone); return c; };
  for (const [zone, au] of [["genou", "au genou"], ["bas_dos", "au bas du dos"]]) {
    const own = subs.filter(s => s.why.includes(`Douleur ${au}`)), c = of(zone);
    assert.equal(c.ref.subs.length, own.length, zone);
    assert.match(c.why, own.length > 1 ? new RegExp(`${own.length} exercices remplacés`) : /Exercice (remplacé|retiré)/);
    // La réponse proposée ne cite que son remplaçant à elle.
    const to = own.map(s => s.to).filter(Boolean).map(id => id), other = subs.filter(s => s.to && !to.includes(s.to));
    for (const s of other) assert.ok(!c.ref.subs.some((/** @type {any} */ x) => x.to === s.to));
  }
});

test("séance notée par le coach avec un autre exercice sur une ligne : aucune hausse proposée pour l'exercice du programme, pas fait", () => {
  let w = E.updateClient(sam({ format: "presentiel" }), { clientId: "sam", patch: { rules: { autoProgression: false } } }, T(-6, 9));
  const s = E.programFor(w, "sam")?.sessions[0], it = s?.blocks.filter(b => b.type !== "mobilite").flatMap(b => b.items).find(i => i.exerciseId && Array.isArray(i.reps));
  assert.ok(s && it);
  const top = /** @type {number[]} */ (/** @type {any} */ (it).reps)[1];
  /** @param {any} extra */
  const sets = extra => [1, 2, 3, 4].slice(0, it.sets || 3).map(() => ({ itemId: it.id, reps: top, kg: 12, ...extra }));
  const mine = (/** @type {World} */ x) => x.decisions.filter(d => d.kind === "hausse_charge" && d.data && d.data.itemId === it.id);
  w = E.logSessionForClient(w, { clientId: "sam", sessionId: s.id, rpe: 6, sets: sets({}) }, T(0, 19));
  assert.equal(mine(w).length, 1, "toutes les répétitions faites : une hausse à valider");
  const swap = (/** @type {World} */ x) => E.logSessionForClient(x, { clientId: "sam", sessionId: s.id, rpe: 6, sets: sets({ exerciseId: "hip-thrust", reps: 10, kg: 40 }) }, T(7, 19));
  const other = swap(w);
  assert.equal(E.daysOf(other, "sam")[addDays(MON, 7)].sessions[0].sets[0].exerciseId, "hip-thrust");
  assert.deepEqual(mine(other), mine(w), "la proposition d'avant attend toujours, telle quelle");
  const refused = E.refuseDecision(w, { decisionId: mine(w)[0].id }, T(1, 9));
  assert.deepEqual(mine(swap(refused)).map(d => d.status), ["refusee"], "refusée : pas redemandée sans que l'exercice ait été refait");
});
