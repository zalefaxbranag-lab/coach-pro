// @ts-check
// La réponse prête à la question d'un élève, telle que le coach la trouve en ouvrant « Répondre » : la réponse de tous les jours tout de
// suite, celle d'une question générale dès que ses textes sont chargés (views/coach/know.js), le geste qui déplace la séance quand il demande
// un jour. Une autre carte garde le modèle qu'on lui donne.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rendu } from "../rendu.js";
import { html } from "../../src/lib/html.js";
import { store } from "../../src/lib/store.js";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { DEMO_SEED } from "../../src/config.js";
import { tsAt } from "../../src/lib/dates.js";
import { useAskedDay } from "../../src/views/coach/reply-move.js";
import { ReplySheet } from "../../src/views/coach/queue-reply.js";
import { loadKnow } from "../../src/views/coach/know.js";

/** @typedef {import("../../src/lib/types.js").World} World */

const NOW = tsAt("2026-12-21", 9, 30, "Europe/Paris");
const DEMO = simulate({ now: NOW, seed: DEMO_SEED });
const plain = (/** @type {unknown} */ s) => String(s).replace(/[\u00a0\u202f]/g, " ");
/** @param {string} id @param {string} text */
const asks = (id, text) => {
  const w = E.sendMessage(DEMO, { clientId: id, from: "eleve", kind: "texte", text }, NOW - 1000), card = E.queue(w, NOW).find(c => c.clientId === id && c.type === "question");
  assert.ok(card, text);
  return { w, card };
};
/** Ce que `useAskedDay` donne à l'écran. @param {World} w @param {any} card @param {string} [draft] */
function seen(w, card, draft) {
  /** @type {any} */ let day = null;
  const Probe = () => { day = useAskedDay({ w, card, now: NOW, draft }); return html`<div>${day.body}<p>${day.draft}</p></div>`; };
  const r = rendu(() => html`<${Probe} />`);
  return { r, day: () => day };
}

test("une question générale : « je regarde » le temps de charger les réponses, puis la vraie, que le champ suit", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const { w, card } = asks("julie", "Je dois mettre des gants ?");
  const a = seen(w, card);
  assert.match(plain(a.day().draft), /Je regarde|je te réponds|Je vérifie/);
  assert.equal(a.day().key, "", "rien de plus que le modèle ordinaire");
  assert.ok(await loadKnow());
  const b = seen(w, card);
  assert.match(plain(b.day().draft), /Pas besoin pour débuter/);
  assert.equal(b.day().key, "sait", "la clé change : tant que le coach n'a rien tapé, son texte suit");
  assert.equal(b.day().body, null);
});

test("il demande un jour : la réponse suit l'agenda, et le geste est sous la question", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const { w, card } = asks("julie", "Je peux décaler ma séance de mercredi à jeudi ?");
  await store.init(/** @type {any} */ ({ ...w, ns: "test" })).catch(() => {});
  const { r, day } = seen(w, card);
  assert.ok(day().key && day().key !== "sait");
  assert.match(plain(r.text()), /est encore prévue .* Déplacer à jeudi 24 déc\./);
  assert.match(plain(day().draft), /jeudi/);
});

test("une autre carte garde le modèle donné, même s'il ressemble à une question", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const card = E.queue(DEMO, NOW).find(c => c.type === "bravo");
  assert.ok(card);
  const { day } = seen(DEMO, card, "Bravo pour ton record !");
  assert.deepEqual([day().draft, day().key, day().body, day().sheet], ["Bravo pour ton record !", "", null, null]);
});

test("« Répondre » s'ouvre avec la réponse déjà écrite dans le champ, prête à relire et à envoyer", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  /** @type {any} */ (globalThis).innerHeight = 800;
  assert.ok(await loadKnow());
  for (const [id, text, re] of /** @type {[string, string, RegExp][]} */ ([
    ["antoine", "Séance faite !", /^Bravo Antoine !.*« Bas volume »/],
    ["paul", "Tu as reçu mon paiement ?", /bien reçu : 150 €, le 16 déc\. Merci !/],
    ["julie", "Je dois faire du cardio ?", /marche rapide, vélo ou course/],
  ])) {
    const { w, card } = asks(id, text);
    await store.init(/** @type {any} */ ({ ...w, ns: "test" })).catch(() => {});
    const r = rendu(() => html`<${ReplySheet} w=${w} card=${card} actionId="repondre" now=${NOW} draft="" onClose=${() => {}} onDone=${() => {}} />`);
    const field = r.nodes(n => n.type === "textarea");
    assert.equal(field.length, 1, text);
    assert.match(plain(field[0].props.value), re, text);
    assert.match(r.text(), /Envoyer/, text);
  }
});
