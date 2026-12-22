// @ts-check
// Le coach insupportable, passage 5 : ce que ses écrans disent (V5C-01 à V5C-04, V5C-06, petites finitions) ; les vrais composants, sans navigateur.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { addDays, tsAt } from "../../src/lib/dates.js";
import { oneDot } from "../../src/lib/format.js";
import { polite } from "../../src/lib/greet.js";
import { html } from "../../src/lib/html.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { store } from "../../src/lib/store.js";
import { Screen } from "../../src/ui/screen.js";
import { LogSessionSheet } from "../../src/views/coach/client-today.js";
import { payBadge, rowSub, dueText } from "../../src/views/coach/activity.js";
import { activityOf, invitesText, nb, pauseMoneyText } from "../../src/views/coach/activity-data.js";
import { groupWords } from "../../src/views/coach/away.js";
import { ActivitySection, BillingSheet, RenewSheet } from "../../src/views/coach/client-admin.js";
import { ficheEffects } from "../../src/views/coach/client-edit.js";
import { KeptDays, keptText } from "../../src/views/coach/kept-days.js";
import { LINK_SLOT, NAME_SLOT, createInvite, fillMessage, initialForm, inviteMessage, startFollow } from "../../src/views/coach/invite-data.js";
import { aheadText, dueHint, dueSaid, nextDueText } from "../../src/views/coach/money-words.js";
import { templateOr } from "../../src/views/coach/queue-ai.js";
import { clientDossier } from "../../src/views/coach/settings-backup.js";
import { DoneToday } from "../../src/views/student/session-end.js";
import { histLine } from "../../src/views/student/sessions.js";
import { HistorySheet } from "../../src/views/student/sessions-sheets.js";
import { backSaid } from "../../src/views/coach/program-back.js";
import { rendu } from "../rendu.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Client} Client */
const MON = "2026-12-21", TUE = "2026-12-22", SAT = "2026-12-26", TZ = "Europe/Paris";
/** @param {string} k @param {number} [h] @param {number} [m] */
const T = (k, h = 9, m = 0) => tsAt(k, h, m, TZ);
const START = E.syncWorld(simulate({ seed: 20261220, now: T(MON, 9, 30) }), T(MON, 9, 30));
/** @param {World} w @param {string} id */
const C = (w, id) => /** @type {Client} */ (E.clientOf(w, id));
/** Espaces insécables rendues simples. @param {unknown} s */
const sp = s => String(s ?? "").replace(/[\u00a0\u202f]/g, " ");

/* ================= V5C-01 : revenir au programme d'avant, avec une séance pas notée ================= */

/** Ce que dit la feuille « Revenir à … ». @param {World} w @param {string} id @param {number} now */
const said = (w, id, now) => sp(backSaid(w, C(w, id), E.programsBefore(w, id, now)[0], now));

test("V5C-01 : « Revenir à … » dit ce qui reste à noter ; le jour même, qu'une séance déjà faite se note d'abord", () => {
  let w = E.assignProgram(START, { templateId: "tpl-fullbody-debutant", clientIds: ["gerard"] }, T(MON, 9, 35));
  assert.match(said(w, "gerard", T(MON, 9, 50)), /« Full body débutant » s'en va : aucune séance n'a été notée avec\. Gérard le lira dans votre fil\.$/, "repris aussitôt : rien n'a pu avoir lieu");
  assert.match(said(w, "gerard", T(MON, 18)), /votre fil\. Sa séance d'aujourd'hui avec toi part aussi : si elle a eu lieu, note-la d'abord\.$/);
  w = E.syncWorld(w, T(TUE, 8));
  assert.match(said(w, "gerard", T(TUE, 8, 5)), /« Full body débutant » s'en va\. Gérard le lira dans votre fil\. La séance d'hier n'est pas notée : elle t'attend toujours dans « À traiter »\.$/);
  for (let k = "2026-12-23"; k <= SAT; k = addDays(k, 1)) w = E.syncWorld(w, T(k, 8));
  assert.match(said(w, "gerard", T(SAT, 9)), /Les séances de lundi, de mercredi et d'hier ne sont pas notées : elles t'attendent toujours dans « À traiter »\.$/);
  // Aucune question en attente (déjà répondu) : rien de plus à lire.
  for (const u of E.unnotedOpen(w, C(w, "gerard"), T(SAT, 9))) w = E.resolveCard(w, u.id, "pas_la", T(SAT, 9));
  assert.doesNotMatch(said(w, "gerard", T(SAT, 9, 5)), /À traiter|note-la/);
});

test("V5C-01 : la feuille de note, ce jour-là, montre les séances des deux programmes, chacun nommé, et la bonne est déjà choisie", async () => {
  const now = T(TUE, 9), w0 = E.syncWorld(E.assignProgram(START, { templateId: "tpl-fullbody-debutant", clientIds: ["gerard"] }, T(MON, 9, 35)), now), w = E.backToProgram(w0, { clientId: "gerard", programId: "prg_gerard" }, now);
  await store.init(/** @type {any} */ ({ ...w, ns: "test" })).catch(() => {});
  const v = rendu(() => html`<${Screen}><${LogSessionSheet} w=${store.get()} clientId="gerard" date=${MON} now=${now} onClose=${() => {}} /><//>`), text = sp(v.text());
  assert.match(text, /« Full body débutant ».*Séance A.*Séance B.*Séance C.*Ou avec « Mobilité et dos ».*Dos et hanches.*Posture et épaules/);
  const on = () => v.nodes((/** @type {any} */ n) => n.type === "button" && n.props["aria-pressed"] === "true").map((/** @type {any} */ n) => sp(n.text).trim());
  assert.ok(on().includes("Séance A"), on().join());
  assert.match(text, /Un paiement de 55 € est créé/);
  // Un jour ordinaire : un seul programme, sans titre.
  const plain = rendu(() => html`<${Screen}><${LogSessionSheet} w=${store.get()} clientId="gerard" date=${TUE} now=${now} onClose=${() => {}} /><//>`);
  assert.doesNotMatch(sp(plain.text()), /Ou avec|« Mobilité et dos »/);
});

test("V5C-01 : « Modifier la fiche », le jour d'une séance avec lui pas notée : passer à distance dit de la noter d'abord", () => {
  const w = E.syncWorld(START, T(TUE, 8)), now = T(TUE, 18), say = (/** @type {World} */ x, /** @type {any} */ patch) => ficheEffects(x, C(x, "gerard"), patch, now, false).map(e => sp(e.text)).join(" | ");
  assert.match(say(w, { format: "distance" }), /Sa séance d'aujourd'hui avec toi n'est pas notée : si elle a eu lieu, note-la d'abord\. Ensuite, elle ne te sera plus proposée\./);
  assert.match(say(w, { format: "hybride", coachDays: [5] }), /note-la d'abord/);
  assert.doesNotMatch(say(w, { format: "hybride", coachDays: [2, 5] }), /note-la d'abord/, "le mardi reste avec lui : elle sera demandée demain");
  assert.doesNotMatch(say(w, { level: "complet" }), /note-la d'abord/);
  assert.doesNotMatch(say(E.logSessionForClient(w, { clientId: "gerard", date: TUE }, T(TUE, 17)), { format: "distance" }), /note-la d'abord/, "déjà notée");
});

/* ================= V5C-02, V5C-03 : plusieurs mois payés d'un coup ================= */

/** @param {World} w @param {string} id @param {number} amount @param {number} [now] @param {string} [key] */
const pour = (w, id, amount, now = T(MON, 10), key = `ech:${C(w, id).billing.nextDue}`) => E.syncBilling(E.takePayment(w, { clientId: id, key, amount, keep: true, spill: true, paidOn: E.todayOf(C(w, id), now) }, now), id, now);
/** La ligne d'Activité : téléphone, tableau, pastille. @param {World} w @param {string} id @param {number} now */
const line = (w, id, now) => { const r = /** @type {any} */ (activityOf(w, now).rows.find(x => x.client.id === id)), day = E.todayOf(C(w, id), now); return [rowSub(r, day), dueText(r, day), payBadge(r, day)?.label].map(sp); };

test("V5C-02 : la carte et Activité disent le mois à moitié payé, jamais « déjà payé »", () => {
  const now = T(MON, 10), hugo = pour(START, "hugo", 500), julie = pour(START, "julie", 400);
  assert.equal(sp(nextDueText(C(hugo, "hugo"), MON)), "Prochaine échéance : dim. 28 mars, puis le 28 de chaque mois. Il reste 100 € à payer pour février ; décembre et janvier sont déjà payés.");
  assert.equal(sp(nextDueText(C(julie, "julie"), MON)), "Prochaine échéance : dim. 28 mars, puis le 28 de chaque mois. Il reste 50 € à payer pour février ; décembre et janvier sont déjà payés.");
  assert.equal(sp(nextDueText(C(pour(START, "hugo", 600), "hugo"), MON)), "Prochaine échéance : dim. 28 mars, puis le 28 de chaque mois. Décembre, janvier et février sont déjà payés.");
  assert.equal(sp(nextDueText(C(pour(START, "hugo", 1100), "hugo"), MON)), "Prochaine échéance : lun. 28 juin, puis le 28 de chaque mois. Il reste 100 € à payer pour mai ; les 5 autres mois d'avance sont payés.");
  assert.equal(sp(nextDueText(C(pour(START, "hugo", 1000), "hugo"), MON)), "Prochaine échéance : ven. 28 mai, puis le 28 de chaque mois. De décembre à avril, tout est déjà payé.");
  assert.deepEqual(line(hugo, "hugo", now), ["100 € à payer dim. 28 févr. · puis échéance dim. 28 mars", "100 € à payer dim. 28 févr. · puis dim. 28 mars", "Échéance dim. 28 févr."]);
  assert.deepEqual(line(START, "hugo", now), ["200 €/mois · échéance lun. 28 déc.", "Lun. 28 déc.", "À jour"]);
  // Décembre supprimé après coup : la prochaine échéance est la sienne, janvier reste payé.
  const gone = E.removePayment(julie, { clientId: "julie", paymentId: /** @type {any} */ (C(julie, "julie").billing.payments.find(p => p.of === "2026-12-28")).id }, now);
  assert.equal(sp(nextDueText(C(gone, "julie"), MON)), "Prochaine échéance : lun. 28 déc., puis le 28 de chaque mois. Il reste 50 € à payer pour février ; janvier est déjà payé.");
  assert.deepEqual(line(gone, "julie", now), ["150 €/mois · échéance lun. 28 déc.", "Lun. 28 déc.", "Échéance lun. 28 déc."]);
  // En retard, et des mois payés d'avance : le mois en retard n'est pas dit payé.
  assert.doesNotMatch(sp(nextDueText(C(pour(START, "thomas", 300), "thomas"), MON)), /Celles d'avant/);
});

test("V5C-02 : à la séance, au forfait, en pause et avant l'arrivée : payé en partie, c'est dit", () => {
  const now = T(MON, 10), take = (/** @type {number} */ n) => sp(aheadText(C(pour(START, "gerard", n, now, "avance"), "gerard"), now));
  assert.deepEqual([27.5, 55, 82.5].map(take), ["1 séance payée en partie d'avance (27,50 €) : 27,50 € restent à payer, demandés avec elle.", "1 séance payée d'avance (55 €) : elle ne sera pas redemandée.",
    "2 séances d'avance (82,50 €), dont 1 payée en partie : 27,50 € restent à payer, demandés avec elle."]);
  const off = (/** @type {number} */ n, /** @type {string} */ until) => sp(pauseMoneyText(C(E.setClientStatus(pour(START, "hugo", n), { clientId: "hugo", status: "en_pause", ...(until ? { until } : {}) }, T(MON, 11)), "hugo"), MON, { pending: false }));
  assert.equal(off(500, ""), "Son abonnement est suspendu : aucune échéance n'est demandée tant que le suivi est en pause. Les échéances du lun. 28 déc. et du jeu. 28 janv., déjà payées, et celle du dim. 28 févr., payée en partie, compteront pour les premières échéances après la pause. 100 € seront alors demandés.");
  assert.equal(off(500, "2027-01-05"), "Son abonnement est suspendu pendant la pause. L'échéance du lun. 28 déc., déjà payée, comptera pour la première pas encore payée après la pause. Il reste 100 € à payer pour février ; janvier et mars sont déjà payés. Prochaine échéance demandée : mer. 28 avr. (200 €).");
  assert.equal(off(300, "2026-12-26"), "Aucune échéance ne tombe pendant la pause. Il reste 100 € à payer pour janvier ; décembre est déjà payé. Prochaine échéance : dim. 28 févr. (200 €).");
  // Invitation pas encore ouverte : la fiche, la feuille et Activité disent la même chose.
  const said = (/** @type {any} */ f, /** @type {number} */ n) => { const w = createInvite(START, { ...initialForm(START), firstName: "Tom", ...f }, "tom", now), x = n ? pour(w, "tom", n) : w; return [sp(nextDueText(C(x, "tom"), MON, true)), line(x, "tom", now)[0]]; };
  assert.deepEqual([said({ formula: "mensuel", price: 60 }, 0), said({ formula: "mensuel", price: 60 }, 30), said({ formula: "mensuel", price: 60 }, 60), said({ formula: "mensuel", price: 60 }, 150), said({ formula: "forfait", price: 450, sessions: 10 }, 450)], [
    ["Première échéance : le jour où Tom commence. Puis chaque mois.", "60 €/mois · première échéance à son arrivée"],
    ["Première échéance payée en partie : 30 € à payer le jour où Tom commence. Puis chaque mois.", "60 €/mois · 30 € à payer à son arrivée"],
    ["Première échéance déjà payée : rien ne sera demandé le jour où Tom commence. Puis chaque mois.", "60 €/mois · première échéance déjà payée"],
    ["Ses 2 premiers mois sont déjà payés, le 3e en partie : il reste 30 € à payer.", "60 €/mois · première échéance déjà payée"],
    ["Forfait déjà payé : rien ne sera demandé le jour où Tom commence.", "Forfait · 450 € · déjà payé"]]);
});

test("V5C-03 : « Formule et tarif » annonce ce que la fiche dira, avant et après une formule prise par erreur", () => {
  const now = T(MON, 10), w = pour(START, "hugo", 500), c = C(w, "hugo"), due = /** @type {string} */ (c.billing.nextDue);
  const hint = "Le lundi 28 décembre, déjà payé d'avance. Il reste 100 € à payer pour février ; janvier est déjà payé. Ensuite, un paiement est demandé le dimanche 28 mars, puis le 28 de chaque mois.";
  const x = E.changeFormula(w, { clientId: "hugo", formula: "forfait", price: 465, sessionsTotal: 10, sessionsUsed: 0, start: MON, nextDue: null, carry: 0 }, now), back = /** @type {any} */ (E.dueBack(C(x, "hugo"), MON));
  const y = C(E.syncBilling(E.changeFormula(x, { clientId: "hugo", undo: true, formula: "mensuel", price: 200, nextDue: back.next, start: MON }, now), "hugo", now), "hugo");
  assert.deepEqual([sp(dueHint(c, due, MON)), sp(dueHint(y, back.next, MON, { last: back.last })), sp(dueSaid(y, back.next, MON)), sp(nextDueText(y, MON))], [hint, hint, "prochaine échéance le 28 mars", sp(nextDueText(c, MON))]);
  // Rien de payé d'avance : comme avant.
  const h = C(START, "hugo");
  assert.deepEqual([sp(dueHint(h, "2026-12-28", MON)), sp(dueHint(h, "2026-12-28", MON, { last: "2026-11-28" })), sp(dueHint(h, "2026-12-28", MON, { last: "" })), sp(dueSaid(h, "2026-12-28", MON))], [
    "Le lundi 28 décembre, puis le 28 de chaque mois : à chaque échéance, le paiement s'ajoute « en attente ».",
    "Le lundi 28 décembre, puis le 28 de chaque mois : à chaque échéance, le paiement s'ajoute « en attente ». L'abonnement de novembre est déjà noté.",
    "Le lundi 28 décembre, puis le 28 de chaque mois : à chaque échéance, le paiement s'ajoute « en attente ». C'est son échéance d'avant.", "échéance le 28 déc."]);
  // Un seul mois, payé ou à moitié payé.
  assert.equal(sp(dueHint(C(pour(START, "hugo", 200), "hugo"), due, MON)), "Le lundi 28 décembre, déjà payé d'avance. Ensuite, un paiement est demandé le jeudi 28 janvier, puis le 28 de chaque mois.");
  assert.equal(sp(dueHint(C(pour(START, "hugo", 150), "hugo"), due, MON)), "Le lundi 28 décembre, payé en partie d'avance : il reste 50 € à payer. Ensuite, un paiement est demandé le jeudi 28 janvier, puis le 28 de chaque mois.");
});

test("Voisin de V5C-03 : une formule prise par erreur, puis quittée : la séance de ce matin est dans l'abonnement, rien n'est « à voir d'abord »", async () => {
  /** « Formule et tarif », la formule `to` choisie. @param {World} w @param {string} id @param {string} to @param {number} now */
  const sheet = (w, id, to, now) => rendu(() => html`<${MemoryNav} start="/"><${Screen}><${BillingSheet} w=${w} client=${C(w, id)} now=${now} to=${to} onClose=${() => {}} /><//><//>`);
  /** @param {World} w @param {string} id @param {string} formula @param {number} now */
  const change = (w, id, formula, now) => {
    const day = E.todayOf(C(w, id), now), n = E.changeFormula(w, { clientId: id, formula, nextDue: null, start: day, ...(formula === "forfait" ? { price: 465, sessionsTotal: 10, sessionsUsed: 0, carry: 0 } : { price: 50 }) }, now);
    return E.syncBilling(formula === "forfait" ? E.addPayment(n, { clientId: id, amount: 465, date: day, status: "en_attente", label: "Forfait 10 séances", kind: "forfait", of: day }, now) : n, id, now);
  };
  const FIRST = /pas comptées? : à toi de voir d'abord/, NOTE = /pas encore notée.*Note-la d'abord/, now = T(MON, 10);
  // Hugo a fait sa séance ce matin, avant l'erreur : au forfait, elle n'est pas comptée (la fiche le demande) ; de retour au mois, elle est payée.
  for (const wrong of ["forfait", "seance"]) {
    const w = change(START, "hugo", wrong, now);
    assert.equal(E.uncountedSessions(w, C(w, "hugo"), MON).length, 1, wrong);
    assert.doesNotMatch(sp(sheet(w, "hugo", "mensuel", now).text()), FIRST, wrong);
    // Trois jours plus tard aussi.
    let x = w; for (let k = TUE; k <= "2026-12-24"; k = addDays(k, 1)) x = E.syncWorld(x, T(k, 8));
    assert.doesNotMatch(sp(sheet(x, "hugo", "mensuel", T("2026-12-24", 10)).text()), FIRST, `${wrong}, trois jours après`);
  }
  // « Ne plus demander les 465 € » décoché : le forfait était un vrai choix, sa séance serait oubliée.
  const v = sheet(change(START, "hugo", "forfait", now), "hugo", "mensuel", now), row = v.nodes(n => n.type === "button" && /Ne plus demander/.test(sp(n.props["aria-label"] || n.text)))[0] || v.nodes(n => n.props.role === "switch")[0];
  await v.act(() => (row.props.onClick || row.props.onChange)({ preventDefault() {}, stopPropagation() {}, currentTarget: {}, target: { checked: false } }));
  assert.match(sp(v.text()), FIRST);
  // Un vrai changement, d'un forfait de trois semaines : ce qu'il n'a pas compté se voit d'abord.
  const old = { ...START, clients: START.clients.map(c => (c.id === "julie" ? { ...c, billing: /** @type {any} */ ({ formula: "forfait", price: 450, sessionsTotal: 10, sessionsUsed: 0, start: "2026-12-01", payments: [] }) } : c)) };
  assert.match(sp(sheet(old, "julie", "mensuel", now).text()), FIRST);
  // En présentiel, au mois : la séance de mardi pas notée attend dans « À traiter », de retour au mois comme avant ; un vrai changement le dit.
  const month = E.syncWorld({ ...START, clients: START.clients.map(c => (c.id === "gerard" ? { ...c, billing: /** @type {any} */ ({ formula: "mensuel", price: 200, start: "2026-09-28", nextDue: "2027-01-28", payments: [] }) } : c)) }, T(TUE, 8));
  const wed = T("2026-12-23", 9), bad = E.syncWorld(change(month, "gerard", "forfait", T(TUE, 9)), wed);
  assert.match(sp(sheet(E.syncWorld(month, wed), "gerard", "forfait", wed).text()), NOTE, "un vrai changement");
  assert.doesNotMatch(sp(sheet(bad, "gerard", "mensuel", wed).text()), NOTE, "une erreur annulée");
  const back = E.syncBilling(E.changeFormula(bad, { clientId: "gerard", undo: true, formula: "mensuel", price: 200, nextDue: /** @type {any} */ (E.dueBack(C(bad, "gerard"), "2026-12-23")).next, start: "2026-12-23" }, wed), "gerard", wed);
  assert.deepEqual([E.unnotedOpen(back, C(back, "gerard"), wed).map(u => u.date), E.moneyAsks(back, C(back, "gerard"), wed).days.length], [[TUE], 0], "elle attend toujours, sans argent à demander");
});

/* ================= V5C-04 : les jours d'un modèle changés, ceux des élèves gardés ================= */

test("V5C-04 : enregistrer d'autres jours dit qui garde les siens, et où les changer ; rien quand rien n'est gardé", () => {
  /** @param {World} w @param {string} id @param {any} schedule @param {string} [word] */
  const change = (w, id, schedule, word = "élève") => {
    const was = /** @type {any} */ (w.programs.find(p => p.id === id)), n = E.updateProgram(w, { program: { ...was, schedule } }, T(MON, 9, 40));
    // Voulu : les copies ne bougent pas.
    for (const p of w.programs) if (p.templateId === id) assert.deepEqual(/** @type {any} */ (n.programs.find(x => x.id === p.id)).schedule, p.schedule);
    return sp(keptText(n, was, word));
  };
  /** @param {number[]} days */
  const fixe = days => ({ mode: "fixe", days });
  // Mehdi fait déjà mardi, jeudi, samedi : il n'a rien à garder.
  assert.equal(change(START, "prg_coach_fullbody", fixe([2, 4, 6])), "Thomas et Émilie gardent leurs jours : tu les changes sur leur fiche, dans « Programme ».");
  assert.equal(change(START, "prg_coach_hautbas", fixe([2, 4, 5, 6])), "Sarah, Lucas et Hugo gardent leurs jours : tu les changes sur leur fiche, dans « Programme ».");
  assert.equal(change(START, "prg_coach_forme", { mode: "souple", perWeek: 3 }), "Martine, Sophie et Anne gardent leur rythme : tu le changes sur leur fiche, dans « Programme ».");
  assert.equal(change(START, "prg_coach_hautbas", fixe([5, 4, 2, 1])), "", "les mêmes jours, dans un autre ordre");
  // Plus de trois : un nombre, avec le mot du coach. Un seul : son prénom, au singulier ; un programme à venir compte aussi.
  let w = E.assignProgram(START, { templateId: "prg_coach_hautbas", clientIds: ["gerard"], start: "2026-12-28" }, T(MON, 9, 35));
  assert.equal(change(w, "prg_coach_hautbas", fixe([2, 4, 5, 6]), "client"), "4 clients gardent leurs jours : tu les changes sur leur fiche, dans « Programme ».");
  w = { ...w, clients: w.clients.map(c => (["sarah", "lucas", "hugo"].includes(c.id) ? { ...c, status: "termine" } : c)) };
  assert.equal(change(w, "prg_coach_hautbas", fixe([2, 4, 5, 6])), "Gérard garde ses jours : tu les changes sur sa fiche, dans « Programme ».");
  // Personne ne le suit, ou c'est la copie d'un élève : rien.
  assert.equal(change({ ...w, clients: w.clients.map(c => ({ ...c, status: "termine" })) }, "prg_coach_hautbas", fixe([2, 4, 5, 6])), "");
  assert.equal(change(START, "prg_gerard", fixe([1, 3])), "");
});

test("V5C-04 : dans les réglages d'un modèle suivi, c'est dit avant de changer les jours", async () => {
  await store.init(/** @type {any} */ ({ ...START, ns: "test" })).catch(() => {});
  /** @param {string} id @param {string} [word] */
  const says = (id, word = "élève") => sp(rendu(() => html`<${KeptDays} p=${START.programs.find(p => p.id === id)} word=${word} />`).text());
  assert.equal(says("prg_coach_hautbas"), "Ces jours valent pour tes prochains élèves. Les 3 qui ont déjà ce programme gardent les leurs : tu les changes sur leur fiche, dans « Programme ».");
  assert.equal(says("prg_coach_forme", "athlète"), "Ce rythme vaut pour tes prochains athlètes. Les 3 qui ont déjà ce programme gardent le leur : tu le changes sur leur fiche, dans « Programme ».");
  assert.equal(says("prg_gerard"), "", "la copie d'un élève : ses jours sont les siens");
});

/* ================= V5C-06 : une séance notée par le coach : ni heure, ni durée inventées ================= */

/** L'historique, la feuille de la séance et « Séance du jour », dans l'app de l'élève. @param {World} w @param {string} id @param {string} date @param {number} now */
const seen = (w, id, date, now) => {
  const h = /** @type {any} */ (E.sessionList(E.daysOf(w, id), 60, E.programFor(w, id)).find(x => x.date === date)), me = C(w, id), nop = () => {};
  const sheet = rendu(() => html`<${MemoryNav} start="/"><${Screen}><${HistorySheet} me=${me} w=${w} entry=${h} mode="demo" base="/eleve" now=${now} onClose=${nop} /><//><//>`).text();
  const done = rendu(() => html`<${MemoryNav} start="/"><${Screen}><${DoneToday} base="/eleve" me=${me} w=${w} log=${h.log} date=${date} reason="" /><//><//>`).text();
  return { line: sp(histLine(h, E.todayOf(me, now), E.notedBy(w, h.log))), sheet, done };
};

test("V5C-06 : l'élève lit « notée par Léa », sans heure ni durée, dans l'historique, la feuille et la séance du jour", () => {
  const SUN = "2026-12-27", sid = /** @type {any} */ (E.programFor(START, "gerard")).sessions[0], now = T(SUN, 11, 20);
  const w = E.logSessionForClient(E.syncWorld(START, now), { clientId: "gerard", date: SUN, sessionId: sid.id, sets: [{ itemId: sid.blocks.find((/** @type {any} */ b) => b.type === "series").items[0].id, reps: 8 }] }, now), v = seen(w, "gerard", SUN, now);
  assert.match(v.line, /^Aujourd'hui · notée par Léa · /);
  assert.match(v.sheet, /dimanche 27 décembre · notée par Léa /);
  assert.match(v.sheet, /Un chiffre faux \? Dis-le à Léa\./);
  assert.match(v.done, / · notée par Léa · /);
  for (const x of Object.values(v)) assert.doesNotMatch(x, /\d h\b|\d min\b|durée|\b11 h|10 h 20/, x);
  // Séance d'un jour passé, d'avant cette version : « 18 h 00 » et « 1 h » étaient écrits d'office. Rien n'en ressort.
  const day = "2026-12-18", days = E.daysOf(START, "gerard"), old = { ...START, days: { ...START.days, gerard: { ...days, [day]: { ...days[day], sessions: (days[day].sessions || []).map(l => ({ ...l, startedAt: T(day, 18), endedAt: T(day, 19) })) } } } };
  const o = seen(old, "gerard", day, T(MON, 9, 30));
  assert.match(o.line, /^Vendredi dernier · notée par Léa · 6 séries \+ mobilité$|^ven\. 18 déc\. · notée par Léa · 6 séries \+ mobilité$/);
  for (const x of [o.line, o.sheet]) assert.doesNotMatch(x, /18 h|\b1 h\b|durée/, x);
  // Sans les chiffres : ni « 0 série », ni « Un chiffre faux ? ». Sans prénom de coach : « ton coach ».
  const blank = E.logSessionForClient(E.syncWorld(START, now), { clientId: "gerard", date: SUN }, now), b = seen(blank, "gerard", SUN, now);
  assert.match(b.sheet, /Notée sans les chiffres\./); assert.doesNotMatch(b.sheet, /0 série|0 record|chiffre faux/);
  assert.equal(E.notedBy({ ...blank, coach: null }, /** @type {any} */ (E.daysOf(blank, "gerard")[SUN].sessions)[0]), "notée par ton coach");
  // La sienne, faite en direct dans son app : son heure et sa durée restent.
  const lea = E.sessionList(E.daysOf(START, "julie"), 60).find(h => h.minutes), mine = seen(START, "julie", /** @type {any} */ (lea).date, T(MON, 9, 30));
  assert.match(mine.line, / · \d+ min · /); assert.match(mine.sheet, /\d{1,2} h \d{2}/); assert.doesNotMatch(mine.sheet, /notée par/);
  // Le dossier téléchargé par le coach : « avec le coach », sans minutes.
  const text = clientDossier(w, "gerard", now), done = text.split("\n").filter(l => /avec le coach/.test(l));
  assert.ok(done.length > 10); for (const l of done) assert.doesNotMatch(l, /\bmin\b/, l);
});

/* ================= Petites finitions ================= */

/** Une invitation de plus. @param {World} w @param {string} firstName @param {Record<string, any>} [f] @param {number} [now] */
const invited = (w, firstName, f = {}, now = T(MON, 9, 40)) => { const x = /** @type {any} */ (createInvite(w, { ...initialForm(w), firstName, ...f }, `inv-${firstName}`, now)); return /** @type {World} */ (x.world || x); };

test("Finition : « l'arrivée de Julie M. » n'a qu'un point, dans une phrase, un message et une pause ; « … » reste entier", () => {
  assert.deepEqual(["Julie M..", "Le 21 déc..", "Voilà...", "Ça vient…", "Julie M.. Suite", "Rien."].map(oneDot), ["Julie M.", "Le 21 déc.", "Voilà...", "Ça vient…", "Julie M. Suite", "Rien."]);
  const w = ["Mme Leroy", "J", "Julie M."].reduce((x, n) => invited(x, n, { formula: "mensuel", price: 60 }), START), list = activityOf(w, T(MON, 10)).invites;
  assert.equal(sp(nb(`${invitesText(list, c => c.firstName)}.`)), "3 invitations en attente · 180 €/mois, comptées à l'arrivée de Mme Leroy, J et Julie M.");
  // Deux élèves au même prénom : l'initiale finit la phrase, dans la liste et sur la fiche en pause.
  const two = { ...START, clients: START.clients.map(c => (c.id === "julie" ? { ...c, firstName: "Lucas", lastName: "Morel" } : c)) }, off = E.setClientStatus(two, { clientId: "julie", status: "en_pause" }, T(MON, 10));
  assert.equal(sp(E.clientState(off, "julie", T(MON, 10, 5)).sentence), "Suivi en pause, sans date de reprise : rien de prévu pour Lucas M.");
  const far = invited(START, "Julie M."), id = far.clients[far.clients.length - 1].id;
  assert.doesNotMatch(groupWords(far, [id], "élève", "élèves").hint, /\.\./);
});

test("Finition : arrivé une semaine après l'invitation : « depuis le » 28, « Semaine 1 », et un premier bilan six jours plus tard au moins", () => {
  const day = "2026-12-28", now = T(day, 9), id = "inv-Samira", nop = () => {};
  /** @param {World} w @param {number} t */
  const money = (w, t) => sp(rendu(() => html`<${MemoryNav} start="/"><${Screen}><${ActivitySection} w=${w} client=${C(w, id)} now=${t} /><//><//>`).text());
  for (const [formula, price] of /** @type {const} */ ([["mensuel", 60], ["forfait", 450], ["seance", 55]])) {
    const w = E.syncWorld(invited(START, "Samira", { formula, price }), now), pay = C(w, id).billing;
    assert.doesNotMatch(money(w, now), /depuis le/, "pas encore commencé : rien ne court");
    const n = startFollow(w, id, now), c = C(n, id);
    assert.match(money(n, now), new RegExp(`${price} € (par mois|le forfait|la séance) · depuis le lun\\. 28 déc\\.`), formula);
    assert.match(/** @type {string} */ (E.clientState(n, id, now).detail), /^Semaine 1\b/);
    assert.deepEqual([c.since, c.billing && c.billing.start], [day, pay && pay.start], "le début de la formule, lui, ne bouge pas : l'argent en dépend");
    for (let k = day; k <= "2027-01-12"; k = addDays(k, 1)) assert.equal(E.checkinOpen(c, E.currentCheckin(c, k).week), k >= "2027-01-04", `${formula}, bilan le ${k}`);
  }
  // Le forfait, dans « Formule et tarif » et « Renouveler » : le même jour ; enregistré sans y toucher, rien ne bouge.
  const w = startFollow(E.syncWorld(invited(START, "Samira", { formula: "forfait", price: 450 }), now), id, now), later = T("2027-01-05", 9);
  const sheets = [BillingSheet, RenewSheet].map(S => sp(rendu(() => html`<${MemoryNav} start="/"><${Screen}><${S} w=${w} client=${C(w, id)} now=${later} onClose=${nop} /><//><//>`).text()));
  assert.match(sheets[0], /Le lundi 28 décembre/); assert.match(sheets[1], /depuis le lun\. 28 déc\./);
  // Venu en salle avant d'avoir ouvert l'app : suivi depuis cette première séance-là.
  const tue = T(TUE, 19), came = E.logSessionForClient(E.syncWorld(invited(START, "Samira", { formula: "seance", price: 55, format: "presentiel" }), tue), { clientId: id, date: TUE }, tue);
  assert.match(money(came, tue), /depuis le mar\. 22 déc\./);
  const both = startFollow(E.syncWorld(came, now), id, now);
  assert.equal(C(both, id).since, TUE); assert.match(money(both, now), /depuis le mar\. 22 déc\./);
  // Une autre formule, prise plus tard : depuis ce jour-là. Un élève jamais invité : le début de sa formule, comme avant.
  const other = E.changeFormula(both, { clientId: id, formula: "mensuel", price: 100, start: "2027-01-05", nextDue: "2027-01-05" }, later);
  assert.match(money(other, later), /depuis le mar\. 5 janv\./);
  assert.equal(E.formulaSince(C(START, "gerard"), E.daysOf(START, "gerard")), /** @type {any} */ (C(START, "gerard").billing).start);
  // Monde d'avant cette version : arrivé le 28, suivi écrit « depuis » l'invitation. L'argent dit vrai aussi.
  const old = { ...startFollow(w, id, now) }, was = { ...old, clients: old.clients.map(c => (c.id === id ? { ...c, since: MON } : c)) };
  assert.match(money(was, now), /depuis le lun\. 28 déc\./);
});

test("Finition : avec « Mme » ou « M. », les textes écrits d'avance disent « Bonjour » ; un prénom garde « Salut », et les mots du coach restent les siens", () => {
  const link = "https://exemple.fr/i/ABC234";
  for (const n of ["Mme Leroy", "M. Durand", "M.Durand", "Monsieur Durand", "Dr Petit", "Mlle Roux"]) assert.match(inviteMessage(n, link), new RegExp(`^Bonjour ${n.replace(".", "\\.")} ! Je t'ai préparé`));
  for (const n of ["Nadia", "Mamadou", "Prune", "Maîtena", "M", "Marie M."]) assert.match(inviteMessage(n, link), new RegExp(`^Salut ${n.replace(".", "\\.")} ! `));
  assert.match(inviteMessage("", link), /^Salut ! /);
  // Le message pour tous, retouché : la salutation de l'app suit la personne ; celle du coach est la sienne.
  const mine = inviteMessage(NAME_SLOT, LINK_SLOT).replace("2 minutes", "deux minutes");
  assert.match(fillMessage(mine, "Mme Leroy", link), /^Bonjour Mme Leroy ! /); assert.match(fillMessage(mine, "Nadia", link), /^Salut Nadia ! /);
  assert.equal(fillMessage("Coucou [prénom], c'est Léa : [lien]", "Mme Leroy", link), `Coucou Mme Leroy, c'est Léa : ${link}`);
  // Chaque réponse prête de la file, et le modèle du copilote.
  const w = { ...START, clients: START.clients.map(c => ({ ...c, firstName: `Mme ${c.lastName}` })) }; let greeted = 0;
  for (let k = MON; k <= "2027-01-11"; k = addDays(k, 3)) for (const q of E.queue(E.syncWorld(w, T(k, 9)), T(k, 9), { split: true })) {
    const said = E.draftFor(w, q, T(k, 9));
    assert.doesNotMatch(said, /^(Salut|Coucou) Mme/, `${q.id} : ${said}`); if (/^Bonjour Mme/.test(said)) greeted++;
  }
  assert.ok(greeted > 20, String(greeted));
  const F = { templateDraft: () => ({ text: "Coucou Mme Leroy, tout va bien de ton côté ?" }) };
  assert.equal(templateOr(F, "relancer", /** @type {any} */ ({}), ""), "Bonjour Mme Leroy, tout va bien de ton côté ?");
  assert.equal(polite("Salut Mehdi, bien vu avec Mme Leroy."), "Salut Mehdi, bien vu avec Mme Leroy.");
});
