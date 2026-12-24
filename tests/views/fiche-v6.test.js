// @ts-check
// Fiche du coach, dernières corrections avant publication : la tuile « Forme du jour » (RC-04), « Séance faite avec moi » qui ne
// perd plus un réglage (RC-05), un élève dont l'app est sur un autre téléphone (RC-06), chaque série au nom de l'exercice fait
// (RE-15), « Poids visé ». Les vrais composants, rendus sans navigateur (tests/rendu.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";
import { html } from "../../src/lib/html.js";
import { store } from "../../src/lib/store.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { Screen } from "../../src/ui/screen.js";
import { TodaySection, LiveSession, LogSessionSheet } from "../../src/views/coach/client-today.js";
import { SessionSheet, linesOf, planOn } from "../../src/views/coach/client-sessions.js";
import { HealthSection } from "../../src/views/coach/client-health.js";
import { NutritionSection } from "../../src/views/coach/client-admin.js";
import { TrendsSection } from "../../src/views/coach/client-trends.js";
import { EditSheet, fichePatch, ficheForm, ficheErrors, startKg } from "../../src/views/coach/client-edit.js";
import { clientRuleTexts } from "../../src/views/coach/client-rules.js";
import { AssignView } from "../../src/views/coach/assign.js";
import { comebackNote } from "../../src/views/coach/client-program.js";
import { ClientsView } from "../../src/views/coach/clients.js";
import { startFollow } from "../../src/views/coach/invite-data.js";
import { draftOf, setsDone } from "../../src/views/coach/sets-rows.js";
import { clientDossier } from "../../src/views/coach/settings-backup.js";
import { keptWords, rowsOf, sessionShown, withEdit } from "../../src/views/coach/log-edits.js";
import { rendu } from "../rendu.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Client} Client */
const DAY = "2026-12-21", TZ = "Europe/Paris";
/** @param {number} h @param {number} [m] @param {string} [k] */
const T = (h, m = 0, k = DAY) => tsAt(k, h, m, TZ);
const NOW = T(9, 30), START = E.syncWorld(simulate({ seed: 20261220, now: NOW }), NOW);
/** @param {World} w @param {string} id */
const C = (w, id) => /** @type {Client} */ (E.clientOf(w, id));
/** Une vue de la fiche. @param {any} View @param {World} w @param {string} id @param {any} [props] */
const fiche = (View, w, id, props = {}) => rendu(() => html`<${MemoryNav} start="/coach"><${View} w=${w} client=${C(w, id)} clientId=${id} now=${NOW} base="/coach" ...${props} /><//>`).text();

/* ================= RC-04 : forme donnée à moitié ================= */

test("« j'ai mal dormi », dicté : la fiche le dit, et ne dit plus « rien noté » de la forme", () => {
  const w = E.saveReadiness(START, { clientId: "julie", sleep: 1 }, T(8, 30)), t = fiche(TodaySection, w, "julie");
  assert.match(t, /Forme du jour Mauvaise nuit, pas dit : énergie et douleur/);
  assert.doesNotMatch(t, /Aucune douleur/);
  // Le dossier exporté aussi : une nuit dite en un mot n'y manquait pas moins.
  assert.match(clientDossier(w, "julie", NOW), /21\/12\/2026 : nuit mauvaise$/m);
  const none = fiche(TodaySection, START, "julie");
  // Rien de noté : rien à l'écran, sauf la séance du jour. Jamais une liste de ce qui manque.
  assert.match(none, /Prévu aujourd'hui : Séance B/);
  assert.doesNotMatch(none, /Forme du jour|Poids|Repas|Habitudes|Pas encore noté/);
});

/* ================= RC-05 : « Séance faite avec moi » ================= */

/** La feuille ouverte pour cet élève, et de quoi la régler. @param {World} w @param {string} id @param {any} [props] */
function sheet(w, id, props = {}) {
  let closed = 0;
  const v = rendu(() => html`<${Screen}><${LogSessionSheet} w=${w} clientId=${id} now=${NOW} onClose=${() => { closed++; }} ...${props} /><//>`);
  /** @param {string} label @param {string} value */
  const type = async (label, value) => {
    const f = v.nodes(n => n.type === "input" && n.props["aria-label"] === label);
    assert.equal(f.length, 1, label);
    await v.act(() => f[0].props.onInput({ currentTarget: { value } }));
    await v.act(() => v.nodes(n => n.type === "input" && n.props["aria-label"] === label)[0].props.onBlur());
  };
  /** Ce que dit la ligne d'un exercice : « 3 × 12 · 24 kg », « Pas fait ». @param {string} name */
  const line = name => { const li = v.nodes(n => n.type === "li" && n.text.includes(`${name}`)); assert.equal(li.length, 1, name); return li[0].text.replace(/[\s\u00a0]+/g, " ").split(name)[2].trim().split(/ Ajuster| Fermer/)[0]; };
  const check = (/** @type {string} */ name) => v.act(() => { const b = v.nodes(n => n.props.role === "checkbox" && n.props["aria-label"] === `${name} : fait`); assert.equal(b.length, 1, name); b[0].props.onClick({}); });
  return { v, type, line, check, closed: () => closed };
}

test("changer de jour garde les réglages, et les rend au retour ; ce que le coach n'a pas touché suit le jour choisi", async () => {
  const s = sheet(START, "mehdi"), RDL = "Soulevé de terre roumain haltères";
  assert.equal(s.line(RDL), "3 × 12 · 14 kg");
  await s.v.tap(`Ajuster ${RDL}`);
  await s.type(`${RDL} : charge en kilos`, "24");
  const other = s.v.nodes(n => n.props.role === "checkbox").map(n => String(n.props["aria-label"]).replace(/ : fait$/, "")).find(n => n !== RDL);
  assert.ok(other);
  await s.check(other);
  const both = () => [s.line(RDL), s.line(other)];
  assert.deepEqual(both(), ["3 × 12 · 24 kg", "Pas fait"]);
  await s.v.tap("Hier");
  assert.match(s.v.text(), /Mehdi, hier/);
  assert.deepEqual(both(), ["3 × 12 · 24 kg", "Pas fait"], "hier : la même séance, les mêmes réglages");
  await s.v.tap("Aujourd'hui");
  assert.deepEqual(both(), ["3 × 12 · 24 kg", "Pas fait"]);
  // Une autre séance, puis retour : rien de perdu.
  const names = E.programFor(START, "mehdi")?.sessions.map(x => x.name) || [], now0 = s.v.nodes(n => n.type === "button" && n.props["aria-pressed"] === "true" && names.includes(n.text.trim()))[0].text.trim();
  const away = names.find(n => n !== now0);
  assert.ok(away);
  await s.v.tap(away);
  assert.doesNotMatch(s.v.text(), /24 kg/);
  await s.v.tap(now0);
  assert.deepEqual(both(), ["3 × 12 · 24 kg", "Pas fait"]);
});

test("fermer d'un geste de travers avec des réglages pas notés : l'app demande ; sans réglage, ou par « Annuler », elle ferme", async () => {
  const s = sheet(START, "gerard");
  await s.v.tap("Fermer");
  assert.equal(s.closed(), 1, "rien de réglé : fermé tout de suite");
  const row = String(s.v.nodes(n => n.props.role === "checkbox")[0].props["aria-label"]).replace(/ : fait$/, "");
  await s.check(row);
  await s.v.act(() => { s.v.nodes(n => n.type === "button" && n.props["aria-label"] === "Fermer")[0].props.onClick({}); });
  assert.match(s.v.text(), /Fermer sans noter la séance \? .*Ce que tu viens de régler sera perdu\./);
  await s.v.tap("Continuer");
  assert.deepEqual([s.closed(), s.line(row)], [1, "Pas fait"], "« Continuer » : la feuille reste, réglages compris");
  // Remise comme prévu : plus rien à perdre.
  await s.check(row);
  await s.v.act(() => { s.v.nodes(n => n.type === "button" && n.props["aria-label"] === "Fermer")[0].props.onClick({}); });
  assert.equal(s.closed(), 2);
  await s.check(row);
  await s.v.tap("Annuler");
  assert.equal(s.closed(), 3);
});

test("séance déjà notée, corrigée puis fermée d'un geste de travers : l'app demande aussi", async () => {
  const w = E.logSessionForClient(START, { clientId: "gerard", rpe: 6 }, NOW), log = E.daysOf(w, "gerard")[DAY].sessions[0];
  let closed = 0;
  const v = rendu(() => html`<${Screen}><${SessionSheet} w=${w} clientId="gerard" date=${DAY} logId=${log.id} now=${NOW} onClose=${() => { closed++; }} /><//>`);
  const x = () => v.act(() => { v.nodes(n => n.type === "button" && n.props["aria-label"] === "Fermer")[0].props.onClick({}); });
  await v.tap("Effort ressenti sur 10 : plus");
  await x();
  assert.match(v.text(), /Fermer sans enregistrer \? .*Tes corrections seront perdues\./);
  await v.tap("Continuer");
  assert.equal(closed, 0);
  await v.tap("Effort ressenti sur 10 : moins");
  await x();
  assert.equal(closed, 1, "revenue à ce qui est noté : fermée tout de suite");
});

test("séance réglée, et un jour où une autre était prévue : la séance reste, et la feuille le dit", () => {
  /** @param {string} itemId @param {string} exerciseId @param {string} name */
  const it = (itemId, exerciseId, name) => ({ itemId, exerciseId, name });
  const items = [it("a", "squat-goblet", "Squat goblet"), it("b", "hip-thrust", "Hip thrust")];
  /** @param {number} kg @param {boolean} [on] */
  const row = (kg, on = true) => ({ on, sets: [draftOf({ reps: 8, kg })] });
  const planned = { a: row(12), b: row(40) }, w = { sid: "C", day: "lun" };
  let edits = withEdit({}, "C", items[0], planned.a, row(16));
  assert.deepEqual(rowsOf(items, planned, edits, "C"), { a: row(16), b: row(40) });
  assert.deepEqual(rowsOf(items, { a: row(10), b: row(35) }, edits, "C"), { a: row(16), b: row(35) }, "l'autre ligne suit le jour choisi");
  assert.deepEqual(rowsOf(items, planned, edits, "B"), planned);
  assert.deepEqual(withEdit(edits, "C", items[0], planned.a, row(12)), {}, "remise comme prévu : plus un réglage");
  assert.deepEqual([sessionShown(["A", "B", "C"], w, "B"), sessionShown(["A", "B"], w, "B"), sessionShown(["A", "B"], null, "A")], ["C", "B", "A"]);
  const say = (/** @type {any} */ p) => keptWords({ day: "mar", sid: "C", name: "Séance C", planned: "", wanted: w, edits, items, ...p });
  assert.equal(say({}), "", "même séance ce jour-là : rien à dire");
  assert.equal(say({ day: "lun", planned: "Séance B" }), "", "le jour où il l'a choisie");
  assert.equal(say({ planned: "Séance B" }), "On garde « Séance C », avec tes réglages. Prévu ce jour-là : « Séance B ».");
  assert.equal(say({ planned: "Séance B", edits: {} }), "On garde « Séance C ». Prévu ce jour-là : « Séance B ».");
  assert.match(say({ sid: "B", name: "Séance B" }), /^Cette séance n'était pas à son programme ce jour-là\. Tes réglages sont gardés/);
  // Le squat goblet est remplacé ce jour-là (douleur) : ses 16 kg ne vont pas à l'autre exercice.
  const other = [it("a", "hip-thrust", "Hip thrust"), items[1]];
  assert.deepEqual(rowsOf(other, planned, edits, "C").a, row(12));
  assert.match(say({ items: other }), /^Pas repris ici : Squat goblet \(un autre exercice est prévu ce jour-là\)\./);
  assert.match(say({ items: other, planned: "Séance B" }), /^On garde « Séance C »\. Prévu ce jour-là : « Séance B »\. Pas repris ici/, "aucun réglage repris : pas « avec tes réglages »");
  edits = withEdit(edits, "C", items[1], planned.b, row(40, false));
  assert.equal(rowsOf(items, planned, edits, "C").b.on, false);
});

/* ================= RE-15 : l'exercice vraiment fait ================= */

test("séance en direct et séance relue : une série notée avant un remplacement garde le nom de son exercice, record compris", () => {
  let w = E.startSession(START, { clientId: "julie" }, T(8, 40));
  const it = E.todayFor(w, "julie", T(8, 41))?.items.find(i => i.zones.includes("epaule") && i.blockType !== "mobilite");
  assert.ok(it);
  w = E.logSet(w, { clientId: "julie", itemId: it.itemId, reps: 10, kg: 40 }, T(8, 50));
  w = E.reportPain(w, { clientId: "julie", zone: "epaule", score: 5, at: it.itemId }, T(8, 52));
  const now = E.todayFor(w, "julie", T(8, 53))?.items.find(i => i.itemId === it.itemId);
  assert.ok(now && now.exerciseId !== it.exerciseId, "l'exercice est remplacé");
  const set = E.daysOf(w, "julie")[DAY].sessions[0].sets.find(s => s.itemId === it.itemId);
  assert.ok(set?.pr, "un record, sur l'exercice d'avant");
  const live = rendu(() => html`<${LiveSession} w=${w} client=${C(w, "julie")} now=${T(8, 53)} />`).nodes(n => n.type === "li")[0].text.replace(/[\s\u00a0]+/g, " ");
  assert.match(live, new RegExp(`${it.name} Série 1 · 10 × 40 kg Record`));
  assert.doesNotMatch(live, new RegExp(now.name));
  // Relue ensuite : deux exercices, deux lignes ; jamais « 2 séries · 0 à 40 kg » sous un seul nom.
  w = E.logSet(w, { clientId: "julie", itemId: it.itemId, ...(now.sets[0].sec ? { sec: now.sets[0].sec } : { reps: 8 }) }, T(8, 58));
  w = E.finishSession(w, { clientId: "julie", rpe: 6 }, T(9, 20));
  const log = E.daysOf(w, "julie")[DAY].sessions[0];
  const rows = rendu(() => html`<${SessionSheet} w=${w} clientId="julie" date=${DAY} logId=${log.id} now=${NOW} onClose=${() => {}} />`).nodes(n => n.type === "li").map(n => n.text.replace(/[\s\u00a0]+/g, " ").trim());
  assert.deepEqual(rows.map(r => r.startsWith(it.name) || r.startsWith(now.name)), [true, true]);
  assert.match(rows[0], /1 × 10 · 40 kg Record$/);
});

test("séance notée par le coach un jour où des exercices sont remplacés : c'est l'exercice montré qui est enregistré, sans faux record", () => {
  const w = E.saveReadiness(START, { clientId: "mehdi", sleep: 2, energy: 2, pains: [{ zone: "genou", score: 6 }, { zone: "epaule", score: 5 }] }, T(8));
  const p = E.programFor(w, "mehdi");
  assert.ok(p);
  let swapped = 0;
  for (const se of p.sessions) {
    const plan = planOn(w, "mehdi", DAY, NOW, se.id);
    assert.ok(plan);
    const items = plan.items.filter(i => i.sets.length).map(i => ({ itemId: i.itemId, name: i.name, exerciseId: i.exerciseId }));
    const rows = Object.fromEntries(plan.items.filter(i => i.sets.length).map(i => [i.itemId, { on: true, sets: i.sets.map(s => draftOf(s)) }]));
    const n = E.logSessionForClient(w, { clientId: "mehdi", sessionId: se.id, rpe: 7, sets: setsDone(items, rows) }, NOW);
    assert.notEqual(n, w, se.name);
    const log = E.daysOf(n, "mehdi")[DAY].sessions[0];
    for (const i of plan.items) if (i.sub) { swapped++; for (const s of log.sets) if (s.itemId === i.itemId) assert.equal(s.exerciseId, i.sub.to, `${se.name} : ${i.name}`); }
  }
  assert.ok(swapped > 0, "des exercices étaient bien remplacés");
  // Zone à ménager du profil santé, hausses « avec mon accord » : rien n'est proposé pour l'exercice du programme, qui n'a pas
  // été fait, et sa prochaine charge ne bouge pas.
  let z = E.updateClient(E.addZone(START, { clientId: "mehdi", zone: "genou" }, T(8)), { clientId: "mehdi", patch: { rules: { autoProgression: false } } }, T(8));
  const se = p.sessions.find(x => planOn(z, "mehdi", DAY, NOW, x.id)?.items.some(i => i.sub && i.blockType !== "mobilite"));
  assert.ok(se);
  const plan = planOn(z, "mehdi", DAY, NOW, se.id), subs = plan?.items.filter(i => i.sub) || [];
  const before = E.nextTargets(z, "mehdi", p, NOW);
  z = E.logSessionForClient(z, { clientId: "mehdi", sessionId: se.id, rpe: 6, sets: setsDone(plan?.items || [], Object.fromEntries((plan?.items || []).map(i => [i.itemId, { on: true, sets: i.sets.map(s => draftOf(s.reps ? { ...s, reps: 20 } : s)) }]))) }, NOW);
  assert.ok(E.daysOf(z, "mehdi")[DAY].sessions.length === 1);
  for (const i of subs) {
    assert.ok(!z.decisions.some(d => d.data && d.data.itemId === i.itemId && d.data.date === DAY), i.sub?.fromName);
    assert.equal(E.nextTargets(z, "mehdi", p, T(9, 0, "2026-12-22")).get(i.itemId)?.kg, before.get(i.itemId)?.kg);
  }
});

test("exercice oublié, ajouté en corrigeant la séance : le nom, les chiffres et ce qui s'enregistre sont ceux du remplaçant, sans faux record", () => {
  const w = E.saveReadiness(START, { clientId: "mehdi", sleep: 2, energy: 2, pains: [{ zone: "genou", score: 6 }, { zone: "epaule", score: 5 }] }, T(8));
  const p = E.programFor(w, "mehdi");
  assert.ok(p);
  let seen = 0;
  for (const se of p.sessions) {
    const items = (planOn(w, "mehdi", DAY, NOW, se.id)?.items || []).filter(i => i.sets.length);
    for (const miss of items.filter(i => i.sub)) {
      const rows = Object.fromEntries(items.map(i => [i.itemId, { on: i !== miss, sets: i.sets.map(s => draftOf(s)) }]));
      const n = E.logSessionForClient(w, { clientId: "mehdi", sessionId: se.id, rpe: 7, sets: setsDone(items, rows) }, NOW);
      const log = E.daysOf(n, "mehdi")[DAY].sessions[0], sheet = linesOf(n, "mehdi", DAY, log, NOW), line = sheet.items.find(i => i.itemId === miss.itemId);
      assert.ok(line && miss.sub);
      assert.deepEqual([line.name, line.exerciseId, sheet.rows[miss.itemId].on], [miss.name, miss.sub.to, false], `${se.name} : ${miss.sub.fromName}`);
      const fixed = E.fixSession(n, { clientId: "mehdi", date: DAY, logId: log.id, sets: setsDone(sheet.items, { ...sheet.rows, [miss.itemId]: { ...sheet.rows[miss.itemId], on: true } }) }, NOW + 60000);
      assert.notEqual(fixed, n, "la correction s'enregistre");
      const added = E.daysOf(fixed, "mehdi")[DAY].sessions[0].sets.filter(s => s.itemId === miss.itemId);
      assert.ok(added.length > 0 && added.every(s => s.exerciseId === miss.sub?.to && !s.pr), `${miss.name} : ${JSON.stringify(added)}`);
      seen++;
    }
  }
  assert.ok(seen > 0, "des exercices étaient bien remplacés");
});

/* ================= RC-06 : app sur un autre téléphone ================= */

/** Nadia, invitée, puis « a commencé » (déclaré par le coach). @param {any} [extra] */
function nadia(extra = {}) {
  const w = E.addClient(START, { firstName: "Nadia", level: "complet", format: "distance", timezone: TZ, id: "nadia", templateId: "tpl-fullbody-debutant", ...extra }, T(8));
  const n = startFollow(w, "nadia", T(8, 10));
  assert.equal(E.studentAway(n, C(n, "nadia")), true);
  return n;
}

test("santé : pour une élève sur un autre téléphone, la fiche dit où sont ses réponses, et n'affirme rien", () => {
  const away = fiche(HealthSection, nadia(), "nadia");
  assert.match(away, /restent sur son téléphone : en démo, rien n'en arrive ici\. Demande-les à Nadia\./);
  assert.doesNotMatch(away, /pas encore rempli|Aucune zone|Aucune douleur/);
  // Une élève de la démo : comme avant.
  const here = fiche(HealthSection, START, "chloe");
  assert.match(here, /Aucune zone à ménager\./);
  assert.doesNotMatch(here, /téléphone/);
});

test("aujourd'hui, nutrition, tendances et règles : rien de ce que l'app ne peut pas savoir ni faire", () => {
  for (const format of ["presentiel", "hybride"]) {
    const w = nadia({ format, coachDays: format === "hybride" ? [1, 4] : undefined });
    const today = fiche(TodaySection, w, "nadia");
    assert.doesNotMatch(today, /Pas encore noté/);
    assert.match(today, /Forme, poids(, repas)?( et (repas|habitudes))? : sur son téléphone\. En démo, rien n'en arrive ici\./, format);
    const t = fiche(TrendsSection, w, "nadia");
    assert.doesNotMatch(t, /Pas assez de pesées/);
    assert.match(t, /Ses pesées sont sur son téléphone/);
    if (format === "hybride") { assert.doesNotMatch(t, /sur \d+ prévues|Assiduité \d/); assert.match(t, /son assiduité ne se calcule pas ici/); }
  }
  const food = fiche(NutritionSection, nadia(), "nadia");
  assert.match(food, /En démo, ton choix reste ici : il ne change rien sur son téléphone/);
  assert.doesNotMatch(food, /voit de ses repas|ne partage pas/);
  assert.match(fiche(NutritionSection, START, "julie"), /Ce que Julie voit de ses repas dans son app\./);
  const R = E.rulesOf(START);
  assert.match(clientRuleTexts(R, R, "Nadia").pain, /«\sAujourd'hui\s» te prévient/);
  assert.doesNotMatch(clientRuleTexts(R, R, "Nadia", true).pain, /te prévient/);
});

test("« Nadia a commencé », dit par le coach : la carte ne dit pas « invitation ouverte », l'app n'en sait rien", () => {
  const card = E.queue(nadia(), NOW).find(c => c.clientId === "nadia" && /a rejoint ton suivi/.test(c.title));
  assert.match(card?.why || "", /^Suivi démarré ce matin, 8.h.10\./);
});

test("hybride, plus rien de noté ici depuis un mois : l'app ne parle pas de « semaines sans séance », elle n'en sait rien", () => {
  const D = (/** @type {number} */ h, /** @type {string} */ d) => T(h, 0, d);
  let w = E.addClient(START, { firstName: "Nadia", level: "complet", format: "hybride", coachDays: [1], timezone: TZ, id: "nadia", templateId: "tpl-fullbody-debutant" }, D(8, "2026-11-16"));
  // Le même suivi, ici puis sur un autre téléphone : une séance avec le coach le 23 novembre, rien d'autre.
  const go = (/** @type {boolean} */ away) => { const n = E.acceptInvite(w, { code: /** @type {any} */ (C(w, "nadia").invite).code }, D(9, "2026-11-16")), x = E.logSessionForClient(n, { clientId: "nadia", rpe: 6 }, D(19, "2026-11-23")); return !away ? x : { ...x, clients: x.clients.map(c => (c.id === "nadia" ? { ...c, invite: /** @type {any} */ ({ ...c.invite, away: true }) } : c)) }; };
  const here = go(false), far = go(true);
  assert.match(comebackNote(here, C(here, "nadia"), NOW), /4 semaines sans séance/);
  assert.equal(comebackNote(far, C(far, "nadia"), NOW), "");
  const mode = (/** @type {World} */ x) => { const p = E.todayFor(x, "nadia", NOW); assert.ok(p); return E.modeSaid(x, C(x, "nadia"), p); };
  assert.deepEqual([mode(here), mode(far)], ["séance de reprise (après 4 semaines sans séance)", "séance de reprise (rien de noté ici depuis 4 semaines)"]);
});

test("assigner : l'aperçu ne promet ni message ni écran à une élève sur un autre téléphone, et le dit avant de valider", async () => {
  const w = nadia(), tpl = "tpl-fullbody-debutant";
  /** @param {string} id */
  const see = async id => { await store.init({ ...w, ns: "test" }).catch(() => {}); return rendu(() => html`<${MemoryNav} start=${`/coach/assigner/${tpl}?eleve=${id}`}><${AssignView} base="/coach" /><//>`).text(); };
  const away = await see("nadia");
  assert.match(away, /Aperçu pour Nadia/);
  assert.match(away, /En démo, rien ne part vers le téléphone de Nadia : préviens Nadia toi-même\./);
  assert.doesNotMatch(away, /Un message dans l'app lui annonce|Nadia verra/);
  const here = await see("julie");
  assert.match(here, /Julie verra/);
  assert.match(here, /Un message dans l'app lui annonce/);
  assert.doesNotMatch(here, /téléphone/);
});

test("liste des élèves : jamais « aucune saisie » pour quelqu'un dont l'app est ailleurs", async () => {
  await store.init({ ...nadia(), ns: "test" }).catch(() => {});
  const row = rendu(() => html`<${MemoryNav} start="/coach/eleves"><${ClientsView} base="/coach" /><//>`).nodes(n => n.type === "li" && /Nadia/.test(n.text)).map(n => n.text.replace(/[\s\u00a0]+/g, " "));
  assert.equal(row.length, 1);
  assert.match(row[0], /Suit son programme sur son téléphone/);
  assert.doesNotMatch(row[0], /aucune saisie/);
});

/* ================= « Poids visé » ================= */

test("poids visé vide : le premier « + » part du dernier poids partagé, sans pesée du jour, jamais sous le plancher ni d'un poids privé", async () => {
  const day = (/** @type {number} */ d) => T(8, 0, `2026-12-${d}`);
  let w = E.updateClient(START, { clientId: "chloe", patch: { goal: { type: "perte_de_poids", label: "Perdre un peu", targetKg: null } } }, day(10));
  w = E.logWeight(E.logWeight(w, { clientId: "chloe", kg: 64.2 }, day(17)), { clientId: "chloe", kg: 64 }, day(18));
  assert.equal(startKg(w, C(w, "chloe"), NOW), 64);
  const v = rendu(() => html`<${Screen}><${EditSheet} w=${w} client=${C(w, "chloe")} now=${NOW} waiting=${false} onClose=${() => {}} /><//>`);
  const save = () => !!v.nodes(n => n.type === "button" && /Enregistrer/.test(n.text))[0].props.disabled;
  assert.equal(save(), true);
  await v.tap("Poids visé en kilos : plus");
  assert.equal(save(), false, "enregistrable du premier coup");
  assert.doesNotMatch(v.text(), /kg au moins/);
  const f = { ...ficheForm(C(w, "chloe")), kg: 64 };
  assert.equal(fichePatch(C(w, "chloe"), f)?.goal.targetKg, 64);
  // Pas partagé : 70 kg, rien ne se devine. Pesé pendant une période restée privée : la dernière pesée d'avant, qu'il a lue.
  const off = E.setConsent(w, { clientId: "chloe", scope: "corps", value: false }, day(16));
  assert.equal(startKg(off, C(off, "chloe"), NOW), 70);
  let p = E.setConsent(START, { clientId: "chloe", scope: "corps", value: false }, day(15));
  p = E.logWeight(E.logWeight(p, { clientId: "chloe", kg: 64 }, day(17)), { clientId: "chloe", kg: 64 }, day(18));
  p = E.setConsent(p, { clientId: "chloe", scope: "corps", value: true }, day(19));
  assert.equal(E.lastWeighIn(E.daysOf(p, "chloe"), DAY)?.kg, 64);
  assert.ok([58, 59].includes(startKg(p, C(p, "chloe"), NOW)), "son poids de la démo, partagé : pas les 64 kg privés");
  // Très léger : on part du plus petit poids visé permis, pas d'une valeur que la feuille refuserait.
  const c = C(w, "chloe"), min = E.minTargetKg(c), light = E.logWeight(E.logWeight(w, { clientId: "chloe", kg: 45 }, day(19)), { clientId: "chloe", kg: 45 }, day(20));
  assert.equal(startKg(light, C(light, "chloe"), NOW), min);
  assert.equal(ficheErrors(c, { ...f, kg: min }).kg, "");
});

test("un poids visé qui n'est pas un nombre ne change rien : ni « Enregistrer » allumé pour rien, ni erreur", () => {
  const c = C(START, "chloe"), f = { ...ficheForm(c), kg: NaN };
  assert.equal(c.goal.targetKg, undefined);
  assert.deepEqual([fichePatch(c, f), ficheErrors(c, f).kg], [null, ""]);
});
