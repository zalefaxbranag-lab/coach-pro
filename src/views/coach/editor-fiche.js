// @ts-check
/**
 * « Comment faire ? » vu du côté du coach (CP-22) : la fiche que lit l'élève quand il touche « Comment faire ? »
 * dans sa séance, avec la même source (`howTo`, chargée à la demande, jamais au démarrage) : consignes, erreur
 * fréquente, à quoi sert l'exercice ; sans fiche, le repère court de la bibliothèque ; et le lien vers la démo du coach
 * quand l'exercice en a un. Lecture seule.
 */
import { html, useEffect, useState } from "../../lib/html.js";
import { Sheet } from "../../ui/sheet.js";
import { Button, LinkButton } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useWorld } from "../../lib/store.js";
import { getExercise } from "../../domain/exercises.js";
import { cap } from "../../lib/format.js";
import { demoLinkOf } from "./editor-model.js";
import { leMot, deNom } from "./programs-bits.js";

/** @typedef {import("../../lib/types.js").Item} Item */
/** @typedef {import("../../domain/howto.js").HowTo} HowTo */

/**
 * La fiche d'un exercice de la bibliothèque telle que la lit l'élève. `item` null : fermée.
 * @param {{ item: Item|null, onClose: () => void }} props
 */
export function HowToPreview({ item, onClose }) {
  const w = useWorld();
  const word = (w.coach && w.coach.word) || "élève";
  const coach = (w.coach && w.coach.firstName) || "";
  const id = (item && item.exerciseId) || "";
  const [how, setHow] = useState(/** @type {undefined|null|HowTo} */ (undefined));
  useEffect(() => {
    if (!id) return undefined;
    let live = true;
    setHow(undefined);
    import("../../domain/howto.js").then(m => { if (live) setHow(m.howTo(id)); }, () => { if (live) setHow(null); });
    return () => { live = false; };
  }, [id]);
  const ex = getExercise(id);
  const video = item && typeof item.videoUrl === "string" ? demoLinkOf(item.videoUrl) : "";
  const alts = ((item && item.alternatives) || []).map(a => getExercise(a)?.name).filter(Boolean);
  const demo = coach ? `Voir la démo ${deNom(coach)}` : "Voir la démo";
  return html`<${Sheet} open=${!!item} onClose=${onClose} title=${item ? item.name : ""}
    footer=${html`<${Button} kind="secondary" block onClick=${onClose}>Fermer<//>`}>
    ${item && html`<div class="stack cb-howto" style="--gap:14px" aria-busy=${how === undefined ? "true" : undefined}>
      <p class="xs cb-howto-intro"><${Icon} name="eye" size=${14} />${cap(leMot(word))} lit cette fiche en touchant ${"« Comment faire ? »"} dans sa séance.</p>
      ${how === undefined && html`<p class="small muted">Un instant…</p>`}
      ${how && html`<ol class="cb-howto-steps">${how.steps.map(t => html`<li key=${t}>${t}</li>`)}</ol>
        <div class="cb-howto-box is-warn"><div class="cb-howto-k"><${Icon} name="triangle-alert" size=${16} />L'erreur fréquente</div><p>${how.mistake}</p></div>
        <div class="cb-howto-box"><div class="cb-howto-k"><${Icon} name="target" size=${16} />À quoi ça sert</div><p>${how.why}</p></div>`}
      ${how === null && (ex && ex.cue
        ? html`<p class="sub">${ex.cue}</p>`
        : html`<p class="sub">Pas encore de fiche pour cet exercice : ${leMot(word)} lit ${`« demande à ${coach || "ton coach"} comment le faire »`}.${video ? "" : " Un lien vers ta démo l'aidera."}</p>`)}
      ${alts.length > 0 && html`<p class="small sub wrap-any" style="margin:0"><span class="strong">À la place, au choix :</span> ${alts.join(", ")}.</p>`}
      ${video && html`<div class="stack" style="--gap:6px">
        <${LinkButton} href=${video} kind="secondary" icon="circle-play" block label=${`${demo} (nouvel onglet)`}>${demo}<//>
        <p class="xs muted text-center">S'ouvre dans un nouvel onglet.</p>
      </div>`}
    </div>`}
  <//>`;
}
