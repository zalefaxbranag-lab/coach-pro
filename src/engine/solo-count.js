// @ts-check
/* Combien de séances dans un espace solo : à part de la réunion de deux historiques (solo-merge.js), pour l'accueil. Pur. */
import { countsForAgenda, hasCounted, visitsOf } from "./util.js";

/** Séances qui comptent dans l'historique d'un espace solo (ce qui serait perdu, ou réuni). @param {import("../lib/types.js").World|null|undefined} w */
export function soloSessions(w) {
  const l = w && Array.isArray(w.clients) ? w.clients : [], me = l.find(c => c && w && w.me && c.id === w.me.clientId) || l[0] || null;
  const days = (me && w && w.days && w.days[me.id]) || {};
  let n = 0;
  for (const k in days) if (hasCounted(days[k])) n += visitsOf(days[k]).filter(countsForAgenda).length;
  return n;
}
