// @ts-check
/* « Voir ce que reçoit {Prénom} » : l'accueil de l'élève, le vrai, dans une feuille par-dessus l'invitation (écran du
   téléphone de l'élève, à sa taille). On en sort d'un geste : « Fermer l'aperçu », la croix, Échap, le fond, ou le
   geste retour du téléphone (la feuille se ferme, l'écran ne change pas). L'invitation (QR, lien, message) reste là,
   intacte, en dessous. L'élève montré dans l'espace élève de la démo est remis comme avant à la fermeture. */
import { html, useEffect, useRef } from "../../lib/html.js";
import { MemoryNav } from "../../lib/nav.js";
import { store, useWorld } from "../../lib/store.js";
import { Screen } from "../../ui/screen.js";
import { Sheet } from "../../ui/sheet.js";
import { Button, ErrorBoundary } from "../../ui/components.js";
import { StudentShell } from "../student/shell.js";
import { pickStudent } from "../shared/demo-bar.js";

/**
 * @param {{ open: boolean, clientId: string, who: string, onClose: () => void }} props who : prénom, ou « ton élève »
 */
export function InvitePeek({ open, clientId, who, onClose }) {
  const w = useWorld();
  /** Élève affiché avant l'aperçu, remis à la fermeture. */
  const before = useRef(/** @type {string|null} */ (null));
  useEffect(() => {
    if (!open) return undefined;
    const cur = store.get().me ? store.get().me.clientId : null;
    before.current = cur && cur !== clientId ? cur : null;
    if (cur !== clientId) pickStudent(clientId);
    return () => {
      const back = before.current;
      before.current = null;
      const x = store.get();
      if (back && x.me && x.me.clientId === clientId && x.clients.some(c => c && c.id === back)) pickStudent(back);
    };
  }, [open, clientId]);
  const ready = !!w.me && w.me.clientId === clientId;
  return html`<${Sheet} open=${open} onClose=${onClose} size="full" title=${`Ce que reçoit ${who}`} closeLabel="Fermer l'aperçu"
      footer=${html`<${Button} kind="secondary" icon="arrow-left" onClick=${onClose}>Fermer l'aperçu<//>`}>
    <div class="cc-peek">
      <p class="xs muted cc-peek-lead">Son écran quand le lien s'ouvre, en vrai.</p>
      <div class="cc-peek-frame">
        ${ready && html`<${Screen}>
          <${MemoryNav} start="/eleve">
            <${ErrorBoundary} where="apercu:eleve"><${StudentShell} base="/eleve" mode="demo" /><//>
          <//>
        <//>`}
      </div>
    </div>
  <//>`;
}
