// Accueil solo : propositions de programmes et construction du monde solo (onboarding-solo.js). Pur, sans navigateur.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { HEALTH_IDS } from "../../src/domain/health.js";
import { TEMPLATES } from "../../src/domain/templates.js";
import { tsAt } from "../../src/lib/dates.js";
import { getTemplate } from "../../src/domain/templates.js";
import { isFeasible } from "../../src/domain/exercises.js";
import { itemsOf } from "../../src/domain/program.js";
import {
  recommendTemplates, equipmentOf, equipmentFit, buildSoloWorld, withPerWeek, adaptToEquipment, EXPERIENCE, GOAL_ICON, EQUIP_CHOICES,
  rhythmFor, withEquipment, STAND_INS,
} from "../../src/views/student/onboarding-solo.js";
import { getExercise } from "../../src/domain/exercises.js";
import { firstSession } from "../../src/views/student/onboarding.js";
import { firstOfferLine } from "../../src/views/student/first-offer.js";

const TZ = "Europe/Paris";
const NOW = tsAt("2026-12-20", 10, 0, TZ);
const NO = Object.fromEntries(HEALTH_IDS.map(id => [id, false]));
const base = { firstName: "Camille", goal: /** @type {const} */ ("force"), level: /** @type {const} */ ("expert"), days: 3, answers: NO, templateId: "tpl-force-5x5", timezone: TZ, appVersion: "1.0.0" };

test("matériel : préréglages, toujours tapis et chaise", () => {
  const corps = equipmentOf("corps");
  assert.ok(corps.includes("tapis") && corps.includes("chaise"));
  assert.ok(!corps.includes("barre"));
  assert.ok(equipmentOf("halteres", ["banc"]).includes("banc"));
  assert.ok(equipmentOf("salle").includes("rack"));
  assert.equal(new Set(equipmentOf("salle", ["banc"])).size, equipmentOf("salle", ["banc"]).length);
  for (const t of TEMPLATES) assert.equal(equipmentFit(t, equipmentOf("salle")).coverage, 1, t.id);
});

test("propositions : 1 à 3, triées, l'objectif d'abord", () => {
  const cases = [
    [{ goal: "force", level: "expert", days: 3, equipment: equipmentOf("salle") }, "tpl-force-5x5"],
    [{ goal: "course", level: "complet", days: 2, equipment: equipmentOf("halteres") }, "tpl-renfo-coureur"],
    [{ goal: "remise_en_forme", level: "essentiel", days: 3, equipment: equipmentOf("salle") }, "tpl-fullbody-debutant"],
    [{ goal: "perte_de_poids", level: "complet", days: 3, equipment: equipmentOf("halteres") }, "tpl-perte-poids-circuit"],
  ];
  for (const [want, first] of cases) {
    const r = recommendTemplates(/** @type {any} */ (want));
    assert.ok(r.length >= 1 && r.length <= 3);
    assert.equal(r[0].template.id, first);
    assert.equal(new Set(r.map(p => p.template.id)).size, r.length);
    // Triées par pertinence ; le premier est le meilleur qui respecte rythme et matériel (présélection stricte).
    for (let i = 2; i < r.length; i++) assert.ok(r[i - 1].score >= r[i].score);
    assert.ok(r[0].fits || r.every(p => !p.fits));
    if (r.length > 1 && r[1].score > r[0].score) assert.ok(r[0].fits && !r[1].fits);
    for (const p of r) {
      assert.ok(p.summary && !/undefined|NaN/.test(p.summary));
      assert.ok(p.minutes[0] > 0 && p.minutes[1] >= p.minutes[0]);
      assert.ok(p.missing.length <= 3);
    }
  }
  // Programme souple : réglé sur le rythme voulu.
  const r = recommendTemplates({ goal: "course", level: "complet", days: 4, equipment: equipmentOf("salle") });
  assert.equal(r[0].perWeek, 4);
  assert.match(r[0].summary, /^4 séances par semaine/);
});

test("textes des choix : icônes et libellés présents", () => {
  assert.equal(EXPERIENCE.length, 3);
  assert.equal(EQUIP_CHOICES.length, 3);
  for (const g of ["remise_en_forme", "perte_de_poids", "prise_de_muscle", "force", "course", "sante_bien_etre", "performance"]) assert.ok(GOAL_ICON[g], g);
});

test("monde solo : sans coach, l'élève est « moi », invitation acceptée, santé et programme en place", () => {
  const w = buildSoloWorld(base, NOW);
  assert.ok(w);
  if (!w) return;
  assert.equal(w.ns, "solo");
  assert.equal(w.coach, null);
  assert.equal(w.createdAt, NOW);
  assert.equal(w.appVersion, "1.0.0");
  assert.equal(w.me.clientId, "moi");
  const me = w.clients[0];
  assert.equal(w.clients.length, 1);
  assert.equal(me.firstName, "Camille");
  assert.equal(me.level, "expert");
  assert.deepEqual(me.goal, { type: "force", label: "Force" });
  assert.equal(me.timezone, TZ);
  assert.ok(me.invite && me.invite.joinedAt === NOW);
  assert.equal(me.health.flagged, false);
  assert.equal(me.health.date, "2026-12-20");
  const p = w.programs.find(x => x.id === me.programId);
  assert.ok(p);
  assert.equal(p?.clientId, "moi");
  assert.equal(p?.templateId, "tpl-force-5x5");
  // Un espace qui naît n'a pas d'historique (et surtout rien « de ton coach » : il n'y a pas de coach).
  assert.equal(w.messages.length, 0);
  const ag = E.agendaFor(w, "moi", NOW);
  assert.ok(ag && (ag.today.kind === "seance" || ag.next));
});

test("monde solo : rythme souple réglé, « oui » santé signalé", () => {
  const w = buildSoloWorld({ ...base, goal: "course", level: "complet", days: 4, templateId: "tpl-renfo-coureur", answers: { ...NO, os_articulations: true } }, NOW);
  assert.ok(w);
  if (!w) return;
  const me = w.clients[0];
  const p = w.programs.find(x => x.id === me.programId);
  assert.deepEqual(p?.schedule, { mode: "souple", perWeek: 4 });
  assert.equal(me.health.flagged, true);
});

test("monde solo : entrées invalides → null", () => {
  assert.equal(buildSoloWorld({ ...base, firstName: "  " }, NOW), null);
  assert.equal(buildSoloWorld({ ...base, templateId: "inconnu" }, NOW), null);
  assert.equal(buildSoloWorld({ ...base, goal: /** @type {any} */ ("yoga") }, NOW), null);
  const missing = { ...NO };
  delete missing.autre;
  assert.equal(buildSoloWorld({ ...base, answers: missing }, NOW), null);
  // Prénom trop long : borné à 40 caractères.
  const long = buildSoloWorld({ ...base, firstName: "A".repeat(80) }, NOW);
  assert.equal(long?.clients[0].firstName.length, 40);
});

test("changer de programme en solo (commande du moteur) : nouvelle copie, historique gardé, aucun « coach »", () => {
  const w = buildSoloWorld(base, NOW);
  assert.ok(w);
  if (!w) return;
  const n = E.assignProgram(w, { templateId: "tpl-haut-bas", clientIds: ["moi"] }, NOW + 1000);
  assert.notEqual(n, w);
  assert.equal(n.programs.length, 2);
  const cur = n.programs.find(p => p.id === n.clients[0].programId);
  assert.equal(cur?.templateId, "tpl-haut-bas");
  assert.ok(n.messages.every(m => !/coach/i.test(m.text || "")), n.messages.map(m => m.text).join(" / "));
  const again = E.assignProgram(n, { templateId: "tpl-haut-bas", clientIds: ["moi"] }, NOW + 2000);
  assert.equal(new Set(again.programs.map(p => p.id)).size, 3);
});

test("ED-19 : « Je débute », 2 séances, poids du corps → programme présélectionné à 2 séances, faisable sans matériel, et dit", () => {
  const want = { goal: /** @type {const} */ ("remise_en_forme"), level: /** @type {const} */ ("essentiel"), days: 2, equipment: equipmentOf("corps") };
  const r = recommendTemplates(want);
  assert.ok(r.length >= 2);
  // ED-33 : le programme le plus doux en tête pour qui débute à 2 séances, sans âge dans son nom.
  assert.equal(r[0].template.id, "tpl-reprise-douce");
  assert.ok(r[0].reasons.includes("Pensé pour démarrer en douceur"));
  for (const p of r) {
    assert.equal(p.perWeek, 2, `${p.name} : 2 séances par semaine`);
    assert.equal(p.coverage, 1, `${p.name} : tout se fait au poids du corps`);
    assert.equal(p.need, 0);
    assert.deepEqual(p.missing, []);
    assert.ok(p.fits);
    assert.ok(p.reasons.includes("Faisable au poids du corps"), p.reasons.join(" / "));
  }
  // Programme à jours fixes (3 jours) adapté au rythme voulu, et écrit.
  const fb = r.find(p => p.template.id === "tpl-fullbody-debutant");
  assert.ok(fb);
  if (!fb) return;
  assert.equal(fb.adapted, true);
  assert.ok(fb.reasons.includes("Adapté à 2 séances par semaine, les jours que tu veux"), fb.reasons.join(" / "));
  assert.equal(fb.summary, "2 séances par semaine, jours libres");
  assert.equal(fb.name, "Full body débutant – maison");
  // Le monde construit est celui de la carte : jours libres à 2 séances, chaque exercice faisable avec le tapis.
  const w = buildSoloWorld({ ...base, goal: "remise_en_forme", level: "essentiel", days: 2, templateId: fb.template.id, equipment: equipmentOf("corps") }, NOW);
  assert.ok(w);
  if (!w) return;
  const me = /** @type {any} */ (w.clients[0]);
  const prog = w.programs.find(x => x.id === me.programId);
  assert.deepEqual(prog?.schedule, { mode: "souple", perWeek: 2 });
  assert.equal(prog?.name, "Full body débutant – maison");
  for (const it of itemsOfProgram(prog)) assert.ok(!it.exerciseId || isFeasible(it.exerciseId, equipmentOf("corps")), it.exerciseId);
  for (const s of prog?.sessions || []) {
    const ids = itemsOf(s).map(it => it.exerciseId).filter(Boolean);
    assert.equal(new Set(ids).size, ids.length, `${s.name} : ${ids.join(", ")}`);
  }
  const ag = E.agendaFor(w, "moi", NOW);
  assert.ok(ag && ag.schedule.mode === "souple" && ag.schedule.perWeek === 2);
});

test("ED-19 : présélection stricte, mais jamais d'un programme hors de l'objectif ; plus de séances que prévu : jamais", () => {
  // Prise de muscle, débutant, sans matériel : un programme complet adapté, pas « Mobilité et dos ».
  const r = recommendTemplates({ goal: "prise_de_muscle", level: "essentiel", days: 2, equipment: equipmentOf("corps") });
  assert.equal(r[0].template.id, "tpl-fullbody-debutant");
  assert.ok(r[0].fits);
  // 3 jours fixes pour qui en veut 5 : le programme garde ses 3 jours (pas plus de séances que prévu).
  const t = getTemplate("tpl-fullbody-debutant");
  assert.ok(t);
  if (!t) return;
  assert.deepEqual(rhythmFor(t, 5), { perWeek: 3, fixed: true, adapted: false });
  assert.deepEqual(rhythmFor(t, 3), { perWeek: 3, fixed: true, adapted: false });
  assert.deepEqual(rhythmFor(t, 2), { perWeek: 2, fixed: false, adapted: true });
  const souple = getTemplate("tpl-reprise-douce");
  assert.ok(souple);
  if (souple) assert.deepEqual(rhythmFor(souple, 4), { perWeek: 4, fixed: false, adapted: false });
});

test("ED-33 : aucun nom de programme ne parle d'âge ; remplaçants sans matériel connus et faisables", () => {
  for (const t of TEMPLATES) assert.ok(!/\bans\b|\d+\s*\+/.test(t.name), t.name);
  assert.equal(getTemplate("tpl-reprise-douce")?.name, "Reprise en douceur");
  for (const [pattern, ids] of Object.entries(STAND_INS)) {
    for (const id of ids) {
      const ex = getExercise(id);
      assert.ok(ex, `${pattern} : ${id} inconnu`);
      assert.ok(isFeasible(id, equipmentOf("corps")), `${id} : faisable avec un tapis`);
    }
  }
  // Sans matériel, les programmes débutant de la bibliothèque se font entièrement.
  for (const id of ["tpl-fullbody-debutant", "tpl-reprise-douce", "tpl-mobilite-sante"]) {
    const tp = getTemplate(id);
    assert.ok(tp);
    if (tp) assert.equal(equipmentFit(tp, equipmentOf("corps")).coverage, 1, id);
  }
});

test("matériel de l'élève : profil et programme adaptés, nom « – maison », immuable", () => {
  const w = buildSoloWorld({ ...base, goal: "remise_en_forme", level: "essentiel", templateId: "tpl-fullbody-debutant" }, NOW);
  assert.ok(w);
  if (!w) return;
  const snap = JSON.stringify(w);
  const n = withEquipment(w, "moi", [...equipmentOf("halteres"), "inconnu"]);
  assert.equal(JSON.stringify(w), snap);
  const me = /** @type {any} */ (n.clients[0]);
  assert.deepEqual(me.equipment, equipmentOf("halteres"));
  const p = n.programs.find(x => x.id === me.programId);
  assert.equal(p?.name, "Full body débutant – maison");
  assert.equal(withEquipment(n, "moi", equipmentOf("halteres")).programs.find(x => x.id === me.programId)?.name, "Full body débutant – maison", "pas deux fois « maison »");
  assert.equal(withEquipment(w, "personne", equipmentOf("corps")), w);
  // Salle : rien à remplacer, le nom ne change pas.
  const gym = withEquipment(w, "moi", equipmentOf("salle"));
  assert.equal(gym.programs.find(x => x.id === me.programId)?.name, "Full body débutant");
});

test("rythme choisi à l'accueil : seulement pour un programme souple, immuable", () => {
  const w = buildSoloWorld({ ...base, goal: "course", level: "complet", days: 2, templateId: "tpl-renfo-coureur" }, NOW);
  assert.ok(w);
  if (!w) return;
  const snapshot = JSON.stringify(w);
  const n = withPerWeek(w, "moi", 5);
  assert.equal(JSON.stringify(w), snapshot);
  const p = n.programs.find(x => x.id === n.clients[0].programId);
  assert.deepEqual(p?.schedule, { mode: "souple", perWeek: 5 });
  assert.equal(withPerWeek(n, "moi", 5), n);
  assert.equal(withPerWeek(w, "moi", 0), w);
  assert.equal(withPerWeek(w, "moi", 8), w);
  assert.equal(withPerWeek(w, "personne", 3), w);
  // Jours fixes : moins de séances voulues → jours libres à ce rythme ; autant ou plus → les jours du programme.
  const f = buildSoloWorld({ ...base, goal: "remise_en_forme", level: "essentiel", days: 3, templateId: "tpl-fullbody-debutant" }, NOW);
  assert.ok(f);
  if (!f) return;
  const fp = () => f.programs.find(x => x.id === f.clients[0].programId);
  assert.deepEqual(fp()?.schedule, { mode: "fixe", days: [1, 3, 5] });
  assert.equal(withPerWeek(f, "moi", 3), f);
  assert.equal(withPerWeek(f, "moi", 5), f);
  const two = withPerWeek(f, "moi", 2);
  assert.deepEqual(two.programs.find(x => x.id === two.clients[0].programId)?.schedule, { mode: "souple", perWeek: 2 });
});

/* ---------- S-P1-10 : programme adapté au matériel déclaré ---------- */

/** @param {any} p */
const itemsOfProgram = p => p.sessions.flatMap(/** @param {any} s */ s => s.blocks.flatMap(/** @param {any} b */ b => b.items));

test("matériel : exercices infaisables remplacés par une alternative faisable, sans doublon, programme d'origine intact", () => {
  const t = getTemplate("tpl-fullbody-debutant");
  assert.ok(t);
  if (!t) return;
  const snap = JSON.stringify(t);
  const have = equipmentOf("halteres");
  const a = adaptToEquipment(t, have);
  assert.equal(JSON.stringify(t), snap, "le modèle n'est jamais modifié");
  assert.ok(a.swaps.length >= 2, "haltères à la maison : presse, machine… remplacées");
  for (const s of a.swaps) {
    assert.equal(isFeasible(s.from, have), false, s.from);
    assert.equal(isFeasible(s.to, have), true, s.to);
    assert.ok(s.fromName && s.toName && !/undefined/.test(s.fromName + s.toName));
  }
  // Chaque exercice du programme adapté est faisable, sauf ceux qui n'ont aucune alternative faisable (comptés dans need).
  const items = itemsOfProgram(a.program);
  assert.equal(items.filter(/** @param {any} it */ it => it.exerciseId && !isFeasible(it.exerciseId, have)).length, a.need);
  assert.equal(a.total, items.filter(/** @param {any} it */ it => it.exerciseId).length);
  // Pas deux fois le même exercice dans une séance à cause d'un remplacement.
  for (const s of a.program.sessions) {
    const ids = itemsOf(s).map(it => it.exerciseId).filter(Boolean);
    assert.equal(new Set(ids).size, ids.length, `${s.name} : ${ids.join(", ")}`);
  }
  // Un exercice remplacé ne garde ni charge chiffrée, ni consigne de l'ancien exercice ; mêmes séries.
  const before = new Map(itemsOfProgram(t).map(/** @param {any} it */ it => [it.id, it]));
  for (const s of a.swaps) {
    const it = items.find(/** @param {any} x */ x => x.id === s.itemId);
    assert.ok(it);
    assert.equal(it.exerciseId, s.to);
    assert.equal(it.kg, undefined);
    assert.equal(it.pct, undefined);
    assert.equal(it.note, undefined);
    assert.equal(it.sets, before.get(s.itemId).sets);
    assert.ok(it.reps || it.sec || it.m, `${it.name} : une prescription`);
    for (const alt of it.alternatives || []) assert.ok(isFeasible(alt, have) && alt !== it.exerciseId);
  }
  // Salle complète : rien à changer, même programme.
  const gym = adaptToEquipment(t, equipmentOf("salle"));
  assert.equal(gym.program, t);
  assert.deepEqual(gym.swaps, []);
  assert.equal(gym.need, 0);
});

test("matériel : les propositions disent ce qui est adapté, le monde solo reçoit le programme adapté et le matériel", () => {
  const want = { goal: /** @type {const} */ ("remise_en_forme"), level: /** @type {const} */ ("essentiel"), days: 3, equipment: equipmentOf("halteres") };
  const r = recommendTemplates(want);
  const p = r.find(x => x.template.id === "tpl-fullbody-debutant") || r[0];
  assert.ok(p.swaps.length > 0);
  assert.deepEqual(recommendTemplates({ ...want, equipment: equipmentOf("salle") }).flatMap(x => x.swaps), []);

  const w = buildSoloWorld({ ...base, goal: "remise_en_forme", level: "essentiel", templateId: p.template.id, equipment: [...equipmentOf("halteres"), "fusee", "halteres"] }, NOW);
  assert.ok(w);
  if (!w) return;
  const me = /** @type {any} */ (w.clients[0]);
  assert.deepEqual(me.equipment, equipmentOf("halteres"), "matériel connu seulement, sans doublon");
  const prog = w.programs.find(x => x.id === me.programId);
  assert.ok(prog);
  const ids = new Set(itemsOfProgram(prog).map(/** @param {any} it */ it => it.exerciseId));
  for (const s of p.swaps) {
    assert.ok(ids.has(s.to), `${s.toName} dans le programme`);
    assert.ok(!ids.has(s.from) || itemsOfProgram(p.template).filter(/** @param {any} it */ it => it.exerciseId === s.from).length > 1, `${s.fromName} remplacé`);
  }
  // Sans matériel déclaré : programme du modèle tel quel, pas de champ matériel.
  const plain = buildSoloWorld({ ...base, goal: "remise_en_forme", level: "essentiel", templateId: p.template.id }, NOW);
  const meP = /** @type {any} */ (plain?.clients[0]);
  assert.equal(meP.equipment, undefined);
  const progP = plain?.programs.find(x => x.id === meP.programId);
  assert.deepEqual(itemsOfProgram(progP).map(/** @param {any} it */ it => it.exerciseId), itemsOfProgram(p.template).map(/** @param {any} it */ it => it.exerciseId));
});

test("aperçu de l'accueil solo : première séance vraie (jamais « Aujourd'hui » un jour de repos)", () => {
  const input = { ...base, goal: /** @type {const} */ ("remise_en_forme"), level: /** @type {const} */ ("essentiel"), templateId: "tpl-fullbody-debutant" };
  const sunday = tsAt("2026-12-20", 10, 0, TZ);
  const w = buildSoloWorld(input, sunday);
  assert.ok(w);
  if (!w) return;
  const ag = E.agendaFor(w, "moi", sunday);
  const f = firstSession(w, w.clients[0], sunday);
  assert.ok(f);
  if (ag && ag.today.kind === "seance") {
    assert.equal(f?.today, true);
    // Première séance proposée un jour de repos : la même phrase qu'Aujourd'hui et Séances (sinon rien de plus à dire).
    assert.equal(f?.why, ag.today.first && ag.next ? firstOfferLine(ag.next.date, ag.date) : "");
    // Version découverte (Essentiel) : les chiffres d'Aujourd'hui, jamais ceux de la séance entière (EN-07).
    const plan = E.todayFor(w, "moi", sunday);
    assert.equal(f?.minutes, plan?.minutes);
    if (plan?.discovery) assert.match(f?.count || "", /^20 min · \d+ exercices? \+ échauffement$/);
  } else {
    assert.equal(f?.why, "");
    assert.equal(f?.today, false);
    assert.match(f?.when || "", /^(Lundi|Mardi|Mercredi|Jeudi|Vendredi|Samedi|Dimanche) \d{1,2}$/);
  }
  assert.ok(f && f.name && f.minutes > 0 && f.exercises > 0);
  const monday = tsAt("2026-12-21", 10, 0, TZ);
  const wm = buildSoloWorld(input, monday);
  assert.ok(wm);
  if (!wm) return;
  const fm = firstSession(wm, wm.clients[0], monday);
  const agm = E.agendaFor(wm, "moi", monday);
  assert.equal(fm?.today, !!agm && agm.today.kind === "seance");
  if (fm?.today) assert.match(fm.when, /^(Aujourd'hui|Quand tu veux, dès aujourd'hui)$/);
});
