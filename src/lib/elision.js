// @ts-check
// Élision devant un prénom : « d'Antoine », « qu'Inès », « d'Hugo », « d'Yves », mais « de Yanis », « que Yasmine », « de
// Hamza ». Une seule règle pour toute l'app (moteur, écrans, invitation). Pur, sans dépendance.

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
