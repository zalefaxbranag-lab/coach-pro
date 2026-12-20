// @ts-check
/* Pastilles des onglets du coach. Chaque pastille compte exactement ce que son écran annonce :
   - « À traiter » : les sujets du sous-titre de la file (« 9 sujets · environ 16 min »), bilans en attente compris ;
   - « Activité » : les « À faire » de l'écran Activité (paiements en retard, forfaits à renouveler). Les autres cartes
     « activite » de la file (arrivée d'un élève, fin de programme, absence, départ) restent dans la file « À traiter » :
     elles n'apparaissent pas sur l'écran Activité, donc elles ne comptent pas dans sa pastille. */
import { useMemo } from "../../lib/html.js";
import { useWorld } from "../../lib/store.js";
import { useClock, queueOf, pendingOf, minuteOf } from "./queue-data.js";
import { effortOf } from "./queue-logic.js";
import { activityOf } from "./activity-data.js";

/** @typedef {import("../../lib/types.js").World} World */

/** Pastille « Activité » : la même somme que le titre « À faire » de l'écran Activité. @param {World} w @param {number} now */
export function activityBadge(w, now) {
  const a = activityOf(w, now);
  return a.late.length + a.forfaits.length;
}

/** Pastille « À traiter » : les sujets annoncés en tête de la file. @param {World} w @param {number} now */
export function queueBadge(w, now) {
  return effortOf(queueOf(w, now), pendingOf(w, now).length).subjects;
}

/** @returns {{ queue: number, activity: number }} */
export function useCoachBadges() {
  const w = useWorld();
  const now = useClock(w);
  const k = minuteOf(now);
  return useMemo(() => ({ queue: queueBadge(w, now), activity: activityBadge(w, now) }), [w, k]);
}
