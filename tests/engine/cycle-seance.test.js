// @ts-check
// Le cycle relié aux séances : ce que l'élève NOTE adapte la séance du jour, tout de suite ; le calendrier seul ne change rien ; son
// programme ne bouge pas ; la main lui reste ; son coach n'en lit la raison que si l'élève la partage.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { easeOf, cycleBar, signsOf, tipsFor, cycleWhy, SIGNS, CYCLE_RULE, isCycleWhy } from "../../src/domain/cycle-day.js";
import { EXERCISES, getExercise } from "../../src/domain/exercises.js";
import { impactOf } from "../../src/domain/effort.js";
import { HEALTH_IDS } from "../../src/domain/health.js";
import { sharedDay, sharedClient } from "../../src/sync/proj.js";
import { modeSaid } from "../../src/engine/coach-day.js";
import { questionCtx } from "../../src/views/student/assistant-ctx.js";
import { copilotFacts } from "../../src/views/coach/queue-ai.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { tsAt, addDays } from "../../src/lib/dates.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const TZ = "Europe/Paris";
/** @param {string} key @param {number} h @param {number} [m] */
const T = (key, h, m = 0) => tsAt(key, h, m, TZ);
const MON = "2026-11-02";

/** Une élève au suivi activé, séance le lundi. @param {{ share?: string, coach?: boolean, template?: string, level?: string }} [o] @returns {World} */
function nora(o = {}) {
  const t = T(MON, 8);
  /** @type {World} */
  const blank = { v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  const w = E.addClient(blank, { firstName: "Nora", level: o.level || "complet", timezone: TZ, id: "nora", sex: "F", templateId: o.template || "tpl-haut-bas" }, t);
  const n = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  return E.setCycleSettings(n, { clientId: "nora", enabled: true, regular: true, share: o.share || "rien" }, t);
}
/** @param {World} w @param {any} a @param {number} [at] */
const note = (w, a, at = T(MON, 9)) => E.logCycle(w, { clientId: "nora", ...a }, at);
/** @param {World} w @param {number} [at] @param {any} [o] */
const plan = (w, at = T(MON, 10), o) => /** @type {any} */ (E.todayFor(w, "nora", at, o));
/** @param {any} p séries de travail */
const work = p => p.items.filter((/** @type {any} */ i) => i.blockType !== "mobilite").reduce((/** @type {number} */ n, /** @type {any} */ i) => n + i.sets.length, 0);

test("la règle : ce qu'elle ressent décide, jamais le flux seul", () => {
  assert.equal(easeOf(null), null);
  assert.equal(easeOf({ flow: "abondant" }), null, "le flux seul ne dit pas comment on se sent");
  assert.equal(easeOf({ flow: "moyen", feel: 3 })?.level, 0, "bien : séance normale, même pendant les règles");
  assert.equal(easeOf({ feel: 2 })?.level, 0);
  assert.equal(easeOf({ feel: 2 })?.easy, true);
  assert.equal(easeOf({ feel: 2, signs: ["fatigue"] })?.level, 1);
  assert.equal(easeOf({ feel: 1 })?.level, 1);
  assert.equal(easeOf({ feel: 1, signs: ["crampes"] })?.level, 1);
  assert.equal(easeOf({ feel: 1, signs: ["crampes", "fatigue"] })?.level, 2);
  assert.equal(easeOf({ feel: 1, flow: "abondant", signs: ["crampes"] })?.level, 2);
  assert.equal(easeOf({ feel: 2, flow: "abondant" })?.level, 1);
  assert.match(cycleWhy(/** @type {any} */ (easeOf({ feel: 2, flow: "abondant" }))), /^Flux abondant aujourd'hui : /, "« Moyen » ne se dit pas « journée difficile »");
  assert.match(cycleWhy(/** @type {any} */ (easeOf({ feel: 1, flow: "abondant" }))), /^Flux abondant et journée difficile : /);
  assert.equal(easeOf({ feel: 1, signs: ["seins", "moral"] })?.level, 1, "deux signes légers ne font pas une séance douce");
  assert.equal(easeOf({ flow: "moyen", signs: ["crampes"] }, 1)?.level, 1, "énergie basse déjà dite : elle compte");
  assert.deepEqual(signsOf({ signs: ["moral", "crampes", "x", "crampes"] }), ["crampes", "moral"]);
});

test("les signes écartent ce qui gêne, et rien que ça", () => {
  const e = (/** @type {any[]} */ signs) => easeOf({ feel: 2, signs });
  const x = (/** @type {string} */ id) => getExercise(id);
  assert.equal(cycleBar(x("crunch"), e(["crampes"])), "ventre");
  assert.equal(cycleBar(x("superman"), e(["ventre"])), "ventre", "à plat ventre");
  assert.equal(cycleBar(x("squat-saute"), e(["seins"])), "saut");
  assert.equal(cycleBar(x("souleve-de-terre"), e(["dos"])), "dos");
  assert.equal(cycleBar(x("squat"), e(["dos"])), "dos", "une barre sur le dos");
  assert.equal(cycleBar(x("squat-goblet"), e(["dos"])), null);
  assert.equal(cycleBar(x("chat-vache"), e(["dos"])), null, "la mobilité du dos fait du bien");
  for (const s of ["fatigue", "tete", "moral"]) for (const ex of EXERCISES) assert.equal(cycleBar(ex, e([s])), null, `${s} n'écarte aucun exercice (${ex.id})`);
  for (const ex of EXERCISES) if (impactOf(ex.id) > 0) assert.equal(cycleBar(ex, e(["crampes"])), "saut");
});

test("« Moyen » et des crampes : une série de moins, pas de hausse, les abdos forcés laissent leur place", () => {
  const w = nora(), normal = plan(w), before = JSON.stringify(E.programFor(w, "nora"));
  assert.equal(normal.mode, "normale");
  const n = note(w, { flow: "moyen", feel: 2, signs: ["crampes"] }), p = plan(n);
  assert.equal(p.mode, "prudente");
  assert.equal(p.modeBy, "cycle");
  assert.match(p.modeWhy, /^Crampes aujourd'hui : une série de moins, rien qui force sur le ventre, pas de saut et les charges ne montent pas\.$/);
  assert.ok(work(p) < work(normal), `${work(normal)} → ${work(p)}`);
  for (const it of p.items) assert.equal(cycleBar(getExercise(it.exerciseId), p.ease), null, it.name);
  assert.equal(JSON.stringify(E.programFor(n, "nora")), before, "son programme n'a pas bougé");
  // Demain, sans rien noter : comme prévu.
  const next = n.days.nora[addDays(MON, 1)];
  assert.equal(next, undefined);
  for (let d = 1; d < 7; d++) assert.equal(plan(n, T(addDays(MON, d), 10)).mode === "prudente" && plan(n, T(addDays(MON, d), 10)).modeBy === "cycle", false);
});

test("chaque jour du programme : aucun exercice écarté ne reste, aucun remplaçant n'est écarté lui non plus", () => {
  for (const template of ["tpl-haut-bas", "tpl-fullbody-debutant", "tpl-ppl", "tpl-maison"]) {
    let w;
    try { w = nora({ template, level: template === "tpl-fullbody-debutant" ? "essentiel" : "complet" }); } catch { continue; }
    const pr = E.programFor(w, "nora");
    if (!pr) continue;
    for (const signs of [["crampes"], ["dos"], ["seins"], ["ventre", "dos"], SIGNS.map(s => s.id)]) {
      const n = note(w, { feel: 2, signs });
      for (const s of pr.sessions) {
        const p = plan(n, T(MON, 10), { sessionId: s.id });
        for (const it of p.items) assert.equal(cycleBar(getExercise(it.exerciseId), p.ease), null, `${template} · ${s.name} · ${signs} · ${it.name}`);
        for (const x of [...p.substitutions, ...p.removed]) if (x.rule === CYCLE_RULE) assert.ok(isCycleWhy(x), x.why);
      }
    }
  }
});

test("« Difficile » avec crampes et fatigue : séance douce ; elle peut la garder normale, ou la prendre adaptée", () => {
  const w = nora(), n = note(w, { flow: "moyen", feel: 1, signs: ["crampes", "fatigue"] }), p = plan(n);
  assert.equal(p.mode, "legere");
  assert.equal(p.modeBy, "cycle");
  assert.match(p.modeWhy, /^Crampes et fatigue aujourd'hui : séance douce \(marche, mobilité\), à ton rythme\./);
  const keep = plan(n, T(MON, 10), { mode: "normale" }), usual = plan(w);
  assert.equal(keep.mode, "normale");
  assert.equal(work(keep), work(usual), "« Garder la séance normale » : la séance entière");
  assert.deepEqual(keep.items.map((/** @type {any} */ i) => i.exerciseId), usual.items.map((/** @type {any} */ i) => i.exerciseId), "ses exercices à elle");
  const mid = plan(n, T(MON, 10), { mode: "prudente" });
  assert.equal(mid.mode, "prudente");
  for (const it of mid.items) assert.equal(cycleBar(getExercise(it.exerciseId), mid.ease), null, it.name);
});

test("« Bien » : séance normale ; un signe coché n'écarte que ce qui le gêne", () => {
  const w = nora(), ok = plan(note(w, { flow: "moyen", feel: 3 }));
  assert.equal(ok.mode, "normale");
  assert.equal(ok.modeWhy, "Tu te sens bien : séance normale.");
  const p = plan(note(w, { flow: "moyen", feel: 3, signs: ["crampes"] }));
  assert.equal(p.mode, "normale");
  for (const it of p.items) assert.equal(cycleBar(getExercise(it.exerciseId), p.ease), null, it.name);
});

test("le plus protecteur l'emporte : une douleur au seuil reste prudente, une douleur forte arrête", () => {
  const w = nora(), sore = E.reportPain(w, { clientId: "nora", zone: "epaule", score: 6 }, T(MON, 9)), n = note(sore, { feel: 2, signs: ["crampes"] }), p = plan(n);
  assert.equal(p.mode, "prudente");
  assert.notEqual(p.modeBy, "cycle");
  assert.match(p.modeWhy, /épaule/i);
  assert.match(p.modeWhy, /Et pour ton cycle : rien qui force sur le ventre et pas de saut\.$/);
  // Une douleur loin de la séance (genou, un jour de haut du corps) n'y change rien : c'est le cycle qui l'allège, et qui le dit.
  const far = plan(note(E.reportPain(w, { clientId: "nora", zone: "genou", score: 6 }, T(MON, 9)), { feel: 2, signs: ["crampes"] }));
  assert.equal(far.modeBy, "cycle");
  const stop = note(E.reportPain(w, { clientId: "nora", zone: "genou", score: 9 }, T(MON, 9)), { feel: 3 });
  assert.equal(plan(stop).mode, "repos");
});

test("le lien se coupe : « Adapter mes séances » éteint, la séance reste celle du programme", () => {
  const w = nora(), off = E.setCycleSettings(w, { clientId: "nora", adapt: false }, T(MON, 8)), p = plan(note(off, { feel: 1, signs: ["crampes", "fatigue"] }));
  assert.equal(p.mode, "normale");
  assert.equal(p.ease, undefined);
  const on = E.setCycleSettings(off, { clientId: "nora", adapt: true }, T(MON, 8));
  assert.equal("adapt" in /** @type {any} */ (E.clientOf(on, "nora")).cycle, false, "l'usage ordinaire ne s'écrit pas");
  assert.equal(E.setCycleSettings(w, { clientId: "nora", adapt: "oui" }, T(MON, 8)), w);
});

test("noter un détail ne touche pas au reste ; null l'enlève ; rien de neuf : même monde", () => {
  const w = nora(), a = note(w, { flow: "leger" }), b = note(a, { feel: 1 }), c = note(b, { signs: ["dos"] });
  assert.deepEqual(c.days.nora[MON].cycle, { flow: "leger", feel: 1, signs: ["dos"] });
  assert.equal(note(c, { feel: 1 }), c);
  assert.deepEqual(note(c, { signs: [] }).days.nora[MON].cycle, { flow: "leger", feel: 1 });
  assert.equal("cycle" in note(a, { flow: null }).days.nora[MON], false);
  for (const bad of [{}, { flow: "beaucoup" }, { feel: 4 }, { signs: ["mal"] }, { signs: "crampes" }]) assert.equal(note(c, bad), c, JSON.stringify(bad));
});

test("séance ouverte : ce qui reste s'allège tout de suite, ce qui est fait reste, l'élève peut annuler l'échange", () => {
  const w = nora(), t = T(MON, 10), ids = E.programFor(w, "nora").sessions.map((/** @type {any} */ s) => s.id);
  // Une séance qui contient un exercice que des crampes écartent.
  const sid = ids.find((/** @type {string} */ id) => plan(w, t, { sessionId: id }).items.some((/** @type {any} */ i) => cycleBar(getExercise(i.exerciseId), easeOf({ feel: 2, signs: ["crampes"] }))));
  assert.ok(sid, "le modèle a une séance avec du travail d'abdos");
  let n = E.startSession(w, { clientId: "nora", sessionId: sid, id: "log_1" }, t);
  const p0 = plan(n, t), first = p0.items.find((/** @type {any} */ i) => i.blockType !== "mobilite");
  n = E.logSet(n, { clientId: "nora", logId: "log_1", itemId: first.itemId, set: 1, reps: 8, kg: 20 }, T(MON, 10, 5));
  const after = note(n, { feel: 2, signs: ["crampes"], at: first.itemId }, T(MON, 10, 6)), log = after.days.nora[MON].sessions[0], p1 = plan(after, T(MON, 10, 6));
  assert.equal(log.mode, "prudente");
  assert.equal(log.sets.length, 1, "la série faite reste");
  assert.equal(p1.modeBy, "cycle");
  assert.match(p1.modeWhy, /^Crampes aujourd'hui/);
  const swaps = log.subs.filter((/** @type {any} */ s) => isCycleWhy(s));
  assert.ok(swaps.length > 0);
  for (const it of p1.items.filter((/** @type {any} */ i) => !i.done)) assert.equal(cycleBar(getExercise(it.exerciseId), p1.ease), null, it.name);
  const d = after.decisions.find((/** @type {any} */ x) => x.rule === CYCLE_RULE);
  assert.ok(d && E.canUndo(after, d, T(MON, 10, 7), "eleve"));
  assert.equal(E.canUndo(after, d, T(MON, 10, 7), "coach"), false, "jamais son coach");
  assert.equal(E.undoDecision(after, { decisionId: d.id, by: "coach" }, T(MON, 10, 7)), after);
  assert.notEqual(E.undoDecision(after, { decisionId: d.id, by: "eleve" }, T(MON, 10, 7)), after);
  assert.equal(after.messages.length, n.messages.length, "rien ne part dans le fil");
  // Une note d'hier n'y touche pas.
  assert.equal(note(n, { feel: 1, signs: ["crampes"], date: addDays(MON, -1) }, T(MON, 10, 6)).days.nora[MON], n.days.nora[MON]);
});

test("son coach : rien sans partage ; le jour avec « phase » ; ce que l'élève ressent, et l'effet, avec « ressenti » ; jamais le flux", () => {
  const t = T(MON, 10), a = { flow: "abondant", feel: 1, signs: ["crampes"] };
  for (const share of ["rien", "phase", "ressenti"]) {
    const w = note(nora({ share }), a), c = /** @type {any} */ (E.clientOf(w, "nora")), log = E.startSession(w, { clientId: "nora", id: "log_1", mode: "prudente" }, t);
    const raw = JSON.stringify([sharedDay(log, c, MON), sharedClient(c, "eleve"), log.decisions.map(d => E.coachDecision(log, d))]);
    assert.equal(raw.includes("abondant"), false, `${share} : le flux ne part pas`);
    const view = E.coachCycleView(w, "nora", t), day = /** @type {any} */ (sharedDay(log, c, MON));
    if (share === "ressenti") {
      assert.deepEqual(view, { label: "Jour 1 du cycle, règles", feel: 1, signs: ["crampes"] });
      assert.deepEqual(day.cycle, { flow: "moyen", feel: 1, signs: ["crampes"], level: 2 });
      // La copie du coach arrive à la même séance que le téléphone de l'élève, sans connaître le flux.
      assert.equal(easeOf(day.cycle)?.level, easeOf(a)?.level);
    } else {
      assert.equal(/crampes|ressenti|"feel"|"signs"|"level":\d|Cycle : /i.test(raw), false, `${share} : ${raw}`);
      assert.deepEqual(view, share === "phase" ? { label: "Jour 1 du cycle, règles" } : null);
      assert.deepEqual(day.cycle, share === "phase" ? { flow: "moyen" } : undefined);
    }
    assert.equal(raw.includes(CYCLE_RULE), share === "ressenti" && log.decisions.length > 0);
  }
});

test("grossesse ou accouchement récent : ses notes de cycle ne décident de rien, la séance y est déjà prudente", () => {
  const w = nora(), g = E.answerHealth(w, { clientId: "nora", answers: { ...Object.fromEntries(HEALTH_IDS.map(id => [id, false])), grossesse: true } }, T(MON, 8)), n = note(g, { feel: 1, signs: ["crampes", "fatigue"] });
  assert.equal(plan(n).ease, undefined);
  assert.notEqual(plan(n).modeBy, "cycle");
});

test("les conseils : deux au plus, un par signe ; aucun mot médical", () => {
  assert.equal(tipsFor(SIGNS.map(s => s.id)).length, 2);
  assert.deepEqual(tipsFor([]), []);
  // Un jour sans charges : rien sur des séries, un échauffement ou une séance qui n'existent pas.
  const calm = tipsFor(SIGNS.map(s => s.id), 9, true);
  assert.deepEqual(calm.map(x => x.id), SIGNS.map(s => s.id));
  assert.doesNotMatch(calm.map(x => `${x.title} ${x.text}`).join(" "), /séries?|échauffement|à chaque effort|avant la séance|commencer/i);
  const all = [...[...tipsFor(SIGNS.map(s => s.id), 9), ...calm].flatMap(x => [x.title, x.text]), ...SIGNS.map(s => cycleWhy(/** @type {any} */ (easeOf({ feel: 1, signs: [s.id] }))))].join(" ");
  assert.equal(/\b(?:soign|guéri|rééducation|diagnosti|thérap|patient|ordonnance|prescri|trait(?:er|ement))/i.test(all), false);
});

test("les mots du coach : « adaptée » sans raison, ou la raison si l'élève la partage ; « Garder la même charge » a son mot à elle", () => {
  const t = T(MON, 10), a = { feel: 2, signs: ["crampes"] }, hard = { feel: 1, signs: ["crampes", "fatigue"] };
  const said = (/** @type {string} */ share, /** @type {any} */ x) => { const w = note(nora({ share }), x); return modeSaid(w, /** @type {any} */ (E.clientOf(w, "nora")), plan(w, t)); };
  assert.equal(said("rien", a), "version adaptée aujourd'hui");
  assert.equal(said("phase", a), "version adaptée aujourd'hui");
  assert.equal(said("ressenti", a), "version adaptée (crampes)");
  assert.equal(said("rien", hard), "version légère (adaptée aujourd'hui)");
  assert.equal(said("ressenti", hard), "version légère (crampes et fatigue)");
  assert.equal(said("ressenti", { feel: 1 }), "version adaptée (journée difficile)");
  const p = plan(note(nora(), a), t);
  for (const it of p.items) { assert.equal(it.target.increase, false, it.name); assert.equal(/prudente/i.test(it.target.why), false, it.target.why); }
});

test("rien du cycle ne part à l'IA : ni ses signes, ni son ressenti, ni la raison de la séance", () => {
  const w = note(nora(), { flow: "abondant", feel: 1, signs: ["crampes", "seins"] }), t = T(MON, 10);
  const sent = JSON.stringify([questionCtx(w, "nora", t), copilotFacts(w, "nora", t)]);
  assert.equal(/crampes|seins|cycle|règles|flux|ressenti/i.test(sent), false, sent);
});
