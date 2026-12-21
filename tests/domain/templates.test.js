// Tests des modèles intégrés (node:test).
import { test } from "node:test";
import assert from "node:assert/strict";
import { TEMPLATES, getTemplate } from "../../src/domain/templates.js";
import { getExercise } from "../../src/domain/exercises.js";
import { BLOCK_TYPES, validateProgram, repairProgram, itemsOf, describeItem, describeBlock } from "../../src/domain/program.js";

const IDS = ["tpl-fullbody-debutant", "tpl-reprise-douce", "tpl-haut-bas", "tpl-seche-expert", "tpl-renfo-coureur", "tpl-force-5x5", "tpl-force-pourcent", "tpl-perte-poids-circuit", "tpl-mobilite-sante"];

test("exactement les 9 modèles attendus, valides, version 1, bibliothèque", () => {
  assert.deepEqual(TEMPLATES.map(t => t.id), IDS);
  for (const t of TEMPLATES) {
    assert.deepEqual(validateProgram(t), [], t.id);
    assert.equal(t.version, 1);
    assert.equal(t.updatedAt, 0);
    assert.deepEqual(t.source, { kind: "bibliotheque" });
    assert.equal(getTemplate(t.id), t);
    assert.deepEqual(repairProgram(t), t, `${t.id} : la réparation ne change rien`);
    assert.ok(t.notes && t.notes.length < 400, `${t.id} : notes courtes`);
  }
  assert.equal(getTemplate("tpl-inconnu"), undefined);
});

test("ids uniques partout (modèles, séances, blocs, exercices)", () => {
  const seen = new Set();
  for (const t of TEMPLATES) {
    for (const id of [t.id, ...t.sessions.flatMap(s => [s.id, ...s.blocks.flatMap(b => [b.id, ...b.items.map(i => i.id)])])]) {
      assert.ok(!seen.has(id), `id en double : ${id}`);
      seen.add(id);
    }
  }
});

test("tous les exerciseId et alternatives existent ; noms repris de la bibliothèque", () => {
  for (const t of TEMPLATES) {
    for (const s of t.sessions) {
      for (const it of itemsOf(s)) {
        const ex = getExercise(it.exerciseId);
        assert.ok(ex, `${t.id} : ${it.exerciseId}`);
        assert.equal(it.name, ex.name);
        assert.ok(Array.isArray(it.alternatives) && it.alternatives.length >= 2, `${t.id} : ${it.id}`);
        for (const a of it.alternatives) assert.ok(getExercise(a), `${t.id} : alternative ${a}`);
        assert.ok(describeItem(it).length > 0, `${t.id} : ${it.id} sans prescription`);
      }
      for (const b of s.blocks) assert.ok(describeBlock(b).length > 0);
    }
  }
});

test("ensemble, les modèles utilisent tous les types de bloc", () => {
  const used = new Set(TEMPLATES.flatMap(t => t.sessions.flatMap(s => s.blocks.map(b => b.type))));
  for (const b of BLOCK_TYPES) assert.ok(used.has(b.type), `type ${b.type} jamais utilisé`);
});

test("chaque modèle respecte sa fiche", () => {
  const T = Object.fromEntries(TEMPLATES.map(t => [t.id, t]));
  const types = (/** @type {any} */ t) => new Set(t.sessions.flatMap(s => s.blocks.map(b => b.type)));
  const items = (/** @type {any} */ t) => t.sessions.flatMap(itemsOf);

  const fb = T["tpl-fullbody-debutant"];
  assert.equal(fb.level, "essentiel");
  assert.deepEqual(fb.schedule, { mode: "fixe", days: [1, 3, 5] });
  assert.deepEqual(fb.sessions.map(s => s.name), ["Séance A", "Séance B", "Séance C"]);

  const rd = T["tpl-reprise-douce"];
  assert.equal(rd.level, "essentiel");
  assert.deepEqual(rd.schedule, { mode: "souple", perWeek: 2 });
  assert.ok(types(rd).has("mobilite"));
  assert.ok(items(rd).some(i => i.exerciseId === "marche-rapide"));
  assert.ok(items(rd).every(i => !i.kg && !i.pct && i.rir === undefined), "aucune charge chiffrée");

  const hb = T["tpl-haut-bas"];
  assert.equal(hb.level, "complet");
  assert.deepEqual(hb.schedule, { mode: "fixe", days: [1, 2, 4, 5] });
  assert.equal(hb.sessions.length, 4);

  const se = T["tpl-seche-expert"];
  assert.equal(se.level, "expert");
  assert.deepEqual(se.schedule, { mode: "fixe", days: [1, 2, 4, 5, 6] });
  assert.equal(se.sessions.length, 5);
  assert.equal(se.sessions.filter(s => s.blocks.some(b => b.type === "intervalles")).length, 1);
  assert.ok(items(se).filter(i => i.rir !== undefined).length >= 10, "RIR");
  assert.ok(items(se).some(i => i.tempo), "tempos");

  const rc = T["tpl-renfo-coureur"];
  assert.equal(rc.level, "complet");
  assert.deepEqual(rc.schedule, { mode: "souple", perWeek: 2 });
  assert.ok(types(rc).has("circuit"));
  const rcEx = items(rc).map(i => getExercise(i.exerciseId));
  assert.ok(rcEx.some(e => e.pattern === "gainage"));
  assert.ok(rcEx.some(e => e.pattern === "pliometrie"));
  assert.ok(rcEx.some(e => e.pattern === "fente" || /une-jambe/.test(e.id)));

  const fo = T["tpl-force-5x5"];
  assert.equal(fo.level, "expert");
  assert.deepEqual(fo.schedule, { mode: "fixe", days: [1, 3, 5] });
  assert.ok(items(fo).every(i => i.pct === undefined), "progression séance après séance : aucun pourcentage qui la figerait (engine/max.js)");
  assert.match(fo.notes, /environ 75 % de ton maximum/, "le point de départ se dit dans les consignes");
  assert.ok(items(fo).filter(i => i.sets === 5 && i.reps && i.reps[0] === 5).length >= 4, "5 × 5");

  const fp = T["tpl-force-pourcent"];
  assert.deepEqual([fp.level, fp.weeks, fp.sessions.length], ["expert", 4, 12]);
  assert.deepEqual(fp.sessions.filter(s => /^Séance A/.test(s.name)).map(s => s.blocks[1].items[0].pct), [70, 77.5, 85, 60], "trois semaines de plus en plus lourdes, puis allégée");
  assert.match(fp.sessions[11].name, /^Séance C · semaine 4 \(allégée\)$/);

  const pp = T["tpl-perte-poids-circuit"];
  assert.equal(pp.level, "complet");
  assert.deepEqual(pp.schedule, { mode: "souple", perWeek: 3 });
  for (const ty of ["emom", "amrap", "intervalles"]) assert.ok(types(pp).has(ty), ty);

  const mo = T["tpl-mobilite-sante"];
  assert.equal(mo.level, "essentiel");
  assert.deepEqual(mo.schedule, { mode: "souple", perWeek: 2 });
  assert.ok(types(mo).has("mobilite"));
});

test("prescriptions réalistes", () => {
  for (const t of TEMPLATES) {
    for (const it of TEMPLATES.flatMap(x => x.sessions.flatMap(itemsOf))) {
      if (it.reps) assert.ok(it.reps[0] >= 1 && it.reps[1] <= 25, `${it.id} reps`);
      if (it.sets) assert.ok(it.sets >= 1 && it.sets <= 5, `${it.id} séries`);
      if (it.restSec) assert.ok(it.restSec >= 30 && it.restSec <= 180, `${it.id} repos`);
      if (it.rir !== undefined) assert.ok(it.rir >= 0 && it.rir <= 3, `${it.id} RIR`);
      if (it.pct) assert.ok(it.pct >= 50 && it.pct <= 90, `${it.id} %`);
    }
    if (t.level !== "expert") assert.ok(t.sessions.flatMap(itemsOf).every(i => i.rir === undefined && !i.tempo && !i.pct), `${t.id} : pas de RIR hors expert`);
  }
});
