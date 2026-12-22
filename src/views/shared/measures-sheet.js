// @ts-check
/* Mensurations : la feuille où elles se notent, la même pour l'élève et pour son coach (qui y note aussi la pesée), leurs lignes et leur
   historique. Un dessin par tour montre où passe le mètre. Rien n'est rempli d'avance, ce qui reste vide ne change rien ; un chiffre
   étonnant est demandé avant d'être noté. L'écart se dit, il ne se juge pas : ni couleur, ni flèche, ni but. */
import { html, useRef, useState } from "../../lib/html.js";
import { haptic } from "../../lib/haptics.js";
import { scrollInto } from "../../lib/scroll.js";
import { cap, joinFr, kg as fmtKg, num, parseTyped } from "../../lib/format.js";
import { addDays, dayName, diffDays, fmtDM, fmtLong, weekday } from "../../lib/dates.js";
import { MEASURES } from "../../domain/measures.js";
import { measureCheck, weighCheck } from "../../domain/plausible.js";
import { cmDiff, cmTxt, dateIn, halfCm, lastMeasures, lastWeighIn } from "../../engine/index.js";
import { Button, Notice, Select } from "../../ui/components.js";
import { LineChart, Sparkline } from "../../ui/charts.js";
import { Icon } from "../../ui/icons.js";
import { Sheet } from "../../ui/sheet.js";
import { useConfirm } from "../../ui/screen.js";

/** @typedef {import("../../lib/types.js").Day} Day */
/** @typedef {import("../../domain/measures.js").MeasureId} MeasureId */
/** @typedef {import("../../engine/measures.js").MeasureLine} MeasureLine */
/** @typedef {{ values: Partial<Record<MeasureId, number|null>>, kg?: number|null }} Taken */
/** Une ligne de la feuille : `cur` : noté ce jour-là ; `locked` : noté par l'élève, le coach ne l'écrase pas.
 * @typedef {{ id: 'poids'|MeasureId, name: string, how: string, unit: 'kg'|'cm', cur: number|null, locked: boolean, by: boolean, last: { v: number, date: string }|null,
 *   ask: (v: number) => import("../../domain/plausible.js").Doubt|null }} Field */

const NB = "\u00a0";
/** Où passe le mètre, sur une silhouette de face. @type {Record<MeasureId, string>} */
const TAPE = { poitrine: "M20 31Q30 34 40 31", taille: "M20.5 43.5Q30 46.5 39.5 43.5", hanches: "M18.5 55Q30 58.5 41.5 55", cuisse: "M30.4 66Q35.6 68.6 40.8 66", bras: "M38.5 35.4Q43.6 36.4 47.6 32.5" };

/** La silhouette, et le mètre à l'endroit de ce tour. @param {{ id: MeasureId }} p */
export const Spot = ({ id }) => html`<svg class="ms-fig" viewBox="6 2 48 96" aria-hidden="true" focusable="false">
  <circle class="ms-b" cx="30" cy="10.5" r="7" />
  <path class="ms-b" d="M20 21.5Q30 17.5 40 21.5Q42 23 41.6 27L38.6 42Q38 46 41 54L41 60H19L19 54Q22 46 21.4 42L18.4 27Q18 23 20 21.5Z" />
  <path class="ms-l arm" d="M19.5 25.5L11.5 52M40.5 25.5L48.5 52" />
  <path class="ms-l leg" d="M24.3 59L22.8 92M35.7 59L37.2 92" />
  <path class="ms-gap" d=${TAPE[id]} /><path class="ms-t" d=${TAPE[id]} />
</svg>`;

/**
 * « Noté : tour de taille 82 cm et tour de hanches 98 cm. », « Noté pour hier : poids 68,4 kg. », « 5 mesures notées. », « Retiré : tour de bras. ».
 * `day` : « hier », « mercredi » ; vide pour aujourd'hui. @param {Taken} taken @param {string} [day]
 */
export function takenText(taken, day = "") {
  const all = [...(taken.kg !== undefined ? [{ low: "poids", v: taken.kg, txt: taken.kg === null ? "" : fmtKg(taken.kg) }] : []),
    ...MEASURES.flatMap(m => { const v = taken.values[m.id]; return v === undefined ? [] : [{ low: m.low, v, txt: v === null ? "" : cmTxt(v) }]; })];
  const on = all.filter(x => x.v !== null), off = all.filter(x => x.v === null), when = day ? ` pour ${day}` : "";
  return [on.length > 2 ? `${on.length} mesures notées${when}.` : on.length ? `Noté${when}${NB}: ${joinFr(on.map(x => `${x.low} ${x.txt}`))}.` : "", off.length ? `Retiré${on.length ? "" : when}${NB}: ${joinFr(off.map(x => x.low))}.` : ""].filter(Boolean).join(" ");
}

/** @param {Field} f @param {number} v */
const show = (f, v) => (f.unit === "kg" ? fmtKg(v) : cmTxt(v));
/** « Aujourd'hui », « Hier, lundi 21 décembre », « Dimanche 20 décembre ». @param {string} date @param {string} today */
const dayLabel = (date, today) => (date === today ? "Aujourd'hui" : diffDays(date, today) === 1 ? `Hier, ${fmtLong(date)}` : cap(fmtLong(date)));

/**
 * Noter ou corriger. `days` : les journées que lit cette personne ; `back` : les jours passés encore ouverts ; `coach` : c'est le coach
 * qui mesure (la pesée en plus, et ce que l'élève a noté ce jour-là reste comme il l'a écrit).
 * @param {{ title: string, lead: any, seen: string, days: Record<string, Day>, today: string, back: string[], date?: string, coach?: boolean, first?: string, byName?: string,
 *   onSave: (date: string, taken: Taken) => void, onClose: () => void }} props
 */
export function MeasuresSheet({ title, lead, seen, days, today, back, date: from, coach = false, first = "", byName = "", onSave, onClose }) {
  const confirm = useConfirm();
  const [date, setDate] = useState(from && (from === today || back.includes(from)) ? from : today);
  const [typed, setTyped] = useState(/** @type {Record<string, string>} */ ({}));
  const [sure, setSure] = useState(/** @type {Record<string, number>} */ ({}));
  const [ask, setAsk] = useState(/** @type {{ id: string, v: number, msg: string, fix: number|null, keep: boolean }|null} */ (null));
  const body = useRef(/** @type {HTMLDivElement|null} */ (null));
  const day = days[date] || /** @type {Partial<Day>} */ ({}), last = lastMeasures(days, date);
  const wk = day.weight, prevKg = coach ? lastWeighIn(days, addDays(date, -1)) : null;
  /** @type {Field[]} */
  const fields = [
    ...(coach ? [{ id: /** @type {const} */ ("poids"), name: "Poids", how: "Sur ta balance, toujours la même.", unit: /** @type {const} */ ("kg"), cur: wk ? wk.kg : null, locked: !!wk && wk.by !== "coach", by: false,
      last: prevKg ? { v: prevKg.kg, date: prevKg.date } : null, ask: (/** @type {number} */ v) => weighCheck(v, prevKg ? prevKg.kg : null) }] : []),
    ...MEASURES.map(m => {
      const cur = (day.measures || {})[m.id], was = last[m.id];
      return { id: m.id, name: m.name, how: m.how, unit: /** @type {const} */ ("cm"), cur: cur ? cur.cm : null, locked: coach && !!cur && cur.by !== "coach", by: !!cur && cur.by === "coach",
        last: was ? { v: was.cm, date: was.date } : null, ask: (/** @type {number} */ v) => measureCheck(m, v, was ? was.cm : null) };
    }),
  ];
  /** Ce que dit la case : `undefined` pas touchée (ou pareille), `null` vidée, NaN illisible. @param {Field} f @param {Record<string, string>} [t] */
  const read = (f, t = typed) => {
    if (f.locked || t[f.id] === undefined) return undefined;
    const s = t[f.id].trim();
    if (!s) return f.cur === null ? undefined : null;
    const n = parseTyped(s, f.unit), v = Number.isFinite(n) ? (f.unit === "kg" ? Math.round(n * 10) / 10 : n) : NaN;
    return (f.unit === "cm" ? halfCm(v) : v) === f.cur ? undefined : v;
  };
  const changed = fields.some(f => read(f) !== undefined), noted = fields.some(f => f.cur !== null && !f.locked);
  const rowOf = (/** @type {string} */ id) => /** @type {HTMLElement|null} */ (body.current && body.current.querySelector(`[data-m="${id}"]`));
  const point = (/** @type {string} */ id, focus = false) => setTimeout(() => {
    const row = rowOf(id), input = row && row.querySelector("input");
    if (row) scrollInto(row, "center");
    if (focus && input) input.focus();
  }, 30);
  /** Noter tout ce qui est écrit ; le premier chiffre étonnant se demande, et la réponse reprend ici. @param {Record<string, string>} [t] @param {Record<string, number>} [ok] */
  const save = (t = typed, ok = sure) => {
    /** @type {Taken} */
    const taken = { values: {} };
    let any = false;
    for (const f of fields) {
      const v = read(f, t);
      if (v === undefined) continue;
      if (v !== null) {
        const q = Number.isNaN(v) ? { msg: `Pas compris${NB}: écris un nombre, par exemple ${f.unit === "kg" ? "64,5" : "82"}.`, fix: null, keep: false } : ok[f.id] === v ? null : f.ask(v);
        if (q) { haptic("warn"); setAsk({ id: f.id, v, ...q }); point(f.id); return; }
      }
      any = true;
      if (f.id === "poids") taken.kg = v; else taken.values[f.id] = v === null ? null : halfCm(v);
    }
    setAsk(null);
    if (any) onSave(date, taken); else onClose();
  };
  /** @param {Field} f @param {string} s */
  const type = (f, s) => { setTyped({ ...typed, [f.id]: s }); if (ask && ask.id === f.id) setAsk(null); };
  /** @param {string} id @param {number} v valeur proposée, ou la sienne, confirmée */
  const settle = (id, v) => { const t = { ...typed, [id]: num(v, 1) }, ok = { ...sure, [id]: v }; setTyped(t); setSure(ok); save(t, ok); };
  const next = (/** @type {HTMLInputElement} */ el) => {
    const all = body.current ? [...body.current.querySelectorAll("input")] : [], to = all[all.indexOf(el) + 1];
    if (to) to.focus(); else el.blur();
  };
  const leave = async () => {
    if (changed && !(await confirm({ title: "Fermer sans enregistrer ?", text: "Ce que tu viens d'écrire sera perdu.", confirmLabel: "Fermer", cancelLabel: "Continuer" }))) return;
    onClose();
  };
  return html`<${Sheet} open=${true} onClose=${leave} title=${title}
      footer=${html`<${Button} kind="secondary" onClick=${leave}>Annuler<//><${Button} kind="primary" icon="check" disabled=${!changed} onClick=${() => save()}>Enregistrer<//>`}>
    <div class="stack" style="--gap:12px" ref=${body}>
      <div class="stack" style="--gap:6px">
        <p class="small sub">${lead}</p>
        ${seen && html`<p class="xs muted">${seen}</p>`}
      </div>
      ${back.length > 0 && html`<${Select} label="Jour des mesures" value=${date} onChange=${(/** @type {string} */ v) => { setDate(v); setAsk(null); }} options=${[today, ...back].map(k => ({ value: k, label: dayLabel(k, today) }))} />`}
      ${noted && html`<p class="xs muted">Pour retirer un chiffre, vide sa case.</p>`}
      <div class="ms-list">${fields.map(f => {
        const id = `ms-${f.id}`, q = ask && ask.id === f.id ? ask : null, gone = read(f) === null;
        return html`<div class="ms-row" key=${f.id} data-m=${f.id}>
          ${f.id === "poids" ? html`<span class="ms-ico" aria-hidden="true"><${Icon} name="scale" /></span>` : html`<${Spot} id=${f.id} />`}
          <div class="ms-txt">
            <label class="strong" for=${f.locked ? undefined : id}>${f.name}</label>
            ${!f.locked && html`<span class="xs sub">${f.how}</span>`}
            ${f.locked ? html`<span class="xs muted">${`Noté par ${first}.`}</span>`
              : gone ? html`<span class="xs ms-gone" role="status">Vide : ce chiffre sera retiré.</span>`
              : f.cur !== null ? f.by && byName && html`<span class="xs muted">${`Noté par ${byName}.`}</span>`
              : f.last && html`<span class="xs muted tnum">${`La dernière fois${NB}: ${show(f, f.last.v)}, le ${dateIn(f.last.date, today)}`}</span>`}
          </div>
          ${f.locked ? html`<span class="ms-val strong tnum">${show(f, /** @type {number} */ (f.cur))}</span>` : html`<div class="ms-in">
            <input class="input num" id=${id} inputmode="decimal" autocomplete="off" enterkeyhint="next" value=${typed[f.id] ?? (f.cur !== null ? num(f.cur, 1) : "")} placeholder="—" aria-invalid=${q ? "true" : undefined}
              onInput=${(/** @type {any} */ e) => type(f, e.currentTarget.value)} onFocus=${(/** @type {any} */ e) => { try { e.currentTarget.select(); } catch { /* rien */ } }}
              onKeyDown=${(/** @type {any} */ e) => { if (e.key === "Enter") { e.preventDefault(); next(e.currentTarget); } }} />
            <span class="ms-unit" aria-hidden="true">${f.unit}</span>
          </div>`}
          ${q && html`<div class="ms-more"><${Notice} tone="warn" icon=${f.unit === "kg" ? "scale" : "ruler"} action=${(q.fix !== null || q.keep) && html`<div class="hstack wrap" style="--gap:8px">
              ${q.fix !== null && html`<${Button} kind="primary" size="s" onClick=${() => settle(f.id, /** @type {number} */ (q.fix))}>Noter ${show(f, q.fix)}<//>`}
              ${q.keep && html`<${Button} kind="secondary" size="s" onClick=${() => settle(f.id, q.v)}>Oui, ${show(f, q.v)}<//>`}
              <${Button} kind="ghost" size="s" onClick=${() => { setAsk(null); point(f.id, true); }}>Corriger<//>
            </div>`}><span role="alert">${q.msg}</span><//></div>`}
        </div>`;
      })}</div>
    </div>
  <//>`;
}

/* ================= Ce qui est noté ================= */

/** Mesures qu'il faut pour tracer une courbe (avant : les chiffres seuls). */
export const TAPE_CURVE = 3;
/** « le 14 déc. », « aujourd'hui », « hier ». @param {string} date @param {string} today */
const when = (date, today) => { const n = diffDays(date, today); return n === 0 ? "aujourd'hui" : n === 1 ? "hier" : `le ${dateIn(date, today)}`; };
/** Sous le nom d'un tour : quand, et l'écart depuis la première fois. @param {MeasureLine} l @param {string} today */
export const lineSub = (l, today) => (l.diff === null ? cap(when(l.last.date, today)) : `${l.diff === 0 ? "Stable" : cmDiff(l.diff)} depuis le ${dateIn(l.first.date, today)}`);

/** Une ligne par tour déjà noté : sa dernière valeur, l'écart, la courbe ; touchée, son historique. @param {{ lines: MeasureLine[], today: string, onOpen: (id: MeasureId) => void }} props */
export const MeasureRows = ({ lines, today, onOpen }) => html`<div class="list">${lines.map(l => html`<button type="button" class="row" key=${l.id} onClick=${() => { haptic("tap"); onOpen(l.id); }}>
  <${Spot} id=${l.id} />
  <span class="grow stack" style="--gap:2px"><span class="title">${l.name}</span><span class="subline tnum">${lineSub(l, today)}</span></span>
  <span class="ms-end"><span class="strong tnum">${cmTxt(l.last.cm)}</span>
    ${l.points.length >= TAPE_CURVE && html`<${Sparkline} values=${l.points.map(p => p.cm)} width=${56} height=${22} label="" />`}</span>
  <${Icon} name="chevron-right" class="chev" />
</button>`)}</div>`;

/**
 * L'historique d'un tour : la courbe à partir de trois mesures, puis chaque jour. `onFix` : corriger, tant que ce jour est ouvert.
 * @param {{ line: MeasureLine, today: string, back: string[], byName: string, onFix: ((date: string) => void)|null, onClose: () => void }} props `byName` : qui a pris les mesures du coach (« Léa », « toi »)
 */
export function MeasureHistory({ line, today, back, byName, onFix, onClose }) {
  const rows = [...line.points].reverse(), open = rows.find(p => p.date === today || back.includes(p.date));
  return html`<${Sheet} open=${true} onClose=${onClose} title=${line.name} footer=${html`<${Button} onClick=${onClose}>Fermer<//>`}>
    <div class="stack" style="--gap:14px">
      ${line.points.length >= TAPE_CURVE && html`<div class="sa-clip"><${LineChart} points=${line.points.map(p => ({ x: p.date, y: p.cm }))} height=${160} fmt=${(/** @type {number} */ v) => `${num(v, 1)}${NB}cm`}
        fmtY=${(/** @type {number} */ v) => num(v, 1)} fmtX=${fmtDM} label=${`${line.name}, ${line.points.length} mesures`} seriesLabel=${line.name} /></div>`}
      <ul class="list plain">${rows.map((p, i) => {
        const before = rows[i + 1];
        return html`<li class="row" key=${p.date}>
          <span class="grow stack" style="--gap:2px"><span class="title">${cap(p.date === today ? "aujourd'hui" : `${dayName(weekday(p.date))} ${dateIn(p.date, today)}`)}</span>
            ${(before || p.by) && html`<span class="subline tnum">${[before ? (cmDiff(p.cm - before.cm) === "stable" ? "Comme la fois d'avant" : `${cmDiff(p.cm - before.cm)} depuis la fois d'avant`) : "", p.by && byName ? `noté par ${byName}` : ""].filter(Boolean).join(" · ")}</span>`}</span>
          <span class="strong tnum">${cmTxt(p.cm)}</span>
        </li>`;
      })}</ul>
      ${open && onFix && html`<${Button} kind="secondary" icon="pencil" onClick=${() => onFix(open.date)}>${`Corriger la mesure ${open.date === today ? "d'aujourd'hui" : diffDays(open.date, today) === 1 ? "d'hier" : `du ${dateIn(open.date, today)}`}`}<//>`}
    </div>
  <//>`;
}
