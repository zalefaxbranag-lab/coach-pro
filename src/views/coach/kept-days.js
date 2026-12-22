// @ts-check
/* Changer les jours d'un modèle suivi (V5C-04) : les élèves qui le suivent, ou vont le commencer, gardent les leurs. C'est voulu
   (`mergeCopyDetail`, domain/program.js) : ils ont été choisis avec chacun. L'app le dit donc, et où les changer : dans les réglages du
   modèle, avant ; en l'enregistrant, et dans « Appliquer à… ? », après. Seulement ceux dont les jours ne sont pas déjà les mêmes. */
import { html } from "../../lib/html.js";
import { useWorld } from "../../lib/store.js";
import { joinFr } from "../../lib/format.js";
import * as E from "../../engine/index.js";
import { followersOf, nameOf, nextCycleOf, quote, studentsLabel } from "./programs-bits.js";
import { wordPlural } from "./shell.js";

/** @typedef {import("../../lib/types.js").Program} Program */
/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */

/** Au-delà, un nombre plutôt que des prénoms. */
const MAX_NAMES = 3;

/** Le rythme d'un programme, comparable : ses jours fixes, ou son nombre de séances par semaine. @param {Program} p */
const beatOf = p => { const s = E.scheduleOf(p); return s.mode === "fixe" ? `jours ${[...s.days].sort((a, b) => a - b).join(",")}` : `${s.perWeek} par semaine`; };

/** Des jours fixes (« les »), ou un rythme (« le ») ? @param {Program} p */
const fixed = p => E.scheduleOf(p).mode === "fixe";
/** « : tu les changes sur leur fiche, dans « Programme ». » @param {boolean} many @param {boolean} days */
const where = (many, days) => ` : tu ${days ? "les" : "le"} changes sur ${many ? "leur" : "sa"} fiche, dans ${quote("Programme")}.`;

/** Ses copies de ce modèle : celle qu'il suit, celle qu'il commencera. @param {World} w @param {Client} c @param {string} id @returns {Program[]} */
function copiesOf(w, c, id) {
  const nx = nextCycleOf(w, c.id);
  return [E.programFor(w, c.id), nx && nx.program].filter(/** @returns {p is Program} */ p => !!p && p.templateId === id);
}

/**
 * Le modèle vient de changer de jours (`was` : avant) : « Thomas et Émilie gardent leurs jours : tu les changes sur leur fiche, dans
 * « Programme ». » « » : ses jours n'ont pas bougé, ou tout le monde a déjà les nouveaux. @param {World} w après l'enregistrement @param {Program|null|undefined} was @param {string|undefined} word
 */
export function keptText(w, was, word) {
  const t = was ? (w.programs || []).find(p => p && p.id === was.id) : null;
  if (!was || !t || t.clientId || beatOf(was) === beatOf(t)) return "";
  const f = followersOf(w, t.id), beat = beatOf(t), list = [...f.following, ...f.upcoming].filter(c => copiesOf(w, c, t.id).some(p => beatOf(p) !== beat));
  if (!list.length) return "";
  const many = list.length > 1, days = fixed(t);
  return `${list.length > MAX_NAMES ? studentsLabel(list.length, word) : joinFr(list.map(nameOf))} ${many ? `gardent ${days ? "leurs jours" : "leur rythme"}` : `garde ${days ? "ses jours" : "son rythme"}`}${where(many, days)}`;
}

/**
 * Sous les jours d'un modèle suivi, dans ses réglages, avant de les changer : « Ces jours valent pour tes prochains élèves. Les 3 qui ont
 * déjà ce programme gardent les leurs : … ». @param {{ p: Program, word: string|undefined }} props
 */
export function KeptDays({ p, word }) {
  const w = useWorld();
  if (p.clientId) return null;
  const f = followersOf(w, p.id), all = [...f.following, ...f.upcoming], n = all.length;
  if (!n) return null;
  const many = n > 1, days = fixed(p);
  return html`<span class="wrap-any" style="display:block;margin-top:6px">${days ? "Ces jours valent" : "Ce rythme vaut"} pour tes prochains ${wordPlural(word || "élève")}. ${many ? `Les ${n} qui ont déjà ce programme gardent` : `${nameOf(all[0])} garde`} ${days ? (many ? "les leurs" : "les siens") : many ? "le leur" : "le sien"}${where(many, days)}</span>`;
}
