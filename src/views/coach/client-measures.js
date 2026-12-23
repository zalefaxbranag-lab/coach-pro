// @ts-check
/* Fiche élève : « Mensurations », sous le poids. Ce que l'élève partage, et de quoi noter en séance ce que le coach mesure lui-même,
   pesée comprise. Rien de partagé : c'est dit sous « Poids », et la section n'existe pas (le coach ne note rien non plus). */
import { html, useMemo, useState } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { cap } from "../../lib/format.js";
import { dayName, diffDays, weekday } from "../../lib/dates.js";
import { deNom, tonMot } from "../../lib/elision.js";
import * as E from "../../engine/index.js";
import { Button } from "../../ui/components.js";
import { useToast } from "../../ui/screen.js";
import { MeasureHistory, MeasureRows, MeasuresSheet, takenText } from "../shared/measures-sheet.js";
import { willRead } from "./away.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */

/** @param {{ w: World, client: Client, now: number }} props */
export function MeasuresSection({ w, client, now }) {
  const toast = useToast();
  const [form, setForm] = useState(/** @type {{ date?: string }|null} */ (null));
  const [open, setOpen] = useState(/** @type {string|null} */ (null));
  const days = useMemo(() => E.coachDaysOf(w, client.id), [w.days, client.consent]), today = E.todayOf(client, now), lines = useMemo(() => E.measureLines(days), [days]);
  const first = client.provisionalName ? tonMot(w) : client.firstName || tonMot(w), away = E.studentAway(w, client), shared = E.coachSees(client, "corps");
  const back = E.backDays(w, client.id, now), line = lines.find(l => l.id === open);
  if (!shared) return null;
  const add = () => { haptic("tap"); setForm({}); };
  /** @param {string} date @param {import("../shared/measures-sheet.js").Taken} taken */
  const save = (date, taken) => {
    const at = Date.now(), n = diffDays(date, today);
    const token = store.update(`Mesures ${deNom(first)}`, x => E.logMeasures(x, { clientId: client.id, date, values: taken.values, ...(taken.kg !== undefined ? { kg: taken.kg } : {}), by: "coach" }, at));
    setForm(null);
    if (!token) { toast("Mesures non enregistrées.", { tone: "danger" }); return; }
    haptic("success");
    const noted = [...Object.values(taken.values), taken.kg].filter(v => typeof v === "number").length;
    const said = noted ? ` ${willRead(w, client, `${cap(first)} ${noted > 1 ? "les" : "le"} retrouve dans Progrès.`, first)}` : ""; // une mesure retirée ne se retrouve pas
    toast(`${takenText(taken, n === 0 ? "" : n === 1 ? "hier" : `${dayName(weekday(date))}${n >= 7 ? " dernier" : ""}`)}${said}`, { tone: "ok", icon: "ruler", undo: () => store.revert(token) });
  };
  return html`<section class="stack" style="--gap:10px" aria-label="Mensurations">
    <div class="between"><h3 class="ca-h4">Mensurations</h3>
      <${Button} kind="secondary" size="s" icon="ruler" onClick=${add}>Noter ses mesures<//></div>
    ${lines.length ? html`<${MeasureRows} lines=${lines} today=${today} onOpen=${setOpen} />`
      : html`<p class="small muted">${away ? "Celles notées sur son téléphone n'arrivent pas ici, en démo. Note celles que tu prends en séance." : `Aucune pour l'instant : ${first} les note dans Progrès, ou toi en séance.`}</p>`}
    ${line && !form && html`<${MeasureHistory} line=${line} today=${today} back=${back.filter(d => ((days[d] || {}).measures || {})[line.id]?.by === "coach")} byName="toi" onFix=${(/** @type {string} */ date) => { setOpen(null); setForm({ date }); }} onClose=${() => setOpen(null)} />`}
    ${form && html`<${MeasuresSheet} title=${`Mesures ${deNom(first)}`} lead="Mètre à même la peau, sans serrer, toujours au même endroit. Ce que tu laisses vide ne change rien."
      seen=${willRead(w, client, `${cap(first)} les verra dans Progrès, notées par toi.`, first)} days=${days} today=${today} back=${back} date=${form.date} coach first=${first} byName="toi" onSave=${save} onClose=${() => setForm(null)} />`}
  </section>`;
}
