// @ts-check
// Taille et année de naissance tapées comme on les dit ; rien n'est deviné.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readHeight, readYear } from "../../src/domain/body.js";

test("taille : en centimètres, en mètres, avec ou sans l'unité ; le reste n'est pas lu", () => {
  for (const [t, cm] of /** @type {[string, number][]} */ ([["168", 168], ["168 cm", 168], ["168cm", 168], ["1,68", 168], ["1.68", 168], ["1,68 m", 168], ["1m68", 168], ["1 m 68", 168], ["1 mètre 68", 168], ["1,7", 170], ["2m", 200], ["2,05", 205], ["168,4", 168], ["168,6", 169], ["\u00a0172\u202fcm ", 172], ["100", 100], ["250", 250]])) assert.equal(readHeight(t), cm, t);
  for (const t of ["", "16", "68", "1", "1,", "99", "251", "300", "5,8", "grande", "168 kg", "1,685", "-168", "168-170", null, undefined, {}]) assert.equal(readHeight(t), null, String(t));
});

test("année de naissance : quatre chiffres, une date entière ou un âge dit ; deux chiffres seuls sont ambigus, donc redemandés", () => {
  const D = "2026-12-21";
  for (const [t, y] of /** @type {[string, number][]} */ ([["1992", 1992], [" 1992 ", 1992], ["12/05/1992", 1992], ["12 mai 1992", 1992], ["34 ans", 1992], ["2004", 2004], ["1920", 1920], ["2015", 2015]])) assert.equal(readYear(t, D), y, t);
  for (const t of ["", "92", "34", "1919", "2016", "19922", "1992 ou 1993", "9 ans", "abc", null]) assert.equal(readYear(t, D), null, String(t));
  assert.equal(readYear("34 ans", ""), null, "sans le jour, un âge ne donne pas d'année");
});
