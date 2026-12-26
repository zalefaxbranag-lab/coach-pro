// Assistant hors IA (K16) : une suggestion n'est montrée que si la réponse automatique y répond vraiment.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { answersLocally } from "../../src/views/student/assistant-ctx.js";
import { localAnswer } from "../../src/ai/fallback.js";

const CTX = { firstName: "Julie", coachFirstName: "Léa", level: /** @type {const} */ ("complet"), goal: "Reprendre", planToday: "Repos", recent: [] };
const SORRY = "Je ne peux pas te répondre pour le moment. Transmets ta question à Léa : tu auras sa réponse dans « Messages ».";

test("K16 : excuse générique, vide ou sécurité → suggestion masquée ; vraie réponse → montrée", () => {
  /** @param {Record<string, any>} known */
  const fake = known => /** @param {string} q */ q => known[q] || { reply: SORRY, toCoach: true, label: "réponse automatique" };
  const answer = fake({
    "Combien de repos entre les séries ?": { reply: "Aujourd'hui : 90 s entre les séries de squat.", toCoach: false },
    "Je ressens une gêne au genou": { reply: "", danger: true, kind: "douleur" },
    "Vide ?": { reply: "   " },
    "Marqué générique": { reply: "Autre texte", generic: true },
    "Marqué connu": { reply: SORRY, known: true },
  });
  assert.equal(answersLocally(answer, "Combien de repos entre les séries ?", CTX), true);
  assert.equal(answersLocally(answer, "Je peux remplacer le squat ?", CTX), false);
  assert.equal(answersLocally(answer, "Je ressens une gêne au genou", CTX), false);
  assert.equal(answersLocally(answer, "Vide ?", CTX), false);
  assert.equal(answersLocally(answer, "Marqué générique", CTX), false);
  assert.equal(answersLocally(answer, "Marqué connu", CTX), true);
  assert.equal(answersLocally(() => null, "Combien de repos entre les séries ?", null), false);
});

test("K16 : avec la vraie réponse automatique, jamais d'exception ; une question sans rapport n'est jamais « connue »", () => {
  for (const q of ["Quel poids prendre pour commencer ?", "Je peux remplacer le squat ?", "Combien de repos entre les séries ?", "Je n'ai pas pu faire ma séance, je fais quoi ?", "Je ressens une gêne au genou"]) {
    assert.equal(typeof answersLocally(localAnswer, q, CTX), "boolean", q);
    assert.equal(typeof answersLocally(localAnswer, q, { ...CTX, coachFirstName: "" }), "boolean", q);
  }
  assert.equal(answersLocally(localAnswer, "Quelle est la capitale du Pérou ?", CTX), false);
  // Suggestion des débutants : la réponse automatique la connaît, donc elle reste proposée hors ligne.
  assert.equal(answersLocally(localAnswer, "Quel poids prendre pour commencer ?", CTX), true);
});

test("réponse automatique : le plan du jour, la règle de séance ratée, le rythme et le matériel restent sur le téléphone", async () => {
  const E = await import("../../src/engine/index.js");
  const { simulate } = await import("../../src/demo/simulate.js");
  const { DEMO_SEED } = await import("../../src/config.js");
  const { tsAt } = await import("../../src/lib/dates.js");
  const { questionCtx, localCtx } = await import("../../src/views/student/assistant-ctx.js");
  const now = tsAt("2026-12-21", 9, 0, "Europe/Paris");
  const w0 = simulate({ seed: DEMO_SEED, now });
  const id = w0.me.clientId;
  const w = { ...w0, clients: w0.clients.map(c => (c.id === id ? { ...c, equipment: ["halteres", "banc"] } : c)) };
  const q = questionCtx(w, id, now);
  const l = localCtx(w, id, now);
  assert.ok(q && l);
  if (!q || !l) return;
  // Ce qui part à l'IA ne change pas : aucun des champs du téléphone.
  const { plan: _p, program: _g, missed: _m, schedule: _s, equipment: _e, sex, age, today, ahead, day, minutes, perWeek, seen, weigh, cycle, canHabits, hasHabits, raise, food, reply, shared, weighed, brief, canShort, going, ...rest } = /** @type {any} */ (l);
  assert.deepEqual(rest, q);
  for (const k of Object.keys(l)) assert.equal(k in q, k in rest, k);
  // Sa vie dans l'app, pour les réponses toutes prêtes (faq.js) : la séance du jour, les suivantes, ce qui est partagé.
  const real = E.todayFor(w, id, now)?.minutes; // la durée que lit l'élève sur sa carte du jour
  assert.ok(real && real >= 20 && real <= 60, `durée du jour : ${real}`);
  assert.deepEqual([day, minutes, perWeek, weigh, cycle, canHabits, hasHabits, raise, shared], ["seance", real, 3, "today", true, false, true, "auto", true]);
  assert.deepEqual(ahead.slice(0, 3).map((/** @type {any} */ x) => [x.word, x.name, x.move]), [["aujourd'hui", "Séance B", "move"], ["mercredi", "Séance C", "move"], ["vendredi", "Séance A", "move"]]);
  assert.equal(weighed, "", "sa dernière pesée a plus de sept jours : rien à corriger");
  const nu = E.nutritionFor(w, id, now); // les mêmes nombres que son onglet Nutrition
  assert.ok(nu && nu.target);
  assert.deepEqual([food, seen, reply], [{ mode: "macros", kcal: nu.target.kcal, protein: nu.target.protein, byCoach: false, plan: "coach", eaten: 0, meals: 0, left: nu.target.kcal, leftProtein: nu.target.protein, over: false }, { forme: true, corps: true, nutrition: true, photos: false }, w.coach?.replyDelay]);
  // Pour lire « j'ai accouché en novembre », « on attend un bébé » : le jour et le sexe noté, sur ce téléphone seulement.
  assert.deepEqual({ sex, age, today }, { sex: "F", age: 34, today: "2026-12-21" }); // son âge : le bon numéro d'aide (le 119 avant 21 ans)
  const care = E.noteSaid(w, { clientId: id, text: "je suis enceinte", priv: true }, now);
  assert.equal(/** @type {any} */ (localCtx(care, id, now)).born, "attend");
  assert.equal("born" in /** @type {any} */ (questionCtx(care, id, now)), false, "une grossesse dite en privé ne part pas à l'IA");
  const plan = E.todayFor(w, id, now);
  assert.equal(l.plan?.name, plan.name);
  assert.equal(l.plan?.items.length, plan.items.length);
  for (const it of [...(l.plan?.items || []), ...(l.program || [])]) {
    assert.deepEqual(Object.keys(it).filter(k => !["name", "exerciseId", "restSec", "alternatives"].includes(k)), [], "rien d'autre que nom, exercice, repos, alternatives");
  }
  assert.equal(l.missed, E.rulesOf(w).missed);
  assert.equal(l.schedule, E.programFor(w, id)?.schedule.mode);
  assert.deepEqual(l.equipment, ["halteres", "banc"]);
  assert.equal("equipment" in /** @type {any} */ (localCtx(w0, id, now)), false, "sans matériel noté : rien");
  // La réponse automatique s'en sert : le repos prévu aujourd'hui.
  const withRest = (l.plan?.items || []).find(it => typeof it.restSec === "number" && it.restSec > 0);
  if (withRest) assert.match(localAnswer(`Combien de repos pour ${withRest.name} ?`, l).reply, new RegExp(withRest.name.replace(/[()]/g, ".")));
  assert.equal(localCtx(w, "personne", now), null);
});

test("gestes sous la réponse : douleur à noter, malaise à signaler ; rien pour un message de sécurité", async () => {
  const { answerExtras } = await import("../../src/views/student/assistant-ctx.js");
  // Une grossesse : la mettre dans Moi › Santé ; dite avec une douleur, les deux boutons.
  assert.deepEqual(answerExtras(/** @type {any} */ ({ health: true })), { health: true });
  assert.deepEqual(answerExtras(/** @type {any} */ (localAnswer("je suis enceinte et j'ai mal au dos", CTX))), { pain: { zone: "bas_dos" }, health: true });
  assert.deepEqual(answerExtras(/** @type {any} */ ({ health: true, danger: true })), {});
  assert.deepEqual(answerExtras({ reply: "x", pain: { zone: "genou" } }), { pain: { zone: "genou" } });
  assert.deepEqual(answerExtras({ reply: "x", pain: { zone: null } }), { pain: { zone: null } });
  assert.deepEqual(answerExtras({ reply: "x", pain: { zone: "<b>" } }), { pain: { zone: null } });
  assert.deepEqual(answerExtras({ reply: "x", alert: "malaise" }), { alert: "malaise" });
  assert.deepEqual(answerExtras({ reply: "x", alert: "panique" }), {});
  assert.deepEqual(answerExtras({ reply: "x", how: "hip-thrust" }), { how: "hip-thrust" });
  assert.deepEqual(answerExtras({ reply: "x", how: "inconnu" }), {});
  assert.deepEqual(answerExtras({ reply: "", danger: true, kind: "coeur", pain: { zone: "genou" } }), {});
  assert.deepEqual(answerExtras(null), {});
  // Avec la vraie réponse automatique : une gêne au genou propose de la noter.
  assert.deepEqual(answerExtras(localAnswer("Je ressens une gêne au genou", CTX)), { pain: { zone: "genou" } });
  assert.deepEqual(answerExtras(localAnswer("Combien de repos entre les séries ?", CTX)), {});
  // Tête qui tourne, vertiges, nausée : réponse connue + bouton « Prévenir Léa » (jamais automatique) ; en solo, « Noter ce
  // malaise » : personne à prévenir, mais les séances deviennent douces, comme avec un coach (RE-05).
  for (const q of ["J'ai la tête qui tourne", "j'ai des vertiges depuis ce matin", "Nausée après la séance"]) {
    const r = localAnswer(q, CTX);
    assert.equal(r.known, true, q);
    assert.deepEqual(answerExtras(r), { alert: "malaise" }, q);
  }
  assert.equal(localAnswer("J'ai la tête qui tourne", { ...CTX, coachFirstName: "" }).toCoach, false, "solo : rien à transmettre");
});

test("« Prévenir Léa » (K1) : alerte rangée, séance en cours arrêtée, événement dans le fil, une seule fois", async () => {
  const E = await import("../../src/engine/index.js");
  const { simulate } = await import("../../src/demo/simulate.js");
  const { DEMO_SEED } = await import("../../src/config.js");
  const { tsAt } = await import("../../src/lib/dates.js");
  const { pushAssistant } = await import("../../src/lib/store.js");
  const { alertWorld } = await import("../../src/views/student/assistant-ctx.js");
  const now = tsAt("2026-12-21", 18, 30, "Europe/Paris");
  const w0 = simulate({ seed: DEMO_SEED, now });
  const id = w0.me.clientId;
  const started = E.startSession(w0, { clientId: id }, now - 20 * 60_000);
  const q = "J'ai la tête qui tourne depuis la deuxième série";
  const w = pushAssistant(started, id, /** @type {any} */ ({ id: "as-1", at: now, q, a: "Arrête l'effort.", alert: "malaise" }));
  const n = alertWorld(w, id, /** @type {any} */ ((w.assistant || {})[id].find(t => t.id === "as-1")), now);
  assert.notEqual(n, w);
  const day = n.days[id][E.todayOf(/** @type {any} */ (E.clientOf(n, id)), now)];
  const [alert] = E.alertsOf(day);
  assert.equal(alert.kind, "malaise");
  assert.equal(alert.note, q);
  assert.ok(day.sessions.some(s => s.status === "abandonnee"), "séance en cours arrêtée");
  assert.ok(n.messages.some(m => m.clientId === id && m.from === "app" && m.ref && m.ref.type === "alerte"), "événement dans le fil");
  const turn = /** @type {any} */ ((n.assistant || {})[id].find(t => t.id === "as-1"));
  assert.equal(turn.alertAt, now);
  assert.equal(alertWorld(n, id, turn, now + 1000), n, "déjà prévenu : rien de plus");
  assert.equal(alertWorld(w, id, { id: "as-1", q, alert: "panique" }, now), w, "type inconnu");
  assert.equal(alertWorld(w, id, { id: "as-1", q }, now), w, "rien à signaler");
  const solo = /** @type {any} */ ({ ...w, coach: null }), noted = alertWorld(solo, id, { id: "as-1", q, alert: "malaise" }, now);
  assert.equal(noted.messages.length, solo.messages.length, "solo : personne à prévenir, rien dans le fil");
  assert.ok(E.agendaFor(noted, id, now).today.alert, "mais le malaise compte : repos aujourd'hui");
  assert.ok(E.todayFor(noted, id, now + 86400000).clearance, "et des séances douces jusqu'à l'avis d'un médecin");
});
