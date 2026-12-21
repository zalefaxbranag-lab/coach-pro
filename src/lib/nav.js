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

/** Gardes du geste retour (une feuille ouverte…), de la plus ancienne à la plus récente. @type {(() => boolean)[]} */
const BACK_GUARDS = [];
/**
 * Geste retour du navigateur (glisser depuis le bord, bouton Android, bouton « précédent ») pendant qu'une feuille est
 * ouverte : la feuille se ferme et l'écran reste (N-11). `fn` renvoie true s'il prend le geste ; la garde la plus
 * récente répond d'abord. Renvoie de quoi la retirer.
 * @param {() => boolean} fn @returns {() => void}
 */
export function onBackGesture(fn) {
  BACK_GUARDS.push(fn);
  return () => { const i = BACK_GUARDS.lastIndexOf(fn); if (i >= 0) BACK_GUARDS.splice(i, 1); };
}
/** Une garde prend-elle le geste retour ? */
function guarded() {
  for (let i = BACK_GUARDS.length - 1; i >= 0; i--) { try { if (BACK_GUARDS[i]()) return true; } catch { /* rien */ } }
  return false;
}

/**
 * Historique de l'onglet. Le rang de chaque entrée de l'app est rangé dans `history.state` (`elanNav`) : il survit aux
 * retours du navigateur (glisser depuis le bord, bouton Android), aux rechargements et aux liens tapés à la main.
 * « Retour » ne fait `history.back()` que si une entrée de l'app est derrière : il ne quitte jamais l'app (page
 * précédente de l'onglet, about:blank) ; sinon il remplace l'entrée par le repli. Une entrée sans rang (hash changé
 * hors de l'app) compte comme la première : au pire on perd un pas de retour, jamais l'app.
 * Geste retour du navigateur pendant qu'une feuille est ouverte (`onBackGesture`) : l'entrée quittée est remise
 * (même adresse, même rang) et la feuille se ferme ; l'écran ne change pas (N-11).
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
  /** Entrée affichée (pour la remettre après un geste retour pris par une feuille). */
  let shown = { state: h.state, hash: win.location.hash };
  const keep = () => { shown = { state: h.state, hash: win.location.hash }; };
  /** Instant du dernier « Retour » de l'app : le `popstate` qui suit n'est jamais retenu par une feuille. */
  let ownBack = 0;
  return {
    get index() { return index; },
    path: here,
    /** À chaque `hashchange` (et `popstate` sans feuille ouverte). */
    sync() {
      const n = state().elanNav;
      if (typeof n === "number") index = n; else { index = 0; stamp(0); }
      keep();
      onChange();
    },
    /** À chaque `popstate` : un retour du navigateur avec une feuille ouverte la ferme, et l'écran reste. */
    pop() {
      const mine = Date.now() - ownBack < 2000;
      ownBack = 0;
      const n = state().elanNav;
      const backwards = typeof n !== "number" || n < index;
      if (!mine && backwards && shown.hash && guarded()) {
        try { h.pushState(shown.state, "", shown.hash); } catch { /* rien */ }
        return;
      }
      this.sync();
    },
    /** @param {string} to @param {boolean} [replace] */
    go(to, replace = false) {
      if (here() !== to) {
        if (replace) h.replaceState({ ...state(), elanNav: index }, "", `#${to}`);
        else { h.pushState({ elanNav: index + 1 }, "", `#${to}`); index += 1; }
      }
      keep();
      onChange();
    },
    /** @param {string} fallback */
    back(fallback) {
      if (index > 0) { ownBack = Date.now(); h.back(); } // `popstate` suivra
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
    const pop = () => ctl.pop();
    addEventListener("popstate", pop);
    addEventListener("hashchange", on);
    return () => { removeEventListener("popstate", pop); removeEventListener("hashchange", on); };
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
