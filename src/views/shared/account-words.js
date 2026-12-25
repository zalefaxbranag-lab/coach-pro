// @ts-check
/* Ce que l'app dit quand un compte ne s'ouvre pas, ou qu'une adresse est mal écrite. Sans écran : la page d'arrivée d'un élève s'en sert aussi. */
import { logError } from "../../lib/store.js";
import { APP_NAME } from "../../config.js";
import { isOffline } from "../../sync/api.js";

/** @typedef {{ field?: 'first'|'mail'|'pass'|'code', text: string, go?: { label: string, to: string } }} Trouble */
export const PASS_MIN = 8;

/** Fautes de frappe courantes d'une adresse : l'écran la propose corrigée, sinon ce compte serait introuvable. */
const DOMAINS = {
  "gmail.com": ["gmial.com", "gmai.com", "gmal.com", "gamil.com", "gmail.co", "gmail.cm", "gmail.con", "gmail.fr", "gmail.om", "gmaill.com", "gnail.com", "gmail"],
  "hotmail.com": ["hotmal.com", "hotmai.com", "hotmial.com", "hotmail.con", "hotmail.co", "homail.com", "hotmail"],
  "hotmail.fr": ["hotmal.fr", "hotmai.fr", "homail.fr"], "outlook.com": ["outlok.com", "outloo.com", "outlook.con", "outlook"], "outlook.fr": ["outlok.fr"],
  "icloud.com": ["icoud.com", "iclod.com", "icloud.con", "icloud.fr", "icloud"], "yahoo.fr": ["yaho.fr", "yahou.fr"], "yahoo.com": ["yaho.com", "yahoo.con"],
  "orange.fr": ["orage.fr", "ornage.fr", "orange.com"], "wanadoo.fr": ["wanado.fr"], "free.fr": ["fre.fr"], "laposte.net": ["laposte.fr", "la-poste.net"], "live.fr": ["liv.fr"],
};
/** L'adresse que la personne voulait sans doute écrire (« » : rien à redire). @param {string} mail */
export function mailFix(mail) {
  const m = String(mail || "").trim().toLowerCase(), i = m.lastIndexOf("@"), d = i > 0 ? m.slice(i + 1) : "";
  const right = d && Object.entries(DOMAINS).find(([, wrong]) => wrong.includes(d));
  return right ? `${m.slice(0, i)}@${right[0]}` : "";
}

/** « sur un iPhone », « sur une tablette Android » : l'appareil tel que le compte le nomme (sync/account.js). @param {string} [on] */
export function onDevice(on = "") {
  const d = on.replace(/, icône$/, "");
  if (!d || d === "Appareil") return "sur un autre appareil";
  return /^Tablette/.test(d) ? `sur une t${d.slice(1)}` : /^Téléphone/.test(d) ? `sur un t${d.slice(1)}` : `sur un ${d}`;
}

/** Ce que l'écran dit d'un refus du serveur. @param {string} error @param {any} [more] @returns {Trouble} */
export function trouble(error, more = {}) {
  if (error === "login_taken") return { field: "mail", text: "Cet e-mail a déjà un espace.", go: { label: "Me connecter", to: "/connexion" } };
  if (error === "login") return { field: "pass", text: "E-mail ou mot de passe incorrect." };
  if (error === "slow") return { text: `Trop d'essais. Réessaie dans ${Math.max(1, Math.ceil((more.wait || 900) / 60))} minutes.` };
  if (error === "busy") return { text: more.ns === "suivi" ? "Un autre suivi est ouvert sur cet appareil. Déconnecte-le d'abord : Moi, puis Mon compte." : "Un autre espace coach est ouvert sur cet appareil. Déconnecte-le d'abord : Moi, puis Mon compte.", go: { label: "L'ouvrir", to: `/${more.ns === "suivi" ? "suivi" : "pro"}` } };
  if (error === "code") return { field: "code", text: "Ce code n'est pas le bon. Vérifie chaque lettre." };
  if (error === "pass") return { text: "Ce lien a déjà servi, ou il est trop vieux. Refais-en un depuis ton autre appareil : Moi, puis Mon compte." };
  if (error === "guarded") return { text: "Ce suivi est protégé par un mot de passe.", go: { label: "Me connecter", to: "/connexion" } };
  if (error === "rate" || error === "full") return { text: "Il y a trop de monde d'un coup. Réessaie dans quelques minutes." };
  return { text: "Ça n'a pas marché. Réessaie dans un instant." };
}
/** @param {unknown} e @returns {Trouble} */
export function troubleOf(e) {
  if (isOffline(e)) return { text: "Pas de réseau. Réessaie dès qu'il revient : rien n'est perdu." };
  if (e instanceof Error && e.name === "StorageUnavailable") return { text: `Ce navigateur n'enregistre rien (navigation privée ?). Ouvre ${APP_NAME} dans une fenêtre normale.` };
  logError("compte", e);
  return { text: "Ça n'a pas marché. Réessaie dans un instant." };
}
