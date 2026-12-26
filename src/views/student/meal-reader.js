// @ts-check
/* La lecture d'un repas par l'IA, hors de tout écran : elle va au bout même si l'élève referme la feuille. Une photo prise sans réseau est
   déjà notée (« Photo à lire ») ; elle se lit seule au retour du réseau ou à la prochaine ouverture. Rien ne part sans un geste : c'est
   l'élève qui a pris la photo. Une photo ne se relit pas en boucle : deux essais par ouverture, puis c'est à lui de le demander. */
import { useEffect, useState } from "../../lib/html.js";
import { getBlob, logError, store } from "../../lib/store.js";
import { addDays } from "../../lib/dates.js";
import { aiAvailable, callAI } from "../../ai/relay.js";
import * as E from "../../engine/index.js";
import { toBase64 } from "../coach/import-file.js";

/** @typedef {import("../../lib/types.js").Food} Food */
/** @typedef {import("../../lib/types.js").Meal} Meal */
/** @typedef {{ question: string, options: { label: string, add?: Food }[] }} Ask */
/**
 * Où en est la lecture d'un repas : en cours, lue (`ask` : ce que la photo ne montre pas), aucun plat sur la photo, ou en panne (`again` : ça
 * vaut la peine de réessayer ; `off` : pas de réseau, elle repartira seule). `tag` : c'est une étiquette.
 * @typedef {{ state: 'lit'|'lu'|'rien'|'panne', msg?: string, again?: boolean, off?: boolean, ask?: Ask|null, tag?: boolean, tries: number }} Reading
 */

/** @type {Map<string, Reading>} */
const READ = new Map();
/** @type {Set<() => void>} */
const eyes = new Set();
/** @param {string} id @param {Reading|null} r */
function put(id, r) {
  if (r) READ.set(id, r); else READ.delete(id);
  eyes.forEach(f => f());
}
/** Où en est la lecture de ce repas, à l'écran. @param {string|null|undefined} id @returns {Reading|null} */
export function useReading(id) {
  const [, draw] = useState(0);
  useEffect(() => { const f = () => draw(n => n + 1); eyes.add(f); return () => { eyes.delete(f); }; }, []);
  return (id && READ.get(id)) || null;
}
/** La question a eu sa réponse, ou l'élève a refermé. @param {string} id */
export const readingDone = id => put(id, null);

/** @param {string} clientId @param {string} date @param {string} mealId @returns {Meal|null} */
const mealAt = (clientId, date, mealId) => { const w = store.get(); return (w && E.mealsOf((E.daysOf(w, clientId) || {})[date]).find(m => m.id === mealId)) || null; };

/** Ce qu'on dit d'une lecture qui n'a pas abouti. @param {string} code @param {string} msg @param {boolean} photo @returns {Pick<Reading, "msg"|"again"|"off">} */
function trouble(code, msg, photo) {
  if (code === "offline") return { off: true, again: true, msg: photo ? "Pas de réseau. Ta photo est gardée : je la lis dès que tu es en ligne." : "Pas de réseau. Ton repas est noté avec tes mots." };
  if (code === "rate_limited" || code === "not_configured") return { again: true, msg };
  return { again: code !== "refused" && code !== "bad_request", msg: photo ? "Je n'arrive pas à lire cette photo pour l'instant." : "Je n'arrive pas à le lire pour l'instant. Il est noté avec tes mots." };
}

/**
 * Lit la photo d'un repas, ses mots (`text`), ou les deux, et y écrit ses aliments. `before` : ce que l'app croyait, quand l'élève corrige.
 * @param {{ clientId: string, date: string, mealId: string, file?: Blob, text?: string, before?: { name: string, g: number }[] }} o @returns {Promise<Reading|null>}
 */
export async function readMeal({ clientId, date, mealId, file, text, before }) {
  const had = READ.get(mealId), meal = mealAt(clientId, date, mealId), photo = !before && !!(meal && meal.blobId) && (!text || !(meal.foods || []).length);
  if (!meal || (had && had.state === "lit")) return had || null;
  const tries = (had ? had.tries : 0) + 1, tell = (/** @type {Omit<Reading, "tries">} */ r) => { const x = { ...r, tries }; put(mealId, x); return x; };
  tell({ state: "lit" });
  try {
    const moment = E.mealMoment(meal, E.tzOf(E.clientOf(store.get(), clientId))) || undefined;
    /** @type {any} */
    const input = { ...(moment ? { moment } : {}), ...(before && before.length ? { before: before.slice(0, 20).map(f => ({ name: f.name, g: f.g })) } : {}) };
    const said = text || (photo && meal.text) || ""; // ce qu'il a écrit sur sa photo aide à la lire
    if (said) input.text = said.slice(0, 600);
    if (photo) {
      const blob = file || await getBlob(/** @type {string} */ (meal.blobId));
      if (!(blob instanceof Blob) || !blob.size) return tell({ state: "panne", msg: "Cette photo n'est plus sur ce téléphone." });
      Object.assign(input, { data: await toBase64(blob), mediaType: blob.type || "image/jpeg" });
    }
    const r = await callAI("repas", input);
    if (!mealAt(clientId, date, mealId)) { put(mealId, null); return null; } // retiré entre-temps, ou un autre espace est ouvert
    if (!r.ok) return tell({ state: "panne", ...trouble(r.error.code, r.error.message, photo) });
    const got = /** @type {any} */ (r).result;
    if (got.danger) return tell({ state: "panne", msg: "Ces mots restent sur ton téléphone." });
    if (got.kind === "rien" || !got.foods.length) return tell(photo ? { state: "rien" } : { state: "panne", msg: "Je n'ai pas reconnu d'aliment. Ton repas est gardé avec tes mots." });
    store.update(photo ? "Photo d'un repas lue" : "Repas lu", w => E.editMeal(w, { clientId, date, mealId, foods: got.foods, sure: got.sure, ...(photo || before ? { label: got.label } : {}) }, Date.now()));
    return tell({ state: "lu", ask: got.ask || null, tag: got.kind === "etiquette" });
  } catch (e) {
    logError("repas:lecture", e);
    return tell({ state: "panne", ...trouble("upstream", "", photo) });
  }
}

let busy = false;
/** Les photos qui attendent, de la plus récente à la plus ancienne (trois jours), l'une après l'autre. @param {string} clientId */
export async function readWaiting(clientId) {
  if (busy || !aiAvailable()) return;
  busy = true;
  try {
    const w = store.get(), me = w && E.clientOf(w, clientId);
    if (!w || !me) return;
    const today = E.todayOf(me, Date.now()), days = E.daysOf(w, clientId) || {};
    for (const date of [today, addDays(today, -1), addDays(today, -2)]) {
      for (const m of E.mealsOf(days[date]).filter(x => x.wait && x.blobId).reverse()) {
        const had = READ.get(m.id);
        if (had && (had.state !== "panne" || !had.again || had.tries >= 2)) continue;
        const r = await readMeal({ clientId, date, mealId: m.id });
        if (r && r.state === "panne" && (r.off || !aiAvailable())) return;
      }
    }
  } finally { busy = false; }
}
/** À poser une fois dans l'app de l'élève : au départ, et chaque fois que le réseau revient. @param {string} clientId */
export function useWaitingMeals(clientId) {
  useEffect(() => {
    const go = () => { void readWaiting(clientId); }, t = setTimeout(go, 2500), back = () => { if (document.visibilityState === "visible") go(); };
    addEventListener("online", go);
    document.addEventListener("visibilitychange", back);
    return () => { clearTimeout(t); removeEventListener("online", go); document.removeEventListener("visibilitychange", back); };
  }, [clientId]);
}
