// @ts-check
// Signe grave ÉCRIT (fil, bilan, note) : le message part ET l'alerte Sécurité est levée au premier envoi ; la carte
// Sécurité porte le message (pas de carte « Question » à 24 h en plus). Une alerte écrite se retire si l'élève ne
// parlait pas d'un signe chez lui (« j'ai fait un malaise rien qu'en lisant le programme ») ; jamais le bouton rouge ni les idées noires.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";
import { stopScreenFor, STOP_SCREEN } from "../../src/ai/safety.js";
import { practicalQuestion, worried } from "../../src/views/student/thread-composer.js";

/** @typedef {import("../../src/lib/types.js").World} World */

const TZ = "Europe/Paris";
/** @param {string} day @param {number} h @param {number} [m] */
const T = (day, h, m = 0) => tsAt(day, h, m, TZ);
const MON = "2026-12-07";

/** Alex, programme le lundi, le mercredi et le vendredi. */
function world() {
  const t = T("2026-11-30", 9);
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.addClient(w, { firstName: "Alex", level: "complet", timezone: TZ, id: "alex", templateId: "tpl-fullbody-debutant" }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  const p = E.programFor(w, "alex");
  assert.ok(p);
  return E.updateProgram(w, { program: { ...p, schedule: { mode: "fixe", days: [1, 3, 5] } } }, t);
}

/** Ce que fait le fil quand l'élève envoie un texte qui décrit un signe grave. @param {World} w @param {string} text @param {number} now */
function sendGrave(w, text, now, id = "m-grave") {
  const n = E.sendMessage(w, { id, clientId: "alex", from: "eleve", kind: "texte", text }, now);
  return E.reportAlert(n, { clientId: "alex", kind: "coeur", note: text, source: "texte", quoted: true, msgId: id }, now);
}

const msgsOf = (/** @type {World} */ w) => (w.messages || []).filter(m => m.clientId === "alex");

test("fil : le message part et l'alerte est levée au premier envoi ; la carte Sécurité le porte, pas de carte Question", () => {
  const text = "J'ai une douleur dans la poitrine et je suis essoufflée depuis la séance, c'est normal ?";
  const now = T(MON, 21, 40);
  const w = sendGrave(world(), text, now);
  const msgs = msgsOf(w);
  const mine = msgs.find(m => m.id === "m-grave");
  assert.ok(mine && mine.from === "eleve" && mine.text === text, "le message de l'élève est dans le fil");
  const ev = msgs.find(m => m.from === "app" && m.kind === "evenement" && m.ref && m.ref.type === "alerte");
  assert.ok(ev, "événement d'alerte dans le fil");
  assert.match(String(ev.text), /Douleur à la poitrine signalée\. Alerte transmise à /);
  assert.ok(!String(ev.text).includes("poitrine et je suis essoufflée"), "le texte n'est pas recopié dans l'événement (il est juste au-dessus)");
  const al = E.alertsOf(E.daysOf(w, "alex")[MON]).pop();
  assert.ok(al && al.source === "texte" && al.msgId === "m-grave" && al.note === text);
  const q = E.queue(w, now + 60000);
  const sec = q.find(k => k.id === `c-sec-alert-${al.id}`);
  assert.ok(sec && sec.top, "carte Sécurité en tête de file");
  assert.ok(!sec.actions.some(a => a.id === "plus_tard"), "pas de « Plus tard » sur la carte Sécurité");
  assert.ok(!q.some(k => k.type === "question" && k.clientId === "alex"), "pas de carte « Question » pour ce message");
  // La journée passe en repos et aucune séance ne démarre.
  const plan = E.todayFor(w, "alex", now + 60000);
  assert.ok(plan && plan.agenda.today.alert);
  assert.equal(E.canStartSession(w, "alex", now + 60000).ok, false);
  // Un autre message, sans signe grave, refait une carte Question (seul le message de l'alerte est couvert).
  const w2 = E.sendMessage(w, { clientId: "alex", from: "eleve", kind: "texte", text: "Et pour demain, je fais quoi ?" }, now + 120000);
  const q2 = E.queue(w2, now + 180000).find(k => k.type === "question" && k.clientId === "alex");
  assert.ok(q2, "un nouveau message fait une carte Question");
  assert.ok(!(/** @type {any} */ (q2.ref).messageIds).includes("m-grave"), "le message de l'alerte n'y est pas");
});

test("alerte écrite retirée par l'élève : séance de retour, carte Sécurité effacée, message rendu à la file, trace dans le fil", () => {
  const text = "j'ai peur de faire un malaise pendant la séance";
  const now = T(MON, 8);
  const w = E.reportAlert(E.sendMessage(world(), { id: "m-peur", clientId: "alex", from: "eleve", kind: "texte", text }, now),
    { clientId: "alex", kind: "malaise", note: text, source: "texte", quoted: true, msgId: "m-peur" }, now);
  const al = E.alertsOf(E.daysOf(w, "alex")[MON]).pop();
  assert.ok(al && E.withdrawable(al));
  const back = E.withdrawAlert(w, { clientId: "alex", id: al.id }, now + 5 * 60000);
  assert.notEqual(back, w);
  const day = E.daysOf(back, "alex")[MON];
  assert.equal(E.activeAlertsOf(day).length, 0, "plus d'alerte active");
  assert.equal(E.alertsOf(day).length, 1, "l'alerte reste datée dans l'historique");
  assert.ok(typeof E.alertsOf(day)[0].withdrawnAt === "number");
  const plan = E.todayFor(back, "alex", now + 6 * 60000);
  assert.ok(plan && !plan.agenda.today.alert && plan.agenda.today.kind === "seance", "la séance du lundi revient");
  assert.equal(E.canStartSession(back, "alex", now + 6 * 60000).ok, true);
  const q = E.queue(back, now + 6 * 60000);
  assert.ok(!q.some(k => k.id === `c-sec-alert-${al.id}`), "carte Sécurité effacée");
  const qc = q.find(k => k.type === "question" && k.clientId === "alex");
  assert.ok(qc && (/** @type {any} */ (qc.ref).messageIds).includes("m-peur"), "le message redevient une question pour le coach");
  const ev = msgsOf(back).filter(m => m.from === "app" && m.kind === "evenement");
  assert.match(String(ev[ev.length - 1].text), /^Alerte retirée par Alex : « Ce n'était pas un signe grave chez moi\. »/);
  assert.equal(E.withdrawAlert(back, { clientId: "alex", id: al.id }, now + 7 * 60000), back, "un second retrait ne change rien");
  // L'état du client côté coach ne dit plus « Sécurité ».
  const st = E.clientState(back, "alex", now + 6 * 60000);
  assert.notEqual(st && st.label, "Sécurité");
});

test("ne se retirent pas : le bouton rouge, les idées noires, une alerte d'un autre jour", () => {
  const now = T(MON, 10);
  const btn = E.reportAlert(world(), { clientId: "alex", kind: "coeur" }, now);
  const a1 = E.alertsOf(E.daysOf(btn, "alex")[MON]).pop();
  assert.ok(a1 && !E.withdrawable(a1));
  assert.equal(E.withdrawAlert(btn, { clientId: "alex", id: a1.id }, now + 1000), btn);
  const dark = E.reportAlert(world(), { clientId: "alex", kind: "idees_noires", note: "j'ai envie de mourir", source: "texte" }, now);
  const a2 = E.alertsOf(E.daysOf(dark, "alex")[MON]).pop();
  assert.ok(a2 && !E.withdrawable(a2));
  assert.equal(E.withdrawAlert(dark, { clientId: "alex", id: a2.id }, now + 1000), dark);
  const old = E.reportAlert(world(), { clientId: "alex", kind: "malaise", note: "malaise", source: "texte" }, now);
  const a3 = E.alertsOf(E.daysOf(old, "alex")[MON]).pop();
  assert.ok(a3);
  assert.equal(E.withdrawAlert(old, { clientId: "alex", id: a3.id }, T("2026-12-08", 10)), old, "le lendemain : plus retirable");
  // Une source inconnue est refusée (« bouton » est connue : le bouton rouge de « J'ai mal », NE-02).
  const bad = world();
  assert.equal(E.reportAlert(bad, { clientId: "alex", kind: "malaise", source: "inconnue" }, now), bad);
});

test("msgId inconnu ou d'un autre élève : l'alerte est levée sans s'y rattacher", () => {
  const now = T(MON, 11);
  const w = E.reportAlert(world(), { clientId: "alex", kind: "coeur", note: "poitrine", source: "texte", msgId: "m-nope" }, now);
  const al = E.alertsOf(E.daysOf(w, "alex")[MON]).pop();
  assert.ok(al && al.msgId === undefined);
});

test("séance ouverte : l'alerte écrite l'arrête, comme le bouton rouge", () => {
  let w = world();
  w = E.startSession(w, { clientId: "alex" }, T(MON, 18));
  w = sendGrave(w, "je sens comme une barre dans la poitrine", T(MON, 18, 20));
  const logs = /** @type {any[]} */ (E.daysOf(w, "alex")[MON].sessions);
  assert.ok(logs.some(l => l.status === "abandonnee" && l.stopReason === "coeur"));
  const ev = msgsOf(w).find(m => m.from === "app" && m.kind === "evenement" && m.ref && m.ref.type === "alerte");
  assert.match(String(ev && ev.text), /pendant la séance : séance arrêtée/);
});

test("écran d'arrêt hors séance : titre, deux cas (maintenant / passé), mêmes numéros ; idées noires inchangées", () => {
  const r = stopScreenFor("coeur", "repos");
  assert.equal(r.title, "Prends ça au sérieux");
  assert.match(r.lead, /même si c'est passé/);
  assert.match(r.steps[0], /^Si ça se passe maintenant : appelle le 15/);
  assert.match(r.steps[1], /^Si c'est passé : parles-en à un médecin aujourd'hui/);
  assert.ok(!r.steps.join(" ").includes("Ne reprends pas la séance"));
  assert.deepEqual(r.numbers.map(n => n.number), ["15", "112", "114"]);
  for (const k of ["coeur", "malaise", "respiration", "autre"]) assert.ok(stopScreenFor(k, "repos").line.length > 20, k);
  assert.equal(stopScreenFor("coeur").title, STOP_SCREEN.title, "pendant l'effort : l'écran d'arrêt");
  assert.equal(stopScreenFor("coeur", "seance").title, STOP_SCREEN.title);
  assert.equal(stopScreenFor("idees_noires", "repos").title, STOP_SCREEN.distress.title, "idées noires : l'écoute, partout");
  assert.equal(stopScreenFor("inconnu", "repos").line, STOP_SCREEN.rest.byKind.autre);
});

test("fil : question pratique → l'assistant ; message inquiet → repère santé ; rien pour le reste", () => {
  for (const t of ["c'est quoi un squat ?", "je dois manger avant la séance ?", "Qu'est-ce qu'une série ?", "Combien de temps de repos entre les séries ?", "Faut-il s'étirer après ?"]) {
    assert.equal(practicalQuestion(t), true, t);
  }
  for (const t of ["tu peux m'expliquer le squat ?", "on peut décaler jeudi ?", "Merci pour la séance !", "j'ai mal au genou, c'est grave ?", "j'ai une douleur dans la poitrine", "x".repeat(250) + " ?"]) {
    assert.equal(practicalQuestion(t), false, t);
  }
  assert.equal(worried("J'ai mal au genou depuis la séance 😰 c'est grave ?? je dois aller aux urgences ?"), true);
  assert.equal(worried("j'ai peur de me blesser"), true);
  assert.equal(worried("Super séance !"), false);
  assert.equal(worried("j'ai une douleur dans la poitrine"), false, "signe grave : c'est l'alerte, pas le repère");
});

test("téléphone d'un élève invité : l'événement d'alerte ne dit jamais « transmise », il dit de prévenir le coach soi-même", () => {
  const t = T("2026-11-30", 9);
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: "inv-k7m2qp" } };
  w = E.addClient(w, { firstName: "Alex", level: "complet", timezone: TZ, id: "inv-k7m2qp", templateId: "tpl-fullbody-debutant" }, t);
  assert.equal(w.clients[0].id, "inv-k7m2qp");
  const now = T(MON, 21, 40);
  for (const kind of /** @type {const} */ (["coeur", "autre", "idees_noires"])) {
    const n = E.reportAlert(w, { clientId: "inv-k7m2qp", kind, note: "Ça serre." }, now);
    const ev = (n.messages || []).find(m => m.from === "app" && m.kind === "evenement" && m.ref && m.ref.type === "alerte");
    assert.ok(ev, `événement d'alerte (${kind})`);
    assert.ok(!/transmise|envoyée|prévenue?\b/i.test(String(ev.text)), `rien ne prétend que l'alerte part (${kind}) : ${ev.text}`);
    assert.match(String(ev.text), /Démo : cette alerte ne part pas de ce téléphone\. Préviens Léa toi-même \(SMS ou appel\)\./);
    if (kind === "idees_noires") assert.match(String(ev.text), /Le 3114 répond 24 h\/24, gratuitement\./);
  }
  // La démo partagée (coach et élève dans le même monde) garde « Alerte transmise à Léa. ».
  const shared = E.reportAlert(world(), { clientId: "alex", kind: "coeur" }, now);
  const ev2 = (shared.messages || []).find(m => m.from === "app" && m.kind === "evenement" && m.ref && m.ref.type === "alerte");
  assert.ok(ev2 && /Alerte transmise à Léa\./.test(String(ev2.text)));
});
