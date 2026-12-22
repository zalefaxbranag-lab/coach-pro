// @ts-check
// Côté business du coach (vues) : brouillons gardés, délai « dans la journée », « Plus tard » avant l'échéance, âge des
// cartes, contexte d'une question, ce qui part au copilote, sauvegarde et dossier, délai de réponse fermé, pause.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { tsAt, addDays } from "../../src/lib/dates.js";
import { replyDue, replyDeadline, laterChoices, ageText, questionDeadline } from "../../src/views/coach/queue-logic.js";
import { loadDraft, saveDraft, clearDraft, hasDraft, replyKey } from "../../src/views/coach/queue-drafts.js";
import { lastMessagesFor, aiMetrics, copilotFacts, bilanFacts } from "../../src/views/coach/queue-ai.js";
import { missedDays } from "../../src/views/coach/checkin-step.js";
import { isWorry } from "../../src/views/coach/queue-reply.js";
import { validateCoachBackup, coachBackup, backupCounts, clientDossier, dossierName, COACH_BACKUP_FORMAT } from "../../src/views/coach/settings-backup.js";
import { REPLY_PRESETS, customHours, replyText } from "../../src/views/coach/settings-rules.js";
import { resumeDay, farewellText } from "../../src/views/coach/client-status.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const TZ = "Europe/Paris";
/** @param {string} key @param {number} h @param {number} [m] */
const T = (key, h, m = 0) => tsAt(key, h, m, TZ);
const NOW = Date.parse("2026-12-21T09:30:00Z");
const WORLD = simulate({ now: NOW });

test("délai « dans la journée » : avant 21 h le jour même ; reçu le soir, le lendemain midi ; la nuit, le soir qui vient", () => {
  const mon10 = T("2026-12-14", 10);
  assert.deepEqual(replyDue(mon10, "dans la journée", T("2026-12-14", 15), TZ), { text: "tu réponds dans la journée, avant 21 h · il te reste 6 h", tone: "neutral" });
  assert.equal(replyDue(mon10, "dans la journée", T("2026-12-14", 22), TZ)?.tone, "danger", "21 h passée : en retard");
  const mon19 = T("2026-12-14", 19);
  assert.equal(replyDeadline(mon19, "dans la journée", TZ), T("2026-12-15", 12));
  assert.match(String(replyDue(mon19, "dans la journée", T("2026-12-14", 20), TZ)?.text), /demain avant 12 h · il te reste 16 h$/);
  // 2 h du matin (journée de l'app : la veille) : l'échéance est 21 h le jour même, pas le lendemain soir.
  const night = T("2026-12-14", 2); // mardi 15, 2 h
  assert.equal(replyDeadline(night, "dans la journée", TZ), T("2026-12-15", 21));
  // Les autres délais ne changent pas.
  assert.equal(replyDeadline(mon10, "sous 24 h", TZ), mon10 + 24 * 3600000);
});

test("N-05 : « dans la journée » dépassé depuis des jours : le vrai jour passé, jamais « demain »", () => {
  const mon10 = T("2026-12-21", 10); // échéance : lundi 21 déc., 21 h
  // 6 janv. : « à faire le 21 déc. avant 21 h », en retard de 15 jours.
  const late = replyDue(mon10, "dans la journée", T("2027-01-06", 10), TZ);
  assert.deepEqual(late, { text: "tu réponds dans la journée, à faire le 21 déc. avant 21 h · en retard de 15 jours", tone: "danger" });
  assert.doesNotMatch(String(late?.text), /demain/);
  // Le lendemain : « à faire hier avant 21 h ».
  assert.equal(replyDue(mon10, "dans la journée", T("2026-12-22", 9), TZ)?.text, "tu réponds dans la journée, à faire hier avant 21 h · en retard de 12 h");
  // Reçu le soir (échéance le lendemain midi), vu trois jours plus tard : la date, pas « demain ».
  const mon19 = T("2026-12-21", 19);
  assert.equal(replyDue(mon19, "dans la journée", T("2026-12-25", 12), TZ)?.text, "tu réponds dans la journée, à faire le 22 déc. avant 12 h · en retard de 3 jours");
  // Le soir même, après 21 h : toujours « avant 21 h » (la journée n'est pas finie).
  assert.equal(replyDue(mon10, "dans la journée", T("2026-12-21", 21, 30), TZ)?.text, "tu réponds dans la journée, avant 21 h · en retard de 30 min");
});

test("« Plus tard » : dans 2 h, ce soir, demain matin ; avec une promesse, rien après « 1 h avant ta promesse »", () => {
  const now = T("2026-12-14", 10);
  const tomorrow = T("2026-12-15", 4);
  assert.deepEqual(laterChoices(now, TZ, null, tomorrow).map(o => o.label), ["Dans 2 h", "Ce soir", "Demain matin"]);
  const deadline = T("2026-12-14", 21);
  const withPromise = laterChoices(now, TZ, deadline, tomorrow);
  assert.deepEqual(withPromise.map(o => o.label), ["Dans 2 h", "Ce soir", "1 h avant ta promesse"]);
  assert.ok(withPromise.every(o => o.until <= deadline - 3600000), "jamais après l'échéance");
  assert.deepEqual(laterChoices(T("2026-12-14", 20, 30), TZ, deadline, tomorrow), [], "trop tard : aucun report proposé");
  // Échéance d'une carte question : départ au premier message sans réponse.
  const card = /** @type {any} */ ({ type: "question", at: T("2026-12-14", 11), ref: { firstAt: T("2026-12-14", 9), replyDelay: "dans la journée" } });
  assert.equal(questionDeadline(card, null, TZ), T("2026-12-14", 21));
});

test("âge des cartes : la journée commence à 4 h (« il y a 3 h » à 2 h du matin, pas « hier »)", () => {
  assert.equal(ageText(T("2026-12-14", 23, 30), T("2026-12-14", 2), TZ), "il y a 3 h");
  assert.equal(ageText(T("2026-12-14", 9), T("2026-12-15", 9), TZ), "hier");
  assert.equal(ageText(T("2026-12-13", 20), T("2026-12-15", 9), TZ), "il y a 2 j");
  assert.equal(ageText(T("2026-12-15", 9), T("2026-12-15", 9, 0) + 20000, TZ), "à l'instant");
});

test("brouillons : gardés par espace et par sujet, oubliés si l'espace est recréé ou après 30 jours", () => {
  const mem = new Map();
  const g = /** @type {any} */ (globalThis);
  const had = Object.getOwnPropertyDescriptor(g, "localStorage");
  Object.defineProperty(g, "localStorage", { configurable: true, value: {
    getItem: (/** @type {string} */ k) => (mem.has(k) ? mem.get(k) : null), setItem: (/** @type {string} */ k, /** @type {string} */ v) => { mem.set(k, String(v)); },
    removeItem: (/** @type {string} */ k) => { mem.delete(k); },
  } });
  try {
    const w = /** @type {World} */ (/** @type {any} */ ({ ns: "demo", createdAt: 1000 }));
    const t = T("2026-12-14", 10);
    saveDraft(w, replyKey("nadia"), "Salut Nadia, pour ton genou", { now: t });
    assert.ok([...mem.keys()].every(k => k.startsWith("elan1.brouillon.demo.")), "clé préfixée elan1.");
    assert.equal(loadDraft(w, replyKey("nadia"), t + 1000)?.text, "Salut Nadia, pour ton genou");
    assert.equal(loadDraft(w, replyKey("karim"), t), null, "un brouillon par élève");
    saveDraft(w, replyKey("nadia"), "Version IA", { own: "Mon texte à moi", now: t });
    assert.equal(loadDraft(w, replyKey("nadia"), t)?.own, "Mon texte à moi", "le texte du coach reste à côté d'une réécriture");
    assert.equal(loadDraft({ ...w, createdAt: 2000 }, replyKey("nadia"), t), null, "espace recréé : oublié");
    saveDraft(w, replyKey("nadia"), "Encore là", { now: t });
    assert.equal(loadDraft(w, replyKey("nadia"), t + 31 * 86400000), null, "plus de 30 jours : oublié");
    saveDraft(w, replyKey("nadia"), "À effacer", { now: t });
    clearDraft(w, replyKey("nadia"));
    assert.equal(hasDraft(w, replyKey("nadia")), false);
    saveDraft(w, replyKey("nadia"), "   ", { now: t });
    assert.equal(mem.size, 0, "texte vide : rien de gardé");
  } finally {
    if (had) Object.defineProperty(g, "localStorage", had); else delete g.localStorage;
  }
  // Sans stockage (navigation privée, Node) : rien ne casse.
  assert.equal(loadDraft(/** @type {any} */ ({ ns: "demo", createdAt: 1 }), "x"), null);
});

test("copilote : dix messages d'affilée arrivent tous ; une gêne part sans sa zone ni sa date ; rien d'une carte Sécurité", () => {
  const t0 = T("2026-12-18", 9);
  let w = WORLD;
  for (let i = 1; i <= 10; i++) w = E.sendMessage(w, { clientId: "nina", from: "eleve", kind: "texte", text: `Message ${i} de Nina` }, t0 + i * 60000);
  const last = lastMessagesFor(w, "nina", t0 + 3600000);
  const all = last.map(m => m.text).join("\n");
  for (let i = 1; i <= 10; i++) assert.match(all, new RegExp(`Message ${i} de Nina`));
  assert.ok(last.length <= 8);
  const m = aiMetrics(/** @type {any} */ ({ pains: [{ zone: "genou", score: 3, date: "2026-12-15", note: "ça tire" }], done: 2 }));
  assert.deepEqual(m.pains, [{ score: 3 }]);
  const pain = /** @type {any} */ ({ id: "c-sec-pain-x", clientId: "emilie", type: "securite", title: "Émilie a mal au genou (6/10)", why: "Notée ce matin, genou.", ref: { kind: "douleur", zone: "genou" }, actions: [] });
  const facts = copilotFacts(WORLD, "emilie", NOW, pain).join(" | ");
  // Ni le titre ni le détail de la carte (zone, note, moment) ; l'objectif écrit par le coach, lui, reste.
  assert.doesNotMatch(facts, /a mal au genou|6\/10|Notée ce matin/, facts);
});

test("bilan sans réponses : le copilote le sait d'abord (pas de « merci pour ton bilan ») ; séances manquées nommées", () => {
  const k = /** @type {any} */ (WORLD.checkins.find(x => x.id === "chk_thomas_2026-12-14"));
  const c = /** @type {any} */ (E.clientOf(WORLD, "thomas"));
  const facts = bilanFacts(WORLD, E.freshCheckin(WORLD, k, NOW), c, NOW);
  assert.match(facts[0], /n'a pas rempli son bilan/);
  assert.doesNotMatch(E.draftFor(WORLD, { type: "bilan", clientId: "thomas", ref: { checkinId: k.id } }, NOW), /Merci pour ton bilan/);
  assert.equal(missedDays(["2026-12-16", "2026-12-20"]), " (mer., dim.)");
  assert.equal(missedDays([]), "");
});

test("question inquiète : la douleur et « j'attends ta réponse » passent en tête, même au milieu de dix messages", () => {
  assert.ok(isWorry("J'ai un peu mal au genou depuis hier"));
  assert.ok(isWorry("J'attends ta réponse avant de commencer"));
  assert.ok(!isWorry("Pas mal du tout cette séance !"));
  assert.ok(!isWorry("Je peux décaler à jeudi ?"));
});

test("sauvegarde complète : relue avant restauration, aperçu chiffré ; un ancien export se relit aussi", () => {
  const b = coachBackup(WORLD, NOW);
  assert.equal(b.format, COACH_BACKUP_FORMAT);
  const r = validateCoachBackup(JSON.parse(JSON.stringify(b)));
  assert.ok(r.ok && "world" in r);
  if (!("world" in r)) return;
  assert.equal(r.clients, WORLD.clients.length);
  assert.equal(r.savedAt, "2026-12-21");
  assert.match(backupCounts(r), /^\d+ élèves, [\d\s\u202f]+ messages, \d+ paiements$/);
  assert.equal(r.world.ns, "demo");
  // Ancien « Exporter mes données » : le monde seul.
  const legacy = validateCoachBackup(JSON.parse(JSON.stringify(WORLD)));
  assert.ok(legacy.ok);
  // Refusés, avec une raison lisible : rien n'est remplacé.
  for (const [raw, why] of /** @type {[any, RegExp][]} */ ([
    [{ format: "elan1-solo", world: {} }, /Je m'entraîne sans coach/],
    [{ format: "elan1-mes-donnees" }, /export « Mes données »/],
    [{ hello: 1 }, /n'est pas une sauvegarde/],
    [{ ...b, world: { ...b.world, v: 2 } }, /autre version/],
    [{ ...b, world: { ...b.world, clients: [{ id: "a b c ;", firstName: "X" }] } }, /fiche est illisible/],
    [{ ...b, world: { ...b.world, clients: [{ ...WORLD.clients[0], billing: { payments: "non" } }] } }, /paiements sont illisibles/],
    [{ ...b, world: { ...b.world, coach: null } }, /profil de coach/],
  ])) {
    const x = validateCoachBackup(raw);
    assert.ok(!x.ok && "why" in x && why.test(x.why), JSON.stringify(x));
  }
});

test("dossier d'un élève : lisible, sans les notes privées, et seulement ce qu'il partage", () => {
  const c = /** @type {any} */ (WORLD.clients.find(x => x.notes && x.notes.length) || WORLD.clients[0]);
  const w = E.addNote(WORLD, { clientId: c.id, text: "Note privée très secrète" }, NOW);
  const txt = clientDossier(w, c.id, NOW);
  assert.match(txt, new RegExp(`^Dossier (?:de |d')${c.firstName}`));
  assert.match(txt, /SÉANCES FAITES \(\d+\)/);
  assert.match(txt, /MESSAGES \(\d+\)/);
  assert.doesNotMatch(txt, /Note privée très secrète/);
  assert.doesNotMatch(txt, /NaN|undefined|null/);
  // Poids et forme non partagés : absents du dossier.
  const hidden = { ...w, clients: w.clients.map(x => (x.id === c.id ? { ...x, consent: { ...x.consent, corps: false, forme: false } } : x)) };
  const h = clientDossier(hidden, c.id, NOW);
  assert.doesNotMatch(h, /^POIDS$|^FORME DU JOUR$/m);
  assert.match(dossierName(c, NOW, TZ), /^dossier-[a-z0-9-]+-2026-12-21\.txt$/);
  assert.equal(clientDossier(w, "inconnu", NOW), "");
});

test("dossier d'un élève : durée d'une séance = temps actif (laissée ouverte le matin, finie le soir : pas « 675 min »)", () => {
  const c = /** @type {any} */ (WORLD.clients[0]);
  const day = "2026-12-14";
  const at = (/** @type {number} */ h, /** @type {number} */ m) => tsAt(day, h, m, c.timezone || TZ);
  const log = {
    id: "log_pause", sessionId: "s_x", name: "Séance coupée", status: "faite", startedAt: at(8, 0), endedAt: at(19, 15),
    sets: [{ at: at(8, 10), reps: 10 }, { at: at(19, 0), reps: 10 }, { at: at(19, 10), reps: 10 }],
  };
  const days = { ...(WORLD.days[c.id] || {}) };
  days[day] = { ...(days[day] || { date: day }), date: day, sessions: [log] };
  const w = { ...WORLD, days: { ...WORLD.days, [c.id]: days } };
  const txt = clientDossier(/** @type {any} */ (w), c.id, NOW);
  assert.match(txt, /Séance coupée \(45 min/);
  assert.doesNotMatch(txt, /675 min/);
});

test("délai de réponse : des choix fermés, « Autre » en heures, et la phrase exacte lue par l'élève", () => {
  assert.deepEqual(REPLY_PRESETS, ["dans la journée", "sous 24 h", "sous 24 h en semaine", "sous 48 h"]);
  for (const p of REPLY_PRESETS) assert.ok(E.replyHoursOf(/** @type {any} */ ({ replyDelay: p })), p);
  assert.equal(customHours("sous 72 h"), 72);
  assert.equal(customHours("quand je peux"), null);
  assert.equal(customHours("sous 400 h"), null);
  assert.match(replyText("sous 24 h", 24, "élève"), /Répond sous 24 h/);
});

test("pause et fin de suivi : jour de reprise d'après le choix ; dernier message chaleureux, sans promesse", () => {
  assert.equal(resumeDay("7", "", "2026-12-21"), "2026-12-28");
  assert.equal(resumeDay("30", "", "2026-12-21"), addDays("2026-12-21", 30));
  assert.equal(resumeDay("date", "2027-01-15", "2026-12-21"), "2027-01-15");
  assert.equal(resumeDay("aucune", "2027-01-15", "2026-12-21"), null);
  assert.match(farewellText("Julie", "2026-06-01", "2026-12-21"), /^Merci pour ces mois ensemble, Julie\./);
  assert.match(farewellText("Julie", "2026-12-01", "2026-12-21"), /^Merci pour ces semaines ensemble, Julie\./);
  assert.match(farewellText("", undefined, undefined), /^Merci pour ces semaines ensemble\./);
});
