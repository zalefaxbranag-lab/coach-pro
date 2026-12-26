// @ts-check
// Lot « fiche » (coach), C16, C17 et quatre P2 : la fiche se modifie sans réécrire le passé, une séance notée par le coach se
// corrige ou se retire (argent, records, hausses et fil compris), une séance oubliée se note pour son jour, la promesse de
// réponse suit le délai annoncé, un bilan archivé n'est ni lu ni validé.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach, simulate } from "../../src/demo/simulate.js";
import { tsAt, addDays } from "../../src/lib/dates.js";
import { renameIn, keepFiche } from "../../src/engine/fiche.js";
import { awayDays, realReturn } from "../../src/views/student/today-follow.js";
import { sentLine } from "../../src/views/student/weekly.js";
import { demoPrint } from "../../src/views/shared/spaces.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Client} Client */
const TZ = "Europe/Paris";
/** @param {string} key @param {number} h @param {number} [m] */
const T = (key, h, m = 0) => tsAt(key, h, m, TZ);
const MON = "2026-11-02"; // lundi
/** @param {number} n jours après MON */
const D = n => addDays(MON, n);

/** @param {number} t @returns {World} */
const blank = t => ({ v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } });

/**
 * Sophie, arrivée le lundi MON, programme lundi, mercredi, vendredi. @param {any} [extra] @param {any} [billing] @returns {World}
 */
function sophie(extra = {}, billing) {
  const t = T(MON, 9);
  let w = E.addClient(blank(t), { firstName: "Sophie", lastName: "Garnier", level: "complet", format: "presentiel", timezone: TZ, id: "sophie", sex: "F", templateId: "tpl-fullbody-debutant", ...extra }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  const p = E.programFor(w, "sophie");
  assert.ok(p);
  w = E.updateProgram(w, { program: { ...p, schedule: { mode: "fixe", days: [1, 3, 5] } } }, t);
  return billing ? E.setBilling(w, { clientId: "sophie", ...billing }, t) : w;
}
/** @param {World} w */
const S = w => /** @type {Client} */ (E.clientOf(w, "sophie"));
/** Séances d'un jour. @param {World} w @param {string} k */
const logsOn = (w, k) => (E.daysOf(w, "sophie")[k] || { sessions: [] }).sessions;
/** Événements du fil, en texte. @param {World} w */
const said = w => w.messages.filter(m => m.kind === "evenement").map(m => m.text);
/** Exercice principal de la première séance (squat goblet…), avec sa charge. @param {World} w @param {number} [i] séance */
function mainItem(w, i = 0) {
  const s = /** @type {any} */ (E.programFor(w, "sophie")).sessions[i];
  const it = s.blocks.filter((/** @type {any} */ b) => b.type === "series").flatMap((/** @type {any} */ b) => b.items)[0];
  return { sid: s.id, name: s.name, itemId: it.id, exerciseId: it.exerciseId };
}
/** Le coach note une séance. @param {World} w @param {string} day @param {any} [a] @param {number} [now] */
function log(w, day, a = {}, now = T(day, 19)) {
  const it = mainItem(w);
  const n = E.logSessionForClient(w, { clientId: "sophie", date: day, sessionId: it.sid, rpe: 7, sets: [1, 2, 3].map(() => ({ itemId: it.itemId, reps: 10, kg: 20 })), ...a }, now);
  assert.notEqual(n, w, `séance notée le ${day}`);
  return n;
}
/** L'élève fait la séance prévue dans son app. @param {World} w @param {string} day @param {{ reps?: number, kg?: number, sessionId?: string }} [o] */
function train(w, day, o = {}) {
  let n = E.startSession(w, { clientId: "sophie", ...(o.sessionId ? { sessionId: o.sessionId } : {}) }, T(day, 18));
  assert.notEqual(n, w, `séance du ${day}`);
  const it = E.todayFor(n, "sophie", T(day, 18, 1))?.items.find(i => i.sets.length && i.exerciseId === mainItem(w).exerciseId) || E.todayFor(n, "sophie", T(day, 18, 1))?.items.find(i => i.sets.length);
  assert.ok(it);
  for (let i = 0; i < 3; i++) n = E.logSet(n, { clientId: "sophie", itemId: it.itemId, reps: o.reps ?? 10, kg: o.kg ?? it.sets[0].kg }, T(day, 18, 5 + i * 3));
  return E.finishSession(n, { clientId: "sophie", rpe: 7 }, T(day, 18, 40));
}
/** Cartes de Sophie un matin (synchronisé). @param {World} w @param {string} k */
const cards = (w, k) => E.queue(E.syncWorld(w, T(k, 9)), T(k, 9), { all: true }).filter(c => c.clientId === "sophie");
/** @param {World} w @param {string} k @param {string} [at] */
const dayOf = (w, k, at = D(40)) => /** @type {any} */ (E.agendaFor(w, "sophie", T(at, 9)))?.days.find((/** @type {any} */ d) => d.date === k);

/* ================= La fiche modifiée ================= */

test("C17 format : passer à distance ne réécrit pas les semaines d'avant, ni absence ni séance manquée inventées", () => {
  let w = sophie();
  for (const k of [D(0), D(2), D(4), D(7), D(9)]) w = log(w, k); // vendredi D(11) : personne n'a rien noté
  const at = T(D(14), 9), before = E.agendaFor(w, "sophie", at)?.days.filter(d => d.date < D(14));
  w = E.syncWorld(w, at);
  const n = E.updateClient(w, { clientId: "sophie", format: "distance" }, at);
  assert.equal(S(n).format, "distance");
  assert.deepEqual(S(n).formats, [{ to: D(13), format: "presentiel", level: "complet" }], "la fiche d'avant garde les jours passés");
  assert.deepEqual(E.agendaFor(n, "sophie", at)?.days.filter(d => d.date < D(14)), before, "les jours passés gardent leur sens");
  assert.equal(dayOf(n, D(11), D(14)).absent, true);
  assert.equal(E.inPersonOn(S(n), D(11)), true);
  assert.equal(E.inPersonOn(S(n), D(14)), false, "dès aujourd'hui, à distance");
  const synced = E.syncWorld(n, at);
  assert.deepEqual(synced.decisions, w.decisions, "aucun « Séance décalée » inventé dans le passé");
  assert.ok(cards(n, D(14)).some(c => c.id === `c-act-abs-sophie-${D(11)}`), "l'absence pas encore tranchée attend toujours le coach");
  // Ensuite : une séance pas faite à distance se décale, elle n'est plus une absence.
  assert.equal(dayOf(n, D(14), D(15)).absent, undefined);
  assert.ok(!cards(n, D(16)).some(c => c.id === `c-act-abs-sophie-${D(14)}`));
});

test("C17 format : le silence se compte depuis le changement, séances notées par le coach comprises", () => {
  let w = sophie();
  for (const k of [D(0), D(2), D(4), D(7), D(9), D(11)]) w = log(w, k);
  assert.equal(E.lastActivityAt(w, S(w), T(D(14), 9)), logsOn(w, D(11))[0].endedAt);
  w = E.updateClient(w, { clientId: "sophie", format: "distance" }, T(D(14), 9));
  assert.equal(E.lastActivityAt(w, S(w), T(D(14), 10)), logsOn(w, D(11))[0].endedAt, "elles restent son activité, même à distance");
  assert.equal(E.aloneSince(S(w)), D(14));
  for (const k of [D(14), D(15), D(16)]) assert.ok(!cards(w, k).some(c => c.type === "decrochage"), `${k} : pas d'alerte`);
  const late = cards(w, D(18)).find(c => c.type === "decrochage");
  assert.equal(late?.title, "Sophie n'a rien noté depuis le passage à distance, il y a 4 jours");
  assert.equal(E.clientState(E.syncWorld(w, T(D(18), 9)), "sophie", T(D(18), 9)).sentence, "Sophie n'a rien noté depuis le passage à distance, il y a 4 jours.", "la liste dit comme la carte");
  // Une séance faite seule : plus rien.
  assert.ok(!cards(train(w, D(16)), D(18)).some(c => c.type === "decrochage"));
});

test("C17 format : un élève à distance déjà silencieux le reste s'il passe en hybride ; hybride à distance : depuis ce jour-là", () => {
  const a = sophie({ format: "distance" });
  const h = E.updateClient(a, { clientId: "sophie", format: "hybride", coachDays: [6] }, T(D(10), 9));
  assert.equal(E.aloneSince(S(h)), null, "son silence ne s'efface pas");
  const d = E.updateClient(h, { clientId: "sophie", format: "distance" }, T(D(20), 9));
  assert.equal(E.aloneSince(S(d)), D(20));
  assert.equal(E.inPersonOn(S(d), D(12)), true, "le samedi avec le coach d'alors");
  assert.equal(E.inPersonOn(S(d), D(11)), false);
  assert.equal(E.withCoachSince(S(d), D(15)), true, "une séance oubliée d'avant se note encore");
  assert.equal(E.withCoachSince(S(d), D(20)), false);
  assert.equal(E.withCoachSince(S(a), D(0)), false);
});

test("C17 fiche : deux changements le même jour, revenir en arrière rend la fiche d'avant ; 12 fiches gardées", () => {
  const w = sophie(), t = T(D(10), 9);
  const a = E.updateClient(w, { clientId: "sophie", format: "distance" }, t);
  const b = E.updateClient(a, { clientId: "sophie", level: "expert" }, t);
  assert.equal(S(b).formats?.length, 1, "une seule fiche d'avant pour la journée");
  const back = E.updateClient(E.updateClient(b, { clientId: "sophie", format: "presentiel" }, t), { clientId: "sophie", level: "complet" }, t);
  assert.equal(S(back).formats, undefined);
  assert.equal(E.updateClient(w, { clientId: "sophie", format: "presentiel" }, t), w, "rien ne change : même monde");
  // Le jour de l'arrivée : une correction, pas une histoire.
  assert.equal(S(E.updateClient(w, { clientId: "sophie", format: "distance" }, T(MON, 12))).formats, undefined);
  let x = w;
  for (let i = 1; i <= 15; i++) x = E.updateClient(x, { clientId: "sophie", format: i % 2 ? "distance" : "presentiel" }, T(D(i), 9));
  assert.equal(S(x).formats?.length, 12);
  // Un monde d'avant (champ absent, ou abîmé) se lit sans erreur.
  assert.equal(E.inPersonOn(S(w), D(3)), true);
  for (const bad of [null, "x", [null, 3, { to: 4 }]]) assert.equal(E.inPersonOn(/** @type {any} */ ({ ...S(w), formats: bad }), D(3)), true);
  assert.equal(keepFiche(S(w), S(w), D(3)), S(w));
});

test("C17 niveau : passer à Essentiel n'invente ni séance retirée ni séance express, et garde programme, cible et repas", () => {
  let w = sophie({ format: "distance", nutrition: undefined });
  w = train(w, D(0));
  w = E.syncWorld(E.updateClient(w, { clientId: "sophie", targets: { kcal: 2000, protein: 110 } }, T(D(1), 9)), T(D(14), 9)); // cinq séances pas faites en Complet
  const n = E.updateClient(w, { clientId: "sophie", level: "essentiel" }, T(D(14), 9));
  assert.deepEqual(E.syncWorld(n, T(D(14), 9)).decisions, w.decisions, "aucun reçu refait dans le passé");
  assert.equal(E.programFor(n, "sophie"), E.programFor(w, "sophie"));
  assert.deepEqual(S(n).targets, S(w).targets);
  assert.equal(E.nutritionModeOf(S(n)), E.nutritionModeOf(S(w)), "le suivi des repas ne dépend pas du niveau");
  assert.equal(E.nutritionModeOf(S(n)), "macros");
  // La règle du niveau Essentiel vaut pour la suite.
  const later = E.syncWorld(n, T(D(17), 9));
  assert.ok(later.decisions.some(d => d.kind === "seance_retiree" && d.data.date >= D(14)));
});

test("C17 prénom : il change partout où l'app l'a écrit, jamais dans un message envoyé ni entre guillemets", () => {
  let w = sophie();
  w = E.syncWorld(w, T(D(8), 9));
  assert.ok(w.checkins.some(k => /^Sophie : /.test(k.summary?.text || "")));
  w = E.sendMessage(w, { clientId: "sophie", from: "coach", kind: "texte", text: "Bravo Sophie !" }, T(D(8), 10));
  w = E.reportAlert(w, { clientId: "sophie", kind: "malaise", note: "Sophie a la tête qui tourne" }, T(D(8), 11));
  const n = E.updateClient(w, { clientId: "sophie", firstName: "Inès", lastName: "Garnier-Roy" }, T(D(8), 12));
  assert.equal(S(n).firstName, "Inès");
  assert.ok(n.messages.some(m => m.text === "Inès a rejoint le suivi de Léa."));
  assert.ok(n.messages.some(m => m.from === "coach" && m.text === "Bravo Sophie !"), "déjà envoyé : tel quel");
  assert.ok(n.messages.some(m => /Note d'Inès : « Sophie a la tête qui tourne »/.test(m.text || "")), "ses mots à elle ne changent pas");
  assert.ok(n.checkins.every(k => !/Sophie/.test(k.summary?.text || "")));
  assert.equal(E.updateClient(n, { clientId: "sophie", firstName: "  " }, T(D(8), 12)), n, "prénom vide : refusé");
  const prov = E.updateClient({ ...w, clients: w.clients.map(c => ({ ...c, firstName: "Nouvel élève", provisionalName: true })) }, { clientId: "sophie", firstName: "Nour" }, T(D(8), 12));
  assert.equal("provisionalName" in S(prov), false);
});

test("C17 prénom : élisions, mots entiers, et coach du même prénom", () => {
  assert.equal(renameIn("Bilan de Sophie : vérifier avec Sophie avant de baisser.", "Sophie", "Inès"), "Bilan d'Inès : vérifier avec Inès avant de baisser.");
  assert.equal(renameIn("Règle fixée pour Inès, dès qu'Inès revient, d'Inès.", "Inès", "Julie"), "Règle fixée pour Julie, dès que Julie revient, de Julie.");
  assert.equal(renameIn("Sophie-Anne et Sophies ne bougent pas.", "Sophie", "Inès"), "Sophie-Anne et Sophies ne bougent pas.");
  assert.equal(renameIn("Note : « Sophie va bien ».", "Sophie", "Inès"), "Note : « Sophie va bien ».");
  assert.equal(renameIn("Léa a rejoint le suivi de Léa.", "Léa", "Léna", "Léa"), "Léna a rejoint le suivi de Léa.");
  assert.equal(renameIn("Feu vert médical de Léa noté par Léa : séances normales.", "Léa", "Anna", "Léa"), "Feu vert médical d'Anna noté par Léa : séances normales.");
  assert.equal(renameIn("Léa a déplacé la séance A.", "Léa", "Léna", "Léa"), "Léa a déplacé la séance A.", "le coach, peut-être : on ne touche pas");
  assert.equal(renameIn("Max de tours : 10 min.", "Max", "Tom"), "Max de tours : 10 min.");
});

test("C17 objectif : le poids visé, la phrase, et une proposition de calories de l'ancien objectif qui tombe", () => {
  let w = sophie({ goal: { type: "perte_de_poids", label: "Perdre 5 kg" } });
  const t = T(D(8), 9), set = (/** @type {any} */ goal, x = w) => E.updateClient(x, { clientId: "sophie", goal }, t);
  w = set({ type: "perte_de_poids", label: "Perdre 5 kg", targetKg: 61 });
  assert.equal(S(w).goal.targetKg, 61);
  assert.equal(S(set({ type: "perte_de_poids", label: "Perdre 6 kg" })).goal.targetKg, 61, "même type, pas redonné : gardé");
  assert.equal(S(set({ type: "perte_de_poids", label: "Perdre 6 kg", targetKg: null })).goal.targetKg, undefined);
  const f = set({ type: "force" });
  assert.deepEqual(S(f).goal, { type: "force", label: "Force" }, "autre type : ni l'ancienne phrase, ni l'ancien poids visé");
  const d = /** @type {any} */ ({ id: "dec_kcal", clientId: "sophie", at: t, family: "strategie", kind: "calories", title: "−150 kcal par jour", why: "Poids stable.", rule: "Stratégie.", status: "proposee", data: { from: 1800, to: 1650 }, engine: "e1" });
  const k = /** @type {any} */ ({ id: "chk_x", clientId: "sophie", week: MON, metrics: {}, proposals: ["dec_kcal"], status: "a_valider" });
  const p = { ...w, decisions: [d], checkins: [k] };
  const m = set({ type: "prise_de_muscle", label: "Prendre du muscle" }, p);
  assert.deepEqual([m.decisions, m.checkins[0].proposals], [[], []]);
  // Même objectif, une autre phrase : une proposition encore vraie attend toujours (celle d'Antoine, dans la démo).
  const now = T("2026-12-21", 9, 40), demo = E.syncWorld(simulate({ seed: 7, now: T("2026-12-21", 9, 30) }), now), goal = E.clientOf(demo, "antoine")?.goal;
  const open = (/** @type {World} */ x) => x.decisions.filter(y => y.clientId === "antoine" && y.kind === "calories" && y.status === "proposee").length;
  assert.deepEqual([open(demo), open(E.updateClient(demo, { clientId: "antoine", goal: { ...goal, label: "Autre phrase" } }, now)), open(E.updateClient(demo, { clientId: "antoine", goal: { type: "force" } }, now))], [1, 1, 0]);
  const ok = { ...p, decisions: [{ ...d, status: "approuvee" }] };
  assert.equal(set({ type: "force", label: "Force" }, ok).decisions.length, 1, "une décision déjà prise reste");
  assert.equal(E.programFor(m, "sophie"), E.programFor(p, "sophie"));
  assert.equal(E.minTargetKg(/** @type {any} */ ({ heightCm: 165 })), 50.5, "jamais sous le poids de santé pour sa taille");
  assert.equal(E.minTargetKg(/** @type {any} */ ({})), 40);
});

test("C17 : une étiquette qui répète l'ancien format s'en va avec lui, les autres restent", () => {
  const w = E.updateClient(sophie({ format: "hybride", coachDays: [6] }), { clientId: "sophie", tags: ["Hybride", "marathon"] }, T(D(3), 9));
  assert.deepEqual(S(E.updateClient(w, { clientId: "sophie", format: "distance" }, T(D(5), 9))).tags, ["marathon"]);
  assert.deepEqual(S(E.updateClient(w, { clientId: "sophie", level: "expert" }, T(D(5), 9))).tags, ["Hybride", "marathon"]);
});

/* ================= Séance notée par erreur ================= */

test("C17 retirer : forfait rendu, journal, semaine, fil et décisions comme avant", () => {
  let w = sophie({}, { formula: "forfait", price: 450, sessionsTotal: 10, sessionsUsed: 0 });
  w = log(w, D(0));
  const t = T(D(2), 19), n = log(w, D(2), {}, t), id = logsOn(n, D(2))[0].id;
  assert.equal(S(n).billing.sessionsUsed, 2);
  assert.equal(E.sessionCharge(S(n), logsOn(n, D(2))[0], D(2))?.by, "forfait");
  // Tout de suite, rien d'autre dans le fil : comme si elle n'avait jamais été notée.
  const back = E.removeSession(n, { clientId: "sophie", date: D(2), logId: id }, t + 60000);
  assert.deepEqual([S(back).billing, back.messages, back.decisions, logsOn(back, D(2))], [S(w).billing, w.messages, w.decisions, []]);
  assert.deepEqual(E.agendaFor(back, "sophie", T(D(5), 9))?.days, E.agendaFor(w, "sophie", T(D(5), 9))?.days, "rotation et semaine d'avant");
  // Le lendemain : le fil le dit, avec le jour et le nom de la séance.
  const later = E.removeSession(n, { clientId: "sophie", date: D(2), logId: id }, T(D(3), 9));
  assert.deepEqual(said(later).slice(-1), ["Léa a retiré la séance A du mercredi 4 novembre : elle était notée par erreur."]);
  assert.ok(!later.messages.some(m => m.ref && m.ref.id === id), "l'annonce d'avant s'en va");
  assert.equal(S(later).billing.sessionsUsed, 1);
  assert.equal(E.removeSession(later, { clientId: "sophie", date: D(2), logId: id }, T(D(3), 9)), later, "deux fois : rien de plus n'est rendu");
});

test("C17 retirer : le paiement en attente s'en va, un paiement déjà encaissé n'est jamais effacé", () => {
  const w = log(sophie({}, { formula: "seance", price: 45 }), D(0)), id = logsOn(w, D(0))[0].id, a = { clientId: "sophie", date: D(0), logId: id };
  assert.deepEqual(S(w).billing.payments.map(p => p.status), ["en_attente"]);
  assert.equal(E.sessionCharge(S(w), logsOn(w, D(0))[0], D(0))?.amount, 45);
  assert.deepEqual(S(E.removeSession(w, a, T(D(1), 9))).billing.payments, []);
  const paid = E.markPaid(w, { clientId: "sophie", paymentId: S(w).billing.payments[0].id }, T(D(0), 20));
  const n = E.removeSession(paid, a, T(D(1), 9));
  const kept = (/** @type {World} */ x) => S(x).billing.payments.map(p => [p.id, p.date, p.amount, p.status, p.paidOn, p.label]);
  assert.deepEqual(kept(n), kept(paid), "l'argent reçu reste noté");
  assert.equal(logsOn(n, D(0)).length, 0);
  assert.equal(E.sessionCharge(S(paid), logsOn(paid, D(0))[0], D(0))?.cashed, 45);
});

test("C17 retirer : une séance faite par l'élève, en cours, inconnue ou d'un autre jour : même monde", () => {
  const w = train(sophie({ format: "distance" }), D(0)), id = logsOn(w, D(0))[0].id;
  assert.equal(E.coachSession(w, "sophie", D(0), id), null, "l'élève garde son journal");
  assert.equal(E.removeSession(w, { clientId: "sophie", date: D(0), logId: id }, T(D(1), 9)), w);
  assert.equal(E.fixSession(w, { clientId: "sophie", date: D(0), logId: id, rpe: 3 }, T(D(1), 9)), w);
  const c = log(sophie(), D(0)), x = logsOn(c, D(0))[0].id;
  for (const a of [{ date: D(1), logId: x }, { date: D(0), logId: "autre" }, { date: "hier", logId: x }, { date: D(0) }]) assert.equal(E.removeSession(c, { clientId: "sophie", ...a }, T(D(1), 9)), c, JSON.stringify(a));
  assert.equal(E.removeSession(c, { clientId: "inconnu", date: D(0), logId: x }, T(D(1), 9)), c);
});

test("C17 retirer : les records que l'erreur cachait reviennent, ceux qu'elle avait permis s'en vont", () => {
  let w = sophie({ format: "hybride", coachDays: [6] });
  const it = mainItem(w);
  for (const k of [D(0), D(2)]) w = train(w, k, { kg: 20, sessionId: it.sid });
  // 100 kg notés pour Sophie au lieu d'une autre personne, le vendredi ; le lundi, un vrai record à 24 kg passe inaperçu.
  const bad = log(w, D(4), { sets: [{ itemId: it.itemId, reps: 5, kg: 100 }] });
  const n = train(bad, D(7), { kg: 24, sessionId: it.sid });
  assert.ok(logsOn(n, D(4))[0].sets[0].pr, "l'erreur passe pour un record");
  assert.ok(logsOn(n, D(7))[0].sets.every(s => !s.pr), "le vrai record est caché");
  const ok = E.removeSession(n, { clientId: "sophie", date: D(4), logId: logsOn(n, D(4))[0].id }, T(D(8), 9));
  assert.equal(logsOn(ok, D(7))[0].sets[0].pr, true, "le record du lundi se voit");
  assert.deepEqual(logsOn(ok, D(7)).map(l => l.sets.map(s => !!s.pr)), logsOn(train(w, D(7), { kg: 24, sessionId: it.sid }), D(7)).map(l => l.sets.map(s => !!s.pr)), "comme si l'erreur n'avait jamais été notée");
  // Il faut deux séances d'avant pour un record : retirée, l'erreur ne lui en prête plus une.
  let y = log(sophie({ format: "hybride", coachDays: [6] }), D(0), { sets: [{ itemId: it.itemId, reps: 5, kg: 10 }] });
  const first = logsOn(y, D(0))[0].id;
  y = train(train(y, D(2), { kg: 20, sessionId: it.sid }), D(4), { kg: 22, sessionId: it.sid });
  assert.ok(logsOn(y, D(4))[0].sets[0].pr);
  const z = E.removeSession(y, { clientId: "sophie", date: D(0), logId: first }, T(D(5), 9));
  assert.ok(!logsOn(z, D(4))[0].sets.some(s => s.pr), "une seule séance d'avant : pas de record");
});

test("C17 retirer : la hausse qui venait d'elle tombe, celle que l'erreur avait fermée revient", () => {
  let w = E.setCoachRules(sophie({ format: "hybride", coachDays: [6] }), { rules: { autoProgression: false } }, T(MON, 9));
  const it = mainItem(w);
  w = train(w, D(0), { reps: 12, kg: 20, sessionId: it.sid });
  const raise = w.decisions.find(d => d.kind === "hausse_charge" && d.data.itemId === it.itemId);
  assert.equal(raise?.status, "proposee");
  const n = log(w, D(5), { sets: [1, 2, 3].map(() => ({ itemId: it.itemId, reps: 12, kg: 60 })) });
  const wrong = n.decisions.filter(d => d.kind === "hausse_charge" && d.data.itemId === it.itemId && d.status === "proposee");
  assert.equal(wrong.length, 1);
  assert.equal(wrong[0].data.fromKg, 60, "la hausse proposée part de l'erreur");
  const back = E.removeSession(n, { clientId: "sophie", date: D(5), logId: logsOn(n, D(5))[0].id }, T(D(6), 9));
  const open = back.decisions.filter(d => d.kind === "hausse_charge" && d.data.itemId === it.itemId);
  assert.deepEqual(open.map(d => [d.id, d.status, d.data.fromKg, d.data.toKg]), [[raise?.id, "proposee", raise?.data.fromKg, raise?.data.toKg]]);
  // Une réponse déjà donnée par le coach ne se redemande pas.
  const no = E.refuseDecision(w, { decisionId: raise?.id }, T(D(1), 9)), m = log(no, D(5), { sets: [{ itemId: it.itemId, reps: 12, kg: 60 }] });
  const kept = E.removeSession(m, { clientId: "sophie", date: D(5), logId: logsOn(m, D(5))[0].id }, T(D(6), 9));
  assert.deepEqual(kept.decisions.filter(d => d.data && d.data.itemId === it.itemId).map(d => d.status), ["refusee"]);
});

test("C17 retirer : la carte d'absence de ce jour revient, sauf si l'absence est décomptée", () => {
  const w = E.syncWorld(sophie({}, { formula: "forfait", price: 450, sessionsTotal: 10, sessionsUsed: 0 }), T(D(3), 9)), card = `c-act-abs-sophie-${D(2)}`;
  assert.ok(cards(w, D(3)).some(c => c.id === card));
  const n = E.cardDone(log(w, D(2), {}, T(D(3), 9)), { cardId: card }, T(D(3), 9, 1));
  const back = E.removeSession(n, { clientId: "sophie", date: D(2), logId: logsOn(n, D(2))[0].id }, T(D(3), 10));
  assert.ok(n.cards[card] && !back.cards[card] && cards(back, D(3)).some(c => c.id === card), "le coach choisit de nouveau");
  const counted = { ...n, clients: n.clients.map(c => ({ ...c, billing: { ...c.billing, absences: [D(2)] } })) };
  const still = E.removeSession(counted, { clientId: "sophie", date: D(2), logId: logsOn(n, D(2))[0].id }, T(D(3), 10));
  assert.ok(still.cards[card], "déjà décomptée : elle reste réglée");
});

/* ================= Séance corrigée ================= */

test("C17 corriger : une charge, une série en trop, une série en plus ; records et hausses suivent", () => {
  let w = E.setCoachRules(sophie(), { rules: { autoProgression: false } }, T(MON, 9));
  const it = mainItem(w);
  for (const k of [D(0), D(2)]) w = log(w, k, { sets: [1, 2, 3].map(() => ({ itemId: it.itemId, reps: 10, kg: 20 })) });
  w = log(w, D(4), { sets: [1, 2, 3].map(() => ({ itemId: it.itemId, reps: 12, kg: 200 })) }); // 200 au lieu de 20
  const l0 = logsOn(w, D(4))[0], a = { clientId: "sophie", date: D(4), logId: l0.id }, t = T(D(5), 9);
  assert.ok(l0.sets[0].pr);
  const sets = (/** @type {any[]} */ list) => list.map(([set, reps, kg]) => ({ itemId: it.itemId, ...(set ? { set } : {}), reps, kg }));
  const n = E.fixSession(w, { ...a, sets: sets([[1, 12, 20], [2, 12, 20], [3, 11, 20]]), rpe: 8 }, t), l1 = logsOn(n, D(4))[0];
  assert.deepEqual(l1.sets.map(s => [s.set, s.reps, s.kg, s.at]), l0.sets.map((s, i) => [i + 1, i === 2 ? 11 : 12, 20, s.at]), "mêmes séries, mêmes heures, bons chiffres");
  assert.equal(l1.rpe, 8);
  assert.equal(l1.sets[0].exerciseId, it.exerciseId);
  assert.deepEqual(l1.sets.map(s => !!s.pr), [true, false, false], "12 répétitions à 20 kg : un vrai record, le bon");
  assert.ok(!n.decisions.some(d => d.data && d.data.fromKg === 200), "plus aucune hausse à partir de 200 kg");
  assert.equal(S(n).billing, S(w).billing, "l'argent ne bouge pas");
  const less = logsOn(E.fixSession(w, { ...a, sets: sets([[1, 12, 200], [3, 12, 200]]) }, t), D(4))[0];
  assert.deepEqual(less.sets.map(s => s.set), [1, 2], "la deuxième retirée, les suivantes renumérotées");
  const more = logsOn(E.fixSession(w, { ...a, sets: sets([[1, 12, 200], [2, 12, 200], [3, 12, 200], [0, 6, 200]]) }, t), D(4))[0];
  assert.deepEqual([more.sets.length, more.sets[3].reps, more.sets[3].at > more.sets[2].at], [4, 6, true]);
  for (const bad of [[], sets([[9, 10, 20]]), sets([[1, 10, 20], [1, 10, 20]]), sets([[1, 10, 9000]]), [{ itemId: "autre", reps: 3 }], [{ itemId: it.itemId, set: 1 }]]) {
    assert.equal(E.fixSession(w, { ...a, sets: bad }, t), w, JSON.stringify(bad));
  }
  assert.equal(E.fixSession(w, { ...a, sets: sets([[1, 12, 200], [2, 12, 200], [3, 12, 200]]) }, t), w, "rien ne change : même monde");
  assert.equal(E.fixSession(w, { ...a, rpe: 12 }, t), w);
});

/* ================= Séance oubliée ================= */

test("C17 séance oubliée : le fil dit de quel jour, et ce qui a suivi la prend en compte", () => {
  let w = E.setCoachRules(sophie({ format: "hybride", coachDays: [3] }), { rules: { autoProgression: false } }, T(MON, 9));
  const it = mainItem(w);
  w = train(train(w, D(0), { kg: 20, sessionId: it.sid }), D(1), { kg: 20, sessionId: it.sid });
  w = train(w, D(4), { kg: 22, reps: 12, sessionId: it.sid });
  assert.ok(logsOn(w, D(4))[0].sets[0].pr);
  const raise = w.decisions.find(d => d.status === "proposee" && d.data.itemId === it.itemId);
  assert.ok(raise);
  // Mercredi, elles ont travaillé à 24 kg ensemble : noté le dimanche.
  const n = log(w, D(2), { sets: [1, 2].map(() => ({ itemId: it.itemId, reps: 8, kg: 24 })) }, T(D(6), 9));
  assert.equal(said(n).slice(-1)[0], "Séance en présentiel du mercredi 4 novembre notée par Léa : Séance A.");
  assert.ok(logsOn(n, D(2))[0].sets[0].pr, "le record est celui du mercredi");
  assert.ok(!logsOn(n, D(4))[0].sets.some(s => s.pr), "22 kg le vendredi n'en est plus un");
  const open = n.decisions.filter(d => d.status === "proposee" && d.data.itemId === it.itemId);
  assert.deepEqual(open.map(d => d.data.logId), [logsOn(n, D(4))[0].id], "la hausse ouverte reste celle de la dernière séance");
  assert.equal(E.logSessionForClient(n, { clientId: "sophie", date: D(2) }, T(D(6), 9)), n, "une séance par jour");
  assert.equal(said(log(w, D(6), {}, T(D(6), 19))).slice(-1)[0], "Séance en présentiel notée par Léa : Séance A.", "aujourd'hui : comme avant");
});

test("C17 séance oubliée : ce que l'app avait annoncé pour ce jour-là n'est plus vrai, donc plus dit", () => {
  let w = train(sophie({ format: "distance" }), D(0));
  w = E.syncWorld(w, T(D(3), 9)); // mercredi pas fait : « Séance B décalée à vendredi »
  assert.ok(w.decisions.some(d => d.kind === "seance_decalee" && d.data.date === D(2)));
  const n = E.syncWorld(log(w, D(2), { sessionId: undefined, sets: undefined }, T(D(3), 10)), T(D(3), 11));
  assert.ok(!n.decisions.some(d => d.kind === "seance_decalee" && d.data.date === D(2)));
  assert.equal(logsOn(n, D(2))[0].sessionId, dayOf(w, D(2), D(3)).sessionId, "sans choix : la séance prévue ce jour-là");
});

test("C17 séance oubliée d'avant le cycle en cours : elle se note avec le programme de ce jour-là", async () => {
  const { loggableDays } = await import("../../src/views/coach/client-today.js");
  const { planOn } = await import("../../src/views/coach/client-sessions.js");
  let w = log(sophie(), D(0));
  const old = E.programFor(w, "sophie"), t = T(D(7), 9);
  w = E.assignProgram(w, { templateId: "tpl-haut-bas", clientIds: ["sophie"] }, t);
  assert.notEqual(E.programFor(w, "sophie")?.id, old?.id);
  assert.equal(E.programOn(w, "sophie", D(4))?.id, old?.id, "vendredi : l'ancien programme");
  assert.equal(E.programOn(w, "sophie", D(7))?.id, E.programFor(w, "sophie")?.id);
  const it = mainItem({ ...w, clients: w.clients.map(c => ({ ...c, programId: /** @type {any} */ (old).id })) });
  assert.ok(planOn(w, "sophie", D(4), t, it.sid)?.items.some(x => x.itemId === it.itemId), "ses exercices d'alors");
  const n = E.logSessionForClient(w, { clientId: "sophie", date: D(4), sessionId: it.sid, sets: [{ itemId: it.itemId, reps: 10, kg: 20 }] }, t);
  assert.equal(logsOn(n, D(4))[0].sessionId, it.sid);
  assert.equal(E.logSessionForClient(w, { clientId: "sophie", date: D(7), sessionId: it.sid }, t), w, "aujourd'hui : seulement le programme en cours");
  // Jours proposés : aujourd'hui et deux semaines, jamais avant l'arrivée ; le jour d'une carte plus ancienne s'ajoute.
  const days = loggableDays(w, S(w), t);
  assert.deepEqual([days[0].date, days[days.length - 1].date, days.length], [D(7), D(0), 8]);
  assert.deepEqual(days.map(d => d.logs.length), [0, 0, 0, 0, 0, 0, 0, 1]);
  const late = loggableDays(w, S(w), T(D(40), 9), D(12));
  assert.deepEqual([late.length, late[15].date], [16, D(12)]);
});

test("C17 passage à distance : la feuille s'ouvre sur la dernière séance avec le coach restée sans rien de noté", async () => {
  const { lastUnnoted } = await import("../../src/views/coach/client-today.js");
  let w = log(sophie(), D(0)); // mercredi et vendredi : rien de noté
  w = E.updateClient(E.syncWorld(w, T(D(7), 9)), { clientId: "sophie", patch: { format: "distance" } }, T(D(7), 9));
  const last = (/** @type {string} */ k, x = w) => lastUnnoted(x, S(x), T(k, 10));
  assert.equal(last(D(7)), D(4));
  assert.equal(last(D(8)), D(4), "le lundi à distance pas fait n'est pas une séance avec le coach");
  assert.equal(last(D(7), E.logSessionForClient(w, { clientId: "sophie", date: D(4) }, T(D(7), 10))), D(2), "notée : celle d'avant");
  assert.equal(last(D(20)), "", "plus de deux semaines après : plus rien à proposer");
});

/* ================= C16 : promesse de réponse ================= */

test("C16 : le délai annoncé, compté depuis l'envoi, ne glisse pas", () => {
  const coach = (/** @type {string|undefined} */ replyDelay) => /** @type {any} */ ({ ...demoCoach(), replyDelay });
  const FRI = D(4), say = (/** @type {string|undefined} */ d, /** @type {number} */ at, /** @type {number} */ now) => E.replyPromise(coach(d), at, now, TZ);
  assert.deepEqual(say("sous 24 h", T(MON, 10), T(MON, 10)), { text: "d'ici demain", by: D(1), late: false });
  assert.equal(say("sous 24 h", T(MON, 10), T(D(1), 9)).text, "d'ici ce soir");
  assert.equal(say("sous 24 h", T(MON, 10), T(D(2), 9)).late, true, "elle ne repart pas pour un jour de plus");
  assert.equal(say("sous 24 h en semaine", T(FRI, 18), T(FRI, 18)).text, "d'ici lundi", "le week-end ne compte pas");
  assert.equal(say("sous 48 h", T(MON, 10), T(MON, 11)).text, "d'ici mercredi");
  assert.equal(say("dans la journée", T(MON, 10), T(MON, 11)).text, "d'ici ce soir");
  assert.equal(say("Sous 10 jours", T(MON, 10), T(MON, 11)).text, "d'ici le jeudi 12 novembre");
  assert.deepEqual(say("Au retour, le 4 janvier", T(MON, 10), T(D(9), 9)), { text: "au retour, le 4 janvier", by: null, late: false }, "tel quel, comme dans le fil");
  assert.equal(say(undefined, T(MON, 10), T(D(9), 9)).text, "dès que possible");
  assert.equal(E.replyWords(coach("  Sous 24 h ")), "sous 24 h");
});

test("C16 : ce que l'élève lit sous son bilan envoyé, puis validé, archivé ou renvoyé", () => {
  let w = sophie({ format: "distance" });
  w = E.setCoach(w, { replyDelay: "sous 24 h" }, T(MON, 9));
  const answers = { energy: 3, hunger: 3, stress: 3, sleep: 3 }, t = T(D(7), 9);
  w = E.submitCheckin(E.syncWorld(w, t), { clientId: "sophie", answers }, t);
  const chk = (/** @type {World} */ x) => x.checkins[x.checkins.length - 1];
  const line = (/** @type {World} */ x, /** @type {number} */ now) => sentLine(/** @type {any} */ (x.coach), chk(x), now, TZ, E.todayOf(S(x), now));
  assert.deepEqual(line(w, t), { text: "Léa te répond d'ici demain.", when: "Envoyé aujourd'hui à 9 h 00 · répond sous 24 h", waiting: true, write: false });
  // Réponses modifiées le lendemain : la promesse reste celle du premier envoi.
  const edited = E.submitCheckin(w, { clientId: "sophie", answers: { ...answers, energy: 5 } }, T(D(8), 8));
  assert.equal(chk(edited).submittedAt, t);
  assert.equal(line(edited, T(D(8), 8)).text, "Léa te répond d'ici ce soir.");
  const late = line(edited, T(D(9), 8));
  assert.ok(late.write && /n'a pas encore pu te répondre/.test(late.text));
  // Archivé sans réponse : ni lu, ni validé, et aucune minute gagnée.
  const at = T(D(9), 9), put = E.archiveCheckins(w, { checkinIds: [chk(w).id, "inconnu"] }, at);
  assert.deepEqual([chk(put).status, chk(put).archivedAt, chk(put).validatedAt], ["archive", at, undefined]);
  assert.doesNotMatch(JSON.stringify(line(put, at)), /valid|\blu\b|d'ici/i);
  assert.equal(E.autopilot(put, at - 1000, at + 1000).breakdown.some(x => x.kind === "bilan_prepare"), false);
  assert.equal(E.autopilot(E.validateCheckin(w, { checkinId: chk(w).id }, at), at - 1000, at + 1000).breakdown.some(x => x.kind === "bilan_prepare"), true);
  assert.ok(!E.queue(put, at, { all: true }).some(c => c.type === "bilan"), "il quitte la file");
  assert.equal(E.archiveCheckins(put, { checkinIds: [chk(w).id] }, at), put);
  assert.equal(E.validateCheckin(put, { checkinId: chk(w).id }, at), put);
  assert.notEqual(demoPrint(put), demoPrint(w), "un bilan archivé est un changement");
  assert.equal(E.syncWorld(put, at).checkins.filter(k => k.id === chk(w).id).length, 1, "il ne se refait pas");
  // L'élève le complète : il redevient à valider, avec l'heure de ce nouvel envoi.
  const again = E.submitCheckin(put, { clientId: "sophie", answers }, T(D(9), 12));
  assert.deepEqual([chk(again).status, chk(again).submittedAt, "archivedAt" in chk(again)], ["a_valider", T(D(9), 12), false]);
});

/* ================= P2 ================= */

test("P2 cycle suivant : « commence aujourd'hui » le bon jour, sinon la date où il a commencé", () => {
  const w = E.assignProgram(sophie({ format: "distance" }), { templateId: "tpl-haut-bas", clientIds: ["sophie"], start: D(14) }, T(D(3), 9));
  const name = w.programs.find(p => p.id === S(w).nextProgram?.programId)?.name;
  assert.ok(name);
  assert.equal(said(E.syncWorld(w, T(D(14), 9))).slice(-1)[0], `${name} commence aujourd'hui.`);
  assert.equal(said(E.syncWorld(w, T(D(17), 9))).slice(-1)[0], `${name} a commencé le lundi 16 novembre.`);
});

test("P2 « Content de te revoir » : un vrai retour, jamais le simple week-end de quelqu'un qui n'a rien manqué", () => {
  const back = (/** @type {World} */ w, /** @type {string} */ k) => realReturn(w, S(w), /** @type {any} */ (E.agendaFor(w, "sophie", T(k, 9))), k, awayDays(w, S(w), k));
  let w = sophie({ format: "distance" });
  for (const k of [D(0), D(2), D(4)]) w = train(w, k);
  assert.equal(awayDays(w, S(w), D(7)), 2);
  assert.equal(back(w, D(7)), false, "toutes ses séances faites : lundi comme un autre");
  assert.equal(back(w, D(10)), true, "lundi et mercredi pas faits");
  assert.equal(back(sophie({ format: "distance" }), D(3)), true, "rien de commencé : l'accueil rassure toujours");
  const paused = E.setClientStatus(E.setClientStatus(w, { clientId: "sophie", status: "en_pause" }, T(D(5), 9)), { clientId: "sophie", status: "actif" }, T(D(12), 9));
  assert.equal(back(paused, D(12)), true, "après une pause");
  // Rythme libre : la semaine compte, pas les jours.
  const p = E.programFor(sophie(), "sophie");
  const free = (/** @type {string[]} */ ks) => ks.reduce((x, k) => train(x, k), E.updateProgram(sophie({ format: "distance" }), { program: { ...p, schedule: { mode: "souple", perWeek: 3 } } }, T(MON, 9, 1)));
  assert.equal(back(free([D(0), D(2), D(4)]), D(7)), false, "semaine pleine");
  assert.equal(back(free([D(0)]), D(3)), false, "il reste de la place cette semaine");
  assert.equal(back(free([D(0)]), D(8)), true, "la semaine d'avant n'a pas eu ses séances");
});

/* ================= Ce que disent les feuilles du coach ================= */

const V = await import("../../src/views/coach/client-edit.js");
const Q = await import("../../src/views/coach/client-sessions.js");
const M = await import("../../src/views/coach/money-words.js");
const R = await import("../../src/views/coach/sets-rows.js");
/** @param {string} s */
const sp = s => s.replace(/[\u00a0\u202f]/g, " ");

test("feuille « Modifier la fiche » : rien à enregistrer tant que rien ne change ; seulement ce qui change ensuite", () => {
  const c = S(sophie()), f = V.ficheForm(c);
  assert.equal(V.fichePatch(c, f), null);
  assert.deepEqual(V.fichePatch(c, { ...f, first: " Anna ", last: "" }), { firstName: "Anna", lastName: "" });
  assert.deepEqual(V.fichePatch(c, { ...f, format: "hybride", days: [2, 6] }), { format: "hybride", coachDays: [2, 6] });
  assert.deepEqual(V.fichePatch(c, { ...f, type: "force", phrase: "" }), { goal: { type: "force", label: "Force", targetKg: null } }, "sans phrase : le nom de l'objectif");
  assert.deepEqual(Object.values(V.ficheErrors(c, f)).filter(Boolean), []);
  assert.match(V.ficheErrors(c, { ...f, first: " " }).first, /prénom/);
  assert.match(V.ficheErrors(c, { ...f, format: "hybride" }).days, /au moins un jour/);
  assert.equal(V.ficheErrors({ ...c, format: "hybride" }, { ...f, format: "hybride" }).days, "", "déjà hybride sans jours : rien ne bloque une autre correction");
  assert.match(V.ficheErrors({ ...c, heightCm: 170 }, { ...f, cm: "170", kg: 45 }).kg, /^53,5 kg au moins/);
  assert.doesNotMatch(V.ficheErrors({ ...c, heightCm: 170, consent: { ...c.consent, corps: false } }, { ...f, cm: "170", kg: 45 }).kg, /\d/, "poids pas partagé : aucun chiffre tiré de sa taille");
  const prov = { ...c, firstName: "Nouvel élève", provisionalName: true };
  assert.equal(V.ficheForm(prov).first, "");
  assert.equal(V.ficheErrors(prov, V.ficheForm(prov)).first, "");
});

test("feuille « Modifier la fiche » : ce qu'elle annonce est ce qui se passe (cible, proposition, fil, programme)", () => {
  let w = sophie({ format: "distance", nutrition: "macros", heightCm: 170, birthYear: 1990, goal: { type: "perte_de_poids", label: "Perdre 5 kg" } });
  const now = T(D(8), 9);
  w = E.logWeight(w, { clientId: "sophie", kg: 70 }, now);
  const say = (/** @type {any} */ patch, x = w) => V.ficheEffects(x, S(x), patch, now, false).map(e => sp(e.text));
  const kcal = (/** @type {World} */ x) => E.nutritionFor(x, "sophie", now)?.target?.kcal;
  const goal = { type: "prise_de_muscle", label: "Prendre du muscle", targetKg: null }, n = V.saveFiche(w, S(w), { goal }, now);
  assert.ok((kcal(n) || 0) > (kcal(w) || 0));
  const num = (/** @type {number|undefined} */ v) => String(v).replace(/(\d)(\d{3})$/, "$1 $2");
  assert.ok(say({ goal }).some(t => t === `Sa cible du jour, calculée d'après l'objectif, passe de ${num(kcal(w))} à ${num(kcal(n))} kcal.`), say({ goal }).join(" | "));
  const fixed = E.updateClient(w, { clientId: "sophie", targets: { kcal: 2000, protein: 110 } }, now);
  assert.ok(say({ goal }, fixed).includes("Son programme, ses charges et sa cible de 2 000 kcal ne bougent pas."));
  assert.deepEqual(say({ lastName: "Autre" }), [], "un nom de famille : rien à annoncer");
  assert.ok(say({ firstName: "Anna" }).every(t => !/votre fil|vos messages/.test(t)), "un prénom corrigé n'écrit rien dans les messages");
  assert.ok(say({ level: "expert" }).includes("Sophie lira ce changement dans vos messages."));
  assert.equal(said(V.saveFiche(w, S(w), { level: "expert" }, now)).slice(-1)[0], "Léa a mis à jour ton suivi : ton app passe au niveau Expert (plus de détails).");
});

test("fiche corrigée plusieurs fois à la suite : un seul mot dans le fil ; revenue au départ, plus rien", () => {
  const w = sophie({ format: "distance" }), t = T(D(8), 9), save = (/** @type {World} */ x, /** @type {any} */ p, m = 0) => V.saveFiche(x, S(x), p, t + m * 60000);
  const a = save(w, { format: "hybride", coachDays: [3, 6] });
  assert.equal(said(a).slice(-1)[0], "Léa a mis à jour ton suivi : tes séances du mercredi et du samedi se font avec Léa, les autres de ton côté.");
  const b = save(a, { format: "presentiel", level: "essentiel" }, 5);
  assert.equal(said(b).length, said(w).length + 1);
  assert.equal(said(b).slice(-1)[0], "Léa a mis à jour ton suivi : tes séances se font maintenant en présentiel, avec Léa ; ton app passe au niveau Essentiel (plus simple).");
  assert.deepEqual(save(b, { format: "distance", level: "complet" }, 6).messages, w.messages);
  assert.equal(said(save(a, { format: "distance" }, 45)).length, said(w).length + 2, "plus tard : un nouveau mot");
  assert.equal(save(w, { goal: { type: "remise_en_forme", label: S(w).goal.label, targetKg: 60 } }).messages.length, w.messages.length, "un poids visé ne s'annonce pas dans le fil");
});

test("invitation pas encore ouverte : le mot de bienvenue suit le prénom corrigé, et la feuille dit de renvoyer le lien", () => {
  const t = T(MON, 9), base = E.addClient(blank(t), { firstName: "Sohpie", level: "essentiel", timezone: TZ, id: "sophie", templateId: "tpl-fullbody-debutant" }, t);
  const welcome = (/** @type {string} */ text) => ({ ...base, clients: base.clients.map(c => ({ ...c, invite: { ...c.invite, welcome: text } })) });
  const fix = (/** @type {any} */ w) => S(V.saveFiche(w, S(w), { firstName: "Sophie" }, t)).invite?.welcome;
  assert.equal(fix(welcome("Salut Sohpie, hâte de commencer !")), "Salut Sophie, hâte de commencer !");
  assert.ok(V.ficheEffects(base, S(base), { firstName: "Sophie" }, t, true).some(e => /renvoie-le/.test(e.text)));
  assert.equal(said(V.saveFiche(base, S(base), { level: "complet" }, t)).length, said(base).length, "pas encore là : aucun mot dans le fil");
});

test("séance : ce que la feuille annonce (coût, remboursement) est ce que la commande fait", () => {
  const f = sophie({}, { formula: "forfait", price: 450, sessionsTotal: 3, sessionsUsed: 3 }), t = T(D(2), 19);
  assert.equal(M.logCostText(S(f), D(2)), "1 séance décomptée du forfait (4 sur 3 après celle-ci) : 1 séance au-delà, à régler.");
  const n = log(f, D(2), {}, t), l = logsOn(n, D(2))[0];
  assert.deepEqual(M.sessionMoneyText(S(n), l, D(2)), { text: "Elle est décomptée du forfait (4 sur 3).", act: "" });
  assert.equal(Q.refundLine(n, "sophie", D(2), l, t), "Elle est rendue au forfait : 3 séances décomptées sur 3.");
  const s = sophie({}, { formula: "seance", price: 45 }), m = log(s, D(2), {}, t), k = logsOn(m, D(2))[0];
  assert.equal(sp(M.logCostText(S(s), D(2))), "Un paiement de 45 € est créé (séance à l'unité).");
  assert.equal(sp(Q.refundLine(m, "sophie", D(2), k, t)), "Son paiement de 45 € en attente est retiré.");
  const paid = E.markPaid(m, { clientId: "sophie", paymentId: S(m).billing.payments[0].id }, t);
  assert.match(sp(Q.refundLine(paid, "sophie", D(2), k, t)), /^Les 45 € déjà encaissés restent notés/);
  assert.equal(M.logCostText(S(sophie()), D(2)), "", "abonnement : rien à dire");
  assert.deepEqual([0, 1, 6, 8].map(i => Q.dayWords(D(8 - i), D(8))), ["aujourd'hui", "hier", "mercredi dernier", "le lundi 2 novembre"]);
});

test("séries : une ligne lisible, un chiffre étonnant demandé une fois, ce que la commande reçoit", () => {
  const d = (/** @type {number|null} */ reps, /** @type {number|null} */ kg = null, /** @type {any} */ more = {}) => ({ reps, kg, sec: null, m: null, ...more });
  assert.equal(sp(R.setsSummary([d(8, 60), d(8, 60), d(8, 60)])), "3 × 8 · 60 kg");
  assert.equal(sp(R.setsSummary([d(8, 60), d(8, 60), d(6, 62.5)])), "8, 8, 6 · 60 à 62,5 kg");
  assert.equal(sp(R.setsSummary([d(null, null, { sec: 40 }), d(null, null, { sec: 40 })])), "2 × 40 s");
  const items = [{ itemId: "a", name: "Squat", exerciseId: "squat_goblet", ref: { reps: 8, kg: 20 } }, { itemId: "b", name: "Gainage" }];
  const rows = { a: { on: true, sets: [{ ...d(8, 200), set: 1 }, d(8, 0)] }, b: { on: false, sets: [d(1)] } };
  assert.deepEqual(R.setsOfRows(items, rows), [{ itemId: "a", set: 1, reps: 8, kg: 200 }, { itemId: "a", reps: 8 }], "décochée : pas notée ; sans charge : pas de zéro");
  const odd = R.oddRow(items, rows);
  assert.match(sp(odd?.title || ""), /^Squat : .*200 kg/);
  assert.equal(R.oddRow(items, rows, new Set([/** @type {any} */ (odd).key])), null, "confirmé : plus redemandé");
});
