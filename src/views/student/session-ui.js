// @ts-check
/* Séance guidée : petites pièces d'interface partagées (saisie d'un nombre à gros boutons, rangées de séries,
   ressenti, état local de l'appareil). Cibles tactiles ≥ 48 px, chiffres tabulaires. */
import { html, useState, useEffect, useLayoutEffect, useRef } from "../../lib/html.js";
import { Icon } from "../../ui/icons.js";
import { num, parseTyped } from "../../lib/format.js";
import { haptic } from "../../lib/haptics.js";
import { LS_PREFIX } from "../../config.js";
import { SETTLE_MS } from "../../ui/sheet.js";
import { FEELS, RIRS, setText, setWords, feelWord, painWord, isRecord } from "./session-plan.js";

/** @typedef {import("../../lib/types.js").SetLog} SetLog */

const cx = (/** @type {any[]} */ ...a) => a.filter(Boolean).join(" ");

/* ================= Double toucher (NE-05) ================= */

/** Un second toucher au même endroit moins de TWICE_MS après le premier : le doigt qui insiste, pas un nouveau geste.
 *  Le même temps que l'arrivée d'une feuille (src/ui/sheet.js) : une feuille ouverte d'un toucher répond juste après. */
export const TWICE_MS = SETTLE_MS;
/** Même endroit : à moins de TWICE_PX du toucher précédent (le doigt ne retombe jamais exactement au même point). */
const TWICE_PX = 40;
/** Dernier toucher compté pendant la séance, partagé par ses écrans (aperçu, séance, fin, félicitations). */
let lastTap = { x: 0, y: 0, at: -Infinity, el: /** @type {Element|null} */ (null) };

/**
 * Pendant la séance, un second toucher au même endroit moins de 0,6 s après le premier ne fait rien : ni une deuxième
 * série notée (« Série faite » touché deux fois), ni un mouvement coché deux fois, ni le bouton apparu sous le doigt
 * (« Suivant », « Terminer la séance », un bouton de feuille). Ce qui se touche vite exprès (`data-rapid` : + et − d'une
 * valeur, ± 15 s de repos) et les champs de saisie restent libres. Au clavier (Entrée, Espace : `detail` 0), seulement
 * le même bouton. À poser en capture sur le document le temps de la séance (`SessionRunner`).
 * @param {MouseEvent} e
 */
export function guardTwice(e) {
  if (!e.isTrusted) return;
  const t = e.target instanceof Element ? e.target : null;
  if (!t || t.closest("[data-rapid], input, textarea, select, [contenteditable]")) return;
  const el = t.closest("button, a, [role=button], label, .backdrop") || t;
  const now = performance.now();
  const kb = e.detail === 0;
  let x = e.clientX, y = e.clientY;
  if (kb) { const r = el.getBoundingClientRect(); x = r.left + r.width / 2; y = r.top + r.height / 2; }
  const near = kb ? el === lastTap.el : Math.hypot(x - lastTap.x, y - lastTap.y) < TWICE_PX;
  if (near && now - lastTap.at < TWICE_MS) {
    e.preventDefault();
    e.stopImmediatePropagation();
    return;
  }
  lastTap = { x, y, at: now, el };
}
/**
 * Un bouton qui vient d'apparaître ne répond qu'après le temps d'un double toucher : `useSettled()()` est vrai ensuite.
 * @returns {() => boolean}
 */
export function useSettled() {
  const since = useRef(performance.now());
  return () => performance.now() - since.current >= TWICE_MS;
}
/** Écrans qui posent la garde en ce moment : elle ne part qu'avec le dernier (de la forme du jour à la séance). */
let guards = 0;
/**
 * Pose `guardTwice` sur le document tant que `on` est vrai, et le temps d'un double toucher après : la question d'une
 * douleur laisse sa place à « Commencer », et le doigt qui insiste ne l'ouvre pas. @param {boolean} [on]
 */
export function useGuardTwice(on = true) {
  useEffect(() => {
    if (!on) return undefined;
    if (++guards === 1) document.addEventListener("click", guardTwice, true);
    return () => { setTimeout(() => { if (--guards === 0) document.removeEventListener("click", guardTwice, true); }, TWICE_MS); };
  }, [on]);
}

/* ================= État local de la séance (appareil) ================= */

const RUN_KEY = `${LS_PREFIX}sa-run`;
const KEEP_MS = 2 * 86400000;

/** @typedef {{ closed:string[], blocks:Record<string, any> }} RunLocal */

/** @returns {Record<string, any>} */
function readRuns() {
  try {
    const v = JSON.parse(localStorage.getItem(RUN_KEY) || "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}
/** @param {string} logId @returns {RunLocal} */
export function loadRun(logId) {
  const r = readRuns()[logId];
  return {
    closed: r && Array.isArray(r.closed) ? r.closed.filter((/** @type {unknown} */ x) => typeof x === "string") : [],
    blocks: r && r.blocks && typeof r.blocks === "object" ? r.blocks : {},
  };
}
/** @param {string} logId @param {RunLocal} run */
function saveRun(logId, run) {
  const all = readRuns();
  const now = Date.now();
  for (const k of Object.keys(all)) if (!(all[k] && all[k].at > now - KEEP_MS)) delete all[k];
  all[logId] = { closed: run.closed, blocks: run.blocks, at: now };
  try { localStorage.setItem(RUN_KEY, JSON.stringify(all)); } catch { /* stockage plein ou interdit : l'état reste en mémoire */ }
}
/**
 * État local d'une séance (consignes faites, horloges des blocs) : survit à un rechargement.
 * @param {string|null} logId
 * @returns {[RunLocal, (fn: (r: RunLocal) => RunLocal) => void]}
 */
export function useRunLocal(logId) {
  const [run, setRun] = useState(/** @type {RunLocal} */ (logId ? loadRun(logId) : { closed: [], blocks: {} }));
  const ref = useRef(run);
  ref.current = run;
  useEffect(() => { const r = logId ? loadRun(logId) : { closed: [], blocks: {} }; ref.current = r; setRun(r); }, [logId]);
  /** @param {(r: RunLocal) => RunLocal} fn */
  const update = fn => {
    const next = fn(ref.current);
    if (next === ref.current) return;
    ref.current = next;
    setRun(next);
    if (logId) saveRun(logId, next);
  };
  return [run, update];
}

/* ================= Saisie d'un nombre ================= */

/**
 * Ce qui est dit quand une saisie dépasse les bornes du champ et y est ramenée (jamais en silence) : « Ramené à 500 kg :
 * c'est le maximum ici. » Vide si la saisie est dans les bornes.
 * @param {number} n saisie lue @param {number} min @param {number} max @param {string} unit @param {number} [decimals]
 */
export function clampNote(n, min, max, unit, decimals = 2) {
  if (!Number.isFinite(n) || (n <= max && n >= min)) return "";
  const v = n > max ? max : min;
  return `Ramené à ${num(v, decimals)}${unit ? ` ${unit}` : ""} : c'est le ${n > max ? "maximum" : "minimum"} ici.`;
}

/**
 * Nombre à gros boutons − / + (48 px) et saisie directe (« 42,5 » accepté).
 * Vide (`value` absent) : le premier appui sur − ou + pose `from` (sinon part de 0).
 * Une saisie hors bornes est ramenée au plafond (ou au plancher) et on le dit, sous le champ (`role="status"`). L'unité
 * tapée avec le nombre se lit (« 66 kg », « 7h30 ») ; ce qui n'est pas un nombre est dit aussi, jamais remplacé en
 * silence par l'ancienne valeur (`onBad` : l'écran oublie la valeur, il ne notera pas l'ancienne à la place).
 * `big` : le grand chiffre de la série en cours, son unité en toutes lettres dessous (`unitText`).
 * @param {{ value: number|null|undefined, onChange: (v: number) => void, step: number, min?: number, max?: number,
 *   unit: string, unitText?: string, label: string, decimals?: number, big?: boolean, from?: number, placeholder?: string, onBad?: () => void }} p
 */
export function NumField({ value, onChange, step, min = 0, max = 9999, unit, unitText, label, decimals = 2, big = false, from, placeholder, onBad }) {
  const show = (/** @type {any} */ v) => (typeof v === "number" && Number.isFinite(v) ? num(v, decimals) : "");
  const [text, setText] = useState(show(value));
  const [note, setNote] = useState("");
  // Valeur à laquelle la saisie a été ramenée : la ligne s'efface quand la valeur change d'ailleurs (série suivante…).
  const noteFor = useRef(/** @type {number|null} */ (null));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(show(value));
    if (note && value !== noteFor.current) setNote("");
  }, [value]);
  const clamp = (/** @type {number} */ v) => Math.min(max, Math.max(min, Math.round(v * 1000) / 1000));
  const bump = (/** @type {number} */ d) => {
    setNote("");
    const empty = !(typeof value === "number" && Number.isFinite(value));
    const base = empty ? 0 : /** @type {number} */ (value);
    // Sur un pas de 2,5 kg, on revient d'abord sur la grille (41 → 42,5 et pas 43,5).
    const raw = empty && typeof from === "number" ? from
      : d > 0 ? Math.floor(base / step + 1e-9) * step + step : Math.ceil(base / step - 1e-9) * step - step;
    const v = clamp(raw);
    haptic("tick");
    setText(show(v));
    onChange(v);
  };
  const commit = () => {
    focused.current = false;
    const n = parseTyped(text, unit);
    if (!Number.isFinite(n)) {
      if (!text.trim() || text === show(value)) { setText(show(value)); return; }
      noteFor.current = onBad ? null : /** @type {number|null} */ (value ?? null);
      setNote("Pas compris : écris un nombre.");
      if (onBad) { setText(""); onBad(); } else setText(show(value));
      return;
    }
    const v = clamp(n);
    // Ramené au plafond (ou au plancher) : on le dit, pas en silence.
    const said = clampNote(n, min, max, unit, decimals);
    noteFor.current = said ? v : null;
    setNote(said);
    setText(show(v));
    if (v !== value) onChange(v);
  };
  return html`<div class=${cx("sa-num", big && "big")} role="group" aria-label=${label}>
    <button type="button" class="sa-num-btn" data-rapid aria-label=${`${label} : moins ${num(step, 2)}`} disabled=${typeof value === "number" && value <= min}
      onClick=${() => bump(-step)}><${Icon} name="minus" /></button>
    <label class="sa-num-mid">
      <input class="sa-num-in" inputmode="decimal" enterkeyhint="done" autocomplete="off" value=${text} placeholder=${placeholder} aria-label=${`${label} (${unit})`}
        style=${`width:calc(${Math.max(1, (text || placeholder || "").length) + 0.3}ch + 26px)`}
        onFocus=${(/** @type {any} */ e) => { focused.current = true; try { e.currentTarget.select(); } catch { /* rien */ } }}
        onInput=${(/** @type {any} */ e) => { setText(e.currentTarget.value); if (note) setNote(""); }} onBlur=${commit}
        onKeyDown=${(/** @type {KeyboardEvent} */ e) => { if (e.key === "Enter") { e.preventDefault(); /** @type {any} */ (e.currentTarget).blur(); } }} />
      <span class="sa-num-unit" aria-hidden="true">${unitText || unit}</span>
    </label>
    <button type="button" class="sa-num-btn" data-rapid aria-label=${`${label} : plus ${num(step, 2)}`} disabled=${typeof value === "number" && value >= max}
      onClick=${() => bump(step)}><${Icon} name="plus" /></button>
    <span class=${cx("sa-num-note", !note && "sr-only")} role="status">${note}</span>
  </div>`;
}

/**
 * La question posée sous un poids tapé (« 698 kg, vraiment ? ») : la question, la poser (ou l'ôter), la laisser partir.
 * Un autre nombre tapé puis « Noter » touché : le champ se valide à cet instant. Ôtée tout de suite, la question déplacerait
 * « Noter » sous le doigt et le toucher tomberait à côté ; elle part donc juste après le geste.
 * @typedef {{ v: number, msg: string, fix: number|null, keep: boolean }} WeighAsk
 * @returns {[WeighAsk|null, (q: WeighAsk|null) => void, () => void]}
 */
export function useWeighAsk() {
  const [q, setQ] = useState(/** @type {WeighAsk|null} */ (null)), wait = useRef(0);
  useEffect(() => () => clearTimeout(wait.current), []);
  const put = (/** @type {WeighAsk|null} */ x) => { clearTimeout(wait.current); setQ(x); };
  const leave = () => { clearTimeout(wait.current); wait.current = window.setTimeout(() => setQ(null), 350); };
  return [q, put, leave];
}

/* ================= Rangées de séries ================= */

/**
 * Série notée : touche = corriger. Pastille « Record » si c'en est un.
 * @param {{ s: SetLog, n: number, level: string, onEdit: () => void, fresh?: boolean, label?: string }} p
 */
export function DoneRow({ s, n, level, onEdit, fresh, label }) {
  const extra = level === "expert" && typeof s.rir === "number" ? `RIR ${s.rir}` : feelWord(s.feel);
  // Essentiel : la série en mots, sans « × » à décoder (« 10 répétitions à 4 kg », « 10 répétitions »).
  const words = level === "essentiel";
  const v = words ? setWords(s) : setText(s);
  return html`<button type="button" class=${cx("sa-set done", fresh && "fresh", words && "words")} onClick=${onEdit}
      aria-label=${`${label || `Série ${n}`} : ${v}${extra ? `, ${extra}` : ""}${isRecord(s) ? ", record" : ""}. Modifier`}>
    <span class="sa-set-n" aria-hidden="true"><${Icon} name="check" stroke=${3} /></span>
    <span class="sa-set-k">${label || `Série ${n}`}</span>
    <span class="sa-set-v tnum">${v}</span>
    ${isRecord(s) ? html`<span class="sa-pr"><${Icon} name="trophy" />Record</span>` : extra ? html`<span class="sa-set-f">${extra}</span>` : null}
    <${Icon} name="pencil" class="sa-set-edit" />
  </button>`;
}

/* ================= Ressenti ================= */

/**
 * Ressenti d'une série : trois mots (Essentiel, Complet) ou répétitions en réserve (Expert).
 * @param {{ level: string, s: SetLog, onFeel: (patch: {feel?: string, rir?: number}) => void, compact?: boolean }} p
 */
export function FeelPicker({ level, s, onFeel, compact }) {
  if (level === "expert") {
    return html`<div class=${cx("sa-feel", compact && "compact")} role="group" aria-label="Répétitions en réserve">
      ${RIRS.map(r => html`<button type="button" key=${r} aria-pressed=${String(s.rir === r || (r === 4 && (s.rir || 0) > 4))}
          aria-label=${r === 4 ? "4 répétitions ou plus en réserve" : `${r} en réserve`}
          onClick=${() => { haptic("tick"); onFeel({ rir: r }); }}>${r === 4 ? "4+" : String(r)}</button>`)}
    </div>`;
  }
  return html`<div class=${cx("sa-feel", compact && "compact")} role="group" aria-label="Comment c'était ?">
    ${FEELS.map(f => html`<button type="button" key=${f.value} aria-pressed=${String(s.feel === f.value)}
        onClick=${() => { haptic("tick"); onFeel({ feel: f.value }); }}>${f.label}</button>`)}
  </div>`;
}

/**
 * Intensité d'une douleur, de 1 à 10, avec le mot (« Gêne légère » … « Douleur très forte »). Dix touches de 48 px de
 * haut : deux rangées de cinq sur téléphone, une rangée (avec la légende) sur grand écran. `none` : « Aucune douleur » (0)
 * au-dessus, pour une douleur déjà notée (jamais « plus mal », qui se lit aussi « davantage »).
 * @param {{ score: number|null, onPick: (n: number) => void, label?: string, none?: boolean }} p
 */
export function PainScale({ score, onPick, label = "Intensité de 1 à 10", none = false }) {
  return html`<div class="sa-scale-wrap">
    ${none && html`<button type="button" class="sa-scale-none" aria-pressed=${String(score === 0)} onClick=${() => { haptic("tick"); onPick(0); }}><${Icon} name="circle-check" size=${18} />Aucune douleur</button>`}
    <div class="sa-scale" role="group" aria-label=${label}>
      ${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => html`<button type="button" key=${n} class=${n >= 7 ? "hi" : n >= 4 ? "mid" : "lo"}
          aria-pressed=${String(score === n)} aria-label=${`${n} sur 10, ${painWord(n).toLowerCase()}`} onClick=${() => { haptic("tick"); onPick(n); }}>${n}</button>`)}
    </div>
    <div class="sa-scale-legend xs muted" aria-hidden="true"><span>Gêne légère</span><span>Forte</span></div>
  </div>`;
}

/* ================= Divers ================= */

/** Fin d'une étape : une ligne verte ; « Suivant : … » est le bouton du dock (`Running`). @param {{ text: string }} p */
export function StepDone({ text }) {
  return html`<div class="sa-stepdone"><span class="sa-stepdone-ico"><${Icon} name="check" stroke=${3} /></span><span class="strong grow wrap-any">${text}</span></div>`;
}

/**
 * Le seul bouton plein de la séance est dans le dock du bas, toujours à la même place : l'étape affichée y pose le sien (« Série
 * faite », « Mobilité faite », « Lancer le chrono », « +1 tour »). `label` vide : rien.
 * @param {import("./session-run.js").SetDo|undefined} setDo @param {string} label @param {() => void} go
 * @param {{ icon?: string, disabled?: boolean, ready?: boolean }} [o] `ready` : il lance la série d'après et finit le repos ; il ne note rien
 */
export function useDock(setDo, label, go, { icon = "check", disabled = false, ready = false } = {}) {
  const ref = useRef(go);
  ref.current = go;
  useLayoutEffect(() => {
    if (!setDo || !label) return undefined;
    /** @type {import("./session-run.js").DockDo} */
    const a = { label, icon, disabled, ready, go: () => { ref.current(); } };
    setDo(a);
    return () => setDo(x => (x === a ? null : x));
  }, [label, icon, disabled, ready, setDo]);
}

/** Pastille « Remplacé : … ». @param {{ why: string }} p */
export function SubPill({ why }) {
  const t = String(why || ""), own = t.startsWith("Remplacé "); // « Remplacé par l'app pour ménager ton genou : … » (RC1-08)
  return html`<div class="sa-sub"><${Icon} name="repeat" /><span><b>Remplacé</b>${own ? t.slice(8) : ` · ${t}`}</span></div>`;
}
