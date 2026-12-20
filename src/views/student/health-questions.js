// @ts-check
/* Questionnaire santé (7 questions oui/non), partagé par l'accueil de l'élève invité, l'accueil solo et l'écran
   Santé. Une seule page qui défile ; aucune réponse n'est cochée d'avance ; après chaque réponse, la question
   suivante sans réponse vient à l'écran. Un « oui » affiche un message calme, jamais alarmant. */
import { html, useRef } from "../../lib/html.js";
import { HEALTH_QUESTIONS, HEALTH_IDS, isFlagged } from "../../domain/health.js";
import { Notice } from "../../ui/components.js";
import { haptic } from "../../lib/haptics.js";

/** Espace insécable avant « ? ! : ; » : le point d'interrogation ne part jamais seul à la ligne. @param {string} t */
const nbsp = t => t.replace(/ ([?!:;»])/g, "\u00A0$1").replace(/« /g, "«\u00A0");

/** Nombre de réponses données. @param {Record<string, boolean>|null|undefined} answers */
export const answeredCount = answers => HEALTH_IDS.filter(id => typeof answers?.[id] === "boolean").length;
/** Les 7 réponses sont-elles données ? @param {Record<string, boolean>|null|undefined} answers */
export const allAnswered = answers => answeredCount(answers) === HEALTH_IDS.length;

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
 * @param {{ answers: Record<string, boolean>, onChange: (next: Record<string, boolean>) => void,
 *   flaggedText: string, okText?: string, idPrefix?: string }} props
 */
export function HealthQuestions({ answers, onChange, flaggedText, okText, idPrefix = "hq" }) {
  const root = useRef(/** @type {HTMLDivElement|null} */ (null));
  const done = allAnswered(answers);
  const flagged = isFlagged(answers);
  /** @param {string} id @param {boolean} v */
  const answer = (id, v) => {
    haptic("tick");
    const next = { ...answers, [id]: v };
    onChange(next);
    const i = HEALTH_IDS.indexOf(id);
    const nextId = HEALTH_IDS.find((q, j) => j > i && typeof next[q] !== "boolean") || HEALTH_IDS.find(q => typeof next[q] !== "boolean");
    // Après le rendu : la prochaine question sans réponse, ou le résultat.
    setTimeout(() => {
      const el = root.current?.querySelector(nextId ? `[data-q="${nextId}"]` : ".sc-hq-result") || null;
      bringIntoView(el);
    }, 60);
  };
  return html`<div class="sc-hq-list" ref=${root}>
    ${HEALTH_QUESTIONS.map((q, i) => {
      const v = answers[q.id];
      const tid = `${idPrefix}-${q.id}`;
      return html`<div class=${`sc-hq${typeof v === "boolean" ? " done" : ""}`} key=${q.id} data-q=${q.id} role="group" aria-labelledby=${tid}>
        <div class="sc-hq-q">
          <span class="sc-hq-n" aria-hidden="true">${i + 1}</span>
          <div class="grow stack" style="--gap:3px">
            <div class="sc-hq-t" id=${tid}>${nbsp(q.text)}</div>
            ${q.hint && html`<div class="sc-hq-h">${nbsp(q.hint)}</div>`}
          </div>
        </div>
        <div class="sc-yn-row">
          <button type="button" class="sc-yn" aria-pressed=${String(v === false)} onClick=${() => answer(q.id, false)}>Non</button>
          <button type="button" class="sc-yn" aria-pressed=${String(v === true)} onClick=${() => answer(q.id, true)}>Oui</button>
        </div>
      </div>`;
    })}
    <div class="sc-hq-result" aria-live="polite">
      ${done && flagged && html`<${Notice} tone="info" icon="info">${flaggedText}<//>`}
      ${done && !flagged && okText && html`<${Notice} tone="ok">${okText}<//>`}
    </div>
  </div>`;
}
