// @ts-check
/**
 * « C'était quoi ? » (ELV-10). Le bouton rouge vaut pour trois signes (malaise, douleur dans la poitrine, souffle anormal) :
 * l'écran du 15 d'abord, sans aucune question. Ensuite seulement, sur « Séance arrêtée » et sur Aujourd'hui, l'élève dit lequel
 * en un geste (`E.nameAlert`), et peut corriger. Tant que personne n'a répondu, l'app, le fil et le coach disent ce qu'on sait :
 * « un signe grave (malaise, poitrine ou souffle) ». La réponse ne change que les mots : l'alerte est déjà partie. « C'était une
 * erreur » (EL1-08) la retire, comme « J'ai appuyé par erreur » sur l'écran du 15 : la même question d'abord, et le même retrait.
 */
import { html, useState } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import * as E from "../../engine/index.js";
import { Chip } from "../../ui/components.js";
import { useConfirm, useToast, MISTAKE_NO, MISTAKE_QUESTION, MISTAKE_YES } from "../../ui/screen.js";
import { coachHears, coachReceives } from "./coach-reach.js";
import { stopEcho } from "./echo.js";
import { NB } from "./settings-words.js";

/** @typedef {import("../../engine/alerts.js").AlertKind} AlertKind */

/** Les réponses, avec les mots du bouton rouge. @type {{ kind: AlertKind, label: string, said: string }[]} */
export const SIGNS = [
  { kind: "malaise", label: "Un malaise", said: "C'était un malaise." },
  { kind: "coeur", label: "Une douleur dans la poitrine", said: "C'était une douleur dans la poitrine." },
  { kind: "respiration", label: "Un souffle anormal", said: "C'était un souffle anormal." },
  { kind: "signe", label: "Je ne sais pas", said: `Tu ne sais pas lequel${NB}: malaise, poitrine ou souffle.` },
];

/**
 * `mistake` : ce qui retire l'alerte (`mistakeAgain`) ; `urgent` : l'écran du 15, si c'était bien un signe.
 * @param {{ me: import("../../lib/types.js").Client, alert: import("../../lib/types.js").Alert|null|undefined, coach: string|null,
 *   mistake: () => import("../../ui/screen.js").StopOpts|undefined, urgent: () => void }} p
 */
export function WhichSign({ me, alert, coach, mistake, urgent }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [again, setAgain] = useState(false);
  if (!alert || !E.nameable(alert)) return null;
  const told = coach && coachReceives(store.get());
  const now = SIGNS.find(s => s.kind === alert.kind);
  if (!E.unnamed(alert) && !again) {
    return html`<p class="small sub sh-which-said" onClickCapture=${stopEcho}><span>${now ? now.said : ""}</span>
      <button type="button" class="sa-link" onClick=${() => { haptic("tick"); setAgain(true); }}>Changer</button></p>`;
  }
  /** @param {typeof SIGNS[number]} s */
  const pick = s => {
    haptic("tick");
    setAgain(false);
    const token = store.update("Signe précisé", x => E.nameAlert(x, { clientId: me.id, id: alert.id, kind: s.kind }, Date.now()));
    if (token) toast(told && coachHears(store.get()) ? `C'est noté${NB}: ${coach} le lit.` : "C'est noté.", { icon: "check", undo: () => store.revert(token) });
  };
  const wrong = async () => {
    haptic("tick");
    const m = mistake();
    if (!m || !m.onMistake) return;
    if (!(await confirm({ title: MISTAKE_QUESTION, text: m.note, confirmLabel: MISTAKE_YES, cancelLabel: MISTAKE_NO }))) { urgent(); return; }
    if (!m.onMistake()) toast(`L'alerte n'a pas pu être retirée${NB}: elle reste active pour aujourd'hui.`, { tone: "danger" });
  };
  return html`<section class="card pad sh-which" aria-labelledby="sh-which-t" onClickCapture=${stopEcho}>
    <h2 class="h3" id="sh-which-t">C'était quoi${NB}?</h2>
    <p class="small sub sa-p">Si ça dure ou si ça revient, appelle le 15 d'abord.${told ? ` Ensuite, un toucher suffit${NB}: ${coach} saura de quoi parler avec toi.` : ""}</p>
    <div class="sa-reasons" role="group" aria-labelledby="sh-which-t">
      ${SIGNS.map(s => html`<${Chip} key=${s.kind} pressed=${!E.unnamed(alert) && alert.kind === s.kind} onClick=${() => pick(s)}>${s.label}<//>`)}
      <${Chip} onClick=${wrong}>C'était une erreur<//>
    </div>
  </section>`;
}
