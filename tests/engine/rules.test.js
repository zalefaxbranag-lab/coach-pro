// @ts-check
// Règles métier du moteur : le coach garde la main, la douleur passe avant la charge, les séances ratées, les planchers.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { tsAt, addDays } from "../../src/lib/dates.js";

/** @typedef {import("../../src/lib/types.js").World} World */

const TZ = "Europe/Paris";
/** @param {string} day @param {number} h @param {number} [m] */
const T = (day, h, m = 0) => tsAt(day, h, m, TZ);

/**
 * Alex, programme « corps entier débutant » le lundi, le mercredi et le vendredi.
 * @param {string} start @param {any} [rules] @param {any} [extra]
 */
function world(start, rules = {}, extra = {}) {
  const t = T(start, 9);
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: t, coach: demoCoach(undefined, undefined, rules), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.addClient(w, { firstName: "Alex", level: "complet", timezone: TZ, id: "alex", templateId: "tpl-fullbody-debutant", ...extra }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  const p = E.programFor(w, "alex");
  assert.ok(p);
  return E.updateProgram(w, { program: { ...p, schedule: { mode: "fixe", days: [1, 3, 5] } } }, t);
}

/** Séance du jour, toutes les séries en haut de la fourchette (15 répétitions, 20 kg au calibrage). @param {World} w @param {string} day */
function strongSession(w, day) {
  const t0 = T(day, 18);
  let n = E.startSession(w, { clientId: "alex" }, t0);
  assert.notEqual(n, w, `séance du ${day}`);
  const plan = E.todayFor(n, "alex", t0 + 60000);
  assert.ok(plan);
  let k = 0;
  for (const it of plan.items) {
    for (const s of it.sets) {
      /** @type {any} */
      const a = { clientId: "alex", itemId: it.itemId, feel: "correct" };
      if (it.unit === "sec") a.sec = s.sec || 30; else if (it.unit === "m") a.m = s.m || 200; else a.reps = 15;
      if (s.kg) a.kg = s.kg; else if (it.target.kind === "calibrage") a.kg = 20;
      n = E.logSet(n, a, t0 + 120000 + 30000 * k++);
    }
  }
  return E.finishSession(n, { clientId: "alex", rpe: 6 }, t0 + 50 * 60000);
}

/** Une semaine complète (lundi, mercredi, vendredi). @param {World} w @param {string} monday */
const strongWeek = (w, monday) => [0, 2, 4].reduce((x, i) => strongSession(x, addDays(monday, i)), w);

/** Charge prévue d'un exercice dans le plan du jour. @param {World} w @param {number} now @param {string} name */
function planned(w, now, name) {
  const it = E.todayFor(w, "alex", now)?.items.find(i => i.name === name);
  assert.ok(it, name);
  return it;
}

test("le coach garde la main : hausse proposée sans progression automatique, appliquée avec", () => {
  const mon = T("2026-12-07", 17);
  // Sans progression automatique : proposée, la charge reste en attendant l'accord.
  let w = strongWeek(world("2026-11-30", { autoProgression: false }), "2026-11-30");
  const hausses = w.decisions.filter(d => d.kind === "hausse_charge");
  assert.ok(hausses.length >= 2);
  for (const d of hausses) {
    assert.equal(d.family, "progression");
    assert.equal(d.status, "proposee");
    assert.equal(d.engine, E.ENGINE_VERSION);
    assert.ok(d.why.length > 10);
  }
  const sq = planned(w, mon, "Squat goblet");
  assert.equal(sq.sets[0].kg, 20);
  assert.equal(sq.target.increase, false);
  assert.match(sq.target.why, /Hausse proposée à Léa/);
  // Le coach approuve : la hausse passe dans le plan.
  const dec = hausses.find(d => d.title.startsWith("Squat goblet"));
  assert.ok(dec);
  w = E.approveDecision(w, { decisionId: dec.id }, T("2026-12-05", 9));
  assert.equal(w.decisions.find(d => d.id === dec.id)?.status, "approuvee");
  assert.equal(planned(w, mon, "Squat goblet").sets[0].kg, 22);
  assert.equal(planned(w, mon, "Squat goblet").target.increase, true);

  // Avec progression automatique : appliquée, et annulable.
  let a = strongWeek(world("2026-11-30", { autoProgression: true }), "2026-11-30");
  const auto = a.decisions.filter(d => d.kind === "hausse_charge");
  assert.ok(auto.length >= 2 && auto.every(d => d.status === "appliquee"));
  assert.equal(planned(a, mon, "Squat goblet").sets[0].kg, 22);
  const sqAuto = auto.find(d => d.title.startsWith("Squat goblet"));
  assert.ok(sqAuto);
  a = E.undoDecision(a, { decisionId: sqAuto.id }, T("2026-12-05", 9));
  assert.equal(a.decisions.find(d => d.id === sqAuto.id)?.status, "annulee");
  assert.equal(planned(a, mon, "Squat goblet").sets[0].kg, 20, "annulée : même charge");
});

test("douleur du jour : séance prudente, exercices de la zone remplacés, jamais de hausse sur la zone", () => {
  const w0 = strongWeek(world("2026-11-30", { autoProgression: true }), "2026-11-30");
  const mon = "2026-12-07";
  // Gêne légère au genou (2/10, sous le seuil de 4) : séance normale, pas de hausse sur les exercices du genou.
  const light = E.saveReadiness(w0, { clientId: "alex", sleep: 3, energy: 3, pain: { zone: "genou", score: 2 } }, T(mon, 8));
  const pl = E.todayFor(light, "alex", T(mon, 9));
  assert.ok(pl);
  assert.equal(pl.mode, "normale");
  assert.match(pl.modeWhy, /Gêne légère au genou/);
  for (const it of pl.items) if (it.zones.includes("genou")) assert.equal(it.target.increase, false, it.name);
  const squat = pl.items.find(i => i.name === "Squat goblet");
  assert.ok(squat && squat.sets[0].kg === 20, "squat : même charge");
  assert.match(squat.target.why, /Douleur au genou aujourd'hui : pas de hausse/);
  assert.ok(pl.items.some(i => !i.zones.includes("genou") && i.target.increase), "la hausse reste ailleurs");

  // Douleur à 6/10 : séance prudente, le genou n'est plus sollicité.
  const hurt = E.saveReadiness(w0, { clientId: "alex", sleep: 3, energy: 3, pain: { zone: "genou", score: 6 } }, T(mon, 8));
  const pp = E.todayFor(hurt, "alex", T(mon, 9));
  assert.ok(pp);
  assert.equal(pp.mode, "prudente");
  assert.ok(pp.substitutions.length + pp.removed.length > 0);
  for (const it of pp.items) {
    assert.ok(!it.zones.includes("genou"), `${it.name} sollicite encore le genou`);
    assert.equal(it.target.increase && it.zones.includes("genou"), false);
  }
  for (const s of pp.substitutions) assert.match(s.why, /Douleur au genou/);
  // Une série de moins que d'habitude sur les exercices gardés.
  const normal = E.todayFor(w0, "alex", T(mon, 9));
  const tir = (/** @type {any} */ p) => p.items.find((/** @type {any} */ i) => i.name === "Tirage horizontal");
  assert.equal(tir(pp).sets.length, tir(normal).sets.length - 1);
  // En séance : signaler la douleur remplace l'exercice et met la carte Sécurité en tête.
  let live = E.startSession(w0, { clientId: "alex" }, T(mon, 18));
  live = E.reportPain(live, { clientId: "alex", zone: "genou", score: 6 }, T(mon, 18, 10));
  const q = E.queue(live, T(mon, 18, 11));
  assert.equal(q[0].type, "securite");
  assert.equal(q[0].ref && q[0].ref.zone, "genou");
});

test("séance ratée : décalée par une décision logistique appliquée, annulable", () => {
  let w = strongSession(world("2026-11-30"), "2026-11-30");
  // Mercredi 2 : rien. Jeudi matin, la synchronisation décale la séance B.
  w = E.syncWorld(w, T("2026-12-03", 8));
  const dec = w.decisions.find(d => d.kind === "seance_decalee");
  assert.ok(dec);
  assert.equal(dec.family, "logistique");
  assert.equal(dec.status, "appliquee");
  assert.equal(dec.why, "Pas faite mercredi : la séance B passe à vendredi.", "sans jugement (EQ-18)");
  const fri = T("2026-12-04", 9);
  const today = E.agendaFor(w, "alex", fri)?.today;
  assert.equal(today?.name, "Séance B");
  assert.equal(today?.why, "Pas faite mercredi : la séance B passe à aujourd'hui.");
  // Le coach annule : la séance est sautée, la rotation reprend (C vendredi).
  const u = E.undoDecision(w, { decisionId: dec.id }, T("2026-12-03", 9));
  assert.equal(u.decisions.find(d => d.id === dec.id)?.status, "annulee");
  assert.equal(E.agendaFor(u, "alex", fri)?.today.name, "Séance C");
  assert.equal(E.syncWorld(u, T("2026-12-03", 10)).decisions.filter(d => d.kind === "seance_decalee" && d.status === "appliquee").length, 0, "pas recréée");
});

test("planchers : jamais sous le métabolisme de base ; perte rapide → ralentir, proposé au coach", () => {
  let w = world("2026-11-02", {}, { goal: { type: "perte_de_poids" }, heightCm: 165, birthYear: 1985, sex: "F", nutrition: "calories" });
  w = E.logWeight(w, { clientId: "alex", kg: 70 }, T("2026-11-02", 8));
  const c = E.clientOf(w, "alex");
  assert.ok(c);
  const low = /** @type {any} */ ({ ...c, nutrition: { kcal: 700, protein: 100 } });
  const n = E.nutritionFor(low, E.daysOf(w, "alex"), "2026-11-02", { program: E.programFor(w, "alex") });
  assert.ok(n.floorKcal >= 1000 && n.kcal === n.floorKcal, `${n.kcal} / ${n.floorKcal}`);
  assert.match(n.why, /^Cible relevée à 1\u202f\d{3} kcal : c'est le plancher/);

  // Cinq semaines à −1,5 % par semaine : alerte Sécurité et proposition de stratégie (+150 kcal), jamais appliquée seule.
  for (let i = 1; i < 35; i++) {
    const kg = Math.round(70 * Math.pow(1 - 0.015, i / 7) * 10) / 10;
    w = E.logWeight(w, { clientId: "alex", kg }, T(addDays("2026-11-02", i), 7, 30));
  }
  const rl = E.rapidLoss(E.daysOf(w, "alex"), "2026-12-06");
  assert.ok(rl && rl.rate > 0.01, JSON.stringify(rl));
  const now = T("2026-12-07", 10);
  w = E.syncWorld(w, now);
  const cal = w.decisions.filter(d => d.kind === "calories");
  assert.equal(cal.length, 1);
  assert.equal(cal[0].family, "strategie");
  assert.equal(cal[0].status, "proposee");
  assert.match(cal[0].why, /^Perte rapide : −1,5 % par semaine sur 3 semaines/);
  assert.ok(cal[0].data.to >= cal[0].data.floorKcal);
  const q = E.queue(w, now);
  assert.equal(q[0].type, "securite");
  assert.match(q[0].title, /perd du poids vite/);
  assert.ok(q.some(x => x.type === "decision" && x.ref && /** @type {any} */ (x.ref).decisionId === cal[0].id));
  // Le coach approuve : l'objectif change, l'élève est prévenue.
  const ok = E.approveDecision(w, { decisionId: cal[0].id }, now + 60000);
  assert.equal(E.clientOf(ok, "alex")?.targets?.kcal, cal[0].data.to);
  assert.equal(E.clientOf(ok, "alex")?.nutrition, "calories", "le mode reste celui choisi par le coach");
  assert.ok(ok.messages.some(m => m.from === "app" && /Nouvel objectif validé par Léa/.test(m.text || "")));
});

test("malade : repos, sans séance « manquée » comptée dans la reprise express", () => {
  // Séance faite le lundi, malade le mercredi et le vendredi : le lundi suivant, la séance entière.
  let w = strongSession(world("2026-11-30", {}, { level: "essentiel" }), "2026-11-30");
  for (const day of ["2026-12-02", "2026-12-04"]) w = E.setSick(w, { clientId: "alex", sick: true }, T(day, 8));
  const plan = E.todayFor(w, "alex", T("2026-12-04", 9));
  assert.equal(plan?.mode, "repos");
  assert.match(plan?.modeWhy || "", /malade/);
  assert.equal(E.canStartSession(w, "alex", T("2026-12-04", 9)).ok, true, "l'élève garde la main");
  const ag = E.agendaFor(w, "alex", T("2026-12-07", 9));
  assert.ok(ag && !ag.today.express, "pas de séance express après deux jours malade");
  // Jamais commencé, malade aussi : la seule version courte est la découverte de la première séance, pas une reprise.
  let v = world("2026-11-30", {}, { level: "essentiel" });
  for (const day of ["2026-12-02", "2026-12-04"]) v = E.setSick(v, { clientId: "alex", sick: true }, T(day, 8));
  const ag2 = E.agendaFor(v, "alex", T("2026-12-07", 9));
  assert.ok(ag2 && ag2.today.express && ag2.today.discovery);
  assert.doesNotMatch(ag2.today.why || "", /pause/);
  assert.ok(!ag2.events.some(e => e.kind === "seance_express"));
});

test("questions de l'élève : carte Question, faite ou remise à demain", () => {
  let w = strongSession(world("2026-11-30"), "2026-11-30");
  const now = T("2026-12-01", 12);
  w = E.sendMessage(w, { clientId: "alex", from: "eleve", kind: "texte", text: "Je peux faire ma séance B ce soir au lieu de demain ?" }, now);
  const card = E.queue(w, now + 60000).find(c => c.type === "question");
  assert.ok(card);
  assert.equal(card.clientId, "alex");
  assert.match(E.draftFor(w, card, now + 60000), /\S/);
  const later = E.cardLater(w, { cardId: card.id }, now + 120000);
  assert.ok(!E.queue(later, now + 180000).some(c => c.id === card.id), "remise à plus tard");
  assert.ok(E.queue(later, T("2026-12-02", 4, 1)).some(c => c.id === card.id), "revient le lendemain à 4 h");
  const done = E.cardDone(w, { cardId: card.id }, now + 120000);
  assert.ok(!E.queue(done, now + 180000).some(c => c.id === card.id));
  // Le coach répond : la carte part d'elle-même.
  const replied = E.sendMessage(w, { clientId: "alex", from: "coach", kind: "texte", text: "Oui, vas-y !" }, now + 300000);
  assert.ok(!E.queue(replied, now + 360000).some(c => c.type === "question" && c.clientId === "alex"));
});
