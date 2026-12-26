// @ts-check
// VC-07 (b) : après une assignation par erreur, « Revenir à « Full body débutant » (semaine 6) ». Le programme d'avant, ses
// réglages, sa semaine ; l'histoire intacte ; l'élève prévenu.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { tsAt, addDays } from "../../src/lib/dates.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Client} Client */
/** @typedef {import("../../src/lib/types.js").Program} Program */
const MON = "2026-12-21", TZ = "Europe/Paris";
/** @param {string} k @param {number} [h] @param {number} [m] */
const T = (k, h = 9, m = 0) => tsAt(k, h, m, TZ);
const NOW = T(MON, 9, 30);
const W = E.syncWorld(simulate({ seed: 20261220, now: NOW }), NOW);
const WRONG = "prg_coach_hautbas";
/** @param {World} w @param {string} id */
const C = (w, id) => /** @type {Client} */ (E.clientOf(w, id));
/** @param {World} w @param {string} id */
const P = (w, id) => /** @type {Program} */ (E.programFor(w, id));
/** @param {World} w */
const last = w => w.messages[w.messages.length - 1];
/** Sans les messages : ce qui doit être identique après un aller et retour, dans n'importe quel ordre. @param {World} w */
const bare = w => JSON.stringify({ ...w, messages: [], rev: 0 }, (_, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
/** @param {World} w @param {string} id @param {number} now @param {string} from @param {string} to */
const days = (w, id, now, from, to) => (E.agendaFor(w, id, now)?.days || []).filter(d => d.date >= from && d.date <= to);
/** Par erreur, le lundi à 10 h. @param {World} w @param {string} id @param {number} [at] */
const oops = (w, id, at = T(MON, 10)) => E.assignProgram(w, { templateId: WRONG, clientIds: [id] }, at);

test("revenu le jour même : exactement l'état d'avant, et deux lignes de plus dans le fil", () => {
  const w = oops(W, "julie"), list = E.programsBefore(w, "julie", T(MON, 11));
  assert.deepEqual(list, [{ programId: "prg_julie", name: "Full body débutant", leftOn: MON, week: 6, weeks: 10, over: false, replaces: { name: "Haut / Bas 4 jours", kept: false }, next: null }]);
  const n = E.backToProgram(w, { clientId: "julie", programId: "prg_julie" }, T(MON, 11));
  assert.equal(bare(n), bare(W));
  assert.equal(n.messages.length, W.messages.length + 2);
  assert.deepEqual([last(n).clientId, last(n).kind, last(n).text], ["julie", "evenement",
    "Léa te remet ton programme d'avant : Full body débutant (3 séances par semaine). Tu le reprends à ta prochaine séance, là où tu en étais (semaine 6 sur 10)."]);
  assert.deepEqual(E.programsBefore(n, "julie", T(MON, 12)), [], "rien à reprendre : le programme assigné par erreur n'a laissé aucune trace");
  assert.equal(E.backToProgram(n, { clientId: "julie", programId: "prg_julie" }, T(MON, 12)), n);
  // Le même modèle réassigné après la séance du matin : elle a été faite avec le programme d'avant, rien n'est commencé.
  const s2 = P(W, "julie").sessions[1], it = s2.blocks.flatMap(b => b.items || [])[3], set = { clientId: "julie", logId: "l1", itemId: it.id, exerciseId: it.exerciseId, set: 1, reps: 10, kg: 65 };
  const by = E.logSessionForClient(W, { clientId: "julie" }, T(MON, 9, 45)), run = E.finishSession(E.logSet(E.startSession(W, { clientId: "julie", id: "l1", sessionId: s2.id }, T(MON, 9, 35)), set, T(MON, 9, 40)), { clientId: "julie", rpe: 6 }, T(MON, 9, 55));
  assert.equal(E.daysOf(run, "julie")[MON].sessions[0].status, "faite");
  for (const m of [by, run]) {
    const x = E.assignProgram(m, { templateId: "tpl-fullbody-debutant", clientIds: ["julie"] }, T(MON, 10));
    assert.deepEqual(E.programsBefore(x, "julie", T(MON, 11)).map(y => y.replaces), [{ name: "Full body débutant", kept: false }]);
    assert.equal(bare(E.backToProgram(x, { clientId: "julie", programId: "prg_julie" }, T(MON, 11))), bare(m));
  }
  // Commencée avant, finie après : avec celui d'avant. Notée par le coach juste après l'assignation : avec le nouveau.
  const again = (/** @type {World} */ m) => E.assignProgram(m, { templateId: "tpl-fullbody-debutant", clientIds: ["julie"] }, T(MON, 10)), kept = (/** @type {World} */ m) => E.programsBefore(m, "julie", T(MON, 11))[0].replaces?.kept;
  const across = E.finishSession(again(E.logSet(E.startSession(W, { clientId: "julie", id: "l1", sessionId: s2.id }, T(MON, 9, 35)), set, T(MON, 9, 40))), { clientId: "julie", rpe: 6 }, T(MON, 10, 30));
  assert.deepEqual([kept(across), kept(E.logSessionForClient(again(W), { clientId: "julie" }, T(MON, 10, 20)))], [false, true]);
});

test("revenu plus tard : sa semaine et ses réglages ; ces jours-là, rien de prévu, de manqué ni de décalé, et la fin recule d'autant", () => {
  // Un réglage du coach pour Julie, avant l'erreur.
  const p0 = P(W, "julie"), it0 = p0.sessions[0].blocks.flatMap(b => b.items || [])[0];
  const W1 = E.updateProgram(W, { program: { ...p0, sessions: p0.sessions.map((s, i) => (i ? s : { ...s, blocks: s.blocks.map(b => ({ ...b, items: (b.items || []).map(it => (it.id === it0.id ? { ...it, note: "Talon surélevé" } : it)) })) })) } }, T(MON, 9, 40));
  const w = oops(W1, "julie"), ends = E.programProgress(W1, "julie", NOW)?.endsOn || "";
  for (const [day, n] of /** @type {[string, number][]} */ ([["2026-12-22", 1], ["2026-12-28", 7], ["2027-01-12", 22]])) {
    const now = T(day, 9), s = E.syncWorld(w, now);
    assert.equal(E.programProgress(s, "julie", now)?.weeks, 12, "le programme de l'erreur");
    assert.deepEqual(E.programsBefore(s, "julie", now).map(x => [x.programId, x.week]), [["prg_julie", 6]], day);
    const b = E.backToProgram(s, { clientId: "julie", programId: "prg_julie" }, now), pp = E.programProgress(b, "julie", now);
    assert.deepEqual([P(b, "julie").id, pp?.week, pp?.endsOn], ["prg_julie", 6, addDays(ends, n)], day);
    assert.ok(JSON.stringify(P(b, "julie")).includes("Talon surélevé"));
    assert.equal(P(b, "julie"), P(W1, "julie"), "la copie n'est pas réécrite");
    assert.equal(b.days, s.days, "aucune journée réécrite");
    const away = days(b, "julie", now, MON, addDays(day, -1));
    assert.ok(away.length === n && away.every(d => d.kind === "repos" && !d.paused), JSON.stringify(away));
    assert.deepEqual(days(b, "julie", now, addDays(MON, -14), addDays(MON, -1)), days(W1, "julie", T(MON, 10), addDays(MON, -14), addDays(MON, -1)), "l'histoire d'avant se lit comme avant");
    assert.deepEqual(E.plannedIn(C(b, "julie"), P(b, "julie"), E.daysOf(b, "julie"), MON, addDays(day, -1), day), { planned: 0, missed: [] });
    // La séance qui l'attendait l'attend encore.
    const next = days(b, "julie", now, day, addDays(day, 7)).find(d => d.kind === "seance");
    assert.equal(next?.name, "Séance B");
    // Rien d'inventé ensuite : ni « décalée », ni « sautée » pour ces jours-là.
    const y = E.syncWorld(b, now + 60000);
    assert.deepEqual(y.decisions.filter(d => d.clientId === "julie" && d.data?.date >= MON && d.data?.date < day), []);
    // La copie de l'erreur, jamais commencée, s'en va.
    assert.equal(b.programs.filter(p => p.clientId === "julie").length, W1.programs.filter(p => p.clientId === "julie").length);
  }
});

test("le programme de l'erreur a servi : ses séances restent, le retour est proposé dans l'autre sens, et on peut faire l'aller et retour", () => {
  let w = oops(W, "julie");
  const hb = P(w, "julie");
  w = E.logSessionForClient(E.syncWorld(w, T("2026-12-22", 8)), { clientId: "julie", sessionId: hb.sessions[0].id }, T("2026-12-22", 19)); // mardi : une séance avec lui
  assert.ok(E.daysOf(w, "julie")["2026-12-22"].sessions.length === 1);
  const thu = T("2026-12-24", 9), s = E.syncWorld(w, thu);
  assert.deepEqual(E.programsBefore(s, "julie", thu)[0].replaces, { name: hb.name, kept: true });
  const b = E.backToProgram(s, { clientId: "julie", programId: "prg_julie" }, thu), c = C(b, "julie");
  assert.deepEqual((c.pastPrograms || []).slice(-1), [{ programId: hb.id, from: MON, to: "2026-12-23", schedule: { mode: "fixe", days: [1, 2, 4, 5] }, aside: true }]);
  assert.deepEqual(days(b, "julie", thu, MON, "2026-12-23").map(d => d.status), ["repos", "faite", "repos"]);
  // Ces jours-là se lisent encore avec lui : une séance oubliée de mercredi se note dans ses séances.
  assert.deepEqual(["2026-12-20", MON, "2026-12-23", "2026-12-24"].map(k => E.programOn(b, "julie", k)?.id), ["prg_julie", hb.id, hb.id, "prg_julie"]);
  // Assiduité : jugée avec son rythme dès la première séance (mardi), pas avant.
  assert.deepEqual(E.plannedIn(c, P(b, "julie"), E.daysOf(b, "julie"), MON, "2026-12-23", "2026-12-24"), { planned: 1, missed: [] });
  // L'autre sens, une semaine plus tard : il reprend à sa semaine à lui, et l'histoire se range sans trou ni doublon.
  const next = T("2026-12-31", 9), s2 = E.syncWorld(b, next), back = E.programsBefore(s2, "julie", next);
  assert.deepEqual(back.map(x => [x.programId, x.week, x.leftOn]), [[hb.id, 1, "2026-12-24"]]);
  const r = E.backToProgram(s2, { clientId: "julie", programId: hb.id }, next);
  assert.deepEqual(C(r, "julie").pastPrograms?.slice(-2).map(e => [e.programId, e.from, e.to, !!e.aside]), [["prg_julie", "2026-11-11", "2026-12-20", false], ["prg_julie", "2026-12-24", "2026-12-30", true]]);
  assert.equal(E.programProgress(r, "julie", next)?.week, 1, "trois jours seulement ont compté pour lui");
  // Puis un vrai nouveau cycle : chaque jour a son programme.
  const f = E.assignProgram(E.syncWorld(r, T("2027-01-04", 9)), { templateId: "tpl-fullbody-debutant", clientIds: ["julie"] }, T("2027-01-04", 9));
  assert.deepEqual(C(f, "julie").pastPrograms?.slice(-4).map(e => [e.programId, e.from, e.to]),
    [["prg_julie", "2026-11-11", "2026-12-20"], [hb.id, MON, "2026-12-23"], ["prg_julie", "2026-12-24", "2026-12-30"], [hb.id, "2026-12-31", "2027-01-03"]]);
  for (const [k, id] of [["2026-12-18", "prg_julie"], ["2026-12-22", hb.id], ["2026-12-28", "prg_julie"], ["2027-01-02", hb.id]]) assert.equal(E.programOn(f, "julie", k)?.id, id, k);
});

test("en présentiel : la séance que personne n'a notée attend toujours sa réponse, avec le vrai programme, et se compte une fois", () => {
  const w = oops(W, "gerard"), wed = T("2026-12-23", 9), s = E.syncWorld(w, wed);
  assert.deepEqual(E.programsBefore(s, "gerard", wed).map(x => [x.name, x.week]), [["Mobilité et dos", 3]], "pas le cycle d'avant, fini le 5 décembre");
  const wrong = E.unnotedOpen(s, C(s, "gerard"), wed).map(u => u.name);
  const b = E.backToProgram(s, { clientId: "gerard", programId: E.programsBefore(s, "gerard", wed)[0].programId }, wed);
  /** Les questions de Gérard dans la file, seules ou groupées avec d'autres. @param {World} x */
  const asked = x => E.queue(x, wed).flatMap(k => (k.ref?.kind === "absences" ? k.ref.items || [] : k.ref?.kind === "absence" ? [{ clientId: k.clientId, date: k.ref.date }] : [])).filter((/** @type {any} */ i) => i.clientId === "gerard").map((/** @type {any} */ i) => i.date);
  assert.deepEqual(asked(b), [MON, "2026-12-22"], "les questions de lundi et de mardi restent posées");
  assert.ok(wrong.length > 0 && !wrong.includes("Posture et épaules"));
  // Lundi n'est pas un de ses jours, mais l'app l'annonçait avec le programme de l'erreur : elle a pu avoir lieu (V5C-01).
  assert.deepEqual(E.unnotedOpen(b, C(b, "gerard"), wed).map(u => [u.date, u.name]), [[MON, "Haut A"], ["2026-12-22", "Posture et épaules"]]);
  assert.equal(P(b, "gerard").id, "prg_gerard");
  const pays = (/** @type {World} */ x) => (C(x, "gerard").billing?.payments || []).filter(p => p.of === "2026-12-22" && p.status !== "annule").map(p => p.amount);
  const n = E.logSessionForClient(b, { clientId: "gerard", date: "2026-12-22" }, wed), log = E.daysOf(n, "gerard")["2026-12-22"].sessions[0];
  assert.equal(log.name, "Posture et épaules");
  assert.deepEqual([pays(b), pays(n), pays(E.syncWorld(n, wed + 60000))], [[], [55], [55]]);
  assert.deepEqual(asked(n), [MON]);
  // Un vrai nouveau programme ensuite : la question resterait posée aussi.
  const x = E.assignProgram(b, { templateId: "tpl-fullbody-debutant", clientIds: ["gerard"] }, T("2026-12-23", 10));
  assert.deepEqual(E.unnotedOpen(x, C(x, "gerard"), T("2026-12-24", 9)).filter(u => u.date === "2026-12-22").map(u => u.name), ["Posture et épaules"]);
  assert.equal(E.programOn(x, "gerard", "2026-12-22")?.id, "prg_gerard");
});

test("le cycle suivant que l'erreur avait remplacé revient, à la fin du programme ou à sa date", () => {
  const w0 = E.assignProgram(W, { templateId: "tpl-haut-bas", clientIds: ["julie"], start: "apres_actuel", id: "prg_suite" }, T(MON, 9, 45));
  assert.equal(C(w0, "julie").nextProgram?.startsOn, "2027-01-20");
  const w = oops(w0, "julie");
  assert.equal(C(w, "julie").nextProgram, undefined);
  assert.equal(bare(E.backToProgram(w, { clientId: "julie", programId: "prg_julie" }, T(MON, 11))), bare(w0), "le jour même : tout revient tel quel");
  const thu = T("2026-12-24", 9), s = E.syncWorld(w, thu);
  assert.deepEqual(E.programsBefore(s, "julie", thu)[0].next, { name: "Haut / Bas", startsOn: "2027-01-23" });
  const b = E.backToProgram(s, { clientId: "julie", programId: "prg_julie" }, thu);
  assert.deepEqual(C(b, "julie").nextProgram, { programId: "prg_suite", startsOn: "2027-01-23" }, "il suit la fin, qui a reculé de trois jours");
  assert.equal(E.todayOf(C(b, "julie"), /** @type {any} */ (b.programs.find(p => p.id === "prg_suite")).assignedAt), "2027-01-23");
  assert.match(last(b).text || "", /Le programme suivant, Haut \/ Bas, commencera le samedi 23 janvier\.$/);
  // Placé à une date : il la garde, jamais avant demain.
  const fixed = oops(E.assignProgram(W, { templateId: "tpl-haut-bas", clientIds: ["julie"], start: "2026-12-28", id: "prg_suite" }, T(MON, 9, 45)), "julie");
  for (const [day, on] of [["2026-12-24", "2026-12-28"], ["2026-12-30", "2026-12-31"]]) {
    const now = T(day, 9), x = E.syncWorld(fixed, now);
    assert.equal(C(E.backToProgram(x, { clientId: "julie", programId: "prg_julie" }, now), "julie").nextProgram?.startsOn, on, day);
  }
  // Un autre cycle prévu depuis : c'est lui qui reste, l'ancien s'en va.
  const later = E.assignProgram(s, { templateId: "tpl-fullbody-debutant", clientIds: ["julie"], start: "2027-02-01", id: "prg_neuf" }, thu);
  const z = E.backToProgram(later, { clientId: "julie", programId: "prg_julie" }, thu);
  assert.deepEqual([C(z, "julie").nextProgram, z.programs.some(p => p.id === "prg_suite")], [{ programId: "prg_neuf", startsOn: "2027-02-01" }, false]);
});

test("« Démarrer maintenant » par erreur : le cycle redevient le suivant", () => {
  const w0 = E.assignProgram(W, { templateId: "tpl-haut-bas", clientIds: ["julie"], start: "apres_actuel", id: "prg_suite" }, T(MON, 9, 45));
  const w = E.startNextProgramNow(w0, { clientId: "julie" }, T(MON, 10));
  assert.equal(P(w, "julie").id, "prg_suite");
  assert.deepEqual(E.programsBefore(w, "julie", T(MON, 11)).map(x => [x.programId, x.replaces, x.next]), [["prg_julie", { name: "Haut / Bas", kept: true }, { name: "Haut / Bas", startsOn: "2027-01-20" }]]);
  assert.equal(bare(E.backToProgram(w, { clientId: "julie", programId: "prg_julie" }, T(MON, 11))), bare(w0));
});

test("proposé seulement quand il y a quelque chose à retrouver", () => {
  const ids = (/** @type {World} */ w, /** @type {string} */ id, /** @type {number} */ now) => E.programsBefore(w, id, now).map(x => x.programId);
  for (const c of W.clients) assert.deepEqual(ids(W, c.id, NOW), [], `${c.id} : un cycle qui s'est fini normalement ne se propose pas`);
  const w = oops(W, "julie");
  assert.deepEqual(ids(w, "julie", T("2027-01-18", 9)), ["prg_julie"]);
  assert.deepEqual(ids(w, "julie", T("2027-01-19", 9)), [], "quatre semaines après, c'est un nouveau cycle");
  assert.deepEqual(ids(E.setClientStatus(w, { clientId: "julie", status: "termine" }, T(MON, 12)), "julie", T(MON, 13)), []);
  // Erreur réparée en assignant le bon : ni commencé, ni adapté, le programme de l'erreur ne revient pas dans la liste.
  const fixed = E.assignProgram(E.syncWorld(w, T("2026-12-22", 9)), { templateId: "tpl-fullbody-debutant", clientIds: ["julie"] }, T("2026-12-22", 9));
  assert.deepEqual(ids(fixed, "julie", T("2026-12-22", 10)), ["prg_julie"]);
  // Deux erreurs de suite, la première adaptée par le coach : les deux sont là, la plus récente d'abord.
  const hb = P(w, "julie"), own = E.updateProgram(w, { program: { ...hb, name: "Haut / Bas de Julie" } }, T(MON, 11));
  const twice = E.assignProgram(own, { templateId: "tpl-seche-expert", clientIds: ["julie"] }, T(MON, 12));
  assert.deepEqual(E.programsBefore(twice, "julie", T(MON, 13)).map(x => [x.name, x.week]).sort(), [["Full body débutant", 6], ["Haut / Bas de Julie", 1]]);
  const back = E.backToProgram(twice, { clientId: "julie", programId: hb.id }, T(MON, 13));
  assert.equal(bare(back), bare(own), "un programme adapté ce matin se retrouve aussi");
  // Terminé : proposé tant que le suivant n'est pas commencé.
  const done = E.syncWorld(W, T("2027-01-25", 9)), after = oops(done, "julie", T("2027-01-25", 10));
  assert.deepEqual(E.programsBefore(after, "julie", T("2027-01-25", 11)).map(x => [x.programId, x.over]), [["prg_julie", true]]);
  const begun = E.logSessionForClient(after, { clientId: "julie" }, T("2027-01-25", 19));
  assert.deepEqual(ids(begun, "julie", T("2027-01-26", 9)), []);
});

test("pause et détour qui se croisent : chaque jour ne compte qu'une fois", () => {
  const w = oops(W, "julie"), at = (/** @type {string} */ k) => E.programProgress(W, "julie", T(k, 9))?.endsOn || "";
  // Assigné par erreur lundi, pause mercredi, retour au bon programme pendant la pause, reprise le 4 janvier.
  const p = E.setClientStatus(E.syncWorld(w, T("2026-12-23", 9)), { clientId: "julie", status: "en_pause" }, T("2026-12-23", 9));
  const b = E.backToProgram(p, { clientId: "julie", programId: "prg_julie" }, T("2026-12-26", 9));
  assert.deepEqual([E.programProgress(b, "julie", T("2026-12-26", 9))?.week, E.programProgress(b, "julie", T("2026-12-26", 9))?.paused], [6, true]);
  const r = E.setClientStatus(b, { clientId: "julie", status: "actif" }, T("2027-01-04", 9)), pp = E.programProgress(r, "julie", T("2027-01-04", 9));
  assert.deepEqual([pp?.week, pp?.endsOn], [6, addDays(at(MON), 14)], "deux semaines d'arrêt en tout, du 21 décembre au 4 janvier");
});

test("« Avec mon accord » : la hausse qui attendait le coach revient avec le programme", () => {
  let w = E.updateClient(W, { clientId: "mehdi", patch: { rules: { autoProgression: false } } }, NOW);
  const tue = T("2026-12-22", 18), plan = /** @type {any} */ (E.notedPlan(w, "mehdi", "2026-12-22", tue));
  w = E.logSessionForClient(w, { clientId: "mehdi", sets: plan.items.flatMap((/** @type {any} */ i) => i.sets.map((/** @type {any} */ s) => ({ itemId: i.itemId, exerciseId: i.exerciseId, reps: s.reps ? s.reps + 2 : undefined, kg: s.kg, sec: s.sec }))).map((/** @type {any} */ s) => Object.fromEntries(Object.entries(s).filter(e => e[1] !== undefined))) }, tue);
  const open = (/** @type {World} */ x) => x.decisions.filter(d => d.clientId === "mehdi" && d.status === "proposee" && d.data.date === "2026-12-22").map(d => [d.id, d.title]).sort();
  assert.ok(open(w).length > 0);
  const s = E.syncWorld(oops(w, "mehdi", T("2026-12-22", 20)), T("2026-12-23", 9));
  assert.deepEqual(open(s), []);
  const b = E.backToProgram(s, { clientId: "mehdi", programId: P(w, "mehdi").id }, T("2026-12-23", 9));
  assert.deepEqual(open(b), open(w));
  assert.deepEqual(open(E.syncWorld(b, T("2026-12-23", 10))), open(w));
  // Celle que le coach avait déjà refusée ne revient pas.
  const no = E.refuseDecision(w, { decisionId: open(w)[0][0] }, T("2026-12-22", 19));
  const r = E.backToProgram(E.syncWorld(oops(no, "mehdi", T("2026-12-22", 20)), T("2026-12-23", 9)), { clientId: "mehdi", programId: P(w, "mehdi").id }, T("2026-12-23", 9));
  assert.deepEqual(open(r), open(w).slice(1));
});

test("élève seul ou coach sans prénom : la phrase reste vraie ; entrées sans queue ni tête : même monde", () => {
  const w = oops(W, "julie"), go = (/** @type {World} */ x) => last(E.backToProgram(x, { clientId: "julie", programId: "prg_julie" }, T(MON, 11))).text;
  assert.match(go(/** @type {any} */ ({ ...w, coach: null })) || "", /^Ton programme d'avant est de retour : Full body débutant/);
  assert.match(go(/** @type {any} */ ({ ...w, coach: { ...w.coach, firstName: "" } })) || "", /^Ton coach te remet ton programme d'avant/);
  for (const a of [{}, { clientId: "julie" }, { clientId: "julie", programId: "prg_anne" }, { clientId: "x", programId: "prg_julie" }]) assert.equal(E.backToProgram(w, a, T(MON, 11)), w);
  assert.equal(typeof E.COMMANDS.backToProgram, "function");
});

test("« Tu pourras y revenir pendant 4 semaines » : promis seulement quand ce sera vrai, même une fois le nouveau commencé", () => {
  // En cours de route, déjà commencé : oui. Et c'est vrai quatre semaines après, plusieurs séances du nouveau faites.
  const w = oops(W, "julie");
  assert.equal(E.canComeBack(w, "julie", "prg_julie", T(MON, 11)), true);
  const later = addDays(MON, E.RETURN_DAYS);
  assert.ok(E.programsBefore(E.logSessionForClient(w, { clientId: "julie", date: addDays(MON, 1) }, T(addDays(MON, 1), 18)), "julie", T(later)).some(x => x.programId === "prg_julie"), "quatre semaines après");
  assert.ok(!E.programsBefore(w, "julie", T(addDays(later, 1))).length, "le lendemain, plus rien à reprendre");
  // Jamais commencé : rien à retrouver, rien de promis.
  const twice = E.assignProgram(w, { templateId: "tpl-fullbody-debutant", clientIds: ["julie"] }, T(MON, 11)), mine = P(w, "julie").id;
  assert.equal(E.canComeBack(twice, "julie", mine, T(MON, 12)), false);
  // Terminé, ou dans ses sept derniers jours : il ne se reprend que jusqu'à la première séance du suivant, on ne promet rien.
  let near = 0;
  for (let i = 1; i <= 60; i++) {
    const at = T(addDays(MON, i), 10), now = E.syncWorld(W, at), pp = E.programProgress(now, "julie", at);
    if (!pp || now.clients.find(c => c.id === "julie")?.programId !== "prg_julie") continue;
    const can = E.canComeBack(oops(now, "julie", at), "julie", "prg_julie", at);
    if (pp.over || pp.daysLeft <= 7) { near++; assert.equal(can, false, `${addDays(MON, i)} : ${JSON.stringify(pp)}`); } else assert.equal(can, true, `${addDays(MON, i)} : ${JSON.stringify(pp)}`);
  }
  assert.ok(near > 7, `${near} jours de fin de programme vus`);
  assert.equal(E.canComeBack(w, "personne", "prg_julie", T(MON, 11)), false);
});
