// @ts-check
/* Ce qu'une mise à jour de l'app ne doit pas interrompre (séance en cours, note vocale, import). Les vues signalent
   ces moments ; le rechargement attend qu'ils soient finis. */
/** @type {Set<string>} */
const busy = new Set();
/** @param {string} key @param {boolean} on */
export function setBusy(key, on) { if (on) busy.add(key); else busy.delete(key); }
export const isBusy = () => busy.size > 0;
