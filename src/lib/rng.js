// @ts-check
/** Générateur pseudo-aléatoire à graine (mulberry32) : même graine, même monde. */
export function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const r = {
    next,
    /** @param {number} a @param {number} b */
    range: (a, b) => a + (b - a) * next(),
    /** @param {number} a @param {number} b entier inclusif */
    int: (a, b) => Math.floor(a + (b - a + 1) * next()),
    /** @param {number} p */
    chance: p => next() < p,
    /** @template T @param {T[]} arr @returns {T} */
    pick: arr => arr[Math.floor(next() * arr.length)],
    /** Loi normale (Box-Muller). */
    normal: (mean = 0, sd = 1) => {
      const u = 1 - next(), v = next();
      return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    },
    /** Sous-générateur indépendant et reproductible. @param {string|number} label */
    fork: label => rng(hash(`${seed}:${label}`)),
  };
  return r;
}
/** Hash 32 bits (FNV-1a) d'une chaîne. @param {string} s */
export function hash(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
