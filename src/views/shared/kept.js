// @ts-check
/* Ce qui est rangé sur cet appareil : espaces enregistrés, nom et couleur de la démo, dernier espace ouvert, élève arrivé par un lien,
   espace solo. Léger exprès : l'accueil n'a besoin que de ça (ni le moteur, ni la démo), et s'ouvre avant le reste (ui/lazy.js).
   spaces.js le réexporte : les écrans des espaces importent de là. */
import { store, logError, repair } from "../../lib/store.js";
import { idbKeys, idbReadWorld, isUnavailable } from "../../lib/idb.js";
import { LS_PREFIX } from "../../config.js";
import { clean } from "../../lib/format.js";
import { cleanPhone } from "../../lib/phone.js";
import { isHex } from "../../ui/theme.js";
import { soloSessions } from "../../engine/solo-count.js";

/** @typedef {import("../../lib/types.js").World} World */
/** `phone` : son numéro, s'il l'a donné (jamais celui de Léa). @typedef {{ firstName: string, lastName: string, color: string, phone?: string }} DemoProfile */

const PROFILE_KEY = `${LS_PREFIX}demo-profile`;
const SOLO_ACCENT_KEY = `${LS_PREFIX}solo-accent`;
const LAST_SPACE_KEY = `${LS_PREFIX}last-space`;
/** Espaces dont on retient le dernier ouvert (reprise à la réouverture de l'app, ED-02). */
const SPACES = ["coach", "eleve", "solo", "presentation", "pro", "suivi"];

/** Retient le dernier espace ouvert sur cet appareil. @param {string} seg */
export function rememberSpace(seg) {
  if (!SPACES.includes(seg)) return;
  try { if (localStorage.getItem(LAST_SPACE_KEY) !== seg) localStorage.setItem(LAST_SPACE_KEY, seg); } catch { /* rien */ }
}
/** Dernier espace ouvert sur cet appareil (« » si aucun). @returns {string} */
export function lastSpace() {
  try { const v = localStorage.getItem(LAST_SPACE_KEY) || ""; return SPACES.includes(v) ? v : ""; } catch { return ""; }
}

/** Les vrais espaces de cet appareil, en deux mots, pour que l'accueil les nomme sans les ouvrir. `name` : la personne ; `coach` : le sien. @typedef {{ name: string, coach?: string }} RealHint */
const REAL_KEY = `${LS_PREFIX}espaces`;
/** @returns {{ pro?: RealHint, suivi?: RealHint }} */
export function realHints() {
  try {
    const v = JSON.parse(localStorage.getItem(REAL_KEY) || "{}"), one = (/** @type {any} */ h) => (h && typeof h === "object" ? { name: clean(h.name || "", 30), ...(h.coach ? { coach: clean(h.coach, 30) } : {}) } : undefined);
    return { ...(v.pro ? { pro: one(v.pro) } : {}), ...(v.suivi ? { suivi: one(v.suivi) } : {}) };
  } catch { return {}; }
}
/** @param {'pro'|'suivi'} ns @param {RealHint|null} hint null : cet espace n'est plus sur cet appareil */
export function noteReal(ns, hint) {
  try {
    const was = localStorage.getItem(REAL_KEY) || "{}", next = JSON.stringify({ ...realHints(), [ns]: hint || undefined });
    if (next !== was) localStorage.setItem(REAL_KEY, next);
  } catch { /* rien */ }
}

/** Nom, couleur et numéro choisis pour la démo (ou null : Léa Martin). @returns {DemoProfile|null} */
export function demoProfile() {
  try {
    const v = JSON.parse(localStorage.getItem(PROFILE_KEY) || "null");
    if (v && typeof v === "object" && typeof v.firstName === "string" && v.firstName.trim()) {
      const phone = cleanPhone(v.phone);
      return { firstName: clean(v.firstName, 30), lastName: clean(v.lastName || "", 30), color: isHex(v.color) ? v.color : "", ...(phone ? { phone } : {}) };
    }
  } catch { /* valeur illisible : on l'ignore */ }
  return null;
}
/** @param {DemoProfile|null} p */
export function saveDemoProfile(p) {
  try { if (p) localStorage.setItem(PROFILE_KEY, JSON.stringify(p)); else localStorage.removeItem(PROFILE_KEY); } catch { /* rien */ }
}
export function soloAccent() { try { const c = localStorage.getItem(SOLO_ACCENT_KEY); return isHex(c) ? /** @type {string} */ (c) : ""; } catch { return ""; } }
/** @param {string} c */
export function saveSoloAccent(c) { try { if (isHex(c)) localStorage.setItem(SOLO_ACCENT_KEY, c); } catch { /* rien */ } }
/** Oublie la couleur choisie en solo. */
export function clearSoloAccent() { try { localStorage.removeItem(SOLO_ACCENT_KEY); } catch { /* rien */ } }
/** Efface tout le mode solo de cet appareil : monde, fichiers (vocaux, photos) et couleur. */
export async function wipeSolo() {
  await store.wipe("solo");
  clearSoloAccent();
}

/**
 * Espaces rangés sur cet appareil (« demo », « solo », « pro » : vrai coach, « suivi » : vrai élève). Navigateur qui n'enregistre rien (navigation privée :
 * `isUnavailable`) : aucun, rien ne peut y être caché. Rejette si le stockage n'a pas répondu : ce n'est PAS une absence,
 * l'appelant ne crée ni n'efface rien à la place (il le dit et propose de réessayer).
 * @returns {Promise<string[]>}
 */
export async function storedSpaces() {
  try {
    return (/** @type {any[]} */ (await idbKeys("worlds")) || []).filter(k => typeof k === "string");
  } catch (e) {
    if (isUnavailable(e)) return [];
    throw e;
  }
}
/**
 * Élève arrivé par un lien sur CET appareil (monde `inv-…`) : son prénom et celui de son coach, pour que l'accueil le
 * ramène dans son app (ED-02). null sinon, et aussi si le stockage ne répond pas (l'accueil reste alors tel quel).
 * @returns {Promise<{ student: string, coach: string }|null>}
 */
export async function linkStudent() {
  try {
    const r = await idbReadWorld("demo");
    const w = /** @type {World|undefined} */ (r && r.world);
    if (!w || !linkWorld(w)) return null;
    const id = w.me && typeof w.me.clientId === "string" ? w.me.clientId : "";
    const c = w.clients.find(x => x && x.id === id) || w.clients.find(x => x && typeof x.id === "string" && x.id.startsWith("inv-"));
    return { student: clean(c && c.firstName || "", 30), coach: clean(w.coach && w.coach.firstName || "", 30) };
  } catch (e) {
    if (!isUnavailable(e)) logError("accueil-lien", e);
    return null;
  }
}
/** Une démo existe-t-elle déjà sur cet appareil ? Rejette si le stockage n'a pas répondu (`storedSpaces`). */
export async function hasDemo() { return (await storedSpaces()).includes("demo"); }
/** Le suivi ouvert est-il celui de la personne qui tient ce téléphone (un vrai suivi, ou une démo arrivée par un lien), et pas un élève fictif ? @param {World|null|undefined} w */
export const ownFollowUp = w => !!w && (w.ns === "suivi" || (w.ns === "demo" && typeof w.me?.clientId === "string" && w.me.clientId.startsWith("inv-")));
/**
 * Espace solo né de la démo (« Arrêter mon suivi » essayé avec Julie) : ses séances sont fictives, on ne les fait jamais passer pour
 * de vraies (E5-04). Celui d'une personne a l'élève « moi » (son accueil), « inv-… » (démo reçue par un lien), ou la marque `real`
 * (après un vrai suivi). @param {World|null|undefined} w
 */
export function isTrialSolo(w) {
  const id = w && w.ns === "solo" ? w.me?.clientId || w.clients[0]?.id || "" : "";
  return !!id && id !== "moi" && !id.startsWith("inv-") && !(w && w.real);
}
/** Espace solo rangé ici. `trial` : un essai né de la démo ; `sessions` : séances de son historique. @typedef {{ trial: boolean, sessions: number }} SoloKept */
/** @param {any} raw @returns {World|null} */
export const soloOf = raw => { const w = raw ? repair(raw, "solo") : null; return w && w.clients.length ? w : null; };
/**
 * L'espace solo rangé sur cet appareil (null : aucun). Rejette si le stockage n'a pas répondu (`storedSpaces`).
 * @returns {Promise<SoloKept|null>}
 */
export async function soloSpace() {
  try {
    const w = soloOf((await idbReadWorld("solo")).world);
    return w ? { trial: isTrialSolo(w), sessions: soloSessions(w) } : null;
  } catch (e) {
    if (isUnavailable(e)) return null;
    throw e;
  }
}

/**
 * Monde d'un élève arrivé par un lien sur CET appareil (élève `inv-…`, monde fabriqué par invite-link.js), même si le
 * menu de démo affiche un autre élève : c'est son app, jamais remplacée sans lui. La démo du coach n'a pas d'`inv-…`
 * (ses invités ont des identifiants `cli_…`).
 * @param {World} w
 */
export function linkWorld(w) {
  return !!w && Array.isArray(w.clients) && w.clients.some(c => c && typeof c.id === "string" && c.id.startsWith("inv-"));
}

/**
 * Porte « Je m'entraîne sans coach ». Un espace d'essai né de la démo (`isTrialSolo`) n'est à personne : on le dit, il s'efface, et
 * l'accueil s'ouvre pour de vrai. Un vrai espace s'ouvre tel quel. Rejette si l'effacement échoue (rien n'est parti).
 * @param {(o: { title: string, text: string, confirmLabel: string, cancelLabel: string }) => Promise<boolean>} confirm
 * @returns {Promise<boolean>} false : la personne reste où elle est
 */
export async function soloDoor(confirm) {
  /** @type {SoloKept|null} */
  let space = null;
  try { space = await soloSpace(); } catch (e) { logError("porte-solo", e); } // le stockage ne répond pas : l'espace le dira lui-même
  if (!space || !space.trial) return true;
  const ok = await confirm({ title: "Commencer pour de vrai ?", confirmLabel: "Commencer", cancelLabel: "Pas maintenant",
    text: "L'espace solo de ce téléphone est un essai né de la démo : ses séances sont fictives. Il s'efface, et tu choisis ton objectif et ton programme." });
  if (!ok) return false;
  await wipeSolo();
  return true;
}
/** Espaces affichés, à relire sur demande. @type {Set<(ns: string) => void>} */
export const shown = new Set();
/** L'espace affiché vient d'être effacé : son écran repart de ce qui est rangé (en solo : l'accueil). @param {import("../../lib/types.js").Ns} ns */
export const reopen = ns => { for (const fn of [...shown]) fn(ns); };
