// @ts-check
// Aujourd'hui et Progrès, côté vue (EQ-08, EQ-19, EQ-23, EQ-28, ED-04, ED-18) : mots du suivi de douleur, reçus d'un
// jour d'avant, carte Pesée selon le partage, retour après absence, dictée ajoutée au texte, régularité depuis
// l'arrivée. Node:test, sans navigateur.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { tsAt, addDays, fmtDM } from "../../src/lib/dates.js";
import { dayRef, yourZone, followScores, followAnswer, awayDays, welcomeWords } from "../../src/views/student/today-follow.js";
import { noSessionYet } from "../../src/views/student/session-plan.js";
import { receiptView, weighShown } from "../../src/views/student/today-parts.js";
import { appendSaid } from "../../src/views/student/dictation-mic.js";
import { plainSet, arrivalOf, regularityWeeks } from "../../src/views/student/progress.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const TZ = "Europe/Paris";
/** @param {string} key @param {number} h @param {number} [m] */
const T = (key, h, m = 0) => tsAt(key, h, m, TZ);
const MON = "2026-11-02"; // lundi
const TUE = addDays(MON, 1), WED = addDays(MON, 2), THU = addDays(MON, 3);

/** @param {number} t @returns {World} */
const blank = t => ({ v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } });
/** Élève invitée qui rejoint lundi matin. @param {any} [extra] @returns {World} */
function joined(extra = {}) {
  const t = T(MON, 9);
  const w = E.addClient(blank(t), { firstName: "Nadia", level: "essentiel", timezone: TZ, id: "nadia", sex: "F", templateId: "tpl-fullbody-debutant", ...extra }, t);
  return E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
}
/** @param {World} w */
const nadia = w => /** @type {import("../../src/lib/types.js").Client} */ (E.clientOf(w, "nadia"));

test("suivi de douleur : le jour (« hier », « lundi », « le 2 nov. »), la zone (« Ton genou »), les intensités proposées", () => {
  assert.equal(dayRef(MON, TUE), "hier");
  assert.equal(dayRef(MON, THU), "lundi");
  assert.equal(dayRef(MON, addDays(MON, 8)), `le ${fmtDM(MON)}`);
  assert.deepEqual(["genou", "epaule", "cheville", "abdos", "bas_dos"].map(yourZone), ["Ton genou", "Ton épaule", "Ta cheville", "Tes abdos", "Ton bas du dos"]);
  assert.deepEqual(followScores(5, "mieux"), [0, 1, 2, 3, 4], "« Mieux » : de 0 (plus mal) à la douleur d'avant moins un");
  assert.deepEqual(followScores(5, "pire"), [6, 7, 8, 9, 10], "« Pire » : jusqu'à 10, et 8 ou plus passe par la douleur forte");
  assert.deepEqual(followScores(10, "pire"), []);
  assert.deepEqual(followScores(1, "mieux"), [0]);
});

test("followAnswer : ce que la forme du jour dit de la douleur suivie", () => {
  const f = { zone: "genou", score: 5 };
  const r = (/** @type {any} */ x) => /** @type {any} */ ({ at: 1, ...x });
  assert.equal(followAnswer(f, null), null, "pas encore de réponse");
  assert.equal(followAnswer(f, r({ afterSick: "oui" })), null, "« Tu vas mieux ? » ne dit rien de la douleur");
  assert.deepEqual(followAnswer(f, r({ pain: null })), { trend: "partie", score: 0 });
  assert.deepEqual(followAnswer(f, r({ sleep: 3, energy: 3, pain: null })), { trend: "partie", score: 0 });
  assert.deepEqual(followAnswer(f, r({ pain: { zone: "genou", score: 3 } })), { trend: "mieux", score: 3 });
  assert.deepEqual(followAnswer(f, r({ pain: { zone: "genou", score: 5 } })), { trend: "pareil", score: 5 });
  assert.deepEqual(followAnswer(f, r({ pain: { zone: "genou", score: 8 } })), { trend: "pire", score: 8 });
  assert.equal(followAnswer(f, r({ pain: { zone: "epaule", score: 4 } })), null, "une autre douleur a pris le relais");
});

test("reçus d'un jour d'avant : le jour en tête, plus de « aujourd'hui » (EQ-19)", () => {
  const me = nadia(joined());
  const d = /** @type {any} */ ({ id: "d1", kind: "exercice_retire", family: "seance", at: T(MON, 18), title: "Tirage horizontal retiré aujourd'hui", data: { date: MON } });
  const text = "Pas le matériel : Tirage horizontal retiré pour aujourd'hui.";
  assert.deepEqual(receiptView(d, text, WED, me), { title: "Lundi : Tirage horizontal retiré", text: "Pas le matériel : Tirage horizontal retiré.", past: true });
  assert.deepEqual(receiptView(d, text, TUE, me).title, "Hier : Tirage horizontal retiré");
  assert.deepEqual(receiptView(d, text, MON, me), { title: d.title, text, past: false }, "le jour même : tel quel");
  const other = /** @type {any} */ ({ ...d, kind: "seance_decalee", title: "Séance décalée à jeudi" });
  assert.deepEqual(receiptView(other, "Raison.", WED, me), { title: "Séance décalée à jeudi", text: "Raison.", past: false });
  const sub = /** @type {any} */ ({ ...d, kind: "exercice_remplace", title: "Presse à cuisses remplacée aujourd'hui", data: { date: MON } });
  assert.equal(receiptView(sub, "Genou : remplacée aujourd'hui par Pont fessier.", WED, me).text, "Genou : remplacée ce jour-là par Pont fessier.");
});

test("carte Pesée : jamais sans le partage du poids, sauf si l'élève se pèse déjà (ED-04)", () => {
  const me = nadia(joined({ level: "complet" }));
  const with_ = (/** @type {any} */ x) => /** @type {any} */ ({ ...me, ...x });
  const off = { ...me.consent, corps: false }, on = { ...me.consent, corps: true };
  assert.equal(weighShown(with_({ consent: off }), {}, WED, false), false, "poids non partagé : pas de carte");
  assert.equal(weighShown(with_({ consent: on }), {}, WED, false), true, "partagé, en Complet");
  assert.equal(weighShown(with_({ consent: on, level: "essentiel" }), {}, WED, false), false, "partagé, mais Essentiel sans objectif de poids");
  assert.equal(weighShown(with_({ consent: on, level: "essentiel", goal: { type: "perte_de_poids", label: "Perdre 4 kg", targetKg: 60 } }), {}, WED, false), true);
  const weighed = /** @type {any} */ ({ [MON]: { weight: { kg: 64.2, at: T(MON, 8) } } });
  assert.equal(weighShown(with_({ consent: off }), weighed, WED, false), true, "elle se pèse déjà d'elle-même");
  assert.equal(weighShown(with_({ consent: off }), weighed, addDays(MON, 70), false), false, "pesée trop ancienne");
  assert.equal(weighShown(with_({ level: "essentiel" }), {}, WED, true), false, "solo, Essentiel");
  assert.equal(weighShown(with_({ level: "complet" }), {}, WED, true), true, "solo, Complet");
});

test("retour après absence : jours entiers sans rien avant aujourd'hui (ED-18)", () => {
  let w = joined();
  assert.equal(awayDays(w, nadia(w), MON), null, "le jour de l'arrivée : rien d'avant");
  assert.equal(awayDays(w, nadia(w), TUE), 0);
  assert.equal(awayDays(w, nadia(w), THU), 2, "rejoint lundi, rien jusqu'à jeudi : mardi et mercredi");
  w = E.saveReadiness(w, { clientId: "nadia", sleep: 2, energy: 2 }, T(TUE, 8));
  assert.equal(awayDays(w, nadia(w), THU), 1);
  w = E.sendMessage(w, { clientId: "nadia", from: "eleve", kind: "texte", text: "Bonjour !" }, T(WED, 21));
  assert.equal(awayDays(w, nadia(w), THU), 0, "un message compte");
  assert.equal(awayDays(w, nadia(w), addDays(WED, 4)), 3);
});

test("dictée : chaque phrase s'ajoute au texte, majuscule en début de phrase, jamais au-delà du maximum (EQ-23)", () => {
  assert.equal(appendSaid("", "j'ai fait mes squats", 2000), "J'ai fait mes squats");
  assert.equal(appendSaid("J'ai couru.", "puis marché", 2000), "J'ai couru. Puis marché");
  assert.equal(appendSaid("Squat", " et pompes ", 2000), "Squat et pompes");
  assert.equal(appendSaid("Squat", "   ", 2000), "Squat");
  assert.equal(appendSaid("abc", "defgh", 6), "abc de");
});

test("Progrès : séries en mots simples, régularité depuis l'arrivée (EQ-28)", () => {
  assert.equal(plainSet({ reps: 10, kg: 20 }), "10 répétitions à 20 kg");
  assert.equal(plainSet({ reps: 1, kg: 22.5 }), "1 répétition à 22,5 kg");
  assert.equal(plainSet({ reps: 12 }), "12 répétitions");
  assert.equal(plainSet({ sec: 45 }), "45 s");
  const w = joined();
  const me = nadia(w);
  assert.equal(arrivalOf({ ...me, since: MON, invite: undefined }, {}), MON);
  assert.equal(arrivalOf({ ...me, since: MON, invite: { code: "x", sentAt: 0, joinedAt: T(WED, 10) } }, {}), WED, "rejoint plus tard que le début prévu");
  const done = /** @type {any} */ ({ [TUE]: { sessions: [{ id: "l", status: "faite", startedAt: T(TUE, 18) }] } });
  assert.equal(arrivalOf({ ...me, since: WED, invite: undefined }, done), TUE, "jamais après sa première séance");
  assert.equal(regularityWeeks(null, THU), 12);
  assert.equal(regularityWeeks(MON, THU), 1, "arrivée cette semaine");
  assert.equal(regularityWeeks(addDays(MON, -14), THU), 3);
  assert.equal(regularityWeeks(addDays(MON, -200), THU), 12, "12 semaines au plus");
  assert.equal(regularityWeeks(addDays(THU, 3), THU), 12, "arrivée à venir : comme avant");
});

test("P1-2 : une pesée absurde n'est jamais ramenée en silence à 350 kg ; virgule oubliée proposée", async () => {
  const { weighCheck } = await import("../../src/views/student/today-parts.js");
  const a = weighCheck(698, 70.2);
  assert.ok(a && a.fix === 69.8 && !a.keep, "698 → 69,8 kg proposé, 698 jamais gardé");
  assert.match(a.msg, /^698 kg, vraiment\u00a0\? Tu voulais sans doute dire 69,8 kg\.$/);
  const b = weighCheck(6.98, null);
  assert.ok(b && b.fix === 69.8, "6,98 → 69,8 kg");
  const c = weighCheck(4, null);
  assert.ok(c && c.fix === null && !c.keep && /entre 25 et 350 kg/.test(c.msg), "rien de plausible : refus clair");
  const d = weighCheck(96, 69.8);
  assert.ok(d && d.keep && d.fix === null && /Ta dernière pesée\u00a0: 69,8 kg/.test(d.msg), "gros écart : confirmer");
  assert.equal(weighCheck(69.4, 69.8), null, "pesée normale : rien à demander");
  assert.equal(weighCheck(64.5, null), null, "première pesée plausible");
  assert.equal(weighCheck(350, null), null);
  const e = weighCheck(7020, 70.2);
  assert.ok(e && e.fix === 70.2, "7020 → 70,2 kg");
});

test("EN-17 : « Content de te revoir » ne dit « on reprend » qu'après une première séance", () => {
  const w = joined();
  const n = nadia(w);
  assert.equal(awayDays(w, n, THU), 2, "rejointe lundi, rien depuis : la bannière s'affiche jeudi");
  const fresh = welcomeWords(n.firstName, !noSessionYet(E.daysOf(w, n.id)));
  assert.equal(fresh.head, `Content de te revoir, ${n.firstName}.`);
  assert.doesNotMatch(fresh.body, /reprend|rattrap/i, "rien n'a commencé : rien à reprendre ni à rattraper");
  assert.match(fresh.body, /Rien n'est en retard/);
  assert.match(welcomeWords("Julie", true).body, /on reprend simplement/);
});

