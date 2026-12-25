// @ts-check
/* « Ce que tu as travaillé » : la carte du corps et ses zones les plus travaillées, avec leurs séries. La même chez l'élève (Progrès), dans sa
   fiche chez le coach et dans l'éditeur de programme. La phrase d'abord ; rien quand il y a trop peu à dire. */
import { html } from "../../lib/html.js";
import { plural, joinFr } from "../../lib/format.js";
import { fmtDuration } from "../../lib/dates.js";
import * as E from "../../engine/index.js";
import { BodyMap } from "../../ui/body-map.js";
import { Icon } from "../../ui/icons.js";

/**
 * La carte seule, dans une section qui a déjà son titre. @param {{ work: import("../../engine/muscles.js").Work, missing?: string }} p
 *   missing : ce qui manque, pour le coach seulement
 */
export function MuscleBody({ work, missing = "" }) {
  const said = E.muscleSaid(work);
  if (!said) return null;
  const top = work.list.slice(0, 5);
  return html`<div class="card pad">
  <p class="mc-said">${said}${missing && html` <span class="sub">${missing}</span>`}</p>
  <div class="mc-in">
    <${BodyMap} share=${work.share} size=${184} label=${`Le corps, de face et de dos. ${joinFr(work.list.map(x => `${x.name.toLowerCase()} ${plural(x.sets, "série")}`))}.`} />
    <div class="mc-list" aria-hidden="true">
      ${top.map((x, i) => html`<div class="mc-row" key=${x.id}><span class="between"><span>${x.name}</span><b class="tnum">${x.sets}${i === 0 ? html`<small> séries</small>` : ""}</b></span><i style=${`--w:${Math.round(x.share * 100)}%`}></i></div>`)}
    </div>
  </div>
  ${work.cardio >= 5 && html`<p class="mc-cardio"><${Icon} name="heart" size=${18} />${fmtDuration(work.cardio)} de cardio en plus</p>`}
</div>`;
}

/** La même, avec son titre et sa période (« 4 semaines », « par semaine »). @param {{ work: import("../../engine/muscles.js").Work, title: string, when: string, missing?: string, class?: string }} p */
export function MuscleCard({ work, title, when, missing = "", class: extra = "" }) {
  if (!E.muscleSaid(work)) return null;
  const id = `mc-${title.length}`;
  return html`<section class=${`section ${extra}`} aria-labelledby=${id}>
    <div class="section-head"><h2 class="h3" id=${id}>${title}</h2><span class="small muted">${when}</span></div>
    <${MuscleBody} work=${work} missing=${missing} />
  </section>`;
}
