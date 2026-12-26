// @ts-check
/**
 * Le monde d'un téléphone, découpé en enregistrements : ce qui se partage avec l'autre (espace « suivi » de chaque élève), et ce
 * qui reste à soi mais suit la personne sur ses appareils (espace « privé »). Pur.
 *
 * Le tri se fait ICI, sur le téléphone de qui possède la donnée, avant tout envoi :
 * - l'élève n'envoie que ce qu'il partage (engine/shared.js) : ni poids, ni forme, ni repas, ni photos d'un partage coupé, sauf ce qui
 *   est transmis pour sa sécurité ; jamais ses échanges avec l'assistant ; de son cycle, le jour ou ce qu'il ressent s'il le
 *   choisit, jamais les dates ni l'abondance ;
 * - le coach n'envoie ni ses notes, ni l'argent, ni ses étiquettes, ni ses notes de programme, ni ses modèles.
 *
 * Un enregistrement a un nom clair (« day:2026-12-24 ») et une valeur (`get()`), calculée seulement si l'objet du monde dont il vient
 * (`ref`, ou `ctx` pour ce qui change la façon de le lire) n'est plus le même que la dernière fois.
 */
import { coachClient, coachDecision, coachEvent, coachPainDays, coachSwap } from "../engine/shared.js";
import { easeFor } from "../engine/cycle.js";
import { signsOf, cycleShared, cycleFeltShared } from "../domain/cycle-day.js";
import { coachCheckin } from "../engine/checkin.js";
import { rulesOf, todayOf } from "../engine/util.js";
import { isErased } from "../engine/erased.js";
import { extra, isObj, overlay, patch } from "./merge.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {'coach'|'eleve'} Role */
/** @typedef {{ id: string, ref: any, ctx: any, get: () => any }} Entry */

/** Champs d'un élève que le coach garde pour lui. */
const COACH_ONLY = ["billing", "notes", "tags", "phone"];
/** Champs de son profil que le coach garde pour lui. */
const COACH_SELF = ["revenueBefore", "hello"];
/** Champs d'un programme que le coach garde pour lui : ses notes, et d'où vient la copie. */
const PROGRAM_ONLY = ["coachNotes", "templateId", "templateVersion", "templateItems", "templateHead", "templateSessions", "source"];
/** Réglages de l'élève qui ne regardent que son téléphone. */
const STUDENT_ONLY = ["billing", "notes", "tags", "phone", "hideWeight", "lossSeen", "ownTrackers"];

/** @param {any} o @param {string[]} keys */
function omit(o, keys) {
  if (!keys.some(k => o[k] !== undefined)) return o;
  const out = { ...o };
  for (const k of keys) delete out[k];
  return out;
}

/* ================= Ce que l'autre reçoit ================= */

/** @param {any} c le coach */
const sharedCoach = c => omit(c, COACH_SELF);
/** @param {any} p */
const sharedProgram = p => omit(p, PROGRAM_ONLY);

/** La fiche de l'élève, vue de l'autre côté. @param {Client} c @param {Role} role */
export function sharedClient(c, role) {
  if (role === "coach") return omit(c, COACH_ONLY);
  /** @type {any} */
  const out = { ...omit(coachClient(c), STUDENT_ONLY) }; // repas gardés pour soi : sa journée type et ses suivis aussi
  if (out.consent) out.consent = omit(out.consent, ["off", "priv", "said"]);
  if (out.cycle && !cycleShared(out)) delete out.cycle;
  // Une grossesse dite à l'assistant seulement : le coach n'en sait rien (engine/care.js).
  if (out.health && out.health.said && out.health.said.priv) out.health = omit(out.health, ["said"]);
  return out;
}

/**
 * Une journée telle que l'élève l'envoie : sans ce qu'il ne partage pas (`coachPainDays` garde ce qui est transmis pour sa sécurité),
 * les échanges d'exercices sans la gêne privée qui les a causés, et le cycle réduit à « règles » ou non. L'élève partage son ressenti :
 * le sien et ses signes suivent, avec ce que sa séance en fait (`level`), jamais le flux.
 * @param {World} w @param {Client} c @param {string} date @returns {Day}
 */
export function sharedDay(w, c, date) {
  const days = w.days[c.id] || {}, seen = coachPainDays(c, days, rulesOf(w, c.id).painThreshold)[date] || days[date];
  /** @type {any} */
  let d = seen;
  if (d.own) { const { own: _, ...rest } = d; d = rest; } // ses suivis gardés pour lui (engine/trackers.js)
  if (d.cycle) {
    const { cycle, ...rest } = d, on = !!(c.cycle && c.cycle.enabled), signs = signsOf(cycle), ease = easeFor(c, days[date]);
    const seenOf = !on || !cycleShared(c) ? {} : { ...(cycle.flow ? { flow: cycle.flow === "aucun" ? "aucun" : "moyen" } : {}),
      ...(cycleFeltShared(c) ? { ...(cycle.feel ? { feel: cycle.feel } : {}), ...(signs.length ? { signs } : {}), ...(ease ? { level: ease.level } : {}) } : {}) };
    d = Object.keys(seenOf).length ? { ...rest, cycle: seenOf } : rest;
  }
  if (Array.isArray(d.sessions) && d.sessions.some((/** @type {any} */ s) => s && Array.isArray(s.subs) && s.subs.length)) {
    d = { ...d, sessions: d.sessions.map((/** @type {any} */ s) => (s && Array.isArray(s.subs) && s.subs.length ? { ...s, subs: s.subs.map((/** @type {any} */ x) => { const why = coachSwap(w, c, date, x); return why === x.why ? x : { ...x, why }; }) } : s)) };
  }
  return d;
}

/** @param {any} m @param {Role} role @param {Client} c */
function sharedMessage(m, role, c) {
  if (role === "coach" || m.from !== "app") return m;
  const text = coachEvent(c, m);
  return text === m.text ? m : { ...m, text };
}
/** Le bilan sans ce que l'élève ne partage pas. @param {World} w @param {Client} c @param {any} k */
const sharedCheckin = (w, c, k) => coachCheckin(c, k, todayOf(c, k.submittedAt || k.validatedAt || weekEnd(k.week)), rulesOf(w, c.id).painThreshold);
/** Fin de la semaine d'un bilan, en instant (le mot du bilan la date) : le même partout, quel que soit le moment où on le lit. @param {unknown} week */
const weekEnd = week => { const t = typeof week === "string" ? Date.parse(`${week}T12:00:00Z`) : NaN; return Number.isFinite(t) ? t + 6 * 864e5 : Date.now(); };

/**
 * Un objet du monde (`v`), tel que l'autre le reçoit. undefined : rien.
 * @param {World} w @param {string} cid @param {string} id nom de l'enregistrement @param {any} v @param {Role} role
 */
export function sharedOf(w, cid, id, v, role) {
  if (v === undefined || v === null) return undefined;
  const [kind, name] = split(id);
  if (kind === "coach") return sharedCoach(v);
  if (kind === "program") return sharedProgram(v);
  if (kind === "client") return sharedClient(v, role);
  if (role === "coach") return v;
  const c = w.clients.find(x => x && x.id === cid);
  if (!c) return v;
  if (kind === "day") return sharedDay(w, c, name);
  if (kind === "msg") return sharedMessage(v, role, c);
  if (kind === "checkin") return sharedCheckin(w, c, v);
  if (kind === "decision") return coachDecision(w, v);
  return v;
}

/** Rangés par élève, une fois par liste (immuable). @type {WeakMap<object, Map<string, any[]>>} */
const GROUPS = new WeakMap();
/** Les éléments d'une liste du monde qui parlent de cet élève. @param {any[]} list @param {string} cid @returns {any[]} */
function of(list, cid) {
  let g = GROUPS.get(list);
  if (!g) {
    g = new Map();
    for (const x of list) if (x && typeof x.clientId === "string" && typeof x.id === "string") { const l = g.get(x.clientId); if (l) l.push(x); else g.set(x.clientId, [x]); }
    GROUPS.set(list, g);
  }
  return g.get(cid) || NONE_LIST;
}
/** @type {any[]} */
const NONE_LIST = [];

/**
 * Les enregistrements de l'espace « suivi » d'un élève, tels que ce téléphone les écrit.
 * @param {World} w @param {string} cid @param {Role} role @returns {Entry[]}
 */
export function sharedEntries(w, cid, role) {
  const c = w.clients.find(x => x && x.id === cid);
  if (!c) return [];
  /** @type {Entry[]} */
  const out = [];
  const days = w.days[cid] || {}, ctx = role === "eleve" ? shareCtx(w, c) : null;
  /** @param {string} id @param {any} v */
  const add = (id, v) => { out.push({ id, ref: v, ctx, get: () => sharedOf(w, cid, id, v, role) }); };
  // Le profil du coach est à lui : le téléphone de l'élève ne l'écrit jamais.
  if (w.coach && role === "coach") add("coach", w.coach);
  add("client", c);
  for (const p of of(w.programs, cid)) add(`program:${p.id}`, p);
  for (const date in days) if (days[date]) add(`day:${date}`, days[date]);
  for (const m of of(w.messages, cid)) add(`msg:${m.id}`, m);
  for (const k of of(w.checkins, cid)) add(`checkin:${k.id}`, k);
  for (const d of of(w.decisions, cid)) add(`decision:${d.id}`, d);
  return out;
}
/**
 * Ce qui change la lecture des journées, des bilans et des décisions d'un élève : ses partages, sa santé, son cycle, le seuil de
 * douleur. Le même objet tant que rien n'a bougé. @type {Map<string, { on: any[], x: object }>}
 */
const CTX = new Map();
/** @param {World} w @param {Client} c */
function shareCtx(w, c) {
  const on = [c.consent, c.health, c.cycle, rulesOf(w, c.id).painThreshold, c.timezone], was = CTX.get(c.id);
  if (was && was.on.every((v, i) => v === on[i])) return was.x;
  const x = {};
  CTX.set(c.id, { on, x });
  return x;
}
const NONE = {};

/* ================= Ce qui ne suit que la personne ================= */

/** Bac d'une carte de la file : 32 petits enregistrements plutôt qu'un gros qui grossit avec les mois. @param {string} id */
function bucket(id) { let h = 7; for (let i = 0; i < id.length; i++) h = (Math.imul(h, 31) + id.charCodeAt(i)) >>> 0; return (h % 32).toString(32); }
/** Cartes par bac, par objet `cards` (immuable). @type {WeakMap<object, Record<string, any>>} */
const BUCKETS = new WeakMap();
/** @param {World} w */
function cardBuckets(w) {
  const all = w.cards || NONE;
  let b = BUCKETS.get(all);
  if (!b) { b = {}; for (const id in all) (b[bucket(id)] ||= {})[id] = /** @type {any} */ (all)[id]; BUCKETS.set(all, b); }
  return b;
}

/**
 * Ce que la personne garde pour elle d'un objet du monde, sous ce nom. undefined : rien de plus que ce qui est partagé.
 * @param {World} w @param {string} id @param {Role} role @returns {any}
 */
export function privateOf(w, id, role) {
  const [kind, name] = split(id);
  if (kind === "moi") return role === "coach" && w.coach ? { createdAt: w.createdAt, coach: w.coach } : undefined;
  if (kind === "cards") return cardBuckets(w)[name];
  const cid = role === "eleve" ? w.me.clientId || "" : name, v = entityOf(w, cid, id);
  if (v === undefined) return undefined;
  if (kind === "assistant") return v;
  if (role === "coach") return kind === "client" ? (isErased(v) ? v : extra(v, sharedClient(v, "coach"))) : kind === "program" ? (v.clientId ? extra(v, sharedProgram(v)) : v) : undefined;
  if (kind === "client") return { createdAt: w.createdAt, client: extra(omit(v, COACH_ONLY), sharedClient(v, "eleve")) }; // jamais l'argent ni les notes du coach
  return extra(v, sharedOf(w, cid, id, v, "eleve"));
}

/**
 * Les enregistrements de l'espace privé d'une personne.
 * @param {World} w @param {Role} role @returns {Entry[]}
 */
export function privateEntries(w, role) {
  /** @type {Entry[]} */
  const out = [];
  /** @param {string} id @param {any} ref @param {any} ctx */
  const add = (id, ref, ctx) => { out.push({ id, ref, ctx, get: () => privateOf(w, id, role) }); };
  if (role === "coach") {
    if (w.coach) add("moi", w.coach, w.createdAt);
    for (const c of w.clients) if (c) add(`client:${c.id}`, c, null);
    for (const p of w.programs) if (p) add(`program:${p.id}`, p, null);
    for (const k in cardBuckets(w)) add(`cards:${k}`, w.cards, null);
    return out;
  }
  const c = w.clients.find(x => x && x.id === w.me.clientId);
  if (!c) return out;
  const days = w.days[c.id] || {}, ctx = shareCtx(w, c);
  add(`client:${c.id}`, c, w.createdAt);
  for (const date in days) if (days[date]) add(`day:${date}`, days[date], ctx);
  for (const m of of(w.messages, c.id)) if (m.from === "app") add(`msg:${m.id}`, m, ctx);
  for (const k of of(w.checkins, c.id)) add(`checkin:${k.id}`, k, ctx);
  for (const d of of(w.decisions, c.id)) add(`decision:${d.id}`, d, ctx);
  for (const t of (w.assistant && w.assistant[c.id]) || []) if (t) add(`assistant:${t.id}`, t, null);
  return out;
}

/* ================= Ce qui arrive ================= */

/** Rang d'un message dans le fil : par heure, à la suite de ceux de la même heure. @template {{ at?: number }} T @param {T[]} list @param {T} x @returns {T[]} */
function byTime(list, x) {
  const at = typeof x.at === "number" ? x.at : Infinity;
  let i = list.length;
  while (i > 0 && /** @type {any} */ (list[i - 1]).at > at) i--;
  return [...list.slice(0, i), x, ...list.slice(i)];
}
/** Remplace, ajoute ou retire un élément nommé d'une liste du monde. @param {any[]} list @param {string} id @param {any} next undefined : retiré @param {boolean} timed */
function put(list, id, next, timed) {
  const i = list.findIndex(x => x && x.id === id);
  if (next === undefined) return i < 0 ? list : list.filter((_, j) => j !== i);
  if (i < 0) return timed ? byTime(list, next) : [...list, next];
  return list[i] === next ? list : list.map((x, j) => (j === i ? next : x));
}
/** @type {Record<string, 'programs'|'messages'|'checkins'|'decisions'>} */
const LISTS = { program: "programs", msg: "messages", checkin: "checkins", decision: "decisions" };

/** Facturation neutre du téléphone de l'élève : l'argent reste chez le coach. @param {any} c */
const NO_BILL = c => ({ formula: "mensuel", price: 0, start: typeof c.since === "string" ? c.since : "2026-01-01", payments: [] });

/** L'objet du monde dont parle un enregistrement. @param {World} w @param {string} cid élève de l'espace @param {string} id @returns {any} */
export function entityOf(w, cid, id) {
  const [kind, name = ""] = split(id);
  if (kind === "coach") return w.coach || undefined;
  if (kind === "client") return w.clients.find(c => c && c.id === (name || cid));
  if (kind === "day") return (w.days[cid] || {})[name];
  if (kind === "assistant") return ((w.assistant && w.assistant[cid]) || []).find(t => t && t.id === name);
  const list = LISTS[kind];
  return list ? /** @type {any[]} */ (w[list]).find(x => x && x.id === name) : undefined;
}
/** @param {string} id @returns {[string, string]} */
export const split = id => { const i = id.indexOf(":"); return i < 0 ? [id, ""] : [id.slice(0, i), id.slice(i + 1)]; };

/** Remet l'objet à sa place (undefined : l'enlève). @param {World} w @param {string} cid @param {string} id @param {any} next @returns {World} */
export function setEntity(w, cid, id, next) {
  const [kind, name] = split(id);
  if (kind === "coach") return next === undefined || next === w.coach ? w : { ...w, coach: next };
  if (kind === "client") {
    const clients = put(w.clients, name || cid, next, false);
    return clients === w.clients ? w : { ...w, clients };
  }
  if (kind === "day") {
    const days = w.days[cid] || {};
    if (days[name] === next) return w;
    const own = { ...days };
    if (next === undefined) delete own[name]; else own[name] = { ...next, date: name, sessions: Array.isArray(next.sessions) ? next.sessions : [] };
    return { ...w, days: { ...w.days, [cid]: own } };
  }
  if (kind === "assistant") {
    const all = w.assistant || {}, cur = all[cid] || [], list = put(cur, name, next, true);
    return list === cur ? w : { ...w, assistant: { ...all, [cid]: list } };
  }
  const key = LISTS[kind];
  if (!key) return w;
  const list = put(/** @type {any[]} */ (w[key]), name, next, key === "messages" || key === "decisions");
  return list === w[key] ? w : { ...w, [key]: list };
}

/** Ce qui s'écrit d'un bloc : deux journées types ne se mélangent pas. */
const WHOLE = ["mealPlan", "targets"];
/**
 * Un enregistrement partagé a changé de `from` à `to` : l'objet entier suit. Neuf ici : il naît avec ce qu'on avait gardé de privé
 * sur lui (`priv`, un appareil neuf). Pur.
 * @param {World} w @param {string} cid @param {string} id @param {any} from @param {any} to undefined : retiré @param {Role} role @param {any} [priv] @returns {World}
 */
export function applyShared(w, cid, id, from, to, role, priv) {
  const cur = entityOf(w, cid, id), [kind] = split(id);
  if (to === undefined || to === null) return kind === "coach" || kind === "client" || cur === undefined ? w : setEntity(w, cid, id, undefined);
  let next = cur === undefined ? overlay(to, priv) : patch(cur, from, to);
  // Journée type ou repère gardés pour soi, et l'autre vient d'en écrire : les siens entiers, jamais un mélange des deux.
  if (kind === "client" && cur) for (const k of WHOLE) if (to[k] && cur[k] && !(from && from[k]) && next[k] !== cur[k]) next = { ...next, [k]: to[k] };
  if (kind === "client" && role === "eleve" && !next.billing) next = { ...next, billing: NO_BILL(next), notes: [], tags: [] };
  if (kind === "client" && role === "coach") next = { ...next, ...(next.billing ? {} : { billing: NO_BILL(next) }), ...(next.notes ? {} : { notes: [] }), ...(next.tags ? {} : { tags: [] }) };
  if (kind === "client" && next.id !== cid) next = { ...next, id: cid };
  return next === cur ? w : setEntity(w, cid, id, next);
}

/**
 * Un enregistrement privé a changé (écrit par un autre appareil de la même personne). L'objet partagé dont il parle n'est pas encore
 * là : rien, il le prendra en arrivant (`priv` d'`applyShared`). Pur.
 * @param {World} w @param {string} id @param {any} from @param {any} to @param {Role} role @returns {World}
 */
export function applyPrivate(w, id, from, to, role) {
  const [kind, name] = split(id), cid = role === "eleve" ? w.me.clientId || "" : name;
  if (kind === "moi") {
    if (!to || !to.coach) return w;
    const coach = patch(w.coach || undefined, from && from.coach, to.coach);
    return coach === w.coach && w.createdAt === to.createdAt ? w : { ...w, coach, createdAt: typeof to.createdAt === "number" ? to.createdAt : w.createdAt };
  }
  if (kind === "cards") {
    const f = isObj(from) ? from : {}, t = isObj(to) ? to : {}, cards = { ...w.cards };
    let hit = false;
    for (const k of new Set([...Object.keys(f), ...Object.keys(t)])) {
      const v = patch(/** @type {any} */ (cards)[k], f[k], t[k]);
      if (v === /** @type {any} */ (cards)[k]) continue;
      hit = true;
      if (v === undefined) delete cards[k]; else cards[k] = v;
    }
    return hit ? { ...w, cards } : w;
  }
  if (kind === "client" && role === "eleve") {
    const n = to && typeof to.createdAt === "number" && to.createdAt !== w.createdAt ? { ...w, createdAt: to.createdAt } : w;
    return privPatch(n, cid, id, from && from.client, to && to.client);
  }
  if (kind === "assistant") return setEntity(w, cid, id, to === null ? undefined : to);
  // Un élève qui a effacé son compte n'a plus d'espace partagé : le coach garde sa fiche, réduite, entière ici.
  if (kind === "client" && role === "coach" && isObj(to) && isErased(/** @type {any} */ (to))) { const cur = entityOf(w, "", id); return setEntity(w, "", id, cur ? patch(cur, from, to) : to); }
  if (kind === "program" && role === "coach") {
    const cur = entityOf(w, "", id), whole = isObj(to) && Array.isArray(to.sessions); // un modèle à lui, entier
    if (whole || (cur && !cur.clientId)) return setEntity(w, "", id, to === undefined || to === null ? undefined : cur ? patch(cur, from, to) : to);
  }
  return privPatch(w, cid, id, from, to);
}
/** @param {World} w @param {string} cid @param {string} id @param {any} from @param {any} to @returns {World} */
function privPatch(w, cid, id, from, to) {
  const cur = entityOf(w, cid, id);
  if (cur === undefined) return w;
  const next = patch(cur, from || {}, to || {});
  return next === cur ? w : setEntity(w, cid, id, next);
}

/**
 * Ce qu'on avait gardé de privé sur un objet partagé, à partir de l'enregistrement privé du même nom.
 * @param {string} id nom dans l'espace partagé @param {string} cid @param {Role} role @param {(id: string) => any} base lit un enregistrement privé
 */
export function privateFor(id, cid, role, base) {
  const [kind] = split(id);
  if (kind === "coach") return undefined;
  if (kind === "client") { const v = base(`client:${cid}`); return role === "eleve" ? v && v.client : v; }
  return role === "coach" && kind !== "program" ? undefined : base(id);
}

/** Un élève et tout ce qui parle de lui, retirés de cet appareil. @param {World} w @param {string} cid @returns {World} */
export function dropClient(w, cid) {
  if (!w.clients.some(c => c && c.id === cid)) return w;
  const { [cid]: _d, ...days } = w.days, not = (/** @type {any} */ x) => !(x && x.clientId === cid);
  return { ...w, clients: w.clients.filter(c => !(c && c.id === cid)), days, programs: w.programs.filter(not), messages: w.messages.filter(not), checkins: w.checkins.filter(not), decisions: w.decisions.filter(not) };
}

/* ================= Fichiers ================= */

/** Fichiers cités par un enregistrement partagé : notes vocales, photos. @param {string} id @param {any} v @returns {string[]} */
export function blobsIn(id, v) {
  if (!v) return [];
  const [kind] = split(id);
  if (kind === "msg") return typeof v.blobId === "string" ? [v.blobId] : [];
  if (kind === "checkin") return v.reply && typeof v.reply.blobId === "string" ? [v.reply.blobId] : [];
  if (kind === "day") return [...(Array.isArray(v.photos) ? v.photos : []), ...(Array.isArray(v.meals) ? v.meals : [])].map((/** @type {any} */ p) => p && p.blobId).filter((/** @type {any} */ x) => typeof x === "string");
  return [];
}
