// @ts-check
/* Cadre des accueils pas à pas (élève invité, solo) : en-tête (retour, progression, chrono), corps qui défile, pied
   avec l'action principale. Une décision par écran ; transition latérale sobre (coupée si l'appareil demande moins
   d'animations, voir styles.css). */
import { html, useEffect, useLayoutEffect, useRef, useState } from "../../lib/html.js";
import { IconButton } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { fmtClock } from "../../lib/dates.js";

/**
 * @param {{ step: number, count: number, dir: number, onBack?: (() => void)|null, backLabel?: string, aside?: any,
 *   footer?: any, center?: boolean, label: string, children?: any }} p
 */
export function FlowFrame({ step, count, dir, onBack, backLabel = "Retour", aside, footer, center, label, children }) {
  const body = useRef(/** @type {HTMLDivElement|null} */ (null));
  // Chaque étape commence en haut (la navigation de l'app fait défiler la fenêtre, pas ce conteneur).
  useLayoutEffect(() => { if (body.current) body.current.scrollTop = 0; }, [step]);
  // Le titre de l'étape reçoit le focus (lecteurs d'écran), sauf si un champ de l'étape l'a déjà pris.
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    const active = document.activeElement;
    if (active && el.contains(active) && active.matches("input, textarea, select")) return;
    const t = /** @type {HTMLElement|null} */ (el.querySelector("[data-flow-title]"));
    try { t?.focus({ preventScroll: true }); } catch { /* rien */ }
  }, [step]);
  return html`<section class="sc-flow" aria-label=${label}>
    <header class="sc-flow-top">
      <div class="sc-flow-side">${onBack ? html`<${IconButton} icon="chevron-left" label=${backLabel} onClick=${onBack} />` : null}</div>
      <div class="sc-flow-progress" role="progressbar" aria-label=${`Étape ${step + 1} sur ${count}`}
          aria-valuemin="1" aria-valuemax=${count} aria-valuenow=${step + 1}>
        ${Array.from({ length: count }, (_, i) => html`<i key=${i} class=${i < step ? "on" : i === step ? "on cur" : ""}></i>`)}
      </div>
      <div class="sc-flow-side r">${aside}</div>
    </header>
    <div class="scroll sc-flow-body" ref=${body}>
      <div key=${step} class=${`sc-step${center ? " center" : ""}${dir < 0 ? " back" : ""}`}>${children}</div>
    </div>
    ${footer && html`<footer class="sc-flow-foot"><div class="sc-flow-foot-in">${footer}</div></footer>`}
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
