// @ts-check
// Réponse à plusieurs messages quand un message grave est dans la carte Sécurité (N-08).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";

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

/* ---------------- N-08 : réponse à 10 messages, le message grave est dans la carte Sécurité ---------------- */

test("N-08 : le message grave porté par la carte Sécurité n'empêche plus l'aide pour les 10 autres ; il bloque s'il fait partie de la réponse", async () => {
  const { alertAside, asideNote, brouillonCtx, dangerIn } = await import("../../src/views/coach/queue-ai.js");
  const at = T(MON, 18);
  let w = ines();
  const grave = "J'ai une douleur dans la poitrine et je suis essoufflée depuis la séance, c'est normal ?";
  w = E.sendMessage(w, { id: "m-grave", clientId: "ines", from: "eleve", kind: "texte", text: grave }, at);
  w = E.reportAlert(w, { clientId: "ines", kind: "coeur", note: grave, source: "texte", quoted: true, msgId: "m-grave" }, at);
  const questions = [
    "Bonjour, c'est quoi un squat ?", "Je dois manger avant la séance ?", "J'ai un peu mal au bas du dos ce matin, c'est normal ?",
    "Désolée de te déranger encore", "C'est grave si je fais la séance demain au lieu d'aujourd'hui ?", "Je n'ai pas d'haltères, je fais comment ?",
    "J'ai peur de me faire mal au genou", "Ma voisine dit que le sport à jeun fait maigrir, c'est vrai ?", "Tu as reçu mes messages ?",
    "Bon je vais attendre ta réponse avant de commencer",
  ];
  questions.forEach((q, i) => { w = E.sendMessage(w, { clientId: "ines", from: "eleve", kind: "texte", text: q }, at + (i + 1) * 60000); });
  const now = at + 20 * 60000;
  const q = E.queue(w, now);
  assert.equal(q[0].type, "securite", "la carte Sécurité en tête");
  const card = q.find(c => c.type === "question");
  assert.ok(card);
  assert.equal(card.ref.messageIds.length, 10);
  assert.ok(!card.ref.messageIds.includes("m-grave"));
  const aside = alertAside(w, "ines", now, card);
  assert.deepEqual([...aside.ids], ["m-grave"]);
  assert.deepEqual(aside.kinds, ["coeur"]);
  const ctx = brouillonCtx(w, "ines", now, card);
  assert.ok(!ctx.lastMessages.some(m => /poitrine/.test(m.text)), "le copilote ne reçoit pas le message grave");
  assert.ok(ctx.lastMessages.some(m => /squat/.test(m.text)) && ctx.lastMessages.some(m => /avant de commencer/.test(m.text)), "les 10 questions partent");
  assert.equal(dangerIn("brouillon", { intent: "repondre", ctx }), null, "aide normale pour les autres questions");
  assert.equal(asideNote(aside.kinds, true), "Le message sur la poitrine est dans la carte Sécurité. Ton copilote ne le reçoit pas\u00a0: il t'aide pour les autres messages.");
  assert.equal(asideNote(aside.kinds, false), "Le message sur la poitrine est dans la carte Sécurité.");
  assert.equal(asideNote([], true), "");
  // Répondre depuis la carte Sécurité (ou sans carte) : le message grave fait partie du contexte, le copilote reste coupé.
  const sec = q[0];
  assert.equal(alertAside(w, "ines", now, sec).ids.size, 0);
  assert.ok(dangerIn("brouillon", { intent: "repondre", ctx: brouillonCtx(w, "ines", now, sec) }));
  assert.ok(dangerIn("brouillon", { intent: "repondre", ctx: brouillonCtx(w, "ines", now, null) }));
  // Le message grave dans la question elle-même (alerte retirée : il revient dans la carte Question) : blocage intact.
  const back = /** @type {any} */ ({ ...card, ref: { ...card.ref, messageIds: ["m-grave", ...card.ref.messageIds] } });
  assert.equal(alertAside(w, "ines", now, back).ids.size, 0);
  assert.ok(dangerIn("brouillon", { intent: "repondre", ctx: brouillonCtx(w, "ines", now, back) }));
});
