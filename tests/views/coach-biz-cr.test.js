// @ts-check
// Lot « coach-biz » (persona coach v2) : invitation pas encore ouverte (rien de compté avant l'arrivée, « a commencé »),
// projection retard compris, première séance découverte dite au coach, absence décomptée dite telle quelle, fin du
// forfait d'après l'agenda (la même dans la file et dans Activité), un seul format d'argent.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as E from "../../src/engine/index.js";
import { tsAt } from "../../src/lib/dates.js";
import { simulate } from "../../src/demo/simulate.js";
import { DEMO_SEED } from "../../src/config.js";
import { activityOf, forfaitOf, invitesText, invitePending, activeNowOf } from "../../src/views/coach/activity-data.js";
import { initialForm, createInvite, discoveryOf, discoveryForForm, discoveryText, startFollow } from "../../src/views/coach/invite-data.js";

const TZ = "Europe/Paris";
const NOW = tsAt("2026-12-21", 9, 30, TZ);
const demo = () => simulate({ seed: DEMO_SEED, now: NOW });
/** @param {any} w @param {string} first */
const byName = (w, first) => w.clients.find((/** @type {any} */ c) => c.firstName === first);
/** Nadia, invitée ce matin (Essentiel, à distance, 150 € par mois). @param {any} w */
const withNadia = w => createInvite(w, { ...initialForm(w), firstName: "Nadia", formula: "mensuel", price: 150 }, "cli_nadia", NOW);

test("CR-04 invitation pas encore ouverte : ni attendu, ni élève actif, ni projection ; dite à part", () => {
  const w = demo();
  const n = withNadia(w);
  const a0 = activityOf(w, NOW), a1 = activityOf(n, NOW);
  assert.equal(a1.expected, a0.expected, "« Attendu ce mois » inchangé");
  assert.equal(a1.active, a0.active, "« Élèves actifs » inchangé");
  assert.equal(a1.projection?.endOfYear, a0.projection?.endOfYear, "projection inchangée");
  assert.deepEqual(a1.invites.map(i => i.client.id), ["cli_nadia"]);
  assert.equal(invitesText(a1.invites), "1 invitation en attente · 150\u00a0€/mois, comptée à l'arrivée de Nadia");
  const row = a1.rows.find(r => r.client.id === "cli_nadia");
  assert.ok(row && row.waiting && row.nextDue === null, "ligne : pas d'échéance avant l'arrivée");
  // Plusieurs : montants regroupés par formule, sans genre supposé.
  const m = createInvite(n, { ...initialForm(n), firstName: "Inès", formula: "forfait", price: 450 }, "cli_ines", NOW);
  assert.equal(invitesText(activityOf(m, NOW).invites), "2 invitations en attente · 150\u00a0€/mois et 450\u00a0€ le forfait, comptées à l'arrivée de Nadia et Inès");
  assert.equal(invitesText([]), "");
  // Le même test pour la liste des élèves et Moi (« Coach · 18 élèves actifs ») : calculé au même endroit.
  const nadia = byName(n, "Nadia");
  assert.equal(invitePending(n, nadia), true);
  assert.equal(activeNowOf(n, nadia), false);
  assert.equal(n.clients.filter((/** @type {any} */ c) => activeNowOf(n, c)).length, a1.active, "Moi = Activité");
  const s = startFollow(n, "cli_nadia", NOW);
  assert.equal(invitePending(s, byName(s, "Nadia")), false, "arrivée : plus en attente");
  assert.equal(activeNowOf(s, byName(s, "Nadia")), true);
});

test("CR-04 « Nadia a commencé : démarrer le suivi » : programme et première échéance ce jour-là, annulable par le store", () => {
  const n = withNadia(demo());
  const t = NOW + 3600000;
  const s = startFollow(n, "cli_nadia", t);
  const c = /** @type {any} */ (E.clientOf(s, "cli_nadia"));
  assert.equal(c.invite.joinedAt, t, "arrivée posée");
  assert.equal(s.me.clientId, n.me.clientId, "l'élève affiché dans l'espace élève de la démo ne change pas");
  assert.deepEqual(c.billing.payments.map((/** @type {any} */ p) => [p.date, p.amount, p.status]), [["2026-12-21", 150, "en_attente"]], "première échéance aujourd'hui");
  assert.equal(c.billing.nextDue, "2027-01-21", "puis chaque mois");
  assert.equal(s.messages.filter(m => m.clientId === "cli_nadia" && m.from === "coach").length, 1, "le mot de bienvenue ouvre le fil, une fois");
  const a = activityOf(s, t), a0 = activityOf(n, t);
  assert.equal(a.expected - a0.expected, 15000, "comptée dès l'arrivée");
  assert.equal(a.active - a0.active, 1);
  assert.equal(a.invites.length, 0);
  assert.equal(startFollow(s, "cli_nadia", t + 1000), s, "déjà arrivée : rien ne change");
  assert.equal(startFollow(n, "inconnu", t), n);
  // Le programme démarre ce jour-là : l'agenda ne dit plus « rien avant son arrivée ».
  assert.equal(E.agendaFor(s, "cli_nadia", t)?.today.kind, "seance");
});

test("CR-05 projection : « si tout ce qui est attendu est payé » compte aussi le retard", () => {
  const a = activityOf(demo(), NOW);
  assert.ok(a.lateTotal > 0, "la démo a un retard");
  assert.equal(a.projection?.later, false, "décembre : plus de mois après celui-ci");
  assert.equal(a.projection?.endOfYear, a.total + a.expected, "fin d'année = encaissé + tout l'attendu, retard compris");
});

test("CR-09 première séance découverte : dite au coach avec les chiffres que l'élève verra (moteur)", () => {
  const w = demo();
  const d = discoveryForForm(w, { ...initialForm(w), firstName: "Nadia" }, NOW);
  assert.deepEqual(d && [d.minutes, d.exercises, d.sets], [20, 3, 2]);
  // Les mêmes chiffres que la séance de l'élève, une fois arrivé (calculés au même endroit).
  const n = withNadia(w);
  const s = startFollow(n, "cli_nadia", NOW);
  const plan = E.todayFor(s, "cli_nadia", NOW);
  assert.ok(plan && plan.discovery);
  const main = plan.items.filter(it => it.blockType !== "mobilite");
  assert.deepEqual(discoveryOf(n, "cli_nadia", NOW), { minutes: plan.minutes, exercises: main.length, sets: Math.max(...main.map(it => it.sets.length)), date: "2026-12-21" });
  assert.equal(discoveryText(/** @type {any} */ (d), "Nadia"),
    "La première séance de Nadia sera une version découverte : 20 min, l'échauffement puis 3 exercices de deux séries. La séance entière viendra la fois suivante.");
  assert.match(discoveryText(/** @type {any} */ (d), "Inès"), /^La première séance d'Inès /);
  // Pas de version découverte : présentiel, ou niveau Complet.
  assert.equal(discoveryForForm(w, { ...initialForm(w), firstName: "Paul", format: "presentiel" }, NOW), null);
  assert.equal(discoveryForForm(w, { ...initialForm(w), firstName: "Chloé", level: "complet" }, NOW), null);
});

test("CR-17 absence décomptée : comptée à part, jamais « faite » ; remise à zéro au renouvellement", () => {
  const w = demo();
  const sophie = byName(w, "Sophie");
  const abs = E.queue(w, NOW, { all: true }).find(c => c.clientId === sophie.id && c.ref && c.ref.kind === "absence");
  assert.ok(abs);
  const d = E.resolveCard(w, abs.id, "decompter", NOW + 1000);
  const b = /** @type {any} */ (E.clientOf(d, sophie.id)).billing;
  assert.deepEqual([b.sessionsUsed, b.absences], [9, [abs.ref.date]]);
  assert.equal(E.resolveCard(d, abs.id, "decompter", NOW + 2000), d, "jamais deux fois");
  const u = E.forfaitUsage(b);
  assert.deepEqual(u, { total: 10, used: 9, left: 1, over: 0, absences: 1 });
  assert.equal(E.forfaitUsedText(/** @type {any} */ (u)), "9 séances décomptées sur 10 (dont 1 absence)");
  assert.equal(E.forfaitUsedText(/** @type {any} */ (E.forfaitUsage(sophie.billing))), "8 séances décomptées sur 10");
  const card = E.queue(d, NOW + 3000, { all: true }).find(c => c.ref && c.ref.kind === "forfait" && c.clientId === sophie.id);
  assert.match(card?.why || "", /^9 séances décomptées sur 10 \(dont 1 absence\)\. /);
  // Renouvelé, ou passé au mensuel : l'ancien forfait et ses absences s'en vont.
  const r = E.renewForfait(d, { clientId: sophie.id, sessionsTotal: 10, price: 480 }, NOW + 4000);
  assert.equal("absences" in /** @type {any} */ (E.clientOf(r, sophie.id)).billing, false);
  const m = E.setBilling(d, { clientId: sophie.id, formula: "mensuel", price: 150 }, NOW + 4000);
  assert.equal("absences" in /** @type {any} */ (E.clientOf(m, sophie.id)).billing, false);
  // Compte d'absences jamais plus grand que les séances décomptées (corrigées à la main dans « Formule et tarif »).
  assert.equal(E.forfaitUsage({ formula: "forfait", price: 1, sessionsTotal: 10, sessionsUsed: 0, absences: ["2026-12-19"] })?.absences, 0);
  assert.equal(E.forfaitUsage({ formula: "mensuel", price: 1 }), null);
});

test("CR-17 compte corrigé à la main dans « Formule et tarif » : l'absence ne revient pas à la séance suivante", () => {
  const w = demo();
  const sophie = byName(w, "Sophie");
  const abs = E.queue(w, NOW, { all: true }).find(c => c.clientId === sophie.id && c.ref && c.ref.kind === "absence");
  assert.ok(abs);
  const d = E.resolveCard(w, abs.id, "decompter", NOW + 1000);
  const b = /** @type {any} */ (E.clientOf(d, sophie.id)).billing;
  // Remis à zéro : plus d'absence ; une vraie séance ensuite n'est jamais dite « (dont 1 absence) ».
  const z = E.setBilling(d, { clientId: sophie.id, formula: "forfait", price: b.price, sessionsTotal: 10, sessionsUsed: 0, start: b.start }, NOW + 2000);
  assert.equal("absences" in /** @type {any} */ (E.clientOf(z, sophie.id)).billing, false);
  const one = E.setBilling(z, { clientId: sophie.id, sessionsUsed: 1 }, NOW + 3000);
  assert.equal(E.forfaitUsedText(/** @type {any} */ (E.forfaitUsage(/** @type {any} */ (E.clientOf(one, sophie.id)).billing))), "1 séance décomptée sur 10");
  // Nouveau début après l'absence : elle était de l'ancienne période.
  const later = E.setBilling(d, { clientId: sophie.id, start: "2026-12-21" }, NOW + 2000);
  assert.equal("absences" in /** @type {any} */ (E.clientOf(later, sophie.id)).billing, false);
  // Compte baissé sans toucher au début : l'absence reste tant qu'une séance décomptée peut la porter.
  const less = E.setBilling(d, { clientId: sophie.id, sessionsUsed: 5 }, NOW + 2000);
  assert.deepEqual(/** @type {any} */ (E.clientOf(less, sophie.id)).billing.absences, [abs.ref.date]);
  // Le prix seul ne change rien au compte.
  const price = E.setBilling(d, { clientId: sophie.id, price: 500 }, NOW + 2000);
  assert.deepEqual(/** @type {any} */ (E.clientOf(price, sophie.id)).billing.absences, [abs.ref.date]);
});

test("CR-19 fin du forfait : la dernière séance prévue par l'agenda, la même dans la file et dans Activité", () => {
  const w = demo();
  const sophie = byName(w, "Sophie");
  assert.equal(sophie.format, "presentiel");
  assert.deepEqual(E.forfaitEndFor(w, sophie, NOW, 2), { date: "2026-12-26", planned: true });
  const card = E.queue(w, NOW, { all: true }).find(c => c.ref && c.ref.kind === "forfait" && c.clientId === sophie.id);
  assert.equal(card?.why, "8 séances décomptées sur 10. Dernière séance prévue sam. 26 déc.");
  const f = forfaitOf(w, sophie, E.todayOf(sophie, NOW), NOW);
  assert.deepEqual(f && [f.endsAround, f.endPlanned], [card?.ref.endsAround, true], "une seule vérité");
  // Plus de séances que l'agenda n'en place : estimation après la dernière prévue.
  const far = E.forfaitEndFor(w, sophie, NOW, 9);
  assert.ok(far && !far.planned && far.date > "2027-01-03");
  // À distance : l'agenda ne place pas de séance avec le coach ; estimée au rythme du programme.
  const julie = byName(w, "Julie");
  const est = E.forfaitEndFor(w, { ...julie, format: "distance" }, NOW, 2);
  assert.ok(est && est.planned === false);
  assert.equal(E.forfaitEndFor(w, sophie, NOW, 0), null, "terminé : pas de fin à venir");
});

test("CR-20 un seul format d'argent : l'écran Activité garde le séparateur des milliers visible (chiffres à chasse fixe)", () => {
  const css = readFileSync(new URL("../../src/views/coach/coach-c.css", import.meta.url), "utf8");
  assert.match(css, /\.cc-act \{ font-variant-numeric: tabular-nums; \}/);
});
