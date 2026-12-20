// @ts-check
/** Point d'entrée unique du rendu : Preact + htm (échappement par défaut). Jamais d'innerHTML. */
import { h, render, Fragment, createContext, Component, options } from "../../vendor/preact.mjs";
import { useState, useEffect, useMemo, useRef, useCallback, useContext, useReducer, useLayoutEffect, useErrorBoundary } from "../../vendor/hooks.mjs";
import htm from "../../vendor/htm.mjs";

/** @type {(strings: TemplateStringsArray, ...values: any[]) => any} */
export const html = htm.bind(h);

const TYPO = / [!?;:»]|« /;
/**
 * Typographie française : espace insécable avant « ! ? ; : » » et après « « », pour qu'aucun signe ne commence une
 * ligne (Safari et Chrome coupent à toute espace normale). Sans effet sur un texte déjà correct.
 * @param {string} s
 */
export function frTypo(s) {
  return TYPO.test(s) ? s.replace(/ (?=[!?;:»])/g, "\u00a0").replace(/« /g, "«\u00a0") : s;
}
// Appliquée à tout texte affiché (textes du moteur, messages tapés, modèles), jamais aux valeurs des champs.
const prevVnode = options.vnode;
options.vnode = (/** @type {any} */ vnode) => {
  if (vnode.type === null && typeof vnode.props === "string") vnode.props = frTypo(vnode.props);
  if (prevVnode) prevVnode(vnode);
};
export { h, render, Fragment, createContext, Component, useState, useEffect, useMemo, useRef, useCallback, useContext, useReducer, useLayoutEffect, useErrorBoundary };
