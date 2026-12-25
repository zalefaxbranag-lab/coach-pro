// @ts-check
// Une vue de l'app rendue en Node, sans navigateur : ce qu'on y lit (`text`), et ce qu'on y touche (`tap`, `set`). Les vrais
// composants et leurs états (hooks), sans leurs effets (`useEffect` : écran, défilement) ni leur style.
import { options } from "../vendor/preact.mjs";

/** Un élément rendu ; `own` : il a du texte à lui (pas seulement celui de ses enfants). @typedef {{ type: string, props: any, text: string, own: boolean }} Node_ */

/**
 * @param {() => any} view la vue à rendre (rejouée après chaque geste)
 * @param {{ layout?: boolean }} [opts] `layout` : comme dans un navigateur, un composant dont la clé change repart de zéro, un composant
 *   parti fait son ménage, et ce qui se règle juste avant l'affichage est joué (`useLayoutEffect` : le gros bouton du bas de la séance)
 * @returns {{ text: () => string, nodes: (pred?: (n: Node_) => boolean) => Node_[], tap: (label: string|RegExp) => Promise<void>, act: (fn: () => any) => Promise<void>, tick: () => Promise<void> }}
 */
export function rendu(view, { layout = false } = {}) {
  const o = /** @type {any} */ (options);
  /** Un composant garde ses états d'un rendu à l'autre, à sa place dans l'arbre. @type {Map<string, any>} */
  const kept = new Map();
  /** @type {Node_[]} */
  let list = [];
  /** `layout` : les composants de ce rendu, les enfants d'abord ; un état a changé, il faut redessiner. @type {Map<string, any>} */
  let drawn = new Map(), dirty = false;
  /** @param {any} v @param {any} ctx @param {string} path @returns {string} */
  const walk = (v, ctx, path) => {
    if (v === null || v === undefined || typeof v === "boolean") return "";
    if (Array.isArray(v)) return v.map((x, i) => walk(x, ctx, `${path}/${(x && x.key) ?? i}`)).join("");
    if (typeof v !== "object") return String(v);
    const { type, props } = v;
    if (type === null) return String(props);
    if (typeof type === "function") {
      const id = `${path}<${type.name}${layout && v.key !== undefined && v.key !== null ? `#${v.key}` : ""}`;
      // Un composant écrit en classe (la barrière d'erreur) : une instance gardée d'un rendu à l'autre.
      if (type.prototype && typeof type.prototype.render === "function") {
        const x = kept.get(id) || new type(props, ctx);
        kept.set(id, x);
        x.props = props; x.context = ctx; x.setState = () => {};
        return walk(x.render(props, x.state || {}, ctx), ctx, id);
      }
      const c = kept.get(id) || { state: {}, setState() { dirty = true; }, forceUpdate() { dirty = true; } };
      kept.set(id, c);
      c.props = props; c.context = ctx; c.__h = [];
      if (c.__H) c.__H.__h = [];
      const node = { ...v, __c: c };
      if (o.__b) o.__b(node);
      if (o.__r) o.__r(node);
      const out = type.call(c, props, ctx), inside = walk(out, c.getChildContext ? { ...ctx, ...c.getChildContext() } : ctx, id);
      drawn.set(id, node);
      return inside;
    }
    const n = { type, props: props || {}, text: "", own: [(props || {}).children].flat(3).some(x => (typeof x === "string" && !!x.trim()) || typeof x === "number") };
    list.push(n);
    n.text = walk(n.props.children, ctx, `${path}/${type}`);
    // Les blocs se lisent l'un après l'autre ; ce qu'un lecteur d'écran dit en plus se lit aussi.
    return ` ${[n.props["aria-label"], n.props.title, n.props.placeholder].filter(x => typeof x === "string").join(" ")} ${n.text} `;
  };
  const clean = (/** @type {string} */ s) => s.replace(/[\s\u00a0\u202f]+/g, " ").trim();
  const once = () => { list = []; drawn = new Map(); dirty = false; return clean(walk(view(), {}, "")); };
  /** Ménage des composants partis, puis les effets d'avant l'affichage ; `C` ne les rejoue que si leurs dépendances changent. */
  const settle = () => {
    for (const [id, c] of kept) if (c.__H && !drawn.has(id)) { kept.delete(id); if (o.unmount) o.unmount({ __c: c }); }
    for (const node of drawn.values()) {
      if (o.__c) o.__c(node, [node.__c]);
      for (const h of (node.__c.__H && node.__c.__H.__) || []) if (h.u) { h.__H = h.u; h.u = undefined; }
    }
  };
  const draw = () => {
    let text = once();
    for (let i = 0; layout && i < 12; i++) { settle(); if (!dirty) break; text = once(); }
    return text;
  };
  let shown = draw();
  /** Un geste, puis l'écran d'après (promesses comprises : une confirmation). @param {() => any} fn */
  const act = async fn => { await fn(); await new Promise(r => setTimeout(r, 0)); shown = draw(); };
  /** @param {(n: Node_) => boolean} [pred] */
  const nodes = pred => (pred ? list.filter(pred) : list);
  return {
    text: () => shown, nodes, act,
    /** Le temps passe : l'heure que les écrans gardent (`useNow`) devient celle de `Date.now()`. */
    tick: () => act(() => { for (const c of kept.values()) for (const h of (c.__H && c.__H.__) || []) if (Array.isArray(h.__) && typeof h.__[0] === "number" && h.__[0] > 1e12) h.__[0] = Date.now(); }),
    tap: label => {
      const said = (/** @type {Node_} */ n) => clean(`${n.props["aria-label"] || n.text}`);
      const hit = nodes(n => n.type === "button" && (typeof label === "string" ? said(n) === label : label.test(said(n))));
      if (hit.length !== 1) throw new Error(`${hit.length} boutons « ${label} » : ${nodes(n => n.type === "button").map(said).join(" | ")}`);
      return act(() => hit[0].props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: {} }));
    },
  };
}
