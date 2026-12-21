// @ts-check
/* Fiche élève : « Santé » (questionnaire, réponses vues avec l'élève, feu vert médical, zones à ménager, douleurs récentes).
   Jamais envoyé à l'IA. Feu vert (ED-01) : après un « oui » à l'avis du médecin, à la poitrine ou au malaise, les
   séances de l'élève restent douces jusqu'au feu vert d'un médecin, déclaré par l'élève ou noté ici par le coach. */
import { html, useMemo } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { fmtShort, fmtLong, dayKey, addDays } from "../../lib/dates.js";
import { ackHealth, clearHealth, daysOf, todayOf, tzOf, painOf, rulesOf } from "../../engine/index.js";
import { HEALTH_QUESTIONS, needsClearance, clearanceIds } from "../../domain/health.js";
import { zoneLabel } from "../../domain/zones.js";
import { Button, Notice, Check, Status } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useConfirm, useToast } from "../../ui/screen.js";
import { NotShared } from "./client-today.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */

/**
 * Section « Santé ».
 * @param {{ w: World, client: Client, now: number }} props
 */
export function HealthSection({ w, client, now }) {
  const toast = useToast();
  const confirm = useConfirm();
  const h = client.health || /** @type {any} */ ({ answers: {}, date: "", flagged: false, zones: [] });
  const first = client.firstName || "ton élève";
  const consent = client.consent || /** @type {any} */ ({});
  const today = todayOf(client, now);
  const yes = HEALTH_QUESTIONS.filter(q => h.answers && h.answers[q.id] === true);
  const threshold = rulesOf(w, client.id).painThreshold;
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
    const token = store.update(`Réponses santé vues avec ${first}`, x => ackHealth(x, { clientId: client.id }, t));
    if (!token) return;
    haptic("success");
    toast(`Noté : réponses vues avec ${first}.`, { tone: "ok", undo: () => store.revert(token) });
  };
  const unsure = new Set(Array.isArray(h.unsure) ? h.unsure : []);
  const waiting = needsClearance(h);
  const cleared = !waiting && clearanceIds(h).length > 0 && h.cleared ? h.cleared : null;
  const clear = async () => {
    const ok = await confirm({ title: `Feu vert médical de ${first} reçu ?`,
      text: `Ses séances redeviennent normales et ${first} le voit dans son fil.`, confirmLabel: "Feu vert reçu", cancelLabel: "Pas encore" });
    if (!ok) return;
    const t = Date.now();
    const token = store.update(`Feu vert médical de ${first}`, x => clearHealth(x, { clientId: client.id, by: "coach" }, t));
    if (!token) return;
    haptic("success");
    toast(`Feu vert noté : séances normales pour ${first}.`, { tone: "ok", undo: () => store.revert(token) });
  };
  const zones = Array.isArray(h.zones) ? h.zones : [];
  return html`<div class="stack" style="--gap:16px">
    <div class="card pad flat stack" style="--gap:10px">
      <div class="between"><span class="strong">Questionnaire santé</span>
        ${h.date ? html`<span class="xs muted">Rempli le ${fmtShort(h.date)}</span>` : null}</div>
      ${!h.date ? html`<p class="small muted">${first} n'a pas encore rempli le questionnaire.</p>`
        : h.flagged ? html`
          ${waiting
            ? html`<${Notice} tone="danger" icon="shield-alert" title="Feu vert médical attendu"
                action=${html`<${Button} kind="soft" size="s" icon="badge-check" onClick=${clear}>Feu vert reçu<//>`}>
                ${first} a répondu « oui » à ${yes.length > 1 ? `${yes.length} questions` : "une question"}. En attendant le feu vert d'un médecin, ses séances restent douces${"\u00a0"}: marche et mobilité, sans charge. ${first} peut aussi le déclarer depuis son app.
              <//>`
            : cleared
              ? html`<${Notice} tone="ok" icon="badge-check" title=${`Feu vert médical ${cleared.by === "coach" ? "noté par toi" : `déclaré par ${first}`} le ${fmtLong(dayKey(cleared.at, tzOf(client)))}`}>
                  ${first} a répondu « oui » à ${yes.length > 1 ? `${yes.length} questions` : "une question"}. Ses séances sont redevenues normales.
                <//>`
              : html`<${Notice} tone="warn" title="À prendre en compte dans son programme">
                  ${first} a répondu « oui » à ${yes.length > 1 ? `${yes.length} questions` : "une question"}. Ses séances ne sont pas bloquées : son app lui a donné un conseil pour chaque « oui ». Adapte son programme si besoin.
                <//>`}
          <ul class="ca-yes">${yes.map(q => html`<li key=${q.id}><${Icon} name="circle-dot" /><span>« ${q.text} »${unsure.has(q.id) ? html` <b class="ca-nsp">Ne sait pas</b>` : null}</span></li>`)}</ul>
          ${h.coachAck
            ? html`<${Status} tone="ok" icon="circle-check" label=${`Réponses vues avec ${first} le ${fmtLong(dayKey(h.coachAck, tzOf(client)))}`} />`
            : html`<label class="ca-check"><${Check} checked=${false} onChange=${(/** @type {boolean} */ v) => { if (v) ack(); }} label=${`Réponses vues avec ${first}`} />
                <span class="small">Réponses vues avec ${first}</span></label>`}`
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
      ${!shared && html`<${NotShared} text=${`${first} ne partage pas sa forme du jour : tu ne reçois que ses douleurs à partir ${threshold !== rulesOf(w).painThreshold ? `du seuil fixé pour ${first}` : "de ton seuil"} (${threshold}/10), pour sa sécurité.`} />`}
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
