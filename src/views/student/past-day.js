// @ts-check
/* Hier et les jours d'avant (VE-12) : la feuille d'un jour passé. Une ligne par sujet (séance, pesée, repas, forme,
   habitudes), avec ce qui est noté et un seul geste ; la ligne touchée s'ouvre pour noter ou corriger. Sept jours en
   arrière, jamais avant l'arrivée de l'élève. Chaque geste s'annule depuis son message.
   Entrées : un jour de la semaine et le bouton « Je l'ai faite mercredi » (Séances), « Pas faite mercredi » (reçus
   d'Aujourd'hui), la dernière pesée, les repas, une ligne discrète sous la dictée, et la courbe de poids de Progrès. La vue
   qui les affiche héberge les feuilles (`usePastFlow`), comme « Pas possible aujourd'hui ? » (move-entry.js). */
import { html, useEffect, useRef, useState } from "../../lib/html.js";
import { store, useNow, useWorld } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { studentBase } from "../../lib/link.js";
import { scrollInto } from "../../lib/scroll.js";
import { cap, kg as fmtKg, plural } from "../../lib/format.js";
import { dayShort, diffDays, fmtLong, weekday } from "../../lib/dates.js";
import * as E from "../../engine/index.js";
import { ZONES } from "../../domain/zones.js";
import { Button, Chip, IconButton, Input, Notice } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { Sheet } from "../../ui/sheet.js";
import { useStopScreen, useToast } from "../../ui/screen.js";
import { NumField, PainScale, TWICE_MS, useWeighAsk } from "./session-ui.js";
import { noSessionYet, painWord } from "./session-plan.js";
import { CHEST } from "./session-sheets.js";
import { HistorySheet } from "./sessions-sheets.js";
import { ENERGY, MealAsk, NO_GUILT, SLEEP, mealQuestion, mealSubline, readinessWords, weighCheck, weighShown } from "./today-parts.js";
import { LateSheet } from "./past-session.js";
import { useReveal } from "../../ui/reveal.js";
import { didIt, ofPast, pastTitle, pastWord, weighNear } from "./past-words.js";
import { awareLine, coachAway, painDayText } from "./coach-reach.js";
import { ReachButtons, TellCoach } from "./reach-sheet.js";
import { SevereAdvice, painsToTell, strongOf } from "./severe-steps.js";
import { useKeepSaid } from "./keep-said.js";
import { MealAgain } from "./meal-again.js";
import { useFieldSaid } from "./health-said.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {'seance'|'poids'|'repas'|'forme'|'habitudes'} Topic */

const cx = (/** @type {any[]} */ ...a) => a.filter(Boolean).join(" ");

/**
 * Un doigt qui insiste (second toucher au même endroit, moins de 0,6 s après le premier) ne fait rien de plus : ni un
 * deuxième geste dans la feuille, ni ce qui apparaît dessous quand elle se referme. En place tant qu'une feuille est
 * ouverte, et un instant après. @param {boolean} on
 */
function useTwiceGuard(on) {
  useEffect(() => {
    if (!on) return undefined;
    let last = { x: 0, y: 0, at: -Infinity };
    const guard = (/** @type {MouseEvent} */ e) => {
      const t = e.target instanceof Element ? e.target : null;
      if (!e.isTrusted || e.detail === 0 || !t || t.closest("[data-rapid], input, textarea, select")) return;
      const now = performance.now();
      if (now - last.at < TWICE_MS && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 40) { e.preventDefault(); e.stopImmediatePropagation(); return; }
      last = { x: e.clientX, y: e.clientY, at: now };
    };
    document.addEventListener("click", guard, true);
    return () => { setTimeout(() => document.removeEventListener("click", guard, true), TWICE_MS + 100); };
  }, [on]);
}

/**
 * Les feuilles des jours passés, hébergées par une vue toujours montée. `days` : les jours encore ouverts, d'hier au plus
 * ancien (vide le jour de l'arrivée : rien à proposer). `openDay` : la feuille d'un jour (`topic` : la ligne ouverte
 * d'emblée) ; `openLate` : « Je l'ai faite » ; `openLog` : le détail d'une séance notée.
 * @param {{ w: World, me: Client|null, now: number, base: string, mode: 'demo'|'suivi'|'solo' }} p
 */
export function usePastFlow({ w, me, now, base, mode }) {
  const [day, setDay] = useState(/** @type {{ date: string, topic: Topic|null }|null} */ (null));
  const [late, setLate] = useState(/** @type {{ date: string, logId?: string, sessionId?: string }|null} */ (null));
  const [log, setLog] = useState(/** @type {string|null} */ (null));
  useTwiceGuard(!!(day || late || log));
  const days = me ? E.backDays(w, me.id, now) : [];
  /** @param {string} date @param {Topic|null} [topic] */
  const openDay = (date, topic = null) => { haptic("tap"); setLog(null); setLate(null); setDay({ date, topic }); };
  /** @param {string} date @param {string} [logId] @param {string} [sessionId]  séance choisie d'avance */
  const openLate = (date, logId, sessionId) => { haptic("tap"); setLog(null); setLate({ date, ...(logId ? { logId } : {}), ...(sessionId ? { sessionId } : {}) }); };
  /** @param {string} id */
  const openLog = id => setLog(id);
  const own = me && log ? E.daysOf(w, me.id) : null, list = own ? E.sessionList(own, 60, E.programFor(w, me.id)) : [];
  // Notée aussi par le coach (RC1-14) : une seule des deux se lit, le lien de l'autre l'ouvre.
  const entry = list.find(h => h.log.id === log) || (own && list.find(h => (E.twinOf(own[h.date], h.log) || { id: null }).id === log)) || null;
  // Séance retirée, ou devenue introuvable : sa feuille n'a plus rien à montrer.
  useEffect(() => { if (log && !entry) setLog(null); }, [log, !!entry]);
  const sheets = !me ? null
    : late ? html`<${LateSheet} key=${`late:${late.date}:${late.logId || ""}`} me=${me} w=${w} now=${now} date=${late.date} logId=${late.logId} sessionId=${late.sessionId}
        onClose=${() => setLate(null)} onDone=${() => { setLate(null); setDay(null); }} />`
    : entry ? html`<${HistorySheet} key=${`log:${entry.log.id}`} base=${base} me=${me} w=${w} entry=${entry} mode=${mode} now=${now} onClose=${() => setLog(null)}
        onComplete=${() => openLate(entry.date, entry.log.id)} onDay=${days.includes(entry.date) && !day ? () => openDay(entry.date) : null} />`
    : day ? html`<${DaySheet} me=${me} w=${w} now=${now} base=${base} mode=${mode} days=${days} date=${day.date} topic=${day.topic}
        onDate=${(/** @type {string} */ d) => { haptic("tick"); setDay({ date: d, topic: null }); }} onLate=${openLate} onLog=${openLog} onClose=${() => setDay(null)} />`
    : null;
  return { days, openDay, openLate, openLog, sheets };
}

/**
 * La feuille d'un jour passé.
 * @param {{ me: Client, w: World, now: number, base: string, mode: 'demo'|'suivi'|'solo', days: string[], date: string, topic: Topic|null,
 *   onDate: (date: string) => void, onLate: (date: string, logId?: string) => void, onLog: (id: string) => void, onClose: () => void }} p
 */
function DaySheet({ me, w, now, base, mode, days, date, topic, onDate, onLate, onLog, onClose }) {
  const [open, setOpen] = useState(topic);
  const shown = useRef(date);
  if (shown.current !== date) { shown.current = date; if (open !== null) setOpen(null); }
  const today = E.todayOf(me, now);
  const all = E.daysOf(w, me.id) || {}, day = all[date];
  const toggle = (/** @type {Topic} */ t) => { haptic("tick"); setOpen(open === t ? null : t); };
  const done = () => setOpen(null);
  const p = { me, w, now, date, today, day };
  const meals = (day && Array.isArray(day.meals) ? day.meals : []).filter(Boolean);
  const habits = Array.isArray(me.habits) ? me.habits : [];
  const did = (day && day.habits) || {}, nHab = habits.filter(h => did[h]).length;
  const r = day && day.readiness;
  // Douleur forte notée pour ce jour-là, sans nouvelles depuis : la conduite, ici et maintenant (RE-04).
  const strong = strongOf(E.painListOf(r)).filter(x => E.painSaid(all[today] && all[today].readiness, x.zone) === null);
  const seen = useRef(strong.length), advice = useRef(/** @type {HTMLElement|null} */ (null));
  useEffect(() => { if (strong.length > seen.current) scrollInto(advice.current, "start"); seen.current = strong.length; }, [strong.length]);
  const formText = r && (r.sleep || r.energy || r.sleepH !== undefined || E.painOf(r)) ? readinessWords(r) : "";
  return html`<${Sheet} open=${true} onClose=${onClose} title=${pastTitle(date, today)}
    footer=${html`<${Button} block kind="secondary" onClick=${onClose}>Fermer<//>`}>
    <div class="stack" style="--gap:14px">
      ${days.length > 1 && html`<div class="sh-days" role="group" aria-label="Quel jour ?">
        ${[...days].reverse().map(d => html`<button type="button" key=${d} aria-pressed=${String(d === date)} aria-label=${cap(diffDays(d, today) === 1 ? `Hier, ${fmtLong(d)}` : fmtLong(d))} onClick=${() => d !== date && onDate(d)}>
          <span aria-hidden="true">${diffDays(d, today) === 1 ? "Hier" : dayShort(weekday(d)).slice(0, 3)}</span><b class="tnum" aria-hidden="true">${Number(d.slice(8))}</b></button>`)}
      </div>`}
      ${strong.length > 0 && html`<${SevereAdvice} pains=${strong} when=${pastWord(date, today)} aware=${mode !== "solo" && w.coach ? awareLine(w, w.coach.firstName) : ""} headRef=${advice}>
        ${mode !== "solo" && w.coach && (coachAway(w) ? html`<${ReachButtons} coach=${w.coach.firstName} text=${painDayText(w.coach.firstName, me.firstName, { pains: painsToTell(strong), when: pastWord(date, today) })} />`
          : html`<${TellCoach} coach=${w.coach.firstName} text="" />`)}<//>`}
      <div class="list sh-topics">
        <${SessionLine} ...${p} base=${base} onLate=${onLate} onLog=${onLog} onClose=${onClose} />
        ${(weighShown(me, all, today, mode === "solo") || (day && day.weight)) && html`<${Topic} icon="scale" title="Pesée" sub=${day && day.weight ? `${E.hidesWeight(me) ? "Notée, ton poids est caché" : fmtKg(day.weight.kg)}${day.weight.by === "coach" && w.coach ? `, notée par ${w.coach.firstName}` : ""}` : "Rien de noté"}
          act=${day && day.weight ? "Corriger" : "Ajouter"} open=${open === "poids"} onOpen=${() => toggle("poids")}><${WeighEdit} key=${`w:${date}`} ...${p} onDone=${done} /><//>`}
        ${(E.nutritionModeOf(me) !== "aucune" || meals.length > 0) && html`<${Topic} icon="utensils" title="Repas" sub=${meals.length ? plural(meals.length, "repas noté", "repas notés") : "Rien de noté"}
          act=${meals.length ? "Corriger" : "Ajouter"} open=${open === "repas"} onOpen=${() => toggle("repas")}><${MealsEdit} key=${`m:${date}`} ...${p} meals=${meals} /><//>`}
        <${Topic} icon="activity" title="Forme" sub=${formText || "Rien de noté"} act=${formText ? "Corriger" : "Ajouter"} open=${open === "forme"} onOpen=${() => toggle("forme")}><${FormEdit} key=${`f:${date}`} ...${p} mode=${mode} base=${base} onDone=${done} onClose=${onClose} /><//>
        ${habits.length > 0 && html`<${Topic} icon="circle-check" title="Habitudes" sub=${`${nHab} sur ${habits.length}`} act=${nHab ? "Corriger" : "Ajouter"} open=${open === "habitudes"} onOpen=${() => toggle("habitudes")}>
          <${HabitsEdit} key=${`h:${date}`} ...${p} habits=${habits} did=${did} /><//>`}
      </div>
    </div>
  <//>`;
}

/** Une ligne de la feuille : ce qui est noté, et un geste qui l'ouvre. @param {{ icon: string, title: string, sub: string, act: string, open: boolean, onOpen: () => void, children?: any }} p */
function Topic({ icon, title, sub, act, open, onOpen, children }) {
  const ref = useReveal(open);
  return html`<div class=${cx("sh-topic", open && "open")} ref=${ref}>
    <div class="sh-topic-head">
      <span class="tile neutral" aria-hidden="true"><${Icon} name=${icon} /></span>
      <div class="grow stack" style="--gap:2px"><div class="strong">${title}</div><div class="small sub tnum wrap-any">${sub}</div></div>
      <${Button} kind=${open ? "ghost" : "secondary"} size="s" label=${`${open ? "Fermer" : act} : ${title.toLowerCase()}`} onClick=${onOpen}>${open ? "Fermer" : act}<//>
    </div>
    ${open && html`<div class="sh-topic-body">${children}</div>`}
  </div>`;
}

/* ================= Séance ================= */

/**
 * La séance de ce jour-là : faite (à relire ou corriger), pas terminée, pas faite (« Je l'ai faite »), ou rien de prévu.
 * @param {{ me: Client, w: World, now: number, date: string, today: string, day: any, base: string, onLate: (date: string, logId?: string) => void, onLog: (id: string) => void, onClose: () => void }} p
 */
function SessionLine({ me, w, now, date, today, base, onLate, onLog, onClose }) {
  const nav = useNav();
  const toast = useToast();
  const program = E.programFor(w, me.id);
  const entries = E.sessionList(E.daysOf(w, me.id), 30, program).filter(h => h.date === date && (h.log.status !== "abandonnee" || h.log.sets.length));
  const can = E.pastSessions(w, me.id, date, now);
  const ag = E.agendaFor(w, me.id, now), d = ag ? ag.days.find(x => x.date === date) : null;
  const stale = entries.find(h => h.log.status === "en_cours") || null;
  const shown = entries.filter(h => h !== stale);
  const keep = () => {
    if (!stale) return;
    const at = Date.now();
    const token = store.update("Séance gardée", x => E.abandonSession(x, { clientId: me.id, logId: stale.log.id }, at));
    if (!token) { toast("Ça n'a pas marché. Réessaie.", { tone: "danger" }); return; }
    haptic("tick");
    toast("C'est gardé : ce que tu as fait compte.", { tone: "ok", undo: () => store.revert(token) });
  };
  if (shown.length || stale) {
    return html`${shown.map(h => {
      const words = E.setsWords({ work: h.sets, warm: h.warm || 0 }, E.warmWord(h.log));
      const blank = !!h.log.late && !h.log.sets.length;
      return html`<div class="sh-topic" key=${h.log.id}><div class="sh-topic-head">
        <span class=${cx("tile", h.log.status === "faite" ? "ok" : "neutral")} aria-hidden="true"><${Icon} name=${h.log.status === "faite" ? "circle-check" : "circle-pause"} /></span>
        <div class="grow stack" style="--gap:2px"><div class="strong wrap-any">${h.name}</div><div class="small sub tnum">${h.log.status === "faite" ? "Faite" : "Arrêtée en route"}${blank ? ", sans les chiffres" : words ? ` · ${words}` : ""}</div></div>
        <${Button} kind="secondary" size="s" onClick=${() => (blank ? onLate(date, h.log.id) : onLog(h.log.id))}>${blank ? "Ajouter les chiffres" : E.fixableLog(w, me.id, date, h.log.id, now) ? "Corriger" : "Voir"}<//>
      </div></div>`;
    })}${stale && html`<div class="sh-topic"><div class="sh-topic-head">
        <span class="tile neutral" aria-hidden="true"><${Icon} name="circle-pause" /></span>
        <div class="grow stack" style="--gap:2px"><div class="strong wrap-any">${stale.name}</div><div class="small sub">Pas terminée${stale.log.sets.length ? "" : ", rien de noté"}</div></div>
      </div>
      <div class="sh-topic-acts">
        <${Button} size="s" icon="check" onClick=${() => onLate(date, stale.log.sets.length ? stale.log.id : undefined)}>${stale.log.sets.length ? "La compléter" : didIt(date, today)}<//>
        ${stale.log.sets.length > 0 && html`<${Button} kind="secondary" size="s" onClick=${keep}>Garder ce que j'ai fait<//>`}
      </div></div>`}`;
  }
  // Arrêtée par l'app (douleur forte, alerte) : jamais « Pas faite », et rien n'est proposé à refaire (RE-12).
  const missed = !!d && d.kind === "seance" && d.status === "manquee" && !d.sick && !d.before && !d.paused;
  const name = missed && d ? d.name || "Séance" : "";
  // Refaisable aujourd'hui : la même séance, dans son aperçu (« Commencer »).
  const redo = missed && d && d.sessionId && E.canStartSession(w, me.id, now, d.sessionId).ok ? d.sessionId : null;
  return html`<div class="sh-topic"><div class="sh-topic-head">
      <span class="tile neutral" aria-hidden="true"><${Icon} name=${missed ? "dumbbell" : d && d.sick ? "heart" : "moon"} /></span>
      <div class="grow stack" style="--gap:2px"><div class="strong wrap-any">${missed ? name : "Séance"}</div>
        <div class="small sub">${missed ? "Pas faite" : d && d.sick ? (d.stop === "douleur" ? "Repos : douleur forte" : d.stop ? "Repos, pour ta santé" : "Jour malade") : d && d.movedTo ? `Déplacée à ${E.dayWord(d.movedTo, today)}` : d && d.paused ? "Suivi en pause" : noSessionYet(E.daysOf(w, me.id)) ? "Pas encore commencé" : "Rien de prévu ce jour-là"}</div></div>
    </div>
    ${can.ok ? html`<div class="sh-topic-acts">
      <${Button} kind=${missed ? "primary" : "secondary"} size="s" icon="check" onClick=${() => onLate(date)}>${missed ? didIt(date, today) : "J'ai fait une séance ce jour-là"}<//>
      ${redo && html`<${Button} kind="ghost" size="s" onClick=${() => { onClose(); nav.go(`${base}/seance/${encodeURIComponent(redo)}`); }}>La faire aujourd'hui<//>`}
    </div>` : can.why && html`<p class="small muted sa-p sh-topic-why">${can.why}</p>`}
  </div>`;
}

/* ================= Pesée ================= */

/** @param {{ me: Client, w: World, date: string, today: string, day: any, onDone: () => void }} p */
function WeighEdit({ me, w, date, today, day, onDone }) {
  const toast = useToast();
  const cur = day && day.weight ? day.weight.kg : null;
  const near = weighNear(E.daysOf(w, me.id), date), hidden = E.hidesWeight(me);
  const [val, setVal] = useState(/** @type {number|null} */ (hidden ? null : cur !== null ? cur : near));
  const [check, setCheck, uncheck] = useWeighAsk();
  const ask = useReveal(!!check);
  /** @param {number|null} v */
  const write = v => {
    if (v !== null && v === cur) { onDone(); return; }
    const at = Date.now();
    const token = store.update(v === null ? "Pesée retirée" : cur === null ? "Pesée notée" : "Pesée corrigée", x => E.setPastWeight(x, { clientId: me.id, date, kg: v }, at));
    if (!token) { toast("Pesée non enregistrée.", { tone: "danger" }); return; }
    haptic("ok");
    onDone();
    toast(v === null ? `Pesée ${ofPast(date, today)} retirée.` : `Pesée ${ofPast(date, today)} ${cur === null ? "notée" : "corrigée"}${hidden ? "" : ` : ${fmtKg(v)}`}.`, { icon: "scale", undo: () => store.revert(token) });
  };
  const save = () => {
    if (typeof val !== "number" || !Number.isFinite(val)) { toast("Indique ton poids en kg, par exemple 64,5.", { tone: "danger" }); return; }
    const q = weighCheck(val, near, hidden);
    if (q) { haptic("warn"); setCheck({ v: val, ...q }); return; }
    write(val);
  };
  return html`<div class="stack" style="--gap:10px">
    <div class="sa-weigh">
      <${NumField} value=${val} onChange=${(/** @type {number} */ v) => { setVal(v); uncheck(); }} step=${0.1} min=${0} max=${9999} unit="kg" label=${`Poids ${ofPast(date, today)}`} decimals=${1} placeholder="—" from=${hidden ? 70 : near ?? 70}
        onBad=${() => { setVal(null); uncheck(); }} />
      <${Button} icon="check" onClick=${save}>Noter<//>
    </div>
    ${check && html`<div ref=${ask}><${Notice} tone="warn" icon="scale" action=${html`<div class="hstack wrap" style="--gap:8px">
        ${check.fix !== null && html`<${Button} kind="primary" size="s" onClick=${() => write(/** @type {number} */ (check.fix))}>Noter ${fmtKg(/** @type {number} */ (check.fix))}<//>`}
        ${check.keep && html`<${Button} kind="secondary" size="s" onClick=${() => write(check.v)}>Oui, ${fmtKg(check.v)}<//>`}
        <${Button} kind="ghost" size="s" onClick=${() => setCheck(null)}>Corriger<//>
      </div>`}><span role="alert">${check.msg}</span><//></div>`}
    ${cur !== null && html`<div><button type="button" class="sa-link sh-quiet" onClick=${() => write(null)}><${Icon} name="trash-2" size=${16} />Retirer cette pesée</button></div>`}
  </div>`;
}

/* ================= Repas ================= */

/** @param {{ me: Client, date: string, today: string, now: number, meals: import("../../lib/types.js").Meal[] }} p */
function MealsEdit({ me, date, today, meals }) {
  const toast = useToast();
  const [text, setText] = useState("");
  const [moment, setMoment] = useState(/** @type {string|null} */ (null));
  const [asked, setAsked] = useState("");
  const [check, setCheck] = useState(/** @type {import("./today-parts.js").MealDoubt|null} */ (null));
  const said = useFieldSaid(me); // comme aujourd'hui (ELV-02)
  const per = E.nutritionModeOf(me) === "macros" ? "macros" : E.nutritionModeOf(me) === "calories" ? "kcal" : "rien";
  const redo = E.mealsAgain(store.get(), me.id, Date.now(), { text, date, moment, typing: true });
  /** Le même repas, d'un toucher, au moment choisi. @param {import("../../lib/types.js").Meal} m */
  const redoMeal = m => {
    const at = Date.now();
    const token = store.update("Repas noté", x => E.logPastMeal(x, { clientId: me.id, date, ...E.mealCopy(m, moment || redo.to || redo.moment) }, at));
    if (!token) { toast("Repas impossible à noter. Écris-le avec tes mots.", { tone: "danger" }); return; }
    haptic("ok");
    setText(""); setMoment(null); setCheck(null);
    toast(`Repas ${ofPast(date, today)} noté.`, { icon: "utensils", undo: () => store.revert(token) });
  };
  /** @param {boolean} [anyway] */
  const add = (anyway = false) => {
    const t = text.trim();
    if (!t) return;
    if (redo.kind === "comme") { if (redo.sure) redoMeal(redo.list[0].meal); else { haptic("warn"); setAsked(t); } return; }
    if (!anyway) said.check(t);
    const q = mealQuestion(t, per !== "rien", anyway); // les mêmes questions qu'aujourd'hui (EQ-24, VE-11)
    if (q) { haptic("warn"); setCheck(q); return; }
    const c = E.mealCheck(t), at = Date.now();
    const token = store.update("Repas noté", x => E.logPastMeal(x, { clientId: me.id, date, text: t, ...(moment ? { moment } : {}) }, at));
    if (!token) { setCheck({ text: t, status: "vide" }); return; }
    haptic("ok");
    setText(""); setMoment(null); setCheck(null);
    toast(c.feeling ? `Repas ${ofPast(date, today)} noté. ${NO_GUILT}` : `Repas ${ofPast(date, today)} noté.`, { icon: c.feeling ? "heart" : "utensils", undo: () => store.revert(token) });
  };
  /** @param {string} id @param {string} label */
  const drop = (id, label) => {
    const at = Date.now();
    const token = store.update("Repas retiré", x => E.dropPastMeal(x, { clientId: me.id, date, mealId: id }, at));
    if (token) toast(`Repas retiré : ${label}.`, { icon: "trash-2", undo: () => store.revert(token) });
  };
  const pending = check && check.text === text.trim() ? check : null, ask = useReveal(!!pending);
  const same = useReveal(!text.trim() && redo.list.length > 0); // petit iPhone : « Midi » touché, les repas à refaire s'ouvrent sous le bouton du bas
  return html`<div class="stack" style="--gap:12px">
    ${meals.length > 0 && html`<div class="list plain sa-meals">
      ${meals.map(m => html`<div class="row" key=${m.id}>
        <span class="grow stack" style="--gap:2px"><span class="title clamp2 wrap-any">${m.label}</span>${mealSubline(m, per, E.tzAt(me, m.at)) && html`<span class="subline tnum">${mealSubline(m, per, E.tzAt(me, m.at))}</span>`}</span>
        <${IconButton} icon="trash-2" label=${`Retirer ${m.label}`} onClick=${() => drop(m.id, m.label)} />
      </div>`)}
    </div>`}
    <${Input} value=${text} onInput=${setText} placeholder="Ex. : poulet, riz, haricots verts" label=${`Noter un repas ${ofPast(date, today)}`} onEnter=${() => add(false)} enterKeyHint="send" maxLength=${300} />
    <div class="sa-zones" role="group" aria-label="À quel moment ?">
      ${Object.entries(E.MEAL_MOMENTS).map(([k, v]) => html`<${Chip} key=${k} pressed=${moment === k} onClick=${() => { haptic("tick"); setMoment(moment === k ? null : k); }}>${v}<//>`)}
    </div>
    ${pending && html`<div ref=${ask}><${MealAsk} q=${pending} onYes=${() => add(true)} /></div>`}
    ${said.card}
    <div class="sa-same" ref=${same}>${!pending && html`<${MealAgain} again=${redo} per=${per} today=${today} tz=${E.tzOf(me)} asked=${!!asked && asked === text.trim()} onPick=${redoMeal} />`}</div>
    <div><${Button} size="s" icon="plus" onClick=${() => add(false)} disabled=${!text.trim()}>Noter ce repas<//></div>
  </div>`;
}

/* ================= Forme ================= */

/**
 * Nuit, énergie, douleur de ce jour-là. Une douleur déjà notée reste (elle ne s'efface jamais d'ici : c'est aujourd'hui
 * qu'on dit comment ça va). « Poitrine » : un signe grave, même hier, l'écran d'arrêt et l'alerte comme aujourd'hui.
 * @param {{ me: Client, w: World, date: string, today: string, day: any, mode: 'demo'|'suivi'|'solo', base: string, onDone: () => void, onClose: () => void }} p
 */
function FormEdit({ me, w, date, today, day, onDone, onClose }) {
  const toast = useToast();
  const stop = useStopScreen();
  const r = day && day.readiness ? day.readiness : null, noted = E.painListOf(r), had = noted.length > 0;
  const [sleep, setSleep] = useState(/** @type {number|null} */ (r && r.sleep ? r.sleep : null));
  const [energy, setEnergy] = useState(/** @type {number|null} */ (r && r.energy ? r.energy : null));
  const [pain, setPain] = useState(/** @type {boolean|null} */ (null));
  const [zone, setZone] = useState(/** @type {string|null} */ (null));
  const [score, setScore] = useState(/** @type {number|null} */ (null));
  const chest = pain === true && zone === CHEST;
  const newSleep = sleep && (!r || r.sleep !== sleep) ? sleep : null, newEnergy = energy && (!r || r.energy !== energy) ? energy : null;
  const painReady = pain === false || (pain === true && !!zone && score !== null);
  const ready = chest || (pain === true ? painReady : !!(newSleep || newEnergy || pain === false));
  const kept = useRef(false);
  const where = useReveal(pain === true); // petit iPhone : « Où ? » serait tout entière sous le bouton du bas
  const chestBox = useReveal(chest, { atMount: false, keepField: true }); // et l'avertissement de « Poitrine » aussi
  // Feuille fermée, autre jour ou autre ligne ouverte avant « Noter » : ce qui est dit se garde (ELV-05).
  useKeepSaid(() => {
    if (kept.current || !ready) return;
    if (chest) { toast("Douleur dans la poitrine : rien n'est signalé.", { tone: "danger", duration: 12000, action: { label: "Signaler", onClick: () => save() } }); return; }
    save();
  });
  const save = () => {
    const at = Date.now();
    kept.current = true;
    if (chest) {
      const running = E.sessionInProgress(store.get(), me.id, at);
      stop("coeur", running ? "seance" : "repos");
      store.update("Alerte signalée", x => E.reportAlert(x, { clientId: me.id, kind: "coeur", note: `Douleur dans la poitrine, ${fmtLong(date)}.` }, at), { undoable: false });
      onClose();
      return;
    }
    if (!ready) { kept.current = false; return; }
    const z = zone, sc = score, none = pain === false, some = pain === true;
    const token = store.update("Forme notée", x => {
      let n = newSleep || newEnergy ? E.setPastForm(x, { clientId: me.id, date, ...(newSleep ? { sleep: newSleep } : {}), ...(newEnergy ? { energy: newEnergy } : {}) }, at) : x;
      if (none) n = E.reportPastPain(n, { clientId: me.id, date, score: 0 }, at);
      if (some && z && sc !== null) n = E.reportPastPain(n, { clientId: me.id, date, zone: z, score: sc }, at);
      return n;
    });
    // La douleur dont on vient de parler, pas la plus forte du jour (RE-11).
    const same = some && z ? noted.find(x => x.zone === z) : null;
    if (!token) { toast(same ? `Déjà noté : douleur ${E.zoneAu(same.zone)}, ${same.score}/10.` : "Rien de nouveau à noter.", { tone: "info" }); return; }
    haptic(some && sc !== null && E.isSeverePain(sc) ? "warn" : "ok");
    onDone();
    // Une douleur se suit : Aujourd'hui demande comment ça va (`painToFollow`) ; forte, la feuille dit tout de suite quoi faire.
    toast(`Forme ${ofPast(date, today)} notée.`, { icon: "activity", undo: () => store.revert(token) });
  };
  /** @param {{ label: string, opts: { value: number, label: string, icon: string }[], value: number|null, onPick: (v: number) => void }} q */
  const row = q => html`<div class="sa-qrow"><span class="sa-qrow-k">${q.label}</span>
    <div class="sa-qrow-opts" role="group" aria-label=${q.label}>
      ${q.opts.map(o => html`<button type="button" key=${o.value} aria-pressed=${String(q.value === o.value)} onClick=${() => { haptic("tick"); q.onPick(o.value); }}><${Icon} name=${o.icon} /><span>${o.label}</span></button>`)}
    </div></div>`;
  return html`<div class="stack" style="--gap:10px">
    ${row({ label: "Sommeil", opts: SLEEP, value: sleep, onPick: setSleep })}
    ${row({ label: "Énergie", opts: ENERGY, value: energy, onPick: setEnergy })}
    ${had && html`<p class="small sub sa-p">${noted.length > 1 ? "Douleurs notées" : "Douleur notée"} ce jour-là : ${noted.map(x => `${E.zoneLe(x.zone)}, ${x.score}/10`).join(" ; ")}.</p>`}
    <div class="sa-qrow"><span class="sa-qrow-k">Douleur</span>
      <div class=${cx("sa-qrow-opts", !had && "two")} role="group" aria-label="Douleur">
        ${!had && html`<button type="button" aria-pressed=${String(pain === false)} onClick=${() => { haptic("tick"); setPain(pain === false ? null : false); }}><${Icon} name="circle-check" /><span>Aucune</span></button>`}
        <button type="button" aria-pressed=${String(pain === true)} onClick=${() => { haptic("tick"); setPain(pain === true ? null : true); }}><${Icon} name="hand" /><span>${had ? "Une autre" : "Oui"}</span></button>
      </div></div>
    ${pain === true && html`<div class="stack" style="--gap:12px">
      <div ref=${where}><div class="sa-q">Où ?</div>
        <div class="sa-zones" role="group" aria-label="Zone de la douleur">
          <${Chip} pressed=${zone === CHEST} onClick=${() => setZone(CHEST)}>Poitrine<//>
          ${ZONES.map(z => html`<${Chip} key=${z.id} pressed=${zone === z.id} onClick=${() => setZone(z.id)}>${z.label}<//>`)}
        </div></div>
      ${chest ? html`<p class="small sa-danger-hint" role="status" ref=${chestBox}><${Icon} name="triangle-alert" size=${16} /><span>Une douleur dans la poitrine doit être prise au sérieux, même passée : « Signaler » affiche les numéros d'urgence.</span></p>`
        : html`<div><div class="sa-q">À quel point ? <span class="sa-q-word">${score === null ? "De 1 (gêne légère) à 10 (très forte)" : `${score}/10 · ${painWord(score)}`}</span></div><${PainScale} score=${score} onPick=${setScore} /></div>`}
    </div>`}
    <div>${chest ? html`<${Button} kind="danger" icon="shield-alert" onClick=${save}>Signaler<//>` : html`<${Button} size="s" icon="check" disabled=${!ready} onClick=${save}>Noter<//>`}</div>
  </div>`;
}

/* ================= Habitudes ================= */

/** @param {{ me: Client, date: string, habits: string[], did: Record<string, boolean> }} p */
function HabitsEdit({ me, date, habits, did }) {
  const toast = useToast();
  /** @param {string} h */
  const flip = h => {
    const v = !did[h], at = Date.now();
    haptic(v ? "success" : "tick");
    if (!store.update(v ? "Habitude cochée" : "Habitude décochée", x => E.setPastHabit(x, { clientId: me.id, date, habit: h, done: v }, at))) toast("Impossible d'enregistrer.", { tone: "danger" });
  };
  return html`<div class="list plain">
    ${habits.map(h => html`<button type="button" role="checkbox" aria-checked=${String(!!did[h])} class=${cx("row sa-habit", did[h] && "on")} key=${h} onClick=${() => flip(h)}>
      <span class="sa-box" aria-hidden="true"><${Icon} name="check" stroke=${3} /></span><span class="grow title wrap-any">${h}</span></button>`)}
  </div>`;
}

/* ================= Entrées ================= */

/**
 * Sous la semaine : la dernière séance pas faite, à noter d'un toucher (« Séance A : je l'ai faite mercredi »). Rien à rattraper :
 * rien. Le reste (un jour passé, ses repas, son poids) se note en touchant le jour, ou dans « ⋯ ».
 * @param {{ me: Client, w: World, now: number, days: string[], onLate: (date: string) => void }} p
 */
export function PastEntry({ me, w, now, days, onLate }) {
  if (!days.length) return null;
  const today = E.todayOf(me, now), ag = E.agendaFor(w, me.id, now);
  const d = ag ? E.missedDays(w, me.id, now, ag).filter(x => E.pastSessions(w, me.id, x.date, now).ok)[0] : null;
  return d ? html`<div class="sh-entry"><button type="button" class="sa-link" onClick=${() => onLate(d.date)}><${Icon} name="check" size=${16} />${d.name || "Séance"} : ${didIt(d.date, today).replace(/^Je/, "je")}</button></div>` : null;
}

/**
 * « Corriger une pesée », sous la courbe de Progrès (c'est là qu'une pesée fausse saute aux yeux) : la feuille de la
 * dernière pesée d'avant aujourd'hui, ouverte sur le poids ; les autres jours sont à un toucher. Rien sans pesée ces sept
 * jours. Autonome : la courbe n'a rien à lui passer.
 */
export function WeighFix() {
  const w = useWorld(), now = useNow(30000);
  const me = w.clients.find(c => c.id === w.me.clientId) || null;
  const past = usePastFlow({ w, me, now, base: studentBase(w.ns), mode: w.ns === "solo" || w.ns === "suivi" ? w.ns : "demo" });
  const all = (me && E.daysOf(w, me.id)) || {}, last = past.days.find(d => all[d] && all[d].weight);
  return html`${last && html`<div class="sh-entry"><button type="button" class="sa-link sh-quiet" onClick=${() => past.openDay(last, "poids")}><${Icon} name="pencil" size=${16} />Corriger une pesée</button></div>`}${past.sheets}`;
}
