// @ts-check
// Lot « eleve-jour » (rapport persona v2, élève novice) : une seule vérité pour la première séance proposée un jour de
// repos (EN-06), les chiffres de la version découverte partout (EN-07), la séance douce en attendant le feu vert
// (EN-08), une phrase de décision à la fin de l'accueil (EN-09), ce que le coach a vraiment reçu (EN-12), et la semaine
// d'une élève qui n'a pas encore commencé (EN-14).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";
import { HEALTH_IDS, HEALTH_INTRO, UNSURE, healthAdvice, splitForm } from "../../src/domain/health.js";
import { firstOfferLine, planCount, versionOf, shortWords, clearanceLine, planOn, FIRST_OFFER_TITLE } from "../../src/views/student/first-offer.js";
import { dayStatus, weekCount } from "../../src/views/student/sessions.js";
import { startDecision, healthIntro } from "../../src/views/student/onboarding.js";
import { sessionEyebrow } from "../../src/views/student/session-plan.js";
import { wipeNothingElsewhere } from "../../src/views/student/settings-words.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Client} Client */

const TZ = "Europe/Paris";
const NB = "\u00A0";
/** @param {string} day @param {number} h @param {number} [m] */
const T = (day, h, m = 0) => tsAt(day, h, m, TZ);
const MON = "2026-12-21", TUE = "2026-12-22", WED = "2026-12-23", THU = "2026-12-24", FRI = "2026-12-25";

/**
 * Emma, Essentiel, « Full body débutant » le lundi, le mercredi et le vendredi, arrivée le lundi 21 décembre 2026.
 * @param {Record<string, boolean|string>} [health] réponses santé (formulaire : oui, non, « nsp »)
 */
function world(health) {
  const t = T(MON, 9);
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.addClient(w, { firstName: "Emma", level: "essentiel", timezone: TZ, id: "emma", templateId: "tpl-fullbody-debutant" }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  const p = E.programFor(w, "emma");
  assert.ok(p);
  w = E.updateProgram(w, { program: { ...p, schedule: { mode: "fixe", days: [1, 3, 5] } } }, t);
  if (health) w = E.answerHealth(w, { clientId: "emma", ...splitForm(health) }, t);
  return w;
}
const emma = (/** @type {World} */ w) => /** @type {Client} */ (E.clientOf(w, "emma"));
/** Toutes les réponses à « non », sauf celles données. @param {Record<string, boolean|string>} o */
const form = o => ({ ...Object.fromEntries(HEALTH_IDS.map(id => [id, false])), ...o });

/** Lundi : « Pas possible aujourd'hui ? » → « Demain » ; rien fait mardi ni mercredi. */
function movedWorld() {
  const w = world();
  const moved = E.moveSession(w, { clientId: "emma", from: MON, to: TUE, by: "eleve" }, T(MON, 9, 40));
  assert.notEqual(moved, w, "la séance de lundi part à mardi");
  return moved;
}

test("EN-06 jeudi, rien fait depuis le report : Aujourd'hui et Séances disent la même chose (repos prévu, première séance possible)", () => {
  const w = movedWorld();
  const now = T(THU, 9, 30);
  const ag = E.agendaFor(w, "emma", now);
  // Le moteur : repos prévu jeudi, première séance proposée dès aujourd'hui pour vendredi.
  assert.equal(ag.today.first, true);
  assert.equal(ag.next?.date, FRI);
  const thu = ag.week.find(d => d.date === THU);
  assert.equal(thu?.kind, "repos", "jeudi reste un repos dans la semaine");
  // La phrase, la même sur les deux écrans.
  assert.equal(firstOfferLine(FRI, THU), `Ta première séance est prévue demain${NB}; tu peux aussi la faire maintenant.`);
  assert.equal(firstOfferLine("2026-12-28", THU), `Ta première séance est prévue lundi${NB}; tu peux aussi la faire maintenant.`);
  assert.equal(FIRST_OFFER_TITLE, "Repos prévu aujourd'hui");
});

test("EN-07 version découverte : Aujourd'hui, Séances (À venir) et l'accueil ont les mêmes chiffres, ceux du moteur", () => {
  const w = world();
  const now = T(MON, 9, 30);
  const plan = E.todayFor(w, "emma", now);
  assert.ok(plan && plan.discovery && plan.express);
  assert.equal(plan?.minutes, 20);
  assert.equal(planCount(/** @type {any} */ (plan)), "20 min · 3 exercices + échauffement");
  assert.equal(versionOf(/** @type {any} */ (plan)), "Version découverte");
  assert.equal(shortWords(plan), "version découverte, 20 min");
  // La même séance vue depuis Séances (entrée d'aujourd'hui) : le plan d'Aujourd'hui, pas la séance entière.
  assert.deepEqual(planOn(w, emma(w), { date: MON, sessionId: plan?.sessionId, express: true }, now), plan);
  // Séance entière du programme : 40 min, 8 exercices ; jamais annoncée pour la première fois.
  const full = E.todayFor(w, "emma", now, { sessionId: plan?.sessionId });
  assert.ok(full && !full.express && (full.minutes || 0) > 20);
  assert.equal(versionOf(/** @type {any} */ (full)), "");
});

test("EN-07 séance reportée à demain : la carte de repos et À venir disent « version découverte, 20 min » (le moteur, vu de mardi)", () => {
  const w = movedWorld();
  const now = T(MON, 10);
  const ag = E.agendaFor(w, "emma", now);
  assert.equal(ag.today.kind, "repos");
  assert.equal(ag.today.first, undefined, "séance du jour déplacée : pas de première séance proposée aujourd'hui");
  const tue = ag.week.find(d => d.date === TUE);
  assert.ok(tue && tue.discovery && tue.sessionId);
  const p = planOn(w, emma(w), { date: TUE, sessionId: tue?.sessionId, express: !!tue?.express }, now);
  assert.ok(p, "mardi, vu de mardi : la même séance, en découverte");
  assert.equal(p?.date, TUE);
  assert.equal(shortWords(p), "version découverte, 20 min");
  assert.equal(planCount(/** @type {any} */ (p)), planCount(/** @type {any} */ (E.todayFor(w, "emma", T(TUE, 9)))), "les chiffres qu'Aujourd'hui montrera mardi");
  // Une séance qui ne sera plus la même ce jour-là (la première reste la première) : rien d'inventé.
  const wed = ag.week.find(d => d.date === WED);
  assert.ok(wed && wed.sessionId && wed.sessionId !== tue?.sessionId);
  const pw = planOn(w, emma(w), { date: WED, sessionId: wed?.sessionId, express: !!wed?.express }, now);
  assert.ok(pw === null || pw.sessionId === wed?.sessionId);
});

test("EN-07 jeudi : la prochaine séance (vendredi) a les chiffres de la première séance proposée aujourd'hui", () => {
  const w = movedWorld();
  const now = T(THU, 9, 30);
  const ag = E.agendaFor(w, "emma", now);
  const fri = ag.week.find(d => d.date === FRI);
  assert.ok(fri && fri.discovery);
  const p = planOn(w, emma(w), { date: FRI, sessionId: fri?.sessionId, express: !!fri?.express }, now);
  assert.deepEqual(p, E.todayFor(w, "emma", now), "le plan d'Aujourd'hui (première séance proposée dès aujourd'hui)");
  assert.equal(planCount(/** @type {any} */ (p)), "20 min · 3 exercices + échauffement");
  // La même séance la semaine suivante n'est pas « la première » : pas le plan d'aujourd'hui.
  assert.notDeepEqual(planOn(w, emma(w), { date: "2027-01-01", sessionId: fri?.sessionId, express: !!fri?.express }, now), p);
});

test("EN-14 semaine d'une élève qui n'a pas commencé : pas de « Pas faite », compteur sur ce qui reste possible", () => {
  const w = movedWorld();
  // Mercredi : mardi passé sans séance, avant la toute première.
  const agW = E.agendaFor(w, "emma", T(WED, 9, 30));
  const tueW = agW.week.find(d => d.date === TUE);
  assert.equal(tueW?.status, "manquee");
  assert.equal(tueW?.before, true);
  assert.equal(dayStatus(/** @type {any} */ (tueW)).word, "Repos");
  assert.deepEqual(weekCount(agW.week, 0, !!agW.today.first), { text: "0 séance sur 2 possibles", of: 2 });
  // Jeudi : mardi et mercredi neutres ; vendredi, plus la première séance proposée aujourd'hui.
  const agT = E.agendaFor(w, "emma", T(THU, 9, 30));
  for (const d of agT.week.filter(x => x.date < THU)) assert.notEqual(dayStatus(/** @type {any} */ (d)).word, "Pas faite", d.date);
  assert.deepEqual(weekCount(agT.week, 0, !!agT.today.first), { text: "0 séance sur 2 possibles", of: 2 });
  // Une fois commencé, la règle commune (Séances, Bilan, Progrès) : « Pas faite », « 1 séance sur 3 ».
  assert.equal(dayStatus({ status: "manquee" }).word, "Pas faite");
  assert.deepEqual(weekCount([{ kind: "seance" }, { kind: "seance" }, { kind: "seance" }, { kind: "repos" }], 1, false), { text: "1 séance sur 3", of: 3 });
  assert.deepEqual(weekCount([{ kind: "repos" }], 0, true), { text: "0 séance sur 1 possible", of: 1 });
  assert.deepEqual(weekCount([], 0, false), { text: "", of: 0 });
});

test("EN-08 feu vert attendu : la séance douce dit ses chiffres, jamais la phrase de la version découverte", () => {
  const w = world(form({ avis_medecin: UNSURE }));
  const plan = E.todayFor(w, "emma", T(MON, 9, 30));
  assert.ok(plan && plan.clearance);
  assert.equal(plan?.mode, "legere");
  assert.ok(!plan?.express && !plan?.discovery, "la version découverte n'a pas lieu en séance douce");
  assert.equal(clearanceLine(/** @type {any} */ (plan)), `Marche et mobilité, ${plan?.minutes} min${NB}: tes séances restent douces jusqu'au feu vert d'un médecin.`);
  assert.equal(plan?.minutes, 30);
  assert.equal(shortWords(plan), "marche et mobilité, 30 min");
  // Le petit titre : jamais « quand tu veux » quand un feu vert est attendu.
  assert.equal(sessionEyebrow(/** @type {any} */ (plan), { first: true, fallback: "" }), "Ta première séance, en douceur");
  assert.equal(sessionEyebrow({}, { first: true, fallback: "" }), "Ta première séance, quand tu veux");
  // Sans feu vert attendu : rien à dire.
  const p2 = E.todayFor(world(), "emma", T(MON, 9, 30));
  assert.equal(clearanceLine(/** @type {any} */ (p2)), "");
});

test("EN-09 fin de l'accueil : une phrase de décision, cohérente avec les règles du questionnaire", () => {
  assert.equal(startDecision(form({}), "Léa"), null);
  // Feu vert d'un médecin attendu (Q1 à Q3, « je ne sais pas » compris) : séances douces, jamais « quand tu veux ».
  for (const id of ["avis_medecin", "douleur_poitrine", "malaise"]) {
    const d = startDecision(form({ [id]: UNSURE }), "Léa");
    assert.equal(d?.kind, "feu-vert", id);
    assert.match(d?.text || "", /feu vert d'un médecin/);
    assert.match(d?.text || "", /marche et mobilité, sans charge/);
  }
  // « Autre raison » (Q7) : en parler d'abord, et des séances douces d'ici là (ELV-06) ; la décision dit pareil que le questionnaire.
  const q7 = startDecision(form({ autre: UNSURE, os_articulations: UNSURE }), "Léa");
  assert.equal(q7?.kind, "avant");
  assert.equal(q7?.text, "Avant ta première vraie séance, parles-en à un professionnel de santé, et dis-le à Léa. D'ici là, tes séances restent douces\u00a0: marche et mobilité, sans charge.");
  assert.ok(healthAdvice(form({ autre: UNSURE }), null).lines.some(l => /avant les vraies séances\. D'ici là, tes séances restent douces/.test(l)), "la règle détaillée dit pareil");
  assert.equal(startDecision(form({ grossesse: true }), "ton coach")?.text, "Avant ta première vraie séance, parles-en à ta sage-femme ou à ton médecin, et dis-le à ton coach. D'ici là, tes séances restent douces\u00a0: marche et mobilité, sans charge.");
  // Os, articulations ou tension seulement : la première séance se fait ; rien n'y est adouci, l'app ne dit pas « en douceur » (ELV-06).
  const soft = startDecision(form({ os_articulations: true }), "Léa");
  assert.equal(soft?.kind, "douceur");
  assert.match(soft?.text || "", /^Tu peux faire ta première séance, à ton rythme\./);
  assert.doesNotMatch(soft?.text || "", /douceur/);
  assert.ok(!healthAdvice(form({ os_articulations: true, coeur_tension: UNSURE }), null).lines.some(l => /avant les vraies séances|séances restent douces/.test(l)), "rien qui dise d'attendre");
  for (const d of [q7, soft]) assert.doesNotMatch(d?.text || "", /quand tu veux/);
});

test("EN-12 ce que le coach a vraiment reçu : questionnaire santé et « Effacer mes données »", () => {
  assert.equal(healthIntro("Léa", false), HEALTH_INTRO.replace("ton coach", "Léa"));
  const inv = healthIntro("Léa", true);
  assert.doesNotMatch(inv, /aident Léa/);
  assert.match(inv, new RegExp(`^Si tu hésites, réponds «${NB}Je ne sais pas${NB}»`));
  assert.match(inv, /Tes réponses adaptent tes séances sur ce téléphone\./);
  assert.match(inv, new RegExp(`Démo${NB}: Léa ne les reçoit pas, dis-lui toi-même ce qui compte\\.$`));
  assert.equal(wipeNothingElsewhere("Léa"), `Léa n'a rien reçu de ce téléphone${NB}: ce que tu effaces ici disparaît pour de bon. Pour pouvoir y revenir, fais d'abord une sauvegarde.`);
  assert.match(wipeNothingElsewhere("ton coach"), /^Ton coach n'a rien reçu/);
});
