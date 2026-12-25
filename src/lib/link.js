// @ts-check
/* Les adresses qu'on s'envoie. Léger exprès : l'accueil et la page d'arrivée n'ont besoin que de ça.
   - le lien d'un coach :      #/rejoindre?de=Léa&k=<secret>   pour un élève ; il y revient aussi souvent qu'il veut ;
   - un lien de connexion :    #/passage?k=<secret>            pour un autre appareil de la même personne ; il ne sert qu'une fois.
   Le secret est après le « # » : le navigateur ne l'envoie à aucun serveur. */
import { clean } from "./format.js";

/** Un vrai espace, relié à d'autres téléphones (coach : « pro » ; élève : « suivi ») ? @param {unknown} ns @returns {ns is 'pro'|'suivi'} */
export const isLinked = ns => ns === "pro" || ns === "suivi";
/** Où vit l'app d'un élève, d'après son monde : un vrai suivi, sans coach, ou la démo. @param {unknown} ns */
export const studentBase = ns => (ns === "suivi" ? "/suivi" : ns === "solo" ? "/solo" : "/eleve");
/** Un secret : 128 bits, 22 caractères. */
export const SECRET_RE = /^[A-Za-z0-9_-]{22}$/;
/** Celui d'une adresse ; la ponctuation d'une phrase peut y être restée collée (« …k=abc. »). Vide s'il en manque un bout. @param {unknown} k */
export const secretIn = k => (/^[A-Za-z0-9_-]{22}(?![A-Za-z0-9_-])/.exec(String(k || "")) || [""])[0];
const FIND = /#\/(rejoindre|passage)\?([^\s"'<>]*)/;

/** @typedef {{ kind: 'coach'|'passage', secret: string, coach: string, path: string }} RealLink `path` : où l'app l'ouvre ; `coach` : son prénom, s'il est écrit */

/** L'adresse de l'app, sans rien derrière. */
const home = () => (typeof location === "undefined" ? "" : `${location.origin}${location.pathname}`);
/** @param {string} secret @param {string} coach prénom du coach @param {string} [base] */
export const coachLink = (secret, coach, base = home()) => `${base}#/rejoindre?${coach ? `de=${encodeURIComponent(clean(coach, 30))}&` : ""}k=${secret}`;
/** @param {string} secret @param {string} [base] */
export const passLink = (secret, base = home()) => `${base}#/passage?k=${secret}`;

/** Le vrai lien d'un coach (pas une invitation de la démo, qui porte `v` ou `i`). @param {Record<string, string>|undefined} params @returns {{ secret: string, coach: string }|null} */
export function realInvite(params) {
  const secret = params && !params.v && !params.i ? secretIn(params.k) : "";
  return params && secret ? { secret, coach: clean(params.de || "", 30) } : null;
}

/** Le lien au milieu d'un message collé (« Salut Nadia, voici ton app : https://… »). @param {unknown} text @returns {RealLink|null} */
export function findLink(text) {
  const m = FIND.exec(String(text || "").slice(0, 20000));
  if (!m) return null;
  /** @type {Record<string, string>} */
  const p = {};
  for (const kv of m[2].replace(/&amp;/g, "&").split("&")) {
    const i = kv.indexOf("=");
    if (i > 0) { try { p[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1)); } catch { /* morceau illisible */ } }
  }
  const secret = secretIn(p.k);
  if (m[1] === "passage") return secret ? { kind: "passage", secret, coach: "", path: `/passage?k=${secret}` } : null;
  const inv = realInvite({ ...p, k: secret });
  return inv ? { kind: "coach", ...inv, path: `/rejoindre?${inv.coach ? `de=${encodeURIComponent(inv.coach)}&` : ""}k=${inv.secret}` } : null;
}

/* ---------- Du navigateur à l'icône de l'écran d'accueil (iPhone, iPad) ----------
   L'icône s'ouvre avec sa propre mémoire, vide. Depuis iOS 17.2, elle reçoit une seule chose du navigateur : ses cookies, copiés au
   moment où on l'ajoute. Celui-ci porte un passage à usage unique vers le compte ouvert dans Safari ; l'icône s'en sert à sa première
   ouverture, et la personne est déjà chez elle. Rien d'autre n'est jamais mis en cookie. */
const COOKIE = "elan1-passage";
const DAYS7 = 604800;
const scope = () => `Path=${new URL(".", location.href).pathname}; SameSite=Strict${location.protocol === "https:" ? "; Secure" : ""}`;

/** @param {'pro'|'suivi'} ns @param {string} secret */
export function keepPass(ns, secret) { try { document.cookie = `${COOKIE}=${ns}.${secret}; Max-Age=${DAYS7}; ${scope()}`; } catch { /* cookies refusés : il reste le lien à coller */ } }
export function dropPass() { try { document.cookie = `${COOKIE}=; Max-Age=0; ${scope()}`; } catch { /* rien */ } }
/** @param {string} [jar] @returns {{ ns: 'pro'|'suivi', secret: string }|null} */
export function readPass(jar = typeof document === "undefined" ? "" : document.cookie) {
  const m = new RegExp(`(?:^|;\\s*)${COOKIE}=(pro|suivi)\\.([A-Za-z0-9_-]{22})(?:;|$)`).exec(jar || "");
  return m ? { ns: /** @type {'pro'|'suivi'} */ (m[1]), secret: m[2] } : null;
}
