// @ts-check
/* Signe grave dicté (« Dis-moi ce que tu as fait ») ou écrit à l'assistant : le message n'est ni pour le coach, ni une saisie de
   l'élève ; il peut parler de quelqu'un d'autre (« mon père a fait un malaise ») ou poser une question. L'écran d'arrêt s'affiche
   d'abord, puis demande. « Oui » suit le même chemin que la forme du jour, « J'ai mal » ou le fil : alerte rangée, séances
   douces jusqu'à l'avis d'un médecin, coach prévenu. Avant, l'app disait « avant toute nouvelle séance, vois un médecin », puis
   proposait la séance normale (RE-05). */
import { store } from "../../lib/store.js";
import { cleanText } from "../../lib/format.js";
import { signOf } from "../../ai/health-read.js";
import * as E from "../../engine/index.js";
import { coachLater } from "./coach-reach.js";

const NB = "\u00a0";
/** Solo : ce que change un malaise noté, à dire une fois. */
export const SOLO_ALERT = `Noté${NB}: repos aujourd'hui, puis des séances douces jusqu'à l'avis d'un médecin.`;

/** Ce à quoi une alerte se rattache : la séance (note de fin), le message déjà dans le fil. @typedef {{ logId?: string, msgId?: string, quoted?: boolean }} AlertLink */
/**
 * Ranger l'alerte d'un texte de l'élève (K1), avec ses mots. Le même texte, déjà signalé aujourd'hui : une seule alerte.
 * @param {{ me: import("../../lib/types.js").Client, kind: string, text: string, link?: AlertLink, undoable?: boolean }} p
 */
export function raiseSaid({ me, kind, text, link, undoable = false }) {
  const at = Date.now(), note = cleanText(text, 500);
  return store.update("Alerte signalée", x => {
    const c = E.clientOf(x, me.id);
    const again = !!c && E.alertsOf(E.daysOf(x, me.id)[E.todayOf(c, at)]).some(a => !(/** @type {any} */ (a).withdrawnAt) && a.kind === signOf(kind, note) && a.note === note);
    return again ? x : E.reportAlert(x, { ...link, clientId: me.id, kind, note, source: "texte" }, at);
  }, { undoable });
}

/**
 * L'option « C'est de toi que tu parles ? » de l'écran d'arrêt. Rien (« J'ai compris », comme avant) pour des idées noires là où le
 * coach ne peut pas être prévenu : il n'y a rien à changer, et les numéros sont à l'écran.
 * @param {{ me: import("../../lib/types.js").Client, kind: string, text: string, coach: string|null, reach: boolean, after?: () => void, link?: AlertLink }} p
 *   coach : son prénom (null en solo) ; reach : ce qui est noté ici lui arrive ; after : une fois l'alerte rangée ; link : voir `AlertLink`
 * @returns {import("../../ui/screen.js").StopOpts|undefined}
 */
export function askWho({ me, kind, text, coach, reach, after, link }) {
  const told = !!coach && reach, dark = kind === "idees_noires", when = told && store.has() && coachLater(store.get()) ? " dès que tu as du réseau" : "";
  if (dark && !told) return undefined;
  const onYes = () => { raiseSaid({ me, kind, text, link }); if (after) after(); };
  if (dark) return { me: { question: `Tu veux ${E.queNom(coach)} le sache${NB}?`, yes: `Oui, préviens ${coach}`, no: "Pas maintenant", note: `${coach} reçoit une alerte${when}, avec tes mots.`, onYes } };
  return { me: {
    question: `C'est de toi que tu parles${NB}?`, yes: told ? `Oui, préviens ${coach}` : "Oui, c'est moi", no: "Non",
    note: `Si c'est oui${NB}: repos aujourd'hui, puis des séances douces jusqu'à l'avis d'un médecin${told ? `, et ${coach} reçoit une alerte${when}` : ""}.`, onYes,
  } };
}
