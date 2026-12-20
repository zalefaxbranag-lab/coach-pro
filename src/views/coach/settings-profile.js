// @ts-check
/* Profil du coach : prénom, nom et carte professionnelle (facultative, non vérifiée en démo). Le nom et la couleur sont
   aussi gardés pour la démo (régénérée chaque jour à ce nom). */
import { html, useState, useEffect } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import * as E from "../../engine/index.js";
import { clean } from "../../lib/format.js";
import { haptic } from "../../lib/haptics.js";
import { Sheet } from "../../ui/sheet.js";
import { Button, Field, Input } from "../../ui/components.js";
import { useToast } from "../../ui/screen.js";
import { demoProfile, saveDemoProfile } from "../shared/spaces.js";
import { nb } from "./activity-data.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Coach} Coach */

/**
 * Change le profil du coach (commande du moteur) et garde le nom et la couleur pour les prochaines démos.
 * Renvoie le jeton d'annulation (annuler restaure aussi le profil de démo), ou null si rien n'a changé.
 * @param {string} label @param {{ firstName?: string, lastName?: string, color?: string, word?: 'élève'|'client'|'athlète', proCard?: string }} patch
 * @returns {null|(() => boolean)}
 */
export function updateCoach(label, patch) {
  const before = store.get().coach;
  if (!before) return null;
  const same = Object.entries(patch).every(([k, v]) => (k === "color" ? (before.brand?.color || "").toLowerCase() === String(v).toLowerCase() : /** @type {any} */ (before)[k] === v));
  if (same) return null;
  const now = Date.now();
  const token = store.update(label, w => E.setCoach(w, patch, now));
  if (!token) return null;
  const demo = store.ns === "demo";
  const prev = demo ? demoProfile() : null;
  if (demo && (patch.firstName !== undefined || patch.lastName !== undefined || patch.color !== undefined) && token.coach) {
    const c = token.coach;
    saveDemoProfile({ firstName: clean(c.firstName, 30), lastName: clean(c.lastName, 30), color: c.brand?.color || "" });
  }
  return () => {
    const ok = store.revert(token);
    if (ok && demo) saveDemoProfile(prev);
    return ok;
  };
}

/** @param {{ open: boolean, onClose: () => void, coach: Coach }} props */
export function ProfileSheet({ open, onClose, coach }) {
  const toast = useToast();
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [card, setCard] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    setFirst(coach.firstName || ""); setLast(coach.lastName || ""); setCard(coach.proCard || ""); setError("");
  }, [open]);
  const save = () => {
    const f = clean(first, 40);
    if (!f) { setError(nb("Ton prénom est nécessaire : tes élèves le voient partout.")); return; }
    const undo = updateCoach("Profil", { firstName: f, lastName: clean(last, 60), proCard: clean(card, 40) });
    onClose();
    if (!undo) return;
    haptic("success");
    toast("Profil enregistré.", { tone: "ok", undo });
  };
  return html`<${Sheet} open=${open} onClose=${onClose} title="Mon profil"
    footer=${html`<${Button} kind="secondary" onClick=${onClose}>Annuler<//><${Button} kind="primary" icon="check" onClick=${save}>Enregistrer<//>`}>
    <div class="stack" style="--gap:16px">
      <div class="grid2">
        <${Field} label="Prénom" error=${error}><${Input} value=${first} onInput=${v => { setFirst(v); setError(""); }} maxLength=${40} autoComplete="given-name" enterKeyHint="next" /><//>
        <${Field} label="Nom"><${Input} value=${last} onInput=${setLast} maxLength=${60} autoComplete="family-name" enterKeyHint="next" /><//>
      </div>
      <${Field} label="Carte professionnelle (facultatif)" hint="Numéro de ta carte d'éducateur sportif. En démo, il n'est pas vérifié.">
        <${Input} value=${card} onInput=${setCard} maxLength=${40} placeholder="Ex. 07514ED0123" enterKeyHint="done" onEnter=${save} />
      <//>
    </div>
  <//>`;
}
