// @ts-check
/* « Mensurations », dans Progrès, à tous les niveaux : facultatif, et l'app dit qui les voit. Rien de noté : une invitation, sauf quand
   mesurer son corps n'est pas ce qu'il faut proposer (grossesse, alimentation, mineur, poids déjà bas) ; ce qui est déjà noté reste là. */
import { html, useMemo, useState } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import * as E from "../../engine/index.js";
import { Button, Card } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { MeasureHistory, MeasureRows, MeasuresSheet, takenText } from "../shared/measures-sheet.js";
import { coachUnreached } from "./coach-reach.js";
import { pastWord } from "./past-words.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */

/** Ces raisons-là : l'app n'invite pas à se mesurer. */
const NOT_NOW = ["grossesse", "alimentaire", "mineur", "imc"];
/** Se mesurer se propose-t-il ici ? @param {Client} me @param {Record<string, import("../../lib/types.js").Day>} days @param {string} today */
export const measuresOffered = (me, days, today) => { const care = E.careOf(me, days, today); return !care || !NOT_NOW.includes(care.kind); };

/** Qui voit les mensurations : dit là où elles se notent. @param {World} w @param {Client} me @param {string|null} coach */
export const measuresSeen = (w, me, coach) => (!coach ? "" : !(me.consent && me.consent.corps === true) ? `Rien que pour toi : ${coach} ne voit pas tes mensurations.`
  : coachUnreached(w) ? "Restent sur ce téléphone (démo)." : `Visibles par ${coach}.`);

/** @param {{ base: string, me: Client, w: World, now: number }} props */
export function MyMeasures({ base, me, w, now }) {
  const toast = useToast(), nav = useNav();
  const [form, setForm] = useState(/** @type {{ date?: string }|null} */ (nav.params.mesures ? {} : null)); // la dictée y mène (« j'ai pris mes mensurations »)
  const [open, setOpen] = useState(/** @type {string|null} */ (null));
  const days = E.daysOf(w, me.id) || {}, today = E.todayOf(me, now), lines = useMemo(() => E.measureLines(days), [days]);
  const coach = w.coach ? w.coach.firstName : null, seen = measuresSeen(w, me, coach), back = E.backDays(w, me.id, now), line = lines.find(l => l.id === open);
  if (!lines.length && !measuresOffered(me, days, today)) return null;
  const add = () => { haptic("tap"); setForm({}); };
  const close = () => { setForm(null); if (nav.params.mesures) nav.go(`${base}/progres`, { replace: true }); };
  /** @param {string} date @param {import("../shared/measures-sheet.js").Taken} taken */
  const save = (date, taken) => {
    const at = Date.now(), token = store.update("Mensurations", x => E.logMeasures(x, { clientId: me.id, date, values: taken.values }, at));
    close();
    if (!token) { toast("Mensurations non enregistrées.", { tone: "danger" }); return; }
    haptic("success");
    toast(takenText(taken, date === today ? "" : pastWord(date, today)), { tone: "ok", icon: "ruler", undo: () => store.revert(token) });
  };
  return html`<section class="section" aria-labelledby="sa-ms-h">
    <div class="section-head"><h2 class="h3" id="sa-ms-h">Mensurations</h2>
      ${lines.length > 0 && html`<button type="button" class="sa-link" onClick=${add}><${Icon} name="plus" size=${16} />Noter</button>`}</div>
    ${lines.length ? html`<${MeasureRows} lines=${lines} today=${today} onOpen=${setOpen} />${seen && html`<p class="xs muted ms-seen">${seen}</p>`}`
      : html`<${Card}><div class="stack" style="--gap:12px">
          <p class="small sub">La balance ne dit pas tout. Un mètre de couture, une fois par mois, montre le reste.</p>
          <div class="ca-row-acts"><${Button} kind="secondary" icon="ruler" onClick=${add}>Noter mes mensurations<//></div>
          ${seen && html`<p class="xs muted">${seen}</p>`}
        </div><//>`}
    ${line && !form && html`<${MeasureHistory} line=${line} today=${today} back=${back} byName=${coach || ""} onFix=${(/** @type {string} */ date) => { setOpen(null); setForm({ date }); }} onClose=${() => setOpen(null)} />`}
    ${form && html`<${MeasuresSheet} title="Mes mensurations" lead="Un mètre de couture à même la peau, sans serrer. Note seulement les tours que tu veux : une fois par mois suffit. Pas de mètre ? Une ficelle, puis une règle."
      seen=${seen} days=${days} today=${today} back=${back} date=${form.date} byName=${coach || ""} onSave=${save} onClose=${close} />`}
  </section>`;
}
