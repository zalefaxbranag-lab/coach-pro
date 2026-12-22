// @ts-check
import { test } from "node:test";
import assert from "node:assert/strict";
import { localDictee } from "../../src/ai/fallback.js";
import { DICTEE } from "./dictee-corpus.js";

/** @type {any} */
const CTX = { firstName: "Julie", coachFirstName: "Léa", level: "complet", date: "2026-12-21", session: { name: "Bas du corps", items: [{ id: "i1", name: "Squat barre", exerciseId: "squat" }] }, habits: [] };
const nb = (/** @type {any} */ v) => String(v).replace(".", ",");

/** Une saisie, en court. @param {any} a */
const act = a => {
  if (a.type === "serie") return [a.exerciseId || a.exercise, `${a.sets ? `${a.sets}x` : ""}${a.reps ?? ""}${a.sec ? `${a.sec}s` : ""}`, a.m ? `${a.m}m` : "", a.kg !== undefined ? `${nb(a.kg)}kg` : "", a.rir !== undefined ? `rir${a.rir}` : "", a.feel || ""].filter(Boolean).join(" ");
  if (a.type === "forme") return `forme${a.energy ? ` é${a.energy}` : ""}${a.sleep ? ` s${a.sleep}` : ""}${a.pain ? ` ${a.pain.zone} ${a.pain.score}` : ""}${a.sleepH !== undefined ? ` ${nb(a.sleepH)}h` : ""}`;
  return a.type === "mesure" ? `${a.zone} ${nb(a.cm)}cm` : a.type === "poids" ? `poids ${nb(a.kg)}` : a.type;
};
/** Ce qui n'est pas noté : une question, une explication, ou « pas compris ». @param {any} x */
const left = x => {
  if (x.hint) return `?${x.hint.kind}${x.hint.tape ? ` ${x.hint.tape}` : ""}${x.hint.tour ? ` ${x.hint.tour}` : ""}`;
  if (!/aucune répétition/.test(x.why)) return `« ${x.raw.text} »`;
  const r = x.raw;
  return `combien ${r.exerciseId || r.exercise}${r.kg !== undefined ? ` ${nb(r.kg)}kg` : ""}${r.hear !== undefined ? ` ${nb(r.hear)}?` : ""}${r.rir !== undefined ? ` rir${r.rir}` : ""}${r.feel ? ` ${r.feel}` : ""}`;
};
const said = (/** @type {string} */ t) => { const r = localDictee(t, CTX); return [...r.actions.map(act), ...r.rejected.map(left)].join(" + "); };

for (const [title, rows] of DICTEE) test(`dictée sans IA · ${title} (${rows.length})`, () => {
  const wrong = rows.filter(([t, want]) => said(t) !== want).map(([t, want]) => `« ${t} »\n    attendu ${want}\n    lu      ${said(t)}`);
  assert.equal(wrong.length, 0, `\n${wrong.slice(0, 12).join("\n")}`);
});

/** La même phrase, comme un téléphone ou une personne l'écrit vraiment. @type {[string, (t: string) => string][]} */
const WAYS = [
  ["un point", t => `${t}.`], ["un point d'exclamation", t => `${t} !`], ["trois points", t => `${t}...`], ["un emoji", t => `${t} 💪🔥`], ["en majuscules", t => t.toUpperCase()], ["une majuscule", t => t[0].toUpperCase() + t.slice(1)],
  ["euh", t => `euh ${t}`], ["bon alors", t => `Bon alors, ${t}`], ["du coup", t => `du coup ${t}`], ["en fait", t => `en fait ${t}`], ["salut", t => `Salut Léa, ${t}`], ["ensuite", t => `ensuite ${t}`], ["note", t => `s'il te plaît, ${t}`],
  ["voilà", t => `${t}, voilà.`], ["et voilà", t => `${t} et voilà`], ["c'est tout", t => `${t} c'est tout`], ["merci", t => `${t} merci coach !`], ["espaces en double", t => t.replace(/ /g, "  ")], ["un tiret", t => `- ${t}`],
  ["un euh au milieu", t => { const w = t.split(" "), k = Math.floor(w.length / 2); return w.length < 2 || /^bon /.test(t) ? t : [...w.slice(0, k), "euh", ...w.slice(k)].join(" "); }],
];

test("dictée sans IA : ponctuée, avec un « euh », un emoji ou un « merci », la même phrase donne la même chose", () => {
  const rows = DICTEE.flatMap(([, r]) => r).filter(([, want]) => want);
  assert.ok(rows.length > 750);
  /** @param {string} t */
  const even = t => t.toLowerCase().replace(/’/g, "'").replace(/\s+/g, " ");
  /** @type {string[]} */
  const wrong = [];
  // Quatre façons par phrase, jamais les mêmes d'une phrase à l'autre : toutes y passent quarante fois au moins.
  rows.forEach(([t, want], i) => { for (const k of [0, 5, 9, 14]) {
    const [name, way] = WAYS[(i + k) % WAYS.length], v = way(t), got = said(v);
    if (even(got) !== even(want)) wrong.push(`${name} : « ${v} »\n    attendu ${want}\n    lu      ${got}`);
  } });
  assert.equal(wrong.length, 0, `${wrong.length}\n${wrong.slice(0, 20).join("\n")}`);
});
