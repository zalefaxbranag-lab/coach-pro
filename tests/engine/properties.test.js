// @ts-check
/**
 * Propriétés du moteur sur 2 000 histoires simulées : élèves tirés au hasard (niveau, programme, assiduité, douleurs,
 * pesées, cycle…), trois fuseaux, règles du coach variées, fins d'histoire autour des changements d'heure.
 * Chaque histoire est vécue jour par jour par les commandes du moteur (`simulateClient`), puis passée au crible.
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulateClient, randomPersona } from "../../src/demo/simulate.js";
import { getExercise } from "../../src/domain/exercises.js";
import { countsForAgenda, logsOf, setsOf } from "../../src/engine/util.js";

const N = 2000;
const TZS = ["Europe/Paris", "America/New_York", "Asia/Tokyo"];
const MISSED = ["decaler", "sauter", "rattraper_weekend"];
const PROGRESSION = ["double", "lineaire", "ressenti"];
const DELOAD = ["toutes", "signaux", "jamais"];
/** Fins d'histoire : autour des changements d'heure (Paris, New York) et de la bascule de 4 h. */
const ENDS = [
  "2026-03-29T09:30:00Z", // Paris : heure d'été depuis 2 h du matin
  "2026-03-30T05:10:00Z",
  "2026-03-09T13:00:00Z", // New York : heure d'été la veille
  "2026-10-25T08:00:00Z", // Paris : retour à l'heure d'hiver le jour même
  "2026-10-26T02:30:00Z", // 3 h 30 à Paris : encore la journée de la veille
  "2026-11-01T15:00:00Z", // New York : heure d'hiver
  "2026-06-15T21:45:00Z",
  "2026-12-20T09:30:00Z",
  "2027-01-04T03:59:00Z",
  "2026-02-28T22:10:00Z",
].map(Date.parse);
const FORBIDDEN = /\b(trait(er|e|é|ée|és|ées|ement|ements)|soign\w*|guéri\w*|rééducation|diagnostic\w*|thérapi\w*|patient(e|s|es)?|ordonnance\w*|prescription\w*|ovulation|fertil\w*)\b/i;

/** @param {number} i */
function caseOf(i) {
  const tz = TZS[i % 3];
  const end = ENDS[Math.floor(i / 3) % ENDS.length];
  const now = i % 2 === 0 ? end : end + (((i * 7919) % 4320) - 2160) * 60000; // ± 36 h, à la minute
  const rules = {
    missed: MISSED[Math.floor(i / 2) % 3],
    progression: PROGRESSION[Math.floor(i / 5) % 3],
    deload: { mode: DELOAD[Math.floor(i / 7) % 3], every: 4 + (i % 4) },
    painThreshold: 2 + (i % 6),
    autoProgression: Math.floor(i / 11) % 2 === 0,
  };
  return { seed: 1000 + i, now, tz, rules, persona: randomPersona(i) };
}

/** Toutes les chaînes et tous les nombres d'une valeur. @param {any} v @param {(s:string, path:string) => void} onStr @param {(n:number, path:string) => void} onNum */
function walk(v, onStr, onNum, path = "") {
  if (typeof v === "string") onStr(v, path);
  else if (typeof v === "number") onNum(v, path);
  else if (Array.isArray(v)) v.forEach((x, i) => walk(x, onStr, onNum, `${path}[${i}]`));
  else if (v && typeof v === "object") for (const k of Object.keys(v)) walk(v[k], onStr, onNum, path ? `${path}.${k}` : k);
}

/** @param {any} o */
function deepFreeze(o) {
  if (o && typeof o === "object" && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const k of Object.keys(o)) deepFreeze(o[k]);
  }
  return o;
}

/** Nombres qui peuvent être négatifs : pentes et écarts (le poids baisse). */
const SIGNED = /(slope|delta|diff|trend|change)$/i;
/** Textes destinés aux personnes (pas les identifiants). @param {string} path */
const isText = path => /(^|\.)(text|why|title|label|sentence|detail|summary|note|excerpt|rule|modeWhy|name|win|hard)(\[\d+\])?$/.test(path);

/**
 * Invariants d'une histoire. Renvoie la liste des écarts (vide si tout va bien).
 * @param {number} i @param {ReturnType<typeof caseOf>} k @param {any} W
 */
function check(i, k, W) {
  /** @type {string[]} */
  const bad = [];
  const { persona: p, now, tz, rules } = k;
  const say = (/** @type {string} */ m) => bad.push(`#${i} ${p.id} ${tz} ${new Date(now).toISOString()} : ${m}`);
  const c = E.clientOf(W, p.id);
  if (!c) { say("élève absent"); return bad; }
  if (c.timezone !== tz) say(`fuseau ${c.timezone}`);
  const days = E.daysOf(W, p.id);
  const today = E.todayOf(c, now);
  const program = E.programFor(W, p.id);
  const keys = Object.keys(days).sort();

  // 1. Journées : clés valides, rien dans le futur, une séance au plus par jour, horodatages cohérents (journée à 4 h).
  /** @type {Map<string, number>} meilleure charge passée par item + exercice */
  const prevMax = new Map();
  for (const key of keys) {
    const d = days[key];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) say(`clé de jour invalide ${key}`);
    if (key > today) say(`journée future ${key} (aujourd'hui ${today})`);
    if (c.since && key < c.since) say(`journée ${key} avant l'arrivée (${c.since})`);
    if (d.date !== key) say(`day.date ${d.date} ≠ ${key}`);
    const logs = logsOf(d);
    const counted = logs.filter(l => countsForAgenda(l) || l.status === "en_cours");
    if (counted.length > 1) say(`${counted.length} séances le ${key}`);
    const pain = d.readiness && d.readiness.pain && d.readiness.pain.score > 0 ? d.readiness.pain : null;
    for (const l of logs) {
      if (!Number.isFinite(l.startedAt) || l.startedAt > now) say(`début de séance invalide le ${key}`);
      else if (E.todayOf(c, l.startedAt) !== key) say(`séance rangée le ${key}, commencée le ${E.todayOf(c, l.startedAt)}`);
      if (l.endedAt !== undefined && (!(l.endedAt >= l.startedAt) || l.endedAt > now)) say(`fin de séance invalide le ${key}`);
      if (l.status === "faite" && !Number.isFinite(l.endedAt)) say(`séance faite sans fin le ${key}`);
      /** @type {Map<string, number>} */
      const perItem = new Map();
      let last = -Infinity;
      for (const s of setsOf(l)) {
        if (!Number.isFinite(s.at) || s.at < l.startedAt - 60000 || s.at > (l.endedAt ?? now) + 60000) say(`série hors de la séance le ${key}`);
        if (s.at < last) say(`séries dans le désordre le ${key}`);
        last = s.at;
        if (s.kg !== undefined && !(Number.isFinite(s.kg) && s.kg >= 0)) say(`charge invalide ${s.kg}`);
        if (s.reps !== undefined && !(Number.isInteger(s.reps) && s.reps >= 1)) say(`répétitions invalides ${s.reps}`);
        if (s.sec !== undefined && !(Number.isFinite(s.sec) && s.sec > 0)) say(`durée invalide ${s.sec}`);
        if (s.m !== undefined && !(Number.isFinite(s.m) && s.m > 0)) say(`distance invalide ${s.m}`);
        const n = (perItem.get(s.itemId) || 0) + 1;
        perItem.set(s.itemId, n);
        if (s.set !== n) say(`série n° ${s.set} au lieu de ${n} le ${key}`);
        // Jamais de hausse de charge un jour de douleur sur un exercice qui sollicite la zone.
        const ex = getExercise(s.exerciseId);
        const mk = `${s.itemId}|${s.exerciseId}`;
        if (pain && ex && ex.zones.includes(pain.zone) && Number.isFinite(s.kg) && prevMax.has(mk) && /** @type {number} */ (s.kg) > /** @type {number} */ (prevMax.get(mk))) {
          say(`hausse de charge un jour de douleur (${pain.zone}) : ${s.exerciseId} ${prevMax.get(mk)} → ${s.kg} kg le ${key}`);
        }
      }
    }
    for (const l of logs) for (const s of setsOf(l)) {
      const mk = `${s.itemId}|${s.exerciseId}`;
      if (Number.isFinite(s.kg)) prevMax.set(mk, Math.max(prevMax.get(mk) ?? 0, /** @type {number} */ (s.kg)));
    }
  }

  // 2. Aucun NaN, Infinity ni nombre négatif dans le monde ; textes sans vocabulaire médical ni prédiction de fertilité.
  walk(W, (s, path) => { if (isText(path) && FORBIDDEN.test(s)) say(`mot interdit dans ${path} : « ${s} »`); }, (n, path) => {
    if (!Number.isFinite(n)) say(`nombre non fini ${path} = ${n}`);
    else if (n < 0 && !SIGNED.test(path)) say(`nombre négatif ${path} = ${n}`);
  });

  // 3. Mesures (vue élève et vue coach) : finies, positives (sauf la pente du poids), assiduité dans [0, 1].
  const from = c.since && c.since < today ? c.since : today;
  for (const viewer of /** @type {const} */ (["eleve", "coach"])) {
    const m = E.metrics(c, days, from, today, { program, today, viewer });
    walk(m, () => {}, (n, path) => {
      if (!Number.isFinite(n)) say(`mesure non finie ${viewer} ${path} = ${n}`);
      else if (n < 0 && !SIGNED.test(path)) say(`mesure négative ${viewer} ${path} = ${n}`);
    });
    if (!(m.adherence >= 0 && m.adherence <= 1)) say(`assiduité ${m.adherence}`);
  }

  // 4. Planchers caloriques : jamais de cible sous le métabolisme de base estimé ; aucun chiffre hors des modes chiffrés
  // (K6), et aucune cible inventée : sans cible du coach, il faut poids, taille, âge et sexe.
  for (const key of [...keys.slice(-21), today]) {
    const n = E.nutritionFor(c, days, key, { program });
    if (!n) { say(`nutrition absente le ${key}`); continue; }
    const chiffre = n.mode === "calories" || n.mode === "macros";
    if (n.target) {
      if (!(n.target.kcal >= n.target.floorKcal) || !(n.target.floorKcal >= 800)) say(`cible ${n.target.kcal} kcal, plancher ${n.target.floorKcal} le ${key}`);
      if (!chiffre) say(`cible chiffrée en mode ${n.mode} le ${key}`);
      if (!n.target.byCoach && n.missing.length) say(`cible calculée sans ${n.missing.join(", ")} le ${key}`);
    } else if (chiffre && !n.missing.length && !(n.care && n.care.none)) say(`mode ${n.mode} sans cible ni manque le ${key}`);
    if (n.mode !== "macros" && (n.left.kcal || n.left.protein || n.over)) say(`« reste » hors du mode macros le ${key}`);
    walk(n, () => {}, (x, path) => { if (!Number.isFinite(x) || x < 0) say(`nutrition ${path} = ${x} le ${key}`); });
  }

  // 5. Décisions : version du moteur, raison humaine, le coach garde la main.
  for (const d of W.decisions) {
    if (d.engine !== E.ENGINE_VERSION) say(`décision sans version moteur ${d.id}`);
    if (typeof d.why !== "string" || d.why.trim().length < 8) say(`décision sans raison ${d.id}`);
    if (!(d.at <= now)) say(`décision future ${d.id}`);
    if (d.family === "strategie" && d.status === "appliquee") say(`stratégie appliquée sans accord ${d.id}`);
    if (d.family === "logistique" && !["appliquee", "annulee"].includes(d.status)) say(`logistique ${d.status} ${d.id}`);
    if (d.kind === "hausse_charge" && !rules.autoProgression && d.status === "appliquee") say(`hausse appliquée sans autoProgression ${d.id}`);
    if (d.kind === "hausse_charge") {
      const day = days[d.data.date];
      const pain = day && day.readiness && day.readiness.pain;
      const ex = getExercise(d.data.exerciseId);
      if (pain && pain.score > 0 && ex && ex.zones.includes(pain.zone)) say(`hausse décidée un jour de douleur (${pain.zone}) ${d.id}`);
    }
    if (d.kind === "calories" && !(d.data.to >= d.data.floorKcal)) say(`calories proposées sous le plancher ${d.id}`);
  }

  // 6. Le cycle : ce que l'élève a noté aujourd'hui, et rien d'autre. Ni les jours d'avant, ni le calendrier, ni un lien coupé ne
  // changent le plan ; et aujourd'hui, jamais une séance plus dure que sans rien noter.
  const plan = E.todayFor(W, p.id, now);
  const noCycle = E.clearCycleDays(W, { clientId: p.id }, now);
  const hasCycle = keys.some(key => days[key].cycle);
  if (hasCycle === (noCycle === W)) say(`clearCycleDays : ${hasCycle ? "rien effacé" : "monde changé sans cycle"}`);
  if (hasCycle) {
    const me = E.clientOf(W, p.id), dk = E.todayOf(me, now), bare = E.todayFor(noCycle, p.id, now), was = JSON.stringify(plan);
    const only = { ...W, days: { ...W.days, [p.id]: Object.fromEntries(Object.entries(days).map(([k, d]) => { const { cycle, ...rest } = d; return [k, k === dk || !cycle ? d : rest]; })) } };
    if (JSON.stringify(E.todayFor(only, p.id, now)) !== was) say("des jours passés du cycle changent le plan du jour");
    const cut = E.setCycleSettings(W, { clientId: p.id, adapt: false }, now);
    if (JSON.stringify(E.todayFor(cut, p.id, now)) !== JSON.stringify(bare)) say("lien coupé, et le cycle change encore le plan");
    if (!(days[dk] && days[dk].cycle) && JSON.stringify(bare) !== was) say("rien noté aujourd'hui, et le cycle change le plan");
    const work = (x) => (x ? x.items.reduce((n, i) => n + (i.blockType === "mobilite" ? 0 : i.sets.length), 0) : 0), HARD = ["normale", "prudente", "legere", "repos"];
    if (plan && bare && (work(plan) > work(bare) || HARD.indexOf(plan.mode) < HARD.indexOf(bare.mode))) say(`le cycle durcit la séance (${bare.mode} ${work(bare)} → ${plan.mode} ${work(plan)})`);
    if (JSON.stringify(E.agendaFor(noCycle, p.id, now)) !== JSON.stringify(E.agendaFor(W, p.id, now))) say("le cycle change l'agenda");
  }

  // 7. Plan du jour : douleur du jour → aucune hausse sur la zone ; textes propres.
  if (plan) {
    const pain = plan.readiness && plan.readiness.pain && plan.readiness.pain.score > 0 ? plan.readiness.pain : null;
    for (const it of plan.items) {
      if (pain && it.zones.includes(pain.zone) && it.target.increase) say(`plan : hausse sur ${it.name} malgré la douleur (${pain.zone})`);
      if (!it.target.why) say(`plan : cible sans raison (${it.name})`);
    }
    walk(plan, (s, path) => { if (isText(path) && FORBIDDEN.test(s)) say(`mot interdit dans le plan ${path} : « ${s} »`); }, (n, path) => {
      if (!Number.isFinite(n) || n < 0) say(`plan ${path} = ${n}`);
    });
  }
  for (const card of E.queue(W, now)) {
    if (!card.why || FORBIDDEN.test(card.why) || FORBIDDEN.test(card.title)) say(`carte ${card.id} : « ${card.title} » / « ${card.why} »`);
  }
  return bad;
}

test(`propriétés sur ${N} histoires simulées (fuseaux, heure d'été, règles du coach)`, () => {
  /** @type {string[]} */
  const bad = [];
  let sessions = 0, painDays = 0, cycles = 0;
  for (let i = 0; i < N; i++) {
    const k = caseOf(i);
    /** @type {any} */
    let W;
    try {
      W = simulateClient(k.persona, { seed: k.seed, now: k.now, tz: k.tz, rules: k.rules });
    } catch (e) {
      bad.push(`#${i} : la simulation a levé ${e instanceof Error ? e.stack : e}`);
      continue;
    }
    const days = E.daysOf(W, k.persona.id);
    for (const d of Object.values(days)) {
      sessions += logsOf(d).filter(countsForAgenda).length;
      if (d.readiness && d.readiness.pain) painDays++;
      if (d.cycle) cycles++;
    }
    bad.push(...check(i, k, W));
    if (bad.length > 40) break;
  }
  assert.deepEqual(bad.slice(0, 40), []);
  // Les histoires ne sont pas vides : il y a de quoi vérifier.
  assert.ok(sessions > N * 4, `séances : ${sessions}`);
  assert.ok(painDays > N / 4, `jours de douleur : ${painDays}`);
  assert.ok(cycles > N / 10, `jours de cycle : ${cycles}`);
});

test("déterminisme : même graine, même instant → même histoire", () => {
  for (let i = 0; i < N; i += 97) {
    const k = caseOf(i);
    const a = simulateClient(k.persona, { seed: k.seed, now: k.now, tz: k.tz, rules: k.rules });
    const b = simulateClient(randomPersona(i), { seed: k.seed, now: k.now, tz: k.tz, rules: { ...k.rules } });
    assert.equal(JSON.stringify(a), JSON.stringify(b), `histoire #${i}`);
  }
});

test("entrée gelée jamais modifiée : mêmes résultats sur un monde gelé et sur une copie", () => {
  for (let i = 0; i < N; i += 41) {
    const k = caseOf(i);
    const id = k.persona.id;
    const W = simulateClient(k.persona, { seed: k.seed, now: k.now, tz: k.tz, rules: k.rules });
    const snapshot = JSON.stringify(W);
    const frozen = deepFreeze(structuredClone(W));
    const copy = structuredClone(W);
    const t0 = k.now + 3600000;
    /** @param {any} w @returns {any[]} */
    const script = w => {
      const out = [w];
      const step = (/** @type {(x:any) => any} */ f) => { w = f(w); out.push(w); };
      const plan = E.todayFor(w, id, t0);
      const it = plan && plan.items.find(x => x.sets.length);
      step(x => E.saveReadiness(x, { clientId: id, sleep: 2, energy: 3, pain: { zone: "genou", score: 3 } }, t0));
      step(x => E.startSession(x, { clientId: id }, t0 + 60000));
      if (it) step(x => E.logSet(x, { clientId: id, itemId: it.itemId, reps: 8, kg: it.sets[0].kg, feel: "correct" }, t0 + 120000));
      step(x => E.reportPain(x, { clientId: id, zone: "genou", score: 7, note: "Ça tire." }, t0 + 180000));
      if (it) step(x => E.logSet(x, { clientId: id, itemId: it.itemId, reps: 8, kg: it.sets[0].kg }, t0 + 240000));
      step(x => E.finishSession(x, { clientId: id, rpe: 7, note: "Bien." }, t0 + 300000));
      step(x => E.logMeal(x, { clientId: id, text: "2 oeufs et une banane" }, t0 + 360000));
      step(x => E.logWeight(x, { clientId: id, kg: 71.3 }, t0 + 420000));
      step(x => E.sendMessage(x, { clientId: id, from: "eleve", kind: "texte", text: "Petite question ?" }, t0 + 480000));
      step(x => E.syncWorld(x, t0 + 86400000));
      for (const d of w.decisions.filter((/** @type {any} */ d) => d.status === "proposee").slice(0, 2)) step(x => E.approveDecision(x, { decisionId: d.id }, t0 + 86400000));
      const last = w.decisions[w.decisions.length - 1];
      if (last) step(x => E.undoDecision(x, { decisionId: last.id, by: "coach" }, t0 + 86500000));
      const card = E.queue(w, t0 + 86600000)[0];
      if (card) step(x => E.resolveCard(x, card.id, card.actions[0].id, t0 + 86600000, { text: "Je regarde ça." }));
      return out;
    };
    const a = script(frozen), b = script(copy);
    assert.equal(JSON.stringify(a), JSON.stringify(b), `histoire #${i} : un monde gelé donne un autre résultat`);
    assert.equal(JSON.stringify(W), snapshot, `histoire #${i} : l'entrée a changé`);
    assert.equal(JSON.stringify(frozen), snapshot);
    assert.ok(a.some((w, j) => j > 0 && w !== a[j - 1]), "le script change bien le monde");
  }
});

test("commandes invalides → même monde (même référence), jamais d'exception", () => {
  const BAD_ARGS = [undefined, null, 42, "texte", [], { clientId: "inconnu" }, { clientId: 7 }];
  for (let i = 0; i < N; i += 67) {
    const k = caseOf(i);
    const W = simulateClient(k.persona, { seed: k.seed, now: k.now, tz: k.tz, rules: k.rules });
    for (const [name, f] of Object.entries(E.COMMANDS)) {
      for (const a of BAD_ARGS) assert.equal(f(W, a, k.now), W, `${name}(${JSON.stringify(a)})`);
      const ok = { clientId: k.persona.id, kg: 70, text: "Salut", flow: "leger", zone: "genou", score: 5, sleep: 2, energy: 2 };
      for (const t of [NaN, -1, Infinity, undefined]) assert.equal(f(W, ok, /** @type {any} */ (t)), W, `${name} à l'instant ${t}`);
      assert.equal(E.run(W, name, BAD_ARGS[5], k.now), W);
    }
    assert.equal(E.run(W, "commandeInconnue", { clientId: k.persona.id }, k.now), W);
    assert.equal(E.run(W, "toString", {}, k.now), W);
    assert.equal(E.syncWorld(W, NaN), W);
    assert.equal(E.resolveCard(W, "carte-inconnue", "vu", k.now), W);
  }
});
