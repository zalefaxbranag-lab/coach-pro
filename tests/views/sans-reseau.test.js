// @ts-check
// EL1-03, RC1-03 : sans réseau, l'app ne dit jamais que le coach sait, ni qu'un message est parti. Vu en vrai, en avion : « Samuel est
// au courant », « Ta note est partie chez Samuel », « Samuel a ton message et te répond dès que possible » ; Samuel n'avait rien.
// Les vrais écrans d'un vrai élève, lus coupés du réseau, puis reliés (sinon l'essai ne lirait plus rien).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { html } from "../../src/lib/html.js";
import { store } from "../../src/lib/store.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { Screen } from "../../src/ui/screen.js";
import * as E from "../../src/engine/index.js";
import { StudentShell } from "../../src/views/student/shell.js";
import { mistakeSaid, undoPress } from "../../src/views/student/emergency-mistake.js";
import * as R from "../../src/views/student/coach-reach.js";
import { localAnswer } from "../../src/ai/fallback.js";
import { localCtx } from "../../src/views/student/assistant-ctx.js";
import { rendu } from "../rendu.js";
import { closeReal, openReal, state, studentWorld } from "../lib/vrais-mondes.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const g = /** @type {any} */ (globalThis);
before(async () => { await openReal(); g.requestAnimationFrame = () => 0; });
after(() => { closeReal(); delete g.requestAnimationFrame; });

/** Ce qui n'est vrai qu'une fois le message arrivé. */
const FALSE = /est au courant|a ton message|te répond (?:dès|sous|en|avant|d'ici)|partie? chez|[Ee]nvoyée? à|Alerte (?:envoyée|transmise)|prévient Léa|le lit\b|a reçu/;
const WAITS = /Pas de réseau\s?: (?:ça|l'alerte) partira|dès que tu (?:as|en retrouves)/;
const ONE = { id: "ba", type: "series", items: [{ id: "i1", exerciseId: "squat_goblet", name: "Squat goblet", sets: 2, reps: 10, restSec: 60 }] };

/** Julie, sans rien de noté ; `more` complète son monde. @param {(w: any, now: number) => any} [more] @returns {World} */
function world(more = w => w) {
  const now = Date.now(), src = studentWorld("julie"), c = src.clients[0], p = /** @type {any} */ (E.programFor(src, "julie"));
  return more({ ...src, days: { julie: {} }, messages: [], checkins: [], decisions: [], clients: [{ ...c, level: "essentiel", health: { answers: {}, date: E.todayOf(c, now), flagged: false, zones: [] } }],
    programs: [{ ...p, schedule: { mode: "souple", perWeek: 3 }, sessions: [{ id: "sA", name: "Séance A", minutes: 30, blocks: [ONE] }] }] }, now);
}
const started = (/** @type {any} */ w, /** @type {number} */ now) => E.startSession(w, { clientId: "julie", sessionId: "sA" }, now);
/** @param {string} to */
const open = to => rendu(() => html`<${Screen}><${MemoryNav} start=${`/suivi${to}`}><${StudentShell} base="/suivi" mode="suivi" /><//><//>`, { layout: true });
/** @param {ReturnType<typeof open>} v @param {string} text */
const write = (v, text) => { const f = v.nodes(n => n.type === "textarea"); return v.act(() => f[f.length - 1].props.onInput({ currentTarget: { value: text } })); };

/** Le même geste, coupé du réseau puis relié. @param {(where: string) => Promise<string>} read @param {RegExp} [linkedSays] */
async function both(read, linkedSays) {
  state("off");
  const off = await read("sans réseau");
  assert.doesNotMatch(off, FALSE);
  state("ok");
  const on = await read("relié");
  if (linkedSays) assert.match(on, linkedSays);
  return { off, on };
}

for (const [score, note, says] of /** @type {[number, string, RegExp][]} */ ([[4, "", /C'est envoyé à Léa|Léa est au courant/], [2, "ça tire depuis hier", /Ta note est partie chez Léa/], [8, "", /C'est envoyé à Léa|Alerte|prévient|Léa/]])) {
  test(`séance, « J'ai mal » : genou ${score}/10${note ? " avec un mot" : ""}`, async () => {
    const { off } = await both(async () => {
      await store.init(world(started));
      const v = open("/seance/aujourdhui");
      await v.tap(/^J'ai mal/);
      await v.tap("Genou");
      await v.tap(new RegExp(`^${score} sur 10`));
      if (note) await write(v, note);
      const before = v.text();
      await v.tap(/^(Signaler|Arrêter la séance)$/);
      return `${before} ${v.text()}`;
    }, says);
    assert.match(off, WAITS);
  });
}

test("séance, un signe grave écrit dans « J'ai mal », puis dans « Arrêter là »", async () => {
  await both(async () => {
    await store.init(world((w, now) => { const x = started(w, now); return E.logSet(x, { clientId: "julie", logId: E.todayFor(x, "julie", now)?.logId || "", itemId: "i1", reps: 10 }, now); }));
    const v = open("/seance/aujourdhui");
    await v.tap(/^J'ai mal/);
    await write(v, "j'ai mal dans la poitrine");
    const again = open("/seance/aujourdhui");
    await again.tap("Arrêter là");
    await write(again, "j'ai mal dans la poitrine");
    return `${v.text()} ${again.text()}`;
  }, /arrête la séance et prévient Léa/);
});

for (const [text, says] of /** @type {[string, RegExp][]} */ ([["J'ai mal au genou depuis hier", /Léa a ton message et te répond/], ["j'ai peur de mal faire", /Léa a ton message et te répond/],
  ["j'en peux plus", /Léa a ton message et te répond/], ["j'ai la tête qui tourne", /Léa te répond/], ["je suis enceinte", /Léa/]])) {
  test(`messages : « ${text} »`, async () => {
    const { off } = await both(async () => {
      await store.init(world());
      const v = open("/fil");
      await write(v, text);
      await v.tap("Envoyer à Léa");
      return v.text();
    }, says);
    assert.match(off, WAITS);
  });
}

test("une alerte partie d'ici : le fil et Aujourd'hui disent qu'elle attend le réseau", async () => {
  const { off, on } = await both(async () => {
    await store.init(world((w, now) => E.reportAlert(started(w, now), { clientId: "julie", kind: "malaise", source: "bouton" }, now)));
    return `${open("/fil").text()} ${open("").text()}`;
  }, /Alerte transmise à Léa/);
  assert.match(off, /L'alerte partira dès que tu as du réseau/);
  assert.doesNotMatch(on, /partira/);
});

test("« C'était quoi ? »", async () => {
  await both(async () => {
    await store.init(world((w, now) => E.reportAlert(w, { clientId: "julie", kind: "signe", source: "bouton" }, now)));
    const v = open("");
    await v.tap("Un malaise");
    return v.text();
  }, /C'est noté\s?: Léa le lit/);
});

test("le feu vert du médecin", async () => {
  await both(async () => {
    await store.init(world((w, now) => E.reportAlert(w, { clientId: "julie", kind: "malaise", source: "bouton" }, now - 2 * 86400000)));
    const v = open("/seance/aujourdhui");
    // La question reste ouverte : on n'attend pas sa réponse.
    const b = v.nodes(n => n.type === "button" && /feu vert/i.test(n.text));
    assert.equal(b.length, 1, v.text());
    await v.act(() => { void b[0].props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: {} }); });
    return v.text();
  }, /Léa est au courant/);
});

test("alerte retirée (« C'était une erreur ») : sans réseau depuis, le coach n'a rien reçu", async () => {
  /** @param {(now: number) => number} at */
  const undone = async at => {
    const now = Date.now();
    await store.init(world(w => E.reportAlert(w, { clientId: "julie", kind: "signe", id: "al1", source: "bouton" }, at(now))));
    /** @type {string[]} */ const said = [];
    undoPress({ me: store.get().clients[0], id: "al1", coach: "Léa", reach: true, toast: t => said.push(t), inSession: false })();
    return said.join(" ");
  };
  state("off");
  assert.match(await undone(now => now), /Rien n'est parti de ce téléphone/);
  assert.match(await undone(now => now - 5 * 60000), /Léa a reçu l'alerte\s?: tes messages lui diront que c'était une erreur, dès que tu as du réseau/);
  state("ok");
  assert.match(await undone(now => now), /Léa a reçu l'alerte\s?: tes messages lui disent maintenant/);
  assert.equal(mistakeSaid(null, false), mistakeSaid(null, true));
});

test("l'assistant ne dit pas « Léa est au courant » d'une douleur pas encore partie", () => {
  const w = world(), say = () => localAnswer("j'ai très mal au genou", localCtx(w, "julie", Date.now())).reply;
  state("off");
  assert.doesNotMatch(say(), FALSE);
  state("ok");
  assert.match(say(), /et Léa est au courant/);
});

test("le téléphone qui se sait coupé (mode avion) compte tout de suite, avant que la liaison s'en aperçoive", () => {
  const w = world(), was = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  state("ok");
  assert.equal(R.coachHears(w), true);
  Object.defineProperty(globalThis, "navigator", { value: { onLine: false }, configurable: true });
  try {
    assert.equal(R.coachLater(w), true);
    assert.equal(R.coachHears(w), false);
    assert.equal(R.coachLater(/** @type {any} */ ({ ...w, ns: "demo" })), false, "la démo ne dépend pas du réseau");
  } finally { if (was) Object.defineProperty(globalThis, "navigator", was); else delete g.navigator; }
});
