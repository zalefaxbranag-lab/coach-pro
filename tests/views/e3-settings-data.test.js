// Mes données : export lisible, sauvegarde solo et validation stricte à la restauration (settings-data.js). Pur.
import { test } from "node:test";
import assert from "node:assert/strict";
import { HEALTH_IDS } from "../../src/domain/health.js";
import { tsAt } from "../../src/lib/dates.js";
import { buildSoloWorld } from "../../src/views/student/onboarding-solo.js";
import { exportFileName, backupFileName, myDataExport, myDataHtml, soloBackup, validateSoloBackup } from "../../src/views/student/settings-data.js";

const TZ = "Europe/Paris";
const NOW = tsAt("2026-12-20", 10, 0, TZ);
const NO = Object.fromEntries(HEALTH_IDS.map(id => [id, false]));
const solo = () => /** @type {any} */ (buildSoloWorld({ firstName: "Camille", goal: "force", level: "expert", days: 3, answers: NO, templateId: "tpl-force-5x5", timezone: TZ }, NOW));

/** Monde de démo minimal : une coach, deux élèves. */
function demo() {
  const w = solo();
  const me = { ...w.clients[0], id: "julie", firstName: "Julie", notes: [{ id: "n1", at: 0, text: "Note privée du coach" }], tags: ["VIP"] };
  const other = { ...w.clients[0], id: "marc", firstName: "Marc" };
  return {
    ...w, ns: "demo",
    coach: { id: "coach", firstName: "Léa", lastName: "Martin", brand: { color: "#6D5BFF" }, word: "élève", rules: {} },
    clients: [me, other], me: { clientId: "julie" },
    programs: w.programs.map((/** @type {any} */ p) => ({ ...p, clientId: "julie" })),
    days: { julie: { "2026-12-19": { date: "2026-12-19", sessions: [], weight: { kg: 70, at: 0 } } }, marc: { "2026-12-19": { date: "2026-12-19", sessions: [] } } },
    messages: [{ id: "m1", clientId: "julie", from: "coach", at: 1, kind: "texte", text: "Bravo" }, { id: "m2", clientId: "marc", from: "coach", at: 1, kind: "texte", text: "Salut" }],
    checkins: [{ id: "c1", clientId: "marc" }],
    assistant: { julie: [{ id: "a1", at: 1, q: "Question" }], marc: [{ id: "a2", at: 1, q: "Autre" }] },
  };
}

test("noms de fichiers datés, sans accent", () => {
  assert.equal(exportFileName(NOW, TZ), "mes-donnees-elan-2026-12-20.json");
  assert.equal(backupFileName(NOW, TZ), "sauvegarde-elan-2026-12-20.json");
});

test("export : mes données seulement, jamais les notes privées du coach, ses étiquettes ni le code d'invitation", () => {
  const w = demo();
  const x = /** @type {any} */ (myDataExport(/** @type {any} */ (w), "julie", NOW));
  assert.equal(x.format, "elan1-mes-donnees");
  assert.equal(x.exporteLe, new Date(NOW).toISOString());
  assert.deepEqual(x.coach, { prenom: "Léa", nom: "Martin" });
  assert.equal(x.profil.firstName, "Julie");
  assert.ok(!("notes" in x.profil) && !("tags" in x.profil) && !("invite" in x.profil));
  assert.deepEqual(Object.keys(x.journees), ["2026-12-19"]);
  assert.deepEqual(x.messages.map((/** @type {any} */ m) => m.id), ["m1"]);
  assert.equal(x.bilans.length, 0);
  assert.deepEqual(x.assistant.map((/** @type {any} */ a) => a.id), ["a1"]);
  assert.ok(x.programme && x.programme.id === w.clients[0].programId);
  assert.ok(!JSON.stringify(x).includes("Note privée du coach"));
  assert.equal(myDataExport(/** @type {any} */ (w), "inconnu", NOW), null);
});

test("document lisible : repas, journée type, habitudes et suivis ; « Sans chiffres » n'y écrit ni calories ni grammes", () => {
  const w = /** @type {any} */ (demo()), food = [{ name: "Riz cuit", g: 200, kcal: 260, protein: 5, carbs: 56, fat: 1 }];
  const me = { ...w.clients[0], nutrition: "macros", nutritionSet: true, mealPlan: { at: 1, by: "coach", meals: [{ id: "p1", moment: "midi", foods: food }], note: "Doucement au début." },
    trackers: [{ id: "eau", name: "Eau", kind: "compte", icon: "droplet", unit: "verres", goal: 6, by: "eleve" }], ownTrackers: [{ id: "cig", name: "Cigarettes", kind: "compte", icon: "x" }] };
  const day = { date: "2026-12-19", sessions: [], habits: { "Boire 1,5 L d'eau": true, "Marcher": false }, track: { eau: 4 }, own: { cig: 2 },
    meals: [{ id: "m1", at: NOW - 864e5, label: "200 g de riz et un oeuf", text: "200 g de riz et un oeuf", kcal: 340, protein: 12, carbs: 57, fat: 7, by: "eleve" }] };
  const of = (/** @type {string} */ nutrition) => String(myDataHtml(/** @type {any} */ ({ ...w, clients: [{ ...me, nutrition }, w.clients[1]], days: { ...w.days, julie: { "2026-12-19": day } } }), "julie", NOW, TZ)).replace(/[\u00a0\u202f]/g, " ");
  const t = of("macros"), food0 = (/** @type {string} */ x) => x.slice(x.indexOf("<h2>Ma journée type"), x.indexOf("<h2>Messages"));
  assert.match(t, /340 kcal, 12 g de protéines, 57 g de glucides, 7 g de lipides/);
  assert.match(t, /<h2>Ma journée type<\/h2>.*Déjeuner.*Riz cuit 200 g.*Le mot de Léa : Doucement au début\./s);
  assert.match(t, /<h2>Habitudes et suivis<\/h2>.*Boire 1,5 L d'eau<br>Eau : 4 sur 6.*Cigarettes : 2/s);
  assert.ok(!/Marcher/.test(t), "pas cochée, pas écrite");
  const bare = food0(of("habitudes"));
  assert.match(bare, /Riz et un oeuf/); assert.match(bare, /Riz cuit/);
  assert.ok(!/kcal|\d+ g\b|protéines|glucides/.test(bare), bare.slice(0, 600));
});

test("sauvegarde solo : aller-retour JSON accepté et réparé", () => {
  const w = solo();
  const raw = JSON.parse(JSON.stringify(soloBackup(w, NOW)));
  const r = /** @type {any} */ (validateSoloBackup(raw));
  assert.equal(r.ok, true);
  assert.equal(r.firstName, "Camille");
  assert.equal(r.savedAt, "2026-12-20");
  assert.equal(r.world.ns, "solo");
  assert.equal(r.world.coach, null);
  assert.equal(r.world.me.clientId, "moi");
  assert.deepEqual(r.world.clients, w.clients);
});

test("sauvegarde solo : la moindre incohérence refuse le fichier, avec une raison en français", () => {
  const good = JSON.parse(JSON.stringify(soloBackup(solo(), NOW)));
  /** @param {(b: any) => any} f */
  const bad = f => { const b = JSON.parse(JSON.stringify(good)); const out = f(b); return /** @type {any} */ (validateSoloBackup(out === undefined ? b : out)); };
  const cases = [
    bad(() => null),
    bad(() => "texte"),
    bad(b => { b.format = "autre"; }),
    bad(b => { b.format = "elan1-mes-donnees"; }),
    bad(b => { b.world.ns = "demo"; }),
    bad(b => { b.world.v = 2; }),
    bad(b => { b.world.coach = { firstName: "Léa" }; }),
    bad(b => { b.world.clients = []; }),
    bad(b => { b.world.clients[0].firstName = ""; }),
    bad(b => { b.world.clients[0].id = "<script>"; }),
    bad(b => { b.world.me = { clientId: "personne" }; }),
    bad(b => { b.world.programs = "x"; }),
    bad(b => { b.world.clients[0].programId = "manquant"; }),
    bad(b => { b.world.days = { personne: {} }; }),
    bad(b => { b.world.days = { moi: { "20-12-2026": { sessions: [] } } }; }),
    bad(b => { b.world.messages = {}; }),
    bad(b => { b.world.assistant = []; }),
  ];
  for (const r of cases) {
    assert.equal(r.ok, false);
    assert.ok(typeof r.why === "string" && r.why.length > 10 && /[.]$/.test(r.why), r.why);
  }
  assert.match(bad(b => { b.format = "elan1-mes-donnees"; }).why, /export/);
});
