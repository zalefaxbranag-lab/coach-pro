// @ts-check
/**
 * Résultat d'un import (IA ou exemple) → brouillon de relecture, sans rien écrire dans le monde.
 * Contrat de src/ai/README.md : le programme renvoyé par `callAI("import")` n'est pas relié à la bibliothèque ;
 * il passe par `repairProgram(program, { linkExercises: true })` avant la relecture, donc avant tout enregistrement.
 * Les lignes que l'IA n'a pas comprises restent en texte, à leur place (`keepUnmapped`) : rien n'est perdu.
 */
import { repairProgram } from "../../domain/program.js";
import { keepUnmapped } from "./editor-model.js";

/** @typedef {import("../../lib/types.js").Program} Program */
/** @typedef {import("./import-review.js").Review} Review */

/**
 * @param {{ program: Program, lines?: unknown, unmapped?: unknown }} result résultat de `callAI("import")` ou de `sampleImport`
 * @param {'ia'|'exemple'} label @param {string} fileName
 * @returns {Review}
 */
export function importDraft(result, label, fileName) {
  const linked = repairProgram(result.program, { linkExercises: true });
  const lines = Array.isArray(result.lines) ? result.lines.filter(l => typeof l === "string") : [];
  const unmapped = Array.isArray(result.unmapped) ? result.unmapped.filter(l => typeof l === "string") : [];
  const { program, kept } = keepUnmapped(linked, lines, unmapped);
  return { draft: program, lines, kept, label, fileName };
}
