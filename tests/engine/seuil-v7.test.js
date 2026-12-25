// @ts-check
// VC-08 : un seuil de douleur changé ne vaut que pour la suite (engine/seuil.js). Baissé, il ne livre pas ce que l'élève avait noté
// en le croyant gardé pour soi ; relevé, il ne cache pas ce qui a été transmis et ne lève aucune protection ; l'élève le lit dans le fil.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { keepLimits, thresholdText } from "../../src/engine/seuil.js";
import { limitOf } from "../../src/engine/readiness.js";
import { painsOf } from "../../src/engine/pains.js";
import { simulate } from "../../src/demo/simulate.js";
import { addDays, tsAt } from "../../src/lib/dates.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Client} Client */
const TZ = "Europe/Paris", MON = "2026-12-21", TUE = "2026-12-22", SUN = "2026-12-20";
/** @param {string} k @param {number} [h] @param {number} [m] */
const T = (k, h = 9, m = 0) => tsAt(k, h, m, TZ);
const NOW = T(MON, 9, 30);
const W = E.syncWorld(simulate({ seed: 20261220, now: NOW }), NOW);
/** @param {World} w @param {string} id */
const C = (w, id) => /** @type {Client} */ (E.clientOf(w, id));
/** @param {World} w @param {number} n @param {number} at @param {string} [id] seuil à part de cet élève */
const own = (w, n, at, id = "julie") => E.updateClient(w, { clientId: id, patch: { rules: { painThreshold: n } } }, at);
/** @param {World} w @param {number} n @param {number} at « Ma façon de coacher » */
const all = (w, n, at) => E.setCoachRules(w, { rules: { painThreshold: n } }, at);
/** Cartes Sécurité d'une douleur. @param {World} w @param {number} now @param {string} [id] */
const cards = (w, now, id) => E.queue(w, now).filter(c => c.type === "securite" && /douleur/.test(String(c.ref && c.ref.kind)) && (!id || c.clientId === id));
/** Ce que le coach peut lire de ses douleurs, tous jours confondus. @param {World} w @param {string} [id] */
const read = (w, id = "julie") => { const d = E.coachPainDays(C(w, id), E.daysOf(w, id), E.rulesOf(w, id).painThreshold); return Object.keys(d).sort().flatMap(k => E.painListOf(d[k].readiness).map(p => `${k} ${p.zone} ${p.score}`)); };
/** @param {World} w @param {string} [id] */
const thread = (w, id = "julie") => w.messages.filter(m => m.clientId === id);
/** @param {World} w @param {string} [id] */
const said = (w, id = "julie") => thread(w, id).slice(-1)[0];
/** La séance du jour, telle que l'élève la voit. @param {World} w @param {number} now @param {string} [id] */
const plan = (w, now, id = "julie") => { const p = /** @type {import("../../src/engine/session.js").TodayPlan} */ (E.todayFor(w, id, now)); return { mode: p.mode, why: p.modeWhy, firm: !!p.firm, items: p.items.map(i => [i.name, i.sets.length]), subs: p.substitutions, removed: p.removed }; };
/** Sans le fil ni les règles : ce qu'un réglage ne doit pas changer. @param {World} w */
const bare = w => JSON.stringify({ ...w, messages: 0, coach: 0, clients: w.clients.map(({ rules, ...c }) => c) });

/** Julie garde sa forme pour elle ; ce lundi, 8 h, une gêne au genou. @param {number} score @param {World} [w] */
const knee = (score, w = W) => E.saveReadiness(E.setConsent(w, { clientId: "julie", scope: "forme", value: false }, T(MON, 7)), { clientId: "julie", sleep: 2, energy: 2, pain: { zone: "genou", score } }, T(MON, 8));

test("baissé pour une élève qui ne partage pas sa forme : rien de ce qu'elle avait noté n'arrive chez le coach, sa séance ne bouge pas, elle le lit", () => {
  const w = knee(2), n = own(w, 2, NOW);
  assert.equal(E.rulesOf(n, "julie").painThreshold, 2);
  assert.deepEqual(read(w), [], "avant : le coach ne reçoit rien");
  assert.deepEqual(read(n), [], "ni la gêne du matin, ni l'épaule du 12 décembre");
  assert.deepEqual(cards(n, NOW).map(c => c.id), cards(w, NOW).map(c => c.id));
  assert.deepEqual(painsOf(n, C(n, "julie"), NOW), []);
  assert.deepEqual(plan(n, NOW), plan(w, NOW), "sa séance du jour reste la même");
  assert.equal(plan(n, NOW).mode, "normale");
  assert.deepEqual([said(n).kind, said(n).from, said(n).text], ["evenement", "app",
    "Léa a changé un réglage : dès maintenant, une douleur à partir de 2/10 (avant : 4/10) lui est transmise, même sans partage de ta forme, et ta séance s'adapte. Rien ne change pour ce que tu as déjà noté."]);
  assert.equal(n.messages.length, w.messages.length + 1);
  // Le lendemain, une semaine et trois semaines après, un bilan, une journée de l'app plus loin : toujours rien.
  for (const d of [TUE, "2026-12-28", "2027-01-11"]) { const s = E.syncWorld(n, T(d, 9)); assert.deepEqual([read(s), cards(s, T(d, 9), "julie")], [[], []], d); }
  // Revenue sur « Une mauvaise nuit » : la forme se redit avec la même gêne, elle garde son seuil.
  const again = E.saveReadiness(n, { clientId: "julie", sleep: 1, energy: 2, pains: [{ zone: "genou", score: 2 }] }, T(MON, 10));
  assert.deepEqual([read(again), said(again), plan(again, T(MON, 10)).mode], [[], said(n), "normale"]);
  assert.deepEqual(read(E.saveReadiness(n, { clientId: "julie", sleep: 1, energy: 2 }, T(MON, 10))), [], "sans un mot sur la douleur, pas plus");
});

test("la suite se juge au nouveau seuil : « J'ai mal » redit, un mot de plus, une autre zone, une note d'hier, le lendemain", () => {
  const n = own(knee(2), 2, NOW), at = T(MON, 10), id = "julie";
  /** @type {[string, World, string[]][]} */
  const after = [
    ["J'ai mal, la même note", E.reportPain(n, { clientId: id, zone: "genou", score: 2 }, at), [`${MON} genou 2`]],
    ["plus fort", E.reportPain(n, { clientId: id, zone: "genou", score: 3 }, at), [`${MON} genou 3`]],
    ["un mot de plus dans la forme", E.saveReadiness(n, { clientId: id, sleep: 2, energy: 2, pains: [{ zone: "genou", score: 2, note: "en descendant l'escalier" }] }, at), [`${MON} genou 2`]],
    ["une autre zone : elle seule", E.reportPain(n, { clientId: id, zone: "epaule", score: 2 }, at), [`${MON} epaule 2`]],
    ["notée après coup pour hier", E.reportPastPain(n, { clientId: id, date: SUN, zone: "mollet", score: 2 }, at), [`${SUN} mollet 2`]],
    ["le lendemain", E.saveReadiness(E.syncWorld(n, T(TUE, 8)), { clientId: id, sleep: 2, energy: 2, pains: [{ zone: "genou", score: 2 }] }, T(TUE, 8)), [`${TUE} genou 2`]],
  ];
  for (const [what, w, want] of after) {
    const now = want[0].startsWith(TUE) ? T(TUE, 8, 5) : at + 60000;
    assert.deepEqual(read(w), want, what);
    assert.equal(cards(w, now, id).length, 1, `${what} : une carte`);
    assert.match(cards(w, now, id)[0].why, /(?:au|au-dessus du) seuil fixé pour Julie \(2\/10\)/);
    assert.ok(thread(w).length > thread(n).length && /signalée/.test(String(said(w).text)), `${what} : elle le voit dans le fil`);
  }
  assert.equal(plan(after[0][1], at).mode, "prudente", "et sa séance s'adapte");
  // Moins fort que le nouveau seuil : pour elle seule.
  assert.deepEqual(read(E.reportPain(n, { clientId: id, zone: "genou", score: 1 }, at)), []);
});

test("le seuil général : aucune ancienne gêne ne ressort chez personne, chaque élève concerné a son mot, un seuil à part ne bouge pas", () => {
  const w0 = E.saveReadiness(E.setConsent(W, { clientId: "chloe", scope: "forme", value: false }, T(MON, 7)), { clientId: "chloe", sleep: 2, energy: 2, pain: { zone: "mollet", score: 2 } }, T(MON, 8));
  const w = E.setClientStatus(own(w0, 5, T(MON, 8, 30), "emilie"), { clientId: "antoine", status: "termine" }, T(MON, 8, 40)), n = all(w, 2, NOW);
  assert.ok(C(w, "emilie") && C(w, "antoine").status === "termine");
  assert.deepEqual(E.queue(n, NOW).map(c => [c.id, c.title]), E.queue(w, NOW).map(c => [c.id, c.title]), "sa file ne bouge pas");
  for (const c of w.clients) {
    assert.deepEqual(E.clientState(n, c.id, NOW), E.clientState(w, c.id, NOW), c.id);
    const moved = E.rulesOf(w, c.id).painThreshold !== E.rulesOf(n, c.id).painThreshold, out = c.status === "termine" || E.awaitingInvite(c, E.daysOf(w, c.id));
    assert.deepEqual(read(n, c.id), read(w, c.id), c.id);
    assert.equal(moved, c.id !== "emilie", c.id);
    assert.equal(thread(n, c.id).length - thread(w, c.id).length, moved && !out ? 1 : 0, c.id);
    if (moved && !out) assert.match(String(said(n, c.id).text), /^Léa a changé un réglage : dès maintenant, une douleur à partir de 2\/10 \(avant : 4\/10\) lui est transmise/);
    if (!out) assert.deepEqual(plan(n, NOW, c.id), plan(w, NOW, c.id), c.id);
  }
  assert.match(String(said(n, "chloe").text), /, même sans partage de ta forme,/);
  assert.doesNotMatch(String(said(n, "lucas").text), /sans partage/, "Lucas partage la sienne");
  // Le coach relève ensuite le seuil d'Émilie au sien : elle seule le lit.
  const back = E.updateClient(n, { clientId: "emilie", patch: { rules: null } }, T(MON, 11));
  assert.equal(back.messages.length, n.messages.length + 1);
  assert.match(String(said(back, "emilie").text), /à partir de 2\/10 \(avant : 5\/10\)/);
});

test("relevé : ce qui a été transmis reste (carte, dossier, durée), et la séance du jour garde sa protection", () => {
  const w = E.reportPain(knee(5), { clientId: "julie", zone: "epaule", score: 4 }, T(MON, 8, 10)), n = own(w, 6, NOW), at = T(MON, 10);
  assert.deepEqual(read(w), [`${MON} genou 5`, `${MON} epaule 4`]);
  assert.deepEqual(read(n), read(w));
  assert.deepEqual(cards(n, NOW, "julie").map(c => [c.id, c.title]), cards(w, NOW, "julie").map(c => [c.id, c.title]));
  assert.deepEqual(cards(n, NOW, "julie").map(c => (/, (au[^,]*seuil[^)]*\))\./.exec(c.why) || [])[1]), ["au seuil d'alors (4/10)", "au-dessus du seuil d'alors (4/10)"]);
  assert.deepEqual(plan(n, NOW), plan(w, NOW));
  assert.deepEqual([plan(n, NOW).mode, plan(n, NOW).firm], ["prudente", true]);
  assert.match(String(said(n).text), /à partir de 6\/10 \(avant : 4\/10\) lui est transmise.* et ta séance s'adapte\. Une douleur plus légère t'inquiète \? Écris à Léa\. Rien ne change/);
  // La règle écrite avec l'échange dit le seuil qui l'a décidé, pas celui d'aujourd'hui.
  const run = E.startSession(n, { clientId: "julie" }, at), rules = run.decisions.filter(d => d.clientId === "julie" && !w.decisions.includes(d) && /^exercice_/.test(d.kind)).map(d => String(d.rule));
  assert.ok(rules.length > 0 && rules.every(r => /^Douleur au-dessus du seuil d'alors \(4\/10\)/.test(r)), rules.join(" | "));
  // Redite telle quelle, ou plus forte sans atteindre le nouveau seuil : la protection ne saute pas, le coach suit.
  const same = E.saveReadiness(n, { clientId: "julie", sleep: 2, energy: 2, pains: [{ zone: "genou", score: 5 }, { zone: "epaule", score: 4 }] }, at);
  assert.deepEqual([read(same), plan(same, at).mode, said(same)], [read(w), "prudente", said(n)]);
  const worse = E.reportPain(n, { clientId: "julie", zone: "epaule", score: 5 }, at);
  assert.deepEqual([read(worse), plan(worse, at).mode], [[`${MON} genou 5`, `${MON} epaule 5`], "prudente"]);
  assert.match(String(said(worse).text), /^Douleur à l'épaule \(5\/10\) signalée\./);
  // Au nouveau seuil, c'est lui qui joue, et la carte le dit.
  const seven = E.reportPain(n, { clientId: "julie", zone: "genou", score: 7 }, at);
  assert.equal(E.painOn(E.daysOf(seven, "julie")[MON].readiness, ["genou"])?.seuil, undefined);
  assert.match(cards(seven, at + 1000, "julie").map(c => c.why).join(" "), /au-dessus du seuil fixé pour Julie \(6\/10\)/);
  // En baisse, même encore au-dessus de l'ancien : c'est la suite, le nouveau seuil. Le coach lit la baisse dans le fil.
  const less = E.reportPain(E.reportPain(n, { clientId: "julie", zone: "epaule", score: 0 }, at), { clientId: "julie", zone: "genou", score: 4 }, at + 1000);
  assert.deepEqual([read(less), plan(less, at + 2000).mode, E.coachEvent(C(less, "julie"), said(less))], [[], "normale", "Douleur au genou : en baisse (5/10 plus tôt aujourd'hui)."]);
  // Une gêne jamais transmise, plus forte ensuite : le nouveau seuil aussi.
  const mild = E.reportPain(own(knee(2), 6, NOW), { clientId: "julie", zone: "genou", score: 5 }, at);
  assert.deepEqual([read(mild), plan(mild, at + 1000).mode], [[], "normale"]);
  // Elle va mieux : le nouveau seuil, et le coach l'apprend.
  const eased = E.reportPain(E.reportPain(n, { clientId: "julie", zone: "genou", score: 3 }, at), { clientId: "julie", zone: "epaule", score: 1 }, at + 1000);
  assert.deepEqual([read(eased), plan(eased, at + 2000).mode], [[], "normale"]);
  assert.match(String(said(eased).text), /1\/10 maintenant \(4\/10 plus tôt aujourd'hui\)/);
  // Le lendemain, c'est la suite : sous le nouveau seuil, une gêne à elle ; au-dessus, transmise.
  const next = E.syncWorld(n, T(TUE, 8)), form = (/** @type {number} */ s) => E.saveReadiness(next, { clientId: "julie", sleep: 2, energy: 2, pains: [{ zone: "genou", score: s }] }, T(TUE, 8));
  assert.deepEqual([read(form(5)), read(form(6))], [read(w), [...read(w), `${TUE} genou 6`]]);
});

test("réglé en plusieurs touches : un seul mot, du premier au dernier ; revenu au départ, plus rien n'est dit et les journées sont celles d'avant", () => {
  const w = knee(5);
  const three = own(w, 3, NOW), two = own(three, 2, NOW + 2000);
  assert.equal(two.messages.length, w.messages.length + 1);
  assert.match(String(said(two).text), /à partir de 2\/10 \(avant : 4\/10\)/);
  const back = own(own(two, 3, NOW + 4000), 4, NOW + 6000);
  assert.deepEqual(back.messages, w.messages);
  assert.equal(bare(back), bare(w), "au détail près");
  assert.equal(bare(own(own(w, 7, NOW), 4, NOW + 1000)), bare(w));
  // Noté entre deux réglages : chaque douleur garde le seuil qu'elle connaissait, et le fil dit les deux.
  const mid = E.reportPain(three, { clientId: "julie", zone: "mollet", score: 3 }, NOW + 60000), end = own(mid, 6, NOW + 120000);
  assert.deepEqual(E.painListOf(E.daysOf(end, "julie")[MON].readiness).map(p => [p.zone, p.seuil]), [["genou", 4], ["mollet", 3]]);
  assert.deepEqual(read(end), [`${MON} genou 5`, `${MON} mollet 3`]);
  assert.deepEqual(thread(end).slice(-3).map(m => String(m.text).slice(0, 34)), ["Léa a changé un réglage : dès maintenant", "Douleur au mollet (3/10) signalée.", "Léa a changé un réglage : dès maintenant"].map(t => t.slice(0, 34)));
  assert.match(String(said(end).text), /à partir de 6\/10 \(avant : 3\/10\)/);
  // Une heure après : un autre mot. Un réglage sans rapport : aucun, et le mot d'avant ne bouge pas.
  assert.equal(E.updateClient(two, { clientId: "julie", patch: { rules: { autoProgression: false } } }, NOW + 60000).messages, two.messages);
  assert.equal(own(three, 2, NOW + 61 * 60000).messages.length, w.messages.length + 2);
  assert.equal(E.updateClient(w, { clientId: "julie", patch: { rules: { missed: "sauter" } } }, NOW).messages.length, w.messages.length);
  assert.equal(E.setCoachRules(w, { rules: { reprise: "meme" } }, NOW).messages.length, w.messages.length);
  assert.equal(own(w, 4, NOW).messages.length, w.messages.length, "la même valeur que le coach");
  // Qui vient de le lire : celui à qui on l'écrit, pas un mot d'avant ni un message d'autre chose ; revenu au départ, personne.
  assert.deepEqual([E.thresholdTold(w, two), E.thresholdTold(two, E.sendMessage(two, { clientId: "julie", from: "coach", kind: "texte", text: "Ça va mieux ?" }, NOW + 5000)), E.thresholdTold(two, back)], [["julie"], [], []]);
});

test("une douleur d'hier corrigée après un seuil changé : ce que le coach en reçoit et ce que le fil dit vont ensemble", () => {
  const id = "julie", at = T(MON, 10), past = (/** @type {World} */ w, /** @type {any} */ a) => E.reportPastPain(w, { clientId: id, date: SUN, zone: "genou", ...a }, at);
  // Transmise hier (5/10, seuil 4) ; seuil relevé à 7 ; corrigée à 6 : le coach la suit, et l'élève le lit.
  const w = E.saveReadiness(E.setConsent(W, { clientId: id, scope: "forme", value: false }, T(SUN, 7)), { clientId: id, sleep: 2, energy: 2, pain: { zone: "genou", score: 5 } }, T(SUN, 8)), up = own(w, 7, NOW), six = past(up, { score: 6 });
  assert.deepEqual([read(up), read(six)], [[`${SUN} genou 5`], [`${SUN} genou 6`]]);
  assert.match(String(said(six).text), /^Douleur au genou \(6\/10\) signalée pour /);
  // Gardée pour elle hier (2/10) ; seuil baissé à 2 ; un mot ajouté aujourd'hui, c'est la suite : transmise, et elle le lit.
  const low = own(E.saveReadiness(E.setConsent(W, { clientId: id, scope: "forme", value: false }, T(SUN, 7)), { clientId: id, sleep: 2, energy: 2, pain: { zone: "genou", score: 2 } }, T(SUN, 8)), 2, NOW), word = past(low, { score: 2, note: "dans les escaliers" });
  assert.deepEqual([read(low), read(word)], [[], [`${SUN} genou 2`]]);
  assert.match(String(said(word).text), /^Douleur au genou \(2\/10\) signalée pour /);
  // Au nouveau seuil : c'est lui qui joue, plus d'ancien.
  assert.equal(E.painOn(E.daysOf(past(up, { score: 7 }), id)[SUN].readiness, ["genou"])?.seuil, undefined);
  // Rien de neuf à dire : rien ne change.
  assert.equal(past(low, { score: 1 }), low);
});

test("suivi terminé, invitation pas ouverte, app sur un autre téléphone, sans coach : le fil ne dit que ce qui est vrai", () => {
  const at = NOW, done = E.setClientStatus(W, { clientId: "lucas", status: "termine" }, T(MON, 8));
  assert.equal(own(done, 2, at, "lucas").messages.length, done.messages.length);
  assert.equal(E.rulesOf(own(done, 2, at, "lucas"), "lucas").painThreshold, 2);
  const sent = E.addClient(W, { firstName: "Zoé", id: "zoe" }, T(MON, 8));
  assert.equal(own(sent, 2, at, "zoe").messages.length, sent.messages.length, "pas encore là : elle lira le seuil du jour en arrivant");
  const far = { ...sent, clients: sent.clients.map(c => (c.id === "zoe" ? { ...c, invite: { .../** @type {any} */ (c.invite), joinedAt: T(MON, 8, 10), away: true } } : c)) }, told = own(/** @type {any} */ (far), 2, at, "zoe");
  assert.equal(E.studentAway(far, C(/** @type {any} */ (far), "zoe")), true);
  assert.match(String(said(told, "zoe").text), / : dès maintenant, ta séance s'adapte à partir d'une douleur de 2\/10 \(avant : 4\/10\)\./);
  assert.doesNotMatch(String(said(told, "zoe").text), /transmis|Écris à/);
  const solo = own(/** @type {any} */ ({ ...W, coach: null }), 2, at);
  assert.deepEqual([solo.messages, E.rulesOf(solo, "julie").painThreshold], [W.messages, 2]);
});

test("séance en cours, légère, avec une gêne gardée pour elle : le seuil baissé ne la fait pas lire dans l'échange d'exercices", () => {
  // Nuit difficile et peu d'énergie : séance légère, ce qui touche le genou (3/10) est mis de côté.
  const w0 = E.saveReadiness(E.setConsent(W, { clientId: "julie", scope: "forme", value: false }, T(MON, 7)), { clientId: "julie", sleep: 1, energy: 1, pain: { zone: "genou", score: 3 } }, T(MON, 8));
  const w = E.startSession(w0, { clientId: "julie", id: "l1" }, NOW), n = own(w, 2, NOW + 1000);
  const log = /** @type {any} */ (E.daysOf(n, "julie")[MON].sessions[0]), subs = log.subs.filter((/** @type {any} */ s) => /genou|Genou/.test(s.why));
  assert.ok(subs.length > 0, "la légère épargne le genou");
  for (const s of subs) for (const x of [w, n]) assert.doesNotMatch(E.coachSwap(x, C(x, "julie"), MON, s), /genou|3\/10/i);
  for (const d of n.decisions.filter(x => x.clientId === "julie" && x.data && x.data.logId === "l1")) assert.doesNotMatch(JSON.stringify(E.coachDecision(n, d)), /genou|3\/10/i);
  // Dite en pleine séance : la raison cite la note (« Douleur au genou (3/10) »), le seuil baissé ne la livre pas.
  const w3 = E.reportPain(E.startSession(E.saveReadiness(E.setConsent(W, { clientId: "julie", scope: "forme", value: false }, T(MON, 7)), { clientId: "julie", sleep: 1, energy: 1 }, T(MON, 8)), { clientId: "julie", id: "l1" }, NOW), { clientId: "julie", zone: "genou", score: 3 }, NOW + 60000), n3 = own(w3, 2, NOW + 120000);
  const s3 = /** @type {any} */ (E.daysOf(n3, "julie")[MON].sessions[0]).subs.find((/** @type {any} */ s) => /genou \(3\/10\)/.test(s.why));
  assert.ok(s3);
  for (const x of [w3, n3]) assert.doesNotMatch(E.coachSwap(x, C(x, "julie"), MON, { ...s3, rule: undefined }), /genou|3\/10/i);
  // Relevé après une douleur transmise pendant la séance : la raison se lit toujours.
  const w5 = E.reportPain(E.startSession(knee(1), { clientId: "julie", id: "l1" }, NOW), { clientId: "julie", zone: "genou", score: 5 }, NOW + 60000), n5 = own(w5, 7, NOW + 120000);
  const s5 = /** @type {any} */ (E.daysOf(n5, "julie")[MON].sessions[0]).subs.find((/** @type {any} */ s) => /genou \(5\/10\)/.test(s.why));
  assert.ok(s5);
  assert.match(s5.why, /^Douleur au genou \(5\/10\) : exercice remplacé par l'app, .+ → .+\.$/, "pour Julie : l'app a choisi, pas Léa (RC1-08)");
  assert.equal(E.coachSwap(n5, C(n5, "julie"), MON, s5), s5.why, "pour Léa : la même phrase");
});

test("une carte déjà vue ne revient pas, et une nouvelle ne disparaît pas, parce que le seuil change", () => {
  const id = "julie", mal = (/** @type {World} */ w, /** @type {number} */ score, /** @type {string} */ k) => E.saveReadiness(E.syncWorld(w, T(k, 8)), { clientId: id, sleep: 2, energy: 2, pains: [{ zone: "genou", score }] }, T(k, 8));
  const seen = (/** @type {World} */ w, /** @type {number} */ now) => { const card = cards(w, now, id)[0]; assert.ok(card); return E.cardDone(w, { cardId: card.id, how: "vu" }, now); };
  const now = T(TUE, 9), five = seen(mal(mal(W, 5, MON), 5, TUE), now); // redite mardi, vue mardi (RC1-18)
  assert.deepEqual(cards(five, now, id), [], "même douleur, même note : déjà vue");
  assert.deepEqual(cards(own(five, 7, now), now, id), [], "relevé : elle ne revient pas");
  assert.deepEqual(cards(own(five, 2, now), now, id), [], "baissé non plus");
  // Vue à 3/10 (elle durait), puis 4/10, au seuil : du nouveau, qui le reste une fois le seuil baissé à 3.
  let w = W, day = MON;
  for (let i = 0; i < 14; i++, day = addDays(day, 1)) w = mal(w, 3, day);
  const four = mal(seen(w, T(addDays(day, -1), 9)), 4, day), then = T(day, 9);
  assert.equal(cards(four, then, id).length, 1);
  assert.deepEqual(cards(own(four, 3, then), then, id).map(c => c.id), cards(four, then, id).map(c => c.id));
});

test("la séance du jour ne bouge pas quand le seuil change, quelles que soient les douleurs notées ce matin", () => {
  const zones = ["genou", "epaule", "dos", "poignet", "tete", "mollet", "coude"];
  for (let i = 0; i < 42; i++) {
    const pains = [{ zone: zones[i % 7], score: 1 + (i % 6) }, ...(i % 3 ? [{ zone: zones[(i + 2) % 7], score: 1 + ((i * 5) % 6) }] : [])];
    const w = E.saveReadiness(W, { clientId: "julie", sleep: 1 + (i % 3), energy: 1 + ((i >> 1) % 3), pains }, T(MON, 8)), was = plan(w, NOW);
    for (const n of [1, 3, 5, 8]) assert.deepEqual(plan(own(w, n, NOW), NOW), was, `${JSON.stringify(pains)} → ${n}`);
  }
  // Une gêne que la séance ne sollicite pas : la phrase reste entière.
  const elbow = (/** @type {any} */ p, /** @type {number} */ n) => E.readinessMode(/** @type {any} */ ({ at: 1, sleep: 2, energy: 2, pain: { zone: "coude", score: 2, ...p } }), { ...E.DEFAULT_RULES, painThreshold: n }, { zones: ["genou"] });
  assert.deepEqual([elbow({ seuil: 4 }, 2).mode, elbow({ seuil: 4 }, 2).why], ["normale", elbow({}, 4).why]);
  assert.match(elbow({}, 4).why, /^Gêne légère au coude \(2\/10\) : aucun exercice/);
});

test("les jours d'après : on demande des nouvelles d'une douleur selon le seuil de ce jour-là", () => {
  const day = E.daysOf(knee(2), "julie"), low = keepLimits(day, 4, 2), rules = { ...E.DEFAULT_RULES, painThreshold: 2 };
  assert.equal(E.painToFollow(low, TUE, rules), null, "2/10 sous un seuil de 4 : rien à suivre, même le seuil baissé depuis");
  assert.equal(E.painToFollow(day, TUE, rules)?.score, 2, "notée sous le seuil de 2 : à suivre");
  assert.equal(E.painToFollow(keepLimits(day, 2, 6), TUE, { ...rules, painThreshold: 6 })?.score, 2, "et elle le reste, le seuil relevé depuis");
});

test("chaque douleur garde le seuil qu'elle connaissait, quelle que soit la suite des réglages ; journées sans douleur intactes", () => {
  let r = 7;
  const rnd = (/** @type {number} */ k) => (r = (r * 16807) % 2147483647) % k;
  for (let run = 0; run < 40; run++) {
    /** @type {Record<string, any>} */
    let days = { "2026-12-01": { date: "2026-12-01", sessions: [], readiness: { at: 1, pain: null } }, "2026-12-02": { date: "2026-12-02", sessions: [], readiness: { at: 1, sleep: 2, pain: { zone: "genou", score: 0 } } }, "2026-12-03": { date: "2026-12-03", sessions: [] } };
    const [a, b, c] = Object.values(days);
    let now = 4;
    /** @type {Record<string, number>} */
    const known = {};
    for (let i = 0; i < 12; i++) {
      if (rnd(2)) { const k = `2026-12-${10 + i}`, list = ["genou", "epaule", "mollet"].slice(0, 1 + rnd(3)).map(zone => ({ zone, score: 1 + rnd(7) })); days = { ...days, [k]: { date: k, sessions: [], readiness: E.withPains(/** @type {any} */ ({ at: i }), list, {}, k) } }; known[k] = now; }
      else { const next = 1 + rnd(10); days = keepLimits(days, now, next); now = next; }
    }
    for (const [k, n] of Object.entries(known)) for (const p of E.painListOf(days[k].readiness)) { assert.equal(limitOf(p, now), n, k); assert.notEqual(p.seuil, now, "pas de marque inutile"); }
    assert.deepEqual([days["2026-12-01"], days["2026-12-02"], days["2026-12-03"]].map((d, i) => d === [a, b, c][i]), [true, true, true]);
  }
});

test("les mots : vrais quand l'app de l'élève est sur un autre téléphone, sans prénom de coach, sans rien promettre de trop", () => {
  const far = thresholdText("Léa", 4, 2, { shared: true, away: true });
  assert.equal(far, "Léa a changé un réglage : dès maintenant, ta séance s'adapte à partir d'une douleur de 2/10 (avant : 4/10). Rien ne change pour ce que tu as déjà noté.");
  assert.doesNotMatch(far, /transmis/);
  assert.doesNotMatch(thresholdText("Léa", 4, 6, { shared: true, away: false }), /plus légère/, "forme partagée : le coach lit toujours tout");
  assert.match(thresholdText("Ton coach", 4, 6, { shared: false, away: false }), /Écris à ton coach\. /);
  for (const shared of [true, false]) for (const away of [true, false]) for (const next of [2, 6]) assert.doesNotMatch(thresholdText("Léa", 4, next, { shared, away }), /seuil/, "pas un mot que l'élève ne lit nulle part ailleurs");
  assert.equal(E.setCoachRules({ ...W, coach: null }, { rules: { painThreshold: 2 } }, NOW).messages, W.messages, "sans coach, aucun mot");
  const w = { ...knee(2), coach: { .../** @type {any} */ (W.coach), firstName: "" } };
  assert.match(String(said(own(/** @type {any} */ (w), 2, NOW)).text), /^Ton coach a changé un réglage : dès maintenant, une douleur/);
});
