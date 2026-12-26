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
import { Icon } from "../../ui/icons.js";
import { useReveal } from "../../ui/reveal.js";
import { consentReceipt, mealsWhat, scopeOf } from "./privacy-scopes.js";
import { NB } from "./settings-words.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("./privacy-scopes.js").ToggleScope} ToggleScope */

const WORDS = /** @type {Record<ToggleScope, [string, string]>} */ ({
  corps: ["pesée", "pesées"], forme: ["forme du jour", "formes du jour"], nutrition: ["repas", "repas"], photos: ["photo", "photos"],
});
/** Ce qui a été noté sans partage : des saisies (`n`), des habitudes cochées (`hab`), qui vont avec les repas, des mensurations (`tape`), avec le poids. @typedef {{ n: number, hab?: boolean, tape?: boolean }} Left */
/** Rien n'a été noté sans partage. @param {Left} left */
const none = left => !left.n && !left.hab && !left.tape;

/** « tes 21 pesées », « ta pesée », « tes 12 repas et tes habitudes » ; `me` : « mes 21 pesées », « ma pesée ». @param {ToggleScope} id @param {Left} left @param {boolean} [me] */
export function hiddenWords(id, { n, hab, tape }, me = false) {
  const [one, many] = WORDS[id], my = me ? "mes" : "tes";
  if (!n) return tape ? `${my} mensurations` : `${my} habitudes cochées`;
  const what = n > 1 ? `${my} ${n} ${many}` : id === "nutrition" ? `${me ? "mon" : "ton"} ${one}` : `${me ? "ma" : "ta"} ${one}`;
  return hab ? `${what} et ${my} habitudes` : tape ? `${what} et ${my} mensurations` : what;
}
/** @param {Left} left */
const several = left => left.n > 1 || !!left.hab || !!left.tape;

/** « 21 pesées notées », « 12 repas notés » ; des habitudes seules sont déjà « cochées ». @param {ToggleScope} id @param {Left} left */
const notedWord = (id, left) => (!left.n && !left.tape ? "" : id === "photos" ? (left.n > 1 ? "prises " : "prise ") : `noté${id === "nutrition" ? "" : "e"}${several(left) ? "s" : ""} `);
/** « Tes 21 pesées notées sans partage restent pour toi ». @param {ToggleScope} id @param {Left} left */
const stayWords = (id, left) => `${cap1(hiddenWords(id, left))} ${notedWord(id, left)}sans partage ${several(left) ? "restent" : "reste"} pour toi`;

/**
 * Reçu d'un partage redonné, avec ce qui reste privé ou devient visible.
 * @param {ToggleScope} id @param {Left} left saisies d'avant @param {boolean} all @param {string} coach @param {boolean} unreached @param {boolean} [habits] l'élève a des habitudes
 */
export function shareReceipt(id, left, all, coach, unreached, habits = false) {
  const base = consentReceipt(id, true, coach, unreached, habits);
  if (none(left)) return base;
  if (all) return unreached ? base : `${base.replace(/\.$/, "")}, ${left.hab || left.tape ? "ceux d'avant compris" : `avec ${hiddenWords(id, left)} d'avant`}.`;
  return `${base} ${stayWords(id, left)}.`;
}

/**
 * Partager un domaine, avec la question si des saisies ont été notées sans partage.
 * @param {{ w: World, me: Client|null, coach: string, unreached: boolean }} p
 * `hidden` : ce qui a été noté sans partage (`E.privateCount`, `E.privateHabits`, `E.privateMeasures`).
 * @returns {{ share: (id: ToggleScope) => void, hidden: (id: ToggleScope) => Left, showAll: (id: ToggleScope) => void, sheet: any }}
 */
export function useShare({ w, me, coach, unreached }) {
  const toast = useToast();
  const [ask, setAsk] = useState(/** @type {{ id: ToggleScope, left: Left }|null} */ (null));
  const habits = E.habitsOf(me).length > 0;
  /** @param {ToggleScope} id @returns {Left} */
  const hidden = id => {
    if (!me) return { n: 0 };
    const days = E.daysOf(w, me.id), t = Date.now();
    return { n: E.privateCount(me, days, id, t), hab: id === "nutrition" && E.privateHabits(me, days, t) > 0, tape: id === "corps" && E.privateMeasures(me, days, t) > 0 };
  };
  /** @param {ToggleScope} id @param {Left} left @param {boolean} all */
  const apply = (id, left, all) => {
    if (!me) return;
    const t = Date.now();
    setAsk(null);
    const token = store.update(`Partage : ${scopeOf(id).title.toLowerCase()}`, x => E.setConsent(x, { clientId: me.id, scope: id, value: true, ...(all ? { past: "tout" } : {}) }, t));
    if (!token) return;
    haptic("ok");
    toast(shareReceipt(id, left, all, coach, unreached, habits), { icon: "eye", undo: () => store.revert(token) });
  };
  const share = (/** @type {ToggleScope} */ id) => { const left = hidden(id); if (none(left)) apply(id, left, false); else setAsk({ id, left }); };
  const left = ask ? ask.left : { n: 0 }, many = several(left);
  // Partagé un temps, puis coupé : ce qui était visible alors le redevient, le dire aussi.
  const had = !!ask && !!me ? E.daysOf(w, me.id) : null;
  const before = !!ask && !!me && !!had && (E.hiddenCount(me, had, ask.id) > left.n || (!!left.hab && E.hiddenHabits(me, had) > E.privateHabits(me, had, Date.now()))
    || (!!left.tape && E.hiddenMeasures(me, had) > E.privateMeasures(me, had, Date.now())));
  const sheet = html`<${Sheet} open=${!!ask} onClose=${() => setAsk(null)} title="Et ce que tu as déjà noté ?">
    ${ask && html`<p class="sub sc-sheet-lead">${`${coach} ${unreached ? "verrait" : "verra"} ${scopeOf(ask.id, habits).noun} à partir de maintenant${before ? ", et de nouveau ce que tu partageais avant" : ""}. Tu as aussi ${
      [left.n ? `${left.n} ${WORDS[ask.id][left.n > 1 ? 1 : 0]} ${notedWord(ask.id, { n: left.n }).trim()}` : "", left.hab ? "des habitudes cochées" : "", left.tape ? `des mensurations${left.n ? "" : " notées"}` : ""].filter(Boolean).join(" et ")} sans partage.`}</p>
    <div class="stack" style="--gap:10px">
      <button type="button" class="sc-opt" onClick=${() => apply(ask.id, left, false)}>
        <span class="sc-opt-t">Seulement la suite</span>
        <span class="sc-opt-s">${`${stayWords(ask.id, left)}.`}</span>
      </button>
      <button type="button" class="sc-opt" onClick=${() => apply(ask.id, left, true)}>
        <span class="sc-opt-t">${`Montrer aussi ${hiddenWords(ask.id, left, true)}`}</span>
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
 * @param {{ id: ToggleScope, left: Left, coach: string, onShow: () => void }} p
 */
export function StillPrivate({ id, left, coach, onShow }) {
  if (none(left)) return null;
  return html`<div class="sc-still"><span>${`${stayWords(id, left)}${NB}: ${coach} ne ${several(left) ? "les" : id === "nutrition" ? "le" : "la"} voit pas.`}</span>
    <button type="button" class="link" onClick=${onShow}>${`Montrer aussi ${hiddenWords(id, left, true)}`}</button></div>`;
}

/**
 * Après un premier repas noté, une seule fois : le montrer à son coach ? Rien n'est coché d'avance (`E.shareOpen`) ; « Garder pour moi »
 * se retient, et la question ne revient pas. Dans l'onglet Nutrition et sous « Ma journée », là où le repas vient d'être noté : elle vient
 * se mettre sous les yeux. @param {{ w: World, me: Client, coach: string }} p
 */
export function MealsAsk({ w, me, coach }) {
  const toast = useToast(), share = useShare({ w, me, coach, unreached: false });
  const n = Object.values(E.daysOf(w, me.id) || {}).reduce((k, d) => k + E.mealsOf(d).length, 0); // jamais partagés : tous
  const box = useReveal(n > 0, { atMount: false });
  if (!n) return null;
  const keep = () => {
    const token = store.update("Repas gardés pour soi", x => E.setConsent(x, { clientId: me.id, scope: "nutrition", value: false, said: true }, Date.now()));
    if (!token) return;
    haptic("tick");
    toast(`${coach} ne voit pas tes repas. Tu changes d'avis dans « Mes réglages ».`, { icon: "lock", undo: () => store.revert(token) });
  };
  return html`<section ref=${box} class="nu-offer" aria-label="Qui voit tes repas">
    <div class="nu-offer-h"><${Icon} name="eye" size=${20} /><b>${`Montrer tes repas à ${coach}${NB}?`}</b></div>
    <p>${`${mealsWhat(E.nutritionModeOf(me), E.habitsOf(me).length > 0)}${n > 1 ? ` Les ${n} déjà notés aussi.` : ""}`}</p>
    <div class="nu-offer-a"><${Button} kind="secondary" onClick=${keep}>Garder pour moi<//><${Button} kind="soft" onClick=${() => share.showAll("nutrition")}>Montrer<//></div>
  </section>`;
}
