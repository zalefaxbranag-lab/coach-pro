// « Coller mon suivi » (l'icône d'un iPhone, encore vide) : le vrai lien d'un coach, ou un lien de connexion, collé au même endroit,
// s'ouvre lui aussi (src/views/shared/transfer-ui.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { html } from "../../src/lib/html.js";
import { MemoryNav, useNav } from "../../src/lib/nav.js";
import { PasteSheet } from "../../src/views/shared/transfer-ui.js";
import { rendu } from "../rendu.js";

globalThis.location ??= /** @type {any} */ ({ origin: "https://exemple.test", pathname: "/app/", search: "", href: "https://exemple.test/app/" });
const KEY = "AbCdEfGhIjKlMnOpQrStUv";
/** Colle `text`, touche « Continuer » : où l'app va, et si la feuille s'est fermée. @param {string} text */
async function paste(text) {
  const seen = { path: "", params: /** @type {any} */ ({}) };
  let closed = 0;
  const Where = () => { const n = useNav(); seen.path = n.path; seen.params = n.params; return null; };
  const v = rendu(() => html`<${MemoryNav} start="/"><${PasteSheet} open onClose=${() => { closed++; }} /><${Where} /><//>`);
  await v.act(() => v.nodes(n => n.type === "textarea")[0].props.onInput({ currentTarget: { value: text }, target: { value: text } }));
  await v.tap("Continuer");
  await v.act(() => new Promise(r => setTimeout(r, 20)));
  return { ...seen, closed, text: v.text() };
}

test("le lien d'un coach, au milieu de son message : l'invitation s'ouvre", async () => {
  const r = await paste(`Salut Nadia ! Voici ton app : https://exemple.test/app/#/rejoindre?de=L%C3%A9a&k=${KEY}. À bientôt`);
  assert.equal(r.path, "/rejoindre");
  assert.equal(r.params.k, KEY);
  assert.equal(r.params.de, "Léa");
  assert.equal(r.closed, 1);
});

test("un lien de connexion : le compte s'ouvre", async () => {
  const r = await paste(`https://exemple.test/app/#/passage?k=${KEY}`);
  assert.equal(r.path, "/passage");
  assert.equal(r.params.k, KEY);
});

test("un texte étranger : rien ne bouge, et l'app dit quoi coller", async () => {
  const r = await paste("bonjour");
  assert.equal(r.path, "/");
  assert.equal(r.closed, 0);
  assert.match(r.text, /ni ton suivi ni le lien de ton coach/);
});
