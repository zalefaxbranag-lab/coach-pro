// Une grossesse, ou un accouchement récent, annoncé dans le fil (E5-05) : ce que voit et ce que répond le coach.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { asksAside, birthNews, birthReplies, toldNews } from "../../src/engine/birth-news.js";
import { aiForCard } from "../../src/views/coach/queue-reply.js";
import { healthRead, isAlarm } from "../../src/ai/health-read.js";
import { HEALTH_IDS } from "../../src/domain/health.js";
import { simulate } from "../../src/demo/simulate.js";
import { DEMO_SEED } from "../../src/config.js";
import { addDays, tsAt } from "../../src/lib/dates.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const DAY = "2026-12-21", T = (/** @type {number} */ d, /** @type {number} */ h = 9, /** @type {number} */ m = 30) => tsAt(addDays(DAY, d), h, m, "Europe/Paris");
const demo = simulate({ now: T(0), seed: DEMO_SEED });
const writes = (/** @type {World} */ w, /** @type {string} */ text, /** @type {number} */ at) => E.sendMessage(w, { clientId: "julie", from: "eleve", kind: "texte", text }, at);
const cards = (/** @type {World} */ w, /** @type {number} */ now) => E.queue(w, now).filter(c => c.clientId === "julie");
const ready = (/** @type {World} */ w, /** @type {number} */ now) => cards(w, now).filter(c => c.type === "question" || c.type === "securite").map(c => String(E.draftFor(w, c, now)));

test("la réponse prête accueille la nouvelle ; « Félicitations » seulement si ses mots sont heureux", () => {
  for (const [t, joy] of /** @type {[string, boolean][]} */ ([["Je suis enceinte", false], ["je suis encinte jsui trop contente !!", true], ["mon test de grossesse est positif 🥰", true], ["je suis enceinte et j'ai peur", false], ["je suis enceinte, ce n'était pas prévu", false],
    ["je ne suis pas contente, je suis enceinte", false], ["J'ai accouché il y a 3 semaines, trop heureuse", true], ["g acouché ya 1 mois", false]])) {
    const now = T(0, 10), w = writes(demo, t, now), all = ready(w, now + 60000);
    assert.ok(all.length, t);
    for (const r of all) {
      assert.equal(/Félicitations/.test(r), joy, `${t} → ${r}`);
      assert.match(r, /sage-femme|médecin/, r);
      assert.ok(!/bonne question|bravo|super semaine|manqué|je fais le point/i.test(r), r);
    }
  }
});

test("le copilote n'écrit pas cette réponse, et la carte porte la nouvelle", () => {
  const now = T(0, 10), w = writes(demo, "Je suis enceinte ! Je peux décaler ma séance à jeudi ?", now), seen = cards(w, now + 60000).filter(c => c.ref && c.ref.news);
  assert.ok(seen.length);
  for (const c of seen) assert.equal(aiForCard(c), false, c.title);
  // Le reste du message attend aussi : la réponse le dit.
  assert.ok(seen.some(c => /J'ai bien lu le reste/.test(String(E.draftFor(w, c, now + 60000)))));
});

test("la première réponse du coach fait taire l'avis attendu sept jours, puis il revient doucement", () => {
  const now = T(0, 10), w = writes(demo, "Je suis enceinte", now);
  const said = E.sendMessage(w, { clientId: "julie", from: "coach", kind: "texte", text: "Merci de me l'avoir dit, Julie." }, now + 60000);
  const about = (/** @type {number} */ at) => cards(said, at).filter(c => c.ref && c.ref.kind === "feu_vert");
  assert.deepEqual(about(now + 2 * 60000), []);
  assert.deepEqual(about(T(3)), []);
  assert.equal(about(T(8)).length, 1);
  // Personne ne répond : la carte reste là.
  assert.ok(cards(w, T(3)).some(c => c.ref && c.ref.news));
});

test("ses séances ne sont plus réclamées : pas de « je n'ai pas vu passer ta séance » à une élève enceinte", () => {
  let w = writes(demo, "Je suis enceinte", T(0, 10));
  w = E.sendMessage(w, { clientId: "julie", from: "coach", kind: "texte", text: "Merci de me l'avoir dit, Julie." }, T(0, 11));
  for (const d of [3, 5, 7, 9, 12]) for (const c of cards(w, T(d))) {
    const r = String(E.draftFor(w, c, T(d)) || "");
    assert.ok(!/pas vu passer|manqu|sans nouvelles de tes séances/i.test(r), `J+${d} ${c.title} → ${r}`);
  }
});

test("birthNews, toldNews, asksAside : ce que lit la file", () => {
  const c = /** @type {any} */ (E.clientOf(demo, "julie")), man = { ...c, sex: "M" };
  assert.equal(birthNews(["on attend un bébé"], man, DAY), null);
  assert.deepEqual(birthNews(["séance faite", "je suis enceinte 🎉"], c, DAY), { kind: "grossesse", joy: true });
  assert.deepEqual(birthNews(["j'ai accouché il y a 3 semaines"], c, DAY), { kind: "naissance", joy: false });
  assert.equal(birthNews(["ma sœur est enceinte 🎉"], c, DAY), null);
  assert.equal(asksAside(["je peux décaler ?"]), true);
  assert.equal(asksAside(["je suis enceinte"]), false);
  const now = T(0, 10), w = writes(demo, "j'ai accouché il y a 3 semaines, je suis ravie", now);
  assert.deepEqual(toldNews(w, /** @type {any} */ (E.clientOf(w, "julie")), now), { kind: "naissance", joy: true });
  assert.equal(birthReplies({ kind: "naissance", joy: false }, c, "Julie", false).length, 2);
});

test("« je saigne depuis ce matin » : le coach qui sait la grossesse lit la maternité ; dite en privé, rien ne la lui apprend", () => {
  const now = T(0, 10), bleeds = (/** @type {World} */ w) => E.reportAlert(w, { clientId: "julie", kind: "autre", note: "je saigne depuis ce matin", source: "texte" }, now + 60000);
  const card = (/** @type {World} */ w) => /** @type {any} */ (cards(w, now + 2 * 60000).find(c => c.type === "securite" && c.ref.kind === "alerte"));
  const open = bleeds(E.noteSaid(demo, { clientId: "julie", text: "je suis enceinte de trois mois" }, now)), hush = bleeds(E.noteSaid(demo, { clientId: "julie", text: "je suis enceinte de trois mois", priv: true }, now));
  assert.match(card(open).why, /appeler sa maternité, ou le 15/);
  assert.match(String(E.draftFor(open, card(open), now + 2 * 60000)), /ta maternité/);
  const seen = `${card(hush).why} ${E.draftFor(hush, card(hush), now + 2 * 60000)}`;
  assert.ok(!/maternité|enceinte|grossesse|sage-femme/i.test(seen), seen);
  assert.match(seen, /le 15/);
  // Écrit en toutes lettres : le coach le lit, même si l'app l'avait su en privé.
  const says = writes(hush, "je suis enceinte et j'ai mal au ventre", now + 3 * 60000), q = cards(says, now + 4 * 60000).find(c => c.type === "question");
  assert.match(String(q && E.draftFor(says, q, now + 4 * 60000)), /ta maternité ou ta sage-femme/);
  for (const w of [open, hush, says]) for (const c of cards(w, now + 5 * 60000)) assert.ok(!/undefined|null|\s{2}/.test(String(E.draftFor(w, c, now + 5 * 60000))), c.title);
});

test("bilan : « des contractions cette semaine » : la maternité d'abord, ni bravo, ni « un médecin »", () => {
  const now = T(0, 10), w = E.noteSaid(demo, { clientId: "julie", text: "je suis enceinte de sept mois" }, now), c = /** @type {any} */ (E.clientOf(w, "julie"));
  const chk = { answers: { win: "", hard: "des contractions toutes les dix minutes cette nuit" } };
  const care = /** @type {any} */ (E.checkinCare(/** @type {any} */ (chk), E.toldMother(c)));
  assert.equal(care?.kind, "dit");
  assert.match(E.careNotice(care, c, {}, DAY).text, /sa maternité, ou le 15/);
  for (const odd of [false, true]) {
    const r = E.careWords(care, c, {}, DAY, odd);
    assert.match(r, /appelé ta maternité/);
    assert.ok(!/bravo|un médecin/i.test(r), r);
  }
});

test("l'enfant est né : saigner un peu n'ouvre plus « Appelle ta maternité » ; et « J'en ai parlé » d'avant la naissance ne vaut plus", () => {
  const one = (/** @type {World} */ w) => /** @type {any} */ (E.clientOf(w, "julie"));
  const w = E.talkHealth(E.noteSaid(demo, { clientId: "julie", text: "je suis enceinte de huit mois" }, T(0)), { clientId: "julie" }, T(0, 10));
  assert.equal(E.isMother(one(w)), true);
  assert.ok(one(w).health.talked);
  assert.equal(healthRead("je saigne encore un peu", E.isMother(one(w)))?.kind, "danger");
  const born = E.noteSaid(w, { clientId: "julie", text: "j'ai accouché hier, tout va bien" }, T(30));
  assert.equal(E.isMother(one(born)), "ne");
  assert.equal(one(born).health.talked, undefined, "la reprise se décide de nouveau avec la sage-femme");
  assert.equal(healthRead("je saigne encore un peu", E.isMother(one(born)))?.kind, "gene", "à noter, sans affoler");
  for (const t of ["je saigne beaucoup, je change de serviette toutes les demi-heures", "je perds de gros caillots", "j'ai de la fièvre et mal au ventre"]) assert.ok(isAlarm(healthRead(t, E.isMother(one(born)))), t);
  // Redite : rien ne bouge. Au questionnaire, « oui » garde la naissance ; « non » la retire.
  assert.equal(E.noteSaid(born, { clientId: "julie", text: "j'ai accouché il y a un mois" }, T(31)), born);
  const answers = Object.fromEntries(HEALTH_IDS.map(id => [id, id === "grossesse"]));
  const yes = E.answerHealth(born, /** @type {any} */ ({ clientId: "julie", answers, unsure: [], whereUnsure: false }), T(31));
  assert.equal(E.isMother(one(yes)), "ne");
  assert.equal(E.isMother(one(E.answerHealth(born, /** @type {any} */ ({ clientId: "julie", answers: { ...answers, grossesse: false }, unsure: [], whereUnsure: false }), T(31)))), false);
  // Déjà « oui » au questionnaire, et l'avis déjà pris : l'app retient la naissance, sans remettre ses séances en attente.
  const asked = E.talkHealth(E.answerHealth(demo, /** @type {any} */ ({ clientId: "julie", answers, unsure: [], whereUnsure: false }), T(0)), { clientId: "julie" }, T(1));
  const later = E.noteSaid(asked, { clientId: "julie", text: "j'ai accouché il y a deux mois" }, T(2));
  assert.equal(E.isMother(one(later)), "ne");
  assert.deepEqual(one(later).health.talked, one(asked).health.talked);
  // Dite en privé, la naissance le reste ; écrite à son coach, elle ne l'est plus.
  const hush = E.noteSaid(demo, { clientId: "julie", text: "j'ai accouché il y a deux semaines", priv: true }, T(0));
  assert.equal(E.toldMother(one(hush)), false);
  assert.equal(E.toldMother(one(E.noteSaid(hush, { clientId: "julie", text: "j'ai accouché il y a deux semaines" }, T(1)))), "ne");
});

test("arrêter son suivi n'efface pas une grossesse écrite dans le fil : en solo, les séances restent douces et l'app ne propose pas de manger moins", () => {
  const w = E.noteSaid(demo, { clientId: "julie", text: "je suis enceinte" }, T(0)), solo = /** @type {World} */ (E.soloWorldFrom(w, "julie", T(1))), me = solo.clients[0];
  assert.equal(E.isMother(me), true);
  assert.equal(E.todayFor(solo, me.id, T(1))?.mode === "normale", false);
  assert.equal(E.pregnancyCare(me)?.none, true);
});
