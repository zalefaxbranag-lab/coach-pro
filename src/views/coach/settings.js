// @ts-check
/* Moi (onglet coach) : profil, ma marque (couleur et mot pour ses élèves, aperçu en direct), ma façon de coacher,
   ton copilote (rien ne part sans un geste, sauf si le coach le demande ici), tarifs envisagés (masquables pour la
   démo), données (sauvegarde complète, restauration avec aperçu, repartir de zéro), affichage, mentions. */
import { html, useState, useRef } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { store, useWorld, logError } from "../../lib/store.js";
import { APP_NAME, VERSION, ACCENTS, FLAGS } from "../../config.js";
import { cap, initials, num } from "../../lib/format.js";
import { fmtLong } from "../../lib/dates.js";
import { saveText } from "../../lib/csv.js";
import { haptic } from "../../lib/haptics.js";
import * as E from "../../engine/index.js";
import { PageHead, SectionHead, Card, Button, Badge, Segmented, List, Row, ToggleRow, Empty } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast, useConfirm } from "../../ui/screen.js";
import { themePref, setThemePref, applyAccent, isHex } from "../../ui/theme.js";
import { makeDemo } from "../shared/spaces.js";
import { RulesCard } from "./settings-rules.js";
import { PricingSheet, showPrices, setShowPrices, plansLine } from "./settings-pricing.js";
import { ProfileSheet, updateCoach } from "./settings-profile.js";
import { nb, activeNowOf } from "./activity-data.js";
import { autoBilans, setAutoBilans } from "./queue-ai.js";
import { coachBackup, coachBackupName, validateCoachBackup, backupCounts, MAX_COACH_BACKUP_BYTES } from "./settings-backup.js";

/** @typedef {import("../../lib/types.js").Coach} Coach */
/** @typedef {'élève'|'client'|'athlète'} Word */

const WORDS = /** @type {{ value: Word, label: string }[]} */ ([{ value: "élève", label: "Élève" }, { value: "client", label: "Client" }, { value: "athlète", label: "Athlète" }]);

/** @param {{ base: string, mode?: 'demo'|'solo' }} props */
export function CoachSettings({ base }) {
  const w = useWorld();
  const nav = useNav();
  const toast = useToast();
  const confirm = useConfirm();
  const [profile, setProfile] = useState(false);
  const [pricing, setPricing] = useState(false);
  const [prices, setPrices] = useState(showPrices());
  const [theme, setTheme] = useState(themePref());
  const [busy, setBusy] = useState(/** @type {''|'json'|'reset'|'restore'} */ (""));
  const [auto, setAuto] = useState(() => autoBilans());
  const file = useRef(/** @type {HTMLInputElement|null} */ (null));
  const coach = w.coach;
  const presenting = nav.root !== "/";
  if (!coach) return html`<div class="scroll"><div class="page"><${PageHead} title="Moi" /><${Empty} icon="user" title="Aucun coach dans cet espace" /></div></div>`;
  const word = coach.word || "élève";
  const words = `${word}s`;
  const active = w.clients.filter(c => activeNowOf(w, c)).length; // comme Activité : une invitation pas encore ouverte ne compte pas
  const name = `${coach.firstName} ${coach.lastName}`.trim();

  // Sauvegarde complète : un fichier qui se restaure ici (« Restaurer une sauvegarde »), sur ce téléphone ou un autre.
  const exportJson = async () => {
    if (busy) return;
    setBusy("json");
    try {
      const t = Date.now();
      const name = coachBackupName(t, E.coachTzOf(w));
      const res = await saveText(name, JSON.stringify(coachBackup(store.get(), t)), "application/json");
      if (res !== "annule") { haptic("success"); toast(nb(`Sauvegarde prête : ${name}. Garde-la en lieu sûr.`), { tone: "ok", icon: "download" }); }
    } catch (e) {
      logError("export-json", e);
      toast("La sauvegarde n'a pas pu se faire. Réessaie.", { tone: "danger" });
    } finally { setBusy(""); }
  };
  /** @param {any} e */
  const restore = async e => {
    const input = /** @type {HTMLInputElement} */ (e.currentTarget);
    const f = input.files && input.files[0];
    input.value = "";
    if (!f || busy) return;
    if (f.size > MAX_COACH_BACKUP_BYTES) { toast("Ce fichier est trop gros pour être une sauvegarde.", { tone: "danger" }); return; }
    /** @type {unknown} */
    let raw = null;
    try { raw = JSON.parse(await f.text()); } catch { toast(nb(`Ce fichier est illisible : ce n'est pas une sauvegarde ${APP_NAME}.`), { tone: "danger" }); return; }
    const r = validateCoachBackup(raw);
    if ("why" in r) { toast(nb(r.why), { tone: "danger", duration: 8000 }); return; }
    const when = r.savedAt ? ` du ${fmtLong(r.savedAt)} ${r.savedAt.slice(0, 4)}` : "";
    const ok = await confirm({
      title: "Restaurer cette sauvegarde ?",
      text: nb(`Sauvegarde${when} : ${backupCounts(r, (r.world.coach && r.world.coach.word) || "élève")}. Elle remplace tout ce qui est sur cet appareil, côté coach. Pense à faire une sauvegarde d'abord si tu veux garder l'état actuel.`),
      confirmLabel: "Restaurer", cancelLabel: "Annuler", danger: true,
    });
    if (!ok) return;
    setBusy("restore");
    try {
      await store.init(r.world);
      haptic("success");
      toast("Sauvegarde restaurée.", { tone: "ok" });
      nav.go(base, { replace: true });
    } catch (err) {
      logError("restaurer", err);
      toast("La sauvegarde n'a pas pu être restaurée. Rien n'a changé : réessaie.", { tone: "danger" });
    } finally { setBusy(""); }
  };
  /** @param {boolean} v */
  const toggleAuto = v => {
    setAutoBilans(v); setAuto(autoBilans());
    toast(v ? "Ton copilote préparera chaque bilan dès son ouverture." : "Ton copilote n'écrit plus rien sans que tu le demandes.", { icon: "sparkles" });
  };
  const reset = async () => {
    const ok = await confirm({ title: "Repartir de zéro ?", text: `La démo revient à son état de départ : tes changements sont effacés. Ton nom et ta couleur restent.`, confirmLabel: "Repartir de zéro", danger: true });
    if (!ok) return;
    setBusy("reset");
    try {
      await makeDemo();
      haptic("success");
      toast("Démo remise à zéro.", { tone: "ok" });
      nav.go(base, { replace: true });
    } catch (e) {
      logError("reinitialiser", e);
      toast("La démo n'a pas pu être recréée. Réessaie.", { tone: "danger" });
      setBusy("");
    }
  };
  /** @param {boolean} v */
  const togglePrices = v => { setShowPrices(v); setPrices(v); toast(v ? "Les tarifs s'affichent dans Moi." : "Tarifs masqués pour la démo.", { icon: v ? "eye" : "eye-off" }); };
  /** @param {'auto'|'clair'|'sombre'} p */
  const pickTheme = p => { setThemePref(p); setTheme(p); };

  return html`<div class="scroll"><div class="page cc-moi wrap-rows">
    <${PageHead} eyebrow="Réglages" title="Moi" />

    <${Card} class="cc-profile">
      <div class="cc-profile-top">
        <span class="cc-ink"><${Avatar0} coach=${coach} /></span>
        <div class="grow stack" style="--gap:4px">
          <div class="h2 clamp2">${name}</div>
          <div class="small muted">Coach · ${active} ${active > 1 ? words : word} ${active > 1 ? "actifs" : "actif"}</div>
        </div>
      </div>
      ${coach.proCard && html`<div class="cc-pro"><${Badge} icon="badge-check" title=${`Carte n° ${coach.proCard}`}>Carte pro renseignée (non vérifiée en démo)<//></div>`}
      <${Button} kind="secondary" icon="pencil" block onClick=${() => setProfile(true)}>Modifier mon profil<//>
    <//>

    <section class="section" aria-labelledby="cc-marque">
      <${SectionHead} id="cc-marque" title="Ma marque" />
      <${BrandCard} coach=${coach} />
    </section>

    <section class="section" aria-labelledby="cc-facon">
      <${SectionHead} id="cc-facon" title="Ma façon de coacher" />
      <p class="small muted cc-lead">${nb(`Ce que l'app fait seule, pour chaque ${word}, selon tes règles. Tu gardes la main : tout est annulable. Pour un ${word} en particulier : sa fiche › Programme › Règles.`)}</p>
      <${RulesCard} world=${w} />
    </section>

    ${FLAGS.ai && html`<section class="section" aria-labelledby="cc-copilote">
      <${SectionHead} id="cc-copilote" title="Ton copilote" />
      <${List}>
        <${ToggleRow} icon="sparkles" tone="neutral" title="Bilans préparés" checked=${auto} onChange=${toggleAuto}
          sub=${auto ? "Allumé : résumé et brouillon dès l'ouverture." : "Éteint : rien ne part sans ton geste."} />
      <//>
      <p class="xs muted cc-lead">${nb(`Allumé, chaque bilan que tu ouvres part à l'IA : ses chiffres partagés, ses réponses et vos derniers messages. Éteint, rien ne part tant que tu ne touches pas « Résumer avec ton copilote » ou « Réécrire ».`)}</p>
    </section>`}

    ${prices && html`<section class="section" aria-labelledby="cc-tarifs">
      <${SectionHead} id="cc-tarifs" title="Tarifs" />
      <${List}>
        <${Row} icon="euro" title="Tarifs envisagés" sub=${plansLine()} onClick=${() => setPricing(true)} />
      <//>
    </section>`}

    <section class="section" aria-labelledby="cc-donnees">
      <${SectionHead} id="cc-donnees" title="Données" />
      <${List}>
        <${Row} icon="download" title="Sauvegarde complète" sub="Tout, dans un fichier à garder en lieu sûr."
          right=${busy === "json" ? html`<${Icon} name="loader-circle" class="spin" />` : undefined} onClick=${exportJson} />
        ${!presenting && html`<${Row} icon="upload" title="Restaurer" sub=${nb("Depuis une sauvegarde ; tu confirmes avant.")}
          right=${busy === "restore" ? html`<${Icon} name="loader-circle" class="spin" />` : undefined} onClick=${() => { if (!busy && file.current) file.current.click(); }} />`}
        ${store.ns === "demo" && html`<${Row} icon="rotate-ccw" tone="warn" title="Repartir de zéro" sub=${nb("Démo d'origine ; ton nom et ta couleur restent.")}
          right=${busy === "reset" ? html`<${Icon} name="loader-circle" class="spin" />` : undefined} onClick=${reset} />`}
      <//>
      <p class="xs muted cc-lead">${nb(`La sauvegarde contient tes ${words}, programmes, messages, paiements et notes ; elle se restaure ici ou sur un autre téléphone. Restaurer remplace ce qui est sur cet appareil, après ta confirmation. Le dossier lisible d'un ${word} (séances, bilans, messages, paiements) se prépare depuis sa fiche, menu « ⋯ ».`)}</p>
      ${!presenting && html`<input ref=${file} type="file" accept="application/json,.json" class="sr-only" tabindex="-1" aria-hidden="true" onChange=${restore} />`}
    </section>

    <section class="section" aria-labelledby="cc-affichage">
      <${SectionHead} id="cc-affichage" title="Affichage" />
      <${Card}>
        <div class="stack" style="--gap:10px">
          <span class="strong">Thème</span>
          <${Segmented} label="Thème" value=${theme} onChange=${pickTheme}
            options=${[{ value: "auto", label: "Auto", icon: "smartphone" }, { value: "clair", label: "Clair", icon: "sun" }, { value: "sombre", label: "Sombre", icon: "moon" }]} />
          <span class="small muted">${theme === "auto" ? "Suit le réglage de ton appareil." : theme === "clair" ? "Toujours clair." : "Toujours sombre, plus doux le soir."}</span>
        </div>
      <//>
    </section>

    ${store.ns === "demo" && html`<section class="section" aria-labelledby="cc-demo">
      <${SectionHead} id="cc-demo" title="Démo" />
      <${List}>
        <${ToggleRow} icon="euro" tone="neutral" title="Afficher les tarifs" sub="Éteins-le pour présenter sans prix."
          checked=${prices} onChange=${togglePrices} />
      <//>
    </section>`}

    <section class="section">
      ${!presenting && html`<${List}>
        <${Row} icon="file-text" tone="neutral" title="Mentions et confidentialité" onClick=${() => nav.go("/mentions")} />
      <//>`}
      <p class="xs muted cc-version">${APP_NAME} · version ${VERSION}${store.ns === "demo" ? " · démo" : ""}</p>
    </section>

    <${ProfileSheet} open=${profile} onClose=${() => setProfile(false)} coach=${coach} />
    <${PricingSheet} open=${pricing} onClose=${() => setPricing(false)} word=${word} active=${active} />
  </div></div>`;
}

/** Initiales du coach sur sa couleur (encre lisible quelle que soit la couleur). @param {{ coach: Coach }} p */
function Avatar0({ coach }) {
  return html`<span class="avatar xl" style="background:var(--accent)" role="img" aria-label=${`${coach.firstName} ${coach.lastName}`.trim()}>
    ${initials(coach.firstName, coach.lastName)}
  </span>`;
}

/** Couleur (6 préréglages + personnalisée, aperçu en direct) et mot pour ses élèves. @param {{ coach: Coach }} p */
function BrandCard({ coach }) {
  const toast = useToast();
  const current = isHex(coach.brand?.color) ? /** @type {string} */ (coach.brand.color) : ACCENTS[0].color;
  const [draft, setDraft] = useState(/** @type {string|null} */ (null));
  const shown = draft || current;
  const preset = ACCENTS.find(a => a.color.toLowerCase() === shown.toLowerCase());
  const word = coach.word || "élève";
  /** @param {string} color @param {string} label */
  const commit = (color, label) => {
    setDraft(null);
    const undo = updateCoach("Couleur", { color });
    applyAccent(store.get().coach?.brand?.color);
    if (!undo) return;
    haptic("tick");
    toast(nb(`Couleur : ${label}.`), { tone: "ok", undo });
  };
  /** @param {Word} v */
  const pickWord = v => {
    const undo = updateCoach("Mot pour tes élèves", { word: v });
    if (undo) toast(nb(`Tu dis maintenant « ${v} ».`), { tone: "ok", undo });
  };
  return html`<${Card}>
    <div class="stack" style="--gap:16px">
      <div class="field">
        <span class="label" id="cc-couleur">Ta couleur</span>
        <div class="swatches" role="group" aria-labelledby="cc-couleur">
          ${ACCENTS.map(a => html`<button type="button" key=${a.color} class="swatch" style=${`--sw:${a.color}`}
            aria-pressed=${String(a.color.toLowerCase() === shown.toLowerCase())} aria-label=${a.name} title=${a.name}
            onClick=${() => { if (a.color.toLowerCase() !== current.toLowerCase()) commit(a.color, a.name.toLowerCase()); }}></button>`)}
          <label class=${`swatch custom${preset ? "" : " cc-on"}`} style=${`--sw:${shown}`} title="Autre couleur">
            <input type="color" value=${shown} aria-label="Autre couleur, au choix"
              onInput=${(/** @type {any} */ e) => { const v = e.currentTarget.value; if (isHex(v)) { setDraft(v); applyAccent(v); } }}
              onChange=${(/** @type {any} */ e) => { const v = e.currentTarget.value; if (isHex(v)) commit(v, "personnalisée"); }} />
          </label>
        </div>
        <span class="hint">${preset ? preset.name : "Couleur personnalisée"} · ${shown.toUpperCase()}</span>
      </div>
      <${BrandPreview} coach=${coach} />
      <div class="cc-divider"></div>
      <div class="stack" style="--gap:10px">
        <span class="strong">Tu parles de tes…</span>
        <${Segmented} label="Mot pour les personnes que tu suis" value=${word} options=${WORDS} onChange=${pickWord} />
        <span class="small muted">${nb(`Partout dans ton espace : l'onglet « ${cap(word)}s », « Inviter un ${word} », « Par ${word} ».`)}</span>
      </div>
    </div>
  <//>`;
}

/** Aperçu de l'app de l'élève, aux couleurs choisies (non interactif). @param {{ coach: Coach }} p */
function BrandPreview({ coach }) {
  return html`<div class="cc-preview" aria-hidden="true">
    <div class="cc-preview-top">
      <span class="app-logo s">${initials(coach.firstName, "")}</span>
      <span class="small"><b>Ton coach ${coach.firstName}</b><br /><span class="muted">Ce que voient tes ${coach.word || "élève"}s</span></span>
    </div>
    <div class="card hero pad cc-preview-hero">
      <div class="eyebrow">Aujourd'hui</div>
      <div class="h3">Haut du corps · 45 min</div>
      <span class="btn inverse s cc-preview-btn"><${Icon} name="play" />Commencer</span>
    </div>
    <div class="cc-preview-row">
      <span class="cc-dot"></span><span class="small">3 séances cette semaine</span><span class="cc-pill">${num(2, 0)}/3</span>
    </div>
  </div>`;
}
