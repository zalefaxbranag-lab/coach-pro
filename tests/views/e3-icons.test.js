// Lot E3 : chaque icône utilisée existe ET se dessine en entier (aucun élément SVG sans attributs, sinon un trait
// manque : le chrono devient un simple rond, « Auto » un simple rectangle). Node:test, sans navigateur.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ICONS } from "../../src/ui/icon-data.js";
import { GOAL_ICON } from "../../src/views/student/onboarding-solo.js";

const FILES = [
  "settings.js", "privacy.js", "privacy-scopes.js", "privacy-rows.js", "cycle.js", "cycle-insight.js", "health.js",
  "health-questions.js", "onboarding.js", "onboarding-flow.js", "onboarding-solo.js",
].map(f => new URL(`../../src/views/student/${f}`, import.meta.url));

/** Noms d'icônes écrits dans les fichiers : icon="…", name="…" (composant Icon) et icon: "…" (listes d'options). */
function usedIcons() {
  /** @type {Set<string>} */
  const out = new Set();
  for (const f of FILES) {
    const src = readFileSync(f, "utf8");
    for (const m of src.matchAll(/\b(?:icon|name)=["']([a-z0-9-]+)["']|\bicon: ?["']([a-z0-9-]+)["']/g)) out.add(m[1] || m[2]);
  }
  for (const n of Object.values(GOAL_ICON)) out.add(n);
  return [...out];
}

test("chaque icône du lot existe et se dessine en entier", () => {
  const used = usedIcons();
  assert.ok(used.length > 25, `seulement ${used.length} icônes trouvées`);
  /** @type {Record<string, any[]>} */
  const icons = /** @type {any} */ (ICONS);
  const missing = used.filter(n => !icons[n]);
  assert.deepEqual(missing, [], `icônes inconnues : ${missing.join(", ")}`);
  const broken = used.filter(n => icons[n].some((/** @type {[string, Record<string, string>]} */ [, attrs]) => !attrs || !Object.keys(attrs).length));
  assert.deepEqual(broken, [], `icônes incomplètes : ${broken.join(", ")}`);
});
