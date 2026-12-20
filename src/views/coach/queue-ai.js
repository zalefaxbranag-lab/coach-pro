// @ts-check
/* Ton copilote, côté coach : brouillons (repondre, relancer, feliciter, bilan) et résumé de bilan, par le relais IA,
   avec repli local étiqueté (« modèle », « résumé automatique »). On n'envoie que le strict nécessaire
   (src/ai/README.md §2) : prénoms, faits que l'élève partage, derniers messages. Jamais : nom de famille, âge,
   questionnaire santé, cycle, photos, notes privées, forfait ou paiements, identifiants. */
import { useState, useRef, useEffect } from "../../lib/html.js";
import { detectDangerIn, freeTexts, COACH_DANGER_NOTE } from "../../ai/safety.js";
import { clientOf, daysOf, programFor, todayOf, metrics, agendaFor, dayWord } from "../../engine/index.js";
import { getExercise } from "../../domain/exercises.js";
import { zoneLabel } from "../../domain/zones.js";
import { mondayOf } from "../../lib/dates.js";
import { kg as fmtKg, num, signed } from "../../lib/format.js";
import { trimFacts, cut } from "./queue-logic.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Card} Card */
/** @typedef {{ coachFirstName: string, clientFirstName: string, facts: string[], lastMessages: {from:'coach'|'eleve', text:string}[] }} BrouillonCtx */

export { COACH_DANGER_NOTE };

/* Le relais et les replis sont chargés à la demande : un souci de chargement ne casse jamais l'écran. */
/** @type {Promise<any>|null} */
let relayP = null;
/** @type {Promise<any>|null} */
let fallbackP = null;
const loadRelay = () => relayP || (relayP = import("../../ai/relay.js").catch(() => null));
const loadFallback = () => fallbackP || (fallbackP = import("../../ai/fallback.js").catch(() => null));

/** Nom lisible d'un exercice. @param {string} id */
export const exName = id => (getExercise(id) || { name: "" }).name || "exercice";

/**
 * Derniers messages écrits du fil (8 au plus), pour le copilote.
 * @param {World} w @param {string} clientId @param {number} now
 * @returns {{from:'coach'|'eleve', text:string}[]}
 */
export function lastMessagesFor(w, clientId, now) {
  const list = (Array.isArray(w.messages) ? w.messages : [])
    .filter(m => m && m.clientId === clientId && (m.from === "coach" || m.from === "eleve") && m.at <= now && typeof m.text === "string" && m.text.trim() && m.kind !== "reaction")
    .sort((a, b) => a.at - b.at)
    .slice(-8);
  return list.map(m => ({ from: /** @type {'coach'|'eleve'} */ (m.from), text: cut(m.text, 600) }));
}

/**
 * Faits que l'élève partage avec son coach, en phrases courtes (12 au plus).
 * @param {World} w @param {string} clientId @param {number} now @param {Card|null} [card]
 * @returns {string[]}
 */
export function copilotFacts(w, clientId, now, card) {
  const c = clientOf(w, clientId);
  if (!c) return [];
  const consent = c.consent || /** @type {any} */ ({});
  const facts = [];
  if (card && card.type !== "activite" && !(card.ref && card.ref.kind === "sante")) {
    facts.push(card.title);
    if (card.type !== "question") facts.push(card.why);
  }
  if (c.goal && c.goal.label) facts.push(`objectif : ${c.goal.label}`);
  const ag = agendaFor(w, clientId, now);
  const today = todayOf(c, now);
  if (ag) {
    const t = ag.today;
    if (t.kind === "seance" && t.inProgress) facts.push(`en séance en ce moment : ${t.name || "séance"}`);
    else if (t.kind === "seance") facts.push(`séance prévue aujourd'hui : ${t.name || "séance"}`);
    else if (t.kind === "faite" && !t.abandoned) facts.push(`séance faite aujourd'hui : ${t.name || "séance"}`);
    else if (!t.paused) facts.push("repos aujourd'hui");
    const past = ag.days.filter(d => d.date < today && d.status === "faite");
    const last = past[past.length - 1];
    if (last) facts.push(`dernière séance faite ${dayWord(last.date, today)} : ${last.name || "séance"}`);
    if (ag.next) facts.push(`prochaine séance ${dayWord(ag.next.date, today)} : ${ag.next.name}`);
  }
  const program = programFor(w, clientId);
  const m = metrics(c, daysOf(w, clientId), mondayOf(today), today, { program, today, viewer: "coach", names: exName });
  if (m.planned > 0) facts.push(`cette semaine : ${m.done} ${m.done > 1 ? "séances faites" : "séance faite"} sur ${m.planned} prévues`);
  for (const p of m.prs.slice(-2)) facts.push(`record ${p.name.toLowerCase()} : ${[p.kg ? fmtKg(p.kg) : "", p.reps ? `${p.reps} répétitions` : ""].filter(Boolean).join(", ")}`);
  if (consent.forme !== false) {
    if (Number.isFinite(m.readinessAvg)) facts.push(`forme moyenne de la semaine : ${num(/** @type {number} */ (m.readinessAvg), 1)} sur 3`);
    const pain = m.pains[m.pains.length - 1];
    if (pain) facts.push(`gêne signalée : ${zoneLabel(pain.zone).toLowerCase()}, ${pain.score} sur 10, ${dayWord(pain.date, today)}`);
  }
  if (consent.corps !== false && Number.isFinite(m.weightAvg)) {
    const d = Number.isFinite(m.weightPrevAvg) ? /** @type {number} */ (m.weightAvg) - /** @type {number} */ (m.weightPrevAvg) : null;
    facts.push(`poids moyen sur 7 jours : ${fmtKg(Math.round(/** @type {number} */ (m.weightAvg) * 10) / 10)}${d !== null ? ` (${signed(Math.round(d * 10) / 10)} kg en une semaine)` : ""}`);
  }
  return trimFacts(facts);
}

/**
 * Contexte du brouillon (prénoms, faits, derniers messages).
 * @param {World} w @param {string} clientId @param {number} now @param {Card|null} [card] @param {string[]} [extra]
 * @returns {BrouillonCtx}
 */
export function brouillonCtx(w, clientId, now, card, extra) {
  const c = clientOf(w, clientId);
  return {
    coachFirstName: (w.coach && w.coach.firstName) || "",
    clientFirstName: (c && c.firstName) || "",
    facts: trimFacts([...(Array.isArray(extra) ? extra : []), ...copilotFacts(w, clientId, now, card)]),
    lastMessages: lastMessagesFor(w, clientId, now),
  };
}

/** Signal grave dans les textes de l'élève d'une demande ? (même contrôle que le relais) @param {string} fn @param {any} input */
export const dangerIn = (fn, input) => detectDangerIn(freeTexts(fn, input));

/**
 * @typedef {{ status:'idle'|'loading'|'done'|'fallback'|'danger', text:string, note:string }} CopilotState
 */

/**
 * Appel du copilote, annulable. `local` donne le repli (texte) quand l'IA ne répond pas.
 * @returns {{ st: CopilotState, run: (fn: 'brouillon'|'resume_bilan', input: any, local: (F: any) => string) => Promise<void>, cancel: () => void }}
 */
export function useCopilot() {
  const [st, setSt] = useState(/** @type {CopilotState} */ ({ status: "idle", text: "", note: "" }));
  const ac = useRef(/** @type {AbortController|null} */ (null));
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; ac.current?.abort(); }; }, []);
  /** @param {CopilotState} s */
  const set = s => { if (alive.current) setSt(s); };

  /** @param {'brouillon'|'resume_bilan'} fn @param {any} input @param {(F: any) => string} local */
  const run = async (fn, input, local) => {
    if (dangerIn(fn, input)) { set({ status: "danger", text: "", note: COACH_DANGER_NOTE }); return; }
    ac.current?.abort();
    const ctl = new AbortController();
    ac.current = ctl;
    set({ status: "loading", text: "", note: "" });
    const R = await loadRelay();
    /** @type {any} */
    let r = null;
    if (R && typeof R.callAI === "function") {
      try { r = await R.callAI(fn, input, { signal: ctl.signal }); } catch { r = null; }
    }
    if (ac.current !== ctl) return; // une autre demande a pris la main
    if (ctl.signal.aborted || (r && !r.ok && r.error && r.error.aborted)) { set({ status: "idle", text: "", note: "" }); return; }
    ac.current = null;
    if (r && r.ok && r.result && r.result.danger) { set({ status: "danger", text: "", note: COACH_DANGER_NOTE }); return; }
    if (r && r.ok && r.result && typeof r.result.text === "string" && r.result.text.trim()) { set({ status: "done", text: r.result.text.trim(), note: "" }); return; }
    // Côté coach, l'IA s'appelle « ton copilote », y compris dans les messages du relais.
    const note = (r && !r.ok && r.error && typeof r.error.message === "string" && r.error.message
      ? r.error.message : "Ton copilote n'est pas disponible pour le moment.").replace(/^l['’]assistant IA/i, "Ton copilote").replace(/\bl['’]assistant IA\b/gi, "ton copilote");
    const F = await loadFallback();
    let text = "";
    try { text = local(F) || ""; } catch { text = ""; }
    set({ status: "fallback", text, note });
  };
  const cancel = () => { const c = ac.current; ac.current = null; c?.abort(); set({ status: "idle", text: "", note: "" }); };
  return { st, run, cancel };
}

/** Texte d'un modèle sans émoji (règle de l'interface), espaces propres, ponctuation finale. @param {string} t */
export function plainText(t) {
  let s = String(t || "").replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, "").replace(/[ \t]{2,}/g, " ").trim();
  if (s && !/[.!?…»]$/.test(s)) s += ".";
  return s;
}

/**
 * Repli « modèle » d'un brouillon (src/ai/fallback.js), sinon le texte donné.
 * @param {any} F @param {string} intent @param {BrouillonCtx} ctx @param {string} dflt @param {number} [variant]
 */
export function templateOr(F, intent, ctx, dflt, variant = 1) {
  if (F && typeof F.templateDraft === "function") {
    try { const r = F.templateDraft(intent, ctx, variant); if (r && typeof r.text === "string" && r.text.trim()) return plainText(r.text); } catch { /* repli */ }
  }
  return dflt;
}

/** Repli « résumé automatique » d'un bilan, sinon le texte donné. @param {any} F @param {any} metricsIn @param {any} answers @param {string} first @param {string} dflt */
export function summaryOr(F, metricsIn, answers, first, dflt) {
  if (F && typeof F.autoSummary === "function") {
    try { const r = F.autoSummary(metricsIn, answers, first); if (r && typeof r.text === "string" && r.text.trim()) return r.text; } catch { /* repli */ }
  }
  return dflt;
}
