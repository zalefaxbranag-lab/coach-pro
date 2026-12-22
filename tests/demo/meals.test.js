// @ts-check
/* Les repas de la démo : des chiffres vrais (ceux que l'app calculerait), et une assiette qui change. Un coach regarde
   la semaine d'Antoine en premier : « 250 g de poulet » sept midis de suite, et la démo sonne faux. */
import test from "node:test";
import assert from "node:assert/strict";
import { MEALS, MEAL_BANKS } from "../../src/demo/meals.js";
import { parseMeal } from "../../src/domain/nutrition.js";
import { simulate } from "../../src/demo/simulate.js";
import { DEMO_SEED } from "../../src/config.js";

const DAY = 864e5, NOW = Date.parse("2026-12-21T08:30:00Z");

test("chaque plat de la démo a les chiffres que l'app donnerait à ce texte", () => {
  let n = 0;
  for (const bank of [MEALS, ...Object.values(MEAL_BANKS)]) {
    for (const [text, label, kcal, protein] of [...bank.matin, ...bank.midi, ...bank.collation, ...bank.soir, ...(bank.plus?.midi || []), ...(bank.plus?.soir || [])]) {
      const r = /** @type {any} */ (parseMeal(text));
      assert.deepEqual([r.label, r.kcal, r.protein], [label, kcal, protein], text);
      n += 1;
    }
  }
  assert.ok(n > 40, `${n} plats`);
});

test("Antoine et Karim : ni la même assiette deux jours de suite, ni la même viande midi et soir ; autour de la cible", () => {
  const w = simulate({ now: NOW, seed: DEMO_SEED });
  const main = (/** @type {string} */ t) => t.split(",")[0];
  for (const id of ["antoine", "karim"]) {
    const days = w.days[id], keys = Object.keys(days).filter(k => k < "2026-12-21" && (days[k].meals || []).length >= 3).sort().slice(-28);
    assert.ok(keys.length >= 9, `${id} : ${keys.length} journées notées`);
    /** Midi et dîner d'une journée. @param {string} k */
    const plates = k => (days[k].meals || []).filter((/** @type {any} */ m) => m.kcal >= 500).map((/** @type {any} */ m) => main(m.text)).slice(-2);
    let same = 0;
    keys.forEach((k, i) => {
      const [noon, night] = plates(k);
      assert.notEqual(noon, night, `${id}, ${k} : ${noon} midi et soir`);
      if (i && Date.parse(k) - Date.parse(keys[i - 1]) === DAY && plates(keys[i - 1])[0] === noon) same += 1;
    });
    assert.equal(same, 0, `${id} : la même chose deux midis de suite`);
    const noons = new Set(keys.map(k => plates(k)[0]));
    assert.ok(noons.size >= 4, `${id} : ${[...noons].join(" · ")}`);
  }
});

test("la baisse de calories proposée à Antoine est la même tous les jours de la semaine : −150, depuis 2 500", () => {
  for (let i = 0; i < 7; i += 1) {
    const now = NOW + i * DAY, w = simulate({ now, seed: DEMO_SEED });
    const d = w.decisions.filter(x => x.clientId === "antoine" && x.kind === "calories").pop();
    assert.ok(d, `jour ${i} : pas de proposition`);
    assert.deepEqual([d.data.from, d.data.to], [2500, 2350], `jour ${i} : ${d.title}`);
  }
});
