// @ts-check
// Les mensurations (src/engine/measures.js, `logMeasures`) : notées par l'élève ou par son coach, partagées comme le poids, dites sans être
// jugées ; et le tour de taille qui baisse pendant que le poids stagne : ce n'est pas un plateau, l'app ne propose pas de manger moins.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { MEASURES } from "../../src/domain/measures.js";
import { measureCheck } from "../../src/domain/plausible.js";
import { measuresIn, measuresLine, measureWin, waistShift } from "../../src/engine/measures.js";
import { demoCoach, simulate } from "../../src/demo/simulate.js";
import { DEMO_SEED } from "../../src/config.js";
import { addDays, tsAt } from "../../src/lib/dates.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Client} Client */
const TZ = "Europe/Paris", MON = "2026-11-02", D = (/** @type {number} */ n) => addDays(MON, n);
/** @param {number} n @param {number} h @param {number} [m] */
const T = (n, h, m = 0) => tsAt(D(n), h, m, TZ);
/** @param {string} s */
const plain = s => s.replace(/[\u00a0\u202f]/g, " ");
/** @param {any} [extra] @returns {World} */
function world(extra = {}) {
  const t = T(0, 9);
  const w = E.addClient({ v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } },
    { firstName: "Nadia", level: "complet", format: "distance", timezone: TZ, id: "nadia", sex: "F", templateId: "tpl-fullbody-debutant", ...extra }, t);
  return E.setConsent(E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t), { clientId: "nadia", scope: "corps", value: true }, t);
}
/** @param {World} w @param {number} n */
const day = (w, n) => /** @type {any} */ (w.days.nadia[D(n)] || {});
/** @param {World} w @param {any} values @param {number} now @param {any} [more] */
const log = (w, values, now, more = {}) => E.logMeasures(w, { clientId: "nadia", values, ...more }, now);

test("l'élève note les tours qu'elle veut, au demi-centimètre, et les corrige pendant sept jours", () => {
  let w = log(world(), { taille: 82.3, hanches: 98 }, T(20, 8));
  assert.deepEqual([day(w, 20).measures.taille.cm, day(w, 20).measures.hanches.cm, day(w, 20).measures.bras], [82.5, 98, undefined]);
  assert.equal(log(w, { taille: 82.4 }, T(20, 9)), w, "la même au demi près : rien ne change");
  w = log(w, { bras: 28 }, T(20, 9));
  assert.deepEqual(Object.keys(day(w, 20).measures).sort(), ["bras", "hanches", "taille"], "les autres tours du jour restent");
  w = log(w, { hanches: null }, T(21, 9), { date: D(20) });
  assert.deepEqual(Object.keys(day(w, 20).measures).sort(), ["bras", "taille"], "vidée : retirée");
  w = log(log(w, { bras: null }, T(21, 9), { date: D(20) }), { taille: null }, T(21, 9), { date: D(20) });
  assert.equal("measures" in day(w, 20), false, "plus rien : la journée n'en garde pas trace");
  w = log(w, { taille: 81 }, T(21, 9), { date: D(14) });
  assert.equal(day(w, 14).measures.taille.late, T(21, 9), "notée après coup");
  assert.equal(log(w, { taille: 80 }, T(21, 9), { date: D(13) }), w, "au-delà de sept jours : non");
  assert.equal(log(w, { taille: 80 }, T(21, 9), { date: D(22) }), w, "demain : non");
  for (const bad of [{ taille: 20 }, { taille: 900 }, { taille: "82" }, { taille: NaN }, { mollet: 38 }, null, "82"]) assert.equal(log(w, bad, T(21, 9)), w, JSON.stringify(bad));
});

test("le coach mesure en séance, pesée comprise ; il n'écrase jamais ce que l'élève a écrit, et rien sans partage", () => {
  let w = log(world(), { taille: 82 }, T(20, 8));
  w = log(w, { taille: 90, hanches: 98 }, T(20, 18), { by: "coach", kg: 68.44 });
  assert.deepEqual([day(w, 20).measures.taille.cm, day(w, 20).measures.taille.by, day(w, 20).measures.hanches.by, day(w, 20).weight.kg, day(w, 20).weight.by], [82, undefined, "coach", 68.4, "coach"]);
  w = log(w, { hanches: 97 }, T(20, 20));
  assert.equal(day(w, 20).measures.hanches.by, undefined, "l'élève corrige tout : ce sont ses mesures");
  let v = E.logWeight(world(), { clientId: "nadia", kg: 70 }, T(20, 7));
  v = log(v, {}, T(20, 18), { by: "coach", kg: 60 });
  assert.equal(day(v, 20).weight.kg, 70, "sa pesée reste la sienne");
  const shut = E.setConsent(w, { clientId: "nadia", scope: "corps", value: false }, T(20, 21));
  assert.equal(log(shut, { bras: 28 }, T(20, 22), { by: "coach" }), shut, "poids et mensurations non partagés : le coach ne note rien");
  assert.deepEqual(E.measureLines(E.coachDaysOf(shut, "nadia")), [], "… et ne lit rien");
  assert.equal(E.measureLines(E.daysOf(shut, "nadia")).length, 2, "l'élève garde tout");
});

test("les lignes : première et dernière fois, écart sans jugement, dernière mesure d'avant", () => {
  let w = log(world(), { taille: 84, bras: 28 }, T(0, 10));
  w = log(w, { taille: 82.5 }, T(28, 10));
  const lines = E.measureLines(E.daysOf(w, "nadia"));
  assert.deepEqual(lines.map(l => [l.id, l.first.cm, l.last.cm, l.diff]), [["taille", 84, 82.5, -1.5], ["bras", 28, 28, null]]);
  assert.deepEqual([E.cmDiff(-1.5), E.cmDiff(0.5), E.cmDiff(0.1), E.cmTxt(82.5)].map(plain), ["−1,5 cm", "+0,5 cm", "stable", "82,5 cm"]);
  assert.deepEqual(Object.entries(E.lastMeasures(E.daysOf(w, "nadia"), D(28))).map(([k, p]) => [k, /** @type {any} */ (p).cm]), [["taille", 84], ["bras", 28]], "celle du jour ne compte pas");
});

test("la semaine d'un bilan : en une phrase, la date dite une fois", () => {
  let w = log(world(), { taille: 84, hanches: 100 }, T(0, 10));
  assert.equal(plain(measuresLine(measuresIn(E.daysOf(w, "nadia"), D(0), D(6)), D(6))), "Tour de taille 84 cm et tour de hanches 100 cm.");
  w = log(w, { taille: 82.5, hanches: 100 }, T(28, 10));
  assert.equal(plain(measuresLine(measuresIn(E.daysOf(w, "nadia"), D(28), D(34)), D(34))), "Mensurations, depuis le 2 nov. : taille 82,5 cm (−1,5 cm) et hanches 100 cm (stable).");
  w = log(w, { taille: 82, bras: 28 }, T(49, 10));
  assert.equal(plain(measuresLine(measuresIn(E.daysOf(w, "nadia"), D(49), D(55)), D(55))), "Tour de taille 82 cm (−0,5 cm depuis le 30 nov.) et tour de bras 28 cm.");
  assert.match(plain(measuresLine(measuresIn(E.daysOf(w, "nadia"), D(49), D(55)), D(70))), /depuis le 30 nov\.\)/, "lu en janvier : novembre, c'est celui d'avant");
  assert.match(plain(measuresLine(measuresIn(E.daysOf(w, "nadia"), D(49), D(55)), D(400))), /depuis le 30 nov\. 2026\)/, "un an plus tard : l'année se dit");
  assert.deepEqual(measuresIn(E.daysOf(w, "nadia"), D(35), D(41)), [], "rien de mesuré cette semaine-là");
  assert.equal(measuresLine([], D(62)), "");
});

test("ce qui se cite dans la réponse : seulement ce qui va dans le sens de l'objectif", () => {
  const list = [{ id: "taille", cm: 82, was: 84, since: D(0) }, { id: "bras", cm: 29, was: 28, since: D(0) }];
  assert.deepEqual(measureWin(list, "perte_de_poids"), { low: "tour de taille", diff: -2, since: D(0) });
  assert.deepEqual(measureWin(list, "prise_de_muscle"), { low: "tour de bras", diff: 1, since: D(0) });
  assert.equal(measureWin([{ id: "taille", cm: 85, was: 84, since: D(0) }], "perte_de_poids"), null, "un tour qui monte ne s'annonce pas tout seul");
  assert.equal(measureWin(list, "force"), null);
});

test("un chiffre étonnant se demande avant d'être noté", () => {
  const [taille] = MEASURES, ask = (/** @type {number} */ v, /** @type {number|null} */ last = null) => measureCheck(taille, v, last);
  assert.equal(ask(82), null);
  assert.deepEqual([ask(820)?.fix, ask(0.82)?.fix, ask(34)?.fix], [82, 82, 86.5], "virgule oubliée, mètres, pouces");
  assert.match(plain(ask(34)?.msg || ""), /34 en pouces, ça fait 86,5 cm/);
  assert.match(plain(ask(72, 92)?.msg || ""), /La dernière fois : 92 cm/);
  assert.equal(ask(88, 92), null, "quatre centimètres : rien à demander");
});

/* ================= Le poids stagne, la taille baisse ================= */

const NOW = Date.parse("2026-12-21T09:30:00+01:00"), base = simulate({ now: NOW, seed: DEMO_SEED });
/** Antoine, bilan « plateau » à valider, avec un tour de taille il y a quatre semaines et un autre récent. @param {number} was @param {number|null} cm @param {string} [date] @param {any} [more] */
function plateau(was, cm, date = "2026-12-21", more = { by: "coach" }) {
  const days = Object.fromEntries(Object.entries(base.days.antoine).map(([k, d]) => { const { measures: _m, ...rest } = /** @type {any} */ (d); return [k, k === "2026-11-24" ? { ...rest, measures: { taille: { cm: was, at: NOW - 27 * 864e5 } } } : rest]; }));
  const w = /** @type {World} */ ({ ...base, days: { ...base.days, antoine: days } });
  return cm === null ? w : E.logMeasures(w, { clientId: "antoine", date, values: { taille: cm }, ...more }, NOW);
}
/** @param {World} w */
const cut = w => w.decisions.filter(d => d.clientId === "antoine" && d.kind === "calories" && d.status === "proposee");
/** @param {World} w */
const bilan = w => /** @type {any} */ (w.checkins.filter(k => k.clientId === "antoine" && k.status === "a_valider").pop());
/** @param {World} w */
const notes = w => plain((E.freshCheckin(w, bilan(w), NOW).notes || []).join(" "));
/** @param {World} w */
const reply = w => plain(E.draftFor(w, { type: "bilan", clientId: "antoine", ref: { checkinId: bilan(w).id } }, NOW));

test("poids stable et taille stable : la baisse de calories reste proposée, et le dit", () => {
  const w = plateau(86.5, 86.5);
  assert.equal(cut(w).length, 1);
  assert.match(plain(cut(w)[0].why || ""), /^Poids stable depuis 2 semaines \([^)]*\), tour de taille stable depuis le 24 nov\., avec une bonne assiduité/);
  assert.equal(notes(w), "");
});

test("poids stable mais taille qui baisse : pas de baisse de calories, dite et expliquée ; un chiffre corrigé la fait revenir", () => {
  const w = plateau(86.5, 85);
  assert.equal(cut(w).length, 0, "la proposition s'en va");
  assert.deepEqual(bilan(w).proposals.filter((/** @type {string} */ id) => /calories/.test(id)), []);
  assert.match(notes(w), /^Poids stable depuis 2 semaines \([^)]*\), mais tour de taille −1,5 cm depuis le 24 nov\. : ça avance, pas de baisse de calories\.$/);
  assert.match(reply(w), /« Le poids ne bouge plus depuis deux semaines » : (?:la balance ne dit pas tout, ton tour de taille a perdu 1,5 cm depuis le 24 novembre|ton tour de taille a perdu 1,5 cm depuis le 24 novembre, ça avance même si la balance ne le montre pas encore)\./);
  assert.equal(cut(E.logMeasures(w, { clientId: "antoine", values: { taille: 86.5 }, by: "coach" }, NOW + 6e4)).length, 1, "corrigé : la proposition revient");
  assert.equal(cut(plateau(86.5, 85, "2026-12-19", {})).length, 0, "notée par l'élève il y a deux jours : pareil");
  assert.equal(cut(plateau(86.5, 86)).length, 1, "un demi-centimètre, c'est la main qui tient le mètre");
  assert.equal(E.stillTrue(plateau(86.5, 85), cut(base)[0], NOW), false, "une proposition gardée ailleurs n'est plus vraie non plus");
});

test("de quoi comparer : une mesure récente, et une autre dix jours à six semaines avant", () => {
  const at = (/** @type {[number, number][]} */ list) => Object.fromEntries(list.map(([n, cm]) => [D(n), { date: D(n), measures: { taille: { cm, at: 1 } } }]));
  assert.deepEqual(waistShift(/** @type {any} */ (at([[0, 84], [28, 82]])), D(30)), { diff: -2, since: D(0) });
  assert.equal(waistShift(/** @type {any} */ (at([[0, 84], [28, 82]])), D(43)), null, "quinze jours sans mesure : on ne sait plus");
  assert.equal(waistShift(/** @type {any} */ (at([[22, 84], [28, 82]])), D(30)), null, "six jours d'écart : trop court");
  assert.equal(waistShift(/** @type {any} */ (at([[0, 84], [50, 82]])), D(50)), null, "sept semaines d'écart : trop long");
  assert.equal(waistShift({}, D(30)), null);
});
