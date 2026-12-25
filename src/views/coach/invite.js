// @ts-check
/* Ajouter un élève : son prénom, son programme, le premier message qu'il lira, et son lien est prêt. Le reste attend sous « Plus
   d'options » (nom, prix, format), et le plus rare encore dessous (objectif, lieu, repas, habitudes) : des valeurs qui conviennent à
   presque tout le monde. Puis l'écran du lien à envoyer (invite-share.js), à l'adresse …/inviter?eleve=<id>, pour qu'on puisse y
   revenir. Rien n'est dû avant l'arrivée de l'élève : la première échéance tombe ce jour-là. */
import { html, useState, useMemo, useEffect } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { store, useWorld } from "../../lib/store.js";
import { isLinked } from "../../lib/link.js";
import * as E from "../../engine/index.js";
import { cap, clean, eur, plural } from "../../lib/format.js";
import { polite } from "../../lib/greet.js";
import { phoneOk } from "../../lib/phone.js";
import { APP_NAME } from "../../config.js";
import { haptic } from "../../lib/haptics.js";
import { GOALS, programSummary } from "../../domain/program.js";
import { TopBar, Card, Button, Field, Input, Segmented, Select, Stepper, Chip } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useReveal } from "../../ui/reveal.js";
import { hasMouse, readyToType } from "../../ui/enter.js";
import { useToast } from "../../ui/screen.js";
import {
  LEVEL_INFO, NUTRITION_INFO, PLACE_INFO, formAgain, suggestTemplate, placeNote, defaultNutrition, newClientId, createInvite,
  goalLabel, usualPrice, usualWelcome, slotName, parsePrice, priceOf, priceText, priceLine, startName, discoveryForForm, discoveryText,
} from "./invite-data.js";
import { FirstMessage } from "./invite-hello.js";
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

const GOAL_ICON = { remise_en_forme: "activity", perte_de_poids: "scale", prise_de_muscle: "dumbbell", force: "trophy", course: "footprints", sante_bien_etre: "heart", performance: "target" };
const FORMAT_LABEL = { distance: "À distance", presentiel: "Présentiel", hybride: "Hybride" };
/** Le premier message promet un programme : à relire si aucun n'est choisi. */
const PROMISE = /programme[^.!?]*(?:est (?:déjà )?prêt|t['’]attend)/i;

/** @param {{ base: string, mode?: 'demo'|'solo' }} props */
export function InviteView({ base }) {
  const { eleve: id, liste, envoyer, comme } = useNav().params;
  return id ? html`<${InviteShare} base=${base} id=${id} />` : envoyer ? html`<${InviteSend} base=${base} />`
    : liste ? html`<${InviteMany} base=${base} />` : html`<${InviteForm} base=${base} like=${comme} />`;
}

/** `like` : la fiche d'une personne déjà suivie, ajoutée à nouveau. @param {{ base: string, like?: string }} props */
function InviteForm({ base, like }) {
  const w = useWorld();
  const nav = useNav();
  const toast = useToast();
  const [f, setF] = useState(() => formAgain(store.get(), like));
  const [tplTouched, setTplTouched] = useState(false);
  const [foodTouched, setFoodTouched] = useState(false);
  const [more, setMore] = useState(false), moreBox = useReveal(more);
  const [rare, setRare] = useState(false), rareBox = useReveal(rare);
  const [keep, setKeep] = useState(false);
  // Prix tel que tapé (« 59,90 ») : jamais arrondi à l'euro ; le formulaire garde le montant lu, au centime. Vide : pas encore fixé.
  const [priceRaw, setPriceRaw] = useState(() => priceText(f.price));
  const [mouse] = useState(hasMouse);
  useEffect(() => { readyToType(document.getElementById("cc-inv-first")?.parentElement); }, []);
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
  // Le premier message : celui qui est proposé suit le prénom et le programme ; retouché, il est tel que tapé.
  const usual = usualWelcome(w.coach, first, !!f.templateId), hello = f.welcome === null ? usual : f.welcome;
  // Sans prix : permis dans l'espace d'un vrai coach, rien n'est inventé ; il se note plus tard, sur la fiche.
  const free = isLinked(w.ns) && !priceRaw.trim(), priceOk = priceOf(w, priceRaw) !== null;
  const [tried, setTried] = useState(false), [habitsOpen, setHabitsOpen] = useState(false);
  /** @param {string} v */
  const onPrice = v => { setPriceRaw(v); const n = parsePrice(v); set({ price: n === null ? 0 : n }); };
  // Première séance en version découverte (Essentiel, à distance) : les chiffres du moteur, ceux que l'élève verra.
  const disco = useMemo(() => (more && rare ? discoveryForForm(store.get(), f, Date.now()) : null), [more, rare, f.level, f.format, f.templateId, f.place, f.goal]);
  const who = first || `ton ${word}`, noName = tried && !first;

  const create = () => {
    setTried(true);
    if (!first) { haptic("warn"); document.getElementById("cc-inv-first")?.focus(); return; }
    if (!priceOk) { setMore(true); toast("Indique un prix, par exemple 120 ou 59,90.", { tone: "danger" }); return; }
    if (!phoneOk(f.phone)) { toast("Vérifie son numéro de téléphone, ou efface-le.", { tone: "danger" }); return; }
    const now = Date.now(), id = newClientId(first, now), form = { ...f };
    const own = keep && f.welcome !== null ? slotName(f.welcome, first) : null;
    const token = store.update(`Ajout ${E.deNom(first)}`, x => { const n = createInvite(x, form, id, now); return own === null || n === x ? n : E.setCoach(n, { hello: own }, now); });
    if (!token) { toast(`${first} n'a pas pu être ajouté. Réessaie.`, { tone: "danger" }); return; }
    const created = token.clients.find(c => c.id === id) || token.clients[token.clients.length - 1];
    haptic("success");
    nav.go(`${base}/inviter?eleve=${encodeURIComponent(created.id)}`, { replace: true });
  };

  const priceLabel = f.formula === "mensuel" ? "Prix par mois" : f.formula === "forfait" ? "Prix du forfait" : "Prix par séance";
  const nutrition = NUTRITION_INFO.find(n => n.value === f.nutrition), place = PLACE_INFO.find(p => p.value === f.place);
  const habits = f.habits || [];
  const rareSum = [goalLabel(f.goal), place ? place.label : "", (LEVEL_INFO.find(l => l.value === f.level) || LEVEL_INFO[0]).label, nutrition && nutrition.value !== "aucune" ? `repas : ${nutrition.label.toLowerCase()}` : "", habits.length ? plural(habits.length, "habitude") : ""].filter(Boolean).join(" · ");
  const summary = [clean(f.lastName, 60) || "Nom", f.price > 0 ? priceLine(f) : "prix", FORMAT_LABEL[f.format].toLowerCase(), "objectif…"].join(" · ");
  return html`<div class="scroll cc-inv-scroll">
    <${TopBar} title=${`Ajouter un ${word}`} fallback=${`${base}/eleves`} />
    <div class="page wide cc-inv">
      <div class="cc-inv-grid">
        <div class="stack cc-inv-form" style="--gap:14px">
          <${Card}>
            <div class="stack" style="--gap:18px">
              <${Field} label="Prénom" error=${noName ? "Écris son prénom." : null}>
                <${Input} id="cc-inv-first" value=${f.firstName} onInput=${v => set({ firstName: v })} maxLength=${40}
                  placeholder="Nadia" autoComplete="off" enterKeyHint="done" onEnter=${mouse ? create : undefined} />
              <//>
              <${PhoneField} value=${f.phone} onInput=${v => set({ phone: v })} strict=${tried} onEnter=${mouse ? create : undefined} hint="Pour envoyer le lien directement dans la bonne conversation." />
              <${Field} label="Programme" hint=${nb(tpl ? [programSummary(tpl), placeNote(tpl, f.place)].filter(Boolean).join(" · ") : "Tu le choisiras depuis sa fiche.")}>
                <${Select} label="Programme" value=${f.templateId}
                  options=${[...templates.map(t => ({ value: t.id, label: t.name })), { value: "", label: "Choisir plus tard" }]}
                  onChange=${(/** @type {string} */ v) => { setTplTouched(true); setF(prev => ({ ...prev, templateId: v })); }} />
              <//>
            </div>
          <//>

          <${FirstMessage} text=${hello} changed=${f.welcome !== null && f.welcome.trim() !== usual} onText=${(/** @type {string|null} */ v) => set({ welcome: v })}
            keep=${keep} onKeep=${setKeep} when=${!f.templateId && PROMISE.test(hello) ? "Il parle d'un programme prêt, et tu n'en as pas choisi." : `${cap(who)} le lit en arrivant.`} />

          <div class=${`card cc-more${more ? " is-open" : ""}`} ref=${moreBox}>
            <button type="button" class="cc-more-head" aria-expanded=${String(more)} aria-controls="cc-inv-more" onClick=${() => { haptic("tick"); setMore(!more); }}>
              <span class="grow stack" style="--gap:2px">
                <span class="strong">Plus d'options</span>
                <span class="small muted cc-more-sum">${summary}</span>
              </span>
              <${Icon} name=${more ? "chevron-up" : "chevron-down"} class="chev" />
            </button>
            ${more && html`<div class="stack cc-more-body" id="cc-inv-more" style="--gap:20px">
              <${Field} label="Nom">
                <${Input} value=${f.lastName} onInput=${v => set({ lastName: v })} maxLength=${60} placeholder="Bernard" autoComplete="off" enterKeyHint="done" />
              <//>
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
                <span class="small muted">${nb(free ? "Sans prix, rien n'est compté. Tu pourras le noter depuis sa fiche."
                  : f.formula === "mensuel" ? `Première échéance le jour où ${who} commence, puis chaque mois. Rien n'est dû avant.`
                  : `${f.formula === "forfait" ? `${plural(f.sessions, "séance")} pour ${eur(f.price)}, à payer le jour où ${who} commence. ` : ""}${countRule(f.formula, f.format, { who, demo: !isLinked(w.ns) })}`)}</span>
              </div>
              <div class="field">
                <span class="label" id="cc-inv-format">Vous vous voyez ?</span>
                <${Segmented} label="Format" value=${f.format} onChange=${(/** @type {InviteForm['format']} */ v) => set({ format: v })}
                  options=${[{ value: "distance", label: "À distance" }, { value: "presentiel", label: "Présentiel" }, { value: "hybride", label: "Hybride" }]} />
              </div>
              <div class="cc-rare">
                <button type="button" class="cc-more-head cc-rare-head" aria-expanded=${String(rare)} aria-controls="cc-inv-rare" onClick=${() => { haptic("tick"); setRare(!rare); }}>
                  <span class="grow stack" style="--gap:2px">
                    <span class="strong">Objectif, lieu, repas, habitudes</span>
                    <span class="small muted cc-more-sum">${rareSum}</span>
                  </span>
                  <${Icon} name=${rare ? "chevron-up" : "chevron-down"} class="chev" />
                </button>
                ${rare && html`<div class="stack cc-rare-body" id="cc-inv-rare" style="--gap:20px" ref=${rareBox}>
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
                  <div class="field">
                    <span class="label" id="cc-inv-level">Son app</span>
                    <span class="small muted" id="cc-inv-level-help">Ce qu'elle montre et demande. Ce n'est pas un niveau sportif.</span>
                    <div class="cc-options" role="group" aria-labelledby="cc-inv-level" aria-describedby="cc-inv-level-help">
                      ${LEVEL_INFO.map(o => html`<button type="button" key=${o.value} class="cc-option" aria-pressed=${String(f.level === o.value)}
                          onClick=${() => { haptic("tick"); set({ level: o.value }); }}>
                        <span class="cc-radio" aria-hidden="true"></span>
                        <span class="grow stack" style="--gap:2px"><span class="strong">${o.label}</span><span class="small muted">${nb(o.sub)}</span></span>
                      </button>`)}
                    </div>
                    ${disco && html`<p class="small cc-disco"><${Icon} name="sparkles" size=${16} /><span>${nb(discoveryText(disco, who))}</span></p>`}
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
                    <span class="label" id="cc-inv-habits">Habitudes à cocher</span>
                    ${habits.length ? html`<ul class="cc-inv-habits" aria-labelledby="cc-inv-habits">${habits.map(h => html`<li key=${h}><${Icon} name="circle-check" size=${16} /><span class="wrap-any">${h}</span></li>`)}</ul>`
                      : html`<span class="small muted">${nb("Boire, marcher, dormir : des gestes simples, à cocher chaque jour.")}</span>`}
                    <div><${Button} kind="secondary" icon=${habits.length ? "pencil" : "plus"} onClick=${() => { haptic("tap"); setHabitsOpen(true); }}>${habits.length ? "Changer ses habitudes" : "Choisir ses habitudes"}<//></div>
                  </div>
                </div>`}
              </div>
            </div>`}
          </div>
          <button type="button" class="li-link li-many" onClick=${() => { haptic("tap"); nav.go(`${base}/inviter?liste=1`); }}>Plusieurs ${mots(word)} à ajouter ? Colle ta liste</button>
        </div>
        <aside class="cc-inv-aside" aria-label="Aperçu de l'invitation">
          <${InvitePreview} coach=${w.coach} first=${first} f=${f} tplName=${startName(tpl, f.place)} word=${word} />
        </aside>
      </div>
      <div class="cc-inv-cta">
        <${Button} kind="primary" size="l" block iconRight="arrow-right" onClick=${create}>Créer son lien<//>
      </div>
    </div>
    ${habitsOpen && html`<${HabitsSheet} title=${`Habitudes ${E.deNom(who)}`} lead=${`${cap(who)} les coche d'un toucher, chaque jour, sur son accueil. Deux ou trois suffisent pour commencer.`} saveLabel="Valider"
      value=${habits} mine=${E.habitsUsed(w)} mineTitle="Celles que tu donnes déjà" onSave=${(/** @type {string[]} */ list) => { set({ habits: list }); setHabitsOpen(false); }} onClose=${() => setHabitsOpen(false)} />`}
  </div>`;
}

/**
 * Aperçu de ce que l'élève va recevoir, aux couleurs du coach (écran large, mis à jour pendant la saisie).
 * @param {{ coach: Coach|null, first: string, f: InviteForm, tplName: string, word: string }} p
 */
function InvitePreview({ coach, first, f, tplName, word }) {
  const coachName = coach ? `${coach.firstName} ${coach.lastName}`.trim() : "Ton coach";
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
        <span class="cc-inv-tag">${FORMAT_LABEL[f.format]}</span>
      </div>
      <span class="btn inverse block mt16">Rejoindre ${coach ? coach.firstName : ""}</span>
    </div>
  </div>`;
}
