// @ts-check
/* Bandeau « Démo — données fictives », toujours visible en démo, et son menu : changer d'espace ou d'élève,
   scénario en direct, nom de la démo, repartir de zéro. Pendant le direct, l'espace coach montre à côté la pastille
   du direct (LivePill : où en est Julie, pause, étape suivante), sans changer la hauteur du bandeau.
   Sur le téléphone d'un élève arrivé par un lien (ED-16, ED-17), le menu reste simple : ce qu'est la démo, et
   « Effacer et recommencer » qui refait SON inscription (jamais une bascule vers une autre élève). L'espace coach n'y
   est qu'après « Je suis le coach », confirmé. */
import { html, useState } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { store, useWorld, logError } from "../../lib/store.js";
import { APP_NAME, FLAGS } from "../../config.js";
import * as LIVE from "../../demo/live.js";
import { Sheet } from "../../ui/sheet.js";
import { Icon } from "../../ui/icons.js";
import { Button, List, Row, Avatar, Badge, SectionHead, Notice } from "../../ui/components.js";
import { useConfirm, useToast } from "../../ui/screen.js";
import { haptic } from "../../lib/haptics.js";
import { fmtDM } from "../../lib/dates.js";
import { motOf, mots } from "../../lib/elision.js";
import { todayOf, deNom } from "../../engine/index.js";
import { isTrialSolo, makeDemo, reopen, soloDoor } from "./spaces.js";
import { realHints } from "./kept.js";
import { inviteOf, isLinkApp, openInvite } from "./invite-link.js";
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
  return html`<div class=${pill ? "demo-top with-live" : "demo-top"} data-where=${where}>
    <button type="button" class="demo-ribbon" aria-haspopup="dialog" onClick=${() => { haptic("tap"); setOpen(true); }}>
      <i class=${live ? "live" : ""} aria-hidden="true"></i>${live ? html`<span>Démo<span class="dr-more"> · en direct</span></span>` : "Démo · données fictives"}
      <${Icon} name="chevron-down" class="ico" />
    </button>
    ${pill && html`<${LivePill} />`}
  </div>
  <${DemoMenu} open=${open} onClose=${() => setOpen(false)} where=${where} />`;
}

/** L'essai n'a pas pu s'effacer : on le dit, rien n'a changé. */
const TRIAL_STUCK = "L'espace d'essai n'a pas pu s'effacer. Rien n'a changé : réessaie dans un instant.";

/**
 * Espace solo né de la démo (« Arrêter mon suivi » essayé avec Julie) : le même bandeau, pour que ses séances fictives ne passent
 * jamais pour de vraies (E5-04), et la porte vers un vrai départ. Rien pour l'espace d'une vraie personne.
 */
export function TrialTop() {
  const w = useWorld();
  const nav = useNav();
  const confirm = useConfirm();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  if (!isTrialSolo(w)) return null;
  const me = w.clients[0];
  /** @param {string} to */
  const go = to => { setOpen(false); nav.go(to); };
  const real = async () => {
    // La feuille reste ouverte jusqu'au départ : cet écran ne doit pas se redessiner pendant que son monde s'efface.
    try { if (await soloDoor(confirm)) reopen("solo"); } catch (e) { logError("essai-effacer", e); toast(TRIAL_STUCK, { tone: "danger" }); }
  };
  return html`<div class="demo-top" data-where="eleve">
    <button type="button" class="demo-ribbon" aria-haspopup="dialog" onClick=${() => { haptic("tap"); setOpen(true); }}>
      <i aria-hidden="true"></i>Essai · données fictives
      <${Icon} name="chevron-down" class="ico" />
    </button>
  </div>
  <${Sheet} open=${open} onClose=${() => setOpen(false)} title="Espace d'essai">
    <div class="stack wrap-rows" style="--gap:18px">
      <div class="who">
        <div class="app-logo s" aria-hidden="true">é</div>
        <div class="grow"><div class="strong clamp1">${`App ${deNom(me?.firstName || "l'élève")}, sans coach`}</div>
          <div class="small muted">La suite de la démo : ses séances sont fictives, rien ici n'est à toi.</div></div>
      </div>
      <${List}>
        <${Row} icon="dumbbell" tone="ok" title="M'entraîner pour de vrai" sub="Effacer cet essai et créer mon espace" chevron onClick=${real} />
        <${Row} icon="smartphone" title="Revenir à la démo" sub="L'app de l'élève, avec son coach" chevron onClick=${() => go("/eleve")} />
        <${Row} icon="log-out" tone="neutral" title="Quitter l'essai" sub="Retour à l'accueil" onClick=${() => go("/")} />
      <//>
    </div>
  <//>`;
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
  const toSolo = async () => {
    try { if (await soloDoor(confirm)) go("/solo"); } catch (e) { logError("essai-effacer", e); toast(TRIAL_STUCK, { tone: "danger" }); }
  };
  // Téléphone d'un élève arrivé par un lien : menu simple (ED-16).
  const linkApp = isLinkApp(w);
  if (where === "eleve" && linkApp) return html`<${LinkMenu} open=${open} onClose=${onClose} />`;
  // Espace coach ouvert depuis ce téléphone (« Je suis le coach ») : « App élève » ramène à l'app de cet élève, et
  // « Repartir de zéro » refait SON inscription avec la même invitation, jamais une bascule vers une autre élève (ED-17).
  const linkInvite = linkApp ? inviteOf(w) : null;
  const reset = async () => {
    const ok = await confirm(linkInvite
      ? { title: "Repartir de zéro ?", text: `Tout repart de zéro sur ce téléphone : l'inscription ${deNom(me && !me.provisionalName ? me.firstName : "l'élève")} recommence et l'espace ${deNom(coach ? coach.firstName : "ton coach")} revient à son état de départ.`, confirmLabel: "Repartir de zéro", danger: true }
      : { title: "Repartir de zéro ?", text: "La démo revient à son état de départ : tes changements sont effacés. Le nom et la couleur restent.", confirmLabel: "Repartir de zéro", danger: true });
    if (!ok) return;
    onClose();
    try {
      if (linkInvite) { if (!(await openInvite(linkInvite))) throw new Error("invitation illisible"); }
      else await makeDemo();
      toast("Démo remise à zéro.", { tone: "ok" }); nav.go(where === "eleve" ? "/eleve" : "/coach", { replace: true });
    } catch (e) {
      logError("demo-recommencer", e);
      toast("La démo n'a pas pu être recréée. Réessaie.", { tone: "danger" });
    }
  };
  return html`
  <${Sheet} open=${open && !pick && !perso} onClose=${onClose} title="Démo">
    <div class="stack" style="--gap:18px">
      <div class="who">
        <div class="app-logo s" aria-hidden="true">é</div>
        <div class="grow"><div class="strong clamp1">${where === "coach" ? `Espace coach ${deNom(coach ? `${coach.firstName} ${coach.lastName}` : "Léa")}` : `App ${deNom(me?.firstName || "l'élève")}`}</div>
          <div class="small muted">Données fictives, sur cet appareil. ${w.clients.length} ${mots(motOf(w))}, 12 semaines d'historique.</div></div>
      </div>
      ${!linkApp && (realHints().pro ? html`<${Button} size="l" block iconRight="arrow-right" onClick=${() => go("/pro")}>Ouvrir mon vrai espace<//>`
        : html`<div class="stack" style="--gap:6px"><${Button} size="l" block iconRight="arrow-right" onClick=${() => go("/creer")}>Créer mon vrai espace<//>
          <p class="small muted text-center" style="margin:0">Tes élèves, reliés à toi. Une minute. La démo reste là.</p></div>`)}
      <div>
        <${SectionHead} title="Changer d'espace" />
        <${List}>
          <${Row} icon="clipboard-list" title="Espace coach" sub=${coach ? `${coach.firstName} · ${w.clients.length} ${mots(motOf(w))}` : ""} chevron selected=${where === "coach"} onClick=${() => go("/coach")} />
          ${linkApp
            ? html`<${Row} icon="smartphone" tone="ok" title="App élève" sub=${me ? `Revenir à l'app ${deNom(me.firstName)}` : "Revenir à l'app"} chevron selected=${where === "eleve"} onClick=${() => go("/eleve")} />`
            : html`<${Row} icon="smartphone" tone="ok" title="App élève" sub=${me ? `Vue ${deNom(me.firstName)} ${me.lastName} · changer ${deNom(motOf(w))}` : `Choisir un ${motOf(w)}`} chevron selected=${where === "eleve"} onClick=${() => setPick(true)} />`}
          ${FLAGS.presentation && width >= 1100 && html`<${Row} icon="monitor" tone="neutral" title="Mode présentation" sub="Coach et élève côte à côte" chevron onClick=${() => go("/presentation")} />`}
          <${Row} icon="dumbbell" tone="info" title="Je m'entraîne sans coach" sub="Quitter la démo : tes vraies données" chevron onClick=${toSolo} />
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

/**
 * Menu de la démo sur le téléphone d'un élève arrivé par un lien (ED-16, ED-17) : ce qu'est cette démo, « Effacer et
 * recommencer » (son inscription, de zéro, avec la même invitation) et, à part, « Je suis le coach » (confirmé).
 * @param {{ open: boolean, onClose: () => void }} props
 */
function LinkMenu({ open, onClose }) {
  const w = useWorld();
  const nav = useNav();
  const confirm = useConfirm();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const coach = w.coach ? w.coach.firstName : "ton coach";
  const me = w.clients.find(c => c.id === w.me.clientId) || null;
  const first = me && !me.provisionalName ? me.firstName : "";
  const restart = async () => {
    const inv = inviteOf(w);
    if (!inv || busy) return;
    const ok = await confirm({
      title: "Effacer et recommencer ?",
      text: "Tout ce que tu as noté sur ce téléphone sera effacé : tes réponses santé, ta forme, tes séances. Tu recommenceras l'inscription.",
      confirmLabel: "Tout effacer", danger: true, // court : tient à côté d'« Annuler » sur un écran de 320 px
    });
    if (!ok) return;
    setBusy(true);
    try {
      if (!(await openInvite(inv))) throw new Error("invitation illisible");
      onClose();
      nav.go("/eleve", { replace: true });
    } catch (e) {
      logError("lien-recommencer", e);
      toast("L'inscription n'a pas pu repartir de zéro. Rien n'a changé : réessaie.", { tone: "danger" });
    }
    setBusy(false);
  };
  const coachSpace = async () => {
    const ok = await confirm({
      title: "Ouvrir l'espace coach ?",
      text: `C'est l'espace de démo ${deNom(coach)}, avec des élèves fictifs. Ton app reste telle quelle : tu y reviens par ce menu.`,
      confirmLabel: "Ouvrir", // court : tient à côté d'« Annuler » sur un écran de 320 px
    });
    if (!ok) return;
    onClose();
    nav.go("/coach");
  };
  return html`<${Sheet} open=${open} onClose=${onClose} title="Démo">
    <div class="stack wrap-rows" style="--gap:18px">
      <div class="who">
        <div class="app-logo s" aria-hidden="true">é</div>
        <div class="grow"><div class="strong clamp1">${first ? `App ${deNom(first)}` : `Ton app avec ${coach}`}</div>
          <div class="small muted">${`C'est une démo d'${APP_NAME} : ce que tu notes reste sur ce téléphone, rien n'est envoyé à ${coach}.`}</div></div>
      </div>
      <${List}>
        <${Row} icon="rotate-ccw" tone="warn" title="Effacer et recommencer" sub="Tout effacer ici et refaire ton inscription" onClick=${restart} />
      <//>
      <div>
        <${SectionHead} title="Pour le coach" />
        <${List}>
          <${Row} icon="clipboard-list" tone="neutral" title="Je suis le coach" sub="Ouvrir l'espace coach de cette démo" chevron onClick=${coachSpace} />
        <//>
      </div>
    </div>
  <//>`;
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
