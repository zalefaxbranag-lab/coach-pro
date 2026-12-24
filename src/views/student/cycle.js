// @ts-check
/* « Mon cycle » : facultatif et privé. Jour du cycle, règles en cours ou non, estimation des prochaines règles si le
   cycle est régulier (simple moyenne), bande des 5 dernières semaines, saisie en deux gestes, observation
   personnelle après deux cycles notés. Jamais d'ovulation, de « fenêtre » ni de conseil automatique ; le plan ne
   change pas tout seul. Partage avec le coach : « Rien » ou « Phase seulement », avec l'aperçu exact.
   Grossesse ou accouchement récent (`info.paused`, VE-07) : ni compte des jours, ni date, ni « aucune règle depuis trois
   mois » ; des saignements notés là renvoient vers la sage-femme, le médecin ou la maternité. */
import { html, useState } from "../../lib/html.js";
import { store, useWorld, useNow } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import * as E from "../../engine/index.js";
import { Button, Choices, Empty, IconButton, Notice, SectionHead, Segmented, Toggle, TopBar } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { Sheet } from "../../ui/sheet.js";
import { useToast } from "../../ui/screen.js";
import { APP_NAME } from "../../config.js";
import { diffDays, fmtDM, fmtLong } from "../../lib/dates.js";
import { cap, plural } from "../../lib/format.js";
import { FLOWS, FEELS, flowLabel, feelLabel, cycleStrip, cycleObservation, longGap } from "./cycle-insight.js";
import { consentReceipt } from "./privacy-scopes.js";
import { coachUnreached } from "./coach-reach.js";
import { NB } from "./settings-words.js";

/** @typedef {import("./cycle-insight.js").Flow} Flow */
/** @typedef {{ flow: Flow, feel?: 1|2|3 }} CycleNote */

const REGULAR = /** @type {{ value: 'oui'|'non'|'nsp', label: string }[]} */ ([
  { value: "oui", label: "Oui" },
  { value: "non", label: "Non" },
  { value: "nsp", label: "Je ne sais pas" },
]);
const WEEK = ["L", "M", "M", "J", "V", "S", "D"];
/** Réponse « cycle régulier ? » pour le moteur : oui, non, ou « je ne sais pas » gardé tel quel. @param {'oui'|'non'|'nsp'} v */
const regularArg = v => (v === "nsp" ? "nsp" : v === "oui");

/** @param {{ base: string, mode?: 'demo'|'suivi'|'solo' }} props */
export function CycleView({ base }) {
  const w = useWorld();
  const toast = useToast();
  const nav = useNav();
  const now = useNow(60000);
  const [regular, setRegular] = useState(/** @type {'oui'|'non'|'nsp'|null} */ (null));
  const [offOpen, setOffOpen] = useState(false), [setOpen, setSetOpen] = useState(false);
  const [edit, setEdit] = useState(/** @type {string|null} */ (null));
  const me = w.clients.find(c => c.id === w.me.clientId) || null;
  if (!me) {
    return html`<div class="scroll"><${TopBar} title="Mon cycle" fallback=${`${base}/moi`} />
      <div class="page"><${Empty} icon="user" title="Aucun profil" text="Choisis un élève dans le menu de la démo." /></div></div>`;
  }
  const coach = w.coach;
  const name = coach ? coach.firstName : "";
  const today = E.todayOf(me, now);
  const days = (w.days && w.days[me.id]) || {};
  const cy = me.cycle;
  const enabled = !!(cy && cy.enabled);
  const logged = Object.values(days).filter(d => d && d.cycle).length;

  /** @param {string} date @param {Flow} flow @param {1|2|3|undefined} feel */
  const log = (date, flow, feel) => {
    const t = Date.now();
    /** @type {any} */
    const args = { clientId: me.id, flow, date };
    if (feel) args.feel = feel;
    store.update("Cycle noté", x => E.logCycle(x, args, t));
  };

  if (!enabled) {
    const enable = () => {
      const t = Date.now();
      // Sans réponse, on ne sait pas : « je ne sais pas » (pas d'estimation de date), jamais un « non » inventé.
      const token = store.update("Suivi du cycle activé", x => E.setCycleSettings(x, { clientId: me.id, enabled: true, regular: regularArg(regular || "nsp") }, t));
      if (token) toast(coach ? `Suivi activé. Il reste privé${NB}: ${name} ne voit rien.` : "Suivi activé. Tout reste sur ce téléphone.", { tone: "ok", undo: () => store.revert(token) });
    };
    return html`<div class="scroll">
      <${TopBar} title="Mon cycle" fallback=${`${base}/moi`} />
      <div class="page wrap-rows">
        <div class="sc-cycle-intro">
          <span class="sc-cycle-ico" aria-hidden="true"><${Icon} name="droplet" /></span>
          <h2 class="h2">Suivre ton cycle</h2>
          <p class="sc-page-lead">Facultatif et privé. Pour mieux comprendre ton énergie d'une semaine à l'autre. ${APP_NAME} ne fait aucune prévision de fertilité.</p>
        </div>
        <ul class="sc-bullets">
          <li><${Icon} name="lock" /><span>${coach ? `Privé par défaut${NB}: ${name} ne voit rien, sauf si tu choisis de partager.` : "Tout reste sur ce téléphone."}</span></li>
          <li><${Icon} name="calendar" /><span>Tu notes tes règles et ton ressenti, en deux gestes.</span></li>
          <li><${Icon} name="sliders-horizontal" /><span>Ton plan ne change jamais tout seul.</span></li>
        </ul>
        <section class="section">
          <${SectionHead} title=${`Cycle plutôt régulier${NB}?`} />
          <${Choices} value=${regular} options=${REGULAR} cols=${3} label="Cycle plutôt régulier ?" onChange=${setRegular} />
          ${regular && html`<p class="sc-hint">${regular === "oui"
            ? "Une estimation de la date de tes prochaines règles s'affichera. Rien de plus."
            : "Pas d'estimation de date : seulement tes notes. Tu pourras changer ce réglage."}</p>`}
        </section>
        ${logged > 0 && html`<div class="mt16"><${Notice} tone="neutral" icon="rotate-ccw">${logged === 1 ? "Ton jour déjà noté est gardé : il réapparaîtra." : `Tes ${logged} jours déjà notés sont gardés : ils réapparaîtront.`}<//></div>`}
        <div class="mt24"><${Button} kind="primary" size="l" block onClick=${enable}>Activer le suivi<//></div>
      </div>
    </div>`;
  }

  const info = E.cycleInfo(me, days, today);
  const strip = cycleStrip(days, today);
  const obs = cycleObservation(days, today);
  const paused = info.paused;
  const gap = !paused && longGap(cy, days, today);
  const todayNote = days[today] && days[today].cycle;
  const share = me.consent && me.consent.cycle === "phase" ? "phase" : "rien";
  const preview = coach && share === "phase" ? E.coachCycleView(w, me.id, now) : null;
  const late = !!(info.nextPeriod && info.nextPeriod < today);

  /** @param {'rien'|'phase'} v */
  const setShare = v => {
    const t = Date.now();
    const token = store.update("Partage du cycle", x => E.setCycleSettings(x, { clientId: me.id, share: v }, t));
    if (token) toast(consentReceipt("cycle", v, name, coachUnreached(w)), { icon: v === "rien" ? "eye-off" : "eye", undo: () => store.revert(token) });
  };
  /** @param {'oui'|'non'|'nsp'} reg */
  const setReg = reg => {
    const t = Date.now();
    store.update("Cycle régulier", x => E.setCycleSettings(x, { clientId: me.id, regular: regularArg(reg) }, t));
  };
  // Les trois réponses de l'activation, gardées telles quelles (ED-32) : « Je ne sais pas » ne devient jamais « Non ».
  const regNow = cy && cy.unsure ? "nsp" : cy && cy.regular ? "oui" : "non";
  // Pastille sur l'accueil (K13) : non par défaut, le cycle reste dans cet écran.
  const onHome = !!(cy && cy.showOnHome === true);
  /** @param {boolean} on */
  const setHome = on => {
    const t = Date.now();
    const token = store.update(on ? "Cycle sur l'accueil" : "Cycle retiré de l'accueil", x => E.setCycleSettings(x, { clientId: me.id, showOnHome: on }, t));
    if (token) toast(on ? "Le jour de ton cycle s'affiche sur l'accueil." : "Ton cycle n'apparaît plus sur l'accueil.", { icon: on ? "eye" : "eye-off", undo: () => store.revert(token) });
  };
  /** @param {boolean} erase */
  const disable = erase => {
    const t = Date.now();
    const token = store.update(erase ? "Cycle effacé" : "Suivi du cycle désactivé", x => {
      const y = E.setCycleSettings(x, { clientId: me.id, enabled: false }, t);
      return erase ? E.clearCycleDays(y, { clientId: me.id }, t) : y;
    });
    setOffOpen(false);
    if (token) toast(erase ? "Suivi désactivé et jours notés effacés." : "Suivi désactivé. Tes jours notés sont gardés.", { undo: () => store.revert(token) });
  };

  return html`<div class="scroll">
    <${TopBar} title="Mon cycle" fallback=${`${base}/moi`}
      right=${html`<${IconButton} icon="sliders-horizontal" label="Réglages du cycle" onClick=${() => setSetOpen(true)} />`} />
    <div class="page wrap-rows">
      <div class="card pad-l sc-cycle-now">
        <div class="sc-cycle-top">
          <div class="stack" style="--gap:2px">
            <div class="sc-cycle-day">${paused ? "Pas de compte des jours" : info.day ? `Jour ${info.day}` : "Pas encore de règles notées"}</div>
          </div>
          ${info.day && html`<span class=${`sc-period${info.inPeriod ? " on" : ""}`}><${Icon} name="droplet" />${info.inPeriod ? "Règles en cours" : "Hors règles"}</span>`}
        </div>
        ${paused && html`<p class="small sub">${paused === "nsp"
          ? "Tu as répondu « je ne sais pas » à la question sur la grossesse : pas de date estimée en attendant. Quand tu sais, mets à jour ta santé."
          : "Grossesse ou accouchement récent : ni jour du cycle, ni date estimée. Tes notes restent là, et tu peux continuer à en ajouter."}</p>
          <div class="mt4"><button type="button" class="link" onClick=${() => nav.go(`${base}/sante`)}>Mettre à jour ma santé</button></div>`}
        ${!paused && !info.day && html`<p class="small sub">Note le premier jour de tes prochaines règles : le compte des jours commence là.</p>`}
        ${info.nextPeriod && html`<p class="sc-cycle-next"><${Icon} name="calendar" /><span>${late
          ? `${E.endDot(`Estimation${NB}: vers le ${fmtDM(info.nextPeriod)}`)} Les cycles varient d'un mois à l'autre.`
          : `Prochaines règles vers le ${fmtDM(info.nextPeriod)}, estimation`}</span></p>`}
        ${info.avgLength && html`<p class="xs muted">Cycle moyen${NB}: ${info.avgLength} jours, d'après tes notes.</p>`}
      </div>

      ${info.bleeding && paused === "grossesse" && html`<div class="mt12"><${Notice} tone="warn" icon="heart" title="Des saignements ?">Pendant une grossesse, ou s'ils sont abondants après un accouchement, appelle ta sage-femme, ton médecin ou la maternité. S'ils sont très abondants ou si tu te sens mal, appelle le 15.<//></div>`}
      ${gap && html`<div class="mt12"><${Notice} tone="info" icon="info">Aucune règle notée depuis plus de 3 mois. Si ce n'est pas un oubli de saisie, parles-en à un professionnel de santé.<//></div>`}

      <section class="section">
        <${SectionHead} title="Noter aujourd'hui" />
        <div class="card pad">
          <${CycleLog} value=${todayNote} onLog=${(/** @type {Flow} */ f, /** @type {any} */ feel) => log(today, f, feel)} />
          ${todayNote && html`<p class="sc-saved"><${Icon} name="circle-check" />Noté pour aujourd'hui.</p>`}
        </div>
      </section>

      <section class="section">
        <${SectionHead} title="Cinq dernières semaines" action=${html`<span class="xs muted">${fmtDM(strip[0].date)} – ${fmtDM(strip[strip.length - 1].date)}</span>`} />
        <div class="card pad">
          <div class="sc-strip sc-wd" aria-hidden="true">${WEEK.map((d, i) => html`<span key=${i}>${d}</span>`)}</div>
          <div class="sc-strip" role="group" aria-label="Tes cinq dernières semaines ; touche un jour pour le noter">
            ${strip.map(d => {
              const editable = !d.future && diffDays(d.date, today) <= 40;
              const what = d.logged ? [d.period ? `règles, flux ${flowLabel(d.flow).toLowerCase()}` : "sans règles", d.feel ? `ressenti ${feelLabel(d.feel).toLowerCase()}` : ""].filter(Boolean).join(", ") : "rien de noté";
              const cls = ["sc-cell", d.period && "period", d.start && "start", d.logged && !d.period && "logged", d.today && "today", d.future && "future"].filter(Boolean).join(" ");
              return html`<button type="button" key=${d.date} class=${cls} disabled=${!editable}
                  aria-label=${`${cap(fmtLong(d.date))} : ${d.future ? "à venir" : what}`} onClick=${() => setEdit(d.date)}>
                <span class="n">${d.day}</span>
                ${d.feel === 1 && html`<i class="f" aria-hidden="true"></i>`}
              </button>`;
            })}
          </div>
          <div class="sc-legend" aria-hidden="true">
            <span><i class="sw period"></i>Règles</span>
            <span><i class="sw logged"></i>Noté, sans règles</span>
            <span><i class="sw feel"></i>Ressenti difficile</span>
          </div>
        </div>
      </section>

      ${!paused && html`<section class="section">
        <${SectionHead} title="Ce que tes notes montrent" />
        ${obs
          ? html`<div class="card pad stack" style="--gap:8px">
              <p class="sc-obs">${obs.text}</p>
              <p class="small sub">${coach
                ? `Ton plan ne change pas tout seul : parles-en à ${name} si tu veux l'ajuster.`
                : "Ton plan ne change pas tout seul : tu peux changer de programme dans Moi si tu le souhaites."}</p>
              <p class="xs muted">${`D'après ${plural(obs.cycles, "début de règles noté", "débuts de règles notés")}. Ça reste une observation.`}</p>
            </div>`
          : html`<p class="sc-hint">Après deux cycles notés, tu verras ici ce que tes notes montrent. Rien n'est déduit avant.</p>`}
      </section>`}

    </div>

    <${Sheet} open=${setOpen} onClose=${() => setSetOpen(false)} title="Réglages du cycle"
      footer=${html`<${Button} kind="secondary" onClick=${() => setSetOpen(false)}>Terminé<//>`}>
      <div class="stack" style="--gap:24px">
        ${coach && html`<div class="stack" style="--gap:10px">
          <span class="sc-set-l">Ce ${E.queNom(name)} voit</span>
          <div class="seg-fit"><${Segmented} value=${share} label=${`Cycle : ce ${E.queNom(name)} voit`}
            options=${[{ value: "rien", label: "Rien" }, { value: "phase", label: "Phase seulement" }]} onChange=${setShare} /></div>
          <div class="sc-preview-line">${preview
            ? html`<${Icon} name="eye" /><span>${name} ${coachUnreached(w) ? "verrait" : "voit"}${NB}: « ${preview.label} »</span>`
            : html`<${Icon} name="eye-off" /><span>${name} ne voit rien de ton cycle.</span>`}</div>
          <p class="xs muted">Jamais les dates ni le détail de tes notes.</p>
        </div>`}
        <div class="stack" style="--gap:8px">
          <div class="stack" style="--gap:8px">
            <span class="sc-set-l">Cycle plutôt régulier${NB}?</span>
            <${Choices} value=${regNow} options=${REGULAR} cols=${3} label="Cycle plutôt régulier ?" onChange=${setReg} />
          </div>
          <p class="xs muted">${paused ? "En ce moment, aucune date n'est estimée." : regNow === "oui" ? "Une estimation de la date de tes prochaines règles s'affiche."
            : regNow === "nsp" ? "Pas d'estimation de date : seulement tes notes. Tu pourras répondre plus tard." : "Pas d'estimation de date : seulement tes notes."}</p>
          <div class="sc-set sc-set-sep">
            <span class="sc-set-l">Afficher sur l'accueil</span>
            <${Toggle} checked=${onHome} label="Afficher le jour du cycle sur l'accueil" onChange=${setHome} />
          </div>
          <p class="xs muted">${onHome
            ? (paused ? "Pas de pastille en ce moment : les jours ne sont pas comptés." : info.day ? `Une pastille « Cycle · J${info.day} » en haut de ton accueil.` : "Une pastille avec le jour de ton cycle, en haut de ton accueil.")
            : "Rien sur ton accueil : ton cycle reste dans cet écran."}</p>
        </div>
        <${Button} kind="danger-soft" block icon="pause" onClick=${() => { setSetOpen(false); setOffOpen(true); }}>Désactiver le suivi<//>
      </div>
    <//>

    <${Sheet} open=${!!edit} onClose=${() => setEdit(null)} title=${edit ? cap(fmtLong(edit)) : ""}
      footer=${html`<${Button} kind="primary" onClick=${() => setEdit(null)}>Terminé<//>`}>
      ${edit && html`<${CycleLog} value=${days[edit] && days[edit].cycle} onLog=${(/** @type {Flow} */ f, /** @type {any} */ feel) => log(edit, f, feel)} />`}
    <//>

    <${Sheet} open=${offOpen} onClose=${() => setOffOpen(false)} title="Désactiver le suivi ?">
      <p class="sub sc-sheet-lead">${`Le suivi s'arrête${coach ? ` et ${name} ne voit plus rien de ton cycle` : ""}.`}${logged ? ` Que faire de ${logged === 1 ? "ton jour noté" : `tes ${logged} jours notés`}${NB}?` : ""}</p>
      <div class="stack" style="--gap:10px">
        ${logged > 0
          ? html`<button type="button" class="sc-opt" onClick=${() => disable(false)}>
              <span class="sc-opt-t">${logged === 1 ? "Garder mon jour noté" : "Garder mes jours notés"}</span>
              <span class="sc-opt-s">${logged === 1 ? "Il reste sur ce téléphone, invisible, et revient si tu réactives le suivi." : "Ils restent sur ce téléphone, invisibles, et reviennent si tu réactives le suivi."}</span>
            </button>
            <button type="button" class="sc-opt danger" onClick=${() => disable(true)}>
              <span class="sc-opt-t">Tout effacer</span>
              <span class="sc-opt-s">${logged === 1 ? "Supprime définitivement ton jour noté." : `Supprime définitivement tes ${logged} jours notés.`}</span>
            </button>`
          : html`<${Button} kind="danger" block onClick=${() => disable(false)}>Désactiver<//>`}
        <${Button} kind="ghost" block onClick=${() => setOffOpen(false)}>Annuler<//>
      </div>
    <//>
  </div>`;
}

/**
 * Saisie du jour : flux (aucun → abondant) puis ressenti (facultatif). Chaque geste enregistre.
 * @param {{ value: CycleNote|undefined|null, onLog: (flow: Flow, feel: 1|2|3|undefined) => void }} p
 */
function CycleLog({ value, onLog }) {
  const flow = value ? value.flow : null;
  const feel = value && value.feel ? value.feel : null;
  return html`<div class="stack" style="--gap:14px">
    <div class="stack" style="--gap:8px">
      <div class="sc-set-l">Flux des règles</div>
      <div class="sc-flow-seg seg-fit"><${Segmented} value=${flow} options=${FLOWS} label="Flux des règles" onChange=${(/** @type {Flow} */ f) => onLog(f, feel || undefined)} /></div>
    </div>
    <div class="stack" style="--gap:8px">
      <div class="sc-set-l">Ressenti <span class="muted">· facultatif</span></div>
      <${Choices} value=${feel} options=${FEELS} cols=${3} label="Ressenti"
        onChange=${(/** @type {1|2|3} */ v) => onLog(flow || "aucun", v)} />
    </div>
  </div>`;
}
