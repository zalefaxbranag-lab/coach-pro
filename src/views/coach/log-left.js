// @ts-check
/* « Séance faite avec moi » un jour où l'élève a commencé sa séance dans son app sans la terminer (V5C-05, engine/left-open.js) : ce qui
   est déjà noté se lit et ne se touche pas, le coach coche la suite, et la séance devient celle que vous avez faite ensemble. En séance en
   ce moment : la feuille demande d'abord, parce que la noter ici la termine aussi dans son app. */
import { html } from "../../lib/html.js";
import { eur } from "../../lib/format.js";
import { fmtTime } from "../../lib/dates.js";
import { cents, daysOf, endDot, leftDid, leftLog, sessionCharge, sessionInProgress, tzOf } from "../../engine/index.js";
import { Notice } from "../../ui/components.js";
import { hurtIn } from "./log-edits.js";
import { queNom } from "./queue-logic.js";
import { logCostText } from "./money-words.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").SessionLog} SessionLog */
/** La séance commencée par l'élève ce jour-là ; `live` : en ce moment. @typedef {{ log: SessionLog, live: boolean }} LeftOn */

/** @param {World} w @param {string} clientId @param {string} day @param {number} now @returns {LeftOn|null} */
export function leftOn(w, clientId, day, now) {
  const log = leftLog(daysOf(w, clientId)[day]), going = log && log.status === "en_cours" ? sessionInProgress(w, clientId, now) : null;
  return log ? { log, live: !!going && going.log.id === log.id } : null;
}

/** En séance en ce moment : ce que l'app sait, et la question. @param {{ w: World, client: Client, log: SessionLog, first: string }} p */
export function LeftLive({ w, client, log, first }) {
  const did = leftDid(w, client.id, log);
  return html`<${Notice} icon="dumbbell" title=${`${first} est en séance`}>
    ${endDot(`${log.name || "Séance"}, ouverte à ${fmtTime(log.startedAt, tzOf(client))} dans son app : ${did || "rien de noté pour l'instant"}`)} Vous la faites ensemble ? Une fois finie, note-la ici : ce qui est déjà noté reste, et elle se termine aussi dans son app.
  <//>`;
}

/**
 * Avant les exercices : ce que l'élève en a fait, et ce que le coach a à cocher. Une autre séance choisie : la sienne reste à côté.
 * @param {{ left: LeftOn, first: string, other: boolean, rest: boolean }} p `other` : le coach en note une autre ; `rest` : il en reste à cocher
 */
export function LeftNote({ left, first, other, rest }) {
  const l = left.log, did = (l.sets || []).length > 0, name = l.name || "Séance";
  if (other) return did ? html`<${Notice} icon="info">${endDot(`« ${name} », ${queNom(first)} a commencée dans son app, reste dans son journal comme arrêtée en route. Une seule compte : celle que tu notes`)}<//>` : null;
  if (!did) return null;
  const why = l.stopReason === "douleur" || l.endReason === "douleur" ? "arrêtée pour une douleur" : l.stopReason ? "arrêtée pour un signe grave" : left.live ? "encore ouverte" : "pas terminée";
  return html`<${Notice} icon=${hurtIn(l) ? "shield-alert" : "dumbbell"} title=${`Commencée par ${first}, ${why}`}>Ce qui est noté dans son app reste tel quel. ${!rest ? "Tout y est : il ne reste qu'à la noter faite avec toi." : hurtIn(l) ? "Rien d'autre n'est coché : coche seulement ce que vous avez fait ensuite." : "Coche la suite, faite avec toi."}<//>`;
}

/**
 * Ce que coûte la séance reprise. Déjà facturée ou décomptée telle quelle : rien de plus, une séance ne se compte qu'une fois.
 * @param {Client} client @param {string} day @param {SessionLog|null|undefined} log
 */
export function leftCostText(client, day, log) {
  const ch = log ? sessionCharge(client, log, day) : null;
  if (!ch) return logCostText(client, day);
  if (ch.by !== "paiement") return "Déjà décomptée du forfait : rien de plus.";
  const miss = cents(ch.amount) - cents(ch.cashed);
  return !ch.cashed ? `Déjà facturée (${eur(ch.amount)}, en attente) : rien de plus n'est demandé.` : miss > 0 ? `${eur(ch.cashed)} déjà payés, ${eur(miss / 100)} encore à payer.` : `Déjà payée (${eur(ch.cashed)}) : rien de plus n'est demandé.`;
}
