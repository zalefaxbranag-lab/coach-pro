// @ts-check
/**
 * L'élève a effacé son compte (deux téléphones reliés) : tout ce qui venait de son app s'en va aussi de chez son coach. Restent ce que
 * le coach avait écrit pour lui-même (nom, numéro, notes, étiquettes) et ses paiements, dont il a besoin pour ses comptes. Pur.
 */

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */

/** Cet élève a-t-il effacé son compte ? @param {Client|null|undefined} c */
export const isErased = c => !!c && typeof c.erasedAt === "number";

/** Sa fiche, réduite à ce que le coach garde. @param {Client} c @param {number} now @returns {Client} */
function bare(c, now) {
  /** @type {Client} */
  const n = {
    id: c.id, firstName: c.firstName, lastName: c.lastName, hue: c.hue, sex: "X", level: c.level,
    goal: { type: "remise_en_forme", label: "" }, since: c.since, timezone: c.timezone,
    status: "termine", endedBy: "eleve", endedAt: typeof c.endedAt === "number" && c.status === "termine" ? c.endedAt : now, erasedAt: now, programId: "",
    consent: { seances: true, forme: false, corps: false, nutrition: false, photos: false, cycle: "rien", grantedAt: now },
    health: { answers: {}, date: "", flagged: false, zones: [] }, billing: c.billing, notes: c.notes, tags: c.tags, weekly: c.weekly,
  };
  if (c.format) n.format = c.format;
  if (c.phone) n.phone = c.phone;
  return n;
}

/**
 * Retire de ce monde ce qui venait de cet élève. Le même monde s'il n'y a plus rien à retirer : elle se rejoue sans risque, sur chaque
 * appareil du coach. @param {World} w @param {string} cid @param {number} now quand le coach l'apprend @returns {World}
 */
export function eraseStudent(w, cid, now) {
  const c = w.clients.find(x => x && x.id === cid);
  if (!c) return w;
  /** @type {World} */
  let n = w;
  if (!isErased(c)) n = { ...n, clients: n.clients.map(x => (x === c ? bare(c, now) : x)) };
  for (const k of /** @type {const} */ (["programs", "messages", "checkins", "decisions"])) {
    const list = /** @type {any[]} */ (n[k]);
    if (Array.isArray(list) && list.some(x => x && x.clientId === cid)) n = { ...n, [k]: list.filter(x => !x || x.clientId !== cid) };
  }
  if (n.days && n.days[cid]) { const { [cid]: _, ...days } = n.days; n = { ...n, days }; }
  if (n.assistant && n.assistant[cid]) { const { [cid]: _, ...assistant } = n.assistant; n = { ...n, assistant }; }
  return n;
}
