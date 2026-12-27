// Tests nutrition : métabolisme, cibles, aliments, analyse de repas (node:test).
import { test } from "node:test";
import assert from "node:assert/strict";
import { bmr, targets, FOODS, parseMeal, getFood } from "../../src/domain/nutrition.js";

test("bmr : Mifflin-St Jeor, X = moyenne", () => {
  assert.equal(bmr({ sex: "M", kg: 80, cm: 180, age: 30 }), 1780);
  assert.equal(bmr({ sex: "F", kg: 60, cm: 165, age: 34 }), 1300);
  const x = bmr({ sex: "X", kg: 70, cm: 172, age: 40 });
  const m = bmr({ sex: "M", kg: 70, cm: 172, age: 40 }), f = bmr({ sex: "F", kg: 70, cm: 172, age: 40 });
  assert.ok(Math.abs(x - (m + f) / 2) <= 1);
  assert.ok(Number.isFinite(bmr({})));
  assert.ok(Number.isFinite(bmr(/** @type {any} */ (null))));
  assert.ok(Number.isFinite(bmr({ sex: "F", kg: NaN, cm: -3, age: 1e9 })));
});

test("targets : jamais sous le plancher (métabolisme de base), déficit raisonnable, protéines 1,6 à 2 g/kg", () => {
  const goals = ["remise_en_forme", "perte_de_poids", "prise_de_muscle", "force", "course", "sante_bien_etre", "performance", "inconnu", undefined];
  for (const sex of ["F", "M", "X", undefined])
    for (const kg of [38, 52, 65, 80, 110, 160, NaN])
      for (const cm of [145, 160, 175, 192, undefined])
        for (const age of [16, 25, 45, 70, 90])
          for (const activity of ["faible", "moyenne", "haute", "?"])
            for (const goal of goals) {
              const t = targets({ sex, kg, cm, age, activity, goal });
              assert.ok(Number.isFinite(t.kcal) && Number.isFinite(t.protein) && Number.isFinite(t.floorKcal));
              assert.ok(t.kcal >= t.floorKcal, `${t.kcal} < ${t.floorKcal}`);
              assert.ok(t.floorKcal >= bmr({ sex, kg, cm, age }), "plancher ≥ métabolisme de base");
              assert.ok(t.protein > 0 && t.protein < 300);
            }
  const base = { sex: "F", kg: 64, cm: 166, age: 34, activity: "moyenne" };
  const keep = targets({ ...base, goal: "remise_en_forme" });
  const lose = targets({ ...base, goal: "perte_de_poids" });
  const gain = targets({ ...base, goal: "prise_de_muscle" });
  assert.ok(lose.kcal < keep.kcal && keep.kcal - lose.kcal <= 500);
  assert.ok(gain.kcal > keep.kcal && gain.kcal - keep.kcal <= 350);
  assert.ok(lose.protein >= 1.6 * 64 - 5 && lose.protein <= 2 * 64 + 5);
  assert.ok(keep.protein >= 1.6 * 64 - 5);
  assert.equal(keep.floorKcal % 10, 0);
});

test("FOODS : ids uniques, valeurs plausibles", () => {
  const ids = new Set();
  for (const f of FOODS) {
    assert.ok(!ids.has(f.id), f.id);
    ids.add(f.id);
    assert.ok(f.kcal >= 0 && f.kcal <= 900, f.id);
    assert.ok(f.protein >= 0 && f.carbs >= 0 && f.fat >= 0, f.id);
    const atwater = f.protein * 4 + f.carbs * 4 + f.fat * 9;
    if (f.kcal > 20 && !/alcool|vin|biere|cocktail|citron/.test(f.id)) assert.ok(Math.abs(atwater - f.kcal) / f.kcal < 0.3, `${f.id} : ${atwater} vs ${f.kcal}`);
    assert.ok(f.portion > 0, f.id);
    assert.ok(f.aliases.length > 0, f.id);
    assert.equal(getFood(f.id), f);
  }
  assert.ok(FOODS.length >= 100);
});

/** @param {string} text */
function meal(text) {
  const m = parseMeal(text);
  assert.ok(m, `rien reconnu dans « ${text} »`);
  assert.ok(m.label.length > 0);
  assert.ok(Number.isInteger(m.kcal) && m.kcal >= 0);
  assert.ok(Number.isFinite(m.protein) && m.protein >= 0);
  for (const it of m.items) assert.ok(it.name && Number.isFinite(it.qty) && it.unit && Number.isFinite(it.kcal) && Number.isFinite(it.protein), JSON.stringify(it));
  return m;
}
/** @param {ReturnType<typeof meal>} m */
const ids = m => m.items.map(i => i.foodId);

test("parseMeal : 15 phrases et plus", () => {
  let m = meal("2 œufs");
  assert.deepEqual(ids(m), ["oeuf"]);
  assert.equal(m.items[0].qty, 2);
  assert.equal(m.items[0].unit, "œufs");
  assert.equal(m.kcal, 154);
  assert.equal(m.confidence, "haute");
  assert.equal(m.label, "2 œufs");

  m = meal("150 g de riz");
  assert.deepEqual(ids(m), ["riz"]);
  assert.deepEqual([m.items[0].qty, m.items[0].unit, m.kcal], [150, "g", 233]);

  m = meal("1,5 banane");
  assert.deepEqual([m.items[0].foodId, m.items[0].qty, m.items[0].g], ["banane", 1.5, 180]);
  assert.equal(m.label, "1,5 banane");

  m = meal("un yaourt grec");
  assert.deepEqual([m.items[0].foodId, m.items[0].g, m.items[0].qty], ["yaourt-grec", 150, 1]);

  m = meal("une part de pizza");
  assert.deepEqual([m.items[0].foodId, m.items[0].unit, m.items[0].g], ["pizza", "part", 125]);
  assert.equal(m.label, "1 part de pizza");

  m = meal("1/2 avocat");
  assert.deepEqual([m.items[0].foodId, m.items[0].qty, m.items[0].g], ["avocat", 0.5, 75]);
  assert.equal(m.label, "½ avocat");

  m = meal("un demi avocat");
  assert.equal(m.items[0].g, 75);

  m = meal("Poulet, riz et brocolis");
  assert.deepEqual(ids(m), ["poulet", "riz", "legumes"]);
  assert.equal(m.confidence, "moyenne", "portions usuelles");

  m = meal("200 g de fromage blanc 0% et 30 g de flocons d'avoine");
  assert.deepEqual(ids(m), ["fromage-blanc-0", "avoine"]);
  assert.deepEqual(m.items.map(i => i.g), [200, 30]);

  m = meal("steak frites salade");
  assert.deepEqual(ids(m), ["boeuf", "frites", "salade"]);

  m = meal("Deux tranches de pain complet avec du beurre");
  assert.deepEqual(ids(m), ["pain-complet", "beurre"]);
  assert.equal(m.items[0].g, 70);
  assert.equal(m.items[0].unit, "tranches");

  m = meal("Un café au lait et un croissant");
  assert.deepEqual(ids(m), ["cafe-lait", "croissant"]);

  m = meal("3 œufs brouillés, 2 tranches de jambon");
  assert.deepEqual(ids(m), ["oeuf", "jambon"]);
  assert.deepEqual(m.items.map(i => i.g), [165, 80]);

  m = meal("un verre de vin rouge");
  assert.deepEqual([m.items[0].foodId, m.items[0].g, m.items[0].unit], ["vin", 125, "verre"]);
  assert.equal(m.label, "1 verre de vin rouge");

  m = meal("Pâtes bolognaise");
  assert.deepEqual(ids(m), ["pates", "bolognaise"]);

  m = meal("une pinte de bière");
  assert.equal(m.items[0].g, 500);

  m = meal("12 makis");
  assert.deepEqual([m.items[0].foodId, m.items[0].g, m.items[0].unit], ["sushi", 240, "makis"]);

  m = meal("Skyr, fruits rouges et une poignée d'amandes");
  assert.deepEqual(ids(m), ["skyr", "fruits-rouges", "oleagineux"]);
  assert.equal(m.items[2].g, 30);

  m = meal("j'ai mangé un kebab frites ce midi");
  assert.deepEqual(ids(m), ["kebab", "frites"]);

  m = meal("omelette de 3 oeufs");
  assert.deepEqual(ids(m), ["oeuf"]);
  assert.equal(m.items[0].qty, 3);

  m = meal("une demi-baguette");
  assert.equal(m.items[0].g, 125);

  m = meal("un coca zéro");
  assert.deepEqual(ids(m), ["soda-zero"]);

  m = meal("des œufs");
  assert.equal(m.items[0].qty, 2, "pluriel sans nombre : deux");

  m = meal("200 ml de lait");
  assert.deepEqual([m.items[0].unit, m.items[0].qty, m.kcal], ["ml", 200, 96]);

  m = meal("1 kg de fraises");
  assert.equal(m.items[0].g, 1000);

  m = meal("riz et un truc bizarre inconnu");
  assert.equal(m.confidence, "basse");
  assert.ok(m.unknown.length > 0);

  m = meal("2 shakers de whey + 1 banane");
  assert.deepEqual(ids(m), ["whey", "banane"]);
  assert.equal(m.items[0].g, 60);

  m = meal("Poulet 200 g, riz 150 g");
  assert.deepEqual(m.items.map(i => i.g), [200, 150]);

  m = meal("2 tartines de pain complet avec du beurre");
  assert.deepEqual(ids(m), ["pain-complet", "beurre"], "la tartine est un contenant, pas un second pain");
  assert.deepEqual([m.items[0].unit, m.items[0].g], ["tartines", 70]);

  m = meal("Pizza 4 fromages entière");
  assert.deepEqual([ids(m), m.items[0].qty], [["pizza"], 1], "« 4 fromages » n'est pas une quantité");

  m = meal("un litre de coca");
  assert.deepEqual([m.items[0].qty, m.items[0].unit, m.items[0].g, m.confidence], [1, "l", 1000, "haute"]);

  m = meal("un demi-litre de lait");
  assert.deepEqual([m.items[0].qty, m.items[0].unit, m.items[0].g], [0.5, "l", 500]);

  m = meal("deux kilos de fraises");
  assert.deepEqual([m.items[0].unit, m.items[0].g, m.unknown], ["kg", 2000, []]);

  m = meal("des sushis");
  assert.ok(m.items[0].qty >= 6, "pluriel sans nombre : la portion usuelle");

  m = meal("boulettes de viande et pâtes");
  assert.deepEqual(ids(m), ["boulettes", "pates"]);
  assert.ok(m.items[0].qty > 1);

  m = meal("raclette");
  assert.deepEqual(ids(m), ["raclette"]);
  assert.ok(m.kcal > 900);

  m = meal("tartiflette et salade verte");
  assert.deepEqual(ids(m), ["tartiflette", "salade"]);
});

test("parseMeal : rien de reconnu → null ; entrées hostiles sans erreur", () => {
  assert.equal(parseMeal(""), null);
  assert.equal(parseMeal("   "), null);
  assert.equal(parseMeal("rien du tout"), null);
  assert.equal(parseMeal("blablabla"), null);
  assert.equal(parseMeal(/** @type {any} */ (null)), null);
  assert.equal(parseMeal(/** @type {any} */ (42)), null);
  assert.doesNotThrow(() => parseMeal("<script>alert(1)</script> riz ((( [[[ ***"));
  assert.doesNotThrow(() => parseMeal("riz ".repeat(5000)));
  const m = parseMeal("1e9 g de riz");
  assert.ok(!m || Number.isFinite(m.kcal));
});
