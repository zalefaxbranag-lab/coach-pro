// @ts-check
/**
 * « C'est quoi un superset ? », « ça veut dire quoi, unilatéral ? », « Léa a écrit AMRAP, c'est quoi ? », « la différence entre une barre et un
 * haltère ? » : la définition du mot demandé (src/domain/sport-words.js), sans IA ni réseau, et seulement quand la question ne demande que ça.
 * « C'est quoi un bon échauffement ? », « c'est quoi cette machine ? », « c'est quoi mon max ? » demandent autre chose : rien.
 */
import { ALL_WORDS, SPORT_WORDS } from "../domain/sport-words.js";

/** @typedef {import("../domain/sport-words.js").SportWord} SportWord */

const FILL = "(?: (?:exactement|deja|donc|au juste|en fait|en gros|concretement|vraiment|ca|alors)(?![a-z']))*";
/** Demander ce qu'un mot veut dire. */
const ASKED = "(?:c'est quoi|qu'est[- ]ce que(?: c'est(?: que)?| ca veut dire| signifie)?|qu'est[- ]ce qu'(?=une?\\b)|que (?:veut dire|signifie)|ca (?:veut|veu|ve|veux) dire quoi|ca signifie quoi|veut dire quoi|ce que (?:veut dire|signifie|c'est(?: que)?)|ce qu'est|c'est[- ]a[- ]dire|definition|(?:connais|comprends?|comprend) pas|explique[rz]?(?:[- ]moi)?|a quoi ca ressemble|ca ressemble a quoi|kesako)";
/** « Le mot », « la technique », « un truc que Léa appelle »… devant le mot. */
const KIND = "(?:(?:le |la |l'|une? )?(?:mot|terme|truc|muscle|methode|technique|materiel|notion)s? (?:de |d'|du |que coach appelle |qu'on appelle )?)?";
/** Ni « ce », ni « cette », ni « mon » : la question porterait sur une chose précise. */
const ART = "(?:(?:une?|les?|la|des?|du) |[ld]')*";
const IN = "(?:dans|sur|de|pour) (?:mon |ma |le |la |mes |les |l')?(?:programme|seances?|plan|planning|fiche|app\\w*|exercices?|echauffement|sport|muscu\\w*)";
const TAIL = `(?: (?:${IN}|en (?:muscu\\w*|sport|francais|vrai|gros|clair|fait|salle)|exactement|deja|au juste|stp|svp|s'il te plait|merci|coach|au fait|pour (?:moi|les nuls|(?:une? )?debutante?)|du coup|alors|hein|concretement))*`;
/** « Léa a écrit… », « y a marqué… », « dans mon programme je vois… ». */
const SEEN = "(?:ecrit|mis|marque|note|indique|dit|parle(?: de| d')?|vois|voit|vu|lis|lu|appelle|programme|seance|fiche|a)";

const FRONT = new RegExp(`^(?:.*\\b)?${ASKED}${FILL} ?${KIND}${ART}(.{1,40}?)${TAIL}$`);
/** @param {string} seen */
const back = seen => new RegExp(`^(?:(?:et|mais|alors|dis|sinon|du coup) )*${seen}${KIND}${ART}(.{1,40}?)(?: ${IN})?,? (?:c'est|c|ca|cela|il|elle)? ?(?:quoi|veut dire quoi|veu dire quoi|signifie quoi|ressemble a quoi|kesako|c'est[- ]a[- ]dire)${FILL}${TAIL}$`);
const BACK = back(""), BACK_SEEN = back(`.*\\b${SEEN} (?!c'est|ca |quoi)`);
const WHERE = new RegExp(`^(?:.*\\b)?ou (?:sont|est|c'est|ca se trouve|se (?:trouve|situe)(?:nt)?)${FILL} ?${ART}(.{1,30}?)${TAIL}$`);
/** « Les ischios, c'est où ? » : `plainAsk` met la question devant (« ou les ischios c'est »). */
const WHERE_LAST = new RegExp(`^ou ${ART}(.{1,30}?) (?:c'est|ca se trouve|ca se situe|(?:il|elle|ils|elles) (?:est|sont)|est|sont)${FILL}${TAIL}$`);
const USE = new RegExp(`^(?:.*\\b)?(?:a quoi (?:ca )?ser(?:t|vent)|(?:ca|il|elle|c'est) (?:ser(?:t|vent) a|pour) quoi(?: faire)?)${FILL} ?${ART}(.{1,30}?)${TAIL}$`);
/** « Une poulie, ça sert à quoi ? », « le step c'est pour quoi faire ». */
const USE_LAST = new RegExp(`^(?:(?:et|mais|alors|dis|sinon|du coup) )*${KIND}${ART}(.{1,30}?) (?:a quoi (?:ca |il |elle )?ser(?:t|vent)|(?:ca |il |elle |ils |elles )?ser(?:t|vent) a quoi|(?:c'est )?pour quoi(?: faire)?)${FILL}${TAIL}$`);
const BETWEEN = new RegExp(`\\b(?:differences?|diff|dif|distinction) entre ${ART}(.{1,30}?) et ${ART}(.{1,30}?)${TAIL}$`);
const SAME = new RegExp(`^(?:(?:et|mais|est-ce que) )*${ART}(.{1,30}?) (?:et|ou) ${ART}(.{1,30}?) (?:c'est |ca veut dire )?(?:pareil|la meme chose|le meme truc|identique)${TAIL}$`);

/** @type {{ w: SportWord, re: RegExp }[]|null} */
let LIST = null;
const list = () => LIST || (LIST = ALL_WORDS.filter(w => w.re).map(w => ({ w, re: new RegExp(`^(?:${w.re})$`) })));

/** Le mot du dictionnaire dit exactement ainsi, ou null. @param {string|undefined} said @returns {SportWord|null} */
export function wordFor(said) {
  const s = String(said || "").trim();
  const hit = s ? list().find(x => x.re.test(s)) : null;
  return hit ? hit.w : null;
}

/** Les mots savants cités dans un message (« RDL, tempo 3-1-1 »), dans l'ordre ; pas les mots de base. @param {string} s texte prêt à lire @param {number} [max] @returns {SportWord[]} */
export function wordsIn(s, max = 2) {
  const w = String(s || "").replace(/[^a-z0-9%/' +-]/g, " ").split(/\s+/).filter(Boolean);
  /** @type {SportWord[]} */
  const out = [];
  for (let i = 0; i < w.length && out.length < max; i++) for (let n = Math.min(3, w.length - i); n > 0; n--) {
    const hit = n > 1 || (w[i].length > 2 && w[i] !== "pour") ? wordFor(w.slice(i, i + n).join(" ")) : null;
    if (!hit) continue;
    if (!SPORT_WORDS.includes(hit) && !hit.lean && !hit.body && !out.includes(hit)) out.push(hit);
    i += n - 1; break;
  }
  return out;
}

/**
 * Les mots dont la question demande la définition (un, ou deux pour une différence), ou null.
 * @param {string} s texte prêt à lire (`plainAsk`) @param {{ careful?: boolean }} [o] `careful` : pas les mots `lean` @returns {SportWord[]|null}
 */
export function wordsAsked(s, o = {}) {
  /** @param {SportWord|null} w */
  const ok = w => (w && !(o.careful && w.lean) ? w : null);
  const two = BETWEEN.exec(s) || SAME.exec(s);
  if (two) {
    const a = ok(wordFor(two[1])), b = ok(wordFor(two[2]));
    if (a && b && a !== b) return [a, b];
  }
  for (const re of [FRONT, BACK, BACK_SEEN]) { const m = re.exec(s), w = m ? ok(wordFor(m[1])) : null; if (w) return [w]; }
  const at = WHERE_LAST.exec(s) || WHERE.exec(s), where = at ? ok(wordFor(at[1])) : null;
  if (where && where.body) return [where];
  const by = USE_LAST.exec(s) || USE.exec(s), use = by ? ok(wordFor(by[1])) : null;
  return use && use.kit ? [use] : null;
}

/** « Un superset, ça sert à quoi ? », quand rien de mieux n'a répondu : le mot, ou null. @param {string} s texte prêt à lire @param {{ careful?: boolean }} [o] @returns {SportWord|null} */
export function wordUsed(s, o = {}) {
  const m = USE_LAST.exec(s) || USE.exec(s), w = m ? wordFor(m[1]) : null;
  return w && !(o.careful && w.lean) ? w : null;
}

/** Une définition prête à lire. @param {SportWord[]} words @returns {{ reply: string, go?: string }} */
export function sayWords(words) {
  if (words.length > 1) return { reply: words.map(w => `${w.word} : ${w.text.charAt(0).toLowerCase()}${w.text.slice(1)}`).join("\n") };
  return { reply: words[0].more ? `${words[0].text} ${words[0].more}` : words[0].text, ...(words[0].go ? { go: words[0].go } : {}) };
}
