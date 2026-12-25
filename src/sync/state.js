// @ts-check
/* Ce que les écrans lisent de la liaison, et lui demandent, sans la charger : léger exprès (la démo et l'espace solo s'en passent).
   sync/live.js remplit tout ça quand un vrai espace s'ouvre. */
import { useEffect, useReducer } from "../lib/html.js";

/** @typedef {import("./engine.js").SyncState} SyncState */
/** @typedef {{ url: string, live: boolean }} ClientLink `live` : déposé, il s'ouvre déjà */
/**
 * Ce que l'espace ouvert sait faire. `link` : le vrai lien d'un élève du coach. `relink` : un lien neuf pour un élève (`cut` : l'ancien
 * accès est coupé d'abord ; rejette hors ligne). `unsent` : écrit ici, pas encore parti (`cid` "" : l'espace privé). `pass` : un secret de
 * connexion à usage unique, posé là où l'icône de l'écran d'accueil le trouvera (« » : pas de réseau). `mail` : l'adresse du compte, s'il en a
 * une. `codeless` : pas encore de code de secours (false aussi quand on ne sait pas). `known` : l'autre appareil entré par le lien est bien
 * celui de l'élève ; `cutOthers` : non, ils sont coupés et le lien fermé (rejette hors ligne). `push` : les notifications de cet appareil.
 * @typedef {{ way: () => import("./push.js").PushWay, readonly prefs: import("./push.js").Prefs, on: () => Promise<'ok'|'refus'|'rien'>, off: () => Promise<void>, choose: (off: import("./notice.js").Kind[]) => Promise<void>, test: () => Promise<boolean> }} PushDoor
 * @typedef {{ link: (cid: string) => ClientLink|null, relink: (cid: string, cut: boolean) => Promise<{ error?: string }>, unsent: (cid: string, id: string) => boolean, pass: () => Promise<string>, mail: () => string, codeless: () => Promise<boolean>, known: () => Promise<void>, cutOthers: () => Promise<{ error?: string }>, push: PushDoor }} Doors
 */

/** @type {SyncState} */
export const NONE = { phase: "load", pending: 0, at: 0, ready: false, heard: false, links: 0, guest: null };
let state = NONE, on = false;
/** L'élève dont le suivi vient de disparaître côté serveur (accès fermé par le coach, compte effacé par l'élève). @type {Set<string>} */
let lost = new Set();
/** @type {Doors|null} */
let doors = null;
/** @type {Set<() => void>} */
const subs = new Set();

/** Écoute ce qui change pour les écrans. @param {() => void} f */
export const watch = f => { subs.add(f); return () => { subs.delete(f); }; };
/** Prévient les écrans qui lisent la liaison. */
export const ring = () => { for (const f of [...subs]) { try { f(); } catch { /* un écran en panne n'arrête pas les autres */ } } };
/** Un espace s'allume (`d`) ou s'éteint (null) : on repart de rien. @param {Doors|null} d */
export function setDoors(d) { doors = d; on = !!d; state = NONE; lost = new Set(); }
/** Ce que dit le moteur ; les écrans ne sont prévenus que de ce qu'ils montrent. @param {SyncState} s */
export function setState(s) {
  const same = s.phase === state.phase && s.ready === state.ready && s.heard === state.heard && s.links === state.links && !s.pending === !state.pending && s.guest?.at === state.guest?.at;
  state = s;
  if (!same) ring();
}
/** @param {string} cid */
export function setLost(cid) { lost = new Set([...lost, cid]); }

/** L'état de la liaison. `on` : un vrai espace est ouvert ; `out` : cet appareil a été déconnecté ; `lost` : élèves dont l'espace n'existe plus. */
export const syncState = () => ({ ...state, on, out: state.phase === "out", lost });
/** Le même, pour un écran : il se redessine quand ça change. */
export function useSync() {
  const [, force] = useReducer((/** @type {number} */ x) => x + 1, 0), seen = state;
  // Ce qui a changé entre ce rendu et l'écoute (l'espace s'allume pendant que l'écran se pose) se montre aussi.
  useEffect(() => { const off = watch(() => force(0)); if (state !== seen) force(0); return off; }, []);
  return syncState();
}

/** Le vrai lien d'un élève, dans l'espace d'un vrai coach (null : pas encore, ou en démo). @param {string} cid */
export const clientLink = cid => (doors ? doors.link(cid) : null);
/** Refait le lien d'un élève. @param {string} cid @param {boolean} cut @returns {Promise<{ error?: string }>} */
export const relink = (cid, cut) => (doors ? doors.relink(cid, cut) : Promise.resolve({ error: "space" }));
/** L'adresse du compte ouvert (« » : pas de mot de passe, ou pas de compte). */
export const accountMail = () => (doors ? doors.mail() : "");
/** Ce compte n'a pas encore de code de secours ? */
export const codeMissing = () => (doors ? doors.codeless() : Promise.resolve(false));
/** L'appareil entré par le lien : « c'était moi ». */
export const knownGuest = () => (doors ? doors.known() : Promise.resolve());
/** L'appareil entré par le lien : « ce n'était pas moi ». @returns {Promise<{ error?: string }>} */
export const cutGuests = () => (doors ? doors.cutOthers() : Promise.resolve({ error: "space" }));
/** De quoi ouvrir ce compte depuis l'icône de l'écran d'accueil (« » : pas de réseau, ou pas de compte). */
export const iconPass = () => (doors ? doors.pass() : Promise.resolve(""));
/** Écrit ici et pas encore parti ? Hors d'un vrai espace : jamais, rien ne part. @param {string} cid @param {string} id */
export const unsent = (cid, id) => !!doors && doors.unsent(cid, id);
/** Les notifications de l'espace ouvert (null hors d'un vrai espace). Rejettent hors ligne. @returns {PushDoor|null} */
export const pushDoor = () => (doors ? doors.push : null);
