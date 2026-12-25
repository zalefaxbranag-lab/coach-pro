// @ts-check
/* Un lien écrit dans un message, un mot ou une consigne (vidéo, visio, paiement) : trouvé tel qu'il est écrit. Pur. */

/** Fins d'adresse admises sans « https:// » ni « www. », et seulement suivies d'un chemin (« youtu.be/abc ») : « 3.5/10 » n'est pas un lien. */
const ENDS = "com|fr|be|me|net|org|io|app|co|eu|ch|ca|lu|tv|gg|ly|gl|link|page|site|shop|fit|coach|studio|video|us|uk|de|es|it|pt|nl|to|fm";
const LINK = new RegExp(`(?:https?://|(?<![\\p{L}\\p{N}@./_-])www\\.)[^\\s<>"«»]+|(?<![\\p{L}\\p{N}@./_-])(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\\.)+(?:${ENDS})/[^\\s<>"«»]+`, "giu");
/** Ponctuation de la phrase, pas du lien. */
const TAIL = /[.,;:!?…'’*\]}]$/;

/** Le lien sans ce que la phrase y a collé : « (https://exemple.fr/a). » @param {string} s */
function trimmed(s) {
  for (;;) {
    if (TAIL.test(s)) s = s.slice(0, -1);
    else if (s.endsWith(")") && s.split(")").length > s.split("(").length) s = s.slice(0, -1);
    else return s;
  }
}
/** L'adresse à ouvrir, "" si ce n'en est pas une. Jamais autre chose que http(s), jamais un nom caché devant une autre adresse (« banque.fr@… »). @param {string} s */
function hrefOf(s) {
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    return /^https?:$/.test(u.protocol) && !u.username && !u.password && /^[^.].*\.[^.]{2,}$/.test(u.hostname) ? u.href : "";
  } catch { return ""; }
}
/**
 * Le texte en morceaux : les mots, et les liens. Rien n'est changé ni perdu : mis bout à bout, les morceaux redonnent le texte.
 * @param {unknown} text @returns {(string|{ text: string, href: string })[]}
 */
export function linkParts(text) {
  const s = typeof text === "string" ? text : "";
  if (!/https?:|www\.|\.[a-z]{2,6}\//i.test(s)) return s ? [s] : [];
  /** @type {(string|{ text: string, href: string })[]} */ const out = [];
  let at = 0;
  for (const m of s.matchAll(LINK)) {
    const word = trimmed(m[0]), href = hrefOf(word), i = /** @type {number} */ (m.index);
    if (!href) continue;
    if (i > at) out.push(s.slice(at, i));
    out.push({ text: word, href });
    at = i + word.length;
  }
  if (at < s.length) out.push(s.slice(at));
  return out;
}
