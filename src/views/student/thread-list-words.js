// @ts-check
// Les lignes du fil, dites à l'élève. Une partie est écrite à son nom (« Nadia a rejoint le suivi de Samuel. »), pour que le coach la lise
// aussi : dans son propre téléphone, elle lui parle (« Tu as rejoint… », EL1-30). Le miroir de views/coach/event-words.js. Rien n'est
// réécrit dans les données : que l'affichage.
import { deNom } from "../../lib/elision.js";
import { ALERT_LABELS } from "../../engine/alerts.js";

const esc = (/** @type {string} */ s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Une ligne automatique, telle que l'élève la lit. @param {string} text @param {string} first son prénom @param {string} [coach] celui de son coach */
export function eventForStudent(text, first, coach = "") {
  if (!text) return text;
  const re = (/** @type {string} */ s, flags = "u") => new RegExp(s, flags);
  // Écrit quand le coach s'appelait encore « samuel » (RC1-33) : son prénom d'aujourd'hui.
  const low = coach.toLowerCase();
  if (low !== coach && text.includes(low)) text = text.replace(re(`(^|(?:de|par|avec|à) |d')${esc(low)}(?![\\p{L}\\p{N}])`, "gu"), `$1${coach}`);
  if (!first || !text.includes(first)) return text;
  const n = esc(first), of = esc(deNom(first));
  /** @type {[RegExp, string][]} */
  const says = [
    [re(`^${n} a rejoint le suivi `), "Tu as rejoint le suivi "],
    [re(`^${n} a arrêté son suivi`), "Tu as arrêté ton suivi"],
    [re(`^${n} reprend son suivi`), "Tu reprends ton suivi"],
    [re(`^${n} n'a plus mal `), "Tu n'as plus mal "],
    [re(`^${n} ne va pas encore bien depuis son `), "Tu ne vas pas encore bien depuis ton "],
    [re(`^${n} a eu le feu vert `), "Tu as eu le feu vert "],
    [re(`^${n} n'a pas encore vu de médecin`), "Tu n'as pas encore vu de médecin"],
    [re(`^${n} dit en avoir parlé à `), "Tu en as parlé à "],
    [re(`^${n} ne sait pas dire lequel`), "Tu ne sais pas dire lequel"],
    [re(`^${n} précise : `), "Tu précises : "],
    [re(`^${n} a corrigé sa `), "Tu as corrigé ta "],
    [re(`^${n} a remis sa séance `), "Tu as remis ta séance "],
    [re(`^${n} a fait examiner s(?=on |a |es )`), "Tu as fait examiner t"],
    [re(`^Alerte retirée par ${n} : `), "Tu as retiré l'alerte : "],
    [re(`^Feu vert médical ${of} `), "Feu vert médical "],
  ];
  // « Léa a déplacé la séance B » : l'élève et le coach portent le même prénom, on ne sait pas qui parle. On n'y touche pas.
  if (first !== coach) says.push([re(`^${n} a (?=déplacé |remis )`), "Tu as "]);
  const hit = says.find(([r]) => r.test(text));
  return (hit ? text.replace(hit[0], hit[1]) : text)
    .replace(re(` l'a noté : ${n} en a parlé à `), " l'a noté : tu en as parlé à ").replace(re(`(était une erreur), dit ${n}\\.$`), "$1.").replace(re(` Note ${of} : «`), " Ta note : «")
    .replace(/, et ménage encore cette zone : elle rejoint ses zones à ménager\.$/, ", et tu ménages encore cette zone : elle rejoint tes zones à ménager.").replace(/, et peut reprendre\./, ", et tu peux reprendre.")
    .replace(/ Son message reste ici\.$/, " Ton message reste ici.");
}

const KNOWN = new Set(/** @type {string[]} */ (Object.values(ALERT_LABELS)));
/**
 * « À propos de : … », pour une alerte. Le coach a répondu depuis une carte : le message en porte le titre, écrit pour lui (« Nadia a mal au
 * bas du dos (6/10) »). Chez l'élève : « ta douleur au bas du dos (6/10) », et « ta santé » pour le reste (questionnaire, malaise, feu vert).
 * @param {unknown} label
 */
export function alertForStudent(label) {
  const lbl = String(label || "").trim();
  if (!lbl) return "";
  if (KNOWN.has(lbl) || /^Douleur /.test(lbl)) return lbl[0].toLowerCase() + lbl.slice(1);
  const pain = /^.+? (?:a (?:eu )?mal|: douleur) (.+)$/u.exec(lbl);
  return pain ? `ta douleur ${pain[1]}` : /perd du poids/.test(lbl) ? "ton poids" : "ta santé";
}
