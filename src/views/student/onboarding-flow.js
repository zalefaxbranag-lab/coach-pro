// @ts-check
/* Cadre des accueils pas à pas (élève invité, solo) : en-tête (retour, progression, chrono en présentation), corps qui
   défile, pied avec l'action principale. Une décision par écran ; transition latérale sobre (coupée si l'appareil
   demande moins d'animations, voir styles.css).
   Double tap (ED-03) : juste après un changement d'étape, les touchers sont ignorés un court instant (`hold`) ; le
   bouton du bas ne bouge pas d'une étape à l'autre, un deuxième tap validerait sinon l'étape suivante sans l'avoir vue. */
import { html, useEffect, useLayoutEffect, useRef, useState } from "../../lib/html.js";
import { Button, IconButton } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { fmtClock } from "../../lib/dates.js";

/** Touchers ignorés après un changement d'étape (ms) : plus long qu'un double ou triple tap, trop court pour se voir. */
export const HOLD_MS = 550;

/**
 * @param {{ step: number, count: number, dir: number, onBack?: (() => void)|null, backLabel?: string, aside?: any,
 *   footer?: any, center?: boolean, label: string, hold?: number, children?: any }} p
 *   hold : durée (ms) pendant laquelle les touchers sont ignorés après chaque changement d'étape.
 */
export function FlowFrame({ step, count, dir, onBack, backLabel = "Retour", aside, footer, center, label, hold = HOLD_MS, children }) {
  const body = useRef(/** @type {HTMLDivElement|null} */ (null));
  const until = useRef(0);
  const [held, setHeld] = useState(true);
  // Chaque étape commence en haut (la navigation de l'app fait défiler la fenêtre, pas ce conteneur), et les touchers
  // attendent `hold` ms : l'étape est marquée indisponible le temps de la voir (aria-disabled), puis tout répond.
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = 0;
    until.current = Date.now() + hold;
    setHeld(true);
    const t = setTimeout(() => setHeld(false), hold);
    return () => clearTimeout(t);
  }, [step]);
  // Le titre de l'étape reçoit le focus (lecteurs d'écran), sauf si un champ de l'étape l'a déjà pris.
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    const active = document.activeElement;
    if (active && el.contains(active) && active.matches("input, textarea, select")) return;
    const t = /** @type {HTMLElement|null} */ (el.querySelector("[data-flow-title]"));
    try { t?.focus({ preventScroll: true }); } catch { /* rien */ }
  }, [step]);
  /** Toucher arrivé trop tôt après le changement d'étape : il visait l'étape d'avant, on l'ignore. @param {Event} e */
  const swallow = e => { if (Date.now() < until.current) { e.preventDefault(); e.stopPropagation(); } };
  return html`<section class="sc-flow" aria-label=${label} aria-disabled=${held ? "true" : undefined} onClickCapture=${swallow}>
    <header class="sc-flow-top">
      <div class="sc-flow-side">${onBack ? html`<${IconButton} icon="chevron-left" label=${backLabel} onClick=${onBack} class="touch" />` : null}</div>
      <div class="sc-flow-progress" role="progressbar" aria-label=${`Étape ${step + 1} sur ${count}`}
          aria-valuemin="1" aria-valuemax=${count} aria-valuenow=${step + 1}>
        ${Array.from({ length: count }, (_, i) => html`<i key=${i} class=${i < step ? "on" : i === step ? "on cur" : ""}></i>`)}
      </div>
      <div class="sc-flow-side r">${aside}</div>
    </header>
    <div class="scroll sc-flow-body" ref=${body}>
      <div key=${step} class=${`sc-step${center ? " center" : ""}${dir < 0 ? " back" : ""}`}>${children}</div>
    </div>
    ${footer && html`<footer class="sc-flow-foot" data-toast-clear><div class="sc-flow-foot-in">${footer}</div></footer>`}
  </section>`;
}

/** Chrono discret (temps écoulé depuis `start`) ; seul ce petit composant se redessine chaque seconde.
 * @param {{ start: number }} p */
export function Chrono({ start }) {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick(x => x + 1), 1000); return () => clearInterval(t); }, []);
  const s = Math.max(0, Math.floor((Date.now() - start) / 1000));
  return html`<span class="sc-chrono" title="Temps écoulé depuis l'ouverture" aria-hidden="true"><${Icon} name="clock" />${fmtClock(s)}</span>`;
}

/**
 * Titre d'étape (h1, reçoit le focus à chaque étape).
 * @param {{ children?: any, class?: string }} p
 */
export function StepTitle({ children, class: extra }) {
  return html`<h1 class=${`h1 sc-title${extra ? ` ${extra}` : ""}`} tabindex="-1" data-flow-title>${children}</h1>`;
}

/**
 * Grande option à choisir (objectif, expérience, rythme, matériel). `aria-pressed` porte l'état.
 * @param {{ pressed: boolean, onClick: () => void, icon?: string, title: any, sub?: any, lead?: any }} p
 */
export function BigChoice({ pressed, onClick, icon, title, sub, lead }) {
  return html`<button type="button" class="sc-big" aria-pressed=${String(pressed)} onClick=${onClick}>
    ${lead ?? (icon && html`<span class="sc-big-ico" aria-hidden="true"><${Icon} name=${icon} /></span>`)}
    <span class="grow stack" style="--gap:2px">
      <span class="sc-big-t">${title}</span>
      ${sub && html`<span class="sc-big-s">${sub}</span>`}
    </span>
    <span class="sc-big-mark" aria-hidden="true"><${Icon} name="check" /></span>
  </button>`;
}

/**
 * Bouton du bas quand il manque encore des réponses (ED-23) : lisible (texte foncé sur gris, pas un bouton pâle qui
 * a l'air cassé), il dit ce qui manque, et un toucher amène à ce qui manque (`onShow`) au lieu de ne rien faire.
 * @param {{ children?: any, onShow: () => void }} p
 */
export function PendingButton({ children, onShow }) {
  return html`<${Button} kind="primary" size="l" block class="pending" onClick=${onShow}>${children}<//>`;
}

/**
 * Amène `el` à l'écran dans son conteneur qui défile, lui donne le focus (sans faire sauter l'écran) et le signale
 * d'un halo bref. Rien si `el` est absent.
 * @param {HTMLElement|null} el @param {HTMLElement|null} [focus] élément à qui donner le focus (par défaut `el`)
 */
export function pointTo(el, focus = el) {
  if (!el || typeof window === "undefined") return;
  const box = /** @type {HTMLElement|null} */ (el.closest(".scroll"));
  const reduce = !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (box) {
    const b = box.getBoundingClientRect(), r = el.getBoundingClientRect();
    const top = box.scrollTop + (r.top - b.top) - Math.min(96, b.height * 0.18);
    box.scrollTo({ top: Math.max(0, top), behavior: reduce ? "auto" : "smooth" });
  }
  try { focus?.focus({ preventScroll: true }); } catch { /* rien */ }
  el.classList.remove("attn");
  void el.offsetWidth; // relance le halo si on touche deux fois
  el.classList.add("attn");
  setTimeout(() => el.classList.remove("attn"), 1400);
}
