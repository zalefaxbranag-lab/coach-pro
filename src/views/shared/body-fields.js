// @ts-check
/* Taille, année de naissance et sexe : avec le poids, tout ce qu'il faut pour calculer une cible de calories. Les mêmes champs pour le
   coach (« Compléter sa fiche », « Modifier la fiche ») et pour l'élève qui s'entraîne seul (« Mon profil »). On tape comme on parle
   (« 1,68 »), et ce que l'app a compris s'écrit sous le champ. Un champ vidé retire ce qui était noté. */
import { html, useState } from "../../lib/html.js";
import { joinFr, plural } from "../../lib/format.js";
import { age } from "../../lib/dates.js";
import { readHeight, readYear } from "../../domain/body.js";
import { Field, Input, Segmented } from "../../ui/components.js";

/** @typedef {import("../../lib/types.js").Client} Client */
/** Ce que les champs montrent. @typedef {{ cm: string, year: string, sex: Client["sex"] }} BodyForm */
/** Prêt pour `E.updateClient` ; `null` retire. @typedef {{ heightCm?: number|null, birthYear?: number|null, sex?: Client["sex"] }} BodyPatch */

const NB = "\u00a0";

/** Les champs tels que la fiche les donne. @param {Client} c @returns {BodyForm} */
export const bodyForm = c => ({ cm: Number.isFinite(c.heightCm) ? String(c.heightCm) : "", year: Number.isFinite(c.birthYear) ? String(c.birthYear) : "", sex: c.sex || "X" });

/** Seulement ce qui change ; un champ mal rempli n'enregistre rien (`bodyErrors` le dit). @param {Client} c @param {BodyForm} f @param {string} today @returns {BodyPatch} */
export function bodyPatch(c, f, today) {
  const was = bodyForm(c), cm = readHeight(f.cm), year = readYear(f.year, today);
  /** @type {BodyPatch} */
  const p = {};
  if (!f.cm.trim()) { if (was.cm) p.heightCm = null; } else if (cm !== null && String(cm) !== was.cm) p.heightCm = cm;
  if (!f.year.trim()) { if (was.year) p.birthYear = null; } else if (year !== null && String(year) !== was.year) p.birthYear = year;
  if (f.sex !== was.sex) p.sex = f.sex;
  return p;
}

/** Ce qui empêche d'enregistrer (vide : rien). @param {BodyForm} f @param {string} today */
export const bodyErrors = (f, today) => ({
  cm: f.cm.trim() && readHeight(f.cm) === null ? "En centimètres, par exemple 168." : "",
  year: f.year.trim() && readYear(f.year, today) === null ? "Quatre chiffres, par exemple 1992." : "",
});

/** « 168 cm, 34 ans, femme » : ce que la fiche sait déjà ; "" : rien. @param {Client|null|undefined} c @param {string} today */
export function bodySaid(c, today) {
  if (!c) return "";
  return [c.heightCm ? `${c.heightCm}${NB}cm` : "", c.birthYear ? plural(age(c.birthYear, today), "an") : "", c.sex === "F" ? "femme" : c.sex === "M" ? "homme" : ""].filter(Boolean).join(", ");
}

/** « sa taille et son sexe » : ce qui manque encore sur la fiche. @param {string[]} missing `missing` du moteur @param {boolean} [mine] */
export const bodyMissing = (missing, mine = false) => joinFr([["taille", "ta taille", "sa taille"], ["âge", "ton année de naissance", "son année de naissance"], ["sexe", "ton sexe", "son sexe"]]
  .filter(([k]) => missing.includes(k)).map(([, you, them]) => (mine ? you : them)));

/**
 * Les trois champs. `tried` : « Enregistrer » touché avec une faute, elle s'affiche tout de suite ; sinon, une fois le champ quitté.
 * @param {{ f: BodyForm, set: (p: Partial<BodyForm>) => void, today: string, tried?: boolean, mine?: boolean }} props `mine` : l'élève remplit pour lui
 */
export function BodyFields({ f, set, today, tried = false, mine = false }) {
  const [left, setLeft] = useState({ cm: false, year: false });
  const err = bodyErrors(f, today), cm = readHeight(f.cm), year = readYear(f.year, today);
  const height = mine ? "Ta taille" : "Sa taille", born = mine ? "Ton année de naissance" : "Son année de naissance";
  return html`<div class="bf">
    <div class="bf-two">
      <${Field} label=${height} error=${(tried || left.cm) && err.cm ? err.cm : null} hint=${cm !== null && f.cm.trim() !== String(cm) ? `Lu${NB}: ${cm}${NB}cm` : "En centimètres"}>
        <${Input} value=${f.cm} label=${height} inputMode="decimal" maxLength=${20} placeholder="168" onInput=${(/** @type {string} */ v) => set({ cm: v })} onBlur=${() => setLeft(x => ({ ...x, cm: true }))} />
      <//>
      <${Field} label=${born} error=${(tried || left.year) && err.year ? err.year : null}
        hint=${year === null ? "Quatre chiffres" : `${f.year.trim() !== String(year) ? `Lu${NB}: ${year}, ` : ""}${plural(age(year, today), "an")} cette année`}>
        <${Input} value=${f.year} label=${born} inputMode="numeric" maxLength=${20} placeholder="1992" onInput=${(/** @type {string} */ v) => set({ year: v })} onBlur=${() => setLeft(x => ({ ...x, year: true }))} />
      <//>
    </div>
    <div class="field"><span class="label">Pour le calcul</span>
      <${Segmented} label="Pour le calcul" value=${f.sex} options=${[{ value: "F", label: "Femme" }, { value: "M", label: "Homme" }, { value: "X", label: mine ? "Ne pas dire" : "Pas dit" }]} onChange=${(/** @type {Client["sex"]} */ v) => set({ sex: v })} /></div>
  </div>`;
}
