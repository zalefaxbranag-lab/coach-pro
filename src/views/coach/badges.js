// @ts-check
/* Pastilles des onglets du coach : nombre de cartes « À traiter » et de cartes « Activité » (paiements, forfaits). */
import { useMemo } from "../../lib/html.js";
import { useWorld } from "../../lib/store.js";
import { useClock, queueOf, minuteOf } from "./queue-data.js";

/** @returns {{ queue: number, activity: number }} */
export function useCoachBadges() {
  const w = useWorld();
  const now = useClock(w);
  const k = minuteOf(now);
  return useMemo(() => {
    const q = queueOf(w, now);
    return { queue: q.length, activity: q.filter(c => c.type === "activite").length };
  }, [w, k]);
}
