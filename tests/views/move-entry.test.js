// @ts-check
// « Pas possible aujourd'hui ? » côté élève : un autre jour (rythme fixe), une demande au coach (rendez-vous en
// présentiel, ou aucun jour libre), ou « rien n'est raté » (rythme libre). Et les messages déjà écrits pour le coach.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";
import { getTemplate } from "../../src/domain/templates.js";
import { moveWay, askText, movedText, freeText } from "../../src/views/student/move-entry.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Program} Program */
/** @typedef {import("../../src/lib/types.js").Client} Client */

const TZ = "Europe/Paris";
const NB = "\u00A0";
/** @param {string} day @param {number} h @param {number} [m] */
const T = (day, h, m = 0) => tsAt(day, h, m, TZ);
const WED = "2026-12-02";

/**
 * Alex (arrivé le lundi 30 nov. 2026), séances A/B/C ; rythme fixe lundi, mercredi, vendredi par défaut.
 * @param {{ solo?: boolean, format?: string, coachDays?: number[], days?: number[], souple?: number }} [o]
 */
function world(o = {}) {
  const start = "2026-11-30";
  const t = T(start, 9);
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.addClient(w, { firstName: "Alex", level: "complet", timezone: TZ, id: "alex", templateId: "tpl-haut-bas" }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  const p = /** @type {Program} */ (E.programFor(w, "alex"));
  const [a, b, c] = /** @type {Program} */ (getTemplate("tpl-haut-bas")).sessions;
  const schedule = o.souple ? { mode: "souple", perWeek: o.souple } : { mode: "fixe", days: o.days || [1, 3, 5] };
  const prog = /** @type {Program} */ ({ ...p, sessions: [{ ...a, name: "Séance A" }, { ...b, name: "Séance B" }, { ...c, name: "Séance C" }], schedule });
  w = E.updateProgram(w, { program: prog }, t);
  if (o.format) w = E.updateClient(w, { clientId: "alex", patch: { format: o.format, ...(o.coachDays ? { coachDays: o.coachDays } : {}) } }, t);
  if (o.solo) w = { ...w, coach: /** @type {any} */ (null) };
  return w;
}
/** @param {World} w */
const alex = w => /** @type {Client} */ (E.clientOf(w, "alex"));

test("rythme fixe : l'élève choisit un autre jour", () => {
  const w = world();
  const now = T(WED, 9);
  const way = moveWay(w, alex(w), WED, now, true);
  assert.ok(way);
  assert.equal(way.kind, "move");
  assert.equal(way.name, /** @type {any} */ (E.moveOptions(w, "alex", WED, now, "eleve")).name);
  // Sans coach (solo) : pareil, c'est son agenda.
  const solo = world({ solo: true });
  assert.equal(moveWay(solo, alex(solo), WED, now, false)?.kind, "move");
  // Une séance à venir (vendredi) aussi.
  assert.equal(moveWay(w, alex(w), "2026-12-04", now, true)?.kind, "move");
});

test("rendez-vous en présentiel : seul le coach le déplace, l'élève lui écrit", () => {
  const w = world({ format: "presentiel" });
  const now = T(WED, 9);
  const way = moveWay(w, alex(w), WED, now, true);
  assert.deepEqual(way && { kind: way.kind, inPerson: way.inPerson }, { kind: "ask", inPerson: true });
  assert.equal(moveWay(w, alex(w), WED, now, false), null, "sans coach à qui écrire : rien à proposer");
  // Hybride : présentiel le mercredi seulement.
  const h = world({ format: "hybride", coachDays: [3] });
  assert.equal(moveWay(h, alex(h), WED, now, true)?.kind, "ask");
  assert.equal(moveWay(h, alex(h), "2026-12-04", now, true)?.kind, "move");
});

test("aucun jour libre (sept séances sur sept) : l'élève voit avec son coach", () => {
  const w = world({ days: [1, 2, 3, 4, 5, 6, 7] });
  const now = T(WED, 9);
  const way = moveWay(w, alex(w), WED, now, true);
  assert.deepEqual(way && { kind: way.kind, inPerson: way.inPerson }, { kind: "ask", inPerson: false });
  assert.equal(moveWay(w, alex(w), WED, now, false), null);
});

test("rythme libre : rien n'est raté, la séance attend demain", () => {
  const w = world({ souple: 3 });
  const now = T(WED, 9);
  const way = moveWay(w, alex(w), WED, now, true);
  assert.equal(way?.kind, "free");
  assert.equal(freeText(w, alex(w), now), `Aucun souci${NB}: en rythme libre, rien n'est raté. Ta séance t'attend demain.`);
  // Un autre jour que celui-ci : rien (en rythme libre, l'agenda se refait chaque jour).
  assert.equal(moveWay(w, alex(w), "2026-12-04", now, true), null);
  // Présentiel en rythme libre : c'est un rendez-vous.
  const p = world({ souple: 3, format: "presentiel" });
  assert.equal(moveWay(p, alex(p), WED, now, true)?.kind, "ask");
});

test("séance faite, jour passé ou trop loin : rien à proposer", () => {
  let w = world();
  const day = WED;
  w = E.startSession(w, { clientId: "alex" }, T(day, 18));
  const plan = E.todayFor(w, "alex", T(day, 18, 1));
  const it = plan && (plan.items.find(k => k.sets.length && k.unit === "reps") || plan.items.find(k => k.sets.length));
  assert.ok(it);
  w = E.logSet(w, { clientId: "alex", itemId: it.itemId, reps: 8, kg: it.sets[0].kg || 20 }, T(day, 18, 10));
  assert.equal(moveWay(w, alex(w), day, T(day, 18, 11), true), null, "commencée");
  w = E.finishSession(w, { clientId: "alex", rpe: 7 }, T(day, 19));
  assert.equal(moveWay(w, alex(w), day, T(day, 20), true), null, "faite");
  const fresh = world();
  assert.equal(moveWay(fresh, alex(fresh), "2026-11-30", T(WED, 9), true), null, "lundi passé");
  assert.equal(moveWay(fresh, alex(fresh), "2026-12-18", T(WED, 9), true), null, "à plus de 13 jours");
});

test("messages déjà écrits pour le coach : les jours en clair, vrais même envoyés plus tard (EN-19)", () => {
  assert.equal(askText({ kind: "ask", name: "Séance B", inPerson: true }, WED, WED),
    `Je ne pourrai pas être là pour notre séance du mercredi 2 décembre (Séance B). Peut-on la déplacer${NB}?`);
  assert.equal(askText({ kind: "ask", name: "Séance B", inPerson: true }, "2026-12-04", WED),
    `Je ne pourrai pas être là pour notre séance du vendredi 4 décembre (Séance B). Peut-on la déplacer${NB}?`);
  assert.match(askText({ kind: "ask", name: "Séance B", inPerson: false }, WED, WED), /^Je ne pourrai pas faire ma séance du mercredi 2 décembre \(Séance B\), et je n'ai aucun jour libre/);
  assert.equal(movedText("Séance B", WED, "2026-12-05", WED), `J'ai changé le jour de ma séance (Séance B)${NB}: je la ferai samedi 5 décembre au lieu de mercredi 2 décembre.`);
  assert.equal(movedText("Séance B", "2026-12-04", "2026-12-17", WED), `J'ai changé le jour de ma séance (Séance B)${NB}: je la ferai jeudi 17 décembre au lieu de vendredi 4 décembre.`);
  // Aucun jour relatif : le même message, qu'il parte aujourd'hui ou dans trois jours.
  for (const t of [askText({ kind: "ask", name: "A", inPerson: true }, WED, WED), movedText("A", WED, "2026-12-03", WED)]) {
    assert.doesNotMatch(t, /aujourd'hui|demain|hier/, t);
  }
  assert.equal(movedText("A", "2026-12-21", "2026-12-22", "2026-12-21"), movedText("A", "2026-12-21", "2026-12-22", "2026-12-24"));
  assert.match(movedText("A", "2026-12-31", "2027-01-01"), /je la ferai vendredi 1er janvier au lieu de jeudi 31 décembre\.$/);
});

test("« Finalement, je la fais aujourd'hui » : le geste qui remet la séance, dit depuis aujourd'hui (EN-13)", async () => {
  const { backLabel } = await import("../../src/views/student/move-entry.js");
  assert.equal(backLabel(WED, WED), "Finalement, je la fais aujourd'hui");
  assert.equal(backLabel("2026-12-04", WED), "Finalement, je la garde vendredi");
  // La commande de retour du moteur : déplacée de mercredi à jeudi, puis remise à mercredi.
  let w = world();
  const now = T(WED, 9);
  const opt = E.moveOptions(w, "alex", WED, now, "eleve");
  assert.ok(opt && opt.to.length, "mercredi peut changer de jour");
  const to = /** @type {string} */ (opt && opt.to[0]);
  w = E.moveSession(w, { clientId: "alex", from: WED, to, by: "eleve" }, now);
  assert.deepEqual(E.moveBack(w, "alex", to, now, "eleve"), { from: to, to: WED });
  const back = E.unmoveSession(w, { clientId: "alex", date: to, by: "eleve" }, now + 60000);
  assert.notEqual(back, w);
  assert.equal(E.agendaFor(back, "alex", now + 60000).today.kind, "seance", "la séance est revenue à aujourd'hui");
});
