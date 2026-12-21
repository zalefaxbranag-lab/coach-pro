// @ts-check
// Côté business du coach : paiements corrigés ou supprimés, jour et mode d'encaissement, notes privées modifiées,
// pause avec jour de reprise et fin de suivi datée, bilans aux chiffres du moment, cartes remises dans la file,
// questions lues en entier, âge des cartes de décrochage.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach, simulate } from "../../src/demo/simulate.js";
import { tsAt, addDays } from "../../src/lib/dates.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const TZ = "Europe/Paris";
/** @param {string} key @param {number} h @param {number} [m] */
const T = (key, h, m = 0) => tsAt(key, h, m, TZ);
const DAY = "2026-12-21";

/** Monde d'un coach sans élève. @param {number} t @returns {World} */
const blank = t => ({ v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } });
/** Thomas, mensuel à 150 €, arrivé. @returns {World} */
function thomas() {
  const t = T("2026-11-01", 9);
  let w = E.addClient(blank(t), { firstName: "Thomas", level: "complet", timezone: TZ, id: "thomas", sex: "M", templateId: "tpl-fullbody-debutant" }, t);
  w = E.setBilling(w, { clientId: "thomas", formula: "mensuel", price: 150, start: "2026-11-01", nextDue: null }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, T("2026-11-01", 10));
  w = E.addPayment(w, { clientId: "thomas", amount: 150, date: "2026-12-09", status: "en_attente", id: "dec", label: "Abonnement de décembre" }, T("2026-12-09", 9));
  w = E.addPayment(w, { clientId: "thomas", amount: 1.5, date: "2026-11-09", status: "paye", paidOn: "2026-11-09", id: "typo", label: "Abonnement de novembre" }, T("2026-11-09", 9));
  return w;
}
/** @param {World} w @param {string} id @returns {any} */
const pay = (w, id) => /** @type {any} */ (E.clientOf(w, "thomas")).billing.payments.find((/** @type {any} */ p) => p.id === id);

test("paiement : encaissé un autre jour, en espèces ; mode invalide refusé", () => {
  const w = thomas();
  const now = T(DAY, 10);
  const n = E.markPaid(w, { clientId: "thomas", paymentId: "dec", paidOn: "2026-12-19", method: "especes" }, now);
  assert.deepEqual([pay(n, "dec").status, pay(n, "dec").paidOn, pay(n, "dec").method, pay(n, "dec").date], ["paye", "2026-12-19", "especes", "2026-12-09"]);
  assert.equal(E.markPaid(w, { clientId: "thomas", paymentId: "dec", method: "bitcoin" }, now), w, "mode inconnu : même monde");
  assert.equal("method" in pay(E.markPaid(w, { clientId: "thomas", paymentId: "dec" }, now), "dec"), false, "sans mode : rien d'inventé");
  // Ajouté déjà payé, par chèque ; en attente : le mode n'est pas gardé.
  const a = E.addPayment(w, { clientId: "thomas", amount: 60, status: "paye", method: "cheque", id: "s1" }, now);
  assert.equal(pay(a, "s1").method, "cheque");
  const b = E.addPayment(w, { clientId: "thomas", amount: 60, status: "en_attente", method: "cheque", id: "s2" }, now);
  assert.equal("method" in pay(b, "s2"), false);
  assert.ok(E.PAY_METHODS.includes("virement"));
});

test("paiement : corrigé (montant, encaissement, mode), jamais d'encaissement dans le futur", () => {
  const w = thomas();
  const now = T(DAY, 10);
  // 1,50 € tapé pour 150 € : corrigé, le jour d'encaissement reste celui noté.
  const fixed = E.editPayment(w, { clientId: "thomas", paymentId: "typo", amount: 150 }, now);
  assert.deepEqual([pay(fixed, "typo").amount, pay(fixed, "typo").paidOn, pay(fixed, "typo").status], [150, "2026-11-09", "paye"]);
  assert.equal(E.editPayment(fixed, { clientId: "thomas", paymentId: "typo", amount: 150 }, now), fixed, "rien ne change : même monde");
  assert.equal(E.editPayment(w, { clientId: "thomas", paymentId: "typo", amount: 100001 }, now), w);
  assert.equal(E.editPayment(w, { clientId: "thomas", paymentId: "typo", amount: -1 }, now), w);
  assert.equal(E.editPayment(w, { clientId: "thomas", paymentId: "typo", paidOn: "2026-12-22" }, now), w, "encaissé demain : refusé");
  assert.equal(E.editPayment(w, { clientId: "thomas", paymentId: "inconnu", amount: 3 }, now), w);
  assert.equal(E.editPayment(w, { clientId: "thomas", paymentId: "typo", method: "troc" }, now), w);
  // Passé payé depuis la fiche : aujourd'hui par défaut, ou le jour donné, avec le mode.
  const paid = E.editPayment(w, { clientId: "thomas", paymentId: "dec", status: "paye", method: "virement" }, now);
  assert.deepEqual([pay(paid, "dec").paidOn, pay(paid, "dec").method], [DAY, "virement"]);
  const back = E.editPayment(w, { clientId: "thomas", paymentId: "dec", status: "paye", paidOn: "2026-12-12" }, now);
  assert.equal(pay(back, "dec").paidOn, "2026-12-12");
  // Repassé en attente : jour et mode d'encaissement retirés.
  const undone = E.editPayment(paid, { clientId: "thomas", paymentId: "dec", status: "en_attente" }, now);
  assert.equal("paidOn" in pay(undone, "dec") || "method" in pay(undone, "dec"), false);
  // Mode retiré (null), libellé vide gardé.
  const noMethod = E.editPayment(paid, { clientId: "thomas", paymentId: "dec", method: null, label: "  " }, now);
  assert.equal("method" in pay(noMethod, "dec"), false);
  assert.equal(pay(noMethod, "dec").label, "Abonnement de décembre");
});

test("paiement : supprimé, il sort des paiements ; l'échéance mensuelle passée n'est pas recréée", () => {
  const t = T("2026-12-01", 9);
  let w = E.addClient(blank(t), { firstName: "Thomas", level: "complet", timezone: TZ, id: "thomas", sex: "M", templateId: "tpl-fullbody-debutant" }, t);
  w = E.setBilling(w, { clientId: "thomas", formula: "mensuel", price: 150, start: "2026-12-01", nextDue: "2026-12-01" }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, T("2026-12-01", 9, 30));
  const synced = E.syncWorld(w, T("2026-12-01", 10));
  const id = /** @type {any} */ (E.clientOf(synced, "thomas")).billing.payments[0].id;
  const gone = E.removePayment(synced, { clientId: "thomas", paymentId: id }, T(DAY, 10));
  assert.equal(/** @type {any} */ (E.clientOf(gone, "thomas")).billing.payments.length, 0);
  assert.equal(E.removePayment(gone, { clientId: "thomas", paymentId: id }, T(DAY, 10)), gone, "déjà supprimé : même monde");
  const later = E.syncWorld(gone, T(DAY, 11));
  assert.equal(/** @type {any} */ (E.clientOf(later, "thomas")).billing.payments.length, 0, "pas recréé");
});

test("note privée : modifiée (date de création gardée, editedAt), vide ou identique refusée", () => {
  let w = thomas();
  w = E.addNote(w, { clientId: "thomas", text: "Genou fragile", id: "n1" }, T("2026-12-01", 9));
  const now = T(DAY, 10);
  const n = E.editNote(w, { clientId: "thomas", noteId: "n1", text: "Genou fragile : pas de sauts" }, now);
  const note = /** @type {any} */ (E.clientOf(n, "thomas")).notes[0];
  assert.deepEqual([note.text, note.at, note.editedAt], ["Genou fragile : pas de sauts", T("2026-12-01", 9), now]);
  assert.equal(E.editNote(w, { clientId: "thomas", noteId: "n1", text: "   " }, now), w);
  assert.equal(E.editNote(w, { clientId: "thomas", noteId: "n1", text: "Genou fragile" }, now), w);
  assert.equal(E.editNote(w, { clientId: "thomas", noteId: "n2", text: "x" }, now), w);
});

test("suivi : pause avec jour de reprise, fin datée par le coach, reprise qui efface tout", () => {
  const w = thomas();
  const now = T(DAY, 10);
  const p = E.setClientStatus(w, { clientId: "thomas", status: "en_pause", until: "2027-01-05" }, now);
  assert.deepEqual([E.clientOf(p, "thomas")?.status, E.clientOf(p, "thomas")?.pausedUntil], ["en_pause", "2027-01-05"]);
  assert.equal(E.setClientStatus(w, { clientId: "thomas", status: "en_pause", until: DAY }, now), w, "reprise aujourd'hui : refusée");
  assert.equal(E.setClientStatus(w, { clientId: "thomas", status: "en_pause", until: "05/01" }, now), w);
  assert.equal(E.setClientStatus(p, { clientId: "thomas", status: "en_pause", until: "2027-01-05" }, now), p);
  const moved = E.setClientStatus(p, { clientId: "thomas", status: "en_pause", until: "2027-01-12" }, now);
  assert.equal(E.clientOf(moved, "thomas")?.pausedUntil, "2027-01-12", "jour de reprise déplacé");
  const open = E.setClientStatus(p, { clientId: "thomas", status: "en_pause" }, now);
  assert.equal("pausedUntil" in /** @type {any} */ (E.clientOf(open, "thomas")), false, "pause sans date");
  const ended = E.setClientStatus(p, { clientId: "thomas", status: "termine" }, now);
  const c = /** @type {any} */ (E.clientOf(ended, "thomas"));
  assert.deepEqual([c.status, c.endedBy, c.endedAt, "pausedUntil" in c], ["termine", "coach", now, false]);
  const again = /** @type {any} */ (E.clientOf(E.setClientStatus(ended, { clientId: "thomas", status: "actif" }, now), "thomas"));
  assert.deepEqual([again.status, "endedBy" in again, "endedAt" in again], ["actif", false, false]);
});

const NOW = Date.parse("2026-12-21T09:30:00Z");

test("bilan en attente : chiffres du moment (comme la fiche), figés à la validation ; la synchronisation n'écrit rien", () => {
  const w = simulate({ now: NOW });
  const k = /** @type {any} */ (w.checkins.find(x => x.id === "chk_thomas_2026-12-14"));
  assert.equal(k.status, "a_valider");
  const fresh = E.freshCheckin(w, k, NOW);
  assert.notEqual(fresh, k, "recalculé");
  assert.equal(E.freshCheckin(w, k, NOW), fresh, "même calcul, même objet (mémo)");
  assert.deepEqual(fresh.proposals, k.proposals, "les propositions ne bougent pas");
  // Les séances de sa semaine effacées après coup : le bilan en attente le voit, le bilan rangé ne bouge pas.
  const mine = { ...w.days.thomas };
  for (const key of Object.keys(mine)) if (key >= k.week && key <= addDays(k.week, 6)) mine[key] = { ...mine[key], sessions: [] };
  const w2 = { ...w, days: { ...w.days, thomas: mine } };
  const f2 = E.freshCheckin(w2, k, NOW);
  assert.equal(f2.metrics.done, 0);
  assert.ok(k.metrics.done > 0);
  const card = { type: "bilan", clientId: "thomas", ref: { checkinId: k.id } };
  assert.notEqual(E.draftFor(w2, card, NOW), E.draftFor(w, card, NOW), "le modèle de réponse suit les chiffres du moment");
  // Validation : les chiffres du moment sont rangés, puis plus rien ne bouge.
  const v = E.validateCheckin(w2, { checkinId: k.id }, NOW);
  const kv = /** @type {any} */ (v.checkins.find(x => x.id === k.id));
  assert.deepEqual([kv.status, kv.metrics.done], ["valide", 0]);
  assert.equal(E.freshCheckin(v, kv, NOW + 86400000), kv, "bilan validé : tel quel");
  // La synchronisation (toutes les minutes) ne réécrit aucun bilan.
  const s = E.syncWorld(w, NOW + 60000);
  assert.ok(s.checkins.every((x, i) => x === w.checkins[i]));
});

test("carte remise dans la file : son état (vue, reportée) est effacé ; carte inconnue : même monde", () => {
  const w = simulate({ now: NOW });
  const c = E.queue(w, NOW)[0];
  const seen = E.resolveCard(w, c.id, "plus_tard", NOW);
  assert.ok(seen.cards[c.id]);
  assert.ok(!E.queue(seen, NOW).some(x => x.id === c.id));
  const back = E.cardBack(seen, { cardId: c.id }, NOW + 1000);
  assert.equal(back.cards[c.id], undefined);
  assert.ok(E.queue(back, NOW + 1000).some(x => x.id === c.id));
  assert.equal(E.cardBack(back, { cardId: c.id }, NOW), back);
  assert.equal(E.cardBack(back, { cardId: "c-inconnue" }, NOW), back);
});

test("pause avec jour de reprise : carte « reprise prévue » le jour dit, « Reprendre le suivi » relance tout", () => {
  const w = thomas();
  const t = T("2026-12-14", 10);
  const p = E.setClientStatus(w, { clientId: "thomas", status: "en_pause", until: "2026-12-21" }, t);
  const before = E.queue(p, T("2026-12-20", 10), { all: true }).filter(c => c.id.startsWith("c-act-reprise-"));
  assert.equal(before.length, 0, "pas avant le jour dit");
  const now = T("2026-12-21", 9);
  const card = /** @type {any} */ (E.queue(p, now, { all: true }).find(c => c.id === "c-act-reprise-thomas-2026-12-21"));
  assert.ok(card);
  assert.equal(card.title, "Thomas : reprise prévue aujourd'hui");
  assert.deepEqual(card.actions.map((/** @type {any} */ a) => a.id), ["reprendre", "ouvrir", "plus_tard"]);
  const r = E.resolveCard(p, card.id, "reprendre", now);
  const c = /** @type {any} */ (E.clientOf(r, "thomas"));
  assert.equal(c.status, "actif");
  assert.equal("pausedUntil" in c, false);
  assert.ok(!E.queue(r, now, { all: true }).some(x => x.id === card.id));
  assert.equal(E.resolveCard(w, card.id, "reprendre", now), w, "pas en pause : rien");
});

test("question : tous les messages en attente comptent ; une douleur au milieu donne une réponse sur la gêne", () => {
  let w = thomas();
  const t = T("2026-12-21", 8);
  w = E.sendMessage(w, { clientId: "thomas", from: "eleve", kind: "texte", text: "Salut Steeve" }, t);
  w = E.sendMessage(w, { clientId: "thomas", from: "eleve", kind: "texte", text: "J'ai un peu mal au genou depuis hier soir" }, t + 60000);
  w = E.sendMessage(w, { clientId: "thomas", from: "eleve", kind: "texte", text: "Je fais quoi pour la séance de demain ?" }, t + 120000);
  const now = t + 3600000;
  const card = /** @type {any} */ (E.queue(w, now, { all: true }).find(c => c.type === "question" && c.clientId === "thomas"));
  assert.ok(card);
  assert.match(card.ref.allText, /mal au genou/);
  assert.deepEqual(card.actions.find((/** @type {any} */ a) => a.id === "vu")?.label, "Pas besoin de réponse");
  const d = E.draftFor(w, card, now);
  assert.match(d, /gêne/, d);
  assert.doesNotMatch(d, /prochaine séance/, d);
});

test("décrochage : la carte a l'âge de la dernière activité, pas celui du calcul de la file", () => {
  const w = simulate({ now: NOW });
  const dec = /** @type {any} */ (E.queue(w, NOW, { all: true }).find(c => c.type === "decrochage"));
  assert.ok(dec);
  assert.ok(dec.at < NOW - 86400000, new Date(dec.at).toISOString());
  assert.equal(dec.at, dec.ref.lastActivityAt);
});

test("semaine allégée proposée pour une semaine passée : plus proposée nulle part (file, compte du bilan)", () => {
  const w0 = thomas();
  const prop = (/** @type {string} */ week) => ({ id: `dec_thomas_semaine_allegee_${week}`, clientId: "thomas", at: T("2026-12-07", 9), family: /** @type {const} */ ("strategie"), kind: "semaine_allegee",
    title: "Semaine allégée la semaine prochaine", why: "Séances très dures.", status: /** @type {const} */ ("proposee"), data: { week } });
  const w = /** @type {World} */ ({ ...w0, decisions: [prop("2026-12-07"), prop("2026-12-21")] });
  const [past, cur] = /** @type {any[]} */ (w.decisions);
  // Semaine du 7 déc. finie le 13 : sans objet dès le 14 ; celle du 21 déc. reste valable toute la semaine.
  assert.equal(E.proposalExpired(past, "2026-12-13"), false);
  assert.equal(E.proposalExpired(past, "2026-12-14"), true);
  assert.equal(E.proposalExpired(cur, "2026-12-27"), false);
  assert.equal(E.proposalExpired({ ...past, status: "approuvee" }, "2026-12-30"), false, "une décision déjà tranchée n'expire pas");
  assert.equal(E.proposalExpired({ ...past, kind: "calories" }, "2026-12-30"), false, "seules les semaines allégées sont datées");
  const ids = E.queue(w, T(DAY, 10), { all: true }).filter(c => c.type === "decision").map(c => /** @type {any} */ (c.ref).decisionId);
  assert.deepEqual(ids, [cur.id], "la semaine passée n'est plus une carte « Approuver »");
  // Même depuis un écran resté ouvert : l'approuver ne fait rien (rien n'est écrit dans le passé).
  const t = T("2026-12-22", 10);
  assert.equal(E.approveDecision(w, { decisionId: past.id }, t), w, "une semaine allégée passée ne s'approuve plus");
  const ok = E.approveDecision(w, { decisionId: cur.id }, t);
  assert.equal(/** @type {any} */ (ok.decisions.find(d => d.id === cur.id)).status, "approuvee", "la semaine en cours, si");
});
