// @ts-check
/* Un « écran » = la coquille d'un espace (app entière, ou un volet du mode présentation). Il porte ses propres
   toasts, sa boîte de confirmation et l'écran d'arrêt de sécurité, pour que tout reste dans son cadre.
   Les vues utilisent : useToast(), useConfirm(), useStopScreen(). */
import { html, createContext, useContext, useState, useMemo, useRef, useEffect } from "../lib/html.js";
import { Icon } from "./icons.js";
import { Sheet } from "./sheet.js";
import { haptic } from "../lib/haptics.js";
import { stopScreenFor } from "../ai/safety.js";

/** @typedef {{ tone?: 'ok'|'danger'|'info', icon?: string, duration?: number,
 *   action?: {label: string, onClick: () => any}, undo?: () => any }} ToastOpts */
/** @typedef {{ title: string, text?: string, confirmLabel?: string, cancelLabel?: string, danger?: boolean }} ConfirmOpts */
/** @typedef {'coeur'|'malaise'|'respiration'|'idees_noires'|'autre'} StopKind */
/** @typedef {{ toast: (text: string, opts?: ToastOpts) => string, dismiss: (id: string) => void,
 *   confirm: (opts: ConfirmOpts) => Promise<boolean>, stop: (kind?: StopKind) => void }} ScreenApi */

/** @type {any} */
const Ctx = createContext(null);

/** Repli hors écran (tests) : rien ne casse. @type {ScreenApi} */
const fallback = {
  toast: () => "", dismiss: () => {},
  confirm: async opts => (typeof confirm === "function" ? confirm(opts.title) : false),
  stop: () => {},
};

/** @param {{ class?: string, noTabs?: boolean, children?: any }} props */
export function Screen({ class: cls = "", noTabs = false, children }) {
  const [toasts, setToasts] = useState(/** @type {(ToastOpts & {id: string, text: string})[]} */ ([]));
  const [dialog, setDialog] = useState(/** @type {(ConfirmOpts & {resolve: (v: boolean) => void})|null} */ (null));
  const [stop, setStop] = useState(/** @type {StopKind|null} */ (null));
  const timers = useRef(new Map());
  /** @type {ScreenApi} */
  const api = useMemo(() => {
    /** @type {ScreenApi} */
    const a = {
      toast(text, opts = {}) {
        const id = Math.random().toString(36).slice(2, 10);
        const actionable = (/** @type {ToastOpts} */ t) => !!(t.undo || t.action);
        setToasts(list => {
          // Un seul « Annuler » (ou action) à la fois : le plus récent. Au plus deux toasts à l'écran.
          const keep = (actionable(opts) ? list.filter(t => !actionable(t)) : list).slice(-1);
          for (const t of list) if (!keep.includes(t)) { clearTimeout(timers.current.get(t.id)); timers.current.delete(t.id); }
          return [...keep, { id, text, ...opts }];
        });
        const ms = opts.duration ?? (actionable(opts) ? 6500 : 3600);
        timers.current.set(id, setTimeout(() => a.dismiss(id), ms));
        return id;
      },
      dismiss(id) {
        clearTimeout(timers.current.get(id)); timers.current.delete(id);
        setToasts(list => list.filter(t => t.id !== id));
      },
      confirm(opts) { return new Promise(resolve => setDialog({ ...opts, resolve })); },
      stop(kind = "autre") { haptic("warn"); setStop(kind); },
    };
    return a;
  }, []);
  useEffect(() => () => { for (const t of timers.current.values()) clearTimeout(t); }, []);
  /** @param {boolean} v */
  const close = v => { dialog?.resolve(v); setDialog(null); };
  return html`<div class=${`screen${noTabs ? " no-tabs" : ""}${cls ? ` ${cls}` : ""}`}>
    <${Ctx.Provider} value=${api}>${children}<//>
    <div class="toasts" role="status" aria-live="polite">
      ${toasts.map(t => html`<${ToastView} key=${t.id} t=${t} api=${api} />`)}
    </div>
    <${Sheet} open=${!!dialog} onClose=${() => close(false)} title=${dialog?.title || ""}
      footer=${dialog && html`
        <button type="button" class="btn secondary" onClick=${() => close(false)}>${dialog.cancelLabel || "Annuler"}</button>
        <button type="button" class=${`btn ${dialog.danger ? "danger" : "primary"}`} onClick=${() => close(true)}>${dialog.confirmLabel || "Confirmer"}</button>`}>
      ${dialog?.text && html`<p class="sub" style="margin:0 0 4px">${dialog.text}</p>`}
    <//>
    ${stop && html`<${StopScreen} kind=${stop} onClose=${() => setStop(null)} />`}
  </div>`;
}

/** @param {{ t: ToastOpts & {id: string, text: string}, api: ScreenApi }} props */
function ToastView({ t, api }) {
  const icon = t.icon || (t.tone === "ok" ? "circle-check" : t.tone === "danger" ? "triangle-alert" : null);
  const onUndo = () => {
    api.dismiss(t.id);
    let res;
    try { res = t.undo?.(); } catch { res = false; }
    if (res === false) api.toast("Impossible d'annuler : quelque chose a changé depuis.", { tone: "danger" });
    else api.toast("Annulé.", { icon: "undo-2", duration: 2000 });
  };
  return html`<div class=${`toast${t.tone ? ` ${t.tone}` : ""}`}>
    ${icon && html`<${Icon} name=${icon} />`}
    <div class="t">${t.text}</div>
    ${t.undo && html`<button type="button" onClick=${onUndo}>Annuler</button>`}
    ${t.action && html`<button type="button" onClick=${() => { api.dismiss(t.id); t.action.onClick(); }}>${t.action.label}</button>`}
  </div>`;
}

/** Écran d'arrêt fixe : jamais une réponse d'IA. Son texte vient de src/ai/safety.js (même source que le relais).
 * @param {{ kind: StopKind, onClose: () => void }} props */
export function StopScreen({ kind, onClose }) {
  const ref = useRef(/** @type {HTMLDivElement|null} */ (null));
  useEffect(() => { ref.current?.focus(); }, []);
  const c = stopScreenFor(kind);
  return html`<div class="stop" role="alertdialog" aria-modal="true" aria-labelledby="stop-t" aria-describedby="stop-d" tabindex="-1" ref=${ref}>
    <${Icon} name="shield-alert" size=${44} />
    <h1 class="h1" id="stop-t">${c.title}</h1>
    <p id="stop-d">${c.lead}</p>
    <p class="strong">${c.line}</p>
    ${c.numbers.map((n, i) => html`<a key=${n.number} class=${`call${i ? " alt" : ""}`} href=${n.href}>
      <${Icon} name=${n.href.startsWith("sms:") ? "message-circle" : "phone"} />
      <span class="call-t"><b>${n.href.startsWith("sms:") ? `Écrire au ${n.number}` : `Appeler le ${n.number}`}</b><small>${n.label}</small></span>
    </a>`)}
    <ol class="stop-steps">${c.steps.map(st => html`<li key=${st}>${st}</li>`)}</ol>
    <p class="small" style="opacity:.85">${c.footer}</p>
    <div class="spacer"></div>
    <button type="button" class="btn ghost block" onClick=${onClose}>J'ai compris</button>
  </div>`;
}

/** Affiche un toast ; renvoie son identifiant (pour le fermer avec useDismissToast). @returns {(text: string, opts?: ToastOpts) => string} */
export function useToast() { const a = /** @type {ScreenApi|null} */ (useContext(Ctx)) || fallback; return a.toast; }
/** @returns {(id: string) => void} */
export function useDismissToast() { const a = /** @type {ScreenApi|null} */ (useContext(Ctx)) || fallback; return a.dismiss; }
/** @returns {(opts: ConfirmOpts) => Promise<boolean>} */
export function useConfirm() { const a = /** @type {ScreenApi|null} */ (useContext(Ctx)) || fallback; return a.confirm; }
/** @returns {(kind?: StopKind) => void} */
export function useStopScreen() { const a = /** @type {ScreenApi|null} */ (useContext(Ctx)) || fallback; return a.stop; }
