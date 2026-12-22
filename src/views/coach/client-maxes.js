// @ts-check
/* « Max de Karim » : son max (une répétition) sur chaque exercice prescrit en « % du max », au même endroit que son
   programme. Estimé d'après ses séries, ou noté par le coach ; les kilos de ses séances en découlent (engine/max.js).
   Une ligne dans la fiche (et un lien dans l'éditeur) ouvre une seule feuille pour tous. */
import { html, useMemo, useState } from "../../lib/html.js";
import { store, useWorld } from "../../lib/store.js";
import * as E from "../../engine/index.js";
import { getExercise, isPerHand } from "../../domain/exercises.js";
import { Icon } from "../../ui/icons.js";
import { Button } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { useToast } from "../../ui/screen.js";
import { haptic } from "../../lib/haptics.js";
import { kg as kgText, num } from "../../lib/format.js";
import { dayKey, fmtShort } from "../../lib/dates.js";
import { NumField } from "./editor-fields.js";
import { deNom } from "./programs-bits.js";
import { awayTail } from "./away.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Program} Program */
/** @typedef {ReturnType<typeof E.percentMaxes>[number]} MaxLine */

/** Un max estimé, au demi-kilo : pas de fausse précision. @param {number} v */
const near = v => Math.round(v * 2) / 2;

/** « Squat barre ≈ 140 kg · Développé couché 100 kg · Soulevé de terre à trouver » (≈ : estimé). @param {MaxLine[]} rows */
export const maxSummary = rows => rows.map(r => `${r.name}\u00a0: ${r.ref ? `${r.ref.by === "coach" && !r.ref.tired ? "" : "≈\u00a0"}${kgText(near(r.ref.kg))}` : "à trouver"}`).join(" · ");

/**
 * D'où vient ce max, pour le coach.
 * @param {MaxLine} r @param {string} tz
 */
export function maxState(r, tz) {
  if (!r.ref) return "Pas encore connu : sa première séance servira à l'estimer.";
  const live = r.proven > 0 && Math.abs(r.proven - (r.noted ? r.noted.kg : r.ref.kg)) >= Math.max(2, r.ref.kg * 0.025) ? r.proven : 0;
  if (r.ref.tired) return `Deux séances ratées de suite : ses charges se calculent sur ${kgText(near(r.ref.kg))} pour l'instant${r.noted ? `, au lieu des ${kgText(r.noted.kg)} notés` : ""}.`;
  if (r.noted) return `${E.endDot(`Noté par toi le ${fmtShort(dayKey(r.noted.at, tz))}`)}${live ? ` Ses séries donnent plutôt ${kgText(near(live))}.` : ""}`;
  return live ? `Estimé à ${kgText(near(r.ref.kg))} au début du programme. Ses séries donnent maintenant ${kgText(near(live))} : note-le si tu veux que ses charges suivent.`
    : `Estimé à ${kgText(near(r.ref.kg))} d'après ses séries. Laisse vide : l'app le tient à jour.`;
}

/**
 * Feuille de tous ses max, montée quand elle s'ouvre. `programs` : programmes regardés (le brouillon de l'éditeur), sinon
 * le sien et son cycle suivant.
 * @param {{ onClose: () => void, clientId: string, programs?: (Program|null|undefined)[] }} props
 */
export function MaxSheet({ onClose, clientId, programs }) {
  const w = useWorld();
  const toast = useToast();
  const c = E.clientOf(w, clientId);
  const rows = useMemo(() => E.percentMaxes(w, clientId, Date.now(), programs), [w, clientId, programs]);
  // Ce que le coach a tapé et pas encore enregistré (null : champ vidé, retour à l'estimation).
  const [typed, setTyped] = useState(/** @type {Record<string, number|null>} */ ({}));
  if (!c) return null;
  const first = c.firstName || "ton élève";
  const changed = rows.filter(r => r.exerciseId in typed && typed[r.exerciseId] !== (r.noted ? r.noted.kg : null));
  const save = () => {
    const at = Date.now();
    const token = store.update(`Max ${deNom(first)} notés`, x => changed.reduce((n, r) => E.setMax(n, { clientId, exerciseId: r.exerciseId, kg: typed[r.exerciseId] }, at), x));
    onClose();
    if (!token) return;
    haptic("success");
    toast(`Max ${deNom(first)} enregistrés. ${E.sessionsUnseen(token, E.clientOf(token, clientId)) ? awayTail(token, [clientId]) : "Ses charges suivent dès sa prochaine séance."}`, { tone: "ok", undo: () => store.revert(token) });
  };
  return html`<${Sheet} open=${true} onClose=${onClose} title=${`Max ${deNom(first)}`}
    footer=${html`<${Button} kind="primary" block disabled=${!changed.length} onClick=${save}>Enregistrer<//>`}>
    <div class="stack cc-maxes" style="--gap:16px">
      <p class="small sub">Le poids qu'une seule répétition permet. Ses charges en « % du max » se calculent dessus.</p>
      ${rows.map(r => {
        const hand = isPerHand(r.exerciseId), ex = getExercise(r.exerciseId);
        const value = r.exerciseId in typed ? typed[r.exerciseId] : r.noted ? r.noted.kg : null;
        const base = typeof value === "number" ? value : r.ref && r.ref.by === "estime" ? r.ref.kg : r.proven;
        const tired = !!r.ref && !!r.ref.tired && !(r.exerciseId in typed);
        const loads = ex && (base > 0 || tired) ? r.pcts.slice().sort((a, b) => a - b).slice(-4).map(p => `${num(p)}\u00a0%\u00a0: ${kgText(E.percentKg(tired && r.ref ? r.ref.kg : base, p, ex))}`).join(" · ") : "";
        return html`<div key=${r.exerciseId} class="stack cc-max" style="--gap:6px">
          <div class="strong wrap-any">${r.name}</div>
          <${NumField} label=${`Max sur ${r.name}`} unit=${hand ? "kg par haltère" : "kg"} value=${value} min=${1} max=${1000} step=${ex && ex.incrementKg ? Math.max(1, ex.incrementKg) : 2.5} decimals=${2}
            allowEmpty=${true} placeholder=${r.ref ? num(near(r.ref.kg), 1) : "—"} from=${r.ref ? near(r.ref.kg) : 40}
            onChange=${(/** @type {number|null} */ v) => setTyped(t => ({ ...t, [r.exerciseId]: v }))} />
          <p class="xs muted">${maxState(r, E.tzOf(c))}</p>
          ${loads && html`<p class="xs sub tnum">${loads}</p>`}
        </div>`;
      })}
    </div>
  <//>`;
}

/**
 * Ligne de la fiche, sous le programme : ses max d'un coup d'œil, la feuille au toucher. Rien si aucun exercice de son
 * programme n'est en « % du max ».
 * @param {{ w: World, client: Client, now: number }} props
 */
export function MaxRow({ w, client, now }) {
  const [open, setOpen] = useState(false);
  const rows = useMemo(() => E.percentMaxes(w, client.id, now), [w, client.id]);
  if (!rows.length) return null;
  const unknown = rows.filter(r => !r.ref).length;
  return html`<div class="card cc-max-card">
    <button type="button" class="row" onClick=${() => { haptic("tap"); setOpen(true); }}>
      <span class="tile" aria-hidden="true"><${Icon} name="trending-up" /></span>
      <span class="grow stack" style="--gap:2px"><span class="title">Max ${deNom(client.firstName || "ton élève")}</span>
        <span class="subline">${maxSummary(rows)}</span>
        ${unknown > 0 && html`<span class="xs muted">Tu les connais ? Note-les : sinon, sa première séance servira à les estimer.</span>`}</span>
      <${Icon} name="chevron-right" class="chev" />
    </button>
    ${open && html`<${MaxSheet} onClose=${() => setOpen(false)} clientId=${client.id} />`}
  </div>`;
}
