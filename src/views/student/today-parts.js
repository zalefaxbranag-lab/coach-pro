// @ts-check
/* Aujourd'hui, sous la carte du jour : « Ma journée » (habitudes, repas, poids en lignes à cocher), les feuilles qu'elle ouvre, et « Ce
   qui a changé » (décisions du moteur, annulables). Chaque geste écrit tout de suite dans le monde, avec « Annuler ». Poids et
   repas disent toujours si le coach les voit (partage choisi par l'élève). */
import { html, useState } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { cap, kg as fmtKg, num, plural } from "../../lib/format.js";
import { addDays, diffDays, fmtAgo, fmtDuration, fmtTime, isKey } from "../../lib/dates.js";
import * as E from "../../engine/index.js";
import { getExercise } from "../../domain/exercises.js";
import { parseMeal } from "../../domain/nutrition.js";
import { apostrophes } from "../../ai/safety.js";
import { mealAsk, mealNums, weighCheck } from "../../domain/plausible.js";
import { Button, Card, IconButton, Input, Notice, ProgressBar } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { Sheet } from "../../ui/sheet.js";
import { useToast } from "../../ui/screen.js";
import { NumField, useWeighAsk } from "./session-ui.js";
import { dayRef } from "./today-follow.js";
import { useShare } from "./share-ask.js";
import { coachUnreached } from "./coach-reach.js";
import { didIt, pastWord } from "./past-words.js";
import { useFieldSaid } from "./health-said.js";
import { MealAgain } from "./meal-again.js";
import { StepRing } from "../../ui/ring.js";
import { Fly } from "./elan.js";

/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Day} Day */
/** @typedef {import("../../engine/session.js").TodayPlan} TodayPlan */

/** Question avant une pesée étonnante (domain/plausible.js, la même dans la dictée). */
export { weighCheck };

const cx = (/** @type {any[]} */ ...a) => a.filter(Boolean).join(" ");

/** Le libellé de la dictée, dans « Noter quelque chose ». */
export const DICTATE = "Dis-moi ce que tu as fait";

/* ================= Mots de la forme ================= */

export const SLEEP = [
  { value: 1, label: "Mal dormi", icon: "frown" },
  { value: 2, label: "Moyen", icon: "meh" },
  { value: 3, label: "Bien dormi", icon: "smile" },
];
export const ENERGY = [
  { value: 1, label: "Basse", icon: "battery-medium" },
  { value: 2, label: "Moyenne", icon: "activity" },
  { value: 3, label: "Haute", icon: "zap" },
];
/** « 7 h 30 de sommeil », ou "". @param {import("../../lib/types.js").Readiness|null|undefined} r */
const hoursWords = r => (r && typeof r.sleepH === "number" ? `${fmtDuration(r.sleepH * 60).replace(/ /g, "\u00a0")} de sommeil` : "");
/**
 * Résumé d'une forme en mots : « Bien dormi · énergie haute · pas de douleur » ; « Moyen » se lit « Sommeil moyen »
 * (seul, « Moyen » ne dit pas de quoi il s'agit, NE-10). @param {import("../../lib/types.js").Readiness} r
 */
export function readinessWords(r) {
  const s = SLEEP.find(x => x.value === r.sleep), e = ENERGY.find(x => x.value === r.energy);
  const pains = E.painListOf(r); // une par zone (VE-04) ; rien de dit sur la douleur : rien à résumer
  const pain = pains.length ? `douleur ${E.painsAu(pains)}` : r.pain === null ? "pas de douleur" : "";
  return [s ? (s.value === 2 ? "Sommeil moyen" : s.label) : hoursWords(r), e ? `énergie ${e.label.toLowerCase()}` : "", pain].filter(Boolean).join(" · ");
}

/**
 * La forme du jour repliée : ce qui est déjà noté (une nuit dictée, une douleur dite), et ce qu'il reste à dire. Jamais
 * « Une mauvaise nuit ? » à qui vient de le dicter. @param {import("../../lib/types.js").Readiness|null} r
 */
export function halfWords(r) {
  const p = E.painListOf(r)[0], s = r && SLEEP.find(x => x.value === r.sleep), e = r && ENERGY.find(x => x.value === r.energy);
  const h = hoursWords(r);
  const said = [s ? s.label.toLowerCase().replace(/^moyen$/, "nuit moyenne") : h, e ? `énergie ${e.label.toLowerCase()}` : "", p ? `douleur ${E.zoneAu(p.zone)} ${p.score}/10` : ""].filter(Boolean);
  if (!said.length) return "Une mauvaise nuit, une douleur ? Note-le ici.";
  return `${cap(said.join(", "))} : c'est noté. ${s ? (e ? "Et une douleur ?" : "Et ton énergie ?") : h ? "Bien ou mal dormi ?" : "Et ta nuit ?"}`;
}

/* ================= Reçus ================= */

/**
 * Ce qui a changé dans son programme ces 7 derniers jours, prêt à lire. « Journée recalculée » reste cachée : c'est un verdict du jour
 * (« il te reste… », « objectif dépassé ») que l'élève ne doit voir qu'en mode « macros », avec ses repas (K6).
 * `agenda` : celui de la carte du jour, pour qu'aucune ligne n'annonce une séance aujourd'hui quand la journée est bloquée.
 * @param {World} w @param {Client} me @param {number} now @param {{ today: any } | null} [agenda]
 */
export const changesOf = (w, me, now, agenda) => {
  const told = toldOf(w, me, now), since = told.find(r => r.fresh)?.from || 0;
  return [...told, ...receiptsShown(E.receiptsFor(w, me.id, now).filter(r => r.decision.kind !== "journee_recalculee" && !(r.decision.at < since && PLAN.includes(r.decision.kind))), E.todayOf(me, now), me, { blocked: blockedToday(agenda) })];
};

/** @typedef {{ decision: import("../../lib/types.js").Decision, canUndo: boolean, text: string, lines?: string[] }} Receipt  `lines` : ce que le coach a changé, une phrase par ligne */
/**
 * Le message du jour sur son programme (engine/program-words.js), prêt à lire avec les reçus : « Samuel a ajusté ton programme », puis une ligne
 * par changement. Un nouvel ajustement le même jour change son repère : il redevient une nouvelle. @param {import("../../lib/types.js").Message} m @returns {Receipt}
 */
export function toldReceipt(m) {
  const text = m.text || "", ch = /** @type {NonNullable<typeof m.change>} */ (m.change);
  const [, title, rest = ""] = (ch.given && /^(Nouveau programme [^:]+|.+? te remet ton programme d'avant) : (.*)$/s.exec(text)) || /^(.*?)\.(?: (Le programme suivant, .*))?$/s.exec(text) || ["", text];
  return { decision: /** @type {any} */ ({ id: `${m.id}:${ch.at}`, clientId: m.clientId, at: ch.at, family: "programme", kind: ch.given ? "programme_donne" : "programme_ajuste", title, why: rest, status: "appliquee" }), canUndo: false, text: rest, lines: ch.lines || [] };
}
/**
 * Ce que le coach a donné ou ajusté ces 7 derniers jours, dans le programme de l'élève ou celui qui l'attend : le programme donné d'abord
 * (`from` : depuis quand il est le sien, `fresh`). Son tout premier programme n'est pas un changement. @param {World} w @param {Client} me @param {number} now
 */
function toldOf(w, me, now) {
  const mine = [me.programId, me.nextProgram && me.nextProgram.programId];
  return (w.coach ? w.messages : []).filter(m => m.clientId === me.id && m.change && mine.includes(m.change.program) && E.written(m.at, now) && m.change.at > now - 7 * 864e5 && (!m.change.given || m.change.program !== me.programId || (me.pastPrograms || []).length > 0))
    .map(m => ({ ...toldReceipt(m), from: m.at, fresh: !!m.change && !!m.change.given && m.change.program === me.programId }))
    .sort((a, b) => Number(b.fresh) - Number(a.fresh) || b.decision.at - a.decision.at);
}

/** Un exercice qu'on vient soi-même de remplacer (« machine prise ») n'est pas une nouvelle ; pour une zone à ménager ou une douleur, si. @param {import("../../lib/types.js").Decision} d */
export const ownSwap = d => d.kind === "exercice_remplace" && !(d.data && d.data.safety);

/** Le titre de la ligne : un programme donné se dit en premier. @param {Receipt[]} list */
export const changesTitle = list => (list[0].decision.kind === "programme_donne" ? list[0].decision.title : "Ton programme a changé");
/** Une ligne pour ce qui est nouveau : « Goblet squat : 12 kg → 14 kg », ou combien ; un programme donné : son nom. @param {Receipt[]} list @param {string} today @param {Client} me */
export const changesLine = (list, today, me) => {
  if (list[0].decision.kind === "programme_donne") return list[0].text.replace(/ \(.*$/s, "");
  const n = list.reduce((k, r) => k + Math.max(1, (r.lines || []).length), 0);
  return n > 1 ? `${n} changements à voir` : oneLine((list[0].lines || [])[0] || receiptView(list[0].decision, list[0].text, today, me).title);
};
/** Un nom long : « Soulevé de terre une jambe : 12 kg », sans la charge d'avant (la feuille la dit). @param {string} t */
export const oneLine = t => (t.length > 36 ? t.replace(/([\s\u00a0]:[\s\u00a0])[^:→]+ → /, "$1") : t);

/** Sous le titre « A → B », la raison seule : « Genou à ménager : A → B, l'alternative prévue par Léa. » le redirait. @param {string} title @param {string} text */
export function onlyWhy(title, text) {
  const i = title.includes(" → ") ? text.indexOf(title) : -1;
  return i <= 0 ? text : text.slice(0, i).replace(/[\s\u00a0]*:[\s\u00a0]*$/, "") + text.slice(i + title.length);
}

/**
 * « Ce qui a changé » : chaque changement avec sa raison ; les décisions d'organisation s'annulent, et le bouton dit ce qu'il fait
 * (« Remettre la séance B », EN-01). Une adaptation de sécurité (zone à ménager, douleur) n'en a jamais (`E.canUndo`).
 * `onLate` : « Pas faite mercredi », alors qu'elle l'est : « Je l'ai faite » la note à son jour (VE-12, past-day.js).
 * @param {{ me: Client, w: World, now: number, list: Receipt[], onLate?: (date: string) => void, onClose: () => void }} p
 */
export function ChangesSheet({ me, w, now, list, onLate, onClose }) {
  const toast = useToast();
  const [all, setAll] = useState(false);
  const today = E.todayOf(me, now);
  const long = list.length > 5, shown = all || !long ? list : list.slice(0, 4); // jamais « Tout voir » pour une seule ligne cachée
  // Programme changé pendant sa séance : elle garde ce qu'elle avait au départ (`log.session`, commands.js). Dit une fois, là où on se le demande.
  const live = list.some(r => r.lines) ? E.sessionInProgress(w, me.id, now) : null, kept = live && live.log.session ? shown.find(r => r.lines) : null;
  // Le jour d'une séance dite « pas faite », tant qu'on peut encore la noter à ce jour-là.
  const back = onLate ? E.backDays(w, me.id, now) : [];
  /** @param {import("../../lib/types.js").Decision} d @returns {string|null} */
  const lateOf = d => {
    const k = MOVES.includes(d.kind) && d.status === "appliquee" && d.data ? /** @type {any} */ (d.data).date : null;
    return k && back.includes(k) && E.pastSessions(w, me.id, k, now).ok ? k : null;
  };
  /** @param {import("../../lib/types.js").Decision} d */
  const undo = d => {
    const at = Date.now();
    const u = undoWords(d);
    const token = store.update(u.label, x => E.undoDecision(x, { decisionId: d.id, by: "eleve" }, at));
    if (!token) { toast("Impossible de revenir en arrière ici.", { tone: "danger" }); return; }
    haptic("ok");
    toast(u.done, { icon: "undo-2", undo: () => store.revert(token) });
  };
  return html`<${Sheet} open=${true} onClose=${onClose} title="Ce qui a changé">
    <div class="list plain sa-changes">
      ${shown.map(r => { const v = receiptView(r.decision, r.text, today, me), late = lateOf(r.decision); return html`<div class="row sa-receipt" key=${r.decision.id}>
        <span class="tile neutral" aria-hidden="true"><${Icon} name=${r.lines ? "clipboard-list" : r.decision.family === "progression" ? "trending-up" : r.decision.kind === "exercice_remplace" || r.decision.kind === "exercice_retire" ? "repeat" : "calendar-clock"} /></span>
        <span class="grow stack" style="--gap:2px">
          <span class="title wrap-any">${v.title}</span>
          ${v.text && html`<span class="subline wrap-any">${onlyWhy(v.title, v.text)}</span>`}
          ${r.lines && r.lines.length > 0 && html`<ul class="sa-told">${r.lines.map(l => html`<li key=${l} class="wrap-any">${l}</li>`)}</ul>`}
          ${r === kept && html`<span class="subline">La séance que tu as commencée ne change pas.</span>`}
          <span class="xs muted">${v.past ? "" : fmtAgo(r.decision.at, now)}${r.decision.status === "annulee" ? `${v.past ? "" : " · "}annulée` : ""}</span>
          ${late && html`<span class="sa-receipt-undo sh-did"><${Button} kind="secondary" size="s" icon="check" label=${didIt(late, today)} onClick=${() => { onClose(); /** @type {(d: string) => void} */ (onLate)(late); }}>Je l'ai faite<//></span>`}
          ${r.canUndo && html`<span class="sa-receipt-undo"><${Button} kind="ghost" size="s" icon="undo-2" onClick=${() => undo(r.decision)}>${undoWords(r.decision).label}<//></span>`}
        </span>
      </div>`; })}
    </div>
    ${long && html`<div class="sa-form-more"><button type="button" class="sa-link" onClick=${() => setAll(!all)}>${all ? "Moins" : `Tout voir (${list.length})`}</button></div>`}
  <//>`;
}

/**
 * Ce que fait « Annuler » d'un reçu, en clair (EN-01) : le libellé du bouton et ce que dit le toast ensuite. Jamais un
 * « Annuler » nu, qu'on lirait comme « fermer ce message ».
 * @param {import("../../lib/types.js").Decision} d @returns {{ label: string, done: string }}
 */
export function undoWords(d) {
  const data = /** @type {any} */ (d.data || {});
  const name = typeof data.name === "string" && data.name ? data.name : "";
  switch (d.kind) {
    case "exercice_remplace": case "exercice_retire": {
      // Ce qui revient : le remplacement d'avant s'il y en avait un (variante pour le genou…), sinon l'exercice prévu.
      const prev = data.prev && typeof data.prev === "object" ? data.prev : null;
      if (prev && !prev.to) return { label: "Revenir en arrière", done: "Retour en arrière : l'exercice est de nouveau retiré pour aujourd'hui." };
      const ex = getExercise(prev ? prev.to : typeof data.from === "string" ? data.from : "");
      const was = ex ? ex.name : d.title.replace(/ → .*$/, "").replace(/ retiré aujourd'hui$/, "");
      return { label: `Remettre « ${was} »`, done: `« ${was} » revient dans ta séance.` };
    }
    case "seance_decalee": return { label: "Passer à la suivante", done: `${name ? cap(E.laSeance(name)) : "La séance"} n'est plus décalée : on passe à la suivante.` };
    case "seance_sautee": return { label: `Décaler ${name ? E.laSeance(name) : "la séance"}`, done: `${name ? cap(E.laSeance(name)) : "La séance"} passe à ta prochaine séance.` };
    case "rattrapage_propose": return { label: "Pas de rattrapage", done: "Pas de rattrapage : on continue avec la suite du programme." };
    case "seance_retiree": return { label: `Remettre ${name ? E.laSeance(name) : "la séance"}`, done: `${name ? cap(E.laSeance(name)) : "La séance"} revient dans ton planning.` };
    case "seance_express": return { label: "Faire la séance entière", done: "Séance entière : la version courte est retirée." };
    default: return { label: "Revenir en arrière", done: "C'est fait : ton planning est revenu comme avant." };
  }
}

/**
 * Journée sans séance possible (alerte, douleur forte, malade, suivi en pause) : la carte du jour dit « repos ».
 * @param {{ today: any } | null | undefined} agenda @returns {boolean}
 */
export function blockedToday(agenda) {
  const t = agenda && agenda.today;
  return !!t && t.kind === "repos" && !!(t.alert || t.painStop || t.sick || t.paused);
}

/** Décisions d'agenda qui disent où va une séance donnée : pour une même séance, seule la dernière reste vraie. */
const MOVES = ["seance_decalee", "seance_sautee", "rattrapage_propose", "seance_retiree"];
/** Ce qui parle du planning : ne vaut plus rien une fois le programme remplacé par un autre. */
const PLAN = [...MOVES, "seance_express"];
/** Même jour raté : le moteur retire la séance après l'avoir décalée ; la séance retirée est la dernière décision. @param {any} d */
const moveRank = d => (d.kind === "seance_retiree" ? 1 : 0);

/**
 * Les reçus de « Ce qui a bougé » tels que l'élève les lit (EQ-18, EQ-19), du plus récent au plus ancien :
 * - les textes d'agenda sont refaits depuis les données, avec les mots d'aujourd'hui (« Pas faite vendredi »), même
 *   pour une décision écrite avant ;
 * - pour une même séance, seule la dernière décision appliquée reste (« Séance B retirée » remplace « Séance B
 *   décalée à lundi », qui remplaçait « décalée à vendredi ») ; une seule séance express, la dernière ;
 * - « Annuler » seulement si l'annulation change encore quelque chose (`canUndo` du moteur), pour une décision
 *   d'aujourd'hui ou d'hier dont le jour visé n'est pas passé ;
 * - journée bloquée (`blocked` : alerte, douleur forte, malade, pause) : un reçu qui visait aujourd'hui ne dit plus de
 *   jour (« la séance B passe à ta prochaine séance », « Séance express »), la carte du jour disant « repos ».
 * @param {{ decision: import("../../lib/types.js").Decision, canUndo: boolean, text: string }[]} list
 * @param {string} today @param {Client} me @param {{ blocked?: boolean }} [opts]
 * @returns {{ decision: import("../../lib/types.js").Decision, canUndo: boolean, text: string }[]}
 */
export function receiptsShown(list, today, me, opts) {
  const blocked = !!(opts && opts.blocked);
  const rows = Array.isArray(list) ? list.filter(r => r && r.decision) : [];
  /** @param {import("../../lib/types.js").Decision} d */
  const keyOf = d => {
    const data = /** @type {any} */ (d.data || {});
    if (d.status !== "appliquee" || !isKey(data.date)) return "";
    if (MOVES.includes(d.kind) && typeof data.sessionId === "string") return `seance:${data.sessionId}`;
    return d.kind === "seance_express" ? "express" : "";
  };
  /** `a` est-elle plus récente que `b` (jour raté, puis ordre du moteur, puis heure) ? @param {any} a @param {any} b */
  const later = (a, b) => (a.data.date !== b.data.date ? a.data.date > b.data.date
    : moveRank(a) !== moveRank(b) ? moveRank(a) > moveRank(b) : a.at > b.at);
  /** @type {Map<string, any>} */
  const last = new Map();
  for (const r of rows) {
    const k = keyOf(r.decision);
    if (k && (!last.has(k) || later(r.decision, last.get(k)))) last.set(k, r.decision);
  }
  return rows.filter(r => { const k = keyOf(r.decision); return !k || last.get(k) === r.decision; }).map(r => {
    const d = r.decision;
    const data0 = /** @type {any} */ (d.data || {});
    const data = blocked && data0.toDate === today ? { ...data0, toDate: null } : data0;
    const voiced = (MOVES.includes(d.kind) || d.kind === "seance_express") && isKey(data.date) ? E.agendaTexts({ ...data, kind: d.kind }) : null;
    const day = E.todayOf(me, d.at);
    const recent = isKey(day) && diffDays(day, today) <= 1;
    const ahead = !isKey(data.toDate) || data.toDate >= today;
    return { decision: voiced ? { ...d, title: voiced.title, why: voiced.why } : d, canUndo: !!r.canUndo && recent && ahead, text: voiced ? voiced.why : r.text };
  });
}

/* « … retiré aujourd'hui », « … pour aujourd'hui », « aujourd'hui » : ce qu'un reçu d'un jour d'avant ne dit plus. */
const TODAY_END = / aujourd'hui$/;
const FOR_TODAY = / pour aujourd'hui/g;
const TODAY_WORD = /aujourd'hui/g;

/**
 * Un reçu tel que l'élève le lit aujourd'hui (EQ-19). Un exercice remplacé ou retiré un jour d'avant ne dit plus
 * « aujourd'hui » : « Lundi : Tirage horizontal retiré », « Pas le matériel : Tirage horizontal retiré. ».
 * @param {import("../../lib/types.js").Decision} d @param {string} text @param {string} today @param {Client} me
 * @returns {{title: string, text: string, past: boolean}}
 */
export function receiptView(d, text, today, me) {
  const sub = d.kind === "exercice_remplace" || d.kind === "exercice_retire";
  const day = d.data && isKey(d.data.date) ? d.data.date : E.todayOf(me, d.at);
  if (!sub || day >= today) return { title: d.title, text, past: false };
  const what = d.title.replace(TODAY_END, "");
  return { title: `${cap(dayRef(day, today))} : ${what}`, text: text.replace(FOR_TODAY, "").replace(TODAY_WORD, "ce jour-là"), past: true };
}

/* ================= Pesée ================= */

/** Dernière pesée connue (jusqu'à 60 jours). @param {Record<string, Day>} days @param {string} today */
export function lastWeigh(days, today) {
  const keys = Object.keys(days).filter(k => k <= today).sort().reverse().slice(0, 90);
  for (const k of keys) { const wt = days[k] && days[k].weight; if (wt && typeof wt.kg === "number") return { date: k, kg: wt.kg }; }
  return null;
}

/**
 * La carte Pesée s'affiche-t-elle (ED-04) ? En solo : selon le niveau ou l'objectif de poids. Avec un coach : seulement
 * si l'élève partage son poids, ou s'il se pèse déjà de lui-même (dernière pesée de moins de 60 jours) ; jamais
 * d'office le premier jour. Grossesse, moins de 18 ans, poids déjà bas (`E.scaleAside`) : seulement si l'élève se pèse déjà de lui-même ;
 * après une alerte sur son alimentation, plus du tout : ce qui est noté reste dans Progrès.
 * @param {Client} me @param {Record<string, Day>} days @param {string} today @param {boolean} solo
 */
export function weighShown(me, days, today, solo) {
  const level = me.level || "essentiel";
  const wanted = level !== "essentiel" || !!(me.goal && me.goal.targetKg);
  const recent = lastWeigh(days, today), own = !!recent && diffDays(recent.date, today) <= 60, aside = E.scaleAside(me, days, today);
  if (aside) return aside !== "alimentaire" && own;
  if (solo) return wanted;
  const shared = !!(me.consent && me.consent.corps === true);
  return (shared && wanted) || own;
}

/**
 * Où se note le poids (Progrès et l'assistant disent la même chose) : la carte d'Aujourd'hui ; la section « Poids » de Progrès ; ou,
 * en Essentiel sans pesée ni poids visé, le lien « Noter mon poids » de Progrès, qui l'ouvre : jamais proposé d'office (ED-04), jamais introuvable.
 * @param {Client} me @param {Record<string, Day>} days @param {string} today @param {boolean} solo @returns {'today'|'progres'|'lien'}
 */
export function weighPlace(me, days, today, solo) {
  if (weighShown(me, days, today, solo)) return "today";
  const last = lastWeigh(days, today), kept = !!last && diffDays(last.date, today) < 90;
  return kept || (!E.scaleAside(me, days, today) && ((me.level || "essentiel") !== "essentiel" || (me.goal && me.goal.targetKg))) ? "progres" : "lien";
}

/**
 * `back` : les jours qu'on peut encore corriger ; `onDay` ouvre la feuille de ce jour-là, à la pesée : la dernière pesée dit
 * son jour, et se corrige d'un geste (VE-12). `onDone` : dans la feuille « Mon poids », prête à noter, refermée une fois notée.
 * @param {{ me: Client, w: World, today: string, coach?: string|null, back?: string[], onDay?: (date: string, topic: 'poids') => void, onDone?: () => void }} p
 */
export function WeighCard({ me, w, today, coach = null, back = [], onDay, onDone }) {
  const toast = useToast();
  const days = E.daysOf(w, me.id);
  const cur = days[today] && days[today].weight ? days[today].weight : null;
  const last = lastWeigh(days, today);
  // « Cacher mon poids » : ni la dernière pesée, ni celle du jour ; le champ s'ouvre d'un geste, vide.
  const hidden = E.hidesWeight(me);
  const bare = !!onDone;
  const [edit, setEdit] = useState(bare);
  const [val, setVal] = useState(/** @type {number|null} */ (hidden ? null : cur ? cur.kg : last ? last.kg : null));
  // Saisie à confirmer (P1-2) : « 698 kg, vraiment ? Tu voulais sans doute dire 69,8 kg. »
  const [check, setCheck, uncheck] = useWeighAsk();
  /** @param {number} v */
  const write = v => {
    const at = Date.now();
    const token = store.update("Pesée notée", x => E.logWeight(x, { clientId: me.id, kg: v }, at));
    if (!token) { toast("Pesée non enregistrée.", { tone: "danger" }); return; }
    haptic("ok");
    setCheck(null);
    setVal(hidden ? null : v);
    setEdit(false);
    toast(hidden ? "Pesée notée. Ton poids reste caché." : `Pesée notée : ${fmtKg(v)}.`, { icon: "scale", undo: () => store.revert(token) });
    if (onDone) onDone();
  };
  /** Notée par erreur : elle s'enlève aussi le jour même, pas seulement tant que « Annuler » est là. */
  const drop = () => {
    const token = store.update("Pesée retirée", x => E.setPastWeight(x, { clientId: me.id, date: today, kg: null }, Date.now()));
    if (!token) { toast("Pesée non retirée.", { tone: "danger" }); return; }
    const prev = lastWeigh(days, addDays(today, -1));
    haptic("ok");
    setCheck(null);
    setVal(hidden || !prev ? null : prev.kg);
    setEdit(false);
    toast("Pesée du jour retirée.", { icon: "scale", undo: () => store.revert(token) });
    if (onDone) onDone();
  };
  const save = () => {
    if (typeof val !== "number" || !Number.isFinite(val)) { toast("Indique ton poids en kg, par exemple 64,5.", { tone: "danger" }); return; }
    // La pesée d'avant celle d'aujourd'hui (on la corrige peut-être) : c'est elle qui sert de repère.
    const prev = cur && last && last.date === today ? lastWeigh(days, addDays(today, -1)) : last;
    const q = weighCheck(val, prev ? prev.kg : null, hidden);
    if (q) { haptic("warn"); setCheck({ v: val, ...q }); return; }
    write(val);
  };
  // Qui voit le poids : dit sur la carte, selon le partage choisi par l'élève (ED-04).
  const seen = coach ? (me.consent && me.consent.corps === true ? (coachUnreached(store.get()) ? "Reste sur ce téléphone (démo)." : `Visible par ${coach}.`) : `Rien que pour toi : ${coach} ne voit pas ton poids.`) : "";
  if (hidden && !edit) {
    return html`<${Card}>
      <div class="hstack">
        <span class="tile" aria-hidden="true"><${Icon} name="scale" /></span>
        <div class="grow stack" style="--gap:2px"><div class="strong">${cur ? "Pesée du jour" : "Pesée"}</div>
          <div class="xs muted">${cur ? `Notée à ${fmtTime(cur.at, E.tzOf(me))}. Ton poids est caché.` : "Facultatif. Ton poids est caché."}</div>
          ${seen && html`<div class="xs muted">${seen}</div>`}</div>
        <${Button} kind=${cur ? "ghost" : "secondary"} size="s" label=${cur ? "Modifier ma pesée du jour" : "Noter une pesée"} onClick=${() => { setVal(null); setEdit(true); }}>${cur ? "Modifier" : "Noter"}<//>
      </div>
    <//>`;
  }
  if (cur && !edit) {
    return html`<${Card}>
      <div class="hstack">
        <span class="tile" aria-hidden="true"><${Icon} name="scale" /></span>
        <div class="grow stack" style="--gap:2px"><div class="small muted">Pesée du jour</div><div class="mid-num">${fmtKg(cur.kg)}</div>
          <div class="xs muted">${`Notée ${cur.by === "coach" && coach ? `par ${coach} ` : ""}à ${fmtTime(cur.at, E.tzOf(me))}${seen ? ` · ${seen}` : ""}`}</div></div>
        <${Button} kind="ghost" size="s" onClick=${() => { setVal(cur.kg); setEdit(true); }}>Modifier<//>
      </div>
    <//>`;
  }
  const lastSaid = hidden ? (bare ? "Ton poids reste caché." : "Une fois notée, elle ne s'affiche plus.") : last ? `Dernière : ${fmtKg(last.kg)}${last.date < today && diffDays(last.date, today) <= 7 ? `, ${pastWord(last.date, today)}` : ""}` : bare ? "" : "Facultatif, quand tu veux.";
  const fix = !hidden && !cur && last && onDay && back.includes(last.date) ? html`<${Button} kind="ghost" size="s" label=${`Corriger la pesée ${pastWord(last.date, today) === "hier" ? "d'hier" : `de ${pastWord(last.date, today)}`}`} onClick=${() => onDay(last.date, "poids")}>Corriger<//>` : null;
  const body = html`<div class="stack" style=${`--gap:${bare ? 16 : 10}px`}>
      ${bare ? (lastSaid || fix) && html`<div class="between"><span class="small sub">${cur && !hidden ? `Notée à ${fmtTime(cur.at, E.tzOf(me))}` : lastSaid}</span>${fix}</div>`
        : html`<div class="hstack"><span class="tile" aria-hidden="true"><${Icon} name="scale" /></span>
        <div class="grow"><div class="strong">Pesée</div><div class="xs muted">${lastSaid}</div>
          ${seen && html`<div class="xs muted">${seen}</div>`}</div>
        ${hidden || cur ? html`<${Button} kind="ghost" size="s" onClick=${() => { setEdit(false); setCheck(null); }}>Fermer<//>` : fix}</div>`}
      <div class=${cx("sa-weigh", bare && "tall")}>
        <${NumField} value=${val} onChange=${(/** @type {number} */ v) => { setVal(v); uncheck(); }} step=${0.1} min=${0} max=${9999} unit="kg" label="Poids" decimals=${1} big=${bare}
          placeholder="—" onBad=${() => { setVal(null); uncheck(); }} from=${hidden ? 70 : last ? last.kg : me.goal && typeof me.goal.targetKg === "number" ? me.goal.targetKg : 70} />
        <${Button} icon="check" size=${bare ? "l" : "m"} onClick=${save}>Noter<//>
      </div>
      ${check && html`<${Notice} tone="warn" icon="scale" action=${html`<div class="hstack wrap" style="--gap:8px">
          ${check.fix !== null && html`<${Button} kind="primary" size="s" onClick=${() => write(/** @type {number} */ (check.fix))}>Noter ${fmtKg(/** @type {number} */ (check.fix))}<//>`}
          ${check.keep && html`<${Button} kind="secondary" size="s" onClick=${() => write(check.v)}>Oui, ${fmtKg(check.v)}<//>`}
          <${Button} kind="ghost" size="s" onClick=${() => setCheck(null)}>Corriger<//>
        </div>`}>
        <span role="alert">${check.msg}</span>
      <//>`}
      ${bare && seen && html`<div class="xs muted text-center">${seen}</div>`}
      ${cur && html`<div class=${bare ? "sa-form-more" : ""}><button type="button" class="sa-link sh-quiet" onClick=${drop}><${Icon} name="trash-2" size=${16} />Retirer cette pesée</button></div>`}
    </div>`;
  return bare ? body : html`<${Card}>${body}<//>`;
}

/* ================= Repas ================= */

/**
 * @typedef {{ label: string, value: string }} MealLine
 * @typedef {{ label: string, value: string, ratio: number, aria: string }} MealBar
 * @typedef {{ perMeal: 'rien'|'kcal'|'macros', lines: MealLine[], bars: MealBar[], note: string, why: string }} MealsSummary
 */

/**
 * Ce que la carte Repas montre, selon le mode nutrition choisi par le coach (K6). Jamais de cible inventée ni de
 * verdict du jour :
 * - « habitudes » : aucun chiffre ;
 * - « calories » : total du jour, et moyenne des 7 derniers jours face à la cible (jamais « Reste … ») ;
 * - « macros » : énergie et protéines du jour face à la cible, et le reste du jour.
 * Sans cible (ni fixée par le coach, ni calculable), seulement les totaux et la raison (`why`).
 * @param {import("../../engine/nutrition.js").DayNutrition} n @param {number} count repas notés aujourd'hui
 * @returns {MealsSummary}
 */
export function mealsSummary(n, count) {
  const t = n.target;
  /** @type {MealLine[]} */
  const lines = [];
  /** @type {MealBar[]} */
  const bars = [];
  if (n.mode !== "calories" && n.mode !== "macros") return { perMeal: "rien", lines, bars, note: "", why: n.why };
  if (n.mode === "calories") {
    let note = "";
    if (count > 0) lines.push({ label: "Aujourd'hui", value: `${num(n.eaten.kcal, 0)} kcal` });
    const wk = n.week;
    if (wk && wk.days > 0 && typeof wk.kcalAvg === "number") {
      if (t) bars.push({ label: "Moyenne de la semaine", value: `${num(wk.kcalAvg, 0)} / ${num(t.kcal, 0)} kcal`, ratio: wk.kcalAvg / t.kcal, aria: "Moyenne de la semaine face à ta cible" });
      else lines.push({ label: "Moyenne de la semaine", value: `${num(wk.kcalAvg, 0)} kcal` });
      if (wk.days < 7) note = `Sur les 7 derniers jours : ${plural(wk.days, "jour noté", "jours notés")}.`;
    } else note = "La moyenne de la semaine se calcule avec les jours où tu notes tes repas.";
    return { perMeal: "kcal", lines, bars, note, why: n.why };
  }
  if (!t) {
    if (count > 0) lines.push({ label: "Aujourd'hui", value: `${num(n.eaten.kcal, 0)} kcal · ${num(n.eaten.protein, 0)} g de protéines` });
    return { perMeal: "macros", lines, bars, note: "", why: n.why };
  }
  bars.push({ label: "Énergie", value: `${num(n.eaten.kcal, 0)} / ${num(t.kcal, 0)} kcal`, ratio: n.eaten.kcal / t.kcal, aria: "Calories mangées" });
  if (t.protein) bars.push({ label: "Protéines", value: `${num(n.eaten.protein, 0)} / ${num(t.protein, 0)} g`, ratio: n.eaten.protein / t.protein, aria: "Protéines mangées" });
  return { perMeal: "macros", lines, bars, note: macrosNote(n), why: n.why };
}

/**
 * Mode « macros » : ce qui reste aujourd'hui, sans « 0 g de protéines » quand une cible est déjà atteinte.
 * @param {import("../../engine/nutrition.js").DayNutrition} n
 */
export function macrosNote(n) {
  const t = n.target;
  if (!t) return "";
  if (n.over > 0) return `${num(n.over, 0)} kcal au-dessus de ta cible du jour.`;
  const kcal = n.left.kcal > 0 ? `${num(n.left.kcal, 0)} kcal` : "";
  const prot = t.protein && n.left.protein > 0 ? `${num(n.left.protein, 0)} g de protéines` : "";
  if (kcal && prot) return `Reste ${kcal} et ${prot} aujourd'hui.`;
  if (kcal) return t.protein ? `Reste ${kcal} aujourd'hui. Protéines : cible atteinte.` : `Reste ${kcal} aujourd'hui.`;
  if (prot) return `Énergie : cible atteinte. Reste ${prot} aujourd'hui.`;
  return "Cibles du jour atteintes.";
}

/** Sous-ligne d'un repas : son moment (« Midi », EQ-24), l'heure, et les chiffres seulement si le mode en montre.
 * @param {import("../../lib/types.js").Meal} m @param {MealsSummary['perMeal']} per @param {string} [tz] */
export function mealSubline(m, per, tz) {
  const moment = E.mealMoment(m, tz);
  // Noté un autre jour (`late`) : l'heure n'est pas connue, elle ne s'invente pas.
  const time = [moment ? E.MEAL_MOMENTS[moment] : "", typeof m.at === "number" && !m.late ? fmtTime(m.at, tz) : ""].filter(Boolean).join(" · ");
  if (per === "rien") return time;
  // Un repas mal lu avant (« pizza 900 kcal » compté 936 000) se lit comme il compte : `mealNums`.
  const n = mealNums(m), known = typeof m.kcal === "number" && (n.kcal > 0 || !m.kcal);
  const kcal = known ? `${num(n.kcal, 0)} kcal` : "";
  const prot = known && per === "macros" && typeof m.protein === "number" ? `${num(n.protein, 0)} g de protéines` : "";
  const nums = [kcal, prot].filter(Boolean);
  const tail = nums.length ? [...nums, m.by === "ia" ? "estimé" : ""] : ["sans estimation"];
  return cap([time, ...tail].filter(Boolean).join(" · "));
}

/** Message quand le texte ne contient aucun aliment reconnu (EQ-24). */
export const NO_FOOD = "Je n'ai pas reconnu d'aliment : écris par exemple « pâtes, salade ».";
/** Réponse quand l'élève dit avoir craqué ou culpabiliser (EQ-24) : jamais de jugement. */
export const NO_GUILT = "Un repas ne gâche rien. On continue.";

/** @typedef {{ text: string, status: 'inconnu'|'vide'|'kcal', msg?: string, yes?: string }} MealDoubt */
/**
 * La question avant de noter un repas tapé, aujourd'hui comme un jour passé (past-day.js) : aucun aliment reconnu (EQ-24),
 * ou une énergie étonnante si l'élève voit des chiffres (« 10 400 kcal pour ce repas, vraiment ? », VE-11). null : aucune.
 * @param {string} text @param {boolean} numbers @param {boolean} anyway déjà confirmé @returns {MealDoubt|null}
 */
export function mealQuestion(text, numbers, anyway) {
  const { status } = E.mealCheck(text);
  if (status === "vide" || (status === "inconnu" && !anyway)) return { text, status };
  const read = numbers && !anyway ? parseMeal(apostrophes(text)) : null, q = read ? mealAsk(read.kcal) : null;
  return read && q ? { text, status: "kcal", msg: q.msg, yes: q.keep ? `Oui, ${num(read.kcal, 0)} kcal` : "Noter sans les calories" } : null;
}
/** Cette question, sous le champ du repas. @param {{ q: MealDoubt|null, onYes: () => void }} p */
export function MealAsk({ q, onYes }) {
  if (!q) return null;
  const yes = q.status === "inconnu" ? "Noter quand même" : q.yes;
  return html`<div class="sc-mealcheck" role="alert" data-toast-avoid><span>${q.msg || NO_FOOD}</span>
    ${yes && html`<button type="button" class="sa-link" onClick=${onYes}>${yes}</button>`}</div>`;
}

/**
 * La feuille « Mes repas » : le champ d'abord, « refaire d'un toucher », puis ce qui est noté et les chiffres. Le texte reste tel que
 * l'élève l'a écrit ; un texte sans aliment reconnu se fait confirmer, un texte vide de sens est refusé (EQ-24). Elle dit si le coach
 * voit les repas, et propose de les partager quand il ne les voit pas (EQ-09). `onPast` : « Un repas d'hier ? » (VE-12).
 * Notée, elle se referme ; sauf si le texte parle d'un signe (« rien, j'ai vomi ») : la conduite se lit d'abord.
 * @param {{ me: Client, w: World, plan: TodayPlan, coach?: string|null, onPast?: (() => void)|null, onClose: () => void }} p
 */
export function MealsSheet({ me, w, plan, coach = null, onPast = null, onClose }) {
  const toast = useToast();
  const [text, setText] = useState("");
  const [check, setCheck] = useState(/** @type {MealDoubt|null} */ (null));
  const [asked, setAsked] = useState(""); // « comme hier » pour lequel « Noter » a été touché sans savoir quel repas
  const again = useShare({ w, me, coach: coach || "", unreached: coachUnreached(store.get()) });
  const said = useFieldSaid(me); // « rien, j'ai vomi » : la conduite, comme partout où l'élève écrit (ELV-02)
  const n = plan.nutrition;
  const day = E.daysOf(w, me.id)[plan.date];
  const meals = day && Array.isArray(day.meals) ? day.meals : [];
  const sum = n ? mealsSummary(n, meals.length) : null;
  const tz = E.tzOf(me);
  const redo = E.mealsAgain(w, me.id, Date.now(), { text, typing: true });
  /** Le même repas, d'un toucher : mêmes mots, mêmes chiffres. @param {import("../../lib/types.js").Meal} m */
  const redoMeal = m => {
    const at = Date.now();
    const token = store.update("Repas noté", x => E.logMeal(x, { clientId: me.id, ...E.mealCopy(m, redo.to) }, at));
    if (!token) { toast("Repas impossible à noter. Écris-le avec tes mots.", { tone: "danger" }); return; }
    haptic("ok");
    toast("Repas noté.", { icon: "utensils", undo: () => store.revert(token) });
    onClose();
  };
  /** @param {boolean} [anyway] noter même sans aliment reconnu */
  const add = (anyway = false) => {
    const t = text.trim();
    if (!t) return;
    // « Comme hier midi » : un seul repas, il est noté ; plusieurs, ou aucun, c'est dit juste en dessous.
    if (redo.kind === "comme") { if (redo.sure) redoMeal(redo.list[0].meal); else { haptic("warn"); setAsked(t); } return; }
    const care = !anyway ? said.check(t) : !!said.card;
    const q = mealQuestion(t, !!sum && sum.perMeal !== "rien", anyway);
    if (q) { haptic("warn"); setCheck(q); return; }
    const feeling = E.mealCheck(t).feeling, at = Date.now();
    const token = store.update("Repas noté", x => E.logMeal(x, { clientId: me.id, text: t }, at));
    if (!token) { setCheck({ text: t, status: "vide" }); return; }
    haptic("ok");
    setText("");
    setCheck(null);
    toast(feeling ? `Repas noté. ${NO_GUILT}` : "Repas noté.", { icon: feeling ? "heart" : "utensils", undo: () => store.revert(token) });
    if (!care) onClose();
  };
  const share = () => { if (coach) again.share("nutrition"); };
  // Modes chiffrés : la raison parle de la cible ; qui voit les repas est dit en plus (en « habitudes », la raison le dit).
  const privacy = n && n.shared === false && n.mode !== "habitudes" && coach ? `${coach} ne voit pas tes repas : c'est pour toi.` : "";
  // Téléphone d'un élève invité (EQ-15) : même partagés, les repas ne partent pas d'ici (jamais « Léa voit tes repas »).
  const keptHere = !!coach && !!n && n.shared === true && n.mode === "habitudes" && coachUnreached(store.get());
  const pending = check && check.text === text.trim() ? check : null;
  /** @param {string} id @param {string} label */
  const remove = (id, label) => {
    const at = Date.now();
    const token = store.update("Repas retiré", x => E.removeMeal(x, { clientId: me.id, mealId: id }, at));
    if (!token) return;
    toast(`Repas retiré : ${label}.`, { icon: "trash-2", undo: () => store.revert(token) });
  };
  return html`<${Sheet} open=${true} onClose=${onClose} title="Mes repas">
    <div class="stack" style="--gap:16px">
      <div class="sa-mealadd">
        <${Input} value=${text} onInput=${setText} placeholder="Ex. : poulet, riz, haricots verts" label="Noter un repas" onEnter=${() => add(false)} enterKeyHint="send" maxLength=${300} autoFocus=${true} />
        <${Button} icon="plus" onClick=${() => add(false)} disabled=${!text.trim()}>Noter<//>
      </div>
      <${MealAsk} q=${pending} onYes=${() => add(true)} />
      ${said.card}
      ${!pending && html`<${MealAgain} again=${redo} per=${sum ? sum.perMeal : "rien"} today=${plan.date} tz=${tz} asked=${!!asked && asked === text.trim()} onPick=${redoMeal} />`}
      ${meals.length > 0 && html`<div class="stack" style="--gap:2px"><div class="xs muted">Aujourd'hui</div><div class="list plain sa-meals">
        ${meals.map(m => html`<div class="row" key=${m.id}>
          <span class="grow stack" style="--gap:2px"><span class="title clamp2 wrap-any">${m.label}</span>
            <span class="subline tnum">${mealSubline(m, sum ? sum.perMeal : "rien", tz)}</span></span>
          <${IconButton} icon="trash-2" label=${`Retirer ${m.label}`} onClick=${() => remove(m.id, m.label)} />
        </div>`)}
      </div></div>`}
      ${sum && (sum.lines.length > 0 || sum.bars.length > 0) && html`<div class="stack" style="--gap:10px">
        ${sum.lines.map(l => html`<div class="between" key=${l.label}><span class="small strong">${l.label}</span><span class="small tnum">${l.value}</span></div>`)}
        ${sum.bars.map((b, i) => html`<div class="sa-macro" key=${b.label}>
          <div class="between"><span class="small strong">${b.label}</span><span class="small tnum">${b.value}</span></div>
          <${ProgressBar} value=${b.ratio} tone=${i === 0 ? "accent" : "ok"} label=${b.aria} />
        </div>`)}
        ${sum.note && html`<div class="small sub">${sum.note}</div>`}
      </div>`}
      <div class="stack" style="--gap:6px">
        ${sum && sum.why && html`<div class="xs muted">${keptHere ? "Tes repas, sans chiffres. Ils restent sur ce téléphone (démo)." : sum.why}</div>`}
        ${privacy && html`<div class="xs muted">${privacy}</div>`}
        ${n && n.shared === false && coach && html`<div><button type="button" class="sa-link" onClick=${share}><${Icon} name="eye" size=${16} />Partager avec ${coach}</button></div>`}
        ${onPast && html`<div><button type="button" class="sa-link sh-quiet" onClick=${onPast}><${Icon} name="pencil" size=${16} />Un repas d'hier à noter ou à corriger</button></div>`}
      </div>
    </div>
    ${again.sheet}
  <//>`;
}

/* ================= Ma journée ================= */

/** Le chiffre du jour, un seul, selon le mode choisi par le coach : « 1 240 / 2 100 kcal », « 1 repas noté » ; le reste est dans la feuille. @param {MealsSummary|null} sum @param {number} count */
export function mealsLine(sum, count) {
  if (sum && sum.perMeal === "macros" && sum.bars.length) return sum.bars[0].value;
  const today = sum && sum.lines.find(l => l.label === "Aujourd'hui");
  return today ? today.value : count ? plural(count, "repas noté", "repas notés") : "";
}

/**
 * Ce qui se note chaque jour, en lignes à cocher : les habitudes d'un toucher, les repas et le poids dans leur feuille ; rien de tout
 * cela si le coach n'a rien prévu. Au bout, « Noter quelque chose » : le reste (dictée, douleur, un jour passé…).
 * @param {{ me: Client, w: World, plan: TodayPlan, weigh: boolean, onMeals: () => void, onWeigh: () => void, onNote?: (() => void)|null }} p
 */
export function MyDay({ me, w, plan, weigh, onMeals, onWeigh, onNote }) {
  const toast = useToast();
  const habits = E.habitsOf(me), food = !!plan.nutrition, any = habits.length > 0 || food || weigh;
  if (!any && !onNote) return null;
  const day = E.daysOf(w, me.id)[plan.date];
  const done = (day && day.habits) || {}, meals = day && Array.isArray(day.meals) ? day.meals : [], kilo = day && day.weight;
  const of = habits.length + (food ? 1 : 0) + (weigh ? 1 : 0), ticked = habits.filter(h => done[h]).length, made = ticked + (food && meals.length ? 1 : 0) + (weigh && kilo ? 1 : 0);
  /** L'habitude qu'on vient de cocher : ses points s'envolent (jamais au-delà de ce qui compte dans une journée). */
  const [won, setWon] = useState("");
  /** @param {string} h @param {boolean} v */
  const set = (h, v) => {
    const at = Date.now();
    const token = store.update(v ? "Habitude cochée" : "Habitude décochée", x => E.setHabit(x, { clientId: me.id, habit: h, done: v }, at));
    if (!token) toast("Impossible d'enregistrer.", { tone: "danger" });
    else setWon(v && ticked < E.HABITS_MAX ? h : "");
  };
  /** Une ligne qui ouvre sa feuille. @param {{ title: string, sub: string, on: boolean, onClick: () => void, part: string }} p */
  const opens = ({ title, sub, on, onClick, part }) => html`<button type="button" class=${cx("row sa-habit", on && "on")} aria-haspopup="dialog" data-part=${part} onClick=${() => { haptic("tap"); onClick(); }}>
    <span class="sa-box" aria-hidden="true"><${Icon} name="check" stroke=${3} /></span>
    <span class="grow stack" style="--gap:1px"><span class="title">${title}</span>${sub && html`<span class="subline tnum">${sub}</span>`}</span>
    <${Icon} name="chevron-right" class="chev" />
  </button>`;
  return html`<section class="section" aria-label="Ma journée">
    ${any && html`<div class="section-head"><h2 class="h3">Ma journée</h2>${of > 1 && html`<span class="gm-count"><${StepRing} done=${made} of=${of} size=${26} width=${4} tone="leaf" /><span class="small tnum">${made === of ? "Tout est fait" : `${made} sur ${of}`}</span></span>`}</div>`}
    <div class="list sa-myday">
      ${habits.map(h => html`<button type="button" role="checkbox" aria-checked=${String(!!done[h])} class=${cx("row sa-habit", done[h] && "on")} key=${h}
          onClick=${() => { haptic(done[h] ? "tick" : "success"); set(h, !done[h]); }}>
        <span class="sa-box" aria-hidden="true"><${Icon} name="check" stroke=${3} /></span>
        <span class="grow title wrap-any">${h}</span>
        ${won === h && done[h] && html`<${Fly} n=${E.POINTS.habitude} />`}
      </button>`)}
      ${food && opens({ title: "Mes repas", sub: mealsLine(plan.nutrition ? mealsSummary(plan.nutrition, meals.length) : null, meals.length), on: meals.length > 0, onClick: onMeals, part: "repas" })}
      ${weigh && opens({ title: "Mon poids", sub: kilo ? (E.hidesWeight(me) ? "Noté" : fmtKg(kilo.kg)) : "", on: !!kilo, onClick: onWeigh, part: "pesee" })}
      ${onNote && html`<button type="button" class="row sa-jot" aria-haspopup="dialog" onClick=${onNote}>
        <span class="sa-jot-ico" aria-hidden="true"><${Icon} name="plus" /></span><span class="grow title">Noter quelque chose</span>
      </button>`}
    </div>
  </section>`;
}
