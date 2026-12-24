// Un élève qui efface son compte : ce que le coach garde, ce qui s'en va, et comment l'app le dit (engine/erased.js, queue.js, state.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { simulate } from "../../src/demo/simulate.js";
import * as E from "../../src/engine/index.js";

const NOW = Date.UTC(2026, 11, 22, 11, 0), demo = simulate({ seed: 7, now: NOW }), cid = demo.me.clientId;
const base = { ...demo, ns: /** @type {const} */ ("pro"), me: { clientId: null }, live: undefined,
  clients: demo.clients.map(c => (c.id === cid ? { ...c, phone: "+33612345678", notes: "Aime le matin", tags: ["matin"], avoid: ["squat"], why: "mariage" } : c)) };
const of = (/** @type {any} */ w) => w.clients.find((/** @type {any} */ c) => c.id === cid);

test("tout ce qui venait de son app s'en va ; nom, numéro, notes et paiements restent", () => {
  const w = E.eraseStudent(base, cid, NOW), c = of(w), was = of(base);
  for (const k of /** @type {const} */ (["messages", "checkins", "decisions", "programs"])) assert.equal(w[k].some(x => x.clientId === cid), false, k);
  assert.equal(w.days[cid], undefined);
  assert.deepEqual([c.firstName, c.lastName, c.phone, c.notes, c.tags, c.billing, c.since], [was.firstName, was.lastName, was.phone, was.notes, was.tags, was.billing, was.since]);
  for (const k of ["avoid", "why", "body", "height", "birthYear", "cycle"]) assert.equal(c[k], undefined, k);
  assert.equal(JSON.stringify(c.health), JSON.stringify({ answers: {}, date: "", flagged: false, zones: [] }));
  assert.deepEqual([c.status, c.endedBy, c.erasedAt], ["termine", "eleve", NOW]);
  assert.equal(E.eraseStudent(w, cid, NOW + 1000), w, "la rejouer ne change rien");
  // Les autres élèves ne bougent pas.
  assert.equal(w.clients.filter(x => x.id !== cid).every((x, i) => x === base.clients.filter(y => y.id !== cid)[i]), true);
});

test("le coach l'apprend une fois, avec les mots justes ; plus rien d'autre ne lui est demandé pour cet élève", () => {
  const w = E.syncWorld(E.eraseStudent(base, cid, NOW), NOW + 60000), cards = E.queue(w, NOW + 60000).filter(x => x.clientId === cid);
  const gone = cards.filter(x => x.id === `c-act-gone-${cid}`);
  assert.equal(gone.length, 1);
  assert.match(gone[0].title, /a effacé son compte$/);
  assert.match(gone[0].text, /^Ses séances, ses messages et ses mesures ne sont plus là\. Tu gardes son nom, ses paiements et tes notes\./);
  assert.deepEqual(cards.map(x => x.kind), ["activite"], "ni séance manquée, ni bilan, ni alerte");
  assert.match(E.clientState(w, cid, NOW + 60000).sentence, /a effacé son compte\.$/);
});

test("un suivi effacé ne se reprend pas : c'est un nouvel élève", () => {
  const w = E.eraseStudent(base, cid, NOW);
  assert.equal(E.setClientStatus(w, { clientId: cid, status: "actif" }, NOW + 1), w);
});
