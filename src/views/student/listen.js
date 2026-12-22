// @ts-check
/* Après l'écran d'écoute (3114) ouvert depuis la dictée ou l'assistant (E5-07). Avant, l'accueil réclamait de noter ces mots-là :
   « Ta dictée n'est pas encore notée « je veux mourir » · Reprendre · Écarter », lisible par qui prend le téléphone. Les mots ne
   sont plus gardés nulle part ; pendant un jour, Aujourd'hui garde seulement la porte ouverte. Rien n'est enregistré dans l'espace
   de l'élève, rien n'arrive au coach : une heure, sur ce téléphone. Dite au coach (« Oui, préviens… »), l'alerte a sa carte. */
import { html, useState } from "../../lib/html.js";
import { LS_PREFIX } from "../../config.js";
import { haptic } from "../../lib/haptics.js";
import { STOP_SCREEN } from "../../ai/safety.js";
import { healthRead } from "../../ai/health-read.js";
import { Button } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import * as E from "../../engine/index.js";

const NB = "\u00a0";
const KEEP = 24 * 3600 * 1000;

const put = (/** @type {string} */ id, /** @type {number} */ v) => { try { localStorage.setItem(`${LS_PREFIX}ecoute.${id}`, String(v)); } catch { /* sans stockage : pas de carte, l'écran a tout dit */ } };
/** L'écran d'écoute vient de s'afficher pour cet élève. @param {string} clientId @param {number} [at] */
export const heardDark = (clientId, at = Date.now()) => put(clientId, at);
/** « Masquer », pour un jour aussi. @param {string} clientId @param {number} [at] */
export const closeListen = (clientId, at = Date.now()) => put(clientId, -at);
/** Un jour, puis plus rien. @param {string} clientId @param {number} now @returns {"ouverte"|"masquee"|""} */
export function listenState(clientId, now) {
  let v = 0;
  try { v = Number(localStorage.getItem(`${LS_PREFIX}ecoute.${clientId}`)) || 0; } catch { v = 0; }
  const ago = now - Math.abs(v);
  return v && ago > -60000 && ago < KEEP ? (v > 0 ? "ouverte" : "masquee") : "";
}
/** Un texte écrit mais jamais envoyé qui dit ces mots-là : l'accueil ne le répète pas, il ouvre la porte. @param {string} text */
export const darkText = text => { const r = healthRead(text); return !!r && r.kind === "danger" && r.danger === "idees_noires"; };

/**
 * Le texte sans les morceaux qui portent un signe grave : ce qui reste à noter (« J'ai fait ma séance, mais je veux mourir. » →
 * « J'ai fait ma séance »). "" quand rien d'autre n'est dit, ou quand le reste inquiète encore.
 * @param {string} text @param {import("../../ai/health-read.js").Mother} [mother] enceinte, ou après un accouchement (`E.isMother`) @returns {string}
 */
export function withoutGrave(text, mother) {
  const grave = (/** @type {string} */ t) => { const r = healthRead(t, mother); return !!r && r.kind === "danger"; };
  const bits = String(text || "").match(/[^.!?…\n,;]+[.!?…\n,;]*\s*/g) || [];
  const kept = bits.flatMap(b => b.split(/(?<=\s)(?=(?:mais|et|puis|sauf que|par contre)\s)/i)).filter(b => !grave(b));
  const rest = kept.join("").replace(/^(?:(?:mais|et|puis|sauf que|par contre)\s+)+/i, "").replace(/(?:[\s,;]|\s(?:mais|et|puis))+$/i, "").trim();
  return rest.length > 2 && rest !== text.trim() && !grave(rest) ? rest : "";
}

/**
 * La carte : une phrase, le 3114, « Masquer ». Rien quand l'alerte du jour (dite au coach) dit déjà les numéros.
 * @param {{ me: import("../../lib/types.js").Client, w: import("../../lib/types.js").World, now: number, dark?: boolean }} p dark : un texte écrit ici, pas encore envoyé, dit ces mots-là
 */
export function ListenCard({ me, w, now, dark = false }) {
  const [, again] = useState(0);
  const st = listenState(me.id, Math.max(now, Date.now()));
  if (st !== "ouverte" && !(dark && !st)) return null;
  if (E.activeAlertsOf(E.daysOf(w, me.id)[E.todayOf(me, now)]).some(a => a.kind === "idees_noires")) return null;
  const n = STOP_SCREEN.prevention;
  return html`<section class="sa-dictwait sa-listen" aria-labelledby="sa-listen-t">
    <div class="hstack" style="--gap:12px">
      <span class="tile" aria-hidden="true"><${Icon} name="message-circle" /></span>
      <span class="grow stack" style="--gap:2px"><span class="strong" id="sa-listen-t">Envie d'en parler${NB}?</span>
        <span class="small sub">Au ${n.number}, quelqu'un t'écoute, jour et nuit. C'est gratuit.</span></span>
    </div>
    <div class="sa-dictwait-act">
      <a class="btn secondary s" href=${n.href}><${Icon} name="phone" />Appeler le ${n.number}</a>
      <${Button} kind="ghost" size="s" icon="x" onClick=${() => { closeListen(me.id); haptic("tick"); again(k => k + 1); }}>Masquer<//>
    </div>
  </section>`;
}
