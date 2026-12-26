// @ts-check
/* L'onglet Nutrition de l'élève. Une question : « où j'en suis, et je mange quoi ? ». Dans l'ordre : ses sept jours, ce qu'il reste, un gros
   bouton photo, les repas du jour, ses suivis, un conseil. Le reste est une ligne plus bas : sa semaine, sa journée type, des idées, ses
   réglages. « Sans chiffres » : les mêmes écrans, sans un nombre. */
import { html, useEffect, useMemo, useRef, useState, Fragment } from "../../lib/html.js";
import { store, useNow, useWorld } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { cap, num, plural } from "../../lib/format.js";
import { diffDays, fmtDayRel, isKey } from "../../lib/dates.js";
import { scrollInto } from "../../lib/scroll.js";
import * as E from "../../engine/index.js";
import { Button, Empty, IconButton, List, PageHead, Row, TopBar } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { KcalRing, MacroBars, Plate, WeekStrip, kcalTxt, perOf } from "../shared/food-ui.js";
import { coachUnreached } from "./coach-reach.js";
import { useMealAdd } from "./meal-add.js";
import { MeButton } from "./me-button.js";
import { DayMeals, OfferCard, OftenSkipped } from "./plan-ui.js";
import { Trackers } from "./track-ui.js";
import { NeedSheet, PARTS, SubPage } from "./nutrition-parts.js";
import { markSeenIds, seenIds } from "./seen.js";
import { MealsAsk } from "./share-ask.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */

const NB = "\u00a0";

/** @param {{ base: string, mode: 'demo'|'suivi'|'solo', part?: string }} props `part` : la page ouverte (« semaine »…), vide pour la journée */
export function NutritionView({ base, mode, part = "" }) {
  const w = useWorld(), now = useNow(60000), me = w.clients.find(c => c.id === w.me.clientId) || null;
  if (!me) {
    return html`<div class="scroll"><div class="page"><${PageHead} title="Nutrition" />
      <${Empty} icon="user" title="Aucun profil élève" text="Choisis un élève dans le menu de la démo." /></div></div>`;
  }
  const coach = mode !== "solo" && w.coach ? w.coach.firstName || "" : "";
  if (PARTS[part]) return html`<div class="scroll"><${TopBar} title=${PARTS[part]} fallback=${`${base}/nutrition`} /><div class="page wrap-rows nu-page"><${SubPage} key=${part} part=${part} base=${base} mode=${mode} w=${w} me=${me} now=${now} coach=${coach} /></div></div>`;
  if (E.nutritionModeOf(me) === "aucune") return html`<${Off} base=${base} me=${me} />`;
  return html`<${Main} key=${me.id} base=${base} mode=${mode} w=${w} me=${me} now=${now} coach=${coach} />`;
}

/** Coupée : on la rallume d'un toucher. @param {{ base: string, me: Client }} p */
function Off({ base, me }) {
  const toast = useToast();
  const on = () => {
    const token = store.update("Nutrition allumée", x => E.updateClient(x, { clientId: me.id, patch: { nutrition: "macros" } }, Date.now()));
    if (!token) return;
    haptic("success");
    toast("C'est allumé. Commence par ton prochain repas.", { icon: "utensils", undo: () => store.revert(token) });
  };
  return html`<div class="scroll"><div class="page"><${PageHead} title="Nutrition" right=${html`<${MeButton} base=${base} />`} />
    <${Empty} icon="utensils" title="La nutrition est coupée" text="Rallume-la quand tu veux : une photo de ton plat suffit." action=${html`<${Button} icon="check" onClick=${on}>L'allumer<//>`} /></div></div>`;
}

/** @param {{ base: string, mode: 'demo'|'suivi'|'solo', w: World, me: Client, now: number, coach: string }} p */
function Main({ base, mode, w, me, now, coach }) {
  const nav = useNav(), asked = nav.params.voir, today = E.todayOf(me, now), [pick, setPick] = useState(isKey(asked) ? asked : ""), [need, setNeed] = useState(false);
  const date = pick && pick < today && diffDays(pick, today) < 7 ? pick : today, here = date === today;
  const nu = E.nutritionFor(w, me.id, now, date), per = perOf(nu ? nu.mode : ""), add = useMealAdd({ w, me, date, now });
  const week = useMemo(() => E.foodWeek(w, me.id, today), [w.days, me, today]), extras = useRef(/** @type {HTMLDivElement|null} */ (null));
  const [, redraw] = useState(0);
  // La dictée, l'assistant, sa semaine mènent ici (`?voir=ecrire`, `?voir=suivis`, `?voir=2026-12-18`).
  useEffect(() => {
    if (asked === "ecrire") add.write();
    if (asked === "suivis" && extras.current) scrollInto(extras.current, "start");
  }, [asked]);
  if (!nu) return null;
  const meals = nu.list, plan = E.planOf(me), tip = here ? E.tipOf(w, me.id, now) : null, tipKey = tip ? `${today}:${tip.id}` : "";
  const told = seenIds(w, me.id, "conseil").includes(tipKey), go = (/** @type {string} */ p) => { haptic("tap"); nav.go(`${base}/nutrition/${p}`); };
  /** @type {Record<string, [string, () => void]>} */
  const acts = { photo: ["Prendre une photo", () => add.photo()], idees: ["Voir des idées", () => go("idees")], suivis: ["Noter", () => extras.current && scrollInto(extras.current, "start")], messages: [`Écrire à ${coach || "ton coach"}`, () => nav.go(`${base}/fil`)] };
  const act = tip && tip.go && (tip.go !== "messages" || coach) ? acts[tip.go] : null;
  // Une question à la fois : la proposition d'ajuster la suite passe avant.
  const ask = here && !!coach && E.shareOpen(me, "nutrition") && !coachUnreached(w) && !(plan && (E.planDay(w, me.id, date, now) || {}).offer);
  return html`<${Fragment}><div class="scroll"><div class="page wrap-rows nu-page">
    <${PageHead} eyebrow=${here ? "" : cap(fmtDayRel(date, today))} title="Nutrition" right=${html`<${MeButton} base=${base} />`} />
    <${WeekStrip} days=${week.days} goal=${week.goal} value=${date} today=${today} onPick=${(/** @type {string} */ d) => setPick(d === today ? "" : d)} />
    <${DayCard} nu=${nu} meals=${meals} per=${per} week=${week} here=${here} onNeed=${() => { haptic("tap"); setNeed(true); }} />
    <div class="nu-add">
      ${here ? html`<${Button} size="l" block icon="camera" onClick=${() => add.photo()}>Prendre mon plat en photo<//>` : html`<${Button} size="l" block icon="pencil" onClick=${() => add.write()}>Ajouter un repas oublié<//>`}
      <div class="nu-add-3">
        ${here && html`<button type="button" onClick=${() => add.write()}><${Icon} name="pencil" size=${20} /><span>Écrire</span></button>`}
        <button type="button" onClick=${() => add.redo()}><${Icon} name="repeat" size=${20} /><span>Refaire</span></button>
        <button type="button" onClick=${() => add.library()}><${Icon} name="image" size=${20} /><span>Mes photos</span></button>
      </div>
    </div>
    ${here && html`<${OfferCard} w=${w} me=${me} date=${date} now=${now} />`}
    ${ask && html`<${MealsAsk} w=${w} me=${me} coach=${coach} />`}
    <${DayMeals} w=${w} me=${me} date=${date} now=${now} here=${here} per=${per} add=${add} coach=${coach} />
    ${tip && !told && html`<section class=${`nu-tip ${tip.tone}`} aria-label="Le conseil du jour">
      <span class="nu-tip-i" aria-hidden="true"><${Icon} name=${tip.icon} size=${22} /></span>
      <div class="grow stack" style="--gap:4px"><b>${tip.title}</b><p>${tip.text}</p>${act && html`<button type="button" class="nu-link" onClick=${() => { haptic("tap"); act[1](); }}>${act[0]}<${Icon} name="chevron-right" size=${16} /></button>`}</div>
      <${IconButton} icon="x" label="Ranger ce conseil" onClick=${() => { haptic("tick"); markSeenIds(w, me.id, "conseil", [...seenIds(w, me.id, "conseil").slice(-20), tipKey]); redraw(n => n + 1); }} />
    </section>`}
    <div class="nu-extras" data-part="suivis" ref=${extras}><${Trackers} w=${w} me=${me} date=${date} coach=${coach} /></div>
    ${here && html`<${OftenSkipped} w=${w} me=${me} now=${now} base=${base} coach=${coach} />`}
    <section class="section"><${List}>
      ${week.logged > 0 && html`<${Row} icon="trending-up" title=${PARTS.semaine} sub=${weekSaid(week, per)} onClick=${() => go("semaine")} />`}
      <${Row} icon="clipboard-list" title=${PARTS.journee} sub=${plan ? [plural(plan.meals.length, "repas", "repas"), per === "rien" ? "" : kcalTxt(E.planTotal(plan.meals).kcal), plan.by === "coach" && coach ? `par ${coach}` : ""].filter(Boolean).join(" · ") : "Quoi manger, repas par repas"} onClick=${() => go("journee")} />
      <${Row} icon="salad" title=${PARTS.idees} sub=${nu.target && per !== "rien" ? "Des repas simples, à ta taille" : "Des repas simples"} onClick=${() => go("idees")} />
      <${Row} icon="sliders-horizontal" title=${PARTS.reglages} sub=${coach && nu.shared === false ? `${coach} ne voit pas tes repas` : ""} onClick=${() => go("reglages")} />
    <//></section>
  </div></div>
  ${add.node}
  ${need && html`<${NeedSheet} w=${w} me=${me} now=${now} coach=${coach} onClose=${() => setNeed(false)} />`}<//>`;
}

/** La phrase de la ligne « Ma semaine ». @param {ReturnType<typeof E.foodWeek>} wk @param {import("../shared/food-ui.js").Per} per */
function weekSaid(wk, per) {
  const veg = wk.plants.length ? plural(wk.plants.length, "végétal", "végétaux") : "";
  return [per !== "rien" && wk.avg.kcal ? `${num(wk.avg.kcal, 0)}${NB}kcal par jour` : plural(wk.logged, "jour noté", "jours notés"), veg].filter(Boolean).join(" · ");
}

/**
 * La journée en un coup d'œil. Avec un repère : ce qu'il reste, et les trois macros. Sans repère : ce qui est noté, et de quoi le calculer.
 * « Calories » : la journée, et la moyenne de la semaine ; jamais « il te reste ». « Sans chiffres » : l'assiette du jour.
 * @param {{ nu: import("../../engine/nutrition.js").DayNutrition, meals: import("../../lib/types.js").Meal[], per: import("../shared/food-ui.js").Per, week: ReturnType<typeof E.foodWeek>, here: boolean, onNeed: () => void }} p
 */
function DayCard({ nu, meals, per, week, here, onNeed }) {
  const t = nu.target, care = E.careLine(/** @type {any} */ ({ target: t, care: nu.care || null, held: nu.held }), nu.mode), said = plural(meals.length, "repas noté", "repas notés");
  if (per === "rien") {
    const foods = meals.flatMap(m => m.foods || []);
    return html`<div class="nu-card plain"><${Plate} foods=${foods} size=${132} /><b>${meals.length ? said : here ? "Ton assiette du jour" : "Rien de noté ce jour-là"}</b>
      ${meals.length > 0 && html`<span class="small sub">${foods.some(E.isPlant) ? "Avec du végétal dedans, bien vu." : "Chaque repas noté compte."}</span>`}${care && html`<p class="small sub">${care}</p>`}</div>`;
  }
  const bare = !t && !care && nu.missing.length > 0;
  if (per === "kcal") {
    return html`<div class="nu-card"><${KcalRing} kcal=${nu.eaten.kcal} size=${128} /><div class="grow stack" style="--gap:6px"><b>${meals.length ? said : here ? "Rien de noté pour l'instant" : "Rien de noté ce jour-là"}</b>
      ${week.avg.kcal !== null && html`<span class="small sub">${`Ta semaine${NB}: ${num(week.avg.kcal, 0)}${NB}kcal par jour${t ? `, pour un repère de ${num(t.kcal, 0)}` : ""}.`}</span>`}
      ${care && html`<span class="small sub">${care}</span>`}${bare && html`<button type="button" class="nu-link" onClick=${onNeed}>${`Combien te faut-il${NB}?`}<${Icon} name="chevron-right" size=${16} /></button>`}</div></div>`;
  }
  return html`<div class="nu-card"><${KcalRing} kcal=${nu.eaten.kcal} target=${t ? t.kcal : null} size=${128} past=${!here} />
    <div class="grow stack" style="--gap:10px"><${MacroBars} eaten=${nu.eaten} target=${t} />
      ${nu.over > 0 && html`<span class="small sub">${`${num(nu.over, 0)}${NB}kcal de plus que ton repère. Un repas ne gâche rien.`}</span>`}</div>
    ${care && html`<p class="small sub nu-card-w">${care}</p>`}
    ${bare && html`<button type="button" class="nu-need nu-card-w" onClick=${onNeed}><${Icon} name="target" size=${20} /><span class="grow"><b>${`Combien te faut-il${NB}?`}</b><span class="subline">Trois infos, et je te le calcule.</span></span><${Icon} name="chevron-right" class="chev" /></button>`}
  </div>`;
}
