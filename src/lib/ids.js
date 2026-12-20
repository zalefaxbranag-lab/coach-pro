// @ts-check
/** Identifiant court, aléatoire, sûr pour les URL. */
export function uid(prefix = "") {
  const b = new Uint8Array(9);
  crypto.getRandomValues(b);
  let s = "";
  for (const x of b) s += "abcdefghijklmnopqrstuvwxyz0123456789"[x % 36];
  return prefix ? `${prefix}_${s}` : s;
}
