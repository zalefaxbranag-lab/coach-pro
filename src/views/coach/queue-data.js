// @ts-check
/* Lectures mémorisées du moteur pour le lot « À traiter » : une horloge qui avance, la file et l'état des élèves
   calculés une fois par monde et par minute (partagés entre la pastille des onglets et les écrans). */
import { useMemo, useState, useLayoutEffect } from "../../lib/html.js";
import { useNow } from "../../lib/store.js";
import { queue, clientState, pendingCheckins, clientOf } from "../../engine/index.js";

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

/** File « À traiter » (12 cartes au plus). */
export const queueOf = perMinute((w, now) => queue(w, now));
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

/** Prénom d'un élève (repli « Ton élève »). @param {World} w @param {string} id */
export const firstNameOf = (w, id) => (clientOf(w, id) || { firstName: "" }).firstName || "Ton élève";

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

/** Préfère-t-on moins d'animations ? */
export function reducedMotion() {
  try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
}
