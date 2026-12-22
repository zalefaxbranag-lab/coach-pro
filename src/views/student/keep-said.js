// @ts-check
/* Rien de ce que l'élève a dit ne se perd en quittant un formulaire (ELV-05) : une douleur à 9/10 posée puis « Retour », c'est une
   douleur dite. Le formulaire l'enregistre au moment où il disparaît, et le message permet de l'annuler. */
import { useEffect, useRef } from "../../lib/html.js";

/**
 * Appelle `keep` quand le formulaire disparaît (retour, onglet, feuille fermée, autre jour choisi), avec ses dernières réponses. À `keep`
 * de voir s'il reste quelque chose à garder. @param {() => void} keep
 */
export function useKeepSaid(keep) {
  const last = useRef(keep);
  last.current = keep;
  useEffect(() => () => last.current(), []);
}
