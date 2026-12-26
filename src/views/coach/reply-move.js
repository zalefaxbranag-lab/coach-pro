// @ts-check
/* « Je décale ma séance à dimanche, ok ? » (V5C-11) : sous la question, le geste qui déplace vraiment la séance, et un modèle qui
   suit l'agenda. « C'est fait » ne s'écrit qu'une fois la séance déplacée ; sinon, la réponse dit à l'élève comment faire, ou que
   le coach regarde. Pareil pour un échange demandé dans sa journée type : « D'accord » le change pour de bon.
   Partout où l'on répond à une question : la file (feuille ou colonne), le fil de la fiche, un bilan. */
import { html, useMemo, useState } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { dayName, weekday, fmtDM } from "../../lib/dates.js";
import { cap } from "../../lib/format.js";
import { moveAsk, draftFor, moveSession, unmoveSession, moveBack, laSeance, aJour, endDot, clientOf, shownName, swapAsked } from "../../engine/index.js";
import { Button } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { MoveSheet } from "../shared/move-sheet.js";
import { useHold } from "./queue-data.js";
import { useKnow } from "./know.js";
import { SwapAsk } from "./swap-ask.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Card} Card */

/** « dimanche 27 déc. » @param {string} k */
const jour = k => `${dayName(weekday(k))} ${fmtDM(k)}`;
/** « aujourd'hui », « vendredi 25 déc. » @param {string} k @param {string} today */
const quand = (k, today) => (k === today ? "aujourd'hui" : jour(k));

/**
 * Le modèle d'une question et, si l'élève demande à changer un jour, le geste qui le fait. `draft` et `key` vont à `useReply`
 * (`follow`, `ctxKey`) : tant que le coach n'a rien tapé, son texte suit l'agenda, et la réponse à une question générale dès qu'elle est
 * chargée (`useKnow`). `body` se place sous la question, `sheet`
 * à côté de la feuille (jamais dedans). Autre carte qu'une question : le modèle donné reste. `onAnswered` : l'échange est accepté, la
 * question est réglée.
 * @param {{ w: World, card: Card|null, now: number, draft?: string, onAnswered?: (token: World) => void }} o
 * @returns {{ draft: string, key: string, body: any, sheet: any, bare: boolean }} `bare` : `body` a déjà son fond
 */
export function useAskedDay({ w, card, now, draft: given, onAnswered }) {
  const toast = useToast();
  const [from, setFrom] = useState("");
  const q = card && card.type === "question" ? card : null;
  const minute = Math.floor(now / 60000);
  const ask = useMemo(() => (q ? moveAsk(w, q, now) : null), [w, q && q.id, minute]);
  const know = useKnow(!!q);
  const swap = useMemo(() => (q ? swapAsked(w, q) : null), [w, q && q.id]);
  const key = [swap ? `echange ${swap.state}` : "", ask ? [ask.state, ask.from, ask.to, ask.today].join(" ") : know ? "sait" : ""].filter(Boolean).join(" / ");
  const draft = useMemo(() => (q ? draftFor(w, q, now, know || undefined) : given || ""), [q && q.id, key, given, !!know]);
  // Double toucher : « Déplacer » laisse sa place à « Remettre », sous le même doigt.
  const hold = useHold(key, { atMount: false });
  const out = { draft, key, body: /** @type {any} */ (null), sheet: /** @type {any} */ (null), bare: false };
  if (!q) return out;
  const id = q.clientId, client = clientOf(w, id), first = shownName(w, client);
  if (swap && swap.state === "open" && client) out.body = html`<${SwapAsk} client=${client} id=${swap.id} first=${first} quiet onYes=${onAnswered} />`;
  if (!ask || !ask.from) return { ...out, bare: !!out.body };
  const what = laSeance(ask.name), given0 = out.body;

  /** @param {string} label @param {(x: World, t: number) => World} fn @param {string} said */
  const change = (label, fn, said) => {
    const t = Date.now(), token = store.update(label, x => fn(x, t));
    if (!token) { toast("Cette séance ne peut plus changer de jour.", { tone: "danger" }); return; }
    haptic("success");
    toast(endDot(`${ask.name} : ${said}`), { tone: "ok", undo: () => store.revert(token) });
  };
  const src = ask.from, to = ask.to || "";
  const back = ask.state === "done" ? moveBack(w, id, to, now, "coach") : null;
  if (ask.state === "done") {
    out.body = html`<div class=${`ca-moveask done${hold.held ? " held" : ""}`} onClickCapture=${hold.swallow}>
      <p class="small"><${Icon} name="circle-check" /><span class="wrap-any">${endDot(`${cap(what)} est au ${jour(to)}${ask.by === "coach" ? "" : `, déplacée par ${first}`}`)}</span></p>
      ${back && html`<button type="button" class="ca-link" onClick=${() => { const b = back; change("Séance remise à son jour", (x, t) => unmoveSession(x, { clientId: id, date: b.from, by: "coach" }, t), `remise ${aJour(b.to, ask.today)}`); }}>Remettre ${aJour(back.to, ask.today)}</button>`}
    </div>`;
  } else if (ask.state === "can" || ((ask.state === "taken" || ask.state === "ask") && ask.days.length > 0)) {
    const other = () => { haptic("tap"); setFrom(src); };
    out.body = html`<div class=${`ca-moveask${hold.held ? " held" : ""}`} onClickCapture=${hold.swallow}>
      <p class="small sub"><span class="wrap-any">${endDot(`${cap(what)} est encore prévue ${quand(src, ask.today)}`)}</span></p>
      ${ask.state === "can"
        ? html`<div class="ca-moveask-row">
            <${Button} kind="secondary" onClick=${() => change("Séance déplacée", (x, t) => moveSession(x, { clientId: id, from: src, to, by: "coach" }, t), `déplacée ${aJour(to, ask.today)}`)}>Déplacer à ${jour(to)}<//>
            <button type="button" class="ca-link" onClick=${other}>Autre jour</button>
          </div>`
        : html`<${Button} kind="secondary" block icon="calendar-clock" onClick=${other}>Déplacer à un autre jour<//>`}
    </div>`;
  }
  if (given0 && out.body !== given0) out.body = html`<div class="stack" style="--gap:10px">${given0}${out.body}</div>`;
  if (from) out.sheet = html`<${MoveSheet} w=${w} clientId=${id} from=${from} now=${now} by="coach" onClose=${() => setFrom("")} />`;
  return out;
}
