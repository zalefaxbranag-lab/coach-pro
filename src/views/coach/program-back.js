// @ts-check
/* Fiche élève › Programme : revenir au programme d'avant (VC-07), après une assignation par erreur ou un essai arrêté.
   Ce qui se propose, et où il reprend : engine/program-back.js. */
import { html, useMemo } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { backToProgram, programsBefore, todayOf } from "../../engine/index.js";
import { Button } from "../../ui/components.js";
import { useConfirm, useToast } from "../../ui/screen.js";
import { awayTail, willRead } from "./away.js";
import { dayLabel, dot, nameOf, quote } from "./programs-bits.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../engine/program-back.js").ProgramBefore} ProgramBefore */

/** « Revenir à « Full body débutant » (semaine 6) » ; terminé : « (terminé) » ; sans durée : rien de plus. @param {ProgramBefore} x */
export function backLabel(x) {
  const where = x.over ? "terminé" : x.week ? `semaine\u00a0${x.week}` : "";
  return `Revenir à ${quote(x.name)}${where ? ` (${where})` : ""}`;
}

/**
 * Ce que le retour fait, dit avant de le faire : où le programme reprend, ce que devient celui d'aujourd'hui, le cycle suivant,
 * et si l'élève le lira. @param {World} w @param {Client} client @param {ProgramBefore} x
 */
export function backSaid(w, client, x) {
  const first = nameOf(client), r = x.replaces, nx = x.next;
  return [
    x.over ? `Ses ${x.weeks} semaines étaient faites : il revient tel quel, avec ses réglages.`
      : `Il reprend ${x.week ? `à la semaine ${x.week} sur ${x.weeks}` : "là où il en était"}, avec ses réglages.`,
    r && (r.kept ? `${quote(r.name)} s'arrête là, son historique reste intact.` : `${quote(r.name)} s'en va : aucune séance n'a été commencée avec.`),
    nx && dot(`Ensuite : ${quote(nx.name)}, ${nx.startsOn ? `dès le ${dayLabel(nx.startsOn)}` : "après la reprise du suivi"}`),
    willRead(w, client, `${first} le lira dans votre fil.`, first),
  ].filter(Boolean).join(" ");
}

/** @param {{ w: World, client: Client, now: number }} props */
export function ProgramBack({ w, client, now }) {
  const toast = useToast(), confirm = useConfirm();
  const list = useMemo(() => programsBefore(w, client.id, now), [w, client.id, todayOf(client, now)]);
  /** @param {ProgramBefore} x */
  const back = async x => {
    if (!await confirm({ title: `Revenir à ${quote(x.name)}\u00a0?`, text: backSaid(store.get(), client, x), confirmLabel: "Y revenir", cancelLabel: "Garder l'actuel" })) return;
    const at = Date.now();
    const token = store.update(`Retour au programme : ${x.name}`, v => backToProgram(v, { clientId: client.id, programId: x.programId }, at));
    if (!token) { toast("Rien n'a changé : réessaie dans un instant.", { tone: "info" }); return; }
    haptic("success");
    toast([`${quote(x.name)} est de retour pour ${nameOf(client)}${x.over || !x.week ? "" : `, semaine ${x.week} sur ${x.weeks}`}.`, awayTail(token, [client.id])].filter(Boolean).join(" "),
      { tone: "ok", undo: () => store.revert(token) });
  };
  return html`${list.map(x => html`<${Button} key=${x.programId} kind="ghost" icon="undo-2" class="ca-back" onClick=${() => { back(x); }}>${backLabel(x)}<//>`)}`;
}
