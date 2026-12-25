// @ts-check
// L'espace d'un vrai élève, lu par une personne qui l'ouvre pour la première fois (rapport du 24 décembre, EL1-…) : des mots vrais, tout de suite.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { html } from "../../src/lib/html.js";
import { store } from "../../src/lib/store.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { Screen } from "../../src/ui/screen.js";
import { StudentShell } from "../../src/views/student/shell.js";
import { Legal } from "../../src/views/shared/legal.js";
import { consentReceipt } from "../../src/views/student/privacy-scopes.js";
import { setDoors } from "../../src/sync/state.js";
import { rendu } from "../rendu.js";
import { DEMO, DEMO_WORDS, NOW, closeReal, openReal, state, studentWorld } from "../lib/vrais-mondes.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const cid = "julie", coach = /** @type {any} */ (DEMO.coach).firstName;
before(openReal);
after(closeReal);

/** Le compte de cet élève : une adresse (un mot de passe est choisi), ou « » : arrivé par son lien, rien choisi encore. @param {string} mail */
const account = mail => setDoors(/** @type {any} */ ({ link: () => ({ url: "", live: true }), relink: async () => ({}), unsent: () => false, pass: async () => "", mail: () => mail, codeless: async () => false,
  push: { way: () => "icone", prefs: { on: false, off: [] }, on: async () => {}, off: async () => {}, choose: async () => {}, test: async () => {} } }));
/** L'app de l'élève à cette adresse. @param {World} w @param {string} start @param {'suivi'|'solo'} [mode] */
async function app(w, start, mode = "suivi") {
  await store.init(w);
  return rendu(() => html`<${Screen}><${MemoryNav} start=${start}><${StudentShell} base=${`/${mode}`} mode=${mode} /><//><//>`);
}
/** Son seuil de douleur, choisi par son coach. @param {World} w @param {number} n */
const pain = (w, n) => /** @type {any} */ ({ ...w, coach: { ...w.coach, rules: { .../** @type {any} */ (w.coach).rules, painThreshold: n } } });
/** Le titre de l'écran, dans sa barre. @param {ReturnType<typeof rendu>} v */
const title = v => v.nodes(n => n.props.role === "heading" && n.props["aria-level"] === "1").map(n => n.text.trim()).join(" | ");

test("Assistant (EL1-10, EL1-34) : avant la première question, qui ne voit rien, et que certaines questions partent à une IA", async () => {
  state("ok");
  const v = await app(studentWorld(cid), "/suivi/assistant"), txt = v.text();
  assert.equal(title(v), "Assistant", "un titre court, jamais coupé");
  assert.match(txt, new RegExp(`${coach} ne voit rien ici\\.`));
  assert.match(txt, /Certaines questions partent à une IA \(États-Unis\)\./);
  await v.tap("Autres actions");
  await v.tap(/^Où vont mes questions/);
  const said = v.nodes(n => /\bwrap-rows\b/.test(String(n.props.class || "")) && /Les autres questions/.test(n.text));
  assert.equal(said.length, 1, "la réponse se lit en entier (lignes dépliées)");
  assert.match(said[0].text.replace(/\s+/g, " "), /avec ton prénom, celui de \S+, ton objectif et tes séances de la semaine/);
  for (const re of DEMO_WORDS) assert.doesNotMatch(txt, re);
});

test("Forme du jour coupée (EL1-11) : l'exception se dit tout de suite, au vrai seuil du coach, et reste sous l'interrupteur", async () => {
  assert.equal(consentReceipt("forme", false, "Sam", false, false, 4), "Sam ne voit plus ta forme du jour, sauf une douleur à partir de 4/10.");
  assert.equal(consentReceipt("photos", false, "Sam", false, false, 4), "Sam ne voit plus tes photos.", "les autres partages n'ont pas d'exception");
  for (const n of [4, 6]) {
    state("ok");
    const v = await app(pain(studentWorld(cid), n), "/suivi/confidentialite");
    assert.doesNotMatch(v.text(), /voit seulement une douleur/, "partagée : rien de plus à lire");
    const forme = v.nodes(x => x.type === "button" && x.props.role === "switch" && /forme du jour/.test(String(x.props["aria-label"])));
    assert.equal(forme.length, 1);
    await v.act(() => forme[0].props.onClick({ stopPropagation() {}, preventDefault() {} }));
    assert.equal(store.get().clients[0].consent.forme, false);
    assert.ok(v.text().includes(`${coach} voit seulement une douleur à partir de ${n}/10.`), v.text().slice(0, 600));
  }
});

test("Confidentialité (EL1-14) : trois lignes d'abord, avec le prénom de son coach ; « Tout lire » ouvre le reste ; l'exception y est", async () => {
  const page = (/** @type {string} */ start) => rendu(() => html`<${Screen}><${MemoryNav} start=${start}><${Legal} /><//><//>`);
  const v = page("/mentions?coach=Samuel"), first = v.text();
  assert.equal(title(v), "Confidentialité", "un titre court, jamais coupé");
  assert.match(first, /Samuel voit Tes séances et tes réponses santé\./);
  assert.match(first, /Poids, repas, photos Seulement si tu l'allumes\./);
  assert.match(first, /Tu peux tout effacer/);
  assert.ok(first.split(" ").length <= 60, `${first.split(" ").length} mots au premier regard`);
  assert.doesNotMatch(first, /Hébergement/);
  await v.tap("Tout lire");
  for (const h of ["Avec un compte", "Intelligence artificielle", "Santé", "Hébergement", "Crédits"]) assert.ok(v.nodes(n => n.type === "h2" && n.text.trim() === h).length === 1, h);
  assert.match(v.text(), /une douleur à partir du seuil fixé par son coach, ou une alerte \(malaise…\), lui est toujours transmise/);
  // Depuis l'accueil, on ne sait pas qui lit : rien n'est dit « ton coach voit » à un coach.
  const home = page("/mentions").text();
  assert.match(home, /Chiffré avant de partir/);
  assert.doesNotMatch(home, /Ton coach voit/);
});

test("Mes données (EL1-15) : sans mot de passe, l'app ne promet jamais de tout rendre ; elle dit comment", async () => {
  account("");
  const moi = (await app(studentWorld(cid), "/suivi/moi")).text();
  assert.match(moi, /Mon compte Un mot de passe, si tu veux/, "l'arrivée a promis « sans mot de passe pour commencer » : rien d'inquiétant ici (EL1-21)");
  const bare = await app(studentWorld(cid), "/suivi/moi/donnees");
  assert.doesNotMatch(bare.text(), /te rend tout/);
  assert.match(bare.text(), /Choisir un mot de passe Il te rendra tout sur un nouveau téléphone\./);
  account("lea@exemple.test");
  const safe = await app(studentWorld(cid), "/suivi/moi/donnees");
  assert.match(safe.text(), /« Mon compte » te rend tout\./);
  assert.doesNotMatch(safe.text(), /Choisir un mot de passe/);
});
void E; void NOW;
