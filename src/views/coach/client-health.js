// @ts-check
/* Fiche élève : « Santé » (questionnaire, avis médical vu, zones à ménager, douleurs récentes). Jamais envoyé à l'IA. */
import { html, useMemo } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { fmtShort, fmtLong, dayKey, addDays } from "../../lib/dates.js";
import { ackHealth, daysOf, todayOf, tzOf, painOf, rulesOf } from "../../engine/index.js";
import { HEALTH_QUESTIONS } from "../../domain/health.js";
import { zoneLabel } from "../../domain/zones.js";
import { Notice, Check, Status } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { NotShared } from "./client-today.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */

/**
 * Section « Santé ».
 * @param {{ w: World, client: Client, now: number }} props
 */
export function HealthSection({ w, client, now }) {
  const toast = useToast();
  const h = client.health || /** @type {any} */ ({ answers: {}, date: "", flagged: false, zones: [] });
  const first = client.firstName || "ton élève";
  const consent = client.consent || /** @type {any} */ ({});
  const today = todayOf(client, now);
  const yes = HEALTH_QUESTIONS.filter(q => h.answers && h.answers[q.id] === true);
  const threshold = rulesOf(w).painThreshold;
  const shared = consent.forme !== false;
  // Forme non partagée : seules les douleurs à partir du seuil, transmises pour sa sécurité (carte Sécurité).
  const pains = useMemo(() => {
    const days = daysOf(w, client.id);
    const out = [];
    for (let i = 0; i < 21; i++) {
      const key = addDays(today, -i);
      const p = painOf(days[key] && days[key].readiness);
      if (p && p.score > 0 && (shared || p.score >= threshold)) out.push({ date: key, zone: p.zone, score: p.score });
    }
    return out.slice(0, 8);
  }, [w, client.id, today, shared, threshold]);
  const ack = () => {
    const t = Date.now();
    const token = store.update(`Avis médical vu avec ${first}`, x => ackHealth(x, { clientId: client.id }, t));
    if (!token) return;
    haptic("success");
    toast(`Noté : avis médical vu avec ${first}.`, { tone: "ok", undo: () => store.revert(token) });
  };
  const zones = Array.isArray(h.zones) ? h.zones : [];
  return html`<div class="stack" style="--gap:16px">
    <div class="card pad flat stack" style="--gap:10px">
      <div class="between"><span class="strong">Questionnaire santé</span>
        ${h.date ? html`<span class="xs muted">Rempli le ${fmtShort(h.date)}</span>` : null}</div>
      ${!h.date ? html`<p class="small muted">${first} n'a pas encore rempli le questionnaire.</p>`
        : h.flagged ? html`
          <${Notice} tone="danger" title="Avis médical requis avant de reprendre">
            ${first} a répondu « oui » à ${yes.length > 1 ? `${yes.length} questions` : "une question"}. Le conseil d'en parler à un professionnel de santé s'est affiché dans son app.
          <//>
          <ul class="ca-yes">${yes.map(q => html`<li key=${q.id}><${Icon} name="circle-dot" /><span>« ${q.text} »</span></li>`)}</ul>
          ${h.coachAck
            ? html`<${Status} tone="ok" icon="circle-check" label=${`Avis médical vu avec ${first} le ${fmtLong(dayKey(h.coachAck, tzOf(client)))}`} />`
            : html`<label class="ca-check"><${Check} checked=${false} onChange=${(/** @type {boolean} */ v) => { if (v) ack(); }} label=${`Avis médical vu avec ${first}`} />
                <span class="small">Avis médical vu avec ${first}</span></label>`}`
        : html`<${Status} tone="ok" icon="circle-check" label="Aucun signal : « non » à toutes les questions" />`}
    </div>

    <div class="stack" style="--gap:8px">
      <h3 class="ca-h4">Zones à ménager</h3>
      ${zones.length ? html`<ul class="list plain">
        ${zones.map(z => html`<li key=${z.zone} class="row">
          <span class="tile warn" aria-hidden="true"><${Icon} name="triangle-alert" /></span>
          <span class="grow stack" style="--gap:2px"><span class="title clamp1">${zoneLabel(z.zone)}</span>
            <span class="subline wrap-any">Depuis le ${fmtShort(z.since)}${z.note ? ` · ${z.note}` : ""}</span></span>
        </li>`)}
      </ul>` : html`<p class="small muted">Aucune zone à ménager.</p>`}
    </div>

    <div class="stack" style="--gap:8px">
      <h3 class="ca-h4">Douleurs des 3 dernières semaines</h3>
      ${!shared && html`<${NotShared} text=${`${first} ne partage pas sa forme du jour : tu ne reçois que ses douleurs à partir de ton seuil (${threshold}/10), pour sa sécurité.`} />`}
      ${pains.length ? html`<ul class="list plain">
          ${pains.map(p => html`<li key=${p.date} class="row">
            <span class=${`tile ${p.score >= threshold ? "danger" : "warn"}`} aria-hidden="true"><${Icon} name="activity" /></span>
            <span class="grow stack" style="--gap:2px"><span class="title clamp1">${zoneLabel(p.zone)}</span><span class="subline">${fmtShort(p.date)}</span></span>
            <span class="ca-score tnum">${p.score}/10</span>
          </li>`)}
        </ul>` : shared ? html`<p class="small muted">Aucune douleur signalée.</p>` : null}
    </div>
  </div>`;
}
