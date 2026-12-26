// @ts-check
// Poids, calories, bilans après la sonde « la vraie vie » (VE-07, VE-09, VE-10, VE-11, VE-13, C09) : ce que le coach voit,
// quand l'app s'abstient de proposer de manger moins, « stable » seulement quand le poids l'est, une proposition qui ne
// survit pas à ses raisons, un seul compte des séances, et un nombre qui n'est pas toujours une quantité.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach, simulate } from "../../src/demo/simulate.js";
import { tsAt, addDays } from "../../src/lib/dates.js";
import { parseTyped } from "../../src/lib/format.js";
import { parseMeal } from "../../src/domain/nutrition.js";
import { MEAL_MAX, mealAsk, mealNums, sleepCheck } from "../../src/domain/plausible.js";
import { rapidLoss, soundWeighIns } from "../../src/engine/weight.js";
import { trainedWeeks } from "../../src/engine/proposals.js";
import { applyEffects } from "../../src/engine/decisions.js";
import { checkVocabulary } from "../../src/ai/safety.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const TZ = "Europe/Paris";
/** @param {string} key @param {number} h @param {number} [m] */
const T = (key, h, m = 0) => tsAt(key, h, m, TZ);
const MON = "2026-11-02"; // lundi
/** Espaces fines et insécables → espaces simples. @param {unknown} s */
const sp = s => String(s ?? "").replace(/[\u00a0\u202f]/g, " ");

/** @param {any} [extra] @param {{ solo?: boolean }} [o] @returns {World} */
function nadia(extra = {}, o = {}) {
  const t = T(MON, 9);
  /** @type {World} */
  const blank = { v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  let w = E.addClient(blank, { firstName: "Nadia", level: "complet", timezone: TZ, id: "nadia", sex: "F", heightCm: 165, birthYear: 1990, templateId: "tpl-fullbody-debutant", goal: { type: "perte_de_poids", label: "Perdre 5 kg" }, nutrition: "calories", ...extra }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  const p = E.programFor(w, "nadia");
  assert.ok(p);
  w = E.updateProgram(w, { program: { ...p, schedule: { mode: "fixe", days: [1, 3, 5] } } }, t);
  return o.solo ? { ...w, coach: null } : w;
}
/** @param {World} w */
const nad = w => /** @type {any} */ (E.clientOf(w, "nadia"));
/** Pesées de `from`, `n` jours, `f(i)` kilos (0 : pas de pesée). @param {World} w @param {string} from @param {number} n @param {(i:number) => number} f */
function weigh(w, from, n, f) {
  for (let i = 0; i < n; i++) { const kg = f(i); if (kg) w = E.logWeight(w, { clientId: "nadia", kg: Math.round(kg * 10) / 10 }, T(addDays(from, i), 7, 30)); }
  return w;
}
/** Repas de la journée. @param {World} w @param {string} from @param {number} n @param {number} kcal */
function eat(w, from, n, kcal) {
  for (let i = 0; i < n; i++) w = E.logMeal(w, { clientId: "nadia", label: "Journée", kcal, protein: 90 }, T(addDays(from, i), 20));
  return w;
}
/** Une séance : première série notée, puis finie, ou arrêtée avant la fin. @param {World} w @param {string} day @param {{ stop?: boolean, rpe?: number }} [o] */
function train(w, day, o = {}) {
  let n = E.startSession(w, { clientId: "nadia" }, T(day, 18));
  assert.notEqual(n, w, `séance du ${day}`);
  const it = E.todayFor(n, "nadia", T(day, 18, 1))?.items.find(i => i.sets.length);
  assert.ok(it);
  n = E.logSet(n, { clientId: "nadia", itemId: it.itemId, reps: 10, kg: it.sets[0].kg }, T(day, 18, 5));
  const e = o.stop ? E.abandonSession(n, { clientId: "nadia", why: "temps" }, T(day, 18, 30)) : E.finishSession(n, { clientId: "nadia", rpe: o.rpe ?? 7 }, T(day, 18, 40));
  assert.notEqual(e, n, `fin de la séance du ${day}`);
  return e;
}
/** Lundi, mercredi et vendredi de `weeks` semaines. @param {World} w @param {number} weeks @param {any} [o] @param {string} [from] */
function weeksOf(w, weeks, o = {}, from = MON) {
  for (let k = 0; k < weeks; k++) for (const i of [0, 2, 4]) w = train(w, addDays(from, 7 * k + i), o);
  return w;
}
/** @param {World} w @param {string} kind @param {string} [status] */
const decs = (w, kind, status = "proposee") => w.decisions.filter(d => d.clientId === "nadia" && d.kind === kind && d.status === status);
const NOHEALTH = { avis_medecin: false, douleur_poitrine: false, malaise: false, os_articulations: false, coeur_tension: false, grossesse: false, autre: false };

/** Trois semaines entraînées, poids stable (`f` pour autre chose), puis le lundi du bilan. @param {any} [extra] @param {(i:number) => number} [f] @param {number} [weeks] */
function plateau(extra = {}, f = i => 70 + (i % 2) * 0.1, weeks = 3) {
  const w = weeksOf(weigh(nadia(extra), MON, 7 * weeks, f), weeks);
  return E.syncWorld(w, T(addDays(MON, 7 * weeks), 9));
}
const DUE = addDays(MON, 21);

/* ================= VE-10 : ce que le coach voit ================= */

test("VE-10 coachDays : un domaine coupé n'existe pas pour le coach ; rien à cacher : le même objet ; la sécurité reste lue ailleurs", () => {
  let w = nadia();
  w = E.logWeight(w, { clientId: "nadia", kg: 72.2 }, T(MON, 8));
  w = E.logMeal(w, { clientId: "nadia", label: "Pâtes", kcal: 500 }, T(MON, 12));
  w = E.saveReadiness(w, { clientId: "nadia", sleep: 2, energy: 2, pain: { zone: "genou", score: 7 } }, T(MON, 9));
  const days = E.daysOf(w, "nadia");
  assert.equal(E.coachDays({ ...nad(w), consent: { ...nad(w).consent, photos: true } }, days), days, "tout partagé : même objet");
  const off = E.setConsent(E.setConsent(E.setConsent(w, { clientId: "nadia", scope: "corps", value: false }, T(MON, 13)), { clientId: "nadia", scope: "nutrition", value: false }, T(MON, 13)), { clientId: "nadia", scope: "forme", value: false }, T(MON, 13));
  const seen = /** @type {any} */ (E.coachDaysOf(off, "nadia")[MON]);
  assert.deepEqual([seen.weight, seen.meals, seen.readiness], [undefined, undefined, undefined]);
  assert.equal(E.daysOf(off, "nadia"), days, "les données de l'élève ne bougent pas");
  assert.ok(E.queue(off, T(MON, 14)).some(c => c.type === "securite" && c.ref.kind === "douleur"), "douleur au seuil : transmise, comme avant");
});

test("VE-10 partage redonné : seulement la suite par défaut, « tout » si l'élève le dit, avec le nombre de saisies ; vieux monde sans `off`", () => {
  let w = weigh(nadia(), MON, 10, () => 65);
  const cut = T(addDays(MON, 10), 12);
  w = E.setConsent(w, { clientId: "nadia", scope: "corps", value: false }, cut);
  w = weigh(w, addDays(MON, 11), 21, i => 66 + i * 0.1);
  assert.equal(E.hiddenCount(nad(w), E.daysOf(w, "nadia"), "corps"), 31, "coupé : tout est caché");
  const again = T(addDays(MON, 32), 9);
  assert.equal(E.privateCount(nad(w), E.daysOf(w, "nadia"), "corps", again), 21, "et 21 ont été notées sans partage");
  const next = E.setConsent(w, { clientId: "nadia", scope: "corps", value: true }, again);
  const kgs = (/** @type {World} */ x) => Object.values(E.coachDaysOf(x, "nadia")).filter(d => d.weight).length;
  assert.equal(kgs(next), 10, "les pesées partagées avant reviennent, les 21 de la période privée non");
  assert.equal(E.hiddenCount(nad(next), E.daysOf(next, "nadia"), "corps"), 21);
  assert.equal(kgs(E.logWeight(next, { clientId: "nadia", kg: 68.4 }, T(addDays(MON, 32), 10))), 11, "la suite se voit");
  // Tout ce que le coach lit : chiffres, tendance de la fiche, bilan.
  const m = E.metrics(nad(next), E.daysOf(next, "nadia"), addDays(MON, 26), addDays(MON, 31), { viewer: "coach" });
  assert.deepEqual([m.weighIns, m.weightAvg], [0, undefined]);
  // « Montrer aussi mes 21 pesées », tout de suite ou plus tard.
  assert.equal(kgs(E.setConsent(w, { clientId: "nadia", scope: "corps", value: true, past: "tout" }, again)), 31);
  assert.equal(kgs(E.setConsent(next, { clientId: "nadia", scope: "corps", value: true, past: "tout" }, again + 60000)), 31);
  assert.equal(E.setConsent(next, { clientId: "nadia", scope: "corps", value: true }, again + 60000), next, "déjà partagé : même monde");
  // Monde d'avant ce champ : on ne sait pas depuis quand c'est privé, tout ce qui précède le reste.
  const old = { ...w, clients: w.clients.map(c => { const { off, ...k } = /** @type {any} */ (c.consent); return { ...c, consent: k }; }) };
  assert.equal(kgs(E.setConsent(old, { clientId: "nadia", scope: "corps", value: true }, again)), 0);
  // Rien noté sans partage : ni question, ni période gardée.
  const quick = E.setConsent(E.setConsent(nadia(), { clientId: "nadia", scope: "corps", value: false }, T(MON, 10)), { clientId: "nadia", scope: "corps", value: true }, T(MON, 11));
  assert.equal(nad(quick).consent.priv, undefined);
});

test("VE-10 et « Hier » : corriger après coup une pesée ou un repas d'une période privée ne les montre pas, et ne prévient pas le coach", () => {
  let w = weigh(nadia({ nutrition: "calories" }), MON, 28, i => 70 - (i * 0.95) / 7); // perte rapide, partagée jusque-là
  w = E.setConsent(w, { clientId: "nadia", scope: "corps", value: false }, T(addDays(MON, 28), 6));
  w = E.setConsent(w, { clientId: "nadia", scope: "nutrition", value: false }, T(addDays(MON, 28), 6));
  w = E.logMeal(weigh(w, addDays(MON, 28), 4, i => 66 - i * 0.1), { clientId: "nadia", text: "pâtes" }, T(addDays(MON, 29), 13));
  const back = T(addDays(MON, 32), 9);
  for (const scope of /** @type {const} */ (["corps", "nutrition"])) w = E.setConsent(w, { clientId: "nadia", scope, value: true }, back);
  const seen = (/** @type {World} */ x, /** @type {number} */ d) => (E.coachDaysOf(x, "nadia")[addDays(MON, d)] || {}), msgs = w.messages.length;
  const fixed = E.setPastWeight(w, { clientId: "nadia", date: addDays(MON, 30), kg: 60 }, T(addDays(MON, 33), 9));
  assert.equal(E.daysOf(fixed, "nadia")[addDays(MON, 30)].weight?.kg, 60, "corrigée chez elle");
  assert.equal(seen(fixed, 30).weight, undefined, "toujours privée chez Léa");
  assert.equal(E.hiddenCount(nad(fixed), E.daysOf(fixed, "nadia"), "corps"), 4);
  assert.equal(fixed.messages.length, msgs, "« Nadia a corrigé sa pesée du … » ne part pas pour une pesée privée");
  const meal = E.logPastMeal(w, { clientId: "nadia", date: addDays(MON, 31), text: "une pizza" }, T(addDays(MON, 33), 9));
  assert.deepEqual([E.daysOf(meal, "nadia")[addDays(MON, 31)].meals?.length, seen(meal, 31).meals], [1, undefined]);
  // Partagée avant de couper : corrigée après, elle se voit toujours, et le coach est averti si son alerte change.
  const shared = E.setPastWeight(w, { clientId: "nadia", date: addDays(MON, 27), kg: 69 }, T(addDays(MON, 33), 9));
  assert.equal(seen(shared, 27).weight?.kg, 69);
  // Le jour même : l'heure décide, ce qui est noté après avoir repartagé se voit.
  assert.equal(seen(E.logWeight(w, { clientId: "nadia", kg: 65 }, T(addDays(MON, 32), 20)), 32).weight?.kg, 65);
});

test("C09 et « Hier » : une pesée corrigée ne fait jamais naître deux propositions de calories", () => {
  // Deux bilans pas encore validés ; la pesée qui cachait le plateau est corrigée : une seule proposition, celle du dernier.
  let w = plateau({}, i => (i === 20 ? 66.5 : 70));
  w = E.syncWorld(weeksOf(weigh(w, DUE, 7, () => 70), 1, {}, DUE), T(addDays(DUE, 7), 9));
  const pending = () => w.checkins.filter(c => c.clientId === "nadia" && c.status === "a_valider").length;
  assert.ok(pending() >= 2);
  const x = E.setPastWeight(w, { clientId: "nadia", date: addDays(DUE, 1), kg: 70.1 }, T(addDays(DUE, 7), 10));
  assert.ok(decs(x, "calories").length <= 1, JSON.stringify(decs(x, "calories").map(d => d.id)));
});

test("VE-10 couper le partage : la proposition qui cite le poids tombe, le bilan validé et les reçus se taisent, et rien n'est effacé", () => {
  let w = plateau();
  const [cal] = decs(w, "calories");
  assert.ok(cal && /kg → .*kg/.test(cal.why), "une proposition qui cite le poids");
  const yes = E.approveDecision(w, { decisionId: cal.id }, T(DUE, 10));
  const chk = yes.checkins.filter(k => k.clientId === "nadia").pop();
  assert.ok(chk);
  const done = E.validateCheckin(yes, { checkinId: chk.id }, T(DUE, 11));
  assert.match(JSON.stringify(done.checkins.find(k => k.id === chk.id)), /Poids moyen/);
  // Coupé avant l'accord : la carte part.
  const cut = E.setConsent(w, { clientId: "nadia", scope: "corps", value: false }, T(DUE, 12));
  assert.equal(decs(cut, "calories").length, 0);
  assert.ok(!E.queue(cut, T(DUE, 13)).some(c => /kg/.test(c.why)), "aucune carte ne cite un poids");
  // Coupé après : bilan validé, reçu de la fiche, réponse proposée, sans aucun poids.
  const later = E.setConsent(done, { clientId: "nadia", scope: "corps", value: false }, T(DUE, 12));
  const seen = E.freshCheckin(later, /** @type {any} */ (later.checkins.find(k => k.id === chk.id)), T(DUE, 13));
  assert.doesNotMatch(JSON.stringify([seen.metrics, seen.summary, seen.notes]), /weight|poids|kg \(/i);
  assert.match(seen.summary?.text || "", /3 séances sur 3/, "le reste du bilan est là");
  const receipts = E.receiptsFor(later, "nadia", T(DUE, 13), { by: "coach" }).map(r => r.text).join(" ");
  assert.doesNotMatch(receipts, /\d kg/);
  assert.match(sp(receipts), /La raison reposait sur des données que Nadia ne partage plus\./);
  assert.match(E.receiptsFor(later, "nadia", T(DUE, 13)).map(r => r.text).join(" "), /Ton poids ne bouge plus depuis deux semaines/, "l'élève garde sa raison, dite avec ses mots");
  assert.match(later.decisions.find(d => d.id === cal.id)?.why || "", /kg/, "rien n'est réécrit : repartagé, tout revient");
});

test("VE-10 repas privés : ni « il te reste … kcal » dans les reçus du coach, ni repas de la période privée dans sa tuile", () => {
  let w = nadia({ nutrition: "macros" });
  w = E.updateClient(w, { clientId: "nadia", targets: { kcal: 2200, protein: 110 } }, T(MON, 9, 30));
  w = E.setConsent(w, { clientId: "nadia", scope: "nutrition", value: false }, T(MON, 10));
  for (const h of [12, 13]) w = E.logMeal(w, { clientId: "nadia", label: "Repas", kcal: 600, protein: 30 }, T(MON, h));
  assert.ok(E.receiptsFor(w, "nadia", T(MON, 14)).some(r => r.decision.kind === "journee_recalculee"));
  assert.ok(!E.receiptsFor(w, "nadia", T(MON, 14), { by: "coach" }).some(r => r.decision.kind === "journee_recalculee"));
  const back = E.logMeal(E.setConsent(w, { clientId: "nadia", scope: "nutrition", value: true }, T(MON, 15)), { clientId: "nadia", label: "Dîner", kcal: 700 }, T(MON, 20));
  const n = E.coachNutrition(back, "nadia", T(MON, 21));
  assert.deepEqual([n?.meals, n?.eaten.kcal], [1, 700], "le dîner seulement");
  assert.equal(E.nutritionFor(back, "nadia", T(MON, 21))?.eaten.kcal, 1900, "l'élève voit tout");
  // La pesée qui sert au calcul n'y est jamais, partagée ou non : la cible, oui.
  const cut = E.setConsent(E.updateClient(E.logWeight(w, { clientId: "nadia", kg: 72.2 }, T(MON, 11)), { clientId: "nadia", targets: null }, T(MON, 11)), { clientId: "nadia", scope: "corps", value: false }, T(MON, 12));
  assert.match(sp(E.nutritionFor(cut, "nadia", T(MON, 21))?.why), /72,2 kg/);
  const seen = E.coachNutrition(cut, "nadia", T(MON, 21));
  assert.ok(seen?.target?.kcal);
  assert.doesNotMatch(JSON.stringify(seen), /72[.,]2|refKg|refDate/);
});

/* ================= VE-07 : grossesse et autres raisons ================= */

test("VE-07 grossesse (oui, ou je ne sais pas) : la proposition en attente tombe, aucune ne revient, aucune cible en déficit, le coach lit pourquoi", () => {
  const w = plateau();
  assert.equal(decs(w, "calories").length, 1);
  for (const unsure of [[], ["grossesse"]]) {
    let x = E.answerHealth(w, { clientId: "nadia", answers: { ...NOHEALTH, grossesse: true }, unsure }, T(DUE, 12));
    assert.equal(decs(x, "calories").length, 0, "elle tombe avec la réponse");
    x = E.syncWorld(weeksOf(weigh(x, DUE, 14, () => 70.2), 2, {}, DUE), T(addDays(DUE, 14), 9));
    assert.equal(decs(x, "calories").length, 0, "deux semaines plus tard non plus");
    const chk = x.checkins.filter(k => k.clientId === "nadia").pop();
    assert.match(sp(chk?.care), unsure.length ? /^Nadia a répondu « je ne sais pas » à « grossesse/ : /^Nadia a répondu « oui » à « grossesse/);
    assert.doesNotMatch(JSON.stringify([chk?.notes, chk?.summary]), /grossesse|enceinte/i, "jamais dans ce qui peut partir à l'IA");
    const n = E.nutritionFor(x, "nadia", T(addDays(DUE, 14), 9));
    assert.equal(n?.target, null, "aucune cible calculée");
    assert.match(sp(n?.why), unsure.length ? /je ne sais pas/ : /Mange à ta faim ; ta sage-femme ou ton médecin/);
    assert.match(sp(n?.coachNote), /ne propose aucune baisse de calories/);
  }
});

test("VE-07 cible du coach d'avant la grossesse : sous ses besoins, elle n'est plus montrée (et le coach le lit) ; au-dessus, si", () => {
  let w = weigh(nadia(), MON, 3, () => 70);
  w = E.updateClient(w, { clientId: "nadia", targets: { kcal: 1500, protein: 100 } }, T(MON, 10));
  w = E.answerHealth(w, { clientId: "nadia", answers: { ...NOHEALTH, grossesse: true } }, T(MON, 11));
  const n = E.nutritionFor(w, "nadia", T(addDays(MON, 2), 9));
  assert.deepEqual([n?.target, n?.held], [null, 1500]);
  assert.match(sp(n?.coachNote), /Ta cible de 1 500 kcal n'est pas montrée dans son app/);
  const ok = E.updateClient(w, { clientId: "nadia", targets: { kcal: 2400, protein: 100 } }, T(MON, 12));
  assert.equal(E.nutritionFor(ok, "nadia", T(addDays(MON, 2), 9))?.target?.kcal, 2400);
  // La réponse redevient « non » : la cible du coach revient.
  const no = E.answerHealth(w, { clientId: "nadia", answers: NOHEALTH }, T(MON, 13));
  assert.equal(E.nutritionFor(no, "nadia", T(addDays(MON, 2), 9))?.target?.kcal, 1500);
  // Perte trop rapide que personne ne voit (poids pas partagé) : pareil, et le coach lit une phrase sans rien du poids.
  let f = E.updateClient(weigh(nadia(), MON, 28, i => 70 - (i * 0.95) / 7), { clientId: "nadia", targets: { kcal: 1500, protein: 100 } }, T(MON, 10));
  assert.equal(E.nutritionFor(f, "nadia", T(addDays(MON, 27), 9))?.target?.kcal, 1500, "le coach voit le poids : il décide");
  f = E.setConsent(f, { clientId: "nadia", scope: "corps", value: false }, T(addDays(MON, 27), 9));
  const g = E.nutritionFor(f, "nadia", T(addDays(MON, 27), 10));
  assert.deepEqual([g?.held, g?.target?.rest], [1500, true]);
  assert.doesNotMatch(sp(g?.coachNote), /poids|\d kg/);
});

test("VE-07 dit autrement : un message, un bilan ou l'assistant suffisent ; « Ce n'est pas ça » et le questionnaire font foi ; le privé le reste", () => {
  for (const t of ["Je suis enceinte de 3 mois, je peux courir ?", "J'ai accouché il y a 3 semaines", "je pense être enceinte", "J'allaite encore", "je suis tombée enceinte"]) assert.equal(E.saysPregnant(t), true, t);
  for (const t of ["Je ne suis pas enceinte", "Ma sœur est enceinte de 6 mois", "Et si je suis enceinte ?", "J'ai accouché il y a trois ans", "j'ai une amie enceinte", "J'ai peur de tomber enceinte", "", null]) assert.equal(E.saysPregnant(t), false, String(t));
  const w = plateau();
  const said = E.sendMessage(w, { clientId: "nadia", from: "eleve", kind: "texte", text: "Au fait, je suis enceinte !" }, T(DUE, 12));
  assert.equal(decs(said, "calories").length, 0, "la proposition tombe avec le message");
  assert.equal(E.nutritionFor(said, "nadia", T(DUE, 13))?.target, null);
  assert.match(sp(E.nutritionFor(said, "nadia", T(DUE, 13))?.coachNote), /^Nadia t'a parlé d'une grossesse/);
  assert.equal(E.sendMessage(w, { clientId: "nadia", from: "coach", kind: "texte", text: "Je suis enceinte, je serai absente" }, T(DUE, 12)).clients, w.clients, "un message du coach ne parle pas de l'élève");
  assert.ok(E.nutritionFor(E.clearSaid(said, { clientId: "nadia" }), "nadia", T(DUE, 13))?.target, "« Ce n'est pas ça »");
  assert.ok(E.nutritionFor(E.answerHealth(said, { clientId: "nadia", answers: NOHEALTH }, T(DUE, 14)), "nadia", T(DUE, 15))?.target, "le questionnaire fait foi");
  // Dit à l'assistant : la même prudence, et le coach ne l'apprend pas.
  const priv = E.noteSaid(w, { clientId: "nadia", text: "je suis enceinte", priv: true }, T(DUE, 12));
  const n = E.nutritionFor(priv, "nadia", T(DUE, 13));
  assert.equal(n?.target, null);
  assert.doesNotMatch(sp(n?.coachNote), /grossesse|enceinte|accouch/i);
  // Bilan de la semaine.
  const wk = E.submitCheckin(w, { clientId: "nadia", answers: { energy: 3, hunger: 3, stress: 3, sleep: 3, hard: "je suis enceinte et fatiguée" } }, T(DUE, 12));
  assert.ok(E.pregnancyCare(nad(wk)));
});

test("VE-07 « Mon cycle » : ni date, ni compte des jours pendant une grossesse ; le coach n'en apprend rien par là", () => {
  let w = E.setCycleSettings(nadia(), { clientId: "nadia", enabled: true, regular: true, share: "phase" }, T(MON, 9));
  for (const d of [0, 28, 56]) for (let i = 0; i < 4; i++) w = E.logCycle(w, { clientId: "nadia", flow: "moyen", date: addDays(MON, d + i) }, T(addDays(MON, d + i), 9));
  const now = T(addDays(MON, 90), 9), today = addDays(MON, 90);
  assert.ok(E.cycleInfo(nad(w), E.daysOf(w, "nadia"), today).nextPeriod);
  const p = E.answerHealth(w, { clientId: "nadia", answers: { ...NOHEALTH, grossesse: true } }, now);
  const info = E.cycleInfo(nad(p), E.daysOf(p, "nadia"), today);
  assert.deepEqual([info.paused, info.nextPeriod, info.day, info.lastStart], ["grossesse", undefined, undefined, undefined]);
  assert.doesNotMatch(E.coachCycleView(p, "nadia", now)?.label || "", /Jour \d|grossesse/);
  // Dit seulement à l'assistant : la vue du coach ne change pas (un silence soudain le lui dirait).
  const priv = E.noteSaid(w, { clientId: "nadia", text: "je suis enceinte", priv: true }, now);
  assert.equal(E.cycleInfo(nad(priv), E.daysOf(priv, "nadia"), today).paused, "grossesse");
  assert.deepEqual(E.coachCycleView(priv, "nadia", now), E.coachCycleView(w, "nadia", now));
  const bleed = E.logCycle(p, { clientId: "nadia", flow: "leger" }, now);
  assert.equal(E.cycleInfo(nad(bleed), E.daysOf(bleed, "nadia"), today).bleeding, true, "des saignements : à signaler");
});

test("VE-07 même famille : mineur, poids déjà bas, alimentation, feu vert attendu ; jamais de déficit ni de baisse proposée", () => {
  const deficit = (/** @type {World} */ w, /** @type {string} */ day) => { const t = E.nutritionFor(w, "nadia", T(day, 9))?.target; return t && !t.byCoach && !t.rest ? t.kcal : null; };
  const base = plateau();
  assert.ok(deficit(base, DUE), "sans raison : la cible de perte de poids");
  // Moins de 18 ans, ou tout juste (l'année de naissance seule est connue).
  for (const y of [2009, 2008]) {
    const w = plateau({ birthYear: y });
    assert.equal(decs(w, "calories").length, 0);
    assert.equal(E.nutritionFor(w, "nadia", T(DUE, 9))?.target, null);
  }
  assert.equal(decs(plateau({ birthYear: 2007 }), "calories").length, 1);
  // 1,65 m et 49 kg (IMC 18,0) : entretien, et aucune baisse ; un poids qui oscille autour du seuil ne la rétablit pas.
  const low = plateau({}, i => 49 + (i % 2) * 0.1);
  assert.equal(decs(low, "calories").length, 0);
  const t = E.nutritionFor(low, "nadia", T(DUE, 9))?.target;
  assert.ok(t && t.rest && t.kcal > 1700, JSON.stringify(t));
  // Feu vert d'un médecin attendu (questionnaire, ou signe grave signalé).
  const wait = E.answerHealth(base, { clientId: "nadia", answers: { ...NOHEALTH, malaise: true } }, T(DUE, 12));
  assert.equal(decs(wait, "calories").length, 0);
  assert.ok(E.nutritionFor(wait, "nadia", T(DUE, 13))?.target?.rest);
  const saidTo = (/** @type {World} */ w) => E.careForCoach(nad(w), E.careOf(nad(w), E.daysOf(w, "nadia"), DUE), E.daysOf(w, "nadia"), DUE);
  assert.match(saidTo(wait), /feu vert d'un médecin est attendu/);
  // Poids déjà bas : dit au coach seulement s'il voit ce poids (partage coupé, ou « seulement la suite » : rien).
  assert.match(saidTo(low), /^Le poids de Nadia est déjà bas pour sa taille/);
  const off = E.setConsent(low, { clientId: "nadia", scope: "corps", value: false }, T(MON, 6));
  const again = E.setConsent(off, { clientId: "nadia", scope: "corps", value: true }, T(DUE, 12));
  for (const w of [off, again]) { assert.equal(E.careOf(nad(w), E.daysOf(w, "nadia"), DUE)?.kind, "imc"); assert.match(saidTo(w), /^En ce moment, l'app vise l'entretien pour Nadia/); }
  // Alimentation : une alerte qui en parle, pas une autre ; le feu vert seul ne suffit pas avant trois mois.
  const eat2 = E.reportAlert(base, { clientId: "nadia", kind: "autre", note: "je me fais vomir après les repas", source: "texte" }, T(DUE, 12));
  assert.equal(E.careOf(nad(eat2), E.daysOf(eat2, "nadia"), DUE)?.kind, "alimentaire");
  assert.equal(E.nutritionFor(eat2, "nadia", T(DUE, 13))?.target, null);
  const cleared = E.clearHealth(eat2, { clientId: "nadia", by: "eleve" }, T(addDays(DUE, 5), 9));
  assert.equal(E.careOf(nad(cleared), E.daysOf(cleared, "nadia"), addDays(DUE, 6))?.kind, "alimentaire");
  assert.notEqual(E.careOf(nad(cleared), E.daysOf(cleared, "nadia"), addDays(DUE, 95))?.kind, "alimentaire");
  const leg = E.reportAlert(base, { clientId: "nadia", kind: "autre", note: "mollet rouge et chaud", source: "texte" }, T(DUE, 12));
  assert.equal(E.careOf(nad(leg), E.daysOf(leg, "nadia"), DUE)?.kind, "feu_vert");
});

test("VE-07 « Mon profil » sans coach : la même phrase qu'Aujourd'hui, jamais une cible en déficit promise, ni celle d'un ancien coach", async () => {
  const { formOf, targetLine } = await import("../../src/views/student/solo-profile.js");
  const day = addDays(DUE, 1), now = T(day, 9);
  /** @param {World} w @param {number} [kcal] cible fixée par le coach d'avant */
  const alone = (w, kcal) => {
    const s = /** @type {World} */ (E.soloWorldFrom(kcal ? E.updateClient(w, { clientId: "nadia", targets: { kcal, protein: 100 } }, T(DUE, 10)) : w, "nadia", T(DUE, 11)));
    const me = nad(s), say = (/** @type {any} */ f = {}) => sp(targetLine(s, me, { ...formOf(me), ...f }, now));
    return { s, me, say, why: sp(E.nutritionFor(s, "nadia", now)?.why) };
  };
  const base = plateau(), answer = (/** @type {any} */ h) => E.answerHealth(base, { clientId: "nadia", answers: { ...NOHEALTH, ...h } }, T(DUE, 9));
  // Sans raison : la cible du calcul, ou celle d'avant.
  assert.match(alone(base).say(), /^Ta cible : 1 \d{3} kcal par jour, en moyenne sur la semaine\. Calculée d'après ton poids/);
  assert.match(alone(base, 1400).say(), /^Ta cible reste : 1 400 kcal/);
  const fast = weeksOf(weigh(nadia(), MON, 23, i => 70 - (i * 0.95) / 7), 3), low = plateau({}, () => 49);
  for (const [w, re] of /** @type {[World, RegExp][]} */ ([[answer({ grossesse: true }), /^Grossesse ou accouchement récent/], [low, /L'app ne propose pas de manger moins/], [answer({ malaise: true }), /L'app attend le feu vert d'un médecin/], [fast, /Ton poids baisse vite en ce moment/]])) {
    const free = alone(w), old = alone(w, 1400);
    assert.match(free.say(), re);
    assert.equal(free.say(), free.why, "les mêmes mots qu'Aujourd'hui");
    assert.equal(old.say(), `Ta cible de 1 400 kcal n'est pas affichée en ce moment. ${old.why}`);
    assert.doesNotMatch(old.why, /1 400|undefined/);
    assert.notEqual(E.nutritionFor(old.s, "nadia", now)?.target?.kcal, 1400);
    const t = E.nutritionFor(free.s, "nadia", now)?.target;
    assert.ok(!t || t.rest, "jamais un déficit");
  }
});

test("textes de santé : vocabulaire permis, aucun genre supposé, aucun chiffre de poids", () => {
  const w = plateau();
  const texts = /** @type {string[]} */ ([]), low = plateau({}, () => 49);
  for (const kind of /** @type {const} */ (["grossesse", "alimentaire", "mineur", "imc", "feu_vert", "perte"])) {
    for (const more of [{}, { unsure: true }, { said: true }, { said: true, priv: true }]) for (const x of [w, low]) texts.push(E.careForCoach(nad(x), /** @type {any} */ ({ kind, none: true, holds: true, ...more }), E.daysOf(x, "nadia"), DUE));
  }
  const run = (/** @type {any} */ h) => sp(E.nutritionFor(E.answerHealth(w, { clientId: "nadia", answers: { ...NOHEALTH, ...h } }, T(DUE, 12)), "nadia", T(DUE, 13))?.why);
  texts.push(run({ grossesse: true }), run({ malaise: true }), sp(E.nutritionFor(low, "nadia", T(DUE, 9))?.why));
  assert.match(run({ malaise: true }), /^Ta cible, pour couvrir tes besoins : [\d ]+ kcal par jour, en moyenne sur la semaine\. L'app attend le feu vert d'un médecin/);
  for (const t of texts) {
    assert.deepEqual(checkVocabulary(t).found, [], t);
    assert.doesNotMatch(t, /\b(?:elle|il|IMC|maigre|grosse?)\b|\d kg/i, t);
  }
});

/* ================= VE-09 : la tendance du poids, dite telle quelle ================= */

test("VE-09 « stable » seulement quand il l'est : perte de poids", () => {
  // En hausse, sans repas notés : une question au coach, jamais une baisse.
  for (const perWeek of [0.5, 1]) {
    const w = plateau({}, i => 65 + (perWeek * i) / 7);
    assert.equal(decs(w, "calories").length, 0, `+${perWeek} kg par semaine`);
    const chk = w.checkins.filter(k => k.clientId === "nadia").pop();
    assert.match(sp(chk?.notes?.[0]), /^Poids en hausse depuis 2 semaines \(65[^)]*\)\. Avant de toucher aux calories, demande à Nadia comment se passent ses repas \(aucun repas noté cette semaine\)\.$/);
    assert.doesNotMatch(JSON.stringify(chk), /[Ss]table depuis/);
  }
  // En hausse, repas notés autour de la cible deux semaines de suite : la question a sa réponse.
  let w = weeksOf(weigh(nadia({ targets: undefined }), MON, 21, i => 70 + (0.5 * i) / 7), 3);
  w = E.updateClient(w, { clientId: "nadia", targets: { kcal: 1800, protein: 100 } }, T(MON, 10));
  w = E.syncWorld(eat(w, MON, 21, 1780), T(DUE, 9));
  assert.match(sp(decs(w, "calories")[0]?.why), /^Poids en hausse depuis 2 semaines .* avec des repas notés 7 jours sur 7 autour de la cible \(1 780 kcal en moyenne\)\. Proposition : 1 800 → 1 650 kcal/);
  // Une perte qui a ralenti n'est pas un plateau : une des deux semaines descend encore.
  assert.equal(decs(plateau({}, i => (i < 7 ? 70.5 : 70)), "calories").length, 0);
  assert.equal(decs(plateau(), "calories").length, 1, "un vrai plateau, si");
});

test("VE-09 prise de muscle, force : une baisse se dit « en baisse », avec un peu plus à manger", () => {
  const goal = (/** @type {string} */ type) => ({ goal: { type, label: "Objectif" } });
  const down = plateau(goal("prise_de_muscle"), i => 65 - (0.4 * i) / 7);
  assert.match(sp(decs(down, "calories")[0]?.why), /^Poids en baisse depuis 2 semaines .* : il manque de l'énergie pour prendre du muscle\. Proposition : [\d ]+ → [\d ]+ kcal/);
  assert.equal(decs(down, "calories")[0].title, "+150 kcal par jour");
  assert.match(decs(plateau(goal("prise_de_muscle")), "calories")[0]?.why || "", /^Poids stable depuis 2 semaines/);
  assert.equal(decs(plateau(goal("prise_de_muscle"), i => 65 + (0.2 * i) / 7), "calories").length, 0, "une prise tranquille : rien à changer");
  assert.match(decs(plateau(goal("force"), i => 65 - (0.5 * i) / 7), "calories")[0]?.why || "", /pour tenir les séances/);
  assert.equal(decs(plateau(goal("force")), "calories").length, 0);
  // Prise rapide sans repas notés : la question, pas la baisse.
  const quick = plateau(goal("prise_de_muscle"), i => 65 + (0.8 * i) / 7);
  assert.equal(decs(quick, "calories").length, 0);
  assert.match(quick.checkins[quick.checkins.length - 1].notes?.[0] || "", /^Prise rapide .* comment se passent ses repas/);
});

test("VE-09 une seule pesée fausse ne fait ni alerte, ni moyenne, ni proposition ; deux qui se confirment comptent", () => {
  const w = weigh(nadia(), MON, 30, i => (i === 24 ? 56 : i % 3 === 0 ? 65 : 0));
  const days = E.daysOf(w, "nadia");
  for (let i = 20; i < 30; i++) assert.equal(rapidLoss(days, addDays(MON, i)), null, addDays(MON, i));
  assert.ok(!E.queue(w, T(addDays(MON, 26), 9)).some(c => c.ref && c.ref.kind === "perte"));
  assert.equal(E.lastWeighIn(days, addDays(MON, 24))?.kg, 65, "la cible du jour ne suit pas la faute de frappe");
  assert.equal(soundWeighIns(days, MON, addDays(MON, 29)).some(p => p.kg === 56), false);
  // Après un accouchement, par exemple : le poids change pour de vrai, deux pesées le disent.
  const real = weigh(nadia(), MON, 12, i => (i < 8 ? 75 : 68));
  assert.equal(soundWeighIns(E.daysOf(real, "nadia"), MON, addDays(MON, 11)).filter(p => p.kg === 68).length, 4);
});

test("VE-09 perte trop rapide : vue aussi chez qui se pèse une fois par semaine ; dite à l'élève, seule ou non, une fois par semaine au plus", () => {
  const loss = (/** @type {number} */ i) => 70 * Math.pow(1 - 0.015, i / 7);
  const weekly = weigh(nadia({}, { solo: true }), MON, 36, i => (i % 7 === 0 ? loss(i) : 0));
  const day = addDays(MON, 35);
  assert.ok(rapidLoss(E.daysOf(weekly, "nadia"), day), "une pesée par semaine");
  assert.equal(rapidLoss(E.daysOf(weigh(nadia(), MON, 36, i => 70 - (0.4 * i) / 7), "nadia"), day), null, "0,6 % par semaine : rien");
  for (const w of [weekly, E.setConsent({ ...weekly, coach: demoCoach() }, { clientId: "nadia", scope: "corps", value: false }, T(day, 6))]) {
    const n = E.lossNotice(nad(w), E.daysOf(w, "nadia"), day);
    assert.deepEqual(n, { kind: "vite", quiet: false });
    // Personne d'autre ne le voit : l'app ne vise plus de déficit.
    assert.ok(E.nutritionFor(w, "nadia", T(day, 9))?.target?.rest);
    const ok = E.ackLoss(w, { clientId: "nadia" }, T(day, 10));
    assert.equal(E.lossNotice(nad(ok), E.daysOf(ok, "nadia"), addDays(day, 6))?.quiet ?? true, true);
    const more = weigh(ok, addDays(day, 1), 8, i => loss(36 + i));
    assert.equal(E.lossNotice(nad(more), E.daysOf(more, "nadia"), addDays(day, 7))?.quiet, false, "ça continue : redit une semaine plus tard");
  }
  // Partagé avec le coach : à lui de décider (carte Sécurité, « +150 »), et l'élève le lit quand même.
  const seen = weigh(nadia(), MON, 35, loss);
  assert.ok(E.lossNotice(nad(seen), E.daysOf(seen, "nadia"), addDays(MON, 34)));
  assert.ok(E.queue(seen, T(addDays(MON, 34), 9)).some(c => c.ref && c.ref.kind === "perte"));
  assert.ok(!E.nutritionFor(seen, "nadia", T(addDays(MON, 34), 9))?.target?.rest);
  // Poids déjà bas qui baisse encore, même lentement.
  const low = weigh(nadia(), MON, 21, i => 49 - (0.3 * i) / 7);
  assert.equal(E.lossNotice(nad(low), E.daysOf(low, "nadia"), addDays(MON, 20))?.kind, "bas");
});

/* ================= P2 : pas pesé depuis deux mois ================= */

test("dernière pesée de plus de 60 jours : la cible reste, avec sa date ; au-delà d'un an, elle manque", () => {
  const w = E.logWeight(nadia(), { clientId: "nadia", kg: 74 }, T(MON, 8));
  const at = (/** @type {number} */ n) => E.nutritionFor(w, "nadia", T(addDays(MON, n), 9));
  assert.doesNotMatch(at(60)?.why || "", /dernière pesée/);
  assert.equal(at(61)?.target?.kcal, at(60)?.target?.kcal);
  assert.match(sp(at(61)?.why), /^Cible calculée pour 74 kg \(ta dernière pesée, le 2 nov\.\) et ton objectif : /);
  assert.equal(at(366)?.target, null);
  assert.deepEqual(at(366)?.missing, ["poids"]);
});

/* ================= C09 : une proposition ne survit pas à ses raisons ================= */

test("C09 calories : retirée quand le poids bouge, ne bloque plus la bonne, et l'approuver trop tard ne change rien", () => {
  const w = plateau();
  const [old] = decs(w, "calories");
  assert.equal(old.title, "−150 kcal par jour");
  // Elle attend ; l'élève se met à perdre 1,4 kg par semaine.
  let x = w;
  for (let i = 0; i < 21; i++) x = E.logWeight(E.syncWorld(x, T(addDays(DUE, i), 7)), { clientId: "nadia", kg: Math.round((70 - 0.2 * (i + 1)) * 10) / 10 }, T(addDays(DUE, i), 7, 30));
  const now = T(addDays(DUE, 21), 9);
  x = E.syncWorld(x, now);
  assert.ok(!x.decisions.some(d => d.id === old.id), "la vieille proposition a disparu");
  assert.match(decs(x, "calories").map(d => `${d.title} ${d.why}`).join(), /^\+150 kcal par jour Perte rapide/);
  // Écran resté ouvert sur l'ancienne.
  const open = { ...x, decisions: [...x.decisions, old] };
  assert.equal(E.approveDecision(open, { decisionId: old.id }, now), open, "rien n'est appliqué, rien n'est écrit à l'élève");
  // Approuvée à temps : comme avant.
  assert.equal(nad(E.approveDecision(w, { decisionId: old.id }, T(DUE, 10))).targets.kcal, old.data.to);
});

test("C09 calories : objectif, suivi ou cible changés, pause du suivi ; toujours vraie si rien ne bouge", () => {
  const w = plateau();
  const t = T(DUE, 12);
  const left = (/** @type {World} */ x) => decs(E.syncWorld(x, t + 60000), "calories").length;
  assert.equal(left(w), 1);
  assert.equal(left(weigh(w, addDays(DUE, 0), 3, () => 70.1)), 1, "le poids reste stable : elle attend encore");
  assert.equal(left(E.updateClient(w, { clientId: "nadia", goal: { type: "force", label: "Force" } }, t)), 0);
  assert.equal(left(E.updateClient(w, { clientId: "nadia", nutrition: "habitudes" }, t)), 0);
  assert.equal(left(E.updateClient(w, { clientId: "nadia", targets: { kcal: 2000, protein: 100 } }, t)), 0);
  assert.equal(left(E.setClientStatus(w, { clientId: "nadia", status: "en_pause" }, t)), 0);
});

/** Trois semaines complètes, faciles, en forme : « +1 série ? ». */
function strong() {
  let w = nadia();
  for (let i = 0; i < 21; i++) {
    const day = addDays(MON, i);
    w = E.saveReadiness(w, { clientId: "nadia", sleep: 3, energy: 3, pain: null }, T(day, 7));
    if ([0, 2, 4].includes(i % 7)) w = train(w, day, { rpe: 6 });
  }
  w = E.syncWorld(w, T(DUE, 9));
  const [d] = decs(w, "volume");
  assert.ok(d, "une proposition de volume");
  return { w, d };
}

test("C09 volume : tombe avec une douleur, une séance manquée, un feu vert attendu, un nouveau programme ; jamais une série sur un exercice parti", () => {
  const { w, d } = strong();
  const t = T(DUE, 12);
  const left = (/** @type {World} */ x, now = t + 60000) => decs(E.syncWorld(x, now), "volume").length;
  assert.equal(left(w), 1);
  const pain = E.saveReadiness(w, { clientId: "nadia", sleep: 3, energy: 3, pain: { zone: "genou", score: 6 } }, t);
  assert.equal(left(pain), 0);
  assert.equal(E.approveDecision(pain, { decisionId: d.id }, t + 1000), pain, "ni appliquée depuis un écran resté ouvert");
  assert.equal(left(E.saveReadiness(w, { clientId: "nadia", sleep: 3, energy: 3, pain: { zone: "genou", score: 2 } }, t)), 1, "sous le seuil : elle reste");
  assert.equal(left(w, T(addDays(DUE, 1), 9)), 0, "séance du lundi pas faite");
  assert.equal(left(E.answerHealth(w, { clientId: "nadia", answers: { ...NOHEALTH, malaise: true } }, t)), 0);
  assert.equal(left(E.answerHealth(w, { clientId: "nadia", answers: { ...NOHEALTH, grossesse: true } }, t)), 0);
  const other = E.assignProgram(w, { templateId: "tpl-haut-bas", clientIds: ["nadia"] }, t);
  assert.equal(left(other), 0);
  // L'effet lui-même : seulement les exercices encore là, au même nombre de séries ; sinon ni changement ni message.
  assert.equal(applyEffects(other, d, t), other);
  const p = /** @type {any} */ (E.programFor(w, "nadia")), gone = d.data.items[0].itemId;
  const less = E.updateProgram(w, { program: { ...p, sessions: p.sessions.map((/** @type {any} */ s) => ({ ...s, blocks: s.blocks.map((/** @type {any} */ b) => ({ ...b, items: b.items.filter((/** @type {any} */ i) => i.id !== gone) })) })) } }, t);
  const y = applyEffects(less, d, t);
  assert.doesNotMatch(y.messages[y.messages.length - 1].text || "", new RegExp(String(d.data.items[0].name), "i"));
  // Approuvée à temps : comme avant.
  const ok = E.approveDecision(w, { decisionId: d.id }, t);
  assert.match(ok.messages[ok.messages.length - 1].text || "", /une série de plus sur/);
});

test("C09 semaine allégée : tombe si l'élève vient déjà de s'arrêter ; restée sans réponse, elle n'a rien allégé", () => {
  const rules = { deload: { mode: "toutes", every: 3 } };
  let w = nadia();
  w = E.setCoachRules(w, { rules }, T(MON, 9));
  w = E.syncWorld(weeksOf(w, 3), T(DUE, 9));
  const [d] = decs(w, "semaine_allegee");
  assert.ok(d, JSON.stringify(w.decisions.map(x => x.kind)));
  assert.match(d.why, /^3 semaines d'entraînement sans coupure/);
  assert.equal(E.approveDecision(w, { decisionId: d.id }, T(DUE, 10)).decisions.find(x => x.id === d.id)?.status, "approuvee");
  let sick = w;
  for (let i = 0; i < 4; i++) sick = E.setSick(sick, { clientId: "nadia", sick: true }, T(addDays(DUE, i), 8));
  assert.equal(decs(E.syncWorld(sick, T(addDays(DUE, 4), 9)), "semaine_allegee").length, 0, "quatre jours malade : déjà reposée");
});

/* ================= VE-13 : un seul compte ================= */

test("VE-13 séances arrêtées avant la fin : comptées partout pareil, et dites", () => {
  const w = E.syncWorld(weeksOf(nadia({ nutrition: "habitudes" }), 3, { stop: true }), T(DUE, 9));
  const days = E.daysOf(w, "nadia"), p = E.programFor(w, "nadia");
  assert.deepEqual(E.weeklyAdherence(nad(w), p, days, 4, DUE).map(a => a.done), [3, 3, 3, 0]);
  const chk = /** @type {any} */ (w.checkins.filter(k => k.clientId === "nadia").pop());
  assert.deepEqual([chk.metrics.done, chk.metrics.planned, chk.metrics.adherence, chk.metrics.stopped, chk.metrics.missed.length], [3, 3, 1, 3, 0]);
  assert.match(chk.summary.text, /^Nadia : 3 séances sur 3, toutes arrêtées avant la fin\./);
  assert.equal(E.sessionsCounted(days, addDays(DUE, -7), addDays(DUE, -1), DUE), chk.metrics.done, "le compte de l'élève");
  assert.ok(E.queue(w, T(DUE, 9)).every(c => !/0 (?:sur|séance)/.test(c.why)));
  // Une séance commencée sans aucune série ne compte nulle part.
  const empty = E.abandonSession(E.startSession(nadia(), { clientId: "nadia" }, T(MON, 18)), { clientId: "nadia" }, T(MON, 18, 5));
  assert.equal(E.metrics(nad(empty), E.daysOf(empty, "nadia"), MON, MON, { program: E.programFor(empty, "nadia"), today: addDays(MON, 1) }).done, 0);
});

test("VE-13 « sans coupure » : les semaines vraiment faites, pas celles du calendrier", () => {
  const rules = { deload: { mode: "toutes", every: 4 } };
  const start = () => E.setCoachRules(nadia(), { rules }, T(MON, 9));
  // Une semaine faite, trois d'absence : le corps s'est déjà reposé.
  const away = E.syncWorld(weeksOf(start(), 1), T(addDays(MON, 28), 9));
  assert.equal(decs(away, "semaine_allegee").length, 0);
  assert.equal(trainedWeeks(nad(away), E.programFor(away, "nadia"), E.daysOf(away, "nadia"), addDays(MON, 28), addDays(MON, 28)), 0);
  const full = E.syncWorld(weeksOf(start(), 4), T(addDays(MON, 28), 9));
  assert.match(decs(full, "semaine_allegee")[0]?.why || "", /^4 semaines d'entraînement sans coupure/);
  const none = E.weeklyCheckin(nad(away), E.programFor(away, "nadia"), {}, addDays(MON, 21), /** @type {any} */ (rules), T(addDays(MON, 28), 9));
  assert.doesNotMatch(none.summary.text, /0 séances/, none.summary.text);
});

/* ================= VE-11 : un nombre n'est pas toujours une quantité ================= */

test("VE-11 parseMeal : énergie écrite, heure, prix, poids de quelqu'un, négation, grammes sans unité", () => {
  /** @type {[string, number|null][]} */
  const cases = [
    ["pizza 900 kcal", 900], ["yaourt 90 kcal", 90], ["riz 200 kcal", 200], ["1 yaourt (90 kcal)", 90], ["sandwich 450 calories", 450], ["pizza (1 200 kcal)", 1200],
    ["poulet 300 kcal et riz 250 kcal", 550], ["pizza et coca 900 kcal", 900], ["pizza maison, 900 kcal", 900], ["bobun 650 kcal", 650], ["500 calories", 500],
    ["2 yaourts à 90 kcal", 180], ["200 g de riz 130 kcal pour 100 g", 260], ["pizza 900 kcal 3770 kJ", 900],
    ["pâtes à 20h", 393], ["pâtes à 20 h 30", 393], ["à 12:30 pâtes", 393], ["burger 12 euros", 550], ["burger 8,50 €", 550], ["pizza le 12 décembre", 1040],
    ["je pèse 65 kg et j'ai mangé du riz", 260], ["riz 65 kg", 260], ["raclette pour 4", 1155],
    ["pâtes 500", 785], ["riz 150", 195], ["coca 330", 139], ["12 makis", 540], ["12 bières", 1290], ["100 pizzas", 104000],
    ["pas de pizza ce soir", null], ["je n'ai pas mangé de pâtes", null], ["je ne mange plus de pain", null], ["ni pain ni dessert", null],
    ["burger sans frites", 550], ["pas mangé de pâtes, une pomme", 78], ["salade au lieu de frites", 12], ["pas mal de pâtes", 393], ["-2 pommes", 156],
  ];
  for (const [t, kcal] of cases) assert.equal(parseMeal(t)?.kcal ?? null, kcal, t);
  assert.equal(parseMeal("skyr 150 g 95 kcal 16 g de protéines")?.protein, 16, "les protéines de l'étiquette");
});

test("VE-11 énergie : une question au-delà de 3 000 kcal, une borne dans la commande, et un vieux repas absurde ne fausse plus la semaine", () => {
  assert.equal(mealAsk(2999), null);
  assert.deepEqual([mealAsk(3120)?.keep, mealAsk(936000)?.keep], [true, false]);
  assert.match(sp(mealAsk(936000)?.msg), /^936 000 kcal pour ce repas, vraiment \?/);
  const w = nadia();
  const big = E.logMeal(w, { clientId: "nadia", text: "100 pizzas" }, T(MON, 12));
  const m = /** @type {any} */ (E.daysOf(big, "nadia")[MON].meals)[0];
  assert.deepEqual([m.label, m.kcal], ["100 pizzas", undefined], "les mots restent, pas l'énergie");
  assert.equal(E.logMeal(w, { clientId: "nadia", label: "Repas", kcal: MEAL_MAX + 1 }, T(MON, 12)), w);
  // Repas enregistrés avant la correction.
  const old = { ...w, days: { nadia: { [MON]: { date: MON, sessions: [], meals: [{ id: "a", at: T(MON, 12), label: "pizza 900 kcal", kcal: 936000, protein: 39600, by: "eleve" }] },
    [addDays(MON, 1)]: { date: addDays(MON, 1), sessions: [], meals: [{ id: "b", at: T(MON, 36), label: "Journée", kcal: 1700, protein: 80, by: "eleve" }] } } } };
  const n = E.nutritionFor(/** @type {any} */ (old), "nadia", T(addDays(MON, 2), 9));
  assert.equal(n?.week?.kcalAvg, 1300);
  assert.equal(E.metrics(nad(/** @type {any} */ (old)), E.daysOf(/** @type {any} */ (old), "nadia"), MON, addDays(MON, 6), { viewer: "coach" }).kcalAvg, 1300);
  // Un très gros repas bien décrit compte tel quel ; une estimation de l'IA aussi.
  assert.equal(mealNums(/** @type {any} */ ({ label: "3 pizzas", kcal: 3120, protein: 132, by: "eleve" })).kcal, 3120);
  assert.equal(mealNums(/** @type {any} */ ({ label: "Raclette", kcal: 3500, by: "ia" })).kcal, 3500);
});

test("VE-11 sommeil et unités : « 80 » demande, « 66 kg » et « 7h30 » se lisent", () => {
  assert.deepEqual([sleepCheck(7.5), sleepCheck(0), sleepCheck(12)], [null, null, null]);
  assert.deepEqual([sleepCheck(80)?.fix, sleepCheck(75)?.fix, sleepCheck(730)?.fix, sleepCheck(14)?.keep, sleepCheck(17)?.keep], [8, 7.5, 7.5, true, false]);
  assert.deepEqual([parseTyped("66 kg", "kg"), parseTyped("66,5kg", "kg"), parseTyped("7h30", "h"), parseTyped("7:15", "h"), parseTyped("8 h", "h"), parseTyped("12 rép.", "rép."), parseTyped("1/2", "")], [66, 66.5, 7.5, 7.25, 8, 12, 0.5]);
  assert.ok(Number.isNaN(parseTyped("beaucoup", "kg")) && Number.isNaN(parseTyped("70 kg 500", "kg")));
});

test("VE-11 dictée : les mêmes questions que les écrans, une ligne à la fois", async () => {
  const { doubtOf, stillUnread } = await import("../../src/views/student/dictation-doubt.js");
  const w = E.logWeight(nadia(), { clientId: "nadia", kg: 65 }, T(MON, 8));
  const date = addDays(MON, 1);
  const o = { w, clientId: "nadia", ctx: /** @type {any} */ ({ date, session: { name: "A", items: [{ id: "i1", name: "Squat goblet", exerciseId: "squat-goblet", reps: [8, 12], kg: 12 }] } }), numbers: true };
  const ask = (/** @type {any} */ a, more = {}) => sp(doubtOf(a, { ...o, ...more })?.ask);
  assert.match(ask({ type: "poids", kg: 56 }), /^56 kg, vraiment \? Ta dernière pesée : 65 kg\. Coche si c'est bien ça\.$/);
  assert.match(sp(doubtOf({ type: "poids", kg: 56 }, o)?.yes), /Tu as dit oui\.$/);
  assert.equal(ask({ type: "poids", kg: 64.6 }), "");
  // « Hier je pesais 65 » : comparée aux jours autour, pas à la pesée fausse d'hier qu'elle corrige.
  const wrong = E.logWeight(w, { clientId: "nadia", kg: 58 }, T(date, 8)), late = { ...o, w: wrong, ctx: /** @type {any} */ ({ date: addDays(date, 1) }) };
  assert.equal(doubtOf({ type: "poids", kg: 65, day: { date } }, late), null);
  assert.match(sp(doubtOf({ type: "poids", kg: 65 }, late)?.ask), /Ta dernière pesée : 58 kg/);
  assert.match(ask({ type: "serie", itemId: "i1", exerciseId: "squat-goblet", sets: 3, reps: 10, kg: 200 }), /^200 kg.*vraiment \? Il était prévu/);
  assert.match(ask({ type: "serie", itemId: "i1", exerciseId: "squat-goblet", sets: 3, reps: 100, kg: 12 }), /^100 répétitions, vraiment \? Il en était prévu 12\./);
  assert.equal(ask({ type: "serie", itemId: "i1", exerciseId: "squat-goblet", sets: 3, reps: 10, kg: 14 }), "");
  // Pas au programme du jour : le repère est la dernière fois, et la question ne dit pas « prévu ».
  const did = E.logFreeSet(w, { clientId: "nadia", date: MON, name: "Gainage planche", exerciseId: "gainage-planche", sets: [{ sec: 45 }] }, T(MON, 9)), later = { ...o, w: did };
  assert.match(sp(doubtOf({ type: "serie", exerciseId: "gainage-planche", exercise: "Gainage planche", sets: 1, sec: 1200 }, later)?.ask), /^20 min, vraiment \? La dernière fois, c'était 45 s\. Coche si c'est bien ça\.$/);
  // Un sport, une sortie : dix minutes d'échauffement mardi, une heure et demie dimanche. Rien d'étonnant avant quatre heures.
  const rode = E.logFreeSet(w, { clientId: "nadia", date: MON, name: "Vélo", exerciseId: "velo", sets: [{ sec: 582 }] }, T(MON, 9)), out = { ...o, w: rode };
  for (const sec of [1800, 5400, 14400]) assert.equal(doubtOf({ type: "serie", exerciseId: "velo", exercise: "Vélo", sets: 1, sec }, out), null, `vélo, ${sec} s`);
  assert.equal(doubtOf({ type: "serie", exercise: "Foot", sets: 1, sec: 5400 }, out), null, "un match dure plus d'une heure");
  assert.match(sp(doubtOf({ type: "serie", exerciseId: "velo", exercise: "Vélo", sets: 1, sec: 18000 }, out)?.ask), /^5 h, vraiment \? Coche si c'est bien ça\.$/);
  assert.match(ask({ type: "repas", label: "10 pizzas" }), /^10 400 kcal pour ce repas, vraiment \?.* il est noté sans les calories\.$/);
  assert.equal(sp(doubtOf({ type: "repas", label: "10 pizzas" }, o)?.yes), "Il sera noté sans les calories.");
  const lost = [{ why: "calories hors limites (0 à 5 000)" }, { why: "poids hors limites" }];
  assert.deepEqual(stillUnread(lost, [{ type: "repas", label: "10 pizzas" }], o).map(r => r.why), ["poids hors limites"], "la ligne du repas en parle déjà");
  assert.equal(stillUnread(lost, [{ type: "repas", label: "une pizza" }], o), lost);
  assert.match(ask({ type: "repas", label: "3 pizzas" }), /^3 120 kcal pour ce repas, vraiment \?.* Coche si c'est bien ça\.$/);
  assert.equal(ask({ type: "repas", label: "10 pizzas" }, { numbers: false }), "", "sans chiffres à l'écran : pas de question de calories");
  assert.match(ask({ type: "forme", sleepH: 14 }), /^14 h de sommeil, vraiment \? Coche si c'est bien ça\.$/);
});

/* ================= Démo ================= */

test("démo : la proposition d'Antoine tient tant qu'elle est vraie, et aucun élève ne montre un poids non partagé", () => {
  const now = T("2026-12-20", 10);
  const w = simulate({ now });
  const cal = w.decisions.find(d => d.clientId === "antoine" && d.kind === "calories" && d.status === "proposee");
  assert.ok(cal && E.stillTrue(w, cal, now));
  for (const c of w.clients.filter(x => x.consent.corps === false)) {
    assert.ok(E.queue(w, now, { all: true }).filter(q => q.clientId === c.id).every(q => !/poids|\d kg →/i.test(q.why)), c.id);
  }
});
