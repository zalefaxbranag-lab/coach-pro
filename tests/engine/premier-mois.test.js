// @ts-check
// Le prix arrive après l'élève (RC1-01) : invité sans prix, son premier mois (son forfait, ses séances) passait sans que rien ne le
// demande, et sans aucun moyen de le noter. Une seule règle : ce qui a commencé sans prix est à payer, déjà payé ou offert, une fois.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach, simulate } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const TZ = "Europe/Paris";
/** @param {string} key @param {number} h @param {number} [m] */
const T = (key, h, m = 0) => tsAt(key, h, m, TZ);
/** @param {number} t @returns {World} */
const blank = t => ({ v: 1, ns: "pro", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } });

/** Lucas, invité et arrivé le même jour, avec sa formule. @param {any} billing @param {string} [day] @param {any} [more] @returns {World} */
function arrived(billing, day = "2027-01-11", more = {}) {
  const t = T(day, 9);
  let w = E.addClient(blank(t), { firstName: "Lucas", level: "complet", timezone: TZ, id: "lucas", templateId: "tpl-fullbody-debutant", ...more }, t);
  w = E.setBilling(w, { clientId: "lucas", start: day, nextDue: billing.formula === "seance" ? null : day, ...billing }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, T(day, 9, 30));
  return E.syncWorld(w, T(day, 10));
}
const C = (/** @type {World} */ w) => /** @type {any} */ (E.clientOf(w, "lucas"));
const pays = (/** @type {World} */ w) => C(w).billing.payments.map((/** @type {any} */ p) => `${p.id} ${p.kind} ${p.of} ${p.status} ${p.amount}${p.paidOn ? ` le ${p.paidOn}` : ""}`);
/** Le geste de la feuille « Formule et tarif ». @param {World} w @param {any} a @param {number} t */
const price = (w, a, t) => E.syncBilling(E.changeFormula(w, { clientId: "lucas", ...a }, t), "lucas", t);

test("abonnement sans prix, prix mis une semaine après : le mois en cours est retrouvé, et demandé une seule fois", () => {
  const w = E.syncWorld(arrived({ formula: "mensuel", price: 0 }), T("2027-01-18", 10)), t = T("2027-01-18", 11);
  assert.equal(C(w).billing.nextDue, "2027-02-11", "l'échéance a avancé sans rien demander");
  assert.deepEqual(E.missingMonths(C(w), "2027-01-18"), ["2027-01-11"]);
  const n = price(w, { formula: "mensuel", price: 80, unasked: { as: "en_attente", keys: ["2027-01-11"] } }, t);
  assert.deepEqual(pays(n), ["pay_lucas_2027-01-11 abonnement 2027-01-11 en_attente 80"], "le paiement de l'échéance, comme si le prix y était");
  assert.equal(C(n).billing.payments[0].label, "Abonnement de janvier");
  assert.deepEqual(E.missingMonths(C(n), "2027-01-18"), []);
  // Le même geste refait, un autre jour, une synchronisation : jamais un deuxième paiement.
  const again = E.syncWorld(price(n, { formula: "mensuel", price: 80, unasked: { as: "en_attente", keys: ["2027-01-11"] } }, t + 1000), T("2027-02-01", 10));
  assert.deepEqual(pays(again), pays(n));
  // Le mois suivant arrive à son jour.
  assert.deepEqual(pays(E.syncWorld(again, T("2027-02-11", 10))), [...pays(n), "pay_lucas_2027-02-11 abonnement 2027-02-11 en_attente 80"]);
});

test("déjà payé : encaissé au jour de son échéance ; offert : rien n'est demandé, et il n'est plus jamais proposé", () => {
  const w = E.syncWorld(arrived({ formula: "mensuel", price: 0 }), T("2027-01-18", 10)), t = T("2027-01-18", 11);
  const paid = price(w, { price: 80, unasked: { as: "paye", keys: ["2027-01-11"] } }, t);
  assert.deepEqual(pays(paid), ["pay_lucas_2027-01-11 abonnement 2027-01-11 paye 80 le 2027-01-11"]);
  const free = price(w, { price: 80, unasked: { as: "offert", keys: ["2027-01-11"] } }, t);
  assert.deepEqual(pays(free), []);
  assert.deepEqual(E.missingMonths(C(free), "2027-01-18"), []);
  assert.deepEqual(E.dueItems(C(free), "2027-01-18").map(x => x.key), ["ech:2027-02-11"], "seulement ce qui vient");
  assert.deepEqual(pays(E.syncWorld(free, T("2027-02-11", 10))), ["pay_lucas_2027-02-11 abonnement 2027-02-11 en_attente 80"], "le mois suivant est demandé");
});

test("plusieurs mois sans prix : tous retrouvés ; un mois déjà noté à la main, ou suspendu par une pause, n'en est pas", () => {
  let w = arrived({ formula: "mensuel", price: 0 }, "2026-11-11");
  w = E.syncWorld(w, T("2027-01-18", 10));
  assert.deepEqual(E.missingMonths(C(w), "2027-01-18"), ["2026-11-11", "2026-12-11", "2027-01-11"]);
  const all = price(w, { price: 80, unasked: { as: "en_attente", keys: E.missingMonths(C(w), "2027-01-18") } }, T("2027-01-18", 11));
  assert.deepEqual(C(all).billing.payments.map((/** @type {any} */ p) => p.of), ["2026-11-11", "2026-12-11", "2027-01-11"]);
  const noted = E.addPayment(w, { clientId: "lucas", amount: 80, date: "2026-12-11", status: "paye", paidOn: "2026-12-12", kind: "abonnement", of: "2026-12-11" }, T("2027-01-18", 10));
  assert.deepEqual(E.missingMonths(C(noted), "2027-01-18"), ["2026-11-11", "2027-01-11"]);
  let p = arrived({ formula: "mensuel", price: 0 }, "2026-11-11");
  p = E.setClientStatus(E.syncWorld(p, T("2026-12-01", 10)), { clientId: "lucas", status: "en_pause" }, T("2026-12-01", 11));
  p = E.setClientStatus(E.syncWorld(p, T("2027-01-04", 10)), { clientId: "lucas", status: "actif" }, T("2027-01-04", 11));
  p = E.syncWorld(p, T("2027-01-18", 10));
  assert.deepEqual(E.missingMonths(C(p), "2027-01-18"), ["2026-11-11", "2027-01-11"], "décembre était en pause");
});

test("rien à retrouver : prix déjà là, invitation pas ouverte, suivi terminé, premier mois offert, élèves de la démo", () => {
  const ok = E.syncWorld(arrived({ formula: "mensuel", price: 80 }), T("2027-01-18", 10));
  assert.deepEqual(E.missingMonths(C(ok), "2027-01-18"), []);
  const t = T("2027-01-11", 9);
  let wait = E.addClient(blank(t), { firstName: "Lucas", timezone: TZ, id: "lucas" }, t);
  wait = E.syncWorld(E.setBilling(wait, { clientId: "lucas", formula: "mensuel", price: 0, start: "2027-01-11", nextDue: "2027-01-11" }, t), T("2027-03-18", 10));
  assert.equal(E.unasked(wait, { ...C(wait), billing: { ...C(wait).billing, price: 80 } }, "2027-03-18"), null, "rien n'est dû avant son arrivée");
  const over = E.setClientStatus(E.syncWorld(arrived({ formula: "mensuel", price: 0 }), T("2027-01-18", 10)), { clientId: "lucas", status: "termine" }, T("2027-01-18", 11));
  assert.deepEqual(E.missingMonths(C(over), "2027-01-18"), []);
  // « Prochaine échéance » mise un mois plus tard à l'invitation : ce mois-là n'a jamais été une échéance.
  const late = E.syncWorld(arrived({ formula: "mensuel", price: 80, nextDue: "2027-02-11" }), T("2027-01-18", 10));
  assert.deepEqual(E.missingMonths(C(late), "2027-01-18"), []);
  const now = Date.parse("2026-12-21T09:30:00Z"), demo = simulate({ now });
  for (const c of demo.clients) assert.equal(E.dueItems(c, "2026-12-21").some(x => x.missed), false, c.id);
});

test("prix mis avec l'ancienne version : « Noter un paiement reçu » propose ce mois-là, sans le dire dû", () => {
  const w = price(E.syncWorld(arrived({ formula: "mensuel", price: 0 }), T("2027-01-18", 10)), { price: 80 }, T("2027-01-18", 11)), t = T("2027-01-18", 12), today = "2027-01-18";
  assert.deepEqual(pays(w), [], "personne n'a répondu : rien n'est inventé");
  const items = E.dueItems(C(w), today);
  assert.deepEqual(items.map(x => [x.key, x.label, !!x.missed, x.ahead]), [["ech:2027-01-11", "Abonnement de janvier", true, true], ["ech:2027-02-11", "Abonnement de février", false, true]]);
  assert.equal(E.payPlan(C(w), { key: "tout", amount: 80 }, today), null, "pas compté dans « tout ce qui est dû »");
  const n = E.takePayment(w, { clientId: "lucas", key: "ech:2027-01-11", amount: 80, method: "virement" }, t);
  assert.deepEqual(pays(n), ["pay_lucas_2027-01-11 abonnement 2027-01-11 paye 80 le 2027-01-18"]);
  assert.deepEqual(E.dueItems(C(n), today).map(x => x.key), ["ech:2027-02-11"]);
  // Deux mois d'un coup : le surplus paie le mois suivant ; le surplus d'un autre paiement, lui, ne va jamais à un mois que personne n'a demandé.
  const two = E.takePayment(w, { clientId: "lucas", key: "ech:2027-01-11", amount: 160, spill: true }, t);
  assert.deepEqual(pays(two), ["pay_lucas_2027-01-11 abonnement 2027-01-11 paye 80 le 2027-01-18", "pay_lucas_2027-02-11 abonnement 2027-02-11 paye 80 le 2027-01-18"]);
  const next = E.payPlan(C(w), { key: "ech:2027-02-11", amount: 160, spill: true }, today);
  assert.deepEqual(next && next.lines.map(l => l.item.key), ["ech:2027-02-11", "ech:2027-03-11"]);
});

test("forfait sans prix : son paiement est retrouvé quand le prix arrive, une seule fois", () => {
  const w = E.syncWorld(arrived({ formula: "forfait", price: 0, sessionsTotal: 10 }), T("2027-01-18", 10)), t = T("2027-01-18", 11);
  assert.equal(C(w).billing.nextDue, undefined, "l'échéance était partie sans paiement");
  const u = E.unasked(w, { ...C(w), billing: { ...C(w).billing, price: 450 } }, "2027-01-18");
  assert.deepEqual(u, { kind: "forfait", items: [{ key: "2027-01-11", date: "2027-01-11" }] });
  const n = price(w, { formula: "forfait", price: 450, unasked: { as: "en_attente", keys: ["2027-01-11"] } }, t);
  assert.deepEqual(pays(n), ["pay_lucas_forfait_2027-01-11 forfait 2027-01-11 en_attente 450"]);
  assert.equal(C(n).billing.payments[0].label, "Forfait 10 séances");
  assert.deepEqual(pays(price(n, { price: 450, unasked: { as: "en_attente", keys: ["2027-01-11"] } }, t + 1000)), pays(n));
  assert.deepEqual(pays(price(w, { price: 450, unasked: { as: "paye", keys: ["2027-01-11"] } }, t)), ["pay_lucas_forfait_2027-01-11 forfait 2027-01-11 paye 450 le 2027-01-11"]);
  const free = price(w, { price: 450, unasked: { as: "offert", keys: ["2027-01-11"] } }, t);
  assert.deepEqual([pays(free), E.dueItems(C(free), "2027-01-18").length], [[], 0]);
  // Prix mis avec l'ancienne version : le forfait se note depuis « Noter un paiement reçu ».
  const old = price(w, { price: 450 }, t);
  assert.deepEqual(E.dueItems(C(old), "2027-01-18").map(x => [x.key, x.label, !!x.missed]), [["ech:2027-01-11", "Forfait 10 séances", true]]);
  assert.deepEqual(pays(E.takePayment(old, { clientId: "lucas", key: "ech:2027-01-11", amount: 450 }, t)), ["pay_lucas_2027-01-11 forfait 2027-01-11 paye 450 le 2027-01-18"]);
  // Renouvelé, son paiement noté : rien ne manque.
  const again = E.renewForfait(n, { clientId: "lucas", payment: "en_attente" }, T("2027-02-20", 10));
  assert.equal(E.dueItems(C(again), "2027-02-20").some(x => x.missed), false);
});

test("à la séance sans prix : les séances faites, celles du coach comprises, sont demandées une fois ou offertes", () => {
  let w = arrived({ formula: "seance", price: 0 }, "2027-01-11", { format: "presentiel" });
  w = E.logSessionForClient(w, { clientId: "lucas", date: "2027-01-13" }, T("2027-01-13", 19));
  w = E.logSessionForClient(w, { clientId: "lucas", date: "2027-01-15" }, T("2027-01-15", 19));
  w = E.syncWorld(w, T("2027-01-18", 10));
  assert.deepEqual(pays(w), []);
  const t = T("2027-01-18", 11), u = E.unasked(w, { ...C(w), billing: { ...C(w).billing, price: 45 } }, "2027-01-18"), keys = u ? u.items.map(x => x.key) : [];
  assert.deepEqual(u && [u.kind, u.items.map(x => x.date)], ["seance", ["2027-01-13", "2027-01-15"]]);
  const n = E.syncWorld(price(w, { formula: "seance", price: 45, unasked: { as: "en_attente", keys } }, t), t);
  assert.deepEqual(C(n).billing.payments.map((/** @type {any} */ p) => `${p.of} ${p.status} ${p.amount}`), ["2027-01-13 en_attente 45", "2027-01-15 en_attente 45"]);
  const paid = price(w, { price: 45, unasked: { as: "paye", keys } }, t);
  assert.deepEqual(C(paid).billing.payments.map((/** @type {any} */ p) => `${p.of} ${p.status} ${p.paidOn}`), ["2027-01-13 paye 2027-01-13", "2027-01-15 paye 2027-01-15"]);
  const free = E.syncWorld(price(w, { price: 45, unasked: { as: "offert", keys } }, t), t);
  assert.deepEqual([pays(free), E.uncountedSessions(free, C(free), "2027-01-18").length], [[], 0], "offertes : plus jamais proposées");
  // Prix mis avec l'ancienne version : elles ne sont pas facturées dans le dos du coach, sa fiche les lui montre.
  const old = E.syncWorld(price(w, { price: 45 }, t), t);
  assert.deepEqual(pays(old), []);
  assert.deepEqual(E.uncountedSessions(old, C(old), "2027-01-18").map(x => x.date), ["2027-01-15", "2027-01-13"]);
  // Une séance de l'abonnement d'avant n'est pas une séance à facturer, même faite le jour du changement.
  let m = arrived({ formula: "mensuel", price: 80 }, "2027-01-11", { format: "presentiel" });
  m = E.logSessionForClient(m, { clientId: "lucas", date: "2027-01-18" }, T("2027-01-18", 9));
  m = price(m, { formula: "seance", price: 45, start: "2027-01-18", nextDue: null }, t);
  assert.deepEqual(E.uncountedSessions(m, C(m), "2027-01-18"), []);
});

test("invité sans rien choisir, puis « à la séance » : les séances d'avant le prix sont retrouvées", () => {
  let w = arrived({ formula: "mensuel", price: 0 }, "2027-01-11", { format: "presentiel" });
  w = E.logSessionForClient(w, { clientId: "lucas", date: "2027-01-13" }, T("2027-01-13", 19));
  w = E.syncWorld(w, T("2027-01-18", 10));
  const c = C(w), u = E.unasked(w, { ...c, billing: { ...c.billing, formula: "seance", price: 45 } }, "2027-01-18");
  assert.deepEqual(u && u.items.map(x => x.date), ["2027-01-13"]);
  const n = price(w, { formula: "seance", price: 45, start: c.billing.start, nextDue: null, unasked: { as: "en_attente", keys: u ? u.items.map(x => x.key) : [] } }, T("2027-01-18", 11));
  assert.deepEqual(C(n).billing.payments.map((/** @type {any} */ p) => `${p.of} ${p.status} ${p.amount}`), ["2027-01-13 en_attente 45"]);
});

test("réponse sans sens (mot inconnu, mois qui n'existe pas) : rien n'est ajouté", () => {
  const w = E.syncWorld(arrived({ formula: "mensuel", price: 0 }), T("2027-01-18", 10)), t = T("2027-01-18", 11);
  assert.deepEqual(pays(price(w, { price: 80, unasked: { as: "en_attente", keys: ["2026-05-11", "2027-02-11", "x"] } }, t)), []);
  assert.equal(E.changeFormula(w, { clientId: "lucas", price: 80, unasked: { as: "cadeau", keys: ["2027-01-11"] } }, t), w);
});
