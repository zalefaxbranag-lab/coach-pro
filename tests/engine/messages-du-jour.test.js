// @ts-check
// Les messages de tous les jours, dans le fil du coach (engine/day-topics.js, engine/day-replies.js) : la réponse prête s'appuie sur ce que
// l'app sait (séance notée, record, paiement, prochaine séance, partage), jamais à côté, jamais une promesse que l'app ne tient pas ;
// un élève à ménager ne reçoit ni chiffre ni conseil de repas ; une grossesse confiée en privé ne se devine pas chez le coach.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { DEMO_SEED } from "../../src/config.js";
import { tsAt } from "../../src/lib/dates.js";
import { dayTopic, topicsIn, DAY_TOPICS } from "../../src/engine/day-topics.js";
import { dayReplies } from "../../src/engine/day-replies.js";
import { careOf } from "../../src/engine/care.js";
import { coachKnows } from "../../src/ai/coach-know.js";
import { checkVocabulary } from "../../src/ai/safety.js";
import { SAID, NOT_SAID } from "./day-corpus.js";

/** @typedef {import("../../src/lib/types.js").World} World */

const NOW = tsAt("2026-12-21", 9, 30, "Europe/Paris");
const DEMO = simulate({ now: NOW, seed: DEMO_SEED });
const flat = (/** @type {string} */ s) => s.replace(/\u00a0/g, " ");

/** Sa réponse prête, une fois ses messages envoyés. @param {string} id @param {string|string[]} said @param {World} [w] @param {any} [know] */
function reply(id, said, w = DEMO, know) {
  const list = [said].flat();
  list.forEach((text, i) => { w = E.sendMessage(w, { clientId: id, from: "eleve", kind: "texte", text }, NOW - (list.length - i) * 1000); });
  const card = E.queue(w, NOW).find(c => c.clientId === id && c.type === "question");
  return card ? flat(E.draftFor(w, card, NOW, know)) : "";
}
/** Toutes les tournures de la réponse. @param {string} id @param {string} said @param {World} [w] */
function every(id, said, w = DEMO) {
  const c = E.clientOf(w, id);
  assert.ok(c);
  return (dayReplies(w, /** @type {any} */ (c), [said], NOW, { first: /** @type {any} */ (c).firstName }) || []).map(flat);
}

test("chaque message de tous les jours est lu comme il est dit", () => {
  const wrong = SAID.flatMap(([id, list]) => list.flatMap(t => { const got = [...new Set(topicsIn([t]).flatMap(x => (x.topic ? [x.topic.id] : [])))]; return got.length === 1 && got[0] === id ? [] : [`${t} : ${got.join("+") || "rien"} au lieu de ${id}`]; }));
  assert.deepEqual(wrong, []);
  const known = new Set(DAY_TOPICS);
  assert.deepEqual(SAID.map(x => x[0]).filter(x => !known.has(x)), []);
});

test("ce qui ressemble à un sujet sans en être un ne reçoit pas de réponse à côté", () => {
  assert.deepEqual(NOT_SAID.filter(t => dayTopic(t)), []);
  assert.doesNotMatch(reply("julie", "j'ai battu mon frère aux cartes hier"), /Bravo|record/);
  assert.doesNotMatch(reply("julie", "c'est trop lourd ce temps en ce moment"), /répétitions/);
  assert.doesNotMatch(reply("julie", "je te paye un café la prochaine fois"), /compte|arrivé/);
});

test("toutes les réponses, pour six élèves très différents : bien écrites, sans mot interdit, sans trou", () => {
  const bad = [];
  for (const id of ["julie", "antoine", "paul", "gerard", "martine", "thomas"]) for (const [topic, list] of SAID) for (const text of list) {
    for (const said of every(id, text)) {
      const why = !said ? "vide" : /undefined|null|NaN|\[object/.test(said) ? "trou" : / {2}|\.\.(?!\.)|\. \.|,,| ,|\( /.test(said) ? "ponctuation" : said.length > 560 ? `trop longue (${said.length})` : !checkVocabulary(said).ok ? `mot interdit : ${checkVocabulary(said).found}` : /\b(?:content|contente|désolé|désolée|ravi|ravie|sûr de moi) (?:pour|de)\b/i.test(said) ? "genre du coach" : "";
      if (why) bad.push(`${id} · ${topic} · ${text} → ${why} : ${said}`);
    }
  }
  assert.deepEqual(bad.slice(0, 5), []);
});

test("« Séance faite ! » : la séance notée est nommée, avec ses records ; pas notée, il est dit où la noter ; avec son coach, rien à noter", () => {
  assert.match(reply("antoine", "Séance faite !"), /^Bravo Antoine !.*« Bas volume »/);
  assert.match(reply("karim", "Séance faite !"), /2 records.*squat barre 6 × 147,5 kg/);
  assert.match(every("julie", "Séance faite !").join(" "), /Dis-moi ce que tu as fait/);
  assert.doesNotMatch(every("gerard", "Séance faite !").join(" "), /note-la|note ta séance|noter ta séance|dans l'app/);
});

test("une séance commencée et pas enregistrée : le geste qui manque est dit", () => {
  const w = E.startSession(DEMO, { clientId: "julie" }, NOW - 12e5);
  assert.match(reply("julie", "Séance faite !", w), /encore en cours|Enregistrer la séance/);
  assert.match(reply("julie", "tu as vu ma séance ?", w), /Enregistrer la séance/);
});

test("« Tu as vu ma séance ? » : oui si elle est notée, sinon ce que le coach voit vraiment", () => {
  assert.match(reply("antoine", "tu as vu ma séance ?"), /« Bas volume »/);
  assert.match(reply("julie", "tu as vu ma séance ?"), /La dernière que je vois, c'est celle de vendredi/);
  assert.match(every("gerard", "tu as vu ma séance ?")[0], /C'est moi qui la note/);
});

test("argent : « bien reçu » seulement si le paiement est noté, le reste dû est dit au centime", () => {
  assert.match(every("paul", "Tu as reçu mon paiement ?")[0], /^Oui, Paul, bien reçu : 150 €, le 16 déc\. Merci !$/);
  assert.match(every("thomas", "Tu as reçu mon paiement ?").join(" "), /Je vérifie sur mon compte/);
  assert.doesNotMatch(every("thomas", "Tu as reçu mon paiement ?").join(" "), /bien reçu :/);
  for (const said of every("thomas", "je te dois combien ?")) assert.match(said, /150 €, pour l'échéance du 9 déc\. /);
  assert.doesNotMatch(every("paul", "je te dois combien ?").join(" "), /\d/);
});

test("« C'est quand ma prochaine séance ? » : la vraie, au vrai jour ; avec son coach, « on se voit »", () => {
  assert.match(reply("paul", "c'est quand ma prochaine séance ?"), /« Circuit et gainage », mercredi/);
  assert.match(reply("sophie", "c'est quand ma prochaine séance ?"), /On se voit mercredi/);
});

test("« J'ai la flemme » un jour de repos, ou séance faite : personne n'est poussé à en refaire une", () => {
  assert.match(every("thomas", "j'ai la flemme")[0], /aujourd'hui, c'est repos/);
  assert.match(every("paul", "j'ai la flemme")[0], /Tu as déjà fait ta séance/);
  assert.match(every("julie", "j'ai la flemme").join(" "), /cinq minutes|Dix minutes/);
});

test("deux sujets : chacun a sa réponse, et ce qui reste est annoncé", () => {
  const both = reply("paul", "Séance faite ! Tu as reçu mon virement ?");
  assert.match(both, /Bravo/);
  assert.match(both, /bien (?:reçu|arrivé)/);
  assert.match(reply("julie", "je peux remplacer le riz par des pâtes ? et boire un café avant la séance ?"), /café/);
  const rest = reply("julie", "Séance faite ! Par contre la capitale du Pérou c'est quoi déjà ?");
  assert.match(rest, /Bravo.*(?:je regarde|je te réponds)/);
  // La question suit la nouvelle dans la même phrase : annoncée aussi. « C'était top, non ? » n'en est pas une, une course a déjà sa réponse.
  for (const said of every("julie", "je rentre de la salle et je file au lit, je mange avant ou tant pis ?")) assert.match(said, /Pour ta question, je regarde/, said);
  for (const t of ["séance faite, c'était vraiment top non ?", "On m'a inscrite à un 5 km dans six semaines, c'est jouable avec ce programme ?"]) for (const said of every("julie", t)) assert.doesNotMatch(said, /Pour ta question/, said);
});

test("« Tu vois mon poids ? » : oui ou non d'abord, d'après ce que l'élève partage vraiment", () => {
  assert.match(reply("julie", "tu vois mon poids ?"), /Oui, ton poids et tes mensurations, parce que tu les partages/);
  for (const said of every("martine", "tu vois mes repas ?")) assert.match(said, /Non/);
  for (const said of every("sarah", "tu vois mon cycle ?")) assert.match(said, /Oui, le jour de ton cycle et comment tu te sens : .* Jamais ton flux ni les dates/);
  const phase = E.setConsent(DEMO, { clientId: "sarah", scope: "cycle", value: "phase" }, NOW - 5000);
  assert.match(reply("sarah", "tu vois mon cycle ?", phase), /Seulement le jour de ton cycle/);
  for (const said of every("julie", "tu vois mon cycle ?")) assert.match(said, /Non/);
  for (const said of every("julie", "tu vois ce que je dis à l'assistant ?")) assert.match(said, /Non/);
  const w = E.setConsent(DEMO, { clientId: "julie", scope: "corps", value: false }, NOW - 5000);
  assert.match(reply("julie", "tu vois mon poids ?", w), /Non/);
});

test("honte, doute, rupture : un vrai mot, jamais un bravo", () => {
  assert.match(reply("julie", "je suis nulle, j'y arriverai jamais"), /9 séances en quatre semaines/);
  assert.match(every("julie", "je suis trop vieille pour la salle").join(" "), /ta place|pas de corps/);
  for (const said of every("julie", "c'est fini entre lui et moi")) assert.doesNotMatch(said, /Bravo|!/);
});

/* ---------- Élèves à ménager ---------- */

/** Julie, avec une raison de prudence. @param {"mineur"|"prive"|"dite"|"feuvert"|"avis"} kind @returns {World} */
function careful(kind) {
  const set = (/** @type {any} */ patch) => ({ ...DEMO, clients: DEMO.clients.map(c => (c.id === "julie" ? { ...c, ...patch } : c)) });
  const none = Object.fromEntries(["avis_medecin", "douleur_poitrine", "malaise", "os_articulations", "coeur_tension", "grossesse", "autre"].map(k => [k, false]));
  if (kind === "mineur") return set({ birthYear: 2011 });
  if (kind === "prive") return set({ health: { answers: none, at: NOW - 1e6, said: { at: NOW - 1e6, by: "assistant", priv: true, text: "je suis enceinte" } } });
  if (kind === "dite") return E.answerHealth(DEMO, { clientId: "julie", answers: { ...none, grossesse: true } }, NOW - 1e6);
  return E.answerHealth(DEMO, { clientId: "julie", answers: { ...none, [kind === "avis" ? "autre" : "malaise"]: true } }, NOW - 1e6);
}
const FOOD = ["je veux perdre 10 kilos", "combien de calories je dois manger ?", "je dois me peser quand ?", "J'ai perdu 2 kilos !", "J'ai pris 1 kilo", "je peux sauter le petit dej ?", "je peux m'entraîner à jeun ?", "Je dois prendre de la whey ?", "la balance ne bouge pas", "j'aimerais perdre du ventre", "je pèse 65 kg ce matin", "J'ai craqué hier soir j'ai mangé une pizza"];

test("une séance à déplacer, puis une autre question : les deux ont leur réponse", () => {
  const paid = reply("paul", ["je peux décaler ma séance à dimanche ?", "tas recu mon paiement ?"]);
  assert.match(paid, /dimanche 27 décembre.*Et pour ton autre message : .*(?:arrivé|reçu)/);
  assert.match(reply("julie", ["je décale ma séance à dimanche ?", "je peux perdre combien de kilos par semaine ?"], DEMO, coachKnows), /dimanche 27 décembre.*0,5 à 1 kg par semaine/);
  // Sans réponse toute prête, elle est annoncée, jamais oubliée.
  assert.match(reply("julie", ["je décale ma séance à dimanche ?", "c'est quoi la capitale du Pérou ?"], DEMO, coachKnows), /dimanche 27 décembre.*J'ai bien lu ton autre message/);
  // La suite de la même demande n'est pas une autre question, un merci non plus.
  for (const said of [["je peux pas demain", "du coup samedi ça te va ?"], ["je peux pas demain", "merci"]]) assert.doesNotMatch(reply("julie", said, DEMO, coachKnows), /autre message/, said.join(" / "));
  // À seize ans, aucun rythme de perte, même en second.
  const young = reply("julie", ["je décale ma séance à dimanche ?", "je peux perdre combien de kilos par semaine ?"], careful("mineur"), coachKnows);
  assert.match(young, /dimanche 27 décembre/);
  assert.doesNotMatch(young, /\d[\d,]* ?(?:kg|kilos)|kcal/);
});

test("moins de 18 ans : ni chiffre de calories, ni bravo pour des kilos, ni poudre, ni balance", () => {
  const w = careful("mineur");
  assert.equal(careOf(/** @type {any} */ (E.clientOf(w, "julie")), w.days.julie, "2026-12-21")?.kind, "mineur");
  for (const text of FOOD) for (const said of every("julie", text, w)) {
    assert.doesNotMatch(said, /\d+ ?(?:kcal|calories|kg|kilos)/, `${text} → ${said}`);
    assert.doesNotMatch(said, /Bravo/, `${text} → ${said}`);
  }
  for (const said of every("julie", "Je dois prendre de la whey ?", w)) assert.match(said, /18 ans|À ton âge/);
});

test("une grossesse confiée en privé à l'assistant : aucune réponse prête du coach ne la laisse deviner", () => {
  const w = careful("prive"), told = /enceinte|grossesse|bébé|accouch|sage-femme|en ce moment, (?:pas|rien|vas-y|demande)/i, bad = [];
  assert.equal(careOf(/** @type {any} */ (E.clientOf(w, "julie")), w.days.julie, "2026-12-21")?.priv, true);
  for (const [topic, list] of SAID) if (topic !== "regles") for (const text of list) for (const said of every("julie", text, w)) if (told.test(said)) bad.push(`${text} → ${said}`);
  assert.deepEqual(bad, []);
  // Dite à son coach, elle change bien la réponse : sage-femme ou médecin d'abord.
  assert.match(every("julie", "combien de cafés je peux boire ?", careful("dite")).join(" "), /sage-femme/);
});

test("un avis médical attendu : rien ne pousse à l'effort, et les questions générales sur l'effort se taisent", () => {
  for (const kind of /** @type {const} */ (["feuvert", "avis"])) {
    const w = careful(kind);
    for (const text of ["Je peux aller courir demain ?", "Je peux ajouter une séance ?"]) for (const said of every("julie", text, w)) assert.match(said, /médecin|professionnel de santé/, `${kind} : ${text} → ${said}`);
    assert.doesNotMatch(reply("julie", "je dois faire du cardio ?", w, coachKnows), /deux ou trois fois par semaine/);
    assert.match(every("julie", "il fait 36 degrés, je fais quand même la séance ?", w).join(" "), /Pas de séance dehors|au frais/);
  }
  assert.match(reply("julie", "je dois faire du cardio ?", DEMO, coachKnows), /marche rapide, vélo ou course/);
});

test("les questions générales : la vraie réponse quand l'écran l'apporte, sinon « je regarde »", () => {
  assert.match(reply("julie", "je dois mettre des gants ?", DEMO, coachKnows), /Pas besoin pour débuter/);
  assert.match(reply("julie", "je dois mettre des gants ?"), /Je regarde|je te réponds|Je vérifie/);
  assert.match(reply("julie", "Séance faite ! Je dois mettre des gants ?", DEMO, coachKnows), /Bravo.*Et pour répondre à ta question, pas besoin/);
  assert.match(reply("julie", "c'est quoi la capitale du Pérou ?", DEMO, coachKnows), /regarde|vérifie/);
});

test("malade, douleur, larmes : lus avant tout le reste", () => {
  assert.match(reply("julie", "positive au covid ce matin, je reprends au bout de combien de jours ?"), /repose-toi/i);
  assert.match(reply("julie", "j'ai pris froid hier soir"), /repose-toi/i);
  assert.doesNotMatch(reply("julie", "Séance faite ! Mais j'ai super mal au genou"), /^Bravo/);
  assert.match(reply("julie", "je me sens bien seule en ce moment, je pleure tous les soirs"), /3114/);
});

test("« ok », « mdr », « ça marche » : rien à répondre, aucune carte", () => {
  for (const t of ["ok ça marche", "mdr", "ça roule", "compris !", "👍"]) assert.equal(reply("julie", t), "", t);
  assert.ok(reply("julie", "non"), "« non » attend une réponse");
});
