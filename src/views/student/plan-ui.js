// @ts-check
/* Les repas d'un jour : ceux de la journée type, à cocher, et tout ce que l'élève a noté. Il DIT ce qu'il a fait (mangé, sauté, autre
   chose) ; alors seulement l'app propose d'ajuster la suite, et rien ne bouge sans son accord. Un repas prévu dont on ne sait rien
   n'est jamais « sauté » : pas de retard, pas de reproche. */
import { html, useState } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { cap, num, plural } from "../../lib/format.js";
import { deNom } from "../../lib/elision.js";
import * as E from "../../engine/index.js";
import { Button, IconButton, Segmented } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { Sheet } from "../../ui/sheet.js";
import { useMenu, useToast } from "../../ui/screen.js";
import { useReveal } from "../../ui/reveal.js";
import { MacroChips, MealThumb, Plate, kcalTxt, mealName, mealSaid } from "../shared/food-ui.js";
import { useReading } from "./meal-reader.js";
import { markSeenIds, seenIds } from "./seen.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Food} Food */
/** @typedef {import("../../lib/types.js").Meal} Meal */
/** @typedef {import("../../engine/meal-plan.js").Planned} Planned */
/** @typedef {import("../shared/food-ui.js").Per} Per */
/** @typedef {ReturnType<typeof import("./meal-add.js").useMealAdd>} Add */

const cx = (/** @type {any[]} */ ...a) => a.filter(Boolean).join(" ");
const NB = "\u00a0";
/** « 620 kcal · 42 g de protéines », selon ce que l'élève voit. @param {{ kcal: number, protein: number }} m @param {Per} per */
export const planSaid = (m, per) => (per === "rien" ? "" : [kcalTxt(m.kcal), per === "macros" ? `${num(m.protein, 0)}${NB}g de protéines` : ""].filter(Boolean).join(" · "));
/** « Le déjeuner », « La collation ». @param {string} moment */
const the = moment => (moment === "gouter" ? "la collation" : moment === "midi" ? "le déjeuner" : moment === "soir" ? "le dîner" : "le petit-déjeuner");
/** « sauté », « sautée ». @param {string} moment */
const skipped = moment => (moment === "gouter" ? "sautée" : "sauté");

/** Un repas noté. @param {{ m: Meal, per: Per, tz: string, coach: string, onOpen: () => void }} p */
function MealRow({ m, per, tz, coach, onOpen }) {
  const r = useReading(m.id), lit = !!r && r.state === "lit", bad = !!r && r.state === "rien";
  return html`<button type="button" class="row nu-row" onClick=${onOpen}>
    <${MealThumb} meal=${m} size=${48} reading=${lit} />
    <span class="grow stack" style="--gap:1px"><span class="title clamp1 wrap-any">${lit && !(m.foods || []).length ? "Je regarde ton plat…" : mealName(m, per)}</span>
      <span class="subline tnum clamp2">${bad ? "Aucun plat reconnu : touche pour l'écrire" : mealSaid(m, per, tz)}</span></span>
    ${m.cheer && html`<span class="nu-bravo"><${Icon} name="thumbs-up" size=${15} /><span class="sr-only">${`Bravo ${coach ? deNom(coach) : "de ton coach"}`}</span></span>`}
    <${Icon} name="chevron-right" class="chev" />
  </button>`;
}

/**
 * Les repas du jour. `here` : c'est aujourd'hui. @param {{ w: World, me: Client, date: string, now: number, here: boolean, per: Per, add: Add, coach: string }} p
 */
export function DayMeals({ w, me, date, now, here, per, add, coach }) {
  const toast = useToast(), menu = useMenu(), tz = E.tzOf(me), plan = E.planDay(w, me.id, date, now);
  const [open, setOpen] = useState("");
  const all = E.mealsOf((E.daysOf(w, me.id) || {})[date]), extra = plan ? plan.extra : all;
  /** @param {string|null} m */
  const rank = m => { const i = E.MOMENTS.indexOf(/** @type {any} */ (m)); return i < 0 ? 9 : i; };
  const at = E.mealMoment(/** @type {any} */ ({ id: "", at: now, label: "" }), tz);
  const next = here ? E.nextPlanned(w, me.id, now) : null;
  /** @type {{ key: string, r: number, n: number, p?: Planned, m?: Meal }[]} */
  const list = [...(plan ? plan.meals.map((p, i) => ({ key: p.id, r: rank(p.moment), n: i, p })) : []), ...extra.map((m, i) => ({ key: m.id, r: rank(E.mealMoment(m, tz)), n: 100 + i, m }))].sort((a, b) => a.r - b.r || a.n - b.n);
  /** @param {Planned} p */
  const eat = p => {
    const token = store.update("Repas noté", x => E.eatPlanned(x, { clientId: me.id, planId: p.id, date }, Date.now()));
    if (token) add.cheer("neuf", () => store.revert(token));
  };
  /** @param {Planned} p */
  const skip = p => {
    const token = store.update("Repas sauté", x => E.skipPlanned(x, { clientId: me.id, planId: p.id, date }, Date.now()));
    if (!token) return;
    haptic("tick");
    toast(`${cap(the(p.moment))}${NB}: ${skipped(p.moment)}. C'est noté, sans souci.`, { icon: "check", undo: () => store.revert(token) });
  };
  /** @param {Planned} p */
  const other = p => menu({ title: `${E.MOMENT_NAMES[p.moment]}${NB}: autre chose`, items: [
    { icon: "camera", label: "Prendre mon plat en photo", onClick: () => add.photo({ planId: p.id }) },
    { icon: "pencil", label: "L'écrire", onClick: () => add.write({ planId: p.id }) },
    { icon: "image", label: "Choisir dans mes photos", onClick: () => add.library({ planId: p.id }) },
  ] });
  const sel = plan ? plan.meals.find(p => p.id === open) || null : null;
  if (!list.length) return null;
  return html`<section class="section" aria-label="Les repas">
    ${next && html`<div class="nu-next">
      <button type="button" class="nu-next-b" onClick=${() => { haptic("tap"); setOpen(next.id); }} aria-label=${`${E.MOMENT_NAMES[next.moment]}${NB}: ${next.name}. Voir le détail`}>
        <${Plate} foods=${next.foods} size=${76} />
        <span class="grow stack" style="--gap:2px"><span class="eyebrow">${next.moment === at ? "Maintenant" : "Prochain repas"}</span><span class="h3 clamp2 wrap-any">${next.name}</span><span class="subline tnum">${[E.MOMENT_NAMES[next.moment], per === "rien" ? "" : kcalTxt(next.kcal)].filter(Boolean).join(" · ")}</span></span>
        <${Icon} name="chevron-right" class="chev" />
      </button>
      <div class="nu-next-a"><${Button} kind="secondary" size="s" onClick=${() => { haptic("tap"); other(next); }}>Autre chose<//><${Button} kind="soft" size="s" icon="check" onClick=${() => eat(next)}>Mangé<//></div>
    </div>`}
    <div class="list nu-meals">${list.map(({ key, p, m }) => {
      if (m) return html`<${MealRow} key=${key} m=${m} per=${per} tz=${tz} coach=${coach} onOpen=${() => add.open(m.id)} />`;
      if (!p || (next && p.id === next.id)) return null;
      if (p.meal) return html`<${MealRow} key=${key} m=${p.meal} per=${per} tz=${tz} coach=${coach} onOpen=${() => add.open(/** @type {Meal} */ (p.meal).id)} />`;
      const gone = p.state === "saute";
      return html`<div class=${cx("row nu-row nu-plan", gone && "gone")} key=${key}>
        ${gone ? html`<span class="nu-tick" aria-hidden="true"><${Icon} name="minus" size=${18} /></span>`
          : html`<button type="button" class="nu-tick" aria-label=${`${E.MOMENT_NAMES[p.moment]}${NB}: mangé`} onClick=${() => eat(p)}><${Icon} name="check" size=${18} stroke=${3} /></button>`}
        <button type="button" class="nu-plan-b" onClick=${() => { haptic("tap"); setOpen(p.id); }}>
          <span class="grow stack" style="--gap:1px"><span class="title">${E.MOMENT_NAMES[p.moment]}</span><span class="subline tnum clamp2">${gone ? cap(skipped(p.moment)) : [p.name, per === "rien" ? "" : kcalTxt(p.kcal)].filter(Boolean).join(" · ")}</span></span>
          <${Icon} name="chevron-right" class="chev" /></button>
      </div>`;
    })}</div>
    ${sel && plan && html`<${PlannedSheet} key=${sel.id} w=${w} me=${me} p=${sel} coach=${plan.plan.by === "coach" ? coach : ""} here=${here} per=${per}
      onEat=${() => { setOpen(""); eat(sel); }} onSkip=${() => { setOpen(""); skip(sel); }} onOther=${() => { setOpen(""); other(sel); }} onClose=${() => setOpen("")} />`}
  </section>`;
}

/**
 * Un repas prévu : ce qu'il y a dedans, de quoi changer un aliment qui ne plaît pas, et les trois réponses. `coach` : c'est sa journée type.
 * @param {{ w: World, me: Client, p: Planned, coach: string, here: boolean, per: Per, onEat: () => void, onSkip: () => void, onOther: () => void, onClose: () => void }} o
 */
function PlannedSheet({ w, me, p, coach, here, per, onEat, onSkip, onOther, onClose }) {
  const toast = useToast(), numbers = per !== "rien", gone = p.state === "saute";
  const [swap, setSwap] = useState(/** @type {Food|null} */ (null)), [always, setAlways] = useState(false);
  const list = swap ? E.swapsFor(swap, me.diet, p.moment) : [];
  /** @param {Food} to */
  const choose = to => {
    if (!swap) return;
    const from = swap.name, at = Date.now(), a = { clientId: me.id, planId: p.id, from, to };
    const token = store.update("Aliment changé", x => E.swapFood(always && coach ? E.askSwap(x, a, at) : x, { ...a, always: always && !coach }, at));
    if (!token) return;
    haptic("ok");
    setSwap(null);
    toast(always && coach ? `Changé pour aujourd'hui. Pour les autres jours, c'est ${coach} qui dit oui.` : always ? `${to.name} à la place de ${from}, tous les jours.` : `${to.name} à la place de ${from}, pour aujourd'hui.`, { icon: "repeat", undo: () => store.revert(token) });
  };
  const back = () => {
    const token = store.update("Repas d'origine", x => E.resetPortions(x, { clientId: me.id, planId: p.id }, Date.now()));
    if (token) { haptic("tick"); toast("Comme dans ta journée type.", { icon: "undo-2", undo: () => store.revert(token) }); }
  };
  if (swap) return html`<${Sheet} open=${true} onClose=${() => setSwap(null)} title=${`À la place${NB}: ${swap.name}`}>
    <div class="stack" style="--gap:16px">
      <${Segmented} label="Pour quand" value=${always ? "tous" : "jour"} options=${[{ value: "jour", label: "Aujourd'hui" }, { value: "tous", label: "Tous les jours" }]} onChange=${(/** @type {string} */ v) => setAlways(v === "tous")} />
      ${always && coach && html`<p class="small sub">${`C'est la journée type ${deNom(coach)}${NB}: ta demande part dans vos messages.`}</p>`}
      <div class="list">${list.map(f => html`<button type="button" class="row" key=${f.name} onClick=${() => choose(f)}><i class=${`nu-dot ${f.group || "autre"}`} aria-hidden="true"></i>
        <span class="grow stack" style="--gap:1px"><span class="title">${f.name}</span>${E.houseOf(f) && html`<span class="subline">${E.houseOf(f)}</span>`}</span>${numbers && html`<span class="small sub tnum">${`${num(f.g, 0)}${NB}g`}</span>`}</button>`)}</div>
      ${numbers && html`<p class="xs muted">Les quantités sont calculées pour apporter la même chose.</p>`}
    </div>
  <//>`;
  return html`<${Sheet} open=${true} onClose=${onClose} title=${E.MOMENT_NAMES[p.moment]} footer=${html`<${Button} kind="secondary" onClick=${onOther}>Autre chose<//><${Button} kind="primary" icon="check" onClick=${onEat}>Mangé<//>`}>
    <div class="nu-meal">
      <div class="nu-shot plate"><${Plate} foods=${p.foods} size=${132} /></div>
      <div class="nu-meal-head"><span class="h2 wrap-any">${p.name}</span>${numbers && html`<div class="nu-total"><span class="big-num tnum">${num(p.kcal, 0)}</span><span class="sub">kcal</span></div>`}${per === "macros" && html`<${MacroChips} m=${p} />`}</div>
      ${(p.moved || p.swapped) && html`<div class="nu-today"><span class="small sub">${`${p.swapped ? "Un aliment changé" : "Portions ajustées"}, pour aujourd'hui.`}</span>${here && !gone && html`<button type="button" class="nu-link" onClick=${back}>Revenir</button>`}</div>`}
      <div class="nu-foods">${p.foods.map((f, i) => html`<div class="nu-food" key=${f.name} style=${`--i:${i}`}><i class=${`nu-dot ${f.group || "autre"}`} aria-hidden="true"></i>
        <span class="grow stack" style="--gap:0"><span class="nu-food-n wrap-any">${f.name}</span>${numbers && E.houseOf(f) && html`<span class="subline">${E.houseOf(f)}</span>`}</span>${numbers && html`<span class="tnum strong">${`${num(f.g, 0)}${NB}g`}</span>`}
        ${here && !gone && E.swapsFor(f, me.diet, p.moment).length > 0 && html`<${IconButton} icon="repeat" label=${`Changer ${f.name}`} onClick=${() => { haptic("tap"); setSwap(f); }} />`}</div>`)}</div>
      ${!gone && html`<button type="button" class="nu-link center" onClick=${onSkip}><${Icon} name="minus" size=${18} />Je l'ai sauté</button>`}
    </div>
  <//>`;
}

/**
 * La proposition pour la suite du jour, après ce que l'élève a dit. Ou, si ses portions ont déjà bougé, de quoi revenir.
 * @param {{ w: World, me: Client, date: string, now: number }} p
 */
export function OfferCard({ w, me, date, now }) {
  const toast = useToast(), plan = E.planDay(w, me.id, date, now), o = plan && plan.offer;
  // La proposition arrive au-dessus de la ligne qu'on vient de toucher : elle vient à l'écran.
  const box = useReveal(o ? o.key : "", { atMount: false });
  /** @param {boolean} yes */
  const answer = yes => {
    if (!o) return;
    const token = store.update(yes ? "Portions ajustées" : "Portions gardées", x => E.answerOffer(x, { clientId: me.id, key: o.key, yes }, Date.now()));
    if (!token) return;
    haptic(yes ? "success" : "tick");
    toast(yes ? "La suite est ajustée, pour aujourd'hui seulement." : "D'accord, on garde comme prévu.", { icon: yes ? "circle-check" : "check", undo: () => store.revert(token) });
  };
  if (o) return html`<section class="nu-offer" aria-label="Une idée pour la suite" ref=${box}>
    <div class="nu-offer-h"><${Icon} name="repeat" size=${20} /><b>${`On ajuste la suite${NB}?`}</b></div>
    <p>${o.why}</p>
    <ul>${o.lines.map(l => html`<li key=${l.id}><b>${E.MOMENT_NAMES[l.moment]}</b>${l.foods.map(f => html`<span class="nu-swap" key=${f.name}><span class="grow">${f.name}</span>${f.to ? html`<span class="tnum" role="img" aria-label=${`${num(f.to, 0)} g au lieu de ${num(f.from, 0)}`}><s>${num(f.from, 0)}</s>${NB}→${NB}<b>${`${num(f.to, 0)}${NB}g`}</b></span>` : html`<span>pas aujourd'hui</span>`}</span>`)}</li>`)}</ul>
    <div class="nu-offer-a"><${Button} kind="secondary" onClick=${() => answer(false)}>Je garde<//><${Button} kind="soft" icon="check" onClick=${() => answer(true)}>D'accord<//></div>
  </section>`;
  if (plan && plan.adjusted) return html`<div class="nu-moved"><${Icon} name="check" size=${18} /><span class="grow">Tes portions sont ajustées pour aujourd'hui.</span>
    <button type="button" class="nu-link" onClick=${() => { const t = store.update("Portions d'origine", x => E.resetPortions(x, { clientId: me.id }, Date.now())); if (t) { haptic("tick"); toast("Portions de ta journée type.", { icon: "undo-2", undo: () => store.revert(t) }); } }}>Revenir</button></div>`;
  return null;
}

/**
 * Un repas prévu que l'élève a dit sauter au moins trois fois en sept jours : peut-être de trop. On le demande une fois ; « Non » est retenu.
 * @param {{ w: World, me: Client, now: number, base: string, coach: string }} p
 */
export function OftenSkipped({ w, me, now, base, coach }) {
  const toast = useToast(), nav = useNav(), [, redraw] = useState(0), plan = E.planOf(me), o = E.oftenSkipped(w, me.id, now), key = o && plan ? `${o.id}:${plan.at}` : "";
  if (!o || !plan || seenIds(w, me.id, "repas-saute").includes(key)) return null;
  const theirs = plan.by === "coach" && !!coach, slot = plan.meals.find(m => m.id === o.id), at = slot ? slot.moment : "midi", name = the(at);
  const told = () => { markSeenIds(w, me.id, "repas-saute", [...seenIds(w, me.id, "repas-saute"), key]); redraw(n => n + 1); };
  const yes = () => {
    haptic("tap");
    if (theirs) { told(); nav.go(`${base}/fil?texte=${encodeURIComponent(`Je saute souvent ${name} de ma journée type. On peut la changer ?`)}`); return; }
    const token = store.update("Repas retiré de la journée type", x => E.dropPlanned(x, { clientId: me.id, planId: o.id }, Date.now()));
    if (token) toast(`${cap(name)} ne fait plus partie de ta journée type. Ses calories passent dans les autres repas.`, { icon: "check", undo: () => store.revert(token) });
  };
  return html`<section class="nu-offer" aria-label="Un repas souvent sauté">
    <div class="nu-offer-h"><${Icon} name="utensils" size=${20} /><b>${`${cap(name)}, ${skipped(at)} ${plural(o.times, "fois", "fois")} en sept jours`}</b></div>
    <p>${theirs ? `C'est peut-être de trop. On en parle à ${coach}${NB}?` : `C'est peut-être un repas de trop. On le retire de ta journée type${NB}? Ses calories passent dans les autres repas.`}</p>
    <div class="nu-offer-a"><${Button} kind="secondary" onClick=${() => { haptic("tick"); told(); }}>Non, je garde<//><${Button} kind="soft" onClick=${yes}>${theirs ? "Écrire" : "Retirer"}<//></div>
  </section>`;
}
