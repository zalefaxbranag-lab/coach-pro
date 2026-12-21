// @ts-check
// Facturation du moteur : jour de l'encaissement (`paidOn`), mensualités qui arrivent avec le temps (`syncBilling`,
// dans `syncWorld`), renouvellement du forfait (`renewForfait`, carte de la file), brouillons qui suivent `ref.kind`.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const TZ = "Europe/Paris";
/** @param {string} key @param {number} h @param {number} [m] */
const T = (key, h, m = 0) => tsAt(key, h, m, TZ);
const DAY = "2026-12-20";

/** Monde d'un coach (Léa) sans élève. @param {number} t @returns {World} */
const blank = t => ({ v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } });

/**
 * Lucas, invité le `day` avec sa formule (première échéance ce jour-là, comme l'écran d'invitation), arrivé à `joinDay`
 * (null : invitation pas encore ouverte).
 * @param {any} billing @param {string} [day] @param {string|null} [joinDay] @returns {World}
 */
function invited(billing, day = DAY, joinDay = day) {
  const t = T(day, 9);
  let w = E.addClient(blank(t), { firstName: "Lucas", level: "complet", timezone: TZ, id: "lucas", sex: "M", templateId: "tpl-fullbody-debutant" }, t);
  w = E.setBilling(w, { clientId: "lucas", start: day, nextDue: day, ...billing }, t);
  if (joinDay) w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, T(joinDay, 9, 30));
  return w;
}
/** @param {World} w @returns {any} */
const bill = w => /** @type {any} */ (E.clientOf(w, "lucas")).billing;
/** @param {World} w */
const dues = w => bill(w).payments.map((/** @type {any} */ p) => `${p.date} ${p.status} ${p.amount} ${p.label}`);

test("encaissement : markPaid date le jour de l'encaissement (jour du coach), l'échéance ne bouge pas", () => {
  let w = invited({ formula: "mensuel", price: 80 });
  w = E.addPayment(w, { clientId: "lucas", amount: 150, date: "2026-12-24", status: "en_attente", id: "p1" }, T(DAY, 10));
  // Scénario de la revue : payé le 5 janvier, échu le 24 décembre.
  const t = T("2027-01-05", 10);
  const n = E.markPaid(w, { clientId: "lucas", paymentId: "p1" }, t);
  const p = bill(n).payments.find((/** @type {any} */ x) => x.id === "p1");
  assert.equal(p.status, "paye");
  assert.equal(p.paidOn, "2027-01-05");
  assert.equal(p.date, "2026-12-24", "l'échéance reste le 24 décembre");
  assert.equal(E.markPaid(n, { clientId: "lucas", paymentId: "p1" }, t), n, "déjà payé : même monde");
  // Jour d'encaissement donné : gardé s'il n'est pas dans le futur.
  const back = E.markPaid(w, { clientId: "lucas", paymentId: "p1", paidOn: "2026-12-30" }, t);
  assert.equal(bill(back).payments.find((/** @type {any} */ x) => x.id === "p1").paidOn, "2026-12-30");
  assert.equal(E.markPaid(w, { clientId: "lucas", paymentId: "p1", paidOn: "2027-01-06" }, t), w, "dans le futur : refusé");
  assert.equal(E.markPaid(w, { clientId: "lucas", paymentId: "p1", paidOn: "05/01/2027" }, t), w, "format invalide : refusé");
  // Le jour du coach commence à 4 h, comme partout dans l'app : le 6 janvier à 2 h (heure de Paris), c'est encore le 5.
  const night = Date.parse("2027-01-06T01:00:00Z");
  assert.equal(bill(E.markPaid(w, { clientId: "lucas", paymentId: "p1" }, night)).payments.find((/** @type {any} */ x) => x.id === "p1").paidOn, "2027-01-05");
});

test("encaissement : un paiement ajouté « déjà payé » porte paidOn ; « en attente », jamais", () => {
  const w = invited({ formula: "seance", price: 50, nextDue: null });
  const t = T(DAY, 18);
  const paid = E.addPayment(w, { clientId: "lucas", amount: 50, status: "paye", label: "Séance du 18 déc.", id: "s1" }, t);
  assert.deepEqual(bill(paid).payments.map((/** @type {any} */ p) => [p.id, p.date, p.status, p.paidOn]), [["s1", DAY, "paye", DAY]]);
  // Payé d'avance : échéance à venir, encaissé aujourd'hui.
  const ahead = E.addPayment(w, { clientId: "lucas", amount: 50, date: "2027-01-20", status: "paye", id: "s2" }, t);
  assert.deepEqual(bill(ahead).payments.map((/** @type {any} */ p) => [p.date, p.paidOn]), [["2027-01-20", DAY]]);
  const waiting = E.addPayment(w, { clientId: "lucas", amount: 50, status: "en_attente", id: "s3" }, t);
  assert.equal("paidOn" in bill(waiting).payments[0], false);
  assert.equal(E.addPayment(w, { clientId: "lucas", amount: 50, status: "paye", paidOn: "2026-12-21" }, t), w, "encaissé demain : refusé");
});

test("mensuel : invité, arrivé, la mensualité arrive à l'échéance, puis chaque mois (même jour), sans doublon", () => {
  const w = invited({ formula: "mensuel", price: 80 });
  assert.deepEqual([bill(w).nextDue, bill(w).dueDay], [DAY, 20]);
  const d0 = E.syncWorld(w, T(DAY, 10));
  assert.deepEqual(dues(d0), ["2026-12-20 en_attente 80 Abonnement de décembre"]);
  assert.equal(bill(d0).payments[0].id, "pay_lucas_2026-12-20", "même forme d'id que la démo");
  assert.deepEqual([bill(d0).nextDue, bill(d0).dueDay], ["2027-01-20", 20]);
  assert.equal(E.syncBilling(d0, "lucas", T(DAY, 10, 1)), d0, "idempotent : même monde");
  assert.equal(E.syncBilling(d0, "lucas", T("2027-01-19", 23)), d0, "pas avant l'échéance");
  // Un mois plus tard : la suivante ; la première est en retard (plus de 7 jours), avec sa carte dans la file.
  const d1 = E.syncWorld(d0, T("2027-01-20", 10));
  assert.deepEqual(dues(d1), ["2026-12-20 en_attente 80 Abonnement de décembre", "2027-01-20 en_attente 80 Abonnement de janvier"]);
  assert.equal(bill(d1).nextDue, "2027-02-20");
  const late = E.queue(d1, T("2027-01-20", 10), { all: true }).filter(c => c.type === "activite" && c.ref && c.ref.kind === "paiement");
  assert.deepEqual(late.map(c => c.ref.paymentId), ["pay_lucas_2026-12-20"]);
  // App fermée deux mois : les deux échéances manquées, d'un coup, une seule fois.
  const d3 = E.syncWorld(d1, T("2027-03-25", 10));
  assert.deepEqual(bill(d3).payments.map((/** @type {any} */ p) => p.date), ["2026-12-20", "2027-01-20", "2027-02-20", "2027-03-20"]);
  assert.equal(bill(d3).nextDue, "2027-04-20");
  assert.equal(E.syncBilling(d3, "lucas", T("2027-03-25", 12)), d3);
});

test("mensuel : l'échéance du 31 reste le 31 (30 avril, 28 février), et 12 échéances rattrapées au plus", () => {
  let w = invited({ formula: "mensuel", price: 60 });
  // Un paiement déjà noté (pas de recalage sur l'arrivée), puis une échéance au 31 janvier 2025, oubliée deux ans.
  w = E.addPayment(w, { clientId: "lucas", amount: 60, date: "2024-12-31", status: "paye", paidOn: "2024-12-31", id: "old" }, T(DAY, 9, 40));
  w = E.setBilling(w, { clientId: "lucas", nextDue: "2025-01-31" }, T(DAY, 9, 41));
  assert.equal(bill(w).dueDay, 31);
  const n = E.syncWorld(w, T(DAY, 10));
  const made = bill(n).payments.filter((/** @type {any} */ p) => p.id !== "old").map((/** @type {any} */ p) => p.date);
  assert.equal(made.length, E.DUE_CATCHUP, `${made.length} paiements créés`);
  assert.deepEqual(made, ["2025-12-31", "2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30", "2026-05-31", "2026-06-30", "2026-07-31", "2026-08-31", "2026-09-30", "2026-10-31", "2026-11-30"]);
  assert.deepEqual([bill(n).nextDue, bill(n).dueDay], ["2026-12-31", 31]);
  assert.equal(E.syncBilling(n, "lucas", T(DAY, 11)), n);
});

test("mensuel : jamais de doublon (paiement déjà daté de l'échéance, payé d'avance) ; prix à 0 : l'échéance avance seule", () => {
  const w = invited({ formula: "mensuel", price: 80 }, "2026-12-01");
  // Le coach a noté d'avance le paiement de l'échéance du 1er janvier (déjà payé).
  let n = E.syncWorld(w, T("2026-12-01", 10));
  n = E.addPayment(n, { clientId: "lucas", amount: 80, date: "2027-01-01", status: "paye", id: "avance" }, T("2026-12-15", 10));
  const j = E.syncWorld(n, T("2027-01-02", 10));
  assert.deepEqual(bill(j).payments.map((/** @type {any} */ p) => `${p.id} ${p.date} ${p.status}`), ["pay_lucas_2026-12-01 2026-12-01 en_attente", "avance 2027-01-01 paye"]);
  assert.equal(bill(j).nextDue, "2027-02-01");
  // Prix à 0 : rien n'est demandé, l'échéance avance.
  const free = invited({ formula: "mensuel", price: 0 });
  const f = E.syncWorld(free, T("2027-02-21", 10));
  assert.equal(bill(f).payments.length, 0);
  assert.equal(bill(f).nextDue, "2027-03-20");
});

test("mensuel : invitation pas ouverte, suivi en pause ou terminé", () => {
  // Invitation pas encore ouverte : rien n'est dû (rien n'est prévu avant l'arrivée).
  const waiting = invited({ formula: "mensuel", price: 80 }, DAY, null);
  assert.equal(E.syncBilling(waiting, "lucas", T("2027-02-21", 10)), waiting);
  assert.equal(bill(E.syncWorld(waiting, T("2027-02-21", 10))).payments.length, 0);
  // Arrivé le 10 janvier, après sa première échéance (20 décembre) : la première mensualité est datée de son arrivée.
  const late = E.acceptInvite(waiting, { code: /** @type {any} */ (E.clientOf(waiting, "lucas")?.invite).code }, T("2027-01-10", 18));
  const l = E.syncWorld(late, T("2027-01-10", 18, 5));
  assert.deepEqual(dues(l), ["2027-01-10 en_attente 80 Abonnement de janvier"]);
  assert.deepEqual([bill(l).nextDue, bill(l).dueDay], ["2027-02-10", 10]);
  // En pause : l'échéance avance, rien n'est dû ; à la reprise, les mensualités reprennent.
  const d0 = E.syncWorld(invited({ formula: "mensuel", price: 80 }), T(DAY, 10));
  const paused = E.setClientStatus(d0, { clientId: "lucas", status: "en_pause" }, T(DAY, 11));
  const p = E.syncWorld(paused, T("2027-02-21", 10));
  assert.equal(bill(p).payments.length, 1);
  assert.equal(bill(p).nextDue, "2027-03-20");
  const back = E.syncWorld(E.setClientStatus(p, { clientId: "lucas", status: "actif" }, T("2027-03-01", 10)), T("2027-03-20", 10));
  assert.deepEqual(bill(back).payments.map((/** @type {any} */ x) => x.date), [DAY, "2027-03-20"]);
  // Terminé : plus rien.
  const ended = E.setClientStatus(d0, { clientId: "lucas", status: "termine" }, T(DAY, 11));
  assert.equal(bill(E.syncWorld(ended, T("2027-02-21", 10))).payments.length, 1);
  assert.equal(E.syncBilling(ended, "lucas", T("2027-02-21", 10)), ended);
});

test("forfait d'une invitation : son paiement arrive à l'arrivée, une fois ; le suivant se prend au renouvellement", () => {
  const w = invited({ formula: "forfait", price: 450, sessionsTotal: 10, sessionsUsed: 0 });
  const n = E.syncWorld(w, T(DAY, 10));
  assert.deepEqual(dues(n), ["2026-12-20 en_attente 450 Forfait 10 séances"]);
  assert.equal(bill(n).nextDue, undefined);
  assert.equal(E.syncBilling(n, "lucas", T("2027-06-01", 10)), n, "plus rien ensuite");
});

test("renouveler le forfait : départ aujourd'hui, séances au-delà déduites, même total et même prix par défaut, paiement au choix", () => {
  let w = invited({ formula: "forfait", price: 450, sessionsTotal: 10, sessionsUsed: 0 }, "2026-11-02");
  w = E.syncWorld(w, T("2026-11-02", 10));
  w = E.setBilling(w, { clientId: "lucas", sessionsUsed: 22 }, T(DAY, 9)); // 12 séances au-delà, jamais plafonnées
  assert.equal(bill(w).sessionsUsed, 22);
  const t = T(DAY, 10);
  // Les 12 séances au-delà ne disparaissent pas : sans autre choix, le nouveau forfait démarre avec elles (C02).
  const plain = E.renewForfait(w, { clientId: "lucas" }, t);
  assert.deepEqual([bill(plain).formula, bill(plain).start, bill(plain).sessionsTotal, bill(plain).sessionsUsed, bill(plain).price], ["forfait", DAY, 10, 12, 450]);
  assert.equal(bill(plain).payments.length, bill(w).payments.length, "sans `payment` : aucun paiement");
  // Paiement en attente, daté du début.
  const waiting = E.renewForfait(w, { clientId: "lucas", payment: "en_attente" }, t);
  const p = bill(waiting).payments.at(-1);
  assert.deepEqual([p.id, p.date, p.amount, p.status, p.label, "paidOn" in p], [`pay_lucas_forfait_${DAY}`, DAY, 450, "en_attente", "Forfait 10 séances", false]);
  // Déjà payé : encaissé aujourd'hui ; autre total, autre prix, séances au-delà reportées.
  const paid = E.renewForfait(w, { clientId: "lucas", sessionsTotal: 20, price: 800, sessionsUsed: 12, payment: "paye" }, t);
  const q = bill(paid).payments.at(-1);
  assert.deepEqual([bill(paid).sessionsTotal, bill(paid).sessionsUsed, q.amount, q.status, q.paidOn, q.label], [20, 12, 800, "paye", DAY, "Forfait 20 séances"]);
  // Invalide (total, prix, statut, encaissement futur), élève inconnu ou suivi terminé : même monde, rien de fait à moitié.
  for (const a of [{ sessionsTotal: 0 }, { sessionsTotal: 2.5 }, { price: -1 }, { sessionsUsed: -1 }, { payment: "plus_tard" }, { payment: "paye", paidOn: "2026-12-21" }]) {
    assert.equal(E.renewForfait(w, { clientId: "lucas", ...a }, t), w, JSON.stringify(a));
  }
  assert.equal(E.renewForfait(w, { clientId: "inconnu" }, t), w);
  const ended = E.setClientStatus(w, { clientId: "lucas", status: "termine" }, t);
  assert.equal(E.renewForfait(ended, { clientId: "lucas" }, t), ended);
  // Renouvelé avant la fin : les séances restantes passent dans le nouveau forfait, en plus, sans être refacturées.
  const early = E.setBilling(w, { clientId: "lucas", sessionsUsed: 8 }, T(DAY, 9));
  const kept = E.renewForfait(early, { clientId: "lucas", carry: 2, payment: "en_attente" }, t);
  const k = bill(kept).payments.at(-1);
  assert.deepEqual([bill(kept).sessionsTotal, bill(kept).sessionsUsed, k.amount, k.label], [12, 0, 450, "Forfait 10 séances"]);
  for (const carry of [-1, 1.5, "2", 491]) assert.equal(E.renewForfait(early, { clientId: "lucas", carry }, t), early, `report ${carry}`);
  // Depuis une autre formule : démarre un forfait (10 séances par défaut).
  const m = E.renewForfait(invited({ formula: "mensuel", price: 80 }), { clientId: "lucas", price: 300 }, t);
  assert.deepEqual([bill(m).formula, bill(m).sessionsTotal, bill(m).price, bill(m).nextDue], ["forfait", 10, 300, undefined]);
});

test("renouveler deux fois le même jour : refusé, avec ou sans paiement ; le report ne gonfle jamais le forfait suivant", () => {
  let w = invited({ formula: "forfait", price: 450, sessionsTotal: 10, sessionsUsed: 0 }, "2026-11-02");
  w = E.syncWorld(w, T("2026-11-02", 10));
  w = E.setBilling(w, { clientId: "lucas", sessionsUsed: 8 }, T(DAY, 9));
  const t = T(DAY, 10);
  const once = E.renewForfait(w, { clientId: "lucas", carry: 2, payment: "en_attente" }, t);
  assert.deepEqual([bill(once).sessionsTotal, bill(once).carried, bill(once).sessionsUsed, bill(once).start], [12, 2, 0, DAY]);
  // Deuxième geste le même jour (feuille rouverte, carte de la file) : même monde, rien de doublé ni de refacturé.
  for (const a of [{}, { carry: 12 }, { payment: "paye" }, { sessionsTotal: 20, price: 800 }]) {
    assert.equal(E.renewForfait(once, { clientId: "lucas", ...a }, T(DAY, 18)), once, JSON.stringify(a));
  }
  // Le mois suivant : on repart du forfait acheté (10), pas des 12 gonflés par le report.
  const later = T("2027-01-20", 10);
  const next = E.renewForfait(E.setBilling(once, { clientId: "lucas", sessionsUsed: 12 }, later), { clientId: "lucas", payment: "en_attente" }, later);
  assert.deepEqual([bill(next).sessionsTotal, "carried" in bill(next), bill(next).payments.at(-1).label], [10, false, "Forfait 10 séances"]);
  // Total corrigé à la main : le report n'est plus compté à part ; même total ou prix seul : gardé.
  assert.equal(bill(E.setBilling(once, { clientId: "lucas", sessionsTotal: 12, price: 500 }, later)).carried, 2);
  assert.equal("carried" in bill(E.setBilling(once, { clientId: "lucas", sessionsTotal: 15 }, later)), false);
  assert.equal("carried" in bill(E.setBilling(once, { clientId: "lucas", formula: "mensuel" }, later)), false);
});

test("file : la carte forfait (bientôt fini, terminé, dépassé) a « Renouveler le forfait » en action principale", () => {
  let w = invited({ formula: "forfait", price: 450, sessionsTotal: 10, sessionsUsed: 0 }, "2026-11-02");
  w = E.syncWorld(w, T("2026-11-02", 10));
  const t = T(DAY, 10);
  /** @param {World} x @param {number} [at] */
  const cardOf = (x, at = t) => E.queue(x, at, { all: true }).find(c => c.type === "activite" && c.ref && c.ref.kind === "forfait") || null;
  const soon = cardOf(E.setBilling(w, { clientId: "lucas", sessionsUsed: 8 }, t));
  assert.ok(soon);
  assert.equal(soon.id, "c-act-forfait-lucas-2026-11-02");
  assert.equal(soon.title, "Forfait de Lucas : 2 séances restantes");
  assert.deepEqual(soon.actions.map(a => `${a.id}${a.primary ? "*" : ""}`), ["renouveler*", "relancer", "vu"]);
  // « Vu » sur « bientôt fini » ne cache pas « terminé » : autre carte.
  let x = E.setBilling(w, { clientId: "lucas", sessionsUsed: 8 }, t);
  x = E.resolveCard(x, soon.id, "vu", t);
  assert.equal(E.queue(x, t).some(c => c.id === soon.id), false);
  x = E.setBilling(x, { clientId: "lucas", sessionsUsed: 10 }, t);
  const ended = cardOf(x);
  assert.ok(ended);
  assert.equal(ended.id, "c-act-forfait-lucas-2026-11-02-fin");
  assert.equal(ended.title, "Forfait de Lucas : terminé");
  assert.ok(E.queue(x, t).some(c => c.id === ended.id), "la carte « terminé » est dans la file");
  // Dépassé : dit franchement, jamais plafonné.
  const over = cardOf(E.setBilling(w, { clientId: "lucas", sessionsUsed: 22 }, t));
  assert.ok(over);
  assert.equal(over.title, "Forfait de Lucas : 12 séances au-delà");
  // Le compte dit « décomptées » (une absence décomptée en fait partie : ce n'est pas une séance faite, CR-17).
  assert.match(over.why, /22 séances décomptées sur 10 : 12 séances au-delà du forfait, encore dues\./);
  assert.deepEqual([over.ref.used, over.ref.total, over.ref.over, over.ref.remaining], [22, 10, 12, 0]);
  // « Renouveler » depuis la carte : forfait neuf (ses 3 séances au-delà déduites), paiement, carte faite ; plus de carte
  // jusqu'au prochain « bientôt fini ».
  const y0 = E.setBilling(w, { clientId: "lucas", sessionsUsed: 13 }, t);
  const y = E.resolveCard(y0, over.id, "renouveler", t, { payment: "en_attente" });
  assert.notEqual(y, y0);
  assert.deepEqual([bill(y).start, bill(y).sessionsUsed, bill(y).payments.at(-1).status], [DAY, 3, "en_attente"]);
  assert.equal(cardOf(y), null);
  const again = E.setBilling(y, { clientId: "lucas", sessionsUsed: 9 }, t);
  const next = cardOf(again);
  assert.ok(next, "nouveau forfait bientôt fini : la carte revient");
  assert.equal(next.id, `c-act-forfait-lucas-${DAY}`);
  assert.equal(E.resolveCard(y0, soon.id, "renouveler", t), y0, "carte disparue : même monde");
});

test("brouillons : l'arrivée reçoit un mot de bienvenue, le forfait un rappel de forfait, le reste un mot neutre", () => {
  const w = E.syncWorld(invited({ formula: "forfait", price: 450, sessionsTotal: 10, sessionsUsed: 0 }), T(DAY, 10));
  const t = T(DAY, 10, 5);
  const arrival = E.queue(w, t, { all: true }).find(c => c.type === "activite" && c.ref && c.ref.kind === "arrivee");
  assert.ok(arrival, "carte « a rejoint ton suivi »");
  const hello = E.draftFor(w, arrival, t);
  assert.match(hello, /Lucas/);
  assert.match(hello, /suivi|programme/);
  assert.doesNotMatch(hello, /forfait|séances? sur|—|undefined|paiement/);
  /** @param {any} ref */
  const draft = ref => E.draftFor(w, /** @type {any} */ ({ id: "x", type: "activite", clientId: "lucas", ref }), t);
  assert.match(draft({ kind: "forfait", remaining: 2, total: 10 }), /2 séances/);
  assert.match(draft({ kind: "forfait", remaining: 0, total: 10 }), /forfait de 10 séances est (terminé|bouclé)/);
  assert.match(draft({ kind: "forfait", remaining: 0, total: 10, over: 12 }), /12 séances/);
  for (const kind of ["absence", "fin_programme", "depart", undefined]) {
    const d = draft({ kind });
    assert.doesNotMatch(d, /forfait|paiement|€/, `${kind} : ${d}`);
  }
});
