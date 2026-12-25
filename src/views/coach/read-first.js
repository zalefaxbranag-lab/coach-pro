// @ts-check
/* « Lire avant d'envoyer » : une réponse toute prête ne part pas tant qu'elle n'a pas été à l'écran, jusqu'à sa dernière ligne. Un
   bouton fixe en bas d'une page longue enverrait sinon, au nom du coach, un texte qu'il n'a jamais vu (RC1-06). */
import { html, useEffect, useLayoutEffect, useRef, useState } from "../../lib/html.js";
import { room, scrollerOf, scrollInto } from "../../lib/scroll.js";

/** Le mot du bouton vient de changer sous le doigt : ce toucher-là n'envoie rien. */
const FRESH_MS = 450;

/**
 * @param {{ current: string }} said le texte à lire, à l'instant. Réécrit hors de l'écran (une décision approuvée plus haut), il est de
 *   nouveau à lire
 * @returns {{ end: any, seen: boolean, ready: () => boolean, show: () => void }} `end` : à poser juste après le champ ; `ready` : il peut
 *   partir ; `show` : l'amener à l'écran
 */
export function useReadFirst(said) {
  const ref = useRef(/** @type {HTMLElement|null} */ (null)), io = useRef(/** @type {{ el: Element, stop: () => void }|null} */ (null));
  const inView = useRef(false), shown = useRef(0), last = useRef(/** @type {string|null} */ (null));
  const [seen, setSeen] = useState(true), born = useRef(true);
  /** Le coach écrit dedans : il l'a sous les yeux, même si le clavier en cache la fin. */
  const writing = () => { const a = typeof document !== "undefined" ? document.activeElement : null, box = ref.current && ref.current.parentElement; return !!a && !!box && a.tagName === "TEXTAREA" && box.contains(a); };
  // Avant l'affichage : le bouton naît avec le bon mot, même si l'écran passe en deux colonnes juste après son premier rendu.
  // Écran qui ne défile pas (grand écran, texte court) : tout se voit.
  useLayoutEffect(() => {
    const el = born.current ? ref.current : null, sc = el && typeof IntersectionObserver !== "undefined" ? scrollerOf(el) : null;
    if (!el || !sc) return;
    inView.current = el.getBoundingClientRect().bottom <= sc.getBoundingClientRect().bottom + 1;
    setSeen(inView.current);
  });
  // Le champ disparaît pendant une note vocale, puis revient : c'est un autre élément, à suivre de nouveau.
  useEffect(() => {
    const el = ref.current;
    if ((io.current && io.current.el) === el) return;
    if (io.current) { io.current.stop(); io.current = null; }
    if (!el || typeof IntersectionObserver === "undefined") return;
    const o = new IntersectionObserver(list => {
      born.current = false;
      inView.current = list[list.length - 1].isIntersecting;
      if (inView.current) setSeen(true);
    }, { root: el.closest(".scroll") });
    o.observe(el);
    io.current = { el, stop: () => o.disconnect() };
  });
  useEffect(() => () => { if (io.current) io.current.stop(); }, []);
  useEffect(() => {
    const was = last.current;
    last.current = said.current;
    if (was !== null && was !== said.current && typeof IntersectionObserver !== "undefined" && ref.current && !inView.current && !writing()) setSeen(false);
  });
  /** Sa fin au-dessus du bouton ; plus haut que l'écran : son début d'abord. */
  const show = () => {
    const el = ref.current, sc = el && scrollerOf(el), box = el && el.previousElementSibling;
    shown.current = Date.now();
    if (!el || !sc) { setSeen(true); return; }
    const place = room(el, sc), top = box ? box.getBoundingClientRect().top : 0, tall = !!box && box.getBoundingClientRect().height > place.bottom - place.top;
    if (tall && top > place.top + 8) scrollInto(box, "start"); else scrollInto(el, "end");
  };
  return { end: html`<span class="ca-read-end" ref=${ref} aria-hidden="true"></span>`, seen, ready: () => (seen || writing()) && Date.now() - shown.current > FRESH_MS, show };
}
