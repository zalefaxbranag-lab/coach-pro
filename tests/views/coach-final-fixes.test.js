// @ts-check
// Finitions côté coach (relecture finale) : « Pas besoin de réponse » vaut partout (CB-12), Activité dit le paiement
// attendu (N-06) et la reprise à confirmer (N-03).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";
import { openQuestion } from "../../src/views/coach/queue-logic.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const TZ = "Europe/Paris";
/** @param {string} key @param {number} h @param {number} [m] */
const T = (key, h, m = 0) => tsAt(key, h, m, TZ);
const MON = "2026-11-02"; // lundi

/** Monde d'un coach sans élève. @param {number} t @returns {World} */
const blank = t => ({ v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } });

/** Inès, invitation ouverte depuis quelques jours (plus « Nouveau »), programme du modèle. @returns {World} */
function ines() {
  const t = T("2026-10-29", 9);
  const w = E.addClient(blank(t), { firstName: "Inès", level: "complet", timezone: TZ, id: "ines", templateId: "tpl-fullbody-debutant" }, t);
  return E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
}

/** @param {World} w @param {string} text @param {number} at @param {'eleve'|'coach'} [from] */
const say = (w, text, at, from = "eleve") => E.sendMessage(w, { clientId: "ines", from, kind: "texte", text }, at);

test("CB-12 : « Pas besoin de réponse » ferme la question dans la liste et la fiche ; un nouveau message la rouvre", () => {
  const at = T(MON, 10);
  let w = say(ines(), "Samedi je suis en déplacement, je décale ma séance ?", at);
  const now = at + 30 * 60000;
  assert.equal(E.clientState(w, "ines", now).sentence, "Inès attend ta réponse.");
  const card = E.queue(w, now).find(c => c.type === "question");
  assert.ok(card);
  assert.equal(openQuestion(w, "ines", now)?.id, card.id);
  // « Pas besoin de réponse » : la carte s'en va, et la liste comme la fiche cessent de dire « attend ta réponse ».
  w = E.resolveCard(w, card.id, "vu", now);
  assert.equal(E.queue(w, now + 60000).some(c => c.type === "question"), false);
  assert.deepEqual(E.unansweredOf(w, "ines", now + 60000), []);
  const st = E.clientState(w, "ines", now + 60000);
  assert.notEqual(st.label, "Question");
  assert.doesNotMatch(st.sentence, /attend ta réponse/);
  assert.equal(openQuestion(w, "ines", now + 60000), null);
  // Un « merci » n'y change rien ; un vrai nouveau message rouvre la question (même règle que la file).
  w = say(w, "Merci !", now + 2 * 60000);
  assert.doesNotMatch(E.clientState(w, "ines", now + 3 * 60000).sentence, /attend ta réponse/);
  w = say(w, "Et pour dimanche, je fais quoi ?", now + 4 * 60000);
  assert.equal(E.clientState(w, "ines", now + 5 * 60000).sentence, "Inès attend ta réponse.");
  const again = E.queue(w, now + 5 * 60000).find(c => c.type === "question");
  assert.ok(again && again.id !== card.id);
  assert.equal(openQuestion(w, "ines", now + 5 * 60000)?.id, again.id);
  // « Plus tard » ne ferme rien : la question attend toujours (la fiche la retrouve, la file la cache jusqu'à l'heure dite).
  w = E.resolveCard(w, again.id, "plus_tard", now + 6 * 60000, { until: now + 3 * 3600000 });
  assert.equal(E.queue(w, now + 7 * 60000).some(c => c.type === "question"), false);
  assert.equal(E.clientState(w, "ines", now + 7 * 60000).sentence, "Inès attend ta réponse.");
  assert.equal(openQuestion(w, "ines", now + 7 * 60000)?.id, again.id);
  // Le coach répond : plus rien n'attend.
  w = say(w, "Décale à dimanche matin, c'est parfait.", now + 8 * 60000, "coach");
  assert.deepEqual(E.unansweredOf(w, "ines", now + 9 * 60000), []);
  assert.equal(openQuestion(w, "ines", now + 9 * 60000), null);
});

test("CB-12 : la file et l'état de l'élève comptent les mêmes messages (photo sans texte comprise, « ok » non)", () => {
  const at = T(MON, 10);
  let w = E.sendMessage(ines(), { clientId: "ines", from: "eleve", kind: "photo", blobId: "b1" }, at);
  assert.equal(E.unansweredOf(w, "ines", at + 60000).length, 1);
  assert.equal(E.clientState(w, "ines", at + 60000).label, "Question");
  assert.ok(E.queue(w, at + 60000).some(c => c.type === "question"));
  w = say(ines(), "ok", at);
  assert.deepEqual(E.unansweredOf(w, "ines", at + 60000), []);
  assert.equal(E.queue(w, at + 60000).some(c => c.type === "question"), false);
});

/* ---------------- N-06 et fin de N-03 : Activité › Par élève ---------------- */

/** @param {string} id @param {string} date @param {number} amount @param {'paye'|'en_attente'|'en_retard'} status */
const pay = (id, date, amount, status = "paye") => ({ id, date, amount, status, label: `Paiement ${id}` });
/** @param {any} o */
const client = o => ({
  hue: 200, birthYear: 1990, sex: "F", level: "complet", goal: { type: "remise_en_forme", label: "Forme" }, since: "2026-01-10", lastName: "Bonnet",
  timezone: TZ, status: "actif", programId: "", consent: { seances: true, forme: true, corps: true, nutrition: true, photos: false, cycle: "rien", grantedAt: 0 },
  health: { answers: {}, date: "", flagged: false, zones: [] }, notes: [], tags: [], weekly: { day: 1 }, ...o,
});
/** Chloé (paiement du 5 janv. en attente, échéance suivante le 5 févr.), Antoine (pause jusqu'au 4 janv.). */
const moneyWorld = () => /** @type {any} */ ({
  v: 1, ns: "demo", createdAt: 0, coach: { ...demoCoach(), word: "élève" },
  clients: [
    client({ id: "chloe", firstName: "Chloé", billing: { formula: "mensuel", price: 130, start: "2026-11-05", nextDue: "2027-02-05",
      payments: [pay("c11", "2026-11-05", 130), pay("c12", "2026-12-05", 130), pay("c01", "2027-01-05", 130, "en_attente")] } }),
    client({ id: "antoine", firstName: "Antoine", lastName: "Garnier", status: "en_pause", pausedUntil: "2027-01-04",
      billing: { formula: "mensuel", price: 220, start: "2026-10-01", nextDue: "2027-01-01", payments: [pay("a12", "2026-12-01", 220)] } }),
  ],
  programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null },
});

test("N-06 : paiement du 5 janv. en attente, vu le 6 : « 130 € attendus depuis hier (5 janv.) », puis l'échéance suivante", async () => {
  const { activityOf, awaitedWords, nextAfterOwed } = await import("../../src/views/coach/activity-data.js");
  const { rowSub, dueText, payBadge } = await import("../../src/views/coach/activity.js");
  const today = "2027-01-06";
  const a = activityOf(moneyWorld(), T(today, 10));
  const r = a.rows.find(x => x.client.id === "chloe");
  assert.ok(r);
  assert.equal(r.owed?.date, "2027-01-05");
  assert.equal(awaitedWords(r, today), "130\u00a0€ attendus depuis hier (5 janv.)");
  assert.equal(nextAfterOwed(r, today), "ven. 5 févr.");
  const sub = rowSub(r, today);
  // La date d'échéance reste d'un seul tenant (iPhone SE : elle passe entière à la ligne, N-07).
  assert.equal(sub, "130\u00a0€ attendus depuis hier (5\u00a0janv.) · puis échéance ven.\u00a05\u00a0févr.");
  assert.equal(payBadge(r, today)?.label, "En attente");
  // Jamais une échéance future seule à côté d'un badge qui parle d'hier.
  assert.doesNotMatch(sub, /^130\u00a0€\/mois · échéance/);
  assert.match(String(dueText(r, today)), /^130\u00a0€ attendus depuis hier \(5\u00a0janv\.\) · puis ven\. 5\u00a0févr\.$/);
  // Le jour même : « attendus aujourd'hui » ; trois jours après : « depuis le 5 janv. » ; avant l'échéance : comme avant.
  assert.equal(awaitedWords(r, "2027-01-05"), "130\u00a0€ attendus aujourd'hui");
  assert.equal(awaitedWords(r, "2027-01-08"), "130\u00a0€ attendus depuis le 5 janv.");
  const before = activityOf(moneyWorld(), T("2027-01-03", 10)).rows.find(x => x.client.id === "chloe");
  assert.ok(before);
  assert.equal(awaitedWords(before, "2027-01-03"), "");
  assert.equal(payBadge(before, "2027-01-03")?.label, "Échéance mardi");
  // Au-delà de 7 jours : en retard, comme la file.
  const late = activityOf(moneyWorld(), T("2027-01-13", 10)).rows.find(x => x.client.id === "chloe");
  assert.ok(late);
  assert.equal(payBadge(late, "2027-01-13")?.label, "130\u00a0€ en retard");
  assert.equal(rowSub(late, "2027-01-13"), "130\u00a0€/mois · impayé depuis le 5\u00a0janv.");
  // Paiement réglé : la prochaine échéance, date d'un seul tenant (« ven. 5 févr. » jamais coupée en « ven. » / « 5 févr. »).
  const paid = moneyWorld();
  const pc = paid.clients.find(c => c.id === "chloe");
  assert.ok(pc);
  for (const p of pc.billing.payments) if (p.date === "2027-01-05") p.status = "paye";
  const rp = activityOf(paid, T(today, 10)).rows.find(x => x.client.id === "chloe");
  assert.ok(rp);
  assert.equal(rowSub(rp, today), "130\u00a0€/mois · échéance ven.\u00a05\u00a0févr.");
});

test("N-03 : pause dont la date de reprise est passée : « reprise prévue le 4 janv., à confirmer »", async () => {
  const { activityOf, followWords } = await import("../../src/views/coach/activity-data.js");
  const { rowSub, dueText } = await import("../../src/views/coach/activity.js");
  const w = moneyWorld();
  const antoine = w.clients[1];
  assert.equal(followWords(antoine, "2027-01-02"), "En pause jusqu'au 4 janv.");
  assert.equal(followWords(antoine, "2027-01-04"), "Reprise prévue aujourd'hui, à confirmer");
  assert.equal(followWords(antoine, "2027-01-06"), "Reprise prévue le 4 janv., à confirmer");
  assert.equal(followWords({ ...antoine, pausedUntil: undefined }, "2027-01-06"), "En pause");
  const r = activityOf(w, T("2027-01-06", 10)).rows.find(x => x.client.id === "antoine");
  assert.ok(r);
  // NC-08 : l'échéance suspendue par la pause et la prochaine vraiment demandée restent dites.
  assert.equal(rowSub(r, "2027-01-06"), "220\u00a0€/mois · reprise prévue le 4\u00a0janv., à confirmer · échéance du 1er\u00a0janv. suspendue, puis lun.\u00a01er\u00a0févr.");
  assert.equal(dueText(r, "2027-01-06"), "Reprise prévue le 4\u00a0janv., à confirmer · échéance du 1er\u00a0janv. suspendue, puis lun.\u00a01er\u00a0févr.");
  assert.equal(rowSub(r, "2027-01-02"), "220\u00a0€/mois · en pause jusqu'au 4\u00a0janv. · échéance du 1er\u00a0janv. suspendue, puis lun.\u00a01er\u00a0févr.");
});
