// @ts-check
// Une seule règle pour « un bilan existe-t-il cette semaine ? » : la commande, l'accueil de l'élève et l'écran du bilan.
// Cas réel (parcours E13) : Nina, arrivée le vendredi de son bilan, voyait « Ton bilan de la semaine » sur l'accueil,
// puis « Ton premier bilan arrive bientôt » en la touchant : une impasse.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";

/** @param {string|undefined} since @param {number} [day] */
const client = (since, day = 5) => /** @type {any} */ ({ id: "x", since, weekly: { day } });

test("bilan : jamais pour une semaine finie avant l'arrivée, et le premier après au moins 6 jours de suivi", () => {
  // Pas de date d'arrivée : toujours possible.
  assert.equal(E.checkinOpen(client(undefined), "2026-12-14"), true);
  // Arrivée le jour même du bilan (vendredi 18) : 0 jour de suivi, pas de bilan cette semaine.
  assert.equal(E.checkinOpen(client("2026-12-18"), "2026-12-14"), false);
  // La semaine suivante (bilan le vendredi 25) : 7 jours de suivi, bilan.
  assert.equal(E.checkinOpen(client("2026-12-18"), "2026-12-21"), true);
  // Exactement 6 jours de suivi : bilan ; 5 : pas encore.
  assert.equal(E.checkinOpen(client("2026-12-12"), "2026-12-14"), true);
  assert.equal(E.checkinOpen(client("2026-12-13"), "2026-12-14"), false);
  // Semaine finie avant l'arrivée : jamais.
  assert.equal(E.checkinOpen(client("2026-12-28"), "2026-12-14"), false);
  // Bilan du lundi : la semaine revue est la précédente (bilan le lundi 21 pour la semaine du 14).
  assert.equal(E.checkinOpen(client("2026-12-15", 1), "2026-12-14"), true);
  assert.equal(E.checkinOpen(client("2026-12-16", 1), "2026-12-14"), false);
});

test("démo : un élève qui vient d'arriver n'a ni bilan dans le monde, ni bilan ouvert cette semaine", () => {
  const now = Date.parse("2026-12-20T09:30:00Z");
  const w = simulate({ now });
  const nina = E.clientOf(w, "nina");
  assert.ok(nina);
  const cur = E.currentCheckin(nina, E.todayOf(nina, now));
  assert.equal(E.checkinOpen(nina, cur.week), false, "Nina vient d'arriver : pas de bilan cette semaine");
  assert.equal((w.checkins || []).some(c => c && c.id === E.checkinId("nina", cur.week)), false);
  // Et la commande suit la même règle : rien n'est préparé pour elle cette semaine.
  assert.equal(E.prepareCheckin(w, "nina", now), w);
  // Chaque bilan du monde de démo respecte la règle.
  for (const c of w.checkins || []) {
    const cl = E.clientOf(w, c.clientId);
    assert.ok(cl && E.checkinOpen(cl, c.week), `${c.id}`);
  }
});

test("pesée : 63,8 est enregistré 63.8, sans erreur d'arrondi (parcours E03 et S04 : l'export montrait 63.800000000000004)", () => {
  const now = Date.parse("2026-12-20T09:30:00Z");
  let w = simulate({ now });
  for (const kg of [63.8, 58.4, 70.1, 64.25, 99.99]) {
    w = E.logWeight(w, { clientId: "julie", kg }, now);
    const day = E.daysOf(w, "julie")[E.todayOf(/** @type {any} */ (E.clientOf(w, "julie")), now)];
    const got = day && day.weight && day.weight.kg;
    assert.equal(got, Math.round(kg * 10) / 10, `${kg} → ${got}`);
    assert.equal(String(got).length <= 5, true, `${got} sans traîne`);
  }
});
