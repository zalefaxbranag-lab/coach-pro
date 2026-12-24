// Lot D1 (espace coach : À traiter, Élèves, Fiche élève, Bilans, Géré pour toi) : logique pure des vues, sur des
// cas construits et sur le monde de démo. Aucun texte « NaN », « undefined », « null » ; vocabulaire autorisé ;
// pas de chiffres sans contexte. Node:test, sans navigateur.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkVocabulary } from "../../src/ai/safety.js";
import { tsAt, dayKey } from "../../src/lib/dates.js";
import { simulate } from "../../src/demo/simulate.js";
import { queue, pendingCheckins, autopilot, clientOf, coachTzOf, speaksToStudent } from "../../src/engine/index.js";
import {
  effortOf, effortLabel, aboutMinutes, gesturesOf, actionToast, foldText, matchesQuery, searchFields, monthYear,
  answerWord, withoutLabel, asSeenBy, roundMin, splitCount, checkinOrder, savedMinutes, fmtElapsed,
  fmtChrono, nextCheckinDay, groupBy, cut, trimFacts, safe,
} from "../../src/views/coach/queue-logic.js";
import { shareableMetrics, checkinKpis, prTxt } from "../../src/views/coach/checkin-step.js";
import { plainText, templateOr } from "../../src/views/coach/queue-ai.js";
import * as FALLBACK from "../../src/ai/fallback.js";
import { periodStart, dayTitle, detailEntries, detailList, namesLine, undoable } from "../../src/views/coach/autopilot.js";
import { receiptsFor } from "../../src/engine/index.js";

const BAD = /\bNaN\b|undefined|\bnull\b|\[object Object\]|Invalid Date/;
const NOW = tsAt("2026-12-20", 18, 0, "Europe/Paris");
const WORLD = simulate({ now: NOW });

/** @param {any} card */
const mk = card => ({ id: "c1", clientId: "x", title: "T", why: "W", actions: [], ...card });

test("file : temps estimé et sous-titre", () => {
  assert.equal(effortLabel(0, 0), "Tout est à jour.");
  assert.equal(effortLabel(NaN, 10), "Tout est à jour.");
  assert.equal(effortLabel(1, 30), "1 chose à voir, environ 1 min.");
  assert.equal(effortLabel(7, 12 * 60), "7 choses à voir, environ 12 min.");
  assert.equal(aboutMinutes(3725), "environ 1 h 03");
  // Les cartes de bilan sont remplacées par les bilans à valider quand le parcours est en tête ;
  // chaque bilan est un sujet (CR-06) : 1 question + 2 bilans = 3 sujets, comme le badge et les lignes élèves.
  const cards = [mk({ type: "question" }), mk({ type: "bilan", ref: { checkinIds: ["a", "b"] } })];
  const e = effortOf(cards, 2);
  assert.equal(e.subjects, 3);
  assert.ok(e.seconds > 0);
  const live = effortOf(queue(WORLD, NOW), pendingCheckins(WORLD, NOW).length);
  assert.ok(live.subjects > 0 && Number.isFinite(live.seconds));
  assert.doesNotMatch(effortLabel(live.subjects, live.seconds), BAD);
});

test("gestes des cartes : un bouton plein, un second discret, rien de perdu dans « ⋯ », toasts au singulier", () => {
  const card = mk({
    type: "decrochage",
    actions: [{ id: "plus_tard", label: "Plus tard" }, { id: "ouvrir", label: "Ouvrir la fiche" }, { id: "relancer", label: "Relancer", primary: true }, { id: "vu", label: "Vu" }],
  });
  const silent = gesturesOf(card, true);
  assert.equal(silent.main && silent.main.id, "relancer");
  assert.equal(silent.second, "appeler", "un élève qui décroche : l'appel est à portée du pouce");
  assert.deepEqual([silent.rest.map(a => a.id), silent.call, silent.later], [["vu"], false, true]);
  assert.equal(gesturesOf(card, false).second, null, "sans numéro noté, jamais un bouton qui n'appelle personne");
  const health = mk({ type: "securite", ref: { kind: "sante" }, actions: [{ id: "vu", label: "Vu avec Nina", primary: true }, { id: "ouvrir", label: "Voir les réponses" }] });
  assert.deepEqual([gesturesOf(health, true).main?.id, gesturesOf(health, true).second, gesturesOf(health, true).rest.map(a => a.label)], ["vu", "appeler", ["Voir les réponses"]]);
  assert.equal(actionToast(health, "vu", "Nina"), "Noté : vu avec Nina.");
  // Question : « Pas besoin de réponse » (elle sort de la file sans réponse, et le toast le dit).
  assert.equal(actionToast(mk({ type: "question" }), "vu", "Inès"), "Noté : pas besoin de réponse.");
  assert.equal(actionToast(mk({ type: "bravo" }), "feliciter", "Karim"), "Bravo envoyé à Karim.");
  for (const c of queue(WORLD, NOW)) {
    // Chaque geste du moteur est quelque part, une seule fois ; « Ouvrir la fiche », elle, s'ouvre en touchant le nom.
    const g = gesturesOf(c, true), placed = [g.main, g.second, ...g.rest].flatMap(a => (a && a !== "appeler" ? [a.id] : []));
    if (g.later) placed.push("plus_tard");
    assert.deepEqual([...placed].sort(), c.actions.map(a => a.id).filter(id => id !== "ouvrir" || placed.includes("ouvrir")).sort(), c.id);
    assert.ok(g.main && g.main.primary, c.id);
    for (const id of placed) assert.doesNotMatch(actionToast(c, id, "Léa"), BAD);
  }
});

test("recherche sans accents, par prénom, objectif et étiquette", () => {
  assert.equal(foldText("  Émilie   GÉRARD "), "emilie gerard");
  const c = /** @type {any} */ ({ firstName: "Gérard", lastName: "Blanc", goal: { label: "Sèche : descendre à 78 kg" }, tags: ["reprise"] });
  assert.ok(matchesQuery(searchFields(c), "gerard"));
  assert.ok(matchesQuery(searchFields(c), "seche 78"));
  assert.ok(matchesQuery(searchFields(c), "REPRISE"));
  assert.ok(!matchesQuery(searchFields(c), "zzz"));
  assert.ok(matchesQuery(searchFields(c), "   "));
  const hits = WORLD.clients.filter(x => matchesQuery(searchFields(x), "seche"));
  assert.ok(hits.length >= 1);
});

test("mots et dates affichés", () => {
  assert.equal(monthYear("2026-09-14"), "septembre 2026");
  assert.equal(monthYear("n'importe quoi"), "");
  assert.deepEqual(answerWord("energy", 2), { label: "Énergie", word: "basse", tone: "warn", icon: "zap" });
  assert.equal(answerWord("stress", 5)?.tone, "warn");
  assert.equal(answerWord("sleep", 4)?.tone, "ok");
  assert.equal(answerWord("hunger", 6), null);
  assert.equal(answerWord("energy", 2.5), null);
  assert.deepEqual(splitCount("4 séances décalées"), { n: "4", words: "séances décalées" });
  assert.deepEqual(splitCount("Rien"), { n: "", words: "Rien" });
  assert.equal(cut("  un   texte   assez long ", 10), "un texte…");
  assert.deepEqual(trimFacts(["a", "a", "", 3, "b"]), ["a", "b"]);
  assert.equal(trimFacts(Array.from({ length: 30 }, (_, i) => `fait ${i}`)).length, 12);
  for (const v of [NaN, undefined, null, "undefined", "NaN", "null", "", Infinity]) assert.equal(safe(v), "—");
  assert.equal(safe(0), "0");
});

test("phrase d'état sans répéter le statut", () => {
  assert.equal(withoutLabel("Tout roule : 4 séances sur 5 cette semaine.", "Tout roule"), "4 séances sur 5 cette semaine.");
  assert.equal(withoutLabel("Tout roule.", "Tout roule"), "Tout roule.");
  assert.equal(withoutLabel("Karim a battu un record hier.", "Record"), "Karim a battu un record hier.");
  assert.equal(withoutLabel("", "Tout roule"), "");
});

test("explications écrites pour l'élève : présentées comme telles au coach", () => {
  assert.ok(speaksToStudent("Tu as raté samedi : la séance B passe à mardi."));
  assert.ok(speaksToStudent("Toutes tes séries à 5 répétitions."));
  assert.ok(speaksToStudent("Si t'as mal, on adapte."));
  assert.ok(!speaksToStudent("Toutes les séries faites."));
  assert.ok(!speaksToStudent("Poids stable depuis 2 semaines."));
  assert.equal(asSeenBy("Tu as raté samedi.", "Thomas"), "Expliqué à Thomas : «\u00a0Tu as raté samedi.\u00a0»");
  assert.equal(asSeenBy("Deux séances ratées : séance express.", "Thomas"), "Deux séances ratées : séance express.");
  assert.equal(asSeenBy("", "Thomas"), "");
  for (const d of WORLD.decisions) assert.doesNotMatch(asSeenBy(d.why, "Léa"), BAD);
});

test("bilans : ordre, temps gagné, chrono", () => {
  const pending = /** @type {any[]} */ ([{ id: "k1", clientId: "a" }, { id: "k2", clientId: "b" }, { id: "k3", clientId: "c" }]);
  const cards = /** @type {any[]} */ ([{ clientId: "c", type: "securite" }, { clientId: "b", type: "decrochage" }]);
  assert.deepEqual(checkinOrder(pending, cards, null), ["k3", "k2", "k1"]);
  assert.deepEqual(checkinOrder(pending, cards, "k1"), ["k1", "k3", "k2"]);
  assert.deepEqual(checkinOrder(/** @type {any} */ (null), cards, null), []);
  // Barème unique du moteur (E.SAVED_MINUTES.bilan_prepare) : aucune constante dans la vue.
  assert.equal(savedMinutes(3, 10), 30);
  assert.equal(savedMinutes(0, 10), 0);
  assert.equal(savedMinutes(2, NaN), 0);
  assert.equal(fmtElapsed(30000), "moins d'une minute");
  assert.equal(fmtElapsed(125000), "2 min 05 s");
  assert.equal(fmtElapsed(3 * 3600000 + 60000), "3 h 01");
  assert.equal(fmtChrono(187000), "3:07");
  assert.equal(fmtChrono(3787000), "1:03:07");
  assert.equal(fmtChrono(NaN), "0:00");
  assert.equal(roundMin(469), 470);
  assert.equal(roundMin(2), 5);
  assert.equal(roundMin(NaN), 0);
  const clients = /** @type {any[]} */ ([{ status: "actif", weekly: { day: 7 } }, { status: "actif", weekly: { day: 7 } }, { status: "en_pause", weekly: { day: 1 } }]);
  assert.deepEqual(nextCheckinDay(clients, 7), { day: "dimanche", inDays: 7, count: 2 });
  assert.deepEqual(nextCheckinDay(clients, 5), { day: "dimanche", inDays: 2, count: 2 });
  assert.equal(nextCheckinDay([], 3), null);
});

test("bilans du monde de démo : chiffres lisibles, consentement respecté", () => {
  const list = pendingCheckins(WORLD, NOW);
  assert.ok(list.length >= 1);
  for (const chk of list) {
    const c = clientOf(WORLD, chk.clientId);
    assert.ok(c);
    const m = shareableMetrics(chk.metrics, c);
    const kpis = checkinKpis(m, c);
    assert.ok(kpis.length >= 1 && kpis.length <= 4);
    for (const k of kpis) for (const v of [k.k, k.v, k.delta, k.sub]) if (v != null) assert.doesNotMatch(String(v), BAD, `${c.firstName} ${k.key}`);
    for (const p of Array.isArray(m.prs) ? m.prs : []) assert.doesNotMatch(prTxt(p), BAD);
  }
  const c = /** @type {any} */ ({ consent: { corps: false, forme: false, nutrition: false } });
  const m = shareableMetrics(/** @type {any} */ ({ done: 3, planned: 3, weightAvg: 80, weightPrevAvg: 81, weightSlope: -1, readinessAvg: 2.4, pains: [{ zone: "genou", score: 5 }], mealsDays: 5, kcalAvg: 2000 }), c);
  assert.equal(m.weightAvg, undefined);
  assert.equal(m.readinessAvg, undefined);
  assert.equal(m.mealsDays, undefined);
  assert.ok(!checkinKpis(m, c).some(k => k.key === "poids" || k.key === "forme"));
  assert.equal(prTxt(/** @type {any} */ ({ kg: 80, reps: 5 })), "5 × 80 kg");
  assert.equal(prTxt(/** @type {any} */ ({})), "nouveau record");
});

test("modèles du copilote : jamais d'émoji, ponctuation finale", () => {
  assert.equal(plainText("On continue sur cette lancée 💪"), "On continue sur cette lancée.");
  assert.equal(plainText("Bravo !"), "Bravo !");
  assert.equal(plainText(""), "");
  for (const intent of ["repondre", "relancer", "feliciter", "bilan"]) {
    for (const v of [0, 1, 2]) {
      const t = templateOr(FALLBACK, intent, { clientFirstName: "Karim", facts: ["squat barre : 137,5 kg × 6"] }, "", v);
      assert.doesNotMatch(t, /\p{Extended_Pictographic}/u, `${intent} ${v}`);
      assert.doesNotMatch(t, BAD);
    }
  }
});

test("géré pour toi : période, jours, routine regroupée", () => {
  const tz = coachTzOf(WORLD);
  const from = periodStart(WORLD, NOW, "semaine");
  assert.equal(dayKey(from, tz), "2026-12-14");
  assert.equal(dayKey(periodStart(WORLD, NOW, "mois"), tz), "2026-11-23");
  assert.equal(dayTitle("2026-12-20", "2026-12-20"), "Aujourd'hui · 20 décembre");
  assert.equal(dayTitle("2026-12-19", "2026-12-20"), "Hier · 19 décembre");
  assert.match(dayTitle("2026-12-17", "2026-12-20"), /^Jeudi 17 décembre/);
  const auto = autopilot(WORLD, from, NOW);
  assert.ok(auto.count > 0);
  assert.doesNotMatch(auto.text, BAD);
  const list = detailList(WORLD.decisions, from, NOW);
  assert.ok(list.length > 0);
  assert.ok(!list.some(d => d.kind === "journee_recalculee"), "les journées recalculées ne sont pas montrées");
  const entries = detailEntries(list, d => dayKey(d.at, tz));
  const total = entries.reduce((s, e) => s + (e.group ? e.group.length : 1), 0);
  assert.equal(total, list.length);
  for (const e of entries) if (e.group) assert.equal(e.kind, "bilan_prepare");
  // La routine (bilans préparés) est regroupée par jour.
  const t = tsAt("2026-12-14", 9, 0, tz);
  const mk2 = (/** @type {string} */ id, /** @type {string} */ kind, /** @type {number} */ at) => /** @type {any} */ ({ id, kind, at, status: "appliquee", family: "logistique" });
  const routine = detailEntries([mk2("a", "bilan_prepare", t + 3), mk2("b", "seance_decalee", t + 2), mk2("c", "bilan_prepare", t + 1)], d => dayKey(d.at, tz));
  assert.equal(routine.length, 2);
  assert.equal(routine[0].group && routine[0].group.length, 2);
  // « Annuler » ici et dans la fiche suivent la même règle que le moteur.
  for (const c of WORLD.clients) for (const r of receiptsFor(WORLD, c.id, NOW, { by: "coach" })) assert.equal(undoable(WORLD, r.decision, NOW), r.canUndo, r.decision.id);
  assert.equal(namesLine(["Antoine", "Karim", "Antoine"]), "Antoine et Karim");
  assert.equal(namesLine(["A", "B", "C", "D", "E", "F"]), "A, B, C et 3 autres");
  const g = groupBy([1, 2, 3, 4], x => (x % 2 ? "impair" : "pair"));
  assert.deepEqual(g, [{ key: "impair", items: [1, 3] }, { key: "pair", items: [2, 4] }]);
});

test("vocabulaire : aucun mot médical interdit dans les fichiers du lot", () => {
  const files = ["queue.js", "queue-logic.js", "queue-data.js", "queue-card.js", "queue-detail.js", "queue-reply.js", "queue-ai.js",
    "clients.js", "client.js", "client-today.js", "client-trends.js", "client-thread.js", "client-program.js", "client-health.js",
    "client-admin.js", "client-voice.js", "checkin.js", "checkin-step.js", "autopilot.js", "badges.js"];
  for (const f of files) {
    const src = readFileSync(new URL(`../../src/views/coach/${f}`, import.meta.url), "utf8");
    const r = checkVocabulary(src);
    assert.ok(r.ok, `${f} : ${r.found.join(", ")}`);
    assert.doesNotMatch(src, /innerHTML|dangerouslySetInnerHTML|\beval\(|new Function|document\.write|position:\s*fixed|window\.innerWidth/, f);
    assert.doesNotMatch(src, /coach IA/i, f);
  }
});
