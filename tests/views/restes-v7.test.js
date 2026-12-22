// @ts-check
// Dernier regard « coach insupportable, élève qui a peur de tout », côté écrans : une démo où le coach a touché à l'argent se
// garde (VC-01), « Assigner » dit d'abord ce qui est arrivé à l'élève (VC-06), la charge proposée suit la séance ménagée
// (ELV-04), une douleur dite s'enregistre seule (ELV-05), le feu vert couvre ses réponses (ELV-07), « Pas finie » (ELV-09).
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { DEMO_SEED, LS_PREFIX } from "../../src/config.js";
import { tsAt } from "../../src/lib/dates.js";
import { repair } from "../../src/lib/store.js";
import { assignChecks } from "../../src/views/coach/assign.js";
import { dayStatus as coachStatus } from "../../src/views/coach/client-today.js";
import { adherenceMini } from "../../src/views/coach/client-trends.js";
import { nextValues, isCareful } from "../../src/views/student/session-plan.js";
import { formMissing, optionalLeft } from "../../src/views/student/pains-field.js";
import { uncovered } from "../../src/views/student/clearance.js";
import { buildDemo, demoBase, demoTouched, followDemo, keepsDemo, moneyPrint } from "../../src/views/shared/spaces.js";
import { buildSoloWorld } from "../../src/views/student/onboarding-solo.js";
import { beforeSub, beforeText } from "../../src/views/student/settings-words.js";
import { HEALTH_IDS } from "../../src/domain/health.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Client} Client */

const TZ = "Europe/Paris", NOW = tsAt("2026-12-21", 11, 5, TZ), H = 3_600_000, D = 24 * H;
/** @type {Map<string, string>} */
const disk = new Map();
/** @type {any} */ (globalThis).localStorage = {
  getItem: (/** @type {string} */ k) => (disk.has(k) ? disk.get(k) : null),
  setItem: (/** @type {string} */ k, /** @type {string} */ v) => void disk.set(k, String(v)),
  removeItem: (/** @type {string} */ k) => void disk.delete(k),
  key: (/** @type {number} */ i) => [...disk.keys()][i] ?? null,
  get length() { return disk.size; },
};
beforeEach(() => disk.clear());

/* ═════════════ VC-01 : l'argent touché, la démo se garde ═════════════ */

const BUILT = buildDemo(NOW);
/** L'empreinte telle que l'app la garde à la création de la démo. @param {import("../../src/views/shared/spaces.js").DemoBase} b */
const saveDemoBase = b => void disk.set(`${LS_PREFIX}demo-base`, JSON.stringify(b));
/** @param {World} w */
const owed = w => /** @type {any} */ (w.clients.flatMap(c => ((c.billing && c.billing.payments) || []).filter(p => p.status === "en_attente").map(p => ({ c, p }))));

test("paiement en attente supprimé, montant ou échéance changés : la démo est à toi, elle ne se refait pas le lendemain", () => {
  const { world, base } = BUILT, version = /** @type {any} */ (world).appVersion;
  assert.equal(demoTouched(world, base), false);
  assert.equal(keepsDemo(world, NOW + D, version, base), false, "intacte : refaite aux dates du jour");
  const auto = owed(world).find((/** @type {any} */ x) => x.p.id === `pay_${x.c.id}_${x.p.date}`) || owed(world)[0];
  assert.ok(auto, "un paiement en attente dans la démo");
  const monthly = /** @type {any} */ (world.clients.find(c => c.status === "actif" && c.billing && c.billing.formula === "mensuel" && c.billing.nextDue));
  /** @type {[string, World][]} */
  const gestures = [
    ["paiement supprimé", E.removePayment(world, { clientId: auto.c.id, paymentId: auto.p.id }, NOW + H)],
    ["montant corrigé", E.editPayment(world, { clientId: auto.c.id, paymentId: auto.p.id, amount: auto.p.amount + 5 }, NOW + H)],
    ["jour d'échéance changé", E.setBilling(world, { clientId: monthly.id, nextDue: "2027-02-14" }, NOW + H)],
  ];
  for (const [label, x] of gestures) {
    assert.notEqual(x, world, `${label} : le geste compte`);
    assert.equal(demoTouched(x, base), true, label);
    assert.equal(keepsDemo(x, NOW + D, version, base), true, `${label} : gardée`);
  }
});

test("le moteur avance seul (échéance atteinte, paiement demandé) : toujours intacte ; un geste après, non", () => {
  const { world, base } = BUILT;
  saveDemoBase(base);
  let w = world;
  for (let i = 1; i <= 40; i++) { const next = E.syncWorld(w, NOW + i * D); followDemo(w, next); w = next; }
  assert.notEqual(moneyPrint(w), base.money, "quarante jours : des échéances ont avancé");
  const now = /** @type {any} */ (demoBase());
  assert.equal(now.money, moneyPrint(w));
  assert.equal(demoTouched(w, now), false, "rien touché");
  const last = owed(w).at(-1), x = E.removePayment(w, { clientId: last.c.id, paymentId: last.p.id }, NOW + 40 * D);
  assert.equal(demoTouched(x, now), true, "supprimé par le coach");
  // La mise à jour d'après ne blanchit pas son geste.
  const y = E.syncWorld(x, NOW + 41 * D);
  followDemo(x, y);
  assert.deepEqual(demoBase(), now);
  assert.equal(demoTouched(y, now), true);
});

test("empreinte d'avant cette version (sans l'argent) : lue comme avant, sans rien casser", () => {
  const { world, base } = BUILT, { money, ...old } = base;
  assert.equal(demoTouched(world, old), false);
  saveDemoBase(old);
  followDemo(world, E.syncWorld(world, NOW + 40 * D));
  assert.deepEqual(demoBase(), old);
});

/* ═════════════ VC-06 : Assigner ═════════════ */

const DEMO = repair(simulate({ seed: DEMO_SEED, now: NOW }), "demo");
/** @param {World} w @param {string} first @returns {Client} */
const who = (w, first) => /** @type {Client} */ (w.clients.find(c => c.firstName === first));
/** @param {World} w @param {string[]} firsts */
const checks = (w, firsts) => assignChecks(w, /** @type {any} */ (E.templatesOf(w)[0]), firsts.map(f => who(w, f)), NOW);

test("Assigner : malaise, poitrine ou 9/10 : une ligne par élève, avant tout le reste ; intacte, rien de plus", () => {
  assert.deepEqual(checks(DEMO, ["Karim", "Antoine", "Thomas"]).filter(c => c.id.startsWith("soin-")), []);
  let w = E.reportAlert(DEMO, { clientId: who(DEMO, "Karim").id, kind: "malaise" }, NOW - 5 * 60_000);
  w = E.saveReadiness(w, { clientId: who(w, "Antoine").id, sleep: 2, energy: 2, pain: { zone: "bas_dos", score: 9 } }, NOW - H);
  w = E.reportAlert(w, { clientId: who(w, "Thomas").id, kind: "coeur" }, NOW - 2 * D);
  const l = checks(w, ["Émilie", "Karim", "Antoine", "Thomas"]);
  assert.deepEqual(l.slice(0, 3).map(c => c.title), ["Karim a signalé un malaise aujourd'hui", "Antoine : 9/10 au bas du dos aujourd'hui", "Thomas a signalé une douleur à la poitrine samedi"]);
  assert.match(l[0].sub, /^Prends d'abord de ses nouvelles\. L'avis d'un médecin est attendu/);
  assert.match(l[1].sub, /^Prends d'abord de ses nouvelles\. Une douleur aussi forte passe avant un nouveau programme\.$/);
  // Une seule ligne par élève : le reste (zones, programme déjà suivi) ne le répète pas.
  for (const f of ["Karim", "Antoine", "Thomas"]) assert.equal(l.filter(c => c.ids.includes(who(w, f).id)).length, 1, f);
});

test("Assigner : idées noires, on prend des nouvelles, sans parler de séances douces ni de médecin à attendre", () => {
  const w = E.reportAlert(DEMO, { clientId: who(DEMO, "Karim").id, kind: "idees_noires" }, NOW - H);
  const [one] = checks(w, ["Karim"]);
  assert.match(one.title, /^Karim a signalé /);
  assert.doesNotMatch(one.sub, /médecin|douces/, one.sub);
});

/* ═════════════ ELV-04, ELV-05, ELV-07, ELV-09 ═════════════ */

test("ELV-04 : « J'ai mal » entre deux séries, la charge d'avant ne revient pas ; hors douleur, on garde la barre qu'on a", () => {
  /** @param {number} kg */
  const item = kg => /** @type {any} */ ({ itemId: "it", exerciseId: "dev-couche-halteres", unit: "reps", target: {}, sets: [{ set: 1, reps: 10, kg }, { set: 2, reps: 10, kg }, { set: 3, reps: 10, kg }] });
  const logged = /** @type {any} */ ([{ itemId: "it", exerciseId: "dev-couche-halteres", reps: 10, kg: 16 }]);
  assert.equal(nextValues(item(12), logged, 0, "prudente").kg, 12);
  assert.equal(nextValues(item(12), logged, 0, "legere").kg, 12);
  assert.equal(nextValues(item(12), logged, 0, "normale").kg, 16);
  assert.equal(nextValues(item(12), logged).kg, 16);
  // Plus léger que prévu : ça reste plus léger, douleur ou pas.
  const light = /** @type {any} */ ([{ ...logged[0], kg: 10 }]);
  assert.equal(nextValues(item(12), light, 0, "prudente").kg, 10);
  assert.deepEqual(["prudente", "legere", "normale", "", undefined].map(m => isCareful(m)), [true, true, false, false, false]);
});

test("ELV-05 : une douleur dite en entier s'enregistre seule ; à moitié, ou sans douleur, on demande encore", () => {
  const row = /** @type {any} */ ({ zone: "genou", score: 9, from: "ici", note: "" });
  assert.equal(formMissing({ rows: [row], pain: true, sleep: null, energy: null }), "");
  assert.equal(optionalLeft(null, null), "Sommeil et énergie : facultatifs.");
  assert.notEqual(formMissing({ rows: [{ ...row, score: null }], pain: true, sleep: 2, energy: 2 }), "");
  assert.equal(formMissing({ rows: [], pain: false, sleep: null, energy: 2 }), "Dis-moi comment tu as dormi.");
  assert.equal(formMissing({ rows: [], pain: false, sleep: 2, energy: 2 }), "");
  assert.notEqual(formMissing({ rows: [], pain: null, sleep: 2, energy: 2 }), "", "la douleur reste demandée");
});

test("ELV-07 : après le feu vert, ses réponses ne promettent plus de séances douces ; une réponse d'après, si", () => {
  const me = /** @type {any} */ ({ health: { answers: {}, cleared: { at: NOW, by: "eleve", ids: ["malaise"] } } });
  const form = /** @type {any} */ ({ malaise: true, douleur_poitrine: true, grossesse: false });
  const left = uncovered(form, me);
  assert.equal(left.malaise, false, "couvert par le feu vert");
  assert.equal(left.douleur_poitrine, true, "répondu depuis : pas couvert");
  assert.equal(uncovered(form, /** @type {any} */ ({ health: {} })), form);
});

test("ELV-09 : une séance quittée ou arrêtée ne se lit jamais « Faite » chez le coach", () => {
  const d = /** @type {any} */ ({ date: "2026-12-18", status: "faite" });
  assert.equal(coachStatus({ ...d, unfinished: true }).word, "Pas finie");
  assert.equal(coachStatus({ ...d, abandoned: true }).word, "Arrêtée");
  assert.equal(coachStatus(d).word, "Faite");
  assert.equal(coachStatus({ ...d, unfinished: true }).tone, "neutral");
});

test("aperçu de la file : l'assiduité ne plonge pas parce que la semaine commence", () => {
  const wk = (/** @type {number} */ done, /** @type {number} */ planned) => ({ done, planned });
  // Nina : arrivée dimanche, une séance faite ; mardi, la semaine en cours est à 0 sur 2. Avant : « 1 sur 1 » et une chute à zéro.
  assert.deepEqual(adherenceMini([wk(0, 0), wk(0, 0), wk(1, 1), wk(0, 2)]), { label: "Assiduité, semaine passée", values: [], value: "1 sur 1" });
  // Le chiffre dit les mêmes semaines que la courbe ; une séance en plus ne dépasse pas le prévu.
  assert.deepEqual(adherenceMini([wk(0, 0), wk(2, 3), wk(4, 3), wk(0, 0), wk(3, 3), wk(1, 3)]), { label: "Assiduité (4 sem.)", values: [2 / 3, 1, null, 1], value: "8 sur 9" });
  // Arrivée cette semaine : rien à juger.
  assert.deepEqual(adherenceMini([wk(0, 0), wk(1, 2)]), { label: "Assiduité", values: [], value: "—" });
  assert.equal(adherenceMini([]).value, "—");
});

test("sans coach : « Revenir à… » dit où le programme reprend, ce que devient l'actuel, et le rend tel quel", () => {
  const T0 = tsAt("2026-12-21", 9, 0, TZ), day = (/** @type {number} */ n, h = 10) => T0 + n * D + (h - 9) * H;
  const w0 = /** @type {World} */ (/** @type {any} */ (buildSoloWorld(/** @type {any} */ ({ firstName: "Nora", goal: "remise_en_forme", level: "essentiel", days: 3, answers: Object.fromEntries(HEALTH_IDS.map(id => [id, false])), zones: [], templateId: "tpl-fullbody-debutant", timezone: TZ }), T0)));
  const id = /** @type {string} */ (w0.me.clientId), was = /** @type {any} */ (E.programFor(w0, id));
  let w = E.finishSession(E.startSession(w0, { clientId: id, id: "l1" }, day(0)), { clientId: id, rpe: 5 }, day(0, 11));
  const next = E.assignProgram(w, { templateId: "tpl-reprise-douce", clientIds: [id] }, day(9));
  assert.equal(E.canComeBack(next, id, was.id, day(9)), true);
  const [x] = E.programsBefore(next, id, day(10)), cur = /** @type {any} */ (E.programFor(next, id));
  assert.equal(x.programId, was.id);
  assert.equal(beforeSub(x), `Tu le reprends à la semaine 2 sur ${x.weeks}, là où tu en étais.`);
  assert.equal(beforeText(x), `Tu le reprends à la semaine 2 sur ${x.weeks}, là où tu en étais. « ${cur.name} » s'en va\u00a0: tu n'as commencé aucune séance avec.`);
  // Commencé entre-temps : il s'arrête, l'historique reste.
  w = E.finishSession(E.startSession(next, { clientId: id, id: "l2" }, day(10)), { clientId: id, rpe: 5 }, day(10, 11));
  const [y] = E.programsBefore(w, id, day(11));
  assert.match(beforeText(y), new RegExp(`« ${cur.name} » s'arrête, et tout ton historique est gardé\\.$`));
  const back = E.backToProgram(w, { clientId: id, programId: y.programId }, day(11));
  assert.equal(/** @type {any} */ (E.programFor(back, id)).id, was.id);
  assert.equal(E.daysOf(back, id)["2026-12-31"].sessions[0].id, "l2");
  assert.match(back.messages[back.messages.length - 1].text, /^Ton programme d'avant est de retour : /);
  assert.equal(beforeSub(/** @type {any} */ ({ over: true, weeks: 8 })), "Terminé. Il revient tel quel, avec tes réglages.");
  assert.equal(beforeText(/** @type {any} */ ({ over: false, week: null, weeks: null, replaces: null, next: { name: "Haut / Bas", startsOn: "2027-01-04" } })), "Tu le reprends là où tu en étais. Ensuite\u00a0: « Haut / Bas », dès le lundi 4 janvier.");
});
