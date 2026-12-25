// @ts-check
// Monde de démo : 18 élèves sur 12 semaines, cohérent, déterministe, et une file de départ variée.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { PERSONAS } from "../../src/demo/personas.js";
import { addDays } from "../../src/lib/dates.js";

/** @typedef {import("../../src/lib/types.js").World} World */

const NOW = Date.parse("2026-12-20T09:30:00Z"); // dimanche 20 décembre, 10 h 30 à Paris
const W = simulate({ seed: 20261220, now: NOW });
const TODAY = "2026-12-20";
const KEY = /^\d{4}-\d{2}-\d{2}$/;
const FORBIDDEN = /\b(trait(er|e|é|ée|és|ées|ement|ements)|soign\w*|guéri\w*|rééducation|diagnostic\w*|thérapi\w*|patient(e|s|es)?|ordonnance\w*|prescription\w*|ovulation|fertil\w*)\b/i;
/** Clés des textes destinés aux personnes. */
const TEXT_KEY = /^(text|why|title|label|sentence|detail|summary|note|excerpt|rule|modeWhy|name|win|hard|result|hint)$/;

/**
 * Textes (chemin, valeur) d'une valeur quelconque.
 * @param {any} v @param {string} [path] @param {[string, string][]} [out] @returns {[string, string][]}
 */
function textsOf(v, path = "", out = []) {
  if (Array.isArray(v)) v.forEach((x, i) => textsOf(x, `${path}[${i}]`, out));
  else if (v && typeof v === "object") {
    for (const [k, x] of Object.entries(v)) {
      if (typeof x === "string") { if (TEXT_KEY.test(k)) out.push([`${path}.${k}`, x]); } else textsOf(x, `${path}.${k}`, out);
    }
  }
  return out;
}

/** Tous les textes de la démo : le monde et ce que les écrans en calculent. @param {World} w @param {number} now */
function allTexts(w, now) {
  /** @type {[string, string][]} */
  const out = textsOf(w, "world");
  const cards = E.queue(w, now, { all: true });
  textsOf(cards, "queue", out);
  for (const c of cards) out.push([`draft ${c.id}`, E.draftFor(w, c, now)]);
  for (const c of w.clients) {
    textsOf(E.clientState(w, c.id, now), `state ${c.id}`, out);
    textsOf(E.todayFor(w, c.id, now), `today ${c.id}`, out);
    textsOf(E.agendaFor(w, c.id, now), `agenda ${c.id}`, out);
    textsOf(E.nutritionFor(c, E.daysOf(w, c.id), E.todayOf(c, now), { program: E.programFor(w, c.id) }), `nutrition ${c.id}`, out);
  }
  return out;
}

test("18 élèves, 12 semaines, références et dates cohérentes, rien dans le futur", () => {
  assert.equal(W.ns, "demo");
  assert.equal(W.v, 1);
  assert.ok(W.coach);
  assert.equal(W.me.clientId, "julie");
  assert.equal(W.clients.length, PERSONAS.length);
  assert.equal(W.clients.length, 18);
  const ids = new Set(W.clients.map(c => c.id));
  assert.equal(ids.size, 18);
  for (const c of W.clients) {
    assert.equal(c.status, "actif", c.id);
    assert.ok(KEY.test(String(c.since)) && String(c.since) >= addDays(TODAY, -84) && String(c.since) <= TODAY, `${c.id} depuis ${c.since}`);
    const p = W.programs.find(x => x.id === c.programId);
    assert.ok(p && p.clientId === c.id && p.sessions.length > 0, `programme de ${c.id}`);
    assert.equal(E.programFor(W, c.id), p);
    for (const [k, d] of Object.entries(E.daysOf(W, c.id))) {
      assert.ok(KEY.test(k) && k <= TODAY && k >= addDays(TODAY, -84), `${c.id} : jour ${k}`);
      assert.equal(d.date, k);
      const stamps = [d.readiness && d.readiness.at, d.weight && d.weight.at, ...(d.meals || []).map(m => m.at),
        ...(d.sessions || []).flatMap(l => [l.startedAt, l.endedAt, ...(l.sets || []).map(s => s.at)])];
      for (const t of stamps) if (t !== undefined) assert.ok(Number.isFinite(t) && t <= NOW, `${c.id} ${k} : instant ${t}`);
    }
  }
  // Douze semaines d'historique pour les plus anciens.
  const spans = W.clients.map(c => Object.keys(E.daysOf(W, c.id)).sort()[0]).filter(Boolean);
  assert.ok(spans.some(k => k <= addDays(TODAY, -83)), "au moins un élève suivi depuis 12 semaines");

  for (const list of [W.messages, W.decisions, W.checkins]) {
    const seen = new Set();
    for (const x of list) {
      assert.ok(ids.has(x.clientId), `référence ${x.id} → ${x.clientId}`);
      assert.ok(!seen.has(x.id), `identifiant en double ${x.id}`);
      seen.add(x.id);
    }
  }
  for (const m of W.messages) assert.ok(m.at <= NOW, `message futur ${m.id}`);
  for (const d of W.decisions) {
    assert.equal(d.engine, E.ENGINE_VERSION, d.id);
    assert.ok(d.at <= NOW, `décision future ${d.id}`);
    assert.ok(typeof d.why === "string" && d.why.length > 8, d.id);
    if (d.family === "strategie") assert.notEqual(d.status, "appliquee", `stratégie appliquée sans accord ${d.id}`);
  }
  const reply = new Set(W.messages.map(m => m.id));
  for (const m of W.messages) if (/** @type {any} */ (m).replyTo) assert.ok(reply.has(/** @type {any} */ (m).replyTo), `réponse orpheline ${m.id}`);
  for (const ck of W.checkins) assert.ok(ck.week <= TODAY, ck.id);
});

/** Bilans laissés à valider au départ : cinq profils contrastés (C-P1-3) ; celui d'Hugo est déjà traité (historique). */
const FOUR = ["antoine", "karim", "ines", "emilie"]; // Thomas n'a pas répondu : rien à valider pour lui (RC1-40)

/**
 * Ce que montre la file de départ : une carte par fonction de l'app (9 au plus). Chaque fonction montrée en démo a sa
 * carte : sécurité, question d'un élève, bilans groupés, décrochage, décision à valider, record, absence en présentiel,
 * fin de programme, paiement en retard. D'où 9 cartes et pas 8 : en retirer une cacherait une fonction.
 * @type {[string, (c:any) => boolean][]}
 */
const SHOWN = [
  ["sécurité", c => c.type === "securite"],
  ["question", c => c.type === "question"],
  ["bilans groupés", c => c.type === "bilan" && Array.isArray(c.ref && c.ref.checkinIds)],
  ["décrochage", c => c.type === "decrochage"],
  ["décision", c => c.type === "decision"],
  ["bravo", c => c.type === "bravo"],
  ["absence en présentiel", c => c.type === "activite" && c.ref && c.ref.kind === "absence"],
  ["fin de programme", c => c.type === "activite" && c.ref && c.ref.kind === "fin_programme"],
  ["paiement", c => c.type === "activite" && c.ref && !!c.ref.paymentId],
];

/**
 * La file de départ d'un monde de démo : 9 cartes au plus, une par fonction montrée (voir SHOWN), Sécurité d'abord,
 * « 4 bilans à valider », la décision −150 kcal d'Antoine, la fin de programme d'Émilie, l'absence de Sophie, le
 * paiement de Thomas ; jamais deux cartes du même type pour un élève ; 11 à 13 élèves « Tout roule ».
 * @param {World} w @param {number} now @param {string} iso
 */
function checkStart(w, now, iso) {
  const q = E.queue(w, now);
  assert.ok(q.length >= 5 && q.length <= 9, `${iso} : ${q.length} cartes`);
  assert.equal(q[0].type, "securite", iso);
  for (const [name, is] of SHOWN) assert.equal(q.filter(is).length, 1, `${iso} : une carte ${name}`);
  const pairs = q.map(c => `${c.clientId}|${c.type}`);
  assert.equal(new Set(pairs).size, pairs.length, `${iso} : deux cartes du même type pour un élève (${pairs.join(", ")})`);
  for (let i = 1; i < q.length; i++) assert.ok(q[i - 1].rank <= q[i].rank, `${iso} : cartes rangées`);
  const bilans = q.filter(c => c.type === "bilan");
  assert.equal(bilans.length, 1, `${iso} : une seule carte pour les bilans`);
  assert.equal(bilans[0].title, "4 bilans à valider", iso);
  const ids = /** @type {string[]} */ (bilans[0].ref.checkinIds);
  assert.deepEqual(ids.map(id => /** @type {any} */ (w.checkins.find(k => k.id === id)).clientId).sort(), [...FOUR].sort(), iso);
  const abs = q.find(c => c.ref && c.ref.kind === "absence");
  assert.ok(abs && abs.clientId === "sophie", `${iso} : absence de Sophie`);
  const pay = q.find(c => c.ref && c.ref.paymentId);
  assert.ok(pay && pay.clientId === "thomas", `${iso} : paiement de Thomas`);
  // Le bilan d'Hugo est traité : validé, avec une réponse, dans l'historique.
  const hugo = w.checkins.filter(k => k.clientId === "hugo").pop();
  assert.ok(hugo && hugo.status === "valide" && w.messages.some(m => m.clientId === "hugo" && m.from === "coach" && m.at >= /** @type {number} */ (hugo.validatedAt) - 60000),
    `${iso} : bilan d'Hugo traité (${hugo && hugo.status})`);
  const dec = q.find(c => c.type === "decision");
  assert.ok(dec && dec.clientId === "antoine" && /−150 kcal/.test(dec.title), `${iso} : ${dec && dec.title}`);
  const fin = q.filter(c => c.ref && c.ref.kind === "fin_programme");
  assert.deepEqual(fin.map(c => c.clientId), ["emilie"], `${iso} : une seule fin de programme, celle d'Émilie`);
  const ok = E.allClear(w, now);
  assert.ok(ok.length >= 11 && ok.length <= 13, `${iso} : ${ok.length} élèves sans rien à faire`);
  const withCard = new Set(q.map(c => c.clientId));
  for (const c of ok) assert.ok(!withCard.has(c.id), `${iso} : ${c.id} : tout roule et une carte à la fois`);
}

test("file de départ : 9 cartes au plus, une par fonction montrée, Sécurité d'abord ; 11 à 13 élèves « Tout roule »", () => {
  checkStart(W, NOW, "départ");
  // Même chose à d'autres jours et heures (la démo se recalcule à l'ouverture).
  for (const iso of ["2026-12-21T06:00:00Z", "2026-12-23T19:30:00Z", "2026-12-26T21:00:00Z", "2027-01-05T09:00:00Z", "2026-06-15T09:00:00Z", "2026-03-29T08:00:00Z"]) {
    const now = Date.parse(iso);
    checkStart(simulate({ now }), now, iso);
  }
});

test("Julie : séance prévue aujourd'hui, pas commencée, sans douleur (tous les jours, toutes les heures)", () => {
  for (let d = 0; d < 7; d++) {
    for (const h of ["03:59", "09:30", "23:30"]) {
      const now = Date.parse(`${addDays("2026-12-21", d)}T${h}:00+01:00`);
      const w = simulate({ now });
      const plan = E.todayFor(w, "julie", now);
      assert.ok(plan, `${d} ${h}`);
      assert.equal(plan.kind, "seance", `${addDays("2026-12-21", d)} ${h}`);
      assert.ok(!plan.log && !plan.inProgress, `${addDays("2026-12-21", d)} ${h} : pas commencée`);
      const pain = plan.readiness && plan.readiness.pain;
      assert.ok(!pain || pain.score === 0, `${addDays("2026-12-21", d)} ${h} : pas de douleur`);
      assert.deepEqual(E.canStartSession(w, "julie", now), { ok: true, why: "" });
    }
  }
});

test("déterministe : même graine, même instant → même monde ; prénom du coach au choix", () => {
  assert.equal(JSON.stringify(simulate({ seed: 20261220, now: NOW })), JSON.stringify(W));
  const other = simulate({ seed: 7, now: NOW });
  assert.notEqual(JSON.stringify(other), JSON.stringify(W));
  const marc = simulate({ now: NOW, coachName: "Marc" });
  assert.equal(marc.coach && marc.coach.firstName, "Marc");
  assert.ok(marc.messages.some(m => m.from === "app" && /Marc/.test(m.text || "")) || marc.decisions.some(d => /Marc/.test(d.why)), "le prénom choisi apparaît");
  assert.ok(!allTexts(marc, NOW).some(([, t]) => /\bLéa\b/.test(t)), "plus de Léa");
});

test("le coach a regardé chaque fiche récemment, sans voir ce qui n'est pas partagé", () => {
  const older = { thomas: 4, gerard: 3, mehdi: 5 };
  for (const c of W.clients) {
    const k = /** @type {any} */ (c.consent) || {};
    const view = k.lastCoachView;
    assert.ok(view && typeof view === "object", `${c.id} : vue du coach`);
    const shared = new Set(["seances", ...["forme", "corps", "nutrition", "photos"].filter(s => k[s] === true)]);
    if (c.cycle && c.cycle.enabled && k.cycle === "phase") shared.add("cycle");
    assert.ok(Object.keys(view).length > 0);
    for (const [s, t] of Object.entries(view)) {
      assert.ok(shared.has(s), `${c.id} : « ${s} » vu sans être partagé`);
      assert.ok(Number.isFinite(t) && t <= NOW, `${c.id} : ${s}`);
    }
    assert.ok(view.seances, `${c.id} : séances vues`);
    const day = E.todayOf(c, view.seances);
    const ago = /** @type {Record<string, number>} */ (older)[c.id] || 1;
    assert.equal(day, addDays(TODAY, -ago), `${c.id} : vu il y a ${ago} jour(s)`);
    const hour = parseInt(new Intl.DateTimeFormat("en-GB", { timeZone: E.tzOf(c), hour: "2-digit", hourCycle: "h23" }).format(view.seances), 10);
    assert.ok(hour >= 18 && hour <= 21, `${c.id} : vu le soir (${hour} h)`);
  }
});

test("textes : français propre, sans mot interdit ni nombre de 4 chiffres collés", () => {
  for (const iso of ["2026-12-20T09:30:00Z", "2026-12-22T18:00:00Z", "2027-01-05T09:00:00Z"]) {
    const now = Date.parse(iso);
    const w = iso === "2026-12-20T09:30:00Z" ? W : simulate({ now });
    const texts = allTexts(w, now);
    assert.ok(texts.length > 2000, `${texts.length} textes`);
    for (const [path, t] of texts) {
      assert.doesNotMatch(t, /(?<![\d])\d{4,}(?![\d])/, `${iso} ${path} : « ${t} »`);
      assert.doesNotMatch(t, FORBIDDEN, `${iso} ${path} : « ${t} »`);
      assert.doesNotMatch(t, /\b(undefined|NaN|null|Infinity)\b|\[object /, `${iso} ${path} : « ${t} »`);
    }
  }
  // Les grands nombres ont l'espace fine insécable des milliers.
  assert.ok(allTexts(W, NOW).some(([, t]) => /\d\u202f\d{3} kcal/.test(t)), "« 1 630 kcal »");
});

test("paiements de la démo : chaque payé a son jour d'encaissement plausible (l'échéance ou quelques jours après)", () => {
  for (const iso of ["2026-12-20T09:30:00Z", "2027-01-05T09:00:00Z", "2027-03-28T03:30:00Z"]) {
    const now = Date.parse(iso);
    const w = iso === "2026-12-20T09:30:00Z" ? W : simulate({ seed: 20261220, now });
    let paid = 0;
    for (const c of w.clients) {
      const today = E.todayOf(c, now);
      for (const p of (c.billing && c.billing.payments) || []) {
        if (p.status !== "paye") { assert.equal(p.paidOn, undefined, `${iso} ${p.id} : pas payé, pas encaissé`); continue; }
        paid++;
        assert.ok(p.paidOn && KEY.test(p.paidOn), `${iso} ${p.id} : jour d'encaissement`);
        const gap = Math.round((Date.parse(p.paidOn) - Date.parse(p.date)) / 864e5);
        assert.ok(gap >= 0 && gap <= 5, `${iso} ${p.id} : encaissé ${gap} jour(s) après l'échéance`);
        assert.ok(p.paidOn <= today, `${iso} ${p.id} : encaissé dans le futur (${p.paidOn})`);
      }
    }
    assert.ok(paid > 10, `${iso} : ${paid} paiements payés`);
  }
});
