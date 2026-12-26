// @ts-check
// « Élan · version … », tout en bas de « Moi » : un toucher dit si l'app est à jour et si elle prend tout l'écran.
import { test } from "node:test";
import assert from "node:assert/strict";
import { measuresSaid, screenSaid, updateSaid } from "../../src/views/shared/version-line.js";

const NOW = Date.parse("2026-12-26T10:00:00+01:00"), AT = Date.parse("2026-12-26T03:01:00+01:00");
/** @type {import("../../src/ui/screen-size.js").ScreenAt} */
const IPHONE = { icon: true, upright: true, screen: [393, 852], view: [393, 852], app: 852, top: 59, bottom: 34 };

test("la version : à jour avec sa date, prête à recharger, ou impossible à vérifier ; jamais une promesse avant la réponse", () => {
  assert.deepEqual(updateSaid("a-jour", AT, NOW), { icon: "circle-check", tone: "leaf", title: "Tu as la dernière version", sub: "Mise en ligne aujourd'hui à 3 h 01" });
  assert.equal(updateSaid("a-jour", AT - 864e5, NOW).sub, "Mise en ligne hier à 3 h 01");
  assert.equal(updateSaid("prete", AT, NOW).title, "Nouvelle version prête");
  assert.deepEqual([updateSaid("inconnu", 0, NOW).title, updateSaid("inconnu", 0, NOW).sub], ["Impossible de vérifier ici", "Réessaie avec Internet."]);
  assert.match(updateSaid(null, 0, NOW).title, /^Je regarde/);
});

test("l'écran : plein depuis l'icône, une bande vide se dit, le navigateur n'est pas un défaut de l'app", () => {
  assert.equal(screenSaid(IPHONE).title, "L'app prend tout l'écran");
  assert.deepEqual([screenSaid({ ...IPHONE, app: 793, view: [393, 793] }).tone, screenSaid({ ...IPHONE, app: 793 }).title], ["warn", "Il reste une bande vide en bas"]);
  assert.equal(screenSaid({ ...IPHONE, view: [393, 793] }).tone, "leaf", "page annoncée trop courte, app remise à la bonne hauteur");
  assert.equal(screenSaid({ ...IPHONE, icon: false, app: 660, top: 0 }).title, "Ouverte dans le navigateur");
  assert.equal(screenSaid({ ...IPHONE, app: 800, top: 0, bottom: 0 }).title, "Ouverte depuis son icône", "Android garde sa barre d'état : rien à reprocher");
  assert.equal(screenSaid({ ...IPHONE, upright: false, app: 393 }).tone, "neutral", "téléphone tourné : pas de verdict");
  assert.equal(measuresSaid(IPHONE), "Écran 393 × 852, page 393 × 852, app 852, marges 59 et 34");
});
