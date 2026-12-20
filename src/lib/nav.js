// @ts-check
/**
 * Navigation. Dans l'app, une seule navigation liée au hash (#/coach/eleve/abc). En mode présentation, chaque volet
 * a sa propre pile, en mémoire. Les vues n'utilisent que `useNav()`.
 */
import { createContext, useContext, useEffect, useState, html } from "./html.js";

/** @typedef {{ path: string, params: Record<string,string>, go: (path: string, opts?: {replace?: boolean}) => void,
 *   back: (fallback?: string) => void, canBack: boolean, root: string }} Nav */
/** @type {import("../../vendor/preact.mjs").Context<Nav|null>} */
const NavCtx = /** @type {any} */ (createContext(null));

/** Découpe « /coach/eleve/abc?x=1 ». @param {string} path */
export function parse(path) {
  const [p, q = ""] = path.split("?");
  /** @type {Record<string,string>} */
  const params = {};
  for (const kv of q.split("&")) if (kv) { const [k, v = ""] = kv.split("="); try { params[decodeURIComponent(k)] = decodeURIComponent(v); } catch { /* ignoré */ } }
  return { path: p || "/", params };
}
/** Correspondance de motif « /coach/eleve/:id ». @param {string} pattern @param {string} path */
export function match(pattern, path) {
  const a = pattern.split("/").filter(Boolean), b = path.split("/").filter(Boolean);
  if (a.length !== b.length) return null;
  /** @type {Record<string,string>} */
  const out = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(":")) { try { out[a[i].slice(1)] = decodeURIComponent(b[i]); } catch { return null; } } else if (a[i] !== b[i]) return null;
  }
  return out;
}
/**
 * Parent logique d'un chemin, quand « Retour » n'a pas d'entrée de l'app derrière lui : l'accueil de l'espace
 * (« /coach/eleve/julie » → « /coach »), sinon la racine.
 * @param {string} path @param {string} [root]
 */
export function parentOf(path, root = "/") {
  const seg = path.split("?")[0].split("/").filter(Boolean);
  return seg.length >= 2 ? `/${seg[0]}` : root;
}

/**
 * Historique de l'onglet. Le rang de chaque entrée de l'app est rangé dans `history.state` (`elanNav`) : il survit aux
 * retours du navigateur (glisser depuis le bord, bouton Android), aux rechargements et aux liens tapés à la main.
 * « Retour » ne fait `history.back()` que si une entrée de l'app est derrière : il ne quitte jamais l'app (page
 * précédente de l'onglet, about:blank) ; sinon il remplace l'entrée par le repli. Une entrée sans rang (hash changé
 * hors de l'app) compte comme la première : au pire on perd un pas de retour, jamais l'app.
 * @param {{ location: { hash: string }, history: Pick<History, "state"|"pushState"|"replaceState"|"back"> }} win
 * @param {() => void} onChange appelé après chaque changement d'entrée ou de rang
 */
export function hashHistory(win, onChange) {
  const h = win.history;
  const here = () => (win.location.hash.startsWith("#/") ? win.location.hash.slice(1) : "/");
  const state = () => (h.state && typeof h.state === "object" ? h.state : {});
  const stamp = (/** @type {number} */ n) => { try { h.replaceState({ ...state(), elanNav: n }, ""); } catch { /* rien */ } };
  let index = typeof state().elanNav === "number" ? state().elanNav : 0;
  if (state().elanNav !== index) stamp(index);
  return {
    get index() { return index; },
    path: here,
    /** À chaque `popstate` / `hashchange`. */
    sync() {
      const n = state().elanNav;
      if (typeof n === "number") index = n; else { index = 0; stamp(0); }
      onChange();
    },
    /** @param {string} to @param {boolean} [replace] */
    go(to, replace = false) {
      if (here() !== to) {
        if (replace) h.replaceState({ ...state(), elanNav: index }, "", `#${to}`);
        else { h.pushState({ elanNav: index + 1 }, "", `#${to}`); index += 1; }
      }
      onChange();
    },
    /** @param {string} fallback */
    back(fallback) {
      if (index > 0) h.back(); // `popstate` suivra
      else this.go(fallback, true);
    },
  };
}

/** Navigation liée à l'URL (app principale). @param {{root?: string, children?: any}} props */
export function HashNav({ root = "/", children }) {
  const [, setTick] = useState(0);
  const [ctl] = useState(() => hashHistory(window, () => setTick(t => t + 1)));
  useEffect(() => {
    const on = () => ctl.sync();
    addEventListener("popstate", on);
    addEventListener("hashchange", on);
    return () => { removeEventListener("popstate", on); removeEventListener("hashchange", on); };
  }, []);
  const { path: p, params } = parse(ctl.path());
  /** @type {Nav} */
  const nav = {
    path: p, params, root, canBack: ctl.index > 0,
    go(to, opts = {}) { ctl.go(to, !!opts.replace); scrollTo({ top: 0 }); },
    back(fallback) { ctl.back(fallback || parentOf(p, root)); },
  };
  return html`<${NavCtx.Provider} value=${nav}>${children}<//>`;
}
/** Navigation en mémoire (volet du mode présentation). @param {{start: string, children?: any}} props */
export function MemoryNav({ start, children }) {
  const [stack, setStack] = useState([start]);
  const cur = stack[stack.length - 1];
  const { path, params } = parse(cur);
  /** @type {Nav} */
  const nav = {
    path, params, root: start, canBack: stack.length > 1,
    go(to, opts = {}) { setStack(s => (opts.replace ? [...s.slice(0, -1), to] : [...s, to].slice(-30))); },
    back(fallback) { setStack(s => (s.length > 1 ? s.slice(0, -1) : [fallback || start])); },
  };
  return html`<${NavCtx.Provider} value=${nav}>${children}<//>`;
}
/** @returns {Nav} */
export function useNav() {
  const n = useContext(NavCtx);
  if (!n) throw new Error("useNav hors d'une navigation");
  return n;
}
