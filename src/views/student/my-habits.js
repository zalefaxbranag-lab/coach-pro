// @ts-check
/* « Mes habitudes » : l'élève sans coach choisit ce qu'elle coche chaque jour ; l'élève arrivé par un lien aussi, puisque rien de ce
   que règle son coach n'arrive sur ce téléphone. Avec un coach qui voit tout ici, c'est lui qui choisit. */
import { html } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { joinFr, plural } from "../../lib/format.js";
import * as E from "../../engine/index.js";
import { useToast } from "../../ui/screen.js";
import { HabitsSheet } from "../shared/habits-edit.js";
import { coachUnreached } from "./coach-reach.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */

/** Ses habitudes se choisissent-elles ici ? @param {World|null|undefined} w */
export const canPickHabits = w => !!w && (!w.coach || coachUnreached(w));

/** Sous « Mes habitudes », dans Moi. @param {Client} me */
export const habitsSummary = me => {
  const list = E.habitsOf(me);
  return !list.length ? "Boire, marcher, dormir : à cocher chaque jour." : list.length > 2 ? `${plural(list.length, "habitude")} à cocher chaque jour` : joinFr(list);
};

/** La feuille, montée quand elle s'ouvre. @param {{ me: Client, onClose: () => void }} props */
export function MyHabits({ me, onClose }) {
  const toast = useToast();
  /** @param {string[]} list */
  const save = list => {
    const at = Date.now(), token = store.update("Mes habitudes", x => E.updateClient(x, { clientId: me.id, patch: { habits: list } }, at));
    onClose();
    if (!token) return;
    haptic("success");
    toast(list.length ? `${plural(list.length, "habitude")} à cocher chaque jour, sur l'accueil.` : "Plus d'habitude à cocher.", { tone: "ok", undo: () => store.revert(token) });
  };
  return html`<${HabitsSheet} title="Mes habitudes" lead="Coche-les d'un toucher, chaque jour, sur l'accueil. Deux ou trois suffisent pour commencer." me=${me} value=${E.habitsOf(me)} onSave=${save} onClose=${onClose} />`;
}
