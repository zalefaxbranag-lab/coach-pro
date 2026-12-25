// @ts-check
/* Inviter toute sa liste d'un coup. Le coach colle ce qu'il a déjà (notes du téléphone, message, tableur) ; l'app y lit une
   personne par ligne (`invite-list.js`) et montre tout de suite ce qu'elle a compris ; il corrige une ligne d'un geste, règle
   ce qui vaut pour tous, et crée tout en une fois (une seule annulation). Rien ne part tout seul : l'écran d'après
   (`invite-send.js`) les envoie une par une. Le texte collé reste sur cet appareil, effacé une fois la liste créée. */
import { html, useState, useMemo, useRef } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { store, useWorld } from "../../lib/store.js";
import * as E from "../../engine/index.js";
import { clean, plural } from "../../lib/format.js";
import { cleanPhone, phoneOk, showPhone } from "../../lib/phone.js";
import { scrollInto } from "../../lib/scroll.js";
import { haptic } from "../../lib/haptics.js";
import { mots } from "../../lib/elision.js";
import { GOALS } from "../../domain/program.js";
import { TopBar, Card, Button, Field, Input, Segmented, Select, Stepper, TextArea, Check, Empty, Notice } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useReveal } from "../../ui/reveal.js";
import { Sheet } from "../../ui/sheet.js";
import { useToast } from "../../ui/screen.js";
import { homeOf } from "../shared/outside-links.js";
import { PhoneField } from "../shared/phone-field.js";
import { LEVEL_INFO, NAME_SLOT, initialForAll, formOf, createInvites, goalLabel, usualPrice, usualWelcome, priceOf, priceText, priceLine } from "./invite-data.js";
import { FirstMessage } from "./invite-hello.js";
import { readList, replaceLines, splitName, splitPeople } from "./invite-list.js";
import { loadDraft, saveDraft, clearDraft } from "./queue-drafts.js";
import { nb } from "./activity-data.js";

/** @typedef {import("./invite-list.js").Person} Person */
/** @typedef {import("./invite-list.js").Fix} Fix */
/** @typedef {import("./invite-data.js").ForAll} ForAll */

/** Brouillon de la liste collée (12 000 caractères, 30 jours). */
export const LIST_KEY = "liste";
export const FORMATS = [{ value: "distance", label: "À distance" }, { value: "presentiel", label: "Présentiel" }, { value: "hybride", label: "Hybride" }];
export const FORMULAS = [{ value: "mensuel", label: "Mensuel" }, { value: "forfait", label: "Forfait" }, { value: "seance", label: "À la séance" }];
// Numéros et prix d'un bloc : sur un petit écran, l'exemple tient en entier et se lit.
const EXAMPLE = "Nadia Bernard 06\u00a012\u00a034\u00a056\u00a078 120\u00a0€\nMarc, perte de poids, 90\u00a0€/mois\nPaul, 10\u00a0séances 450\u00a0€";

/** La ligne n'a pas donné une personne : elle se corrige avant de se cocher. @param {Person} p */
const unclear = p => p.issue === "deux" || p.issue === "note";
/** Une ligne à rallonge ne remplit pas l'écran. @param {string} s */
const short = s => (s.length > 160 ? `${s.slice(0, 160).trim()}…` : s);
/** Ce qui cloche sur une ligne, en mots. `sure` : le coach a coché, c'est bien quelqu'un d'autre. @param {Person} p @param {string} word @param {boolean} [sure] @returns {string} */
export function issueText(p, word, sure = false) {
  if (p.issue === "peutetre" && sure) return `Même prénom que ${p.twin} : ajoute son nom`;
  if (p.issue === "prenom") return "Il manque le prénom";
  if (p.issue === "deja") return `Déjà dans tes ${mots(word)} : ${p.twin}`;
  if (p.issue === "peutetre") return `Tu suis déjà ${p.twin} : la même personne ?`;
  if (p.issue === "double") return `${p.firstName} ${p.lastName}`.trim() === p.twin ? "Déjà plus haut dans ta liste" : `Même numéro que ${p.twin}, plus haut`;
  if (p.issue === "deux") return "Plusieurs personnes sur la même ligne";
  if (p.issue === "note") return "On dirait une note, pas une personne";
  return p.twin ? `Même prénom que ${p.twin} : ajoute son nom` : "";
}

/** Ce qu'il y a à faire d'une ligne qui nomme plusieurs personnes, une fois découpée. @param {string} lines */
export function splitHint(lines) {
  const [first, ...others] = lines.split("\n");
  if (!others.length) return "Écris une ligne par personne, en commençant par son prénom.";
  if (/\d/.test(others.join(""))) return "Une ligne par personne : vérifie, puis remplace.";
  return /\d/.test(first) ? "Une ligne par personne. Le numéro et le prix sont restés sur la première : complète les autres." : "Une ligne par personne. Ajoute leur numéro et leur prix si tu les as.";
}

/** @param {{ base: string }} props */
export function InviteMany({ base }) {
  const w = useWorld();
  const nav = useNav();
  const toast = useToast();
  const word = w.coach?.word || "élève", words = mots(word);
  const [text, setText] = useState(() => (loadDraft(store.get(), LIST_KEY) || { text: "" }).text);
  const [flip, setFlip] = useState(/** @type {boolean|null} */ (null)), [keep, setKeep] = useState(false);
  const [fixes, setFixes] = useState(/** @type {Record<string, Fix>} */ ({}));
  /** Cochées ou décochées à la main ; sinon : cochée si rien ne cloche. */
  const [picked, setPicked] = useState(/** @type {Record<string, boolean>} */ ({}));
  const [all, setAll] = useState(() => initialForAll(store.get()));
  const [priceRaw, setPriceRaw] = useState(() => priceText(all.price));
  const [more, setMore] = useState(false), moreBox = useReveal(more);
  const [open, setOpen] = useState(/** @type {string|null} */ (null));
  const box = useRef(/** @type {HTMLDivElement|null} */ (null)), out = useRef(/** @type {HTMLDivElement|null} */ (null));
  const code = homeOf(w);
  const read = useMemo(() => readList(text, { clients: w.clients, code, flip, fixes }), [text, w.clients, code, flip, fixes]);
  const isPicked = (/** @type {Person} */ p) => picked[p.key] ?? !p.issue;
  const chosen = read.people.filter(p => p.firstName && isPicked(p));
  const doubts = read.people.filter(p => p.issue && !picked[p.key]).length;
  const editing = read.people.find(p => p.key === open) || null;
  const templates = useMemo(() => E.templatesOf(w), [w.programs]);

  /** @param {string} v */
  const write = v => { setText(v); saveDraft(store.get(), LIST_KEY, v); };
  const area = () => /** @type {HTMLTextAreaElement|null} */ (box.current && box.current.querySelector("textarea"));
  /** Liste collée : ce que l'app a compris vient sous les yeux (sur téléphone, c'est sous la zone de texte). */
  const show = () => setTimeout(() => { area()?.blur(); scrollInto(out.current, "start"); }, 60);
  const paste = async () => {
    let v = "";
    try { v = await navigator.clipboard.readText(); } catch {
      area()?.focus();
      toast(nb("Collage automatique impossible ici : appuie longuement dans la zone, puis « Coller »."), { icon: "clipboard-list" });
      return;
    }
    if (!v.trim()) { toast("Rien à coller : copie d'abord ta liste.", { icon: "clipboard-list" }); return; }
    haptic("success");
    write(text.trim() ? `${text.replace(/\s+$/, "")}\n${v}` : v);
    show();
  };
  const erase = () => {
    const was = text;
    write(""); setFixes({}); setPicked({});
    toast("Liste effacée.", { undo: () => write(was) });
  };
  const usual = usualWelcome(w.coach, NAME_SLOT, all.program !== ""), hello = all.welcome === null ? usual : all.welcome;
  const create = () => {
    if (priceOf(w, priceRaw) === null) { setMore(true); toast("Indique un prix pour tous, par exemple 120 ou 59,90.", { tone: "danger" }); return; }
    if (!chosen.length) return;
    const world = store.get(), forms = chosen.map(p => formOf(world, p, all)), now = Date.now(), n = forms.length, was = text;
    const own = keep ? all.welcome : null;
    const token = store.update(n > 1 ? `Ajout de ${n} ${words}` : "Ajout", x => { const y = createInvites(x, forms, now); return own === null || y === x ? y : E.setCoach(y, { hello: own }, now); });
    if (!token) { toast("Rien n'a pu être ajouté. Réessaie.", { tone: "danger" }); return; }
    // Une liste plus longue que ce que l'app lit d'un coup : la suite attend ici.
    if (read.rest) saveDraft(token, LIST_KEY, read.rest); else clearDraft(token, LIST_KEY);
    haptic("success");
    nav.go(`${base}/inviter?envoyer=1`, { replace: true });
    toast(n > 1 ? `${n} liens prêts.` : "Lien prêt.", { tone: "ok", undo: () => { if (store.revert(token)) saveDraft(token, LIST_KEY, was); } });
  };

  const level = LEVEL_INFO.find(l => l.value === all.level), tpl = templates.find(t => t.id === all.program);
  const summary = [level ? `Suivi ${level.label}` : "", (FORMATS.find(f => f.value === all.format) || FORMATS[0]).label, all.price > 0 ? priceLine(all) : "prix à noter plus tard", goalLabel(all.goal),
    tpl ? tpl.name : all.program ? "programme selon l'objectif" : "programme choisi plus tard"].filter(Boolean).join(" · ");
  const n = chosen.length, some = read.people.length > 0, named = read.people.some(p => p.lastName && !unclear(p));
  return html`<div class="scroll cc-inv-scroll">
    <${TopBar} title="Coller ta liste" fallback=${`${base}/inviter`} />
    <div class="page wide cc-inv cc-many">
      <div class="cc-many-grid">
        <div class="stack" style="--gap:14px">
          ${!some && html`<p class="sub cc-lead">${nb("Colle ta liste comme elle est : notes, message, tableur. Une personne par ligne, l'app range le reste.")}</p>`}
          <${Card}>
            <div class="stack" style="--gap:12px">
              <div class="cc-many-text" ref=${box} onPaste=${(/** @type {ClipboardEvent} */ e) => { if (/\n/.test(e.clipboardData?.getData("text").trim() || "")) show(); }}>
                <${TextArea} value=${text} onInput=${write} rows=${5} maxLength=${12000} label=${`Ta liste ${E.deNom(words)}`} placeholder=${EXAMPLE} />
              </div>
              <div class="hstack cc-many-acts">
                <${Button} kind=${some ? "secondary" : "primary"} icon="clipboard-list" onClick=${paste}>${text.trim() ? "Coller à la suite" : "Coller"}<//>
                ${text.trim() && html`<${Button} kind="ghost" onClick=${erase}>Effacer<//>`}
              </div>
              ${!some && html`<p class="small muted cc-many-hint">${nb("Reconnus : prénom, nom, numéro, prix, formule, objectif, format. Le reste va dans tes notes privées.")}</p>`}
            </div>
          <//>

          <div class=${`card cc-more${more ? " is-open" : ""}`} ref=${moreBox}>
            <button type="button" class="cc-more-head" aria-expanded=${String(more)} aria-controls="cc-many-all" onClick=${() => { haptic("tick"); setMore(!more); }}>
              <span class="grow stack" style="--gap:2px">
                <span class="strong">Pour tous</span>
                <span class="small muted cc-more-sum">${summary}</span>
              </span>
              <${Icon} name=${more ? "chevron-up" : "chevron-down"} class="chev" />
            </button>
            ${more && html`<${AllFields} all=${all} setAll=${setAll} priceRaw=${priceRaw} setPriceRaw=${setPriceRaw} templates=${templates} word=${word} />`}
          </div>
        </div>

        <div class="stack cc-many-read" style="--gap:10px" ref=${out}>
          ${some ? html`<div class="between cc-many-head">
              <p class="strong" role="status">${plural(n, "personne prête", "personnes prêtes")}${doubts > 0 && html`<span class="cc-many-doubt"> · ${doubts} à vérifier</span>`}</p>
              ${read.people.some(p => p.lastName && !p.sure) && html`<button type="button" class="ca-link" onClick=${() => { haptic("tick"); setFlip(!read.flip); }}>Inverser prénom et nom</button>`}
            </div>
            ${named && html`<div class="cc-many-cols small muted" aria-hidden="true"><span>Prénom</span><span>Nom</span></div>`}
            <ul class="list cc-list cc-many-list" aria-label="Personnes reconnues">
              ${read.people.map(p => html`<${PersonRow} key=${p.key} p=${p} f=${formOf(w, p, all)} word=${word} checked=${!!p.firstName && isPicked(p)}
                onCheck=${(/** @type {boolean} */ v) => { if (v && (!p.firstName || unclear(p))) setOpen(p.key); else setPicked(s => ({ ...s, [p.key]: v })); }}
                onOpen=${() => { haptic("tap"); setOpen(p.key); }} />`)}
            </ul>
            <${FirstMessage} text=${hello} changed=${all.welcome !== null && all.welcome.trim() !== usual} onText=${(/** @type {string|null} */ v) => setAll(a => ({ ...a, welcome: v }))}
              keep=${keep} onKeep=${setKeep} when=${`Chacun le lit en arrivant. ${NAME_SLOT} se remplit tout seul.`} />
            ${read.more > 0 && html`<${Notice} icon="info">${nb(`L'app lit ${read.people.length} personnes à la fois. Les ${read.more} suivantes resteront ici, prêtes pour le prochain tour.`)}<//>`}`
          : html`<div class=${`card pad-l cc-many-none${text.trim() ? "" : " still"}`}><${Empty} icon="users" title=${text.trim() ? "Personne de reconnu" : "Ta liste s'affichera ici"}
              text=${text.trim() ? "Écris une personne par ligne, en commençant par son prénom." : "Tu vérifies tout avant de créer quoi que ce soit."} /></div>`}
        </div>
      </div>
      ${some && html`<div class="cc-inv-cta">
        <${Button} kind="primary" size="l" block icon="user-plus" disabled=${!n} onClick=${create}>${n > 1 ? `Créer leurs ${n} liens` : n ? "Créer son lien" : "Coche au moins une personne"}<//>
        <p class="xs muted cc-many-note">${nb("Rien ne part tout seul : tu les envoies ensuite.")}</p>
      </div>`}
    </div>
    <${FixSheet} key=${open || "none"} p=${editing} f=${editing ? formOf(w, editing, all) : null} word=${word} onClose=${() => setOpen(null)}
      onFix=${(/** @type {Fix} */ fix) => { if (!editing) return; setFixes(s => ({ ...s, [editing.key]: { ...s[editing.key], ...fix } })); setPicked(s => { const { [editing.key]: _, ...rest } = s; return editing.issue === "peutetre" ? { ...rest, [editing.key]: true } : rest; }); setOpen(null); }}
      onLines=${(/** @type {string} */ v) => { if (!editing) return; write(replaceLines(text, editing.from, editing.to, v)); setOpen(null); }} />
  </div>`;
}

/**
 * Une personne lue : cochée ou non, ce que l'app a compris, ce qu'elle n'a pas gardé, ce qui cloche. Toucher la ligne : corriger.
 * @param {{ p: Person, f: import("./invite-data.js").InviteForm, word: string, checked: boolean, onCheck: (v: boolean) => void, onOpen: () => void }} props
 */
function PersonRow({ p, f, word, checked, onCheck, onOpen }) {
  // Pas encore une personne : sa ligne, telle quelle.
  const raw = unclear(p), name = (raw ? "" : `${p.firstName} ${p.lastName}`.trim()) || short(p.text), issue = issueText(p, word, checked), sure = checked && p.issue === "peutetre";
  const said = raw ? "" : [p.phone && showPhone(p.phone), (p.price !== null || p.formula && f.price > 0) && priceLine(f), p.goal && goalLabel(p.goal), p.format && (FORMATS.find(x => x.value === p.format) || { label: "" }).label].filter(Boolean).join(" · ");
  return html`<li class=${`cc-many-row${checked ? "" : " off"}`}>
    <${Check} checked=${checked} onChange=${onCheck} label=${`Ajouter ${name}`} />
    <button type="button" class="cc-many-who" onClick=${onOpen} aria-label=${`Corriger ${name}${issue ? `. ${issue}` : ""}`}>
      <span class="grow stack" style="--gap:2px">
        ${!raw && p.firstName && p.lastName ? html`<span class="cc-many-name"><span class="strong wrap-any">${p.firstName}</span><span class="wrap-any">${p.lastName}</span></span>` : html`<span class="strong wrap-any">${name}</span>`}
        ${said && html`<span class="small sub wrap-any">${nb(said)}</span>`}
        ${issue && html`<span class=${`small wrap-any ${p.issue && !sure ? "cc-many-issue" : "muted"}`}>${issue}</span>`}
        ${!raw && p.left && html`<span class="small muted wrap-any">${nb(`En note : ${p.left}`)}</span>`}
      </span>
      <${Icon} name="pencil" class="chev" />
    </button>
  </li>`;
}

/**
 * Corriger une ligne : ses champs ; ou, si elle nomme deux personnes ou ressemble à une note, la ligne elle-même (et un geste
 * pour dire que l'app se trompe : un duo suivi ensemble, un nom à rallonge).
 * @param {{ p: Person|null, f: import("./invite-data.js").InviteForm|null, word: string, onClose: () => void, onFix: (fix: Fix) => void, onLines: (v: string) => void }} props
 */
function FixSheet({ p, f, word, onClose, onFix, onLines }) {
  const [one, setOne] = useState(false);
  const raw = !!p && unclear(p) && !one;
  const [lines, setLines] = useState(() => (p ? (p.issue === "deux" ? splitPeople(p.text) : p.text) : ""));
  const [first, setFirst] = useState(p ? p.firstName : "");
  const [last, setLast] = useState(p ? p.lastName : "");
  const [phone, setPhone] = useState(p && p.phone ? showPhone(p.phone) : "");
  const [goal, setGoal] = useState(p ? p.goal || "" : "");
  const [formula, setFormula] = useState(f ? f.formula : "mensuel");
  const [sessions, setSessions] = useState(f ? f.sessions : 10);
  const [price, setPrice] = useState(f ? priceText(f.price) : "");
  const [note, setNote] = useState(p ? p.left : "");
  const [strict, setStrict] = useState(false);
  const cost = priceOf(store.get(), price);
  const save = () => {
    if (raw) { haptic("success"); onLines(lines); return; }
    if (!clean(first, 40) || !phoneOk(phone) || cost === null) { setStrict(true); haptic("warn"); return; }
    haptic("success");
    onFix({
      firstName: clean(first, 40), lastName: clean(last, 60), phone: phone.trim() ? cleanPhone(phone) || "" : "", goal: /** @type {any} */ (goal) || null, left: clean(note, 300),
      // Resté comme pour tous : la ligne continue de suivre « Pour tous ».
      ...(f && formula === f.formula && cost === f.price && sessions === f.sessions ? {} : { formula: /** @type {any} */ (formula), price: cost, sessions: formula === "forfait" ? sessions : null }),
    });
  };
  return html`<${Sheet} open=${!!p} onClose=${onClose} title=${raw ? "Corriger la ligne" : "Corriger"}
      footer=${html`<${Button} kind="primary" size="l" block onClick=${save}>${raw ? "Remplacer la ligne" : "Enregistrer"}<//>`}>
    ${p && raw && html`<div class="stack" style="--gap:10px">
      <p class="sub">${p.issue === "deux" ? nb(splitHint(splitPeople(p.text))) : nb("Commence par le prénom, puis son numéro et son prix. Une note ? Efface tout, la ligne disparaît.")}</p>
      <${TextArea} value=${lines} onInput=${setLines} rows=${3} maxLength=${4000} label="Ligne à corriger" />
      <button type="button" class="ca-link" onClick=${() => { haptic("tick"); if (p.issue === "note") { const n = splitName(p.firstName); setFirst(n.firstName); setLast(n.lastName); } setOne(true); }}>${p.issue === "deux" ? "Un duo suivi ensemble : une seule fiche" : "C'est bien une personne"}</button>
    </div>`}
    ${p && !raw && html`<div class="stack" style="--gap:14px">
      <p class="small muted wrap-any">${`Ta ligne : « ${short(p.text)} »`}</p>
      ${p.issue && !unclear(p) && html`<p class="small cc-many-issue">${`${issueText(p, word)}${p.issue === "peutetre" ? " Sinon, ajoute son nom." : ""}`}</p>`}
      <div class="cc-many-two">
        <${Field} label="Prénom" error=${strict && !clean(first, 40) ? "Écris son prénom." : null}><${Input} value=${first} onInput=${setFirst} maxLength=${40} enterKeyHint="done" /><//>
        <${Field} label="Nom (facultatif)"><${Input} value=${last} onInput=${setLast} maxLength=${60} enterKeyHint="done" /><//>
      </div>
      ${last.trim() && html`<button type="button" class="ca-link cc-many-swap" onClick=${() => { haptic("tick"); setFirst(last); setLast(first); }}>Inverser prénom et nom</button>`}
      <${PhoneField} value=${phone} onInput=${setPhone} strict=${strict} hint="Pour envoyer le lien directement dans la bonne conversation." />
      <${Field} label="Objectif"><${Select} label="Objectif" value=${goal} onChange=${setGoal} options=${[{ value: "", label: "Comme pour tous" }, ...GOALS.map(g => ({ value: g.id, label: g.label }))]} /><//>
      <div class="field"><span class="label">Formule</span><${Segmented} label="Formule" value=${formula} onChange=${setFormula} options=${FORMULAS} /></div>
      <${PriceFields} formula=${formula} sessions=${sessions} setSessions=${setSessions} raw=${price} setRaw=${setPrice} />
      <${Field} label="Note privée (facultatif)" hint=${nb("Rangée sur sa fiche, visible par toi seulement.")}><${TextArea} value=${note} onInput=${setNote} rows=${2} maxLength=${300} label="Note privée" /><//>
    </div>`}
  <//>`;
}

/** @param {{ formula: string, sessions: number, setSessions: (n: number) => void, raw: string, setRaw: (v: string) => void }} props */
function PriceFields({ formula, sessions, setSessions, raw, setRaw }) {
  const label = formula === "mensuel" ? "Prix par mois" : formula === "forfait" ? "Prix du forfait" : "Prix par séance";
  return html`<div class="cc-inv-prices">
    ${formula === "forfait" && html`<div class="field"><span class="label">Séances</span>
      <${Stepper} label="Nombre de séances du forfait" value=${sessions} min=${1} max=${100} step=${1} decimals=${0} onChange=${(/** @type {number|null} */ v) => { if (v != null) setSessions(Math.round(v)); }} /></div>`}
    <${Field} label=${`${label} (€)`} error=${priceOf(store.get(), raw) !== null ? null : "Indique un montant, par exemple 120 ou 59,90."}>
      <${Input} value=${raw} onInput=${setRaw} inputMode="decimal" placeholder="120" label=${`${label} en euros`} enterKeyHint="done" />
    <//>
  </div>`;
}

/**
 * « Pour tous » : ce qui s'applique là où une ligne ne dit rien.
 * @param {{ all: ForAll, setAll: (f: (a: ForAll) => ForAll) => void, priceRaw: string, setPriceRaw: (v: string) => void, templates: { id: string, name: string }[], word: string }} props
 */
function AllFields({ all, setAll, priceRaw, setPriceRaw, templates, word }) {
  /** @param {Partial<ForAll>} patch */
  const set = patch => setAll(a => ({ ...a, ...patch }));
  return html`<div class="stack cc-more-body" id="cc-many-all" style="--gap:18px">
    <p class="small muted">${nb("Pour ceux dont la ligne ne dit rien. Tout se change ensuite, fiche par fiche.")}</p>
    <div class="field">
      <span class="label" id="cc-many-level">Suivi dans l'app</span>
      <div class="cc-options" role="group" aria-labelledby="cc-many-level">
        ${LEVEL_INFO.map(o => html`<button type="button" key=${o.value} class="cc-option" aria-pressed=${String(all.level === o.value)} onClick=${() => { haptic("tick"); set({ level: o.value }); }}>
          <span class="cc-radio" aria-hidden="true"></span>
          <span class="grow stack" style="--gap:2px"><span class="strong">${o.label}</span><span class="small muted">${nb(o.sub)}</span></span>
        </button>`)}
      </div>
    </div>
    <${Field} label="Objectif"><${Select} label="Objectif" value=${all.goal} onChange=${(/** @type {ForAll['goal']} */ v) => set({ goal: v })} options=${GOALS.map(g => ({ value: g.id, label: g.label }))} /><//>
    <${Field} label="Programme de départ" hint=${all.program === "auto" ? `Chaque ${word} reçoit celui qui va avec son objectif.` : null}>
      <${Select} label="Programme de départ" value=${all.program} onChange=${(/** @type {string} */ v) => set({ program: v })}
        options=${[{ value: "auto", label: "Suggéré selon l'objectif" }, { value: "", label: "Choisir plus tard" }, ...templates.map(t => ({ value: t.id, label: t.name }))]} />
    <//>
    <div class="field"><span class="label">Format</span><${Segmented} label="Format" value=${all.format} onChange=${(/** @type {ForAll['format']} */ v) => set({ format: v })} options=${FORMATS} /></div>
    <div class="stack" style="--gap:14px">
      <div class="field"><span class="label">Formule</span><${Segmented} label="Formule" value=${all.formula} options=${FORMULAS}
        onChange=${(/** @type {ForAll['formula']} */ v) => { const price = usualPrice(store.get(), v); setPriceRaw(priceText(price)); set({ formula: v, price }); }} /></div>
      <${PriceFields} formula=${all.formula} sessions=${all.sessions} setSessions=${(/** @type {number} */ n) => set({ sessions: n })} raw=${priceRaw}
        setRaw=${(/** @type {string} */ v) => { setPriceRaw(v); const p = priceOf(store.get(), v); if (p !== null) set({ price: p }); }} />
      <span class="small muted">${nb(all.formula === "mensuel" ? "Première échéance le jour où chacun commence, puis chaque mois. Rien n'est dû avant."
        : all.formula === "forfait" ? "Forfait à payer le jour où chacun commence. Rien n'est dû avant." : "Chaque séance faite est due. Rien n'est dû avant.")}</span>
    </div>
  </div>`;
}
