// @ts-check
// Effacer un message du fil (#127) : ce que dit la feuille de l'élève et celle du coach selon l'état du message, et ce qui n'est plus
// montré nulle part sur le téléphone de l'élève (fil, accueil, exports).
import { test } from "node:test";
import assert from "node:assert/strict";
import { rendu } from "../rendu.js";
import { html } from "../../src/lib/html.js";
import { store } from "../../src/lib/store.js";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { checkVocabulary } from "../../src/ai/safety.js";
import { EraseSheet } from "../../src/views/student/thread-erase.js";
import { UnsendSheet, SORRY } from "../../src/views/coach/thread-unsend.js";
import { threadOf } from "../../src/views/student/thread-model.js";
import { myDataExport, myDataHtml } from "../../src/views/student/settings-data.js";
import { mediaOf } from "../../src/views/shared/backup-file.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Message} Message */
const NOW = Date.parse("2026-12-21T09:30:00+01:00"), TZ = "Europe/Paris";
const START = simulate({ seed: 20261220, now: NOW });
/** @param {unknown} s */
const sp = s => String(s).replace(/[\u00a0\u202f]/g, " ");
/** @param {World} w */
const load = w => store.init(/** @type {any} */ ({ ...w, ns: "test", me: { clientId: "julie" } })).catch(() => {});
/** @param {World} w @param {string} text @param {'eleve'|'coach'} from @param {number} [min] @param {string} [id] */
const say = (w, text, from, min = 1, id = "julie") => E.sendMessage(w, { clientId: id, from, kind: "texte", text }, NOW + min * 60000);
/** @param {string} text @returns {Message} */
const find = text => /** @type {Message} */ (store.get().messages.find(m => m.text === text));

/** La feuille de l'élève. @param {string} text @param {(id: string) => void} [onGone] */
const erase = (text, onGone = () => {}) => rendu(() => html`<${EraseSheet} w=${store.get()} m=${find(text) || null} coachName="Léa" onClose=${() => {}} onGone=${onGone} />`);
/** La feuille du coach. @param {string} text @param {(t: string) => void} [onWrite] */
const unsend = (text, onWrite = () => {}) => rendu(() => html`<${UnsendSheet} w=${store.get()} client=${E.clientOf(store.get(), "julie")} m=${find(text) || null} onClose=${() => {}} onWrite=${onWrite} />`);

test("l'élève : pas encore lu, deux choix ; « Pour nous deux » le retire partout", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW + 5 * 60000 });
  await load(say(START, "J'ai envie de tout plaquer.", "eleve"));
  /** @type {string[]} */ const gone = [];
  const r = erase("J'ai envie de tout plaquer.", id => gone.push(id)), id = find("J'ai envie de tout plaquer.").id, said = sp(r.text());
  assert.match(said, /Effacer ce message \?.*« J'ai envie de tout plaquer\. »/);
  assert.match(said, /De mon téléphone.*Léa le garde\./);
  assert.match(said, /Pour nous deux.*Léa n'a pas encore ouvert vos messages\./);
  assert.match(said, /Le début de ton message a pu s'afficher dans sa liste\./);
  assert.ok(checkVocabulary(said).ok);
  await r.tap(/^Pour nous deux/);
  assert.ok(!store.get().messages.some(m => m.id === id), "retiré");
  assert.deepEqual(gone, [id], "l'écran le sait : sa carte de santé s'en va");
});

test("l'élève : déjà lu, seulement de son téléphone, et plus rien ne le montre ici", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW + 5 * 60000 });
  await load(E.markSeen(say(START, "Mon mari me frappe.", "eleve"), { clientId: "julie", by: "coach" }, NOW + 120000));
  const r = erase("Mon mari me frappe."), said = sp(r.text());
  assert.match(said, /De mon téléphone.*Léa l'a déjà lu et le garde\./);
  assert.doesNotMatch(said, /Pour nous deux|sa liste/);
  await r.tap(/^De mon téléphone/);
  const w = store.get(), m = find("Mon mari me frappe.");
  assert.ok(m && m.hiddenAt, "le coach le garde");
  assert.ok(!threadOf(w.messages, "julie").some(x => x.id === m.id), "le fil");
  assert.ok(!JSON.stringify(myDataExport(w, "julie", NOW, true)).includes("me frappe"), "le fichier technique");
  assert.ok(!String(myDataHtml(w, "julie", NOW, TZ)).includes("me frappe"), "le document lisible");
});

test("l'élève : un message qui a prévenu d'un signe grave le dit", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW + 5 * 60000 });
  const w = say(START, "J'ai mal dans la poitrine.", "eleve"), m = /** @type {Message} */ (w.messages.at(-1));
  await load(E.reportAlert(w, { clientId: "julie", kind: "coeur", source: "texte", note: m.text, quoted: true, msgId: m.id }, NOW + 61000));
  const said = sp(erase("J'ai mal dans la poitrine.").text());
  assert.match(said, /Il a prévenu Léa d'un signe grave : Léa le garde\./);
  assert.doesNotMatch(said, /Pour nous deux/);
});

test("l'élève invité, sur son propre téléphone : le message n'est qu'ici, un seul choix, et c'est dit", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW + 5 * 60000 });
  const id = "inv-k7m2qp", mine = START.clients.filter(c => c.id === "julie").map(c => ({ ...c, id }));
  const w = say(/** @type {any} */ ({ ...START, clients: mine, days: { [id]: START.days.julie }, messages: [], programs: START.programs }), "Il me fait peur.", "eleve", 1, id);
  await store.init(/** @type {any} */ ({ ...w, ns: "test", me: { clientId: id } })).catch(() => {});
  const r = erase("Il me fait peur."), said = sp(r.text());
  assert.match(said, /De mon téléphone.*Il n'est qu'ici : il disparaît pour de bon\./);
  assert.doesNotMatch(said, /Pour nous deux|Léa le garde|dans sa liste/);
  await r.tap(/^De mon téléphone/);
  assert.ok(!find("Il me fait peur."), "parti pour de bon : le coach n'en a pas de copie à garder");
});

test("l'élève : un message du coach s'efface aussi, sans lui être retiré ; une photo effacée ne part plus dans l'export", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW + 5 * 60000 });
  await load(say(START, "Le 3919 répond jour et nuit.", "coach"));
  const r = erase("Le 3919 répond jour et nuit.");
  assert.doesNotMatch(sp(r.text()), /Pour nous deux/);
  await r.tap(/^De mon téléphone/);
  assert.ok(find("Le 3919 répond jour et nuit.").hiddenAt);
  const photo = E.sendMessage(START, { clientId: "julie", from: "eleve", kind: "photo", blobId: "b-9" }, NOW + 60000), p = /** @type {Message} */ (photo.messages.at(-1));
  assert.ok(mediaOf(photo, "julie").some(x => x.id === "b-9"));
  assert.ok(!mediaOf(E.hideMessage(photo, { clientId: "julie", messageId: p.id }, NOW + 120000), "julie").some(x => x.id === "b-9"));
  assert.ok(mediaOf(E.hideMessage(photo, { clientId: "julie", messageId: p.id }, NOW + 120000)).some(x => x.id === "b-9"), "la sauvegarde du coach la garde");
});

test("le coach : pas encore lu, il le retire et retrouve son texte ; lu, un mot d'excuse", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW + 5 * 60000 });
  await load(say(START, "On se voit jeudi, Karim.", "coach"));
  /** @type {string[]} */ const back = [];
  const r = unsend("On se voit jeudi, Karim.", x => back.push(x)), said = sp(r.text());
  assert.match(said, /Retirer ce message \?.*Le retirer.*Pas encore lu : il disparaît de son app\..*Le début a pu s'afficher sur l'accueil de Julie\./);
  assert.ok(checkVocabulary(said).ok);
  await r.tap(/^Le retirer/);
  assert.equal(find("On se voit jeudi, Karim."), undefined);
  assert.deepEqual(back, ["On se voit jeudi, Karim."], "son texte revient dans la réponse");
  await load(E.markSeen(say(START, "On se voit jeudi, Karim.", "coach"), { clientId: "julie", by: "eleve" }, NOW + 120000));
  const read = unsend("On se voit jeudi, Karim.", x => back.push(x));
  assert.match(sp(read.text()), /Julie l'a déjà lu : il reste dans ses messages\. Préparer un mot d'excuse/);
  assert.doesNotMatch(sp(read.text()), /Le retirer/);
  await read.tap("Préparer un mot d'excuse");
  assert.equal(back[1], SORRY);
  assert.doesNotMatch(SORRY, /désolée?\b/, "ni masculin, ni féminin");
});

test("le coach : un message groupé faux se retire partout où il n'a pas été lu", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW + 5 * 60000 });
  await load(E.broadcast(START, { clientIds: ["julie", "karim", "sophie"], text: "Pas de séance jeudi." }, NOW + 60000));
  const r = rendu(() => html`<${UnsendSheet} w=${store.get()} client=${E.clientOf(store.get(), "julie")} m=${store.get().messages.find(m => m.text === "Pas de séance jeudi." && m.clientId === "julie") || null} onClose=${() => {}} onWrite=${() => {}} />`);
  assert.match(sp(r.text()), /Pour Julie seulement.*Pour tout le monde.*Chez les 3 qui ne l'ont pas encore lu\./);
  await r.tap(/^Pour tout le monde/);
  assert.ok(!store.get().messages.some(m => m.text === "Pas de séance jeudi."));
});

test("le coach : un élève sur un autre téléphone, ce qui est parti par WhatsApp ne se retire pas d'ici", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW + 5 * 60000 });
  const away = { ...START, clients: START.clients.map(c => (c.id === "julie" ? { ...c, invite: { .../** @type {any} */ (c.invite), away: true } } : c)) };
  await load(say(away, "On se voit jeudi.", "coach"));
  const said = sp(unsend("On se voit jeudi.").text());
  assert.match(said, /Il n'est que dans ton espace\..*Parti aussi par WhatsApp ou SMS \? Là-bas, il reste\./);
  assert.doesNotMatch(said, /l'accueil de Julie/);
});
