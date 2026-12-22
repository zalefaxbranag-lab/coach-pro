// @ts-check
// Après une douleur forte (8/10 ou plus, ou une blessure décrite), ELV-08 b : « Aucune douleur » le lendemain ne rend pas la séance
// normale. L'app demande si la zone a pu être examinée ; sans réponse, la prudence reste et rien n'est bloqué ; et la première
// fois, aucune charge de plus sur cette zone.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { addDays, tsAt } from "../../src/lib/dates.js";
import { getExercise } from "../../src/domain/exercises.js";
import { PAIN_CLEARS } from "../../src/engine/readiness.js";
import { html } from "../../src/lib/html.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { Screen } from "../../src/ui/screen.js";
import { ExamAsk, ExamNotice, examAsked, examChoices, examSaid } from "../../src/views/student/exam-ask.js";
import { rendu } from "../rendu.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/engine/session.js").TodayPlan} TodayPlan */

const TZ = "Europe/Paris", ID = "nadia";
/** @param {string} day @param {number} h @param {number} [m] */
const T = (day, h, m = 0) => tsAt(day, h, m, TZ);
const MON = "2026-12-07", TUE = addDays(MON, 1), WED = addDays(MON, 2), FRI = addDays(MON, 4), LAST = addDays(MON, -5);

/** Nadia, avec Léa : la semaine d'avant, chaque série faite au plus haut et « facile », donc une hausse prête partout. @returns {World} */
function world() {
  const t = T("2026-11-30", 9);
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.addClient(w, { firstName: "Nadia", level: "complet", timezone: TZ, id: ID, sex: "F", templateId: "tpl-fullbody-debutant" }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  const p = /** @type {any} */ (E.programFor(w, ID));
  w = E.updateProgram(w, { program: { ...p, schedule: { mode: "fixe", days: [1, 3, 5] } } }, t);
  for (const [i, day] of [["0", addDays(MON, -7)], ["0", LAST], ["0", addDays(MON, -3)]]) w = trained(w, p.sessions[Number(i)].id, day);
  return w;
}
/** Une séance faite en entier, au plus haut de ses cibles, « facile ». @param {World} w @param {string} sessionId @param {string} day */
function trained(w, sessionId, day) {
  const rows = new Map(/** @type {any} */ (E.programFor(w, ID)).sessions.flatMap((/** @type {any} */ s) => s.blocks.flatMap((/** @type {any} */ b) => b.items)).map((/** @type {any} */ it) => [it.id, it]));
  let x = E.startSession(w, { clientId: ID, sessionId }, T(day, 18)), n = 0;
  for (const it of plan(x, T(day, 18, 1)).items) for (const s of it.sets) {
    const ex = /** @type {any} */ (getExercise(it.exerciseId)), kg = s.kg || (ex.load === "charge" ? 20 : 0), top = /** @type {any} */ (rows.get(it.itemId)).reps;
    const y = E.logSet(x, { clientId: ID, itemId: it.itemId, ...(s.reps ? { reps: top ? top[1] : s.reps } : {}), ...(s.sec ? { sec: s.sec } : {}), ...(kg ? { kg } : {}), feel: "facile" }, T(day, 18, 2) + 30000 * n++);
    assert.notEqual(y, x, it.name);
    x = y;
  }
  return E.finishSession(x, { clientId: ID }, T(day, 19, 30));
}
/** @param {World} w @param {number} now @param {any} [o] */
const plan = (w, now, o) => /** @type {TodayPlan} */ (E.todayFor(w, ID, now, o));
/** @param {World} w */
const A = w => /** @type {any} */ (E.programFor(w, ID)).sessions[0].id;
/** @param {World} w @param {string} zone @param {number} score @param {number} now @param {string} [note] */
const hurt = (w, zone, score, now, note) => E.reportPain(w, { clientId: ID, zone, score, ...(note ? { note } : {}) }, now);
/** @param {World} w @param {any} answer @param {number} now @param {string} [zone] */
const say = (w, answer, now, zone = "genou") => E.answerExam(w, { clientId: ID, zone, answer }, now);
/** @param {World} w @param {string} day */
const asks = (w, day) => E.examPending(E.daysOf(w, ID), day).map(e => e.zone);
/** Zones chargées par la séance. @param {TodayPlan} p */
const loads = p => new Set(p.items.flatMap(i => i.zones));
/** Le constat : 9/10 lundi, « ça a craqué », « Aucune douleur » mardi. */
const FACTS = () => hurt(hurt(world(), "genou", 9, T(MON, 8), "ça a craqué"), "genou", 0, T(TUE, 8));

test("9/10 lundi, « Aucune douleur » mardi : mercredi reste prudent, le genou ménagé, et la question vient seule", () => {
  const base = plan(world(), T(WED, 9), { sessionId: A(world()) });
  assert.equal(base.mode, "normale");
  assert.ok(base.items.filter(it => it.target.increase).length >= 2, "sans douleur, la hausse est bien prête");
  const w = FACTS(), p = plan(w, T(WED, 9), { sessionId: A(w) });
  assert.equal(p.mode, "prudente");
  assert.equal(p.modeWhy.replace(/\u00a0/g, " "), "Tu avais très mal au genou lundi (9/10) : en attendant l'avis d'un professionnel de santé, séance prudente, une série de moins, et les exercices qui sollicitent le genou sont remplacés.");
  assert.ok(!loads(p).has("genou"), JSON.stringify([...loads(p)]));
  assert.ok(!p.items.some(it => it.target.increase));
  assert.deepEqual((p.exam || []).map(e => [e.zone, e.score, e.said]), [["genou", 9, false]]);
  assert.equal((p.ask || []).length, 0, "jamais les deux questions ensemble");
  // Avant les nouvelles, c'est l'autre question ; jamais celle-ci.
  const quiet = plan(hurt(world(), "genou", 9, T(MON, 8), "ça a craqué"), T(WED, 9));
  assert.deepEqual([(quiet.ask || []).map(a => a.zone), (quiet.exam || []).length], [["genou"], 0]);
  // « Séance normale quand même » n'existe pas ; sans réponse, rien n'est bloqué.
  assert.equal(plan(w, T(WED, 9), { mode: "normale" }).mode, "prudente");
  assert.equal(E.canStartSession(w, ID, T(WED, 9)).ok, true);
  const run = E.startSession(w, { clientId: ID, sessionId: A(w) }, T(WED, 18)), live = plan(run, T(WED, 18, 1));
  assert.equal(live.mode, "prudente");
  assert.ok(!loads(live).has("genou"));
});

test("« Oui, et je peux reprendre » : séance normale, sans rien de plus sur le genou la première fois ; ensuite, comme avant", () => {
  const w0 = world(), base = plan(w0, T(WED, 9), { sessionId: A(w0) });
  const w = say(FACTS(), "oui", T(WED, 9)), p = plan(w, T(WED, 9, 1), { sessionId: A(w) });
  assert.equal(p.mode, "normale");
  assert.equal(p.exam, undefined);
  let knee = 0, rest = 0;
  for (const it of p.items) {
    const was = /** @type {any} */ (base.items.find(b => b.itemId === it.itemId));
    if (it.zones.includes("genou")) {
      knee++;
      assert.equal(it.target.increase, false, it.name);
      assert.ok((it.sets[0].kg || 0) <= (was.sets[0].kg || Infinity), it.name);
      if (was.target.increase) assert.equal(it.target.why.replace(/\u00a0/g, " "), "Douleur forte au genou lundi (9/10) : même charge pour reprendre.");
    } else { rest++; assert.deepEqual([it.target.increase, it.target.why], [was.target.increase, was.target.why], it.name); }
  }
  assert.ok(knee >= 1 && rest >= 2, `${knee} exercices pour le genou, ${rest} autres`);
  // La fois d'après, la hausse revient.
  const next = plan(trained(w, A(w), WED), T(addDays(WED, 7), 9), { sessionId: A(w) });
  assert.equal(next.mode, "normale");
  assert.ok(next.items.some(it => it.zones.includes("genou") && it.target.increase), JSON.stringify(next.items.map(it => [it.name, it.target.why])));
  // Le coach le lit dans le fil, avec ce que ça change.
  assert.match(String(w.messages[w.messages.length - 1].text), /^Nadia a fait examiner son genou après la douleur forte notée lundi \(9\/10\), et peut reprendre\. La première séance ne m/);
});

test("« Pas encore » : la prudence reste, une ligne remplace la question ; « à ménager encore » rejoint ses zones ; « une erreur » n'a rien laissé", () => {
  const w = FACTS(), n0 = w.messages.length;
  const no = say(w, "non", T(WED, 9)), p = plan(no, T(WED, 9, 1), { sessionId: A(w) });
  assert.equal(p.mode, "prudente");
  assert.deepEqual((p.exam || []).map(e => e.said), [true]);
  assert.equal(examAsked(p), null, "elle ne se repose pas");
  assert.equal(say(no, "non", T(WED, 9, 2)), no);
  assert.equal(no.messages.length, n0, "« Pas encore » ne dérange pas le coach");
  assert.deepEqual(asks(no, FRI), ["genou"], "elle attend toujours vendredi");
  assert.equal(plan(say(no, "oui", T(FRI, 8)), T(FRI, 9)).mode, "normale");

  const zone = say(w, "zone", T(WED, 9)), z = plan(zone, T(WED, 9, 1), { sessionId: A(w) });
  assert.deepEqual(/** @type {any} */ (E.clientOf(zone, ID)).health.zones.map((/** @type {any} */ x) => x.zone), ["genou"]);
  assert.ok(!loads(z).has("genou") && !(z.exam || []).length);

  const oops = say(w, "erreur", T(WED, 9)), o = plan(oops, T(WED, 9, 1), { sessionId: A(w) }), base = plan(world(), T(WED, 9, 1), { sessionId: A(w) });
  assert.equal(o.mode, "normale");
  assert.deepEqual(o.items.map(it => [it.name, it.sets[0].kg, it.target.increase]), base.items.map(it => [it.name, it.sets[0].kg, it.target.increase]));
  // Réponse inconnue, zone sans question, élève inconnu : même monde.
  for (const a of [{ clientId: ID, zone: "genou", answer: "peut-être" }, { clientId: ID, zone: "epaule", answer: "oui" }, { clientId: "x", zone: "genou", answer: "oui" }]) assert.equal(E.answerExam(w, /** @type {any} */ (a), T(WED, 9)), w);
});

test("9/10 le matin, 2/10 le soir : la douleur forte n'est pas oubliée ; une blessure décrite à 6/10 compte autant", () => {
  const eased = hurt(hurt(world(), "epaule", 10, T(MON, 8)), "epaule", 2, T(MON, 20));
  assert.deepEqual(asks(eased, MON), ["epaule"]);
  const p = plan(eased, T(WED, 9));
  assert.equal(p.mode, "prudente");
  assert.ok(!loads(p).has("epaule"));
  const cracked = hurt(hurt(world(), "cheville", 6, T(MON, 8), "ça a gonflé d'un coup"), "cheville", 0, T(TUE, 8));
  assert.deepEqual(asks(cracked, WED), ["cheville"]);
  // Une douleur ordinaire n'a rien à voir : « Aucune douleur » suffit, comme avant.
  const plain = hurt(hurt(world(), "genou", 6, T(MON, 8)), "genou", 0, T(TUE, 8));
  assert.deepEqual([asks(plain, WED), plan(plain, T(WED, 9)).mode], [[], "normale"]);
});

test("sans réponse, la question finit par se taire : trois « aucune douleur » de suite, sauf après une blessure décrite ; vingt-huit jours", () => {
  /** @param {string} [note] */
  const calm = note => { let w = hurt(world(), "genou", 9, T(MON, 8), note); for (let i = 1; i <= PAIN_CLEARS; i++) w = hurt(w, "genou", 0, T(addDays(MON, i), 8)); return w; };
  const day = addDays(MON, PAIN_CLEARS + 1);
  assert.deepEqual(asks(calm(), day), []);
  assert.deepEqual(asks(calm("ça a craqué"), day), ["genou"]);
  assert.deepEqual(asks(FACTS(), addDays(MON, E.STRONG_DAYS)), ["genou"]);
  assert.deepEqual(asks(FACTS(), addDays(MON, E.STRONG_DAYS + 1)), []);
  // Même passée, la première séance n'ajoute rien sur cette zone.
  const p = plan(calm(), T(addDays(MON, 7), 9), { sessionId: A(calm()) });
  assert.equal(p.mode, "normale");
  assert.ok(p.items.filter(it => it.zones.includes("genou")).every(it => !it.target.increase));
});

test("deux zones : chacune sa question ; une nouvelle douleur forte rouvre la sienne ; rien à demander si l'app ménage déjà", () => {
  let w = hurt(hurt(world(), "genou", 8, T(MON, 8)), "epaule", 10, T(MON, 8, 5));
  w = hurt(hurt(w, "genou", 0, T(TUE, 8)), "epaule", 1, T(TUE, 8, 5));
  assert.deepEqual(asks(w, WED), ["epaule", "genou"]);
  const one = say(w, "oui", T(WED, 8), "epaule");
  assert.deepEqual(asks(one, WED), ["genou"]);
  assert.ok(!loads(plan(one, T(WED, 9))).has("genou"));
  const again = hurt(hurt(say(one, "oui", T(WED, 8, 1)), "genou", 9, T(FRI, 8)), "genou", 0, T(addDays(FRI, 1), 8));
  assert.deepEqual(asks(again, addDays(FRI, 1)), ["genou"]);
  // Zone déjà à ménager au profil : elle l'est de toute façon.
  const care = E.addZone(FACTS(), { clientId: ID, zone: "genou" }, T(WED, 8));
  assert.equal((plan(care, T(WED, 9)).exam || []).length, 0);
  // Un feu vert attendu passe devant : sa séance est déjà douce, une seule chose à la fois.
  const wait = E.answerHealth(FACTS(), /** @type {any} */ ({ clientId: ID, answers: { ...Object.fromEntries(["avis_medecin", "douleur_poitrine", "malaise", "os_articulations", "coeur_tension", "grossesse", "autre"].map(i => [i, false])), malaise: true }, unsure: [], whereUnsure: false }), T(WED, 8));
  const q = plan(wait, T(WED, 9));
  assert.equal(q.mode, "legere");
  assert.equal((q.exam || []).length, 0);
});

test("une charge que le coach écrit après la douleur est la sienne ; un pourcentage du max ne monte pas non plus", () => {
  const w = say(FACTS(), "oui", T(WED, 9)), prog = /** @type {any} */ (E.programFor(w, ID));
  const find = (/** @type {World} */ x) => /** @type {any} */ (plan(x, T(WED, 11), { sessionId: A(x) }).items.find(it => it.itemId === knee.itemId));
  const knee = /** @type {any} */ (plan(w, T(WED, 9, 1), { sessionId: A(w) }).items.find(it => it.zones.includes("genou") && it.sets[0].kg));
  assert.deepEqual([knee.sets[0].kg, find(world()).sets[0].kg], [24, 26], "24 kg la dernière fois : 24, pas 26");
  /** @param {World} x @param {any} patch */
  const edit = (x, patch) => E.updateProgram(x, { program: { ...prog, sessions: prog.sessions.map((/** @type {any} */ s) => ({ ...s, blocks: s.blocks.map((/** @type {any} */ b) => ({ ...b, items: b.items.map((/** @type {any} */ it) => (it.id === knee.itemId ? { ...it, ...patch } : it)) })) })) } }, T(WED, 10));
  const chosen = find(edit(w, { kg: 42.5, kgAt: T(WED, 10) }));
  assert.equal(chosen.sets[0].kg, 42.5);
  assert.ok(!/Douleur forte/.test(chosen.target.why));
  // 75 % d'un max de 40 kg : 30 kg, mais pas cette fois.
  const max = (/** @type {World} */ x, /** @type {any} */ more = {}) => E.setMax(edit(x, { pct: 75, ...more }), { clientId: ID, exerciseId: knee.exerciseId, kg: 40 }, T(WED, 10));
  assert.equal(find(max(world())).sets[0].kg, 30);
  const held = find(max(w));
  assert.equal(held.sets[0].kg, 24);
  assert.match(held.target.why.replace(/\u00a0/g, " "), /^Douleur forte au genou lundi \(9\/10\) : même charge pour reprendre\./);
  assert.equal(find(max(w, { pctAt: T(WED, 10) })).sets[0].kg, 30, "pourcentage écrit par le coach après la douleur : le sien aussi");
});

test("la question à l'écran : ses réponses en clair, ce que chacune change, et le geste pour plus tard", () => {
  const w = FACTS(), p = plan(w, T(WED, 9)), exam = /** @type {any} */ (examAsked(p)), me = /** @type {any} */ (E.clientOf(w, ID));
  assert.deepEqual(examChoices(exam).map(c => c.label), ["Oui, et je peux reprendre", "Oui, mais je ménage encore mon genou", "Pas encore"]);
  assert.ok(!examChoices({ ...exam, zone: "tete" }).some(c => c.id === "zone"), "la tête ne se ménage pas comme une articulation");
  const page = rendu(() => html`<${MemoryNav} start="/eleve"><${Screen}><${ExamAsk} me=${me} exam=${exam} today=${WED} /><//><//>`).text();
  assert.match(page, /As-tu pu faire examiner ton genou ?\? .*Lundi, douleur forte : 9\/10\. Un professionnel de santé peut te dire si tu peux reprendre\./);
  assert.match(page, /Cette note était une erreur/);
  const at = T(WED, 9, 5), after = (/** @type {any} */ a) => plan(say(w, a, at), at);
  assert.equal(examSaid(exam, "oui", after("oui")), "C'est noté. Séance normale, sans charge en plus sur ton genou cette fois.");
  assert.equal(examSaid(exam, "oui", null), "C'est noté.", "rien de promis si la séance n'est pas normale");
  assert.equal(examSaid(exam, "zone", after("zone")), "C'est noté : ton genou rejoint tes zones à ménager. Tu peux changer ça dans Moi.");
  assert.equal(examSaid(exam, "non", after("non")), "C'est noté. D'ici là, ta séance ménage ton genou.");
  assert.equal(examSaid(exam, "erreur", after("erreur")), "C'est noté : on n'en tient plus compte.");
  // « Pas encore » : la ligne, et son bouton ; rien tant que la question est à l'écran.
  const line = (/** @type {World} */ x) => rendu(() => html`<${MemoryNav} start="/eleve"><${Screen}><${ExamNotice} me=${me} plan=${plan(x, at)} /><//><//>`).text();
  assert.equal(line(w), "");
  assert.match(line(say(w, "non", at)), /Avis d'un professionnel de santé attendu .*D'ici là, tes séances ménagent ton genou\. .*J'ai pu me faire examiner/);
});
