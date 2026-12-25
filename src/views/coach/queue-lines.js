// @ts-check
/* Les lignes d'« Aujourd'hui » (RC1-17). Ce que la liste montre, ce que sa phrase annonce et ce que compte la pastille de l'onglet : un seul
   calcul, donc le même nombre. Les sujets d'une même personne se suivent, à la place du plus grave ; les suivants sont en retrait, sans
   redire son nom. */
import { useState, useEffect } from "../../lib/html.js";
import { bilanHurt } from "../../engine/index.js";
import { queueOf, splitBoardOf, pendingOf, firstNameOf } from "./queue-data.js";
import { splitQueue, isOldBilan, leadOf, careLine } from "./queue-logic.js";
import { startOf } from "./queue-start.js";
import { toSendOf } from "./invite-data.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Card} Card */
/** Une ligne : un sujet du moteur, ou un travail groupé (`~envoi`, `~bilans`, `~anciens`). `next` : un autre sujet de la personne juste
 * au-dessus. @typedef {{ id: string, card: Card|null, next?: boolean }} Item */

/** Lignes montrées avant « Voir les autres » : le sujet ouvert et six autres. */
const SHOWN = 7;

/** La personne d'une ligne ; "" pour un travail groupé, ou une carte à plusieurs (séances pas notées de deux élèves). @param {Item} x */
const personOf = x => (!x.card || (x.card.ref && Array.isArray(x.card.ref.clientIds) && x.card.ref.clientIds.length !== 1) ? "" : x.card.clientId);

/** Les sujets d'une même personne se suivent, à la place du premier (le plus grave) ; l'ordre ne change pas autrement. @param {Item[]} items @returns {Item[]} */
export function byPerson(items) {
  /** @type {Map<string, Item[]>} */
  const own = new Map();
  for (const x of items) { const who = personOf(x); if (who) own.set(who, [...(own.get(who) || []), x]); }
  return items.flatMap(x => {
    const all = own.get(personOf(x));
    return !all ? [x] : all[0] === x ? all.map((y, i) => (i ? { ...y, next: true } : y)) : [];
  });
}

/**
 * Les lignes d'« Aujourd'hui », et de quoi dire les travaux groupés. Bilans de plus de 7 jours : à part dès qu'il y en a deux (retour de
 * vacances), pour ne pas tout ouvrir un par un. Une réponse à lire d'abord (« je mange presque plus rien ») : les bilans passent juste après
 * la sécurité, avant les questions. Compte tout neuf : ses trois pas prennent toute la place (`start`), aucune ligne.
 * @param {World} w @param {number} now @param {Card[]} cards la file (`queueOf`, ou dépliée)
 */
export function linesOf(w, now, cards) {
  const pending = pendingOf(w, now), old = pending.filter(c => isOldBilan(w, c, now)), late = old.length >= 2;
  const recent = late ? pending.filter(c => !old.includes(c)) : pending, start = !cards.length && !pending.length ? startOf(w) : null;
  const toRead = recent.map(p => ({ p, why: leadOf(w, p, now) })).filter(x => x.why), name = (/** @type {{ clientId: string }} */ p) => firstNameOf(w, p.clientId);
  const care = careLine(toRead.map(x => name(x.p)), toRead.every(x => x.why === "sante"));
  // Une douleur écrite dans un bilan se lit dès la liste (EL1-09).
  const hurt = care ? undefined : recent.map(p => ({ p, text: bilanHurt(p, /** @type {any} */ ((w.clients || []).find(c => c && c.id === p.clientId))) })).find(x => x.text);
  const { top, rest } = splitQueue(cards, pending.length > 0), unsent = toSendOf(w);
  const own = (/** @type {string} */ id, /** @type {boolean} */ on) => /** @type {Item[]} */ (on ? [{ id, card: null }] : []), of = (/** @type {Card[]} */ list) => list.map(card => ({ id: card.id, card }));
  const bilans = own("~bilans", recent.length > 0);
  const items = start ? [] : byPerson([...of(top.filter(c => c.type === "securite")), ...(care ? bilans : []), ...of(top.filter(c => c.type !== "securite")),
    ...own("~envoi", unsent.length > 0), ...(care ? [] : bilans), ...own("~anciens", late), ...of(rest)]);
  return { items, start, recent, old, late, unsent, care, hurt: hurt ? `${name(hurt.p)} : «\u00a0${hurt.text.replace(/\s+/g, " ").trim()}\u00a0»` : "" };
}

/**
 * Combien de lignes avant « Voir les autres » (N-01) : sept ; la sécurité et les questions ne se replient jamais, ni la fin des sujets d'une
 * personne ; une seule ligne non plus. @param {Item[]} items
 */
export function roomOf(items) {
  const last = items.reduce((n, x, i) => (x.card && (x.card.type === "securite" || x.card.type === "question") ? i : n), -1);
  let room = Math.max(SHOWN, last + 2);
  while (items[room] && items[room].next) room++;
  return items.length > room + 1 ? room : items.length;
}

/* « Une par une » : les séances pas notées, dépliées le temps de cet écran. Partagé avec la pastille, qui compte alors les mêmes lignes. */
const split = { on: false, subs: /** @type {Set<() => void>} */ (new Set()) };
/** @param {boolean} on */
export function setSplit(on) { if (split.on !== on) { split.on = on; for (const f of [...split.subs]) f(); } }
/** Les séances pas notées sont-elles dépliées ? */
export function useSplit() {
  const [, tick] = useState(0);
  useEffect(() => { const f = () => tick(x => x + 1); split.subs.add(f); return () => { split.subs.delete(f); }; }, []);
  return split.on;
}

/** Combien de lignes attendent le coach : la phrase d'« Aujourd'hui » et la pastille de son onglet. @param {World} w @param {number} now @param {boolean} [apart] */
export const linesCount = (w, now, apart = false) => linesOf(w, now, apart ? splitBoardOf(w, now).cards : queueOf(w, now)).items.length;
