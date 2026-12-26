// @ts-check
/* « Élan · version … », tout en bas de « Moi ». Un toucher dit si l'app est à jour (et la recharge), et si elle prend tout l'écran de ce
   téléphone : la page à envoyer en capture quand l'affichage cloche, elle porte ses mesures. */
import { html, useEffect, useState } from "../../lib/html.js";
import { APP_NAME, VERSION } from "../../config.js";
import { calendarKey, fmtDayRel, fmtTime, phoneTz } from "../../lib/dates.js";
import { applyNow, checkUpdate, shippedAt } from "../../lib/update-ask.js";
import { measureScreen } from "../../ui/screen-size.js";
import { Button, List, Row } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";

/** @typedef {{ icon: string, tone: string, title: string, sub?: string }} Said */

/** Où en est la version (pur). `at` : quand elle a été mise en ligne ; 0, on ne sait pas. @param {'prete'|'a-jour'|'inconnu'|null} state @param {number} at @param {number} now @param {string} [tz] @returns {Said} */
export function updateSaid(state, at, now, tz = "Europe/Paris") {
  const sub = at > 0 ? `Mise en ligne ${fmtDayRel(calendarKey(at, tz), calendarKey(now, tz))} à ${fmtTime(at, tz)}` : "";
  if (state === "prete") return { icon: "rotate-ccw", tone: "accent", title: "Nouvelle version prête", sub: "Touche « Recharger » : rien ne se perd." };
  if (state === "a-jour") return { icon: "circle-check", tone: "leaf", title: "Tu as la dernière version", sub };
  if (state === "inconnu") return { icon: "wifi-off", tone: "neutral", title: "Impossible de vérifier ici", sub: sub || "Réessaie avec Internet." };
  return { icon: "rotate-ccw", tone: "neutral", title: "Je regarde s'il y a plus récent…", sub };
}

/** Ce que l'app prend de l'écran (pur). Sans marge en haut, le téléphone garde sa barre d'état à lui : rien à reprocher. @param {import("../../ui/screen-size.js").ScreenAt} m @returns {Said} */
export function screenSaid(m) {
  if (!m.icon) return { icon: "smartphone", tone: "neutral", title: "Ouverte dans le navigateur", sub: "Ouverte depuis son icône, l'app prend tout l'écran." };
  const gap = m.upright && m.top >= 20 ? m.screen[1] - m.app : 0;
  if (gap > 2) return { icon: "triangle-alert", tone: "warn", title: "Il reste une bande vide en bas", sub: "Ferme l'app complètement, puis rouvre-la." };
  return m.upright && m.top >= 20 ? { icon: "circle-check", tone: "leaf", title: "L'app prend tout l'écran", sub: "Ouverte depuis son icône" }
    : { icon: "smartphone", tone: "neutral", title: "Ouverte depuis son icône" };
}
/** « Écran 393 × 852, app 393 × 852, marges 59 et 34 » @param {import("../../ui/screen-size.js").ScreenAt} m */
export const measuresSaid = m => `Écran ${m.screen.join(" × ")}, page ${m.view.join(" × ")}, app ${m.app}, marges ${m.top} et ${m.bottom}`;

/** @param {{ onClose: () => void }} p */
function VersionSheet({ onClose }) {
  const [state, setState] = useState(/** @type {'prete'|'a-jour'|'inconnu'|null} */ (null)), [at, setAt] = useState(0), [going, setGoing] = useState(false);
  const [m] = useState(measureScreen);
  useEffect(() => {
    let on = true;
    shippedAt().then(t => { if (on) setAt(t); });
    checkUpdate().then(s => { if (on) setState(s); });
    return () => { on = false; };
  }, []);
  const said = [updateSaid(state, at, Date.now(), phoneTz()), screenSaid(m)];
  return html`<${Sheet} open=${true} onClose=${onClose} title=${`${APP_NAME} sur cet appareil`}
      footer=${state === "prete" ? html`<${Button} block kind="primary" icon="rotate-ccw" disabled=${going} onClick=${() => { setGoing(true); applyNow(); }}>Recharger<//>` : null}>
    <div class="wrap-rows" role="status"><${List}>${said.map((s, i) => html`<${Row} key=${i} icon=${s.icon} tone=${s.tone} title=${s.title} sub=${s.sub} />`)}<//></div>
    <p class="small muted tnum" style="margin:14px 4px 0">Version ${VERSION}. ${measuresSaid(m)}.</p>
  <//>`;
}

/** La ligne, et sa feuille. @param {{ class: string, note?: string }} p  note : ce qui suit la version (« · démo ») */
export function VersionLine({ class: cls, note = "" }) {
  const [open, setOpen] = useState(false);
  return html`<button type="button" class=${cls} aria-haspopup="dialog" onClick=${() => setOpen(true)}>${APP_NAME} · version ${VERSION}${note}</button>
    ${open && html`<${VersionSheet} onClose=${() => setOpen(false)} />`}`;
}
