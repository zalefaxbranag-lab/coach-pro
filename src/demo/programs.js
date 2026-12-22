// @ts-check
/**
 * Programmes du coach de la démo (« Mes programmes ») : trois programmes à lui, bâtis à partir de modèles de la
 * bibliothèque (comme « Dupliquer pour l'adapter ») : son nom de programme, sa durée, son niveau, ses notes et ses
 * consignes de séance. Les séances, blocs et exercices (et leurs ids) restent ceux du modèle : la simulation ne change
 * pas, seuls les textes changent. Neuf élèves sur dix-huit en suivent une copie (`template` de la persona).
 * Textes au tutoiement, sans le prénom du coach (il peut en changer) et sans le genrer.
 * Purs et déterministes : mêmes `today` et `tz` → mêmes programmes.
 */
import { getTemplate } from "../domain/templates.js";
import { repairProgram } from "../domain/program.js";
import { at, shift } from "../engine/util.js";

/** @typedef {import("../lib/types.js").Program} Program */
/**
 * from : modèle de la bibliothèque de départ ; ago, h, m : dernière modification (jours avant aujourd'hui, heure) ;
 * sessions : notes de chaque séance, dans l'ordre (texte vide : sans note).
 * @typedef {{ id:string, from:string, name:string, goal:Program["goal"], level:Program["level"], weeks:number, version:number,
 *   ago:number, h:number, m:number, notes:string, sessions:string[] }} CoachProgramSpec
 */

/** @type {CoachProgramSpec[]} */
const SPECS = [
  {
    id: "prg_coach_fullbody", from: "tpl-fullbody-debutant", name: "Full body progressif",
    goal: "remise_en_forme", level: "complet", weeks: 12, version: 3, ago: 96, h: 21, m: 10,
    notes: "Trois séances par semaine, avec un jour de repos entre deux. Avant chaque séance : 5 minutes de vélo ou de rameur, "
      + "puis la mobilité prévue. Garde 2 répétitions en réserve sur chaque série. Quand tu atteins le haut de la fourchette "
      + "sur toutes les séries, ajoute un peu de charge la fois suivante. Note tes charges : je m'en sers pour ajuster la suite.",
    sessions: [
      "Squat goblet : talons au sol, descends en contrôlant. Si un genou tire, réduis l'amplitude et dis-le-moi.",
      "Presse : pieds à largeur de hanches, garde les genoux un peu pliés en haut. Fentes : petit pas, buste droit.",
      "Soulevé de terre roumain : dos plat, les haltères frôlent les cuisses. Arrête la descente quand l'arrière des cuisses tire.",
    ],
  },
  {
    id: "prg_coach_hautbas", from: "tpl-haut-bas", name: "Haut / Bas 4 jours",
    goal: "prise_de_muscle", level: "complet", weeks: 12, version: 2, ago: 103, h: 20, m: 35,
    notes: "Quatre séances par semaine : deux pour le haut du corps, deux pour le bas. Les séances A sont lourdes, les séances B "
      + "misent sur le volume. Repos de 2 à 3 minutes sur les gros exercices. Ajoute de la charge quand toutes tes séries "
      + "atteignent le haut de la fourchette. Dors au moins 7 heures et mange assez de protéines : c'est là que tu progresses.",
    sessions: [
      "Développé couché : 2 séries d'approche légères avant tes séries de travail. Omoplates serrées, pieds bien ancrés au sol.",
      "Squat : 2 séries d'approche avant les séries lourdes. Descends aussi bas que ta mobilité le permet, dos neutre.",
      "Charges moyennes, descente contrôlée en 2 à 3 secondes. Garde toute l'amplitude jusqu'à la fin des supersets.",
      "Soulevé de terre : repose la barre au sol à chaque répétition. Dos plat du début à la fin.",
    ],
  },
  {
    id: "prg_coach_forme", from: "tpl-reprise-douce", name: "Forme et équilibre",
    goal: "sante_bien_etre", level: "essentiel", weeks: 10, version: 2, ago: 117, h: 18, m: 50,
    notes: "Deux séances par semaine, sans te presser : tu dois pouvoir parler pendant l'effort. Une gêne qui ne passe pas : "
      + "arrête l'exercice et préviens-moi. Les autres jours, marche 20 à 30 minutes.",
    sessions: [
      "Garde une chaise stable et un mur à portée de main. Fais une pause dès que tu en as besoin, et bois un peu d'eau.",
      "Pour l'équilibre, regarde un point fixe devant toi. Fais la marche dehors si le temps le permet.",
    ],
  },
];

/** Ids des programmes du coach de la démo. */
export const COACH_PROGRAM_IDS = SPECS.map(s => s.id);

/**
 * Mémo du dernier jeu construit (même jour, même fuseau) : un cache de fonction pure, qui ne change jamais le résultat.
 * Il évite de refaire à chaque démo les programmes et leur première copie (`cloneForClient` garde le modèle réparé par
 * objet modèle, comme pour la bibliothèque).
 * @type {{ key:string, list:Program[] }}
 */
let MEMO = { key: "", list: [] };

/**
 * Les trois programmes du coach, datés par rapport à `today` (fuseau `tz`) : modifiés pour la dernière fois avant
 * l'arrivée de leurs premiers élèves. Mêmes objets d'un appel à l'autre pour le même jour et le même fuseau : ne pas
 * les modifier, et ne mettre dans un monde rendu que des copies (`copyProgram`).
 * @param {string} today @param {string} tz @returns {readonly Program[]}
 */
export function coachPrograms(today, tz) {
  const key = `${today}|${tz}`;
  if (MEMO.key !== key) MEMO = { key, list: build(today, tz) };
  return MEMO.list;
}

/** Copie profonde d'un programme (pour le monde rendu). @param {Program} p @returns {Program} */
export const copyProgram = p => JSON.parse(JSON.stringify(p));

/** @param {string} today @param {string} tz @returns {Program[]} */
function build(today, tz) {
  /** @type {Program[]} */
  const out = [];
  for (const s of SPECS) {
    const t = getTemplate(s.from);
    if (!t) continue;
    /** @type {Program} */
    const base = JSON.parse(JSON.stringify(t));
    const sessions = base.sessions.map((x, i) => {
      const note = s.sessions[i];
      if (note === undefined) return x;
      const { notes, ...rest } = x;
      return note ? { ...rest, notes: note } : rest;
    });
    out.push(repairProgram({
      ...base, id: s.id, name: s.name, goal: s.goal, level: s.level, weeks: s.weeks, notes: s.notes, sessions,
      source: { kind: "bibliotheque", title: t.name }, version: s.version, updatedAt: at(shift(today, -s.ago), s.h, s.m, tz),
    }));
  }
  return out;
}
