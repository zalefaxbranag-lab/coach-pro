// @ts-check
/* Bandeau « Démo — données fictives », toujours visible en démo, et son menu : changer d'espace ou d'élève,
   scénario en direct, nom de la démo, repartir de zéro. Pendant le direct, l'espace coach montre à côté la pastille
   du direct (LivePill : où en est Julie, pause, étape suivante), sans changer la hauteur du bandeau. */
import { html, useState } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { store, useWorld } from "../../lib/store.js";
import { FLAGS } from "../../config.js";
import * as LIVE from "../../demo/live.js";
import { Sheet } from "../../ui/sheet.js";
import { Icon } from "../../ui/icons.js";
import { List, Row, Avatar, Badge, SectionHead, Notice } from "../../ui/components.js";
import { useConfirm, useToast } from "../../ui/screen.js";
import { haptic } from "../../lib/haptics.js";
import { fmtDM } from "../../lib/dates.js";
import { todayOf } from "../../engine/index.js";
import { makeDemo } from "./spaces.js";
import { PersonalizeSheet } from "./personalize.js";
import { LiveControls, LivePill, liveStudent } from "./live-controls.js";
import { useWindowWidth } from "./window.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */

const LEVEL = { essentiel: "Essentiel", complet: "Complet", expert: "Expert" };

/**
 * Ce que montre le bandeau (pur) : direct en cours ou non, et la pastille du direct, seulement dans l'espace coach
 * (dans l'app élève, c'est la séance de Julie elle-même qui avance).
 * @param {World} w @param {'coach'|'eleve'} where @param {number} now
 * @returns {{ live: boolean, pill: boolean }}
 */
export function demoTopOf(w, where, now) {
  const live = LIVE.liveState(w, now).running;
  return { live, pill: live && where === "coach" && !!liveStudent(w) };
}

/** @param {{ where: 'coach'|'eleve' }} props */
export function DemoTop({ where }) {
  const w = useWorld();
  const [open, setOpen] = useState(false);
  const { live, pill } = demoTopOf(w, where, Date.now());
  // « · en direct » s'efface sur téléphone quand la pastille est là : elle le dit déjà (coach-c.css).
  return html`<div class=${pill ? "demo-top with-live" : "demo-top"}>
    <button type="button" class="demo-ribbon" aria-haspopup="dialog" onClick=${() => { haptic("tap"); setOpen(true); }}>
      <i class=${live ? "live" : ""} aria-hidden="true"></i>${live ? html`<span>Démo<span class="dr-more"> · en direct</span></span>` : "Démo · données fictives"}
      <${Icon} name="chevron-down" class="ico" />
    </button>
    ${pill && html`<${LivePill} />`}
  </div>
  <${DemoMenu} open=${open} onClose=${() => setOpen(false)} where=${where} />`;
}

/** @param {{ open: boolean, onClose: () => void, where: 'coach'|'eleve' }} props */
export function DemoMenu({ open, onClose, where }) {
  const w = useWorld();
  const nav = useNav();
  const confirm = useConfirm();
  const toast = useToast();
  const width = useWindowWidth();
  const [pick, setPick] = useState(false);
  const [perso, setPerso] = useState(false);
  const coach = w.coach;
  const me = w.clients.find(c => c.id === w.me.clientId) || null;
  /** @param {string} to */
  const go = to => { onClose(); nav.go(to); };
  const reset = async () => {
    const ok = await confirm({ title: "Repartir de zéro ?", text: "La démo revient à son état de départ : tes changements sont effacés. Le nom et la couleur restent.", confirmLabel: "Repartir de zéro", danger: true });
    if (!ok) return;
    onClose();
    try { await makeDemo(); toast("Démo remise à zéro.", { tone: "ok" }); nav.go(where === "eleve" ? "/eleve" : "/coach", { replace: true }); }
    catch { toast("La démo n'a pas pu être recréée. Réessaie.", { tone: "danger" }); }
  };
  return html`
  <${Sheet} open=${open && !pick && !perso} onClose=${onClose} title="Démo">
    <div class="stack" style="--gap:18px">
      <div class="who">
        <div class="app-logo s" aria-hidden="true">é</div>
        <div class="grow"><div class="strong clamp1">${where === "coach" ? `Espace coach de ${coach ? `${coach.firstName} ${coach.lastName}`.trim() : "Léa"}` : `App de ${me?.firstName || "l'élève"}`}</div>
          <div class="small muted">Données fictives, sur cet appareil. ${w.clients.length} élèves, 12 semaines d'historique.</div></div>
      </div>
      <div>
        <${SectionHead} title="Changer d'espace" />
        <${List}>
          <${Row} icon="clipboard-list" title="Espace coach" sub=${coach ? `${coach.firstName} · ${w.clients.length} élèves` : ""} chevron selected=${where === "coach"} onClick=${() => go("/coach")} />
          <${Row} icon="smartphone" tone="ok" title="App élève" sub=${me ? `Vue de ${me.firstName} ${me.lastName} · changer d'élève` : "Choisir un élève"} chevron selected=${where === "eleve"} onClick=${() => setPick(true)} />
          ${FLAGS.presentation && width >= 1100 && html`<${Row} icon="monitor" tone="neutral" title="Mode présentation" sub="Coach et élève côte à côte" chevron onClick=${() => go("/presentation")} />`}
          <${Row} icon="dumbbell" tone="info" title="Je m'entraîne seul" sub="Quitter la démo : tes vraies données" chevron onClick=${() => go("/solo")} />
        <//>
      </div>
      ${FLAGS.live && html`<div><${SectionHead} title="Scénario en direct" /><${LiveControls} onLaunched=${onClose} /></div>`}
      <div>
        <${SectionHead} title="Démo" />
        <${List}>
          <${Row} icon="palette" title="Mettre la démo à ton nom" sub="Prénom et couleur, en 10 secondes" chevron onClick=${() => setPerso(true)} />
          <${Row} icon="rotate-ccw" tone="warn" title="Repartir de zéro" sub="Revenir à l'état de départ" onClick=${reset} />
          <${Row} icon="log-out" tone="neutral" title="Quitter la démo" sub="Retour à l'accueil" onClick=${() => go("/")} />
        <//>
      </div>
    </div>
  <//>
  <${StudentPicker} open=${open && pick} onClose=${() => setPick(false)} onPick=${(/** @type {string} */ id) => { setPick(false); onClose(); pickStudent(id); nav.go("/eleve"); }} />
  <${PersonalizeSheet} open=${open && perso} onClose=${() => setPerso(false)} onDone=${() => { setPerso(false); onClose(); toast("Ta démo est prête.", { tone: "ok" }); nav.go(where === "eleve" ? "/eleve" : "/coach", { replace: true }); }} />`;
}

/** L'élève dont on montre l'app (démo et présentation). @param {string} id */
export function pickStudent(id) {
  store.update("Changer d'élève", w => (w.me.clientId === id ? w : { ...w, me: { clientId: id } }), { undoable: false });
}

/** Sous-titre d'un élève dont le suivi est terminé. @param {Client} c */
export function endedSub(c) {
  const when = typeof c.endedAt === "number" ? ` le ${fmtDM(todayOf(c, c.endedAt))}` : "";
  return c.endedBy === "eleve" ? `A arrêté son suivi${when}` : `Suivi terminé${when}`;
}

/** @param {{ open: boolean, onClose: () => void, onPick: (id: string) => void }} props */
export function StudentPicker({ open, onClose, onPick }) {
  const w = useWorld();
  const byName = (/** @type {Client} */ a, /** @type {Client} */ b) => a.firstName.localeCompare(b.firstName, "fr");
  const list = w.clients.filter(c => c.status !== "termine").sort(byName);
  // Suivis terminés : leur app montre la fin du suivi (continuer seul, exporter ses données). À part, en dernier.
  const ended = w.clients.filter(c => c.status === "termine").sort(byName);
  /** @param {Client} c @param {string} sub @param {any} right */
  const row = (c, sub, right) => html`<${Row} key=${c.id} avatar=${html`<${Avatar} person=${c} />`} title=${`${c.firstName} ${c.lastName}`}
    sub=${sub} selected=${c.id === w.me.clientId} right=${right} onClick=${() => { haptic("tick"); onPick(c.id); }} />`;
  return html`<${Sheet} open=${open} onClose=${onClose} title="Voir l'app de…">
    <${Notice} tone="info">Chaque élève voit l'app selon son niveau : Essentiel, Complet ou Expert.<//>
    <div class="mt12"><${List}>
      ${list.map(c => row(c, c.goal?.label || "", html`<${Badge} tone=${c.level === "expert" ? "accent" : c.level === "complet" ? "info" : "neutral"}>${LEVEL[c.level] || c.level}<//>`))}
    <//></div>
    ${ended.length > 0 && html`<div class="mt16">
      <${SectionHead} title="Suivi terminé" />
      <${List}>${ended.map(c => row(c, endedSub(c), html`<${Badge} tone="neutral">Terminé<//>`))}<//>
    </div>`}
  <//>`;
}
