// Espaces de données (src/views/shared/spaces.js) : quand garder la démo enregistrée (jour J, J+1 intacte, J+1 modifiée,
// élève arrivé par un lien), quels fichiers suivent l'élève qui continue en solo (K2), ce que dit l'écran quand un espace
// ne s'ouvre pas (démo qui n'a pas pu se préparer / stockage en panne).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { tsAt } from "../../src/lib/dates.js";
import { keepsDemo, blobIdsOf, coachOnDevice, demoPrint, demoTouched, askDemo, buildDemo, makeDemo, DemoBuildError, spaceFailure } from "../../src/views/shared/spaces.js";
import { repair, pushAssistant, store } from "../../src/lib/store.js";
import { decodeInvite, inviteWorld } from "../../src/views/shared/invite-link.js";
import { simulate } from "../../src/demo/simulate.js";
import { DEMO_SEED } from "../../src/config.js";

const NOW = tsAt("2026-12-20", 10, 0, "Europe/Paris");
const NEXT_DAY = NOW + 24 * 3600_000;

/** Démo telle que makeDemo l'installe : réparée par le store, avec sa version et son empreinte de départ. */
function freshDemo(now = NOW, version = "1.0.0") {
  const w = repair({ ...simulate({ seed: DEMO_SEED, now }), appVersion: version }, "demo");
  return { w, base: { createdAt: w.createdAt, print: demoPrint(w) } };
}

test("démo du jour : gardée, intacte ou modifiée", () => {
  const { w, base } = freshDemo();
  assert.equal(keepsDemo(w, NOW + 3600_000, "1.0.0", base), true);
  const changed = E.sendMessage(w, { clientId: "julie", from: "coach", kind: "texte", text: "Bravo pour hier !" }, NOW + 60_000);
  assert.equal(keepsDemo(changed, NOW + 2 * 3600_000, "1.0.0", base), true);
  assert.equal(askDemo(w, NOW + 3600_000, null), false, "rien à proposer le jour même");
  assert.equal(keepsDemo({ ...w, clients: [] }, NOW, "1.0.0", base), false);
  assert.equal(keepsDemo(null, NOW, "1.0.0", base), false);
});

test("J+1, démo intacte : régénérée (même après les mises à jour automatiques, les lectures et le changement d'élève)", () => {
  const { w, base } = freshDemo();
  // Ce qui bouge tout seul ou en regardant : rattrapage du moteur (bilans préparés, décisions), messages lus,
  // fiche ouverte par le coach, élève affiché, état du direct.
  let x = E.syncWorld(w, NOW + 60_000);
  x = E.markSeen(x, { clientId: "julie", by: "coach" }, NOW + 120_000);
  x = E.markSeen(x, { clientId: "julie", by: "eleve" }, NOW + 130_000);
  x = E.coachViewed(x, { clientId: "julie" }, NOW + 140_000);
  x = { ...x, me: { clientId: "sarah" }, live: /** @type {any} */ ({ running: false, step: 0, startedAt: NOW, speed: 1 }) };
  x = E.syncWorld(x, NEXT_DAY - 3 * 3600_000); // l'app restée ouverte après minuit (le jour commence à 4 h)
  x = E.syncWorld(x, NEXT_DAY);
  assert.ok(x.checkins.length > w.checkins.length || x.decisions.length > w.decisions.length, "le moteur a bien rattrapé la journée");
  assert.equal(demoTouched(x, base), false);
  assert.equal(keepsDemo(x, NEXT_DAY, "1.0.0", base), false, "démo neuve, aux dates du jour");
  assert.equal(keepsDemo(w, NOW, "1.0.1", base), false, "une autre version, démo intacte : démo neuve");
  // Le store répare à l'installation puis au chargement : même empreinte (rien n'est pris pour un changement).
  assert.equal(demoPrint(repair(structuredClone(w), "demo")), base.print);
});

test("démo intacte : la mensualité que le moteur crée à l'échéance n'est pas un changement ; la marquer payée, si", () => {
  const { w, base } = freshDemo();
  const c = /** @type {any} */ (w.clients.find(x => x.status === "actif" && x.billing && x.billing.formula === "mensuel" && x.billing.price > 0 && x.billing.nextDue));
  assert.ok(c, "un élève au mois avec une prochaine échéance");
  const due = tsAt(c.billing.nextDue, 10, 0, "Europe/Paris");
  const x = E.syncWorld(w, due);
  const made = /** @type {any} */ (E.clientOf(x, c.id)).billing.payments.find((/** @type {any} */ p) => p.date === c.billing.nextDue);
  assert.ok(made && made.status === "en_attente", "la mensualité est arrivée");
  assert.equal(demoTouched(x, base), false);
  assert.equal(keepsDemo(x, due, "1.0.0", base), false, "démo neuve, aux dates du jour");
  const paid = E.markPaid(x, { clientId: c.id, paymentId: made.id }, due + 60_000);
  assert.equal(demoTouched(paid, base), true, "payée par le coach : la démo est modifiée");
});

test("J+1, démo modifiée : gardée telle quelle, choix « Ta démo date du … » une fois par jour", () => {
  const { w, base } = freshDemo();
  const today = "2026-12-21";
  /** @type {[string, (x: any) => any][]} */
  const gestures = [
    ["message du coach", x => E.sendMessage(x, { clientId: "julie", from: "coach", kind: "texte", text: "Bravo !" }, NOW + 60_000)],
    ["message de l'élève", x => E.sendMessage(x, { clientId: "julie", from: "eleve", kind: "texte", text: "Merci !" }, NOW + 60_000)],
    ["invitation", x => E.addClient(x, { firstName: "Lucas", level: "complet", goal: { type: "remise_en_forme", label: "" } }, NOW + 60_000)],
    ["programme", x => E.assignProgram(x, { templateId: "tpl-fullbody-debutant", clientIds: ["julie"] }, NOW + 60_000)],
    ["séance commencée", x => E.startSession(x, { clientId: "julie" }, NOW + 60_000)],
    ["pesée", x => E.logWeight(x, { clientId: "julie", kg: 61.2 }, NOW + 60_000)],
    // Bilan de la semaine rempli par un élève dont le bilan est encore ouvert.
    ["bilan rempli", x => x.clients.map((/** @type {any} */ c) => E.submitCheckin(x, { clientId: c.id, answers: { energy: 4, hunger: 3, stress: 2, sleep: 4 } }, NOW + 60_000)).find((/** @type {any} */ n) => n !== x) || x],
    ["question à l'assistant", x => pushAssistant(x, "julie", /** @type {any} */ ({ id: "as-1", at: NOW + 60_000, q: "Combien de repos ?" }))],
    // Carte de la file traitée par le coach (« Vu », « Plus tard »…).
    ["carte traitée", x => {
      for (const c of E.queue(x, NOW)) for (const a of c.actions || []) { const n = E.resolveCard(x, c.id, a.id, NOW + 60_000, {}); if (n !== x) return n; }
      return x;
    }],
  ];
  for (const [label, g] of gestures) {
    const x = g(w);
    assert.notEqual(x, w, `${label} : le geste change bien le monde`);
    assert.equal(demoTouched(x, base), true, label);
    assert.equal(keepsDemo(E.syncWorld(x, NEXT_DAY), NEXT_DAY, "1.0.0", base), true, `${label} : gardée à J+1`);
    assert.equal(keepsDemo(x, NOW, "1.0.1", base), true, `${label} : gardée après une mise à jour de l'app`);
  }
  // Arrivée d'un élève invité (même monde, navigateur du coach).
  const invited = E.addClient(w, { firstName: "Lucas", level: "complet", goal: { type: "remise_en_forme", label: "" } }, NOW + 60_000);
  const lucas = /** @type {any} */ (invited.clients.find(c => !w.clients.some(o => o.id === c.id)));
  assert.ok(lucas && lucas.invite && lucas.invite.code);
  const arrived = E.acceptInvite({ ...invited, me: { clientId: lucas.id } }, { code: lucas.invite.code }, NOW + 120_000);
  assert.equal(keepsDemo(arrived, NEXT_DAY, "1.0.0", base), true);
  // Le choix : une fois par jour, pas le jour même, plus après avoir été proposé.
  assert.equal(askDemo(arrived, NEXT_DAY, null), true);
  assert.equal(askDemo(arrived, NEXT_DAY, "2026-12-20"), true, "proposé hier : encore aujourd'hui");
  assert.equal(askDemo(arrived, NEXT_DAY, today), false, "déjà proposé aujourd'hui");
  // Empreinte inconnue (démo d'avant cette version, stockage effacé) : gardée, par prudence.
  assert.equal(keepsDemo(w, NEXT_DAY, "1.0.0", null), true);
  assert.equal(keepsDemo(w, NEXT_DAY, "1.0.0", { createdAt: w.createdAt - 1, print: base.print }), true);
});

test("élève arrivé par un lien : son app n'est jamais régénérée, et rien ne lui est proposé", () => {
  const inv = decodeInvite({ v: "2", c: "Léa", p: "Lucas" });
  assert.ok(inv);
  if (!inv) return;
  const w0 = inviteWorld(inv, NOW);
  assert.ok(w0);
  if (!w0) return;
  const w = { ...w0, appVersion: "1.0.0" };
  const me = /** @type {any} */ (w.clients.find(c => c.id === w.me.clientId));
  // Aucune empreinte : ce monde n'a pas été fabriqué par makeDemo.
  assert.equal(keepsDemo(w, NEXT_DAY, "1.0.0", null), true, "accueil pas fini : il le reprend le lendemain");
  const joined = E.acceptInvite(w, { code: me.invite.code }, NOW);
  assert.notEqual(joined, w);
  assert.equal(keepsDemo(joined, NEXT_DAY, "1.0.0", null), true, "ses séances et ses messages comptent");
  assert.equal(keepsDemo(joined, NEXT_DAY + 30 * 24 * 3600_000, "1.1.0", null), true);
  assert.equal(askDemo(joined, NEXT_DAY, null), false);
  // Même s'il affiche un autre élève avec le menu de démo, son app reste la sienne : ni régénérée, ni « repartir ».
  const browsing = { ...joined, me: { clientId: "julie" } };
  assert.equal(keepsDemo(browsing, NEXT_DAY, "1.0.0", null), true);
  assert.equal(askDemo(browsing, NEXT_DAY, null), false);
  // Dans le navigateur du coach (même monde, élève créé par le coach) : c'est la démo du coach, modifiée.
  const coachWorld = { ...joined, clients: joined.clients.map(c => (c.id === me.id ? { ...c, id: "cli_lucas_x" } : c)), me: { clientId: "cli_lucas_x" } };
  assert.equal(askDemo(coachWorld, NEXT_DAY, null), true);
});

test("K2 : les fichiers (photos, vocaux) rangés dans les journées suivent l'élève en solo, sans doublon", () => {
  const w = /** @type {any} */ ({
    days: {
      julie: {
        "2026-12-18": { meals: [{ id: "m1", photo: { blobId: "b-meal" } }], sessions: [{ id: "s1", sets: [], note: { blobId: "b-voice" } }] },
        "2026-12-19": { photos: [{ blobId: "b-meal" }, { blobId: "" }, { blobId: 42 }] },
      },
    },
    messages: [{ id: "x", blobId: "b-msg" }],
  });
  assert.deepEqual(blobIdsOf(w).sort(), ["b-meal", "b-voice"], "les messages restent chez le coach : leurs fichiers ne suivent pas");
  assert.deepEqual(blobIdsOf(/** @type {any} */ ({})), []);
  assert.deepEqual(blobIdsOf(/** @type {any} */ (null)), []);
  // Chaîne réelle : la copie solo de Julie garde ses journées (et donc ses fichiers).
  const demo = simulate({ seed: DEMO_SEED, now: NOW });
  const solo = E.soloWorldFrom(demo, demo.me.clientId, NOW);
  assert.ok(solo);
  if (!solo) return;
  assert.deepEqual(blobIdsOf(solo).sort(), blobIdsOf({ ...demo, days: { [demo.me.clientId]: demo.days[demo.me.clientId] } }).sort());
});

test("« Effacer mes données » : la démo sur l'appareil du coach se dit à part (les deux espaces sont effacés)", () => {
  const demo = simulate({ seed: DEMO_SEED, now: NOW });
  assert.equal(coachOnDevice(demo), true, "démo de Julie : même monde que Léa");
  // Lien ouvert dans le navigateur qui l'a créé : élève du coach (cli_…) dans le même monde.
  const sameWorld = { ...demo, clients: [...demo.clients, { ...demo.clients[0], id: "cli_lucas_x" }], me: { clientId: "cli_lucas_x" } };
  assert.equal(coachOnDevice(/** @type {any} */ (sameWorld)), true);
  // Téléphone de l'élève invité : le coach garde son dossier chez lui.
  const inv = decodeInvite({ v: "2", c: "Léa", p: "Lucas" });
  const own = inv ? inviteWorld(inv, NOW) : null;
  assert.ok(own);
  if (!own) return;
  assert.equal(coachOnDevice(own), false);
  // Solo, monde vide, élève introuvable : rien à dire sur un coach.
  const solo = E.soloWorldFrom(demo, demo.me.clientId, NOW);
  assert.equal(coachOnDevice(solo), false);
  assert.equal(coachOnDevice(null), false);
  assert.equal(coachOnDevice(/** @type {any} */ ({ ...demo, me: { clientId: "personne" } })), false);
});

test("démo neuve : le monde fabriqué est celui que le store gardera, avec son empreinte de départ", () => {
  const { world, base } = buildDemo(NOW);
  assert.equal(world.ns, "demo");
  assert.ok(world.me.clientId && world.clients.some(c => c.id === world.me.clientId), "un élève affiché");
  assert.equal(base.createdAt, world.createdAt);
  assert.equal(base.print, demoPrint(world));
  assert.equal(demoTouched(world, base), false);
  assert.equal(keepsDemo(world, NOW, world.appVersion, base), true);
});

test("écran d'erreur, démo qui n'a pas pu se préparer : message honnête (pas le stockage), rien d'écrit, accueil proposé", async () => {
  const boom = () => { throw new TypeError("la simulation a planté"); };
  assert.throws(() => buildDemo(NOW, /** @type {any} */ (boom)), e => e instanceof DemoBuildError && e.cause instanceof TypeError
    && /TypeError : la simulation a planté/.test(e.message), "la cause est dans le message (journal local)");
  // Une fabrique qui rend un monde inutilisable échoue de même (avant toute écriture).
  assert.throws(() => buildDemo(NOW, /** @type {any} */ (() => ({}))), DemoBuildError);
  await assert.rejects(makeDemo(NOW, /** @type {any} */ (boom)), DemoBuildError);
  assert.equal(store.has(), false, "aucun monde installé");
  const f = spaceFailure(new DemoBuildError(new TypeError("x")));
  assert.equal(f.title, "La démo n'a pas pu se préparer");
  assert.doesNotMatch(f.text, /stockage/i);
  assert.match(f.text, /Rien n'a été effacé/);
  assert.equal(f.home, true, "« Retour à l'accueil » en plus de « Réessayer »");
});

test("écran d'erreur, stockage en panne : le message du stockage, comme avant", () => {
  const storage = [
    new DOMException("La lecture des données ne répond pas", "TimeoutError"),
    new DOMException("panne", "UnknownError"),
    new Error("idb"),
    "texte",
    null,
  ];
  for (const e of storage) {
    const f = spaceFailure(e);
    assert.equal(f.title, "Impossible d'ouvrir l'espace");
    assert.equal(f.text, "Le stockage de l'appareil n'a pas répondu. Réessaie ; si ça persiste, ferme puis rouvre l'app.");
    assert.equal(f.home, false);
  }
});

test("écran d'erreur, changements de l'espace d'avant pas encore écrits : on le dit, rien n'est perdu, retour possible", () => {
  const e = new Error("des changements de l'espace ouvert n'ont pas pu être enregistrés");
  e.name = "UnsavedChanges";
  const f = spaceFailure(e);
  assert.equal(f.title, "Tes derniers changements ne sont pas encore enregistrés");
  assert.match(f.text, /plein ou ne répond pas/);
  assert.match(f.text, /libère de la place, puis réessaie/);
  assert.equal(f.home, true, "« Retour à l'accueil » : l'espace d'avant est toujours ouvert");
});
