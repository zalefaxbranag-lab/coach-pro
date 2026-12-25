// @ts-check
/**
 * Zones du corps : douleurs signalées, « zones à ménager », zones sollicitées par un exercice.
 * Données pures, aucune dépendance. Les ids sont stables (stockés dans les journaux et la santé).
 */

/** @typedef {{ id:string, label:string, painOnly?:boolean }} Zone  painOnly : seulement pour dire où on a mal (jamais une « zone à ménager »). */

/** @type {Zone[]} */
export const ZONES = [
  { id: "nuque", label: "Nuque" },
  { id: "epaule", label: "Épaule" },
  { id: "coude", label: "Coude" },
  { id: "poignet", label: "Poignet" },
  { id: "bras", label: "Bras", painOnly: true },
  { id: "main", label: "Main", painOnly: true },
  { id: "haut_dos", label: "Haut du dos" },
  { id: "bas_dos", label: "Bas du dos" },
  { id: "abdos", label: "Abdos" },
  { id: "hanche", label: "Hanche" },
  { id: "ischios", label: "Arrière de la cuisse" },
  { id: "genou", label: "Genou" },
  { id: "mollet", label: "Mollet" },
  { id: "cheville", label: "Cheville" },
  { id: "pied", label: "Pied" },
  { id: "tete", label: "Tête", painOnly: true },
  { id: "machoire", label: "Mâchoire", painOnly: true },
];

/** Tête, mâchoire : aucun exercice ne les sollicite, il n'y a donc rien à remplacer ni à ménager dans la séance ; c'est l'effort qui compte. */
export const isHeadZone = (/** @type {unknown} */ id) => id === "tete" || id === "machoire";

/**
 * Le bras et la main se choisissent pour dire où l'on a mal : ce qui force sur l'épaule ou le coude force sur le bras, ce qui force sur le
 * poignet force sur la main. @param {readonly string[]} zones celles d'un exercice @returns {string[]}
 */
export const withLimbs = zones => [...zones, ...(zones.includes("epaule") || zones.includes("coude") ? ["bras"] : []), ...(zones.includes("poignet") ? ["main"] : [])];

/** Zones proposées comme « zones à ménager » (santé, coach) : pas celles qui servent seulement à dire où on a mal. */
export const CARE_ZONES = ZONES.filter(z => !z.painOnly);

/** @type {string[]} */
export const ZONE_IDS = ZONES.map(z => z.id);

const BY_ID = new Map(ZONES.map(z => [z.id, z]));

/** Vrai si l'id désigne une zone connue. @param {unknown} id */
export const isZone = id => typeof id === "string" && BY_ID.has(id);

/** Vrai si l'id désigne une zone qu'on peut « ménager » (pas la tête). @param {unknown} id */
export const isCareZone = id => typeof id === "string" && BY_ID.has(id) && !(/** @type {Zone} */ (BY_ID.get(id)).painOnly);

/**
 * Libellé lisible d'une zone (« Bas du dos »). Id inconnu : version lisible de l'id ; vide : « Zone ».
 * @param {unknown} id
 * @returns {string}
 */
export function zoneLabel(id) {
  if (typeof id !== "string" || !id.trim()) return "Zone";
  const z = BY_ID.get(id);
  if (z) return z.label;
  const s = id.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);
  return s ? s[0].toUpperCase() + s.slice(1) : "Zone";
}
