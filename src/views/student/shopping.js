// @ts-check
/* « Ma liste de courses » : ce que demande la journée type pour trois ou sept jours, rangé par rayon. On coche dans le magasin ; les coches
   restent sur ce téléphone, et la liste commencée ne bouge plus jusqu'à la fin de ses jours. */
import { html, useState } from "../../lib/html.js";
import { LS_PREFIX } from "../../config.js";
import { haptic } from "../../lib/haptics.js";
import { copyText } from "../../lib/clipboard.js";
import { fmtDM } from "../../lib/dates.js";
import { plural } from "../../lib/format.js";
import * as E from "../../engine/index.js";
import { Button, Segmented } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { Sheet } from "../../ui/sheet.js";
import { useToast } from "../../ui/screen.js";

/** @typedef {{ id: string, n: number, from: string, got: string[] }} Kept la liste commencée : à qui, combien de jours, depuis quand, ce qui est dans le panier */
/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
const COURSES_KEY = `${LS_PREFIX}courses`;
/** À qui est la liste : un espace remis à neuf (`createdAt`) l'oublie avec le reste. @param {World} w @param {Client} me */
const whose = (w, me) => `${me.id}:${w.createdAt || 0}`;
/** @param {string} id @returns {Kept|null} */
function kept(id) {
  try { const k = JSON.parse(localStorage.getItem(COURSES_KEY) || "null"); return k && k.id === id && typeof k.from === "string" && Array.isArray(k.got) ? { id, n: k.n === 3 ? 3 : 7, from: k.from, got: k.got.filter((/** @type {unknown} */ x) => typeof x === "string").slice(0, 80) } : null; } catch { return null; }
}
/** @param {Kept} k */
const keep = k => { try { localStorage.setItem(COURSES_KEY, JSON.stringify(k)); } catch { /* téléphone plein : la liste se lit quand même */ } };

/** @param {{ w: World, me: Client, now: number, numbers: boolean, onClose: () => void }} p */
export function ShoppingSheet({ w, me, now, numbers, onClose }) {
  const toast = useToast(), today = E.todayOf(me, now), [got, setGot] = useState(/** @type {Kept} */ (/** @type {any} */ (() => {
    const id = whose(w, me), k = kept(id), l = k && E.shoppingList(w, me.id, now, k.n, k.from);
    return k && k.got.length && l && l.to >= today ? k : { id, n: k ? k.n : 7, from: "", got: [] };
  })));
  const list = E.shoppingList(w, me.id, now, got.n, got.from || undefined);
  if (!list) return null;
  const keys = new Set(list.aisles.flatMap(a => a.items.map(x => x.key))), done = got.got.filter(k => keys.has(k)), all = done.length === list.count;
  /** @param {Kept} k */
  const put = k => { setGot(k); keep(k); };
  /** @param {string} key */
  const tick = key => {
    const on = got.got.includes(key), next = on ? got.got.filter(x => x !== key) : [...got.got, key];
    haptic(!on && done.length + 1 === list.count ? "success" : "tick");
    put({ ...got, from: next.length ? list.from : "", got: next });
  };
  const share = async () => {
    haptic("tap");
    const text = E.shoppingText(list, numbers ? undefined : x => x.name);
    if (typeof navigator.share === "function") { try { await navigator.share({ text }); return; } catch (e) { if (/** @type {any} */ (e)?.name === "AbortError") return; } }
    if (await copyText(text)) toast("Liste copiée : colle-la où tu veux.", { icon: "copy" });
    else toast("La copie n'a pas marché. Fais une capture de la liste.", { icon: "copy", tone: "danger" });
  };
  const can = typeof navigator !== "undefined" && typeof navigator.share === "function";
  return html`<${Sheet} open=${true} onClose=${onClose} title="Ma liste de courses" size="full" footer=${html`<${Button} kind="secondary" block icon=${can ? "share-2" : "copy"} onClick=${share}>${can ? "Envoyer la liste" : "Copier la liste"}<//>`}>
    <div class="stack" style="--gap:16px" data-part="courses">
      <${Segmented} label="Pour combien de jours" value=${got.n} options=${[{ value: 3, label: "3 jours" }, { value: 7, label: "7 jours" }]} onChange=${(/** @type {number} */ n) => { haptic("tick"); put({ ...got, n, from: "", got: [] }); }} />
      <div class="between nu-shop-h"><span class="small sub">${`Du ${list.from.slice(0, 7) === list.to.slice(0, 7) ? Number(list.from.slice(8)) : fmtDM(list.from)} au ${fmtDM(list.to)}`}</span><span class="small strong tnum" aria-live="polite">${all ? "Tout y est !" : `${done.length} sur ${list.count}`}</span></div>
      ${list.aisles.map(a => html`<section key=${a.id}><h2 class="h3">${a.name}</h2><div class="list mt8">${a.items.map(x => {
        const on = got.got.includes(x.key);
        return html`<button type="button" role="checkbox" aria-checked=${String(on)} class="row nu-shop" key=${x.key} onClick=${() => tick(x.key)}><span class="nu-radio-o" aria-hidden="true"><${Icon} name="check" size=${16} stroke=${3} /></span><span class="grow title">${x.name}</span>${numbers && html`<span class="tnum sub">${x.qty}</span>`}</button>`;
      })}</div></section>`)}
      <p class="xs muted">${numbers ? "À acheter : le riz et les pâtes sont en poids sec, la viande en poids cru. Regarde d'abord dans tes placards." : "Regarde d'abord dans tes placards."}</p>
      ${done.length > 0 && html`<div class="nu-links"><button type="button" class="nu-link" onClick=${() => { haptic("tap"); put({ ...got, from: "", got: [] }); }}><${Icon} name="rotate-ccw" size=${18} />Recommencer la liste</button></div>`}
    </div>
  <//>`;
}
/** Combien de choses restent à prendre, sur une liste commencée ; null sinon. @param {World} w @param {Client} me @param {number} now */
export function shoppingLeft(w, me, now) {
  const k = kept(whose(w, me)), l = k && k.got.length ? E.shoppingList(w, me.id, now, k.n, k.from) : null;
  if (!k || !l || l.to < E.todayOf(me, now)) return null;
  return l.aisles.flatMap(a => a.items).filter(x => !k.got.includes(x.key)).length;
}
/** Le mot sous la ligne. @param {number|null} left */
export const shoppingSaid = left => (left === null ? "Trois ou sept jours, par rayon" : left ? `Encore ${plural(left, "chose")} à prendre` : "Tout y est");
