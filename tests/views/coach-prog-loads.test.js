// @ts-check
// NC-01, côté éditeur : « Modifier pour Julie » montre les charges de SA prochaine séance (pas celles du modèle), dans
// les mots de sa séance (« par haltère ») ; une charge changée et enregistrée par le chemin de l'éditeur (brouillon,
// `programToSave`, `rebaseDraft`) devient la cible de sa prochaine séance ; ne rien toucher ne change ni n'annonce rien.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { describeItem } from "../../src/domain/program.js";
import { patchItem, sameContent, programToSave, rebaseDraft } from "../../src/views/coach/editor-model.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Program} Program */
/** @typedef {import("../../src/lib/types.js").Item} Item */

const NOW = Date.parse("2026-12-21T09:30:00+01:00");
/** @type {World|null} */
let demo = null;
/** Démo du 21 décembre 2026 (calculée une fois). */
const world = () => (demo ||= simulate({ seed: 20261220, now: NOW }));

/** @param {Program} p @returns {(Item & { cur?: any })[]} */
const itemsOf = p => p.sessions.flatMap(s => s.blocks.flatMap(b => b.items));
/** @param {Program} p @param {string} exerciseId */
const itemOf = (p, exerciseId) => {
  const it = itemsOf(p).find(x => x.exerciseId === exerciseId);
  assert.ok(it, exerciseId);
  return it;
};

/**
 * L'éditeur ouvert sur le programme de Julie : version enregistrée et version montrée (comme `EditView`).
 * @param {World} w
 */
function open(w) {
  const saved = /** @type {Program} */ (E.programFor(w, "julie"));
  const shown = E.showLoads(w, "julie", saved, saved, NOW);
  /** Une modification du coach, repassée par l'éditeur (`draftApi.edit` puis `shownOf`). @param {Program} d @param {string} exerciseId @param {Record<string, any>} patch */
  const edit = (d, exerciseId, patch) => E.showLoads(w, "julie", patchItem(d, itemOf(d, exerciseId).id, patch), saved, NOW);
  /** « Enregistrer » : même chemin que l'éditeur. @param {Program} d */
  const save = d => E.updateProgram(w, { program: programToSave(rebaseDraft(JSON.parse(JSON.stringify(d)), saved)) }, NOW);
  return { saved, shown, edit, save };
}
/** Séance B de Julie telle qu'elle la verra (Démo › App élève › Julie › Commencer). @param {World} w @param {string} exerciseId */
function inSession(w, exerciseId) {
  const p = /** @type {Program} */ (E.programFor(w, "julie"));
  const s = p.sessions.find(x => x.blocks.some(b => b.items.some(i => i.exerciseId === exerciseId)));
  const it = E.todayFor(w, "julie", NOW, { sessionId: s && s.id })?.items.find(i => i.exerciseId === exerciseId);
  assert.ok(it, exerciseId);
  return it;
}

test("« Modifier pour Julie » montre les charges de sa prochaine séance, dans les mots de sa séance", async () => {
  const { perHandText } = await import("../../src/views/coach/editor-plan.js");
  const { nextLoadHint } = await import("../../src/views/coach/editor-panels.js");
  const w = world();
  const { saved, shown } = open(w);
  // Enregistré : les charges du modèle (6 kg, 28 kg) ; montré : celles de sa séance.
  for (const [ex, k] of /** @type {[string, number][]} */ ([["fentes-arriere", 6], ["tirage-vertical", 28]])) assert.equal(itemOf(saved, ex).kg, k, ex);
  for (const ex of ["fentes-arriere", "tirage-vertical", "presse-cuisses", "developpe-couche-halteres"]) {
    const it = inSession(w, ex);
    assert.equal(itemOf(shown, ex).kg, it.sets[0].kg, ex);
  }
  const fe = itemOf(shown, "fentes-arriere");
  assert.equal(fe.kg, 14);
  assert.match(perHandText(describeItem(fe), fe.exerciseId), /· 14 kg par haltère ·/);
  assert.equal(nextLoadHint(fe, "Julie", true), "Charge de la prochaine séance de Julie, d'après sa progression.");
  // Rien de modifié : pas de brouillon, rien à enregistrer.
  assert.ok(sameContent(open(w).shown, shown));
});

test("Tirage vertical et fentes arrière changés pour Julie : sa séance, son fil et l'éditeur disent la même chose", async () => {
  const { nextLoadHint } = await import("../../src/views/coach/editor-panels.js");
  const w = world();
  const { shown, edit, save } = open(w);
  const up = itemOf(shown, "tirage-vertical").kg;
  assert.equal(up, 32);
  let d = edit(shown, "tirage-vertical", { kg: 30 });
  d = edit(d, "fentes-arriere", { kg: 4 });
  assert.equal(itemOf(d, "tirage-vertical").kg, 30, "le choix du coach reste tel qu'il l'a écrit");
  assert.equal(nextLoadHint(itemOf(d, "fentes-arriere"), "Julie", true),
    "Julie fera 4 kg par haltère à sa prochaine séance, au lieu de 14 kg par haltère. Ensuite, sa progression repartira de ce que Julie aura fait.");
  assert.ok(!sameContent(d, shown));
  // Un brouillon gardé (rechargement) garde ce qui a été montré et changé.
  const kept = E.showLoads(w, "julie", JSON.parse(JSON.stringify(d)), /** @type {Program} */ (E.programFor(w, "julie")), NOW + 60000);
  assert.ok(sameContent(kept, d));
  const said = w.messages.length;
  const after = save(d);
  assert.deepEqual(after.messages.slice(said).map(m => m.text),
    ["Ton programme a été modifié par Léa : Séance B : Tirage vertical 32 kg → 30 kg ; Séance B : Fentes arrière 14 kg → 4 kg par haltère. Effet à ta prochaine séance."]);
  // Ce que voit l'éditeur après l'enregistrement = ce que l'élève verra.
  const tv = inSession(after, "tirage-vertical"), fe = inSession(after, "fentes-arriere");
  assert.deepEqual(tv.sets.map(s => s.kg), tv.sets.map(() => 30));
  assert.equal(tv.target.why, "Charge choisie par Léa : 30 kg.");
  assert.deepEqual(fe.sets.map(s => s.kg), fe.sets.map(() => 4));
  assert.equal(fe.target.why, "Charge choisie par Léa : 4 kg par haltère.");
  const again = open(after).shown;
  assert.equal(itemOf(again, "tirage-vertical").kg, 30);
  assert.equal(itemOf(again, "fentes-arriere").kg, 4);
  assert.equal(nextLoadHint(itemOf(again, "fentes-arriere"), "Julie", true),
    "Charge que tu as choisie pour la prochaine séance de Julie. Ensuite, sa progression repartira de ce que Julie aura fait.");
  // Le toast « Julie voit ces changements à sa prochaine séance » n'est dit que si quelque chose change pour elle.
  assert.equal(E.studentChanges(w, after, "julie", /** @type {Program} */ (E.programFor(w, "julie")), /** @type {Program} */ (E.programFor(after, "julie")), NOW).length, 2);
});

test("éditeur : charge changée puis remise, ou autre réglage changé : la progression de Julie continue, rien d'annoncé à tort", () => {
  const w = world();
  const { shown, edit, save } = open(w);
  // 14 → 4 → 14 : comme si rien n'avait été touché (pas de brouillon).
  const back = edit(edit(shown, "fentes-arriere", { kg: 4 }), "fentes-arriere", { kg: 14 });
  assert.ok(sameContent(back, shown));
  const said = w.messages.length;
  const same = save(shown);
  assert.equal(same.messages.length, said, "rien d'annoncé");
  assert.deepEqual(inSession(same, "fentes-arriere").sets, inSession(w, "fentes-arriere").sets);
  // Le repos seulement : il est annoncé, la charge de sa séance ne bouge pas (pas de choix noté).
  const rest = save(edit(shown, "fentes-arriere", { restSec: 90 }));
  const fe = itemOf(/** @type {Program} */ (E.programFor(rest, "julie")), "fentes-arriere");
  assert.equal(fe.kgAt, undefined);
  assert.equal(fe.kg, 6, "la charge enregistrée reste celle d'avant");
  assert.deepEqual(inSession(rest, "fentes-arriere").sets.map(s => s.kg), inSession(w, "fentes-arriere").sets.map(s => s.kg));
  const msg = rest.messages.slice(said).map(m => m.text);
  assert.equal(msg.length, 1);
  assert.match(msg[0], /^Ton programme a été modifié par Léa : Séance B : Fentes arrière .*repos 1 min 30.*Effet à ta prochaine séance\.$/);
  assert.doesNotMatch(msg[0], /6 kg/, "jamais la charge du modèle");
});

test("ce que dit l'éditeur sous la charge d'un élève : sans charge, première charge, choix gardé ; rien pour un modèle", async () => {
  const { nextLoadHint, nextSecHint } = await import("../../src/views/coach/editor-panels.js");
  const then = "Ensuite, sa progression repartira de ce que Julie aura fait.";
  /** @param {Record<string, any>} x */
  const it = x => /** @type {any} */ ({ id: "i", name: "Fentes arrière", ...x });
  assert.equal(nextLoadHint(it({ cur: { kg: 14, pct: null } }), "Julie", true), `Julie le fera sans charge à sa prochaine séance, au lieu de 14 kg par haltère. ${then}`);
  assert.equal(nextLoadHint(it({ kg: 10, cur: { kg: null, pct: null } }), "Julie", false), `Julie fera 10 kg à sa prochaine séance. ${then}`);
  assert.equal(nextLoadHint(it({ cur: { kg: null, pct: null, chosen: true } }), "Julie", false), `Sans charge à la prochaine séance de Julie, comme tu l'as choisi. ${then}`);
  assert.equal(nextLoadHint(it({ pct: 70, cur: { kg: 40, pct: null } }), "Julie", false), "Le % du max ne se voit pas dans la séance de Julie : sa charge suit sa progression.");
  assert.equal(nextLoadHint(it({ kg: 12 }), "", true), "", "modèle : rien");
  assert.equal(nextSecHint(it({ sec: 15, cur: { sec: 40 } }), "Julie"), "Julie tiendra 15 s à sa prochaine séance, au lieu de 40 s. Ensuite, sa progression repartira du temps tenu.");
  assert.equal(nextSecHint(it({ sec: 40, cur: { sec: 40 } }), "Julie"), "Durée de la prochaine séance de Julie, d'après sa progression.");
});
