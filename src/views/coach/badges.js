// @ts-check
/* Pastilles des onglets du coach. Chaque pastille compte exactement ce que son écran annonce :
   - « Aujourd'hui » : les lignes de sa liste, celles que sa phrase annonce (« 7 choses à voir. », RC1-17) ;
   - « Activité » : les « À faire » de l'écran Activité (paiements en retard, forfaits à renouveler). Les autres cartes
     « activite » de la file (arrivée d'un élève, fin de programme, absence, départ) restent dans « Aujourd'hui » :
     elles n'apparaissent pas sur l'écran Activité, donc elles ne comptent pas dans sa pastille. */
import { useMemo } from "../../lib/html.js";
import { useWorld } from "../../lib/store.js";
import { useClock, minuteOf } from "./queue-data.js";
import { linesCount, useSplit } from "./queue-lines.js";
import { activityOf } from "./activity-data.js";

/** @typedef {import("../../lib/types.js").World} World */

/** Pastille « Activité » : la même somme que le titre « À faire » de l'écran Activité. @param {World} w @param {number} now */
export function activityBadge(w, now) {
  const a = activityOf(w, now);
  return a.late.length + a.forfaits.length;
}

/** Pastille « Aujourd'hui » : ses lignes, une par une. @param {World} w @param {number} now @param {boolean} [apart] séances pas notées dépliées (« Une par une ») */
export const queueBadge = (w, now, apart = false) => linesCount(w, now, apart);

/** @returns {{ queue: number, activity: number }} */
export function useCoachBadges() {
  const w = useWorld();
  const now = useClock(w);
  const k = minuteOf(now), apart = useSplit();
  return useMemo(() => ({ queue: queueBadge(w, now, apart), activity: activityBadge(w, now) }), [w, k, apart]);
}
