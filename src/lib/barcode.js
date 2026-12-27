// @ts-check
/**
 * Le code-barres d'un produit (EAN-13, UPC-A, EAN-8) dans une photo, n'importe où et dans n'importe quel sens. Safari n'a pas de lecteur
 * à lui ; celui-ci tient en un fichier, sans dépendance, et marche sans réseau. Trois temps :
 * 1. où : un code-barres est l'endroit où tous les contrastes vont dans le même sens (tenseur de structure, par petits carrés) ;
 * 2. quoi : des lignes parallèles traversent cet endroit ; sur chacune, barres et espaces se lisent par leurs crêtes, pas par un seuil ;
 * 3. sûr : un code n'est rendu que si plusieurs lignes disent la même chose, clé de contrôle comprise. Un doute : rien. Un mauvais code
 *    donnerait les calories d'un autre produit ; une photo sans réponse se relit autrement (l'étiquette).
 * Pur : une image en gris entre, un code ou null sort.
 */

/** @typedef {{ data: Uint8Array|Uint8ClampedArray, w: number, h: number }} Gray */
/** `code` vide : des barres vues, pas assez nettes pour être sûr. `x`, `y`, `len` : où elles sont, pour les relire de plus près. @typedef {{ code: string, votes: number, x: number, y: number, len: number }} Found */

/** Largeurs des quatre traits de chaque chiffre (espace, barre, espace, barre), à gauche ; à droite les mêmes, couleurs inversées. */
const L = [[3, 2, 1, 1], [2, 2, 2, 1], [2, 1, 2, 2], [1, 4, 1, 1], [1, 1, 3, 2], [1, 2, 3, 1], [1, 1, 1, 4], [1, 3, 1, 2], [1, 2, 1, 3], [3, 1, 1, 2]];
/** L'autre jeu de gauche : les mêmes, lus à l'envers. */
const G = L.map(p => [...p].reverse());
/** Le premier chiffre d'un EAN-13 n'a pas de barres : il se lit dans l'alternance des deux jeux (1 : le second). */
const FIRST = [0b000000, 0b001011, 0b001101, 0b001110, 0b010011, 0b011001, 0b011100, 0b010101, 0b010110, 0b011010];

/** La clé de contrôle est-elle juste ? @param {string} code */
export function checkDigit(code) {
  if (!/^(?:\d{8}|\d{12,14})$/.test(code)) return false;
  let s = 0;
  for (let i = code.length - 2, k = 3; i >= 0; i--, k = 4 - k) s += Number(code[i]) * k;
  return (10 - (s % 10)) % 10 === Number(code[code.length - 1]);
}

/**
 * Le profil le long d'une ligne : gris moyen de `band` lignes serrées. Hors de l'image : blanc.
 * @param {Gray} im @param {number} x @param {number} y @param {number} dx @param {number} dy @param {number} n @param {number} band @param {Float32Array} out
 */
function profile(im, x, y, dx, dy, n, band, out) {
  const { data, w, h } = im, half = (band - 1) / 2;
  for (let i = 0; i < n; i++) {
    let s = 0, k = 0;
    for (let b = 0; b < band; b++) {
      const px = x + dx * i - dy * (b - half), py = y + dy * i + dx * (b - half);
      if (px < 0 || py < 0 || px >= w - 1 || py >= h - 1) continue;
      const ix = px | 0, iy = py | 0, fx = px - ix, fy = py - iy, o = iy * w + ix;
      s += (data[o] * (1 - fx) + data[o + 1] * fx) * (1 - fy) + (data[o + w] * (1 - fx) + data[o + w + 1] * fx) * fy;
      k++;
    }
    out[i] = k ? s / k : 255;
  }
}

const MAX_EDGES = 1400, BLOCK = 48;
const extAt = new Float32Array(MAX_EDGES + 2), extV = new Float32Array(MAX_EDGES + 2), edge = new Float32Array(MAX_EDGES + 2), near = new Float32Array(512);
/** Le contraste autour de chaque bloc de la ligne (avec ses deux voisins). @param {Float32Array} p @param {number} n */
function contrast(p, n) {
  const blocks = Math.min(512, Math.ceil(n / BLOCK));
  let lo0 = 255, hi0 = 0, lo1 = 255, hi1 = 0;
  for (let b = 0; b <= blocks; b++) {
    let lo = 255, hi = 0;
    for (let i = b * BLOCK, z = Math.min(n, i + BLOCK); i < z; i++) { const v = p[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
    if (b) near[b - 1] = Math.max(hi0, hi1, hi) - Math.min(lo0, lo1, lo);
    lo0 = lo1; hi0 = hi1; lo1 = lo; hi1 = hi;
  }
}
/**
 * Les bords des barres : entre deux crêtes qui se suivent (une claire, une sombre), là où le profil passe à mi-hauteur. Une barre fine et
 * floue, qui n'atteint jamais un seuil commun, a quand même sa crête. Rend le nombre de bords et si le premier entre dans une barre.
 * @param {Float32Array} p @param {number} n @param {number} soft part du contraste voisin sous laquelle une crête n'est que du bruit
 * @returns {{ m: number, dark: boolean }}
 */
function edges(p, n, soft) {
  let e = 0, up = true, at = 0, v = p[0];
  for (let b = 0, i = 1; i < n && e <= MAX_EDGES; b++) {
    const T = Math.max(5, near[Math.min(511, b)] * soft), z = Math.min(n, (b + 1) * BLOCK);
    for (; i < z && e <= MAX_EDGES; i++) {
      const x = p[i];
      if (up) { if (x > v) { v = x; at = i; } else if (v - x > T) { extAt[e] = at; extV[e++] = v; up = false; v = x; at = i; } } else if (x < v) { v = x; at = i; } else if (x - v > T) { extAt[e] = at; extV[e++] = v; up = true; v = x; at = i; }
    }
  }
  if (e <= MAX_EDGES) { extAt[e] = at; extV[e] = v; e++; }
  for (let k = 0; k + 1 < e; k++) {
    const a = extAt[k] | 0, z = extAt[k + 1] | 0, mid = (extV[k] + extV[k + 1]) / 2, down = extV[k] > extV[k + 1];
    // le passage à mi-hauteur le plus raide entre les deux crêtes
    let best = (a + z) / 2, slope = -1;
    for (let i = a; i < z; i++) {
      const u = p[i], q = p[i + 1];
      if (down ? u >= mid && q < mid : u <= mid && q > mid) { const s = Math.abs(q - u); if (s > slope) { slope = s; best = i + (mid - u) / (q - u); } }
    }
    edge[k] = best;
  }
  return { m: e - 1, dark: e > 1 && extV[0] > extV[1] };
}

/** Les 20 dessins possibles d'un chiffre de gauche : dix du premier jeu, dix du second ; à droite, les dix premiers. */
const SHAPES = [...L, ...G];
/** Les bords mesurés d'un candidat, ramenés à des largeurs. */
const run = new Float32Array(59);

/**
 * Ce que coûte chaque chiffre possible à chaque place : la distance entre les largeurs lues et celles du dessin. `g` : ce que l'encre, ou
 * le flou, ajoute aux barres et enlève aux espaces. La distance entre deux bords de même sens n'en dépend pas : elle compte aussi.
 * `sharp` : une photo floue rapproche toutes les largeurs de leur moyenne (un trait fin paraît plus large, un trait large plus fin) ; les
 * dessins sont rapprochés d'autant. 1 : photo nette.
 * @param {number} sides @param {number} g @param {number} sharp @param {Float32Array} out @returns {number} le coût du meilleur dessin à chaque place, additionné
 */
function costs(sides, g, sharp, out) {
  const flat = 1.75 * (1 - sharp);
  const both = sides === 6, mid = 3 + sides * 4;
  let sum = 0;
  for (let d = 0; d < sides * 2; d++) {
    const left = d < sides, k = left ? 3 + d * 4 : mid + 5 + (d - sides) * 4, s = left ? g : -g;
    const a = run[k] + s, b = run[k + 1] - s, c = run[k + 2] + s, e = run[k + 3] - s, z = 7 / (a + b + c + e);
    let best = 99;
    for (let v = 0; v < 20; v++) {
      const o = d * 20 + v;
      if (v > 9 && !(both && left)) { out[o] = 99; continue; }
      const q = SHAPES[v], e1 = a * z - q[0] * sharp - flat, e2 = b * z - q[1] * sharp - flat, e3 = c * z - q[2] * sharp - flat, e4 = e * z - q[3] * sharp - flat;
      const x = e1 * e1 + e2 * e2 + e3 * e3 + e4 * e4 + ((e1 + e2) * (e1 + e2) + (e2 + e3) * (e2 + e3)) * 1.5;
      out[o] = Math.min(12, x);
      if (x < best) best = x;
    }
    sum += Math.min(12, best);
  }
  return sum;
}

const trial = new Float32Array(240);
/**
 * Un code commence-t-il au bord `i` (l'entrée d'une barre) ? `sides` : chiffres de chaque côté (6 pour un EAN-13, 4 pour un EAN-8). Rend
 * ce que coûte chaque chiffre, pas un code : une ligne seule ne décide de rien. @param {number} i @param {number} sides @param {number} m
 * @returns {{ c: Float32Array, cost: number, to: number }|null}
 */
function readAt(i, sides, m) {
  const runs = 11 + sides * 8;
  if (i + runs >= m) return null;
  const mid = 3 + sides * 4, end = mid + 5 + sides * 4, mod = (edge[i + runs] - edge[i]) / (11 + sides * 14);
  if (mod < 0.7) return null;
  for (let k = 0; k < runs; k++) run[k] = (edge[i + k + 1] - edge[i + k]) / mod;
  // sur une bouteille, les traits se resserrent vers le bord : chaque chiffre se compare à son voisin, pas à la moyenne du code
  let was = 0;
  for (let d = 0; d < sides * 2; d++) {
    const k = d < sides ? 3 + d * 4 : mid + 5 + (d - sides) * 4, s = run[k] + run[k + 1] + run[k + 2] + run[k + 3];
    if (s < 3 || s > 12 || (was && (s < was * 0.68 || s > was * 1.47))) return null;
    was = s;
  }
  // les trois repères (début, milieu, fin) ne sont faits que de traits fins
  for (let k = 0; k < 11; k++) {
    const j = k < 3 ? k : k < 8 ? mid + k - 3 : end + k - 8, near = k < 3 ? 3 : k < 8 ? mid + 5 : end - 4, v = run[j] * 7 / (run[near] + run[near + 1] + run[near + 2] + run[near + 3]);
    if (v < 0.25 || v > 2.2) return null;
  }
  // la bavure et le flou qui expliquent le mieux tout le code, repères compris
  let cost = 1e9, g = 0, sharp = 1;
  const attempt = (/** @type {number} */ t, /** @type {number} */ f) => {
    let x = costs(sides, t, f, trial);
    for (let k = 0; k < 11; k++) { const j = k < 3 ? k : k < 8 ? mid + k - 3 : end + k - 8, bar = (j < mid + 5 ? (j < 3 ? k % 2 === 0 : (j - mid) % 2 === 1) : (j - end) % 2 === 0), e = run[j] + (bar ? -t : t) - 1; x += Math.min(2, e * e); }
    if (x < cost) { cost = x; g = t; sharp = f; }
  };
  for (let t = -0.6; t < 0.7; t += 0.2) attempt(t, 1);
  if (cost > sides * 2 * 2.2) return null;
  attempt(g - 0.1, 1); attempt(g + 0.1, 1);
  const g0 = g;
  for (const f of [0.88, 0.76, 0.66]) for (const t of [g0, g0 - 0.12, g0 + 0.12]) attempt(t, f);
  if (cost > sides * 2 * 1.05) return null;
  const c = new Float32Array(sides * 40);
  costs(sides, g, sharp, c);
  return { c, cost: cost / (sides * 2), to: i + runs };
}

/**
 * Les deux codes les moins chers dont la clé est juste, et dont le premier chiffre se lit dans l'alternance des deux jeux. L'écart entre
 * les deux dit à quel point c'est sûr. @param {Float32Array} c coûts additionnés @param {number} sides @returns {{ code: string, cost: number, gap: number }}
 */
function solve(c, sides) {
  let b1 = 1e9, b2 = 1e9, code = "";
  for (let f = 0; f < (sides === 6 ? 10 : 1); f++) {
    // pour chaque reste de la clé (0 à 9), les deux meilleurs débuts de code
    let v1 = new Float64Array(10).fill(1e9), v2 = new Float64Array(10).fill(1e9), t1 = new Array(10).fill(""), t2 = new Array(10).fill("");
    v1[f] = 0; t1[f] = sides === 6 ? String(f) : "";
    for (let d = 0; d < sides * 2; d++) {
      const w = d % 2 ? 1 : 3, off = d * 20 + (sides === 6 && d < 6 && (FIRST[f] >> (5 - d)) & 1 ? 10 : 0);
      const n1 = new Float64Array(10).fill(1e9), n2 = new Float64Array(10).fill(1e9), u1 = new Array(10).fill(""), u2 = new Array(10).fill("");
      for (let s = 0; s < 10; s++) for (const [val, txt] of /** @type {[number, string][]} */ ([[v1[s], t1[s]], [v2[s], t2[s]]])) {
        if (val >= 1e9) continue;
        for (let v = 0; v < 10; v++) {
          const x = val + c[off + v], to = (s + v * w) % 10;
          if (x < n1[to]) { n2[to] = n1[to]; u2[to] = u1[to]; n1[to] = x; u1[to] = txt + v; } else if (x < n2[to]) { n2[to] = x; u2[to] = txt + v; }
        }
      }
      v1 = n1; v2 = n2; t1 = u1; t2 = u2;
    }
    for (const [x, t] of /** @type {[number, string][]} */ ([[v1[0], t1[0]], [v2[0], t2[0]]])) if (x < b1) { b2 = b1; b1 = x; code = t; } else if (x < b2) b2 = x;
  }
  return { code, cost: b1, gap: b2 - b1 };
}

/** Un candidat sur une ligne. @typedef {{ sides: number, c: Float32Array, cost: number, at: number, len: number, back: boolean }} Hit */
/** @param {Gray} im @param {number} x @param {number} y @param {number} dx @param {number} dy @param {number} n @param {number} band @param {Float32Array} buf @param {(h: Hit) => void} hit */
function line(im, x, y, dx, dy, n, band, buf, hit) {
  if (n < 60) return;
  profile(im, x, y, dx, dy, n, band, buf);
  contrast(buf, n);
  /** @type {Hit[]} */
  const seen = [];
  for (const soft of [0.2, 0.1, 0.35, 0.06]) {
    const { m, dark } = edges(buf, n, soft);
    if (m < 44) continue;
    for (const back of [false, true]) {
      // dans l'autre sens, les mêmes bords, comptés depuis la fin
      if (back) for (let i = 0, j = m - 1; i <= j; i++, j--) { const t = n - 1 - edge[i]; edge[i] = n - 1 - edge[j]; edge[j] = t; }
      for (let i = (back && m % 2 ? !dark : dark) ? 0 : 1; i + 43 < m; i += 2) {
        const a = readAt(i, 6, m), z = a || eight(i, m, n);
        if (!z) continue;
        const from = edge[i], to = edge[z.to], at = (from + to) / 2;
        seen.push({ sides: a ? 6 : 4, c: z.c, cost: z.cost, at: back ? n - 1 - at : at, len: to - from, back });
      }
    }
    if (seen.some(h => h.cost < 0.12)) break;
  }
  // la même forme vue à deux finesses : la plus nette seulement, dans chaque sens
  seen.sort((p, q) => p.cost - q.cost).forEach((h, k) => { if (!seen.slice(0, k).some(o => o.back === h.back && Math.abs(o.at - h.at) < o.len * 0.3)) hit(h); });
}
/** Un EAN-8 est court : il lui faut aussi ses deux marges blanches. @param {number} i @param {number} m @param {number} n */
function eight(i, m, n) {
  const a = readAt(i, 4, m);
  if (!a || a.cost > 0.7) return null;
  const mod = (edge[a.to] - edge[i]) / 67, before = edge[i] - (i ? edge[i - 1] : 0), after = (a.to + 1 < m ? edge[a.to + 1] : n) - edge[a.to];
  return before > mod * 4.5 && after > mod * 4.5 ? a : null;
}

/** L'image, plus petite d'un facteur entier (moyenne de carrés). @param {Gray} im @param {number} f @returns {Gray} */
function shrink(im, f) {
  if (f <= 1) return im;
  const w = Math.floor(im.w / f), h = Math.floor(im.h / f), data = new Uint8Array(w * h), { data: src, w: sw } = im, k = 1 / (f * f);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0;
    for (let j = 0; j < f; j++) { const o = (y * f + j) * sw + x * f; for (let i = 0; i < f; i++) s += src[o + i]; }
    data[y * w + x] = s * k;
  }
  return { data, w, h };
}

const CELL = 8;
/**
 * Où sont les barres : les endroits où presque tous les contrastes vont dans un seul sens, du plus net au moins net, avec ce sens.
 * @param {Gray} im image réduite (≈ 800 px) @param {number} max @returns {{ x: number, y: number, a: number }[]}
 */
function places(im, max) {
  const { data, w, h } = im, cw = Math.floor(w / CELL), ch = Math.floor(h / CELL);
  if (cw < 6 || ch < 4) return [];
  const xx = new Float32Array(cw * ch), yy = new Float32Array(cw * ch), xy = new Float32Array(cw * ch);
  for (let y = 1; y < ch * CELL - 1 && y < h - 1; y++) for (let x = 1; x < cw * CELL - 1 && x < w - 1; x++) {
    const o = y * w + x, gx = data[o + 1] - data[o - 1], gy = data[o + w] - data[o - w], c = ((y / CELL) | 0) * cw + ((x / CELL) | 0);
    xx[c] += gx * gx; yy[c] += gy * gy; xy[c] += gx * gy;
  }
  // moyenne sur 5 × 5 carrés (40 px) : la taille d'un bout de code-barres
  const R = 2, score = new Float32Array(cw * ch), ang = new Float32Array(cw * ch);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    let a = 0, b = 0, c = 0, full = 0;
    for (let j = Math.max(0, y - R); j <= Math.min(ch - 1, y + R); j++) for (let i = Math.max(0, x - R); i <= Math.min(cw - 1, x + R); i++) {
      const o = j * cw + i, u = Math.sqrt(xx[o] + yy[o]) || 1; // racine : un reflet très fort ne cache pas des barres plus pâles
      a += xx[o] / u; b += yy[o] / u; c += xy[o] / u;
      if (xx[o] + yy[o] > 2500) full++;
    }
    const one = Math.sqrt((a - b) * (a - b) + 4 * c * c), all = a + b || 1, o = y * cw + x;
    score[o] = one / all > 0.45 ? one * (one / all) * full : 0;
    ang[o] = Math.atan2(2 * c, a - b) / 2;
  }
  const out = [];
  for (let k = 0; k < max; k++) {
    let best = -1, v = 0;
    for (let o = 0; o < score.length; o++) if (score[o] > v) { v = score[o]; best = o; }
    if (best < 0) break;
    const x = best % cw, y = (best / cw) | 0;
    out.push({ x: (x + 0.5) * CELL, y: (y + 0.5) * CELL, a: ang[best] });
    for (let j = Math.max(0, y - 4); j <= Math.min(ch - 1, y + 4); j++) for (let i = Math.max(0, x - 4); i <= Math.min(cw - 1, x + 4); i++) score[j * cw + i] = 0;
  }
  return out;
}

/** Un endroit de l'image où plusieurs lignes ont vu la même forme. @typedef {{ sides: number, c: Float32Array, n: number, w: number, cost: number, x: number, y: number, a: number, len: number }} Group */
/**
 * Ce qu'il faut pour rendre un code : assez de lignes, un second code nettement plus loin, et chaque chiffre lu bien plus près de son
 * dessin que du suivant (`doubt`). Un reflet ou un pli sur deux chiffres peut laisser la clé juste : c'est ce dernier point qui l'arrête.
 */
const NEED = { lines: 4, gap: 1.6, cost: 0.75, doubt: 0.4 };

/** Le code d'un groupe, et à quel point il est sûr. @param {Group} g */
function judge(g) {
  const r = solve(g.c, g.sides), left = g.sides === 6 ? FIRST[Number(r.code[0])] : 0, digits = g.sides === 6 ? r.code.slice(1) : r.code;
  let doubt = 0;
  for (let d = 0; d < digits.length; d++) {
    const off = d * 20 + (d < 6 && (left >> (5 - d)) & 1 ? 10 : 0), mine = g.c[off + Number(digits[d])] / g.w;
    let other = 1e9;
    for (let v = 0; v < 10; v++) if (v !== Number(digits[d])) other = Math.min(other, g.c[off + v] / g.w);
    doubt = Math.max(doubt, (mine + 0.05) / (other + 0.05));
  }
  return { code: r.code, gap: r.gap / g.w, cost: r.cost / g.w / (g.sides * 2), doubt };
}

/**
 * Lit le code-barres d'une image en gris. `ms` : temps de recherche au plus (une assiette n'en a pas : on n'y passe pas la soirée). null :
 * aucune barre. Un code vide : il y en a un, illisible à cette distance (`readBarcode` de la même photo, recadrée et plus grande, y arrive souvent).
 * @param {Gray} im @param {{ ms?: number, now?: () => number, why?: (g: Group[], judge: (g: Group) => any, found: Found|null) => void }} [o] @returns {Found|null}
 */
export function readBarcode(im, { ms = 1500, now = () => performance.now(), why } = {}) {
  const t0 = now(), a = scan(im, { ms: ms * 0.7, now, why });
  // rien : la même, deux fois plus petite. Le grain et la trame d'impression s'effacent, les gros traits restent.
  if ((a && a.code) || Math.max(im.w, im.h) < 700) return a;
  const b = scan(shrink(im, 2), { ms: ms - (now() - t0), now, why });
  return b && (b.code || !a) ? { ...b, x: b.x * 2, y: b.y * 2, len: b.len * 2 } : a;
}

/** @param {Gray} im @param {{ ms: number, now: () => number, why?: (g: Group[], judge: (g: Group) => any, found: Found|null) => void }} o @returns {Found|null} */
function scan(im, { ms, now, why }) {
  const t0 = now(), diag = Math.ceil(Math.hypot(im.w, im.h)) + 20, buf = new Float32Array(diag), late = () => now() - t0 > ms;
  /** @type {Group[]} */
  const groups = [];
  /** @type {Found|null} */
  let found = null;
  /** Une ligne entière à travers (x, y), dans le sens `a`, ou `reach` px de chaque côté. @param {number} x @param {number} y @param {number} a @param {number} band @param {number} [reach] @returns {Group[]} */
  const across = (x, y, a, band, reach = diag) => {
    const dx = Math.cos(a), dy = Math.sin(a);
    let lo = -reach, hi = reach;
    if (Math.abs(dx) > 1e-6) { const p = -x / dx, q = (im.w - 1 - x) / dx; lo = Math.max(lo, Math.min(p, q)); hi = Math.min(hi, Math.max(p, q)); } else if (x < 0 || x >= im.w) return [];
    if (Math.abs(dy) > 1e-6) { const p = -y / dy, q = (im.h - 1 - y) / dy; lo = Math.max(lo, Math.min(p, q)); hi = Math.min(hi, Math.max(p, q)); } else if (y < 0 || y >= im.h) return [];
    lo -= 8; hi += 8; // un code coupé au ras de la photo garde ses deux bords : au-delà de l'image, c'est du blanc
    const n = Math.min(diag, Math.floor(hi - lo)), sx = x + dx * lo, sy = y + dy * lo;
    /** @type {Group[]} */
    const met = [];
    line(im, sx, sy, dx, dy, n, band, buf, h => {
      const cx = sx + dx * h.at, cy = sy + dy * h.at, dir = h.back ? a + Math.PI : a;
      let g = groups.find(k => k.sides === h.sides && Math.abs(k.len - h.len) < k.len * 0.2 && Math.cos(k.a - dir) > 0.9 && Math.abs((cx - k.x) * Math.cos(k.a) + (cy - k.y) * Math.sin(k.a)) < k.len * 0.12 && Math.hypot(cx - k.x, cy - k.y) < k.len);
      if (!g) { g = { sides: h.sides, c: new Float32Array(h.c.length), n: 0, w: 0, cost: 0, x: cx, y: cy, a: dir, len: h.len }; groups.push(g); }
      const w = 1 / (0.06 + h.cost); // une ligne nette compte plus que dix lignes brouillées
      for (let i = 0; i < h.c.length; i++) g.c[i] += h.c[i] * w;
      g.n++; g.w += w; g.cost += h.cost;
      if (!met.includes(g)) met.push(g);
    });
    return met;
  };
  /** @param {Group} g */
  const sure = g => {
    if (g.n < NEED.lines + (g.sides === 4 ? 2 : 0)) return false;
    const r = judge(g);
    if (r.gap < NEED.gap || r.cost > NEED.cost || r.doubt > NEED.doubt) return false;
    found = { code: r.code, votes: g.n, x: g.x, y: g.y, len: g.len };
    return true;
  };
  /** Une ligne a vu quelque chose : on en trace d'autres tout autour. Un code se lit dans les deux sens, un seul a une clé juste. @param {Group[]} met */
  const closer = met => {
    const fresh = met.filter(g => g.n < 12);
    if (!fresh.length) return false;
    const { x, y, a, len } = fresh[0], px = -Math.sin(a), py = Math.cos(a), step = Math.max(1, len / 300), near = new Set(fresh);
    for (const tilt of [0, 0.03, -0.03]) for (const band of [3, 1, 5]) {
      for (let k = 0; k < 7; k++) { const off = (k % 2 ? -1 : 1) * Math.ceil(k / 2) * step; for (const g of across(x + px * off, y + py * off, a + tilt, band, len * 0.8)) near.add(g); }
      const best = [...near].sort((p, q) => p.cost / p.n - q.cost / q.n);
      if (best.some(sure)) return true;
      if (late() || !(best[0].n > 3 && best[0].cost / best[0].n < 0.7)) return false;
    }
    return false;
  };
  const side = Math.max(im.w, im.h), f = Math.max(1, Math.round(side / 800)), spots = places(shrink(im, f), 8);
  search: {
    // les endroits qui ressemblent à des barres, dans leur sens
    for (const s of spots) {
      const x = (s.x + 0.5) * f, y = (s.y + 0.5) * f, px = -Math.sin(s.a), py = Math.cos(s.a);
      for (const tilt of [0, 0.07, -0.07]) for (const k of [0, 1, -1, 2, -2, 4, -4]) {
        const off = k * 5 * f, g = across(x + px * off, y + py * off, s.a + tilt, 3);
        if (closer(g)) break search;
      }
      if (late()) break search;
    }
    // puis toute l'image, en lignes et en colonnes, de plus en plus serré, et enfin de biais
    const q = side / 1600;
    for (const [from, gap] of [[8, 16], [0, 16], [4, 8]]) for (const a of [0, Math.PI / 2]) {
      for (let t = from * q; t < (a ? im.w : im.h); t += gap * q) {
        const g = a ? across(t, im.h / 2, a, 3) : across(im.w / 2, t, a, 3);
        if (closer(g)) break search;
        if (late()) break search;
      }
    }
    for (const deg of [12, -12, 78, 102, 25, -25, 65, 115, 38, -38, 52, 128]) {
      const a = deg * Math.PI / 180, px = -Math.sin(a), py = Math.cos(a), r = Math.hypot(im.w, im.h) / 2;
      for (let t = -r; t < r; t += 14 * q) {
        const g = across(im.w / 2 + px * t, im.h / 2 + py * t, a, 3);
        if (closer(g)) break search;
        if (late()) break search;
      }
    }
  }
  if (why) why(groups, judge, found);
  if (found) return found;
  // une forme de code-barres vue par plusieurs lignes, sans certitude : on dit où, jamais quoi
  const seen = groups.filter(g => g.n >= 4 && g.cost / g.n <= 0.8).sort((p, q) => q.w - p.w)[0];
  return seen ? { code: "", votes: seen.n, x: seen.x, y: seen.y, len: seen.len } : null;
}
