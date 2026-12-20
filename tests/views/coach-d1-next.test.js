// Cycle suivant dans la fiche élève (K7) : la carte « Ensuite : … » remplace l'alerte de fin de programme et le bouton
// « Nouveau cycle », qui reviennent d'eux-mêmes si le cycle prévu est annulé. Même règle que la file « À traiter ».
// Node:test, sans navigateur.
import { test } from "node:test";
import assert from "node:assert/strict";
import { tsAt, addDays, fmtShort } from "../../src/lib/dates.js";
import { simulate } from "../../src/demo/simulate.js";
import * as E from "../../src/engine/index.js";
import { cycleEnding, progressText, withProgress } from "../../src/views/coach/queue-logic.js";
import { programEnd } from "../../src/views/coach/client-program.js";
import { nextCycleOf } from "../../src/views/coach/programs-bits.js";

const TZ = "Europe/Paris";
const NOW = tsAt("2026-12-20", 18, 0, TZ);
const WORLD = simulate({ now: NOW });
/** @param {any} w @param {number} [now] */
const inProgress = (w, now = NOW) => w.clients.map((/** @type {any} */ c) => ({ c, pp: E.programProgress(w, c.id, now) })).filter((/** @type {any} */ x) => !!x.pp && !x.pp.over);
/** Élève dont le programme finit dans 7 jours ou moins (Émilie dans la démo) ; un autre dont la fin est plus loin. */
const soon = inProgress(WORLD).find(x => x.pp.daysLeft <= 7)?.c;
const far = inProgress(WORLD).find(x => x.pp.daysLeft > 7)?.c;
/** Ce que montre la fiche. @param {any} w @param {string} id @param {number} [now] */
const view = (w, id, now = NOW) => programEnd(w, /** @type {any} */ (E.clientOf(w, id)), now);
/** Prévoir un cycle comme l'écran Assigner (« à la fin de son programme actuel », ou à une date). @param {any} w @param {string} id */
const plan = (w, id, start = "apres_actuel", now = NOW) => E.assignProgram(w, { templateId: "tpl-haut-bas", clientIds: [id], start }, now);
/** La file signale-t-elle la fin du programme de cet élève ? @param {any} w @param {string} id */
const endCard = (w, id, now = NOW) => E.queue(w, now).some(k => k.clientId === id && /** @type {any} */ (k.ref)?.kind === "fin_programme");

test("fin dans 7 jours ou moins, rien de prévu : « Nouveau cycle » et barre en alerte ; plus loin, rien", () => {
  assert.ok(soon && far, "la démo a un élève en fin de programme et un autre en cours");
  const v = view(WORLD, soon.id);
  assert.deepEqual([v.newCycle, v.tone, v.card], [true, "warn", false]);
  assert.ok(endCard(WORLD, soon.id), "la file le signale aussi");
  const f = view(WORLD, far.id);
  assert.deepEqual([f.newCycle, f.tone, f.card], [false, "accent", false]);
});

test("cycle prévu après le programme actuel : carte présente, pas de « Nouveau cycle », pas d'alerte", () => {
  const n = plan(WORLD, soon.id);
  const c = /** @type {any} */ (E.clientOf(n, soon.id));
  assert.ok(c.nextProgram, "cycle en attente");
  assert.equal(c.programId, /** @type {any} */ (E.clientOf(WORLD, soon.id)).programId, "l'élève garde son programme jusqu'au bout");
  const v = view(n, soon.id);
  assert.equal(v.card, true, "carte « Ensuite : … »");
  assert.ok(nextCycleOf(n, soon.id));
  assert.equal(v.newCycle, false, "pas de bouton « Nouveau cycle »");
  assert.equal(v.tone, "accent", "pas de ton « warn » (ni classe `end`)");
  assert.equal(/** @type {any} */ (v.prog).next?.startsOn, addDays(/** @type {any} */ (v.prog).endsOn, 1), "commence le lendemain de la fin");
  assert.equal(endCard(n, soon.id), false, "même règle que la file : plus de « fin de programme »");
});

test("programme fini et cycle suivant plus tard : la carte suffit, pas de bouton", () => {
  const later = tsAt("2026-12-29", 18, 0, TZ);
  const pp = /** @type {any} */ (E.programProgress(WORLD, soon.id, later));
  assert.equal(pp.over, true, "le programme est fini");
  assert.deepEqual([view(WORLD, soon.id, later).newCycle, view(WORLD, soon.id, later).tone], [true, "warn"], "fini, rien de prévu : bouton");
  const n = plan(WORLD, soon.id, "2027-01-04", later);
  assert.ok(/** @type {any} */ (E.clientOf(n, soon.id)).nextProgram, "cycle prévu le 4 janvier");
  const v = view(n, soon.id, later);
  assert.deepEqual([v.card, v.newCycle, v.tone], [true, false, "accent"]);
});

test("« Annuler » le cycle prévu : « Nouveau cycle » revient de lui-même si la fin est à 7 jours ou moins", () => {
  const n = plan(WORLD, soon.id);
  assert.equal(view(n, soon.id).newCycle, false);
  const back = E.cancelNextProgram(n, { clientId: soon.id }, NOW);
  assert.equal(/** @type {any} */ (E.clientOf(back, soon.id)).nextProgram, undefined);
  assert.equal(nextCycleOf(back, soon.id), null, "la carte disparaît");
  const v = view(back, soon.id);
  assert.deepEqual([v.newCycle, v.tone, v.card], [true, "warn", false], "le bouton et l'alerte reviennent");
  assert.ok(endCard(back, soon.id), "la file le signale de nouveau");
  // Fin plus loin : la carte part, et toujours pas de bouton.
  const m = plan(WORLD, far.id);
  assert.equal(view(m, far.id).card, true);
  const m2 = E.cancelNextProgram(m, { clientId: far.id }, NOW);
  assert.deepEqual([view(m2, far.id).card, view(m2, far.id).newCycle], [false, false]);
});

test("« Démarrer maintenant » : le nouveau cycle commence, ni carte ni bouton", () => {
  const n = E.startNextProgramNow(plan(WORLD, soon.id), { clientId: soon.id }, NOW);
  const c = /** @type {any} */ (E.clientOf(n, soon.id));
  assert.equal(c.nextProgram, undefined);
  const v = view(n, soon.id);
  assert.deepEqual([v.card, v.newCycle, v.tone], [false, false, "accent"]);
  assert.equal(/** @type {any} */ (v.prog).week, 1, "semaine 1 du nouveau cycle");
});

test("cycleEnding : 7 jours ou moins, ou fini ; jamais avec un cycle prévu", () => {
  const nx = { nextProgram: { programId: "p", startsOn: "2027-01-04" } };
  assert.equal(cycleEnding({ over: false, daysLeft: 8 }, {}), false);
  assert.equal(cycleEnding({ over: false, daysLeft: 7 }, {}), true);
  assert.equal(cycleEnding({ over: false, daysLeft: 0 }, null), true);
  assert.equal(cycleEnding({ over: true, daysLeft: -3 }, {}), true);
  assert.equal(cycleEnding({ over: false, daysLeft: 2 }, nx), false);
  assert.equal(cycleEnding({ over: true, daysLeft: -3 }, nx), false);
  assert.equal(cycleEnding({ over: false, daysLeft: NaN }, {}), false);
  assert.equal(cycleEnding(null, {}), false);
});

test("avancement : la dernière semaine dit la suite prévue ; sans cycle prévu, inchangé", () => {
  const nx = { programId: "p2", name: "Haut / Bas", startsOn: "2026-12-28" };
  const last = { week: 8, weeks: 8, daysLeft: 3, over: false };
  assert.equal(progressText(last, "2026-12-24"), "Semaine 8 sur 8 : dernière semaine");
  assert.equal(progressText({ ...last, next: nx }, "2026-12-24"), "Semaine 8 sur 8 : ensuite «\u00a0Haut / Bas\u00a0» dès le lun.\u00a028\u00a0déc.");
  assert.equal(progressText({ ...last, next: nx }, "2026-12-24", false), "Semaine 8 sur 8 : dernière semaine", "onglet Programme : la carte le dit juste dessous");
  assert.equal(progressText({ week: 8, weeks: 8, daysLeft: 0, over: false, next: nx }, "2026-12-27"), "Programme : dernier jour aujourd'hui, ensuite «\u00a0Haut / Bas\u00a0» dès demain");
  assert.equal(progressText({ week: 8, weeks: 8, daysLeft: 0, over: true, endsOn: "2026-12-26", next: { ...nx, startsOn: "2027-01-04" } }, "2026-12-29"),
    "Programme terminé depuis 3 jours : ensuite «\u00a0Haut / Bas\u00a0» dès le lun.\u00a04\u00a0janv.");
  assert.equal(progressText({ week: 6, weeks: 8, daysLeft: 15, over: false, next: nx }, "2026-12-13"), "Semaine 6 sur 8", "en cours de programme : rien de plus");
  // Nom trop long pour tenir avec la date sur une ligne d'iPhone ; date illisible : la ligne d'avant.
  assert.equal(progressText({ ...last, next: { ...nx, name: "Perte de poids : circuits et cardio" } }, "2026-12-24"), "Semaine 8 sur 8 : ensuite un nouveau cycle dès le lun.\u00a028\u00a0déc.");
  assert.equal(progressText({ ...last, next: { ...nx, startsOn: "bientôt" } }, "2026-12-24"), "Semaine 8 sur 8 : dernière semaine");
});

test("démo : la ligne d'avancement de l'élève dont le cycle suivant est prévu (en-tête de la fiche, file)", () => {
  const today = E.todayOf(/** @type {any} */ (E.clientOf(WORLD, soon.id)), NOW);
  const before = /** @type {any} */ (E.programProgress(WORLD, soon.id, NOW));
  assert.equal(progressText(before, today), `Semaine ${before.weeks} sur ${before.weeks} : dernière semaine`);
  const n = plan(WORLD, soon.id);
  const pp = /** @type {any} */ (E.programProgress(n, soon.id, NOW));
  const txt = progressText(pp, today);
  assert.equal(txt, `Semaine ${pp.weeks} sur ${pp.weeks} : ensuite «\u00a0Haut / Bas\u00a0» dès le ${fmtShort(pp.next.startsOn).replace(/ /g, "\u00a0")}`);
  assert.doesNotMatch(txt, /\bNaN\b|undefined|\bnull\b/);
  assert.ok(withProgress("Semaine 8 · 3 séances sur 3", txt).startsWith(`${txt} · 3 séances`), "en tête du détail, sans « Semaine 8 » en double");
});
