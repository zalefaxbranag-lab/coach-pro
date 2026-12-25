// @ts-check
/* Fiche élève › Programme : revenir au programme d'avant (VC-07), après une assignation par erreur ou un essai arrêté.
   Ce qui se propose, et où il reprend : engine/program-back.js. */
import { html, useMemo } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { backToProgram, deJour, programFor, programsBefore, todayOf, todayUnnoted, withCoachSince } from "../../engine/index.js";
import { joinFr } from "../../lib/format.js";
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
 * et si l'élève le lira. Une séance avec le coach pas encore notée (V5C-01) : elle reste à noter ; celle d'aujourd'hui, avec un programme
 * assigné aujourd'hui, s'en va avec lui : à noter d'abord. @param {World} w @param {Client} client @param {ProgramBefore} x @param {number} [now]
 */
export function backSaid(w, client, x, now = Date.now()) {
  const first = nameOf(client), r = x.replaces, nx = x.next;
  return [
    x.over ? `${x.weeks > 1 ? `Ses ${x.weeks} semaines étaient faites` : "Sa semaine était faite"} : il revient tel quel, avec ses réglages.`
      : `Il reprend ${x.week ? `à la semaine ${x.week} sur ${x.weeks}` : "là où il en était"}, avec ses réglages.`,
    r && (r.kept ? `${quote(r.name)} s'arrête là, son historique reste intact.` : x.asked ? `${quote(r.name)} s'en va.` : `${quote(r.name)} s'en va : aucune séance n'a été ${withCoachSince(client, x.leftOn) ? "notée" : "commencée"} avec.`),
    nx && dot(`Ensuite : ${quote(nx.name)}, ${nx.startsOn ? `dès le ${dayLabel(nx.startsOn)}` : "après la reprise du suivi"}`),
    willRead(w, client, `${first} le lira dans vos messages.`, first),
    x.asked ? askedSaid(x.asked, todayOf(client, now)) : "", todaySaid(w, client, x, now),
  ].filter(Boolean).join(" ");
}

/** « La séance de lundi n'est pas notée : elle t'attend toujours dans « Aujourd'hui ». » @param {string[]} days @param {string} today */
export const askedSaid = (days, today) => (days.length === 1 ? `La séance ${deJour(days[0], today)} n'est pas notée : elle t'attend toujours dans « Aujourd'hui ».`
  : `Les séances ${joinFr(days.map(d => deJour(d, today)))} ne sont pas notées : elles t'attendent toujours dans « Aujourd'hui ».`);
/** Programme assigné il y a moins d'une demi-heure : aucune séance n'a pu avoir lieu avec lui. */
const JUST_MS = 30 * 60000;
/** Celle d'aujourd'hui avec le coach, que le retour retire sans rien garder. @param {World} w @param {Client} client @param {ProgramBefore} x @param {number} now */
function todaySaid(w, client, x, now) {
  const at = programFor(w, client.id)?.assignedAt;
  if (Number.isFinite(at) && now - /** @type {number} */ (at) < JUST_MS) return "";
  const here = todayUnnoted(w, client, now), after = here && backToProgram(w, { clientId: client.id, programId: x.programId }, now), c = after && after.clients.find(k => k.id === client.id);
  return here && after && c && !todayUnnoted(after, c, now) ? `Sa séance d'aujourd'hui avec toi part aussi : si elle a eu lieu, note-la d'abord.` : "";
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
