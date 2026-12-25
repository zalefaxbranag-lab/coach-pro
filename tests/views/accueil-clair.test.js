// @ts-check
// L'accueil de l'élève dit tout de suite l'essentiel, et une chose à la fois :
// - la première séance dit où elle se fait et avec quoi (EL1-13) ;
// - après un « oui » à la poitrine, le 15 est dit là où la séance douce se propose (EL1-20) ;
// - au retour, il ne se contredit pas (« Pas de rattrapage » et « la séance C passe à aujourd'hui »), et pose une question à la fois (RC1-31) ;
// - « Haut B · 24 · notée par Samuel » : 24 séries (RC1-32).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { html } from "../../src/lib/html.js";
import { store } from "../../src/lib/store.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { addDays, tsAt, weekday } from "../../src/lib/dates.js";
import { Screen } from "../../src/ui/screen.js";
import * as E from "../../src/engine/index.js";
import { HEALTH_IDS, splitForm } from "../../src/domain/health.js";
import { StudentShell } from "../../src/views/student/shell.js";
import { rendu } from "../rendu.js";
import { DEMO, closeReal, openReal } from "../lib/vrais-mondes.js";
import { big, clean } from "../lib/seance-ouverte.js";

const TZ = "Europe/Paris", g = /** @type {any} */ (globalThis);
before(async () => { await openReal(); g.requestAnimationFrame = () => 0; g.localStorage = { getItem: () => null, setItem() {}, removeItem() {} }; });
after(() => { closeReal(); delete g.requestAnimationFrame; delete g.localStorage; });

const now = Date.now(), today = E.todayOf(/** @type {any} */ ({ timezone: TZ }), now);
/** Le numéro du jour de la semaine, `n` jours après aujourd'hui. @param {number} n */
const wd = n => weekday(addDays(today, n));
/** Nadia, débutante, arrivée il y a `ago` jours, séances ces jours-là. @param {{ days: number[], ago?: number, health?: Record<string, any>, equipment?: string[], level?: string }} p */
function nadia({ days, ago = 0, health, equipment, level = "essentiel" }) {
  const t = ago ? tsAt(addDays(today, -ago), 9, 0, TZ) : now - 60000;
  let w = /** @type {any} */ ({ v: 1, ns: "suivi", createdAt: t, coach: DEMO.coach, clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: "nadia" } });
  w = E.addClient(w, { firstName: "Nadia", level, timezone: TZ, id: "nadia", templateId: "tpl-fullbody-debutant" }, t);
  w = E.acceptInvite(w, { code: w.clients[0].invite.code }, t);
  if (equipment) w = E.updateClient(w, { clientId: "nadia", patch: { equipment } }, t);
  const p = /** @type {any} */ (E.programFor(w, "nadia"));
  w = E.updateProgram(w, { program: { ...p, schedule: { mode: "fixe", days } } }, t);
  return health ? E.answerHealth(w, { clientId: "nadia", ...splitForm({ ...Object.fromEntries(HEALTH_IDS.map(id => [id, false])), ...health }) }, t) : w;
}
/** @param {any} w @param {string} [to] */
async function at(w, to = "") {
  await store.init(w);
  return rendu(() => html`<${Screen}><${MemoryNav} start=${`/suivi${to}`}><${StudentShell} base="/suivi" mode="suivi" /><//><//>`, { layout: true });
}

for (const [when, days] of /** @type {[string, number[]][]} */ ([["prévue aujourd'hui", [wd(0), wd(2), wd(4)]], ["prévue demain, possible maintenant", [wd(1), wd(3), wd(5)]]])) {
  test(`première séance ${when} : le lieu et le matériel en une ligne, sans répéter la durée`, async () => {
    const v = await at(nadia({ days })), text = clean(v.text());
    assert.match(text, /En salle : (?:[a-zéèàûî' -]+, )*poulie(?:, [a-zéèàûî' -]+)*/, text.slice(0, 700));
    assert.match(text, /En salle : [^.]*haltères/);
    assert.ok(!/bouteilles|serviette/.test(text), "les remplacements restent dans l'aperçu");
    assert.equal((text.match(/20 min/g) || []).length, 1, `la durée, une seule fois : ${text.slice(0, 700)}`);
    assert.deepEqual(big(v).map(b => clean(b.text)).concat(v.nodes(n => n.type === "button" && /\binverse\b/.test(String(n.props.class || ""))).map(b => clean(b.text))), ["Commencer"]);
  });
}
test("première séance chez soi : « Chez toi ou en salle », jamais « En salle »", async () => {
  const days = [wd(0), wd(2), wd(4)];
  const home = clean((await at(nadia({ days, equipment: [] }))).text());
  assert.match(home, /Chez toi ou en salle/, home.slice(0, 700));
  assert.ok(!/(?<!ou )[Ee]n salle/.test(home));
});

for (const [q, said] of [["douleur_poitrine", /Si tu as mal à la poitrine maintenant, appelle le 15\./], ["malaise", /Si tu te sens mal maintenant, appelle le 15\./]]) {
  test(`« oui » à ${q} : le 15 est dit dans la carte où la séance douce se propose, et avant de la commencer`, async () => {
    for (const days of [[wd(0), wd(2), wd(4)], [wd(1), wd(3), wd(5)]]) {
      const w = nadia({ days, health: { [String(q)]: true } }), v = await at(w), text = clean(v.text());
      assert.match(text, /** @type {RegExp} */ (said), text.slice(0, 700));
      assert.ok(text.search(/** @type {RegExp} */ (said)) < text.indexOf("Commencer"), "avant « Commencer », pas dessous");
      assert.match(clean((await at(w, "/seance/aujourdhui")).text()), /** @type {RegExp} */ (said), "l'aperçu aussi");
    }
  });
}
test("sans « oui » au cœur ni au malaise : pas de 15 sur l'accueil", async () => {
  assert.ok(!/appelle le 15/.test((await at(nadia({ days: [wd(0), wd(2), wd(4)], health: {} }))).text()));
});

/** Séance A faite il y a six jours, puis rien : la suivante, prévue il y a trois jours, passe à aujourd'hui. */
function back() {
  const days = [wd(-6), wd(-3), wd(0)].filter((x, i, a) => a.indexOf(x) === i);
  let w = nadia({ days, ago: 6 });
  const t = tsAt(addDays(today, -6), 18, 0, TZ);
  w = E.startSession(w, { clientId: "nadia" }, t);
  const it = /** @type {any} */ (E.todayFor(w, "nadia", t)).items.find((/** @type {any} */ x) => x.blockType !== "mobilite");
  w = E.logSet(w, { clientId: "nadia", itemId: it.itemId, reps: 10, kg: 5 }, t + 600000);
  return E.finishSession(w, { clientId: "nadia", rpe: 6 }, t + 1800000);
}
test("au retour : le mot d'accueil dit quelle séance on reprend, une seule fois, sans « Pas de rattrapage »", async () => {
  const w = back(), plan = E.todayFor(w, "nadia", now);
  assert.match(String(plan && plan.why), / : la séance . passe à aujourd'hui\.$/, "le cas du constat");
  const text = clean((await at(w)).text());
  assert.match(text, /Bon retour, Nadia\. On reprend avec la séance [A-C]\./, text.slice(0, 700));
  assert.ok(!/rattrapage|passe à aujourd'hui|Pas faite/.test(text), text.slice(0, 700));
  assert.ok(!/[Ee]n salle/.test(text), "le lieu ne se dit que pour la première séance");
});

test("deux douleurs hier : une question, puis l'autre ; une douleur qui augmente garde son conseil", async () => {
  let w = nadia({ days: [wd(1), wd(3), wd(5)], ago: 2 });
  const t = tsAt(addDays(today, -1), 18, 0, TZ);
  w = E.reportPain(w, { clientId: "nadia", zone: "bas_dos", score: 6 }, t);
  w = E.reportPain(w, { clientId: "nadia", zone: "genou", score: 5 }, t + 1000);
  const v = await at(w), asked = () => [...new Set(clean(v.text()).match(/Ton (?:bas du dos|genou) aujourd'hui \?/g) || [])];
  assert.deepEqual(asked(), ["Ton bas du dos aujourd'hui ?"], clean(v.text()).slice(0, 800));
  await v.tap("Pire");
  await v.tap("7 sur 10");
  assert.deepEqual(asked(), ["Ton genou aujourd'hui ?"], "la zone suivante, à la même place");
  assert.match(clean(v.text()), /Ton bas du dos : pire qu'hier/, "la sécurité ne se range pas");
  await v.tap("Pareil");
  assert.deepEqual(asked(), []);
  assert.match(clean(v.text()), /Ton genou : pareil qu'hier \(5\/10\)/);
});

test("séance notée par le coach, sans durée : « 24 séries », pas « 24 »", async () => {
  let w = nadia({ days: [wd(0), wd(2), wd(4)], ago: 1 });
  const p = /** @type {any} */ (E.programFor(w, "nadia")), s = p.sessions[0];
  const sets = s.blocks.flatMap((/** @type {any} */ b) => b.type === "mobilite" ? [] : b.items.flatMap((/** @type {any} */ it) => [1, 2].map(n => ({ itemId: it.id, exerciseId: it.exerciseId, name: it.name, set: n, reps: 10, kg: 10, at: now - 1000 * n }))));
  w = { ...w, days: { nadia: { [today]: { sessions: [{ id: "l1", sessionId: s.id, programId: p.id, name: s.name, startedAt: now - 3600000, finishedAt: now - 1800000, status: "faite", by: "coach", sets }] } } } };
  const text = clean((await at(w)).text());
  assert.match(text, new RegExp(`${s.name} · ${sets.length} séries · notée par ${DEMO.coach.firstName}`), text.slice(0, 600));
});
