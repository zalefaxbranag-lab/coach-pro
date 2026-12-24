// @ts-check
/* Lectures mémorisées du moteur pour « Aujourd'hui » : une horloge qui avance, la file et l'état des élèves
   calculés une fois par monde et par minute (partagés entre la pastille des onglets et les écrans). */
import { useMemo, useState, useLayoutEffect, useEffect, useRef } from "../../lib/html.js";
import { useNow } from "../../lib/store.js";
import { queue, board, clientState, pendingCheckins, shownName } from "../../engine/index.js";
import { HOLD_MS } from "../student/onboarding-flow.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Card} Card */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../engine/state.js").ClientState} ClientState */

/** Minute d'un instant (clé des mémoires). @param {number} now */
export const minuteOf = now => Math.floor(now / 60000);

/**
 * Instant de lecture : frais à chaque changement du monde et toutes les 30 s (jamais un « now » figé qui cacherait
 * un événement tout juste arrivé).
 * @param {World} w
 */
export function useClock(w) {
  const tick = useNow(30000);
  return useMemo(() => Date.now(), [w, tick]);
}

/**
 * Petite mémoire par monde puis par minute.
 * @template T @param {(w: World, now: number) => T} fn
 * @returns {(w: World, now: number) => T}
 */
function perMinute(fn) {
  /** @type {WeakMap<World, {k: number, v: T}>} */
  const cache = new WeakMap();
  return (w, now) => {
    const k = minuteOf(now);
    const hit = cache.get(w);
    if (hit && hit.k === k) return hit.v;
    const v = fn(w, now);
    cache.set(w, { k, v });
    return v;
  };
}

/** Les sujets d'« Aujourd'hui », tous. */
export const queueOf = perMinute((w, now) => queue(w, now));
/** L'écran « Aujourd'hui » : la file, « Déjà vus aujourd'hui », « À suivre » et « Tout roule » (`board`). */
export const boardOf = perMinute((w, now) => board(w, now));
/** Le même, les séances en présentiel pas notées dépliées une par une. */
export const splitBoardOf = perMinute((w, now) => board(w, now, { split: true }));
/** Bilans à valider (élèves actifs). */
export const pendingOf = perMinute((w, now) => pendingCheckins(w, now));

/** @type {WeakMap<World, {k: number, m: Map<string, ClientState>}>} */
const states = new WeakMap();
/** État d'un élève (phrase, ton, icône), mémorisé par monde et minute. @param {World} w @param {string} id @param {number} now */
export function stateOf(w, id, now) {
  const k = minuteOf(now);
  let e = states.get(w);
  if (!e || e.k !== k) { e = { k, m: new Map() }; states.set(w, e); }
  let s = e.m.get(id);
  if (!s) { s = clientState(w, id, now); e.m.set(id, s); }
  return s;
}

/** Prénom d'un élève pour le coach, avec l'initiale du nom si un autre élève a le même (`shownName` ; repli « Ton élève »). @param {World} w @param {string} id */
export const firstNameOf = (w, id) => shownName(w, id) || "Ton élève";

/** Nom long, ou dont un mot remplit la ligne d'un petit iPhone (« Vandenbroucke ») : écrit plus petit en titre. @param {string} n */
export const longName = n => n.length > 22 || n.split(/[\s-]+/).some(x => x.length > 11);
/** Prénom puis nom. @param {Client|null|undefined} c */
export const fullName = c => (c ? `${c.firstName || ""} ${c.lastName || ""}`.trim() || "Élève" : "Élève");

/**
 * Écran large ? Mesure le conteneur `.screen` (comme les requêtes de conteneur du CSS), jamais la fenêtre.
 * @param {{current: Element|null}} ref @param {number} [min]
 */
export function useWide(ref, min = 900) {
  const [wide, setWide] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current && ref.current.closest(".screen");
    if (!el) return undefined;
    const check = () => setWide(el.clientWidth >= min);
    check();
    if (typeof ResizeObserver !== "function") return undefined;
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [min]);
  return wide;
}

/**
 * Double toucher (NC-04) : juste après l'arrivée de ce qui est sous le doigt (un nouveau bilan, la carte qui remonte à
 * la place de celle qu'on vient de régler, une carte arrivée en direct), les touchers sont ignorés `HOLD_MS` ms (le
 * même délai que l'accueil de l'élève, ED-03). Un deuxième toucher, 60 à 300 ms après le premier, visait ce qu'on
 * vient de quitter : il n'agit jamais sur ce qu'on n'a pas vu. À poser sur le conteneur : `onClickCapture=${swallow}`
 * avale les clics (souris, doigt, Entrée ou Espace sur un bouton) et la classe `held` coupe les boutons au toucher le
 * temps du délai (CSS du lot). `holding()` sert aux raccourcis clavier.
 * @param {unknown} key  ce qui est affiché : le délai repart quand cette clé change
 * @param {{ ms?: number, atMount?: boolean }} [opts]  `atMount` : le délai court aussi à l'arrivée de l'écran (un bilan
 *   qui s'ouvre sous le doigt) ; pas pour la file, qu'on ouvre d'un onglet et qu'on touche aussitôt (rien n'y a bougé)
 * @returns {{ held: boolean, holding: () => boolean, swallow: (e: Event) => void }}
 */
export function useHold(key, { ms = HOLD_MS, atMount = true } = {}) {
  const until = useRef(0);
  const last = useRef(/** @type {{ key: unknown }|null} */ (null));
  if (!last.current || !Object.is(last.current.key, key)) {
    until.current = last.current || atMount ? Date.now() + ms : 0;
    last.current = { key };
  }
  const [, tick] = useState(0);
  const end = until.current;
  useEffect(() => {
    const left = end - Date.now();
    if (left <= 0) return undefined;
    const t = setTimeout(() => tick(x => x + 1), left + 16);
    return () => clearTimeout(t);
  }, [end]);
  const holding = () => Date.now() < until.current;
  /** @param {Event} e */
  const swallow = e => { if (holding()) { e.preventDefault(); e.stopPropagation(); } };
  return { held: holding(), holding, swallow };
}
