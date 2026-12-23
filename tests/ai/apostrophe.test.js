// L'apostrophe oubliée (src/ai/safety.js) : « j en peux plus », « jarrive plus à manger », « ça moppresse », « cest fait ». Sur un clavier
// de téléphone, beaucoup ne la mettent jamais. Chaque phrase des corpus doit se lire pareil avec l'apostrophe, avec une espace, ou collée.
import { test } from "node:test";
import assert from "node:assert/strict";
import { elide, elided, apostrophes } from "../../src/ai/safety.js";
import { healthRead } from "../../src/ai/health-read.js";
import { heavyRead } from "../../src/ai/heavy-read.js";
import { askText, localDictee } from "../../src/ai/fallback.js";
import { topicsOf } from "../../src/ai/faq-read.js";
import { topicsIn } from "../../src/engine/day-topics.js";
import * as Health from "./health-corpus.js";
import { HARMED, NOT_HARMED, HEAVY, NOT_HEAVY } from "./hard-moments-corpus.js";
import { SAID, NOT_SAID } from "../engine/day-corpus.js";
import { ASKED } from "./faq-corpus.js";
import { ASKED_MORE } from "./faq-corpus-more.js";

const HAS = /[a-zà-ÿ]['’][a-zà-ÿ]/i;
/** @type {[string, (t: string) => string][]} */
const WAYS = [["une espace", t => t.replace(/([a-zA-Zà-ÿ])['’](?=[a-zà-ÿ])/g, "$1 ")], ["collé", t => t.replace(/([a-zA-Zà-ÿ])['’](?=[a-zà-ÿ])/g, "$1")], ["courbe", t => t.replace(/'/g, "’")]];
/** @param {any} v @returns {string[]} */
const flat = v => (typeof v === "string" ? [v] : Array.isArray(v) ? v.flatMap(flat) : v && typeof v === "object" ? Object.values(v).flatMap(flat) : []);

/** Les phrases lues autrement sans leur apostrophe. @param {string[]} list @param {(t: string) => string} read */
function lost(list, read) {
  const out = [], seen = new Set(list.filter(t => HAS.test(t)));
  for (const t of seen) for (const [way, write] of WAYS) { const a = read(t), b = read(write(t)); if (a !== b) out.push(`${way} : « ${write(t)} » : ${a || "rien"} → ${b || "rien"}`); }
  return { out, n: seen.size };
}

test("santé : un signe grave reste un signe grave, et une phrase banale reste banale", () => {
  const { out, n } = lost(flat(Object.values(Health)), t => { const r = healthRead(t); return r ? r.kind : ""; });
  assert.ok(n > 400, String(n));
  // « je narrvie plus à parler » : une faute de plus dans le mot collé.
  assert.deepEqual(out.filter(x => !/narrvie/.test(x)), []);
});

test("violences et moments délicats : lus pareil", () => {
  assert.deepEqual(lost([...HARMED, ...NOT_HARMED], t => (healthRead(t) || { kind: "" }).kind).out, []);
  assert.deepEqual(lost([...flat(HEAVY), ...NOT_HEAVY], t => heavyRead(t) || "").out, []);
});

test("messages de tous les jours et questions courantes : le même sujet", () => {
  assert.deepEqual(lost([...SAID.flatMap(x => flat(x)), ...flat(NOT_SAID)], t => [...new Set(topicsIn([t]).flatMap(x => (x.topic ? [x.topic.id] : [])))].join("+")).out, []);
  assert.deepEqual(lost([...flat(ASKED), ...flat(ASKED_MORE)], t => { const x = topicsOf(askText(t), "")[0]; return x ? String(/** @type {any} */ (x).id || x) : ""; }).out, []);
});

test("dictée : la même chose est notée, sans rien perdre", () => {
  const ctx = /** @type {any} */ ({ firstName: "Julie", coachFirstName: "Léa", level: "complet", date: "2026-12-21", session: { name: "Bas du corps", items: [{ id: "i1", name: "Squat barre", exerciseId: "squat" }] }, habits: [] });
  const SAYS = ["j'ai fait ma séance, c'était dur", "c'était trop dur", "j'ai fait que 2 exercices", "je n'ai plus mal au genou", "j'arrive pas à faire les pompes", "squat 3x10 c'était 8/10", "j'ai fait de l'équitation 1h", "1h d'escalade", "j'ai fait 20 min d'étirements", "30 min d'elliptique", "aujourd'hui j'ai marché 45 min", "j'ai dormi 7h, j'étais fatiguée", "j'ai pris un jus d'orange et des flocons d'avoine 50 g", "mon tour de taille n'a pas bougé", "c'est quoi un hip thrust", "j'ai fini", "10 min de vélo, m'a fait mal au genou"];
  /** @param {string} t */
  const read = t => { const r = localDictee(t, ctx); return JSON.stringify([r.actions.map(a => ({ ...a, label: undefined, text: undefined })), (r.rejected || []).map((/** @type {any} */ x) => (x.hint ? x.hint.kind : x.why))]).replace(/’/g, "'"); };
  assert.deepEqual(lost(SAYS, read).out, []);
  // Ce qui est montré garde ses accents et ses majuscules.
  const pain = localDictee("Je nai Plus mal au Genou à léchauffement", ctx).actions.find(a => a.type === "forme");
  assert.match(JSON.stringify(pain), /n'ai Plus mal au Genou à l'échauffement/);
});

test("rien d'autre ne bouge : unités, tailles, prénoms, vrais mots", () => {
  for (const t of ["mal au jarret", "merci jose", "100 m en 15 s", "2 l eau par jour", "30 s en gainage", "2 j apres", "taille m ou l", "my fitness pal", "un tas de trucs", "je me trouve laide", "quelle est ma seance", "je suis monte sur la dune", "la vitamine c est utile", "ma seance", "mais non", "je me sen mal", "tes seances", "ta seance", "le mont blanc", "decrire", "dans une heure", "le squat c a", "mental", "menton", "sentir", "ligne", "lait", "legumes", "demain", "noel"]) assert.equal(elide(t), t);
  for (const [t, to] of [["d ou ca vient", "d'ou ca vient"], ["aujourd hui", "aujourd'hui"], ["jusqua quand", "jusqu'a quand"], ["quelquun", "quelqu'un"], ["s il te plait", "s'il te plait"], ["il ma dit", "il m'a dit"], ["tu tes trompee", "tu t'es trompee"], ["programme dune autre", "programme d'une autre"], ["gousse dail", "gousse d'ail"], ["on sen fout", "on s'en fout"]]) assert.equal(elide(t), to);
});

test("rejouée, elle ne change plus rien ; `apostrophes` n'ajoute que des apostrophes", () => {
  const all = [...flat(Object.values(Health)), ...HARMED, ...flat(HEAVY), ...flat(ASKED), ...flat(ASKED_MORE), ...SAID.flatMap(x => flat(x))];
  for (const t of all) for (const [, write] of WAYS) {
    const s = write(t), once = elided(s);
    assert.equal(elide(once), once, s);
    const kept = apostrophes(s);
    assert.equal(kept.replace(/['’\s]/g, ""), s.normalize("NFC").replace(/['’\s]/g, ""), s);
  }
  assert.equal(apostrophes("Jen peux PLUS 🙂 dÊtre là, L’app rame"), "J'en peux PLUS 🙂 d'Être là, L’app rame");
  assert.equal(apostrophes("Rien à changer."), "Rien à changer.");
});

test("le relais lit pareil", async t => {
  const relay = await import("../../relay/coachpro-ai/safety.ts").catch(() => null);
  if (!relay) return t.skip("relais illisible par ce Node");
  for (const s of flat(Health.GRAVE)) for (const [, write] of WAYS) assert.equal(/** @type {any} */ (relay).elided(write(s)), elided(write(s)));
  assert.equal(!!(/** @type {any} */ (relay).detectDanger("ça moppresse la poitrine quand je fais du cardio")), true);
});
