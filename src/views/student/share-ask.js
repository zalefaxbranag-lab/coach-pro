// @ts-check
/* Redonner un partage (VE-10) : avant de montrer quoi que ce soit, dire ce qui deviendrait visible, avec le nombre
   (« Montrer aussi mes 21 pesées »), et laisser le choix de ne montrer que la suite. Rien de noté sans partage : pas de
   question. Une seule feuille pour Confidentialité et la carte Repas d'Aujourd'hui. Les phrases restent vraies sur le
   téléphone d'un élève invité, d'où rien ne part (EQ-15). */
import { html, useState } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import * as E from "../../engine/index.js";
import { Button } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { useToast } from "../../ui/screen.js";
import { consentReceipt, scopeOf } from "./privacy-scopes.js";
import { NB } from "./settings-words.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("./privacy-scopes.js").ToggleScope} ToggleScope */

const WORDS = /** @type {Record<ToggleScope, [string, string]>} */ ({
  corps: ["pesée", "pesées"], forme: ["forme du jour", "formes du jour"], nutrition: ["repas", "repas"], photos: ["photo", "photos"],
});
/** « tes 21 pesées », « ta pesée » ; `me` : « mes 21 pesées », « ma pesée ». @param {ToggleScope} id @param {number} n @param {boolean} [me] */
export function hiddenWords(id, n, me = false) {
  const [one, many] = WORDS[id];
  if (n > 1) return `${me ? "mes" : "tes"} ${n} ${many}`;
  return id === "nutrition" ? `${me ? "mon" : "ton"} ${one}` : `${me ? "ma" : "ta"} ${one}`;
}

/** « 21 pesées notées », « 12 repas notés ». @param {ToggleScope} id @param {number} n */
const notedWord = (id, n) => (id === "photos" ? (n > 1 ? "prises" : "prise") : `noté${id === "nutrition" ? "" : "e"}${n > 1 ? "s" : ""}`);

/**
 * Reçu d'un partage redonné, avec ce qui reste privé ou devient visible.
 * @param {ToggleScope} id @param {number} n saisies d'avant @param {boolean} all @param {string} coach @param {boolean} unreached
 */
export function shareReceipt(id, n, all, coach, unreached) {
  const base = consentReceipt(id, true, coach, unreached);
  if (!n) return base;
  const w = hiddenWords(id, n), what = `${w[0].toUpperCase()}${w.slice(1)}`, many = n > 1;
  if (all) return unreached ? base : `${base.replace(/\.$/, "")}, avec ${w} d'avant.`;
  return `${base} ${what} ${notedWord(id, n)} sans partage ${many ? "restent" : "reste"} pour toi.`;
}

/**
 * Partager un domaine, avec la question si des saisies ont été notées sans partage.
 * @param {{ w: World, me: Client|null, coach: string, unreached: boolean }} p
 * `hidden` : saisies notées sans partage (`E.privateCount`).
 * @returns {{ share: (id: ToggleScope) => void, hidden: (id: ToggleScope) => number, showAll: (id: ToggleScope) => void, sheet: any }}
 */
export function useShare({ w, me, coach, unreached }) {
  const toast = useToast();
  const [ask, setAsk] = useState(/** @type {{ id: ToggleScope, n: number }|null} */ (null));
  const hidden = (/** @type {ToggleScope} */ id) => (me ? E.privateCount(me, E.daysOf(w, me.id), id, Date.now()) : 0);
  /** @param {ToggleScope} id @param {number} n @param {boolean} all */
  const apply = (id, n, all) => {
    if (!me) return;
    const t = Date.now();
    setAsk(null);
    const token = store.update(`Partage : ${scopeOf(id).title.toLowerCase()}`, x => E.setConsent(x, { clientId: me.id, scope: id, value: true, ...(all ? { past: "tout" } : {}) }, t));
    if (!token) return;
    haptic("ok");
    toast(shareReceipt(id, n, all, coach, unreached), { icon: "eye", undo: () => store.revert(token) });
  };
  const share = (/** @type {ToggleScope} */ id) => { const n = hidden(id); if (n) setAsk({ id, n }); else apply(id, 0, false); };
  const many = !!ask && ask.n > 1;
  // Partagé un temps, puis coupé : ce qui était visible alors le redevient, le dire aussi.
  const before = !!ask && !!me && E.hiddenCount(me, E.daysOf(w, me.id), ask.id) > ask.n;
  const sheet = html`<${Sheet} open=${!!ask} onClose=${() => setAsk(null)} title="Et ce que tu as déjà noté ?">
    ${ask && html`<p class="sub sc-sheet-lead">${`${coach} ${unreached ? "verrait" : "verra"} ${scopeOf(ask.id).noun} à partir de maintenant${before ? ", et de nouveau ce que tu partageais avant" : ""}. Tu as aussi ${ask.n} ${WORDS[ask.id][many ? 1 : 0]} ${notedWord(ask.id, ask.n)} sans partage.`}</p>
    <div class="stack" style="--gap:10px">
      <button type="button" class="sc-opt" onClick=${() => apply(ask.id, ask.n, false)}>
        <span class="sc-opt-t">Seulement la suite</span>
        <span class="sc-opt-s">${`${cap1(hiddenWords(ask.id, ask.n))} ${notedWord(ask.id, ask.n)} sans partage ${many ? "restent" : "reste"} pour toi.`}</span>
      </button>
      <button type="button" class="sc-opt" onClick=${() => apply(ask.id, ask.n, true)}>
        <span class="sc-opt-t">${`Montrer aussi ${hiddenWords(ask.id, ask.n, true)}`}</span>
        <span class="sc-opt-s">${`${coach} ${unreached ? "les verrait" : "les verra"} avec ${many ? "leurs dates" : "sa date"}.`.replace(/ les verra(it)? avec sa date/, (m, c) => ` ${ask.id === "nutrition" ? "le" : "la"} verra${c || ""} avec sa date`)}</span>
      </button>
      <${Button} kind="ghost" block onClick=${() => setAsk(null)}>Annuler<//>
    </div>`}
  <//>`;
  return { share, hidden, showAll: id => apply(id, hidden(id), true), sheet };
}
/** @param {string} s */
const cap1 = s => s[0].toUpperCase() + s.slice(1);

/**
 * Sous un partage redonné « seulement la suite » : ce qui reste privé, et le geste pour le montrer aussi.
 * @param {{ id: ToggleScope, n: number, coach: string, onShow: () => void }} p
 */
export function StillPrivate({ id, n, coach, onShow }) {
  if (!n) return null;
  return html`<div class="sc-still"><span>${`${cap1(hiddenWords(id, n))} ${notedWord(id, n)} sans partage ${n > 1 ? "restent" : "reste"} pour toi${NB}: ${coach} ne ${n > 1 ? "les" : id === "nutrition" ? "le" : "la"} voit pas.`}</span>
    <button type="button" class="link" onClick=${onShow}>${`Montrer aussi ${hiddenWords(id, n, true)}`}</button></div>`;
}
