// Tests des programmes : fabriques, réparation, copie liée, différences, descriptions (node:test).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BLOCK_TYPES, newProgram, newSession, newBlock, newItem, repairProgram, validateProgram, cloneForClient, diffPrograms,
  describeItem, describeBlock, blockLabel, sessionMinutes, estimateMinutes, programSummary, itemsOf, findItem, fmtSec,
} from "../../src/domain/program.js";
import { TEMPLATES, getTemplate } from "../../src/domain/templates.js";
import { rng } from "../../src/lib/rng.js";

test("BLOCK_TYPES : les 8 types, libellé et aide", () => {
  assert.deepEqual(BLOCK_TYPES.map(b => b.type), ["series", "superset", "circuit", "emom", "amrap", "intervalles", "mobilite", "texte"]);
  for (const b of BLOCK_TYPES) assert.ok(b.label && b.hint, b.type);
});

test("fabriques : objets valides", () => {
  const p = newProgram({ name: "Mon programme" });
  assert.deepEqual(validateProgram(p), []);
  assert.equal(p.name, "Mon programme");
  assert.equal(p.sessions.length, 1);
  assert.notEqual(newProgram().id, newProgram().id);
  const s = newSession({ name: "Haut" });
  assert.equal(s.name, "Haut");
  assert.deepEqual(s.blocks, []);
  assert.equal(newBlock("emom").minutes, 10);
  assert.equal(newBlock("superset").rounds, 3);
  assert.equal(newBlock("bidon").type, "texte");
  assert.equal(newBlock("texte").text, "");
  const it = newItem("squat", { sets: 4, reps: [6, 8] });
  assert.equal(it.name, "Squat barre");
  assert.equal(it.exerciseId, "squat");
  assert.deepEqual(it.reps, [6, 8]);
  assert.equal(newItem("dc").exerciseId, "developpe-couche");
  assert.equal(newItem("dc").name, "Développé couché");
  const free = newItem("Marche avec mon chien");
  assert.equal(free.name, "Marche avec mon chien");
  assert.equal(free.exerciseId, undefined);
  assert.equal(newItem(null).name, "Exercice");
  assert.equal(newItem("squat").sets, undefined, "aucune prescription inventée");
  // assemblage complet
  const prog = newProgram({ sessions: [{ ...newSession({ name: "A" }), blocks: [{ ...newBlock("series"), items: [newItem("squat"), newItem("pompes")] }] }] });
  assert.deepEqual(validateProgram(prog), []);
  assert.equal(itemsOf(prog.sessions[0]).length, 2);
});

/** Valeur aléatoire « abîmée ». @param {ReturnType<typeof rng>} r @param {number} depth */
function junk(r, depth = 0) {
  const k = r.int(0, 15);
  switch (k) {
    case 0: return null;
    case 1: return undefined;
    case 2: return r.pick(["", "texte", "Séance A", "<script>alert(1)</script>", "8-10", "72,5", "∞", "\u0000\u0007bip"]);
    case 3: return r.pick([-5, 0, 3, 1e12, NaN, Infinity, -Infinity, 2.5, -0.1]);
    case 4: return r.chance(0.5);
    case 5: return depth > 3 ? [] : Array.from({ length: r.int(0, 4) }, () => junk(r, depth + 1));
    case 6: return depth > 3 ? {} : [[junk(r, depth + 1)], [[junk(r, depth + 1)]]];
    default: {
      if (depth > 3) return {};
      const o = {};
      const keys = ["id", "name", "type", "items", "blocks", "sessions", "sets", "reps", "sec", "m", "kg", "pct", "rir", "rpe", "tempo",
        "restSec", "rounds", "minutes", "text", "schedule", "mode", "days", "perWeek", "alternatives", "exerciseId", "goal", "level", "version", "updatedAt", "source", "notes"];
      for (let i = r.int(0, 6); i > 0; i--) o[r.pick(keys)] = junk(r, depth + 1);
      return o;
    }
  }
}

/** Programme plausible mais abîmé à divers endroits. @param {ReturnType<typeof rng>} r */
function damaged(r) {
  const base = JSON.parse(JSON.stringify(r.pick(TEMPLATES)));
  const walk = (/** @type {any} */ o, d = 0) => {
    if (!o || typeof o !== "object" || d > 6) return;
    for (const k of Object.keys(o)) {
      if (r.chance(0.08)) o[k] = junk(r, 2);
      else walk(o[k], d + 1);
    }
  };
  walk(base);
  if (r.chance(0.2)) base.sessions = [base.sessions, [base.sessions]];
  if (r.chance(0.2)) base.id = undefined;
  return base;
}

test("repairProgram : ne jette jamais sur 500 entrées aléatoires ou abîmées, renvoie un programme valide et déterministe", () => {
  const r = rng(20261220);
  const inputs = [null, undefined, "", "texte", 42, -1, NaN, [], [[]], [[[null]]], {}, { sessions: "x" }, { sessions: [null, 3, "Séance libre"] }, true, Symbol.for("x")];
  for (let i = 0; i < 500; i++) inputs.push(i % 2 ? junk(r) : damaged(r));
  for (const input of inputs) {
    let out;
    assert.doesNotThrow(() => { out = repairProgram(input); });
    assert.deepEqual(validateProgram(out), [], JSON.stringify(input)?.slice(0, 200));
    assert.deepEqual(repairProgram(input), out, "déterministe");
    assert.deepEqual(repairProgram(out), out, "idempotent");
  }
  // objet cyclique
  const cyc = { name: "Boucle", sessions: [] };
  cyc.sessions.push({ name: "S", blocks: [], self: cyc });
  assert.doesNotThrow(() => repairProgram(cyc));
  assert.deepEqual(validateProgram(repairProgram(cyc)), []);
});

test("repairProgram : complète et assainit sans perdre le texte", () => {
  const p = repairProgram({
    name: "  Mon   plan  ",
    schedule: { mode: "fixe", days: [5, 1, 1, 9, "3"] },
    sessions: [
      { name: "", blocks: [{ type: "tabata", text: "8 × 20 s / 10 s", items: [{ name: "Burpees", sets: -3, reps: "8-10", kg: NaN }] }] },
      "Séance libre : 30 min de vélo",
    ],
  });
  assert.equal(p.name, "Mon plan");
  assert.deepEqual(p.schedule, { mode: "fixe", days: [1, 3, 5] });
  assert.equal(p.sessions[0].name, "Séance A");
  assert.equal(p.sessions[0].blocks[0].type, "texte");
  assert.equal(p.sessions[0].blocks[0].text, "8 × 20 s / 10 s");
  const it = p.sessions[0].blocks[0].items[0];
  assert.deepEqual(it.reps, [8, 10]);
  assert.equal(it.sets, undefined);
  assert.equal(it.kg, undefined);
  assert.equal(p.sessions[1].blocks[0].text, "Séance libre : 30 min de vélo");
  // ids en double : rendus uniques
  const d = repairProgram({ id: "p", sessions: [{ id: "x", blocks: [{ id: "x", type: "series", items: [{ id: "x", name: "A" }, { id: "x", name: "B" }] }] }] });
  assert.deepEqual(validateProgram(d), []);
  // liaison facultative à la bibliothèque
  const l = repairProgram({ sessions: [{ blocks: [{ type: "series", items: [{ name: "squats" }, { name: "Truc maison" }] }] }] }, { linkExercises: true });
  assert.equal(l.sessions[0].blocks[0].items[0].exerciseId, "squat");
  assert.equal(l.sessions[0].blocks[0].items[1].exerciseId, undefined);
});

test("repairProgram : fiche maison, « Squats » devient le squat poids du corps ; en salle ou dans le doute, rien ne change", () => {
  /** @param {string[]} names @param {any} [first] */
  const link = (names, first) => repairProgram({ sessions: [{ blocks: [{ type: "circuit", items: [...(first ? [first] : []), ...names.map(name => ({ name }))] }] }] }, { linkExercises: true });
  /** @param {ReturnType<typeof repairProgram>} p */
  const ids = p => p.sessions[0].blocks[0].items.map(i => i.exerciseId ?? null);
  // feuille débutant maison : squat poids du corps ; « Fentes » n'a pas de version sans matériel qui garde son nom
  const home = link(["Squats", "Pompes contre le mur", "Fentes", "Superman", "Gainage"]);
  assert.deepEqual(ids(home), ["squat-pdc", "pompes-murales", "fentes-marchees", "superman", "gainage-planche"]);
  assert.equal(home.sessions[0].blocks[0].items[0].name, "Squats", "le nom du coach reste tel quel");
  // salle : le reste du programme demande du matériel
  assert.deepEqual(ids(link(["Squats", "DC barre", "Rowing barre"])), ["squat", "developpe-couche", "rowing-barre"]);
  // matériel écrit par le coach : jamais remplacé
  assert.deepEqual(ids(link(["Squat barre", "Pompes", "Gainage"])), ["squat", "pompes", "gainage-planche"]);
  // pas assez d'indices (un seul autre exercice relié, ou des noms inconnus)
  assert.deepEqual(ids(link(["Squats", "Pompes"])), ["squat", "pompes"]);
  assert.deepEqual(ids(link(["Squats", "Truc maison", "Machin perso", "Pompes"])), ["squat", null, null, "pompes"]);
  // un exercice déjà relié par son id compte comme indice, et n'est jamais changé
  assert.deepEqual(ids(link(["Squats", "Pompes"], { name: "Gainage", exerciseId: "gainage-planche" })), ["gainage-planche", "squat-pdc", "pompes"]);
  assert.deepEqual(ids(link(["Pompes", "Gainage"], { name: "Squats", exerciseId: "squat" })), ["squat", "pompes", "gainage-planche"]);
  // sans liaison demandée : rien n'est relié ni changé
  const raw = repairProgram({ sessions: [{ blocks: [{ type: "circuit", items: [{ name: "Squats" }, { name: "Pompes" }, { name: "Gainage" }] }] }] });
  assert.deepEqual(ids(raw), [null, null, null]);
});

/** Toutes les références d'objets d'un graphe. @param {unknown} o @param {Set<object>} [acc] */
function refs(o, acc = new Set()) {
  if (o && typeof o === "object" && !acc.has(o)) {
    acc.add(o);
    for (const v of Object.values(o)) refs(v, acc);
  }
  return acc;
}

test("cloneForClient : copie liée, ids conservés, aucune référence partagée", () => {
  const t = getTemplate("tpl-haut-bas");
  const before = JSON.stringify(t);
  const c = cloneForClient(t, { clientId: "cl_julie", id: "prg_julie", now: 1766200000000 });
  assert.equal(c.id, "prg_julie");
  assert.equal(c.templateId, t.id);
  assert.equal(c.templateVersion, t.version);
  assert.equal(c.clientId, "cl_julie");
  assert.equal(c.updatedAt, 1766200000000);
  assert.deepEqual(validateProgram(c), []);
  assert.deepEqual(c.sessions.map(s => s.id), t.sessions.map(s => s.id));
  assert.deepEqual(c.sessions.flatMap(itemsOf).map(i => i.id), t.sessions.flatMap(itemsOf).map(i => i.id));
  assert.deepEqual(c.sessions, t.sessions);
  const tr = refs(t);
  for (const o of refs(c)) assert.ok(!tr.has(o), "référence partagée avec le modèle");
  c.sessions[0].blocks[0].items[0].name = "Modifié";
  assert.equal(JSON.stringify(t), before, "le modèle n'a pas bougé");
  // id manquant : dérivé, déterministe
  assert.equal(cloneForClient(t, { clientId: "c1" }).id, cloneForClient(t, { clientId: "c1" }).id);
});

test("diffPrograms : ajout, retrait, modification, en français lisible", () => {
  const a = getTemplate("tpl-fullbody-debutant");
  assert.deepEqual(diffPrograms(a, a), []);
  const b = JSON.parse(JSON.stringify(a));
  const sq = b.sessions[0].blocks[1].items[0];
  sq.sets = 4;
  sq.reps = [6, 6];
  b.sessions[1].blocks[1].items.push({ id: "nouveau", exerciseId: "fentes-marchees", name: "Fentes marchées", sets: 3, reps: [10, 10] });
  b.sessions[2].blocks[1].items.splice(3, 1); // retire la montée sur banc
  b.schedule = { mode: "fixe", days: [1, 2, 4, 5] };
  b.sessions.push({ id: "s-d", name: "Séance D", blocks: [] });
  const d = diffPrograms(a, b);
  const labels = d.map(x => `${x.kind}|${x.label}`);
  assert.ok(labels.includes("modif|Séance A : Squat goblet 3×10–12 · repos 1 min 30 → 4×6 · repos 1 min 30"), labels.join("\n"));
  assert.ok(labels.includes("ajout|Ajout : Fentes marchées (Séance B)"), labels.join("\n"));
  assert.ok(labels.includes("retrait|Retrait : Montée sur banc (Séance C)"), labels.join("\n"));
  assert.ok(labels.includes("ajout|Ajout : Séance D"), labels.join("\n"));
  assert.deepEqual(diffPrograms({ ...a, weeks: 1 }, { ...a, weeks: 4 }).map(x => x.label), ["Durée : 1 semaine → 4 semaines"]);
  assert.ok(labels.some(l => l.startsWith("modif|Planning : 3 séances · lun, mer, ven → 4 séances · lun, mar, jeu, ven")), labels.join("\n"));
  for (const x of d) assert.ok(["ajout", "retrait", "modif"].includes(x.kind));
  // remplacement d'exercice et séance retirée
  const c = JSON.parse(JSON.stringify(a));
  c.sessions[0].blocks[1].items[0] = { ...c.sessions[0].blocks[1].items[0], exerciseId: "presse-cuisses", name: "Presse à cuisses" };
  c.sessions.pop();
  const d2 = diffPrograms(a, c).map(x => x.label);
  assert.ok(d2.includes("Séance A : Squat goblet remplacé par Presse à cuisses"), d2.join("\n"));
  assert.ok(d2.includes("Retrait : Séance C"), d2.join("\n"));
  assert.doesNotThrow(() => diffPrograms(null, undefined));
});

test("describeItem : omet ce qui manque", () => {
  assert.equal(describeItem({ id: "i", name: "Squat", sets: 4, reps: [8, 10], kg: 60, rir: 2, restSec: 90 }), "4 × 8–10 · 60 kg · RIR 2 · repos 1 min 30");
  assert.equal(describeItem({ id: "i", name: "Planche", sets: 3, sec: 45 }), "3 × 45 s");
  assert.equal(describeItem({ id: "i", name: "Course", m: 400 }), "400 m");
  assert.equal(describeItem({ id: "i", name: "Course", sets: 6, m: 400, restSec: 90 }), "6 × 400 m · repos 1 min 30");
  assert.equal(describeItem({ id: "i", name: "Course", m: 5000 }), "5 km");
  assert.equal(describeItem({ id: "i", name: "Vélo", sec: 1200 }), "20 min");
  assert.equal(describeItem({ id: "i", name: "Squat", sets: 5, reps: [5, 5], pct: 75, rir: 2, restSec: 180 }), "5 × 5 · 75 % du max · RIR 2 · repos 3 min");
  assert.equal(describeItem({ id: "i", name: "DC", sets: 4, reps: [6, 8], kg: 62.5, tempo: "3-0-1-0", restSec: 150 }), "4 × 6–8 · 62,5 kg · tempo 3-0-1-0 · repos 2 min 30");
  assert.equal(describeItem({ id: "i", name: "Burpees", reps: [8, 8] }), "8 répétitions");
  assert.equal(describeItem({ id: "i", name: "X" }), "");
  assert.equal(describeItem(null), "");
  assert.equal(fmtSec(3900), "1 h 05");
});

test("describeBlock", () => {
  assert.equal(describeBlock({ id: "b", type: "superset", rounds: 3, items: [] }), "Superset · 3 tours");
  assert.equal(describeBlock({ id: "b", type: "superset", rounds: 3, restSec: 60, items: [] }), "Superset · 3 tours · repos 1 min");
  assert.equal(describeBlock({ id: "b", type: "circuit", rounds: 1, items: [] }), "Circuit · 1 tour");
  assert.equal(describeBlock({ id: "b", type: "emom", minutes: 12, items: [] }), "EMOM 12 min");
  assert.equal(describeBlock({ id: "b", type: "amrap", minutes: 10, items: [] }), "AMRAP 10 min");
  assert.equal(describeBlock({ id: "b", type: "intervalles", rounds: 8, restSec: 30, items: [{ id: "i", name: "Vélo", sec: 30 }] }), "Intervalles 8 × 30 s / 30 s");
  assert.equal(describeBlock({ id: "b", type: "intervalles", rounds: 6, restSec: 90, items: [{ id: "i", name: "Course", m: 400 }] }), "Intervalles 6 × 400 m / 1 min 30");
  assert.equal(describeBlock({ id: "b", type: "series", items: [] }), "Séries");
  assert.equal(describeBlock({ id: "b", type: "mobilite", minutes: 5, items: [] }), "Mobilité · 5 min");
  assert.equal(describeBlock({ id: "b", type: "texte", text: "…", items: [] }), "Consigne");
  assert.equal(describeBlock(undefined), "");
});

test("blockLabel : EMOM et AMRAP en mots pour un élève, en sigles en Expert (et pour le coach)", () => {
  assert.equal(blockLabel("emom", "complet", 10), "Chaque minute · 10 min");
  assert.equal(blockLabel("amrap", "essentiel", 12), "Max de tours · 12 min");
  assert.equal(blockLabel("emom", "essentiel"), "Chaque minute");
  assert.equal(blockLabel("amrap", undefined), "Max de tours", "niveau inconnu : en mots");
  assert.equal(blockLabel("emom", "expert", 10), "EMOM 10 min");
  assert.equal(blockLabel("amrap", "expert", 12), "AMRAP 12 min");
  assert.equal(blockLabel("amrap", "expert"), "AMRAP");
  assert.equal(blockLabel("mobilite", "complet", 8), "Mobilité · 8 min");
  assert.equal(blockLabel("circuit", "complet"), "Circuit");
  assert.equal(blockLabel("texte", "complet"), "Consigne");
  assert.equal(blockLabel("inconnu", "complet"), "Bloc");
  assert.equal(blockLabel("emom", "complet", 0), "Chaque minute", "durée nulle : sans durée");
  // describeBlock : sigles par défaut (écrans du coach), mots pour un élève hors Expert.
  assert.equal(describeBlock({ id: "b", type: "emom", minutes: 12, items: [] }, "complet"), "Chaque minute · 12 min");
  assert.equal(describeBlock({ id: "b", type: "amrap", minutes: 10, items: [] }, "essentiel"), "Max de tours · 10 min");
  assert.equal(describeBlock({ id: "b", type: "amrap", minutes: 10, items: [] }, "expert"), "AMRAP 10 min");
  for (const lvl of ["essentiel", "complet"]) for (const t of BLOCK_TYPES) assert.doesNotMatch(blockLabel(t.type, lvl, 10), /EMOM|AMRAP/, `${lvl} ${t.type}`);
});

test("programSummary", () => {
  assert.equal(programSummary({ schedule: { mode: "fixe", days: [1, 2, 4, 5] } }), "4 séances · lun, mar, jeu, ven");
  assert.equal(programSummary({ schedule: { mode: "souple", perWeek: 3 } }), "3 séances par semaine, jours libres");
  assert.equal(programSummary({ schedule: { mode: "souple", perWeek: 1 } }), "1 séance par semaine, jours libres");
  assert.equal(programSummary({ schedule: { mode: "fixe", days: [3] } }), "1 séance · mer");
  assert.equal(programSummary(null), "3 séances par semaine, jours libres");
});

test("sessionMinutes : estimations réalistes, durée du coach prioritaire", () => {
  for (const t of TEMPLATES) {
    for (const s of t.sessions) {
      const m = sessionMinutes(s);
      assert.ok(m >= 15 && m <= 90, `${t.id} / ${s.name} : ${m} min`);
      assert.equal(m % 5, 0);
    }
  }
  const s = { id: "s", name: "S", blocks: [{ id: "b", type: "series", items: [{ id: "i", name: "Squat", sets: 4, reps: [8, 8], restSec: 120 }] }] };
  const est = estimateMinutes(s);
  assert.ok(est >= 5 && est <= 15, `${est}`);
  assert.equal(sessionMinutes({ ...s, minutes: 45 }), 45);
  assert.equal(sessionMinutes({ id: "s", name: "S", blocks: [{ id: "b", type: "emom", minutes: 12, items: [] }] }), 10);
  assert.equal(sessionMinutes({ id: "s", name: "S", blocks: [] }), 0);
  assert.equal(sessionMinutes(null), 0);
});

test("itemsOf et findItem", () => {
  const t = getTemplate("tpl-force-5x5");
  const items = itemsOf(t.sessions[0]);
  assert.equal(items[0].exerciseId, "squat");
  const f = findItem(t, items[1].id);
  assert.equal(f.item, items[1]);
  assert.equal(f.session, t.sessions[0]);
  assert.equal(findItem(t, "nope"), null);
  assert.equal(findItem(null, "x"), null);
  assert.deepEqual(itemsOf(undefined), []);
});
