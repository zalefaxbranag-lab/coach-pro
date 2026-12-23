// @ts-check
/* Les réponses aux questions générales (« Je dois mettre des gants ? ») : chargées seulement quand un élève pose une question, puis
   gardées. Sans elles (réseau coupé la toute première fois), la réponse prête reste « je regarde, et je te réponds vite ». */
import { useEffect, useState } from "../../lib/html.js";

/** @typedef {import("../../engine/day-replies.js").Knows} Knows */
/** @type {Promise<Knows|null>|null} */
let asked = null;
/** @type {Knows|null} */
let ready = null;

/** À demander dès qu'une question attend dans la file : la réponse est là quand le coach l'ouvre. @returns {Promise<Knows|null>} */
export function loadKnow() {
  return asked || (asked = import("../../ai/coach-know.js").then(m => (ready = m.coachKnows), () => { asked = null; return null; }));
}

/** Ce que l'app sait répondre, ou null le temps de le charger. @param {boolean} on une question attend une réponse @returns {Knows|null} */
export function useKnow(on) {
  const [, setDone] = useState(!!ready);
  useEffect(() => {
    if (!on || ready) return undefined;
    let live = true;
    loadKnow().then(k => { if (live && k) setDone(true); });
    return () => { live = false; };
  }, [on]);
  return on ? ready : null;
}
