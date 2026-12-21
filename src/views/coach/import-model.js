// @ts-check
/**
 * Résultat d'un import (IA ou exemple) → brouillon de relecture, sans rien écrire dans le monde.
 * Contrat de src/ai/README.md : le programme renvoyé par `callAI("import")` n'est pas relié à la bibliothèque ;
 * il passe par `repairProgram(program, { linkExercises: true })` avant la relecture, donc avant tout enregistrement.
 * Les lignes que l'IA n'a pas comprises restent en texte, à leur place (`keepUnmapped`) : rien n'est perdu.
 * Garde-fou avant `keepUnmapped` (`restatedAs`) : une ligne « non comprise » que le programme reprend déjà (titre du
 * programme, titre de séance, ligne de planning, note) n'est pas gardée une seconde fois. Sinon elle tomberait au mauvais
 * endroit : le titre de la séance C deviendrait une consigne à la fin de la séance B. Une vraie ligne non comprise reste.
 */
import { repairProgram } from "../../domain/program.js";
import { normText } from "../../domain/exercises.js";
import { keepUnmapped } from "./editor-model.js";

/** @typedef {import("../../lib/types.js").Program} Program */
/** @typedef {import("../../lib/types.js").Session} Session */
/** @typedef {import("./import-review.js").Review} Review */
/** @typedef {'titre'|'seance'|'planning'|'notes'} Restated */

/** Jours de la semaine, en entier et abrégés (texte normalisé). */
const DAY_WORDS = new Set(["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche", "lun", "mar", "mer", "jeu", "ven", "sam", "dim"]);
/** Jour sans séance, dans une ligne de planning. */
const REST_WORDS = new Set(["repos", "off", "libre"]);
/** Premier mot d'une étiquette de séance (« Séance C », « Jour 2 »). */
const LABEL_WORDS = new Set(["seance", "jour", "entrainement", "workout", "day", "training", "wod"]);
/** Mots d'un titre de programme. */
const TITLE_WORDS = new Set(["programme", "plan", "cycle"]);
/** Mots autour d'une durée (« environ 50 min », « durée : 1 h 15 »). */
const AROUND_TIME = new Set(["environ", "env", "approx", "duree", "de", "en"]);
/** Une lettre ou un numéro (« C », « 2 »). @param {string|undefined} x */
const isMark = x => !!x && /^(?:[a-z]|\d{1,2})$/.test(x);
/** « J2 », « S1 ». @param {string|undefined} x */
const isShortLabel = x => !!x && /^[js]\d{1,2}$/.test(x);

/** Mots d'un texte normalisé (sans accents, sans ponctuation, en minuscules). @param {unknown} s */
const words = s => normText(s).split(" ").filter(Boolean);

/**
 * Retire la première occurrence de `part` (mots entiers) de `t`. null si `part` est vide ou absent.
 * @param {string[]} t @param {string[]} part @returns {string[]|null}
 */
function cut(t, part) {
  if (!part.length) return null;
  for (let i = 0; i + part.length <= t.length; i++) {
    if (part.every((x, k) => t[i + k] === x)) return [...t.slice(0, i), ...t.slice(i + part.length)];
  }
  return null;
}

/** Retire une étiquette de séance au début ou à la fin (« seance c », « jour 2 », « j2 »). @param {string[]} t */
function dropLabel(t) {
  if (t.length >= 2 && LABEL_WORDS.has(t[0]) && isMark(t[1])) return t.slice(2);
  if (isShortLabel(t[0])) return t.slice(1);
  const k = t.length;
  if (k >= 2 && LABEL_WORDS.has(t[k - 2]) && isMark(t[k - 1])) return t.slice(0, k - 2);
  if (isShortLabel(t[k - 1])) return t.slice(0, k - 1);
  return t;
}

/**
 * Durée d'un titre de séance, en minutes : « 50 min », « 90 minutes », « 1 h 15 », « 1h15 », « 75 » (texte normalisé).
 * null si ce n'est pas une durée. @param {string[]} t
 */
function minutesOf(t) {
  const s = t.filter(x => !AROUND_TIME.has(x)).join(" ");
  let m = /^(\d{1,3}) ?(?:min|mn|minutes?)?$/.exec(s);
  if (m) return Number(m[1]);
  m = /^(\d) ?h ?(\d{1,2})?(?: ?(?:min|mn))?$/.exec(s);
  return m ? Number(m[1]) * 60 + Number(m[2] || 0) : null;
}

/**
 * La ligne n'est que le titre du programme : elle contient son nom, et au plus quelques mots de plus
 * (« Programme de Karim »). Un nombre que le programme ne reprend pas (« 4 semaines » sans durée de cycle) la garde.
 * @param {string[]} t @param {Program} p
 */
function isTitle(t, p) {
  const name = words(p.name);
  const rest = cut(t, name);
  if (!rest || rest.length > 6) return false;
  // Nom d'un seul mot (« Force ») : trop courant pour reconnaître un titre sans le mot « programme » (ou « plan », « cycle »).
  if (name.length < 2 && rest.length && !rest.some(x => TITLE_WORDS.has(x))) return false;
  const sc = p.schedule;
  const perWeek = sc && sc.mode === "fixe" ? sc.days.length : sc && sc.mode === "souple" ? sc.perWeek : 0;
  for (let i = 0; i < rest.length; i++) {
    if (!/^\d+$/.test(rest[i])) continue;
    const n = Number(rest[i]), unit = rest[i + 1] || "";
    const known = /^(?:semaines?|sem)$/.test(unit) ? p.weeks === n
      : /^seances?$/.test(unit) ? n === p.sessions.length || n === perWeek
        : false;
    if (!known) return false;
  }
  return true;
}

/**
 * La ligne n'est qu'un titre de séance du programme : son nom, et au plus son thème, une étiquette (« Séance C ») et
 * sa durée (« (50 min) ») ; les tirets et la ponctuation ne comptent pas. Une autre durée que celle de la séance, ou un
 * mot de plus, la garde.
 * @param {string[]} t @param {Session} s
 */
function isSessionTitle(t, s) {
  let rest = cut(t, words(s.name));
  if (!rest) return false;
  const focus = words(s.focus);
  rest = (focus.length && cut(rest, focus)) || rest;
  rest = dropLabel(rest);
  if (!rest.length) return true;
  const mins = minutesOf(rest);
  if (mins === null) return false;
  return !(typeof s.minutes === "number" && s.minutes > 0 && Math.abs(s.minutes - mins) > 1);
}

/**
 * Ligne de planning : seulement des jours, ou des jours (ou plusieurs séances) avec des noms de séances et « Repos »
 * (« Lundi Mardi … Dimanche », « Séance A Séance C Repos Séance B … »). Un autre mot la garde (« Repos (marche 30 min) »).
 * @param {string[]} t @param {Program} p
 */
function isPlanning(t, p) {
  let rest = t;
  let named = 0;
  const names = p.sessions.map(s => words(s.name)).filter(n => n.length).sort((a, b) => b.length - a.length);
  for (const name of names) {
    for (let next = cut(rest, name); next; next = cut(rest, name)) { rest = next; named++; }
  }
  let days = 0;
  for (let i = 0; i < rest.length; i++) {
    const x = rest[i];
    if (DAY_WORDS.has(x)) { days++; continue; }
    // « Repos », une lettre de séance (« Lun : A ») ; un nombre seul (« 18 h ») garde la ligne.
    if (REST_WORDS.has(x) || /^[a-z]$/.test(x)) continue;
    if (LABEL_WORDS.has(x) && isMark(rest[i + 1])) { named++; i++; continue; }
    return false;
  }
  return days > 0 || named > 1;
}

/**
 * Textes libres que le programme reprend déjà : ses notes, celles des séances, les consignes.
 * @param {Program} p @returns {{ pieces: Set<string>, texts: string[] }}
 */
function freeTexts(p) {
  /** @type {string[]} */
  const all = [];
  if (p.notes) all.push(p.notes);
  for (const s of p.sessions) {
    if (s.notes) all.push(s.notes);
    for (const b of s.blocks) if (b.type === "texte" && b.text) all.push(b.text);
  }
  const pieces = new Set(all.flatMap(x => String(x).split("\n")).map(x => normText(x)).filter(Boolean));
  return { pieces, texts: all.map(x => ` ${normText(x)} `) };
}

/**
 * Ce que la ligne `line` reprend déjà du programme `p` (comparaison sans majuscules, sans accents, sans ponctuation),
 * ou null : c'est une vraie ligne non comprise, à garder. a) titre du programme ; b) titre de séance ; c) ligne de
 * planning ; d) ligne déjà dans les notes (une ligne de plus de 3 mots peut y être au milieu d'un paragraphe).
 * @param {Program} p @param {string} line @param {{ pieces: Set<string>, texts: string[] }} [free]
 * @returns {Restated|null}
 */
export function restatedAs(p, line, free = freeTexts(p)) {
  const t = words(line);
  if (!t.length) return null;
  const n = t.join(" ");
  if (free.pieces.has(n) || (t.length > 3 && free.texts.some(x => x.includes(` ${n} `)))) return "notes";
  if (p.sessions.some(s => isSessionTitle(t, s))) return "seance";
  if (isTitle(t, p)) return "titre";
  if (isPlanning(t, p)) return "planning";
  return null;
}

/**
 * Les lignes non comprises à garder en texte : sans celles que le programme reprend déjà (`restatedAs`).
 * @param {Program} p @param {string[]} unmapped @returns {string[]}
 */
export function stillUnmapped(p, unmapped) {
  const free = freeTexts(p);
  return unmapped.filter(l => !restatedAs(p, l, free));
}

/** Majuscule au début (« pompes » → « Pompes ») : l'IA recopie parfois le document en minuscules. @param {string} s */
const cap1 = s => (/^\p{Ll}/u.test(s) ? s.charAt(0).toLocaleUpperCase("fr") + s.slice(1) : s);

/** Noms d'exercices avec une majuscule au début ; même programme si rien ne change. @param {Program} p @returns {Program} */
function capitalized(p) {
  let changed = false;
  const sessions = p.sessions.map(s => ({
    ...s,
    blocks: s.blocks.map(b => ({
      ...b,
      items: b.items.map(it => {
        const name = typeof it.name === "string" ? cap1(it.name) : it.name;
        if (name === it.name) return it;
        changed = true;
        return { ...it, name };
      }),
    })),
  }));
  return changed ? { ...p, sessions } : p;
}

/**
 * @param {{ program: Program, lines?: unknown, unmapped?: unknown }} result résultat de `callAI("import")` ou de `sampleImport`
 * @param {'ia'|'exemple'} label @param {string} fileName
 * @returns {Review}
 */
export function importDraft(result, label, fileName) {
  const linked = capitalized(repairProgram(result.program, { linkExercises: true }));
  const lines = Array.isArray(result.lines) ? result.lines.filter(l => typeof l === "string") : [];
  const unmapped = Array.isArray(result.unmapped) ? result.unmapped.filter(l => typeof l === "string") : [];
  const { program, kept } = keepUnmapped(linked, lines, stillUnmapped(linked, unmapped));
  // Exercices reliés par leur nom à l'import : ceux dont le nom ne désigne pas l'exercice mot pour mot sont « à vérifier ».
  /** @type {Record<string, string>} */
  const auto = {};
  for (const s of program.sessions) for (const b of s.blocks) for (const it of b.items) if (it.exerciseId) auto[it.id] = it.exerciseId;
  return { draft: program, lines, kept, label, fileName, auto };
}
