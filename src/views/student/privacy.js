// @ts-check
/* « Ce que {Coach} voit » : un interrupteur par type de donnée, et ce qu'il contient. À quoi ça sert et quand le coach l'a regardé
   se lisent dans une feuille (« Pourquoi, et quand »). Le cycle se règle en « Rien » ou « Phase seulement ». Chaque changement
   donne un reçu clair (« Léa ne voit plus ton poids. ») avec Annuler. */
import { html, useState } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { store, useWorld, useNow } from "../../lib/store.js";
import * as E from "../../engine/index.js";
import { Badge, Button, Empty, List, Notice, Row, Segmented, TopBar } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { SCOPES, TOGGLE_SCOPES, consentReceipt, formeSafety, healthSeen, isShared, mealsWhat, scopeOf, seenText } from "./privacy-scopes.js";
import { ScopeRow } from "./privacy-rows.js";
import { bodySaid } from "../shared/body-fields.js";
import { StillPrivate, useShare } from "./share-ask.js";
import { NB } from "./settings-words.js";
import { coachUnreached } from "./coach-reach.js";

/** @typedef {import("./privacy-scopes.js").ScopeId} ScopeId */

/** @param {{ base: string, mode?: 'demo'|'suivi'|'solo' }} props */
export function PrivacyView({ base }) {
  const w = useWorld();
  const nav = useNav();
  const toast = useToast();
  const now = useNow(30000);
  const [whyOpen, setWhyOpen] = useState(false);
  const me = w.clients.find(c => c.id === w.me.clientId) || null;
  const coach = w.coach;
  // Redonner un partage : ce qui deviendrait visible est dit d'abord, et l'élève choisit (VE-10).
  const again = useShare({ w, me, coach: coach ? coach.firstName : "", unreached: coachUnreached(w) });
  if (!me || !coach) {
    return html`<div class="scroll">
      <${TopBar} title="Confidentialité" fallback=${`${base}/moi`} />
      <div class="page"><${Empty} icon="smartphone" title="Tout reste sur ce téléphone"
        text="Personne d'autre ne voit tes données. Tu peux les exporter ou les effacer dans Moi."
        action=${html`<${Button} kind="soft" onClick=${() => nav.go(`${base}/moi/donnees`)}>Voir mes données<//>`} /></div>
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
  const pain = E.rulesOf(w, me.id).painThreshold; // transmise même sans partage
  // Taille, âge et sexe notés par le coach (ou apportés par l'élève) : ses données, à relire ici.
  const fiche = unreached ? "" : bodySaid(me, E.todayOf(me, now));
  const cyclePreview = cycleOn && consent.cycle === "phase" ? E.coachCycleView(w, me.id, now) : null;

  /** @param {ScopeId} id @param {boolean|'rien'|'phase'} value */
  const set = (id, value) => {
    if (value === true) { again.share(/** @type {any} */ (id)); return; }
    const t = Date.now();
    const token = store.update(`Partage : ${scopeOf(id).title.toLowerCase()}`, x => E.setConsent(x, { clientId: me.id, scope: id, value }, t));
    if (token) toast(consentReceipt(id, value, name, unreached, habits, pain), { icon: value === false || value === "rien" ? "eye-off" : "eye", undo: () => store.revert(token) });
  };
  // Téléphone d'un élève invité (EQ-15) : « Pas encore consulté » ferait croire que le coach pourra le consulter.
  const seen = (/** @type {ScopeId} */ id) => (!isShared(consent, id, cycleOn) ? `Non partagé${NB}: ${name} ne le voit pas`
    : unreached ? "Reste sur ce téléphone (démo)" : seenText(views[id], now, tz, name));
  /** Pourquoi, périmètre par périmètre. @param {ScopeId} id */
  const why = id => (id === "forme" ? `${scopeOf(id).why} ${formeSafety(name, pain, unreached)}` : scopeOf(id, habits).why);
  /** @param {ScopeId} id */
  const when = id => (id === "sante" ? (unreached ? "Reste sur ce téléphone (démo)" : healthSeen(me.health, name, tz)) : seen(id));

  return html`<div class="scroll">
    <${TopBar} title=${`Ce ${E.queNom(name)} voit`} fallback=${`${base}/moi`} />
    <div class="page wrap-rows">
      <p class="sc-page-lead">Tu choisis, et tu peux changer d'avis.</p>
      ${unreached && html`<div class="sc-reach"><${Notice} tone="warn" icon="smartphone">Démo${NB}: ${name} ne reçoit rien de ce téléphone. Ces réglages disent seulement ce que tu acceptes de partager.<//></div>`}

      <section class="section">
        <div class="sc-scopes">
          <${ScopeRow} scope=${scopeOf("seances")} on=${true} coach=${name} why="" />
          <${ScopeRow} scope=${scopeOf("sante")} on=${true} coach=${name} why="">
            <div class="mt4"><button type="button" class="link" onClick=${() => nav.go(`${base}/sante`)}>${me.health && me.health.date ? "Voir mes réponses" : "Remplir le questionnaire"}</button></div>
          <//>
          ${TOGGLE_SCOPES.map(id => html`<${ScopeRow} key=${id} scope=${scopeOf(id, habits)} on=${!!consent[id]} coach=${name}
            what=${id === "nutrition" ? mealsWhat(E.nutritionModeOf(me), habits) : id === "forme" && !consent.forme && !unreached ? `${name} voit seulement une douleur à partir de ${pain}/10.` : undefined}
            why="" onChange=${(/** @type {boolean} */ v) => set(id, v)}>
              ${!!consent[id] && html`<${StillPrivate} id=${id} left=${again.hidden(id)} coach=${name} onShow=${() => again.showAll(id)} />`}
            <//>`)}
          ${showCycle && (cycleOn
            ? html`<${ScopeRow} scope=${scopeOf("cycle")} on=${consent.cycle === "phase"} coach=${name} right=${null} why="">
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
                what="Le suivi du cycle est désactivé." why="">
                <div class="mt4"><button type="button" class="link" onClick=${() => nav.go(`${base}/cycle`)}>Ouvrir Mon cycle<//></div>
              <//>`)}
        </div>
      </section>

      <section class="section">
        <${List}>
          <${Row} icon="circle-help" tone="neutral" title="Pourquoi, et quand ${name} l'a vu" onClick=${() => setWhyOpen(true)} />
        <//>
        ${!unreached && html`<p class="sc-hint">Ce que tu ne partages pas n'apparaît pas chez ${name}, sauf une alerte de santé.</p>`}
      </section>
    </div>
    <${Sheet} open=${whyOpen} onClose=${() => setWhyOpen(false)} title=${`Ce ${E.queNom(name)} voit`}
      footer=${html`<${Button} kind="secondary" onClick=${() => setWhyOpen(false)}>J'ai compris<//>`}>
      <div class="sc-whys">
        ${SCOPES.filter(s => s.id !== "cycle" || showCycle).map(s => html`<div class="sc-why" key=${s.id}>
          <div class="sc-scope-t">${scopeOf(s.id, habits).title}</div>
          <div class="sc-scope-what">${s.id === "cycle" && !cycleOn ? `Si tu actives le suivi, il reste privé tant que tu ne choisis pas de le partager avec ${name}.` : why(s.id)}</div>
          ${(s.id !== "cycle" || cycleOn) && when(s.id) && html`<div class="sc-seen"><${Icon} name=${isShared(consent, s.id, cycleOn) ? "eye" : "eye-off"} /><span>${when(s.id)}</span></div>`}
        </div>`)}
        ${fiche && html`<div class="sc-why"><div class="sc-scope-t">Ta fiche</div><div class="sc-scope-what">${name} voit aussi${NB}: ${fiche}. Ça sert à calculer tes repères. Une erreur${NB}? Dis-le à ${name}.</div></div>`}
        <div class="sc-why"><div class="sc-scope-t">Son copilote IA</div><div class="sc-scope-what">Si ${name} le demande, il peut résumer ce que tu partages, jamais le reste, pour l'aider à te répondre.</div></div>
        <div class="sc-why"><div class="sc-scope-t">Tes données</div><div class="sc-scope-what">Elles servent uniquement à ton suivi. Tu peux les exporter à tout moment, dans Moi, « Mes données ».</div></div>
      </div>
    <//>
    ${again.sheet}
  </div>`;
}

