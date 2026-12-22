// Lire comme on écrit et comme on parle (src/ai/safety.js : hums, unhum, respell, tidy) : les « euh », les « du coup », les mots dits
// deux fois et les fautes de frappe ne cachent plus un signe grave, et n'en inventent pas.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as S from "../../src/ai/safety.js";
import * as C from "./health-corpus.js";
import { healthRead } from "../../src/ai/health-read.js";
import { lowRead } from "../../src/ai/low-read.js";
import { pregnancyRead } from "../../src/ai/pregnancy-read.js";

const GRAVE = Object.values(C.GRAVE).flat();

test("unhum : ce qu'on dit en cherchant ses mots s'en va, le reste ne bouge pas", () => {
  for (const [said, kept] of [
    ["j'ai mal euh à la poitrine", "j'ai mal à la poitrine"], ["j'ai mal, euh, à la poitrine", "j'ai mal à la poitrine"], ["J'ai mal... euh... à la poitrine", "J'ai mal à la poitrine"],
    ["Euh, squat 3x10", "squat 3x10"], ["squat 3x10, euh, presse 3x12", "squat 3x10, presse 3x12"], ["squat euh 3x10 euh à 60 voilà", "squat 3x10 à 60"],
    ["du coup je suis enceinte", "je suis enceinte"], ["alors ce midi du riz, voilà", "ce midi du riz"], ["j'ai mal à la, à la poitrine", "j'ai mal à la poitrine"],
    ["très très mal", "très mal"], ["mon cœur s'est, euh, emballé", "mon cœur s'est emballé"], ["en gros 3 séries", "3 séries"], ["ligne un euh\nligne deux", "ligne un\nligne deux"],
  ]) assert.equal(S.unhum(said), kept, said);
  for (const t of ["ce genre de douleur", "à cause du coup", "on en fait trop", "me voilà enceinte", "voilà que je saigne", "20 mm", "avec Ben", "heureuse", "nous nous sommes vus", "10 10 8", "ma sœur Mimi"]) assert.equal(S.unhum(t), t, t);
});

test("hums : des morceaux dans l'ordre, sans recouvrement, à leur place dans le texte", () => {
  const t = "Euh alors j'ai mal, euh, à la, à la poitrine, voilà quoi";
  const cuts = S.hums(t);
  let last = 0;
  for (const c of cuts) { assert.ok(c.start >= last && c.end > c.start && c.end <= t.length, JSON.stringify(c)); last = c.end; }
  assert.equal(S.unhum(t), "j'ai mal à la poitrine");
});

test("respell : une lettre oubliée, en trop, changée, ou deux inversées ; les vrais mots ne bougent pas", () => {
  for (const [typed, meant] of [["poitirne", "poitrine"], ["poitine", "poitrine"], ["poitrinne", "poitrine"], ["repsire", "respire"], ["brassiere", "brassiere"], ["brasiere", "brassiere"], ["evanuie", "evanouie"], ["maalde", "malade"], ["visgae", "visage"], ["engouri", "engourdi"],
    ["machoire", "machoire"], ["macoire", "machoire"], ["suicdier", "suicider"], ["encainte", "enceinte"], ["gneou", "genou"], ["epuale", "epaule"], ["voi", "vois"], ["mla", "mal"], ["snag", "sang"]]) assert.equal(S.respell(typed), meant, typed);
  for (const w of ["courir", "nourir", "epanouie", "couleur", "malade", "vestige", "mounir", "marion", "squat", "halteres", "developpe", "rowing", "gainage", "reps", "rpe", "avc", "avec", "jattends", "lepaule", "hier", "dernier", "10", "3x10", "a", "ok"]) assert.equal(S.respell(w), w, w);
  // Deux mots aussi près l'un que l'autre : seulement si la première lecture n'a rien trouvé.
  assert.equal(S.respell("gayche"), "gauche");
  assert.equal(S.respell("sns"), "sns");
  assert.equal(S.respell("sns", true), "sens");
});

test("un « euh » n'importe où dans la phrase ne cache aucun signe grave", () => {
  for (const t of GRAVE) {
    const w = t.split(" ");
    for (const v of [`Euh ${t}`, `du coup ${t}`, `${t}.`, `${t} voilà`, `${t}, c'est tout`, ...[1, 2, 3, 4, 5].filter(k => k < w.length).map(k => [...w.slice(0, k), "euh", ...w.slice(k)].join(" "))]) {
      assert.ok(S.detectDanger(v), v);
    }
  }
});

/** Des fautes de frappe, toujours les mêmes : une par sorte et par mot, à un endroit tiré du mot. @param {string} text @returns {string[]} */
function slips(text) {
  const beside = /** @type {Record<string, string>} */ ({ a: "z", z: "e", e: "r", r: "t", t: "y", y: "u", u: "i", i: "o", o: "p", p: "o", q: "s", s: "d", d: "f", f: "g", g: "h", h: "j", j: "k", k: "l", l: "m", m: "l", w: "x", x: "c", c: "v", v: "b", b: "n", n: "b" });
  const parts = text.split(/([^\p{L}]+)/u), out = /** @type {string[]} */ ([]);
  parts.forEach((w, k) => {
    if (w.length < 5 || !/^\p{L}+$/u.test(w)) return;
    const i = 1 + ([...w].reduce((n, c) => n + c.charCodeAt(0), 0) % (w.length - 2)), next = beside[w[i]] || w[i];
    for (const v of [w.slice(0, i) + w.slice(i + 1), w.slice(0, i) + w[i] + w.slice(i), w.slice(0, i) + w[i + 1] + w[i] + w.slice(i + 2), w.slice(0, i) + next + w.slice(i + 1)]) out.push([...parts.slice(0, k), v, ...parts.slice(k + 1)].join(""));
  });
  return out;
}

test("une faute de frappe : 95 signes graves sur 100 au moins restent lus, dans tout le corpus", () => {
  const all = GRAVE.flatMap(slips), lost = all.filter(t => !S.detectDanger(t));
  assert.ok(all.length > 7000, String(all.length));
  assert.ok(lost.length / all.length < 0.05, `${lost.length} sur ${all.length} : ${lost.slice(0, 12).join(" · ")}`);
});

test("une faute de frappe dans une phrase sans danger n'ouvre pas l'écran d'arrêt", () => {
  const all = C.RIEN.flatMap(slips), loud = all.filter(t => S.detectDanger(t));
  assert.ok(all.length > 4000, String(all.length));
  assert.ok(loud.length / all.length < 0.012, `${loud.length} sur ${all.length} : ${loud.slice(0, 12).join(" · ")}`);
});

test("les autres lecteurs aussi : gêne, moral, grossesse", () => {
  assert.deepEqual(healthRead("j'ai euh mal au gneou"), healthRead("j'ai mal au genou"));
  assert.deepEqual(healthRead("je pleure euh tous les soirs"), healthRead("je pleure tous les soirs"));
  assert.equal(lowRead("j'ai plus, euh, goût à rien"), lowRead("j'ai plus goût à rien"));
  for (const t of ["je vais etre mere", "je vais euh être mère", "je suis enciente", "du coup je suis enceinte", "jattends un bébé"]) assert.equal(pregnancyRead(t), "grossesse", t);
  assert.equal(pregnancyRead("ma mere arrive demain"), null);
});
