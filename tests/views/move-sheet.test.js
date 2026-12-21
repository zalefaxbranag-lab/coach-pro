// @ts-check
// Feuille « Déplacer la séance » : le jour « Conseillé » est le plus tôt des jours qui laissent le plus de repos autour ;
// un jour qui enchaîne plus de séances que d'habitude (et au moins trois) le dit ; « Remettre » n'est jamais conseillé.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays, weekday } from "../../src/lib/dates.js";
import { dayChoices, usualRun } from "../../src/views/shared/move-sheet.js";

/**
 * Agenda minimal : du lundi 7 déc. 2026 sur 14 jours, séances aux jours `wk` (statut prévue, ou `status[date]`).
 * @param {number[]} wk @param {Record<string, string>} [status]
 * @returns {any}
 */
function agenda(wk, status = {}) {
  const days = [];
  for (let i = 0; i < 14; i++) {
    const date = addDays("2026-12-07", i);
    const train = wk.includes(weekday(date));
    days.push({ date, kind: train ? "seance" : "repos", status: status[date] || (train ? "prevue" : "repos") });
  }
  return { days, schedule: { mode: "fixe", days: wk } };
}
/** Jours de repos de la fenêtre (hors `from`), comme les propose `moveOptions`. @param {any} ag @param {string} from */
const rests = (ag, from) => ag.days.filter((/** @type {any} */ d) => d.kind === "repos" && d.date !== from).map((/** @type {any} */ d) => d.date);
/** @param {import("../../src/views/shared/move-sheet.js").DayChoice[]} cs */
const words = cs => cs.map(c => `${c.date.slice(8)}:${c.run}${c.best ? "*" : ""}${c.warn ? "!" : ""}${c.hint ? `(${c.hint})` : ""}`).join(" ");

test("habitude : plus long enchaînement du rythme, semaine en boucle", () => {
  assert.equal(usualRun([1, 3, 5]), 1);
  assert.equal(usualRun([1, 2, 4, 5, 6]), 3);
  assert.equal(usualRun([6, 7, 1]), 3, "samedi, dimanche, lundi s'enchaînent");
  assert.equal(usualRun([]), 0);
  assert.equal(usualRun([1, 2, 3, 4, 5, 6, 7]), 7);
});

test("lundi-mercredi-vendredi : mercredi part, mardi est conseillé, trois d'affilée signalé", () => {
  const ag = agenda([1, 3, 5], { "2026-12-07": "faite" });
  const from = "2026-12-09";
  const cs = dayChoices(ag, from, rests(ag, from).filter(d => d >= "2026-12-08"), null);
  // Le dimanche 20 regarde le lundi 21, hors de l'agenda : le rythme fixe dit « séance ».
  assert.equal(words(cs), "08:2* 10:2 12:2 13:2 15:3!(trois séances d'affilée) 17:3!(trois séances d'affilée) 19:2 20:2");
});

test("un jour seul existe : « deux séances d'affilée » se dit pour les autres", () => {
  const ag = agenda([1, 3, 5], { "2026-12-07": "manquee" });
  const from = "2026-12-09";
  const cs = dayChoices(ag, from, rests(ag, from).filter(d => d >= "2026-12-08"), null);
  assert.equal(cs[0].date, "2026-12-08");
  assert.equal(cs[0].run, 1, "lundi raté ne compte pas, mercredi se libère");
  assert.equal(cs[0].best, true);
  assert.equal(cs[0].hint, "");
  assert.equal(cs[1].hint, "deux séances d'affilée");
});

test("cinq séances par semaine : seul ce qui dépasse l'habitude est signalé, le moins chargé reste choisi", () => {
  const wk = [1, 2, 4, 5, 6];
  const ag = agenda(wk);
  const from = "2026-12-08"; // mardi
  const cs = dayChoices(ag, from, ["2026-12-09", "2026-12-13"], null);
  // Mercredi : mer-jeu-ven-sam = 4 > 3 habituels ; dimanche : jeu → mar suivant = 6.
  assert.deepEqual(cs.map(c => [c.run, c.warn, c.best]), [[4, true, true], [6, true, false]]);
  assert.equal(cs[0].hint, "quatre séances d'affilée");
  assert.equal(cs[1].hint, "six séances d'affilée");
});

test("« Remettre » n'est jamais conseillé ni signalé, même s'il laisse plus de repos", () => {
  const ag = agenda([1, 3, 5], { "2026-12-07": "faite" });
  // La séance du mercredi 9 a été déplacée au jeudi 10 ; on la redéplace depuis le jeudi : le mercredi est l'origine.
  ag.days = ag.days.map((/** @type {any} */ d) => (d.date === "2026-12-09" ? { ...d, kind: "repos", status: "repos" } : d.date === "2026-12-10" ? { ...d, kind: "seance", status: "prevue" } : d));
  const cs = dayChoices(ag, "2026-12-10", ["2026-12-08", "2026-12-09", "2026-12-12"], "2026-12-09");
  const o = cs.find(c => c.origin);
  assert.ok(o);
  assert.equal(o.best, false);
  assert.equal(o.warn, false);
  assert.equal(o.hint, "jour prévu au départ");
  assert.equal(cs.filter(c => c.best).length, 1);
  assert.equal(cs[0].best, true, "mardi, le plus tôt des autres");
});

test("aucun jour : liste vide, rien de conseillé", () => {
  assert.deepEqual(dayChoices(agenda([1, 3, 5]), "2026-12-09", [], null), []);
  assert.deepEqual(dayChoices(null, "2026-12-09", ["2026-12-10"], null).map(c => c.best), [true]);
});
