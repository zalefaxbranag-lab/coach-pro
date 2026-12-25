// @ts-check
// Deux téléphones reliés n'ont pas toujours la même heure (l'ordinateur du coach, un téléphone réglé à la main) : une réponse se range
// après ce qu'elle suit, la question d'un élève dont le téléphone retarde reste une question, et rien n'attend « dans le futur ».
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Message} Message */
const NOW = tsAt("2026-12-21", 9, 30, "Europe/Paris"), MIN = 60000;
const START = simulate({ seed: 20261220, now: NOW });
const ASK = "Je peux remplacer le squat par autre chose ?";

/** @param {World} w @param {'eleve'|'coach'} from @param {string} text @param {number} at */
const say = (w, from, text, at) => E.sendMessage(w, { clientId: "julie", from, kind: "texte", text }, at);
/** Les derniers mots échangés avec Julie, dans l'ordre où ils se lisent. @param {World} w @param {number} n */
const read = (w, n) => w.messages.filter(m => m.clientId === "julie" && m.kind === "texte").sort((a, b) => a.at - b.at).slice(-n).map(m => m.text);
/** @param {World} w @param {number} now */
const card = (w, now) => E.queue(w, now).find(c => c.clientId === "julie" && c.type === "question");
/** @param {World} w */
const last = w => /** @type {Message} */ (w.messages.at(-1));

test("son téléphone retarde de 3 minutes : sa question vient après le mot du coach, et attend sa réponse", () => {
  const w1 = say(START, "coach", "Ta séance s'est bien passée ?", NOW + 10 * MIN);
  const w2 = say(w1, "eleve", ASK, NOW + 11 * MIN - 3 * MIN);
  assert.deepEqual(read(w2, 2), ["Ta séance s'est bien passée ?", ASK]);
  assert.ok(card(w2, NOW + 12 * MIN), "le coach a sa carte");
});

test("son téléphone avance d'une heure : la question se montre tout de suite, se lit, et la réponse la ferme", () => {
  const w1 = say(START, "eleve", ASK, NOW + 70 * MIN), now = NOW + 11 * MIN;
  const q = card(w1, now);
  assert.ok(q, "sans attendre une heure");
  const seen = E.markSeen(w1, { clientId: "julie", by: "coach" }, now);
  assert.ok(seen.messages.filter(m => m.clientId === "julie" && m.from === "eleve").every(m => m.seenAt && m.seenAt >= m.at), "ouvert, lu : la pastille tombe, et « Vu » n'est jamais avant l'envoi");
  const w2 = say(w1, "coach", "Oui, prends la presse.", now);
  assert.deepEqual(read(w2, 2), [ASK, "Oui, prends la presse."]);
  assert.equal(card(w2, now + MIN), undefined);
  assert.equal(card(w2, NOW + 90 * MIN), undefined, "ni quand son heure à elle arrive");
});

test("trois mots de suite d'un téléphone qui retarde : chacun son heure, le même ordre partout", () => {
  let w = say(START, "coach", "Tout va bien ?", NOW + 30 * MIN);
  for (const x of ["Oui !", "Une chose encore.", ASK]) w = say(w, "eleve", x, NOW + 5 * MIN);
  const other = { ...w, messages: [...w.messages].reverse() }; // un autre appareil les reçoit dans un autre ordre
  assert.deepEqual(read(other, 4), ["Tout va bien ?", "Oui !", "Une chose encore.", ASK]);
});

test("répondue depuis sa carte, puis reprise (« Annuler ») : la carte revient, malgré les deux heures", () => {
  const w1 = say(START, "eleve", ASK, NOW + 20 * MIN), now = NOW + 11 * MIN, q = /** @type {any} */ (card(w1, now));
  const w2 = E.resolveCard(w1, q.id, "repondre", now, { text: "Oui, prends la presse." });
  assert.equal(card(w2, now + MIN), undefined);
  const w3 = E.unsend(w2, { clientId: "julie", messageId: last(w2).id, by: "coach" }, now + MIN);
  assert.ok(card(w3, now + MIN), "le geste n'a pas eu lieu");
});

test("une photo du coach, avec un mot, vaut réponse : la carte se ferme, l'élève la reçoit", () => {
  const w1 = say(START, "eleve", ASK, NOW + MIN), q = /** @type {any} */ (card(w1, NOW + 2 * MIN));
  const w2 = E.resolveCard(w1, q.id, "repondre", NOW + 3 * MIN, { photo: true, blobId: "b_1", text: "Le siège au cran 4." });
  assert.equal(card(w2, NOW + 4 * MIN), undefined);
  assert.deepEqual([last(w2).kind, last(w2).from, last(w2).blobId, last(w2).text, "sec" in last(w2)], ["photo", "coach", "b_1", "Le siège au cran 4.", false]);
});

test("un mot à tout le monde part à la même heure partout, même si un téléphone avance", () => {
  const w1 = say(START, "eleve", "Coucou", NOW + 5 * MIN);
  const ids = w1.clients.filter(c => c.status === "actif").map(c => c.id), w2 = E.broadcast(w1, { clientIds: ids, text: "Salle fermée jeudi." }, NOW + MIN);
  const sent = w2.messages.filter(m => m.broadcast && m.text === "Salle fermée jeudi.");
  assert.equal(sent.length, ids.length);
  assert.equal(new Set(sent.map(m => m.at)).size, 1);
  assert.equal(read(w2, 1)[0], "Salle fermée jeudi.");
});

test("une horloge fausse de plus de deux heures ne dérègle pas celle de l'autre", () => {
  const w1 = say(START, "eleve", "Coucou", NOW + 300 * MIN), w2 = say(w1, "coach", "Salut !", NOW + MIN);
  assert.equal(last(w2).at, NOW + MIN);
});
