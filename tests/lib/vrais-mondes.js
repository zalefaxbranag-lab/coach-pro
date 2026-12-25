// @ts-check
// Les vrais espaces des essais (un coach et ses élèves, chacun sur son téléphone, reliés), et ce que l'app n'y dit jamais.
import * as E from "../../src/engine/index.js";
import { fakeIndexedDB } from "./fake-idb.js";
import { simulate } from "../../src/demo/simulate.js";
import { ready } from "../../src/ui/lazy.js";
import { setDoors, setState } from "../../src/sync/state.js";

/** @typedef {import("../../src/lib/types.js").World} World */
// L'heure du téléphone : les écrans la lisent eux-mêmes.
export const NOW = Date.now(), DEMO = simulate({ now: NOW });
const fake = fakeIndexedDB(), quiet = console.error;
/** Avant les essais : un vrai stockage (faux, en mémoire), et les écrans qui se chargent à part. */
export async function openReal() { /** @type {any} */ (globalThis).indexedDB = fake.indexedDB; console.error = () => {}; for (const p of ["importer", "assistant", "dictee"]) await ready(p); }
export function closeReal() { console.error = quiet; setDoors(null); }

/** Ce qui ne se dit que dans la démo. « Lien vers ta démo », « Voir la démo » : la vidéo d'un exercice, elle, reste. */
export const DEMO_WORDS = [/(?<!vers ta |[Vv]oir la )d[ée]mo\b/i, /ficti(f|ve)s?\b/i, /[Ss]imul/, /n'en arrive/, /n'arrivent? pas (ici|sur)/, /rien ne part (?!sans ton geste|tant que)/i, /(reste|gardée?s?) (sur ce téléphone|ici)\b/,
  /sur (un autre|son) téléphone/, /[Rr]envoie/, /ne relie pas/, /undefined|NaN|\[object/];

/** Un vrai coach : ses élèves sont arrivés par leur lien ; Nadia pas encore, Samir non plus (lien envoyé), Rose ce matin. @returns {World} */
export function coachWorld() {
  let w = /** @type {any} */ ({ ...DEMO, ns: "pro", me: { clientId: null }, live: undefined, createdAt: 0,
    clients: DEMO.clients.map(c => ({ ...c, invite: { ...(c.invite || {}), code: "ABC234", sentAt: 1, joinedAt: Date.parse(`${c.since || "2026-09-01"}T09:00:00Z`) } })) });
  const add = (/** @type {string} */ id, /** @type {string} */ firstName, /** @type {any} */ more = {}) => { w = E.addClient(w, { id, firstName, timezone: "Europe/Paris", level: "essentiel", ...more }, NOW - 3600000); };
  add("nadia", "Nadia"); add("samir", "Samir", { format: "hybride" }); add("rose", "Rose");
  const invite = (/** @type {string} */ id, /** @type {any} */ x) => { w = { ...w, clients: w.clients.map((/** @type {any} */ c) => (c.id === id ? { ...c, invite: { ...c.invite, ...x } } : c)) }; };
  invite("nadia", { toSend: true }); invite("samir", { shared: true, by: "whatsapp" });
  w = E.acceptInvite(w, { clientId: "rose", health: {}, consent: {} }, NOW - 1800000);
  invite("rose", { joinedAt: NOW - 1800000 });
  w = E.setClientStatus(w, { clientId: "hugo", status: "en_pause" }, NOW);
  w = E.setClientStatus(w, { clientId: "chloe", status: "termine" }, NOW);
  return E.syncWorld(E.eraseStudent(w, "paul", NOW), NOW);
}
/** L'app d'un vrai élève : lui seul, avec son coach. @param {string} cid @param {World} [from] @returns {World} */
export function studentWorld(cid, from = DEMO) {
  const only = (/** @type {any[]} */ l) => l.filter(x => x.clientId === cid);
  return /** @type {any} */ ({ ...from, ns: "suivi", me: { clientId: cid }, live: undefined, clients: from.clients.filter(c => c.id === cid), days: { [cid]: from.days[cid] || {} },
    messages: only(from.messages), checkins: only(from.checkins), decisions: only(from.decisions), programs: only(from.programs), cards: {} });
}
/** La liaison telle que les écrans la voient : tout est passé, ou pas de réseau depuis une minute. @param {'ok'|'off'} phase */
export function state(phase) {
  const off = phase === "off", none = async () => {};
  setDoors(/** @type {any} */ ({ link: () => ({ url: "https://exemple.test/#/rejoindre?k=x", live: !off }), relink: async () => ({}), unsent: () => off, pass: async () => "", mail: () => "lea@exemple.test", codeless: async () => false,
    push: { way: () => "icone", prefs: { on: false, off: [] }, on: none, off: none, choose: none, test: none } }));
  setState(/** @type {any} */ ({ phase, pending: off ? 1 : 0, at: NOW - 60000, ready: true, heard: true, links: 0 }));
}

export const PEOPLE = ["julie", "sophie", "gerard", "mehdi", "nina", "nadia", "samir", "rose", "hugo", "chloe", "paul"];
export const TABS = ["aujourdhui", "programme", "fil", "dossier"], PAGES = ["semaine", "changements", "tendances", "passees", "regles", "sante", "nutrition", "habitudes", "activite", "notes"];
export const COACH = ["", "/eleves", "/inviter", "/inviter?liste=1", "/inviter?envoyer=1", "/inviter?eleve=nadia", "/inviter?eleve=samir", "/inviter?eleve=rose", "/inviter?comme=paul", "/bilans", "/gere", "/programmes", "/programmes/modeles", "/importer",
  "/activite", "/activite/eleves", "/activite/mois", "/activite/seuils", "/moi", ...["profil", "facon", "copilote", "tarifs", "donnees", "affichage", "aide"].map(p => `/moi/${p}`)];
export const STUDENT = ["", "/forme", "/dicter", "/seances", "/seances/programme", "/seances/historique", "/progres", "/progres/records", "/progres/poids", "/progres/regularite", "/fil", "/assistant", "/bilan", "/moi", "/moi/suivi", "/moi/donnees", "/moi/affichage",
  "/moi/aide", "/confidentialite", "/cycle", "/sante"].map(r => `/suivi${r}`);
