// @ts-check
// Les lignes automatiques du fil (« Nouveau programme de Samuel… à ta prochaine séance ») s'écrivent pour l'élève : c'est son app. Chez le
// coach, la même ligne parle au coach (« Programme donné… à sa prochaine séance »). Rien n'est réécrit dans les données : que l'affichage.
import { deNom, queNom } from "../../lib/elision.js";

const esc = (/** @type {string} */ s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Fin d'un mot, accents compris (« José » finit par une lettre que `\b` ne voit pas). */
const END = "(?![\\p{L}\\p{N}])";

/** Ce qui se dit à l'élève (« ta prochaine séance »), dit au coach. @param {string} s */
const his = s => s.replace(/\bta (prochaine séance|séance|fiche|forme|journée type)\b/g, "sa $1").replace(/ Elle est dans Nutrition\.$/, "").replace(/\bton (prochain programme|programme|objectif|app|suivi)\b/g, "son $1").replace(/\btes (séances|charges|repères)\b/g, "ses $1")
  .replace(/\bde ton côté/g, "de son côté").replace(/, quand tu veux\)/g, ", jours libres)").replace(/\blui est transmise/, "t'est transmise").replace(/ Une douleur plus légère t'inquiète \?[^.]*\./, "")
  .replace(/ pour ce que tu as déjà noté/, " pour ce qui est déjà noté");

/** Ce que le coach a ajusté ce jour-là, à la suite : trois lignes au plus, puis combien il en reste. @param {string[]} lines */
const what = lines => { const n = lines.length > 3 ? 2 : lines.length; return [...lines.slice(0, n), ...(lines.length > n ? [`Et ${lines.length - n} autres changements`] : [])].map(l => ` ${l}.`).join(""); };

/**
 * Une ligne automatique, telle que le coach la lit. @param {string} text @param {string} coach son prénom @param {string} first celui de l'élève
 * @param {{ lines?: string[] }|null} [change] ce qui change dans le programme : l'élève l'ouvre d'un geste, le coach le relit ici
 */
export function eventForCoach(text, coach, first, change) {
  if (!text || !coach) return text;
  if (change && change.lines && change.lines.length) return eventForCoach(text, coach, first) + what(change.lines);
  const c = esc(coach), of = esc(deNom(coach)), re = (/** @type {string} */ s, flags = "u") => new RegExp(s, flags);
  if (re(` a rejoint le suivi ${of}\\.$`).test(text)) return text.replace(re(` le suivi ${of}\\.$`), " ton suivi.");
  /** @type {[RegExp, string][]} */
  const says = [
    [re(`^Nouveau programme ${of} : `), "Programme donné : "],
    [re(`^Ton programme a été modifié par ${c} : `), "Tu as modifié son programme : "],
    [re(`^Programme mis à jour par ${c} : `), "Programme mis à jour : "],
    [/^Ton prochain programme \(/, "Son prochain programme ("],
    [re(`^${c} te remet ton programme d'avant : `), "Tu lui remets son programme d'avant : "],
    [re(`^${c} a (?=ajusté|mis|repris|changé|retiré|validé|déplacé|remis|écrit)`), "Tu as "],
    [re(`^${c} l'a noté : `), "Tu l'as noté : "],
    [/^La série de plus est annulée/, "Tu as annulé la série de plus"],
  ];
  const hit = says.find(([r]) => r.test(text));
  if (!hit && !re(`(?:validée?|annulée?|notée?|retirée?|prolongé de 4 semaines) par ${c}${END}`).test(text)) return text;
  const mine = (hit ? text.replace(hit[0], hit[1]) : text)
    .replace(/ Tu le reprends à ta prochaine séance/, " Reprise à sa prochaine séance").replace(/, là où tu en étais/, `, là où ${first} en était`)
    .replace(/ Ce que tu avais noté dans ton app est gardé\./, ` Ce ${queNom(first)} avait noté est gardé.`)
    .replace(re(` ${c} l'a ajusté depuis\\.`), " Tu l'as ajusté depuis.").replace(re(` (notée?) par ${c}${END}`), " $1 par toi").replace(re(` par ${c}${END}`), "").replace(re(` avec ${c}${END}`, "gu"), " avec toi");
  return his(mine).replace(`dis-le à ${coach}`, "corrige-le");
}
