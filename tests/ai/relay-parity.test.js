// IA — accord entre l'app et le relais (relay/coachpro-ai, TypeScript effaçable lu par Node ≥ 22.18) :
// messages, limites, délais, listes de valeurs, consignes documentées, et import normalisé = programme v4 valide.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ERROR_MESSAGES, AI_LIMITS, AI_TIMEOUTS, AI_FNS, SLOW_MESSAGE, SLOW_IMPORT_MESSAGE, PRODUCT_DOWN, PRODUCT_TIMEOUT, PACK_KEYS } from "../../src/ai/relay.js";
import { ZONE_IDS } from "../../src/domain/zones.js";
import { BLOCK_TYPES, GOALS, LEVELS, validateProgram, repairProgram } from "../../src/domain/program.js";

const load = (/** @type {string} */ f) => import(`../../relay/coachpro-ai/${f}`).catch(() => null);
const [handler, schemas, prompts] = await Promise.all([load("handler.ts"), load("schemas.ts"), load("prompts.ts")]);
const skip = handler && schemas && prompts ? false : "relais illisible par ce Node (TypeScript effaçable : Node ≥ 22.18)";
const H = /** @type {any} */ (handler), Sc = /** @type {any} */ (schemas), P = /** @type {any} */ (prompts);
const read = (/** @type {string} */ p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

test("mêmes messages d'erreur et mêmes limites des deux côtés", { skip }, () => {
  const { offline, ...rest } = ERROR_MESSAGES;
  assert.ok(offline, "offline n'existe que dans l'app");
  assert.deepEqual(rest, { ...H.MESSAGES });
  assert.ok(read("relay/coachpro-ai/handler.ts").includes(JSON.stringify(SLOW_MESSAGE)), "même message de délai dépassé");
  assert.ok(read("relay/coachpro-ai/handler.ts").includes(JSON.stringify(SLOW_IMPORT_MESSAGE)), "même message de délai dépassé pendant un import");
  for (const k of /** @type {const} */ (["dicteeText", "questionText", "importText", "pdfBytes", "imageBytes", "repasText", "repasBytes"])) assert.equal(AI_LIMITS[k], Sc.INPUT_LIMITS[k], k);
  assert.deepEqual([...AI_FNS].sort(), [...Sc.FNS].sort());
});

test("le relais abandonne avant l'app (sa réponse d'erreur arrive toujours)", { skip }, () => {
  for (const fn of AI_FNS) {
    const relayMs = H.FN_CONFIG[fn].timeoutMs;
    const appMs = fn === "import" ? AI_TIMEOUTS.import : AI_TIMEOUTS.other;
    assert.ok(relayMs < appMs, `${fn} : ${relayMs} ms côté relais, ${appMs} ms côté app`);
  }
});

test("code-barres et étiquettes : mêmes messages, mêmes délais, mêmes valeurs des deux côtés", { skip }, async () => {
  const [L, Pr] = await Promise.all([load("label.ts"), load("product.ts")]);
  assert.equal(Pr.PRODUCT_DOWN, PRODUCT_DOWN);
  const wait = Number(/WAIT_MS = ([\d_]+)/.exec(read("relay/coachpro-ai/product.ts"))?.[1].replace("_", ""));
  assert.ok(wait > 0 && wait < PRODUCT_TIMEOUT, `${wait} ms côté relais, ${PRODUCT_TIMEOUT} ms côté app`);
  assert.deepEqual([...PACK_KEYS], [...L.LABEL_KEYS]);
});

test("mêmes listes : objectifs, niveaux, types de blocs, zones du corps", { skip }, () => {
  assert.deepEqual([...Sc.GOALS].sort(), GOALS.map(g => g.id).sort());
  assert.deepEqual([...Sc.PROGRAM_LEVELS].sort(), LEVELS.map(l => l.id).sort());
  assert.deepEqual([...Sc.BLOCK_TYPES].sort(), BLOCK_TYPES.map(b => b.type).sort());
  const schema = JSON.stringify(Sc.OUTPUT_SCHEMAS.dictee);
  assert.ok(ZONE_IDS.length > 0 && ZONE_IDS.every(z => /^[a-z_]+$/.test(z)));
  assert.ok(schema.includes('"zone"'), "la zone d'une douleur est une donnée du contexte");
});

test("consignes : src/ai/prompts-doc.md les recopie telles quelles, avec les modèles", { skip }, () => {
  const doc = read("src/ai/prompts-doc.md");
  for (const [fn, text] of Object.entries(P.SYSTEM_PROMPTS)) {
    assert.ok(doc.includes(`\n${text}\n`), `consigne « ${fn} » à recopier dans src/ai/prompts-doc.md`);
  }
  for (const [fn, m] of Object.entries(H.MODELS)) {
    const c = H.FN_CONFIG[fn];
    assert.ok(doc.includes(`| \`${fn}\` | \`${m.model}\` | ${m.effort} | ${c.maxTokens} | ${c.timeoutMs / 1000} s |`), `ligne du tableau des modèles : ${fn}`);
  }
  assert.ok(doc.includes(`\n${P.RECOPIE}\n`), "consigne de la deuxième lecture d'une étiquette à recopier dans src/ai/prompts-doc.md");
  for (const text of [...Object.values(P.SYSTEM_PROMPTS), P.RECOPIE]) assert.ok(!/\{\{|\$\{/.test(String(text)), "aucun gabarit non rempli");
});

test("import normalisé par le relais : programme v4 valide, relié à la bibliothèque après réparation", { skip }, () => {
  const lines = [
    "Full body - 3 séances (6 semaines)",
    "SÉANCE A - Force",
    "Squat barre 4 x 6 à 75 % - repos 2 min",
    "A1 Développé couché 3 x 8-10",
    "A2 Rowing barre 3 x 10",
    "EMOM 10 min : 5 pompes",
    "Retour au calme : marche 5 min",
    "Gainage planche 3 x 45 s",
    "Bien s'hydrater",
  ];
  const raw = {
    lines: [],
    unmapped: ["Bien s'hydrater"],
    program: {
      name: "Full body", goal: "force", level: "tous", schedule: { mode: "fixe", days: [5, 1, 3, 3, 9], perWeek: 3 }, weeks: 6,
      sessions: [{
        name: "Séance A", focus: "Force",
        blocks: [
          { type: "series", items: [{ name: "Squat barre", sourceText: lines[2], sets: 4, reps: { min: 6, max: 6 }, pct: 75, restSec: 120 }] },
          { type: "superset", rounds: 3, items: [
            { name: "Développé couché", sourceText: lines[3], sets: 3, reps: { min: 8, max: 10 } },
            { name: "Rowing barre", sourceText: lines[4], sets: 3, reps: { min: 10, max: 10 } },
          ] },
          { type: "emom", minutes: 10, sourceText: lines[5], items: [{ name: "Pompes", sourceText: lines[5], reps: { min: 5, max: 5 } }] },
          { type: "texte", items: [], text: lines[6] },
        ],
      }],
    },
  };
  const out = H.normalizeImport(raw, { kind: "texte", data: lines.join("\n"), name: "programme.txt" }, 1_766_000_000_000, () => "t1");
  assert.deepEqual(validateProgram(out.program), []);
  assert.deepEqual(out.program.schedule, { mode: "fixe", days: [1, 3, 5] });
  assert.deepEqual(out.program.source, { kind: "import", title: "programme.txt", lines });
  // Rien de perdu : la ligne que le modèle n'a pas reprise reste à relire ; le titre, déjà repris (nom, 6 semaines, 3 jours), n'y va pas.
  assert.deepEqual(out.unmapped, ["Bien s'hydrater", "Gainage planche 3 x 45 s"]);
  const linked = repairProgram(out.program, { linkExercises: true });
  assert.deepEqual(validateProgram(linked), []);
  const ids = linked.sessions[0].blocks.flatMap(b => b.items.map(i => i.exerciseId));
  assert.deepEqual(ids, ["squat", "developpe-couche", "rowing-barre", "pompes"]);
});
