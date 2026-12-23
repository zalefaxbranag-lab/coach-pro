// @ts-check
/**
 * Fiche d'un élève corrigée en route (« Modifier la fiche », C17) : ce que chaque changement touche, et ce qu'il ne
 * touche pas. Pur ; appelé par `updateClient` (commands.js) et par la feuille du coach, qui l'annonce avant.
 * - Format, jours avec le coach, niveau : la fiche d'avant reste celle des jours passés (`client.formats`, lue jour par
 *   jour par `ficheAt`, util.js). Passer de présentiel à distance n'invente donc ni absence, ni séance manquée, ni
 *   « Séance décalée » dans les semaines d'avant ; et le silence de l'élève se compte à partir du changement
 *   (`aloneSince`), puisque avant, c'est le coach qui notait.
 * - Prénom : il change dans tout ce que l'app a écrit (fil, décisions, bilans), jamais dans un message déjà envoyé par le
 *   coach ou par l'élève, ni dans ses mots cités entre « … ».
 * - Objectif : la proposition de calories encore ouverte, calculée sur l'ancien, tombe. Programme, séances et cible fixée
 *   par le coach restent.
 * - L'élève lit dans le fil ce qui change pour lui (`tellFiche`) : un mot par correction, jamais trois pour une hésitation.
 */
import { joinFr } from "../lib/format.js";
import { dayName } from "../lib/dates.js";
import { clientOf, shift, isKey, isNum, dayKeyOf, tzOf } from "./util.js";
import { deNom, queNom } from "./words.js";
import { arr, addMessage } from "./ops.js";
import { habitChanges, habitsOf } from "./habits.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {{ to:string, format?:Client["format"], coachDays?:number[], level?:Client["level"] }} PastFiche */

/** Fiches d'avant gardées, au plus (la fenêtre de l'agenda relit neuf semaines). */
const KEEP = 12;
/** Format d'un élève (repli : à distance, comme `inPersonOn`). @param {{ format?:Client["format"] }} f */
const formatOf = f => f.format || "distance";
/** Jours avec le coach, seulement s'ils comptent (hybride). @param {{ format?:Client["format"], coachDays?:number[] }} f */
const daysWith = f => (f.format === "hybride" && Array.isArray(f.coachDays) ? f.coachDays : []);
/** Même format, mêmes jours avec le coach, même niveau ? @param {any} a @param {any} b */
const sameFiche = (a, b) => formatOf(a) === formatOf(b) && a.level === b.level && daysWith(a).join() === daysWith(b).join();

/**
 * Garde la fiche d'avant pour les jours passés, après un changement de format, de jours avec le coach ou de niveau : elle
 * vaut jusqu'à hier, la nouvelle dès aujourd'hui. Deux changements le même jour : seule la dernière fiche compte ; revenir
 * à celle d'hier efface tout. Élève pas encore arrivé, ou arrivé aujourd'hui : rien à garder, aucun jour n'est passé.
 * @param {Client} was @param {Client} next @param {string} today @param {boolean} [waiting] invitation pas encore ouverte
 * @returns {Client}
 */
export function keepFiche(was, next, today, waiting = false) {
  if (sameFiche(was, next)) return next;
  const list = arr(was.formats).filter(r => r && isKey(r.to));
  const to = shift(today, -1), last = list[list.length - 1];
  const inv = was.invite, came = inv && isNum(inv.joinedAt) ? dayKeyOf(inv.joinedAt, tzOf(was)) : "";
  if (last && last.to === to) { if (sameFiche(last, next)) list.pop(); }
  else if (!waiting && !(isKey(was.since) && was.since > to) && !(came && came > to)) {
    /** @type {PastFiche} */
    const f = { to, format: formatOf(was), level: was.level };
    if (daysWith(was).length) f.coachDays = daysWith(was);
    list.push(f);
  }
  const { formats, ...rest } = next;
  return list.length ? { ...rest, formats: list.slice(-KEEP) } : rest;
}

/**
 * Premier jour où l'élève note ses séances sans le coach, s'il les faisait avec lui avant (présentiel ou hybride passé à
 * autre chose) ; null sinon. Avant ce jour, c'est le coach qui notait : le silence (décrochage) ne se compte qu'à partir
 * de là. Un élève à distance qui passe en hybride notait déjà seul : son silence continue.
 * @param {Client|null|undefined} c @returns {string|null}
 */
export function aloneSince(c) {
  const list = c && Array.isArray(c.formats) ? c.formats : [];
  let next = c ? formatOf(c) : "distance";
  for (let i = list.length - 1; i >= 0; i--) {
    const r = list[i];
    if (!r || !isKey(r.to)) continue;
    const f = formatOf(r);
    if (f !== next && f !== "distance" && next !== "presentiel") return shift(r.to, 1);
    next = f;
  }
  return null;
}

/** « le passage à distance », « le passage en hybride » : ce qui a changé ce jour-là, dans une phrase. @param {Client} c */
export const aloneWords = c => `le passage ${formatOf(c) === "hybride" ? "en hybride" : "à distance"}`;

/**
 * L'élève s'entraîne-t-il avec le coach, ou s'entraînait-il encore avec lui depuis le jour `from` ? Une séance oubliée
 * d'avant le changement de format peut encore être notée. @param {Client|null|undefined} c @param {string} from
 */
export const withCoachSince = (c, from) => !!c && (formatOf(c) !== "distance" || arr(c.formats).some(r => !!r && r.to >= from && formatOf(r) !== "distance"));

/* ---------------- Étiquettes qui répètent le format ---------------- */

/** Étiquettes (sans accents ni majuscules) qui disent un format : elles mentiraient après un changement. */
const FORMAT_TAGS = new Set(["distance", "a distance", "distanciel", "presentiel", "en presentiel", "hybride"]);
/** Étiquettes gardées quand le format change. @param {string[]|undefined} tags */
export const tagsAfterFormat = tags => arr(tags).filter(t => !FORMAT_TAGS.has(String(t).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim()));

/* ---------------- Prénom ---------------- */

const W = "\\p{L}\\p{N}_-";
/** @param {string} s */
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/**
 * Phrases du moteur où ce prénom est celui de l'élève à coup sûr : quand le coach porte le même (« Léa a rejoint le suivi de
 * Léa. »), ou quand le prénom est aussi un mot de l'app (« Max de tours »), seules celles-là changent.
 * @param {string} n prénom, prêt pour une expression @returns {RegExp[]}
 */
const SURE = n => [
  new RegExp(`(^|[.!?] )()${n}(?= (?:a rejoint|a arrêté|a eu le feu vert|dit en avoir parlé|: \\d))`, "gu"),
  new RegExp(`((?:Note|Feu vert médical) )(de |d['’])${n}(?= (?:noté|:))`, "gu"),
  new RegExp(`((?:retirée par|fixée? pour|vérifier avec) )()${n}(?![${W}])`, "gu"),
];

/**
 * Un texte écrit par l'app, avec le nouveau prénom de l'élève : mots entiers seulement, élision refaite (« de Julie » ↔
 * « d'Inès »). Ce qui est entre « … » (les mots de l'élève, un nom de séance) ne change pas.
 * @param {string} text @param {string} from @param {string} to @param {string} [coach] prénom du coach
 */
export function renameIn(text, from, to, coach) {
  if (typeof text !== "string" || !from || !to || from === to || !text.includes(from)) return text;
  const n = esc(from), sure = from === coach || /^max$/i.test(from) ? SURE(n) : null;
  const free = new RegExp(`(^|[^${W}])((?:[Dd]|[Qq]u)['’]|(?:[Dd]e|[Qq]ue)[ \\u00a0])?${n}(?![${W}])`, "gu");
  /** @param {string} _ @param {string} head @param {string|undefined} link */
  const put = (_, head, link) => {
    if (!link) return `${head}${to}`;
    const said = /^d/i.test(link) ? deNom(to) : queNom(to);
    return `${head}${link[0]}${said.slice(1)}`;
  };
  return text.split(/(«[^»]*»)/).map((part, i) => (i % 2 ? part : sure ? sure.reduce((t, re) => t.replace(re, put), part) : part.replace(free, put))).join("");
}

/**
 * Le nouveau prénom d'un élève partout où l'app a écrit l'ancien : événements du fil, décisions et leurs raisons, résumés
 * des bilans. Jamais dans un message du coach ou de l'élève : il a été envoyé tel quel. Même monde s'il n'y a rien à changer.
 * @param {World} w @param {string} clientId @param {string} from @param {string} to @returns {World}
 */
export function renameTexts(w, clientId, from, to) {
  if (!from || !to || from === to) return w;
  const coach = w.coach ? w.coach.firstName : undefined;
  let hit = false;
  /** Champs de texte d'un objet, renommés. @template T @param {T} o @param {string[]} keys @returns {T} */
  const fix = (o, keys) => {
    /** @type {any} */
    let n = o;
    for (const k of keys) {
      const v = n[k], t = typeof v === "string" ? renameIn(v, from, to, coach) : v;
      if (t !== v) { n = { ...n, [k]: t }; hit = true; }
    }
    return n;
  };
  const messages = arr(w.messages).map(m => (m && m.clientId === clientId && m.from === "app" ? fix(m, ["text"]) : m));
  const decisions = arr(w.decisions).map(d => (d && d.clientId === clientId ? fix(d, ["title", "why", "rule"]) : d));
  const checkins = arr(w.checkins).map(k => {
    if (!k || k.clientId !== clientId) return k;
    let n = k;
    if (k.summary) { const s = fix(k.summary, ["text"]); if (s !== k.summary) n = { ...n, summary: s }; }
    if (Array.isArray(k.notes)) { const l = k.notes.map(x => (typeof x === "string" ? renameIn(x, from, to, coach) : x)); if (l.some((x, i) => x !== /** @type {string[]} */ (k.notes)[i])) { n = { ...n, notes: l }; hit = true; } }
    return n;
  });
  return hit ? { ...w, messages, decisions, checkins } : w;
}

/* ---------------- Objectif ---------------- */

/**
 * Proposition de calories encore sans réponse, retirée quand l'objectif change de type : « −150 kcal, poids stable » n'a
 * plus de sens pour un élève qui veut maintenant prendre du muscle. Une décision déjà prise reste.
 * @param {World} w @param {string} clientId @returns {World}
 */
export function dropGoalProposals(w, clientId) {
  const off = (/** @type {any} */ d) => !!d && d.clientId === clientId && d.kind === "calories" && d.status === "proposee";
  if (!arr(w.decisions).some(off)) return w;
  const gone = new Set(w.decisions.filter(off).map(d => d.id));
  return {
    ...w, decisions: w.decisions.filter(d => !gone.has(d && d.id)),
    checkins: arr(w.checkins).map(k => (k && arr(k.proposals).some(id => gone.has(id)) ? { ...k, proposals: k.proposals.filter(id => !gone.has(id)) } : k)),
  };
}

/* ---------------- Dire à l'élève ce qui change ---------------- */

/** Ce que l'élève voit de sa fiche. @typedef {{ format?:Client["format"], coachDays?:number[], level?:Client["level"], goal?:string, habits?:string[], body?:{ cm?:number, year?:number, sex?:string } }} SeenFiche */
/** @param {Client} c @returns {SeenFiche} */
const seenOf = c => ({ format: formatOf(c), ...(daysWith(c).length ? { coachDays: daysWith(c) } : {}), level: c.level, goal: (c.goal && c.goal.label) || "", habits: habitsOf(c),
  body: { ...(isNum(c.heightCm) ? { cm: c.heightCm } : {}), ...(isNum(c.birthYear) ? { year: c.birthYear } : {}), ...(c.sex === "F" || c.sex === "M" ? { sex: c.sex } : {}) } });
const LEVELS = { essentiel: "Essentiel", complet: "Complet", expert: "Expert" }, RANK = { essentiel: 0, complet: 1, expert: 2 };

/**
 * Ce qui change pour l'élève, en une phrase du fil : « Léa a mis à jour ton suivi : tes séances se font maintenant à
 * distance ; ton app passe au niveau Complet (plus de détails). » ; "" si rien ne le concerne (un nom corrigé, un poids visé). Un mot
 * posé avant que la fiche dise taille, âge et sexe n'en dit rien.
 * @param {SeenFiche} was @param {SeenFiche} next @param {string} coach
 */
export function ficheText(was, next, coach) {
  const parts = [];
  if (formatOf(was) !== formatOf(next) || daysWith(was).join() !== daysWith(next).join()) {
    const days = daysWith(next).map(d => `du ${dayName(d)}`);
    parts.push(next.format === "presentiel" ? `tes séances se font maintenant en présentiel, avec ${coach}`
      : next.format !== "hybride" ? "tes séances se font maintenant à distance"
        : days.length ? `tes séances ${joinFr(days)} se font avec ${coach}, les autres de ton côté` : `tes séances se font avec ${coach} ou de ton côté`);
  }
  if (was.level !== next.level && next.level) parts.push(`ton app passe au niveau ${LEVELS[next.level]} (${RANK[next.level] > RANK[was.level || "essentiel"] ? "plus de détails" : "plus simple"})`);
  if ((was.goal || "") !== (next.goal || "") && next.goal) parts.push(`ton objectif est maintenant « ${next.goal} »`);
  // Un mot posé avant que les habitudes y soient ne dit rien d'elles.
  if (was.habits && next.habits) parts.push(...habitChanges(was.habits, next.habits));
  const body = was.body && next.body ? bodyChanges(was.body, next.body) : "";
  if (body) parts.push(body);
  return parts.length ? `${coach} a mis à jour ton suivi : ${parts.join(" ; ")}.${body ? ` Ça sert à calculer tes repères : si c'est faux, dis-le à ${coach}.` : ""}` : "";
}

/**
 * Taille, année de naissance et sexe notés par le coach : ce sont les données de l'élève, qui doit pouvoir les relire et
 * dire si l'une est fausse. @param {NonNullable<SeenFiche["body"]>} was @param {NonNullable<SeenFiche["body"]>} next
 */
function bodyChanges(was, next) {
  const now = [], gone = [];
  if (was.cm !== next.cm) (next.cm ? now : gone).push(next.cm ? `ta taille (${next.cm} cm)` : "ta taille");
  if (was.year !== next.year) (next.year ? now : gone).push(next.year ? `ton année de naissance (${next.year})` : "ton année de naissance");
  if (was.sex !== next.sex) (next.sex ? now : gone).push(next.sex ? `ton sexe (${next.sex === "F" ? "femme" : "homme"})` : "ton sexe");
  return [now.length ? `ta fiche indique ${joinFr(now)}` : "", gone.length ? `ta fiche n'indique plus ${joinFr(gone)}` : ""].filter(Boolean).join(" ; ");
}

/** Fiche corrigée plusieurs fois à la suite (30 min, rien d'autre dans le fil) : un seul mot, de la première à la dernière. */
const MERGE_MS = 30 * 60000;
/**
 * Pose ce mot dans le fil après un changement de fiche ; revenu à la fiche de départ, plus rien n'est dit.
 * @param {World} w monde après le changement @param {Client} was l'élève avant @param {number} now @returns {World}
 */
export function tellFiche(w, was, now) {
  const c = clientOf(w, was.id);
  if (!c || !w.coach || c.status === "termine") return w;
  const last = arr(w.messages).filter(m => m && m.clientId === c.id).pop();
  const prev = last && last.kind === "evenement" && last.fiche && now - last.at >= 0 && now - last.at <= MERGE_MS ? last : null;
  const from = prev && prev.fiche ? prev.fiche : seenOf(was), text = ficheText(from, seenOf(c), w.coach.firstName || "Ton coach");
  if (prev ? prev.text === text : !text) return w;
  const n = prev ? { ...w, messages: w.messages.filter(m => m !== prev) } : w;
  return text ? addMessage(n, { clientId: c.id, from: "app", at: now, kind: "evenement", text, fiche: from }, now) : n;
}

/** Indice de masse corporelle sous lequel l'app n'affiche jamais de poids visé (repère de l'OMS chez l'adulte). */
const MIN_BMI = 18.5;
/**
 * Plus petit poids visé que l'app accepte d'afficher à un élève, au demi-kilo : jamais sous le poids de santé pour sa
 * taille quand elle est connue ; 40 kg sinon. Un repère fixe, pour ne jamais pousser quelqu'un trop bas.
 * @param {Client|null|undefined} c
 */
export function minTargetKg(c) {
  const cm = c && c.heightCm;
  return isNum(cm) && cm >= 100 && cm <= 250 ? Math.ceil(MIN_BMI * (cm / 100) ** 2 * 2) / 2 : 40;
}
