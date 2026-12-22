// @ts-check
/* Inviter un élève (« ton élève est en ligne en 2 minutes ») : un formulaire court (prénom facultatif, objectif,
   lieu d'entraînement, programme suggéré pour cet objectif), le reste replié sous « Plus d'options » avec des valeurs
   par défaut intelligentes (niveau Essentiel, repas selon le niveau) ; puis l'écran de partage (QR code aux couleurs
   du coach, WhatsApp, SMS, lien) à l'adresse …/inviter?eleve=<id>, pour qu'on puisse y revenir. Rien n'est dû avant
   l'arrivée de l'élève : la première échéance tombe le jour de son arrivée. Sa première séance en version découverte
   (Essentiel) est dite au coach avec les chiffres que l'élève verra (`discoveryForForm`). */
import { html, useState, useMemo } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { store, useWorld } from "../../lib/store.js";
import * as E from "../../engine/index.js";
import { cap, clean, eur, plural } from "../../lib/format.js";
import { polite } from "../../lib/greet.js";
import { ownPhone, phoneOk } from "../../lib/phone.js";
import { APP_NAME } from "../../config.js";
import { haptic } from "../../lib/haptics.js";
import { GOALS, programSummary } from "../../domain/program.js";
import { TopBar, Card, Button, Field, Input, Segmented, Select, Stepper, Chip, TextArea } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useReveal } from "../../ui/reveal.js";
import { useToast } from "../../ui/screen.js";
import {
  LEVEL_INFO, NUTRITION_INFO, PLACE_INFO, initialForm, suggestTemplate, suggestionHint, placeNote, defaultNutrition, newClientId, createInvite,
  goalLabel, usualPrice, welcomeText, parsePrice, priceText, priceLine, startName, discoveryForForm, discoveryText,
} from "./invite-data.js";
import { WELCOME_MAX, defaultWelcome } from "../shared/invite-link.js";
import { InviteShare } from "./invite-share.js";
import { InviteMany } from "./invite-many.js";
import { InviteSend } from "./invite-send.js";
import { nb } from "./activity-data.js";
import { countRule } from "./money-words.js";
import { mots } from "../../lib/elision.js";
import { PhoneField } from "../shared/phone-field.js";
import { HabitsSheet } from "../shared/habits-edit.js";

/** @typedef {import("./invite-data.js").InviteForm} InviteForm */
/** @typedef {import("../../lib/types.js").Coach} Coach */

const LEVEL_LABEL = { essentiel: "Essentiel", complet: "Complet", expert: "Expert", tous: "Tous niveaux" };
const GOAL_ICON = { remise_en_forme: "activity", perte_de_poids: "scale", prise_de_muscle: "dumbbell", force: "trophy", course: "footprints", sante_bien_etre: "heart", performance: "target" };
const FORMAT_LABEL = { distance: "À distance", presentiel: "Présentiel", hybride: "Hybride" };

/** @param {{ base: string, mode?: 'demo'|'solo' }} props */
export function InviteView({ base }) {
  const { eleve: id, liste, envoyer } = useNav().params;
  return id ? html`<${InviteShare} base=${base} id=${id} />` : envoyer ? html`<${InviteSend} base=${base} />`
    : liste ? html`<${InviteMany} base=${base} />` : html`<${InviteForm} base=${base} />`;
}

/** @param {{ base: string }} props */
function InviteForm({ base }) {
  const w = useWorld();
  const nav = useNav();
  const toast = useToast();
  const [f, setF] = useState(() => initialForm(store.get()));
  const [tplTouched, setTplTouched] = useState(false);
  const [foodTouched, setFoodTouched] = useState(false);
  const [more, setMore] = useState(false), moreBox = useReveal(more);
  // Prix tel que tapé (« 59,90 ») : jamais arrondi à l'euro ; le formulaire garde le montant lu, au centime.
  const [priceRaw, setPriceRaw] = useState(() => priceText(f.price));
  const word = w.coach?.word || "élève";
  const templates = useMemo(() => E.templatesOf(w), [w.programs]);
  /** @param {Partial<InviteForm>} patch */
  const set = patch => setF(prev => {
    const next = { ...prev, ...patch };
    // Le programme suit l'objectif (puis le niveau) tant que le coach n'en a pas choisi un lui-même.
    if (!tplTouched && (patch.level || patch.goal)) next.templateId = suggestTemplate(store.get(), next.level, next.goal);
    // Le suivi des repas suit le niveau (Essentiel : aucun) tant que le coach n'y a pas touché.
    if (!foodTouched && patch.level) next.nutrition = defaultNutrition(next.level);
    return next;
  });
  const tpl = templates.find(t => t.id === f.templateId) || null;
  const first = clean(f.firstName, 40);
  const welcome = welcomeText(f);
  /** Texte affiché dans le champ, tel que tapé (jamais rogné pendant la saisie). */
  const welcomeRaw = f.welcome === null ? defaultWelcome(first, !!f.templateId) : f.welcome;
  const priceOk = parsePrice(priceRaw) !== null;
  const [tried, setTried] = useState(false), [habitsOpen, setHabitsOpen] = useState(false);
  /** @param {string} v */
  const onPrice = v => { setPriceRaw(v); const n = parsePrice(v); if (n !== null) set({ price: n }); };
  const tplHint = tpl
    ? [!tplTouched ? suggestionHint(tpl, f.goal) : "", programSummary(tpl), placeNote(tpl, f.place)].filter(Boolean).join(" · ")
    : "Tu pourras en assigner un depuis sa fiche.";
  // Première séance en version découverte (Essentiel, à distance) : les chiffres du moteur, ceux que l'élève verra.
  const disco = useMemo(() => discoveryForForm(store.get(), f, Date.now()), [f.level, f.format, f.templateId, f.place, f.goal]);
  const who = first || `ton ${word}`;

  const create = () => {
    if (!priceOk) { setMore(true); toast("Indique un prix, par exemple 120 ou 59,90.", { tone: "danger" }); return; }
    if (!phoneOk(f.phone)) { setTried(true); toast("Vérifie son numéro de téléphone, ou efface-le.", { tone: "danger" }); return; }
    const now = Date.now();
    const id = newClientId(first, now);
    const form = { ...f };
    const token = store.update(first ? `Invitation ${E.deNom(first)}` : "Invitation créée", x => createInvite(x, form, id, now));
    if (!token) { toast("L'invitation n'a pas pu être créée. Réessaie.", { tone: "danger" }); return; }
    const created = token.clients.find(c => c.id === id) || token.clients[token.clients.length - 1];
    haptic("success");
    nav.go(`${base}/inviter?eleve=${encodeURIComponent(created.id)}`, { replace: true });
    toast(first ? `Invitation ${E.deNom(first)} prête.` : "Invitation prête.", { tone: "ok", undo: () => store.revert(token) });
  };

  const priceLabel = f.formula === "mensuel" ? "Prix par mois" : f.formula === "forfait" ? "Prix du forfait" : "Prix par séance";
  const level = LEVEL_INFO.find(l => l.value === f.level);
  const nutrition = NUTRITION_INFO.find(n => n.value === f.nutrition);
  const habits = f.habits || [];
  const summary = [level ? `Niveau ${level.label}` : "", FORMAT_LABEL[f.format], priceLine(f), nutrition ? (nutrition.value === "aucune" ? "sans suivi des repas" : `Repas : ${nutrition.label.toLowerCase()}`) : "", habits.length ? plural(habits.length, "habitude") : "", welcome ? "mot de bienvenue" : ""].filter(Boolean).join(" · ");
  return html`<div class="scroll cc-inv-scroll">
    <${TopBar} title=${`Inviter un ${word}`} fallback=${`${base}/eleves`} />
    <div class="page wide cc-inv">
      <div class="cc-inv-grid">
        <div class="stack cc-inv-form" style="--gap:14px">
          <p class="sub cc-lead">${nb(`Ton ${word} reçoit un lien et retrouve son programme, à tes couleurs, en 2 minutes. Tout se modifie ensuite.`)}</p>
          <button type="button" class="card cc-many-door" onClick=${() => { haptic("tap"); nav.go(`${base}/inviter?liste=1`); }}>
            <span class="tile" aria-hidden="true"><${Icon} name="clipboard-list" /></span>
            <span class="grow stack" style="--gap:2px"><span class="strong">Plusieurs ${mots(word)} d'un coup</span><span class="small muted">${nb("Colle ta liste : noms, numéros, prix. L'app prépare tout.")}</span></span>
            <${Icon} name="chevron-right" class="chev" />
          </button>

          <${Card}>
            <div class="stack" style="--gap:16px">
              <${Field} label="Prénom" hint=${`Sinon, ton ${word} le donnera à son arrivée.`}>
                <${Input} id="cc-inv-first" value=${f.firstName} onInput=${v => set({ firstName: v })} maxLength=${40}
                  placeholder="Facultatif" autoComplete="off" enterKeyHint="done" />
              <//>
              <${PhoneField} value=${f.phone} onInput=${v => set({ phone: v })} strict=${tried} hint="L'invitation s'ouvre dans la bonne conversation. Son numéro n'est pas dans le lien." />
              <div class="field">
                <span class="label" id="cc-inv-goal">Objectif</span>
                <div class="cc-wrap-chips" role="group" aria-labelledby="cc-inv-goal">
                  ${GOALS.map(g => html`<${Chip} key=${g.id} pressed=${f.goal === g.id} icon=${GOAL_ICON[g.id]} onClick=${() => set({ goal: g.id })}>${g.label}<//>`)}
                </div>
              </div>
              <div class="field">
                <span class="label" id="cc-inv-place">${first ? `Où s'entraîne ${first}${"\u00a0"}?` : `Où s'entraîne ton ${word}${"\u00a0"}?`}</span>
                <div class="cc-wrap-chips" role="group" aria-labelledby="cc-inv-place">
                  ${PLACE_INFO.map(o => html`<${Chip} key=${o.value} pressed=${f.place === o.value} icon=${o.icon} onClick=${() => set({ place: o.value })}>${o.label}<//>`)}
                </div>
              </div>
              <${Field} label="Programme de départ" hint=${tplHint}>
                <${Select} label="Programme de départ" value=${f.templateId}
                  options=${[{ value: "", label: "Choisir plus tard" }, ...templates.map(t => ({ value: t.id, label: `${t.name} · ${LEVEL_LABEL[/** @type {keyof typeof LEVEL_LABEL} */ (t.level)] || "Tous niveaux"}` }))]}
                  onChange=${(/** @type {string} */ v) => { setTplTouched(true); setF(prev => ({ ...prev, templateId: v })); }} />
              <//>
              ${disco && html`<p class="small cc-disco"><${Icon} name="sparkles" size=${16} /><span>${nb(discoveryText(disco, who))}</span></p>`}
            </div>
          <//>

          <div class=${`card cc-more${more ? " is-open" : ""}`} ref=${moreBox}>
            <button type="button" class="cc-more-head" aria-expanded=${String(more)} aria-controls="cc-inv-more" onClick=${() => { haptic("tick"); setMore(!more); }}>
              <span class="grow stack" style="--gap:2px">
                <span class="strong">Plus d'options</span>
                <span class="small muted cc-more-sum">${summary}</span>
              </span>
              <${Icon} name=${more ? "chevron-up" : "chevron-down"} class="chev" />
            </button>
            ${more && html`<div class="stack cc-more-body" id="cc-inv-more" style="--gap:18px">
              <${Field} label="Nom (facultatif)">
                <${Input} value=${f.lastName} onInput=${v => set({ lastName: v })} maxLength=${60} placeholder="Bernard" autoComplete="off" enterKeyHint="done" />
              <//>
              <div class="field">
                <span class="label" id="cc-inv-level">Suivi dans l'app</span>
                <span class="small muted" id="cc-inv-level-help">Ce que l'app montre et demande à ${first || `ton ${word}`}. Ce n'est pas son niveau sportif.</span>
                <div class="cc-options" role="group" aria-labelledby="cc-inv-level" aria-describedby="cc-inv-level-help">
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
              <div class="stack" style="--gap:14px">
                <div class="field">
                  <span class="label" id="cc-inv-formula">Formule</span>
                  <${Segmented} label="Formule" value=${f.formula}
                    onChange=${(/** @type {InviteForm['formula']} */ v) => { const price = usualPrice(store.get(), v); setPriceRaw(priceText(price)); set({ formula: v, price }); }}
                    options=${[{ value: "mensuel", label: "Mensuel" }, { value: "forfait", label: "Forfait" }, { value: "seance", label: "À la séance" }]} />
                </div>
                <div class="cc-inv-prices">
                  ${f.formula === "forfait" && html`<div class="field">
                    <span class="label">Séances</span>
                    <${Stepper} label="Nombre de séances du forfait" value=${f.sessions} min=${1} max=${100} step=${1} decimals=${0}
                      onChange=${(/** @type {number|null} */ v) => { if (v != null) set({ sessions: Math.round(v) }); }} />
                  </div>`}
                  <${Field} label=${`${priceLabel} (€)`} error=${priceOk ? null : "Indique un montant, par exemple 120 ou 59,90."}>
                    <${Input} value=${priceRaw} onInput=${onPrice} inputMode="decimal" placeholder="120" label=${`${priceLabel} en euros`} enterKeyHint="done" />
                  <//>
                </div>
                <span class="small muted">${nb(f.formula === "mensuel" ? `Première échéance le jour où ${who} commence, puis chaque mois. Rien n'est dû avant.`
                  : `${f.formula === "forfait" ? `${plural(f.sessions, "séance")} pour ${eur(f.price)}, à payer le jour où ${who} commence. ` : ""}${countRule(f.formula, f.format, { who, demo: true })}`)}</span>
              </div>
              <div class="field">
                <span class="label" id="cc-inv-food">Suivi des repas</span>
                <div class="cc-options cc-options-2" role="group" aria-labelledby="cc-inv-food">
                  ${NUTRITION_INFO.map(o => html`<button type="button" key=${o.value} class="cc-option" aria-pressed=${String(f.nutrition === o.value)}
                      onClick=${() => { haptic("tick"); setFoodTouched(true); set({ nutrition: o.value }); }}>
                    <span class="cc-radio" aria-hidden="true"></span>
                    <span class="grow stack" style="--gap:2px"><span class="strong">${o.label}</span><span class="small muted">${nb(o.sub)}</span></span>
                  </button>`)}
                </div>
              </div>
              <div class="field">
                <span class="label" id="cc-inv-habits">Habitudes à cocher (facultatif)</span>
                ${habits.length ? html`<ul class="cc-inv-habits" aria-labelledby="cc-inv-habits">${habits.map(h => html`<li key=${h}><${Icon} name="circle-check" size=${16} /><span class="wrap-any">${h}</span></li>`)}</ul>`
                  : html`<span class="small muted">${nb("Boire, marcher, dormir : des gestes simples, à cocher chaque jour.")}</span>`}
                <div><${Button} kind="secondary" icon=${habits.length ? "pencil" : "plus"} onClick=${() => { haptic("tap"); setHabitsOpen(true); }}>${habits.length ? "Changer ses habitudes" : "Choisir ses habitudes"}<//></div>
              </div>
              <div class="field">
                <div class="between">
                  <span class="label" id="cc-inv-welcome">Mot de bienvenue</span>
                  <span class="xs muted tnum">${welcomeRaw.length} / ${WELCOME_MAX}</span>
                </div>
                <${TextArea} value=${welcomeRaw} onInput=${v => set({ welcome: v })} rows=${5} maxLength=${WELCOME_MAX} label="Mot de bienvenue" />
                <span class="hint">${nb(`Ton premier message dans votre fil, à son arrivée. Efface-le pour ne rien envoyer.`)}</span>
              </div>
            </div>`}
          </div>
        </div>
        <aside class="cc-inv-aside" aria-label="Aperçu de l'invitation">
          <${InvitePreview} coach=${w.coach} first=${first} f=${f} tplName=${startName(tpl, f.place)} welcome=${welcome} word=${word} />
        </aside>
      </div>
      <div class="cc-inv-cta">
        <${Button} kind="primary" size="l" block icon="user-plus" disabled=${!priceOk} onClick=${create}>Créer l'invitation<//>
      </div>
    </div>
    ${habitsOpen && html`<${HabitsSheet} title=${`Habitudes ${E.deNom(who)}`} lead=${`${cap(who)} les coche d'un toucher, chaque jour, sur son accueil. Deux ou trois suffisent pour commencer.`} saveLabel="Valider"
      value=${habits} mine=${E.habitsUsed(w)} mineTitle="Celles que tu donnes déjà" onSave=${(/** @type {string[]} */ list) => { set({ habits: list }); setHabitsOpen(false); }} onClose=${() => setHabitsOpen(false)} />`}
  </div>`;
}

/**
 * Aperçu de ce que l'élève va recevoir, aux couleurs du coach (écran large, mis à jour pendant la saisie).
 * @param {{ coach: Coach|null, first: string, f: InviteForm, tplName: string, welcome: string, word: string }} p
 */
function InvitePreview({ coach, first, f, tplName, welcome, word }) {
  const coachName = coach ? `${coach.firstName} ${coach.lastName}`.trim() : "Ton coach";
  const level = LEVEL_INFO.find(l => l.value === f.level);
  return html`<div class="cc-inv-preview">
    <div class="xs muted cc-inv-preview-k"><${Icon} name="eye" size=${14} />Ce ${E.queNom(first || `ton ${word}`)} va recevoir</div>
    <div class="card hero pad-l cc-inv-card" aria-hidden="true">
      <div class="hstack" style="--gap:10px">
        <span class="cc-inv-logo">${coach ? (coach.firstName || "?").trim()[0] || "?" : "?"}</span>
        <div class="stack" style="--gap:0"><span class="strong wrap-any">${coachName}</span><span class="xs muted">t'invite sur ${APP_NAME}</span></div>
      </div>
      <div class="h2 mt16 wrap-any">${polite(`Salut${first ? ` ${first}` : ""} !`)}</div>
      <p class="sub cc-inv-card-text">${tplName ? html`Ton programme t'attend${"\u00a0"}: <b>${tplName}</b>.` : `${coach ? coach.firstName : "Ton coach"} prépare ton programme.`}</p>
      <div class="cc-inv-tags">
        <span class="cc-inv-tag">${goalLabel(f.goal)}</span>
        <span class="cc-inv-tag">${level ? level.label : ""}</span>
        <span class="cc-inv-tag">${FORMAT_LABEL[f.format]}</span>
      </div>
      <span class="btn inverse block mt16">Rejoindre ${coach ? coach.firstName : ""}</span>
    </div>
    ${welcome && html`<div class="cc-inv-hello" aria-label="Premier message">
      <span class="xs muted">Son premier message${coach ? `, ${E.deNom(coach.firstName)}` : ""}</span>
      <p class="cc-inv-bubble small">${welcome}</p>
    </div>`}
    <p class="xs muted cc-inv-preview-note">Le lien contient seulement son prénom, son niveau, son objectif, son programme de départ, son lieu d'entraînement, le suivi des repas${f.habits && f.habits.length ? ", ses habitudes" : ""}, ton mot de bienvenue, ton nom${ownPhone(coach) ? ", ton numéro" : ""} et tes couleurs. Pas de prix, rien de santé.</p>
  </div>`;
}
