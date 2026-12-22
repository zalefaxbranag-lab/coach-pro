// @ts-check
// Dernier regard neuf (RE-04, 07, 10, 12, 13, 14 ; RC-13, 15) : une douleur forte notée après coup, un bilan après un
// malaise, la marche promise seulement si le genou le permet, un jour arrêté par l'app jamais « manqué », la même série
// d'affilée chez l'élève et chez son coach, un mot à plusieurs qui vaut une relance. Node:test, sans navigateur.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach, simulate } from "../../src/demo/simulate.js";
import { addDays, tsAt } from "../../src/lib/dates.js";
import { TEMPLATES } from "../../src/domain/templates.js";
import { ZONES } from "../../src/domain/zones.js";
import { KIT_CHOICES } from "../../src/views/student/session-plan.js";
import { dayStatus } from "../../src/views/student/sessions.js";
import { dayStatus as coachStatus } from "../../src/views/coach/client-today.js";

/** @typedef {import("../../src/lib/types.js").World} World */

const TZ = "Europe/Paris", ID = "nadia";
/** @param {string} day @param {number} h @param {number} [m] */
const T = (day, h, m = 0) => tsAt(day, h, m, TZ);
const MON = "2026-12-07", TUE = addDays(MON, 1), WED = addDays(MON, 2), FRI = addDays(MON, 4), NEXT = addDays(MON, 7);
/** Espaces fines et insécables en espaces simples. @param {string} s */
const sp = s => s.replace(/[\u00a0\u202f]/g, " ");

/** Nadia, trois jours fixes, quatre semaines faites sans rien manquer. @param {{ rules?: any, weeks?: number }} [o] */
function world({ rules = {}, weeks = 4 } = {}) {
  const start = addDays(MON, -7 * weeks), t = T(start, 7);
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: t, coach: demoCoach(undefined, undefined, rules), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.addClient(w, { firstName: "Nadia", level: "complet", timezone: TZ, id: ID, sex: "F", templateId: "tpl-fullbody-debutant" }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  const p = /** @type {any} */ (E.programFor(w, ID));
  w = E.updateProgram(w, { program: { ...p, schedule: { mode: "fixe", days: [1, 3, 5] } } }, t);
  for (let d = 0; d < 7 * weeks; d++) if ([0, 2, 4].includes(d % 7)) w = train(w, addDays(start, d));
  return w;
}
/** Une séance faite. @param {World} w @param {string} day */
function train(w, day) {
  let x = E.startSession(E.syncWorld(w, T(day, 8)), { clientId: ID }, T(day, 18));
  const it = /** @type {any} */ (E.todayFor(x, ID, T(day, 18, 1))).items[0];
  x = E.logSet(x, { clientId: ID, itemId: it.itemId, reps: 8 }, T(day, 18, 5));
  return E.finishSession(x, { clientId: ID, rpe: 6 }, T(day, 18, 40));
}
/** @param {World} w @param {string} day @param {{ zone: string, score: number, note?: string }} pain */
const hurt = (w, day, pain) => E.saveReadiness(w, { clientId: ID, sleep: 2, energy: 2, pain }, T(day, 8));
/** @param {World} w @param {number} now */
const sec = (w, now) => E.queue(w, now).filter(c => c.clientId === ID && c.type === "securite");

/* ═════════════ RE-12 : un jour arrêté par l'app ═════════════ */

test("RE-12 : genou 9/10 un jour de séance, l'élève obéit : ni « Pas faite », ni « manquée », ni série cassée ; la séance passe à mercredi", () => {
  const before = E.regularWeeks(world(), ID, T(MON, 7)).now;
  let w = hurt(world(), MON, { zone: "genou", score: 9 });
  const mon = /** @type {any} */ (E.agendaFor(w, ID, T(MON, 9)));
  assert.equal(mon.today.kind, "repos");
  assert.equal(mon.today.painStop, true);
  assert.equal(mon.next.date, WED);
  assert.equal(mon.next.name, /** @type {any} */ (E.agendaFor(world(), ID, T(MON, 7))).today.name, "la séance de lundi attend, elle ne saute pas");
  w = E.syncWorld(w, T(TUE, 8));
  const dec = w.decisions.find(d => d.clientId === ID && d.data && d.data.date === MON);
  assert.ok(dec);
  assert.match(/** @type {any} */ (dec).why, /^Repos lundi \(douleur forte\) : la séance . passe à mercredi\.$/);
  const ag = /** @type {any} */ (E.agendaFor(w, ID, T(WED, 7))), day = ag.days.find((/** @type {any} */ d) => d.date === MON);
  assert.deepEqual([day.sick, day.stop], [true, "douleur"]);
  assert.equal(dayStatus(day).word, "Repos", "Séances, chez l'élève");
  assert.equal(coachStatus(day).word, "Douleur forte", "la fiche, chez son coach");
  // Le genou va mieux mercredi : la séance d'avant se fait, et le bilan ne compte rien de manqué.
  w = E.saveReadiness(w, { clientId: ID, sleep: 2, energy: 2, pain: null }, T(WED, 7, 30));
  w = train(train(w, WED), FRI);
  const chk = E.weeklyCheckin(w.clients[0], E.programFor(w, ID), E.daysOf(w, ID), MON, E.rulesOf(w, ID), T(NEXT, 9), { decisions: w.decisions });
  assert.deepEqual(chk.metrics.missed, []);
  assert.deepEqual([chk.metrics.done, chk.metrics.planned], [2, 2]);
  assert.doesNotMatch(chk.summary.text, /pas faite|manqu/i);
  assert.equal(E.regularWeeks(w, ID, T(NEXT, 7)).now, before + 1, "la série continue");
});

test("RE-12 : après un malaise, et pour un jour malade, la même règle ; en présentiel, le coach répond toujours lui-même", () => {
  const w = E.syncWorld(E.reportAlert(world(), { clientId: ID, kind: "malaise" }, T(MON, 8)), T(TUE, 8));
  const why = /** @type {any} */ (w.decisions.find(d => d.data && d.data.date === MON)).why;
  assert.match(why, /^Repos lundi, pour ta santé : la séance . passe à mercredi\.$/);
  const ill = E.syncWorld(E.setSick(world(), { clientId: ID, sick: true }, T(MON, 8)), T(WED, 7));
  assert.match(/** @type {any} */ (E.agendaFor(ill, ID, T(WED, 7))).today.why, /^Tu étais malade lundi : la séance . passe à aujourd'hui\.$/, "plus de « Pas faite lundi »");
  // Notée le lendemain seulement : la décision déjà écrite dit alors la vraie raison.
  let late = E.syncWorld(world(), T(TUE, 8));
  assert.match(/** @type {any} */ (late.decisions.find(d => d.data && d.data.date === MON)).why, /^Pas faite lundi/);
  late = E.syncWorld(E.reportPastPain(late, { clientId: ID, date: MON, zone: "genou", score: 9 }, T(TUE, 9)), T(TUE, 9, 5));
  assert.match(/** @type {any} */ (late.decisions.find(d => d.data && d.data.date === MON)).why, /^Repos lundi \(douleur forte\)/);
});

/* ═════════════ RE-04 : une douleur forte notée après coup ═════════════ */

test("RE-04 : « hier, 9/10 » : la carte du coach dit que c'est noté après coup, et ce que l'app a montré ce matin", () => {
  const w = E.reportPastPain(E.syncWorld(world(), T(TUE, 8)), { clientId: ID, date: MON, zone: "epaule", score: 9 }, T(TUE, 9));
  const c = sec(w, T(TUE, 10))[0];
  assert.match(c.title, /douleur forte à l'épaule \(9\/10\) hier/);
  assert.match(sp(c.why), /^Douleur forte notée après coup, ce matin, 9 h 00\. L'app lui a montré quoi faire : repos.*aujourd'hui/);
  assert.doesNotMatch(c.why, /pas de séance ce jour-là|L'app lui a dit/);
  // Le jour même : rien ne change.
  assert.match(sp(sec(hurt(world(), MON, { zone: "epaule", score: 9 }), T(MON, 10))[0].why), /^Douleur forte signalée ce matin, 8 h 00 : pas de séance/);
});

/* ═════════════ RE-07, RE-13 : le bilan après un malaise ou une douleur forte ═════════════ */

test("RE-07 : malaise mercredi, bilan rempli avec une victoire : le résumé le dit en premier, la réponse prend des nouvelles, jamais « rien à redire, continue »", () => {
  let w = train(world(), MON);
  w = E.reportAlert(w, { clientId: ID, kind: "malaise" }, T(WED, 18));
  w = E.syncWorld(w, T(NEXT, 8));
  w = E.submitCheckin(w, { clientId: ID, answers: { energy: 4, hunger: 3, stress: 2, sleep: 4, win: "J'ai tenu mes séances" } }, T(NEXT, 9));
  const chk = /** @type {any} */ (E.freshCheckin(w, /** @type {any} */ (w.checkins.find(c => c.week === MON)), T(NEXT, 10)));
  assert.deepEqual(chk.alerts, [{ kind: "malaise", date: WED }]);
  assert.match(chk.summary.text, /^Nadia a signalé un malaise mercredi( dernier)? : l'avis d'un médecin est attendu avant les séances normales\. /);
  const care = /** @type {any} */ (E.checkinCare(chk)), box = E.careNotice(care, w.clients[0], E.daysOf(w, ID), NEXT);
  assert.match(box.title, /^Un malaise, mercredi/);
  assert.match(box.text, /L'avis d'un médecin est attendu/);
  const draft = (/** @type {World} */ x) => sp(E.draftFor(x, { type: "bilan", clientId: ID, ref: { checkinId: chk.id } }, T(NEXT, 10)));
  assert.match(draft(w), /tu as signalé un malaise mercredi/);
  assert.match(draft(w), /médecin.*séances (douces|restent douces)/);
  assert.match(draft(w), /15/);
  assert.match(draft(w), /« J'ai tenu mes séances »/, "sa victoire n'est pas oubliée");
  assert.doesNotMatch(draft(w), /rien à redire|continue|on garde le même plan|rien ne change|belle semaine|super semaine/i);
  // Rien fait cette semaine-là : pas un mot sur les séances.
  const none = E.syncWorld(E.reportAlert(world(), { clientId: ID, kind: "malaise" }, T(MON, 8)), T(NEXT, 8));
  assert.doesNotMatch(sp(E.draftFor(none, { type: "bilan", clientId: ID, ref: { checkinId: E.checkinId(ID, MON) } }, T(NEXT, 10))), /0 séance|Pour ta semaine/);
  // Feu vert donné depuis : on prend des nouvelles, sans redemander un médecin.
  const ok = E.clearHealth(w, { clientId: ID, by: "eleve" }, T(NEXT, 9, 30));
  assert.doesNotMatch(draft(ok), /médecin/);
  assert.match(draft(ok), /tu as signalé un malaise/);
  // Idées noires : rien d'autre que des nouvelles, et le 3114.
  const dark = E.syncWorld(E.reportAlert(train(world(), MON), { clientId: ID, kind: "idees_noires" }, T(WED, 18)), T(NEXT, 8));
  const d = sp(E.draftFor(dark, { type: "bilan", clientId: ID, ref: { checkinId: E.checkinId(ID, MON) } }, T(NEXT, 10)));
  assert.match(d, /comment tu vas \?.*3114/);
  assert.doesNotMatch(d, /séance|semaine/);
});

test("RE-13 : genou 9/10 dans la semaine : « Douleur forte », jamais « Gêne » ; la réponse demande si un médecin l'a vu", () => {
  let w = train(world(), MON);
  w = hurt(w, WED, { zone: "genou", score: 9 });
  w = E.saveReadiness(E.syncWorld(w, T(FRI, 7)), { clientId: ID, sleep: 3, energy: 3, pain: null }, T(FRI, 8));
  w = E.syncWorld(w, T(NEXT, 8));
  const chk = /** @type {any} */ (E.freshCheckin(w, /** @type {any} */ (w.checkins.find(c => c.week === MON)), T(NEXT, 10)));
  assert.match(chk.summary.text, /Douleur forte au genou signalée mercredi.* \(9\/10\)/);
  assert.doesNotMatch(chk.summary.text, /Gêne/);
  assert.match(E.careNotice(/** @type {any} */ (E.checkinCare(chk)), w.clients[0], E.daysOf(w, ID), NEXT).title, /^Douleur forte au genou \(9\/10\), mercredi/);
  const draft = sp(E.draftFor(w, { type: "bilan", clientId: ID, ref: { checkinId: chk.id } }, T(NEXT, 10)));
  assert.match(draft, /examiner/);
  assert.doesNotMatch(draft, /garde les mouvements|gêne|on continue/i);
  // Une gêne reste une gêne ; à partir de 4, une douleur.
  const soft = (/** @type {number} */ score) => { let x = E.syncWorld(hurt(train(world(), MON), WED, { zone: "genou", score }), T(NEXT, 8)); x = E.syncWorld(x, T(NEXT, 8)); return /** @type {any} */ (x.checkins.find(c => c.week === MON)).summary.text; };
  assert.match(soft(2), /Gêne au genou signalée/);
  assert.match(soft(6), /Douleur au genou signalée/);
  assert.equal(E.checkinCare(/** @type {any} */ ({ metrics: { pains: [{ zone: "genou", score: 6, date: WED }] } })), null);
});

test("RE-07 : les phrases du bilan tiennent pour chaque zone et une date lointaine : jamais « de le », ni deux points à la suite", () => {
  const c = /** @type {any} */ (world().clients[0]), far = "2026-11-03";
  for (const { id } of ZONES) for (const odd of [false, true]) {
    const t = E.careWords({ kind: "douleur", pain: { zone: id, score: 9, date: far } }, c, {}, MON, odd);
    assert.doesNotMatch(t, /\.\.|\bde le\b|\bde les\b|undefined/, t);
    if (id === "tete") assert.doesNotMatch(t, /dessus/, t);
  }
  for (const kind of ["coeur", "malaise", "respiration", "autre", "idees_noires"]) for (const odd of [false, true]) {
    const t = E.careWords({ kind: "alerte", alert: { kind, date: far } }, c, {}, MON, odd);
    assert.doesNotMatch(t, /\.\.|undefined/, t);
  }
});

/* ═════════════ RE-10 : la marche, seulement si le genou le permet ═════════════ */

test("RE-10 : séance légère : la marche se dit « seulement si ton genou le permet » ; « sans rien qui sollicite » reste vrai pour l'épaule", () => {
  const mode = (/** @type {any[]} */ pains) => E.readinessMode({ sleep: 1, energy: 1, pain: pains[0], pains, at: 1 }, E.rulesOf(world(), ID));
  assert.match(mode([{ zone: "genou", score: 7 }]).why, /séance légère aujourd'hui \(marche, mobilité\), la marche seulement si ton genou le permet\./);
  assert.match(mode([{ zone: "epaule", score: 7 }]).why, /\(marche, mobilité\), sans rien qui sollicite ton épaule\./);
  assert.match(mode([{ zone: "genou", score: 7 }, { zone: "epaule", score: 6 }]).why, /sans rien qui sollicite ton épaule, et la marche seulement si ton genou le permet/);
  assert.match(mode([{ zone: "genou", score: 7 }, { zone: "hanche", score: 6 }]).why, /la marche seulement si ton genou et ta hanche le permettent/);
  assert.match(mode([{ zone: "cheville", score: 7 }]).why, /\(vélo, mobilité\), sans rien qui sollicite ta cheville/, "une cheville : pas de marche du tout");
  const w = E.saveReadiness(world(), { clientId: ID, sleep: 1, energy: 1, pain: { zone: "genou", score: 7 } }, T(MON, 8));
  const text = /** @type {any} */ (E.todayFor(w, ID, T(MON, 9))).blocks.map((/** @type {any} */ b) => b.text || "").join(" ");
  assert.match(text, /Marche tranquille, 20 à 30 min, en pouvant parler, seulement si ton genou le permet : dès que ça fait mal, arrête\./);
});

/* ═════════════ RE-14 : les haussements d'épaules sollicitent l'épaule ═════════════ */

test("RE-14 : une épaule qui fait mal ou à ménager : jamais de haussements d'épaules, sur tous les programmes et tous les matériels", () => {
  let seen = 0;
  for (const tpl of TEMPLATES) for (const kit of KIT_CHOICES) for (const how of ["douleur", "zone"]) {
    let w = world({ weeks: 0 });
    w = E.addClient(w, { firstName: "Alex", level: "complet", timezone: TZ, id: "alex", templateId: tpl.id }, T(MON, 6));
    w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[1].invite).code }, T(MON, 6));
    w = { ...w, clients: w.clients.map(c => (c.id === "alex" ? { ...c, equipment: /** @type {any} */ (kit).equip || /** @type {any} */ (kit).list || [] } : c)) };
    w = how === "zone" ? E.addZone(w, { clientId: "alex", zone: "epaule" }, T(MON, 7)) : E.saveReadiness(w, { clientId: "alex", sleep: 2, energy: 2, pain: { zone: "epaule", score: 6 } }, T(MON, 7));
    for (const s of /** @type {any} */ (E.programFor(w, "alex")).sessions) {
      const p = /** @type {any} */ (E.todayFor(w, "alex", T(MON, 8), { sessionId: s.id }));
      seen++;
      assert.ok(!p.items.some((/** @type {any} */ i) => i.exerciseId === "shrug"), `${tpl.name}, ${s.name}, ${how}`);
    }
  }
  assert.ok(seen > 200, `${seen} séances regardées`);
});

/* ═════════════ RC-13, RC-15 : les mêmes comptes chez le coach ═════════════ */

test("RC-13 : la série d'affilée est la même chez l'élève et chez son coach, rythme libre compris ; une semaine malade ne la casse pas", () => {
  const now = T("2026-12-21", 9, 30), w = simulate({ seed: 7, now });
  for (const c of w.clients) {
    const r = E.regularWeeks(w, c.id, now), today = E.todayOf(c, now), p = E.programFor(w, c.id);
    if (!p) continue;
    // Le compte refait à la main, semaine par semaine, depuis les chiffres que l'élève voit dans Progrès.
    const weeks = E.weeklyAdherence(c, p, E.daysOf(w, c.id), 52, today).slice(0, -1).reverse();
    let n = 0;
    for (const x of weeks) { if (!x.planned && !x.done) continue; if (x.done < x.planned) break; n++; }
    assert.ok(Math.abs(r.weeks - n) <= 0, `${c.firstName} : coach ${r.weeks}, élève ${n}`);
    const said = /depuis (\d+) semaines/.exec(E.clientState(w, c.id, now).sentence);
    if (said && /aucune séance/.test(E.clientState(w, c.id, now).sentence)) assert.equal(Number(said[1]), r.now, c.firstName);
  }
  // Rythme libre : une semaine à 2 sur 3 casse la série ; une semaine partagée entre deux programmes à « 2 par semaine » demande
  // toujours deux séances, jamais trois.
  assert.equal(E.regularWeeks(w, "ines", now).now, 3);
  const c = /** @type {any} */ (E.clientOf(w, "chloe")), wk = E.weeklyAdherence(c, E.programFor(w, "chloe"), E.daysOf(w, "chloe"), 3, "2026-12-21")[0];
  assert.deepEqual([wk.week, wk.done, wk.planned], ["2026-12-07", 2, 2], "programme changé le 10 décembre");
  // Une semaine entière malade au milieu : sautée, pas cassée.
  let x = world({ weeks: 4 });
  for (let i = 0; i < 7; i++) x = E.setSick(x, { clientId: ID, sick: true }, T(addDays(MON, i), 9));
  assert.equal(E.regularWeeks(x, ID, T(NEXT, 7)).now, E.regularWeeks(world({ weeks: 4 }), ID, T(MON, 7)).now);
});

test("RC-15 : un mot envoyé à plusieurs vaut une relance pour les élèves silencieux : leur carte n'est plus « à relancer »", () => {
  const start = T("2026-12-21", 9, 30), now = T("2027-01-11", 9);
  let w = E.syncWorld(simulate({ seed: 7, now: start }), now);
  const open = (/** @type {World} */ x, /** @type {number} */ t) => E.queue(x, t).filter(c => c.type === "decrochage" && !(c.ref && c.ref.follow)).length;
  const before = open(w, now);
  assert.ok(before >= 8, `au retour de vacances : ${before} élèves à relancer`);
  w = E.broadcast(w, { clientIds: w.clients.filter(c => c.status === "actif").map(c => c.id), text: "Je suis de retour ! Comment ça va ?" }, now + 60000);
  const after = E.queue(w, now + 120000).filter(c => c.type === "decrochage");
  assert.ok(after.length < before, `après le mot à tous : ${after.length}`);
});
