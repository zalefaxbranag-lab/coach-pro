// @ts-check
/* Numéros de téléphone : lus comme les gens les écrivent (« 06 12 34 56 78 », « +41 79 123 45 67 », « 0032 470… »),
   gardés sur l'appareil, et mis au bon format pour appeler, écrire un SMS ou ouvrir la bonne conversation WhatsApp.
   Rien n'est deviné : pas assez de chiffres → refusé ; pays pas sûr → WhatsApp s'ouvre sans numéro, jamais chez un inconnu. */

/** Espace insécable : un numéro ne se coupe jamais en deux lignes. */
const NB = "\u00a0";

/**
 * Indicatif du pays, d'après le fuseau. L'outre-mer s'écrit comme la France : le début du numéro dit l'île (`OVERSEAS`).
 * @type {Record<string, string>}
 */
const CODE_OF = {
  "Europe/Paris": "33", "Indian/Reunion": "33", "Indian/Mayotte": "33", "America/Martinique": "33", "America/Guadeloupe": "33", "America/Cayenne": "33",
  "Europe/Brussels": "32", "Europe/Zurich": "41", "Europe/Luxembourg": "352", "Europe/Monaco": "377", "Europe/London": "44",
  "Europe/Madrid": "34", "Europe/Rome": "39", "Europe/Berlin": "49", "Europe/Lisbon": "351",
  "America/Toronto": "1", "America/Montreal": "1", "America/New_York": "1",
  "Africa/Casablanca": "212", "Africa/Algiers": "213", "Africa/Tunis": "216", "Africa/Dakar": "221", "Africa/Abidjan": "225", "Pacific/Noumea": "687", "Pacific/Tahiti": "689",
};
/** Début d'un numéro d'outre-mer écrit à la française → son indicatif. @type {[RegExp, string][]} */
const OVERSEAS = [[/^0(?:262|269|69[23]|639(?!98))/, "262"], [/^0(?:590|69[01])/, "590"], [/^0(?:594|694)/, "594"], [/^0(?:596|69[67])/, "596"]];
/** Les indicatifs qui s'écrivent à la française. */
const FRENCH = ["33", ...new Set(OVERSEAS.map(x => x[1]))];
/** Indicatifs connus, du plus long au plus court (pour écrire « +352 621… » et pas « +35 262… »). */
const CODES = [...new Set([...Object.values(CODE_OF), ...FRENCH])].sort((a, b) => b.length - a.length || a.localeCompare(b));

/** Numéros de fiction (06 39 98 xx xx, réservés par l'Arcep) : ceux de la démo. Personne au bout, donc aucune conversation à ouvrir. @param {string|null|undefined} p */
export const isFictional = p => typeof p === "string" && /^(?:0|\+33)63998\d{4}$/.test(p);
/** Le énième numéro de fiction. @param {number} n */
export const fictionalPhone = n => `063998${String(Math.abs(Math.trunc(n)) % 10000).padStart(4, "0")}`;

/**
 * Un numéro tapé ou collé, remis au propre : « 0612345678 » (écriture du pays) ou « +41791234567 » ; null s'il n'en est
 * pas un (lettres, trop court, trop long). « +33 (0)6… » se lit « +336… ».
 * @param {unknown} raw @returns {string|null}
 */
export function cleanPhone(raw) {
  const s = String(raw ?? "").normalize("NFKC").replace(/\(0\)/g, "").trim();
  if (!s || !/^[+\d][\d\s().\-\u2010-\u2015/]*$/.test(s)) return null;
  let d = s.replace(/\D/g, "");
  const abroad = s.startsWith("+") || d.startsWith("00");
  if (abroad) {
    d = d.replace(/^00/, "").replace(/^330(?=\d{9}$)/, "33");
    if (d.length < 8 || d.length > 15 || d.startsWith("0")) return null;
    return d.startsWith("33") && d.length !== 11 ? null : `+${d}`;
  }
  // Écriture du pays : dix chiffres en France, en Suisse, au Maroc, au Canada ; neuf pour un fixe belge ; huit ou neuf au Luxembourg, en Espagne.
  if (d.length < 8 || d.length > 10) return null;
  if (/^0[1-7]/.test(d) && d.length !== 10 && !(d.length === 9 && /^0[1-5]/.test(d))) return null;
  return d;
}

/** Comment un mobile se découpe après l'indicatif (« +41 79 123 45 67 ») ; ailleurs, par deux. @type {Record<string, number[]>} */
const GROUPS = { "41": [2, 3, 2, 2], "32": [3, 2, 2, 2], "352": [3, 3, 3], "1": [3, 3, 4] };
/** « 06 12 34 56 78 », « +41 79 123 45 67 » : lisible, d'un seul tenant. @param {string|null|undefined} p numéro déjà propre */
export function showPhone(p) {
  if (!p) return "";
  /** Coupé comme on l'écrit là-bas. @param {string} d @param {number[]} sizes */
  const cut = (d, sizes) => { let at = 0; return sizes.map(n => d.slice(at, (at += n))).join(NB); };
  /** Par deux depuis la fin (« 6 12 34 56 78 »). @param {string} d */
  const pairs = d => (d.length % 2 ? `${d[0]}${NB}` : "") + (d.slice(d.length % 2).match(/../g) || []).join(NB);
  if (!p.startsWith("+")) return p.length === 10 && p.startsWith("0") ? pairs(p) : (p.match(/.{1,3}/g) || []).join(NB);
  const code = CODES.find(c => p.startsWith(`+${c}`));
  if (!code) return p;
  const d = p.slice(code.length + 1), sizes = GROUPS[code];
  return `+${code}${NB}${sizes && sizes.reduce((a, b) => a + b, 0) === d.length ? cut(d, sizes) : pairs(d)}`;
}

/** Pays où le « 0 » du début fait partie du numéro (Italie, Côte d'Ivoire). */
const KEEP_ZERO = new Set(["39", "225"]);
/** Pays où ce « 0 » remplace l'indicatif quand on écrit de chez soi. */
const TRUNK_ZERO = new Set(["33", "32", "41", "212", "213"]);

/** Indicatif du pays d'un fuseau, « » s'il n'est pas connu. @param {string|null|undefined} tz */
export const codeOfTz = tz => (tz && CODE_OF[tz]) || "";
/** Indicatif écrit au début d'un numéro (« 33 » pour l'outre-mer aussi), « » s'il n'y en a pas. @param {string|null|undefined} p */
export function codeIn(p) {
  const c = p ? CODES.find(x => p.startsWith(`+${x}`)) || "" : "";
  return FRENCH.includes(c) ? "33" : c;
}
/**
 * Le pays où un numéro écrit sans indicatif se compose : celui du numéro du coach s'il l'a écrit avec (« +41… »), sinon
 * celui du téléphone quand le monde est d'accord. Sinon « », on ne sait pas : un coach français en vacances au Maroc, où
 * « 06 12 34 56 78 » est le numéro de quelqu'un d'autre. @param {string|null|undefined} mine @param {string|undefined} worldTz @param {string|undefined} phoneTz
 */
export const homeCode = (mine, worldTz, phoneTz) => codeIn(mine) || (codeOfTz(worldTz) === codeOfTz(phoneTz) ? codeOfTz(phoneTz) : "");

/**
 * Chiffres au format international, sans « + » (« 33612345678 »), pour WhatsApp ; « » si le numéro est écrit sans
 * indicatif et que le pays n'est pas connu. @param {string} p @param {string} [code] pays où il se compose sans (`homeCode`)
 */
export function worldDigits(p, code = "33") {
  if (p.startsWith("+")) return p.slice(1);
  if (!code) return "";
  const far = code === "33" ? OVERSEAS.find(([re]) => re.test(p)) : null;
  return `${far ? far[1] : code}${KEEP_ZERO.has(code) ? p : p.replace(/^0/, "")}`;
}
/** Le numéro à donner à quelqu'un d'autre : avec son indicatif quand le pays est connu, sinon tel quel. @param {string} p @param {string} [code] */
export const worldPhone = (p, code) => { const d = worldDigits(p, code); return d ? `+${d}` : p; };
/** Un numéro du pays où l'on est, écrit comme chez soi (« +33612345678 » → « 0612345678 ») ; les autres tels quels. @param {string} p @param {string} [code] */
export function homePhone(p, code = "33") {
  if (!TRUNK_ZERO.has(code)) return p;
  const c = (code === "33" ? FRENCH : [code]).find(x => p.startsWith(`+${x}`));
  return c ? cleanPhone(`0${p.slice(c.length + 1)}`) || p : p;
}
/** L'exemple montré dans un champ vide : avec l'indicatif hors de France (il évite tout malentendu ensuite). @param {string|null|undefined} tz */
export const phoneExample = tz => { const c = codeOfTz(tz); return !c || c === "33" ? "06 12 34 56 78" : `+${c}…`; };

/** Le numéro noté sur une fiche (élève ou coach), propre, ou null. @param {{ phone?: unknown }|null|undefined} x */
export const phoneOf = x => (x ? cleanPhone(x.phone) : null);
/** Le vrai numéro du coach : celui de la démo (fictif) n'en est pas un. @param {{ phone?: unknown }|null|undefined} x */
export const ownPhone = x => { const p = phoneOf(x); return isFictional(p) ? null : p; };
/** Ce qui est tapé peut s'enregistrer : rien, ou un numéro complet. @param {string} raw */
export const phoneOk = raw => !String(raw ?? "").trim() || !!cleanPhone(raw);

/** Le numéro sans ce qui change selon l'écriture : ni indicatif, ni « 0 » du début. @param {string} s */
const bareDigits = s => {
  const d = s.replace(/\D/g, "");
  if (!s.startsWith("+") && !d.startsWith("00")) return d.replace(/^0/, "");
  const far = d.replace(/^00/, ""), code = CODES.find(c => far.startsWith(c)) || "";
  return far.slice(code.length).replace(/^0/, "");
};
/**
 * « Qui vient de m'appeler ? » : ce qui est cherché est le numéro de cette personne, entier ou en partie (quatre chiffres au
 * moins), quelle que soit l'écriture (« 06 39 98 01 23 », « +33 6 39… », « 01 23 »). @param {string|null|undefined} p @param {unknown} typed
 */
export function phoneMatches(p, typed) {
  const s = String(typed ?? "").normalize("NFKC").trim(), d = s.replace(/\D/g, "");
  if (!p || d.length < 4 || !/^[+\d][\d\s().\-\u2010-\u2015/]*$/.test(s)) return false;
  const bare = bareDigits(s.replace(/\(0\)/g, ""));
  return p.replace(/\D/g, "").includes(d) || (bare.length >= 4 && bareDigits(p).includes(bare));
}

/** Appeler. @param {string} p */
export const telHref = p => `tel:${p}`;
/** SMS déjà écrit ; sans numéro, le destinataire se choisit dans l'app qui s'ouvre. `?&body=` marche sur iPhone et sur Android. @param {string} text @param {string|null} [p] */
export const smsHref = (text, p) => `sms:${p || ""}?&body=${encodeURIComponent(text)}`;
/** WhatsApp, message déjà écrit : la conversation de ce numéro, sinon le choix du contact (sans numéro, numéro de démo, pays inconnu). @param {string} text @param {string|null} [p] @param {string} [code] `homeCode` */
export const whatsappHref = (text, p, code) => `https://wa.me/${p && !isFictional(p) ? worldDigits(p, code) : ""}?text=${encodeURIComponent(text)}`;

/** Chiffres après l'indicatif, au plus : au-delà, c'est autre chose (le prix qui suit). @type {Record<string, number>} */
const LONGEST = { "33": 9, "262": 9, "590": 9, "594": 9, "596": 9, "32": 9, "41": 9, "352": 9, "377": 9, "44": 10, "34": 9, "39": 10, "49": 11, "351": 9, "1": 10, "212": 9, "213": 9, "216": 8, "221": 9, "225": 10, "687": 6, "689": 8 };
/** « +41 79 123 45 67 120 » → « +41 79 123 45 67 » : coupé à l'espace où le numéro est complet. @param {string} s */
function trimAbroad(s) {
  const d = s.replace(/\D/g, "").replace(/^00/, ""), code = CODES.find(c => d.startsWith(c)), extra = d.length - (code ? code.length + LONGEST[code] : 15);
  let left = extra, i = s.length;
  if (left <= 0) return s;
  while (i > 0 && (left > 0 || /\d/.test(s[i - 1]) && /\d/.test(s[i] || ""))) if (/\d/.test(s[--i])) left--;
  return s.slice(0, i).replace(/\D+$/, "");
}
/** Un numéro dans une ligne de texte (« Nadia 06 12 34 56 78 120 € ») : lui, et la ligne sans lui. @param {string} line @returns {{ phone: string, rest: string }|null} */
export function phoneIn(line) {
  const sep = "[\\s.\\-/\\u00a0\\u202f]*";
  // Français d'abord (dix chiffres, pas un de plus : le prix qui suit n'est pas mangé), puis tout numéro écrit avec son
  // indicatif, puis un numéro du pays découpé autrement (« 079 123 45 67 »).
  const fr = new RegExp(`(?<!\\d)(?:(?:\\+|00)${sep}33${sep}(?:\\(0\\))?${sep}[1-9]|0[1-9])(?:${sep}\\d{2}){4}(?!\\d)`);
  const near = new RegExp(`(?<!\\d)0[1-9](?:${sep}\\d){7,8}(?!\\d)`);
  const abroad = fr.test(line) ? null : /(?<!\d)(?:\+|00)\s?\d[\d\s.\-/()\u00a0\u202f]{6,24}\d(?!\d)/.exec(line);
  const m = abroad || fr.exec(line) || near.exec(line);
  const found = m ? (abroad ? trimAbroad(m[0]) : m[0]) : "", phone = cleanPhone(found);
  return m && phone ? { phone, rest: `${line.slice(0, m.index)} ${line.slice(m.index + found.length)}` } : null;
}
