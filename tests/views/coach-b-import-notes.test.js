// @ts-check
// Rangement des notes d'un import (CP-05, CP-06, CP-07, CP-20) : ce qui est interne va dans les notes privées du coach,
// les consignes pour l'élève sont mises en clair, les charges semaine par semaine sont lues ; rien n'est perdu.
import { test } from "node:test";
import assert from "node:assert/strict";
import { validateProgram, repairProgram } from "../../src/domain/program.js";
import { plainLine, plainSafety, isHeaderLine, isInternal, sortImportNotes, splitByWeek, withLibraryNames, libraryRenames, importDraft }
  from "../../src/views/coach/import-model.js";
import { privateNote } from "../../src/views/coach/import-review.js";
import { weekPlanText } from "../../src/views/coach/editor-model.js";

/** Programme lu dans la photo d'une feuille manuscrite (forme renvoyée par le relais ; données synthétiques). */
function photo() {
  const pid = "prg-imp-photo";
  return {
    id: pid, name: "NADIA — reprise ⚠ genou G", goal: "remise_en_forme", level: "tous", version: 1, updatedAt: 0,
    schedule: { mode: "souple", perWeek: 2 },
    notes: "Client : Nadia B.\nrepos 1'30 entre séries (sauf gainage 45s)\nsi dlr genou > 3/10 → STOP + me prévenir\nS3-S4 : +1 série partout si ok\nExercice | Séries | Reps | S1 | S2",
    sessions: [
      { id: `${pid}-s1`, name: "SÉANCE A", blocks: [
        { id: `${pid}-s1-b1`, type: "texte", text: "- échauf : vélo 8' tranquil", items: [] },
        { id: `${pid}-s1-b2`, type: "series", items: [
          { id: `${pid}-s1-b2-i1`, name: "ROWING 1 BRAS DM", sets: 3, reps: [10, 10], note: "?? ; /côté" },
          { id: `${pid}-s1-b2-i2`, name: "Squat barre", sets: 4, reps: [6, 6], pct: 75, note: "S2 : 77,5 % ; S3 : 80 % ; S4 (deload) : 65 %" },
          { id: `${pid}-s1-b2-i3`, name: "Step up bas", sets: 3, reps: [8, 8], note: "/j ; remplace « fentes AR » (barré)" },
          { id: `${pid}-s1-b2-i4`, name: "Tractions", sets: 3, reps: [5, 5], kg: 10, note: "S2 : +12,5 kg ; S4 : PDC" },
        ] },
      ] },
    ],
  };
}

test("plainSafety : la consigne de sécurité en français simple, adressée à l'élève", () => {
  assert.equal(plainSafety("si dlr genou > 3/10 → STOP + me prévenir"), "Si ta douleur au genou dépasse 3 sur 10 : arrête et préviens-moi.");
  assert.equal(plainSafety("Si douleur épaule D > 4/10 : stop"), "Si ta douleur à l'épaule droite dépasse 4 sur 10 : arrête.");
  assert.equal(plainSafety("si dlr genou G ≥ 5/10 : stop"), "Si ta douleur au genou gauche atteint 5 sur 10 : arrête.");
});

test("plainLine : abréviations et notations du coach mises en clair, sans rien inventer", () => {
  const cases = [
    ["repos 1'30 entre séries (sauf gainage 45s)", "Repos 1 min 30 entre séries (sauf gainage 45 s)"],
    ["- échauf : vélo 8' tranquil", "Échauffement : vélo 8 min tranquille"],
    ["- marche 10' + étirmts", "Marche 10 min + étirements"],
    ["pause 2\"", "Pause 2 s"],
    ["pas sous 90° !!", "Pas sous 90° !"],
    ["/côté", "Par côté"],
    ["2x8/j", "2x8 par jambe"],
    ["si mal au dos, arrête et préviens-moi", "Si tu as mal au dos, arrête et préviens-moi"],
    ["10 semaines, 4 séances", "10 semaines, 4 séances"],
  ];
  for (const [from, to] of cases) assert.equal(plainLine(from), to, from);
});

test("isHeaderLine / isInternal : en-têtes de tableau et remarques internes reconnus, une consigne non", () => {
  for (const l of ["S1 / S2 / S3 / S4 (deload)", "Exercice | Séries | Reps | S1 | S2", "Exercice\tSéries\tReps\tS1\tS2\tS3\tS4 (deload)"]) assert.ok(isHeaderLine(l), l);
  for (const l of ["Séance A", "Lundi", "Pas sous 90°"]) assert.ok(!isHeaderLine(l), l);
  for (const l of ["Rowing 1 bras DM 3x10 ??", "remplace « fentes AR » (barré)", "rayé : fentes"]) assert.ok(isInternal(l), l);
  for (const l of ["Pas sous 90°", "Genoux au sol"]) assert.ok(!isInternal(l), l);
});

test("sortImportNotes : interne → notes privées, consignes en clair, nom propre, charges des semaines lues", () => {
  const src = photo();
  const { program: p, info, weekly } = sortImportNotes(/** @type {any} */ (src), { firstNames: ["Karim"] });
  assert.equal(p.name, "Reprise", "sans prénom ni remarque « ⚠ »");
  assert.equal(p.notes, "Repos 1 min 30 entre séries (sauf gainage 45 s)\nSi ta douleur au genou dépasse 3 sur 10 : arrête et préviens-moi.");
  const mine = String(p.coachNotes).split("\n");
  assert.deepEqual(mine, [
    "Titre du document : NADIA — reprise ⚠ genou G",
    "Client : Nadia B.",
    "S3-S4 : +1 série partout si ok",
    "Rowing 1 bras DM : ??",
    "Squat barre : S2 : 77,5 % ; S3 : 80 % ; S4 (deload) : 65 %",
    "Step up bas : remplace « fentes AR » (barré)",
    "Tractions : S2 : +12,5 kg ; S4 : PDC",
  ]);
  assert.deepEqual(info, { moved: 6, names: ["Nadia"], dropped: 1, safety: 1, title: "NADIA — reprise ⚠ genou G" });
  const s = p.sessions[0];
  assert.equal(s.name, "Séance A");
  assert.equal(s.blocks[0].text, "Échauffement : vélo 8 min tranquille");
  const items = s.blocks[1].items;
  assert.deepEqual(items.map(it => [it.name, it.note]), [
    ["Rowing 1 bras DM", "Par côté"], ["Squat barre", undefined], ["Step up bas", "Par jambe"], ["Tractions", undefined],
  ]);
  assert.deepEqual(weekly.weeks, [2, 3, 4]);
  assert.deepEqual(weekly.deload, [4]);
  assert.deepEqual(weekly.items[items[1].id], { 2: { pct: 77.5, text: "77,5 %" }, 3: { pct: 80, text: "80 %" }, 4: { pct: 65, text: "65 %" } });
  assert.deepEqual(weekly.items[items[3].id], { 2: { kg: 12.5, text: "+12,5 kg" }, 4: { bw: true, text: "PDC" } });
  assert.deepEqual(validateProgram(repairProgram(p)), [], "programme valide");
  assert.equal(src.notes.startsWith("Client"), true, "le résultat reçu n'est pas modifié");
});

test("sortImportNotes : un programme déjà propre ne bouge pas (rien de déplacé, aucun nom touché)", () => {
  const clean = { id: "p", name: "Haut / Bas", goal: "force", level: "tous", notes: "Échauffement 10 min avant chaque séance.", version: 1, updatedAt: 0,
    schedule: { mode: "souple", perWeek: 2 }, sessions: [{ id: "s1", name: "Séance A", blocks: [{ id: "b1", type: "series", items: [{ id: "i1", name: "Squat barre", sets: 3, reps: [5, 5], note: "Dos droit" }] }] }] };
  const { program: p, info, weekly } = sortImportNotes(/** @type {any} */ (clean));
  assert.equal(p.name, "Haut / Bas");
  assert.equal(p.notes, "Échauffement 10 min avant chaque séance.");
  assert.equal(p.coachNotes, undefined);
  assert.deepEqual(info, { moved: 0, names: [], dropped: 0, safety: 0 });
  assert.deepEqual(weekly.weeks, []);
  assert.equal(p.sessions[0].blocks[0].items[0].note, "Dos droit");
});

test("splitByWeek : une séance par semaine, chacune avec ses charges ; semaine allégée nommée ; ids de la semaine 1 gardés", () => {
  const { program, weekly } = sortImportNotes(/** @type {any} */ (photo()));
  const p = splitByWeek(program, weekly);
  assert.deepEqual(p.sessions.map(s => s.name), ["Séance A · semaine 1", "Séance A · semaine 2", "Séance A · semaine 3", "Séance A · semaine 4 (allégée)"]);
  assert.equal(p.weeks, 4);
  const squat = p.sessions.map(s => s.blocks[1].items[1]);
  assert.deepEqual(squat.map(it => it.pct), [75, 77.5, 80, 65]);
  const pull = p.sessions.map(s => s.blocks[1].items[3]);
  assert.deepEqual(pull.map(it => it.kg), [10, 12.5, 10, undefined], "semaine sans charge écrite : celle de la semaine 1 ; « PDC » : sans charge");
  assert.equal(p.sessions[0].id, program.sessions[0].id);
  assert.equal(p.sessions[1].id, `${program.sessions[0].id}-sem2`);
  assert.equal(new Set(p.sessions.flatMap(s => s.blocks.flatMap(b => b.items.map(it => it.id)))).size, 16, "ids uniques");
  assert.deepEqual(validateProgram(repairProgram(p)), []);
  assert.equal(splitByWeek(program, { weeks: [], deload: [], items: {} }), program, "aucune semaine 2 : rien");
  // En-tête de l'éditeur : « semaines 1 à 4 » plutôt que quatre noms à la suite (et pas « une semaine sur quatre »)
  const lunJeu = { ...program, schedule: { mode: "fixe", days: [1, 4] },
    sessions: [program.sessions[0], { ...program.sessions[0], id: "jeu", name: "Jeudi" }].map((s, i) => ({ ...s, name: i ? "Jeudi" : "Lundi" })) };
  const split = splitByWeek(/** @type {any} */ (lunJeu), weekly);
  assert.equal(weekPlanText(split), "Lun : semaines 1 à 4 · Jeu : semaines 1 à 4");
  assert.equal(weekPlanText({ ...p, schedule: { mode: "fixe", days: [2] } }), "Mar : Séance A · semaines 1 à 4");
});

test("withLibraryNames : les noms de la bibliothèque pour l'élève, seulement pour les exercices reliés", () => {
  const p = /** @type {any} */ ({ id: "p", name: "X", sessions: [{ id: "s", name: "A", blocks: [{ id: "b", type: "series", items: [
    { id: "i1", name: "DC haltères", exerciseId: "developpe-couche-halteres" },
    { id: "i2", name: "Exercice maison" },
    { id: "i3", name: "Développé couché haltères", exerciseId: "developpe-couche-halteres" },
  ] }] }] });
  assert.deepEqual(libraryRenames(p), [{ from: "DC haltères", to: "Développé couché haltères" }]);
  const n = withLibraryNames(p);
  assert.deepEqual(n.sessions[0].blocks[0].items.map((/** @type {any} */ it) => it.name), ["Développé couché haltères", "Exercice maison", "Développé couché haltères"]);
  assert.equal(withLibraryNames(n), n, "rien à changer : même programme");
});

test("importDraft : relecture avec les notes rangées, les prénoms des élèves retirés du nom, les semaines lues", () => {
  const program = photo();
  const lines = ["NADIA — reprise ⚠ genou G", "sem 1→4 · 2x/sem (lun + jeu)"];
  const r = importDraft({ program: /** @type {any} */ (program), lines, unmapped: [lines[1]] }, "ia", "nadia.jpg", { firstNames: ["Nadia"] });
  assert.equal(r.draft.name, "Reprise");
  assert.ok(r.info && r.info.names.includes("Nadia"));
  assert.ok(r.weekly && r.weekly.weeks.length === 3);
  assert.match(String(r.draft.coachNotes), /sem 1→4 · 2x\/sem \(lun \+ jeu\)/, "ligne non comprise, hors séance : dans les notes privées");
  assert.doesNotMatch(String(r.draft.notes), /sem 1→4|Client|\?\?|barré/);
});

test("privateNote : ce que la relecture dit au coach, accordé", () => {
  assert.equal(privateNote({ moved: 2, names: ["Nadia"], dropped: 0, safety: 1, title: "NADIA — reprise" }, "élève"),
    "2 remarques de ton document sont rangées dans tes notes privées (doutes, ratures, suite des charges…) : l'élève ne les voit pas. Le prénom Nadia n'est plus dans le nom du programme.");
  assert.equal(privateNote({ moved: 1, names: ["Thomas"], dropped: 1, safety: 0 }, "client"),
    "1 remarque de ton document est rangée dans tes notes privées (doutes, ratures, suite des charges…) : le client ne la voit pas. Le prénom Thomas reste dans tes notes privées.");
  assert.equal(privateNote({ moved: 0, names: [], dropped: 0, safety: 0 }, "élève"), "");
  assert.equal(privateNote(undefined, "élève"), "");
});
