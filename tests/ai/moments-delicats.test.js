// @ts-check
// Ce qui pèse vraiment, écrit au détour d'une phrase : violences subies (ai/violence-read.js), règles disparues, repas sautés, alcool, dégoût
// de son corps, « j'en peux plus », « je veux arrêter » (ai/heavy-read.js). Lu partout, répondu avec les bons numéros, jamais envoyé à l'IA,
// et sans fausse alerte sur « ta séance m'a tabassée » ou « je veux arrêter le sucre ».
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { violenceRead } from "../../src/ai/violence-read.js";
import { heavyRead, heavyIn } from "../../src/ai/heavy-read.js";
import { meanwhile, meanwhileCall } from "../../src/ai/heavy-answers.js";
import { healthRead, careSaid, helpLink } from "../../src/ai/health-read.js";
import { localAnswer } from "../../src/ai/fallback.js";
import { callAI, resetAIAvailability, KEPT_MESSAGE } from "../../src/ai/relay.js";
import { FLAGS } from "../../src/config.js";
import { checkVocabulary } from "../../src/ai/safety.js";
import { HARMED, HARMED_OTHER, NOT_HARMED, HEAVY, FEARS, NOT_HEAVY } from "./hard-moments-corpus.js";

const flat = (/** @type {string} */ s) => s.replace(/\u00a0/g, " ");
const CTX = { coachFirstName: "Léa", firstName: "Julie" };

test("violences : lues comme elles sont dites, fautes comprises ; celles d'un proche à part ; jamais sur une image", () => {
  assert.deepEqual(HARMED.filter(t => { const r = violenceRead(t); return !r || r.other; }), []);
  assert.deepEqual(HARMED_OTHER.filter(t => { const r = violenceRead(t); return !r || !r.other; }), []);
  assert.deepEqual(NOT_HARMED.filter(t => violenceRead(t)), []);
});

test("moments délicats : chacun a son sujet ; ce qui lui ressemble n'en est pas un", () => {
  const wrong = Object.entries(HEAVY).flatMap(([kind, list]) => list.filter(t => heavyRead(t) !== kind).map(t => `${t} : ${heavyRead(t)} au lieu de ${kind}`));
  assert.deepEqual([...wrong, ...FEARS.filter(t => heavyRead(t) !== "grossir")], []);
  assert.deepEqual(NOT_HEAVY.filter(t => heavyRead(t)), []);
  for (const x of ["", " ", null, undefined, 12, {}]) assert.equal(heavyRead(x), null);
});

test("plusieurs messages : le plus pressé d'abord ; enceinte, ne plus avoir ses règles n'est pas un signal", () => {
  assert.equal(heavyIn(["je comprends rien au programme", "j'en peux plus", "j'ai rien mangé depuis deux jours"])?.kind, "manger");
  assert.equal(heavyIn(["merci !", "à demain"]), null);
  assert.equal(heavyIn(["je n'ai plus mes règles depuis trois mois"], true), null);
  assert.equal(heavyIn(["je n'ai plus mes règles depuis trois mois"])?.kind, "absentes");
});

test("les numéros suivent la situation : femme, homme, moins de 21 ans, dans le sport, maintenant, un proche", () => {
  const said = (/** @type {string} */ t, /** @type {any} */ who) => { const r = healthRead(t); assert.equal(r?.kind, "violence", t); const c = careSaid(/** @type {any} */ (r), who); return { ...c, text: flat(c.text), numbers: c.numbers }; };
  const her = said("mon mari me frappe", { sex: "F", age: 34 });
  assert.deepEqual(her.numbers, ["3919", "17"]);
  assert.match(her.text, /^Ce n'est jamais ta faute\./);
  assert.match(her.text, /SMS au 114/);
  assert.deepEqual(said("ma copine me frappe", { sex: "M", age: 30 }).numbers, ["116006", "17"]);
  assert.deepEqual(said("mon père me frappe", { sex: "F", age: 15 }).numbers, ["119", "17"]);
  assert.match(said("mon coach me touche les fesses", { sex: "F", age: 22 }).text, /signal-sports@sports\.gouv\.fr/);
  const now = said("il est en train de me frapper", { sex: "F", age: 34 });
  assert.deepEqual([now.numbers, now.tone, now.text.startsWith("Appelle le 17.")], [["17", "114", "3919"], "danger", true]);
  assert.match(said("ma soeur se fait battre par son mari", { sex: "F", age: 34 }).text, /Dis-lui que tu la crois/);
  // Personne n'est prévenu à sa place : ni « préviens Léa », ni appel lancé par l'app.
  for (const c of [her, now]) assert.deepEqual([c.tell, c.call, c.harm], [false, false, true]);
});

test("l'assistant répond à chaque moment délicat, sur le téléphone, sans chiffre de calories ni mot interdit", () => {
  const bad = [];
  for (const solo of [false, true]) for (const [kind, list] of Object.entries(HEAVY)) for (const q of list) {
    const r = /** @type {any} */ (localAnswer(q, solo ? {} : CTX)), t = flat(r.reply);
    const why = r.generic ? "sans réponse" : r.unsure ? "pas sûr" : /\d+ ?(?:kcal|calories)/.test(t) ? "calories" : !checkVocabulary(t).ok ? `mot interdit ${checkVocabulary(t).found}` : /c'est normal/i.test(t) && kind !== "perdue" ? "« c'est normal »" : solo && /\b(?:Léa|ton coach)\b/.test(t) ? "un coach en solo" : "";
    if (why) bad.push(`${solo ? "solo" : "suivi"} · ${kind} · ${q} : ${why} : ${t.slice(0, 140)}`);
  }
  assert.deepEqual(bad, []);
});

test("l'assistant et les violences : les numéros, rien à transmettre, rien pour l'IA", () => {
  const bad = [];
  for (const q of [...HARMED, ...HARMED_OTHER]) {
    const r = /** @type {any} */ (localAnswer(q, CTX));
    // Un signe grave dit dans la même phrase passe d'abord (« il m'a étranglée ») : l'écran d'arrêt, avec ses numéros à lui.
    if (r.danger) continue;
    if (!Array.isArray(r.harm) || !r.harm.length || r.toCoach !== false || !r.care) bad.push(`${q} : ${JSON.stringify(r).slice(0, 200)}`);
  }
  assert.deepEqual(bad, []);
});

test("en attendant la réponse du coach : ce qui aide tout de suite, et rien quand lui seul peut répondre", () => {
  assert.match(flat(meanwhile("j'en peux plus")), /3114/);
  assert.match(flat(meanwhile("j'ai rien mangé depuis deux jours")), /mange quelque chose de simple/);
  assert.match(flat(meanwhile("je bois tous les soirs")), /0 980 980 930/);
  assert.match(flat(meanwhile("j'ai plus mes règles")), /rendez-vous avec ton médecin/);
  assert.equal(meanwhile("j'ai plus mes règles", { born: true }), "");
  for (const t of ["je veux arrêter", "je suis perdue", "séance faite !", "je veux arrêter le sucre", ""]) { assert.equal(meanwhile(t), "", t); assert.equal(meanwhileCall(t), "", t); }
  // Le numéro cité se touche, et c'est bien le même.
  for (const t of ["j'en peux plus", "je mange presque plus rien", "je bois tous les soirs"]) {
    const n = meanwhileCall(t), go = helpLink(n);
    assert.ok(go && go.href === `tel:${n}`, t);
    assert.ok(flat(meanwhile(t)).replace(/ /g, "").includes(n), `${t} : ${n}`);
    assert.equal(flat(go.label).replace(/ /g, ""), `Appelerle${n}`);
  }
  assert.equal(meanwhileCall("j'ai plus mes règles"), "", "un rendez-vous, pas un numéro");
  // Sans coach pour répondre : ni « d'ici là », ni « aussi ».
  for (const t of ["j'en peux plus", "je mange presque plus rien", "je bois tous les soirs", "j'ai plus mes règles"]) {
    const say = flat(meanwhile(t, { alone: true }));
    assert.match(say, /^[A-ZÀ-Ý]/, say);
    assert.doesNotMatch(say, /d'ici là|\baussi\b/i, say);
  }
});

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; resetAIAvailability(); FLAGS.ai = true; });

test("des violences ne partent jamais à l'IA, quelle que soit la demande : refus sans réseau", async () => {
  FLAGS.ai = true;
  let calls = 0;
  globalThis.fetch = /** @type {any} */ (async () => { calls += 1; return new Response(JSON.stringify({ ok: true, result: {} }), { status: 200, headers: { "content-type": "application/json" } }); });
  for (const text of ["mon mari me frappe", "squat 3x10 à 40, j'ai raté la fin, mon mec m'a frappée hier soir", "jme fais frapper chez moi"]) {
    for (const [fn, input] of /** @type {[any, any][]} */ ([["dictee", { text, ctx: { firstName: "Julie" } }], ["question", { text, ctx: {} }], ["brouillon", { intent: "repondre", ctx: { lastMessages: [{ from: "eleve", text }] } }]])) {
      const r = /** @type {any} */ (await callAI(fn, input));
      assert.equal(r.ok, false, `${fn} : ${text}`);
      assert.deepEqual([r.error.code, r.error.message], ["refused", KEPT_MESSAGE], `${fn} : ${text}`);
    }
  }
  assert.equal(calls, 0, "aucune requête n'est partie");
});
