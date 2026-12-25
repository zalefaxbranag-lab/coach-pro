// @ts-check
/* Clavier à l'écran. Un iPhone ne rétrécit pas la page quand son clavier monte : il la fait glisser, l'en-tête sort de l'écran et la
   barre d'onglets se coince entre le champ et les touches. Ici, tant qu'on écrit, tout l'écran s'arrête juste au-dessus du clavier
   (`--kb`, styles.css) : la conversation reste en vue, le champ est posé sur les touches, une feuille ouverte remonte avec lui. */
import { scrollInto } from "../lib/scroll.js";

/** Les champs où l'on tape (pas une case, pas un curseur). */
const EDITABLE = 'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="range"]):not([type="file"]), textarea, select, [contenteditable]:not([contenteditable="false"])';
/** Moins que ça n'est pas un clavier : la barre du navigateur, ou la hauteur qu'un iPhone oublie de compter (62 px). */
const LEAST = 100;

/**
 * Place prise par le clavier sous cet écran (px d'écran), 0 sans clavier (pur). `bottom` : le bas du cadre où l'écran s'affiche ;
 * `vv` : la partie visible, telle que le navigateur la dit.
 * @param {{ bottom: number, typing: boolean, vv: { height: number, offsetTop: number, scale: number } }} at
 */
export function keyboardUnder({ bottom, typing, vv }) {
  if (!typing || Math.abs(vv.scale - 1) >= .01) return 0;
  const kb = Math.round(bottom - vv.offsetTop - vv.height);
  return kb > LEAST ? kb : 0;
}

/** Le cadre où l'écran s'affiche : le premier parent qui a une boîte. @param {HTMLElement} el */
function frameOf(el) {
  let p = el.parentElement;
  while (p && getComputedStyle(p).display === "contents") p = p.parentElement;
  return p || document.documentElement;
}

/**
 * L'écran suit le clavier tant qu'un de ses champs a le curseur. Renvoie de quoi arrêter.
 * @param {HTMLElement} el l'écran (`.screen`) @param {(el: HTMLElement) => number} zoom son agrandissement (taille du texte)
 */
export function holdAboveKeyboard(el, zoom) {
  const vv = typeof visualViewport === "undefined" ? null : visualViewport;
  if (!vv) return () => {};
  const view = vv;
  let raf = 0;
  /** L'iPhone a fait glisser la page pour montrer le champ : elle reprend sa place (jamais pendant un zoom au doigt). */
  const back = () => { if (Math.abs(view.scale - 1) < .01 && (view.offsetTop > 0 || window.scrollY > 0)) window.scrollTo(0, 0); };
  const apply = () => {
    raf = 0;
    const a = document.activeElement, typing = !!a && el.contains(a) && a.matches(EDITABLE);
    const kb = keyboardUnder({ bottom: frameOf(el).getBoundingClientRect().bottom, typing, vv: view });
    if (kb) {
      el.style.setProperty("--kb", `${Math.round(kb / zoom(el))}px`);
      el.dataset.kb = "";
      back();
      scrollInto(a, "nearest", false);
    } else if ("kb" in el.dataset) {
      el.style.removeProperty("--kb");
      delete el.dataset.kb;
      back();
    }
  };
  const on = () => { if (!raf) raf = requestAnimationFrame(apply); };
  // Le clavier met un tiers de seconde à monter ou à descendre, et sa dernière étape n'est pas toujours annoncée : on revérifie après.
  /** @type {any[]} */ let late = [];
  const soon = () => { on(); late.forEach(clearTimeout); late = [setTimeout(on, 350), setTimeout(on, 900)]; };
  view.addEventListener("resize", on);
  view.addEventListener("scroll", on);
  el.addEventListener("focusin", soon);
  el.addEventListener("focusout", soon);
  return () => {
    if (raf) cancelAnimationFrame(raf);
    late.forEach(clearTimeout);
    view.removeEventListener("resize", on);
    view.removeEventListener("scroll", on);
    el.removeEventListener("focusin", soon);
    el.removeEventListener("focusout", soon);
  };
}
