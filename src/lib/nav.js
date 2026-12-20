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
const hashPath = () => (location.hash.startsWith("#/") ? location.hash.slice(1) : "/");

/** Navigation liée à l'URL (app principale). @param {{root?: string, children?: any}} props */
export function HashNav({ root = "/", children }) {
  const [path, setPath] = useState(hashPath());
  const [depth, setDepth] = useState(0);
  useEffect(() => {
    const on = () => setPath(hashPath());
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  const { path: p, params } = parse(path);
  /** @type {Nav} */
  const nav = {
    path: p, params, root, canBack: depth > 0,
    go(to, opts = {}) {
      if (opts.replace) { history.replaceState(null, "", `#${to}`); setPath(to); }
      else { location.hash = to; setDepth(d => d + 1); }
      scrollTo({ top: 0 });
    },
    back(fallback) {
      if (depth > 0) { setDepth(d => d - 1); history.back(); } else nav.go(fallback || root, { replace: true });
    },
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
