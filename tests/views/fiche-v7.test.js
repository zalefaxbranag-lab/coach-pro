// @ts-check
// Fiche du coach (v7) : « Séance faite avec moi » un jour arrêté (VC-04), l'effort jamais noté à la place du coach, les durées
// longues dites comme chez l'élève, « Revenir à » un programme d'avant (VC-07), un seuil de douleur changé pour la suite seulement
// (VC-08). Les vrais composants, rendus sans navigateur (tests/rendu.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";
import { html } from "../../src/lib/html.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { store } from "../../src/lib/store.js";
import { Screen } from "../../src/ui/screen.js";
import { LogSessionSheet, loggableDays, setText } from "../../src/views/coach/client-today.js";
import { SessionSheet, linesOf } from "../../src/views/coach/client-sessions.js";
import { itemsOf, stopWords } from "../../src/views/coach/log-edits.js";
import { ProgramSection } from "../../src/views/coach/client-program.js";
import { backLabel, backSaid } from "../../src/views/coach/program-back.js";
import { ClientRulesCard } from "../../src/views/coach/client-rules.js";
import { RulesCard } from "../../src/views/coach/settings-rules.js";
import { HealthSection } from "../../src/views/coach/client-health.js";
import { MiniTrends, TrendsSection } from "../../src/views/coach/client-trends.js";
import { clientDossier } from "../../src/views/coach/settings-backup.js";
import { rendu } from "../rendu.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Client} Client */
const TUE = "2026-12-22", WED = "2026-12-23", TZ = "Europe/Paris";
/** @param {string} k @param {number} [h] @param {number} [m] */
const T = (k, h = 9, m = 0) => tsAt(k, h, m, TZ);
const START = E.syncWorld(simulate({ seed: 20261220, now: T("2026-12-21", 9, 30) }), T("2026-12-21", 9, 30)), TUESDAY = E.syncWorld(START, T(TUE, 8));
/** @param {World} w @param {string} id */
const C = (w, id) => /** @type {Client} */ (E.clientOf(w, id));

/** La feuille ouverte, à cet instant (« Noter la séance » compris). @param {World} w0 @param {string} id @param {number} now @param {any} [props] */
async function sheet(w0, id, now, props = {}) {
  await store.init(/** @type {any} */ ({ ...w0, ns: "test" })).catch(() => {});
  const w = store.get(), v = rendu(() => html`<${Screen}><${LogSessionSheet} w=${w} clientId=${id} now=${now} onClose=${() => {}} ...${props} /><//>`);
  /** Chaque ligne : cochée ou non, et ce qu'elle dit. */
  const rows = () => v.nodes(n => n.type === "li").map(li => li.text.replace(/[\s\u00a0\u202f]+/g, " ").trim());
  const checks = () => v.nodes(n => n.props.role === "checkbox").map(n => `${n.props["aria-checked"] === "true" ? "x" : "-"} ${String(n.props["aria-label"]).replace(/ : fait$/, "")}`);
  const save = async () => { const real = Date.now; Date.now = () => now; try { await v.tap("Noter la séance"); } finally { Date.now = real; } return (E.daysOf(store.get(), id)[props.date || E.todayOf(C(w, id), now)] || { sessions: [] }).sessions.find(l => l.by === "coach"); };
  return { v, rows, checks, save, w };
}
/** @param {any} v @param {string} label */
const button = (v, label) => v.nodes((/** @type {any} */ n) => n.type === "button" && n.text.replace(/[\s\u00a0]+/g, " ").trim() === label)[0];

/* ================= VC-04 : le jour d'une douleur forte, d'un signe grave ou d'un « malade » ================= */

test("douleur forte après la séance : la feuille montre les exercices prévus avant, cochés, et « Noter la séance » l'enregistre", async () => {
  const w = E.reportPain(TUESDAY, { clientId: "gerard", zone: "genou", score: 9 }, T(TUE, 10, 50)), plain = await sheet(TUESDAY, "gerard", T(TUE, 11)), was = plain.checks();
  const s = await sheet(w, "gerard", T(TUE, 11));
  assert.ok(was.length >= 5 && was.every(x => x.startsWith("x ")));
  assert.deepEqual(s.checks(), was);
  assert.match(s.v.text(), /Douleur forte signalée aujourd'hui\. Voici la séance telle qu'elle était prévue avant : décoche ce qui n'a pas été fait\./);
  assert.doesNotMatch(plain.v.text(), /signalé|prévue avant/, "un jour ordinaire : rien de plus à lire");
  assert.doesNotMatch(s.v.text(), /n'a pas d'exercice/);
  assert.equal(!!button(s.v, "Noter la séance")?.props.disabled, false);
  // Un exercice pas fait : décoché, il n'est pas enregistré.
  const name = was[2].slice(2);
  await s.v.act(() => s.v.nodes(n => n.props.role === "checkbox")[2].props.onClick({}));
  assert.match(s.rows()[2], /Pas fait$/);
  const log = await s.save(), items = new Set((log?.sets || []).map(x => x.itemId));
  assert.ok(log, name);
  assert.deepEqual([items.size, log.mode], [was.length - 1, "prudente"]);
  // Le lendemain, depuis la carte de la file.
  const next = await sheet(E.syncWorld(w, T(WED, 9)), "gerard", T(WED, 9), { date: TUE });
  assert.deepEqual(next.checks(), was);
  assert.match(next.v.text(), /Douleur forte signalée ce jour-là\./);
  assert.ok(await next.save());
});

test("ce qui s'est passé ce jour-là, en une phrase, sans deviner si la séance a eu lieu un jour « malade »", () => {
  /** @param {any} s */
  const say = (s, today = false) => stopWords({ plan: null, lines: [], stop: "", wait: false, ...s }, "Gérard", today);
  const aside = [{ itemId: "a", name: "Pont fessier", sets: [], planned: false }];
  assert.equal(say({}), "");
  assert.equal(say({ stop: "malade" }), "Gérard a noté « malade » ce jour-là. Si la séance a eu lieu, la voici telle qu'elle était prévue avant : décoche ce qui n'a pas été fait.");
  assert.match(say({ stop: "alerte" }, true), /^Signe grave signalé aujourd'hui\. Voici la séance/);
  assert.equal(say({ wait: true, lines: aside }), "En attendant le feu vert d'un médecin, seule la mobilité était prévue : elle est cochée. Coche ce que vous avez fait d'autre.");
  assert.equal(say({ wait: true, lines: [{ ...aside[0], planned: true }] }), "", "une séance de mobilité : rien de côté, rien à dire");
  assert.match(say({ talk: "dit", lines: aside }), /^En attendant l'avis d'un professionnel de santé, seule la mobilité était prévue/);
  assert.match(say({ talk: "prive", lines: aside }), /^Seule la mobilité était prévue/, "une raison dite en privé ne se lit pas ici");
  assert.match(say({ wait: true, stop: "douleur", lines: aside }), /^Douleur forte signalée ce jour-là\. En attendant le feu vert d'un médecin, .*Coche ce que vous avez fait d'autre\.$/);
});

test("feu vert attendu : les exercices de côté sont là, pas cochés ; cochés, ils s'enregistrent", async () => {
  const w = E.syncWorld(E.reportAlert(START, { clientId: "gerard", kind: "malaise" }, T("2026-12-21", 20)), T(TUE, 8)), s = await sheet(w, "gerard", T(TUE, 11));
  await s.v.tap("Dos et hanches");
  const off = s.checks().findIndex(x => x.startsWith("- "));
  assert.ok(off > 0 && s.checks()[0].startsWith("x "));
  assert.match(s.rows()[off], /Pas prévu aujourd'hui$/);
  await s.v.act(() => s.v.nodes(n => n.props.role === "checkbox")[off].props.onClick({}));
  assert.match(s.rows()[off], /\d × \d+/);
  const log = await s.save(), done = new Set((log?.sets || []).map(x => x.itemId)), l = E.notedLines(w, "gerard", TUE, T(TUE, 11), log?.sessionId).lines;
  assert.ok(done.has(l[off].itemId));
  assert.equal(done.size, l.filter(x => x.planned).length + 1);
});

test("exercice remplacé ce jour-là : la ligne dit de qui il prend la place, et « C'était plutôt… » rend celui du programme, avec ses chiffres", async () => {
  const w = E.reportPain(TUESDAY, { clientId: "gerard", zone: "genou", score: 6 }, T(TUE, 9)), s = await sheet(w, "gerard", T(TUE, 11));
  await s.v.tap("Dos et hanches");
  const said = E.notedLines(w, "gerard", TUE, T(TUE, 11), "tpl-mobilite-sante-s1"), at = said.lines.findIndex(l => l.was), l = said.lines[at];
  assert.ok(l && l.was);
  assert.match(s.rows()[at], new RegExp(`^${l.name} : fait ${l.name} .* · à la place d(?:e |')${l.was.name}`));
  assert.doesNotMatch(s.v.text(), /[Dd]ouleur/, "la raison ne se lit pas ici : l'élève ne la partage peut-être pas");
  await s.v.tap(`Ajuster ${l.name}`);
  await s.v.tap(`C'était plutôt ${l.was.name}`);
  assert.match(s.rows()[at], new RegExp(`^${l.was.name} : fait`));
  assert.doesNotMatch(s.rows()[at], /à la place/);
  // Le second toucher d'un doigt pressé tombe sur le bouton d'à côté : il est ignoré.
  let kept = 0;
  s.v.nodes(n => n.type === "ul" && n.props.class === "ca-log-list")[0].props.onClickCapture({ preventDefault: () => { kept++; }, stopPropagation() {} });
  assert.equal(kept, 1);
  const log = await s.save(), set = log?.sets.filter(x => x.itemId === l.itemId) || [];
  assert.ok(set.length === l.was.sets.length && set.every(x => x.exerciseId === l.was?.exerciseId && !x.pr), JSON.stringify(set));
  // Corrigée ensuite : la ligne garde l'exercice fait, et ses chiffres à lui.
  const n = store.get(), again = linesOf(n, "gerard", TUE, /** @type {any} */ (log), T(TUE, 12)).items.find(i => i.itemId === l.itemId);
  assert.deepEqual([again?.exerciseId, again?.name], [l.was.exerciseId, l.was.name]);
  assert.deepEqual([again?.ref?.reps, again?.ref?.kg, again?.ref?.sec], [l.was.sets[0].reps, l.was.sets[0].kg, l.was.sets[0].sec]);
});

test("« C'était plutôt… » : les chiffres réglés pour l'un ne vont pas à l'autre, on revient d'un geste, et la feuille ne se ferme pas sans demander", async () => {
  const w = E.reportPain(TUESDAY, { clientId: "gerard", zone: "genou", score: 6 }, T(TUE, 9)), l = E.notedLines(w, "gerard", TUE, T(TUE, 11), "tpl-mobilite-sante-s1").lines.find(x => x.was);
  let closed = 0;
  const s = await sheet(w, "gerard", T(TUE, 11), { onClose: () => { closed++; } });
  assert.ok(l && l.was);
  const own = l.was, row = () => s.rows().find(x => x.startsWith(`${l.name} :`) || x.startsWith(`${own.name} :`)) || "";
  // La croix : la promesse d'une question attend la réponse, on ne l'attend pas ici.
  const cross = () => s.v.act(() => { s.v.nodes(n => n.type === "button" && n.props["aria-label"] === "Fermer")[0].props.onClick({}); });
  await s.v.tap("Dos et hanches");
  const was = row();
  await s.v.tap(`Ajuster ${l.name}`);
  await s.v.tap(`${l.name} : séries : plus`);
  assert.notEqual(row().split(" · ")[0], was.split(" · ")[0]);
  await s.v.tap(`C'était plutôt ${own.name}`);
  assert.match(row(), new RegExp(`${own.sets.length} × `));
  await cross();
  assert.match(s.v.text(), /Fermer sans noter la séance \?/);
  assert.equal(closed, 0, "l'exercice choisi n'est pas perdu d'un geste de travers");
  await s.v.tap("Continuer");
  await s.v.tap(`C'était plutôt ${l.name}`);
  await s.v.tap(`Fermer ${l.name}`);
  assert.equal(row(), was, "tel qu'il était prévu");
  await cross();
  assert.equal(closed, 1, "plus rien à perdre : elle se ferme");
});

test("une séance sans exercice chiffré se note en entier depuis la feuille", async () => {
  const w = /** @type {World} */ ({ ...TUESDAY, programs: TUESDAY.programs.map(p => (p.clientId !== "gerard" ? p : { ...p, sessions: p.sessions.map(x => ({ ...x, blocks: [{ id: "b", type: /** @type {const} */ ("texte"), text: "Marche ensemble au parc.", items: [] }] })) })) });
  const s = await sheet(w, "gerard", T(TUE, 11));
  assert.match(s.v.text(), /Rien à cocher dans cette séance : elle se note en entier\./);
  assert.equal(!!button(s.v, "Noter la séance")?.props.disabled, false);
  assert.equal((await s.save())?.status, "faite");
  // Des exercices, tous décochés : rien à noter.
  const none = await sheet(TUESDAY, "gerard", T(TUE, 11));
  for (let i = 0; i < none.checks().length; i++) await none.v.act(() => none.v.nodes(n => n.props.role === "checkbox")[i].props.onClick({}));
  assert.equal(!!button(none.v, "Noter la séance")?.props.disabled, true);
});

test("séance corrigée : un exercice noté tel qu'il est écrit se compare à ses chiffres à lui, pas à ceux de son remplaçant", () => {
  const SAT = "2026-12-26", now = T(SAT, 12), w = E.reportPain(E.syncWorld(START, T(SAT, 8)), { clientId: "mehdi", zone: "genou", score: 6 }, T(SAT, 9));
  let seen = 0;
  for (const se of /** @type {any} */ (E.programFor(w, "mehdi")).sessions) for (const l of E.notedLines(w, "mehdi", SAT, now, se.id).lines) {
    if (!l.was || JSON.stringify(l.was.sets[0]) === JSON.stringify(l.sets[0])) continue;
    const s = l.was.sets[0], n = E.logSessionForClient(w, { clientId: "mehdi", sessionId: se.id, sets: [{ itemId: l.itemId, exerciseId: l.was.exerciseId, ...(s.reps ? { reps: s.reps, ...(s.kg ? { kg: s.kg } : {}) } : { sec: s.sec }) }] }, now);
    const log = /** @type {any} */ (E.daysOf(n, "mehdi")[SAT].sessions[0]), line = linesOf(n, "mehdi", SAT, log, now + 60000).items.find(i => i.itemId === l.itemId);
    assert.deepEqual([line?.name, line?.ref], [l.was.name, s]);
    seen++;
  }
  assert.ok(seen > 0);
});

test("exercice remplacé et oublié : en corrigeant la séance, le coach dit lequel des deux a été fait", async () => {
  const w = E.reportPain(TUESDAY, { clientId: "gerard", zone: "genou", score: 6 }, T(TUE, 9)), sid = "tpl-mobilite-sante-s1", now = T(TUE, 11), said = E.notedLines(w, "gerard", TUE, now, sid), l = said.lines.find(x => x.was);
  const n = E.logSessionForClient(w, { clientId: "gerard", sessionId: sid, sets: said.lines.filter(x => x !== l).map(x => ({ itemId: x.itemId, exerciseId: x.exerciseId, ...(x.sets[0].reps ? { reps: x.sets[0].reps } : { sec: x.sets[0].sec }) })) }, now), log = E.daysOf(n, "gerard")[TUE].sessions[0];
  assert.ok(l && l.was);
  const v = rendu(() => html`<${Screen}><${SessionSheet} w=${n} clientId="gerard" date=${TUE} logId=${log.id} now=${now} onClose=${() => {}} /><//>`);
  const row = () => v.nodes(x => x.type === "li").map(x => x.text.replace(/[\s\u00a0]+/g, " ").trim()).find(x => x.startsWith(l.name) || x.startsWith(l.was?.name || "?")) || "";
  assert.match(row(), /Pas fait$/);
  await v.act(() => v.nodes(x => x.props.role === "checkbox" && x.props["aria-label"] === `${l.name} : fait`)[0].props.onClick({}));
  await v.tap(`Ajuster ${l.name}`);
  await v.tap(`C'était plutôt ${l.was.name}`);
  assert.match(row(), new RegExp(`^${l.was.name} : fait .*C'était plutôt ${l.name}`));
  await v.tap(`C'était plutôt ${l.name}`);
  assert.match(row(), new RegExp(`^${l.name} : fait .*C'était plutôt ${l.was.name}`), "et l'inverse");
  // Un exercice déjà noté : ce qui a été dit reste dit.
  const other = said.lines.filter(x => x.was)[1];
  assert.ok(other);
  await v.tap(`Ajuster ${other.name}`);
  assert.doesNotMatch(v.text(), /C'était plutôt/);
});

test("jours à noter : aujourd'hui arrêté garde sa séance prévue, et n'est pas « oublié »", () => {
  for (const w of [E.setSick(TUESDAY, { clientId: "gerard", sick: true }, T(TUE, 9)), E.reportPain(TUESDAY, { clientId: "gerard", zone: "genou", score: 9 }, T(TUE, 9)), TUESDAY])
    assert.deepEqual([loggableDays(w, C(w, "gerard"), T(TUE, 11))[0]].map(d => [d.planned, d.absent]), [["Posture et épaules", false]]);
});

test("lignes à montrer : un remplaçant dit l'exercice du programme, et l'inverse", () => {
  const a = { itemId: "a", name: "Pont fessier", exerciseId: "pont-fessier", sets: [{ set: 1, reps: 12 }], planned: true, was: { name: "Squat", exerciseId: "squat", sets: [{ set: 1, reps: 8, kg: 40 }, { set: 2, reps: 8, kg: 40 }] } }, b = { itemId: "b", name: "Marche", sets: [{ set: 1, sec: 900 }], planned: false };
  assert.deepEqual(itemsOf([a, b]).map(x => [x.name, x.other, x.instead, x.sets.length, x.planned]), [["Pont fessier", "Squat", "Squat", 1, true], ["Marche", undefined, undefined, 1, false]]);
  assert.deepEqual(itemsOf([a, b], ["a", "b"]).map(x => [x.name, x.exerciseId, x.other, x.instead, x.sets.length]), [["Squat", "squat", "Pont fessier", "", 2], ["Marche", undefined, undefined, undefined, 1]]);
});

/* ================= Effort ressenti : jamais noté à la place du coach ================= */

test("effort : « Pas noté » tant que le coach ne l'a pas dit ; ajouté, il s'enregistre ; retiré, non", async () => {
  const s = await sheet(TUESDAY, "gerard", T(TUE, 11));
  assert.match(s.v.text(), /Effort ressenti Pas noté/);
  assert.doesNotMatch(s.v.text(), /7\/10/);
  const log = await s.save();
  assert.ok(log && !("rpe" in log), "rien n'est inventé");
  const t = await sheet(TUESDAY, "gerard", T(TUE, 11));
  await t.v.tap("Ajouter l'effort ressenti");
  assert.match(t.v.text(), /Effort ressenti 7\/10 : dur/);
  let kept = 0;
  t.v.nodes(n => n.type === "div" && n.props.class === "ca-log-effort")[0].props.onClickCapture({ preventDefault: () => { kept++; }, stopPropagation() {} });
  assert.equal(kept, 1, "le second toucher ne règle ni ne retire rien");
  await t.v.tap("Effort ressenti sur 10 : moins");
  assert.equal((await t.save())?.rpe, 6);
  const u = await sheet(TUESDAY, "gerard", T(TUE, 11));
  await u.v.tap("Ajouter l'effort ressenti");
  await u.v.tap("Retirer l'effort ressenti");
  assert.match(u.v.text(), /Effort ressenti Pas noté/);
  assert.equal((await u.save())?.rpe, undefined);
});

test("séance relue : l'effort pas noté reste pas noté, et un effort noté se retire", async () => {
  const now = T(TUE, 11), at = now + 60000;
  /** @param {any} a */
  const open = a => {
    const w = E.logSessionForClient(TUESDAY, { clientId: "gerard", ...a }, now), log = E.daysOf(w, "gerard")[TUE].sessions[0];
    return rendu(() => html`<${Screen}><${SessionSheet} w=${w} clientId="gerard" date=${TUE} logId=${log.id} now=${at} onClose=${() => {}} /><//>`);
  };
  const none = open({});
  assert.match(none.text(), /Effort ressenti Pas noté/);
  assert.doesNotMatch(none.text(), /7\/10/);
  const seven = open({ rpe: 7 }), ok = () => seven.nodes(n => n.type === "button" && /^Enregistrer/.test(n.text.trim()))[0];
  assert.match(seven.text(), /Effort ressenti 7\/10 : dur/);
  assert.equal(!!ok()?.props.disabled, true, "rien à enregistrer");
  await seven.tap("Retirer l'effort ressenti");
  assert.equal(!!ok()?.props.disabled, false);
});

/* ================= Une durée longue se lit en minutes ================= */

test("une série chronométrée se lit comme chez l'élève : « 15 min 31 », jamais « 931 s »", () => {
  const say = (/** @type {any} */ s) => setText(s).replace(/[\u00a0\u202f]/g, " ");
  assert.deepEqual([say({ sec: 931 }), say({ sec: 45 }), say({ sec: 60 }), say({ reps: 8, sec: 1000 })], ["15 min 31", "45 s", "1 min", "8 répétitions · 16 min 40"]);
});

test("régler une marche : la durée se lit en minutes et avance d'une minute ; un gainage, de 5 s", async () => {
  const s = await sheet(TUESDAY, "gerard", T(TUE, 11)), row = (/** @type {string} */ name) => s.rows().find(x => x.startsWith(`${name} :`)) || "";
  await s.v.tap("Ajuster Marche rapide");
  assert.match(row("Marche rapide"), /Durée · 15 min /);
  await s.v.tap("Marche rapide : durée en secondes : plus");
  assert.match(row("Marche rapide"), /1 × 16 min .*Durée · 16 min /);
  await s.v.tap("Fermer Marche rapide");
  const hold = E.notedLines(TUESDAY, "gerard", TUE, T(TUE, 11)).lines.find(l => l.sets[0].sec && l.sets[0].sec < 60);
  assert.ok(hold);
  await s.v.tap(`Ajuster ${hold.name}`);
  assert.doesNotMatch(row(hold.name), /Durée ·/);
  await s.v.tap(`${hold.name} : durée en secondes : plus`);
  assert.match(row(hold.name), new RegExp(`× ${Number(hold.sets[0].sec) + 5} s`));
});

test("tendances : une marche se lit en minutes partout (courbe, axe, écart, record), un équilibre en secondes", async () => {
  const see = (/** @type {any} */ View, /** @type {World} */ w, /** @type {string} */ id) => rendu(() => html`<${Screen}><${MemoryNav} start=${`/coach/eleve/${id}`}><${View} w=${w} client=${C(w, id)} now=${T(TUE, 8)} /><//><//>`);
  const v = see(TrendsSection, TUESDAY, "sophie"), axis = () => v.nodes(n => n.type === "text" && n.props["text-anchor"] === "end").map(n => n.text.replace(/[\s\u00a0\u202f]+/g, " ").trim());
  assert.match(v.text(), /Marche rapide −42 s depuis le 30 sept\./);
  assert.match(v.text(), /16 déc\. 15 min 31/);
  assert.deepEqual(axis().slice(0, 2), ["15 min", "20 min"]);
  assert.doesNotMatch(v.text(), /\d{3} s\b/, "jamais « 931 s », ni « 1 000 s »");
  await v.act(() => v.nodes(n => n.type === "select")[0].props.onChange({ currentTarget: { value: "1" }, target: { value: "1" } }));
  assert.match(v.text(), /Équilibre sur une jambe/);
  assert.ok(axis().slice(0, 2).every(x => /^[\d,]+ s$/.test(x)), axis().join(" | "));
  // Un écart de plus d'une minute, et un record tenu : pareil.
  const day = (/** @type {number} */ sec, /** @type {string} */ date) => ({ date, sessions: [{ id: `l-${date}`, sessionId: "x", status: "faite", startedAt: T(date, 9), endedAt: T(date, 10), sets: [{ itemId: "i", exerciseId: "marche-rapide", set: 1, sec, at: T(date, 9, 30) }] }] });
  const w = /** @type {any} */ ({ ...TUESDAY, days: { ...TUESDAY.days, sophie: { "2026-12-01": day(900, "2026-12-01"), "2026-12-08": day(1000, "2026-12-08"), "2026-12-15": day(1200, "2026-12-15") } } });
  assert.match(see(TrendsSection, w, "sophie").text(), /\+5 min depuis le 1/);
  assert.match(see(MiniTrends, w, "sophie").text(), /20 min .*\+5 min sur la période/);
});

/* ================= VC-08 : un seuil de douleur changé ne vaut que pour la suite ================= */

/** Julie garde sa forme pour elle, et note sa gêne au genou ce matin. @param {number} score */
const knee = score => E.saveReadiness(E.setConsent(TUESDAY, { clientId: "julie", scope: "forme", value: false }, T(TUE, 8, 1)), { clientId: "julie", sleep: 2, energy: 2, pain: { zone: "genou", score } }, T(TUE, 8, 5));
/** Une vue du coach sur le monde du moment, à cet instant. @param {any} View @param {World} w0 @param {number} [now] */
async function coach(View, w0, now = T(TUE, 9)) {
  await store.init(/** @type {any} */ ({ ...w0, ns: "test" })).catch(() => {});
  const v = rendu(() => { const w = store.get(); return html`<${Screen}><${MemoryNav} start="/coach/eleve/julie"><${View} w=${w} world=${w} client=${C(w, "julie")} now=${now} /><//><//>`; });
  /** @param {string|RegExp} label */
  const tap = async label => { const real = Date.now; Date.now = () => now; try { await v.tap(label); } finally { Date.now = real; } };
  return { v, tap };
}

test("règles pour Julie : le seuil baissé dit qu'il vaut pour la suite et que Julie le lit ; « Annuler » rend tout", async () => {
  const s = await coach(ClientRulesCard, knee(2)), was = store.get(), less = "Seuil de douleur pour Julie, sur 10 : moins";
  assert.match(s.v.text(), /À partir de 4\/10, .* « Aujourd'hui » te prévient\. Un seuil changé ne vaut que pour la suite\./);
  await s.tap(less);
  assert.match(s.v.text(), /Seuil de douleur de Julie : 3\/10\. Julie le lit dans vos messages\./);
  const one = store.get();
  await s.tap(less);
  assert.equal(E.rulesOf(store.get(), "julie").painThreshold, 2);
  assert.match(s.v.text(), /Seuil de douleur de Julie : 2\/10\. Julie le lit dans vos messages\./);
  assert.match(String(store.get().messages.slice(-1)[0].text), /à partir de 2\/10 \(avant : 4\/10\)/);
  assert.equal(store.get().messages.length, one.messages.length, "deux touches, un mot");
  const undo = s.v.nodes(n => n.type === "button" && n.text.trim() === "Annuler");
  await s.v.act(() => undo[undo.length - 1].props.onClick({}));
  assert.deepEqual([E.rulesOf(store.get(), "julie").painThreshold, JSON.stringify(store.get().messages), JSON.stringify(store.get().days)], [3, JSON.stringify(one.messages), JSON.stringify(one.days)]);
  // « Mes règles » : revenu au départ, le mot s'en va du fil ; le toast ne dit plus que Julie y lit quelque chose.
  await s.tap("Mes règles");
  assert.match(s.v.text(), /Julie suit de nouveau tes règles\. Seuil de douleur : 4\/10\.(?! Julie le lit)/);
  assert.equal(JSON.stringify([store.get().days, store.get().messages]), JSON.stringify([was.days, was.messages]), "les journées et le fil sont ceux du départ");
  // Le lendemain, c'est un nouveau réglage : le seuil revient à celui du coach, et c'est dit.
  const next = await coach(ClientRulesCard, E.updateClient(knee(2), { clientId: "julie", patch: { rules: { painThreshold: 2 } } }, T(TUE, 8, 30)), T(TUE, 9) + 86400000);
  await next.tap("Mes règles");
  assert.match(next.v.text(), /Julie suit de nouveau tes règles\. Seuil de douleur : 4\/10\. Julie le lit dans vos messages\./);
  assert.match(String(store.get().messages.slice(-1)[0].text), /à partir de 4\/10 \(avant : 2\/10\)/);
  await next.v.act(() => next.v.nodes(n => n.type === "button" && n.text.trim() === "Mon accord")[0].props.onClick({}));
  assert.doesNotMatch(next.v.text(), /Julie le lit/, "le mot d'avant ne se redit pas pour une autre règle");
  // Seule la montée des charges change : pas un mot sur le seuil.
  const auto = await coach(ClientRulesCard, knee(2));
  await auto.v.act(() => auto.v.nodes(n => n.type === "button" && n.text.trim() === "Mon accord")[0].props.onClick({}));
  assert.doesNotMatch(auto.v.text(), /Julie le lit/);
  await auto.tap("Mes règles");
  assert.doesNotMatch(auto.v.text(), /suit de nouveau tes règles\. Seuil/);
});

test("règles pour Julie : suivi terminé ou app sur un autre téléphone, on ne promet pas qu'elle le lira", async () => {
  const less = "Seuil de douleur pour Julie, sur 10 : moins", done = await coach(ClientRulesCard, E.setClientStatus(TUESDAY, { clientId: "julie", status: "termine" }, T(TUE, 8, 30)));
  await done.tap(less);
  assert.match(done.v.text(), /Seuil de douleur de Julie : 3\/10\. /);
  assert.doesNotMatch(done.v.text(), /vos messages/);
  const away = /** @type {any} */ ({ ...TUESDAY, clients: TUESDAY.clients.map(c => (c.id === "julie" ? { ...c, invite: { .../** @type {any} */ (c.invite), away: true } } : c)) }), far = await coach(ClientRulesCard, away);
  await far.tap(less);
  assert.match(far.v.text(), /Seuil de douleur de Julie : 3\/10\. En démo, rien ne part vers le téléphone de Julie : préviens Julie toi-même\./);
  const every = await coach(RulesCard, away);
  assert.match(every.v.text(), /À partir de 4\/10 : séance prudente, et une alerte pour toi\./);
  await every.tap("En savoir plus : Seuil de douleur");
  assert.match(every.v.text(), /Tu reçois une carte Sécurité\. Un seuil changé ne vaut que pour la suite\./);
  assert.doesNotMatch(every.v.text(), /dans (ses|leurs|vos) messages/, "rien de promis avant de savoir à qui");
  await every.tap("Seuil de douleur, sur 10 : moins");
  // Le compte annoncé est celui des fils où le mot arrive vraiment, chez un élève dont l'app est ici.
  const got = store.get().messages.filter(m => typeof m.seuil === "number").map(m => m.clientId), here = got.filter(id => id !== "julie");
  assert.ok(here.length > 5 && got.includes("julie"));
  assert.match(every.v.text(), new RegExp(`Seuil de douleur : 3/10\\. ${here.length} élèves le lisent dans leurs messages\\. En démo, rien ne part vers le téléphone de Julie : préviens Julie toi-même\\.`));
  await every.tap("Seuil de douleur, sur 10 : plus");
  assert.match(every.v.text(), /Seuil de douleur : 4\/10\.(?! (\d+ élèves|En démo))/, "revenu au départ : plus rien dans les fils, plus rien n'est annoncé");
  // Un seul élève : son prénom ; son app ailleurs : rien n'est promis.
  const alone = (/** @type {World} */ w) => ({ ...w, clients: w.clients.filter(c => c.id === "julie") }), one = await coach(RulesCard, alone(TUESDAY));
  await one.tap("Seuil de douleur, sur 10 : moins");
  assert.match(one.v.text(), /Seuil de douleur : 3\/10\. Julie le lit dans vos messages\./);
  const gone = await coach(RulesCard, alone(away));
  await gone.tap("Seuil de douleur, sur 10 : moins");
  assert.match(gone.v.text(), /Seuil de douleur : 3\/10\. En démo, rien ne part vers le téléphone de Julie/);
  assert.doesNotMatch(gone.v.text(), /fil\./);
  // Son seuil à elle, ou un suivi terminé : le réglage général ne la concerne pas.
  for (const w of [E.updateClient(away, { clientId: "julie", patch: { rules: { painThreshold: 6 } } }, T(TUE, 8, 10)), E.setClientStatus(away, { clientId: "julie", status: "termine" }, T(TUE, 8, 10))]) {
    const x = await coach(RulesCard, w);
    await x.tap("Seuil de douleur, sur 10 : moins");
    assert.match(x.v.text(), /Seuil de douleur : 3\/10\./);
    assert.doesNotMatch(x.v.text(), /En démo, rien ne part/);
  }
  const near = await coach(RulesCard, TUESDAY);
  await near.tap("Seuil de douleur, sur 10 : moins");
  assert.doesNotMatch(near.v.text(), /En démo, rien ne part/);
});

test("dossier : baissé, rien d'ancien n'apparaît ; relevé, la douleur transmise reste, et le coach sait pourquoi elle est là", async () => {
  const rule = (/** @type {World} */ w, /** @type {number} */ n) => E.updateClient(w, { clientId: "julie", patch: { rules: { painThreshold: n } } }, T(TUE, 8, 30));
  const pains = async (/** @type {World} */ w) => { const { v } = await coach(HealthSection, w), t = v.text(); return { text: t.slice(t.indexOf("Douleurs des 3 dernières semaines")), tones: v.nodes(n => n.type === "span" && /^tile (danger|warn)$/.test(String(n.props.class))).map(n => String(n.props.class).slice(5)) }; };
  const low = await pains(rule(knee(2), 2));
  assert.match(low.text, /tu ne reçois que ses douleurs à partir du seuil fixé pour Julie \(2\/10\), pour sa sécurité\./);
  assert.doesNotMatch(low.text, /Genou|Épaule|seuil d'avant/);
  const up = await pains(rule(knee(5), 7));
  assert.match(up.text, /\(7\/10\), pour sa sécurité\. Les plus légères datent du seuil d'avant\. .*Genou mar\. 22 déc\. 5\/10/);
  assert.deepEqual(up.tones, ["danger"], "elle garde sa couleur");
  assert.doesNotMatch((await pains(knee(5))).text, /seuil d'avant/);
  // Elle dure depuis hier : la ligne « en cours » garde sa couleur aussi.
  const since = E.saveReadiness(E.setConsent(START, { clientId: "julie", scope: "forme", value: false }, T("2026-12-21", 9, 35)), { clientId: "julie", sleep: 2, energy: 2, pain: { zone: "genou", score: 5 } }, T("2026-12-21", 9, 40));
  const two = await pains(rule(E.saveReadiness(E.syncWorld(since, T(TUE, 8)), { clientId: "julie", sleep: 2, energy: 2, pains: [{ zone: "genou", score: 5 }] }, T(TUE, 8, 5)), 7));
  assert.deepEqual(two.tones, ["danger", "danger", "danger"]);
  // Forme partagée : le coach lit tout, la couleur suit le seuil de chaque douleur.
  const both = E.saveReadiness(TUESDAY, { clientId: "julie", sleep: 2, energy: 2, pains: [{ zone: "genou", score: 5 }, { zone: "mollet", score: 2 }] }, T(TUE, 8, 5));
  assert.deepEqual((await pains(rule(both, 2))).tones.slice(0, 2), ["danger", "warn"]);
});

/* ================= VC-07 (b) : revenir au programme d'avant ================= */

/** La section « Programme », avec le monde du moment. @param {World} w0 @param {string} id @param {number} now */
async function section(w0, id, now) {
  await store.init(/** @type {any} */ ({ ...w0, ns: "test" })).catch(() => {});
  const v = rendu(() => html`<${Screen}><${MemoryNav} start=${`/coach/eleve/${id}`}><${ProgramSection} w=${store.get()} client=${C(store.get(), id)} base="/coach" now=${now} /><//><//>`);
  /** À cet instant. @param {string|RegExp} label */
  const tap = async label => { const real = Date.now; Date.now = () => now; try { await v.tap(label); } finally { Date.now = real; } };
  const backs = () => v.nodes(n => n.type === "button").map(n => n.text.replace(/[\s\u00a0]+/g, " ").trim()).filter(x => /^Revenir à/.test(x));
  return { v, tap, backs };
}

test("assigné par erreur : la fiche propose de revenir au programme d'avant, à sa semaine ; confirmé, dit à l'élève, et annulable", async () => {
  const now = T(TUE, 11), w = E.syncWorld(E.assignProgram(START, { templateId: "prg_coach_hautbas", clientIds: ["julie"] }, T("2026-12-21", 10)), now);
  const s = await section(w, "julie", now);
  assert.deepEqual(s.backs(), ["Revenir à « Full body débutant » (semaine 6)"]);
  assert.match(s.v.text(), /Haut \/ Bas 4 jours/);
  await s.tap(/^Revenir à/);
  assert.match(s.v.text(), /Revenir à « Full body débutant » \?/);
  assert.match(s.v.text(), /Il reprend à la semaine 6 sur 10, avec ses réglages\. « Haut \/ Bas 4 jours » s'en va : aucune séance n'a été commencée avec\. Julie le lira dans vos messages\./);
  assert.equal(E.programFor(store.get(), "julie")?.name, "Haut / Bas 4 jours", "rien avant la confirmation");
  await s.tap("Garder l'actuel");
  assert.equal(E.programFor(store.get(), "julie")?.name, "Haut / Bas 4 jours");
  await s.tap(/^Revenir à/);
  const before = JSON.stringify(E.clientOf(store.get(), "julie"));
  await s.tap("Y revenir");
  assert.equal(E.programFor(store.get(), "julie")?.id, "prg_julie");
  assert.match(s.v.text(), /« Full body débutant » est de retour pour Julie, semaine 6 sur 10\./);
  assert.match(s.v.text(), /Semaine 6 sur 10/);
  assert.deepEqual(s.backs(), [], "le programme de l'erreur ne se propose pas à son tour");
  await s.tap("Annuler");
  assert.equal(JSON.stringify(E.clientOf(store.get(), "julie")), before);
  assert.deepEqual(s.backs(), ["Revenir à « Full body débutant » (semaine 6)"]);
  // Un jour ordinaire : rien de plus à l'écran.
  assert.deepEqual((await section(TUESDAY, "julie", now)).backs(), []);
});

test("« Revenir à … » : ce qui est dit suit ce qui se passera vraiment", () => {
  /** @type {any} */
  const x = { programId: "p", name: "Sèche", leftOn: TUE, week: 3, weeks: 8, over: false, replaces: { name: "Haut / Bas", kept: true }, next: null };
  const say = (/** @type {any} */ o, w = TUESDAY, id = "julie") => backSaid(w, C(w, id), { ...x, ...o }).replace(/[\u00a0\u202f]/g, " "), name = (/** @type {any} */ o) => backLabel({ ...x, ...o }).replace(/\u00a0/g, " ");
  assert.equal(say({}), "Il reprend à la semaine 3 sur 8, avec ses réglages. « Haut / Bas » s'arrête là, son historique reste intact. Julie le lira dans vos messages.");
  assert.match(say({ week: null, weeks: null, replaces: null }), /^Il reprend là où il en était, avec ses réglages\. Julie/);
  assert.match(say({ over: true, week: 8 }), /^Ses 8 semaines étaient faites : il revient tel quel, avec ses réglages\./);
  assert.match(say({ next: { name: "Force", startsOn: "2027-01-23" } }), /Ensuite : « Force », dès le samedi 23 janv\. Julie/);
  assert.match(say({ next: { name: "Force", startsOn: "" } }), /Ensuite : « Force », après la reprise du suivi\./);
  assert.deepEqual([name({}), name({ week: null }), name({ over: true })], ["Revenir à « Sèche » (semaine 3)", "Revenir à « Sèche »", "Revenir à « Sèche » (terminé)"]);
  // Élève dont l'app vit sur un autre téléphone : rien ne lui arrive d'ici, on ne le promet pas.
  const far = /** @type {any} */ ({ ...TUESDAY, clients: TUESDAY.clients.map(c => (c.id === "julie" ? { ...c, invite: { ...c.invite, sentAt: 1, joinedAt: 1 } } : c)) });
  assert.equal(/vos messages/.test(say({}, far)), !E.studentAway(far, C(far, "julie")));
});

test("dossier exporté : les jours d'une assignation par erreur ne sont pas un programme de plus", () => {
  const lines = (/** @type {World} */ w, /** @type {number} */ now) => clientDossier(w, "julie", now).split("\n").filter(x => /^(En cours|Avant) :/.test(x));
  const was = lines(START, T("2026-12-21", 9, 45)), wrong = E.assignProgram(START, { templateId: "prg_coach_hautbas", clientIds: ["julie"] }, T("2026-12-21", 10));
  assert.equal(was[0], "En cours : Full body débutant");
  const back = E.backToProgram(E.syncWorld(wrong, T(WED, 8)), { clientId: "julie", programId: "prg_julie" }, T(WED, 9));
  assert.ok((C(back, "julie").pastPrograms || []).some(e => e.idle));
  assert.deepEqual(lines(back, T(WED, 10)), was);
  // Adapté puis remplacé le jour même : gardé pour y revenir, mais il n'a pas eu un seul jour.
  const mine = E.updateProgram(wrong, { program: { .../** @type {any} */ (E.programFor(wrong, "julie")), name: "Haut / Bas de Julie" } }, T("2026-12-21", 11));
  const twice = E.assignProgram(mine, { templateId: "tpl-seche-expert", clientIds: ["julie"] }, T("2026-12-21", 12));
  assert.ok((C(twice, "julie").pastPrograms || []).some(e => e.to < e.from));
  assert.doesNotMatch(lines(twice, T("2026-12-21", 13)).join(" "), /Haut \/ Bas de Julie/);
});
