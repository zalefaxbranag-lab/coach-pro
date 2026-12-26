// @ts-check
/* « Mon cycle » : facultatif et privé. Une question : comment tu te sens aujourd'hui ? La réponse change la séance du jour tout de suite,
   sous ses yeux (cycle-note.js) ; le calendrier seul ne change rien, et le programme non plus. Autour : l'anneau du jour, une estimation des
   prochaines règles si le cycle est régulier (simple moyenne), ce qui peut aider, et ce que les notes montrent d'un cycle à l'autre.
   Jamais d'ovulation ni de « fenêtre ». Partage avec le coach : rien, le jour, ou le jour et le ressenti, avec l'aperçu exact.
   Grossesse ou accouchement récent (`info.paused`, VE-07) : ni compte des jours, ni date, ni séance adaptée au cycle, ni « aucune règle
   depuis trois mois » ; des saignements notés là renvoient vers la sage-femme, le médecin ou la maternité. */
import { html, useMemo, useRef, useState } from "../../lib/html.js";
import { store, useWorld, useNow } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import * as E from "../../engine/index.js";
import { signsOf, tipsFor, SEE_SOMEONE } from "../../domain/cycle-day.js";
import { Button, Choices, Empty, IconButton, Notice, SectionHead, Segmented, Toggle, TopBar } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { Sheet } from "../../ui/sheet.js";
import { useReveal } from "../../ui/reveal.js";
import { useToast } from "../../ui/screen.js";
import { APP_NAME } from "../../config.js";
import { diffDays, fmtDM, fmtLong } from "../../lib/dates.js";
import { cap } from "../../lib/format.js";
import { scrollInto } from "../../lib/scroll.js";
import { flowLabel, feelLabel, cycleStrip, cycleCurve, curveSaid, cycleObservation, longGap } from "./cycle-insight.js";
import { CycleRing, FeelCurve, NextLine } from "./cycle-parts.js";
import { FeelPick, FlowPick, SessionEffect, logCycleNote } from "./cycle-note.js";
import { CYCLE_SHARES, consentReceipt, cycleSeenLine, cycleShareOf } from "./privacy-scopes.js";
import { coachUnreached } from "./coach-reach.js";
import { useStart } from "./start.js";
import { NB } from "./settings-words.js";

/** @typedef {import("./cycle-note.js").Patch} Patch */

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
  const [flowOpen, setFlowOpen] = useState(false), cal = useRef(/** @type {HTMLElement|null} */ (null));
  const me = w.clients.find(c => c.id === w.me.clientId) || null;
  const run = useStart({ w, me, now, base });
  const fx = useMemo(() => (me && me.cycle && me.cycle.enabled ? E.cycleEffect(w, me.id, now) : null), [w, me, now]);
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

  /** @param {string} date @param {Patch} patch */
  const log = (date, patch) => logCycleNote(me.id, date, patch);
  // « Abondant » touché : à qui en parler s'affiche plus bas, et vient à l'écran (sur un petit téléphone, la barre du bas le cachait).
  const note = days[today] && days[today].cycle, seeBox = useReveal(enabled && !!note && note.flow === "abondant", { atMount: false });

  if (!enabled) {
    const enable = () => {
      const t = Date.now();
      // Sans réponse, on ne sait pas : « je ne sais pas » (pas d'estimation de date), jamais un « non » inventé.
      const token = store.update("Suivi du cycle activé", x => E.setCycleSettings(x, { clientId: me.id, enabled: true, regular: regularArg(regular || "nsp"), showOnHome: true }, t));
      if (token) toast(coach ? `Suivi activé. Il reste privé${NB}: ${name} ne voit rien.` : "Suivi activé. Tout reste sur ce téléphone.", { tone: "ok", undo: () => store.revert(token) });
    };
    return html`<div class="scroll">
      <${TopBar} title="Mon cycle" fallback=${`${base}/moi`} />
      <div class="page wrap-rows">
        <div class="sc-cycle-intro">
          <span class="sc-cycle-ico" aria-hidden="true"><${Icon} name="droplet" /></span>
          <h2 class="h2">Tes séances suivent ton cycle</h2>
          <p class="sc-page-lead">Les jours où ça ne va pas, tu le dis en deux touches et ta séance s'allège tout de suite. Facultatif et privé.</p>
        </div>
        <ul class="sc-bullets">
          <li><${Icon} name="smile" /><span>Tu notes comment tu te sens${NB}: crampes, fatigue, mal de tête.</span></li>
          <li><${Icon} name="wand-sparkles" /><span>Ta séance du jour s'adapte. Ton programme, lui, ne bouge pas, et tu peux toujours garder la séance normale.</span></li>
          <li><${Icon} name="lock" /><span>${coach ? `Privé par défaut${NB}: ${name} ne voit rien, sauf si tu choisis de partager.` : "Tout reste sur ce téléphone."} ${APP_NAME} ne fait aucune prévision de fertilité.</span></li>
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
  const obs = cycleObservation(days, today), curve = cycleCurve(days, today, info.avgLength);
  const paused = info.paused;
  const gap = !paused && longGap(cy, days, today);
  const todayNote = days[today] && days[today].cycle;
  const share = cycleShareOf(me.consent), adapt = !(cy && cy.adapt === false);
  const preview = coach && share !== "rien" ? E.coachCycleView(w, me.id, now) : null;
  const signs = signsOf(todayNote), felt = !!(todayNote && (todayNote.feel || signs.length)), flow = (todayNote && todayNote.flow) || "";
  const hard = curve ? curve.hard : [];
  // À qui en parler : quand ça pèse aujourd'hui (flux abondant, règles de plus d'une semaine, jours difficiles à chaque cycle), pas en permanence.
  const see = !paused && (flow === "abondant" || (info.inPeriod && (info.day || 0) > 7) || (!!todayNote && todayNote.feel === 1 && hard.length > 1));
  const starting = !paused && !info.inPeriod && (!info.day || info.day >= 18), showFlow = info.inPeriod || !!flow || flowOpen;
  const plan = fx ? fx.plan : E.todayFor(w, me.id, now), next = plan && plan.agenda && plan.agenda.next;
  // Les conseils suivent la journée : pas de « entre les séries » un jour de repos, ni pour une séance devenue marche et mobilité.
  const calm = fx ? fx.plan.mode === "legere" : !(plan && plan.inProgress), tips = paused ? [] : tipsFor(signs, 2, calm);
  // Un jour sans séance : la note sert quand même, et le lien avec la prochaine se dit une fois.
  const rest = !plan || plan.kind === "faite" || plan.inProgress ? "" : next
    ? `Pas de séance aujourd'hui. La prochaine${NB}: ${E.dayWord(next.date, today)}. Note ton ressenti ce jour-là, elle s'adaptera.` : "Pas de séance aujourd'hui.";
  // Les jours souvent durs approchent : on prévient, sans rien alléger d'avance.
  const soon = !paused && adapt && !!info.nextPeriod && hard.some(d => d <= 3) && diffDays(today, info.nextPeriod) >= 0 && diffDays(today, info.nextPeriod) <= 3;
  const begin = () => { const token = log(today, { flow: "moyen" }); if (token) toast("Jour 1 noté.", { icon: "droplet", undo: () => store.revert(token) }); };

  /** @param {'rien'|'phase'|'ressenti'} v */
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
  /** @param {boolean} on */
  const setAdapt = on => {
    const token = store.update(on ? "Séances adaptées au cycle" : "Séances non adaptées au cycle", x => E.setCycleSettings(x, { clientId: me.id, adapt: on }, Date.now()));
    if (token) toast(on ? "Ta séance du jour suit ce que tu notes ici." : "Ce que tu notes ici ne change plus ta séance.", { undo: () => store.revert(token) });
  };
  // Pastille sur l'accueil (K13) : mise à l'activation, et retirée d'un toucher ici.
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
      ${paused ? html`<div class="card pad-l sc-cycle-now">
        <div class="h2">Pas de compte des jours</div>
        <p class="small sub">${paused === "nsp"
          ? "Tu as répondu « je ne sais pas » à la question sur la grossesse : pas de date estimée en attendant. Quand tu sais, mets à jour ta santé."
          : "Grossesse ou accouchement récent : ni jour du cycle, ni date estimée. Tes notes restent là, et tu peux continuer à en ajouter."}</p>
        <div class="mt4"><button type="button" class="link" onClick=${() => nav.go(`${base}/sante`)}>Mettre à jour ma santé</button></div>
      </div>` : html`<div class="card sc-cy-hero" role="group" aria-label=${info.day ? `Jour ${info.day} de ton cycle` : "Ton cycle"}>
        <${CycleRing} info=${info} />
        <div class="sc-cy-hero-t">
          <h2 class="h3">${!info.day ? `Tes dernières règles${NB}?` : info.inPeriod ? "Règles en cours" : "Hors règles"}</h2>
          ${info.day ? html`<${NextLine} info=${info} today=${today} />` : html`<p class="small sub">Note leur premier jour${NB}: le compte commence là.</p>`}
        </div>
        ${starting && html`<div class="sc-cy-begin"><${Button} kind="secondary" block icon="droplet" onClick=${begin}>Mes règles commencent<//>
          ${/* Première fois : elles ont le plus souvent commencé un autre jour, le calendrier est plus bas. */ !info.day && html`<${Button} kind="ghost" block onClick=${() => scrollInto(cal.current, "center")}>C'était un autre jour<//>`}</div>`}
      </div>`}

      ${info.bleeding && paused === "grossesse" && html`<div class="mt12"><${Notice} tone="warn" icon="heart" title="Des saignements ?">Pendant une grossesse, ou s'ils sont abondants après un accouchement, appelle ta sage-femme, ton médecin ou la maternité. S'ils sont très abondants ou si tu te sens mal, appelle le 15.<//></div>`}
      ${gap && html`<div class="mt12"><${Notice} tone="info" icon="info">Aucune règle notée depuis plus de 3 mois. Si ce n'est pas un oubli de saisie, parles-en à un professionnel de santé.<//></div>`}

      <section class="section">
        <${SectionHead} title=${`Comment tu te sens${NB}?`} action=${html`<span class="small muted">Aujourd'hui</span>`} />
        <div class="card pad sc-cy-note">
          <${FeelPick} value=${todayNote} onLog=${(/** @type {Patch} */ p) => log(today, p)} />
          ${!felt && adapt && !paused && fx && html`<p class="small sub sa-p">Ta séance du jour s'adapte à ta réponse.</p>`}
        </div>
      </section>

      ${!paused && html`<div class="sc-cy-fx-wrap" aria-live="polite">
        ${soon && !felt && html`<p class="sc-hint">Tes jours les plus durs approchent. Rien ne change d'avance${NB}: note ton ressenti, ta séance suivra.</p>`}
        <${SessionEffect} fx=${fx} noted=${felt} off=${!adapt} rest=${rest} onStart=${run.start} />
      </div>`}

      ${/* Après ce que la séance devient, jamais avant : la réponse se voit sans faire défiler. */ ""}
      <div class="card pad sc-cy-note mt12">
        ${showFlow ? html`<${FlowPick} value=${todayNote} onLog=${(/** @type {Patch} */ p) => log(today, p)} />`
          : html`<button type="button" class="sc-cy-more" onClick=${() => setFlowOpen(true)}><${Icon} name="droplet" size=${16} />Noter un flux</button>`}
      </div>

      ${(tips.length > 0 || see) && html`<section class="section">
        <${SectionHead} title="Ce qui peut aider" />
        ${tips.length > 0 && html`<ul class="card sc-cy-tips">${tips.map(t => html`<li key=${t.id}><span class="tile rose" aria-hidden="true"><${Icon} name=${t.icon} /></span>
          <span class="grow stack" style="--gap:2px"><b>${t.title}</b><span class="small sub">${t.text}</span></span></li>`)}</ul>`}
        ${see && html`<div ref=${seeBox} class=${tips.length ? "mt12" : ""}><${Notice} tone="info" icon="heart">${SEE_SOMEONE}<//></div>`}
      </section>`}

      ${!paused && curve && html`<section class="section">
        <${SectionHead} title="D'un cycle à l'autre" />
        <div class="card pad stack" style="--gap:12px">
          <div class="stack" style="--gap:3px"><p class="sc-obs">${curveSaid(curve).title}</p><p class="small sub sa-p">${curveSaid(curve).sub}</p></div>
          ${curve.noted > 1 && html`<${FeelCurve} curve=${curve} day=${info.day} />`}
          ${obs && obs.pattern !== "aucun" && html`<p class="small sc-obs-more"><${Icon} name="trending-up" size=${16} /><span>${obs.text}</span></p>`}
        </div>
      </section>`}

      <section class="section" ref=${cal}>
        <${SectionHead} title="Noter un autre jour" action=${html`<span class="xs muted">${fmtDM(strip[0].date)} – ${fmtDM(strip[strip.length - 1].date)}</span>`} />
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

    </div>
    ${run.sheets}

    <${Sheet} open=${setOpen} onClose=${() => setSetOpen(false)} title="Réglages du cycle"
      footer=${html`<${Button} kind="secondary" onClick=${() => setSetOpen(false)}>Terminé<//>`}>
      <div class="stack" style="--gap:24px">
        ${coach && html`<div class="stack" style="--gap:10px">
          <span class="sc-set-l">Ce ${E.queNom(name)} voit</span>
          <div class="seg-fit"><${Segmented} value=${share} label=${`Cycle : ce ${E.queNom(name)} voit`} options=${CYCLE_SHARES} onChange=${setShare} /></div>
          <div class="sc-preview-line">${preview
            ? html`<${Icon} name="eye" /><span>${name} ${coachUnreached(w) ? "verrait" : "voit"}${NB}: « ${cycleSeenLine(preview)} »</span>`
            : html`<${Icon} name="eye-off" /><span>${name} ne voit rien de ton cycle.</span>`}</div>
          <p class="xs muted">${share === "ressenti" ? `Jamais les dates ni ton flux. ${name} comprend pourquoi ta séance s'allège.` : `Jamais les dates ni ton flux. Une séance allégée se voit, sans la raison.`}</p>
        </div>`}
        <div class="stack" style="--gap:8px">
          <div class="sc-set">
            <span class="sc-set-l">Adapter mes séances</span>
            <${Toggle} checked=${adapt} label="Adapter mes séances à ce que je note" onChange=${setAdapt} />
          </div>
          <p class="xs muted">${adapt ? "La séance du jour s'allège quand tu notes des signes. Ton programme ne change pas." : "Tu notes, sans effet sur tes séances."}</p>
        </div>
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
            ? (paused ? "Pas de pastille en ce moment : les jours ne sont pas comptés." : info.day ? `Une pastille « Jour ${info.day} » en haut de ton accueil.` : "Une pastille avec le jour de ton cycle, en haut de ton accueil.")
            : "Rien sur ton accueil : ton cycle reste dans cet écran."}</p>
        </div>
        <${Button} kind="danger-soft" block icon="pause" onClick=${() => { setSetOpen(false); setOffOpen(true); }}>Désactiver le suivi<//>
      </div>
    <//>

    <${Sheet} open=${!!edit} onClose=${() => setEdit(null)} title=${edit ? cap(fmtLong(edit)) : ""}
      footer=${html`<${Button} kind="primary" onClick=${() => setEdit(null)}>Terminé<//>`}>
      ${edit && html`<div class="sc-cy-note"><${FeelPick} value=${days[edit] && days[edit].cycle} onLog=${(/** @type {Patch} */ p) => log(edit, p)} />
        <${FlowPick} value=${days[edit] && days[edit].cycle} onLog=${(/** @type {Patch} */ p) => log(edit, p)} /></div>`}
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
