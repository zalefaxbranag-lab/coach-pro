// @ts-check
/* Sauvegarde et exports avec les photos et les notes vocales DEDANS (VE-08). Un seul fichier, facile à ranger et à
   retrouver ; la mémoire d'un téléphone est respectée : les fichiers passent un par un, à l'écriture comme à la lecture.

   Forme : du JSON ordinaire, une ligne par fichier (une ancienne version de l'app, ou une autre application, le relit d'un
   bloc et ignore ce qu'elle ne connaît pas) :
     {"format":"elan1-solo", …, "medias":{"photos":10,"vocaux":2,"octets":…,"laisses":{…},"cles":[…]}, "world":{…},
     "fichiers":[
     {"ns":"solo","id":"b_x","type":"image/jpeg","octets":412345,"data":"…base64…"},
     null]}
   Une sauvegarde d'avant (sans fichiers) se relit toujours.
   Trop lourd (`MAX_MEDIA_BYTES`) : les plus récents d'abord, les photos avant les vocaux, et on compte ce qui reste dehors :
   l'écran le dit avant, et propose de l'enregistrer à part. */
import { idbDel, idbGet, idbKeys, idbSet } from "../../lib/idb.js";
import { joinFr, num, plural } from "../../lib/format.js";
import { LS_PREFIX } from "../../config.js";
import { blobIdsOf } from "./spaces.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Ns} Ns */
/** Un fichier cité par un monde. `label` : la pose d'une photo de progrès. @typedef {{ ns: Ns, id: string, what: 'photo'|'vocal', at: number, date: string, label: string }} Media */
/** Combien, et leur poids. @typedef {{ photos: number, vocaux: number, octets: number }} Count */
/** Ce que le fichier emporte, ce qu'il laisse (trop lourd), et ce qui n'est plus sur l'appareil. @typedef {{ kept: Count, left: Count, lost: Count, leftList: Media[] }} Load */

/** Poids des photos et vocaux mis dans un fichier, au plus (≈ 120 photos ; le fichier pèse un tiers de plus). */
export const MAX_MEDIA_BYTES = 60 * 1024 * 1024;
/** Plus gros fichier accepté à la restauration : avec ses photos, ou d'un bloc (sauvegarde d'avant, lue en mémoire). */
export const MAX_FILE_BYTES = 140 * 1024 * 1024;
export const MAX_PLAIN_BYTES = 25 * 1024 * 1024;

const ID = /^[A-Za-z0-9_.:-]{1,80}$/;
/** Types relus (jamais de SVG : il peut porter du code). */
const TYPE = /^(?:image|audio|video)\/(?!svg)[\w.+-]{1,40}(?:;[\w .=+-]{0,60})?$/i;
const POSES = /** @type {Record<string, string>} */ ({ face: "Face", profil: "Profil", dos: "Dos" });

/* ================= Quels fichiers ================= */

/**
 * Photos et notes vocales citées par un monde : photos de progrès, photos et vocaux du fil, réponses vocales aux bilans.
 * Une seule fois chacune, les plus récentes d'abord. `clientId` : seulement celles de cet élève, sans les messages qu'il a effacés de
 * son téléphone. Tout autre fichier cité
 * dans une journée compte aussi (`blobIdsOf`) : rien ne se perd parce qu'on ne sait pas le nommer. Les plats de la démo (`plat:…`) sont livrés
 * avec l'app : rien à emporter. Pur.
 * @param {World} w @param {string} [clientId] @returns {Media[]}
 */
export function mediaOf(w, clientId) {
  /** @type {Map<string, Media>} */
  const out = new Map();
  const ns = /** @type {Ns} */ ((w && w.ns) || "demo");
  /** @param {unknown} id @param {'photo'|'vocal'} what @param {unknown} at @param {string} date @param {string} [label] */
  const add = (id, what, at, date, label = "") => { if (typeof id === "string" && id && !id.startsWith("plat:") && !out.has(id)) out.set(id, { ns, id, what, at: typeof at === "number" ? at : 0, date, label }); };
  for (const [cid, days] of Object.entries((w && w.days) || {})) {
    if (clientId && cid !== clientId) continue;
    for (const [k, d] of Object.entries(days || {})) for (const p of d && Array.isArray(d.photos) ? d.photos : []) if (p) add(p.blobId, "photo", p.at, k, POSES[p.pose] || "");
  }
  for (const m of (w && w.messages) || []) if (m && m.blobId && (!clientId || (m.clientId === clientId && !m.hiddenAt))) add(m.blobId, m.kind === "photo" ? "photo" : "vocal", m.at, "");
  for (const c of (w && w.checkins) || []) if (c && c.reply && c.reply.blobId && (!clientId || (c.clientId === clientId && !c.replyHidden))) add(c.reply.blobId, "vocal", c.validatedAt, "");
  const days = (w && w.days) || {};
  for (const id of blobIdsOf(clientId ? { ...w, days: { [clientId]: days[clientId] || {} } } : w)) add(id, "photo", 0, "");
  return [...out.values()].sort((a, b) => b.at - a.at);
}

/** @param {{ what: string, size?: number }[]} list @returns {Count} */
const count = list => ({ ...countMedia(list), octets: list.reduce((n, m) => n + (m.size || 0), 0) });
/** « 10 photos et 2 notes vocales », « une photo » ; "" s'il n'y en a pas. @param {{ photos: number, vocaux: number }} c */
export const mediaText = c => joinFr([c.photos === 1 ? "une photo" : c.photos ? plural(c.photos, "photo") : "", c.vocaux === 1 ? "une note vocale" : c.vocaux ? plural(c.vocaux, "note vocale", "notes vocales") : ""].filter(Boolean));
/** « tes 10 photos et ta note vocale ». @param {{ photos: number, vocaux: number }} c */
export const yourMedia = c => joinFr([c.photos === 1 ? "ta photo" : c.photos ? `tes ${plural(c.photos, "photo")}` : "", c.vocaux === 1 ? "ta note vocale" : c.vocaux ? `tes ${plural(c.vocaux, "note vocale", "notes vocales")}` : ""].filter(Boolean));
/** @param {{ what: string }[]} list @returns {{ photos: number, vocaux: number }} */
export const countMedia = list => ({ photos: list.filter(m => m.what === "photo").length, vocaux: list.filter(m => m.what === "vocal").length });
/** « 8,4 Mo », « 320 Ko ». @param {number} n */
export const sizeText = n => (n >= 1024 * 1024 ? `${num(n / 1024 / 1024, n < 10 * 1024 * 1024 ? 1 : 0)} Mo` : `${num(Math.max(1, Math.round(n / 1024)), 0)} Ko`);

/**
 * Choisit ce qui entre dans le fichier : les photos d'abord, les plus récentes d'abord, sans dépasser `max`. Pur.
 * @template {{ what: string, size: number }} M @param {M[]} list @param {number} [max] @returns {{ kept: M[], left: M[] }}
 */
export function pickMedia(list, max = MAX_MEDIA_BYTES) {
  /** @type {M[]} */
  const kept = [], left = [];
  let sum = 0;
  for (const m of [...list.filter(x => x.what === "photo"), ...list.filter(x => x.what !== "photo")]) {
    if (sum + m.size <= max) { kept.push(m); sum += m.size; } else left.push(m);
  }
  return { kept, left };
}

/** Même clé que `putBlob` (lib/store.js). @param {{ ns: Ns, id: string }} m */
export const keyOf = m => `${m.ns}:${m.id}`;
/** @param {Media} m @returns {Promise<Blob|null>} */
const fileOf = async m => { const b = await idbGet("blobs", keyOf(m)); return b instanceof Blob && b.size > 0 ? b : null; };

/** Contenu d'un fichier en base64 (natif sur téléphone : ni boucle ni copie). @param {Blob} blob @returns {Promise<string>} */
async function base64Of(blob) {
  if (typeof FileReader === "function") {
    return new Promise((ok, no) => {
      const r = new FileReader();
      r.onload = () => { const s = String(r.result); ok(s.slice(s.indexOf(",") + 1)); };
      r.onerror = () => no(r.error || new Error("fichier illisible"));
      r.readAsDataURL(blob);
    });
  }
  const b = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, /** @type {any} */ (b.subarray(i, i + 0x8000)));
  return btoa(s);
}
/** @param {string} b64 @param {string} type @returns {Blob} */
function blobOf(b64, type) {
  /** @type {Uint8Array[]} */
  const parts = [];
  for (let i = 0; i < b64.length; i += 1 << 20) { // par blocs de 1 Mo (multiple de 4)
    const s = atob(b64.slice(i, i + (1 << 20))), b = new Uint8Array(s.length);
    for (let k = 0; k < s.length; k++) b[k] = s.charCodeAt(k);
    parts.push(b);
  }
  return new Blob(/** @type {BlobPart[]} */ (/** @type {unknown} */ (parts)), { type });
}

/** Ce qui peut entrer, ce qui reste dehors, ce qui n'est plus là. @param {Media[]} list @param {number} [max] */
async function sort(list, max) {
  /** @type {(Media & { size: number })[]} */
  const here = [], lost = [];
  for (const m of list) {
    const b = await fileOf(m).catch(() => null);
    if (b) here.push({ ...m, size: b.size }); else lost.push({ ...m, size: 0 });
  }
  return { ...pickMedia(here, max), lost };
}

/** Ceux qui sont vraiment rangés sur cet appareil. @param {Media[]} list @returns {Promise<Set<string>>} clés « espace:id » */
export async function onDevice(list) {
  const want = new Set(list.map(keyOf));
  return new Set(/** @type {string[]} */ ((/** @type {unknown[]} */ (await idbKeys("blobs")) || []).filter(k => typeof k === "string" && want.has(k))));
}

/* ================= Écrire ================= */

/**
 * Fabrique le fichier : l'enveloppe (`head`), puis chaque photo et vocal, un par un. `onStep(fait, total)`.
 * @param {Record<string, any>} head @param {Media[]} list @param {(done: number, total: number) => void} [onStep] @param {number} [max]
 * @returns {Promise<{ blob: Blob, load: Load }>}
 */
export async function buildFile(head, list, onStep = () => {}, max = MAX_MEDIA_BYTES) {
  const s = await sort(list, max), load = { kept: count(s.kept), left: count(s.left), lost: count(s.lost), leftList: s.left };
  const medias = { photos: load.kept.photos, vocaux: load.kept.vocaux, octets: load.kept.octets, laisses: { photos: load.left.photos, vocaux: load.left.vocaux }, cles: s.kept.map(keyOf) };
  const { world, ...env } = head;
  const first = JSON.stringify({ ...env, medias, ...(world !== undefined ? { world } : {}) });
  /** @type {BlobPart[]} */
  const parts = [`${first.slice(0, -1)},\n"fichiers":[\n`];
  let done = 0;
  onStep(0, s.kept.length);
  for (const m of s.kept) {
    const b = await fileOf(m);
    // Un Blob par ligne : le texte ne reste pas en mémoire, le navigateur le range où il veut.
    if (b) parts.push(new Blob([`{"ns":${JSON.stringify(m.ns)},"id":${JSON.stringify(m.id)},"type":${JSON.stringify(b.type || (m.what === "photo" ? "image/jpeg" : "audio/mp4"))},"octets":${b.size},"data":"`, await base64Of(b), `"},\n`]));
    onStep(++done, s.kept.length);
  }
  parts.push(`${END}\n`);
  return { blob: new Blob(parts, { type: "application/json" }), load };
}

/**
 * Le document lisible avec ses photos : `htmlOf` l'écrit en sachant ce qui y entre vraiment ; il est coupé à `MARK`, et
 * les images y entrent une par une.
 * @param {(load: Load) => string} htmlOf @param {Media[]} list @param {(m: Media) => string} caption texte déjà échappé
 * @param {(done: number, total: number) => void} [onStep] @param {number} [max]
 * @returns {Promise<{ blob: Blob, load: Load }>}
 */
export async function buildDocument(htmlOf, list, caption, onStep = () => {}, max = MAX_MEDIA_BYTES) {
  const s = await sort(list, max), load = { kept: count(s.kept), left: count(s.left), lost: count(s.lost), leftList: s.left };
  const [before, after = ""] = htmlOf(load).split(MARK);
  /** @type {BlobPart[]} */
  const parts = [before];
  let done = 0;
  onStep(0, s.kept.length);
  for (const m of [...s.kept].sort((a, b) => b.at - a.at)) {
    const b = await fileOf(m);
    if (b) {
      const src = `data:${TYPE.test(b.type) ? b.type : m.what === "photo" ? "image/jpeg" : "audio/mp4"};base64,`;
      parts.push(new Blob(m.what === "photo"
        ? [`<figure><img alt="${caption(m)}" src="${src}`, await base64Of(b), `"><figcaption>${caption(m)}</figcaption></figure>`]
        : [`<figure class="son"><audio controls preload="none" src="${src}`, await base64Of(b), `"></audio><figcaption>${caption(m)}</figcaption></figure>`]));
    }
    onStep(++done, s.kept.length);
  }
  parts.push(after);
  return { blob: new Blob(parts, { type: "text/html;charset=utf-8" }), load };
}
/** Où entrent les photos dans le document lisible. */
export const MARK = "<!--fichiers-->";

/* ================= Relire ================= */

/** Un fichier relu, ligne par ligne, sans jamais le charger en entier. @param {Blob} file @param {number} [step] @returns {AsyncGenerator<string>} */
export async function* linesOf(file, step = 1 << 20) {
  const dec = new TextDecoder();
  let buf = "", from = 0;
  for (let at = 0; at < file.size; at += step) {
    buf += dec.decode(await file.slice(at, at + step).arrayBuffer(), { stream: true });
    let i;
    while ((i = buf.indexOf("\n", from)) >= 0) { yield buf.slice(0, i); buf = buf.slice(i + 1); from = 0; }
    from = buf.length;
  }
  buf += dec.decode();
  if (buf) yield buf;
}

/** Fichier refusé : `message` se lit tel quel. */
export class BackupError extends Error {}
/** Dernière ligne d'un fichier entier. */
const END = "null]}";

/**
 * Ouvre une sauvegarde : son enveloppe (à valider par l'appelant), et ses fichiers s'il y en a (`files` : à lire une seule
 * fois). Rejette `BackupError` si le fichier n'en est pas une.
 * @param {Blob} file @param {number} [maxPlain] taille maximale d'une sauvegarde d'un bloc
 * @returns {Promise<{ raw: any, files: AsyncGenerator<string>|null }>}
 */
export async function openBackup(file, maxPlain = MAX_PLAIN_BYTES) {
  const no = () => new BackupError("Ce fichier est illisible : ce n'est pas une sauvegarde.");
  if (file.size > MAX_FILE_BYTES) throw new BackupError("Ce fichier est trop gros pour être une sauvegarde.");
  const lines = linesOf(file);
  const one = await lines.next(), two = one.done ? one : await lines.next();
  if (!one.done && !two.done && one.value.startsWith("{") && one.value.endsWith(",") && two.value === '"fichiers":[') {
    try { return { raw: JSON.parse(`${one.value.slice(0, -1)}}`), files: lines }; } catch { throw no(); }
  }
  // D'un bloc : une sauvegarde d'avant, ou sans photo.
  if (file.size > maxPlain) throw new BackupError("Ce fichier est trop gros pour être une sauvegarde.");
  /** @type {any} */
  let raw;
  try { raw = JSON.parse(await file.text()); } catch { throw no(); }
  // Un fichier remis en forme par une autre app : ses photos sont là, mais plus une par ligne.
  return { raw, files: raw && Array.isArray(raw.fichiers) ? linesIn(raw.fichiers) : null };
}
/** @param {any[]} list @returns {AsyncGenerator<string>} */
async function* linesIn(list) { for (const e of list) if (e) yield JSON.stringify(e); yield END; }

/**
 * Range les fichiers d'une sauvegarde sur cet appareil : seulement ceux que `wanted` cite, un par un. Un fichier déjà là
 * reste. En cas d'échec (place, stockage), ce qui vient d'être écrit est repris, et l'erreur remonte : rien n'a changé.
 * Fichier coupé en route : ce qui se lit est rangé, `cut` le dit (à l'appelant de demander, ou de tout reprendre).
 * @param {AsyncGenerator<string>|null} files @param {Media[]} wanted @param {(done: number, total: number) => void} [onStep]
 * @returns {Promise<{ written: string[], absent: Media[], cut: boolean }>} `absent` : cités, ni dans le fichier ni sur l'appareil
 */
export async function restoreFiles(files, wanted, onStep = () => {}) {
  const want = new Map(wanted.map(m => [keyOf(m), m]));
  const here = await onDevice(wanted);
  /** @type {string[]} */
  const written = [];
  let cut = !!files;
  onStep(here.size, want.size);
  try {
    if (files) for await (const line of files) {
      if (line.trim() === END) { cut = false; break; }
      /** @type {any} */
      let e;
      try { e = JSON.parse(line.endsWith(",") ? line.slice(0, -1) : line); } catch { break; } // la ligne coupée
      const key = e && `${e.ns}:${e.id}`;
      if (!e || typeof e.id !== "string" || !ID.test(e.id) || !want.has(key) || here.has(key)) continue;
      if (typeof e.type !== "string" || !TYPE.test(e.type) || typeof e.data !== "string") continue;
      const b = blobOf(e.data, e.type);
      if (!b.size || (typeof e.octets === "number" && e.octets !== b.size)) continue;
      await idbSet("blobs", key, b);
      written.push(key);
      here.add(key);
      onStep(here.size, want.size);
    }
  } catch (err) {
    await dropFiles(written);
    throw err;
  }
  return { written, absent: wanted.filter(m => !here.has(keyOf(m))), cut };
}

/** @param {string[]} keys */
export async function dropFiles(keys) { for (const k of keys) try { await idbDel("blobs", k); } catch { /* il sera repris au prochain ménage */ } }

/** Fichiers d'un espace que plus rien ne cite, après une restauration. @param {Ns} ns @param {Media[]} wanted */
export async function tidyFiles(ns, wanted) {
  const keep = new Set(wanted.map(keyOf));
  const keys = /** @type {unknown[]} */ ((await idbKeys("blobs")) || []);
  await dropFiles(/** @type {string[]} */ (keys.filter(k => typeof k === "string" && k.startsWith(`${ns}:`) && !keep.has(k))));
}

/**
 * Un monde restauré sans une partie de ses photos (sauvegarde d'avant) : leurs vignettes vides s'en vont, tout le reste
 * demeure. Pur. @param {World} w @param {Media[]} absent @returns {World}
 */
export function withoutPhotos(w, absent) {
  const gone = new Set(absent.filter(m => m.what === "photo").map(m => m.id));
  if (!gone.size) return w;
  /** @type {World["days"]} */
  const days = {};
  for (const [cid, byDay] of Object.entries(w.days)) {
    days[cid] = {};
    for (const [k, d] of Object.entries(byDay)) {
      const list = Array.isArray(d.photos) ? d.photos : null;
      if (!list || !list.some(p => p && p.blobId && gone.has(p.blobId))) { days[cid][k] = d; continue; }
      const photos = list.filter(p => !(p && p.blobId && gone.has(p.blobId))), { photos: _, ...rest } = d;
      days[cid][k] = photos.length ? { ...rest, photos } : rest;
    }
  }
  return { ...w, days };
}

/* ================= Enregistrer sur le téléphone ================= */

/** iPhone, iPad : la feuille de partage (« Enregistrer dans Fichiers ») ; ailleurs, un téléchargement. */
export function isIos() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && (navigator.maxTouchPoints || 0) > 1);
}
/** @param {File[]} files */
const canShare = files => { try { const n = /** @type {any} */ (navigator); return !!files.length && typeof n.canShare === "function" && n.canShare({ files }); } catch { return false; } };

/**
 * Enregistre un fichier déjà prêt, pendant le toucher (Safari l'exige). @param {string} name @param {Blob} blob
 * @returns {Promise<'partage'|'telecharge'|'annule'>}
 */
export async function saveFile(name, blob) {
  const file = isIos() && typeof File === "function" ? new File([blob], name, { type: blob.type }) : null;
  if (file && canShare([file])) {
    try { await /** @type {any} */ (navigator).share({ files: [file] }); return "partage"; } catch (e) { if (/** @type {any} */ (e)?.name === "AbortError") return "annule"; }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.rel = "noopener";
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return "telecharge";
}

/** « photo-2026-12-21-face.jpg » @param {Media} m @param {string} type @param {number} i */
export const photoName = (m, type, i) => `photo-${m.date || new Date(m.at || 0).toISOString().slice(0, 10)}${m.label ? `-${m.label.toLowerCase()}` : ""}${i ? `-${i + 1}` : ""}.${/png/.test(type) ? "png" : /webp/.test(type) ? "webp" : /heic/.test(type) ? "heic" : "jpg"}`;
/** Les photos, prêtes à enregistrer. @param {Media[]} list @returns {Promise<File[]>} */
export async function photoFiles(list) {
  /** @type {File[]} */
  const out = [];
  /** @type {Map<string, number>} */
  const seen = new Map();
  for (const m of list) {
    if (m.what !== "photo") continue;
    const b = await fileOf(m).catch(() => null);
    if (!b) continue;
    const base = photoName(m, b.type, 0), i = seen.get(base) || 0;
    seen.set(base, i + 1);
    out.push(new File([b], photoName(m, b.type, i), { type: b.type || "image/jpeg" }));
  }
  return out;
}
/** Enregistre des photos : dans Photos par la feuille de partage (iPhone), sinon une par une. @param {File[]} files @returns {Promise<'partage'|'telecharge'|'annule'>} */
export async function savePhotos(files) {
  if (canShare(files) && isIos()) {
    try { await /** @type {any} */ (navigator).share({ files }); return "partage"; } catch (e) { if (/** @type {any} */ (e)?.name === "AbortError") return "annule"; }
  }
  for (const f of files) { await saveFile(f.name, f); await new Promise(r => setTimeout(r, 250)); }
  return "telecharge";
}

/* ================= Dernière sauvegarde ================= */

const LAST_KEY = `${LS_PREFIX}derniere-sauvegarde`;
/** `left` : laissés dehors (trop lourds) ; `all` : combien il y en avait, ceux déjà perdus compris ; `full` : tout ce qui est
 * sur ce téléphone, le suivi avec un coach compris (élève invité). @typedef {{ at: number, photos: number, vocaux: number, left: number, all: number, full?: boolean }} LastBackup */
/** @param {number} at @param {Pick<Load, "kept"|"left"|"lost">|null} load @returns {LastBackup} */
export function backupMark(at, load) {
  const n = (/** @type {Count} */ c) => c.photos + c.vocaux;
  return load ? { at, photos: load.kept.photos, vocaux: load.kept.vocaux, left: n(load.left), all: n(load.kept) + n(load.left) + n(load.lost) } : { at, photos: 0, vocaux: 0, left: 0, all: 0 };
}
/** La dernière sauvegarde faite sur cet appareil, ou null. @returns {LastBackup|null} */
export function lastBackup() {
  try {
    const v = JSON.parse(localStorage.getItem(LAST_KEY) || "null"), n = (/** @type {unknown} */ x) => (typeof x === "number" && x > 0 ? x : 0);
    return v && typeof v.at === "number" ? { at: v.at, photos: n(v.photos), vocaux: n(v.vocaux), left: n(v.left), all: n(v.all), full: v.full === true } : null;
  } catch { return null; }
}
/** @param {LastBackup|null} v */
export function noteBackup(v) { try { if (v) localStorage.setItem(LAST_KEY, JSON.stringify(v)); else localStorage.removeItem(LAST_KEY); } catch { /* réglage perdu : rien de grave */ } }
