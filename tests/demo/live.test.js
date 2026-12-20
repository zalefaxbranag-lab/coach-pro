// @ts-check
// Direct de la démo : Julie fait sa séance en direct, la douleur au genou fait passer la carte Sécurité en tête.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import {
  LIVE_STEPS, startLive, tickLive, stepLive, pauseLive, resumeLive, setLiveSpeed, resetLive, liveState, nextLiveDelay,
} from "../../src/demo/live.js";

/** @typedef {import("../../src/lib/types.js").World} World */

const NOW = Date.parse("2026-12-20T09:30:00Z");
const BASE = simulate({ now: NOW });
const SNAP = JSON.stringify(BASE);
const FORBIDDEN = /\b(trait(er|e|é|ée|és|ées|ement|ements)|soign\w*|guéri\w*|rééducation|diagnostic\w*|thérapi\w*|patient(e|s|es)?|ordonnance\w*|prescription\w*)\b/i;

/** Séance de Julie aujourd'hui. @param {World} w @param {number} now */
const julieLog = (w, now) => {
  const c = E.clientOf(w, "julie");
  return c ? (E.daysOf(w, "julie")[E.todayOf(c, now)] || { sessions: [] }).sessions[0] : undefined;
};

test("dix étapes, chacune décrite en français", () => {
  assert.equal(LIVE_STEPS.length, 10);
  assert.equal(new Set(LIVE_STEPS.map(s => s.id)).size, 10);
  assert.equal(LIVE_STEPS[3].id, "douleur");
  for (const s of LIVE_STEPS) {
    assert.ok(s.label && s.result && s.delayMs > 0 && typeof s.apply === "function", s.id);
    assert.doesNotMatch(`${s.label} ${s.result}`, FORBIDDEN, s.id);
  }
  assert.ok(Object.isFrozen(LIVE_STEPS));
});

test("de bout en bout à ×1 : douleur au genou → carte Sécurité de Julie en tête de file", () => {
  let w = startLive(BASE, NOW, 1);
  assert.notEqual(w, BASE);
  assert.equal(tickLive(w, NOW), w, "rien d'échu : même monde");
  let t = NOW;
  /** @type {string[]} */
  const labels = [];
  for (let i = 0; i < LIVE_STEPS.length; i++) {
    const d = nextLiveDelay(w, t);
    assert.equal(d, LIVE_STEPS[i].delayMs, `attente avant ${LIVE_STEPS[i].id}`);
    assert.equal(tickLive(w, t + /** @type {number} */ (d) - 1), w, `${LIVE_STEPS[i].id} pas encore`);
    t += /** @type {number} */ (d);
    const n = tickLive(w, t);
    assert.notEqual(n, w, `${LIVE_STEPS[i].id} jouée`);
    w = n;
    const st = liveState(w, t);
    assert.equal(st.step, i + 1);
    labels.push(st.label);
    if (LIVE_STEPS[i].id === "debut") assert.equal(julieLog(w, t)?.status, "en_cours");
    if (LIVE_STEPS[i].id === "douleur") {
      const q = E.queue(w, t);
      assert.equal(q[0].type, "securite");
      assert.equal(q[0].clientId, "julie");
      assert.equal(q[0].ref && q[0].ref.zone, "genou");
      assert.equal(q[0].rank, 1);
      const log = julieLog(w, t);
      assert.ok(log && log.subs.length > 0, "exercice sollicitant le genou remplacé");
      assert.equal(log.mode, "prudente");
      const plan = E.todayFor(w, "julie", t);
      assert.ok(plan && plan.items.every(it => !it.zones.includes("genou") || it.done >= it.sets.length), "plus rien sur le genou");
    }
  }
  const end = liveState(w, t);
  assert.equal(end.done, true);
  assert.equal(end.running, false);
  assert.equal(end.next, null);
  assert.ok(labels.some(l => l.startsWith("Série notée · ")), labels.join(" | "));
  const log = julieLog(w, t);
  assert.ok(log);
  assert.equal(log.status, "faite");
  assert.equal(log.rpe, 7);
  assert.ok(log.note && /genou/i.test(log.note));
  assert.equal(log.sets.length, 5);
  for (let i = 1; i < log.sets.length; i++) assert.ok(log.sets[i].at >= log.sets[i - 1].at, "séries dans l'ordre");
  const last = w.messages[w.messages.length - 1];
  assert.equal(last.clientId, "julie");
  assert.equal(last.from, "eleve");
  assert.equal(E.queue(w, t)[0].clientId, "julie", "la Sécurité de Julie reste en tête");
  assert.equal(tickLive(w, t + 3600000), w, "fini : plus rien ne bouge");
  assert.equal(stepLive(w, t), w);
  assert.equal(JSON.stringify(BASE), SNAP, "le monde de départ n'est jamais modifié");
});

test("onglet endormi : tout ce qui est échu est rejoué, chaque étape à son heure", () => {
  const w = tickLive(startLive(BASE, NOW, 1), NOW + 3600000);
  assert.equal(liveState(w, NOW + 3600000).done, true);
  const log = julieLog(w, NOW);
  assert.ok(log && log.status === "faite");
  assert.equal(log.startedAt, NOW + 15000, "séance commencée à 15 s");
  const finAt = LIVE_STEPS.slice(0, 9).reduce((s, x) => s + x.delayMs, 0);
  assert.equal(log.endedAt, NOW + finAt, "finie à l'heure du scénario, pas au réveil");
});

test("pause, reprise, étape suivante, vitesse ×4", () => {
  let w = startLive(BASE, NOW, 1);
  w = pauseLive(w, NOW + 2000);
  assert.equal(liveState(w, NOW + 2000).paused, true);
  assert.equal(nextLiveDelay(w, NOW + 2000), null);
  assert.equal(tickLive(w, NOW + 3600000), w, "en pause : rien ne se joue");
  w = resumeLive(w, NOW + 60000);
  assert.equal(nextLiveDelay(w, NOW + 60000), 3000, "le temps de pause ne compte pas");
  assert.equal(tickLive(w, NOW + 62999), w);
  w = tickLive(w, NOW + 63000);
  assert.equal(liveState(w, NOW + 63000).step, 1);
  // Étape suivante tout de suite, même en pause (et la pause reste).
  const p = pauseLive(w, NOW + 64000);
  const s = stepLive(p, NOW + 65000);
  assert.equal(liveState(s, NOW + 65000).step, 2);
  assert.equal(liveState(s, NOW + 65000).paused, true);
  assert.equal(julieLog(s, NOW)?.status, "en_cours");
  // ×4 : quatre fois plus vite, sans sauter d'étape.
  let f = startLive(BASE, NOW, 4);
  assert.equal(nextLiveDelay(f, NOW), 1250);
  f = tickLive(f, NOW + 1250);
  assert.equal(liveState(f, NOW + 1250).step, 1);
  assert.equal(nextLiveDelay(f, NOW + 1250), 2500);
  f = setLiveSpeed(f, 1, NOW + 2250); // 1 s plus tard (4 s de scénario) : 6 s restent à ×1
  assert.equal(nextLiveDelay(f, NOW + 2250), 6000);
  assert.equal(liveState(f, NOW + 2250).step, 1);
  assert.equal(setLiveSpeed(f, 3, NOW), f, "vitesse inconnue : même monde");
  assert.equal(startLive(f, NOW), f, "déjà lancé : même monde");
});

test("réinitialiser remet Julie et la file comme avant le direct, sans toucher aux autres", () => {
  const done = tickLive(startLive(BASE, NOW, 1), NOW + 3600000);
  const t = NOW + 3600000;
  const r = resetLive(done, BASE);
  assert.ok(!("live" in r));
  assert.deepEqual(E.queue(r, t), E.queue(BASE, t));
  assert.deepEqual(E.daysOf(r, "julie"), E.daysOf(BASE, "julie"));
  assert.deepEqual(r.messages.filter(m => m.clientId === "julie"), BASE.messages.filter(m => m.clientId === "julie"));
  assert.deepEqual(r.decisions.filter(d => d.clientId === "julie"), BASE.decisions.filter(d => d.clientId === "julie"));
  for (const c of r.clients) if (c.id !== "julie") assert.equal(E.daysOf(r, c.id), E.daysOf(done, c.id), `${c.id} intact`);
  assert.equal(E.todayFor(r, "julie", t)?.kind, "seance");
  assert.deepEqual(E.canStartSession(r, "julie", t), { ok: true, why: "" });
  // Et on peut relancer.
  const again = tickLive(startLive(r, t, 1), t + 3600000);
  assert.equal(liveState(again, t + 3600000).done, true);
});

test("à ×4 : douleur vers 30 s, tout le direct en 2 min 30", () => {
  const due = LIVE_STEPS.reduce((acc, s) => { acc.push((acc.length ? acc[acc.length - 1] : 0) + s.delayMs); return acc; }, /** @type {number[]} */ ([]));
  const pain = LIVE_STEPS.findIndex(s => s.id === "douleur");
  assert.equal(due[pain] / 4, 30000, "douleur à 30 s");
  assert.equal(due[due.length - 1] / 4, 150000, "fin du direct à 2 min 30");
  // Et pour de vrai, à ×4 : rien avant, tout après.
  const w = startLive(BASE, NOW, 4);
  assert.equal(liveState(tickLive(w, NOW + 29999), NOW + 29999).step, pain);
  assert.equal(liveState(tickLive(w, NOW + 30000), NOW + 30000).step, pain + 1);
  assert.equal(liveState(tickLive(w, NOW + 149999), NOW + 149999).done, false);
  assert.equal(liveState(tickLive(w, NOW + 150000), NOW + 150000).done, true);
});

test("world.live.cursor : la série en cours, pour que la vue de séance suive le direct", () => {
  let w = startLive(BASE, NOW, 1);
  assert.equal(/** @type {any} */ (w).live.cursor, null, "pas encore en séance");
  let t = NOW;
  /** @type {any[]} */
  const seen = [];
  for (let i = 0; i < LIVE_STEPS.length; i++) {
    t += /** @type {number} */ (nextLiveDelay(w, t));
    w = tickLive(w, t);
    const cur = /** @type {any} */ (w).live.cursor;
    const id = LIVE_STEPS[i].id;
    if (id === "forme" || id === "fin" || id === "message") { assert.equal(cur, null, `${id} : hors séance`); continue; }
    assert.ok(cur, `${id} : une série en cours`);
    const log = julieLog(w, t);
    assert.equal(cur.logId, log && log.id);
    const plan = E.todayFor(w, "julie", t);
    const it = plan && plan.items.find(x => x.itemId === cur.itemId);
    assert.ok(it, `${id} : l'exercice est dans la séance`);
    assert.equal(cur.exerciseId, it.exerciseId, `${id} : exercice réellement fait`);
    assert.equal(cur.setIndex, it.done, `${id} : séries déjà notées`);
    assert.ok(it.sets.length > it.done, `${id} : il reste des séries à faire`);
    assert.notEqual(it.blockType, "mobilite", `${id} : ni échauffement ni mobilité`);
    seen.push({ id, ...cur, zones: it.zones });
  }
  // Avant la douleur : l'exercice qui sollicite le genou ; après : le remplaçant, plus le genou.
  const before = seen.find(x => x.id === "serie_1"), after = seen.find(x => x.id === "douleur");
  assert.ok(before && before.zones.includes("genou"));
  assert.ok(after && !after.zones.includes("genou") && after.exerciseId !== before.exerciseId, JSON.stringify(seen));
  // L'étape suivante (« ⏭ ») tient le curseur à jour elle aussi ; la réinitialisation l'efface avec le direct.
  const s = stepLive(stepLive(startLive(BASE, NOW, 4), NOW + 1000), NOW + 2000);
  assert.equal(/** @type {any} */ (s).live.cursor.setIndex, 0);
  assert.ok(!("live" in resetLive(s, BASE)));
});

test("fin du direct : « effort 7/10 » dans le fil, jamais « RPE »", () => {
  const w = tickLive(startLive(BASE, NOW, 4), NOW + 3600000);
  const fin = LIVE_STEPS.find(s => s.id === "fin");
  assert.ok(fin && /effort 7\/10/.test(fin.result) && !/RPE/.test(`${fin.label} ${fin.result}`));
  const thread = w.messages.filter(m => m.clientId === "julie" && m.at >= NOW).map(m => m.text || "").join(" | ");
  assert.match(thread, /effort 7\/10/);
  assert.doesNotMatch(thread, /RPE/);
});
