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
    // Focus sur la feuille (pas sur le premier champ : évite d'ouvrir le clavier iOS d'office).
    requestAnimationFrame(() => { try { el?.focus({ preventScroll: true }); } catch { /* rien */ } });
    /** @param {KeyboardEvent} e */
    const onKey = e => {
      if (e.key === "Escape" && dismissable) { e.stopPropagation(); onClose(); }
      if (e.key === "Tab" && el) trapTab(e, el);
    };
    el?.addEventListener("keydown", onKey);
    return () => {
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
      ${footer && html`<div class="sheet-foot">${footer}</div>`}
    </div>`;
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
