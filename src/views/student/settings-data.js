// @ts-check
/* Mes données : export lisible (RGPD, portabilité) et sauvegarde du mode solo (export / restauration avec validation
   stricte). Les fonctions de calcul sont pures ; seule `downloadJSON` touche au navigateur. */
import { repair } from "../../lib/store.js";
import { APP_NAME, VERSION } from "../../config.js";
import { dayKey } from "../../lib/dates.js";

/** @typedef {import("../../lib/types.js").World} World */

const BACKUP_FORMAT = "elan1-solo";
const EXPORT_FORMAT = "elan1-mes-donnees";
/** Taille maximale d'un fichier de sauvegarde accepté (octets). */
export const MAX_BACKUP_BYTES = 25 * 1024 * 1024;

/** « elan » (nom de l'app sans accent ni espace) pour les noms de fichiers. */
const slug = () => APP_NAME.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "app";

/** `mes-donnees-elan-AAAA-MM-JJ.json` @param {number} now @param {string} tz */
export const exportFileName = (now, tz) => `mes-donnees-${slug()}-${dayKey(now, tz)}.json`;
/** `sauvegarde-elan-AAAA-MM-JJ.json` @param {number} now @param {string} tz */
export const backupFileName = (now, tz) => `sauvegarde-${slug()}-${dayKey(now, tz)}.json`;

/**
 * Toutes MES données, lisibles : profil, programme, journées, messages, bilans, échanges avec l'assistant, reçus.
 * Jamais les notes privées du coach, ses étiquettes ni le code d'invitation.
 * @param {World} w @param {string} clientId @param {number} now
 */
export function myDataExport(w, clientId, now) {
  const c = w.clients.find(x => x.id === clientId);
  if (!c) return null;
  const { notes, tags, invite, ...profil } = /** @type {any} */ (c);
  void notes; void tags; void invite;
  const programs = w.programs.filter(p => p.clientId === clientId);
  return {
    format: EXPORT_FORMAT,
    app: APP_NAME,
    version: VERSION,
    exporteLe: new Date(now).toISOString(),
    aSavoir: "Les photos et les notes vocales ne sont pas dans ce fichier : seuls leurs repères y figurent.",
    coach: w.coach ? { prenom: w.coach.firstName, nom: w.coach.lastName } : null,
    profil,
    programme: programs.find(p => p.id === c.programId) || null,
    anciensProgrammes: programs.filter(p => p.id !== c.programId),
    journees: (w.days && w.days[clientId]) || {},
    messages: w.messages.filter(m => m.clientId === clientId),
    bilans: w.checkins.filter(k => k.clientId === clientId),
    assistant: (w.assistant && w.assistant[clientId]) || [],
    decisions: w.decisions.filter(d => d.clientId === clientId),
  };
}

/** Sauvegarde complète du monde solo (pour la restaurer sur ce téléphone ou un autre). @param {World} w @param {number} now */
export function soloBackup(w, now) {
  return { format: BACKUP_FORMAT, app: APP_NAME, version: VERSION, exporteLe: new Date(now).toISOString(), world: w };
}

const ID_RE = /^[A-Za-z0-9_.:-]{1,80}$/;
const KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
/** @param {any} v */
const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * Relit une sauvegarde solo. Validation stricte : la moindre incohérence refuse le fichier (rien n'est remplacé).
 * @param {unknown} raw objet issu de JSON.parse
 * @returns {{ ok: true, world: World, firstName: string, days: number, sessions: number, savedAt: string }
 *   | { ok: false, why: string }}
 */
export function validateSoloBackup(raw) {
  const no = (/** @type {string} */ why) => /** @type {{ok: false, why: string}} */ ({ ok: false, why });
  if (!isObj(raw)) return no(`Ce fichier n'est pas une sauvegarde ${APP_NAME}.`);
  const r = /** @type {any} */ (raw);
  if (r.format === EXPORT_FORMAT) return no("Ce fichier est un export de tes données, pas une sauvegarde : il ne peut pas être restauré.");
  if (r.format !== BACKUP_FORMAT || !isObj(r.world)) return no(`Ce fichier n'est pas une sauvegarde ${APP_NAME}.`);
  const w = r.world;
  if (w.v !== 1 || w.ns !== "solo") return no("Cette sauvegarde ne vient pas du mode « Je m'entraîne seul ».");
  if (w.coach !== null && w.coach !== undefined) return no("Cette sauvegarde contient un coach : elle ne vient pas du mode solo.");
  const clients = w.clients;
  if (!Array.isArray(clients) || clients.length < 1 || clients.length > 3) return no("Sauvegarde incomplète : le profil manque.");
  for (const c of clients) {
    if (!isObj(c) || typeof c.id !== "string" || !ID_RE.test(c.id) || typeof c.firstName !== "string" || !c.firstName.trim() || c.firstName.length > 80) return no("Sauvegarde abîmée : un profil est illisible.");
  }
  const meId = isObj(w.me) ? w.me.clientId : null;
  const me = clients.find((/** @type {any} */ c) => c.id === meId);
  if (!me) return no("Sauvegarde abîmée : on ne sait pas à qui elle appartient.");
  if (!Array.isArray(w.programs) || w.programs.length > 500) return no("Sauvegarde abîmée : les programmes sont illisibles.");
  for (const p of w.programs) if (!isObj(p) || typeof p.id !== "string" || !ID_RE.test(p.id) || !Array.isArray(p.sessions)) return no("Sauvegarde abîmée : un programme est illisible.");
  if (me.programId && !w.programs.some((/** @type {any} */ p) => p.id === me.programId)) return no("Sauvegarde abîmée : le programme en cours manque.");
  if (!isObj(w.days)) return no("Sauvegarde abîmée : les journées sont illisibles.");
  let days = 0, sessions = 0;
  for (const [cid, byDay] of Object.entries(w.days)) {
    if (!clients.some((/** @type {any} */ c) => c.id === cid) || !isObj(byDay)) return no("Sauvegarde abîmée : des journées n'appartiennent à personne.");
    for (const [k, d] of Object.entries(/** @type {Record<string, any>} */ (byDay))) {
      if (!KEY_RE.test(k) || !isObj(d) || (d.sessions !== undefined && !Array.isArray(d.sessions))) return no("Sauvegarde abîmée : une journée est illisible.");
      if (cid === me.id) { days++; sessions += (d.sessions || []).filter((/** @type {any} */ l) => l && l.status === "faite").length; }
    }
  }
  for (const key of ["messages", "checkins", "decisions"]) if (w[key] !== undefined && (!Array.isArray(w[key]) || w[key].length > 50000)) return no("Sauvegarde abîmée : une liste est illisible.");
  if (w.assistant !== undefined && !isObj(w.assistant)) return no("Sauvegarde abîmée : les échanges avec l'assistant sont illisibles.");
  const world = repair({ ...w, coach: null, me: { clientId: me.id } }, "solo");
  const savedAt = typeof r.exporteLe === "string" && /^\d{4}-\d{2}-\d{2}T/.test(r.exporteLe) ? r.exporteLe.slice(0, 10) : "";
  return { ok: true, world, firstName: String(me.firstName).trim().slice(0, 40), days, sessions, savedAt };
}

/**
 * Télécharge « mes données » ; renvoie le nom du fichier, ou "" si l'appareil a refusé.
 * @param {World} w @param {string} clientId @param {number} now @param {string} tz
 */
export function downloadMyData(w, clientId, now, tz) {
  const data = myDataExport(w, clientId, now);
  const name = exportFileName(now, tz);
  return data && downloadJSON(data, name) ? name : "";
}

/**
 * Télécharge un objet en fichier JSON (lien temporaire, aucune donnée envoyée).
 * @param {unknown} data @param {string} filename @returns {boolean}
 */
export function downloadJSON(data, filename) {
  try {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.rel = "noopener";
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    return true;
  } catch {
    return false;
  }
}
