// @ts-check
// N-01 : la file « À traiter » n'est jamais coupée en silence. Au retour d'absence (6 janv.), la démo compte plus de
// 12 sujets : le moteur les donne tous, « Tout roule » ne liste aucun élève qui a une carte, la reprise prévue est
// rangée avec l'argent dû, et la vue dit ce qu'elle replie (« 9 paiements en retard · 1 400 € »).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { foldLines } from "../../src/views/coach/queue.js";

const T0 = Date.parse("2026-12-21T09:30:00+01:00");

/** Démo du 21 déc., Antoine (ou le premier élève actif) en pause jusqu'au 4 janv., puis retour le 6 janv. */
function back() {
  let w = simulate({ seed: 7, now: T0 });
  const ant = w.clients.find(c => /antoine/i.test(c.firstName || "")) || w.clients.find(c => !c.status || c.status === "actif");
  assert.ok(ant);
  w = E.setClientStatus(w, { clientId: ant.id, status: "en_pause", until: "2027-01-04" }, T0);
  for (const day of ["2027-01-04T10:00:00+01:00", "2027-01-06T10:00:00+01:00"]) w = E.syncWorld(w, Date.parse(day));
  return { w, now: Date.parse("2027-01-06T10:00:00+01:00"), ant };
}

test("N-01 : le moteur rend toute la file, jamais 12 cartes coupées", () => {
  const { w, now } = back();
  const q = E.queue(w, now);
  assert.ok(q.length > E.MAX_CARDS, `plus de ${E.MAX_CARDS} sujets ce jour-là (${q.length})`);
  const late = q.filter(c => c.type === "activite" && c.ref && c.ref.kind === "paiement");
  const due = w.clients.flatMap(c => (c.billing && Array.isArray(c.billing.payments) ? c.billing.payments : [])
    .filter(p => p && p.status !== "paye" && p.id && q.some(k => k.ref && k.ref.paymentId === p.id)));
  assert.equal(late.length, due.length, "chaque impayé a sa carte");
  assert.ok(late.length > 0, "il y a de l'argent dû dans la file");
});

test("N-01 : « Tout roule » ne liste aucun élève qui a encore un sujet dans la file", () => {
  const { w, now } = back();
  const busy = new Set(E.queue(w, now).flatMap(c => [c.clientId, ...(c.ref && Array.isArray(c.ref.clientIds) ? c.ref.clientIds : [])]));
  for (const x of E.allClear(w, now)) assert.ok(!busy.has(x.clientId), `${x.clientId} a une carte et serait dit « Tout roule »`);
});

test("N-03 : la reprise prévue est rangée avec l'argent dû, et sa carte dit que la date est passée", () => {
  const { w, now, ant } = back();
  const q = E.queue(w, now);
  const card = q.find(c => c.clientId === ant.id && c.ref && c.ref.kind === "reprise");
  assert.ok(card, "carte de reprise");
  assert.equal(card.title, `${ant.firstName} : reprise prévue le 4 janv.`);
  assert.match(card.why, /date de reprise passée/);
  const firstBravo = q.findIndex(c => c.type === "bravo");
  if (firstBravo >= 0) assert.ok(q.indexOf(card) < firstBravo, "avant les bravos");
});

test("N-04 : « échéance du 9 déc. » sans double point", () => {
  const { w, now } = back();
  for (const c of E.queue(w, now)) assert.ok(!/\.\.(\s|$)/.test(c.why), `double point : ${c.why}`);
});

test("N-01 : ce que la vue replie est nommé, l'argent d'abord avec son montant", () => {
  const { w, now } = back();
  const q = E.queue(w, now);
  const pays = q.filter(c => c.ref && c.ref.kind === "paiement");
  const lines = foldLines(q, "élève");
  assert.equal(lines[0].key, "paiement");
  const sum = pays.reduce((s, c) => s + c.ref.amount, 0);
  assert.match(lines[0].text, new RegExp(`^${pays.length} paiements? en retard · `));
  assert.ok(lines[0].text.replace(/\s/g, "").includes(`${sum}€`), `${lines[0].text} : ${sum} €`);
  assert.equal(lines[1].key, "reprise");
  assert.ok(lines.every(l => !/undefined|NaN/.test(l.text)));
  const dec = lines.find(l => l.key === "decrochage");
  if (dec) assert.match(dec.text, /^\d+ élèves? à relancer$/);
});
