// @ts-check
// « Mon profil » en solo (VE-15, fin) : une élève qui continue sans son coach peut changer son niveau, son objectif, le suivi
// de ses repas et sa cible ; seul ce qui change est enregistré.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { formOf, patchOf, targetLine, profileSummary, MEALS } from "../../src/views/student/solo-profile.js";

const NOW = Date.parse("2026-12-21T09:30:00+01:00");
/** @param {unknown} s */
const sp = s => String(s).replace(/[\u00a0\u202f]/g, " ");
/** Julie, calories suivies avec une cible de 1 400 kcal fixée par Léa, continue seule. */
function alone() {
  let w = simulate({ seed: 7, now: NOW });
  w = E.updateClient(w, { clientId: "julie", patch: { nutrition: "calories", targets: { kcal: 1400, protein: 100 } } }, NOW);
  const solo = /** @type {import("../../src/lib/types.js").World} */ (E.soloWorldFrom(w, "julie", NOW));
  return { w: solo, me: /** @type {import("../../src/lib/types.js").Client} */ (E.clientOf(solo, "julie")) };
}

test("ouvrir et fermer « Mon profil » ne change rien ; un seul champ changé, un seul champ enregistré", () => {
  const { me } = alone();
  assert.deepEqual(patchOf(formOf(me), me), {});
  assert.deepEqual(patchOf({ ...formOf(me), firstName: "  Julia " }, me), { firstName: "Julia" });
  assert.deepEqual(patchOf({ ...formOf(me), firstName: "  " }, me), {}, "prénom vidé : rien");
  assert.deepEqual(patchOf({ ...formOf(me), level: "expert" }, me), { level: "expert" });
  assert.deepEqual(patchOf({ ...formOf(me), goal: "force" }, me), { goal: { type: "force", label: "Force" } });
});

test("la cible du coach : gardée par défaut, recalculée à la demande, retirée quand on arrête les chiffres", () => {
  const { w, me } = alone();
  const f = formOf(me);
  assert.equal(f.keep, true);
  assert.match(sp(targetLine(w, me, f, NOW)), /^Ta cible reste : 1 [\d]{3} kcal par jour, en moyenne sur la semaine\.$/);
  const again = { ...f, keep: false };
  assert.deepEqual(patchOf(again, me), { targets: null });
  assert.match(sp(targetLine(w, me, again, NOW)), /^Ta cible : [12] \d{3} kcal par jour, en moyenne sur la semaine\. Calculée d'après ton poids, elle suivra tes pesées\.$/);
  const free = E.updateClient(w, { clientId: me.id, patch: patchOf(again, me) }, NOW);
  const mine = E.targetFor(/** @type {any} */ (E.clientOf(free, me.id)), E.daysOf(free, me.id), "2026-12-21", { program: E.programFor(free, me.id) }).target;
  assert.equal(mine?.byCoach, false);
  assert.deepEqual(patchOf({ ...f, meals: "habitudes" }, me), { nutrition: "habitudes", targets: null }, "sans chiffres : plus de cible gardée en silence");
  assert.equal(targetLine(w, me, { ...f, meals: "habitudes" }, NOW), "");
});

test("de quoi calculer : demandé seulement avec des chiffres, dit en clair ; une année tapée de travers n'est pas enregistrée", () => {
  const { w } = alone();
  const bare = E.updateClient(w, { clientId: "julie", patch: { targets: null, sex: "X" } }, NOW);
  const me = /** @type {any} */ ({ .../** @type {any} */ (E.clientOf(bare, "julie")), birthYear: undefined });
  const w2 = { ...bare, clients: [me] };
  assert.equal(sp(targetLine(w2, me, formOf(me), NOW)), "Pour calculer une cible, il manque ton année de naissance et ton sexe, pour le calcul. Sans ça, seulement tes totaux.");
  assert.deepEqual(patchOf({ ...formOf(me), year: "94" }, me), {});
  assert.deepEqual(patchOf({ ...formOf(me), year: "1994", sex: "F" }, me), { birthYear: 1994, sex: "F" });
  assert.deepEqual(patchOf({ ...formOf(me), year: "1994", meals: "habitudes" }, me), { nutrition: "habitudes" }, "sans chiffres, rien de plus n'est gardé");
});

test("résumé de la ligne, et le niveau qui change le suivi des repas par défaut", () => {
  const { me } = alone();
  assert.equal(profileSummary(me), "Complet · Remise en forme · calories suivies");
  const plain = /** @type {any} */ ({ ...me, nutrition: undefined, targets: undefined });
  assert.equal(formOf(plain).meals, "habitudes");
  assert.deepEqual(patchOf({ ...formOf(plain), level: "essentiel" }, plain), { level: "essentiel", nutrition: "habitudes" }, "ce que l'écran montrait est gardé");
  for (const m of Object.values(MEALS)) assert.ok(m.label.length <= 10 && /\.$/.test(m.text));
});
