// @ts-check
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
