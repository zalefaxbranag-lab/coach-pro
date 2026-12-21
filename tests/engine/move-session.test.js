// @ts-check
// Déplacer une séance à un jour précis (rythme fixe) : « je ne peux pas jeudi, je la fais samedi ». Le jour de départ
// passe en repos, le jour d'arrivée reçoit CETTE séance, les autres jours gardent les leurs ; rien n'est « manqué ».
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { tsAt, addDays } from "../../src/lib/dates.js";
import { getTemplate } from "../../src/domain/templates.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Program} Program */

const TZ = "Europe/Paris";
/** @param {string} day @param {number} h @param {number} [m] */
const T = (day, h, m = 0) => tsAt(day, h, m, TZ);

/**
 * Alex (arrivé le lundi 30 nov. 2026), programme A/B/C les lundi, mercredi, vendredi.
 * @param {{solo?: boolean, format?: string, coachDays?: number[], level?: string, days?: number[]}} [o]
 */
function world(o = {}) {
  const start = "2026-11-30";
  const t = T(start, 9);
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.addClient(w, { firstName: "Alex", level: o.level || "complet", timezone: TZ, id: "alex", templateId: "tpl-haut-bas" }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  const p = E.programFor(w, "alex");
  assert.ok(p);
  const tpl = /** @type {Program} */ (getTemplate("tpl-haut-bas"));
  const [a, b, c] = tpl.sessions;
  const prog = /** @type {Program} */ ({ ...p, sessions: [{ ...a, name: "Séance A" }, { ...b, name: "Séance B" }, { ...c, name: "Séance C" }], schedule: { mode: "fixe", days: o.days || [1, 3, 5] } });
  w = E.updateProgram(w, { program: prog }, t);
  if (o.format) w = E.updateClient(w, { clientId: "alex", patch: { format: o.format, ...(o.coachDays ? { coachDays: o.coachDays } : {}) } }, t);
  if (o.solo) w = { ...w, coach: /** @type {any} */ (null) };
  return w;
}

/** L'élève fait la séance prévue ce jour-là, ou `sessionId` (une série notée). @param {World} w @param {string} day @param {string} [sessionId] */
function doToday(w, day, sessionId) {
  let x = E.startSession(w, { clientId: "alex", ...(sessionId ? { sessionId } : {}) }, T(day, 18));
  assert.notEqual(x, w, `séance du ${day}`);
  const plan = E.todayFor(x, "alex", T(day, 18, 1));
  assert.ok(plan);
  const it = plan.items.find(k => k.sets.length && k.unit === "reps") || plan.items.find(k => k.sets.length);
  assert.ok(it);
  x = E.logSet(x, { clientId: "alex", itemId: it.itemId, reps: 8, kg: it.sets[0].kg || 20 }, T(day, 18, 10));
  return E.finishSession(x, { clientId: "alex", rpe: 7 }, T(day, 19));
}

/** Semaine en mots : « lun A · mer B · ven C ». @param {World} w @param {number} now */
function week(w, now) {
  const ag = E.agendaFor(w, "alex", now);
  assert.ok(ag);
  return ag.week.map(d => `${d.date.slice(8)}:${d.kind === "seance" ? `${(d.name || "").replace("Séance ", "")}${d.status === "manquee" ? "!" : d.status === "faite" ? "✓" : ""}` : "-"}`).join(" ");
}

test("déplacer jeudi → samedi : la séance part au jour choisi, les autres jours gardent la leur", () => {
  // Semaine du lundi 7 déc. : lundi A fait, on est mardi 8 ; mercredi B, vendredi C prévues.
  let w = world();
  for (const d of ["2026-11-30", "2026-12-02", "2026-12-04"]) { w = E.syncWorld(w, T(d, 6)); w = doToday(w, d); }
  w = E.syncWorld(w, T("2026-12-07", 6)); w = doToday(w, "2026-12-07");
  const now = T("2026-12-08", 10);
  assert.equal(week(w, now), "07:A✓ 08:- 09:B 10:- 11:C 12:- 13:-");
  const opt = E.moveOptions(w, "alex", "2026-12-09", now);
  assert.ok(opt);
  assert.equal(opt.name, "Séance B");
  // Jours de repos d'aujourd'hui à 13 jours, sans le jour de départ ni les jours de séance.
  assert.deepEqual(opt.to.slice(0, 5), ["2026-12-08", "2026-12-10", "2026-12-12", "2026-12-13", "2026-12-15"]);
  assert.ok(!opt.to.includes("2026-12-11") && !opt.to.includes("2026-12-09"));
  // Mercredi B → samedi : vendredi garde C (pas de glissement de B à vendredi).
  const x = E.moveSession(w, { clientId: "alex", from: "2026-12-09", to: "2026-12-12", by: "eleve" }, now);
  assert.notEqual(x, w);
  assert.equal(week(x, now), "07:A✓ 08:- 09:- 10:- 11:C 12:B 13:-");
  const ag = /** @type {any} */ (E.agendaFor(x, "alex", now));
  const wed = ag.days.find((/** @type {any} */ d) => d.date === "2026-12-09"), sat = ag.days.find((/** @type {any} */ d) => d.date === "2026-12-12");
  assert.equal(wed.movedTo, "2026-12-12");
  assert.equal(sat.movedFrom, "2026-12-09");
  // Événement dans le fil, lisible par l'élève et le coach.
  const ev = x.messages.filter(m => m.kind === "evenement").pop();
  assert.ok(ev);
  assert.equal(ev.text, "Alex a déplacé la séance B du mercredi 9 décembre au samedi 12 décembre.");
  // Mercredi passe : rien n'est « manqué », aucune décision d'agenda.
  const y = E.syncWorld(x, T("2026-12-10", 6));
  assert.equal(week(y, T("2026-12-10", 10)), "07:A✓ 08:- 09:- 10:- 11:C 12:B 13:-");
  assert.ok(!(y.decisions || []).some(d => d.clientId === "alex" && d.data && d.data.date === "2026-12-09"));
  // Vendredi C faite, samedi B faite : semaine complète, assiduité 3 sur 3.
  let z = E.syncWorld(y, T("2026-12-11", 6)); z = doToday(z, "2026-12-11");
  z = E.syncWorld(z, T("2026-12-12", 6)); z = doToday(z, "2026-12-12");
  assert.equal(week(z, T("2026-12-13", 10)), "07:A✓ 08:- 09:- 10:- 11:C✓ 12:B✓ 13:-");
  const p = E.plannedIn(/** @type {any} */ (E.clientOf(z, "alex")), E.programFor(z, "alex"), E.daysOf(z, "alex"), "2026-12-07", "2026-12-13", "2026-12-14");
  assert.equal(p.planned, 3);
  assert.deepEqual(p.missed, []);
  // La semaine d'après reprend l'ordre : lundi A.
  assert.match(week(z, T("2026-12-14", 10)), /^14:A /);
});

test("le jour de départ dit où est partie la séance ; le jour d'arrivée dit d'où elle vient", () => {
  let w = world();
  w = E.syncWorld(w, T("2026-11-30", 6)); w = doToday(w, "2026-11-30");
  // Aujourd'hui mercredi 2 déc. (B prévue) → jeudi.
  const now = T("2026-12-02", 8);
  const x = E.moveSession(w, { clientId: "alex", from: "2026-12-02", to: "2026-12-03", by: "eleve" }, now);
  const ag = /** @type {any} */ (E.agendaFor(x, "alex", now));
  assert.equal(ag.today.kind, "repos");
  assert.equal(ag.today.why, "Séance déplacée à demain : Séance B.");
  const tmr = /** @type {any} */ (E.agendaFor(x, "alex", T("2026-12-03", 8)));
  assert.equal(tmr.today.kind, "seance");
  assert.equal(tmr.today.name, "Séance B");
  assert.equal(tmr.today.why, "Séance du jour : Séance B, déplacée d'hier.");
});

test("remettre : retour au jour d'origine, et déplacer encore repart du jour d'origine", () => {
  let w = world();
  w = E.syncWorld(w, T("2026-11-30", 6)); w = doToday(w, "2026-11-30");
  const now = T("2026-12-01", 10); // mardi
  let x = E.moveSession(w, { clientId: "alex", from: "2026-12-02", to: "2026-12-03", by: "eleve" }, now);
  // Encore : jeudi → samedi. Le départ reste mercredi (jour d'origine), jeudi redevient un jour de repos.
  x = E.moveSession(x, { clientId: "alex", from: "2026-12-03", to: "2026-12-05", by: "eleve" }, now);
  const d = E.daysOf(x, "alex");
  assert.equal(/** @type {any} */ (d["2026-12-02"]).moveOut.to, "2026-12-05");
  assert.equal(/** @type {any} */ (d["2026-12-05"]).moveIn.from, "2026-12-02");
  assert.ok(!(/** @type {any} */ (d["2026-12-03"]).moveIn));
  assert.equal(week(x, now), "30:A✓ 01:- 02:- 03:- 04:C 05:B 06:-");
  // Mercredi, jour quitté : la séance partie est nommée, la prochaine (C, vendredi) aussi.
  assert.equal(/** @type {any} */ (E.agendaFor(x, "alex", T("2026-12-02", 8))).today.why, "Séance B déplacée à samedi. Prochaine séance vendredi : Séance C.");
  // Remettre (depuis le jour d'arrivée ou de départ) : tout revient comme avant.
  assert.deepEqual(E.moveBack(x, "alex", "2026-12-05", now), { from: "2026-12-05", to: "2026-12-02" });
  assert.deepEqual(E.moveBack(x, "alex", "2026-12-02", now), { from: "2026-12-05", to: "2026-12-02" });
  const y = E.unmoveSession(x, { clientId: "alex", date: "2026-12-02", by: "eleve" }, now);
  assert.equal(week(y, now), "30:A✓ 01:- 02:B 03:- 04:C 05:- 06:-");
  const yd = E.daysOf(y, "alex");
  assert.ok(!(/** @type {any} */ (yd["2026-12-02"]).moveOut) && !(/** @type {any} */ (yd["2026-12-05"]).moveIn));
  // Aller-retour fait à la suite (CR-14) : rien n'a changé, rien n'est envoyé.
  assert.ok(!y.messages.some(m => m.kind === "evenement" && /séance B/.test(m.text || "")));
  // Remise plus tard (hors de la fenêtre de 30 min) : dite dans le fil.
  const y2 = E.unmoveSession(x, { clientId: "alex", date: "2026-12-02", by: "eleve" }, now + 2 * 3600e3);
  assert.equal(y2.messages.filter(m => m.kind === "evenement").pop()?.text, "Alex a remis la séance B au mercredi 2 décembre.");
  // Jour d'origine passé : on ne la remet plus (elle y serait « manquée »), on peut encore la déplacer ailleurs.
  const later = T("2026-12-03", 10);
  assert.equal(E.moveBack(x, "alex", "2026-12-05", later), null);
  assert.equal(E.unmoveSession(x, { clientId: "alex", date: "2026-12-05", by: "eleve" }, later), x);
  const opt = E.moveOptions(x, "alex", "2026-12-05", later);
  assert.ok(opt && opt.to.includes("2026-12-06"));
});

test("avancer une séance : mercredi → aujourd'hui (mardi), puis mercredi reste libre", () => {
  let w = world();
  w = E.syncWorld(w, T("2026-11-30", 6)); w = doToday(w, "2026-11-30");
  const now = T("2026-12-01", 9);
  const x = E.moveSession(w, { clientId: "alex", from: "2026-12-02", to: "2026-12-01", by: "eleve" }, now);
  const ag = /** @type {any} */ (E.agendaFor(x, "alex", now));
  assert.equal(ag.today.kind, "seance");
  assert.equal(ag.today.name, "Séance B");
  assert.equal(ag.today.why, "Séance du jour : Séance B, déplacée de demain.");
  const y = doToday(x, "2026-12-01");
  assert.equal(week(y, T("2026-12-02", 10)), "30:A✓ 01:B✓ 02:- 03:- 04:C 05:- 06:-");
  // Le lendemain : repos, avec le mot juste.
  const wed = /** @type {any} */ (E.agendaFor(y, "alex", T("2026-12-02", 10)));
  assert.equal(wed.today.kind, "repos");
  assert.equal(wed.today.why, "Séance B faite en avance hier. Prochaine séance vendredi : Séance C.");
});

test("séance faite quand même le jour de départ : le déplacement ne compte plus", () => {
  let w = world();
  w = E.syncWorld(w, T("2026-11-30", 6)); w = doToday(w, "2026-11-30");
  const x = E.moveSession(w, { clientId: "alex", from: "2026-12-02", to: "2026-12-05", by: "eleve" }, T("2026-12-01", 10));
  const B = /** @type {Program} */ (E.programFor(x, "alex")).sessions[1].id;
  const y = doToday(E.syncWorld(x, T("2026-12-02", 6)), "2026-12-02", B);
  // B faite mercredi : samedi n'a plus de séance, vendredi garde C, rien d'« en avance » ni de « manqué ».
  assert.equal(week(y, T("2026-12-03", 10)), "30:A✓ 01:- 02:B✓ 03:- 04:C 05:- 06:-");
  const ag = /** @type {any} */ (E.agendaFor(y, "alex", T("2026-12-03", 10)));
  assert.equal(ag.lag, 0);
  // Mercredi, « une séance quand même » sans choisir : la prochaine prévue (C, vendredi). Mercredi redevient un jour
  // d'entraînement comme les autres : B passe vendredi, samedi est libre.
  const z = doToday(E.syncWorld(x, T("2026-12-02", 6)), "2026-12-02");
  assert.equal(week(z, T("2026-12-03", 10)), "30:A✓ 01:- 02:C✓ 03:- 04:B 05:- 06:-");
});

test("séance déplacée et pas faite au jour d'arrivée : la règle du coach s'applique à ce jour-là", () => {
  let w = world();
  w = E.syncWorld(w, T("2026-11-30", 6)); w = doToday(w, "2026-11-30");
  let x = E.moveSession(w, { clientId: "alex", from: "2026-12-02", to: "2026-12-03", by: "eleve" }, T("2026-12-01", 10));
  x = E.syncWorld(x, T("2026-12-04", 6));
  // Règle par défaut : décaler. Jeudi manquée (B), vendredi reçoit B, C passe au lundi suivant.
  assert.equal(week(x, T("2026-12-04", 10)), "30:A✓ 01:- 02:- 03:B! 04:B 05:- 06:-");
  const dec = (x.decisions || []).find(d => d.clientId === "alex" && d.kind === "seance_decalee");
  assert.ok(dec);
  assert.equal(/** @type {any} */ (dec.data).date, "2026-12-03");
});

test("ce qui ne bouge pas : jour passé, séance faite ou en cours, rythme souple, présentiel par l'élève", () => {
  let w = world();
  w = E.syncWorld(w, T("2026-11-30", 6)); w = doToday(w, "2026-11-30");
  const now = T("2026-12-02", 9);
  // Jour passé, séance faite, jour sans séance, trop loin.
  assert.equal(E.moveOptions(w, "alex", "2026-11-30", now), null);
  assert.equal(E.moveOptions(w, "alex", "2026-12-01", now), null);
  assert.equal(E.moveOptions(w, "alex", "2026-12-21", now), null);
  // Vers un jour de séance, ou au-delà de 13 jours : refusé (même monde).
  assert.equal(E.moveSession(w, { clientId: "alex", from: "2026-12-02", to: "2026-12-04", by: "eleve" }, now), w);
  assert.equal(E.moveSession(w, { clientId: "alex", from: "2026-12-02", to: "2026-12-16", by: "eleve" }, now), w);
  // Séance en cours aujourd'hui : elle ne bouge plus.
  const started = E.startSession(w, { clientId: "alex" }, now);
  assert.equal(E.moveOptions(started, "alex", "2026-12-02", now), null);
  // Rythme souple : pas de jour fixe à déplacer.
  const p = /** @type {Program} */ (E.programFor(w, "alex"));
  const souple = E.updateProgram(w, { program: { ...p, schedule: { mode: "souple", perWeek: 3 } } }, now);
  assert.equal(E.moveOptions(souple, "alex", "2026-12-02", now), null);
  // Présentiel : un rendez-vous, déplacé par le coach seulement ; il reste en présentiel au jour d'arrivée.
  let h = world({ format: "hybride", coachDays: [3] });
  h = E.syncWorld(h, T("2026-11-30", 6)); h = doToday(h, "2026-11-30");
  assert.equal(E.moveOptions(h, "alex", "2026-12-02", now), null);
  const opt = E.moveOptions(h, "alex", "2026-12-02", now, "coach");
  assert.ok(opt && opt.inPerson);
  const hx = E.moveSession(h, { clientId: "alex", from: "2026-12-02", to: "2026-12-03", by: "coach" }, now);
  assert.notEqual(hx, h);
  assert.equal(hx.messages.filter(m => m.kind === "evenement").pop()?.text, "Léa a déplacé la séance B du mercredi 2 décembre au jeudi 3 décembre.");
  // Jeudi passé sans séance notée : « absent » (le coach décide), jamais décalée.
  const hy = E.syncWorld(hx, T("2026-12-04", 6));
  const thu = /** @type {any} */ (E.agendaFor(hy, "alex", T("2026-12-04", 10))).days.find((/** @type {any} */ d) => d.date === "2026-12-03");
  assert.equal(thu.absent, true);
  assert.ok(!(hy.decisions || []).some(d => d.clientId === "alex" && d.kind === "seance_decalee"));
});

test("sans coach (mode solo) : déplacement sans événement dans le fil", () => {
  let w = world({ solo: true });
  w = E.syncWorld(w, T("2026-11-30", 6)); w = doToday(w, "2026-11-30");
  const now = T("2026-12-01", 10);
  const n = w.messages.length;
  const x = E.moveSession(w, { clientId: "alex", from: "2026-12-02", to: "2026-12-03", by: "eleve" }, now);
  assert.notEqual(x, w);
  assert.equal(x.messages.length, n);
  assert.equal(E.moveSession(w, { clientId: "alex", from: "2026-12-02", to: "2026-12-03", by: "coach" }, now), w);
});

test("deux séances qui se croisent : chacune garde la sienne", () => {
  let w = world({ days: [1, 2, 4, 5] });
  w = E.syncWorld(w, T("2026-11-30", 6)); w = doToday(w, "2026-11-30");
  const now = T("2026-11-30", 20);
  // lun A✓ mar B jeu C ven A. Mardi B → mercredi, jeudi C → samedi.
  assert.equal(week(w, now), "30:A✓ 01:B 02:- 03:C 04:A 05:- 06:-");
  let x = E.moveSession(w, { clientId: "alex", from: "2026-12-01", to: "2026-12-02", by: "eleve" }, now);
  x = E.moveSession(x, { clientId: "alex", from: "2026-12-03", to: "2026-12-05", by: "eleve" }, now);
  assert.equal(week(x, now), "30:A✓ 01:- 02:B 03:- 04:A 05:C 06:-");
});

/** Jours [from, to] de l'agenda vu à `now`, en mots (« 14:- 15:- 16:B »). @param {World} w @param {number} now @param {string} from @param {string} to */
function span(w, now, from, to) {
  const ag = E.agendaFor(w, "alex", now);
  assert.ok(ag);
  return ag.days.filter(d => d.date >= from && d.date <= to).map(d => `${d.date.slice(8)}:${d.kind === "seance" ? `${(d.name || "").replace("Séance ", "")}${d.status === "manquee" ? "!" : d.status === "faite" ? "✓" : ""}` : "-"}`).join(" ");
}
/** Alex a fait A, B, C la première semaine (lun. 30 nov., mer. 2, ven. 4 déc.). @param {{level?: string}} [o] */
function weekOneDone(o = {}) {
  let w = world(o);
  for (const d of ["2026-11-30", "2026-12-02", "2026-12-04"]) { w = E.syncWorld(w, T(d, 6)); w = doToday(w, d); }
  return w;
}

test("CR-02 : avancer la séance de lundi prochain à demain ne change aucun autre jour (aujourd'hui compris)", () => {
  let w = E.syncWorld(weekOneDone(), T("2026-12-07", 6));
  const now = T("2026-12-07", 9, 30);
  assert.equal(week(w, now), "07:A 08:- 09:B 10:- 11:C 12:- 13:-");
  assert.equal(span(w, now, "2026-12-14", "2026-12-20"), "14:A 15:- 16:B 17:- 18:C 19:- 20:-");
  const x = E.moveSession(w, { clientId: "alex", from: "2026-12-14", to: "2026-12-08", by: "coach" }, now);
  assert.notEqual(x, w);
  // Aujourd'hui garde A ; mardi reçoit l'A de lundi prochain ; mercredi B et vendredi C ne bougent pas.
  assert.equal(week(x, now), "07:A 08:A 09:B 10:- 11:C 12:- 13:-");
  assert.equal(span(x, now, "2026-12-14", "2026-12-20"), "14:- 15:- 16:B 17:- 18:C 19:- 20:-");
  const ag = /** @type {any} */ (E.agendaFor(x, "alex", now));
  assert.equal(ag.today.name, "Séance A");
  assert.equal(ag.days.find((/** @type {any} */ d) => d.date === "2026-12-08").movedFrom, "2026-12-14");
  assert.equal(ag.days.find((/** @type {any} */ d) => d.date === "2026-12-14").movedTo, "2026-12-08");
  // Dans le temps : l'élève fait chaque séance prévue ; la semaine suivante reste celle annoncée, rien de manqué.
  let y = x;
  for (const d of ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-11"]) { y = E.syncWorld(y, T(d, 6)); y = doToday(y, d); }
  y = E.syncWorld(y, T("2026-12-14", 6));
  const later = T("2026-12-14", 10);
  assert.equal(week(y, later), "14:- 15:- 16:B 17:- 18:C 19:- 20:-");
  assert.equal(span(y, later, "2026-12-07", "2026-12-13"), "07:A✓ 08:A✓ 09:B✓ 10:- 11:C✓ 12:- 13:-");
  const lag = /** @type {any} */ (E.agendaFor(y, "alex", later));
  assert.equal(lag.lag, 0);
  assert.equal(lag.today.kind, "repos");
  assert.ok(!(y.decisions || []).some(d => d.clientId === "alex" && ["seance_decalee", "seance_sautee", "rattrapage_propose"].includes(d.kind)));
  // Le tour d'après reprend l'ordre : B mercredi, C vendredi, A lundi 21.
  assert.equal(span(y, later, "2026-12-21", "2026-12-21"), "21:A");
});

test("CR-02 : reculer une séance par-dessus d'autres : chacune garde son jour", () => {
  let w = E.syncWorld(weekOneDone(), T("2026-12-07", 6));
  const now = T("2026-12-07", 9, 30);
  // Lundi A → samedi : mercredi B, vendredi C, et lundi 14 garde son A.
  const x = E.moveSession(w, { clientId: "alex", from: "2026-12-07", to: "2026-12-12", by: "coach" }, now);
  assert.equal(week(x, now), "07:- 08:- 09:B 10:- 11:C 12:A 13:-");
  assert.equal(span(x, now, "2026-12-14", "2026-12-18"), "14:A 15:- 16:B 17:- 18:C");
  // Fait comme prévu : mercredi B, vendredi C, samedi A ; lundi 14 : A, rien de manqué.
  let y = x;
  for (const d of ["2026-12-09", "2026-12-11", "2026-12-12"]) { y = E.syncWorld(y, T(d, 6)); y = doToday(y, d); }
  y = E.syncWorld(y, T("2026-12-14", 6));
  assert.equal(week(y, T("2026-12-14", 10)), "14:A 15:- 16:B 17:- 18:C 19:- 20:-");
  assert.equal(/** @type {any} */ (E.agendaFor(y, "alex", T("2026-12-14", 10))).lag, 0);
});

test("CR-02 : la séance déplacée s'affiche même si la même séance est déjà faite dans le tour", () => {
  let w = E.syncWorld(weekOneDone(), T("2026-12-07", 6));
  w = doToday(w, "2026-12-07");
  const now = T("2026-12-08", 9);
  assert.equal(week(w, now), "07:A✓ 08:- 09:B 10:- 11:C 12:- 13:-");
  // L'A de lundi 14 → jeudi 10 (l'A de lundi 7 est déjà faite) : jeudi montre A, pas une autre séance.
  const x = E.moveSession(w, { clientId: "alex", from: "2026-12-14", to: "2026-12-10", by: "coach" }, now);
  assert.equal(week(x, now), "07:A✓ 08:- 09:B 10:A 11:C 12:- 13:-");
  assert.equal(span(x, now, "2026-12-14", "2026-12-18"), "14:- 15:- 16:B 17:- 18:C");
});

test("CR-02 : séance avancée par-dessus d'autres et pas faite au jour d'arrivée : la règle du coach s'y applique", () => {
  let w = E.syncWorld(weekOneDone(), T("2026-12-07", 6));
  const now = T("2026-12-07", 9, 30);
  let x = E.moveSession(w, { clientId: "alex", from: "2026-12-07", to: "2026-12-12", by: "coach" }, now);
  for (const d of ["2026-12-09", "2026-12-11"]) { x = E.syncWorld(x, T(d, 6)); x = doToday(x, d); }
  x = E.syncWorld(x, T("2026-12-13", 6));
  // Samedi A pas faite : décalée (règle par défaut) au prochain jour d'entraînement, lundi 14.
  assert.equal(week(x, T("2026-12-13", 10)), "07:- 08:- 09:B✓ 10:- 11:C✓ 12:A! 13:-");
  assert.equal(span(x, T("2026-12-13", 10), "2026-12-14", "2026-12-14"), "14:A");
  const dec = (x.decisions || []).find(d => d.clientId === "alex" && d.kind === "seance_decalee");
  assert.ok(dec);
  assert.equal(/** @type {any} */ (dec.data).date, "2026-12-12");
});

test("CR-14 : déplacements d'une même séance faits à la suite : un seul message, rien si elle revient", () => {
  let w = E.syncWorld(weekOneDone(), T("2026-12-07", 6));
  const now = T("2026-12-07", 9, 30);
  const n0 = w.messages.length;
  let x = E.moveSession(w, { clientId: "alex", from: "2026-12-07", to: "2026-12-08", by: "coach" }, now);
  x = E.moveSession(x, { clientId: "alex", from: "2026-12-08", to: "2026-12-12", by: "coach" }, now + 60e3);
  const evs = x.messages.slice(n0).filter(m => m.kind === "evenement");
  assert.equal(evs.length, 1);
  assert.equal(evs[0].text, "Léa a déplacé la séance A du lundi 7 décembre au samedi 12 décembre.");
  // Remise à son jour d'origine dans la foulée : plus aucun message.
  const back = E.unmoveSession(x, { clientId: "alex", date: "2026-12-12", by: "coach" }, now + 120e3);
  assert.equal(week(back, now), "07:A 08:- 09:B 10:- 11:C 12:- 13:-");
  assert.equal(back.messages.slice(n0).filter(m => m.kind === "evenement").length, 0);
  // Un message de l'élève entre deux : le déplacement suivant a son propre message.
  let y = E.moveSession(w, { clientId: "alex", from: "2026-12-07", to: "2026-12-08", by: "coach" }, now);
  y = E.sendMessage(y, { clientId: "alex", from: "eleve", kind: "texte", text: "Merci !" }, now + 30e3);
  assert.equal(y.messages[y.messages.length - 1].text, "Merci !");
  y = E.moveSession(y, { clientId: "alex", from: "2026-12-08", to: "2026-12-12", by: "coach" }, now + 60e3);
  assert.deepEqual(y.messages.slice(n0).filter(m => m.kind === "evenement").map(m => m.text), [
    "Léa a déplacé la séance A du lundi 7 décembre au mardi 8 décembre.",
    "Léa a déplacé la séance A du mardi 8 décembre au samedi 12 décembre.",
  ]);
  // Plus de 30 min après : un nouveau message.
  const z = E.moveSession(E.moveSession(w, { clientId: "alex", from: "2026-12-07", to: "2026-12-08", by: "coach" }, now), { clientId: "alex", from: "2026-12-08", to: "2026-12-12", by: "coach" }, now + 45 * 60e3);
  assert.equal(z.messages.slice(n0).filter(m => m.kind === "evenement").length, 2);
});

test("séance avancée et pas faite au jour d'arrivée : elle revient à son jour d'origine, rien de décalé ni de manqué", () => {
  let w = E.syncWorld(weekOneDone(), T("2026-12-07", 6));
  w = doToday(w, "2026-12-07");
  const evening = T("2026-12-07", 20);
  // L'A de lundi 14 avancée à demain (mardi 8)… puis mardi passe sans séance.
  let x = E.moveSession(w, { clientId: "alex", from: "2026-12-14", to: "2026-12-08", by: "eleve" }, evening);
  assert.equal(span(x, evening, "2026-12-07", "2026-12-14"), "07:A✓ 08:A 09:B 10:- 11:C 12:- 13:- 14:-");
  x = E.syncWorld(x, T("2026-12-09", 6));
  const wed = T("2026-12-09", 8);
  assert.equal(span(x, wed, "2026-12-07", "2026-12-18"), "07:A✓ 08:- 09:B 10:- 11:C 12:- 13:- 14:A 15:- 16:B 17:- 18:C");
  const ag = /** @type {any} */ (E.agendaFor(x, "alex", wed));
  assert.equal(ag.today.name, "Séance B");
  assert.deepEqual(ag.events.filter((/** @type {any} */ e) => e.date === "2026-12-08"), [], "aucune règle de séance manquée");
  assert.ok(!(x.decisions || []).some(d => d.clientId === "alex" && /** @type {any} */ (d.data).date === "2026-12-08"));
  // L'assiduité ne compte rien de manqué mardi.
  const c = /** @type {any} */ (E.clientOf(x, "alex"));
  const { missed } = E.plannedIn(c, E.programFor(x, "alex"), E.daysOf(x, "alex"), "2026-12-07", "2026-12-09", "2026-12-09");
  assert.deepEqual(missed, []);
});

test("séance reculée et pas faite : « décalée à » nomme le jour où l'agenda la montre vraiment", () => {
  let w = E.syncWorld(weekOneDone(), T("2026-12-07", 6));
  w = doToday(w, "2026-12-07");
  w = doToday(E.syncWorld(w, T("2026-12-09", 6)), "2026-12-09");
  // Le C de vendredi 11 reculé à mardi 15 ; lundi 14 A faite ; mardi 15 passe sans séance.
  let x = E.moveSession(w, { clientId: "alex", from: "2026-12-11", to: "2026-12-15", by: "eleve" }, T("2026-12-10", 10));
  x = doToday(E.syncWorld(x, T("2026-12-14", 6)), "2026-12-14");
  x = E.syncWorld(x, T("2026-12-16", 6));
  const now = T("2026-12-16", 8);
  const dec = /** @type {any} */ ((x.decisions || []).find(d => d.clientId === "alex" && d.kind === "seance_decalee" && /** @type {any} */ (d.data).date === "2026-12-15"));
  assert.ok(dec);
  const ag = /** @type {any} */ (E.agendaFor(x, "alex", now));
  const there = ag.days.find((/** @type {any} */ d) => d.date > "2026-12-15" && d.kind === "seance" && d.sessionId === dec.data.sessionId);
  assert.equal(there && there.date, "2026-12-18", "mercredi garde B ; C revient vendredi");
  assert.equal(dec.data.toDate, "2026-12-18");
  assert.equal(dec.title, "Séance C décalée à vendredi");
  assert.equal(dec.why, "Pas faite mardi : la séance C passe à vendredi.");
});

test("Essentiel, deuxième séance manquée d'affilée : « retirée », jamais aussi « décalée » le même jour", () => {
  let w = E.syncWorld(weekOneDone({ level: "essentiel" }), T("2026-12-07", 6));
  w = E.syncWorld(w, T("2026-12-10", 6));
  const on9 = (w.decisions || []).filter(d => d.clientId === "alex" && /** @type {any} */ (d.data).date === "2026-12-09").map(d => d.kind);
  assert.ok(on9.includes("seance_retiree"), on9.join(","));
  assert.ok(!on9.includes("seance_decalee"), on9.join(","));
  const on7 = (w.decisions || []).find(d => d.clientId === "alex" && d.kind === "seance_decalee" && /** @type {any} */ (d.data).date === "2026-12-07");
  assert.ok(on7 && /** @type {any} */ (on7.data).toDate === "2026-12-09", "lundi : décalée à mercredi (où l'agenda la montre)");
});

test("jour quitté par une séance déplacée : jamais proposé à une autre (sauf pour la remettre chez elle)", () => {
  let w = E.syncWorld(weekOneDone(), T("2026-12-07", 6));
  w = doToday(w, "2026-12-07");
  const now = T("2026-12-08", 10);
  // B mercredi → samedi : mercredi est libre en apparence, mais c'est encore le jour de B.
  const x = E.moveSession(w, { clientId: "alex", from: "2026-12-09", to: "2026-12-12", by: "eleve" }, now);
  assert.equal(week(x, now), "07:A✓ 08:- 09:- 10:- 11:C 12:B 13:-");
  const c = /** @type {any} */ (E.moveOptions(x, "alex", "2026-12-11", now));
  assert.ok(c && !c.to.includes("2026-12-09"), "C ne va pas mercredi");
  assert.ok(c.to.includes("2026-12-08") && c.to.includes("2026-12-10"));
  assert.equal(E.moveSession(x, { clientId: "alex", from: "2026-12-11", to: "2026-12-09", by: "coach" }, now), x, "refusé aussi au coach");
  // B, elle, peut revenir à mercredi : le déplacement s'annule.
  const b = /** @type {any} */ (E.moveOptions(x, "alex", "2026-12-12", now));
  assert.ok(b && b.to.includes("2026-12-09"));
  const back = E.moveSession(x, { clientId: "alex", from: "2026-12-12", to: "2026-12-09", by: "eleve" }, now);
  assert.equal(week(back, now), "07:A✓ 08:- 09:B 10:- 11:C 12:- 13:-");
});
