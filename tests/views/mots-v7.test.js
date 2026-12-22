// @ts-check
// Les mots d'une urgence, sur les écrans (ELV-02, ELV-03, ELV-10) : ce qu'une séance laisse en mots, le modèle du coach qui reste
// proposé quand il prend des nouvelles, les bilans à lire d'abord, « C'était quoi ? » et le double toucher. Sans navigateur.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";
import { sessionSaid } from "../../src/views/student/health-said.js";
import { SIGNS } from "../../src/views/student/which-sign.js";
import { twice } from "../../src/views/student/echo.js";
import { alertView } from "../../src/views/student/session-plan.js";
import { raiseSaid } from "../../src/views/student/danger-ask.js";
import { aiForCard, takesNews, isWorry } from "../../src/views/coach/queue-reply.js";
import { checkinOrder } from "../../src/views/coach/queue-logic.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Card} Card */
const ID = "alex", MON = "2026-12-07";
/** @param {number} h @param {number} [m] */
const T = (h, m = 0) => tsAt(MON, h, m, "Europe/Paris");
const read = (/** @type {string} */ p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

/** Alex, une séance commencée lundi à 18 h. */
function world() {
  const t = tsAt("2026-11-30", 9, 0, "Europe/Paris");
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: ID } };
  w = E.addClient(w, { firstName: "Alex", level: "complet", timezone: "Europe/Paris", id: ID, templateId: "tpl-fullbody-debutant" }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  const p = /** @type {any} */ (E.programFor(w, ID));
  w = E.updateProgram(w, { program: { ...p, schedule: { mode: "fixe", days: [1, 3, 5] } } }, t);
  w = E.startSession(E.syncWorld(w, T(8)), { clientId: ID }, T(18));
  const it = /** @type {any} */ (E.todayFor(w, ID, T(18, 1))).items[0];
  return E.logSet(w, { clientId: ID, itemId: it.itemId, reps: 8 }, T(18, 5));
}
/** @param {World} w */
const logOf = w => /** @type {any} */ (E.daysOf(w, ID)[MON]).sessions[0];

test("ELV-03 sessionSaid : le mot de fin, rattaché à sa séance et à son message ; rien pour une séance sans mot", () => {
  const w = E.finishSession(world(), { clientId: ID, rpe: 8, note: "J'ai eu la tête qui tourne à la fin" }, T(18, 40));
  const said = sessionSaid(w, ID, logOf(w));
  assert.ok(said);
  assert.deepEqual(said.read, { kind: "alerte", malaise: true, past: true });
  assert.equal(said.link.logId, logOf(w).id);
  const msg = (w.messages || []).find(m => m.id === said.link.msgId);
  assert.ok(msg && msg.from === "eleve" && /tête qui tourne/.test(String(msg.text)), "l'alerte se rattache au message déjà parti");
  assert.equal(sessionSaid(E.finishSession(world(), { clientId: ID, rpe: 8, note: "Nickel" }, T(18, 40)), ID, null), null);
  const calm = E.finishSession(world(), { clientId: ID, rpe: 8, note: "J'ai le cœur qui bat plus vite pendant le cardio, top" }, T(18, 40));
  assert.equal(sessionSaid(calm, ID, logOf(calm)), null);
});

test("ELV-10 « C'était quoi ? » : les trois signes du bouton rouge, et « Je ne sais pas » ; les mêmes effets pour tous", () => {
  assert.deepEqual(SIGNS.map(s => s.kind), ["malaise", "coeur", "respiration", "signe"]);
  // Le bouton de la feuille « J'ai mal » : mêmes mots, et une alerte « signe » (jamais « malaise » d'office).
  const sheet = read("src/views/student/session-sheets.js"), day = read("src/views/student/readiness.js");
  assert.match(sheet, /malaise, douleur dans la poitrine, souffle anormal/);
  assert.match(sheet, /raise\("signe", "autre", undefined, "bouton"\)/);
  for (const src of [sheet, day]) assert.doesNotMatch(src, /raise\("malaise", "malaise", undefined, "bouton"\)/);
  for (const s of SIGNS) {
    const v = alertView({ kind: s.kind, stopped: true, why: "Séance arrêtée : prends soin de toi." });
    assert.equal(v.title, "Séance arrêtée");
    assert.equal(v.screen, "autre", "l'écran du 15, pareil pour les trois");
  }
});

test("ELV-02 côté coach : le modèle qui prend des nouvelles reste proposé, et le copilote n'écrit pas", () => {
  const card = (/** @type {string} */ type, /** @type {any} */ ref) => /** @type {Card} */ (/** @type {any} */ ({ id: "c", type, clientId: ID, ref }));
  const news = [card("question", { care: true }), card("securite", { kind: "alerte", alertKind: "signe" }), card("decrochage", { care: true })];
  for (const c of news) { assert.equal(takesNews(c), true, c.type); assert.equal(aiForCard(c), false, c.type); }
  for (const c of [card("question", {}), card("securite", { kind: "sante" }), card("bravo", { kind: "record" }), null, undefined]) assert.equal(takesNews(/** @type {any} */ (c)), false);
  assert.equal(aiForCard(card("question", {})), true, "une question ordinaire garde le copilote");
});

test("ELV-02 côté coach : « À lire d'abord » lit comme l'élève", () => {
  for (const t of ["j'ai la tête qui tourne depuis ce matin", "mon cœur s'est emballé", "jai vomi apres la seance", "je suis très vite essoufflée", "mon père est décédé", "J'ai un peu mal au genou depuis hier", "J'attends ta réponse avant de commencer"]) assert.ok(isWorry(t), t);
  for (const t of ["Pas mal du tout cette séance !", "Je peux décaler à jeudi ?", "je suis tombée sur une super recette", "ça me fait chaud au cœur ton message"]) assert.ok(!isWorry(t), t);
});

test("ELV-03 parcours des bilans : après la sécurité, ceux dont une réponse parle de santé, puis le décrochage", () => {
  const chk = (/** @type {string} */ id, /** @type {string} */ clientId) => /** @type {any} */ ({ id, clientId });
  const list = [chk("k1", "a"), chk("k2", "b"), chk("k3", "c"), chk("k4", "d")];
  const cards = /** @type {any[]} */ ([{ type: "decrochage", clientId: "b" }, { type: "securite", clientId: "d" }, { type: "bilan", clientId: "c", ref: { checkinId: "k3", care: true } }]);
  assert.deepEqual(checkinOrder(list, cards), ["k4", "k3", "k2", "k1"]);
  // Une seule carte pour plusieurs bilans : elle dit lesquels.
  const grouped = /** @type {any[]} */ ([{ type: "decrochage", clientId: "b" }, { type: "bilan", clientId: "a", ref: { checkinIds: ["k1", "k2", "k3", "k4"], careIds: ["k3"] } }]);
  assert.deepEqual(checkinOrder(list, grouped), ["k3", "k2", "k1", "k4"]);
  assert.deepEqual(checkinOrder(list, grouped, "k1")[0], "k1", "le lien direct passe devant");
});

test("double toucher : le second, au même endroit et moins de 600 ms après, ne touche pas la carte qui vient d'apparaître", () => {
  const p = (/** @type {number} */ x, /** @type {number} */ at) => ({ x, y: 300, at });
  assert.equal(twice(p(100, 0), p(102, 60)), true);
  assert.equal(twice(p(100, 0), p(102, 300)), true);
  assert.equal(twice(p(100, 0), p(102, 900)), false, "un geste posé");
  assert.equal(twice(p(100, 0), p(300, 120)), false, "un autre endroit");
  assert.equal(twice(null, p(100, 0)), false);
});

test("un seul lecteur : aucun écran de l'élève ne s'arrête au signe grave (detectDanger seul oubliait la tête qui tourne)", () => {
  const dir = new URL("../../src/views/student/", import.meta.url);
  const direct = readdirSync(dir).filter(f => f.endsWith(".js") && /import \{[^}]*\b(?:detectDanger|detectDangerIn|readSigns)\b[^}]*\} from/.test(readFileSync(new URL(f, dir), "utf8")));
  // Les deux écrans qui appellent l'IA gardent ce contrôle AVANT l'appel, en plus de la lecture commune.
  assert.deepEqual(direct.sort(), ["assistant.js", "dictation.js"]);
  // Chaque écran qui a un champ libre passe par la lecture commune, directement ou par une de ses pièces.
  for (const f of ["thread-composer.js", "dictation.js", "assistant.js", "session-end.js", "session-sheets.js", "weekly.js", "health.js", "pains-field.js", "readiness.js", "reach-sheet.js", "today-parts.js", "past-day.js"]) {
    const src = readFileSync(new URL(f, dir), "utf8");
    assert.match(src, /health-read\.js|health-said\.js|fallback\.js/, f);
  }
  assert.equal(typeof raiseSaid, "function");
});
