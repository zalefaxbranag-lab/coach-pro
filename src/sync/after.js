// @ts-check
/* Ce qu'un appareil remet d'accord dans le même changement que ce qui vient d'arriver, ou quand un espace disparaît. Pur, sans écran :
   src/sync/live.js le donne au moteur, les tests aussi. */
import { settleArrived } from "../engine/settle.js";
import { eraseStudent, isErased } from "../engine/erased.js";

/** @typedef {import("../lib/types.js").World} World */

/**
 * Chez le coach : le bilan préparé sans les journées d'un téléphone resté hors ligne prend les bonnes propositions ; et l'élève dont un
 * autre de ses appareils a su, le premier, le compte effacé s'en va d'ici aussi.
 * @param {'coach'|'eleve'} role @param {() => number} [clock] @returns {(before: World, after: World) => World}
 */
export const afterArrival = (role, clock = Date.now) => (w0, w) => (role === "coach"
  ? w.clients.reduce((n, c) => (isErased(c) ? eraseStudent(n, c.id, clock()) : settleArrived(w0, n, c.id, clock())), w) : w);

/**
 * L'espace d'un élève n'existe plus sur le serveur. Chez le coach : l'élève a effacé son compte. Chez l'élève : son coach a fermé
 * l'accès, rien de ce qui est ici ne s'en va.
 * @param {'coach'|'eleve'} role @param {string} cid @param {() => number} [clock] @returns {(w: World) => World}
 */
export const afterGone = (role, cid, clock = Date.now) => w => (role === "coach" ? eraseStudent(w, cid, clock()) : w);
