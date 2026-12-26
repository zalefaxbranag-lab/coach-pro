// @ts-check
// Contrats du moteur avec les vues (K1–K11, K13) : formes exactes, cas limites, « même monde » sur argument invalide.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach, simulate } from "../../src/demo/simulate.js";
import { repairProgram, cloneForClient, diffPrograms, videoUrlOf } from "../../src/domain/program.js";
import { getTemplate } from "../../src/domain/templates.js";
import { tsAt, addDays, fmtDM as fmt } from "../../src/lib/dates.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const TZ = "Europe/Paris";
/** @param {string} key @param {number} h @param {number} [m] */
const T = (key, h, m = 0) => tsAt(key, h, m, TZ);
const MON = "2026-11-02"; // lundi

/** Monde d'un coach (Léa) sans élève. @param {number} t @returns {World} */
const blank = t => ({ v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } });

/**
 * Élève invité qui a ouvert son invitation, programme à jours fixes (lundi, mercredi, vendredi).
 * @param {any} [extra] @param {string} [start] @returns {World}
 */
function joined(extra = {}, start = MON) {
  const t = T(start, 9);
  let w = E.addClient(blank(t), { firstName: "Julie", level: "complet", timezone: TZ, id: "julie", sex: "F", templateId: "tpl-fullbody-debutant", ...extra }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  const p = E.programFor(w, "julie");
  assert.ok(p);
  return E.updateProgram(w, { program: { ...p, schedule: { mode: "fixe", days: [1, 3, 5] } } }, t);
}

/** Séance du jour : première série notée, puis fin. @param {World} w @param {string} day @param {number} [h] */
function train(w, day, h = 18) {
  let n = E.startSession(w, { clientId: "julie" }, T(day, h));
  assert.notEqual(n, w, `séance du ${day}`);
  const it = E.todayFor(n, "julie", T(day, h, 1))?.items.find(i => i.sets.length);
  assert.ok(it);
  n = E.logSet(n, { clientId: "julie", itemId: it.itemId, reps: 10, kg: it.sets[0].kg }, T(day, h, 5));
  return E.finishSession(n, { clientId: "julie", rpe: 7 }, T(day, h, 40));
}

/* ================= K1 ================= */

test("K1 reportAlert : séance arrêtée, alerte rangée, événement, carte Sécurité en tête, statut « Sécurité »", () => {
  let w = joined();
  // Sans consentement « forme » : l'alerte passe quand même (c'est l'élève qui appuie sur le bouton).
  w = E.setConsent(w, { clientId: "julie", scope: "forme", value: false }, T(MON, 10));
  w = E.saveReadiness(w, { clientId: "julie", sleep: 3, energy: 3, pain: { zone: "genou", score: 7 } }, T(MON, 17));
  w = E.startSession(w, { clientId: "julie" }, T(MON, 18));
  const logId = E.daysOf(w, "julie")[MON]?.sessions?.[0]?.id;
  assert.ok(logId);
  for (const bad of [{ clientId: "julie", kind: "vertige" }, { clientId: "julie", kind: "malaise", note: 42 }, { clientId: "inconnu", kind: "malaise" }, { clientId: "julie", kind: "malaise", logId: 7 }]) {
    assert.equal(E.reportAlert(w, bad, T(MON, 18, 10)), w, JSON.stringify(bad));
  }
  const at = T(MON, 18, 12);
  const n = E.reportAlert(w, { clientId: "julie", kind: "malaise", note: "  La tête qui tourne.  " }, at);
  const day = E.daysOf(n, "julie")[MON];
  assert.deepEqual(day?.alerts, [{ id: day?.alerts?.[0].id, at, kind: "malaise", note: "La tête qui tourne.", logId }]);
  assert.deepEqual(E.alertsOf(day).map(a => a.kind), ["malaise"]);
  const log = day?.sessions?.[0];
  assert.equal(log?.status, "abandonnee");
  assert.equal(log?.stopReason, "malaise");
  assert.equal(log?.endedAt, at);
  // Ni remplacement d'exercice, ni douleur de zone ajoutés par l'alerte.
  assert.deepEqual(day?.readiness, E.daysOf(w, "julie")[MON]?.readiness);
  const ev = n.messages[n.messages.length - 1];
  assert.equal(ev.from, "app");
  assert.equal(ev.kind, "evenement");
  assert.deepEqual(ev.ref, { type: "alerte", id: day?.alerts?.[0].id, label: E.ALERT_LABELS.malaise });
  assert.match(ev.text || "", /^Malaise signalé pendant la séance : séance arrêtée\. Alerte transmise à Léa\. Note de Julie : « La tête qui tourne\. »$/);
  const q = E.queue(n, at + 60000);
  assert.equal(q[0].id, `c-sec-alert-${day?.alerts?.[0].id}`);
  assert.equal(q[0].type, "securite");
  assert.equal(q[0].top, true);
  assert.equal(q[0].title, "Julie a signalé un malaise");
  assert.deepEqual(q[0].ref, { kind: "alerte", alertId: day?.alerts?.[0].id, alertKind: "malaise", date: MON, logId, note: "La tête qui tourne." });
  assert.deepEqual(q[0].actions.map(x => x.id), ["repondre", "vu", "ouvrir"]);
  assert.equal(E.clientState(n, "julie", at + 60000).label, "Sécurité");
  // Plus de séance aujourd'hui : l'agenda le dit, le départ est refusé.
  const ag = E.agendaFor(n, "julie", at + 60000);
  assert.equal(ag?.today.alert, true);
  assert.match(ag?.today.why || "", /demande l'avis d'un médecin/);
  assert.deepEqual([E.canStartSession(n, "julie", at + 60000).ok, E.startSession(n, { clientId: "julie" }, at + 60000) === n], [false, true]);
  // Le coach traite la carte : il reste la douleur 7/10 du matin, transmise même sans le partage de la forme (au seuil
  // du coach ou au-delà : sécurité) ; une fois sa carte traitée aussi, le statut redevient normal.
  const seen = E.resolveCard(n, q[0].id, "vu", at + 120000);
  assert.equal(E.clientState(seen, "julie", at + 180000).sentence, "Julie a mal au genou (7/10) aujourd'hui.");
  const pain = E.queue(seen, at + 180000).find(c => c.type === "securite" && c.ref && c.ref.kind === "douleur");
  assert.ok(pain, "la carte douleur est là, consentement « forme » coupé ou non");
  const both = E.resolveCard(seen, pain.id, "vu", at + 200000);
  assert.notEqual(E.clientState(both, "julie", at + 240000).label, "Sécurité");
  // Pas vue par le coach : la carte reste en tête, le lendemain comme trois semaines après, avec sa date (VE-01).
  for (const d of [1, 2, 10, 21]) assert.equal(E.queue(n, T(addDays(MON, d), 9))[0].id, q[0].id, `${d} jours après`);
  assert.match(E.queue(n, T(addDays(MON, 3), 9))[0].why, /^Signalé lundi à 18 h 12, séance arrêtée\./);
});

test("K1 reportAlert : idées noires (3114), hors séance, et en solo (arrêt seulement, aucun message)", () => {
  const w = joined();
  const n = E.reportAlert(w, { clientId: "julie", kind: "idees_noires" }, T(MON, 21));
  assert.match(n.messages[n.messages.length - 1].text || "", /3114/);
  assert.equal(E.agendaFor(n, "julie", T(MON, 21, 5))?.today.alert, true);
  assert.match(E.agendaFor(n, "julie", T(MON, 21, 5))?.today.why || "", /3114/);
  // Solo : alerte rangée, séance arrêtée, aucun message.
  let s = /** @type {World} */ ({ ...joined(), coach: null, ns: "solo" });
  s = E.startSession(s, { clientId: "julie" }, T(MON, 18));
  const m0 = s.messages.length;
  const s2 = E.reportAlert(s, { clientId: "julie", kind: "coeur" }, T(MON, 18, 5));
  assert.equal(s2.messages.length, m0);
  assert.equal(E.daysOf(s2, "julie")[MON]?.sessions?.[0]?.stopReason, "coeur");
  assert.equal(E.daysOf(s2, "julie")[MON]?.alerts?.length, 1);
});

/* ================= K2 ================= */

test("K2 leaveCoach : terminé par l'élève, événement, carte « a arrêté son suivi » 14 jours", () => {
  let w = train(joined(), MON);
  w = E.addNote(w, { clientId: "julie", text: "Note privée du coach." }, T(MON, 20));
  w = E.addPayment(w, { clientId: "julie", amount: 150, date: MON, status: "paye" }, T(MON, 20));
  const at = T(addDays(MON, 3), 12);
  const n = E.leaveCoach(w, { clientId: "julie" }, at);
  const c = E.clientOf(n, "julie");
  assert.deepEqual([c?.status, c?.endedBy, c?.endedAt], ["termine", "eleve", at]);
  assert.equal(n.messages[n.messages.length - 1].text, "Julie a arrêté son suivi.");
  assert.equal(E.leaveCoach(n, { clientId: "julie" }, at + 1000), n, "déjà terminé : même monde");
  assert.equal(E.leaveCoach(w, { clientId: "inconnu" }, at), w);
  const card = E.queue(n, at + 60000).find(x => x.ref && x.ref.kind === "depart");
  assert.ok(card);
  assert.equal(card.id, `c-act-left-julie-${at}`);
  assert.equal(card.title, "Julie a arrêté son suivi");
  assert.equal(card.type, "activite");
  assert.ok(card.actions.some(a => a.id === "vu" && a.primary));
  assert.ok(!E.queue(n, at + 15 * 86400000).some(x => x.ref && x.ref.kind === "depart"), "plus de carte après 14 jours");
  assert.equal(E.clientState(n, "julie", at + 60000).sentence, "Julie a arrêté son suivi.");
});

test("K2 soloWorldFrom : profil, programme, journées ; jamais notes, paiements, fil, invitation, autres élèves", () => {
  let w = train(joined(), MON);
  w = E.addClient(w, { firstName: "Karim", level: "expert", timezone: TZ, id: "karim", templateId: "tpl-force-5x5" }, T(MON, 10));
  w = E.addNote(w, { clientId: "julie", text: "Note privée du coach." }, T(MON, 20));
  w = E.addPayment(w, { clientId: "julie", amount: 150, date: MON, status: "paye" }, T(MON, 20));
  w = E.logSessionForClient(w, { clientId: "julie", date: addDays(MON, 2), note: "Note du coach sur la séance.", rpe: 6 }, T(addDays(MON, 2), 20));
  w = E.logWeight(w, { clientId: "julie", kg: 64.2 }, T(addDays(MON, 3), 7));
  w = E.sendMessage(w, { clientId: "julie", from: "coach", kind: "texte", text: "Bravo pour ta séance !" }, T(addDays(MON, 3), 9));
  /** @type {any} */
  const inv = E.clientOf(w, "julie")?.invite;
  w = { ...w, clients: w.clients.map(c => (c.id === "julie" ? { ...c, invite: { ...inv, welcome: "Bienvenue Julie !" } } : c)) };
  const now = T(addDays(MON, 3), 12);
  assert.equal(E.soloWorldFrom(w, "inconnu", now), null);
  const s = E.soloWorldFrom(w, "julie", now);
  assert.ok(s);
  assert.deepEqual([s.ns, s.coach, s.me.clientId, s.clients.length], ["solo", null, "julie", 1]);
  const me = /** @type {any} */ (s.clients[0]);
  for (const k of ["invite", "endedBy", "endedAt", "provisionalName", "coachDays"]) assert.equal(k in me, false, k);
  assert.deepEqual([me.notes, me.tags, me.billing.payments, me.billing.price, me.status, me.format], [[], [], [], 0, "actif", "distance"]);
  assert.equal("lastCoachView" in me.consent, false);
  assert.deepEqual([s.messages, s.checkins, s.decisions, s.cards], [[], [], [], {}]);
  assert.equal(JSON.stringify(s).includes("Bienvenue Julie"), false, "le mot de bienvenue (K12) ne suit pas");
  assert.equal(JSON.stringify(s).includes("Note privée"), false);
  assert.equal(JSON.stringify(s).includes("Note du coach sur la séance"), false);
  assert.equal(JSON.stringify(s).includes("karim"), false, "aucun autre élève");
  const p = s.programs[0];
  assert.equal(s.programs.length, 1);
  assert.equal(p.clientId, "julie");
  assert.equal(p.id, me.programId);
  assert.equal("templateId" in p, false);
  // Toutes ses journées : séances, séries, poids.
  const days = E.daysOf(s, "julie");
  assert.deepEqual(Object.keys(days).sort(), Object.keys(E.daysOf(w, "julie")).sort());
  assert.equal(days[MON]?.sessions?.[0]?.status, "faite");
  assert.equal(days[addDays(MON, 3)]?.weight?.kg, 64.2);
  assert.equal(days[addDays(MON, 2)]?.sessions?.[0]?.by, "coach");
  // Le monde solo fonctionne : agenda, séance du jour, sans qu'aucun texte parle d'un coach.
  const plan = E.todayFor(s, "julie", T(addDays(MON, 4), 9));
  assert.ok(plan);
  /** @type {string[]} */
  const texts = [];
  JSON.stringify(plan, (k, v) => { if (typeof v === "string" && /^(why|title|label|text|name|modeWhy)$/.test(k)) texts.push(v); return v; });
  assert.deepEqual(texts.filter(x => /coach|Léa/i.test(x)), []);
});

/* ================= K3 ================= */

test("K3 broadcast : un message par élève actif, limites, la question reste ouverte", () => {
  let w = joined();
  for (const [id, first] of [["karim", "Karim"], ["sophie", "Sophie"]]) {
    w = E.addClient(w, { firstName: first, level: "complet", timezone: TZ, id }, T(MON, 9));
  }
  w = E.setClientStatus(w, { clientId: "sophie", status: "en_pause" }, T(MON, 9));
  w = E.sendMessage(w, { clientId: "julie", from: "eleve", kind: "texte", text: "Je peux décaler ma séance ?" }, T(MON, 10));
  const at = T(MON, 11);
  const n = E.broadcast(w, { clientIds: ["julie", "karim", "sophie", "inconnu", "julie"], text: "  Pas de séance le 25 : joyeux Noël !  " }, at);
  const sent = n.messages.slice(w.messages.length);
  assert.deepEqual(sent.map(m => [m.clientId, m.from, m.kind, m.text, m.broadcast]), [
    ["julie", "coach", "texte", "Pas de séance le 25 : joyeux Noël !", true], ["karim", "coach", "texte", "Pas de séance le 25 : joyeux Noël !", true],
  ]);
  assert.ok(E.queue(n, at + 60000).some(c => c.type === "question" && c.clientId === "julie"), "un envoi groupé ne répond pas à la question");
  for (const bad of [{ clientIds: [], text: "Salut" }, { clientIds: ["julie"], text: "   " }, { clientIds: ["julie"], text: "x".repeat(2001) },
    { clientIds: Array.from({ length: 201 }, (_, i) => `c${i}`), text: "Salut" }, { clientIds: ["sophie"], text: "Salut" }, { clientIds: "julie", text: "Salut" }]) {
    assert.equal(E.broadcast(w, bad, at), w, JSON.stringify(bad).slice(0, 60));
  }
  assert.equal(E.broadcast(w, { clientIds: ["julie"], text: "x".repeat(2000) }, at).messages.length, w.messages.length + 1);
  assert.equal(E.broadcast(/** @type {World} */ ({ ...w, coach: null }), { clientIds: ["julie"], text: "Salut" }, at).messages.length, w.messages.length, "pas de coach : rien");
});

/* ================= K4 ================= */

test("K4 videoUrl : https seulement, 300 caractères au plus ; gardé à l'assignation, à la copie, à la propagation", () => {
  assert.equal(videoUrlOf("https://youtu.be/abc123"), "https://youtu.be/abc123");
  assert.equal(videoUrlOf("  https://www.instagram.com/reel/xyz/  "), "https://www.instagram.com/reel/xyz/");
  for (const bad of ["http://youtu.be/abc", "javascript:alert(1)", "https://", "https://a b.com/x", `https://x.com/${"a".repeat(290)}`, "https://user:pw@x.com/v", 42, null, "ftp://x.com/v", "https://x.com/<script>"]) {
    assert.equal(videoUrlOf(bad), "", String(bad).slice(0, 40));
  }
  const t = /** @type {any} */ (structuredClone(getTemplate("tpl-fullbody-debutant")));
  const it = t.sessions[0].blocks[1].items[0];
  it.videoUrl = "https://youtu.be/squat";
  t.sessions[0].blocks[1].items[1].videoUrl = "http://pas-sur.com/v";
  const r = repairProgram(t);
  assert.equal(r.sessions[0].blocks[1].items[0].videoUrl, "https://youtu.be/squat");
  assert.equal("videoUrl" in r.sessions[0].blocks[1].items[1], false, "retiré à la normalisation");
  const copy = cloneForClient(r, { clientId: "julie", id: "prg_x", now: T(MON, 9) });
  assert.equal(copy.sessions[0].blocks[1].items[0].videoUrl, "https://youtu.be/squat");
  // Coach : son modèle avec la vidéo, assigné, puis la vidéo change dans le modèle → propagée.
  let w = joined();
  const mine = { ...r, id: "tpl_lea_full", name: "Full body de Léa", clientId: undefined, version: 1 };
  w = E.updateProgram(w, { program: mine }, T(MON, 10));
  w = E.assignProgram(w, { templateId: "tpl_lea_full", clientIds: ["julie"] }, T(MON, 10, 5));
  const assigned = E.programFor(w, "julie");
  assert.equal(assigned?.sessions[0].blocks[1].items[0].videoUrl, "https://youtu.be/squat");
  const tpl = /** @type {any} */ (E.templateOf(w, "tpl_lea_full"));
  const v2 = structuredClone(tpl);
  v2.sessions[0].blocks[1].items[0].videoUrl = "https://youtu.be/squat-v2";
  w = E.updateProgram(w, { program: v2 }, T(MON, 11));
  const prev = E.propagationPreview(w, "tpl_lea_full");
  assert.equal(prev.length, 1);
  assert.ok(prev[0].changes.some(c => /lien de démo/.test(c.label)), JSON.stringify(prev[0].changes));
  w = E.propagateTemplate(w, { templateId: "tpl_lea_full" }, T(MON, 12));
  assert.equal(E.programFor(w, "julie")?.sessions[0].blocks[1].items[0].videoUrl, "https://youtu.be/squat-v2");
  const d = diffPrograms(r, repairProgram({ ...r, sessions: r.sessions.map((s, i) => (i ? s : { ...s, blocks: s.blocks.map((b, j) => (j === 1 ? { ...b, items: b.items.map((x, k) => (k ? x : { ...x, videoUrl: undefined })) } : b)) })) }));
  assert.ok(d.some(c => /lien de démo retiré/.test(c.label)), JSON.stringify(d));
});

/* ================= K5 ================= */

test("setCoach : le premier message du coach, gardé pour les suivants ; vide veut dire aucun, null celui de l'app", () => {
  const w = joined();
  const a = E.setCoach(w, { hello: "  Bienvenue [prénom] ! " }, T(MON, 9));
  assert.equal(a.coach.hello, "Bienvenue [prénom] !");
  assert.equal(E.setCoach(a, { hello: "Bienvenue [prénom] !" }, T(MON, 9)), a, "rien ne change : même monde");
  assert.equal(E.setCoach(a, { hello: "x".repeat(400) }, T(MON, 9)).coach.hello.length, 280);
  assert.equal(E.setCoach(a, { hello: "" }, T(MON, 9)).coach.hello, "", "aucun message : un choix, gardé");
  assert.equal("hello" in E.setCoach(a, { hello: null }, T(MON, 9)).coach, false);
});

test("K5 setCoach : replyDelay et revenueBefore ; rappel du délai sur la carte Question", () => {
  let w = joined();
  const a = E.setCoach(w, { replyDelay: "  sous 24 h en semaine " }, T(MON, 9));
  assert.equal(/** @type {any} */ (a.coach).replyDelay, "sous 24 h en semaine");
  assert.equal(E.setCoach(a, { replyDelay: "sous 24 h en semaine" }, T(MON, 9)), a, "rien ne change : même monde");
  assert.equal(E.setCoach(a, { replyDelay: "x".repeat(61) }, T(MON, 9)), a);
  assert.equal(E.setCoach(a, { replyDelay: 24 }, T(MON, 9)), a);
  assert.equal("replyDelay" in /** @type {any} */ (E.setCoach(a, { replyDelay: null }, T(MON, 9)).coach), false);
  assert.equal("replyDelay" in /** @type {any} */ (E.setCoach(a, { replyDelay: "" }, T(MON, 9)).coach), false);
  const r = E.setCoach(a, { revenueBefore: { 2026: 21000 } }, T(MON, 9));
  assert.deepEqual(/** @type {any} */ (r.coach).revenueBefore, { 2026: 21000 });
  const r2 = E.setCoach(r, { revenueBefore: { 2027: 1500.555 } }, T(MON, 9));
  assert.deepEqual(/** @type {any} */ (r2.coach).revenueBefore, { 2026: 21000, 2027: 1500.56 });
  assert.deepEqual(/** @type {any} */ (E.setCoach(r2, { revenueBefore: { 2026: null } }, T(MON, 9)).coach).revenueBefore, { 2027: 1500.56 });
  for (const bad of [{ 2026: -1 }, { 2026: 1000001 }, { 1999: 10 }, { abc: 10 }, [], {}]) assert.equal(E.setCoach(r, { revenueBefore: bad }, T(MON, 9)), r, JSON.stringify(bad));
  assert.equal(E.replyHoursOf(/** @type {any} */ (r.coach)), 24);
  assert.equal(E.replyHoursOf(/** @type {any} */ ({ replyDelay: "sous 2 jours" })), 48);
  assert.equal(E.replyHoursOf(/** @type {any} */ ({ replyDelay: "quand je peux" })), null);
  // Carte Question : le délai annoncé et l'instant limite.
  w = E.sendMessage(r, { clientId: "julie", from: "eleve", kind: "texte", text: "Je peux décaler ma séance ?" }, T(MON, 10));
  const q = E.queue(w, T(MON, 12)).find(c => c.type === "question");
  assert.ok(q);
  assert.equal(q.ref.replyDelay, "sous 24 h en semaine");
  assert.equal(q.ref.replyBy, T(MON, 10) + 24 * 3600000);
  // La démo : Léa répond « sous 24 h en semaine », 21 000 € encaissés avant Élan cette année.
  const demo = simulate({ now: T("2026-12-20", 10) });
  assert.equal(/** @type {any} */ (demo.coach).replyDelay, "sous 24 h en semaine");
  assert.deepEqual(/** @type {any} */ (demo.coach).revenueBefore, { 2026: 21000 });
});

/* ================= K6 ================= */

test("K6 modes nutrition : défaut, aucune cible inventée, calories (semaine), macros (reste), habitudes (aucun chiffre)", () => {
  let w = joined({ goal: { type: "perte_de_poids", label: "Perdre 4 kg" } });
  const now = T(addDays(MON, 8), 20);
  // De base : tout, pour tout le monde. « Aucune » seulement si quelqu'un l'a choisi.
  assert.equal(E.nutritionModeOf(/** @type {any} */ ({ level: "complet" })), "macros");
  assert.equal(E.nutritionModeOf(/** @type {any} */ ({ level: "essentiel" })), "macros");
  w = E.updateClient(w, { clientId: "julie", nutrition: "habitudes" }, T(MON, 8));
  assert.equal(E.nutritionModeOf(/** @type {any} */ ({ level: "complet", nutrition: { kcal: 2000, protein: 100 } })), "calories", "ancienne forme");
  for (let d = 0; d < 9; d++) w = E.logMeal(w, { clientId: "julie", label: "Repas", kcal: 600, protein: 30 }, T(addDays(MON, d), 12));
  const hab = E.nutritionFor(w, "julie", now);
  assert.ok(hab);
  assert.deepEqual([hab.mode, hab.target, hab.week, hab.left, hab.over, hab.meals, hab.list.length], ["habitudes", null, null, { kcal: 0, protein: 0, carbs: 0, fat: 0 }, 0, 1, 1]);
  // Le texte suit le partage choisi par l'élève (EQ-09) : jamais « Léa suit tes repas » quand elle ne les voit pas.
  assert.equal(hab.why, "Léa voit tes repas, sans chiffres.");
  assert.equal(hab.shared, true);
  const priv = E.nutritionFor(E.setConsent(w, { clientId: "julie", scope: "nutrition", value: false }, now), "julie", now);
  assert.equal(priv?.why, "Tes repas, sans chiffres. Léa ne les voit pas : c'est pour toi.");
  assert.equal(priv?.shared, false);
  // « aucune » : null (pas de carte), et pas de plan.nutrition.
  const none = E.updateClient(w, { clientId: "julie", nutrition: "aucune" }, now);
  assert.equal(E.nutritionFor(none, "julie", now), null);
  assert.equal(E.todayFor(none, "julie", now)?.nutrition, undefined);
  // « calories » sans données : pas de cible, ce qui manque est dit.
  const cal = E.updateClient(w, { clientId: "julie", nutrition: "calories" }, now);
  const c0 = E.nutritionFor(cal, "julie", now);
  assert.equal(c0?.target, null);
  assert.deepEqual(c0?.missing, ["poids", "taille", "âge"]);
  assert.equal(c0?.why, "Pas encore de cible chiffrée : Léa peut la fixer. En attendant, note tes repas : tu vois tes totaux.");
  // Cible fixée par le coach : total du jour et moyenne des 7 jours, jamais de « reste ».
  const fixed = E.updateClient(cal, { clientId: "julie", targets: { kcal: 1800, protein: 110 } }, now);
  const c1 = E.nutritionFor(fixed, "julie", now);
  assert.ok(c1 && c1.target && c1.week);
  assert.deepEqual([c1.target.kcal, c1.target.protein, c1.target.byCoach, c1.eaten.kcal], [1800, 110, true, 600]);
  assert.deepEqual([c1.week.days, c1.week.kcalAvg, c1.week.from, c1.week.to], [7, 600, addDays(MON, 1), addDays(MON, 7)]);
  assert.deepEqual([c1.left, c1.over], [{ kcal: 0, protein: 0, carbs: 0, fat: 0 }, 0]);
  assert.equal(c1.why, "Cible fixée par Léa : 1\u202f800 kcal par jour, en moyenne sur la semaine.");
  // Calculée seulement avec poids, taille, âge et sexe.
  let calc = E.updateClient(cal, { clientId: "julie", heightCm: 168, birthYear: 1992 }, now);
  calc = E.logWeight(calc, { clientId: "julie", kg: 64 }, T(addDays(MON, 8), 7));
  const c2 = E.nutritionFor(calc, "julie", now);
  assert.ok(c2 && c2.target && !c2.target.byCoach && c2.target.kcal >= c2.target.floorKcal);
  assert.deepEqual(c2.missing, []);
  assert.equal(E.nutritionFor(E.updateClient(calc, { clientId: "julie", sex: "X" }, now), "julie", now)?.target, null, "sexe non précisé : pas de calcul");
  // « macros » : le reste du jour.
  const mac = E.updateClient(fixed, { clientId: "julie", nutrition: "macros" }, now);
  const m = E.nutritionFor(mac, "julie", now);
  assert.deepEqual([m?.mode, m?.left, m?.over, m?.week], ["macros", { kcal: 1200, protein: 80, carbs: 139, fat: 36 }, 0, null]);
  let big = mac;
  for (let i = 0; i < 3; i++) big = E.logMeal(big, { clientId: "julie", label: "Gros repas", kcal: 600, protein: 30 }, T(addDays(MON, 8), 13 + i));
  assert.deepEqual([E.nutritionFor(big, "julie", now)?.over, E.nutritionFor(big, "julie", now)?.left.kcal], [600, 0]);
  // updateClient : valeurs invalides → même monde ; null efface.
  for (const bad of [{ nutrition: "tout" }, { targets: { kcal: 500 } }, { targets: { kcal: 2000, protein: 900 } }, { nutrition: 3 }]) assert.equal(E.updateClient(mac, { clientId: "julie", ...bad }, now), mac, JSON.stringify(bad));
  assert.equal(E.updateClient(mac, { clientId: "julie", nutrition: "macros" }, now), mac, "rien ne change : même monde");
  assert.equal("targets" in /** @type {any} */ (E.clientOf(E.updateClient(mac, { clientId: "julie", targets: null }, now), "julie")), false);
});

test("K6 bilans : proposition de calories seulement en mode chiffré ; repas bien sous la cible → pas de baisse", () => {
  /** @param {string} mode @param {number} kcal */
  const run = (mode, kcal) => {
    let w = joined({ goal: { type: "perte_de_poids", label: "Perdre 4 kg" }, heightCm: 168, birthYear: 1990, nutrition: mode });
    w = E.updateClient(w, { clientId: "julie", targets: { kcal: 2000, protein: 110 } }, T(MON, 9, 30));
    // Trois semaines : poids stable (plateau), toutes les séances faites, repas notés chaque jour.
    for (let d = 0; d < 21; d++) {
      const key = addDays(MON, d);
      w = E.logWeight(w, { clientId: "julie", kg: 70 + (d % 2) * 0.1 }, T(key, 7));
      w = E.logMeal(w, { clientId: "julie", label: "Journée", kcal, protein: 90 }, T(key, 13));
      if (d % 7 === 0 || d % 7 === 2 || d % 7 === 4) w = train(w, key);
    }
    return E.syncWorld(w, T(addDays(MON, 21), 9));
  };
  const ok = run("calories", 1950);
  const cal = ok.decisions.filter(d => d.kind === "calories");
  assert.equal(cal.length, 1, "plateau, apport proche de la cible : −150 kcal proposé");
  assert.equal(cal[0].status, "proposee");
  assert.equal(cal[0].data.to, 1850);
  const approved = E.approveDecision(ok, { decisionId: cal[0].id }, T(addDays(MON, 21), 10));
  assert.deepEqual(/** @type {any} */ (E.clientOf(approved, "julie")).targets, { kcal: 1850, protein: 110 });
  const undone = E.undoDecision(approved, { decisionId: cal[0].id, by: "coach" }, T(addDays(MON, 21), 11));
  assert.deepEqual(/** @type {any} */ (E.clientOf(undone, "julie")).targets, { kcal: 2000, protein: 110 });
  // La cible n'est pas tenue tout à fait : on part de ce qui est mangé (−150 sur 2 000 donnerait 1 850, presque comme maintenant).
  const less = run("calories", 1880).decisions.filter(d => d.kind === "calories");
  assert.deepEqual(less.map(d => [d.title, d.data.to]), [["−270 kcal par jour", 1730]]);
  assert.match(less[0].why.replace(/[\u202f\u00a0]/g, " "), /1 880 kcal en moyenne\)\. Proposition : à partir de cette moyenne, 2 000 → 1 730 kcal par jour/);
  // Bien au-dessus de la cible : baisser un chiffre qui n'est pas suivi ne sert à rien.
  const over = run("calories", 2300);
  assert.equal(over.decisions.filter(d => d.kind === "calories").length, 0, "au-dessus de la cible : pas de baisse");
  assert.match(JSON.stringify(over.checkins.filter(c => c.status === "a_valider").map(c => c.summary)).replace(/[\u202f\u00a0]/g, " "), /apport noté au-dessus de la cible \(2 300 \/ 2 000 kcal\) : d'abord retrouver la cible avec Julie, avant de la baisser\./);
  const under = run("calories", 1300);
  assert.equal(under.decisions.filter(d => d.kind === "calories").length, 0, "65 % de la cible : pas de baisse");
  const chk = under.checkins.find(c => c.clientId === "julie" && c.status === "a_valider");
  assert.ok(chk);
  assert.match(JSON.stringify(chk.summary), /Apport noté bien sous la cible \(1\u202f300 \/ 2\u202f000 kcal\) : vérifier avec Julie avant de baisser\./);
  assert.equal(run("habitudes", 1950).decisions.filter(d => d.kind === "calories").length, 0, "mode « habitudes » : aucune proposition chiffrée");
});

/* ================= K7 ================= */

test("K7 programProgress et carte de fin de programme : 7 jours avant, prolonger, nouveau cycle", () => {
  let w = joined();
  const p = E.programFor(w, "julie");
  assert.ok(p);
  assert.equal(p.weeks, 8);
  assert.deepEqual(E.programProgress(w, "julie", T(MON, 10)), { week: 1, weeks: 8, startedOn: MON, endsOn: addDays(MON, 55), daysLeft: 55, over: false });
  assert.deepEqual(E.programProgress(w, "julie", T(addDays(MON, 20), 10)), { week: 3, weeks: 8, startedOn: MON, endsOn: addDays(MON, 55), daysLeft: 35, over: false });
  assert.equal(E.programProgress(w, "inconnu", T(MON, 10)), null);
  assert.equal(E.programProgress(E.updateProgram(w, { program: { ...p, weeks: undefined } }, T(MON, 10)), "julie", T(MON, 10)), null, "sans durée");
  const fin = (/** @type {World} */ x, /** @type {number} */ t) => E.queue(x, t, { all: true }).find(c => c.ref && c.ref.kind === "fin_programme");
  assert.equal(fin(w, T(addDays(MON, 47), 10)), undefined, "8 jours avant : rien");
  const titles = [[48, "Programme de Julie : fin dans 7 jours"], [54, "Programme de Julie : fin demain"], [55, "Programme de Julie se termine aujourd'hui"],
    [56, "Programme de Julie terminé hier"], [60, "Programme de Julie terminé depuis 5 jours"]];
  for (const [d, title] of titles) assert.equal(fin(w, T(addDays(MON, /** @type {number} */ (d)), 10))?.title, title, String(d));
  const t = T(addDays(MON, 50), 10);
  const card = fin(w, t);
  assert.ok(card);
  assert.equal(card.id, `c-act-fin-${p.id}-${addDays(MON, 55)}`);
  assert.equal(card.type, "activite");
  assert.deepEqual(card.actions, [{ id: "nouveau_cycle", label: "Nouveau cycle", primary: true }, { id: "prolonger", label: "Prolonger de 4 semaines" }, { id: "plus_tard", label: "Plus tard" }]);
  assert.deepEqual(card.ref, { kind: "fin_programme", programId: p.id, templateId: "tpl-fullbody-debutant", endsOn: addDays(MON, 55), daysLeft: 5, over: false, week: 8, weeks: 8,
    assignPath: "#/coach/assigner/tpl-fullbody-debutant?eleve=julie&cycle=1" });
  assert.equal(E.resolveCard(w, card.id, "nouveau_cycle", t), w, "nouveau cycle : la vue navigue, le monde ne change pas");
  const longer = E.resolveCard(w, card.id, "prolonger", t);
  assert.equal(E.programFor(longer, "julie")?.weeks, 12);
  assert.equal(E.programProgress(longer, "julie", t)?.endsOn, addDays(MON, 83));
  assert.equal(fin(longer, t), undefined, "plus de carte : il reste 33 jours");
  assert.match(longer.messages[longer.messages.length - 1].text || "", /prolongé de 4 semaines par Léa : fin le /);
  assert.equal(E.resolveCard(longer, card.id, "prolonger", t), longer, "carte disparue : même monde");
  // Nouveau programme assigné : la carte disparaît.
  const next = E.assignProgram(w, { templateId: "tpl-haut-bas", clientIds: ["julie"] }, t);
  assert.equal(fin(next, t + 60000), undefined);
  // Invité pas encore arrivé : pas d'avancement.
  const inv = E.addClient(blank(T(MON, 9)), { firstName: "", level: "complet", timezone: TZ, templateId: "tpl-fullbody-debutant" }, T(MON, 9));
  assert.equal(E.programProgress(inv, inv.clients[0].id, T(MON, 10)), null);
});

test("K7 nouveau cycle à début différé : assignProgram({ start: 'apres_actuel' | date }), bascule par syncWorld", () => {
  let w = joined();
  for (const d of [MON, addDays(MON, 2)]) w = train(w, d);
  const cur = E.programFor(w, "julie");
  assert.ok(cur);
  const end = addDays(MON, 55); // fin du programme en cours (8 semaines)
  const t = T(addDays(MON, 50), 10);
  // Option inconnue : même monde.
  for (const bad of ["demain", "2026-13-01", 42, { at: 1 }]) assert.equal(E.assignProgram(w, { templateId: "tpl-haut-bas", clientIds: ["julie"], start: bad }, t), w, String(bad));
  const n = E.assignProgram(w, { templateId: "tpl-haut-bas", clientIds: ["julie"], start: "apres_actuel", id: "prg_cycle2" }, t);
  const c = E.clientOf(n, "julie");
  assert.ok(c);
  assert.equal(c.programId, cur.id, "le programme en cours continue jusqu'à sa fin");
  assert.deepEqual(c.nextProgram, { programId: "prg_cycle2", startsOn: addDays(end, 1) });
  const nx = n.programs.find(p => p.id === "prg_cycle2");
  assert.ok(nx && nx.templateId === "tpl-haut-bas" && nx.assignedAt === T(addDays(end, 1), 4));
  assert.ok((n.messages[n.messages.length - 1].text || "").startsWith("Nouveau programme de Léa : Haut / Bas"));
  assert.ok((n.messages[n.messages.length - 1].text || "").endsWith(`Il prend la suite de ton programme actuel le ${fmt(addDays(end, 1))}`.replace(/\.?$/, ".")), "un seul point après la date abrégée");
  assert.doesNotMatch(n.messages[n.messages.length - 1].text || "", /\.\.$/);
  // Avant le début : même agenda, plus de carte « fin de programme », l'avancement annonce la suite.
  assert.deepEqual(E.agendaFor(n, "julie", t)?.today, E.agendaFor(w, "julie", t)?.today, "même journée qu'avant");
  assert.deepEqual(E.programProgress(n, "julie", t), { ...E.programProgress(w, "julie", t), next: { programId: "prg_cycle2", name: nx.name, startsOn: addDays(end, 1) } });
  assert.equal(E.queue(n, t, { all: true }).find(x => x.ref && x.ref.kind === "fin_programme"), undefined, "la suite est prévue : pas de carte");
  assert.equal(E.syncWorld(n, T(end, 12)).clients[0].programId, cur.id, "dernier jour : toujours l'ancien");
  // Le jour venu, la synchronisation bascule : nouveau programme, semaine 1, plus d'attente.
  const day1 = T(addDays(end, 1), 8);
  const s = E.syncWorld(n, day1);
  const c2 = E.clientOf(s, "julie");
  assert.ok(c2);
  assert.equal(c2.programId, "prg_cycle2");
  assert.equal("nextProgram" in c2, false);
  assert.deepEqual(E.programProgress(s, "julie", day1), { week: 1, weeks: /** @type {number} */ (nx.weeks), startedOn: addDays(end, 1), endsOn: addDays(end, /** @type {number} */ (nx.weeks) * 7), daysLeft: /** @type {number} */ (nx.weeks) * 7 - 1, over: false });
  assert.ok(s.messages.some(m => m.clientId === "julie" && m.text === `${nx.name} commence aujourd'hui.`));
  assert.equal(E.syncWorld(s, day1 + 3600000).clients[0].programId, "prg_cycle2", "une seule bascule");
  // Date choisie : ce jour-là ; date passée ou aujourd'hui : tout de suite ; un cycle en attente est remplacé.
  const dated = E.assignProgram(n, { templateId: "tpl-fullbody-debutant", clientIds: ["julie"], start: addDays(MON, 60), id: "prg_cycle3" }, t);
  assert.deepEqual(E.clientOf(dated, "julie")?.nextProgram, { programId: "prg_cycle3", startsOn: addDays(MON, 60) });
  assert.equal(dated.programs.some(p => p.id === "prg_cycle2"), false, "l'ancien cycle en attente est retiré");
  const now2 = E.assignProgram(n, { templateId: "tpl-fullbody-debutant", clientIds: ["julie"], start: addDays(MON, 50), id: "prg_now" }, t);
  assert.equal(E.clientOf(now2, "julie")?.programId, "prg_now");
  assert.equal("nextProgram" in /** @type {any} */ (E.clientOf(now2, "julie")), false, "assigné tout de suite : plus de cycle en attente");
  // Programme sans fin connue : « après l'actuel » commence tout de suite.
  const open = E.updateProgram(w, { program: { ...cur, weeks: undefined } }, t);
  assert.equal(E.clientOf(E.assignProgram(open, { templateId: "tpl-haut-bas", clientIds: ["julie"], start: "apres_actuel", id: "prg_x" }, t), "julie")?.programId, "prg_x");
});

test("K7 cycle en attente : cancelNextProgram (annulé, copie retirée) et startNextProgramNow (tout de suite, daté de maintenant)", () => {
  let w = joined();
  w = train(w, MON);
  const cur = E.programFor(w, "julie");
  assert.ok(cur);
  const t = T(addDays(MON, 50), 10);
  // Rien en attente : même monde (et arguments invalides).
  for (const bad of [{ clientId: "julie" }, { clientId: "inconnu" }, {}, { clientId: 7 }]) {
    assert.equal(E.cancelNextProgram(w, bad, t), w, JSON.stringify(bad));
    assert.equal(E.startNextProgramNow(w, bad, t), w, JSON.stringify(bad));
  }
  const n = E.assignProgram(w, { templateId: "tpl-haut-bas", clientIds: ["julie"], start: "apres_actuel", id: "prg_cycle2" }, t);
  const startsOn = addDays(MON, 56);
  const name = /** @type {any} */ (n.programs.find(p => p.id === "prg_cycle2")).name;
  // Annuler : l'élève garde son programme, plus rien en attente, la copie disparaît, l'élève est prévenu.
  const cancelled = E.cancelNextProgram(n, { clientId: "julie" }, t + 60000);
  const c1 = /** @type {any} */ (E.clientOf(cancelled, "julie"));
  assert.equal(c1.programId, cur.id);
  assert.equal("nextProgram" in c1, false);
  assert.equal(cancelled.programs.some(p => p.id === "prg_cycle2"), false);
  assert.equal(cancelled.messages[cancelled.messages.length - 1].text, `Le programme ${name} prévu le ${fmt(startsOn)} est annulé.`);
  assert.equal(E.cancelNextProgram(cancelled, { clientId: "julie" }, t + 120000), cancelled, "déjà annulé : même monde");
  assert.ok(E.queue(cancelled, t + 60000, { all: true }).some(x => x.ref && x.ref.kind === "fin_programme"), "la fin de programme redevient à préparer");
  // Lancer maintenant : la copie devient le programme, datée de maintenant, semaine 1 dès aujourd'hui.
  const go = t + 90000;
  const now2 = E.startNextProgramNow(n, { clientId: "julie" }, go);
  const c2 = /** @type {any} */ (E.clientOf(now2, "julie"));
  assert.equal(c2.programId, "prg_cycle2");
  assert.equal("nextProgram" in c2, false);
  assert.equal(/** @type {any} */ (E.programFor(now2, "julie")).assignedAt, go);
  const pp = E.programProgress(now2, "julie", go);
  assert.ok(pp && pp.week === 1 && pp.startedOn === addDays(MON, 50) && !("next" in pp));
  assert.equal(now2.messages[now2.messages.length - 1].text, `${name} commence aujourd'hui.`);
  assert.equal(E.agendaFor(now2, "julie", go)?.next?.sessionId !== undefined, true, "des séances prévues tout de suite");
  assert.equal(E.startNextProgramNow(now2, { clientId: "julie" }, go + 1000), now2, "plus rien en attente");
  // Commandes du moteur (run / COMMANDS).
  assert.equal(typeof E.COMMANDS.cancelNextProgram, "function");
  assert.equal(typeof E.COMMANDS.startNextProgramNow, "function");
});

test("K7 programmes d'avant : les semaines d'avant le nouveau programme se jugent avec l'ancien rythme", () => {
  let w = joined(); // lundi, mercredi, vendredi depuis le lundi 2 novembre
  for (const d of [MON, addDays(MON, 2), addDays(MON, 7)]) w = train(w, d); // vendredi 6, mercredi 11, vendredi 13 manqués
  const cur = E.programFor(w, "julie");
  assert.ok(cur);
  const mon3 = addDays(MON, 14);
  const t = T(mon3, 10);
  // Nouveau programme tout de suite (lundi, mardi, jeudi, vendredi) : l'ancien rejoint pastPrograms.
  const n = E.assignProgram(w, { templateId: "tpl-haut-bas", clientIds: ["julie"] }, t);
  const c = /** @type {any} */ (E.clientOf(n, "julie"));
  assert.deepEqual(c.pastPrograms, [{ programId: cur.id, from: MON, to: addDays(MON, 13), schedule: { mode: "fixe", days: [1, 3, 5] } }]);
  const days = E.daysOf(n, "julie");
  const adh = E.weeklyAdherence(c, E.programFor(n, "julie"), days, 3, mon3);
  assert.deepEqual(adh, [{ week: MON, planned: 3, done: 2, missed: [addDays(MON, 4)] }, { week: addDays(MON, 7), planned: 3, done: 1, missed: [addDays(MON, 9), addDays(MON, 11)] },
    { week: mon3, planned: 4, done: 0, missed: [], ahead: 4 }]); // la semaine en cours : son total entier, celui de la fiche (V5C-07)
  assert.deepEqual(E.plannedIn(c, E.programFor(n, "julie"), days, MON, addDays(MON, 13), mon3).missed, [addDays(MON, 4), addDays(MON, 9), addDays(MON, 11)]);
  // Sans cette mémoire (monde d'avant), les jours d'avant restent neutres : une séance faite compte comme prévue.
  const { pastPrograms, ...bare } = c;
  assert.deepEqual(E.weeklyAdherence(bare, E.programFor(n, "julie"), days, 3, mon3).map(x => x.planned - (x.ahead || 0)), [2, 1, 0]);
  // Réassigné le même jour : le programme d'une journée n'a été suivi aucun jour, rien de plus.
  const again = E.assignProgram(n, { templateId: "tpl-fullbody-debutant", clientIds: ["julie"] }, t + 60000);
  assert.deepEqual(/** @type {any} */ (E.clientOf(again, "julie")).pastPrograms, c.pastPrograms);
  // Huit programmes d'avant au plus.
  let m = n;
  for (let i = 1; i <= 10; i++) m = E.assignProgram(m, { templateId: i % 2 ? "tpl-fullbody-debutant" : "tpl-haut-bas", clientIds: ["julie"] }, T(addDays(mon3, i), 10));
  const past = /** @type {any} */ (E.clientOf(m, "julie")).pastPrograms;
  assert.equal(past.length, 8);
  assert.deepEqual(past.map((/** @type {any} */ e) => e.from), Array.from({ length: 8 }, (_, i) => addDays(mon3, i + 2)));
  // Cycle en attente : bascule le jour venu (veille incluse dans l'ancien), ou tout de suite (hier inclus).
  const q = E.assignProgram(w, { templateId: "tpl-haut-bas", clientIds: ["julie"], start: addDays(MON, 21), id: "prg_q" }, t);
  assert.equal(/** @type {any} */ (E.clientOf(q, "julie")).pastPrograms, undefined, "rien tant que le cycle n'a pas commencé");
  const synced = E.syncWorld(q, T(addDays(MON, 22), 9));
  assert.deepEqual(/** @type {any} */ (E.clientOf(synced, "julie")).pastPrograms, [{ programId: cur.id, from: MON, to: addDays(MON, 20), schedule: { mode: "fixe", days: [1, 3, 5] } }]);
  const now = E.startNextProgramNow(q, { clientId: "julie" }, T(addDays(MON, 16), 9));
  // `next` (VC-07) : le cycle démarré avant l'heure garde son jour, pour revenir au programme d'avant comme si de rien n'était.
  assert.deepEqual(/** @type {any} */ (E.clientOf(now, "julie")).pastPrograms, [{ programId: cur.id, from: MON, to: addDays(MON, 15), schedule: { mode: "fixe", days: [1, 3, 5] }, next: { programId: "prg_q", startsOn: addDays(MON, 21) } }]);
});

test("rythme souple : une séance faite compte comme prévue (jamais « 1 faite sur 0 prévue » le jour d'arrivée)", () => {
  const SUN = addDays(MON, 6);
  let w = joined({}, SUN);
  const p = E.programFor(w, "julie");
  assert.ok(p);
  w = E.updateProgram(w, { program: { ...p, schedule: { mode: "souple", perWeek: 2 } } }, T(SUN, 9));
  w = train(w, SUN);
  const c = /** @type {any} */ (E.clientOf(w, "julie"));
  assert.deepEqual(E.weeklyAdherence(c, E.programFor(w, "julie"), E.daysOf(w, "julie"), 1, SUN), [{ week: MON, planned: 1, done: 1, missed: [] }]);
  // Semaine pleine : toujours « 2 prévues », même avec trois séances faites.
  for (const d of [addDays(SUN, 1), addDays(SUN, 3), addDays(SUN, 5)]) w = train(w, d);
  const wk = E.weeklyAdherence(c, E.programFor(w, "julie"), E.daysOf(w, "julie"), 1, addDays(SUN, 7));
  assert.deepEqual(wk, [{ week: addDays(SUN, 1), planned: 2, done: 3, missed: [] }]);
});

/* ================= K8 ================= */

test("K8 présentiel pas noté : rien de décalé, carte « pas notée » (jamais « n'est pas venue »), décompter du forfait (une fois)", () => {
  let w = joined({ format: "presentiel" });
  w = E.setBilling(w, { clientId: "julie", formula: "forfait", price: 480, sessionsTotal: 10, sessionsUsed: 4 }, T(MON, 9));
  w = E.logSessionForClient(w, { clientId: "julie", date: MON }, T(MON, 20));
  const first = E.daysOf(w, "julie")[MON]?.sessions?.[0]?.sessionId;
  const fri = addDays(MON, 4), wed = addDays(MON, 2);
  const now = T(addDays(MON, 5), 10); // samedi
  w = E.syncWorld(w, now);
  const ag = E.agendaFor(w, "julie", now);
  assert.ok(ag);
  const absent = ag.days.filter(d => d.absent);
  assert.deepEqual(absent.map(d => [d.date, d.status]), [[wed, "manquee"], [fri, "manquee"]]);
  assert.equal(ag.events.length, 0, "aucun décalage, aucun événement");
  assert.equal(w.decisions.filter(d => d.clientId === "julie" && d.family === "logistique").length, 0);
  // La rotation n'avance pas : la séance qui suit la première attend le prochain rendez-vous.
  assert.notEqual(absent[0].sessionId, first);
  assert.equal(absent[1].sessionId, absent[0].sessionId);
  assert.equal(ag.next?.sessionId, absent[0].sessionId);
  const cards = E.queue(w, now).filter(c => c.ref && c.ref.kind === "absence");
  assert.deepEqual(cards.map(c => c.title), ["Julie : séance de vendredi pas notée", "Julie : séance de mercredi pas notée"]);
  const c = cards[0];
  assert.equal(c.id, `c-act-abs-julie-${fri}`);
  assert.deepEqual(c.actions, [{ id: "noter", label: "Séance faite : la noter", primary: true }, { id: "decompter", label: "Décompter du forfait" }, { id: "pas_la", label: "Pas eu lieu" }]);
  assert.deepEqual(c.ref, { kind: "absence", date: fri, sessionId: absent[1].sessionId, sessionName: absent[1].name });
  assert.equal(E.resolveCard(w, c.id, "noter", now), w, "noter : la vue ouvre « Séance faite avec moi »");
  const d1 = E.resolveCard(w, c.id, "decompter", now);
  assert.equal(E.clientOf(d1, "julie")?.billing.sessionsUsed, 6, "4 + la séance du lundi + l'absence");
  assert.equal(E.resolveCard(d1, c.id, "decompter", now + 1000), d1, "jamais deux fois");
  assert.ok(!E.queue(d1, now + 2000).some(x => x.id === c.id));
  // Elle était venue : la séance notée efface l'absence et la carte.
  const noted = E.logSessionForClient(w, { clientId: "julie", date: fri }, now);
  assert.ok(!E.queue(noted, now + 1000).some(x => x.id === c.id));
  assert.ok(!E.agendaFor(noted, "julie", now + 1000)?.days.some(d => d.date === fri && d.absent));
  // Paiement à la séance, abonnement : le même titre pour tout le monde, sans supposer qui n'est pas venu.
  const m = E.updateClient(E.setBilling(w, { clientId: "julie", formula: "seance", price: 55 }, now), { clientId: "julie", sex: "M", firstName: "Gérard" }, now);
  const cm = E.queue(m, now).find(x => x.id === c.id);
  assert.equal(cm?.title, "Gérard : séance de vendredi pas notée");
  assert.deepEqual(cm?.actions.map(a => a.label), ["Séance faite : la noter", "Facturer la séance", "Pas eu lieu"]);
  const paid = E.resolveCard(m, c.id, "decompter", now);
  assert.ok(E.clientOf(paid, "julie")?.billing.payments.some(p => p.id === `pay_abs_julie_${fri}` && p.amount === 55 && p.status === "en_attente"));
  const x = E.updateClient(E.setBilling(w, { clientId: "julie", formula: "mensuel", price: 150 }, now), { clientId: "julie", sex: "X", firstName: "Sam" }, now);
  const cx = E.queue(x, now).find(y => y.id === c.id);
  assert.equal(cx?.title, "Sam : séance de vendredi pas notée");
  assert.deepEqual(cx?.actions.map(a => a.id), ["noter", "pas_la", "vu"], "mensuel : rien à décompter");
  // Hybride : seuls les jours avec le coach (vendredi) ; le mercredi à distance suit la règle (décalé). Elle a déjà
  // commencé (séance du lundi) : avant la toute première séance, aucune règle ne s'applique (ED-18).
  const h0 = E.updateClient(joined({ format: "hybride" }), { clientId: "julie", coachDays: [5] }, T(MON, 9, 30));
  const h = E.syncWorld(E.logSessionForClient(h0, { clientId: "julie", date: MON }, T(MON, 20)), now);
  const hag = E.agendaFor(h, "julie", now);
  assert.deepEqual(hag?.days.filter(d => d.absent).map(d => d.date), [fri]);
  assert.ok(hag?.events.some(e => e.kind === "seance_decalee"));
});

/* ================= K9 ================= */

test("K9 temps gagné : un seul barème exporté, détail par type, journées recalculées exclues", () => {
  assert.equal(Object.isFrozen(E.SAVED_MINUTES), true);
  assert.equal("journee_recalculee" in E.SAVED_MINUTES, false);
  assert.equal(E.SAVED_MINUTES.bilan_prepare, 10);
  const now = T("2026-12-20", 10);
  const w = simulate({ now });
  const a = E.autopilot(w, now - 7 * 86400000, now);
  assert.ok(a.count > 0 && a.minutes > 0);
  assert.equal(a.minutes, a.breakdown.reduce((s, k) => s + k.minutes, 0));
  assert.equal(a.count, a.breakdown.reduce((s, k) => s + k.count, 0));
  for (const k of a.breakdown) {
    assert.equal(k.minutesEach, /** @type {any} */ (E.SAVED_MINUTES)[k.kind]);
    assert.equal(k.minutes, k.count * k.minutesEach);
    assert.doesNotMatch(k.label, /\d/, "libellé sans nombre");
  }
  assert.deepEqual(a.breakdown.map(k => k.minutes), [...a.breakdown.map(k => k.minutes)].sort((x, y) => y - x));
  assert.equal(a.minutesSaved, a.minutes);
});

/* ================= K10 ================= */

test("K10 deuxième séance : signalée sans bloquer, comptée dans l'agenda", () => {
  let w = train(joined(), MON, 10);
  const again = E.canStartSession(w, "julie", T(MON, 18));
  assert.deepEqual(again, { ok: true, second: true, why: "Deuxième séance aujourd'hui ? Léa le verra." });
  assert.deepEqual(E.canStartSession(joined(), "julie", T(MON, 18)), { ok: true, why: "" });
  w = train(w, MON, 18);
  assert.equal(E.canStartSession(w, "julie", T(MON, 20)).why, "Troisième séance aujourd'hui ? Léa le verra.");
  const ag = E.agendaFor(w, "julie", T(MON, 20));
  const today = ag?.days.find(d => d.date === MON);
  assert.deepEqual([today?.status, today?.count], ["faite", 2]);
  // La deuxième séance avance la rotation : mercredi, la troisième séance du programme.
  const p = E.programFor(w, "julie");
  assert.equal(E.agendaFor(w, "julie", T(addDays(MON, 2), 9))?.today.sessionId, p?.sessions[2 % (p?.sessions.length || 1)].id);
  const solo = /** @type {World} */ ({ ...train(joined(), MON, 10), coach: null, ns: "solo" });
  assert.equal(E.canStartSession(solo, "julie", T(MON, 18)).why, "Deuxième séance aujourd'hui ?");
});

/* ================= K11 ================= */

test("K11 invitation sans prénom : nom provisoire numéroté, rien de prévu avant l'arrivée, puis « a rejoint »", () => {
  const t = T(MON, 9);
  let w = E.addClient(blank(t), { firstName: "", level: "complet", timezone: TZ, templateId: "tpl-fullbody-debutant" }, t);
  w = E.addClient(w, { firstName: "  ", level: "complet", timezone: TZ }, t + 1000);
  assert.deepEqual(w.clients.map(c => [c.firstName, /** @type {any} */ (c).provisionalName]), [["Nouvel élève", true], ["Nouvel élève 2", true]]);
  assert.equal(E.addClient(w, { level: "complet" }, t), w, "sans firstName : appel invalide");
  const c = w.clients[0];
  assert.equal(c.sex, "X");
  assert.equal("birthYear" in c, false, "rien d'inventé");
  const st = E.clientState(w, c.id, T(addDays(MON, 3), 10));
  assert.deepEqual([st.label, st.sentence], ["Invitation envoyée", "Invitation envoyée, en attente de son arrivée."]);
  const ag = E.agendaFor(w, c.id, T(addDays(MON, 3), 10));
  assert.equal(ag?.today.waiting, true);
  assert.ok(ag?.days.every(d => d.status === "repos"), "aucune séance prévue avant l'arrivée");
  assert.deepEqual(E.queue(w, T(addDays(MON, 3), 10)).filter(x => x.clientId === c.id), []);
  // Arrivée mercredi avec son prénom.
  const at = T(addDays(MON, 2), 19);
  const j = E.acceptInvite(w, { code: /** @type {any} */ (c.invite).code, firstName: "Lucas" }, at);
  const jc = E.clientOf(j, c.id);
  assert.deepEqual([jc?.firstName, "provisionalName" in /** @type {any} */ (jc), jc?.invite?.joinedAt, j.me.clientId], ["Lucas", false, at, c.id]);
  assert.equal(j.messages[j.messages.length - 1].text, "Lucas a rejoint le suivi de Léa.");
  const card = E.queue(j, at + 60000).find(x => x.ref && x.ref.kind === "arrivee");
  assert.equal(card?.title, "Lucas a rejoint ton suivi");
  assert.equal(card?.id, `c-act-joined-${c.id}-${at}`);
  // Sa première séance dans la foulée : la carte le dit, et la réponse prête prend des nouvelles (jamais un bravo : on ne sait pas comment ça s'est passé).
  const date = addDays(MON, 2), log = { id: "log-une", sessionId: "", name: "Séance A", status: "faite", startedAt: at + 60000, endedAt: at + 1800000, rpe: 6, note: "", sets: [] };
  const begun = /** @type {World} */ (/** @type {any} */ ({ ...j, days: { ...j.days, [c.id]: { ...j.days[c.id], [date]: { date, sessions: [log] } } } })), told = /** @type {any} */ (E.queue(begun, at + 1860000).find(x => x.ref && x.ref.kind === "arrivee"));
  assert.match(told.why, /Première séance déjà faite\.$/);
  assert.match(E.draftFor(begun, told, at + 1860000), /première séance.*(?:Comment tu te sens après|raconte-moi)/);
  assert.doesNotMatch(E.draftFor(begun, told, at + 1860000), /bravo|Fais ta première|t'attend/i);
  assert.match(E.draftFor(j, /** @type {any} */ (card), at + 60000), /première séance quand tu veux|avant ta première séance/);
  assert.notEqual(E.clientState(j, c.id, at + 60000).label, "Invitation envoyée");
  assert.ok(E.agendaFor(j, c.id, at + 60000)?.days.some(d => d.status === "prevue"));
  assert.equal(E.programProgress(j, c.id, at + 60000)?.startedOn, addDays(MON, 2), "le programme commence à l'arrivée");
  // Deuxième ouverture : rien ne change ; un vrai prénom n'est jamais remplacé.
  assert.equal(E.acceptInvite(j, { code: /** @type {any} */ (c.invite).code, firstName: "Autre" }, at + 1000).clients[0].firstName, "Lucas");
  const named = E.addClient(blank(t), { firstName: "Zoé", level: "complet" }, t);
  assert.equal(E.acceptInvite(named, { code: /** @type {any} */ (named.clients[0].invite).code, firstName: "Zoe" }, t + 1).clients[0].firstName, "Zoé");
  // Mot du coach : « Nouveau client », « Nouvel athlète ».
  const wc = E.setCoach(blank(t), { word: "client" }, t);
  assert.equal(E.addClient(wc, { firstName: "" }, t).clients[0].firstName, "Nouveau client");
  // Séance notée par le coach (présentiel) avant l'ouverture de l'invitation : l'élève est bien là.
  const pres = E.logSessionForClient(E.updateClient(w, { clientId: c.id, format: "presentiel" }, t), { clientId: c.id, date: MON }, T(MON, 20));
  assert.notEqual(E.clientState(pres, c.id, T(MON, 21)).label, "Invitation envoyée");
});

/* ================= K13 ================= */

test("K13 pastille du cycle : showOnHome booléen, défaut absent (faux), même monde si rien ne change", () => {
  let w = joined();
  w = E.setCycleSettings(w, { clientId: "julie", enabled: true, regular: true, share: "rien" }, T(MON, 9));
  assert.equal(E.clientOf(w, "julie")?.cycle?.showOnHome, undefined);
  const on = E.setCycleSettings(w, { clientId: "julie", showOnHome: true }, T(MON, 10));
  assert.equal(E.clientOf(on, "julie")?.cycle?.showOnHome, true);
  assert.equal(E.setCycleSettings(on, { clientId: "julie", showOnHome: true }, T(MON, 11)), on);
  assert.equal(E.setCycleSettings(on, { clientId: "julie", showOnHome: "oui" }, T(MON, 11)), on);
  assert.equal(E.clientOf(E.setCycleSettings(on, { clientId: "julie", showOnHome: false }, T(MON, 11)), "julie")?.cycle?.showOnHome, false);
  // Le plan ne change jamais avec le cycle.
  assert.deepEqual(E.todayFor(on, "julie", T(addDays(MON, 2), 9)), E.todayFor(w, "julie", T(addDays(MON, 2), 9)));
});

/* ================= C-P1-8 ================= */

test("propagation : seulement si le modèle a une version plus récente, et seulement ce qui a changé dans le modèle", () => {
  let w = joined();
  const base = repairProgram({ ...getTemplate("tpl-fullbody-debutant"), id: "tpl_lea", name: "Full body de Léa", clientId: undefined, version: 1 });
  w = E.updateProgram(w, { program: base }, T(MON, 10));
  w = E.assignProgram(w, { templateId: "tpl_lea", clientIds: ["julie"] }, T(MON, 10, 5));
  assert.deepEqual(E.propagationPreview(w, "tpl_lea"), [], "copie à jour : rien à propager");
  // Réglage propre à l'élève (charge, séries) : jamais signalé comme un changement du modèle.
  const mine = /** @type {any} */ (structuredClone(E.programFor(w, "julie")));
  mine.sessions[0].blocks[1].items[0].sets = 5;
  w = E.updateProgram(w, { program: mine }, T(MON, 11));
  assert.deepEqual(E.propagationPreview(w, "tpl_lea"), []);
  // Le modèle change un autre exercice : seul ce changement est proposé, le réglage de l'élève est gardé.
  const tpl = /** @type {any} */ (structuredClone(E.templateOf(w, "tpl_lea")));
  tpl.sessions[0].blocks[1].items[1].sets = 4;
  w = E.updateProgram(w, { program: tpl }, T(MON, 12));
  const prev = E.propagationPreview(w, "tpl_lea");
  assert.equal(prev.length, 1);
  assert.equal(prev[0].changes.length, 1, JSON.stringify(prev[0].changes));
  w = E.propagateTemplate(w, { templateId: "tpl_lea" }, T(MON, 13));
  const after = E.programFor(w, "julie");
  assert.equal(after?.sessions[0].blocks[1].items[0].sets, 5, "réglage de l'élève gardé");
  assert.equal(after?.sessions[0].blocks[1].items[1].sets, 4);
  assert.deepEqual(E.propagationPreview(w, "tpl_lea"), [], "à jour après propagation");
});
