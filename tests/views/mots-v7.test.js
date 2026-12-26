// @ts-check
// Les mots d'une urgence, sur les écrans (ELV-02, ELV-03, ELV-10) : ce qu'une séance laisse en mots, le modèle du coach qui reste
// proposé quand il prend des nouvelles, les bilans à lire d'abord, « C'était quoi ? » et le double toucher ; les vraies cartes,
// rendues sans navigateur (tests/rendu.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import * as E from "../../src/engine/index.js";
import { demoCoach, simulate } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";
import { html } from "../../src/lib/html.js";
import { store } from "../../src/lib/store.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { Screen } from "../../src/ui/screen.js";
import { sessionSaid, saidDone, HealthSaid, SaidToday } from "../../src/views/student/health-said.js";
import { Congrats } from "../../src/views/student/session-end.js";
import { SIGNS, WhichSign } from "../../src/views/student/which-sign.js";
import { twice } from "../../src/views/student/echo.js";
import { alertView } from "../../src/views/student/session-plan.js";
import { raiseSaid } from "../../src/views/student/danger-ask.js";
import { aiForCard, takesNews, isWorry } from "../../src/views/coach/queue-reply.js";
import { checkinOrder, careBilans, careLine } from "../../src/views/coach/queue-logic.js";

import { healthRead } from "../../src/ai/health-read.js";
import { rendu } from "../rendu.js";
import * as C from "../ai/health-corpus.js";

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
  // Le bandeau d'accueil le dit avant d'ouvrir : qui, ou combien.
  assert.deepEqual([...careBilans(cards)], ["k3"]);
  assert.deepEqual([...careBilans(grouped)], ["k3"]);
  assert.deepEqual([...careBilans(/** @type {any} */ ([{ type: "bilan", clientId: "a", ref: { checkinId: "k1" } }, { type: "question", clientId: "b", ref: { care: true } }]))], []);
  assert.equal(careLine([]), "");
  assert.equal(careLine(["Julie"]), "Julie parle de sa santé : à lire d'abord");
  assert.equal(careLine(["Julie", "Martine"]), "2 parlent de leur santé : à lire d'abord");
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
  // Aucun, même devant l'IA : `healthRead` sait en plus si l'élève est enceinte (« je saigne depuis ce matin »), `detectDanger` non.
  assert.deepEqual(direct, []);
  // Chaque écran qui a un champ libre passe par la lecture commune, directement ou par une de ses pièces.
  for (const f of ["thread-composer.js", "dictation.js", "assistant.js", "session-end.js", "session-sheets.js", "weekly.js", "health.js", "pains-field.js", "readiness.js", "reach-sheet.js", "meal-add.js", "meal-edit.js", "past-day.js", "../shared/habits-edit.js"]) {
    const src = readFileSync(new URL(f, dir), "utf8");
    assert.match(src, /health-read\.js|health-said\.js|fallback\.js/, f);
  }
});

/* ═════════════ Les vraies cartes ═════════════ */

const JULIE = "julie";
/** Le monde de démo du jour, avec Julie sur ce téléphone. @param {(w: World) => World} [change] */
async function onPhone(change = x => x) {
  const now = Date.now(), w = E.syncWorld(simulate({ seed: 7, now }), now);
  await store.init({ ...change(w), ns: "test", me: { clientId: JULIE } }).catch(() => {});
}
const me = () => /** @type {any} */ (E.clientOf(store.get(), JULIE));
const active = () => E.activeAlertsOf(E.daysOf(store.get(), JULIE)[E.todayOf(me(), Date.now())]);
/** La mémoire de ce téléphone, le temps d'un test. @returns {{ kept: Record<string, string>, back: () => void }} */
function phoneStorage() {
  /** @type {Record<string, string>} */
  const kept = {}, was = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (/** @type {string} */ k) => (k in kept ? kept[k] : null), setItem: (/** @type {string} */ k, /** @type {string} */ v) => { kept[k] = String(v); }, removeItem: (/** @type {string} */ k) => { delete kept[k]; } } });
  return { kept, back: () => { if (was) Object.defineProperty(globalThis, "localStorage", was); else delete (/** @type {any} */ (globalThis).localStorage); } };
}
/** La carte sous un champ. @param {string} text @param {any} [props] */
const card = (text, props = {}) => rendu(() => html`<${MemoryNav} start="/eleve"><${Screen}><${HealthSaid} me=${me()} text=${text} ...${props} /><//><//>`);
const buttons = (/** @type {ReturnType<typeof rendu>} */ v) => v.nodes(n => n.type === "button").map(n => n.text.trim());

test("la carte d'un mot d'alerte : quoi faire, le 15, « Prévenir Léa » ; l'alerte part avec ses mots, une seule fois", async () => {
  await onPhone();
  const text = "J'ai eu la tête qui tourne à la fin et envie de vomir, je me sens pas bien", v = card(text), before = active().length;
  assert.match(v.text(), /D'abord, prends soin de toi/);
  assert.match(v.text(), /Appeler le 15/);
  await v.tap("Prévenir Léa");
  assert.equal(active().length, before + 1);
  const a = /** @type {any} */ (active().slice(-1)[0]);
  assert.deepEqual([a.kind, a.note, a.source], ["malaise", text, "texte"]);
  assert.match(v.text(), /Alerte envoyée à Léa/);
  assert.ok(!buttons(v).includes("Prévenir Léa"));
  raiseSaid({ me: me(), kind: "malaise", text });
  assert.equal(active().length, before + 1, "le même texte, le même jour : une seule alerte");
  // Le cœur qui s'emballe garde son nom, et ne se range pas deux fois non plus.
  for (let i = 0; i < 2; i++) raiseSaid({ me: me(), kind: "coeur", text: "mon cœur s'est emballé" });
  assert.deepEqual(active().slice(before + 1).map(x => x.kind), ["rythme"]);
});

test("la carte d'un accident : son titre, le geste, et le bon bouton (prévenir, ou noter la zone)", async () => {
  await onPhone();
  const head = card("la barre m'est tombée sur la tête"), before = active().length;
  assert.match(head.text(), /^Un choc à la tête Arrête la séance/);
  assert.match(head.text(), /Appeler le 15/);
  assert.deepEqual(buttons(head), ["Prévenir Léa"]);
  await head.tap("Prévenir Léa");
  assert.deepEqual(active().slice(before).map(x => x.kind), ["autre"], "un accident, pas un malaise");
  // Un orteil écrasé ne met pas toutes les séances à l'arrêt : la zone se note, et ses séances la ménagent.
  /** @type {(string|null)[]} */
  const zones = [], foot = card("j'ai lâché un disque sur mon orteil", { onPain: (/** @type {string|null} */ z) => zones.push(z) });
  assert.match(foot.text(), /^Un choc, ou un doigt coincé Si c'est encore coincé/);
  assert.deepEqual(buttons(foot), ["Noter une douleur"]);
  await foot.tap("Noter une douleur");
  assert.deepEqual(zones, ["pied"]);
  // Au bilan, c'est la semaine passée : la conduite d'après.
  assert.match(card("je me suis cassé le poignet", { past: true }).text(), /Pas encore d'examen/);
});

test("la carte se tait devant ce qui n'est pas un signe ; un proche, une crainte, l'effort : calme, sans alerte à envoyer", async () => {
  await onPhone();
  for (const t of C.RIEN) {
    const v = card(t);
    assert.equal(v.text(), "", t);
  }
  for (const t of [...C.SI.slice(0, 6), ...C.EFFORT.slice(0, 6)]) assert.deepEqual(buttons(card(t)), [], t);
  assert.match(card("c'est normal d'être essoufflée pendant le cardio ?").text(), /^Pendant l'effort À l'effort, le cœur bat plus vite/);
  assert.match(card("si je fais un malaise je fais quoi ?").text(), /^Si ça t'arrivait /);
  const v = card("ma mère a fait un malaise"), before = active().length;
  assert.match(v.text(), /C'est de toi que tu parles \?/);
  await v.tap("Non");
  assert.equal(v.text(), "");
  assert.equal(active().length, before, "« Non » : rien n'est parti");
});

test("Aujourd'hui : la note d'une douleur qui parle d'un signe garde sa conduite, une seule carte ; « Compris » la range", async () => {
  const { kept, back } = phoneStorage();
  try {
    const today = () => rendu(() => html`<${MemoryNav} start="/eleve"><${Screen}><${SaidToday} base="/eleve" me=${me()} w=${store.get()} date=${E.todayOf(me(), Date.now())} /><//><//>`);
    const note = "ca me lance et j'ai la tete qui tourne", pain = (/** @type {World} */ x, /** @type {string} */ n) => E.reportPain(x, { clientId: JULIE, zone: "genou", score: 3, note: n }, Date.now());
    await onPhone(w => pain(w, "depuis hier, en montant les escaliers"));
    assert.equal(today().text(), "", "une gêne ordinaire : rien de plus");
    await onPhone(w => pain(w, note));
    const v = today();
    assert.equal(v.nodes(n => /(?:^| )notice(?: |$)/.test(String((n.props || {}).class || ""))).length, 1);
    assert.match(v.text(), /^D'abord, prends soin de toi .*Appeler le 15/);
    await v.tap("Compris");
    assert.equal(v.text(), "");
    assert.equal(today().text(), "", "lue : elle ne revient pas à chaque ouverture");
    assert.ok(!/tete|lance/.test(JSON.stringify(kept)), "une empreinte, jamais ses mots");
    // D'autres mots, le même jour : une nouvelle carte.
    store.update("test", x => pain(x, "ça me lance encore et j'ai envie de vomir"), { undoable: false });
    assert.match(today().text(), /^D'abord, prends soin de toi/);
  } finally { back(); }
});

test("un proche : « Oui » ou « Non » rend la main à l'écran ; sur un bilan qu'on rouvre, « Non » reste répondu, ailleurs la question revient", async () => {
  const { back } = phoneStorage();
  try {
    await onPhone();
    const text = "mon père a fait un malaise hier", before = active().length;
    /** @type {boolean[]} */
    const heard = [], props = { onAnswer: (/** @type {boolean} */ mine) => heard.push(mine) };
    const no = card(text, props);
    await no.tap("Non");
    assert.deepEqual([heard, no.text(), active().length], [[false], "", before]);
    assert.match(card(text, props).text(), /C'est de toi que tu parles \?/, "redit : la question est reposée (un « Non » de travers se rattrape)");
    // La même semaine, le même bilan : la question ne revient pas à chaque ouverture. Une autre semaine : si.
    const bilan = (/** @type {string} */ week) => card(text, { past: true, once: `bilan-${week}` });
    await bilan("2026-12-14").tap("Non");
    assert.equal(bilan("2026-12-14").text(), "");
    assert.match(bilan("2026-12-21").text(), /C'est de toi que tu parles \?/);
    // « Oui » : l'alerte part avec ses mots, et la dictée n'attend plus.
    const w = store.get(), r = /** @type {any} */ (healthRead(text));
    assert.equal(saidDone(w, me(), text, r), false);
    await card(text, props).tap(/^Oui/);
    assert.deepEqual(heard, [false, true]);
    assert.equal(active().length, before + 1);
    assert.equal(saidDone(store.get(), me(), text, r), true);
  } finally { back(); }
});

test("la dictée : une gêne notée n'attend plus ; celle d'une autre zone, si", async () => {
  await onPhone();
  const knee = /** @type {any} */ (healthRead("ça gonfle au genou")), any = /** @type {any} */ ({ kind: "gene", zone: null });
  assert.equal(knee && knee.kind, "gene");
  assert.equal(saidDone(store.get(), me(), "ça gonfle au genou", knee), false);
  store.update("test", x => E.reportPain(x, { clientId: JULIE, zone: "epaule", score: 3 }, Date.now()), { undoable: false });
  assert.deepEqual([saidDone(store.get(), me(), "x", knee), saidDone(store.get(), me(), "x", any)], [false, true]);
  store.update("test", x => E.reportPain(x, { clientId: JULIE, zone: "genou", score: 3 }, Date.now()), { undoable: false });
  assert.equal(saidDone(store.get(), me(), "x", knee), true);
});

test("fin de séance : la tête qui tourne dite pendant « J'ai mal » n'est pas suivie d'un « Bien joué »", async () => {
  const now = Date.now(), end = (/** @type {string} */ note) => (/** @type {World} */ w0) => {
    let w = E.startSession(w0, { clientId: JULIE }, now - 40000);
    const it = /** @type {any} */ (E.todayFor(w, JULIE, now - 39000)).items.slice(-1)[0];
    w = E.logSet(w, { clientId: JULIE, itemId: it.itemId, reps: 8 }, now - 30000);
    return E.finishSession(E.reportPain(w, { clientId: JULIE, zone: "genou", score: 3, note }, now - 20000), { clientId: JULIE, rpe: 6 }, now - 10000);
  };
  const screen = () => { const date = E.todayOf(me(), Date.now()), log = /** @type {any} */ (E.daysOf(store.get(), JULIE)[date]).sessions.slice(-1)[0];
    return rendu(() => html`<${MemoryNav} start="/eleve"><${Screen}><${Congrats} base="/eleve" mode="demo" me=${me()} w=${store.get()} logId=${log.id} date=${date} /><//><//>`).text(); };
  await onPhone(end("ca me lance et j'ai la tete qui tourne"));
  const t = screen();
  assert.match(t, /Séance enregistrée .*D'abord, prends soin de toi/);
  assert.match(t, /Léa verra ta séance dans ton suivi\./, "pas « ton mot » : elle n'en a pas laissé avec la séance");
  assert.doesNotMatch(t, /Bien joué|record/i);
  await onPhone(end("depuis hier, en montant les escaliers"));
  assert.match(screen(), /Bien joué, Julie\./);
});

test("ELV-10 « C'était quoi ? », la vraie carte : un toucher suffit, l'écran le dit, et la réponse se corrige", async () => {
  await onPhone(w => E.reportAlert(w, { clientId: JULIE, kind: "signe", id: "a_rouge", source: "bouton" }, Date.now()));
  const v = rendu(() => html`<${MemoryNav} start="/eleve"><${Screen}><${WhichSign} me=${me()} alert=${active().find(a => a.id === "a_rouge")} coach="Léa" /><//><//>`);
  const kind = () => active().find(a => a.id === "a_rouge")?.kind;
  assert.match(v.text(), /^C'était quoi \? Si ça dure ou si ça revient, appelle le 15 d'abord\./);
  assert.deepEqual(buttons(v), [...SIGNS.map(s => s.label), "C'était une erreur"], "les quatre réponses, puis la sortie d'un appui par erreur (EL1-01)");
  await v.tap("Une douleur dans la poitrine");
  assert.equal(kind(), "coeur");
  assert.match(v.text(), /C'était une douleur dans la poitrine\. Changer/);
  await v.tap("Changer");
  await v.tap("Je ne sais pas");
  assert.equal(kind(), "signe");
  assert.match(v.text(), /Tu ne sais pas lequel : malaise, poitrine ou souffle\. Changer/);
});
