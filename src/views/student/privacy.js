// @ts-check
/* « Ce que {Coach} voit » : un interrupteur par type de donnée, ce qu'il contient et à quoi il sert, le dernier
   accès du coach ; le cycle se règle en « Rien » ou « Phase seulement ». Chaque changement donne un reçu clair
   (« Léa ne voit plus ton poids. ») avec Annuler. Export de mes données en un geste. */
import { html } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { store, useWorld, useNow } from "../../lib/store.js";
import * as E from "../../engine/index.js";
import { Badge, Button, Empty, Notice, Segmented, TopBar } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { TOGGLE_SCOPES, consentReceipt, formeSafety, healthSeen, isShared, mealsWhat, privateSummary, scopeOf, seenText, sharedSummary } from "./privacy-scopes.js";
import { ScopeRow } from "./privacy-rows.js";
import { bodySaid } from "../shared/body-fields.js";
import { useDataFiles } from "./settings-files.js";
import { StillPrivate, useShare } from "./share-ask.js";
import { NB } from "./settings-words.js";
import { coachUnreached } from "./coach-reach.js";

/** @typedef {import("./privacy-scopes.js").ScopeId} ScopeId */

/** @param {{ base: string, mode?: 'demo'|'solo' }} props */
export function PrivacyView({ base }) {
  const w = useWorld();
  const nav = useNav();
  const toast = useToast();
  const now = useNow(30000);
  const files = useDataFiles();
  const me = w.clients.find(c => c.id === w.me.clientId) || null;
  const coach = w.coach;
  // Redonner un partage : ce qui deviendrait visible est dit d'abord, et l'élève choisit (VE-10).
  const again = useShare({ w, me, coach: coach ? coach.firstName : "", unreached: coachUnreached(w) });
  if (!me || !coach) {
    return html`<div class="scroll">
      <${TopBar} title="Confidentialité" fallback=${`${base}/moi`} />
      <div class="page"><${Empty} icon="smartphone" title="Tout reste sur ce téléphone"
        text="Personne d'autre ne voit tes données. Tu peux les exporter ou les effacer dans Moi."
        action=${html`<${Button} kind="soft" onClick=${() => nav.go(`${base}/moi`)}>Aller dans Moi<//>`} /></div>
    </div>`;
  }
  const name = coach.firstName;
  // Téléphone d'un élève invité (EQ-15) : ces réglages disent ce que l'élève accepte de partager ; rien ne part d'ici.
  const unreached = coachUnreached(w);
  const tz = E.tzOf(me);
  const consent = me.consent || /** @type {any} */ ({});
  const views = consent.lastCoachView || {};
  const cycleOn = !!(me.cycle && me.cycle.enabled);
  const showCycle = cycleOn || me.sex !== "M";
  const habits = E.habitsOf(me).length > 0; // elles suivent le partage des repas : c'est écrit partout ici
  // Taille, âge et sexe notés par le coach (ou apportés par l'élève) : ses données, à relire ici.
  const fiche = unreached ? "" : bodySaid(me, E.todayOf(me, now));
  const cyclePreview = cycleOn && consent.cycle === "phase" ? E.coachCycleView(w, me.id, now) : null;

  /** @param {ScopeId} id @param {boolean|'rien'|'phase'} value */
  const set = (id, value) => {
    if (value === true) { again.share(/** @type {any} */ (id)); return; }
    const t = Date.now();
    const token = store.update(`Partage : ${scopeOf(id).title.toLowerCase()}`, x => E.setConsent(x, { clientId: me.id, scope: id, value }, t));
    if (token) toast(consentReceipt(id, value, name, unreached, habits), { icon: value === false || value === "rien" ? "eye-off" : "eye", undo: () => store.revert(token) });
  };
  /** @param {ScopeId} id */
  // Téléphone d'un élève invité (EQ-15) : « Pas encore consulté » ferait croire que le coach pourra le consulter.
  const seen = id => (!isShared(consent, id, cycleOn) ? `Non partagé${NB}: ${name} ne le voit pas`
    : unreached ? "Reste sur ce téléphone (démo)" : seenText(views[id], now, tz, name));
  const priv = privateSummary(consent, showCycle && cycleOn, habits);

  return html`<div class="scroll">
    <${TopBar} title=${`Ce ${E.queNom(name)} voit`} fallback=${`${base}/moi`} />
    <div class="page">
      <p class="sc-page-lead">Tu choisis. ${name} ne voit que ce que tu partages, et tu peux changer d'avis à tout moment.</p>
      ${unreached && html`<div class="sc-reach"><${Notice} tone="warn" icon="smartphone">Démo${NB}: ${name} ne reçoit rien de ce téléphone. Ces réglages disent seulement ce que tu acceptes de partager.<//></div>`}

      <div class="sc-glance" aria-label="En résumé">
        <div class="sc-glance-row"><span class="sc-glance-k"><${Icon} name="eye" />Partagé</span><span class="sc-glance-v">${sharedSummary(consent, cycleOn, habits)}</span></div>
        ${priv && html`<div class="sc-glance-row"><span class="sc-glance-k"><${Icon} name="lock" />Privé</span><span class="sc-glance-v">${priv[0].toUpperCase() + priv.slice(1)}</span></div>`}
      </div>

      <section class="section">
        <div class="sc-scopes">
          <${ScopeRow} scope=${scopeOf("seances")} on=${true} coach=${name} seen=${seen("seances")} />
          <${ScopeRow} scope=${scopeOf("sante")} on=${true} coach=${name} seen=${unreached ? "Reste sur ce téléphone (démo)" : healthSeen(me.health, name, tz)}>
            <div class="mt4"><button type="button" class="link" onClick=${() => nav.go(`${base}/sante`)}>${me.health && me.health.date ? "Voir mes réponses" : "Remplir le questionnaire"}</button></div>
          <//>
          ${TOGGLE_SCOPES.map(id => html`<${ScopeRow} key=${id} scope=${scopeOf(id, habits)} on=${!!consent[id]} coach=${name}
            what=${id === "nutrition" ? mealsWhat(E.nutritionModeOf(me), habits) : undefined}
            why=${id === "forme" ? `${scopeOf(id).why} ${formeSafety(name, E.rulesOf(w, me.id).painThreshold, unreached)}` : undefined}
            seen=${seen(id)} onChange=${(/** @type {boolean} */ v) => set(id, v)}>
              ${!!consent[id] && html`<${StillPrivate} id=${id} left=${again.hidden(id)} coach=${name} onShow=${() => again.showAll(id)} />`}
            <//>`)}
          ${showCycle && (cycleOn
            ? html`<${ScopeRow} scope=${scopeOf("cycle")} on=${consent.cycle === "phase"} coach=${name} right=${null}
                seen=${seen("cycle")}>
                <div class="sc-scope-seg">
                  <${Segmented} value=${consent.cycle === "phase" ? "phase" : "rien"} label=${`Cycle : ce ${E.queNom(name)} voit`}
                    options=${[{ value: "rien", label: "Rien" }, { value: "phase", label: "Phase seulement" }]}
                    onChange=${(/** @type {'rien'|'phase'} */ v) => set("cycle", v)} />
                </div>
                <div class="sc-preview-line">${cyclePreview
                  ? html`<${Icon} name="eye" /><span>${name} ${unreached ? "verrait" : "voit"}${NB}: « ${cyclePreview.label} »</span>`
                  : html`<${Icon} name="eye-off" /><span>${name} ne voit rien de ton cycle.</span>`}</div>
              <//>`
            : html`<${ScopeRow} scope=${scopeOf("cycle")} on=${false} coach=${name} right=${html`<${Badge} icon="lock">Privé<//>`}
                what="Le suivi du cycle est désactivé." why=${`Si tu l'actives, il reste privé tant que tu ne choisis pas de le partager avec ${name}.`}>
                <div class="mt4"><button type="button" class="link" onClick=${() => nav.go(`${base}/cycle`)}>Ouvrir Mon cycle<//></div>
              <//>`)}
        </div>
      </section>

      <section class="section sc-privacy-foot">
        <p class="sc-hint">Tes données servent uniquement à ton suivi, et tu peux les exporter à tout moment. ${unreached ? "" : `Ce que tu ne partages pas n'apparaît pas chez ${name}, sauf une alerte de santé.`}</p>
        ${fiche && html`<p class="sc-hint">Sur ta fiche, ${name} voit aussi${NB}: ${fiche}. Ça sert à calculer tes repères. Une erreur${NB}? Dis-le à ${name}.</p>`}
        <p class="sc-hint">Si ${name} le demande, son copilote IA peut résumer ce que tu partages, jamais le reste, pour l'aider à te répondre.</p>
        <${Button} kind="soft" icon="download" onClick=${() => files.save(w, me, "document")}>Exporter mes données<//>
      </section>
    </div>
    ${files.view}
    ${again.sheet}
  </div>`;
}

