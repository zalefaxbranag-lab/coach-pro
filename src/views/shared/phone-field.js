// @ts-check
/* Champ « Téléphone (facultatif) », le même partout (fiche d'un élève, invitation, profil du coach). L'erreur attend qu'on
   ait quitté le champ, ou qu'on enregistre (`strict`) : jamais pendant la frappe. */
import { html, useState } from "../../lib/html.js";
import { phoneTz } from "../../lib/dates.js";
import { phoneExample, phoneOk, showPhone } from "../../lib/phone.js";
import { Field, Input } from "../../ui/components.js";

/** Ce qui ne peut pas se composer (chaque numéro d'un seul tenant). */
export const PHONE_ERROR = `Vérifie ce numéro : ${showPhone("0612345678")}, ou ${showPhone("+41791234567")} avec l'indicatif du pays.`;

/** @param {{ value: string, onInput: (v: string) => void, hint: string, strict?: boolean, autoComplete?: string, onEnter?: () => void }} p */
export function PhoneField({ value, onInput, hint, strict = false, autoComplete = "off", onEnter }) {
  const [left, setLeft] = useState(false);
  return html`<${Field} label="Téléphone (facultatif)" hint=${hint} error=${(left || strict) && !phoneOk(value) ? PHONE_ERROR : null}>
    <${Input} type="tel" inputMode="tel" value=${value} onInput=${onInput} onBlur=${() => setLeft(true)} onEnter=${onEnter} maxLength=${30}
      placeholder=${phoneExample(phoneTz())} autoComplete=${autoComplete} enterKeyHint="done" />
  <//>`;
}
