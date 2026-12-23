// Le mot d'accueil d'un lien d'invitation, affiché avant que l'app soit téléchargée (src/views/shared/invite-hello.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { html } from "../../src/lib/html.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { rendu } from "../rendu.js";
import { InviteHello, helloNames } from "../../src/views/shared/invite-hello.js";
import { decodeInvite, inviteLink } from "../../src/views/shared/invite-link.js";

const BASE = "https://exemple.invalid/index.html";
const inv = { coach: { firstName: "Léa", lastName: "Martin", color: "#6D5BFF", word: "élève" }, student: { firstName: "Nadia", level: "essentiel", goal: "remise_en_forme", templateId: "" }, code: "V4JPHV" };
const pathOf = link => link.slice(link.indexOf("#") + 1);
const shown = path => rendu(() => html`<${MemoryNav} start=${path}><${InviteHello} /><//>`).text();

test("le prénom de l'élève et le nom du coach, lus dans le lien", () => {
  const text = shown(pathOf(inviteLink(/** @type {any} */ (inv), BASE)));
  assert.match(text, /Bonjour Nadia/);
  assert.match(text, /Voici l'invitation de Léa Martin\. Ton espace s'ouvre\./);
  assert.match(shown(pathOf(inviteLink(/** @type {any} */ ({ ...inv, coach: { ...inv.coach, firstName: "Inès", lastName: "" } }), BASE))), /l'invitation d'Inès\./);
});

test("sans prénom d'élève, ou un lien d'avant : le même accueil, sans rien inventer", () => {
  assert.match(shown(pathOf(inviteLink(/** @type {any} */ ({ ...inv, student: { ...inv.student, firstName: "" } }), BASE))), /Bienvenue Voici l'invitation de Léa Martin\./);
  for (const path of ["/rejoindre?i=WzEsIkzDqWEiXQ", "/rejoindre", "/rejoindre?v=2&p=Nadia"]) assert.match(shown(path), /Bienvenue Ton invitation s'ouvre\./, path);
});

test("un lien trafiqué : les mêmes noms nettoyés que l'app, ou aucun", () => {
  const params = { v: "2", c: "Léa\u202e<b>", n: "M".repeat(60), p: " Nadia \n" }, read = decodeInvite(params), names = helloNames(params);
  assert.equal(names.first, read && read.student.firstName);
  assert.equal(names.coach, read && `${read.coach.firstName} ${read.coach.lastName}`.trim());
  assert.deepEqual(helloNames({ v: "2", c: "x".repeat(5000) }), { first: "", coach: "" });
  assert.deepEqual(helloNames(undefined), { first: "", coach: "" });
});
