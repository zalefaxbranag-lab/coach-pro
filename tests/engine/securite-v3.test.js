// @ts-check
// Lot « sécurité » (v3) : après un signe grave signalé, séances douces jusqu'au feu vert d'un médecin, déduit des
// données par une seule règle (NE-01) ; « os ou articulation » sans zone : jamais une protection promise sans être
// appliquée, « Je ne sais pas où » allège vraiment (NC-02) ; bouton d'urgence touché par erreur : le même retrait que
// l'alerte écrite (NE-02) ; une gêne écrite n'est pas une urgence (NE-08) ; « en parler avant » rappelé jusqu'à
// « J'en ai parlé » (EN-09).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { logsOf } from "../../src/engine/util.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";
import { HEALTH_IDS, CLEARANCE_WAIT, UNSURE, jointWhere, jointWhy, healthAdvice, talkPending, talkLine } from "../../src/domain/health.js";
import { getExercise, isDemanding } from "../../src/domain/exercises.js";
import { healthRead, localAnswer } from "../../src/ai/fallback.js";
import { worryOf, geneText, geneZoneOf } from "../../src/views/student/thread-composer.js";
import { clearanceText, waitOf } from "../../src/views/student/clearance.js";
import { startDecision } from "../../src/views/student/onboarding.js";
import { adviceLines, whereOf } from "../../src/views/student/health-questions.js";
import { mistakeSaid } from "../../src/views/student/emergency-mistake.js";

/** @typedef {import("../../src/lib/types.js").World} World */

const TZ = "Europe/Paris";
/** @param {string} day @param {number} h @param {number} [m] */
const T = (day, h, m = 0) => tsAt(day, h, m, TZ);
const MON = "2026-12-07", WED = "2026-12-09", FRI = "2026-12-11";
/** @type {Record<string, boolean>} */
const NO = Object.fromEntries(HEALTH_IDS.map(id => [id, false]));

/** Alex, programme du modèle `tpl`, le lundi, le mercredi et le vendredi. @param {string} [tpl] */
function world(tpl = "tpl-fullbody-debutant") {
  const t = T("2026-11-30", 9);
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.addClient(w, { firstName: "Alex", level: "complet", timezone: TZ, id: "alex", templateId: tpl }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  const p = E.programFor(w, "alex");
  assert.ok(p);
  w = E.updateProgram(w, { program: { ...p, schedule: { mode: "fixe", days: [1, 3, 5] } } }, t);
  return E.answerHealth(w, { clientId: "alex", answers: NO }, T("2026-12-01", 10));
}
/** @param {World} w */
const alex = w => /** @type {any} */ (w.clients.find(c => c.id === "alex"));
/** @param {World} w */
const waitNow = w => E.clearanceWait(alex(w), E.daysOf(w, "alex"));
/** @param {World} w @param {number} now */
const plan = (w, now) => /** @type {import("../../src/engine/session.js").TodayPlan} */ (E.todayFor(w, "alex", now));
/** @param {World} w */
const events = w => w.messages.filter(m => m.clientId === "alex" && m.from === "app").map(m => String(m.text));

/** Lundi : la séance commence, une série est notée, puis le bouton rouge (alerte « malaise », sans texte). */
function redButton(w = world()) {
  let n = E.startSession(w, { clientId: "alex" }, T(MON, 9));
  const p = plan(n, T(MON, 9, 1));
  assert.ok(p.inProgress && p.log, "séance ouverte");
  const it = p.items.find(i => i.sets.length);
  assert.ok(it);
  n = E.logSet(n, { clientId: "alex", itemId: it.itemId, reps: 10 }, T(MON, 9, 10));
  n = E.reportAlert(n, { clientId: "alex", kind: "malaise", logId: p.log.id, id: "alert_bouton", source: "bouton" }, T(MON, 9, 20));
  return { w: n, logId: p.log.id };
}

/* ================= NE-01 : signe grave → séances douces jusqu'au feu vert ================= */

test("NE-01 alerte en séance → le jour même au repos ; le lendemain, séance douce et carte ; « J'ai eu le feu vert » → séance normale", () => {
  const { w } = redButton();
  const day0 = plan(w, T(MON, 12));
  assert.ok(day0.agenda.today.alert, "le jour de l'alerte : repos");
  const wait = waitNow(w);
  assert.ok(wait && wait.alert && wait.alert.kind === "malaise" && wait.alert.date === MON && wait.ids.length === 0, JSON.stringify(wait));
  // Mercredi, jour de séance : séance douce, sans choix, et la carte le dit (la même règle partout).
  const wed = plan(w, T(WED, 9));
  assert.equal(wed.kind, "seance");
  assert.equal(wed.mode, "legere");
  assert.equal(wed.clearance, true);
  assert.equal(wed.modeWhy, CLEARANCE_WAIT);
  assert.deepEqual(waitOf(w, alex(w)), wait, "la carte lit la règle du moteur");
  const card = clearanceText(alex(w), /** @type {any} */ (wait), WED, false);
  assert.match(card, /^Tu as signalé un malaise lundi 7 décembre\. Avant de reprendre normalement, demande l'avis d'un médecin\./);
  assert.match(clearanceText(alex(w), /** @type {any} */ (wait), WED, true), /jusqu'au feu vert d'un médecin/);
  // Le jour même (Moi › Santé) : pas « ta séance reste douce », la journée est au repos.
  const same = clearanceText(alex(w), /** @type {any} */ (wait), MON, true);
  assert.match(same, /^Tu as signalé un malaise aujourd'hui\. Pas d'autre séance aujourd'hui/);
  assert.doesNotMatch(same, /Ta séance reste douce/);
  assert.equal(E.startSession(w, { clientId: "alex", mode: "normale" }, T(WED, 9, 5)) !== w, true, "la séance douce se fait");
  // « J'ai eu le feu vert » (l'élève) : plus rien n'attend, la séance redevient normale, Léa le lit dans le fil.
  const ok = E.clearHealth(w, { clientId: "alex", by: "eleve" }, T(WED, 8));
  assert.equal(waitNow(ok), null);
  const wed2 = plan(ok, T(WED, 9));
  assert.notEqual(wed2.mode, "legere");
  assert.ok(!wed2.clearance);
  assert.ok(events(ok).includes("Alex a eu le feu vert d'un médecin : séances normales à partir de maintenant."), events(ok).join(" | "));
  // Un nouveau signe grave après ce feu vert le redemande.
  const again = E.reportAlert(ok, { clientId: "alex", kind: "respiration" }, T(WED, 18));
  assert.equal(waitNow(again)?.alert?.kind, "respiration");
  assert.equal(plan(again, T(FRI, 9)).mode, "legere");
});

test("NE-01 feu vert déclaré le jour même : la journée reste au repos, séances normales à partir de demain", () => {
  const { w } = redButton();
  const ok = E.clearHealth(w, { clientId: "alex", by: "coach" }, T(MON, 18));
  assert.ok(plan(ok, T(MON, 18, 5)).agenda.today.alert, "le jour du signe grave reste au repos");
  assert.ok(events(ok).some(t => /séances normales à partir de demain/.test(t)), events(ok).join(" | "));
  assert.equal(plan(ok, T(WED, 9)).mode, "normale");
  // Rien n'attend : « J'ai eu le feu vert » ne change rien.
  const w0 = world();
  assert.equal(E.clearHealth(w0, { clientId: "alex", by: "eleve" }, T(MON, 9)), w0, "rien n'attend : même monde");
});

test("NE-01 alerte retirée (« Ce n'était pas un signe chez moi ») : rien n'attend, le lendemain est normal", () => {
  const text = "j'ai peur de faire un malaise pendant la séance";
  let w = E.sendMessage(world(), { id: "m1", clientId: "alex", from: "eleve", kind: "texte", text }, T(MON, 8));
  w = E.reportAlert(w, { clientId: "alex", kind: "malaise", note: text, source: "texte", quoted: true, msgId: "m1" }, T(MON, 8));
  assert.ok(waitNow(w), "alerte active : feu vert attendu");
  const al = E.alertsOf(E.daysOf(w, "alex")[MON]).pop();
  assert.ok(al);
  const back = E.withdrawAlert(w, { clientId: "alex", id: al.id }, T(MON, 8, 5));
  assert.equal(waitNow(back), null, "alerte retirée : rien n'attend");
  assert.equal(plan(back, T(WED, 9)).mode, "normale");
  assert.ok(!plan(back, T(WED, 9)).clearance);
  // Les idées noires ne demandent pas de feu vert médical (l'écran d'écoute, pas une séance douce).
  const dark = E.reportAlert(world(), { clientId: "alex", kind: "idees_noires", note: "idées noires", source: "texte" }, T(MON, 8));
  assert.equal(waitNow(dark), null);
});

test("NE-01 questionnaire mis à jour après un feu vert : la date reste, l'alerte d'avant reste couverte", () => {
  const { w } = redButton();
  const ok = E.clearHealth(w, { clientId: "alex", by: "eleve" }, T(MON, 18));
  const upd = E.answerHealth(ok, { clientId: "alex", answers: { ...NO, coeur_tension: true } }, T(WED, 7));
  assert.equal(alex(upd).health.cleared.at, T(MON, 18));
  assert.equal(waitNow(upd), null, "l'alerte de lundi reste couverte");
});

test("NE-01 la file du coach lit la même règle : « oui » au questionnaire puis signe grave → feu vert attendu ; feu vert → plus rien", () => {
  const base = E.answerHealth(world(), { clientId: "alex", answers: { ...NO, coeur_tension: true } }, T("2026-12-01", 11));
  const health = (/** @type {World} */ x) => E.queue(x, T(WED, 9), { all: true }).find(c => c.id.startsWith("c-sec-health-alex"));
  const before = health(base);
  assert.ok(before && /ne sont pas bloquées/.test(before.why), before && before.why);
  const { w } = redButton(base);
  const during = health(w);
  assert.ok(during && /En attendant le feu vert d'un médecin, ses séances restent douces/.test(during.why), during && during.why);
  // Dit par l'élève : c'est la nouvelle de la carte (EL1-07) ; noté par le coach, il le sait déjà.
  const after = health(E.clearHealth(w, { clientId: "alex", by: "eleve" }, T(MON, 18)));
  assert.ok(after && /Ses séances redeviennent normales/.test(after.why) && !/restent douces/.test(after.why), after && after.why);
  const noted = health(E.clearHealth(w, { clientId: "alex", by: "coach" }, T(MON, 18)));
  assert.ok(noted && /ne sont pas bloquées/.test(noted.why), noted && noted.why);
});

/* ================= NE-02 : bouton d'urgence touché par erreur ================= */

test("NE-02 bouton rouge : retiré seulement par « J'ai appuyé par erreur » ; la séance arrêtée reprend telle quelle", () => {
  const { w, logId } = redButton();
  const al = E.alertsOf(E.daysOf(w, "alex")[MON]).find(a => a.id === "alert_bouton");
  assert.ok(al && al.source === "bouton", "alerte du bouton");
  const log0 = logsOf(E.daysOf(w, "alex")[MON]).find(l => l.id === logId);
  assert.equal(log0?.status, "abandonnee");
  assert.ok(!E.withdrawable(al) && E.pressedByMistake(al));
  assert.equal(E.withdrawAlert(w, { clientId: "alex", id: al.id }, T(MON, 9, 21)), w, "sans « par erreur » : rien");
  const back = E.withdrawAlert(w, { clientId: "alex", id: al.id, mistake: true }, T(MON, 9, 21));
  const al2 = E.alertsOf(E.daysOf(back, "alex")[MON]).find(a => a.id === al.id);
  assert.equal(al2?.withdrawnAt, T(MON, 9, 21), "gardée, marquée retirée");
  const log = logsOf(E.daysOf(back, "alex")[MON]).find(l => l.id === logId);
  assert.equal(log?.status, "en_cours");
  assert.ok(log && log.endedAt === undefined && log.stopReason === undefined);
  assert.deepEqual(log?.sets, log0?.sets, "séries gardées, rien de réécrit");
  const p = plan(back, T(MON, 9, 22));
  assert.ok(p.inProgress && !p.agenda.today.alert, "la journée n'est plus bloquée, la séance reprend");
  assert.equal(waitNow(back), null, "pas de feu vert attendu pour un appui par erreur");
  assert.ok(events(back).includes("Alerte retirée par Alex : bouton d'urgence touché par erreur, sans malaise, ni douleur dans la poitrine, ni souffle anormal. La séance reprend."), events(back).join(" | "));
  // Une seule fois.
  assert.equal(E.withdrawAlert(back, { clientId: "alex", id: al.id, mistake: true }, T(MON, 9, 23)), back);
});

test("NE-02 « par erreur » jamais pour une alerte écrite, les idées noires, ni le lendemain", () => {
  const text = "douleur dans la poitrine";
  const wr = E.reportAlert(world(), { clientId: "alex", kind: "coeur", note: text, source: "texte" }, T(MON, 10));
  const a1 = E.alertsOf(E.daysOf(wr, "alex")[MON]).pop();
  assert.ok(a1 && !E.pressedByMistake(a1));
  assert.equal(E.withdrawAlert(wr, { clientId: "alex", id: a1.id, mistake: true }, T(MON, 10, 1)), wr);
  const { w } = redButton();
  assert.equal(E.withdrawAlert(w, { clientId: "alex", id: "alert_bouton", mistake: true }, T("2026-12-08", 9)), w, "le lendemain : non");
  // « Poitrine » choisie puis « Signaler » (forme du jour) : pas le bouton rouge, jamais « par erreur ».
  const chest = E.reportAlert(world(), { clientId: "alex", kind: "coeur", id: "a_chest" }, T(MON, 7));
  assert.equal(E.withdrawAlert(chest, { clientId: "alex", id: "a_chest", mistake: true }, T(MON, 7, 1)), chest);
  const w0 = world();
  assert.equal(E.reportAlert(w0, { clientId: "alex", kind: "coeur", source: "autre" }, T(MON, 7)), w0, "source inconnue : refusée");
  // Bouton sans séance ouverte : retirée, rien à reprendre.
  const rest = E.reportAlert(world(), { clientId: "alex", kind: "malaise", id: "a_rest", source: "bouton" }, T(MON, 7));
  const r2 = E.withdrawAlert(rest, { clientId: "alex", id: "a_rest", mistake: true }, T(MON, 7, 1));
  assert.ok(events(r2).some(t => /touché par erreur, sans malaise, ni douleur dans la poitrine, ni souffle anormal\.$/.test(t)));
});

test("NE-02 la phrase du retrait est vraie sur ce téléphone, jamais accordée", () => {
  assert.match(mistakeSaid("Léa", true), /Léa a reçu l'alerte\u00a0: tes messages lui disent maintenant que c'était une erreur\./);
  assert.match(mistakeSaid("Léa", false), /Rien n'est parti de ce téléphone\u00a0: si tu as déjà prévenu Léa, dis-lui que c'était une erreur\./);
  assert.doesNotMatch(mistakeSaid("Léa", false), /reçu/);
  for (const t of [mistakeSaid(null, false), mistakeSaid("Léa", true), mistakeSaid("Léa", false)]) assert.doesNotMatch(t, /trompée?|désolée?|sûre?\b/);
});

/* ================= NC-02 : os ou articulation, « Où ? » ================= */

test("NC-02 « oui » aux os sans zone : la séance ne change pas, et l'app le dit franchement", () => {
  const base = plan(world(), T(MON, 9));
  const w = E.answerHealth(world(), { clientId: "alex", answers: { ...NO, os_articulations: true } }, T("2026-12-01", 11));
  assert.equal(jointWhere(alex(w).health), "sans-zone");
  const p = plan(w, T(MON, 9));
  assert.equal(p.mode, base.mode);
  assert.deepEqual(p.items.map(i => [i.exerciseId, i.sets.length]), base.items.map(i => [i.exerciseId, i.sets.length]), "même séance");
  const lines = healthAdvice({ ...NO, os_articulations: true }, "Léa", "sans-zone").lines;
  assert.ok(lines.includes("Os ou articulation, sans zone choisie\u00a0: ta séance ne change pas. Choisis où (ou «\u00a0Je ne sais pas où\u00a0»), ou préviens Léa avant ta séance."), lines.join(" | "));
  assert.ok(!lines.some(l => /évitent de forcer/.test(l)), "aucune protection promise");
  assert.ok(!adviceLines({ ...NO, os_articulations: UNSURE }, "Léa", []).some(l => /évitent de forcer/.test(l)));
  assert.equal(whereOf({ ...NO, os_articulations: UNSURE }, []), "sans-zone");
});

test("NC-02 « Je ne sais pas où » : séance prudente, sans poids ajouté ni exercice exigeant, jusqu'à ce qu'une zone soit choisie", () => {
  const tpl = "tpl-perte-poids-circuit";
  const base = plan(world(tpl), T(MON, 9));
  assert.ok(base.items.some(i => i.exerciseId && isDemanding(/** @type {any} */ (getExercise(i.exerciseId)))), "séance de départ avec un exercice exigeant");
  const w = E.answerHealth(world(tpl), { clientId: "alex", answers: { ...NO, os_articulations: true }, unsure: ["os_articulations"], whereUnsure: true }, T("2026-12-01", 11));
  assert.equal(alex(w).health.whereUnsure, true);
  assert.equal(jointWhere(alex(w).health), "nsp");
  const p = plan(w, T(MON, 9));
  assert.equal(p.mode, "prudente");
  assert.equal(p.modeWhy, jointWhy());
  assert.ok(!p.items.some(i => i.exerciseId && isDemanding(/** @type {any} */ (getExercise(i.exerciseId)))), `exercice exigeant gardé : ${p.items.map(i => i.exerciseId)}`);
  assert.ok(p.substitutions.some(s => /^Os ou articulation : /.test(s.why)) || p.removed.length > 0, "le remplacement est dit");
  for (const it of p.items) for (const s of it.sets) if (typeof s.kg === "number") {
    const b = base.items.find(x => x.itemId === it.itemId && x.exerciseId === it.exerciseId);
    const k = b && b.sets.find(x => typeof x.kg === "number");
    if (k) assert.ok(s.kg <= /** @type {number} */ (k.kg), "jamais plus lourd");
  }
  const total = (/** @type {any} */ q) => q.items.reduce((n, i) => n + i.sets.length, 0);
  assert.ok(total(p) < total(base), "une série de moins");
  // Une zone choisie (Moi › Santé ou le coach) remplace « je ne sais pas où » : seuls ses exercices changent.
  const z = E.addZone(w, { clientId: "alex", zone: "genou" }, T("2026-12-02", 9));
  assert.equal(alex(z).health.whereUnsure, undefined);
  assert.equal(jointWhere(alex(z).health), "zones");
  assert.equal(plan(z, T(MON, 9)).mode, "normale");
  // Sans « oui » aux os, « je ne sais pas où » ne compte pas.
  const no = E.answerHealth(world(), { clientId: "alex", answers: NO, whereUnsure: true }, T("2026-12-01", 11));
  assert.equal(alex(no).health.whereUnsure, undefined);
  assert.equal(E.answerHealth(world(), { clientId: "alex", answers: NO, whereUnsure: /** @type {any} */ ("oui") }, T("2026-12-01", 11)).clients[0].health.whereUnsure, undefined);
});

test("NC-02 témoin : « Genou » coché, la ligne et la séance restent celles des zones à ménager", () => {
  assert.ok(adviceLines({ ...NO, os_articulations: UNSURE }, "Léa", ["genou"]).includes("Zones à ménager\u00a0: genou. Tes séances évitent de forcer dessus."));
  assert.equal(whereOf({ ...NO, os_articulations: true }, ["genou", UNSURE]), "zones");
  assert.equal(whereOf({ ...NO, os_articulations: true }, [UNSURE]), "nsp");
  assert.equal(whereOf({ ...NO, os_articulations: false }, ["genou"]), null);
  const lines = adviceLines({ ...NO, os_articulations: true }, null, [UNSURE]);
  assert.ok(lines.some(l => /^Os ou articulation, sans savoir où\u00a0: tes séances restent prudentes/.test(l)), lines.join(" | "));
});

/* ================= EN-09, ELV-06 : en parler d'abord ================= */

test("EN-09 « autre raison » ou grossesse : séance douce et rappel jusqu'à « J'en ai parlé », la même phrase partout", () => {
  const w = E.answerHealth(world(), { clientId: "alex", answers: { ...NO, autre: true }, unsure: ["autre"] }, T("2026-12-01", 11));
  assert.deepEqual(talkPending(alex(w).health), ["autre"]);
  const p = plan(w, T(MON, 9));
  assert.equal(p.talk, true);
  // ELV-06 : « en douceur » au-dessus de la séance entière était faux ; elle est douce, comme en attendant un feu vert.
  assert.equal(p.mode, "legere");
  assert.ok(p.items.every(it => it.blockType === "mobilite" && it.sets.every(s => !s.kg)), "marche et mobilité, sans charge");
  const line = talkLine(["autre"], "Léa", true);
  assert.equal(line, "Avant ta première vraie séance, parles-en à un professionnel de santé, et dis-le à Léa. D'ici là, tes séances restent douces\u00a0: marche et mobilité, sans charge.");
  assert.equal(startDecision({ ...NO, autre: UNSURE }, "Léa")?.text, line, "accueil et Aujourd'hui : la même phrase");
  const said = E.talkHealth(w, { clientId: "alex" }, T(MON, 8));
  assert.deepEqual(talkPending(alex(said).health), []);
  assert.ok(!plan(said, T(MON, 9)).talk);
  assert.equal(plan(said, T(MON, 9)).mode, "normale", "« autre raison » : l'app n'en sait rien de plus, la séance redevient normale");
  assert.ok(events(said).includes("Alex dit en avoir parlé à un professionnel de santé (questionnaire santé)."));
  assert.equal(E.talkHealth(said, { clientId: "alex" }, T(MON, 8, 1)), said, "rien d'autre à couvrir");
  const w1 = world();
  assert.equal(E.talkHealth(w1, { clientId: "alex" }, T(MON, 8)), w1, "rien à rappeler : même monde");
  // Le feu vert d'un médecin couvre aussi ce rappel.
  const both = E.answerHealth(world(), { clientId: "alex", answers: { ...NO, malaise: true, grossesse: true } }, T("2026-12-01", 11));
  const ok = E.clearHealth(both, { clientId: "alex", by: "eleve" }, T(MON, 8));
  assert.deepEqual(talkPending(alex(ok).health), []);
});

/* ================= NE-08 : une gêne écrite n'est pas une urgence ================= */

test("NE-08 une seule lecture : le 15 pour les mots d'alerte, une réponse calme pour une gêne", () => {
  const knee = "J'ai un peu mal au genou depuis la séance, c'est normal ?";
  assert.deepEqual(healthRead(knee), { kind: "gene", zone: "genou" });
  assert.equal(worryOf(knee), "gene");
  const a = localAnswer(knee, { coachFirstName: "Léa" });
  assert.doesNotMatch(a.reply, /\b15\b/);
  assert.match(a.reply, /forme du jour/);
  for (const t of ["j'ai la tête qui tourne", "je me sens pas bien depuis la séance", "je suis essoufflée"]) assert.equal(worryOf(t), "sante", t);
  assert.match(localAnswer("j'ai la tête qui tourne", { coachFirstName: "Léa" }).reply, /appelle le 15/);
  assert.equal(healthRead("douleur dans la poitrine")?.kind, "danger");
  assert.equal(worryOf("douleur dans la poitrine"), null, "signe grave : l'alerte, pas le repère");
  const calm = geneText("Léa", false, "", false);
  assert.match(calm, /^Léa a ton message et te répond dès que possible\./);
  assert.match(calm, /Ce qui doit t'alerter/);
  assert.match(calm, /médecin/);
  assert.doesNotMatch(calm, /\b15\b|urgence/);
  assert.match(geneText("Léa", true, "", false), /^Démo\u00a0: ce message reste sur ce téléphone, Léa ne le reçoit pas\./);
  // Les repères suivent la zone : une articulation (genou) n'a pas ceux d'un mal de tête.
  assert.match(geneText("Léa", false, "", false, geneZoneOf(knee)), /ça gonfle, ça bloque/);
  assert.equal(geneZoneOf("j'ai mal à la tête depuis ce matin"), "tete");
  assert.doesNotMatch(geneText("Léa", false, "", false, "tete"), /gonfle|appuyer/);
  // Le ventre : du repos, et rien de ce qui se dit d'un genou.
  const belly = geneText("Léa", false, "", false, null, false, true);
  assert.match(belly, /^Pas de séance tant que ton ventre te fait mal.*Léa a ton message et te répond/);
  assert.doesNotMatch(belly, /J'ai mal|gonfle|ta séance s'adapte/);
  // La tête : du calme et de l'eau, et quand appeler le 15.
  assert.match(geneText("Léa", false, "", false, "tete"), /^Pas de séance tant que ta tête te fait mal.*appelle le 15.*Léa a ton message et te répond/);
});
