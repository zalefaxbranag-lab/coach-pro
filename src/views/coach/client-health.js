// @ts-check
/* Fiche élève : « Santé » (questionnaire, réponses vues avec l'élève, feu vert médical, zones à ménager, douleurs récentes).
   Jamais envoyé à l'IA. Feu vert (ED-01, NE-01) : après un « oui » à l'avis du médecin, à la poitrine ou au malaise, ou
   après un signe grave signalé (séance, forme du jour, fil), les séances de l'élève restent douces jusqu'au feu vert
   d'un médecin, déclaré par l'élève ou noté ici par le coach : la règle du moteur (`clearanceWait`), la même que l'élève.
   Os ou articulation (NC-02) : ce que ses séances font vraiment selon « Où ? ». En parler d'abord, grossesse (EN-09, ELV-06) :
   ses séances douces, puis adaptées, et qui choisit ses exercices (client-care.js). */
import { html, useMemo } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { fmtShort, fmtLong, fmtDM, dayKey, addDays } from "../../lib/dates.js";
import { cap } from "../../lib/format.js";
import { ackHealth, clearHealth, unclearHealth, daysOf, coachPainDays, todayOf, tzOf, painListOf, painOn, painsNow, isSignal, rulesOf, clearanceWait, physicalAlertsOf, alertWhat, stoppedToday, deNom, studentAway, queNom, careSessions } from "../../engine/index.js";
import { HEALTH_QUESTIONS, clearanceIds, jointWhere, talkPending, JOINT_ID } from "../../domain/health.js";
import { zoneLabel } from "../../domain/zones.js";
import { Button, Notice, Check, Status } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useConfirm, useToast } from "../../ui/screen.js";
import { NotShared } from "./client-today.js";
import { willRead } from "./away.js";
import { CareCard, backSaid } from "./client-care.js";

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
  // Ce que le coach voit (`coachPainDays`) : forme partagée, tout ; sinon, ou pour une période restée privée, seulement les
  // douleurs à partir du seuil ou fortes, transmises pour sa sécurité (carte Sécurité). `old` : transmise sous un seuil plus bas,
  // changé depuis (VC-08) : elle reste là.
  const { pains, ongoing } = useMemo(() => {
    const days = coachPainDays(client, daysOf(w, client.id), threshold);
    const out = [];
    for (let i = 0; i < 21; i++) {
      const key = addDays(today, -i);
      for (const p of painListOf(days[key] && days[key].readiness)) out.push({ date: key, zone: p.zone, score: p.score, told: isSignal(p, threshold), old: isSignal(p, threshold) && !isSignal({ ...p, seuil: threshold }, threshold) });
    }
    // En cours, avec leur vraie durée : le même nombre de jours que la carte de la file et que chez l'élève (C07).
    return { pains: out.slice(0, 8), ongoing: painsNow(days, today).filter(e => e.days > 1).map(e => ({ ...e, told: isSignal(painOn((days[e.last] || {}).readiness, [e.zone]) || e, threshold) })) };
  }, [w, client, today, threshold]);
  const ack = () => {
    const t = Date.now();
    const token = store.update(`Réponses santé vues avec ${first}`, x => ackHealth(x, { clientId: client.id }, t));
    if (!token) return;
    haptic("success");
    toast(`Noté : réponses vues avec ${first}.`, { tone: "ok", undo: () => store.revert(token) });
  };
  const unsure = new Set(Array.isArray(h.unsure) ? h.unsure : []);
  // Feu vert attendu : la règle du moteur, lue telle quelle (questionnaire, ou signe grave signalé depuis le dernier feu vert).
  const days = daysOf(w, client.id);
  const wait = clearanceWait(client, days);
  const c0 = h.cleared && typeof h.cleared.at === "number" ? h.cleared : null;
  const covered = c0 ? physicalAlertsOf(days).filter(a => a.at <= c0.at).pop() || null : null;
  const cleared = !wait && c0 && (clearanceIds(h).length > 0 || covered) ? c0 : null;
  const clearedTitle = cleared ? `Feu vert médical ${cleared.by === "coach" ? "noté par toi" : `déclaré par ${first}`} le ${fmtLong(dayKey(cleared.at, tzOf(client)))}` : "";
  const nQ = (/** @type {number} */ k) => (k > 1 ? `${k} questions` : "une question");
  // « Je ne sais pas » est enregistré « oui » par prudence : le coach lit la réponse donnée, jamais « oui » à sa place.
  const nUnsure = yes.filter(q => unsure.has(q.id)).length;
  const nSure = yes.length - nUnsure;
  const answered = `${first} a répondu ${[nSure ? `« oui » à ${nQ(nSure)}` : "", nUnsure ? `« je ne sais pas » à ${nQ(nUnsure)}` : ""].filter(Boolean).join(" et ")}.`;
  const each = !nUnsure ? "chaque « oui »" : yes.length > 1 ? "chacune de ces réponses" : "cette réponse";
  /** @param {{ date: string }} a */
  const whenOf = a => (a.date === today ? "aujourd'hui" : `le ${fmtLong(a.date)}`);
  const sign = covered ? `${first} avait signalé ${alertWhat(covered.kind)} ${whenOf(covered)}.` : "";
  // Le jour du signe grave, la journée reste au repos : séances normales à partir de demain.
  const later = !!wait && stoppedToday(w, client, now);
  const waitText = wait ? [
    wait.ids.length ? answered : "",
    wait.alert ? `${first} a signalé ${alertWhat(wait.alert.kind)} ${whenOf(wait.alert)}.` : "",
    later
      ? "Pas d'autre séance aujourd'hui ; ensuite, ses séances restent douces (marche et mobilité, sans charge) jusqu'au feu vert d'un médecin."
      : "En attendant le feu vert d'un médecin, ses séances restent douces\u00a0: marche et mobilité, sans charge.",
    `${first} peut aussi le déclarer depuis son app.`,
  ].filter(Boolean).join(" ") : "";
  const clear = async () => {
    const soon = stoppedToday(store.get(), client, Date.now()) ? " dès demain" : "";
    const ok = await confirm({ title: `Feu vert médical ${deNom(first)} reçu\u00a0?`,
      text: `${backSaid(client, { soon })}. ${willRead(w, client, `${cap(first)} le voit dans ses messages.`, first)}`, confirmLabel: "Feu vert reçu", cancelLabel: "Pas encore" });
    if (!ok) return;
    const t = Date.now();
    const token = store.update(`Feu vert médical ${deNom(first)}`, x => clearHealth(x, { clientId: client.id, by: "coach" }, t));
    if (!token) return;
    haptic("success");
    toast(`Feu vert noté\u00a0: ${backSaid(client, { soon }).replace(/^S/, "s")}.`, { tone: "ok", undo: () => store.revert(token) });
  };
  /** Feu vert noté ou déclaré par erreur : il se reprend, d'ici aussi (ELV-07). */
  const unclear = async () => {
    const ok = await confirm({ title: `Retirer le feu vert ${deNom(first)}\u00a0?`,
      text: `Ses séances redeviennent douces (marche et mobilité, sans charge) jusqu'à l'avis d'un médecin. ${willRead(w, client, `${cap(first)} le voit dans ses messages.`, first)}`, confirmLabel: "Retirer le feu vert", cancelLabel: "Le garder" });
    if (!ok) return;
    const t = Date.now();
    const token = store.update(`Feu vert ${deNom(first)} retiré`, x => unclearHealth(x, { clientId: client.id, by: "coach" }, t));
    if (!token) return;
    haptic("ok");
    toast(`Feu vert retiré\u00a0: séances douces pour ${first} en attendant.`, { undo: () => store.revert(token) });
  };
  const unclearBtn = html`<${Button} kind="ghost" size="s" icon="undo-2" onClick=${unclear}>Retirer ce feu vert<//>`;
  // Os ou articulation : ce que ses séances font vraiment, selon « Où ? » (NC-02).
  const where = jointWhere(h);
  const jointNote = where === "nsp"
    ? `Ne sait pas où : séances prudentes (une série de moins, sans exercice exigeant, aucun poids ajouté par l'app) jusqu'à ce ${queNom(first)} choisisse une zone.`
    : where === "sans-zone" ? `Aucune zone choisie : ses séances ne changent pas pour ça. ${first} peut choisir la zone dans Moi › Santé.` : "";
  // En parler d'abord (grossesse, autre raison) : fait, et quand (EN-09) ; tant que ça attend, la carte le dit (`CareCard`).
  const talk = talkPending(h);
  const talked = !talk.length && h.talked && typeof h.talked.at === "number" ? h.talked : null;
  const zones = Array.isArray(h.zones) ? h.zones : [];
  // App sur un autre téléphone (RC-06) : ses réponses, ses zones et ses douleurs n'arrivent pas ici. Rien ne se dit absent, ce
  // qui manque est dit une fois, avec quoi faire.
  const away = studentAway(w, client);
  return html`<div class="stack" style="--gap:16px">
    <div class="card pad flat stack" style="--gap:10px">
      <div class="between"><span class="strong">Questionnaire santé</span>
        ${h.date ? html`<span class="xs muted">Rempli le ${fmtShort(h.date)}</span>` : null}</div>
      ${wait && html`<${Notice} tone="danger" icon="shield-alert" title="Feu vert médical attendu"
          action=${html`<${Button} kind="soft" size="s" icon="badge-check" onClick=${clear}>Feu vert reçu<//>`}>
          ${waitText}
        <//>`}
      ${cleared && clearanceIds(h).length === 0 && html`<${Notice} tone="ok" icon="badge-check" title=${clearedTitle} action=${unclearBtn}>
          ${sign} ${backSaid(client, { done: true })}.
        <//>`}
      <${CareCard} w=${w} client=${client} now=${now} />
      ${!h.date ? away
          ? html`<${Notice} icon="smartphone" title="Sur son téléphone, pas ici">
              ${cap(first)} répond au questionnaire en arrivant dans l'app. Ses réponses, ses zones à ménager et ses douleurs restent sur son téléphone : en démo, rien n'en arrive ici. Demande-les à ${first}.
            <//>`
          : html`<p class="small muted">${first} n'a pas encore rempli le questionnaire.</p>`
        : h.flagged ? html`
          ${wait ? null
            : cleared
              ? html`<${Notice} tone="ok" icon="badge-check" title=${clearedTitle} action=${unclearBtn}>
                  ${answered}${sign ? ` ${sign}` : ""} ${backSaid(client, { done: true })}.
                <//>`
              : html`<${Notice} tone="warn" title="À prendre en compte dans son programme">
                  ${answered} ${careSessions(client) ? "Son" : "Ses séances ne sont pas bloquées : son"} app lui a donné un conseil pour ${each}. Adapte son programme si besoin.
                <//>`}
          <ul class="ca-yes">${yes.map(q => html`<li key=${q.id}><${Icon} name="circle-dot" /><span>« ${q.text} »${unsure.has(q.id) ? html` <b class="ca-nsp">Ne sait pas</b>` : null}${h.words && h.words[q.id] ? html`<span class="ca-yes-said wrap-any">${`${first} précise\u00a0: «\u00a0${h.words[q.id]}\u00a0»`}</span>` : null}${q.id === JOINT_ID && jointNote ? html`<span class="ca-yes-note">${jointNote}</span>` : null}</span></li>`)}</ul>
          ${talked && html`<${Status} tone="ok" icon="circle-check" label=${`${first} en a parlé à un professionnel de santé : noté le ${fmtLong(dayKey(talked.at, tzOf(client)))}`} />`}
          ${h.coachAck
            ? html`<${Status} tone="ok" icon="circle-check" label=${`Réponses vues avec ${first} le ${fmtLong(dayKey(h.coachAck, tzOf(client)))}`} />`
            : html`<label class="ca-check"><${Check} checked=${false} onChange=${(/** @type {boolean} */ v) => { if (v) ack(); }} label=${`Réponses vues avec ${first}`} />
                <span class="small">Réponses vues avec ${first}</span></label>`}`
        // « Aucun signal » serait faux à côté d'un signe grave signalé (NE-01) : on ne parle alors que du questionnaire.
        : html`<${Status} tone="ok" icon="circle-check" label=${wait || cleared ? "Questionnaire : « non » à toutes les questions" : "Aucun signal : « non » à toutes les questions"} />`}
    </div>

    ${(zones.length > 0 || !away) && html`<div class="stack" style="--gap:8px">
      <h3 class="ca-h4">Zones à ménager</h3>
      ${zones.length ? html`<ul class="list plain">
        ${zones.map(z => html`<li key=${z.zone} class="row">
          <span class="tile warn" aria-hidden="true"><${Icon} name="triangle-alert" /></span>
          <span class="grow stack" style="--gap:2px"><span class="title clamp1">${zoneLabel(z.zone)}</span>
            <span class="subline wrap-any">Depuis le ${fmtShort(z.since)}${z.note ? ` · ${z.note}` : ""}</span></span>
        </li>`)}
      </ul>` : html`<p class="small muted">Aucune zone à ménager.</p>`}
    </div>`}

    ${ongoing.length > 0 && html`<div class="stack" style="--gap:8px">
      <h3 class="ca-h4">${ongoing.length > 1 ? "Douleurs" : "Douleur"} en cours</h3>
      <ul class="list plain">
        ${ongoing.map(e => html`<li key=${e.zone} class="row">
          <span class=${`tile ${e.told ? "danger" : "warn"}`} aria-hidden="true"><${Icon} name="activity" /></span>
          <span class="grow stack" style="--gap:2px"><span class="title clamp1">${zoneLabel(e.zone)}</span>
            <span class="subline">${`Depuis ${e.days} jours (${fmtDM(e.since)}), jusqu'à ${e.max}/10`}</span></span>
          <span class="ca-score tnum">${e.score}/10</span>
        </li>`)}
      </ul>
    </div>`}

    ${(pains.length > 0 || !away) && html`<div class="stack" style="--gap:8px">
      <h3 class="ca-h4">Douleurs des 3 dernières semaines</h3>
      ${!shared && html`<${NotShared} text=${`${first} ne partage pas sa forme du jour : tu ne reçois que ses douleurs à partir ${threshold !== rulesOf(w).painThreshold ? `du seuil fixé pour ${first}` : "de ton seuil"} (${threshold}/10), pour sa sécurité.${pains.some(p => p.old) ? " Les plus légères datent du seuil d'avant." : ""}`} />`}
      ${pains.length ? html`<ul class="list plain">
          ${pains.map(p => html`<li key=${`${p.date}-${p.zone}`} class="row">
            <span class=${`tile ${p.told ? "danger" : "warn"}`} aria-hidden="true"><${Icon} name="activity" /></span>
            <span class="grow stack" style="--gap:2px"><span class="title clamp1">${zoneLabel(p.zone)}</span><span class="subline">${fmtShort(p.date)}</span></span>
            <span class="ca-score tnum">${p.score}/10</span>
          </li>`)}
        </ul>` : shared ? html`<p class="small muted">Aucune douleur signalée.</p>` : null}
    </div>`}
  </div>`;
}
