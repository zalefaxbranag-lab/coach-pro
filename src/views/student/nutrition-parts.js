// @ts-check
/* Les pages derrière l'onglet Nutrition : ma semaine, ma journée type, des idées de repas, mes réglages. Et la feuille « Combien te
   faut-il ? », qui calcule le repère à partir de quatre infos. */
import { html, useMemo, useRef, useState } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { queNom } from "../../lib/elision.js";
import { num, plural } from "../../lib/format.js";
import { fmtDM } from "../../lib/dates.js";
import * as E from "../../engine/index.js";
import { Button, Empty, Field, Input, List, Row, Segmented, Stepper, ToggleRow } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useReveal } from "../../ui/reveal.js";
import { Sheet } from "../../ui/sheet.js";
import { useConfirm, useToast } from "../../ui/screen.js";
import { BodyFields, bodyErrors, bodyForm, bodyMissing, bodyPatch } from "../shared/body-fields.js";
import { MacroChips, Plate, PlanList, PlanTotal, WeekCard, kcalTxt, perOf } from "../shared/food-ui.js";
import { DietChips } from "../shared/food-edit.js";
import { PlanEditor } from "../shared/plan-editor.js";
import { coachUnreached } from "./coach-reach.js";
import { useShare } from "./share-ask.js";
import { ShoppingSheet, shoppingLeft, shoppingSaid } from "./shopping.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Diet} Diet */
/** @typedef {import("../../lib/types.js").PlanMeal} PlanMeal */
/** @typedef {import("../../lib/types.js").NutritionMode} NutritionMode */
/** @typedef {import("../shared/plan-editor.js").PlanDraft} PlanDraft */
/** @typedef {{ base: string, mode: 'demo'|'suivi'|'solo', w: World, me: Client, now: number, coach: string }} PageProps */

const NB = "\u00a0";
/** Les pages, et leur titre. @type {Record<string, string>} */
export const PARTS = { semaine: "Ma semaine", journee: "Ma journée type", idees: "Idées de repas", reglages: "Mes réglages" };

/** @param {PageProps & { part: string }} p */
export function SubPage({ part, ...p }) {
  const Page = part === "semaine" ? Week : part === "journee" ? DayPlan : part === "idees" ? Ideas : Settings;
  return html`<${Page} ...${p} />`;
}

/* ================= Ma semaine ================= */

/** @param {PageProps} p */
function Week({ base, w, me, now }) {
  const nav = useNav(), today = E.todayOf(me, now), wk = E.foodWeek(w, me.id, today), nu = E.nutritionFor(w, me.id, now), per = perOf(nu ? nu.mode : ""), t = nu ? nu.target : null;
  const next = [10, 20, 30].find(n => n > wk.plants.length) || 0;
  return html`<div class="stack" style="--gap:22px">
    <${WeekCard} title=${per === "rien" ? "Repas notés" : "Calories"} wk=${wk} per=${per} target=${t} value="" today=${today} onPick=${(/** @type {string} */ d) => nav.go(`${base}/nutrition${d === today ? "" : `?voir=${d}`}`)} />
    <section class="nu-card col nu-garden"><div class="between"><h2 class="h3">Ton jardin</h2><span class="nu-leafs tnum"><${Icon} name="leaf" size=${16} />${wk.plants.length}</span></div>
      ${wk.plants.length ? html`<div class="nu-wrap">${wk.plants.map((p, i) => html`<span class="nu-bit leaf" key=${p} style=${`--i:${i}`}>${p}</span>`)}</div><p class="small sub">${next && next - wk.plants.length <= 5 ? `Encore ${plural(next - wk.plants.length, "végétal différent", "végétaux différents")} et tu passes à ${next}.` : "Un végétal différent, une feuille. Varie les couleurs."}</p>`
        : html`<p class="small sub">Chaque légume, fruit ou légume sec différent de ta semaine pousse ici.</p>`}</section>
  </div>`;
}

/* ================= Combien te faut-il ? ================= */

/** @param {{ w: World, me: Client, now: number, coach: string, onClose: () => void }} p */
export function NeedSheet({ w, me, now, coach, onClose }) {
  const toast = useToast(), today = E.todayOf(me, now), nu = E.nutritionFor(w, me.id, now), miss = nu ? nu.missing : [];
  const [f, setF] = useState(() => bodyForm(me)), [kg, setKg] = useState(""), [tried, setTried] = useState(false);
  const weigh = miss.includes("poids"), v = Number(kg.trim().replace(",", ".").replace(/\s*kg$/i, "")), okKg = !weigh || (v >= 30 && v <= 300), err = bodyErrors(f, today);
  const lacks = !f.cm.trim() || !f.year.trim() || f.sex === "X" || !kg.trim() && weigh;
  const save = () => {
    if (!okKg || err.cm || err.year || lacks) { haptic("warn"); setTried(true); return; }
    const patch = bodyPatch(me, f, today), at = Date.now();
    const token = store.update("Mon repère", x => {
      const y = Object.keys(patch).length ? E.updateClient(x, { clientId: me.id, patch }, at) : x;
      return weigh ? E.logWeight(y, { clientId: me.id, kg: v }, at) : y;
    });
    if (!token) { onClose(); return; }
    const t = (E.nutritionFor(store.get(), me.id, at) || { target: null }).target;
    haptic("success");
    onClose();
    toast(t ? `Ton repère${NB}: ${kcalTxt(t.kcal)}${t.protein ? ` et ${num(t.protein, 0)}${NB}g de protéines` : ""} par jour.` : "C'est noté.", { icon: "target", undo: () => store.revert(token) });
  };
  return html`<${Sheet} open=${true} onClose=${onClose} title=${`Combien te faut-il${NB}?`} footer=${html`<${Button} kind="primary" block icon="check" onClick=${save}>Calculer<//>`}>
    <div class="stack" style="--gap:16px">
      ${weigh && html`<${Field} label="Ton poids" hint=${coach && !E.coachSees(me, "corps") ? `En kilos. ${coach} ne le voit pas.` : "En kilos"} error=${tried && (!kg.trim() || !okKg) ? "En kilos, par exemple 64,5." : null}><${Input} value=${kg} onInput=${setKg} label="Ton poids" inputMode="decimal" placeholder="64,5" maxLength=${8} /><//>`}
      <${BodyFields} mine f=${f} set=${(/** @type {any} */ p) => setF(x => ({ ...x, ...p }))} today=${today} tried=${tried} />
      ${tried && (!f.cm.trim() || !f.year.trim() || f.sex === "X") && html`<p class="small nu-err" role="alert">${`Il manque ${bodyMissing([...(f.cm.trim() ? [] : ["taille"]), ...(f.year.trim() ? [] : ["âge"]), ...(f.sex === "X" ? ["sexe"] : [])], true)}${NB}: la formule en a besoin.`}</p>`}
      <p class="xs muted">${`Une estimation pour un adulte en bonne santé, selon ton objectif et tes séances.${coach ? ` ${coach} peut la changer.` : ""} Grossesse, maladie${NB}: vois avec un professionnel.`}</p>
    </div>
  <//>`;
}

/* ================= Ma journée type ================= */

/** @param {PageProps} p */
function DayPlan({ base, w, me, now, coach }) {
  const toast = useToast(), confirm = useConfirm(), nav = useNav(), plan = E.planOf(me), nu = E.nutritionFor(w, me.id, now), per = perOf(nu ? nu.mode : ""), numbers = per !== "rien", t = nu ? nu.target : null;
  const [edit, setEdit] = useState(/** @type {PlanDraft|null} */ (null)), [need, setNeed] = useState(false), [rest, setRest] = useState(false), [draft, setDraft] = useState(/** @type {PlanMeal[]|null} */ (null)), [n, setN] = useState(4), [shop, setShop] = useState(false), seed = useRef(0);
  const theirs = !!plan && plan.by === "coach" && !!coach;
  /** @param {PlanDraft} d @param {'app'|'eleve'} by */
  const save = (d, by) => {
    const token = store.update("Ma journée type", x => E.setMealPlan(x, { clientId: me.id, meals: d.meals, rest: d.rest || [], note: d.note, by }, Date.now()));
    setEdit(null); setDraft(null);
    if (!token) return;
    haptic("success");
    toast("Ta journée type est prête. Coche tes repas au fil de la journée.", { icon: "clipboard-list", undo: () => store.revert(token) });
  };
  const propose = () => { const got = E.draftPlan(w, { clientId: me.id, seed: seed.current++, meals: n }, Date.now()); if (got) { haptic("success"); setDraft(got); } };
  const drop = async () => {
    if (!await confirm({ title: `Retirer ta journée type${NB}?`, text: "Tes repas déjà notés restent.", confirmLabel: "Retirer", cancelLabel: "La garder" })) return;
    const token = store.update("Journée type retirée", x => E.setMealPlan(x, { clientId: me.id, meals: null }, Date.now()));
    if (token) toast("Journée type retirée.", { icon: "trash-2", undo: () => store.revert(token) });
  };
  const editor = edit && html`<${PlanEditor} title="Ma journée type" start=${edit} numbers=${numbers} diet=${me.diet} target=${t} draft=${t ? (/** @type {number} */ s) => E.draftPlan(w, { clientId: me.id, seed: s, meals: n }, Date.now()) : undefined} onSave=${(/** @type {PlanDraft} */ d) => save(d, "eleve")} onClose=${() => setEdit(null)} />`;
  const sheet = need && html`<${NeedSheet} w=${w} me=${me} now=${now} coach=${coach} onClose=${() => setNeed(false)} />`;
  if (draft || !plan) {
    const mine = () => { haptic("tap"); setEdit({ meals: draft || [], rest: null, note: "" }); };
    if (!draft) return html`<div class="stack" style="--gap:18px">
      <div class="nu-hero"><${Plate} foods=${HERO} size=${120} /><h2 class="h2">${`Quoi manger, sans y penser${NB}?`}</h2><p class="sub">${coach ? `Une journée d'exemples de repas, à ta taille. ${coach} peut aussi t'en écrire une.` : "Une journée d'exemples de repas, à ta taille. Tu changes ce qui ne te plaît pas."}</p></div>
      ${t ? html`<div class="field"><span class="label">Combien de repas</span><${Segmented} label="Combien de repas" value=${n} options=${[3, 4, 5].map(v => ({ value: v, label: String(v) }))} onChange=${setN} /></div><${DietChips} c=${me} /><${Button} block size="l" icon="wand-sparkles" onClick=${propose}>Propose-moi une journée<//>`
        : html`<${Button} block size="l" icon="target" onClick=${() => { haptic("tap"); setNeed(true); }}>${`D'abord, combien te faut-il${NB}?`}<//>`}
      <div class="nu-links"><button type="button" class="nu-link" onClick=${mine}><${Icon} name="pencil" size=${18} />L'écrire moi-même</button>${coach && html`<button type="button" class="nu-link" onClick=${() => nav.go(`${base}/fil?texte=${encodeURIComponent("Tu peux m'écrire une journée type de repas ?")}`)}><${Icon} name="message-circle" size=${18} />${`Demander à ${coach}`}</button>`}</div>
      ${editor}${sheet}</div>`;
    return html`<div class="stack" style="--gap:16px">
      <${PlanTotal} meals=${draft} per=${per} target=${t} /><${PlanList} meals=${draft} per=${per} />
      <${Button} block size="l" icon="check" onClick=${() => save({ meals: draft, rest: null, note: "" }, "app")}>Je la prends<//>
      <div class="nu-add-3 two"><button type="button" onClick=${propose}><${Icon} name="repeat" size=${20} /><span>Une autre</span></button><button type="button" onClick=${mine}><${Icon} name="pencil" size=${20} /><span>La modifier</span></button></div>
      <p class="xs muted">Des exemples de repas, pas un régime. Allergie, maladie, grossesse${NB}: vois avec un professionnel.</p>${editor}</div>`;
  }
  const list = rest && plan.rest ? plan.rest : plan.meals;
  return html`<div class="stack" style="--gap:16px">
    ${plan.rest && html`<${Segmented} label="Quel jour" value=${rest ? "repos" : "seance"} options=${[{ value: "seance", label: "Jours de séance" }, { value: "repos", label: "Jours de repos" }]} onChange=${(/** @type {string} */ v) => setRest(v === "repos")} />`}
    <${PlanTotal} meals=${list} per=${per} target=${t} />
    ${plan.note && html`<div class="nu-note"><${Icon} name="message-circle" size=${18} /><span class="wrap-any">${plan.note}</span></div>`}
    <${PlanList} meals=${list} per=${per} />
    <${List}><${Row} icon="clipboard-list" tone="leaf" title="Ma liste de courses" sub=${shoppingSaid(shoppingLeft(w, me, now))} onClick=${() => { haptic("tap"); setShop(true); }} /><//>
    ${theirs ? html`<p class="small sub">${`Écrite par ${coach} le ${fmtDM(E.todayOf(me, plan.at)).replace(/\.$/, "")}. Un aliment ne te plaît pas${NB}? Ouvre le repas dans Nutrition, puis touche les deux flèches.`}</p>`
      : html`<div class="nu-add-3 two"><button type="button" onClick=${() => { haptic("tap"); setEdit({ meals: plan.meals, rest: plan.rest || null, note: plan.note || "" }); }}><${Icon} name="pencil" size=${20} /><span>Modifier</span></button>${t && html`<button type="button" onClick=${propose}><${Icon} name="repeat" size=${20} /><span>Une autre</span></button>`}</div>
        <div class="nu-links"><button type="button" class="nu-link" onClick=${drop}><${Icon} name="trash-2" size=${18} />Retirer ma journée type</button></div>`}
    ${editor}${shop && html`<${ShoppingSheet} w=${w} me=${me} now=${now} numbers=${numbers} onClose=${() => setShop(false)} />`}
  </div>`;
}
/** L'assiette d'accueil. @type {any[]} */
const HERO = [{ name: "a", g: 150, group: "legume" }, { name: "b", g: 90, group: "feculent" }, { name: "c", g: 90, group: "proteine" }, { name: "d", g: 40, group: "fruit" }];

/* ================= Idées de repas ================= */

/** @param {PageProps} p */
function Ideas({ w, me, now }) {
  const toast = useToast(), nu = E.nutritionFor(w, me.id, now), per = perOf(nu ? nu.mode : ""), numbers = per !== "rien";
  const at = E.mealMoment(/** @type {any} */ ({ id: "", at: now, label: "" }), E.tzOf(me)) || "midi", [moment, setMoment] = useState(at), [turn, setTurn] = useState(0), [open, setOpen] = useState("");
  const tz = E.tzOf(me), noted = nu ? nu.list.map(m => E.mealMoment(m, tz)) : [], want = nu && nu.target && numbers ? E.mealRoom(nu.target, nu.eaten, noted, moment) : null, day = Math.floor(now / 864e5);
  const list = useMemo(() => E.ideasFor({ moment, want, diet: me.diet, day: day + turn * 3, max: 6 }), [moment, turn, day, me.diet, want && want.kcal]);
  const sel = list.find(i => i.id === open) || null, top = useReveal(turn, { atMount: false }); // une nouvelle liste se lit depuis son début
  const eat = () => {
    if (!sel) return;
    const token = store.update("Repas noté", x => E.logMeal(x, { clientId: me.id, label: sel.name, foods: sel.foods, moment }, Date.now()));
    setOpen("");
    if (!token) return;
    haptic("success");
    toast(`Repas noté${NB}: +${E.POINTS.repas} points.`, { icon: "utensils", undo: () => store.revert(token) });
  };
  return html`<div class="stack" style="--gap:16px" ref=${top}>
    <${Segmented} label="Quand" value=${moment} options=${E.MOMENTS.map(v => ({ value: v, label: E.MEAL_MOMENTS[v] }))} onChange=${setMoment} />
    ${list.length ? html`<div class="list">${list.map(i => html`<button type="button" class="row nu-row" key=${i.id} onClick=${() => { haptic("tap"); setOpen(i.id); }}><${Plate} foods=${i.foods} size=${56} />
        <span class="grow stack" style="--gap:2px"><span class="title clamp2">${i.name}</span>${numbers && html`<span class="subline tnum">${[kcalTxt(i.kcal), per === "macros" ? `${num(i.protein, 0)}${NB}g de protéines` : ""].filter(Boolean).join(" · ")}</span>`}</span><${Icon} name="chevron-right" class="chev" /></button>`)}</div>
      <div class="nu-links"><button type="button" class="nu-link" onClick=${() => { haptic("tick"); setTurn(turn + 1); }}><${Icon} name="repeat" size=${18} />D'autres idées</button></div>`
      : html`<${Empty} icon="salad" title="Aucune idée avec ces filtres" text="Retire un filtre juste en dessous, ou écris ton repas." />`}
    <${DietChips} c=${me} />
    ${sel && html`<${Sheet} open=${true} onClose=${() => setOpen("")} title=${E.MOMENT_NAMES[moment]} footer=${html`<${Button} kind="primary" block icon="check" onClick=${eat}>Je mange ça<//>`}><div class="nu-meal">
      <div class="nu-shot plate"><${Plate} foods=${sel.foods} size=${132} /></div>
      <div class="nu-meal-head"><span class="h2 wrap-any">${sel.name}</span>${numbers && html`<div class="nu-total"><span class="big-num tnum">${num(sel.kcal, 0)}</span><span class="sub">kcal</span></div>`}${per === "macros" && html`<${MacroChips} m=${sel} />`}</div>
      <p class="sub">${sel.how}</p>
      <div class="nu-foods">${sel.foods.map((f, i) => html`<div class="nu-food" key=${f.name} style=${`--i:${i}`}><i class=${`nu-dot ${f.group || "autre"}`} aria-hidden="true"></i><span class="grow stack" style="--gap:0"><span class="nu-food-n wrap-any">${f.name}</span>${numbers && E.houseOf(f) && html`<span class="subline">${E.houseOf(f)}</span>`}</span>${numbers && html`<span class="tnum strong">${`${num(f.g, 0)}${NB}g`}</span>`}</div>`)}</div>
    </div><//>`}
  </div>`;
}

/* ================= Mes réglages ================= */

/** @type {{ v: NutritionMode, title: string, sub: string }[]} */
const MODES = [
  { v: "macros", title: "Complet", sub: "Calories, protéines, glucides, lipides" },
  { v: "calories", title: "Calories seulement", sub: "Ta journée et la moyenne de ta semaine" },
  { v: "habitudes", title: "Sans chiffres", sub: "Tes repas en photo ou en mots, aucun nombre" },
  { v: "aucune", title: "Couper la nutrition", sub: "L'onglet disparaît, tes repas restent" },
];
/** @param {PageProps} p */
function Settings({ base, w, me, now, coach }) {
  const toast = useToast(), nav = useNav(), nu = E.nutritionFor(w, me.id, now), mode = E.nutritionModeOf(me), t = nu ? nu.target : null, share = useShare({ w, me, coach, unreached: coachUnreached(w) });
  const [need, setNeed] = useState(false), [fix, setFix] = useState(/** @type {{ kcal: number, protein: number }|null} */ (null));
  const own = !coach || !t || !t.byCoach || !!t.mine, set = E.coachTargetsOf(me);
  /** @param {NutritionMode} v */
  const pick = v => {
    if (v === mode) return;
    const token = store.update("Réglage de la nutrition", x => E.updateClient(x, { clientId: me.id, patch: { nutrition: v } }, Date.now()));
    if (!token) return;
    haptic("ok");
    toast(v === "aucune" ? "Nutrition coupée. Tu la rallumes dans Moi, « Ma nutrition »." : `${(MODES.find(m => m.v === v) || MODES[0]).title}${NB}: c'est réglé.`, { icon: "check", undo: () => store.revert(token) });
    if (v === "aucune") nav.go(base, { replace: true });
  };
  /** @param {{ kcal: number, protein: number }|null} x */
  const aim = x => {
    const token = store.update("Mon repère", y => E.updateClient(y, { clientId: me.id, patch: { targets: x && { ...x, by: "eleve" } } }, Date.now()));
    setFix(null);
    if (token) { haptic("ok"); toast(x ? `Ton repère${NB}: ${kcalTxt(x.kcal)} par jour.` : "Ton repère est de nouveau calculé.", { icon: "target", undo: () => store.revert(token) }); }
  };
  return html`<div class="stack" style="--gap:22px">
    <section><h2 class="h3">Ce que je vois</h2><div class="list mt8" role="radiogroup" aria-label="Ce que je vois">${MODES.map(m => html`<button type="button" role="radio" aria-checked=${String(mode === m.v)} class="row nu-radio" key=${m.v} onClick=${() => pick(m.v)}>
      <span class="grow stack" style="--gap:1px"><span class="title">${m.title}</span><span class="subline">${m.sub}</span></span><span class="nu-radio-o" aria-hidden="true"><${Icon} name="check" size=${16} stroke=${3} /></span></button>`)}</div></section>
    ${nu && nu.mode !== "habitudes" && html`<section><h2 class="h3">Mon repère</h2>
      ${t ? html`<div class="nu-card col mt8"><div class="nu-total left"><span class="big-num tnum">${num(t.kcal, 0)}</span><span class="sub">kcal par jour</span></div>${nu.mode === "macros" && t.protein && html`<${MacroChips} m=${/** @type {any} */ (t)} />`}
          <p class="small sub">${t.byCoach && coach && !t.mine ? `Fixé par ${coach}.` : t.byCoach ? "Fixé par toi." : t.refKg && !E.hidesWeight(me) ? `Calculé pour ${num(t.refKg, 1)}${NB}kg, ton objectif et tes séances.` : "Calculé d'après tes pesées, ton objectif et tes séances."}</p>
          ${own && !(nu.care && (nu.care.none || t.rest)) && html`<div class="nu-links"><button type="button" class="nu-link" onClick=${() => { haptic("tap"); setFix({ kcal: t.kcal, protein: t.protein || 100 }); }}><${Icon} name="pencil" size=${18} />Le changer</button>${set && html`<button type="button" class="nu-link" onClick=${() => aim(null)}><${Icon} name="rotate-ccw" size=${18} />Le recalculer</button>`}</div>`}</div>`
        : html`<div class="nu-card col mt8"><p class="small sub">${nu.why}</p>${nu.missing.length > 0 && html`<${Button} kind="soft" icon="target" onClick=${() => { haptic("tap"); setNeed(true); }}>${`Combien te faut-il${NB}?`}<//>`}</div>`}</section>`}
    <section><${DietChips} c=${me} big coach=${coach} /></section>
    ${coach && html`<section><h2 class="h3">${`Ce ${queNom(coach)} voit`}</h2><div class="list mt8"><${ToggleRow} title="Mes repas" sub=${E.mealsShared(me) ? `${coach} voit tes repas, leurs photos et tes suivis.` : `${coach} ne voit ni tes repas, ni tes suivis.`} checked=${E.mealsShared(me)}
      onChange=${(/** @type {boolean} */ v) => { if (v) share.share("nutrition"); else { const token = store.update("Partage des repas coupé", x => E.setConsent(x, { clientId: me.id, scope: "nutrition", value: false }, Date.now())); if (token) toast(`${coach} ne voit plus tes repas.`, { icon: "eye-off", undo: () => store.revert(token) }); } }} /></div></section>`}
    <${List}><${Row} icon="lock" title="Où vont mes photos" sub=${`Sur tes appareils${coach && E.mealsShared(me) ? ` et chez ${coach}` : ""}. L'IA les lit une fois, pour ${mode === "habitudes" ? "les aliments" : "les calories"}.`} onClick=${() => nav.go("/mentions")} /><//>
    ${share.sheet}
    ${need && html`<${NeedSheet} w=${w} me=${me} now=${now} coach=${coach} onClose=${() => setNeed(false)} />`}
    ${fix && html`<${Sheet} open=${true} onClose=${() => setFix(null)} title="Mon repère" footer=${html`<${Button} kind="primary" block icon="check" onClick=${() => aim(fix)}>Enregistrer<//>`}><div class="stack" style="--gap:18px">
      <div class="field"><span class="label">Calories par jour</span><${Stepper} value=${fix.kcal} onChange=${(/** @type {number} */ v) => setFix({ ...fix, kcal: v })} step=${50} min=${t ? t.floorKcal : 1200} max=${6000} unit="kcal" label="Calories par jour" decimals=${0} /></div>
      <div class="field"><span class="label">Protéines par jour</span><${Stepper} value=${fix.protein} onChange=${(/** @type {number} */ v) => setFix({ ...fix, protein: v })} step=${5} min=${40} max=${350} unit="g" label="Protéines par jour" decimals=${0} /></div>
      <p class="small sub">${`Pas en dessous de ${kcalTxt(t ? t.floorKcal : 1200)}${NB}: c'est ce que ton corps dépense au repos.`}</p></div><//>`}
  </div>`;
}
