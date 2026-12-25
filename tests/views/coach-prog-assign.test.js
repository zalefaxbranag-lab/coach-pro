// @ts-check
// Assigner (CP-15, CP-17) : nom vu par les élèves, points à vérifier avant d'assigner à plusieurs ; import (CP-08,
// CP-09) : fichier choisi selon ce qu'il est, relecture rangée lisible.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";
import { shownNameOf, assignChecks, zonesLine, needsConfirm, someNames, assignFrom, returnable, returnText } from "../../src/views/coach/assign.js";
import { fileKind, officeMessage } from "../../src/views/coach/import-file.js";
import { validKept } from "../../src/views/coach/import-keep.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Client} Client */
const TZ = "Europe/Paris";
const NOW = tsAt("2026-11-02", 9, 0, TZ);

/**
 * Léa et cinq élèves : Martine (Essentiel, remise en forme), Nina (questionnaire santé « oui »), Karim (Expert, suit
 * déjà Force 5×5), Hugo (Expert, performance), Paul (Complet, perte de poids, genou à ménager).
 * @returns {World}
 */
function world() {
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: NOW, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  const people = [
    ["martine", "Martine", "essentiel", "remise_en_forme"], ["nina", "Nina", "essentiel", "sante_bien_etre"],
    ["karim", "Karim", "expert", "force"], ["hugo", "Hugo", "expert", "performance"], ["paul", "Paul", "complet", "perte_de_poids"],
  ];
  for (const [id, firstName, level, goal] of people) {
    w = E.addClient(w, { firstName, level, goal: { type: goal }, timezone: TZ, id, sex: "X" }, NOW);
    const c = /** @type {any} */ (w.clients.find(x => x.id === id));
    w = E.acceptInvite(w, { code: c.invite.code }, NOW);
  }
  w = E.assignProgram(w, { templateId: "tpl-force-5x5", clientIds: ["karim"] }, NOW);
  return {
    ...w,
    clients: w.clients.map(c => (c.id === "nina" ? { ...c, health: { ...c.health, answers: { coeur: true }, flagged: true, date: "2026-11-01" } }
      : c.id === "paul" ? { ...c, health: { ...c.health, zones: [{ zone: "genou", since: "2026-10-01" }] } } : c)),
  };
}
/** @param {World} w @param {string[]} ids @returns {Client[]} */
const pick = (w, ids) => ids.map(id => /** @type {Client} */ (E.clientOf(w, id)));

test("shownNameOf : le nom proposé aux élèves, sans prénom d'élève ; celui du modèle s'il ne reste rien", () => {
  const firstNames = ["Karim", "Nadia"];
  assert.equal(shownNameOf(/** @type {any} */ ({ name: "PROG FORCE – Karim – bloc 3" }), firstNames), "Force – bloc 3");
  assert.equal(shownNameOf(/** @type {any} */ ({ name: "Haut / Bas" }), firstNames), "Haut / Bas");
  assert.equal(shownNameOf(/** @type {any} */ ({ name: "Nadia" }), firstNames), "Nadia", "rien d'autre : le nom de départ (l'écran prévient)");
});

test("assignFrom(…, name) : le nom vu par les élèves passe à la copie ; le même nom que la source n'est pas un réglage", () => {
  const w = world();
  const t = /** @type {any} */ (E.templateOf(w, "tpl-haut-bas"));
  const n = assignFrom(w, t, ["hugo", "paul"], "prg_x", NOW + 1000, [], "Haut et bas du corps");
  assert.deepEqual(["hugo", "paul"].map(id => E.programFor(n, id)?.name), ["Haut et bas du corps", "Haut et bas du corps"]);
  const same = assignFrom(w, t, ["hugo"], "prg_y", NOW + 1000, [], " Haut / Bas ");
  assert.deepEqual(same, assignFrom(w, t, ["hugo"], "prg_y", NOW + 1000), "même nom : assignation ordinaire");
});

test("assignChecks : santé, reprise face à un programme exigeant, programme déjà suivi ; un élève une fois ; une zone à ménager n'est pas un point à cocher", () => {
  const w = world();
  const force = /** @type {any} */ (E.templateOf(w, "tpl-force-5x5"));
  const checks = assignChecks(w, force, pick(w, ["martine", "nina", "karim", "hugo", "paul"]));
  assert.deepEqual(checks.map(c => [c.id, c.ids]), [
    ["sante", ["nina"]], ["niveau", ["martine", "paul"]], ["deja", ["karim"]],
  ]);
  assert.equal(checks[0].title, "Nina : questionnaire santé « oui »");
  assert.deepEqual(pick(w, ["paul", "karim"]).map(c => zonesLine(c, force)), ["Genou à ménager : l'app adapte ses exercices.", ""], "dite sur sa rangée (RC1-26)");
  const odd = { ...force, sessions: force.sessions.map((/** @type {any} */ s) => ({ ...s, blocks: s.blocks.map((/** @type {any} */ b) => ({ ...b, items: (b.items || []).map((/** @type {any} */ i, /** @type {number} */ k) => (k ? i : { ...i, exerciseId: undefined, name: "Kabuki press" })) })) })) };
  assert.equal(zonesLine(pick(w, ["paul"])[0], odd), "Genou à ménager : l'app adapte les exercices qu'elle connaît.", "un exercice écrit à la main : pas de promesse");
  assert.equal(checks[1].title, "Martine et Paul : en reprise ou en suivi Essentiel");
  assert.equal(checks[2].title, "Karim suit déjà ce programme");
  // Mots sans genre (« ses réponses », pas « lui »), au pluriel quand il y a plusieurs élèves
  assert.equal(checks[0].sub, "Tu n'as pas encore confirmé avoir vu ses réponses (dans « Aujourd'hui »).");
  assert.match(checks[2].sub, /remplace la sienne : ses réglages/);
  const both = E.assignProgram(w, { templateId: "tpl-force-5x5", clientIds: ["hugo"] }, NOW);
  const again = assignChecks(both, force, pick(both, ["karim", "hugo"])).find(c => c.id === "deja");
  assert.equal(again && again.title, "Karim et Hugo suivent déjà ce programme");
  assert.match(again ? again.sub : "", /remplace la leur : leurs réglages/);
  // Programme pour tous : ni reprise ni suivi en cause.
  const easy = /** @type {any} */ (E.templateOf(w, "tpl-fullbody-debutant"));
  assert.deepEqual(assignChecks(w, easy, pick(w, ["martine", "hugo"])).map(c => c.id), []);
  // Avis médical déjà vu avec Nina : plus de point santé.
  const acked = { ...w, clients: w.clients.map(c => (c.id === "nina" ? { ...c, health: { ...c.health, coachAck: NOW } } : c)) };
  assert.deepEqual(assignChecks(acked, force, pick(acked, ["nina"])).map(c => c.id), ["niveau"]);
});

test("needsConfirm : à partir de 3 élèves, ou de 2 avec un point à vérifier ou un programme remplacé ; jamais pour un seul", () => {
  assert.equal(needsConfirm(1, 3, 1), false);
  assert.equal(needsConfirm(2, 0, 0), false);
  assert.equal(needsConfirm(2, 1, 0), true);
  assert.equal(needsConfirm(2, 0, 1), true);
  assert.equal(needsConfirm(3, 0, 0), true);
  assert.equal(needsConfirm(18, 0, 0), true);
});

test("« Tu pourras y revenir… » : seulement pour ceux dont le programme a commencé, et dit avant d'assigner", () => {
  const D = (/** @type {number} */ n) => NOW + n * 86400000;
  // Karim a fait une séance de Force 5×5 ; Hugo vient de le recevoir et n'a rien commencé.
  let w = E.assignProgram(world(), { templateId: "tpl-force-5x5", clientIds: ["hugo"] }, NOW);
  w = E.logSessionForClient(w, { clientId: "karim" }, D(1));
  const t = /** @type {any} */ (E.templatesOf(w).find(x => x.id === "tpl-haut-bas")), backs = returnable(w, t, pick(w, ["karim", "hugo", "martine"]), D(2));
  assert.ok(t);
  assert.deepEqual(backs.map(c => c.id), ["karim"]);
  assert.equal(returnText(backs, 1), "Tu pourras y revenir pendant 4 semaines, depuis sa fiche.");
  assert.equal(returnText(backs, 2, w), "Pour Karim, tu pourras y revenir pendant 4 semaines, depuis sa fiche.");
  assert.equal(returnText(pick(w, ["karim", "hugo"]), 2, w), "Tu pourras y revenir pendant 4 semaines, depuis leur fiche.");
  assert.equal(returnText([], 2, w), "");
  assert.deepEqual(returnable(w, t, [], D(2)), []);
});

test("someNames : trois prénoms au plus, puis « et N autres »", () => {
  const c = (/** @type {string} */ firstName) => /** @type {Client} */ (/** @type {any} */ ({ firstName }));
  assert.equal(someNames([c("Nina")]), "Nina");
  assert.equal(someNames([c("Nina"), c("Paul"), c("Hugo")]), "Nina, Paul et Hugo");
  assert.equal(someNames([c("Nina"), c("Paul"), c("Hugo"), c("Anne")]), "Nina, Paul et 2 autres");
});

test("fileKind : PDF, photo, texte (CSV, TSV, TXT), Excel ou Word, autre ; le nom suffit quand le type manque", () => {
  /** @param {string} name @param {string} [type] */
  const f = (name, type = "") => /** @type {File} */ (/** @type {any} */ ({ name, type, size: 1000 }));
  const cases = /** @type {[File, string][]} */ ([
    [f("programme.csv", "text/csv"), "texte"], [f("p.tsv"), "texte"], [f("notes.txt"), "texte"],
    [f("prog.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"), "office"], [f("doc.docx"), "office"],
    [f("p.numbers"), "office"], [f("p.pages"), "office"],
    [f("scan.pdf", "application/pdf"), "pdf"], [f("SCAN.PDF"), "pdf"],
    [f("photo.heic"), "image"], [f("photo.jpg", "image/jpeg"), "image"],
    [f("archive.zip", "application/zip"), "autre"], [f("sans-extension"), "autre"],
  ]);
  for (const [file, kind] of cases) assert.equal(fileKind(file), kind, file.name);
  assert.match(officeMessage(f("prog.xlsx")), /Excel et Numbers ne sont pas encore lus.*colle-les dans .*Texte collé/);
  assert.match(officeMessage(f("doc.docx")), /Word et Pages ne sont pas encore lus/);
});

test("validKept : une relecture rangée se reprend seulement si sa forme est complète", () => {
  const review = { draft: { id: "p", name: "X", sessions: [] }, lines: [], kept: [], label: "ia", fileName: "a.pdf" };
  assert.equal(validKept({ review, at: 1 }), true);
  assert.equal(validKept({ review: { ...review, label: "autre" }, at: 1 }), false);
  assert.equal(validKept({ review: { ...review, draft: { id: "p" } }, at: 1 }), false);
  assert.equal(validKept({ review, at: "hier" }), false);
  for (const bad of [null, undefined, 42, "x", {}]) assert.equal(validKept(bad), false, String(bad));
});
