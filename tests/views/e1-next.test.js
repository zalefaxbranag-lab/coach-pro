// Lot ÉLÈVE-1, suite : noms de blocs selon le niveau (blockLabel), séance qui suit le curseur du direct
// (`world.live.cursor`), zone présélectionnée depuis l'assistant (`forme?douleur=1&zone=…`), « Remplacer » selon le
// matériel du profil, séries hors programme dans l'historique, « Terminer » sans aucune série notée.
// Node:test, sans navigateur.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import * as LIVE from "../../src/demo/live.js";
import { simulate } from "../../src/demo/simulate.js";
import { cloneForClient } from "../../src/domain/program.js";
import { TEMPLATES } from "../../src/domain/templates.js";
import { getExercise, isFeasible } from "../../src/domain/exercises.js";
import { tsAt } from "../../src/lib/dates.js";
import {
  buildSteps, stepTitle, blockName, blockDoneTitle, followSet, replaceChoices, noReplaceText, splitWhy, finishGate,
} from "../../src/views/student/session-plan.js";
import { zoneParam } from "../../src/views/student/readiness.js";
import { mergeHistory } from "../../src/views/student/sessions.js";

const TZ = "Europe/Paris";
const TODAY = "2026-12-21"; // lundi
const NOW = tsAt(TODAY, 10, 0, TZ);
const BAD = /undefined|null|NaN|\[object|Invalid Date/;

/** Monde minimal : Julie, un programme tiré d'un modèle, matériel du profil facultatif. @param {any} tpl @param {string[]} [equipment] @returns {any} */
function worldWith(tpl, equipment) {
  const program = cloneForClient(tpl, { clientId: "julie", id: "prg-julie", now: 0 });
  /** @type {any} */
  const julie = {
    id: "julie", firstName: "Julie", lastName: "Morel", hue: 200, birthYear: 1992, sex: "F", level: "complet",
    goal: { type: "remise_en_forme", label: "Me sentir en forme" }, since: TODAY, timezone: TZ, status: "actif", programId: "prg-julie",
    consent: { seances: true, forme: true, corps: true, nutrition: true, photos: false, cycle: "rien", grantedAt: 0 },
    health: { answers: {}, date: TODAY, flagged: false, zones: [] }, habits: [],
    billing: { formula: "mensuel", price: 120, start: TODAY, payments: [] }, notes: [], tags: [], weekly: { day: 1 },
  };
  if (equipment) julie.equipment = equipment;
  return {
    v: 1, ns: "demo", createdAt: 0,
    coach: { id: "coach", firstName: "Léa", lastName: "Martin", brand: { color: "#6D5BFF" }, word: "élève", rules: { ...E.DEFAULT_RULES } },
    clients: [julie], programs: [program], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: "julie" },
  };
}

/** Séance en cours de Julie aujourd'hui. @param {any} w */
const openLog = w => ((w.days.julie && w.days.julie[TODAY] && w.days.julie[TODAY].sessions) || []).find(/** @param {any} l */ l => l.status === "en_cours");

test("noms de blocs : sigles EMOM et AMRAP en Expert seulement, des mots sinon", () => {
  /** @param {string} type @param {number} [minutes] @returns {any} */
  const block = (type, minutes) => ({ id: "b", type, minutes, items: [] });
  assert.equal(blockName(block("emom", 10), "expert", true), "EMOM 10 min");
  assert.equal(blockName(block("emom", 10), "complet", true), "Chaque minute · 10 min");
  assert.equal(blockName(block("amrap", 12), "essentiel", true), "Max de tours · 12 min");
  assert.equal(blockName(block("amrap", 12), undefined, true), "Max de tours · 12 min", "sans niveau : jamais de sigle côté élève");
  assert.equal(blockName(block("emom", 10), "complet"), "Chaque minute");
  assert.equal(blockName(block("superset"), "essentiel"), "Superset");
  assert.equal(blockName(block("circuit"), "expert"), "Circuit");
  assert.equal(blockDoneTitle("superset", "complet", "fait"), "Superset fait");
  assert.equal(blockDoneTitle("circuit", "essentiel", "terminé"), "Circuit terminé");
  assert.equal(blockDoneTitle("intervalles", "complet", "terminé"), "Intervalles terminés");
  assert.equal(blockDoneTitle("emom", "expert", "fait"), "EMOM fait");
  assert.equal(blockDoneTitle("amrap", "expert", "fait"), "AMRAP fait");
  assert.equal(blockDoneTitle("emom", "complet", "fait"), "Bloc fait", "jamais « Chaque minute fait »");
  assert.equal(blockDoneTitle("amrap", "essentiel", "fait"), "Bloc fait");
});

test("tous les modèles : aucun sigle EMOM ni AMRAP dans les titres d'étapes hors Expert", () => {
  let seen = 0;
  for (const tpl of TEMPLATES) {
    const w = worldWith(tpl);
    for (const s of w.programs[0].sessions) {
      const p = E.todayFor(w, "julie", NOW, { sessionId: s.id });
      for (const st of buildSteps(p)) {
        for (const level of ["essentiel", "complet"]) {
          const t = stepTitle(st, level);
          assert.doesNotMatch(t, /\b(EMOM|AMRAP)\b/, `${tpl.id} / ${s.name} (${level})`);
          assert.doesNotMatch(t, BAD, `${tpl.id} / ${s.name}`);
        }
        if (st.kind === "emom" || st.kind === "amrap") {
          seen++;
          assert.match(stepTitle(st, "expert"), /^(EMOM|AMRAP)\b/, `${tpl.id} / ${s.name} (expert)`);
        }
      }
    }
  }
  assert.ok(seen > 0, "au moins un EMOM ou un AMRAP dans les modèles");
});

test("direct de la démo : la séance suit le curseur dès le début, l'échauffement passe en « Passée »", () => {
  let w = LIVE.startLive(simulate({ seed: 20261220, now: NOW }), NOW, 4);
  let t = NOW;
  /** @type {any} */
  let cursor = null;
  for (let i = 0; i < 6 && !cursor; i++) { t += 1000; w = LIVE.stepLive(w, t); cursor = w.live && w.live.cursor; }
  assert.ok(cursor, "un curseur dès que la séance commence");
  const log = Object.values(E.daysOf(w, "julie")).flatMap(/** @param {any} d */ d => d.sessions || [])
    .find(/** @param {any} l */ l => l.status === "en_cours");
  assert.equal(cursor.logId, log.id, "le curseur vise la séance ouverte");
  assert.equal(cursor.setIndex, 0, "aucune série encore");
  const steps = buildSteps(E.todayFor(w, "julie", t));
  const f = followSet(steps, cursor, new Set());
  assert.ok(f.index > 0, "l'étape suivie n'est pas l'échauffement");
  assert.ok(steps[f.index].items.some(i => i.itemId === cursor.itemId));
  assert.deepEqual(f.skip, steps.slice(0, f.index).filter(s => s.kind === "mobilite" || s.kind === "texte").map(s => s.key),
    "l'échauffement d'avant, sans rien de noté, est passé");
  // Après une série puis la douleur au genou : même étape, l'exercice réellement fait change (remplacement).
  t += 1000; w = LIVE.stepLive(w, t);
  t += 1000; w = LIVE.stepLive(w, t);
  const after = /** @type {any} */ (w.live).cursor;
  assert.equal(after.itemId, cursor.itemId, "même exercice prévu");
  assert.notEqual(after.exerciseId, cursor.exerciseId, "remplacé après la douleur");
  assert.equal(followSet(buildSteps(E.todayFor(w, "julie", t)), after, new Set()).index, f.index);
});

test("forme du jour : la zone envoyée par l'assistant est présélectionnée si elle est connue", () => {
  assert.equal(zoneParam({ douleur: "1", zone: "genou" }), "genou");
  assert.equal(zoneParam({ douleur: "1", zone: "bas_dos" }), "bas_dos");
  assert.equal(zoneParam({ douleur: "1", zone: "orteil" }), null, "zone inconnue : rien de coché");
  assert.equal(zoneParam({ douleur: "1", zone: "" }), null);
  assert.equal(zoneParam({ douleur: "1" }), null);
  assert.equal(zoneParam({ zone: "genou" }), null, "sans douleur=1 : rien");
  assert.equal(zoneParam(null), null);
  assert.equal(zoneParam(undefined), null);
});

test("Remplacer : avec le matériel du profil, seulement des exercices faisables", () => {
  const kit = ["halteres", "tapis", "chaise", "box", "baton"]; // « Haltères à la maison »
  let found = 0;
  for (const tpl of TEMPLATES) {
    const free = worldWith(tpl);
    const home = worldWith(tpl, kit);
    for (const s of free.programs[0].sessions) {
      const pf = E.todayFor(free, "julie", NOW, { sessionId: s.id });
      const ph = E.todayFor(home, "julie", NOW, { sessionId: s.id });
      for (const it of pf.items) {
        const ex = getExercise(it.exerciseId);
        if (!ex || isFeasible(ex.id, kit)) continue;
        const me = home.clients[0];
        const itHome = ph.items.find(i => i.itemId === it.itemId);
        if (!itHome) continue;
        const a = replaceChoices(itHome, me, ph, "materiel");
        for (const e of [...a.coachAlts, ...a.others]) assert.ok(isFeasible(e.id, kit), `${e.id} faisable avec des haltères (${ex.id})`);
        assert.equal(a.kit && a.kit.join(","), kit.join(","));
        const b = replaceChoices(it, free.clients[0], pf, "materiel");
        assert.equal(b.kit, null, "sans matériel au profil : pas de filtre");
        assert.equal(b.byKit, false);
        if ([...b.coachAlts, ...b.others.slice(0, 8)].some(e => !isFeasible(e.id, kit))) {
          assert.equal(a.byKit, true, `${ex.id} : la liste a été réduite par le matériel`);
          found++;
        }
        for (const e of [...a.coachAlts, ...a.others, ...b.coachAlts, ...b.others]) {
          assert.notEqual(e.id, it.exerciseId, "jamais l'exercice lui-même");
        }
      }
    }
  }
  assert.ok(found > 0, "au moins un exercice infaisable avec des haltères, dont la liste est réduite");
});

test("Remplacer : zones à ménager et matériel, le message quand rien ne convient dit pourquoi", () => {
  assert.equal(noReplaceText(false, 2), "Aucun exercice proche ne ménage tes zones sensibles. Tu peux le retirer pour aujourd'hui.");
  assert.equal(noReplaceText(true, 0), "Aucun exercice proche ne se fait avec ton matériel. Tu peux le retirer pour aujourd'hui.");
  assert.equal(noReplaceText(true, 1), "Aucun exercice proche ne se fait avec ton matériel en ménageant tes zones sensibles. Tu peux le retirer pour aujourd'hui.");
  assert.equal(noReplaceText(false, 0), "Aucun exercice proche ne convient. Tu peux le retirer pour aujourd'hui.");
  // Matériel vide (rien que le sol) et un genou à ménager : rien qui sollicite le genou, rien qui demande du matériel.
  const tpl = TEMPLATES[0];
  const w = worldWith(tpl, []);
  w.clients[0].health.zones = [{ zone: "genou" }];
  const p = E.todayFor(w, "julie", NOW);
  for (const it of p.items) {
    const r = replaceChoices(it, w.clients[0], p, "gene");
    for (const e of [...r.coachAlts, ...r.others]) {
      assert.ok(!e.zones.includes("genou"), `${e.id} ménage le genou`);
      assert.ok(isFeasible(e.id, []), `${e.id} se fait sans matériel`);
    }
    assert.ok(r.avoid.includes("genou"));
  }
});

test("historique : les séries hors programme (logFreeSet) s'intercalent avec les séances, la plus récente d'abord", () => {
  let w = worldWith(TEMPLATES[0]);
  const yesterday = "2026-12-20";
  w = E.logFreeSet(w, { clientId: "julie", date: yesterday, name: "Pompes", exerciseId: "pompes", sets: [{ reps: 12 }, { reps: 10 }] }, NOW);
  const s0 = w.programs[0].sessions[0];
  w = E.startSession(w, { clientId: "julie", sessionId: s0.id }, NOW);
  const log = openLog(w);
  const item = E.todayFor(w, "julie", NOW + 1000).items[0];
  w = E.logSet(w, { clientId: "julie", logId: log.id, itemId: item.itemId, reps: 10, kg: 20 }, NOW + 60_000);
  w = E.finishSession(w, { clientId: "julie", logId: log.id, rpe: 6 }, NOW + 1_800_000);
  w = E.logFreeSet(w, { clientId: "julie", name: "Gainage", sets: [{ sec: 45 }] }, NOW + 3_600_000);
  const days = E.daysOf(w, "julie");
  const frees = E.freeList(days, 60);
  assert.equal(frees.length, 2);
  const rows = mergeHistory(E.sessionList(days, 60), frees);
  assert.deepEqual(rows.map(r => r.kind), ["libre", "seance", "libre"], "aujourd'hui (gainage, puis la séance du matin), puis hier");
  const last = /** @type {any} */ (rows[2]);
  assert.equal(last.f.name, "Pompes");
  assert.equal(last.f.date, yesterday);
  // Les séries hors programme comptent dans les courbes de progrès (Progrès › Charges).
  assert.ok(E.exercisesOf(days).some(/** @param {any} x */ x => x.exerciseId === "pompes"));
});

test("Terminer sans aucune série : refus du moteur, « Reprendre » ou « Abandonner la séance »", () => {
  const w0 = worldWith(TEMPLATES[0]);
  const s0 = w0.programs[0].sessions[0];
  let w = E.startSession(w0, { clientId: "julie", sessionId: s0.id }, NOW);
  const log = openLog(w);
  assert.ok(log, "séance commencée");
  const g = finishGate(w, "julie", NOW + 60_000, log.id);
  assert.equal(g.kind, "empty");
  assert.equal(g.title, "Tu n'as noté aucune série.");
  assert.equal(g.text, "Reprends la séance pour les noter, ou abandonne-la : elle ne comptera pas.");
  // Le moteur refuse aussi de terminer (même monde) : rien n'est noté, la séance reste en cours.
  assert.equal(E.finishSession(w, { clientId: "julie", logId: log.id, rpe: 5 }, NOW + 60_000), w);
  // « Abandonner la séance » : elle ne compte pas, la séance prévue reste à faire.
  const ab = E.abandonSession(w, { clientId: "julie", logId: log.id }, NOW + 90_000);
  assert.equal(finishGate(ab, "julie", NOW + 90_000, log.id).kind, "none");
  assert.equal(E.canStartSession(ab, "julie", NOW + 120_000).ok, true, "la séance peut être recommencée");
  // Une série notée : on peut terminer.
  const item = E.todayFor(w, "julie", NOW + 1000).items[0];
  w = E.logSet(w, { clientId: "julie", logId: log.id, itemId: item.itemId, reps: 10, kg: 20 }, NOW + 120_000);
  assert.deepEqual(finishGate(w, "julie", NOW + 130_000, log.id), { kind: "ok", title: "", text: "" });
  assert.equal(splitWhy("Aucune séance en cours.").title, "Aucune séance en cours.");
  assert.equal(splitWhy("Deuxième séance aujourd'hui ? Léa le verra.").text, "Léa le verra.");
});
