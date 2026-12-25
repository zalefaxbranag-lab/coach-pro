// @ts-check
// Ce que l'élève envoie est une nouvelle : son coach la lit, et rien ne dit le contraire (RC1-04, RC1-18, EL1-07, EL1-09, EL1-18).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { tsAt } from "../../src/lib/dates.js";
import { HEALTH_IDS, CLEARANCE_IDS } from "../../src/domain/health.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const TZ = "Europe/Paris", sp = (/** @type {unknown} */ s) => String(s).replace(/[   ]/g, " ");
const T = (/** @type {string} */ k, h = 9, m = 0) => tsAt(k, h, m, TZ);
const cards = (/** @type {World} */ w, /** @type {string} */ k, h = 10, id = "nadia") => E.queue(E.syncWorld(w, T(k, h)), T(k, h)).filter(c => c.clientId === id);
const quietCard = (/** @type {World} */ w, /** @type {string} */ k, h = 10) => cards(w, k, h).find(c => c.type === "decrochage");
const says = (/** @type {World} */ w, /** @type {string} */ k, h = 10) => sp(E.clientState(E.syncWorld(w, T(k, h)), "nadia", T(k, h)).sentence);

/** Samuel et Nadia (lundi, mercredi, vendredi), arrivée le 21 déc. 2026, qui a fait ses séances jusqu'au vendredi 1er janvier. @param {any} [more] @returns {World} */
function start(more = {}) {
  const t = T("2026-12-21", 8);
  /** @type {World} */
  let w = /** @type {any} */ ({ v: 1, ns: "pro", createdAt: t, clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null },
    coach: { id: "samuel", firstName: "Samuel", lastName: "Roux", brand: { color: "#1F6F54" }, word: "élève", rules: E.normRules({ ...E.DEFAULT_RULES }), timezone: TZ } });
  w = E.addClient(w, { id: "nadia", firstName: "Nadia", timezone: TZ, level: "complet", format: "distance", ...more }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (E.clientOf(w, "nadia")).invite.code }, T("2026-12-21", 8, 5));
  w = E.assignProgram(w, { templateId: "tpl-fullbody-debutant", clientIds: ["nadia"], id: "prg" }, T("2026-12-21", 8, 10));
  for (const k of ["2026-12-21", "2026-12-23", "2026-12-25", "2026-12-28", "2026-12-30", "2027-01-01"]) w = train(w, k);
  return w;
}
/** Sa séance du jour, faite. @param {World} w @param {string} k */
function train(w, k) {
  let x = E.startSession(w, { clientId: "nadia" }, T(k, 18));
  const it = E.todayFor(x, "nadia", T(k, 18, 1))?.items.find(i => i.sets.length);
  assert.ok(x !== w && it, `séance du ${k}`);
  x = E.logSet(x, { clientId: "nadia", itemId: it.itemId, ...(it.unit === "sec" ? { sec: 30 } : { reps: 10 }) }, T(k, 18, 10));
  return E.finishSession(x, { clientId: "nadia", rpe: 6 }, T(k, 18, 40));
}
const ANSWERS = { energy: 3, hunger: 3, stress: 3, sleep: 3 };

test("RC1-04 : un bilan envoyé est une nouvelle : jamais « n'a rien noté », la date de la dernière séance", () => {
  const w = start();
  // Sans aucune nouvelle, la phrase reste vraie.
  assert.equal(quietCard(w, "2027-01-08")?.title, "Nadia n'a rien noté depuis 7 jours");
  const sent = E.submitCheckin(w, { clientId: "nadia", answers: ANSWERS, week: "2026-12-28" }, T("2027-01-04", 20));
  assert.notEqual(sent, w);
  assert.equal(E.lastActivityAt(sent, /** @type {any} */ (E.clientOf(sent, "nadia")), T("2027-01-08")), T("2027-01-04", 20));
  // Plus rien depuis son bilan de lundi : c'est de ce jour-là que le silence se compte.
  const c = quietCard(sent, "2027-01-08");
  assert.equal(sp(c?.title), "Nadia n'a rien noté depuis 4 jours");
  assert.match(sp(c?.why), /^Dernière saisie lundi\. Séance manquée : /);
  // Le jour où un autre bilan arrive : de ses nouvelles, mais plus de séance ; puis plus rien à nouveau.
  const again = E.submitCheckin(sent, { clientId: "nadia", answers: ANSWERS, week: "2027-01-04" }, T("2027-01-11", 8, 30));
  assert.equal(sp(quietCard(again, "2027-01-11")?.title), "Nadia : pas de séance depuis le 1er janv.");
  assert.match(sp(quietCard(again, "2027-01-11")?.why), /^Dernière saisie aujourd'hui\. Séances manquées : /);
  assert.equal(says(again, "2027-01-11"), "Nadia : pas de séance depuis le 1er janv.", "la liste et la fiche disent comme la carte");
  assert.equal(sp(quietCard(again, "2027-01-18")?.title), "Nadia n'a rien noté depuis 7 jours", "plus rien depuis son bilan : c'est vrai");
});

test("RC1-04 : une forme, un poids, une habitude, un jour malade, une réponse santé, un feu vert : autant de nouvelles", () => {
  const w = start({ habits: ["eau"] }), k = "2027-01-06", t = T(k, 12);
  /** @type {[string, (w: World) => World][]} */
  const news = [
    ["forme", x => E.saveReadiness(x, { clientId: "nadia", sleep: 2, energy: 2 }, t)],
    ["poids", x => E.logWeight(x, { clientId: "nadia", kg: 62 }, t)],
    ["habitude", x => E.setHabit(x, { clientId: "nadia", habit: "eau", done: true }, t)],
    ["questionnaire santé", x => E.answerHealth(x, { clientId: "nadia", answers: Object.fromEntries(HEALTH_IDS.map(id => [id, false])) }, t)],
    ["feu vert", x => E.clearHealth(asked(x), { clientId: "nadia", by: "eleve" }, t)],
  ];
  /** Un « oui » au questionnaire, d'avant tout le reste. @param {World} x */
  const asked = x => E.answerHealth(x, { clientId: "nadia", answers: Object.fromEntries(HEALTH_IDS.map(id => [id, id === CLEARANCE_IDS[0]])) }, T("2026-12-21", 9));
  for (const [what, act] of news) {
    const n = act(w);
    assert.notEqual(n, w, what);
    assert.equal(E.lastActivityAt(n, /** @type {any} */ (E.clientOf(n, "nadia")), T("2027-01-08")) === null, false);
    assert.equal(sp(quietCard(n, "2027-01-08")?.title), "Nadia : pas de séance depuis le 1er janv.", what);
  }
  // Malade le 5 : pas de relance pendant trois jours, puis le silence se compte depuis ce jour-là.
  const sick = E.setSick(w, { clientId: "nadia", sick: true }, T("2027-01-05", 9));
  assert.equal(quietCard(sick, "2027-01-07"), undefined);
  assert.equal(sp(quietCard(sick, "2027-01-11")?.title), "Nadia n'a rien noté depuis 6 jours");
  // Ce que le coach fait pour elle n'est pas une nouvelle.
  const coach = E.clearHealth(asked(w), { clientId: "nadia", by: "coach" }, t);
  assert.equal(quietCard(coach, "2027-01-08")?.title, "Nadia n'a rien noté depuis 7 jours");
});

/* ================= RC1-18 : les douleurs ================= */

const vu = (/** @type {World} */ w, /** @type {string} */ id, /** @type {string} */ k, h = 10, how = "vu", p = {}) => E.resolveCard(w, id, how, T(k, h), p);
const pain = (/** @type {World} */ w, /** @type {string} */ k, /** @type {number} */ score, h = 8, zone = "genou") => E.reportPain(w, { clientId: "nadia", zone, score }, T(k, h));
const safety = (/** @type {World} */ w, /** @type {string} */ k, h = 10) => cards(w, k, h).filter(c => c.type === "securite");

test("RC1-18 : « Pareil » quelques jours après « Vu » : la douleur remonte, avec ce que le coach a déjà fait", () => {
  const w = pain(start(), "2027-01-04", 5), first = safety(w, "2027-01-04")[0];
  assert.equal(first.title, "Nadia a mal au genou (5/10)");
  const seen = vu(w, first.id, "2027-01-04");
  assert.deepEqual(safety(seen, "2027-01-07"), [], "vue, et pas redite : elle attend son rappel");
  const again = pain(seen, "2027-01-08", 5), c = safety(again, "2027-01-08");
  assert.deepEqual(c.map(x => x.title), ["Nadia a mal au genou (5/10)"]);
  assert.equal(c[0].id, first.id, "la même douleur, la même carte");
  assert.match(sp(c[0].why), /^Vu avec Nadia lundi, toujours là\. Douleur signalée /);
  assert.equal(says(again, "2027-01-08"), "Nadia a mal au genou (5/10) aujourd'hui.", "la liste et la fiche aussi");
  assert.deepEqual(E.board(again, T("2027-01-08")).follow.filter(r => r.card?.type === "securite"), [], "plus rangée dans « À suivre »");
  // Vue aujourd'hui : elle se tait. Pas ouverte le vendredi : elle attend encore le samedi, sauf si la douleur est partie.
  assert.deepEqual(safety(vu(again, first.id, "2027-01-08", 11), "2027-01-08", 12), []);
  assert.equal(safety(again, "2027-01-09").length, 1);
  assert.deepEqual(safety(pain(again, "2027-01-09", 0), "2027-01-09"), []);
  // Redite le jour même : le coach vient de la voir.
  assert.deepEqual(safety(pain(seen, "2027-01-04", 5, 18), "2027-01-04", 19), []);
  // Redite chaque matin, au seuil, et vue chaque fois : chaque jour la première semaine, puis tous les trois jours.
  let daily = start();
  const seenOn = [];
  for (let i = 4; i <= 20; i++) {
    const k = `2027-01-${String(i).padStart(2, "0")}`;
    daily = pain(daily, k, 5);
    for (const x of safety(daily, k)) { seenOn.push(i); daily = vu(daily, x.id, k); }
  }
  assert.deepEqual(seenOn, [4, 5, 6, 7, 8, 9, 10, 13, 16, 19]);
  // Une gêne sous son seuil, redite chaque matin, ne revient pas.
  let light = start();
  for (const k of ["2027-01-04", "2027-01-05", "2027-01-06"]) light = pain(light, k, 2);
  assert.deepEqual(safety(light, "2027-01-06"), []);
});

test("RC1-18 : répondre à une douleur ne ferme qu'elle : le mot sur l'épaule attend toujours sa réponse", () => {
  const k = "2027-01-08";
  let w = E.reportPain(start(), { clientId: "nadia", zone: "epaule", score: 2, note: "petite gêne à l'épaule droite" }, T(k, 8));
  // Sous le seuil, la note part comme un message, lié à cette douleur (session-sheets.js, readiness.js).
  w = E.sendMessage(w, { clientId: "nadia", from: "eleve", kind: "texte", text: "petite gêne à l'épaule droite", ref: { type: "alerte", id: `pain_${k}_epaule`, label: "Douleur à l'épaule" } }, T(k, 8));
  w = E.reportPain(w, { clientId: "nadia", zone: "bas_dos", score: 6, note: "ça m'a pincé en me penchant" }, T(k, 9));
  const back = safety(w, k)[0];
  assert.match(back.title, /bas du dos \(6\/10\)/);
  assert.equal(cards(w, k).filter(c => c.type === "question").length, 1);
  const n = vu(w, back.id, k, 10, "repondre", { text: "On ménage ton dos aujourd'hui." });
  assert.notEqual(n, w);
  assert.deepEqual(safety(n, k, 11), []);
  assert.deepEqual(E.unansweredOf(n, "nadia", T(k, 11)).map(m => m.text), ["petite gêne à l'épaule droite"]);
  assert.equal(cards(n, k, 11).filter(c => c.type === "question").length, 1, "sa carte reste");
  // Un mot écrit dans le fil répond à tout, comme avant ; et une douleur redite un autre jour reste la même.
  assert.deepEqual(E.unansweredOf(E.sendMessage(n, { clientId: "nadia", from: "coach", kind: "texte", text: "Et ton épaule ?" }, T(k, 12)), "nadia", T(k, 13)), []);
  const old = E.sendMessage(start(), { clientId: "nadia", from: "eleve", kind: "texte", text: "ça tire", ref: { type: "alerte", id: "pain_2027-01-07_bas_dos", label: "Douleur" } }, T("2027-01-07", 8));
  const o = E.reportPain(old, { clientId: "nadia", zone: "bas_dos", score: 6 }, T(k, 9));
  assert.deepEqual(E.unansweredOf(vu(o, safety(o, k)[0].id, k, 10, "repondre", { text: "On ménage ton dos." }), "nadia", T(k, 11)), []);
});

/* ================= EL1-09 : une douleur écrite ================= */

test("EL1-09 : la carte d'un message cite d'abord celui qui parle de douleur ; un signe grave passe encore avant", () => {
  const k = "2027-01-08", say = (/** @type {World} */ w, /** @type {string} */ text, /** @type {number} */ m) => E.sendMessage(w, { clientId: "nadia", from: "eleve", kind: "texte", text }, T(k, 9, m));
  const quote = (/** @type {World} */ w) => cards(w, k).filter(c => c.type === "question").map(c => sp(c.ref.excerpt))[0];
  let w = say(start(), "C'est quoi une série ?", 0);
  assert.equal(quote(w), "C'est quoi une série ?");
  w = say(w, "J'ai mal au genou depuis hier", 1);
  assert.equal(quote(w), "J'ai mal au genou depuis hier");
  w = say(w, "J'ai peur de me blesser", 2);
  assert.equal(quote(w), "J'ai mal au genou depuis hier", "une peur écrite après ne la cache pas");
  assert.match(sp(cards(w, k).find(c => c.type === "question")?.why), /^« J'ai mal au genou depuis hier »/);
  assert.equal(quote(say(w, "J'ai fait un malaise sous la douche", 3)), "J'ai fait un malaise sous la douche");
});

test("EL1-09 : le bilan aussi : « mal au dos » se lit dès la liste, sans ouvrir le bilan", () => {
  const send = (/** @type {any} */ more) => E.submitCheckin(start(), { clientId: "nadia", answers: { ...ANSWERS, ...more }, week: "2026-12-28" }, T("2027-01-04", 8));
  const card = (/** @type {World} */ w) => cards(w, "2027-01-04").find(c => c.type === "bilan");
  assert.match(sp(card(send({ win: "Trois séances", hard: "J'ai eu mal au dos après le soulevé de terre" }))?.why), /« J'ai eu mal au dos après le soulevé de terre »$/);
  assert.match(sp(card(send({ win: "Trois séances", hard: "Le froid" }))?.why), /Réponses reçues\.$/);
});

/* ================= EL1-07 : le feu vert du médecin ================= */

/** Un « oui » à une question qui demande un feu vert. @param {World} w @param {string} k */
const flagged = (w, k) => E.answerHealth(w, { clientId: "nadia", answers: Object.fromEntries(HEALTH_IDS.map(id => [id, id === CLEARANCE_IDS[0]])) }, T(k, 8));

test("EL1-07 : Nadia dit avoir le feu vert : une nouvelle chez Samuel, avec « Vu » ; la carte du questionnaire le sait", () => {
  const k = "2027-01-08", w = flagged(start(), k), asked = safety(w, k)[0];
  assert.match(asked.title, /^Nadia a répondu « oui » au questionnaire santé$/);
  // Avant que Samuel ait vu ses réponses : une seule carte, qui dit les deux.
  const ok = E.clearHealth(w, { clientId: "nadia", by: "eleve" }, T(k, 9)), one = safety(ok, k);
  assert.deepEqual(one.map(c => c.title), ["Nadia dit avoir le feu vert d'un médecin"]);
  assert.match(sp(one[0].why), /^Questionnaire santé, oui à : .*\. Ses séances redeviennent normales\. Demande-lui ce que le médecin a dit\.$/);
  assert.doesNotMatch(sp(one[0].why), /ne sont pas bloquées/);
  assert.equal(says(ok, k), "Nadia dit avoir le feu vert d'un médecin.");
  assert.deepEqual(safety(vu(ok, one[0].id, k), k, 11), [], "vu : plus rien, ni l'une ni l'autre");
  // Déjà vue, puis le feu vert : sa propre nouvelle, une fois.
  const ack = vu(w, asked.id, k), later = "2027-01-11", go = E.clearHealth(ack, { clientId: "nadia", by: "eleve" }, T(later, 9)), news = safety(go, later);
  assert.deepEqual(news.map(c => [c.title, c.actions.find(a => a.primary)?.label]), [["Nadia dit avoir le feu vert d'un médecin", "Vu avec Nadia"]]);
  assert.match(sp(news[0].why), /^Dit dans son app .*\. Ses séances redeviennent normales\./);
  assert.match(E.draftFor(go, news[0], T(later)), /médecin/);
  const done = vu(go, news[0].id, later);
  assert.deepEqual([safety(done, later, 11), safety(done, "2027-01-20")], [[], []]);
  // Samuel avait seulement écrit : le feu vert fait revenir la carte tout de suite, sans attendre une semaine.
  const wrote = vu(w, asked.id, k, 10, "repondre", { text: "Vois ton médecin, et dis-moi." });
  assert.deepEqual(safety(wrote, "2027-01-09"), []);
  assert.deepEqual(safety(E.clearHealth(wrote, { clientId: "nadia", by: "eleve" }, T("2027-01-09", 9)), "2027-01-09").map(c => c.title), ["Nadia dit avoir le feu vert d'un médecin"]);
  // Noté par Samuel, repris par Nadia, ou vieux de trois semaines : pas une nouvelle.
  assert.deepEqual(safety(E.clearHealth(ack, { clientId: "nadia", by: "coach" }, T(later, 9)), later), []);
  assert.equal(safety(E.unclearHealth(go, { clientId: "nadia", by: "eleve" }, T(later, 9, 30)), later).some(c => /dit avoir/.test(c.title)), false);
  assert.equal(safety(go, "2027-02-01").some(c => /dit avoir/.test(c.title)), false);
});

test("EL1-07 : la nouvelle la plus récente donne le titre ; « Vu » d'abord pour un feu vert, « Écrire » d'abord pour un « oui »", () => {
  const k = "2027-01-08", top = (/** @type {World} */ w, /** @type {string} */ d, h = 10) => safety(w, d, h).map(c => [c.title, c.actions.find(a => a.primary)?.label]);
  const ok = E.clearHealth(flagged(start(), k), { clientId: "nadia", by: "eleve" }, T(k, 9));
  assert.deepEqual(top(ok, k), [["Nadia dit avoir le feu vert d'un médecin", "Vu avec Nadia"]]);
  // Un autre « oui » le lendemain, qui ne demande pas de médecin : c'est lui, la nouvelle.
  const more = E.answerHealth(ok, { clientId: "nadia", answers: { ...(/** @type {any} */ (E.clientOf(ok, "nadia")).health.answers), os_articulations: true }, words: { os_articulations: "tendinite au coude" } }, T("2027-01-09", 9));
  assert.deepEqual(top(more, "2027-01-09"), [["Nadia a répondu « oui » au questionnaire santé", "Écrire"]]);
  // Samuel a répondu au feu vert, et rien n'est venu : la carte demande la suite, elle ne répète pas la nouvelle.
  const wrote = vu(ok, safety(ok, k)[0].id, k, 10, "repondre", { text: "Super ! Il t'a dit quoi ?" });
  assert.deepEqual(top(wrote, "2027-01-09"), []);
  assert.deepEqual(top(wrote, "2027-01-18"), [["Nadia ne t'a pas encore répondu sur sa santé", "Écrire"]]);
});

/* ================= EL1-18 : « Je suis malade » ================= */

test("EL1-18 : « Je suis malade » : Samuel le voit, avec « Prendre des nouvelles » ; une carte par maladie", () => {
  const mon = "2027-01-04", tue = "2027-01-05", wed = "2027-01-06", ill = (/** @type {World} */ w, /** @type {string} */ k) => cards(w, k).filter(c => c.ref.kind === "malade");
  const sick = E.setSick(start(), { clientId: "nadia", sick: true }, T(mon, 8)), c = ill(sick, mon)[0];
  assert.deepEqual([c?.title, c?.actions.map(a => a.label)], ["Nadia est malade : repos aujourd'hui", ["Prendre des nouvelles", "Vu"]]);
  assert.equal(says(sick, mon), "Nadia est malade : repos aujourd'hui.");
  assert.match(E.draftFor(sick, c, T(mon)), /repose-toi/i);
  const wrote = vu(sick, c.id, mon, 10, "repondre", { text: "Repose-toi bien, Nadia." });
  assert.equal(wrote.messages.at(-1)?.text, "Repose-toi bien, Nadia.");
  // Encore malade le lendemain : Samuel le sait déjà. Pas encore vu : la carte attend, avec le bon jour.
  assert.deepEqual(ill(E.setSick(wrote, { clientId: "nadia", sick: true }, T(tue, 8)), tue), []);
  assert.deepEqual(ill(E.setSick(sick, { clientId: "nadia", sick: true }, T(tue, 8)), tue).map(x => [x.id, x.title]), [[c.id, "Nadia est malade : repos aujourd'hui"]]);
  assert.deepEqual(ill(sick, tue).map(x => x.title), ["Nadia était malade hier"]);
  assert.deepEqual(ill(E.answerRecovery(sick, { clientId: "nadia", answer: "oui" }, T(tue, 8)), tue), [], "ça va mieux");
  assert.deepEqual(ill(sick, wed), []);
  assert.deepEqual(ill(E.setSick(sick, { clientId: "nadia", sick: false }, T(mon, 9)), mon), [], "une erreur se reprend");
});
