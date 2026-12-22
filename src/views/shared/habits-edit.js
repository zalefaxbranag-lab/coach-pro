// @ts-check
/* Choisir les habitudes à cocher chaque jour : la même feuille pour le coach (fiche, invitation) et pour l'élève qui s'entraîne seul.
   Des lignes qu'on coche d'un toucher, qui ne bougent jamais sous le doigt : celles en place d'abord, puis celles que ce coach donne
   déjà à d'autres, puis des idées ; et un champ pour écrire la sienne. Huit au plus. Un seul « Enregistrer ». */
import { html, useRef, useState } from "../../lib/html.js";
import { haptic } from "../../lib/haptics.js";
import { clean } from "../../lib/format.js";
import { scrollInto } from "../../lib/scroll.js";
import { HABIT_LEN, HABIT_MAX, sameHabit } from "../../engine/index.js";
import { HABIT_IDEAS } from "../../domain/habits.js";
import { Button, Input } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { Sheet } from "../../ui/sheet.js";
import { useConfirm, useToast } from "../../ui/screen.js";
import { useFieldSaid } from "../student/health-said.js";

/** Au-delà de huit. */
const FULL = "Huit habitudes au plus : retires-en une pour en ajouter une autre.";
/** @param {string[]} list @param {string} h */
const has = (list, h) => list.some(x => sameHabit(x, h));

/**
 * Les lignes de la feuille à son ouverture : celles en place, celles que ce coach donne à d'autres, les idées ; jamais deux fois la même.
 * @param {string[]} value @param {string[]} mine @returns {{ now: string[], mine: string[], ideas: string[] }}
 */
export function habitRows(value, mine) {
  const others = mine.filter(h => !has(value, h) && !HABIT_IDEAS.some(i => sameHabit(i.text, h))).slice(0, 6);
  return { now: value, mine: others, ideas: HABIT_IDEAS.map(i => i.text).filter(t => !has(value, t)) };
}

/**
 * @param {{ title: string, lead: string, value: string[], mine?: string[], mineTitle?: string, me?: import("../../lib/types.js").Client|null,
 *   effect?: (list: string[]) => string, saveLabel?: string, onSave: (list: string[]) => void, onClose: () => void }} props
 * `mine` : habitudes de ce coach chez d'autres. `me` : l'élève qui écrit les siennes (ses mots sont lus, comme partout où l'élève écrit).
 * `effect` : ce que fera l'enregistrement, dit tant que quelque chose a changé.
 */
export function HabitsSheet({ title, lead, value, mine = [], mineTitle = "", me = null, effect, saveLabel = "Enregistrer", onSave, onClose }) {
  const confirm = useConfirm(), toast = useToast(), said = useFieldSaid(me);
  const [rows] = useState(() => habitRows(value, mine));
  const [added, setAdded] = useState(/** @type {string[]} */ ([]));
  const [on, setOn] = useState(value);
  const [typed, setTyped] = useState("");
  const body = useRef(/** @type {HTMLDivElement|null} */ (null)), field = useRef(/** @type {HTMLDivElement|null} */ (null));
  const all = [...rows.now, ...rows.mine, ...rows.ideas, ...added];
  /** Dans l'ordre de la feuille : celles en place gardent le leur. @param {string[]} list */
  const inOrder = list => all.filter(h => list.includes(h));
  const next = inOrder(on), full = on.length >= HABIT_MAX, word = clean(typed, HABIT_LEN);
  const changed = next.length !== value.length || next.some((h, i) => h !== value[i]);

  /** @param {string} h */
  const flip = h => {
    if (on.includes(h)) { haptic("tick"); setOn(on.filter(x => x !== h)); return; }
    if (full) { haptic("warn"); toast(FULL, { tone: "danger" }); return; }
    haptic("tick");
    setOn([...on, h]);
  };
  /** Ce qui est écrit rejoint la liste, coché ; déjà là, sa ligne se coche. @returns {string[]|null} la liste qui en résulte ; null : pas de place */
  const take = () => {
    if (!word) return next;
    const known = all.find(h => sameHabit(h, word)), h = known || word;
    if (!on.includes(h) && full) return null;
    if (!known) setAdded([...added, h]);
    if (!on.includes(h)) setOn([...on, h]);
    setTyped("");
    if (known) setTimeout(() => scrollInto(body.current && body.current.querySelector(`[data-h="${all.indexOf(known)}"]`), "center"), 30);
    return known ? inOrder([...on.filter(x => x !== h), h]) : [...next, h];
  };
  const add = () => {
    if (!word) return;
    const isNew = !all.some(h => sameHabit(h, word));
    if (!take()) { haptic("warn"); toast(FULL, { tone: "danger" }); return; }
    haptic("success");
    // La ligne ajoutée pousse le champ vers le bas : il revient sous les yeux, prêt pour la suivante. Un mot d'alerte : sa carte, elle seule.
    if (!said.check(word) && isNew) setTimeout(() => scrollInto(field.current), 30);
  };
  const save = () => {
    // « Enregistrer » prend aussi ce qui est écrit et pas encore ajouté : rien de tapé ne se perd.
    const list = take();
    if (!list) { haptic("warn"); toast(FULL, { tone: "danger" }); return; }
    // Un mot d'alerte écrit là : sa conduite se lit d'abord, la feuille reste.
    if (word && said.check(word)) return;
    onSave(list);
  };
  const leave = async () => {
    if ((changed || word) && !(await confirm({ title: "Fermer sans enregistrer ?", text: "Ce que tu viens de choisir sera perdu.", confirmLabel: "Fermer", cancelLabel: "Continuer" }))) return;
    onClose();
  };
  const row = (/** @type {string} */ h) => html`<button type="button" role="checkbox" aria-checked=${String(on.includes(h))} class=${`row hb-row${on.includes(h) ? " on" : ""}`} key=${h}
      data-h=${all.indexOf(h)} onClick=${() => flip(h)}>
    <span class="sa-box" aria-hidden="true"><${Icon} name="check" stroke=${3} /></span>
    <span class="grow title wrap-any">${h}</span>
  </button>`;
  const says = effect && (changed || word) ? effect(word && !has(on, word) ? [...next, word] : next) : "";
  return html`<${Sheet} open=${true} onClose=${leave} title=${title}
      footer=${html`<${Button} kind="secondary" onClick=${leave}>Annuler<//><${Button} kind="primary" icon="check" disabled=${!changed && !word} onClick=${save}>${saveLabel}<//>`}>
    <div class="stack hb" style="--gap:16px" ref=${body}>
      <p class="small sub">${lead}</p>
      ${rows.now.length > 0 && html`<div class="list">${rows.now.map(row)}</div>`}
      ${rows.mine.length > 0 && html`<section class="stack" style="--gap:8px"><h3 class="hb-h">${mineTitle}</h3><div class="list">${rows.mine.map(row)}</div></section>`}
      ${rows.ideas.length > 0 && html`<section class="stack" style="--gap:8px"><h3 class="hb-h">Des idées</h3><div class="list">${rows.ideas.map(row)}</div></section>`}
      ${added.length > 0 && html`<div class="list" aria-label="Ajoutées">${added.map(row)}</div>`}
      <div class="field" ref=${field}>
        <label class="label" for="hb-own">Une autre habitude</label>
        <div class="hb-own">
          <${Input} id="hb-own" value=${typed} onInput=${setTyped} maxLength=${HABIT_LEN} placeholder="Lire 10 pages" enterKeyHint="done" onEnter=${add} />
          <${Button} kind="secondary" icon="plus" disabled=${!word} onClick=${add}>Ajouter<//>
        </div>
        <span class="hint">${full ? FULL : "Une chose simple, à cocher une fois par jour."}</span>
      </div>
      ${said.card}
      ${says && html`<p class="small hb-says" role="status"><${Icon} name="info" size=${16} /><span>${says}</span></p>`}
    </div>
  <//>`;
}
