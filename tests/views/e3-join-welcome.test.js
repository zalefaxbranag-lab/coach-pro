// Arrivée de l'élève invité (onboarding.js → joinWorld) : mot de bienvenue du coach (K12), prénom provisoire (K11).
// Parcours réel : lien d'invitation décodé → monde de démo du téléphone de l'élève (inviteWorld) → arrivée.
import { test } from "node:test";
import assert from "node:assert/strict";
import { HEALTH_IDS } from "../../src/domain/health.js";
import { tsAt } from "../../src/lib/dates.js";
import { decodeInvite, inviteWorld, welcomeOf, withWelcome, defaultWelcome } from "../../src/views/shared/invite-link.js";
import { firstSession, joinWorld } from "../../src/views/student/onboarding.js";
import { threadOf } from "../../src/views/student/thread-model.js";

const NOW = tsAt("2026-12-20", 10, 0, "Europe/Paris");
const LATER = NOW + 3 * 60_000; // l'élève finit son accueil trois minutes après avoir ouvert le lien
const NO = Object.fromEntries(HEALTH_IDS.map(id => [id, false]));
const SHARE = { seances: true, forme: true, corps: false, nutrition: false, photos: false };
const WELCOME = "Salut Lucas ! On commence lundi, écris-moi si tu as une question.";

/** @param {Record<string, string>} params */
function invited(params) {
  const inv = decodeInvite(params);
  assert.ok(inv, "lien lisible");
  if (!inv) throw new Error("lien");
  const w = inviteWorld(inv, NOW);
  assert.ok(w, "monde de démo de l'élève");
  if (!w) throw new Error("monde");
  const id = w.me.clientId;
  return { w, id, client: /** @type {any} */ (w.clients.find(c => c.id === id)) };
}
/** Messages non lus du coach, comme l'onglet du fil les compte. @param {any} w @param {string} id */
const unread = (w, id) => w.messages.filter(/** @param {any} m */ m => m.clientId === id && m.from === "coach" && !m.seenAt).length;

const named = invited({ v: "2", c: "Léa", n: "Martin", p: "Lucas", b: WELCOME });

test("K12 : le mot du coach ouvre le fil de l'élève, signé du coach, une seule fois", () => {
  const { w, id, client } = named;
  assert.equal(welcomeOf(client), WELCOME);
  assert.equal(threadOf(w.messages, id).some(m => m.from === "coach"), false, "rien du coach avant l'arrivée");

  const j = joinWorld(w, { clientId: id, firstName: "Lucas", answers: NO, share: SHARE }, LATER);
  assert.notEqual(j, w);
  const me = /** @type {any} */ (j.clients.find(c => c.id === id));
  assert.equal(me.invite.joinedAt, LATER);
  assert.equal(j.me.clientId, id);

  const thread = threadOf(j.messages, id);
  assert.equal(thread[0].from, "coach", "premier message du fil");
  assert.equal(thread[0].kind, "texte");
  assert.equal(thread[0].text, WELCOME);
  assert.equal(/** @type {any} */ (thread[0]).ai, undefined, "écrit par le coach, pas par l'assistant");
  assert.ok(thread[0].at <= client.invite.sentAt, "daté de l'invitation, avant l'annonce du programme");
  assert.ok(thread.some(m => m.from === "app" && /Lucas a rejoint le suivi de Léa/.test(m.text || "")));
  assert.equal(thread.filter(m => m.text === WELCOME).length, 1);
  assert.equal(unread(j, id), 1, "pastille sur l'onglet du fil");

  // Accueil rejoué (élève déjà arrivé) : rien de plus.
  const again = joinWorld(j, { clientId: id, firstName: "Lucas", answers: NO, share: SHARE }, LATER + 60_000);
  assert.equal(threadOf(again.messages, id).filter(m => m.text === WELCOME).length, 1);
  assert.equal(again.messages.length, j.messages.length);
  // Mot déjà posté sur ce monde (accueil fini deux fois avant l'arrivée enregistrée) : pas de doublon.
  const twice = joinWorld({ ...j, clients: w.clients, me: w.me }, { clientId: id, firstName: "Lucas", answers: NO, share: SHARE }, LATER);
  assert.equal(threadOf(twice.messages, id).filter(m => m.text === WELCOME).length, 1);
});

test("K12 : rouvrir le lien refait un monde neuf, où le mot n'apparaît qu'une fois", () => {
  const again = invited({ v: "2", c: "Léa", n: "Martin", p: "Lucas", b: WELCOME });
  const j = joinWorld(again.w, { clientId: again.id, firstName: "Lucas", answers: NO, share: SHARE }, LATER);
  assert.equal(threadOf(j.messages, again.id).filter(m => m.text === WELCOME).length, 1);
});

test("K12 : sans mot (effacé par le coach, ou lien au format 1), aucun message du coach à l'arrivée", () => {
  const { w, id } = named;
  const erased = withWelcome(w, id, "");
  assert.equal(welcomeOf(erased.clients.find(c => c.id === id)), "");
  const j = joinWorld(erased, { clientId: id, firstName: "Lucas", answers: NO, share: SHARE }, LATER);
  assert.ok(/** @type {any} */ (j.clients.find(c => c.id === id)).invite.joinedAt);
  assert.equal(threadOf(j.messages, id).filter(m => m.from === "coach").length, 0);

  const v1 = Buffer.from(JSON.stringify([1, "Léa", "Martin", "#6D5BFF", "élève", "Lucas", "complet", "remise_en_forme", "tpl-haut-bas", "ABC234"])).toString("base64url");
  const inv = decodeInvite({ i: v1 });
  assert.ok(inv);
  assert.equal(inv?.welcome, "");
  const old = invited({ i: v1 });
  const jo = joinWorld(old.w, { clientId: old.id, firstName: "Lucas", answers: NO, share: SHARE }, LATER);
  assert.ok(/** @type {any} */ (jo.clients.find(c => c.id === old.id)).invite.joinedAt);
  assert.equal(threadOf(jo.messages, old.id).filter(m => m.from === "coach").length, 0);
});

test("K11 + K12 : invitation sans prénom — mot par défaut, prénom provisoire remplacé par celui de l'élève", () => {
  const { w, id, client } = invited({ v: "2", c: "Léa" });
  assert.equal(client.provisionalName, true);
  assert.match(client.firstName, /^Nouvel élève/);
  assert.equal(welcomeOf(client), defaultWelcome(""));
  const j = joinWorld(w, { clientId: id, firstName: "  Lucas ", answers: NO, share: SHARE }, LATER);
  const me = /** @type {any} */ (j.clients.find(c => c.id === id));
  assert.equal(me.firstName, "Lucas");
  assert.equal(me.provisionalName, undefined);
  const thread = threadOf(j.messages, id);
  assert.equal(thread[0].from, "coach");
  assert.equal(thread[0].text, defaultWelcome(""));
  assert.ok(thread.some(m => /^Lucas a rejoint/.test(m.text || "")));
});

test("arrivée : santé et partage enregistrés ; élève inconnu → même monde", () => {
  const { w, id } = named;
  const j = joinWorld(w, { clientId: id, firstName: "Lucas", answers: { ...NO, os_articulations: true }, share: SHARE }, LATER);
  const me = /** @type {any} */ (j.clients.find(c => c.id === id));
  assert.equal(me.health.flagged, true);
  assert.equal(me.consent.seances, true);
  assert.equal(me.consent.corps, false);
  assert.equal(me.consent.cycle, "rien");
  assert.equal(joinWorld(w, { clientId: "personne", firstName: "Lucas", answers: NO, share: SHARE }, LATER), w);
});

test("fil de l'élève : annonces sans jargon (« RPE 7 » → « effort 7/10 »)", async () => {
  const { plainEvent } = await import("../../src/views/student/thread-model.js");
  assert.equal(plainEvent("Séance faite : Séance A, 19 séries en 49 min, RPE 7. Un record !"), "Séance faite : Séance A, 19 séries en 49 min, effort 7/10. Un record !");
  assert.equal(plainEvent("séances très dures (RPE 8,5)"), "séances très dures (effort 8,5/10)");
  assert.equal(plainEvent("effort 7/10"), "effort 7/10");
  assert.equal(plainEvent("RPE 7/10"), "effort 7/10");
  assert.equal(plainEvent(undefined), "");
});

test("accueil de l'invité : sa première séance est annoncée avant l'arrivée (rien n'est prévu tant qu'il n'est pas arrivé)", async () => {
  const { w, id, client } = named;
  const before = firstSession(w, client, NOW);
  assert.ok(before, "séance annoncée à la dernière étape de l'accueil");
  const j = joinWorld(w, { clientId: id, firstName: "Lucas", answers: NO, share: SHARE }, NOW);
  const after = firstSession(j, /** @type {any} */ (j.clients.find(c => c.id === id)), NOW);
  assert.deepEqual(before, after, "la même que l'accueil montrera ensuite");
  // Dimanche 20 décembre : la première séance du programme Haut / Bas est prévue demain, et possible dès aujourd'hui
  // (nouvel élève) ; l'accueil le dit avec la phrase d'Aujourd'hui et de Séances (first-offer.js, EN-06).
  assert.equal(before?.today, true);
  assert.equal(before?.rel, "aujourd'hui");
  assert.equal(before?.name, "Haut A");
  assert.equal(before?.why, "Ta première séance est prévue demain\u00a0; tu peux aussi la faire maintenant.");
  // Les chiffres de la séance que le moteur construira ce jour-là (EN-07) : ceux d'Aujourd'hui.
  const E = await import("../../src/engine/index.js");
  const plan = E.todayFor(j, id, NOW);
  assert.ok(plan && plan.sessionId && after);
  assert.equal(after?.minutes, plan?.minutes);
  assert.equal(after?.exercises, plan?.items.length);
  assert.equal(w.clients.find(c => c.id === id)?.invite?.joinedAt, undefined, "aperçu seulement : le monde n'a pas changé");
});

test("fil de l'élève : un envoi groupé du coach (K3) est dit comme tel, avec le mot du coach", async () => {
  const E = await import("../../src/engine/index.js");
  const { groupLabel, threadOf: thr } = await import("../../src/views/student/thread-model.js");
  assert.equal(groupLabel({ firstName: "Léa", word: "élève" }), "À tous les élèves de Léa");
  assert.equal(groupLabel({ firstName: "Léa", word: "client" }), "À tous les clients de Léa");
  assert.equal(groupLabel({ firstName: "Léa", word: "athlète" }), "À tous les athlètes de Léa");
  assert.equal(groupLabel({ firstName: " ", word: "x" }), "À tous les élèves de ton coach");
  assert.equal(groupLabel(null), "À tous les élèves de ton coach");
  // Le moteur marque le message (`broadcast: true`) dans le fil de chaque élève actif.
  const { w, id } = named;
  const j = joinWorld(w, { clientId: id, firstName: "Lucas", answers: NO, share: SHARE }, LATER);
  const b = E.broadcast(j, { clientIds: [id], text: "Planning des fêtes : pas de séance le 25." }, LATER + 60_000);
  const last = thr(b.messages, id).at(-1);
  assert.equal(last?.from, "coach");
  assert.equal(last?.broadcast, true);
});

test("lien ouvert dans le navigateur du coach : arrivée dans le MÊME monde de démo, côté coach à jour, sans doublon", async () => {
  const E = await import("../../src/engine/index.js");
  const { simulate } = await import("../../src/demo/simulate.js");
  const { DEMO_SEED } = await import("../../src/config.js");
  const { firstSession } = await import("../../src/views/student/onboarding.js");
  const now = tsAt("2026-12-20", 9, 0, "Europe/Paris");
  const later = now + 5 * 60_000;
  // Le coach invite un élève sans prénom (K11) depuis son espace, avec le mot par défaut (comme createInvite).
  const base = simulate({ seed: DEMO_SEED, now });
  const id = "cli_invite_test";
  const added = E.addClient(base, { id, firstName: "", level: "complet", goal: { type: "remise_en_forme", label: "Me remettre en forme" }, templateId: "tpl-haut-bas", nutrition: "habitudes" }, now);
  const invitedW = withWelcome(added, id, defaultWelcome(""));
  const c0 = /** @type {any} */ (invitedW.clients.find(c => c.id === id));
  assert.equal(c0.provisionalName, true);
  assert.equal(E.clientState(invitedW, id, now).label, "Invitation envoyée");
  // Le lien bascule l'espace élève sur l'invité, dans ce même monde (COACH-2) : JoinFlow s'affiche.
  const w = { ...invitedW, me: { clientId: id } };
  assert.ok(firstSession(w, c0, now), "dernière étape : sa première séance est annoncée");

  const j = joinWorld(w, { clientId: id, firstName: "Lucas", answers: NO, share: SHARE }, later);
  const me = /** @type {any} */ (j.clients.find(c => c.id === id));
  assert.equal(me.firstName, "Lucas");
  assert.equal(me.provisionalName, undefined);
  assert.equal(me.invite.joinedAt, later);
  assert.equal(j.me.clientId, id);
  const thread = threadOf(j.messages, id);
  assert.equal(thread[0].from, "coach");
  assert.equal(thread[0].text, defaultWelcome(""));
  assert.equal(thread.filter(m => m.text === defaultWelcome("")).length, 1);
  // Les autres élèves ne bougent pas.
  for (const c of w.clients) if (c.id !== id) assert.equal(j.clients.find(x => x.id === c.id), c, c.id);
  assert.equal(j.messages.filter(m => m.clientId !== id).length, w.messages.filter(m => m.clientId !== id).length);
  // Côté coach : l'élève est arrivé (statut, événement, carte « Lucas a rejoint ton suivi »).
  assert.notEqual(E.clientState(j, id, later).label, "Invitation envoyée");
  assert.ok(thread.some(m => m.from === "app" && m.text === "Lucas a rejoint le suivi de Léa."));
  assert.ok(E.queue(j, later).some(card => card.id.startsWith(`c-act-joined-${id}-`)), "carte d'arrivée dans la file du coach");

  // Lien rouvert après l'arrivée : plus d'accueil (déjà arrivé), et un accueil rejoué ne poste rien.
  const again = joinWorld({ ...j, me: { clientId: id } }, { clientId: id, firstName: "Lucas", answers: NO, share: SHARE }, later + 60_000);
  assert.equal(again.messages.length, j.messages.length);
  // Accueil abandonné en route puis repris par le lien : rien n'était enregistré, une seule arrivée, un seul mot.
  const resumed = joinWorld(w, { clientId: id, firstName: "Lucas", answers: NO, share: SHARE }, later + 120_000);
  assert.equal(threadOf(resumed.messages, id).filter(m => m.text === defaultWelcome("")).length, 1);
});
