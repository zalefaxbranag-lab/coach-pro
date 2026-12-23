// @ts-check
/**
 * Garde les dernières lectures d'un texte : la file, les bilans et la démo relisent sans cesse les mêmes phrases. En mémoire seulement,
 * jamais enregistré. `read` ne dépend que du texte, et ne rend jamais `undefined`.
 * @template T
 * @param {(text: string) => T} read @param {number} [max] au-delà, la plus ancienne lecture s'en va
 * @returns {(text: string) => T}
 */
export function remember(read, max = 300) {
  /** @type {Map<string, T>} */
  const seen = new Map();
  return text => {
    const known = seen.get(text);
    if (known !== undefined) return known;
    const r = read(text);
    if (seen.size >= max) seen.delete(/** @type {string} */ (seen.keys().next().value));
    seen.set(text, r);
    return r;
  };
}
