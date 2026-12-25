// @ts-check
/**
 * Outils partagés du moteur. Tout est pur : aucune horloge, aucun hasard, aucun état observable.
 * Les seuls « caches » sont des mémos de fonctions pures (clés de jour, fuseaux, règles, nombres formatés) : ils ne
 * changent jamais un résultat, seulement sa vitesse.
 */
import { dayKey, keyToUTC, keyOfYMD, isKey as isKeyLib, tsAt, tzOffset, DAY_START, fmtShort, dayName, age as ageOfYear } from "../lib/dates.js";
import { hash } from "../lib/rng.js";
import { kg as kgLib, num as numLib } from "../lib/format.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {import("../lib/types.js").SessionLog} SessionLog */
/** @typedef {import("../lib/types.js").CoachRules} CoachRules */
/** @typedef {import("../lib/types.js").ClientRules} ClientRules */
/** @typedef {import("../lib/types.js").Program} Program */
/** @typedef {import("../lib/types.js").Session} Session */
/** @typedef {import("../lib/types.js").Item} Item */

export const ENGINE_VERSION = "e1";
export const DEFAULT_TZ = "Europe/Paris";

/** Règles de coaching par défaut (« Ma façon de coacher »). @type {CoachRules} */
export const DEFAULT_RULES = Object.freeze({
  missed: "decaler",
  progression: "double",
  deload: Object.freeze({ mode: "signaux", every: 6 }),
  painThreshold: 4,
  assistant: "saisies_questions",
  autoProgression: true,
  reprise: "douceur",
  short: true, // « Version courte » permise les jours où le temps manque (`shortVersion`)
});

/* ---------------- Nombres ---------------- */
/** @param {unknown} v @returns {v is number} */
export const isNum = v => typeof v === "number" && Number.isFinite(v);
/** @param {number} v @param {number} a @param {number} b */
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
/** Arrondi au demi-kilo. @param {number} v */
export const round05 = v => Math.round(v * 2) / 2;
/** Arrondi à n décimales. @param {number} v @param {number} [n] */
export const roundTo = (v, n = 1) => { const p = 10 ** n; return Math.round(v * p) / p; };
/** Termine une phrase par un seul point (« 27 déc. » ne prend pas de second point). @param {string} s */
export const endDot = s => (/[.!?…]$/.test(s) ? s : `${s}.`);
/** Moyenne (undefined si vide). @param {number[]} a */
export const mean = a => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : undefined);

/* ---------------- Règles ---------------- */
const MISSED = ["decaler", "sauter", "rattraper_weekend"];
const PROG = ["double", "lineaire", "ressenti"];
const DELOAD = ["toutes", "signaux", "jamais"];
/** Noter seulement ; répondre aux questions simples avec les réponses écrites de l'app ; avec l'IA en plus, au nom du coach. */
const ASSIST = ["saisies", "aide", "saisies_questions"];
const REPRISE = ["douceur", "meme"];
/**
 * Règles validées et complétées (une valeur abîmée reprend sa valeur par défaut).
 * @param {any} r @returns {CoachRules}
 */
export function normRules(r) {
  const d = DEFAULT_RULES;
  if (!r || typeof r !== "object") return d;
  const hit = NORM.get(r);
  if (hit) return hit;
  const out = normalize(r, d);
  NORM.set(r, out);
  NORM.set(out, out);
  return out;
}
/** Règles normalisées déjà calculées (le monde est immuable : même objet → même résultat). @type {WeakMap<object, CoachRules>} */
const NORM = new WeakMap();
/** @param {any} r @param {CoachRules} d @returns {CoachRules} */
function normalize(r, d) {
  const every = r.deload && Number.isInteger(r.deload.every) && r.deload.every >= 2 && r.deload.every <= 16 ? r.deload.every : d.deload.every;
  return {
    missed: MISSED.includes(r.missed) ? r.missed : d.missed,
    progression: PROG.includes(r.progression) ? r.progression : d.progression,
    deload: { mode: r.deload && DELOAD.includes(r.deload.mode) ? r.deload.mode : d.deload.mode, every },
    painThreshold: isNum(r.painThreshold) && r.painThreshold >= 1 && r.painThreshold <= 10 ? Math.round(r.painThreshold) : d.painThreshold,
    assistant: ASSIST.includes(r.assistant) ? r.assistant : d.assistant,
    autoProgression: typeof r.autoProgression === "boolean" ? r.autoProgression : d.autoProgression,
    reprise: REPRISE.includes(r.reprise) ? r.reprise : d.reprise,
    short: typeof r.short === "boolean" ? r.short : d.short,
  };
}
/** Clé texte des règles (mémo). @type {WeakMap<object, string>} */
const RKEY = new WeakMap();
/** @param {CoachRules} R */
export function rulesKey(R) {
  let k = RKEY.get(R);
  if (k === undefined) { k = JSON.stringify(R); RKEY.set(R, k); }
  return k;
}

/* ---------------- Nombres à la française, mémorisés (les mêmes valeurs reviennent sans cesse) ---------------- */
/** @type {Map<number, string>} */
const KG_MEMO = new Map();
/** « 72,5 kg » @param {number} n */
export function fmtKg(n) {
  let s = KG_MEMO.get(n);
  if (s === undefined) { s = kgLib(n); if (KG_MEMO.size > 4000) KG_MEMO.clear(); KG_MEMO.set(n, s); }
  return s;
}
/** @type {Map<number, Map<number, string>>} */
const NUM_MEMO = new Map();
/** « 1 234,5 » @param {number} n @param {number} [dec] */
export function num(n, dec = 1) {
  let m = NUM_MEMO.get(dec);
  if (!m) { m = new Map(); NUM_MEMO.set(dec, m); }
  let s = m.get(n);
  if (s === undefined) { s = numLib(n, dec); if (m.size > 4000) m.clear(); m.set(n, s); }
  return s;
}
/**
 * Durée d'un effort en secondes, lisible : « 45 s », « 1 min 30 », « 20 min », « 1 h 05 » (dès 60 s, en minutes).
 * @param {number} sec
 */
export function secTxt(sec) {
  const s = Math.max(0, Math.round(isFinite(sec) ? sec : 0));
  if (s < 60) return `${s} s`;
  if (s < 3600) { const m = Math.floor(s / 60), r = s % 60; return r ? `${m} min ${String(r).padStart(2, "0")}` : `${m} min`; }
  const t = Math.round(s / 60), h = Math.floor(t / 60), r = t % 60;
  return r ? `${h} h ${String(r).padStart(2, "0")}` : `${h} h`;
}
/**
 * Durée ronde, pour une cible (jamais pour une mesure) : pas de 5 s sous la minute, de 15 s jusqu'à 10 min, d'une
 * minute au-delà ; 5 s au moins.
 * - "near" (par défaut) : la plus proche (47 s → 45 s, 58 s → « 1 min », 1 min 01 → « 1 min », 21 min 40 → « 22 min ») ;
 * - "down" : la précédente ou égale (1 min 08 → « 1 min ») ;
 * - "next" : la suivante, strictement au-dessus (46 s → 50 s, 56 s → « 1 min », 1 min → « 1 min 15 »).
 * @param {number} sec @param {"near"|"down"|"next"} [how] @returns {number}
 */
export function roundSec(sec, how = "near") {
  const s = Math.max(0, isFinite(sec) ? sec : 0);
  const st = s < 60 ? 5 : s < 600 ? 15 : 60;
  const k = how === "next" ? Math.floor(s / st) + 1 : how === "down" ? Math.floor(s / st) : Math.round(s / st);
  return Math.max(5, k * st);
}
/**
 * Règles du coach du monde. Avec un élève : ses règles à lui passent devant celles du coach (CP-31 : seuil de douleur,
 * montée des charges, séance manquée, version courte, fixés par le coach dans la fiche de l'élève).
 * @param {World} w @param {string} [clientId] @returns {CoachRules}
 */
export const rulesOf = (w, clientId) => {
  const base = normRules(w && w.coach && w.coach.rules);
  return clientId ? clientRules(base, clientOf(w, clientId)) : base;
};
/** Règles propres d'un élève, une fois appliquées (le monde est immuable : même objet → même résultat). @type {WeakMap<object, {base:CoachRules, out:CoachRules}>} */
const OWN = new WeakMap();
/**
 * Règles d'un élève : `base` (les règles du coach), et ce que le coach a fixé pour lui (`client.rules`). Rien de propre,
 * ou les mêmes valeurs : `base` lui-même.
 * @param {CoachRules} base @param {Client|null|undefined} c @returns {CoachRules}
 */
export function clientRules(base, c) {
  const o = /** @type {any} */ (c && c.rules);
  if (!o || typeof o !== "object") return base;
  const hit = OWN.get(o);
  if (hit && hit.base === base) return hit.out;
  const out = { ...base, deload: { ...base.deload } };
  if (isNum(o.painThreshold) && o.painThreshold >= 1 && o.painThreshold <= 10) out.painThreshold = Math.round(o.painThreshold);
  if (typeof o.autoProgression === "boolean") out.autoProgression = o.autoProgression;
  if (MISSED.includes(o.missed)) out.missed = o.missed;
  if (typeof o.short === "boolean") out.short = o.short;
  const res = out.painThreshold === base.painThreshold && out.autoProgression === base.autoProgression && out.missed === base.missed && out.short === base.short ? base : out;
  NORM.set(res, res);
  OWN.set(o, { base, out: res });
  return res;
}
/**
 * Règles propres valides d'un élève (`client.rules` nettoyé), ou null s'il n'en a aucune.
 * @param {any} o @returns {ClientRules|null}
 */
export function cleanClientRules(o) {
  if (!o || typeof o !== "object") return null;
  /** @type {ClientRules} */
  const r = {};
  if (isNum(o.painThreshold) && o.painThreshold >= 1 && o.painThreshold <= 10) r.painThreshold = Math.round(o.painThreshold);
  if (typeof o.autoProgression === "boolean") r.autoProgression = o.autoProgression;
  if (MISSED.includes(o.missed)) r.missed = o.missed;
  if (typeof o.short === "boolean") r.short = o.short;
  return Object.keys(r).length ? r : null;
}

/* ---------------- Fuseaux et jours ---------------- */
/** @type {Map<string, boolean>} */
const tzOk = new Map();
/** Vrai si le fuseau est connu d'Intl. @param {unknown} tz */
export function validTz(tz) {
  if (typeof tz !== "string" || !tz || tz.length > 64) return false;
  let ok = tzOk.get(tz);
  if (ok === undefined) {
    try { new Intl.DateTimeFormat("en-GB", { timeZone: tz }); ok = true; } catch { ok = false; }
    tzOk.set(tz, ok);
  }
  return ok;
}
/** Fuseau d'un élève (repli : Europe/Paris). @param {Client|null|undefined} c */
export const tzOf = c => (c && validTz(c.timezone) ? c.timezone : DEFAULT_TZ);
/**
 * Fuseau d'un élève à l'instant `ts`. En voyage, son heure change (`moveZone`, fuseau.js) ; ce qui a été noté avant garde
 * l'heure et le jour d'alors : une séance faite à 18 h à Paris ne devient pas une séance de 2 h du matin à Tokyo.
 * @param {Client|null|undefined} c @param {unknown} ts
 */
export function tzAt(c, ts) {
  const list = c && Array.isArray(c.tzBefore) ? c.tzBefore : null;
  if (list && isNum(ts)) for (const z of list) if (z && isNum(z.to) && ts < z.to && validTz(z.tz)) return z.tz;
  return tzOf(c);
}
const MS_DAY = 86400000;
/** Décalage du fuseau (minutes) par jour UTC ; null : changement d'heure ce jour-là. @type {Map<string, Map<number, number|null>>} */
const OFFSETS = new Map();
/** Clés exactes des jours avec changement d'heure, par quart d'heure UTC. @type {Map<string, Map<number, string>>} */
const DK_EXACT = new Map();
/**
 * Clé du jour (journée à 4 h) d'un instant dans un fuseau. Rapide : le décalage du fuseau est lu une fois par jour UTC
 * (au début et à la fin de ce jour) ; un jour de changement d'heure, calcul exact par quart d'heure UTC (les décalages
 * actuels sont des multiples de 15 min).
 * @param {number} ts @param {string} tz
 */
export function dayKeyOf(ts, tz) {
  if (!isNum(ts)) return dayKey(ts, tz);
  let m = OFFSETS.get(tz);
  if (!m) { m = new Map(); OFFSETS.set(tz, m); }
  const u = Math.floor(ts / MS_DAY);
  let off = m.get(u);
  if (off === undefined) {
    const a = tzOffset(u * MS_DAY, tz), b = tzOffset((u + 1) * MS_DAY, tz);
    off = a === b ? a : null;
    if (m.size > 20000) m.clear();
    m.set(u, off);
  }
  if (off !== null) return kn(Math.floor((ts + off * 60000 - DAY_START * 3600000) / MS_DAY));
  let x = DK_EXACT.get(tz);
  if (!x) { x = new Map(); DK_EXACT.set(tz, x); }
  const q = Math.floor(ts / 900000);
  let v = x.get(q);
  if (v === undefined) { v = dayKey(ts, tz); if (x.size > 20000) x.clear(); x.set(q, v); }
  return v;
}
/** Clé du jour de l'élève à l'instant now (journée à 4 h). @param {Client|null|undefined} c @param {number} now */
export const todayOf = (c, now) => dayKeyOf(now, tzOf(c));
/** Fuseau du coach : le sien (son téléphone le tient à jour), sinon celui du premier élève, sinon Europe/Paris. @param {World} w */
export const coachTzOf = w => (w && w.coach && w.coach.timezone && validTz(w.coach.timezone) ? w.coach.timezone : tzOf(w && w.clients && w.clients[0]));

/** @type {Map<string, number>} */
const k2n = new Map();
/** @type {Map<number, string>} */
const n2k = new Map();
/** Numéro de jour (jours depuis le 1er janvier 1970) d'une clé « AAAA-MM-JJ ». @param {string} key */
export function dn(key) {
  let v = k2n.get(key);
  if (v === undefined) {
    v = Math.round(keyToUTC(key) / MS_DAY);
    if (Number.isFinite(v)) k2n.set(key, v);
  }
  return v;
}
/** Clé d'un numéro de jour. @param {number} n */
export function kn(n) {
  let k = n2k.get(n);
  if (k === undefined) {
    const d = new Date(n * MS_DAY);
    k = keyOfYMD(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
    n2k.set(n, k);
  }
  return k;
}
/** Jour de la semaine d'un numéro de jour (1 = lundi … 7 = dimanche). @param {number} n */
export const wdn = n => ((((n % 7) + 7 + 3) % 7) + 1);
/** Lundi (numéro) de la semaine d'un numéro de jour. @param {number} n */
export const mondayDn = n => n - (wdn(n) - 1);
/**
 * Format, jours avec le coach et niveau d'un élève un jour donné : ceux d'aujourd'hui, ou ceux d'alors si le coach les a
 * changés depuis (`client.formats`, engine/fiche.js). Chaque jour passé se juge avec la fiche de ce jour-là : passer à
 * distance n'invente ni absence ni séance manquée la semaine d'avant (C17).
 * @param {Client} c @param {string} key @returns {{ format?:Client["format"], coachDays?:number[], level?:Client["level"] }}
 */
export function ficheAt(c, key) {
  const list = c.formats;
  if (Array.isArray(list)) for (let i = 0; i < list.length; i++) { const r = list[i]; if (r && typeof r.to === "string" && key <= r.to) return r; }
  return c;
}
/**
 * Séance en présentiel ce jour-là (K8) : élève en présentiel, ou jour `coachDays` d'un hybride, avec le format de ce
 * jour-là (`ficheAt`). Une séance déplacée garde le présentiel de son jour d'origine (`from`). Une seule règle pour
 * l'agenda, les déplacements, la fiche du coach et l'élève.
 * @param {Client|null|undefined} c @param {string} key jour de la séance @param {string|null} [from] son jour d'origine, si elle a été déplacée
 */
export function inPersonOn(c, key, from = null) {
  if (!c) return false;
  const f = ficheAt(c, key);
  if (f.format === "presentiel") return true;
  if (f.format !== "hybride" || !Array.isArray(f.coachDays)) return false;
  const k = isKey(from) ? from : key;
  return isKey(k) && f.coachDays.includes(wdn(dn(k)));
}
/** Clé décalée de n jours (rapide). @param {string} key @param {number} n */
export const shift = (key, n) => kn(dn(key) + n);
/** Écart en jours de a à b (rapide). @param {string} a @param {string} b */
export const gap = (a, b) => dn(b) - dn(a);
/** Réponses de `isKey` déjà calculées (mémo, borné). @type {Map<string, boolean>} */
const KEY_OK = new Map();
/** Clé de jour « AAAA-MM-JJ » valide (date du calendrier) ? Même réponse que lib/dates, en mémo. @param {string} key */
export function isKey(key) {
  if (typeof key !== "string") return false;
  let ok = KEY_OK.get(key);
  if (ok === undefined) {
    ok = isKeyLib(key);
    if (KEY_OK.size > 20000) KEY_OK.clear();
    KEY_OK.set(key, ok);
  }
  return ok;
}

/**
 * Début du programme en cours : le jour de son assignation (`program.assignedAt`, posé par `assignProgram`), jamais
 * avant l'arrivée de l'élève. Sans ce champ (mondes enregistrés avant lui) : l'arrivée de l'élève (`client.since`).
 * Avant ce jour, l'agenda ne juge rien avec ce programme : aucune séance « manquée », la rotation ne bouge pas.
 * @param {Client|null|undefined} client @param {Program|null|undefined} program
 * @returns {{ key: string|null, at: number|null }}  key : premier jour ; at : instant de l'assignation s'il est connu
 */
export function programStart(client, program) {
  const raw = program ? /** @type {any} */ (program).assignedAt : undefined;
  const at = isNum(raw) && raw >= 0 ? raw : null;
  let since = client && isKey(client.since) ? client.since : null;
  // Invité arrivé un autre jour que l'invitation : rien n'est jugé avant son arrivée (K11).
  const inv = client && client.invite;
  const jk = inv && isNum(inv.joinedAt) ? dayKeyOf(inv.joinedAt, tzAt(client, inv.joinedAt)) : null;
  if (jk && (!since || jk > since)) since = jk;
  if (at === null) return { key: since, at: null };
  const k = dayKeyOf(at, tzAt(client, at)); // l'heure d'alors : un voyage ne change pas le premier jour
  return since && since > k ? { key: since, at: null } : { key: k, at };
}

/**
 * Invité qui n'a pas encore ouvert son invitation (K11) : rien n'est prévu pour lui. Une séance déjà notée (par
 * exemple par le coach, en présentiel) vaut arrivée.
 * @param {Client|null|undefined} c @param {Record<string, Day>} [days]
 */
export function awaitingInvite(c, days) {
  if (!c || !c.invite || typeof c.invite !== "object" || isNum(c.invite.joinedAt)) return false;
  return !days || !logDays(days).some(e => hasCounted(e.day));
}
/** Invitation créée, mais que le coach n'a encore envoyée à personne. @param {Client|null|undefined} c @param {Record<string, Day>} [days] */
export const inviteToSend = (c, days) => awaitingInvite(c, days) && !!c && !!c.invite && c.invite.toSend === true;

/**
 * Nom de jour pour une phrase, vu depuis le jour `ref` : « aujourd'hui », « hier », « demain », « mardi »,
 * « mardi prochain », sinon « lun. 21 déc. ».
 * @param {string} key @param {string} ref
 */
export function dayWord(key, ref) {
  const n = gap(ref, key);
  if (n === 0) return "aujourd'hui";
  if (n === -1) return "hier";
  if (n === 1) return "demain";
  const wd = wdn(dn(key));
  if (n < 0 && n > -7) return dayName(wd);
  if (n > 1 && n < 7) return dayName(wd);
  if (n >= 7 && n < 13) return `${dayName(wd)} prochain`;
  return `le ${fmtShort(key).replace(/^\S+\s/, "")}`;
}

/** Âge d'un élève à une date (35 ans si l'année de naissance manque). @param {Client} c @param {string} key */
export const ageAt = (c, key) => (c && isNum(c.birthYear) && c.birthYear > 1900 ? ageOfYear(c.birthYear, key) : 35);
export { ageOfYear };
/** À qui l'on parle, pour le bon numéro d'aide : son sexe, et son âge s'il est connu. @param {{ sex?: string, birthYear?: number }|null|undefined} c @param {string} today */
export const helpWho = (c, today) => ({ sex: (c && c.sex) || null, ...(c && isNum(c.birthYear) && c.birthYear > 1900 ? { age: ageOfYear(c.birthYear, today) } : {}) });

/** @type {Map<string, number|null>} */
const dayBase = new Map();
/** @type {Map<string, number>} */
const atCache = new Map();
/**
 * Instant local d'une journée (fonction pure, mémoïsée). Chemin rapide de 4 h à 23 h 59 quand l'heure ne change pas
 * dans la journée (vérifié une fois par jour et par fuseau) ; sinon calcul exact.
 * @param {string} key @param {number} h @param {number} mi @param {string} tz
 */
export function at(key, h, mi, tz) {
  if (h >= 4 && h <= 23 && mi >= 0 && mi < 60 && Number.isInteger(h) && Number.isInteger(mi)) {
    const dk = `${key}|${tz}`;
    let b = dayBase.get(dk);
    if (b === undefined) {
      const t4 = tsAt(key, 4, 0, tz), t23 = tsAt(key, 23, 59, tz);
      b = isNum(t4) && t23 - t4 === (19 * 60 + 59) * 60000 ? t4 : null;
      if (dayBase.size > 20000) dayBase.clear();
      dayBase.set(dk, b);
    }
    if (b !== null) return b + ((h - 4) * 60 + mi) * 60000;
  }
  const k = `${key}|${h}|${mi}|${tz}`;
  let v = atCache.get(k);
  if (v === undefined) {
    v = tsAt(key, h, mi, tz);
    if (atCache.size > 50000) atCache.clear();
    atCache.set(k, v);
  }
  return v;
}

/* ---------------- Identifiants déterministes ---------------- */
/** Base d'identifiant : préfixe + élève + instant (base 36). @param {string} prefix @param {string} clientId @param {number} now */
export const idBase = (prefix, clientId, now) => `${prefix}_${clientId}_${Math.max(0, Math.floor(now)).toString(36)}`;
/**
 * Premier identifiant libre : base, base-2, base-3… (jamais aléatoire).
 * @param {string} base @param {(id: string) => boolean} exists
 */
export function freeId(base, exists) {
  if (!exists(base)) return base;
  for (let i = 2; i < 10000; i++) { const id = `${base}-${i}`; if (!exists(id)) return id; }
  return `${base}-${hash(base)}`;
}
/** Identifiant fourni par l'appelant s'il est propre, sinon null. @param {unknown} id */
export function cleanId(id) {
  return typeof id === "string" && /^[A-Za-z0-9_.:-]{1,80}$/.test(id) ? id : null;
}

/* ---------------- Choix déterministe d'une variante de phrase ---------------- */
/** @template T @param {T[]} list @param {string} key @returns {T} */
export const variant = (list, key) => list[hash(key) % list.length];

/* ---------------- Accès au monde ---------------- */
/** @type {Record<string, Day>} */
const NO_DAYS = Object.freeze({});
/** @param {World} w @param {string} id @returns {Client|null} */
export const clientOf = (w, id) => (w && Array.isArray(w.clients) ? w.clients.find(c => c && c.id === id) || null : null);
/** @param {World} w @param {string} clientId @returns {Record<string, Day>} */
export const daysOf = (w, clientId) => (w && w.days && w.days[clientId]) || NO_DAYS;
/** Programme courant d'un élève. @param {World} w @param {string} clientId @returns {Program|null} */
export function programFor(w, clientId) {
  const c = clientOf(w, clientId);
  if (!c || !Array.isArray(w.programs)) return null;
  return w.programs.find(p => p && p.id === c.programId) || null;
}
/**
 * Programme d'un élève un jour donné : celui d'aujourd'hui, ou celui d'avant (`client.pastPrograms`) pour un jour d'avant son
 * début, ou passé avec un autre avant d'y revenir (detour.js). Une séance oubliée de vendredi se note avec le programme de
 * vendredi, même si le cycle suivant a commencé lundi.
 * @param {World} w @param {string} clientId @param {string} key @returns {Program|null}
 */
export function programOn(w, clientId, key) { return programsOn(w, clientId, key)[0] || null; }
/** Rendez-vous gardé pour ce jour quand le planning a changé (rdv.js), ou null. @param {Day|null|undefined} day */
export const rdvOf = day => (day && day.rdv && typeof day.rdv.programId === "string" ? day.rdv : null);
/**
 * Les programmes d'un élève un jour donné, celui de ce jour d'abord : un seul, sauf un jour dont le rendez-vous est gardé (rdv.js), où
 * la séance a pu se faire avec l'un ou l'autre. @param {World} w @param {string} clientId @param {string} key @returns {Program[]}
 */
export function programsOn(w, clientId, key) {
  const c = clientOf(w, clientId), cur = programFor(w, clientId), start = c && cur ? programStart(c, cur).key : null, rdv = rdvOf(daysOf(w, clientId)[key]);
  if (!c || (!rdv && (!start || !Array.isArray(c.pastPrograms)))) return cur ? [cur] : [];
  /** @param {string|undefined} id */
  const copy = id => (id && w.programs.find(p => p && p.id === id && Array.isArray(p.sessions) && p.sessions.length > 0)) || null;
  const e = start && Array.isArray(c.pastPrograms) ? c.pastPrograms.find(x => x && (key < start || x.aside) && x.from <= key && key <= x.to) : undefined;
  const list = [rdv && copy(rdv.programId), (e && copy(e.programId)) || cur, rdv && copy(rdv.or)];
  return /** @type {Program[]} */ (list.filter((p, i) => p && list.indexOf(p) === i));
}
/** Celui de ce jour-là qui porte cette séance ; sans elle, celui de ce jour. @param {World} w @param {string} clientId @param {string} key @param {string} [sessionId] @returns {Program|null} */
export const programWith = (w, clientId, key, sessionId) => { const l = programsOn(w, clientId, key); return (sessionId && l.find(p => (p.sessions || []).some(s => s && s.id === sessionId))) || l[0] || null; };
/** Séance d'un programme. @param {Program|null|undefined} p @param {string} id @returns {Session|null} */
export const sessionOf = (p, id) => (p && Array.isArray(p.sessions) ? p.sessions.find(s => s && s.id === id) || null : null);
/**
 * Séance d'un journal : son contenu gardé quand le programme a changé pendant qu'elle était en cours (`log.session`),
 * sinon celle du programme (`findSessionAny`).
 * @param {World} w @param {string} clientId @param {SessionLog} log @returns {Session|null}
 */
export const sessionOfLog = (w, clientId, log) => log.session || findSessionAny(w, clientId, log.sessionId);
/**
 * Programme d'un élève tel que la séance d'un journal l'a commencé : celui d'aujourd'hui, avec le contenu gardé de cette
 * séance s'il a changé depuis. Pour les écrans de la séance (notes, vidéo, fourchette de chaque exercice).
 * @param {World} w @param {string} clientId @param {SessionLog|null|undefined} log @returns {Program|null}
 */
export function programOfLog(w, clientId, log) {
  const p = programFor(w, clientId), s = log && log.session;
  if (!p || !s) return p;
  return { ...p, sessions: p.sessions.some(x => x && x.id === s.id) ? p.sessions.map(x => (x && x.id === s.id ? s : x)) : [...p.sessions, s] };
}
/**
 * Séance retrouvée dans le programme courant, sinon dans les anciens programmes de l'élève.
 * @param {World} w @param {string} clientId @param {string} sessionId @returns {Session|null}
 */
export function findSessionAny(w, clientId, sessionId) {
  const cur = sessionOf(programFor(w, clientId), sessionId);
  if (cur) return cur;
  for (const p of w.programs || []) if (p && p.clientId === clientId) { const s = sessionOf(p, sessionId); if (s) return s; }
  return null;
}
/** Items d'une séance, dans l'ordre (tous blocs confondus). @param {Session|null|undefined} s @returns {Item[]} */
export function sessionItems(s) {
  const out = [];
  if (!s || !Array.isArray(s.blocks)) return out;
  for (const b of s.blocks) if (b && Array.isArray(b.items)) for (const it of b.items) if (it && typeof it.id === "string") out.push(it);
  return out;
}

/* ---------------- Journaux de séance ---------------- */
/** @param {Day|undefined} d @returns {SessionLog[]} */
export const logsOf = d => (d && Array.isArray(d.sessions) ? d.sessions.filter(l => l && typeof l === "object") : []);
/** @param {SessionLog} l */
export const setsOf = l => (Array.isArray(l.sets) ? l.sets.filter(s => s && typeof s === "object") : []);
/** Séance qui compte pour l'agenda : faite, ou commencée avec au moins une série. @param {SessionLog} l */
export const countsForAgenda = l => {
  if (l.status === "faite") return true;
  const s = l.sets;
  if (!Array.isArray(s)) return false;
  for (let i = 0; i < s.length; i++) if (s[i] && typeof s[i] === "object") return true;
  return false;
};
/** Au moins une séance qui compte ce jour-là ? (comme `logsOf(day).some(countsForAgenda)`, sans copie) @param {Day|undefined} day */
export function hasCounted(day) {
  const list = day && Array.isArray(day.sessions) ? day.sessions : null;
  if (!list) return false;
  for (let i = 0; i < list.length; i++) { const l = list[i]; if (l && typeof l === "object" && countsForAgenda(l)) return true; }
  return false;
}
/** Par liste de journaux (immuable) : l'autre journal de la même séance. @type {WeakMap<object, Map<string, SessionLog>>} */
const pairCache = new WeakMap();
/** @param {Day|undefined} day */
function pairsOf(day) {
  const list = day && Array.isArray(day.sessions) && day.sessions.length > 1 ? day.sessions : null;
  if (!list) return null;
  let m = pairCache.get(list);
  if (!m) {
    const pairs = m = new Map(), logs = logsOf(day).filter(countsForAgenda);
    for (const c of logs) {
      const e = c.by === "coach" && c.sessionId ? logs.find(l => l.by !== "coach" && l.sessionId === c.sessionId && !pairs.has(l.id)) : null;
      if (e) { pairs.set(c.id, e); pairs.set(e.id, c); }
    }
    pairCache.set(list, m);
  }
  return m.size ? m : null;
}
/**
 * La même séance, le même jour, notée des deux côtés (RC1-14) : par le coach (« Séance faite avec moi »), et par l'élève dans son app sans
 * réseau. Son autre journal ; null : elle n'en a qu'un. @param {Day|undefined} day @param {SessionLog} log @returns {SessionLog|null}
 */
export const twinOf = (day, log) => { const m = pairsOf(day); return (m && m.get(log.id)) || null; };
/** Ce qu'un journal raconte : ses séries ; pas encore terminé, moins que l'autre. @param {SessionLog} l */
const tells = l => (l.status === "en_cours" ? -1 : setsOf(l).length);
/**
 * Les séances du jour, chacune une fois : à lire pour compter ou lister (semaine, historique, forfait). Notée des deux côtés, on lit le
 * journal le plus complet, celui de l'élève à égalité. Les deux restent écrits, chacun par son auteur : pour changer une journée, `logsOf`.
 * @param {Day|undefined} day @returns {SessionLog[]}
 */
export function visitsOf(day) {
  const logs = logsOf(day), m = pairsOf(day);
  return m ? logs.filter(l => { const o = m.get(l.id), more = o ? tells(l) - tells(o) : 1; return more > 0 || (more === 0 && l.by !== "coach"); }) : logs;
}
/** @type {WeakMap<object, {d:number, key:string, day:Day}[]>} */
const logDaysCache = new WeakMap();
const KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
/**
 * Jours qui ont au moins un journal de séance, du plus récent au plus ancien. Mémo par objet `days` (le monde est
 * immuable : un changement crée un nouvel objet).
 * @param {Record<string, Day>} days
 */
export function logDays(days) {
  if (!days || typeof days !== "object") return [];
  let v = logDaysCache.get(days);
  if (!v) {
    v = [];
    for (const k in days) {
      const day = days[k];
      if (day && typeof day === "object" && Array.isArray(day.sessions) && day.sessions.length && KEY_RE.test(k)) {
        const d = dn(k);
        if (Number.isFinite(d)) v.push({ d, key: k, day });
      }
    }
    v.sort((a, b) => b.d - a.d);
    logDaysCache.set(days, v);
  }
  return v;
}
/** Journal « actif » d'un jour (fait ou en cours), au plus un par jour. @param {Day|undefined} d @returns {SessionLog|null} */
export function activeLog(d) {
  let best = null;
  const list = d && Array.isArray(d.sessions) ? d.sessions : [];
  for (let i = 0; i < list.length; i++) {
    const l = list[i];
    if (!l || typeof l !== "object") continue;
    if (l.status === "en_cours" || l.status === "faite") return l;
    if (!best && countsForAgenda(l)) best = l;
  }
  return best;
}
/** Le journal en cours d'un jour. @param {Day|undefined} d */
export const openLog = d => logsOf(d).find(l => l.status === "en_cours") || null;
/** Une séance commencée il y a moins de 12 h est encore « en cours », même passé la frontière du jour (4 h). */
export const LIVE_MS = 12 * 3600000;
/**
 * Séance en cours d'hier encore vivante (commencée il y a moins de 12 h), sinon null.
 * @param {Record<string, Day>} days @param {string} today @param {number} now
 * @returns {{date:string, log:SessionLog}|null}
 */
export function carriedLog(days, today, now) {
  const y = kn(dn(today) - 1);
  const l = openLog(days && days[y]);
  return l && isNum(l.startedAt) && now - l.startedAt < LIVE_MS && l.startedAt <= now + 60000 ? { date: y, log: l } : null;
}

/**
 * Délai de réponse du coach en heures, lu dans son texte (« sous 24 h en semaine » → 24, « sous 2 jours » → 48) ;
 * null si le texte ne donne pas de durée.
 * @param {import("../lib/types.js").Coach|null|undefined} coach @returns {number|null}
 */
export function replyHoursOf(coach) {
  const t = coach && typeof /** @type {any} */ (coach).replyDelay === "string" ? /** @type {any} */ (coach).replyDelay.toLowerCase() : "";
  const h = /(\d{1,3})\s*(?:h\b|heures?)/.exec(t);
  if (h) return +h[1] > 0 ? +h[1] : null;
  const d = /(\d{1,2})\s*(?:j\b|jours?)/.exec(t);
  if (d) return +d[1] > 0 ? +d[1] * 24 : null;
  if (/dans la journ[ée]e/.test(t)) return 24;
  return null;
}

/**
 * Un message du coach vaut-il réponse à ce que l'élève a écrit avant ? Pas un envoi groupé (il ne répond à personne en
 * particulier), ni la réponse à un bilan (elle parle du bilan : une question posée à côté reste ouverte, CR-03). Pour
 * fermer la question en validant le bilan, le parcours des bilans y répond à part, dans le même envoi.
 * @param {import("../lib/types.js").Message|null|undefined} m
 */
export const answersStudent = m => !!m && m.from === "coach" && !m.broadcast && !m.card && !(m.ref && m.ref.type === "bilan");

/** L'horloge de l'autre téléphone peut avancer sur la nôtre, d'une heure quand elle est réglée à la main. */
const AHEAD_MS = 2 * 3600000;
/**
 * Déjà écrit, même daté d'un peu plus tard que maintenant par l'autre téléphone : sinon la question attendrait pour se montrer, et un
 * mot déjà lu resterait « non lu ». @param {number} at @param {number} now
 */
export const written = (at, now) => at <= now + AHEAD_MS;
