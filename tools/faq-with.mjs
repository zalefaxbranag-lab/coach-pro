// Les mots qui accompagnent un sujet sans changer la question : ceux des exemples de tests/ai/faq-corpus*.js, et ceux que sa réponse teste.
// node tools/faq-with.mjs         écrit src/ai/faq-with.js
// node tools/faq-with.mjs --voir  l'affiche sans rien écrire
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ASKED } from "../tests/ai/faq-corpus.js";
import { ASKED_MORE } from "../tests/ai/faq-corpus-more.js";
import { askText } from "../src/ai/fallback.js";
import { motifOf, plainAsk } from "../src/ai/faq-read.js";
import { strangers, wordsOf } from "../src/ai/faq-words.js";
import { sayOf, TOPIC_IDS } from "../src/ai/faq.js";

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/ai/faq-with.js");
const COACH = "Léa";

/** Le contenu du fichier, à partir des exemples. */
export function withSource() {
  /** @type {Map<string, Set<string>>} */
  const words = new Map();
  for (const [id, list] of [...Object.entries(ASKED), ...Object.entries(ASKED_MORE)]) {
    const set = words.get(id) || new Set();
    for (const q of list) for (const w of strangers(plainAsk(askText(q, COACH), "lea"), motifOf(id))) set.add(w);
    words.set(id, set);
  }
  // « /\\b(?:lequel|croire)\\b/.test(a.all) » : la réponse en tient compte, ce mot ne lui est pas étranger.
  for (const id of TOPIC_IDS) {
    const set = words.get(id) || new Set();
    for (const [, src] of String(sayOf(id)).matchAll(/\/((?:[^/\\\n]|\\.)+)\/[a-z]*\.(?:test|exec)\(/g)) for (const w of strangers(wordsOf(new RegExp(src)).join(" "), motifOf(id))) set.add(w);
    words.set(id, set);
  }
  const rows = [...words].filter(([, set]) => set.size).sort(([a], [b]) => (a < b ? -1 : 1)).map(([id, set]) => `  ${id}: "${[...set].sort().join(" ")}",`);
  return `// @ts-check
/**
 * Écrit par tools/faq-with.mjs à partir des exemples de tests/ai/faq-corpus*.js et des réponses : ne pas modifier à la main.
 * Les mots qui accompagnent un sujet sans changer la question (« mes amies veulent boire un coup » : « amies » va avec les sorties).
 */
/** @type {Record<string, string>} */
export const WITH = {
${rows.join("\n")}
};
`;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const src = withSource();
  if (process.argv.includes("--voir")) console.log(src);
  else { fs.writeFileSync(OUT, src); console.log(`${path.basename(OUT)} : ${src.length} caractères, ${src.split("\n").length - 9} sujets`); }
}
