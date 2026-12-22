// @ts-check
/* Passer son suivi de Safari à l'app de l'écran d'accueil (iPhone, iPad).
   Sur iPhone, l'icône de l'écran d'accueil ouvre une app à part, avec sa propre mémoire : c'est un choix d'Apple, rien
   n'y passe depuis Safari. L'élève inscrit dans Safari qui ajoute l'icône trouverait donc une app vide. « Copier mon
   suivi » met dans le presse-papiers un texte qui contient tout ce qui est rangé ici (l'app de l'élève arrivé par un
   lien, l'entraînement solo, la démo) et les réglages de l'app ; « Coller mon suivi », dans l'app de l'écran d'accueil,
   le range à l'identique. Rien ne sort du téléphone. Les photos et les notes vocales sont trop lourdes pour le
   presse-papiers : quand il y en a, l'écran les compte et propose un fichier qui les contient (`transferFile`, VE-08), à
   ouvrir au même endroit. Le lien d'invitation du coach, collé au même endroit, ouvre l'inscription dans l'app de l'écran
   d'accueil. */
import { idbKeys, idbReadWorld, idbWriteWorld } from "../../lib/idb.js";
import { store, repair } from "../../lib/store.js";
import { APP_NAME, LS_PREFIX } from "../../config.js";
import { clean } from "../../lib/format.js";
import { decodeInvite, isLinkApp } from "./invite-link.js";
import { BackupError, buildFile, countMedia, dropFiles, keyOf, mediaOf, openBackup, restoreFiles, tidyFiles, withoutPhotos } from "./backup-file.js";
import { dayKey, phoneTz } from "../../lib/dates.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {'demo'|'solo'} Ns */
/** @typedef {{ format: string, v: 1, at: string, worlds: Partial<Record<Ns, World>>, kv: Record<string, string> }} Transfer */
/** @typedef {{ ns: Ns, path: string, first: string, coach: string, days: number, media: number }} TransferWho */
/** @typedef {{ kind: 'suivi', transfer: Transfer, who: TransferWho } | { kind: 'lien', url: string, coach: string } | { kind: 'rien', why: string }} Pasted */

export const TRANSFER_FORMAT = "elan1-transfert";
/** Début du texte copié : compressé (gzip, base64url), ou en clair sur un navigateur qui ne compresse pas. */
export const HEAD = "ELAN1-SUIVI.";
export const HEAD_RAW = "ELAN1-SUIVI0.";
/** Plus long texte accepté au collage. */
export const MAX_PASTE = 12_000_000;
/** Réglages propres à cet appareil, qui ne passent pas : onglets ouverts, stockage persistant. L'inscription en cours
    (« elan1.join-draft ») passe, elle : copiée avant « C'est parti », elle reprend dans l'app de l'écran d'accueil à la
    même étape, réponses gardées. */
const LOCAL_ONLY = new Set(["tabs", "persist-at"].map(k => LS_PREFIX + k));
/** @type {Ns[]} */
const SPACES = ["demo", "solo"];
const NB = "\u00a0";

/** @param {any} v */
const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
/** @param {string} why @returns {Pasted} */
const no = why => ({ kind: "rien", why });

/** L'app est-elle ouverte depuis l'écran d'accueil (et non dans le navigateur) ? */
export function isStandalone() {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false;
  try { if (window.matchMedia?.("(display-mode: standalone)").matches) return true; } catch { /* rien */ }
  return /** @type {any} */ (navigator).standalone === true;
}

/**
 * L'app de l'écran d'accueil d'un iPhone ou d'un iPad : la seule à ne rien voir de ce qui est rangé dans le navigateur.
 * (Sur Android et sur ordinateur, l'app installée partage le stockage du navigateur : rien à y faire passer.)
 */
export function isIosHomeApp() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  // iPadOS se présente comme un Mac : on le reconnaît à l'écran tactile.
  const ios = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && (navigator.maxTouchPoints || 0) > 1);
  return ios && isStandalone();
}

/**
 * Réglages de l'app rangés sur cet appareil (`elan1.*`), sans ceux qui lui sont propres.
 * @param {Storage|null} [ls] @returns {Record<string, string>}
 */
export function localSettings(ls = typeof localStorage !== "undefined" ? localStorage : null) {
  /** @type {Record<string, string>} */
  const kv = {};
  if (!ls) return kv;
  try {
    for (let i = 0; i < ls.length; i++) {
      const k = ls.key(i);
      if (!k || !k.startsWith(LS_PREFIX) || LOCAL_ONLY.has(k)) continue;
      const v = ls.getItem(k);
      if (typeof v === "string" && v.length < 200000) kv[k] = v;
    }
  } catch { /* stockage refusé : pas de réglages */ }
  return kv;
}

/** @param {Uint8Array} b */
function toB64url(b) {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, /** @type {any} */ (b.subarray(i, i + 0x8000)));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
/** @param {string} t */
function fromB64url(t) {
  const s = atob(t.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (t.length % 4)) % 4));
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return b;
}
/** @param {Uint8Array} bytes @param {any} stream @returns {Promise<Uint8Array>} */
async function through(bytes, stream) {
  const out = new Response(new Blob([/** @type {BlobPart} */ (/** @type {unknown} */ (bytes))]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

/** Le texte à copier (pur, hors lecture du stockage). @param {Transfer} t @returns {Promise<string>} */
export async function encodeTransfer(t) {
  const json = JSON.stringify(t);
  const CS = /** @type {any} */ (globalThis).CompressionStream;
  if (typeof CS !== "function") return HEAD_RAW + json;
  return HEAD + toB64url(await through(new TextEncoder().encode(json), new CS("gzip")));
}

/**
 * Qui ce suivi ramène, et où rouvrir l'app : l'élève arrivé par un lien d'abord, puis le solo, sinon la démo du coach.
 * @param {Transfer} t @returns {TransferWho}
 */
export function whoOf(t) {
  const d = t.worlds.demo, s = t.worlds.solo;
  const last = t.kv[`${LS_PREFIX}last-space`] || "";
  const link = !!(d && isLinkApp(d));
  const solo = !!(s && s.me && s.me.clientId);
  /** @type {Ns} */
  const ns = solo && (!link || last === "solo") ? "solo" : d ? "demo" : "solo";
  const w = /** @type {World} */ (t.worlds[ns]);
  const path = ns === "solo" ? "/solo" : link ? "/eleve" : "/coach";
  const me = w.clients.find(c => c && c.id === (w.me && w.me.clientId));
  const first = clean((ns === "demo" && !link ? w.coach && w.coach.firstName : me && me.firstName) || "", 30);
  const coach = ns === "demo" && link ? clean((w.coach && w.coach.firstName) || "", 30) : "";
  const days = me && isObj(w.days[me.id]) ? Object.keys(w.days[me.id]).length : 0;
  const media = filesOf(t).length;
  return { ns, path, first, coach, days, media };
}

/** Photos et notes vocales citées par ce suivi (celles du fil et des bilans comprises). @param {Pick<Transfer, "worlds">} t */
export const filesOf = t => SPACES.flatMap(ns => (t.worlds[ns] ? mediaOf(/** @type {World} */ (t.worlds[ns])) : []));
/** Combien. @param {Pick<Transfer, "worlds">} t @returns {{ photos: number, vocaux: number }} */
export const fileCounts = t => countMedia(filesOf(t));

/**
 * Contrôle un suivi relu (objet issu de JSON.parse) : la moindre forme inconnue le refuse, rien n'est rangé.
 * @param {unknown} raw @returns {Pasted}
 */
export function checkTransfer(raw) {
  const r = /** @type {any} */ (raw);
  if (!isObj(r) || r.format !== TRANSFER_FORMAT || r.v !== 1 || !isObj(r.worlds) || !isObj(r.kv)) return no(`Ce texte ne vient pas de «${NB}Copier mon suivi${NB}».`);
  /** @type {Partial<Record<Ns, World>>} */
  const worlds = {};
  for (const ns of SPACES) {
    const w = r.worlds[ns];
    if (w === undefined) continue;
    if (!isObj(w) || w.v !== 1 || w.ns !== ns || !Array.isArray(w.clients) || !isObj(w.days)) return no(`Ce suivi est abîmé. Dans Safari, touche à nouveau «${NB}Copier mon suivi${NB}», puis recolle-le ici.`);
    worlds[ns] = repair(w, ns);
  }
  if (!worlds.demo && !worlds.solo) return no(`Ce suivi est vide${NB}: il n'y avait encore rien à faire passer.`);
  /** @type {Record<string, string>} */
  const kv = {};
  for (const [k, v] of Object.entries(r.kv)) if (k.startsWith(LS_PREFIX) && !LOCAL_ONLY.has(k) && typeof v === "string" && v.length < 200000) kv[k] = v;
  /** @type {Transfer} */
  const transfer = { format: TRANSFER_FORMAT, v: 1, at: typeof r.at === "string" ? r.at.slice(0, 40) : "", worlds, kv };
  return { kind: "suivi", transfer, who: whoOf(transfer) };
}

/**
 * Lien d'invitation de cette app (format 1 ou 2), copié depuis les messages du coach. `here` : adresse de l'app ouverte.
 * @param {string} href @param {{ origin: string, pathname: string }} here @returns {Pasted}
 */
export function linkOf(href, here) {
  const page = (/** @type {string} */ p) => p.replace(/index\.html$/, "");
  const tries = [href, href.replace(/[.,;:!?)\]»]+$/, "")];
  for (const h of tries) {
    /** @type {URL} */
    let u;
    try { u = new URL(h); } catch { continue; }
    if (u.origin !== here.origin || page(u.pathname) !== page(here.pathname)) return no(`Ce lien ne mène pas à ${APP_NAME}. Copie le lien envoyé par ton coach.`);
    const q = u.hash.startsWith("#/rejoindre?") ? u.hash.slice("#/rejoindre?".length) : "";
    const inv = q ? decodeInvite(Object.fromEntries(new URLSearchParams(q))) : null;
    if (inv) return { kind: "lien", url: u.href, coach: clean(inv.coach.firstName, 30) };
  }
  return no(`C'est l'adresse de ${APP_NAME}, pas un lien d'invitation. Copie le lien envoyé par ton coach.`);
}

/**
 * Relit un texte collé : le suivi copié dans Safari, le lien d'invitation du coach (même au milieu de son message), ou
 * rien de connu (avec quoi faire).
 * @param {string} text @param {{ origin: string, pathname: string }} here @returns {Promise<Pasted>}
 */
export async function readPasted(text, here) {
  const raw = String(text || "").trim();
  if (!raw) return no(`Rien à coller pour l'instant. Dans Safari, touche d'abord «${NB}Copier mon suivi${NB}».`);
  if (raw.length > MAX_PASTE) return no("Ce texte est trop long pour être ton suivi.");
  const at = raw.indexOf("ELAN1-SUIVI");
  if (at >= 0) {
    const rest = raw.slice(at);
    try {
      /** @type {string} */
      let json;
      if (rest.startsWith(HEAD)) {
        const b64 = rest.slice(HEAD.length).replace(/\s+/g, "");
        if (!/^[A-Za-z0-9_-]+$/.test(b64)) throw new Error("caractères inattendus");
        const DS = /** @type {any} */ (globalThis).DecompressionStream;
        if (typeof DS !== "function") return no(`Ce téléphone ne sait pas relire ce suivi. Mets-le à jour, puis recommence.`);
        json = new TextDecoder().decode(await through(fromB64url(b64), new DS("gzip")));
      } else if (rest.startsWith(HEAD_RAW)) json = rest.slice(HEAD_RAW.length);
      else throw new Error("début inconnu");
      return checkTransfer(JSON.parse(json));
    } catch {
      return no(`Ce suivi est incomplet${NB}: il a été coupé en route. Dans Safari, touche à nouveau «${NB}Copier mon suivi${NB}», puis recolle-le ici.`);
    }
  }
  const m = raw.match(/https?:\/\/[^\s<>"']+/i);
  if (m) return linkOf(m[0], here);
  return no(`Ce texte n'est ni ton suivi ni le lien de ton coach. Dans Safari, touche «${NB}Copier mon suivi${NB}», puis reviens ici.`);
}

/** Tout ce qui est rangé ici, avec les réglages. Rejette si le stockage ne répond pas. @param {number} now @returns {Promise<Transfer>} */
async function readHere(now) {
  if (store.has()) await store.flush(); // les derniers changements d'abord
  const keys = /** @type {any[]} */ ((await idbKeys("worlds")) || []);
  /** @type {Partial<Record<Ns, World>>} */
  const worlds = {};
  for (const ns of SPACES) {
    if (!keys.includes(ns)) continue;
    const r = await idbReadWorld(ns);
    if (r && isObj(r.world)) worlds[ns] = r.world;
  }
  return { format: TRANSFER_FORMAT, v: 1, at: new Date(now).toISOString(), worlds, kv: localSettings() };
}

/**
 * Le texte à copier dans Safari : tout ce qui est rangé ici, avec les réglages ; `files` : les photos et vocaux qui n'y
 * entrent pas. Rejette si le stockage ne répond pas.
 * @param {number} [now] @returns {Promise<{ text: string, who: TransferWho|null, files: { photos: number, vocaux: number } }>}
 */
export async function makeTransfer(now = Date.now()) {
  const t = await readHere(now);
  return { text: await encodeTransfer(t), who: t.worlds.demo || t.worlds.solo ? whoOf(t) : null, files: fileCounts(t) };
}

/** `mon-suivi-complet-elan-AAAA-MM-JJ.json` @param {number} now */
export const transferFileName = now => `mon-suivi-complet-${APP_NAME.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()}-${dayKey(now, phoneTz() || "Europe/Paris")}.json`;
/** Le même suivi, dans un fichier, photos et notes vocales comprises (VE-08). @param {number} now @param {(done: number, total: number) => void} [onStep] */
export async function transferFile(now, onStep) {
  const t = await readHere(now);
  return buildFile(/** @type {any} */ (t), filesOf(t), onStep);
}

/** Les photos et vocaux d'un fichier : à lire une fois, combien il y en a, combien n'y sont pas.
 * @typedef {{ lines: AsyncGenerator<string>, inside: { photos: number, vocaux: number }, lack: { photos: number, vocaux: number } }} FileMedia */
/**
 * Relit un fichier choisi : le suivi complet, ou une sauvegarde du mode solo. `files` : ses photos, à ranger avec
 * `applyTransfer`. @param {Blob} file @returns {Promise<{ res: Pasted, files: FileMedia|null }>}
 */
export async function readFile(file) {
  try {
    const { raw, files: lines } = await openBackup(file);
    // Une sauvegarde du mode solo : un suivi qui n'a que cet espace.
    const t = isObj(raw) && raw.format === "elan1-solo" ? { format: TRANSFER_FORMAT, v: 1, at: raw.exporteLe, worlds: { solo: raw.world }, kv: {} } : raw;
    const res = checkTransfer(t);
    if (res.kind !== "suivi") return { res: no(`Ce fichier n'est ni ton suivi ni une sauvegarde ${APP_NAME}.`), files: null };
    const all = filesOf(res.transfer), keys = new Set(raw.medias && Array.isArray(raw.medias.cles) ? raw.medias.cles : []);
    return { res, files: lines && { lines, inside: countMedia(all.filter(m => keys.has(keyOf(m)))), lack: countMedia(all.filter(m => !keys.has(keyOf(m)))) } };
  } catch (e) {
    if (e instanceof BackupError) return { res: no(e.message), files: null };
    throw e;
  }
}

/**
 * Range un suivi collé (ou venu d'un fichier, `files` : ses photos, rangées d'abord) sur cet appareil (remplace les espaces
 * qu'il contient, garde les autres) ; renvoie l'adresse à rouvrir. Une photo qui n'est pas venue ne laisse pas de case
 * vide. Rejette si l'écriture échoue (ou `BackupError` si le fichier a été coupé en route : dans Safari, tout est encore
 * là) : ce qui était rangé ici reste alors tel quel pour les espaces non écrits.
 * @param {Transfer} t @param {AsyncGenerator<string>|null} [files] @param {(done: number, total: number) => void} [onStep] @returns {Promise<string>}
 */
export async function applyTransfer(t, files = null, onStep) {
  if (store.has()) await store.flush();
  const wanted = filesOf(t);
  const { written, absent, cut } = await restoreFiles(files, wanted, onStep);
  try {
    if (cut && absent.length) throw new BackupError(`Ce fichier est incomplet${NB}: il a été coupé en route. Enregistre-le à nouveau, là où tu l'as fait.`);
    for (const ns of SPACES) {
      const w = t.worlds[ns];
      if (!w) continue;
      const res = await idbWriteWorld(ns, withoutPhotos(repair({ ...w }, ns), absent.filter(m => m.ns === ns)));
      if (!res.ok) throw new Error(`écriture de l'espace ${ns} refusée`);
    }
  } catch (e) { await dropFiles(written); throw e; }
  // Ménage : les fichiers des espaces remplacés que plus rien ne cite.
  for (const ns of SPACES) if (t.worlds[ns]) await tidyFiles(ns, wanted).catch(() => { /* place perdue, rien de plus */ });
  for (const [k, v] of Object.entries(t.kv)) {
    if (!k.startsWith(LS_PREFIX) || LOCAL_ONLY.has(k)) continue; // jamais une clé d'une autre app de la même adresse
    try { localStorage.setItem(`${LS_PREFIX}${k.slice(LS_PREFIX.length)}`, v); } catch { /* stockage plein : réglages par défaut */ }
  }
  return whoOf(t).path;
}
