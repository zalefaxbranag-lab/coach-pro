// @ts-check
/* « Commencer » : le même chemin partout (carte d'Aujourd'hui, liste des exercices, forme du jour), sans page de plus.
   1. Une douleur forte ou un signe grave d'un jour d'avant attend des nouvelles (VE-01) : sa question d'abord.
   2. Une fois par jour, trois questions qu'on peut passer (sommeil, énergie, douleur) ; ce qu'elles changent se lit dessous.
   3. Une deuxième séance dans la journée : une question douce.
   Puis la séance s'ouvre sur son premier exercice. La vue qui a le bouton héberge les feuilles (`useStart`). */
import { html, useEffect, useMemo, useState } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import * as E from "../../engine/index.js";
import { isHeadZone } from "../../domain/zones.js";
import { Button } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { useConfirm, useToast } from "../../ui/screen.js";
import { StrongAsk, askPending } from "./today-follow.js";
import { coachReceives } from "./coach-reach.js";
import { useGuardTwice } from "./session-ui.js";
import { FormRows } from "./form-rows.js";
import { previewPath } from "./short-ask.js";
import { modeBadge } from "./session.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../engine/session.js").TodayPlan} TodayPlan */
/** `id` : une séance choisie (sinon celle du jour) ; `short` : la version courte ; `mode` : « Faire la séance normale quand même ».
 * @typedef {{ id?: string, short?: boolean, mode?: 'normale' }} StartOpts */

/** La séance telle qu'elle se fera. @param {World} w @param {Client} me @param {number} now @param {StartOpts} o @returns {TodayPlan|null} */
export const planFor = (w, me, now, { id, short, mode }) =>
  (short ? E.shortVersion(w, me.id, now, { sessionId: id, mode }) : E.todayFor(w, me.id, now, id || mode ? { sessionId: id, mode } : undefined));

/**
 * Les trois questions se posent-elles maintenant ? Une fois par jour : pas si la forme est déjà dite, ni après une première séance.
 * @param {World} w @param {Client} me @param {TodayPlan} plan
 */
export function formAsked(w, me, plan) {
  const day = (E.daysOf(w, me.id) || {})[plan.date];
  return !plan.sick && !E.formDone(plan.readiness) && !(day && Array.isArray(day.sessions) && day.sessions.length);
}

/** La suite d'une forme remplie sur l'écran complet : « &suite=1&court=1&seance=… ». @param {StartOpts} o */
const nextOf = o => `&suite=1${o.short ? "&court=1" : ""}${o.id ? `&seance=${encodeURIComponent(o.id)}` : ""}`;
/** La même, relue dans l'adresse ; null : la forme n'était pas une étape de « Commencer ». @param {Record<string, string>} q @returns {StartOpts|null} */
export const startAfter = q => (q.suite === "1" ? { ...(q.court === "1" ? { short: true } : {}), ...(q.seance ? { id: q.seance } : {}) } : null);

/** @param {{ w: World, me: Client|null, now: number, base: string }} p @returns {{ start: (o?: StartOpts) => void, sheets: any }} */
export function useStart({ w, me, now, base }) {
  const nav = useNav();
  const toast = useToast();
  const confirm = useConfirm();
  const [at, setAt] = useState(/** @type {{ step: 'ask'|'form', opts: StartOpts }|null} */ (null));
  const plan = useMemo(() => (me && at ? planFor(w, me, now, at.opts) : null), [w, me, now, at]);
  useGuardTwice(!!at);
  const asking = !!me && !!plan && askPending(w, me, plan);
  // La question a sa réponse : on relit ce qui change, puis « C'est parti ». Plus de séance possible (douleur forte) : la feuille s'en va,
  // la carte du jour dit quoi faire.
  useEffect(() => {
    if (!me || !at) return;
    if (!plan || !plan.blocks.length || (!at.opts.id && plan.kind !== "seance") || !E.canStartSession(w, me.id, now, at.opts.id).ok) setAt(null);
    else if (at.step === "ask" && !asking) setAt({ ...at, step: "form" });
  }, [w, at, asking]);

  /** @param {StartOpts} o */
  const begin = async o => {
    if (!me) return;
    const t = Date.now(), check = E.canStartSession(store.get(), me.id, t, o.id);
    if (!check.ok) { toast(check.why || "Cette séance n'est pas disponible.", { tone: "info" }); return; }
    if (check.second) {
      const why = check.why || "Deuxième séance aujourd'hui ?", q = why.indexOf("? ");
      // « Léa le verra » seulement si le coach reçoit ce qui est noté ici (EQ-15) : sinon, la question seule.
      const said = q > 0 && coachReceives(w) ? why.slice(q + 2) : undefined;
      if (!await confirm({ title: q > 0 ? why.slice(0, q + 1) : why, text: said, confirmLabel: "C'est parti", cancelLabel: "Pas maintenant" })) return;
    }
    // Séance du jour : sans son nom, le moteur la reprend telle qu'elle vient d'être annoncée (version découverte ou express comprise).
    const token = store.update("Séance commencée", x => E.startSession(x, { clientId: me.id, sessionId: o.id, mode: o.mode, short: !!o.short }, Date.now()), { undoable: false });
    if (!token) { toast("Impossible de commencer la séance. Réessaie.", { tone: "danger" }); return; }
    haptic("ok");
    setAt(null);
    const to = `${base}/seance/aujourdhui`;
    if (nav.path !== to) nav.go(to, { replace: nav.path !== base });
  };
  /** @param {StartOpts} [o] */
  const start = (o = {}) => {
    if (!me) return;
    haptic("tap");
    const p = planFor(w, me, now, o);
    if (!p || !p.blocks.length) { nav.go(previewPath(base, !!o.short, o.id)); return; }
    if (askPending(w, me, p)) setAt({ step: "ask", opts: o });
    else if (formAsked(w, me, p)) setAt({ step: "form", opts: o });
    else begin(o);
  };

  if (!me || !at || !plan) return { start, sheets: null };
  const close = () => setAt(null);
  if (at.step === "ask") {
    const spared = E.zonesTon([...(plan.ask || []), ...(plan.exam || [])].filter(p => !isHeadZone(p.zone)));
    return { start, sheets: html`<${Sheet} open=${true} onClose=${close} title="Avant de commencer"
        footer=${html`<${Button} kind="secondary" block icon="play" class="sa-wrapbtn" onClick=${() => { close(); begin(at.opts); }}>${plan.clearance || plan.talk ? "Commencer en douceur" : spared ? `Commencer en ménageant ${spared}` : plan.mode === "normale" ? "Commencer la séance" : "Commencer en douceur"}<//>`}>
      <${StrongAsk} me=${me} w=${w} plan=${plan} />
    <//>` };
  }
  // Une seule réponse suffit à changer la séance : la suite se dit tout de suite. Séance normale gardée : on ne promet plus de l'adapter.
  const said = E.formDone(plan.readiness) || !!plan.ease, kept = at.opts.mode === "normale" && plan.mode === "normale";
  // Ce que la séance devient, juste au-dessus du bouton : toujours à l'écran, même sur un petit téléphone.
  return { start, sheets: html`<${Sheet} open=${true} onClose=${close} title="Ta forme du jour"
      footer=${html`<div class="sa-form-foot"><div class="sa-form-say" role="status">${kept
          ? html`<span class="small">Tu gardes la séance normale. Quelque chose te fait mal ? Dis-le ici.</span>` : said
          ? html`${plan.mode !== "normale" && modeBadge(plan.mode, plan.modeBy)}<span class="small">${plan.modeWhy}</span>`
          : html`<span class="small">Facultatif. Ta séance s'adapte à tes réponses.</span>`}</div>
        <${Button} size="l" block icon="play" onClick=${() => begin(at.opts)}>C'est parti<//></div>`}>
    <${FormRows} base=${base} me=${me} plan=${plan} next=${nextOf(at.opts)} />
  <//>` };
}
