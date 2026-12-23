// @ts-check
/* Accueil : trois portes (coach, élève, solo) + le mode présentation sur grand écran. Aucune inscription.
   Reprise (ED-02) : l'app rouverte sur l'accueil (icône de l'écran d'accueil, adresse tapée) ramène directement dans son
   app l'élève arrivé par un lien d'invitation, et l'utilisateur du mode solo, sauf si son dernier espace ouvert était
   l'espace coach. Une seule tentative par ouverture : l'accueil choisi ensuite (menu Démo) reste l'accueil.
   App de l'écran d'accueil (iPhone) encore vide : elle ne voit rien de ce qui a été fait dans Safari (choix d'Apple).
   L'élève qui y arrive ne trouve donc ni son app ni « Reprendre » : la première porte est « Coller mon suivi » (le suivi
   copié dans Safari, ou le lien du coach), avant la vitrine des coachs. */
import { html, useState, useEffect } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { logError } from "../../lib/store.js";
import { APP_NAME, APP_TAGLINE, VERSION, FLAGS, DEFAULT_ACCENT } from "../../config.js";
import { Icon } from "../../ui/icons.js";
import { Button, Segmented, Notice } from "../../ui/components.js";
import { useConfirm, useToast } from "../../ui/screen.js";
import { themePref, setThemePref, applyAccent } from "../../ui/theme.js";
import { haptic } from "../../lib/haptics.js";
import { deNom } from "../../lib/elision.js";
import { isIosHomeApp } from "../../lib/device.js";
import { lazy, Missing } from "../../ui/lazy.js";
import { Boot } from "../../ui/boot-view.js";
import { Sheet } from "../../ui/sheet.js";
import { demoProfile, soloAccent, storedSpaces, linkStudent, lastSpace, soloDoor, soloSpace } from "./kept.js";
import { PersonalizeSheet } from "./personalize.js";
import { useWindowWidth } from "./window.js";

/** Touchée avant d'être arrivée (peu de réseau) : la feuille s'ouvre quand même, et le dit. @param {{ open: boolean, onClose: () => void, failed: boolean }} props */
const PasteWait = ({ open, onClose, failed }) => html`<${Sheet} open=${open} onClose=${onClose} title="Retrouver mon suivi">
  ${failed ? html`<${Missing} />` : html`<p class="sub" role="status">Un instant, ça se télécharge…</p>`}
<//>`;
const PasteSheet = lazy("coller", () => import("./transfer-ui.js"), m => m.PasteSheet, PasteWait, { ownFail: true });

/** L'app a-t-elle démarré sur l'accueil ? Lu une fois, au chargement de la page. */
const BOOT_HOME = /^#?\/?$/.test(typeof location !== "undefined" ? location.hash || "" : "");
/** La reprise a-t-elle déjà été tentée pendant cette ouverture de l'app ? */
let resumeTried = false;
/** Ouverte depuis l'icône de l'écran d'accueil d'un iPhone ou d'un iPad ? Lu une fois, au chargement de la page. */
const HOME_APP = isIosHomeApp();
const NB = "\u00a0";

/** @typedef {{ demo: boolean, solo: boolean, link: { student: string, coach: string }|null }} Found */

export function Entry() {
  const nav = useNav();
  const confirm = useConfirm(), toast = useToast();
  const width = useWindowWidth();
  // Espaces déjà rangés ici : null le temps de lire ; « error » si le stockage n'a pas répondu, ce qui n'est pas une
  // absence : on le dit (avec « Réessayer ») sans rien proposer qui recréerait une démo par-dessus l'existante.
  const [found, setFound] = useState(/** @type {Found|null|'error'} */ (null));
  // Reprise : seulement au premier affichage de l'accueil, et seulement si l'app a démarré ici.
  const [resume] = useState(() => { const t = BOOT_HOME && !resumeTried; resumeTried = true; return t; });
  const [leaving, setLeaving] = useState(false);
  const [check, setCheck] = useState(0);
  const [perso, setPerso] = useState(false);
  const [paste, setPaste] = useState(/** @type {''|'coller'|'fichier'} */ (""));
  const [theme, setTheme] = useState(themePref());
  const profile = demoProfile();
  useEffect(() => { applyAccent(profile?.color || DEFAULT_ACCENT); }, []);
  useEffect(() => {
    let alive = true;
    setFound(null);
    storedSpaces()
      .then(async k => {
        // Un espace solo né de la démo n'est à personne (E5-04) : ni « Reprendre mon entraînement », ni reprise automatique.
        const demo = k.includes("demo"), kept = k.includes("solo") ? await soloSpace() : null;
        const link = demo ? await linkStudent() : null;
        if (alive) setFound({ demo, solo: !!kept && !kept.trial, link });
      })
      .catch(e => { logError("accueil-espaces", e); if (alive) setFound("error"); });
    return () => { alive = false; };
  }, [check]);
  // Le temps de lire ce qui est rangé (quelques millisecondes), l'accueil reste en place mais invisible : les portes
  // n'apparaissent qu'une fois justes. Sinon « Reprendre mon app » s'insérait au-dessus de « Je suis coach » un instant
  // après l'affichage, et un doigt rapide touchait la mauvaise porte. Une lecture qui traîne n'y laisse pas l'écran
  // vide : au bout d'une seconde, l'accueil s'affiche tel quel.
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    setWaited(false);
    const t = setTimeout(() => setWaited(true), 1000);
    return () => clearTimeout(t);
  }, [check]);
  const settling = found === null && !waited;
  const known = found === "error" ? null : found;
  const demo = !!known?.demo, solo = !!known?.solo, link = known ? known.link : null;
  useEffect(() => {
    if (!resume || !known || leaving) return;
    const last = lastSpace();
    if (FLAGS.solo && known.solo && last === "solo") { setLeaving(true); applyAccent(soloAccent() || DEFAULT_ACCENT); nav.go("/solo", { replace: true }); }
    else if (known.link && last !== "coach" && last !== "presentation") { setLeaving(true); nav.go("/eleve", { replace: true }); }
  }, [known]);
  const coachName = profile ? profile.firstName : "Léa";
  // App de l'écran d'accueil sans élève ni solo : « Coller mon suivi » d'abord ; tout neuve (rien de rangé), elle
  // accueille sans la vitrine des coachs.
  const bare = HOME_APP && !!known && !link && !solo;
  const fresh = bare && !demo;
  const wide = width >= 1100;
  /** @param {string} to */
  const go = to => { haptic("tap"); nav.go(to); };
  // Démo à créer à ton nom seulement si la lecture a réussi ; sinon l'espace coach lit lui-même ce qui est rangé (sur une
  // erreur, il le dit et ne recrée ni n'efface rien).
  const enterCoach = () => { haptic("tap"); if (!known || (demo && profile)) nav.go("/coach"); else setPerso(true); };
  const enterSolo = async () => {
    haptic("tap");
    try { if (!(await soloDoor(confirm))) return; } catch (e) { logError("essai-effacer", e); toast("L'espace d'essai n'a pas pu s'effacer. Rien n'a changé : réessaie dans un instant.", { tone: "danger" }); return; }
    applyAccent(soloAccent() || DEFAULT_ACCENT);
    nav.go("/solo");
  };
  // Le temps de savoir s'il faut reprendre une app : l'écran d'attente, pas la vitrine des coachs.
  if (leaving || (resume && found === null)) return html`<${Boot} />`;
  return html`<div class="scroll">
    <main class="entry" aria-busy=${settling ? "true" : "false"} style=${settling ? "visibility:hidden" : ""}>
      <div class="hstack" style="--gap:12px">
        <div class="app-logo" aria-hidden="true">é</div>
        <div class="stack" style="--gap:0">
          <div class="h2">${APP_NAME}</div>
          <div class="small muted">${APP_TAGLINE}</div>
        </div>
      </div>
      <div class="stack" style="--gap:10px">
        ${link
          ? html`<h1 class="h1">${link.student ? `Bon retour, ${link.student}.` : "Bon retour."}</h1>
            <p class="lead">Ton programme, tes séances et ${link.coach || "ton coach"}, au même endroit.</p>`
          : fresh
          ? html`<h1 class="h1">Bienvenue sur ${APP_NAME}.</h1>
            <p class="lead">Tu as commencé dans Safari, ou ton coach t'a envoyé un lien${NB}? Colle-le ici pour retrouver ton suivi. Tu es coach${NB}? Ton espace est juste en dessous.</p>`
          : html`<h1 class="h1">Tes élèves suivis de près, sans y passer tes soirées.</h1>
            <p class="lead">Programmes, bilans de la semaine, messages et suivi des paiements au même endroit. Tes élèves ont leur app, à tes couleurs.</p>`}
      </div>
      ${found === "error" && html`<${Notice} tone="warn" icon="triangle-alert" title="Le stockage de l'appareil n'a pas répondu"
        action=${html`<${Button} kind="secondary" size="s" icon="rotate-ccw" onClick=${() => setCheck(c => c + 1)}>Réessayer<//>`}>
        Impossible de savoir si ta démo ou ton entraînement solo y sont déjà enregistrés. Rien n'a été effacé.
      <//>`}
      <div class="stack" style="--gap:10px">
        ${link && html`<button type="button" class="door primary" onClick=${() => go("/eleve")}>
          <span class="tile ok"><${Icon} name="smartphone" /></span>
          <span class="grow"><span class="h3">Reprendre mon app</span>
            <span class="small sub">${[link.student, link.coach ? `avec ${link.coach}` : ""].filter(Boolean).join(", ") || "Ton suivi, là où tu l'as laissé"}</span></span>
          <${Icon} name="chevron-right" class="chev" />
        </button>`}
        ${bare && html`<button type="button" class="door primary" onClick=${() => { haptic("tap"); setPaste("coller"); }}>
          <span class="tile ok"><${Icon} name="download" /></span>
          <span class="grow"><span class="h3">Coller mon suivi</span>
            <span class="small sub">Commencé dans Safari, ou lien reçu de ton coach</span></span>
          <${Icon} name="chevron-right" class="chev" />
        </button>`}
        <button type="button" class=${link || bare ? "door" : "door primary"} onClick=${enterCoach}>
          <span class="tile"><${Icon} name="clipboard-list" /></span>
          <span class="grow"><span class="h3">${link ? `Espace coach ${deNom(link.coach || coachName)}` : demo && profile ? `Reprendre l'espace ${deNom(coachName)}` : "Je suis coach"}</span>
            <span class="small sub">${link ? "Démo du coach, avec des élèves fictifs" : demo && profile ? "Ta démo, 18 élèves fictifs" : "Ton espace en 10 secondes, avec 18 élèves fictifs"}</span></span>
          <${Icon} name="chevron-right" class="chev" />
        </button>
        ${!link && html`<button type="button" class="door" onClick=${() => go("/eleve")}>
          <span class="tile ok"><${Icon} name="smartphone" /></span>
          <span class="grow"><span class="h3">Je suis élève</span>
            <span class="small sub">Vois l'app de Julie, élève ${deNom(coachName)}</span></span>
          <${Icon} name="chevron-right" class="chev" />
        </button>`}
        ${FLAGS.solo && html`<button type="button" class="door" onClick=${enterSolo}>
          <span class="tile info"><${Icon} name="dumbbell" /></span>
          <span class="grow"><span class="h3">${solo ? "Reprendre mon entraînement" : "Je m'entraîne sans coach"}</span>
            <span class="small sub">Pour de vrai : tes données restent sur ton téléphone</span></span>
          <${Icon} name="chevron-right" class="chev" />
        </button>`}
        ${FLAGS.presentation && wide && html`<button type="button" class="door" onClick=${() => go("/presentation")}>
          <span class="tile neutral"><${Icon} name="monitor" /></span>
          <span class="grow"><span class="h3">Mode présentation</span>
            <span class="small sub">Coach et élève côte à côte, en direct, sur cet écran</span></span>
          <${Icon} name="chevron-right" class="chev" />
        </button>`}
      </div>
      <${Notice} tone="info" icon="lock">Démo : coach et élèves fictifs. Tes saisies restent sur cet appareil ; seules les demandes faites à l'IA passent par Internet.<//>
      ${known && html`<button type="button" class="btn ghost s" style="align-self:center" onClick=${() => { haptic("tap"); setPaste("fichier"); }}>
        <${Icon} name="upload" /> J'ai une sauvegarde de mon suivi</button>`}
      ${demo && profile && !link && html`<button type="button" class="btn ghost s" style="align-self:center" onClick=${() => setPerso(true)}>
        <${Icon} name="pencil" /> Changer le nom ou la couleur de la démo</button>`}
      <footer class="entry-foot">
        <div style="width:100%;max-width:320px">
          <${Segmented} label="Thème" value=${theme} onChange=${(/** @type {any} */ v) => { setThemePref(v); setTheme(v); }}
            options=${[{ value: "auto", label: "Auto", icon: "smartphone" }, { value: "clair", label: "Clair", icon: "sun" }, { value: "sombre", label: "Sombre", icon: "moon" }]} />
        </div>
        <div class="links">
          <button type="button" onClick=${() => go("/mentions")}>Mentions et confidentialité</button>
          <span class="muted small">Version ${VERSION}</span>
        </div>
      </footer>
    </main>
    <${PersonalizeSheet} open=${perso} onClose=${() => setPerso(false)} onDone=${() => { setPerso(false); nav.go("/coach"); }} />
    ${(HOME_APP || paste) && html`<${PasteSheet} saved=${paste === "fichier"} open=${!!paste} onClose=${() => setPaste("")} stored=${[demo ? "demo" : "", solo ? "solo" : ""].filter(Boolean)} />`}
  </div>`;
}
