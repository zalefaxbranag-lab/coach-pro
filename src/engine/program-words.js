// @ts-check
/**
 * Programme ajusté par le coach, dit à l'élève (RC1-10) : un seul message par jour et par programme, « Samuel a ajusté ton programme. ». Il se
 * met à jour tant que la journée dure, du premier au dernier « Enregistrer », et s'efface si tout est revenu comme avant. Ce qui change se
 * lit derrière « Voir ce qui change », une phrase simple par ligne : « Gainage planche : 5 séries au lieu de 3 ». Un programme donné
 * aujourd'hui se dit d'abord : ce que le coach règle dans la foulée n'est pas un changement, personne ne l'a lu autrement.
 */
import { GOALS, LEVELS, fmtDist, fmtSec, repairProgram } from "../domain/program.js";
import { isPerHand } from "../domain/exercises.js";
import { joinFr, num, plural } from "../lib/format.js";
import { dayName } from "../lib/dates.js";
import { showLoads } from "./progression.js";
import { arr, addMessage } from "./ops.js";
import { isNum, todayOf } from "./util.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Program} Program */
/** @typedef {import("../lib/types.js").Message} Message */
/** Ce que l'élève voit d'un programme, à plat : `p` le programme, `s:` une séance, `b:` un bloc, `i:` un exercice. @typedef {Record<string, any>} Facts */

/** Donné il y a moins de 30 minutes : le coach finit de le régler. */
const SETTLE_MS = 30 * 60000;
/** Le jour du programme suivant, à la fin du message (`followText`, commands.js). */
const NEXT = / Le programme suivant, .*$/s;
/** Au-delà, la liste dit combien il en reste. */
const MAX_LINES = 20;

/** Les champs remplis, dans cet ordre. @param {any} o @param {string[]} keys */
const pick = (o, keys) => Object.fromEntries(keys.filter(k => o[k] !== undefined && o[k] !== null && o[k] !== "").map(k => [k, o[k]]));
/** Même valeur, quel que soit l'ordre des champs (la liaison peut le changer). @param {unknown} a @param {unknown} b */
const same = (a, b) => canon(a) === canon(b);
/** @param {unknown} v @returns {string|undefined} */
const canon = v => JSON.stringify(v, (_, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : 1))) : x));

/** @param {Program} program @returns {Facts} */
function factsOf(program) {
  const p = repairProgram(program);
  /** @type {Facts} */
  const f = { p: { ...pick(p, ["name", "goal", "level", "weeks", "notes", "schedule"]), order: p.sessions.map(s => s.id) } };
  for (const s of p.sessions) {
    f[`s:${s.id}`] = { ...pick(s, ["name", "focus", "notes", "minutes"]), order: s.blocks.flatMap(b => b.items.map(i => i.id)) };
    for (const b of s.blocks) {
      f[`b:${b.id}`] = { in: s.id, ...pick(b, ["type", "rounds", "minutes", "restSec", "text"]) };
      for (const i of b.items) {
        f[`i:${i.id}`] = { in: s.id, block: b.id, ...pick(i, ["exerciseId", "name", "sets", "reps", "sec", "m", "kg", "pct", "rir", "rpe", "tempo", "restSec", "note", "videoUrl"]), ...(arr(i.alternatives).length ? { alt: arr(i.alternatives).join() } : {}) };
      }
    }
  }
  return f;
}

/** Le programme du matin : celui d'avant ce changement, remis comme il était au premier « Enregistrer » du jour. @param {Facts} f @param {Facts} [was] @returns {Facts} */
function rewind(f, was) {
  const out = { ...f };
  for (const [k, v] of Object.entries(was || {})) if (v) out[k] = v; else delete out[k];
  for (const [k, v] of Object.entries(out)) if (v.in && !out[`s:${v.in}`]) delete out[k]; // arrivé avec une séance ajoutée depuis
  return out;
}

/* ---------- Les phrases ---------- */

/** « de Montée sur banc », « d'Abduction sur le côté ». @param {string} s */
const de = s => (/^[aeiouàâéèêëîïôöùûœ]/i.test(s) ? `d'${s}` : `de ${s}`);
/** « 5 séries au lieu de 3 » ; rien avant : « 5 séries ». @param {string} b @param {string} a */
const instead = (b, a) => (a ? `${b} au lieu ${de(a)}` : b);
/** Une séance au fil de la phrase : « séance A », « Haut du corps ». @param {string|undefined} name */
const low = name => String(name || "séance").replace(/^Séance\b/, "séance");
/** @param {{ id: string, label: string }[]} list @param {string} id */
const labelOf = (list, id) => (list.find(x => x.id === id) || { label: id }).label;
/** « 8 à 10 » @param {[number, number]} r */
const reps = r => (r[0] === r[1] ? String(r[0]) : `${r[0]} à ${r[1]}`);
/** Ce qu'il y a à faire dans une série : « 8 à 10 répétitions », « 30 s », « 400 m ». @param {any} x */
const dose = x => (x.reps ? `${reps(x.reps)} répétition${x.reps[1] > 1 ? "s" : ""}` : x.sec ? fmtSec(x.sec) : x.m ? fmtDist(x.m) : "");

/** Ce qui change dans un exercice, morceau par morceau. @param {any} a @param {any} b @returns {string[]} */
function itemWords(a, b) {
  /** @type {string[]} */
  const out = [];
  const moved = (/** @type {string} */ k) => !same(a[k], b[k]);
  const hand = b.exerciseId && isPerHand(b.exerciseId) ? " par haltère" : "";
  if (moved("sets") && b.sets) out.push(instead(plural(b.sets, "série"), a.sets ? String(a.sets) : ""));
  if (dose(a) !== dose(b) && dose(b)) out.push(instead(dose(b), a.reps && b.reps ? reps(a.reps) : dose(a)));
  if (moved("kg")) out.push(b.kg ? instead(`${num(b.kg, 2)} kg${hand}`, a.kg ? `${num(a.kg, 2)} kg` : "") : "sans charge prévue");
  if (moved("pct")) out.push(b.pct ? instead(`${num(b.pct)} % du max`, a.pct ? `${num(a.pct)} %` : "") : "plus de pourcentage du max");
  if (moved("rir")) out.push(isNum(b.rir) ? instead(`${plural(b.rir, "répétition")} en réserve`, isNum(a.rir) ? String(a.rir) : "") : "plus de réserve demandée");
  if (moved("rpe")) out.push(isNum(b.rpe) ? instead(`effort ${num(b.rpe)}/10`, isNum(a.rpe) ? `${num(a.rpe)}/10` : "") : "plus d'effort demandé");
  if (moved("tempo")) out.push(b.tempo ? `tempo ${b.tempo}` : "tempo libre");
  if (moved("restSec")) out.push(b.restSec ? instead(`repos de ${fmtSec(b.restSec)}`, a.restSec ? fmtSec(a.restSec) : "") : "repos libre");
  if (moved("note")) out.push(b.note ? "nouvelle consigne" : "consigne retirée");
  if (moved("videoUrl")) out.push(b.videoUrl ? "nouvelle vidéo" : "vidéo retirée");
  if (moved("alt")) out.push("autres remplaçants prévus");
  return out.length > 3 ? [...out.slice(0, 2), "d'autres réglages"] : out;
}

/** Les phrases, dans l'ordre du programme. @param {Facts} a @param {Facts} b @returns {string[]} */
function linesOf(a, b) {
  /** @type {{ t: string, ex?: string, where?: string, always?: boolean }[]} */
  const out = [];
  const say = (/** @type {string} */ t) => { out.push({ t }); };
  const P = a.p, Q = b.p, S = (/** @type {Facts} */ f, /** @type {string} */ id) => f[`s:${id}`];
  const own = (/** @type {Facts} */ f, /** @type {string} */ kind, /** @type {string} */ sid) => Object.keys(f).filter(k => k.startsWith(kind) && f[k].in === sid);
  if (P.name !== Q.name) say(`Nouveau nom : ${Q.name}`);
  if (!same(P.schedule, Q.schedule) && Q.schedule) say(Q.schedule.mode === "fixe" ? `Jours : ${joinFr(Q.schedule.days.map(dayName))}` : `${plural(Q.schedule.perWeek, "séance")} par semaine, jours libres`);
  if (P.weeks !== Q.weeks) say(Q.weeks ? `Durée : ${instead(plural(Q.weeks, "semaine"), P.weeks ? String(P.weeks) : "")}` : "Plus de date de fin");
  if (P.goal !== Q.goal) say(`Objectif : ${labelOf(GOALS, Q.goal)}`);
  if (P.level !== Q.level) say(`Niveau de détail dans l'app : ${labelOf(LEVELS, Q.level)}`);
  if (P.notes !== Q.notes) say(Q.notes ? "Nouvelles consignes générales" : "Consignes générales retirées");
  const gone = P.order.filter((/** @type {string} */ id) => !S(b, id)), fresh = Q.order.filter((/** @type {string} */ id) => !S(a, id));
  for (const id of fresh) {
    const twin = gone.findIndex((/** @type {string} */ x) => S(a, x).name === S(b, id).name);
    if (twin >= 0) { gone.splice(twin, 1); say(`${S(b, id).name} : toute la séance est refaite`); } else say(`En plus : ${low(S(b, id).name)}`);
  }
  for (const id of gone) say(`En moins : ${low(S(a, id).name)}`);
  const kept = Q.order.filter((/** @type {string} */ id) => S(a, id));
  if (!same(kept, P.order.filter((/** @type {string} */ id) => S(b, id)))) say("Séances dans un autre ordre");
  for (const id of kept) {
    const s = S(a, id), t = S(b, id), at = t.name || "Séance", here = (/** @type {string} */ x) => say(`${at} : ${x}`);
    if (s.name !== t.name) say(`${s.name} s'appelle maintenant ${t.name}`);
    if (s.focus !== t.focus) here(t.focus ? `nouveau thème, ${t.focus}` : "plus de thème");
    if (s.minutes !== t.minutes) here(t.minutes ? instead(`${num(t.minutes)} min`, s.minutes ? `${num(s.minutes)} min` : "") : "durée calculée par l'app");
    if (s.notes !== t.notes) here(t.notes ? "nouvelles consignes" : "consignes retirées");
    const words = new Set();
    for (const k of new Set([...own(a, "b:", id), ...own(b, "b:", id)])) {
      const x = a[k], y = b[k];
      if (!x || !y) { if ((x || y).type === "texte") words.add(y ? "nouvelle consigne" : "consigne retirée"); continue; }
      if (x.type !== y.type) words.add("exercices enchaînés autrement");
      if (x.rounds !== y.rounds && y.rounds) words.add(instead(plural(y.rounds, "tour"), x.rounds ? String(x.rounds) : ""));
      if (x.minutes !== y.minutes && y.minutes) words.add(instead(`${y.type === "mobilite" ? "mobilité" : "circuit"} de ${num(y.minutes)} min`, x.minutes ? `${num(x.minutes)} min` : ""));
      if (x.restSec !== y.restSec) words.add(y.restSec ? instead(`repos de ${fmtSec(y.restSec)}`, x.restSec ? fmtSec(x.restSec) : "") : "repos libre");
      if (x.text !== y.text) words.add(y.text ? "nouvelle consigne" : "consigne retirée");
    }
    // Les exercices : partis et arrivés, le même refait (retiré puis remis) compte comme changé.
    const left = own(a, "i:", id).filter(k => !b[k]), came = own(b, "i:", id).filter(k => !a[k]);
    /** @type {[any, any][]} */
    const pairs = own(b, "i:", id).filter(k => a[k]).map(k => [a[k], b[k]]);
    for (const k of came.slice()) {
      const i = left.findIndex(x => (a[x].exerciseId || a[x].name) === (b[k].exerciseId || b[k].name));
      if (i >= 0) { pairs.push([a[left[i]], b[k]]); left.splice(i, 1); came.splice(came.indexOf(k), 1); }
    }
    for (const [x, y] of pairs) {
      if ((x.exerciseId || x.name) !== (y.exerciseId || y.name)) { out.push({ t: `${y.name} à la place ${de(x.name)}`, where: at, always: true }); continue; }
      if (x.name !== y.name) out.push({ t: `${x.name} s'appelle maintenant ${y.name}`, where: at });
      if (x.in !== y.in) out.push({ t: `${y.name} change de séance`, where: at, always: true });
      else if (x.block !== y.block && a[`b:${x.block}`] && b[`b:${y.block}`] && [a[`b:${x.block}`].type, b[`b:${y.block}`].type].some(v => v !== "series")) words.add("exercices enchaînés autrement");
      const w = itemWords(x, y);
      if (w.length) out.push({ t: `${y.name} : ${w.join(", ")}`, ex: y.name, where: at });
    }
    for (const k of came) out.push({ t: `En plus : ${b[k].name}`, where: at, always: true });
    for (const k of left) out.push({ t: `En moins : ${a[k].name}`, where: at, always: true });
    const both = t.order.filter((/** @type {string} */ i) => s.order.includes(i));
    if (!same(both, s.order.filter((/** @type {string} */ i) => t.order.includes(i)))) words.add("exercices dans un autre ordre");
    for (const x of words) here(x);
  }
  // Le même changement dans plusieurs séances se dit une fois ; la séance n'est nommée que s'il le faut.
  /** @type {Map<string, typeof out>} */
  const by = new Map();
  for (const l of out) { const g = by.get(l.t); if (g) g.push(l); else by.set(l.t, [l]); }
  return [...by.values()].map(g => {
    const l = g[0], place = Q.order.length > 1 && (l.always || (!!l.ex && out.some(o => o.ex === l.ex && o.t !== l.t)));
    return place ? `${l.t} (${joinFr([...new Set(g.map(x => low(x.where)))])})` : l.t;
  });
}

/** Ce qui change entre deux versions, et ce qu'il faut garder d'avant pour le redire ce soir. @param {Facts} a @param {Facts} b @returns {{ lines: string[], was: Facts }} */
function between(a, b) {
  /** @type {Facts} */
  const was = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (same(a[k], b[k]) || (!a[k] && b[k].in && !a[`s:${b[k].in}`])) continue;
    was[k] = a[k] || null;
  }
  const all = linesOf(a, b), more = all.length - MAX_LINES;
  return { was, lines: more > 1 ? [...all.slice(0, MAX_LINES), `Et ${more} autres changements`] : all };
}

/** Ce que l'élève lira de changé entre deux versions, une phrase simple par ligne. @param {Program} a @param {Program} b */
export const plainChanges = (a, b) => between(factsOf(a), factsOf(b)).lines;

/* ---------- Le message du jour ---------- */

/**
 * Dit à l'élève que son programme a changé : le message du jour, écrit ou mis à jour (même identifiant, même place dans le fil).
 * @param {World} w  monde d'avant @param {World} n  monde d'après @param {Client} c @param {Program} a @param {Program} b @param {number} now
 * @param {{ text: string, coach?: string|null, title: (p: Program) => string, next?: string, moved?: boolean }} say  `text` : « Samuel a ajusté ton
 * programme. » ; `title` : le programme tel que le dit le message qui le donne (« Haut / Bas (3 séances par semaine) ») ; `next` : quand
 * commence le programme suivant, dit si ce jour bouge (`moved`), ou l'a été plus tôt aujourd'hui
 * @returns {World}
 */
export function tellAdjusted(w, n, c, a, b, now, { text: said, coach, title, next = "", moved = false }) {
  const today = todayOf(c, now);
  const old = arr(n.messages).filter(m => m && m.clientId === c.id && m.change && m.change.program === b.id && m.at <= now && todayOf(c, m.at) === today).pop();
  const ch = old && old.change, tail = moved || (old && NEXT.test(old.text || "")) ? next : "", text = said + tail;
  const { lines, was } = between(rewind(factsOf(showLoads(w, c.id, a, a, now)), ch && ch.was), factsOf(showLoads(n, c.id, b, b, now)));
  if (!old || !ch) return lines.length ? addMessage(n, { clientId: c.id, from: "app", at: now, kind: "evenement", text, change: { program: b.id, at: now, lines, was } }, now) : n;
  /** @param {Message|null} m */
  const put = m => ({ ...n, messages: m ? n.messages.map(x => (x === old ? m : x)) : n.messages.filter(x => x !== old) });
  if (!ch.given) return lines.length ? put({ ...old, text, change: { program: b.id, at: now, lines, was } }) : put(null);
  // Donné aujourd'hui : c'est ce message-là qui reste, avec le nom et le rythme d'après.
  const again = coach ? ` ${coach} l'a ajusté depuis.` : "", gave = String(old.text || "").replace(NEXT, "").replace(again, "").replace(title(a), title(b));
  const quiet = !lines.length || (now - old.at <= SETTLE_MS && !ch.lines), full = gave + (quiet ? "" : again) + tail;
  if (quiet) return full === old.text && !ch.lines ? n : put({ ...old, text: full, change: { program: b.id, at: old.at, given: true } });
  return put({ ...old, text: full, change: { program: b.id, at: now, given: true, lines, was } });
}
