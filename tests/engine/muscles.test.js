// @ts-check
// La carte du corps : chaque exercice y a sa place, l'échauffement n'y compte pas, et la phrase dit vrai.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { EXERCISES } from "../../src/domain/exercises.js";
import { MUSCLES, THE_MUSCLE, musclesOf } from "../../src/domain/muscles.js";
import { simulate } from "../../src/demo/simulate.js";
import { BodyMap, heat } from "../../src/ui/body-map.js";
import { programSummary, newProgram, newSession, newBlock, newItem } from "../../src/domain/program.js";

test("tout exercice de force est quelque part sur la carte ; le cardio et la mobilité n'y sont pas", () => {
  for (const e of EXERCISES) {
    const m = musclesOf(e.id);
    for (const [id, part] of m) assert.ok(MUSCLES[id] && THE_MUSCLE[id] && part > 0 && part <= 1, `${e.id} : ${id}`);
    if (["bas", "haut", "tronc"].includes(e.region) && e.pattern !== "perinee") assert.ok(m.some(([, p]) => p === 1), `${e.id} (${e.pattern}) : aucun muscle principal`);
    if (e.region === "mobilite" || e.pattern === "cardio") assert.equal(m.length, 0, e.id);
  }
  assert.deepEqual(musclesOf("inconnu"), []);
  assert.equal(musclesOf("souleve-de-terre")[0][0], "arriere");
});

test("un programme : ses séries par semaine, l'échauffement à part", () => {
  const item = (/** @type {string} */ id, /** @type {number} */ sets) => ({ .../** @type {any} */ (newItem(id)), sets });
  const s = newSession({ name: "A", blocks: [newBlock("mobilite", { items: [item("squat", 3)] }), newBlock("series", { items: [item("squat", 4), item("developpe-couche", 2)] })] });
  const p = newProgram({ sessions: [s], schedule: { mode: "souple", perWeek: 2 } });
  const m = E.programMuscles(p);
  assert.equal(m.share.cuisses, 1);
  assert.equal(m.list.find(x => x.id === "cuisses")?.sets, 8, "4 séries, deux fois par semaine ; celles de l'échauffement ne comptent pas");
  assert.equal(m.list.find(x => x.id === "fessiers")?.sets, 4, "un muscle qui aide compte une demi-série");
  assert.equal(m.list.find(x => x.id === "poitrine")?.sets, 4);
  assert.ok(programSummary(p));
  assert.deepEqual(E.programMuscles(null).list, []);
});

test("la phrase : surtout quoi, et rien quand il y a trop peu à dire", () => {
  const w = simulate({ now: Date.now() });
  let said = 0;
  for (const c of w.clients) {
    const m = E.muscleWork(w, c.id, Date.now()), s = E.muscleSaid(m);
    if (m.total < 6) assert.equal(s, "", c.id);
    else { said++; assert.match(s, /^(Surtout (le|la|les|l')|Tout le corps)/, `${c.id} : ${s}`); assert.ok(!/\.\./.test(s)); }
    assert.ok(m.list.every((x, i) => x.share <= 1 && (!i || x.share <= m.list[i - 1].share)), c.id);
  }
  assert.ok(said >= 12, `${said} élèves ont une carte`);
  assert.equal(E.muscleSaid({ list: [], share: {}, total: 0, cardio: 0 }), "");
  assert.equal(E.musclesMissing({ list: [], share: {}, total: 0, cardio: 0 }), "");
});

test("le dessin : cinq pas, du repos au plus travaillé, et une phrase pour qui ne le voit pas", () => {
  assert.deepEqual([undefined, 0, .1, .25, .3, .5, .6, .75, .9, 1].map(v => heat(/** @type {any} */ (v))), [0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);
  const svg = BodyMap({ share: { dos: 1 }, label: "Le corps : le dos" });
  assert.equal(svg.props.role, "img");
  assert.equal(svg.props["aria-label"], "Le corps : le dos");
});
