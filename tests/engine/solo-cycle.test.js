// @ts-check
// Mode solo (aucun coach : aucun texte ne parle d'un coach), confidentialité du cycle, clearCycleDays.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { tsAt, addDays } from "../../src/lib/dates.js";
import { getTemplate } from "../../src/domain/templates.js";

/** @typedef {import("../../src/lib/types.js").World} World */

const TZ = "Europe/Paris";
const START = "2026-10-05";
/** @param {string} key @param {number} h @param {number} [m] */
const T = (key, h, m = 0) => tsAt(key, h, m, TZ);

/** Toutes les chaînes d'une valeur (profondeur quelconque). @param {unknown} v @param {string[]} [out] */
function strings(v, out = []) {
  if (typeof v === "string") out.push(v);
  else if (Array.isArray(v)) for (const x of v) strings(x, out);
  else if (v && typeof v === "object") for (const x of Object.values(v)) strings(x, out);
  return out;
}
/** @param {unknown} v @param {string} where */
function noCoach(v, where) {
  const bad = strings(v).filter(s => /coach/i.test(s));
  assert.deepEqual(bad, [], `${where} : un texte parle d'un coach`);
}

/** Monde solo : une élève, sans coach. @returns {World} */
function soloWorld() {
  /** @type {World} */
  let w = { v: 1, ns: "solo", createdAt: T(START, 9), coach: null, clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.addClient(w, { firstName: "Alex", level: "complet", goal: { type: "perte_de_poids", label: "Perdre 4 kg" }, timezone: TZ, id: "moi", heightCm: 168, sex: "F", birthYear: 1990 }, T(START, 9));
  const c = w.clients[0];
  w = E.acceptInvite(w, { code: c.invite.code }, T(START, 9, 1));
  assert.equal(w.me.clientId, "moi");
  return w;
}

test("mode solo : assignProgram, todayFor, nextTarget, nutritionFor et syncWorld ne parlent jamais d'un coach", () => {
  let w = soloWorld();
  // Avant le programme.
  const before = E.todayFor(w, "moi", T(START, 10));
  noCoach(before, "todayFor sans programme");
  assert.match(String(before && before.agenda.today.why), /choisis-en un dans Séances/);
  assert.match(E.canStartSession(w, "moi", T(START, 10)).why, /choisis-en un dans Séances/);
  w = E.assignProgram(w, { templateId: "tpl-fullbody-debutant", clientIds: ["moi"] }, T(START, 10));
  const msg = w.messages[w.messages.length - 1];
  assert.match(msg.text || "", /^Ton programme : .+\. Il commence à ta prochaine séance\.$/);
  // Suivi chiffré au gramme près (mode « macros ») : la journée se recalcule à chaque repas.
  w = E.updateClient(w, { clientId: "moi", nutrition: "macros" }, T(START, 10, 1));
  assert.equal(E.clientOf(w, "moi")?.nutrition, "macros");
  // Six semaines vécues : séances (une douleur au genou en cours de route), poids, repas, synchronisations.
  let kg = 72, painDone = false;
  for (let d = 0; d < 42; d++) {
    const key = addDays(START, d);
    w = E.syncWorld(w, T(key, 4, 5));
    kg -= 0.05;
    w = E.logWeight(w, { clientId: "moi", kg: Math.round(kg * 10) / 10 }, T(key, 7, 30));
    const plan = E.todayFor(w, "moi", T(key, 8));
    noCoach(plan, `todayFor ${key}`);
    if (plan && plan.kind === "seance" && d % 9 !== 4) {
      w = E.saveReadiness(w, { clientId: "moi", sleep: 3, energy: d % 5 === 0 ? 1 : 3 }, T(key, 17, 50));
      w = E.startSession(w, { clientId: "moi" }, T(key, 18));
      const p = E.todayFor(w, "moi", T(key, 18, 1));
      let t = T(key, 18, 2);
      for (const it of p ? p.items : []) {
        for (const s of it.sets) {
          t += 90000;
          /** @type {any} */
          const a = { clientId: "moi", itemId: it.itemId, feel: "facile" };
          if (it.unit === "sec") a.sec = s.sec || 30; else if (it.unit === "m") a.m = s.m || 200; else a.reps = s.reps || 10;
          if (typeof s.kg === "number" && s.kg > 0) a.kg = s.kg;
          w = E.logSet(w, a, t);
        }
        if (d >= 14 && !painDone && p && it === p.items[3]) { w = E.reportPain(w, { clientId: "moi", zone: "genou", score: 6, note: "Ça tire." }, t + 1000); painDone = true; }
      }
      w = E.finishSession(w, { clientId: "moi", rpe: 7, note: "Bonne séance." }, t + 60000);
    }
    w = E.logMeal(w, { clientId: "moi", text: "omelette 3 œufs et pain complet" }, T(key, 12, 30));
    w = E.logMeal(w, { clientId: "moi", text: "poulet riz brocolis" }, T(key, 19, 45));
  }
  // Le programme modifié par l'élève elle-même.
  const prog = E.programFor(w, "moi");
  assert.ok(prog);
  w = E.updateProgram(w, { program: { ...prog, name: `${prog.name} (perso)` } }, T(addDays(START, 42), 9));
  assert.equal(w.messages[w.messages.length - 1].text, "Ton programme a été mis à jour.");
  // Propositions éventuelles validées par l'élève.
  for (const d of w.decisions.filter(x => x.status === "proposee")) w = E.approveDecision(w, { decisionId: d.id }, T(addDays(START, 42), 10));
  noCoach(w, "monde solo après 6 semaines");
  assert.ok(w.decisions.length > 10, "des décisions ont été prises");
  assert.ok(w.decisions.some(d => d.kind === "exercice_remplace"), "douleur → exercice remplacé");
  // Fonctions sans monde : textes neutres par défaut.
  const ex = getTemplate("tpl-fullbody-debutant").sessions[0].blocks[1].items[0];
  noCoach(E.nextTarget([], { ...ex, kg: 20 }, E.DEFAULT_RULES), "nextTarget (première fois)");
  assert.match(E.nextTarget([], { ...ex, kg: 20 }, E.DEFAULT_RULES).why, /^Charge prévue : 20 kg\.$/);
  noCoach(E.nextTarget([], { id: "x", exerciseId: "velo", m: 3000 }, E.DEFAULT_RULES), "nextTarget (distance)");
  const me = { ...w.clients[0], targets: { kcal: 1900, protein: 110 } };
  const nu = E.nutritionFor(me, w.days.moi, addDays(START, 41), { program: prog });
  noCoach(nu, "nutritionFor");
  assert.equal(nu?.why, "Ta cible : 1\u202f900 kcal et 110 g de protéines par jour.");
  const calc = E.nutritionFor(w, "moi", T(addDays(START, 41), 9));
  noCoach(calc, "nutritionFor (calculée)");
  assert.match(calc?.why || "", /^Cible calculée pour \d+,?\d* kg et ton objectif : /);
});

test("mode coach : les mêmes textes nomment le coach", () => {
  let w = soloWorld();
  w = { ...w, ns: "demo", coach: { id: "coach_x", firstName: "Léa", lastName: "Martin", color: "#6D5BFF", rules: { ...E.DEFAULT_RULES } } };
  w = E.assignProgram(w, { templateId: "tpl-fullbody-debutant", clientIds: ["moi"] }, T(START, 10));
  assert.match(w.messages[w.messages.length - 1].text || "", /^Nouveau programme de Léa : /);
  const ex = getTemplate("tpl-fullbody-debutant").sessions[0].blocks[1].items[0];
  assert.equal(E.nextTarget([], { ...ex, kg: 20 }, E.DEFAULT_RULES, { coachName: "Léa" }).why, "Charge prévue par Léa : 20 kg.");
});

/** Monde avec une élève qui suit son cycle. @param {'rien'|'phase'} share */
function cycleWorld(share) {
  let w = soloWorld();
  w = { ...w, ns: "demo", coach: { id: "coach_x", firstName: "Léa", lastName: "Martin", color: "#6D5BFF", rules: { ...E.DEFAULT_RULES } } };
  w = E.setCycleSettings(w, { clientId: "moi", enabled: true, regular: true, share }, T(START, 9));
  return w;
}

test("cycle partagé en « phase » : le coach voit la phase seulement, jamais le ressenti", () => {
  let w = cycleWorld("phase");
  const day0 = "2026-11-02";
  for (let i = 0; i < 4; i++) w = E.logCycle(w, { clientId: "moi", date: addDays(day0, i), flow: i < 2 ? "moyen" : "leger", feel: 1 }, T(addDays(day0, i), 8));
  w = E.logWeight(w, { clientId: "moi", kg: 70 }, T(addDays(day0, 2), 7));
  const inPeriod = E.coachCycleView(w, "moi", T(addDays(day0, 2), 12));
  assert.deepEqual(inPeriod, { label: "Jour 3 du cycle, règles" });
  w = E.logCycle(w, { clientId: "moi", date: addDays(day0, 11), flow: "aucun", feel: 3 }, T(addDays(day0, 11), 8));
  const later = E.coachCycleView(w, "moi", T(addDays(day0, 11), 12));
  assert.deepEqual(later, { label: "Jour 12 du cycle" });
  for (const v of [inPeriod, later]) assert.doesNotMatch(JSON.stringify(v), /ressenti|difficile|moyen|bon|flux|abondant|ovul|fertil/i);
  // L'élève, elle, garde son ressenti.
  assert.equal(E.cycleInfo(w.clients[0], w.days.moi, addDays(day0, 11)).feel, 3);
  // Partage « rien » : le coach ne voit rien.
  const priv = E.setCycleSettings(w, { clientId: "moi", share: "rien" }, T(addDays(day0, 12), 9));
  assert.equal(E.coachCycleView(priv, "moi", T(addDays(day0, 12), 12)), null);
});

test("clearCycleDays : efface le cycle de chaque journée, garde le reste, même référence si rien à effacer", () => {
  let w = cycleWorld("phase");
  const day0 = "2026-11-02";
  for (let i = 0; i < 3; i++) w = E.logCycle(w, { clientId: "moi", date: addDays(day0, i), flow: "moyen", feel: 2 }, T(addDays(day0, i), 8));
  w = E.logWeight(w, { clientId: "moi", kg: 70.4 }, T(addDays(day0, 1), 7));
  const frozen = deepFreeze(w);
  const n = E.clearCycleDays(frozen, { clientId: "moi" }, T(addDays(day0, 3), 9));
  assert.notEqual(n, frozen);
  const days = n.days.moi;
  assert.ok(Object.values(days).every(d => !("cycle" in d)), "plus aucune saisie de cycle");
  assert.equal(days[addDays(day0, 1)].weight && days[addDays(day0, 1)].weight.kg, 70.4, "le poids du même jour est gardé");
  assert.equal(days[addDays(day0, 0)], undefined, "journée qui ne contenait que le cycle : retirée");
  assert.ok(frozen.days.moi[addDays(day0, 0)].cycle, "entrée intacte");
  assert.equal(E.clearCycleDays(n, { clientId: "moi" }, T(addDays(day0, 3), 9)), n, "rien à effacer : même référence");
  assert.equal(E.clearCycleDays(n, { clientId: "inconnu" }, T(addDays(day0, 3), 9)), n);
  assert.equal(E.clearCycleDays(n, null, T(addDays(day0, 3), 9)), n);
  assert.equal(E.run(frozen, "clearCycleDays", { clientId: "moi" }, T(addDays(day0, 3), 9)).days.moi[addDays(day0, 2)], undefined);
  assert.ok("clearCycleDays" in E.COMMANDS);
});

/** @template T @param {T} o @returns {T} */
function deepFreeze(o) {
  if (o && typeof o === "object" && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); }
  return o;
}
