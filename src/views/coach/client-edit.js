// @ts-check
/* Fiche élève : « Modifier la fiche » (C17). Une feuille courte, enregistrée d'un geste et annulable : prénom, nom, format
   (à distance, présentiel, hybride et ses jours), téléphone, suivi dans l'app, objectif, et de quoi calculer ses calories (taille,
   année de naissance, sexe). Sous chaque choix, ce qu'il change, en mots simples ; en bas, ce que l'enregistrement fera vraiment (programme, cible, fil, lien d'invitation), d'après le moteur :
   la commande est jouée à blanc sur le monde du moment, la feuille ne promet donc rien d'autre. */
import { html, useMemo, useState } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { cap, clean, joinFr, kg as fmtKg, num } from "../../lib/format.js";
import { tonMot } from "../../lib/elision.js";
import { cleanPhone, phoneOf, phoneOk, showPhone } from "../../lib/phone.js";
import { scrollInto } from "../../lib/scroll.js";
import { PHONE_ERROR, PhoneField } from "../shared/phone-field.js";
import { BodyFields, bodyErrors, bodyForm, bodyMissing, bodyPatch } from "../shared/body-fields.js";
import { readHeight } from "../../domain/body.js";
import { dayName } from "../../lib/dates.js";
import * as E from "../../engine/index.js";
import { GOALS } from "../../domain/program.js";
import { Button, Field, Input, Segmented, Select, Stepper } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { Icon } from "../../ui/icons.js";
import { useConfirm, useToast } from "../../ui/screen.js";
import { storedWelcome, welcomeFor, withWelcome } from "../shared/invite-link.js";
import { isLinked } from "../../lib/link.js";
import { LEVEL_INFO } from "./invite-data.js";
import { deNom } from "./queue-logic.js";
import { countRule, invitedHere } from "./money-words.js";
import { willRead } from "./away.js";
import { TAP_GUARD_MS } from "./client-status.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").GoalType} GoalType */
/** @typedef {'distance'|'presentiel'|'hybride'} Format */
/** Ce que la feuille montre. @typedef {{ first: string, last: string, phone: string, format: Format, days: number[], level: Client["level"], type: GoalType, phrase: string, kg: number|null, cm: string, year: string, sex: Client["sex"] }} FicheForm */

/** Ce que devient une séance pas faite sans le coach, selon sa règle. @type {Record<string, string>} */
const MISSED = { decaler: "est décalée", sauter: "est sautée", rattraper_weekend: "peut se rattraper le week-end" };
const FORMATS = /** @type {{ value: Format, label: string, sub: (f: string, missed: string) => string }[]} */ ([
  { value: "distance", label: "À distance", sub: (f, missed) => `${f} s'entraîne sans toi et note ses séances. Une séance manquée ${MISSED[missed] || MISSED.decaler} (ta règle).` },
  { value: "presentiel", label: "Présentiel", sub: () => "Toutes ses séances se font avec toi, et c'est toi qui les notes. Une séance pas notée attend ta réponse : rien n'est décalé tout seul." },
  { value: "hybride", label: "Hybride", sub: f => `Certains jours avec toi, les autres sans toi. Choisis les jours où ${f} s'entraîne avec toi.` },
]);
/** Objectifs où un poids visé a un sens. */
const WEIGHT_GOALS = new Set(["perte_de_poids", "prise_de_muscle"]);
const DAY_SHORT = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
/** @param {string} type */
const goalLabelOf = type => (GOALS.find(g => g.id === type) || { label: "" }).label;

/** La fiche telle qu'elle est. Prénom provisoire (« Nouvel élève ») : champ vide, à remplir. @param {Client} c @returns {FicheForm} */
export const ficheForm = c => ({
  first: c.provisionalName ? "" : c.firstName || "", last: c.lastName || "", phone: showPhone(phoneOf(c)), format: c.format || "distance",
  days: Array.isArray(c.coachDays) ? c.coachDays : [], level: c.level || "essentiel",
  type: (c.goal && c.goal.type) || "remise_en_forme", phrase: (c.goal && c.goal.label) || "", kg: c.goal && typeof c.goal.targetKg === "number" ? c.goal.targetKg : null, ...bodyForm(c),
});

/** Le poids visé écrit, ou null (champ vide). @param {FicheForm} f */
const goalKg = f => (typeof f.kg === "number" && Number.isFinite(f.kg) ? f.kg : null);

/**
 * Premier « + » (ou « − ») sur un poids visé vide : le dernier poids que l'élève partage, même s'il n'y a pas de pesée
 * aujourd'hui, jamais sous le plus petit poids visé permis ; 70 kg sinon (rien ne se devine d'un poids pas partagé).
 * @param {World} w @param {Client} c @param {number} now
 */
export function startKg(w, c, now) {
  const last = E.lastWeighIn(E.coachDaysOf(w, c.id), E.todayOf(c, now));
  return last ? Math.max(Math.round(last.kg), E.minTargetKg(c)) : 70;
}

/** Ce qui change vraiment, prêt pour `E.updateClient` ; null : rien à enregistrer. @param {Client} c @param {FicheForm} f @param {string} [today] */
export function fichePatch(c, f, today = "") {
  const was = ficheForm(c), kg = goalKg(f), first = clean(f.first, 40), last = clean(f.last, 60), phone = cleanPhone(f.phone), phrase = clean(f.phrase, 120) || goalLabelOf(f.type);
  /** @type {any} */
  const p = {};
  if (first && (first !== c.firstName || c.provisionalName)) p.firstName = first;
  if (last !== was.last) p.lastName = last;
  if (phone !== phoneOf(c)) p.phone = phone;
  if (f.format !== was.format) p.format = f.format;
  if (f.format === "hybride" && f.days.join() !== was.days.join()) p.coachDays = f.days.length ? f.days : null;
  if (f.level !== was.level) p.level = f.level;
  if (f.type !== was.type || phrase !== was.phrase || kg !== was.kg) p.goal = { type: f.type, label: phrase, targetKg: kg };
  Object.assign(p, bodyPatch(c, f, today));
  return Object.keys(p).length ? p : null;
}

/** Ce qui empêche d'enregistrer, champ par champ (vide : rien). @param {Client} c @param {FicheForm} f @param {string} [today] */
export function ficheErrors(c, f, today = "") {
  // Le plus petit poids visé suit la taille écrite juste à côté, pas celle d'avant.
  const min = E.minTargetKg({ ...c, heightCm: f.cm.trim() ? readHeight(f.cm) || c.heightCm : undefined }), kg = goalKg(f), low = kg !== null && kg < min && kg !== (c.goal && c.goal.targetKg);
  return {
    first: clean(f.first, 40) || c.provisionalName ? "" : "Écris son prénom.",
    phone: phoneOk(f.phone) ? "" : PHONE_ERROR,
    days: f.format === "hybride" && !f.days.length && c.format !== "hybride" ? "Choisis au moins un jour avec toi." : "",
    // Poids pas partagé : le repère, qui vient de sa taille, ne se dit pas.
    kg: !low ? "" : c.consent && c.consent.corps === false ? "Ce poids visé est trop bas : choisis plus haut, ou laisse vide."
      : `${fmtKg(min)} au moins : plus bas, l'app n'affiche pas de poids visé. Tu peux laisser vide.`,
    ...bodyErrors(f, today),
  };
}

/** Le mot de bienvenue d'une invitation pas encore ouverte, au nouveau prénom. @param {World} w @param {Client} was @param {string} first */
function renameWelcome(w, was, first) {
  const text = storedWelcome(was);
  if (!text || (was.invite && Number.isFinite(was.invite.joinedAt))) return w;
  const next = welcomeFor(text, was.provisionalName ? "" : was.firstName, first);
  return withWelcome(w, was.id, next !== text || was.provisionalName ? next : E.renameIn(text, was.firstName, first));
}

/** Enregistre la fiche : le changement, le mot du fil et le mot de bienvenue, d'un seul geste. @param {World} w @param {Client} c @param {any} patch @param {number} now */
export function saveFiche(w, c, patch, now) {
  const n = E.updateClient(w, { clientId: c.id, patch, tell: true }, now);
  return n !== w && patch.firstName ? renameWelcome(n, c, patch.firstName) : n;
}

/**
 * Ce qui se compte tout seul avec cette fiche, si la formule compte les séances : la phrase de la carte « Formule et tarif »
 * (`countRule`), qui dit aussi, pour un élève invité, qu'une séance faite sur son téléphone n'arrive pas ici.
 * @param {World} w @param {Client} c élève avant le changement @param {Client} f sa fiche @param {string} who
 */
const moneyRule = (w, c, f, who) => {
  const b = c.billing;
  return b && (b.formula === "forfait" || b.price > 0) ? countRule(b.formula, f.format || "distance", { who, days: f.coachDays, demo: invitedHere(w, c) ? "fiche" : false }) : "";
};

/**
 * Ce que l'enregistrement fera, en phrases courtes, d'après la commande jouée à blanc.
 * @param {World} w @param {Client} c @param {any} patch @param {number} now @param {boolean} waiting invitation pas encore ouverte
 * @returns {{ icon: string, text: string }[]}
 */
export function ficheEffects(w, c, patch, now, waiting) {
  if (!patch) return [];
  const n = saveFiche(w, c, patch, now), next = E.clientOf(n, c.id);
  if (n === w || !next) return [];
  const first = patch.firstName || (!c.provisionalName && c.firstName) || tonMot(w);
  /** @type {{ icon: string, text: string }[]} */
  const out = [];
  if (patch.firstName && !c.provisionalName) out.push({ icon: "user", text: "Son prénom change partout où l'app l'écrit. Les messages déjà envoyés restent tels quels." });
  if (patch.format || patch.coachDays !== undefined) {
    const days = next.format === "hybride" && next.coachDays ? next.coachDays.map(d => `du ${dayName(d)}`) : [];
    const who = next.format === "presentiel" ? "ses séances se font avec toi" : next.format !== "hybride" ? `${first} s'entraîne sans toi` : days.length ? `ses séances ${joinFr(days)} se font avec toi` : "plus aucun jour fixe avec toi";
    if (!waiting) out.push({ icon: "calendar", text: `Dès aujourd'hui, ${who}. Les semaines passées ne changent pas.` });
    // Avec le coach ce matin, sans lui dès maintenant : la séance du jour ne serait plus demandée demain (V5C-01, comme la pause, RC-08).
    if (!waiting && E.todayUnnoted(w, c, now) && !E.todayUnnoted(n, next, now)) out.push({ icon: "clock", text: "Sa séance d'aujourd'hui avec toi n'est pas notée : si elle a eu lieu, note-la d'abord. Ensuite, elle ne te sera plus proposée." });
    const money = moneyRule(w, c, next, first);
    if (money && money !== moneyRule(w, c, c, first)) out.push({ icon: "wallet", text: `Son tarif reste le même. ${money}` });
    const program = E.programFor(w, c.id), sc = program ? E.scheduleOf(program) : null;
    const none = sc && sc.mode === "fixe" && next.format === "hybride" ? (next.coachDays || []).filter(d => !(sc.days || []).includes(d)) : [];
    if (none.length) out.push({ icon: "info", text: `Pas de séance ${joinFr(none.map(d => `le ${dayName(d)}`))} dans son programme : pense à changer ses jours, dans « Programme ».` });
  }
  const body = patch.heightCm !== undefined || patch.birthYear !== undefined || patch.sex !== undefined;
  if (patch.format || patch.level || patch.goal || body) {
    // Ce que le coach voit : arrondi si l'élève ne partage pas son poids.
    const nut = (/** @type {World} */ x) => E.coachNutrition(x, c.id, now), kcal = (/** @type {World} */ x) => { const d = nut(x); return d && d.target ? d.target.kcal : null; };
    const a = kcal(w), b = kcal(n), fixed = E.coachTargetsOf(E.coachClient(c)), after = nut(n);
    const same = a && fixed && a === b ? `, ses charges et sa cible de ${num(a, 0)} kcal` : " et ses charges";
    if (patch.format || patch.level || patch.goal) out.push({ icon: "circle-check", text: `Son programme${same} ne bougent pas.` });
    const about = after && after.target && after.target.about ? "environ " : "";
    if (a && b && a !== b) out.push({ icon: "utensils", text: `Sa cible du jour, calculée ${patch.goal ? "d'après l'objectif" : "avec sa fiche"}, passe de ${about}${num(a, 0)} à ${num(b, 0)} kcal.` });
    else if (body && !a && b) out.push({ icon: "utensils", text: `Sa cible du jour est maintenant calculée : ${about}${num(b, 0)} kcal.` });
    else if (body && !b) {
      // Rien à calculer encore : ce qui manque, ou pourquoi l'app ne vise rien (mineur, grossesse…).
      const mode = E.nutritionModeOf(next), left = after ? bodyMissing(after.missing) : "";
      out.push({ icon: "utensils", text: mode !== "calories" && mode !== "macros" ? "Gardé sur sa fiche : ça servira si tu passes son suivi en calories, dans « Nutrition »."
        : after && after.coachNote ? after.coachNote : left ? `Pour calculer sa cible, il manque encore ${left}${after && after.missing.includes("poids") ? " et une pesée récente" : ""}.` : "Pour calculer sa cible, il manque encore une pesée récente." });
    }
    const kept = new Set(n.decisions.map(d => d.id)), gone = w.decisions.find(d => d.clientId === c.id && !kept.has(d.id));
    if (gone) out.push({ icon: "circle-x", text: `La proposition « ${E.decisionTitle(gone)} », calculée sur l'ancien objectif, est retirée.` });
  }
  if (waiting) { if (!isLinked(w.ns) && (patch.firstName || patch.level || patch.goal)) out.push({ icon: "share-2", text: "Le lien déjà envoyé garde l'ancienne version : renvoie-le après avoir enregistré." }); }
  else if (n.messages.length > w.messages.length) out.push({ icon: "message-circle", text: willRead(w, c, `${cap(first)} lira ce changement dans vos messages.`, first) });
  return out;
}

/**
 * La feuille. `waiting` : invitation pas encore ouverte (le lien déjà envoyé est à renvoyer).
 * @param {{ w: World, client: Client, now: number, waiting: boolean, onClose: () => void }} props
 */
export function EditSheet({ w: live, client: c0, now, waiting, onClose }) {
  const toast = useToast(), confirm = useConfirm();
  // Enregistrée, la feuille garde ce qu'elle montrait le temps d'absorber un second toucher (comme la pause).
  const [kept, setKept] = useState(/** @type {{ w: World, c: Client }|null} */ (null));
  const w = kept ? kept.w : live, client = kept ? kept.c : c0, closing = !!kept;
  const [f, setF] = useState(() => ficheForm(client));
  const [typed, setTyped] = useState(false);
  // « Enregistrer » touché avec une faute : elle s'affiche (jamais un bouton gris sans raison), et la feuille y va.
  const [tried, setTried] = useState(false);
  const set = (/** @type {Partial<FicheForm>} */ p) => { if (!closing) setF(x => ({ ...x, ...p })); };
  const first = clean(f.first, 40) || (!client.provisionalName && client.firstName) || tonMot(w), start = ficheForm(client);
  const today = E.todayOf(client, now), patch = fichePatch(client, f, today), err = ficheErrors(client, f, today), bad = Object.values(err).some(Boolean);
  const key = JSON.stringify(patch);
  const effects = useMemo(() => (bad ? [] : ficheEffects(w, client, patch, now, waiting)), [w, key, bad]);
  const level = LEVEL_INFO.find(l => l.value === f.level), format = FORMATS.find(x => x.value === f.format);
  /** @param {GoalType} type */
  const setType = type => {
    // Phrase laissée telle quelle : elle suit l'objectif. Écrite par le coach : elle reste, il la change s'il veut.
    const mine = clean(f.phrase, 120);
    set({ type, phrase: !mine || mine === goalLabelOf(f.type) ? goalLabelOf(type) : f.phrase, ...(type !== start.type && f.kg === start.kg ? { kg: null } : type === start.type && f.kg === null ? { kg: start.kg } : {}) });
  };
  const near = useMemo(() => startKg(w, client, now), [client.id]);
  const stale = f.type !== start.type && clean(f.phrase, 120) === start.phrase && start.phrase !== goalLabelOf(start.type);
  const leave = async () => {
    if (closing) return;
    if (patch && !(await confirm({ title: "Fermer sans enregistrer ?", text: "Ce que tu viens de changer sur la fiche sera perdu.", confirmLabel: "Fermer", cancelLabel: "Continuer" }))) return;
    onClose();
  };
  const save = () => {
    if (closing) return;
    if (bad) {
      haptic("warn");
      setTried(true);
      setTimeout(() => { scrollInto(document.querySelector(".ca-edit .error"), "center"); }, 50);
      return;
    }
    if (!patch) return;
    const t = Date.now(), resend = waiting && !isLinked(w.ns) && !!(patch.firstName || patch.level || patch.goal);
    const token = store.update(`Fiche ${deNom(first)} modifiée`, x => { const c = E.clientOf(x, client.id); return c ? saveFiche(x, c, patch, t) : x; });
    if (!token) { toast("Rien n'a changé.", { tone: "danger" }); return; }
    haptic("success");
    setKept({ w: live, c: c0 });
    setTimeout(() => {
      onClose();
      toast(`Fiche ${deNom(first)} enregistrée.${resend ? " Renvoie-lui le lien : l'ancien garde l'ancienne version." : ""}`, { tone: "ok", undo: () => store.revert(token) });
    }, TAP_GUARD_MS);
  };
  const daysOn = f.days;
  return html`<${Sheet} open=${true} onClose=${leave} title="Modifier la fiche"
      footer=${html`<${Button} kind="secondary" disabled=${closing} onClick=${onClose}>Annuler<//><${Button} kind="primary" icon="check" disabled=${closing || (!patch && !bad)} onClick=${save}>Enregistrer<//>`}>
    <div class="stack ca-scope ca-edit" style="--gap:18px">
      <div class="ca-edit-names">
        <${Field} label="Prénom" error=${(typed || tried) && err.first ? err.first : null} hint=${client.provisionalName ? `Pour l'instant : « ${client.firstName} ».` : null}>
          <${Input} value=${f.first} onInput=${(/** @type {string} */ v) => set({ first: v })} onBlur=${() => setTyped(true)} maxLength=${40} label="Prénom" autoComplete="off" />
        <//>
        <${Field} label="Nom"><${Input} value=${f.last} onInput=${(/** @type {string} */ v) => set({ last: v })} maxLength=${60} label="Nom" autoComplete="off" /><//>
      </div>
      <${PhoneField} value=${f.phone} strict=${tried} onInput=${(/** @type {string} */ v) => set({ phone: v })} hint="Pour l'appeler ou lui écrire d'un geste. Il reste sur cet appareil." />
      <div class="field"><span class="label">Format</span>
        <${Segmented} label="Format" value=${f.format} options=${FORMATS.map(x => ({ value: x.value, label: x.label }))} onChange=${(/** @type {Format} */ v) => set({ format: v })} />
        ${f.format === "hybride" && html`<div class="ca-days" role="group" aria-label="Jours avec toi">
          ${DAY_SHORT.map((l, i) => html`<button type="button" key=${l} class="ca-day" aria-pressed=${String(daysOn.includes(i + 1))} aria-label=${dayName(i + 1)}
            onClick=${() => { haptic("tick"); set({ days: daysOn.includes(i + 1) ? daysOn.filter(d => d !== i + 1) : [...daysOn, i + 1].sort((a, b) => a - b) }); }}>${l}</button>`)}
        </div>`}
        ${err.days ? html`<span class="error" role="alert">${err.days}</span>` : html`<span class="hint">${format && format.sub(cap(first), E.rulesOf(w, client.id).missed)}</span>`}
      </div>
      <div class="field"><span class="label">Suivi dans l'app</span>
        <${Segmented} label="Suivi dans l'app" value=${f.level} options=${LEVEL_INFO.map(l => ({ value: l.value, label: l.label }))} onChange=${(/** @type {Client["level"]} */ v) => set({ level: v })} />
        <span class="hint">${level && level.sub}</span>
      </div>
      <div class="stack" style="--gap:12px">
        <${Field} label="Objectif"><${Select} label="Objectif" value=${f.type} options=${GOALS.map(g => ({ value: g.id, label: g.label }))} onChange=${setType} /><//>
        <${Field} label="Avec ses mots" hint=${stale ? `Cette phrase parle encore de l'ancien objectif${E.studentAway(w, client) ? "." : ` : ${first} la lit dans son app.`}` : E.studentAway(w, client) ? null : `${cap(first)} lit cette phrase dans son app.`}>
          <${Input} value=${f.phrase} onInput=${(/** @type {string} */ v) => set({ phrase: v })} placeholder=${goalLabelOf(f.type)} maxLength=${120} label="Objectif, avec ses mots" />
        <//>
        ${(WEIGHT_GOALS.has(f.type) || f.kg !== null) && html`<${Field} label="Poids visé (facultatif)" error=${err.kg || null} hint=${E.studentAway(w, client) && !waiting ? "Gardé sur sa fiche, ici : en démo, il n'arrive pas dans son app." : f.level === "essentiel" ? "Une ligne sur sa courbe de poids. Son app lui propose alors de se peser." : "Une ligne sur sa courbe de poids."}>
          <${Stepper} value=${f.kg} allowEmpty step=${0.5} min=${0} max=${300} decimals=${1} unit="kg" label="Poids visé en kilos" onChange=${(/** @type {number|null} */ v) => set({ kg: v !== null && f.kg === null && v <= 0.5 ? near : v || null })} />
        <//>`}
      </div>
      <div class="stack" style="--gap:10px">
        <div class="stack" style="--gap:2px"><span class="ca-h4">Pour calculer ses calories</span><span class="small sub">Facultatif. ${E.studentAway(w, client) ? "Ces données restent sur cet appareil." : `${cap(first)} lit dans vos messages ce que tu notes ici, et peut te corriger.`}</span></div>
        <${BodyFields} f=${f} set=${set} today=${today} tried=${tried} />
      </div>
      ${effects.length > 0 && html`<ul class="ca-edit-fx" aria-label="Ce que l'enregistrement change" aria-live="polite">
        ${effects.map(x => html`<li key=${x.text} class="small"><${Icon} name=${x.icon} class="ca-inline" /><span>${x.text}</span></li>`)}
      </ul>`}
    </div>
  <//>`;
}
