// @ts-check
/* Feuille du bas (mobile) / boîte centrée (écran large). Rendue dans l'écran courant (.screen), jamais en plein
   document : elle reste donc dans le cadre « téléphone » du mode présentation. Échap ou fond = fermer.
   Échap ferme la feuille du dessus, une à la fois, même quand le focus est sorti de la feuille (lien qui disparaît,
   clic sur le fond de page). Le geste retour du navigateur ferme aussi la feuille du dessus, sans quitter l'écran.
   Double toucher (NE-03, NE-04) : pendant `SETTLE_MS` après l'ouverture, la feuille ne réagit à aucun toucher. Le
   second toucher d'un doigt qui insiste (60 à 300 ms après le premier) tombe sinon sur le fond (la feuille se
   refermait aussitôt) ou sur un bouton apparu sous le doigt (« Arrêter la séance » d'une fiche qui venait de s'ouvrir).
   À la fermeture aussi (`isSecondTap`) : après « Envoyer », le second toucher tombait sur l'onglet « Activité », dessous. */
import { html, useEffect, useRef, useState } from "../lib/html.js";
import { onBackGesture } from "../lib/nav.js";
import { Icon } from "./icons.js";
import { scrollInto } from "../lib/scroll.js";

/** Feuilles ouvertes, de la plus ancienne à celle du dessus. @type {{ close: () => void }[]} */
const OPEN = [];
/**
 * Temps d'arrivée d'une feuille (l'animation dure 260 ms, un double toucher 60 à 300 ms) : pendant ce temps, ni ses
 * boutons ni le fond ne répondent (`data-settling`, voir styles.css). Une personne ne lit pas une feuille en moins. Le
 * même temps que le double toucher de la séance (`TWICE_MS`, session-ui.js).
 */
export const SETTLE_MS = 600;
/**
 * Fermeture : un toucher au même endroit (`NEAR_PX`), moins de `SETTLE_MS` après celui qu'une feuille a reçu, et qui ne
 * tombe plus sur une feuille, est le second du même geste. Il visait la feuille : il n'agit pas sur ce qu'elle cachait.
 */
const NEAR_PX = 30;
/** Dernier toucher reçu par une feuille ou son fond. @type {{ x:number, y:number, at:number }|null} */
let lastTap = null;
/** @param {{ x:number, y:number, at:number }|null} first @param {{ x:number, y:number, at:number }} next */
export const isSecondTap = (first, next) => !!first && next.at - first.at < SETTLE_MS && Math.hypot(next.x - first.x, next.y - first.y) <= NEAR_PX;
/** Heure du toucher lui-même (pas celle où l'app le traite). @param {MouseEvent} e */
const tapOf = e => ({ x: e.clientX, y: e.clientY, at: e.timeStamp });
/** Toucher dans une feuille (pas Entrée ni Espace : `detail` vaut 0). @param {MouseEvent} e */
const noteTap = e => { if (e.detail) lastTap = tapOf(e); };
/**
 * Au niveau de la page, avant tout le monde. Seul le toucher qui SUIT celui de la feuille peut être le second du geste : un
 * autre entre les deux (« Julie », « Commencer », puis « C'est parti » au même endroit), et c'est un nouveau geste.
 * @param {MouseEvent} e
 */
function onDocClick(e) {
  const inSheet = e.target instanceof Element && !!e.target.closest(".sheet, .backdrop");
  if (!e.detail || inSheet || !isSecondTap(lastTap, tapOf(e))) { lastTap = null; return; } // dans une feuille : `noteTap` le note juste après
  e.preventDefault();
  e.stopPropagation();
}
let docKeys = false;
/** Échap hors de toute feuille (focus sur la page) : la feuille du dessus se ferme. @param {KeyboardEvent} e */
function onDocKey(e) {
  if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || !OPEN.length) return;
  // Focus dans une autre boîte modale (écran d'arrêt de sécurité, onglet en double) : elle seule décide, la feuille
  // en dessous reste.
  const t = e.target instanceof Element ? e.target : null;
  if (t && t.closest('[aria-modal="true"]')) return;
  e.preventDefault();
  e.stopPropagation();
  OPEN[OPEN.length - 1].close();
}

/**
 * @param {{ open: boolean, onClose: () => void, title?: any, children?: any, footer?: any, size?: 'auto'|'full'|'wide',
 *   closeLabel?: string, dismissable?: boolean, labelledBy?: string }} props
 */
export function Sheet({ open, onClose, title, children, footer, size = "auto", closeLabel = "Fermer", dismissable = true }) {
  const ref = useRef(/** @type {HTMLDivElement|null} */ (null));
  const prevFocus = useRef(/** @type {Element|null} */ (null));
  // Arrivée de la feuille : l'heure de son premier rendu ouvert (avant même ses effets), remise à zéro à la fermeture.
  const openedAt = useRef(0);
  const [, setSettled] = useState(0);
  // Valeurs du dernier rendu (une note vocale en cours rend la feuille non refermable le temps de l'enregistrement).
  // `open` aussi : une feuille rendue fermée ne retient plus rien, même avant que ses effets de fin aient tourné
  // (ils tournent après l'image suivante ; une navigation faite entre-temps était annulée).
  const live = useRef({ onClose, dismissable, open });
  live.current = { onClose, dismissable, open };
  useEffect(() => {
    if (!open) return undefined;
    if (!openedAt.current) openedAt.current = performance.now();
    // Fin de l'arrivée : un rendu de plus, qui retire `data-settling`.
    const settled = setTimeout(() => setSettled(k => k + 1), Math.max(0, SETTLE_MS - (performance.now() - openedAt.current)) + 20);
    prevFocus.current = document.activeElement;
    const el = ref.current;
    // Focus sur la feuille (pas sur le premier champ : évite d'ouvrir le clavier iOS d'office). Sauf si un champ de
    // la feuille l'a déjà pris (autoFocus explicite) : ce qu'on tape tout de suite n'est pas perdu.
    requestAnimationFrame(() => { try { if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true }); } catch { /* rien */ } });
    const stopKeyboard = el ? followKeyboard(el) : () => {};
    const me = { close: () => { if (live.current.open && live.current.dismissable) live.current.onClose(); } };
    OPEN.push(me);
    if (!docKeys) { docKeys = true; document.addEventListener("keydown", onDocKey); document.addEventListener("click", onDocClick, true); }
    // Geste retour : la feuille du dessus se ferme (ou reste, si elle ne se ferme pas), l'écran ne change pas.
    // Déjà rendue fermée : elle laisse passer le retour (ou la navigation) au lieu de le retenir.
    const stopBack = onBackGesture(() => { if (!live.current.open) return false; me.close(); return true; });
    /** @param {KeyboardEvent} e */
    const onKey = e => {
      if (e.key === "Escape" && !e.isComposing) {
        // Cette feuille seulement, une par appui (une feuille dans une feuille ne ferme pas les deux).
        e.stopPropagation();
        me.close();
      }
      if (e.key === "Tab" && el) trapTab(e, el);
    };
    el?.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(settled);
      openedAt.current = 0;
      stopKeyboard();
      stopBack();
      const i = OPEN.lastIndexOf(me);
      if (i >= 0) OPEN.splice(i, 1);
      el?.removeEventListener("keydown", onKey);
      const p = /** @type {HTMLElement|null} */ (prevFocus.current);
      try { if (p && document.contains(p)) p.focus({ preventScroll: true }); } catch { /* rien */ }
    };
  }, [open]);
  if (!open) return null;
  if (!openedAt.current) openedAt.current = performance.now();
  const settling = performance.now() - openedAt.current < SETTLE_MS;
  const cls = `sheet${size === "full" ? " full" : size === "wide" ? " wide" : ""}`;
  // Fond touché pendant l'arrivée : c'est le second toucher du geste qui a ouvert la feuille, pas un « fermer ».
  const onBackdrop = () => { if (dismissable && performance.now() - openedAt.current >= SETTLE_MS) onClose(); };
  return html`
    <div class="backdrop" onClickCapture=${noteTap} onClick=${onBackdrop} aria-hidden="true"></div>
    <div class=${cls} onClickCapture=${noteTap} role="dialog" aria-modal="true" aria-label=${typeof title === "string" ? title : undefined} tabindex="-1" ref=${ref}
      data-settling=${settling ? "" : undefined}>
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
      scrollInto(a, "nearest", false);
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
