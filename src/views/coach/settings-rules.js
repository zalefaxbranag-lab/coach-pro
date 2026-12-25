// @ts-check
/* Moi › Ma façon de coacher : les règles que l'app applique seule, pour chaque élève, à la place du coach. Les quatre qui
   comptent tous les jours d'abord ; les autres sous « Plus de réglages ». Sous chaque réglage, une phrase courte qui change
   avec la valeur choisie ; le « ? » donne le détail exact. Chaque changement s'annule depuis le toast. */
import { html, useState, useEffect } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import * as E from "../../engine/index.js";
import { cap, clean } from "../../lib/format.js";
import { haptic } from "../../lib/haptics.js";
import { Collapsible, IconButton, Segmented, Stepper, Chip, Chips } from "../../ui/components.js";
import { useToast } from "../../ui/screen.js";
import { useReveal } from "../../ui/reveal.js";
import { leMot, duMot, auMot } from "../../lib/elision.js";
import { nb } from "./activity-data.js";
import { readBy } from "./client-rules.js";

/** @typedef {import("../../lib/types.js").CoachRules} CoachRules */
/** @typedef {import("../../lib/types.js").World} World */

/** « l'élève », « le client », « l'athlète ». */
export { leMot as theWord };

/**
 * Le détail exact de chaque règle, derrière son « ? » (exporté pour les tests de vocabulaire).
 * @param {CoachRules} r @param {string} word
 */
export function ruleTexts(r, word) {
  const the = leMot(word);
  /** @type {Record<'missed'|'progression'|'auto'|'deload'|'reprise'|'short'|'pain'|'assistant', string>} */
  const t = {
    missed: {
      decaler: "La séance manquée passe au prochain jour d'entraînement et tout le programme suit (en Essentiel, jamais plus d'une séance de retard).",
      sauter: "La séance manquée est laissée de côté : on enchaîne avec la suivante, le programme garde son rythme.",
      rattraper_weekend: "La séance manquée est proposée en rattrapage facultatif le week-end, sur un jour de repos ; sinon, on enchaîne.",
    }[r.missed],
    progression: {
      double: "Double progression : quand toutes les séries touchent le haut de la fourchette, la charge monte d'un cran (1 à 2,5 kg selon l'exercice) ; sinon, une répétition de plus.",
      lineaire: "Progression linéaire : chaque séance réussie fait monter la charge d'un cran ; deux échecs d'affilée la font redescendre.",
      ressenti: "Séries notées « facile » : la charge monte d'un cran ; notées « dur » : elle reste la même.",
    }[r.progression],
    auto: r.autoProgression
      ? "Quand ta règle est remplie, la charge monte d'elle-même à la séance suivante ; tu le retrouves dans « Ce que l'app a géré »."
      : "Chaque hausse t'est proposée dans « Aujourd'hui » ; la charge ne bouge pas sans ton accord.",
    deload: r.deload.mode === "toutes"
      ? `Toutes les ${r.deload.every} semaines, l'app propose une semaine plus légère (une série de moins, charges −10 %) ; tu la valides.`
      : r.deload.mode === "signaux"
        ? `Proposée quand deux signaux se cumulent (forme en baisse, séances très dures, douleurs), ou un seul après ${r.deload.every} semaines ; pas en Essentiel.`
        : "Aucune semaine allégée proposée : tu la programmes toi-même si besoin.",
    reprise: r.reprise === "meme"
      ? "Après deux semaines ou plus sans séance, la première séance reprend les charges d'avant, sans les monter."
      : "Après deux semaines ou plus sans séance, la première semaine est allégée : une série de moins, charges −10 % (−20 % après quatre semaines, −30 % après huit). Elles remontent ensuite de séance en séance. Une charge que tu choisis passe toujours telle quelle.",
    short: r.short
      ? `Peu de temps ? ${cap(the)} peut faire sa séance du jour en 20 min au plus : l'échauffement, puis les trois premiers exercices en deux séries, ou le circuit au chrono qui l'ouvre. Elle compte, et tu la vois « en version courte ». Une charge ne monte que si toutes les séries prévues sont faites.`
      : `Pas de version courte : ${the} fait la séance entière, ou l'arrête en route. Seule la reprise après une pause reste plus courte, en Essentiel.`,
    pain: `À partir de ${r.painThreshold}/10, la séance passe en mode prudent : l'exercice qui sollicite la zone est remplacé par celui que tu as prévu, sinon par un plus doux que l'app choisit ; si rien ne convient, il est retiré. Tu reçois une carte Sécurité. Un seuil changé ne vaut que pour la suite.`,
    assistant: r.assistant === "saisies"
      ? `L'assistant aide ${the} à noter séance, forme et repas ; les questions te sont posées à toi, par message.`
      : r.assistant === "aide" ? `L'assistant de l'app répond aux questions simples (un mot, un geste, un bouton) avec des réponses déjà écrites, sans IA ; le reste, ${the} peut te l'envoyer d'un geste.`
      : `L'assistant porte ton prénom et répond aussi, avec l'IA, aux questions pratiques sur ton plan (exercice, horaire, matériel) ; le reste, ${the} peut te l'envoyer d'un geste.`,
  };
  for (const k of /** @type {(keyof typeof t)[]} */ (Object.keys(t))) t[k] = nb(t[k] || "");
  return t;
}

/**
 * La phrase sous chaque réglage : douze mots au plus (docs/SIMPLE.md). Le reste est dans `ruleTexts`.
 * @param {CoachRules} r @param {string} word
 */
export function ruleShort(r, word) {
  /** @type {Record<keyof ReturnType<typeof ruleTexts>, string>} */
  const t = {
    missed: { decaler: "Elle passe au prochain jour, le programme suit.", sauter: "Elle est laissée de côté, la suivante arrive comme prévu.",
      rattraper_weekend: "Elle est proposée le week-end, sans obligation." }[r.missed],
    auto: r.autoProgression ? "La charge monte seule quand c'est réussi." : "Chaque hausse attend ton accord dans « Aujourd'hui ».",
    pain: `À partir de ${r.painThreshold}/10 : séance prudente, et une alerte pour toi.`,
    progression: { double: "D'abord plus de répétitions, ensuite plus lourd.", lineaire: "Un peu plus lourd après chaque séance réussie.",
      ressenti: "Plus lourd quand les séries étaient faciles." }[r.progression],
    deload: r.deload.mode === "toutes" ? `Proposée toutes les ${r.deload.every} semaines : tu la valides.`
      : r.deload.mode === "signaux" ? "Proposée quand la fatigue s'accumule." : "Jamais proposée : tu la prévois toi-même.",
    reprise: r.reprise === "meme" ? "Les charges reprennent comme avant la coupure." : "Une première semaine plus légère, puis ça remonte.",
    short: r.short ? "Peu de temps ? Une séance de 20 minutes au plus." : "La séance se fait en entier.",
    assistant: r.assistant === "saisies" ? "Il aide à noter ; les questions te reviennent." : r.assistant === "aide" ? "Des réponses déjà écrites aux questions simples. Le reste te revient."
      : `Il répond ${auMot(word)}, avec l'IA, aux questions pratiques.`,
  };
  for (const k of /** @type {(keyof typeof t)[]} */ (Object.keys(t))) t[k] = nb(t[k] || "");
  return t;
}

/** Délais de réponse courants, proposés d'un geste. */
export const REPLY_PRESETS = ["dans la journée", "sous 24 h", "sous 24 h en semaine", "sous 48 h"];
/** Délai « Autre » : « sous N h » (1 à 336 h). @param {string} v @returns {number|null} */
export const customHours = v => { const m = /^sous (\d{1,3}) h$/.exec(String(v || "").trim()); return m && +m[1] >= 1 && +m[1] <= 336 ? +m[1] : null; };

/**
 * Effet du délai de réponse annoncé (contrat K5), en une phrase.
 * @param {string} delay texte du coach (« sous 24 h en semaine »), ou « » @param {number|null} hours délai lu en heures
 * @param {string} word
 */
export function replyText(delay, hours, word) {
  const the = leMot(word);
  const d = clean(delay, 60);
  if (!d) return nb(`Rien n'est annoncé : ${the} ne sait pas quand attendre ta réponse.`);
  const shown = d[0].toLowerCase() + d.slice(1);
  // Le bilan envoyé dit la même chose que le fil (engine/reply.js) : le jour promis, compté depuis l'envoi, ou ton texte.
  return nb(hours ? `Dans vos messages, sous ton nom, ${the} lit « Répond ${shown} » ; après l'envoi de son bilan, le jour promis. Chaque question en attente te montre le temps qui reste.`
    : `Dans vos messages, sous ton nom, et après l'envoi de son bilan, ${the} lit « Répond ${shown} ». Chaque question en attente te rappelle ta promesse.`);
}

/** Ce que l'élève lit, en une phrase courte. @param {string} delay @param {string} word */
export function replyShort(delay, word) {
  const d = clean(delay, 60);
  return nb(d ? `Tes ${word}s lisent « Répond ${d[0].toLowerCase()}${d.slice(1)} ».` : `Rien d'annoncé : tes ${word}s ne savent pas quand attendre.`);
}

/** La page : ce que ces choix changent, les réglages, et où régler une seule personne. @param {{ w: World }} props */
export function RulesPage({ w }) {
  const word = w.coach?.word || "élève";
  return html`
    <p class="sub cc-page-lead">${nb(`Ces choix valent pour tous tes ${word}s.`)}</p>
    <${RulesCard} world=${w} />
    <p class="small muted cc-lead">${nb(`Pour une seule personne : sa fiche, onglet « Programme ».`)}</p>`;
}

/** @param {{ world: World }} props */
export function RulesCard({ world }) {
  const toast = useToast();
  const r = E.rulesOf(world);
  const word = world.coach?.word || "élève";
  const t = ruleTexts(r, word), s = ruleShort(r, word);
  /** @param {Partial<CoachRules>} patch @param {string} msg */
  const change = (patch, msg) => {
    const now = Date.now(), before = store.get();
    const token = store.update(`Règle : ${msg}`, w => E.setCoachRules(w, { rules: patch }, now));
    if (!token) return;
    toast(nb([msg, readBy(before, token)].filter(Boolean).join(" ")), { tone: "ok", undo: () => store.revert(token) });
  };
  const missedLbl = { decaler: "décaler", sauter: "sauter", rattraper_weekend: "rattraper le week-end" };
  const progLbl = { double: "par étapes", lineaire: "à chaque séance", ressenti: "au ressenti" };
  return html`
    <div class="card cc-rules">
      <${Rule} title="Séance manquée" short=${s.missed} text=${t.missed}>
        <${Segmented} label="Séance manquée" value=${r.missed}
          options=${[{ value: "decaler", label: "Décaler" }, { value: "sauter", label: "Sauter" }, { value: "rattraper_weekend", label: "Rattraper" }]}
          onChange=${(/** @type {CoachRules['missed']} */ v) => change({ missed: v }, `Séance manquée : ${missedLbl[v]}.`)} />
      <//>
      <${Rule} title="Montée des charges" short=${s.auto} text=${t.auto}>
        <${Segmented} label="Montée des charges" value=${r.autoProgression}
          options=${[{ value: true, label: "Automatique" }, { value: false, label: "Avec mon accord" }]}
          onChange=${(/** @type {boolean} */ v) => change({ autoProgression: v }, v ? "Les hausses de charge s'appliquent seules." : "Les hausses de charge te seront proposées.")} />
      <//>
      <${Rule} title="Seuil de douleur" short=${s.pain} text=${t.pain}>
        <div class="cc-rule-step">
          <${Stepper} label="Seuil de douleur, sur 10" value=${r.painThreshold} min=${1} max=${10} step=${1} decimals=${0} unit="/10"
            onChange=${(/** @type {number|null} */ v) => { if (v != null && Math.round(v) !== r.painThreshold) change({ painThreshold: Math.round(v) }, `Seuil de douleur : ${Math.round(v)}/10.`); }} />
        </div>
      <//>
      <${ReplyRule} world=${world} word=${word} />
    </div>
    <${Collapsible} title="Plus de réglages" count=${5}>
      <div class="card cc-rules">
        <${Rule} title="Progression des charges" short=${s.progression} text=${t.progression}>
          <${Segmented} label="Progression des charges" value=${r.progression}
            options=${[{ value: "double", label: "Par étapes" }, { value: "lineaire", label: "Chaque séance" }, { value: "ressenti", label: "Au ressenti" }]}
            onChange=${(/** @type {CoachRules['progression']} */ v) => change({ progression: v }, `Progression : ${progLbl[v]}.`)} />
        <//>
        <${Rule} title="Semaine allégée" short=${s.deload} text=${t.deload}>
          <${Segmented} label="Semaine allégée" value=${r.deload.mode}
            options=${[{ value: "toutes", label: "Régulière" }, { value: "signaux", label: "Au besoin" }, { value: "jamais", label: "Jamais" }]}
            onChange=${(/** @type {CoachRules['deload']['mode']} */ v) => change({ deload: { mode: v, every: r.deload.every } },
              v === "toutes" ? `Semaine allégée toutes les ${r.deload.every} semaines.` : v === "signaux" ? "Semaine allégée au besoin." : "Pas de semaine allégée.")} />
          ${r.deload.mode !== "jamais" && html`<div class="cc-rule-sub">
            <span class="small" aria-hidden="true">${r.deload.mode === "toutes" ? "Une semaine allégée toutes les" : "Un seul signal suffit après"}</span>
            <div class="cc-rule-step">
              <${Stepper} label=${r.deload.mode === "toutes" ? "Semaine allégée : toutes les combien de semaines" : "Nombre de semaines après lequel un seul signal suffit"}
                value=${r.deload.every} min=${2} max=${16} step=${1} decimals=${0} unit="semaines"
                onChange=${(/** @type {number|null} */ v) => { if (v != null && Math.round(v) !== r.deload.every) change({ deload: { mode: r.deload.mode, every: Math.round(v) } }, r.deload.mode === "toutes" ? `Semaine allégée toutes les ${Math.round(v)} semaines.` : `Un seul signal suffit après ${Math.round(v)} semaines.`); }} />
            </div>
          </div>`}
        <//>
        <${Rule} title="Reprise après une coupure" short=${s.reprise} text=${t.reprise}>
          <${Segmented} label="Reprise après une coupure" value=${r.reprise}
            options=${[{ value: "douceur", label: "En douceur" }, { value: "meme", label: "Comme avant" }]}
            onChange=${(/** @type {CoachRules['reprise']} */ v) => change({ reprise: v }, v === "meme" ? "Reprise : les charges d'avant." : "Reprise en douceur après une coupure.")} />
        <//>
        <${Rule} title="Version courte" short=${s.short} text=${t.short}>
          <${Segmented} label="Version courte" value=${r.short}
            options=${[{ value: true, label: "Permise" }, { value: false, label: "Non" }]}
            onChange=${(/** @type {boolean} */ v) => change({ short: v }, v ? "Version courte permise quand le temps manque." : "Plus de version courte.")} />
        <//>
        <${Rule} title=${`Assistant ${duMot(word)}`} short=${s.assistant} text=${t.assistant}>
          <${Segmented} label=${`Assistant ${duMot(word)}`} value=${r.assistant}
            options=${[{ value: "saisies", label: "Noter" }, { value: "aide", label: "Réponses écrites" }, { value: "saisies_questions", label: "Avec l'IA" }]}
            onChange=${(/** @type {CoachRules['assistant']} */ v) => change({ assistant: v }, v === "saisies" ? "L'assistant aide seulement à noter." : v === "aide" ? "L'assistant répond aux questions simples." : "L'assistant répond aussi avec l'IA.")} />
        <//>
      </div>
    <//>`;
}

/**
 * Délai de réponse annoncé (contrat K5) : un choix fermé (dans la journée, sous 24 h, sous 24 h en semaine, sous 48 h,
 * Autre : N h, ou rien), pour que la phrase lue par l'élève (« Répond sous 24 h en semaine ») ait toujours un sens et
 * que chaque question ait une échéance. Un ancien texte libre reste affiché tant qu'aucun choix ne le remplace.
 * @param {{ world: World, word: string }} p
 */
function ReplyRule({ world, word }) {
  const toast = useToast();
  const coach = world.coach;
  const current = coach && typeof coach.replyDelay === "string" ? clean(coach.replyDelay, 60) : "";
  const custom = REPLY_PRESETS.includes(current) ? null : customHours(current); // « sous 24 h » est dans la liste, pas « Autre » (RC1-30)
  const [other, setOther] = useState(custom !== null);
  const [hours, setHours] = useState(custom ?? 72);
  useEffect(() => { // en réglant « Autre », on passe par 48 h : le réglage reste là ; un « Annuler » remet ce qui est vraiment annoncé
    const h = customHours(current);
    if (h === null) setOther(false); else { setHours(h); if (custom !== null) setOther(true); }
  }, [current]);
  /** @param {string} v */
  const save = v => {
    if (v === current) return;
    const now = Date.now();
    const token = store.update(v ? "Délai de réponse" : "Délai de réponse retiré", w => E.setCoach(w, { replyDelay: v || null }, now));
    if (!token) return;
    haptic("success");
    toast(nb(v ? `Tu annonces : je réponds ${v}.` : "Plus aucun délai annoncé."), { tone: "ok", undo: () => store.revert(token) });
  };
  /** @param {string} p */
  const pick = p => { setOther(false); save(p); };
  const legacy = !!current && !REPLY_PRESETS.includes(current) && custom === null;
  return html`<${Rule} title="Délai de réponse" short=${replyShort(current, word)} text=${replyText(current, E.replyHoursOf(coach), word)}>
    <${Chips} label="Je réponds">
      ${REPLY_PRESETS.map(p => html`<${Chip} key=${p} pressed=${!other && current === p} onClick=${() => pick(p)}>${p}<//>`)}
      <${Chip} pressed=${other} onClick=${() => { setOther(true); save(`sous ${hours} h`); }}>Autre<//>
      <${Chip} pressed=${!current && !other} onClick=${() => pick("")}>Rien d'annoncé<//>
    <//>
    ${other && html`<div class="cc-rule-sub">
      <span class="small" aria-hidden="true">Je réponds sous</span>
      <div class="cc-rule-step">
        <${Stepper} label="Je réponds sous combien d'heures" value=${hours} min=${1} max=${336} step=${1} decimals=${0} unit="h"
          onChange=${(/** @type {number|null} */ v) => { if (v == null) return; const n = Math.round(v); setHours(n); save(`sous ${n} h`); }} />
      </div>
    </div>`}
    ${legacy && html`<p class="xs muted">${nb(`Ton ancien texte, « ${current} », ne donne pas d'échéance : choisis un délai ci-dessus.`)}</p>`}
  <//>`;
}

/** Un réglage : titre, contrôle, une phrase ; « ? » : le détail exact à sa place. @param {{ title: string, short: string, text: string, children?: any }} p */
function Rule({ title, short, text, children }) {
  const [open, setOpen] = useState(false), box = useReveal(open, { atMount: false });
  return html`<div class="cc-rule" ref=${box}>
    <div class="between cc-rule-head"><span class="strong">${title}</span>
      <${IconButton} icon="circle-help" class=${`cc-why${open ? " on" : ""}`} label=${open ? `Moins de détails : ${title}` : `En savoir plus : ${title}`} onClick=${() => setOpen(!open)} /></div>
    ${children}
    <p class="small cc-rule-text" aria-live="polite">${open ? text : short}</p>
  </div>`;
}
