// @ts-check
/**
 * « Ce midi, comme hier », « petit déj comme d'habitude » dictés : le repas déjà noté, retrouvé sur le téléphone, devient une ligne de
 * l'aperçu avec son vrai nom et ses chiffres. Plusieurs possibles, ou aucun : une carte le demande. « Ce midi une quiche, ce soir pareil » :
 * celui qui vient d'être dit. Pur.
 */
import * as E from "../../engine/index.js";
import { sameWhen } from "./meal-again.js";

/** @typedef {import("../../lib/types.js").World} World */

/**
 * La ligne d'un repas refait. `same` : sa sous-ligne (« comme hier midi ») ; `from` : les mots de l'élève (la carte qui demandait lequel
 * s'en va). @param {any} meal @param {{ text: string, same: string, moment?: string|null, day?: any, bare?: boolean }} o `bare` : aucun chiffre (Essentiel)
 */
export function sameLine(meal, { text, same, moment, day, bare = false }) {
  const { kcal, protein, ...m } = E.mealCopy(meal, moment);
  return { type: "repas", ...m, ...(bare || kcal === undefined ? {} : { kcal, ...(protein === undefined ? {} : { protein }) }), same: same || "refait", from: text, ...(day ? { day } : {}) };
}

/** L'ordre des repas d'une journée. */
const ORDER = ["matin", "midi", "gouter", "soir"];
/** Les repas retrouvés, à leur place parmi ceux du même jour : celui de midi avant celui du soir. @param {any[]} actions @param {any[]} lines */
function inOrder(actions, lines) {
  const out = [...actions], rank = (/** @type {any} */ a) => ORDER.indexOf(a.moment || E.momentSaid(E.flatWords(a.label))), on = (/** @type {any} */ a) => (a.day ? a.day.date : "");
  for (const l of lines) {
    const later = rank(l) < 0 ? -1 : out.findIndex(a => a.type === "repas" && on(a) === on(l) && rank(a) > rank(l));
    if (later < 0) out.push(l); else out.splice(later, 0, l);
  }
  return out;
}

/**
 * @template {{ actions: any[], rejected: any[] }} A
 * @param {A} a @param {{ w: World, me: import("../../lib/types.js").Client, now: number, today: string }} o @returns {A}
 */
export function withSame(a, { w, me, now, today }) {
  const asks = (/** @type {any} */ r) => !!r && !!r.hint && r.hint.kind === "comme";
  if (!a.rejected.some(asks)) return a;
  /** @type {any[]} */
  const lines = [], rest = [], bare = me.level === "essentiel";
  /** Le dernier repas retrouvé, et celui dit en toutes lettres juste avant lui. @type {{ line: any, meal: any }|null} */
  let last = null;
  for (const r of a.rejected) {
    const s = asks(r) ? E.sameMealAs(r.raw.text) : null;
    if (!s) { if (!asks(r)) rest.push(r); continue; }
    const text = String(r.raw.text), day = r.day, moment = s.to || r.moment || null;
    const put = (/** @type {any} */ meal, /** @type {string} */ same, /** @type {string|null} */ at) => { const line = sameLine(meal, { text, same, moment: at, day, bare }); lines.push(line); last = { line, meal: r.raw.meal }; };
    // « … et ce soir pareil » : celui qui vient d'être dit, ou retrouvé.
    const said = last && last.meal === r.raw.meal ? last.line : r.raw.meal;
    if (!s.day && !s.usual && !s.last && said) { put(said, "comme juste avant", moment); continue; }
    const again = E.mealsAgain(w, me.id, now, { text, date: day ? day.date : today, moment });
    if (again.sure) put(again.list[0].meal, `comme ${sameWhen(again, today)}`, moment || again.moment);
    // « Comme hier », tout seul : un repas seulement s'il y en a un à retrouver.
    else if (r.hint.alone && !again.list.length) rest.push({ raw: { text }, why: "texte non reconnu" });
    else rest.push({ ...r, hint: { ...r.hint, again } });
  }
  return { ...a, actions: inOrder(a.actions, lines), rejected: rest, ...(lines.length && "reply" in a ? { reply: "" } : {}) };
}
