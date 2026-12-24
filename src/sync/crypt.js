// @ts-check
/**
 * Chiffrement de la liaison coach–élève. Tout ce qui part d'ici est chiffré sur le téléphone (AES-GCM 256) avec une clé que
 * le serveur n'a pas : il ne range que des octets illisibles.
 *
 * - Un espace (« suivi » : un coach et un élève ; « privé » : une personne et ses appareils) a une clé de 32 octets.
 *   Les noms de ses enregistrements sont eux aussi illisibles pour le serveur (empreinte à clé).
 * - Un lien d'invitation porte 128 bits de hasard : ils ouvrent une porte (jeton) et la boîte qui contient la clé de l'espace.
 * - Un mot de passe ne quitte jamais le téléphone : on en dérive (PBKDF2, 600 000 tours) une clé de connexion, que le
 *   serveur vérifie, et une clé d'enveloppe, qu'il ne connaît pas. L'e-mail n'y va que sous forme d'empreinte.
 */
import { b64u, unb64u, utf8, text, concat, random } from "./bytes.js";
import { SECRET_RE } from "../lib/link.js";

const subtle = () => {
  const s = globalThis.crypto && globalThis.crypto.subtle;
  if (!s) { const e = new Error("chiffrement indisponible"); e.name = "CryptoUnavailable"; throw e; }
  return s;
};
/** Tours de dérivation d'un mot de passe (OWASP, PBKDF2-SHA-256). */
export const PBKDF2_ITER = 600000;

/** @typedef {{ enc: CryptoKey, mac: CryptoKey }} SpaceKeys */
/** @typedef {{ v: 1, iter: number, salt: string }} Kdf */

/** @param {Uint8Array} raw @returns {Promise<CryptoKey>} */
const master = raw => subtle().importKey("raw", /** @type {any} */ (raw), "HKDF", false, ["deriveBits", "deriveKey"]);
/** @param {string} info @param {Uint8Array} [salt] */
const hkdf = (info, salt = new Uint8Array(0)) => ({ name: "HKDF", hash: "SHA-256", salt: /** @type {any} */ (salt), info: /** @type {any} */ (utf8(info)) });
/** @param {CryptoKey} m @param {string} info @returns {Promise<CryptoKey>} */
const aesKey = (m, info) => subtle().deriveKey(hkdf(info), m, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
/** @param {CryptoKey} m @param {string} info */
const bits = async (m, info) => new Uint8Array(await subtle().deriveBits(hkdf(info), m, 256));

/** @param {string} s */
export async function sha256hex(s) {
  return [...new Uint8Array(await subtle().digest("SHA-256", utf8(s)))].map(x => x.toString(16).padStart(2, "0")).join("");
}

/* ---------- Espaces ---------- */

/** Clés d'un espace, dérivées de ses 32 octets. @param {Uint8Array} raw @returns {Promise<SpaceKeys>} */
export async function spaceKeys(raw) {
  if (!raw || raw.length !== 32) throw new Error("clé d'espace");
  const m = await master(raw);
  const mac = await subtle().importKey("raw", await bits(m, "elan1:noms"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return { enc: await aesKey(m, "elan1:contenu"), mac };
}
/** Nom d'un enregistrement, tel que le serveur le voit. @param {SpaceKeys} k @param {string} id */
export async function opaque(k, id) {
  return b64u(new Uint8Array(await subtle().sign("HMAC", k.mac, utf8(id))).subarray(0, 16));
}

/** Compression, si le navigateur sait la faire (Safari 16.4) ; sinon null. @param {Uint8Array} b @param {boolean} pack @returns {Promise<Uint8Array|null>} */
async function squeeze(b, pack) {
  const S = /** @type {any} */ (globalThis)[pack ? "CompressionStream" : "DecompressionStream"];
  if (!S) return null;
  try {
    const out = new Response(new Blob([/** @type {any} */ (b)]).stream().pipeThrough(new S("deflate-raw")));
    return new Uint8Array(await out.arrayBuffer());
  } catch (e) { if (pack) return null; throw e; }
}
const PACK_FROM = 900;

/** @param {CryptoKey} key @param {string} aad @param {Uint8Array} plain @returns {Promise<Uint8Array<ArrayBuffer>>} */
async function encrypt(key, aad, plain) {
  const iv = random(12);
  return concat(iv, new Uint8Array(await subtle().encrypt({ name: "AES-GCM", iv, additionalData: utf8(aad) }, key, /** @type {any} */ (plain))));
}
/** Rejette si la clé, le nom ou un seul octet a changé. @param {CryptoKey} key @param {string} aad @param {Uint8Array} box */
async function decrypt(key, aad, box) {
  if (box.length < 28) throw new Error("boîte trop courte");
  return new Uint8Array(await subtle().decrypt({ name: "AES-GCM", iv: /** @type {any} */ (box.subarray(0, 12)), additionalData: utf8(aad) }, key, /** @type {any} */ (box.subarray(12))));
}

/** Enregistrement chiffré. @param {SpaceKeys} k @param {string} space @param {string} oid nom opaque @param {string} id nom clair @param {any} data @returns {Promise<string>} */
export async function sealRecord(k, space, oid, id, data) {
  const raw = utf8(JSON.stringify([id, data]));
  const packed = raw.length >= PACK_FROM ? await squeeze(raw, true) : null, best = packed && packed.length < raw.length ? packed : null;
  return b64u(concat(new Uint8Array([best ? 1 : 0]), await encrypt(k.enc, `${space}/${oid}`, best || raw)));
}
/** Rejette si l'enregistrement est illisible. @param {SpaceKeys} k @param {string} space @param {string} oid @param {string} body @returns {Promise<{ id: string, data: any }>} */
export async function openRecord(k, space, oid, body) {
  const b = unb64u(body), flag = b[0];
  let raw = await decrypt(k.enc, `${space}/${oid}`, b.subarray(1));
  if (flag === 1) { const r = await squeeze(raw, false); if (!r) throw new Error("décompression indisponible"); raw = /** @type {any} */ (r); }
  const v = JSON.parse(text(raw));
  if (!Array.isArray(v) || typeof v[0] !== "string") throw new Error("enregistrement");
  return { id: v[0], data: v[1] };
}

/** Fichier chiffré (note vocale, photo), avec son type. @param {SpaceKeys} k @param {string} space @param {string} oid @param {Uint8Array} bytes @param {string} type */
export function sealFile(k, space, oid, bytes, type) {
  const t = utf8((type || "").slice(0, 100));
  return encrypt(k.enc, `${space}/f/${oid}`, concat(new Uint8Array([t.length]), t, bytes));
}
/** @param {SpaceKeys} k @param {string} space @param {string} oid @param {Uint8Array} box @returns {Promise<{ bytes: Uint8Array, type: string }>} */
export async function openFile(k, space, oid, box) {
  const b = await decrypt(k.enc, `${space}/f/${oid}`, box), n = b[0];
  return { type: text(b.subarray(1, 1 + n)), bytes: b.subarray(1 + n) };
}

/* ---------- Petites boîtes : lien, passage, mot de passe ---------- */

/** @param {CryptoKey} key @param {string} what @param {any} data */
export const sealBox = async (key, what, data) => b64u(await encrypt(key, what, utf8(JSON.stringify(data))));
/** @param {CryptoKey} key @param {string} what @param {string} box @returns {Promise<any>} */
export const openBox = async (key, what, box) => JSON.parse(text(await decrypt(key, what, unb64u(box))));

/** Secret d'un lien : 22 caractères (128 bits), à dire dans une adresse. */
export const linkSecret = () => b64u(random(16));
export { SECRET_RE };
/**
 * Porte (jeton que le serveur connaît par son empreinte) et clé de la boîte d'un secret partagé.
 * @param {string} secret @param {'lien'|'passage'} what @returns {Promise<{ door: string, key: CryptoKey }>}
 */
export async function secretKeys(secret, what) {
  if (!SECRET_RE.test(secret)) throw new Error("secret");
  const m = await master(unb64u(secret));
  return { door: b64u(await bits(m, `elan1:${what}:porte`)), key: await aesKey(m, `elan1:${what}:boite`) };
}

/** Une adresse e-mail, toujours écrite pareil. @param {string} mail */
export const cleanMail = mail => String(mail || "").normalize("NFKC").trim().toLowerCase().replace(/[\u200b-\u200f\u2060\ufeff\s]/g, "");
/** @param {string} mail */
export const okMail = mail => /^[^@\s]{1,64}@[^@\s.]+(?:\.[^@\s.]+)+$/.test(cleanMail(mail)) && cleanMail(mail).length <= 200;
/** Empreinte de l'e-mail : la seule chose que le serveur en reçoit (il la mélange encore à un secret à lui). @param {string} mail */
export const loginOf = mail => sha256hex(`elan1:compte:${cleanMail(mail)}`);

/** @returns {Kdf} */
export const newKdf = () => ({ v: 1, iter: PBKDF2_ITER, salt: b64u(random(16)) });
/**
 * Clé de connexion et clé d'enveloppe d'un mot de passe. Environ une demi-seconde sur un téléphone.
 * @param {string} password @param {Kdf} kdf @returns {Promise<{ auth: string, key: CryptoKey }>}
 */
export async function passwordKeys(password, kdf) {
  if (!kdf || kdf.v !== 1 || !(kdf.iter >= 100000 && kdf.iter <= 5000000) || typeof kdf.salt !== "string") throw new Error("réglages de mot de passe");
  const p = await subtle().importKey("raw", utf8(String(password).normalize("NFKC")), "PBKDF2", false, ["deriveBits"]);
  const m = await master(new Uint8Array(await subtle().deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: unb64u(kdf.salt), iterations: kdf.iter }, p, 256)));
  return { auth: b64u(await bits(m, "elan1:mdp:connexion")), key: await aesKey(m, "elan1:mdp:enveloppe") };
}

/** Lettres et chiffres qu'on ne confond pas à la main (Crockford : ni I, L, O, U). */
const CODE = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
/** Code de secours : 25 signes (125 bits), par groupes de 5. */
export function newRecoveryCode() {
  const b = random(25);
  let s = "";
  for (let i = 0; i < 25; i++) s += (i && i % 5 === 0 ? "-" : "") + CODE[b[i] % 32];
  return s;
}
/** Un code tapé à la main, remis au propre (« o » → 0, « l » → 1) ; « » s'il n'en est pas un. @param {string} s */
export function cleanCode(s) {
  const t = String(s || "").toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  return t.length === 25 && [...t].every(c => CODE.includes(c)) ? t : "";
}
/** @param {string} code remis au propre @returns {Promise<{ rec: string, key: CryptoKey }>} */
export async function recoveryKeys(code) {
  const m = await master(utf8(`elan1:secours:${code}`));
  return { rec: b64u(await bits(m, "elan1:secours:porte")), key: await aesKey(m, "elan1:secours:boite") };
}
