// @ts-check
// RC1-16 : un « oui » du questionnaire santé dit au coach de quoi il s'agit. L'élève peut préciser en une ligne, son coach lit ses mots
// et la zone sur la carte et la fiche, « Écrire » passe d'abord, et la carte ne revient pas identique une semaine après.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { html, useState } from "../../src/lib/html.js";
import { store } from "../../src/lib/store.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { tsAt, addDays } from "../../src/lib/dates.js";
import { Screen } from "../../src/ui/screen.js";
import { HEALTH_IDS, HEALTH_ASK } from "../../src/domain/health.js";
import { HealthQuestions } from "../../src/views/student/health-questions.js";
import { joinWorld } from "../../src/views/student/onboarding.js";
import { draftFrom } from "../../src/views/student/join-draft.js";
import { HealthSection } from "../../src/views/coach/client-health.js";
import { gesturesOf, nameless, toldIn } from "../../src/views/coach/queue-logic.js";
import { rendu } from "../rendu.js";
import { closeReal, openReal } from "../lib/vrais-mondes.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const DAY = "2026-12-14", ID = "nadia";
const T = (/** @type {string} */ k, h = 9, m = 0) => tsAt(k, h, m, "Europe/Paris");
const sp = (/** @type {unknown} */ s) => String(s).replace(/[\u00a0\u202f]/g, " ");
const NO = Object.fromEntries(HEALTH_IDS.map(id => [id, false]));
before(openReal);
after(closeReal);

/** Un coach et son élève invitée, pas encore arrivée. @returns {World} */
function invited() {
  const w = /** @type {any} */ ({
    v: 1, ns: "demo", createdAt: 0, clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: ID },
    coach: { id: "coach", firstName: "Samuel", lastName: "Roy", brand: { color: "#123456" }, word: "élève", rules: E.normRules({ ...E.DEFAULT_RULES }) },
  });
  const x = E.addClient(w, { id: ID, firstName: "Nadia", lastName: "Test", level: "essentiel", format: "distance", timezone: "Europe/Paris", goal: "remise_en_forme" }, T(DAY, 8));
  return E.assignProgram(x, { templateId: "tpl-fullbody-debutant", clientIds: [ID], id: "prg" }, T(DAY, 8, 1));
}
/** Son arrivée, avec ces réponses. @param {any} answers @param {{ zones?: string[], words?: Record<string, string> }} [o] */
const arrive = (answers, o = {}) => joinWorld(invited(), { clientId: ID, firstName: "Nadia", answers: { ...NO, ...answers }, share: {}, ...o }, T(DAY, 8, 30));
/** Sa carte santé ce jour-là, ou undefined. @param {World} w @param {number} t */
const cardOf = (w, t) => E.queue(w, t).find(c => c.type === "securite" && c.ref.kind === "sante");
const say = (/** @type {World} */ w, /** @type {string} */ text, /** @type {number} */ t) => E.sendMessage(w, { clientId: ID, from: "eleve", kind: "texte", text }, t);

test("la carte du coach dit laquelle : ses mots d'abord, puis la zone ; « Écrire » en plein, « Vu avec Nadia » à côté", () => {
  const w = arrive({ os_articulations: true }, { zones: ["genou"], words: { os_articulations: "  vieille entorse,\nça tire dans les escaliers " } });
  const c = cardOf(w, T(DAY)), why = sp(c?.why);
  assert.equal(c?.title, "Nadia a répondu « oui » au questionnaire santé");
  assert.equal(sp(toldIn(why, "Nadia").told), "« vieille entorse, ça tire dans les escaliers »");
  assert.match(why, /Oui à : os ou articulation qui empire en bougeant \(genou\)\./);
  const g = gesturesOf(/** @type {any} */ (c), false);
  assert.deepEqual([g.main?.id, /** @type {any} */ (g.second)?.label, g.rest.map(a => a.id)], ["repondre", "Vu avec Nadia", ["ouvrir"]]);
  assert.match(sp(cardOf(arrive({ os_articulations: true }), T(DAY))?.why), /\(sans dire où\)/, "rien de choisi : le coach le sait");
  assert.match(sp(cardOf(arrive({ os_articulations: true }, { zones: ["nsp"] }), T(DAY))?.why), /\(sans savoir où\)/);
});

test("une semaine après son message, la carte n'est plus la même : la suite, ou l'absence de réponse", () => {
  const w0 = arrive({ os_articulations: true }, { zones: ["genou"] }), c0 = /** @type {any} */ (cardOf(w0, T(DAY)));
  const wrote = E.resolveCard(w0, c0.id, "repondre", T(DAY, 10), { text: "Salut Nadia, quel genou ?" }), D7 = addDays(DAY, 7);
  assert.equal(cardOf(wrote, T(addDays(DAY, 6))), undefined);
  const mute = /** @type {any} */ (cardOf(wrote, T(D7)));
  assert.equal(nameless(mute.title, "Nadia"), "Ne t'a pas encore répondu sur sa santé");
  assert.equal(gesturesOf(mute).main?.id, "repondre");
  const back = /** @type {any} */ (cardOf(say(wrote, "Le gauche !", T(DAY, 11)), T(D7)));
  assert.equal(nameless(back.title, "Nadia"), "Vous avez pu parler de sa santé ?");
  assert.match(sp(back.why), /^Message envoyé le 14 déc\. Oui à : .*\(genou\)/);
  assert.deepEqual([gesturesOf(back).main?.label, /** @type {any} */ (gesturesOf(back).second)?.id], ["Vu avec Nadia", "repondre"]);
  const done = E.resolveCard(wrote, back.id, "vu", T(D7));
  assert.equal(cardOf(done, T(addDays(DAY, 40))), undefined, "vu : elle ne revient plus");
});

test("une précision ajoutée après coup rouvre la carte tout de suite, même vue ou déjà écrite", () => {
  const w0 = arrive({ autre: true }), c0 = /** @type {any} */ (cardOf(w0, T(DAY)));
  const answer = (/** @type {World} */ w, /** @type {any} */ words, /** @type {number} */ t) => E.answerHealth(w, { clientId: ID, answers: { ...NO, autre: true }, words }, t);
  for (const how of ["repondre", "vu"]) {
    const w = E.resolveCard(w0, c0.id, how, T(DAY, 10), { text: "Laquelle ?" });
    assert.equal(cardOf(w, T(DAY, 11)), undefined, how);
    const more = answer(w, { autre: "opération du dos en mars" }, T(DAY, 12)), c = cardOf(more, T(DAY, 13));
    assert.equal(c?.title, "Nadia a répondu « oui » au questionnaire santé", how);
    assert.match(sp(c?.why), /Nadia précise : « opération du dos en mars »/, how);
    assert.equal(E.clientOf(more, ID)?.health.coachAck, undefined, "« Samuel a vu tes réponses » ne serait plus vrai");
  }
  // Rien de neuf (les mêmes réponses, ou une précision effacée) : ce que le coach a vu reste vu.
  const seen = E.resolveCard(answer(w0, { autre: "dos" }, T(DAY, 9)), c0.id, "vu", T(DAY, 10));
  for (const words of [{ autre: "dos" }, {}, undefined]) assert.ok(E.clientOf(answer(seen, words, T(DAY, 12)), ID)?.health.coachAck);
});

test("les mots suivent la réponse : un « non » les efface, l'espace solo les garde, l'inconnu est écarté", () => {
  const w = arrive({ autre: true, coeur_tension: true, malaise: "nsp" }, { words: { autre: "x".repeat(300), coeur_tension: "bêtabloquants", malaise: "hier", inconnue: "?" } });
  assert.deepEqual(Object.keys(E.clientOf(w, ID)?.health.words || {}), ["autre"]);
  assert.equal(E.clientOf(w, ID)?.health.words?.autre.length, 120);
  assert.equal(E.clientOf(E.answerHealth(w, { clientId: ID, answers: NO }, T(DAY, 12)), ID)?.health.words, undefined);
  assert.ok(E.clientOf(/** @type {World} */ (E.soloWorldFrom(w, ID, T(DAY, 12))), ID)?.health.words?.autre);
  assert.equal(E.clientOf(arrive({ autre: true }), ID)?.health.words, undefined, "rien d'écrit : rien d'enregistré");
  const raw = { clientId: ID, at: T(DAY), step: 2, name: "Nadia", answers: { ...NO, autre: true }, zones: [], share: {} };
  assert.deepEqual(draftFrom({ ...raw, words: { autre: "dos", malaise: "non" } }, ID, T(DAY, 10))?.words, { autre: "dos" }, "recharger ne les perd pas");
  assert.deepEqual(draftFrom(raw, ID, T(DAY, 10))?.words, {}, "un brouillon d'avant s'ouvre toujours");
});

/** Le questionnaire, tel que l'élève le remplit. @param {any} start @param {string|null} [coach] */
async function quiz(start, coach = "Samuel") {
  const w = invited(), me = /** @type {any} */ (E.clientOf(w, ID));
  await store.init(w);
  /** @type {any} */ let kept = {};
  function Host() {
    const [form, setForm] = useState({ ...start }), [words, setWords] = useState({});
    kept = words;
    return html`<${HealthQuestions} form=${form} onChange=${setForm} coach=${coach} zones=${[]} onZones=${() => {}} me=${me} words=${words} onWords=${setWords} />`;
  }
  const v = rendu(() => html`<${Screen}><${MemoryNav} start="/eleve"><${Host} /><//><//>`);
  return { v, words: () => kept };
}
const lines = (/** @type {any} */ v) => v.nodes((/** @type {any} */ n) => n.type === "input").map((/** @type {any} */ n) => sp(n.props["aria-label"]));

test("la ligne s'ouvre sous un « oui » qui en a besoin, facultative ; jamais sous « non », « je ne sais pas », ni sans coach", async () => {
  const all = Object.fromEntries(HEALTH_IDS.map(id => [id, true]));
  assert.deepEqual(lines((await quiz(all)).v), HEALTH_IDS.filter(id => HEALTH_ASK[id]).map(id => `${sp(HEALTH_ASK[id].ask)} Facultatif`));
  assert.deepEqual(lines((await quiz(NO)).v), []);
  assert.deepEqual(lines((await quiz(Object.fromEntries(HEALTH_IDS.map(id => [id, "nsp"])))).v), []);
  assert.deepEqual(lines((await quiz(all, null)).v), [], "en solo, personne ne les lirait");
});

test("un signe grave écrit là a sa conduite, sans alerter d'office ; un proche n'est pas un signe", async () => {
  const type = async (/** @type {string} */ t) => {
    const { v, words } = await quiz({ ...NO, autre: true });
    await v.act(() => v.nodes(n => n.type === "input")[0].props.onInput({ currentTarget: { value: t } }));
    return { text: sp(v.text()), words: words() };
  };
  const bad = await type("douleur dans la poitrine quand je cours");
  assert.match(bad.text, /D'abord, prends soin de toi/);
  assert.match(bad.text, /Appeler le 15/);
  assert.doesNotMatch(bad.text, /Prévenir Samuel/, "ses mots partent déjà avec le questionnaire");
  assert.equal(bad.words.autre, "douleur dans la poitrine quand je cours");
  for (const t of ["mon père a fait un infarctus", "opération du dos en mars"]) assert.doesNotMatch((await type(t)).text, /prends soin de toi|C'est de toi/, t);
});

test("la fiche du coach montre ses mots sous la question", async () => {
  const w = arrive({ autre: true, grossesse: true }, { words: { grossesse: "enceinte de 4 mois" } }), client = /** @type {any} */ (E.clientOf(w, ID));
  await store.init(w);
  const v = rendu(() => html`<${Screen}><${MemoryNav} start="/coach"><${HealthSection} w=${w} client=${client} now=${T(DAY, 12)} /><//><//>`);
  assert.match(sp(v.text()), /moins de 6 mois \? »\s*Nadia précise : « enceinte de 4 mois »/);
});
