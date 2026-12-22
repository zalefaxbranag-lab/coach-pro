// @ts-check
// Hier et les jours d'avant, côté écrans (VE-12) : les mots d'un jour passé, la séance notée d'un coup, et la dictée qui
// comprend « hier », « avant-hier », « lundi » sans jamais noter aujourd'hui ce qui est dit d'un autre jour. Pur.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { tsAt } from "../../src/lib/dates.js";
import { simulate } from "../../src/demo/simulate.js";
import { localDictee } from "../../src/ai/fallback.js";
import { validateActions } from "../../src/ai/actions.js";
import { ctxOn, dated, dayGroups, joinReads, ratesOf, splitDays } from "../../src/views/student/dictation-days.js";
import { doubtOf } from "../../src/views/student/dictation-doubt.js";
import { dayChoice, dayTitle, lateNote } from "../../src/views/student/dictation-day-ui.js";
import { dicteeCtx } from "../../src/views/student/dictation-ctx.js";
import { applyActionsReport } from "../../src/views/student/dictation-apply.js";
import { didIt, editedRow, lateOdd, lateRows, lateSets, ofPast, pastTitle, pastWord, rowText, weighNear } from "../../src/views/student/past-words.js";
import { mealSubline, weighCheck } from "../../src/views/student/today-parts.js";
import { followPhone } from "../../src/views/shared/world-sync.js";

const TZ = "Europe/Paris";
/** @param {string} k @param {number} h @param {number} [m] @param {string} [tz] */
const T = (k, h, m = 0, tz = TZ) => tsAt(k, h, m, tz);
/** @param {unknown} s */
const sp = s => String(s).replace(/[\u00a0\u202f]/g, " ");
// Jeudi 24 décembre 2026, 9 h 30.
const JEUDI = "2026-12-24", MERCREDI = "2026-12-23", MARDI = "2026-12-22", LUNDI = "2026-12-21";
const NOW = T(JEUDI, 9, 30);
const demo = () => E.syncWorld(simulate({ seed: 7, now: T(LUNDI, 9, 30) }), NOW);

/* ================= Mots ================= */

test("un jour passé se dit sans doute possible", () => {
  assert.deepEqual([MERCREDI, MARDI, "2026-12-18", "2026-12-17", JEUDI].map(k => pastWord(k, JEUDI)), ["hier", "mardi", "vendredi", "jeudi dernier", "aujourd'hui"]);
  assert.deepEqual([MERCREDI, MARDI, JEUDI].map(k => ofPast(k, JEUDI)), ["d'hier", "de mardi", "d'aujourd'hui"]);
  assert.equal(pastTitle(MERCREDI, JEUDI), "Hier, mercredi 23 décembre");
  assert.equal(pastTitle(LUNDI, JEUDI), "Lundi 21 décembre");
  assert.equal(didIt(MERCREDI, JEUDI), "Je l'ai faite hier");
  assert.equal(didIt("2026-12-17", JEUDI), "Je l'ai faite jeudi dernier");
  assert.equal(dayTitle(JEUDI, JEUDI), "Aujourd'hui, jeudi 24 décembre");
  assert.deepEqual([JEUDI, MERCREDI, MARDI].map(k => dayChoice(k, JEUDI, "nuit")), ["La nuit dernière", "La nuit d'avant", "De lundi à mardi"]);
  // Entre minuit et 4 h (E5-10) : « hier » est jeudi pour l'app, et peut-être vendredi pour l'élève. La date en plus.
  assert.deepEqual([JEUDI, MERCREDI, MARDI].map(k => dayChoice(k, JEUDI, "jour", true)), ["Aujourd'hui, jeu. 24 déc.", "Hier, mer. 23 déc.", "Mardi"]);
  assert.deepEqual([JEUDI, MERCREDI].map(k => dayChoice(k, JEUDI, "nuit", true)), ["De mercredi à jeudi", "De mardi à mercredi"]);
  assert.equal(lateNote(JEUDI), "Jusqu'à 4 h du matin, « aujourd'hui » reste jeudi.");
});

test("le repère d'une pesée corrigée n'est jamais la pesée elle-même", () => {
  const days = /** @type {any} */ ({ "2026-12-19": { weight: { kg: 63.9 } }, [MERCREDI]: { weight: { kg: 36.9 } } });
  assert.equal(weighNear(days, MERCREDI), 63.9);
  assert.equal(weighNear(days, "2026-12-19"), 36.9, "rien avant : celle d'après");
  assert.equal(weighNear({}, MERCREDI), null);
  assert.ok(weighCheck(36.9, weighNear(days, MERCREDI)));
  assert.equal(weighCheck(63.7, weighNear(days, MERCREDI)), null);
});

test("un repas d'un jour passé ne montre pas une heure inventée", () => {
  const at = T(MERCREDI, 12);
  assert.equal(mealSubline({ id: "a", at, label: "Pizza", by: "eleve", late: NOW }, "rien", TZ), "");
  assert.equal(mealSubline({ id: "a", at, label: "Pizza", by: "eleve", late: NOW, moment: "soir" }, "rien", TZ), "Soir");
  assert.equal(sp(mealSubline({ id: "a", at, label: "Pizza", by: "eleve" }, "rien", TZ)), "Midi · 12 h 00");
});

test("la séance à noter après coup : ce qui était prévu, en mots, corrigé d'un geste", () => {
  const w = demo(), p = E.pastPlan(w, { clientId: "julie", date: MERCREDI }, NOW), prog = E.programFor(w, "julie");
  assert.ok(p && prog);
  const item = (/** @type {string} */ id) => prog.sessions.flatMap(s => s.blocks.flatMap(b => b.items)).find(i => i.id === id) || null;
  const rows = lateRows(p.plan, p.log, item);
  const press = rows.find(r => r.name === "Presse à cuisses");
  assert.ok(press);
  assert.deepEqual([press.n, press.had, press.v.reps, press.v.kg, press.load, press.warm], [3, 0, 12, 67.5, true, false]);
  assert.equal(sp(rowText(press, "essentiel")), "3 séries de 12 répétitions à 67,5 kg");
  assert.equal(sp(rowText(press, "complet")), "3 × 12 × 67,5 kg");
  assert.equal(sp(rowText({ ...press, v: { reps: 12 } }, "essentiel")), "3 séries de 12 répétitions · poids pas noté");
  assert.equal(rowText(editedRow(press, { off: true }), "essentiel"), "Pas fait");
  assert.equal(sp(rowText(editedRow(press, { kg: 70, n: 2 }), "essentiel")), "2 séries de 12 répétitions à 70 kg");
  assert.equal(lateSets(rows).length, 17);
  assert.equal(lateSets(rows.map(r => (r.warm ? editedRow(r, { off: true }) : r))).length, 14);
  assert.equal(lateOdd(rows), null);
  assert.match(sp(lateOdd(rows.map(r => (r === press ? editedRow(r, { kg: 200 }) : r)))?.title), /^200 kg, vraiment \?$/);
  // Tout noter tel quel : la même séance que celle du moteur.
  const n = E.logPastSession(w, { clientId: "julie", date: MERCREDI, sets: lateSets(rows) }, NOW);
  assert.equal(E.daysOf(n, "julie")[MERCREDI].sessions[0].sets.length, 17);
});

/* ================= Dictée : quel jour ? ================= */

const O = { today: JEUDI, from: "2026-12-17", hour: 9, coachName: "Léa" };
/** Ce que la coupe comprend : [jour, sûr ou question, texte]. @param {string} t @param {any} [o] */
const cut = (t, o = {}) => { const r = splitDays(t, { ...O, ...o }); return r.plain ? "aujourd'hui" : r.parts.map(p => [p.date.slice(5), p.out || (p.sure ? "sûr" : `${p.ask} ${p.options.map(k => k.slice(5)).join(" ")}`), p.text, ...(p.moment ? [p.moment] : [])]); };

test("dictée : hier, avant-hier, lundi, il y a trois jours, le 21 : le jour dit, et ce qui le suit", () => {
  assert.equal(cut("Squat 3 séries de 8 à 60 kg, bien dormi"), "aujourd'hui");
  assert.equal(cut("Ce matin squat 3x8 à 60, et cette nuit mal dormi"), "aujourd'hui");
  assert.deepEqual(cut("Hier j'ai fait ma séance, squat 3 séries de 8 à 60 kg, développé couché 4 fois 6"), [["12-23", "sûr", "j'ai fait ma séance, squat 3 séries de 8 à 60 kg, développé couché 4 fois 6"]]);
  assert.deepEqual(cut("Avant-hier j'ai mangé une pizza entière"), [["12-22", "sûr", "j'ai mangé une pizza entière"]]);
  assert.deepEqual(cut("hier soir pizza et salade"), [["12-23", "sûr", "mangé pizza et salade", "soir"]]);
  assert.deepEqual(cut("lundi j'ai fait ma séance"), [["12-21", "sûr", "j'ai fait ma séance"]]);
  assert.deepEqual(cut("jeudi dernier j'ai couru 5 km"), [["12-17", "sûr", "j'ai couru 5 km"]]);
  assert.deepEqual(cut("il y a trois jours j'ai fait 5 km de course"), [["12-21", "sûr", "j'ai fait 5 km de course"]]);
  assert.deepEqual(cut("mercredi 23 décembre footing 30 minutes"), [["12-23", "sûr", "footing 30 minutes"]]);
  assert.deepEqual(cut("le 21 squat 3x8 à 60"), [["12-21", "sûr", "squat 3x8 à 60"]]);
  assert.deepEqual(cut("pesée d'hier 63,9"), [["12-23", "sûr", "pesée 63,9"]]);
  assert.deepEqual(cut("la nuit de lundi à mardi j'ai mal dormi"), [["12-22", "sûr", "j'ai mal dormi"]]);
});

test("dictée : plusieurs jours dans une phrase, dits avant ou après", () => {
  assert.deepEqual(cut("Hier squat 3x8 à 60, avant-hier pizza, et ce matin pesée 63,9"), [["12-23", "sûr", "squat 3x8 à 60"], ["12-22", "sûr", "pizza"], ["12-24", "sûr", "pesée 63,9"]]);
  assert.deepEqual(cut("squat 3x8 hier et bench 4x6 lundi"), [["12-23", "sûr", "squat 3x8"], ["12-21", "sûr", "bench 4x6"]]);
  assert.deepEqual(cut("J'ai fait ma séance hier"), [["12-23", "sûr", "J'ai fait ma séance"]]);
  assert.deepEqual(cut("J'ai fait ma séance. C'était hier."), [["12-23", "sûr", "J'ai fait ma séance"]]);
  assert.deepEqual(cut("J'ai fait squat 3x8, développé couché 4x6, c'était hier"), [["12-23", "sûr", "J'ai fait squat 3x8, développé couché 4x6"]]);
  assert.deepEqual(cut("lundi et mercredi j'ai fait ma séance"), [["12-21", "sûr", "j'ai fait ma séance"], ["12-23", "sûr", "j'ai fait ma séance"]]);
  assert.deepEqual(cut("bien dormi, pizza hier soir"), [["12-24", "sûr", "bien dormi"], ["12-23", "sûr", "mangé pizza", "soir"]]);
  // La dictée du téléphone, sans ponctuation.
  assert.deepEqual(cut("hier j'ai fait ma séance squat 3 séries de 8 à 60 kilos développé couché 4 fois 6 à 40 et ce matin je me suis pesée 63,9"),
    [["12-23", "sûr", "j'ai fait ma séance squat 3 séries de 8 à 60 kilos développé couché 4 fois 6 à 40"], ["12-24", "sûr", "je me suis pesée 63,9"]]);
  assert.equal(splitDays("Hier rien. Aujourd'hui squat 3x8 à 60", O).parts[0].text, "squat 3x8 à 60", "« hier rien » n'est pas donné à lire comme d'aujourd'hui");
});

test("dictée : pas sûr du jour, la question est posée, les jours possibles d'abord", () => {
  assert.deepEqual(cut("mal dormi hier"), [["12-24", "nuit 12-24 12-23", "mal dormi"]], "cette nuit, ou celle d'avant ?");
  assert.deepEqual(cut("hier soir j'ai mal dormi"), [["12-24", "nuit 12-24 12-23", "j'ai mal dormi"]]);
  assert.deepEqual(cut("J'ai fait la séance de lundi"), [["12-21", "seance 12-21 12-24", "J'ai fait la séance"]], "faite lundi, ou rattrapée aujourd'hui ?");
  assert.equal(cut("ce matin j'ai fait la séance de lundi"), "aujourd'hui");
  assert.deepEqual(cut("jeudi j'ai couru 5 km"), [["12-24", "jour 12-24 12-17", "j'ai couru 5 km"]], "un jeudi : aujourd'hui, ou il y a une semaine ?");
  assert.deepEqual(cut("ce week-end j'ai couru 10 km"), [["12-19", "jour 12-19 12-20", "j'ai couru 10 km"]]);
  // Une nuit et une pesée dites après « hier » sont souvent de ce matin.
  assert.deepEqual(cut("Hier j'ai fait ma séance. Squat 3 séries de 8 à 60. Bien dormi. Pesée 63,9."),
    [["12-23", "sûr", "j'ai fait ma séance. Squat 3 séries de 8 à 60"], ["12-24", "jour 12-24 12-23", "Bien dormi. Pesée 63,9"]]);
  assert.deepEqual(cut("Squat 3x8, développé couché 4x6 hier"), [["12-23", "jour 12-23 12-24", "Squat 3x8"], ["12-23", "sûr", "développé couché 4x6"]]);
  // Entre minuit et 4 h, la journée de l'app n'est pas finie.
  assert.deepEqual(cut("hier j'ai fait ma séance", { today: MERCREDI, from: "2026-12-16", hour: 1 }), [["12-23", "jour 12-23 12-22", "j'ai fait ma séance"]]);
});

test("dictée : ce qui n'est pas un jour à noter", () => {
  for (const t of ["mal au genou depuis lundi, 5 sur 10", "mieux qu'hier, bien dormi", "dis à mon coach que je serai absente lundi", "4 séries de développé couché, le 10 à 60 kg", "comme lundi, squat 3x8 à 60", ""]) assert.equal(cut(t), "aujourd'hui", t);
  assert.deepEqual(cut("Hier séance faite. Dis à Léa que lundi je ne peux pas."), [["12-23", "sûr", "séance faite"], ["12-24", "sûr", "Dis à Léa que lundi je ne peux pas"]]);
  assert.deepEqual(cut("le 2 décembre squat 3x8 à 60"), [["12-02", "vieux", "squat 3x8 à 60"]]);
  assert.deepEqual(cut("demain je cours 5 km"), [["12-24", "futur", "demain je cours 5 km"]]);
  // Le 1er janvier et le changement d'année.
  assert.deepEqual(cut("hier squat 3x8 à 60, le 30 pizza", { today: "2027-01-01", from: "2026-12-25" }), [["12-31", "sûr", "squat 3x8 à 60"], ["12-30", "sûr", "pizza"]]);
});

test("dictée : comme on parle : en deux temps, un renvoi n'est pas un jour, un poids tout seul", () => {
  const done = (/** @type {string} */ t) => /** @type {any} */ (localDictee(t, /** @type {any} */ (dicteeCtx(demo(), "julie", NOW)))).actions.map((/** @type {any} */ x) => (x.type === "poids" ? `poids ${x.kg}` : x.type)).join(", ");
  assert.deepEqual(cut("Ma séance, je l'ai faite hier"), [["12-23", "sûr", "Ma séance, je l'ai faite"]]);
  assert.deepEqual(cut("J'ai loupé ma séance de lundi, je l'ai faite mardi"), [["12-22", "sûr", "J'ai loupé ma séance de lundi, je l'ai faite"]]);
  assert.deepEqual(cut("j'ai fait hier la séance prévue lundi"), [["12-23", "sûr", "j'ai fait la séance prévue lundi"]]);
  // Le jour où elle était prévue n'est pas celui où elle a été faite.
  for (const t of ["La séance que je devais faire hier, je l'ai faite ce matin", "Ma séance était prévue hier mais je l'ai faite aujourd'hui", "On est jeudi et j'ai fait ma séance"]) assert.equal(cut(t), "aujourd'hui", t);
  // Le jour dit juste avant : une pesée est de ce jour-là ; une nuit se demande toujours.
  assert.deepEqual(cut("Hier, 64,2 sur la balance"), [["12-23", "sûr", "64,2 sur la balance"]]);
  assert.deepEqual(cut("Hier, mal dormi"), [["12-24", "nuit 12-24 12-23", "mal dormi"]]);
  for (const t of ["Ma séance, je l'ai faite", "Ma séance elle est finie", "J'ai loupé ma séance de lundi, je l'ai faite"]) assert.equal(done(t), "seance_faite", t);
  for (const t of ["Ma séance, je l'ai pas faite", "Ma séance de mercredi, je ne l'ai pas encore faite"]) assert.ok(!/seance_faite/.test(done(t)), t);
  assert.deepEqual(["64,2 kg", "64,2 sur la balance", "64,1 à jeun", "je pesais 64,3"].map(done), ["poids 64.2", "poids 64.2", "poids 64.1", "poids 64.3"]);
  assert.ok(!/poids/.test(done("Presse à cuisses 3x10, 60 kg")), "une charge n'est pas une pesée");
});

/* ================= Dictée : noter au bon jour ================= */

/** Comme l'écran, sans IA : couper, lire chaque morceau avec la séance de son jour, réunir. @param {any} w @param {string} text */
function read(w, text) {
  const ctx = dicteeCtx(w, "julie", NOW);
  assert.ok(ctx);
  const s = splitDays(text, { ...O, coachName: "Léa" });
  const reads = s.parts.map(p => {
    const c = p.date === JEUDI ? ctx : dicteeCtx(w, "julie", NOW, p.date) || ctx;
    const l = /** @type {any} */ (localDictee(p.text, /** @type {any} */ (c)));
    return { actions: validateActions(l.actions, /** @type {any} */ (c)).ok, rejected: l.rejected || [], reply: "", ai: false };
  });
  return joinReads(text, ctx, s.parts, reads, s.plain);
}
/** @param {any} w @param {any} res */
const note = (w, res) => applyActionsReport(w, { clientId: "julie", date: JEUDI, text: res.text }, dated(res.actions), NOW);
/** @param {any} w @param {string} k */
const day = (w, k) => E.daysOf(w, "julie")[k] || /** @type {any} */ ({});

test("dictée : « hier j'ai fait ma séance… avant-hier soir pizza… ce matin 63,9 » : chaque chose à son jour, rien de plus aujourd'hui", () => {
  const w = demo(), res = read(w, "Hier j'ai fait ma séance, presse 3 séries de 12 à 70 kg, effort 7. Avant-hier soir pizza. Et ce matin pesée 63,9");
  assert.deepEqual(dayGroups(res.actions, JEUDI).map(g => [g.day.date, g.ids.map(i => res.actions[i].type)]), [[MARDI, ["repas"]], [MERCREDI, ["seance_faite", "serie"]], [JEUDI, ["poids"]]]);
  const r = note(w, res);
  assert.deepEqual(r.skipped, []);
  const log = day(r.world, MERCREDI).sessions[0];
  assert.deepEqual([log.status, log.late, log.sets.length, log.sets[0].kg, log.rpe], ["faite", NOW, 3, 70, 7]);
  assert.deepEqual(r.past, [{ date: MERCREDI, name: log.name, blank: false }]);
  assert.deepEqual([day(r.world, MARDI).meals[0].label, day(r.world, MARDI).meals[0].moment], ["Pizza", "soir"]);
  assert.equal(day(r.world, JEUDI).weight.kg, 63.9);
  assert.equal((day(r.world, JEUDI).sessions || []).length, 0, "aucune séance commencée aujourd'hui");
  assert.equal((day(r.world, JEUDI).meals || []).length, 0);
  assert.equal(E.sessionInProgress(r.world, "julie", NOW), null);
  assert.equal(E.agendaFor(r.world, "julie", NOW)?.days.find(d => d.date === MERCREDI)?.status, "faite");
});

test("dictée : corriger une pesée fausse d'hier ne se compare pas à cette pesée fausse", () => {
  const w = E.logWeight(E.logWeight(demo(), { clientId: "julie", date: MARDI, kg: 64 }, NOW), { clientId: "julie", date: MERCREDI, kg: 57.4 }, NOW);
  const res = read(w, "Hier 64,2 kg"), a = res.actions[0], ctx = ctxOn(a, /** @type {any} */ (res.ctx));
  assert.deepEqual([a.type, /** @type {any} */ (a).kg, a.day?.date, ctx.date], ["poids", 64.2, MERCREDI, MERCREDI], "la question part du jour de la ligne");
  assert.equal(doubtOf(a, { w, clientId: "julie", ctx, numbers: true }), null, "comparée à mardi : rien à demander");
  assert.equal(day(note(w, res).world, MERCREDI).weight.kg, 64.2);
});

test("dictée : la bonne séance se reconnaît à ses exercices ; le reste est hors programme, à ce jour-là", () => {
  const w = demo();
  // Mercredi, l'app attendait la séance B ; les exercices dits sont ceux de la C.
  const c = E.programFor(w, "julie")?.sessions.find(s => s.name === "Séance C");
  const own = (c?.blocks || []).filter(b => b.type !== "mobilite").flatMap(b => b.items).slice(0, 2);
  const other = E.programFor(w, "julie")?.sessions.filter(s => s !== c).flatMap(s => s.blocks.flatMap(b => b.items.map(i => i.exerciseId))) || [];
  const mine = own.filter(i => !other.includes(i.exerciseId));
  assert.ok(mine.length, "un exercice propre à la séance C");
  const r = applyActionsReport(w, { clientId: "julie", date: JEUDI }, [
    { type: "serie", exercise: mine[0].name, exerciseId: mine[0].exerciseId, sets: 2, reps: 10, date: MERCREDI },
    { type: "serie", exercise: "Course à pied", exerciseId: "course", m: 5000, date: MERCREDI },
  ].map(a => /** @type {any} */ (a)), NOW);
  assert.equal(day(r.world, MERCREDI).sessions[0].name, "Séance C");
  assert.deepEqual(day(r.world, MERCREDI).free.map((/** @type {any} */ f) => f.name), ["Course à pied"]);
  assert.deepEqual(r.applied.map(a => [a.session || "", !!a.free]), [["Séance C", false], ["", true]]);
  assert.equal(day(r.world, JEUDI).free, undefined);
  // Une course seule ne dit pas que la séance du programme est faite.
  const run = note(w, read(w, "hier j'ai couru 5 km"));
  assert.equal((day(run.world, MERCREDI).sessions || []).length, 0);
  assert.equal(day(run.world, MERCREDI).free.length, 1);
});

test("dictée : « j'ai fait ma séance hier », sans détail : faite, sans les chiffres ; déjà notée : on le dit", () => {
  const w = demo(), res = read(w, "J'ai fait ma séance hier"), r = note(w, res);
  assert.deepEqual(r.past, [{ date: MERCREDI, name: "Séance B", blank: true }]);
  assert.equal(day(r.world, MERCREDI).sessions[0].sets.length, 0);
  // Les chiffres viennent après : la même séance.
  const more = note(r.world, read(r.world, "hier presse 3 séries de 12 à 70 kg"));
  assert.deepEqual(day(more.world, MERCREDI).sessions.map((/** @type {any} */ l) => l.sets.length), [3]);
  const again = note(more.world, read(more.world, "J'ai fait ma séance hier"));
  assert.equal(again.world, more.world);
  assert.match(again.skipped[0].why, /déjà notée ce jour-là/);
  assert.equal(note(w, read(w, "hier je n'ai pas fait ma séance")).world, w);
});

test("dictée : une douleur d'hier va à hier, avec ses mots ; sans note, elle est demandée avec son jour", () => {
  const w = demo(), res = read(w, "Hier mal au genou 6 sur 10 en descendant les escaliers. Et ce matin bien dormi"), r = note(w, res);
  assert.deepEqual([day(r.world, MERCREDI).readiness.pain.zone, day(r.world, MERCREDI).readiness.pain.score], ["genou", 6]);
  assert.match(day(r.world, MERCREDI).readiness.pain.note, /escaliers/);
  assert.equal(E.painOf(day(r.world, JEUDI).readiness), null);
  const later = read(w, "hier mal au genou, et ce matin bien dormi");
  assert.deepEqual(ratesOf(later).map(p => [p.zone, p.day?.date]), [["genou", MERCREDI]]);
});

test("dictée laissée hier soir et notée ce matin : elle reste à hier", () => {
  const w = demo(), res = read(w, "Presse 3 séries de 12 à 70 kg, pizza");
  assert.equal(res.parts, undefined, "un seul jour : rien ne change à l'écran");
  const r = applyActionsReport(w, { clientId: "julie", date: MERCREDI, text: res.text }, dated(res.actions), NOW);
  assert.equal(day(r.world, MERCREDI).sessions[0].sets.length, 3);
  assert.equal((day(r.world, JEUDI).sessions || []).length, 0);
});

test("dictée : un message au coach dit d'hier porte son jour ; trop loin ou à venir, rien n'est noté", () => {
  const w = demo();
  const r = applyActionsReport(w, { clientId: "julie", date: JEUDI }, [/** @type {any} */ ({ type: "note_coach", text: "Mal aux jambes.", date: MERCREDI })], NOW);
  assert.equal(r.world.messages.slice(-1)[0].text, "Mercredi 23 décembre : Mal aux jambes.");
  for (const [date, why] of [["2026-12-16", /sept derniers jours/], ["2026-12-25", /pas encore passé/]]) {
    const x = applyActionsReport(w, { clientId: "julie", date: JEUDI }, [/** @type {any} */ ({ type: "poids", kg: 64, date })], NOW);
    assert.equal(x.world, w);
    assert.match(x.skipped[0].why, /** @type {RegExp} */ (why));
  }
});

/* ================= Fuseau : seulement le téléphone de l'élève ================= */

test("le fuseau suit le téléphone de l'élève, jamais celui du coach qui regarde la démo partagée", () => {
  const w = simulate({ seed: 7, now: NOW });
  const shared = { ...w, me: { clientId: "julie" } };
  assert.equal(followPhone(shared, "demo", "Asia/Tokyo", NOW), shared);
  const solo = { ...shared, coach: null, ns: /** @type {'solo'} */ ("solo") };
  const moved = followPhone(solo, "solo", "Asia/Tokyo", NOW);
  assert.equal(E.clientOf(moved, "julie")?.timezone, "Asia/Tokyo");
  assert.deepEqual(E.clientOf(moved, "julie")?.tzBefore, [{ tz: TZ, to: NOW }]);
  const invited = { ...shared, clients: [{ ...shared.clients[0], id: "inv-1" }], me: { clientId: "inv-1" } };
  assert.equal(E.clientOf(followPhone(invited, "demo", "Asia/Tokyo", NOW), "inv-1")?.timezone, "Asia/Tokyo");
  assert.equal(followPhone(solo, "solo", undefined, NOW), solo);
});

test("plusieurs repas d'un même jour passé, chacun à son moment : « hier midi riz poulet, hier soir pizza » (RB-04)", () => {
  /** @param {string} text */
  const meals = text => {
    const w = demo(), s = splitDays(text, { ...O, coachName: "Léa" });
    const reads = s.parts.map(p => { const c = /** @type {any} */ (dicteeCtx(w, "julie", NOW, p.date)), l = localDictee(p.text, c), v = validateActions(l.actions || [], c); return { text: p.text, ctx: c, actions: v.ok, rejected: [...(l.rejected || []), ...v.rejected], reply: "", ai: false }; });
    const r = joinReads(text, /** @type {any} */ (dicteeCtx(w, "julie", NOW, JEUDI)), s.parts, reads, s.plain);
    return { list: r.actions.filter(a => a.type === "repas").map((/** @type {any} */ a) => `${a.day ? a.day.date.slice(5) : "auj."} ${a.moment || "?"} ${a.label}`), lost: r.rejected.length };
  };
  assert.deepEqual(meals("hier midi riz poulet, hier soir pizza"), { list: ["12-23 midi Riz poulet", "12-23 soir Pizza"], lost: 0 });
  assert.deepEqual(meals("hier matin yaourt, hier midi j'ai mangé du riz et du poulet, hier soir pizza"), { list: ["12-23 matin Yaourt", "12-23 midi Du riz et du poulet", "12-23 soir Pizza"], lost: 0 });
  // Une seule assiette, dite en deux morceaux ; un repas sans moment ne prend pas celui du suivant.
  assert.deepEqual(meals("hier soir pizza et salade").list, ["12-23 soir Pizza et salade"]);
  assert.deepEqual(meals("hier au goûter un cookie, hier soir une soupe").list, ["12-23 ? Au goûter un cookie", "12-23 soir Une soupe"]);
});
