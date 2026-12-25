// @ts-check
/* Bouton d'urgence touché par erreur (NE-02). Le bouton rouge de « J'ai mal » ouvre l'écran d'urgence en un geste ;
   en bas de cet écran, « J'ai appuyé par erreur » puis « Pas de malaise, pas de douleur dans la poitrine, pas de
   souffle anormal ? » → « Aucun de ces signes » : l'alerte est retirée par le même retrait que l'alerte écrite (E18,
   `E.withdrawAlert`, avec `mistake`), jamais effacée (elle reste datée, marquée retirée, et le fil le dit) ; la
   journée n'est plus bloquée, la séance arrêtée par l'alerte reprend, et « J'ai mal » se rouvre, avec une phrase
   vraie sur ce que le coach a reçu (rien, sur le téléphone d'un élève invité). */
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import * as E from "../../engine/index.js";
import { coachLater, stillHere } from "./coach-reach.js";

/** @typedef {import("../../lib/types.js").Client} Client */

const NB = "\u00a0";

/** Ce qui se passe après « Aucun de ces signes », dit sous la question. */
export const MISTAKE_NOTE = `L'alerte sera retirée, et ta séance reprendra sur «${NB}J'ai mal${NB}».`;
/** La même chose quand aucune séance ne reprend (séance trop ancienne, ou déjà terminée autrement). */
export const MISTAKE_NOTE_DAY = `L'alerte sera retirée${NB}: ta journée n'est plus bloquée.`;

/**
 * La phrase du retrait, vraie sur ce téléphone : le coach a reçu l'alerte (démo partagée : le fil lui dit que c'était
 * une erreur), ou rien n'est parti d'ici (élève invité), ou pas de coach (solo).
 * @param {string|null} coach prénom du coach, ou null @param {boolean} reach le coach a-t-il reçu l'alerte
 * @param {boolean} [later] plus de réseau depuis : la correction partira plus tard
 */
export function mistakeSaid(coach, reach, later = false) {
  const head = `Alerte retirée${NB}: ni malaise, ni douleur dans la poitrine, ni souffle anormal.`;
  if (!coach) return head;
  return reach
    ? `${head} ${coach} a reçu l'alerte${NB}: tes messages lui ${later ? "diront que c'était une erreur, dès que tu as du réseau" : "disent maintenant que c'était une erreur"}.`
    : `${head} Rien n'est parti de ce téléphone${NB}: si tu as déjà prévenu ${coach}, dis-lui que c'était une erreur.`;
}

/** « J'ai mal » à rouvrir une fois, sur la séance qui reprend : `{ logId, said }`. */
let again = /** @type {{ logId: string, said: string }|null} */ (null);

/**
 * La séance `logId` vient de reprendre après « J'ai appuyé par erreur » ? Renvoie la phrase du retrait (une seule
 * fois) pour rouvrir « J'ai mal » avec elle ; sinon "".
 * @param {string|undefined|null} logId
 */
export function takePainReopen(logId) {
  if (!again || !logId || again.logId !== logId) return "";
  const said = again.said;
  again = null;
  return said;
}

/**
 * Le geste « Aucun de ces signes » de l'écran d'urgence ouvert par le bouton rouge : retire l'alerte `id` (même
 * jour, bouton seulement : `E.pressedByMistake`), puis prépare la reprise sur « J'ai mal ». Renvoie faux si rien n'a été
 * retiré (l'écran d'urgence reste).
 * `inSession` : appelé depuis la séance (la feuille « J'ai mal » qui se rouvre dit le retrait) ; sinon (Aujourd'hui,
 * séance arrêtée), le retrait est dit tout de suite, et « J'ai mal » se rouvrira en reprenant la séance.
 * @param {{ me: Client, id: string, logId?: string, coach: string|null, reach: boolean, toast: (text: string, opts?: any) => any,
 *   inSession?: boolean }} p
 * @returns {() => boolean}
 */
export function undoPress({ me, id, logId, coach, reach, toast, inSession = true }) {
  return () => {
    const t = Date.now();
    /** @param {import("../../lib/types.js").World} x */
    const run = x => E.withdrawAlert(x, { clientId: me.id, id, mistake: true }, t);
    // La séance que l'alerte a arrêtée : celle qu'on donne, sinon celle que l'alerte porte (forme du jour en pleine séance).
    const cur = store.get(), al = E.alertsOf(E.daysOf(cur, me.id)[E.todayOf(me, t)]).find(a => a.id === id);
    if (!logId) logId = al && al.logId ? al.logId : undefined;
    // La séance reprend-elle ? Su avant d'enregistrer, pour que « J'ai mal » se rouvre dès le premier rendu. Sans réseau depuis
    // l'alerte, rien n'est parti (EL1-03).
    const said = mistakeSaid(coach, reach && !(al && stillHere(cur, al.at)), coachLater(cur));
    const plan = E.todayFor(run(store.get()), me.id, t);
    const resumed = !!logId && !!plan && !!plan.inProgress && plan.logId === logId;
    again = resumed && logId ? { logId, said } : null;
    const next = store.update("Alerte retirée", run, { undoable: false });
    if (!next) { again = null; return false; }
    haptic("ok");
    if (!resumed || !inSession) toast(resumed ? `${said} Ta séance reprend là où elle s'était arrêtée.` : said, { icon: "undo-2", duration: 9000 });
    return true;
  };
}

/**
 * L'écran d'urgence rouvert le jour même (« Revoir les numéros d'urgence », sur Aujourd'hui ou la séance arrêtée)
 * après le bouton rouge : « J'ai appuyé par erreur » y reste, pour qui a touché « J'ai compris » trop vite. Rien
 * pour une autre alerte (texte, « Poitrine » choisie, idées noires : `E.pressedByMistake`).
 * `inSession` : depuis l'écran de la séance arrêtée (la séance qui reprend rouvre « J'ai mal », qui dit le retrait).
 * @param {{ me: Client, alert: import("../../lib/types.js").Alert|null|undefined, coach: string|null, reach: boolean,
 *   toast: (text: string, opts?: any) => any, inSession?: boolean }} p
 * @returns {import("../../ui/screen.js").StopOpts|undefined}
 */
export function mistakeAgain({ me, alert, coach, reach, toast, inSession = false }) {
  if (!alert || !E.pressedByMistake(alert)) return undefined;
  const t = Date.now();
  const after = E.todayFor(E.withdrawAlert(store.get(), { clientId: me.id, id: alert.id, mistake: true }, t), me.id, t);
  const resumes = !!alert.logId && !!after && !!after.inProgress && after.logId === alert.logId;
  return {
    onMistake: undoPress({ me, id: alert.id, logId: alert.logId, coach, reach, toast, inSession }),
    note: resumes ? MISTAKE_NOTE : MISTAKE_NOTE_DAY,
  };
}
