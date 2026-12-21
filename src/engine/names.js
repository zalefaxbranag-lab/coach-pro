// @ts-check
/**
 * Nom d'un élève tel que le COACH le lit (cartes de la file, messages éphémères, relances, listes) : son prénom, et le
 * début de son nom seulement quand un autre élève du coach porte le même prénom (« Julie M. » ; « Julie Mo. » et
 * « Julie Ma. » quand l'initiale ne suffit pas). Une seule fonction, partout côté coach.
 * Jamais dans un texte que l'élève lit (message, brouillon, événement du fil) : lui garde son prénom tel quel.
 */
import { arr } from "./ops.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */

/** Sans accents, en minuscules, ponctuation → espace : « Chloé » et « chloe » sont le même prénom. @param {unknown} s */
const plain = s => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Un élève parti dont plus rien n'est attendu ne crée pas de confusion : il ne donne pas d'initiale aux autres pour
 * toujours. Avec un impayé, il a encore une carte : il compte.
 * @param {Client} c
 */
const around = c => c.status !== "termine" || arr(c.billing && c.billing.payments).some(p => p && p.status !== "paye");

/** Lettres du nom montrées au plus ; au-delà, le nom entier (« Martin » et « Martinez »). */
const MAX_LETTERS = 3;

/** @param {Client} c @param {Client[]} same élèves du même prénom, sans lui */
function label(c, same) {
  const first = String(c.firstName || "").trim(), last = String(c.lastName || "").trim();
  if (!same.length || !last) return first;
  const mine = plain(last);
  const others = same.map(o => plain(o.lastName)).filter(x => x && x !== mine);
  for (let k = 1; k <= MAX_LETTERS && k < last.length; k++) {
    const p = plain(last.slice(0, k));
    if (p && !others.some(x => x.startsWith(p))) return `${first} ${last[0].toUpperCase()}${last.slice(1, k).trimEnd()}.`;
  }
  return `${first} ${last}`;
}

/** @type {WeakMap<object, Map<string, string>>} */
const MEMO = new WeakMap();
/** @param {Client[]} clients */
function namesOf(clients) {
  let m = MEMO.get(clients);
  if (m) return m;
  m = new Map();
  /** @type {Map<string, Client[]>} */
  const by = new Map();
  for (const c of clients) {
    const k = c && typeof c.id === "string" ? plain(c.firstName) : "";
    if (!k) continue;
    const l = by.get(k);
    if (l) l.push(c); else by.set(k, [c]);
  }
  for (const group of by.values()) for (const c of group) m.set(c.id, label(c, group.length > 1 ? group.filter(o => o !== c && around(o)) : []));
  MEMO.set(clients, m);
  return m;
}

/**
 * Le nom à montrer au coach (« » si l'élève est inconnu ou sans prénom).
 * @param {World|null|undefined} world @param {Client|string|null|undefined} who élève, ou son identifiant
 */
export function shownName(world, who) {
  const id = typeof who === "string" ? who : who ? who.id : "";
  const n = world && Array.isArray(world.clients) ? namesOf(world.clients).get(id) : undefined;
  return n !== undefined ? n : (who && typeof who === "object" && who.firstName) || "";
}
