// @ts-check
/* Octets, texte et base64url (sans dépendance ; navigateur et Node). */
const te = new TextEncoder(), td = new TextDecoder("utf-8", { fatal: true });

/** @param {string} s @returns {Uint8Array<ArrayBuffer>} */
export const utf8 = s => /** @type {Uint8Array<ArrayBuffer>} */ (te.encode(s));
/** Rejette si les octets ne sont pas du texte valide. @param {Uint8Array} b */
export const text = b => td.decode(b);

/** @param {number} n @returns {Uint8Array<ArrayBuffer>} */
export function random(n) { const b = new Uint8Array(n); crypto.getRandomValues(b); return b; }

/** @param {Uint8Array} b */
export function b64u(b) {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
/** Rejette si ce n'est pas du base64url. @param {string} s @returns {Uint8Array<ArrayBuffer>} */
export function unb64u(s) {
  if (typeof s !== "string" || !/^[A-Za-z0-9_-]*$/.test(s)) throw new Error("base64url");
  const t = s.replace(/-/g, "+").replace(/_/g, "/"), bin = atob(t + "=".repeat((4 - (t.length % 4)) % 4)), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
/** @param {...Uint8Array} parts @returns {Uint8Array<ArrayBuffer>} */
export function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
/** Un jeton neuf : 256 bits. */
export const token = () => b64u(random(32));

/** UUID en minuscules (identifiant d'espace). `crypto.randomUUID` manque hors HTTPS et avant iOS 15.4. */
export function uuid() {
  const b = random(16);
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map(x => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
