// @ts-check
/* Une feuille se tient par le haut : on la tire vers le bas pour la fermer, et elle s'en va comme elle est venue, en glissant. */
import { reducedMotion } from "../lib/scroll.js";

/** Tirée d'au moins ça (px), ou lancée d'au moins cette vitesse (px par ms) : elle se ferme ; sinon elle revient. */
const FAR = 110, FAST = .55;
/** Départ de la feuille (ms). */
const LEAVE_MS = 220;
/** Ce qui se manipule soi-même au doigt, dans une feuille : la tirer ne le prend jamais. */
const OWN = 'input, textarea, select, [contenteditable], .chart, .sa-cmp, [data-no-drag], [draggable="true"]';

/** Que fait la feuille quand le doigt se lève (pur) ? @param {number} dy distance (px) @param {number} speed vitesse vers le bas (px/ms) */
export const letsGo = (dy, speed) => dy > FAR || (dy > 24 && speed > FAST);

/** La zone qui défile sous ce point, dans la feuille, est-elle tout en haut ? @param {Element|null} from @param {Element} sheet */
function atTop(from, sheet) {
  for (let p = from; p && p !== sheet; p = p.parentElement) {
    if (p.scrollTop > 0) return false;
    if (p.scrollWidth > p.clientWidth + 1 && /^(auto|scroll)$/.test(getComputedStyle(p).overflowX)) return false; // une rangée qui glisse sur le côté
  }
  return true;
}

/**
 * Tirer la feuille vers le bas la ferme (téléphone). Par sa poignée et son titre, ou par son contenu quand il est tout en haut.
 * Une feuille qui ne se ferme pas résiste, et revient. Renvoie de quoi arrêter.
 * @param {HTMLElement} el @param {{ can: () => boolean, close: () => void }} o
 */
export function dragToClose(el, { can, close }) {
  /** @type {{ x: number, y: number, dy: number, on: boolean, head: boolean, last: number, at: number, speed: number }|null} */
  let g = null;
  const back = () => /** @type {HTMLElement|null} */ (el.previousElementSibling && el.previousElementSibling.classList.contains("backdrop") ? el.previousElementSibling : null);
  /** @param {number} y */
  const put = y => {
    el.style.transform = y > 0 ? `translateY(${y}px)` : "";
    const b = back(); if (b) b.style.opacity = y > 0 ? String(Math.max(.25, 1 - y / (el.offsetHeight || 600))) : "";
  };
  /** @param {TouchEvent} e */
  const start = e => {
    g = null;
    const t = /** @type {Element} */ (e.target);
    // Boîte centrée (grand écran), deux doigts, ou clavier levé : rien à tirer.
    if (e.touches.length !== 1 || getComputedStyle(el).bottom !== "0px" || el.closest("[data-kb]")) return;
    const head = !!t.closest(".grab, .sheet-head");
    if (!head && (t.closest(OWN) || !atTop(t, el))) return;
    const p = e.touches[0];
    g = { x: p.clientX, y: p.clientY, dy: 0, on: false, head, last: p.clientY, at: e.timeStamp, speed: 0 };
  };
  /** @param {TouchEvent} e */
  const move = e => {
    if (!g) return;
    const p = e.touches[0], dx = p.clientX - g.x, dy = p.clientY - g.y;
    if (!g.on) {
      if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
      if (dy <= 0 || Math.abs(dx) > dy || !e.cancelable) { g = null; return; } // vers le haut ou sur le côté : le contenu défile
      g.on = true;
      el.style.animation = "none"; el.style.transition = "none";
    }
    if (e.cancelable) e.preventDefault();
    const dt = e.timeStamp - g.at;
    if (dt > 0) { g.speed = .6 * ((p.clientY - g.last) / dt) + .4 * g.speed; g.last = p.clientY; g.at = e.timeStamp; }
    g.dy = Math.max(0, can() ? dy : dy / 5);
    put(g.dy);
  };
  const end = () => {
    const was = g;
    g = null;
    if (!was || !was.on) return;
    if (can() && letsGo(was.dy, was.speed)) { close(); setTimeout(() => { if (el.isConnected && !el.classList.contains("gone")) home(); }, 80); return; }
    home();
  };
  /** Elle reprend sa place (retenue, ou une question avant de fermer). */
  const home = () => {
    el.style.transition = reducedMotion() ? "none" : "transform 260ms cubic-bezier(.2, .8, .2, 1)";
    put(0);
    setTimeout(() => { if (!g) el.style.transition = ""; }, 280);
  };
  el.addEventListener("touchstart", start, { passive: true });
  el.addEventListener("touchmove", move, { passive: false });
  el.addEventListener("touchend", end);
  el.addEventListener("touchcancel", end);
  return () => {
    el.removeEventListener("touchstart", start);
    el.removeEventListener("touchmove", move);
    el.removeEventListener("touchend", end);
    el.removeEventListener("touchcancel", end);
  };
}

/**
 * La feuille vient de se fermer : elle glisse hors de l'écran au lieu de disparaître. `el` et son voile, déjà retirés de la page, y
 * reviennent le temps de partir, sans plus rien pouvoir recevoir (`.leaving`, screen.js). @param {HTMLElement} el
 * @param {{ screen: Element|null, frame: Element|null, veil: HTMLElement|null, zoom: number }} o
 */
export function slideAway(el, o) {
  // Une feuille peut être en train d'être retirée : on attend la fin de ce rendu, avant l'image suivante.
  if (typeof queueMicrotask === "function") queueMicrotask(() => leave(el, o));
}
/** @param {HTMLElement} el @param {{ screen: Element|null, frame: Element|null, veil: HTMLElement|null, zoom: number }} o */
function leave(el, { screen, frame, veil, zoom }) {
  const host = screen && screen.querySelector(":scope > .leaving");
  if (!host || !frame || !frame.isConnected || el.isConnected || reducedMotion() || typeof el.animate !== "function") return;
  const s = /** @type {Element} */ (screen).getBoundingClientRect(), r = frame.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return;
  const box = document.createElement("div");
  box.className = "leaving-box";
  box.inert = true;
  box.setAttribute("aria-hidden", "true");
  box.style.cssText = `left:${(r.left - s.left) / zoom}px;top:${(r.top - s.top) / zoom}px;width:${r.width / zoom}px;height:${r.height / zoom}px`;
  for (const a of ["role", "aria-modal", "aria-label", "aria-labelledby", "id"]) el.removeAttribute(a);
  el.classList.add("gone");
  const from = el.style.transform;
  if (veil) { veil.classList.add("gone"); box.append(veil); }
  box.append(el);
  host.append(box);
  const low = getComputedStyle(el).bottom === "0px";
  const o = { duration: low ? LEAVE_MS : 140, easing: "cubic-bezier(.4, 0, .9, .6)", fill: /** @type {FillMode} */ ("forwards") };
  el.animate(low ? [{ transform: from || "none" }, { transform: "translateY(100%)" }] : [{ opacity: 1 }, { opacity: 0 }], o);
  if (veil) veil.animate([{ opacity: veil.style.opacity || 1 }, { opacity: 0 }], o);
  setTimeout(() => box.remove(), o.duration + 20);
}
