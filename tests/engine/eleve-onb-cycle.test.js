// @ts-check
// ED-32 : « Cycle plutôt régulier ? » garde ses trois réponses. « Je ne sais pas » ne devient jamais « non » : pas
// d'estimation de date (comme « non »), la réponse reste « je ne sais pas » ; oui ou non l'efface. Contrat du moteur.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { tsAt, addDays } from "../../src/lib/dates.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const TZ = "Europe/Paris";
/** @param {string} key @param {number} h */
const T = (key, h) => tsAt(key, h, 0, TZ);
const MON = "2026-11-02";

/** Une élève (Julie) qui a ouvert son invitation. @returns {World} */
function joined() {
  const t = T(MON, 9);
  /** @type {World} */
  const blank = { v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  const w = E.addClient(blank, { firstName: "Julie", level: "complet", timezone: TZ, id: "julie", sex: "F", templateId: "tpl-fullbody-debutant" }, t);
  return E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
}
/** @param {World} w */
const cycleOf = w => E.clientOf(w, "julie")?.cycle;

test("« Je ne sais pas » à l'activation : gardé tel quel, sans estimation de date", () => {
  const w = E.setCycleSettings(joined(), { clientId: "julie", enabled: true, regular: "nsp" }, T(MON, 10));
  assert.deepEqual(cycleOf(w), { enabled: true, regular: false, unsure: true, share: "rien" });
  // Deux débuts de règles à 28 jours : une durée moyenne, mais aucune date annoncée (on ne sait pas si c'est régulier).
  let d = w;
  for (const day of [MON, addDays(MON, 1), addDays(MON, 28), addDays(MON, 29)]) d = E.logCycle(d, { clientId: "julie", flow: "moyen", date: day }, T(addDays(MON, 30), 9));
  const info = E.cycleInfo(/** @type {any} */ (E.clientOf(d, "julie")), d.days.julie, addDays(MON, 30));
  assert.equal(info.regular, false);
  assert.equal(info.nextPeriod, undefined);
});

test("oui ou non remplace « je ne sais pas » ; le redire ne change rien (même monde)", () => {
  const nsp = E.setCycleSettings(joined(), { clientId: "julie", enabled: true, regular: "nsp" }, T(MON, 10));
  assert.equal(E.setCycleSettings(nsp, { clientId: "julie", regular: "nsp" }, T(MON, 11)), nsp);
  const oui = E.setCycleSettings(nsp, { clientId: "julie", regular: true }, T(MON, 11));
  assert.deepEqual(cycleOf(oui), { enabled: true, regular: true, share: "rien" });
  const non = E.setCycleSettings(nsp, { clientId: "julie", regular: false }, T(MON, 11));
  assert.deepEqual(cycleOf(non), { enabled: true, regular: false, share: "rien" });
  assert.equal(cycleOf(E.setCycleSettings(non, { clientId: "julie", regular: "nsp" }, T(MON, 12)))?.unsure, true);
});

test("réponse inconnue : même monde", () => {
  const w = E.setCycleSettings(joined(), { clientId: "julie", enabled: true, regular: true }, T(MON, 10));
  for (const regular of ["oui", "peut-être", 1, null]) assert.equal(E.setCycleSettings(w, { clientId: "julie", regular }, T(MON, 11)), w);
});
