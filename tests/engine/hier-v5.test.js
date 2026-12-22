// @ts-check
// Hier et les jours d'avant (VE-12) : séance, pesée, repas, forme notés ou corrigés après coup (engine/hier.js,
// engine/settle.js), séance oubliée ouverte, et fuseau du téléphone de l'élève (engine/fuseau.js).
// Trois trous trouvés en jouant douze semaines de vraie vie :
// - rien ne se corrigeait le lendemain : une pesée fausse faisait la cible, une séance faite restait « pas faite » ;
// - une séance laissée ouverte était « En cours » pour toujours ;
// - à Tokyo, mercredi 8 h était encore mardi.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { tsAt } from "../../src/lib/dates.js";
import { simulate } from "../../src/demo/simulate.js";
import { setClient, setDay } from "../../src/lib/store.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").SessionLog} SessionLog */
const TZ = "Europe/Paris";
/** @param {string} k @param {number} h @param {number} [m] @param {string} [tz] */
const T = (k, h, m = 0, tz = TZ) => tsAt(k, h, m, tz);
/** @param {unknown} s */
const sp = s => String(s).replace(/[\u00a0\u202f]/g, " ");
/** Jeudi 24 décembre 2026, 9 h : Julie n'a noté ni la séance de lundi 21, ni celle de mercredi 23. */
const JEUDI = T("2026-12-24", 9);
const LUNDI = "2026-12-21", MERCREDI = "2026-12-23";
/** @returns {World} */
const demo = () => E.syncWorld(simulate({ seed: 7, now: T(LUNDI, 9, 30) }), JEUDI);
/** @param {World} w @param {string} k @param {string} [id] @returns {any} */
const dayOf = (w, k, id = "julie") => E.daysOf(w, id)[k] || {};
/** @param {World} w @param {string} k @param {string} [id] @returns {SessionLog} */
const logOf = (w, k, id = "julie") => (dayOf(w, k, id).sessions || []).slice(-1)[0];
/** @param {World} w @param {string} k @param {number} now @param {string} [id] */
const agDay = (w, k, now, id = "julie") => { const a = E.agendaFor(w, id, now); assert.ok(a); const d = a.days.find(x => x.date === k); assert.ok(d, k); return d; };
/** Textes du fil arrivés entre deux mondes. @param {World} a @param {World} b */
const said = (a, b) => b.messages.filter(m => !a.messages.includes(m)).map(m => sp(m.text));
/** Séries prévues ce jour-là, telles que la feuille les propose. @param {World} w @param {string} k @param {number} now @param {any} [o] */
function planned(w, k, now, o = {}) {
  const p = E.pastPlan(w, { clientId: "julie", date: k, ...o }, now);
  assert.ok(p, `plan du ${k}`);
  return p.plan.items.flatMap(i => i.sets.map(s => ({ itemId: i.itemId, reps: s.reps, kg: s.kg, sec: s.sec, m: s.m })));
}
/** Aucune séance ouverte nulle part. @param {World} w @param {string} [id] */
const noneOpen = (w, id = "julie") => Object.values(E.daysOf(w, id)).every(d => !(d.sessions || []).some(l => l.status === "en_cours"));
/** @param {World} w @param {string} kind */
const decs = (w, kind) => w.decisions.filter(d => d.clientId === "julie" && d.kind === kind);

/* ================= Séance faite et pas notée ================= */

test("séance notée après coup : rangée à son jour, terminée, l'agenda et la suite du programme suivent", () => {
  const w = demo();
  assert.equal(agDay(w, LUNDI, JEUDI).status, "manquee");
  assert.equal(E.agendaFor(w, "julie", JEUDI)?.next?.name, "Séance B", "sans rien noter, la séance B glisse de jour en jour");
  const can = E.pastSessions(w, "julie", LUNDI, JEUDI);
  assert.deepEqual([can.ok, can.planned, can.list.find(s => s.id === can.pick)?.name], [true, true, "Séance B"]);

  const n = E.logPastSession(w, { clientId: "julie", date: LUNDI, sets: planned(w, LUNDI, JEUDI), rpe: 6, note: "Oubliée !" }, JEUDI);
  assert.notEqual(n, w);
  const log = logOf(n, LUNDI);
  assert.deepEqual([log.status, log.name, log.by, log.late], ["faite", "Séance B", "eleve", JEUDI]);
  assert.equal(log.endedAt, log.startedAt, "aucune durée inventée");
  assert.equal(E.activeMinutes(log), null);
  assert.ok(log.sets.every(s => E.todayOf(E.clientOf(n, "julie"), s.at) === LUNDI), "chaque série à son jour");
  assert.ok(noneOpen(n));
  assert.equal(E.sessionInProgress(n, "julie", JEUDI), null);
  assert.equal(dayOf(n, "2026-12-24").sessions?.length || 0, 0, "rien n'est noté aujourd'hui");
  // L'agenda : lundi est fait, mercredi attendait donc la séance C, et vendredi aussi.
  assert.equal(agDay(n, LUNDI, JEUDI).status, "faite");
  assert.equal(agDay(n, MERCREDI, JEUDI).name, "Séance C");
  assert.equal(E.agendaFor(n, "julie", JEUDI)?.next?.name, "Séance C");
  // « La séance B passe à mercredi » n'a plus lieu d'être ; ce qui a été dit de mercredi parle de la bonne séance.
  assert.deepEqual(decs(w, "seance_decalee").filter(d => d.data.date >= LUNDI).map(d => sp(d.title)), ["Séance B décalée à mercredi", "Séance B décalée à vendredi"]);
  assert.deepEqual(decs(n, "seance_decalee").filter(d => d.data.date >= LUNDI).map(d => sp(d.title)), ["Séance C décalée à vendredi"]);
  // Le fil le dit une fois, avec le jour, puis le mot de l'élève.
  assert.deepEqual(said(w, n), [
    "Séance faite lundi 21 décembre, notée après coup : Séance B, 14 séries + mobilité, effort 6/10. Un record : développé couché haltères 10 × 16 kg !",
    "Oubliée !",
  ]);
  assert.ok(n.messages.slice(-2).every(m => m.at === JEUDI));
  // Les hausses méritées ce jour-là sont décidées, comme si elle l'avait notée tout de suite.
  assert.ok(decs(n, "hausse_charge").some(d => d.data.logId === log.id && /Presse à cuisses/.test(d.title)));
  // Elle vient de noter quelque chose : elle n'est plus « à relancer » pour son silence.
  assert.equal(E.lastActivityAt(n, /** @type {any} */ (E.clientOf(n, "julie")), JEUDI), JEUDI);
  assert.equal(E.syncWorld(n, JEUDI), n, "plus rien à remettre d'accord");
});

test("séance notée après coup : exactement ce qu'on aurait eu en la notant le jour même", () => {
  const w = simulate({ seed: 7, now: T(LUNDI, 9, 30) }), soir = T(LUNDI, 18);
  let live = E.startSession(w, { clientId: "julie" }, soir);
  const plan = E.todayFor(live, "julie", soir);
  assert.ok(plan);
  const sets = plan.items.flatMap(i => i.sets.map(s => ({ itemId: i.itemId, reps: s.reps, kg: s.kg, sec: s.sec, m: s.m })));
  live = E.logSets(live, { clientId: "julie", sets }, soir + 1800000);
  live = E.syncWorld(E.finishSession(live, { clientId: "julie" }, soir + 3600000), JEUDI);
  const late = E.syncWorld(E.logPastSession(demo(), { clientId: "julie", date: LUNDI, sets }, JEUDI), JEUDI);
  const strip = (/** @type {World} */ x) => logOf(x, LUNDI).sets.map(({ at, ...s }) => s);
  assert.deepEqual(strip(late), strip(live), "mêmes séries, mêmes records");
  const days = (/** @type {World} */ x) => E.agendaFor(x, "julie", JEUDI)?.days.map(({ logId, ...d }) => d);
  assert.deepEqual(days(late), days(live), "même agenda");
  const targets = (/** @type {World} */ x) => [...E.nextTargets(x, "julie", E.programFor(x, "julie"), JEUDI)].map(([id, t]) => [id, t?.kg, t?.reps, t?.kind]);
  assert.deepEqual(targets(late), targets(live), "mêmes charges la prochaine fois");
  const words = (/** @type {World} */ x) => x.decisions.filter(d => d.clientId === "julie").map(d => `${d.kind} ${d.status} ${d.title}`).sort();
  assert.deepEqual(words(late), words(live), "mêmes décisions");
});

test("séance notée après coup, sans les chiffres : elle compte, elle ne monte aucune charge ; les chiffres peuvent venir ensuite", () => {
  const w = demo();
  const n = E.logPastSession(w, { clientId: "julie", date: LUNDI }, JEUDI);
  assert.equal(logOf(n, LUNDI).status, "faite");
  assert.equal(logOf(n, LUNDI).sets.length, 0);
  assert.equal(agDay(n, LUNDI, JEUDI).status, "faite");
  assert.deepEqual(said(w, n), ["Séance faite lundi 21 décembre, notée après coup : Séance B, sans les chiffres."]);
  assert.deepEqual(decs(n, "hausse_charge").filter(d => d.data.logId === logOf(n, LUNDI).id), []);
  // Deux séances le même jour : non ; celle-ci, avec ses chiffres : oui, et le fil ne garde que la bonne phrase.
  const can = E.pastSessions(n, "julie", LUNDI, JEUDI);
  assert.deepEqual([can.ok, can.log?.id, can.list.length], [true, logOf(n, LUNDI).id, 1]);
  const m = E.logPastSession(n, { clientId: "julie", date: LUNDI, sets: planned(n, LUNDI, JEUDI) }, JEUDI + 60000);
  assert.equal(dayOf(m, LUNDI).sessions.length, 1);
  assert.equal(logOf(m, LUNDI).sets.length, 17);
  assert.deepEqual(m.messages.filter(x => x.ref && x.ref.id === logOf(m, LUNDI).id).map(x => sp(x.text)),
    ["Séance faite lundi 21 décembre, notée après coup : Séance B, 14 séries + mobilité. Un record : développé couché haltères 10 × 16 kg !"]);
  assert.equal(E.pastSessions(m, "julie", LUNDI, JEUDI).ok, false, "une séance déjà notée ne se note pas deux fois");
  assert.equal(E.logPastSession(m, { clientId: "julie", date: LUNDI, sets: planned(w, MERCREDI, JEUDI) }, JEUDI), m);
});

test("séance notée après coup : jusqu'à sept jours en arrière, jamais avant l'arrivée, jamais demain", () => {
  const w = demo();
  assert.deepEqual(E.backDays(w, "julie", JEUDI), ["2026-12-23", "2026-12-22", "2026-12-21", "2026-12-20", "2026-12-19", "2026-12-18", "2026-12-17"]);
  for (const k of ["2026-12-16", "2026-12-25", "2027-02-30", "hier", "", null, undefined, 12]) {
    assert.equal(E.logPastSession(w, { clientId: "julie", date: k }, JEUDI), w, String(k));
    assert.equal(E.pastSessions(w, "julie", /** @type {any} */ (k), JEUDI).ok, false, String(k));
  }
  // Un jour de repos : la prochaine séance du programme est proposée, on peut en choisir une autre.
  const r = E.pastSessions(w, "julie", "2026-12-22", JEUDI);
  assert.deepEqual([r.ok, r.planned, r.list.length], [true, false, 3]);
  const c = E.logPastSession(w, { clientId: "julie", date: "2026-12-22", sessionId: r.list[2].id }, JEUDI);
  assert.equal(logOf(c, "2026-12-22").name, "Séance C");
  assert.equal(E.logPastSession(w, { clientId: "julie", date: "2026-12-22", sessionId: "autre" }, JEUDI), w);
  // Arrivée mardi : lundi n'existe pas pour elle.
  const late = setClient(w, "julie", x => ({ ...x, since: "2026-12-22" }));
  assert.deepEqual(E.backDays(late, "julie", JEUDI), ["2026-12-23", "2026-12-22"]);
  assert.equal(E.logPastSession(late, { clientId: "julie", date: LUNDI }, JEUDI), late);
});

test("séance notée après coup : jamais une séance d'aujourd'hui, et la séance en cours aujourd'hui n'est pas touchée", () => {
  const w = E.startSession(demo(), { clientId: "julie" }, JEUDI);
  const live = E.sessionInProgress(w, "julie", JEUDI);
  assert.ok(live);
  const sets = planned(w, LUNDI, JEUDI + 60000);
  const n = E.logPastSession(w, { clientId: "julie", date: LUNDI, sets }, JEUDI + 60000);
  assert.equal(logOf(n, LUNDI).status, "faite");
  assert.deepEqual(logOf(n, "2026-12-24"), logOf(w, "2026-12-24"), "la séance ouverte reste telle quelle");
  assert.equal(E.sessionInProgress(n, "julie", JEUDI + 60000)?.log.id, live.log.id);
  // Pour le jour même, tant qu'elle est ouverte : c'est elle qu'on termine.
  assert.equal(E.pastSessions(w, "julie", "2026-12-24", JEUDI + 60000).ok, false);
});

test("déjà faite aujourd'hui, sans l'app : notée d'un coup, finie, sans heure ni durée", () => {
  const now = T("2026-12-25", 20), w = E.syncWorld(demo(), now);
  const n = E.logPastSession(w, { clientId: "julie", date: "2026-12-25", sets: planned(w, "2026-12-25", now) }, now);
  assert.equal(logOf(n, "2026-12-25").status, "faite");
  assert.ok(logOf(n, "2026-12-25").sets.every(s => s.at <= now), "rien dans le futur");
  assert.match(said(w, n)[0], /^Séance faite, notée après coup : Séance B, 14 séries \+ mobilité\./);
  assert.equal(E.todayFor(n, "julie", now)?.kind, "faite");
  // Douleur forte aujourd'hui : l'app dit repos, elle ne change pas d'avis par ce chemin.
  const hurt = E.reportPain(w, { clientId: "julie", zone: "genou", score: 9 }, now);
  assert.equal(E.logPastSession(hurt, { clientId: "julie", date: "2026-12-25" }, now), hurt);
});

test("séance faite quand même un jour malade ou de douleur forte : le fait est noté, aucune charge n'en monte", () => {
  for (const spoil of [
    (/** @type {World} */ w) => E.setSick(w, { clientId: "julie", sick: true }, T(MERCREDI, 8)),
    (/** @type {World} */ w) => E.reportPain(w, { clientId: "julie", zone: "genou", score: 9 }, T(MERCREDI, 8)),
    (/** @type {World} */ w) => E.reportAlert(w, { clientId: "julie", kind: "malaise" }, T(MERCREDI, 8)),
  ]) {
    const w = E.syncWorld(spoil(E.syncWorld(simulate({ seed: 7, now: T(LUNDI, 9, 30) }), T(MERCREDI, 8))), JEUDI);
    const n = E.logPastSession(w, { clientId: "julie", date: MERCREDI, sets: planned(w, MERCREDI, JEUDI) }, JEUDI);
    const log = logOf(n, MERCREDI);
    assert.equal(log.status, "faite");
    assert.notEqual(log.mode, "normale");
    assert.deepEqual(decs(n, "hausse_charge").filter(d => d.data.logId === log.id), []);
    assert.deepEqual(dayOf(n, MERCREDI).readiness, dayOf(w, MERCREDI).readiness, "la douleur notée reste");
    assert.deepEqual(dayOf(n, MERCREDI).alerts, dayOf(w, MERCREDI).alerts, "l'alerte reste");
    assert.equal(dayOf(n, MERCREDI).sick, dayOf(w, MERCREDI).sick);
  }
});

test("séance commencée mercredi et jamais terminée : on la complète, elle garde ses séries et son heure", () => {
  const t = T(MERCREDI, 18);
  let w = E.syncWorld(simulate({ seed: 7, now: T(LUNDI, 9, 30) }), t);
  w = E.startSession(w, { clientId: "julie" }, t);
  const it = E.todayFor(w, "julie", t)?.items[3];
  assert.ok(it);
  w = E.syncWorld(E.logSet(w, { clientId: "julie", itemId: it.itemId, reps: 12, kg: 70 }, t + 600000), JEUDI);
  assert.equal(E.unfinishedSessions(w, "julie", JEUDI).length, 1);
  const p = E.pastPlan(w, { clientId: "julie", date: MERCREDI }, JEUDI);
  assert.ok(p && p.resumed && p.log.sets.length === 1);
  const n = E.logPastSession(w, { clientId: "julie", date: MERCREDI, sets: [{ itemId: it.itemId, reps: 11, kg: 70 }] }, JEUDI);
  const log = logOf(n, MERCREDI);
  assert.deepEqual([log.status, log.sets.length, log.late, log.startedAt, dayOf(n, MERCREDI).sessions.length], ["faite", 2, undefined, t, 1]);
  assert.ok(E.activeMinutes(log), "elle a une vraie heure de début : sa durée reste");
  assert.equal(E.unfinishedSessions(n, "julie", JEUDI).length, 0);
  // Lancée par erreur, sans une seule série : noter une autre séance ce jour-là la ferme.
  let e = E.startSession(E.syncWorld(simulate({ seed: 7, now: T(LUNDI, 9, 30) }), t), { clientId: "julie" }, t);
  e = E.syncWorld(e, JEUDI);
  const other = E.pastSessions(e, "julie", MERCREDI, JEUDI).list.find(s => s.name === "Séance C");
  const m = E.logPastSession(e, { clientId: "julie", date: MERCREDI, sessionId: other?.id }, JEUDI);
  assert.deepEqual(dayOf(m, MERCREDI).sessions.map((/** @type {SessionLog} */ l) => [l.name, l.status]), [["Séance B", "abandonnee"], ["Séance C", "faite"]]);
  assert.ok(noneOpen(m));
});

test("première séance d'un élève en Essentiel, notée le lendemain : la version découverte de ce jour-là", () => {
  const t = T("2026-12-22", 15), now = T(MERCREDI, 9);
  let w = E.addClient(demo(), { id: "zoe", firstName: "Zoé", level: "essentiel", templateId: "tpl-fullbody-debutant" }, t);
  assert.ok(E.clientOf(w, "zoe") && E.programFor(w, "zoe"));
  const there = E.acceptInvite(w, { clientId: "zoe", code: E.clientOf(w, "zoe")?.invite?.code }, t);
  assert.notEqual(there, w);
  w = E.syncWorld(there, now);
  const at22 = E.todayFor(w, "zoe", t + 60000);
  const p = E.pastPlan(w, { clientId: "zoe", date: "2026-12-22" }, now);
  assert.ok(p && at22, "le programme a commencé ce jour-là, à 15 h");
  assert.equal(at22.discovery, true);
  assert.equal(p.plan.discovery, true);
  assert.deepEqual(p.plan.items.map(i => [i.name, i.sets.length]), at22.items.map(i => [i.name, i.sets.length]));
  const n = E.logPastSession(w, { clientId: "zoe", date: "2026-12-22" }, now);
  assert.equal(agDay(n, "2026-12-22", now, "zoe").status, "faite", "comptée par l'agenda, même le jour où le programme a commencé");
  assert.equal(E.agendaFor(n, "zoe", now)?.today.first, undefined, "ce n'est plus sa première séance");
  // Comme si elle l'avait faite avec l'app ce jour-là.
  const live = E.syncWorld(E.finishSession(E.startSession(there, { clientId: "zoe" }, t + 60000), { clientId: "zoe", blank: true }, t + 1200000), now);
  assert.equal(agDay(live, "2026-12-22", now, "zoe").status, "faite");
  assert.deepEqual(E.agendaFor(n, "zoe", now)?.next, E.agendaFor(live, "zoe", now)?.next);
});

test("reprise après une coupure : la séance d'hier la porte, celle d'aujourd'hui suit", () => {
  // Trois semaines sans rien, puis une séance faite hier et pas notée.
  const back = "2027-01-11", now = T("2027-01-12", 9);
  const w = E.syncWorld(simulate({ seed: 7, now: T(LUNDI, 9, 30) }), now);
  const p = E.pastPlan(w, { clientId: "julie", date: back }, now);
  assert.ok(p && p.plan.reprise, "hier, c'était la reprise : une série de moins, des charges plus légères");
  const n = E.logPastSession(w, { clientId: "julie", date: back, sets: planned(w, back, now) }, now);
  assert.ok(logOf(n, back).reprise);
  const up = decs(n, "hausse_charge").filter(d => d.data.logId === logOf(n, back).id);
  assert.ok(up.length && up.every(d => /^Reprise réussie à /.test(d.why)), "la charge remonte doucement vers celle d'avant, comme après une séance notée le jour même");
  // Notée, elle compte comme la première séance de la reprise : la semaine prudente part d'hier, pas d'aujourd'hui.
  const c = E.clientOf(n, "julie");
  assert.ok(c && E.repriseOf(E.daysOf(n, "julie"), "2027-01-13"));
  assert.deepEqual(E.repriseOf(E.daysOf(n, "julie"), "2027-01-13")?.days, E.repriseOf(E.daysOf(w, "julie"), back)?.days);
});

test("annuler rend exactement l'état d'avant : le monde reçu n'est jamais modifié", () => {
  const w = demo(), copy = JSON.stringify(w);
  const n = E.logPastSession(w, { clientId: "julie", date: LUNDI, sets: planned(w, LUNDI, JEUDI), rpe: 8 }, JEUDI);
  E.dropPastSession(n, { clientId: "julie", date: LUNDI, logId: logOf(n, LUNDI).id }, JEUDI);
  E.setPastWeight(n, { clientId: "julie", date: LUNDI, kg: 60 }, JEUDI);
  assert.equal(JSON.stringify(w), copy);
});

test("retirer une séance notée après coup : l'agenda, le fil et les hausses reviennent ; une séance faite avec l'app ne se retire pas", () => {
  const w = demo();
  const n = E.logPastSession(w, { clientId: "julie", date: LUNDI, sets: planned(w, LUNDI, JEUDI), note: "Super" }, JEUDI);
  const d = E.dropPastSession(n, { clientId: "julie", date: LUNDI, logId: logOf(n, LUNDI).id }, JEUDI);
  assert.equal(dayOf(d, LUNDI).sessions.length, 0);
  assert.equal(agDay(d, LUNDI, JEUDI).status, "manquee");
  const key = (/** @type {World} */ x) => x.decisions.map(y => `${y.id} ${y.status} ${y.title}`).sort();
  assert.deepEqual(key(d), key(w));
  assert.deepEqual(said(w, d), ["Super"], "le mot de l'élève reste dans le fil, la séance n'y est plus");
  assert.equal(d.messages[d.messages.length - 1].ref, undefined);
  const real = Object.entries(E.daysOf(w, "julie")).find(([k, x]) => k >= "2026-12-17" && (x.sessions || []).some(l => l.by === "eleve" && l.status === "faite"));
  assert.ok(real);
  assert.equal(E.dropPastSession(w, { clientId: "julie", date: real[0], logId: /** @type {any} */ (real[1].sessions)[0].id }, JEUDI), w);
});

/* ================= Corriger une séance terminée ================= */

/** Julie fait la séance prévue ce jour-là avec l'app. @param {World} w @param {string} k @param {(s: any, i: any) => any} [how] */
function doSession(w, k, how = s => s) {
  const t = T(k, 18);
  let x = E.startSession(E.syncWorld(w, t), { clientId: "julie", id: `log_${k}` }, t);
  const plan = E.todayFor(x, "julie", t);
  assert.ok(plan && plan.log, k);
  let i = 0;
  const sets = plan.items.flatMap(it => it.sets.map(s => how({ itemId: it.itemId, reps: s.reps, kg: s.kg, sec: s.sec, m: s.m, at: t + ++i * 60000 }, it)));
  x = E.logSets(x, { clientId: "julie", sets }, t + 3000000);
  return E.finishSession(x, { clientId: "julie", rpe: 6 }, t + 3600000);
}
const BASE = () => simulate({ seed: 7, now: T(LUNDI, 9, 30) });
/** Série d'un exercice (par nom) d'une séance. @param {World} w @param {string} k @param {RegExp} name @param {number} n */
function setAt(w, k, name, n) {
  const l = logOf(w, k), p = E.programFor(w, "julie");
  const it = p?.sessions.find(s => s.id === l.sessionId)?.blocks.flatMap(b => b.items).find(x => name.test(x.name));
  const s = l.sets.find(x => x.itemId === it?.id && x.set === n);
  assert.ok(it && s, `${name} ${n}`);
  return { clientId: "julie", date: k, logId: l.id, itemId: it.id, set: n, cur: s, item: it };
}

test("charge tapée de travers (200 au lieu de 70 kg), corrigée le lendemain : records, hausses, courbe et fil disent la vérité", () => {
  const press = /Presse à cuisses/;
  const good = E.syncWorld(doSession(BASE(), LUNDI, (s, it) => (press.test(it.name) ? { ...s, kg: 70 } : s)), T("2026-12-22", 9));
  const bad = E.syncWorld(doSession(BASE(), LUNDI, (s, it) => (press.test(it.name) ? { ...s, kg: s.at < T(LUNDI, 18, 5) ? 200 : 70 } : s)), T("2026-12-22", 9));
  const f = setAt(bad, LUNDI, press, 1);
  assert.deepEqual([f.cur.kg, f.cur.pr], [200, true], "200 kg : un faux record");
  const now = T("2026-12-22", 9, 5);
  const n = E.fixPastSet(bad, { ...f, patch: { kg: 70 } }, now);
  const strip = (/** @type {World} */ x) => logOf(x, LUNDI).sets;
  assert.deepEqual(strip(n), strip(good), "mêmes séries et mêmes records que si la bonne charge avait été tapée tout de suite");
  const raises = (/** @type {World} */ x) => x.decisions.filter(d => d.clientId === "julie" && d.family === "progression" && d.data.date === LUNDI).map(d => `${d.kind} ${d.status} ${d.title}`).sort();
  assert.deepEqual(raises(n), raises(good), "et mêmes hausses");
  assert.notDeepEqual(raises(bad), raises(good));
  const next = (/** @type {World} */ x) => [...E.nextTargets(x, "julie", E.programFor(x, "julie"), now)].map(([id, t]) => [id, t?.kg, t?.reps, t?.kind]);
  assert.deepEqual(next(n), next(good), "mêmes charges la prochaine fois");
  // Le fil : la phrase de lundi cite le bon record, et une phrase courte prévient le coach, une seule fois.
  const event = (/** @type {World} */ x) => sp(x.messages.find(m => m.ref && m.ref.id === f.logId && /^Séance faite/.test(m.text))?.text);
  assert.match(event(bad), /200 kg/);
  assert.equal(event(n), event(good));
  assert.deepEqual(said(bad, n).filter(t => !/^Séance faite/.test(t)), ["Julie a corrigé sa séance du lundi 21 décembre."]);
  const again = E.fixPastSet(n, { ...f, patch: { reps: 11 } }, now + 60000);
  assert.deepEqual(said(n, again).filter(t => /a corrigé/.test(t)), [], "une fois par jour suffit");
  assert.equal(E.fixPastSet(again, { ...f, patch: { reps: 11 } }, now + 90000), again, "même valeur : rien ne bouge");
});

test("record annoncé à tort sur une séance suivante : la correction du premier jour le remet à sa place", () => {
  const press = /Presse à cuisses/;
  // Lundi : 200 kg tapés par erreur ; la même séance revient une semaine après.
  const bad = doSession(BASE(), LUNDI, (s, it) => (press.test(it.name) ? { ...s, kg: 200 } : s));
  const w = E.syncWorld(doSession(doSession(doSession(bad, MERCREDI), "2026-12-25"), "2026-12-28", (s, it) => (press.test(it.name) ? { ...s, kg: 72.5 } : s)), T("2026-12-28", 21));
  assert.equal(logOf(w, "2026-12-28").name, "Séance B");
  assert.equal(setAt(w, "2026-12-28", press, 1).cur.pr, undefined, "72,5 kg n'est pas un record à côté de 200 kg");
  let n = w;
  for (const i of [1, 2, 3]) n = E.fixPastSet(n, { ...setAt(n, LUNDI, press, i), patch: { kg: 67.5 } }, T("2026-12-28", 21, 5));
  assert.equal(setAt(n, "2026-12-28", press, 1).cur.pr, true, "avec 67,5 kg lundi, 72,5 kg en est un");
  const event = (/** @type {World} */ x) => sp(x.messages.find(m => m.ref && m.ref.id === "log_2026-12-28")?.text);
  assert.doesNotMatch(event(w), /presse à cuisses/);
  assert.match(event(n), /presse à cuisses 10 × 72,5 kg/, "et le fil le dit");
});

test("série oubliée ajoutée le lendemain, série en trop enlevée", () => {
  const press = /Presse à cuisses/;
  const w = E.syncWorld(doSession(BASE(), LUNDI), T("2026-12-22", 9)), f = setAt(w, LUNDI, press, 3), now = T("2026-12-22", 9, 5);
  const less = E.fixPastSet(w, { ...f, patch: null }, now);
  assert.equal(logOf(less, LUNDI).sets.length, 16);
  const more = E.addPastSet(less, { clientId: "julie", date: LUNDI, logId: f.logId, itemId: f.itemId, reps: 12, kg: 67.5, feel: "dur" }, now);
  const s = logOf(more, LUNDI).sets.filter(x => x.itemId === f.itemId);
  assert.deepEqual(s.map(x => [x.set, x.reps, x.kg]), [[1, 12, 67.5], [2, 12, 67.5], [3, 12, 67.5]]);
  assert.equal(E.todayOf(E.clientOf(more, "julie"), s[2].at), LUNDI);
  assert.deepEqual([logOf(more, LUNDI).status, logOf(more, LUNDI).endedAt], ["faite", logOf(w, LUNDI).endedAt]);
  assert.match(sp(more.messages.find(m => m.ref && m.ref.id === f.logId)?.text), /14 séries \+ mobilité/);
  assert.match(sp(less.messages.find(m => m.ref && m.ref.id === f.logId)?.text), /13 séries \+ mobilité/);
  for (const bad of [{ reps: -1 }, { reps: 12, kg: 900 }, { itemId: "nope", reps: 5 }, {}]) assert.equal(E.addPastSet(w, { clientId: "julie", date: LUNDI, logId: f.logId, itemId: f.itemId, ...bad }, now), w);
});

test("exercices oubliés d'une séance terminée ou arrêtée : on la complète, elle garde son heure, son ressenti et sa phrase", () => {
  const now = T("2026-12-22", 9), w0 = E.syncWorld(BASE(), T(LUNDI, 18));
  // Terminée avec les trois premiers exercices seulement.
  const w = E.syncWorld((() => {
    const t = T(LUNDI, 18);
    let x = E.startSession(w0, { clientId: "julie", id: "courte" }, t);
    const p = E.todayFor(x, "julie", t);
    assert.ok(p);
    let i = 0;
    x = E.logSets(x, { clientId: "julie", sets: p.items.slice(0, 4).flatMap(it => it.sets.map(s => ({ itemId: it.itemId, reps: s.reps, kg: s.kg, sec: s.sec, at: t + ++i * 60000 }))) }, t + 1200000);
    return E.finishSession(x, { clientId: "julie", rpe: 8 }, t + 1500000);
  })(), now);
  const id = "courte", log = logOf(w, LUNDI);
  assert.equal(E.pastSessions(w, "julie", LUNDI, now).ok, false);
  assert.equal(E.pastSessions(w, "julie", LUNDI, now, id).ok, true);
  const p = E.pastPlan(w, { clientId: "julie", date: LUNDI, logId: id }, now);
  assert.ok(p && p.resumed);
  const missing = p.plan.items.filter(i => !p.log.sets.some(s => s.itemId === i.itemId));
  assert.ok(missing.length >= 3);
  const n = E.logPastSession(w, { clientId: "julie", date: LUNDI, logId: id, sets: missing.flatMap(i => i.sets.map(s => ({ itemId: i.itemId, reps: s.reps, kg: s.kg, sec: s.sec }))) }, now);
  const done = logOf(n, LUNDI);
  assert.deepEqual([done.status, done.startedAt, done.endedAt, done.rpe, done.late, dayOf(n, LUNDI).sessions.length], ["faite", log.startedAt, log.endedAt, 8, undefined, 1]);
  assert.equal(done.sets.length, 17);
  assert.deepEqual(n.messages.filter(m => m.ref && m.ref.id === id).map(m => sp(m.text).replace(/ Un record.*$/, "")), ["Séance faite : Séance B, 14 séries + mobilité en 25 min, effort 8/10.", "Julie a corrigé sa séance du lundi 21 décembre."]);
  // Arrêtée pour une douleur forte : elle ne se complète pas.
  const t = T(LUNDI, 18), hurt = E.syncWorld(E.reportPain(E.startSession(w0, { clientId: "julie", id: "mal" }, t), { clientId: "julie", zone: "genou", score: 9 }, t + 60000), now);
  assert.equal(E.pastSessions(hurt, "julie", LUNDI, now, "mal").ok, false);
  assert.equal(E.logPastSession(hurt, { clientId: "julie", date: LUNDI, logId: "mal", sets: [] }, now), hurt);
  assert.equal(E.logPastSession(w, { clientId: "julie", date: LUNDI, logId: "autre" }, now), w);
});

test("ce qui ne se corrige pas : au-delà de sept jours, une séance notée par le coach, une séance en cours ; en solo, aucun message", () => {
  const w = E.syncWorld(doSession(BASE(), LUNDI), T("2026-12-22", 9)), f = setAt(w, LUNDI, /Presse à cuisses/, 1);
  assert.equal(E.fixPastSet(w, { ...f, patch: { kg: 50 } }, T("2026-12-29", 9)), w, "huit jours");
  assert.notEqual(E.fixPastSet(w, { ...f, patch: { kg: 50 } }, T("2026-12-28", 9)), w, "sept jours");
  const coach = setDay(w, "julie", LUNDI, d => ({ ...d, sessions: (d.sessions || []).map(l => ({ ...l, by: /** @type {'coach'} */ ("coach") })) }));
  assert.equal(E.fixPastSet(coach, { ...f, patch: { kg: 50 } }, T("2026-12-22", 9)), coach);
  assert.equal(E.fixableLog(coach, "julie", LUNDI, f.logId, T("2026-12-22", 9)), null);
  const live = E.startSession(BASE(), { clientId: "julie", id: "vif" }, T(LUNDI, 18));
  assert.equal(E.fixableLog(live, "julie", LUNDI, "vif", T(LUNDI, 18, 10)), null);
  const solo = { ...w, coach: null };
  assert.deepEqual(said(solo, E.fixPastSet(solo, { ...f, patch: { kg: 50 } }, T("2026-12-22", 9))).filter(t => /a corrigé/.test(t)), []);
  // Le jour même : le coach lit la bonne valeur, pas besoin d'un message de plus.
  const same = doSession(BASE(), LUNDI);
  assert.deepEqual(said(same, E.fixPastSet(same, { ...f, patch: { kg: 50 } }, T(LUNDI, 20))).filter(t => /a corrigé/.test(t)), []);
});

/* ================= Pesée, repas, forme, douleur, habitude ================= */

test("pesée fausse corrigée le lendemain : moyenne, cible, alerte et proposition du bilan suivent ; annuler rend l'état d'avant", () => {
  const now = T(MERCREDI, 8, 5);
  const w = E.syncWorld(BASE(), now), c = E.clientOf(w, "julie");
  const target = (/** @type {World} */ x) => E.targetFor(/** @type {any} */ (E.clientOf(x, "julie")), E.daysOf(x, "julie"), MERCREDI, { program: E.programFor(x, "julie") });
  // Mardi matin : 36,9 au lieu de 63,9.
  const bad = E.logWeight(w, { clientId: "julie", kg: 36.9 }, T("2026-12-22", 8));
  const good = E.logWeight(w, { clientId: "julie", kg: 63.9 }, T("2026-12-22", 8));
  assert.notDeepEqual(target(bad), target(good), "la pesée fausse faisait la cible");
  const n = E.setPastWeight(bad, { clientId: "julie", date: "2026-12-22", kg: 63.9 }, now);
  assert.deepEqual([dayOf(n, "2026-12-22").weight.kg, dayOf(n, "2026-12-22").weight.late], [63.9, now]);
  assert.deepEqual(target(n), target(good));
  const m = (/** @type {World} */ x) => { const { lastActivityAt, ...rest } = E.metrics(/** @type {any} */ (c), E.daysOf(x, "julie"), "2026-12-17", MERCREDI); return JSON.stringify(rest); };
  assert.notEqual(m(bad), m(good));
  assert.equal(m(n), m(good));
  assert.equal(dayOf(n, MERCREDI).weight, undefined, "rien n'est noté aujourd'hui");
  assert.equal(E.setPastWeight(n, { clientId: "julie", date: "2026-12-22", kg: 63.9 }, now), n, "même valeur : rien ne bouge");
  // Retirée : le jour n'a plus de pesée.
  assert.equal(dayOf(E.setPastWeight(n, { clientId: "julie", date: "2026-12-22", kg: null }, now), "2026-12-22").weight, undefined);
  for (const kg of [0, 12, 900, "70", NaN, undefined]) assert.equal(E.setPastWeight(bad, { clientId: "julie", date: "2026-12-22", kg }, now), bad);
  assert.equal(E.setPastWeight(bad, { clientId: "julie", date: "2026-12-10", kg: 70 }, now), bad, "au-delà de sept jours");
});

test("pesée corrigée : le coach n'a une phrase que si ce qu'il lisait change, et seulement si le poids est partagé", () => {
  // Une fausse perte rapide : 62,9 lundi, puis 60,4 mardi (possible, donc comptée), contre 64,6 il y a trois semaines.
  const now = T(MERCREDI, 8);
  let w = E.syncWorld(BASE(), now);
  w = setClient(w, "julie", c => ({ ...c, consent: /** @type {any} */ ({ ...c.consent, corps: true }) }));
  const wipe = (/** @type {World} */ x) => { let y = x; for (const k of ["2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20", LUNDI, "2026-12-22", MERCREDI]) y = setDay(y, "julie", k, ({ weight, ...d }) => /** @type {any} */ (d)); return y; };
  w = wipe(w);
  for (const k of ["2026-11-27", "2026-11-30"]) w = setDay(w, "julie", k, d => ({ ...d, weight: { kg: 64.6, at: T(k, 8) } }));
  w = setDay(setDay(w, "julie", LUNDI, d => ({ ...d, weight: { kg: 62.9, at: T(LUNDI, 8) } })), "julie", "2026-12-22", d => ({ ...d, weight: { kg: 60.4, at: T("2026-12-22", 8) } }));
  assert.ok(E.rapidLoss(E.daysOf(w, "julie"), MERCREDI), "62,9 puis 60,4 : une perte qui alerte");
  const n = E.setPastWeight(w, { clientId: "julie", date: "2026-12-22", kg: 62.9 }, now);
  assert.equal(E.rapidLoss(E.daysOf(n, "julie"), MERCREDI), null);
  assert.deepEqual(said(w, n), ["Julie a corrigé sa pesée du mardi 22 décembre."]);
  const hidden = setClient(w, "julie", c => ({ ...c, consent: /** @type {any} */ ({ ...c.consent, corps: false }) }));
  assert.deepEqual(said(hidden, E.setPastWeight(hidden, { clientId: "julie", date: "2026-12-22", kg: 62.9 }, now)), []);
  // Rien ne change pour le coach : pas de message. Une pesée ajoutée (pas corrigée) : pas de message non plus.
  assert.deepEqual(said(n, E.setPastWeight(n, { clientId: "julie", date: "2026-12-22", kg: 62.8 }, now)), []);
  assert.deepEqual(said(n, E.setPastWeight(n, { clientId: "julie", date: "2026-12-19", kg: 63 }, now)), []);
});

test("bilan pas encore validé : ses propositions lisent les pesées corrigées ; un bilan validé ne bouge pas", () => {
  // Antoine se pèse tous les jours ; son bilan de la semaine du 14 est à valider, avec une proposition de calories.
  const now = T(LUNDI, 9, 40), w = E.syncWorld(BASE(), now);
  const chk = w.checkins.find(c => c.clientId === "antoine" && c.status === "a_valider");
  assert.ok(chk && chk.week === "2026-12-14" && chk.proposals.length === 1);
  const all = (/** @type {World} */ x) => (x.checkins.find(c => c.id === chk.id)?.proposals || []).map(id => { const d = x.decisions.find(y => y.id === id); return sp(`${d?.kind} ${d?.title} ${d?.why} ${JSON.stringify(d?.data)}`); });
  const week = E.backDays(w, "antoine", now).filter(k => k >= chk.week && dayOf(w, k, "antoine").weight);
  assert.equal(week.length, 7);
  let up = w;
  for (const k of week) up = E.setPastWeight(up, { clientId: "antoine", date: k, kg: dayOf(w, k, "antoine").weight.kg - 6 }, now);
  assert.notDeepEqual(all(up), all(w), "les propositions lisent les nouvelles pesées");
  const ids = new Set(up.checkins.find(c => c.id === chk.id)?.proposals);
  for (const d of up.decisions) if (d.clientId === "antoine" && d.status === "proposee" && d.data?.week === undefined && /_2026-12-14$/.test(d.id)) assert.ok(ids.has(d.id), "aucune proposition orpheline");
  let back = up;
  for (const k of week) back = E.setPastWeight(back, { clientId: "antoine", date: k, kg: dayOf(w, k, "antoine").weight.kg }, now);
  assert.deepEqual(all(back), all(w), "remises, elles rendent les mêmes propositions");
  assert.equal(E.syncWorld(back, now), back);
  // Validé : le bilan envoyé reste ce que le coach a envoyé.
  const done = E.validateCheckin(w, { checkinId: chk.id, summary: "Bravo" }, now);
  assert.notEqual(done, w);
  const after = E.setPastWeight(done, { clientId: "antoine", date: "2026-12-20", kg: 75 }, now + 60000);
  assert.deepEqual(after.checkins.find(c => c.id === chk.id), done.checkins.find(c => c.id === chk.id));
});

test("repas et habitude d'hier : à leur jour, sans heure inventée ; ceux d'aujourd'hui ne bougent pas", () => {
  const now = JEUDI, w = setClient(demo(), "julie", c => ({ ...c, nutrition: "macros", habits: c.habits.length ? c.habits : ["10 000 pas"] }));
  const today = dayOf(w, "2026-12-24");
  const n = E.logPastMeal(w, { clientId: "julie", date: MERCREDI, text: "une pizza entière", moment: "soir" }, now);
  const meal = dayOf(n, MERCREDI).meals.slice(-1)[0];
  assert.deepEqual([meal.label, meal.late, meal.moment, E.mealMoment(meal, TZ)], ["une pizza entière", now, "soir", "soir"]);
  assert.ok(meal.kcal > 0);
  assert.equal(E.mealMoment(dayOf(E.logPastMeal(w, { clientId: "julie", date: MERCREDI, text: "deux œufs" }, now), MERCREDI).meals.slice(-1)[0], TZ), null, "moment pas dit : rien d'inventé");
  assert.equal((dayOf(n, "2026-12-24").meals || []).length, (today.meals || []).length);
  assert.deepEqual(n.decisions.filter(d => d.kind === "journee_recalculee"), w.decisions.filter(d => d.kind === "journee_recalculee"));
  const gone = E.dropPastMeal(n, { clientId: "julie", date: MERCREDI, mealId: meal.id }, now);
  assert.equal((dayOf(gone, MERCREDI).meals || []).length, (dayOf(w, MERCREDI).meals || []).length);
  assert.equal(E.logPastMeal(w, { clientId: "julie", date: "2026-12-24", text: "pizza" }, now), w, "aujourd'hui : la commande de tous les jours");
  assert.equal(E.logPastMeal(w, { clientId: "julie", date: MERCREDI, text: "zzzz" }, now), w);
  const habit = E.clientOf(w, "julie")?.habits[0];
  assert.equal(dayOf(E.setPastHabit(w, { clientId: "julie", date: MERCREDI, habit, done: true }, now), MERCREDI).habits[/** @type {string} */ (habit)], true);
});

test("forme d'hier notée après coup : jamais une réponse sur la douleur, jamais une douleur effacée", () => {
  const w = E.reportPain(E.syncWorld(BASE(), T("2026-12-22", 9)), { clientId: "julie", zone: "genou", score: 6 }, T("2026-12-22", 9));
  const now = JEUDI, x = E.syncWorld(w, now), R = E.rulesOf(x, "julie");
  assert.equal(E.painToFollow(E.daysOf(x, "julie"), "2026-12-24", R)?.zone, "genou");
  // Mercredi : seulement la nuit. La douleur de mardi reste à suivre aujourd'hui.
  const n = E.setPastForm(x, { clientId: "julie", date: MERCREDI, sleep: 1 }, now);
  assert.deepEqual([dayOf(n, MERCREDI).readiness.sleep, dayOf(n, MERCREDI).readiness.pain, dayOf(n, MERCREDI).readiness.late], [1, undefined, now]);
  assert.equal(E.painToFollow(E.daysOf(n, "julie"), "2026-12-24", R)?.zone, "genou", "une nuit notée après coup ne dit pas que le genou va mieux");
  // Mardi, avec sa douleur : la nuit s'ajoute, la douleur reste.
  const m = E.setPastForm(x, { clientId: "julie", date: "2026-12-22", sleep: 2, energy: 1 }, now);
  assert.deepEqual([dayOf(m, "2026-12-22").readiness.pain.score, dayOf(m, "2026-12-22").readiness.sleep], [6, 2]);
  // « Aucune douleur mercredi », dit clairement : le suivi s'arrête là.
  assert.equal(E.painToFollow(E.daysOf(E.reportPastPain(x, { clientId: "julie", date: MERCREDI, score: 0 }, now), "julie"), "2026-12-24", R), null);
  assert.equal(E.reportPastPain(x, { clientId: "julie", date: "2026-12-22", score: 0 }, now), x, "jamais sur une douleur déjà notée");
  for (const bad of [{ sleep: 4 }, { energy: 0 }, {}, { sleep: "bien" }, { sleepH: 40 }]) assert.equal(E.setPastForm(x, { clientId: "julie", date: MERCREDI, ...bad }, now), x);
});

test("douleur d'hier dite aujourd'hui : à son jour, suivie, dite au coach, et la séance de ce jour-là ne monte plus la zone", () => {
  const now = T("2026-12-22", 9), w = E.syncWorld(doSession(BASE(), LUNDI), now);
  const legs = (/** @type {World} */ x) => decs(x, "hausse_charge").filter(d => d.data.date === LUNDI && /Presse|Fentes/.test(d.title)).map(d => sp(d.title));
  assert.ok(legs(w).length, "la presse montait");
  const n = E.reportPastPain(w, { clientId: "julie", date: LUNDI, zone: "genou", score: 5, note: "en descendant" }, now);
  assert.deepEqual(dayOf(n, LUNDI).readiness.pain, { zone: "genou", score: 5, note: "en descendant" });
  assert.deepEqual(legs(n), [], "douleur au genou ce jour-là : pas de hausse sur la zone");
  assert.deepEqual(said(w, n).filter(t => /^Douleur/.test(t)), ["Douleur au genou (5/10) signalée pour lundi 21 décembre. Note de Julie : « en descendant »"]);
  assert.equal(E.painToFollow(E.daysOf(n, "julie"), "2026-12-22", E.rulesOf(n, "julie"))?.score, 5, "l'app demande aujourd'hui comment ça va");
  assert.equal(dayOf(n, "2026-12-22").readiness, undefined, "rien n'est noté pour aujourd'hui");
  assert.equal(logOf(n, LUNDI).status, "faite", "la séance faite reste faite");
  // Une deuxième zone le même jour : la plus forte d'abord (contrat VE-04) ; jamais une douleur qui baisse.
  const two = E.reportPastPain(n, { clientId: "julie", date: LUNDI, zone: "epaule", score: 7 }, now);
  assert.deepEqual([dayOf(two, LUNDI).readiness.pain.zone, dayOf(two, LUNDI).readiness.pains.map((/** @type {any} */ p) => p.zone)], ["epaule", ["epaule", "genou"]]);
  assert.equal(E.reportPastPain(two, { clientId: "julie", date: LUNDI, zone: "epaule", score: 3 }, now), two);
  assert.equal(E.reportPastPain(w, { clientId: "julie", date: LUNDI, zone: "narine", score: 3 }, now), w);
});

/* ================= Séance laissée ouverte ================= */

test("séance laissée ouverte : sept jours pour la reprendre en main, puis elle se clôt seule à son jour, avec ce qui a été fait", () => {
  const t = T(LUNDI, 18);
  let w = E.startSession(E.syncWorld(BASE(), t), { clientId: "julie", id: "oubli" }, t);
  const it = E.todayFor(w, "julie", t)?.items[3];
  assert.ok(it);
  w = E.logSets(w, { clientId: "julie", sets: [1, 2].map(i => ({ itemId: it.itemId, reps: 12, kg: 70, at: t + i * 120000 })) }, t + 300000);
  const j7 = E.syncWorld(w, T("2026-12-28", 9));
  assert.equal(logOf(j7, LUNDI).status, "en_cours");
  assert.equal(E.unfinishedSessions(j7, "julie", T("2026-12-28", 9)).length, 1, "le septième jour, l'app propose encore de garder ce qui a été fait");
  const now = T("2026-12-29", 9), n = E.syncWorld(j7, now), log = logOf(n, LUNDI);
  assert.deepEqual([log.status, log.sets.length, log.endedAt], ["abandonnee", 2, t + 240000], "finie à sa dernière série, à son jour");
  assert.ok(noneOpen(n));
  assert.equal(E.unfinishedSessions(n, "julie", now).length, 0);
  assert.equal(E.sessionInProgress(n, "julie", now), null);
  assert.equal(E.syncWorld(n, now), n, "une fois suffit");
  assert.deepEqual(said(j7, n).filter(x => /Séance/.test(x)), [], "rien de plus dans le fil");
  assert.ok(E.canStartSession(n, "julie", now).ok, "elle ne bloque plus rien");
  // Sans une seule série : elle ne compte pour rien, le jour reste ce qu'il était.
  const empty = E.syncWorld(E.startSession(E.syncWorld(BASE(), t), { clientId: "julie" }, t), now);
  assert.equal(logOf(empty, LUNDI).status, "abandonnee");
  assert.equal(E.countsForAgenda(logOf(empty, LUNDI)), false);
  assert.equal(agDay(empty, LUNDI, now).status, "manquee");
  // Suivi en pause : close aussi.
  const paused = E.syncWorld(E.setClientStatus(w, { clientId: "julie", status: "en_pause", until: null }, T("2026-12-22", 9)), now);
  assert.equal(logOf(paused, LUNDI).status, "abandonnee");
  // Un vieux monde : ouverte il y a deux mois, des champs manquants.
  const old = setDay(BASE(), "julie", "2026-10-20", d => ({ ...d, sessions: [.../** @type {any[]} */ (d.sessions || []), { id: "vieux", sessionId: "x", name: "Séance", status: "en_cours", startedAt: T("2026-10-20", 18) }] }));
  assert.equal(logOf(E.syncWorld(old, now), "2026-10-20").status, "abandonnee");
});

/* ================= Fuseau du téléphone ================= */

const TOKYO = "Asia/Tokyo", NYC = "America/New_York";
/** @param {World} w @param {string} tz @param {number} now */
const move = (w, tz, now) => E.syncWorld(E.moveZone(w, { clientId: "julie", timezone: tz }, now), now);
/** @param {World} w @param {number} now */
const todayIs = (w, now) => E.todayOf(E.clientOf(w, "julie"), now);

test("à Tokyo, mercredi 8 h, c'est mercredi : rien n'est perdu, rien n'est noté deux fois, les jours d'avant ne bougent pas", () => {
  const mardi = T("2026-12-22", 8), arrive = T(MERCREDI, 8, 0, TOKYO); // à Paris : mercredi, minuit
  const w = E.syncWorld(E.logWeight(BASE(), { clientId: "julie", kg: 63.9 }, mardi), mardi);
  assert.equal(todayIs(E.syncWorld(w, arrive), arrive), "2026-12-22", "à l'heure de Paris, c'est encore mardi");
  const n = move(w, TOKYO, arrive);
  assert.equal(todayIs(n, arrive), MERCREDI);
  assert.equal(E.agendaFor(n, "julie", arrive)?.today.kind, "seance", "la séance du mercredi");
  const p = E.logWeight(n, { clientId: "julie", kg: 64.1 }, arrive);
  assert.deepEqual([dayOf(p, "2026-12-22").weight.kg, dayOf(p, MERCREDI).weight.kg], [63.9, 64.1], "la pesée de mardi reste à mardi");
  // Les jours d'avant se lisent comme avant, le programme a commencé le même jour, l'heure d'une séance passée aussi.
  const past = (/** @type {World} */ x) => E.agendaFor(x, "julie", arrive)?.days.filter(d => d.date >= "2026-11-01" && d.date < "2026-12-22");
  assert.deepEqual(past(n), past(E.syncWorld(w, arrive)));
  assert.equal(E.programProgress(n, "julie", arrive)?.startedOn, E.programProgress(w, "julie", mardi)?.startedOn);
  assert.equal(E.tzAt(E.clientOf(n, "julie"), mardi), TZ);
  assert.equal(E.tzAt(E.clientOf(n, "julie"), arrive), TOKYO);
  assert.equal(E.moveZone(n, { clientId: "julie", timezone: TOKYO }, arrive + 60000), n, "même fuseau : même monde");
});

test("retour vers l'ouest : jamais un jour en arrière quand la journée a commencé ; sinon, elle recommence", () => {
  const t1 = T(MERCREDI, 5, 0, TOKYO); // Paris : mardi 21 h
  const w = move(BASE(), TOKYO, t1 - 3600000 * 30);
  const used = E.logWeight(w, { clientId: "julie", kg: 64 }, t1);
  assert.equal(todayIs(used, t1), MERCREDI);
  const kept = move(used, TZ, t1 + 60000);
  assert.equal(todayIs(kept, t1 + 60000), MERCREDI, "mercredi est commencé : il reste mercredi");
  assert.equal(E.clientOf(kept, "julie")?.timezone, TOKYO);
  // Paris rejoint mercredi (4 h) : l'heure change, le jour non.
  const four = T(MERCREDI, 4, 0), done = move(kept, TZ, four);
  assert.deepEqual([E.clientOf(done, "julie")?.timezone, todayIs(done, four), dayOf(done, MERCREDI).weight.kg], [TZ, MERCREDI, 64]);
  // Rien de noté ce mercredi-là : à Paris, c'est mardi soir, et l'app le dit.
  const free = move(w, TZ, t1 + 60000);
  assert.equal(todayIs(free, t1 + 60000), "2026-12-22");
  assert.equal(E.syncWorld(free, t1 + 120000).decisions.filter(d => d.clientId === "julie" && d.data && d.data.date === "2026-12-22" && d.status === "appliquee" && d.kind.startsWith("seance")).length, 0, "mardi n'est pas « pas fait » : il n'est pas fini");
  for (const bad of ["", "Paris", "Mars/Olympus", null, undefined, 12]) assert.equal(E.moveZone(w, { clientId: "julie", timezone: bad }, t1), w);
});

test("voyage : minuit, 4 h, changement d'heure, 1er janvier ; une pesée par jour vécu, aucune écrasée", () => {
  /** Étapes : fuseau du téléphone, et l'heure locale. @type {[string, string, number, number][]} */
  const trip = [
    [TZ, "2026-12-30", 8, 0], [TZ, "2026-12-31", 8, 0], [TOKYO, "2027-01-01", 23, 30], [TOKYO, "2027-01-02", 0, 10], [TOKYO, "2027-01-02", 4, 0],
    [TOKYO, "2027-01-03", 7, 0], [TZ, "2027-01-03", 9, 0], [NYC, "2027-01-04", 7, 0], [NYC, "2027-01-05", 3, 59], [NYC, "2027-01-05", 4, 0], [TZ, "2027-01-06", 8, 0],
    [TZ, "2027-03-27", 8, 0], [TZ, "2027-03-28", 1, 59], [TZ, "2027-03-28", 4, 0], [TOKYO, "2027-03-29", 8, 0], [TZ, "2027-03-30", 8, 0],
  ];
  let w = BASE(), kg = 60;
  /** @type {Record<string, number>} */
  const noted = {};
  let last = "";
  for (const [tz, k, h, m] of trip) {
    const now = T(k, h, m, tz);
    w = move(w, tz, now);
    const day = todayIs(w, now);
    assert.equal(day, E.todayOf(/** @type {any} */ ({ timezone: tz }), now), `${tz} ${k} ${h} h ${m}`);
    assert.ok(day >= last, `le temps n'a pas reculé (${last} → ${day})`);
    last = day;
    if (!dayOf(w, day).weight) { kg += 0.1; w = E.logWeight(w, { clientId: "julie", kg }, now); noted[day] = dayOf(w, day).weight.kg; }
    assert.equal(E.syncWorld(w, now), E.syncWorld(E.syncWorld(w, now), now));
  }
  for (const [k, v] of Object.entries(noted)) assert.equal(dayOf(w, k).weight.kg, v, k);
  assert.deepEqual(Object.keys(noted).filter(k => k < "2027-02"), ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03", "2027-01-04", "2027-01-05", "2027-01-06"], "un jour vécu, un jour noté : ni trou, ni doublon");
  assert.ok((E.clientOf(w, "julie")?.tzBefore || []).length <= 24);
});

test("en voyage, une séance d'hier se note à l'heure d'alors", () => {
  const now = T(MERCREDI, 8, 0, TOKYO), w = move(BASE(), TOKYO, now);
  const n = E.logPastSession(w, { clientId: "julie", date: LUNDI, sets: planned(w, LUNDI, now) }, now);
  assert.equal(logOf(n, LUNDI).startedAt, T(LUNDI, 12), "midi à Paris : lundi, elle y était");
  assert.equal(agDay(n, LUNDI, now).status, "faite");
  assert.equal(E.syncWorld(n, now), n);
});

/* ================= Robustesse ================= */

test("mondes anciens et valeurs abîmées : jamais d'exception, jamais une séance ouverte, une synchronisation suffit", () => {
  const names = /** @type {const} */ (["logPastSession", "fixPastSet", "addPastSet", "dropPastSession", "setPastWeight", "logPastMeal", "dropPastMeal", "setPastHabit", "setPastForm", "reportPastPain", "moveZone"]);
  const w = demo(), copy = JSON.stringify(w);
  const junk = [undefined, null, 0, -1, NaN, "", "x", [], {}, { clientId: "julie" }, { clientId: "nobody", date: LUNDI }, { clientId: "julie", date: LUNDI, sets: "x" }, { clientId: "julie", date: LUNDI, sets: [null] },
    { clientId: "julie", date: LUNDI, sets: [{ itemId: "x", reps: 3 }] }, { clientId: "julie", date: LUNDI, logId: 3, itemId: 3, set: "1", patch: 7 }, { clientId: "julie", date: LUNDI, zone: 3, score: "x" }];
  for (const name of names) for (const a of junk) {
    const f = /** @type {any} */ (E)[name];
    for (const world of [w, { ...w, days: {} }, { ...w, messages: undefined, decisions: undefined, checkins: undefined }, null, {}]) {
      const r = f(world, a, JEUDI);
      if (world && world.clients) assert.ok(r && r.clients, name); else assert.equal(r, world);
    }
    assert.equal(f(w, a, NaN), w);
  }
  assert.equal(JSON.stringify(w), copy);
  assert.deepEqual(E.pastPlan(w, /** @type {any} */ (null), JEUDI), null);
  // Une suite de corrections au hasard : le monde reste d'accord avec lui-même.
  let seed = 11;
  const rnd = (/** @type {number} */ n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  let x = w, now = JEUDI;
  for (let i = 0; i < 60; i++) {
    now += 60000 * rnd(400);
    x = E.syncWorld(x, now);
    const days = E.backDays(x, "julie", now), date = days[rnd(days.length)], logs = dayOf(x, date).sessions || [], log = logs[0], s = log && log.sets && log.sets[rnd(Math.max(1, log.sets.length))];
    const can = E.pastSessions(x, "julie", date, now);
    const before = x;
    const what = rnd(7);
    if (what === 0 && can.ok) x = E.logPastSession(x, { clientId: "julie", date, sessionId: can.list[rnd(can.list.length)].id, sets: rnd(2) ? planned(x, date, now) : undefined }, now);
    else if (what === 1 && s) x = E.fixPastSet(x, { clientId: "julie", date, logId: log.id, itemId: s.itemId, set: s.set, patch: rnd(4) ? { kg: 20 + rnd(100), reps: 5 + rnd(10) } : null }, now);
    else if (what === 2 && s) x = E.addPastSet(x, { clientId: "julie", date, logId: log.id, itemId: s.itemId, reps: 5 + rnd(10), kg: 20 + rnd(100) }, now);
    else if (what === 3 && log) x = E.dropPastSession(x, { clientId: "julie", date, logId: log.id }, now);
    else if (what === 4) x = E.setPastWeight(x, { clientId: "julie", date, kg: rnd(5) ? 60 + rnd(100) / 10 : null }, now);
    else if (what === 5) x = E.reportPastPain(x, { clientId: "julie", date, zone: ["genou", "epaule"][rnd(2)], score: 1 + rnd(9) }, now);
    else if (what === 6) x = E.setPastForm(x, { clientId: "julie", date, sleep: 1 + rnd(3), energy: 1 + rnd(3) }, now);
    assert.ok(noneOpen(x), `étape ${i}`);
    const y = E.syncWorld(x, now);
    assert.equal(E.syncWorld(y, now), y, `étape ${i}`);
    for (const k of Object.keys(E.daysOf(x, "julie"))) if (k !== date && k < E.todayOf(E.clientOf(x, "julie"), now) && !dayOf(x, k).sessions?.length) assert.equal(dayOf(x, k), dayOf(before, k), `${k} n'a pas bougé (étape ${i})`);
  }
});
