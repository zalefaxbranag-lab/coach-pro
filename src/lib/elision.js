// @ts-check
// Élision devant un prénom : « d'Antoine », « qu'Inès », « d'Hugo », « d'Yves », mais « de Yanis », « que Yasmine », « de
// Hamza ». Une seule règle pour toute l'app (moteur, écrans, invitation). Et le mot du coach pour les personnes qu'il suit
// (Réglages : « élève », « client », « athlète »), avec son article. Pur, sans dépendance.

const V = "aeiouàâäáãåéèêëíìîïóòôöõúùûüœæ";
/**
 * Le y ne s'élide que devant une consonne (Yves, Yvonne ; pas Yanis, Yohan). Le h ne s'élide que dans les prénoms français à h
 * muet (Hugo, Hélène, Henri, Hubert…) : ailleurs, il se prononce ou se garde (Hamza, Hassan, Hind, Harry).
 */
const ELIDE = new RegExp(`^(?:[${V}]|y[^${V}\\s]|h(?:adri|anaé|ector|[ée]l[eèéoi]|enr[iy]|er[bcmv]|ilai|ild|ipp|ono|or[at]|ub|ug|y))`, "i");

/** @param {unknown} first */
const clean = first => String(first ?? "").trim();
/** « d'Antoine », « de Yanis ». @param {unknown} first @returns {string} */
export const deNom = first => { const f = clean(first); return ELIDE.test(f) ? `d'${f}` : `de ${f}`; };
/** « qu'Émilie », « que Julie ». @param {unknown} first @returns {string} */
export const queNom = first => { const f = clean(first); return ELIDE.test(f) ? `qu'${f}` : `que ${f}`; };

/** Le mot du coach pour les personnes qu'il suit. @param {any} w monde @returns {string} */
export const motOf = w => (w && w.coach && w.coach.word) || "élève";
/** « ton élève », « ton client » : à la place d'un prénom pas encore connu. @param {any} w monde @returns {string} */
export const tonMot = w => `ton ${motOf(w)}`;
/** « élèves », « clients ». @param {string} [word] */
export const mots = word => `${word || "élève"}s`;
/** « l'élève », « le client ». @param {string} word */
export const leMot = word => (ELIDE.test(word) ? `l'${word}` : `le ${word}`);
/** « de l'élève », « du client ». @param {string} word */
export const duMot = word => (ELIDE.test(word) ? `de l'${word}` : `du ${word}`);
/** « à l'élève », « au client ». @param {string} word */
export const auMot = word => (ELIDE.test(word) ? `à l'${word}` : `au ${word}`);
