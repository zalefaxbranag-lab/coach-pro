import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { simulate } from "../../src/demo/simulate.js";
import { emptyWorld } from "../../src/lib/store.js";
import { afterArrival, afterGone } from "../../src/sync/after.js";
import { createEngine } from "../../src/sync/engine.js";
import { b64u, random, token, uuid } from "../../src/sync/bytes.js";
import { openBox, secretKeys } from "../../src/sync/crypt.js";
import { eq } from "../../src/sync/merge.js";
import { sharedEntries } from "../../src/sync/proj.js";
import { fakeDb, fakeServer, fakeStore, later, until } from "./faux.js";

const NOW = Date.UTC(2026, 11, 22, 17, 0);
const demo = simulate({ seed: 7, now: NOW });
const cid = demo.me.clientId;
const json = v => JSON.parse(JSON.stringify(v));

/** Moteurs allumés : éteints après chaque test, même raté (sinon le test ne rend jamais la main). */
const lit = [];
afterEach(() => { for (const e of lit.splice(0)) e.stop(); });

/** Un appareil : son store, sa base de liaison, son moteur. */
function device(srv, acct, world, o = {}) {
  const store = fakeStore(world), db = o.db || fakeDb(), logs = [], blobs = new Map(o.blobs || []), seen = { out: 0, gone: [], cut: 0 };
  const engine = createEngine({ acct, store, db, api: srv.api, log: (w, e) => logs.push(`${w} ${e && e.message}`), onOut: () => { seen.out++; }, onCut: () => { seen.cut++; }, after: afterArrival(acct.role),
    onGone: c => { seen.gone.push(c); store.update("Liaison", afterGone(acct.role, c)); },
    blobs: { get: async id => blobs.get(id), set: async (id, b) => { blobs.set(id, b); }, drop: async id => { blobs.delete(id); } } });
  lit.push(engine);
  return { store, db, engine, logs, blobs, seen, w: () => store.get(), do: fn => store.update("test", fn), stop: () => engine.stop() };
}
const account = async (srv, ns, role) => {
  const a = { ns, role, state: "ok", token: token(), space: uuid(), master: b64u(random(32)), since: 1 };
  await srv.api.call("new_account", { token: a.token, space: a.space });
  return a;
};
/** Le coach et ses élèves de la démo ; `only` : ce seul élève. */
const coachWorld = only => json({ ...demo, ns: "pro", me: { clientId: null }, sid: undefined, ...(only ? { clients: demo.clients.filter(c => c.id === only), days: { [only]: demo.days[only] }, messages: demo.messages.filter(m => m.clientId === only), checkins: demo.checkins.filter(m => m.clientId === only), decisions: demo.decisions.filter(m => m.clientId === only), programs: demo.programs.filter(p => p.clientId === only || !p.clientId) } : {}) });
const invited = w => ({ ...w, clients: w.clients.map(c => ({ ...c, invite: { code: "ABC", sentAt: 1 } })) });

/** L'élève ouvre le lien : ce que fera src/sync/account.js, en petit. */
async function join(srv, coach, o = {}) {
  await until(() => coach.engine.link(cid)?.live, "lien déposé");
  const { door, key } = await secretKeys(coach.engine.link(cid).secret, "lien"), a = await account(srv, "suivi", "eleve");
  const l = await srv.api.call("open_link", { t: a.token, door }), box = await openBox(key, "lien", l.sealed);
  const d = device(srv, a, { ...emptyWorld("suivi"), me: { clientId: box.c } }, o);
  d.acct = a;
  await d.engine.start();
  await d.engine.setSide("", `x-space:${box.c}`, { id: box.s, key: box.k, made: true });
  await until(() => d.w().clients.length && d.engine.state.ready && Object.keys(d.w().days[cid] || {}).length > 20, "suivi reçu");
  return d;
}
async function duo(srv, o = {}) {
  const ca = await account(srv, "pro", "coach"), coach = device(srv, ca, invited(coachWorld(cid)), o);
  coach.acct = ca;
  await coach.engine.start();
  const eleve = await join(srv, coach, o);
  return { coach, eleve, end: () => { coach.stop(); eleve.stop(); } };
}
/** Les deux lisent-ils la même chose ? */
function same(coach, eleve) {
  const a = Object.fromEntries(sharedEntries(coach.w(), cid, "coach").filter(e => e.id !== "coach").map(e => [e.id, json(e.get())]));
  const b = Object.fromEntries(sharedEntries(eleve.w(), cid, "eleve").map(e => [e.id, json(e.get())]));
  const ids = new Set([...Object.keys(a), ...Object.keys(b)]), diff = [];
  for (const id of ids) if (!eq(a[id], b[id])) diff.push(id);
  return diff;
}
const msg = (id, from, text, at = Date.now()) => ({ id, clientId: cid, from, kind: "texte", text, at, seenAt: null });
const say = (id, from, text) => w => ({ ...w, messages: [...w.messages, msg(id, from, text)] });

test("l'élève ouvre le lien : il a son programme et son historique, sans l'argent ni les notes ; puis les deux se parlent", async () => {
  const srv = fakeServer(), { coach, eleve, end } = await duo(srv);
  const c = eleve.w().clients[0];
  assert.equal(c.firstName, "Julie");
  assert.equal(eleve.w().coach.firstName, demo.coach.firstName);
  assert.deepEqual([c.billing.price, c.notes, c.tags], [0, [], []]);
  assert.ok(eleve.w().programs.some(p => p.id === c.programId));
  await until(() => !same(coach, eleve).length, "même suivi");
  coach.do(say("m1", "coach", "Salut !"));
  await until(() => eleve.w().messages.some(m => m.id === "m1"), "message du coach reçu");
  eleve.do(w => ({ ...w, messages: [...w.messages.map(m => (m.id === "m1" ? { ...m, seenAt: 5 } : m)), msg("m2", "eleve", "Coucou")] }));
  await until(() => coach.w().messages.some(m => m.id === "m2") && coach.w().messages.find(m => m.id === "m1").seenAt === 5, "réponse et « lu » reçus");
  // Une séance notée sur le téléphone de l'élève.
  eleve.do(w => ({ ...w, days: { ...w.days, [cid]: { ...w.days[cid], "2026-12-23": { date: "2026-12-23", sessions: [{ id: "l9", status: "en_cours", sets: [] }] } } } }));
  await until(() => coach.w().days[cid]["2026-12-23"]?.sessions[0].id === "l9", "séance en direct chez le coach");
  assert.equal(coach.w().clients[0].billing.price, demo.clients.find(x => x.id === cid).billing.price, "l'argent n'a pas bougé");
  assert.deepEqual([coach.logs, eleve.logs], [[], []]);
  end();
});

test("hors ligne des deux côtés : chacun continue, tout se retrouve au retour du réseau", async () => {
  const srv = fakeServer(), { coach, eleve, end } = await duo(srv);
  srv.down = true;
  await later(30);
  coach.do(say("hc", "coach", "écrit sans réseau"));
  coach.do(w => ({ ...w, clients: w.clients.map(c => ({ ...c, goal: { ...c.goal, text: "but du coach" }, notes: [{ id: "n1", at: 1, text: "privé" }] })) }));
  eleve.do(say("he", "eleve", "moi aussi"));
  eleve.do(w => ({ ...w, clients: w.clients.map(c => ({ ...c, heightCm: 171 })) }));
  await until(() => coach.engine.state.phase === "off" && coach.engine.state.pending > 0, "coach : hors ligne, rien n'est perdu");
  srv.down = false;
  coach.engine.wake(); eleve.engine.wake();
  await until(() => coach.w().messages.some(m => m.id === "he") && eleve.w().messages.some(m => m.id === "hc"), "les messages se croisent");
  await until(() => coach.w().clients[0].heightCm === 171 && eleve.w().clients[0].goal.text === "but du coach", "deux champs de la même fiche");
  await until(() => !same(coach, eleve).length, "même suivi");
  assert.deepEqual(eleve.w().clients[0].notes, []);
  end();
});

test("le même jour changé des deux côtés sans se voir : rien ne se perd", async () => {
  const srv = fakeServer(), { coach, eleve, end } = await duo(srv), k = "2026-12-22";
  srv.down = true; await later(30);
  const day = (w, fn) => ({ ...w, days: { ...w.days, [cid]: { ...w.days[cid], [k]: fn(w.days[cid][k] || { date: k, sessions: [] }) } } });
  coach.do(w => day(w, d => ({ ...d, sessions: [...d.sessions, { id: "lc", status: "faite", by: "coach", sets: [] }] })));
  eleve.do(w => day(w, d => ({ ...d, sessions: [...d.sessions, { id: "le", status: "faite", sets: [] }], water: 4 })));
  srv.down = false; coach.engine.wake(); eleve.engine.wake();
  const both = w => ["lc", "le"].every(id => w().days[cid][k].sessions.some(s => s.id === id)) && w().days[cid][k].water === 4;
  await until(() => both(coach.w) && both(eleve.w), "les deux séances et l'eau, des deux côtés");
  await until(() => !same(coach, eleve).length, "même suivi");
  end();
});

test("retirer un message, une décision : ça disparaît chez l'autre ; rien ne ressuscite", async () => {
  const srv = fakeServer(), { coach, eleve, end } = await duo(srv);
  coach.do(say("m1", "coach", "oups"));
  await until(() => eleve.w().messages.some(m => m.id === "m1"), "reçu");
  coach.do(w => ({ ...w, messages: w.messages.filter(m => m.id !== "m1") }));
  await until(() => !eleve.w().messages.some(m => m.id === "m1"), "retiré chez l'élève");
  await later(120);
  assert.ok(!coach.w().messages.some(m => m.id === "m1"));
  // Annulé avant que ça ne parte : jamais vu ailleurs.
  coach.do(say("m2", "coach", "aussitôt annulé"));
  coach.do(w => ({ ...w, messages: w.messages.filter(m => m.id !== "m2") }));
  await later(400);
  assert.ok(!eleve.w().messages.some(m => m.id === "m2"));
  end();
});

test("coupure entre l'écriture du monde et celle du repère : rien de doublé, rien de perdu", async () => {
  const srv = fakeServer(), { coach, eleve, end } = await duo(srv);
  const save = eleve.db.saveRecs;
  eleve.db.saveRecs = async () => { throw new Error("éteint"); };
  coach.do(say("m1", "coach", "a"));
  await until(() => eleve.w().messages.some(m => m.id === "m1"), "appliqué");
  eleve.stop();
  eleve.db.saveRecs = save;
  const again = device(srv, eleve.acct, eleve.store.disk, { db: eleve.db });
  await again.engine.start();
  coach.do(say("m2", "coach", "b"));
  await until(() => again.w().messages.some(m => m.id === "m2"), "reparti");
  assert.equal(again.w().messages.filter(m => m.id === "m1").length, 1);
  await until(() => !same(coach, again).length, "même suivi");
  coach.stop(); again.stop(); end();
});

test("réponse perdue après un envoi : la reprise ne double rien et ne revient pas en arrière", async () => {
  const srv = fakeServer(), { coach, eleve, end } = await duo(srv);
  srv.dropAfter = 0.5;
  for (let i = 0; i < 12; i++) { coach.do(say(`c${i}`, "coach", `c${i}`)); eleve.do(say(`e${i}`, "eleve", `e${i}`)); await later(25); }
  srv.dropAfter = 0;
  coach.engine.wake(); eleve.engine.wake();
  await until(() => !same(coach, eleve).length && coach.engine.state.pending + eleve.engine.state.pending === 0, "même suivi", 9000);
  assert.equal(coach.w().messages.filter(m => /^[ce]\d+$/.test(m.id)).length, 24);
  assert.equal(new Set(coach.w().messages.map(m => m.id)).size, coach.w().messages.length);
  end();
});

test("deuxième appareil du coach : tout revient, puis les deux se suivent", async () => {
  const srv = fakeServer(), { coach, eleve, end } = await duo(srv);
  coach.do(w => ({ ...w, cards: { ...w.cards, "c-q-1": { done: 5 } }, clients: w.clients.map(c => ({ ...c, notes: [{ id: "n1", at: 1, text: "privé" }] })) }));
  await until(() => coach.engine.state.pending === 0 && coach.engine.state.phase === "ok", "parti");
  const t2 = token(); await srv.api.call("more_device", { t: coach.acct.token, token: t2 });
  const two = device(srv, { ...coach.acct, token: t2 }, { ...emptyWorld("pro"), createdAt: 99 });
  await two.engine.start();
  await until(() => two.engine.state.ready && two.w().clients.length === 1 && !same(two, eleve).length, "tout est revenu");
  assert.equal(two.w().createdAt, coach.w().createdAt);
  assert.ok(eq(two.w().clients[0], coach.w().clients[0]), "fiche entière, argent et notes compris");
  assert.ok(eq(two.w().cards, coach.w().cards));
  assert.equal(two.w().programs.length, coach.w().programs.length);
  two.do(w => ({ ...w, clients: w.clients.map(c => ({ ...c, notes: [...c.notes, { id: "n2", at: 2, text: "du bureau" }], billing: { ...c.billing, price: 200 } })) }));
  await until(() => coach.w().clients[0].notes.length === 2 && coach.w().clients[0].billing.price === 200, "note et tarif arrivés sur le téléphone");
  await later(100);
  assert.ok(!JSON.stringify(eleve.w()).includes("du bureau"));
  // Retiré sur un appareil : il part de l'autre, et de lui seul.
  two.do(w => ({ ...w, messages: [], days: {}, programs: w.programs.filter(p => p.clientId !== cid), checkins: [], decisions: [], clients: [] }));
  await two.engine.setSide("", `x-space:${cid}`, undefined);
  await until(() => !coach.w().clients.length, "retiré du téléphone du coach");
  assert.ok(eleve.w().clients.length === 1 && Object.keys(eleve.w().days[cid]).length > 20, "l'élève garde tout");
  two.stop(); end();
});

test("monde vidé par accident : rien ne s'efface ailleurs, tout revient", async () => {
  const srv = fakeServer(), { coach, eleve, end } = await duo(srv), n = eleve.w().messages.length + Object.keys(eleve.w().days[cid]).length;
  coach.do(w => ({ ...w, messages: [], days: {}, checkins: [], decisions: [] }));
  await until(() => Object.keys(coach.w().days[cid] || {}).length > 20 && coach.w().messages.length > 0, "relu");
  await later(200);
  assert.ok(eleve.w().messages.length + Object.keys(eleve.w().days[cid]).length >= n, "rien perdu chez l'élève");
  assert.ok(coach.logs.some(l => /effacement/.test(l)));
  end();
});

test("monde remplacé (stockage effacé) avec d'anciens repères : on relit, on ne supprime rien", async () => {
  const srv = fakeServer(), { coach, eleve, end } = await duo(srv);
  eleve.stop();
  const again = device(srv, eleve.acct, { ...emptyWorld("suivi"), me: { clientId: cid } }, { db: eleve.db });
  await again.engine.start();
  await until(() => again.w().clients.length === 1 && !same(coach, again).length, "tout est revenu");
  assert.ok(coach.w().messages.length > 0);
  again.stop(); end();
});

test("accès fermé par le coach : l'élève garde tout, plus rien ne passe ; appareil déconnecté : il s'arrête", async () => {
  const srv = fakeServer(), { coach, eleve, end } = await duo(srv), S = coach.engine.spaceOf(cid);
  await srv.api.call("kick", { t: coach.acct.token, id: S.id });
  await until(() => eleve.seen.gone.length === 1, "l'élève l'apprend");
  coach.do(say("m1", "coach", "tu me lis ?"));
  await later(300);
  assert.ok(!eleve.w().messages.some(m => m.id === "m1") && eleve.w().clients.length === 1);
  srv.state.devices.delete(coach.acct.token);
  coach.do(say("m2", "coach", "?"));
  await until(() => coach.seen.out === 1 && coach.engine.state.phase === "out", "déconnecté");
  end();
});

test("note vocale : le fichier suit le message, et part avec lui", async () => {
  const srv = fakeServer(), { coach, eleve, end } = await duo(srv), blob = new Blob([new Uint8Array(random(4000))], { type: "audio/mp4" });
  eleve.blobs.set("b1", blob);
  eleve.do(w => ({ ...w, messages: [...w.messages, { ...msg("v1", "eleve", ""), kind: "vocal", sec: 3, blobId: "b1" }] }));
  await until(() => coach.w().messages.some(m => m.id === "v1") && srv.files.size === 1, "message et fichier partis");
  const got = await coach.engine.fetchBlob("b1");
  assert.equal(got.type, "audio/mp4");
  assert.deepEqual(new Uint8Array(await got.arrayBuffer()), new Uint8Array(await blob.arrayBuffer()));
  assert.equal(await coach.engine.fetchBlob("inconnu"), undefined);
  eleve.do(w => ({ ...w, messages: w.messages.filter(m => m.id !== "v1") }));
  await until(() => srv.files.size === 0 && !coach.w().messages.some(m => m.id === "v1"), "retiré : le fichier aussi");
  end();
});

test("dix élèves ajoutés sans réseau : leurs espaces et leurs liens naissent au retour", async () => {
  const srv = fakeServer(), a = await account(srv, "pro", "coach"), coach = device(srv, a, { ...emptyWorld("pro"), coach: json(demo.coach) });
  await coach.engine.start();
  await until(() => coach.engine.state.ready, "prêt");
  srv.down = true; await later(20);
  coach.do(w => ({ ...w, clients: Array.from({ length: 10 }, (_, i) => ({ ...json(demo.clients[0]), id: `cli_${i}`, firstName: `E${i}`, invite: { code: "x", sentAt: 1 } })) }));
  await later(250);
  srv.down = false; coach.engine.wake();
  await until(() => Array.from({ length: 10 }, (_, i) => coach.engine.link(`cli_${i}`)).every(l => l && l.live), "dix liens prêts", 8000);
  assert.equal(new Set(Array.from({ length: 10 }, (_, i) => coach.engine.link(`cli_${i}`).secret)).size, 10);
  const { door, key } = await secretKeys(coach.engine.link("cli_3").secret, "lien"), box = await openBox(key, "lien", srv.links.get(door).sealed);
  assert.deepEqual([box.c, box.n, box.by.firstName], ["cli_3", "E3", demo.coach.firstName]);
  assert.deepEqual(coach.logs, []);
  coach.stop();
});

test("au hasard : deux heures de vie en accéléré, avec coupures et réponses perdues ; tout le monde finit pareil", async () => {
  const srv = fakeServer(), { coach, eleve, end } = await duo(srv);
  let seed = 42; const rnd = n => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
  srv.latency = 6;
  const keys = ["2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23"];
  const day = (w, k, fn) => ({ ...w, days: { ...w.days, [cid]: { ...w.days[cid], [k]: fn(w.days[cid][k] || { date: k, sessions: [] }) } } });
  const acts = [
    (d, who, i) => d.do(say(`${who}${i}`, who, `n${i}`)),
    (d, who) => d.do(w => ({ ...w, messages: w.messages.map(m => (m.from !== who && !m.seenAt ? { ...m, seenAt: Date.now() } : m)) })),
    (d, who, i) => d.do(w => day(w, keys[i % 4], x => ({ ...x, water: rnd(9) }))),
    (d, who, i) => d.do(w => day(w, keys[i % 4], x => ({ ...x, sessions: [...x.sessions, { id: `l${who}${i}`, status: "en_cours", sets: [{ itemId: "a", set: 1, kg: rnd(100) }] }] }))),
    (d, who, i) => d.do(w => day(w, keys[i % 4], x => ({ ...x, sessions: x.sessions.map(s => (s.status === "en_cours" ? { ...s, status: "faite", sets: [...s.sets, { itemId: "b", set: rnd(5) + 1, kg: 1 }].filter((y, j, l) => l.findIndex(z => z.itemId === y.itemId && z.set === y.set) === j) } : s)) }))),
    (d, who, i) => d.do(w => ({ ...w, clients: w.clients.map(c => ({ ...c, goal: { ...c.goal, text: `but ${who}${i}` } })) })),
    (d, who) => d.do(w => { const mine = w.messages.filter(m => m.from === who && /^(coach|eleve)\d/.test(m.id)); return mine.length ? { ...w, messages: w.messages.filter(m => m !== mine[rnd(mine.length)]) } : w; }),
  ];
  for (let i = 0; i < 160; i++) {
    const who = rnd(2) ? "coach" : "eleve", d = who === "coach" ? coach : eleve;
    acts[rnd(acts.length)](d, who, i);
    if (i % 40 === 10) srv.down = true;
    if (i % 40 === 22) { srv.down = false; coach.engine.wake(); eleve.engine.wake(); }
    if (i === 90) srv.dropAfter = 0.3;
    if (i === 130) srv.dropAfter = 0;
    await later(rnd(14));
  }
  srv.down = false; srv.dropAfter = 0; coach.engine.wake(); eleve.engine.wake();
  await until(() => !coach.engine.state.pending && !eleve.engine.state.pending && !same(coach, eleve).length, "convergence", 12000).catch(e => { throw new Error(`${e.message} : ${same(coach, eleve).slice(0, 6)} (${coach.engine.state.pending}/${eleve.engine.state.pending})`); });
  for (const d of [coach, eleve]) assert.equal(new Set(d.w().messages.map(m => m.id)).size, d.w().messages.length, "aucun double");
  assert.deepEqual([coach.logs, eleve.logs], [[], []]);
  end();
});

test("deux téléphones du même élève : couper puis redonner un partage n'efface jamais rien, nulle part", async () => {
  const srv = fakeServer(), { coach, eleve, end } = await duo(srv);
  await until(() => eleve.engine.state.pending === 0 && eleve.engine.state.phase === "ok", "parti");
  const t2 = token(); await srv.api.call("more_device", { t: eleve.acct.token, token: t2 });
  const two = device(srv, { ...eleve.acct, token: t2 }, { ...emptyWorld("suivi"), createdAt: 99 });
  await two.engine.start();
  await until(() => two.engine.state.ready && two.w().clients.length === 1, "le deuxième téléphone retrouve tout", 6000);
  assert.ok(eq(json(two.w().days), json(eleve.w().days)), "mêmes journées");
  assert.equal(two.w().me.clientId, cid);
  const weights = w => Object.values(w().days[cid]).filter(d => d.weight).length, meals = w => Object.values(w().days[cid]).reduce((n, d) => n + (d.meals || []).length, 0);
  const N = weights(eleve.w), M = meals(eleve.w);
  assert.ok(N > 5 && M > 5);
  srv.page = 7; // lots tout petits : les réglages et les journées arrivent en plusieurs fois
  const share = (d, on) => d.do(w => ({ ...w, clients: w.clients.map(c => ({ ...c, consent: { ...c.consent, corps: on, nutrition: on, off: on ? undefined : { corps: 5, nutrition: 5 } } })) }));
  const settled = () => [coach, eleve, two].every(d => d.engine.state.pending === 0 && d.engine.state.phase === "ok") && eq(json(two.w().days), json(eleve.w().days)) && eq(json(two.w().clients), json(eleve.w().clients));
  for (const [who, on] of [[eleve, false], [two, true], [two, false], [eleve, true], [eleve, false]]) {
    share(who, on);
    await until(() => weights(coach.w) === (on ? N : 0) && settled(), `partage ${on ? "redonné" : "coupé"}`, 8000);
    assert.deepEqual([weights(eleve.w), weights(two.w), meals(eleve.w), meals(two.w)], [N, N, M, M], "rien perdu");
  }
  // Pendant que c'est coupé : une pesée privée suit la personne, pas le coach.
  const k = "2026-12-24";
  two.do(w => ({ ...w, days: { ...w.days, [cid]: { ...w.days[cid], [k]: { date: k, sessions: [], weight: { kg: 61.2, at: 9 } } } } }));
  await until(() => eleve.w().days[cid][k]?.weight?.kg === 61.2 && settled(), "pesée privée sur l'autre téléphone");
  assert.equal(coach.w().days[cid][k]?.weight, undefined);
  // Effacer pour de vrai, une pesée privée : effacée partout.
  eleve.do(w => { const { weight: _w, ...d } = w.days[cid][k]; return { ...w, days: { ...w.days, [cid]: { ...w.days[cid], [k]: d } } }; });
  await until(() => two.w().days[cid][k] && !two.w().days[cid][k].weight && settled(), "effacée sur les deux");
  for (const d of [coach, eleve, two]) assert.deepEqual(d.logs, []);
  end();
});

test("au hasard : un coach et un élève à deux téléphones, partages coupés et redonnés, réseau qui lâche, lots coupés", async () => {
  const srv = fakeServer(), { coach, eleve, end } = await duo(srv);
  const t2 = token(); await srv.api.call("more_device", { t: eleve.acct.token, token: t2 });
  const two = device(srv, { ...eleve.acct, token: t2 }, { ...emptyWorld("suivi"), createdAt: 99 });
  await two.engine.start();
  await until(() => two.engine.state.ready && two.w().clients.length === 1, "retrouvé", 6000);
  let seed = 7; const rnd = n => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
  srv.latency = 5; srv.page = 9;
  let byCoach = 0;
  const noted = new Map(), keys = Array.from({ length: 12 }, (_, i) => `2027-01-${String(i + 1).padStart(2, "0")}`);
  for (let i = 0; i < 90; i++) {
    const d = rnd(2) ? eleve : two, k = keys[i % 12];
    if (i % 9 === 4) { const on = !!rnd(2); d.do(w => ({ ...w, clients: w.clients.map(c => ({ ...c, consent: { ...c.consent, corps: on, forme: !on } })) })); }
    else if (i % 5 === 0) { byCoach++; coach.do(w => ({ ...w, days: { ...w.days, [cid]: { ...w.days[cid], [k]: { ...(w.days[cid][k] || { date: k, sessions: [] }), sessions: [...((w.days[cid][k] || {}).sessions || []), { id: `lc${i}`, status: "faite", sets: [] }] } } } })); }
    else if (!noted.has(k)) { noted.set(k, 60 + i / 10); d.do(w => ({ ...w, days: { ...w.days, [cid]: { ...w.days[cid], [k]: { ...(w.days[cid][k] || { date: k, sessions: [] }), weight: { kg: 60 + i / 10, at: i } } } } })); }
    if (i % 30 === 8) srv.down = true;
    if (i % 30 === 16) { srv.down = false; for (const x of [coach, eleve, two]) x.engine.wake(); }
    if (i === 60) srv.dropAfter = 0.3;
    if (i === 80) srv.dropAfter = 0;
    await later(rnd(16));
  }
  srv.down = false; srv.dropAfter = 0; for (const x of [coach, eleve, two]) x.engine.wake();
  await until(() => [coach, eleve, two].every(x => x.engine.state.pending === 0) && eq(json(two.w().days), json(eleve.w().days)) && !same(coach, eleve).length && !same(coach, two).length, "convergence", 15000);
  for (const [k, kg] of noted) assert.equal(eleve.w().days[cid][k].weight.kg, kg, `pesée du ${k}`);
  assert.equal(Object.values(eleve.w().days[cid]).flatMap(d => d.sessions).filter(s => /^lc/.test(s.id)).length, byCoach, "séances notées par le coach");
  assert.equal(!!coach.w().days[cid][keys[0]]?.weight || [...noted.keys()].some(k => coach.w().days[cid][k]?.weight), eleve.w().clients[0].consent.corps !== false, "le coach ne voit que ce qui est partagé à la fin");
  for (const d of [coach, eleve, two]) assert.deepEqual(d.logs, []);
  end();
});

test("aperçu d'un écran (le monde change puis revient) : rien ne part", async () => {
  const srv = fakeServer(), { coach, eleve, end } = await duo(srv), was = coach.w();
  coach.engine.hold(true);
  coach.do(w => ({ ...w, messages: [], days: {} }));
  await later(250);
  coach.store.world = was;
  coach.engine.hold(false);
  coach.do(say("m1", "coach", "vrai message"));
  await until(() => eleve.w().messages.some(m => m.id === "m1") && !same(coach, eleve).length, "le vrai message part, l'aperçu jamais");
  end();
});

test("élève qui a effacé son compte : tout ce qui venait de lui s'en va, sur chaque appareil du coach ; son nom, ses paiements et les notes du coach restent", async () => {
  const srv = fakeServer(), { coach, eleve, end } = await duo(srv, { blobs: [["voix", new Blob(["x"])]] }), S = coach.engine.spaceOf(cid);
  const more = async (id, world = emptyWorld("pro"), db = undefined) => { const t = token(); await srv.api.call("more_device", { t: coach.acct.token, token: t }); return device(srv, { ...coach.acct, token: t, device: id }, world, { db }); };
  coach.do(w => ({ ...w, clients: w.clients.map(c => ({ ...c, phone: "0612345678", notes: [{ id: "n1", at: 1, text: "à moi" }] })), programs: [...w.programs, { ...json(w.programs.find(p => p.clientId === cid)), id: "modele-a-moi", clientId: undefined }] }));
  eleve.do(w => ({ ...w, clients: w.clients.map(c => ({ ...c, invite: { ...c.invite, joinedAt: 5 } })), messages: [...w.messages, { ...msg("m1", "eleve", ""), kind: "vocal", blobId: "voix" }] }));
  const mac = await more("mac"), late = await more("tard");
  await mac.engine.start(); await late.engine.start();
  await until(() => [coach, mac, late].every(d => d.w().clients[0]?.invite?.joinedAt === 5 && d.w().messages.some(m => m.id === "m1") && d.w().clients[0].phone), "les trois appareils ont tout");
  late.stop(); // éteint pendant l'effacement
  const paid = coach.w().clients[0].billing, size = srv.spaces.size, cards = coach.w().cards;
  eleve.stop();
  srv.spaces.delete(S.id); srv.links.clear();
  coach.engine.wake(); mac.engine.wake();
  const bare = (d, who) => {
    const w = d.w(), c = w.clients[0];
    assert.deepEqual([w.clients.length, c.firstName, c.status, c.endedBy, c.programId, c.phone, c.invite], [1, "Julie", "termine", "eleve", "", "0612345678", undefined], who);
    assert.ok(eq(c.billing, paid) && c.notes[0].text === "à moi" && typeof c.erasedAt === "number", `${who} : argent, notes`);
    assert.deepEqual([Object.keys(w.days), w.messages, w.checkins, w.decisions, w.programs.filter(p => p.clientId)], [[], [], [], [], []], `${who} : rien de lui`);
    assert.ok(w.programs.some(p => p.id === "modele-a-moi"), `${who} : les modèles du coach restent`);
    assert.ok(eq(w.cards, cards), who);
  };
  await until(() => [coach, mac].every(d => d.w().clients[0].erasedAt && d.engine.state.pending === 0 && d.engine.state.phase === "ok"), "les deux l'apprennent");
  bare(coach, "téléphone"); bare(mac, "ordinateur");
  await until(() => !coach.blobs.has("voix"), "sa note vocale aussi");
  for (const d of [coach, mac]) assert.ok(![...d.db.rec.keys()].some(k => k.includes(S.id)), "ni dans ce que l'appareil garde pour comparer");
  // Rallumé après coup, et un appareil tout neuf : la même fiche, réduite.
  const back = await more("tard", late.store.disk, late.db);
  await back.engine.start();
  const neuf = await more("neuf"); await neuf.engine.start();
  await until(() => [back, neuf].every(d => d.w().clients[0]?.erasedAt && d.engine.state.ready), "les autres aussi");
  await later(200);
  bare(back, "rallumé"); bare(neuf, "neuf");
  assert.equal(srv.spaces.size, size - 1, "aucun espace refait pour lui");
  assert.equal(coach.engine.link(cid), null);
  assert.deepEqual([coach.logs, mac.logs, back.logs, neuf.logs], [[], [], [], []]);
  for (const d of [mac, back, neuf]) d.stop();
  end();
});

test("compte effacé avant d'avoir commencé : le coach n'y perd rien, un lien neuf est prêt tout seul", async () => {
  const srv = fakeServer(), { coach, eleve, end } = await duo(srv), S = coach.engine.spaceOf(cid), before = coach.engine.link(cid).secret;
  eleve.stop();
  srv.spaces.delete(S.id); srv.links.clear();
  coach.engine.wake();
  await until(() => coach.engine.link(cid)?.live && coach.engine.link(cid).secret !== before, "lien neuf");
  assert.equal(coach.w().clients[0].erasedAt, undefined);
  assert.deepEqual(coach.seen.gone, []);
  const back = await join(srv, coach);
  await until(() => !same(coach, back).length, "l'élève revient et retrouve tout");
  back.stop(); end();
});

test("ajout annulé avant l'arrivée : l'espace et le lien disparaissent, aussi sur l'autre appareil du coach ; un élève arrivé ne disparaît jamais", async () => {
  const srv = fakeServer(), { coach, eleve, end } = await duo(srv), t2 = token(), n = srv.spaces.size;
  const add = id => w => ({ ...w, clients: [...w.clients, { ...json(demo.clients[0]), id, firstName: id, invite: { code: "x", sentAt: 1, toSend: true } }] });
  const drop = id => w => ({ ...w, clients: w.clients.filter(c => c.id !== id) });
  await srv.api.call("more_device", { t: coach.acct.token, token: t2 });
  const mac = device(srv, { ...coach.acct, token: t2, device: "mac" }, emptyWorld("pro"));
  await mac.engine.start();
  await until(() => mac.w().clients.length === 1 && mac.engine.state.ready, "le Mac a tout");
  coach.do(add("cli_a"));
  await until(() => mac.w().clients.length === 2 && coach.engine.link("cli_a")?.live && srv.spaces.size === n + 1, "ajouté, vu du Mac, lien prêt");
  // Ajouté sur le téléphone, annulé sur le Mac.
  mac.do(drop("cli_a"));
  await until(() => coach.w().clients.length === 1 && srv.spaces.size === n && ![...srv.links.values()].some(l => !srv.spaces.has(l.space)), "plus rien, nulle part");
  assert.equal(coach.engine.link("cli_a"), null);
  // Ajouté puis annulé sans réseau : rien n'en part jamais.
  srv.down = true; await later(20);
  coach.do(add("cli_b")); await later(200); coach.do(drop("cli_b")); await later(200);
  srv.down = false; coach.engine.wake();
  coach.do(say("m1", "coach", "et on continue"));
  await until(() => eleve.w().messages.some(m => m.id === "m1") && mac.w().messages.some(m => m.id === "m1"), "la suite passe");
  await later(150);
  assert.equal(srv.spaces.size, n);
  assert.deepEqual(coach.engine.side("", "x-space:").map(([k]) => k), [`x-space:${cid}`]);
  // Annulé, puis repris aussitôt (« Annuler ») : il a de nouveau un lien.
  coach.do(add("cli_c")); await until(() => coach.engine.link("cli_c")?.live, "lien de C");
  coach.do(drop("cli_c")); await until(() => !coach.engine.link("cli_c"), "lien fermé");
  coach.do(add("cli_c")); await until(() => coach.engine.link("cli_c")?.live && mac.w().clients.some(c => c.id === "cli_c"), "lien de C, de nouveau");
  // Un élève arrivé qui manque soudain à l'écran (défaut de l'app) : son espace reste, l'élève garde tout.
  eleve.do(w => ({ ...w, clients: w.clients.map(c => ({ ...c, invite: { ...c.invite, joinedAt: 5 } })) }));
  await until(() => coach.w().clients.find(c => c.id === cid)?.invite?.joinedAt === 5, "arrivée vue");
  coach.do(drop(cid)); await later(250);
  assert.ok(coach.engine.spaceOf(cid) && eleve.w().clients.length === 1 && !eleve.seen.gone.length);
  assert.deepEqual([coach.logs, mac.logs, eleve.logs], [[], [], []]);
  mac.stop(); end();
});

test("élève arrivé, puis nouveau téléphone ou lien parti chez quelqu'un d'autre : un lien neuf, l'ancien fermé, l'accès coupé quand le coach le veut", async () => {
  const srv = fakeServer(), { coach, eleve, end } = await duo(srv), old = coach.engine.link(cid).secret, joined = w => ({ ...w, clients: w.clients.map(c => ({ ...c, invite: { ...c.invite, joinedAt: 5 } })) });
  eleve.do(joined);
  await until(() => coach.w().clients[0].invite.joinedAt === 5, "arrivée vue");
  assert.equal(await coach.engine.newLink(cid), true);
  await until(() => coach.engine.link(cid).live, "lien neuf déposé, même pour un élève arrivé");
  assert.notEqual(coach.engine.link(cid).secret, old);
  assert.equal(srv.links.has((await secretKeys(old, "lien")).door), false);
  const two = await join(srv, coach);
  await until(() => !same(coach, two).length, "le nouveau téléphone a tout");
  assert.deepEqual([await coach.engine.kick(cid), await coach.engine.newLink(cid)], [{}, true]);
  await until(() => eleve.seen.gone.length === 1 && two.seen.gone.length === 1, "tout le monde dehors");
  const back = await join(srv, coach);
  back.do(say("e1", "eleve", "me revoilà"));
  await until(() => coach.w().messages.some(m => m.id === "e1"), "de retour");
  back.stop(); two.stop(); end();
});

test("quelqu'un entre avec le lien de l'élève : elle l'apprend, même app fermée entre-temps ; « c'était moi » vaut pour tous ses appareils ; « non » le coupe", async () => {
  const srv = fakeServer(), { coach, eleve, end } = await duo(srv), guest = d => d.engine.state.guest;
  await later(200);
  assert.deepEqual([guest(eleve), guest(coach)], [null, null], "seule dans son suivi : rien à dire");
  // Un autre appareil du même compte (l'icône de l'écran d'accueil).
  const icon = { ...eleve.acct, token: token() };
  await srv.api.call("more_device", { t: eleve.acct.token, token: icon.token });
  const own = device(srv, icon, { ...emptyWorld("suivi"), me: { clientId: cid } });
  await own.engine.start();
  await until(() => own.w().clients.length && own.engine.state.ready, "l'icône a tout");
  assert.equal(guest(eleve), null, "le même compte n'est pas un inconnu");
  const two = await join(srv, coach);
  await until(() => guest(eleve) && guest(own), "les deux appareils l'apprennent");
  assert.deepEqual([guest(eleve).on, guest(two), guest(coach)], ["Mac", null, null], "celui qui entre n'apprend rien d'elle");
  // Fermée puis rouverte : la question est toujours là.
  eleve.stop(); await eleve.engine.idle();
  const again = device(srv, eleve.acct, eleve.store.disk, { db: eleve.db });
  await again.engine.start();
  assert.equal(guest(again).on, "Mac");
  await again.engine.known();
  assert.equal(guest(again), null);
  await until(() => guest(own) === null, "répondu sur un appareil, répondu partout");
  // Un second inconnu : la question revient, et « non » les met tous dehors.
  const three = await join(srv, coach);
  await until(() => guest(again) && guest(own), "nouvelle arrivée, nouvelle question");
  srv.down = true;
  await assert.rejects(again.engine.cutOthers(), { name: "Offline" });
  assert.ok(guest(again), "sans réseau, rien n'est dit coupé");
  srv.down = false;
  assert.deepEqual(await again.engine.cutOthers(), {});
  await until(() => two.seen.cut === 1 && three.seen.cut === 1, "dehors, et ils le savent : leur appareil oublie tout");
  assert.deepEqual([two.engine.stopped, two.seen.gone, own.seen.cut, again.seen.cut, coach.seen.cut], [true, [], 0, 0, 0]);
  await until(() => !guest(own), "plus rien à demander");
  assert.equal(guest(again), null);
  again.do(say("e1", "eleve", "c'est réglé"));
  await until(() => coach.w().messages.some(m => m.id === "e1") && own.w().messages.some(m => m.id === "e1"), "elle, toujours reliée");
  assert.equal(srv.links.size, 0, "le lien est fermé");
  assert.deepEqual(await coach.engine.cutOthers(), { error: "space" });
  for (const d of [own, again, two, three]) d.stop();
  end();
});

test("sans réseau, l'écran le dit d'un bloc (jamais « envoi » à chaque essai) et sait ce qui n'est pas parti", async () => {
  const srv = fakeServer(), { coach, eleve, end } = await duo(srv), seen = new Set();
  assert.equal(coach.engine.unsent(cid, "msg:m1"), true);
  srv.down = true; await until(() => coach.engine.state.phase === "off", "coupé");
  coach.do(say("m1", "coach", "tu l'auras plus tard"));
  await until(() => coach.engine.state.pending > 0, "en attente");
  for (let i = 0; i < 60; i++) { seen.add(coach.engine.state.phase); await later(40); }
  assert.deepEqual([...seen], ["off"]);
  assert.equal(coach.engine.unsent(cid, "msg:m1"), true);
  srv.down = false; coach.engine.wake();
  await until(() => eleve.w().messages.some(m => m.id === "m1") && coach.engine.state.phase === "ok", "parti");
  assert.equal(coach.engine.unsent(cid, "msg:m1"), false);
  end();
});

test("vitesse : 100 élèves et un an de suivi se balaient en un clin d'œil", async () => {
  const srv = fakeServer(), a = await account(srv, "pro", "coach"), base = coachWorld();
  const w = { ...base, clients: [], days: {}, messages: [], programs: [], checkins: [], decisions: [] };
  for (let i = 0; i < 6; i++) for (const c of base.clients) {
    const id = `${c.id}_${i}`, own = l => l.filter(x => x.clientId === c.id).map(x => ({ ...x, id: `${x.id}_${i}`, clientId: id }));
    w.clients.push({ ...c, id }); w.days[id] = base.days[c.id] || {};
    for (const k of ["messages", "programs", "checkins", "decisions"]) w[k].push(...own(base[k]));
  }
  const d = device(srv, a, w);
  await d.engine.start();
  await until(() => d.engine.state.ready && d.engine.state.pending === 0 && d.engine.state.phase === "ok", "tout est parti", 120000);
  let ms = Infinity; // le meilleur essai : une machine occupée ne compte pas
  for (let i = 0; i < 40; i++) { const t = performance.now(); d.engine.scan(); ms = Math.min(ms, performance.now() - t); }
  assert.ok(ms < 25, `un balayage prend ${ms.toFixed(1)} ms`);
  console.log(`balayage de ${w.clients.length} élèves : ${ms.toFixed(1)} ms`);
});
