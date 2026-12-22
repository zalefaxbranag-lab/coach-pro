// @ts-check
/* Après une douleur forte (8/10 ou plus, ou une blessure décrite), ELV-08 : « As-tu pu faire examiner ton genou ? », avant la première
   séance qui serait normale. Une fois que « Ton genou aujourd'hui ? » a sa réponse, jamais les deux ensemble ; une zone à la
   fois. Sans réponse, rien n'est bloqué : la zone reste ménagée et la séance prudente (engine/exam.js). « Pas encore » : la
   question laisse la place à une ligne, avec le geste pour le jour où c'est fait. */
import { html, useState } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { cap } from "../../lib/format.js";
import * as E from "../../engine/index.js";
import { isCareZone } from "../../domain/zones.js";
import { Button, Card, Notice } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { dayRef } from "./today-follow.js";
import { useGuardTwice } from "./session-ui.js";

/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../engine/session.js").TodayPlan} TodayPlan */
/** @typedef {import("../../engine/exam.js").Exam} Exam */

/** « mon genou », « ma cheville », « mes abdos ». @param {string} zone */
const mine = zone => E.zoneTon(zone).replace(/^t/, "m");
/** La question qui attend, s'il y en a une ; déjà « Pas encore » : elle ne se repose pas (`ExamNotice`). @param {TodayPlan} plan @returns {Exam|null} */
export const examAsked = plan => (plan.exam || []).find(e => !e.said) || null;

/**
 * Les réponses. Chacune dit ce qu'elle change : « Oui » seul ne dirait pas si l'effort est permis.
 * @param {Exam} exam @returns {{ id: 'oui'|'zone'|'non', icon: string, label: string }[]}
 */
export const examChoices = exam => [
  { id: "oui", icon: "circle-check", label: "Oui, et je peux reprendre" },
  ...(isCareZone(exam.zone) ? [/** @type {const} */ ({ id: "zone", icon: "hand", label: `Oui, mais je ménage encore ${mine(exam.zone)}` })] : []),
  { id: "non", icon: "clock", label: "Pas encore" },
];

/** Ce que la réponse change, en une phrase. @param {Exam} exam @param {string} answer @param {TodayPlan|null} after */
export function examSaid(exam, answer, after) {
  const ton = E.zoneTon(exam.zone);
  if (answer === "oui") return after && after.kind === "seance" && after.mode === "normale" ? `C'est noté. Séance normale, sans charge en plus sur ${ton} cette fois.` : "C'est noté.";
  if (answer === "zone") return `C'est noté : ${ton} rejoint tes zones à ménager. Tu peux changer ça dans Moi.`;
  return answer === "erreur" ? "C'est noté : on n'en tient plus compte." : `C'est noté. D'ici là, ta séance ménage ${ton}.`;
}

/** Enregistre la réponse, avec « Annuler ». @param {{ me: Client, exam: Exam, answer: string, toast: ReturnType<typeof useToast> }} p */
function answerExam({ me, exam, answer, toast }) {
  const at = Date.now();
  haptic("tick");
  const token = store.update("As-tu pu te faire examiner ?", x => E.answerExam(x, { clientId: me.id, zone: exam.zone, answer }, at));
  if (!token) { toast("Réponse non enregistrée. Réessaie.", { tone: "danger" }); return; }
  toast(examSaid(exam, answer, E.todayFor(token, me.id, at)), { icon: answer === "non" ? "shield-alert" : "circle-check", undo: () => store.revert(token) });
}

/** La question, et ses réponses en un toucher. @param {{ me: Client, exam: Exam, today: string, onDone?: () => void }} p */
export function ExamAsk({ me, exam, today, onDone }) {
  const toast = useToast();
  const ton = E.zoneTon(exam.zone), ref = exam.date === today ? "plus tôt aujourd'hui" : dayRef(exam.date, today);
  /** @param {string} answer */
  const pick = answer => { answerExam({ me, exam, answer, toast }); if (onDone) onDone(); };
  return html`<section class="sc-follow-q" aria-labelledby="sc-ask-exam">
    <div class="hstack" style="--gap:12px">
      <span class="tile warn" aria-hidden="true"><${Icon} name="shield-alert" /></span>
      <div class="grow stack" style="--gap:2px">
        <h2 class="strong sc-follow-t" id="sc-ask-exam">As-tu pu faire examiner ${ton} ?</h2>
        <div class="small sub">${cap(ref)}, douleur forte : ${exam.score}/10. Un professionnel de santé peut te dire si tu peux reprendre.</div>
      </div>
    </div>
    <div class="sc-follow-list" role="group" aria-label=${`As-tu pu faire examiner ${ton} ?`}>
      ${examChoices(exam).map(o => html`<button type="button" key=${o.id} onClick=${() => pick(o.id)}><${Icon} name=${o.icon} /><span>${o.label}</span></button>`)}
    </div>
    <button type="button" class="sa-link sc-follow-more" onClick=${() => pick("erreur")}>Cette note était une erreur</button>
  </section>`;
}

/**
 * « Pas encore » est dit : ce qui attend, et le geste pour le jour où c'est fait. Rien si la question est encore à l'écran.
 * @param {{ me: Client, plan: TodayPlan }} p
 */
export function ExamNotice({ me, plan }) {
  const [open, setOpen] = useState(false);
  const exam = examAsked(plan) ? null : (plan.exam || [])[0];
  useGuardTwice(!!exam); // les réponses s'ouvrent sous le doigt : un double toucher n'en choisit aucune
  if (!exam) return null;
  if (open) return html`<${Card} class="sc-follow sc-ask"><${ExamAsk} me=${me} exam=${exam} today=${plan.date} onDone=${() => setOpen(false)} /><//>`;
  return html`<${Notice} tone="info" icon="shield-alert" title="Avis d'un professionnel de santé attendu"
      action=${html`<${Button} kind="soft" size="s" onClick=${() => { haptic("tick"); setOpen(true); }}>J'ai pu me faire examiner<//>`}>
    ${`D'ici là, tes séances ménagent ${E.zonesTon(plan.exam || [])}.`}<//>`;
}
