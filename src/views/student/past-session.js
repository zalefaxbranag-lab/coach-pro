// @ts-check
/* « Je l'ai faite mercredi » (VE-12) : une séance faite sans l'app, ou oubliée, se note d'un coup à son jour. La feuille
   montre les exercices et les chiffres prévus CE jour-là (moteur : `E.pastPlan`) ; on touche un exercice pour corriger ce
   qui a changé, ou dire « pas fait ». Les chiffres oubliés ne bloquent pas : la séance compte sans eux. Rien ne démarre,
   rien n'est noté aujourd'hui. Sert aussi à compléter une séance restée ouverte ou à laquelle il manque des exercices. */
import { html, useEffect, useMemo, useRef, useState } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { scrollInto } from "../../lib/scroll.js";
import * as E from "../../engine/index.js";
import { findItem } from "../../domain/program.js";
import { getExercise } from "../../domain/exercises.js";
import { Button, Chip, Notice } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { Sheet } from "../../ui/sheet.js";
import { useConfirm, useToast } from "../../ui/screen.js";
import { NumField } from "./session-ui.js";
import { RPE_SIMPLE } from "./session-plan.js";
import { editedRow, lateOdd, lateRows, lateSets, nextLine, ofPast, pastWord, rowText } from "./past-words.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("./past-words.js").LateRow} LateRow */
/** @typedef {import("./past-words.js").LateEdit} LateEdit */

const cx = (/** @type {any[]} */ ...a) => a.filter(Boolean).join(" ");

/** Une ligne qui s'ouvre plus bas que la feuille : elle vient sous les yeux. Renvoie le `ref` à lui poser. @param {boolean} open */
export function useReveal(open) {
  const ref = useRef(/** @type {HTMLElement|null} */ (null));
  useEffect(() => {
    const el = ref.current, box = open && el ? el.closest(".sheet-body") : null;
    if (!el || !box) return;
    const a = el.getBoundingClientRect(), b = box.getBoundingClientRect();
    if (a.bottom > b.bottom || a.top < b.top) scrollInto(el, a.height > b.height ? "start" : "nearest", false);
  }, [open]);
  return ref;
}

/**
 * @param {{ me: Client, w: World, now: number, date: string, logId?: string, sessionId?: string, onClose: () => void, onDone: () => void }} p
 * `logId` : compléter cette séance-là ; `sessionId` : la séance choisie d'avance. `onDone` : la séance est notée.
 */
export function LateSheet({ me, w, now, date, logId, sessionId, onClose, onDone }) {
  const toast = useToast();
  const confirm = useConfirm();
  const level = me.level || "essentiel";
  const today = E.todayOf(me, now);
  // L'heure d'ouverture : la feuille ne se recalcule pas chaque minute sous les doigts.
  const at0 = useRef(now).current;
  const can = useMemo(() => E.pastSessions(w, me.id, date, at0, logId), [w, me.id, date, logId]);
  const [picked, setPicked] = useState(/** @type {string|null} */ (sessionId || null));
  const sid = picked && can.list.some(s => s.id === picked) ? picked : can.pick;
  // Ce jour-là, l'app proposait une séance douce (nuit difficile, peu d'énergie) : elle, ou la séance entière.
  const [full, setFull] = useState(false);
  const [edits, setEdits] = useState(/** @type {Record<string, LateEdit>} */ ({}));
  const [open, setOpen] = useState(/** @type {string|null} */ (null));
  const [rpe, setRpe] = useState(/** @type {number|null} */ (null));
  const asked = { clientId: me.id, date, ...(sid ? { sessionId: sid } : {}), ...(logId ? { logId } : {}) };
  const soft = useMemo(() => (can.ok ? E.pastPlan(w, asked, at0) : null), [w, sid, date, logId]);
  const light = !!soft && soft.plan.mode === "legere" && !soft.plan.clearance && !soft.plan.talk && !soft.resumed;
  const pp = useMemo(() => (light && full ? E.pastPlan(w, { ...asked, mode: "normale" }, at0) : soft), [soft, full]);
  const title = `Séance ${ofPast(date, today)}`;
  if (!can.ok || !pp) {
    return html`<${Sheet} open=${true} onClose=${onClose} title=${title} footer=${html`<${Button} block kind="secondary" onClick=${onClose}>Fermer<//>`}>
      <${Notice} tone="info" icon="info">${can.why || "Cette séance ne peut plus se noter ici."}<//>
    <//>`;
  }
  const program = E.programOfLog(w, me.id, pp.log) || E.programFor(w, me.id);
  const progItem = (/** @type {string} */ id) => {
    for (const x of [program, ...(w.programs || []).filter(q => q && q.clientId === me.id)]) { const f = x ? findItem(x, id) : null; if (f) return f.item; }
    return null;
  };
  const rows = lateRows(pp.plan, pp.log, progItem);
  const live = rows.map(r => editedRow(r, edits[r.itemId]));
  const work = live.filter(r => !r.warm), warm = live.filter(r => r.warm);
  const texts = pp.plan.blocks.filter(b => b.type === "texte" && b.text && !b.items.length);
  const word = E.warmWord(pp.log);
  const warmOn = warm.some(r => r.n > 0);
  /** @param {string} id @param {LateEdit} patch */
  const change = (id, patch) => setEdits(e => ({ ...e, [id]: { ...(e[id] || {}), ...patch } }));
  const setWarm = (/** @type {boolean} */ on) => { haptic("tick"); setEdits(e => { const n = { ...e }; for (const r of warm) n[r.itemId] = { ...(n[r.itemId] || {}), off: !on }; return n; }); };
  /** @param {string} id */
  const pick = id => { if (id === sid) return; haptic("tick"); setPicked(id); setEdits({}); setOpen(null); setFull(false); };
  /** @param {any[]|undefined} sets  sans : « faite », sans les chiffres */
  const write = sets => {
    const at = Date.now();
    const token = store.update("Séance notée", x => E.logPastSession(x, { ...asked, ...(light && full ? { mode: "normale" } : {}), ...(sets && sets.length ? { sets } : {}), ...(rpe ? { rpe } : {}) }, at));
    if (!token) { toast("Séance non notée. Vérifie les chiffres, puis réessaie.", { tone: "danger" }); return; }
    haptic("success");
    onDone();
    const next = nextLine(token, me.id, at);
    toast(`${pp.log.name} notée ${date === today ? "aujourd'hui" : `pour ${pastWord(date, today)}`}.${next ? ` ${next}` : ""}`, { tone: "ok", icon: "calendar-check", duration: 7000, undo: () => store.revert(token) });
  };
  const save = async () => {
    const odd = lateOdd(live);
    if (odd && !(await confirm({ title: odd.title, text: odd.text, confirmLabel: "Oui, c'est bien ça", cancelLabel: "Corriger" }))) return;
    write(lateSets(live));
  };
  const some = live.some(r => r.n > 0), blankOk = !pp.resumed || pp.log.sets.length > 0;
  const footer = html`${blankOk && html`<${Button} kind="ghost" onClick=${() => write(undefined)}>${pp.resumed ? "Finir sans rien ajouter" : "Je n'ai plus les chiffres"}<//>`}
    <${Button} icon="check" disabled=${!some && live.length > 0} onClick=${save}>Noter la séance<//>`;
  return html`<${Sheet} open=${true} onClose=${onClose} title=${title} footer=${footer}>
    <div class="stack" style="--gap:14px">
      ${can.list.length > 1 && html`<div>
        <div class="sa-q">Quelle séance ?</div>
        <div class="sa-zones" role="group" aria-label="Quelle séance ?">
          ${can.list.map(s => html`<${Chip} key=${s.id} pressed=${s.id === sid} onClick=${() => pick(s.id)}>${s.name}<//>`)}
        </div>
      </div>`}
      <p class="small sub sa-p">${pp.resumed && pp.log.sets.length
        ? "Ce que tu avais noté reste. Voici ce qui manque : touche un exercice pour corriger."
        : "Voici ce qui était prévu. Touche un exercice pour corriger ce qui a changé."}</p>
      ${light && html`<div class="sh-light">
        <span class="small">${full ? "La séance entière." : "Ce jour-là, l'app te proposait une séance douce."}</span>
        <button type="button" class="sa-link" onClick=${() => { haptic("tick"); setFull(!full); setEdits({}); setOpen(null); }}>${full ? "C'était la séance douce" : "J'ai fait la séance entière"}</button>
      </div>`}
      ${texts.map(b => html`<p class="small muted sa-p" key=${b.id}>${b.text}</p>`)}
      ${(work.length > 0 || warm.length > 0) && html`<div class="list sh-late">
        ${warm.length > 0 && html`<button type="button" role="checkbox" aria-checked=${String(warmOn)} class=${cx("row sh-late-row", !warmOn && "off")} onClick=${() => setWarm(!warmOn)}>
          <span class="sh-late-ico" aria-hidden="true"><${Icon} name=${warmOn ? "check" : "minus"} stroke=${3} /></span>
          <span class="grow stack" style="--gap:2px"><span class="title">${word === "mobilité" ? "Mobilité" : "Échauffement"}</span>
            <span class="subline">${warmOn ? (word === "mobilité" ? "Faite" : "Fait") : word === "mobilité" ? "Pas faite" : "Pas fait"}</span></span>
        </button>`}
        ${work.map(r => html`<${LateItem} key=${r.itemId} row=${r} level=${level} open=${open === r.itemId} onOpen=${() => { haptic("tick"); setOpen(open === r.itemId ? null : r.itemId); }}
          onChange=${(/** @type {LateEdit} */ v) => change(r.itemId, v)} base=${rows.find(x => x.itemId === r.itemId) || r} />`)}
      </div>`}
      <div>
        <div class="sa-q">C'était comment ? <span class="sa-q-word">Facultatif</span></div>
        <div class="sa-zones" role="group" aria-label="C'était comment ?">
          ${RPE_SIMPLE.map(o => html`<${Chip} key=${o.value} pressed=${rpe === o.value} onClick=${() => { haptic("tick"); setRpe(rpe === o.value ? null : o.value); }}>${o.label}<//>`)}
        </div>
      </div>
    </div>
  <//>`;
}

/**
 * Un exercice : ce qui sera noté, en une ligne ; touché, il s'ouvre pour corriger (séries, répétitions, poids) ou dire
 * « pas fait ».
 * @param {{ row: LateRow, base: LateRow, level: string, open: boolean, onOpen: () => void, onChange: (v: LateEdit) => void }} p
 */
function LateItem({ row, base, level, open, onOpen, onChange }) {
  const kgWord = level === "essentiel" ? "Poids" : "Charge";
  const ex = getExercise(row.exerciseId || "");
  const off = row.n === 0;
  const text = rowText(row, level);
  const fixed = base.n === 0; // tout était déjà noté : rien à ajouter ici
  const ref = useReveal(open);
  return html`<div class=${cx("sh-late-item", open && "open")} ref=${ref}>
    <button type="button" class=${cx("row sh-late-row", off && !row.had && "off")} aria-expanded=${fixed ? undefined : String(open)} disabled=${fixed} onClick=${onOpen}
        aria-label=${`${row.name} : ${text}${fixed ? "" : ". Corriger"}`}>
      <span class="sh-late-ico" aria-hidden="true"><${Icon} name=${off && !row.had ? "minus" : "check"} stroke=${3} /></span>
      <span class="grow stack" style="--gap:2px"><span class="title clamp2 wrap-any">${row.name}</span><span class="subline tnum">${text}${!fixed && row.had ? ` de plus` : ""}</span></span>
      ${!fixed && html`<${Icon} name=${open ? "chevron-up" : "pencil"} class="chev" />`}
    </button>
    ${open && !fixed && html`<div class="sh-late-edit">
      ${!off && html`<div class="sa-entry-fields">
        <div class="sa-field"><span class="sa-field-k">Séries</span><${NumField} value=${row.n} onChange=${(/** @type {number} */ x) => onChange({ n: Math.max(1, Math.round(x)) })} step=${1} min=${1} max=${10} unit=${row.n > 1 ? "séries" : "série"} label="Séries" decimals=${0} /></div>
        ${typeof row.v.reps === "number" && html`<div class="sa-field"><span class="sa-field-k">Répétitions</span><${NumField} value=${row.v.reps} onChange=${(/** @type {number} */ x) => onChange({ reps: Math.round(x) })} step=${1} min=${0} max=${999} unit="rép." label="Répétitions" decimals=${0} /></div>`}
        ${row.load && html`<div class="sa-field"><span class="sa-field-k">${kgWord}</span><${NumField} value=${typeof row.v.kg === "number" ? row.v.kg : null} onChange=${(/** @type {number} */ x) => onChange({ kg: x })} step=${E.incrementFor(ex || null)} min=${0} max=${500} unit="kg" label=${row.hand ? `${kgWord}, par haltère` : kgWord} decimals=${2} placeholder="—" /></div>`}
        ${typeof row.v.sec === "number" && html`<div class="sa-field"><span class="sa-field-k">Durée</span><${NumField} value=${row.v.sec} onChange=${(/** @type {number} */ x) => onChange({ sec: Math.round(x) })} step=${5} min=${0} max=${36000} unit="s" label="Durée en secondes" decimals=${0} /></div>`}
        ${typeof row.v.m === "number" && html`<div class="sa-field"><span class="sa-field-k">Distance</span><${NumField} value=${row.v.m} onChange=${(/** @type {number} */ x) => onChange({ m: Math.round(x) })} step=${10} min=${0} max=${100000} unit="m" label="Distance en mètres" decimals=${0} /></div>`}
      </div>`}
      <${Button} kind="ghost" size="s" icon=${off ? "check" : "x"} onClick=${() => { haptic("tick"); onChange({ off: !off }); }}>${off ? "Finalement, je l'ai fait" : row.had ? "Rien de plus sur cet exercice" : "Pas fait"}<//>
    </div>`}
  </div>`;
}
