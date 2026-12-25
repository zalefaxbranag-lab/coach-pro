// @ts-check
// Lot « file et états » (v4), après deux mois de vraie vie de coach et d'élève :
// - C07 : les durées sont les vraies (douleur, silence, régularité), et une carte vue ne rabâche pas ;
// - C08 : rien d'important ne disparaît après un seul geste, ni ne tombe dans « Tout roule » ;
// - C13 : la liste, la fiche et la file jugent avec les mêmes règles ;
// - deux élèves au même prénom ; séances en présentiel que personne n'a notées ; nouveau cycle pas commencé ;
// - VE-01, VE-05, VE-10, VE-13, VE-14 : signes graves, douleurs et poids, vus par le coach.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { painEpisode } from "../../src/engine/readiness.js";
import { tsAt, addDays, weekday } from "../../src/lib/dates.js";
import { simulate } from "../../src/demo/simulate.js";
import { HEALTH_IDS } from "../../src/domain/health.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Card} Card */
/** @typedef {import("../../src/lib/types.js").Payment} Payment */

const TZ = "Europe/Paris";
/** @param {string} k @param {number} [h] @param {number} [m] */
const T = (k, h = 9, m = 0) => tsAt(k, h, m, TZ);
/** Espaces insécables → espaces. @param {unknown} s */
const sp = s => String(s).replace(/[\u00a0\u202f]/g, " ");
/** Jours de `a` à `b`. @param {string} a @param {string} b */
const span = (a, b) => { const out = []; for (let k = a; k <= b; k = addDays(k, 1)) out.push(k); return out; };

/** @returns {World} */
const blank = () => /** @type {any} */ ({
  v: 1, ns: "demo", createdAt: 0, clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null },
  coach: { id: "coach", firstName: "Léa", lastName: "Martin", brand: { color: "#123456" }, word: "élève", rules: E.normRules({ ...E.DEFAULT_RULES }) },
});
/**
 * Élève arrivé le jour `since`, avec un programme (lundi, mercredi, vendredi par défaut).
 * @param {World} w @param {string} id @param {string} first @param {string} since @param {any} [o]
 */
function join(w, id, first, since, o = {}) {
  const { last = "Test", tpl = "tpl-fullbody-debutant", billing, consent, ...rest } = o;
  let x = E.addClient(w, { id, firstName: first, lastName: last, level: "complet", format: "distance", timezone: TZ, goal: "remise_en_forme", ...rest }, T(since, 8));
  const c = E.clientOf(x, id);
  assert.ok(c && c.invite, first);
  x = E.acceptInvite(x, { code: c.invite.code }, T(since, 8, 5));
  x = E.assignProgram(x, { templateId: tpl, clientIds: [id], id: `prg_${id}` }, T(since, 8, 10));
  if (billing) x = E.setBilling(x, { clientId: id, ...billing }, T(since, 8, 15));
  for (const [scope, value] of Object.entries(consent || {})) x = E.setConsent(x, { clientId: id, scope, value }, T(since, 8, 20));
  return x;
}
/** L'élève fait sa séance du jour (`sessionId` : celle-là), à 18 h. Le même monde si rien n'est prévu. @param {World} w @param {string} id @param {string} key @param {string} [sessionId] @param {string} [note] */
function train(w, id, key, sessionId, note) {
  const plan = E.todayFor(w, id, T(key, 18), sessionId ? { sessionId } : {});
  if (!plan || (!sessionId && plan.kind !== "seance")) return w;
  let x = E.startSession(w, { clientId: id, sessionId }, T(key, 18));
  const it = E.todayFor(x, id, T(key, 18, 1))?.items.find(i => i.sets.length);
  if (x === w || !it) return w;
  x = E.logSet(x, { clientId: id, itemId: it.itemId, ...(it.unit === "sec" ? { sec: 30 } : { reps: 10 }) }, T(key, 18, 10));
  return E.finishSession(x, { clientId: id, rpe: 6, note }, T(key, 18, 40));
}
/** Séance faite avec le coach. @param {World} w @param {string} id @param {string} key */
const coached = (w, id, key) => (E.agendaFor(w, id, T(key, 12))?.today.kind === "seance" ? E.logSessionForClient(w, { clientId: id, date: key }, T(key, 20)) : w);
/** @param {World} w @param {string} id @param {string} key @param {any} pain */
const form = (w, id, key, pain) => E.saveReadiness(w, { clientId: id, sleep: 2, energy: 2, pain }, T(key, 7));
/** Cartes d'un élève. @param {World} w @param {number} t @param {string} id @param {string} [type] */
const of = (w, t, id, type) => E.queue(w, t).filter(c => c.clientId === id && (!type || c.type === type));
/** @param {World} w @param {number} t @param {string} id */
const clearOf = (w, t, id) => E.allClear(w, t).find(x => x.clientId === id);
const KNEE3 = { zone: "genou", score: 3 };

/* ================= C07 : durées ================= */

test("C07 : genou 3/10 chaque matin depuis le 2 novembre : 42 jours, le même nombre partout, et trois cartes en six semaines", () => {
  let w = join(blank(), "ana", "Ana", "2026-10-26");
  const seen = [];
  const ids = new Set();
  for (const k of span("2026-11-02", "2026-12-13")) {
    w = train(form(w, "ana", k, KNEE3), "ana", k); // sa séance compte : la douleur est le seul sujet
    for (const c of of(w, T(k), "ana", "securite")) { ids.add(c.id); seen.push(k); w = E.resolveCard(w, c.id, "vu", T(k)); }
  }
  assert.deepEqual(seen, ["2026-11-09", "2026-11-16", "2026-11-30"], "au 8e jour, une semaine après, puis toutes les deux semaines");
  assert.equal(ids.size, 1, "une seule carte par douleur : son identifiant ne glisse pas");
  const t = T("2026-12-13");
  const card = E.queue(w, t, { all: true }).find(c => c.clientId === "ana" && c.type === "securite");
  assert.equal(card?.title, "Ana : douleur au genou depuis 42 jours");
  assert.match(sp(card?.why), /^Vu avec Ana le 30 nov\., toujours là\. Signalée depuis le 2 nov\., jusqu'à 3\/10\./, "ce qui a été fait se lit en premier");
  assert.equal(E.clientState(w, "ana", t).sentence, "Ana signale une douleur au genou depuis 42 jours.");
  assert.equal(E.todayFor(w, "ana", t)?.consult, "Ta douleur au genou dure depuis 42 jours : parles-en à un professionnel de santé.");
  assert.match(sp(E.weeklyCheckin(/** @type {any} */ (E.clientOf(w, "ana")), E.programFor(w, "ana"), E.daysOf(w, "ana"), "2026-12-07", E.rulesOf(w), t).summary.text), /Douleur au genou depuis 42 jours \(2 nov\.\), jusqu'à 3\/10\./);
  assert.match(E.draftFor(w, /** @type {Card} */ (card), t), /depuis 42 jours/);
  assert.ok(!clearOf(w, t, "ana"), "toujours là : pas « Tout roule »");
});

test("C07 : ce qui interrompt une douleur : sept jours sans la noter, ou trois « aucune » de suite ; pas une bonne journée", () => {
  const D = "2026-12-01";
  /** @param {(number|null|undefined)[]} notes une par jour depuis le 1er déc. : note, null (« aucune »), undefined (rien) */
  const days = notes => Object.fromEntries(notes.map((n, i) => [addDays(D, i), n === undefined ? {} : { readiness: /** @type {any} */ ({ sleep: 2, energy: 2, at: T(addDays(D, i), 7), pain: n === null ? null : { zone: "genou", score: n } }) }]));
  const today = (/** @type {any[]} */ n) => addDays(D, n.length - 1);
  /** @param {any[]} n */
  const since = n => { const e = painEpisode(/** @type {any} */ (days(n)), today(n), "genou"); return e && [e.since, e.days]; };
  assert.deepEqual(since([3, 3, null, 3, 3]), [D, 5], "une bonne journée au milieu");
  assert.deepEqual(since([3, null, null, null, 3]), ["2026-12-05", 1], "trois « aucune » : une nouvelle douleur");
  assert.deepEqual(since([3, ...Array(6).fill(undefined), 3]), [D, 8], "une forme par semaine : la même douleur");
  assert.deepEqual(since([3, ...Array(7).fill(undefined), 3]), ["2026-12-09", 1], "plus de sept jours sans rien : une autre");
  assert.equal(since([3, null, null, null]), null, "finie");
  assert.deepEqual(since([3, undefined, undefined]), [D, 3], "pas de réponse : on ne la dit pas finie");
  // VE-14 : deux petites gênes à huit jours d'écart, « aucune » entre les deux : rien qui dure, chez personne.
  let w = join(blank(), "nadia", "Nadia", "2026-12-14");
  for (const [i, k] of span("2026-12-21", "2026-12-29").entries()) w = form(w, "nadia", k, i === 0 || i === 8 ? { zone: "genou", score: 2 } : null);
  assert.equal(E.todayFor(w, "nadia", T("2026-12-29"))?.consult, undefined);
  assert.deepEqual(of(w, T("2026-12-29"), "nadia", "securite"), []);
  // Une douleur qui dure, puis « aucune » ce matin : l'élève ne lit plus « parles-en ».
  for (const k of span("2027-01-11", "2027-01-21")) w = form(w, "nadia", k, KNEE3);
  assert.match(E.todayFor(w, "nadia", T("2027-01-21"))?.consult || "", /11 jours/);
  assert.equal(E.todayFor(form(w, "nadia", "2027-01-22", null), "nadia", T("2027-01-22"))?.consult, undefined);
});

test("C07 : une carte vue revient quand il y a du nouveau : redite au seuil un autre jour (RC1-18), nettement plus forte, autre zone, forte ; pas quand elle baisse", () => {
  let w = join(blank(), "ana", "Ana", "2026-11-02");
  const D = "2026-12-07";
  w = form(w, "ana", D, { zone: "genou", score: 5 });
  const first = of(w, T(D), "ana", "securite")[0];
  assert.equal(first.title, "Ana a mal au genou (5/10)");
  w = E.resolveCard(w, first.id, "vu", T(D));
  assert.equal(E.clientState(w, "ana", T(D, 10)).label, "À surveiller", "vue : plus « Sécurité », jamais « Tout roule »");
  const next = (/** @type {any} */ pain, d = 1) => of(form(w, "ana", addDays(D, d), pain), T(addDays(D, d)), "ana", "securite").map(c => c.title);
  assert.deepEqual(next({ zone: "genou", score: 5 }), ["Ana a mal au genou (5/10)"], "la même, redite le lendemain, au-dessus du seuil");
  assert.deepEqual(next({ zone: "genou", score: 3 }), [], "sous le seuil : elle baisse");
  assert.deepEqual(next({ zone: "genou", score: 7 }), ["Ana a mal au genou (7/10)"], "deux points de plus");
  assert.deepEqual(next({ zone: "epaule", score: 5 }), ["Ana a mal à l'épaule (5/10)"], "une autre zone");
  assert.deepEqual(next({ zone: "genou", score: 4, note: "ça a craqué, je ne peux plus appuyer" }), ["Ana : douleur forte au genou (4/10)"]);
  // Légère, mais toujours là une semaine après : un rappel, qui dit ce qui a été fait.
  let x = w;
  for (let i = 1; i <= 7; i++) { x = form(x, "ana", addDays(D, i), { zone: "genou", score: 3 }); assert.equal(of(x, T(addDays(D, i)), "ana", "securite").length, i === 7 ? 1 : 0, `jour ${i}`); }
  assert.match(of(x, T(addDays(D, 7)), "ana", "securite")[0].why, /^Vu avec Ana le 7 déc\., toujours là\. Signalée depuis le 7 déc\./);
  // Plus notée depuis trois jours : pas de rappel.
  assert.deepEqual(of(form(w, "ana", addDays(D, 7), null), T(addDays(D, 7)), "ana", "securite"), []);
});

test("C07 : deux douleurs finies au même endroit, jamais vues : deux cartes, chacune avec son jour", () => {
  let w = join(blank(), "ana", "Ana", "2026-11-02");
  for (const k of ["2026-12-01", "2026-12-09"]) w = form(w, "ana", k, { zone: "genou", score: 6 });
  for (const k of ["2026-12-10", "2026-12-11", "2026-12-12"]) w = form(w, "ana", k, null);
  assert.deepEqual(of(w, T("2026-12-12"), "ana", "securite").map(c => sp(c.title)), ["Ana a eu mal au genou (6/10) mercredi", "Ana a eu mal au genou (6/10) le 1er déc."]);
});

test("contrat `Readiness.pains` : deux douleurs le même jour, deux cartes, la plus forte d'abord ; une zone notée en deuxième compte dans sa durée", () => {
  let w = join(blank(), "ana", "Ana", "2026-11-02");
  const D = "2026-12-01";
  for (const [i, k] of span(D, "2026-12-10").entries()) {
    w = form(w, "ana", k, { zone: "genou", score: 6 });
    // Écrit par le lot santé : `pain` reste la plus forte, `pains` les liste toutes.
    const r = /** @type {any} */ (E.daysOf(w, "ana")[k].readiness);
    w = { ...w, days: { ...w.days, ana: { ...w.days.ana, [k]: { ...w.days.ana[k], readiness: { ...r, pains: [{ zone: "genou", score: 6 }, ...(i === 0 ? [] : [{ zone: "epaule", score: 3 }])] } } } } };
  }
  const t = T("2026-12-10");
  assert.deepEqual(E.painListOf(E.daysOf(w, "ana")["2026-12-10"].readiness), [{ zone: "genou", score: 6 }, { zone: "epaule", score: 3 }]);
  assert.deepEqual(E.painListOf(/** @type {any} */ ({ pain: { zone: "dos", score: 2 } })), [{ zone: "dos", score: 2 }]);
  assert.deepEqual([E.painListOf(null), E.painListOf(/** @type {any} */ ({ pain: null }))], [[], []]);
  assert.deepEqual(of(w, t, "ana", "securite").map(c => c.title), ["Ana a mal au genou (6/10), depuis 10 jours", "Ana : douleur à l'épaule depuis 9 jours"]);
});

test("C07 : cartes déjà vues avant ce lot (une par jour, une par « plus de 7 jours ») : la même douleur, déjà vue", () => {
  let w = join(blank(), "ana", "Ana", "2026-10-26");
  for (const k of span("2026-11-02", "2026-11-20")) w = form(w, "ana", k, { zone: "genou", score: 4 });
  const t = T("2026-11-20");
  assert.equal(of(w, t, "ana", "securite").length, 1);
  for (const id of ["c-sec-pain-ana-2026-11-18-genou", "c-sec-long-ana-genou-2026-11-06"]) {
    const old = { ...w, cards: { [id]: { done: T("2026-11-18") } } };
    assert.deepEqual(of(old, t, "ana", "securite"), [], id);
    assert.match(E.board(old, t).follow[0].sub, /^Vu avec Ana mercredi · revient/, id);
  }
});

test("C07 : « N semaines complètes d'affilée » : le vrai nombre, et une félicitation par palier, une seule fois", () => {
  let w = join(blank(), "ines", "Inès", "2026-09-07");
  /** @type {string[]} */
  const cards = [];
  for (const k of span("2026-09-07", "2027-01-31")) {
    for (const c of of(w, T(k), "ines", "bravo").filter(c => c.ref.kind === "regularite")) { cards.push(`${k} ${c.ref.weeks}`); w = E.resolveCard(w, c.id, "feliciter", T(k)); }
    if (k === "2026-10-13") assert.equal(E.clientState(w, "ines", T(k)).sentence, "Inès n'a manqué aucune séance depuis 5 semaines.");
    w = train(w, "ines", k);
  }
  assert.deepEqual(cards, ["2026-10-05 4", "2026-11-02 8", "2026-11-30 12"]);
  assert.equal(E.regularWeeks(w, "ines", T("2027-01-31", 21)).weeks, 20);
  assert.equal(new Set(w.messages.filter(m => m.card === "felicitations").map(m => (m.text || "").match(/\d+/)?.[0])).size, 3, "4, 8 puis 12 : jamais deux fois le même");
});

test("C07 : silence et séances pas faites : jamais plafonnés, jamais « aucune saisie » après des séances", () => {
  let w = join(blank(), "tom", "Tom", "2026-09-07");
  for (const k of span("2026-09-07", "2026-10-02")) w = train(w, "tom", k);
  for (const [k, n, missed] of /** @type {[string, number, number][]} */ ([["2026-12-31", 90, 38], ["2027-01-01", 91, 38], ["2027-02-01", 122, 51]])) {
    const c = of(w, T(k), "tom", "decrochage")[0];
    assert.equal(c.title, `Tom n'a rien noté depuis ${n} jours`);
    assert.match(sp(c.why), new RegExp(`^Dernière saisie le 2 oct\\. ${missed} séances manquées, les dernières `));
  }
  // Il se pèse chaque jour, mais ne s'entraîne plus : le compte ne s'arrête pas à 63 jours.
  let x = w;
  for (const k of span("2026-10-03", "2027-01-31")) x = E.logWeight(x, { clientId: "tom", kg: 80 }, T(k, 7));
  const c = of(x, T("2027-01-31"), "tom", "decrochage")[0];
  assert.equal(c.title, "Tom : pas de séance depuis le 2 oct.");
  assert.match(c.why, /51 séances manquées/);
  // Passé à distance, ses séances notées par le coach restent les siennes.
  let s = join(blank(), "so", "Sophie", "2026-11-02", { format: "presentiel" });
  for (const k of span("2026-11-02", "2026-12-18")) s = coached(s, "so", k);
  s = E.updateClient(s, { clientId: "so", patch: { format: "distance" }, format: "distance" }, T("2026-12-19"));
  assert.equal(E.clientOf(s, "so")?.format, "distance");
  assert.deepEqual(of(s, T("2026-12-20"), "so", "decrochage"), [], "séance avant-hier : rien à relancer");
});

/* ================= C08 : rien ne disparaît ================= */

/** Tom fait ses séances jusqu'au vendredi 13 nov., puis plus rien. */
function mute() {
  let w = join(blank(), "tom", "Tom", "2026-11-02", { billing: { formula: "mensuel", price: 120, nextDue: "2026-12-28" } });
  for (const k of span("2026-11-02", "2026-11-13")) w = train(w, "tom", k);
  return w;
}

test("C08 : élève relancé, toujours muet : la carte revient au 7e jour, dit ce qui a été fait, puis toutes les deux semaines", () => {
  let w = mute();
  assert.deepEqual([...E.REMIND_DAYS], [7, 14]);
  const D = "2026-11-17";
  const c0 = of(w, T(D), "tom", "decrochage")[0];
  w = E.resolveCard(w, c0.id, "relancer", T(D));
  /** @type {string[]} */
  const back = [];
  const drafts = [E.draftFor(w, c0, T(D))];
  for (const k of span(D, "2027-01-15")) {
    const t = T(k, 10);
    const c = of(w, t, "tom", "decrochage")[0];
    const b = E.board(w, t);
    assert.ok(!b.clear.some(x => x.clientId === "tom"), `${k} : jamais « Tout roule »`);
    if (!c) {
      assert.equal(E.clientState(w, "tom", t).label, "Relance envoyée");
      if (k !== D && !b.seen.length) assert.match(b.follow[0].sub, /· revient /);
      continue;
    }
    back.push(k);
    assert.equal(c.id, c0.id, "même identifiant tant que la cause dure");
    assert.equal(E.clientState(w, "tom", t).label, "À relancer");
    drafts.push(E.draftFor(w, c, t));
    if (back.length === 1) assert.match(c.why, /^Relance envoyée le 17 nov\., toujours rien\. Dernière saisie/);
    if (back.length === 2) assert.match(sp(c.why), /^2 relances envoyées, la dernière le 24 nov\., toujours rien\. Dernière saisie/);
    w = E.resolveCard(w, c.id, "relancer", t);
  }
  assert.deepEqual(back, ["2026-11-24", "2026-12-08", "2026-12-22", "2027-01-05"]);
  assert.notEqual(drafts[1], drafts[0], "la deuxième relance ne répète pas la première");
  assert.doesNotMatch(drafts.join(" "), /relancé|raté|partant/);
  // Il revient : tout s'efface d'un coup.
  w = train(w, "tom", "2027-01-15");
  assert.deepEqual([of(w, T("2027-01-16"), "tom", "decrochage").length, E.board(w, T("2027-01-16")).follow.length], [0, 0]);
});

test("C08 : un message écrit depuis le fil à un élève déjà silencieux vaut une relance ; une pesée ne refait pas une carte", () => {
  let w = mute();
  w = E.sendMessage(w, { clientId: "tom", from: "coach", kind: "texte", text: "Tout va bien Tom ?" }, T("2026-11-17", 12));
  assert.deepEqual(of(w, T("2026-11-18"), "tom", "decrochage"), []);
  assert.equal(E.clientState(w, "tom", T("2026-11-18")).label, "Message envoyé");
  assert.match(of(w, T("2026-11-24"), "tom", "decrochage")[0].why, /^Message envoyé le 17 nov\., toujours rien\./);
  // Il se pèse le 20 : toujours pas de séance, mais la carte ne repart pas de zéro.
  const x = E.logWeight(w, { clientId: "tom", kg: 80 }, T("2026-11-20", 7));
  assert.deepEqual(of(x, T("2026-11-21"), "tom", "decrochage"), []);
  assert.equal(of(x, T("2026-11-24"), "tom", "decrochage")[0].id, of(w, T("2026-11-24"), "tom", "decrochage")[0].id);
});

test("C08 : paiement relancé et toujours dû, forfait vu puis dépassé, perte rapide vue : ils reviennent, sans harceler", () => {
  let w = join(blank(), "eve", "Eve", "2026-11-02", { billing: { formula: "mensuel", price: 120, nextDue: "2026-11-05" } });
  w = E.syncWorld(w, T("2026-11-05"));
  /** @type {string[]} */
  const asked = [];
  for (const k of span("2026-11-05", "2026-12-20")) for (const c of of(w, T(k), "eve").filter(x => x.ref.kind === "paiement" && x.ref.date === "2026-11-05")) { asked.push(k); w = E.resolveCard(w, c.id, "relancer", T(k)); }
  assert.deepEqual(asked, ["2026-11-13", "2026-11-20", "2026-12-04", "2026-12-18"]);
  const pay = E.queue(w, T("2026-12-20"), { all: true }).find(c => c.ref.kind === "paiement" && c.ref.date === "2026-11-05");
  assert.match(sp(pay?.why), /^4 rappels envoyés, le dernier vendredi, toujours rien reçu\. /);
  assert.ok(!clearOf(w, T("2026-12-20"), "eve"));
  // Marqué payé : plus rien, ni carte ni suivi. Par erreur, puis corrigé : la carte revient tout de suite, neuve.
  const paid = E.resolveCard(w, String(pay?.id), "paye", T("2026-12-20"));
  assert.ok(!E.queue(paid, T("2026-12-20"), { all: true }).some(c => c.id === pay?.id));
  const eve = /** @type {any} */ (E.clientOf(paid, "eve"));
  const undone = { ...paid, clients: paid.clients.map(c => (c === eve ? { ...c, billing: { ...c.billing, payments: c.billing.payments.map((/** @type {Payment} */ p) => (p.id === pay?.ref.paymentId ? { ...p, status: /** @type {const} */ ("en_attente"), paidOn: undefined } : p)) } } : c)) };
  const again = of(undone, T("2026-12-21"), "eve").find(c => c.id === pay?.id);
  assert.ok(again && !/rappel/i.test(again.why), again?.why);

  // Forfait de 3 : terminé (« Vu »), puis une séance de trop : du nouveau, la carte revient tout de suite.
  let f = join(blank(), "seb", "Seb", "2026-11-02", { format: "presentiel", billing: { formula: "forfait", price: 150, sessionsTotal: 3, sessionsUsed: 0, start: "2026-11-02" } });
  for (const k of ["2026-11-02", "2026-11-04", "2026-11-06"]) f = coached(f, "seb", k);
  const done = of(f, T("2026-11-07"), "seb").find(c => c.ref.kind === "forfait");
  assert.equal(done?.title, "Forfait de Seb : terminé");
  f = E.resolveCard(f, String(done?.id), "vu", T("2026-11-07"));
  assert.ok(!of(f, T("2026-11-08"), "seb").some(c => c.ref.kind === "forfait"));
  assert.equal(E.clientState(f, "seb", T("2026-11-08")).label, "Forfait");
  f = coached(f, "seb", "2026-11-09");
  const over = of(f, T("2026-11-10"), "seb").find(c => c.ref.kind === "forfait");
  assert.equal(over?.title, "Forfait de Seb : 1 séance au-delà");
  assert.match(sp(over?.why), /^Vu (samedi|le 7 nov\.), toujours pas renouvelé\. .* encore due\.$/);
  f = E.resolveCard(f, String(over?.id), "vu", T("2026-11-10"));
  for (const k of span("2026-11-11", "2026-11-23")) assert.ok(!of(f, T(k), "seb").some(c => c.ref.kind === "forfait"), k);
  assert.ok(of(f, T("2026-11-24"), "seb").some(c => c.ref.kind === "forfait"), "toujours dépassé deux semaines après");

  // Perte rapide : vue, elle n'est pas rangée dans « Tout roule », et ne revient pas au changement de semaine.
  let y = join(blank(), "yan", "Yanis", "2026-11-02");
  for (const [i, k] of span("2026-11-02", "2026-12-20").entries()) y = E.logWeight(y, { clientId: "yan", kg: Math.round((82 - i * 0.17) * 10) / 10 }, T(k, 7));
  const t = T("2026-12-10");
  const loss = of(y, t, "yan", "securite")[0];
  assert.equal(loss.title, "Yanis perd du poids vite");
  y = E.resolveCard(y, loss.id, "vu", t);
  assert.equal(E.clientState(y, "yan", T("2026-12-11")).label, "À relancer", "il ne s'entraîne pas : ce qui attend d'abord");
  assert.ok(!clearOf(y, T("2026-12-11"), "yan"));
  assert.deepEqual(of(y, T("2026-12-14"), "yan", "securite"), [], "lundi : la même perte");
  assert.match(of(y, T("2026-12-17"), "yan", "securite")[0].why, /^Vu le 10 déc\., ça continue\. −/);
});

test("C08 : plusieurs paiements en retard d'un élève : une carte, leur total, un seul rappel, et une séance de plus ne refait pas une carte", () => {
  let w = join(blank(), "ger", "Gérard", "2026-11-02", { billing: { formula: "seance", price: 55 } });
  /** Séances à 55 €, le 3, le 5, le 7… : chacune passe en retard huit jours après. */
  const due = ["2026-11-03", "2026-11-05", "2026-11-07", "2026-11-09", "2026-11-11"];
  for (const k of due) w = E.addPayment(w, { clientId: "ger", amount: 55, date: k, label: "Séance", id: `p${k}` }, T(k, 20));
  const pays = (/** @type {World} */ x, /** @type {string} */ k) => of(x, T(k), "ger").filter(c => c.ref.kind === "paiement");
  // Un seul : la carte de toujours. Deux, trois : leurs montants ; plus : du premier au dernier.
  assert.deepEqual(pays(w, "2026-11-11").map(c => [c.id, sp(c.title)]), [["c-act-pay-p2026-11-03", "Gérard : 55 € en retard de 8 jours"]]);
  assert.deepEqual(pays(w, "2026-11-13").map(c => [sp(c.title), sp(c.why)]), [["Gérard : 110 € en retard (2 paiements)", "55 € du 3 nov. et 55 € du 5 nov."]]);
  const [g] = pays(w, "2026-11-17");
  assert.deepEqual([sp(g.title), sp(g.why)], ["Gérard : 220 € en retard (4 paiements)", "Échéances du 3 nov. au 9 nov., 14 jours de retard pour la plus ancienne."]);
  assert.equal(E.queue(w, T("2026-11-17"), { all: true }).filter(c => c.ref.kind === "paiement").reduce((n, c) => n + c.ref.amount, 0), 220, "toutes les cartes : chaque paiement une fois");
  // Un rappel : un seul message, le total ; tout va dans « À suivre », en une ligne.
  const t = T("2026-11-17"), n0 = w.messages.length;
  w = E.resolveCard(w, g.id, "relancer", t);
  const sentNow = w.messages.slice(n0);
  assert.equal(sentNow.length, 1);
  assert.match(sp(sentNow[0].text), /4 paiements.*\(du 3 nov\. au 9 nov\.\).*220 €/);
  assert.deepEqual(pays(w, "2026-11-17"), []);
  const seen = E.board(w, t).seen.filter(c => c.clientId === "ger");
  assert.deepEqual([seen.length, sp(seen[0].title), seen[0].ref.cardIds.length], [1, "Gérard : 220 € en retard (4 paiements)", 4], "« Déjà vus » : une ligne, un seul « Remettre »");
  // Deux jours après, la séance du 11 passe en retard : elle rejoint les autres, sans carte à part ; le total suit.
  const k2 = "2026-11-19";
  assert.deepEqual(pays(w, k2), []);
  const row = E.board(w, T(k2)).follow.filter(x => x.clientId === "ger" && /paiement/.test(x.title));
  assert.deepEqual(row.map(x => [sp(x.title), sp(x.sub)]), [["Gérard : 275 € en retard (5 paiements)", "Rappel envoyé mardi · revient dans 5 jours si rien ne change"]]);
  assert.ok(!clearOf(w, T(k2), "ger"));
  // Au 7e jour, tout revient ensemble, et le message suivant est un autre message.
  const [b] = pays(w, "2026-11-24");
  assert.deepEqual([sp(b.title), /^Rappel envoyé .*, toujours rien reçu\. Échéances du 3 nov\. au 11 nov\./.test(sp(b.why))], ["Gérard : 275 € en retard (5 paiements)", true], b.why);
  assert.notEqual(E.draftFor(w, b, T("2026-11-24")), E.draftFor(w, { ...b, ref: { ...b.ref, again: 0 } }, T("2026-11-24")));
  // « Marquer payé » : le plus ancien seulement ; un autre payé dans Activité : plus que ceux qui restent dus.
  const one = E.resolveCard(w, b.id, "paye", T("2026-11-24"));
  assert.deepEqual(pays(one, "2026-11-24").map(c => [sp(c.title), c.ref.date]), [["Gérard : 220 € en retard (4 paiements)", "2026-11-05"]]);
  // « Plus tard » reporte tout, « Remettre » rend tout.
  const later = E.resolveCard(w, b.id, "plus_tard", T("2026-11-24"));
  assert.deepEqual([pays(later, "2026-11-24").length, pays(later, "2026-11-25").length], [0, 1]);
  const again = E.resolveCard(w, b.id, "relancer", T("2026-11-24"));
  const back = E.board(again, T("2026-11-24")).seen.filter(c => c.clientId === "ger" && c.ref.cardIds).reduce((x, c) => c.ref.cardIds.reduce((/** @type {World} */ y, /** @type {string} */ id) => E.cardBack(y, { cardId: id }, T("2026-11-24", 9, 5)), x), again);
  assert.match(sp(pays(back, "2026-11-24")[0].why), /^2 rappels envoyés, le dernier aujourd'hui, toujours rien reçu\. /, "le message est parti : la carte le dit");
});

test("C08 : rappel envoyé pour un seul de ses paiements (Activité) : les autres attendent toujours, et la carte ne dit pas « rappel envoyé » pour tous", () => {
  let w = join(blank(), "ger", "Gérard", "2026-11-02");
  for (const k of ["2026-11-03", "2026-11-05", "2026-11-07"]) w = E.addPayment(w, { clientId: "ger", amount: 55, date: k, id: `p${k}` }, T(k, 20));
  const t = T("2026-11-17");
  w = E.resolveCard(w, "c-act-pay-p2026-11-05", "relancer", t, { text: "Bonjour Gérard, et la séance du 5 ?" });
  const [g] = of(w, t, "ger").filter(c => c.ref.kind === "paiement");
  assert.deepEqual([sp(g.title), sp(g.why)], ["Gérard : 110 € en retard (2 paiements)", "55 € du 3 nov. et 55 € du 7 nov."]);
  // Son retour, une semaine après : les trois ensemble, sans prétendre que chacun a été rappelé.
  const [b] = of(w, T("2026-11-24"), "ger").filter(c => c.ref.kind === "paiement");
  assert.deepEqual([sp(b.title), /rappel/i.test(b.why)], ["Gérard : 165 € en retard (3 paiements)", false]);
});

test("C08 : idempotence : la file ne bouge pas d'un calcul à l'autre, « Remettre » rend l'état d'avant, « Plus tard » ne compte pas comme un geste", () => {
  const w0 = simulate({ seed: 7, now: T("2026-12-21", 9, 30) });
  const t = T("2026-12-21", 9, 31);
  const ids = E.queue(w0, t).map(c => c.id);
  assert.deepEqual(E.queue(w0, t).map(c => c.id), ids);
  assert.deepEqual(E.queue(w0, t + 3600000).map(c => c.id).sort(), ids.slice().sort());
  for (const c of E.queue(w0, t)) {
    if (c.type === "bilan" || c.type === "question" || (c.type === "securite" && c.ref.kind === "sante")) continue;
    // « Vu », puis « Remettre » : exactement comme avant (aucune trace, une carte neuve).
    const seen = E.resolveCard(w0, c.id, "vu", t);
    assert.ok(!E.queue(seen, t).some(x => x.id === c.id), c.title);
    assert.ok(E.board(seen, t).seen.some(x => x.id === c.id), `« Déjà vus aujourd'hui » : ${c.title}`);
    const back = E.cardBack(seen, { cardId: c.id }, t + 1000);
    assert.deepEqual(back.cards, w0.cards, c.title);
    assert.ok(E.queue(back, t + 1000).some(x => x.id === c.id), c.title);
    // « Plus tard » : la carte revient à l'heure dite, sans rien de « fait ».
    const later = E.cardLater(w0, { cardId: c.id, until: t + 2 * 3600000 }, t);
    assert.ok(!E.queue(later, t).some(x => x.id === c.id) && E.queue(later, t + 2 * 3600000 + 1).some(x => x.id === c.id), c.title);
    assert.equal(E.queue(later, t + 2 * 3600000 + 1).find(x => x.id === c.id)?.why, E.queue(w0, t + 2 * 3600000 + 1).find(x => x.id === c.id)?.why);
  }
  // Une relance envoyée ne se reprend pas : « Remettre » remet la carte, qui le dit.
  let w = mute();
  const D = T("2026-11-17");
  const c = of(w, D, "tom", "decrochage")[0];
  w = E.resolveCard(w, c.id, "relancer", D);
  w = E.cardBack(w, { cardId: c.id }, D + 60000);
  assert.match(of(w, D + 120000, "tom", "decrochage")[0].why, /^Relance envoyée aujourd'hui, toujours rien\./);
  // Deux relances le même jour : une seule journée de rappel.
  w = E.resolveCard(w, c.id, "relancer", D + 180000);
  assert.ok(of(w, T("2026-11-24"), "tom", "decrochage").length, "toujours sept jours");
});

test("C08 : écrire à l'élève sur son questionnaire santé ne règle pas la carte : elle revient jusqu'à « Vu avec »", () => {
  const D = "2026-12-14", t = T(D);
  let w = E.answerHealth(join(blank(), "nina", "Nina", D), { clientId: "nina", answers: Object.fromEntries(HEALTH_IDS.map(h => [h, h === "coeur_tension"])) }, T(D, 8, 30));
  const c = of(w, t, "nina", "securite")[0];
  assert.equal(c?.title, "Nina a répondu « oui » au questionnaire santé");
  w = E.resolveCard(w, c.id, "repondre", t, { text: "Lequel prends-tu ?" });
  assert.deepEqual(of(w, t + 1, "nina", "securite"), []);
  assert.equal(E.clientState(w, "nina", T("2026-12-19")).tone, "warn", "plus « Sécurité », pas « Tout roule »");
  const back = of(w, T("2026-12-21"), "nina", "securite")[0];
  assert.match(sp(back.why), /^Message envoyé le 14 déc\. Oui à : .* Confirme que tu en as tenu compte\.$/);
  const done = E.resolveCard(w, back.id, "vu", T("2026-12-21"));
  assert.ok(!E.queue(done, T("2027-01-10"), { all: true }).some(x => x.ref.kind === "sante"));
});

test("C08 : répondre à une douleur ne fait pas disparaître la question posée à côté", () => {
  const D = "2026-12-14", t = T(D);
  let w = join(blank(), "ana", "Ana", "2026-12-07");
  w = E.sendMessage(w, { clientId: "ana", from: "eleve", kind: "texte", text: "Je peux décaler vendredi ?" }, T(D, 8));
  // La note de sa douleur part aussi dans le fil, liée à la douleur.
  w = E.sendMessage(form(w, "ana", D, { zone: "genou", score: 6 }), { clientId: "ana", from: "eleve", kind: "texte", text: "ça tire en descendant", ref: { type: "alerte", id: `pain_${D}_genou`, label: "Douleur au genou" } }, T(D, 8, 5));
  assert.equal(E.unansweredOf(w, "ana", t).length, 2);
  const health = of(w, t, "ana", "securite")[0];
  const n = E.resolveCard(w, health.id, "repondre", t, { text: "On ménage le genou aujourd'hui." });
  assert.deepEqual(E.unansweredOf(n, "ana", t + 1).map(m => m.text), ["Je peux décaler vendredi ?"], "sa question attend toujours, sa douleur a sa réponse");
  assert.equal(of(n, t + 1, "ana", "question").length, 1);
  // Un mot écrit depuis le fil répond à tout, comme avant.
  assert.deepEqual(E.unansweredOf(E.sendMessage(w, { clientId: "ana", from: "coach", kind: "texte", text: "Oui, et ménage-toi." }, t), "ana", t + 1), []);
});

/** Un texte cassé : un trou, deux points ou deux espaces de suite (« 3 janv.. », « Julie M.. »). */
const BROKEN = /\bNaN\b|undefined|\bnull\b|\[object|\s,|\(\)| {2}|(?<!\.)\.\.(?!\.)/;

test("C08 : chaque élève suivi est quelque part, et « Tout roule » ne contient ni carte, ni sujet à suivre, ni état à surveiller", () => {
  for (const [seed, from] of /** @type {[number, string][]} */ ([[7, "2026-12-21"], [40, "2027-01-04"], [99, "2026-11-30"]])) {
    let w = simulate({ seed, now: T(from, 9, 30) });
    for (let d = 0; d < 21; d++) {
      const t = T(addDays(from, d), 10);
      w = E.syncWorld(w, t);
      const b = E.board(w, t);
      const active = w.clients.filter(c => !c.status || c.status === "actif").map(c => c.id);
      const people = (/** @type {Card[]} */ l) => l.flatMap(c => [c.clientId, ...(c.ref?.clientIds || [])]);
      const everywhere = new Set([...people(b.cards), ...people(b.seen), ...b.follow.map(x => x.clientId), ...b.clear.map(x => x.clientId)]);
      assert.deepEqual(active.filter(id => !everywhere.has(id)), [], `${seed} ${addDays(from, d)}`);
      const busy = new Set([...people(b.cards), ...b.follow.map(x => x.clientId)]);
      for (const x of b.clear) {
        assert.ok(!busy.has(x.clientId), `${x.clientId} : une carte et « Tout roule »`);
        const s = E.clientState(w, x.clientId, t);
        assert.ok(s.tone !== "warn" && s.tone !== "danger", `${x.clientId} : ${s.sentence}`);
      }
      const said = [...E.queue(w, t, { all: true }).flatMap(c => [c.title, c.why, E.draftFor(w, c, t)]), ...b.seen.map(c => c.title), ...b.follow.flatMap(x => [x.title, x.sub]), ...active.map(id => E.clientState(w, id, t).sentence)];
      for (const s of said) assert.ok(!BROKEN.test(s), `${addDays(from, d)} : ${s}`);
      // Le coach règle une carte sur deux, de façons différentes.
      b.cards.forEach((c, i) => { if (i % 2) return; const a = c.actions[(i + d) % c.actions.length].id; w = E.resolveCard(w, c.id, a === "noter" || a === "ouvrir" || a === "une_par_une" ? "vu" : a, t, a === "repondre" ? { text: "Je regarde ça." } : undefined); });
    }
  }
});

test("C08 : un monde d'avant (états `done` seuls, sans gestes) se lit sans erreur, et ce qui dure toujours revient", () => {
  let w = mute();
  const old = { ...w, cards: { "c-dec-tom-2026-11-13": { done: T("2026-11-17") }, "c-inconnue": { done: 1 }, "c-dec-tom-2026-11-14": { snoozedUntil: 5 } } };
  assert.deepEqual(of(old, T("2026-11-20"), "tom", "decrochage"), []);
  assert.match(of(old, T("2026-11-24"), "tom", "decrochage")[0].why, /^Relance envoyée le 17 nov\., toujours rien\./);
  for (const cards of [undefined, {}, { "c-dec-tom-2026-11-13": null }, { "c-dec-tom-2026-11-13": { log: "?" } }, { "c-dec-tom-2026-11-13": { log: [null, { at: "x" }] } }]) {
    const x = /** @type {any} */ ({ ...w, cards });
    assert.equal(of(x, T("2026-11-24"), "tom", "decrochage").length, 1);
    assert.equal(E.board(x, T("2026-11-24")).cards.length > 0, true);
  }
});

/* ================= C13 : une seule règle ================= */

test("C13 : rythme libre de deux séances par semaine : jamais « à relancer » pour qui garde ses habitudes, dit partout pareil quand ça décroche", () => {
  for (const [a, b] of [[1, 4], [6, 7], [2, 3], [5, 7]]) {
    let w = join(blank(), "cam", "Camille", "2026-10-05", { tpl: "tpl-renfo-coureur" });
    assert.equal(E.agendaFor(w, "cam", T("2026-10-06"))?.schedule.mode, "souple");
    for (const k of span("2026-10-05", "2026-12-20")) {
      // Trois semaines pour prendre ses habitudes.
      if (k > "2026-10-26") assert.deepEqual([E.clientState(w, "cam", T(k)).label === "À relancer", of(w, T(k), "cam", "decrochage").length], [false, 0], `${a}+${b} ${k}`);
      if (![a, b].includes(weekday(k))) continue;
      const ag = E.agendaFor(w, "cam", T(k));
      w = train(w, "cam", k, ag?.today.sessionId || ag?.next?.sessionId);
    }
    // Plus rien : la carte et l'état le disent le même jour.
    const when = span("2026-12-21", "2027-01-10").find(k => of(w, T(k), "cam", "decrochage").length);
    const says = span("2026-12-21", "2027-01-10").find(k => E.clientState(w, "cam", T(k)).label === "À relancer");
    assert.ok(when && when <= "2026-12-31", `${a}+${b} : ${when}`);
    assert.equal(says, when);
  }
});

test("C13 : la file et la liste disent « à relancer » les mêmes jours, et la même phrase", () => {
  for (const seed of [3, 11]) {
    let w = simulate({ seed, now: T("2026-12-07", 9) });
    for (const k of span("2026-12-07", "2027-01-08")) {
      const t = T(k, 9);
      w = E.syncWorld(w, t);
      for (const c of w.clients) {
        const card = of(w, t, c.id, "decrochage")[0], st = E.clientState(w, c.id, t);
        if (st.label === "À relancer") assert.equal(st.sentence.startsWith(String(card?.title)), true, `${k} ${c.id} : ${st.sentence} / ${card?.title}`);
        if (card) assert.notEqual(st.tone, "ok", `${k} ${c.id} : ${st.sentence}`);
      }
    }
  }
});

test("C13 : la séance du mercredi faite mardi n'est « manquée » nulle part, ni sur la fiche, ni dans le décrochage", () => {
  let w = join(blank(), "ana", "Ana", "2026-11-02");
  for (const k of ["2026-11-02", "2026-11-04", "2026-11-06", "2026-11-09"]) w = train(w, "ana", k);
  const next = E.agendaFor(w, "ana", T("2026-11-10"))?.next;
  w = train(w, "ana", "2026-11-10", next?.sessionId);
  const t = T("2026-11-13"); // vendredi : trois jours sans rien, sa séance du jour l'attend
  assert.ok(E.agendaFor(w, "ana", t)?.days.find(d => d.date === "2026-11-11")?.madeUp, "mercredi : faite mardi");
  assert.deepEqual(of(w, t, "ana", "decrochage"), []);
  assert.notEqual(E.clientState(w, "ana", t).label, "À relancer");
  // Vendredi non plus : là, il y a une vraie séance manquée, et une seule.
  const [c] = of(w, T("2026-11-14"), "ana", "decrochage");
  assert.deepEqual(c?.ref.missed, ["2026-11-13"]);
});

test("C13 : une semaine allégée dont la semaine est passée n'est plus « à valider » nulle part", () => {
  let w = join(blank(), "lucas", "Lucas", "2026-11-02");
  w = { ...w, decisions: [/** @type {any} */ ({ id: "d1", clientId: "lucas", at: T("2026-12-23"), family: "strategie", kind: "semaine_allegee", title: "Semaine allégée", why: "Séances très dures.", rule: "", status: "proposee", data: { week: "2026-12-28" } })] };
  const c = /** @type {any} */ (E.clientOf(w, "lucas"));
  assert.match(E.clientState(E.logSessionForClient(w, { clientId: "lucas", date: "2026-12-28" }, T("2026-12-28", 20)), "lucas", T("2026-12-29")).sentence, /à valider/);
  assert.equal(E.openProposals(w, c, "2027-01-03").length, 1);
  const t = T("2027-01-04");
  assert.deepEqual([E.openProposals(w, c, "2027-01-04").length, of(w, t, "lucas", "decision").length], [0, 0]);
  assert.doesNotMatch(E.clientState(w, "lucas", t).sentence, /à valider/);
});

/* ================= Homonymes ================= */

test("homonymes : l'initiale du nom, seulement quand deux élèves ont le même prénom, et jamais dans ce que lit l'élève", () => {
  let w = join(blank(), "j1", "Julie", "2026-12-07", { last: "Moreau" });
  w = join(w, "k", "Karim", "2026-12-07", { last: "Bensaïd" });
  assert.deepEqual(["j1", "k"].map(id => E.shownName(w, id)), ["Julie", "Karim"], "seule : son prénom");
  w = join(w, "j2", "julie", "2026-12-07", { last: "Bernard" });
  assert.deepEqual(["j1", "j2", "k"].map(id => E.shownName(w, id)), ["Julie M.", "julie B.", "Karim"]);
  let m = join(w, "j3", "Julié", "2026-12-07", { last: "Martin" });
  assert.deepEqual(["j1", "j2", "j3"].map(id => E.shownName(m, id)), ["Julie Mo.", "julie B.", "Julié Ma."], "l'initiale ne suffit pas ; accents et majuscules ne trompent pas");
  // Un élève parti sans rien devoir ne donne pas d'initiale aux autres pour toujours.
  m = E.setClientStatus(m, { clientId: "j3", status: "termine" }, T("2026-12-08"));
  assert.equal(E.shownName(m, "j1"), "Julie M.");
  assert.equal(E.shownName(m, "inconnu"), "");
  // Cartes et états : avec l'initiale, un seul point final ; ce que l'élève lit : son prénom.
  const D = "2026-12-14";
  for (const id of ["j1", "j2"]) {
    w = form(w, id, D, { zone: "genou", score: 5 });
    w = E.sendMessage(w, { clientId: id, from: "eleve", kind: "texte", text: "Je peux décaler ?" }, T(D, 8));
  }
  const t = T(D);
  assert.deepEqual(E.queue(w, t).filter(c => c.type === "securite" || c.type === "question").map(c => c.title).sort(), ["Julie M. a mal au genou (5/10)", "Julie M. t'a écrit", "julie B. a mal au genou (5/10)", "julie B. t'a écrit"]);
  for (const c of E.queue(w, t)) {
    assert.doesNotMatch(`${c.title} ${c.why}`, /[MB]\.\./, c.why);
    assert.doesNotMatch(E.draftFor(w, c, t), /[MB]\.(\s|,|$)/, "brouillon");
  }
  const card = E.queue(w, t).find(c => c.clientId === "j1" && c.type === "securite");
  const sent = E.resolveCard(w, String(card?.id), "repondre", t, { text: "Je regarde ça." });
  assert.equal(sent.messages.at(-1)?.ref?.label, "Julie a mal au genou (5/10)", "l'étiquette se lit aussi côté élève");
});

/* ================= Présentiel pas noté ================= */

/** Sophie et Gérard en présentiel, notés par le coach jusqu'au vendredi 11 décembre. @param {string} [until] */
function room(until = "2026-12-11") {
  let w = join(blank(), "sophie", "Sophie", "2026-11-16", { format: "presentiel", billing: { formula: "forfait", price: 480, sessionsTotal: 40, sessionsUsed: 0, start: "2026-11-16" } });
  w = join(w, "gerard", "Gérard", "2026-11-16", { format: "presentiel", sex: "M", billing: { formula: "seance", price: 55 } });
  for (const k of span("2026-11-16", until)) for (const id of ["sophie", "gerard"]) w = coached(w, id, k);
  return w;
}
/** @param {World} w @param {number} t @param {any} [o] */
const unnoted = (w, t, o) => E.queue(w, t, o).filter(c => c.id.startsWith("c-act-abs-"));

test("vacances du coach : une séance pas notée ne dit pas « n'est pas venu » ; plusieurs : une carte, « Je n'étais pas là », rien décompté", () => {
  const w = room();
  const one = unnoted(w, T("2026-12-15"), { split: true });
  assert.deepEqual(one.map(c => c.title).sort(), ["Gérard : séance de lundi pas notée", "Sophie : séance de lundi pas notée"]);
  assert.ok(one.every(c => !/venue?\b/.test(`${c.title} ${c.why}`)));
  // Deux semaines d'absence : tout y est encore, dans une seule carte.
  const t = T("2026-12-28");
  const [group, ...rest] = unnoted(w, t);
  assert.deepEqual([rest.length, group.title], [0, "12 séances en présentiel pas notées"]);
  assert.match(sp(group.why), /^Du lun\. 14 déc\. au ven\. 25 déc\. : Sophie \(6\) et Gérard \(6\)\./);
  assert.deepEqual(group.actions.map(a => [a.id, !!a.primary]), [["pas_la", true], ["une_par_une", false], ["plus_tard", false]]);
  assert.equal(E.resolveCard(w, group.id, "une_par_une", t), w, "la vue déplie, rien ne change");
  assert.equal(unnoted(w, t, { split: true }).length, 12);
  const n = E.resolveCard(w, group.id, "pas_la", t);
  assert.equal(unnoted(n, t).length, 0);
  // Rien de décompté, rien de facturé, rien de manqué.
  assert.deepEqual(n.clients.map(c => c.billing), w.clients.map(c => c.billing));
  const ag = E.agendaFor(n, "sophie", t);
  assert.deepEqual(ag?.days.filter(d => d.date >= "2026-12-14" && d.date < "2026-12-28" && d.kind === "seance"), []);
  assert.deepEqual(ag?.days.filter(d => d.cancelled).length, 6);
  const m = E.metrics(/** @type {any} */ (E.clientOf(n, "sophie")), E.daysOf(n, "sophie"), "2026-12-14", "2026-12-20", { program: E.programFor(n, "sophie"), today: "2026-12-28" });
  assert.deepEqual([m.planned, m.missed], [0, []]);
  assert.equal(E.regularWeeks(n, "sophie", t).weeks, E.regularWeeks(w, "sophie", T("2026-12-14")).weeks, "la série attend, elle ne casse pas");
  // « Déjà vus aujourd'hui » : une ligne ; « Remettre » rend exactement l'état d'avant.
  const seen = E.board(n, t).seen;
  assert.deepEqual([seen.length, seen[0].ref.cardIds.length], [1, 12]);
  const back = seen[0].ref.cardIds.reduce((/** @type {World} */ x, /** @type {string} */ id) => E.cardBack(x, { cardId: id }, t), n);
  assert.deepEqual([back.days, back.cards], [w.days, w.cards]);
  assert.equal(E.resolveCard(n, group.id, "pas_la", t), n, "deux touchers : rien de plus");
});

test("vacances du coach : le bilan et sa réponse ne disent pas « pas faite » d'une séance en présentiel que personne n'a notée", () => {
  let w = join(blank(), "so", "Sophie", "2026-11-02", { format: "presentiel", billing: { formula: "forfait", price: 400, sessionsTotal: 20, sessionsUsed: 0, start: "2026-11-02" } });
  for (const k of ["2026-11-02", "2026-11-04", "2026-11-06"]) w = coached(w, "so", k); // semaine d'avant : tout est noté
  const t = T("2026-11-16");
  for (const k of span("2026-11-07", "2026-11-16")) w = E.syncWorld(w, T(k, 8));
  const read = (/** @type {World} */ x) => { const chk = x.checkins.find(c => c.week === "2026-11-09"); assert.ok(chk); return E.freshCheckin(x, chk, t); };
  const a = read(w);
  assert.match(sp(a.summary?.text), /^Sophie : 3 séances en présentiel pas notées\./);
  assert.deepEqual([a.metrics.missed, a.metrics.unnoted], [[], ["2026-11-09", "2026-11-11", "2026-11-13"]]);
  assert.equal(E.sessionsSaid(a.metrics), "3 séances pas notées");
  const reply = E.draftFor(w, /** @type {any} */ ({ type: "bilan", clientId: "so", ref: { checkinId: a.id } }), t);
  assert.ok(!/manquée|séance de moins|0 séance/.test(reply), reply);
  const card = E.queue(w, t).find(c => c.type === "bilan" && c.clientId === "so" && c.ref.week === "2026-11-09");
  if (card) assert.match(sp(card.why), /3 séances pas notées\./);
  // Une notée, une décomptée (l'élève n'est pas venu), une qui n'a pas eu lieu : le bilan dit les trois.
  let x = E.logSessionForClient(w, { clientId: "so", date: "2026-11-09" }, t);
  x = E.resolveCard(x, "c-act-abs-so-2026-11-11", "decompter", t);
  x = E.resolveCard(x, "c-act-abs-so-2026-11-13", "pas_la", t);
  const b = read(x);
  assert.match(sp(b.summary?.text), /^Sophie : 1 séance sur 2, séance pas faite mercredi\./);
  assert.equal(b.metrics.unnoted, undefined);
  assert.equal(E.sessionsSaid(b.metrics), "1 séance sur 2");
  // À distance, une séance pas faite reste dite telle quelle.
  let d = join(blank(), "ju", "Julie", "2026-11-02");
  d = train(train(d, "ju", "2026-11-02"), "ju", "2026-11-04");
  for (const k of span("2026-11-05", "2026-11-16")) d = E.syncWorld(d, T(k, 8));
  const c = d.checkins.find(k => k.week === "2026-11-09");
  assert.ok(c);
  assert.match(sp(E.freshCheckin(d, c, t).summary?.text), /^Julie : 0 séance sur 3, 3 séances pas faites\./);
});

test("vacances du coach : au retour, noter une séance ne fait pas disparaître les autres ; un coach au travail ne traîne pas de vieilles séances", () => {
  let w = room();
  w = coached(w, "sophie", "2026-12-28"); // premier jour de retour
  const at = (/** @type {string} */ k) => unnoted(w, T(k), { split: true }).filter(c => c.ref.date < "2026-12-28").length;
  assert.equal(at("2026-12-29"), 12, "les douze séances de l'absence sont là");
  assert.equal(at("2027-01-04"), 12, "une semaine pour y répondre");
  assert.equal(at("2027-01-05"), 0);
  // Il note ses séances : le geste « Une par une » passe devant.
  let x = room("2026-12-16");
  x = { ...x, days: { ...x.days, sophie: { ...x.days.sophie, "2026-12-14": { ...x.days.sophie["2026-12-14"], sessions: [] } }, gerard: { ...x.days.gerard, "2026-12-14": { ...x.days.gerard["2026-12-14"], sessions: [] } } } };
  const g = unnoted(x, T("2026-12-17"))[0];
  assert.match(sp(g.why), /^Lundi : Sophie et Gérard\./);
  assert.deepEqual(g.actions.map(a => a.id), ["une_par_une", "pas_la", "plus_tard"]);
  assert.equal(unnoted(x, T("2026-12-24"), { split: true }).filter(c => c.ref.date === "2026-12-14").length, 0, "une semaine de travail après");
  // Une seule élève, trois séances : une carte à son nom.
  let s = join(blank(), "so", "Sophie", "2026-11-16", { format: "presentiel" });
  for (const k of span("2026-11-16", "2026-12-11")) s = coached(s, "so", k);
  assert.equal(unnoted(s, T("2026-12-19"))[0].title, "Sophie : 3 séances pas notées");
  assert.equal(unnoted(s, T("2026-12-17")).length, 2, "deux séances : deux cartes");
  // Un coach qui ne note jamais ses séances : une semaine, pas cinq.
  const never = join(blank(), "so", "Sophie", "2026-11-16", { format: "presentiel" });
  assert.equal(unnoted(never, T("2026-12-19"), { split: true }).length, 3);
});

test("présentiel pas noté : « Pas eu lieu » pour une séance, sans toucher à celles déjà réglées", () => {
  const w = room();
  const t = T("2026-12-17");
  const [a, b] = unnoted(w, t, { split: true }).filter(c => c.clientId === "sophie");
  const deducted = E.resolveCard(w, a.id, "decompter", t);
  assert.equal(E.resolveCard(deducted, a.id, "pas_la", t + 1), deducted, "déjà décomptée : on ne dit pas aussi « pas eu lieu »");
  const n = E.resolveCard(deducted, b.id, "pas_la", t + 2);
  assert.deepEqual(E.daysOf(n, "sophie")[b.ref.date].cancelled, { by: "coach", at: t + 2 });
  assert.equal(E.clientOf(n, "sophie")?.billing.sessionsUsed, E.clientOf(deducted, "sophie")?.billing.sessionsUsed);
  assert.deepEqual([E.absenceKnown(n, "sophie", a.ref.date), E.absenceKnown(n, "sophie", b.ref.date)], [true, false]);
  // Notée ensuite quand même : elle compte, « pas eu lieu » ne l'efface pas.
  const noted = E.logSessionForClient(n, { clientId: "sophie", date: b.ref.date }, t + 3);
  assert.equal(E.agendaFor(noted, "sophie", t + 4)?.days.find(d => d.date === b.ref.date)?.status, "faite");
});

/* ================= Nouveau cycle ================= */

test("nouveau cycle, premier jour raté : la file dit « pas encore commencé », comme la fiche (« Avant la 1re séance »)", () => {
  let w = join(blank(), "julie", "Julie", "2026-10-05");
  for (const k of span("2026-10-05", "2026-12-11")) w = train(w, "julie", k);
  w = E.assignProgram(w, { templateId: "tpl-haut-bas", clientIds: ["julie"], id: "prg_2" }, T("2026-12-13", 20));
  const t = T("2026-12-16");
  const ag = E.agendaFor(w, "julie", t);
  const before = (ag?.days || []).filter(d => d.before && d.date < "2026-12-16").map(d => d.date);
  assert.ok(before.length >= 1);
  const card = of(w, t, "julie", "decrochage")[0];
  assert.match(sp(card.why), /^Dernière saisie vendredi\. Son programme n'est pas encore commencé : (1re séance prévue|2 séances prévues depuis) lundi\.$/);
  assert.doesNotMatch(card.why, /manquée/);
  // Elle notait tout, sans s'entraîner : la même chose, dans le titre.
  const x = E.logWeight(w, { clientId: "julie", kg: 60 }, T("2026-12-15", 7));
  assert.equal(of(x, t, "julie", "decrochage")[0]?.title, "Julie n'a pas encore commencé son programme");
});

/* ================= VE-01 : signes graves ================= */

/** Nadia, régulière jusqu'au mercredi 16 décembre. */
function nadia() {
  let w = join(blank(), "nadia", "Nadia", "2026-11-30", { billing: { formula: "mensuel", price: 120, nextDue: "2026-12-07" } });
  for (const k of span("2026-11-30", "2026-12-16")) w = train(E.syncWorld(w, T(k)), "nadia", k);
  return w;
}
const FRI = "2026-12-18";

test("VE-01 : un signe grave reste en tête, avec sa date, tant que le coach ne l'a pas vu ; ni relance type, ni question, ni « Tout roule »", () => {
  for (const kind of /** @type {const} */ (["malaise", "coeur", "respiration", "autre", "idees_noires"])) {
    const w = E.reportAlert(nadia(), { clientId: "nadia", kind, source: "bouton" }, T(FRI, 18, 12));
    for (const d of [0, 1, 3, 10, 21, 90]) {
      const t = T(addDays(FRI, d), 19), q = E.queue(w, t);
      assert.equal(q[0].ref.kind, "alerte", `${kind} +${d}`);
      if (d >= 2 && d < 7) assert.match(`${q[0].title} | ${q[0].why}`, /^Nadia a signalé .* vendredi \| Signalé vendredi à 18 h 12/);
      if (d >= 7) assert.match(sp(q[0].why), /^Signalé le 18 déc\. à 18 h 12/);
      assert.ok(!q.some(c => c.type === "decrochage"), `${kind} +${d} : pas de « Décrochage »`);
      assert.ok(q.filter(c => c.ref.kind === "paiement").every(c => !c.actions.some(a => a.id === "relancer")), "pas de relance d'argent non plus");
      assert.equal(E.clientState(w, "nadia", t).label, "Sécurité");
      assert.ok(!clearOf(w, t, "nadia"));
      assert.doesNotMatch(E.draftFor(w, q[0], t), /sensations|note ta douleur|séance plus courte/);
      assert.match(E.draftFor(w, q[0], t), kind === "idees_noires" ? /3114/ : /le 15\b/);
    }
    assert.equal(E.lastActivityAt(w, /** @type {any} */ (E.clientOf(w, "nadia")), T(addDays(FRI, 3))), T(FRI, 18, 12), "une alerte est une saisie");
  }
});

test("VE-01 : ce que l'élève a écrit n'est jamais une question ordinaire : fil, ou note de fin de séance ; alerte retirée : comme avant", () => {
  const TXT = "j'ai envie de mourir";
  let w = E.sendMessage(nadia(), { id: "m1", clientId: "nadia", from: "eleve", kind: "texte", text: TXT }, T(FRI, 18));
  w = E.reportAlert(w, { clientId: "nadia", kind: "idees_noires", note: TXT, source: "texte", quoted: true, msgId: "m1" }, T(FRI, 18));
  // Note de fin de séance : le même texte part dans le fil, sans lien avec l'alerte.
  let s = train(nadia(), "nadia", FRI, undefined, TXT);
  s = E.reportAlert(s, { clientId: "nadia", kind: "idees_noires", note: TXT, source: "texte" }, T(FRI, 18, 40));
  for (const x of [w, s]) for (const d of [0, 3, 12]) {
    const t = T(addDays(FRI, d), 20);
    assert.deepEqual(E.queue(x, t).filter(c => c.type === "question"), [], `+${d}`);
    assert.deepEqual(E.unansweredOf(x, "nadia", t), []);
  }
  // Un autre message, lui, attend bien une réponse.
  const more = E.sendMessage(s, { clientId: "nadia", from: "eleve", kind: "texte", text: "On se voit lundi ?" }, T(FRI, 21));
  assert.equal(E.queue(more, T(FRI, 22)).filter(c => c.type === "question")[0]?.ref.messageIds.length, 1);
  // Alerte retirée par l'élève (« ce n'était pas un signe ») : le message revient à la file.
  let r = E.sendMessage(nadia(), { id: "m2", clientId: "nadia", from: "eleve", kind: "texte", text: "j'ai peur de faire un malaise" }, T(FRI, 18));
  r = E.reportAlert(r, { clientId: "nadia", kind: "malaise", note: "j'ai peur de faire un malaise", source: "texte", quoted: true, msgId: "m2" }, T(FRI, 18));
  const id = E.alertsOf(E.daysOf(r, "nadia")[FRI])[0].id;
  r = E.withdrawAlert(r, { clientId: "nadia", id }, T(FRI, 18, 5));
  assert.deepEqual(E.queue(r, T(FRI, 19)).filter(c => c.clientId === "nadia" && c.type !== "bilan" && c.ref.kind !== "paiement").map(c => c.type), ["question"]);
});

test("VE-01 : une douleur forte non plus ne s'efface pas ; une fois vue, ce contact vaut relance", () => {
  let w = form(nadia(), "nadia", FRI, { zone: "genou", score: 9, note: "ça a craqué" });
  for (const d of [0, 1, 3, 10, 21, 60]) {
    const t = T(addDays(FRI, d), 9), q = E.queue(w, t).filter(c => c.clientId === "nadia");
    assert.equal(sp(q[0].title), `Nadia : douleur forte au genou (9/10)${d === 0 ? "" : d === 1 ? " hier" : d < 7 ? " vendredi" : " le 18 déc."}`, `+${d}`);
    assert.ok(!q.some(c => c.type === "decrochage"), `+${d}`);
    assert.equal(E.clientState(w, "nadia", t).label, "Sécurité");
  }
  const mon = T("2026-12-21");
  assert.match(of(w, mon, "nadia", "securite")[0].why, /^Douleur forte signalée vendredi à 7 h 00 : pas de séance ce jour-là\..*le jour même si ça gonfle/);
  // Un signe grave passe devant une douleur forte, même plus récente.
  const both = E.reportAlert(w, { clientId: "nadia", kind: "malaise" }, T("2026-12-17", 8));
  assert.deepEqual(E.queue(both, mon).slice(0, 2).map(c => c.ref.kind), ["alerte", "douleur"]);
  // Vue lundi : pas de « Décrochage » le jour même, il attend une semaine ; la relance prend des nouvelles.
  w = E.resolveCard(w, of(w, mon, "nadia", "securite")[0].id, "vu", mon);
  assert.deepEqual(of(w, T("2026-12-22"), "nadia", "decrochage"), []);
  assert.ok(!clearOf(w, T("2026-12-22"), "nadia"));
  const c = of(w, T("2026-12-28"), "nadia", "decrochage")[0];
  assert.match(c.why, /^Vu avec Nadia le 21 déc\., toujours rien\./);
  assert.doesNotMatch(E.draftFor(w, c, T("2026-12-28")), /séance (de|du)|manqué/);
  // Suivi mis en pause entre-temps : la carte d'une douleur forte jamais vue reste.
  const paused = E.setClientStatus(form(nadia(), "nadia", FRI, { zone: "genou", score: 9 }), { clientId: "nadia", status: "en_pause" }, T(FRI, 20));
  assert.ok(E.queue(paused, mon).some(x => x.ref.severe));
});

test("C08 : « Vu avec Julie » pour son genou, tous les quinze jours, ne cache pas qu'elle ne s'entraîne plus", () => {
  let w = join(blank(), "ju", "Julie", "2026-11-02");
  w = train(w, "ju", "2026-11-02");
  /** @type {string[]} */
  const shown = [];
  let title = "";
  for (const k of span("2026-11-03", "2026-12-20")) {
    w = form(w, "ju", k, KNEE3);
    const cards = of(w, T(k), "ju");
    for (const c of cards.filter(x => x.type === "securite")) w = E.resolveCard(w, c.id, "vu", T(k, 10));
    for (const c of of(w, T(k, 11), "ju", "decrochage")) { shown.push(k); title = sp(c.title); }
  }
  assert.deepEqual(shown.filter(k => k >= "2026-11-10"), [...span("2026-11-24", "2026-11-30"), ...span("2026-12-08", "2026-12-14")], "une semaine de répit après chaque « Vu » (10 et 17 novembre, 1er et 15 décembre), pas plus");
  assert.equal(title, "Julie : pas de séance depuis le 2 nov.");
});

test("VE-01, C08 : après « Vu », le feu vert d'un médecin se suit jusqu'à ce qu'il arrive ; après des idées noires, un rappel pour prendre des nouvelles", () => {
  let w = E.reportAlert(nadia(), { clientId: "nadia", kind: "malaise" }, T(FRI, 18));
  const mon = T("2026-12-21");
  w = E.resolveCard(w, E.queue(w, mon)[0].id, "vu", mon);
  const t1 = T("2026-12-22");
  assert.ok(!E.queue(w, t1).some(c => c.type === "securite"));
  assert.ok(E.board(w, t1).follow.some(x => x.title === "Nadia attend toujours le feu vert d'un médecin"));
  assert.ok(!clearOf(w, t1, "nadia"));
  const go = E.queue(w, T("2026-12-28")).find(c => c.ref.kind === "feu_vert");
  assert.match(sp(go?.why), /^Vu avec Nadia le 21 déc\. Ses séances restent douces .* depuis le 18 déc\. /);
  const ok = E.clearHealth(w, { clientId: "nadia", by: "coach" }, T("2026-12-28", 10));
  assert.ok(!E.queue(ok, T("2026-12-28", 11), { all: true }).some(c => c.ref.kind === "feu_vert"), "feu vert reçu : fini");
  // Idées noires : une fois, une semaine après ; un deuxième contact clôt le suivi.
  let n = E.reportAlert(nadia(), { clientId: "nadia", kind: "idees_noires" }, T(FRI, 18));
  n = E.resolveCard(n, E.queue(n, mon)[0].id, "vu", mon);
  let alone = E.pendingCheckins(n, mon).reduce((x, k) => E.validateCheckin(x, { checkinId: k.id }, mon), n);
  for (const p of E.clientOf(n, "nadia")?.billing.payments || []) alone = E.markPaid(alone, { clientId: "nadia", paymentId: p.id }, mon);
  assert.equal(E.clientState(alone, "nadia", mon + 1).sentence, "Nadia a signalé des idées noires vendredi.");
  assert.ok(!clearOf(n, mon + 1, "nadia") && !clearOf(n, T("2026-12-24"), "nadia"));
  const again = E.queue(n, T("2026-12-28")).find(c => c.ref.kind === "alerte");
  assert.equal(again?.title, "Nadia : reprendre des nouvelles");
  assert.match(E.draftFor(n, /** @type {Card} */ (again), T("2026-12-28")), /3114/);
  n = E.resolveCard(n, String(again?.id), "repondre", T("2026-12-28"), { text: "Comment ça va ?" });
  assert.ok(!E.queue(n, T("2027-01-10"), { all: true }).some(c => c.ref.kind === "alerte"));
});

/* ================= VE-05, VE-10, VE-13, VE-14 ================= */

test("VE-05 : la carte douleur dit ce que devient vraiment la séance du jour", () => {
  const D = "2026-12-14"; // lundi, séance prévue
  const w = join(blank(), "nadia", "Nadia", "2026-12-07", { level: "essentiel" });
  /** @param {any} r @param {string} [k] */
  const why = (r, k = D) => { const x = E.saveReadiness(w, { clientId: "nadia", ...r }, T(k, 7)); return { why: of(x, T(k), "nadia", "securite")[0].why, mode: E.todayFor(x, "nadia", T(k))?.mode }; };
  const pain = { zone: "genou", score: 7 };
  const normal = why({ sleep: 3, energy: 3, pain });
  assert.deepEqual([normal.mode, /passe en mode prudent\./.test(normal.why)], ["prudente", true]);
  const tired = why({ sleep: 1, energy: 1, pain });
  // Une seule vérité : la carte suit le mode de la séance, quel qu'il soit.
  const says = /** @type {Record<string, RegExp>} */ ({ prudente: /passe en mode prudent\./, legere: /est légère : marche et mobilité\./, repos: /Pas de séance aujourd'hui : repos\./, normale: /reste normale\./ });
  for (const x of [normal, tired]) for (const [m, re] of Object.entries(says)) assert.equal(re.test(x.why), x.mode === m, `${x.mode} : ${x.why}`);
  assert.doesNotMatch(why({ sleep: 3, energy: 3, pain }, addDays(D, 1)).why, /séance du jour/, "mardi, rien de prévu");
});

test("VE-10 : poids plus partagé : ni proposition de calories, ni perte rapide, ni « à valider », nulle part dans la file et l'état", () => {
  let w = join(blank(), "nadia", "Nadia", "2026-11-02");
  for (const [i, k] of span("2026-11-02", "2026-12-20").entries()) w = E.logWeight(w, { clientId: "nadia", kg: Math.round((82 - i * 0.17) * 10) / 10 }, T(k, 7));
  const why = "Poids stable depuis 2 semaines (65,2 kg → 66 kg).";
  w = { ...w, decisions: [/** @type {any} */ ({ id: "d1", clientId: "nadia", at: T("2026-12-14"), family: "strategie", kind: "calories", title: "−150 kcal par jour", why, rule: "", status: "proposee", data: { from: 1700, to: 1550 } })] };
  const t = T("2026-12-20");
  assert.deepEqual(of(w, t, "nadia").filter(c => /poids|kcal/i.test(`${c.title} ${c.why}`)).length, 2, "partagé : la proposition et la perte rapide");
  const off = E.setConsent(w, { clientId: "nadia", scope: "corps", value: false }, t);
  assert.deepEqual(E.queue(off, t, { all: true }).filter(c => /poids|kcal|kg/i.test(`${c.title} ${c.why}`)), []);
  assert.doesNotMatch(`${E.clientState(off, "nadia", t).sentence} ${E.clientState(off, "nadia", t).detail}`, /poids|kcal|kg/i);
  assert.equal(E.resolveCard(off, "c-decision-d1", "approuver", t), off, "pas approuvable depuis la file");
});

test("VE-13 : plusieurs bilans : chaque élève une fois, avec son nombre, et le vrai nombre d'élèves", () => {
  let w = blank();
  for (const [id, first, n] of /** @type {[string, string, number][]} */ ([["n", "Nadia", 4], ["j", "Julie", 1], ["k", "Karim", 1]])) {
    w = join(w, id, first, "2026-11-02");
    w = { ...w, checkins: [...w.checkins, ...Array.from({ length: n }, (_, i) => /** @type {any} */ ({ id: `chk_${id}_${i}`, clientId: id, week: addDays("2026-11-09", 7 * i), status: "a_valider", answers: { energy: 3 }, metrics: {}, proposals: [] }))] };
    if (id === "n") assert.match(sp(E.queue(w, T("2026-12-14")).find(x => x.type === "bilan")?.why), /^Nadia : environ \d+ min/, "seule : le nombre est déjà dans le titre");
  }
  const c = E.queue(w, T("2026-12-14")).find(x => x.type === "bilan");
  assert.equal(c?.title, "6 bilans à valider");
  assert.match(sp(c?.why), /^Nadia \(4\), Julie et Karim : environ \d+ min/);
  for (const [id, first] of [["a", "Ana"], ["s", "Seb"]]) { w = join(w, id, first, "2026-11-02"); w = { ...w, checkins: [...w.checkins, /** @type {any} */ ({ id: `chk_${id}`, clientId: id, week: "2026-11-09", status: "a_valider", answers: { energy: 3 }, metrics: {}, proposals: [] })] }; }
  assert.match(sp(E.queue(w, T("2026-12-14")).find(x => x.type === "bilan")?.why), /^Nadia \(4\), Julie, Karim et 2 autres : /);
});

test("VE-14 : la réponse proposée dit « tes exercices ménagent le genou » seulement si des exercices ont changé", () => {
  /** @param {number} score */
  const reply = score => {
    let w = join(blank(), "nadia", "Nadia", "2026-12-07", { level: "essentiel" });
    // Plus de forme du jour après le 9 : la douleur n'est pas dite finie (finie, la réponse n'en parle plus au présent, V5C-09).
    for (const k of span("2026-12-07", "2026-12-13")) { if (k <= "2026-12-09") w = form(w, "nadia", k, k === "2026-12-09" ? { zone: "genou", score } : null); w = train(w, "nadia", k); }
    const t = T("2026-12-14");
    w = E.syncWorld(w, t);
    const chk = w.checkins.find(c => c.clientId === "nadia" && c.week === "2026-12-07");
    assert.ok(chk);
    return { text: E.draftFor(w, { type: "bilan", clientId: "nadia", ref: { checkinId: chk.id } }, t), subs: Object.values(E.daysOf(w, "nadia")).some(d => (d.sessions || []).some(l => (l.subs || []).length > 0)) };
  };
  const light = reply(2), hard = reply(6);
  assert.match(light.text, /genou \(2\/10\)/);
  assert.doesNotMatch(light.text, /ménagent/);
  assert.equal(/ménagent le genou/.test(hard.text), hard.subs, hard.text);
});
