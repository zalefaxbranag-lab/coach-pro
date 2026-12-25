// @ts-check
// Dire où l'on a mal :
// EL1-31 : le bras, la main et la mâchoire sont dans la liste ; un bras ou une mâchoire peut venir du cœur, une question le demande avant
// de noter quoi que ce soit. « Une douleur » demande la douleur, pas le sommeil. Un seul nom : « forme du jour ».
// EL1-35 : l'endroit choisi, la liste se replie : « À quel point ? » reste sous les yeux, même en très grand texte.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { html } from "../../src/lib/html.js";
import { store } from "../../src/lib/store.js";
import { MemoryNav } from "../../src/lib/nav.js";
import * as E from "../../src/engine/index.js";
import { ZONES, isCareZone } from "../../src/domain/zones.js";
import { EXERCISES, getExercise } from "../../src/domain/exercises.js";
import { checkVocabulary } from "../../src/ai/safety.js";
import { Screen } from "../../src/ui/screen.js";
import { StudentShell } from "../../src/views/student/shell.js";
import { rendu } from "../rendu.js";
import { closeReal, openReal, state } from "../lib/vrais-mondes.js";
import { A, B, big, clean, line, open, running } from "../lib/seance-ouverte.js";

const g = /** @type {any} */ (globalThis);
const LABELS = ZONES.map(z => z.label), NEW = ["Bras", "Main", "Mâchoire"];
const PRESS = { id: "bp", type: "series", items: [line("i4", "developpe-halteres", "Développé haltères", { sets: 2 })] };
before(async () => { await openReal(); g.requestAnimationFrame = () => 0; state("ok"); });
after(() => { closeReal(); delete g.requestAnimationFrame; delete g.localStorage; });

/** Les endroits proposés à l'écran. @param {any} v */
const chips = v => v.nodes((/** @type {any} */ n) => n.type === "button" && LABELS.concat("Poitrine").includes(clean(n.text))).map((/** @type {any} */ n) => clean(n.text));
const hurt = async (/** @type {any[]} */ blocks = [A, B]) => { await store.init(running(blocks)); const v = open(); await v.tap("J'ai mal"); return v; };
const pains = () => E.painListOf(/** @type {any} */ (E.todayFor(store.get(), "julie", Date.now())).readiness);

test("« J'ai mal » : bras, main et mâchoire se choisissent ; l'endroit choisi, la liste se replie, et « Changer » la rouvre", async () => {
  const v = await hurt();
  for (const l of NEW) assert.ok(chips(v).includes(l), l);
  assert.equal(chips(v).length, ZONES.length + 1);
  await v.tap("Genou");
  assert.deepEqual(chips(v), ["Genou"], "les autres ne poussent plus la question d'après");
  assert.match(clean(v.text()), /Genou Changer À quel point \?/);
  await v.tap("Changer");
  assert.equal(chips(v).length, ZONES.length + 1);
  await v.tap("Main");
  assert.deepEqual(chips(v), ["Main"]);
  assert.doesNotMatch(v.text(), /Est-ce que ça serre dans la poitrine/, "une main n'est pas un signe du cœur");
});

for (const label of ["Bras", "Mâchoire"]) test(`« J'ai mal » › ${label} : la question du cœur d'abord ; « Oui » arrête et signale, « Non » note la douleur`, async () => {
  let v = await hurt();
  await v.tap(label);
  assert.match(clean(v.text()), new RegExp(`${label} Changer Est-ce que ça serre dans la poitrine, ou que tu respires mal \\?`));
  await v.tap("5 sur 10, douleur nette");
  assert.ok(v.nodes(n => n.type === "button" && clean(n.text) === "Signaler" && n.props.disabled).length, "rien ne se note avant la réponse");
  await v.tap("Oui");
  assert.match(clean(v.text()), /Une douleur dans la poitrine pendant l'effort doit être prise au sérieux/);
  await v.tap("Arrêter et signaler");
  const day = Object.values(/** @type {any} */ (store.get().days.julie)).at(-1), alert = /** @type {any} */ (day).alerts[0];
  assert.equal(alert.kind, "coeur");
  assert.match(String(alert.note), new RegExp(`poitrine.*J'ai aussi mal ${label === "Bras" ? "au bras" : "à la mâchoire"}`), "le coach lit ce qui a été dit");
  v = await hurt();
  await v.tap(label);
  await v.tap("Non");
  assert.deepEqual(chips(v), [label]);
  assert.doesNotMatch(v.text(), /poitrine, ou que tu respires mal/);
  assert.match(clean(v.text()), /À quel point \?/);
});

test("un bras douloureux : ce qui force sur l'épaule ou le coude est remplacé ; une main, ce qui force sur le poignet ; une mâchoire, l'effort baisse", () => {
  const w = running([PRESS, A]), at = Date.now();
  const after = (/** @type {string} */ zone) => /** @type {any} */ (E.todayFor(E.reportPain(w, { clientId: "julie", zone, score: 5 }, at), "julie", at));
  for (const zone of ["bras", "main"]) {
    const p = after(zone);
    assert.equal(p.mode, "prudente", zone);
    for (const it of p.items) assert.ok(!(getExercise(it.exerciseId) || { zones: [] }).zones.includes(zone), `${zone} : ${it.name}`);
  }
  const jaw = after("machoire");
  assert.equal(jaw.mode, "prudente");
  assert.match(jaw.modeWhy, /Douleur à la mâchoire \(5\/10\) : séance prudente/);
  assert.doesNotMatch(jaw.modeWhy, /remplacés/);
  for (const e of EXERCISES) {
    assert.equal(e.zones.includes("bras"), e.zones.includes("epaule") || e.zones.includes("coude"), e.id);
    assert.equal(e.zones.includes("main"), e.zones.includes("poignet"), e.id);
    assert.ok(!e.zones.includes("machoire"));
  }
  for (const z of ["bras", "main", "machoire"]) assert.ok(!isCareZone(z), `${z} : une douleur du jour, pas une zone à ménager`);
});

test("les conseils : pour un bras ou une mâchoire, le 15 passe d'abord ; des mots simples, sans vocabulaire interdit", () => {
  for (const [zone, au] of [["bras", "au bras"], ["main", "à la main"], ["machoire", "à la mâchoire"]]) {
    const a = E.painAdvice(zone);
    assert.equal(E.zoneAu(zone), au);
    for (const t of [a.do, a.watch, ...a.steps, a.told("aujourd'hui")]) assert.ok(checkVocabulary(t).ok !== false, t);
    if (zone === "main") assert.doesNotMatch(a.do, /poitrine/);
    else { assert.match(a.steps[0], /poitrine.*appelle le 15/); assert.match(a.watch, /appelle le 15/); assert.match(a.told("aujourd'hui"), /le 15/); }
  }
});

/** @param {string} path */
const page = async path => { await store.init(running([A])); return rendu(() => html`<${Screen}><${MemoryNav} start=${`/suivi${path}`}><${StudentShell} base="/suivi" mode="suivi" /><//><//>`, { layout: true }); };
test("« Une douleur » : l'endroit d'abord, ni sommeil ni énergie ; la forme complète garde ses trois questions", async () => {
  const v = await page("/forme?douleur=1"), text = clean(v.text());
  assert.doesNotMatch(text, /dormi|énergie/i, text.slice(0, 600));
  assert.match(text, /Où \?/);
  assert.match(text, /Où as-tu mal \?/, "la barre du bas dit ce qui manque");
  assert.deepEqual(chips(v).filter((/** @type {string} */ l) => NEW.includes(l)).sort(), NEW);
  await v.tap("Genou");
  await v.act(() => v.nodes(n => n.type === "button" && /^4 sur 10/.test(String(n.props["aria-label"] || "")))[0].props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: {}, detail: 1 }));
  const save = big(v).find(b => clean(b.text) === "Enregistrer");
  assert.ok(save && !save.props.disabled, clean(v.text()).slice(-300));
  await v.act(() => save.props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: {}, detail: 1 }));
  assert.deepEqual(pains().map(p => [p.zone, p.score]), [["genou", 4]]);
  assert.match(clean((await page("/forme")).text()), /Comment as-tu dormi \?.*Ton énergie \?.*Une douleur \?/);
});

test("« j'ai mal au bras » dit à l'assistant : la question du cœur se pose quand même, avant de noter", async () => {
  const v = await page("/forme?douleur=1&zone=bras"), text = clean(v.text());
  assert.match(text, /Bras Changer Est-ce que ça serre dans la poitrine, ou que tu respires mal \?/, text.slice(0, 500));
  assert.match(text, /Réponds d'abord : oui ou non\./, "la barre du bas dit ce qui manque");
  const four = () => v.act(() => v.nodes(n => n.type === "button" && /^4 sur 10/.test(String(n.props["aria-label"] || "")))[0].props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: {}, detail: 1 }));
  await four();
  assert.ok(big(v).every(b => clean(b.text) !== "Enregistrer" || b.props.disabled), "rien ne se note avant la réponse");
  await v.tap("Non");
  const save = big(v).find(b => clean(b.text) === "Enregistrer");
  assert.ok(save && !save.props.disabled, clean(v.text()).slice(-300));
  await v.act(() => save.props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: {}, detail: 1 }));
  assert.deepEqual(pains().map(p => [p.zone, p.score]), [["bras", 4]]);
  assert.match(clean((await page("/forme?douleur=1&zone=genou")).text()), /Genou Changer À quel point \?/, "un genou : rien de plus à demander");
});

test("un seul nom, celui du coach : « forme du jour »", async () => {
  const v = await page("");
  await v.tap("Noter quelque chose");
  const text = clean(v.text());
  assert.match(text, /Ma forme du jour/);
  assert.doesNotMatch(text, /Comment je me sens/);
});
