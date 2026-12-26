// @ts-check
// Les lignes automatiques du fil s'écrivent pour l'élève ; chez le coach, elles parlent au coach. Vu dans les cinq premières minutes d'un
// vrai coach : « Nouveau programme de Samuel… Il commence à ta prochaine séance. »
import { test } from "node:test";
import assert from "node:assert/strict";
import { simulate } from "../../src/demo/simulate.js";
import * as E from "../../src/engine/index.js";
import { eventForCoach } from "../../src/views/coach/event-words.js";
import { ficheText } from "../../src/engine/fiche.js";
import { thresholdText } from "../../src/engine/seuil.js";
import { pauseDateText, pauseEventText, resumeEventText } from "../../src/engine/pause.js";

const say = (/** @type {string} */ t) => eventForCoach(t, "Samuel", "Nadia");

test("ce que le coach a fait lui est dit à lui", () => {
  for (const [from, to] of [
    ["Nouveau programme de Samuel : Full body débutant (3 séances par semaine). Il commence à ta prochaine séance.", "Programme donné : Full body débutant (3 séances par semaine). Il commence à sa prochaine séance."],
    ["Nouveau programme de Samuel : Force 5×5 (3 séances par semaine). Il prend la suite de ton programme actuel le 9 nov.", "Programme donné : Force 5×5 (3 séances par semaine). Il prend la suite de son programme actuel le 9 nov."],
    ["Ton programme a été modifié par Samuel : Séance B : Tirage vertical 32 kg → 30 kg. Effet à ta prochaine séance.", "Tu as modifié son programme : Séance B : Tirage vertical 32 kg → 30 kg. Effet à sa prochaine séance."],
    ["Programme mis à jour par Samuel : 2 changements (Squat 40 kg). Effet à ta prochaine séance.", "Programme mis à jour : 2 changements (Squat 40 kg). Effet à sa prochaine séance."],
    ["Samuel te remet ton programme d'avant : Full body débutant (3 séances par semaine). Tu le reprends à ta prochaine séance, là où tu en étais (semaine 6 sur 10).", "Tu lui remets son programme d'avant : Full body débutant (3 séances par semaine). Reprise à sa prochaine séance, là où Nadia en était (semaine 6 sur 10)."],
    ["Nadia a rejoint le suivi de Samuel.", "Nadia a rejoint ton suivi."],
    ["Samuel a validé : une série de plus sur squat goblet.", "Tu as validé : une série de plus sur squat goblet."],
    ["Semaine allégée validée par Samuel, à partir du lundi 21 déc. : une série de moins et des charges −10 %.", "Semaine allégée validée, à partir du lundi 21 déc. : une série de moins et des charges −10 %."],
    ["Séance en présentiel du samedi 19 décembre notée par Samuel : Séance A.", "Séance en présentiel du samedi 19 décembre notée par toi : Séance A."],
    ["Full body débutant prolongé de 4 semaines par Samuel, jusqu'au 9 févr.", "Full body débutant prolongé de 4 semaines, jusqu'au 9 févr."],
    ["Samuel a déplacé la séance B du mercredi 23 décembre au jeudi 24 décembre.", "Tu as déplacé la séance B du mercredi 23 décembre au jeudi 24 décembre."],
      ["Samuel a changé un réglage : dès maintenant, une douleur à partir de 6/10 (avant : 4/10) lui est transmise, même sans partage de ta forme, et ta séance s'adapte. Une douleur plus légère t'inquiète ? Écris à Samuel. Rien ne change pour ce que tu as déjà noté.",
      "Tu as changé un réglage : dès maintenant, une douleur à partir de 6/10 (avant : 4/10) t'est transmise, même sans partage de sa forme, et sa séance s'adapte. Rien ne change pour ce qui est déjà noté."],
    ["Samuel l'a noté : Nadia en a parlé à un professionnel de santé. Les séances reprennent.", "Tu l'as noté : Nadia en a parlé à un professionnel de santé. Les séances reprennent."],
    ["Feu vert médical de Nadia noté par Samuel : séances normales à partir de maintenant.", "Feu vert médical de Nadia noté par toi : séances normales à partir de maintenant."],
    ["Samuel a écrit ta journée type : 4 repas, 2 050 kcal. Elle est dans Nutrition.", "Tu as écrit sa journée type : 4 repas, 2 050 kcal."],
    ["Samuel a mis à jour ta journée type : 3 repas. Elle est dans Nutrition.", "Tu as mis à jour sa journée type : 3 repas."],
    ["Samuel a mis à jour ton suivi : tes séances se font maintenant en présentiel, avec Samuel.", "Tu as mis à jour son suivi : ses séances se font maintenant en présentiel, avec toi."],
  ]) assert.equal(say(from), to);
});

test("ce que l'élève a fait ou dit reste tel quel", () => {
  for (const t of ["Nadia a déplacé la séance B du mercredi 23 décembre au jeudi 24 décembre.", "Séance faite : Séance A, 42 min, 5 exercices, effort 6/10.", "Douleur au genou (5/10) signalée pendant la séance.",
    "Douleur à la poitrine signalée. Alerte transmise à Samuel.", "Nadia a arrêté son suivi."]) assert.equal(say(t), t);
  assert.equal(eventForCoach("Nouveau programme d'Anna : A (3 séances par semaine). Il commence le 9 nov.", "Anna", "Léo"), "Programme donné : A (3 séances par semaine). Il commence le 9 nov.");
  assert.equal(eventForCoach("Séance en présentiel notée par José : Séance A.", "José", "Léo"), "Séance en présentiel notée par toi : Séance A.");
  assert.equal(eventForCoach("Séance en présentiel notée par Joséphine : Séance A.", "José", "Léo"), "Séance en présentiel notée par Joséphine : Séance A.");
});

/** Un « tu » ou un « ton » qui viserait l'élève, chez le coach : après « Tu as… », il n'en reste aucun. */
const TO_STUDENT = /\b(?:ta|ton|tes) (?:prochaine|séances?|programme|objectif|fiche|forme|app|charges|journée type)\b|\bte (?:remet|passe)\b/;
test("aucune ligne de la démo, ni d'un réglage changé, ne parle à l'élève chez le coach", () => {
  const w = simulate({ now: Date.now() });
  /** @type {string[]} */
  const said = [];
  for (const m of w.messages) if (m.from === "app") { const c = w.clients.find(x => x.id === m.clientId); if (c) said.push(eventForCoach(E.coachEvent(c, m), "Léa", c.firstName || "")); }
  const f = { format: "distance", level: "essentiel", goal: "Remise en forme", days: [] }, seen = /** @type {any} */ (f);
  said.push(...[ficheText(seen, { ...seen, goal: "Courir 10 km", level: "expert" }, "Samuel"), thresholdText("Samuel", 4, 6, { shared: false, away: false }), thresholdText("Samuel", 4, 6, { shared: true, away: true }),
    pauseEventText("Samuel", "2027-01-04"), pauseEventText("Samuel", null), pauseDateText("Samuel", "2027-01-04"), resumeEventText("Samuel", { name: "Séance A", date: "2027-01-04" }, { soft: true })].map(say));
  assert.ok(said.length > 100);
  assert.deepEqual([...new Set(said.filter(t => TO_STUDENT.test(t) || /\b(?:Léa|Samuel) a\b|par (?:Léa|Samuel)\b/.test(t)))], []);
});
