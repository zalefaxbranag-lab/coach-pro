// @ts-check
/**
 * Un vrai suivi, relié d'un téléphone à l'autre (src/sync/) : l'espace d'un coach (« pro ») ou celui de son élève (« suivi »). Ce que
 * l'un écrit arrive chez l'autre.
 * @param {import("../lib/types.js").World|null|undefined} w
 */
export const linked = w => !!w && (w.ns === "pro" || w.ns === "suivi");

/**
 * Le coach reçoit-il ce que l'élève note dans ce monde ? Oui quand son espace vit dans ce même monde : la démo
 * partagée (Julie, ou un lien d'invitation ouvert là où il a été créé). Non sur le téléphone d'un élève invité (élève
 * courant `inv-…`, monde fabriqué par src/views/shared/invite-link.js) : en V1, rien ne passe d'un appareil à l'autre,
 * le coach garde son dossier sur son propre appareil. Le moteur s'en sert pour ne jamais écrire « Alerte transmise »
 * là où rien ne part ; les vues, via src/views/shared/spaces.js et src/views/student/coach-reach.js.
 * @param {import("../lib/types.js").World|null|undefined} w
 */
export function coachOnDevice(w) {
  if (!w || !w.coach || !w.me || !Array.isArray(w.clients)) return false;
  const id = w.me.clientId;
  return typeof id === "string" && w.clients.some(c => c && c.id === id) && !id.startsWith("inv-");
}

/**
 * Téléphone d'un élève arrivé par un lien (élève courant `inv-…`) : ce qu'il note y reste, le coach ne le reçoit pas.
 * Plus étroit que `!coachOnDevice` : un monde sans élève courant (espace coach seul, tests) n'est pas un téléphone
 * d'élève invité.
 * @param {import("../lib/types.js").World|null|undefined} w
 */
export const invitedPhone = w => !!(w && w.me && typeof w.me.clientId === "string" && w.me.clientId.startsWith("inv-"));

/**
 * L'app de cet élève vit-elle sur un AUTRE appareil que celui du coach ? Élève invité depuis cet espace dont l'invitation n'est
 * pas encore ouverte (seul le lien est parti), ou que le coach a déclaré « a commencé » (`invite.away`) : ce que le coach
 * écrit ici n'y arrive pas, et ce que l'élève note n'arrive pas ici. L'app ne dit donc ni « envoyé », ni « n'a rien noté »,
 * et ne juge aucune semaine. Non pour les élèves de la démo, une arrivée simulée, un lien ouvert sur cet appareil, ni dans un vrai
 * suivi (`linked`) : là, tout passe d'un téléphone à l'autre.
 * @param {import("../lib/types.js").World|null|undefined} w @param {import("../lib/types.js").Client|null|undefined} c
 */
export const studentAway = (w, c) => !!w && !linked(w) && !!c && !!c.invite && (c.invite.away === true || (typeof c.invite.joinedAt !== "number" && c.invite.sentAt >= w.createdAt));

/**
 * Ses séances se font-elles là où ce monde ne les voit pas ? App sur un autre téléphone et séances sans le coach (à distance,
 * hybride). En présentiel, c'est le coach qui les note ici : sa semaine et son état restent justes.
 * @param {import("../lib/types.js").World|null|undefined} w @param {import("../lib/types.js").Client|null|undefined} c
 */
export const sessionsUnseen = (w, c) => studentAway(w, c) && !!c && c.format !== "presentiel";
