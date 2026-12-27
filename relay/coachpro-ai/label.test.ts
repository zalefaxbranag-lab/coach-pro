/** Étiquettes et balances : ce que deux lectures permettent d'affirmer. Les lectures sont celles de vraies photos, le plus souvent telles que le modèle les a rendues. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { fits, fromTable, gramsIn, judge, type LabelOut, offLabel, pieceIn, printed, proofOf, weightOf } from "./label.ts";
import type { RawLook, RawTable } from "./schemas.ts";

/** Lecture par champs. */
const A = (o: Partial<RawLook>): RawLook => ({
  kind: "etiquette", columns: "pour 100 g", per: "100g", kj: "", kcal: "", fat: "", sat: "", carbs: "", sugars: "", fiber: "", protein: "", salt: "", portion: "", portion_kcal: "", net: "", name: "", weight: "", unit: "", ...o,
});
/** Lecture ligne par ligne. */
const B = (columns: string[], rows: string[][], o: Partial<RawTable> = {}): RawTable => ({
  kind: "etiquette", tables: "1", columns, rows: rows.map(([text, ...values]) => ({ text, values })), portion: "", net: "", name: "", weight: "", unit: "", ...o,
});
const label = (...looks: (RawLook | null)[]): LabelOut => {
  const v = judge(looks);
  assert.equal(v.kind, "etiquette");
  return v as LabelOut;
};
const four = (v: LabelOut) => [v.values.kcal, v.values.protein, v.values.carbs, v.values.fat];

test("nombres, poids et pièces imprimés", () => {
  for (const [s, n] of [["12,5 g", 12.5], ["1 850 kJ", 1850], ["1\u202f850", 1850], ["< 0,5 g", 0.5], ["traces", 0], ["-", 0], ["", null], ["g", null]] as const) assert.equal(printed(s), n, s);
  for (const [s, n] of [["1 biscuit = 12,5 g", 12.5], ["4 x 125 g", 500], ["0,850 kg", 850], ["1,5 L", 1500], ["33 cl", 330], ["1 000 g", 1000], ["3 parts", null]] as const) assert.equal(gramsIn(s), n, s);
  assert.equal(pieceIn("1 biscuit (12,5 g)"), "1 biscuit");
  assert.equal(pieceIn("Une portion de 30 g"), "");
});

test("deux façons de lire, les mêmes chiffres, et ils se prouvent : étiquette sûre", () => {
  const a = A({ kj: "923", kcal: "219", fat: "5,8", sat: "3,7", carbs: "35,7", sugars: "25,7", fiber: "2", protein: "5", salt: "0,2", net: "500g", name: "Far Breton aux pommes" });
  const text = "Valeurs nutritionnelles moyennes pour 100 g : Energie : 923 kj, 219 kcal, Mat. Grasses : 5,8 g dont acides gras saturés : 3.7 g, Glucides : 35.7 g dont sucres : 25.7 g, Fibres : 2 g, Protéines : 5 g, Sel : 0.2 g";
  const v = label(a, fromTable(B(["pour 100 g"], [[text, "923 kJ, 219 kcal"]], { tables: "0", net: "500g" })));
  assert.deepEqual([v.sure, four(v), v.net, v.name, v.unit, v.per, v.doubt], [true, [219, 5, 35.7, 5.8], 500, "Far Breton aux pommes", "g", "100", []]);
});

test("la même façon de lire deux fois ne prouve rien : jamais sûre", () => {
  const a = A({ kj: "923", kcal: "219", fat: "5,8", carbs: "35,7", fiber: "2", protein: "5" });
  assert.equal(label(a, { ...a }).sure, false);
  assert.equal(label(a, null).sure, false);
  assert.equal(label(null, a).sure, false);
});

test("protéines lues sur la ligne des fibres par les deux : à vérifier, et ce sont les protéines qu'on montre", () => {
  // Sur l'emballage : fibres 2,5 g et protéines 5 g ; les deux lectures ont glissé d'une ligne.
  const v = label(
    A({ kj: "2158 kJ", kcal: "516 kcal", fat: "27 g", sat: "2,4 g", carbs: "62 g", sugars: "4,2 g", fiber: "4,2 g", protein: "2,5 g", salt: "3 g", portion: "25 g", portion_kcal: "129 kcal" }),
    fromTable(B(["pour 100 g", "par 1/3 sachet (25 g)", "% AR"], [
      ["Energie", "2158 kJ / 516 kcal", "540 kJ / 129 kcal", "6%"], ["Matières grasses / dont saturés", "27 g / 2,4 g", "6,8 g / 0,6 g", "10% / 3%"], ["Glucides / dont sucres", "62 g / 4,2 g", "16 g", "6%"],
      ["Fibres alimentaires", "4,2 g", "1,1 g", "1%"], ["Protéines", "2,5 g", "0,6 g", ""], ["Sel", "3 g", "0,75 g", "13%"],
    ], { portion: "25 g" })),
  );
  assert.deepEqual([v.sure, v.doubt, v.portion], [false, ["protein"], 25]);
});

test("« 5,6 » lu pour « 5,9 » par les deux, calories justes : les kJ le trahissent, et ce sont les glucides qu'on montre", () => {
  const v = label(
    A({ kj: "145", kcal: "34", fat: "0,6g", sat: "0,2g", carbs: "5,6g", sugars: "0,2", protein: "1,3g", salt: "4,9g", net: "125 g", name: "câpres" }),
    fromTable(B(["pour 100 g"], [["Valeur énergétique", "34 kcal / 145 kJ"], ["Matières grasses", "0,6 g"], ["Acides gras saturés", "0,2 g"], ["Glucides", "5,6 g"], ["Sucres", "0,2 g"], ["Protéines", "1,3 g"], ["Sel", "4,9 g"]])),
  );
  assert.deepEqual([v.sure, v.doubt, v.values.kcal], [false, ["carbs"], 34]);
});

test("les kcal lues 228 au lieu de 226 par les deux : les kJ et les grammes le trahissent", () => {
  const v = label(
    A({ kj: "955kJ", kcal: "228 kcal", fat: "3.8 g", sat: "20.21 g/Kg", carbs: "40.4 g", sugars: "11.3 g", protein: "7.5 g", salt: "0.8 g", net: "300g" }),
    fromTable(B(["pour 100g"], [["Energie", "955kJ / 228 kcal"], ["Matières Grasses Totales", "3.8 g"], ["Acides gras saturés", "20.21 g/Kg"], ["Glucides", "40.4 g"], ["Sucres", "11.3 g"], ["Protéines", "7.5 g"], ["Sel", "0.8 g"]])),
  );
  assert.deepEqual([v.sure, v.doubt], [false, ["kcal"]]);
});

test("un premier chiffre caché par un pli (2,2 pour 3,2 g) : les deux sommes le réclament", () => {
  const v = label(
    A({ kj: "261kJ", kcal: "62kcal", fat: "2,2g", sat: "1,8g", carbs: "2,3g", sugars: "1,7g", protein: "6,0g", salt: "0,3g" }),
    fromTable(B(["pour 100 g"], [["Energie", "261 kJ / 62 kcal"], ["Matières grasses", "2,2 g"], ["dont acides gras saturés", "1,8 g"], ["Glucides", "2,3 g"], ["dont sucres", "1,7 g"], ["Protéines", "6,0 g"], ["Sel", "0,3 g"]])),
  );
  assert.deepEqual([v.sure, v.doubt, four(v)], [false, ["fat"], [62, 6, 2.3, 2.2]]);
});

test("désaccord sur les kcal (278 ou 276) : la seule lecture qui se prouve l'emporte", () => {
  const v = label(
    A({ kj: "1158 kJ", kcal: "278 kcal", fat: "13 g", sat: "11 g", carbs: "37 g", sugars: "27 g", fiber: "0,9 g", protein: "2,4 g", salt: "0,19 g", portion: "69,8 g", portion_kcal: "193 kcal" }),
    fromTable(B(["pour 100 g", "par portion (69,8 g)", "% par 69,8 g"], [
      ["Valor energético", "1158 kJ / 276 kcal", "808 kJ / 193 kcal", "10%"], ["Grasas / Lípidos", "13 g", "9,1 g", "13%"], ["das quais saturadas / de los cuales saturadas", "11 g", "7,7 g", "38%"],
      ["Hidratos de carbono / de los cuales azúcares", "37 g", "26 g", "10%"], ["dos quais açúcares", "27 g", "19 g", "21%"], ["Fibra alimentaria / Fibra", "0,9 g", "0,6 g", "3%"], ["Proteínas", "2,4 g", "1,7 g", "3%"], ["Sal", "0,19 g", "0,13 g", "2%"],
    ], { portion: "69,8 g", net: "419 g (6 x 69,8 g)" })),
  );
  assert.deepEqual([v.sure, four(v), v.portion], [true, [276, 2.4, 37, 13], 69.8]);
});

test("la colonne d'une galette prise pour celle de 100 g : jamais sûre, et c'est la bonne colonne qui se montre", () => {
  const v = label(
    A({ columns: "pour 100g | par galette", kj: "1024kJ", kcal: "244kcal", fat: "8g", sat: "4,8g", carbs: "31,4g", sugars: "5g", fiber: "2,1g", protein: "10,7g", salt: "1,1g", portion_kcal: "163kcal" }),
    fromTable(B(["pour 100 g", "par galette"], [["Valeur énergétique", "163kcal 683kj", "244kcal 1024kJ"], ["Mat. grasses dont acides gras saturés", "5,3g 3,2g", "8g 4,8g"], ["Glucides dont sucres", "20,9g 3,3g", "31,4g 5g"], ["Fibres", "1,4g", "2,1g"], ["Protéines", "7,1g", "10,7g"], ["Sel", "1,1g", "1,7g"]])),
  );
  assert.deepEqual([v.sure, four(v), v.doubt.length], [false, [163, 7.1, 20.9, 5.3], 4]);
});

test("les bonbons ne suivent pas le calcul : sûrs quand toutes les lignes sont pareilles, sinon à vérifier", () => {
  const a = A({ kj: "1629 kJ", kcal: "383 kcal", fat: "< 0,5 g", sat: "< 0,5 g", carbs: "93 g", sugars: "74 g", protein: "< 0,5 g", salt: "0,01 g" });
  const rows = (sugars: string) => B(["pour 100 g"], [["Valeur énergétique / Energy value", "1629 kJ / 383 kcal"], ["Matières grasses / Fats", "< 0,5 g"], ["dont acides gras saturés / of which saturates", "< 0,5 g"], ["Glucides / Carbohydrates", "93 g"], ["dont sucres / of which sugars", sugars], ["Protéines / Protein", "< 0,5 g"], ["Sel / Salt", "0,01 g"]]);
  assert.equal(fits(a), "à part");
  const v = label(a, fromTable(rows("74 g")));
  assert.deepEqual([v.sure, four(v)], [true, [383, 0, 93, 0]], "« < 0,5 g » compte zéro");
  assert.equal(label(a, fromTable(rows("71 g"))).sure, false);
});

test("deux recettes sur la même boîte : les chiffres de la première, jamais sûrs", () => {
  const v = label(
    A({ columns: "pour 100 g | % AR", kj: "403", kcal: "95", fat: "<0,5", sat: "<0,01", carbs: "1,3", sugars: "traces", protein: "22,5", salt: "0,26" }),
    fromTable(B(["pour 100 g", "% AR"], [["Energie", "403 kJ - 95 kcal", "5%"], ["Matières grasses", "<0,5 g", "<1%"], ["- dont acides gras saturés", "<0,01 g", "<1%"], ["Glucides", "1,3 g", "<1%"], ["- dont sucres", "traces", "45%"], ["Protéines", "22,5 g", "4%"], ["Sel", "0,26 g", ""]], { tables: "2" })),
  );
  assert.deepEqual([v.sure, v.twin, four(v)], [false, true, [95, 22.5, 1.3, 0]]);
});

test("des grammes sans intitulé : une ligne a glissé, l'accord ne suffit plus", () => {
  const t = fromTable(B(["pour 100 g"], [["Energie", "706 kJ / 169 kcal"], ["Matières grasses", "3,5 g"], ["", "1,2 g"], ["Glucides", "39,7 g"], ["dont sucres", "39,6 g"], ["Protéines", "39,6 g"], ["Sel", "0,1 g"]]));
  assert.equal(t.slid, true);
  assert.equal(label(A({ kj: "706 kJ", kcal: "169 kcal", fat: "3,5 g", carbs: "39,7 g", sugars: "39,6 g", protein: "39,6 g", salt: "0,1 g" }), t).sure, false);
});

test("une impossibilité se voit : partie plus grande que le tout, plus de 100 g, colonnes et énergies qui se contredisent", () => {
  const ok = { kj: "683", kcal: "163", fat: "5,3", sat: "3,2", carbs: "20,9", sugars: "3,3", fiber: "1,4", protein: "7,1" };
  assert.equal(offLabel(A(ok)), null);
  assert.equal(offLabel(A({ ...ok, sat: "6" })), "saturés au-dessus des lipides");
  assert.equal(offLabel(A({ ...ok, sugars: "23" })), "sucres au-dessus des glucides");
  assert.equal(offLabel(A({ ...ok, carbs: "92" })), "plus de 100 g");
  assert.equal(offLabel(A({ ...ok, kcal: "1630" })), "énergie impossible");
  assert.equal(offLabel(A({ ...ok, kj: "1024" })), "kJ et kcal");
  assert.equal(offLabel(A({ ...ok, portion: "150 g", portion_kcal: "163" })), "colonnes");
  assert.equal(offLabel(A({ ...ok, protein: "" })), "incomplet");
  assert.equal(proofOf(A({ ...ok, protein: "" })), null);
});

test("seulement une colonne par portion : ramenée à 100 g quand son poids est écrit, sinon rendue telle quelle, à vérifier", () => {
  const a = A({ columns: "par portion", per: "portion", kj: "343", kcal: "82", fat: "2,7", carbs: "10,5", fiber: "0,7", protein: "3,6", portion: "50 g" });
  const t = fromTable(B(["par portion de 50 g"], [["Energie", "343 kJ / 82 kcal"], ["Lipides", "2,7 g"], ["Glucides", "10,5 g"], ["Fibres", "0,7 g"], ["Protéines", "3,6 g"]], { portion: "50 g" }));
  const v = label(a, t);
  assert.deepEqual([v.per, four(v), v.portion, v.sure], ["100", [164, 7.2, 21, 5.4], 50, true]);
  const w = label({ ...a, portion: "" }, { ...t, portion: "" });
  assert.deepEqual([w.per, four(w), w.sure], ["portion", [82, 3.6, 10.5, 2.7], false]);
});

test("une boisson se compte pour 100 ml, une pièce porte son nom", () => {
  const a = A({ per: "100ml", columns: "pour 100 ml", kj: "180", kcal: "42", fat: "0", carbs: "10,6", sugars: "10,6", protein: "0", salt: "0", net: "33 cl" });
  const v = label(a, fromTable(B(["pour 100 ml"], [["Energie", "180 kJ / 42 kcal"], ["Matières grasses", "0 g"], ["Glucides", "10,6 g"], ["dont sucres", "10,6 g"], ["Protéines", "0 g"], ["Sel", "0 g"]], { net: "33 cl" })));
  assert.deepEqual([v.unit, v.net, v.sure], ["ml", 330, true]);
  assert.equal(label(A({ kcal: "450", fat: "20", carbs: "60", protein: "6", portion: "1 biscuit = 12,5 g" }), null).piece, "1 biscuit");
});

test("balance : le même poids lu deux fois est sûr ; négatif, vide ou sans unité ne l'est pas", () => {
  const s = (weight: string, unit = "g", name = ""): RawLook => A({ kind: "balance", per: "", columns: "", weight, unit, name });
  assert.deepEqual(judge([s("152", "g", "riz cuit"), { ...s("152"), way: "lignes" }]), { kind: "balance", g: 152, unit: "g", name: "Riz cuit", sure: true });
  assert.deepEqual(judge([s("1.234", "kg"), s("1.234", "kg")]), { kind: "balance", g: 1234, unit: "g", name: "", sure: true });
  assert.equal((judge([s("152"), s("132")]) as { sure: boolean }).sure, false);
  assert.equal((judge([s("152", ""), s("152", "")]) as { sure: boolean }).sure, false);
  assert.deepEqual(judge([s("-12"), s("")]), { kind: "repas" });
  assert.equal(weightOf(s("5.5", "oz")), 155.9);
  assert.equal(weightOf(s("16000")), null);
});

test("un plat reste un plat ; rien ne se dit que d'une seule voix ; un tableau illisible ne se devine pas", () => {
  const kind = (k: RawLook["kind"]) => A({ kind: k, per: "", columns: "" });
  assert.deepEqual(judge([kind("repas"), kind("repas")]), { kind: "repas" });
  assert.deepEqual(judge([kind("rien"), kind("repas")]), { kind: "repas" });
  assert.deepEqual(judge([kind("rien"), kind("rien")]), { kind: "rien" });
  assert.deepEqual(judge([null, null]), { kind: "repas" });
  assert.deepEqual(judge([A({ kind: "etiquette" }), fromTable(B(["pour 100 g"], [["Energie", "296 k"], ["Protéines"]]))]), { kind: "rien" });
});

test("un nom de produit interdit par la charte ne passe pas", () => {
  assert.equal(label(A({ kcal: "100", fat: "0", carbs: "25", protein: "0", name: "ordonnance du patient" }), null).name, "");
});
