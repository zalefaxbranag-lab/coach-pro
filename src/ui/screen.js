// @ts-check
/* Un « écran » = la coquille d'un espace (app entière, ou un volet du mode présentation). Il porte ses propres
   toasts, sa boîte de confirmation et l'écran d'arrêt de sécurité, pour que tout reste dans son cadre.
   Les vues utilisent : useToast(), useConfirm(), useStopScreen(). */
import { html, createContext, useContext, useState, useMemo, useRef, useEffect, useLayoutEffect } from "../lib/html.js";
import { Icon } from "./icons.js";
import { Sheet } from "./sheet.js";
import { holdAboveKeyboard } from "./keyboard.js";
import { haptic } from "../lib/haptics.js";
import { oneDot } from "../lib/format.js";
import { stopScreenFor } from "../ai/stop-screen.js";

/** @typedef {{ tone?: 'ok'|'danger'|'info', icon?: string, duration?: number,
 *   action?: {label: string, onClick: () => any}, undo?: () => any }} ToastOpts */
/** @typedef {{ title: string, text?: string, confirmLabel?: string, cancelLabel?: string, danger?: boolean }} ConfirmOpts */
/** @typedef {{ icon: string, label: string, sub?: string, onClick?: () => any, href?: string, tone?: 'accent'|'danger'|'warn'|'ok'|'info'|'neutral', danger?: boolean, disabled?: boolean }} MenuItem */
/** @typedef {{ title?: string, items: (MenuItem|false|null|undefined|""|0)[] }} MenuOpts */
/** « maternite » : enceinte, ou après un accouchement ; un accident : l'écran qui dit le geste (`stopFor` de src/ai/health-read.js).
 * @typedef {'coeur'|'malaise'|'respiration'|'idees_noires'|'autre'|'maternite'|import("../ai/safety.js").Mishap} StopKind */
/** Où le signe est décrit : "seance" (pendant l'effort, par défaut) ou "repos" (fil, assistant, forme du jour).
 * @typedef {'seance'|'repos'} StopWhere */
/** Bouton d'urgence touché par erreur (NE-02) : seulement pour l'écran ouvert par le bouton rouge. `onMistake` retire
 * l'alerte (le même retrait que l'alerte écrite) et dit où l'on revient ; il renvoie faux si rien n'a pu être retiré.
 * `note` : ce qui se passe ensuite, en une phrase.
 * `me` : signe grave dicté, ou écrit à l'assistant (RE-05) : l'app ne sait pas de qui il s'agit, elle le demande avant de se
 * fermer. `onYes` enregistre l'alerte ; « non » ne change rien.
 * `onLeave` : l'écran vient de se fermer sans « oui » (« J'ai compris », « Non », « Pas maintenant »).
 * @typedef {{ onMistake?: () => boolean, onLeave?: () => void, note?: string, me?: { question: string, yes: string, no: string, note?: string, onYes: () => void } }} StopOpts */
/** @typedef {{ toast: (text: string, opts?: ToastOpts) => string, dismiss: (id: string) => void, leave: () => void, fresh?: () => void,
 *   confirm: (opts: ConfirmOpts) => Promise<boolean>, menu: (opts: MenuOpts) => void, stop: (kind?: StopKind, where?: StopWhere, opts?: StopOpts) => void }} ScreenApi */

/** @type {any} */
const Ctx = createContext(null);

/** Repli hors écran (tests) : rien ne casse. @type {ScreenApi} */
const fallback = {
  toast: () => "", dismiss: () => {}, leave: () => {},
  confirm: async opts => (typeof confirm === "function" ? confirm(opts.title) : false),
  menu: () => {},
  stop: () => {},
};

/* Règle : un toast ne masque jamais une barre d'action collée en bas de l'écran. Toute barre collée en bas
   (position sticky ou fixed, ancrée par le bas) est trouvée seule ; les vues peuvent aussi marquer une rangée d'actions
   du contenu avec `data-toast-clear`. Le toast se pose 10 px au-dessus de la plus haute ; en haut de l'écran si elle
   est trop haute. Le conteneur et la bulle laissent passer les taps (pointer-events: none) : un bouton recouvert un
   instant reste utilisable ; seuls les boutons de la bulle (Annuler, Voir) prennent les taps.
   Un écran dont l'action est au milieu (séance en cours : la carte de série et son « Valider ») marque son en-tête
   avec `data-toast-below` : le toast se pose alors juste sous cet en-tête, jamais sur la carte ni sur la barre du bas,
   et l'en-tête (« J'ai mal », « Quitter ») reste visible (EQ-14). */
/** Barres connues (zone de saisie, barres d'enregistrement, dock de séance) et rangées marquées par les vues. */
const BOTTOM_BARS = ".sb-composer, .cb-bar, .cb-savebar, .cc-inv-cta, .sa-dock, [data-toast-clear]";
/** Jamais des barres à éviter : les toasts, la barre d'onglets (déjà prise en compte), l'en-tête, les feuilles et calques. */
const NOT_BARS = ".toasts, .tabbar, .topbar, .sidebar, .sheet, .sheet-backdrop, .tab-guard";
/**
 * Barres collées en bas que rien ne déclare : on sonde juste au-dessus du bas de l'écran (ou de la barre d'onglets) et
 * on remonte de l'élément touché à l'écran, à la recherche d'un élément sticky/fixed ancré par le bas.
 * @param {Element} screen @param {DOMRect} sr @returns {Set<Element>}
 */
function stuckAtBottom(screen, sr) {
  /** @type {Set<Element>} */
  const found = new Set();
  const doc = screen.ownerDocument;
  if (!doc || typeof doc.elementsFromPoint !== "function" || typeof getComputedStyle !== "function") return found;
  const tabs = screen.querySelector(".tabbar")?.getBoundingClientRect();
  const floor = tabs && tabs.height > 0 && tabs.top > sr.top + sr.height / 2 ? tabs.top : sr.bottom;
  /** @type {Set<Element>} */
  const seen = new Set();
  for (const fx of [0.2, 0.5, 0.8]) {
    for (const dy of [6, 24]) {
      for (const hit of doc.elementsFromPoint(sr.left + sr.width * fx, floor - dy)) {
        for (let e = /** @type {Element|null} */ (hit); e && e !== screen; e = e.parentElement) {
          if (seen.has(e)) break;
          seen.add(e);
          if (e.matches(NOT_BARS)) break;
          const cs = getComputedStyle(e);
          if ((cs.position === "sticky" || cs.position === "fixed") && cs.bottom !== "auto") { found.add(e); break; }
        }
      }
    }
  }
  return found;
}
/**
 * Écart depuis le haut de l'écran quand un en-tête demande les toasts sous lui (`data-toast-below`), 0 sinon.
 * @param {HTMLElement} box conteneur `.toasts`, enfant direct de `.screen` @returns {number}
 */
export function toastTop(box) {
  const screen = box.parentElement;
  if (!screen || screen.querySelector(".sheet:not(.gone)")) return 0; // feuille ouverte : sa propre règle (en haut de l'écran)
  const sr = screen.getBoundingClientRect();
  let top = 0;
  for (const el of screen.querySelectorAll("[data-toast-below]")) {
    if (el.closest(".screen") !== screen || el.closest(".sheet")) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.bottom <= sr.top || r.bottom > sr.top + sr.height / 2) continue;
    top = Math.max(top, r.bottom - sr.top);
  }
  return top > 0 ? Math.round(top + 8) : 0;
}

/**
 * Hauteur à laisser libre sous les toasts : du bas de l'écran au haut de la plus haute barre du bas visible (0 : aucune).
 * @param {HTMLElement} box conteneur `.toasts`, enfant direct de `.screen` @returns {number}
 */
export function toastClearance(box) {
  const screen = box.parentElement;
  if (!screen) return 0;
  const sr = screen.getBoundingClientRect();
  const bars = new Set([...screen.querySelectorAll(BOTTOM_BARS), ...stuckAtBottom(screen, sr)]);
  let clear = 0;
  for (const el of bars) {
    if (el.closest(".screen") !== screen || el.closest(".sheet")) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.top < sr.top + sr.height / 2 || r.top >= sr.bottom) continue;
    clear = Math.max(clear, sr.bottom - r.top);
  }
  return clear > 0 ? Math.round(clear + 10) : 0;
}

/* Règle (NC-03) : un toast ne recouvre jamais un bouton principal, et ses boutons (« Annuler », « Voir ») ne tombent
   jamais là où l'on toucherait autre chose. Le coach qui valide ses bilans au pouce touche « Valider et suivant » une
   seconde après le toast : ce toucher ne doit jamais tomber sur « Annuler ». Au-dessus des barres du bas, on remonte
   le toast tant qu'il gêne, et on prend la première place qui convient, de la plus sûre à la moins sûre : la bulle ne
   couvre aucune commande ; sinon ses boutons ne couvrent aucune commande et la bulle aucun bouton principal ; sinon la
   bulle ne couvre aucun bouton principal ; sinon ses boutons n'en couvrent aucun ; sinon la place de départ. Il reste en
   bas de l'écran (NEAR, RC1-24) : plus haut, au milieu d'une liste, seulement pour ne pas couvrir un bouton principal. Le contenu
   qui défile sous lui le fait se replacer, et ses boutons ne prennent les taps qu'une fois posés depuis TOAST_HOLD_MS
   (un double toucher ne tombe jamais sur un « Annuler » qui vient d'arriver). */
/** Boutons principaux : un toast ne les recouvre jamais. Une vue peut en marquer d'autres avec `data-toast-avoid`. */
const PRIMARY = ".btn.primary, .btn.danger, [data-toast-avoid]";
/** Tout ce qu'un toucher peut viser : jamais sous les boutons d'un toast quand une meilleure place existe. */
const CONTROLS = "button, a[href], input:not([type=hidden]), select, textarea, label, summary, [role=button], [role=switch], [role=tab], [role=checkbox], [role=radio], [role=link], [role=option], [data-toast-avoid]";
/** Boutons d'un toast : inactifs ce temps-là après son arrivée ou un changement de place (ms). */
export const TOAST_HOLD_MS = 500;
/** Marge autour d'un bouton principal (px) ; zone de toucher des boutons du toast (::after, 4 px) ; arrivée (12 px). */
const GAP = 6, HIT = 4, SLIDE = 12;
/** Pas de la recherche d'une place (px), marge en haut de l'écran, et hauteur où un message reste « en bas de l'écran ». */
const STEP = 4, TOP_GAP = 8, NEAR = 120;

/**
 * Partie visible d'un élément dans l'écran (coupée par les conteneurs qui défilent), ou null.
 * @param {Element} screen @param {{top: number, bottom: number, left: number, right: number}} sr
 * @returns {(el: Element) => ({top: number, bottom: number, left: number, right: number}|null)}
 */
function visibleIn(screen, sr) {
  /** @type {Map<Element, {top: number, bottom: number, left: number, right: number}|null>} */
  const clips = new Map();
  /** Rectangle de coupe d'un ancêtre (null s'il ne coupe pas). @param {Element} p */
  const clipOf = p => {
    if (clips.has(p)) return clips.get(p) || null;
    const cs = getComputedStyle(p);
    const r = cs && (cs.overflowY !== "visible" || cs.overflowX !== "visible") && cs.overflowY !== undefined ? p.getBoundingClientRect() : null;
    clips.set(p, r);
    return r;
  };
  return el => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return null;
    let top = Math.max(r.top, sr.top), bottom = Math.min(r.bottom, sr.bottom), left = Math.max(r.left, sr.left), right = Math.min(r.right, sr.right);
    for (let p = el.parentElement; p && p !== screen; p = p.parentElement) {
      const c = clipOf(p);
      if (!c) continue;
      top = Math.max(top, c.top); bottom = Math.min(bottom, c.bottom); left = Math.max(left, c.left); right = Math.min(right, c.right);
    }
    return bottom - top >= 1 && right - left >= 1 ? { top, bottom, left, right } : null;
  };
}

/**
 * Place du bas de la pile de toasts (en px d'écran, depuis le bas) qui ne gêne rien (règle NC-03 plus haut), en
 * partant de `from` (au-dessus des barres du bas) et en remontant ; `from` si rien ne convient.
 * @param {HTMLElement} box conteneur `.toasts`, enfant direct de `.screen` @param {number} from @returns {number}
 */
export function toastLift(box, from) {
  const screen = box.parentElement;
  if (!screen || !box.children.length || typeof getComputedStyle !== "function") return from;
  const sr = screen.getBoundingClientRect();
  const br = box.getBoundingClientRect();
  const kids = [...box.children].map(k => k.getBoundingClientRect()).filter(r => r.width >= 1 && r.height >= 1);
  if (!kids.length) return from;
  const h = br.height;
  const span = { left: Math.min(...kids.map(r => r.left)), right: Math.max(...kids.map(r => r.right)) };
  // Boutons du toast, repérés depuis le bas de la pile (zone de toucher comprise ; la bulle peut finir de monter).
  const btns = [...box.querySelectorAll("button")].map(b => b.getBoundingClientRect()).filter(r => r.width >= 1 && r.height >= 1)
    .map(r => ({ left: r.left, right: r.right, up: br.bottom - r.top + HIT + SLIDE, down: br.bottom - r.bottom - HIT }));
  const seen = visibleIn(screen, sr);
  /** @type {{top: number, bottom: number, left: number, right: number}[]} */
  const primary = [], controls = [];
  for (const e of screen.querySelectorAll(CONTROLS)) {
    if (box.contains(e) || e.closest(".sheet, .sheet-backdrop, .tab-guard") || e.closest(".screen") !== screen) continue;
    const r = seen(e);
    if (!r) continue;
    controls.push(r);
    if (e.matches(PRIMARY)) primary.push(r);
  }
  if (!primary.length && !controls.length) return from;
  /** @param {{left: number, right: number}} a @param {{left: number, right: number}} b */
  const acrossX = (a, b) => a.left < b.right && b.left < a.right;
  /** La bulle (de `top` à `bottom`) touche-t-elle l'un de ces rectangles, à `gap` près ? */
  const covers = (/** @type {typeof primary} */ list, /** @type {number} */ top, /** @type {number} */ bottom, /** @type {number} */ gap) =>
    list.some(p => acrossX(span, p) && top < p.bottom + gap && p.top - gap < bottom);
  /** Les boutons du toast posé à `v` tombent-ils sur l'un de ces rectangles ? */
  const presses = (/** @type {typeof primary} */ list, /** @type {number} */ v) => btns.some(b => {
    const bt = sr.bottom - v - b.up, bb = sr.bottom - v - b.down;
    return list.some(p => acrossX(b, p) && bt < p.bottom && p.top < bb);
  });
  /** @param {number} v @param {1|2|3|4} tier */
  const fits = (v, tier) => {
    const top = sr.bottom - v - h, bottom = sr.bottom - v;
    if (tier === 1) return !covers(controls, top, bottom, 2) && !covers(primary, top, bottom, GAP);
    if (tier === 2) return !covers(primary, top, bottom, GAP) && !presses(controls, v);
    if (tier === 3) return !covers(primary, top, bottom, GAP);
    return !presses(primary, v);
  };
  const max = sr.bottom - sr.top - h - TOP_GAP, near = Math.min(max, from + NEAR);
  /** @param {(1|2|3|4)[]} tiers @param {number} top */
  const place = (tiers, top) => { for (const tier of tiers) for (let v = from; v <= top; v += STEP) if (fits(v, tier)) return v; return -1; };
  const low = place([1, 2, 3], near), v = low >= 0 ? low : place([3, 4], max);
  return v >= 0 ? v : from;
}

/** Facteur de zoom de l'écran (taille du texte de l'élève) : les px d'écran mesurés deviennent des px CSS. @param {Element|null} screen */
function zoomOf(screen) {
  if (!screen || typeof getComputedStyle !== "function") return 1;
  const z = parseFloat(getComputedStyle(screen).zoom || "1");
  return z > 0 && Number.isFinite(z) ? z : 1;
}

/* Règle : un toast ne suit pas l'utilisateur d'un écran à l'autre (EQ-21). En changeant d'écran (`useLeaveToasts`) ou
   en ouvrant une feuille, seuls restent les toasts lancés par le geste qui a changé l'écran (« Séance enregistrée »,
   puis retour à l'accueil), et depuis moins de LEAVE_GRACE : celui de l'écran d'avant (forme notée, puis
   « Commencer ») ne couvre plus le titre d'une feuille ni la carte de série. */
const LEAVE_GRACE = 1200;

/** Dernier geste de l'utilisateur (toucher, touche) : celui qui change l'écran ou ouvre une feuille. */
let lastGesture = 0;
/** Dernier appui (où, quand) : l'écran d'urgence ignore le second appui d'un double appui au même endroit. */
let lastDown = { x: -1e4, y: -1e4, t: 0 };
let listening = false;
function listenGestures() {
  if (listening || typeof document === "undefined") return;
  listening = true;
  const mark = () => { lastGesture = Date.now(); };
  /** @param {PointerEvent} e */
  const down = e => { lastGesture = Date.now(); lastDown = { x: e.clientX, y: e.clientY, t: lastGesture }; };
  document.addEventListener("pointerdown", down, { capture: true, passive: true });
  document.addEventListener("keydown", mark, { capture: true, passive: true });
}

/**
 * Toasts qui restent quand l'écran change : ceux lancés après le dernier geste (par lui), depuis moins de LEAVE_GRACE.
 * @template {{born: number}} T @param {T[]} list @param {number} now @param {number} gesture instant du dernier geste
 * @returns {T[]}
 */
export function leavingToasts(list, now, gesture) {
  return list.filter(t => t.born >= gesture && now - t.born < LEAVE_GRACE);
}

/** Écrans affichés (le plus récent en dernier) : les messages de l'app elle-même y passent. @type {{api: ScreenApi, el: () => HTMLElement|null}[]} */
const hosts = [];
/** Messages arrivés quand aucun écran n'était affiché (chargement). @type {{text: string, opts: ToastOpts}[]} */
let queued = [];
/**
 * Toast venu de l'app et non d'une vue (stockage, mise à jour) : dans l'écran le plus récent (en mode présentation,
 * celui du coach plutôt que le téléphone), ou dès qu'un écran s'affiche.
 * @param {string} text @param {ToastOpts} [opts]
 */
export function appToast(text, opts = {}) {
  const h = [...hosts].reverse().find(x => !x.el()?.closest(".phone")) || hosts[hosts.length - 1];
  if (h) return h.api.toast(text, opts);
  queued = [...queued.filter(q => q.text !== text), { text, opts }].slice(-2);
  return "";
}

/** @param {{ class?: string, noTabs?: boolean, children?: any }} props */
export function Screen({ class: cls = "", noTabs = false, children }) {
  const [toasts, setToasts] = useState(/** @type {(ToastOpts & {id: string, text: string, born: number})[]} */ ([]));
  const [dialog, setDialog] = useState(/** @type {(ConfirmOpts & {resolve: (v: boolean) => void})|null} */ (null));
  const [stop, setStop] = useState(/** @type {{kind: StopKind, where: StopWhere, opts?: StopOpts}|null} */ (null));
  const [menu, setMenu] = useState(/** @type {MenuOpts|null} */ (null));
  const timers = useRef(new Map());
  const root = useRef(/** @type {HTMLDivElement|null} */ (null));
  const box = useRef(/** @type {HTMLDivElement|null} */ (null));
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
          return [...keep, { id, text: oneDot(text), ...opts, born: Date.now() }];
        });
        const ms = opts.duration ?? (actionable(opts) ? 6500 : 3600);
        timers.current.set(id, setTimeout(() => a.dismiss(id), ms));
        return id;
      },
      dismiss(id) {
        clearTimeout(timers.current.get(id)); timers.current.delete(id);
        setToasts(list => list.filter(t => t.id !== id));
      },
      leave() {
        const now = Date.now();
        setToasts(list => {
          const keep = leavingToasts(list, now, lastGesture);
          if (keep.length === list.length) return list;
          for (const t of list) if (!keep.includes(t)) { clearTimeout(timers.current.get(t.id)); timers.current.delete(t.id); }
          return keep;
        });
      },
      fresh() { root.current?.removeAttribute("data-scrolled"); },
      confirm(opts) { return new Promise(resolve => setDialog({ ...opts, resolve })); },
      menu(opts) { haptic("tap"); setMenu(opts); },
      stop(kind = "autre", where = "seance", opts) { haptic("warn"); setStop({ kind, where, opts }); },
    };
    return a;
  }, []);
  useEffect(() => { listenGestures(); return () => { for (const t of timers.current.values()) clearTimeout(t); }; }, []);
  // Messages de l'app (stockage, mise à jour) : cet écran les affiche tant qu'il est le plus récent.
  useEffect(() => {
    const me = { api, el: () => root.current };
    hosts.push(me);
    const q = queued;
    queued = [];
    for (const x of q) api.toast(x.text, x.opts);
    return () => { const i = hosts.indexOf(me); if (i >= 0) hosts.splice(i, 1); };
  }, []);
  // Toasts posés juste au-dessus des barres du bas (zone de saisie, enregistrement…), mesurées à chaque apparition.
  useEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    let raf = 0, rewatch = false, sheet = false;
    /** Une feuille vient-elle de s'ouvrir ? Les toasts d'avant se ferment (règle plus haut). */
    const sheetOpened = () => {
      const open = !!el.parentElement && !!el.parentElement.querySelector(".sheet:not(.gone)");
      const opened = open && !sheet;
      sheet = open;
      return opened;
    };
    /** Dernière place (px d'écran depuis le bas, ou depuis le haut sous un en-tête) : un changement tient les boutons. */
    let spot = "";
    let holdT = 0;
    /** Boutons du toast inactifs `ms` (arrivée, changement de place, contenu qui défile dessous). @param {number} ms */
    const hold = ms => {
      clearTimeout(holdT);
      el.classList.add("held");
      holdT = /** @type {any} */ (setTimeout(() => el.classList.remove("held"), ms));
    };
    const measure = () => {
      const screen = el.parentElement;
      const z = zoomOf(screen);
      const t = toastTop(el);
      el.classList.toggle("below-head", t > 0);
      if (t) el.style.setProperty("--toast-top", `${Math.round(t / z)}px`); else el.style.removeProperty("--toast-top");
      const c = t ? 0 : toastClearance(el);
      if (c) el.style.setProperty("--toast-clear", `${Math.round(c / z)}px`); else el.style.removeProperty("--toast-clear");
      let at = t ? `t${t}` : "";
      // Ni bouton principal sous la bulle, ni commande sous « Annuler » (NC-03) ; feuille ouverte : sa propre règle.
      if (!t && screen && !screen.querySelector(".sheet:not(.gone)")) {
        const from = Math.round(screen.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom);
        const v = toastLift(el, from);
        if (v > from) el.style.setProperty("--toast-clear", `${Math.round(v / z)}px`);
        at = `b${v}`;
      }
      if (at !== spot) { if (spot) hold(TOAST_HOLD_MS); spot = at; }
    };
    // Tant qu'un toast est affiché : une barre qui grandit (dock de séance, zone de saisie sur plusieurs lignes) ou
    // un écran qui change dessous (toast lancé juste avant une navigation, barre qui apparaît) le fait se replacer.
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(() => later(false)) : null;
    const screenChanges = new MutationObserver(() => { if (sheetOpened()) api.leave(); later(true); });
    const observe = () => {
      ro?.disconnect();
      if (ro && el.parentElement) for (const b of el.parentElement.querySelectorAll(BOTTOM_BARS)) ro.observe(b);
    };
    /** Remesure à l'image suivante (au plus une fois par image). @param {boolean} bars revoir aussi la liste des barres */
    const later = bars => {
      rewatch = rewatch || bars;
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const again = rewatch;
        rewatch = false;
        if (!el.childElementCount) return;
        measure();
        if (again) observe();
      });
    };
    /** Toasts déjà à l'écran : un toast qui en remplace un autre (« Annuler » du bilan suivant à la place de celui du
       bilan d'avant, même nombre) est une arrivée lui aussi, et ses boutons attendent comme les autres (NC-04). */
    let seenKids = new Set();
    const place = () => {
      const kids = [...el.children];
      const arrived = kids.some(k => !seenKids.has(k));
      seenKids = new Set(kids);
      const n = kids.length;
      if (!n) {
        ro?.disconnect(); screenChanges.disconnect();
        el.style.removeProperty("--toast-clear"); el.style.removeProperty("--toast-top"); el.classList.remove("below-head");
        clearTimeout(holdT); el.classList.remove("held"); spot = "";
        return;
      }
      sheetOpened();
      measure();
      if (arrived) hold(TOAST_HOLD_MS); // un toast qui arrive : ses boutons attendent d'être vus
      observe();
      if (el.parentElement) screenChanges.observe(el.parentElement, { childList: true, subtree: true });
    };
    // Contenu qui défile sous le toast : ses boutons ne prennent pas les taps pendant le défilement, puis le toast se
    // replace (jamais « Annuler » sur un bouton arrivé dessous) et attend encore un instant.
    let scrollT = 0;
    const onScroll = () => {
      if (!el.childElementCount) return;
      hold(60000);
      clearTimeout(scrollT);
      scrollT = /** @type {any} */ (setTimeout(() => { if (!el.childElementCount) return; measure(); hold(TOAST_HOLD_MS); }, 120));
    };
    const host = el.parentElement;
    host?.addEventListener("scroll", onScroll, { capture: true, passive: true });
    const mo = new MutationObserver(place); // avant l'affichage : pas de saut
    mo.observe(el, { childList: true });
    const onResize = () => later(false);
    addEventListener("resize", onResize);
    return () => {
      mo.disconnect(); ro?.disconnect(); screenChanges.disconnect();
      removeEventListener("resize", onResize);
      host?.removeEventListener("scroll", onScroll, { capture: true });
      clearTimeout(scrollT); clearTimeout(holdT);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);
  // Le clavier monte : tout l'écran s'arrête au-dessus. Et la page qui défile passe sous l'heure et la batterie, estompée.
  useEffect(() => {
    const el = root.current;
    if (!el) return undefined;
    const stop = holdAboveKeyboard(el, zoomOf);
    const onScroll = (/** @type {Event} */ e) => { const at = /** @type {Element} */ (e.target); if (at.closest && at.clientWidth > el.clientWidth * .7 && at.getBoundingClientRect().top < el.getBoundingClientRect().top + 4) el.toggleAttribute("data-scrolled", at.scrollTop > 4); };
    el.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => { stop(); el.removeEventListener("scroll", onScroll, { capture: true }); };
  }, []);
  /** @param {boolean} v */
  const close = v => { dialog?.resolve(v); setDialog(null); };
  return html`<div class=${`screen${noTabs ? " no-tabs" : ""}${cls ? ` ${cls}` : ""}`} ref=${root}>
    <${Ctx.Provider} value=${api}>${children}<//>
    <div class="toasts" role="status" aria-live="polite" ref=${box}>
      ${toasts.map(t => html`<${ToastView} key=${t.id} t=${t} api=${api} />`)}
    </div>
    <${Sheet} open=${!!dialog} onClose=${() => close(false)} title=${dialog?.title || ""}
      footer=${dialog && html`
        <button type="button" class="btn secondary" onClick=${() => close(false)}>${dialog.cancelLabel || "Annuler"}</button>
        <button type="button" class=${`btn ${dialog.danger ? "danger" : "primary"}`} onClick=${() => close(true)}>${dialog.confirmLabel || "Confirmer"}</button>`}>
      ${dialog?.text && html`<p class="sub" style="margin:0 0 4px">${dialog.text}</p>`}
    <//>
    <${Sheet} open=${!!menu} onClose=${() => setMenu(null)} title=${menu?.title || "Autres actions"}>
      <div class="list plain">${menuItems(menu).map(it => html`<${MenuRow} key=${it.label} it=${it} close=${() => setMenu(null)} />`)}</div>
    <//>
    <div class="leaving" aria-hidden="true"></div>
    ${stop && html`<${StopScreen} kind=${stop.kind} where=${stop.where} mistake=${stop.opts} onClose=${() => setStop(null)} />`}
  </div>`;
}

/** Les gestes d'un menu « ⋯ », sans les absents (`cond && {…}`). @param {MenuOpts|null} m @returns {MenuItem[]} */
const menuItems = m => /** @type {MenuItem[]} */ ((m?.items || []).filter(Boolean));
/** Une ligne du menu : la feuille se ferme, puis le geste part. @param {{ it: MenuItem, close: () => void }} p */
function MenuRow({ it, close }) {
  const tone = it.danger ? "danger" : it.tone;
  const body = html`<span class=${`tile${tone && tone !== "accent" ? ` ${tone}` : ""}`} aria-hidden="true"><${Icon} name=${it.icon} /></span>
    <span class="grow stack" style="--gap:2px"><span class="title">${it.label}</span>${it.sub && html`<span class="subline">${it.sub}</span>`}</span>`;
  if (it.href) {
    const out = /^https?:/i.test(it.href);
    return html`<a class="row" href=${it.href} target=${out ? "_blank" : undefined} rel=${out ? "noopener noreferrer" : undefined} onClick=${() => { close(); it.onClick?.(); }}>${body}</a>`;
  }
  return html`<button type="button" class="row" disabled=${it.disabled} onClick=${() => { close(); it.onClick?.(); }}>${body}</button>`;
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

/* Bouton d'urgence touché par erreur (NE-02) : un lien discret en bas de l'écran, puis une question, jamais une
   étiquette accordée (« J'ai appuyé par erreur », « Aucun de ces signes »). Ces mots ne sont pas ceux de l'écran
   d'arrêt (src/ai/safety.js) : ils n'existent que pour l'écran ouvert par le bouton rouge. */
export const MISTAKE_LINK = "J'ai appuyé par erreur";
export const MISTAKE_QUESTION = "Pas de malaise, pas de douleur dans la poitrine, pas de souffle anormal\u00a0?";
export const MISTAKE_YES = "Aucun de ces signes";
export const MISTAKE_NO = "J'ai un de ces signes";
/** Un appui à moins de 400 ms et 48 px de celui qui vient de changer l'écran est la fin d'un double appui : ignoré. */
const ECHO_MS = 400, ECHO_PX = 48;

/** Écran d'arrêt fixe : jamais une réponse d'IA. Son texte vient de src/ai/safety.js (même source que le relais).
 * Le second appui d'un double appui (au même endroit, dans les 400 ms) ne touche rien : ni « Appeler le 15 », ni
 * « J'ai compris ». `mistake` : seulement après le bouton rouge (« J'ai appuyé par erreur »).
 * @param {{ kind: StopKind, where?: StopWhere, mistake?: StopOpts, onClose: () => void }} props */
export function StopScreen({ kind, where = "seance", mistake, onClose }) {
  const ref = useRef(/** @type {HTMLDivElement|null} */ (null));
  const ask = useRef(/** @type {HTMLParagraphElement|null} */ (null));
  // L'appui qui a ouvert l'écran (ou la question) : son écho est ignoré.
  const armed = useRef({ x: lastDown.x, y: lastDown.y, t: Date.now() });
  const [step, setStep] = useState(/** @type {'none'|'ask'|'failed'} */ ("none"));
  useEffect(() => { ref.current?.focus(); }, []);
  useEffect(() => { if (step === "ask") ask.current?.focus(); }, [step]);
  const c = stopScreenFor(kind, where);
  /** @param {MouseEvent} e */
  const guard = e => {
    const a = armed.current;
    if (Date.now() - a.t < ECHO_MS && Math.hypot(e.clientX - a.x, e.clientY - a.y) < ECHO_PX) { e.preventDefault(); e.stopPropagation(); }
  };
  const leave = () => { onClose(); if (mistake && mistake.onLeave) mistake.onLeave(); };
  const open = () => { armed.current = { x: lastDown.x, y: lastDown.y, t: Date.now() }; setStep("ask"); };
  // « J'ai un de ces signes » : retour en haut de l'écran, sur les numéros d'urgence.
  const no = () => { setStep("none"); const el = ref.current; if (el) { el.scrollTop = 0; el.focus(); } };
  const yes = () => {
    let ok = false;
    try { ok = !!mistake?.onMistake?.(); } catch { ok = false; }
    if (ok) onClose(); else setStep("failed");
  };
  const who = mistake && mistake.me;
  return html`<div class=${who ? "stop" : "stop sa-stop-low"} role="alertdialog" aria-modal="true" aria-labelledby="stop-t" aria-describedby="stop-d" tabindex="-1" ref=${ref} onClickCapture=${guard}>
    ${!who && html`<${Icon} name="shield-alert" size=${44} />`}
    <h1 class="h1" id="stop-t">${c.title}</h1>
    <p id="stop-d">${c.lead}</p>
    <p class="strong">${c.line}</p>
    ${c.numbers.map((n, i) => html`<a key=${n.number} class=${`call${i ? " alt" : ""}`} href=${n.href}>
      <${Icon} name=${n.href.startsWith("sms:") ? "message-circle" : "phone"} />
      <span class="call-t"><b>${n.href.startsWith("sms:") ? `Écrire au ${n.number}` : `Appeler le ${n.number}`}</b><small>${n.label}</small></span>
    </a>`)}
    ${/* Juste sous les numéros : sur un petit iPhone, ses deux réponses se voient sans défiler (EL1-35). */
      who && html`<div class="stop-mistake" role="group" aria-labelledby="stop-me">
        <p class="strong" id="stop-me">${who.question}</p>
        ${who.note && html`<p class="small">${who.note}</p>`}
        <div class="stop-mistake-row me">
          <button type="button" class="btn stop-yes" onClick=${() => { who.onYes(); onClose(); }}>${who.yes}</button>
          <button type="button" class="btn ghost" onClick=${leave}>${who.no}</button>
        </div>
      </div>`}
    <ol class="stop-steps">${c.steps.map(st => html`<li key=${st}>${st}</li>`)}</ol>
    <p class="small" style="opacity:.85">${c.footer}</p>
    <div class="spacer"></div>
    ${/* Les sorties, toujours visibles sans défiler, une question à la fois (EL1-08, EL1-35). */
      !who && html`<div class="sa-stop-out">${step === "none" ? html`<button type="button" class="btn ghost" onClick=${leave}>J'ai compris</button>
        ${mistake && mistake.onMistake && html`<button type="button" class="stop-err" onClick=${open}>${MISTAKE_LINK}</button>`}`
      : html`<div class="stop-mistake" role="group" aria-labelledby="stop-mq">
          <p class="strong" id="stop-mq" tabindex="-1" ref=${ask}>${MISTAKE_QUESTION}</p>
          ${step === "failed"
            ? html`<p class="small" role="status">L'alerte n'a pas pu être retirée${"\u00a0"}: elle reste active pour aujourd'hui.</p>`
            : mistake && mistake.note && html`<p class="small">${mistake.note}</p>`}
          <div class="stop-mistake-row">
            <button type="button" class="btn ghost" onClick=${no}>${step === "failed" ? "Retour" : MISTAKE_NO}</button>
            ${step !== "failed" && html`<button type="button" class="btn stop-yes" onClick=${yes}>${MISTAKE_YES}</button>`}
          </div>
        </div>`}</div>`}
  </div>`;
}

/** Affiche un toast ; renvoie son identifiant. @returns {(text: string, opts?: ToastOpts) => string} */
export function useToast() { const a = /** @type {ScreenApi|null} */ (useContext(Ctx)) || fallback; return a.toast; }
/** Ferme les toasts d'avant le dernier geste : leur « Annuler » porterait sur une action dépassée. @returns {() => void} */
export function useCloseToasts() { const a = /** @type {ScreenApi|null} */ (useContext(Ctx)) || fallback; return a.leave; }
/**
 * À appeler par une coquille d'espace avec le chemin courant : en changeant d'écran, les toasts de l'écran d'avant se
 * ferment (sauf ceux lancés par le geste qui a changé d'écran, voir `leavingToasts`). @param {string} key
 */
export function useLeaveToasts(key) {
  const a = /** @type {ScreenApi|null} */ (useContext(Ctx)) || fallback;
  const last = useRef(key);
  useEffect(() => { if (last.current !== key) { last.current = key; a.leave(); } }, [key]);
  useLayoutEffect(() => { a.fresh?.(); }, [key]); // un nouvel écran commence en haut
}
/** @returns {(opts: ConfirmOpts) => Promise<boolean>} */
export function useConfirm() { const a = /** @type {ScreenApi|null} */ (useContext(Ctx)) || fallback; return a.confirm; }
/** Menu « ⋯ » : `menu({ title, items })` ouvre la liste des autres gestes (voir `More`, src/ui/more.js). @returns {(opts: MenuOpts) => void} */
export function useMenu() { const a = /** @type {ScreenApi|null} */ (useContext(Ctx)) || fallback; return a.menu; }
/** @returns {(kind?: StopKind, where?: StopWhere, opts?: StopOpts) => void} */
export function useStopScreen() { const a = /** @type {ScreenApi|null} */ (useContext(Ctx)) || fallback; return a.stop; }
