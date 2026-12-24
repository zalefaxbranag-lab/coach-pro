// @ts-check
// Tous les écrans d'un vrai espace (un coach et ses élèves, chacun sur son téléphone, reliés) : l'app n'y parle jamais comme dans la
// démo (« démo », « fictif », « rien n'en arrive ici », « renvoie-lui le lien »…), et n'y montre ni « undefined » ni « NaN ».
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { fakeIndexedDB } from "../lib/fake-idb.js";
import { simulate } from "../../src/demo/simulate.js";
import { html } from "../../src/lib/html.js";
import { store } from "../../src/lib/store.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { Screen } from "../../src/ui/screen.js";
import { ready } from "../../src/ui/lazy.js";
import { setDoors, setState } from "../../src/sync/state.js";
import { CoachShell } from "../../src/views/coach/shell.js";
import { StudentShell } from "../../src/views/student/shell.js";
import { rendu } from "../rendu.js";

/** @typedef {import("../../src/lib/types.js").World} World */
// L'heure du téléphone : les écrans la lisent eux-mêmes.
const NOW = Date.now(), DEMO = simulate({ now: NOW });
const fake = fakeIndexedDB(), quiet = console.error;
before(async () => { /** @type {any} */ (globalThis).indexedDB = fake.indexedDB; console.error = () => {}; for (const p of ["importer", "assistant", "dictee"]) await ready(p); });
after(() => { console.error = quiet; setDoors(null); });

/** Ce qui ne se dit que dans la démo. « Lien vers ta démo », « Voir la démo » : la vidéo d'un exercice, elle, reste. */
const DEMO_WORDS = [/(?<!vers ta |[Vv]oir la )d[ée]mo\b/i, /ficti(f|ve)s?\b/i, /[Ss]imul/, /n'en arrive/, /n'arrivent? pas (ici|sur)/, /rien ne part (?!sans ton geste)/i, /(reste|gardée?s?) (sur ce téléphone|ici)\b/,
  /sur (un autre|son) téléphone/, /[Rr]envoie/, /ne relie pas/, /undefined|NaN|\[object/];

/** Un vrai coach : ses élèves sont arrivés par leur lien ; Nadia pas encore, Samir non plus (lien envoyé), Rose ce matin. @returns {World} */
function coachWorld() {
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
function studentWorld(cid, from = DEMO) {
  const only = (/** @type {any[]} */ l) => l.filter(x => x.clientId === cid);
  return /** @type {any} */ ({ ...from, ns: "suivi", me: { clientId: cid }, live: undefined, clients: from.clients.filter(c => c.id === cid), days: { [cid]: from.days[cid] || {} },
    messages: only(from.messages), checkins: only(from.checkins), decisions: only(from.decisions), programs: only(from.programs), cards: {} });
}
/** Les écrans, et ce qu'ils disent de travers. @param {World} w @param {string[]} routes @param {any} shell */
async function wrong(w, routes, shell) {
  await store.init(w);
  /** @type {string[]} */
  const out = [];
  for (const to of routes) {
    let said = "";
    try { said = rendu(() => html`<${Screen}><${MemoryNav} start=${to}>${shell}<//><//>`).text(); } catch (e) { out.push(`${to} : panne, ${/** @type {any} */ (e).message}`); continue; }
    assert.ok(said.length > 20, `${to} : écran vide`);
    for (const re of DEMO_WORDS) { const m = re.exec(said); if (m) out.push(`${to} : « …${said.slice(Math.max(0, m.index - 70), m.index + 60)}… »`); }
  }
  return out;
}
/** La liaison telle que les écrans la voient : tout est passé, ou pas de réseau depuis une minute. @param {'ok'|'off'} phase */
function state(phase) {
  const off = phase === "off", none = async () => {};
  setDoors(/** @type {any} */ ({ link: () => ({ url: "https://exemple.test/#/rejoindre?k=x", live: !off }), relink: async () => ({}), unsent: () => off, pass: async () => "", mail: () => "lea@exemple.test", codeless: async () => false,
    push: { way: () => "icone", prefs: { on: false, off: [] }, on: none, off: none, choose: none, test: none } }));
  setState(/** @type {any} */ ({ phase, pending: off ? 1 : 0, at: NOW - 60000, ready: true, heard: true, links: 0 }));
}

const PEOPLE = ["julie", "sophie", "gerard", "mehdi", "nina", "nadia", "samir", "rose", "hugo", "chloe", "paul"];
const TABS = ["aujourdhui", "programme", "fil", "dossier"], PAGES = ["semaine", "tendances", "passees", "regles", "sante", "nutrition", "habitudes", "activite", "notes"];
const COACH = ["", "/eleves", "/inviter", "/inviter?liste=1", "/inviter?envoyer=1", "/inviter?eleve=nadia", "/inviter?eleve=samir", "/inviter?eleve=rose", "/inviter?comme=paul", "/bilans", "/gere", "/programmes", "/programmes/modeles", "/importer",
  "/activite", "/activite/eleves", "/activite/mois", "/activite/seuils", "/moi", ...["profil", "facon", "copilote", "tarifs", "donnees", "affichage", "aide"].map(p => `/moi/${p}`)];
const STUDENT = ["", "/forme", "/dicter", "/seances", "/seances/programme", "/seances/historique", "/progres", "/progres/records", "/progres/poids", "/progres/regularite", "/fil", "/assistant", "/bilan", "/moi", "/moi/suivi", "/moi/donnees", "/moi/affichage",
  "/moi/aide", "/confidentialite", "/cycle", "/sante"].map(r => `/suivi${r}`);

for (const phase of /** @type {const} */ (["ok", "off"])) {
  test(`vrai coach, ${phase === "ok" ? "relié" : "sans réseau"} : aucun écran ne parle comme dans la démo`, async () => {
    state(phase);
    const w = coachWorld(), shell = html`<${CoachShell} base="/pro" />`;
    const people = PEOPLE.flatMap(id => [...TABS, ...PAGES].map(t => `/eleve/${id}?tab=${t}`));
    const programs = w.programs.slice(0, 3).flatMap(p => [`/programme/${p.id}`, `/assigner/${p.id}`]);
    assert.deepEqual(await wrong(w, [...COACH, ...people, ...programs].map(r => `/pro${r}`), shell), []);
  });
  test(`vrai élève, ${phase === "ok" ? "relié" : "sans réseau"} : aucun écran ne parle comme dans la démo`, async () => {
    state(phase);
    for (const id of ["julie", "sophie", "gerard", "mehdi", "nina"]) assert.deepEqual(await wrong(studentWorld(id), STUDENT, html`<${StudentShell} base="/suivi" mode="suivi" />`), [], id);
    const rose = studentWorld("rose", coachWorld());
    assert.deepEqual(await wrong(rose, STUDENT, html`<${StudentShell} base="/suivi" mode="suivi" />`), [], "rose, premier jour");
  });
}
