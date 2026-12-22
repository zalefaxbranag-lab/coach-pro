// @ts-check
/** Point d'entrée unique du rendu : Preact + htm (échappement par défaut). Jamais d'innerHTML. */
import { h, render, Fragment, createContext, Component, options } from "../../vendor/preact.mjs";
import { useState, useEffect, useMemo, useRef, useCallback, useContext, useReducer, useLayoutEffect, useErrorBoundary } from "../../vendor/hooks.mjs";
import htm from "../../vendor/htm.mjs";

/** @type {(strings: TemplateStringsArray, ...values: any[]) => any} */
export const html = htm.bind(h);

/** Unités collées au nombre qui les précède (« 72,5 kg », « 85 % », « 18 h 05 », « 45 min »). */
const UNIT = "(?:kg|g|km|m|cm|h|min|s|kcal|%|€)(?![\\p{L}\\d])";
/** Mois collé à son jour (« 14 déc. », « 1er janvier »). */
const MONTH = "(?:(?:janv|févr|avr|juil|sept|oct|nov|déc)\\.|(?:janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre)(?!\\p{L}))";
const TYPO = new RegExp(` [!?;:»·]|« |(?:^|\\d) ${UNIT}|(?:\\d|1er) ${MONTH}`, "u");
const UNIT_GAP = new RegExp(`(^|\\d) (?=${UNIT})`, "gu");
const DATE_GAP = new RegExp(`(\\d|1er) (?=${MONTH})`, "gu");
/**
 * Typographie française : espace insécable avant « ! ? ; : » » et après « « », et entre un nombre et son unité
 * (« 72,5 kg », « 85 % », « 18 h 05 »), un jour et son mois (« 14 déc. »), un mot et le point qui le sépare du suivant
 * (« Forfait · 480 € »), pour qu'aucun signe, aucune unité, aucun mois ne commence une ligne (Safari et Chrome coupent à toute espace normale). Un texte qui commence par « kg » ou « % » suit un nombre rendu à part
 * (`${n} kg`) : son espace de tête devient insécable aussi. Sans effet sur un texte déjà correct.
 * @param {string} s
 */
export function frTypo(s) {
  if (!TYPO.test(s)) return s;
  return s.replace(/ (?=[!?;:»·])/g, "\u00a0").replace(/« /g, "«\u00a0")
    .replace(UNIT_GAP, "$1\u00a0").replace(/(\d\u00a0h) (?=\d\d(?!\d))/g, "$1\u00a0").replace(DATE_GAP, "$1\u00a0");
}
// Appliquée à tout texte affiché (textes du moteur, messages tapés, modèles). Dans un champ : `TextArea` s'en charge, sans
// toucher à ce qui se tape.
const prevVnode = options.vnode;
options.vnode = (/** @type {any} */ vnode) => {
  if (vnode.type === null && typeof vnode.props === "string") vnode.props = frTypo(vnode.props);
  if (prevVnode) prevVnode(vnode);
};
export { h, render, Fragment, createContext, Component, useState, useEffect, useMemo, useRef, useCallback, useContext, useReducer, useLayoutEffect, useErrorBoundary };

/**
 * État prérempli par `init()` dès le rendu où `key` prend une nouvelle valeur non vide (ouverture d'une feuille, autre
 * élève…). Un `useEffect` le ferait APRÈS l'affichage : une image avec un champ vide (ou l'ancienne valeur) et un bouton
 * grisé. `key` vide (`""`, `false`, `null`, `0`) : feuille fermée, la valeur ne change pas (rien ne bouge pendant
 * qu'elle se ferme), et la prochaine ouverture la préremplit à nouveau, même avec la même clé.
 * @template T @param {unknown} key @param {() => T} init @returns {[T, (v: T | ((old: T) => T)) => void]}
 */
export function useSeeded(key, init) {
  const cell = useRef(/** @type {{ key: unknown, v: T }|null} */ (null));
  const [, bump] = useState(0);
  if (!cell.current) cell.current = { key, v: init() };
  else if (cell.current.key !== key) cell.current = { key, v: key ? init() : cell.current.v };
  const set = useCallback((/** @type {T | ((old: T) => T)} */ v) => {
    const c = cell.current;
    if (!c) return;
    const next = typeof v === "function" ? /** @type {(old: T) => T} */ (v)(c.v) : v;
    if (Object.is(next, c.v)) return;
    c.v = next;
    bump(n => n + 1);
  }, []);
  return [cell.current.v, set];
}
