// @ts-check
/* « Aujourd'hui » d'un compte tout neuf : trois pas qui se cochent tout seuls, et un seul bouton, celui du pas du moment.
   L'écran laisse la place à la file dès qu'une personne invitée est arrivée. */
import { html } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { fmtAgo } from "../../lib/dates.js";
import { mots, tonMot } from "../../lib/elision.js";
import { shownName, programFor } from "../../engine/index.js";
import { Button } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { invitePending } from "./activity-data.js";
import { sentWords, toSendOf } from "./invite-data.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */

/**
 * Où en est un compte neuf : personne n'est encore arrivé. null dès qu'une personne suivie l'a été (même en pause ou partie) :
 * c'est le quotidien qui commence.
 * @param {World} w @returns {{ people: Client[], bare: Client[], unsent: Client[] }|null}
 */
export function startOf(w) {
  const all = (w.clients || []).filter(Boolean);
  if (all.some(c => !invitePending(w, c))) return null;
  return { people: all, bare: all.filter(c => !programFor(w, c.id) && !c.nextProgram), unsent: toSendOf(w) };
}

/** Combien des trois pas sont faits : l'anneau à droite du bonjour. @param {{ people: Client[], bare: Client[], unsent: Client[] }} start */
export const stepsDone = ({ people, bare, unsent }) => (people.length ? 1 + Number(!bare.length) + Number(!unsent.length) : 0);

/** « Julie », « Julie et 2 autres », « Ton élève ». @param {World} w @param {Client[]} list */
const who = (w, list) => {
  const first = (list[0] && shownName(w, list[0].id)) || tonMot(w), more = list.length - 1;
  return `${first.charAt(0).toUpperCase()}${first.slice(1)}${more > 0 ? ` et ${more} ${more > 1 ? "autres" : "autre"}` : ""}`;
};

/** @param {{ w: World, now: number, base: string, start: { people: Client[], bare: Client[], unsent: Client[] } }} props */
export function StartSteps({ w, now, base, start }) {
  const nav = useNav();
  const { people, bare, unsent } = start, word = (w.coach && w.coach.word) || "élève", many = people.length > 1;
  const to = (/** @type {string} */ path) => () => { haptic("tap"); nav.go(`${base}${path}`); };
  const pick = (/** @type {Client} */ c) => `/programmes?pour=${encodeURIComponent(c.id)}`;
  const send = (/** @type {Client[]} */ list) => (list.length > 1 ? "/inviter?envoyer=1" : `/inviter?eleve=${encodeURIComponent(list[0].id)}`);
  const last = people.map(c => c.invite).filter(i => i && Number(i.sentAt) > 0).sort((a, b) => Number(b?.sentAt) - Number(a?.sentAt))[0];
  const steps = [
    { label: `Ajoute ton premier ${word}`, done: people.length > 0, said: many ? `${people.length} ${mots(word)} dans ta liste` : people.length ? `${who(w, people)} est dans ta liste` : "",
      hint: "Un prénom suffit pour commencer.", icon: "user-plus", act: `Ajouter un ${word}`, go: "/inviter" },
    { label: many ? "Donne-leur un programme" : "Donne-lui un programme", done: people.length > 0 && !bare.length, said: many ? "Chaque programme est choisi" : (programFor(w, people[0]?.id || "") || { name: "" }).name,
      hint: people.length ? (bare.length > 1 ? `${bare.length} n'en ont pas encore.` : `${who(w, bare)} n'en a pas encore.`) : "Un modèle prêt, ou le tien.", icon: "clipboard-list", act: "Choisir un programme", go: bare.length ? pick(bare[0]) : "/programmes" },
    { label: many ? "Envoie-leur leur lien" : "Envoie-lui son lien", done: people.length > 0 && !unsent.length, said: last ? `${sentWords(last)} ${fmtAgo(Number(last.sentAt), now)}` : "Envoyé",
      hint: "Par WhatsApp, par SMS, ou à scanner.", icon: "send", act: unsent.length > 1 ? "Envoyer les liens" : "Envoyer son lien", go: unsent.length ? send(unsent) : "/inviter" },
  ];
  const at = steps.findIndex(s => !s.done);
  return html`<div class="ca-start">
    <ol class="card ca-steps">
      ${steps.map((s, i) => html`<li key=${i} class=${s.done ? "done" : i === at ? "now" : ""} aria-current=${i === at ? "step" : undefined}>
        <span class="ca-step-n" aria-hidden="true">${s.done ? html`<${Icon} name="check" />` : i + 1}</span>
        <span class="grow stack" style="--gap:2px"><span class="ca-step-t">${s.label}${s.done && html`<span class="sr-only"> : fait</span>`}</span>
          ${(s.done ? s.said : i === at && s.hint) && html`<span class="small sub wrap-any">${s.done ? s.said : s.hint}</span>`}</span>
      </li>`)}
    </ol>
    ${at >= 0 ? html`<${Button} kind="primary" size="l" block icon=${steps[at].icon} onClick=${to(steps[at].go)}>${steps[at].act}<//>`
      : html`<${Button} kind="secondary" size="l" block icon="send" onClick=${to(many ? "/eleves" : send(people))}>${many ? `Voir mes ${mots(word)}` : "Revoir son lien"}<//>`}
  </div>`;
}

/** La phrase sous « Bonjour Léa » tant que personne n'est arrivé. @param {World} w @param {{ people: Client[], bare: Client[], unsent: Client[] }} start */
export function startLine(w, { people, bare, unsent }) {
  if (!people.length) return "Trois étapes pour commencer.";
  if (bare.length || unsent.length) return bare.length && unsent.length ? "Encore deux étapes." : "Plus qu'une étape.";
  return people.length > 1 ? "Personne n'a encore ouvert son lien." : `${who(w, people)} n'a pas encore ouvert son lien.`;
}
