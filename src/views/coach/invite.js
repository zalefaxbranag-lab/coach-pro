// @ts-check
/* Inviter un élève (« ton élève est en ligne en 30 secondes ») : un formulaire court aux valeurs par défaut
   intelligentes, puis l'écran de partage (QR code aux couleurs du coach, code, WhatsApp, SMS, lien) à l'adresse
   …/inviter?eleve=<id>, pour qu'on puisse y revenir. */
import { html, useState, useMemo } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { store, useWorld } from "../../lib/store.js";
import * as E from "../../engine/index.js";
import { clean, eur, plural } from "../../lib/format.js";
import { APP_NAME } from "../../config.js";
import { haptic } from "../../lib/haptics.js";
import { GOALS, programSummary } from "../../domain/program.js";
import { TopBar, Card, Button, Field, Input, Segmented, Select, Stepper, Chip } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { LEVEL_INFO, initialForm, suggestTemplate, newClientId, createInvite, goalLabel, usualPrice } from "./invite-data.js";
import { InviteShare } from "./invite-share.js";
import { nb } from "./activity-data.js";

/** @typedef {import("./invite-data.js").InviteForm} InviteForm */
/** @typedef {import("../../lib/types.js").Coach} Coach */

const LEVEL_LABEL = { essentiel: "Essentiel", complet: "Complet", expert: "Expert", tous: "Tous niveaux" };
const GOAL_ICON = { remise_en_forme: "activity", perte_de_poids: "scale", prise_de_muscle: "dumbbell", force: "trophy", course: "footprints", sante_bien_etre: "heart", performance: "target" };

/** @param {{ base: string, mode?: 'demo'|'solo' }} props */
export function InviteView({ base }) {
  const nav = useNav();
  const id = nav.params.eleve;
  return id ? html`<${InviteShare} base=${base} id=${id} />` : html`<${InviteForm} base=${base} />`;
}

/** @param {{ base: string }} props */
function InviteForm({ base }) {
  const w = useWorld();
  const nav = useNav();
  const toast = useToast();
  const [f, setF] = useState(() => initialForm(store.get()));
  const [tplTouched, setTplTouched] = useState(false);
  const [error, setError] = useState("");
  const word = w.coach?.word || "élève";
  const templates = useMemo(() => E.templatesOf(w), [w.programs]);
  /** @param {Partial<InviteForm>} patch */
  const set = patch => setF(prev => {
    const next = { ...prev, ...patch };
    // Le programme suit le niveau et l'objectif tant que le coach n'en a pas choisi un lui-même.
    if (!tplTouched && (patch.level || patch.goal)) next.templateId = suggestTemplate(store.get(), next.level, next.goal);
    return next;
  });
  const tpl = templates.find(t => t.id === f.templateId) || null;
  const first = clean(f.firstName, 40);

  const create = () => {
    if (!first) {
      setError(`Indique au moins le prénom de ton ${word}.`);
      try { document.getElementById("cc-inv-first")?.focus(); } catch { /* rien */ }
      return;
    }
    const now = Date.now();
    const id = newClientId(first, now);
    const form = { ...f };
    const token = store.update(`Invitation de ${first}`, x => createInvite(x, form, id, now));
    if (!token) { toast("L'invitation n'a pas pu être créée. Réessaie.", { tone: "danger" }); return; }
    const created = token.clients.find(c => c.id === id) || token.clients[token.clients.length - 1];
    haptic("success");
    nav.go(`${base}/inviter?eleve=${encodeURIComponent(created.id)}`, { replace: true });
    toast(`Invitation de ${first} prête.`, { tone: "ok", undo: () => store.revert(token) });
  };

  const priceLabel = f.formula === "mensuel" ? "Prix par mois" : f.formula === "forfait" ? "Prix du forfait" : "Prix par séance";
  return html`<div class="scroll cc-inv-scroll">
    <${TopBar} title=${`Inviter un ${word}`} fallback=${`${base}/eleves`} />
    <div class="page wide cc-inv">
      <div class="cc-inv-grid">
        <div class="stack cc-inv-form" style="--gap:14px">
          <p class="sub cc-lead">${nb(`Remplis l'essentiel : ton ${word} reçoit un lien et retrouve son programme, à tes couleurs, en 30 secondes. Tout se modifie ensuite.`)}</p>

          <${Card}>
            <div class="stack" style="--gap:14px">
              <div class="grid2">
                <${Field} label="Prénom" error=${error}>
                  <${Input} id="cc-inv-first" value=${f.firstName} onInput=${v => { set({ firstName: v }); if (error) setError(""); }} maxLength=${40}
                    placeholder="Lucas" autoComplete="off" enterKeyHint="next" />
                <//>
                <${Field} label="Nom (facultatif)">
                  <${Input} value=${f.lastName} onInput=${v => set({ lastName: v })} maxLength=${60} placeholder="Bernard" autoComplete="off" enterKeyHint="done" />
                <//>
              </div>
              <div class="field">
                <span class="label" id="cc-inv-goal">Objectif</span>
                <div class="cc-wrap-chips" role="group" aria-labelledby="cc-inv-goal">
                  ${GOALS.map(g => html`<${Chip} key=${g.id} pressed=${f.goal === g.id} icon=${GOAL_ICON[g.id]} onClick=${() => set({ goal: g.id })}>${g.label}<//>`)}
                </div>
              </div>
            </div>
          <//>

          <${Card}>
            <div class="stack" style="--gap:16px">
              <div class="field">
                <span class="label" id="cc-inv-level">Niveau de l'app</span>
                <div class="cc-options" role="group" aria-labelledby="cc-inv-level">
                  ${LEVEL_INFO.map(o => html`<button type="button" key=${o.value} class="cc-option" aria-pressed=${String(f.level === o.value)}
                      onClick=${() => { haptic("tick"); set({ level: o.value }); }}>
                    <span class="cc-radio" aria-hidden="true"></span>
                    <span class="grow stack" style="--gap:2px"><span class="strong">${o.label}</span><span class="small muted">${nb(o.sub)}</span></span>
                  </button>`)}
                </div>
              </div>
              <div class="field">
                <span class="label" id="cc-inv-format">Format</span>
                <${Segmented} label="Format" value=${f.format} onChange=${(/** @type {InviteForm['format']} */ v) => set({ format: v })}
                  options=${[{ value: "distance", label: "À distance" }, { value: "presentiel", label: "Présentiel" }, { value: "hybride", label: "Hybride" }]} />
              </div>
              <${Field} label="Programme de départ" hint=${tpl
                ? `${!tplTouched ? "Suggéré pour ce niveau et cet objectif · " : ""}${programSummary(tpl)}`
                : "Tu pourras en assigner un depuis sa fiche."}>
                <${Select} label="Programme de départ" value=${f.templateId}
                  options=${[{ value: "", label: "Choisir plus tard" }, ...templates.map(t => ({ value: t.id, label: `${t.name} · ${LEVEL_LABEL[/** @type {keyof typeof LEVEL_LABEL} */ (t.level)] || "Tous niveaux"}` }))]}
                  onChange=${(/** @type {string} */ v) => { setTplTouched(true); setF(prev => ({ ...prev, templateId: v })); }} />
              <//>
            </div>
          <//>

          <${Card}>
            <div class="stack" style="--gap:14px">
              <div class="field">
                <span class="label" id="cc-inv-formula">Formule</span>
                <${Segmented} label="Formule" value=${f.formula}
                  onChange=${(/** @type {InviteForm['formula']} */ v) => set({ formula: v, price: usualPrice(store.get(), v) })}
                  options=${[{ value: "mensuel", label: "Mensuel" }, { value: "forfait", label: "Forfait" }, { value: "seance", label: "À la séance" }]} />
              </div>
              <div class="cc-inv-prices">
                ${f.formula === "forfait" && html`<div class="field">
                  <span class="label">Séances</span>
                  <${Stepper} label="Nombre de séances du forfait" value=${f.sessions} min=${1} max=${100} step=${1} decimals=${0}
                    onChange=${(/** @type {number|null} */ v) => { if (v != null) set({ sessions: Math.round(v) }); }} />
                </div>`}
                <div class="field">
                  <span class="label">${priceLabel}</span>
                  <${Stepper} label=${`${priceLabel}, en euros`} value=${f.price} min=${0} max=${5000} step=${5} decimals=${0} unit="€"
                    onChange=${(/** @type {number|null} */ v) => { if (v != null) set({ price: v }); }} />
                </div>
              </div>
              <span class="small muted">${f.formula === "mensuel" ? `Première échéance aujourd'hui, puis chaque mois.` : f.formula === "forfait" ? `${plural(f.sessions, "séance")} pour ${eur(f.price)}, payable aujourd'hui. Tu le suis dans Activité.` : "Chaque séance faite est due. Tu le suis dans Activité."}</span>
            </div>
          <//>
        </div>
        <aside class="cc-inv-aside" aria-label="Aperçu de l'invitation">
          <${InvitePreview} coach=${w.coach} first=${first} f=${f} tplName=${tpl ? tpl.name : ""} />
        </aside>
      </div>
      <div class="cc-inv-cta">
        <${Button} kind="primary" size="l" block icon="user-plus" onClick=${create}>Créer l'invitation<//>
      </div>
    </div>
  </div>`;

}

/**
 * Aperçu de ce que l'élève va recevoir, aux couleurs du coach (écran large, mis à jour pendant la saisie).
 * @param {{ coach: Coach|null, first: string, f: InviteForm, tplName: string }} p
 */
function InvitePreview({ coach, first, f, tplName }) {
  const coachName = coach ? `${coach.firstName} ${coach.lastName}`.trim() : "Ton coach";
  const level = LEVEL_INFO.find(l => l.value === f.level);
  return html`<div class="cc-inv-preview">
    <div class="xs muted cc-inv-preview-k"><${Icon} name="eye" size=${14} />Ce que ${first || "ton élève"} va recevoir</div>
    <div class="card hero pad-l cc-inv-card" aria-hidden="true">
      <div class="hstack" style="--gap:10px">
        <span class="cc-inv-logo">${coach ? (coach.firstName || "?").trim()[0] || "?" : "?"}</span>
        <div class="stack" style="--gap:0"><span class="strong clamp1">${coachName}</span><span class="xs muted">t'invite sur ${APP_NAME}</span></div>
      </div>
      <div class="h2 mt16 clamp2">Salut ${first || html`<span class="cc-ph">Lucas</span>`},</div>
      <p class="sub cc-inv-card-text">ton programme t'attend${tplName ? html`${"\u00a0"}: <b>${tplName}</b>` : ""}.</p>
      <div class="cc-inv-tags">
        <span class="cc-inv-tag">${goalLabel(f.goal)}</span>
        <span class="cc-inv-tag">${level ? level.label : ""}</span>
        <span class="cc-inv-tag">${f.format === "distance" ? "À distance" : f.format === "presentiel" ? "Présentiel" : "Hybride"}</span>
      </div>
      <span class="btn inverse block mt16">Rejoindre ${coach ? coach.firstName : ""}</span>
    </div>
    <p class="xs muted cc-inv-preview-note">Le lien ne contient que son prénom, son niveau, son objectif, son programme de départ, ton nom et tes couleurs. Pas de prix, rien de santé.</p>
  </div>`;
}
