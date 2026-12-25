// @ts-check
/* Moi › Mon profil et ma marque : qui je suis (feuille « Mon profil »), ma couleur avec, dessous, ce que voient mes élèves,
   et le mot que j'emploie pour eux. Tout s'applique au toucher et s'annule. */
import { html, useState } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { ACCENTS } from "../../config.js";
import { cap, initials, num } from "../../lib/format.js";
import { ownPhone, showPhone } from "../../lib/phone.js";
import { haptic } from "../../lib/haptics.js";
import { Card, Badge, Button, Segmented, SectionHead, List, Row } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { applyAccent, isHex } from "../../ui/theme.js";
import { ProfileSheet, updateCoach } from "./settings-profile.js";
import { HelloSheet } from "./invite-hello.js";
import { nb, activeNowOf } from "./activity-data.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Coach} Coach */
/** @typedef {'élève'|'client'|'athlète'} Word */

const WORDS = /** @type {{ value: Word, label: string }[]} */ ([{ value: "élève", label: "Élève" }, { value: "client", label: "Client" }, { value: "athlète", label: "Athlète" }]);

/** @param {{ w: World, coach: Coach }} props */
export function BrandPage({ w, coach }) {
  const [profile, setProfile] = useState(false), [hello, setHello] = useState(false);
  const word = coach.word || "élève", phone = ownPhone(coach);
  const active = w.clients.filter(c => activeNowOf(w, c)).length; // comme Paiements : une invitation pas encore ouverte ne compte pas
  return html`
    <${Card} class="cc-profile">
      <div class="cc-profile-top">
        <span class="cc-ink"><span class="avatar l" style="background:var(--accent)" aria-hidden="true">${initials(coach.firstName, coach.lastName)}</span></span>
        <div class="grow stack" style="--gap:3px">
          <h2 class="h2 wrap-any">${`${coach.firstName} ${coach.lastName}`.trim()}</h2>
          <span class="small sub">${phone ? showPhone(phone) : `Coach${active ? ` · ${active} ${active > 1 ? `${word}s actifs` : `${word} actif`}` : ""}`}</span>
        </div>
        <${Button} kind="soft" icon="pencil" label="Modifier mon profil" onClick=${() => setProfile(true)}>Modifier<//>
      </div>
      ${coach.proCard && html`<div class="cc-pro"><${Badge} icon="badge-check" title=${`Carte n° ${coach.proCard}`}>Carte pro renseignée<//></div>`}
    <//>
    <section class="section" aria-labelledby="cc-couleur">
      <${SectionHead} id="cc-couleur" title="Ma couleur" />
      <${ColorCard} coach=${coach} />
    </section>
    <section class="section" aria-labelledby="cc-mots">
      <${SectionHead} id="cc-mots" title="Mes mots" />
      <${WordCard} coach=${coach} />
      <${List}><${Row} icon="message-circle" tone="neutral" title="Premier message" sub=${typeof coach.hello !== "string" ? "Celui de l'app" : coach.hello.trim() ? "Le tien" : "Aucun"} onClick=${() => { haptic("tap"); setHello(true); }} /><//>
    </section>
    <${ProfileSheet} open=${profile} onClose=${() => setProfile(false)} coach=${coach} />
    <${HelloSheet} open=${hello} onClose=${() => setHello(false)} coach=${coach} />`;
}

/** Couleur (6 préréglages + personnalisée), aperçu en direct. @param {{ coach: Coach }} p */
function ColorCard({ coach }) {
  const toast = useToast();
  const current = isHex(coach.brand?.color) ? /** @type {string} */ (coach.brand.color) : ACCENTS[0].color;
  const [draft, setDraft] = useState(/** @type {string|null} */ (null));
  const shown = draft || current;
  const preset = ACCENTS.find(a => a.color.toLowerCase() === shown.toLowerCase());
  /** @param {string} color @param {string} label */
  const commit = (color, label) => {
    setDraft(null);
    const undo = updateCoach("Couleur", { color });
    applyAccent(store.get().coach?.brand?.color);
    if (!undo) return;
    haptic("tick");
    toast(nb(`Couleur : ${label}.`), { tone: "ok", undo });
  };
  return html`<${Card}>
    <div class="stack" style="--gap:16px">
      <div class="swatches" role="group" aria-label="Ta couleur">
        ${ACCENTS.map(a => html`<button type="button" key=${a.color} class="swatch" style=${`--sw:${a.color}`}
          aria-pressed=${String(a.color.toLowerCase() === shown.toLowerCase())} aria-label=${a.name} title=${a.name}
          onClick=${() => { if (a.color.toLowerCase() !== current.toLowerCase()) commit(a.color, a.name.toLowerCase()); }}></button>`)}
        <label class=${`swatch custom${preset ? "" : " cc-on"}`} style=${`--sw:${shown}`} title=${preset ? "Autre couleur" : `Autre couleur : ${shown.toUpperCase()}`}>
          <input type="color" value=${shown} aria-label="Autre couleur, au choix"
            onInput=${(/** @type {any} */ e) => { const v = e.currentTarget.value; if (isHex(v)) { setDraft(v); applyAccent(v); } }}
            onChange=${(/** @type {any} */ e) => { const v = e.currentTarget.value; if (isHex(v)) commit(v, "personnalisée"); }} />
        </label>
      </div>
      <${BrandPreview} coach=${coach} />
    </div>
  <//>`;
}

/** Le mot du coach pour les personnes suivies. @param {{ coach: Coach }} p */
function WordCard({ coach }) {
  const toast = useToast();
  const word = coach.word || "élève";
  /** @param {Word} v */
  const pick = v => {
    const undo = updateCoach("Mot pour les personnes suivies", { word: v });
    if (undo) toast(nb(`Tu dis maintenant « ${v} ».`), { tone: "ok", undo });
  };
  return html`<${Card}><div class="stack" style="--gap:10px">
    <span class="strong">Tu dis plutôt…</span>
    <${Segmented} label="Mot pour les personnes que tu suis" value=${word} options=${WORDS} onChange=${pick} />
    <span class="small sub">${nb(`Partout, comme dans l'onglet « ${cap(word)}s ».`)}</span>
  </div><//>`;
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
