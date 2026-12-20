// Accueil solo : propositions de programmes et construction du monde solo (onboarding-solo.js). Pur, sans navigateur.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { HEALTH_IDS } from "../../src/domain/health.js";
import { TEMPLATES } from "../../src/domain/templates.js";
import { tsAt } from "../../src/lib/dates.js";
import {
  recommendTemplates, equipmentOf, equipmentFit, buildSoloWorld, withPerWeek, EXPERIENCE, GOAL_ICON, EQUIP_CHOICES,
} from "../../src/views/student/onboarding-solo.js";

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
    for (let i = 1; i < r.length; i++) assert.ok(r[i - 1].score >= r[i].score);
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
});
