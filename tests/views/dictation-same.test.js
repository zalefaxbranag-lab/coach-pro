// @ts-check
/**
 * « Ce midi, comme hier » dicté : le vrai repas de ce jour-là, avec son nom et ses chiffres, au bon moment ; sinon une carte qui demande
 * lequel, ou qui dit qu'il n'y a rien. Julie, de la démo, avec des repas posés ici : la démo peut changer d'assiette sans rien casser.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { DEMO_SEED } from "../../src/config.js";
import { tsAt, addDays } from "../../src/lib/dates.js";
import { localDictee } from "../../src/ai/fallback.js";
import { validateActions } from "../../src/ai/actions.js";
import { dicteeCtx } from "../../src/views/student/dictation-ctx.js";
import { splitDays, joinReads, dated } from "../../src/views/student/dictation-days.js";
import { hintsOf, hintSaid, checkAI } from "../../src/views/student/dictation-hints.js";
import { withSame, sameLine } from "../../src/views/student/dictation-same.js";
import { applyActionsReport } from "../../src/views/student/dictation-apply.js";

const TODAY = "2026-12-21", NOW = tsAt(TODAY, 20, 0, "Europe/Paris");
const W = /** @type {any} */ (simulate({ now: NOW, seed: DEMO_SEED }));
/** Les 7, 13, 14, 18 et 19 décembre ; rien le 20 (hier). @type {Record<string, [string, number, string, number][]>} */
const PLATES = {
  "2026-12-07": [["matin", 8, "Fromage blanc, céréales", 265], ["midi", 12, "1 pavé de saumon, 1 patate douce, légumes", 535], ["soir", 20, "1 pizza", 1040]],
  "2026-12-13": [["matin", 8, "2 œufs, 1 tranche de pain complet, 1 café", 244], ["midi", 12, "Quiche, salade verte", 432], ["gouter", 16, "1 barre protéinée", 210], ["soir", 20, "1 steak haché, purée, salade verte", 407]],
  "2026-12-14": [["matin", 8, "1 tartine de beurre, confiture, 1 café au lait", 385], ["midi", 12, "Salade verte, lentilles cuites, thon au naturel", 360], ["soir", 20, "1 steak haché, purée, salade verte", 407]],
  "2026-12-18": [["matin", 8, "Fromage blanc, céréales", 265], ["midi", 12, "Poisson blanc, quinoa cuit, légumes", 399], ["gouter", 16, "1 skyr, fruits rouges", 145], ["soir", 20, "1 pizza", 1040]],
  "2026-12-19": [["matin", 8, "Flocons d'avoine, lait demi-écrémé, 1 banane", 407], ["midi", 12, "Riz cuit, dinde, légumes", 523], ["soir", 20, "3 œufs, salade verte", 248]],
};
for (const [date, day] of Object.entries(W.days.julie)) if (day.meals) W.days.julie[date] = { ...day, meals: [] };
for (const [date, list] of Object.entries(PLATES)) W.days.julie[date] = { ...(W.days.julie[date] || { date }), meals: list.map(([moment, h, label, kcal]) => ({ id: `m_${date}_${moment}`, at: tsAt(date, h, 30, "Europe/Paris"), label, kcal, protein: 20, by: "eleve" })) };
const flat = (/** @type {unknown} */ s) => String(s ?? "").replace(/[\u00a0\u202f]/g, " ");
/** La dictée entière, comme l'écran : les jours, la lecture du téléphone, puis les repas retrouvés. @param {string} text @param {string} [id] @param {any} [w] */
function read(text, id = "julie", w = W) {
  const me = /** @type {any} */ (E.clientOf(w, id)), ctx = /** @type {any} */ (dicteeCtx(w, id, NOW, TODAY));
  const cut = splitDays(text, { today: TODAY, from: addDays(TODAY, -E.BACK_DAYS), hour: 20, coachName: "Léa" });
  const got = cut.parts.map(p => { const r = localDictee(p.text, { .../** @type {any} */ (dicteeCtx(w, id, NOW, p.date) || ctx), dated: !cut.plain }); return { ...r, text: p.text, ctx, rejected: r.rejected || [], reply: r.reply || "", ai: false }; });
  return withSame(/** @type {any} */ (joinReads(text, ctx, cut.parts, /** @type {any} */ (got), cut.plain)), { w, me, now: NOW, today: TODAY });
}
/** Les repas de l'aperçu : « 12-21 midi Riz cuit, dinde, légumes 523 [comme samedi midi] ». @param {string} text @param {string} [id] */
const meals = (text, id) => read(text, id).actions.filter(a => a.type === "repas").map(a => flat([a.day ? a.day.date.slice(5) : "", a.moment || "", a.label, a.kcal ?? "", a.same ? `[${a.same}]` : ""].filter(x => x !== "").join(" ")));
/** Les cartes de l'aperçu. @param {string} text @param {string} [id] */
const cards = (text, id = "julie") => { const r = read(text, id), me = /** @type {any} */ (E.clientOf(W, id)); return hintsOf(r).map(h => { const s = hintSaid(h, { w: W, me, coach: "Léa", today: TODAY, now: NOW, actions: r.actions, base: "#/eleve" }); return { kind: h.hint.kind, title: flat(s.title), text: flat(s.text), meals: (s.meals || []).map(m => m.label) }; }); };
/** Ce que « Noter » écrit : [jour, moment, libellé, kcal]. @param {string} text @param {string} [id] */
const noted = (text, id = "julie") => { const r = read(text, id), rep = applyActionsReport(W, { clientId: id, date: TODAY, text }, dated(r.actions), NOW); assert.deepEqual(rep.skipped, []);
  const all = E.daysOf(rep.world, id), old = E.daysOf(W, id);
  return Object.keys(all).sort().flatMap(d => (all[d].meals || []).filter(m => !(((old[d] || {}).meals) || []).some(o => o.id === m.id)).map(m => [d.slice(5), E.mealMoment(m, "Europe/Paris"), m.label, m.kcal, m.by])); };

test("un seul repas ce jour-là, à ce moment-là : la ligne est prête, avec son vrai nom", () => {
  assert.deepEqual(meals("ce midi j'ai mangé comme samedi"), ["midi Riz cuit, dinde, légumes 523 [comme samedi midi]"]);
  assert.deepEqual(meals("ce soir comme samedi midi"), ["soir Riz cuit, dinde, légumes 523 [comme samedi midi]"]);
  assert.deepEqual(meals("petit déj comme d'habitude"), ["matin Fromage blanc, céréales 265 [comme d'habitude]"]);
  assert.deepEqual(meals("ce midi restes de samedi soir"), ["midi 3 œufs, salade verte 248 [comme samedi soir]"]);
  assert.deepEqual(meals("goûter comme hier, dîner comme hier", "antoine"), ["gouter 1 shaker de whey, 1 banane, 20 g de fruits à coque 341 [comme hier au goûter]", "soir 250 g de poisson blanc, 300 g de riz cuit, légumes 655 [comme hier soir]"]);
  assert.deepEqual(noted("ce midi comme samedi"), [["12-21", "midi", "Riz cuit, dinde, légumes", 523, "eleve"]], "noté à 20 h, c'est toujours le midi");
});

test("plusieurs repas dits d'une traite : chacun le sien, chacun son moment", () => {
  assert.deepEqual(noted("petit déjeuner comme samedi, ce midi comme samedi, ce soir comme samedi").map(x => x.slice(0, 3)),
    [["12-21", "matin", "Flocons d'avoine, lait demi-écrémé, 1 banane"], ["12-21", "midi", "Riz cuit, dinde, légumes"], ["12-21", "soir", "3 œufs, salade verte"]]);
  assert.deepEqual(noted("hier midi comme samedi, hier soir une soupe").map(x => x.slice(0, 3)).sort(), [["12-20", "midi", "Riz cuit, dinde, légumes"], ["12-20", "soir", "Une soupe"]]);
  assert.deepEqual(meals("hier midi comme samedi, hier soir une soupe"), ["12-20 midi Riz cuit, dinde, légumes 523 [comme samedi midi]", "12-20 soir Une soupe 120"], "dans l'ordre de la journée");
  assert.deepEqual(noted("hier midi une soupe, hier soir comme samedi").map(x => x.slice(0, 3)).sort(), [["12-20", "midi", "Une soupe"], ["12-20", "soir", "3 œufs, salade verte"]]);
});

test("« … et ce soir pareil » : le repas qui vient d'être dit, sans son « ce midi »", () => {
  assert.deepEqual(noted("ce midi une quiche, ce soir pareil").map(x => x.slice(0, 3)), [["12-21", "midi", "Ce midi une quiche"], ["12-21", "soir", "Une quiche"]]);
  assert.deepEqual(noted("ce midi comme samedi et ce soir pareil").map(x => x.slice(0, 3)), [["12-21", "midi", "Riz cuit, dinde, légumes"], ["12-21", "soir", "Riz cuit, dinde, légumes"]]);
  assert.deepEqual(noted("hier midi pizza, hier soir pareil").map(x => x.slice(0, 3)), [["12-20", "midi", "Pizza"], ["12-20", "soir", "Pizza"]]);
});

test("rien ce jour-là, ou plusieurs possibles : une carte, jamais un repas inventé", () => {
  assert.deepEqual(meals("ce midi comme hier"), []);
  assert.deepEqual(cards("ce midi comme hier"), [{ kind: "comme", title: "Rien de noté hier midi.", text: "Dis ce que tu as mangé : « midi : riz, poulet, yaourt ».", meals: [] }]);
  assert.deepEqual(meals("ce soir idem"), []);
  const [c] = cards("ce soir idem");
  assert.equal(c.title, "Le même repas : lequel ?");
  assert.deepEqual(c.meals, ["3 œufs, salade verte", "1 pizza", "1 steak haché, purée, salade verte"]);
  assert.deepEqual(cards("ce soir comme d'habitude", "martine").map(x => x.title), ["Je ne retrouve pas ce repas."], "aucun repas noté : c'est dit");
});

test("ces mots ailleurs qu'à table : rien de plus que ce qui est dit", () => {
  assert.deepEqual(read("bien dormi, comme d'habitude").actions.map(a => a.type), ["forme"]);
  assert.deepEqual(read("séance faite comme hier").actions.map(a => a.type), ["seance_faite"]);
  for (const t of ["bien dormi, comme d'habitude", "séance faite comme hier"]) assert.deepEqual([cards(t), read(t).rejected], [[], []], t);
  // Tout seul, « comme hier » n'est un repas que s'il y en a un à retrouver.
  assert.deepEqual(meals("comme samedi"), ["soir 3 œufs, salade verte 248 [comme samedi soir]"]);
  assert.deepEqual([meals("comme hier"), cards("comme hier")], [[], []]);
  assert.deepEqual(read("comme hier").rejected.map(r => r.why), ["texte non reconnu"]);
  // Un aliment en plus : ce n'est plus le même repas.
  for (const t of ["ce midi comme samedi avec du pain", "j'ai mangé comme quatre"]) assert.ok(!read(t).actions.some(a => a.same), t);
});

test("avec l'IA : son repas « Comme hier » deviné laisse la place au vrai", () => {
  const ctx = /** @type {any} */ (dicteeCtx(W, "julie", NOW, TODAY)), text = "ce midi comme samedi", own = localDictee(text, ctx);
  const ok = validateActions([{ type: "repas", label: "Midi — comme samedi", kcal: 600, protein: 30 }], ctx).ok;
  const c = checkAI(ok, own.rejected || [], own.actions);
  assert.equal(c.actions.filter(a => a.type === "repas").length, 0, "aucune calorie devinée sur « comme samedi »");
  const all = withSame({ actions: c.actions, rejected: c.hints }, { w: W, me: /** @type {any} */ (E.clientOf(W, "julie")), now: NOW, today: TODAY });
  assert.deepEqual(all.actions.map(a => [a.label, a.kcal]), [["Riz cuit, dinde, légumes", 523]]);
});

test("avec l'IA : « une quiche, et ce soir pareil » : jamais trois repas pour deux", () => {
  const me = /** @type {any} */ (E.clientOf(W, "julie")), ctx = /** @type {any} */ (dicteeCtx(W, "julie", NOW, TODAY)), text = "ce midi une quiche lorraine, ce soir pareil", own = localDictee(text, ctx);
  /** @param {any[]} l */
  const lines = l => { const c = checkAI(validateActions(l, ctx).ok, own.rejected || [], own.actions); return withSame({ actions: c.actions, rejected: c.hints }, { w: W, me, now: NOW, today: TODAY }).actions.map(a => [a.label, a.kcal, a.moment || null]); };
  const noon = { type: "repas", label: "Midi — quiche lorraine", kcal: 480, protein: 17 };
  assert.deepEqual(lines([noon, { type: "repas", label: "Soir — quiche lorraine", kcal: 480, protein: 17 }]), [["Midi — quiche lorraine", 480, null], ["Soir — quiche lorraine", 480, null]], "elle a noté les deux");
  assert.deepEqual(lines([noon]), [["Midi — quiche lorraine", 480, null], ["Quiche lorraine", 480, "soir"]], "elle n'en a noté qu'un : le sien revient, avec ses chiffres");
});

test("Essentiel : le repas revient sans aucun chiffre", () => {
  const l = sameLine({ id: "m", at: 0, label: "Gratin", kcal: 500, protein: 20, by: "eleve" }, { text: "ce midi comme hier", same: "comme hier midi", moment: "midi", bare: true });
  assert.deepEqual(l, { type: "repas", label: "Gratin", moment: "midi", same: "comme hier midi", from: "ce midi comme hier" });
});
