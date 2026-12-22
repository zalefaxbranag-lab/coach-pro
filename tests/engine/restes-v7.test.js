// @ts-check
// Dernier regard « coach insupportable, élève qui a peur de tout », côté moteur : la santé passe avant les bravos et avant
// la réponse au bilan (VC-05), un modèle ne touche plus un suivi terminé (VC-11), « pas notée » n'est pas « manquée » (VC-12),
// un feu vert et un arrêt donnés par erreur se reprennent (ELV-07, ELV-11). Node:test, sans navigateur.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { DEMO_SEED } from "../../src/config.js";
import { addDays, mondayOf, tsAt } from "../../src/lib/dates.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Client} Client */

const TZ = "Europe/Paris", MON = "2026-12-21", NOW = tsAt(MON, 11, 5, TZ), H = 3_600_000, D = 24 * H;
/** @type {World} */
const DEMO = simulate({ seed: DEMO_SEED, now: NOW });
/** @param {World} w @param {string} first @returns {Client} */
const who = (w, first) => /** @type {Client} */ (w.clients.find(c => c.firstName === first));
/** @param {World} w @param {string} first @param {number} [now] */
const care = (w, first, now = NOW) => E.careNow(w, who(w, first), now);
/** @param {World} w @param {string} first */
const bravos = (w, first) => E.queue(w, NOW, { all: true }).filter(c => c.type === "bravo" && c.clientId === who(w, first).id).map(c => c.title);
/** @param {World} w @param {string} first */
const bilan = (w, first) => {
  const chk = /** @type {any} */ (w.checkins.find(k => k.clientId === who(w, first).id && k.status === "a_valider"));
  assert.ok(chk, `un bilan de ${first} à valider`);
  return E.draftFor(w, /** @type {any} */ ({ type: "bilan", clientId: chk.clientId, ref: { checkinId: chk.id } }), NOW).replace(/[\u00a0\u202f]/g, " ");
};
/** @param {World} w @param {string} first @param {number} score @param {number} [at] */
const hurts = (w, first, score, at = NOW - H) => E.saveReadiness(w, { clientId: who(w, first).id, sleep: 2, energy: 2, pain: { zone: "bas_dos", score, note: "j'ai entendu un crac" } }, at);

/* ═════════════ VC-05 : la santé d'abord ═════════════ */

test("démo intacte : rien n'attend chez personne", () => {
  for (const c of DEMO.clients) assert.equal(E.careNow(DEMO, c, NOW), null, c.firstName);
});

test("Karim, deux records, puis un malaise : plus de « Bravo » dans la file ; le bilan commence par ses nouvelles", () => {
  assert.ok(bravos(DEMO, "Karim").length > 0, "des bravos avant le malaise");
  const w = E.reportAlert(DEMO, { clientId: who(DEMO, "Karim").id, kind: "malaise" }, NOW - 5 * 60_000);
  assert.deepEqual(care(w, "Karim"), { kind: "alerte", alert: { kind: "malaise", date: MON } });
  assert.deepEqual(bravos(w, "Karim"), []);
  const text = bilan(w, "Karim");
  assert.match(text, /^Karim, d'abord toi : tu as signalé un malaise aujourd'hui\. Comment tu te sens maintenant \?/);
  assert.doesNotMatch(text, /[Bb]ravo|record|Rien à redire|série de moins|−10 %/, text);
  assert.equal((text.match(/aujourd'hui/g) || []).length, 1, `« aujourd'hui » une seule fois : ${text}`);
});

test("Vu par le coach, le malaise du jour passe encore avant les bravos ; un feu vert de médecin le clôt", () => {
  let w = E.reportAlert(DEMO, { clientId: who(DEMO, "Karim").id, kind: "malaise" }, NOW - 5 * 60_000);
  const card = /** @type {any} */ (E.queue(w, NOW, { all: true }).find(c => c.type === "securite" && c.clientId === who(w, "Karim").id));
  w = E.resolveCard(w, card.id, "vu", NOW);
  assert.ok(care(w, "Karim"), "vu, mais c'était aujourd'hui");
  assert.deepEqual(bravos(w, "Karim"), []);
  const ok = E.clearHealth(w, { clientId: who(w, "Karim").id, by: "coach" }, NOW + 60_000);
  assert.equal(care(ok, "Karim", NOW + 60_000), null, "un médecin a donné son feu vert");
});

test("Signalé par erreur puis retiré : rien n'attend, les bravos reviennent", () => {
  const w = E.reportAlert(DEMO, { clientId: who(DEMO, "Karim").id, kind: "malaise", source: "bouton" }, NOW - 5 * 60_000);
  const alert = Object.values(E.daysOf(w, who(w, "Karim").id)).flatMap(d => d.alerts || [])[0];
  const back = E.withdrawAlert(w, { clientId: who(w, "Karim").id, id: alert.id, mistake: true }, NOW);
  assert.notEqual(back, w);
  assert.equal(care(back, "Karim"), null);
  assert.deepEqual(bravos(back, "Karim"), bravos(DEMO, "Karim"));
});

test("Antoine, 9/10 au bas du dos ce matin, bilan prêt depuis hier : la réponse commence par son dos, sans promettre le même plan", () => {
  const w = hurts(DEMO, "Antoine", 9);
  assert.deepEqual(care(w, "Antoine"), { kind: "douleur", pain: { zone: "bas_dos", score: 9, date: MON, note: "j'ai entendu un crac" } });
  const text = bilan(w, "Antoine");
  assert.match(text, /^Antoine, d'abord le bas de ton dos : 9\/10 aujourd'hui/);
  assert.doesNotMatch(text, /Rien à redire|[Bb]ravo|On garde le même plan/, text);
  assert.equal((text.match(/J'ai bien lu/g) || []).length, 1, text);
  // Une gêne légère ne passe pas avant le reste.
  assert.equal(care(hurts(DEMO, "Antoine", 3), "Antoine"), null);
  assert.match(bilan(hurts(DEMO, "Antoine", 3), "Antoine"), /^Rien à redire sur la semaine du 14 décembre, Antoine/); // semaine finie : nommée (V5C-08)
});

test("Un signe grave passe toujours avant une douleur, même plus ancienne", () => {
  let w = E.reportAlert(DEMO, { clientId: who(DEMO, "Antoine").id, kind: "coeur" }, NOW - 2 * D);
  w = hurts(w, "Antoine", 9);
  const c = care(w, "Antoine");
  assert.equal(c && c.kind, "alerte");
  assert.match(bilan(w, "Antoine"), /^Antoine, d'abord toi : /);
});

/* ═════════════ VC-11 : suivi terminé ═════════════ */

test("Modèle mis à jour : un suivi terminé n'est ni compté, ni listé, ni modifié, ni prévenu", () => {
  // Un modèle du coach, suivi par plusieurs élèves, dont un part.
  const tpl = /** @type {any} */ (DEMO.programs.find(x => !x.clientId && E.assignedTo(DEMO, x.id).length >= 2));
  assert.ok(tpl, "un modèle du coach avec deux élèves");
  const [gone, stays] = E.assignedTo(DEMO, tpl.id);
  const left = E.setClientStatus(DEMO, { clientId: gone.id, status: "termine" }, NOW);
  const changed = structuredClone(tpl);
  const it = changed.sessions[0].blocks.at(-1).items[0];
  it.sets = (it.sets || 3) + 1;
  const w = E.updateProgram(left, { program: changed }, NOW + 60_000);
  assert.deepEqual(E.assignedTo(w, tpl.id).map(c => c.id).includes(gone.id), false);
  assert.equal(E.propagationPreview(w, tpl.id).some(e => e.clientId === gone.id), false);
  assert.equal(E.propagationPreview(w, tpl.id).some(e => e.clientId === stays.id), true, "l'autre, si");
  const x = E.propagateTemplate(w, { templateId: tpl.id }, NOW + 120_000);
  assert.deepEqual(E.programFor(x, gone.id), E.programFor(w, gone.id), "sa copie ne bouge pas");
  assert.equal(x.messages.filter(m => m.clientId === gone.id).length, w.messages.filter(m => m.clientId === gone.id).length, "aucun message pour lui");
  assert.notDeepEqual(E.programFor(x, stays.id), E.programFor(w, stays.id));
  // Même demandé pour lui seul (aperçu ouvert avant la fin de son suivi).
  assert.equal(E.propagateTemplate(w, { templateId: tpl.id, clientIds: [gone.id] }, NOW + 120_000), w);
});

/* ═════════════ VC-12 : pas notée ═════════════ */

test("Sophie, en présentiel : une séance que personne n'a notée n'est ni faite ni manquée, elle est dite", () => {
  const c = who(DEMO, "Sophie"), p = E.programFor(DEMO, c.id), days = E.daysOf(DEMO, c.id), later = NOW + 14 * D, today = E.todayOf(c, later);
  const m = E.metrics(c, days, addDays(mondayOf(today), -21), today, { program: p, today, viewer: "coach", begun: true });
  assert.ok(m.missed.length >= 2, `sans séance notée depuis deux semaines : ${m.missed.join(", ")}`);
  const u = E.withoutUnsaid(DEMO, c, m);
  assert.deepEqual(u.missed, [], "rien n'est dit manqué");
  assert.equal(u.unsaid, m.missed.length);
  assert.equal(u.planned, m.planned - m.missed.length);
  // Semaine par semaine, le même compte.
  const weeks = E.weeklyAdherence(c, /** @type {any} */ (p), days, 4, today).map(a => E.withoutUnsaid(DEMO, c, a));
  assert.equal(weeks.reduce((n, a) => n + a.unsaid, 0), u.unsaid);
  assert.equal(weeks.reduce((n, a) => n + a.planned - (a.ahead || 0), 0), u.planned, "sans ce qui reste cette semaine (V5C-07)");
});

test("Le coach dit « elle n'est pas venue » : la séance compte comme manquée ; à distance, rien ne change", () => {
  const c = who(DEMO, "Sophie"), days = E.daysOf(DEMO, c.id), today = E.todayOf(c, NOW + 14 * D);
  const m = E.metrics(c, days, addDays(mondayOf(today), -21), today, { program: E.programFor(DEMO, c.id), today, viewer: "coach", begun: true });
  const one = m.missed[m.missed.length - 1], card = /** @type {any} */ (E.unnotedOpen(DEMO, c, NOW + 14 * D).find(u => u.date === one));
  assert.ok(card, "la file lui demande si elle a eu lieu");
  const w = E.cardDone(DEMO, { cardId: card.id, how: "vu" }, NOW + 14 * D);
  assert.equal(E.absenceKnown(w, c.id, one), true);
  assert.deepEqual(E.withoutUnsaid(w, c, m).missed, [one]);
  assert.equal(E.withoutUnsaid(w, c, m).unsaid, m.missed.length - 1);
  const j = who(DEMO, "Julie"), x = { planned: 3, done: 1, missed: ["2026-12-16", "2026-12-18"] };
  assert.deepEqual(E.withoutUnsaid(DEMO, j, x), { ...x, unsaid: 0 });
});

/* ═════════════ ELV-07, ELV-11 : repris ═════════════ */

test("Feu vert déclaré par erreur : repris par l'élève ou par le coach, les séances redeviennent douces", () => {
  const id = who(DEMO, "Julie").id;
  const hurt = E.reportAlert(DEMO, { clientId: id, kind: "malaise" }, NOW - D);
  const ok = E.clearHealth(hurt, { clientId: id, by: "eleve" }, NOW);
  assert.equal(E.clearanceWait(who(ok, "Julie"), E.daysOf(ok, id)), null);
  const back = E.unclearHealth(ok, { clientId: id, by: "eleve" }, NOW + 60_000);
  assert.ok(E.clearanceWait(who(back, "Julie"), E.daysOf(back, id)), "l'avis d'un médecin est de nouveau attendu");
  assert.match(/** @type {any} */ (back.messages.at(-1)).text, /^Julie n'a pas encore vu de médecin : séances douces en attendant\.$/);
  assert.match(/** @type {any} */ (E.unclearHealth(ok, { clientId: id, by: "coach" }, NOW + 60_000).messages.at(-1)).text, /^Feu vert médical de Julie retiré par Léa/);
  // Rien à reprendre : même monde.
  assert.equal(E.unclearHealth(back, { clientId: id, by: "eleve" }, NOW + 120_000), back);
  assert.equal(E.unclearHealth(DEMO, { clientId: id, by: "eleve" }, NOW), DEMO);
});

test("Un feu vert repris rend la main à celui d'avant", () => {
  const id = who(DEMO, "Julie").id;
  const first = E.clearHealth(E.reportAlert(DEMO, { clientId: id, kind: "malaise" }, NOW - 10 * D), { clientId: id, by: "eleve" }, NOW - 9 * D);
  const second = E.clearHealth(E.reportAlert(first, { clientId: id, kind: "coeur" }, NOW - D), { clientId: id, by: "coach" }, NOW);
  const back = E.unclearHealth(second, { clientId: id, by: "coach" }, NOW + 60_000);
  const h = /** @type {any} */ (who(back, "Julie").health);
  assert.deepEqual([h.cleared.at, h.cleared.by, h.cleared.before], [NOW - 9 * D, "eleve", undefined]);
  assert.ok(E.clearanceWait(who(back, "Julie"), E.daysOf(back, id)), "la douleur à la poitrine d'hier attend un médecin");
});

test("Suivi arrêté par erreur : l'élève le reprend, dit une seule fois dans le fil ; terminé par le coach, non", () => {
  const id = who(DEMO, "Julie").id;
  const left = E.leaveCoach(DEMO, { clientId: id }, NOW), back = E.rejoinCoach(left, { clientId: id }, NOW + 60_000);
  assert.equal(who(back, "Julie").status, "actif");
  assert.equal(who(back, "Julie").endedBy, undefined);
  const added = back.messages.filter(m => !left.messages.includes(m));
  assert.equal(added.length, 1, added.map(m => m.text).join(" | "));
  assert.match(/** @type {any} */ (added[0]).text, /^Julie reprend son suivi/);
  assert.equal(E.rejoinCoach(back, { clientId: id }, NOW + 120_000), back);
  const over = E.setClientStatus(DEMO, { clientId: id, status: "termine" }, NOW);
  assert.equal(E.rejoinCoach(over, { clientId: id }, NOW + 60_000), over);
});
