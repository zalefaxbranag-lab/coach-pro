// @ts-check
// Une question posée au milieu d'un bilan (engine/bilan-asks.js, RC1-06) : « Est-ce que je dois te payer maintenant ? » n'est pas une
// victoire (« et bravo pour… »), et « le dos, et je peux passer à 2 séances ? » attend une réponse, pas « garde les mouvements sans
// douleur » seul. Le brouillon répond à ce que l'app sait, dit « je regarde et je te réponds vite » au reste, et l'écran le montre.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { DEMO_SEED } from "../../src/config.js";
import { tsAt } from "../../src/lib/dates.js";
import { splitAsks, bilanAsks } from "../../src/engine/bilan-asks.js";
import { coachKnows } from "../../src/ai/coach-know.js";
import { checkVocabulary } from "../../src/ai/safety.js";

const NOW = tsAt("2026-12-21", 9, 30, "Europe/Paris");
const DEMO = simulate({ now: NOW, seed: DEMO_SEED });
const flat = (/** @type {string} */ s) => s.replace(/[\u00a0\u202f]/g, " ");
const NONE = { done: 0, planned: 2, missed: ["2026-12-15", "2026-12-17"], prs: [], ahead: 0 };

/** La réponse prête au dernier bilan, avec ces mots. @param {string} id @param {string} win @param {string} hard @param {any} [metrics] */
function reply(id, win, hard, metrics) {
  const base = DEMO.checkins.filter(c => c.clientId === id).sort((a, b) => (a.week < b.week ? 1 : -1))[0];
  assert.ok(base, id);
  const chk = /** @type {any} */ ({ ...base, status: metrics ? "valide" : "a_valider", metrics: metrics ? { ...base.metrics, ...metrics } : base.metrics, answers: { energy: 4, sleep: 4, stress: 2, hunger: 2, win, hard } });
  return flat(E.draftFor({ ...DEMO, checkins: [...DEMO.checkins.filter(c => c.id !== chk.id), chk] }, /** @type {any} */ ({ type: "bilan", clientId: id, ref: { checkinId: chk.id } }), NOW, coachKnows));
}

test("ce qui est une question, ce qui n'en est pas", () => {
  const asks = (/** @type {string} */ s) => splitAsks(s).asks;
  assert.deepEqual(asks("Le dos et le genou. Je peux passer à 2 séances la semaine prochaine ?"), ["Je peux passer à 2 séances la semaine prochaine ?"]);
  assert.equal(splitAsks("Le dos et le genou. Je peux passer à 2 séances la semaine prochaine ?").rest, "Le dos et le genou.");
  assert.deepEqual(asks("est-ce que je peux changer mes jours"), ["est-ce que je peux changer mes jours"], "sans point d'interrogation");
  assert.deepEqual(asks("dois-je te payer maintenant"), ["dois-je te payer maintenant"]);
  assert.deepEqual(asks("Tu as un conseil pour le réveillon ? et je peux boire du vin ?"), ["Tu as un conseil pour le réveillon ?", "je peux boire du vin ?"]);
  for (const s of ["le manque de temps, tu vois ?", "les séances, hein ?", "3 séances", "Rien", "", "J'ai pas lâché", "je sais pas si je vais y arriver"]) assert.deepEqual(asks(s), [], s);
  // Un signe, une peur, un mot qui pèse : lus ailleurs, avant tout le reste.
  for (const s of ["c'est grave si j'ai mal à la poitrine ?", "c'est normal de ne plus sentir mon bras ?"]) assert.deepEqual(asks(s), [], s);
  assert.deepEqual(asks(/** @type {any} */ (null)), []);
  assert.deepEqual(bilanAsks({ win: "Je dois te payer maintenant ?", hard: "les squats", energy: 3, sleep: 3, stress: 3, hunger: 3 }), ["Je dois te payer maintenant ?"]);
  assert.deepEqual(bilanAsks(null), []);
});

test("une question dans « ta victoire » n'est jamais félicitée", () => {
  const r = reply("julie", "Est-ce que je dois te payer janvier maintenant ?", "");
  assert.doesNotMatch(r, /bravo|en prime|fait plaisir/);
  assert.match(r, /Pour ta question, « Est-ce que je dois te payer janvier maintenant \? », je regarde et je te réponds vite\.$/);
  // Une victoire et une question ensemble : chacune à sa place.
  const both = reply("julie", "tu as reçu mon virement ? et j'ai battu mon record au squat", "");
  assert.match(both, /« j'ai battu mon record au squat »/);
  assert.doesNotMatch(both, /bravo pour « (?:tu as reçu|et )/);
  assert.match(both, /« tu as reçu mon virement \? » : je vérifie sur mon compte/);
});

test("une question dans « ce qui a été dur » reçoit sa réponse, à part de la difficulté", () => {
  const r = reply("julie", "J'ai pas lâché", "Le dos et le genou, et je dors mal. Je peux passer à 2 séances la semaine prochaine ?");
  assert.match(r, /Tu m'as écrit « Le dos et le genou, et je dors mal » :/);
  assert.match(r, /Tu me demandes « Je peux passer à 2 séances la semaine prochaine \? »\. Bien sûr/);
  assert.doesNotMatch(r, /^(?:Rien à redire|Belle semaine|Bravo)/, "une gêne n'est pas une belle semaine");
  assert.match(reply("julie", "3 séances", "Je dois mettre des gants ?"), /Tu me demandes « Je dois mettre des gants \? »\. Pas besoin pour débuter/);
  // Seule, et son sujet est lu : la réponse de ce sujet, une seule fois.
  const sore = reply("julie", "3 séances", "les courbatures, c'est normal ?");
  assert.equal((sore.match(/courbatures/g) || []).length, 1, sore);
  assert.doesNotMatch(sore, /je regarde/);
});

test("deux questions : celle qu'on sait, puis celle que le coach doit ; jamais une réponse à côté", () => {
  const r = reply("julie", "3 séances", "les fêtes. Tu as un conseil pour le réveillon ? et je peux boire du vin ?");
  assert.match(r, /Tu me demandes « je peux boire du vin \? »\. Un verre de temps en temps, oui\./);
  assert.match(r, /Et pour « Tu as un conseil pour le réveillon \? », je regarde et je te réponds vite\.$/);
  assert.equal((r.match(/je regarde/g) || []).length, 1);
});

test("aucune séance faite : ni « 0 séance, et bravo », ni « la séance manquée » pour deux", () => {
  const r = reply("julie", "j'ai bien dormi", "rien", NONE);
  assert.doesNotMatch(r, /0 séance sur 2(?:, | et )(?:et bravo|bravo)/);
  assert.match(r, /0 séance sur 2\. (?:Et bravo pour « j'ai bien dormi »|Et « j'ai bien dormi », ça fait plaisir)\./);
  assert.doesNotMatch(r, /La séance manquée|Une séance de moins/, "deux séances manquées, pas une");
});

test("chaque élève de la démo : le français tient, avec ou sans réponse connue", () => {
  for (const c of DEMO.clients) {
    if (!DEMO.checkins.some(k => k.clientId === c.id)) continue;
    for (const [win, hard] of [["Je peux venir jeudi ?", "les squats"], ["", "On se voit quand ? Et mes jambes, c'est normal ?"], ["j'ai tenu. Je continue comme ça ?", ""]]) {
      const r = reply(c.id, win, hard);
      assert.ok(checkVocabulary(r).ok, `${c.id} : ${r}`);
      assert.doesNotMatch(r, /undefined|null|NaN|\{|\}|« »| {2}|\.\.(?!\.)| [,.](?!\.)|: [^.!?]{0,80}: /, `${c.id} : ${r}`);
    }
  }
});
