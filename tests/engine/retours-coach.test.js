// @ts-check
// Retours de la revue coach (COACH-1) : records sur les exercices principaux, un record par exercice, régularité
// (« aucune séance manquée »), résumé de bilan sans fraction ni double point, brouillon de bilan avec les décisions
// validées, absence en présentiel d'un élève hybride, avancement des programmes de la démo.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach, simulate } from "../../src/demo/simulate.js";
import { tsAt, addDays } from "../../src/lib/dates.js";
import { wdn, dn } from "../../src/engine/util.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Checkin} Checkin */

const TZ = "Europe/Paris";
/** @param {string} day @param {number} h @param {number} [m] */
const T = (day, h, m = 0) => tsAt(day, h, m, TZ);

/**
 * Alex, programme « corps entier débutant » le lundi, le mercredi et le vendredi.
 * @param {string} start
 */
function world(start) {
  const t = T(start, 9);
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.addClient(w, { firstName: "Alex", level: "complet", timezone: TZ, id: "alex", templateId: "tpl-fullbody-debutant" }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  const p = E.programFor(w, "alex");
  assert.ok(p);
  return E.updateProgram(w, { program: { ...p, schedule: { mode: "fixe", days: [1, 3, 5] } } }, t);
}

/**
 * Séance notée série par série ; `fields(item)` donne les valeurs (défaut : 12 répétitions, charge du plan).
 * @param {World} w @param {string} day @param {(it:any) => any} [fields] @param {string} [sessionId]
 */
function session(w, day, fields, sessionId) {
  const t0 = T(day, 18);
  let n = E.startSession(w, { clientId: "alex", sessionId }, t0);
  assert.notEqual(n, w, `séance du ${day}`);
  const plan = E.todayFor(n, "alex", t0 + 60000);
  assert.ok(plan);
  let k = 0;
  for (const it of plan.items) {
    for (const s of it.sets) {
      /** @type {any} */
      const a = { clientId: "alex", itemId: it.itemId, feel: "correct" };
      if (it.unit === "sec") a.sec = s.sec || 30; else if (it.unit === "m") a.m = s.m || 200; else a.reps = 12;
      if (s.kg) a.kg = s.kg; else if (it.target.kind === "calibrage") a.kg = 20;
      n = E.logSet(n, { ...a, ...(fields ? fields(it) : {}) }, t0 + 120000 + 30000 * k++);
    }
  }
  return E.finishSession(n, { clientId: "alex", rpe: 6 }, t0 + 50 * 60000);
}

/** Séries d'Alex. @param {World} w */
const allSets = w => Object.values(E.daysOf(w, "alex")).flatMap(d => (d.sessions || []).flatMap(l => l.sets || []));

/* ---------------- 5. Records : exercices principaux seulement, un par exercice ---------------- */

test("records : seulement sur les exercices principaux (les deux premiers des séries, les grands mouvements à la barre)", () => {
  let w = world("2026-11-30");
  const A = E.programFor(w, "alex")?.sessions[0];
  assert.ok(A);
  const mains = E.mainItemsOf(A);
  const exOf = (/** @type {string} */ id) => A.blocks.flatMap(b => b.items).find(i => i.id === id)?.exerciseId;
  assert.deepEqual([...mains].map(exOf).sort(), ["pompes-inclinees", "squat-goblet"]);
  // Trois séances A de plus en plus fortes sur tout : charges et répétitions.
  ["2026-11-30", "2026-12-07", "2026-12-14"].forEach((day, i) => {
    w = session(w, day, it => {
      if (it.exerciseId === "squat-goblet") return { kg: 20 + 2 * i, reps: 12 };
      if (it.exerciseId === "pompes-inclinees") return { reps: 10 + 2 * i };
      if (it.exerciseId === "tirage-horizontal") return { kg: 30 + 5 * i, reps: 12 };
      if (it.exerciseId === "pont-fessier") return { kg: 20 + 5 * i, reps: 12 };
      return {};
    }, A.id);
  });
  const prs = new Set(allSets(w).filter(s => s.pr).map(s => s.exerciseId));
  assert.deepEqual([...prs].sort(), ["pompes-inclinees", "squat-goblet"], "jamais sur un exercice d'appoint (tirage, pont fessier)");
  // Le message de fin de séance compte les exercices, pas les séries, et cite chaque record (NC-09).
  const last = w.messages.filter(m => m.clientId === "alex" && m.from === "app" && /^Séance faite/.test(m.text || "")).pop();
  assert.ok(last && / 2 records : squat goblet 12 × 24 kg et pompes mains surélevées 14 répétitions !$/.test(last.text), last && last.text);
  const list = E.sessionList(E.daysOf(w, "alex"));
  assert.deepEqual(list.map(x => x.date), ["2026-12-14", "2026-12-07", "2026-11-30"]);
  assert.equal(list[0].prs, 2, "fiche séance : 2 exercices, pas une marque par série");
});

test("exercices principaux : jamais dans un circuit ; un grand mouvement à la barre compte à toute place", () => {
  /** @param {string} id @param {string} ex */
  const item = (id, ex) => ({ id, exerciseId: ex, sets: 3, reps: [8, 10], rest: 90 });
  const s = /** @type {any} */ ({
    id: "s1", name: "Séance", blocks: [
      { id: "b0", type: "mobilite", items: [item("m1", "cercles-epaules")] },
      { id: "b1", type: "circuit", items: [item("c1", "squat-goblet"), item("c2", "pompes")] },
      { id: "b2", type: "series", items: [item("i1", "presse-cuisses"), item("i2", "gainage-planche"), item("i3", "tirage-vertical"), item("i4", "rowing-haltere"), item("i5", "souleve-de-terre")] },
    ],
  });
  assert.deepEqual([...E.mainItemsOf(s)].sort(), ["i1", "i3", "i5"], "presse et tirage (2 premiers à record), soulevé de terre (barre)");
  assert.equal(E.mainItemsOf(/** @type {any} */ ({ id: "x", name: "Circuit", blocks: [{ id: "b", type: "circuit", items: [item("c1", "squat")] }] })).size, 0);
  assert.equal(E.mainItemsOf(null).size, 0);
});

test("chiffres de la période : un record par exercice (le meilleur), PRS_MAX au plus, dans l'ordre des dates", () => {
  const w = world("2026-11-30");
  const c = E.clientOf(w, "alex");
  assert.ok(c);
  let n = 0;
  /** @param {string} day @param {[string, number, number][]} sets */
  const done = (day, sets) => ({
    sessions: [{ id: `l${n++}`, sessionId: "s", name: "Séance", status: "faite", startedAt: T(day, 18), endedAt: T(day, 19), sets: sets.map(([ex, kg, reps], i) => ({ id: `x${n}-${i}`, itemId: `i${i}`, exerciseId: ex, kg, reps, at: T(day, 18, i), pr: true })) }],
  });
  const D = /** @type {any} */ ({
    "2026-12-07": done("2026-12-07", [["squat-goblet", 20, 10], ["squat-goblet", 22, 8], ["pompes-inclinees", 0, 12]]),
    "2026-12-09": done("2026-12-09", [["squat-goblet", 24, 6], ["presse-cuisses", 80, 10], ["developpe-couche-halteres", 14, 10]]),
    "2026-12-11": done("2026-12-11", [["squat-goblet", 22, 12], ["tirage-vertical", 40, 10], ["sdt-roumain-halteres", 16, 10], ["fentes-arriere", 10, 10]]),
  });
  const m = E.metrics(c, D, "2026-12-07", "2026-12-13");
  const squat = m.prs.filter(p => p.exerciseId === "squat-goblet");
  assert.ok(squat.length <= 1, "un seul record par exercice");
  const all = E.metrics(c, D, "2026-12-07", "2026-12-09");
  const best = all.prs.filter(p => p.exerciseId === "squat-goblet");
  assert.equal(best.length, 1);
  assert.deepEqual([best[0].kg, best[0].reps, best[0].date], [24, 6, "2026-12-09"], "la meilleure charge de la période");
  assert.equal(E.PRS_MAX, 5);
  assert.equal(m.prs.length, E.PRS_MAX, "7 exercices avec un record : les 5 plus récents");
  for (let i = 1; i < m.prs.length; i++) assert.ok(m.prs[i - 1].date <= m.prs[i].date, "dans l'ordre des dates");
  assert.ok(!m.prs.some(p => p.exerciseId === "pompes-inclinees"), "le plus ancien sort en premier");
  // Bilan : le même compte, sans doublon ; au-delà de 3, « dont » (jamais plus de records annoncés que cités, CR-18).
  const sum = E.autoSummary(c, m, "2026-12-14");
  assert.match(sum, /5 records, dont /);
});

/* ---------------- 6. Régularité : une séance manquée cette semaine compte ---------------- */

test("régularité : une séance manquée cette semaine, plus de « aucune séance manquée »", () => {
  let w = world("2026-10-26");
  for (let wk = 0; wk < 6; wk++) for (const i of [0, 2, 4]) w = session(w, addDays("2026-10-26", 7 * wk + i));
  w = session(w, "2026-12-07"); // lundi fait, mercredi 9 manqué
  const now = T("2026-12-11", 10); // vendredi matin, avant la séance
  assert.deepEqual(E.regularWeeks(w, "alex", now), { weeks: 6, last: "2026-11-30", now: 6, broken: true }, "six semaines pleines, et une séance qui manque déjà à celle-ci");
  const st = E.clientState(w, "alex", now);
  assert.doesNotMatch(st.sentence, /aucune séance/, st.sentence);
  // Témoin : mercredi fait, la série de semaines tient.
  const ok = session(w, "2026-12-09");
  assert.deepEqual(E.regularWeeks(ok, "alex", now), { weeks: 6, last: "2026-11-30", now: 6, broken: false });
  const full = session(ok, "2026-12-11");
  assert.equal(E.regularWeeks(full, "alex", T("2026-12-11", 20)).now, 7, "la semaine en cours, déjà complète, compte");
  assert.equal(E.clientState(ok, "alex", now).sentence, "Alex n'a manqué aucune séance depuis 6 semaines.");
});

test("démo : Sophie a manqué vendredi, son état ne dit pas « aucune séance manquée »", () => {
  const now = Date.parse("2026-12-20T09:30:00Z");
  const w = simulate({ now });
  const days = E.daysOf(w, "sophie");
  const ag = E.agendaFor(w, "sophie", now);
  assert.ok(ag);
  const missed = ag.days.filter(d => d.date >= "2026-12-14" && d.date < ag.date && d.status === "manquee");
  assert.ok(missed.length >= 1, "une séance manquée cette semaine");
  assert.ok(!missed.some(d => (days[d.date]?.sessions || []).some(l => l.status === "faite")));
  assert.doesNotMatch(E.clientState(w, "sophie", now).sentence, /aucune séance/);
});

/* ---------------- 4. Résumé du bilan : la forme en mots, un seul point ---------------- */

test("résumé du bilan : forme du jour en mots (jamais « /3 »), un seul point après une date abrégée", () => {
  const w = world("2026-11-30");
  const c = E.clientOf(w, "alex");
  assert.ok(c);
  const base = /** @type {any} */ ({ planned: 3, done: 2, missed: ["2026-12-08"], prs: [], tonnage: 0, tonnagePrev: 0, pains: [], mealsDays: 0, loggedDays: 3 });
  for (const [avg, word] of /** @type {[number, string][]} */ ([[2.2, "correcte"], [2.7, "plutôt bonne"], [1.5, "plutôt basse"]])) {
    const s = E.autoSummary(c, { ...base, readinessAvg: avg }, "2026-12-21");
    assert.match(s, new RegExp(`Forme du jour ${word} en moyenne\\.`), s);
    assert.doesNotMatch(s, /\/3|2,2|\(\d/, s);
    assert.doesNotMatch(s, /\.\./, s);
    assert.match(s, /séance pas faite le 8 déc\. /, s);
    assert.doesNotMatch(s, /en baisse/, "un niveau, pas une tendance");
  }
});

test("semaine allégée sur signaux : « forme du jour basse », un niveau en mots", () => {
  const w = world("2026-11-02");
  const c = E.clientOf(w, "alex");
  const p = E.programFor(w, "alex");
  assert.ok(c && p);
  /** @type {any} */
  const D = {};
  for (const [day, pain] of /** @type {[string, boolean][]} */ ([["2026-12-07", true], ["2026-12-08", false], ["2026-12-09", true], ["2026-12-10", false]])) {
    D[day] = { readiness: { sleep: 1, energy: 2, ...(pain ? { pain: { zone: "genou", score: 3 } } : {}), at: T(day, 8) } };
  }
  // Des semaines vraiment entraînées (VE-13) : sans séance, il n'y a rien à alléger.
  for (let i = 0; i < 42; i++) {
    const day = addDays("2026-11-02", i), wd = i % 7;
    if (wd === 0 || wd === 2 || wd === 4) D[day] = { ...(D[day] || {}), sessions: [{ id: `log_${day}`, sessionId: p.sessions[0].id, name: "Séance", status: "faite", startedAt: T(day, 18), endedAt: T(day, 19), sets: [], by: "eleve", subs: [] }] };
  }
  const k = E.weeklyCheckin({ ...c, level: "complet" }, p, D, "2026-12-07", { deload: { mode: "signaux", every: 6 } }, T("2026-12-14", 9), { decisions: [] });
  const del = k.proposals.find(x => x.kind === "semaine_allegee");
  assert.ok(del, JSON.stringify(k.proposals.map(x => x.kind)));
  assert.match(del.why, /^Forme du jour basse et douleur notée 2 jours dans la semaine : /, del.why);
  assert.doesNotMatch(del.why, /en baisse|\/3/);
});

/* ---------------- 3. Brouillon de bilan : les décisions validées y sont ---------------- */

test("brouillon de bilan : la phrase de décision reprend ce que le coach a validé", () => {
  /** @param {string} id @param {string} kind @param {string} status @param {any} [data] */
  const dec = (id, kind, status, data = {}) => ({ id, kind, status, clientId: "alex", at: 0, title: "", why: "", data, by: "moteur", engineVersion: "e1" });
  /** @param {any[]} decisions @returns {string} */
  const say = decisions => E.decisionSentence(/** @type {any} */ ({ decisions }), /** @type {any} */ ({ proposals: decisions.map(d => d.id) }));
  const down = dec("d1", "calories", "approuvee", { from: 2500, to: 2350 });
  assert.match(say([down]), /^Je baisse ta cible à 2\s350 kcal par jour \(−150\) à partir de demain\.$/);
  assert.match(say([dec("d2", "calories", "appliquee", { from: 2300, to: 2450 })]), /^J'augmente ta cible à 2\s450 kcal par jour \(\+150\) à partir de demain\.$/);
  const del = dec("d3", "semaine_allegee", "approuvee", { week: "2026-12-21" });
  // Semaine allégée : sa semaine en date absolue, jamais « la semaine prochaine » (CR-07).
  assert.equal(say([del]), "La semaine du 21 décembre sera allégée : une série de moins et des charges −10 %, pour bien récupérer.");
  assert.match(say([down, del]), /^Je baisse ta cible à 2\s350 kcal par jour \(−150\) à partir de demain, et la semaine du 21 décembre sera allégée \(une série de moins, charges −10 %\)\.$/);
  // Série en plus : appliquée dès l'accord, donc « dès ta prochaine séance » (pas de semaine relative, CR-07).
  assert.equal(say([dec("d4", "volume", "approuvee")]), "J'ajoute une série sur tes exercices principaux dès ta prochaine séance.");
  assert.equal(say([dec("d5", "calories", "proposee", { from: 2500, to: 2350 }), dec("d6", "semaine_allegee", "refusee", { week: "x" })]), "", "rien de validé : rien à dire");
});

test("démo : le brouillon du bilan d'Antoine annonce la baisse de calories une fois approuvée, pas avant", () => {
  const now = Date.parse("2026-12-20T09:30:00Z");
  const w = simulate({ now });
  const chk = /** @type {Checkin} */ (w.checkins.filter(k => k.clientId === "antoine").pop());
  assert.ok(chk);
  const cal = w.decisions.find(d => (chk.proposals || []).includes(d.id) && d.kind === "calories");
  assert.ok(cal && cal.status === "proposee");
  const card = { type: "bilan", clientId: "antoine", ref: { checkinId: chk.id } };
  const before = E.draftFor(w, card, now);
  assert.doesNotMatch(before, /kcal par jour/, before);
  const yes = E.approveDecision(w, { decisionId: cal.id }, now + 60000);
  const after = E.draftFor(yes, card, now + 60000);
  assert.match(after, /Je baisse ta cible à 2\s350 kcal par jour \(−150\) à partir de demain\.$/, after);
  assert.equal(after.split(/(?<=[.!?])\s+/).length, 3, "trois phrases");
  const no = E.refuseDecision(w, { decisionId: cal.id }, now + 60000);
  assert.doesNotMatch(E.draftFor(no, card, now + 60000), /kcal par jour/);
});

test("brouillon de bilan : avec un ajustement validé, la phrase d'avant ne dit pas qu'on ne change rien (Antoine, Inès)", () => {
  const now = Date.parse("2026-12-20T09:30:00Z");
  const w = simulate({ now });
  /** @param {any} world @param {Checkin} chk */
  const draft = (world, chk) => E.draftFor(world, { type: "bilan", clientId: chk.clientId, ref: { checkinId: chk.id } }, now);
  const sentences = (/** @type {string} */ s) => s.split(/(?<=[.!?])\s+/);
  const CAP = /garde le cap|même plan|Rien ne change/;
  const NOTHING = /on ne change pas|Rien à corriger|garde le cap|même plan|Rien ne change/;
  // Antoine, −150 kcal : avant l'accord, rien de décidé, donc ni la cible, ni « on garde le même plan » à côté d'une proposition
  // qui attend ; après, « on ajuste une seule chose », puis la nouvelle cible.
  const ant = /** @type {Checkin} */ (w.checkins.filter(k => k.clientId === "antoine").pop());
  const cal = /** @type {any} */ (w.decisions.find(d => (ant.proposals || []).includes(d.id) && d.kind === "calories"));
  const before = draft(w, ant);
  assert.match(before, /on ne change pas tout pour autant\./, before);
  assert.match(sentences(before)[2], /je te (?:le )?dis vite/i, before);
  assert.doesNotMatch(before, CAP, before);
  const yes = E.approveDecision(w, { decisionId: cal.id }, now);
  const after = draft(yes, ant);
  assert.match(after, /Tu m'as écrit « Le poids ne bouge plus depuis deux semaines » : c'est fréquent à ce stade, on ajuste une seule chose\. Je baisse ta cible à 2\s350 kcal par jour \(−150\) à partir de demain\.$/, after);
  assert.doesNotMatch(after, NOTHING, after);
  assert.equal(sentences(after).length, 3);
  assert.match(sentences(draft(E.refuseDecision(w, { decisionId: cal.id }, now), ant))[2], CAP, "refusée : le cap revient");
  // Deux ajustements : « on ajuste deux choses », une seule phrase de décision.
  const del2 = { id: "dec_test_del", kind: "semaine_allegee", status: "approuvee", clientId: "antoine", at: now, title: "", why: "", data: { week: "2026-12-21" }, by: "moteur", engineVersion: "e1" };
  const both = { ...yes, decisions: [...yes.decisions, del2], checkins: yes.checkins.map(k => (k.id === ant.id ? { ...k, proposals: [...(k.proposals || []), del2.id] } : k)) };
  const two = draft(both, { ...ant, proposals: [...(ant.proposals || []), del2.id] });
  assert.match(two, /, on ajuste deux choses\. Je baisse ta cible à 2\s350 kcal par jour \(−150\) à partir de demain, et la semaine du 21 décembre sera allégée \(une série de moins, charges −10 %\)\.$/, two);
  // Inès, semaine allégée validée : la gêne au genou, puis la décision ; jamais « rien à corriger » ni le cap.
  const ines = /** @type {Checkin} */ (w.checkins.find(k => k.id === "chk_ines_2026-12-07"));
  const del = /** @type {any} */ (w.decisions.find(d => (ines.proposals || []).includes(d.id) && d.kind === "semaine_allegee"));
  assert.ok(del && (del.status === "approuvee" || del.status === "appliquee"));
  const txt = draft(w, ines);
  // Sa semaine en toutes lettres (CR-07) : « La semaine du 21 décembre sera allégée », jamais « la semaine prochaine ».
  assert.match(txt, /La semaine du \d+ \S+ sera allégée : une série de moins et des charges −10 %, pour bien récupérer\.$/, txt);
  assert.doesNotMatch(txt, /semaine prochaine/, txt);
  assert.doesNotMatch(txt, NOTHING, txt);
  /** @param {any} answers @param {any} metrics */
  const variant = (answers, metrics) => {
    const k = { ...ines, answers: { ...ines.answers, ...answers }, metrics: { ...ines.metrics, ...metrics } };
    // Bilan pas encore validé : ses chiffres sont recalculés sur les journées (freshCheckin). Une semaine « sans gêne »
    // se dit donc dans les journées de la semaine, pas seulement dans les chiffres rangés.
    let days = w.days;
    if (Array.isArray(metrics.pains) && !metrics.pains.length) {
      const mine = { ...w.days[ines.clientId] };
      for (const key of Object.keys(mine)) {
        const r = mine[key].readiness;
        if (key >= ines.week && key <= addDays(ines.week, 6) && r && r.pain) mine[key] = { ...mine[key], readiness: { ...r, pain: null } };
      }
      days = { ...w.days, [ines.clientId]: mine };
    }
    return draft({ ...w, days, checkins: w.checkins.map(x => (x.id === ines.id ? k : x)) }, k);
  };
  // Poids cité comme difficulté : plus de « on ne change pas tout pour autant » devant l'allègement.
  const heavy = variant({ hard: "Le poids stagne" }, {});
  assert.match(heavy, /Tu m'as écrit « Le poids stagne » : c'est fréquent à ce stade, on ajuste une seule chose\. La semaine du \d+ \S+ sera allégée/, heavy);
  // Semaine sans difficulté ni gêne : une transition neutre, pas « Rien à corriger de mon côté ».
  const calm = variant({ hard: "" }, { pains: [] });
  assert.match(sentences(calm)[1], /on ajuste une seule chose\.$/, calm);
  assert.doesNotMatch(calm, NOTHING, calm);
  // Sans décision (allègement refusé) : la phrase de cap reste.
  const refused = { ...w, decisions: w.decisions.map(d => (d.id === del.id ? { ...d, status: /** @type {const} */ ("refusee") } : d)) };
  const capTxt = draft(refused, ines);
  assert.match(sentences(capTxt)[2], CAP, capTxt);
  assert.doesNotMatch(capTxt, /allégée|on ajuste/, capTxt);
});

test("brouillon de bilan : la difficulté citée est introduite par l'élève (« Tu m'as écrit « … » : »), quel que soit le texte", () => {
  const now = Date.parse("2026-12-20T09:30:00Z");
  const w = simulate({ now });
  const ines = /** @type {Checkin} */ (w.checkins.find(k => k.id === "chk_ines_2026-12-07"));
  /** @param {string} hard */
  const with2 = hard => {
    const k = { ...ines, answers: { ...ines.answers, hard } };
    return E.draftFor({ ...w, checkins: w.checkins.map(x => (x.id === ines.id ? k : x)) }, { type: "bilan", clientId: "ines", ref: { checkinId: k.id } }, now).split(/(?<=[.!?])\s+(?=[A-ZÀ-Ý])/)[1];
  };
  // Deux tournures par difficulté, une semaine sur deux : l'une ou l'autre.
  const oneOf = (/** @type {string} */ got, /** @type {string[]} */ list) => assert.ok(list.includes(got), got);
  oneOf(with2("Courbatures en début de semaine."), ["Tu m'as écrit « Courbatures en début de semaine » : marche un peu le lendemain, ça passe plus vite.", "Tu m'as écrit « Courbatures en début de semaine » : elles passent en trois à cinq jours, et il y en a de moins en moins au fil des séances."]);
  // Genou à 6/10 cette semaine-là, « aucune douleur » depuis : ses mots, puis sa note, la même que dans le résumé (V5C-09).
  assert.equal(with2("Le genou a tiré dans les escaliers"), "Tu m'as écrit « Le genou a tiré dans les escaliers ».");
  const other = ["dis-m'en un peu plus, on trouvera une solution ensemble.", "raconte-moi ce qui coince, on cherchera une solution ensemble."];
  oneOf(with2("Les détails :"), other.map(r => `Tu m'as écrit « Les détails » : ${r}`));
  oneOf(with2("Tout ça ?"), other.map(r => `Tu m'as écrit « Tout ça ? » : ${r}`));
  // Aucun brouillon de bilan de la démo ne commence plus une phrase par « Pour « … » ».
  for (const k of w.checkins) {
    const t = E.draftFor(w, { type: "bilan", clientId: k.clientId, ref: { checkinId: k.id } }, now);
    assert.doesNotMatch(t, /Pour «/, t);
    for (const m of t.matchAll(/Tu m'as écrit « [^»]+ » : (.)/g)) assert.match(m[1], /[a-zà-ÿ]/, t);
  }
});

test("démo : réponses aux bilans variées, jamais la même phrase deux semaines de suite ; réponses écrites à la main pour Julie", () => {
  const now = Date.parse("2026-12-20T09:30:00Z");
  const w = simulate({ now });
  const sentences = (/** @type {string} */ s) => s.split(/(?<=[.!?])\s+/).filter(x => x.length > 25);
  let pairs = 0;
  for (const c of w.clients) {
    const replies = w.checkins
      .filter(k => k.clientId === c.id && k.status === "valide")
      .sort((a, b) => a.week.localeCompare(b.week))
      .map(k => w.messages.find(m => m.clientId === c.id && m.from === "coach" && m.ref && m.ref.type === "bilan" && m.ref.id === k.id))
      .map(m => (m && m.text) || "");
    for (let i = 1; i < replies.length; i++) {
      if (!replies[i] || !replies[i - 1]) continue;
      pairs++;
      const before = new Set(sentences(replies[i - 1]));
      for (const s of sentences(replies[i])) assert.ok(!before.has(s), `${c.id} : « ${s} » deux semaines de suite`);
    }
  }
  assert.ok(pairs > 50, `${pairs} paires de semaines comparées`);
  // Julie : ses dernières réponses sont écrites à la main (pas de « Tu m'as écrit », pas la phrase de cap du modèle).
  const julie = w.messages.filter(m => m.clientId === "julie" && m.from === "coach" && m.ref && m.ref.type === "bilan").map(m => m.text || "");
  const hand = julie.filter(t => !/Tu m'as écrit|garde le cap|même plan la semaine|Rien ne change pour la semaine/.test(t));
  assert.ok(hand.length >= 3, hand.join("\n"));
});

/* ---------------- 2. Mehdi (hybride) : jours en présentiel, carte d'absence ---------------- */

test("démo : Mehdi (hybride) a un jour en présentiel ; rien de noté ce jour-là, la carte le demande", () => {
  const now = Date.parse("2026-12-20T09:30:00Z");
  const w = simulate({ now });
  const c = E.clientOf(w, "mehdi");
  assert.ok(c && c.format === "hybride");
  assert.ok(Array.isArray(c.coachDays) && c.coachDays.length >= 1 && c.coachDays.every(d => Number.isInteger(d) && d >= 1 && d <= 7));
  const ag = E.agendaFor(w, "mehdi", now);
  assert.ok(ag);
  // Sa dernière séance en présentiel des 7 derniers jours : faite, avec le coach.
  const coachDays = /** @type {number[]} */ (c.coachDays);
  const day = ag.days.filter(d => d.date < ag.date && d.date >= addDays(ag.date, -7) && d.status === "faite" && coachDays.includes(wdn(dn(d.date)))).pop();
  assert.ok(day, "une séance en présentiel la semaine passée");
  assert.ok(!E.queue(w, now).some(k => k.id.startsWith("c-act-abs-mehdi-")), "il est venu : pas de carte");
  // Rien de noté ce jour-là. Sophie a aussi une séance pas notée : une seule carte dans la file, dépliée ici.
  const D = E.daysOf(w, "mehdi");
  const gone = { ...w, days: { ...w.days, mehdi: { ...D, [day.date]: { ...D[day.date], sessions: [] } } } };
  assert.deepEqual(E.queue(gone, now).filter(k => k.id.startsWith("c-act-abs-")).map(k => k.title), ["2 séances en présentiel pas notées"]);
  const card = E.queue(gone, now, { split: true }).find(k => k.id === `c-act-abs-mehdi-${day.date}`);
  assert.ok(card, "carte d'absence");
  assert.equal(card.type, "activite");
  assert.match(card.title, /^Mehdi : séance (de \S+|du \d+ \S+) pas notée$/);
  assert.deepEqual(card.actions.map(a => a.id), ["noter", "decompter", "pas_la"]);
  assert.equal(card.actions[1].label, "Décompter du forfait");
});

/* ---------------- Démo : programmes en cours, à des avancements variés ---------------- */

test("démo : un programme finit cette semaine, un la semaine prochaine, les autres en cours (semaine 2 à 10 sur 8 à 12)", () => {
  for (const iso of ["2026-12-20T09:30:00Z", "2027-01-05T09:00:00Z"]) {
    const now = Date.parse(iso);
    const w = simulate({ now });
    const pp = w.clients.map(c => ({ id: c.id, p: E.programProgress(w, c.id, now) }));
    for (const { id, p } of pp) {
      assert.ok(p, `${iso} ${id}`);
      assert.ok(!p.over, `${iso} ${id} : programme en cours`);
      assert.ok(p.weeks >= 8 && p.weeks <= 12, `${iso} ${id} : ${p.weeks} semaines`);
      // Nina vient d'arriver (questionnaire santé à confirmer) : sa première semaine.
      if (id === "nina") assert.equal(p.week, 1, iso);
      else if (id !== "emilie") assert.ok(p.week >= 2 && p.week <= 10, `${iso} ${id} : semaine ${p.week}`);
    }
    const soon = pp.filter(x => x.p && x.p.daysLeft <= 7).map(x => x.id);
    const next = pp.filter(x => x.p && x.p.daysLeft > 7 && x.p.daysLeft <= 14).map(x => x.id);
    assert.deepEqual(soon, ["emilie"], `${iso} : fin cette semaine`);
    assert.deepEqual(next, ["camille"], `${iso} : fin la semaine prochaine`);
    assert.ok(new Set(pp.map(x => x.p && x.p.week)).size >= 7, `${iso} : avancements variés`);
  }
});

/* ---------------- Séance vide : refus net, « Reprendre » ou « Abandonner » (demande ÉLÈVE-2) ---------------- */

test("séance sans aucune série notée : finishSession refuse (même monde), abandonSession ne compte pour rien", () => {
  const w = world("2026-11-30");
  const mon = "2026-12-07";
  assert.deepEqual(E.canFinishSession(w, "alex", T(mon, 18)), { ok: false, reason: "none", why: "Aucune séance en cours." });
  const live = E.startSession(w, { clientId: "alex" }, T(mon, 18));
  assert.notEqual(live, w);
  const can = E.canFinishSession(live, "alex", T(mon, 18, 30));
  assert.equal(can.ok, false);
  assert.ok(!can.ok && can.reason === "empty" && /aucune série/.test(can.why) && !/[A-Z]{3}/.test(can.why), JSON.stringify(can));
  assert.equal(E.finishSession(live, { clientId: "alex", rpe: 7 }, T(mon, 18, 30)), live, "refus : même monde");
  const log = () => /** @type {any} */ (E.daysOf(live, "alex")[mon]).sessions[0];
  assert.equal(log().status, "en_cours", "la séance reste ouverte : « Reprendre »");
  // « Abandonner la séance » : ni assiduité, ni tonnage, ni records ; la séance prévue reste à faire.
  const gone = E.abandonSession(live, { clientId: "alex" }, T(mon, 18, 31));
  const day = /** @type {any} */ (E.daysOf(gone, "alex")[mon]);
  assert.equal(day.sessions[0].status, "abandonnee");
  const c = E.clientOf(gone, "alex");
  assert.ok(c);
  const m = E.metrics(c, E.daysOf(gone, "alex"), mon, mon, { program: E.programFor(gone, "alex"), today: mon });
  assert.deepEqual([m.done, m.tonnage, m.prs.length, m.abandoned], [0, 0, 0, 0]);
  const ag = E.agendaFor(gone, "alex", T(mon, 18, 32));
  assert.ok(ag && ag.today.kind !== "faite", "pas comptée comme faite");
  assert.ok(E.canStartSession(gone, "alex", T(mon, 18, 40)).ok, "elle peut être refaite");
  // Une série notée : la séance se termine normalement.
  const plan = E.todayFor(live, "alex", T(mon, 18, 1));
  assert.ok(plan);
  const it = plan.items.find(i => i.unit === "reps");
  assert.ok(it);
  const one = E.logSet(live, { clientId: "alex", itemId: it.itemId, reps: 10, kg: it.sets[0].kg, feel: "correct" }, T(mon, 18, 10));
  assert.deepEqual(E.canFinishSession(one, "alex", T(mon, 18, 40)), { ok: true, why: "" });
  const fin = E.finishSession(one, { clientId: "alex", rpe: 7 }, T(mon, 18, 40));
  assert.equal(/** @type {any} */ (E.daysOf(fin, "alex")[mon]).sessions[0].status, "faite");
  // La ligne notée est de la mobilité : dite à part, jamais « 1 série » (NE-06).
  assert.match(/** @type {string} */ (fin.messages[fin.messages.length - 1].text), /^Séance faite : .+, mobilité faite en 40 min, effort 7\/10\.$/);
});

test("séance sans exercice à noter (consigne seule) : se termine sans série et compte", () => {
  let w = world("2026-11-30");
  const p = E.programFor(w, "alex");
  assert.ok(p);
  const walk = { id: "s-marche", name: "Marche", blocks: [{ id: "b-marche", type: "texte", text: "Marche 30 min à allure confortable.", items: [] }] };
  w = E.updateProgram(w, { program: { ...p, sessions: [/** @type {any} */ (walk)] } }, T("2026-11-30", 10));
  const mon = "2026-12-07";
  const live = E.startSession(w, { clientId: "alex" }, T(mon, 18));
  assert.notEqual(live, w);
  assert.deepEqual(E.canFinishSession(live, "alex", T(mon, 18, 30)), { ok: true, why: "" });
  const fin = E.finishSession(live, { clientId: "alex" }, T(mon, 18, 30));
  assert.equal(/** @type {any} */ (E.daysOf(fin, "alex")[mon]).sessions[0].status, "faite");
  assert.equal(fin.messages[fin.messages.length - 1].text, "Séance faite : Marche, 30 min.");
});

/* ---------------- COACH-2 : copie en attente (cycle suivant) et ancien programme ---------------- */

test("copie en attente : message « Léa a ajusté ton prochain programme (…). », propagation et assignedTo ; ancien programme : aucun message", async () => {
  const { getTemplate } = await import("../../src/domain/templates.js");
  let w = world("2026-11-30");
  const current = E.programFor(w, "alex");
  assert.ok(current);
  // Modèle du coach, attribué avec un début différé (jeudi 10 déc.).
  const tpl = /** @type {any} */ ({ ...getTemplate("tpl-haut-bas"), id: "tpl-coach-hb", name: "Haut / bas" });
  w = E.updateProgram(w, { program: tpl }, T("2026-11-30", 10));
  w = E.assignProgram(w, { templateId: "tpl-coach-hb", clientIds: ["alex"], start: "2026-12-10" }, T("2026-12-02", 20));
  const c = E.clientOf(w, "alex");
  assert.ok(c && c.nextProgram);
  const pendingId = c.nextProgram.programId;
  assert.deepEqual(E.assignedTo(w, "tpl-coach-hb").map(x => x.id), ["alex"], "la copie en attente compte");
  assert.deepEqual(E.assignedTo(w, /** @type {string} */ (current.templateId)).map(x => x.id), ["alex"]);
  // Le coach modifie la copie en attente.
  const pend = /** @type {any} */ (w.programs.find(p => p.id === pendingId));
  const edited = { ...pend, sessions: pend.sessions.map((/** @type {any} */ s, i) => (i ? s : { ...s, name: "Haut lourd" })) };
  const n1 = E.updateProgram(w, { program: edited }, T("2026-12-03", 9));
  const last = (/** @type {World} */ x) => x.messages[x.messages.length - 1];
  assert.equal(last(n1).text, "Léa a ajusté ton prochain programme (« Haut / bas », dès le 10 déc.).");
  assert.deepEqual(last(n1).change?.lines, [`${pend.sessions[0].name} s'appelle maintenant Haut lourd`]);
  // Le programme en cours : le message habituel.
  const n2 = E.updateProgram(n1, { program: { ...current, name: "Full body d'Alex" } }, T("2026-12-03", 10));
  assert.deepEqual([last(n2).text, last(n2).change?.lines], ["Léa a ajusté ton programme.", ["Nouveau nom : Full body d'Alex"]]);
  // Le modèle change : la copie en attente est en retard, l'aperçu le dit, la propagation la met à jour.
  const t2 = /** @type {any} */ (n2.programs.find(p => p.id === "tpl-coach-hb"));
  const n3 = E.updateProgram(n2, { program: { ...t2, sessions: t2.sessions.map((/** @type {any} */ s, i) => (i === 1 ? { ...s, name: "Bas lourd" } : s)) } }, T("2026-12-04", 9));
  const prev = E.propagationPreview(n3, "tpl-coach-hb");
  assert.equal(prev.length, 1);
  assert.deepEqual([prev[0].clientId, prev[0].pending, prev[0].programIds], ["alex", true, [pendingId]]);
  assert.ok(prev[0].changes.length >= 1);
  const n4 = E.propagateTemplate(n3, { templateId: "tpl-coach-hb" }, T("2026-12-04", 10));
  const up = /** @type {any} */ (n4.programs.find(p => p.id === pendingId));
  assert.equal(up.sessions[1].name, "Bas lourd");
  assert.equal(last(n4).text, "Léa a ajusté ton prochain programme (« Haut / bas », dès le 10 déc.).");
  assert.deepEqual(E.propagationPreview(n4, "tpl-coach-hb"), [], "à jour");
  // Le 10 déc., le nouveau programme démarre ; l'ancien rejoint l'historique. Le modifier n'envoie aucun message.
  const n5 = E.syncWorld(n4, T("2026-12-10", 6));
  assert.equal(E.programFor(n5, "alex")?.id, pendingId);
  const old = /** @type {any} */ (n5.programs.find(p => p.id === current.id));
  assert.ok(old && (E.clientOf(n5, "alex")?.pastPrograms || []).some(x => x.programId === current.id));
  const n6 = E.updateProgram(n5, { program: { ...old, name: "Ancien programme" } }, T("2026-12-10", 12));
  assert.notEqual(n6, n5);
  assert.equal(n6.messages.length, n5.messages.length, "aucun message pour un ancien programme");
  assert.deepEqual(E.assignedTo(n6, /** @type {string} */ (current.templateId)).map(x => x.id), [], "jamais pour un ancien programme");
});
