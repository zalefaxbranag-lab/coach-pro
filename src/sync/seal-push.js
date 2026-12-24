// @ts-check
/* Chiffrement d'une notification pour un appareil (RFC 8291, aes128gcm) : seul le navigateur visé peut la lire, ni le serveur de liaison
   ni celui d'Apple ou de Google. Une paire de clés neuve par envoi. */
import { b64u, concat, random, unb64u, utf8 } from "./bytes.js";

const EC = { name: "ECDH", namedCurve: "P-256" };
/** @param {Uint8Array} salt @param {Uint8Array} ikm @param {Uint8Array} info @param {number} n */
async function hkdf(salt, ikm, info, n) {
  const k = await crypto.subtle.importKey("raw", /** @type {any} */ (ikm), "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: /** @type {any} */ (salt), info: /** @type {any} */ (info) }, k, n * 8));
}

/**
 * @param {string} p clé publique de l'abonnement (p256dh) @param {string} a son secret (auth) @param {string} text
 * @param {{ pair?: CryptoKeyPair, salt?: Uint8Array }} [fixed] seulement pour les tests @returns {Promise<string>}
 */
export async function sealPush(p, a, text, fixed = {}) {
  const s = crypto.subtle, ua = unb64u(p), pair = fixed.pair || /** @type {CryptoKeyPair} */ (await s.generateKey(EC, true, ["deriveBits"]));
  const mine = new Uint8Array(await s.exportKey("raw", pair.publicKey)), theirs = await s.importKey("raw", ua, EC, false, []);
  const shared = new Uint8Array(await s.deriveBits(/** @type {any} */ ({ name: "ECDH", public: theirs }), pair.privateKey, 256));
  const ikm = await hkdf(unb64u(a), shared, concat(utf8("WebPush: info\0"), ua, mine), 32), salt = fixed.salt || random(16);
  const [cek, iv] = [await hkdf(salt, ikm, utf8("Content-Encoding: aes128gcm\0"), 16), await hkdf(salt, ikm, utf8("Content-Encoding: nonce\0"), 12)];
  const key = await s.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const box = new Uint8Array(await s.encrypt({ name: "AES-GCM", iv }, key, concat(utf8(text), new Uint8Array([2]))));
  return b64u(concat(salt, new Uint8Array([0, 0, 16, 0, mine.length]), mine, box));
}
