// @ts-check
/* Les deux gestes du passage Safari → app de l'écran d'accueil (iPhone, voir transfer.js) : « Copier mon suivi », dans
   la feuille « Garde Élan sous la main » ouverte dans Safari, et « Coller mon suivi », sur l'accueil de l'app de
   l'écran d'accueil quand elle est encore vide. */
import { html, useEffect, useState } from "../../lib/html.js";
import { Button, Notice, Field, TextArea } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { logError } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { APP_NAME } from "../../config.js";
import { makeTransfer, readPasted, applyTransfer, MAX_PASTE } from "./transfer.js";

/** @typedef {import("./transfer.js").Pasted} Pasted */
const NB = "\u00a0";

/** « 3 photos et notes vocales » @param {number} n */
const mediaWords = n => `${n === 1 ? "Ta photo ou note vocale reste" : `Tes ${n} photos et notes vocales restent`} dans Safari${NB}: elles sont trop lourdes pour passer.`;

/**
 * Bouton « Copier mon suivi ». Le texte est préparé dès l'affichage : le toucher copie aussitôt (Safari n'autorise la
 * copie que pendant le geste). Si la copie est refusée, le texte s'affiche pour une copie à la main.
 */
export function CopySuivi() {
  const [ready, setReady] = useState(/** @type {{ text: string, media: number }|null|'error'} */ (null));
  const [state, setState] = useState(/** @type {'idle'|'copied'|'manual'} */ ("idle"));
  useEffect(() => {
    let alive = true;
    makeTransfer()
      .then(r => { if (alive) setReady({ text: r.text, media: r.who ? r.who.media : 0 }); })
      .catch(e => { logError("transfert-copie", e); if (alive) setReady("error"); });
    return () => { alive = false; };
  }, []);
  const copy = () => {
    if (!ready || ready === "error") return;
    haptic("tap");
    try {
      const p = navigator.clipboard && navigator.clipboard.writeText(ready.text);
      if (!p) { setState("manual"); return; }
      p.then(() => { setState("copied"); haptic("success"); }, () => setState("manual"));
    } catch { setState("manual"); }
  };
  if (ready === "error") return html`<${Notice} tone="danger" icon="triangle-alert">Ton suivi n'a pas pu être lu sur ce téléphone. Réessaie dans un moment${NB}: rien n'est perdu.<//>`;
  const copied = state === "copied";
  return html`<div class="stack transfer-copy" style="--gap:8px">
    <${Button} kind=${copied ? "secondary" : "primary"} size="l" block icon=${copied ? "check" : "copy"} loading=${ready === null} onClick=${copy}>
      ${copied ? "Suivi copié" : "Copier mon suivi"}<//>
    ${copied && html`<p class="small sub" role="status">C'est dans le presse-papiers. Passe aux gestes ci-dessous. Il contient tout ton suivi${NB}: ne le colle que dans ${APP_NAME}.</p>`}
    ${state === "manual" && ready && html`<${Notice} tone="warn" icon="triangle-alert">
      Safari n'a pas pu le copier. Touche le cadre, puis «${NB}Tout sélectionner${NB}» et «${NB}Copier${NB}».<//>
      <textarea class="textarea transfer-code" rows="3" readonly aria-label="Ton suivi à copier" value=${ready.text}
        onFocus=${(/** @type {any} */ e) => e.currentTarget.select()}></textarea>`}
    ${ready && ready.media > 0 && html`<p class="small sub">${mediaWords(ready.media)}</p>`}
  </div>`;
}

/** Ce que le suivi collé ramène, en une phrase. @param {import("./transfer.js").TransferWho} w */
function suiviWords(w) {
  const who = w.first ? `Le suivi de ${w.first}` : "Ton suivi";
  const days = w.days > 0 ? `${NB}: ${w.days} jour${w.days > 1 ? "s" : ""} noté${w.days > 1 ? "s" : ""}` : "";
  return `${who}${w.coach ? `, avec ${w.coach}` : ""}${days}.`;
}

/** Le presse-papiers vidé (au geste « Ouvrir mon suivi ») : le suivi complet n'y traîne pas après usage. */
function forgetClipboard() {
  try { const p = navigator.clipboard && navigator.clipboard.writeText(""); if (p) p.catch(() => { /* refusé : tant pis */ }); } catch { /* rien */ }
}

/**
 * « Coller mon suivi » : l'app de l'écran d'accueil reçoit le suivi copié dans Safari, ou le lien du coach.
 * `stored` : les espaces déjà rangés ici (« demo », « solo ») ; ceux que le suivi contient aussi seront remplacés.
 * @param {{ open: boolean, onClose: () => void, stored?: string[] }} p
 */
export function PasteSheet({ open, onClose, stored = [] }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(/** @type {Pasted|null} */ (null));
  useEffect(() => { if (!open) { setText(""); setRes(null); setBusy(false); } }, [open]);
  /** @param {string} v */
  const check = async v => {
    setBusy(true);
    try { setRes(await readPasted(v, location)); } catch (e) { logError("transfert-collage", e); setRes({ kind: "rien", why: `Ce texte n'a pas pu être relu. Dans Safari, touche à nouveau «${NB}Copier mon suivi${NB}».` }); }
    setBusy(false);
  };
  const paste = async () => {
    haptic("tap");
    /** @type {string} */
    let v;
    try { v = await navigator.clipboard.readText(); } catch {
      setRes({ kind: "rien", why: `Le téléphone n'a pas donné le presse-papiers. Appuie longuement dans le cadre ci-dessous, puis «${NB}Coller${NB}».` });
      return;
    }
    await check(v);
  };
  const go = async () => {
    if (!res || res.kind === "rien") return;
    haptic("tap");
    if (res.kind === "lien") { onClose(); location.assign(res.url); return; }
    forgetClipboard(); // pendant le geste : Safari refuse l'écriture ensuite
    setBusy(true);
    try {
      const path = await applyTransfer(res.transfer);
      haptic("success");
      location.replace(`${location.pathname}${location.search}#${path}`);
      location.reload();
    } catch (e) {
      logError("transfert-rangement", e);
      setBusy(false);
      setRes({ kind: "rien", why: `Le téléphone n'a pas pu ranger ton suivi. Réessaie${NB}: dans Safari, il est toujours là.` });
    }
  };
  const found = res && res.kind !== "rien";
  const replaces = !!res && res.kind === "suivi" && stored.some(ns => !!(/** @type {any} */ (res.transfer.worlds))[ns]);
  return html`<${Sheet} open=${open} onClose=${onClose} title="Retrouver mon suivi">
    ${!found && html`<p class="sub sc-sheet-lead">Dans Safari, tu as touché «${NB}Copier mon suivi${NB}»${NB}? Touche «${NB}Coller${NB}».
      Tu as seulement le lien de ton coach${NB}? Copie-le dans son message (appui long sur le lien, puis «${NB}Copier${NB}»), puis touche «${NB}Coller${NB}».</p>
      <div class="stack" style="--gap:12px">
        <${Button} kind="primary" size="l" block icon="clipboard-list" loading=${busy} onClick=${paste}>Coller<//>
        ${res && res.kind === "rien" && html`<${Notice} tone="warn" icon="triangle-alert">${res.why}<//>`}
        <${Field} label="Ou colle-le ici" hint=${`Appui long dans le cadre, puis «${NB}Coller${NB}».`}>
          <${TextArea} value=${text} onInput=${setText} rows=${3} maxLength=${MAX_PASTE} label="Ton suivi ou le lien de ton coach" />
        <//>
        ${text.trim() && html`<${Button} kind="secondary" block icon="arrow-right" disabled=${busy} onClick=${() => check(text)}>Continuer<//>`}
      </div>`}
    ${res && res.kind === "suivi" && html`<div class="stack" style="--gap:12px">
      <${Notice} tone="ok" icon="circle-check" title="Suivi retrouvé">${suiviWords(res.who)}<//>
      ${res.who.media > 0 && html`<p class="small sub">${mediaWords(res.who.media)}</p>`}
      ${replaces && html`<p class="small sub">Il remplace ce qui est déjà ouvert dans cette app.</p>`}
      <${Button} kind="primary" size="l" block icon="arrow-right" loading=${busy} onClick=${go}>Ouvrir mon suivi<//>
      <${Button} kind="ghost" block disabled=${busy} onClick=${() => setRes(null)}>Ce n'est pas le mien<//>
    </div>`}
    ${res && res.kind === "lien" && html`<div class="stack" style="--gap:12px">
      <${Notice} tone="ok" icon="circle-check" title=${res.coach ? `Le lien de ${res.coach}` : "Le lien de ton coach"}>
        Quelques questions, 2 minutes, pas plus. Tout restera dans cette app.<//>
      <${Button} kind="primary" size="l" block icon="arrow-right" onClick=${go}>Commencer<//>
      <${Button} kind="ghost" block onClick=${() => setRes(null)}>Coller autre chose<//>
    </div>`}
  <//>`;
}
