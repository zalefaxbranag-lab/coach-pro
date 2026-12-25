// Deux téléphones reliés : le coach retire un exercice pendant que l'élève fait sa séance. Elle la finit telle qu'elle l'a commencée, que le
// coach ait déjà reçu cette séance ou non (salle sans réseau).
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { simulate } from "../../src/demo/simulate.js";
import * as E from "../../src/engine/index.js";
import { emptyWorld } from "../../src/lib/store.js";
import { afterArrival, afterGone } from "../../src/sync/after.js";
import { createEngine } from "../../src/sync/engine.js";
import { b64u, random, token, uuid } from "../../src/sync/bytes.js";
import { openBox, secretKeys } from "../../src/sync/crypt.js";
import { fakeDb, fakeServer, fakeStore, until } from "./faux.js";
const NOW = Date.UTC(2026, 11, 21, 8, 30), demo = simulate({ seed: 7, now: NOW }), cid = "julie", json = v => JSON.parse(JSON.stringify(v));
const lit = []; afterEach(() => { for (const e of lit.splice(0)) e.stop(); });
function device(srv, acct, world) {
  const store = fakeStore(world), db = fakeDb(), blobs = new Map();
  const engine = createEngine({ acct, store, db, api: srv.api, log: () => {}, onOut() {}, onCut() {}, after: afterArrival(acct.role, () => NOW + 600000), onGone: c => { store.update("Liaison", afterGone(acct.role, c)); },
    blobs: { get: async id => blobs.get(id), set: async (id, b) => { blobs.set(id, b); }, drop: async id => { blobs.delete(id); } } });
  lit.push(engine);
  return { store, engine, w: () => store.get(), do: fn => store.update("test", fn) };
}
const account = async (srv, ns, role) => { const a = { ns, role, state: "ok", token: token(), space: uuid(), master: b64u(random(32)), since: 1 }; await srv.api.call("new_account", { token: a.token, space: a.space }); return a; };
const only = json({ ...demo, ns: "pro", me: { clientId: null }, sid: undefined, clients: demo.clients.filter(c => c.id === cid).map(c => ({ ...c, invite: { code: "ABC", sentAt: 1 } })), days: { [cid]: demo.days[cid] }, messages: demo.messages.filter(m => m.clientId === cid), checkins: demo.checkins.filter(m => m.clientId === cid), decisions: demo.decisions.filter(m => m.clientId === cid), programs: demo.programs.filter(p => !p.clientId || p.clientId === cid) });
async function duo(srv) {
  const coach = device(srv, await account(srv, "pro", "coach"), only); await coach.engine.start();
  await until(() => coach.engine.link(cid)?.live, "lien déposé");
  const { door, key } = await secretKeys(coach.engine.link(cid).secret, "lien"), a = await account(srv, "suivi", "eleve"), l = await srv.api.call("open_link", { t: a.token, door }), box = await openBox(key, "lien", l.sealed);
  const eleve = device(srv, a, { ...emptyWorld("suivi"), me: { clientId: box.c } }); await eleve.engine.start(); await eleve.engine.setSide("", `x-space:${box.c}`, { id: box.s, key: box.k, made: true });
  await until(() => eleve.w().clients.length && eleve.engine.state.ready && Object.keys(eleve.w().days[cid] || {}).length > 20, "suivi reçu");
  return { coach, eleve };
}
const names = w => { const p = E.todayFor(w, cid, NOW + 600000); return p.items.map(i => i.name); };
const open = w => (w.days[cid]["2026-12-21"]?.sessions || []).find(l => l.status === "en_cours");
for (const [label, late] of [["le coach a déjà reçu la séance commencée", false], ["le coach n'a pas encore reçu la séance commencée", true]]) test(label, async () => {
  const srv = fakeServer(), { coach, eleve } = await duo(srv);
  if (late) srv.down = true;
  eleve.do(w => E.startSession(w, { clientId: cid }, NOW));
  const before = names(eleve.w()), last = before.at(-1), sid = open(eleve.w()).sessionId;
  if (!late) await until(() => !!open(coach.w()), "le coach voit la séance commencée");
  coach.do(w => { const p = structuredClone(E.programFor(w, cid)); const s = p.sessions.find(x => x.id === sid); for (const b of s.blocks) b.items = b.items.filter(i => i.name !== last); s.blocks = s.blocks.filter(b => b.items.length || b.text); return E.updateProgram(w, { program: p }, NOW + 300000); });
  if (late) srv.down = false;
  await until(() => !E.programFor(eleve.w(), cid).sessions.find(x => x.id === sid).blocks.some(b => b.items.some(i => i.name === last)), "programme reçu");
  assert.deepEqual(names(eleve.w()), before, "rien ne disparaît sous ses doigts");
  assert.ok(!E.todayFor(eleve.w(), cid, NOW + 7 * 864e5, { sessionId: sid }).items.some(i => i.name === last), "la fois d'après, il n'y est plus");
});
