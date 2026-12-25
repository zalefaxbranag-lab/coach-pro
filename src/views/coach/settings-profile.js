// @ts-check
/* Profil du coach : prénom, nom, téléphone et carte professionnelle (facultatifs ; la carte n'est pas vérifiée). Le
   nom, la couleur et le numéro sont aussi gardés pour la démo (régénérée chaque jour à ce nom). */
import { html, useSeeded } from "../../lib/html.js";
import { mots } from "../../lib/elision.js";
import { store } from "../../lib/store.js";
import * as E from "../../engine/index.js";
import { clean } from "../../lib/format.js";
import { cleanPhone, isFictional, ownPhone, phoneOf, phoneOk, showPhone } from "../../lib/phone.js";
import { haptic } from "../../lib/haptics.js";
import { Sheet } from "../../ui/sheet.js";
import { Button, Field, Input } from "../../ui/components.js";
import { useToast } from "../../ui/screen.js";
import { demoProfile, saveDemoProfile } from "../shared/spaces.js";
import { PhoneField } from "../shared/phone-field.js";
import { nb } from "./activity-data.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Coach} Coach */

/**
 * Change le profil du coach (commande du moteur) et garde le nom, la couleur et le numéro pour les prochaines démos.
 * Renvoie le jeton d'annulation (annuler restaure aussi le profil de démo), ou null si rien n'a changé.
 * @param {string} label @param {{ firstName?: string, lastName?: string, color?: string, word?: 'élève'|'client'|'athlète', proCard?: string, phone?: string|null, hello?: string|null }} patch
 * @returns {null|(() => boolean)}
 */
export function updateCoach(label, patch) {
  const before = store.get().coach;
  if (!before) return null;
  const same = Object.entries(patch).every(([k, v]) => (k === "color" ? (before.brand?.color || "").toLowerCase() === String(v).toLowerCase()
    : k === "phone" ? phoneOf(before) === v : /** @type {any} */ (before)[k] === v));
  if (same) return null;
  const now = Date.now();
  const token = store.update(label, w => E.setCoach(w, patch, now));
  if (!token) return null;
  const demo = store.ns === "demo";
  const prev = demo ? demoProfile() : null;
  if (demo && (patch.firstName !== undefined || patch.lastName !== undefined || patch.color !== undefined || patch.phone !== undefined) && token.coach) {
    const c = token.coach, mine = ownPhone(c);
    saveDemoProfile({ firstName: clean(c.firstName, 30), lastName: clean(c.lastName, 30), color: c.brand?.color || "", ...(mine ? { phone: mine } : {}) });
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
  const [first, setFirst] = useSeeded(open, () => coach.firstName || "");
  const [last, setLast] = useSeeded(open, () => coach.lastName || "");
  const [card, setCard] = useSeeded(open, () => coach.proCard || "");
  const [phone, setPhone] = useSeeded(open, () => showPhone(ownPhone(coach)));
  const [tried, setTried] = useSeeded(open, () => false);
  const [error, setError] = useSeeded(open, () => "");
  const save = () => {
    const f = clean(first, 40);
    if (!f) { setError(nb(`Ton prénom est nécessaire : tes ${mots(coach.word)} le voient partout.`)); return; }
    if (!phoneOk(phone)) { setTried(true); return; }
    const l = clean(last, 60), mine = cleanPhone(phone), was = phoneOf(coach);
    // Champ vide : la coach de la démo garde son numéro fictif ; à ton nom, il s'en va.
    const next = !mine && isFictional(was) && f === coach.firstName && l === (coach.lastName || "") ? was : mine;
    const undo = updateCoach("Profil", { firstName: f, lastName: l, proCard: clean(card, 40), ...(next === was ? {} : { phone: next }) });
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
      <${PhoneField} value=${phone} onInput=${setPhone} strict=${tried} autoComplete="tel" hint=${nb(`Tes ${mots(coach.word)} le voient, pour t'appeler ou t'écrire d'un geste. Il part avec tes prochaines invitations.`)} />
      <${Field} label="Carte professionnelle (facultative)" hint="Le numéro de ta carte d'éducateur sportif. Élan ne le vérifie pas.">
        <${Input} value=${card} onInput=${setCard} maxLength=${40} placeholder="Ex. 07514ED0123" enterKeyHint="done" onEnter=${save} />
      <//>
    </div>
  <//>`;
}
