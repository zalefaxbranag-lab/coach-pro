// @ts-check
/* La carte du corps : de face et de dos, chaque zone d'autant plus colorée qu'elle a travaillé. Un seul dessin pour l'élève, sa fiche chez
   le coach et le programme. La couleur n'est jamais seule à parler : la liste d'à côté dit la même chose en mots et en chiffres. */
import { html } from "../lib/html.js";

/** @typedef {import("../domain/muscles.js").Muscle} Muscle */

/* La moitié droite de chaque silhouette (120 × 250, axe à 60) ; l'autre est son reflet. « _ » : ce qui ne travaille pas (tête, mains, genoux, pieds). */
/** @type {[Muscle|'_', string][]} */
const FRONT = [
  ["_", "M59.9 33.5 L66 31.5 Q67.5 37.5 78.5 40.5 Q70 42.5 59.9 43.5 Z"],
  ["epaules", "M80 41.5 Q91.5 42 94.5 54 Q95.5 60.7 92.5 68.5 Q86 65 83 57.5 Q80 50 80 41.5 Z"],
  ["poitrine", "M60.7 45.5 L78 43 Q78.5 52 82 59 Q79 69 70 69.5 Q63.5 69 60.7 65.5 Z"],
  ["bras", "M83.5 61.5 Q87 67.5 92.3 70.5 Q97 79 96 90 Q93.5 94.5 89 94 Q83.5 82 83.5 61.5 Z"],
  ["bras", "M89 96.5 Q94 96.5 96.8 91.5 Q102.5 103 103 121 Q101 124.5 97.5 124 Q91 112 89 96.5 Z"],
  ["_", "M98 126.5 L103 126 Q107 134 104 141 Q100.5 143.5 98.5 139 Q96.5 132.5 98 126.5 Z"],
  ["ventre", "M60.7 68 Q66 72 73.5 71.5 Q75.5 82 74 93 Q73.5 105 71.5 113 Q67 121 60.7 123.5 Z"],
  ["ventre", "M75.8 71.3 Q79.5 70 81.7 65.5 Q82 80 79.5 92 Q80.5 102 83 110.5 Q78 111 74 113.5 Q76 101 76.5 91 Q77.5 81 75.8 71.3 Z"],
  ["cuisses", "M62 126 Q70 121 83.5 113.5 Q90 129 88 151 Q86 166 80.5 174 Q73 175.5 69.5 171.5 Q63 151 62 126 Z"],
  ["_", "M70 174.5 Q75 177.5 80.5 176.5 Q82 182 79.5 187 Q74.5 189.5 70 187 Q68 181 70 174.5 Z"],
  ["mollets", "M68.5 189 Q74.5 192 80.8 189 Q85.5 200 82.5 215 Q80 227 78 233.5 L71.5 233.5 Q69 217 67.5 205 Q66.5 196 68.5 189 Z"],
  ["_", "M71 236 L78.5 236 Q80.5 241.5 84 244.5 Q83.5 247.5 77 247.5 Q70.5 247.5 70.5 244 Z"],
];
/** @type {[Muscle|'_', string][]} */
const BACK = [
  ["dos", "M60.7 33 L65.5 31.8 Q68 38 78.5 41 Q76 53 60.7 77 Z"],
  ["epaules", "M80.5 41.5 Q91.5 42 94.5 54 Q95.5 60.7 92.5 68.5 Q86 65 83 57.5 Q79.5 50 80.5 41.5 Z"],
  ["dos", "M78.5 46 Q79.5 54 83 60.7 Q83 78 77.5 91 Q71.5 99.5 62 97.5 L61.5 81 Q75 60 78.5 46 Z"],
  ["bras", "M85 63.5 Q88 68.5 92.3 70.5 Q97 79 96 90 Q93.5 94.5 89 94 Q84.5 82 85 63.5 Z"],
  ["bras", "M89 96.5 Q94 96.5 96.8 91.5 Q102.5 103 103 121 Q101 124.5 97.5 124 Q91 112 89 96.5 Z"],
  ["_", "M98 126.5 L103 126 Q107 134 104 141 Q100.5 143.5 98.5 139 Q96.5 132.5 98 126.5 Z"],
  ["dos", "M60.7 100 Q70.5 101.5 77.5 94.5 Q79 102 82 109.5 Q71 112 60.7 118 Z"],
  ["fessiers", "M60.7 121 Q71 114 83 112 Q90 124 86.5 136 Q78 144.5 66.5 142.5 Q61.5 141.5 60.7 137 Z"],
  ["arriere", "M63.5 145.5 Q75.5 147.5 87.5 139.5 Q89.5 155 85 169 Q82 176.5 77 177 Q71 177 69 172.5 Q64.5 159 63.5 145.5 Z"],
  ["mollets", "M68 181 Q75.5 180 83 179.5 Q88.5 196 83.5 213 Q80.5 223 78 232.5 L71.5 232.5 Q69.5 217 67.5 206.5 Q64.5 193 68 181 Z"],
  ["_", "M71 235 L78.5 235 Q81.5 240 80.5 244.5 Q79 247.5 74.5 247.5 Q70.5 247 70 243.5 Z"],
];

const HEAD = "M60 3 Q71 3 71.5 15 Q71 25 66.5 29.5 Q63.5 31.5 60 31.5 Q56.5 31.5 53.5 29.5 Q49 25 48.5 15 Q49 3 60 3 Z";

/** Cinq pas, du repos au plus travaillé : on compare d'un coup d'œil, sans lire une échelle. @param {number} share part de la zone la plus travaillée (0 à 1) */
export const heat = share => (!(share > 0) ? 0 : share <= .25 ? 1 : share <= .5 ? 2 : share <= .75 ? 3 : 4);

/** @param {{ share: Record<string, number>, size?: number, label: string }} p share : 0 à 1 par muscle ; label : la même chose en une phrase, lue à voix haute */
export function BodyMap({ share, size = 176, label }) {
  /** @param {[string, string][]} parts @param {number} x */
  const figure = (parts, x) => html`<g transform=${`translate(${x} 0)`}><path class="bm-x" d=${HEAD} />
    ${[1, -1].map(side => html`<g key=${side} transform=${side < 0 ? "matrix(-1 0 0 1 120 0)" : undefined}>
      ${parts.map(([m, d], i) => html`<path key=${i} class=${m === "_" ? "bm-x" : `bm-${heat(share[m])}`} d=${d} />`)}
    </g>`)}
  </g>`;
  return html`<svg class="bm" viewBox="12 0 216 250" width=${Math.round(size * .864)} height=${size} role="img" aria-label=${label}>${figure(FRONT, 0)}${figure(BACK, 120)}</svg>`;
}
