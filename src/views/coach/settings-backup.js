// @ts-check
/* Moi › Données (coach) : sauvegarde complète à restaurer (fichier JSON marqué « elan1-coach »), relecture stricte
   avant de remplacer quoi que ce soit (un ancien « Exporter mes données » se relit aussi), et dossier lisible d'un
   élève (texte simple, qui s'ouvre partout : fin de suivi, demande d'accès). Le dossier ne montre que ce que l'élève
   partage, et jamais les notes privées du coach. Fonctions pures. */
import { repair } from "../../lib/store.js";
import { APP_NAME, VERSION } from "../../config.js";
import { dayKey, fmtDuration, fmtTime, fmtClock, isKey } from "../../lib/dates.js";
import { eur, kg, plural, cleanText } from "../../lib/format.js";
import { deNom } from "../../lib/elision.js";
import { slug, frDate, paymentsOf, statusOf, paidDayOf, PAY_METHOD_LABEL } from "./activity-data.js";
import { activeMinutes } from "../../engine/session.js";
import { coachDays } from "../../engine/shared.js";
import { countsForAgenda, rulesOf, twinOf, visitsOf, written } from "../../engine/util.js";
import { painListOf } from "../../engine/readiness.js";
import { painWord } from "../../engine/week-said.js";
import { cmTxt } from "../../engine/measures.js";
import { MEASURES } from "../../domain/measures.js";
import { zoneLabel } from "../../domain/zones.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */

export const COACH_BACKUP_FORMAT = "elan1-coach";
/** Taille maximale d'un fichier de sauvegarde accepté (octets). */
export const MAX_COACH_BACKUP_BYTES = 40 * 1024 * 1024;
const ID_RE = /^[A-Za-z0-9_.:-]{1,80}$/;
/** @param {unknown} v */
const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);

/** `sauvegarde-coach-elan-AAAA-MM-JJ.json` @param {number} now @param {string} tz */
export const coachBackupName = (now, tz) => `sauvegarde-coach-${slug(APP_NAME)}-${dayKey(now, tz)}.json`;

/** Sauvegarde complète : le monde tel quel, dans une enveloppe qui dit ce qu'il est. @param {World} w @param {number} now */
export function coachBackup(w, now) {
  return { format: COACH_BACKUP_FORMAT, app: APP_NAME, version: VERSION, exporteLe: new Date(now).toISOString(), world: w };
}

/**
 * Relit une sauvegarde de coach. Validation stricte : la moindre incohérence refuse le fichier (rien n'est remplacé).
 * Accepte aussi l'ancien export (le monde seul, sans enveloppe).
 * @param {unknown} raw objet issu de JSON.parse
 * @returns {{ ok: true, world: World, savedAt: string, clients: number, messages: number, payments: number }
 *   | { ok: false, why: string }}
 */
export function validateCoachBackup(raw) {
  const no = (/** @type {string} */ why) => /** @type {{ok: false, why: string}} */ ({ ok: false, why });
  if (!isObj(raw)) return no(`Ce fichier n'est pas une sauvegarde ${APP_NAME}.`);
  const r = /** @type {any} */ (raw);
  if (r.format === "elan1-solo") return no("Ce fichier est une sauvegarde du mode « Je m'entraîne sans coach » : elle se restaure depuis l'espace élève.");
  if (r.format === "elan1-mes-donnees") return no("Ce fichier est l'export « Mes données » d'une seule personne : il ne peut pas être restauré ici.");
  const legacy = r.format === undefined && r.v === 1 && isObj(r.coach);
  if (!legacy && (r.format !== COACH_BACKUP_FORMAT || !isObj(r.world))) return no(`Ce fichier n'est pas une sauvegarde ${APP_NAME}.`);
  const w = legacy ? r : r.world;
  if (w.v !== 1) return no("Cette sauvegarde vient d'une autre version de l'app : elle ne peut pas être restaurée.");
  if (w.ns !== "demo") return no("Cette sauvegarde ne vient pas de l'espace coach.");
  if (!isObj(w.coach) || typeof w.coach.firstName !== "string") return no("Sauvegarde abîmée : ton profil de coach manque.");
  if (!Array.isArray(w.clients) || w.clients.length > 1000) return no("Sauvegarde abîmée : la liste des suivis est illisible.");
  for (const c of w.clients) {
    if (!isObj(c) || typeof c.id !== "string" || !ID_RE.test(c.id) || typeof c.firstName !== "string" || c.firstName.length > 80) return no("Sauvegarde abîmée : une fiche est illisible.");
    if (c.billing !== undefined && c.billing !== null && (!isObj(c.billing) || (c.billing.payments !== undefined && !Array.isArray(c.billing.payments)))) return no("Sauvegarde abîmée : des paiements sont illisibles.");
  }
  if (!Array.isArray(w.programs) || w.programs.length > 5000) return no("Sauvegarde abîmée : les programmes sont illisibles.");
  for (const p of w.programs) if (!isObj(p) || typeof p.id !== "string" || !Array.isArray(p.sessions)) return no("Sauvegarde abîmée : un programme est illisible.");
  if (!isObj(w.days)) return no("Sauvegarde abîmée : les journées sont illisibles.");
  for (const byDay of Object.values(w.days)) if (!isObj(byDay)) return no("Sauvegarde abîmée : une journée est illisible.");
  for (const key of ["messages", "checkins", "decisions"]) if (w[key] !== undefined && (!Array.isArray(w[key]) || w[key].length > 200000)) return no("Sauvegarde abîmée : une liste est illisible.");
  if (w.cards !== undefined && !isObj(w.cards)) return no("Sauvegarde abîmée : la file « Aujourd'hui » est illisible.");
  const world = repair(w, "demo");
  const messages = world.messages.filter(m => m.from === "coach" || m.from === "eleve").length;
  const payments = world.clients.reduce((n, c) => n + paymentsOf(c).length, 0);
  const savedAt = !legacy && typeof r.exporteLe === "string" && /^\d{4}-\d{2}-\d{2}T/.test(r.exporteLe) ? r.exporteLe.slice(0, 10) : "";
  return { ok: true, world, savedAt: isKey(savedAt) ? savedAt : "", clients: world.clients.length, messages, payments };
}

/** « 18 élèves, 1 240 messages, 214 paiements » @param {{ clients: number, messages: number, payments: number }} r @param {string} [word] */
export function backupCounts(r, word = "élève") {
  return `${plural(r.clients, word)}, ${plural(r.messages, "message")}, ${plural(r.payments, "paiement")}`;
}

/** `dossier-julie-martin-AAAA-MM-JJ.txt` @param {Client} c @param {number} now @param {string} tz */
export const dossierName = (c, now, tz) => `dossier-${slug(`${c.firstName || ""} ${c.lastName || ""}`)}-${dayKey(now, tz)}.txt`;

const STATUS = { actif: "Suivi en cours", en_pause: "Suivi en pause", termine: "Suivi terminé" };
const FORMAT = { distance: "À distance", presentiel: "En présentiel", hybride: "Hybride" };
const PAY = { paye: "Payé", en_attente: "En attente", en_retard: "En retard" };

/**
 * Dossier lisible d'un élève (texte brut, une rubrique par partie). Respecte ce que l'élève partage : forme, poids et
 * mesures seulement s'il les partage ; jamais ses réponses santé détaillées, ni les notes privées du coach.
 * @param {World} w @param {string} clientId @param {number} now @returns {string} "" si l'élève est inconnu
 */
export function clientDossier(w, clientId, now) {
  const c = (w.clients || []).find(x => x && x.id === clientId);
  if (!c) return "";
  const tz = c.timezone || "Europe/Paris";
  const consent = c.consent || /** @type {any} */ ({});
  const coach = w.coach ? `${w.coach.firstName || ""} ${w.coach.lastName || ""}`.trim() : "";
  const name = `${c.firstName || ""} ${c.lastName || ""}`.trim() || "Élève";
  const when = (/** @type {number} */ t) => `${frDate(dayKey(t, tz))} à ${fmtTime(t, tz)}`;
  /** @type {string[]} */
  const out = [];
  const head = (/** @type {string} */ t) => { out.push("", t.toUpperCase(), "-".repeat(t.length)); };
  out.push(`Dossier ${deNom(name)}`);
  out.push(`Préparé le ${frDate(dayKey(now, tz))}${coach ? ` par ${coach}` : ""}, avec ${APP_NAME}.`);
  out.push("Ce dossier reprend ce qui est partagé avec le coach. Les notes privées du coach n'y sont pas.");

  head("Profil");
  out.push(`Prénom et nom : ${name}`);
  if (c.goal && c.goal.label) out.push(`Objectif : ${c.goal.label}`);
  if (isKey(c.since)) out.push(`Suivi depuis le : ${frDate(c.since)}`);
  if (c.format && FORMAT[c.format]) out.push(`Format : ${FORMAT[c.format]}`);
  const status = STATUS[c.status || "actif"] || STATUS.actif;
  const end = c.status === "termine" && Number.isFinite(c.endedAt) ? ` le ${frDate(dayKey(/** @type {number} */ (c.endedAt), tz))}` : "";
  const pause = c.status === "en_pause" && isKey(c.pausedUntil) ? `, reprise prévue le ${frDate(/** @type {string} */ (c.pausedUntil))}` : "";
  out.push(`Statut : ${status}${end}${pause}`);

  const prog = (w.programs || []).find(p => p && p.id === c.programId);
  // Sans les jours où un programme assigné par erreur avait remplacé celui-ci (engine/detour.js).
  const past = (Array.isArray(c.pastPrograms) ? c.pastPrograms : []).filter(x => x && !x.idle && x.from <= x.to);
  if (prog || past.length) {
    head("Programmes");
    if (prog) out.push(`En cours : ${prog.name}`);
    for (const pp of past) {
      const p = (w.programs || []).find(x => x && x.id === pp.programId);
      if (p) out.push(`Avant : ${p.name} (du ${frDate(pp.from)} au ${frDate(pp.to)})`);
    }
  }

  // Seulement ce que l'élève partage : ni un domaine coupé, ni une période restée privée (engine/shared.js).
  const days = coachDays(c, (w.days && w.days[c.id]) || {});
  const keys = Object.keys(days).filter(isKey).sort();
  /** @type {string[]} */
  const done = [];
  for (const k of keys) {
    for (const l of visitsOf(days[k])) { // notée des deux côtés : une seule fois (RC1-14)
      // Le même compte que partout (VE-13) : une séance arrêtée avec des séries a été faite, et c'est dit.
      if (!l || !countsForAgenda(l) || (l.status === "en_cours" && k === dayKey(now, tz))) continue;
      // Temps actif (pauses de plus de 20 min exclues) : une séance laissée ouverte la nuit ne dure pas « 9 h ».
      const min = Number.isFinite(l.endedAt) && Number.isFinite(l.startedAt) ? activeMinutes(l) || 0 : 0;
      const bits = [min ? `${min} min` : "", Number.isFinite(l.rpe) ? `effort ${l.rpe}/10` : "", l.by === "coach" || twinOf(days[k], l) ? "avec le coach" : "", l.status !== "faite" ? "arrêtée avant la fin" : ""].filter(Boolean);
      done.push(`${frDate(k)} : ${l.name || "Séance"}${bits.length ? ` (${bits.join(", ")})` : ""}`);
    }
  }
  head(`Séances faites (${done.length})`);
  out.push(...(done.length ? done : ["Aucune séance notée."]));

  if (consent.corps !== false) {
    const weights = keys.filter(k => days[k].weight && Number.isFinite(days[k].weight?.kg)).map(k => `${frDate(k)} : ${kg(/** @type {any} */ (days[k].weight).kg)}`);
    if (weights.length) { head("Poids"); out.push(...weights); }
    const tape = keys.flatMap(k => { const l = MEASURES.flatMap(m => { const v = (days[k].measures || {})[m.id]; return v && Number.isFinite(v.cm) ? [`${m.low} ${cmTxt(v.cm)}`] : []; }); return l.length ? [`${frDate(k)} : ${l.join(", ")}`] : []; });
    if (tape.length) { head("Mensurations"); out.push(...tape); }
  }
  if (consent.forme !== false) {
    const limit = rulesOf(w, c.id).painThreshold;
    const forms = keys.filter(k => days[k].readiness).map(k => {
      const r = /** @type {any} */ (days[k].readiness);
      const bits = [r.sleep ? `nuit ${["", "mauvaise", "correcte", "bonne"][r.sleep] || ""}` : "", Number.isFinite(r.sleepH) ? `sommeil ${fmtDuration(r.sleepH * 60)}` : "", r.energy ? `énergie ${["", "basse", "moyenne", "bonne"][r.energy] || ""}` : "",
        ...painListOf(r).map(p => `${painWord(p, limit)} ${p.score}/10 (${zoneLabel(p.zone).toLowerCase()})`)].filter(Boolean); // une par zone (VE-04)
      return bits.length ? `${frDate(k)} : ${bits.join(", ")}` : "";
    }).filter(Boolean);
    if (forms.length) { head("Forme du jour"); out.push(...forms); }
  }

  const checkins = (w.checkins || []).filter(k => k && k.clientId === c.id && isKey(k.week)).sort((a, b) => a.week.localeCompare(b.week));
  if (checkins.length) {
    head(`Bilans (${checkins.length})`);
    for (const k of checkins) {
      const a = k.answers;
      out.push(`Semaine du ${frDate(k.week)} : ${a ? "rempli" : "pas rempli"}${k.status === "valide" ? ", relu par le coach" : k.status === "archive" ? ", archivé sans réponse" : ""}`);
      if (a && a.win) out.push(`  Réussite : ${cleanText(a.win, 600).replace(/\n+/g, " ")}`);
      if (a && a.hard) out.push(`  Difficulté : ${cleanText(a.hard, 600).replace(/\n+/g, " ")}`);
      if (k.reply && k.reply.text) out.push(`  Réponse du coach : ${cleanText(k.reply.text, 1200).replace(/\n+/g, " ")}`);
    }
  }

  const msgs = (w.messages || []).filter(m => m && m.clientId === c.id && (m.from === "coach" || m.from === "eleve") && m.kind !== "reaction" && Number.isFinite(m.at) && written(m.at, now))
    .sort((a, b) => a.at - b.at);
  head(`Messages (${msgs.length})`);
  if (!msgs.length) out.push("Aucun message.");
  for (const m of msgs) {
    const who = m.from === "coach" ? (w.coach && w.coach.firstName) || "Coach" : c.firstName || "Élève";
    const body = m.kind === "vocal" ? `note vocale${Number.isFinite(m.sec) ? ` de ${fmtClock(/** @type {number} */ (m.sec))}` : ""}${m.text ? ` : ${cleanText(m.text, 2000).replace(/\n+/g, " ")}` : ""}`
      : `${m.kind === "photo" ? `photo${m.text ? " : " : ""}` : ""}${cleanText(m.text || "", 4000).replace(/\n+/g, " ")}`;
    out.push(`${when(m.at)} · ${who} : ${body}`);
  }

  const pays = paymentsOf(c).slice().sort((a, b) => a.date.localeCompare(b.date));
  if (pays.length) {
    head("Paiements");
    const today = dayKey(now, tz);
    for (const p of pays) {
      const st = statusOf(p, today);
      const paid = st === "paye" ? ` le ${frDate(paidDayOf(p))}${p.method && PAY_METHOD_LABEL[p.method] ? `, ${PAY_METHOD_LABEL[p.method].toLowerCase()}` : ""}` : "";
      out.push(`${frDate(p.date)} : ${p.label || "Paiement"}, ${eur(p.amount).replace(/\u00a0/g, " ")}, ${PAY[st]}${paid}`);
    }
  }
  out.push("", `${APP_NAME} · version ${VERSION}`);
  return out.join("\n") + "\n";
}
