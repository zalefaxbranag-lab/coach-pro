// @ts-check
/* « Ma façon de coacher » : les règles que l'app applique seule, pour chaque élève, à la place du coach. Chaque réglage
   est expliqué en une phrase concrète qui change avec la valeur choisie ; chaque changement s'annule depuis le toast. */
import { html, useState, useEffect } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import * as E from "../../engine/index.js";
import { clean } from "../../lib/format.js";
import { haptic } from "../../lib/haptics.js";
import { Segmented, Stepper, Input, Chip, Chips } from "../../ui/components.js";
import { useToast } from "../../ui/screen.js";
import { nb } from "./activity-data.js";

/** @typedef {import("../../lib/types.js").CoachRules} CoachRules */
/** @typedef {import("../../lib/types.js").World} World */

/** « l'élève », « le client », « l'athlète ». @param {string} word */
export const theWord = word => (/^[aeiouyéèêàâh]/i.test(word) ? `l'${word}` : `le ${word}`);

/**
 * Phrases d'explication (exportées pour les tests de vocabulaire).
 * @param {CoachRules} r @param {string} word
 */
export function ruleTexts(r, word) {
  const the = theWord(word);
  /** @type {Record<'missed'|'progression'|'auto'|'deload'|'pain'|'assistant', string>} */
  const t = {
    missed: {
      decaler: "La séance ratée passe au prochain jour d'entraînement et tout le programme suit (en Essentiel, jamais plus d'une séance de retard).",
      sauter: "La séance ratée est laissée de côté : on enchaîne avec la suivante, le programme garde son rythme.",
      rattraper_weekend: "La séance ratée est proposée en rattrapage facultatif le week-end, sur un jour de repos ; sinon, on enchaîne.",
    }[r.missed],
    progression: {
      double: "Quand toutes les séries touchent le haut de la fourchette, la charge monte d'un cran (2,5 kg en bas du corps, 1 à 2 kg en haut) ; sinon, une répétition de plus.",
      lineaire: "Chaque séance réussie fait monter la charge d'un cran ; deux séances ratées d'affilée la font redescendre.",
      ressenti: "Séries notées « facile » : la charge monte d'un cran ; notées « dur » : elle reste la même.",
    }[r.progression],
    auto: r.autoProgression
      ? "Quand ta règle est remplie, la charge monte d'elle-même à la séance suivante ; tu le retrouves dans « Ce que l'app a géré »."
      : "Chaque hausse t'est proposée dans « À traiter » ; la charge ne bouge pas sans ton accord.",
    deload: r.deload.mode === "toutes"
      ? `Toutes les ${r.deload.every} semaines, l'app propose une semaine plus légère (une série de moins, charges −10 %) ; tu la valides.`
      : r.deload.mode === "signaux"
        ? `Proposée quand deux signaux se cumulent (forme en baisse, séances très dures, douleurs), ou un seul après ${r.deload.every} semaines ; pas en Essentiel.`
        : "Aucune semaine allégée proposée : tu la programmes toi-même si besoin.",
    pain: `À partir de ${r.painThreshold}/10, la séance passe en prudente et l'exercice qui sollicite la zone est remplacé par ton alternative (sinon retiré). Tu reçois une carte Sécurité.`,
    assistant: r.assistant === "saisies"
      ? `L'assistant aide ${the} à noter séance, forme et repas ; toute question t'est transmise directement.`
      : `L'assistant répond aussi aux questions pratiques dans le cadre de ton plan (exercice, horaire, matériel) ; le reste t'est transmis.`,
  };
  for (const k of /** @type {(keyof typeof t)[]} */ (Object.keys(t))) t[k] = nb(t[k] || "");
  return t;
}

/** Délais de réponse courants, proposés d'un geste. */
export const REPLY_PRESETS = ["dans la journée", "sous 24 h en semaine", "sous 48 h"];

/**
 * Effet du délai de réponse annoncé (contrat K5), en une phrase.
 * @param {string} delay texte du coach (« sous 24 h en semaine »), ou « » @param {number|null} hours délai lu en heures
 * @param {string} word
 */
export function replyText(delay, hours, word) {
  const the = theWord(word);
  const d = clean(delay, 60);
  if (!d) return nb(`Rien n'est annoncé : ${the} ne sait pas quand attendre ta réponse.`);
  const shown = d[0].toLowerCase() + d.slice(1);
  return nb(`Dans votre fil, sous ton nom, ${the} lit « Répond ${shown} ». ${hours ? "Chaque question en attente te montre le temps qui reste." : "Chaque question en attente te rappelle ta promesse."}`);
}

/** @param {{ world: World }} props */
export function RulesCard({ world }) {
  const toast = useToast();
  const r = E.rulesOf(world);
  const word = world.coach?.word || "élève";
  const t = ruleTexts(r, word);
  /** @param {Partial<CoachRules>} patch @param {string} msg */
  const change = (patch, msg) => {
    const now = Date.now();
    const token = store.update(`Règle : ${msg}`, w => E.setCoachRules(w, { rules: patch }, now));
    if (!token) return;
    toast(nb(msg), { tone: "ok", undo: () => store.revert(token) });
  };
  const missedLbl = { decaler: "décaler", sauter: "sauter", rattraper_weekend: "rattraper le week-end" };
  const progLbl = { double: "double", lineaire: "linéaire", ressenti: "au ressenti" };
  return html`<div class="card cc-rules">
    <${Rule} title="Séance manquée" text=${t.missed}>
      <${Segmented} label="Séance manquée" value=${r.missed}
        options=${[{ value: "decaler", label: "Décaler" }, { value: "sauter", label: "Sauter" }, { value: "rattraper_weekend", label: "Rattraper" }]}
        onChange=${(/** @type {CoachRules['missed']} */ v) => change({ missed: v }, `Séance manquée : ${missedLbl[v]}.`)} />
    <//>
    <${Rule} title="Progression des charges" text=${t.progression}>
      <${Segmented} label="Progression des charges" value=${r.progression}
        options=${[{ value: "double", label: "Double" }, { value: "lineaire", label: "Linéaire" }, { value: "ressenti", label: "Au ressenti" }]}
        onChange=${(/** @type {CoachRules['progression']} */ v) => change({ progression: v }, `Progression : ${progLbl[v]}.`)} />
    <//>
    <${Rule} title="Montée des charges" text=${t.auto}>
      <${Segmented} label="Montée des charges" value=${r.autoProgression}
        options=${[{ value: true, label: "Automatique" }, { value: false, label: "Avec mon accord" }]}
        onChange=${(/** @type {boolean} */ v) => change({ autoProgression: v }, v ? "Les hausses de charge s'appliquent seules." : "Les hausses de charge te seront proposées.")} />
    <//>
    <${Rule} title="Semaine allégée" text=${t.deload}>
      <${Segmented} label="Semaine allégée" value=${r.deload.mode}
        options=${[{ value: "toutes", label: "Régulière" }, { value: "signaux", label: "Sur signaux" }, { value: "jamais", label: "Jamais" }]}
        onChange=${(/** @type {CoachRules['deload']['mode']} */ v) => change({ deload: { mode: v, every: r.deload.every } },
          v === "toutes" ? `Semaine allégée toutes les ${r.deload.every} semaines.` : v === "signaux" ? "Semaine allégée sur signaux." : "Pas de semaine allégée.")} />
      ${r.deload.mode !== "jamais" && html`<div class="cc-rule-sub">
        <span class="small" aria-hidden="true">${r.deload.mode === "toutes" ? "Une semaine allégée toutes les" : "Un seul signal suffit après"}</span>
        <div class="cc-rule-step">
          <${Stepper} label=${r.deload.mode === "toutes" ? "Semaine allégée : toutes les combien de semaines" : "Nombre de semaines après lequel un seul signal suffit"}
            value=${r.deload.every} min=${2} max=${16} step=${1} decimals=${0} unit="semaines"
            onChange=${(/** @type {number|null} */ v) => { if (v != null && Math.round(v) !== r.deload.every) change({ deload: { mode: r.deload.mode, every: Math.round(v) } }, `Semaine allégée : ${Math.round(v)} semaines.`); }} />
        </div>
      </div>`}
    <//>
    <${Rule} title="Seuil de douleur" text=${t.pain}>
      <div class="cc-rule-step">
        <${Stepper} label="Seuil de douleur, sur 10" value=${r.painThreshold} min=${1} max=${10} step=${1} decimals=${0} unit="/10"
          onChange=${(/** @type {number|null} */ v) => { if (v != null && Math.round(v) !== r.painThreshold) change({ painThreshold: Math.round(v) }, `Seuil de douleur : ${Math.round(v)}/10.`); }} />
      </div>
    <//>
    <${Rule} title=${`Assistant de ${theWord(word)}`} text=${t.assistant}>
      <${Segmented} label=${`Assistant de ${theWord(word)}`} value=${r.assistant}
        options=${[{ value: "saisies", label: "Saisies seulement" }, { value: "saisies_questions", label: "Saisies et questions" }]}
        onChange=${(/** @type {CoachRules['assistant']} */ v) => change({ assistant: v }, v === "saisies" ? "L'assistant s'en tient aux saisies." : "L'assistant répond aussi aux questions pratiques.")} />
    <//>
    <${ReplyRule} world=${world} word=${word} />
  </div>`;
}

/** Délai de réponse annoncé (contrat K5) : texte libre, 60 caractères au plus ; vide, il est retiré. @param {{ world: World, word: string }} p */
function ReplyRule({ world, word }) {
  const toast = useToast();
  const coach = world.coach;
  const current = coach && typeof coach.replyDelay === "string" ? coach.replyDelay : "";
  const [draft, setDraft] = useState(current);
  useEffect(() => { setDraft(current); }, [current]);
  /** @param {string} raw */
  const save = raw => {
    const v = clean(raw, 60);
    if (v === current) { setDraft(current); return; }
    const now = Date.now();
    const token = store.update(v ? "Délai de réponse" : "Délai de réponse retiré", w => E.setCoach(w, { replyDelay: v || null }, now));
    if (!token) { setDraft(current); return; }
    haptic("success");
    toast(nb(v ? `Tu annonces : je réponds ${v}.` : "Plus aucun délai annoncé."), { tone: "ok", undo: () => store.revert(token) });
  };
  return html`<${Rule} title="Délai de réponse" text=${replyText(current, E.replyHoursOf(coach), word)}>
    <div class="cc-reply">
      <span class="cc-reply-pre" aria-hidden="true">Je réponds</span>
      <${Input} value=${draft} onInput=${setDraft} onEnter=${() => save(draft)} onBlur=${() => save(draft)} maxLength=${60}
        placeholder="sous 24 h en semaine" label="Je réponds : délai annoncé dans votre fil" enterKeyHint="done" />
    </div>
    <${Chips} label="Délais courants">
      ${REPLY_PRESETS.map(p => html`<${Chip} key=${p} pressed=${clean(current, 60) === p} onClick=${() => { setDraft(p); save(p); }}>${p}<//>`)}
    <//>
  <//>`;
}

/** Un réglage : titre, contrôle, phrase d'effet (annoncée quand elle change). @param {{ title: string, text: string, children?: any }} p */
function Rule({ title, text, children }) {
  return html`<div class="cc-rule">
    <div class="strong">${title}</div>
    ${children}
    <p class="small cc-rule-text" aria-live="polite">${text}</p>
  </div>`;
}
