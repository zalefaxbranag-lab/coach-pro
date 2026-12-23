// @ts-check
// Un message déjà envoyé (#127) : retiré tant que l'autre ne l'a pas ouvert, effacé du téléphone de l'élève ; ce qu'il avait réglé
// chez le coach revient. Démo au lundi 21 décembre 2026, 9 h 30.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { gesturesOf } from "../../src/engine/follow.js";
import { simulate } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";
import { pushAssistant } from "../../src/lib/store.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Message} Message */
const NOW = tsAt("2026-12-21", 9, 30, "Europe/Paris"), MIN = 60000;
const START = simulate({ seed: 20261220, now: NOW });

/** @param {World} w @param {string} id @param {string} text @param {number} at @param {'eleve'|'coach'} [from] @param {any} [more] */
const say = (w, id, text, at, from = "eleve", more = {}) => E.sendMessage(w, { clientId: id, from, kind: "texte", text, ...more }, at);
/** Le dernier message de cet élève ou de son coach. @param {World} w @param {string} id @param {string} from @returns {Message} */
const last = (w, id, from) => /** @type {Message} */ (w.messages.filter(m => m.clientId === id && m.from === from && m.kind !== "reaction" && m.kind !== "evenement").at(-1));
/** @param {World} w @param {string} id @param {string} type @param {number} now */
const card = (w, id, type, now) => E.queue(w, now).find(c => c.clientId === id && c.type === type);
/** @param {World} w @param {string} id */
const has = (w, id) => w.messages.some(m => m.id === id);

test("parti au mauvais élève : le message disparaît, et la question attend de nouveau sa réponse", () => {
  const w1 = say(START, "julie", "Je peux remplacer le squat par autre chose ?", NOW + MIN);
  const q = /** @type {any} */ (card(w1, "julie", "question", NOW + 2 * MIN));
  const w2 = E.resolveCard(w1, q.id, "repondre", NOW + 3 * MIN, { text: "À jeudi, Karim !" });
  assert.equal(card(w2, "julie", "question", NOW + 4 * MIN), undefined, "répondue");
  const m = last(w2, "julie", "coach");
  assert.equal(m.text, "À jeudi, Karim !");
  assert.equal(E.unsendState(w2, m, "coach"), "ok");
  const w3 = E.unsend(w2, { clientId: "julie", messageId: m.id, by: "coach" }, NOW + 5 * MIN);
  assert.ok(!has(w3, m.id), "le message n'est plus nulle part");
  assert.ok(!JSON.stringify(w3).includes("À jeudi, Karim"), "ses mots non plus");
  assert.equal(/** @type {any} */ (card(w3, "julie", "question", NOW + 6 * MIN)).id, q.id, "la même carte revient");
  assert.equal(w3.messages.length, w1.messages.length);
  assert.ok(!(w3.cards || {})[q.id], "aucune trace de réponse");
});

test("une relance retirée : la carte revient, et l'app ne dit plus « relance envoyée » ; celle d'avant reste dite", () => {
  const c = /** @type {any} */ (E.queue(START, NOW).find(x => x.type === "decrochage"));
  const w1 = E.resolveCard(START, c.id, "relancer", NOW + MIN, { text: "Coucou, comment tu vas ?" }), m = last(w1, c.clientId, "coach");
  assert.ok(gesturesOf(/** @type {any} */ (w1.cards)[c.id]).length, "le geste est dit");
  const w2 = E.unsend(w1, { clientId: c.clientId, messageId: m.id, by: "coach" }, NOW + 2 * MIN);
  assert.ok(E.queue(w2, NOW + 3 * MIN).some(x => x.id === c.id), "la carte revient");
  assert.ok(!(w2.cards || {})[c.id]);
  // Deux relances : la seconde retirée, la première reste.
  const s = /** @type {any} */ (w1.cards)[c.id], early = NOW - 5 * 864e5;
  const twice = { ...w1, cards: { ...w1.cards, [c.id]: { ...s, log: [{ at: early, how: "relancer" }, ...s.log] } } };
  const back = /** @type {any} */ (E.unsend(twice, { clientId: c.clientId, messageId: m.id, by: "coach" }, NOW + 2 * MIN).cards)[c.id];
  assert.deepEqual(back.log.map((/** @type {any} */ g) => g.at), [early]);
  assert.equal(back.done, early);
});

test("la réponse à un bilan, retirée : le bilan est de nouveau à valider, sans rien perdre de ce que l'élève a écrit", () => {
  const chk = /** @type {any} */ (START.checkins.find(k => k.status === "a_valider" && k.clientId === "thomas"));
  for (const reply of [{ kind: "texte", text: "Bravo pour ta semaine !" }, { kind: "vocal", blobId: "b-1", sec: 12 }]) {
    const w1 = E.validateCheckin(START, { checkinId: chk.id, reply }, NOW + MIN), m = last(w1, chk.clientId, "coach");
    assert.equal(/** @type {any} */ (w1.checkins.find(k => k.id === chk.id)).status, "valide");
    const w2 = E.unsend(w1, { clientId: chk.clientId, messageId: m.id, by: "coach" }, NOW + 2 * MIN), was = /** @type {any} */ (w2.checkins.find(k => k.id === chk.id));
    assert.equal(was.status, "a_valider");
    assert.ok(!("reply" in was) && !("validatedAt" in was));
    assert.deepEqual(was.answers, chk.answers);
    // « 5 bilans à valider » : la carte change avec chaque bilan validé, et redevient la même.
    const group = (/** @type {World} */ w) => E.queue(w, NOW + 3 * MIN).find(c => c.type === "bilan")?.id;
    assert.notEqual(group(w1), group(START));
    assert.equal(group(w2), group(START), "la carte des bilans est revenue comme avant");
  }
});

test("lu, ou pas de sa main : il reste, et le monde ne bouge pas", () => {
  const w1 = say(START, "julie", "On se voit mardi.", NOW + MIN, "coach"), m = last(w1, "julie", "coach");
  const seen = E.markSeen(w1, { clientId: "julie", by: "eleve" }, NOW + 2 * MIN);
  assert.equal(E.unsendState(seen, last(seen, "julie", "coach"), "coach"), "lu");
  assert.equal(E.unsend(seen, { clientId: "julie", messageId: m.id, by: "coach" }, NOW + 3 * MIN), seen);
  assert.equal(E.unsendState(w1, m, "eleve"), "", "le message de l'autre");
  assert.equal(E.unsend(w1, { clientId: "julie", messageId: m.id, by: "eleve" }, NOW + 3 * MIN), w1);
  for (const bad of [null, {}, { clientId: "julie" }, { clientId: "karim", messageId: m.id, by: "coach" }, { clientId: "julie", messageId: m.id }, { clientId: "julie", messageId: "x", by: "coach" }]) {
    assert.equal(E.unsend(w1, bad, NOW + 3 * MIN), w1, JSON.stringify(bad));
  }
  assert.equal(E.unsend(w1, { clientId: "julie", messageId: m.id, by: "coach" }, NaN), w1);
  const event = w1.messages.find(x => x.kind === "evenement");
  assert.equal(E.unsendState(w1, event, "eleve"), "", "une annonce de l'app n'est pas un message");
});

test("l'élève regrette un mot pas encore lu : il disparaît aussi chez le coach, avec ses réactions", () => {
  const w1 = say(START, "julie", "J'ai envie de tout plaquer…", NOW + MIN), m = last(w1, "julie", "eleve");
  assert.ok(card(w1, "julie", "question", NOW + 2 * MIN));
  const liked = E.react(w1, { id: "r1", clientId: "julie", from: "eleve", emoji: "👍", messageId: m.id }, NOW + 2 * MIN);
  const w2 = E.unsend(liked, { clientId: "julie", messageId: m.id, by: "eleve" }, NOW + 3 * MIN);
  assert.ok(!has(w2, m.id) && !w2.messages.some(x => x.replyTo === m.id));
  assert.equal(card(w2, "julie", "question", NOW + 4 * MIN), undefined, "plus de carte");
});

test("effacé de son téléphone seulement : l'élève ne le voit plus, le coach garde tout", () => {
  const w1 = say(START, "julie", "Mon mari me frappe.", NOW + MIN), m = last(w1, "julie", "eleve");
  const liked = E.react(E.markSeen(w1, { clientId: "julie", by: "coach" }, NOW + 2 * MIN), { id: "r1", clientId: "julie", from: "eleve", emoji: "❤️", messageId: m.id }, NOW + 2 * MIN);
  const w2 = E.hideMessage(liked, { clientId: "julie", messageId: m.id }, NOW + 3 * MIN);
  assert.ok(has(w2, m.id), "le coach l'a toujours");
  assert.ok(card(w2, "julie", "question", NOW + 4 * MIN), "et sa carte aussi");
  const shown = E.shownMessages(w2.messages);
  assert.ok(!shown.some(x => x.id === m.id || x.replyTo === m.id), "ni le message, ni la réaction posée dessus");
  assert.equal(shown.length, w2.messages.length - 2);
  assert.equal(E.hideMessage(w2, { clientId: "julie", messageId: m.id }, NOW + 5 * MIN), w2, "deux fois : rien de plus");
  // Un message du coach aussi.
  const w3 = say(w2, "julie", "Le 3919 répond jour et nuit.", NOW + 6 * MIN, "coach"), r = last(w3, "julie", "coach");
  assert.ok(!E.shownMessages(E.hideMessage(w3, { clientId: "julie", messageId: r.id }, NOW + 7 * MIN).messages).some(x => x.id === r.id));
  assert.equal(E.shownMessages(START.messages), START.messages, "rien d'effacé : la même liste");
});

test("la réponse à un bilan, effacée du téléphone : le bilan la dit effacée, le coach la garde, et « Annuler » n'a qu'un geste à défaire", () => {
  const chk = /** @type {any} */ (START.checkins.find(k => k.clientId === "karim" && k.status === "a_valider"));
  const w1 = E.validateCheckin(START, { checkinId: chk.id, reply: { kind: "texte", text: "On garde le cap, Karim." } }, NOW + MIN), m = last(w1, "karim", "coach");
  const w2 = E.hideMessage(w1, { clientId: "karim", messageId: m.id }, NOW + 2 * MIN), k2 = /** @type {any} */ (w2.checkins.find(k => k.id === chk.id));
  assert.equal(k2.replyHidden, NOW + 2 * MIN);
  assert.equal(k2.reply.text, "On garde le cap, Karim.", "chez le coach, rien ne change");
  assert.equal(k2.status, "valide");
  assert.ok(w1.checkins.every(k => !k.replyHidden), "le monde d'avant est intact");
  // Un autre message effacé ne touche aucun bilan ; sur le téléphone d'un élève invité, la réponse part vraiment.
  const w3 = E.hideMessage(w1, { clientId: "karim", messageId: /** @type {any} */ (w1.messages.find(x => x.clientId === "karim" && x.from === "eleve" && x.kind === "texte")).id }, NOW + 2 * MIN);
  assert.equal(w3.checkins, w1.checkins);
  const away = E.hideMessage(/** @type {any} */ ({ ...w1, me: { clientId: "inv-karim" } }), { clientId: "karim", messageId: m.id }, NOW + 2 * MIN);
  assert.ok(!JSON.stringify(away).includes("On garde le cap, Karim"));
});

test("téléphone d'un élève invité : c'était le seul exemplaire, il disparaît pour de bon", () => {
  const w0 = /** @type {World} */ ({ ...START, clients: START.clients.map(c => (c.id === "julie" ? { ...c, id: "inv-1" } : c)), messages: [], me: { clientId: "inv-1" } });
  const w1 = say(w0, "inv-1", "Je ne vais pas bien.", NOW + MIN), m = last(w1, "inv-1", "eleve");
  assert.ok(!has(E.hideMessage(w1, { clientId: "inv-1", messageId: m.id }, NOW + 2 * MIN), m.id));
});

test("un message qui a prévenu d'un signe grave ne se retire pas : il s'efface seulement du téléphone", () => {
  const w1 = say(START, "julie", "J'ai une douleur dans la poitrine.", NOW + MIN), m = last(w1, "julie", "eleve");
  const w2 = E.reportAlert(w1, { clientId: "julie", kind: "coeur", source: "texte", note: m.text, quoted: true, msgId: m.id }, NOW + MIN + 1);
  assert.notEqual(w2, w1, "alerte levée");
  assert.equal(E.unsendState(w2, m, "eleve"), "alerte");
  assert.equal(E.unsend(w2, { clientId: "julie", messageId: m.id, by: "eleve" }, NOW + 2 * MIN), w2);
  assert.ok(E.hideMessage(w2, { clientId: "julie", messageId: m.id }, NOW + 2 * MIN).messages.find(x => x.id === m.id)?.hiddenAt);
});

test("une grossesse dite, puis retirée : l'app reste prudente, et le coach n'en sait rien", () => {
  const w1 = say(START, "julie", "Je suis enceinte de trois mois.", NOW + MIN), m = last(w1, "julie", "eleve");
  const mum = (/** @type {World} */ w) => /** @type {any} */ (E.clientOf(w, "julie"));
  assert.ok(E.toldMother(mum(w1)), "le coach le sait");
  const w2 = E.unsend(w1, { clientId: "julie", messageId: m.id, by: "eleve" }, NOW + 2 * MIN);
  assert.ok(!E.toldMother(mum(w2)), "plus maintenant");
  assert.ok(E.isMother(mum(w2)), "ses séances restent douces");
  // Dit aussi dans un autre message : il le sait.
  const twice = say(w1, "julie", "Je te confirme, je suis bien enceinte !", NOW + 2 * MIN), one = /** @type {Message} */ (twice.messages.find(x => x.id === m.id));
  assert.ok(E.toldMother(mum(E.unsend(twice, { clientId: "julie", messageId: one.id, by: "eleve" }, NOW + 3 * MIN))));
});

test("un message groupé faux : retiré partout où personne ne l'a ouvert", () => {
  const w1 = E.broadcast(START, { clientIds: ["julie", "karim", "sophie"], text: "Pas de séance jeudi." }, NOW + MIN);
  const seen = E.markSeen(w1, { clientId: "karim", by: "eleve" }, NOW + 2 * MIN), m = last(seen, "julie", "coach");
  assert.deepEqual(E.unseenCopies(seen, m).map(x => x.clientId).sort(), ["julie", "sophie"]);
  assert.deepEqual(E.unseenCopies(seen, last(START, "julie", "coach")), [], "un message à une seule personne");
  const w2 = E.unsendAll(seen, { clientId: "julie", messageId: m.id }, NOW + 3 * MIN);
  assert.deepEqual(w2.messages.filter(x => x.text === "Pas de séance jeudi.").map(x => x.clientId), ["karim"]);
  const one = E.unsend(seen, { clientId: "julie", messageId: m.id, by: "coach" }, NOW + 3 * MIN);
  assert.deepEqual(one.messages.filter(x => x.text === "Pas de séance jeudi.").map(x => x.clientId).sort(), ["karim", "sophie"], "à une seule personne : les autres le gardent");
});

test("« Transmis à Léa » retiré : la question de l'assistant peut l'être de nouveau", () => {
  const w0 = pushAssistant(START, "julie", /** @type {any} */ ({ id: "t1", at: NOW, q: "Je peux courir demain ?", a: "Demande à Léa.", toCoach: true }));
  const w1 = say({ ...w0, assistant: { ...w0.assistant, julie: /** @type {any} */ (w0.assistant).julie.map((/** @type {any} */ t) => ({ ...t, sentAt: NOW + MIN })) } }, "julie", "Je peux courir demain ?", NOW + MIN, "eleve", { toCoach: true });
  const w2 = E.unsend(w1, { clientId: "julie", messageId: last(w1, "julie", "eleve").id, by: "eleve" }, NOW + 2 * MIN);
  assert.equal(/** @type {any} */ (w2.assistant).julie.at(-1).sentAt, undefined);
});

test("la réponse au bilan lue sur la page du bilan devient « vue », elle seule", () => {
  const chk = /** @type {any} */ (START.checkins.find(k => k.status === "a_valider")), id = chk.clientId;
  const w1 = say(E.validateCheckin(START, { checkinId: chk.id, reply: { kind: "texte", text: "Bravo !" } }, NOW + MIN), id, "Au fait, à jeudi.", NOW + 2 * MIN, "coach");
  const w2 = E.markSeen(w1, { clientId: id, by: "eleve", refId: chk.id }, NOW + 3 * MIN), mine = w2.messages.filter(m => m.clientId === id && m.from === "coach" && m.at > NOW);
  assert.deepEqual(mine.map(m => [m.text, !!m.seenAt]), [["Bravo !", true], ["Au fait, à jeudi.", false]]);
  assert.equal(E.markSeen(w2, { clientId: id, by: "eleve", refId: chk.id }, NOW + 4 * MIN), w2);
});

test("l'accueil de l'élève ne montre jamais une réponse à des violences : un autre peut regarder ce téléphone", () => {
  const w1 = say(START, "julie", "Mon mari me frappe.", NOW + MIN), w2 = say(w1, "julie", "Je te crois. Dis-moi quand t'appeler.", NOW + 2 * MIN, "coach");
  assert.equal(E.quietWord(w2, last(w2, "julie", "coach")), true, "après ces mots");
  const w3 = say(START, "julie", "Le 116\u00a0006 répond tous les jours.", NOW + MIN, "coach");
  assert.equal(E.quietWord(w3, last(w3, "julie", "coach")), true, "un numéro d'aide");
  const w4 = say(START, "julie", "Bravo pour ta séance !", NOW + MIN, "coach");
  assert.equal(E.quietWord(w4, last(w4, "julie", "coach")), false);
  const w5 = say(w1, "julie", "Bravo pour ta séance !", NOW + 30 * 864e5, "coach");
  assert.equal(E.quietWord(w5, last(w5, "julie", "coach")), false, "un mois après");
});
