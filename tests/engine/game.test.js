// @ts-check
// Le jeu de l'élève : ce qui rapporte, ce qui ne rapporte jamais, et rien qui se perde. Une séance courte vaut une séance entière ; le poids
// ne compte pas, un repas compte parce qu'il est noté, jamais pour ce qu'il contient ; une semaine en cours, une pause, une grossesse ne
// punissent personne.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { HEALTH_IDS } from "../../src/domain/health.js";
import { demoCoach, simulate } from "../../src/demo/simulate.js";
import { tsAt, addDays } from "../../src/lib/dates.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const TZ = "Europe/Paris", MON = "2026-11-02";
/** @param {string} key @param {number} [h] */
const T = (key, h = 12) => tsAt(key, h, 0, TZ);

/** Une élève, haut / bas, quatre séances libres par semaine ; ses journées sont écrites à la main. @param {Record<string, any>} days @returns {World} */
function lou(days) {
  const t = T(MON, 8);
  /** @type {World} */
  const blank = { v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  const w = E.addClient(blank, { firstName: "Lou", level: "complet", timezone: TZ, id: "lou", templateId: "tpl-haut-bas" }, t);
  const n = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  return { ...n, days: { ...n.days, lou: days } };
}
let ids = 0;
/** @param {string} date @param {any[]} sets @param {any} [o] */
const done = (date, sets = [{ exerciseId: "squat", kg: 50, reps: 10 }], o = {}) => {
  const id = `l${++ids}`;
  return { sessions: [{ id, sessionId: "", name: "Séance", status: "faite", startedAt: T(date, 18), endedAt: T(date, 19), sets: sets.map((s, i) => ({ itemId: `i${i}`, set: 1, at: T(date, 18) + i, ...s })), ...o }] };
};
/** @param {World} w @param {number} [now] */
const game = (w, now = T(addDays(MON, 6))) => /** @type {NonNullable<ReturnType<typeof E.gameOf>>} */ (E.gameOf(w, "lou", now));

test("les niveaux : 0, 100, 300, 600 points… et toujours ce qu'il manque pour le suivant", () => {
  assert.deepEqual([0, 99, 100, 299, 300, 600, 2790].map(p => E.levelOf(p).n), [1, 1, 2, 2, 3, 4, 7]);
  for (let p = 0; p < 12000; p += 37) {
    const l = E.levelOf(p);
    assert.ok(l.from <= p && p < l.to && l.left === l.to - p && l.left > 0, `${p} points`);
    assert.ok(l.share >= 0 && l.share < 1 && l.name, `${p} points : ${l.share}`);
  }
  assert.equal(E.levelOf(1e7).name, "Légende", "au-delà du dernier nom, le nom reste");
});

test("une séance : 50 points, courte ou entière ; jamais davantage pour avoir forcé", () => {
  const whole = game(lou({ [MON]: done(MON) })), short = game(lou({ [MON]: done(MON, undefined, { short: true }) })), heavy = game(lou({ [MON]: done(MON, [{ exerciseId: "squat", kg: 150, reps: 10 }]) }));
  assert.equal(whole.points, E.POINTS.seance);
  assert.equal(short.points, whole.points);
  assert.equal(heavy.points, whole.points);
  assert.equal(whole.counts.sessions, 1);
  assert.equal(whole.marks.find(m => m.id === "seances-1")?.won, MON, "la première séance est déjà un palier");
});

test("les records comptent, trois au plus par séance ; les habitudes, quatre au plus par jour", () => {
  const five = ["squat", "developpe-couche", "rowing-barre", "hip-thrust", "souleve-de-terre"].map(exerciseId => ({ exerciseId, kg: 50, reps: 5, pr: true }));
  const g = game(lou({ [MON]: { ...done(MON, five), habits: { a: true, b: true, c: true, d: true, e: true, f: false } } }));
  const counted = g.counts.records;
  assert.ok(counted >= 3, `${counted} records lus`);
  assert.equal(g.points, E.POINTS.seance + 3 * E.POINTS.record + E.HABITS_MAX * E.POINTS.habitude);
  assert.equal(g.counts.habits, 5);
});

test("ni le poids ni les repas ne rapportent", () => {
  const g = game(lou({ [MON]: { weight: { kg: 70, at: T(MON) }, meals: [{ id: "m", text: "Pâtes", at: T(MON) }], sessions: [] } }));
  assert.equal(g.points, 0);
  assert.equal(g.level.n, 1);
  assert.equal(E.sessionGain(lou({}), "lou", "rien", T(MON)), null);
});

test("semaines d'affilée : une séance suffit, celle qui court n'est jamais cassée d'avance", () => {
  const w = lou({ [MON]: done(MON), [addDays(MON, 9)]: done(addDays(MON, 9)), [addDays(MON, 20)]: done(addDays(MON, 20)) });
  assert.deepEqual(game(w, T(addDays(MON, 20), 22)).streak, { now: 3, best: 3, wait: false });
  assert.deepEqual(game(w, T(addDays(MON, 21), 7)).streak, { now: 3, best: 3, wait: true }, "lundi matin : la série attend, elle n'est pas perdue");
  assert.deepEqual(game(w, T(addDays(MON, 28), 7)).streak, { now: 0, best: 3, wait: true }, "une semaine prévue sans aucune séance : on repart");
  const back = lou({ .../** @type {any} */ (w.days.lou), [addDays(MON, 30)]: done(addDays(MON, 30)) });
  assert.equal(game(back, T(addDays(MON, 30), 22)).streak.best, 3, "la meilleure série reste gagnée");
});

test("une pause ne casse rien : les semaines sans rien de prévu ne comptent pas", () => {
  const w = lou({ [MON]: done(MON), [addDays(MON, 22)]: done(addDays(MON, 22)) }), now = T(addDays(MON, 22), 22);
  assert.equal(game(w, now).streak.now, 1, "sans pause, trois semaines vides cassent la série");
  const paused = { ...w, clients: w.clients.map(c => ({ ...c, breaks: [{ from: addDays(MON, 1), to: addDays(MON, 21) }] })) };
  assert.equal(game(paused, now).streak.now, 2, "en pause, elles sont neutres");
});

test("la séance dit ce qu'elle vient de rapporter, ligne par ligne, et le compte est juste", () => {
  const w = lou({ [MON]: done(MON), [addDays(MON, 2)]: done(addDays(MON, 2), [{ exerciseId: "squat", kg: 60, reps: 10, pr: true }]) });
  const last = /** @type {any} */ (w.days.lou)[addDays(MON, 2)].sessions[0].id, gain = E.sessionGain(w, "lou", last, T(addDays(MON, 2), 20));
  assert.ok(gain);
  assert.equal(gain.points, gain.lines.reduce((n, l) => n + l.points, 0));
  assert.equal(gain.after.points - gain.before.points, gain.points);
  assert.equal(gain.levelUp, true, "deux séances : le niveau 2");
  assert.equal(gain.after.level.n, 2);
  assert.deepEqual(gain.lines.map(l => l.kind), ["seance", "record"]);
  assert.ok(gain.marks.some(m => m.kind === "records" && m.of === 1), "le premier record est un palier");
});

test("grossesse ou accouchement récent : ni records ni kilos à aller chercher", () => {
  const w = lou({ [MON]: done(MON) }), g = E.answerHealth(w, { clientId: "lou", answers: { ...Object.fromEntries(HEALTH_IDS.map(id => [id, false])), grossesse: true } }, T(MON, 8));
  assert.deepEqual([...new Set(game(g).next.map(m => m.kind))].sort(), ["repas", "seances", "semaines", "vegetaux"]);
  assert.ok(game(w).next.some(m => m.kind === "kilos"), "sinon, les kilos en font partie");
});

test("les prochains paliers : un par famille, le plus proche d'abord, jamais déjà gagné", () => {
  const now = Date.now(), w = simulate({ now });
  for (const c of w.clients) {
    const g = E.gameOf(w, c.id, now);
    assert.ok(g, c.id);
    assert.ok(g.next.every(m => !m.won && m.share < 1 && m.n <= m.of), `${c.id} : un prochain palier déjà atteint`);
    assert.deepEqual(g.next.map(m => m.share), [...g.next.map(m => m.share)].sort((a, b) => b - a), c.id);
    assert.equal(new Set(g.next.map(m => m.kind)).size, g.next.length, `${c.id} : deux paliers de la même famille`);
    assert.ok(g.marks.filter(m => m.won).every(m => m.n >= m.of), c.id);
    assert.ok(Number.isInteger(g.points) && g.points >= 0, c.id);
  }
});

test("le poids soulevé se compare à ce qu'on connaît, à partir d'une tonne", () => {
  assert.equal(E.heavyAs(900), "");
  assert.equal(E.heavyAs(1000), "Le poids d'une petite voiture");
  assert.equal(E.heavyAs(67000), "Le poids de dix éléphants");
  assert.equal(E.tonsTxt(640), "640\u00a0kg");
  assert.equal(E.tonsTxt(1500), "1,5\u00a0tonne", "moins de deux : au singulier");
  assert.equal(E.tonsTxt(1970), "2\u00a0tonnes", "l'accord suit le chiffre affiché");
  assert.equal(E.tonsTxt(67300), "67\u00a0tonnes");
  assert.deepEqual([640, 1000, 1500, 12400].map(E.liftedTxt), ["640\u00a0kg soulevés", "1\u00a0tonne soulevée", "1,5\u00a0tonne soulevée", "12\u00a0tonnes soulevées"]);
  assert.equal(E.tonsTxt(66528), "67\u00a0tonnes");
});
