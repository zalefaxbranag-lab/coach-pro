// Inviter un élève et réglages du coach : logique pure (src/views/coach/invite-data.js, settings-rules.js, settings-pricing.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { tsAt } from "../../src/lib/dates.js";
import { usualPrice, usualSessions, suggestTemplate, initialForm, createInvite, newClientId, inviteMessage, withLink, spacedCode, isCode, LEVEL_INFO } from "../../src/views/coach/invite-data.js";
import { ruleTexts, theWord } from "../../src/views/coach/settings-rules.js";
import { planFor, PLANS, plansLine } from "../../src/views/coach/settings-pricing.js";
import { activityOf } from "../../src/views/coach/activity-data.js";

const TZ = "Europe/Paris";
const NOW = tsAt("2026-12-20", 10, 0, TZ);
const FORBIDDEN = /\b(soign\w*|guéri\w*|rééduc\w*|diagnost\w*|thérap\w*|patients?|ordonnances?|prescri\w*)\b/i;

/** @param {string} id @param {any} billing */
const client = (id, billing) => ({
  id, firstName: id, lastName: "", hue: 1, birthYear: 1990, sex: "F", level: "complet", goal: { type: "force", label: "Force" }, since: "2026-10-01",
  timezone: TZ, status: "actif", programId: "", consent: { seances: true, forme: true, corps: true, nutrition: true, photos: false, cycle: "rien", grantedAt: 0 },
  health: { answers: {}, date: "", flagged: false, zones: [] }, notes: [], tags: [], weekly: { day: 1 }, billing,
});
function world(clients = [
  client("a", { formula: "mensuel", price: 120, start: "2026-10-01", payments: [] }),
  client("b", { formula: "mensuel", price: 150, start: "2026-10-01", payments: [] }),
  client("c", { formula: "mensuel", price: 200, start: "2026-10-01", payments: [] }),
  client("d", { formula: "forfait", price: 480, sessionsTotal: 12, sessionsUsed: 3, start: "2026-10-01", payments: [] }),
]) {
  return /** @type {any} */ ({
    v: 1, ns: "demo", createdAt: 0,
    coach: { id: "coach", firstName: "Léa", lastName: "Martin", brand: { color: "#6D5BFF" }, word: "client", rules: { ...E.DEFAULT_RULES } },
    clients, programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null },
  });
}

test("valeurs par défaut : prix habituels du coach, programme suggéré", () => {
  const w = world();
  assert.equal(usualPrice(w, "mensuel"), 150, "médiane de 120, 150, 200");
  assert.equal(usualPrice(w, "forfait"), 480);
  assert.equal(usualPrice(w, "seance"), 50, "aucun prix à la séance : prix courant");
  assert.equal(usualSessions(w), 12);
  assert.equal(usualSessions(world([])), 10);
  assert.equal(suggestTemplate(w, "expert", "force"), "tpl-force-5x5");
  assert.equal(suggestTemplate(w, "essentiel", "sante_bien_etre"), "tpl-reprise-douce");
  assert.equal(suggestTemplate(w, "complet", "remise_en_forme"), "tpl-haut-bas", "même niveau à défaut d'objectif");
  const f = initialForm(w);
  assert.equal(f.price, 150);
  assert.equal(f.level, "complet");
  assert.equal(LEVEL_INFO.length, 3);
});

test("création : un seul changement, formule et programme, l'élève peut rejoindre", () => {
  const w = world();
  const f = { ...initialForm(w), firstName: "Lucas", lastName: "Bernard", level: "expert", goal: "force", formula: "forfait", price: 450, sessions: 10, templateId: "tpl-force-5x5" };
  const now = NOW, id = newClientId("Lucas", now);
  const n = createInvite(w, f, id, now);
  const c = n.clients.find((/** @type {any} */ x) => x.id === id);
  assert.equal(n.clients.length, 5);
  assert.ok(isCode(c.invite.code), "code lisible : six caractères, sans 0, O, 1 ni I");
  assert.equal(c.firstName, "Lucas");
  assert.equal(c.billing.formula, "forfait");
  assert.equal(c.billing.price, 450);
  assert.equal(c.billing.sessionsTotal, 10);
  assert.equal(c.billing.sessionsUsed, 0);
  assert.equal(c.billing.nextDue, "2026-12-20");
  assert.equal(c.goal.label, "Force");
  assert.equal(E.programFor(n, id)?.templateId, "tpl-force-5x5");
  // Rejouable (le store rejoue les fonctions lors d'une annulation) : même entrée, même résultat.
  assert.deepEqual(createInvite(w, f, id, now), n);
  // L'élève finit son accueil : acceptInvite trouve son code.
  const joined = E.acceptInvite(n, { code: c.invite.code }, now + 60000);
  assert.ok(joined.clients.find((/** @type {any} */ x) => x.id === id).invite.joinedAt, "invitation acceptée");
});

test("création : prénom vide refusé, attendu du mois mis à jour", () => {
  const w = world();
  assert.equal(createInvite(w, { ...initialForm(w), firstName: "   " }, "cli_x", NOW), w);
  const n = createInvite(w, { ...initialForm(w), firstName: "Nora", formula: "mensuel", price: 130 }, "cli_nora", NOW);
  assert.equal(activityOf(n, NOW).expected - activityOf(w, NOW).expected, 13000, "première échéance aujourd'hui : 130 € attendus");
  const s = createInvite(w, { ...initialForm(w), firstName: "Sam", formula: "seance", price: 55 }, "cli_sam", NOW);
  assert.equal(s.clients.find((/** @type {any} */ x) => x.id === "cli_sam").billing.nextDue, undefined, "à la séance : pas d'échéance");
});

test("message et code", () => {
  const link = "https://exemple.test/#/rejoindre?i=abc";
  const m = inviteMessage("Lucas", link);
  assert.ok(m.startsWith("Salut Lucas ! "));
  assert.ok(m.endsWith(link));
  assert.equal(withLink("Coucou", link), `Coucou\n${link}`);
  assert.equal(withLink(m, link), m);
  assert.equal(withLink("  ", link), link);
  assert.equal(spacedCode("ABC234"), "ABC 234");
  assert.equal(isCode("8undefined8undefined5undefined"), false);
  assert.equal(isCode("ABC234"), true);
  assert.equal(isCode(undefined), false);
});

test("règles : une phrase par réglage, jamais de vocabulaire médical", () => {
  assert.equal(theWord("élève"), "l'élève");
  assert.equal(theWord("client"), "le client");
  assert.equal(theWord("athlète"), "l'athlète");
  /** @type {any[]} */
  const variants = [];
  for (const missed of ["decaler", "sauter", "rattraper_weekend"]) for (const progression of ["double", "lineaire", "ressenti"])
    for (const mode of ["toutes", "signaux", "jamais"]) for (const assistant of ["saisies", "saisies_questions"]) for (const autoProgression of [true, false])
      variants.push({ ...E.DEFAULT_RULES, missed, progression, deload: { mode, every: 6 }, assistant, autoProgression, painThreshold: 5 });
  for (const r of variants) {
    const t = ruleTexts(r, "client");
    for (const [k, v] of Object.entries(t)) {
      assert.equal(typeof v, "string", k);
      assert.ok(v.length > 20 && !/undefined|NaN|null/.test(v), `${k} : ${v}`);
      assert.ok(!FORBIDDEN.test(v), `vocabulaire interdit : ${v}`);
    }
  }
  assert.match(ruleTexts({ ...E.DEFAULT_RULES, painThreshold: 7 }, "élève").pain, /À partir de 7\/10/);
});

test("tarifs envisagés", () => {
  assert.equal(planFor(0).id, "decouverte");
  assert.equal(planFor(3).id, "decouverte");
  assert.equal(planFor(4).id, "pro");
  assert.equal(planFor(30).id, "pro");
  assert.equal(planFor(31).id, "proplus");
  assert.equal(PLANS.length, 3);
  assert.equal(plansLine().replace(/\u00a0/g, " "), "Découverte 0 € · Pro 29 € HT · Pro+ 49 € HT");
  assert.equal(plansLine().split(" · ").length, 3, "chaque formule reste d'un seul tenant");
});
