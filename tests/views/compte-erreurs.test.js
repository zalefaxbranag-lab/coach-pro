// @ts-check
// Créer son espace, se connecter : tout ce qui manque est dit d'un coup, et chaque erreur s'en va dès que son champ est juste (RC1-43).
import { test } from "node:test";
import assert from "node:assert/strict";
import { html } from "../../src/lib/html.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { CreateScreen, LoginScreen } from "../../src/views/shared/account-screens.js";
import { rendu } from "../rendu.js";

const g = /** @type {any} */ (globalThis);
g.document = g.document || {};
g.document.querySelector = () => null;

/** @param {any} View */
function form(View) {
  const r = rendu(() => html`<${MemoryNav} start="/"><${View} /><//>`);
  const one = (/** @type {(n: any) => boolean} */ pred) => { const x = r.nodes(pred); assert.equal(x.length, 1); return x[0]; };
  return {
    text: () => r.text(),
    send: () => r.act(() => { one(n => n.type === "form").props.onSubmit({ preventDefault() {} }); }),
    type: (/** @type {string} */ what, /** @type {string} */ v) => r.act(() => { one(n => n.type === "input" && n.props.autocomplete === what).props.onInput({ currentTarget: { value: v }, target: { value: v } }); }),
  };
}
const NAME = /Écris ton prénom\./, MAIL = /Vérifie ton e-mail\./, PASS = /Il faut 8 caractères au moins\./;

test("créer son espace, tout vide : les trois erreurs d'un coup ; chacune se tait dès que son champ est juste", async () => {
  const f = form(CreateScreen);
  for (const re of [NAME, MAIL, PASS]) assert.doesNotMatch(f.text(), re, "rien avant le premier essai");
  await f.send();
  for (const re of [NAME, MAIL, PASS]) assert.match(f.text(), re);
  await f.type("given-name", "Samuel");
  assert.doesNotMatch(f.text(), NAME);
  assert.match(f.text(), MAIL);
  assert.match(f.text(), PASS);
  await f.type("username", "sam@exemple.fr");
  assert.doesNotMatch(f.text(), MAIL);
  await f.type("new-password", "court");
  assert.match(f.text(), PASS);
  await f.type("new-password", "assez long");
  assert.doesNotMatch(f.text(), PASS);
});

test("se connecter, tout vide : l'e-mail et le mot de passe d'un coup", async () => {
  const f = form(LoginScreen);
  await f.send();
  assert.match(f.text(), MAIL);
  assert.match(f.text(), /Écris ton mot de passe\./);
});
