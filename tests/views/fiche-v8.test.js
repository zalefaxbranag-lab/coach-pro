// @ts-check
// Le coach note la taille, l'année de naissance et le sexe d'un élève (« il manque sa taille » avait beau le dire, aucun écran ne
// permettait de l'écrire) : dans « Nutrition » (« Compléter sa fiche ») et dans « Modifier la fiche ». L'élève le lit et peut corriger ;
// si son poids n'est pas partagé, la cible calculée ne le trahit pas.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rendu } from "../rendu.js";
import { html } from "../../src/lib/html.js";
import { store, emptyWorld } from "../../src/lib/store.js";
import * as E from "../../src/engine/index.js";
import { addDays } from "../../src/lib/dates.js";
import { checkVocabulary } from "../../src/ai/safety.js";
import { NutritionSection, targetLine } from "../../src/views/coach/client-admin.js";
import { MealsBody } from "../../src/views/coach/client-today.js";
import { ficheEffects, ficheErrors, ficheForm, fichePatch, saveFiche } from "../../src/views/coach/client-edit.js";
import { bodyErrors, bodyForm, bodyMissing, bodyPatch, bodySaid } from "../../src/views/shared/body-fields.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Client} Client */

const DAY = "2026-12-21", NOW = Date.parse("2026-12-21T09:30:00+01:00"), ID = "nadia";
/** @param {unknown} s */
const sp = s => String(s).replace(/[\u00a0\u202f]/g, " ");
/** Nadia, arrivée hier, suivie en calories, rien sur sa fiche. @param {any} [o] @returns {World} */
function world(o = {}) {
  let w = /** @type {World} */ ({ ...emptyWorld("test"), coach: /** @type {any} */ ({ firstName: "Léa", lastName: "Martin", color: "violet", word: "élève", timezone: "Europe/Paris" }) });
  w = E.addClient(w, { id: ID, firstName: "Nadia", level: "complet", goal: { type: "perte_de_poids", label: "Perte de poids" }, timezone: "Europe/Paris", templateId: "tpl-fullbody-debutant", nutrition: o.mode || "calories" }, NOW - 2 * 86400000);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, NOW - 86400000);
  w = E.setConsent(w, { clientId: ID, scope: "corps", value: o.corps !== false }, NOW - 86000000);
  if (o.kg) w = E.logWeight(w, { clientId: ID, kg: o.kg }, NOW - 3600000);
  return w;
}
/** @param {World} w @returns {Client} */
const C = w => /** @type {Client} */ (E.clientOf(w, ID));

test("les champs : seul ce qui change part, un champ vidé retire, une faute n'enregistre rien", () => {
  const w = world(), c = C(w), f = bodyForm(c);
  assert.deepEqual(f, { cm: "", year: "", sex: "X" });
  assert.deepEqual(bodyPatch(c, f, DAY), {});
  assert.deepEqual(bodyPatch(c, { cm: "1,68", year: "34 ans", sex: "F" }, DAY), { heightCm: 168, birthYear: 1992, sex: "F" });
  assert.deepEqual(bodyPatch(c, { cm: "16", year: "92", sex: "X" }, DAY), {});
  assert.deepEqual(bodyErrors({ cm: "16", year: "92", sex: "X" }, DAY), { cm: "En centimètres, par exemple 168.", year: "Quatre chiffres, par exemple 1992." });
  const n = E.updateClient(w, { clientId: ID, patch: { heightCm: 168, birthYear: 1992, sex: "F" } }, NOW);
  assert.deepEqual(bodyPatch(C(n), bodyForm(C(n)), DAY), {});
  assert.deepEqual(bodyPatch(C(n), { cm: "1m68", year: " 1992 ", sex: "F" }, DAY), {}, "la même taille dite autrement : rien à enregistrer");
  assert.deepEqual(bodyPatch(C(n), { cm: " ", year: "", sex: "X" }, DAY), { heightCm: null, birthYear: null, sex: "X" });
  const gone = C(E.updateClient(n, { clientId: ID, patch: { heightCm: null, birthYear: null, sex: "X" } }, NOW));
  assert.ok(!("heightCm" in gone) && !("birthYear" in gone) && gone.sex === "X", "retiré pour de bon");
  assert.deepEqual([sp(bodySaid(C(n), DAY)), bodySaid(c, DAY)], ["168 cm, 34 ans, femme", ""]);
  assert.deepEqual([bodyMissing(["poids", "taille", "âge", "sexe"]), bodyMissing(["sexe"], true), bodyMissing(["poids"])], ["sa taille, son année de naissance et son sexe", "ton sexe", ""]);
});

test("« Compléter sa fiche » : proposé quand c'est ce qui manque ; la cible se calcule, avec la fiche écrite dessous", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const w = world({ kg: 71.5 });
  await store.init(/** @type {any} */ ({ ...w, ns: "test", me: { clientId: ID } })).catch(() => {});
  const r = rendu(() => html`<${NutritionSection} w=${store.get()} client=${C(store.get())} now=${NOW} />`);
  assert.match(sp(r.text()), /il manque sa taille, son année de naissance et son sexe/);
  await r.tap("Compléter sa fiche");
  assert.match(sp(r.text()), /Sa taille.*Son année de naissance.*Pour le calcul.*Femme.*Homme.*Pas dit/);
  assert.match(sp(r.text()), /Il manque encore sa taille, son année de naissance et son sexe\./);
  assert.doesNotMatch(sp(r.text()), /Son poids aujourd'hui/, "pesée récente : pas redemandée");
  const type = (/** @type {string} */ label, /** @type {string} */ value) => r.act(() => r.nodes(n => n.type === "input" && n.props["aria-label"] === label)[0].props.onInput({ currentTarget: { value } }));
  await type("Sa taille", "1,68");
  await type("Son année de naissance", "92");
  await r.tap("Femme");
  await r.tap("Enregistrer");
  assert.match(sp(r.text()), /Quatre chiffres, par exemple 1992\./, "une faute se dit, rien n'est enregistré");
  assert.equal(C(store.get()).heightCm, undefined);
  await type("Son année de naissance", "1992");
  assert.match(sp(r.text()), /Lu : 168 cm.*34 ans cette année.*Cible calculée pour son poids et son objectif : 1 \d{3} kcal par jour\./);
  await r.tap("Enregistrer");
  assert.deepEqual([C(store.get()).heightCm, C(store.get()).birthYear, C(store.get()).sex], [168, 1992, "F"]);
  assert.match(sp(r.text()), /Avec sa fiche : 168 cm, 34 ans, femme/);
  const full = E.updateClient(w, { clientId: ID, patch: { heightCm: 168, birthYear: 1992, sex: "F" } }, NOW);
  assert.match(sp(targetLine(E.coachNutrition(full, ID, NOW), "calories")), /^Cible calculée pour son poids et son objectif : 1 \d{3} kcal par jour\.$/);
  await store.init(/** @type {any} */ ({ ...full, ns: "test", me: { clientId: ID } })).catch(() => {});
  const s = rendu(() => html`<${NutritionSection} w=${store.get()} client=${C(store.get())} now=${NOW} />`);
  assert.match(sp(s.text()), /Avec sa fiche : 168 cm, 34 ans, femme\. Corriger/);
  assert.doesNotMatch(sp(s.text()), /Compléter sa fiche/);
});

test("poids pas partagé : la cible calculée est arrondie pour le coach (elle dirait le poids), exacte pour l'élève", () => {
  for (const mode of ["calories", "macros"]) {
    const w = E.updateClient(world({ corps: false, kg: 71.5, mode }), { clientId: ID, patch: { heightCm: 168, birthYear: 1992, sex: "F" } }, NOW);
    const mine = /** @type {any} */ (E.nutritionFor(w, ID, NOW)), seen = /** @type {any} */ (E.coachNutrition(w, ID, NOW));
    assert.equal(seen.target.about, true);
    assert.equal(seen.target.kcal % 100, 0);
    assert.ok(Math.abs(seen.target.kcal - mine.target.kcal) <= 50);
    assert.equal(seen.kcal, seen.target.kcal);
    if (mode === "macros") assert.equal(seen.target.protein % 20, 0);
    assert.match(sp(targetLine(seen, mode)), /environ \d \d{3} kcal.*son poids n'est pas partagé avec toi/);
    assert.doesNotMatch(JSON.stringify(seen), /71[.,]5/);
    // La carte « Repas » du jour : la même cible, avec son « ≈ ».
    const eat = (/** @type {World} */ x) => [NOW - 86400000 + 3600000, NOW].reduce((y, at) => E.logMeal(y, { clientId: ID, label: "Riz, poulet", kcal: 640, protein: 42 }, at), x);
    const ate = eat(w), card = rendu(() => html`<${MealsBody} nut=${E.coachNutrition(ate, ID, NOW)} />`);
    assert.match(sp(card.text()), mode === "macros" ? /640 \/ ≈ \d \d00 kcal.*42 \/ ≈ \d+0 g/ : /640 \/ ≈ \d \d00 kcal/);
    // Deux poids à 3 kg d'écart ne se distinguent pas toujours ; jamais un chiffre à la dizaine.
    const open = E.setConsent(w, { clientId: ID, scope: "corps", value: true }, NOW), clear = /** @type {any} */ (E.coachNutrition(open, ID, NOW));
    assert.equal(clear.target.kcal, mine.target.kcal, "partagé : le chiffre exact");
    assert.equal(clear.target.about, undefined);
    assert.doesNotMatch(rendu(() => html`<${MealsBody} nut=${E.coachNutrition(eat(open), ID, NOW)} />`).text(), /≈/);
  }
  // Fixée par le coach : c'est son chiffre, jamais arrondi.
  const own = E.updateClient(world({ corps: false, kg: 71.5 }), { clientId: ID, patch: { heightCm: 168, birthYear: 1992, sex: "F", targets: { kcal: 1850, protein: 0 } } }, NOW);
  assert.equal(/** @type {any} */ (E.coachNutrition(own, ID, NOW)).target.kcal, 1850);
});

test("« Modifier la fiche » : ce que l'enregistrement fera est dit avant, avec la bonne raison", () => {
  const say = (/** @type {World} */ w, /** @type {any} */ over) => { const c = C(w), f = { ...ficheForm(c), ...over }; return ficheEffects(w, c, fichePatch(c, f, DAY), NOW, false).map(x => sp(x.text)); };
  const w = world({ kg: 71.5 }), all = { cm: "168", year: "1992", sex: "F" };
  assert.match(say(w, all)[0], /^Sa cible du jour est maintenant calculée : 1 \d{3} kcal\.$/);
  assert.equal(say(w, { cm: "168" })[0], "Pour calculer sa cible, il manque encore son année de naissance et son sexe.");
  assert.equal(say(world(), all)[0], "Pour calculer sa cible, il manque encore une pesée récente.");
  assert.match(say(world({ mode: "habitudes" }), all)[0], /^Gardé sur sa fiche : ça servira si tu passes son suivi en calories/);
  assert.match(say(w, { ...all, year: "2010" })[0], /a moins de 18 ans.*aucune baisse de calories/, "mineur : aucune cible, et c'est dit");
  const done = saveFiche(w, C(w), fichePatch(C(w), { ...ficheForm(C(w)), ...all }, DAY), NOW);
  assert.match(say(done, { cm: "175" })[0], /^Sa cible du jour, calculée avec sa fiche, passe de 1 \d{3} à 1 \d{3} kcal\.$/);
  assert.match(say(w, all).at(-1) || "", /lira ce changement dans vos messages/);
  // Le plus petit poids visé suit la taille écrite juste à côté.
  assert.match(sp(ficheErrors(C(w), { ...ficheForm(C(w)), kg: 45, cm: "170" }, DAY).kg), /^53,5 kg au moins/);
  assert.equal(ficheErrors(C(w), { ...ficheForm(C(w)), kg: 45, cm: "150" }, DAY).kg, "");
});

test("l'élève lit ce que son coach a noté sur sa fiche, une seule fois, et sait quoi faire d'une erreur", () => {
  const w = world(), last = (/** @type {World} */ x) => sp((x.messages.filter(m => m.clientId === ID && m.kind === "evenement").pop() || { text: "" }).text);
  const a = saveFiche(w, C(w), { heightCm: 168 }, NOW);
  assert.equal(last(a), "Léa a mis à jour ton suivi : ta fiche indique ta taille (168 cm). Ça sert à calculer tes repères : si c'est faux, dis-le à Léa.");
  const b = saveFiche(a, C(a), { birthYear: 1992, sex: "F" }, NOW + 60000);
  assert.equal(last(b), "Léa a mis à jour ton suivi : ta fiche indique ta taille (168 cm), ton année de naissance (1992) et ton sexe (femme). Ça sert à calculer tes repères : si c'est faux, dis-le à Léa.");
  assert.equal(b.messages.length, a.messages.length, "deux corrections de suite : un seul mot");
  assert.deepEqual(checkVocabulary(last(b)).found, []);
  const back = saveFiche(b, C(b), { heightCm: null, birthYear: null, sex: "X" }, NOW + 120000);
  assert.equal(back.messages.filter(m => m.kind === "evenement" && /fiche/.test(m.text || "")).length, 0, "revenu au départ : plus rien n'est dit");
  const later = saveFiche(b, C(b), { heightCm: null }, NOW + 3 * 3600000);
  assert.match(last(later), /ta fiche n'indique plus ta taille\./);
});

test("une proposition de calories calculée avec l'ancienne taille ne reste pas ouverte", () => {
  let w = E.updateClient(world(), { clientId: ID, patch: { heightCm: 168, birthYear: 1992, sex: "F" } }, NOW);
  // Trois semaines de poids stable à 71,5 kg : une baisse se propose au bilan.
  for (let i = 27; i >= 0; i--) w = { ...w, days: { ...w.days, [ID]: { ...(w.days[ID] || {}), [addDays(DAY, -i)]: { .../** @type {any} */ ((w.days[ID] || {})[addDays(DAY, -i)] || {}), date: addDays(DAY, -i), weight: { kg: 71.5, at: NOW - i * 86400000 } } } } };
  const from = /** @type {any} */ (E.nutritionFor(w, ID, NOW)).target.kcal;
  const d = /** @type {any} */ ({ id: "dec_test", clientId: ID, kind: "calories", family: "strategie", status: "proposee", at: NOW, title: "Calories", why: "Poids stable.", rule: "", data: { from, to: from - 150, floorKcal: 1200, goal: "perte_de_poids", reason: "stable", cites: ["corps"] } });
  const open = { ...w, decisions: [d] };
  const same = E.updateClient(open, { clientId: ID, patch: { lastName: "Kaci" } }, NOW);
  assert.equal(same.decisions.length, 1);
  for (const patch of [{ heightCm: 196 }, { sex: "M" }, { birthYear: 1960 }, { heightCm: null }]) assert.equal(E.updateClient(open, { clientId: ID, patch }, NOW).decisions.filter(x => x.status === "proposee").length, 0, `${JSON.stringify(patch)} : sa cible n'est plus celle de la proposition`);
});

test("sans pesée récente : le poids se note au même endroit, seulement si l'élève le partage ; un poids impossible se redemande", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  /** @param {any} o */
  const open = async o => {
    await store.init(/** @type {any} */ ({ ...world(o), ns: "test", me: { clientId: ID } })).catch(() => {});
    const r = rendu(() => html`<${NutritionSection} w=${store.get()} client=${C(store.get())} now=${NOW} />`);
    await r.tap("Compléter sa fiche");
    const type = (/** @type {string} */ label, /** @type {string} */ value) => r.act(() => r.nodes(n => n.type === "input" && n.props["aria-label"] === label)[0].props.onInput({ currentTarget: { value } }));
    await type("Sa taille", "168");
    await type("Son année de naissance", "1992");
    await r.tap("Femme");
    return { r, type };
  };
  const a = await open({});
  assert.match(sp(a.r.text()), /Il manque encore une pesée récente\./);
  await a.type("Son poids aujourd'hui", "715");
  await a.r.tap("Enregistrer");
  assert.match(sp(a.r.text()), /715 kg, vraiment \? Tu voulais sans doute dire 71,5 kg/);
  assert.equal(C(store.get()).heightCm, undefined, "rien d'enregistré à moitié");
  await a.type("Son poids aujourd'hui", "71,5 kg");
  await a.r.tap("Enregistrer");
  assert.deepEqual(E.daysOf(store.get(), ID)[DAY]?.weight?.kg, 71.5);
  assert.match(sp(a.r.text()), /Cible calculée pour son poids et son objectif : 1 \d{3} kcal/);
  const b = await open({ corps: false });
  assert.doesNotMatch(sp(b.r.text()), /Son poids aujourd'hui/);
  await b.r.tap("Enregistrer");
  assert.equal(C(store.get()).heightCm, 168);
  assert.match(sp(b.r.text()), /Pas encore de cible : il manque une pesée récente/);
  assert.doesNotMatch(sp(b.r.text()), /Compléter sa fiche/, "sa fiche est complète : plus rien à y écrire");
});
