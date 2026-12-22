// @ts-check
// Feu vert médical (ED-01) : un « oui » (ou un « je ne sais pas ») à l'avis du médecin, à la poitrine ou au malaise
// garde les séances douces (mode « légère » : marche et mobilité, sans charge) jusqu'au feu vert d'un médecin, déclaré
// par l'élève ou noté par le coach. Un nouveau « oui » après le feu vert le redemande ; les autres « oui » ne bloquent rien.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";
import { HEALTH_IDS, needsClearance, clearanceIds, healthAdvice, splitForm, formOf, formFlagged, CLEARANCE_WAIT, UNSURE } from "../../src/domain/health.js";

/** @typedef {import("../../src/lib/types.js").World} World */

const TZ = "Europe/Paris";
/** @param {string} day @param {number} h @param {number} [m] */
const T = (day, h, m = 0) => tsAt(day, h, m, TZ);
const MON = "2026-12-07";
/** @type {Record<string, boolean>} */
const NO = Object.fromEntries(HEALTH_IDS.map(id => [id, false]));

/** Alex, programme débutant le lundi, le mercredi et le vendredi. @param {{solo?: boolean}} [o] */
function world(o = {}) {
  const t = T("2026-11-30", 9);
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: t, coach: o.solo ? null : demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.addClient(w, { firstName: "Alex", level: "complet", timezone: TZ, id: "alex", templateId: "tpl-fullbody-debutant" }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  const p = E.programFor(w, "alex");
  assert.ok(p);
  return E.updateProgram(w, { program: { ...p, schedule: { mode: "fixe", days: [1, 3, 5] } } }, t);
}
/** @param {World} w @param {Record<string, boolean>} patch @param {string[]} [unsure] */
const answer = (w, patch, unsure) => E.answerHealth(w, { clientId: "alex", answers: { ...NO, ...patch }, ...(unsure ? { unsure } : {}) }, T("2026-12-01", 10));
/** @param {World} w */
const alex = w => /** @type {any} */ (w.clients.find(c => c.id === "alex"));

test("domaine : formulaire ↔ réponses, « je ne sais pas » compte comme un oui", () => {
  const form = { ...NO, douleur_poitrine: UNSURE, os_articulations: true };
  const { answers, unsure } = splitForm(form);
  assert.equal(answers.douleur_poitrine, true);
  assert.deepEqual(unsure, ["douleur_poitrine"]);
  assert.deepEqual(formOf({ answers, unsure }), form, "aller-retour exact");
  assert.equal(formFlagged({ ...NO, autre: UNSURE }), true);
  assert.equal(formFlagged(NO), false);
  assert.equal(splitForm({ avis_medecin: true }).answers.malaise, undefined, "question sans réponse : absente");
});

test("domaine : feu vert attendu seulement pour l'avis du médecin, la poitrine et le malaise", () => {
  for (const id of ["avis_medecin", "douleur_poitrine", "malaise"]) assert.equal(needsClearance({ answers: { ...NO, [id]: true } }), true, id);
  for (const id of ["os_articulations", "coeur_tension", "grossesse", "autre"]) assert.equal(needsClearance({ answers: { ...NO, [id]: true } }), false, id);
  const h = { answers: { ...NO, malaise: true, douleur_poitrine: true } };
  assert.deepEqual(clearanceIds(h), ["douleur_poitrine", "malaise"]);
  assert.equal(needsClearance({ ...h, cleared: { ids: ["malaise"] } }), true, "un feu vert partiel ne couvre pas tout");
  assert.equal(needsClearance({ ...h, cleared: { ids: ["douleur_poitrine", "malaise"] } }), false);
  assert.equal(needsClearance(null), false);
  assert.equal(needsClearance({ answers: /** @type {any} */ ("abîmé") }), false);
});

test("domaine : conseils sujet par sujet, avec ou sans coach", () => {
  const a = healthAdvice({ ...NO, malaise: true, coeur_tension: UNSURE }, "Léa");
  assert.equal(a.clearance, true);
  assert.deepEqual(a.yes, ["malaise ou perte de connaissance"]);
  assert.deepEqual(a.unsure, ["médicaments pour la tension ou le cœur"]);
  assert.match(a.lines.join(" "), /feu vert d'un médecin/);
  assert.match(a.lines.join(" "), /pharmacien/);
  assert.match(a.lines.join(" "), /dis-le à Léa/);
  const solo = healthAdvice({ ...NO, coeur_tension: UNSURE }, null);
  assert.doesNotMatch(solo.lines.join(" "), /dis-le à/);
  assert.equal(solo.clearance, false);
  assert.deepEqual(healthAdvice(NO, "Léa").lines, [], "tout « non » : rien à dire");
  for (const l of [...a.lines, ...solo.lines, CLEARANCE_WAIT]) {
    assert.doesNotMatch(l, /diagnost|traite|soign|guéri|thérap|prescri|ordonnance/i, l);
    assert.doesNotMatch(l, /\s{2}/, l);
    assert.doesNotMatch(l, / [?!:;]/, `espace insécable avant la ponctuation haute : ${l}`);
  }
});

test("« oui » à la poitrine : séance douce (légère), sans charge ni choix de mode, jusqu'au feu vert", () => {
  const w = answer(world(), { douleur_poitrine: true });
  assert.equal(needsClearance(alex(w).health), true);
  const plan = E.todayFor(w, "alex", T(MON, 17));
  assert.ok(plan);
  assert.equal(plan.kind, "seance");
  assert.equal(plan.mode, "legere");
  assert.equal(plan.modeWhy, CLEARANCE_WAIT);
  assert.equal(plan.clearance, true);
  assert.ok(plan.items.every(it => it.blockType === "mobilite"), "seulement de la mobilité");
  assert.ok(plan.blocks.some(b => b.type === "texte" && /Marche ou vélo/.test(b.text || "")));
  const forced = E.todayFor(w, "alex", T(MON, 17), { mode: "normale" });
  assert.equal(forced && forced.mode, "legere", "« normale » demandée : ignorée tant que le feu vert manque");
  // La séance commencée est enregistrée en « légère », même si l'appel demande « normale ».
  const n = E.startSession(w, { clientId: "alex", mode: "normale" }, T(MON, 17, 5));
  const log = (n.days.alex[MON].sessions || [])[0];
  assert.ok(log);
  assert.equal(log.mode, "legere");
});

test("feu vert déclaré par l'élève : séances normales, événement dans le fil, annulable par l'historique", () => {
  const w = answer(world(), { malaise: true });
  const n = E.clearHealth(w, { clientId: "alex", by: "eleve" }, T(MON, 9));
  assert.notEqual(n, w);
  const h = alex(n).health;
  assert.deepEqual(h.cleared && h.cleared.ids, ["malaise"]);
  assert.equal(h.cleared && h.cleared.by, "eleve");
  assert.equal(needsClearance(h), false);
  const plan = E.todayFor(n, "alex", T(MON, 17));
  assert.equal(plan && plan.mode, "normale");
  assert.equal(plan && plan.clearance, undefined);
  const ev = n.messages.filter(m => m.clientId === "alex" && m.kind === "evenement" && /feu vert/i.test(m.text));
  assert.equal(ev.length, 1);
  assert.match(ev[0].text, /^Alex a eu le feu vert d'un médecin/);
  // Deuxième déclaration : rien à couvrir, même monde.
  assert.equal(E.clearHealth(n, { clientId: "alex", by: "eleve" }, T(MON, 10)), n);
});

test("feu vert noté par le coach ; refusé sans coach (solo : l'élève le déclare seul, sans fil)", () => {
  const w = answer(world(), { avis_medecin: true });
  const n = E.clearHealth(w, { clientId: "alex", by: "coach" }, T(MON, 9));
  assert.equal(alex(n).health.cleared.by, "coach");
  assert.ok(n.messages.some(m => m.kind === "evenement" && /noté par/.test(m.text)));
  const s = answer(world({ solo: true }), { avis_medecin: true });
  assert.equal(E.clearHealth(s, { clientId: "alex", by: "coach" }, T(MON, 9)), s, "pas de coach : refusé");
  const s2 = E.clearHealth(s, { clientId: "alex", by: "eleve" }, T(MON, 9));
  assert.equal(needsClearance(alex(s2).health), false);
  assert.equal(s2.messages.length, s.messages.length, "solo : pas d'événement");
  assert.equal(E.clearHealth(w, { clientId: "alex", by: /** @type {any} */ ("autre") }, T(MON, 9)), w);
  assert.equal(E.clearHealth(answer(world(), { autre: true }), { clientId: "alex", by: "eleve" }, T(MON, 9)).clients[0].health.cleared, undefined, "rien à couvrir");
});

test("après le feu vert : mêmes réponses → il reste ; nouveau « oui » du feu vert → redemandé", () => {
  const w = E.clearHealth(answer(world(), { douleur_poitrine: true }), { clientId: "alex", by: "eleve" }, T(MON, 9));
  const same = answer(w, { douleur_poitrine: true, os_articulations: true });
  assert.equal(needsClearance(alex(same).health), false, "un « oui » hors feu vert ne le redemande pas");
  assert.ok(alex(same).health.cleared);
  const more = answer(w, { douleur_poitrine: true, malaise: true });
  assert.equal(needsClearance(alex(more).health), true, "nouveau « oui » au malaise : feu vert redemandé");
  // Le feu vert garde sa date (il couvre les signes graves signalés avant lui, NE-01) et ce qu'il couvre encore.
  const was = alex(w).health.cleared;
  assert.deepEqual(alex(more).health.cleared, { at: was.at, by: "eleve", ids: ["douleur_poitrine"] });
  const none = answer(w, {});
  assert.deepEqual(alex(none).health.cleared, { at: was.at, by: "eleve", ids: [] }, "plus aucun « oui » : la date reste, plus rien à couvrir");
  assert.equal(needsClearance(alex(none).health), false);
});

test("« je ne sais pas » : enregistré oui + marqué ; avis médical vu par le coach gardé sans nouveau « oui »", () => {
  const w = answer(world(), { coeur_tension: true }, ["coeur_tension", "grossesse"]);
  const h = alex(w).health;
  assert.deepEqual(h.unsure, ["coeur_tension"], "seulement les « oui »");
  assert.equal(h.flagged, true);
  const w0 = world();
  assert.equal(E.answerHealth(w0, { clientId: "alex", answers: NO, unsure: /** @type {any} */ ("x") }, T(MON, 9)), w0, "unsure abîmé : refusé");
  const acked = E.ackHealth(w, { clientId: "alex" }, T(MON, 9));
  assert.ok(alex(acked).health.coachAck);
  const again = answer(acked, { coeur_tension: true });
  assert.ok(alex(again).health.coachAck, "mêmes « oui » : le coach n'a pas à revoir");
  const grew = answer(acked, { coeur_tension: true, autre: true });
  assert.equal(alex(grew).health.coachAck, undefined, "nouveau « oui » : le coach revoit");
});

test("carte Sécurité du coach : sujets en clair, « ne sait pas », séances douces en attendant le feu vert", () => {
  const w = answer(world(), { douleur_poitrine: true, os_articulations: true }, ["os_articulations"]);
  const cards = E.queue(w, T(MON, 9));
  const c = cards.find(k => k.clientId === "alex" && k.type === "securite" && /questionnaire santé/.test(k.title));
  assert.ok(c, "carte santé");
  assert.match(c.why, /douleur ou gêne dans la poitrine à l'effort/);
  assert.match(c.why, /Ne sait pas pour : os ou articulation qui empire en bougeant\./);
  assert.match(c.title, /a répondu « oui » au questionnaire santé/, "au moins un vrai « oui »");
  // Seulement des « je ne sais pas » : jamais annoncés « oui » (titre, fiche), ni dans le message proposé.
  const only = answer(world(), { os_articulations: true }, ["os_articulations"]);
  const c3 = E.queue(only, T(MON, 9)).find(k => k.clientId === "alex" && k.type === "securite");
  assert.ok(c3);
  assert.match(c3.title, /a répondu « je ne sais pas » au questionnaire santé/);
  assert.doesNotMatch(c3.why, /Oui à/);
  assert.match(E.clientState(only, "alex", T(MON, 9)).sentence, /a répondu « je ne sais pas » au questionnaire santé/);
  assert.doesNotMatch(E.draftFor(only, c3, T(MON, 9)), /« oui »|avis d'un médecin|parles-en à ton médecin/, "ses séances ne sont pas bloquées : pas d'avis médical exigé");
  assert.match(E.draftFor(w, c, T(MON, 9)), /médecin/, "feu vert attendu : le message le demande");
  assert.match(c.why, /séances restent douces/);
  const cleared = E.clearHealth(w, { clientId: "alex", by: "coach" }, T(MON, 9));
  const c2 = E.queue(cleared, T(MON, 9)).find(k => k.clientId === "alex" && k.type === "securite" && /questionnaire santé/.test(k.title));
  assert.ok(c2, "toujours à confirmer (avis médical vu)");
  assert.doesNotMatch(c2.why, /séances restent douces/);
});

test("repos (malade) reste repos, même en attendant le feu vert", () => {
  let w = answer(world(), { malaise: true });
  w = E.setSick(w, { clientId: "alex", sick: true }, T(MON, 8));
  const plan = E.todayFor(w, "alex", T(MON, 17));
  assert.equal(plan && plan.mode, "repos");
});
