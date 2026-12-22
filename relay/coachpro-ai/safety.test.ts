/**
 * Lecture des signes graves par le relais (ELV-02) : le même corpus que l'app (tests/ai/health-corpus.js, « ce qu'un débutant écrit
 * vraiment »), les mêmes réponses. Une phrase mal lue s'ajoute au corpus, puis se corrige des deux côtés (src/ai/safety.js).
 * Node ≥ 22.18 : node --test "relay/coachpro-ai/*.test.ts"
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import * as C from "../../tests/ai/health-corpus.js";
import { detectDanger, detectDangerIn, freeTexts, readSigns, type Sign } from "./safety.ts";

const see = (label: string, list: readonly string[], ok: (s: Sign | null) => boolean) => {
  for (const t of list) {
    const s = readSigns(t);
    assert.ok(ok(s), `${label} : « ${t} » → ${JSON.stringify(s)}`);
  }
};

test("signe grave de l'élève : reconnu, avec sa sorte, même raconté après coup", () => {
  for (const [kind, list] of Object.entries(C.GRAVE as Record<string, string[]>)) {
    see(kind, list, (s) => !!s && s.level === "grave" && s.about === "moi" && s.kind === kind);
    for (const t of list) assert.deepEqual(detectDanger(t), { kind }, t);
  }
  see("un autre moment", C.AVANT, (s) => !!s && s.level === "grave" && s.before === true);
  see("en cours", C.EN_COURS, (s) => !!s && !s.before);
});

test("tête qui tourne, nausée, doute, quelqu'un d'autre, « si » : lus, mais jamais bloquants pour l'IA", () => {
  see("malaise", C.TETE, (s) => !!s && s.level === "malaise" && s.about === "moi" && !s.past);
  see("malaise passé", C.TETE_PASSEE, (s) => !!s && s.level === "malaise" && s.about === "moi" && s.past === true);
  see("doute", C.DOUTE, (s) => !!s && s.level === "doute" && s.about === "moi");
  see("proche", C.PROCHE, (s) => !!s && s.about === "proche");
  see("si", C.SI, (s) => !!s && s.about === "si" && !s.effort);
  see("question sur l'effort", C.EFFORT, (s) => !!s && s.about === "si" && s.effort === true);
  for (const t of [...C.TETE, ...C.TETE_PASSEE, ...C.DOUTE, ...C.PROCHE, ...C.SI, ...C.EFFORT]) assert.equal(detectDanger(t), null, t);
});

test("aucune fausse alerte sur ce qui n'est pas un signe", () => {
  see("rien", C.RIEN, (s) => !s || (s.about === "proche" && s.grief === true));
  for (const t of C.RIEN) assert.equal(detectDanger(t), null, t);
});

test("les textes d'une demande : le bilan et les derniers messages de l'élève sont lus avant tout appel", () => {
  const hard = "J'ai tourné de l'œil sous la douche";
  assert.deepEqual(detectDangerIn(freeTexts("resume_bilan", { answers: { win: "3 séances", hard } })), { kind: "malaise" });
  assert.deepEqual(
    detectDangerIn(freeTexts("brouillon", { ctx: { facts: [], lastMessages: [{ from: "eleve", text: "ça me serre dans la poitrine" }] } })),
    { kind: "coeur" },
  );
  assert.equal(detectDangerIn(freeTexts("dictee", { text: "squat 3x10 à 60, le cœur qui bat plus vite pendant le cardio" })), null);
});
