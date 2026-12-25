// @ts-check
// Suivi terminé (RC1-05) : l'élève lit les derniers mots de son coach sans rien toucher, et tout le fil se relit, ici comme en solo.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { html } from "../../src/lib/html.js";
import { store } from "../../src/lib/store.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { Screen } from "../../src/ui/screen.js";
import { StudentShell } from "../../src/views/student/shell.js";
import { noteReal } from "../../src/views/shared/kept.js";
import { rendu } from "../rendu.js";
import { DEMO, DEMO_WORDS, NOW, closeReal, openReal, state, studentWorld } from "../lib/vrais-mondes.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const cid = "julie", MIN = 60000, coach = /** @type {any} */ (DEMO.coach).firstName;
const BYE = "Merci pour ces semaines ensemble, Julie. Bonne continuation !";
const AFTER = "Bonjour Julie, je reviens vers toi pour le paiement de 120 €. Si c'est compliqué, dis-le-moi.";
/** Rangement du téléphone, en mémoire. @type {Map<string, string>} */
const kept = new Map(), saved = /** @type {any} */ (globalThis).localStorage;
before(async () => {
  await openReal();
  /** @type {any} */ (globalThis).localStorage = { getItem: (/** @type {string} */ k) => kept.get(k) ?? null, setItem: (/** @type {string} */ k, /** @type {string} */ v) => { kept.set(k, String(v)); }, removeItem: (/** @type {string} */ k) => { kept.delete(k); } };
});
after(() => { closeReal(); /** @type {any} */ (globalThis).localStorage = saved; });

const say = (/** @type {World} */ w, /** @type {string} */ text, /** @type {number} */ t) => E.sendMessage(w, { clientId: cid, from: "coach", kind: "texte", text }, t);
/** Terminé par le coach il y a une heure : son mot de la fin, puis (`later`) une relance. @param {boolean} [later] @returns {World} */
function ended(later = false) {
  const w = E.markSeen(studentWorld(cid), { clientId: cid, by: "eleve" }, NOW - 120 * MIN);
  const over = E.setClientStatus(say(w, BYE, NOW - 60 * MIN), { clientId: cid, status: "termine" }, NOW - 60 * MIN);
  return later ? say(over, AFTER, NOW - 30 * MIN) : over;
}
/** Un message du coach écrit une demi-heure avant le mot de la fin, jamais ouvert (après tous ceux de la démo, quelle que soit l'heure). @param {World} w @returns {World} */
const missed = w => say(w, "Pense à bien dormir cette semaine.", NOW - 90 * MIN);
/** L'app de l'élève à cette adresse. @param {World} w @param {string} start @param {'suivi'|'solo'} [mode] */
async function app(w, start, mode = "suivi") {
  state("ok");
  await store.init(w);
  return rendu(() => html`<${Screen}><${MemoryNav} start=${start}><${StudentShell} base=${`/${mode}`} mode=${mode} /><//><//>`);
}
/** Les vieux messages, déjà lus : l'écran de fin n'est pas une archive. */
const old = DEMO.messages.filter(m => m.clientId === cid && m.from === "coach" && m.kind === "texte" && m.at < NOW - 3 * 86400000).sort((a, b) => a.at - b.at).at(-1);

test("écran de fin : le mot du coach, puis sa relance, se lisent sans rien toucher ; aucune phrase dure", async () => {
  const one = (await app(ended(), "/suivi")).text();
  assert.match(one, new RegExp(`Ton suivi avec ${coach} est terminé`));
  assert.ok(one.includes(BYE), one);
  assert.doesNotMatch(one, /a mis fin/);
  assert.match(one, /Tout ce que tu as noté reste à toi : tu peux continuer sans coach, avec ton programme\./);
  assert.ok(old && !one.includes(old.text), "les anciens messages restent dans le fil");
  const two = (await app(ended(true), "/suivi")).text();
  assert.ok(two.includes(BYE) && two.includes(AFTER), two);
  assert.ok(two.indexOf(BYE) < two.indexOf(AFTER), "dans l'ordre où ils ont été écrits");
  for (const re of DEMO_WORDS) assert.doesNotMatch(two, re);
});

test("un seul bouton plein : continuer ; relire, exporter et le compte restent à un toucher", async () => {
  const v = await app(ended(true), "/suivi");
  const full = v.nodes(n => n.type === "button" && /\bprimary\b/.test(String(n.props.class || "")));
  assert.deepEqual(full.map(n => n.text.trim()), ["Continuer en solo"]);
  for (const re of [/Relire nos messages/, /Exporter mes données/, /Mon compte/]) assert.match(v.text(), re);
});

test("plus de messages pas lus que l'écran n'en montre : il le dit, et le fil les a tous", async () => {
  let w = ended();
  for (let i = 1; i <= 5; i++) w = say(w, `Petit mot numéro ${i}`, NOW - (30 - i) * MIN);
  const v = await app(w, "/suivi");
  assert.match(v.text(), /Petit mot numéro 5/);
  assert.match(v.text(), /Lire 3 autres messages/);
  assert.doesNotMatch(v.text(), /Petit mot numéro 1\b/);
  await v.tap("Lire 3 autres messages");
  assert.match(v.text(), /Petit mot numéro 1\b/);
});

test("un message jamais ouvert se lit aussi, et reste à l'écran une fois lu ; il est dans le fil ensuite", async () => {
  const v = await app(missed(ended()), "/suivi");
  assert.match(v.text(), /Pense à bien dormir cette semaine\./);
  await v.act(() => store.update("Lus", x => E.markSeen(x, { clientId: cid, by: "eleve" }, Date.now()), { undoable: false }));
  assert.match(v.text(), /Pense à bien dormir cette semaine\./, "il ne disparaît pas sous les yeux");
  const again = await app(E.markSeen(missed(ended()), { clientId: cid, by: "eleve" }, NOW), "/suivi");
  assert.doesNotMatch(again.text(), /Pense à bien dormir/);
  assert.ok(again.text().includes(BYE), "le mot de la fin, lui, reste");
});

test("tout le fil se relit (une notification y mène) : rien à y écrire, et comment écrire au coach autrement", async () => {
  const v = await app(ended(true), "/suivi/fil"), said = v.text();
  assert.ok(said.includes(BYE) && said.includes(AFTER) && old && said.includes(old.text), said.slice(-900));
  assert.ok(said.includes("Suivi terminé : ici, tu peux tout relire."), said.slice(-200));
  assert.equal(v.nodes(n => n.type === "textarea" && /Écris à/.test(String(n.props.placeholder || ""))).length, 0, "pas de champ d'envoi");
  assert.equal(v.nodes(n => n.type === "button" && /Réagir|Effacer ce message|Note vocale|assistant/i.test(`${n.props["aria-label"] || ""} ${n.text}`)).length, 0, "ni réaction, ni corbeille, ni assistant");
  await v.tap(`Écrire à ${coach}`);
  assert.match(v.text(), /Finis ton message, puis envoie-le par SMS ou WhatsApp/);
});

test("autre adresse de l'app : toujours l'écran de fin", async () => {
  for (const at of ["/suivi/moi", "/suivi/seances", "/suivi/bilan"]) assert.match((await app(ended(), at)).text(), /est terminé/, at);
});

test("arrêté par l'élève : la date, reprendre, et le fil à relire aussi", async () => {
  const w = E.leaveCoach(E.markSeen(studentWorld(cid), { clientId: cid, by: "eleve" }, NOW - 5 * MIN), { clientId: cid }, NOW - MIN);
  const v = await app(w, "/suivi");
  assert.match(v.text(), /Tu l'as arrêté/);
  assert.match(v.text(), new RegExp(`Reprendre avec ${coach}`));
  assert.match(v.text(), /Relire nos messages/);
});

test("aucun message échangé : ni bulle, ni bouton vide", async () => {
  const w = { ...ended(), messages: [] }, v = await app(/** @type {any} */ (w), "/suivi");
  assert.doesNotMatch(v.text(), /messages/);
  assert.match((await app(/** @type {any} */ (w), "/suivi/fil")).text(), /Aucun message/);
});

test("il continue sans coach : Moi mène à ses messages ; pas dans un espace solo ordinaire", async () => {
  const solo = /** @type {any} */ (E.soloWorldFrom(ended(true), cid, NOW));
  noteReal("suivi", { name: "Julie", coach });
  const v = await app(solo, "/solo/moi", "solo");
  assert.match(v.text(), new RegExp(`Mes messages avec ${coach}`));
  const plain = await app({ ...solo, real: undefined }, "/solo/moi", "solo");
  assert.doesNotMatch(plain.text(), /Mes messages avec/);
  noteReal("suivi", null); // ce suivi n'est plus sur ce téléphone (compte effacé) : rien à y relire
  assert.doesNotMatch((await app(solo, "/solo/moi", "solo")).text(), /Mes messages avec/);
});

test("avant d'arrêter : ce que je garde comprend nos messages", async () => {
  const v = await app(studentWorld(cid), "/suivi/moi/suivi");
  await v.tap(new RegExp(`Arrêter mon suivi avec ${coach}`));
  assert.match(v.text(), new RegExp(`Tu gardes.*Tes messages avec ${coach}, à relire quand tu veux\\.`));
});
