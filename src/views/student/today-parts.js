// @ts-check
/* Aujourd'hui : les cartes secondaires. Forme du jour en trois touches, reçus (décisions du moteur, annulables),
   pesée, repas, habitudes. Chaque geste écrit tout de suite dans le monde, avec « Annuler ». */
import { html, useState } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { kg as fmtKg, num, plural } from "../../lib/format.js";
import { fmtAgo, fmtTime } from "../../lib/dates.js";
import * as E from "../../engine/index.js";
import { Button, Card, IconButton, Input, Notice, ProgressBar } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { NumField } from "./session-ui.js";
import { modeBadge } from "./session.js";

/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Day} Day */
/** @typedef {import("../../engine/session.js").TodayPlan} TodayPlan */

const cx = (/** @type {any[]} */ ...a) => a.filter(Boolean).join(" ");

/* ================= Mots de la forme ================= */

export const SLEEP = [
  { value: 1, label: "Mal dormi", icon: "frown" },
  { value: 2, label: "Moyen", icon: "meh" },
  { value: 3, label: "Bien dormi", icon: "smile" },
];
export const ENERGY = [
  { value: 1, label: "Basse", icon: "battery-medium" },
  { value: 2, label: "Moyenne", icon: "activity" },
  { value: 3, label: "Haute", icon: "zap" },
];
/** Résumé d'une forme en mots : « Bien dormi · énergie haute · pas de douleur ». @param {import("../../lib/types.js").Readiness} r */
export function readinessWords(r) {
  const s = SLEEP.find(x => x.value === r.sleep), e = ENERGY.find(x => x.value === r.energy);
  const pain = r.pain && r.pain.score > 0 ? `douleur ${E.zoneAu(r.pain.zone)} (${r.pain.score}/10)` : "pas de douleur";
  return [s ? s.label : "", e ? `énergie ${e.label.toLowerCase()}` : "", pain].filter(Boolean).join(" · ");
}

/* ================= Forme du jour, en trois touches ================= */

/**
 * Trois rangées (sommeil, énergie, douleur). Dès que sommeil et énergie sont choisis et « pas de douleur », c'est
 * enregistré ; « Oui » à la douleur ouvre l'écran complet (zone, intensité) avec les deux premières réponses.
 * @param {{ base: string, me: Client, plan: TodayPlan }} p
 */
export function ReadinessQuick({ base, me, plan }) {
  const nav = useNav();
  const toast = useToast();
  const [sleep, setSleep] = useState(/** @type {number|null} */ (null));
  const [energy, setEnergy] = useState(/** @type {number|null} */ (null));
  const [noPain, setNoPain] = useState(false);
  const r = plan.readiness && plan.readiness.sleep ? plan.readiness : null;
  if (r) {
    return html`<${Card}>
      <div class="sa-formdone">
        <span class="tile ok" aria-hidden="true"><${Icon} name="activity" /></span>
        <div class="grow stack" style="--gap:2px">
          <div class="strong">Forme notée</div>
          <div class="small sub">${readinessWords(r)}</div>
          ${plan.kind === "seance" && (plan.mode === "normale" ? html`<div class="small">${plan.modeWhy}</div>` : html`<div class="mt4">${modeBadge(plan.mode)}</div>`)}
        </div>
        <${Button} kind="ghost" size="s" onClick=${() => nav.go(`${base}/forme`)}>Modifier<//>
      </div>
    <//>`;
  }
  /** @param {number|null} s @param {number|null} e @param {boolean} none */
  const maybeSave = (s, e, none) => {
    if (!s || !e || !none) return;
    const at = Date.now();
    const token = store.update("Forme du jour", x => E.saveReadiness(x, { clientId: me.id, sleep: s, energy: e }, at));
    if (!token) { toast("Forme non enregistrée. Réessaie.", { tone: "danger" }); return; }
    haptic("success");
    const after = plan.kind === "seance" ? E.todayFor(token, me.id, at) : null;
    toast(after ? after.modeWhy : "Forme notée.", { icon: "activity", undo: () => store.revert(token) });
  };
  /** @param {{label: string, opts: {value: number, label: string, icon: string}[], value: number|null, onPick: (v: number) => void}} q */
  const row = q => html`<div class="sa-qrow">
    <span class="sa-qrow-k">${q.label}</span>
    <div class="sa-qrow-opts" role="group" aria-label=${q.label}>
      ${q.opts.map(o => html`<button type="button" key=${o.value} aria-pressed=${String(q.value === o.value)} onClick=${() => { haptic("tick"); q.onPick(o.value); }}>
        <${Icon} name=${o.icon} /><span>${o.label}</span></button>`)}
    </div>
  </div>`;
  return html`<${Card}>
    <div class="sa-quick">
      <div class="between"><div class="strong">Ta forme du jour</div><button type="button" class="sa-link" onClick=${() => nav.go(`${base}/forme`)}>Détails<${Icon} name="chevron-right" size=${16} /></button></div>
      <p class="small sub" style="margin:2px 0 0">${plan.kind === "seance" ? "Trois touches : ta séance s'adapte." : "Trois touches, pour suivre ta récupération."}</p>
      ${row({ label: "Sommeil", opts: SLEEP, value: sleep, onPick: v => { setSleep(v); maybeSave(v, energy, noPain); } })}
      ${row({ label: "Énergie", opts: ENERGY, value: energy, onPick: v => { setEnergy(v); maybeSave(sleep, v, noPain); } })}
      <div class="sa-qrow">
        <span class="sa-qrow-k">Douleur</span>
        <div class="sa-qrow-opts two" role="group" aria-label="Douleur">
          <button type="button" aria-pressed=${String(noPain)} onClick=${() => { haptic("tick"); setNoPain(true); maybeSave(sleep, energy, true); }}><${Icon} name="circle-check" /><span>Aucune</span></button>
          <button type="button" aria-pressed="false" onClick=${() => nav.go(`${base}/forme?sommeil=${sleep || ""}&energie=${energy || ""}&douleur=1`)}><${Icon} name="hand" /><span>Oui</span></button>
        </div>
      </div>
    </div>
  <//>`;
}

/* ================= Reçus ================= */

/**
 * Ce que le moteur a décidé ces 7 derniers jours (avec sa raison) ; les décisions d'organisation sont annulables.
 * @param {{ me: Client, w: World, now: number }} p
 */
export function Receipts({ me, w, now }) {
  const toast = useToast();
  const [all, setAll] = useState(false);
  // « Journée recalculée » : la carte Repas montre déjà le reste du jour, et l'annuler ne changerait rien.
  const list = E.receiptsFor(w, me.id, now).filter(r => r.decision.kind !== "journee_recalculee");
  if (!list.length) return null;
  const shown = all ? list : list.slice(0, 3);
  /** @param {string} id */
  const undo = id => {
    const at = Date.now();
    const token = store.update("Décision annulée", x => E.undoDecision(x, { decisionId: id, by: "eleve" }, at));
    if (!token) { toast("Impossible d'annuler cette décision.", { tone: "danger" }); return; }
    haptic("ok");
    toast("Décision annulée : ton planning est revenu comme avant.", { icon: "undo-2", undo: () => store.revert(token) });
  };
  return html`<section class="section" aria-labelledby="sa-rec-h">
    <div class="section-head"><h2 class="h3" id="sa-rec-h">Ce qui a bougé</h2>${list.length > 3 && html`<button type="button" class="sa-link" onClick=${() => setAll(!all)}>${all ? "Moins" : `Tout (${list.length})`}</button>`}</div>
    <div class="list">
      ${shown.map(r => html`<div class="row sa-receipt" key=${r.decision.id}>
        <span class="tile neutral" aria-hidden="true"><${Icon} name=${r.decision.family === "progression" ? "trending-up" : r.decision.kind === "exercice_remplace" || r.decision.kind === "exercice_retire" ? "repeat" : "calendar-clock"} /></span>
        <span class="grow stack" style="--gap:2px">
          <span class="title wrap-any">${r.decision.title}</span>
          <span class="subline wrap-any">${r.text}</span>
          <span class="xs muted">${fmtAgo(r.decision.at, now)}${r.decision.status === "annulee" ? " · annulée" : ""}</span>
        </span>
        ${r.canUndo && html`<${Button} kind="ghost" size="s" icon="undo-2" onClick=${() => undo(r.decision.id)}>Annuler<//>`}
      </div>`)}
    </div>
  </section>`;
}

/* ================= Pesée ================= */

/** Dernière pesée connue (jusqu'à 60 jours). @param {Record<string, Day>} days @param {string} today */
export function lastWeigh(days, today) {
  const keys = Object.keys(days).filter(k => k <= today).sort().reverse().slice(0, 90);
  for (const k of keys) { const wt = days[k] && days[k].weight; if (wt && typeof wt.kg === "number") return { date: k, kg: wt.kg }; }
  return null;
}

/** @param {{ me: Client, w: World, today: string }} p */
export function WeighCard({ me, w, today }) {
  const toast = useToast();
  const days = E.daysOf(w, me.id);
  const cur = days[today] && days[today].weight ? days[today].weight : null;
  const last = lastWeigh(days, today);
  const [edit, setEdit] = useState(false);
  const [val, setVal] = useState(/** @type {number|null} */ (cur ? cur.kg : last ? last.kg : null));
  const save = () => {
    if (typeof val !== "number" || !(val >= 25 && val <= 350)) { toast("Indique un poids entre 25 et 350 kg.", { tone: "danger" }); return; }
    const at = Date.now();
    const v = val;
    const token = store.update("Pesée notée", x => E.logWeight(x, { clientId: me.id, kg: v }, at));
    if (!token) { toast("Pesée non enregistrée.", { tone: "danger" }); return; }
    haptic("ok");
    setEdit(false);
    toast(`Pesée notée : ${fmtKg(v)}.`, { icon: "scale", undo: () => store.revert(token) });
  };
  if (cur && !edit) {
    return html`<${Card}>
      <div class="hstack">
        <span class="tile" aria-hidden="true"><${Icon} name="scale" /></span>
        <div class="grow stack" style="--gap:2px"><div class="small muted">Pesée du jour</div><div class="mid-num">${fmtKg(cur.kg)}</div>
          <div class="xs muted">Notée à ${fmtTime(cur.at, E.tzOf(me))}</div></div>
        <${Button} kind="ghost" size="s" onClick=${() => { setVal(cur.kg); setEdit(true); }}>Modifier<//>
      </div>
    <//>`;
  }
  return html`<${Card}>
    <div class="stack" style="--gap:10px">
      <div class="hstack"><span class="tile" aria-hidden="true"><${Icon} name="scale" /></span>
        <div class="grow"><div class="strong">Pesée</div><div class="xs muted">${last ? `Dernière : ${fmtKg(last.kg)}` : "Le matin, à jeun : c'est le plus fiable."}</div></div></div>
      <div class="sa-weigh">
        <${NumField} value=${val} onChange=${setVal} step=${0.1} min=${25} max=${350} unit="kg" label="Poids" decimals=${1}
          placeholder="—" from=${me.goal && typeof me.goal.targetKg === "number" ? me.goal.targetKg : 70} />
        <${Button} icon="check" onClick=${save}>Noter<//>
      </div>
    </div>
  <//>`;
}

/* ================= Repas ================= */

/** @param {{ base: string, me: Client, w: World, plan: TodayPlan }} p */
export function MealsCard({ base, me, w, plan }) {
  const nav = useNav();
  const toast = useToast();
  const [text, setText] = useState("");
  const n = plan.nutrition;
  const day = E.daysOf(w, me.id)[plan.date];
  const meals = day && Array.isArray(day.meals) ? day.meals : [];
  const add = () => {
    const t = text.trim();
    if (!t) return;
    const at = Date.now();
    const token = store.update("Repas noté", x => E.logMeal(x, { clientId: me.id, text: t }, at));
    if (!token) { toast("Repas non compris. Écris par exemple « poulet riz haricots ».", { tone: "danger" }); return; }
    haptic("ok");
    setText("");
    toast("Repas noté.", { icon: "utensils", undo: () => store.revert(token) });
  };
  /** @param {string} id @param {string} label */
  const remove = (id, label) => {
    const at = Date.now();
    const token = store.update("Repas retiré", x => E.removeMeal(x, { clientId: me.id, mealId: id }, at));
    if (!token) return;
    toast(`Repas retiré : ${label}.`, { icon: "trash-2", undo: () => store.revert(token) });
  };
  return html`<section class="section" aria-labelledby="sa-meals-h">
    <div class="section-head"><h2 class="h3" id="sa-meals-h">Repas</h2><span class="small muted">${plural(meals.length, "repas", "repas")}</span></div>
    <${Card}>
      <div class="stack" style="--gap:12px">
        ${n && html`<div class="stack" style="--gap:10px">
          <div class="sa-macro">
            <div class="between"><span class="small strong">Énergie</span><span class="small tnum">${num(n.eaten.kcal, 0)} / ${num(n.kcal, 0)} kcal</span></div>
            <${ProgressBar} value=${n.kcal ? n.eaten.kcal / n.kcal : 0} tone=${n.over > 0 ? "warn" : "accent"} label="Calories mangées" />
          </div>
          <div class="sa-macro">
            <div class="between"><span class="small strong">Protéines</span><span class="small tnum">${num(n.eaten.protein, 0)} / ${num(n.protein, 0)} g</span></div>
            <${ProgressBar} value=${n.protein ? n.eaten.protein / n.protein : 0} tone="ok" label="Protéines mangées" />
          </div>
          <div class="small sub">${n.over > 0 ? `${num(n.over, 0)} kcal au-dessus de ta cible : rien de grave, demain est un autre jour.` : `Reste ${num(n.left.kcal, 0)} kcal et ${num(n.left.protein, 0)} g de protéines.`}</div>
          <div class="xs muted">${n.why}</div>
        </div>`}
        ${meals.length > 0 && html`<div class="list plain sa-meals">
          ${meals.map(m => html`<div class="row" key=${m.id}>
            <span class="grow stack" style="--gap:2px"><span class="title clamp2 wrap-any">${m.label}</span>
              <span class="subline tnum">${[typeof m.kcal === "number" ? `${num(m.kcal, 0)} kcal` : "", typeof m.protein === "number" ? `${num(m.protein, 0)} g de protéines` : "", m.by === "ia" ? "estimé" : ""].filter(Boolean).join(" · ") || "Sans estimation"}</span></span>
            <${IconButton} icon="trash-2" label=${`Retirer ${m.label}`} onClick=${() => remove(m.id, m.label)} />
          </div>`)}
        </div>`}
        <div class="sa-mealadd">
          <${Input} value=${text} onInput=${setText} placeholder="Ex. : poulet, riz, haricots verts" label="Noter un repas" onEnter=${add} enterKeyHint="send" maxLength=${300} />
          <${Button} icon="plus" onClick=${add} disabled=${!text.trim()}>Noter<//>
        </div>
        <${Button} kind="soft" icon="mic" block onClick=${() => nav.go(`${base}/dicter`)}>Dicter ma journée<//>
      </div>
    <//>
  </section>`;
}

/* ================= Habitudes ================= */

/** @param {{ me: Client, w: World, today: string }} p */
export function HabitsCard({ me, w, today }) {
  const toast = useToast();
  const habits = Array.isArray(me.habits) ? me.habits : [];
  if (!habits.length) return null;
  const day = E.daysOf(w, me.id)[today];
  const done = (day && day.habits) || {};
  const count = habits.filter(h => done[h]).length;
  /** @param {string} h @param {boolean} v */
  const set = (h, v) => {
    const at = Date.now();
    const token = store.update(v ? "Habitude cochée" : "Habitude décochée", x => E.setHabit(x, { clientId: me.id, habit: h, done: v }, at));
    if (!token) toast("Impossible d'enregistrer.", { tone: "danger" });
  };
  return html`<section class="section" aria-labelledby="sa-hab-h">
    <div class="section-head"><h2 class="h3" id="sa-hab-h">Habitudes</h2><span class="small muted tnum">${count} sur ${habits.length}</span></div>
    <div class="list">
      ${habits.map(h => html`<button type="button" role="checkbox" aria-checked=${String(!!done[h])} class=${cx("row sa-habit", done[h] && "on")} key=${h}
          onClick=${() => { haptic(done[h] ? "tick" : "success"); set(h, !done[h]); }}>
        <span class="sa-box" aria-hidden="true"><${Icon} name="check" stroke=${3} /></span>
        <span class="grow title wrap-any">${h}</span>
      </button>`)}
    </div>
  </section>`;
}

/** Message vide d'un bloc facultatif. @param {{ text: string }} p */
export function SoftNote({ text }) {
  return html`<${Notice}>${text}<//>`;
}
