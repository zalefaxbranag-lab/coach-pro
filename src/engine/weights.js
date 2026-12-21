// @ts-check
/**
 * Des charges qui existent vraiment (VE-15). Une élève qui rate chaque séance voyait la barre descendre à 7,5 kg et la
 * presse à 0,5 puis 0 kg ; une autre, qui validait tout « sans poids », ne se voyait jamais proposer le premier.
 * - `minKg` : la plus petite charge d'un exercice selon son matériel ; en dessous, on progresse en répétitions.
 * - `firstLoad` : le premier poids d'un exercice qui se fait sans, une fois qu'il passe bien.
 * - `canLoad` : le matériel noté par l'élève permet-il de charger ? Sinon, aucune cible en kilos.
 * Pur : tout vient des arguments.
 */

/** @typedef {import("../domain/exercises.js").Exercise} Exercise */
/** @typedef {import("../lib/types.js").Client} Client */

/** Barre olympique, seule (kg). */
export const BAR_KG = 20;
/** Premier poids d'une machine ou d'une poulie, le plus souvent (kg). */
const STACK_KG = 5;

/** @param {Exercise|null|undefined} ex @param {string} id */
const has = (ex, id) => !!ex && Array.isArray(ex.equipment) && ex.equipment.includes(id);
/** Appareil à poids guidés. @param {Exercise|null|undefined} ex */
const onStack = ex => has(ex, "machine") || has(ex, "poulie");

/**
 * Plus petite charge d'un exercice : la barre seule, le premier poids de l'appareil, le plus petit haltère.
 * @param {Exercise|null|undefined} ex
 */
export function minKg(ex) {
  if (has(ex, "barre")) return BAR_KG;
  if (onStack(ex)) return STACK_KG;
  if (has(ex, "kettlebell")) return 4;
  return ex && typeof ex.incrementKg === "number" && ex.incrementKg >= 2 ? 2 : 1;
}

/**
 * Premier poids à essayer, et comment le dire, sans jargon (une bouteille d'eau fait l'affaire).
 * @param {Exercise} ex @returns {{ kg:number, say:string }}
 */
export function firstLoad(ex) {
  const kg = minKg(ex);
  if (has(ex, "barre")) return { kg, say: `la barre seule (${kg} kg)` };
  if (onStack(ex)) return { kg, say: `le plus petit poids de l'appareil (souvent ${kg} kg)` };
  if (has(ex, "kettlebell")) return { kg, say: `${kg} kg` };
  return { kg, say: `${kg} kg${ex.perHand ? " par haltère" : ""} (une bouteille d'eau d'1,5 L pèse 1,5 kg)` };
}

/** Matériel qui ajoute des kilos. */
const LOADS = new Set(["barre", "halteres", "kettlebell", "machine", "poulie", "medecine_ball", "landmine", "traineau"]);
/** L'élève a-t-elle de quoi charger un exercice ? Oui tant que son matériel n'est pas noté. @param {Client|null|undefined} client */
export function canLoad(client) {
  const eq = client && Array.isArray(client.equipment) ? client.equipment : null;
  return !eq || eq.some(x => LOADS.has(x));
}
