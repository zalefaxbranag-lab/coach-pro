// @ts-check
// Les raccords entre lots de « la vraie vie » : l'argent suit une séance notée après coup par l'élève, retirée, laissée
// ouverte ou dite « pas eu lieu » ; un changement de format n'efface pas ce que le coach devait encore noter ; la file,
// la fiche et le compte du forfait disent la même chose. Chaque lot est testé chez lui ; ici, seulement ce qui les relie.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach, simulate } from "../../src/demo/simulate.js";
import { tsAt, addDays } from "../../src/lib/dates.js";
import { unnotedOpen } from "../../src/engine/presence.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Client} Client */
const TZ = "Europe/Paris", MON = "2026-11-02"; // lundi
/** @param {string} k @param {number} h @param {number} [m] */
const T = (k, h, m = 0) => tsAt(k, h, m, TZ);
/** @param {number} n jours après MON */
const D = n => addDays(MON, n);

/** Sam, lundi, mercredi, vendredi depuis MON. @param {any} [extra] @param {any} [billing] @returns {World} */
function sam(extra = {}, billing) {
  const t = T(MON, 8);
  /** @type {World} */
  const blank = { v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  let w = E.addClient(blank, { firstName: "Sam", level: "complet", format: "distance", timezone: TZ, id: "sam", templateId: "tpl-fullbody-debutant", ...extra }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  const p = E.programFor(w, "sam");
  assert.ok(p);
  w = E.updateProgram(w, { program: { ...p, schedule: { mode: "fixe", days: [1, 3, 5] } } }, t);
  return billing ? E.setBilling(w, { clientId: "sam", ...billing }, t) : w;
}
/** @param {World} w */
const S = w => /** @type {Client} */ (E.clientOf(w, "sam"));
/** @param {World} w @param {string} k */
const logsOn = (w, k) => (E.daysOf(w, "sam")[k] || { sessions: [] }).sessions;
/** @param {World} w */
const pays = w => S(w).billing.payments.map(p => `${p.date} ${p.amount} ${p.status}`);
/** @param {World} w */
const used = w => { const u = E.forfaitUsage(S(w).billing); return u && [u.used, u.total]; };
/** Cartes de Sam. @param {World} w @param {string} k */
const cards = (w, k) => E.queue(E.syncWorld(w, T(k, 9)), T(k, 9), { split: true }).filter(c => c.clientId === "sam");
/** L'élève fait la séance du jour dans son app ; `end: false` : il ne la termine jamais. @param {World} w @param {string} k @param {boolean} [end] */
function train(w, k, end = true) {
  let n = E.startSession(w, { clientId: "sam" }, T(k, 18));
  assert.notEqual(n, w, k);
  const it = E.todayFor(n, "sam", T(k, 18, 1))?.items.find(i => i.sets.length);
  assert.ok(it);
  n = E.logSet(n, { clientId: "sam", itemId: it.itemId, reps: 10, ...(it.sets[0].kg ? { kg: it.sets[0].kg } : {}), ...(it.sets[0].sec ? { sec: it.sets[0].sec } : {}) }, T(k, 18, 5));
  return end ? E.finishSession(n, { clientId: "sam", rpe: 6 }, T(k, 18, 40)) : n;
}

test("à la séance : une séance notée après coup se facture une fois, à son jour ; retirée, son paiement s'en va, sauf encaissé", () => {
  const w = E.syncWorld(sam({}, { formula: "seance", price: 45 }), T(D(1), 9));
  const n = E.logPastSession(w, { clientId: "sam", date: D(0) }, T(D(1), 9));
  assert.deepEqual(pays(n), [`${D(0)} 45 en_attente`]);
  const id = logsOn(n, D(0))[0].id, args = { clientId: "sam", date: D(0), logId: id };
  assert.equal(E.uncountedSessions(n, S(n), D(1)).length, 0);
  // Complétée ensuite avec ses chiffres : toujours un seul paiement.
  const p = E.pastPlan(n, { clientId: "sam", date: D(0) }, T(D(1), 9, 5)), it = p && p.plan.items.find(i => i.sets.length);
  assert.ok(it);
  const m = E.logPastSession(n, { clientId: "sam", date: D(0), sets: [{ itemId: it.itemId, reps: 10, kg: it.sets[0].kg, sec: it.sets[0].sec }] }, T(D(1), 9, 5));
  assert.notEqual(m, n);
  assert.deepEqual(pays(m), [`${D(0)} 45 en_attente`]);
  assert.deepEqual(pays(E.dropPastSession(m, args, T(D(1), 9, 10))), []);
  const paid = E.markPaid(m, { clientId: "sam", paymentId: S(m).billing.payments[0].id }, T(D(1), 9, 6));
  assert.deepEqual(pays(E.dropPastSession(paid, args, T(D(1), 9, 10))), [`${D(0)} 45 paye`], "l'argent reçu ne s'efface pas");
});

test("au forfait : la séance notée après coup se décompte, retirée elle est rendue ; rien d'autre ne bouge", () => {
  const w = E.syncWorld(sam({}, { formula: "forfait", price: 400, sessionsTotal: 10, sessionsUsed: 0 }), T(D(3), 9));
  const n = E.logPastSession(w, { clientId: "sam", date: D(2) }, T(D(3), 9));
  assert.deepEqual([used(w), used(n)], [[0, 10], [1, 10]]);
  const back = E.dropPastSession(n, { clientId: "sam", date: D(2), logId: logsOn(n, D(2))[0].id }, T(D(3), 10));
  assert.deepEqual(used(back), [0, 10]);
  assert.deepEqual(used(E.syncWorld(back, T(D(3), 11))), [0, 10], "la synchronisation ne rend pas deux fois");
  assert.equal(logsOn(back, D(2)).length, 0);
});

test("en présentiel : l'absence décomptée laisse sa place à la séance que l'élève note le lendemain, sans deuxième décompte", () => {
  for (const [billing, want] of /** @type {[any, any][]} */ ([
    [{ formula: "forfait", price: 400, sessionsTotal: 10, sessionsUsed: 0 }, [1, 10]],
    [{ formula: "seance", price: 45 }, [`${D(0)} 45 en_attente`]],
  ])) {
    const w = E.syncWorld(sam({ format: "presentiel" }, billing), T(D(1), 9));
    const card = cards(w, D(1)).find(c => c.ref && c.ref.kind === "absence");
    assert.ok(card);
    const charged = E.resolveCard(w, card.id, "decompter", T(D(1), 9));
    assert.notEqual(charged, w);
    const n = E.logPastSession(charged, { clientId: "sam", date: D(0) }, T(D(1), 10));
    assert.notEqual(n, charged);
    assert.deepEqual(billing.formula === "forfait" ? used(n) : pays(n), want, billing.formula);
    assert.equal(E.absenceCharge(S(n), D(0)), null, "ce n'est plus une absence");
    assert.ok(!cards(n, D(2)).some(c => c.ref && c.ref.kind === "absence" && c.ref.date === D(0)));
  }
});

test("séance laissée ouverte plus d'une semaine : close à son jour, jamais comptée toute seule, montrée au coach", () => {
  const w = train(sam({}, { formula: "seance", price: 45 }), D(0), false);
  const n = E.syncWorld(w, T(D(9), 9)), l = logsOn(n, D(0))[0];
  assert.equal(l.status, "abandonnee");
  assert.deepEqual(pays(n), []);
  assert.deepEqual(E.uncountedSessions(n, S(n), D(9)).map(x => x.date), [D(0)]);
  const billed = E.billSession(n, { clientId: "sam", date: D(0), logId: l.id }, T(D(9), 9));
  assert.deepEqual(pays(billed), [`${D(0)} 45 en_attente`]);
  assert.equal(E.uncountedSessions(billed, S(billed), D(9)).length, 0);
});

test("« Pas eu lieu » : rien n'est décompté, même après une absence comptée puis remise ; « Remettre » rend l'état d'avant", () => {
  const w = E.syncWorld(sam({ format: "presentiel" }, { formula: "forfait", price: 400, sessionsTotal: 10, sessionsUsed: 3 }), T(D(1), 9));
  const id = `c-act-abs-sam-${D(0)}`;
  const charged = E.resolveCard(w, id, "decompter", T(D(1), 9)), back = E.cardBack(charged, { cardId: id }, T(D(1), 10));
  assert.deepEqual([used(charged), used(back)], [[4, 10], [3, 10]]);
  const off = E.resolveCard(back, id, "pas_la", T(D(1), 11));
  assert.notEqual(off, back);
  assert.deepEqual(used(off), [3, 10]);
  assert.ok(!cards(off, D(1)).some(c => c.id === id));
  assert.deepEqual(E.plannedIn(S(off), E.programFor(off, "sam"), E.daysOf(off, "sam"), D(0), D(0), D(1)), { planned: 0, missed: [] }, "rien ne compte comme manqué");
  const again = E.cardBack(off, { cardId: id }, T(D(1), 12));
  assert.ok(cards(again, D(1)).some(c => c.id === id), "remise : la question se repose");
  assert.equal(E.daysOf(again, "sam")[D(0)]?.cancelled, undefined);
  // Notée finalement : elle compte, même après « Pas eu lieu ».
  const held = E.logSessionForClient(off, { clientId: "sam", date: D(0) }, T(D(1), 13));
  assert.deepEqual(used(held), [4, 10]);
  assert.equal(E.agendaFor(held, "sam", T(D(1), 13))?.days.find(d => d.date === D(0))?.status, "faite");
});

test("format changé : les séances en présentiel d'avant attendent toujours le coach, et le silence repart de ce jour-là", () => {
  let w = sam({ format: "presentiel" });
  w = E.logSessionForClient(w, { clientId: "sam", date: D(0) }, T(D(0), 19));
  const n = E.updateClient(E.syncWorld(w, T(D(7), 8)), { clientId: "sam", format: "distance" }, T(D(7), 8));
  assert.deepEqual(cards(n, D(7)).filter(c => c.ref && c.ref.kind === "absence").map(c => c.ref.date).sort(), [D(2), D(4)]);
  assert.equal(unnotedOpen(n, S(n), T(D(7), 9)).length, 2);
  const late = cards(n, D(11)).find(c => c.type === "decrochage"), said = "Sam n'a rien noté depuis le passage à distance, il y a 4 jours";
  assert.equal(late?.title, said);
  assert.match(late?.why || "", /avant ce changement/);
  // La liste ne dit pas autre chose que la file : la relance passe avant les séances à noter.
  assert.equal(E.clientState(E.syncWorld(n, T(D(11), 9)), "sam", T(D(11), 9)).sentence, `${said}.`);
});

test("séance payée puis retirée : l'argent reçu vaut pour ce jour-là, jamais demandé deux fois ; notée un autre jour, il la règle (RC-10)", () => {
  let w = E.logSessionForClient(sam({ format: "presentiel" }, { formula: "seance", price: 45 }), { clientId: "sam", date: D(0) }, T(D(0), 19));
  const a = { clientId: "sam", date: D(0), logId: logsOn(w, D(0))[0].id }, key = S(w).billing.payments[0].id;
  w = E.markPaid(w, { clientId: "sam", paymentId: key }, T(D(0), 20));
  const off = E.removeSession(E.syncWorld(w, T(D(1), 9)), a, T(D(1), 9)), paid = [`${D(0)} 45 paye`];
  assert.deepEqual(pays(off), paid);
  const card = cards(off, D(1)).find(c => c.ref && c.ref.kind === "absence");
  assert.match(card?.why || "", /^Déjà payée \(45/);
  assert.ok(!card?.actions.some(x => x.id === "decompter"), "rien à facturer une deuxième fois");
  const again = E.syncWorld(E.logSessionForClient(off, { clientId: "sam", date: D(0) }, T(D(1), 10)), T(D(1), 11));
  assert.deepEqual(pays(again), paid);
  assert.equal(E.sessionCharge(S(again), logsOn(again, D(0))[0], D(0))?.cashed, 45, "c'est son paiement");
  assert.deepEqual(pays(E.logSessionForClient(off, { clientId: "sam", date: D(1) }, T(D(1), 19))), [`${D(1)} 45 paye`]);
  // Payée en partie : le reste n'est plus demandé (la feuille le dit avant de retirer), ce qui est reçu reste.
  const part = E.takePayment(E.logSessionForClient(sam({ format: "presentiel" }, { formula: "seance", price: 45 }), { clientId: "sam", date: D(0), id: "s1" }, T(D(0), 19)), { clientId: "sam", key: "pay_s1", amount: 30 }, T(D(0), 20));
  assert.deepEqual(pays(part), [`${D(0)} 30 paye`, `${D(0)} 15 en_attente`]);
  assert.deepEqual(pays(E.removeSession(part, { ...a, logId: "s1" }, T(D(1), 9))), [`${D(0)} 30 paye`]);
});

test("« Modifier la fiche » : le tarif se dit avec la phrase de la carte « Formule et tarif », seulement quand la règle change", async () => {
  const { ficheEffects } = await import("../../src/views/coach/client-edit.js"), { countRule, invitedHere } = await import("../../src/views/coach/money-words.js");
  const w = sam({ format: "presentiel" }, { formula: "forfait", price: 400, sessionsTotal: 10, sessionsUsed: 2 }), now = T(D(8), 9);
  const money = (/** @type {any} */ patch, x = w) => ficheEffects(x, S(x), patch, now, false).filter(e => e.icon === "wallet").map(e => e.text);
  const rule = (/** @type {string} */ format, /** @type {number[]} */ days) => `Son tarif reste le même. ${countRule("forfait", format, { who: "Sam", days, demo: invitedHere(w, S(w)) ? "fiche" : false })}`;
  assert.deepEqual(money({ format: "distance" }), [rule("distance", [])]);
  assert.deepEqual(money({ format: "hybride", coachDays: [3] }), [rule("hybride", [3])]);
  const h = E.updateClient(w, { clientId: "sam", patch: { format: "hybride", coachDays: [3] } }, now);
  assert.deepEqual([money({ coachDays: [3, 5] }, h), money({ level: "essentiel" }), money({ format: "distance" }, sam({ format: "presentiel" }))], [[], [], []]);
});

test("format ou jours changés : une séance faite seul, un jour sans rendez-vous, n'est pas proposée à facturer après coup", () => {
  const w = train(sam({ format: "presentiel" }, { formula: "seance", price: 45 }), D(6)); // dimanche : rien de prévu avec le coach
  assert.equal(logsOn(w, D(6)).length, 1);
  assert.deepEqual([pays(w), E.uncountedSessions(w, S(w), D(8))], [[], []]);
  for (const patch of [{ format: "distance" }, { format: "hybride", coachDays: [2] }, { format: "hybride", coachDays: [7] }]) {
    const n = E.updateClient(E.syncWorld(w, T(D(8), 8)), { clientId: "sam", patch }, T(D(8), 8));
    assert.deepEqual(E.uncountedSessions(n, S(n), D(8)), [], JSON.stringify(patch));
  }
  // Planning changé (le dimanche devient un jour d'entraînement) : le dimanche d'avant reste un jour sans rendez-vous.
  const p = E.programFor(w, "sam");
  assert.ok(p);
  const n = E.updateProgram(E.syncWorld(w, T(D(8), 8)), { program: { ...p, schedule: { mode: "fixe", days: [2, 7] } } }, T(D(8), 8));
  assert.deepEqual(E.uncountedSessions(n, S(n), D(8)), []);
  // Une séance terminée à distance, elle, se compte toute seule dès le changement.
  const d = train(E.updateClient(w, { clientId: "sam", patch: { format: "distance" } }, T(D(8), 8)), D(8));
  assert.deepEqual(pays(d), [`${D(8)} 45 en_attente`]);
});

test("une séance notée par le coach jusqu'où sa carte existe : au retour de cinq semaines d'absence, rien n'est perdu", () => {
  let w = sam({ format: "presentiel" }, { formula: "seance", price: 45 });
  w = E.logSessionForClient(w, { clientId: "sam", date: D(0) }, T(D(0), 19));
  const now = D(2 + 35), at = T(now, 9), open = unnotedOpen(E.syncWorld(w, at), S(w), at).map(u => u.date);
  assert.equal(open[0], D(2), "la première séance pas notée est encore là");
  const n = E.logSessionForClient(E.syncWorld(w, at), { clientId: "sam", date: open[0] }, at);
  assert.equal(logsOn(n, D(2)).length, 1);
});

test("forme restée privée un temps : le coach n'en lit que les signaux de sécurité, partout, même une fois le partage redonné", () => {
  const w0 = E.syncWorld(sam(), T(D(0), 9)), say = (/** @type {World} */ w, /** @type {number} */ n, /** @type {any} */ pain) => E.saveReadiness(w, { clientId: "sam", sleep: 2, energy: 2, pain }, T(D(n), 8));
  let w = say(w0, 0, { zone: "genou", score: 2 });
  w = E.setConsent(w, { clientId: "sam", scope: "forme", value: false }, T(D(1), 7));
  for (let i = 1; i <= 9; i++) w = say(w, i, { zone: "genou", score: 3 });
  w = say(w, 10, { zone: "bas_dos", score: 6 });
  const painCards = (/** @type {World} */ x) => cards(x, D(10)).filter(c => c.id.startsWith("c-sec-pain-")).map(c => [c.ref.zone, c.ref.score, c.ref.long]);
  assert.deepEqual(painCards(w), [["bas_dos", 6, false]], "coupé : seule la douleur au seuil");
  // Redonné, « seulement la suite » : les dix jours privés le restent.
  const later = E.setConsent(w, { clientId: "sam", scope: "forme", value: true }, T(D(10), 9));
  assert.deepEqual(painCards(later), [["bas_dos", 6, false]]);
  assert.doesNotMatch(E.clientState(later, "sam", T(D(10), 9)).sentence, /genou/);
  const seen = E.coachPainDays(S(later), E.daysOf(later, "sam"), 5);
  assert.deepEqual(E.painListOf(seen[D(5)]?.readiness), []);
  assert.deepEqual([E.painListOf(seen[D(0)]?.readiness).length, E.painListOf(seen[D(10)]?.readiness).length], [1, 1], "partagée avant, ou au seuil : lue");
  assert.equal(seen[D(10)].readiness?.sleep, undefined, "du jour privé, rien d'autre que la douleur");
  // « Montrer aussi » : tout est là, avec la vraie durée.
  const all = E.setConsent(w, { clientId: "sam", scope: "forme", value: true, past: "tout" }, T(D(10), 9));
  assert.deepEqual(painCards(all).sort(), [["bas_dos", 6, false], ["genou", 3, true]]);
});

test("ce qui n'est pas partagé ne fait ni carte de perte rapide, ni proposition, ni phrase dans la liste", () => {
  let w = E.updateClient(sam({ heightCm: 180 }), { clientId: "sam", nutrition: "macros", goal: { type: "perte_de_poids", label: "Perdre du poids" } }, T(D(0), 9));
  for (let i = 0; i <= 28; i++) w = E.logWeight(w, { clientId: "sam", kg: Math.round((84 - i * 0.18) * 10) / 10 }, T(D(i), 8));
  const now = T(D(28), 9), loss = (/** @type {World} */ x) => E.queue(E.syncWorld(x, now), now, { all: true }).some(c => c.id.startsWith("c-sec-loss-sam"));
  assert.equal(loss(w), true);
  const off = E.setConsent(w, { clientId: "sam", scope: "corps", value: false }, now);
  assert.equal(loss(off), false);
  assert.doesNotMatch(E.clientState(E.syncWorld(off, now), "sam", now).sentence, /poids/);
  // Redonné sans les pesées de la période privée : ce que le coach avait déjà vu avant de couper, lui, est de nouveau là.
  assert.equal(loss(E.setConsent(off, { clientId: "sam", scope: "corps", value: true }, now + 60000)), true);
});

test("élève invité dont l'app est sur un autre téléphone : ni « n'a rien noté », ni séance « manquée », ni bilan vide, ni reçu inventé", async () => {
  const { startFollow, simulateArrival } = await import("../../src/views/coach/invite-data.js"), t = T(MON, 8);
  /** @type {World} */
  const blank = { v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  const w0 = E.addClient(blank, { firstName: "Sam", level: "complet", format: "distance", timezone: TZ, id: "sam", templateId: "tpl-fullbody-debutant" }, t);
  assert.equal(E.studentAway(w0, S(w0)), true, "invitation partie : rien d'autre ne part");
  const away = startFollow(w0, "sam", t), here = simulateArrival(w0, "sam", "Sam", t), later = T(D(12), 9);
  assert.deepEqual([E.studentAway(away, S(away)), E.studentAway(here, S(here))], [true, false]);
  /** @param {World} x */
  const seen = x => { const w = E.syncWorld(x, later); return { silent: E.queue(w, later).some(c => c.type === "decrochage"), label: E.clientState(w, "sam", later).label, checkins: w.checkins.length, told: w.decisions.length,
    missed: (E.agendaFor(w, "sam", later)?.days || []).filter(d => d.status === "manquee" && !d.absent).length }; };
  assert.deepEqual(seen(away), { silent: false, label: "Sur son téléphone", checkins: 0, told: 0, missed: 0 });
  const h = seen(here);
  assert.ok(h.silent && h.missed > 0 && h.checkins > 0, "sur cet appareil, la règle ne change pas");
  assert.match(E.clientState(E.syncWorld(away, later), "sam", later).sentence, /en démo, rien n'en arrive ici/);
  assert.doesNotMatch(E.clientState(E.syncWorld(away, later), "sam", later).detail, /0 séance/);
});

test("élève dont l'app est sur un autre téléphone : chaque phrase dit ce qui part vraiment, prénoms élidés, un ou plusieurs", async () => {
  const { awayTail, farAway, groupWords, keptHere, willRead } = await import("../../src/views/coach/away.js");
  const inv = (/** @type {string} */ id, /** @type {string} */ firstName, /** @type {any} */ o = {}) => ({ id, firstName, status: "actif", format: "distance", consent: {}, invite: { code: "ABC234", sentAt: 5, joinedAt: 6, away: true }, ...o });
  const w = /** @type {any} */ ({ v: 1, createdAt: 0, days: { tom: {}, emilie: {} }, clients: [inv("tom", "Tom"), inv("emilie", "Émilie"), { id: "julie", firstName: "Julie", status: "actif", format: "distance", consent: {} }, inv("sam", "Sam", { format: "presentiel" })] });
  assert.equal(keptHere("Émilie"), "Message gardé ici : rien ne part vers le téléphone d'Émilie.");
  assert.equal(keptHere("Tom", true), "Note vocale gardée ici : rien ne part vers le téléphone de Tom.");
  assert.equal(awayTail(w, ["julie"]), "");
  assert.equal(awayTail(w, ["julie", "tom"]), "En démo, rien ne part vers le téléphone de Tom : préviens Tom toi-même.");
  assert.equal(awayTail(w, ["tom", "emilie"]), "En démo, rien ne part vers les téléphones de Tom et Émilie : préviens-les toi-même.");
  assert.equal(willRead(w, w.clients[2], "Julie le lira dans vos messages.", "Julie"), "Julie le lira dans vos messages.");
  assert.match(willRead(w, w.clients[0], "Tom le lira dans vos messages.", "Tom"), /rien ne part d'ici vers son téléphone : préviens Tom toi-même\.$/);
  const all = groupWords(w, ["julie", "tom", "emilie"], "élève", "élèves"), one = groupWords(w, ["tom"], "élève", "élèves"), none = groupWords(w, ["julie"], "élève", "élèves");
  assert.equal(all.done, "Message envoyé à 1 élève, dans ses messages. Rien ne part vers les téléphones de Tom et Émilie.");
  assert.match(all.hint, /^En démo, ce message n'arrive pas sur les téléphones de Tom et Émilie\. Envoie-le aussi par WhatsApp ou SMS, depuis leurs messages\.$/);
  assert.equal(one.done, "Message gardé ici : rien ne part vers le téléphone de Tom.");
  assert.deepEqual([none.done, none.hint, none.far], ["Message envoyé à 1 élève, dans ses messages.", "", 0]);
  // Fiche muette : à distance, sans rien de noté ici. En présentiel, c'est le coach qui note : la fiche reste entière.
  assert.deepEqual(w.clients.map((/** @type {any} */ c) => farAway(w, c)), [true, true, false, false]);
});

test("nouveau programme pas commencé : le bilan dit « n'a pas encore commencé », comme la fiche et la file, jamais « 4 séances pas faites »", async () => {
  const { aiMetrics } = await import("../../src/views/coach/queue-ai.js"), { checkinKpis } = await import("../../src/views/coach/checkin-step.js");
  const now = T(D(14), 9);
  /** @param {any} schedule */
  const life = schedule => {
    const t0 = T(MON, 8);
    /** @type {World} */
    let w = { v: 1, ns: "test", createdAt: t0, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
    w = E.addClient(w, { firstName: "Sam", level: "complet", format: "distance", timezone: TZ, id: "sam", templateId: "tpl-fullbody-debutant" }, t0);
    w = E.acceptInvite(w, { code: S(w).invite?.code }, t0);
    w = { ...w, programs: w.programs.map(p => (p.id === S(w).programId ? { ...p, schedule } : p)) };
    for (let k = 1; k <= 14; k++) w = E.syncWorld(w, T(D(k), 7));
    return w;
  };
  for (const sc of [{ mode: "fixe", days: [1, 3, 5] }, { mode: "souple", perWeek: 3 }]) {
    const w = life(sc), chk = w.checkins.filter(k => k.clientId === "sam" && k.status === "a_valider").sort((a, b) => (a.week < b.week ? 1 : -1))[0];
    assert.ok(chk, `bilan (${sc.mode})`);
    const f = E.freshCheckin(w, chk, now), text = String(f.summary?.text || "").replace(/ /g, " ");
    assert.match(text, /^Sam n'a pas encore commencé son programme : 3 séances prévues\./, sc.mode);
    assert.doesNotMatch(text, /pas faites?|0 séance/);
    assert.deepEqual([f.metrics.planned, f.metrics.missed.length, f.metrics.waiting], [0, 0, 3]);
    assert.equal(E.sessionsSaid(f.metrics), "programme pas commencé");
    assert.equal(checkinKpis(f.metrics, S(w))[0].sub, "programme pas commencé, 3 séances prévues");
    assert.ok(!("waiting" in aiMetrics(f.metrics)), "le relais ne connaît pas ce champ");
    const reply = E.draftFor(w, { type: "bilan", clientId: "sam", ref: { checkinId: chk.id } }, now);
    assert.doesNotMatch(reply, /séance manquée|séance de moins/, reply);
  }
});

test("deux Julie : la propagation, « Assigner » et Activité les distinguent, comme la file", async () => {
  const { someNames, assignChecks } = await import("../../src/views/coach/assign.js"), { invitesText, heldText } = await import("../../src/views/coach/activity-data.js");
  const c = (/** @type {string} */ id, /** @type {string} */ lastName) => /** @type {any} */ ({ id, firstName: "Julie", lastName, status: "actif", level: "essentiel", health: { answers: {}, flagged: false, zones: [{ zone: "genou" }] }, consent: {} });
  const w = /** @type {any} */ ({ v: 1, createdAt: 0, clients: [c("a", "Moreau"), c("b", "Martin")], programs: [], days: {}, cards: {}, decisions: [] });
  assert.equal(someNames(w.clients, w), "Julie Mo. et Julie Ma.");
  const z = assignChecks(w, /** @type {any} */ ({ id: "t", level: "expert", sessions: [] }), w.clients).find(x => x.id === "niveau");
  assert.equal(z?.title, "Julie Mo. et Julie Ma. : en reprise ou en suivi Essentiel");
  const inv = w.clients.map((/** @type {any} */ x) => ({ client: x, formula: "mensuel", price: 100 })), name = (/** @type {any} */ x) => E.shownName(w, x);
  assert.match(invitesText(inv, name), /comptées à l'arrivée de Julie Mo\. et Julie Ma\.$/);
  assert.match(invitesText(inv), /comptées à chaque arrivée$/, "sans nom de famille : jamais « Julie et Julie »");
  assert.match(heldText(w.clients.map((/** @type {any} */ x) => ({ client: { ...x, status: "en_pause" }, date: "2026-12-28", amount: 15000 })), MON, name), /Julie Mo\. \(.*\) et Julie Ma\. \(/);
});

test("« Pas encore bien » le lendemain d'un malaise que le coach avait déjà vu : la carte Sécurité revient, en tête, avec ses mots ; « Vu » la referme", () => {
  let w = E.syncWorld(simulate({ now: T(MON, 9, 30) }), T(MON, 9, 30));
  const cards = (/** @type {World} */ x, /** @type {number} */ t) => E.queue(x, t).filter(c => c.clientId === "julie");
  w = E.reportAlert(w, { clientId: "julie", kind: "malaise", source: "bouton" }, T(MON, 18));
  const c0 = cards(w, T(MON, 18, 30))[0];
  w = E.resolveCard(w, c0.id, "vu", T(MON, 19));
  assert.equal(cards(w, T(MON, 19, 5)).length, 0, "vue : elle quitte la file");
  w = E.answerAlert(E.syncWorld(w, T(D(1), 8)), { clientId: "julie", answer: "non" }, T(D(1), 8, 5));
  const c1 = E.queue(w, T(D(1), 8, 10))[0];
  assert.equal(c1.title, "Julie ne va pas encore bien depuis son malaise de lundi", "en tête de file");
  assert.match(c1.why, /^Réponse à « Comment ça va depuis \? », ce matin, 8.h.05 : « Pas encore bien »\./);
  assert.deepEqual([E.clientState(w, "julie", T(D(1), 8, 10)).label, E.clientState(w, "julie", T(D(1), 8, 10)).sentence], ["Sécurité", "Julie ne va pas encore bien depuis son malaise de lundi."]);
  assert.match(E.draftFor(w, c1, T(D(1), 8, 10)), /15/);
  assert.match(E.todayFor(w, "julie", T(D(1), 8, 10))?.why || "", /^Tu ne vas pas encore bien : repos aujourd'hui/);
  w = E.resolveCard(w, c1.id, "vu", T(D(1), 9));
  assert.ok(!cards(w, T(D(1), 9, 5)).some(c => c.ref.kind === "alerte"), "vue à son tour : elle ne rabâche pas");
  // « Ça va » ne rouvre rien.
  const ok = E.answerAlert(E.resolveCard(E.reportAlert(E.syncWorld(simulate({ now: T(MON, 9, 30) }), T(MON, 9, 30)), { clientId: "julie", kind: "malaise", source: "bouton" }, T(MON, 18)), c0.id, "vu", T(MON, 19)), { clientId: "julie", answer: "oui" }, T(D(1), 8));
  assert.ok(!cards(ok, T(D(1), 9)).some(c => c.ref.kind === "alerte"));
});

test("semaine allégée, séance prudente : le gainage et les pompes ne montent pas non plus ; l'accord du coach, lui, ne porte que sur les charges", () => {
  const rules = /** @type {any} */ (demoCoach().rules);
  const hist = (/** @type {any} */ s) => [{ date: "2026-11-02", logId: "l1", mode: "normale", by: "eleve", sets: [1, 2, 3].map(set => ({ itemId: "i", set, feel: "correct", at: 1, ...s })) }];
  const plank = /** @type {any} */ ({ id: "i", exerciseId: "gainage-planche", name: "Gainage planche", sets: 3, sec: 20 }), push = /** @type {any} */ ({ id: "i", exerciseId: "pompes", name: "Pompes", sets: 3, reps: [8, 12] });
  const t = (/** @type {any} */ h, /** @type {any} */ it, /** @type {any} */ o) => E.nextTarget(h, it, rules, o);
  assert.equal(t(hist({ sec: 35 }), plank, {}).sec, 40, "semaine normale : elle monte");
  const d = t(hist({ sec: 35 }), plank, { hold: "Semaine allégée : pas de hausse de charge." });
  assert.deepEqual([d.sec, d.kind, d.held], [35, "maintien", true]);
  assert.equal(String(d.why).replace(/ /g, " "), "Semaine allégée : 35 s par série, comme la dernière fois.");
  assert.equal(t(hist({ reps: 9 }), push, {}).reps, 10);
  const p = t(hist({ reps: 9 }), push, { hold: "Séance prudente : on garde la même charge." });
  assert.deepEqual([p.reps, p.why], [9, "Séance prudente : 9 répétitions par série, comme la dernière fois."]);
  assert.equal(t(hist({ sec: 35 }), plank, { hold: "Hausse proposée à Léa.", ask: true }).sec, 40, "« Mon accord » : les charges seulement");
});

test("continuer sans coach après une pause, ou après la fin du suivi : les jours sans suivi ne sont pas des séances manquées, le programme reprend où il en était (RB-01)", () => {
  const w0 = simulate({ seed: 7, now: T("2026-12-21", 9, 30) });
  const run = (/** @type {World} */ w, /** @type {string} */ from, /** @type {string} */ to) => { for (let k = from; k <= to; k = addDays(k, 1)) w = E.syncWorld(w, T(k, 8)); return w; };
  const week = (/** @type {World} */ w, /** @type {string} */ k) => { const p = E.programProgress(w, "julie", T(k, 9)); return p && p.week; };
  const missed = (/** @type {World} */ w, /** @type {string} */ k) => w.decisions.filter(d => d.clientId === "julie" && d.family === "logistique" && d.at >= T("2026-12-22", 0) && d.at <= T(k, 23)).length;
  const start = week(w0, "2026-12-21");
  // En pause deux semaines, puis elle arrête et continue seule.
  const paused = run(E.setClientStatus(w0, { clientId: "julie", status: "en_pause", until: "2027-01-11" }, T("2026-12-21", 10)), "2026-12-22", "2027-01-04");
  const solo = E.syncWorld(/** @type {World} */ (E.soloWorldFrom(E.leaveCoach(paused, { clientId: "julie" }, T("2027-01-04", 9)), "julie", T("2027-01-04", 9, 1))), T("2027-01-04", 9, 2));
  assert.deepEqual(E.clientOf(solo, "julie")?.breaks, [{ from: "2026-12-21", to: "2027-01-04" }]);
  assert.equal(week(solo, "2027-01-04"), start);
  assert.equal(missed(solo, "2027-01-04"), 0, "aucune séance décalée ou manquée pour les jours de pause");
  assert.equal(/** @type {any} */ (E.clientOf(solo, "julie")).pausedUntil, undefined);
  // Suivi terminé par le coach, elle continue seule trois semaines après.
  const ended = E.setClientStatus(w0, { clientId: "julie", status: "termine" }, T("2026-12-21", 10));
  const after = E.syncWorld(/** @type {World} */ (E.soloWorldFrom(run(ended, "2026-12-22", "2027-01-11"), "julie", T("2027-01-11", 9))), T("2027-01-11", 9, 2));
  assert.equal(week(after, "2027-01-11"), start);
  assert.equal(missed(after, "2027-01-11"), 0);
  // Partie le jour même : aucun jour sans suivi, rien ne s'ajoute.
  assert.equal(E.clientOf(/** @type {World} */ (E.soloWorldFrom(E.leaveCoach(w0, { clientId: "julie" }, T("2026-12-21", 10)), "julie", T("2026-12-21", 10, 1))), "julie")?.breaks, undefined);
});

test("cible de calories fixée à la main après une décision approuvée : elle ne s'annule plus, et rien n'est annoncé (RB-03)", () => {
  const w0 = simulate({ seed: 7, now: T("2026-12-21", 9, 30) }), d0 = /** @type {any} */ (w0.decisions.find(d => d.clientId === "antoine" && d.kind === "calories" && d.status === "proposee"));
  const before = E.coachTargetsOf(E.clientOf(w0, "antoine"));
  const w1 = E.approveDecision(w0, { decisionId: d0.id }, T("2026-12-21", 10));
  assert.ok(E.canUndo(w1, /** @type {any} */ (w1.decisions.find(d => d.id === d0.id)), T("2026-12-21", 11), "coach"));
  assert.deepEqual(E.coachTargetsOf(E.clientOf(E.undoDecision(w1, { decisionId: d0.id, by: "coach" }, T("2026-12-21", 11)), "antoine")), before, "sans changement entre-temps : tout revient");
  // Glucides, lipides et l'auteur de la cible d'avant reviennent aussi.
  const full = E.updateClient(w0, { clientId: "antoine", patch: { targets: { kcal: 2500, protein: 170, carbs: 260, fat: 80, by: "eleve" } } }, T("2026-12-21", 9, 40)), prop = { ...d0, id: "dec_tout", data: { ...d0.data, before: E.coachTargetsOf(E.clientOf(full, "antoine")) } };
  const ok = E.approveDecision(/** @type {any} */ ({ ...full, decisions: [...full.decisions.filter(d => d.id !== d0.id), prop] }), { decisionId: "dec_tout" }, T("2026-12-21", 10));
  assert.notDeepEqual(E.coachTargetsOf(E.clientOf(ok, "antoine")), E.coachTargetsOf(E.clientOf(full, "antoine")));
  assert.deepEqual(E.coachTargetsOf(E.clientOf(E.undoDecision(ok, { decisionId: "dec_tout", by: "coach" }, T("2026-12-21", 11)), "antoine")), { kcal: 2500, protein: 170, carbs: 260, fat: 80, by: "eleve" });
  const w2 = E.updateClient(w1, { clientId: "antoine", patch: { targets: { kcal: 2500, protein: 180 } } }, T("2026-12-22", 9));
  assert.deepEqual(E.coachTargetsOf(E.clientOf(w2, "antoine")), { kcal: 2500, protein: 180, carbs: null, fat: null });
  assert.equal(E.canUndo(w2, /** @type {any} */ (w2.decisions.find(d => d.id === d0.id)), T("2026-12-22", 10), "coach"), false);
  assert.equal(E.undoDecision(w2, { decisionId: d0.id, by: "coach" }, T("2026-12-22", 10)), w2);
});

test("« J'ai dormi 7 h » et rien d'autre : c'est noté, sans inventer ni sommeil ni énergie (RB-02)", () => {
  const w0 = simulate({ seed: 7, now: T("2026-12-22", 7) }), w = E.saveReadiness(w0, { clientId: "julie", sleepH: 7 }, T("2026-12-22", 8));
  assert.deepEqual(E.daysOf(w, "julie")["2026-12-22"].readiness, { at: T("2026-12-22", 8), sleepH: 7 });
  assert.equal(E.formGiven(E.daysOf(w, "julie")["2026-12-22"].readiness), false);
  assert.equal(E.saveReadiness(w0, { clientId: "julie", sleepH: 40 }, T("2026-12-22", 8)), w0);
  const more = E.saveReadiness(w, { clientId: "julie", sleep: 3, energy: 2, sleepH: 7 }, T("2026-12-22", 9));
  assert.ok(E.formGiven(E.daysOf(more, "julie")["2026-12-22"].readiness));
});

test("« Pas encore bien », puis « Je vais mieux » : la carte de Léa le dit, le jour même et le lendemain ; malade à nouveau, elle redevient inquiète (RE-08)", () => {
  const tue = "2026-12-22", wed = "2026-12-23";
  let w = E.reportAlert(simulate({ seed: 7, now: T("2026-12-21", 9, 30) }), { clientId: "julie", kind: "malaise" }, T("2026-12-21", 18));
  w = E.syncWorld(w, T(tue, 7));
  w = E.answerAlert(w, { clientId: "julie", answer: "non" }, T(tue, 8));
  /** @param {World} x @param {number} t */
  const top = (x, t) => { const c = E.queue(x, t)[0]; return { title: c.title, why: c.why.replace(/ /g, " "), draft: E.draftFor(x, c, t) }; };
  assert.match(top(w, T(tue, 9)).title, /^Julie ne va pas encore bien depuis son malaise/);
  const better = E.answerRecovery(w, { clientId: "julie", answer: "oui" }, T(tue, 12));
  for (const t of [T(tue, 14), T(wed, 9)]) {
    const x = top(E.syncWorld(better, t), t);
    assert.match(x.title, /^Julie : du mieux depuis son malaise/);
    assert.match(x.why, /« Pas encore bien » .*8 h 00, puis « Je vais mieux » .*12 h 00\. Prends des nouvelles : l'avis d'un médecin reste attendu/);
    assert.doesNotMatch(x.draft, /pas encore bien|ça ne va pas/i);
    assert.match(x.draft, /médecin/);
    assert.match(E.clientState(better, "julie", t).sentence, /du mieux depuis son malaise/);
  }
  const some = E.answerRecovery(E.syncWorld(w, T(wed, 7)), { clientId: "julie", answer: "unpeu" }, T(wed, 8));
  assert.match(top(some, T(wed, 9)).title, /ne va pas encore bien/);
  assert.match(top(some, T(wed, 9)).why, /Depuis, .* : « Un peu mieux »\./);
  const again = E.setSick(E.syncWorld(better, T(wed, 7)), { clientId: "julie", sick: true }, T(wed, 8));
  assert.match(top(again, T(wed, 9)).title, /ne va pas encore bien/, "malade à nouveau : le mieux ne compte plus");
});
