// @ts-check
/* Arriver au bon endroit. « Voir mon poids », sous une réponse de l'assistant, ouvre Progrès sur la section Poids : pas en haut de
   l'écran, à chercher. L'adresse le dit (`?voir=poids`), l'écran marque ses parties (`data-part="poids"`). */
import { useEffect, useRef } from "../../lib/html.js";
import { scrollInto, scrollerOf } from "../../lib/scroll.js";

/** Le halo (`.attn`), puis plus rien. */
const HALO_MS = 2600;

/**
 * La partie `part` vient en haut et se signale un instant ; le lecteur d'écran repart de là. Une courbe ou une photo qui se dessine
 * après coup la décale : elle est replacée une fois, sauf si l'élève a déjà bougé.
 * @param {string|undefined} part  `nav.params.voir` @returns {{ current: any }} à poser sur la zone qui contient les parties
 */
export function useShowPart(part) {
  const root = useRef(/** @type {any} */ (null));
  useEffect(() => {
    const el = /** @type {HTMLElement|null} */ (part && /^[a-z]+$/.test(part) && root.current ? root.current.querySelector(`[data-part="${part}"]`) : null);
    if (!el) return undefined;
    scrollInto(el, "start", false);
    el.classList.add("attn");
    el.setAttribute("tabindex", "-1");
    el.focus({ preventScroll: true });
    const sc = scrollerOf(el), at = sc ? sc.scrollTop : 0;
    const again = setTimeout(() => { if (sc && Math.abs(sc.scrollTop - at) < 2) scrollInto(el, "start", false); }, 350);
    const off = setTimeout(() => el.classList.remove("attn"), HALO_MS);
    return () => { clearTimeout(again); clearTimeout(off); el.classList.remove("attn"); };
  }, [part]);
  return root;
}
