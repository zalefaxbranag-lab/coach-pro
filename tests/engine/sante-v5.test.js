// @ts-check
// Santé (vie d'élève, VE-01 à VE-05, VE-14, VE-15) : ménager sans jamais demander plus, plusieurs douleurs le même jour,
// la douleur avant le sommeil, une douleur forte sans nouvelles, la tête, la dictée, les phrases. Node:test, sans navigateur.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { addDays, tsAt } from "../../src/lib/dates.js";
import { EXERCISES, getExercise, isFeasible } from "../../src/domain/exercises.js";
import { effortOf, hasEffort, impactOf, noHarder } from "../../src/domain/effort.js";
import { TEMPLATES } from "../../src/domain/templates.js";
import { isCareZone, ZONE_IDS } from "../../src/domain/zones.js";
import { KIT_CHOICES } from "../../src/views/student/session-plan.js";
import { swapFor, missingGear } from "../../src/engine/swap.js";
import { agendaTexts } from "../../src/engine/decisions.js";
import { localDictee, painsToRate, healthRead, localAnswer, MALAISE_DO } from "../../src/ai/fallback.js";
import { readPains, splitText } from "../../src/ai/pains.js";
import { startRows, saidOf, rowsMissing, savedRows } from "../../src/views/student/pains-field.js";
import { followAnswer } from "../../src/views/student/today-follow.js";
import { lightWords, avoidZones, replaceChoices, buildSteps } from "../../src/views/student/session-plan.js";
import { readinessWords } from "../../src/views/student/today-parts.js";
import { applyActionsReport } from "../../src/views/student/dictation-apply.js";
import { adaptToEquipment, EQUIP_PRESETS } from "../../src/views/student/onboarding-solo.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Day} Day */

const TZ = "Europe/Paris", ID = "nadia";
/** @param {string} day @param {number} h @param {number} [m] */
const T = (day, h, m = 0) => tsAt(day, h, m, TZ);
/** Les zones qu'on peut ménager (toutes sauf la tête). */
const CARE = ZONE_IDS.filter(z => z !== "tete");
const MON = "2026-12-07", TUE = addDays(MON, 1), WED = addDays(MON, 2);

/** Nadia, programme sur trois jours fixes, avec Léa (ou seule). @param {{ templateId?:string, level?:string, solo?:boolean, rules?:any }} [o] */
function world({ templateId = "tpl-fullbody-debutant", level = "essentiel", solo = false, rules = {} } = {}) {
  const t = T("2026-11-30", 9);
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: t, coach: demoCoach(undefined, undefined, rules), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.addClient(w, { firstName: "Nadia", level, timezone: TZ, id: ID, sex: "F", templateId }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  const p = /** @type {any} */ (E.programFor(w, ID));
  w = E.updateProgram(w, { program: { ...p, schedule: { mode: "fixe", days: [1, 3, 5] } } }, t);
  // Une séance déjà faite la semaine d'avant : la suivante n'est plus la version découverte.
  let x = E.startSession(w, { clientId: ID, sessionId: p.sessions[p.sessions.length - 1].id }, T("2026-11-30", 18));
  const it = /** @type {any} */ (E.todayFor(x, ID, T("2026-11-30", 18, 1))).items[0];
  x = E.logSet(x, { clientId: ID, itemId: it.itemId, reps: 8 }, T("2026-11-30", 18, 5));
  w = E.finishSession(x, { clientId: ID }, T("2026-11-30", 18, 40));
  return solo ? /** @type {World} */ ({ ...w, coach: null }) : w;
}
/** @param {World} w @param {number} now @param {any} [o] */
const plan = (w, now, o) => /** @type {import("../../src/engine/session.js").TodayPlan} */ (E.todayFor(w, ID, now, o));
/** @param {World} w @param {string} day */
const forme = (w, day) => /** @type {any} */ ((E.daysOf(w, ID)[day] || {}).readiness);
/** Zones chargées par ce qui reste à faire. @param {import("../../src/engine/session.js").TodayPlan} p */
const loads = p => new Set(p.items.filter(i => i.done < i.sets.length).flatMap(i => i.zones));
/** @param {World} w */
const events = w => w.messages.filter(m => m.clientId === ID && m.from === "app" && m.ref && m.ref.type === "alerte").map(m => ({ id: /** @type {any} */ (m.ref).id, text: m.text || "" }));

/* ═════════════ VE-02, VE-03, VE-15 : le balayage ═════════════ */

test("les 187 exercices ont tous leur exigence et leurs chocs ; une marche vaut moins qu'une course", () => {
  assert.equal(EXERCISES.length, 187);
  for (const e of EXERCISES) {
    assert.ok(hasEffort(e.id), `${e.id} : exigence inconnue`);
    assert.ok(effortOf(e.id) >= 1 && effortOf(e.id) <= 5 && impactOf(e.id) >= 0 && impactOf(e.id) <= 2, e.id);
  }
  for (const [soft, hard] of [["marche", "marche-rapide"], ["marche-rapide", "course"], ["course", "sprint"], ["burpees-sans-saut", "burpees"], ["jacks-sans-saut", "jumping-jacks"], ["pompes-murales", "pompes"]]) {
    assert.ok(noHarder(soft, hard), `${soft} ≤ ${hard}`);
    assert.ok(!noHarder(hard, soft), `${hard} > ${soft}`);
  }
  assert.ok(noHarder("velo", "marche"), "du vélo peut remplacer une marche");
  assert.equal(effortOf("jamais-vu"), 5, "exercice inconnu : exigeant, par prudence");
  // Ce qu'un saut ou une course sollicite vraiment.
  for (const id of ["course-fractionnee", "sprint", "burpees", "jumping-jacks", "corde-a-sauter"]) for (const z of ["genou", "cheville", "mollet", "pied"]) assert.ok(/** @type {any} */ (getExercise(id)).zones.includes(z), `${id} sollicite ${z}`);
  assert.ok(/** @type {any} */ (getExercise("rameur")).zones.includes("genou"));
});

/**
 * Toutes les séances des modèles × zones × matériel × façons de ménager. Rend les défauts d'un remplacement ou d'un exercice
 * gardé, et le nombre de séances vues. S'arrête à `budget` ms (le reste est tiré au même pas : tout l'espace est couvert).
 * @param {number} budget
 */
function sweep(budget) {
  /** @type {{ client:any, program:any, session:any, kit:string[]|null, zone:string, how:string }[]} */
  const cases = [];
  const kits = [null, ...KIT_CHOICES.map(k => k.kit)];
  for (const t of TEMPLATES) {
    const w = world({ templateId: t.id, level: t.level && t.level !== "tous" ? t.level : "complet" });
    const client = E.clientOf(w, ID), program = E.programFor(w, ID);
    for (const session of /** @type {any} */ (program).sessions) for (const kit of kits) for (const zone of CARE) for (const how of ["douleur", "gêne", "zone", "légère", "sans nouvelles"]) {
      if (how === "zone" && !isCareZone(zone)) continue; // bras, main : on y a mal, on ne les choisit pas comme « zone à ménager »
      cases.push({ client, program, session, kit, zone, how });
    }
    cases.push(...kits.flatMap(kit => /** @type {any} */ (program).sessions.map((/** @type {any} */ session) => ({ client, program, session, kit, zone: "", how: "rien" }))));
  }
  const now = T(WED, 9), rules = demoCoach().rules;
  /** @type {string[]} */
  const bad = [];
  let seen = 0, subs = 0;
  const step = 7919; // premier : un pas qui visite chaque cas une fois, dans un ordre mêlé
  const end = performance.now() + budget;
  for (let i = 0; i < cases.length && performance.now() < end; i++) {
    const c = cases[(i * step) % cases.length];
    const pain = c.how === "douleur" || c.how === "légère" ? { zone: c.zone, score: 7 } : c.how === "gêne" ? { zone: c.zone, score: 2 } : null;
    /** @type {Record<string, any>} */
    const days = {};
    if (c.how === "sans nouvelles") days[MON] = { date: MON, sessions: [], readiness: { at: T(MON, 8), sleep: 3, energy: 3, pain: { zone: c.zone, score: 9 } } };
    else days[WED] = { date: WED, sessions: [], readiness: { at: T(WED, 8), sleep: c.how === "légère" ? 1 : 3, energy: c.how === "légère" ? 1 : 3, pain } };
    const client = { ...c.client, ...(c.kit ? { equipment: c.kit } : {}), health: { ...(c.client.health || {}), date: "2026-11-30", answers: {}, zones: c.how === "zone" ? [{ zone: c.zone, since: "2026-11-30" }] : [] } };
    if (!c.kit) delete client.equipment;
    const p = E.todayPlan(client, c.program, days, rules, now, { sessionId: c.session.id, coachName: "Léa" });
    seen++;
    const where = `${c.program.name} / ${c.session.name} / ${c.how} ${c.zone} / ${c.kit ? c.kit.join("+") : "matériel non dit"}`;
    const spare = ["douleur", "zone", "légère", "sans nouvelles"].includes(c.how) ? c.zone : "";
    const ids = p.items.map(it => it.exerciseId);
    if (new Set(ids).size !== ids.length && new Set(c.session.blocks.flatMap((/** @type {any} */ b) => (b.items || []).map((/** @type {any} */ x) => x.exerciseId))).size === c.session.blocks.flatMap((/** @type {any} */ b) => b.items || []).length) bad.push(`doublon : ${where}`);
    for (const it of p.items) {
      const id = /** @type {string} */ (it.exerciseId);
      if (spare && it.zones.includes(spare)) bad.push(`charge la zone : ${it.name} — ${where}`);
      if (c.kit && !isFeasible(id, c.kit)) bad.push(`infaisable : ${it.name} — ${where}`);
      if (it.sub) {
        subs++;
        if (!noHarder(id, it.sub.from)) bad.push(`plus dur ou plus de chocs : ${it.sub.fromName} → ${it.name} — ${where}`);
        if (spare && impactOf(id) > 0) bad.push(`saute : ${it.sub.fromName} → ${it.name} — ${where}`);
      }
    }
    for (const r of p.removed) if (!/^Retiré/.test(r.why) || /undefined|null/.test(r.why)) bad.push(`retiré sans raison : ${r.why} — ${where}`);
    // Ce que dit le mode est ce qui est fait : « remplacés », « retirés », ou les deux.
    const cut = p.removed.some(r => /sollicite/.test(r.why)), said = (p.modeWhy.match(/ sont (remplacés ou retirés|remplacés|retirés)/) || [])[1];
    if (said && cut !== /retirés/.test(said)) bad.push(`« ${said} » mais retiré : ${cut} — ${where}`);
    for (const b of p.blocks) if (["superset", "circuit"].includes(b.type) && b.items.length === 1) bad.push(`${b.type} d'un seul exercice : ${b.items[0].name} — ${where}`);
    // Jamais une séance presque vide sans le dire.
    const work = p.items.filter(it => it.blockType !== "mobilite" && /** @type {any} */ (getExercise(it.exerciseId)).region !== "mobilite").length;
    const wanted = c.session.blocks.filter((/** @type {any} */ b) => b.type !== "mobilite").flatMap((/** @type {any} */ b) => b.items || []).filter((/** @type {any} */ x) => { const e = getExercise(x.exerciseId); return !!e && e.region !== "mobilite"; }).length;
    if (p.mode !== "legere" && !p.express && wanted && work <= wanted / 2 && !p.thin) bad.push(`réduite sans le dire (${work}/${wanted}) : ${where}`);
  }
  return { bad, seen, subs, total: cases.length };
}

test("tous les modèles × zones × matériels : rien de plus dur, rien qui saute, rien sur la zone, rien d'infaisable", () => {
  const { bad, seen, subs, total } = sweep(6000);
  assert.deepEqual(bad.slice(0, 8), [], `${bad.length} défauts sur ${seen} séances`);
  assert.ok(seen >= Math.min(total, 1500), `${seen} séances vues sur ${total}`);
  assert.ok(subs > seen, `${subs} remplacements vus`); // le balayage ménage vraiment quelque chose
});

test("VE-02 : une marche devient du vélo ou de la mobilité, des burpees ne deviennent pas des sauts, jamais un exercice exigeant", () => {
  const item = (/** @type {string} */ id, /** @type {string[]} */ alternatives = []) => /** @type {any} */ ({ id: "i", exerciseId: id, name: id, sets: 2, alternatives });
  const swap = (/** @type {string} */ id, /** @type {string} */ zone, /** @type {any} */ o = {}, /** @type {string[]} */ alts = []) => swapFor(item(id, alts), "douleur", { avoid: [zone], ...o });
  assert.equal(swap("marche", "pied", {}, ["marche-rapide", "course", "velo"])?.ex.id, "velo");
  assert.equal(swap("marche-rapide", "cheville", { kit: ["tapis", "chaise", "box", "baton"] })?.ex.region, "mobilite", "sans vélo : de la mobilité");
  for (const zone of ["bas_dos", "poignet", "epaule"]) assert.equal(impactOf(swap("burpees", zone, {}, ["jumping-jacks", "burpees-sans-saut"])?.ex.id), 0, zone);
  // L'alternative du coach passe d'abord, sauf si elle est plus dure ou charge la zone. Celle que la bibliothèque met d'office est prise aussi, mais n'est pas la sienne (RC1-08).
  const his = swap("squat", "bas_dos", {}, ["abduction-machine", "presse-cuisses"]), given = swap("squat", "bas_dos", {}, ["presse-cuisses"]);
  assert.deepEqual([his?.ex.id, !!his?.byCoach, given?.ex.id, !!given?.byCoach], ["abduction-machine", true, "presse-cuisses", false]);
  assert.equal(swapFor(item("presse-cuisses", ["squat-une-jambe", "hip-thrust"]), "zone", { avoid: ["genou"] })?.ex.id, "hip-thrust");
  for (const e of EXERCISES) for (const zone of e.zones) {
    const s = swap(e.id, zone);
    if (s) { assert.ok(noHarder(s.ex.id, e.id), `${e.id} → ${s.ex.id}`); assert.ok(!s.ex.zones.includes(zone), `${e.id} → ${s.ex.id} (${zone})`); assert.ok(s.byCoach || (effortOf(s.ex.id) < 5 && impactOf(s.ex.id) === 0), `${e.id} → ${s.ex.id}`); }
  }
});

test("VE-02, à l'accueil solo et à l'invitation : adapter un programme au matériel ne le rend jamais plus dur", () => {
  let n = 0;
  for (const t of TEMPLATES) for (const have of Object.values(EQUIP_PRESETS)) {
    for (const s of adaptToEquipment(/** @type {any} */ (t), have).swaps) { n++; assert.ok(noHarder(s.to, s.from), `${t.name} : ${s.fromName} → ${s.toName}`); }
  }
  assert.ok(n > 50, `${n} remplacements`);
});

test("VE-03, assistant : « par quoi remplacer ? » ne propose rien sur une zone à épargner", () => {
  const ctx = { coachFirstName: "Léa", avoid: ["genou"], plan: { items: [{ name: "Presse à cuisses", exerciseId: "presse-cuisses", alternatives: ["squat-goblet", "hip-thrust"] }] } };
  const near = localAnswer("par quoi remplacer la presse à cuisses ?", ctx).reply;
  assert.match(near, /Léa a prévu : hip thrust\./);
  assert.match(localAnswer("je peux remplacer la presse à cuisses par des fentes ?", ctx).reply, /sollicite ton genou, à ménager en ce moment/);
});

test("VE-03 : à choix égal, le remplaçant laisse aussi tranquille une gêne sous le seuil", () => {
  let w = world({ templateId: "tpl-haut-bas", level: "complet" });
  w = E.updateClient(w, { clientId: ID, equipment: ["halteres", "tapis", "chaise", "box", "baton"] }, T(MON, 7));
  w = E.saveReadiness(w, { clientId: ID, sleep: 3, energy: 3, pain: { zone: "bas_dos", score: 3 } }, T(MON, 8));
  const p = plan(w, T(MON, 9), { sessionId: /** @type {any} */ (E.programFor(w, ID)).sessions[0].id });
  assert.equal(p.mode, "normale");
  const rowing = p.items.find(it => it.sub && it.sub.from === "rowing-barre");
  assert.ok(rowing, "le rowing barre demande une barre");
  assert.ok(!rowing.zones.includes("bas_dos") || !["rowing-poitrine-appuyee", "rowing-elastique"].some(id => isFeasible(id, ["halteres", "tapis", "chaise", "box", "baton"])), `${rowing.name} : pas de choix aussi bon sans le dos`);
});

test("VE-15 : sans matériel, « Haut / Bas » ne garde ni machine ni haltères ; ce qui part le dit, et la durée suit", () => {
  let w = world({ templateId: "tpl-haut-bas", level: "complet" });
  const sessions = /** @type {any} */ (E.programFor(w, ID)).sessions;
  const full = plan(w, T(MON, 9), { sessionId: sessions[2].id }).minutes || 0;
  const kit = /** @type {any} */ (KIT_CHOICES.find(k => k.id === "rien")).kit;
  w = E.updateClient(w, { clientId: ID, equipment: kit }, T(MON, 7));
  const p = plan(w, T(MON, 9), { sessionId: sessions[2].id });
  assert.ok(p.items.every(it => isFeasible(/** @type {string} */ (it.exerciseId), kit)), p.items.map(i => i.name).join(", "));
  const gone = p.removed.find(r => r.name === "Curl marteau");
  assert.equal(gone && gone.why, "Retiré : Curl marteau demande des haltères, et tu n'en as pas noté.");
  assert.ok((p.minutes || 0) < full, `${p.minutes} min < ${full} min`);
  // Le superset dont le curl est parti devient un exercice seul ; l'étape garde sa clé (l'écran ne saute pas en pleine séance).
  const lone = p.blocks.find(b => b.alone);
  assert.ok(lone && lone.type === "series" && lone.items.length === 1 && lone.items[0].blockType === "series", JSON.stringify(p.blocks.map(b => b.type)));
  assert.ok(buildSteps(p).some(x => x.key === `b:${lone.id}` && x.kind === "series"));
  assert.equal(missingGear("developpe-couche", ["banc"]), "une barre et un rack");
  assert.equal(missingGear("curl-marteau", kit), "des haltères");
  // Sans matériel et une épaule à ménager : il reste presque rien, la séance le dit.
  const z = plan(E.addZone(w, { clientId: ID, zone: "epaule" }, T(MON, 7)), T(MON, 9), { sessionId: sessions[0].id });
  assert.ok(z.thin && z.thin.left <= z.thin.of / 2, JSON.stringify(z.thin));
  assert.match(/** @type {any} */ (z.thin).why, /^Avec ton matériel, et pour te ménager, /);
});

/* ═════════════ VE-04 : plusieurs douleurs le même jour ═════════════ */

test("VE-04 : la plus forte décide, toutes les zones sont ménagées, rien ne s'efface", () => {
  let w = world();
  w = E.saveReadiness(w, { clientId: ID, sleep: 3, energy: 3, pain: { zone: "genou", score: 6 } }, T(MON, 8));
  assert.deepEqual(forme(w, MON).pain, { zone: "genou", score: 6 });
  assert.equal(forme(w, MON).pains, undefined, "une seule : pas de liste");
  w = E.saveReadiness(w, { clientId: ID, sleep: 3, energy: 3, pain: { zone: "epaule", score: 7 } }, T(MON, 8, 5));
  assert.deepEqual(forme(w, MON).pains, [{ zone: "epaule", score: 7 }, { zone: "genou", score: 6 }], "la plus forte d'abord");
  assert.deepEqual(forme(w, MON).pain, { zone: "epaule", score: 7 });
  const p = plan(w, T(MON, 9));
  assert.equal(p.mode, "prudente");
  assert.match(p.modeWhy, /^Douleurs à l'épaule \(7\/10\) et au genou \(6\/10\) : séance prudente\./);
  assert.ok(!loads(p).has("genou") && !loads(p).has("epaule"), [...loads(p)].join());
  assert.deepEqual(avoidZones(/** @type {any} */ (E.clientOf(w, ID)), p).sort(), ["epaule", "genou"]);
  // « Aucune » sans zone, une nuit notée seule : rien ne s'efface.
  for (const pain of [null, undefined]) assert.equal(E.painListOf(forme(E.saveReadiness(w, { clientId: ID, sleep: 2, energy: 2, pain }, T(MON, 9)), MON)).length, 2);
  // Baisser ou retirer : seulement celle qu'on dit.
  const less = E.reportPain(w, { clientId: ID, zone: "epaule", score: 0 }, T(MON, 10));
  assert.deepEqual(E.painListOf(forme(less, MON)), [{ zone: "genou", score: 6 }]);
  assert.deepEqual(forme(less, MON).noPain, ["epaule"]);
  assert.equal(E.painSaid(forme(less, MON), "epaule"), 0);
  assert.equal(E.painSaid(forme(less, MON), "coude"), null, "le coude : rien de dit");
  // Un jour noté avant ce champ se lit sans erreur.
  assert.deepEqual(E.painListOf(/** @type {any} */ ({ at: 1, pain: { zone: "genou", score: 3 } })), [{ zone: "genou", score: 3 }]);
  assert.deepEqual(E.painListOf(null), []);
});

test("VE-04 : un arrêt pour douleur forte ne se lève pas parce qu'on a noté autre chose", () => {
  for (const solo of [false, true]) {
    let w = world({ solo });
    w = E.saveReadiness(w, { clientId: ID, sleep: 3, energy: 3, pain: { zone: "genou", score: 9, note: "ça a craqué" } }, T(MON, 8));
    assert.equal(E.canStartSession(w, ID, T(MON, 8, 1)).ok, false);
    w = E.saveReadiness(w, { clientId: ID, sleep: 3, energy: 3, pain: { zone: "epaule", score: 3 } }, T(MON, 8, 5));
    w = E.reportPain(w, { clientId: ID, zone: "coude", score: 2 }, T(MON, 8, 6));
    w = E.saveReadiness(w, { clientId: ID, sleep: 1, energy: 1, pain: null }, T(MON, 8, 7));
    assert.equal(E.canStartSession(w, ID, T(MON, 9)).ok, false, "genou 9/10 : toujours pas de séance");
    assert.equal(plan(w, T(MON, 9)).agenda.today.painStop, true);
    assert.equal(plan(w, T(MON, 9), { mode: "normale" }).mode, "repos", "« normale quand même » n'y change rien");
    assert.equal(forme(w, MON).pain.note, "ça a craqué", "ses mots restent");
    // Un geste sur CETTE douleur la baisse.
    assert.equal(E.canStartSession(E.reportPain(w, { clientId: ID, zone: "genou", score: 3, note: "ça va mieux" }, T(MON, 12)), ID, T(MON, 12, 1)).ok, true);
  }
  // Une blessure décrite passe avant une note plus haute sans signe.
  const r = E.withPains(/** @type {any} */ ({ at: 1 }), [{ zone: "epaule", score: 7 }, { zone: "genou", score: 5, note: "ça a craqué" }], {}, MON);
  assert.equal(/** @type {any} */ (r.pain).zone, "genou");
});

test("VE-04 : le coach reçoit chaque douleur à son seuil ou au-dessus, une fois, et sa baisse le même jour", () => {
  let w = world();
  w = E.saveReadiness(w, { clientId: ID, sleep: 3, energy: 3, pains: [{ zone: "genou", score: 6 }, { zone: "epaule", score: 5 }, { zone: "coude", score: 2 }] }, T(MON, 8));
  assert.deepEqual(events(w).map(e => e.id), [`pain_${MON}_genou`, `pain_${MON}_epaule`], "le coude à 2/10 reste sous le seuil");
  assert.equal(events(w)[0].text, "Douleur au genou (6/10) signalée. La séance du jour sera adaptée.");
  // La même forme validée deux fois ne le redit pas.
  const again = E.saveReadiness(w, { clientId: ID, sleep: 2, energy: 3, pains: [{ zone: "genou", score: 6 }, { zone: "epaule", score: 5 }] }, T(MON, 8, 1));
  assert.equal(events(again).length, 2);
  const worse = E.saveReadiness(w, { clientId: ID, sleep: 2, energy: 3, pains: [{ zone: "genou", score: 7 }] }, T(MON, 9));
  assert.equal(events(worse).length, 3);
  const gone = E.reportPain(w, { clientId: ID, zone: "genou", score: 0 }, T(MON, 11));
  const lastText = (/** @type {World} */ x) => x.messages[x.messages.length - 1].text || "";
  assert.equal(lastText(gone), "Nadia n'a plus mal au genou (6/10 plus tôt aujourd'hui).");
  assert.equal(events(gone).length, 2, "une bonne nouvelle n'est pas une alerte");
  assert.match(lastText(E.reportPain(w, { clientId: ID, zone: "genou", score: 2 }, T(MON, 11))), /^Douleur au genou : 2\/10 maintenant \(6\/10 plus tôt aujourd'hui\)\.$/);
  // Rien à adapter aujourd'hui (jour de repos) : l'événement ne promet rien.
  assert.equal(lastText(E.saveReadiness(world(), { clientId: ID, sleep: 3, energy: 3, pain: { zone: "genou", score: 6 } }, T(TUE, 8))), "Douleur au genou (6/10) signalée.");
  // Seule, la même adaptation, sans fil à lire.
  assert.equal(E.painListOf(forme(E.saveReadiness(world({ solo: true }), { clientId: ID, sleep: 3, energy: 3, pains: [{ zone: "genou", score: 6 }, { zone: "epaule", score: 5 }] }, T(MON, 8)), MON)).length, 2);
});

test("VE-04, en séance : genou puis épaule, ce qui vient ménage les deux ; une séance légère reste légère", () => {
  let w = world();
  w = E.startSession(w, { clientId: ID }, T(MON, 18));
  w = E.reportPain(w, { clientId: ID, zone: "genou", score: 6 }, T(MON, 18, 5));
  w = E.reportPain(w, { clientId: ID, zone: "epaule", score: 5 }, T(MON, 18, 15));
  let p = plan(w, T(MON, 18, 16));
  assert.equal(p.mode, "prudente");
  assert.ok(!loads(p).has("genou") && !loads(p).has("epaule"), p.items.map(i => i.name).join(", "));
  // Une série notée sur un remplaçant ne fait pas revenir l'exercice d'origine.
  const it = p.items[0];
  w = E.logSet(w, { clientId: ID, itemId: it.itemId, exerciseId: it.exerciseId, reps: 8 }, T(MON, 18, 20));
  assert.equal(plan(w, T(MON, 18, 21)).items[0].exerciseId, it.exerciseId);
  // Feu vert attendu : la séance est légère, et une douleur en route ne la change pas en séance prudente complète.
  let l = E.reportAlert(world(), { clientId: ID, kind: "malaise" }, T("2026-12-04", 18));
  l = E.startSession(l, { clientId: ID }, T(MON, 18));
  assert.equal(plan(l, T(MON, 18, 1)).mode, "legere");
  l = E.reportPain(l, { clientId: ID, zone: "genou", score: 6 }, T(MON, 18, 5));
  p = plan(l, T(MON, 18, 6));
  assert.equal(p.mode, "legere");
  assert.match(p.modeWhy, /feu vert d'un médecin.* La marche, seulement si ton genou le permet\.$/, "la vraie raison, pas « comme tu l'as choisi »");
  assert.ok(!loads(p).has("genou"));
});

/* ═════════════ VE-05 : la douleur avant le sommeil et l'énergie ═════════════ */

test("VE-05 : nuit difficile et genou 7/10 → séance légère qui ménage le genou, sans « normale quand même »", () => {
  let w = world();
  w = E.saveReadiness(w, { clientId: ID, sleep: 1, energy: 1, pain: { zone: "genou", score: 7 } }, T(MON, 8));
  const p = plan(w, T(MON, 9));
  assert.equal(p.mode, "legere");
  assert.match(p.modeWhy, /^Douleur au genou \(7\/10\), nuit difficile et peu d'énergie : séance légère/);
  assert.doesNotMatch(p.modeWhy, /quand même/);
  assert.equal(p.firm, true);
  assert.ok(!loads(p).has("genou"));
  const o = plan(w, T(MON, 9), { mode: "normale" });
  assert.equal(o.mode, "prudente", "choisie quand même : elle devient prudente");
  assert.ok(!loads(o).has("genou"));
  // Une gêne de 2/10 : la séance légère la ménage aussi, et la normale reste possible.
  const small = E.saveReadiness(world(), { clientId: ID, sleep: 1, energy: 1, pain: { zone: "genou", score: 2 } }, T(MON, 8));
  assert.match(plan(small, T(MON, 9)).modeWhy, /\(marche, mobilité\), la marche seulement si ton genou le permet\. Tu peux faire la séance normale quand même\.$/);
  assert.ok(!loads(plan(small, T(MON, 9))).has("genou"));
  assert.equal(plan(small, T(MON, 9), { mode: "normale" }).mode, "normale");
  // Une cheville : pas de marche.
  const ankle = plan(E.saveReadiness(world(), { clientId: ID, sleep: 1, energy: 1, pain: { zone: "cheville", score: 6 } }, T(MON, 8)), T(MON, 9));
  assert.equal(ankle.light, "vélo, mobilité");
  assert.equal(lightWords(ankle), "Vélo et mobilité");
  assert.match(ankle.blocks[ankle.blocks.length - 1].text || "", /Pas de marche aujourd'hui/);
  assert.equal(E.planWords({ ...ankle, items: [] }), "vélo et mobilité");
});

/* ═════════════ VE-01 : une douleur forte ou un signe grave sans nouvelles ═════════════ */

test("VE-01 : genou 9/10 lundi, rien depuis : la zone reste ménagée d'office jusqu'à une réponse sur elle", () => {
  let w = E.saveReadiness(world(), { clientId: ID, sleep: 3, energy: 3, pain: { zone: "genou", score: 9 } }, T(MON, 8));
  const asks = (/** @type {World} */ x, /** @type {string} */ d) => E.strongPending(E.daysOf(x, ID), d).map(p => p.zone);
  assert.deepEqual(asks(w, WED), ["genou"]);
  const p = plan(w, T(WED, 9));
  assert.equal(p.mode, "prudente");
  assert.match(p.modeWhy, /^Tu avais très mal au genou lundi \(9\/10\) : en attendant de tes nouvelles, séance prudente/);
  assert.ok(!loads(p).has("genou"));
  assert.equal(plan(w, T(WED, 9), { mode: "normale" }).mode, "prudente");
  assert.deepEqual((p.ask || []).map(a => a.zone), ["genou"]);
  // Une nuit notée seule, « aucune » sans zone, une autre douleur : pas une réponse.
  for (const x of [
    E.saveReadiness(w, { clientId: ID, sleep: 3, energy: 3 }, T(TUE, 8)),
    E.saveReadiness(w, { clientId: ID, sleep: 3, energy: 3, pain: null }, T(TUE, 8)),
    E.reportPain(w, { clientId: ID, zone: "epaule", score: 4 }, T(TUE, 8)),
  ]) assert.deepEqual(asks(x, WED), ["genou"], JSON.stringify(forme(x, TUE)));
  // Commencer sans répondre reste possible : prudente, genou ménagé.
  const s = E.startSession(w, { clientId: ID }, T(WED, 18));
  assert.equal(plan(s, T(WED, 18, 1)).mode, "prudente");
  assert.ok(!loads(plan(s, T(WED, 18, 1))).has("genou"));
  // Une réponse sur elle suffit : « aucune douleur », ou une note.
  for (const score of [0, 2]) {
    const y = E.reportPain(w, { clientId: ID, zone: "genou", score }, T(WED, 8));
    assert.deepEqual(asks(y, WED), []);
    // Des nouvelles ne disent pas que le genou a été vu : la séance ne redevient normale qu'après (ELV-08, effort-v7.test.js).
    assert.equal(plan(y, T(WED, 9)).mode, "prudente");
    assert.equal(plan(E.answerExam(y, { clientId: ID, zone: "genou", answer: "oui" }, T(WED, 8, 5)), T(WED, 9)).mode, "normale");
    assert.deepEqual(asks(y, addDays(WED, 2)), []);
  }
  assert.equal(E.canStartSession(E.reportPain(w, { clientId: ID, zone: "genou", score: 9 }, T(WED, 8)), ID, T(WED, 9)).ok, false, "« Pareil » : pas de séance");
  assert.deepEqual(asks(w, addDays(MON, E.STRONG_DAYS)), ["genou"]);
  assert.deepEqual(asks(w, addDays(MON, E.STRONG_DAYS + 1)), [], "au-delà de quatre semaines, la question se tait");
});

test("VE-01 : deux douleurs fortes, chacune sa question ; un malaise de vendredi se demande aussi", () => {
  let w = E.saveReadiness(world(), { clientId: ID, sleep: 3, energy: 3, pains: [{ zone: "genou", score: 8 }, { zone: "epaule", score: 9 }] }, T(MON, 8));
  let p = plan(w, T(WED, 9));
  assert.deepEqual((p.ask || []).map(a => a.zone), ["epaule", "genou"]);
  w = E.reportPain(w, { clientId: ID, zone: "epaule", score: 0 }, T(WED, 9));
  p = plan(w, T(WED, 9, 1));
  assert.deepEqual((p.ask || []).map(a => a.zone), ["genou"], "répondre pour l'épaule ne répond pas pour le genou");
  assert.equal(forme(w, WED).pain, undefined, "pas « aucune douleur »");
  assert.equal(readinessWords({ ...forme(w, WED), sleep: 3, energy: 3 }), "Bien dormi · énergie haute", "jamais « pas de douleur » tant que le genou attend");
  // Un signe grave.
  const FRI = "2026-12-04";
  const a = E.reportAlert(world(), { clientId: ID, kind: "malaise" }, T(FRI, 18));
  const seen = (/** @type {World} */ x, /** @type {string} */ d) => E.alertToFollow(E.clientOf(x, ID), E.daysOf(x, ID), d);
  assert.equal(seen(a, FRI), null, "le jour même : l'écran d'arrêt, pas une question");
  assert.equal(/** @type {any} */ (seen(a, MON)).kind, "malaise");
  const ok = E.answerAlert(a, { clientId: ID, answer: "oui" }, T(MON, 8));
  assert.equal(seen(ok, MON), null);
  assert.equal(seen(ok, WED), null);
  assert.equal(plan(ok, T(MON, 9)).clearance, true, "le feu vert d'un médecin reste demandé");
  const no = E.answerAlert(a, { clientId: ID, answer: "non" }, T(MON, 8));
  assert.equal(plan(no, T(MON, 9)).kind, "repos");
  assert.match(no.messages[no.messages.length - 1].text || "", /^Nadia ne va pas encore bien depuis son signalement \(malaise\)/);
  assert.ok(E.recoveryToFollow(E.daysOf(no, ID), TUE), "« Tu vas mieux ? » prend la suite");
  assert.equal(seen(E.reportAlert(world(), { clientId: ID, kind: "idees_noires" }, T(FRI, 18)), MON), null, "jamais pour les idées noires");
  const calm = world();
  assert.equal(E.answerAlert(calm, { clientId: ID, answer: "oui" }, T(MON, 8)), calm, "rien à répondre : le même monde");
  assert.equal(E.answerAlert(a, { clientId: ID, answer: "peut-être" }, T(MON, 8)), a);
});

/* ═════════════ VE-14 : la tête, la dictée, les phrases ═════════════ */

test("VE-14 : la tête a sa propre conduite, jamais « t'appuyer dessus », « froid » ni « zone peu sollicitée »", () => {
  const all = (/** @type {string} */ z) => { const a = E.painAdvice(z); return [a.do, a.watch, a.told("aujourd'hui"), ...a.steps].join(" "); };
  assert.doesNotMatch(all("tete"), /appuyer dessus|froid|glace|la zone|surélève/i);
  assert.match(all("tete"), /appelle le 15/);
  for (const z of ["epaule", "coude", "poignet", "nuque", "haut_dos", "bas_dos", "abdos"]) assert.doesNotMatch(all(z), /appuyer dessus/, z);
  assert.match(all("genou"), /t'appuyer dessus/);
  for (const z of ZONE_IDS) assert.doesNotMatch(all(z), /\b(?:traiter|soigner|guérir|rééducation|diagnostic|thérapie|patient|ordonnance|prescription)\b/i, z);
  // Ce que la carte redit au coach est ce que l'app a dit : pas de « froid » ni « ne porte plus » pour une tête.
  const card = E.queue(E.saveReadiness(world(), { clientId: ID, sleep: 3, energy: 3, pain: { zone: "tete", score: 9 } }, T(MON, 8)), T(MON, 9)).find(c => c.type === "securite");
  assert.match(JSON.stringify(card), /L'app lui a dit : repos au calme ; le 15 si/);
  assert.doesNotMatch(JSON.stringify(card), /froid|porte plus/);
  const head = (/** @type {number} */ score) => plan(E.saveReadiness(world(), { clientId: ID, sleep: 3, energy: 3, pain: { zone: "tete", score } }, T(MON, 8)), T(MON, 9));
  assert.equal(head(2).mode, "normale");
  assert.equal(head(4).mode, "prudente");
  assert.equal(head(6).mode, "legere");
  assert.equal(head(9).mode, "repos");
  for (const s of [2, 4, 6, 9]) assert.doesNotMatch(head(s).modeWhy, /sollicit/, `${s}/10`);
  // Sans nouvelles d'un très gros mal de tête : prudente, et la question.
  const old = plan(E.saveReadiness(world(), { clientId: ID, sleep: 3, energy: 3, pain: { zone: "tete", score: 9 } }, T(MON, 8)), T(WED, 9));
  assert.equal(old.mode, "prudente");
  assert.doesNotMatch(old.modeWhy, /sollicit/);
});

test("VE-14 : la dictée lit toutes les zones d'une phrase, et ne perd rien en silence", () => {
  const ctx = /** @type {any} */ ({ zones: ZONE_IDS, coachFirstName: "Léa", level: "essentiel" });
  /** @param {string} t */
  const read = t => {
    const r = localDictee(t, ctx);
    const noted = r.actions.filter(a => a.type === "forme" && /** @type {any} */ (a).pain).map(a => `${/** @type {any} */ (a).pain.zone} ${/** @type {any} */ (a).pain.score}`);
    const ask = painsToRate(t, ctx.zones).map(p => p.zone).filter(z => !noted.some(n => n.startsWith(`${z} `)));
    return [...noted, ...ask.map(z => `${z} ?`)].join(", ");
  };
  /** @type {[string, string][]} */
  const table = [
    ["j'ai mal au genou et au dos 6 sur 10", "genou 6, bas_dos 6"],
    ["mal au genou 7/10 et à l'épaule 3/10", "genou 7, epaule 3"],
    ["j'ai mal au genou et au dos", "genou ?, bas_dos ?"],
    ["mal au genou droit, à l'épaule gauche et au dos 5/10", "genou 5, epaule 5, bas_dos 5"],
    ["mal au genou 7/10 et au dos", "genou 7, bas_dos ?"],
    ["mon genou me fait mal, 8 sur 10", "genou 8"],
    ["genou 9 sur 10 ça a craqué", "genou 9"],
    ["mal aux deux genoux 5/10", "genou 5"],
    ["j'ai le dos bloqué", "bas_dos ?"],
    ["je me suis tordu la cheville", "cheville ?"],
    ["mal au bras et au coude 4/10", "coude 4"],
    ["mal au genou en descendant les escaliers 6/10", "genou 6"],
    ["j'avais mal au genou hier mais plus maintenant", ""],
    ["j'ai plus mal au genou", ""],
    ["je n'ai plus du tout mal au dos", "bas_dos 0"],
    ["je ne me suis pas fait mal au genou", ""],
    // « Plus » dans l'autre sens : davantage.
    ["j'ai encore plus mal au genou 8 sur 10", "genou 8"],
    ["j'ai plus mal au genou qu'hier, 7/10", "genou 7"],
    ["mon genou me fait de plus en plus mal", "genou ?"],
    ["j'ai plus mal au dos que mercredi", "bas_dos ?"],
    ["genou encore douloureux 4/10", "genou 4"],
    ["pas de douleur au dos", "bas_dos 0"],
    ["mon genou ne me fait plus mal", "genou 0"],
    ["séance dos 8/10", ""],
    ["mollets 3/10 à 20 kg", ""],
    ["gainage dos plat 3x30s", ""],
  ];
  for (const [t, want] of table) assert.equal(read(t), want, t);
  const craque = /** @type {any} */ (localDictee("genou 9 sur 10 ça a craqué", ctx).actions[0]).pain;
  assert.match(craque.note, /ça a craqué/, "le signe de blessure reste avec la douleur");
  assert.deepEqual(localDictee("j'ai mal au genou et au dos 6 sur 10", ctx).rejected, [], "rien de « pas compris »");
  assert.equal(readPains(splitText("rien de special")).length, 0);
});

test("dicter seulement sa nuit ne note jamais « aucune douleur »", () => {
  const night = /** @type {any} */ ([{ type: "forme", sleep: 1 }]);
  const dicte = (/** @type {World} */ x, /** @type {number} */ now) => applyActionsReport(x, { clientId: ID, text: "j'ai mal dormi" }, night, now).world;
  const start = world();
  let w = dicte(start, T(MON, 9));
  assert.equal(forme(w, MON).sleep, 1);
  assert.equal("pain" in forme(w, MON), false, JSON.stringify(forme(w, MON)));
  assert.doesNotMatch(readinessWords(forme(w, MON)), /douleur/);
  assert.equal(E.painAnswered(forme(w, MON)), false);
  assert.equal(rowsMissing(startRows(plan(w, T(MON, 10)), null, false), null), "Une douleur aujourd'hui ?", "la forme du jour pose encore la question");
  // La douleur d'hier reste demandée, celle d'aujourd'hui reste notée.
  w = dicte(E.saveReadiness(start, { clientId: ID, sleep: 3, energy: 3, pain: { zone: "genou", score: 6 } }, T(MON, 8)), T(TUE, 9));
  assert.deepEqual(E.painsToFollow(E.daysOf(w, ID), TUE).map(p => p.zone), ["genou"]);
  assert.equal(E.painSaid(forme(w, TUE), "genou"), null);
  w = dicte(E.saveReadiness(start, { clientId: ID, sleep: 3, energy: 3, pains: [{ zone: "genou", score: 6 }, { zone: "epaule", score: 3 }] }, T(MON, 8)), T(MON, 9));
  assert.deepEqual(E.painListOf(forme(w, MON)).map(p => p.zone), ["genou", "epaule"]);
  // « Aucune », dite pour de bon : gardée quand la nuit se dicte après.
  w = dicte(E.saveReadiness(start, { clientId: ID, sleep: 3, energy: 3, pain: null }, T(MON, 8)), T(MON, 9));
  assert.equal(forme(w, MON).pain, null);
});

test("VE-14 : une seule lecture des mots d'alerte pour la dictée, le fil et l'assistant", () => {
  for (const t of ["j'ai la tête qui tourne", "j'ai des vertiges", "squat 3x8, j'ai la nausée"]) {
    assert.deepEqual(healthRead(t), { kind: "alerte", malaise: true }, t);
    assert.ok(localAnswer(t, {}).reply.startsWith(MALAISE_DO), t);
  }
  assert.equal(localDictee("squat 3 x 8 à 20 kg, j'ai la tête qui tourne", /** @type {any} */ ({ zones: ["tete"], coachFirstName: "Léa" })).actions.length, 1, "le reste de la dictée se note");
});

test("VE-14 : phrases abîmées, à leur source", () => {
  const ev = (/** @type {any} */ x) => agendaTexts(/** @type {any} */ ({ name: "Séance B", date: "2027-01-25", ...x }));
  assert.equal(ev({ kind: "seance_decalee", toDate: "2027-02-03" }).why, "Pas faite lundi : la séance B passe au 3 févr.");
  assert.equal(ev({ kind: "seance_decalee", toDate: "2027-02-03" }).title, "Séance B décalée au 3 févr.");
  assert.equal(ev({ kind: "seance_decalee", toDate: "2027-01-27" }).why, "Pas faite lundi : la séance B passe à mercredi.");
  assert.doesNotMatch(ev({ kind: "seance_express", toDate: "2027-02-03" }).why, /\.\./);
  assert.equal(E.deEx("Extension thoracique"), "d'Extension thoracique");
  assert.equal(E.deEx("Hip thrust"), "de Hip thrust");
  assert.equal(E.deNom("Alex"), "d'Alex");
  // Semaine allégée : dite une fois.
  let w = world({ templateId: "tpl-haut-bas", level: "complet" });
  w = { ...w, decisions: [...w.decisions, /** @type {any} */ ({ id: "d1", clientId: ID, at: T(MON, 6), family: "strategie", kind: "semaine_allegee", title: "Semaine allégée", why: "", rule: "", status: "approuvee", data: { week: MON } })] };
  const p = plan(w, T(MON, 9));
  assert.equal(p.deload, true);
  for (const it of p.items) assert.ok((it.target.why.match(/Semaine allégée/g) || []).length <= 1, it.target.why);
});

/* ═════════════ La forme du jour à l'écran : une ligne par zone ═════════════ */

test("forme du jour : une ligne par douleur ; « Aucune » n'efface pas ce qui est noté sans geste sur chaque zone", () => {
  let w = E.saveReadiness(world(), { clientId: ID, sleep: 3, energy: 3, pain: { zone: "genou", score: 9 } }, T(MON, 8));
  w = E.reportPain(w, { clientId: ID, zone: "epaule", score: 3 }, T(WED, 8));
  const p = plan(w, T(WED, 9));
  const rows = startRows(p, null, false);
  assert.deepEqual(rows.map(r => [r.zone, r.from, r.score]), [["genou", "avant", null], ["epaule", "jour", 3]]);
  assert.equal(rowsMissing(rows, true), "Et ton genou, aujourd'hui ?");
  const done = rows.map(r => (r.zone === "genou" ? { ...r, score: 2 } : r));
  assert.equal(rowsMissing(done, true), "");
  assert.equal(rowsMissing([...done, { zone: null, from: "ici", score: null, note: "" }], true), "Où as-tu mal ?");
  assert.deepEqual(saidOf(done, true), [{ zone: "genou", score: 2 }, { zone: "epaule", score: 3 }]);
  assert.deepEqual(saidOf([...done, { zone: "coude", from: "ici", score: 4, note: "" }], false).map(x => x.zone), ["genou", "epaule"], "« Aucune » n'écarte que l'ébauche");
  assert.deepEqual(savedRows(done, true).map(r => [r.zone, r.from, r.was]), [["genou", "jour", 2], ["epaule", "jour", 3]]);
  // Le suivi du lendemain lit zone par zone.
  assert.equal(followAnswer({ zone: "genou", score: 9 }, forme(w, WED)), null);
  assert.deepEqual(followAnswer({ zone: "genou", score: 9 }, forme(E.reportPain(w, { clientId: ID, zone: "genou", score: 0 }, T(WED, 9)), WED)), { trend: "partie", score: 0 });
  // « Remplacer » à la main, avec une zone à épargner : pas d'idée plus dure.
  const item = /** @type {any} */ (plan(w, T(WED, 9)).items.find(i => i.blockType !== "mobilite"));
  const from = item.sub ? item.sub.from : item.exerciseId;
  for (const e of replaceChoices(item, /** @type {any} */ (E.clientOf(w, ID)), p, "machine").others) assert.ok(noHarder(e.id, from), `${from} → ${e.id}`);
});
