// @ts-check
// Les mots d'une urgence, chez le coach (ELV-02, ELV-03, ELV-10) : une phrase qui parle de cœur, de poitrine, de souffle, de malaise
// ou de tête qui tourne (fil, fin de séance, bilan) donne une carte qui le dit et une réponse toute prête qui prend des nouvelles,
// jamais des félicitations ; le bouton rouge dit ce qu'il sait, puis le bon signe. Node:test, sans navigateur.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { careWords } from "../../src/engine/health-week.js";
import { isRecordSet } from "../../src/engine/progression.js";
import { checkVocabulary } from "../../src/ai/safety.js";
import { healthRead, mustCare } from "../../src/ai/health-read.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { addDays, tsAt } from "../../src/lib/dates.js";
import * as C from "../ai/health-corpus.js";
import { fearNews } from "../../src/engine/said.js";

/** @typedef {import("../../src/lib/types.js").World} World */

const TZ = "Europe/Paris", ID = "nadia";
/** @param {string} day @param {number} h @param {number} [m] */
const T = (day, h, m = 0) => tsAt(day, h, m, TZ);
const MON = "2026-12-07", TUE = addDays(MON, 1), SUN = addDays(MON, 6), NEXT = addDays(MON, 7);
/** @param {unknown} s */
const sp = s => String(s).replace(/[\u00a0\u202f]/g, " ");
/** Ce qu'une réponse ne dit jamais à quelqu'un qui vient d'écrire un signe. */
const CHEER = /bravo|bonne question|super (?:semaine|séance)|belle semaine|rien à redire|bien joué|c'est normal|continue comme ça|fais au mieux|sans problème|le travail paie/i;
/** Prendre des nouvelles. */
const NEWS = /Comment tu te sens|ça va mieux|Comment ça va|comment tu vas|Est-ce que je peux t'appeler|Dis-moi quand je peux t'appeler|Tu vas mieux/i;

/** Nadia, avec ou sans coach, trois jours fixes. @param {{ solo?: boolean }} [o] */
function world({ solo = false } = {}) {
  const t = T(addDays(MON, -14), 9);
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.addClient(w, { firstName: "Nadia", level: "complet", timezone: TZ, id: ID, sex: "F", templateId: "tpl-fullbody-debutant" }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  const p = /** @type {any} */ (E.programFor(w, ID));
  w = E.updateProgram(w, { program: { ...p, schedule: { mode: "fixe", days: [1, 3, 5] } } }, t);
  return solo ? { ...w, coach: null } : w;
}
/** Lundi 18 h : la séance commence, une série est notée. @param {World} w */
function train(w) {
  const x = E.startSession(E.syncWorld(w, T(MON, 8)), { clientId: ID }, T(MON, 18));
  const it = /** @type {any} */ (E.todayFor(x, ID, T(MON, 18, 1))).items.find((/** @type {any} */ i) => isRecordSet({ exerciseId: i.exerciseId, reps: 8, kg: 40, pr: true }));
  return E.logSet(x, { clientId: ID, itemId: it.itemId, reps: 8, kg: 40 }, T(MON, 18, 5));
}
/** La même séance, avec un record. @param {World} w @returns {World} */
const best = w => ({ ...w, days: { ...w.days, [ID]: { ...w.days[ID], [MON]: { ...w.days[ID][MON], sessions: /** @type {any} */ (w.days[ID][MON]).sessions.map((/** @type {any} */ l) => ({ ...l, sets: l.sets.map((/** @type {any} */ s) => ({ ...s, pr: true })) })) } } } });
/** @param {World} w */
const logOf = w => /** @type {any} */ (E.daysOf(w, ID)[MON]).sessions[0];
/** @param {World} w @param {string} day */
const alertOf = (w, day = MON) => /** @type {any} */ (E.alertsOf(E.daysOf(w, ID)[day]).slice(-1)[0]);
/** @param {World} w */
const events = w => (w.messages || []).filter(m => m.clientId === ID && m.from === "app" && m.kind === "evenement").map(m => sp(m.text));
/** @param {World} w @param {string} text @param {number} at */
const write = (w, text, at) => E.sendMessage(w, { clientId: ID, from: "eleve", kind: "texte", text }, at);
/** @param {World} w @param {number} now @param {string} [type] */
const cards = (w, now, type) => E.queue(w, now, { all: true }).filter(c => c.clientId === ID && (!type || c.type === type));

/* ═════════════ ELV-10 : un bouton, trois signes ═════════════ */

/** Le bouton rouge pendant la séance de lundi, à 18 h 10. @param {World} [w] */
const press = (w = train(world())) => E.reportAlert(w, { clientId: ID, kind: "signe", logId: logOf(w).id, id: "a_rouge", source: "bouton" }, T(MON, 18, 10));

test("ELV-10 bouton rouge : ni l'élève, ni le fil, ni le coach ne lisent « un malaise » tant que personne n'a dit lequel", () => {
  const w = press();
  assert.equal(alertOf(w).kind, "signe");
  assert.equal(logOf(w).status, "abandonnee");
  assert.equal(logOf(w).stopReason, "signe");
  assert.ok(events(w).some(t => /^Signe grave signalé \(malaise, poitrine ou souffle\) pendant la séance : séance arrêtée\. Alerte transmise à Léa\./.test(t)), events(w).join(" | "));
  assert.ok(!events(w).some(t => /Malaise signalé/.test(t)));
  // La journée : repos, comme pour tout signe grave.
  const plan = /** @type {any} */ (E.todayFor(w, ID, T(MON, 18, 20)));
  assert.equal(plan.agenda.today.alert, true);
  assert.ok(E.clearanceWait(E.clientOf(w, ID), E.daysOf(w, ID)), "le feu vert d'un médecin est attendu, comme pour les autres signes");
  // La carte du coach.
  const card = cards(w, T(MON, 18, 20), "securite")[0];
  assert.equal(sp(card.title), "Nadia a signalé un signe grave (malaise, poitrine ou souffle)");
  assert.match(sp(card.why), /séance arrêtée\. On ne sait pas lequel des trois : demande-lui\./);
  assert.equal(card.ref.ask, true);
  const draft = sp(E.draftFor(w, card, T(MON, 18, 20)));
  assert.match(draft, /un signe grave \(malaise, poitrine ou souffle\)/);
  assert.match(draft, /C'était lequel des trois \?/);
  assert.match(draft, NEWS);
  assert.match(draft, /\b15\b/);
  assert.doesNotMatch(draft, CHEER);
});

test("ELV-10 « C'était quoi ? » : la réponse passe partout, une seule ligne au fil, et se corrige", () => {
  const w = press(), at = T(MON, 18, 30);
  const heart = E.nameAlert(w, { clientId: ID, id: "a_rouge", kind: "coeur" }, at);
  assert.equal(alertOf(heart).kind, "coeur");
  assert.equal(alertOf(heart).namedAt, at);
  assert.equal(logOf(heart).stopReason, "coeur");
  assert.equal(events(heart).filter(t => /précise/.test(t)).join(), "Nadia précise : une douleur à la poitrine.");
  const card = cards(heart, at, "securite")[0];
  assert.equal(sp(card.title), "Nadia a signalé une douleur à la poitrine");
  assert.match(sp(card.why), /séance arrêtée/);
  assert.doesNotMatch(sp(card.why), /lequel/);
  assert.ok(!card.ref.ask);
  const draft = sp(E.draftFor(heart, card, at));
  assert.match(draft, /tu as signalé une douleur à la poitrine/);
  assert.doesNotMatch(draft, /lequel/);
  // Deux fois la même réponse : rien de plus. Corrigée : la ligne du fil est réécrite, jamais doublée.
  assert.equal(E.nameAlert(heart, { clientId: ID, id: "a_rouge", kind: "coeur" }, at + 1000), heart);
  const breath = E.nameAlert(heart, { clientId: ID, id: "a_rouge", kind: "respiration" }, at + 60000);
  assert.equal(events(breath).filter(t => /précise/.test(t)).join(), "Nadia précise : un souffle difficile.");
  assert.equal(logOf(breath).stopReason, "respiration");
  assert.equal(sp(cards(breath, at + 60000, "securite")[0].title), "Nadia a signalé un souffle difficile");
  // « Je ne sais pas » : le coach le lit tel quel, et ne redemande pas la même chose.
  const unsure = E.nameAlert(w, { clientId: ID, id: "a_rouge", kind: "signe" }, at), c2 = cards(unsure, at, "securite")[0];
  assert.equal(events(unsure).filter(t => /ne sait pas/.test(t)).join(), "Nadia ne sait pas dire lequel : malaise, poitrine ou souffle.");
  assert.match(sp(c2.why), /Nadia ne sait pas dire lequel des trois\./);
  assert.ok(!c2.ref.ask);
  assert.doesNotMatch(sp(E.draftFor(unsure, c2, at)), /lequel des trois/);
  assert.equal(E.unnamed(alertOf(unsure)), false);
  assert.equal(E.nameable(alertOf(unsure)), true, "la réponse se corrige encore");
});

test("ELV-10 : préciser ne change que les mots (repos, feu vert, carte, « J'ai appuyé par erreur » qui rend la séance)", () => {
  const w = press(), at = T(MON, 18, 30);
  /** Le feu vert attendu, sans le nom du signe. @param {World} x */
  const wait = x => { const c = /** @type {any} */ (E.clearanceWait(E.clientOf(x, ID), E.daysOf(x, ID))); return { ids: c.ids, id: c.alert.id, date: c.alert.date }; };
  for (const kind of /** @type {const} */ (["malaise", "coeur", "respiration", "signe"])) {
    const n = E.nameAlert(w, { clientId: ID, id: "a_rouge", kind }, at);
    assert.equal(cards(n, at, "securite")[0].id, cards(w, at, "securite")[0].id, "la même carte, pas une deuxième");
    assert.equal(/** @type {any} */ (E.todayFor(n, ID, at)).agenda.today.alert, true, kind);
    assert.deepEqual(wait(n), wait(w), kind);
    const back = E.withdrawAlert(n, { clientId: ID, id: "a_rouge", mistake: true }, at + 60000);
    assert.equal(logOf(back).status, "en_cours", `${kind} : la séance reprend`);
    assert.equal(logOf(back).stopReason, undefined, kind);
    assert.equal(E.activeAlertsOf(E.daysOf(back, ID)[MON]).length, 0, kind);
    assert.equal(E.nameAlert(back, { clientId: ID, id: "a_rouge", kind: "malaise" }, at + 120000), back, "retirée : plus rien à préciser");
  }
});

test("ELV-10 : jamais une alerte écrite, une autre sorte, un autre élève ; les anciennes alertes du bouton se précisent aussi", () => {
  const at = T(MON, 18, 30);
  const text = E.reportAlert(world(), { clientId: ID, kind: "coeur", note: "mal à la poitrine", source: "texte", id: "a_mot" }, at);
  assert.equal(E.nameable(alertOf(text)), false);
  assert.equal(E.nameAlert(text, { clientId: ID, id: "a_mot", kind: "malaise" }, at), text);
  const w = press();
  for (const bad of [{ clientId: ID, id: "a_rouge", kind: "idees_noires" }, { clientId: ID, id: "a_rouge", kind: "autre" }, { clientId: ID, id: "inconnue", kind: "malaise" }, { clientId: "personne", id: "a_rouge", kind: "malaise" }, { clientId: ID, id: "a_rouge" }]) {
    assert.equal(E.nameAlert(w, /** @type {any} */ (bad), at), w, JSON.stringify(bad));
  }
  // Avant ELV-10, le bouton rangeait « malaise » : elle se lit telle quelle, et se corrige.
  const old = E.reportAlert(world(), { clientId: ID, kind: "malaise", source: "bouton", id: "a_avant" }, at);
  assert.equal(sp(cards(old, at, "securite")[0].title), "Nadia a signalé un malaise");
  assert.equal(E.unnamed(alertOf(old)), false, "elle a déjà un nom : rien n'est redemandé");
  assert.equal(sp(cards(E.nameAlert(old, { clientId: ID, id: "a_avant", kind: "coeur" }, at + 1000), at + 1000, "securite")[0].title), "Nadia a signalé une douleur à la poitrine");
  // Sans coach : l'alerte est précisée, sans fil.
  const solo = E.nameAlert(press(train(world({ solo: true }))), { clientId: ID, id: "a_rouge", kind: "respiration" }, at);
  assert.equal(alertOf(solo).kind, "respiration");
  assert.ok(!events(solo).some(t => /précise/.test(t)));
});

test("ELV-10, la même famille : « mon cœur s'est emballé » n'est pas une douleur à la poitrine ; la poitrine et la puce le restent", () => {
  const at = T(MON, 18, 30);
  /** @param {string} note @param {any} [more] */
  const raise = (note, more) => E.reportAlert(train(world()), { clientId: ID, kind: "coeur", note, source: "texte", id: "a_mot", ...more }, at);
  for (const note of ["mon cœur s'est emballé pendant la séance, j'ai eu peur", "j'ai eu des palpitations hier soir", "mon coeur bat super vite alors que je suis assise"]) {
    const w = raise(note);
    assert.equal(alertOf(w).kind, "rythme", note);
    assert.equal(logOf(w).stopReason, "rythme", note);
    assert.ok(events(w).some(t => /^Battements de cœur inhabituels signalés/.test(t)), events(w).join(" | "));
    const card = cards(w, at, "securite")[0], draft = sp(E.draftFor(w, card, at));
    assert.equal(sp(card.title), "Nadia a signalé des battements de cœur inhabituels");
    assert.match(draft, /tu as signalé des battements de cœur inhabituels/);
    assert.match(draft, /\b15\b/);
    assert.doesNotMatch(draft, /poitrine|undefined/);
    // Les mêmes effets qu'une douleur à la poitrine : repos, feu vert, et « Ce n'était pas un signe chez moi » qui la retire.
    assert.equal(/** @type {any} */ (E.todayFor(w, ID, at)).agenda.today.alert, true);
    assert.ok(E.clearanceWait(E.clientOf(w, ID), E.daysOf(w, ID)));
    const back = E.withdrawAlert(w, { clientId: ID, id: "a_mot" }, at + 60000);
    assert.equal(E.activeAlertsOf(E.daysOf(back, ID)[MON]).length, 0, note);
    assert.equal(E.clearanceWait(E.clientOf(back, ID), E.daysOf(back, ID)), null, note);
  }
  for (const note of ["j'ai mal à la poitrine", "ça me serre dans la poitrine et mon cœur s'emballe", "j'ai une pointe au cœur"]) assert.equal(alertOf(raise(note)).kind, "coeur", note);
  // La puce « Poitrine » : c'est la zone qui parle, pas la note.
  assert.equal(alertOf(raise("Douleur dans la poitrine pendant la séance. mon cœur bat vite", { source: undefined })).kind, "coeur");
  assert.equal(alertOf(raise("j'ai fait un malaise", { kind: "malaise" })).kind, "malaise");
});

/* ═════════════ ELV-02 : les messages du fil ═════════════ */

test("ELV-02 : chaque phrase du corpus qui parle d'un signe donne une réponse qui prend des nouvelles, jamais « Bonne question »", () => {
  const base = world(), at = T(TUE, 9), now = T(TUE, 9, 30);
  const said = [...Object.values(C.GRAVE).flat(), ...C.TETE, ...C.TETE_PASSEE, ...C.DOUTE];
  for (const t of said) {
    const w = write(base, t, at), q = cards(w, now, "question")[0];
    assert.ok(q, t);
    assert.equal(q.ref.care, true, `${t} : le copilote n'écrit pas ici`);
    assert.match(sp(q.why), /Prends d'abord de ses nouvelles\./, t);
    const d = sp(E.draftFor(w, q, now));
    assert.match(d, NEWS, `${t} → ${d}`);
    assert.match(d, /\b15\b|3114/, `${t} → ${d}`);
    assert.doesNotMatch(d, CHEER, `${t} → ${d}`);
    assert.deepEqual(checkVocabulary(d).found, [], d);
  }
});

test("ELV-02 : « c'est normal d'être essoufflée au cardio ? » : une vraie réponse, ce qui doit alerter, jamais « c'est normal »", () => {
  const base = world(), at = T(TUE, 9), now = T(TUE, 9, 30);
  for (const t of C.EFFORT) {
    const w = write(base, t, at), q = cards(w, now, "question")[0], d = sp(E.draftFor(w, q, now));
    assert.equal(q.ref.care, true, t);
    assert.match(d, /À l'effort/, `${t} → ${d}`);
    assert.match(d, /appelle le 15/, d);
    assert.doesNotMatch(d, CHEER, `${t} → ${d}`);
    assert.deepEqual(checkVocabulary(d).found, [], d);
    // Rien n'est arrivé : ni jour de repos, ni feu vert à demander.
    assert.equal(cards(w, now, "securite").length, 0, t);
  }
});

test("ELV-02 : rien à signaler (« ça me serre le cœur de partir ») : ni nouvelles à prendre, ni 15", () => {
  const base = world(), at = T(TUE, 9), now = T(TUE, 9, 30);
  for (const t of C.RIEN) {
    const w = write(base, t, at), q = cards(w, now, "question")[0];
    if (!q) continue; // un simple « pas de souci » n'attend pas de réponse
    const grief = mustCare(healthRead(t));
    assert.equal(!!q.ref.care, grief, t);
    assert.doesNotMatch(sp(q.why), /Prends d'abord de ses nouvelles/, t);
    const r = healthRead(t);
    if (r && r.kind === "gene" && r.zone === "tete") { assert.match(sp(E.draftFor(w, q, now)), /Repos au calme[^]*si c'est venu d'un coup[^]* appelle le 15|mal de tête[^]* ta maternité tout de suite, ou le 15|repose-toi d'abord[^]*professionnel de santé/i, t); continue; } // un mal de tête : du repos, et ce qui doit alerter
    assert.doesNotMatch(sp(E.draftFor(w, q, now)), /\b15\b|3114/, t);
  }
});

test("ELV-02 : un malaise caché sous d'autres messages est cité et répondu d'abord ; le reste est dit lu", () => {
  let w = write(world(), "j'ai la tête qui tourne depuis ce matin", T(TUE, 9));
  w = write(w, "sinon je peux décaler la séance de demain à jeudi ?", T(TUE, 9, 5));
  const now = T(TUE, 9, 30), q = cards(w, now, "question")[0], d = sp(E.draftFor(w, q, now));
  assert.match(sp(q.why), /« j'ai la tête qui tourne depuis ce matin »/);
  assert.match(d, NEWS);
  assert.match(d, /J'ai bien lu le reste, on en parle juste après\.$/);
  assert.doesNotMatch(d, /décale ta séance|sans problème/);
  // Un simple « merci » à la suite : rien d'autre à dire.
  const ack = write(write(world(), "j'ai la tête qui tourne depuis ce matin", T(TUE, 9)), "merci !", T(TUE, 9, 5));
  assert.doesNotMatch(sp(E.draftFor(ack, cards(ack, now, "question")[0], now)), /le reste/);
  // Idées noires : rien d'autre dans la réponse.
  const dark = write(write(world(), "j'en peux plus, j'ai envie d'en finir", T(TUE, 9)), "je peux décaler ?", T(TUE, 9, 5));
  const dd = sp(E.draftFor(dark, cards(dark, now, "question")[0], now));
  assert.match(dd, /3114/);
  assert.doesNotMatch(dd, /le reste|séance/);
});

test("ELV-02 : une peur s'écoute, un proche qui va mal ou un deuil aussi ; une question de jour garde sa réponse", () => {
  const now = T(TUE, 9, 30);
  /** @param {string} t */
  const reply = t => { const w = write(world(), t, T(TUE, 9)); return sp(E.draftFor(w, cards(w, now, "question")[0], now)); };
  assert.match(reply("j'ai peur de faire un malaise pendant la séance"), /déjà arrivé/);
  assert.match(reply("j'ai peur de mal faire les squats"), /« Comment faire \? » te montre chaque geste|dis-moi quel exercice t'inquiète/);
  assert.doesNotMatch(reply("j'ai peur de mal faire les squats"), /gêne|rien qui fait mal|Bonne question/);
  assert.match(reply("ma mère a fait un malaise hier, je suis à l'hôpital"), /de votre côté|Je pense à vous/);
  assert.match(reply("mon père est décédé"), /de tout cœur avec toi|Toutes mes pensées/);
  assert.match(reply("ma mère est à l'hôpital, je peux décaler ?"), /de tout cœur avec toi|Toutes mes pensées/);
  assert.match(reply("je peux décaler la séance de demain à jeudi ?"), /jeudi/);
  assert.match(reply("gros stress au boulot, je peux changer de jour ?"), /quel jour t'arrange/i);
  assert.match(reply("j'ai mal au genou depuis hier"), /fait mal|gêne/);
});

test("RC1-37 : ce qui fait peur est dans le message : on y répond, on ne le redemande pas", () => {
  const again = /Qu'est-ce qui te fait le plus peur|ce qui t'inquiète le plus/;
  for (const [text, re] of /** @type {[string, RegExp][]} */ ([
    ["j'ai peur de me faire mal au dos", /déjà eu mal au dos \?|tu passes l'exercice/], ["J’AI PEUR DE ME FAIRE MAL AU GENOU", /aux genoux \?|tu passes l'exercice/], ["j'ai trop peur de me blesser", /déjà fait mal \?|tu passes l'exercice/],
    ["j'ai peur de mal faire", /Comment faire|quel exercice t'inquiète/], ["j'ai peur de faire n'importe quoi avec les machines", /Comment faire|quel exercice t'inquiète/],
    ["j'ai peur du regard des autres à la salle", /heure plus calme|coin calme/], ["j'ai peur qu'on se moque de moi", /heure plus calme|coin calme/],
    ["j'ai peur de ne pas y arriver", /premier coup|à moitié compte/], ["j'ai peur de te décevoir", /premier coup|à moitié compte/],
  ])) for (const said of fearNews("Nadia", text)) {
    assert.match(said, re, text);
    assert.doesNotMatch(said, again, text);
    assert.ok(said.includes("Nadia") && said.length < 260 && !/[!?]\s*[a-zà-ÿ]/.test(said.replace(/« [^»]* »/g, "")), said);
  }
  // Rien de précis : on demande, comme avant.
  for (const text of ["j'ai peur", "", "ça m'angoisse"]) for (const said of fearNews("Nadia", text)) assert.match(said, again, text);
  // Son coach est à côté : le bouton de sa séance n'est pas la réponse.
  assert.match(fearNews("Nadia", "j'ai peur de mal faire", false)[0], /On fait chaque geste ensemble/);
});

test("ELV-02 : après un message qui parle d'un signe, la relance prend des nouvelles (jamais « ta séance t'attend »)", () => {
  const w = write(world(), "j'ai la tête qui tourne depuis ce matin", T(MON, 9));
  const read = E.sendMessage(w, { clientId: ID, from: "coach", kind: "texte", text: "Repose-toi" }, T(MON, 10));
  const now = T(addDays(MON, 9), 9), c = cards(read, now, "decrochage")[0];
  assert.ok(c, "silence depuis neuf jours");
  assert.equal(c.ref.care, true);
  assert.doesNotMatch(sp(E.draftFor(read, c, now)), CHEER);
});

/* ═════════════ ELV-03 : la fin de séance ═════════════ */

const DIZZY = "J'ai eu la tête qui tourne à la fin et envie de vomir, je me sens pas bien";

test("ELV-03 : un mot de fin qui parle d'un signe : ni bravo, ni « Record » ; la carte dit de prendre des nouvelles", () => {
  const now = T(MON, 19), clean = best(E.finishSession(train(world()), { clientId: ID, rpe: 8, note: "Top séance" }, T(MON, 18, 40)));
  assert.equal(cards(clean, now, "bravo").length, 1, "sans signe : le bravo est là");
  const label = (/** @type {World} */ x) => E.clientState({ ...x, checkins: [] }, ID, now)?.label; // le bilan de la semaine d'avant à part
  assert.equal(label(clean), "Record");
  const w = best(E.finishSession(train(world()), { clientId: ID, rpe: 8, note: DIZZY }, T(MON, 18, 40)));
  assert.equal(cards(w, now, "bravo").length, 0);
  assert.notEqual(label(w), "Record");
  const q = cards(w, now, "question")[0];
  assert.ok(q && q.ref.care, "le mot de fin attend une réponse");
  assert.match(sp(E.draftFor(w, q, now)), NEWS);
  // Répondu : toujours pas de bravo pour cette séance-là.
  const back = E.sendMessage(w, { clientId: ID, from: "coach", kind: "texte", text: "Comment ça va ?" }, now + 60000);
  assert.equal(cards(back, now + 120000, "bravo").length, 0);
  assert.notEqual(E.clientState({ ...back, checkins: [] }, ID, now + 120000)?.label, "Record");
  // Alerte du bouton pendant la séance : pas de bravo non plus.
  assert.equal(cards(best(press()), now, "bravo").length, 0);
});

test("ELV-03 : prévenu depuis la conduite, le coach lit ce que l'app a vraiment montré (jamais « l'écran des secours s'est affiché »)", () => {
  const now = T(MON, 19), w = E.finishSession(train(world()), { clientId: ID, rpe: 8, note: DIZZY }, T(MON, 18, 40));
  /** @param {any} a */
  const why = a => sp(cards(E.reportAlert(w, { clientId: ID, id: "a_dit", ...a }, now), now, "securite")[0].why);
  const told = why({ kind: "malaise", note: DIZZY, source: "texte" });
  assert.match(told, /Son app lui a dit quoi faire, et quand appeler le 15\. Prends des nouvelles maintenant/);
  assert.doesNotMatch(told, /écran des secours/);
  // Un signe grave, écrit ou au bouton, avec ou sans mots : l'écran s'est bien affiché.
  for (const a of [{ kind: "coeur", note: "mal à la poitrine", source: "texte" }, { kind: "malaise", note: "je suis tombée dans les pommes", source: "texte" }, { kind: "malaise", note: "ma mère a fait un malaise", source: "texte" },
    { kind: "signe", source: "bouton" }, { kind: "signe", note: "la tête qui tourne", source: "bouton" }, { kind: "malaise" }]) assert.match(why(a), /L'écran des secours \(15, 112\) s'est affiché/, JSON.stringify(a));
});

test("ELV-03 : la note du coach en présentiel n'est pas un mot de l'élève", () => {
  const w = E.logSessionForClient(E.syncWorld(world(), T(MON, 8)), { clientId: ID, date: MON, note: "Nadia a eu la tête qui tourne à la fin" }, T(MON, 19));
  const log = logOf(w);
  assert.equal(log.by, "coach");
  assert.deepEqual(E.sessionWords(w, ID, log), []);
  assert.equal(E.noCheer(w, /** @type {any} */ (E.clientOf(w, ID)), MON), false);
});

test("ELV-02 : la note d'une douleur qui parle aussi d'un signe : ses mots en tête de carte, des nouvelles d'abord, pas de bravo", () => {
  const now = T(MON, 19), hurt = (/** @type {string} */ note) => E.finishSession(E.reportPain(best(train(world())), { clientId: ID, zone: "genou", score: 4, note }, T(MON, 18, 10)), { clientId: ID, rpe: 6 }, T(MON, 18, 40));
  for (const note of ["ca me lance et j'ai la tete qui tourne", "ça tire, et j'ai eu envie de vomir", "mal au genou et des palpitations"]) {
    const w = hurt(note), c = cards(w, now, "securite")[0], text = sp(E.draftFor(w, c, now));
    assert.equal(c.ref.kind, "douleur");
    assert.equal(c.ref.care, true, note);
    assert.ok(sp(c.why).startsWith(`Nadia précise : « ${note} ».`), sp(c.why));
    assert.match(text, NEWS, text);
    assert.match(text, /Et pour le genou, rien qui fait mal d'ici là\.$/);
    assert.doesNotMatch(text, /Bien reçu pour|Écoute tes sensations/);
    assert.doesNotMatch(text, CHEER);
    assert.ok(E.noCheer(w, /** @type {any} */ (E.clientOf(w, ID)), MON));
    assert.deepEqual(cards(w, now, "bravo"), [], "aucun bravo à côté");
  }
  // Une note qui ne parle que du genou : la carte, la réponse et le bravo d'avant.
  const w = hurt("depuis hier, en montant les escaliers"), c = cards(w, now, "securite")[0];
  assert.equal(c.ref.care, undefined);
  assert.match(sp(c.why), /^Douleur signalée .* Nadia précise : « depuis hier, en montant les escaliers »\.$/);
  assert.match(sp(E.draftFor(w, c, now)), /genou/);
  assert.doesNotMatch(sp(E.draftFor(w, c, now)), /appelle le 15/);
  assert.equal(E.noCheer(w, /** @type {any} */ (E.clientOf(w, ID)), MON), false);
  assert.equal(cards(w, now, "bravo").length, 1);
});

/* ═════════════ ELV-03 : le bilan de la semaine ═════════════ */

/** Le bilan de la semaine, rempli le lundi d'après. @param {{ win?: string, hard?: string }} answers @param {World} [w] */
function bilan(answers, w = E.finishSession(train(world()), { clientId: ID, rpe: 7 }, T(MON, 18, 40))) {
  const x = E.submitCheckin(E.syncWorld(w, T(NEXT, 8)), { clientId: ID, answers: { energy: 4, hunger: 3, stress: 2, sleep: 4, ...answers } }, T(NEXT, 9));
  const chk = /** @type {any} */ (E.freshCheckin(x, /** @type {any} */ (x.checkins.find(c => c.clientId === ID && c.week === MON)), T(NEXT, 10)));
  assert.ok(chk.answers, "bilan reçu");
  return { w: x, chk };
}
/** @param {World} w @param {any} chk @param {number} now */
const reply = (w, chk, now) => sp(E.draftFor(w, /** @type {any} */ ({ type: "bilan", clientId: ID, ref: { checkinId: chk.id } }), now));

test("ELV-03 bilan : « la tête qui tourne deux fois » : des nouvelles d'abord, ni chiffres ni « Super semaine »", () => {
  const now = T(NEXT, 10);
  for (const hard of ["J'ai eu la tête qui tourne deux fois et je me suis sentie mal pendant les squats", "Des vertiges et envie de vomir après les deux séances", "mon cœur s'est emballé mercredi", ...C.DOUTE.slice(0, 6)]) {
    const { w, chk } = bilan({ win: "J'ai tenu mes séances", hard });
    const card = cards(w, now, "bilan")[0];
    assert.match(sp(card.why), /Ses réponses parlent de sa santé : à lire d'abord\./, hard);
    assert.equal(card.ref.care, true);
    const care = E.checkinCare(chk);
    assert.equal(care?.kind, "dit", hard);
    const n = E.careNotice(/** @type {any} */ (care), /** @type {any} */ (E.clientOf(w, ID)), E.daysOf(w, ID), NEXT);
    assert.match(sp(n.text), /Prends de ses nouvelles avant de parler du reste/);
    assert.ok(sp(n.text).includes(hard.slice(0, 40)), "avec ses mots");
    const d = reply(w, chk, now);
    assert.match(d, NEWS, `${hard} → ${d}`);
    assert.match(d, /\b15\b/, d);
    // Ses mots à elle, cités entre guillemets (« c'est normal de… ? »), ne sont pas ceux du coach.
    assert.doesNotMatch(d.replace(/«[^»]*»/g, "«…»"), CHEER, `${hard} → ${d}`);
    assert.doesNotMatch(d, /séances? sur|on ne force pas dessus|Rien ne change/, d);
  }
});

test("ELV-03 bilan : un signe glissé dans « Une victoire » n'est jamais félicité", () => {
  const now = T(NEXT, 10), { w, chk } = bilan({ win: "J'ai fini malgré la tête qui tourne", hard: "" }), d = reply(w, chk, now);
  assert.equal(E.checkinCare(chk)?.kind, "dit");
  assert.match(d, NEWS);
  assert.doesNotMatch(d, CHEER);
});

test("ELV-03 bilan : idées noires avant un malaise signalé ; un proche ou un deuil : rien d'autre dans la réponse", () => {
  const now = T(NEXT, 10);
  const dark = bilan({ hard: "j'ai plus envie de vivre" }, press());
  assert.equal(E.checkinCare(dark.chk)?.kind, "dit", "écrites dans le bilan, elles passent avant l'alerte de lundi");
  assert.match(reply(dark.w, dark.chk, now), /3114/);
  const known = bilan({ hard: "la tête qui tourne lundi" }, press());
  assert.equal(E.checkinCare(known.chk)?.kind, "alerte", "le signe signalé garde sa phrase, avec son jour");
  assert.match(reply(known.w, known.chk, now), /un signe grave \(malaise, poitrine ou souffle\)/);
  for (const [hard, re] of /** @type {[string, RegExp][]} */ ([["ma mère a fait un malaise, semaine compliquée", /de votre côté|Je pense à vous/], ["mon père est décédé mardi", /de tout cœur avec toi|Toutes mes pensées/]])) {
    const { w, chk } = bilan({ hard }), d = reply(w, chk, now);
    assert.match(d, re, d);
    assert.doesNotMatch(d, /séances? sur|bravo|semaine :/i, d);
    assert.ok(!cards(w, now, "bilan")[0].ref.care, "pas un signe de l'élève : la carte ne l'annonce pas en premier");
  }
});

test("ELV-03 bilan : une crainte, une difficulté ou un mauvais sommeil gardent une réponse à leur taille", () => {
  const now = T(NEXT, 10);
  const say = (/** @type {string} */ hard) => { const { w, chk } = bilan({ hard }); assert.equal(E.checkinCare(chk), null, hard); return reply(w, chk, now); };
  const fear = say("j'ai peur de faire un malaise en séance");
  assert.match(fear, /déjà arrivé|avant ta prochaine séance/);
  assert.match(say("c'est normal d'être aussi essoufflée pendant le cardio ?"), /l'effort.*\b15\b/i);
  assert.doesNotMatch(fear, /^(?:Bravo|Super|Belle|Rien)/);
  assert.doesNotMatch(say("J'ai eu du mal à me motiver"), /on ne force pas|sans douleur/);
  assert.doesNotMatch(say("j'ai peur de mal faire les squats"), /on ne force pas|sans douleur/);
  assert.match(say("mal dormi toute la semaine"), /soir|nuit/);
  assert.match(say("Le genou a tiré sur les fentes"), /douleur|force|genou/);
});

test("careWords : chaque lecture du bilan a une phrase entière, sans « undefined » ni mot interdit", () => {
  const w = world(), c = /** @type {any} */ (E.clientOf(w, ID));
  for (const t of [...Object.values(C.GRAVE).flat(), ...C.TETE, ...C.TETE_PASSEE, ...C.DOUTE, ...C.PROCHE]) for (const odd of [false, true]) {
    const care = E.checkinCare(/** @type {any} */ ({ answers: { hard: t } }));
    assert.ok(care, t);
    const s = sp(careWords(care, c, {}, SUN, odd)).replace(/« [^»]* »/, "« »"); // ses mots à part
    assert.ok(s.length > 40 && !/undefined|null|\.\.|  /.test(s), s);
    assert.deepEqual(checkVocabulary(s).found, [], s);
  }
});

test("La réponse prête lit la phrase, pas un mot : « plus mal », « le dos au squat », « j'ai mal choisi » ne sont pas une gêne ; une attente s'excuse ; une torsion se met au repos", () => {
  const w = world(), at = T(TUE, 10);
  /** @param {string} text */
  const both = text => {
    const x = E.sendMessage(w, { clientId: ID, from: "eleve", kind: "texte", text }, at), card = E.queue(x, at + 60000).find(c => c.type === "question" && c.clientId === ID);
    assert.ok(card, `pas de carte : ${text}`);
    // Deux tournures : tirées selon l'identifiant de la carte et le jour ; on en relit plusieurs jours de suite.
    return [0, 1, 2, 3, 4].map(d => sp(E.draftFor(x, /** @type {any} */ (card), at + d * 86400000 + 60000)));
  };
  /** @param {string} t @param {RegExp|null} yes @param {RegExp} [no] */
  const say = (t, yes, no) => { for (const r of both(t)) { if (yes) assert.match(r, yes, `${t} → ${r}`); if (no) assert.doesNotMatch(r, no, `${t} → ${r}`); assert.ok(checkVocabulary(r).ok, r); assert.doesNotMatch(r, /undefined|null|\s{2,}| \./, r); } };
  for (const t of ["je n'ai plus mal au genou", "mon dos va mieux, je peux reprendre le squat ?", "la douleur a disparu"]) say(t, /Bonne nouvelle|Tant mieux/, /gêne|Bonne question/);
  for (const t of ["aucune douleur aujourd'hui, tout va bien", "j'ai travaillé la poitrine et le dos", "les genoux peuvent dépasser les pieds au squat ?", "j'ai mal choisi mes horaires, je peux changer ?", "mal à la poitrine ? non, tout va bien"]) say(t, null, /gêne|où tu as mal|rien qui fait mal|fait mal/);
  for (const t of ["pourquoi tu m'as pas répondu ?", "toujours pas de réponse de ta part", "tu as vu mon message ?", "j'attends ta réponse depuis hier"]) say(t, /[Pp]ardon pour l'attente/, /Bonne question/);
  say("tu m'as pas répondu et j'ai mal au genou", /^Pardon pour l'attente, Nadia\. Pour ta gêne au genou/);
  // La zone par son nom, et « dis-moi où » seulement si elle ne l'a pas dit.
  say("j'ai mal au genou", /gêne au genou/, /où et quand|où tu as mal/);
  say("je me suis tordu la cheville", /ta cheville au repos|Repos pour ta cheville/, /mouvements sans douleur/);
  say("je me suis tordu la cheville", /fais-toi examiner aujourd'hui|va te faire examiner aujourd'hui/);
  say("mon genou a doublé de volume", /se montre à un médecin aujourd'hui/);
  say("je me suis luxé l'épaule il y a 10 ans, elle tire un peu", /gêne à l'épaule/, /aujourd'hui/);
  say("j'ai des fourmis dans les mains pendant le développé", /change de position/, /ça fait mal|gêne/);
});
