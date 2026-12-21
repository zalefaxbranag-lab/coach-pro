// @ts-check
/* Feuille du bas (mobile) / boîte centrée (écran large). Rendue dans l'écran courant (.screen), jamais en plein
   document : elle reste donc dans le cadre « téléphone » du mode présentation. Échap ou fond = fermer. */
import { html, useEffect, useRef } from "../lib/html.js";
import { Icon } from "./icons.js";

/**
 * @param {{ open: boolean, onClose: () => void, title?: any, children?: any, footer?: any, size?: 'auto'|'full'|'wide',
 *   closeLabel?: string, dismissable?: boolean, labelledBy?: string }} props
 */
export function Sheet({ open, onClose, title, children, footer, size = "auto", closeLabel = "Fermer", dismissable = true }) {
  const ref = useRef(/** @type {HTMLDivElement|null} */ (null));
  const prevFocus = useRef(/** @type {Element|null} */ (null));
  useEffect(() => {
    if (!open) return undefined;
    prevFocus.current = document.activeElement;
    const el = ref.current;
    // Focus sur la feuille (pas sur le premier champ : évite d'ouvrir le clavier iOS d'office). Sauf si un champ de
    // la feuille l'a déjà pris (autoFocus explicite) : ce qu'on tape tout de suite n'est pas perdu.
    requestAnimationFrame(() => { try { if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true }); } catch { /* rien */ } });
    const stopKeyboard = el ? followKeyboard(el) : () => {};
    /** @param {KeyboardEvent} e */
    const onKey = e => {
      if (e.key === "Escape" && dismissable) { e.stopPropagation(); onClose(); }
      if (e.key === "Tab" && el) trapTab(e, el);
    };
    el?.addEventListener("keydown", onKey);
    return () => {
      stopKeyboard();
      el?.removeEventListener("keydown", onKey);
      const p = /** @type {HTMLElement|null} */ (prevFocus.current);
      try { if (p && document.contains(p)) p.focus({ preventScroll: true }); } catch { /* rien */ }
    };
  }, [open]);
  if (!open) return null;
  const cls = `sheet${size === "full" ? " full" : size === "wide" ? " wide" : ""}`;
  return html`
    <div class="backdrop" onClick=${() => dismissable && onClose()} aria-hidden="true"></div>
    <div class=${cls} role="dialog" aria-modal="true" aria-label=${typeof title === "string" ? title : undefined} tabindex="-1" ref=${ref}>
      <div class="grab" aria-hidden="true"></div>
      ${(title || dismissable) && html`
        <div class="sheet-head">
          <div class="h3">${title || ""}</div>
          ${dismissable && html`<button type="button" class="icon-btn s" aria-label=${closeLabel} onClick=${onClose}><${Icon} name="x" /></button>`}
        </div>`}
      <div class="sheet-body">${children}</div>
      ${footer && html`<div class="sheet-foot sa-sheetfoot">${footer}</div>`}
    </div>`;
}

const EDITABLE = 'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="range"]), textarea, select, [contenteditable]:not([contenteditable="false"])';
/**
 * Clavier à l'écran (iOS : la page ne rétrécit pas) : tant qu'un champ de la feuille a le focus, la feuille remonte
 * au-dessus du clavier (variable `--kb`) et le champ reste visible. Renvoie de quoi arrêter.
 * @param {HTMLElement} el
 */
function followKeyboard(el) {
  const vv = typeof visualViewport === "undefined" ? null : visualViewport;
  if (!vv) return () => {};
  let raf = 0;
  const apply = () => {
    raf = 0;
    const a = document.activeElement;
    const typing = !!a && el.contains(a) && a.matches(EDITABLE);
    const kb = typing && Math.abs(vv.scale - 1) < 0.01 ? Math.round(innerHeight - vv.height - vv.offsetTop) : 0;
    if (kb > 60) {
      el.style.setProperty("--kb", `${kb}px`);
      el.dataset.kb = "";
      /** @type {HTMLElement} */ (a).scrollIntoView({ block: "nearest" });
    } else if ("kb" in el.dataset) {
      el.style.removeProperty("--kb");
      delete el.dataset.kb;
    }
  };
  const on = () => { if (!raf) raf = requestAnimationFrame(apply); };
  vv.addEventListener("resize", on);
  vv.addEventListener("scroll", on);
  el.addEventListener("focusin", on);
  el.addEventListener("focusout", on);
  return () => {
    if (raf) cancelAnimationFrame(raf);
    vv.removeEventListener("resize", on);
    vv.removeEventListener("scroll", on);
    el.removeEventListener("focusin", on);
    el.removeEventListener("focusout", on);
  };
}

/** Garde le focus clavier dans la feuille. @param {KeyboardEvent} e @param {HTMLElement} root */
function trapTab(e, root) {
  const f = /** @type {HTMLElement[]} */ ([...root.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])')])
    .filter(x => x.offsetParent !== null);
  if (!f.length) { e.preventDefault(); return; }
  const first = f[0], last = f[f.length - 1];
  if (e.shiftKey && (document.activeElement === first || document.activeElement === root)) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}
