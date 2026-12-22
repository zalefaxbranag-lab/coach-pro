// @ts-check
/* Ce que le coach a réglé dans « Séance faite avec moi » (client-today.js), gardé quand il change de jour ou de séance (RC-05) :
   « c'était hier » arrive toujours après avoir tout réglé. Un réglage tient à un exercice d'une séance. Une ligne à laquelle le
   coach n'a pas touché suit le jour choisi (ce qui était prévu ce jour-là). Fonctions pures. */
import { joinFr } from "../../lib/format.js";

/** @typedef {import("../../engine/noted-plan.js").NotedLine} NotedLine */
/** @typedef {import("./sets-rows.js").RowDraft} RowDraft */
/** @typedef {import("./sets-rows.js").RowItem} RowItem */
/** Par séance, puis par ligne et exercice : la ligne telle que le coach l'a réglée. @typedef {Record<string, Record<string, { name: string, row: RowDraft }>>} LogEdits */
/** La séance que le coach a choisie, ou réglée, et le jour où il l'a fait. @typedef {{ sid: string, day: string }} Wanted */

/** Une ligne remplacée ce jour-là (douleur, zone à ménager) est un autre exercice : ses chiffres ne vont pas à l'autre. @param {RowItem} it */
const keyOf = it => `${it.itemId}|${it.exerciseId || ""}`;
/**
 * Les lignes à montrer (`notedLines`, engine/noted-plan.js). Un exercice remplacé ce jour-là montre son remplaçant, et dit de qui il
 * prend la place ; `real` : les lignes où le coach a dit que c'est celui du programme qui a été fait (VC-04).
 * @param {readonly (NotedLine & { more?: boolean })[]} lines @param {readonly string[]} [real]
 */
export const itemsOf = (lines, real = []) => lines.map(l => {
  const own = !!l.was && real.includes(l.itemId), a = own && l.was ? l.was : l, b = own ? l : l.was;
  return { itemId: l.itemId, name: a.name, exerciseId: a.exerciseId, ref: a.sets[0], sets: a.sets, planned: l.planned, ...(l.more ? { more: true } : {}), ...(b ? { other: b.name, instead: own ? "" : b.name } : {}) };
});

/**
 * Commencée par l'élève dans son app (V5C-05, log-left.js) : ce qui reste à noter, les séries prévues sans celles qui y sont déjà. Un
 * exercice fini n'y est plus ; entamé, c'est « la suite » (`more`), avec le même exercice.
 * @param {readonly NotedLine[]} lines @param {import("../../lib/types.js").SessionLog|null|undefined} log @returns {(NotedLine & { more?: boolean })[]}
 */
export function restOf(lines, log) {
  /** @type {Map<string, number>} */
  const n = new Map();
  for (const s of (log && log.sets) || []) n.set(s.itemId, (n.get(s.itemId) || 0) + 1);
  /** @type {(NotedLine & { more?: boolean })[]} */
  const out = [];
  for (const l of lines) {
    const done = n.get(l.itemId) || 0, { was, ...own } = l;
    if (!done) out.push(l); else if (done < l.sets.length) out.push({ ...own, sets: l.sets.slice(done), more: true });
  }
  return out;
}
/** Arrêtée pour sa santé (douleur, signe grave) : la suite n'est pas cochée d'avance. @param {import("../../lib/types.js").SessionLog|null|undefined} log */
export const hurtIn = log => !!log && (!!log.stopReason || log.endReason === "douleur");

/**
 * Ce qui s'est passé ce jour-là, dit au coach avant les exercices : pourquoi ils sont tous là, ou pourquoi seule la mobilité est
 * cochée. « » : un jour ordinaire. @param {import("../../engine/noted-plan.js").NotedSession} s @param {string} first @param {boolean} today
 */
export function stopWords(s, first, today) {
  const when = today ? "aujourd'hui" : "ce jour-là", soft = (s.wait || s.talk) && s.lines.some(l => !l.planned);
  const until = s.wait ? "En attendant le feu vert d'un médecin, seule" : s.talk === "dit" ? "En attendant l'avis d'un professionnel de santé, seule" : "Seule";
  const head = s.stop === "malade" ? `${first} a noté « malade » ${when}.` : s.stop ? `${s.stop === "douleur" ? "Douleur forte signalée" : "Signe grave signalé"} ${when}.` : "";
  const list = soft ? `${until} la mobilité était prévue : elle est cochée. Coche ce que vous avez fait d'autre.`
    : !s.stop ? "" : `${s.stop === "malade" ? "Si la séance a eu lieu, la voici" : "Voici la séance"} telle qu'elle était prévue avant : décoche ce qui n'a pas été fait.`;
  return [head, list].filter(Boolean).join(" ");
}

/** @param {RowDraft} a @param {RowDraft} b */
const sameRow = (a, b) => a.on === b.on && a.sets.length === b.sets.length
  && a.sets.every((s, i) => { const t = b.sets[i]; return s.reps === t.reps && (s.kg || 0) === (t.kg || 0) && s.sec === t.sec && s.m === t.m; });

/**
 * Les réglages avec celui-ci. Remise telle qu'elle était prévue, la ligne n'est plus un réglage.
 * @param {LogEdits} edits @param {string} sid @param {RowItem} it @param {RowDraft} planned @param {RowDraft} row @returns {LogEdits}
 */
export function withEdit(edits, sid, it, planned, row) {
  const own = { ...edits[sid] }, out = { ...edits };
  if (sameRow(row, planned)) delete own[keyOf(it)]; else own[keyOf(it)] = { name: it.name, row };
  if (Object.keys(own).length) out[sid] = own; else delete out[sid];
  return out;
}

/** Les lignes montrées : ce qui était prévu, avec les réglages du coach. @param {RowItem[]} items @param {Record<string, RowDraft>} planned @param {LogEdits} edits @param {string} sid @returns {Record<string, RowDraft>} */
export function rowsOf(items, planned, edits, sid) {
  const own = edits[sid] || {};
  return Object.fromEntries(items.map(it => [it.itemId, (own[keyOf(it)] || { row: planned[it.itemId] }).row]));
}

/**
 * La séance montrée pour un jour : celle que le coach a choisie ou réglée, si le programme de ce jour-là l'a ; sinon celle prévue.
 * @param {string[]} ids séances du programme de ce jour @param {Wanted|null} wanted @param {string} planned
 */
export const sessionShown = (ids, wanted, planned) => (wanted && ids.includes(wanted.sid) ? wanted.sid : planned);

/**
 * Ce que le changement de jour fait des réglages, dit au coach ("" : rien à dire) :
 * - séance gardée alors qu'une autre était prévue ce jour-là : « On garde « Séance C », avec tes réglages. Prévu ce jour-là :
 *   « Séance B ». » ;
 * - séance absente du programme d'alors, ou exercice qui n'y est pas : pas repris, mais gardés si le coach revient.
 * `name` : la séance montrée ; `planned` : celle qui était prévue ce jour-là, si c'en est une autre.
 * @param {{ day: string, sid: string, name: string, planned: string, wanted: Wanted|null, edits: LogEdits, items: RowItem[] }} p
 */
export function keptWords({ day, sid, name, planned, wanted, edits, items }) {
  if (!wanted || wanted.day === day) return "";
  const own = edits[wanted.sid];
  if (sid !== wanted.sid) return own ? "Cette séance n'était pas à son programme ce jour-là. Tes réglages sont gardés : reviens à l'autre jour pour les retrouver." : "";
  const here = new Set(items.map(keyOf)), all = Object.entries(own || {}), gone = all.filter(([k]) => !here.has(k)).map(([, e]) => e.name);
  return [
    planned ? `On garde « ${name} »${all.length > gone.length ? ", avec tes réglages" : ""}. Prévu ce jour-là : « ${planned} ».` : "",
    gone.length ? `Pas repris ici : ${joinFr(gone)} (un autre exercice est prévu ce jour-là). Reviens à l'autre jour pour ${gone.length > 1 ? "les" : "le"} retrouver.` : "",
  ].filter(Boolean).join(" ");
}
