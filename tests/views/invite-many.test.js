// Inviter toute une liste, puis l'envoyer (src/views/coach/invite-data.js, invite-many.js, invite-send.js) : des fiches
// complètes en un seul changement, « à envoyer » tant que rien n'est parti, rien de dû avant l'arrivée, rien de perdu.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { tsAt } from "../../src/lib/dates.js";
import { simulate } from "../../src/demo/simulate.js";
import { DEMO_SEED } from "../../src/config.js";
import { readList } from "../../src/views/coach/invite-list.js";
import { createInvite, createInvites, dropInvite, fillMessage, formOf, initialForAll, initialForm, linkOf, markSent, priceLine, sentWords, simulateArrival,
  suggestTemplate, toSendOf, usualPrice, LINK_SLOT, NAME_SLOT } from "../../src/views/coach/invite-data.js";
import { issueText, splitHint } from "../../src/views/coach/invite-many.js";
import { sentTodayOf } from "../../src/views/coach/invite-send.js";
import { decodeInvite } from "../../src/views/shared/invite-link.js";

const TZ = "Europe/Paris", NOW = tsAt("2026-12-21", 9, 30, TZ), MIN = 60000;
/** @type {any} */ (globalThis).location = { origin: "https://example.test", pathname: "/app/", href: "https://example.test/app/" };
const demo = () => simulate({ now: NOW, seed: DEMO_SEED });
const LIST = "Nadia Bernard 06 12 34 56 78 120 €\nMarc, perte de poids, 90 €/mois, genou fragile\nPaul : forfait 10 séances 450 €, présentiel\nZoé 45 € la séance";
/** @param {any} w @param {string} [text] */
const invited = (w, text = LIST) => createInvites(w, readList(text, { clients: w.clients }).people.map(p => formOf(w, p, initialForAll(w))), NOW);
/** @param {any} w @param {string} first */
const by = (w, first) => w.clients.filter((/** @type {any} */ c) => c.firstName === first).pop();
/** @param {any} w @param {string} id @param {number} [now] */
const label = (w, id, now = NOW) => E.clientState(w, id, now).label;

test("la fiche de chacun : sa ligne d'abord, « Pour tous » ensuite, et le prix habituel d'une formule écrite sans prix", () => {
  const w = demo(), all = { ...initialForAll(w), price: 100, formula: /** @type {const} */ ("mensuel"), format: /** @type {const} */ ("distance"), goal: /** @type {const} */ ("remise_en_forme") };
  const [nadia, marc, paul, zoe, tom] = readList(`${LIST}\nTom, forfait 12 séances`).people.map(p => formOf(w, p, all));
  assert.deepEqual([nadia.firstName, nadia.lastName, nadia.phone, nadia.formula, nadia.price, nadia.format], ["Nadia", "Bernard", "0612345678", "mensuel", 120, "distance"]);
  assert.deepEqual([marc.goal, marc.price, marc.note], ["perte_de_poids", 90, "De ta liste : genou fragile"]);
  assert.equal(marc.templateId, suggestTemplate(w, all.level, "perte_de_poids"), "programme selon SON objectif");
  assert.deepEqual([paul.formula, paul.sessions, paul.price, paul.format], ["forfait", 10, 450, "presentiel"]);
  assert.deepEqual([zoe.formula, zoe.price, "note" in zoe], ["seance", 45, false]);
  assert.deepEqual([tom.formula, tom.sessions, tom.price], ["forfait", 12, usualPrice(w, "forfait")]);
  assert.deepEqual([formOf(w, readList("Léa").people[0], { ...all, program: "" }).templateId, formOf(w, readList("Léa").people[0], { ...all, program: "tpl-force-5x5" }).templateId], ["", "tpl-force-5x5"]);
  assert.deepEqual([nadia, paul, zoe].map(f => priceLine(f).replace(/\s/g, " ")), ["120 €/mois", "Forfait 10 séances · 450 €", "45 € la séance"]);
});

test("toute la liste en un seul changement : des fiches complètes, à envoyer, et rien de dû avant l'arrivée", () => {
  const w = demo(), n = invited(w);
  assert.equal(n.clients.length, w.clients.length + 4);
  assert.deepEqual(toSendOf(n).map(c => c.firstName), ["Nadia", "Marc", "Paul", "Zoé"], "dans l'ordre de la liste");
  const codes = n.clients.map((/** @type {any} */ c) => c.invite && c.invite.code).filter(Boolean);
  assert.equal(new Set(codes).size, codes.length, "un code chacun");
  const paul = by(n, "Paul"), marc = by(n, "Marc");
  assert.deepEqual([paul.billing.formula, paul.billing.price, paul.billing.sessionsTotal, paul.billing.sessionsUsed, paul.format], ["forfait", 450, 10, 0, "presentiel"]);
  assert.deepEqual(marc.notes.map((/** @type {any} */ x) => x.text), ["De ta liste : genou fragile"], "ce que la ligne disait d'autre : en note privée");
  assert.equal(by(n, "Zoé").notes.length, 0);
  assert.equal(label(n, paul.id), "À envoyer");
  assert.deepEqual(E.queue(n, NOW).map(c => c.id), E.queue(w, NOW).map(c => c.id), "la file du matin n'est pas noyée");
  const later = E.syncBilling(n, NOW + 40 * 24 * 60 * MIN);
  for (const c of toSendOf(later)) assert.ok(!(c.billing.payments || []).length, `${c.firstName} : rien à payer avant d'arriver`);
  assert.equal(createInvites(w, [], NOW), w);
});

test("envoyée : par où et quand ; finalement non : à envoyer de nouveau ; arrivée : on n'y touche plus", () => {
  const n = invited(demo()), id = by(n, "Nadia").id;
  const sent = markSent(n, id, "whatsapp", NOW + 5 * MIN);
  assert.deepEqual([by(sent, "Nadia").invite.sentAt, by(sent, "Nadia").invite.by, "toSend" in by(sent, "Nadia").invite], [NOW + 5 * MIN, "whatsapp", false]);
  assert.deepEqual([label(sent, id), sentWords(by(sent, "Nadia").invite)], ["Invitation envoyée", "Envoyée par WhatsApp"]);
  assert.deepEqual(toSendOf(sent).map(c => c.firstName), ["Marc", "Paul", "Zoé"]);
  assert.equal(markSent(sent, id, "whatsapp", NOW + 9 * MIN), sent, "touchée deux fois : l'heure du premier envoi reste");
  assert.equal(by(markSent(sent, id, "sms", NOW + 9 * MIN), "Nadia").invite.by, "sms", "renvoyée autrement");
  const back = markSent(sent, id, null, NOW + 9 * MIN);
  assert.deepEqual([label(back, id), "by" in by(back, "Nadia").invite, toSendOf(back).length], ["À envoyer", false, 4]);
  assert.equal(markSent(back, id, null, NOW), back);
  const joined = simulateArrival(sent, id, "Nadia", NOW + 20 * MIN);
  assert.ok(Number.isFinite(by(joined, "Nadia").invite.joinedAt));
  assert.equal(markSent(joined, id, null, NOW + 30 * MIN), joined);
  assert.ok(!toSendOf(joined).some(c => c.id === id));
  // Une invitation d'avant (créée par l'ancien écran, ou celle de la démo) n'est pas « à envoyer ».
  assert.deepEqual(toSendOf(demo()), []);
});

test("envoyées aujourd'hui : la dernière d'abord, à la journée du coach ; pas celles d'hier ni ceux qui sont arrivés", () => {
  let n = invited(demo());
  n = markSent(markSent(n, by(n, "Marc").id, "sms", NOW + MIN), by(n, "Paul").id, "copie", NOW + 2 * MIN);
  assert.deepEqual(sentTodayOf(n, NOW + 3 * MIN).map(c => c.firstName), ["Paul", "Marc"]);
  assert.deepEqual(sentTodayOf(n, NOW + 24 * 60 * MIN), []);
  assert.deepEqual(sentTodayOf(simulateArrival(n, by(n, "Paul").id, "Paul", NOW + 3 * MIN), NOW + 4 * MIN).map(c => c.firstName), ["Marc"]);
});

test("retirer une invitation jamais envoyée : il n'en reste rien ; une fois envoyée, le suivi se termine depuis la fiche", () => {
  const w = demo(), n = invited(w), id = by(n, "Paul").id, gone = dropInvite(n, id, NOW);
  assert.equal(gone.clients.length, n.clients.length - 1);
  assert.ok(!JSON.stringify({ ...gone, clients: gone.clients }).includes(id), "ni fiche, ni programme, ni message, ni journée");
  for (const k of ["programs", "messages", "decisions", "checkins"]) assert.ok(gone[k].length >= w[k].length, `${k} des autres gardés`);
  const sent = markSent(n, id, "whatsapp", NOW + MIN);
  assert.equal(dropInvite(sent, id, NOW + 2 * MIN), sent);
  assert.equal(dropInvite(w, w.clients[0].id, NOW), w, "jamais un élève suivi");
});

test("retirer une invitation déjà payée : la fiche se termine, l'argent encaissé reste compté", () => {
  const n = invited(demo()), id = by(n, "Paul").id, cash = E.addPayment(n, { clientId: id, amount: 60, date: "2026-12-21", status: "paye" }, NOW);
  assert.notEqual(cash, n);
  const gone = dropInvite(cash, id, NOW + MIN), c = gone.clients.find(x => x.id === id);
  assert.equal(c && c.status, "termine");
  assert.deepEqual(E.paymentsOf(c).filter(p => p.status === "paye").map(p => p.amount), [60]);
  assert.ok(!toSendOf(gone).some(x => x.id === id), "elle ne reste pas à envoyer");
});

test("le message : celui du coach se remplit pour chacun, et le lien n'est jamais oublié", () => {
  const n = invited(demo()), c = by(n, "Nadia"), link = linkOf(n, c);
  assert.equal(fillMessage(`Salut ${NAME_SLOT}, voilà ton lien : ${LINK_SLOT} !`, "Nadia", link), `Salut Nadia, voilà ton lien : ${link} !`);
  assert.equal(fillMessage(`Salut ${NAME_SLOT} !`, "Nadia", link), `Salut Nadia !\n${link}`);
  assert.equal(fillMessage(`Salut ${NAME_SLOT} ! ${LINK_SLOT}`, "", link), `Salut ! ${link}`, "sans prénom : pas de trou");
  assert.equal(fillMessage(`Salut ${NAME_SLOT} ${LINK_SLOT}`, "$&$1", link), `Salut $&$1 ${link}`);
  const read = decodeInvite(Object.fromEntries(new URLSearchParams(link.split("?")[1])));
  assert.equal(read && read.student.firstName, "Nadia");
  assert.ok(!/612345678/.test(link) && !/612345678/.test(JSON.stringify(read)), "son numéro n'est jamais dans le lien");
});

test("une invitation seule : la même fiche qu'avant, et « à envoyer » elle aussi", () => {
  const w = demo(), n = createInvite(w, { ...initialForm(w), firstName: "Nadia", note: "vient de la part de Karim" }, "cli_nadia", NOW);
  assert.deepEqual([label(n, "cli_nadia"), by(n, "Nadia").notes.map((/** @type {any} */ x) => x.text)], ["À envoyer", ["vient de la part de Karim"]]);
  // L'élève ne lit jamais la note du coach : ni dans son lien, ni dans son fil.
  assert.ok(!decodeURIComponent(linkOf(n, by(n, "Nadia"))).includes("Karim"));
  assert.ok(!n.messages.some((/** @type {any} */ m) => m.clientId === "cli_nadia" && /Karim/.test(JSON.stringify(m))));
});

test("ce qui cloche se dit en clair, avec le mot du coach", () => {
  const clients = /** @type {any} */ ([{ id: "a", firstName: "Antoine", lastName: "Moreau", phone: "0612345678" }, { id: "b", firstName: "Thomas", lastName: "Petit" }, { id: "c", firstName: "Karim", lastName: "Haddad", phone: "0699887766" }]);
  const { people } = readList("06 01 02 03 04\nAntoine Moreau\nThomas\nNadia\nNadia\nMarc 06 12 00 00 01\nPaul 06 12 00 00 01\nZoé et Tom 80 €\nRappeler les anciens\nKarim 06 12 00 00 02\nLéa", { clients });
  assert.deepEqual(people.map(p => issueText(p, "client")), ["Il manque le prénom", "Déjà dans tes clients : Antoine Moreau", "Tu suis déjà Thomas Petit : la même personne ?", "", "Déjà plus haut dans ta liste", "",
    "Même numéro que Marc, plus haut", "Plusieurs personnes sur la même ligne", "On dirait une note, pas une personne", "Même prénom que Karim Haddad : ajoute son nom", ""]);
  assert.equal(issueText(people[2], "client", true), "Même prénom que Thomas Petit : ajoute son nom", "cochée : c'est quelqu'un d'autre, la question est réglée");
  assert.match(splitHint("Zoé 80 €\nTom"), /restés sur la première/);
  assert.match(splitHint("Zoé\nTom"), /Ajoute leur numéro/);
  assert.match(splitHint("Zoé 80 €\nTom 90 €"), /vérifie, puis remplace/);
  assert.match(splitHint("Zoé et son mari 80 €"), /Écris une ligne par personne/);
});
