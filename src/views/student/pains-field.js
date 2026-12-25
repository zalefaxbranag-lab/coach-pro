// @ts-check
/* La question « Une douleur ? » de la forme du jour (VE-04). Une ligne par zone, et chaque geste ne change que sa ligne :
   - une douleur déjà notée aujourd'hui reste affichée ; « Modifier » change sa note, « Aucune douleur » la retire ;
   - une douleur forte d'un jour d'avant, sans nouvelles, a sa propre question (VE-01) ;
   - « Une autre douleur » ajoute une zone, sans toucher aux autres.
   Les règles (lignes, ce qui manque, ce qui part au moteur) sont pures, testables sans navigateur. */
import { html, useEffect, useRef, useState } from "../../lib/html.js";
import { cap } from "../../lib/format.js";
import { haptic } from "../../lib/haptics.js";
import { scrollInto } from "../../lib/scroll.js";
import * as E from "../../engine/index.js";
import { ZONES } from "../../domain/zones.js";
import { noteRead } from "../../ai/health-read.js";
import { Button, TextArea } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { skipSecondTap, useReveal } from "../../ui/reveal.js";
import { PainScale, TWICE_MS } from "./session-ui.js";
import { painWord, zoneWord } from "./session-plan.js";
import { dayRef, yourZone } from "./today-follow.js";
import { NB } from "./settings-words.js";
import { CHEST, ZonePick, alsoWords, mayBeHeart } from "./zone-pick.js";
import { HealthSaid } from "./health-said.js";

/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../engine/session.js").TodayPlan} TodayPlan */

/**
 * Une ligne. from : déjà notée aujourd'hui (`jour`), douleur forte d'un jour d'avant sans nouvelles (`avant`), ajoutée ici
 * (`ici`). was : la note connue avant ce formulaire (`told` : le mot déjà dit avec elle) ; when : son jour (« lundi »).
 * score null : pas encore de réponse ; ask : l'endroit dont la question du cœur attend sa réponse (zone null d'ici là).
 * @typedef {{ zone:string|null, from:'jour'|'avant'|'ici', score:number|null, note:string, was?:number, told?:string, when?:string, ask?:string }} PainRow
 */

/**
 * Lignes au départ : les douleurs fortes sans nouvelles d'abord, puis celles d'aujourd'hui. `asked` : la zone venue de
 * l'assistant ou d'Aujourd'hui (« Noter une douleur »), prête à noter si elle n'a pas déjà sa ligne ; `open` : « Oui » déjà
 * touché ailleurs, une ligne vide attend.
 * @param {TodayPlan} plan @param {string|null} asked @param {boolean} open @returns {PainRow[]}
 */
export function startRows(plan, asked, open) {
  /** @type {PainRow[]} */
  const rows = [
    ...(plan.ask || []).map(p => /** @type {PainRow} */ ({ zone: p.zone, from: "avant", score: null, note: "", was: p.score, when: dayRef(p.date, plan.date) })),
    ...E.painListOf(plan.readiness).map(p => /** @type {PainRow} */ ({ zone: p.zone, from: "jour", score: p.score, note: p.note || "", was: p.score, told: p.note || "" })),
  ];
  if (open && !(asked ? rows.some(r => r.zone === asked) : rows.length)) rows.push({ ...(asked && mayBeHeart(asked) ? { zone: null, ask: asked } : { zone: asked }), from: "ici", score: null, note: "" });
  return rows;
}

/** Ce qui manque encore, en quelques mots ; "" si tout est dit. `pain` : la réponse à « Une douleur ? ». @param {readonly PainRow[]} rows @param {boolean|null} pain @returns {string} */
export function rowsMissing(rows, pain) {
  const wait = rows.find(r => r.from === "avant" && r.score === null);
  if (wait) return `Et ${yourZone(/** @type {string} */ (wait.zone)).replace(/^T/, "t")}, aujourd'hui ?`;
  if (pain === null) return rows.some(r => r.from === "avant") ? "Une autre douleur aujourd'hui ?" : "Une douleur aujourd'hui ?";
  const half = pain ? rows.find(r => r.from === "ici" && (!r.zone || r.score === null)) : undefined;
  return !half ? "" : half.ask ? "Réponds d'abord : oui ou non." : half.zone ? "À quel point ?" : "Où as-tu mal ?";
}

/**
 * Ce qui bloque encore « Enregistrer » ; "" : on peut. Une douleur dite en entier s'enregistre seule, sans attendre le sommeil ni
 * l'énergie (ELV-05) ; sans douleur, les trois réponses.
 * @param {{ rows: readonly PainRow[], pain: boolean|null, sleep: number|null, energy: number|null }} f @returns {string}
 */
export function formMissing({ rows, pain, sleep, energy }) {
  const ask = rowsMissing(rows, pain);
  if (rows.some(r => r.from === "avant" && r.score === null)) return ask;
  if (pain && !ask && saidOf(rows, pain).some(p => p.score > 0)) return "";
  return !sleep ? "Dis-moi comment tu as dormi." : !energy ? "Dis-moi ton énergie." : ask;
}
/** Ce qu'on peut enregistrer sans l'avoir dit : « Sommeil et énergie : facultatifs. » @param {number|null} sleep @param {number|null} energy */
export const optionalLeft = (sleep, energy) => (!sleep && !energy ? "Sommeil et énergie : facultatifs." : !sleep ? "Sommeil : facultatif." : !energy ? "Énergie : facultatif." : "");
/** Une ligne choisie sans sa note : la zone, sinon null. @param {readonly PainRow[]} rows @param {boolean|null} pain */
export const halfRow = (rows, pain) => (pain && (rows.find(r => r.from === "ici" && r.zone && r.zone !== CHEST && r.score === null) || {}).zone) || null;

/**
 * Ce que l'élève dit, zone par zone, pour `saveReadiness` (`pains`). Une ligne d'aujourd'hui pas touchée se redit telle
 * quelle : rien ne change. « Aucune » (`pain` faux) écarte ce qui n'était qu'ébauché ici.
 * @param {readonly PainRow[]} rows @param {boolean|null} pain @returns {{ zone:string, score:number, note?:string }[]}
 */
export function saidOf(rows, pain) {
  return rows.filter(r => r.zone && r.zone !== CHEST && r.score !== null && (pain || r.from !== "ici"))
    .map(r => ({ zone: /** @type {string} */ (r.zone), score: /** @type {number} */ (r.score), ...(r.note.trim() ? { note: r.note.trim() } : {}) }));
}

/** Les lignes une fois enregistrées : tout ce qui fait mal est « noté aujourd'hui », et se modifie sur sa ligne. @param {readonly PainRow[]} rows @param {boolean|null} pain @returns {PainRow[]} */
export const savedRows = (rows, pain) => saidOf(rows, pain).filter(r => r.score > 0).map(r => ({ zone: r.zone, from: "jour", score: r.score, note: r.note || "", was: r.score, told: r.note || "" }));

/**
 * Un signe grave écrit dans un mot nouveau (« j'ai perdu connaissance hier soir »), même sans zone ni intensité : il passe avant
 * tout ce qui manque, et part comme une alerte, pas comme une douleur (P1-1, ELV-02). null sinon.
 * @param {readonly PainRow[]} rows @param {boolean|null} pain @param {import("../../ai/health-read.js").Mother} [mother] enceinte, ou après un accouchement (`E.isMother`)
 * @returns {{ zone: string|null, score: number|null, note: string, kind: import("../../ai/safety.js").DangerKind, before: boolean }|null}
 */
export function graveOf(rows, pain, mother) {
  for (const r of pain ? rows : []) {
    const note = r.note.trim(), read = r.from !== "avant" && note && note !== r.told ? noteRead(r.zone, note, mother) : null;
    if (read && read.kind === "danger") return { zone: r.zone, score: r.score, note, kind: read.danger, before: !!read.before };
  }
  return null;
}

/** Les douleurs du jour, en mots, pour une question : « genou 9/10, épaule 3/10 ». @param {readonly PainRow[]} rows */
export const rowsWords = rows => rows.filter(r => r.zone && r.score).map(r => `${zoneWord(/** @type {string} */ (r.zone))}${NB}${r.score}/10`).join(", ");

/**
 * Ton genou aujourd'hui ? (douleur forte d'un jour d'avant) : l'échelle est ouverte, « Aucune douleur » en premier.
 * @param {{ row: PainRow, onChange: (patch: Partial<PainRow>) => void }} p
 */
export function AskRow({ row, onChange }) {
  const zone = /** @type {string} */ (row.zone);
  return html`<section class="sa-rq" aria-label=${`${yourZone(zone)} aujourd'hui ?`}>
    <h2 class="sa-rq-t">${yourZone(zone)} aujourd'hui ?</h2>
    <div class="sa-paindetail first">
      <div class="sa-q">${cap(row.when || "")} : ${row.was}/10 <span class="sa-q-word">${row.score === null ? "Et maintenant ?" : `Maintenant : ${row.score ? `${row.score}/10 · ${painWord(row.score)}` : "aucune douleur"}`}</span></div>
      <${PainScale} score=${row.score} onPick=${(/** @type {number} */ n) => onChange({ score: n })} none=${true} label=${`${yourZone(zone)}, intensité de 1 à 10`} />
    </div>
  </section>`;
}

/**
 * Sous le mot d'une douleur : un signe a sa conduite tout de suite, avant d'enregistrer (ELV-03). `grave` : la phrase d'un signe
 * grave, comme pour « Poitrine ». @param {{ me: Client, row: PainRow, grave: any }} p
 */
function NoteSaid({ me, row, grave }) {
  const note = row.note.trim(), read = noteRead(row.zone, note, E.isMother(me));
  const danger = !!read && read.kind === "danger" && note !== row.told, box = useReveal(danger, { atMount: false, keepField: true });
  if (!read) return null;
  if (read.kind === "danger") return danger ? html`<div ref=${box}>${grave}</div>` : null;
  return html`<div class="sa-said" role="status"><${HealthSaid} key=${read.kind} me=${me} text=${note} read=${read} /></div>`;
}

/**
 * Une douleur notée aujourd'hui : repliée, sa note et « Modifier » ; ouverte, l'échelle et le mot, pour CETTE zone.
 * @param {{ me: Client, row: PainRow, open: boolean, onOpen: () => void, onChange: (patch: Partial<PainRow>) => void, noteLabel: () => any, graveHint: any }} p
 */
function NotedRow({ me, row, open, onOpen, onChange, noteLabel, graveHint }) {
  const zone = /** @type {string} */ (row.zone);
  const name = cap(zoneWord(zone));
  const changed = row.was !== undefined && row.score !== row.was;
  return html`<div class="sa-painrow">
    <div class="sa-painrow-h">
      <span class="grow stack" style="--gap:2px">
        <span class="strong">${name} · ${row.score ? `${row.score}/10` : "aucune douleur"}</span>
        <span class="xs sub">${row.score ? painWord(row.score) : "C'est passé"}${changed ? ` (${row.was}/10 plus tôt aujourd'hui)` : ""}</span>
      </span>
      ${!open && html`<button type="button" class="sa-link" aria-label=${`Modifier : ${name}`} onClick=${() => { haptic("tick"); onOpen(); }}>Modifier</button>`}
    </div>
    ${open && html`<div class="stack mt12" style="--gap:14px">
      <${PainScale} score=${row.score} onPick=${(/** @type {number} */ n) => onChange({ score: n })} none=${true} label=${`${name}, intensité de 1 à 10`} />
      ${!!row.score && html`<div>${noteLabel()}
        <${TextArea} value=${row.note} onInput=${(/** @type {string} */ v) => onChange({ note: v })} rows=${2} maxLength=${500} label=${`Note sur la douleur : ${name}`} placeholder="Depuis quand, quel mouvement…" />
        <${NoteSaid} me=${me} row=${row} grave=${graveHint} /></div>`}
    </div>`}
  </div>`;
}

/**
 * La question « Une douleur ? » : « Aucune » ou « Oui », puis une ligne par zone. « Aucune » avec des douleurs déjà notées
 * aujourd'hui demande confirmation en les nommant (`onNone`) : jamais effacées d'un toucher.
 * @param {{ rows: PainRow[], setRows: (rows: PainRow[]) => void, pain: boolean|null, onNone: () => void, onYes: () => void,
 *   me: Client, alertButton: any, chestHint: any, graveHint: any, noteLabel: () => any, noteName: string, only?: boolean }} p
 *   only : on vient pour ça, « Aucune » ou « Oui » ne se demande plus
 */
export function PainsField({ rows, setRows, pain, onNone, onYes, me, alertButton, chestHint, graveHint, noteLabel, noteName, only = false }) {
  const [open, setOpen] = useState(/** @type {string|null} */ (null));
  const health = (me.health && Array.isArray(me.health.zones) ? me.health.zones : []).map(z => z.zone);
  const zones = [...ZONES].sort((a, b) => (health.includes(b.id) ? 1 : 0) - (health.includes(a.id) ? 1 : 0));
  /** @param {number} i @param {Partial<PainRow>} patch */
  const change = (i, patch) => setRows(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const shown = rows.map((r, i) => ({ r, i })).filter(x => x.r.from !== "avant");
  const last = rows.length - 1;
  const cur = rows[last] && rows[last].from === "ici" ? rows[last] : null; // la ligne ajoutée en dernier, encore ouverte
  const others = rows.some(r => r.from === "avant");
  const full = !cur || (!!cur.zone && cur.zone !== CHEST && cur.score !== null);
  // « Une autre douleur » touché deux fois : les zones apparaissent sous le doigt, le second toucher n'en choisit pas une.
  const added = useRef(-Infinity);
  // La nouvelle question arrive à l'écran : sur un petit téléphone, elle serait au-dessus de ce qu'on voit.
  const fresh = useRef(/** @type {HTMLElement|null} */ (null));
  useEffect(() => { if (performance.now() - added.current < TWICE_MS) { scrollInto(fresh.current, "start", false); skipSecondTap(); } }, [rows.length]);
  // « Oui » : « Où ? » vient à l'écran (petit iPhone : elle était sous le pli), et le second toucher d'un doigt pressé n'y choisit rien.
  const where = useReveal(pain === true, { atMount: false });
  // « Poitrine » : le pourquoi du bouton rouge vient avec lui (il naissait derrière la barre du bas, même sur un grand iPhone).
  const chestBox = useReveal(!!cur && cur.zone === CHEST, { atMount: false, keepField: true });
  /** @param {string|null} id @param {string} [from] */
  const pickZone = (id, from) => change(last, { zone: id, ask: id ? undefined : from, ...(id && from && !rows[last].note.trim() ? { note: alsoWords(from) } : {}) });
  const add = () => { haptic("tick"); added.current = performance.now(); setOpen(null); setRows([...rows, { zone: null, from: "ici", score: null, note: "" }]); };
  const title = others ? "Une autre douleur ?" : "Une douleur ?";
  return html`<section class="sa-rq" aria-label=${title}>
    ${!only && html`<h2 class="sa-rq-t" id="sa-rq-pain">${title}</h2>
    <div class="sa-rq-opts two" role="group" aria-labelledby="sa-rq-pain">
      <button type="button" class="choice" aria-pressed=${String(pain === false)} onClick=${() => { haptic("tick"); onNone(); }}><${Icon} name="circle-check" /><span>Aucune</span></button>
      <button type="button" class="choice" aria-pressed=${String(pain === true)} onClick=${() => { haptic("tick"); onYes(); }}><${Icon} name="hand" /><span>Oui</span></button>
    </div>`}
    ${pain && html`<div class="sa-paindetail stack" style="--gap:16px">
      ${alertButton}
      ${shown.filter(x => x.r !== cur).map(({ r, i }) => html`<${NotedRow} key=${r.zone} me=${me} row=${r} open=${open === r.zone} graveHint=${graveHint}
        onOpen=${() => setOpen(r.zone)} onChange=${(/** @type {any} */ p) => change(i, p)} noteLabel=${noteLabel} />`)}
      ${cur && html`<div class="stack sa-painnew" style="--gap:16px" key="ici" ref=${fresh}>
        <div ref=${where}>
          <div class="sa-q">${shown.length > 1 ? "Où encore ?" : "Où ?"}</div>
          <${ZonePick} key=${last} zones=${zones.filter(z => !rows.some((r, k) => k !== last && r.zone === z.id))} value=${cur.zone} asking=${cur.ask || null} onPick=${pickZone} label="Zone de la douleur" />
        </div>
        ${cur.zone === CHEST ? html`<div ref=${chestBox}>${chestHint}</div>` : html`<div>
          <div class="sa-q">À quel point ? <span class="sa-q-word">${cur.score === null ? "De 1 (gêne légère) à 10 (très forte)" : `${cur.score}/10 · ${painWord(cur.score)}`}</span></div>
          <${PainScale} score=${cur.score} onPick=${(/** @type {number} */ n) => change(last, { score: n })} />
        </div>`}
        <div>${noteLabel()}
          <${TextArea} value=${cur.note} onInput=${(/** @type {string} */ v) => change(last, { note: v })} rows=${2} maxLength=${500} label=${noteName} placeholder="Depuis quand, quel mouvement…" />
          <${NoteSaid} me=${me} row=${cur} grave=${cur.zone === CHEST ? null : graveHint} />
        </div>
      </div>`}
      <div class="sa-painadd">
        ${full && html`<${Button} kind="secondary" size="s" icon="plus" onClick=${add}>Une autre douleur<//>`}
        ${cur && shown.length > 1 && !full && html`<${Button} kind="ghost" size="s" icon="x" onClick=${() => { haptic("tick"); setRows(rows.slice(0, last)); }}>Pas d'autre douleur<//>`}
      </div>
    </div>`}
  </section>`;
}
