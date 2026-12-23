// @ts-check
// Les moments délicats chez le coach (engine/heavy-replies.js, said.js, health-week.js, food-talk.js) : violences, règles disparues, repas
// sautés, alcool, dégoût de son corps, « j'en peux plus », « je veux arrêter ». Dans le fil et au bilan : un vrai mot, le bon numéro, lu
// d'abord ; aucune baisse de calories proposée à quelqu'un qui ne mange plus ; rien de tout ça ne part au copilote.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { DEMO_SEED } from "../../src/config.js";
import { tsAt } from "../../src/lib/dates.js";
import { foodTalk, foodTalkLine } from "../../src/engine/food-talk.js";
import { lastMessagesFor, dangerIn } from "../../src/views/coach/queue-ai.js";
import { checkinOrder, careBilans, careLine, isOldBilan, leadOf } from "../../src/views/coach/queue-logic.js";
import { checkVocabulary } from "../../src/ai/safety.js";
import { localDictee } from "../../src/ai/fallback.js";
import { HARMED, HARMED_OTHER, HEAVY } from "../ai/hard-moments-corpus.js";

/** @typedef {import("../../src/lib/types.js").World} World */

const DAY = 86400000, NOW = tsAt("2026-12-21", 9, 30, "Europe/Paris");
const DEMO = simulate({ now: NOW, seed: DEMO_SEED });
const flat = (/** @type {unknown} */ s) => String(s ?? "").replace(/[\u00a0\u202f]/g, " ");
/** Rien d'accordé, rien qui félicite ou minimise. */
const WRONG = /prévenu\(e\)|\bfière?\b|\bBonne question\b|\bBravo\b|\bbravo\b|je regarde, et je te réponds|undefined|null|NaN| {2}|\.\.(?!\.)/;

/** @param {string} id @param {string} text @param {World} [w] @param {number} [at] */
const said = (id, text, w = DEMO, at = NOW - 1000) => E.sendMessage(w, { clientId: id, from: "eleve", kind: "texte", text }, at);
/** La réponse prête du coach, dans le fil. @param {string} id @param {string} text @param {World} [w] */
function reply(id, text, w = DEMO) {
  const x = said(id, text, w), mine = E.queue(x, NOW).filter(c => c.clientId === id), card = mine.find(c => c.type === "question") || mine.find(c => c.type === "securite");
  assert.ok(card, `${text} : aucune carte`);
  return flat(E.draftFor(x, card, NOW));
}
/** Un bilan vraiment envoyé par l'élève. @param {string} hard @param {string} [win] @param {string} [id] */
function sent(hard, win = "", id = "julie") {
  const c = DEMO.clients.find(x => x.id === id);
  assert.ok(c);
  const wk = E.currentCheckin(c, "2026-12-21").week;
  const bare = { ...DEMO, checkins: DEMO.checkins.filter(x => !(x.clientId === id && x.week === wk)), messages: DEMO.messages.filter(m => !(m.clientId === id && m.at > NOW - 3 * DAY)) };
  const w = E.submitCheckin(bare, { clientId: id, answers: { energy: 4, sleep: 4, stress: 2, hunger: 2, win, hard } }, NOW - 3600000);
  const chk = w.checkins.find(x => x.clientId === id && x.week === wk);
  assert.ok(chk);
  return { w, chk, draft: flat(E.draftFor(w, /** @type {any} */ ({ type: "bilan", clientId: id, ref: { checkinId: chk.id } }), NOW)), card: E.queue(w, NOW).find(x => x.type === "bilan") };
}

test("dans le fil : chaque moment délicat a son mot, avec le bon relais", () => {
  /** @type {Record<string, RegExp>} */
  const WANT = { absentes: /médecin ou (?:une|ta) sage-femme|médecin/, douloureuses: /médecin/, manger: /médecin/, alcool: /0 980 980 930/, corps: /médecin|Je suis là/, grossir: /médecin|ensemble/, arreter: /t'appeler|appelle|décid/, trop: /t'appeler|appel|lever le pied|alléger|souffl/, perdue: /Commencer|une chose à la fois/ };
  for (const [kind, list] of Object.entries(HEAVY)) for (const text of list) {
    const got = reply("julie", text);
    assert.match(got, WANT[kind], `${kind} · ${text} : ${got}`);
    assert.doesNotMatch(got, WRONG, `${kind} · ${text} : ${got}`);
    assert.ok(checkVocabulary(got).ok, `${text} : ${JSON.stringify(checkVocabulary(got).found)}`);
    assert.ok(got.length <= 620, `${text} : ${got.length}`);
    if (kind === "manger" || kind === "absentes") assert.doesNotMatch(got, /\bkcal|calories|déficit|\d kg/, text);
  }
});

test("violences, dans le fil : jamais « bonne question », le bon numéro selon l'âge et la situation, et l'élève décide", () => {
  for (const text of HARMED) {
    const got = reply("julie", text);
    assert.match(got, /3919|\b17\b|116 006/, `${text} : ${got}`);
    assert.doesNotMatch(got, WRONG, `${text} : ${got}`);
    assert.doesNotMatch(got, /je préviens|j'appelle (?:la|les)|je vais (?:prévenir|appeler)/, text);
  }
  for (const text of HARMED_OTHER) assert.match(reply("julie", text), /17|3919|119/, text);
  assert.match(reply("julie", "mon mari me frappe"), /3919/);
  assert.match(reply("antoine", "ma femme me frappe"), /116 006/);
  const young = E.updateClient(DEMO, { clientId: "julie", patch: { birthYear: 2010 } }, NOW - 5000);
  assert.match(reply("julie", "mon père me tape", young), /119/);
  assert.match(reply("julie", "il est en train de me frapper"), /\b17\b.*114|114.*\b17\b/);
});

test("au bilan : lu d'abord, et la réponse prête commence par là", () => {
  /** @type {[string, RegExp][]} */
  const CASES = [["mon mari me frappe", /3919/], ["je pleure tous les soirs", /3114|appel/], ["j'ai plus mes règles depuis trois mois", /médecin/], ["je saute des repas", /médecin/], ["je bois tous les soirs", /0 980 980 930/], ["j'en peux plus", /appel/], ["je déteste mon corps", /médecin|là/], ["je veux arrêter", /t'appeler|on en parle/], ["je peux plus poser le pied", /médecin aujourd'hui/], ["il me frappe", /3919/], ["jen peux plus", /appel/]];
  for (const [hard, want] of CASES) {
    const { w, chk, draft, card } = sent(hard);
    assert.match(draft, want, `${hard} : ${draft}`);
    assert.doesNotMatch(draft, /Rien à redire|[Bb]ravo|Belle semaine/, `${hard} : ${draft}`);
    assert.ok(card && /à lire d'abord/.test(flat(card.why)), `${hard} : ${card && card.why}`);
    const cards = E.queue(w, NOW);
    assert.ok(careBilans(cards).has(chk.id), hard);
    // Le parcours des bilans l'ouvre avant ceux qui vont bien.
    const order = checkinOrder(E.pendingCheckins(w), cards), calm = order.filter(id => id !== chk.id && !careBilans(cards).has(id) && !cards.some(c => c.type === "securite" && c.clientId === id.split("_")[1]));
    assert.ok(calm.every(id => order.indexOf(chk.id) < order.indexOf(id)), `${hard} : ${order.join(" ")}`);
  }
  for (const hard of ["", "les squats", "j'ai posé le pied à terre deux fois en vélo", "le manque de temps"]) assert.ok(!careBilans(E.queue(sent(hard).w, NOW)).has(sent(hard).chk.id), hard);
});

test("au bilan : ce qui pèse passe avant la victoire et les chiffres ; aucune félicitation à qui ne mange plus ou n'aime plus son corps", () => {
  const WIN = "J'ai tenu mes séances";
  for (const [hard, food] of /** @type {[string, boolean][]} */ ([["je ne mange presque plus rien depuis dix jours", true], ["mes règles ont disparu depuis 4 mois", true], ["je déteste mon corps", true], ["j'ai peur de regrossir", true],
    ["j'en peux plus", false], ["je veux arrêter", false], ["je bois tous les soirs", false]])) {
    const { draft } = sent(hard, WIN), at = draft.toLowerCase().indexOf(hard);
    assert.match(draft, /^(?:Julie, j'ai bien lu ton bilan de la semaine du 14 décembre, et je commence par ce qui compte le plus\.|Merci pour ton bilan de la semaine du 14 décembre, Julie\. Avant les chiffres, toi\.) Tu m'as écrit/, draft);
    assert.ok(at > 0 && at < draft.indexOf(WIN), draft);
    assert.doesNotMatch(draft.slice(0, at), /séances? sur|[Bb]ravo|poids/, draft);
    if (food) assert.doesNotMatch(draft, /ça compte|[Bb]ravo|fait plaisir|séances? sur/, draft);
    else assert.match(draft, /ça compte/, draft);
    assert.ok(!/(on en parle ensemble).*\1/.test(draft), draft);
  }
  // Une victoire sur la balance ne se relit pas à quelqu'un qui saute ses repas ; rien d'inventé quand il n'y a pas de victoire.
  assert.doesNotMatch(sent("je saute des repas", "J'ai perdu 2 kilos").draft, /2 kilos/);
  assert.doesNotMatch(sent("je saute des repas").draft, /J'ai aussi lu/);
  assert.equal((sent("les squats", "j'en peux plus").draft.match(/ Et /g) || []).length, 1, "une seule reprise quand une difficulté suit");
  // Être perdu, ou des règles douloureuses : la semaine se dit d'abord, comme d'habitude.
  for (const hard of ["je suis complètement perdue", "mes règles me font super mal"]) assert.match(sent(hard, WIN).draft, /^[^.]*3 séances sur 3/, hard);
});

test("un bilan à lire d'abord : une seule règle pour la carte, le bandeau et le parcours ; un bilan seul porte le bon titre", () => {
  const c = /** @type {any} */ (E.clientOf(DEMO, "julie"));
  /** @type {[string, string][]} */
  const CASES = [["mon mari me frappe", "violence"], ["j'ai la tête qui tourne depuis mardi", "sante"], ["je peux plus poser le pied", "sante"], ["je pleure tous les soirs", "mot"], ["je mange presque plus rien", "mot"], ["je veux arrêter", "mot"], ["mes règles me font super mal", ""], ["les squats", ""], ["", ""]];
  for (const [hard, want] of CASES) {
    const { w, chk } = sent(hard);
    assert.equal(E.bilanFirst(chk, c, "2026-12-21"), want, hard);
    // Ce bilan seul dans la file, puis à deux, puis groupé : signalé pareil, et jamais « Bilan de false ».
    for (const others of [0, 1, 9]) {
      const rest = w.checkins.filter(k => k.status === "a_valider" && k.id !== chk.id).slice(0, others).map(k => k.id);
      const x = { ...w, checkins: w.checkins.filter(k => k.status !== "a_valider" || k.id === chk.id || rest.includes(k.id)) }, cards = E.queue(x, NOW), mine = cards.filter(k => k.type === "bilan");
      assert.equal(careBilans(cards).has(chk.id), !!want, `${hard} · ${others} autres`);
      assert.equal(leadOf(x, chk, NOW), want);
      if (!others) assert.equal(flat(mine[0].title), "Bilan de Julie à valider");
      for (const k of mine) assert.doesNotMatch(`${k.title} ${k.why}`, /\b(?:true|false|undefined|null|NaN)\b/);
      if (others > 2) assert.equal(/parle de santé/.test(flat(mine[0].why)), want === "sante", flat(mine[0].why));
    }
  }
  assert.equal(careLine(["Julie"], false), "Julie a écrit quelque chose d'important : à lire d'abord");
  assert.equal(careLine(["Julie", "Antoine"], false), "2 ont écrit quelque chose d'important : à lire d'abord");
});

test("retour de vacances : un bilan délicat ne part jamais avec « Archiver sans réponse », même vieux", () => {
  const late = NOW + 14 * DAY;
  assert.equal(isOldBilan(sent("les squats").w, sent("les squats").chk, late), true);
  for (const hard of ["mon mari me frappe", "je mange presque plus rien", "j'ai la tête qui tourne depuis mardi"]) assert.equal(isOldBilan(sent(hard).w, sent(hard).chk, late), false, hard);
});

test("ce que l'écran du bilan en dit au coach, et ce que le copilote ne lit pas", () => {
  const { w, chk } = sent("je mange presque plus rien"), c = /** @type {any} */ (E.clientOf(w, "julie")), told = E.checkinTold(chk, c, "2026-12-21");
  assert.ok(told && told.kind === "lourd" && told.heavy === "manger");
  assert.ok(E.toldQuiet(told));
  const n = E.toldNotice(told, c);
  assert.ok(n && /appel/.test(n.title) && /sans bravo ni chiffre de poids/.test(n.text));
  assert.equal(E.checkinTold(/** @type {any} */ ({ answers: { win: "3 séances", hard: "les squats" } }), c, "2026-12-21"), null);
});

test("il ne mange plus, ou n'a plus ses règles : aucune baisse de calories, et le coach sait pourquoi", () => {
  const today = "2026-12-21", cuts = (/** @type {World} */ w, at = NOW) => E.openProposals(w, /** @type {any} */ (E.clientOf(w, "antoine")), at === NOW ? today : "2027-01-12").filter(d => d.kind === "calories" && /−/.test(d.title));
  assert.equal(cuts(DEMO).length, 1, "la démo propose bien une baisse à Antoine");
  for (const text of ["je mange presque plus rien", "je me prive toute la journée", "jarrive plus à manger", "j'ai plus mes règles depuis trois mois"]) {
    const w = said("antoine", text), c = /** @type {any} */ (E.clientOf(w, "antoine")), talk = foodTalk(w, c, NOW);
    assert.equal(cuts(w).length, 0, text);
    assert.ok(talk && talk.text === text);
    assert.match(flat(foodTalkLine(c, talk)), /Antoine t'a écrit «.*» le 21 déc\. : l'app ne propose aucune baisse de calories pour le moment\. Tu gardes la main sur sa cible\./);
    const chk = w.checkins.find(x => x.clientId === "antoine" && x.status === "a_valider");
    assert.ok(chk && !E.checkinDecisions(w, chk).some(d => d.kind === "calories"), text);
    assert.equal(foodTalk(w, c, NOW + 20 * DAY)?.text, text, "encore, vingt jours après");
    assert.equal(foodTalk(w, c, NOW + 22 * DAY), null, "plus au bout de trois semaines");
  }
  // Un message ordinaire, ou dit seulement à l'assistant, ne change rien.
  assert.equal(cuts(said("antoine", "séance faite")).length, 1);
  assert.equal(foodTalk(DEMO, /** @type {any} */ (E.clientOf(DEMO, "antoine")), NOW), null);
  assert.equal(foodTalk({ ...DEMO, assistant: { antoine: [{ id: "a1", q: "je mange presque plus rien", at: NOW }] } }, /** @type {any} */ (E.clientOf(DEMO, "antoine")), NOW), null);
});

test("rien de délicat ne part au copilote : ni le message, ni ceux d'avant, même des jours après", () => {
  for (const text of ["je mange presque plus rien", "j'ai plus mes règles", "je bois tous les soirs", "je déteste mon corps"]) {
    let w = said("julie", text, DEMO, NOW - 3 * DAY);
    w = said("julie", "tu me conseilles quoi comme gants ?", w);
    const sentOut = JSON.stringify(lastMessagesFor(w, "julie", NOW));
    assert.ok(!sentOut.includes(text), text);
    assert.match(sentOut, /gants/);
  }
  const ctx = (/** @type {{from: string, text: string}[]} */ lastMessages) => ({ ctx: { firstName: "Julie", lastMessages } });
  assert.equal(dangerIn("brouillon", ctx([{ from: "eleve", text: "mon mari me frappe" }]))?.kind, "violence");
  assert.equal(dangerIn("brouillon", ctx([{ from: "eleve", text: "il minterdit de sortir" }]))?.kind, "violence");
  assert.equal(dangerIn("brouillon", ctx([{ from: "coach", text: "Appelle le 3919, jour et nuit." }, { from: "eleve", text: "merci" }]))?.kind, "violence", "le coach en parle déjà");
  assert.equal(dangerIn("brouillon", ctx([{ from: "eleve", text: "séance faite !" }])), null);
});

test("le pied ne se pose plus : dictée, fil et bilan disent de le montrer aujourd'hui", () => {
  const r = localDictee("séance faite, mais je peux plus poser le pied", { firstName: "Julie", coachFirstName: "Léa", level: "complet", date: "2026-12-21" });
  assert.ok(r.actions.some(a => a.type === "note_coach" || (a.type === "forme" && a.pain)), JSON.stringify(r.actions));
  assert.match(reply("julie", "je peux plus poser le pied"), /médecin aujourd'hui/);
});

test("mal au ventre : du repos et ce qui se montre le jour même, jamais la réponse d'une cheville", () => {
  for (const text of ["j'ai mal au ventre", "mal à l'estomac depuis hier", "j'ai des crampes au ventre", "ventre gonflé et j'ai mal au ventre"]) {
    const got = reply("julie", text);
    assert.match(got, /[Rr]epos.*petites gorgées.*médecin aujourd'hui/, `${text} : ${got}`);
    assert.doesNotMatch(got, /froid|mouvements sans douleur|t'en servir/, `${text} : ${got}`);
  }
  assert.match(reply("julie", "j'ai trop mal au ventre"), /médecin aujourd'hui.*appelle le 15/);
  // Un ventre dur : la maternité seulement si une grossesse est dite ou connue.
  assert.doesNotMatch(reply("antoine", "mon ventre est dur et j'ai mal"), /maternité|sage-femme/);
  assert.match(reply("julie", "je suis enceinte, mon ventre est dur et j'ai mal"), /maternité/);
  // Les abdos sont un muscle ; un ventre gonflé, un repas qui passe mal ; une diarrhée, du repos.
  assert.match(reply("julie", "j'ai mal au ventre quand je fais les abdos"), /gêne aux abdos/);
  for (const text of ["j'ai le ventre gonflé", "je suis ballonnée", "j'ai des gaz"]) assert.match(reply("julie", text), /boissons? gazeuses?/, text);
  assert.match(reply("julie", "je suis constipée"), /légumes.*pharmacien/);
  assert.match(reply("julie", "j'ai la diarrhée"), /Repose-toi/i);
  // Au bilan.
  assert.match(sent("mal au ventre toute la semaine").draft, /pas de séance.*petites gorgées|note ce que tu as mangé/);
  assert.match(sent("mon ventre gonflé").draft, /boissons gazeuses|ce que tu as mangé/);
  assert.match(sent("le déménagement").draft, /cartons|rien à rattraper/);
});
