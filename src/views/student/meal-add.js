// @ts-check
/* Noter un repas : une photo, des mots, ou « comme hier ». La vue qui a les boutons héberge les feuilles (`useMealAdd`). La photo est notée
   avant même d'être lue : si l'app se ferme ou si le réseau manque, rien n'est perdu (meal-reader.js). */
import { html, useEffect, useRef, useState, Fragment } from "../../lib/html.js";
import { putBlob, store, logError } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { urlFor, release } from "../../lib/audio.js";
import { photoRefused, shrinkPhoto } from "../../lib/photo.js";
import { num } from "../../lib/format.js";
import { aiAvailable } from "../../ai/relay.js";
import * as E from "../../engine/index.js";
import { Button, Empty, Row, TextArea } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { Sheet } from "../../ui/sheet.js";
import { useToast } from "../../ui/screen.js";
import { MealSheet } from "./meal-edit.js";
import { MealAgain } from "./meal-again.js";
import { MealAsk, NO_GUILT, mealQuestion } from "./today-parts.js";
import { perOf } from "../shared/food-ui.js";
import { readMeal } from "./meal-reader.js";
import { markSeenIds, seenIds } from "./seen.js";
import { useFieldSaid } from "./health-said.js";

/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Meal} Meal */
/** À la place d'un repas de la journée type. @typedef {{ planId?: string }} Aim */

const NB = "\u00a0";
/** Assez grand pour lire une étiquette, assez léger pour partir vite en 4G et rester sur le téléphone. */
const SIDE = 1024, QUALITY = 0.75;

/** Le moment d'un repas qu'on note pour un autre jour : le premier où rien n'est noté. @param {Meal[]} meals @param {string} tz */
const freeMoment = (meals, tz) => ["midi", "soir", "matin", "gouter"].find(m => !meals.some(x => E.mealMoment(x, tz) === m)) || "midi";

/**
 * Tout ce qu'il faut pour noter un repas. `photo()` ouvre l'appareil, `library()` les photos du téléphone, `write()` la feuille « Écrire »,
 * `open(id)` un repas déjà noté. `node` : à poser dans la vue, hors de ce qui défile.
 * @param {{ w: World, me: Client|null, date?: string, now: number }} o
 */
export function useMealAdd({ w, me, date, now }) {
  const toast = useToast(), cam = useRef(/** @type {HTMLInputElement|null} */ (null)), lib = useRef(/** @type {HTMLInputElement|null} */ (null));
  const [sheet, setSheet] = useState(/** @type {{ k: 'repas', id: string|null, fresh?: 'neuf'|'doux' }|{ k: 'ecrire' }|{ k: 'refaire' }|{ k: 'photo', then: 'cam'|'lib' }|null} */ (null));
  const [shot, setShot] = useState(""), aim = useRef(/** @type {Aim} */ ({}));
  useEffect(() => () => release(shot), [shot]);
  const today = me ? E.todayOf(me, now) : "", day = date || today, late = day !== today, tz = E.tzOf(me);
  const nu = me ? E.nutritionFor(w, me.id, now, day) : null, coach = w.coach ? w.coach.firstName || "" : "";
  /** @param {'cam'|'lib'} which */
  const pick = which => { const el = which === "cam" ? cam.current : lib.current; if (el) el.click(); };
  /** @param {'cam'|'lib'} which @param {Aim} [to] */
  const ask = (which, to = {}) => {
    haptic("tap");
    aim.current = to;
    if (me && !seenIds(w, me.id, "photo").length) setSheet({ k: "photo", then: which }); else pick(which);
  };
  /** Un repas de la journée type attend à cette heure-ci : la photo prend sa place, et la feuille le dit. */
  const slotNow = () => {
    if (!me || late) return "";
    const p = E.planDay(w, me.id, day, Date.now()), at = E.mealMoment(/** @type {any} */ ({ id: "", at: Date.now(), label: "" }), tz);
    const s = p && p.meals.find(m => m.state === "attente" && m.moment === at);
    return s ? s.id : "";
  };
  /** @param {any} e */
  const onFile = async e => {
    const f = /** @type {File|undefined} */ (e.currentTarget.files && e.currentTarget.files[0]);
    e.currentTarget.value = "";
    if (!f || !me) return;
    const no = photoRefused(f);
    if (no) { toast(no, { tone: "danger" }); return; }
    setShot(urlFor(f)); setSheet({ k: "repas", id: null, fresh: "neuf" });
    try {
      const small = await shrinkPhoto(f, SIDE, QUALITY), blobId = await putBlob(small), planId = aim.current.planId || slotNow();
      const meals = E.mealsOf((E.daysOf(store.get(), me.id) || {})[day]);
      store.update("Photo d'un repas", x => E.logMeal(x, { clientId: me.id, blobId, wait: true, ...(late ? { date: day, moment: freeMoment(meals, tz) } : {}), ...(planId ? { planId, other: true } : {}) }, Date.now()));
      const meal = E.mealsOf((E.daysOf(store.get(), me.id) || {})[day]).find(m => m.blobId === blobId);
      if (!meal) throw new Error("repas pas noté");
      setSheet({ k: "repas", id: meal.id, fresh: "neuf" });
      void readMeal({ clientId: me.id, date: day, mealId: meal.id, file: small });
    } catch (/** @type {any} */ err) {
      logError("repas:photo", err);
      setSheet(null);
      toast((err && err.said) || "Photo impossible à garder sur ce téléphone.", { tone: "danger" });
    }
  };
  const close = () => { setSheet(null); setShot(""); };
  /** Un repas de plus : ses points, et la journée pleine se fête. @param {'neuf'|'doux'|undefined} fresh @param {() => void} [undo] */
  const cheer = (fresh, undo) => {
    if (!me || !fresh) return;
    const n = E.mealsOf((E.daysOf(store.get(), me.id) || {})[day]).length, goal = E.mealsGoal(me), full = n === goal;
    haptic(full ? "success" : "ok");
    toast(fresh === "doux" ? `Repas noté. ${NO_GUILT}` : late ? "Repas noté." : full ? `${goal === 2 ? "Deux" : "Trois"} repas notés : journée complète${NB}!` : n <= 3 ? `Repas noté : +${E.POINTS.repas} points.` : "Repas noté.", { icon: fresh === "doux" ? "heart" : full ? "party-popper" : "utensils", ...(undo ? { undo } : {}) });
  };
  const node = html`<${Fragment}>
    <input ref=${cam} type="file" accept="image/*" capture="environment" class="sr-only" tabindex="-1" aria-hidden="true" data-pick="photo" onChange=${onFile} />
    <input ref=${lib} type="file" accept="image/*" class="sr-only" tabindex="-1" aria-hidden="true" data-pick="galerie" onChange=${onFile} />
    ${sheet && sheet.k === "photo" && me && html`<${PhotoTold} coach=${coach} shared=${!!nu && nu.shared === true} numbers=${perOf(nu ? nu.mode : "") !== "rien"} onClose=${close}
      onGo=${() => { markSeenIds(w, me.id, "photo", ["dit"]); const t = sheet.then; setSheet(null); pick(t); }} />`}
    ${sheet && sheet.k === "ecrire" && me && html`<${WriteSheet} w=${w} me=${me} date=${day} late=${late} aim=${aim.current} onClose=${close} onSaid=${cheer}
      onRead=${(/** @type {string} */ id, /** @type {'neuf'|'doux'} */ fresh) => setSheet({ k: "repas", id, fresh })} />`}
    ${sheet && sheet.k === "refaire" && me && html`<${RedoSheet} w=${w} me=${me} date=${day} late=${late} onClose=${close} onSaid=${cheer} onWrite=${() => setSheet({ k: "ecrire" })} />`}
    ${sheet && sheet.k === "repas" && me && html`<${MealSheet} me=${me} date=${day} mealId=${sheet.id} shot=${shot} fresh=${!!sheet.fresh}
      onAgain=${() => { close(); pick("cam"); }} onWrite=${() => { setShot(""); setSheet({ k: "ecrire" }); }} onClose=${(/** @type {boolean} */ done) => { const s = sheet; close(); if (done && s.k === "repas") cheer(s.fresh); }} />`}
  <//>`;
  return {
    photo: (/** @type {Aim} */ to = {}) => ask("cam", to), library: (/** @type {Aim} */ to = {}) => ask("lib", to),
    write: (/** @type {Aim} */ to = {}) => { haptic("tap"); aim.current = to; setSheet({ k: "ecrire" }); },
    redo: () => { haptic("tap"); aim.current = {}; setSheet({ k: "refaire" }); },
    open: (/** @type {string} */ id) => { haptic("tap"); setSheet({ k: "repas", id }); },
    cheer, node,
  };
}

/** Une seule fois, avant la première photo : ce qu'elle devient. Son bouton ouvre l'appareil. @param {{ coach: string, shared: boolean, numbers: boolean, onGo: () => void, onClose: () => void }} p */
function PhotoTold({ coach, shared, numbers, onGo, onClose }) {
  return html`<${Sheet} open=${true} onClose=${onClose} title="Ton plat en photo" footer=${html`<${Button} kind="primary" block icon="camera" onClick=${onGo}>J'ai compris, on y va<//>`}>
    <div class="list plain wrap-rows">
      <${Row} icon="camera" title="D'en haut, avant de manger" sub="Toute l'assiette dans le cadre. Une étiquette marche aussi." />
      <${Row} icon="sparkles" title=${numbers ? "L'IA y lit les aliments et les calories" : "L'IA y lit les aliments"} sub="Elle est aux États-Unis (Anthropic), qui peut garder la photo jusqu'à 30 jours, sans s'en servir pour apprendre." />
      ${numbers && html`<${Row} icon="scale" title="C'est une estimation" sub="Une portion te paraît fausse ? Tu la corriges d'un doigt." />`}
      ${coach && html`<${Row} icon=${shared ? "eye" : "lock"} title=${shared ? `${coach} voit tes repas` : `${coach} ne voit pas tes repas`} sub=${shared ? "Photos comprises. Tu peux couper ça dans tes réglages." : "Ils restent pour toi."} />`}
    </div>
  <//>`;
}

/**
 * « Écrire » : les mots de l'élève, ce que l'app y reconnaît au fil des lettres, et ses repas habituels à refaire d'un toucher. Tout reconnu :
 * c'est noté, sans réseau. Sinon l'IA lit le reste, et la feuille du repas s'ouvre. Un signe de santé dans les mots passe avant tout.
 * @param {{ w: World, me: Client, date: string, late: boolean, aim: Aim, onClose: () => void, onSaid: (fresh: 'neuf'|'doux', undo?: () => void) => void, onRead: (id: string, fresh: 'neuf'|'doux') => void }} p
 */
function WriteSheet({ w, me, date, late, aim, onClose, onSaid, onRead }) {
  const toast = useToast(), said = useFieldSaid(me), tz = E.tzOf(me);
  const [text, setText] = useState(""), [check, setCheck] = useState(/** @type {import("./today-parts.js").MealDoubt|null} */ (null)), [asked, setAsked] = useState("");
  const nu = E.nutritionFor(w, me.id, Date.now(), date), per = perOf(nu ? nu.mode : ""), numbers = per !== "rien";
  const moment = late ? freeMoment(E.mealsOf((E.daysOf(w, me.id) || {})[date]), tz) : undefined;
  const again = E.mealsAgain(w, me.id, Date.now(), { text, typing: true, ...(late ? { date, moment } : {}) });
  const read = text.trim().length > 2 ? E.foodsIn(text) : null, sum = read ? E.sumFoods(read.foods) : null;
  const where = { clientId: me.id, ...(late ? { date, moment } : {}), ...(aim.planId ? { planId: aim.planId, other: true } : {}) };
  /** @param {Meal} m */
  const redoMeal = m => {
    const token = store.update("Repas noté", x => E.logMeal(x, { ...E.mealCopy(m, again.to), ...where }, Date.now()));
    if (!token) { toast("Repas impossible à noter. Écris-le avec tes mots.", { tone: "danger" }); return; }
    onClose();
    onSaid("neuf", () => store.revert(token));
  };
  /** @param {boolean} [anyway] noter même sans aliment reconnu */
  const add = (anyway = false) => {
    const t = text.trim();
    if (!t) return;
    // « Comme hier midi » : un seul repas, il est noté ; plusieurs, ou aucun, c'est dit juste en dessous.
    if (again.kind === "comme") { if (again.sure) redoMeal(again.list[0].meal); else { haptic("warn"); setAsked(t); } return; }
    const care = !anyway ? said.check(t) : !!said.card, ai = numbers && !care && aiAvailable() && !(read && read.all) && t.length <= 600;
    const q = mealQuestion(t, numbers, anyway);
    if (q && !(ai && q.status === "inconnu")) { haptic("warn"); setCheck(q); return; }
    const fresh = E.mealCheck(t).feeling ? "doux" : "neuf", had = new Set(E.mealsOf((E.daysOf(w, me.id) || {})[date]).map(m => m.id));
    const token = store.update("Repas noté", x => E.logMeal(x, { ...where, text: t, ...(read && read.all ? { label: t.slice(0, 160), foods: read.foods } : {}) }, Date.now()));
    if (!token) { setCheck({ text: t, status: "vide" }); return; }
    setText(""); setCheck(null);
    const meal = E.mealsOf((E.daysOf(store.get(), me.id) || {})[date]).find(m => !had.has(m.id));
    if (ai && meal) { haptic("tap"); void readMeal({ clientId: me.id, date, mealId: meal.id, text: t }); onRead(meal.id, fresh); return; }
    onSaid(fresh, () => store.revert(token));
    if (!care) onClose();
  };
  const pending = check && check.text === text.trim() ? check : null;
  return html`<${Sheet} open=${true} onClose=${onClose} title="Écrire un repas"
      footer=${html`<${Button} kind="primary" block icon="check" disabled=${!text.trim()} onClick=${() => add(false)}>Noter<//>`}>
    <div class="stack" style="--gap:14px">
      <${TextArea} value=${text} onInput=${setText} label="Noter un repas" placeholder="2 œufs, 80 g de pain complet, un café" rows=${2} maxLength=${600} autoFocus=${true} />
      <${MealAsk} q=${pending} onYes=${() => add(true)} />
      ${said.card}
      ${read && !pending && again.kind !== "comme" && html`<div class="nu-seen" role="status">
        <div class="nu-wrap">${read.foods.map((f, i) => html`<span class="nu-bit" key=${`${f.name}${i}`}><i class=${`nu-dot ${f.group || "autre"}`} aria-hidden="true"></i>${f.name}${numbers && html`<span class="muted tnum">${`${num(f.g, 0)}${NB}g`}</span>`}</span>`)}</div>
        ${numbers && sum && html`<span class="small sub tnum">${`${num(sum.kcal, 0)}${NB}kcal · ${num(sum.protein, 0)}${NB}g de protéines${read.all ? "" : aiAvailable() ? ". Le reste, je le lis quand tu notes." : "."}`}</span>`}
      </div>`}
      ${!pending && html`<${MealAgain} again=${again} per=${per} today=${E.todayOf(me, Date.now())} tz=${tz} asked=${!!asked && asked === text.trim()} onPick=${redoMeal} />`}
    </div>
  <//>`;
}

/**
 * « Refaire » : ses repas déjà notés, ceux de cette heure-ci d'abord. Un toucher, et c'est noté, avec les mêmes aliments.
 * @param {{ w: World, me: Client, date: string, late: boolean, onClose: () => void, onSaid: (fresh: 'neuf'|'doux', undo?: () => void) => void, onWrite: () => void }} p
 */
function RedoSheet({ w, me, date, late, onClose, onSaid, onWrite }) {
  const toast = useToast(), tz = E.tzOf(me), nu = E.nutritionFor(w, me.id, Date.now(), date);
  const moment = late ? freeMoment(E.mealsOf((E.daysOf(w, me.id) || {})[date]), tz) : undefined;
  const all = E.mealsAgain(w, me.id, Date.now(), { every: true, ...(late ? { date, moment } : {}) });
  const pick = (/** @type {Meal} */ m) => {
    const token = store.update("Repas noté", x => E.logMeal(x, { ...E.mealCopy(m, all.to), clientId: me.id, ...(late ? { date, moment } : {}) }, Date.now()));
    if (!token) { toast("Repas impossible à noter. Écris-le avec tes mots.", { tone: "danger" }); return; }
    onClose();
    onSaid("neuf", () => store.revert(token));
  };
  return html`<${Sheet} open=${true} onClose=${onClose} title="Refaire un repas">
    ${all.list.length ? html`<${MealAgain} again=${all} per=${perOf(nu ? nu.mode : "")} today=${E.todayOf(me, Date.now())} tz=${tz} onPick=${pick} />`
      : html`<${Empty} icon="repeat" title="Tes repas se rangeront ici" text="Note-en un, et tu le referas d'un toucher." action=${html`<${Button} kind="secondary" icon="pencil" onClick=${onWrite}>L'écrire<//>`} />`}
  <//>`;
}
