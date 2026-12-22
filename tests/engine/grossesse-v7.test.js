// @ts-check
// Grossesse, accouchement récent, « autre raison » (ELV-06) : séances douces tant que la personne n'a pas dit en avoir parlé, puis
// adaptées (ni saut, ni plat ventre, ni abdos forcés, ni effort soutenu). Le coach le sait, le comprend, et garde la main ; une grossesse
// dite en privé reste privée. Plus jamais « en douceur » au-dessus d'une séance entière.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";
import { EXERCISES, getExercise } from "../../src/domain/exercises.js";
import { impactOf } from "../../src/domain/effort.js";
import { howTo } from "../../src/domain/howto.js";
import { pregnancyBar, pregnancyFit, PREGNANCY_RULE, PREGNANCY_WITHOUT } from "../../src/domain/pregnancy.js";
import { HEALTH_IDS, talkPending } from "../../src/domain/health.js";
import { TEMPLATES } from "../../src/domain/templates.js";
import { CARE_ZONES } from "../../src/domain/zones.js";
import { html } from "../../src/lib/html.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { Screen } from "../../src/ui/screen.js";
import { buildSoloWorld, equipmentOf, recommendTemplates } from "../../src/views/student/onboarding-solo.js";
import { joinWorld, soloWait } from "../../src/views/student/onboarding.js";
import { createInvite } from "../../src/views/coach/invite-data.js";
import { CareCard, careCheck, backSaid } from "../../src/views/coach/client-care.js";
import { backWords, backShort, leadLine, waitSaid } from "../../src/views/student/talk-words.js";
import { sessionEyebrow, sessionNotes, replaceChoices } from "../../src/views/student/session-plan.js";
import { planOn, versionOf } from "../../src/views/student/first-offer.js";
import { rendu } from "../rendu.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/engine/session.js").TodayPlan} TodayPlan */

const TZ = "Europe/Paris", T0 = tsAt("2026-12-21", 9, 0, TZ), H = 3600000, T1 = T0 + H, DAY = 24 * H;
const NON = Object.fromEntries(HEALTH_IDS.map(id => [id, false])), OUI = { ...NON, grossesse: true };
const PLACES = /** @type {const} */ (["salle", "halteres", "corps"]);
/** @param {string} id */
const template = id => /** @type {any} */ (TEMPLATES.find(t => t.id === id));

/** Nina, invitée par Léa, qui a rejoint : le même chemin que l'app. @param {{ t?: string, place?: string, level?: string, zone?: string, answers?: any }} [o] @returns {World} */
function nina({ t = "tpl-perte-poids-circuit", place = "corps", level = "complet", zone = "", answers = OUI } = {}) {
  const blank = /** @type {any} */ ({ v: 1, ns: "test", createdAt: T0, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } });
  const w = createInvite(blank, /** @type {any} */ ({ firstName: "Nina", lastName: "", goal: template(t).goal, level, format: "distance", formula: "mensuel", price: 50, sessions: 10, templateId: t, nutrition: "aucune", welcome: null, place }), "nina", T0);
  return joinWorld(w, /** @type {any} */ ({ clientId: "nina", firstName: "Nina", answers: zone ? { ...answers, os_articulations: true } : answers, zones: zone ? [zone] : [], share: {} }), T0);
}
/** @param {World} w */
const C = w => /** @type {any} */ (E.clientOf(w, "nina"));
/** @param {World} w @param {number} [now] @param {any} [o] */
const plan = (w, now = T1, o = {}) => /** @type {TodayPlan} */ (E.todayFor(w, "nina", now, o));
/** @param {World} w */
const sessions = w => /** @type {any} */ (E.programFor(w, "nina")).sessions;
/** @param {World} w @param {string} [by] */
const talked = (w, by) => E.talkHealth(w, { clientId: "nina", ...(by ? { by } : {}) }, T0 + 60000);
/** Espaces insécables lus comme des espaces. @param {string} s */
const sp = s => s.replace(/[\u00a0\u202f]/g, " ");
/** @param {TodayPlan} p */
const barred = p => p.items.filter(it => pregnancyBar(it.exerciseId)).map(it => it.name);

test("ce qu'une grossesse écarte : tout saut, et ce que les fiches font faire sur le ventre", () => {
  for (const e of EXERCISES) {
    if (impactOf(e.id) > 0) assert.equal(pregnancyBar(e.id), "saut", e.name);
    // La fiche de l'exercice le dit elle-même : « Allonge-toi sur le ventre ».
    const how = JSON.stringify(howTo(e.id) || "");
    if (/allonge-toi sur le ventre|à plat ventre/i.test(how)) assert.ok(pregnancyBar(e.id), `${e.name} : ${how.slice(0, 120)}`);
  }
  for (const id of ["superman", "ytw", "leg-curl", "pompes"]) assert.equal(pregnancyBar(id), "ventre", id);
  for (const id of ["gainage-planche", "crunch", "releve-jambes"]) assert.equal(pregnancyBar(id), "abdos", id);
  for (const id of ["marche", "marche-rapide", "velo", "bird-dog", "squat-pdc", "chat-vache", "respiration", "step-up"]) assert.equal(pregnancyBar(id), null, id);
  assert.equal(pregnancyBar(undefined), null);
});

test("avant d'en avoir parlé : marche et mobilité, quel que soit le jour ou la séance choisie ; dit au bon titre", () => {
  const w = nina();
  for (const p of [plan(w), ...sessions(w).map((/** @type {any} */ s) => plan(w, T1, { sessionId: s.id }))]) {
    assert.equal(p.mode, "legere");
    assert.equal(p.minutes, 30);
    assert.deepEqual(barred(p), []);
    assert.ok(p.items.every(it => it.blockType === "mobilite" && !it.sets.some(s => s.kg)), JSON.stringify(p.items.map(i => i.name)));
    assert.ok(Array.isArray(p.talk) ? p.talk.length : p.talk, "la raison est dite");
  }
  assert.equal(sessionEyebrow(plan(w), { first: true, chosen: false, fallback: "Aujourd'hui" }), "Ta première séance, en douceur");
  assert.match(sp(waitSaid(w, C(w))), /^En attendant d'en avoir parlé à ta sage-femme ou à ton médecin, tes séances restent douces : .* Ton programme prend le relais ensuite\.$/);
  // Pas de « séance normale quand même », et la séance commencée reste douce.
  const run = E.startSession(w, { clientId: "nina", mode: "normale" }, T1);
  assert.equal(plan(run, T1 + 1000).mode, "legere");
  // « À venir » dit la même chose pour chaque jour, pas la séance du programme.
  const agenda = plan(w).agenda.days.filter(d => d.sessionId && d.date > "2026-12-21").slice(0, 2);
  assert.ok(agenda.length === 2);
  for (const d of agenda) assert.equal(versionOf(/** @type {TodayPlan} */ (planOn(w, C(w), { date: d.date, sessionId: d.sessionId, express: !!d.express }, T1))), "Marche et mobilité, sans charge", d.date);
});

test("« J'en ai parlé » : la séance reprend, adaptée ; ni saut, ni plat ventre, ni « max de tours », ni hausse", () => {
  const w = talked(nina());
  assert.deepEqual(talkPending(C(w).health), []);
  for (const s of sessions(w)) {
    const p = plan(w, T1, { sessionId: s.id });
    assert.equal(p.mode, "prudente", s.name);
    assert.match(sp(p.modeWhy), /^Grossesse ou accouchement récent : séance prudente, une série de moins, sans ajouter de poids ; pas de saut, rien à plat ventre/);
    assert.ok(p.modeWhy.includes(PREGNANCY_WITHOUT));
    assert.deepEqual(barred(p), [], s.name);
    assert.ok(!p.blocks.some(b => b.type === "amrap"), s.name);
    assert.ok(p.items.every(it => !it.target.increase));
    for (const x of p.substitutions) assert.ok(!x.rule || x.rule === PREGNANCY_RULE || /matériel/.test(x.rule), x.why);
    assert.ok(p.items.filter(it => it.blockType !== "mobilite").every(it => it.sets.length >= 1));
  }
  // Le titre ne promet plus de douceur, « max de tours » est devenu des tours, et la note qui en parlait se tait.
  assert.equal(sessionEyebrow(plan(w), { first: true, chosen: false, fallback: "Aujourd'hui" }), "Ta première séance, quand tu veux");
  const s2 = sessions(w)[1], p2 = plan(w, T1, { sessionId: s2.id });
  assert.deepEqual(p2.blocks.filter(b => b.type === "circuit").map(b => b.rounds), [2, 2]);
  assert.match(s2.notes, /essaie d'en faire un de plus/);
  assert.equal(sessionNotes(s2, p2), "");
  assert.equal(sessionNotes(s2, plan(nina({ answers: NON }), T1, { sessionId: s2.id })), s2.notes, "sans grossesse, la note reste");
  assert.equal(backWords(C(w), "Léa"), `Tes séances reprennent, adaptées\u00a0: ${PREGNANCY_WITHOUT}`);
  assert.equal(backShort(C(w), "Léa"), "tes séances reprennent, adaptées");
});

test("balayage : chaque programme, matériel, zone et niveau ; douce avant, adaptée après, jamais vide", () => {
  let n = 0;
  const end = performance.now() + 3000, zones = ["", ...CARE_ZONES.map(z => z.id)];
  /** @type {any[]} */
  const all = [];
  for (const t of TEMPLATES) for (const place of PLACES) for (const zone of zones) all.push({ t: t.id, place, zone, level: ["essentiel", "complet", "expert"][all.length % 3] });
  for (let k = 0; k < all.length && performance.now() < end; k++) {
    const o = all[(k * 7919) % all.length], w = nina(o), after = talked(w), at = `${o.t} · ${o.place} · ${o.zone || "rien"} · ${o.level}`;
    for (const s of sessions(w)) {
      const soft = plan(w, T1, { sessionId: s.id }), p = plan(after, T1, { sessionId: s.id });
      n++;
      assert.equal(soft.mode, "legere", at);
      assert.notEqual(p.mode, "normale", at);
      assert.deepEqual([...barred(soft), ...barred(p)], [], `${at} · ${s.name}`);
      assert.ok(p.items.length >= 2 && (p.minutes || 0) >= 10 && !p.blocks.some(b => b.type === "amrap"), `${at} · ${s.name} : ${p.minutes} min`);
    }
  }
  assert.ok(n >= 250, `${n} séances vues`);
});

test("seule : le programme proposé en tient compte, et l'accueil le dit avant de choisir", () => {
  for (const place of PLACES) for (const level of /** @type {const} */ (["essentiel", "complet", "expert"])) {
    const want = /** @type {any} */ ({ goal: "perte_poids", level, days: 3, equipment: equipmentOf(place), answers: OUI, zones: [] });
    const list = recommendTemplates({ ...want, goal: template("tpl-perte-poids-circuit").goal });
    assert.ok(list.length > 0, place);
    for (const r of list) assert.ok(pregnancyFit(/** @type {any} */ (r).template || r).ok, `${place} : ${JSON.stringify(/** @type {any} */ (r).template ? /** @type {any} */ (r).template.name : /** @type {any} */ (r).name)}`);
    assert.ok(!JSON.stringify(list.map(r => [/** @type {any} */ (r).template?.name, /** @type {any} */ (r).reasons, /** @type {any} */ (r).why])).includes("perte de poids"), "ni programme, ni raison « perte de poids »");
  }
  assert.match(soloWait(/** @type {any} */ (OUI)), /En attendant d'en avoir parlé à ta sage-femme ou à ton médecin/);
  assert.equal(soloWait(/** @type {any} */ (NON)), "");
  const w = /** @type {World} */ (buildSoloWorld(/** @type {any} */ ({ firstName: "Nora", goal: template("tpl-reprise-douce").goal, level: "essentiel", days: 3, answers: OUI, templateId: "tpl-reprise-douce", timezone: TZ, equipment: equipmentOf("corps") }), T0));
  const id = /** @type {string} */ (w.me.clientId);
  assert.equal(E.todayFor(w, id, T1)?.mode, "legere");
  assert.equal(E.todayFor(E.talkHealth(w, { clientId: id }, T0 + 1000), id, T1)?.mode, "prudente");
});

test("« Remplacer » ne propose rien d'écarté à une élève enceinte ; le coach qui choisit retrouve ses alternatives", () => {
  const w = talked(nina({ place: "salle" })), run = E.startSession(w, { clientId: "nina", sessionId: sessions(w)[0].id }, T1), p = plan(run, T1 + 1000);
  let n = 0;
  for (const it of p.items) { const r = replaceChoices(it, C(run), p, "machine"); for (const e of [...r.others, ...r.easier]) { n++; assert.equal(pregnancyBar(e.id), null, `${it.name} → ${e.name}`); } }
  assert.ok(n > 5);
});

test("le coach garde la main : « Je choisis ses exercices », dit aux deux, sans jamais ajouter de poids seul", async () => {
  const w = talked(nina()), s = sessions(w)[0];
  const card = (/** @type {World} */ x) => rendu(() => html`<${MemoryNav} start="/coach"><${Screen}><${CareCard} w=${x} client=${C(x)} now=${T1} /><//><//>`).text();
  assert.match(card(w), /Grossesse ou accouchement récent : ses séances s'adaptent .*Dans son programme : .* → .* Je choisis ses exercices/);
  assert.ok(E.careSwaps(w, "nina", T1).length >= 4);
  assert.equal(careCheck(w, C(w), template("tpl-reprise-douce"), T1)?.title, "Nina : grossesse ou accouchement récent");
  assert.match(E.careSessions(C(w)), /^Ses séances s'adaptent/);
  assert.equal(backSaid(C(w)), "Ses séances reprennent, adaptées");

  const led = E.leadPlan(w, { clientId: "nina", on: true }, T0 + 2 * 60000), p = plan(led, T1, { sessionId: s.id });
  assert.equal(p.mode, "normale");
  assert.deepEqual(p.items.map(it => it.exerciseId), s.blocks.flatMap((/** @type {any} */ b) => b.items.map((/** @type {any} */ i) => i.exerciseId)), "ses exercices, tels quels");
  assert.ok(p.items.every(it => !it.target.increase));
  assert.match(leadLine(C(led), "Léa", p.mode), /^Grossesse ou accouchement récent\u00a0: l'app laisse les exercices de ton programme tels quels, sans ajouter de poids/);
  assert.equal(leadLine(C(w), "Léa", "prudente"), "");
  assert.equal(leadLine(C(led), null, "prudente"), "", "plus de coach : l'app adapte de nouveau");
  assert.equal(backShort(C(led), "Léa"), "tes séances reprennent");
  assert.match(card(led), /tu choisis ses exercices .*Laisser l'app adapter/);
  assert.deepEqual(E.careSwaps(led, "nina", T1), []);
  const back = E.leadPlan(led, { clientId: "nina", on: false }, T0 + 3 * 60000);
  assert.deepEqual(C(back).health, C(w).health, "« Laisser l'app adapter » rend exactement l'état d'avant");
  // Ce geste ne lève pas l'attente : douce tant que ce n'est pas dit.
  const early = E.leadPlan(nina(), { clientId: "nina", on: true }, T0 + 60000);
  assert.equal(plan(early).mode, "legere");
  assert.equal(E.leadPlan(nina({ answers: NON }), { clientId: "nina", on: true }, T0 + 60000).clients[0].health?.coachPlan, undefined);
});

test("le coach le sait comme le reste du questionnaire : carte, état, séance du jour, puis il peut noter que c'est dit", () => {
  const w = nina(), card = E.queue(w, T1).find(c => c.clientId === "nina" && /questionnaire/.test(c.title));
  assert.match(String(card && (/** @type {any} */ (card).why || /** @type {any} */ (card).text)), /grossesse ou accouchement récent\..*séances restent douces/);
  // Vue, mais toujours pas dite : elle revient, pour ne pas laisser des séances douces sans fin.
  const seen = E.ackHealth(w, { clientId: "nina" }, T0 + 60000), later = E.queue(seen, T0 + 10 * DAY).filter(c => c.clientId === "nina");
  assert.ok(later.some(c => /séances? douces?|professionnel de santé/.test(JSON.stringify(c))), JSON.stringify(later.map(c => c.title)));
  assert.match(E.modeSaid(w, C(w), plan(w)), /avis d'un professionnel de santé attendu/);
  const noted = talked(seen, "coach");
  assert.equal(plan(noted).mode, "prudente");
  assert.ok(noted.messages.some(m => m.clientId === "nina" && /^Léa l'a noté : Nina en a parlé à un professionnel de santé\. Les séances reprennent\.$/.test(m.text || "")));
  assert.equal(E.queue(noted, T0 + 10 * DAY).some(c => c.clientId === "nina" && /professionnel de santé/.test(c.title)), false);
});

test("dite dans un échange privé : la séance s'adoucit, et rien ne l'apprend au coach", () => {
  const w = E.noteSaid(nina({ answers: NON }), { clientId: "nina", text: "je suis enceinte de trois mois", priv: true }, T0 + 60000);
  assert.equal(plan(w).mode, "legere");
  const c = C(w), after = talked(w);
  assert.equal(E.careSessions(c), "");
  assert.deepEqual(E.careSwaps(after, "nina", T1), []);
  assert.equal(careCheck(after, C(after), template("tpl-haut-bas"), T1), null);
  assert.equal(E.leadPlan(after, { clientId: "nina", on: true }, T1), after, "un geste qui le lui apprendrait n'existe pas");
  assert.equal(talked(w, "coach"), w, "ni « En a parlé » de sa part");
  const card = rendu(() => html`<${MemoryNav} start="/coach"><${Screen}><${CareCard} w=${w} client=${c} now=${T1} /><//><//>`).text();
  assert.equal(card, "");
  for (const x of [w, after]) {
    const p = plan(x, T1), told = [E.modeSaid(x, C(x), p), ...p.substitutions.map(s => E.coachWhy ? E.coachWhy(x, C(x), s.why, s.rule) : ""), ...E.queue(x, T1).filter(q => q.clientId === "nina").map(q => JSON.stringify(q))].join(" ");
    assert.ok(!/grossesse|accouch|enceinte|sage-femme|plat ventre/i.test(told), told.slice(0, 300));
  }
  // Écrite à Léa ensuite : ce n'est plus un secret.
  const open = E.noteSaid(w, { clientId: "nina", text: "au fait je suis enceinte" }, T0 + 2 * 60000);
  assert.match(E.careSessions(C(open)), /restent douces/);
  // « Ce n'est pas ça » : la séance d'avant, exactement.
  assert.equal(plan(E.clearSaid(w, { clientId: "nina" })).mode, "normale");
});

test("une réponse changée repart de zéro : « Non », puis de nouveau « Oui », attend de nouveau", () => {
  const w = talked(nina());
  const no = E.answerHealth(w, /** @type {any} */ ({ clientId: "nina", answers: NON, unsure: [], whereUnsure: false }), T0 + 2 * 60000);
  assert.equal(plan(no).mode, "normale");
  assert.equal(C(no).health.coachPlan, undefined);
  const again = E.answerHealth(no, /** @type {any} */ ({ clientId: "nina", answers: OUI, unsure: [], whereUnsure: false }), T0 + 3 * 60000);
  assert.equal(plan(again).mode, "legere");
  // « Autre raison » attend aussi, mais ne change pas les exercices ensuite.
  const other = nina({ answers: { ...NON, autre: true } });
  assert.equal(plan(other).mode, "legere");
  assert.equal(plan(talked(other)).mode, "normale");
  assert.equal(backWords(C(talked(other)), "Léa"), "Tes séances redeviennent normales");
});

test("chaque remplaçant se justifie en mots simples, et vaut l'exercice d'avant", () => {
  const w = talked(nina({ place: "salle" }));
  for (const s of sessions(w)) for (const x of plan(w, T1, { sessionId: s.id }).substitutions) {
    assert.ok(getExercise(x.to), x.why);
    assert.ok(!/undefined|null|NaN/.test(x.why) && /\.$/.test(x.why), x.why);
  }
});
