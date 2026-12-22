// @ts-check
// Douleur forte (8/10 ou plus, ou blessure décrite dans la note) : la séance s'arrête sans remplacement, le coach est
// prévenu quel que soit son seuil, la journée passe en repos. Douleur moindre : seul ce qui vient est adapté.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";
import { isCareZone, ZONES, CARE_ZONES } from "../../src/domain/zones.js";

/** Séances d'un jour. @param {any} d @returns {any[]} */
const logsOf = d => (d && Array.isArray(d.sessions) ? d.sessions : []);

/** @typedef {import("../../src/lib/types.js").World} World */

const TZ = "Europe/Paris";
/** @param {string} day @param {number} h @param {number} [m] */
const T = (day, h, m = 0) => tsAt(day, h, m, TZ);
const MON = "2026-12-07";

/** Alex, programme débutant le lundi, le mercredi et le vendredi. @param {any} [rules] */
function world(rules = {}) {
  const t = T("2026-11-30", 9);
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: t, coach: demoCoach(undefined, undefined, rules), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.addClient(w, { firstName: "Alex", level: "complet", timezone: TZ, id: "alex", templateId: "tpl-fullbody-debutant" }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  const p = E.programFor(w, "alex");
  assert.ok(p);
  return E.updateProgram(w, { program: { ...p, schedule: { mode: "fixe", days: [1, 3, 5] } } }, t);
}

/** Séance du lundi commencée à 18 h, les deux premiers exercices notés en entier. @param {World} w */
function started(w) {
  let n = E.startSession(w, { clientId: "alex" }, T(MON, 18));
  const plan = E.todayFor(n, "alex", T(MON, 18, 1));
  assert.ok(plan && plan.log);
  let k = 0;
  for (const it of plan.items.slice(0, 2)) {
    for (const s of it.sets) {
      /** @type {any} */
      const a = { clientId: "alex", itemId: it.itemId, feel: "correct" };
      if (it.unit === "sec") a.sec = s.sec || 30; else if (it.unit === "m") a.m = s.m || 200; else a.reps = 12;
      if (s.kg) a.kg = s.kg; else if (it.target.kind === "calibrage") a.kg = 10;
      n = E.logSet(n, a, T(MON, 18, 2) + 30000 * k++);
    }
  }
  return n;
}

test("isSeverePain : 8/10, membre qui ne porte plus, blessure aiguë décrite, négations", () => {
  assert.equal(E.SEVERE_PAIN, 8);
  assert.equal(E.isSeverePain(8, ""), true);
  assert.equal(E.isSeverePain(10, undefined), true);
  assert.equal(E.isSeverePain(7, ""), false);
  assert.equal(E.isSeverePain(0, "je ne peux plus poser le pied"), false, "pas de douleur : rien");
  assert.equal(E.isSeverePain(3, "je ne peux plus poser le pied"), true);
  assert.equal(E.isSeverePain(3, "Impossible de plier le genou"), true);
  assert.equal(E.isSeverePain(2, "je ne peux plus poser le pied"), false, "sous 3 : gêne légère");
  assert.equal(E.isSeverePain(5, "ça a craqué et ça gonfle"), true);
  assert.equal(E.isSeverePain(5, "Ça GONFLE depuis la série"), true, "majuscules et accents");
  assert.equal(E.isSeverePain(6, "le genou est bloqué"), true);
  assert.equal(E.isSeverePain(4, "ça gonfle"), false, "blessure décrite : à partir de 5");
  assert.equal(E.isSeverePain(5, "ça ne gonfle pas"), false, "négation");
  assert.equal(E.isSeverePain(5, "sans gonflement, juste une gêne"), false, "négation « sans »");
  assert.equal(E.isSeverePain(6, "pas bloqué, ça tire juste"), false, "négation avant");
  assert.equal(E.isSeverePain(6, "ça tire dans le genou à la descente"), false);
});

test("isSeverePain : plus de force, plus de sensation (dès 3), fourmis, articulation qui lâche ou sortie (dès 5) ; les mêmes mots sans danger", () => {
  for (const [s, n] of /** @type {[number, string][]} */ ([[3, "plus de force dans la jambe"], [3, "j'ai perdu de la force"], [4, "je ne sens plus mon pied"], [3, "c'est insensible"], [3, "main paralysée"], [4, "mon genou ne me porte plus"], [3, "mon bras ne bouge plus"], [3, "perte de sensibilité"],
    [5, "des fourmis dans la jambe"], [5, "engourdie jusqu'au pied"], [5, "je me suis tordu la cheville"], [5, "je me suis foulé la cheville"], [5, "mon genou se dérobe"], [5, "il me lâche dans l'escalier"], [5, "elle est sortie de sa place"], [6, "ça me plie en deux"], [5, "il a doublé de volume"], [5, "je crois que c'est cassé"]])) assert.equal(E.isSeverePain(s, n), true, `${s} · ${n}`);
  for (const [s, n] of /** @type {[number, string][]} */ ([[7, "ça tire à chaque foulée"], [7, "je ne sens plus la douleur"], [6, "la douleur ne me lâche plus"], [6, "ça me lâche pas"], [6, "j'ai dormi de travers"], [6, "pas insensible"], [6, "j'ai pas perdu de force"], [6, "sans fourmis"], [4, "des fourmis"], [7, "je suis sortie marcher"],
    [6, "je porte plus lourd qu'avant"], [6, "je sens plus le côté droit que le gauche"], [6, "je me suis cassé la gueule dans la rue"], [2, "je sens plus mon pied"], [6, "ça me bloque pas"]])) assert.equal(E.isSeverePain(s, n), false, `${s} · ${n}`);
});

test("douleur forte en séance : séance arrêtée, aucun remplacement, coach prévenu, journée en repos", () => {
  const w0 = started(world());
  const plan0 = E.todayFor(w0, "alex", T(MON, 18, 10));
  assert.ok(plan0 && plan0.log);
  const cur = plan0.items[2];
  const w = E.reportPain(w0, { clientId: "alex", zone: "genou", score: 9, note: "ça a craqué", at: cur.itemId }, T(MON, 18, 11));
  const log = logsOf(E.daysOf(w, "alex")[MON]).find(l => l.id === plan0.log?.id);
  assert.ok(log);
  assert.equal(log.status, "abandonnee");
  assert.equal(/** @type {any} */ (log).stopReason, "douleur");
  assert.deepEqual(/** @type {any} */ (log).subs || [], [], "aucun exercice remplacé");
  // Le coach : un événement dans le fil et la carte Sécurité « douleur forte ».
  const ev = w.messages.filter(m => m.clientId === "alex" && m.from === "app").pop();
  assert.ok(ev && /Douleur forte au genou \(9\/10\) signalée pendant la séance\. Séance arrêtée : douleur forte, aucun exercice remplacé\./.test(ev.text || ""), ev && ev.text);
  const card = E.queue(w, T(MON, 18, 12)).find(c => c.type === "securite" && c.clientId === "alex" && c.ref && c.ref.kind === "douleur");
  assert.ok(card);
  assert.match(card.title, /douleur forte au genou \(9\/10\)/);
  assert.match(card.why, /séance arrêtée, aucun exercice remplacé/);
  // L'élève : repos aujourd'hui, avec la conduite à tenir ; aucune séance ne peut recommencer.
  const ag = E.agendaFor(w, "alex", T(MON, 18, 12));
  assert.ok(ag);
  assert.equal(ag.today.kind, "repos");
  assert.equal(ag.today.painStop, true);
  assert.match(ag.today.why, /^Douleur forte au genou \(9\/10\) : pas de séance aujourd'hui\. Mets la zone au repos/);
  const check = E.canStartSession(w, "alex", T(MON, 18, 13));
  assert.equal(check.ok, false);
  assert.match(check.why, /Douleur forte aujourd'hui : pas de séance/);
  // Le lendemain, la journée redevient normale (la douleur forte vaut pour le jour où elle est notée).
  const tue = E.agendaFor(w, "alex", T("2026-12-08", 9));
  assert.ok(tue && !tue.today.painStop);
});

test("douleur forte sous le seuil du coach (blessure décrite) : quand même transmise", () => {
  const w0 = started(world({ painThreshold: 7 }));
  const w = E.reportPain(w0, { clientId: "alex", zone: "cheville", score: 5, note: "Je ne peux plus poser le pied, ça gonfle" }, T(MON, 18, 11));
  const log = logsOf(E.daysOf(w, "alex")[MON]).find(l => l.status !== "en_cours");
  assert.ok(log && /** @type {any} */ (log).stopReason === "douleur");
  assert.ok(E.queue(w, T(MON, 18, 12)).some(c => c.type === "securite" && c.ref && c.ref.kind === "douleur"), "sous le seuil, mais blessure : la carte part");
  // Même douleur à 5/10 sans signe de blessure, seuil 7 : rien chez le coach, séance qui continue.
  const calm = E.reportPain(w0, { clientId: "alex", zone: "cheville", score: 5, note: "ça tire un peu" }, T(MON, 18, 11));
  assert.ok(!E.queue(calm, T(MON, 18, 12)).some(c => c.type === "securite" && c.ref && c.ref.kind === "douleur"));
  assert.ok(E.sessionInProgress(calm, "alex", T(MON, 18, 12)), "la séance continue");
});

test("douleur forte notée dans la forme du jour : pas de séance aujourd'hui", () => {
  const w = E.saveReadiness(world(), { clientId: "alex", sleep: 2, energy: 2, pain: { zone: "bas_dos", score: 8, note: "Ça m'a bloqué en me levant" } }, T(MON, 8));
  const plan = E.todayFor(w, "alex", T(MON, 8, 1));
  assert.ok(plan);
  assert.equal(plan.agenda.today.painStop, true);
  assert.equal(plan.kind, "repos");
  assert.equal(E.canStartSession(w, "alex", T(MON, 8, 2)).ok, false);
  const card = E.queue(w, T(MON, 8, 2)).find(c => c.type === "securite" && c.ref && c.ref.kind === "douleur");
  assert.ok(card);
  assert.match(card.why, /pas de séance aujourd'hui/);
  // Corrigée (mauvais chiffre) : la séance revient.
  const fixed = E.saveReadiness(w, { clientId: "alex", sleep: 2, energy: 2, pain: { zone: "bas_dos", score: 3, note: "Une petite gêne" } }, T(MON, 8, 5));
  const after = E.todayFor(fixed, "alex", T(MON, 8, 6));
  assert.ok(after && !after.agenda.today.painStop && after.kind === "seance");
});

test("douleur au-dessus du seuil : seuls les exercices à venir sont remplacés, jamais ceux déjà faits", () => {
  const w0 = started(world());
  const plan0 = E.todayFor(w0, "alex", T(MON, 18, 10));
  assert.ok(plan0 && plan0.log);
  const done = new Set(plan0.items.slice(0, 2).map(i => i.itemId));
  const w = E.reportPain(w0, { clientId: "alex", zone: "genou", score: 6, at: plan0.items[2].itemId }, T(MON, 18, 11));
  const log = logsOf(E.daysOf(w, "alex")[MON]).find(l => l.id === plan0.log?.id);
  assert.ok(log && log.status === "en_cours");
  for (const s of /** @type {any[]} */ (/** @type {any} */ (log).subs || [])) assert.ok(!done.has(s.itemId), `exercice déjà fait réécrit : ${s.itemId}`);
  // Les exercices faits gardent leurs séries, et le plan les montre tels qu'ils ont été faits.
  const plan = E.todayFor(w, "alex", T(MON, 18, 12));
  assert.ok(plan);
  for (const it of plan.items.filter(i => done.has(i.itemId))) {
    const before = plan0.items.find(i => i.itemId === it.itemId);
    assert.ok(before);
    assert.equal(it.exerciseId, before.exerciseId, "exercice fait : inchangé");
    assert.equal(it.done, before.done, "séries faites : inchangées");
  }
  // Sans `at` : après le dernier exercice noté.
  const w2 = E.reportPain(w0, { clientId: "alex", zone: "genou", score: 6 }, T(MON, 18, 11));
  const log2 = logsOf(E.daysOf(w2, "alex")[MON]).find(l => l.id === plan0.log?.id);
  for (const s of /** @type {any[]} */ (/** @type {any} */ (log2).subs || [])) assert.ok(!done.has(s.itemId));
});

test("zones : la tête se note comme douleur, jamais comme zone à ménager", () => {
  assert.ok(ZONES.some(z => z.id === "tete"));
  assert.ok(!CARE_ZONES.some(z => z.id === "tete"));
  assert.equal(isCareZone("tete"), false);
  assert.equal(isCareZone("genou"), true);
  const w = world();
  assert.equal(E.addZone(w, { clientId: "alex", zone: "tete" }, T(MON, 9)), w, "addZone refuse la tête");
  const p = E.reportPain(w, { clientId: "alex", zone: "tete", score: 3 }, T(MON, 9));
  assert.equal(E.painOf(/** @type {any} */ (E.daysOf(p, "alex")[MON]).readiness)?.zone, "tete");
  assert.equal(E.zoneAu("tete"), "à la tête");
});
