import { test } from "node:test";
import assert from "node:assert/strict";
import { simulate } from "../../src/demo/simulate.js";
import { emptyWorld } from "../../src/lib/store.js";
import { applyPrivate, applyShared, blobsIn, dropClient, privateEntries, privateFor, privateOf, sharedEntries, sharedOf } from "../../src/sync/proj.js";
import { eq } from "../../src/sync/merge.js";

const NOW = Date.UTC(2026, 11, 22, 17, 0);
const demo = simulate({ seed: 7, now: NOW });
const json = v => JSON.parse(JSON.stringify(v));
/** Tout ce que cette personne range, puis un appareil neuf qui le reçoit (privé d'abord, comme en vrai). */
function rebuild(w, role, cids) {
  const priv = new Map(privateEntries(w, role).map(e => [e.id, e.get()]).filter(([, v]) => v !== undefined).map(([k, v]) => [k, json(v)]));
  let n = { ...emptyWorld(role === "coach" ? "pro" : "suivi"), createdAt: 1, me: { clientId: role === "eleve" ? cids[0] : null } };
  for (const [id, v] of priv) n = applyPrivate(n, id, undefined, v, role);
  for (const cid of cids) for (const e of sharedEntries(w, cid, role)) { const v = e.get(); if (v !== undefined) n = applyShared(n, cid, e.id, undefined, json(v), role, privateFor(e.id, cid, role, k => priv.get(k))); }
  if (role === "eleve") n = applyShared(n, cids[0], "coach", undefined, json(sharedOf(w, cids[0], "coach", w.coach, "coach")), role);
  return n;
}
const byId = l => [...l].sort((a, b) => (a.id < b.id ? -1 : 1));

test("coach : un appareil neuf retrouve tout (élèves, argent, notes, modèles, file)", () => {
  const ids = demo.clients.map(c => c.id), n = rebuild(demo, "coach", ids);
  assert.ok(ids.length >= 15);
  assert.ok(eq(n.coach, json(demo.coach)), "profil");
  for (const c of demo.clients) assert.ok(eq(n.clients.find(x => x.id === c.id), json(c)), `élève ${c.firstName}`);
  for (const k of ["programs", "messages", "checkins", "decisions"]) {
    const mine = demo[k].filter(x => !x.clientId || ids.includes(x.clientId));
    assert.equal(n[k].length, mine.length, k);
    for (const [i, x] of byId(mine).entries()) assert.ok(eq(byId(n[k])[i], json(x)), `${k} ${x.id}`);
  }
  for (const id of ids) assert.ok(eq(n.days[id] || {}, json(demo.days[id] || {})), `journées ${id}`);
  assert.ok(eq(n.cards, json(demo.cards)));
  assert.equal(n.createdAt, demo.createdAt);
});

test("coach : ses notes, l'argent, ses étiquettes et ses modèles ne partent jamais chez l'élève", () => {
  for (const c of demo.clients) for (const e of sharedEntries(demo, c.id, "coach")) {
    const t = JSON.stringify(e.get());
    for (const k of ['"billing"', '"coachNotes"', '"tags"', '"revenueBefore"', '"templateId"', '"payments"']) assert.ok(!t.includes(k), `${k} dans ${e.id}`);
    if (e.id === "client") assert.ok(!t.includes('"notes"') && !t.includes('"phone"'));
  }
  // Ses chiffres d'avant et son message type restent chez lui : l'élève reçoit le sien, pas le modèle.
  const w = { ...demo, coach: { ...demo.coach, revenueBefore: { month: 1 }, hello: "Bienvenue [prénom] !" } };
  const seen = JSON.stringify(sharedOf(w, "x", "coach", w.coach, "coach"));
  assert.ok(!seen.includes("revenueBefore") && !seen.includes("[prénom]") && !seen.includes('"hello"'));
});

test("élève : ce qu'il coupe ne part pas, et il le retrouve sur son autre appareil", () => {
  const cid = demo.me.clientId, base = demo.clients.find(c => c.id === cid);
  const consent = { ...base.consent, corps: false, forme: false, nutrition: false, photos: false, off: { corps: 1, forme: 1, nutrition: 1, photos: 1 }, said: { nutrition: 2 } };
  const w = { ...demo, clients: [{ ...base, consent, hideWeight: true }], assistant: { [cid]: [{ id: "as1", q: "question privée", at: 1 }] } };
  const days = Object.values(w.days[cid]);
  assert.ok(days.some(d => d.weight) && days.some(d => d.meals && d.meals.length) && days.some(d => d.readiness), "de quoi cacher");
  const all = sharedEntries(w, cid, "eleve").map(e => [e.id, e.get()]);
  for (const [id, v] of all) if (id.startsWith("day:")) { assert.ok(!v.weight && !v.meals && !v.habits && !v.photos, id); if (v.readiness) assert.ok(v.readiness.pain && v.readiness.sleepH === undefined, "seulement une douleur transmise pour sa sécurité"); }
  const t = JSON.stringify(all);
  assert.ok(!t.includes("question privée") && !t.includes("hideWeight") && !t.includes('"off"') && !t.includes('"nutrition":2'), "sa réponse « Garder pour moi » non plus");
  const n = rebuild(w, "eleve", [cid]);
  assert.ok(eq(n.days[cid], json(w.days[cid])), "journées");
  assert.ok(eq(n.assistant, w.assistant));
  const c = n.clients[0];
  assert.equal(c.hideWeight, true);
  assert.ok(eq(c.consent, consent));
  assert.deepEqual([c.notes, c.tags, c.billing.payments], [[], [], []], "l'argent et les notes du coach restent chez le coach");
});

test("élève : le cycle partagé en « phase » ne dit que règles ou non ; pas partagé, il ne part pas", () => {
  const cid = demo.me.clientId, c0 = demo.clients.find(c => c.id === cid), day = { date: "2026-12-20", sessions: [], cycle: { flow: "fort", feel: 1 } };
  const mk = cycle => ({ ...demo, clients: [{ ...c0, cycle: { enabled: true, regular: true }, consent: { ...c0.consent, cycle } }], days: { [cid]: { "2026-12-20": day } } });
  const seen = w => Object.fromEntries(sharedEntries(w, cid, "eleve").map(e => [e.id, e.get()]));
  const off = seen(mk("rien")), on = seen(mk("phase"));
  assert.equal(off["day:2026-12-20"].cycle, undefined);
  assert.equal(off.client.cycle, undefined);
  assert.deepEqual(on["day:2026-12-20"].cycle, { flow: "moyen" });
  assert.equal(on.client.cycle.enabled, true);
  // « Aucun » part aussi : sans lui, son coach lirait encore « règles » quand l'élève a dit qu'elles sont finies. Un ressenti seul, lui, ne part pas.
  const none = seen({ ...mk("phase"), days: { [cid]: { "2026-12-20": { ...day, cycle: { flow: "aucun", feel: 3 } }, "2026-12-19": { ...day, date: "2026-12-19", cycle: { feel: 1 } } } } });
  assert.deepEqual([none["day:2026-12-20"].cycle, none["day:2026-12-19"].cycle], [{ flow: "aucun" }, undefined]);
  assert.deepEqual(privateOf(mk("rien"), "day:2026-12-20", "eleve"), { cycle: day.cycle });
});

test("élève qui garde ses repas : sa journée type, son repère et ses suivis restent aussi ; ceux du coach passent", () => {
  const cid = demo.me.clientId, c0 = demo.clients.find(c => c.id === cid), food = [{ name: "Tartiflette secrète", g: 300, kcal: 600, protein: 20, carbs: 50, fat: 30 }];
  const own = { mealPlan: { at: 1, by: "eleve", meals: [{ id: "m1", moment: "midi", foods: food }], note: "mot secret" }, targets: { kcal: 2347, protein: 111, by: "eleve" },
    trackers: [{ id: "t1", name: "Café secret", kind: "compte", icon: "coffee", by: "eleve" }, { id: "t2", name: "Eau", kind: "compte", icon: "droplet", by: "coach" }], ownTrackers: [{ id: "t3", name: "Cigarettes", kind: "compte", icon: "x" }] };
  const day = Object.keys(demo.days[cid]).pop(), wrote = { ...demo.days[cid][day], track: { t1: 4, t2: 3 }, own: { t3: 7 }, plan: { skip: { m1: 5 } } };
  const world = nutrition => ({ ...demo, clients: [{ ...c0, consent: { ...c0.consent, nutrition }, ...own }], days: { [cid]: { ...demo.days[cid], [day]: wrote } } });
  const sent = w => JSON.stringify(sharedEntries(w, cid, "eleve").map(e => e.get()));
  const on = sent(world(true));
  for (const x of ["Tartiflette secrète", '"kcal":2347', "Café secret", '"skip"']) assert.ok(on.includes(x), `partagés, ${x} part`);
  assert.ok(!on.includes("Cigarettes") && !on.includes('"t3"'), "gardé pour soi : jamais, même partagés");
  const off = world(false), t = sent(off);
  for (const x of ["secrète", "mot secret", '"kcal":2347', "Café", '"t1"', "Cigarettes", '"t3"', '"skip"']) assert.ok(!t.includes(x), `${x} part quand même`);
  assert.ok(t.includes('"Eau"'), "ce que le coach demande de suivre reste chez lui");
  // Son autre appareil, lui, retrouve tout.
  const n = rebuild(off, "eleve", [cid]);
  for (const k of ["mealPlan", "targets", "trackers", "ownTrackers"]) assert.ok(eq(n.clients[0][k], json(off.clients[0][k])), k);
  assert.ok(eq(n.days[cid][day], json(wrote)));
  // Le coach en écrit une : la sienne, entière, jamais un mélange des deux ; le reste ne bouge pas.
  const mine = sharedOf(off, cid, "client", off.clients[0], "eleve"), plan = { at: 9, by: "coach", meals: [{ id: "c1", moment: "soir", foods: [] }] };
  const got = applyShared(off, cid, "client", mine, { ...mine, mealPlan: plan, targets: { kcal: 2100, protein: 105 } }, "eleve").clients[0];
  assert.deepEqual([got.mealPlan, got.targets, got.trackers.length, got.ownTrackers.length], [plan, { kcal: 2100, protein: 105 }, 2, 1]);
  // Il change autre chose : rien de privé ne bouge.
  const calm = applyShared(off, cid, "client", mine, { ...mine, goal: { ...mine.goal, text: "neuf" } }, "eleve").clients[0];
  assert.deepEqual([calm.goal.text, calm.mealPlan, calm.targets, calm.trackers], ["neuf", own.mealPlan, own.targets, own.trackers]);
});

test("élève : ce que le coach change arrive sans toucher au privé", () => {
  const cid = demo.me.clientId, c0 = demo.clients.find(c => c.id === cid), w = { ...demo, clients: [{ ...c0, consent: { ...c0.consent, corps: false } }] };
  const date = Object.keys(w.days[cid]).find(k => w.days[cid][k].weight), mine = sharedOf(w, cid, `day:${date}`, w.days[cid][date], "eleve");
  const n = applyShared(w, cid, `day:${date}`, mine, { ...mine, water: 3 }, "eleve");
  assert.equal(n.days[cid][date].water, 3);
  assert.deepEqual(n.days[cid][date].weight, w.days[cid][date].weight);
  const me = sharedOf(w, cid, "client", w.clients[0], "eleve"), m = applyShared(w, cid, "client", me, { ...me, goal: { ...me.goal, text: "neuf" } }, "eleve");
  assert.equal(m.clients[0].goal.text, "neuf");
  assert.ok(eq(m.clients[0].consent, w.clients[0].consent));
});

test("messages : rangés à leur heure ; retirés, remplacés ; un élève parti emporte tout ce qui parle de lui", () => {
  const cid = demo.me.clientId, m = (id, at) => ({ id, at, clientId: cid, from: "eleve", kind: "texte", text: id });
  let w = { ...demo, messages: [m("a", 10), m("c", 30)] };
  w = applyShared(w, cid, "msg:b", undefined, m("b", 20), "coach");
  assert.deepEqual(w.messages.map(x => x.id), ["a", "b", "c"]);
  w = applyShared(w, cid, "msg:a", m("a", 10), undefined, "coach");
  assert.deepEqual(w.messages.map(x => x.id), ["b", "c"]);
  assert.equal(applyShared(w, cid, "client", w.clients[0], undefined, "coach"), w, "un élève ne s'efface pas par là");
  const n = dropClient(w, cid);
  assert.ok(!n.clients.some(c => c.id === cid) && !n.messages.length && !n.days[cid] && !n.programs.some(p => p.clientId === cid));
});

test("fichiers cités : notes vocales, réponses de bilan, photos", () => {
  assert.deepEqual(blobsIn("msg:1", { blobId: "b1" }), ["b1"]);
  assert.deepEqual(blobsIn("checkin:1", { reply: { blobId: "b2" } }), ["b2"]);
  assert.deepEqual(blobsIn("day:x", { photos: [{ blobId: "b3" }, {}] }), ["b3"]);
  assert.deepEqual(blobsIn("client", { blobId: "x" }), []);
  assert.deepEqual(blobsIn("msg:1", undefined), []);
});

test("projections : idempotentes (le coach qui renvoie ce qu'il a reçu ne change rien)", () => {
  const cid = demo.me.clientId, c0 = demo.clients.find(c => c.id === cid), w = { ...demo, clients: [{ ...c0, consent: { ...c0.consent, forme: false } }] };
  const seen = Object.fromEntries(sharedEntries(w, cid, "eleve").map(e => [e.id, json(e.get() ?? null)]));
  let coach = { ...emptyWorld("pro"), coach: json(demo.coach) };
  for (const id in seen) if (seen[id]) coach = applyShared(coach, cid, id, undefined, seen[id], "coach");
  for (const e of sharedEntries(coach, cid, "coach")) if (e.id !== "coach") assert.ok(eq(json(e.get()), seen[e.id]), e.id);
  // Et ses propres masques, relus chez lui, ne changent plus rien.
  const again = { ...coach, me: { clientId: cid } };
  for (const e of sharedEntries(again, cid, "eleve")) assert.ok(eq(json(e.get() ?? null), seen[e.id]), `relu ${e.id}`);
});
