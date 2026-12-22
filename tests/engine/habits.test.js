// @ts-check
// Les habitudes à cocher (src/engine/habits.js) : choisies par le coach ou par l'élève sans coach, lues dans le fil, comptées sur sept
// jours, dites dans le bilan, et cachées au coach comme les repas quand elles ne sont pas partagées.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { HABIT_IDEAS } from "../../src/domain/habits.js";
import { habitsLine } from "../../src/engine/habits.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { addDays, tsAt } from "../../src/lib/dates.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Client} Client */
const TZ = "Europe/Paris", MON = "2026-11-02";
/** @param {number} n @param {number} h @param {number} [m] */
const T = (n, h, m = 0) => tsAt(addDays(MON, n), h, m, TZ);
/** @param {any} [extra] @returns {World} */
function world(extra = {}) {
  const t = T(0, 9);
  const w = E.addClient({ v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } },
    { firstName: "Nadia", level: "complet", format: "distance", timezone: TZ, id: "nadia", sex: "F", templateId: "tpl-fullbody-debutant", ...extra }, t);
  return E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
}
/** @param {World} w */
const nadia = w => /** @type {Client} */ (E.clientOf(w, "nadia"));
/** @param {World} w */
const fil = w => w.messages.filter(m => m.clientId === "nadia" && m.kind === "evenement").map(m => m.text);
/** @param {World} w @param {string[]} habits @param {number} t */
const give = (w, habits, t) => E.updateClient(w, { clientId: "nadia", patch: { habits }, tell: true }, t);
/** @param {World} w @param {string} habit @param {number} n */
const tick = (w, habit, n) => E.setHabit(w, { clientId: "nadia", habit, done: true }, T(n, 20));

test("une liste propre : huit au plus, soixante caractères, jamais deux fois la même", () => {
  assert.deepEqual(E.cleanHabits(["  Boire 1,5 L d'eau ", "boire 1,5 l d’eau", "Dormir 7h", "Dormir 7 h", "", 3, null]), ["Boire 1,5 L d'eau", "Dormir 7h"]);
  assert.equal(E.cleanHabits(Array.from({ length: 12 }, (_, i) => `Habitude ${i}`)).length, E.HABIT_MAX);
  assert.ok(E.cleanHabits(["x".repeat(200)])[0].length <= E.HABIT_LEN);
  assert.deepEqual(E.cleanHabits("Boire"), []);
  assert.equal(new Set(HABIT_IDEAS.map(i => i.code)).size, HABIT_IDEAS.length, "un code par idée");
  assert.deepEqual(E.cleanHabits(HABIT_IDEAS.map(i => i.text)), HABIT_IDEAS.map(i => i.text), "les idées passent telles quelles");
  assert.equal(HABIT_IDEAS.map(i => i.code).join(""), "epmdfrts", "codes figés : des liens sont déjà partis avec");
});

test("le coach les choisit : l'élève le lit dans son fil, une fois, même en deux gestes", () => {
  let w = world();
  assert.deepEqual(nadia(w).habits || [], []);
  w = give(w, ["Boire 1,5 L d'eau"], T(0, 10));
  assert.deepEqual(nadia(w).habits, ["Boire 1,5 L d'eau"]);
  assert.match(fil(w).slice(-1)[0], /une nouvelle habitude à cocher chaque jour, « Boire 1,5 L d'eau »/);
  const n = fil(w).length;
  w = give(w, ["Boire 1,5 L d'eau", "Dormir 7 h"], T(0, 10, 5));
  assert.equal(fil(w).length, n, "le même mot du fil, complété");
  assert.match(fil(w).slice(-1)[0], /de nouvelles habitudes à cocher chaque jour, « Boire 1,5 L d'eau » et « Dormir 7 h »/);
  w = give(w, ["Dormir 7 h"], T(1, 10));
  assert.match(fil(w).slice(-1)[0], /« Boire 1,5 L d'eau » n'est plus dans tes habitudes/);
  assert.equal(give(w, ["Dormir 7 h"], T(1, 11)), w, "rien de changé : rien n'est écrit");
});

test("invitation : ses habitudes l'attendent, sans mot dans le fil", () => {
  const w = world({ habits: ["8 000 pas", "8000 pas", "Lire 10 pages"] });
  assert.deepEqual(nadia(w).habits, ["8 000 pas", "Lire 10 pages"]);
  assert.ok(!fil(w).some(t => /habitude/.test(t)));
});

test("sept jours : cochés, du plus ancien à aujourd'hui ; retirée puis remise, elle retrouve ses jours", () => {
  let w = give(world(), ["Boire 1,5 L d'eau", "Dormir 7 h"], T(0, 10));
  for (const n of [0, 1, 4]) w = tick(w, "Boire 1,5 L d'eau", n);
  assert.deepEqual(E.habitWeek(w, "nadia", T(4, 21), {}), [
    { habit: "Boire 1,5 L d'eau", days: [false, false, true, true, false, false, true], done: 3, ever: true },
    { habit: "Dormir 7 h", days: [false, false, false, false, false, false, false], done: 0, ever: false },
  ]);
  w = give(w, ["Dormir 7 h"], T(4, 22));
  assert.equal(E.setHabit(w, { clientId: "nadia", habit: "Boire 1,5 L d'eau", done: true }, T(4, 22, 10)), w, "retirée : elle ne se coche plus");
  w = give(w, ["Dormir 7 h", "Boire 1,5 L d'eau"], T(5, 8));
  assert.equal(E.habitWeek(w, "nadia", T(5, 9), {})[1].done, 3);
  assert.deepEqual(E.habitWeek(w, "nadia", T(20, 9), {})[1], { habit: "Boire 1,5 L d'eau", days: Array(7).fill(false), done: 0, ever: true });
});

test("non partagées : le coach n'en voit rien ; redonner le partage demande pour celles d'avant, même sans repas", () => {
  let w = give(world(), ["Boire 1,5 L d'eau"], T(0, 10));
  w = E.setConsent(w, { clientId: "nadia", scope: "nutrition", value: false }, T(0, 11));
  w = tick(tick(w, "Boire 1,5 L d'eau", 1), "Boire 1,5 L d'eau", 2);
  const seen = (/** @type {World} */ x, /** @type {number} */ t) => E.habitWeek(x, "nadia", t, { coach: true })[0].done;
  assert.equal(seen(w, T(3, 9)), 0);
  assert.equal(E.habitWeek(w, "nadia", T(3, 9), {})[0].done, 2, "elle, si");
  const days = E.daysOf(w, "nadia");
  assert.equal(E.privateCount(nadia(w), days, "nutrition", T(3, 9)), 0, "aucun repas noté");
  assert.equal(E.privateHabits(nadia(w), days, T(3, 9)), 2, "mais deux jours cochés sans partage");
  const next = E.setConsent(w, { clientId: "nadia", scope: "nutrition", value: true }, T(3, 9));
  assert.equal(seen(next, T(3, 10)), 0, "« seulement la suite » : ces deux jours restent privés");
  assert.equal(seen(tick(next, "Boire 1,5 L d'eau", 4), T(4, 21)), 1, "la suite se voit");
  assert.equal(seen(E.setConsent(w, { clientId: "nadia", scope: "nutrition", value: true, past: "tout" }, T(3, 9)), T(3, 10)), 2, "« montrer aussi »");
});

test("bilan du coach : combien de jours pour chacune, jamais un pourcentage ; rien si ce n'est pas partagé", () => {
  assert.equal(habitsLine([{ habit: "Boire 1,5 L d'eau", days: 5 }, { habit: "Dormir 7 h", days: 1 }]), "Habitudes cochées : « Boire 1,5 L d'eau » 5 jours, « Dormir 7 h » 1 jour.");
  assert.equal(habitsLine([{ habit: "Boire 1,5 L d'eau", days: 5 }, { habit: "Dormir 7 h", days: 0 }]), "Habitudes cochées : « Boire 1,5 L d'eau » 5 jours. Pas cochée : « Dormir 7 h ».");
  assert.equal(habitsLine([{ habit: "Dormir 7 h", days: 0 }]), "");
  let w = give(world(), ["Boire 1,5 L d'eau", "Dormir 7 h"], T(0, 10));
  for (const n of [0, 1, 2]) w = tick(w, "Boire 1,5 L d'eau", n);
  const read = (/** @type {World} */ x) => E.weeklyCheckin(nadia(x), E.programFor(x, "nadia"), E.daysOf(x, "nadia"), MON, E.rulesOf(x, "nadia"), T(7, 9));
  assert.match(read(w).summary.text, /Habitudes cochées : « Boire 1,5 L d'eau » 3 jours\. Pas cochée : « Dormir 7 h »\./);
  const off = E.setConsent(w, { clientId: "nadia", scope: "nutrition", value: false }, T(3, 9));
  assert.doesNotMatch(read(off).summary.text, /[Hh]abitude/);
});

test("celles que ce coach donne déjà : la plus donnée d'abord, sans l'élève qu'on règle", () => {
  let w = give(world(), ["Lire 10 pages"], T(0, 10));
  for (const [id, habits] of /** @type {[string, string[]][]} */ ([["a", ["Dormir 7 h", "10 000 pas"]], ["b", ["dormir 7h"]]])) w = E.addClient(w, { firstName: id, level: "complet", format: "distance", timezone: TZ, id, habits }, T(0, 11));
  assert.deepEqual(E.habitsUsed(w, "nadia"), ["Dormir 7 h", "10 000 pas"]);
  assert.ok(E.habitsUsed(w).includes("Lire 10 pages"));
});
