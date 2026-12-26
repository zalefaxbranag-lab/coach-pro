// @ts-check
/* Les repas de la démo : des chiffres vrais (ceux que l'app calculerait), et une assiette qui change. Un coach regarde
   la semaine d'Antoine en premier : « 250 g de poulet » sept midis de suite, et la démo sonne faux. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as E from "../../src/engine/index.js";
import { MEALS, MEAL_BANKS } from "../../src/demo/meals.js";
import { PHOTOS, SNAPS, STORIES, photoId } from "../../src/demo/plates.js";
import { foodOfTable } from "../../src/engine/food.js";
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

test("les aliments d'un plat de la démo sont ceux que l'app lit dans ces mots", () => {
  for (const bank of [MEALS, ...Object.values(MEAL_BANKS)]) {
    for (const [text, , , , foods] of [...bank.matin, ...bank.midi, ...bank.collation, ...bank.soir, ...(bank.plus?.midi || []), ...(bank.plus?.soir || [])]) {
      const read = E.foodsIn(text), r = parseMeal(text);
      assert.ok(read && read.all && r, text);
      const want = r.items.map((it, i) => { const said = read.foods[i].name; return `${it.foodId}:${it.g}${said !== foodOfTable(it.foodId, it.g)?.name ? `:${said.replace(/ /g, "_")}` : ""}`; }).join(" ");
      assert.equal(foods, want, text);
    }
  }
});

test("chaque photo de la démo existe, ses calories sont celles de ses aliments, et elle sert", () => {
  const used = new Set([...Object.values(STORIES).flatMap(s => Object.values(s.days).flat()).map(t => t.photo).filter(Boolean), ...Object.values(SNAPS).map(x => x.photo)]);
  for (const [name, p] of Object.entries(PHOTOS)) {
    const file = new URL(`../../src/demo/plats/${name}.jpg`, import.meta.url), size = fs.statSync(file).size;
    assert.ok(size > 10_000 && size < 160_000, `${name} : ${size} octets`);
    for (const [food, g, kcal, protein, carbs, fat] of p.foods) {
      assert.ok(g > 0 && kcal >= 0, `${name}, ${food}`);
      const sum = protein * 4 + carbs * 4 + fat * 9;
      assert.ok(Math.abs(sum - kcal) <= Math.max(12, kcal * 0.2), `${name}, ${food} : ${kcal} kcal pour ${Math.round(sum)} de macros`);
    }
    assert.ok(used.has(name), `${name} ne sert nulle part`);
  }
});

test("Julie : une semaine crédible, des photos, une collation souvent sautée (dite, jamais devinée), des suivis", () => {
  const w = simulate({ now: NOW, seed: DEMO_SEED }), id = "julie", days = w.days[id], c = w.clients.find(x => x.id === id);
  assert.ok(c && c.mealPlan && c.mealPlan.by === "coach");
  const meals = Object.values(days).flatMap(d => d.meals || []), photos = meals.filter(m => m.blobId);
  assert.ok(photos.length >= 4, `${photos.length} photos`);
  for (const m of photos) assert.ok(PHOTOS[String(m.blobId).replace("plat:", "")] && m.blobId === photoId(String(m.blobId).replace("plat:", "")), String(m.blobId));
  const wk = E.foodWeek(w, id, "2026-12-20");
  assert.ok(wk.full >= 4 && wk.avg.kcal && Math.abs(wk.avg.kcal - 2110) < 420, `${wk.full} journées, ${wk.avg.kcal} kcal`);
  assert.ok(wk.plants.length >= 10, `${wk.plants.length} végétaux`);
  const often = E.oftenSkipped(w, id, NOW);
  assert.ok(often && often.id === "gouter" && often.times >= 3, JSON.stringify(often));
  assert.equal(E.trackersOf(c).length, 2);
  // Il y a quatre jours, midi n'a pas été noté : rien ne dit « sauté ».
  const day = days["2026-12-17"];
  assert.ok(!((day.plan && day.plan.skip) || []).length, "un repas pas noté n'est pas un repas sauté");
});

test("aucune part absurde chez les 18 élèves : ni café d'un demi-litre, ni assiette de 1 500 kcal", () => {
  const w = simulate({ now: NOW, seed: DEMO_SEED });
  let n = 0;
  for (const [id, days] of Object.entries(w.days)) for (const [date, d] of Object.entries(days)) for (const m of d.meals || []) {
    n += 1;
    assert.ok(!m.kcal || (m.kcal >= 40 && m.kcal <= 1400), `${id}, ${date} : ${m.label} ${m.kcal} kcal`);
    for (const f of m.foods || []) assert.ok(f.g > 0 && f.g <= (/lait|café|eau|jus|soupe|thé/i.test(f.name) ? 420 : 450), `${id}, ${date} : ${f.name} ${f.g} g`);
  }
  assert.ok(n > 500, `${n} repas`);
});
