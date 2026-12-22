// @ts-check
// Numéros de téléphone : la bonne conversation s'ouvre, le numéro d'un élève ne sort jamais de l'appareil, celui du coach
// arrive avec l'invitation, et la démo n'a que des numéros de fiction.
import test from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { tsAt } from "../../src/lib/dates.js";
import { isFictional, phoneOf, showPhone } from "../../src/lib/phone.js";
import { parse } from "../../src/lib/nav.js";
import { simulate } from "../../src/demo/simulate.js";
import { DEMO_SEED } from "../../src/config.js";
import { decodeInvite, inviteLink, inviteOf, inviteWorld, inviteId } from "../../src/views/shared/invite-link.js";
import { createInvite, initialForm } from "../../src/views/coach/invite-data.js";
import { ficheErrors, ficheForm, fichePatch } from "../../src/views/coach/client-edit.js";
import { bilanRequests, brouillonCtx } from "../../src/views/coach/queue-ai.js";
import { localCtx, questionCtx } from "../../src/views/student/assistant-ctx.js";
import { homeOf, linksTo, outsideLinks } from "../../src/views/shared/outside-links.js";
import { sendItSelf } from "../../src/views/student/coach-reach.js";

const NOW = tsAt("2026-12-21", 9, 30, "Europe/Paris");
const DEMO = simulate({ seed: DEMO_SEED, now: NOW });
const C = (/** @type {any} */ w, /** @type {string} */ id) => w.clients.find((/** @type {any} */ c) => c.id === id);
const paramsOf = (/** @type {string} */ link) => parse(link.slice(link.indexOf("#"))).params;

test("démo : numéros de fiction pour Léa et ses élèves, deux fiches sans numéro ; un vrai coach n'a jamais celui de Léa", () => {
  assert.ok(isFictional(phoneOf(DEMO.coach)));
  const without = DEMO.clients.filter(c => !phoneOf(c)).map(c => c.firstName);
  assert.deepEqual(without.sort(), ["Lucas", "Paul"], "l'app propose d'ajouter leur numéro");
  for (const c of DEMO.clients) if (phoneOf(c)) assert.ok(isFictional(phoneOf(c)), `${c.firstName} : ${c.phone}`);
  assert.equal(new Set(DEMO.clients.map(phoneOf).filter(Boolean)).size, DEMO.clients.length - 2, "un numéro par élève");
  const real = simulate({ seed: DEMO_SEED, now: NOW, coachName: "Steeve Roy" });
  assert.equal(phoneOf(real.coach), null);
  assert.equal(phoneOf(simulate({ seed: DEMO_SEED, now: NOW, coachName: "Léa Martin", color: "#2F6BFF" }).coach), phoneOf(DEMO.coach), "seule la couleur a changé : c'est toujours Léa");
  assert.equal(phoneOf(simulate({ seed: DEMO_SEED, now: NOW, coachName: "Steeve Roy", coachPhone: "06 12 34 56 78" }).coach), "0612345678");
});

test("moteur : un numéro se note, se change, s'efface ; faux, il ne change rien", () => {
  const set = (/** @type {any} */ w, /** @type {any} */ phone) => E.updateClient(w, { clientId: "lucas", patch: { phone } }, NOW);
  const a = set(DEMO, "06 12 34 56 78");
  assert.equal(C(a, "lucas").phone, "0612345678");
  assert.equal(a.messages.length, DEMO.messages.length, "rien dans le fil");
  assert.equal(set(a, "+33 6 12 34 56 78") === a, false, "avec l'indicatif : gardé tel qu'écrit");
  assert.equal(set(a, "0612345678"), a, "même numéro : même monde");
  assert.equal(set(a, "06 12"), a);
  assert.equal("phone" in C(set(a, null), "lucas"), false, "effacé : le champ s'en va");
  assert.equal("phone" in C(set(a, ""), "lucas"), false);
  const w = E.setCoach(DEMO, { phone: "+41 79 123 45 67" }, NOW);
  assert.equal(w.coach && w.coach.phone, "+41791234567");
  assert.equal(E.setCoach(w, { phone: "abc" }, NOW), w);
  assert.equal("phone" in /** @type {any} */ (E.setCoach(w, { phone: null }, NOW).coach), false);
});

test("fiche : le numéro s'affiche lisible, s'enregistre propre, et une faute empêche d'enregistrer", () => {
  const c = C(DEMO, "thomas"), f = ficheForm(c);
  assert.equal(f.phone, showPhone(c.phone));
  assert.equal(fichePatch(c, f), null, "rien touché : rien à enregistrer");
  assert.deepEqual(fichePatch(c, { ...f, phone: "06 12 34 56 78" }), { phone: "0612345678" });
  assert.deepEqual(fichePatch(c, { ...f, phone: " " }), { phone: null });
  assert.equal(ficheErrors(c, { ...f, phone: "" }).phone, "");
  assert.match(ficheErrors(c, { ...f, phone: "06 12 34 56" }).phone, /^Vérifie ce numéro/);
  const l = C(DEMO, "lucas");
  assert.equal(ficheForm(l).phone, "");
  assert.equal(fichePatch(l, ficheForm(l)), null);
  const broken = { ...l, phone: { a: 1 } };
  assert.equal(ficheForm(/** @type {any} */ (broken)).phone, "", "sauvegarde abîmée : pas de plantage");
});

test("invitation : le numéro de l'élève va sur sa fiche, jamais dans le lien ; celui du coach part avec, sauf celui de Léa", () => {
  const w = createInvite(E.setCoach(DEMO, { firstName: "Steeve", phone: "06 12 34 56 78" }, NOW), { ...initialForm(DEMO), firstName: "Nadia", phone: "07 11 22 33 44" }, "cli_nadia", NOW);
  assert.equal(phoneOf(C(w, "cli_nadia")), "0711223344");
  const coach = { firstName: "Steeve", lastName: "Roy", color: "#6D5BFF", word: /** @type {const} */ ("élève") };
  const student = { firstName: "Nadia", level: /** @type {const} */ ("essentiel"), goal: /** @type {const} */ ("force"), templateId: "" };
  const link = inviteLink({ coach: { ...coach, phone: "+33612345678" }, student, code: "K7M2QP" }, "https://x.test/app/");
  assert.ok(!link.includes("711223344"));
  const back = decodeInvite(paramsOf(link));
  assert.equal(back && back.coach.phone, "+33612345678");
  assert.equal(back && inviteId(back), "inv-k7m2qp");
  assert.ok(!inviteLink({ coach: { ...coach, phone: "0639980001" }, student }, "https://x.test/app/").includes("a="), "numéro de la démo : pas dans le lien");
  assert.equal(decodeInvite({ ...paramsOf(link), a: "0612" })?.coach.phone, undefined, "numéro abîmé : ignoré, le lien marche");
  assert.equal(decodeInvite({ ...paramsOf(link), a: "javascript:alert(1)" })?.coach.phone, undefined);
  const noPhone = decodeInvite(paramsOf(inviteLink({ coach, student, code: "K7M2QP" }, "https://x.test/app/")));
  assert.equal(noPhone && "phone" in noPhone.coach, false);

  // Sur le téléphone de l'élève : le numéro du coach, à l'international, donc la bonne conversation partout.
  const there = /** @type {any} */ (back && inviteWorld(back, NOW, "Europe/Brussels"));
  assert.equal(there.coach.phone, "+33612345678");
  const l = linksTo(there, there.coach, "Bonjour");
  assert.equal(l.whatsapp, "https://wa.me/33612345678?text=Bonjour");
  assert.equal(l.sms, "sms:+33612345678?&body=Bonjour");
  assert.match(sendItSelf(there, "Steeve"), /s'ouvre à son numéro/);
  assert.equal(inviteOf(there)?.coach.phone, "+33612345678", "« Effacer et recommencer » le garde");
  const bare = /** @type {any} */ (noPhone && inviteWorld(noPhone, NOW, "Europe/Paris"));
  assert.equal(phoneOf(bare.coach), null, "pas donné : pas celui de Léa non plus");
  assert.match(sendItSelf(bare, "Steeve"), /tu choisis Steeve dans tes contacts/);
});

test("liens : le pays du coach vient de son propre numéro ; pas sûr, WhatsApp s'ouvre sans numéro", () => {
  const swiss = E.setCoach(DEMO, { phone: "+41 79 123 45 67" }, NOW);
  assert.equal(homeOf(swiss), "41");
  assert.equal(linksTo(swiss, { phone: "079 765 43 21" }, "Salut").whatsapp, "https://wa.me/41797654321?text=Salut");
  assert.deepEqual(outsideLinks("Salut"), { whatsapp: "https://wa.me/?text=Salut", sms: "sms:?&body=Salut" });
  assert.equal(outsideLinks("Salut", "0612345678", "").whatsapp, "https://wa.me/?text=Salut");
  assert.equal(outsideLinks("Salut", "0612345678", "").sms, "sms:0612345678?&body=Salut", "le SMS, lui, part au numéro tel qu'écrit");
});

test("IA : aucun numéro ne part, ni celui d'un élève ni celui du coach", () => {
  let w = E.setCoach(DEMO, { phone: "06 12 34 56 78" }, NOW);
  for (const c of w.clients) w = E.updateClient(w, { clientId: c.id, patch: { phone: "07 98 76 54 32" } }, NOW);
  const sent = [];
  for (const c of w.clients) {
    sent.push(questionCtx(w, c.id, NOW), localCtx(w, c.id, NOW), brouillonCtx(w, c.id, NOW));
    for (const k of w.checkins.filter(x => x.clientId === c.id)) sent.push(bilanRequests(w, k, c, NOW));
  }
  for (const card of E.queue(w, NOW)) if (card.clientId) sent.push(brouillonCtx(w, card.clientId, NOW, card));
  const text = JSON.stringify(sent);
  assert.ok(text.length > 5000, "les contextes sont bien remplis");
  assert.doesNotMatch(text, /612345678|798765432|06 ?39 ?98|06\s?12\s?34|07\s?98\s?76/);
});
