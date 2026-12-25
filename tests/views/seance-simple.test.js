// @ts-check
// Moins de choix, et des mots qui se comprennent seuls :
// EL1-23 : « Pas le temps ? 20 min » sous « Commencer » ; la séance courte dit qu'elle l'est ; trois jours au plus pour déplacer.
// EL1-24 : rien de noté, une seule façon de partir ; « Reprendre », jamais « Annuler » sous « Séance annulée ».
// EL1-26 : « Remplacer » ne coche rien d'avance, et montre deux idées, avec leur dessin et une phrase.
// EL1-28 : une machine qu'on ne connaît pas : la plaque la plus légère, et un champ vide qui se voit.
// « ⋯ » de la séance : trois choix. Le plan s'ouvre en touchant « exercice 1 sur 3 », les mots du sport à côté de « Série ».
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { html } from "../../src/lib/html.js";
import { store } from "../../src/lib/store.js";
import { MemoryNav } from "../../src/lib/nav.js";
import * as E from "../../src/engine/index.js";
import { addDays, tsAt, weekday } from "../../src/lib/dates.js";
import { Screen } from "../../src/ui/screen.js";
import { drawingOf, plainOf } from "../../src/domain/beginner.js";
import { StudentShell } from "../../src/views/student/shell.js";
import * as moves from "../../src/views/shared/move-sheet.js";
import { rendu } from "../rendu.js";
import { DEMO, closeReal, openReal, state } from "../lib/vrais-mondes.js";
import { A, B, C, MOB, SS, big, clean, line, only, open, running } from "../lib/seance-ouverte.js";

const TZ = "Europe/Paris", g = /** @type {any} */ (globalThis), clock = Date.now;
before(async () => { await openReal(); g.requestAnimationFrame = () => 0; state("ok"); });
after(() => { Date.now = clock; closeReal(); delete g.requestAnimationFrame; delete g.localStorage; });

/** @param {any[]} blocks @param {string} [level] */
const begin = async (blocks, level) => { Date.now = clock; await store.init(running(blocks, level)); return open(); };
const plan = () => /** @type {any} */ (E.todayFor(store.get(), "julie", Date.now()));
/** @param {any} v @param {RegExp} [re] */
const buttons = (v, re) => v.nodes((/** @type {any} */ n) => n.type === "button").map((/** @type {any} */ n) => clean(String(n.props["aria-label"] || n.text))).filter((/** @type {string} */ t) => !re || re.test(t));
const machine = { ...B, items: [line("i2", "tirage-horizontal", "Tirage horizontal", { sets: 2 })] };

test("EL1-24 : rien de noté, une question et une seule façon de partir ; « Reprendre » rouvre la séance", async () => {
  const v = await begin([A, B]);
  await v.tap("Quitter");
  const text = clean(v.text());
  assert.match(text, /Quitter la séance \?(?: Fermer)? Rien n'est encore noté : elle reste à faire, quand tu veux\. Continuer la séance Quitter/, text.slice(-400));
  assert.doesNotMatch(text, /Annuler|La garder pour plus tard/);
  assert.deepEqual(big(v).map(b => clean(b.text)).filter(t => t !== "Série faite"), ["Continuer la séance"]);
  const leave = v.nodes(n => n.type === "button" && clean(n.text) === "Quitter");
  await v.act(() => leave[leave.length - 1].props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: {}, detail: 1 }));
  assert.ok(!plan().inProgress, "elle ne compte pas, elle reste à faire");
  assert.match(clean(v.text()), /Ta séance reste à faire\. Reprendre/);
  assert.deepEqual(buttons(v, /^Annuler$/), []);
  await v.tap("Reprendre");
  assert.ok(plan().inProgress, "la même séance, là où elle en était");
  assert.equal(only(v, "reprise").label, "Série faite");
});

test("« ⋯ » en séance : remplacer, passer, arrêter ; le plan et les mots du sport sont là où l'on se pose la question", async () => {
  const v = await begin([A, B, C]);
  await v.tap("Autres actions");
  const all = buttons(v), menu = all.slice(all.lastIndexOf("Fermer") + 1);
  assert.deepEqual(menu, ["Remplacer Squat goblet Machine prise, trop dur, pas le matériel", "Passer cet exercice Tu pourras y revenir", "Mon cycle me gêne Le reste de la séance s'allège", "Arrêter là Ce que tu as fait reste noté"]);
  const w = await begin([A, B, C]);
  await w.tap("Plan de la séance : exercice 1 sur 3");
  const text = clean(w.text());
  assert.match(text, /Terminer \(j'ai fini\)/, "finir est dans le plan");
  assert.match(text, /Tirage horizontal/);
  const x = await begin([A, B, C]);
  await x.tap("Les mots du sport");
  assert.match(clean(x.text()), /Répétition/);
  assert.deepEqual(buttons(await begin([A], "complet"), /^Les mots du sport$/), [], "seulement pour qui débute");
});

test("le plan s'ouvre en touchant « exercice 1 sur 4 » : ses numéros disent la même chose", async () => {
  const v = await begin([MOB, A, SS, C]);
  /** Les numéros du plan, dans l'ordre ; vide pour ce qui n'est pas un exercice. */
  const numbers = () => v.nodes((/** @type {any} */ n) => /\bsa-plan-ico\b/.test(String(n.props.class || ""))).map((/** @type {any} */ n) => clean(n.text)).slice(0, 4);
  assert.deepEqual(numbers(), ["", "1", "2", "4"], "la mobilité n'a pas de numéro ; le superset en compte deux");
  await v.tap("Autres actions");
  await v.tap("Passer la mobilité");
  assert.match(clean(v.text()), /exercice 1 sur 4/);
  assert.deepEqual(numbers(), ["", "1", "2", "4"]);
});

test("EL1-26 : « Remplacer » ne coche rien, montre deux idées dessinées et dites en une phrase, sans la machine d'abord", async () => {
  const v = await begin([machine, A]);
  await v.tap("Autres actions");
  await v.tap("Remplacer Tirage horizontal Machine prise, trop dur, pas le matériel");
  const chips = v.nodes(n => n.type === "button" && ["Machine prise", "Trop difficile", "Pas le matériel"].includes(clean(n.text)));
  assert.equal(chips.length, 3);
  assert.ok(chips.every(c => c.props["aria-pressed"] !== "true"), "l'app ne devine pas pourquoi");
  const ideas = () => v.nodes(n => n.type === "button" && /\brow\b/.test(String(n.props.class || "")) && !/retir|Passer|sans remplac/i.test(n.text) && !/sa-plan-row/.test(String(n.props.class || "")));
  const first = ideas();
  assert.equal(first.length, 2, first.map(n => clean(n.text)).join(" | "));
  for (const n of first) assert.match(String(n.props.class), /\bsa-idea\b/, `sans dessin : ${clean(n.text)}`);
  const ids = first.map(n => String(n.key || ""));
  for (const id of ids.filter(Boolean)) { assert.ok(plainOf(id) && drawingOf(id), id); assert.doesNotMatch(id, /poulie|tirage|machine/); }
  await v.tap("Voir d'autres idées");
  assert.ok(ideas().length > 2);
  await ideas()[0].props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: {}, detail: 1 });
  assert.doesNotMatch(String(plan().log.subs[0].why), /Machine prise|Pas le matériel/, "aucune raison inventée");
});

test("EL1-28 : une machine pour la première fois : la plaque la plus légère, et le poids vide se voit", async () => {
  const v = await begin([machine]);
  assert.match(clean(v.text()), /Première fois : commence par la plaque la plus légère/);
  const kg = v.nodes(n => n.type === "input" && /Charge|kg/i.test(String(n.props["aria-label"] || "")));
  assert.equal(kg.length, 1);
  assert.equal(kg[0].props.placeholder, "?");
});

/* ---------- L'accueil ---------- */
const now = Date.now(), today = E.todayOf(/** @type {any} */ ({ timezone: TZ }), now);
/** Nadia, une séance déjà faite il y a cinq jours : la séance entière est pour aujourd'hui. */
function nadia() {
  const t = tsAt(addDays(today, -7), 9, 0, TZ), days = [0, 2, 5].map(n => weekday(addDays(today, n)));
  let w = /** @type {any} */ ({ v: 1, ns: "suivi", createdAt: t, coach: DEMO.coach, clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: "nadia" } });
  w = E.addClient(w, { firstName: "Nadia", level: "essentiel", timezone: TZ, id: "nadia", templateId: "tpl-fullbody-debutant" }, t);
  w = E.acceptInvite(w, { code: w.clients[0].invite.code }, t);
  w = E.updateProgram(w, { program: { .../** @type {any} */ (E.programFor(w, "nadia")), schedule: { mode: "fixe", days } } }, t);
  const u = tsAt(addDays(today, -2), 18, 0, TZ);
  w = E.startSession(w, { clientId: "nadia" }, u);
  const it = /** @type {any} */ (E.todayFor(w, "nadia", u)).items.find((/** @type {any} */ x) => x.blockType !== "mobilite");
  w = E.logSet(w, { clientId: "nadia", itemId: it.itemId, reps: 10, kg: 5 }, u + 600000);
  return E.finishSession(w, { clientId: "nadia", rpe: 5 }, u + 1800000);
}
/** @param {any} w */
async function home(w) {
  await store.init(w);
  g.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  return rendu(() => html`<${Screen}><${MemoryNav} start="/suivi"><${StudentShell} base="/suivi" mode="suivi" /><//><//>`, { layout: true });
}

test("EL1-23 : « Pas le temps ? 20 min » sous « Commencer » ; la séance courte commence, et dit qu'elle est courte", async () => {
  const w = nadia(), s = E.shortVersion(w, "nadia", now);
  assert.ok(s, "elle a une version courte");
  const v = await home(w), text = clean(v.text());
  assert.match(text, new RegExp(`Commencer Pas le temps \\? ${s.minutes} min`), text.slice(0, 700));
  await v.tap(`Pas le temps ? ${s.minutes} min`);
  await v.tap("C'est parti"); // la forme du jour d'abord, facultative
  const log = /** @type {any} */ (E.todayFor(store.get(), "nadia", Date.now())).log;
  assert.ok(log && log.short, clean(v.text()).slice(0, 500));
  assert.match(clean(v.text()), /Séance [A-C] · courte/, clean(v.text()).slice(0, 300));
});

test("EL1-23 : déplacer sa séance : trois jours au plus, le conseillé dedans, jamais un jour qui aligne trop ; le reste d'un geste", async () => {
  const choices = Array.from({ length: 9 }, (_, i) => /** @type {any} */ ({ date: addDays(today, i + 1), hint: i === 0 ? "Séance A la veille" : "", warn: i === 1, best: i === 4, origin: false }));
  assert.deepEqual(moves.firstDays(choices).map(c => c.date), [addDays(today, 1), addDays(today, 3), addDays(today, 5)], "le plus proche, le conseillé, et un jour tranquille");
  assert.ok(!moves.firstDays(choices.map((c, i) => ({ ...c, warn: i < 2 }))).some(c => c.warn), "demain aligne trop : pas dans les premiers");
  assert.equal(moves.firstDays(choices.slice(0, 2)).length, 2);
  const v = await home(nadia());
  await v.tap("Autres actions");
  await v.tap("Pas possible aujourd'hui La faire un autre jour");
  const rows = () => v.nodes(n => n.type === "button" && /\brow\b/.test(String(n.props.class || "")) && /demain|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche/i.test(n.text));
  assert.ok(rows().length > 0 && rows().length <= 3, `${rows().length} jours : ${rows().map(n => clean(n.text)).join(" | ")}`);
  assert.doesNotMatch(clean(v.text()), /d'affilée|Juste peu de temps/);
  await v.tap("Voir d'autres jours");
  assert.ok(rows().length > 3);
});
