// @ts-check
// EL1-01 : dans une séance, il y a TOUJOURS un gros bouton en bas, un seul, et le toucher mène à la fin. Vu en vrai : le deuxième
// exercice passé (« Passer à la suite »), le troisième fini : plus aucun bouton, sauf « Ajouter une série ».
// Le vrai écran, joué dans tous les ordres : passer le premier, le dernier, tous, revenir par « Plan de la séance », supprimer une série.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { html } from "../../src/lib/html.js";
import { store } from "../../src/lib/store.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { Screen } from "../../src/ui/screen.js";
import * as E from "../../src/engine/index.js";
import { StudentShell } from "../../src/views/student/shell.js";
import * as P from "../../src/views/student/session-plan.js";
import { rendu } from "../rendu.js";
import { closeReal, openReal, state, studentWorld } from "../lib/vrais-mondes.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const g = /** @type {any} */ (globalThis);
before(async () => { await openReal(); g.requestAnimationFrame = () => 0; state("ok"); });
after(() => { closeReal(); delete g.requestAnimationFrame; delete g.localStorage; });

const line = (/** @type {string} */ id, /** @type {string} */ exerciseId, /** @type {string} */ name, more = {}) => ({ id, exerciseId, name, sets: 1, reps: 10, restSec: 60, ...more });
const MOB = { id: "bm", type: "mobilite", minutes: 5, items: [line("m1", "chat_vache", "Chat-vache", { reps: 8, restSec: undefined }), line("m2", "bird_dog", "Bird dog", { reps: 8, restSec: undefined })] };
const A = { id: "ba", type: "series", items: [line("i1", "squat_goblet", "Squat goblet")] };
const B = { id: "bb", type: "series", items: [line("i2", "rowing_poulie", "Tirage horizontal")] };
const C = { id: "bc", type: "series", items: [line("i3", "gainage_planche", "Gainage", { reps: undefined, sec: 20 })] };
const SS = { id: "bs", type: "superset", restSec: 60, items: [line("s1", "developpe_couche", "Développé couché", { sets: 2 }), line("s2", "rowing_poulie", "Tirage horizontal", { sets: 2 })] };
const TXT = { id: "bt", type: "texte", text: "Bois un peu d'eau.", items: [] };
const EMOM = { id: "be", type: "emom", minutes: 2, items: [line("e1", "squat_goblet", "Squat goblet")] };
const AMRAP = { id: "bx", type: "amrap", minutes: 6, items: [line("x1", "pompes", "Pompes")] };
const IV = { id: "bv", type: "intervalles", restSec: 30, items: [line("v1", "rameur", "Rameur", { sets: 2, reps: undefined, sec: 30, restSec: undefined })] };

/** Nadia, sa séance commencée (rien de noté), avec ces blocs. @param {any[]} blocks @returns {World} */
function running(blocks) {
  g.localStorage = { m: /** @type {Record<string, string>} */ ({}), getItem(/** @type {string} */ k) { return this.m[k] ?? null; }, setItem(/** @type {string} */ k, /** @type {string} */ v) { this.m[k] = String(v); }, removeItem(/** @type {string} */ k) { delete this.m[k]; } };
  const now = Date.now(), src = studentWorld("julie"), c = src.clients[0], p = /** @type {any} */ (E.programFor(src, "julie"));
  /** @type {any} */
  let w = { ...src, days: { julie: {} }, messages: [], checkins: [], decisions: [], clients: [{ ...c, firstName: "Nadia", level: "essentiel", health: { answers: {}, date: E.todayOf(c, now), flagged: false, zones: [] }, equipment: undefined }],
    programs: [{ ...p, schedule: { mode: "souple", perWeek: 3 }, sessions: [{ id: "sA", name: "Séance A", minutes: 30, blocks }] }] };
  w = E.startSession(w, { clientId: "julie", sessionId: "sA" }, now);
  assert.ok(E.todayFor(w, "julie", now)?.inProgress, "la séance est en cours");
  return w;
}
const open = () => rendu(() => html`<${Screen}><${MemoryNav} start="/suivi/seance/aujourdhui"><${StudentShell} base="/suivi" mode="suivi" /><//><//>`, { layout: true });
const clean = (/** @type {string} */ s) => s.replace(/[\s\u00a0\u202f]+/g, " ").trim();
const big = (/** @type {ReturnType<typeof open>} */ v) => v.nodes(n => n.type === "button" && /\bprimary\b/.test(String(n.props.class || "")));
const EV = { preventDefault() {}, stopPropagation() {}, currentTarget: {}, detail: 0 };

/** Où l'on en est, pour l'essai : l'écran sans le chrono. @param {ReturnType<typeof open>} v */
const seen = v => v.text().replace(/\d+:\d\d/g, "0:00");
/** Le seul gros bouton de l'écran ; échoue s'il manque, s'il y en a deux, ou s'il est éteint sans raison. @param {ReturnType<typeof open>} v @param {string} how */
function only(v, how) {
  const b = big(v), at = `${how} : « ${v.text().slice(0, 420)} »`;
  assert.equal(b.length, 1, `${b.length} gros bouton(s) après ${at}`);
  const label = clean(b[0].text);
  assert.ok(!b[0].props.disabled || label === "Fait pour cette minute", `gros bouton éteint « ${label} » après ${at}`);
  return { label, go: () => v.act(() => b[0].props.onClick(EV)) };
}

/** Les gestes de la séance, tels qu'on les touche. @type {Record<string, (v: ReturnType<typeof open>) => Promise<boolean>>} */
const DO = {
  "le gros bouton": async v => { const b = only(v, "le gros bouton"); if (/^Terminer/.test(b.label)) return false; await b.go(); return true; },
  "« Passer »": async v => {
    await v.tap("Autres actions");
    const b = v.nodes(n => n.type === "button" && /^\s*Passer /.test(clean(n.text)));
    if (!b.length) { await v.tap("Fermer"); return false; }
    await v.act(() => b[0].props.onClick(EV));
    return true;
  },
  "supprimer une série": async v => {
    const b = v.nodes(n => n.type === "button" && /^Série \d.*Modifier$/.test(clean(String(n.props["aria-label"] || ""))));
    if (!b.length) return false;
    await v.act(() => b[0].props.onClick(EV));
    await v.tap("Supprimer");
    return true;
  },
};
for (const i of [0, 1, 2]) DO[`le plan, ligne ${i + 1}`] = async v => {
  const rows = v.nodes(n => n.type === "button" && /\bsa-plan-row\b/.test(String(n.props.class || "")));
  if (!rows[i]) return false;
  await v.act(() => rows[i].props.onClick(EV));
  return true;
};

test("trois exercices, dans tous les ordres : toujours un gros bouton, un seul, et il mène à la fin", async () => {
  const w = running([A, B, C]);
  /** Un écran déjà vu, atteint autrement, ne se rejoue pas. */
  const known = new Set(), labels = new Set(), todo = [/** @type {string[]} */ ([])];
  let n = 0;
  while (todo.length) {
    const path = /** @type {string[]} */ (todo.shift());
    await store.init(w);
    const v = open();
    let ok = true;
    for (const g1 of path) ok = ok && await DO[g1](v);
    if (!ok) continue;
    const how = path.join(" → ") || "« Commencer »", b = only(v, how), key = `${b.label}|${seen(v)}`;
    if (known.has(key)) continue;
    known.add(key);
    labels.add(b.label);
    if (path.length < 5) for (const g1 of Object.keys(DO)) todo.push([...path, g1]);
    // En touchant toujours le gros bouton, on finit la séance.
    let last = b, i = 0;
    for (; i < 14 && !/^Terminer la séance$/.test(last.label); i++) { await last.go(); last = only(v, `${how}, puis le gros bouton ${i + 1} fois`); }
    assert.match(last.label, /^Terminer la séance$/, `${how} : le gros bouton ne mène pas à la fin`);
    n++;
  }
  assert.ok(n >= 20, `${n} écrans seulement`)
  assert.ok(labels.has("Le faire"), `« Le faire » jamais proposé : ${[...labels].join(" | ")}`);
});

/** Joue une suite de gestes sur une séance neuve. @param {any[]} blocks @param {string[]} path */
async function played(blocks, path) {
  await store.init(running(blocks));
  const v = open();
  for (const k of path) assert.ok(await DO[k](v), `« ${k} » impossible : ${v.text().slice(0, 300)}`);
  return v;
}
const GO = "le gros bouton", SKIP = "« Passer »", PLAN = (/** @type {number} */ i) => `le plan, ligne ${i}`;

test("le chemin vu en vrai : exercice 1 fait, 2 passé, 3 fini → « Il te reste : Tirage horizontal », « Le faire », « Terminer la séance »", async () => {
  const v = await played([A, B, C], [GO, GO, SKIP, GO]);
  assert.match(v.text(), /Il te reste : Tirage horizontal Le faire Terminer la séance$/);
  assert.equal(only(v, "l'exercice 3").label, "Le faire");
  assert.equal(v.nodes(n => n.type === "button" && clean(n.text) === "Terminer la séance").length, 1, "on peut aussi finir là");
  await only(v, "l'exercice 3").go();
  assert.match(v.text(), /Tirage horizontal .*Série 1 sur 1/, "« Le faire » ouvre l'exercice passé");
  await DO[GO](v);
  assert.equal(only(v, "tout fait").label, "Terminer la séance");
  assert.doesNotMatch(v.text(), /Il te reste/);
});

test("« Terminer la séance » sous « Il te reste : … » : ce qui reste vient d'être dit, on ne le redemande pas", async () => {
  const v = await played([A, B, C], [GO, GO, SKIP, GO]);
  await v.tap("Terminer la séance");
  assert.doesNotMatch(v.text(), /Terminer la séance \?/);
  assert.match(v.text(), /Fin de séance/);
});

test("échauffement, superset, consigne et blocs au chrono : un gros bouton à chaque instant, jamais l'échauffement réclamé à la fin", async () => {
  const at = Date.now, wait = (/** @type {number} */ s) => { const t = Date.now() + s * 1000; Date.now = () => t; };
  try {
    // L'échauffement laissé de côté par le plan : il ne se réclame pas une fois les exercices faits.
    const v = await played([MOB, A, B, C], [PLAN(2), GO, GO, GO, GO, GO]);
    assert.equal(only(v, "les trois exercices faits").label, "Terminer la séance", v.text().slice(0, 300));
    for (const [blocks, name] of /** @type {[any[], string][]} */ ([[[MOB, SS, A], "superset"], [[A, TXT], "consigne"], [[TXT, A], "consigne d'abord"], [[A, EMOM], "chaque minute"], [[EMOM, A], "chaque minute d'abord"], [[A, AMRAP], "max de tours"], [[AMRAP, B], "max de tours d'abord"]])) {
      Date.now = at;
      let r = await played(blocks, []), b = only(r, name), i = 0;
      for (; i < 40 && b.label !== "Terminer la séance"; i++) {
        // Un bloc au chrono avance avec l'heure : l'écran rouvert plus tard (le chrono d'un rendu sans effets ne tourne pas).
        if (b.label === "Fait pour cette minute" || b.label === "+1 tour") { if (b.label === "+1 tour") await b.go(); wait(b.label === "+1 tour" ? 400 : 61); r = open(); }
        else await b.go();
        b = only(r, `${name}, geste ${i + 1}`);
      }
      assert.equal(b.label, "Terminer la séance", `${name} : la séance ne finit pas`);
    }
  } finally { Date.now = at; }
});

test("intervalles : le chrono mène, et il y a quand même un gros bouton (effort, pause, récupération, arrêt)", async () => {
  let v = await played([IV, A], []);
  assert.equal(only(v, "avant").label, "Go");
  await DO[GO](v);
  assert.equal(only(v, "effort minuté").label, "Pause");
  await DO[GO](v);
  assert.equal(only(v, "en pause").label, "Reprendre");
  await v.tap("Arrêter");
  assert.equal(only(v, "arrêtés").label, "Suivant : Squat goblet");
  // La récupération, telle que le chrono la laisse dans cet appareil.
  const w = running([IV, A]), log = /** @type {any} */ (E.todayFor(w, "julie", Date.now())).log;
  g.localStorage.setItem("elan1.sa-run", JSON.stringify({ [log.id]: { closed: [], blocks: { bv: { iv: { phase: "recup", round: 1, t: Date.now() } } }, at: Date.now() } }));
  await store.init(w);
  v = open();
  assert.match(v.text(), /Récupération/);
  assert.equal(only(v, "récupération").label, "Effort 2 : go");
});

test("« Ajouter une série » touché par erreur : on en revient", async () => {
  const v = await played([A, B], [GO]);
  assert.equal(only(v, "exercice 1 fait").label, "Suivant : Tirage horizontal");
  await v.tap("Ajouter une série");
  assert.match(only(v, "une série en plus").label, /^(?:Série faite|Valider)/);
  await v.tap("Pas de série en plus");
  assert.equal(only(v, "finalement non").label, "Suivant : Tirage horizontal");
});

test("plus aucun exercice dans la séance (tous retirés) : « Terminer la séance », en bas, à sa place", async () => {
  const w = running([A]), k = Object.keys(w.days.julie)[0], day = /** @type {any} */ (w.days.julie[k]);
  const s = day.sessions[0];
  await store.init(/** @type {any} */ ({ ...w, days: { julie: { [k]: { ...day, sessions: [{ ...s, subs: [{ itemId: "i1", from: "squat_goblet", to: null, why: "Retiré." }] }] } } } }));
  const v = open();
  assert.match(v.text(), /Plus rien à faire dans cette séance/);
  assert.equal(only(v, "séance vidée").label, "Terminer la séance");
});

test("la suite, toutes les combinaisons : on ne dit « fini » que si plus rien ne reste ailleurs", () => {
  const step = (/** @type {string} */ kind, /** @type {number} */ i, /** @type {number} */ done) => /** @type {any} */ ({ key: `k${i}`, kind, block: { id: `b${i}`, type: kind === "groupe" ? "superset" : kind }, items: kind === "texte" ? [] : [{ itemId: `i${i}`, sets: [{ set: 1 }, { set: 2 }], done }] });
  const KINDS = ["mobilite", "series", "groupe", "texte", "amrap"];
  let n = 0;
  for (let k = 0; k < KINDS.length ** 3; k++) for (let d = 0; d < 27; d++) for (let c = 0; c < 8; c++) {
    const steps = [0, 1, 2].map(i => step(KINDS[Math.floor(k / KINDS.length ** i) % KINDS.length], i, Math.floor(d / 3 ** i) % 3));
    const closed = new Set([0, 1, 2].filter(i => c & (1 << i)).map(i => `k${i}`));
    for (let cur = 0; cur < 3; cur++) {
      const open3 = [0, 1, 2].filter(i => i !== cur && P.isStepOpen(steps, i, closed)), x = P.nextStep(steps, cur, closed);
      assert.equal(x.left, open3.length);
      assert.equal(x.index === -1, !open3.length);
      if (x.index >= 0) { assert.ok(open3.includes(x.index)); assert.equal(x.back, x.index < cur); assert.ok(!x.back || !open3.some(i => i > cur), "ce qui vient passe avant ce qui reste"); }
      n++;
    }
    assert.equal(P.firstOpenStep(steps, closed), [0, 1, 2].find(i => P.isStepOpen(steps, i, closed)) ?? -1);
  }
  assert.ok(n > 80000);
});
