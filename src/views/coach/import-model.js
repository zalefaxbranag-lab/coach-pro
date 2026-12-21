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
import { repairProgram, cleanProgramName, calmCaps, firstNamesIn } from "../../domain/program.js";
import { normText, getExercise } from "../../domain/exercises.js";
import { keepUnmapped } from "./editor-model.js";

/** @typedef {import("../../lib/types.js").Program} Program */
/** @typedef {import("../../lib/types.js").Session} Session */
/** @typedef {import("./import-review.js").Review} Review */
/** @typedef {'titre'|'seance'|'planning'|'notes'} Restated */
/** @typedef {import("../../lib/types.js").Item} Item */
/**
 * Charge prévue une semaine donnée (« S2 : 85 kg », « S3 : 80 % », « S4 : PDC ») ; `text` : la valeur écrite.
 * @typedef {{ pct?: number, kg?: number, bw?: boolean, text: string }} WeekLoad
 */
/**
 * Charges semaine par semaine lues dans les notes des exercices (CP-07) : semaines nommées (S2, S3…), semaines
 * allégées (« deload »), et pour chaque exercice (par id) sa charge de chaque semaine. `first` : première semaine du
 * document, celle des charges du programme (1 par défaut ; 5 pour un « Bloc 2 (S5 → S8) »).
 * @typedef {{ weeks: number[], deload: number[], items: Record<string, Record<string, WeekLoad>>, first?: number }} Weekly
 */
/**
 * Ce que le tri des notes a fait (CP-05, CP-06, CP-20) : `moved` remarques rangées dans les notes privées du coach,
 * `names` prénoms repérés (ligne « Client : … », titre), `title` titre d'origine quand le nom a été nettoyé,
 * `dropped` lignes d'en-tête de tableau retirées, `safety` consignes de sécurité réécrites en clair.
 * @typedef {{ moved: number, names: string[], title?: string, dropped: number, safety: number }} SortInfo
 */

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
  if (p.coachNotes) all.push(p.coachNotes);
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

/* ================= Notes d'un import : pour l'élève ou pour le coach (CP-05, CP-06, CP-07, CP-20) ================= */

/** Intitulés de colonnes d'un tableau (« S1 / S2 / S3 / S4 (deload) », « Exercice Séries Reps Repos »). */
const HEADER_WORDS = new Set(["sem", "semaine", "semaines", "deload", "decharge", "allegee", "repos", "notes", "note", "series",
  "serie", "sets", "reps", "rep", "repetitions", "charge", "charges", "kg", "tempo", "rir", "rpe", "exercice", "exercices", "exo",
  "exos", "consignes", "commentaires", "commentaire", "remarques", "duree", "recup", "recuperation"]);
/** Ligne « Client : Karim », « Élève : Julie » : le prénom d'un élève, jamais dans un modèle partagé. */
const CLIENT_LINE = /^\s*(?:client|cliente|élève|eleve|athlète|athlete|prénom|prenom)\s*:\s*(\S.*)$/iu;
/** Charge d'une semaine dans une note d'exercice : « S2 : 85 kg », « S4 (deload) : 70 % ». */
const WEEK_PART = /^\s*S(\d{1,2})\s*(?:\(([^)]*)\))?\s*:\s*(.+)$/iu;
/** Mots d'une semaine allégée. */
const DELOAD_WORDS = /deload|d[ée]charge|all[ée]g[ée]e|light|r[ée]cup/iu;
/** Zone nommée dans une consigne de douleur → « au genou », « à l'épaule » ; `f` : féminin (côté « droite »). */
const ZONE_AT = /** @type {Record<string, { at: string, f?: boolean }>} */ ({
  genou: { at: "au genou" }, genoux: { at: "aux genoux" }, dos: { at: "au dos" }, lombaires: { at: "aux lombaires" },
  epaule: { at: "à l'épaule", f: true }, epaules: { at: "aux épaules", f: true }, hanche: { at: "à la hanche", f: true },
  hanches: { at: "aux hanches", f: true }, cheville: { at: "à la cheville", f: true }, chevilles: { at: "aux chevilles", f: true },
  poignet: { at: "au poignet" }, poignets: { at: "aux poignets" }, coude: { at: "au coude" }, coudes: { at: "aux coudes" },
  nuque: { at: "à la nuque", f: true }, cou: { at: "au cou" }, pied: { at: "au pied" }, pieds: { at: "aux pieds" },
  mollet: { at: "au mollet" }, cuisse: { at: "à la cuisse", f: true }, tete: { at: "à la tête", f: true },
});
/** Abréviations courantes d'un coach, en clair pour l'élève (mot entier). */
const PLAIN_WORDS = /** @type {[RegExp, string][]} */ ([
  [/(^|[^\p{L}])[ée]chauf(?!\p{L})/giu, "$1échauffement"],
  [/(^|[^\p{L}])[ée]tir(?:e?mt|e?mts|ts)(?!\p{L})/giu, "$1étirements"],
  [/(^|[^\p{L}])tranquil(?!\p{L})/giu, "$1tranquille"],
  [/(^|[^\p{L}])dlr(?!\p{L})/giu, "$1douleur"],
  [/(^|[^\p{L}])qq(?!\p{L})/giu, "$1quelques"],
  [/(^|[^\p{L}])tjs(?!\p{L})/giu, "$1toujours"],
  [/(^|[^\p{L}])bcp(?!\p{L})/giu, "$1beaucoup"],
  // « si mal au dos » : à l'élève, en entier (« si tu as mal au dos »).
  [/^si\s+mal(?!\p{L})/iu, "si tu as mal"],
]);

/** Majuscule au début, sans rien changer d'autre. @param {string} s */
const capFirst = s => (s ? s.charAt(0).toLocaleUpperCase("fr") + s.slice(1) : s);

/**
 * Ligne d'en-tête de tableau : seulement des intitulés de colonnes (« S1 / S2 / S3 / S4 (deload) »). Rien à montrer.
 * @param {string} line
 */
export function isHeaderLine(line) {
  const t = words(line);
  return t.length >= 2 && t.every(x => HEADER_WORDS.has(x) || /^[sjw]\d{1,2}$/.test(x));
}

/**
 * Remarque interne du coach (CP-05) : doute (« ?? »), ligne barrée ou raturée, remplacement noté en écrivant
 * (« remplace « fentes AR » »). Pas pour l'élève.
 * @param {string} s
 */
export function isInternal(s) {
  return /\?\?|barré|rayé|raturé/iu.test(s) || /(^|[^\p{L}])remplace[sz]?\s*[«"“]/iu.test(s);
}

/** Consigne de sécurité : douleur, stop, vertige, prévenir le coach. @param {string} s */
const isSafety = s => /(^|[^\p{L}])(?:dlr|douleurs?|mal|stop|arr[êe]t\p{L}*|vertiges?|pr[ée]venir|pr[ée]viens|essouffl\p{L}*)(?!\p{L})/iu.test(s);

/**
 * Une ligne écrite par le coach, en clair pour l'élève : durées (« 1'30 » → « 1 min 30 », « 8' » → « 8 min »,
 * « 45s » → « 45 s »), « /côté » → « par côté », « /j » → « par jambe », abréviations courantes (« échauf », « étirmts »),
 * « !! » → « ! », puce de début retirée, majuscule au début. Ne change pas le sens.
 * @param {string} line
 */
export function plainLine(line) {
  let s = String(line).replace(/^\s*[-–•*]\s+/u, "");
  s = s.replace(/(\d+)\s*'\s*(\d{2})(?!\d)/gu, "$1 min $2")
    .replace(/(\d+)\s*'(?![\p{L}\d])/gu, "$1 min")
    .replace(/(\d+)\s*(?:"|″|'')(?!\p{L})/gu, "$1 s")
    .replace(/(\d+)\s*(?:sec|s)(?![\p{L}\d])/gu, "$1 s")
    .replace(/\s*\/\s*c[ôo]t[ée]s?(?!\p{L})/giu, " par côté")
    .replace(/\s*\/\s*(?:j|jambe)(?!\p{L})/giu, " par jambe")
    .replace(/\s*\/\s*bras(?!\p{L})/giu, " par bras")
    .replace(/\s*!{2,}/gu, " !");
  for (const [re, to] of PLAIN_WORDS) s = s.replace(re, to);
  return capFirst(s.replace(/\s+/g, " ").trim());
}

/** « STOP + me prévenir » → « arrête et préviens-moi ». @param {string} s */
function plainAction(s) {
  const parts = s.split(/\s*(?:\+|&|,|\bet\b)\s*/u).map(x => x.trim().replace(/[.!]+$/u, "")).filter(Boolean);
  const out = parts.map(x => {
    const n = normText(x);
    if (/^(?:stop|stoppe|arret|arrete|on arrete|tu arretes)$/.test(n)) return "arrête";
    if (/^(?:me )?prevenir$|^previens moi$|^m appeler$|^appelle moi$/.test(n)) return "préviens-moi";
    return x.toLocaleLowerCase("fr");
  });
  return out.length > 1 ? `${out.slice(0, -1).join(", ")} et ${out[out.length - 1]}` : out[0] || "";
}

/**
 * Consigne de sécurité en français simple (CP-06) : « si dlr genou > 3/10 → STOP + me prévenir » →
 * « Si ta douleur au genou dépasse 3 sur 10 : arrête et préviens-moi. » Une consigne d'une autre forme garde ses mots,
 * abréviations et flèches mises en clair.
 * @param {string} line
 */
export function plainSafety(line) {
  const m = /^\s*[-–•*]?\s*si\s+(?:(?:la|ta)\s+)?(?:dlr|douleur)\s+(?:au\s+|aux\s+|à\s+la\s+|à\s+l['’]\s*|du\s+|de\s+la\s+)?(\p{L}+)(?:\s+([gd])(?!\p{L}))?\s*(>=|≥|>|dépasse|depasse|au[- ]dessus\s+de)\s*(\d{1,2})\s*(?:\/\s*10|sur\s+10)?\s*(?:→|->|=>|:|,)?\s*(.*)$/iu.exec(line);
  const zone = m ? ZONE_AT[normText(m[1])] : undefined;
  const act = m ? plainAction(m[5] || "") : "";
  if (m && zone && act) {
    const side = m[2] ? ` ${m[2].toLowerCase() === "g" ? "gauche" : zone.f ? "droite" : "droit"}` : "";
    const verb = m[3] === ">=" || m[3] === "≥" ? "atteint" : "dépasse";
    return `Si ta douleur ${zone.at}${side} ${verb} ${m[4]} sur 10 : ${act}.`;
  }
  const s = String(line)
    .replace(/\s*(?:→|->|=>)\s*/gu, " : ")
    .replace(/\s*\+\s*(?:me\s+)?pr[ée]venir/giu, " et préviens-moi")
    .replace(/(^|[^\p{L}])STOP(?!\p{L})/gu, "$1stop")
    .replace(/>\s*(\d{1,2})\s*\/\s*10/gu, "au-dessus de $1 sur 10")
    .replace(/(\d{1,2})\s*\/\s*10/gu, "$1 sur 10");
  return plainLine(s);
}

/** « 85 kg », « 77,5 % », « +12,5 », « PDC » → charge d'une semaine. @param {string} v @returns {WeekLoad} */
function weekLoad(v) {
  const text = v.trim();
  let m = /^\+?\s*(\d+(?:[.,]\d+)?)\s*%$/u.exec(text);
  if (m) return { pct: Number(m[1].replace(",", ".")), text };
  m = /^\+?\s*(\d+(?:[.,]\d+)?)\s*(?:kg)?$/iu.exec(text);
  if (m) return { kg: Number(m[1].replace(",", ".")), text };
  if (/^(?:pdc|poids du corps|sans charge|sans lest)$/iu.test(text)) return { bw: true, text };
  return { text };
}

/**
 * Range les notes d'un programme importé (CP-05, CP-06, CP-07, CP-20), sans rien perdre :
 * - notes du programme et des séances : en-têtes de tableau retirés ; « Client : X », doutes, ratures et progression
 *   semaine par semaine (« S3-S4 : +1 série ») → notes privées du coach ; consignes de sécurité réécrites en clair ;
 *   le reste mis en clair (`plainLine`) ;
 * - notes des exercices : morceau par morceau (séparés par « ; ») : remarques internes → notes privées
 *   (« Rowing 1 bras DM : ?? ») ; charges des semaines suivantes (« S2 : 85 kg ») lues dans `weekly` et rangées dans les
 *   notes privées ; le reste mis en clair (« /côté » → « Par côté ») ;
 * - consignes en texte libre mises en clair ; noms en capitales en casse normale (« LUNDI » → « Lundi ») ;
 * - nom du programme nettoyé (`cleanProgramName` : prénoms d'élèves, remarque « ⚠ », capitales), le titre d'origine
 *   gardé dans les notes privées.
 * @param {Program} p @param {{ firstNames?: string[] }} [opts]
 * @returns {{ program: Program, info: SortInfo, weekly: Weekly }}
 */
export function sortImportNotes(p, opts = {}) {
  /** @type {string[]} */
  const coach = [];
  /** @type {string[]} */
  const names = [];
  let dropped = 0, safety = 0;
  /** @type {Weekly} */
  const weekly = { weeks: [], deload: [], items: {} };
  /** Lignes d'une note de programme ou de séance → le texte à garder pour l'élève. @param {string|undefined} text @param {string} where */
  const sortLines = (text, where) => {
    /** @type {string[]} */
    const keep = [];
    for (const raw of String(text || "").split("\n")) {
      const line = raw.trim();
      if (!line) continue;
      const client = CLIENT_LINE.exec(line);
      if (isHeaderLine(line)) { dropped++; continue; }
      if (client) {
        const first = client[1].trim().split(/\s+/)[0].replace(/[^\p{L}\p{M}'’-]+$/u, "");
        if (first && !names.includes(first)) names.push(first);
        coach.push(`${where}${line}`);
        continue;
      }
      if (isInternal(line) || /^\s*S\d{1,2}(?!\d)/iu.test(line)) { coach.push(`${where}${line}`); continue; }
      if (isSafety(line)) { safety++; keep.push(plainSafety(line)); continue; }
      keep.push(plainLine(line));
    }
    return keep.join("\n");
  };

  const notes = sortLines(p.notes, "");
  const sessions = p.sessions.map(s => {
    const sName = calmCaps(s.name);
    const sNotes = s.notes ? sortLines(s.notes, `${sName} : `) : "";
    return {
      ...s, name: sName, notes: sNotes || undefined,
      blocks: s.blocks.map(b => ({
        ...b,
        ...(b.type === "texte" && b.text ? { text: b.text.split("\n").map(l => (l.trim() ? (isSafety(l) ? plainSafety(l) : plainLine(l)) : l)).join("\n") } : {}),
        items: b.items.map(it => {
          const name = calmCaps(it.name);
          if (!it.note) return name === it.name ? it : { ...it, name };
          /** @type {string[]} */
          const keep = [];
          /** @type {string[]} */
          const later = [];
          for (const part of it.note.split(/\s*;\s*/u).map(x => x.trim()).filter(Boolean)) {
            const wk = WEEK_PART.exec(part);
            if (wk) {
              const w = Number(wk[1]);
              if (w >= 2 && w <= 12) {
                const load = weekLoad(wk[3]);
                (weekly.items[it.id] = weekly.items[it.id] || {})[String(w)] = load;
                if (!weekly.weeks.includes(w)) weekly.weeks.push(w);
                if (wk[2] && DELOAD_WORDS.test(wk[2]) && !weekly.deload.includes(w)) weekly.deload.push(w);
              }
              later.push(part);
              continue;
            }
            if (isInternal(part)) { coach.push(`${name} : ${part}`); continue; }
            if (isHeaderLine(part)) { dropped++; continue; }
            keep.push(isSafety(part) ? plainSafety(part) : plainLine(part));
          }
          if (later.length) coach.push(`${name} : ${later.join(" ; ")}`);
          const note = keep.join(" ; ");
          /** @type {Item} */
          const out = { ...it, name };
          if (note) out.note = note; else delete out.note;
          return out;
        }),
      })),
    };
  });
  weekly.weeks.sort((a, b) => a - b);
  weekly.deload.sort((a, b) => a - b);

  // Nom : sans prénom d'élève (ceux du coach, et ceux d'une ligne « Client : X »), sans remarque « ⚠ », sans capitales.
  const clean = cleanProgramName(p.name, { firstNames: [...(opts.firstNames || []), ...names] });
  /** @type {SortInfo} */
  const info = { moved: 0, names, dropped, safety };
  let name = p.name;
  if (clean.name && clean.name !== p.name) {
    name = clean.name;
    info.title = p.name;
    coach.unshift(`Titre du document : ${p.name}`);
  }
  for (const f of firstNamesIn(p.name, opts.firstNames || [])) if (!names.some(n => normText(n) === normText(f))) names.push(f);
  info.moved = coach.length - (info.title ? 1 : 0);
  const coachNotes = [p.coachNotes || "", ...coach].filter(Boolean).join("\n").slice(0, 4000);
  /** @type {Program} */
  const program = { ...p, name, sessions, notes: notes || undefined, coachNotes: coachNotes || undefined };
  if (!program.notes) delete program.notes;
  if (!program.coachNotes) delete program.coachNotes;
  for (const s of program.sessions) if (!s.notes) delete s.notes;
  return { program, info, weekly };
}

/** « S5 », « Semaine 5 », « sem. 5 » dans un texte du document (pas « 30 s 3 fois »). */
const WEEK_MENTION = /(?:^|[^\p{L}\d])(?:S(\d{1,2})|[Ss]em(?:aine)?s?\.?\s*(\d{1,2}))(?!\d)/gu;

/**
 * Première semaine d'un document qui a des charges semaine par semaine (N-10) : la plus petite semaine qu'il nomme
 * avant ses charges suivantes (« Bloc 2 (S5 → S8) » → 5), sinon celle d'avant la première charge écrite (« S2 :
 * 85 kg » → 1, « S6 : 82,5 kg » seul → 5). Les charges du programme sont celles de cette semaine-là.
 * @param {Weekly} weekly @param {unknown[]} texts titre, lignes et notes du document @returns {number}
 */
export function firstWeekOf(weekly, texts) {
  const next = weekly.weeks.length ? Math.min(...weekly.weeks) : 2;
  let first = Math.max(1, next - 1);
  for (const t of texts) {
    if (typeof t !== "string") continue;
    for (const m of t.matchAll(WEEK_MENTION)) {
      const n = Number(m[1] || m[2]);
      if (n >= 1 && n < next && n < first) first = n;
    }
  }
  return first;
}

/** Semaines du document couvertes par « Une séance par semaine » : de la première à la dernière, 8 au plus. @param {Weekly} weekly */
export function splitWeeks(weekly) {
  const first = Number.isInteger(weekly.first) && /** @type {number} */ (weekly.first) >= 1 ? /** @type {number} */ (weekly.first) : 1;
  const last = Math.max(0, ...weekly.weeks);
  return { first, last: Math.min(last, first + 7), count: Math.max(0, Math.min(last, first + 7) - first + 1) };
}

/**
 * Une séance par semaine (CP-07) : chaque séance devient une séance par semaine du programme (« Lundi · semaine 2 »),
 * avec la charge de la semaine du document qui lui correspond pour chaque exercice qui en a une (`weekly`) ; semaine
 * allégée nommée « (allégée) ». Un document qui commence en S5 (`weekly.first`) donne les semaines 1 à 4 du
 * programme : la semaine 1 garde les charges du programme (celles de S5), la semaine 2 prend celles de S6… Ordre :
 * semaine 1 (toutes ses séances), puis semaine 2… : la rotation suit les semaines. La semaine 1 garde les ids
 * d'origine (surlignage ligne ↔ exercice, liaisons) ; les suivantes prennent « -sem2 », « -sem3 »…
 * Rien si le document ne nomme pas de semaine suivante ou si le programme dépasserait 40 séances.
 * @param {Program} p @param {Weekly} weekly @returns {Program}
 */
export function splitByWeek(p, weekly) {
  const { first, count: last } = splitWeeks(weekly);
  if (last < 2 || p.sessions.length * last > 40) return p;
  const deload = new Set(weekly.deload);
  /** @param {string} id @param {number} w */
  const idOf = (id, w) => (w === 1 ? id : `${id}-sem${w}`);
  /** @type {Session[]} */
  const sessions = [];
  for (let w = 1; w <= last; w++) {
    const docWeek = first + w - 1;
    for (const s of p.sessions) {
      /** @type {Session} */
      const copy = JSON.parse(JSON.stringify(s));
      copy.id = idOf(s.id, w);
      copy.name = `${s.name} · semaine ${w}${deload.has(docWeek) ? " (allégée)" : ""}`.slice(0, 80);
      for (const b of copy.blocks) {
        b.id = idOf(b.id, w);
        b.items = b.items.map(it => {
          const load = w > 1 ? (weekly.items[it.id] || {})[String(docWeek)] : undefined;
          const n = { ...it, id: idOf(it.id, w) };
          if (load && typeof load.pct === "number") { n.pct = load.pct; delete n.kg; }
          else if (load && typeof load.kg === "number") { n.kg = load.kg; delete n.pct; }
          else if (load && load.bw) { delete n.kg; delete n.pct; }
          return n;
        });
      }
      sessions.push(copy);
    }
  }
  return { ...p, sessions, weeks: Math.max(typeof p.weeks === "number" ? p.weeks : 0, last) };
}

/**
 * Noms de la bibliothèque pour l'élève (CP-05) : chaque exercice relié prend le nom de son exercice (« SDT KB » →
 * « Soulevé de terre kettlebell ») ; un exercice libre garde le nom du coach. Même programme si rien ne change.
 * @param {Program} p @returns {Program}
 */
export function withLibraryNames(p) {
  let changed = false;
  const sessions = p.sessions.map(s => ({
    ...s,
    blocks: s.blocks.map(b => ({
      ...b,
      items: b.items.map(it => {
        const ex = it.exerciseId ? getExercise(it.exerciseId) : undefined;
        if (!ex || ex.name === it.name) return it;
        changed = true;
        return { ...it, name: ex.name };
      }),
    })),
  }));
  return changed ? { ...p, sessions } : p;
}

/**
 * Exercices reliés dont le nom diffère de celui de la bibliothèque (« SDT KB » → « Soulevé de terre kettlebell »).
 * @param {Program} p @returns {{ from: string, to: string }[]}
 */
export function libraryRenames(p) {
  /** @type {{ from: string, to: string }[]} */
  const out = [];
  for (const s of p.sessions) for (const b of s.blocks) for (const it of b.items) {
    const ex = it.exerciseId ? getExercise(it.exerciseId) : undefined;
    if (ex && ex.name !== it.name && !out.some(x => x.from === it.name)) out.push({ from: it.name, to: ex.name });
  }
  return out;
}

/**
 * @param {{ program: Program, lines?: unknown, unmapped?: unknown }} result résultat de `callAI("import")` ou de `sampleImport`
 * @param {'ia'|'exemple'} label @param {string} fileName
 * @param {{ firstNames?: string[] }} [opts] `firstNames` : prénoms des élèves du coach (retirés du nom proposé)
 * @returns {Review}
 */
export function importDraft(result, label, fileName, opts = {}) {
  const linked = capitalized(repairProgram(result.program, { linkExercises: true }));
  const lines = Array.isArray(result.lines) ? result.lines.filter(l => typeof l === "string") : [];
  const unmapped = Array.isArray(result.unmapped) ? result.unmapped.filter(l => typeof l === "string") : [];
  // Lignes non comprises jugées sur le programme tel que l'IA l'a rendu, puis notes rangées (élève / coach), puis
  // lignes non comprises gardées telles quelles (`keepUnmapped` : en texte à leur place, ou dans les notes privées).
  const still = stillUnmapped(linked, unmapped);
  const sorted = sortImportNotes(linked, { firstNames: opts.firstNames });
  const { program, kept } = keepUnmapped(sorted.program, lines, still);
  // Exercices reliés par leur nom à l'import : ceux dont le nom ne désigne pas l'exercice mot pour mot sont « à vérifier ».
  /** @type {Record<string, string>} */
  const auto = {};
  for (const s of program.sessions) for (const b of s.blocks) for (const it of b.items) if (it.exerciseId) auto[it.id] = it.exerciseId;
  // Première semaine du document (« Bloc 2 (S5 → S8) ») : lue dans le titre, les lignes et les notes d'origine.
  const weekly = sorted.weekly.weeks.length
    ? { ...sorted.weekly, first: firstWeekOf(sorted.weekly, [linked.name, result.program && result.program.name, linked.notes, linked.coachNotes, ...lines]) }
    : null;
  return { draft: program, lines, kept, label, fileName, auto, info: sorted.info, ...(weekly ? { weekly } : {}) };
}
