// Corrections V2 du lot « coach-week » (fiche élève › Aujourd'hui › Semaine, liste des élèves, fiche d'un invité) :
// logique pure des vues et branchements au moteur. Node:test, sans navigateur.
import { test } from "node:test";
import assert from "node:assert/strict";
import { tsAt } from "../../src/lib/dates.js";
import { simulate } from "../../src/demo/simulate.js";
import { sessionMinutes } from "../../src/domain/program.js";
import * as E from "../../src/engine/index.js";
import { dayStatus, inPersonOf, weekNote, WeekStrip, waitingLine, shortWords } from "../../src/views/coach/client-today.js";
import { followLine as followText } from "../../src/views/coach/clients.js";

const BAD = /\bNaN\b|undefined|\bnull\b|\[object Object\]|Invalid Date/;
// Jamais de genre supposé pour l'élève ou le coach.
const GENDER = /\b(elle|il|elles|ils)\b/i;
const TZ = "Europe/Paris";
const NOW = tsAt("2026-12-21", 9, 30, TZ); // lundi
const WORLD = simulate({ now: NOW });
/** @param {any} w @param {string} id */
const client = (w, id) => w.clients.find((/** @type {any} */ c) => c.id === id);
/** @param {any} d */
const movable = d => d.kind === "seance" && (d.status === "prevue" || d.status === "aujourdhui") && !d.optional && !d.inProgress;

test("rythme libre : « Suggérée », jamais « Prévue » ; jours fixes : « Prévue » (même mot pour le coach et l'élève)", () => {
  assert.equal(E.plannedWord("fixe"), "Prévue");
  assert.equal(E.plannedWord("souple"), "Suggérée");
  assert.equal(E.plannedWord(undefined), "Prévue");
  const day = /** @type {any} */ ({ date: "2026-12-23", kind: "seance", status: "prevue", name: "Séance 1" });
  assert.equal(dayStatus(day, "souple").word, "Suggérée");
  assert.equal(dayStatus(day, "fixe").word, "Prévue");
  assert.equal(dayStatus({ ...day, optional: true }, "fixe").word, "Rattrapage possible");
  // Martine (Essentiel) et Camille (Complet) sont en rythme libre dans la démo : aucune séance « Prévue ».
  for (const id of ["martine", "camille"]) {
    const ag = E.agendaFor(WORLD, id, NOW);
    assert.equal(ag.schedule.mode, "souple", id);
    const words = ag.days.filter(d => d.status === "prevue" && !d.optional).map(d => dayStatus(d, ag.schedule.mode).word);
    assert.ok(words.length > 0, id);
    assert.ok(words.every(x => x === "Suggérée"), `${id} : ${words.join(", ")}`);
  }
});

test("version courte : dite sous le nom, sans durée écrite en dur dans le statut", () => {
  const disc = /** @type {any} */ ({ date: "2026-12-23", kind: "seance", status: "prevue", name: "Séance A", express: true, discovery: true });
  assert.equal(dayStatus(disc, "fixe").word, "Prévue");
  assert.equal(shortWords(disc), "version découverte (1re séance)");
  assert.equal(shortWords({ ...disc, discovery: false }), "version express (reprise en douceur)");
  assert.equal(shortWords({ ...disc, discovery: false, express: false }), "");
});

test("présentiel dans la semaine : même règle que la feuille de déplacement, y compris après un déplacement", () => {
  let checked = 0, inPerson = 0;
  for (const c of WORLD.clients) {
    const ag = E.agendaFor(WORLD, c.id, NOW);
    if (!ag || ag.schedule.mode !== "fixe") continue;
    for (const d of ag.days.filter(movable)) {
      const mo = E.moveOptions(WORLD, c.id, d.date, NOW, "coach");
      if (!mo) continue;
      assert.equal(inPersonOf(c, d), mo.inPerson, `${c.id} ${d.date}`);
      checked++; if (mo.inPerson) inPerson++;
    }
  }
  assert.ok(checked > 20 && inPerson > 0, `${checked} jours vérifiés, ${inPerson} en présentiel`);
  // Mehdi (hybride, samedi au club) : le samedi 26 est en présentiel, pas le mardi ni le jeudi.
  const mehdi = client(WORLD, "mehdi");
  const ag = E.agendaFor(WORLD, "mehdi", NOW);
  const sat = ag.week.find(d => d.date === "2026-12-26");
  assert.equal(sat.kind, "seance");
  assert.equal(inPersonOf(mehdi, sat), true);
  assert.deepEqual(ag.week.filter(d => d.kind === "seance" && inPersonOf(mehdi, d)).map(d => d.date), ["2026-12-26"]);
  // Déplacée du samedi au vendredi : elle reste en présentiel (jour d'origine), comme l'annonce la feuille.
  const w2 = E.moveSession(WORLD, { clientId: "mehdi", from: "2026-12-26", to: "2026-12-25", by: "coach" }, NOW);
  const ag2 = E.agendaFor(w2, "mehdi", NOW);
  const fri = ag2.week.find(d => d.date === "2026-12-25");
  assert.equal(fri.movedFrom, "2026-12-26");
  assert.equal(inPersonOf(client(w2, "mehdi"), fri), true);
  const mo = E.moveOptions(w2, "mehdi", "2026-12-25", NOW, "coach");
  if (mo) assert.equal(mo.inPerson, true);
  // Le samedi quitté n'est plus une séance : pas d'étiquette.
  assert.equal(inPersonOf(client(w2, "mehdi"), ag2.week.find(d => d.date === "2026-12-26")), false);
});

test("phrase sous la semaine : seulement quand elle a un objet", () => {
  const julie = client(WORLD, "julie");
  const ag = E.agendaFor(WORLD, "julie", NOW);
  assert.equal(weekNote(julie, ag, true).kind, "move");
  assert.match(weekNote(julie, ag, true).text, /^Un empêchement \? Touche « Déplacer » pour changer une séance de jour\.$/);
  // Jours fixes, rien à déplacer cette semaine : pas de phrase.
  assert.equal(weekNote(julie, ag, false), null);
  // Rythme libre : l'élève choisit ses jours.
  const martine = client(WORLD, "martine");
  const libre = weekNote(martine, E.agendaFor(WORLD, "martine", NOW), false);
  assert.deepEqual(libre, { kind: "libre", text: "Rythme libre : Martine choisit ses jours (2 séances par semaine), rien à déplacer." });
  // En pause : plus de « Un empêchement ? », aucun bouton de déplacement possible.
  const paused = E.setClientStatus(WORLD, { clientId: "julie", status: "en_pause" }, NOW);
  const agP = E.agendaFor(paused, "julie", NOW);
  assert.ok(agP.week.every(d => d.kind === "repos"));
  assert.ok(agP.days.filter(movable).every(d => !E.moveOptions(paused, "julie", d.date, NOW, "coach")));
  const p = weekNote(client(paused, "julie"), agP, false);
  assert.equal(p.kind, "pause");
  assert.doesNotMatch(p.text, /empêchement/);
  const fin = weekNote(client(E.setClientStatus(WORLD, { clientId: "julie", status: "termine" }, NOW), "julie"), agP, false);
  assert.equal(fin.kind, "fin");
  for (const n of [libre, p, fin, weekNote(julie, ag, true)]) {
    assert.doesNotMatch(n.text, BAD);
    assert.doesNotMatch(n.text, GENDER);
  }
});

test("pastilles de la semaine : elles suivent la semaine affichée (« La suivante » sans « aujourd'hui »)", () => {
  const ag = E.agendaFor(WORLD, "julie", NOW);
  /** @param {any} v */
  const dotsOf = v => v.props.days;
  const cur = dotsOf(WeekStrip({ ag }));
  assert.equal(cur[0].date, "2026-12-21");
  assert.equal(cur[0].status, "aujourdhui");
  const nextWeek = ag.days.filter(d => d.date > ag.week[6].date).slice(0, 7);
  const v = WeekStrip({ ag, days: nextWeek, label: "Semaine prochaine" });
  assert.equal(v.props.label, "Semaine prochaine");
  const next = dotsOf(v);
  assert.deepEqual(next.map((/** @type {any} */ d) => d.date), nextWeek.map(d => d.date));
  assert.equal(next[0].date, "2026-12-28");
  assert.ok(next.every((/** @type {any} */ d) => d.status !== "aujourdhui"));
  assert.deepEqual(next.filter((/** @type {any} */ d) => d.status === "prevue").map((/** @type {any} */ d) => d.date),
    nextWeek.filter(d => d.kind === "seance").map(d => d.date));
  // Rythme libre : les jours suggérés ne sont pas des rendez-vous.
  const agM = E.agendaFor(WORLD, "martine", NOW);
  const m = dotsOf(WeekStrip({ ag: agM }));
  assert.ok(m.some((/** @type {any} */ d) => d.status === "suggeree"));
  assert.ok(m.every((/** @type {any} */ d) => d.status !== "prevue"));
});

test("un jour arrêté par une douleur forte, ou malade : jamais la croix rouge d'une séance manquée", () => {
  const TUE = tsAt("2026-12-22", 9, 0, TZ), dots = (/** @type {any} */ w) => /** @type {any} */ (WeekStrip({ ag: E.agendaFor(w, "julie", TUE) })).props.days;
  const pain = E.syncWorld(E.saveReadiness(WORLD, { clientId: "julie", sleep: 2, energy: 2, pain: { zone: "genou", score: 9 } }, tsAt("2026-12-21", 10, 0, TZ)), TUE);
  assert.equal(dots(pain)[0].status, "arret");
  assert.equal(dayStatus(/** @type {any} */ (E.agendaFor(pain, "julie", TUE)).week[0]).word, "Douleur forte", "la page « Sa semaine » dit la même chose");
  assert.ok(dots(pain).every((/** @type {any} */ d) => d.status !== "manquee"));
});

test("première séance d'un invité Essentiel : version découverte, calculée comme après son arrivée", () => {
  const tpl = E.templatesOf(WORLD)[0];
  const w = E.addClient(WORLD, { firstName: "Nadia", level: "essentiel", templateId: tpl.id }, NOW);
  const nadia = w.clients[w.clients.length - 1];
  const pv = E.firstSessionPreview(w, nadia.id, NOW);
  assert.ok(pv);
  assert.equal(pv.discovery, true);
  assert.equal(pv.express, true);
  // Une seule vérité : ce que verra Nadia en ouvrant l'invitation.
  const arrived = E.acceptInvite(w, { code: nadia.invite.code }, NOW);
  const plan = E.todayFor(arrived, nadia.id, NOW);
  assert.equal(plan.sessionId, pv.sessionId);
  assert.equal(plan.minutes, pv.minutes);
  assert.equal(plan.discovery, true);
  assert.equal(pv.exercises, plan.items.filter(it => it.blockType !== "mobilite").length);
  const session = E.programFor(w, nadia.id).sessions.find(s => s.id === pv.sessionId);
  assert.equal(pv.fullMinutes, sessionMinutes(session));
  assert.ok(pv.minutes < pv.fullMinutes);
  // Arrivée : plus d'aperçu (la fiche montre la vraie séance du jour).
  assert.equal(E.firstSessionPreview(arrived, nadia.id, NOW), null);
  // Élève déjà suivi : pas d'aperçu.
  assert.equal(E.firstSessionPreview(WORLD, "julie", NOW), null);

  const line = waitingLine("Nadia", pv, "Essentiel");
  assert.match(line, /^Dès que Nadia ouvre son lien, sa première séance l'attend en version découverte, plus courte, car Nadia est au niveau Essentiel : /);
  assert.ok(line.includes(`${pv.name} en ${pv.minutes} min au lieu de ${pv.fullMinutes} min`), line);
  assert.ok(line.includes(`puis ${pv.exercises} exercices`), line);
  assert.doesNotMatch(line, BAD);
  assert.doesNotMatch(line, GENDER);

  // Niveau Complet : la séance entière, pas de version découverte.
  const wc = E.addClient(WORLD, { firstName: "Nadia", level: "complet", templateId: tpl.id }, NOW);
  const pc = E.firstSessionPreview(wc, wc.clients[wc.clients.length - 1].id, NOW);
  assert.equal(pc.discovery, false);
  assert.equal(pc.minutes, pc.fullMinutes);
  const lc = waitingLine("Nadia", pc, "Complet");
  assert.match(lc, /^Dès que Nadia ouvre son lien, sa première séance l'attend : /);
  assert.doesNotMatch(lc, /découverte/);
  assert.doesNotMatch(lc, BAD);
  // Sans programme calculable : la phrase d'avant, sans chiffre inventé.
  assert.equal(waitingLine("Nadia", null), "Sa première séance l'attend dès que Nadia ouvre son lien.");
  assert.equal(waitingLine("Inès", null), "Sa première séance l'attend dès qu'Inès ouvre son lien.");
});

test("liste : les suivis en pause et les invitations pas encore ouvertes ne comptent pas comme suivis", () => {
  // Espaces insécables dans chaque partie (« 1 en pause » ne se coupe pas) ; comparées ici en espaces normales.
  /** @param {any} w @param {string} [word] */
  const followLine = (w, word) => followText(w, word).replace(/\u00a0/g, " ");
  assert.equal(followText(WORLD), "18\u00a0élèves suivis");
  assert.equal(followLine(WORLD), "18 élèves suivis");
  const paused = E.setClientStatus(WORLD, { clientId: "julie", status: "en_pause" }, NOW);
  assert.equal(followLine(paused), "17 élèves suivis · 1 en pause");
  assert.equal(followLine(paused, "client"), "17 clients suivis · 1 en pause");
  const invited = E.addClient(paused, { firstName: "Nadia", level: "essentiel", templateId: E.templatesOf(WORLD)[0].id }, NOW);
  assert.equal(followLine(invited), "17 élèves suivis · 1 en pause · 1 invitation en attente");
  const nadia = invited.clients[invited.clients.length - 1];
  assert.equal(followLine(E.acceptInvite(invited, { code: nadia.invite.code }, NOW)), "18 élèves suivis · 1 en pause");
  const ended = E.setClientStatus(WORLD, { clientId: "julie", status: "termine" }, NOW);
  assert.equal(followLine(ended), "17 élèves suivis");
  assert.equal(followLine(/** @type {any} */ ({ clients: [] })), "0 élève suivi");
  assert.match(followText(invited), /^17\u00a0élèves suivis\u00a0· 1\u00a0en\u00a0pause\u00a0· 1\u00a0invitation en\u00a0attente$/);
});

test("présentiel : une seule règle du moteur (`inPersonOn`), pour l'agenda, les déplacements, la fiche et l'élève", () => {
  const hyb = /** @type {any} */ ({ format: "hybride", coachDays: [6] });
  assert.equal(E.inPersonOn(/** @type {any} */ ({ format: "presentiel" }), "2026-12-22"), true);
  assert.equal(E.inPersonOn(/** @type {any} */ ({ format: "distance" }), "2026-12-26"), false);
  assert.equal(E.inPersonOn(hyb, "2026-12-26"), true, "samedi au club");
  assert.equal(E.inPersonOn(hyb, "2026-12-25"), false, "vendredi à distance");
  assert.equal(E.inPersonOn(hyb, "2026-12-25", "2026-12-26"), true, "déplacée du samedi : reste un rendez-vous");
  assert.equal(E.inPersonOn(hyb, "2026-12-26", "2026-12-25"), false, "déplacée au samedi depuis le vendredi : à distance");
  assert.equal(E.inPersonOn(null, "2026-12-26"), false);
  assert.equal(E.inPersonOn(/** @type {any} */ ({ format: "hybride" }), "2026-12-26"), false, "hybride sans jours au club");
  // La fiche du coach dit la même chose que le moteur, jour par jour.
  const mehdi = client(WORLD, "mehdi");
  for (const d of E.agendaFor(WORLD, "mehdi", NOW).week.filter(x => x.kind === "seance")) {
    assert.equal(inPersonOf(mehdi, d), E.inPersonOn(mehdi, d.date, d.movedFrom || null), d.date);
  }
});
