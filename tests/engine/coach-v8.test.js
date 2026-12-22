// @ts-check
// Le coach insupportable, passage 5 (V5C-01 à V5C-11) : l'argent, la santé et la semaine se disent une seule fois, et rien n'est dit fait
// qui ne l'est pas. Démo au lundi 21 décembre 2026, 9 h 30.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { readMove, isSick } from "../../src/engine/move-ask.js";
import { answersDay, asksDay } from "../../src/engine/asks-day.js";
import { lastEntryAt } from "../../src/engine/metrics.js";
import { unsaidDays } from "../../src/engine/presence.js";
import { simulate } from "../../src/demo/simulate.js";
import { addDays, tsAt } from "../../src/lib/dates.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Client} Client */
const TZ = "Europe/Paris", MON = "2026-12-21", TUE = "2026-12-22", FRI = "2026-12-25", SAT = "2026-12-26";
/** @param {string} k @param {number} [h] @param {number} [m] */
const T = (k, h = 9, m = 0) => tsAt(k, h, m, TZ);
const START = E.syncWorld(simulate({ seed: 20261220, now: T(MON, 9, 30) }), T(MON, 9, 30));
/** @param {World} w @param {string} id */
const C = (w, id) => /** @type {Client} */ (E.clientOf(w, id));
/** Espaces insécables rendues simples. @param {unknown} s */
const sp = s => String(s ?? "").replace(/[\u00a0\u202f]/g, " ");
/** @param {any} s une série prévue @param {string} itemId */
const asDone = (s, itemId) => ({ itemId, ...(s.reps ? { reps: s.reps } : {}), ...(s.kg ? { kg: s.kg } : {}), ...(s.sec ? { sec: s.sec } : {}), ...(s.m ? { m: s.m } : {}) });
/** Ce qui se paie : paiements vivants, forfait. @param {World} w @param {string} id */
const money = (w, id) => { const b = /** @type {any} */ (C(w, id).billing); return { used: b.formula === "forfait" ? b.sessionsUsed : null, due: (b.payments || []).filter((/** @type {any} */ p) => p.status === "en_attente").map((/** @type {any} */ p) => sp(`${p.label} ${p.amount}`)) }; };
/** La carte de cette séance dans la file. @param {World} w @param {string} id @param {string} day @param {number} now */
const card = (w, id, day, now) => /** @type {any} */ (E.queue(w, now, { split: true }).find(k => k.clientId === id && k.ref && k.ref.kind === "absence" && k.ref.date === day));

/* ================= V5C-05 : commencée par l'élève, finie avec le coach ================= */

const MONTHLY = { formula: "mensuel", price: 200, start: "2026-09-28", nextDue: "2027-01-28", payments: [] };
/**
 * L'élève ouvre sa séance d'un jour prévu avec le coach, coche ses deux premiers exercices, et range son téléphone.
 * @param {string} id @param {string} day @param {any} [billing]
 */
function leftOpen(id, day, billing) {
  let w = billing ? { ...START, clients: START.clients.map(c => (c.id === id ? { ...c, billing } : c)) } : START;
  w = E.syncWorld(w, T(day, 7));
  for (const u of E.unnotedOpen(w, C(w, id), T(day, 7))) w = E.logSessionForClient(w, { clientId: id, date: u.date }, T(day, 7, 1));
  let at = T(day, 10), x = E.startSession(w, { clientId: id }, at);
  assert.notEqual(x, w, "séance ouverte");
  for (const it of /** @type {any} */ (E.todayFor(x, id, at)).items.slice(0, 2)) for (const s of it.sets) x = E.logSet(x, { clientId: id, ...asDone(s, it.itemId) }, (at += 60000));
  return { before: w, w: x, log: E.daysOf(x, id)[day].sessions.find(l => l.status === "en_cours") };
}
/** La suite, telle que la feuille la propose. @param {World} w @param {string} id @param {string} day @param {number} now */
const rest = (w, id, day, now) => { const said = E.notedLines(w, id, day, now), done = E.leftLog(E.daysOf(w, id)[day]); return said.lines.filter(l => l.planned).flatMap(l => l.sets.slice((done ? done.sets : []).filter(s => s.itemId === l.itemId).length).map(s => asDone(s, l.itemId))); };
/** @type {[string, string, any][]} */
const WHO = [["gerard", FRI, null], ["mehdi", SAT, null], ["sophie", SAT, null], ["gerard", FRI, MONTHLY]];

test("V5C-05 : la séance laissée ouverte se note faite ensemble, le jour même, le lendemain et une semaine après ; un seul compte ; retirée, tout revient", () => {
  for (const [id, day, billing] of WHO) for (const [k, h] of /** @type {[number, number][]} */ ([[0, 11], [0, 23], [1, 9], [6, 9], [8, 9], [13, 9]])) {
    const { w: left, log } = leftOpen(id, day, billing), now = T(addDays(day, k), h), w = E.syncWorld(left, now), what = `${id}, ${C(w, id).billing?.formula}, +${k} j`;
    assert.ok(log);
    const before = money(w, id), sets = rest(w, id, day, now), n = E.logSessionForClient(w, { clientId: id, date: day, sets }, now);
    assert.notEqual(n, w, `${what} : rien n'empêche de la noter`);
    const logs = E.daysOf(n, id)[day].sessions;
    assert.equal(logs.length, 1, `${what} : une seule séance`);
    assert.deepEqual([logs[0].id, logs[0].status, logs[0].by, logs[0].sets.length], [log.id, "faite", "coach", log.sets.length + sets.length], what);
    // Ce que l'élève a noté n'a pas bougé d'un chiffre.
    assert.deepEqual(logs[0].sets.slice(0, log.sets.length).map(s => [s.itemId, s.set, s.reps, s.kg, s.sec, s.m, s.at]), log.sets.map(s => [s.itemId, s.set, s.reps, s.kg, s.sec, s.m, s.at]), what);
    const after = money(n, id), f = C(w, id).billing?.formula;
    assert.equal(after.due.length, before.due.length + (f === "seance" ? 1 : 0), `${what} : un seul paiement`);
    assert.equal(after.used, before.used === null ? null : before.used + 1, `${what} : une seule séance de moins`);
    assert.deepEqual([E.uncountedSessions(n, C(n, id), E.todayOf(C(n, id), now)).length, E.unnotedOpen(n, C(n, id), now).filter(u => u.date === day).length], [0, 0], what);
    // Retirée : le journal de l'élève et l'argent d'avant, exactement.
    const r = E.removeSession(n, { clientId: id, date: day, logId: log.id }, now + 60000);
    assert.deepEqual(E.daysOf(r, id)[day], E.daysOf(w, id)[day], `${what} : retirée`);
    assert.deepEqual(C(r, id).billing, C(w, id).billing, `${what} : l'argent est rendu`);
    assert.deepEqual(r.decisions, w.decisions, what);
  }
});

test("V5C-05 : ses séries à lui ne se corrigent pas d'ici ; ce que le coach a ajouté, si", () => {
  const { w: left, log } = leftOpen("gerard", FRI), now = T(FRI, 11), sets = rest(left, "gerard", FRI, now), n = E.logSessionForClient(left, { clientId: "gerard", date: FRI, sets }, now);
  assert.ok(log);
  const mine = /** @type {any} */ (E.daysOf(n, "gerard")[FRI].sessions[0]), args = (/** @type {any[]} */ list) => ({ clientId: "gerard", date: FRI, logId: log.id, sets: list.map(s => ({ itemId: s.itemId, set: s.set, reps: s.reps, kg: s.kg, sec: s.sec, m: s.m })) });
  assert.deepEqual(E.theirSets(mine).map(s => s.itemId), log.sets.map(s => s.itemId));
  const last = mine.sets.length - 1, up = mine.sets.map((/** @type {any} */ s, /** @type {number} */ i) => (i === last ? { ...s, ...(s.sec ? { sec: s.sec + 30 } : { reps: s.reps + 2 }) } : s));
  assert.notEqual(E.fixSession(n, args(up), now + 60000), n, "la série du coach se corrige");
  assert.equal(E.fixSession(n, args(mine.sets.map((/** @type {any} */ s, /** @type {number} */ i) => (i === 0 ? { ...s, reps: (s.reps || 0) + 5 } : s))), now + 60000), n, "celle de l'élève, non");
  assert.equal(E.fixSession(n, args(mine.sets.slice(1)), now + 60000), n, "ni retirée");
});

test("V5C-05 : une autre séance notée à la place : la sienne reste, comme arrêtée en route ; une seule compte, même déjà facturée", () => {
  for (const [id, day] of /** @type {[string, string][]} */ ([["gerard", FRI], ["mehdi", SAT], ["sophie", SAT]])) {
    const { w: left, log } = leftOpen(id, day), now = T(addDays(day, 1), 9), w = E.syncWorld(left, now);
    assert.ok(log);
    const other = /** @type {any} */ (E.programFor(w, id)).sessions.find((/** @type {any} */ s) => s.id !== log.sessionId).id, before = money(w, id);
    const sets = E.notedLines(w, id, day, now, other).lines.filter(l => l.planned).flatMap(l => l.sets.map(s => asDone(s, l.itemId)));
    const billed = E.resolveCard(w, card(w, id, day, now).id, "decompter", now), f = C(w, id).billing?.formula;
    assert.notEqual(billed, w);
    for (const from of [w, billed]) {
      const n = E.logSessionForClient(from, { clientId: id, date: day, sessionId: other, sets }, now + 60000);
      assert.deepEqual(E.daysOf(n, id)[day].sessions.map(l => [l.sessionId, l.status, l.by || "eleve"]), [[log.sessionId, "abandonnee", "eleve"], [other, "faite", "coach"]], id);
      assert.equal(money(n, id).due.length, before.due.length + (f === "seance" ? 1 : 0), `${id} : une seule à payer`);
      assert.equal(money(n, id).used, before.used === null ? null : before.used + 1, `${id} : une seule décomptée`);
      assert.equal(E.uncountedSessions(n, C(n, id), E.todayOf(C(n, id), now)).length, 0, `${id} : l'autre ne se redemande pas`);
      assert.equal(E.unnotedOpen(n, C(n, id), now + 120000).filter(u => u.date === day).length, 0);
    }
  }
});

test("V5C-05 : le lendemain, la file la demande ; facturée, « pas avec moi », remise : l'argent et le journal d'avant, exactement", () => {
  for (const [id, day] of /** @type {[string, string][]} */ ([["gerard", FRI], ["mehdi", SAT], ["sophie", SAT]])) for (const k of [1, 5, 8, 20]) {
    const { w: left, log } = leftOpen(id, day), now = T(addDays(day, k), 9), w = E.syncWorld(left, now), what = `${id}, +${k} j`;
    assert.ok(log);
    const k0 = card(w, id, day, now), f = C(w, id).billing?.formula;
    assert.ok(k0, `${what} : la file la demande`);
    assert.match(sp(k0.title), /: séance .+ pas terminée$/);
    assert.deepEqual(k0.actions.filter((/** @type {any} */ a) => a.id !== "ouvrir").map((/** @type {any} */ a) => sp(a.label)), ["Faite avec moi : la noter", f === "seance" ? "Facturer la séance" : "Décompter du forfait", "Pas avec moi"]);
    // Jamais « à jour » tant qu'elle attend.
    assert.equal(E.moneyAsks(w, C(w, id), now).counted, 1, what);
    const billed = E.resolveCard(w, k0.id, "decompter", now);
    assert.equal(money(billed, id).due.length, money(w, id).due.length + (f === "seance" ? 1 : 0));
    assert.equal(money(billed, id).used, f === "forfait" ? money(w, id).used + 1 : null);
    const lived = E.syncWorld(billed, now + 86400000);
    assert.deepEqual(money(lived, id), money(billed, id), `${what} : facturée, elle le reste`);
    assert.equal(E.resolveCard(billed, k0.id, "decompter", now + 500), billed, "le second toucher ne compte pas deux fois");
    const no = E.resolveCard(w, k0.id, "pas_la", now);
    assert.deepEqual(money(no, id), money(w, id), `${what} : pas avec le coach, rien ne se compte`);
    assert.deepEqual(E.daysOf(no, id)[day], E.daysOf(w, id)[day], `${what} : ce qui est noté reste`);
    assert.deepEqual([E.moneyAsks(no, C(no, id), now).counted, E.unnotedOpen(no, C(no, id), now).filter(u => u.date === day).length], [0, 0]);
    for (const [how, x] of /** @type {[string, World][]} */ ([["facturée", billed], ["pas avec moi", no]])) {
      const back = E.cardBack(x, { cardId: k0.id }, now + 60000);
      assert.deepEqual(C(back, id).billing, C(w, id).billing, `${what}, ${how} puis remise : l'argent`);
      assert.deepEqual(E.daysOf(back, id), E.daysOf(w, id), `${what}, ${how} puis remise : le journal`);
      assert.ok(card(back, id, day, now + 120000), `${what}, ${how} puis remise : la question revient`);
      // Finalement faite avec lui, puis retirée : la question se repose aussi.
      const n = E.logSessionForClient(x, { clientId: id, date: day, sets: rest(x, id, day, now) }, now + 60000), r = E.removeSession(n, { clientId: id, date: day, logId: log.id }, now + 120000);
      assert.equal(money(n, id).due.length, money(w, id).due.length + (f === "seance" ? 1 : 0), `${what}, ${how} puis notée : un seul compte`);
      assert.deepEqual(E.daysOf(r, id)[day], E.daysOf(w, id)[day]);
      assert.ok(card(r, id, day, now + 180000), `${what}, ${how}, notée puis retirée : la question revient`);
    }
  }
});

test("V5C-05 : à distance ou un jour sans le coach, l'élève s'arrête quand il veut : rien n'est demandé", () => {
  for (const [id, day] of /** @type {[string, string][]} */ ([["julie", "2026-12-23"], ["mehdi", TUE]])) {
    const { w: left } = leftOpen(id, day), now = T(addDays(day, 1), 9), w = E.syncWorld(left, now);
    assert.equal(card(w, id, day, now), undefined, id);
    assert.deepEqual(E.moneyAsks(w, C(w, id), now).counted, 0, id);
    // Mais le coach passé ce jour-là peut toujours la noter.
    assert.notEqual(E.logSessionForClient(w, { clientId: id, date: day, sets: rest(w, id, day, now) }, now), w, id);
  }
});

/* ================= V5C-11 : « je décale ma séance à dimanche, ok ? » ================= */

test("V5C-11 : un jour se lit à la date du message ; le dernier jour demandé l'emporte ; « je garde ma séance » efface la demande", () => {
  const read = (/** @type {[string, string][]} */ ...list) => { const r = readMove(list.map(([day, text]) => ({ day, text }))); return r && { to: r.to, of: r.from.map(k => k[0]), or: r.loose.map(m => m.target), said: r.cited }; };
  const WED = "2026-12-23", THU = "2026-12-24", SUN = "2026-12-27", off = { of: [], or: [], said: [] };
  assert.deepEqual(read([THU, "Demain c'est Noël, je décale ma séance à dimanche, ok ?"]), { ...off, to: [SUN], said: [FRI] });
  assert.deepEqual(read([WED, "Je suis coincé au boulot ce soir, je décale ma séance à demain, ça te va ?"]), { ...off, to: [THU], said: [WED] });
  assert.deepEqual(read([WED, "je décale ma séance de vendredi à après-demain"]), { ...off, to: [FRI], of: [FRI] });
  assert.deepEqual(read([WED, "Coach, petite question : je peux repousser la séance de demain à samedi 26 ? merci"]), { ...off, to: [SAT], of: [THU] });
  assert.deepEqual(read([WED, "Peut-on reporter la séance du 25 au 27 ?"]), { ...off, to: [SUN], of: [FRI] });
  assert.deepEqual(read([WED, "Je décale à lundi prochain"]), { ...off, to: ["2026-12-28"] });
  assert.deepEqual(read([WED, "Je peux pas demain, je la fais samedi ?"]), { ...off, to: [SAT], said: [THU] });
  assert.deepEqual(read([WED, "On peut décaler à samedi ou dimanche ?"]), { ...off, to: [SAT, SUN] });
  assert.deepEqual(read([WED, "Je peux faire ma séance ce soir au lieu de demain ?"]), { ...off, to: [WED], of: [THU] });
  assert.deepEqual(read([WED, "je décale dimanche ?"]), { ...off, to: [], or: [SUN] });
  assert.deepEqual(read([WED, "Impossible demain, je la fais samedi ?"]), { ...off, to: [SAT], said: [THU] });
  assert.deepEqual(read([WED, "Impossible pour moi demain, dimanche ça irait ?"]), { ...off, to: [SUN], said: [THU] });
  // « Dimanche », écrit un dimanche : le suivant.
  assert.deepEqual(read([SUN, "Je décale ma séance de demain à dimanche"]), { ...off, to: ["2027-01-03"], of: ["2026-12-28"] });
  // Deux messages, deux jours d'écriture : chacun se lit à sa date.
  assert.deepEqual(read([WED, "Je décale à demain ?"], [THU, "Finalement plutôt demain"])?.to, [FRI]);
  assert.deepEqual(read([WED, "Je décale à samedi ?"], [WED, "Non en fait je garde ma séance"]), { ...off, to: [] }, "la demande est effacée");
  for (const t of ["Merci pour le programme ! À dimanche", "Je me déplace à Lyon vendredi", "Demain à 18h c'est toujours bon ?", "J'avance bien, à demain !", "Ma séance s'est bien passée hier, vivement demain !", "J'ai mal au genou, je peux pas faire de squat demain", "Tu peux me remplacer la machine demain ?", "Je serai absente du 2 au 9 janvier", "Impossible de faire le squat, j'ai mal au genou"]) assert.equal(read([WED, t]), null, t);
});

test("V5C-11 : le jour où l'élève ne peut pas n'est jamais lu comme le jour demandé ; une question sur autre chose n'est pas une demande", () => {
  // Écrit jeudi 24 : demain, vendredi 25 ; samedi 26 ; dimanche 27 ; lundi 28.
  const to = (/** @type {string} */ text) => { const r = readMove([{ day: "2026-12-24", text }]); return r ? [r.to.map(k => k.slice(8)).join(","), r.cited.concat(...r.from).some(k => k === FRI)] : null; };
  for (const [text, day] of [
    ["Je peux pas la faire demain, dimanche ça irait ?", "27"], ["Je ne peux pas faire ma séance demain, je peux la faire samedi ?", "26"], ["Je pourrai pas venir demain, on peut se voir samedi ?", "26"],
    ["Je vais pas pouvoir venir demain mais dimanche oui, ça te va si je la fais dimanche ?", "27"], ["Demain c'est mort pour moi, samedi ?", "26"], ["Demain impossible, dimanche possible ?", "27"],
    ["Demain je suis en famille, on peut faire ça lundi ?", "28"], ["J'annule demain, on peut la mettre samedi ?", "26"], ["Je saute la séance de demain, je la rattrape lundi", "28"], ["Je voudrais faire ma séance de demain dimanche", "27"],
    ["Demain c'est chaud, dimanche ?", "27"], ["La salle est fermée demain, je peux faire ma séance dimanche ?", "27"], ["Je peux pas demain, je suis chez moi avec les enfants. Samedi ça irait ?", "26"],
  ]) assert.deepEqual(to(text), [day, true], text);
  // Pas pu hier ou ce soir : la faire demain ; un simple souhait, sans « décaler ».
  for (const [text, day] of [
    ["J'ai pas pu faire ma séance ce soir, je la fais demain ?", "25"], ["Je n'ai pas pu faire ma séance hier, je peux la faire samedi ?", "26"], ["J'ai pas eu le temps aujourd'hui, je la fais samedi", "26"], ["Je peux faire ma séance samedi ?", "26"],
    ["Ça te va si je fais ma séance samedi matin ?", "26"], ["Je préfère samedi pour la séance", "26"], ["Est-ce que je peux venir samedi matin ?", "26"], ["On pourrait pas décaler à samedi ?", "26"], ["Je peux reprendre lundi ?", "28"],
  ]) assert.equal(to(text)?.[0], day, text);
  for (const text of ["J'ai fait ma séance samedi, trop bien", "J'ai pas pu finir ma séance hier, il faisait trop chaud", "Quand je vais faire ma séance samedi, est-ce que je dois m'échauffer plus longtemps ?", "Je peux faire du vélo samedi ?", "Je peux faire une séance en plus samedi ?",
    "Je peux manger quoi avant ma séance de demain ?", "Je peux passer te voir samedi pour récupérer les élastiques ?", "Tu fais quoi samedi ?", "Samedi je suis à un mariage, je mange quoi ?", "Je voudrais annuler mon abonnement", "Mon rdv chez le kiné est annulé demain", "Je serai en retard de 10 min demain",
    // L'argent, un appel, un repas : pas une séance.
    "Je peux repousser le paiement à lundi ?", "On décale l'appel à demain ?", "Je peux passer payer samedi ?", "Je peux t'appeler samedi à 18h ?", "Je reprends le boulot lundi", "J'ai fait hier la séance prévue lundi",
    "Tu as annulé la séance de demain ?", "Je pourrai pas aller à la salle demain, je la fais à la maison"]) assert.equal(to(text), null, text);
  // Deux messages : « finalement » revient au jour prévu, ou en demande un autre.
  const two = (/** @type {string} */ text) => { const r = readMove(["Je peux pas demain", text].map(x => ({ day: "2026-12-24", text: x }))); return r && [!!r.keep, r.to.join()].join(); };
  assert.deepEqual(["Finalement je peux venir !", "Finalement je peux demain", "Finalement je peux samedi", "Finalement ça va être compliqué demain"].map(two), ["true,", `false,${FRI}`, `false,${SAT}`, "false,"]);
  // « J'ai raté lundi » : lundi dernier. Un jour passé qui parle d'autre chose ne dit rien de la séance.
  assert.deepEqual(readMove([{ day: "2026-12-24", text: "J'ai raté ma séance de lundi, je peux la rattraper samedi ?" }])?.from, [[MON, "2026-12-28"]]);
  assert.deepEqual(readMove([{ day: "2026-12-24", text: "Mon père a fait un malaise hier, je vais pas pouvoir venir" }]), { to: [], from: [], loose: [], cited: [], sent: "2026-12-24", at: 0, cant: true });
});

test("V5C-11 : annuler, garder, une autre heure, échanger, d'un jour : chaque demande a sa réponse, vraie, et jamais « Bonne question »", () => {
  const at = T("2026-12-24", 20, 15), now = T(FRI, 7, 40), say = (/** @type {string} */ id, /** @type {string} */ text) => { const { w, ask, draft } = asked(START, id, text, at, now); return `${ask && [ask.state, ask.from && ask.from.slice(8), ask.to && ask.to.slice(8)].join(" ")} | ${draft(w)}`; };
  assert.match(say("julie", "J'annule ma séance de demain, désolée"), /^ask 25  \| .*[Qq]uel jour t'arrange/);
  assert.match(say("gerard", "J'annule demain, désolé"), /^ask 25  \| .*Quel (?:autre )?jour t'arrange/);
  assert.match(say("julie", "J'annule ma séance de samedi"), /^clear 25 26 \| .*samedi 26 décembre/, "rien n'est prévu samedi");
  for (const t of ["Je ne décale pas ma séance finalement, à demain", "Pas besoin de décaler, je garde ma séance de vendredi", "Finalement je n'annule pas, à demain"]) assert.match(say("julie", t), /^there 25 25 \| .*aujourd'hui, vendredi 25 décembre/, t);
  // L'heure n'est pas dans l'agenda : seul, il choisit ; avec le coach, le coach regarde.
  assert.match(say("julie", "On peut décaler demain à 18h ?"), /^hour 25 25 \| .*(?:à l'heure qui t'arrange|quand tu veux), aujourd'hui, vendredi 25 décembre/);
  assert.match(say("gerard", "Je peux venir à 18h au lieu de 17h demain ?"), /^hour 25 25 \| .*l'heure.*je te confirme vite/);
  assert.match(say("gerard", "Je peux pas avant 18h demain"), /^hour 25 25 \| /); assert.match(say("julie", "On peut décaler plus tard dans la semaine ?"), /^ask 25  \| .*[Qq]uel jour t'arrange/);
  assert.match(say("julie", "On peut inverser la séance de demain et celle de lundi ?"), /^swap 25  \| .*je te redis vite/);
  assert.match(say("julie", "On peut décaler d'un jour ?"), /^can 25 26 \| .*samedi 26 décembre/);
  // La salle est fermée : un autre jour, pas « l'alternative prévue dans ta séance ». À la maison, il garde son jour.
  assert.match(say("julie", "La salle est fermée demain, je fais comment ?"), /^ask 25  \| .*[Qq]uel jour t'arrange/);
  assert.match(say("julie", "La salle est fermée demain, je peux faire ma séance dimanche ?"), /^can 25 27 \| .*dimanche 27 décembre/);
  assert.doesNotMatch(say("julie", "La salle sera fermée jusqu'au 3 janvier"), /alternative|3 janvier|autre jour/);
  for (const t of ["La salle est fermée demain, je peux faire la séance à la maison ?", "La salle ferme à 20h demain"]) assert.match(say("julie", t), /^null \| /, t);
  for (const t of ["Je t'ai fait le virement", "Je pars en vacances du 2 au 9 janvier", "Désolée pour hier, j'ai oublié la séance"]) assert.doesNotMatch(say("julie", t), /Bonne question|Dis-moi si ça te va/, t);
});

test("V5C-11 : la suite de la conversation : « Dimanche », « Ok samedi », « oui » répondent à la question du coach, pour la bonne séance", () => {
  const now = T(FRI, 9), later = T(SAT, 9);
  /** @param {string} id @param {[string, string][]} lines @param {number} t */
  const talk = (id, lines, t) => {
    let w = E.syncWorld(START, T("2026-12-24", 20)), at = T("2026-12-24", 20, 15);
    for (const [from, text] of lines) { w = E.syncWorld(E.sendMessage(w, { clientId: id, from: /** @type {any} */ (from), kind: "texte", text }, at), at); at += 20 * 60000; }
    w = E.syncWorld(w, t);
    const q = /** @type {any} */ (E.queue(w, t, { all: true }).find(k => k.type === "question" && k.clientId === id)), a = q && E.moveAsk(w, q, t);
    return q ? [a && a.state, a && a.from && a.from.slice(8), a && a.to && a.to.slice(8)].join(" ") : "pas de carte";
  };
  /** @type {(text: string) => [string, string]} */ const S = text => ["eleve", text]; /** @type {(text: string) => [string, string]} */ const K = text => ["coach", text];
  for (const r of ["Dimanche !", "Le 27", "Dimanche ça me va", "Ok dimanche", "Ok pour dimanche", "Samedi j'ai un repas, dimanche !"]) {
    assert.equal(talk("julie", [S("Je peux pas demain, désolée"), K("Pas de souci. Quel jour t'arrange ?"), S(r)], now), "can 25 27", r);
    // Relu samedi : c'est toujours la séance de vendredi, pas celle de lundi.
    assert.equal(talk("julie", [S("Je peux pas demain, désolée"), K("Pas de souci. Quel jour t'arrange ?"), S(r)], later), "late 25 27", r);
  }
  // Un seul jour proposé : « oui » le choisit. Deux : « ok » ne dit pas lequel.
  assert.equal(talk("julie", [S("Je peux pas demain"), K("Je te propose samedi 26 décembre. Ça te va ?"), S("Oui parfait")], now), "can 25 26");
  assert.equal(talk("julie", [S("Je peux pas demain"), K("Je te propose samedi ou dimanche. Qu'est-ce qui t'arrange ?"), S("Ok")], now), "pas de carte");
  // Après « c'est fait », « ok dimanche » reste un simple accusé de réception.
  assert.equal(talk("gerard", [S("On décale demain à dimanche ?"), K("C'est fait : on se voit dimanche 27 décembre."), S("Ok dimanche !")], now), "pas de carte");
  assert.equal(talk("julie", [S("Je peux pas demain"), K("Quel jour t'arrange ?"), S("Merci ! Et samedi je peux manger quoi au mariage ?")], now), "  ");
  assert.ok(asksDay("Quel jour t'arrange ?") && !asksDay("Quel jour as-tu eu mal ?") && !answersDay("C'est fait : on se voit samedi 26 décembre.", "Ok samedi"));
});

test("Voisin de V5C-11 : « je suis malade » : du repos d'abord, jamais « Bonne question », ni un jour à trouver tout de suite", () => {
  const at = T("2026-12-24", 20, 15), now = T(FRI, 7, 40), say = (/** @type {string} */ id, /** @type {string} */ text) => { const { w, draft } = asked(START, id, text, at, now); return draft(w); };
  for (const id of ["julie", "gerard"]) for (const t of ["Je suis malade, je ne viendrai pas demain", "J'ai la grippe", "Je suis malade depuis hier", "Malade, je peux pas demain"]) {
    assert.match(say(id, t), /[Rr]epose-toi/, t); assert.match(say(id, t), /parles-en à un professionnel de santé/, t); assert.doesNotMatch(say(id, t), /Bonne question|Quel jour|Pas possible/, t);
  }
  assert.match(say("julie", "Je suis malade, je décale ma séance à dimanche ?"), /dimanche 27 décembre.*Repose-toi bien d'ici là/);
  assert.deepEqual(["Mon fils est malade, je peux pas demain", "Je ne suis plus malade", "J'ai pas de fièvre", "J'ai ma fille malade"].map(t => isSick([t])), [false, false, false, false]);
});

/** L'élève écrit, la file en fait une question. @param {World} w @param {string} id @param {string} text @param {number} at @param {number} now */
function asked(w, id, text, at, now) {
  const x = E.syncWorld(E.sendMessage(E.syncWorld(w, at), { clientId: id, from: "eleve", kind: "texte", text }, at), now);
  const q = /** @type {any} */ (E.queue(x, now, { all: true }).find(k => k.type === "question" && k.clientId === id));
  assert.ok(q, `${id} : ${text}`);
  return { w: x, q, ask: E.moveAsk(x, q, now), draft: (/** @type {World} */ y) => sp(E.draftFor(y, q, now)) };
}
const DONE = /c'est (?:fait|noté|tout bon)|j'ai déplacé|c'est bon pour moi/i;

test("V5C-11 : la réponse prête ne dit jamais que c'est fait tant que l'agenda n'a pas bougé, et n'écrit jamais « demain »", () => {
  const TEXTS = ["Demain c'est Noël, je décale ma séance à dimanche, ok ?", "Je suis coincé au boulot ce soir, je décale ma séance à demain, ça te va ?", "Impossible vendredi, je la fais samedi ?", "On peut décaler ?", "Je décale ma séance de vendredi à lundi", "Je ne pourrai pas être là demain"];
  const seen = new Set();
  for (const id of ["julie", "emilie", "karim", "paul", "hugo", "sarah", "gerard", "mehdi", "sophie", "ines"]) for (const text of TEXTS) for (const [k, h] of /** @type {[number, number][]} */ ([[0, 21], [1, 8], [3, 9], [5, 9]])) {
    const { w, ask, draft } = asked(START, id, text, T("2026-12-23", 20, 30), T(addDays("2026-12-23", k), h)), said = draft(w), what = `${id}, « ${text} », +${k} j : ${said}`;
    assert.ok(ask, what); seen.add(ask.state);
    assert.notEqual(ask.state, "done", what);
    assert.doesNotMatch(said, /noté/, what);
    if (ask.state !== "can" || !/dis-moi quand c'est fait/.test(said)) assert.doesNotMatch(said, DONE, what);
    // « Demain » de l'élève n'est plus celui du coach : un jour se dit en entier.
    assert.doesNotMatch(said, /\bdemain|ce soir/, what);
    // Un rendez-vous ne se promet pas à la place du coach.
    if (ask.inPerson && ask.state === "can") assert.match(said, /je te confirme/, what);
  }
  assert.deepEqual([...seen].sort(), ["ask", "can", "clear", "free", "late", "past", "taken", "there"]);
});

test("V5C-11 : « pas dispo samedi » : rien n'est prévu samedi, on le dit ; vendredi, sa séance tombe là, on cherche un autre jour", () => {
  const at = T("2026-12-23", 20, 30), now = T("2026-12-24", 8, 10), say = (/** @type {string} */ id, /** @type {string} */ text) => { const { w, ask, draft } = asked(START, id, text, at, now); return `${ask && ask.state} | ${draft(w)}`; };
  assert.match(say("julie", "Pas dispo samedi, désolée"), /^clear \| .*(?:pas de séance|rien n'est prévu) samedi 26 décembre\. Ta prochaine : la séance ., vendredi 25 décembre\.$/);
  assert.match(say("gerard", "Je serai absent samedi"), /^clear \| .*samedi 26 décembre\. On se voit vendredi 25 décembre\.$/);
  assert.match(say("julie", "Je serai pas là vendredi"), /^ask \| .*Quel jour t'arrange|^ask \| .*Dis-moi quel jour t'arrange/);
  assert.match(say("sophie", "Samedi c'est compliqué, on peut voir vendredi ?"), /^can \| .*vendredi 25 décembre/, "celle de samedi qui vient, pas celle de samedi dernier");
});

test("V5C-11 : le coach déplace depuis la réponse : « c'est fait », au bon jour, et l'agenda le montre ; remise, la réponse revient", () => {
  for (const [id, text, to] of /** @type {[string, string, string][]} */ ([["julie", "Demain c'est Noël, je décale ma séance à dimanche, ok ?", "2026-12-27"], ["emilie", "Je décale ma séance de demain à samedi, c'est bon ?", SAT], ["gerard", "On peut décaler demain à dimanche ?", "2026-12-27"]])) {
    const now = T(FRI, 7, 40), { w, q, ask, draft } = asked(START, id, text, T("2026-12-24", 20, 15), now), first = draft(w);
    assert.ok(ask);
    assert.deepEqual([ask.state, ask.from, ask.to], ["can", FRI, to], id);
    const moved = E.moveSession(w, { clientId: id, from: FRI, to, by: "coach" }, now), a = E.moveAsk(moved, q, now), said = draft(moved);
    assert.deepEqual([a && a.state, a && a.from, a && a.to, a && a.by], ["done", FRI, to, "coach"], id);
    assert.match(said, DONE); assert.match(said, new RegExp(to === SAT ? "samedi 26 décembre" : "dimanche 27 décembre"));
    const day = E.agendaFor(moved, id, now).days.find(d => d.date === to);
    assert.deepEqual([day && day.kind, day && day.movedFrom], ["seance", FRI], `${id} : la séance y est vraiment`);
    // Remise à son jour, puis au même jour par l'élève.
    const back = E.unmoveSession(moved, { clientId: id, date: FRI, by: "coach" }, now + 60000);
    assert.equal(draft(back), first, `${id} : plus « c'est fait »`);
    if (id !== "gerard") {
      const self = E.moveSession(w, { clientId: id, from: FRI, to, by: "eleve" }, now), b = E.moveAsk(self, q, now);
      assert.deepEqual([b && b.state, b && b.by], ["done", "eleve"]);
      assert.doesNotMatch(draft(self), /j'ai déplacé|C'est fait/, `${id} : ce n'est pas le coach`);
    }
  }
});

test("V5C-11 : le copilote reçoit la demande, l'état de l'agenda et le jour où « demain » a été écrit", () => {
  const now = T("2026-12-24", 8, 10), { w, q, ask } = asked(START, "karim", "Je suis coincé au boulot ce soir, je décale ma séance à demain, ça te va ?", T("2026-12-23", 20, 30), now);
  assert.ok(ask);
  assert.deepEqual([ask.state, ask.to], ["there", "2026-12-24"], "demain, écrit mercredi : jeudi");
  assert.match(sp(E.moveFact(ask)), /jeudi 24 décembre : rien à déplacer/);
  assert.equal(E.writtenOn(w, q, now), "2026-12-23");
  const j = asked(START, "julie", "Je décale ma séance de vendredi à dimanche ?", T("2026-12-24", 20), now + 86400000);
  assert.match(sp(E.moveFact(/** @type {any} */ (j.ask))), /du vendredi 25 décembre au dimanche 27 décembre ; l'agenda n'a pas bougé, ne pas dire que c'est fait/);
  assert.equal(E.writtenOn(j.w, j.q, now + 86400000), null, "aucun mot du jour : rien à traduire");
});

/* ================= V5C-07 : un seul total par semaine ================= */

/** Une séance faite de bout en bout, le soir. @param {World} w @param {string} id @param {string} day */
function trained(w, id, day) {
  let at = T(day, 18), x = E.startSession(E.syncWorld(w, at), { clientId: id }, at);
  for (const it of /** @type {any} */ (E.todayFor(x, id, at)).items) for (const s of it.sets) x = E.logSet(x, { clientId: id, ...asDone(s, it.itemId) }, (at += 60000));
  return E.finishSession(x, { clientId: id, rpe: 7 }, at + 60000);
}
/** Le bilan d'un élève pour cette semaine, tel que le coach le lit à cet instant. @param {World} w @param {string} id @param {string} week @param {number} now */
const review = (w, id, week, now) => /** @type {any} */ (E.freshCheckin(w, /** @type {any} */ (w.checkins.find(k => k.clientId === id && k.week === week) || { id: E.checkinId(id, week), clientId: id, week, status: "a_valider", metrics: {}, proposals: [] }), now));
/** La réponse prête à ce bilan. @param {World} w @param {any} chk @param {number} now */
const reply = (w, chk, now) => sp(E.draftFor({ ...w, checkins: [...w.checkins.filter(k => k.id !== chk.id), chk] }, /** @type {any} */ ({ type: "bilan", clientId: chk.clientId, ref: { checkinId: chk.id } }), now));

test("V5C-07 : vendredi, une séance encore prévue : la fiche, le bilan, le message et Tendances disent le même total, et ce qui reste", () => {
  let w = trained(trained(START, "julie", MON), "julie", "2026-12-23");
  const now = T(FRI, 10); w = E.syncWorld(w, now);
  assert.equal(E.weekGoal(w, "julie", now).text, "2 séances sur 3");
  const chk = review(w, "julie", MON, now), m = chk.metrics;
  assert.deepEqual([m.done, m.planned, m.ahead, m.adherence, m.missed], [2, 3, 1, 1, []], "rien n'est manqué");
  assert.equal(E.sessionsSaid(m), "2 séances sur 3, une encore prévue");
  assert.match(sp(chk.summary.text), /^Julie : 2 séances sur 3, une encore prévue\./);
  const text = reply(w, chk, now);
  assert.match(text, /déjà 2 séances sur 3\b/); assert.match(text, /Il te reste une séance d'ici dimanche\./);
  assert.doesNotMatch(text, /sur 2\b|manquée|de moins/, text);
  // Validé vendredi : le message garde ce total. Lundi, la séance de vendredi n'a pas eu lieu : le total n'a pas changé.
  const v = E.validateCheckin(w, { checkinId: chk.id, reply: { kind: "texte", text } }, now), kept = /** @type {any} */ (v.checkins.find(k => k.id === chk.id)).metrics;
  assert.deepEqual([kept.done, kept.planned, kept.ahead], [2, 3, 1]);
  const mon = E.syncWorld(v, T("2026-12-28")), a = E.weeklyAdherence(C(mon, "julie"), E.programFor(mon, "julie"), E.daysOf(mon, "julie"), 2, "2026-12-28")[0];
  assert.deepEqual([a.done, a.planned, a.ahead || 0, a.missed], [2, 3, 0, [FRI]]);
  // Le dimanche, la dernière chance est aujourd'hui (jours fixes, séance du dimanche).
  assert.match(reply(E.syncWorld(trained(START, "thomas", "2026-12-23"), T("2026-12-27", 10)), review(E.syncWorld(trained(START, "thomas", "2026-12-23"), T("2026-12-27", 10)), "thomas", MON, T("2026-12-27", 10)), T("2026-12-27", 10)), /Il te reste une séance aujourd'hui\./);
});

test("V5C-07 : pour les 18 élèves, du vendredi au dimanche, un seul total ; et jamais « 0 séance sur 3 » quand tout est encore à venir", () => {
  let w = START; const open = new Set();
  for (let i = 0; i < 7; i++) {
    const day = addDays(MON, i), now = T(day, 10); w = E.syncWorld(w, now);
    for (const c of w.clients) {
      const p = E.programFor(w, c.id); if (!p) continue;
      const g = E.weekGoal(w, c.id, now), chk = review(w, c.id, MON, now), m = chk.metrics, a = E.withoutUnsaid(w, c, E.weeklyAdherence(c, p, E.daysOf(w, c.id), 1, day)[0]), what = `${c.firstName}, ${day}`;
      assert.deepEqual([m.done, m.planned, m.ahead || 0, (m.unnoted || []).length], [g.done, g.of, g.ahead || 0, g.unsaid || 0], `bilan et fiche, ${what}`);
      assert.deepEqual([a.done, a.planned, a.ahead || 0, a.unsaid], [g.done, g.of, g.ahead || 0, g.unsaid || 0], `Tendances et fiche, ${what}`);
      const said = `${E.sessionsSaid(m)} | ${sp(chk.summary.text)} | ${reply(w, chk, now)}`;
      if (m.ahead && m.ahead >= m.planned) { open.add(c.id); assert.doesNotMatch(said, /0 séance sur|aucune séance/, what); }
      if (m.ahead) assert.doesNotMatch(said, /en (?:baisse|hausse) de/, `pas de volume comparé avant la fin, ${what}`);
    }
    // Un élève sur deux fait sa séance du jour.
    for (const c of w.clients) if (E.agendaFor(w, c.id, T(day, 18))?.today.kind === "seance" && (c.id.length + i) % 2 && !E.agendaFor(w, c.id, T(day, 18))?.today.inPerson) w = trained(w, c.id, day);
  }
  assert.ok(open.size > 5, `${open.size} élèves`);
});

/* ================= V5C-08 : la bonne semaine nommée ================= */

test("V5C-08 : un bilan d'une semaine finie dit laquelle, jamais « cette semaine » ni « la semaine prochaine » ; son message la rappelle", () => {
  let w = START, n = 0;
  for (let i = 0; i < 12; i++) {
    const now = T(addDays(MON, i), 8, 15); w = E.syncWorld(w, now);
    for (const k of w.checkins) if (k.status === "a_valider" && addDays(k.week, 7) <= addDays(MON, i)) {
      const chk = /** @type {any} */ (E.freshCheckin(w, k, now)), day = Number(k.week.slice(8)), name = `la semaine du ${day}${day === 1 ? "er" : ""} ${k.week.slice(5, 7) === "12" ? "décembre" : "novembre"}`;
      for (const answers of [null, { energy: 4, sleep: 4, stress: 2, hunger: 2, win: "Toutes mes séances", hard: "" }, { energy: 2, sleep: 2, stress: 4, hunger: 3, hard: "Les horaires du boulot" }]) {
        const text = reply(w, { ...chk, answers }, now); n++;
        assert.match(text, new RegExp(`${name}|semaine du ${day} `), text);
        assert.doesNotMatch(text, /cette semaine|semaine prochaine|semaine passée/, text);
      }
    }
  }
  assert.ok(n > 100, `${n} réponses`);
  const now = T("2026-12-28", 8, 15), late = /** @type {any} */ (w = E.syncWorld(START, now)).checkins.find((/** @type {any} */ k) => k.id === "chk_thomas_2026-12-14"), text = reply(w, late, now);
  assert.match(text, /^Thomas, je n'ai que tes chiffres pour la semaine du 14 décembre : 1 séance sur 3/);
  const v = E.validateCheckin(w, { checkinId: late.id, reply: { kind: "texte", text } }, now), msg = v.messages[v.messages.length - 1];
  assert.deepEqual([msg.clientId, msg.ref && msg.ref.label], ["thomas", "Bilan du 14 déc."], "l'accueil de l'élève dit quel bilan");
});

/* ================= V5C-09 : la même règle de douleur ================= */

/** @param {World} w @param {string} id @param {string} day @param {any} pain @param {number} [h] */
const formOf = (w, id, day, pain, h = 8) => E.saveReadiness(E.syncWorld(w, T(day, h)), { clientId: id, sleep: 2, energy: 2, ...(Array.isArray(pain) ? { pains: pain } : { pain }) }, T(day, h));
const CALM = /[Rr]ien ne change|garde le cap|même plan|Rien à redire|Belle semaine|Super semaine|Bravo/;

test("V5C-09 : dès le seuil du coach, « ta douleur … : comment ça va maintenant ? », jamais « rien ne change » ; en dessous, une gêne", () => {
  const now = T(FRI, 10);
  for (const [id, zone, au] of [["julie", "genou", "au genou"], ["camille", "epaule", "à l'épaule"], ["ines", "genou", "au genou"]]) for (let score = 1; score <= 8; score++) {
    const w = E.syncWorld(formOf(START, id, FRI, { zone, score }), now), chk = review(w, id, MON, now), what = `${id} ${score}/10`;
    for (const answers of [null, { energy: 4, sleep: 4, stress: 2, hunger: 2, win: "Je dors mieux", hard: "" }, { energy: 4, sleep: 4, stress: 2, hunger: 2, hard: "Mes horaires" }]) {
      const text = reply(w, { ...chk, answers }, now), sum = sp(chk.summary.text);
      if (score >= 8) { assert.doesNotMatch(text, CALM, what); continue; } // douleur forte : le texte d'avant (`careWords`), inchangé
      if (score >= 4) {
        assert.ok(text.includes(`Ta douleur ${au} (${score}/10) : comment ça va maintenant ?`), `${what} : ${text}`);
        assert.doesNotMatch(text, CALM, what); assert.doesNotMatch(text, /gêne/, what);
        assert.ok(sum.includes(`Douleur ${au} signalée vendredi (${score}/10)`), sum);
        assert.equal(/professionnel de santé/.test(text), score >= 7, what);
      } else if (!answers) { assert.match(text, new RegExp(`gêne ${au} \\(${score}/10\\)`), what); assert.ok(sum.includes(`Gêne ${au} signalée vendredi (${score}/10)`), sum); }
    }
  }
});

test("V5C-09 : son seuil à lui, une douleur passée, deux zones, une autre difficulté, une forme gardée pour soi", () => {
  const now = T(FRI, 10), WED = "2026-12-23";
  // Seuil du coach à 6 pour cet élève : à 5/10, une gêne ; à 6, une douleur.
  const at6 = E.updateClient(START, { clientId: "julie", patch: { rules: { painThreshold: 6 } } }, T(MON, 10));
  for (const [score, word] of /** @type {[number, string][]} */ ([[5, "gêne"], [6, "douleur"]])) {
    const w = E.syncWorld(formOf(at6, "julie", FRI, { zone: "genou", score }), now), chk = review(w, "julie", MON, now);
    assert.match(reply(w, { ...chk, answers: null }, now), new RegExp(`${word} au genou \\(${score}/10\\)`)); assert.match(sp(chk.summary.text).toLowerCase(), new RegExp(`${word} au genou signalée vendredi`));
  }
  // Passée : trois jours « aucune douleur » de suite. Elle ne se demande plus, et rien d'autre ne passe après elle.
  let w = formOf(START, "julie", MON, { zone: "genou", score: 6 }, 11);
  const open1 = reply(E.syncWorld(formOf(w, "julie", TUE, null), T(TUE, 10)), review(E.syncWorld(formOf(w, "julie", TUE, null), T(TUE, 10)), "julie", MON, T(TUE, 10)), T(TUE, 10));
  assert.match(open1, /Ta douleur au genou \(6\/10\) : comment ça va maintenant/, "un seul jour sans : elle va et vient, on demande encore");
  for (const d of [TUE, WED, "2026-12-24"]) w = formOf(w, "julie", d, null);
  w = E.syncWorld(w, now);
  const chk = review(w, "julie", MON, now), gone = reply(w, { ...chk, answers: null }, now);
  assert.match(gone, /Ta douleur au genou \(6\/10\) : tu n'en as plus noté depuis, tant mieux, et préviens-moi tout de suite si elle revient\./);
  assert.doesNotMatch(gone, /comment ça va maintenant/);
  assert.doesNotMatch(reply(w, { ...chk, answers: { energy: 4, sleep: 4, stress: 2, hunger: 2, hard: "Mes horaires" } }, now), /genou/);
  // Deux zones : les deux, la plus forte d'abord.
  const two = E.syncWorld(formOf(START, "julie", FRI, [{ zone: "genou", score: 5 }, { zone: "epaule", score: 7 }]), now), t2 = review(two, "julie", MON, now);
  assert.match(reply(two, { ...t2, answers: null }, now), /Tes douleurs à l'épaule \(7\/10\) et au genou \(5\/10\) : comment ça va maintenant \?.* Si elles ne passent pas, parles-en à un professionnel de santé\./);
  // L'élève parle d'un autre endroit : le genou n'est pas oublié, le dos non plus.
  const back = reply(two, { ...t2, answers: { energy: 4, sleep: 4, stress: 2, hunger: 2, hard: "J'ai mal au dos au bureau" } }, now);
  assert.match(back, /Tes douleurs à l'épaule .* comment ça va maintenant \?.* Tu m'as écrit « J'ai mal au dos au bureau » : /); assert.doesNotMatch(back, /ménagent (?:le genou|l'épaule)[^.]*dis-moi/);
  const knee = E.syncWorld(formOf(START, "julie", FRI, { zone: "genou", score: 6 }), now), k2 = review(knee, "julie", MON, now);
  assert.match(reply(knee, { ...k2, answers: { energy: 4, sleep: 4, stress: 2, hunger: 2, hard: "Le genou tire dans les escaliers" } }, now), /Tu m'as écrit « Le genou tire dans les escaliers »\. Ta douleur au genou \(6\/10\) : comment ça va maintenant \?/);
  // Forme gardée pour soi : le coach reçoit la douleur au seuil, il en demande des nouvelles ; en dessous, il ne sait rien.
  const shut = E.setConsent(START, { clientId: "julie", scope: "forme", value: false }, T(MON, 10));
  assert.notEqual(shut, START);
  for (const score of [3, 6]) { const x = E.syncWorld(formOf(shut, "julie", FRI, { zone: "genou", score }), now), said = reply(x, { ...review(x, "julie", MON, now), answers: null }, now); assert.equal(/genou/.test(said), score >= 4, said); }
});

/* ================= V5C-10 : le volume, sans fausse « première semaine » ================= */

test("V5C-10 : « première semaine notée » seulement si rien n'a été soulevé avant ; après une semaine sautée, on le dit", () => {
  const now = T("2027-01-04", 9), w = E.syncWorld(trained(START, "julie", "2026-12-30"), now), days = E.daysOf(w, "julie");
  assert.deepEqual(E.liftedBefore(days, "2026-12-28"), { last: false, ever: true }, "rien du 21 au 27, mais des mois avant");
  assert.deepEqual(E.liftedBefore(days, "2027-01-04"), { last: true, ever: true });
  assert.deepEqual(E.liftedBefore({ "2026-12-30": days["2026-12-30"] }, "2026-12-28"), { last: false, ever: false }, "vraie première semaine");
});

/* ================= V5C-01 : la séance pas notée survit au programme, aux jours et au format qui changent ================= */

const WED = "2026-12-23", FULL = "tpl-fullbody-debutant", HAUT = "prg_coach_hautbas";
/** Questions encore ouvertes, « 21 Séance A ». @param {World} w @param {string} id @param {number} now */
const open = (w, id, now) => E.unnotedOpen(w, C(w, id), now).map(u => `${u.date.slice(8)} ${u.name}`);
/** Le jour dans l'agenda que montrent la fiche et l'app de l'élève. @param {World} w @param {string} id @param {string} day @param {number} now */
const inWeek = (w, id, day, now) => { const d = E.agendaFor(w, id, now)?.days.find(x => x.date === day); return d ? [d.status, !!d.absent, !!d.cancelled, d.kind === "repos" && !d.cancelled ? "" : d.name] : []; };
/** Jour après jour, à 8 h. @param {World} w @param {string} from @param {string} to */
const lived = (w, from, to) => { let x = w; for (let k = from; k <= to; k = addDays(k, 1)) x = E.syncWorld(x, T(k, 8)); return x; };
/** Sans les messages ni les versions : ce qui doit être identique après un aller et retour. @param {World} w */
const bare = w => JSON.stringify({ ...w, messages: [], rev: 0 });

test("V5C-01 : « Y revenir » ne fait pas taire la séance de lundi : la file, la fiche, l'argent, et chaque réponse", () => {
  const wrong = E.assignProgram(START, { templateId: FULL, clientIds: ["gerard"] }, T(MON, 9, 35)), now = T(TUE, 8, 5), w = E.syncWorld(wrong, now);
  const before = E.programsBefore(w, "gerard", now)[0], copy = E.programFor(w, "gerard");
  assert.deepEqual([before.name, before.asked, open(w, "gerard", now)], ["Mobilité et dos", [MON], ["21 Séance A"]]);
  const b = E.backToProgram(w, { clientId: "gerard", programId: before.programId }, now), k = card(b, "gerard", MON, now);
  assert.deepEqual([E.programFor(b, "gerard")?.name, open(b, "gerard", now), inWeek(b, "gerard", MON, now)], ["Mobilité et dos", ["21 Séance A"], ["manquee", true, false, "Séance A"]]);
  assert.match(sp(k.why), /Séance en présentiel prévue avec « Full body débutant » : Séance A\. Rien n'est noté/);
  assert.deepEqual(k.actions.map((/** @type {any} */ a) => a.id), ["noter", "decompter", "pas_la"]);
  assert.equal(E.moneyAsks(b, C(b, "gerard"), now).noted, 1, "Activité et le dossier la comptent : jamais « À jour »");
  // Le jour d'après, elle attend encore, et mardi vient s'y ajouter.
  assert.deepEqual(open(E.syncWorld(b, T(WED, 8)), "gerard", T(WED, 8)), ["21 Séance A", "22 Posture et épaules"]);
  // Notée : 55 €, une fois, avec les exercices du programme de ce jour-là ; la suite du programme repris ne bouge pas.
  const n = E.syncWorld(E.logSessionForClient(b, { clientId: "gerard", date: MON }, now), now + 60000), log = E.daysOf(n, "gerard")[MON].sessions[0];
  assert.deepEqual([log.name, log.sessionId, money(n, "gerard").due.length, open(n, "gerard", now), inWeek(n, "gerard", MON, now)[0]], ["Séance A", copy?.sessions[0].id, money(b, "gerard").due.length + 1, [], "faite"]);
  assert.equal(E.agendaFor(n, "gerard", now)?.today.name, "Posture et épaules");
  // Elle a pu se faire avec le programme repris : ses séances se choisissent aussi.
  const own = /** @type {any} */ (E.programFor(b, "gerard")).sessions[0].id, m = E.logSessionForClient(b, { clientId: "gerard", date: MON, sessionId: own }, now);
  assert.deepEqual([E.programsOn(b, "gerard", MON).map(p => p.name), E.daysOf(m, "gerard")[MON].sessions[0].sessionId], [["Full body débutant", "Mobilité et dos"], own]);
  // Pas eu lieu, facturée quand même, puis remise dans la file : la question revient, l'argent d'avant aussi.
  for (const [act, due] of /** @type {[string, number][]} */ ([["pas_la", 0], ["decompter", 1]])) {
    const r = E.syncWorld(E.resolveCard(b, k.id, act, now), now + 60000), back = E.cardBack(r, { cardId: k.id }, now + 120000);
    assert.deepEqual([open(r, "gerard", now), money(r, "gerard").due.length - money(b, "gerard").due.length], [[], due], act);
    assert.deepEqual([open(back, "gerard", now), money(back, "gerard")], [["21 Séance A"], money(b, "gerard")], `${act}, remise`);
  }
});

test("V5C-01 : revenu plus tard, chaque séance prévue avec le coach reste à dire, et aucune autre ; prévue par les deux, celle du programme repris", () => {
  const now = T(SAT, 9), w = lived(E.assignProgram(START, { templateId: FULL, clientIds: ["gerard"] }, T(MON, 9, 35)), TUE, SAT);
  assert.deepEqual(open(w, "gerard", now), ["21 Séance A", "23 Séance A", "25 Séance A"]);
  const b = E.backToProgram(w, { clientId: "gerard", programId: "prg_gerard" }, now);
  assert.deepEqual(open(b, "gerard", now), ["21 Séance A", "23 Séance A", "25 Posture et épaules"], "mardi, l'app n'annonçait rien : elle ne demande rien");
  assert.deepEqual(E.programsOn(b, "gerard", FRI).map(p => p.name), ["Mobilité et dos", "Full body débutant"]);
  assert.match(sp(card(b, "gerard", FRI, now).why), /^Séance en présentiel prévue : Posture et épaules\./);
  assert.deepEqual([MON, TUE, WED].map(k => inWeek(b, "gerard", k, now)[0]), ["manquee", "repos", "manquee"]);
  // Rien de manqué tant que rien n'est dit : la semaine compte ce qui était prévu avec le coach, et le laisse de côté.
  const t = E.weekTally(C(b, "gerard"), E.programFor(b, "gerard"), E.daysOf(b, "gerard"), MON, SAT);
  assert.deepEqual([t.done, unsaidDays(b, C(b, "gerard"), t.missed)], [0, [MON, WED, FRI]]);
  // Entrée d'avant cette règle (`idle` seul) : comme avant, les jours du programme repris.
  const old = { ...b, clients: b.clients.map(c => (c.id === "gerard" ? { ...c, pastPrograms: (c.pastPrograms || []).map(({ rdv, ...e }) => e) } : c)), days: { ...b.days, gerard: Object.fromEntries(Object.entries(b.days.gerard).filter(([k]) => k < MON)) } };
  assert.deepEqual(open(old, "gerard", now), ["22 Posture et épaules", "25 Posture et épaules"]);
});

test("V5C-01 : le soir d'une séance avec le coach, un planning changé (programme, jours, rythme, jours avec lui) laisse la question du lendemain ; repris le soir même, rien ne reste", () => {
  for (const [id, day] of /** @type {[string, string][]} */ ([["gerard", TUE], ["sophie", WED], ["mehdi", SAT]])) {
    const w = lived(START, MON, day), now = T(day, 18), next = T(addDays(day, 1), 8, 5), p = /** @type {any} */ (E.programFor(w, id)), wd = new Date(`${day}T12:00:00Z`).getUTCDay() || 7, name = E.agendaFor(w, id, now)?.today.name;
    const days = (/** @type {number[]} */ d) => ({ mode: "fixe", days: d }), mixed = C(w, id).format === "hybride";
    /** @type {[string, World, ((x: World) => World)?][]} */
    const ways = [
      ["autres jours", E.updateProgram(w, { program: { ...p, schedule: days([(wd % 7) + 1]) } }, now), x => E.updateProgram(x, { program: { ...E.programFor(x, id), schedule: p.schedule } }, now + 60000)],
      ["rythme libre", E.updateProgram(w, { program: { ...p, schedule: { mode: "souple", perWeek: 2 } } }, now), x => E.updateProgram(x, { program: { ...E.programFor(x, id), schedule: p.schedule } }, now + 60000)],
      .../** @type {[string, World, ((x: World) => World)?][]} */ (mixed ? [["un autre jour avec le coach", E.updateClient(w, { clientId: id, patch: { coachDays: [(wd % 7) + 1] } }, now), x => E.updateClient(x, { clientId: id, patch: { coachDays: C(w, id).coachDays } }, now + 60000)]] : []),
      ["autre programme", E.assignProgram(w, { templateId: id === "gerard" ? FULL : HAUT, clientIds: [id] }, now), x => E.backToProgram(x, { clientId: id, programId: p.id }, now + 60000)],
    ];
    for (const [what, x, undo] of ways) {
      const say = `${id}, ${what}`, n = E.syncWorld(x, next), asks = (/** @type {World} */ y) => open(y, id, next).filter(q => q.startsWith(day.slice(8)));
      assert.notEqual(x, w, say);
      assert.deepEqual([E.todayUnnoted(x, C(x, id), now)?.name, asks(n), inWeek(n, id, day, next).slice(0, 2)], [name, [`${day.slice(8)} ${name}`], ["manquee", true]], say);
      assert.equal(n.decisions.some(d => d.clientId === id && d.data?.date === day && !w.decisions.some(o => o.id === d.id)), false, `${say} : ni décalée ni manquée, on ne sait pas encore`);
      const f = E.logSessionForClient(n, { clientId: id, date: day }, next), a = money(n, id), z = money(f, id);
      assert.deepEqual([E.daysOf(f, id)[day].sessions.map(l => l.name), asks(f), z.due.length - a.due.length, (z.used || 0) - (a.used || 0)], [[name], [], id === "gerard" ? 1 : 0, id === "gerard" ? 0 : 1], say);
      if (undo) { const u = undo(x); /* pas une séance de plus à noter, pas un jour de plus en mémoire */ assert.deepEqual([E.daysOf(u, id), E.agendaFor(u, id, now)?.today.name], [E.daysOf(w, id), name], `${say}, repris le soir même`); if (what === "autre programme") assert.equal(bare(u), bare(w), say); }
    }
    // Un autre format vaut dès aujourd'hui (C17) : la feuille « Modifier la fiche » demande avant (tests/views/coach-v8.test.js).
    const far = E.updateClient(w, { clientId: id, patch: { format: "distance" } }, now);
    assert.deepEqual([E.todayUnnoted(w, C(w, id), now)?.name, E.todayUnnoted(far, C(far, id), now), E.daysOf(far, id)], [name, null, E.daysOf(w, id)]);
  }
});

test("V5C-01 : assigné et repris le jour même, un essai ne pose aucune question ; l'élève qui la fait dans son app, elle se compte", () => {
  const w = E.assignProgram(START, { templateId: FULL, clientIds: ["gerard"] }, T(MON, 9, 35)), b = E.backToProgram(w, { clientId: "gerard", programId: "prg_gerard" }, T(MON, 10));
  assert.deepEqual([bare(b), open(E.syncWorld(b, T(TUE, 8)), "gerard", T(TUE, 8))], [bare(START), []]);
  // Mardi soir, ses jours changent ; il la termine quand même dans son app, avec le coach : 55 €, tout seuls.
  const d = lived(START, MON, TUE), p = E.programFor(d, "gerard"), x = E.updateProgram(d, { program: { ...p, schedule: { mode: "fixe", days: [3, 5] } } }, T(TUE, 9)), sid = /** @type {any} */ (p).sessions[1].id;
  let at = T(TUE, 18), y = E.startSession(x, { clientId: "gerard", sessionId: sid }, at);
  for (const it of /** @type {any} */ (E.todayFor(y, "gerard", at)).items) for (const s of it.sets) y = E.logSet(y, { clientId: "gerard", ...asDone(s, it.itemId) }, (at += 60000));
  y = E.syncWorld(E.finishSession(y, { clientId: "gerard", rpe: 5 }, at + 60000), at + 120000);
  assert.deepEqual([money(y, "gerard").due.length - money(d, "gerard").due.length, open(E.syncWorld(y, T(WED, 8)), "gerard", T(WED, 8))], [1, []]);
});

/* ================= V5C-02, V5C-03 : plusieurs mois payés d'un coup, au centime ================= */

/** Un versement sur la prochaine échéance, le surplus sur les mois d'après. @param {World} w @param {string} id @param {number} amount @param {number} [now] */
const pour = (w, id, amount, now = T(MON, 10)) => E.syncBilling(E.takePayment(w, { clientId: id, key: `ech:${C(w, id).billing.nextDue}`, amount, keep: true, spill: true, paidOn: E.todayOf(C(w, id), now) }, now), id, now);
/** @param {World} w @param {string} id */
const months = (w, id) => E.monthsAhead(C(w, id)).map(m => `${E.moisOf(m.key)}${m.left ? ` −${m.left / 100}` : ""}`);

test("V5C-02 : 500 € d'Hugo, 400 € de Julie : le mois à moitié payé garde son reste, au centime, et la suite est celle que le moteur demandera", () => {
  assert.deepEqual([months(START, "hugo"), months(pour(START, "hugo", 500), "hugo"), months(pour(START, "julie", 400), "julie")], [[], ["décembre", "janvier", "février −100"], ["décembre", "janvier", "février −50"]]);
  assert.equal(sp(E.monthsText(E.monthsAhead(C(pour(START, "hugo", 500), "hugo")))), "Il reste 100 € à payer pour février ; décembre et janvier sont déjà payés.");
  for (const [id, price] of /** @type {const} */ ([["hugo", 200], ["julie", 150], ["karim", 200]])) for (const k of [0.5, 0.995, 1, 1.01, 2, 2.5, 3, 4.25, 6]) {
    const amount = Math.round(price * k * 100) / 100, w = pour(START, id, amount), c = C(w, id), list = E.monthsAhead(c), text = sp(E.monthsText(list)), asked = /** @type {string} */ (E.nextAskedDue(c));
    const open = c.billing.payments.filter(p => p.status !== "paye" && (p.of || "") > MON).reduce((n, p) => n + Math.round(p.amount * 100), 0);
    assert.equal(list.reduce((n, m) => n + m.left, 0), open, `${id} ${amount} € : ce qui reste`);
    for (const m of list) assert.equal(new RegExp(`${E.moisOf(m.key)}[^.;]* (est|sont) déjà payé`, "i").test(text) && m.left > 0, false, `${id} ${amount} € : ${text}`);
    // Au jour dit, le moteur demande un mois entier ; avant, rien de plus.
    const y = E.syncBilling(w, id, T(asked, 12)), had = new Set(c.billing.payments.map(p => p.id));
    assert.deepEqual(C(y, id).billing.payments.filter(p => !had.has(p.id)).map(p => [p.date, p.amount]), [[asked, price]], `${id} ${amount} €`);
  }
});

test("V5C-02 : en pause, chaque mois payé d'avance passe à la première échéance libre d'après, et son reste avec lui", () => {
  for (const [amount, want] of /** @type {const} */ ([[300, ["janvier −100", "février"]], [500, ["janvier", "février −100", "mars"]]])) {
    const w = E.setClientStatus(pour(START, "hugo", amount), { clientId: "hugo", status: "en_pause", until: "2027-01-05" }, T(MON, 11)), c = C(w, "hugo");
    assert.deepEqual(months(w, "hugo"), want);
    const back = E.syncWorld(E.setClientStatus(E.syncWorld(w, T("2026-12-29")), { clientId: "hugo", status: "actif" }, T("2027-01-05")), T("2027-01-05"));
    for (const m of E.monthsAhead(c)) { const y = C(E.syncBilling(back, "hugo", T(m.key, 12)), "hugo"); assert.deepEqual([E.duePaid(y, m.key), E.dueLeft(y, m.key)], [true, m.left], `${amount} €, ${m.key}`); }
  }
});

test("V5C-03 : forfait par erreur, puis retour au mois : les mêmes mois payés, la même prochaine échéance", () => {
  for (const [id, amount, day] of /** @type {const} */ ([["hugo", 500, MON], ["julie", 400, MON], ["julie", 400, "2027-01-19"], ["karim", 200, MON]])) {
    const now = T(day, 9, 30), w = E.syncWorld(pour(START, id, amount), now), today = E.todayOf(C(w, id), now), b = C(w, id).billing;
    const x = E.changeFormula(w, { clientId: id, formula: "forfait", price: 465, sessionsTotal: 10, sessionsUsed: 0, start: today, nextDue: null, carry: 0 }, now), back = /** @type {any} */ (E.dueBack(C(x, id), today));
    const y = E.syncBilling(E.changeFormula(x, { clientId: id, undo: true, formula: "mensuel", price: b.price, nextDue: back.next, start: today }, now + 60000), id, now + 60000);
    assert.deepEqual([E.monthsAhead(C(y, id)), E.nextAskedDue(C(y, id)), C(y, id).billing.payments], [E.monthsAhead(C(w, id)), E.nextAskedDue(C(w, id)), b.payments], `${id} ${day}`);
  }
});

test("V5C-02 : payé d'avance et pas encore fait : un mois, une séance payés en partie sont dits tels quels", () => {
  const off = E.changeFormula(pour(START, "hugo", 500), { clientId: "hugo", formula: "forfait", price: 465, sessionsTotal: 10, sessionsUsed: 0, start: MON, nextDue: null, carry: 0 }, T(MON, 11));
  assert.equal(sp(E.prepaidText(E.strandedOf(C(off, "hugo"), T(MON, 11)))), "Déjà payé, pas encore fait : 3 mois, dont 1 payé en partie (500 €).");
  assert.equal(sp(E.prepaidText(E.prepaidOf(C(pour(START, "hugo", 400), "hugo"), T(MON, 11)))), "Déjà payé, pas encore fait : 2 mois (400 €).");
  assert.equal(sp(E.prepaidText(E.prepaidOf(C(pour(START, "hugo", 100), "hugo"), T(MON, 11)))), "Déjà payé, pas encore fait : 1 mois, payé en partie (100 €).");
  const half = E.takePayment(START, { clientId: "gerard", key: "avance", amount: 82.5, keep: true, spill: true, paidOn: MON }, T(MON, 10));
  assert.equal(sp(E.prepaidText(E.prepaidOf(C(half, "gerard"), T(MON, 11)))), "Déjà payé, pas encore fait : 2 séances, dont 1 payée en partie (82,50 €).");
});

/* ================= V5C-06 : ni l'heure ni la durée d'une séance notée par le coach ne sont inventées ================= */

test("V5C-06 : notée par le coach, aujourd'hui ou pour un jour passé : aucune durée, aucune heure ; ses records et l'argent suivent", () => {
  const p = /** @type {any} */ (E.programFor(START, "gerard")), item = p.sessions[0].blocks.find((/** @type {any} */ b) => b.type === "series").items[0], sets = [{ itemId: item.id, reps: 8 }, { itemId: item.id, reps: 9 }];
  for (const [date, now] of /** @type {const} */ ([[TUE, T(TUE, 11, 20)], [TUE, T("2026-12-24", 9)], [TUE, T(TUE, 5)]])) {
    const w = E.logSessionForClient(E.syncWorld(START, now), { clientId: "gerard", date, sessionId: p.sessions[0].id, sets }, now), log = /** @type {any} */ (E.daysOf(w, "gerard")[date].sessions).find((/** @type {any} */ l) => l.by === "coach");
    assert.deepEqual([log.status, log.sets.length, E.timeKnown(log), E.activeMinutes(log), E.sessionList(E.daysOf(w, "gerard"), 5)[0].minutes], ["faite", 2, false, null, undefined]);
    assert.ok(log.endedAt - log.startedAt < 1000 && log.startedAt <= now && log.sets.every((/** @type {any} */ s, /** @type {number} */ i) => s.at >= log.startedAt && (!i || s.at > log.sets[i - 1].at)), "rien ne dure, les séries gardent leur ordre");
    assert.equal(money(w, "gerard").due.length - money(START, "gerard").due.length, 1);
  }
  // Une douleur dite chez lui le matin, la séance notée ensuite par le coach : elle n'est jamais dite « pendant la séance ».
  const hurt = E.saveReadiness(E.syncWorld(START, T(TUE, 8)), { clientId: "gerard", sleep: 2, energy: 2, pain: { zone: "genou", score: 6 } }, T(TUE, 10, 40)), noted = E.logSessionForClient(hurt, { clientId: "gerard", date: TUE }, T(TUE, 11, 20));
  const why = (/** @type {World} */ w, /** @type {number} */ t) => E.queue(w, t).filter(k => k.clientId === "gerard" && k.type === "securite").map(k => sp(k.why)).join(" ");
  assert.equal(why(noted, T(TUE, 11, 30)), "Douleur signalée ce matin, 10 h 40, au-dessus de ton seuil (4/10).");
});

test("V5C-06 : reprise d'une séance ouverte dans l'app de l'élève : ce qu'il y a noté reste son dernier signe de vie, à la vraie heure", () => {
  const w0 = E.syncWorld(START, T(TUE, 8)), it = /** @type {any} */ (E.todayFor(w0, "gerard", T(TUE, 18))).items[0];
  let w = E.startSession(w0, { clientId: "gerard" }, T(TUE, 18)); w = E.logSet(w, { clientId: "gerard", ...asDone(it.sets[0], it.itemId) }, T(TUE, 18, 6));
  const n = E.logSessionForClient(w, { clientId: "gerard", date: TUE }, T("2026-12-23", 9)), log = /** @type {any} */ (E.daysOf(n, "gerard")[TUE].sessions)[0];
  assert.deepEqual([log.by, log.startedAt, E.activeMinutes(log)], ["coach", T(TUE, 18), null]);
  assert.equal(lastEntryAt(E.daysOf(n, "gerard")[TUE]), T(TUE, 18, 6));
});

test("suivi arrêté : un rendez-vous gardé avec le coach ne suit pas dans l'espace solo, et rien n'y est « pas noté »", () => {
  const id = "karim", day = "2026-12-19", prg = /** @type {any} */ (E.programFor(START, id));
  /** @type {World} */
  const w = { ...START, days: { ...START.days, [id]: { ...START.days[id], [day]: { date: day, sessions: [], rdv: { programId: prg.id, sessionId: prg.sessions[0].id, name: prg.sessions[0].name } } } } };
  assert.ok(E.agendaFor(w, id, T(MON, 10)).days.some(d => d.date === day && d.absent), "chez le coach, la question est posée");
  const solo = /** @type {World} */ (E.soloWorldFrom(E.leaveCoach(w, { clientId: id }, T(MON, 11)), id, T(MON, 11, 1)));
  assert.equal(/** @type {any} */ (solo.days[id][day] || {}).rdv, undefined);
  assert.ok(!E.agendaFor(solo, id, T(MON, 12)).days.some(d => d.absent));
});
