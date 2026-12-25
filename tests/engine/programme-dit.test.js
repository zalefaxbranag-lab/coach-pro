// @ts-check
// RC1-10 : le coach règle un programme en plusieurs « Enregistrer ». L'élève reçoit un seul message par jour et par programme, en mots
// simples ; ce qui change se lit derrière, du premier au dernier. Un programme donné aujourd'hui se dit d'abord, et suffit.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";
import { applyShared, sharedOf } from "../../src/sync/proj.js";
import { merge3 } from "../../src/sync/merge.js";
import { newsOf } from "../../src/sync/notice.js";
import { eventForCoach } from "../../src/views/coach/event-words.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Message} Message */
const TZ = "Europe/Paris", MON = "2026-12-07", TUE = "2026-12-08", WED = "2026-12-09";
/** @param {string} day @param {number} h @param {number} [m] */
const T = (day, h, m = 0) => tsAt(day, h, m, TZ);
/** @template T @param {T|null|undefined} x @returns {T} */
const ok = x => { assert.ok(x); return /** @type {T} */ (x); };
/** @param {World} w */
const prog = w => ok(E.programFor(w, "nadia"));
/** Les messages de l'app sur son programme. @param {World} w */
const told = w => w.messages.filter(m => m.clientId === "nadia" && m.change);
/** Le coach ouvre la copie, change, enregistre. @param {World} w @param {(p: any) => void} fn @param {number} now */
function save(w, fn, now) { const p = structuredClone(prog(w)); fn(p); return E.updateProgram(w, { program: p }, now); }
/** @param {any} p @param {string} ex */
const item = (p, ex) => ok(p.sessions.flatMap((/** @type {any} */ s) => s.blocks.flatMap((/** @type {any} */ b) => b.items)).find((/** @type {any} */ i) => i.exerciseId === ex));

/** Nadia suit « corps entier débutant » depuis lundi matin. */
function world() {
  const t = T(MON, 9);
  /** @type {World} */
  const w = { v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  const n = E.addClient(w, { firstName: "Nadia", level: "essentiel", timezone: TZ, id: "nadia" }, t);
  return E.assignProgram(n, { templateId: "tpl-fullbody-debutant", clientIds: ["nadia"] }, t);
}
const JARGON = /[×→·]|repos \d|RPE|RIR/;

test("donné, puis réglé dans la foulée : un seul message, celui du programme donné, avec son nom d'après", () => {
  let w = world();
  const first = ok(told(w)[0]);
  assert.match(first.text || "", /^Nouveau programme de Léa : /);
  for (let i = 1; i <= 4; i++) w = save(w, p => { item(p, "squat-goblet").sets = 2 + i; }, T(MON, 9, i));
  assert.deepEqual(told(w), [first], "rien de plus : personne ne l'a lu autrement");
  w = save(w, p => { p.name = "Force de Nadia"; }, T(MON, 9, 10));
  assert.deepEqual(told(w).map(m => [m.id, (m.text || "").slice(0, 45), m.change?.lines]), [[first.id, "Nouveau programme de Léa : Force de Nadia (3 ", undefined]]);
});

test("un autre jour, quatre « Enregistrer » : un seul message, qui dit tout du premier au dernier, en mots simples", () => {
  let w = world();
  const was = item(prog(w), "squat-goblet"), other = prog(w).sessions[0].blocks.flatMap(b => b.items).find(i => i.exerciseId !== "squat-goblet" && (i.sets || 0) > 1);
  w = save(w, p => { item(p, "squat-goblet").sets = was.sets + 1; }, T(TUE, 18));
  const id = ok(told(w)[1]).id;
  w = save(w, p => { item(p, "squat-goblet").sets = was.sets + 2; }, T(TUE, 18, 2));
  w = save(w, p => { item(p, "squat-goblet").restSec = 120; }, T(TUE, 18, 4));
  w = save(w, p => { p.sessions[0].blocks.forEach((/** @type {any} */ b) => { b.items = b.items.filter((/** @type {any} */ i) => i.id !== ok(other).id); }); }, T(TUE, 20));
  assert.equal(told(w).length, 2, "celui de lundi, et celui d'aujourd'hui");
  const m = told(w)[1];
  assert.deepEqual([m.id, m.at, m.text, m.change?.at], [id, T(TUE, 18), "Léa a ajusté ton programme.", T(TUE, 20)]);
  const lines = ok(m.change?.lines);
  assert.ok(lines.some(l => l.startsWith(`Squat goblet : ${was.sets + 2} séries au lieu de ${was.sets}`) && l.includes("repos de 2 min")), lines.join(" | "));
  assert.ok(lines.some(l => l.startsWith(`En moins : ${ok(other).name} (séance A`)), lines.join(" | "));
  assert.doesNotMatch([m.text, ...lines].join(" "), JARGON);
  // Le lendemain : un autre message, qui ne redit pas la veille.
  w = save(w, p => { p.sessions[0].name = "Bas du corps"; }, T(WED, 9));
  assert.deepEqual(told(w).slice(2).map(x => [x.text, x.change?.lines]), [["Léa a ajusté ton programme.", ["Séance A s'appelle maintenant Bas du corps"]]]);
});

test("revenu comme avant dans la journée : plus rien n'est dit ; donné le matin et ajusté le soir : le même message le dit", () => {
  let w = world();
  const sets = item(prog(w), "squat-goblet").sets;
  w = save(w, p => { item(p, "squat-goblet").sets = 5; }, T(TUE, 18));
  assert.equal(told(w).length, 2);
  w = save(w, p => { item(p, "squat-goblet").sets = sets; }, T(TUE, 18, 5));
  assert.equal(told(w).length, 1, "le message s'efface avec le changement");
  // Le jour où il est donné, plus d'une demi-heure après.
  let d = save(world(), p => { item(p, "squat-goblet").sets = 5; }, T(MON, 19));
  assert.deepEqual(told(d).map(m => [/^Nouveau programme de Léa : .+ Léa l'a ajusté depuis\.$/.test(m.text || ""), m.change?.lines]), [[true, [`Squat goblet : 5 séries au lieu de ${sets}`]]]);
  d = save(d, p => { item(p, "squat-goblet").sets = sets; }, T(MON, 19, 5));
  assert.deepEqual(told(d), told(world()), "et redevient celui du matin");
});

test("liaison : le message mis à jour prend la place du premier sur l'autre téléphone, sans deuxième notification", () => {
  const wire = (/** @type {any} */ x) => JSON.parse(JSON.stringify(x));
  let coach = save(world(), p => { item(p, "squat-goblet").sets = 5; }, T(TUE, 18));
  const id = `msg:${told(coach)[1].id}`, one = wire(told(coach)[1]);
  let eleve = /** @type {World} */ ({ ...wire(coach), me: { clientId: "nadia" } });
  assert.equal(newsOf({ role: "coach", w: coach, cid: "nadia", rows: [{ id, val: one, fresh: true }], now: T(TUE, 18) })[0].line, "Léa a ajusté ton programme.");
  coach = save(coach, p => { item(p, "squat-goblet").restSec = 150; }, T(TUE, 18, 3));
  const two = wire(sharedOf(coach, "nadia", id, told(coach)[1], "coach"));
  eleve = applyShared(eleve, "nadia", id, one, merge3(one, one, two), "eleve");
  assert.deepEqual(told(eleve), told(coach));
  assert.deepEqual(newsOf({ role: "coach", w: coach, cid: "nadia", rows: [{ id, val: two, base: one, fresh: false }], now: T(TUE, 18, 3) }), []);
  // Un autre appareil du coach, qui l'a reçu, continue le même message (champs rendus dans un autre ordre : pas de faux changement).
  const shuffled = /** @type {World} */ ({ ...coach, messages: coach.messages.map(m => (m.change && m.change.was ? { ...m, change: { ...m.change, was: Object.fromEntries(Object.entries(m.change.was).reverse().map(([k, v]) => [k, v && Object.fromEntries(Object.entries(v).reverse())])) } } : m)) });
  assert.deepEqual(told(save(shuffled, p => { item(p, "squat-goblet").sets = 4; }, T(TUE, 19))), told(save(coach, p => { item(p, "squat-goblet").sets = 4; }, T(TUE, 19))));
});

test("chez le coach : « Tu as ajusté son programme », avec ce qui a changé", () => {
  const at = (/** @type {Message} */ m) => eventForCoach(m.text || "", "Léa", "Nadia", m.change);
  const w = save(world(), p => { item(p, "squat-goblet").sets = 5; p.weeks = 10; }, T(TUE, 18));
  assert.match(at(told(w)[1]), /^Tu as ajusté son programme\. Durée : 10 semaines[^.]*\. Squat goblet : 5 séries au lieu de \d\.$/);
  const m = { text: "Léa a ajusté ton programme.", change: { program: "p", at: 0, lines: ["A", "B", "C", "D"] } };
  assert.equal(at(/** @type {any} */ (m)), "Tu as ajusté son programme. A. B. Et 2 autres changements.");
  const g = save(world(), p => { item(p, "squat-goblet").sets = 5; }, T(MON, 19));
  assert.match(at(told(g)[0]), /^Programme donné : .+ Il commence à sa prochaine séance\. Tu l'as ajusté depuis\. Squat goblet : 5 séries au lieu de \d\.$/);
});
