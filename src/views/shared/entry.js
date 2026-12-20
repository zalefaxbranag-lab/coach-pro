// @ts-check
/* Accueil : trois portes (coach, élève, solo) + le mode présentation sur grand écran. Aucune inscription. */
import { html, useState, useEffect } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { logError } from "../../lib/store.js";
import { APP_NAME, APP_TAGLINE, VERSION, FLAGS, DEFAULT_ACCENT } from "../../config.js";
import { Icon } from "../../ui/icons.js";
import { Button, Segmented, Notice } from "../../ui/components.js";
import { themePref, setThemePref, applyAccent } from "../../ui/theme.js";
import { haptic } from "../../lib/haptics.js";
import { demoProfile, soloAccent, storedSpaces } from "./spaces.js";
import { PersonalizeSheet } from "./personalize.js";
import { useWindowWidth } from "./window.js";

export function Entry() {
  const nav = useNav();
  const width = useWindowWidth();
  // Espaces déjà rangés ici : null le temps de lire ; « error » si le stockage n'a pas répondu, ce qui n'est pas une
  // absence : on le dit (avec « Réessayer ») sans rien proposer qui recréerait une démo par-dessus l'existante.
  const [found, setFound] = useState(/** @type {{ demo: boolean, solo: boolean }|null|'error'} */ (null));
  const [check, setCheck] = useState(0);
  const [perso, setPerso] = useState(false);
  const [theme, setTheme] = useState(themePref());
  const profile = demoProfile();
  useEffect(() => { applyAccent(profile?.color || DEFAULT_ACCENT); }, []);
  useEffect(() => {
    let alive = true;
    setFound(null);
    storedSpaces()
      .then(k => { if (alive) setFound({ demo: k.includes("demo"), solo: k.includes("solo") }); })
      .catch(e => { logError("accueil-espaces", e); if (alive) setFound("error"); });
    return () => { alive = false; };
  }, [check]);
  const known = found === "error" ? null : found;
  const demo = !!known?.demo, solo = !!known?.solo;
  const coachName = profile ? profile.firstName : "Léa";
  const wide = width >= 1100;
  /** @param {string} to */
  const go = to => { haptic("tap"); nav.go(to); };
  // Démo à créer à ton nom seulement si la lecture a réussi ; sinon l'espace coach lit lui-même ce qui est rangé (sur une
  // erreur, il le dit et ne recrée ni n'efface rien).
  const enterCoach = () => { haptic("tap"); if (!known || (demo && profile)) nav.go("/coach"); else setPerso(true); };
  return html`<div class="scroll">
    <main class="entry">
      <div class="hstack" style="--gap:12px">
        <div class="app-logo" aria-hidden="true">é</div>
        <div class="stack" style="--gap:0">
          <div class="h2">${APP_NAME}</div>
          <div class="small muted">${APP_TAGLINE}</div>
        </div>
      </div>
      <div class="stack" style="--gap:10px">
        <h1 class="h1">Tes élèves suivis de près, sans y passer tes soirées.</h1>
        <p class="lead">Programmes, bilans de la semaine, messages et suivi des paiements au même endroit. Tes élèves ont leur app, à tes couleurs.</p>
      </div>
      ${found === "error" && html`<${Notice} tone="warn" icon="triangle-alert" title="Le stockage de l'appareil n'a pas répondu"
        action=${html`<${Button} kind="secondary" size="s" icon="rotate-ccw" onClick=${() => setCheck(c => c + 1)}>Réessayer<//>`}>
        Impossible de savoir si ta démo ou ton entraînement solo y sont déjà enregistrés. Rien n'a été effacé.
      <//>`}
      <div class="stack" style="--gap:10px">
        <button type="button" class="door primary" onClick=${enterCoach}>
          <span class="tile"><${Icon} name="clipboard-list" /></span>
          <span class="grow"><span class="h3">${demo && profile ? `Reprendre l'espace de ${coachName}` : "Je suis coach"}</span>
            <span class="small sub">${demo && profile ? "Ta démo, 18 élèves fictifs" : "Ton espace en 10 secondes, avec 18 élèves fictifs"}</span></span>
          <${Icon} name="chevron-right" class="chev" />
        </button>
        <button type="button" class="door" onClick=${() => go("/eleve")}>
          <span class="tile ok"><${Icon} name="smartphone" /></span>
          <span class="grow"><span class="h3">Je suis élève</span>
            <span class="small sub">Vois l'app de Julie, suivie par ${coachName}</span></span>
          <${Icon} name="chevron-right" class="chev" />
        </button>
        ${FLAGS.solo && html`<button type="button" class="door" onClick=${() => { applyAccent(soloAccent() || DEFAULT_ACCENT); go("/solo"); }}>
          <span class="tile info"><${Icon} name="dumbbell" /></span>
          <span class="grow"><span class="h3">${solo ? "Reprendre mon entraînement" : "Je m'entraîne seul"}</span>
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
      ${demo && profile && html`<button type="button" class="btn ghost s" style="align-self:center" onClick=${() => setPerso(true)}>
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
  </div>`;
}
