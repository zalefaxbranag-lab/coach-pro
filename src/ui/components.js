// @ts-check
/* Composants d'interface. Tout texte passé en enfant est échappé par Preact : ne jamais construire de HTML. */
import { html, frTypo, Component, useState, useEffect, useLayoutEffect, useRef } from "../lib/html.js";
import { Icon } from "./icons.js";
import { useReveal } from "./reveal.js";
import { useNav } from "../lib/nav.js";
import { initials, parseTyped, parseEuros, num } from "../lib/format.js";
import { haptic } from "../lib/haptics.js";
import { enterKey } from "./enter.js";
import { logError } from "../lib/store.js";
import { scrollerOf } from "../lib/scroll.js";

const cx = (/** @type {any[]} */ ...a) => a.filter(Boolean).join(" ");

/* ---------- Boutons ---------- */
/**
 * @param {{ kind?: 'primary'|'secondary'|'soft'|'ghost'|'danger'|'danger-soft'|'ok-soft'|'inverse', size?: 's'|'m'|'l',
 *   block?: boolean, icon?: string, iconRight?: string, loading?: boolean, disabled?: boolean, onClick?: (e: any) => any,
 *   type?: 'button'|'submit', label?: string, title?: string, class?: string, children?: any, pressed?: boolean }} p
 */
export function Button({ kind = "primary", size = "m", block, icon, iconRight, loading, disabled, onClick, type = "button", label, title, class: extra, children, pressed }) {
  return html`<button type=${type} class=${cx("btn", kind, size !== "m" && size, block && "block", extra)}
      disabled=${disabled || loading} aria-busy=${loading ? "true" : undefined} aria-label=${label} title=${title}
      aria-pressed=${pressed === undefined ? undefined : String(pressed)} onClick=${onClick}>
    ${loading ? html`<${Icon} name="loader-circle" class="spin-ico" />` : icon && html`<${Icon} name=${icon} />`}
    ${children}
    ${iconRight && html`<${Icon} name=${iconRight} />`}
  </button>`;
}

/** Lien externe présenté comme un bouton (WhatsApp, téléphone…). Ouvre un nouvel onglet sans fuite d'opener.
 * `onClick` : noter le geste, le lien s'ouvre ensuite (ne pas y changer `href` : c'est la nouvelle adresse qui s'ouvrirait).
 * @param {{ href: string, kind?: string, size?: 's'|'m'|'l', block?: boolean, icon?: string, children?: any, label?: string, onClick?: () => void }} p */
export function LinkButton({ href, kind = "secondary", size = "m", block, icon, children, label, onClick }) {
  const external = /^https?:/i.test(href);
  return html`<a class=${cx("btn", kind, size !== "m" && size, block && "block")} href=${href} aria-label=${label} onClick=${onClick}
      target=${external ? "_blank" : undefined} rel=${external ? "noopener noreferrer" : undefined}>
    ${icon && html`<${Icon} name=${icon} />`}${children}
  </a>`;
}

/** @param {{ icon: string, label: string, onClick?: (e: any) => any, kind?: 'plain'|'filled'|'accent'|'soft',
 *   size?: 's'|'m'|'l', badge?: number|string|null, disabled?: boolean, pressed?: boolean, class?: string }} p */
export function IconButton({ icon, label, onClick, kind = "plain", size = "m", badge, disabled, pressed, class: extra }) {
  return html`<button type="button" class=${cx("icon-btn", kind !== "plain" && kind, size !== "m" && size, extra)}
      aria-label=${label} title=${label} onClick=${onClick} disabled=${disabled}
      aria-pressed=${pressed === undefined ? undefined : String(pressed)}>
    <${Icon} name=${icon} />
    ${badge ? html`<span class="dot" aria-hidden="true">${badge}</span>` : null}
  </button>`;
}

/* ---------- Cartes, listes, rangées ---------- */
/**
 * Carte. `onClick` la rend activable au clavier (un seul geste : n'y mets pas d'autres boutons).
 * @param {{ pad?: boolean|'l', tint?: boolean, hero?: boolean, flat?: boolean, selected?: boolean,
 *   onClick?: () => any, label?: string, class?: string, style?: any, children?: any }} p
 */
export function Card({ pad = true, tint, hero, flat, selected, onClick, label, class: extra, style, children }) {
  const cls = cx("card", pad === "l" ? "pad-l" : pad && "pad", tint && "tint", hero && "hero", flat && "flat", selected && "selected", onClick && "interactive", extra);
  if (!onClick) return html`<div class=${cls} style=${style}>${children}</div>`;
  /** @param {KeyboardEvent} e */
  const onKey = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClick(); } };
  return html`<div class=${cls} style=${style} role="button" tabindex="0" aria-label=${label} onClick=${onClick} onKeyDown=${onKey}>${children}</div>`;
}

/** @param {{ plain?: boolean, class?: string, children?: any, label?: string }} p */
export function List({ plain, class: extra, children, label }) {
  return html`<div class=${cx("list", plain && "plain", extra)} role=${label ? "list" : undefined} aria-label=${label}>${children}</div>`;
}

/**
 * Rangée de liste. Devant : `avatar` (nœud) ou `icon` (+ `tone`). Derrière : `right` (nœud) ou `meta` (texte) + chevron.
 * @param {{ icon?: string, tone?: 'accent'|'danger'|'warn'|'ok'|'info'|'neutral'|'rose'|'gold'|'flame'|'sky'|'leaf', avatar?: any, title: any, sub?: any,
 *   meta?: any, right?: any, onClick?: () => any, tap?: (e: MouseEvent) => any, chevron?: boolean, selected?: boolean, label?: string, children?: any }} p
 */
export function Row({ icon, tone = "accent", avatar, title, sub, meta, right, onClick, tap, chevron, selected, label, children }) {
  const lead = avatar || (icon && html`<span class=${cx("tile", tone !== "accent" && tone)} aria-hidden="true"><${Icon} name=${icon} /></span>`);
  const body = html`
    ${lead}
    <span class="grow stack" style="--gap:2px">
      <span class="title clamp1">${title}</span>
      ${sub && html`<span class="subline clamp2">${sub}</span>`}
      ${children}
    </span>
    ${right ?? (meta != null && html`<span class="meta">${meta}</span>`)}
    ${(chevron ?? !!onClick) && html`<${Icon} name="chevron-right" class="chev" />`}`;
  return onClick
    ? html`<button type="button" class=${cx("row", selected && "selected")} onClick=${onClick} aria-label=${label} aria-current=${selected ? "true" : undefined}>${body}</button>`
    : html`<div class=${cx("row", selected && "selected", tap && "tap")} onClick=${tap}>${body}</div>`;
}

/* ---------- Identité ---------- */
/** @param {{ person?: {firstName?: string, lastName?: string, hue?: number}|null, size?: 's'|'m'|'l'|'xl',
 *   presence?: 'on'|'live'|null, label?: string, color?: string }} p */
export function Avatar({ person, size = "m", presence, label, color }) {
  const p = person || {};
  const style = color ? `background:${color}` : `--hue:${Number.isFinite(p.hue) ? p.hue : 250}`;
  return html`<span class=${cx("avatar", size !== "m" && size)} style=${style} role=${label ? "img" : undefined}
      aria-label=${label} aria-hidden=${label ? undefined : "true"}>
    ${initials(p.firstName || "", p.lastName || "")}
    ${presence && html`<i class=${cx("presence", presence === "live" && "live")}></i>`}
  </span>`;
}

/* ---------- Badges, statuts ---------- */
/** @param {{ tone?: 'neutral'|'danger'|'warn'|'ok'|'info'|'accent'|'ai'|'solid'|'rose'|'gold'|'flame', icon?: string, title?: string, children?: any, class?: string }} p */
export function Badge({ tone = "neutral", icon, title, children, class: cls }) {
  return html`<span class=${cx("badge", tone !== "neutral" && tone, cls)} title=${title}>${icon && html`<${Icon} name=${icon} />`}<span>${children}</span></span>`;
}
const STATUS_ICON = { danger: "shield-alert", warn: "triangle-alert", ok: "circle-check", info: "info", accent: "circle-dot", neutral: "circle-dot", rose: "droplet", gold: "trophy", flame: "flame" };
/** Un statut ne repose jamais sur la couleur seule : icône + mot. @param {{ tone: 'danger'|'warn'|'ok'|'info'|'accent'|'neutral'|'rose'|'gold'|'flame', label: string, icon?: string }} p */
export function Status({ tone, label, icon }) {
  const long = typeof label === "string" && label.length > 18; // une phrase : elle passe à la ligne au lieu de finir en « … »
  return html`<${Badge} tone=${tone} icon=${icon || STATUS_ICON[tone] || "circle-dot"} class=${long ? "long" : undefined}>${label}<//>`;
}
/** @param {{ label?: string }} p */
export function AiBadge({ label = "Rédigé par l'IA" }) { return html`<${Badge} tone="ai" icon="sparkles">${label}<//>`; }

/* ---------- Choix ---------- */
/** @param {{ pressed?: boolean, onClick?: () => any, icon?: string, count?: number|null, children?: any, label?: string }} p */
export function Chip({ pressed, onClick, icon, count, children, label }) {
  return html`<button type="button" class="chip" aria-pressed=${String(!!pressed)} aria-label=${label} onClick=${onClick}>
    ${icon && html`<${Icon} name=${icon} />`}${children}${count != null && html`<span class="n">${count}</span>`}
  </button>`;
}
/** @param {{ children?: any, label?: string }} p */
export function Chips({ children, label }) { return html`<div class="chips" role="group" aria-label=${label}>${children}</div>`; }

/**
 * @template T
 * @param {{ value: T, options: {value: T, label: string, icon?: string}[], onChange: (v: T) => void, label?: string }} p
 */
export function Segmented({ value, options, onChange, label }) {
  return html`<div class="seg" role="group" aria-label=${label}>
    ${options.map(o => html`<button type="button" key=${String(o.value)} aria-pressed=${String(o.value === value)}
        onClick=${() => { if (o.value !== value) { haptic("tick"); onChange(o.value); } }}>
      ${o.icon && html`<${Icon} name=${o.icon} />`}<span class="clamp1">${o.label}</span>
    </button>`)}
  </div>`;
}
/** Grandes cases à choisir (forme du jour, objectifs…). @template T
 * @param {{ value: T|null|undefined, options: {value: T, label: string, icon?: string, sub?: string}[], onChange: (v: T) => void, label?: string, cols?: number }} p */
export function Choices({ value, options, onChange, label, cols }) {
  const n = cols || Math.min(options.length, 4);
  return html`<div class="grid4" role="group" aria-label=${label} style=${`grid-template-columns:repeat(${n},minmax(0,1fr))`}>
    ${options.map(o => html`<button type="button" class="choice" key=${String(o.value)} aria-pressed=${String(o.value === value)}
        onClick=${() => { haptic("tick"); onChange(o.value); }}>
      ${o.icon && html`<${Icon} name=${o.icon} />`}<span>${o.label}</span>${o.sub && html`<span class="xs muted">${o.sub}</span>`}
    </button>`)}
  </div>`;
}

/** Interrupteur. @param {{ checked: boolean, onChange: (v: boolean) => void, label: string, disabled?: boolean }} p */
export function Toggle({ checked, onChange, label, disabled }) {
  return html`<button type="button" class="toggle" role="switch" aria-checked=${String(!!checked)} aria-label=${label}
    disabled=${disabled} onClick=${() => { haptic("tick"); onChange(!checked); }}></button>`;
}
/** Case à cocher ronde-carrée. @param {{ checked: boolean, onChange: (v: boolean) => void, label: string }} p */
export function Check({ checked, onChange, label }) {
  return html`<button type="button" class="check" role="checkbox" aria-checked=${String(!!checked)} aria-label=${label}
    onClick=${() => { haptic(checked ? "tick" : "success"); onChange(!checked); }}><${Icon} name="check" stroke=${3} /></button>`;
}
/** Rangée avec interrupteur. @param {{ title: any, sub?: any, checked: boolean, onChange: (v: boolean) => void, icon?: string, tone?: any, disabled?: boolean }} p */
export function ToggleRow({ title, sub, checked, onChange, icon, tone, disabled }) {
  // Toute la rangée bascule l'interrupteur (cible de la largeur de l'écran) ; l'interrupteur reste le contrôle accessible.
  /** @param {MouseEvent} e */
  const tap = e => {
    if (disabled || (e.target instanceof Element && e.target.closest(".toggle, a, button, input, select, textarea"))) return;
    haptic("tick"); onChange(!checked);
  };
  return html`<${Row} icon=${icon} tone=${tone} title=${title} sub=${sub} tap=${tap}
    right=${html`<${Toggle} checked=${checked} onChange=${onChange} label=${typeof title === "string" ? title : "Activer"} disabled=${disabled} />`} chevron=${false} />`;
}

/* ---------- Champs ---------- */
/** @param {{ label?: any, hint?: any, error?: any, children?: any, class?: string }} p */
export function Field({ label, hint, error, children, class: extra }) {
  return html`<label class=${cx("field", extra)}>
    ${label && html`<span class="label">${label}</span>`}
    ${children}
    ${error ? html`<span class="error" role="alert">${error}</span>` : hint && html`<span class="hint">${hint}</span>`}
  </label>`;
}
/**
 * Champ texte contrôlé. `onInput(valeur)`. `onEnter` = Entrée ; sans lui, la touche fait ce qu'elle dit (`enterKeyHint`, ui/enter.js).
 * @param {{ value: string, onInput: (v: string) => void, placeholder?: string, type?: string, inputMode?: string,
 *   maxLength?: number, autoFocus?: boolean, onEnter?: () => void, label?: string, class?: string, enterKeyHint?: string,
 *   autoComplete?: string, disabled?: boolean, id?: string, onBlur?: () => void }} p
 */
export function Input({ value, onInput, placeholder, type = "text", inputMode, maxLength = 200, autoFocus, onEnter, label, class: extra, enterKeyHint, autoComplete = "off", disabled, id, onBlur }) {
  const ref = useRef(/** @type {HTMLInputElement|null} */ (null));
  useEffect(() => { if (autoFocus) ref.current?.focus(); }, []);
  return html`<input ref=${ref} id=${id} class=${cx("input", extra)} type=${type} value=${value ?? ""} placeholder=${placeholder}
    inputmode=${inputMode} maxlength=${maxLength} aria-label=${label} enterkeyhint=${enterKeyHint} autocomplete=${autoComplete}
    autocorrect="on" spellcheck=${type === "text" ? "true" : "false"} disabled=${disabled} onBlur=${onBlur}
    onInput=${(/** @type {any} */ e) => onInput(e.currentTarget.value)}
    onKeyDown=${(/** @type {KeyboardEvent} */ e) => { if (e.key === "Enter" && onEnter && !e.isComposing) { e.preventDefault(); onEnter(); } else enterKey(e); }} />`;
}
/**
 * Ajuste une zone de texte à son contenu, jusqu'à 40 % de l'écran (au-delà, elle défile en elle-même : le bouton d'envoi
 * reste à portée). Pas encore affichée : rien à mesurer. @param {HTMLTextAreaElement} el
 */
function fitText(el) {
  if (!el.scrollHeight) return;
  // Mesurer demande de la replier : la page garde sa place pendant ce temps.
  const sc = scrollerOf(el), top = sc ? sc.scrollTop : 0;
  el.style.height = "auto";
  const want = el.scrollHeight + el.offsetHeight - el.clientHeight, max = Math.max(140, Math.round(innerHeight * 0.4));
  el.style.height = `${Math.min(want, max)}px`;
  if (sc && sc.scrollTop !== top) sc.scrollTop = top;
}
/** Le texte tel qu'on le tape : l'espace insécable d'affichage redevient une espace. @param {string} s */
const typed = s => s.replace(/\u00a0/g, " ");
/**
 * Zone de texte de plusieurs lignes : elle grandit avec ce qu'on écrit, et un texte déjà prêt se lit en entier avant de
 * partir. `rows` : sa hauteur de départ ; avec une seule ligne (un fil), l'écran règle lui-même sa hauteur.
 * Un texte prérempli suit la typographie de l'app (un « ? » ne commence jamais une ligne) ; ce qu'on tape n'est jamais
 * réécrit sous le curseur, et `onInput` rend toujours des espaces ordinaires.
 * @param {{ value: string, onInput: (v: string) => void, placeholder?: string, rows?: number, maxLength?: number,
 *   autoFocus?: boolean, label?: string, class?: string, onSubmit?: () => void, fit?: boolean }} p `fit` : une ligne qui grandit avec le texte
 */
export function TextArea({ value, onInput, placeholder, rows = 4, maxLength = 4000, autoFocus, label, class: extra, onSubmit, fit = false }) {
  const ref = useRef(/** @type {HTMLTextAreaElement|null} */ (null)), grow = rows > 1 || fit;
  useEffect(() => { if (autoFocus) ref.current?.focus(); }, []);
  useLayoutEffect(() => { if (grow && ref.current) fitText(ref.current); }, [value, grow]);
  // Section dépliée, téléphone tourné : une autre largeur, un autre nombre de lignes.
  useEffect(() => {
    const el = ref.current;
    if (!grow || !el || typeof ResizeObserver !== "function") return;
    let wide = el.clientWidth;
    const ro = new ResizeObserver(() => { if (el.clientWidth !== wide) { wide = el.clientWidth; fitText(el); } });
    ro.observe(el);
    return () => ro.disconnect();
  }, [grow]);
  const el = ref.current, text = value ?? "", shown = el && typed(el.value) === typed(text) ? el.value : frTypo(text);
  return html`<textarea ref=${ref} class=${cx("textarea", grow && "grow-text", extra)} rows=${rows} value=${shown} placeholder=${placeholder}
    maxlength=${maxLength} aria-label=${label} onInput=${(/** @type {any} */ e) => onInput(typed(e.currentTarget.value))}
    onKeyDown=${(/** @type {KeyboardEvent} */ e) => { if (onSubmit && e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); onSubmit(); } }}></textarea>`;
}
/** @template T @param {{ value: T, options: {value: T, label: string}[], onChange: (v: T) => void, label?: string }} p */
export function Select({ value, options, onChange, label }) {
  const idx = options.findIndex(o => o.value === value);
  return html`<select class="select" aria-label=${label} value=${String(idx)}
      onChange=${(/** @type {any} */ e) => { const o = options[Number(e.currentTarget.value)]; if (o) onChange(o.value); }}>
    ${options.map((o, i) => html`<option key=${i} value=${String(i)}>${o.label}</option>`)}
  </select>`;
}
/** @param {{ value: string, onInput: (v: string) => void, placeholder?: string, label?: string, autoFocus?: boolean }} p */
export function SearchInput({ value, onInput, placeholder = "Rechercher", label = "Rechercher", autoFocus }) {
  return html`<div class="search">
    <${Icon} name="search" />
    <${Input} value=${value} onInput=${onInput} placeholder=${placeholder} label=${label} type="search" enterKeyHint="search" autoFocus=${autoFocus} />
  </div>`;
}

/**
 * Nombre avec − / + et saisie directe (« 72,5 » accepté). `onChange(nombre|null)`.
 * @param {{ value: number|null|undefined, onChange: (v: number|null) => void, step?: number, min?: number, max?: number,
 *   unit?: string, label: string, decimals?: number, allowEmpty?: boolean }} p
 */
export function Stepper({ value, onChange, step = 1, min = 0, max = 9999, unit, label, decimals = 1, allowEmpty = false }) {
  const show = (/** @type {any} */ v) => (Number.isFinite(v) ? num(v, decimals) : "");
  const [text, setText] = useState(show(value));
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setText(show(value)); }, [value]);
  // Décimales utiles : celles du pas et de la valeur (2,5 kg depuis 50 → 52,5 ; 1 depuis 52,5 → 53,5), 3 au plus.
  const places = (/** @type {number} */ x) => Math.min(3, (String(x).split(".")[1] || "").length);
  const bump = (/** @type {number} */ d) => {
    const base = Number.isFinite(value) ? /** @type {number} */ (value) : 0;
    const q = 10 ** Math.max(places(step), places(base));
    const v = Math.min(max, Math.max(min, Math.round((base + d) * q) / q));
    haptic("tick"); setText(show(v)); onChange(v);
  };
  const commit = () => {
    focused.current = false;
    const t = text.trim();
    if (!t) { if (allowEmpty) onChange(null); else setText(show(value)); return; }
    // Un montant se lit comme un montant : « 1.500 » fait 1 500 €, pas 1,50 € ; « 1e3 » est refusé.
    const n = unit === "€" ? parseEuros(t) : parseTyped(t, unit); // « 66 kg » se lit 66 (VE-11)
    if (n == null || !Number.isFinite(n)) { setText(show(value)); return; }
    const v = Math.min(max, Math.max(min, n));
    setText(show(v)); onChange(v);
  };
  return html`<div class="stepper" role="group" aria-label=${label}>
    <button type="button" class="icon-btn filled s" aria-label=${`${label} : moins`} onClick=${() => bump(-step)}><${Icon} name="minus" /></button>
    <input class="input num" inputmode="decimal" value=${text} aria-label=${label}
      onFocus=${(/** @type {any} */ e) => { focused.current = true; try { e.currentTarget.select(); } catch { /* rien */ } }}
      onInput=${(/** @type {any} */ e) => setText(e.currentTarget.value)} onBlur=${commit}
      onKeyDown=${(/** @type {KeyboardEvent} */ e) => { if (e.key === "Enter") { e.preventDefault(); /** @type {any} */ (e.currentTarget).blur(); } }} />
    <button type="button" class="icon-btn filled s" aria-label=${`${label} : plus`} onClick=${() => bump(step)}><${Icon} name="plus" /></button>
    ${unit && html`<span class="unit">${unit}</span>`}
  </div>`;
}

/* ---------- Progrès et chiffres ---------- */
/** @param {{ value: number, tone?: 'accent'|'ok'|'warn'|'danger', label?: string, height?: number }} p */
export function ProgressBar({ value, tone = "accent", label, height }) {
  const v = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  return html`<div class=${cx("bar", tone !== "accent" && tone)} role="progressbar" aria-label=${label}
      aria-valuemin="0" aria-valuemax="100" aria-valuenow=${Math.round(v * 100)} style=${height ? `height:${height}px` : undefined}>
    <i style=${`width:${v * 100}%`}></i>
  </div>`;
}
/**
 * Chiffre clé. `delta` = texte de variation ; `good` dit si la variation est bonne (couleur + flèche, jamais la couleur seule).
 * @param {{ k: any, v: any, delta?: string|null, dir?: 'up'|'down'|'flat', good?: boolean|null, sub?: any }} p
 */
export function Stat({ k, v, delta, dir = "flat", good = null, sub }) {
  const tone = good == null ? "flat" : good ? "up" : "down";
  const ico = dir === "up" ? "trending-up" : dir === "down" ? "trending-down" : null;
  // « 12 345,67 € » dans une demi-largeur de téléphone : plus petit, jamais hors de sa carte.
  const n = typeof v === "string" ? v.length : 0;
  return html`<div class="stat">
    <span class="k">${k}</span>
    <span class=${cx("v", n >= 12 ? "xlong" : n >= 9 && "long")}>${v}</span>
    ${delta && html`<span class=${cx("d", tone)}>${ico && html`<${Icon} name=${ico} />`}${delta}</span>`}
    ${sub && html`<span class="xs muted">${sub}</span>`}
  </div>`;
}

/* ---------- États ---------- */
/** @param {{ icon?: string, title: any, text?: any, action?: any }} p */
export function Empty({ icon = "inbox", title, text, action }) {
  return html`<div class="empty">
    <div class="ico"><${Icon} name=${icon} /></div>
    <div class="h3">${title}</div>
    ${text && html`<div class="small">${text}</div>`}
    ${action && html`<div class="mt8">${action}</div>`}
  </div>`;
}
/** @param {{ w?: string|number, h?: number, r?: number }} p */
export function Skeleton({ w = "100%", h = 16, r = 10 }) {
  return html`<div class="skeleton" aria-hidden="true" style=${`width:${typeof w === "number" ? `${w}px` : w};height:${h}px;border-radius:${r}px`}></div>`;
}
/** @param {{ tone?: 'neutral'|'warn'|'danger'|'ok'|'info'|'ai', icon?: string, title?: any, children?: any, action?: any }} p */
export function Notice({ tone = "neutral", icon, title, children, action }) {
  const ico = icon || { warn: "triangle-alert", danger: "shield-alert", ok: "circle-check", info: "info", ai: "sparkles", neutral: "info" }[tone];
  return html`<div class=${cx("notice", tone !== "neutral" && tone)}>
    <${Icon} name=${ico} />
    <div class="grow stack" style="--gap:4px">
      ${title && html`<div class="strong">${title}</div>`}
      ${children && html`<div>${children}</div>`}
      ${action && html`<div class="mt4">${action}</div>`}
    </div>
  </div>`;
}

/* ---------- Titres et navigation ---------- */
/** @param {{ title: any, action?: any, id?: string }} p */
export function SectionHead({ title, action, id }) {
  return html`<div class="section-head"><h2 class="h3" id=${id}>${title}</h2>${action}</div>`;
}
/** Grand titre de page (onglets racines). @param {{ eyebrow?: any, title: any, right?: any }} p */
export function PageHead({ eyebrow, title, right }) {
  return html`<header class="page-head">
    <div class="grow">${eyebrow && html`<div class="eyebrow">${eyebrow}</div>`}<h1 class="h1">${title}</h1></div>
    ${right && html`<div class="hstack none">${right}</div>`}
  </header>`;
}
/**
 * Barre du haut des pages secondaires. `back` : true (« Retour ») ou un libellé ; `onBack` sinon nav.back().
 * @param {{ title?: any, back?: boolean|string, onBack?: () => void, right?: any, fallback?: string }} p
 */
export function TopBar({ title, back = true, onBack, right, fallback }) {
  const nav = useNav();
  const label = typeof back === "string" ? back : "Retour";
  return html`<div class="topbar">
    <div class="side">${back && html`<button type="button" class="back-btn" onClick=${() => (onBack ? onBack() : nav.back(fallback))} aria-label=${label}>
      <${Icon} name="chevron-left" /><span>${label}</span></button>`}</div>
    <div class="title" role="heading" aria-level="1">${title}</div>
    <div class="side r">${right}</div>
  </div>`;
}
/** @typedef {{ id: string, label: string, icon: string, badge?: number|null }} TabDef */
/** Onglets du bas (mobile). @param {{ tabs: TabDef[], active: string, onSelect: (id: string) => void }} p */
export function TabBar({ tabs, active, onSelect }) {
  // Une page hors de la barre (« Moi », en haut à droite) : aucun onglet n'est allumé.
  return html`<nav class=${cx("tabbar", !tabs.some(t => t.id === active) && "away")} aria-label="Navigation principale" style=${`--n:${tabs.length};--i:${Math.max(0, tabs.findIndex(t => t.id === active))}`}>
    ${tabs.map(t => html`<button type="button" key=${t.id} aria-current=${t.id === active ? "page" : undefined}
        onClick=${() => { haptic("tick"); onSelect(t.id); }}
        aria-label=${t.badge ? `${t.label}, ${t.badge} à voir` : t.label}>
      <${Icon} name=${t.icon} />
      <span class="lbl">${t.label}</span>
      ${t.badge ? html`<span class="dot" aria-hidden="true">${t.badge > 99 ? "99+" : t.badge}</span>` : null}
    </button>`)}
  </nav>`;
}
/** Barre latérale (écran large). @param {{ brand: {mark: string, name: string}, tabs: TabDef[], active: string, onSelect: (id: string) => void, foot?: any }} p */
export function SideNav({ brand, tabs, active, onSelect, foot }) {
  return html`<nav class="sidebar" aria-label="Navigation principale">
    <div class="brand"><span class="mark" aria-hidden="true">${brand.mark}</span><span class="name clamp1">${brand.name}</span></div>
    ${tabs.map(t => html`<button type="button" key=${t.id} class="side-link" aria-current=${t.id === active ? "page" : undefined} onClick=${() => onSelect(t.id)}>
      <${Icon} name=${t.icon} /><span class="clamp1">${t.label}</span>${t.badge ? html`<span class="count">${t.badge}</span>` : null}
    </button>`)}
    ${foot && html`<div class="side-foot">${foot}</div>`}
  </nav>`;
}
/** Section repliable (« Tout roule (12) »). @param {{ title: any, count?: number, defaultOpen?: boolean, children?: any }} p */
export function Collapsible({ title, count, defaultOpen = false, children }) {
  const [open, setOpen] = useState(defaultOpen), box = useReveal(open, { atMount: false });
  return html`<div ref=${box}>
    <button type="button" class="row" style="min-height:48px;padding-left:4px;padding-right:4px" aria-expanded=${String(open)} onClick=${() => setOpen(!open)}>
      <span class="h3 grow" style="font-size:16px">${title}${count != null && html` <span class="muted tnum">(${count})</span>`}</span>
      <${Icon} name=${open ? "chevron-up" : "chevron-down"} class="chev" />
    </button>
    ${open && html`<div class="mt8">${children}</div>`}
  </div>`;
}
/** Onglets horizontaux défilants (sections d'une fiche). @param {{ tabs: {id: string, label: string, count?: number|null}[], active: string, onSelect: (id: string) => void, label?: string }} p */
export function Tabs({ tabs, active, onSelect, label }) {
  const strip = useRef(/** @type {HTMLDivElement|null} */ (null));
  // Petit écran : la rangée glisse sur le côté. L'onglet ouvert reste entier à l'écran, même ouvert par un lien.
  useLayoutEffect(() => {
    const s = strip.current, el = s && s.querySelector('[aria-pressed="true"]');
    if (!s || !el || s.scrollWidth <= s.clientWidth) return;
    const box = s.getBoundingClientRect(), r = el.getBoundingClientRect();
    if (r.right > box.right - 2) s.scrollLeft += r.right - box.right + 2;
    else if (r.left < box.left + 2) s.scrollLeft -= box.left - r.left + 2;
  }, [active]);
  return html`<div class="chips" role="group" aria-label=${label} ref=${strip}>${tabs.map(t => html`<${Chip} key=${t.id} pressed=${t.id === active} count=${t.count} onClick=${() => onSelect(t.id)}>${t.label}<//>`)}</div>`;
}

/* ---------- Barrière d'erreur ---------- */
/** Toute vue est enveloppée : jamais d'écran blanc. Props : { children, onReset?, where? }. */
export class ErrorBoundary extends Component {
  constructor(/** @type {any} */ props) { super(props); this.state = { error: null }; }
  static getDerivedStateFromError(/** @type {any} */ error) { return { error }; }
  componentDidCatch(/** @type {any} */ error) { logError(`vue:${/** @type {any} */ (this.props).where || "?"}`, error); }
  render() {
    const props = /** @type {{children?: any, onReset?: () => void, where?: string}} */ (this.props);
    if (!/** @type {any} */ (this.state).error) return props.children;
    const reset = () => { this.setState({ error: null }); props.onReset?.(); };
    return html`<div class="crash" role="alert">
      <div class="box">
        <div class="empty" style="padding:0"><div class="ico"><${Icon} name="triangle-alert" /></div></div>
        <div class="h2">Un souci sur cet écran</div>
        <div class="sub">Tes données sont intactes. Reviens en arrière et réessaie.</div>
        <${Button} kind="primary" icon="arrow-left" onClick=${reset}>Revenir<//>
      </div>
    </div>`;
  }
}
