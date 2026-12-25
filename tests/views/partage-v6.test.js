// @ts-check
// RE-02 : une élève qui ne partage pas sa forme du jour note une gêne sous le seuil de son coach. Ni la douleur, ni la zone, ni
// la raison ne se lisent chez le coach, nulle part : la fiche, la séance en direct, « Ce que l'app a ajusté », Autopilote, la
// file, le fil, le bilan, le copilote, le dossier exporté. Un signal de sécurité (au seuil, fort), lui, reste transmis.
// Le balayage lit TOUT ce que le coach lit, et le compare au même jour sans douleur : rien de plus ne parle de douleur.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";
import { html } from "../../src/lib/html.js";
import { store } from "../../src/lib/store.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { EXERCISES } from "../../src/domain/exercises.js";
import { isCycleWhy } from "../../src/domain/cycle-day.js";
import { TodaySection, WeekSection } from "../../src/views/coach/client-today.js";
import { Changes, SuiviTab } from "../../src/views/coach/client-suivi.js";
import { InfosTab } from "../../src/views/coach/client-infos.js";
import { HealthSection } from "../../src/views/coach/client-health.js";
import { TrendsSection } from "../../src/views/coach/client-trends.js";
import { ThreadSection } from "../../src/views/coach/client-thread.js";
import { ProgramSection } from "../../src/views/coach/client-program.js";
import { SessionSheet } from "../../src/views/coach/client-sessions.js";
import { QueueContext, QueuePreview } from "../../src/views/coach/queue-detail.js";
import { AutopilotView } from "../../src/views/coach/autopilot.js";
import { copilotFacts, bilanFacts, lastMessagesFor } from "../../src/views/coach/queue-ai.js";
import { clientDossier } from "../../src/views/coach/settings-backup.js";
import { rendu } from "../rendu.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const DAY = "2026-12-21", TZ = "Europe/Paris";
/** @param {number} h @param {number} [m] @param {string} [k] */
const T = (h, m = 0, k = DAY) => tsAt(k, h, m, TZ);
const START = E.syncWorld(simulate({ seed: 20261220, now: T(8) }), T(8));

/** Noms d'exercices retirés (« Mobilité des chevilles » n'est pas une douleur). @param {string} s */
const NAMES = EXERCISES.map(e => e.name).sort((a, b) => b.length - a.length);
const bare = (/** @type {string} */ s) => { let t = s.replace(/[\u00a0\u202f]/g, " "); for (const n of NAMES) if (t.includes(n)) t = t.split(n).join("X"); for (const n of NAMES) { const l = n[0].toLowerCase() + n.slice(1); if (t.includes(l)) t = t.split(l).join("x"); } return t; };
/** Ce qui parle de douleur, de zone ou de raison. */
const PAIN = /douleur|g[êe]ne|sollicit|m[ée]nag|\bmal\b|cheville|genou|poignet|mollet|\d\/10/i;

/** Tout ce que le coach peut lire de cette élève, phrase par phrase. @param {World} w @param {string} id @param {number} now @returns {Promise<string[]>} */
async function coachReads(w, id, now) {
  const x = E.syncWorld(w, now), c = E.clientOf(x, id);
  assert.ok(c);
  /** @type {string[]} */
  const out = [];
  const add = (/** @type {any} */ v) => { if (v === null || v === undefined) return; for (const s of Array.isArray(v) ? v : [v]) if (typeof s === "string") out.push(...s.split(/(?<=[.!?…»])\s+|\n/)); };
  // ---- Le moteur : file entière, tableau, état, reçus, décisions, bilans, brouillons, copilote, dossier
  const cards = E.queue(x, now, { all: true }).filter(k => k.clientId === id);
  for (const k of cards) { add([k.title, k.why, ...k.actions.map(a => a.label)]); add(E.draftFor(x, k, now)); add(copilotFacts(x, id, now, k)); }
  const b = E.board(x, now);
  for (const k of [...b.cards, ...b.seen]) if (k.clientId === id) add([k.title, k.why]);
  for (const f of b.follow) if (f.clientId === id) add([f.title, f.sub]);
  for (const f of b.clear) if (f.clientId === id) add(f.sentence);
  const st = E.clientState(x, id, now);
  add([st.label, st.sentence, st.detail]);
  for (const r of E.receiptsFor(x, id, now, { by: "coach" })) add([E.decisionTitle(r.decision), r.text, r.decision.why, r.decision.rule]);
  for (const d of x.decisions) if (d.clientId === id && d.at > T(4)) { const y = E.coachDecision(x, d); add([E.decisionTitle(y), y.why, y.rule, E.coachWhy(c, d)]); }
  for (const k of x.checkins) if (k.clientId === id) { const f = E.freshCheckin(x, k, now); add([f.summary ? f.summary.text : "", ...(f.notes || []), ...bilanFacts(x, f, c, now)]); }
  for (const p of E.painsOf(x, c, now)) add(`douleur ${p.zone} ${p.note.score}/10 ${p.note.note || ""}`);
  add(copilotFacts(x, id, now));
  add(lastMessagesFor(x, id, now).map(m => m.text));
  add(clientDossier(x, id, now));
  // ---- Les écrans, avec les vrais composants
  await store.init({ ...x, ns: "test" }).catch(() => {});
  /** @param {any} View @param {any} [props] */
  const page = (View, props = {}) => rendu(() => html`<${MemoryNav} start="/coach"><${View} w=${x} client=${c} now=${now} base="/coach" onOpen=${() => {}} onAction=${() => {}} ...${props} /><//>`);
  const read = (/** @type {ReturnType<typeof rendu>} */ v) => v.nodes().forEach(n => add([n.props["aria-label"], n.props.title, n.props.placeholder, typeof n.props.value === "string" ? n.props.value : "", n.own ? n.text.trim() : ""]));
  /** @param {any} View @param {any} [props] */
  const see = (View, props = {}) => read(page(View, props));
  for (const View of [TodaySection, WeekSection, HealthSection, TrendsSection, ThreadSection, ProgramSection]) see(View);
  see(SuiviTab, { waiting: false, far: false, onPage: () => {} });
  // « N changements » : sa page, chaque ligne ouverte (le pourquoi et la règle).
  const moved = page(Changes), shut = () => moved.nodes(n => n.type === "button" && n.props["aria-expanded"] === "false")[0];
  for (let b = shut(); b; b = shut()) await moved.act(() => b.props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: {} }));
  read(moved);
  see(InfosTab, { who: c.firstName, waiting: false, away: false, notShared: "", onEdit: () => {}, onPage: () => {} });
  for (const card of cards) { see(QueueContext, { card }); see(QueuePreview, { card }); }
  see(AutopilotView);
  for (const l of (E.daysOf(x, id)[DAY] || { sessions: [] }).sessions || []) see(SessionSheet, { clientId: id, date: DAY, logId: l.id, onClose: () => {} });
  return out;
}
/** Ce qui, chez le coach, parle de douleur et ne se lisait pas le même jour sans douleur. @param {World} w @param {World} plain @param {string} id @param {number} now */
async function leaks(w, plain, id, now) {
  const known = new Set((await coachReads(plain, id, now)).map(bare));
  return [...new Set((await coachReads(w, id, now)).map(bare))].filter(s => PAIN.test(s) && !known.has(s));
}

/** @typedef {{ zone: string, score: number, note?: string }} Pain */
/** Coupe le partage de la forme ; `priv` : le redonne ensuite, « Seulement la suite ». */
const cut = (/** @type {World} */ w, /** @type {string} */ id) => E.setConsent(w, { clientId: id, scope: "forme", value: false }, T(8, 5));
const back = (/** @type {World} */ w, /** @type {string} */ id) => E.setConsent(w, { clientId: id, scope: "forme", value: true }, T(9, 50));
/** Mauvaise nuit, énergie basse : séance légère, qui ménage aussi une simple gêne. @param {World} w @param {string} id @param {Pain[]} pains */
const form = (w, id, pains) => E.saveReadiness(w, { clientId: id, sleep: 1, energy: 1, ...(pains.length ? { pains } : { pain: null }) }, T(8, 10));
/** Séance ouverte à 8 h 20, une série notée. @param {World} w @param {string} id */
function open(w, id) {
  const n = E.startSession(w, { clientId: id }, T(8, 20));
  const it = E.todayFor(n, id, T(8, 21))?.items.find(i => i.sets.length);
  assert.ok(it, `${id} : une séance à faire`);
  return E.logSet(n, { clientId: id, itemId: it.itemId, reps: 8 }, T(8, 25));
}
const MILD = [{ zone: "cheville", score: 3 }, { zone: "genou", score: 2, note: "ça tire dans les escaliers" }];

for (const id of ["julie", "chloe"]) {
  test(`${id}, forme pas partagée, gênes sous le seuil : rien ne se lit chez le coach, séance prévue, en cours, finie, ni le lendemain`, async () => {
    const w0 = cut(START, id), hurt = form(w0, id, MILD), plain = form(w0, id, []);
    const plan = E.todayFor(hurt, id, T(9));
    assert.equal(plan?.mode, "legere");
    assert.ok(plan.substitutions.length + plan.removed.length > 0, "la gêne change bien la séance : il y a de quoi se trahir");
    assert.deepEqual(await leaks(hurt, plain, id, T(9)), [], "séance prévue");
    const live = open(hurt, id), livePlain = open(plain, id);
    assert.ok(live.decisions.length > livePlain.decisions.length);
    assert.deepEqual(await leaks(live, livePlain, id, T(8, 30)), [], "séance en cours");
    const end = (/** @type {World} */ x) => E.finishSession(x, { clientId: id, rpe: 5 }, T(9));
    assert.deepEqual(await leaks(end(live), end(livePlain), id, T(9, 30)), [], "séance finie");
    assert.deepEqual(await leaks(end(live), end(livePlain), id, T(9, 0, "2026-12-22")), [], "le lendemain");
    // Ce que l'élève lit, elle, ne change pas : la raison reste chez elle.
    assert.ok(E.receiptsFor(end(live), id, T(9, 30)).some(r => /cheville|genou/i.test(r.text) && /douloureuse/.test(r.decision.rule)));
    // L'échange, lui, se lit : la séance est toujours partagée.
    const seen = E.receiptsFor(end(live), id, T(9, 30), { by: "coach" }).filter(r => r.decision.kind.startsWith("exercice_"));
    assert.ok(seen.length > 0);
    for (const r of seen) assert.deepEqual([r.text, r.decision.rule, r.decision.data.zone], [r.decision.data.to ? "Exercice adapté par l'app pour cette séance." : "Exercice retiré par l'app pour cette séance.", "", null]);
  });
}

test("« J'ai mal » sous le seuil, pendant une séance légère : l'exercice change, le coach ne lit ni la zone, ni la note, ni la raison", async () => {
  const w0 = open(form(cut(START, "chloe"), "chloe", []), "chloe");
  const hurt = E.reportPain(w0, { clientId: "chloe", zone: "cheville", score: 2, note: "je sens ma cheville" }, T(8, 27));
  assert.ok(hurt.decisions.length > w0.decisions.length, "un exercice change");
  assert.deepEqual(await leaks(hurt, w0, "chloe", T(8, 30)), []);
});

test("période restée privée (partage coupé puis redonné « seulement la suite ») : la même règle", async () => {
  for (const id of ["julie", "chloe"]) {
    const w0 = cut(START, id);
    const hurt = back(open(form(w0, id, MILD), id), id), plain = back(open(form(w0, id, []), id), id);
    assert.equal(E.coachSees(E.clientOf(hurt, id), "forme"), true);
    assert.deepEqual(await leaks(hurt, plain, id, T(9, 55)), [], id);
  }
});

test("une zone transmise et une gêne privée le même jour : le coach lit la première, jamais la seconde", async () => {
  const before = form(cut(START, "julie"), "julie", [{ zone: "epaule", score: 6 }, { zone: "cheville", score: 2 }]), live = open(before, "julie");
  const why = E.todayFor(before, "julie", T(8, 15))?.substitutions.map(s => s.why.split(" : ")[0]);
  assert.deepEqual(why, ["Douleur à la cheville", "Douleur à l'épaule"], "chacune change un exercice");
  for (const [w, at] of /** @type {[World, number][]} */ ([[before, T(8, 15)], [live, T(8, 30)]])) {
    const pain = (await coachReads(w, "julie", at)).map(bare).filter(s => PAIN.test(s));
    assert.ok(pain.some(s => /épaule/.test(s) && /6\/10/.test(s)), "le signal reste transmis");
    assert.ok(pain.some(s => /^Douleur à l'épaule : exercice remplacé/.test(s)), "avec ce qu'il change");
    assert.deepEqual(pain.filter(s => /cheville|\b2\/10/i.test(s)), []);
  }
});

test("signal transmis, puis la douleur baisse sous le seuil : le coach sait qu'elle baisse, sans la note ni les mots de l'élève", async () => {
  let w = E.reportPain(cut(START, "chloe"), { clientId: "chloe", zone: "genou", score: 6 }, T(8, 10));
  w = E.reportPain(w, { clientId: "chloe", zone: "genou", score: 2, note: "ça va mieux avec la glace" }, T(8, 40));
  const all = (await coachReads(w, "chloe", T(9))).map(bare);
  assert.ok(all.some(s => /Douleur au genou \(6\/10\) signalée/.test(s)), "le signal");
  assert.ok(all.some(s => s === "Douleur au genou : en baisse (6/10 plus tôt aujourd'hui)."), "la baisse");
  assert.deepEqual(all.filter(s => /\b2\/10|glace/.test(s)), []);
  // Plus mal du tout : pas dit non plus (« aucune douleur » est une réponse de la forme du jour).
  const over = E.reportPain(w, { clientId: "chloe", zone: "genou", score: 0 }, T(8, 50));
  assert.deepEqual((await coachReads(over, "chloe", T(9))).filter(s => /n'a plus mal/.test(s)), []);
  // Chez l'élève, son fil garde ses mots ; et si la forme est partagée, le coach lit tout, comme avant.
  assert.ok(w.messages.some(m => /2\/10 maintenant \(6\/10 plus tôt aujourd'hui\)\. Note de Chloé : « ça va mieux avec la glace »/.test(m.text || "")));
  const open6 = E.reportPain(E.reportPain(START, { clientId: "chloe", zone: "genou", score: 6 }, T(8, 10)), { clientId: "chloe", zone: "genou", score: 2 }, T(8, 40));
  assert.ok((await coachReads(open6, "chloe", T(9))).some(s => /2\/10 maintenant/.test(s)));
});

test("forme partagée : rien ne se tait, la raison d'un exercice changé se lit partout, comme avant", async () => {
  const w = open(form(START, "chloe", MILD), "chloe");
  const all = await coachReads(w, "chloe", T(8, 30));
  assert.ok(all.some(s => /Douleur (à la cheville|au genou) : exercice remplacé/.test(s)));
  assert.ok(all.some(s => /aucun exercice ne sollicite une zone douloureuse/.test(s)), "la règle");
  assert.ok(all.some(s => s === "Douleur : cheville, 3/10") && all.some(s => s === "Douleur : genou, 2/10"), "une ligne par douleur (RE-11)");
  // Rien à cacher (sauf son cycle, qui ne l'est pas) : la même décision, dite au coach (« pour ménager son genou », pas « ton genou »).
  for (const d of w.decisions.filter(x => !isCycleWhy(x))) assert.deepEqual(E.coachDecision(w, d), { ...d, why: d.why.replace(/^(Remplacé par l'app pour ménager .*?)\bton\b/, "$1son") });
});
