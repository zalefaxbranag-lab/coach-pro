// @ts-check
/* Amener un élément sous les yeux en ne bougeant que la zone qui défile autour de lui. `scrollIntoView` décale aussi les
   parents qui coupent ce qui dépasse (`overflow: hidden`) : tout l'écran remonte, et il reste un vide en bas. */

/** Zone qui défile autour de cet élément (la plus proche), ou null. @param {Element} el @returns {HTMLElement|null} */
export function scrollerOf(el) {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if ((o === "auto" || o === "scroll") && p.scrollHeight > p.clientHeight + 1) return p;
  }
  return null;
}

/** L'appareil demande-t-il moins de mouvement ? */
export const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Un onglet touché montre son contenu depuis le début. La barre d'onglets, collée en haut quand on défile, est `bar` ; ce
 * qu'elle commande commence avec `body`. Plus bas dans la page : on remonterait au milieu du nouvel onglet. Barre trop bas
 * (petit téléphone, long en-tête) : le contenu serait sous le pli, on croirait que rien ne se passe.
 * @param {Element|null|undefined} bar @param {Element|null|undefined} body
 */
export function showFromTabs(bar, body) {
  const sc = bar && body ? scrollerOf(bar) : null;
  if (!sc || !bar || !body) return;
  const b = bar.getBoundingClientRect(), box = sc.getBoundingClientRect();
  const past = body.getBoundingClientRect().top - (parseFloat(getComputedStyle(body).marginTop) || 0) - b.bottom;
  if (past < -1) { sc.scrollTop += past; return; }
  if (b.bottom - box.top < box.height * .55) return;
  const d = b.top - box.top - (parseFloat(getComputedStyle(bar).top) || 0);
  if (d > 2) try { sc.scrollBy({ top: d, behavior: reducedMotion() ? "auto" : "smooth" }); } catch { sc.scrollTop += d; }
}

/**
 * La place où `el` se voit vraiment dans sa zone : sous la barre du haut (`scroll-padding-top` de la zone, ou la marge
 * `scroll-margin` de l'élément), au-dessus d'une barre du bas qui la recouvre (sa `scroll-margin-bottom`).
 * @param {Element} el @param {Element} sc @returns {{ top: number, bottom: number }}
 */
export function room(el, sc) {
  const box = sc.getBoundingClientRect(), cs = getComputedStyle(el);
  const pane = getComputedStyle(sc);
  return { top: box.top + (parseFloat(cs.scrollMarginTop) || parseFloat(pane.scrollPaddingTop) || 8), bottom: box.bottom - (parseFloat(cs.scrollMarginBottom) || 8) - (parseFloat(pane.scrollPaddingBottom) || 0) };
}

/**
 * Amène `el` à l'écran, là où rien ne le cache (`room`). `block` : « nearest » ne bouge que s'il n'est pas entièrement visible. `smooth` : défilement animé, sauf si
 * l'appareil demande moins de mouvement.
 * @param {Element|null|undefined} el @param {ScrollLogicalPosition} [block] @param {boolean} [smooth]
 */
export function scrollInto(el, block = "nearest", smooth = true) {
  const sc = el ? scrollerOf(el) : null;
  if (!el || !sc) return;
  const r = el.getBoundingClientRect(), { top, bottom } = room(el, sc);
  let d = 0;
  if (block === "center") d = r.top + r.height / 2 - (top + bottom) / 2;
  else if (block === "end") d = r.bottom - bottom;
  else if (block === "start" || r.top < top) d = r.top - top;
  else if (r.bottom > bottom) d = Math.min(r.bottom - bottom, r.top - top);
  if (Math.abs(d) < 2) return;
  try { sc.scrollBy({ top: d, behavior: smooth && !reducedMotion() ? "smooth" : "auto" }); } catch { sc.scrollTop += d; }
}

/**
 * Safari ne retient pas la place quand une page s'allonge (Chrome le fait, mais pas depuis le haut d'une page). `box`, la
 * réponse sous un fil, se voyait jusqu'en bas : un message arrive, le texte grandit, elle garde sa place à l'écran, et
 * « Envoyer » ne passe jamais sous la barre du bas. Remonté dans la lecture : rien ne bouge.
 * @param {HTMLElement} box @returns {() => void} pour arrêter
 */
export function holdBottom(box) {
  /** @type {HTMLElement|null} */ let sc = box.parentElement;
  /** @type {HTMLElement} */ let page = box;
  while (sc && !/^(auto|scroll)$/.test(getComputedStyle(sc).overflowY)) { page = sc; sc = sc.parentElement; }
  if (!sc || typeof ResizeObserver === "undefined") return () => {};
  const pane = sc, own = pane.style.overflowAnchor;
  const left = () => room(box, pane).bottom - box.getBoundingClientRect().bottom;
  let was = left(), tall = pane.scrollHeight;
  const look = () => { was = left(); tall = pane.scrollHeight; };
  // Le doigt fait défiler : c'est la nouvelle place. Mais une page qui raccourcit puis s'allonge d'un coup (message envoyé) fait
  // aussi bouger l'écran : ce n'est pas un choix, l'observateur remet la réponse en place juste après.
  const moved = () => { if (pane.scrollHeight === tall) look(); else setTimeout(() => { if (box.isConnected && pane.scrollHeight !== tall) look(); }, 60); };
  const ro = new ResizeObserver(() => {
    const d = was - left();
    if (was > -12 && d > 1) pane.scrollTop += d;
    look();
  });
  ro.observe(page);
  pane.addEventListener("scroll", moved, { passive: true });
  pane.style.overflowAnchor = "none"; // une seule règle, la même partout
  return () => { ro.disconnect(); pane.removeEventListener("scroll", moved); pane.style.overflowAnchor = own; };
}

/**
 * Une conversation qui défile dans sa colonne, ouverte sur son dernier message : une photo finit d'arriver, la réponse prend deux
 * lignes de plus, il reste à l'écran. Remonté dans la lecture : rien ne bouge. @param {HTMLElement} list @returns {() => void} pour arrêter
 */
export function holdLast(list) {
  if (typeof ResizeObserver === "undefined") return () => {};
  let low = true, tall = list.scrollHeight, high = list.clientHeight;
  // Une taille qui change fait aussi bouger la liste : ce n'est pas un choix, l'observateur passe juste après.
  const moved = () => { if (list.scrollHeight === tall && list.clientHeight === high) low = tall - high - list.scrollTop < 24; };
  const ro = new ResizeObserver(() => { if (low) list.scrollTop = list.scrollHeight; tall = list.scrollHeight; high = list.clientHeight; });
  ro.observe(list);
  for (const x of list.children) ro.observe(x);
  list.addEventListener("scroll", moved, { passive: true });
  return () => { ro.disconnect(); list.removeEventListener("scroll", moved); };
}
