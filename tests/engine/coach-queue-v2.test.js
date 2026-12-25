// @ts-check
// Lot coach-queue, revue persona coach v2 : la phrase d'état nomme la séance du jour (CR-01), une réponse de bilan ne
// ferme jamais une question (CR-03), la semaine allégée se dit en date absolue (CR-07), un seul barème de temps pour
// les bilans, compté à la validation (CR-08), les records sont tous cités ou « dont » (CR-18). Monde de démo du lundi
// 21 décembre 2026, 9 h 30 (Paris) : Julie et Lucas ont une séance aujourd'hui, Mehdi (hybride) est au repos.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { tsAt, addDays, mondayOf } from "../../src/lib/dates.js";

const TZ = "Europe/Paris";
const MON = "2026-12-21";
const NOW = tsAt(MON, 9, 30, TZ);
const W = simulate({ now: NOW });
/** @param {any} w @param {string} id @param {number} [now] */
const say = (w, id, now = NOW) => E.clientState(w, id, now).sentence;
const REPLY = /** @type {const} */ ({ kind: "texte", text: "Belle semaine, on continue comme ça." });

/* ---------------- CR-01 : la séance du jour, pas la suivante ---------------- */

test("CR-01 : séance du jour pas faite → elle est nommée, jamais « prochaine séance »", () => {
  assert.equal(say(W, "julie"), "Tout roule : séance B prévue aujourd'hui.");
  assert.equal(say(W, "lucas"), "Tout roule : séance « Bas B » prévue aujourd'hui.");
  // Jour de repos (Mehdi, hybride) : la prochaine séance, avec son jour.
  assert.equal(E.agendaFor(W, "mehdi", NOW)?.today.kind, "repos");
  assert.equal(say(W, "mehdi"), "Tout roule : prochaine séance demain (séance C).");
});

test("CR-01 : après la séance faite, après un décalage, la phrase suit l'agenda", () => {
  // Séance notée : plus de « prévue aujourd'hui ».
  const done = E.logSessionForClient(W, { clientId: "julie", date: MON }, NOW);
  assert.notEqual(done, W);
  assert.match(say(done, "julie"), /^Séance faite aujourd'hui/);
  assert.doesNotMatch(say(done, "julie"), /prévue aujourd'hui/);
  // Séance B décalée à demain : la prochaine séance, c'est elle, demain.
  const later = E.moveSession(W, { clientId: "julie", from: MON, to: addDays(MON, 1), by: "coach" }, NOW);
  assert.notEqual(later, W);
  assert.equal(say(later, "julie"), "Tout roule : prochaine séance demain (séance B).");
  // Séance de demain avancée à aujourd'hui (Mehdi) : c'est elle qu'on nomme.
  const early = E.moveSession(W, { clientId: "mehdi", from: addDays(MON, 1), to: MON, by: "coach" }, NOW);
  assert.notEqual(early, W);
  assert.equal(say(early, "mehdi"), "Tout roule : séance C prévue aujourd'hui.");
});

test("CR-01 : toute la semaine de la démo, un jour de séance pas encore faite ne parle jamais de la suivante", () => {
  let checked = 0;
  for (let i = 0; i < 7; i++) {
    for (const h of [7, 12, 21]) {
      const now = tsAt(addDays(MON, i), h, 0, TZ);
      const w = simulate({ now });
      for (const c of w.clients) {
        const s = E.clientState(w, c.id, now).sentence;
        const td = E.agendaFor(w, c.id, now)?.today;
        if (!td || !/^Tout roule/.test(s)) continue;
        if (td.kind === "seance" && !td.first && !td.inProgress) {
          checked++;
          assert.match(s, /(prévue|rattrapage possible) aujourd'hui/, `${c.id} ${addDays(MON, i)} ${h} h : ${s}`);
          assert.doesNotMatch(s, /prochaine séance/, `${c.id} ${addDays(MON, i)} ${h} h : ${s}`);
        }
        assert.doesNotMatch(s, /undefined|NaN|null/, s);
      }
    }
  }
  assert.ok(checked > 10, `au moins quelques jours de séance vérifiés (${checked})`);
});

/* ---------------- CR-03 : une réponse de bilan ne ferme pas une question ---------------- */

test("CR-03 : seul un message qui répond à l'élève ferme sa question", () => {
  assert.equal(E.answersStudent(/** @type {any} */ ({ from: "coach", kind: "texte", text: "Oui" })), true);
  assert.equal(E.answersStudent(/** @type {any} */ ({ from: "coach", kind: "texte", text: "Bravo", broadcast: true })), false, "envoi groupé");
  assert.equal(E.answersStudent(/** @type {any} */ ({ from: "coach", kind: "texte", text: "Belle semaine", ref: { type: "bilan", id: "chk" } })), false, "réponse de bilan");
  assert.equal(E.answersStudent(/** @type {any} */ ({ from: "eleve", kind: "texte", text: "?" })), false);
  assert.equal(E.answersStudent(null), false);
});

test("CR-03 : valider le bilan d'Inès (réponse écrite ou vocale) laisse sa question ouverte dans la file", () => {
  const chk = /** @type {any} */ (E.pendingCheckins(W, NOW).find(k => k.clientId === "ines"));
  assert.ok(chk, "bilan d'Inès à valider");
  const open = E.unansweredOf(W, "ines", NOW).map(m => m.id);
  assert.ok(open.length > 0, "Inès a écrit");
  const t = NOW + 60000;
  for (const reply of [REPLY, { kind: "vocal", blobId: "b1", sec: 20 }]) {
    const v = E.validateCheckin(W, { checkinId: chk.id, reply }, t);
    assert.notEqual(v, W);
    assert.equal(/** @type {any} */ (v.checkins.find(k => k.id === chk.id)).status, "valide");
    const sent = v.messages.filter(m => m.clientId === "ines" && m.from === "coach" && m.at === t);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].ref && sent[0].ref.type, "bilan");
    assert.deepEqual(E.unansweredOf(v, "ines", t).map(m => m.id), open, "la question attend toujours");
    const q = E.queue(v, t).find(c => c.clientId === "ines" && c.type === "question");
    assert.ok(q, "la carte « Inès t'a écrit » reste");
    assert.match(q.title, /^Inès t'a écrit/);
  }
});

test("CR-03 : un message ordinaire du coach ferme bien la question (rien d'autre ne change)", () => {
  const t = NOW + 60000;
  const v = E.sendMessage(W, { clientId: "ines", from: "coach", kind: "texte", text: "Pour le mariage : profite, on reprend lundi." }, t);
  assert.equal(E.unansweredOf(v, "ines", t).length, 0);
  assert.ok(!E.queue(v, t).some(c => c.clientId === "ines" && c.type === "question"));
});

test("CR-03 : « Féliciter », « Relancer » (carte de la file) envoient le mot sans fermer une question de l'élève", () => {
  const t0 = NOW + 60000;
  const cases = [
    { client: "karim", card: "c-bravo-pr-karim-2026-12-20", action: "feliciter", kind: "felicitations" },
    { client: "thomas", card: "c-act-pay-pay_thomas_2026-12-09", action: "relancer", kind: "relance" },
  ];
  for (const k of cases) {
    const asked = E.sendMessage(W, { clientId: k.client, from: "eleve", kind: "texte", text: "Je peux faire ma séance de jeudi vendredi ?" }, t0);
    const open = E.unansweredOf(asked, k.client, t0).map(m => m.id);
    assert.equal(open.length, 1, `${k.client} a écrit`);
    assert.ok(E.queue(asked, t0, { all: true }).some(c => c.id === k.card), `carte ${k.card} dans la file`);
    const t = t0 + 60000;
    const v = E.resolveCard(asked, k.card, k.action, t);
    assert.notEqual(v, asked, `${k.action} sans effet`);
    const sent = v.messages.filter(m => m.clientId === k.client && m.from === "coach" && m.at === t);
    assert.equal(sent.length, 1, "un seul mot envoyé");
    assert.equal(/** @type {any} */ (sent[0]).card, k.kind);
    assert.deepEqual(E.unansweredOf(v, k.client, t).map(m => m.id), open, `${k.action} ferme la question de ${k.client}`);
    assert.ok(E.queue(v, t).some(c => c.clientId === k.client && c.type === "question"), `la carte « ${k.client} t'a écrit » disparaît après ${k.action}`);
  }
  assert.equal(E.answersStudent(/** @type {any} */ ({ from: "coach", kind: "texte", text: "Bravo", card: "felicitations" })), false);
  // Un champ inconnu ou venu de l'élève n'est pas gardé.
  const odd = E.sendMessage(W, { clientId: "karim", from: "eleve", kind: "texte", text: "Salut", card: "relance" }, t0);
  assert.equal(/** @type {any} */ (odd.messages[odd.messages.length - 1]).card, undefined);
});

/* ---------------- CR-07 : semaine allégée en date absolue ---------------- */

test("CR-07 : titres et phrases d'une semaine allégée d'après sa semaine (data.week)", () => {
  assert.equal(E.deloadTitle("2026-12-21"), "Semaine du 21 décembre allégée");
  assert.equal(E.deloadTitle("2027-01-04"), "Semaine du 4 janvier allégée");
  assert.equal(E.deloadTitle(/** @type {any} */ (undefined)), "Semaine allégée");
  // Une décision rangée avec l'ancien titre relatif se lit d'après sa semaine.
  assert.equal(E.decisionTitle({ kind: "semaine_allegee", title: "Semaine allégée la semaine prochaine", data: { week: "2026-12-21" } }), "Semaine du 21 décembre allégée");
  assert.equal(E.decisionTitle({ kind: "semaine_allegee", title: "Semaine allégée", data: {} }), "Semaine allégée");
  assert.equal(E.decisionTitle({ kind: "calories", title: "Cible à 2 350 kcal" }), "Cible à 2 350 kcal");
  assert.equal(E.decisionTitle(null), "");
});

test("CR-07 : Karim, bilan de la semaine du 7 décembre validé le 21 : la même semaine partout", () => {
  const chk = /** @type {any} */ (E.pendingCheckins(W, NOW).find(k => k.clientId === "karim"));
  assert.ok(chk && chk.week === "2026-12-07");
  const del = /** @type {any} */ (W.decisions.find(d => (chk.proposals || []).includes(d.id) && d.kind === "semaine_allegee"));
  assert.ok(del && del.data && del.data.week === MON);
  // Proposition (et reçu de la fiche, qui reprend le titre) : « Semaine du 21 décembre allégée ».
  assert.equal(del.title, "Semaine du 21 décembre allégée");
  assert.equal(E.decisionTitle(del), del.title);
  const receipt = E.receiptsFor(W, "karim", NOW, { by: "coach" }).find(r => r.decision.id === del.id);
  if (receipt) assert.doesNotMatch(receipt.decision.title, /prochaine|cette semaine/);
  // Réponse préremplie : la même semaine, en toutes lettres.
  const draft = E.draftFor(W, /** @type {any} */ ({ type: "bilan", clientId: "karim", ref: { checkinId: chk.id } }), NOW);
  assert.match(draft, /La semaine du 21 décembre sera allégée/, draft);
  assert.doesNotMatch(draft, /semaine prochaine sera allégée|cette semaine sera allégée/, draft);
  // Nouvelles propositions du moteur : jamais de semaine relative dans le titre.
  for (const d of W.decisions.filter(x => x.kind === "semaine_allegee" && x.data && typeof x.data.week === "string")) {
    assert.doesNotMatch(E.decisionTitle(d), /prochaine|cette semaine/, d.title);
  }
});

/* ---------------- CR-08 : un seul barème, compté à la validation ---------------- */

test("CR-08 : temps de validation des bilans, le même partout (barème du moteur)", () => {
  assert.equal(E.BILAN_REVIEW_MINUTES, 1.5);
  assert.equal(E.bilansReviewMinutes(5), 8);
  assert.equal(E.bilansReviewMinutes(1), 2);
  assert.equal(E.bilansReviewMinutes(0), 0);
  assert.equal(E.bilansReviewMinutes(NaN), 0);
  // La carte « 4 bilans à valider » annonce ce même temps.
  const group = /** @type {any} */ (E.queue(W, NOW).find(c => c.type === "bilan" && c.ref && Array.isArray(c.ref.checkinIds)));
  assert.ok(group);
  assert.match(group.why, new RegExp(`environ ${E.bilansReviewMinutes(group.ref.checkinIds.length)} min avec le parcours des bilans`));
});

test("CR-08 : un bilan validé compte dans « gagnées cette semaine » au moment de sa validation", () => {
  const from = tsAt(mondayOf(MON), 4, 0, TZ);
  const pending = E.pendingCheckins(W, NOW);
  assert.equal(pending.length, 4, "ceux que l'élève a envoyés : Thomas n'a pas répondu (RC1-40)");
  const before = E.autopilot(W, from, NOW).minutes;
  let w = W, t = NOW;
  for (const chk of pending) { t += 60000; w = E.validateCheckin(w, { checkinId: chk.id, reply: REPLY }, t); }
  const after = E.autopilot(w, from, t);
  assert.equal(after.minutes - before, pending.length * E.SAVED_MINUTES.bilan_prepare, "4 bilans → +40 min, comme la fin du parcours");
  // Pas encore validé : pas encore compté.
  assert.equal(E.autopilot(W, from, t).minutes, before);
  // Un bilan validé hors de la période n'y compte pas.
  assert.equal(E.autopilot(w, from, NOW).minutes, before);
});

/* ---------------- CR-18 : records tous cités, ou « dont » ---------------- */

test("CR-18 : jamais plus de records annoncés que cités", () => {
  const recs = [{ name: "Développé couché", kg: 106, reps: 6 }, { name: "Squat barre", kg: 145, reps: 6 }, { name: "Tirage horizontal", kg: 80, reps: 8 },
    { name: "Soulevé de terre", kg: 160, reps: 5 }, { name: "Fentes", kg: 30, reps: 10 }];
  assert.equal(E.recordsLine([]), "");
  assert.equal(E.recordsLine(recs.slice(0, 1)), "Un record : développé couché 6 × 106 kg.");
  assert.equal(E.recordsLine(recs.slice(0, 2)), "2 records : développé couché 6 × 106 kg et squat barre 6 × 145 kg.");
  assert.equal(E.recordsLine(recs.slice(0, 3)), "3 records : développé couché 6 × 106 kg, squat barre 6 × 145 kg et tirage horizontal 8 × 80 kg.");
  assert.equal(E.recordsLine(recs), "5 records, dont développé couché 6 × 106 kg et squat barre 6 × 145 kg.");
  // Bilans de la démo : chaque « N records : » cite bien N records.
  for (const chk of W.checkins) {
    const s = chk.summary && chk.summary.text;
    const m = typeof s === "string" ? /(\d+) records : ([^.]*)\./.exec(s) : null;
    if (m) assert.equal(m[2].split(/, | et /).length, Number(m[1]), s);
  }
});
