// @ts-check
// Suivis des jours d'après (EQ-08, EQ-31) et repas écrits à la main (EQ-24, EQ-09) : douleur à suivre, « Tu vas
// mieux ? » le lendemain d'un jour malade, libellé gardé tel quel, refus des repas vides, moment du repas.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { tsAt, addDays } from "../../src/lib/dates.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const TZ = "Europe/Paris";
/** @param {string} key @param {number} h @param {number} [m] */
const T = (key, h, m = 0) => tsAt(key, h, m, TZ);
const MON = "2026-11-02"; // lundi
const TUE = addDays(MON, 1), WED = addDays(MON, 2), THU = addDays(MON, 3);

/** @param {number} t @returns {World} */
const blank = t => ({ v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } });

/** Élève invitée qui a rejoint, programme lundi, mercredi, vendredi. @param {any} [extra] @returns {World} */
function joined(extra = {}) {
  const t = T(MON, 9);
  let w = E.addClient(blank(t), { firstName: "Nadia", level: "essentiel", timezone: TZ, id: "nadia", sex: "F", templateId: "tpl-fullbody-debutant", ...extra }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  const p = E.programFor(w, "nadia");
  assert.ok(p);
  return E.updateProgram(w, { program: { ...p, schedule: { mode: "fixe", days: [1, 3, 5] } } }, t);
}
/** @param {World} w */
const days = w => E.daysOf(w, "nadia") || {};

/* ================= Douleur à suivre (EQ-08) ================= */

test("painAnswered : la forme parle-t-elle de douleur ?", () => {
  assert.equal(E.painAnswered(null), false);
  assert.equal(E.painAnswered(undefined), false);
  assert.equal(E.painAnswered(/** @type {any} */ ({ at: 1, afterSick: "oui" })), false, "« Tu vas mieux ? » seul ne dit rien de la douleur");
  assert.equal(E.painAnswered(/** @type {any} */ ({ at: 1, pain: null })), true, "« plus de douleur » (suivi à 0)");
  assert.equal(E.painAnswered(/** @type {any} */ ({ at: 1, pain: { zone: "genou", score: 5 } })), true, "« J'ai mal » sans le reste de la forme");
  assert.equal(E.painAnswered(/** @type {any} */ ({ at: 1, sleep: 2, energy: 2, pain: null })), true, "forme complète, « aucune »");
});

test("painToFollow : la douleur de lundi est suivie les jours d'après, jusqu'à ce qu'une forme dise autre chose", () => {
  let w = joined();
  assert.equal(E.painToFollow(days(w), TUE), null, "rien à suivre");
  w = E.saveReadiness(w, { clientId: "nadia", sleep: 2, energy: 2, pain: { zone: "genou", score: 5 } }, T(MON, 8));
  assert.equal(E.painToFollow(days(w), MON), null, "aujourd'hui ne compte pas");
  assert.deepEqual(E.painToFollow(days(w), TUE), { zone: "genou", score: 5, date: MON, severe: false });
  assert.deepEqual(E.painToFollow(days(w), THU), { zone: "genou", score: 5, date: MON, severe: false }, "un jour sans rien ne coupe pas le suivi");
  assert.equal(E.painToFollow(days(w), addDays(MON, 8)), null, "au-delà de 7 jours : plus de suivi");
  // Mardi, « Mieux · 2/10 » : la dernière réponse décide (sous 4/10, plus de question).
  const better = E.reportPain(w, { clientId: "nadia", zone: "genou", score: 2 }, T(TUE, 8));
  assert.equal(E.painToFollow(days(better), WED), null);
  // Mardi, forme complète, « Aucune » douleur : plus de suivi.
  const none = E.saveReadiness(w, { clientId: "nadia", sleep: 3, energy: 3, pain: null }, T(TUE, 8));
  assert.equal(E.painToFollow(days(none), WED), null);
  // Mardi, une nuit notée sans rien dire de la douleur (dictée) : la douleur de lundi reste suivie.
  const night = E.saveReadiness(w, { clientId: "nadia", sleep: 1, energy: 2 }, T(TUE, 8));
  assert.deepEqual(E.painToFollow(days(night), WED), { zone: "genou", score: 5, date: MON, severe: false });
  // Mardi, seulement « Tu vas mieux ? » : la douleur de lundi reste suivie.
  const rec = E.answerRecovery(w, { clientId: "nadia", answer: "oui" }, T(TUE, 8));
  assert.deepEqual(E.painToFollow(days(rec), WED), { zone: "genou", score: 5, date: MON, severe: false });
});

test("painToFollow : seuil à 4/10, ou celui du coach s'il est plus bas ; douleur forte décrite, même sous le seuil", () => {
  const w = E.saveReadiness(joined(), { clientId: "nadia", sleep: 2, energy: 2, pain: { zone: "genou", score: 3 } }, T(MON, 8));
  assert.equal(E.painToFollow(days(w), TUE, E.rulesOf(w)), null, "3/10 : pas de suivi");
  assert.equal(E.painToFollow(days(w), TUE, /** @type {any} */ ({ ...E.rulesOf(w), painThreshold: 3 }))?.score, 3, "coach à 3/10 : suivi");
  assert.equal(E.painToFollow(days(w), TUE, /** @type {any} */ ({ ...E.rulesOf(w), painThreshold: 7 }))?.score ?? null, null, "coach à 7/10 : le suivi reste à 4/10");
  const hurt = E.reportPain(joined(), { clientId: "nadia", zone: "cheville", score: 3, note: "Je ne peux plus poser le pied." }, T(MON, 8));
  const f = E.painToFollow(days(hurt), TUE, E.rulesOf(hurt));
  assert.deepEqual(f, { zone: "cheville", score: 3, date: MON, note: "Je ne peux plus poser le pied.", severe: true });
});

test("suivi « Pareil » : séance prudente sans le genou ; « Pire » à 8/10 : le chemin de la douleur forte", () => {
  const w = E.saveReadiness(joined(), { clientId: "nadia", sleep: 2, energy: 2, pain: { zone: "genou", score: 5 } }, T(MON, 8));
  // Mercredi : séance prévue, avec des exercices pour le genou.
  const before = E.todayFor(w, "nadia", T(WED, 8));
  assert.equal(before?.kind, "seance");
  assert.equal(before?.mode, "normale");
  assert.ok(before?.items.some(i => i.exerciseId && E.zonesOf(i.exerciseId).includes("genou")), "la séance du jour sollicite le genou");
  // « Pareil » : la même douleur, par reportPain (le chemin de « J'ai mal »).
  const same = E.reportPain(w, { clientId: "nadia", zone: "genou", score: 5 }, T(WED, 8));
  const p = E.todayFor(same, "nadia", T(WED, 8, 1));
  assert.equal(p?.mode, "prudente");
  assert.ok((p?.substitutions.length || 0) + (p?.removed.length || 0) > 0, "exercices du genou remplacés ou retirés");
  assert.deepEqual(E.painToFollow(days(same), WED), E.painToFollow(days(w), WED), "aujourd'hui ne change pas la douleur suivie");
  // « Pire » à 8/10 : douleur forte, pas de séance (le chemin existant, jamais un autre).
  const worse = E.reportPain(w, { clientId: "nadia", zone: "genou", score: 8 }, T(WED, 8));
  const q = E.todayFor(worse, "nadia", T(WED, 8, 1));
  assert.equal(q?.agenda.today.painStop, true);
  assert.equal(q?.mode, "repos");
  // Douleur forte décrite lundi (« ça a gonflé », 6/10) puis « Pareil » avec la même note : toujours l'arrêt.
  const swollen = E.reportPain(joined(), { clientId: "nadia", zone: "genou", score: 6, note: "Ça a gonflé." }, T(MON, 8));
  const f = E.painToFollow(days(swollen), WED);
  assert.equal(f?.severe, true);
  const again = E.reportPain(swollen, { clientId: "nadia", zone: "genou", score: 6, note: f?.note }, T(WED, 8));
  assert.equal(E.todayFor(again, "nadia", T(WED, 8, 1))?.agenda.today.painStop, true);
});

test("saveReadiness garde la douleur notée par le suivi quand la forme la redonne (même zone, même note)", () => {
  let w = E.reportPain(joined(), { clientId: "nadia", zone: "genou", score: 6, note: "Ça tire en descendant." }, T(WED, 7));
  w = E.saveReadiness(w, { clientId: "nadia", sleep: 2, energy: 3, pain: { zone: "genou", score: 6 } }, T(WED, 8));
  assert.deepEqual(days(w)[WED]?.readiness?.pain, { zone: "genou", score: 6, note: "Ça tire en descendant." });
});

/* ================= « Tu vas mieux ? » (EQ-31) ================= */

test("recoveryToFollow : le lendemain d'un jour malade, une seule fois", () => {
  let w = E.setSick(joined(), { clientId: "nadia", sick: true }, T(MON, 8));
  assert.equal(E.recoveryToFollow(days(w), MON), null, "le jour malade lui-même : pas de question");
  assert.deepEqual(E.recoveryToFollow(days(w), TUE), { date: MON, still: false });
  assert.deepEqual(E.recoveryToFollow(days(w), THU), { date: MON, still: false }, "jours sans rien entre deux : la question attend");
  assert.equal(E.recoveryToFollow(days(w), addDays(MON, 8)), null, "plus de 7 jours après : plus de question");
  // Réponse donnée : plus de question ce jour-là ; « un peu » revient le lendemain.
  const some = E.answerRecovery(w, { clientId: "nadia", answer: "unpeu" }, T(TUE, 8));
  assert.equal(E.recoveryToFollow(days(some), TUE), null);
  assert.deepEqual(E.recoveryToFollow(days(some), WED), { date: TUE, still: true });
  const yes = E.answerRecovery(w, { clientId: "nadia", answer: "oui" }, T(TUE, 8));
  assert.equal(E.recoveryToFollow(days(yes), WED), null, "« oui » : c'est fini");
  // Forme complète ou séance commencée le lendemain : la journée a déjà dit comment elle allait.
  const form = E.saveReadiness(w, { clientId: "nadia", sleep: 3, energy: 3 }, T(TUE, 8));
  assert.equal(E.recoveryToFollow(days(form), TUE), null);
  assert.equal(E.recoveryToFollow(days(form), WED), null);
  const run = E.startSession(w, { clientId: "nadia" }, T(WED, 18));
  assert.notEqual(run, w);
  assert.equal(E.recoveryToFollow(days(run), WED), null);
  // Encore malade aujourd'hui : pas de question.
  w = E.setSick(w, { clientId: "nadia", sick: true }, T(TUE, 8));
  assert.equal(E.recoveryToFollow(days(w), TUE), null);
});

test("answerRecovery : oui (séance normale), un peu (séance légère), non (repos) ; même monde si rien ne change", () => {
  const w = E.setSick(joined(), { clientId: "nadia", sick: true }, T(TUE, 8));
  for (const bad of [{ clientId: "nadia", answer: "bof" }, { clientId: "nadia" }, { clientId: "inconnu", answer: "oui" }, { clientId: "nadia", answer: 1 }]) {
    assert.equal(E.answerRecovery(w, /** @type {any} */ (bad), T(WED, 8)), w, JSON.stringify(bad));
  }
  // Mercredi (séance prévue), « Un peu » : séance légère, avec sa raison.
  const soft = E.answerRecovery(w, { clientId: "nadia", answer: "unpeu" }, T(WED, 8));
  assert.equal(days(soft)[WED]?.readiness?.afterSick, "unpeu");
  assert.equal(days(soft)[WED]?.sick, undefined);
  const p = E.todayFor(soft, "nadia", T(WED, 8, 1));
  assert.equal(p?.kind, "seance");
  assert.equal(p?.mode, "legere");
  assert.equal(p?.modeWhy, E.AFTER_SICK_SOFT);
  assert.equal(E.answerRecovery(soft, { clientId: "nadia", answer: "unpeu" }, T(WED, 9)), soft, "même réponse : même monde");
  // La forme du jour, notée ensuite avec une bonne nuit, garde la réponse : toujours séance légère.
  const form = E.saveReadiness(soft, { clientId: "nadia", sleep: 3, energy: 3 }, T(WED, 9));
  assert.equal(days(form)[WED]?.readiness?.afterSick, "unpeu");
  assert.equal(E.todayFor(form, "nadia", T(WED, 9, 1))?.mode, "legere");
  // « Oui » : séance normale.
  const yes = E.answerRecovery(w, { clientId: "nadia", answer: "oui" }, T(WED, 8));
  const y = E.todayFor(yes, "nadia", T(WED, 8, 1));
  assert.equal(y?.kind, "seance");
  assert.equal(y?.mode, "normale");
  // « Non » : encore malade, repos ; puis « Oui » le même jour : la journée n'est plus malade.
  const no = E.answerRecovery(w, { clientId: "nadia", answer: "non" }, T(WED, 8));
  assert.equal(days(no)[WED]?.sick, true);
  assert.equal(E.todayFor(no, "nadia", T(WED, 8, 1))?.sick, true);
  assert.equal(E.answerRecovery(no, { clientId: "nadia", answer: "non" }, T(WED, 9)), no, "déjà malade : même monde");
  const back = E.answerRecovery(no, { clientId: "nadia", answer: "oui" }, T(WED, 10));
  assert.equal(days(back)[WED]?.sick, undefined);
  assert.equal(days(back)[WED]?.readiness?.afterSick, "oui");
  // « Je vais mieux » sur la carte du jour malade : la même commande.
  const better = E.answerRecovery(w, { clientId: "nadia", answer: "oui" }, T(TUE, 12));
  assert.equal(days(better)[TUE]?.sick, undefined);
});

test("readinessMode : « un peu » mieux → légère, mais une douleur forte reste un repos", () => {
  const R = E.rulesOf(joined());
  assert.equal(E.readinessMode(/** @type {any} */ ({ at: 1, afterSick: "unpeu" }), R).mode, "legere");
  assert.equal(E.readinessMode(/** @type {any} */ ({ at: 1, sleep: 3, energy: 3, pain: null, afterSick: "unpeu" }), R).mode, "legere");
  assert.equal(E.readinessMode(/** @type {any} */ ({ at: 1, afterSick: "oui", sleep: 3, energy: 3, pain: null }), R).mode, "normale");
  assert.equal(E.readinessMode(/** @type {any} */ ({ at: 1, afterSick: "unpeu", pain: { zone: "genou", score: 9 } }), R).mode, "repos");
});

/* ================= Repas écrits à la main (EQ-24) ================= */

test("logMeal : les mots de l'élève restent les siens, avec leur majuscule ; un texte vide de sens est refusé", () => {
  const w = joined({ level: "complet" });
  const at = T(WED, 12, 30);
  const n = E.logMeal(w, { clientId: "nadia", text: "une pizza entière 🍕 et un coca" }, at);
  const m = days(n)[WED]?.meals?.[0];
  assert.equal(m?.label, "Une pizza entière 🍕 et un coca", "pas « 1 pizza, 1 soda »");
  assert.equal(typeof m?.kcal, "number", "les chiffres restent estimés");
  assert.equal(m?.text, undefined, "pas de doublon du texte");
  for (const text of ["zzzzzz", "1", "??", "qsdfgh", " "]) assert.equal(E.logMeal(w, { clientId: "nadia", text }, at), w, text);
  // Des mots sans aliment connu : la vue fait confirmer ; le moteur accepte.
  assert.equal(days(E.logMeal(w, { clientId: "nadia", text: "kig ha farz" }, at))[WED]?.meals?.[0]?.label, "Kig ha farz");
  // Un libellé donné (dictée, IA) passe comme avant.
  assert.equal(days(E.logMeal(w, { clientId: "nadia", label: "Poulet riz", kcal: 600 }, at))[WED]?.meals?.[0]?.label, "Poulet riz");
});

test("mealCheck / mealEmpty : aliment reconnu, mots inconnus, rien ; émotion repérée", () => {
  const cases = /** @type {[string, string, boolean][]} */ ([
    ["une pizza entière 🍕 et un coca", "ok", false],
    ["🍕", "ok", false],
    ["je sais pas compter", "inconnu", false],
    ["zzzzzz", "vide", false],
    ["pizza 4 fromages + tiramisu (j'ai craqué 😭)", "ok", true],
    ["1", "vide", false],
    ["bobun", "ok", false],
    ["kig ha farz", "inconnu", false],
    ["qsdfgh", "vide", false],
    ["J'ai trop mangé, je culpabilise", "inconnu", true],
    ["pâtes, salade", "ok", false],
  ]);
  for (const [t, status, feeling] of cases) {
    assert.deepEqual(E.mealCheck(t), { status, feeling }, t);
    assert.equal(E.mealEmpty(t), status === "vide", `mealEmpty « ${t} »`);
  }
  assert.deepEqual(E.mealCheck(/** @type {any} */ (42)), { status: "vide", feeling: false });
});

test("mealMoment : le moment écrit, sinon l'heure du repas", () => {
  const at = (/** @type {number} */ h, m = 0) => T(WED, h, m);
  const mm = (/** @type {string} */ label, /** @type {number} */ t) => E.mealMoment(/** @type {any} */ ({ id: "m", label, at: t }), TZ);
  assert.equal(mm("Tartines", at(7, 30)), "matin");
  assert.equal(mm("Poulet riz", at(12, 30)), "midi");
  assert.equal(mm("Compote", at(16)), "gouter");
  assert.equal(mm("Soupe", at(20)), "soir");
  assert.equal(mm("Soupe", at(23, 30)), "soir", "tard le soir");
  assert.equal(mm("Dîner : soupe", at(12)), "soir", "le mot l'emporte sur l'heure");
  assert.equal(mm("Ce midi, une salade", at(19)), "midi");
  assert.equal(mm("Petit déj : café", at(11)), "matin");
  assert.equal(E.mealMoment(/** @type {any} */ ({ id: "m", label: "Pomme" }), TZ), null, "sans heure ni mot : rien");
  assert.deepEqual(Object.keys(E.MEAL_MOMENTS), ["matin", "midi", "gouter", "soir"]);
});

test("nutrition sans coach : pas de partage à dire (shared null)", () => {
  const w = { ...joined({ level: "complet", nutrition: "habitudes" }), coach: null };
  const n = E.nutritionFor(w, "nadia", T(WED, 12));
  assert.equal(n?.shared, null);
  assert.equal(n?.why, "Tes repas, sans chiffres.");
});
