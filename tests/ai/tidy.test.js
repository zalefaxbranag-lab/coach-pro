// @ts-check
/**
 * La dictée telle qu'on la dit (src/ai/tidy.js) : « Salut Léa, euh, note squat 3x10. Voilà, merci » ne garde que « squat 3x10 ». Ce qui
 * pourrait dire quelque chose reste, et chaque caractère gardé sait d'où il vient : « Pas compris » cite toujours les mots de l'élève.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { tidied } from "../../src/ai/tidy.js";
import { localDictee, painsToRate, localAnswer } from "../../src/ai/fallback.js";
import { readMove, isSick } from "../../src/engine/move-ask.js";

/** @param {string} t */
const plain = t => { const n = t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/’/g, "'"); return { n, map: Array.from({ length: n.length + 1 }, (_, i) => i) }; };
/** @param {string} t */
const tidy = t => tidied(plain(t), "lea").n;
/** @type {any} */
const CTX = { firstName: "Julie", coachFirstName: "Léa", level: "complet", date: "2026-12-21", habits: [], session: { name: "Bas du corps", items: [{ id: "i1", name: "Squat barre", exerciseId: "squat" }] } };
/** @param {string} t */
const said = t => { const r = localDictee(t, CTX); return [...r.actions.map((/** @type {any} */ a) => a.type === "serie" ? `${a.exerciseId} ${a.sets ? `${a.sets}x` : ""}${a.reps ?? `${a.sec}s`}${a.kg ? ` ${a.kg}kg` : ""}` : a.type === "note_coach" ? `coach : ${a.text}` : a.type === "repas" ? `repas : ${a.label}` : a.type === "poids" ? `poids ${a.kg}` : a.type === "forme" && a.pain ? `${a.pain.zone} ${a.pain.score}` : a.type),
  ...(r.rejected || []).map((/** @type {any} */ x) => x.hint ? `?${x.hint.kind}` : x.raw.text ? `« ${x.raw.text} »` : `combien ${x.raw.exerciseId}${x.raw.kg ? ` ${x.raw.kg}kg` : ""}`)].join(" + "); };
/** @param {[string, string][]} rows @param {(t: string) => string} f */
const each = (rows, f) => { const bad = rows.filter(([t, want]) => f(t) !== want).map(([t, want]) => `« ${t} » → « ${f(t)} » (attendu « ${want} »)`); assert.equal(bad.length, 0, `\n${bad.join("\n")}`); };

test("ce qui ne dit rien s'en va : saluts, hésitations, demandes, puces, ponctuation finale", () => each([
  ["Salut Léa, squat 3x10", "squat 3x10"], ["Coucou Léa c'est Julie, squat 3x10", "squat 3x10"], ["Bonjour coach ! Squat 3x10, merci coach", "squat 3x10"], ["Léa, squat 3x10", "squat 3x10"], ["squat 3x10 bisous Léa", "squat 3x10"],
  ["note squat 3x10", "squat 3x10"], ["Note que j'ai fait 20 pompes", "j'ai fait 20 pompes"], ["tu peux noter squat 3x10 s'il te plaît", "squat 3x10"], ["tu peux m'ajouter 20 pompes stp", "20 pompes"], ["enregistre : squat 3x10", "squat 3x10"], ["rentre 64,3 kg", "64,3 kg"],
  ["- squat 3x10\n- presse 3x12", "squat 3x10\npresse 3x12"], ["1. squat 3x10\n2. 20 pompes", "squat 3x10\n20 pompes"], ["1) squat 3x10 2) presse 3x12", "squat 3x10\npresse 3x12"], ["squat 80 3x8. Presse 100 3x12.", "squat 80 3x8\npresse 100 3x12"],
  ["bon squat 3x10", "squat 3x10"], ["squat 3x10 et voilà", "squat 3x10"], ["ensuite presse 3x12", "presse 3x12"], ["squat 3x10, R.P.E. 8", "squat 3x10, rpe 8"], ["merci", ""], ["Salut Léa !", ""], ["ok", ""],
], tidy));

test("ce qui dit quelque chose reste", () => { for (const t of ["note 7/10", "note de la seance 7", "note pour lea : je serai en retard", "note au coach que je serai en retard", "ajoute 2 kg au squat", "bon sommeil", "bon repas ce midi", "apres ma seance une banane", "-5 kg ce mois-ci",
  "82,5 de tour de taille", "squat 3x8 a 62.5", "j'ai note ma seance", "marche 30 min"]) assert.equal(tidy(t), t); });

test("chaque caractère gardé garde sa place", () => {
  const t = "Salut Léa, euh, squat 3x10. Euh, presse 3x12 voilà", { n, map, ends } = tidied(plain(t), "lea");
  assert.deepEqual([map.length, ends.length], [n.length + 1, n.length]);
  const at = (/** @type {string} */ w) => t.slice(map[n.indexOf(w)], ends[n.indexOf(w) + w.length - 1]);
  assert.deepEqual([at("squat 3x10"), at("presse 3x12")], ["squat 3x10", "presse 3x12"]);
  for (let i = 1; i < map.length; i++) assert.ok(map[i] >= map[i - 1]);
});

test("la dictée entière : listes, emojis, accents décomposés, « euh » au milieu", () => each([
  ["- squat 3x10 à 60\n- presse 3x12 à 100\n- gainage 3x45 s", "squat 3x10 60kg + presse-cuisses 3x12 100kg + gainage-planche 3x45s"],
  ["1️⃣ squat 3x10 2️⃣ presse 3x12", "squat 3x10 + presse-cuisses 3x12"], ["squat 3x10 💪 presse 3x12 🔥🔥", "squat 3x10 + presse-cuisses 3x12"], ["🏋️‍♀️ squat 3x10 à 60", "squat 3x10 60kg"], ["développé couché 3x10 à 40".normalize("NFD"), "developpe-couche 3x10 40kg"],
  ["alors euh ce midi euh du riz euh du poulet et euh une pomme voilà", "repas : Ce midi du riz du poulet et une pomme"], ["dis à Léa que euh je serai euh en retard du coup", "coach : Je serai en retard"], ["j'ai, comment dire, mal au genou, euh, 4 sur 10", "genou 4"], ["J'ai mal 😭 au genou", "coach : Mal 😭 au genou."], ["J'ai mal, au genou", "coach : Mal, au genou."],
  ["J’ai mangé une pizza 🍕, c’était top 😋", "repas : Une pizza + ?joie"], ["dormi 8h 😴 64,3 kg ⚖️", "forme + poids 64.3"], ["merci", ""], ["Salut Léa !", ""],
  // « Ajoute 2 kg » n'est pas une charge
  ["ajoute 2 kg au squat", "combien squat + « ajoute 2 kg »"], ["squat 3x8 à 65, 5 kg de plus que la dernière fois", "squat 3x8 65kg + « 5 kg de plus » + « que la dernière fois »"], ["j'ai augmenté de 5 kg au squat, 3x8 à 65", "squat 3x8 65kg + « augmenté de 5 kg »"],
], said));

test("les autres lecteurs aussi : douleur à noter, question à l'assistant, changement de jour", () => {
  assert.deepEqual(painsToRate("j'ai mal euh au genou"), [{ zone: "genou", said: "mal au genou" }]);
  assert.deepEqual(painsToRate("mal au dos, euh, en bas, voilà"), painsToRate("mal au dos en bas"));
  assert.equal(localAnswer("euh c'est quoi un hip thrust du coup ?", {}).how, "hip-thrust");
  const day = (/** @type {string} */ text) => readMove([{ day: "2026-12-24", text }])?.to.join();
  assert.equal(day("euh je peux euh samedi du coup ?"), day("je peux samedi ?"));
  assert.ok(isSick(["euh je suis euh malade"]));
});
