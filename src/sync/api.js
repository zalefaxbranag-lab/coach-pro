// @ts-check
/**
 * Le serveur de liaison (relay/coachpro-sync), vu du téléphone. Il ne range que des octets chiffrés.
 * Requêtes « simples » (POST text/plain) : pas de contrôle préalable du navigateur, une réponse sur l'autre rive en un aller-retour.
 * - pas de réseau, serveur en panne ou trop occupé : `Offline` (rien n'est perdu, on réessaie) ;
 * - refus logique (lien inconnu, mot de passe faux…) : `{ error }`, à l'appelant de le dire.
 */
import { SYNC_URL } from "../config.js";
import { concat, utf8 } from "./bytes.js";

/** Le serveur n'a pas répondu, ou pas pu. `wait` : secondes à attendre avant de réessayer (0 : au choix). */
export class Offline extends Error {
  /** @param {string} why @param {number} [wait] */
  constructor(why, wait = 0) { super(why); this.name = "Offline"; this.wait = wait; }
}
/** @param {unknown} e @returns {e is Offline} */
export const isOffline = e => e instanceof Error && e.name === "Offline";

/** Adresse du serveur : en ligne ; sur une machine de développement, relayé par le serveur local (tools/serve.mjs). */
export function syncUrl() {
  const l = typeof location === "undefined" ? null : location;
  return l && /^(?:localhost|127\.0\.0\.1)$/.test(l.hostname) ? `${l.origin}/__sync` : SYNC_URL;
}

const SLOW_MS = 20000;
/**
 * @param {BodyInit} body @param {{ signal?: AbortSignal, ms?: number, keep?: boolean }} o @returns {Promise<Response>}
 */
async function send(body, o) {
  const ctl = new AbortController(), stop = () => ctl.abort();
  const t = setTimeout(stop, o.ms || SLOW_MS);
  if (o.signal) { if (o.signal.aborted) stop(); else o.signal.addEventListener("abort", stop, { once: true }); }
  try {
    const r = await fetch(syncUrl(), { method: "POST", headers: { "Content-Type": "text/plain" }, body, signal: ctl.signal, cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", ...(o.keep ? { keepalive: true } : {}) });
    if (r.status === 429) throw new Offline("trop de demandes", Number(r.headers.get("retry-after")) || 20);
    if (r.status >= 500) throw new Offline(`serveur ${r.status}`);
    return r;
  } catch (e) {
    if (isOffline(e)) throw e;
    throw new Offline(o.signal && o.signal.aborted ? "arrêté" : e instanceof Error ? `${e.name} ${e.message}`.trim().slice(0, 120) : "réseau");
  } finally {
    clearTimeout(t);
    if (o.signal) o.signal.removeEventListener("abort", stop);
  }
}

/**
 * Une demande. Rejette seulement par `Offline`. @param {string} op @param {Record<string, any>} [a]
 * @param {{ signal?: AbortSignal, ms?: number, keep?: boolean }} [o] @returns {Promise<any>}
 */
export async function call(op, a = {}, o = {}) {
  const r = await send(JSON.stringify({ op, ...a }), o);
  /** @type {any} */
  let v;
  try { v = await r.json(); } catch { throw new Offline(`réponse illisible (${r.status})`); }
  if (!v || typeof v !== "object") throw new Offline("réponse illisible");
  if (!r.ok && !v.error) throw new Offline(`refus ${r.status}`);
  return v;
}
/** Envoie un fichier chiffré : `[longueur du mot][mot][octets]`. @param {Record<string, any>} a @param {Uint8Array} bytes @param {{ signal?: AbortSignal }} [o] @returns {Promise<any>} */
export async function putFile(a, bytes, o = {}) {
  const head = utf8(JSON.stringify({ op: "file_put", ...a })), len = new Uint8Array(4);
  new DataView(len.buffer).setUint32(0, head.length);
  const r = await send(concat(len, head, bytes), { ...o, ms: 90000 });
  try { return await r.json(); } catch { throw new Offline(`réponse illisible (${r.status})`); }
}
/** Un fichier chiffré, ou null s'il n'est pas (encore) là. @param {Record<string, any>} a @param {{ signal?: AbortSignal }} [o] @returns {Promise<Uint8Array|null>} */
export async function getFile(a, o = {}) {
  const r = await send(JSON.stringify({ op: "file_get", ...a }), { ...o, ms: 90000 });
  if (!/octet-stream/.test(r.headers.get("content-type") || "")) return null;
  try { return new Uint8Array(await r.arrayBuffer()); } catch { throw new Offline("fichier coupé"); }
}
