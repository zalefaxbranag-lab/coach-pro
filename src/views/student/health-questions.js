// @ts-check
/* Questionnaire santé (7 questions : non, oui, « je ne sais pas » ou « je préfère ne pas répondre »), partagé par l'accueil de l'élève invité,
   l'accueil solo et l'écran Santé. Une seule page qui défile ; aucune réponse n'est cochée d'avance ; après chaque
   réponse, la question suivante sans réponse vient à l'écran. « Je ne sais pas » compte comme un « oui », par
   prudence (ED-22). Sous un « oui » ou un « je ne sais pas » aux os et articulations : « Où ? », plusieurs zones
   possibles, qui deviennent des zones à ménager (ED-07), ou « Je ne sais pas où » (séance prudente, NC-02). Avec un coach, un
   « oui » qui ne lui dit pas assez se précise en une ligne, facultative (« Laquelle ? », `HEALTH_ASK`, RC1-16). Le
   résultat dit, sujet par sujet, ce que ça change vraiment, sans jamais alarmer : feu vert d'un médecin et séances
   douces en attendant (ED-01), zones ménagées, séance prudente, ou « ta séance ne change pas », à qui en parler. */
import { html, useRef, useState } from "../../lib/html.js";
import { HEALTH_QUESTIONS, HEALTH_IDS, HEALTH_ASK, WORDS_MAX, UNSURE, WHERE_UNSURE, isAnswered, healthAdvice, formFlagged } from "../../domain/health.js";
import { CARE_ZONES, zoneLabel, isCareZone } from "../../domain/zones.js";
import { Chip, Input, Notice } from "../../ui/components.js";
import { healthRead, mustCare } from "../../ai/health-read.js";
import { haptic } from "../../lib/haptics.js";
import { NB } from "./settings-words.js";
import { store } from "../../lib/store.js";
import { coachReceives, notReceivedLine } from "./coach-reach.js";
import { HealthSaid } from "./health-said.js";

/** @typedef {import("../../domain/health.js").HealthForm} HealthForm */
/** @typedef {import("../../domain/health.js").HealthChoice} HealthChoice */

/** Espace insécable avant « ? ! : ; » : le point d'interrogation ne part jamais seul à la ligne. @param {string} t */
const nbsp = t => t.replace(/ ([?!:;»])/g, "\u00A0$1").replace(/« /g, "«\u00A0");

/** Nombre de réponses données (oui, non ou « je ne sais pas »). @param {HealthForm|null|undefined} form */
export const answeredCount = form => HEALTH_IDS.filter(id => isAnswered(form?.[id])).length;
/** Les 7 réponses sont-elles données ? @param {HealthForm|null|undefined} form */
export const allAnswered = form => answeredCount(form) === HEALTH_IDS.length;

/** La question qui demande « Où ? ». */
export const ZONE_Q = "os_articulations";
/** Les zones choisies comptent-elles ? Seulement si la réponse aux os et articulations est oui ou « je ne sais pas ». @param {HealthForm|null|undefined} form */
export const zonesAsked = form => !!form && (form[ZONE_Q] === true || form[ZONE_Q] === UNSURE);

/**
 * Amène `el` dans la zone visible de son conteneur qui défile (sans faire bouger l'écran autour).
 * @param {Element|null} el
 */
export function bringIntoView(el) {
  if (!el || typeof window === "undefined") return;
  const box = /** @type {HTMLElement|null} */ (el.closest(".scroll, .sheet-body"));
  if (!box) return;
  const b = box.getBoundingClientRect(), r = el.getBoundingClientRect();
  if (r.top >= b.top + 8 && r.bottom <= b.bottom - 8) return;
  const reduce = !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const top = box.scrollTop + (r.top - b.top) - Math.min(96, b.height * 0.18);
  box.scrollTo({ top: Math.max(0, top), behavior: reduce ? "auto" : "smooth" });
}

/**
 * « Où ? » d'après le formulaire et ce qui est coché dessous (la même règle que `jointWhere` pour la santé
 * enregistrée) : une zone au moins, « Je ne sais pas où », ou rien ; null si la question des os n'est pas à « oui ».
 * @param {HealthForm|null|undefined} form @param {string[]} [zones] zones cochées (`WHERE_UNSURE` : « Je ne sais pas où »)
 * @returns {'zones'|'nsp'|'sans-zone'|null}
 */
export function whereOf(form, zones = []) {
  if (!zonesAsked(form)) return null;
  if (zones.some(isCareZone)) return "zones";
  return zones.includes(WHERE_UNSURE) ? "nsp" : "sans-zone";
}

/**
 * Lignes « ce que ça change » d'un formulaire (ou des réponses enregistrées remises en formulaire) : conseils par
 * sujet (os et articulations : selon « Où ? »), puis ce que le coach en fait. Vide si tout est « non ».
 * @param {HealthForm|null|undefined} form @param {string|null} coach @param {string[]} [zones]
 * @param {{ ids: string[], lead?: boolean }|null} [done] ce que « J'en ai parlé » couvre déjà
 */
export function adviceLines(form, coach, zones = [], done = null) {
  const where = whereOf(form, zones) || "sans-zone";
  const names = zones.filter(isCareZone).map(id => zoneLabel(id).toLowerCase());
  const a = healthAdvice(form, coach, where, names, done);
  if (!a.yes.length && !a.unsure.length) return [];
  const lines = [...a.lines];
  // « {coach} le verra » seulement s'il reçoit ce qui est noté ici (EQ-15) ; sinon, la phrase honnête.
  const w = store.has() ? store.get() : null;
  if (coach) lines.push(!w || coachReceives(w) ? `${coach} le verra dans ton suivi et adaptera ton programme.` : notReceivedLine(w, coach) || `${coach} le verra dans ton suivi et adaptera ton programme.`);
  lines.push("Ce questionnaire n'est pas un avis médical.");
  return lines;
}

/**
 * Le résultat en clair, sujet par sujet (« oui » ou « je ne sais pas » à au moins une question).
 * @param {{ form: HealthForm|null|undefined, coach: string|null, zones?: string[], title?: string, done?: { ids: string[], lead?: boolean }|null }} props
 */
export function HealthAdvice({ form, coach, zones = [], title = "Ce que ça change", done = null }) {
  const lines = adviceLines(form, coach, zones, done);
  if (!lines.length) return null;
  return html`<${Notice} tone="info" icon="info" title=${title}>
    <ul class="sc-hq-advice">${lines.map((l, i) => html`<li key=${i}>${nbsp(l)}</li>`)}</ul>
  <//>`;
}

/**
 * La précision d'un « oui » : une ligne, jamais obligatoire. Ses mots parlent d'un signe grave (« vertiges ») : la conduite, dessous,
 * comme partout où l'élève écrit ; un proche (« mon père, un infarctus ») est une réponse, pas un signe.
 * @param {{ id: string, me?: import("../../lib/types.js").Client|null, value: string, onInput: (v: string) => void }} p
 */
function MoreWords({ id, me, value, onInput }) {
  const { ask, eg } = HEALTH_ASK[id], read = me && value ? healthRead(value) : null;
  return html`<div class="sc-hq-where" data-more=${id}>
    <div class="sc-hq-where-t">${ask} <span class="muted">Facultatif</span></div>
    <${Input} value=${value} onInput=${onInput} maxLength=${WORDS_MAX} label=${`${ask} Facultatif`} placeholder=${`Par exemple${NB}: ${eg}`} enterKeyHint="done" />
    ${read && read.kind !== "proche" && mustCare(read) && html`<div class="sa-said" role="status"><${HealthSaid} key=${read.kind} me=${me} text=${value} read=${read} quiet=${true} /></div>`}
  </div>`;
}

/** Les trois réponses, dans l'ordre d'affichage. @type {{ v: HealthChoice, label: string }[]} */
const CHOICES = [{ v: false, label: "Non" }, { v: true, label: "Oui" }, { v: UNSURE, label: "Je ne sais pas" }];
/** La question la plus intime a sa sortie sous les yeux : « Je préfère ne pas répondre », gardé comme « Je ne sais pas » (EL1-19). Pour les
 * autres, l'introduction le dit. */
const PRIVATE_Q = "grossesse";

/**
 * @param {{ form: HealthForm, onChange: (next: HealthForm) => void, coach: string|null, okText?: string,
 *   idPrefix?: string, zones?: string[], onZones?: (next: string[]) => void, me?: import("../../lib/types.js").Client|null,
 *   words?: Record<string, string>, onWords?: (next: Record<string, string>) => void }} props
 *   coach : prénom du coach (null en solo) ; zones/onZones : « Où ? » sous la question des os et articulations ; words/onWords : ses
 *   précisions, que son coach lira (`me` : qui écrit). Sans coach, personne ne les lirait : rien à remplir.
 */
export function HealthQuestions({ form, onChange, coach, okText, idPrefix = "hq", zones = [], onZones, me = null, words = {}, onWords }) {
  const root = useRef(/** @type {HTMLDivElement|null} */ (null));
  const [quiet, setQuiet] = useState(false);
  const done = allAnswered(form);
  const flagged = formFlagged(form);
  /** Cette réponse se précise-t-elle ? @param {string} id @param {unknown} v */
  const asks = (id, v) => v === true && !!coach && !!onWords && !!HEALTH_ASK[id];
  /** @param {string} sel */
  const show = sel => setTimeout(() => bringIntoView(root.current?.querySelector(sel) || null), 60);
  /** @param {string} id @param {HealthChoice} v @param {boolean} [mute] touché sur « Je préfère ne pas répondre » */
  const answer = (id, v, mute = false) => {
    haptic("tick");
    if (id === PRIVATE_Q) setQuiet(mute);
    const next = { ...form, [id]: v };
    onChange(next);
    // « Où ? » vient juste sous la question : on le montre avant de passer à la suite.
    if (id === ZONE_Q && onZones && zonesAsked(next)) { show(`[data-zones="${idPrefix}"]`); return; }
    if (asks(id, v)) { show(`[data-more="${id}"]`); return; }
    const i = HEALTH_IDS.indexOf(id);
    const nextId = HEALTH_IDS.find((q, j) => j > i && !isAnswered(next[q])) || HEALTH_IDS.find(q => !isAnswered(next[q]));
    // Après le rendu : la prochaine question sans réponse, ou le résultat.
    show(nextId ? `[data-q="${nextId}"]` : ".sc-hq-result");
  };
  /** « Je ne sais pas où » et les zones s'excluent : choisir l'un retire l'autre (le résultat dit aussitôt ce que
   * la séance fait). @param {string} z */
  const toggleZone = z => {
    if (!onZones) return;
    haptic("tick");
    if (z === WHERE_UNSURE) onZones(zones.includes(z) ? [] : [WHERE_UNSURE]);
    else onZones(zones.includes(z) ? zones.filter(x => x !== z) : [...zones.filter(x => x !== WHERE_UNSURE), z]);
  };
  return html`<div class="sc-hq-list" ref=${root}>
    ${HEALTH_QUESTIONS.map((q, i) => {
      const v = form[q.id];
      const tid = `${idPrefix}-${q.id}`;
      const where = q.id === ZONE_Q && !!onZones && zonesAsked(form);
      const own = q.id === PRIVATE_Q, mute = own && quiet && v === UNSURE;
      return html`<div class=${`sc-hq${isAnswered(v) ? " done" : ""}`} key=${q.id} data-q=${q.id} role="group" aria-labelledby=${tid}>
        <div class="sc-hq-q">
          <span class="sc-hq-n" aria-hidden="true">${i + 1}</span>
          <div class="grow stack" style="--gap:3px">
            <div class="sc-hq-t" id=${tid}>${nbsp(q.text)}</div>
            ${q.hint && html`<div class="sc-hq-h">${nbsp(q.hint)}</div>`}
          </div>
        </div>
        <div class="sc-yn-row three">
          ${CHOICES.map(c => html`<button type="button" key=${String(c.v)} class=${`sc-yn${c.v === UNSURE ? " nsp" : ""}`}
            aria-pressed=${String(v === c.v && !mute)} onClick=${() => answer(q.id, c.v)}>${c.label}</button>`)}
          ${own && html`<button type="button" key="prive" class="sc-yn nsp wide" aria-pressed=${String(mute)} onClick=${() => answer(q.id, UNSURE, true)}>Je préfère ne pas répondre</button>`}
        </div>
        ${mute && coach && coachReceives(store.has() ? store.get() : null) && html`<div class="sc-hq-h" role="status">${coach} lira «${NB}Ne sait pas${NB}».</div>`}
        ${where && html`<div class="sc-hq-where" data-zones=${idPrefix}>
          <div class="sc-hq-where-t">Où${NB}? <span class="muted">Plusieurs choix possibles</span></div>
          <div class="sc-chip-wrap" role="group" aria-label="Zones à ménager">
            ${CARE_ZONES.map(z => html`<${Chip} key=${z.id} pressed=${zones.includes(z.id)} onClick=${() => toggleZone(z.id)}>${z.label}<//>`)}
            <${Chip} key="nsp" pressed=${zones.includes(WHERE_UNSURE)} onClick=${() => toggleZone(WHERE_UNSURE)}>Je ne sais pas où<//>
          </div>
        </div>`}
        ${asks(q.id, v) && onWords && html`<${MoreWords} key="mots" id=${q.id} me=${me} value=${words[q.id] || ""} onInput=${(/** @type {string} */ t) => onWords({ ...words, [q.id]: t })} />`}
      </div>`;
    })}
    <div class="sc-hq-result" aria-live="polite">
      ${done && flagged && html`<${HealthAdvice} form=${form} coach=${coach} zones=${zones} />`}
      ${done && !flagged && okText && html`<${Notice} tone="ok">${okText}<//>`}
    </div>
  </div>`;
}
