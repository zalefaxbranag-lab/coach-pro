// Corrections V1 du lot COACH-1 (file « À traiter », bilans, fiche élève, élèves, géré pour toi) : logique pure des
// vues et branchements aux contrats du moteur (K5 délai de réponse, K6 nutrition, K7 avancement, K9 barème).
// Node:test, sans navigateur.
import { test } from "node:test";
import assert from "node:assert/strict";
import { tsAt } from "../../src/lib/dates.js";
import { simulate } from "../../src/demo/simulate.js";
import * as E from "../../src/engine/index.js";
import {
  wordPlural, splitQueue, bilansMinutes, savedLine, savedOf, actionToast, approvedToast, replyHours, replyDue, questionDue,
  FICHE_TABS, ficheTab, detailWithout, progressText, withProgress, topicState, decisionFact, lightWeeks,
  gesturesOf, lightOf, summaryMetrics, checkinNotes, extraTags, sameText, keepUnits,
  deNom, queNom, withoutLabel,
} from "../../src/views/coach/queue-logic.js";
import { brouillonCtx, bilanCard, bilanRequests, bilanFacts } from "../../src/views/coach/queue-ai.js";
import { checkinKpis, formeWord } from "../../src/views/coach/checkin-step.js";
import { autoSummary } from "../../src/ai/fallback.js";
import { audienceOf } from "../../src/views/coach/clients.js";
import { targetLine, NUTRITION_CHOICES } from "../../src/views/coach/client-food.js";
import { effortWord } from "../../src/views/coach/client-today.js";
import { newCyclePath } from "../../src/views/coach/queue-card.js";
import { activityBadge, queueBadge } from "../../src/views/coach/badges.js";
import { linesOf } from "../../src/views/coach/queue-lines.js";
import { activityOf } from "../../src/views/coach/activity-data.js";

const BAD = /\bNaN\b|undefined|\bnull\b|\[object Object\]|Invalid Date/;
const TZ = "Europe/Paris";
const NOW = tsAt("2026-12-20", 18, 0, TZ);
const WORLD = simulate({ now: NOW });
/** Espaces normales (les nombres ont des espaces fines insécables). @param {string} s */
const sp = s => String(s).replace(/\s/g, " ");
/** @param {any} card */
const mk = card => ({ id: "c1", clientId: "x", title: "T", why: "W", actions: [], at: NOW, rank: 5, ...card });

test("file : sécurité et questions d'abord, bilans en bandeau, reste ensuite", () => {
  const cards = /** @type {any[]} */ ([mk({ id: "d", type: "decision" }), mk({ id: "s", type: "securite" }), mk({ id: "b", type: "bilan" }), mk({ id: "q", type: "question" }), mk({ id: "v", type: "bravo" })]);
  const hero = splitQueue(cards, true);
  assert.deepEqual(hero.top.map(c => c.id), ["s", "q"]);
  assert.deepEqual(hero.rest.map(c => c.id), ["d", "v"]);
  assert.deepEqual(splitQueue(cards, false).rest.map(c => c.id), ["d", "b", "v"]);
  assert.deepEqual(splitQueue(/** @type {any} */ (null), true), { top: [], rest: [] });
  assert.equal(bilansMinutes(6), 9);
  assert.equal(bilansMinutes(1), 2);
  assert.equal(bilansMinutes(0), 0);
  assert.equal(wordPlural("client"), "clients");
  assert.equal(wordPlural(undefined), "élèves");
});

test("temps gagné : barème unique du moteur (K9), ligne courte sous le titre", () => {
  assert.equal(savedLine(240, 50), "environ 4 h gagnées cette semaine");
  assert.equal(savedLine(0, 3), "3 ajustements faits pour toi cette semaine");
  assert.equal(savedLine(0, 0), "");
  assert.equal(savedOf({ minutes: 245, minutesSaved: 10 }), 245);
  assert.equal(savedOf({ minutesSaved: 30 }), 30);
  assert.equal(savedOf(null), 0);
  const auto = E.autopilot(WORLD, tsAt("2026-12-14", 4, 0, TZ), NOW);
  assert.equal(savedOf(auto), auto.minutes);
  // Le détail du calcul vient du moteur : la somme des lignes fait le total, et les journées recalculées n'y sont pas.
  assert.equal(auto.breakdown.reduce((s, l) => s + l.minutes, 0), auto.minutes);
  for (const l of auto.breakdown) {
    assert.equal(l.minutes, l.count * l.minutesEach);
    assert.equal(l.minutesEach, /** @type {any} */ (E.SAVED_MINUTES)[l.kind]);
    assert.notEqual(l.kind, "journee_recalculee");
  }
});

test("toasts : l'effet d'une décision, pas « Approuvé. »", () => {
  const card = /** @type {any} */ (mk({ type: "decision", ref: { decisionId: "d1" } }));
  const cal = /** @type {any} */ ({ id: "d1", kind: "calories", title: "−150 kcal par jour", data: { from: 2620, to: 2470, floorKcal: 1900 } });
  assert.equal(sp(actionToast(card, "approuver", "Antoine", [cal])), "Antoine passe à 2 470 kcal par jour. Un message s'ajoute à vos échanges.");
  assert.equal(sp(approvedToast([{ ...cal, data: { from: 2000, to: 1500, floorKcal: 1700 } }], "Julie")), "Julie passe à 1 700 kcal par jour. Un message s'ajoute à vos échanges.");
  const vol = /** @type {any} */ ({ kind: "volume", title: "Volume", data: { items: [{ name: "Squat goblet", from: 3, to: 4 }, { name: "Presse à cuisses", from: 3, to: 4 }] } });
  assert.equal(approvedToast([vol], "Julie"), "Une série de plus pour Julie : squat goblet et presse à cuisses, dès sa prochaine séance.");
  assert.equal(approvedToast([], "Karim", true), "Hausses validées pour Karim, dès ses prochaines séances.");
  assert.equal(actionToast(card, "refuser", "Antoine"), "Refusé : rien ne change pour Antoine.");
  const abs = /** @type {any} */ (mk({ type: "activite", actions: [{ id: "decompter", label: "Facturer la séance" }] }));
  assert.match(actionToast(abs, "decompter", "Gérard"), /^Séance de Gérard facturée/);
  const forfait = /** @type {any} */ (mk({ type: "activite", actions: [{ id: "decompter", label: "Décompter du forfait" }] }));
  assert.equal(actionToast(forfait, "decompter", "Sophie"), "Séance décomptée du forfait de Sophie.");
  assert.equal(actionToast(card, "prolonger", "Julie"), "Programme de Julie prolongé de 4 semaines.");
});

test("délai de réponse promis (K5) : reste, retard, week-end", () => {
  assert.equal(replyHours("sous 24 h en semaine"), 24);
  assert.equal(replyHours("sous 2 jours"), 48);
  assert.equal(replyHours("dans la journée"), 24);
  assert.equal(replyHours("quand je peux"), null);
  const mon10 = tsAt("2026-12-14", 10, 0, TZ);
  assert.deepEqual(replyDue(mon10, "sous 24 h en semaine", tsAt("2026-12-14", 20, 0, TZ), TZ), { text: "tu réponds sous 24 h · il te reste 14 h", tone: "neutral" });
  assert.deepEqual(replyDue(mon10, "sous 24 h en semaine", tsAt("2026-12-15", 12, 0, TZ), TZ), { text: "tu réponds sous 24 h · en retard de 2 h", tone: "danger" });
  assert.equal(replyDue(mon10, "sous 24 h", tsAt("2026-12-15", 9, 0, TZ), TZ)?.tone, "warn");
  // « en semaine » : le samedi et le dimanche ne comptent pas.
  const sat10 = tsAt("2026-12-19", 10, 0, TZ);
  assert.equal(replyDue(sat10, "sous 24 h en semaine", tsAt("2026-12-21", 20, 0, TZ), TZ)?.tone, "neutral");
  // Le week-end allonge l'attente : « en semaine » reste écrit, sinon « il te reste 30 h » contredirait « sous 24 h ».
  assert.equal(replyDue(sat10, "sous 24 h en semaine", NOW, TZ)?.text, "tu réponds sous 24 h en semaine · il te reste 30 h");
  // Lundi 0 h–4 h compte déjà comme un jour de semaine (jours du calendrier, pas la règle des 4 h).
  // (tsAt du « jour » 21 à 1 h = mardi 22 à 1 h : échéance mardi 0 h, pas mardi 4 h.)
  assert.equal(replyDue(sat10, "sous 24 h en semaine", tsAt("2026-12-21", 1, 0, TZ), TZ)?.text, "tu réponds sous 24 h · en retard de 1 h");
  assert.equal(replyDue(sat10, "", NOW, TZ), null);
  assert.deepEqual(replyDue(sat10, "quand je peux", NOW, TZ), { text: "tu réponds quand je peux", tone: "neutral" });
  // Départ : premier message sans réponse (ref.replyBy du moteur moins le délai), pas l'heure de la carte.
  const q = /** @type {any} */ (mk({ type: "question", at: mon10 + 5 * 3600000, ref: { replyDelay: "sous 24 h", replyBy: mon10 + 24 * 3600000 } }));
  assert.equal(questionDue(q, "", tsAt("2026-12-15", 12, 0, TZ), TZ)?.text, "tu réponds sous 24 h · en retard de 2 h");
  assert.equal(questionDue(/** @type {any} */ (mk({ type: "decision" })), "sous 24 h", NOW, TZ), null);
  // Le monde de démo : chaque carte Question dit le délai de Léa.
  for (const c of E.queue(WORLD, NOW).filter(x => x.type === "question")) {
    const due = questionDue(c, WORLD.coach && /** @type {any} */ (WORLD.coach).replyDelay, NOW, TZ);
    assert.ok(due && /^tu réponds sous 24 h( en semaine)? · (il te reste|en retard de) /.test(due.text), due && due.text);
  }
});

test("fiche : 5 onglets, anciens liens (chacun sa page), pas de doublon", () => {
  assert.deepEqual(FICHE_TABS.map(t => t.label), ["Suivi", "Programme", "Nutrition", "Messages", "Infos"]);
  assert.deepEqual(ficheTab("nutrition"), { tab: "nutrition", section: null }, "les anciens liens vers sa nutrition ouvrent l'onglet");
  assert.deepEqual(ficheTab("sante"), { tab: "dossier", section: "sante" });
  assert.deepEqual(ficheTab("tendances"), { tab: "aujourdhui", section: "tendances" });
  assert.deepEqual(ficheTab("regles"), { tab: "programme", section: "regles" });
  assert.deepEqual(ficheTab("fil"), { tab: "fil", section: null });
  assert.deepEqual(ficheTab(undefined), { tab: "aujourdhui", section: null });
  assert.equal(detailWithout("Semaine 13 · 2 séances sur 3 · poids +0,2 kg/sem.", "Tout roule : 2 séances sur 3 cette semaine."), "Semaine 13 · poids +0,2 kg/sem.");
  // L'échelle unique du moteur, celle que l'élève touche en fin de séance (EN-05).
  assert.equal(effortWord(3), "facile");
  assert.equal(effortWord(6), "correct");
  assert.equal(effortWord(7), "dur");
  assert.equal(effortWord(10), "à fond");
});

test("grand écran : l'état de l'élève ne répète pas la carte choisie", () => {
  assert.equal(sameText("Nina a répondu « oui » au questionnaire santé.", "Nina a répondu « oui » au questionnaire santé"), true);
  assert.equal(sameText("Inès attend ta réponse.", "Inès t'a écrit"), false);
  assert.equal(sameText("", ""), false);
});

test("fiche : les étiquettes ne répètent pas le format", () => {
  assert.deepEqual(extraTags({ format: "hybride", tags: ["hybride", "foot", "Foot", " soir ", ""] }), ["foot", "soir"]);
  assert.deepEqual(extraTags({ format: "presentiel", tags: ["présentiel", "domicile"] }), ["domicile"]);
  assert.deepEqual(extraTags({ format: "distance", tags: ["À distance", "a b", "c", "d", "e", "f"] }), ["a b", "c", "d", "e"]);
  assert.deepEqual(extraTags(/** @type {any} */ ({})), []);
});

test("avancement du programme (K7) : « Semaine 6 sur 8 », fin proche ou dépassée", () => {
  assert.equal(progressText({ week: 6, weeks: 8, daysLeft: 15, over: false }), "Semaine 6 sur 8");
  assert.equal(progressText({ week: 8, weeks: 8, daysLeft: 3, over: false }), "Semaine 8 sur 8 : dernière semaine");
  assert.equal(progressText({ week: 8, weeks: 8, daysLeft: 0, over: false }), "Programme : dernier jour aujourd'hui");
  assert.equal(progressText({ week: 8, weeks: 8, daysLeft: 0, over: true, endsOn: "2026-12-17" }, "2026-12-20"), "Programme terminé depuis 3 jours");
  assert.equal(progressText({ week: 8, weeks: 8, daysLeft: 0, over: true, endsOn: "2026-11-29" }, "2026-12-20"), "Programme terminé depuis 3 semaines");
  assert.equal(progressText({ week: 8, weeks: 8, daysLeft: 0, over: true, endsOn: "2026-12-19" }, "2026-12-20"), "Programme terminé hier");
  assert.equal(progressText(null), "");
  assert.equal(progressText(/** @type {any} */ ({ week: 3, weeks: 0 })), "");
  assert.equal(withProgress("Semaine 13 · poids +0,2 kg/sem.", "Semaine 6 sur 8"), "Semaine 6 sur 8 · poids +0,2 kg/sem.");
  assert.equal(withProgress("poids stable", "Programme terminé"), "Programme terminé · poids stable");
  assert.equal(withProgress("Semaine 13", ""), "Semaine 13");
  // nombre et unité ne se séparent plus en fin de ligne
  assert.equal(keepUnits("Semaine 13 sur 16 · poids ±0 kg/sem."), "Semaine 13 sur 16 · poids ±0\u00a0kg/sem.");
  assert.equal(keepUnits("Nuit correcte (7,3 h)"), "Nuit correcte (7,3\u00a0h)");
  assert.equal(keepUnits("moyenne 7 jours : 81,6 kg"), "moyenne 7 jours : 81,6\u00a0kg");
  assert.equal(keepUnits("4 séances sur 5 · 3 gestes"), "4 séances sur 5 · 3 gestes");
  assert.equal(keepUnits(null), "");
  // élision devant un prénom (toasts, libellés, feuilles)
  assert.equal(deNom("Antoine"), "d'Antoine");
  assert.equal(deNom("Inès"), "d'Inès");
  assert.equal(deNom("Émilie"), "d'Émilie");
  assert.equal(deNom("Hugo"), "d'Hugo");
  assert.equal(deNom("Thomas"), "de Thomas");
  assert.equal(queNom("Antoine"), "qu'Antoine");
  assert.equal(queNom("Julie"), "que Julie");
  assert.equal(actionToast(mk({ type: "activite", actions: [{ id: "prolonger", label: "Prolonger" }] }), "prolonger", "Inès"), "Programme d'Inès prolongé de 4 semaines.");
  // Démo : l'avancement du moteur se lit sans trou, jamais au-delà du nombre de semaines.
  for (const c of WORLD.clients) {
    const p = E.programProgress(WORLD, c.id, NOW);
    const txt = progressText(p, E.todayOf(c, NOW));
    assert.ok(!BAD.test(txt), `${c.firstName} : ${txt}`);
    if (p) assert.ok(p.week >= 1 && p.week <= p.weeks, `${c.firstName} : semaine ${p.week} sur ${p.weeks}`);
  }
});

test("fin de programme (K7) : « Nouveau cycle » suit le chemin du contrat", () => {
  const card = /** @type {any} */ (mk({ type: "activite", clientId: "zz", ref: { kind: "fin_programme", assignPath: "#/coach/assigner/tpl_force?eleve=zz&cycle=1" } }));
  assert.equal(newCyclePath(WORLD, card, "/coach"), "/coach/assigner/tpl_force?eleve=zz&cycle=1");
  const withProgram = WORLD.clients.find(c => E.programFor(WORLD, c.id));
  assert.ok(withProgram);
  const p = /** @type {any} */ (E.programFor(WORLD, withProgram.id));
  const fallback = newCyclePath(WORLD, /** @type {any} */ (mk({ type: "activite", clientId: withProgram.id, ref: { kind: "fin_programme" } })), "/coach");
  assert.equal(fallback, `/coach/assigner/${encodeURIComponent(p.templateId || p.id)}?eleve=${encodeURIComponent(withProgram.id)}&cycle=1`);
  assert.equal(newCyclePath(WORLD, /** @type {any} */ (mk({ type: "activite", clientId: "inconnu", ref: { assignPath: "javascript:alert(1)" } })), "/coach"), null);
  for (const c of E.queue(WORLD, NOW).filter(x => x.ref && /** @type {any} */ (x.ref).kind === "fin_programme")) {
    assert.match(String(newCyclePath(WORLD, c, "/coach")), /^\/coach\/assigner\/[^?]+\?eleve=[^&]+&cycle=1$/);
  }
});

test("élèves : un sujet ouvert prime sur « Tout roule » (C-P2-8)", () => {
  const fine = { tone: "ok", label: "Tout roule", icon: "circle-check", sentence: "Tout roule : 2 séances sur 3 cette semaine.", detail: "" };
  const dec = /** @type {any} */ (mk({ type: "decision", rank: 5, title: "Antoine : −150 kcal par jour ?" }));
  const pay = /** @type {any} */ (mk({ type: "activite", rank: 7, title: "Paiement en retard : Antoine", ref: { kind: "paiement" } }));
  const st = topicState(fine, [pay, dec]);
  assert.equal(st.label, "Décision");
  assert.equal(st.sentence, "Antoine : −150 kcal par jour ?");
  assert.equal(topicState(fine, [pay]).label, "Paiement");
  // libellé court : tient à côté du nom sur iPhone (« Fin de programme » était coupé)
  const fin = /** @type {any} */ (mk({ type: "activite", rank: 6, title: "Programme d'Émilie : fin dans 6 jours", ref: { kind: "fin_programme" } }));
  assert.equal(topicState(fine, [fin]).label, "Fin de cycle");
  assert.equal(topicState(fine, []), fine);
  // le statut « Invitation envoyée » n'est pas répété dans la phrase de la ligne
  assert.equal(withoutLabel("Invitation envoyée, en attente de son arrivée.", "Invitation envoyée"), "En attente de son arrivée.");
  assert.equal(withoutLabel("Tout roule, et même mieux.", "Record"), "Tout roule, et même mieux.");
  const question = { tone: "warn", label: "Question", icon: "clock", sentence: "Inès attend ta réponse." };
  assert.equal(topicState(question, [dec]), question);
  const grouped = /** @type {any} */ (mk({ type: "bilan", rank: 3, title: "6 bilans à valider", ref: { checkinIds: ["a", "b", "c"], clientIds: ["x", "y", "z"] } }));
  assert.equal(topicState(fine, [grouped]).sentence, "Bilan de la semaine à valider.");
  // Monde de démo : plus aucun élève à la fois « Tout roule » et « N sujets à voir ».
  const cards = E.queue(WORLD, NOW);
  for (const c of WORLD.clients) {
    const mine = cards.filter(x => x.clientId === c.id || (x.ref && Array.isArray(x.ref.clientIds) && x.ref.clientIds.includes(c.id)));
    const s = topicState(E.clientState(WORLD, c.id, NOW), mine);
    if (mine.length) assert.notEqual(s.label, "Tout roule", c.firstName);
    assert.doesNotMatch(`${s.label} ${s.sentence}`, BAD);
  }
});

test("message à plusieurs (K3) : destinataires actifs, un message par fil, annulable", () => {
  const all = /** @type {any[]} */ ([{ id: "a", firstName: "A", status: "actif" }, { id: "b", firstName: "B" }, { id: "c", firstName: "C", status: "en_pause" }]);
  assert.deepEqual(audienceOf("tous", all, [], new Set()), ["a", "b"]);
  assert.deepEqual(audienceOf("liste", all, [all[1], all[2]], new Set()), ["b"]);
  assert.deepEqual(audienceOf("choix", all, [], new Set(["a", "c"])), ["a"]);
  const ids = WORLD.clients.filter(c => !c.status || c.status === "actif").slice(0, 3).map(c => c.id);
  const before = WORLD.messages.length;
  const after = E.broadcast(WORLD, { clientIds: ids, text: "Planning des fêtes : pas de séance le 25." }, NOW);
  assert.equal(after.messages.length, before + ids.length);
  assert.equal(E.broadcast(WORLD, { clientIds: ids, text: "  " }, NOW), WORLD);
});

test("bilans : faits du copilote en clair (victoire, difficulté, décisions validées), 12 au plus", () => {
  const chk = E.pendingCheckins(WORLD, NOW).find(x => x.answers && x.answers.win && x.answers.hard);
  assert.ok(chk, "un bilan avec victoire et difficulté dans la démo");
  const c = /** @type {any} */ (E.clientOf(WORLD, chk.clientId));
  const ctx = brouillonCtx(WORLD, c.id, NOW, bilanCard(chk));
  assert.equal(ctx.clientFirstName, c.firstName);
  assert.equal(ctx.facts[0], `Victoire écrite par ${c.firstName} : « ${chk.answers.win.trim()} »`);
  assert.equal(ctx.facts[1], `Difficulté écrite par ${c.firstName} : « ${chk.answers.hard.trim()} »`);
  assert.ok(ctx.facts.some(f => /^Séances de la semaine : \d+ séances? (sur \d+|faites)/.test(f)), ctx.facts.join(" | "));
  assert.ok(!ctx.facts.some(f => f.startsWith("Décision validée")), "aucune décision validée : aucune ligne");
  assert.ok(ctx.facts.length <= 12 && ctx.facts.every(f => f.length <= 200));
  const all = JSON.stringify(ctx);
  assert.doesNotMatch(all, BAD);
  if (c.lastName) assert.ok(!all.includes(c.lastName), "jamais le nom de famille");
  for (const k of ["email", "phone", "birthYear", "price", "invite"]) assert.ok(!all.includes(`"${k}"`));
  // La préparation en avance envoie exactement la même demande (même clé de cache).
  assert.deepEqual(bilanRequests(WORLD, chk, c, NOW).draft, { intent: "bilan", ctx });

  // Une proposition approuvée de ce bilan : une ligne « Décision validée par le coach », juste après ses mots.
  const dec = /** @type {any} */ ({ id: "dec_test_kcal", clientId: c.id, family: "strategie", kind: "calories", status: "approuvee", at: NOW,
    title: "−150 kcal par jour", why: "Poids stable", rule: "", data: { from: 2620, to: 2470, floorKcal: 1900 } });
  const proposed = { ...dec, id: "dec_test_vol", kind: "volume", status: "proposee", data: { items: [{ name: "Squat barre", from: 3, to: 4 }] } };
  const W2 = { ...WORLD, decisions: [...WORLD.decisions, dec, proposed],
    checkins: WORLD.checkins.map(x => (x.id === chk.id ? { ...x, proposals: [...(x.proposals || []), dec.id, proposed.id] } : x)) };
  const chk2 = /** @type {any} */ (W2.checkins.find(x => x.id === chk.id));
  const facts = brouillonCtx(/** @type {any} */ (W2), c.id, NOW, bilanCard(chk2)).facts;
  assert.equal(sp(facts[2]), "Décision validée par le coach : calories 2 620 → 2 470 kcal par jour");
  assert.equal(facts.filter(f => f.startsWith("Décision validée")).length, 1, "la proposition encore ouverte n'est pas annoncée");
  assert.ok(facts.length <= 12);
});

test("décisions en clair et semaines allégées", () => {
  assert.equal(sp(decisionFact(/** @type {any} */ ({ kind: "calories", data: { from: 2620, to: 2470 } }))), "Décision validée par le coach : calories 2 620 → 2 470 kcal par jour");
  assert.equal(decisionFact(/** @type {any} */ ({ kind: "volume", data: { items: [{ name: "Squat barre", from: 3, to: 4 }, { name: "Rowing", from: 3, to: 4 }] } })),
    "Décision validée par le coach : une série de plus : squat barre 3 → 4 séries et rowing 3 → 4 séries");
  assert.match(decisionFact(/** @type {any} */ ({ kind: "semaine_allegee", data: { week: "2026-12-28" } })), /^Décision validée par le coach : semaine allégée à partir du lundi 28 déc\./);
  assert.equal(decisionFact(/** @type {any} */ ({ kind: "hausse_charge", title: "Squat barre : 60 kg → 62,5 kg", data: {} })), "Décision validée par le coach : squat barre 60 kg → 62,5 kg");
  const decs = /** @type {any[]} */ ([
    { clientId: "a", kind: "semaine_allegee", status: "approuvee", data: { week: "2026-12-07" } },
    { clientId: "a", kind: "semaine_allegee", status: "refusee", data: { week: "2026-12-14" } },
    { clientId: "b", kind: "semaine_allegee", status: "approuvee", data: { week: "2026-12-14" } },
  ]);
  assert.deepEqual([...lightWeeks(decs, "a")], ["2026-12-07"]);
  assert.deepEqual(lightOf(decs, "a", "2026-12-14"), { week: false, prev: true });
  assert.deepEqual(lightOf(decs, "a", "2026-12-07"), { week: true, prev: false });
  assert.deepEqual(lightOf(decs, "a", /** @type {any} */ (undefined)), { week: false, prev: false });
});

test("bilan hors IA : le modèle du moteur dit les décisions validées une seule fois, à la place du cap", () => {
  // La vue prend `E.draftFor` tel quel : sa 3e phrase reprend elle-même les décisions (`E.decisionSentence`).
  /** @param {any} w @param {string} id */
  const draftOf = (w, id) => { const chk = /** @type {any} */ (w.checkins.find((/** @type {any} */ k) => k.id === id)); return { chk, text: E.draftFor(w, { type: "bilan", clientId: chk.clientId, ref: { checkinId: id } }, NOW) }; };
  const count = (/** @type {string} */ s, /** @type {string} */ part) => s.split(part).length - 1;
  // Inès : semaine allégée déjà validée par le coach.
  const ines = draftOf(WORLD, "chk_ines_2026-12-07");
  const said = E.decisionSentence(WORLD, ines.chk);
  assert.match(said, /semaine du \d+ \S+ sera allégée/);
  assert.equal(count(ines.text, said), 1, ines.text);
  assert.equal(count(ines.text, "allégée"), 1, "dit une seule fois");
  assert.doesNotMatch(ines.text, /garde le cap|même plan|Rien ne change/);
  // Antoine : baisse de calories proposée, puis validée ; avant, « je te dis vite » ; après, la nouvelle cible, une fois.
  const before = draftOf(WORLD, "chk_antoine_2026-12-14").text;
  assert.doesNotMatch(before, /kcal par jour/);
  const n = E.approveDecision(WORLD, { decisionId: "dec_antoine_calories_2026-12-14" }, NOW);
  const after = draftOf(n, "chk_antoine_2026-12-14").text;
  assert.equal(count(after, "kcal par jour"), 1, after);
  assert.doesNotMatch(after, /garde le cap|même plan|Rien ne change/);
});

test("résumé du bilan : une seule échelle chiffrée, semaine allégée dite (pas de « +91 % ») ; observations du moteur", () => {
  const m = /** @type {any} */ ({ planned: 5, done: 4, tonnage: 30710, tonnagePrev: 16080, readinessAvg: 2.2, prs: [], pains: [], missed: [] });
  const plain = summaryMetrics(m);
  assert.equal(plain.readinessAvg, 2.2, "la forme reste : le résumé l'écrit en mots");
  assert.equal(plain.tonnagePrev, 16080);
  assert.ok(!("deload" in plain) && !("prevDeload" in plain));
  // Semaine allégée d'après les décisions du coach (séances non marquées) : le résumé sait pourquoi, sans %.
  const after = summaryMetrics(m, { prev: true });
  assert.equal(after.prevDeload, true);
  assert.ok(!("deload" in after) && !("tonnagePrev" in after));
  const during = summaryMetrics(m, { week: true });
  assert.equal(during.deload, true);
  assert.ok(!("tonnagePrev" in during));
  const marked = summaryMetrics({ ...m, deload: true });
  assert.ok(marked.deload === true && !("tonnagePrev" in marked), "déjà marquée par les séances : pareil");
  assert.equal(m.readinessAvg, 2.2, "les chiffres d'origine ne bougent pas");
  assert.equal(m.tonnagePrev, 16080);
  // Résumé local (LANGAGE) avec ces chiffres : la raison écrite, la forme en mots, aucune échelle « /3 ».
  const t1 = autoSummary(after, {}, "Thomas").text;
  assert.match(t1, /après une semaine allégée/);
  assert.doesNotMatch(t1, /%|\/3\b/);
  assert.match(t1, /forme du jour correcte en moyenne/i);
  assert.match(autoSummary(during, {}, "Thomas").text, /\(semaine allégée\)/);
  // Démo : la demande de résumé garde la forme quand l'élève la partage, et le résumé ne dit jamais « pas de suivi
  // de forme » quand la tuile « Forme de la semaine » s'affiche.
  for (const chk of E.pendingCheckins(WORLD, NOW)) {
    const c = /** @type {any} */ (E.clientOf(WORLD, chk.clientId));
    const q = bilanRequests(WORLD, chk, c, NOW).summary;
    const text = autoSummary(q.metrics, q.answers, q.firstName).text;
    assert.doesNotMatch(text, BAD);
    assert.doesNotMatch(text, /\/3\b/, `${c.firstName} : une seule échelle chiffrée`);
    if (checkinKpis(q.metrics, c).some(k => k.key === "forme")) assert.doesNotMatch(text, /suivi de forme/, `${c.firstName} : ${text}`);
  }
  // Observations du moteur (checkin.notes) : affichées au coach et données au copilote, sauf repas non partagés.
  assert.deepEqual(checkinNotes(/** @type {any} */ ({ notes: ["  Apport noté bien sous la cible (1 379 / 2 620 kcal) :\n vérifier avec Antoine avant de baisser. ", "", 3] })),
    ["Apport noté bien sous la cible (1 379 / 2 620 kcal) : vérifier avec Antoine avant de baisser."]);
  assert.deepEqual(checkinNotes(null), []);
  const chk = /** @type {any} */ (E.pendingCheckins(WORLD, NOW)[0]);
  const c = /** @type {any} */ (E.clientOf(WORLD, chk.clientId));
  const note = `Apport noté bien sous la cible (1 379 / 2 620 kcal) : vérifier avec ${c.firstName} avant de baisser.`;
  const withNote = { ...chk, notes: [note] };
  const facts = bilanFacts(WORLD, withNote, c, NOW);
  assert.ok(facts.includes(`À vérifier (observation de l'app pour le coach) : ${note}`), facts.join(" | "));
  const secret = { ...c, consent: { ...(c.consent || {}), nutrition: false } };
  assert.ok(!bilanFacts(WORLD, withNote, secret, NOW).some(f => f.startsWith("À vérifier")), "repas non partagés : rien sur l'apport");
});

test("chiffres du bilan : jamais « 4 sur 3 », une seule échelle chiffrée, semaine allégée dite (C-P2-7)", () => {
  const c = /** @type {any} */ ({ consent: {}, goal: { type: "perte_de_poids" } });
  const over = checkinKpis(/** @type {any} */ ({ done: 4, planned: 3, missed: [], prs: [], pains: [] }), c);
  assert.equal(over[0].v, "4");
  assert.equal(over[0].sub, "séances faites (3 prévues)", "tuile : « 4 » puis « séances faites (3 prévues) »");
  const m = /** @type {any} */ ({ done: 3, planned: 3, missed: [], prs: [], pains: [], tonnage: 9100, tonnagePrev: 4760, readinessAvg: 2.2 });
  const k = checkinKpis(m, c, { prev: true });
  const vol = k.find(x => x.key === "volume");
  assert.ok(vol && vol.sub === "semaine d'avant allégée" && vol.delta === "+91\u00a0%", JSON.stringify(vol));
  assert.equal(vol.v, "9,1\u00a0t", "nombre et unité insécables");
  const kg = checkinKpis(/** @type {any} */ ({ ...m, tonnage: 850, tonnagePrev: 0, weightAvg: 90.46, weightPrevAvg: 90.06 }), c);
  assert.equal(kg.find(x => x.key === "volume")?.v, "850\u00a0kg");
  assert.equal(kg.find(x => x.key === "poids")?.v, "90,5\u00a0kg");
  assert.equal(kg.find(x => x.key === "poids")?.delta, "+0,4\u00a0kg");
  // Forme : une moyenne se dit « Basse » (« En baisse » ferait penser à une tendance) ; seuils du résumé.
  assert.deepEqual([2.9, 2.5, 2.2, 1.8, 1.79, 1].map(formeWord), ["Bonne", "Bonne", "Correcte", "Correcte", "Basse", "Basse"]);
  assert.equal(checkinKpis(m, c, { week: true }).find(x => x.key === "volume")?.sub, "semaine allégée, prévue");
  const forme = k.find(x => x.key === "forme");
  assert.ok(forme && !/sur 3/.test(forme.sub || ""), "la forme se dit en mots, l'échelle chiffrée reste celle des réponses (sur 5)");
});

test("alerte malaise (K1) en tête de file, départ de l'élève (K2) sans action d'IA", () => {
  const t = NOW + 60000;
  const w1 = E.reportAlert(WORLD, { clientId: "julie", kind: "malaise", note: "Vertiges pendant le squat" }, t);
  assert.notEqual(w1, WORLD);
  const q1 = E.queue(w1, t);
  const alert = q1[0];
  assert.equal(alert.type, "securite");
  assert.match(alert.id, /^c-sec-alert-/);
  const { top } = splitQueue(q1, true);
  assert.equal(top[0].id, alert.id, "la carte d'alerte reste la première de la partie « Sécurité »");
  assert.equal(gesturesOf(alert).main?.id, "repondre");
  assert.equal(E.clientState(w1, "julie", t).label, "Sécurité");
  const st1 = topicState(E.clientState(w1, "julie", t), q1.filter(c => c.clientId === "julie"));
  assert.equal(st1.label, "Sécurité");
  assert.ok(!BAD.test(`${alert.title} ${alert.why}`));
  assert.equal(actionToast(alert, "vu", "Julie"), "Noté : vu avec Julie.");

  const w2 = E.leaveCoach(WORLD, { clientId: "karim" }, t);
  const left = E.queue(w2, t).find(c => c.clientId === "karim" && c.ref && /** @type {any} */ (c.ref).kind === "depart");
  assert.ok(left, "carte « a arrêté son suivi »");
  assert.equal(left.title, "Karim a arrêté son suivi");
  assert.deepEqual([gesturesOf(left).main?.id, gesturesOf(left).second, gesturesOf(left).rest], ["vu", null, []]);
  assert.ok(!splitQueue([left], true).top.length, "pas en tête : ce n'est pas urgent");
});

test("nutrition (K6) : mode du coach, jamais de cible inventée", () => {
  assert.deepEqual(NUTRITION_CHOICES.map(x => x.value), ["macros", "calories", "habitudes", "aucune"], "les macros d'abord : c'est la nutrition de base");
  assert.equal(sp(targetLine({ target: { kcal: 2470, protein: 150, byCoach: true } }, "calories")), "Cible fixée par toi : 2 470 kcal par jour.");
  assert.equal(sp(targetLine({ target: { kcal: 2470, protein: 150, byCoach: true } }, "macros")), "Cible fixée par toi : 2 470 kcal et 150 g de protéines par jour.");
  assert.equal(sp(targetLine({ target: { kcal: 2100, protein: 0, byCoach: false, refKg: 63.5 } }, "calories")), "Cible calculée pour son poids et son objectif : 2 100 kcal par jour.");
  assert.equal(targetLine({ target: null, missing: ["poids", "taille"] }, "calories"), "Pas encore de cible : il manque une pesée récente et sa taille. Tu peux aussi la fixer toi-même.");
  assert.equal(sp(targetLine({ target: { kcal: 2470, protein: 150, byCoach: true, mine: true } }, "calories")), "Cible choisie dans son app : 2 470 kcal par jour.");
  // Poids gardé pour soi : la pesée ne « manque » pas, elle est dans son app. Une taille vide, elle, se note ici.
  assert.equal(targetLine({ target: null, missing: ["poids"], kgOff: true }, "macros"), "Son poids n'est pas partagé avec toi : son app calcule sa cible, elle ne se lit pas ici. Tu peux aussi la fixer toi-même.");
  assert.equal(targetLine({ target: null, missing: ["poids", "taille"], kgOff: true }, "macros"), "Pas encore de cible : il manque sa taille. Tu peux aussi la fixer toi-même.");
  assert.equal(targetLine({ target: { kcal: 2000 } }, "habitudes"), "");
  // Branchement moteur : le mode change, la cible du coach se fixe et s'efface.
  const c = WORLD.clients.find(x => x.level !== "essentiel");
  assert.ok(c);
  const w1 = E.updateClient(WORLD, { clientId: c.id, nutrition: "macros" }, NOW);
  assert.equal(E.nutritionModeOf(E.clientOf(w1, c.id)), "macros");
  const w2 = E.updateClient(w1, { clientId: c.id, targets: { kcal: 2300, protein: 140 } }, NOW);
  assert.deepEqual(E.coachTargetsOf(E.clientOf(w2, c.id)), { kcal: 2300, protein: 140, carbs: null, fat: null });
  const n = /** @type {any} */ (E.nutritionFor(w2, c.id, NOW));
  assert.equal(n.mode, "macros");
  assert.equal(n.target.kcal, 2300);
  const w3 = E.updateClient(w2, { clientId: c.id, nutrition: "aucune" }, NOW);
  assert.equal(E.nutritionFor(w3, c.id, NOW), null, "pas de carte en mode « aucune »");
});

test("pastilles : chaque onglet compte ce que son écran annonce (Paiements = « À faire », Aujourd'hui = ses lignes)", () => {
  /** « À faire » de l'écran Activité (activity.js : retards + forfaits à renouveler). @param {any} w @param {number} t */
  const todo = (w, t) => { const a = activityOf(w, t); return a.late.length + a.forfaits.length; };
  /** Les lignes d'« Aujourd'hui ». @param {any} w @param {number} t */
  const subjects = (w, t) => linesOf(w, t, E.queue(w, t)).items.length;
  assert.equal(activityBadge(WORLD, NOW), todo(WORLD, NOW));
  assert.equal(queueBadge(WORLD, NOW), subjects(WORLD, NOW));
  assert.ok(todo(WORLD, NOW) > 0, "la démo a des paiements ou forfaits à suivre");

  // Un élève arrive : la file gagne une carte « activite » (« Zoé a rejoint ton suivi »), l'écran Activité n'a rien
  // de plus à faire. L'ancienne pastille comptait les cartes « activite » de la file (3 au lieu de 2 à l'écran).
  const t1 = NOW + 60000, t2 = NOW + 120000;
  const w1 = E.addClient(WORLD, { firstName: "Zoé" }, t1);
  const zoe = /** @type {any} */ (w1.clients.find(c => c.firstName === "Zoé"));
  assert.ok(zoe && zoe.invite && zoe.invite.code);
  const w2 = E.acceptInvite(w1, { code: zoe.invite.code }, t2);
  const cards = E.queue(w2, t2);
  assert.ok(cards.some(c => c.clientId === zoe.id && c.type === "activite" && c.ref && /** @type {any} */ (c.ref).kind === "arrivee"), "carte d'arrivée dans la file");
  assert.equal(activityBadge(w2, t2), todo(w2, t2));
  assert.equal(activityBadge(w2, t2), activityBadge(WORLD, t2), "l'arrivée ne change pas la pastille Activité");
  assert.ok(cards.filter(c => c.type === "activite").length > activityBadge(w2, t2), "les cartes de la file ne sont plus comptées");
  assert.equal(queueBadge(w2, t2), subjects(w2, t2));
  assert.equal(queueBadge(w2, t2), queueBadge(WORLD, t2) + 1, "l'arrivée est un sujet de plus dans « À traiter »");

  // Le paiement réglé sort des deux comptes en même temps.
  const a2 = activityOf(w2, t2);
  if (a2.late.length) {
    const it = a2.late[0];
    const w3 = E.markPaid(w2, { clientId: it.client.id, paymentId: it.payment.id }, t2 + 60000);
    assert.equal(activityBadge(w3, t2 + 60000), todo(w2, t2) - 1);
  }
});
