// @ts-check
/* Fiche élève : « Habitudes ». Le coach choisit ce que l'élève coche chaque jour (huit au plus), et voit les sept derniers jours de
   chacune. L'élève les lit dans son fil ; une invitation pas encore ouverte les emporte dans son lien. */
import { html, useState } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { addDays, dayName, weekday } from "../../lib/dates.js";
import { cap, plural } from "../../lib/format.js";
import { isLinked } from "../../lib/link.js";
import { tonMot } from "../../lib/elision.js";
import * as E from "../../engine/index.js";
import { Button, Notice } from "../../ui/components.js";
import { useToast } from "../../ui/screen.js";
import { HabitsSheet } from "../shared/habits-edit.js";
import { willRead } from "./away.js";
import { deNom } from "./queue-logic.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */

/** Ce que le coach lit d'une habitude. @param {{ done: number, ever: boolean }} h */
export const habitLine = h => (h.done ? `${plural(h.done, "jour coché", "jours cochés")} sur les 7 derniers` : h.ever ? "Pas cochée ces 7 derniers jours" : "Pas encore cochée");

/** Les sept derniers jours d'une habitude, d'un coup d'œil : du plus ancien à aujourd'hui. @param {{ days: boolean[], today: string, label: string }} p */
function Week({ days, today, label }) {
  return html`<span class="ca-hab-days" role="img" aria-label=${label}>${days.map((on, i) => html`<i key=${i} class=${`${on ? "on" : ""}${i === 6 ? " now" : ""}`}
    title=${dayName(weekday(addDays(today, i - 6)))} aria-hidden="true"></i>`)}</span>`;
}

/**
 * Ce que fait l'enregistrement, dit avant. `sent` : le lien est déjà parti ; en démo il garde l'ancienne liste, dans un vrai espace il
 * suit tout seul.
 * @param {World} w @param {Client} c @param {string} first @param {boolean} waiting @param {boolean} sent
 */
export const habitsEffect = (w, c, first, waiting, sent) => (waiting ? (sent && !isLinked(w.ns) ? "Le lien déjà envoyé garde l'ancienne liste : renvoie-le après avoir enregistré." : `${cap(first)} les verra en arrivant.`)
  : willRead(w, c, `${cap(first)} lira ce changement dans vos messages et pourra les cocher dès aujourd'hui.`, first));

/** @param {{ w: World, client: Client, now: number, waiting: boolean, toSend: boolean }} props `toSend` : invitation prête, pas encore partie */
export function HabitsSection({ w, client, now, waiting, toSend }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const first = client.provisionalName ? tonMot(w) : client.firstName || tonMot(w);
  const list = E.habitsOf(client), week = E.habitWeek(w, client.id, now, { coach: true }), today = E.todayOf(client, now);
  const away = E.studentAway(w, client), shared = !client.consent || client.consent.nutrition !== false, blind = away || waiting || !shared;
  /** @param {string[]} next */
  const save = next => {
    const t = Date.now(), token = store.update(`Habitudes ${deNom(first)}`, x => E.updateClient(x, { clientId: client.id, patch: { habits: next }, tell: true }, t));
    setOpen(false);
    if (!token) { toast("Rien n'a changé.", { tone: "danger" }); return; }
    haptic("success");
    const what = next.length ? `${plural(next.length, "habitude")} à cocher chaque jour` : "plus rien à cocher";
    toast(`${cap(first)} : ${what}. ${waiting ? (toSend || isLinked(w.ns) ? `${cap(first)} les verra en arrivant.` : "Renvoie-lui le lien : l'ancien garde l'ancienne liste.") : willRead(w, client, `${cap(first)} le lira dans vos messages.`, first)}`,
      { tone: "ok", undo: () => store.revert(token) });
  };
  return html`<div class="card pad flat stack" style="--gap:12px">
    ${!list.length ? html`<p class="small sub">Deux ou trois gestes simples, cochés d'un toucher chaque jour : boire, marcher, dormir. Aucune habitude pour l'instant.</p>`
      : html`<ul class="ca-hab">${week.map(h => html`<li key=${h.habit}>
          <span class="grow stack" style="--gap:2px"><span class="strong wrap-any">${h.habit}</span>${!blind && html`<span class="xs muted">${habitLine(h)}</span>`}</span>
          ${!blind && html`<${Week} days=${h.days} today=${today} label=${habitLine(h)} />`}
        </li>`)}</ul>`}
    ${list.length > 0 && blind && html`<p class="xs muted">${waiting ? `${cap(first)} les verra en arrivant.` : away ? `En démo, ce que coche ${first} reste sur son téléphone.` : ""}</p>`}
    ${list.length > 0 && !waiting && !away && !shared && html`<${Notice} icon="lock">${cap(first)} ne partage ni ses repas ni ses habitudes avec toi : son app les montre, tu ne vois pas ce qui est coché.<//>`}
    <div class="ca-row-acts"><${Button} kind="secondary" icon=${list.length ? "pencil" : "plus"} onClick=${() => { haptic("tap"); setOpen(true); }}>${list.length ? "Changer ses habitudes" : "Choisir ses habitudes"}<//></div>
    ${open && html`<${HabitsSheet} title=${`Habitudes ${deNom(first)}`} lead=${`${cap(first)} les coche d'un toucher, chaque jour, sur son accueil. Deux ou trois suffisent pour commencer.`}
      value=${list} mine=${E.habitsUsed(w, client.id)} mineTitle="Celles que tu donnes déjà" effect=${() => habitsEffect(w, client, first, waiting, !toSend)} onSave=${save} onClose=${() => setOpen(false)} />`}
  </div>`;
}
