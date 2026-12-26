// @ts-check
// Un vrai coach et un vrai élève, chacun sur son téléphone : ce que les écrans montrent et disent (la liaison elle-même : tests/sync).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { fakeIndexedDB } from "../lib/fake-idb.js";
import { simulate } from "../../src/demo/simulate.js";
import { html } from "../../src/lib/html.js";
import { store } from "../../src/lib/store.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { studentBase } from "../../src/lib/link.js";
import { Screen } from "../../src/ui/screen.js";
import { setDoors, setState } from "../../src/sync/state.js";
import { ClientView } from "../../src/views/coach/client.js";
import { ClientsView } from "../../src/views/coach/clients.js";
import { ActivityView } from "../../src/views/coach/activity.js";
import { QueueView } from "../../src/views/coach/queue.js";
import { CoachSettings } from "../../src/views/coach/settings.js";
import { habitsEffect } from "../../src/views/coach/client-habits.js";
import { ficheEffects } from "../../src/views/coach/client-edit.js";
import { formAgain, initialForm } from "../../src/views/coach/invite-data.js";
import { StudentSettings } from "../../src/views/student/settings.js";
import { stillHere, coachAway, sentLabel } from "../../src/views/student/coach-reach.js";
import { groupWords, noNetwork, sentSaid, waitingLabel } from "../../src/views/coach/away.js";
import { ThreadList } from "../../src/views/coach/client-thread.js";
import { WeeklyView } from "../../src/views/student/weekly.js";
import { ownFollowUp, isTrialSolo } from "../../src/views/shared/kept.js";
import { rendu } from "../rendu.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const NOW = Date.parse("2026-12-21T09:30:00Z");
const DEMO = simulate({ now: NOW }), cid = /** @type {string} */ (DEMO.me.clientId);
const FORBIDDEN = /soign|guéri|rééduc|diagnosti|thérapi|patient|ordonnance|prescription/i;
const fake = fakeIndexedDB();
const quiet = console.error;
before(() => { /** @type {any} */ (globalThis).indexedDB = fake.indexedDB; console.error = () => {}; });
after(() => { console.error = quiet; setDoors(null); });

/** Le monde d'un vrai coach : celui de la démo, dans son espace à lui. @param {World} [w] @returns {World} */
const pro = (w = DEMO) => /** @type {any} */ ({ ...w, ns: "pro", me: { clientId: null }, live: undefined });
/** Le monde d'un vrai élève : lui seul, avec son coach. @param {World} [w] @returns {World} */
const suivi = (w = DEMO) => {
  const only = (/** @type {any[]} */ l) => l.filter(x => x.clientId === cid);
  return /** @type {any} */ ({ ...w, ns: "suivi", live: undefined, clients: w.clients.filter(c => c.id === cid), days: { [cid]: w.days[cid] },
    messages: only(w.messages), checkins: only(w.checkins), decisions: only(w.decisions), programs: only(w.programs), cards: {} });
};
/** Un écran, à cette adresse, dans ce monde. @param {World} w @param {string} start @param {any} view */
async function shown(w, start, view) {
  await store.init(w);
  assert.equal(store.ns, w.ns);
  return rendu(() => html`<${Screen}><${MemoryNav} start=${start}>${view}<//><//>`);
}
const julie = (/** @type {World} */ w) => /** @type {any} */ (w.clients.find(c => c.id === cid));

test("chaque élève a son adresse : le vrai suivi, sans coach, la démo", () => {
  assert.deepEqual(["suivi", "solo", "demo", undefined].map(studentBase), ["/suivi", "/solo", "/eleve", "/eleve"]);
});

test("Moi, dans un vrai espace : « Mon compte » des deux côtés ; aucun mot de démo", async () => {
  const coach = (await shown(pro(), "/pro/moi", html`<${CoachSettings} base="/pro" page="" />`));
  assert.match(coach.text(), /Mon compte Connexion, notifications, appareils/);
  assert.doesNotMatch(coach.text(), /démo/i);
  assert.equal(coach.nodes(n => n.type === "button").length, 10, "neuf lignes, et la version");
  const eleve = await shown(suivi(), "/suivi/moi", html`<${StudentSettings} base="/suivi" mode="suivi" page="" />`);
  assert.match(eleve.text(), /Mon compte/);
  assert.doesNotMatch(eleve.text(), /démo/i);
});

test("vrai coach : ses données sont en ligne, l'app ne propose jamais de les remplacer par un fichier", async () => {
  const v = await shown(pro(), "/pro/moi/donnees", html`<${CoachSettings} base="/pro" page="donnees" />`);
  assert.doesNotMatch(v.text(), /Restaurer/);
});

test("élève qui a effacé son compte : une fiche courte, avec ce que le coach garde et un seul geste", async () => {
  const w = pro(E.updateClient(E.eraseStudent(pro(), cid, NOW), { clientId: cid, patch: { phone: "0612345678" } }, NOW));
  assert.equal(E.isErased(julie(w)), true);
  const v = await shown(w, `/pro/eleve/${cid}`, html`<${ClientView} base="/pro" />`);
  const said = v.text();
  assert.match(said, /Compte effacé le lun(di|\.) 21 déc/);
  assert.match(said, /Tu gardes son nom, ses paiements et tes notes\./);
  assert.match(said, /Ajouter à nouveau/);
  assert.match(said, /Paiements/);
  assert.match(said, /Tes notes/);
  assert.doesNotMatch(said, /Programme|Messages|Infos|Suivi en pause|Reprendre/, "rien de ce qui n'existe plus");
  assert.doesNotMatch(said, FORBIDDEN);
  assert.equal(v.nodes(n => n.type === "button" && /\bprimary\b/.test(String(n.props.class))).length, 1);
});

test("élève qui a effacé son compte : les autres écrans du coach tiennent, sans rien lui demander", async () => {
  const w = E.syncWorld(pro(E.eraseStudent(pro(), cid, NOW)), NOW + 60000);
  const list = await shown(w, "/pro/eleves", html`<${ClientsView} base="/pro" />`);
  assert.match(list.text(), /Karim|Sophie/);
  const money = await shown(w, "/pro/activite", html`<${ActivityView} base="/pro" />`);
  assert.match(money.text(), /Paiements/);
  assert.doesNotMatch(money.text(), /NaN|undefined|null/);
  const today = await shown(w, "/pro", html`<${QueueView} base="/pro" />`);
  assert.doesNotMatch(today.text(), /NaN|undefined|null/);
});

test("« Ajouter à nouveau » : le formulaire est déjà rempli avec ce que le coach sait encore", () => {
  const w = pro(E.updateClient(E.eraseStudent(pro(), cid, NOW), { clientId: cid, patch: { phone: "0612345678" } }, NOW)), c = julie(w), f = /** @type {any} */ (formAgain(w, cid));
  assert.deepEqual([f.firstName, f.lastName, f.phone, f.formula], [c.firstName, c.lastName, c.phone, c.billing.formula]);
  assert.ok(f.price > 0, "son prix d'avant");
  assert.deepEqual(formAgain(w, "personne"), initialForm(w), "élève inconnu : un formulaire neuf");
});

test("vrai espace : un changement avant l'arrivée part avec le lien déjà envoyé, l'app ne dit jamais de le renvoyer", () => {
  const add = (/** @type {World} */ w) => E.addClient(w, { id: "nadia", firstName: "Nadia", timezone: "Europe/Paris", level: "complet" }, NOW);
  const real = add(pro()), demo = add(DEMO), of = (/** @type {World} */ w) => /** @type {any} */ (w.clients.find(c => c.id === "nadia"));
  assert.equal(habitsEffect(real, of(real), "Nadia", true, true), "Nadia les verra en arrivant.");
  assert.match(habitsEffect(demo, of(demo), "Nadia", true, true), /renvoie-le/);
  const sent = (/** @type {World} */ w) => ({ ...w, clients: w.clients.map(c => (c.id === "nadia" ? /** @type {any} */ ({ ...c, invite: { ...c.invite, sentAt: NOW, shared: true } }) : c)) });
  for (const patch of [{ level: "expert" }, { format: "presentiel" }, { firstName: "Nadya" }]) {
    const said = ficheEffects(sent(real), of(sent(real)), patch, NOW, true).map(e => e.text).join(" ");
    assert.doesNotMatch(said, /[Rr]envoie/, JSON.stringify(patch));
  }
});

test("vrai suivi, sans réseau : ce qui vient d'être noté n'est jamais dit reçu ; de retour, plus rien à dire", () => {
  const w = suivi();
  setDoors(/** @type {any} */ ({ link: () => null, unsent: (/** @type {string} */ _c, /** @type {string} */ id) => id === "msg:m2" }));
  setState(/** @type {any} */ ({ phase: "off", pending: 1, at: NOW, ready: true, heard: true, links: 0 }));
  assert.equal(coachAway(w), true);
  assert.equal(stillHere(w, NOW + 1000), true, "écrit après le dernier contact");
  assert.equal(stillHere(w, NOW - 1000), false, "celui-là est déjà parti");
  assert.deepEqual([sentLabel(w, "m1"), sentLabel(w, "m2")], ["Envoyé", "En attente du réseau"]);
  setState(/** @type {any} */ ({ phase: "ok", pending: 0, at: NOW + 5000, ready: true, heard: true, links: 0 }));
  assert.equal(coachAway(w), false);
  assert.equal(stillHere(w, NOW + 6000), false);
  assert.equal(stillHere(DEMO, NOW + 6000), false, "en démo, rien n'attend le réseau");
});

test("vrai coach, sans réseau : jamais « envoyé » ; sous le message, « En attente du réseau », puis plus rien une fois parti", async () => {
  const w = E.sendMessage(pro(), { clientId: cid, from: "coach", kind: "texte", text: "Bravo pour hier !" }, NOW), mine = /** @type {any} */ (w.messages.filter(m => m.clientId === cid && m.from === "coach").pop());
  setDoors(/** @type {any} */ ({ link: () => null, unsent: (/** @type {string} */ _c, /** @type {string} */ id) => id === `msg:${mine.id}` }));
  setState(/** @type {any} */ ({ phase: "off", pending: 1, at: NOW - 1000, ready: true, heard: true, links: 0 }));
  assert.equal(noNetwork(w), true);
  assert.equal(sentSaid(w, "Message envoyé à Julie."), "Pas de réseau : ça partira tout seul, dès qu'il revient.");
  assert.match(sentSaid(w, "Bilan validé, réponse envoyée à Julie.", "Bilan validé."), /^Bilan validé\. Pas de réseau/);
  assert.doesNotMatch(groupWords(w, [cid], "élève", "élèves").done, /envoyé/);
  assert.equal(waitingLabel(w, cid, mine.id), "En attente du réseau");
  const list = await shown(w, `/pro/eleve/${cid}`, html`<${ThreadList} w=${w} client=${julie(w)} now=${NOW + 1000} />`);
  assert.equal((list.text().match(/En attente du réseau/g) || []).length, 1);
  setState(/** @type {any} */ ({ phase: "send", pending: 1, at: NOW, ready: true, heard: true, links: 0 }));
  assert.equal(waitingLabel(w, cid, mine.id), "Envoi…");
  assert.equal(sentSaid(w, "Message envoyé à Julie."), "Message envoyé à Julie.");
  setDoors(/** @type {any} */ ({ link: () => null, unsent: () => false }));
  setState(/** @type {any} */ ({ phase: "ok", pending: 0, at: NOW + 5000, ready: true, heard: true, links: 0 }));
  assert.equal(waitingLabel(w, cid, mine.id), "");
  assert.deepEqual([noNetwork(DEMO), waitingLabel(DEMO, cid, mine.id)], [false, ""], "en démo, rien n'attend le réseau");
});

test("vrai suivi : le bilan rempli sans réseau est dit noté, jamais envoyé ; parti, il le dit", async () => {
  // L'écran lit l'heure du téléphone : la démo de maintenant, sans son bilan de la semaine.
  const T = Date.now(), all = suivi(simulate({ now: T })), week = E.currentCheckin(julie(all), E.todayOf(julie(all), T)).week;
  const base = { ...all, checkins: all.checkins.filter(x => x.week !== week) };
  const w = E.submitCheckin(base, { clientId: cid, answers: { energy: 3, hunger: 3, stress: 2, sleep: 3 }, week }, T);
  assert.notEqual(w, base, "le bilan est rempli");
  const said = async (/** @type {any} */ st) => { setState(st); return (await shown(w, "/suivi/bilan", html`<${WeeklyView} base="/suivi" mode="suivi" />`)).text(); };
  const off = await said({ phase: "off", pending: 1, at: T - 60000, ready: true, heard: true, links: 0 });
  assert.match(off, /C'est noté\. Pas de réseau.: ton bilan partira tout seul/);
  assert.doesNotMatch(off, /Envoyé/);
  assert.match(await said({ phase: "ok", pending: 0, at: T + 60000, ready: true, heard: true, links: 0 }), /Envoyé\./);
});

test("continuer sans coach après un vrai suivi : c'est son histoire à lui, jamais prise pour un essai de la démo", () => {
  const w = suivi(), solo = E.soloWorldFrom(w, cid, NOW), trial = E.soloWorldFrom(DEMO, cid, NOW);
  assert.ok(solo && trial);
  assert.equal(isTrialSolo(solo), false);
  assert.equal(isTrialSolo(trial), true);
  assert.deepEqual([ownFollowUp(w), ownFollowUp(DEMO)], [true, false]);
  assert.equal(/** @type {any} */ (solo).coach, null);
  assert.equal(/** @type {any} */ (julie(solo)).billing.price, 0, "l'argent reste chez le coach");
});
