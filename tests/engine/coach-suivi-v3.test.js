// @ts-check
// Lot coach-suivi (v3) : ce que voient le coach et l'élève dit la même chose, calculé au même endroit.
// - NC-05 : nouvelle élève arrivée un jour de repos : même objectif de semaine des deux côtés (`weekGoal`), et la fiche
//   dit « Première séance prévue demain (Séance C), possible dès aujourd'hui », jamais « Prévu aujourd'hui ».
// - NC-07 : pause du suivi : carte de l'élève claire (qui, jusqu'à quand, rien ne compte comme manqué), un mot dans le
//   fil à la pause, à la date changée, à la reprise ; après la reprise, les jours de pause restent neutres.
// - NC-08 : argent pendant une pause : échéance suspendue (pas demandée), dite dans la feuille de pause et dans
//   Activité ; « vs nov. » compare au vrai nombre d'élèves actifs en novembre.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { tsAt } from "../../src/lib/dates.js";
import { simulate } from "../../src/demo/simulate.js";
import { weekCount as studentWeekCount } from "../../src/views/student/sessions.js";
import { activityOf, heldText, pauseMoneyText, activeOn, pastPauseDues } from "../../src/views/coach/activity-data.js";
import { pauseSheetText } from "../../src/views/coach/client-status.js";
import { dayStatus } from "../../src/views/coach/client-today.js";

const TZ = "Europe/Paris";
/** @param {string} k @param {number} h @param {number} [m] */
const T = (k, h, m = 0) => tsAt(k, h, m, TZ);
const T0 = T("2026-12-21", 9, 30);
/** Espaces insécables → espaces (comparaisons de texte). @param {unknown} s */
const sp = s => String(s).replace(/[\u00a0\u202f]/g, " ");

/** Démo du lundi 21 déc. @returns {import("../../src/lib/types.js").World} */
const demo = () => simulate({ seed: 7, now: T0 });

/** Nadia, invitée le 21 déc., arrive le jeudi 24 déc. (jour de repos : lundi, mercredi, vendredi). */
function nadia() {
  let w = E.addClient(demo(), { firstName: "Nadia", level: "essentiel", timezone: TZ, id: "nadia", templateId: "tpl-fullbody-debutant", goal: "remise_en_forme" }, T0);
  const c = E.clientOf(w, "nadia");
  assert.ok(c && c.invite);
  w = E.acceptInvite(w, { code: c.invite.code }, T("2026-12-24", 7, 10));
  return w;
}

/** Messages du fil d'un élève. @param {import("../../src/lib/types.js").World} w @param {string} id */
const thread = (w, id) => (w.messages || []).filter(m => m && m.clientId === id);

/* ================= NC-05 ================= */

test("NC-05 : arrivée un jour de repos : même objectif de semaine pour la fiche et pour l'élève, calculé au même endroit", () => {
  const w = nadia();
  const t = T("2026-12-24", 7, 30);
  const ag = E.agendaFor(w, "nadia", t);
  assert.ok(ag && ag.today.first && ag.next, "la première séance est proposée dès aujourd'hui");
  const goal = E.weekGoal(w, "nadia", t);
  assert.deepEqual({ text: goal.text, of: goal.of, done: goal.done, possible: goal.possible }, { text: "0 séance sur 2 possibles", of: 2, done: 0, possible: true });
  // Élève (Séances) : le même compteur.
  const done = E.sessionsCounted(E.daysOf(w, "nadia"), ag.week[0].date, ag.week[6].date, ag.date);
  assert.equal(studentWeekCount(ag.week, done, true).text, goal.text);
  // Coach (fiche, liste) : le même, jamais « 0 séance sur 3 ».
  const st = E.clientState(w, "nadia", t);
  assert.match(st.detail, /0 séance sur 2 possibles/);
  assert.doesNotMatch(st.detail, /sur 3/);
  // Ce que la fiche dit d'aujourd'hui : ce que voit l'élève (« prévue demain, tu peux aussi la faire maintenant »).
  assert.equal(E.todayTitle(ag.today, ag.date, ag.next), `Première séance prévue demain (${ag.next.name}), possible dès aujourd'hui`);
  assert.equal(ag.next.date, "2026-12-25");
  assert.equal(ag.next.name, "Séance A", "arriver un jeudi ne fait pas commencer par la dernière séance");
  const plan = E.todayFor(w, "nadia", t);
  assert.ok(plan);
  assert.equal(E.todayTitle(plan.agenda.today, plan.date, plan.agenda.next), "Première séance prévue demain (Séance A), possible dès aujourd'hui");
});

test("NC-05 : la première séance faite le jour d'arrivée compte, l'objectif ne bouge pas : « 1 séance sur 2 » des deux côtés", () => {
  let w = nadia();
  const day = "2026-12-24";
  w = E.startSession(w, { clientId: "nadia" }, T(day, 18));
  const it = E.todayFor(w, "nadia", T(day, 18, 1))?.items.find(i => i.sets.length);
  assert.ok(it);
  w = E.logSet(w, { clientId: "nadia", itemId: it.itemId, reps: 10, kg: it.sets[0].kg }, T(day, 18, 5));
  w = E.finishSession(w, { clientId: "nadia", rpe: 6 }, T(day, 18, 30));
  const t = T(day, 20);
  const goal = E.weekGoal(w, "nadia", t);
  assert.equal(goal.text, "1 séance sur 2");
  assert.match(E.clientState(w, "nadia", t).detail, /1 séance sur 2/);
  const ag = E.agendaFor(w, "nadia", t);
  assert.ok(ag);
  const done = E.sessionsCounted(E.daysOf(w, "nadia"), ag.week[0].date, ag.week[6].date, ag.date);
  assert.equal(studentWeekCount(ag.week, done, !!(ag.today.first && ag.next)).text, "1 séance sur 2");
});

test("NC-05 : un jour passé avant la toute première séance n'est pas « Manquée » sur la fiche (l'élève y voit « Repos »)", () => {
  assert.deepEqual(dayStatus({ date: "2026-12-23", kind: "seance", status: "manquee", before: true }), { word: "Avant la 1re séance", icon: "circle-dot", tone: "neutral" });
  assert.equal(dayStatus({ date: "2026-12-23", kind: "seance", status: "manquee" }).word, "Manquée");
  assert.equal(dayStatus({ date: "2026-12-23", kind: "repos", status: "repos", paused: true }).word, "En pause");
});

/* ================= NC-07 ================= */

test("NC-07 : pause avec date : un mot dans le fil, carte de l'élève claire (qui, jusqu'à quand, rien de manqué)", () => {
  const w0 = demo();
  const n0 = thread(w0, "julie").length;
  const w = E.setClientStatus(w0, { clientId: "julie", status: "en_pause", until: "2027-01-04" }, T0);
  const th = thread(w, "julie");
  assert.equal(th.length, n0 + 1);
  const m = th[th.length - 1];
  assert.equal(m.from, "app");
  assert.equal(m.kind, "evenement");
  assert.equal(m.text, "Léa a mis le suivi en pause. Reprise prévue le lundi 4 janvier.");
  const why = E.agendaFor(w, "julie", T0)?.today.why || "";
  assert.equal(why, "Léa a mis ton suivi en pause. Reprise prévue le lundi 4 janvier : d'ici là, rien n'est prévu et rien ne compte comme manqué. Ton programme reprendra là où tu l'as laissé.");
  assert.doesNotMatch(why, /Suivi en pause/, "le titre de la carte n'est pas répété");
  // Le coach : la même date.
  assert.equal(E.clientState(w, "julie", T0).sentence, "Suivi en pause jusqu'au lundi 4 janvier : rien de prévu pour Julie.");
  // Sans coach (app seule) : pas de prénom inventé.
  assert.equal(E.pauseWhy("2027-01-04", "2026-12-21"), "Ton suivi est en pause. Reprise prévue le lundi 4 janvier : d'ici là, rien n'est prévu et rien ne compte comme manqué. Ton programme reprendra là où tu l'as laissé.");
});

test("NC-07 : pause sans date, date atteinte sans reprise : la carte le dit honnêtement", () => {
  let w = E.setClientStatus(demo(), { clientId: "julie", status: "en_pause" }, T0);
  assert.equal(thread(w, "julie").pop()?.text, "Léa a mis le suivi en pause, sans date de reprise pour l'instant.");
  assert.equal(E.agendaFor(w, "julie", T0)?.today.why, "Léa a mis ton suivi en pause, sans date de reprise pour l'instant. D'ici là, rien n'est prévu et rien ne compte comme manqué. Ton programme reprendra là où tu l'as laissé.");
  w = E.setClientStatus(demo(), { clientId: "julie", status: "en_pause", until: "2027-01-04" }, T0);
  const t = T("2027-01-04", 9);
  w = E.syncWorld(w, t);
  assert.equal(E.agendaFor(w, "julie", t)?.today.why, "Reprise prévue aujourd'hui : tes séances repartent dès que Léa reprend ton suivi. Rien ne compte comme manqué.");
  assert.equal(E.clientState(w, "julie", t).sentence, "Reprise prévue aujourd'hui, à confirmer : le suivi de Julie est encore en pause.");
});

test("NC-07 : date de reprise changée : juste après, le même mot est corrigé ; plus tard, un nouveau mot", () => {
  let w = E.setClientStatus(demo(), { clientId: "julie", status: "en_pause", until: "2027-01-04" }, T0);
  const n = thread(w, "julie").length;
  w = E.setClientStatus(w, { clientId: "julie", status: "en_pause", until: "2027-01-11" }, T0 + 5 * 60000);
  assert.equal(thread(w, "julie").length, n, "une hésitation n'envoie pas deux messages");
  assert.equal(thread(w, "julie").pop()?.text, "Léa a mis le suivi en pause. Reprise prévue le lundi 11 janvier.");
  w = E.setClientStatus(w, { clientId: "julie", status: "en_pause", until: "2027-01-18" }, T("2026-12-23", 10));
  assert.equal(thread(w, "julie").length, n + 1);
  assert.equal(thread(w, "julie").pop()?.text, "Léa a changé la date de reprise : lundi 18 janvier.");
  w = E.setClientStatus(w, { clientId: "julie", status: "en_pause" }, T("2026-12-24", 10));
  assert.equal(thread(w, "julie").pop()?.text, "Léa a retiré la date de reprise : le suivi reste en pause pour l'instant.");
  // Le premier jour de la pause ne bouge pas quand la date change.
  assert.equal(E.clientOf(w, "julie")?.pausedOn, "2026-12-21");
  // Une date changée puis corrigée dans la foulée : le même mot de date, corrigé (jamais un faux « a mis en pause »).
  w = E.setClientStatus(w, { clientId: "julie", status: "en_pause", until: "2027-01-25" }, T("2026-12-24", 10, 10));
  assert.equal(thread(w, "julie").pop()?.text, "Léa a changé la date de reprise : lundi 25 janvier.");
  // Reprise juste après une date changée : ce mot-là part, la reprise est dite, le début de la pause reste.
  const before = thread(w, "julie").length;
  w = E.setClientStatus(w, { clientId: "julie", status: "actif" }, T("2026-12-24", 10, 20));
  const t = thread(w, "julie");
  assert.equal(t.length, before);
  assert.match(String(t.pop()?.text), /^Léa a repris le suivi\. Prochaine séance : /);
  assert.ok(t.some(m => m.text === "Léa a mis le suivi en pause. Reprise prévue le lundi 11 janvier."));
  assert.ok(!t.some(m => /date de reprise : lundi 25 janvier/.test(m.text)));
});

test("NC-07 : pause puis reprise dans la foulée : aucun mot laissé, aucune période gardée", () => {
  const w0 = demo();
  const n0 = thread(w0, "julie").length;
  let w = E.setClientStatus(w0, { clientId: "julie", status: "en_pause", until: "2027-01-04" }, T0);
  w = E.setClientStatus(w, { clientId: "julie", status: "actif" }, T0 + 60000);
  assert.equal(thread(w, "julie").length, n0);
  const c = E.clientOf(w, "julie");
  assert.ok(c);
  assert.equal(c.status, "actif");
  assert.equal(c.pausedOn, undefined);
  assert.deepEqual(E.breaksOf(c), []);
});

test("NC-07 : reprise : un mot avec la séance qui vient ; les jours de pause restent neutres (rien de manqué, ni décalé, ni bilan, ni décrochage)", () => {
  let w = E.setClientStatus(demo(), { clientId: "julie", status: "en_pause", until: "2027-01-04" }, T0);
  for (const d of ["2026-12-28T10:00:00+01:00", "2027-01-04T08:00:00+01:00"]) w = E.syncWorld(w, Date.parse(d));
  // Pendant la pause déjà : rien de prévu ni de manqué sur ses jours (même règle que l'agenda).
  const jp = E.clientOf(w, "julie");
  assert.ok(jp);
  assert.deepEqual(E.plannedIn(jp, E.programFor(w, "julie"), E.daysOf(w, "julie"), "2026-12-21", "2026-12-27", "2026-12-28"), { planned: 0, missed: [] });
  const t = T("2027-01-04", 9, 30);
  w = E.setClientStatus(w, { clientId: "julie", status: "actif" }, t);
  const c = E.clientOf(w, "julie");
  assert.ok(c);
  assert.deepEqual(E.breaksOf(c), [{ from: "2026-12-21", to: "2027-01-04" }]);
  const ag = E.agendaFor(w, "julie", t);
  assert.ok(ag);
  const next = ag.today.kind === "seance" ? { date: ag.date, name: ag.today.name } : ag.next;
  assert.ok(next);
  assert.equal(thread(w, "julie").pop()?.text, `Léa a repris le suivi. Prochaine séance : ${next.name}, ${next.date === "2027-01-04" ? "lundi 4 janvier" : next.date}. On reprend en douceur : la première semaine est plus légère.`);
  const off = ag.days.filter(d => d.date >= "2026-12-21" && d.date < "2027-01-04");
  assert.equal(off.length, 14);
  for (const d of off) assert.ok(d.paused && d.status === "repos", `${d.date} : jour de pause neutre`);
  assert.equal(ag.events.filter(e => e.date >= "2026-12-21").length, 0, "aucune séance décalée ni sautée pendant la pause");
  assert.doesNotMatch(ag.today.why, /Pas faite/);
  // Pas de décrochage le jour de la reprise (le silence se compte depuis la reprise).
  assert.equal(E.queue(w, t).filter(k => k.clientId === "julie" && k.type === "decrochage").length, 0);
  assert.doesNotMatch(E.clientState(w, "julie", t).sentence, /rien noté/);
  // Pas de bilan pour une semaine entière en pause.
  assert.deepEqual((w.checkins || []).filter(k => k.clientId === "julie" && k.week >= "2026-12-21").map(k => k.week), []);
  // Séances prévues sur la période : la pause ne compte pas comme manquée.
  const p = E.plannedIn(c, E.programFor(w, "julie"), E.daysOf(w, "julie"), "2026-12-21", "2027-01-03", "2027-01-04");
  assert.deepEqual(p, { planned: 0, missed: [] });
});

test("NC-07 : silence après la reprise : compté depuis la reprise, et la carte le dit", () => {
  let w = E.setClientStatus(demo(), { clientId: "julie", status: "en_pause", until: "2027-01-04" }, T0);
  w = E.syncWorld(w, T("2027-01-04", 8));
  w = E.setClientStatus(w, { clientId: "julie", status: "actif" }, T("2027-01-04", 9));
  const t = T("2027-01-08", 20);
  w = E.syncWorld(w, t);
  // Rien de noté depuis la reprise du lundi, séance de mercredi pas faite : la carte compte depuis la reprise, pas depuis
  // la dernière saisie d'avant la pause (le 18 déc.), et le dit.
  const card = E.queue(w, t).find(k => k.clientId === "julie" && k.type === "decrochage");
  assert.ok(card);
  assert.equal(card.title, "Julie n'a rien noté depuis la reprise, il y a 4 jours");
  assert.match(sp(card.why), /^Dernière saisie le \d+ déc\., avant la pause ; suivi repris lundi\./);
});

/* ================= NC-08 ================= */

test("NC-08 : la pause suspend l'échéance du 28 déc. : Activité le dit, et les chiffres se recoupent avant, pendant, après", () => {
  const w0 = demo();
  const a0 = activityOf(w0, T0);
  assert.equal(a0.expected, 162000);
  assert.equal(a0.active, 18);
  assert.equal(a0.activePrev, 17);
  assert.deepEqual(a0.held, []);
  let w = E.setClientStatus(w0, { clientId: "julie", status: "en_pause", until: "2027-01-04" }, T0);
  const a1 = activityOf(w, T0);
  assert.deepEqual(a1.held.map(h => [h.client.id, h.date, h.amount]), [["julie", "2026-12-28", 15000]]);
  assert.equal(a1.expected + a1.held.reduce((n, h) => n + h.amount, 0), a0.expected, "l'attendu baisse exactement de l'échéance suspendue");
  assert.equal(sp(heldText(a1.held, a1.today)), "Julie est en pause jusqu'au 4 janv. : l'échéance du lun. 28 déc. (150 €) n'est pas demandée, elle ne compte pas dans l'attendu.");
  // Élèves actifs : Julie ne compte plus, et novembre se compare au vrai nombre d'actifs (Julie l'était).
  assert.equal(a1.active, 17);
  assert.equal(a1.paused, 1);
  assert.equal(a1.activePrev, 17);
  const row = a1.rows.find(r => r.client.id === "julie");
  assert.ok(row);
  assert.equal(row.held, "2026-12-28");
  assert.equal(row.asked, "2027-01-28");
  // Le 28 déc., rien n'est demandé ; l'échéance suivante est celle de janvier.
  w = E.syncWorld(w, T("2026-12-28", 10));
  let julie = E.clientOf(w, "julie");
  assert.ok(julie && julie.billing);
  assert.equal((julie.billing.payments || []).filter(p => p.date === "2026-12-28").length, 0);
  assert.equal(E.nextAskedDue(julie), "2027-01-28");
  // Reprise le 4 janv. : janvier attend son échéance du 28, comme pour tout élève actif.
  w = E.syncWorld(w, T("2027-01-04", 8));
  w = E.setClientStatus(w, { clientId: "julie", status: "actif" }, T("2027-01-04", 9));
  const a2 = activityOf(w, T("2027-01-04", 10));
  assert.equal(a2.active, 18);
  assert.equal(a2.paused, 0);
  assert.equal(a2.activePrev, 17, "au 4 déc., Julie était active, Nina pas encore arrivée");
  const r2 = a2.rows.find(r => r.client.id === "julie");
  assert.equal(r2?.nextDue, "2027-01-28");
  // Le mois de la pause, relu après la reprise : l'échéance suspendue reste dite.
  const dec = activityOf(w, T("2026-12-31", 10));
  assert.deepEqual(dec.held.map(h => h.date), ["2026-12-28"]);
  julie = E.clientOf(w, "julie");
  assert.ok(julie);
  assert.match(sp(heldText(dec.held, "2027-01-04")), /^Julie a repris après une pause : l'échéance du lun\. 28 déc\. \(150 €\) n'a pas été demandée/);
  // Sur la fiche, sous les paiements : le mois qui manque a sa raison.
  assert.deepEqual(pastPauseDues(julie, "2027-01-04").map(sp), ["Pause du lun. 21 déc., reprise le lun. 4 janv. : l'échéance du lun. 28 déc. n'a pas été demandée."]);
  assert.deepEqual(pastPauseDues(julie, "2027-08-01"), [], "six mois après, plus rien à dire");
});

test("NC-08 : reprise avant l'échéance : elle redevient attendue, puis demandée", () => {
  let w = E.setClientStatus(demo(), { clientId: "julie", status: "en_pause", until: "2027-01-04" }, T0);
  w = E.setClientStatus(w, { clientId: "julie", status: "actif" }, T("2026-12-23", 10));
  const a = activityOf(w, T("2026-12-23", 11));
  assert.equal(a.expected, 162000);
  assert.deepEqual(a.held, []);
  w = E.syncWorld(w, T("2026-12-28", 10));
  const julie = E.clientOf(w, "julie");
  assert.equal((julie?.billing?.payments || []).filter(p => p.date === "2026-12-28" && p.status === "en_attente").length, 1);
});

test("NC-08 : reprise prévue avant l'échéance : rien n'est suspendu, l'échéance reste attendue pendant la pause", () => {
  const w = E.setClientStatus(demo(), { clientId: "julie", status: "en_pause", until: "2026-12-26" }, T0);
  const a = activityOf(w, T0);
  assert.equal(a.expected, 162000);
  assert.deepEqual(a.held, []);
  const julie = E.clientOf(w, "julie");
  assert.ok(julie);
  assert.equal(sp(pauseMoneyText(julie, "2026-12-21")), "Aucune échéance ne tombe pendant la pause. Prochaine échéance : lun. 28 déc. (150 €).");
});

test("NC-08 : la feuille de pause dit ce qui arrive à l'argent, avec la règle du moteur", () => {
  const w = demo();
  const julie = E.clientOf(w, "julie");
  assert.ok(julie);
  const s = pauseSheetText(julie, "2027-01-04", "2026-12-21");
  assert.equal(s.plan, "Pendant la pause, rien n'est prévu pour Julie, rien ne compte comme manqué et l'app ne relance pas.");
  assert.equal(s.seen, "Julie voit la pause et la date de reprise dans son app, et un mot s'ajoute à vos messages.");
  assert.equal(sp(s.money), "Son abonnement est suspendu : l'échéance du lun. 28 déc. (150 €) ne sera pas demandée. Prochaine échéance demandée : jeu. 28 janv. (150 €).");
  assert.doesNotMatch(s.money, /restent dans Paiements/, "aucune promesse sur un paiement qui n'existe pas");
  assert.equal(sp(pauseSheetText(julie, null, "2026-12-21").money), "Son abonnement est suspendu : aucune échéance n'est demandée tant que le suivi est en pause, à commencer par celle du lun. 28 déc.");
  // Thomas a un paiement en attente (9 déc.) : il reste dû, et la feuille le dit.
  const thomas = E.clientOf(w, "thomas");
  assert.ok(thomas);
  assert.match(sp(pauseSheetText(thomas, "2027-01-04", "2026-12-21").money), /Aucune échéance ne tombe pendant la pause\. Prochaine échéance : sam\. 9 janv\. \(150 €\)\. Ses paiements déjà en attente \(150 €\) restent dus, dans Paiements\.$/);
  // Forfait : rien n'est décompté.
  const sophie = E.clientOf(w, "sophie");
  assert.ok(sophie);
  assert.match(pauseSheetText(sophie, "2027-01-04", "2026-12-21").money, /^Son forfait ne bouge pas : rien n'est prévu, donc aucune séance n'est décomptée\./);
  // Le programme attend l'élève (« Semaine 6 sur 10 » avant et à la reprise), sa fin recule d'autant : la feuille le dit.
  const prog = E.programProgress(w, "julie", T0);
  assert.ok(prog);
  assert.equal(`${prog.week}/${prog.weeks} ${prog.endsOn}`, "6/10 2027-01-19");
  assert.equal(sp(pauseSheetText(julie, "2027-01-04", "2026-12-21", prog).program), "Son programme attend : semaine 6 sur 10 à la reprise, fin le mar. 2 févr. au lieu du mar. 19 janv.");
  assert.equal(sp(pauseSheetText(julie, null, "2026-12-21", prog).program), "Son programme attend : semaine 6 sur 10 à la reprise, sa fin recule d'autant.");
  assert.equal(pauseSheetText(julie, "2027-01-04", "2026-12-21").program, "", "sans programme daté : rien à dire");
  // Retour après deux semaines ou plus sans séance : la feuille annonce la semaine allégée ; rien si la règle ne l'allège pas.
  assert.equal(sp(pauseSheetText(julie, "2027-01-18", "2026-12-21", prog, { days: 28 }).back), "À la reprise, la première semaine est allégée : une série de moins, charges −20 %. Elles remontent ensuite de séance en séance.");
  assert.match(pauseSheetText(julie, null, "2026-12-21", prog, { days: 14 }).back, /^Après deux semaines ou plus sans séance, sa première semaine sera allégée/);
  assert.equal(pauseSheetText(julie, "2027-01-04", "2026-12-21", prog, null).back, "");
  // Un mois sans abréviation (« mai ») : la phrase garde son point, sans jamais le doubler.
  assert.equal(sp(pauseSheetText(julie, "2027-05-24", "2027-05-10", { week: 8, weeks: 8, endsOn: "2027-05-14", daysLeft: 4, over: false }).program), "Son programme attend : semaine 8 sur 8 à la reprise, fin le ven. 28 mai au lieu du ven. 14 mai.");
  const may = { ...julie, status: /** @type {const} */ ("en_pause"), pausedOn: "2027-05-03", billing: { ...julie.billing, nextDue: "2027-05-28", payments: [] } };
  delete may.pausedUntil;
  assert.equal(sp(pauseMoneyText(may, "2027-05-03")), "Son abonnement est suspendu : aucune échéance n'est demandée tant que le suivi est en pause, à commencer par celle du ven. 28 mai.");
  const back = E.syncWorld(E.setClientStatus(E.setClientStatus(w, { clientId: "julie", status: "en_pause", until: "2027-01-04" }, T("2026-12-21", 9, 40)), { clientId: "julie", status: "actif" }, T("2027-01-04", 9)), T("2027-01-04", 9, 5));
  const again = E.programProgress(back, "julie", T("2027-01-04", 9, 10));
  assert.ok(again);
  assert.equal(`${again.week}/${again.weeks} ${again.endsOn}`, "6/10 2027-02-02", "ce que la feuille a annoncé");
});

test("NC-08 : pause posée avant l'historique (sans premier jour) : repli sur la dernière saisie pour « vs nov. »", () => {
  const w0 = demo();
  // Ancienne donnée : en pause, sans `pausedOn`, et rien noté depuis le 10 nov. : déjà en pause le 21 nov.
  const days = { ...(w0.days || {}) };
  const jd = { ...(days.julie || {}) };
  for (const k of Object.keys(jd)) if (k > "2026-11-10") delete jd[k];
  days.julie = jd;
  const w = { ...w0, days, clients: w0.clients.map(c => (c.id === "julie" ? { ...c, status: /** @type {const} */ ("en_pause"), pausedUntil: "2027-01-04" } : c)) };
  const julie = E.clientOf(w, "julie");
  assert.ok(julie);
  assert.equal(E.pauseStart(julie, E.daysOf(w, "julie"), "2026-12-21"), "2026-11-11");
  assert.equal(activeOn(w, julie, "2026-11-21", T0), false);
  assert.equal(activeOn(w, julie, "2026-11-05", T0), true);
  const a = activityOf(w, T0);
  assert.equal(a.activePrev, 16, "Julie, déjà en pause le 21 nov., ne compte pas en novembre");
  // Sans premier jour connu, toutes les échéances de la pause restent suspendues (règle d'avant).
  assert.equal(E.dueSuspended(julie, "2026-12-28"), true);
  assert.equal(E.dueSuspended(julie, "2027-01-28"), false);
});

test("NC-08 : suivi terminé en décembre : il comptait bien parmi les actifs de novembre", () => {
  let w = demo();
  w = E.setClientStatus(w, { clientId: "karim", status: "termine" }, T("2026-12-05", 10));
  const a = activityOf(w, T0);
  assert.equal(a.active, 17);
  assert.equal(a.activePrev, 17);
});
