// @ts-check
/**
 * Taille et année de naissance tapées comme on les dit : « 168 », « 1,68 », « 1m68 », « 168 cm » ; « 1992 », « 12/05/1992 »,
 * « 34 ans ». Rien n'est deviné : « 92 » (une année ? un âge ?) n'est pas lu, l'écran demande quatre chiffres. Pur.
 */

/** @param {unknown} v @returns {string} */
const flat = v => String(v ?? "").toLowerCase().replace(/[\s\u00a0\u202f]+/g, " ").replace(/,/g, ".").trim();

/** Taille en centimètres entiers (100 à 250), ou null. @param {unknown} v @returns {number|null} */
export function readHeight(v) {
  const s = flat(v);
  const cm = /^(\d{3})(?:\.(\d))? ?(?:cm|centim[eè]tres?)?$/.exec(s);
  const m = /^([12]) ?(?:\. ?(\d{1,2})|m(?:[eè]tres?)? ?(\d{1,2})?) ?(?:m|cm)?$/.exec(s);
  const n = cm ? Math.round(Number(`${cm[1]}.${cm[2] || 0}`)) : m ? Number(m[1]) * 100 + Number((m[2] || m[3] || "").padEnd(2, "0")) : NaN;
  return n >= 100 && n <= 250 ? n : null;
}

/** Année de naissance (1920 à 2015), ou null. @param {unknown} v @param {string} today jour « AAAA-MM-JJ », pour « 34 ans » @returns {number|null} */
export function readYear(v, today) {
  const s = flat(v), age = /^(\d{1,2}) ?ans?$/.exec(s), all = s.match(/(?<!\d)(?:19|20)\d{2}(?!\d)/g) || [];
  const n = age ? Number(today.slice(0, 4)) - Number(age[1]) : all.length === 1 ? Number(all[0]) : NaN;
  return n >= 1920 && n <= 2015 ? n : null;
}
