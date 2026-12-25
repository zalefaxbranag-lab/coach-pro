// @ts-check
// Programmes, moins à l'écran et rien de perdu : quitter l'éditeur garde le brouillon (RC1-25), une zone à ménager se dit une fois (RC1-26),
// les programmes en cours d'abord (RC1-35), le texte d'un import raté reste à côté (RC1-39), trois alternatives puis le reste (RC1-42),
// et, sur la fiche, une seule ligne pour ce qui a changé.
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { html } from "../../src/lib/html.js";
import { store } from "../../src/lib/store.js";
import { MemoryNav, useNav } from "../../src/lib/nav.js";
import { Screen } from "../../src/ui/screen.js";
import { ProgramEditor } from "../../src/views/coach/editor.js";
import { dropDraft, draftKept } from "../../src/views/coach/editor-drafts.js";
import { ProgramsView } from "../../src/views/coach/programs.js";
import { AssignView } from "../../src/views/coach/assign.js";
import { ImportView, noteOf } from "../../src/views/coach/import.js";
import { SwapSheet } from "../../src/views/coach/queue-card.js";
import { SuiviTab, Changes, changesOf } from "../../src/views/coach/client-suivi.js";
import { rendu } from "../rendu.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Program} Program */
const NOW = Date.parse("2026-12-21T09:30:00Z");
mock.timers.enable({ apis: ["Date"], now: NOW });
/** @type {any} */ (globalThis).requestAnimationFrame = () => 0;
const WORLD = simulate({ now: NOW });
const tap = { preventDefault() {}, stopPropagation() {}, currentTarget: {} };
const flat = (/** @type {string} */ s) => s.replace(/[\s\u00a0\u202f]+/g, " ").trim();
const said = (/** @type {any} */ n) => flat(`${n.props["aria-label"] || n.text}`);
/** @param {World} w */
const open = w => store.init(/** @type {any} */ ({ ...w, ns: "test" })).catch(() => {});
/** Une page du coach à cette adresse ; une autre adresse dit son chemin. @param {any} View @param {string} path @param {World} [w] */
async function page(View, path, w = WORLD) {
  await open(w);
  const here = path.split("?")[0];
  const Here = () => { const nav = useNav(); return nav.path === here ? html`<${View} base="/coach" />` : html`<p>Ici : ${nav.path}</p>`; };
  const v = rendu(() => html`<${Screen}><${MemoryNav} start=${path}><${Here} /><//><//>`);
  const button = (/** @type {RegExp} */ re) => v.nodes(n => n.type === "button" && re.test(said(n)));
  const touch = (/** @type {RegExp} */ re) => v.act(() => { const all = button(re); assert.ok(all.length, `« ${re} » : ${flat(v.text()).slice(-500)}`); all[all.length - 1].props.onClick(tap); });
  return { v, button, touch, text: () => flat(v.text()) };
}

test("RC1-25, « Retour » avec des modifications : aucune menace, on sort, et le brouillon est dit", async () => {
  const id = "prg_coach_hautbas";
  await open(WORLD);
  dropDraft(id);
  const s = await page(ProgramEditor, `/coach/programme/${id}`);
  const name = s.v.nodes(n => (n.type === "input" || n.type === "textarea") && n.props.value === "Haut / Bas 4 jours")[0];
  assert.ok(name, "le nom se change en haut");
  await s.v.act(() => (name.props.onInput || name.props.onChange)({ currentTarget: { value: "Haut / Bas du printemps" }, target: { value: "Haut / Bas du printemps" } }));
  assert.ok(s.button(/^Enregistrer/).length, "une modification attend");
  await s.touch(/^Retour$/);
  assert.doesNotMatch(s.text(), /perdues|Quitter sans enregistrer/);
  assert.match(s.text(), /^Ici : \/coach\/programmes/);
  // Ici, rien ne se range sur l'appareil : on ne promet pas plus que « tant que l'app reste ouverte ».
  assert.equal(draftKept(), "Pas enregistré : brouillon gardé tant que l'app reste ouverte.");
});

test("RC1-26, « Pour qui ? » : la zone à ménager se lit sur la rangée cochée, une seule fois jusqu'au bout, sans case", async () => {
  const w = E.addZone({ ...WORLD, clients: WORLD.clients.map(c => (c.id === "thomas" ? { ...c, health: { ...(c.health || {}), zones: [] } } : c)) }, { clientId: "thomas", zone: "genou" }, NOW);
  const s = await page(AssignView, "/coach/assigner/prg_coach_forme", w);
  const box = () => s.v.nodes(n => n.props.role === "checkbox" && /^Thomas/.test(said(n)))[0];
  assert.doesNotMatch(s.text(), /à ménager/, "pas cochée : rien");
  await s.v.act(() => box().props.onClick(tap));
  assert.equal(s.v.nodes(n => n.type === "span" && /\bsubline\b/.test(String(n.props.class)) && /à ménager/.test(n.text)).length, 1);
  assert.equal((s.text().match(/à ménager/g) || []).length, 2, "la rangée, et son nom lu à voix haute : nulle part ailleurs");
  assert.match(said(box()), /Genou à ménager : l'app adapte ses exercices\./);
  assert.doesNotMatch(s.text(), /point à vérifier|points à vérifier/i);
});

test("RC1-35, Programmes : ceux que mes élèves suivent d'abord, à moi ou non ; « Par quoi commencer ? » seulement sans rien", async () => {
  const s = await page(ProgramsView, "/coach/programmes");
  assert.match(s.text(), /Donnés à mes élèves/);
  assert.match(s.text(), /Full body débutant/, "un modèle prêt suivi par Julie");
  assert.doesNotMatch(s.text(), /Par quoi commencer/);
  // Aucun programme à moi, mais mes élèves en suivent.
  const none = await page(ProgramsView, "/coach/programmes", { ...WORLD, programs: WORLD.programs.filter(p => p.clientId) });
  assert.match(none.text(), /Donnés à mes élèves/);
  assert.doesNotMatch(none.text(), /Par quoi commencer/);
  assert.equal(none.button(/^Ajouter un programme$/).length, 1);
  // Un programme à moi que personne ne suit : après.
  const extra = /** @type {Program} */ ({ ...WORLD.programs.find(p => p.id === "prg_coach_forme"), id: "prg-seul", name: "Pas encore donné" });
  const both = await page(ProgramsView, "/coach/programmes", { ...WORLD, programs: [extra, ...WORLD.programs] });
  assert.match(both.text(), /Donnés à mes élèves.*Mes autres programmes.*Pas encore donné/);
});

test("RC1-39, import raté : « Saisir à la main » garde le texte collé, sous les yeux dans l'éditeur, jamais chez l'élève", async () => {
  const text = "Séance A : squat 4 x 8, rowing 3 x 10\nSéance B : fentes 3 x 12";
  const fetch0 = globalThis.fetch;
  /** @type {any} */ (globalThis).fetch = () => Promise.reject(new TypeError("Failed to fetch"));
  try {
    const s = await page(ImportView, "/coach/importer");
    await s.touch(/^Texte collé/);
    const area = s.v.nodes(n => n.type === "textarea")[0];
    await s.v.act(() => area.props.onInput({ currentTarget: { value: text }, target: { value: text } }));
    await s.touch(/^Lire le texte$/);
    for (let i = 0; i < 40 && !s.button(/^Saisir à la main$/).length; i++) await new Promise(r => setTimeout(r, 25));
    await s.touch(/^Saisir à la main$/);
    const p = /** @type {Program} */ (store.get().programs.find(x => x.coachNotes === text));
    assert.ok(p, "le texte est dans le programme créé");
    assert.match(s.text(), new RegExp(`Ici : /coach/programme/${p.id}`));
    const ed = await page(ProgramEditor, `/coach/programme/${p.id}?nouveau=1&texte=1`, store.get());
    assert.equal(ed.text().split("rowing 3 x 10").length - 1, 1, "une seule fois");
    assert.ok(ed.text().indexOf("rowing 3 x 10") < ed.text().indexOf("Ajouter un exercice"), "au-dessus des séances");
    assert.doesNotMatch(ed.text(), /à vérifier/, "rien à reprocher avant d'avoir commencé");
    assert.match(ed.text(), /Ton texte, l'élève ne le voit pas/);
  } finally { globalThis.fetch = fetch0; }
  assert.equal(noteOf("court"), "court");
  const long = noteOf("a".repeat(9000));
  assert.ok(long.length <= 4000 && /Trop long pour tenir ici : la suite est dans ton document\.$/.test(long), "coupé, et c'est dit");
});

test("RC1-42, « Changer l'exercice » : trois alternatives, puis le reste à un toucher", async () => {
  const at = WORLD.clients.flatMap(c => { const p = E.todayFor(WORLD, c.id, NOW), n = p ? p.items.filter(i => i.exerciseId && (i.zones || []).includes("genou")).length : 0; return n > 1 ? [{ id: c.id, n }] : []; })[0];
  assert.ok(at, "une séance du jour avec deux exercices qui sollicitent le genou");
  await open(WORLD);
  const v = rendu(() => html`<${Screen}><${MemoryNav} start="/coach"><${SwapSheet} w=${WORLD} card=${/** @type {any} */ ({ clientId: at.id, ref: { zone: "genou" } })} now=${NOW} onClose=${() => {}} onPick=${() => {}} /><//><//>`);
  const picks = () => v.nodes(n => n.type === "button" && /\bca-swap\b/.test(String(n.props.class))).length;
  assert.equal(picks(), 3);
  assert.match(flat(v.text()), /Alternatives qui ménagent le genou\./);
  const more = v.nodes(n => n.type === "button" && /^Voir (un autre exercice|\d autres exercices)$/.test(flat(n.text)));
  assert.equal(more.length, 1);
  await v.act(() => more[0].props.onClick(tap));
  assert.ok(picks() > 3, "le reste est là");
  assert.equal(v.nodes(n => n.type === "button" && /^Voir /.test(flat(n.text))).length, 0);
  // L'app a déjà tout remplacé pour cette douleur : on part de ces remplaçants, jamais de l'échauffement.
  const hurt = E.reportPain(E.startSession(WORLD, { clientId: at.id }, NOW), { clientId: at.id, zone: "genou", score: 5 }, NOW), plan = /** @type {any} */ (E.todayFor(hurt, at.id, NOW));
  assert.ok(plan.items.every((/** @type {any} */ i) => !(i.zones || []).includes("genou")) && plan.items[0].blockType === "mobilite" && !plan.items[0].sub);
  await open(hurt);
  const live = rendu(() => html`<${Screen}><${MemoryNav} start="/coach"><${SwapSheet} w=${hurt} card=${/** @type {any} */ ({ clientId: at.id, ref: { zone: "genou" } })} now=${NOW} onClose=${() => {}} onPick=${() => {}} /><//><//>`);
  const first = plan.items.find((/** @type {any} */ i) => i.sub && i.blockType !== "mobilite").sub.toName;
  assert.match(flat(live.text()), new RegExp(`dans sa séance\\. ${first} `));
});

test("Fiche › Suivi : une seule ligne « N changements », rien de répété, tout derrière", async () => {
  // Genou à ménager, séance ouverte : l'app remplace, et le dit dans ses reçus ; un jour sans séance ouverte, la séance prévue le dit déjà.
  const id = WORLD.clients.map(c => c.id).find(k => { const p = E.todayFor(WORLD, k, NOW); return p && p.kind === "seance" && p.items.some(i => (i.zones || []).includes("genou")); });
  assert.ok(id);
  const w = E.addZone({ ...WORLD, clients: WORLD.clients.map(c => (c.id === id ? { ...c, health: { ...(c.health || {}), zones: [] } } : c)) }, { clientId: id, zone: "genou" }, NOW);
  const client = /** @type {any} */ (E.clientOf(w, id)), subs = /** @type {any} */ (E.todayFor(w, id, NOW)).substitutions, all = changesOf(w, client, NOW);
  assert.ok(subs.length, "au moins un exercice remplacé aujourd'hui");
  assert.equal(new Set(all.map(x => x.key)).size, all.length);
  for (const s of subs) assert.equal(all.filter(x => x.title.endsWith(`→ ${s.toName}`)).length >= 1, true, `${s.toName} n'est pas perdu`);
  await open(w);
  /** @type {string[]} */
  const pages = [];
  const v = rendu(() => html`<${MemoryNav} start="/coach"><${Screen}><${SuiviTab} w=${w} client=${client} now=${NOW} base="/coach" waiting=${false} far=${false} onOpen=${() => {}} onPage=${(/** @type {string} */ p) => pages.push(p)} /><//><//>`);
  assert.doesNotMatch(v.text(), /Exercice remplacé|Ce qui a changé/);
  const on = E.reportPain(E.startSession(w, { clientId: id }, NOW), { clientId: id, zone: "epaule", score: 5 }, NOW);
  const live = rendu(() => html`<${MemoryNav} start="/coach"><${Screen}><${SuiviTab} w=${on} client=${E.clientOf(on, id)} now=${NOW} base="/coach" waiting=${false} far=${false} onOpen=${() => {}} onPage=${() => {}} /><//><//>`);
  assert.match(flat(live.text()), /En séance · /);
  assert.doesNotMatch(live.text(), /remplacé/, "en séance non plus : la ligne « N changements » suffit");
  const line = v.nodes(n => n.type === "button" && /^\d+ changements? /.test(flat(n.text)));
  assert.equal(line.length, 1);
  assert.match(flat(line[0].text), new RegExp(`^${all.length} changement`));
  await v.act(() => line[0].props.onClick(tap));
  assert.deepEqual(pages, ["changements"]);
  const p = rendu(() => html`<${MemoryNav} start="/coach"><${Screen}><${Changes} w=${w} client=${client} now=${NOW} /><//><//>`);
  assert.equal(p.nodes(n => n.type === "button" && n.props["aria-expanded"] !== undefined).length, all.length);
  await p.act(() => p.nodes(n => n.type === "button" && n.props["aria-expanded"] === "false")[0].props.onClick(tap));
  assert.match(flat(p.text()), /[Gg]enou/, "le pourquoi au toucher");
});
