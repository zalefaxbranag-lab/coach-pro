// Inviter un élève et réglages du coach : logique pure (src/views/coach/invite-data.js, settings-rules.js, settings-pricing.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { tsAt } from "../../src/lib/dates.js";
import { usualPrice, usualSessions, suggestTemplate, initialForm, createInvite, newClientId, inviteMessage, withLink, isCode, LEVEL_INFO,
  NUTRITION_INFO, welcomeText, usualWelcome, slotName, knownFirst, nutritionOf, simulateArrival, suggestionHint, placeNote, defaultNutrition, parsePrice, priceText,
  startName, PLACE_INFO, startFollow } from "../../src/views/coach/invite-data.js";
import { inviteLink, decodeInvite, defaultWelcome, welcomeOf, storedWelcome, withWelcome, inviteWorld, WELCOME_MAX,
  inviteTarget, inviteId, keepPath, landInvite, replaceTexts, postWelcome, NO_TEMPLATE } from "../../src/views/shared/invite-link.js";
import { getTemplate } from "../../src/domain/templates.js";
import { equipmentOf } from "../../src/views/student/onboarding-solo.js";
import { isFeasible } from "../../src/domain/exercises.js";
import { itemsOf } from "../../src/domain/program.js";
import { joinWorld } from "../../src/views/student/onboarding.js";
import { HEALTH_IDS } from "../../src/domain/health.js";
import { simulate } from "../../src/demo/simulate.js";
import * as LIVE from "../../src/demo/live.js";
import { demoTopOf } from "../../src/views/shared/demo-bar.js";
import { liveStudent } from "../../src/views/shared/live-controls.js";
import { DEMO_SEED } from "../../src/config.js";
import { parse } from "../../src/lib/nav.js";
import { ruleTexts, theWord, replyText, REPLY_PRESETS } from "../../src/views/coach/settings-rules.js";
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
  assert.equal(suggestTemplate(w, "complet", "remise_en_forme"), "tpl-fullbody-debutant", "l'objectif d'abord, puis le niveau le plus proche");
  const f = initialForm(w);
  assert.equal(f.price, 150);
  assert.equal(f.level, "essentiel", "Essentiel par défaut (ED-04) : le coach monte d'un cran en un geste");
  assert.equal(f.nutrition, "aucune", "Essentiel : aucun suivi des repas par défaut (ED-05)");
  assert.equal(f.place, "salle");
  assert.equal(f.templateId, "tpl-fullbody-debutant");
  assert.equal(LEVEL_INFO.length, 3);
  assert.deepEqual(PLACE_INFO.map(p => p.value), ["salle", "halteres", "corps"]);
});

test("CB-13 / CP-13 : le programme suggéré suit l'objectif d'abord, et le dit seulement quand c'est vrai", () => {
  const w = world();
  // Santé et bien-être : jamais un programme de prise de muscle, quel que soit le niveau.
  for (const level of /** @type {const} */ (["essentiel", "complet", "expert"])) {
    const id = suggestTemplate(w, level, "sante_bien_etre");
    assert.equal(getTemplate(id)?.goal, "sante_bien_etre", `${level} : ${id}`);
  }
  assert.equal(suggestTemplate(w, "complet", "sante_bien_etre"), "tpl-reprise-douce", "le niveau le plus doux à écart égal");
  // Un programme du coach pour cet objectif et ce niveau passe avant la bibliothèque.
  const own = { ...getTemplate("tpl-reprise-douce"), id: "prg_coach_forme", name: "Forme et équilibre" };
  const mine = { ...w, programs: [own] };
  assert.equal(suggestTemplate(mine, "essentiel", "sante_bien_etre"), "prg_coach_forme");
  // Aucun programme pour cet objectif : le plus proche d'un objectif voisin, dit comme tel.
  const perf = suggestTemplate(w, "essentiel", "performance");
  assert.ok(["tpl-force-5x5", "tpl-renfo-coureur"].includes(perf), perf);
  const rd = getTemplate("tpl-reprise-douce");
  assert.equal(suggestionHint(rd, "sante_bien_etre"), "Suggéré pour Santé et bien-être · niveau Essentiel");
  assert.equal(suggestionHint(getTemplate("tpl-force-5x5"), "performance"), "Le plus proche : Force · niveau Expert");
  assert.equal(suggestionHint(null, "force"), "");
  // Dans la démo du coach : « Forme et équilibre » (le sien) pour une novice « Santé et bien-être ».
  const demo = simulate({ seed: DEMO_SEED, now: NOW });
  assert.equal(suggestTemplate(demo, "essentiel", "sante_bien_etre"), "prg_coach_forme");
  assert.equal(suggestTemplate(demo, "complet", "sante_bien_etre"), "prg_coach_forme");
});

test("EQ-30 : ce que le coach lit de chaque niveau ne promet rien qui n'existe pas", () => {
  const all = LEVEL_INFO.map(l => l.sub).join(" ");
  assert.ok(!/plan de repas|détail de chaque décision/i.test(all), all);
  assert.match(LEVEL_INFO[0].sub, /progrès/, "Essentiel montre aussi l'onglet Progrès");
  assert.ok(!/repas/i.test(LEVEL_INFO[0].sub + LEVEL_INFO[1].sub), "les repas dépendent du suivi des repas, pas du niveau");
  assert.match(LEVEL_INFO[2].sub, /RIR/);
  assert.equal(defaultNutrition("essentiel"), "aucune");
  assert.equal(defaultNutrition("complet"), "habitudes");
  assert.equal(defaultNutrition("expert"), "habitudes");
});

test("CB-33 : prix au centime près, tapé comme dans « Formule et tarif »", () => {
  assert.equal(parsePrice("59,90"), 59.9);
  assert.equal(parsePrice("59.90 €"), 59.9);
  assert.equal(parsePrice(" 1 200 "), 1200);
  assert.equal(parsePrice("12,345"), 12.35);
  assert.equal(parsePrice(""), null);
  assert.equal(parsePrice("abc"), null);
  assert.equal(parsePrice("-5"), null);
  assert.equal(parsePrice("100001"), null);
  assert.equal(priceText(59.9), "59,9");
  assert.equal(priceText(150), "150");
  assert.equal(priceText(0), "");
  const w = world();
  const n = createInvite(w, { ...initialForm(w), firstName: "Nadia", price: /** @type {number} */ (parsePrice("59,90")) }, "cli_nadia", NOW);
  assert.equal(n.clients.find((/** @type {any} */ x) => x.id === "cli_nadia").billing.price, 59.9);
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

test("invitation sans prénom : nom provisoire, arrivée simulée avec son prénom (K11)", () => {
  const w = world();
  const n = createInvite(w, { ...initialForm(w), firstName: "   ", welcome: null }, "cli_x", NOW);
  assert.notEqual(n, w, "créée au premier geste, sans prénom");
  const c = n.clients.find((/** @type {any} */ x) => x.id === "cli_x");
  assert.ok(c.firstName, "nom provisoire affichable");
  assert.equal(c.provisionalName, true);
  assert.equal(knownFirst(c), "", "le nom provisoire n'est jamais pris pour un prénom");
  assert.equal(welcomeOf(c), defaultWelcome(""));
  const before = { ...n, me: { clientId: "a" } };
  const later = NOW + 60000;
  const a = simulateArrival(before, "cli_x", "Lucas", later);
  const j = a.clients.find((/** @type {any} */ x) => x.id === "cli_x");
  assert.equal(j.firstName, "Lucas");
  assert.equal(knownFirst(j), "Lucas");
  assert.equal(j.invite.joinedAt, later, "A rejoint · à l'instant");
  assert.equal(a.me.clientId, "a", "l'élève affiché dans l'espace élève ne change pas");
  const hello = a.messages.filter((/** @type {any} */ m) => m.clientId === "cli_x" && m.from === "coach");
  assert.equal(hello.length, 1);
  assert.equal(hello[0].text, defaultWelcome(""), "le mot de bienvenue ouvre le fil");
  assert.ok(a.messages.some((/** @type {any} */ m) => m.clientId === "cli_x" && m.kind === "evenement" && /^Lucas a rejoint/.test(m.text)), "« Lucas a rejoint » dans le fil");
  assert.equal(simulateArrival(a, "cli_x", "Lucas", later + 1000), a, "une seule arrivée");
  assert.equal(simulateArrival(n, "cli_x", "", later).clients.find((/** @type {any} */ x) => x.id === "cli_x").invite.joinedAt, later, "acceptée même sans prénom");
});

test("suivi des repas (K6) : choisi à l'invitation, porté par le lien, appliqué à l'arrivée", () => {
  const w = world();
  const pick = (/** @type {any} */ f, /** @type {string} */ id) => createInvite(w, { ...initialForm(w), ...f }, id, NOW).clients.find((/** @type {any} */ x) => x.id === id);
  assert.equal(pick({ firstName: "Ana", nutrition: "macros" }, "cli_ana").nutrition, "macros");
  assert.equal(pick({ firstName: "Eva", level: "essentiel" }, "cli_eva").nutrition, "aucune", "Essentiel : « Aucun » par défaut (ED-05)");
  assert.equal(pick({ firstName: "Léo", level: "complet", nutrition: defaultNutrition("complet") }, "cli_leo").nutrition, "habitudes");
  assert.equal(nutritionOf(/** @type {any} */ ({ level: "essentiel" })), "aucune", "élève d'avant K6 : le défaut du moteur");
  assert.equal(nutritionOf(/** @type {any} */ ({ level: "complet" })), "habitudes");
  for (const mode of /** @type {const} */ (["aucune", "habitudes", "calories", "macros"])) {
    const link = inviteLink(inv({ student: { ...inv().student, nutrition: mode } }), BASE);
    assert.equal(link.includes("&u="), mode !== "habitudes", `${mode} : écrit dans le lien sauf le défaut`);
    const back = decodeInvite(paramsOf(link));
    assert.equal(back?.student.nutrition, mode);
    const opened = back && inviteWorld(back, NOW);
    assert.ok(opened);
    assert.equal(E.nutritionModeOf(opened.clients.find((/** @type {any} */ x) => x.id === opened.me.clientId)), mode, `${mode} : appliqué chez l'élève`);
  }
});

test("arrivée simulée : prénom donné par le coach gardé, sans mot de bienvenue s'il l'a effacé", () => {
  const w = world();
  const n = createInvite(w, { ...initialForm(w), firstName: "Nora", welcome: "" }, "cli_nora", NOW);
  const a = simulateArrival(n, "cli_nora", "Nora", NOW + 1000);
  const c = a.clients.find((/** @type {any} */ x) => x.id === "cli_nora");
  assert.equal(c.firstName, "Nora");
  assert.ok(c.invite.joinedAt);
  assert.equal(a.messages.filter((/** @type {any} */ m) => m.clientId === "cli_nora" && m.from === "coach").length, 0, "mot effacé : rien d'envoyé");
  assert.equal(simulateArrival(n, "inconnu", "X", NOW), n);
});

test("création : rien d'attendu avant l'arrivée (CR-04) ; « Nora a commencé » lance la première échéance ce jour-là", () => {
  const w = world();
  const n = createInvite(w, { ...initialForm(w), firstName: "Nora", formula: "mensuel", price: 130 }, "cli_nora", NOW);
  const a0 = activityOf(w, NOW), a1 = activityOf(n, NOW);
  assert.equal(a1.expected - a0.expected, 0, "invitation pas encore ouverte : rien d'attendu");
  assert.equal(a1.active, a0.active, "pas encore élève actif");
  assert.deepEqual(a1.invites.map(i => [i.client.id, i.formula, i.price]), [["cli_nora", "mensuel", 130]], "dite à part");
  assert.equal(a1.rows.find(r => r.client.id === "cli_nora")?.nextDue, null, "pas d'échéance affichée avant l'arrivée");
  const later = NOW + 2 * 86400000;
  const s0 = startFollow(n, "cli_nora", later);
  assert.ok(s0.clients.find((/** @type {any} */ x) => x.id === "cli_nora").invite.joinedAt, "« Nora a commencé » : arrivée posée");
  const a2 = activityOf(s0, later);
  assert.equal(a2.expected - activityOf(w, later).expected, 13000, "première échéance le jour où Nora commence : 130 € attendus");
  assert.equal(a2.invites.length, 0);
  const s = createInvite(w, { ...initialForm(w), firstName: "Sam", formula: "seance", price: 55 }, "cli_sam", NOW);
  assert.equal(s.clients.find((/** @type {any} */ x) => x.id === "cli_sam").billing.nextDue, undefined, "à la séance : pas d'échéance");
});

test("message et code", () => {
  const link = "https://exemple.test/#/rejoindre?v=2&c=L%C3%A9a";
  const m = inviteMessage("Lucas", link);
  assert.ok(m.startsWith("Salut Lucas ! "));
  assert.ok(m.includes(` : ${link}\n`));
  assert.match(m, /2 minutes, pas plus/, "une seule promesse de durée, la même que l'accueil (ED-21)");
  assert.ok(!/30 secondes|minute\b/.test(m));
  assert.match(m, /écran d'accueil/, "le geste pour retrouver l'app (ED-15)");
  assert.ok(inviteMessage("", link).startsWith("Salut ! Je t'ai préparé"), "sans prénom : « Salut ! »");
  const later = inviteMessage("Nadia", link, false);
  assert.ok(!/préparé ton programme/.test(later), "sans programme : pas de programme « préparé » (CP-14)");
  assert.match(later, /je prépare ton programme/);
  assert.equal(withLink("Coucou", link), `Coucou\n${link}`);
  assert.equal(withLink(m, link), m);
  assert.equal(withLink("  ", link), link);
  assert.equal(isCode("8undefined8undefined5undefined"), false);
  assert.equal(isCode("ABC234"), true);
  assert.equal(isCode(undefined), false);
});

/* ---------- Lien d'invitation (format 2 court, format 1 toujours lu) et mot de bienvenue (K12) ---------- */

const BASE = "https://exemple.test/elan/";
/** Paramètres d'un lien, lus comme l'app les lit (#/rejoindre?…). @param {string} link */
const paramsOf = link => parse(link.split("#")[1]).params;
/** @param {any} [over] */
const inv = (over = {}) => ({
  coach: { firstName: "Léa", lastName: "Martin", color: "#6D5BFF", word: "élève" },
  student: { firstName: "Lucas", level: "complet", goal: "remise_en_forme", templateId: "tpl-haut-bas", nutrition: "habitudes" },
  ...over,
});

test("lien court : valeurs par défaut omises, aller-retour exact", () => {
  const link = inviteLink(inv(), BASE);
  assert.equal(link, `${BASE}#/rejoindre?v=2&c=L%C3%A9a&n=Martin&p=Lucas`, "couleur, mot, niveau, objectif, programme, repas et mot de bienvenue par défaut : rien d'écrit");
  const back = decodeInvite(paramsOf(link));
  assert.ok(back);
  assert.deepEqual(back.coach, { firstName: "Léa", lastName: "Martin", color: "#6D5BFF", word: "élève" });
  assert.deepEqual(back.student, { firstName: "Lucas", level: "complet", goal: "remise_en_forme", templateId: "", nutrition: "habitudes" });
  assert.equal(back.welcome, defaultWelcome("Lucas"), "mot par défaut recalculé à l'arrivée");

  const all = inv({
    coach: { firstName: "Sam", lastName: "", color: "#2f6bff", word: "athlète" },
    student: { firstName: "Inès", level: "expert", goal: "sante_bien_etre", templateId: "tpl-force-5x5", nutrition: "macros" },
    welcome: "Salut Inès,\nOn commence lundi : 3 séances, tranquille.",
  });
  const p = paramsOf(inviteLink(all, BASE));
  assert.deepEqual(Object.keys(p), ["v", "c", "k", "m", "p", "l", "o", "t", "u", "b"]);
  assert.equal(p.t, "force-5x5", "modèle intégré sans son préfixe");
  const b = decodeInvite(p);
  assert.ok(b);
  assert.deepEqual(b.coach, { firstName: "Sam", lastName: "", color: "#2F6BFF", word: "athlète" });
  assert.deepEqual(b.student, { firstName: "Inès", level: "expert", goal: "sante_bien_etre", templateId: "tpl-force-5x5", nutrition: "macros" });
  assert.equal(b.welcome, "Salut Inès,\nOn commence lundi : 3 séances, tranquille.");

  const own = decodeInvite(paramsOf(inviteLink(inv({ student: { ...inv().student, templateId: "prg_lea_7" } }), BASE)));
  assert.equal(own?.student.templateId, "prg_lea_7", "programme du coach : relu tel quel (remplacé à l'ouverture s'il manque)");
});

test("lien court : plus court que le format 1, mot de bienvenue absent ou effacé", () => {
  const v2 = inviteLink(inv({ welcome: defaultWelcome("Lucas") }), BASE);
  assert.ok(v2.length < 70, `lien de ${v2.length} caractères`);
  assert.ok(!paramsOf(v2).b, "mot par défaut : pas écrit");
  const none = paramsOf(inviteLink(inv({ welcome: "  " }), BASE));
  assert.equal(none.b, "", "mot effacé : b vide");
  assert.equal(decodeInvite(none)?.welcome, "", "aucun mot à poster");
  const anon = decodeInvite(paramsOf(inviteLink(inv({ student: { ...inv().student, firstName: "" } }), BASE)));
  assert.ok(anon, "invitation sans prénom (K11)");
  assert.equal(anon.student.firstName, "");
  assert.equal(anon.welcome, defaultWelcome(""));
  assert.ok(anon.welcome.startsWith("Bienvenue ! "));
  const long = decodeInvite(paramsOf(inviteLink(inv({ welcome: "x".repeat(400) }), BASE)));
  assert.equal(long?.welcome.length, WELCOME_MAX, "mot borné à 280 caractères");
});

test("lien : format 1 (déjà envoyé) toujours lu, liens abîmés refusés", () => {
  const packed = [1, "Léa", "Martin", "#2F6BFF", "client", "Nora", "essentiel", "force", "tpl-force-5x5", "K7M2QP"];
  const raw = Buffer.from(JSON.stringify(packed), "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  for (const v1 of [decodeInvite(raw), decodeInvite({ i: raw })]) {
    assert.ok(v1);
    assert.deepEqual(v1.coach, { firstName: "Léa", lastName: "Martin", color: "#2F6BFF", word: "client" });
    assert.deepEqual(v1.student, { firstName: "Nora", level: "essentiel", goal: "force", templateId: "tpl-force-5x5" });
    assert.equal(v1.code, "K7M2QP");
    assert.equal(v1.welcome, "", "format 1 : pas de mot de bienvenue (inchangé)");
  }
  assert.equal(decodeInvite({ v: "2" }), null, "prénom du coach obligatoire");
  assert.equal(decodeInvite({ v: "3", c: "Léa" }), null, "format inconnu");
  assert.equal(decodeInvite({ c: "Léa" }), null, "sans numéro de format");
  assert.equal(decodeInvite(undefined), null);
  assert.equal(decodeInvite("pas@du@base64"), null);
  const odd = decodeInvite({ v: "2", c: "Léa", k: "zzz", m: "?", l: "q", o: "?", t: "../x", u: "?" });
  assert.ok(odd);
  assert.deepEqual(odd.coach, { firstName: "Léa", lastName: "", color: "#6D5BFF", word: "élève" });
  assert.deepEqual(odd.student, { firstName: "", level: "complet", goal: "remise_en_forme", templateId: "", nutrition: "habitudes" });
  assert.equal(decodeInvite({ v: "2", c: "Léa", p: "x".repeat(1300) }), null, "valeur démesurée refusée");
});

test("premier message gardé par le coach : proposé à chaque nouvel élève, à son prénom ; écrit pour une personne, il ne part qu'à elle", () => {
  const w = world(), mine = { ...w.coach, hello: "Salut [prénom] ! On se lance." }, f = { ...initialForm(w), firstName: "Nora" };
  assert.equal(usualWelcome(mine, "Nora", true), "Salut Nora ! On se lance.");
  assert.equal(usualWelcome(mine, "", true), "Salut ! On se lance.", "prénom pas encore tapé : pas de « [prénom] » ni d'espace en trop");
  assert.equal(usualWelcome({ ...w.coach, hello: "" }, "Nora", true), "", "le coach n'en veut pas : aucun");
  assert.equal(usualWelcome(w.coach, "Nora", true), defaultWelcome("Nora"));
  assert.equal(welcomeText(f, mine), "Salut Nora ! On se lance.");
  assert.equal(welcomeText({ ...f, welcome: "Pour toi, Nora" }, mine), "Pour toi, Nora");
  // Garder pour les prochains : le prénom de cette personne redevient « [prénom] », jamais un morceau de mot.
  assert.equal(slotName("Bienvenue Léa ! Léa, tu vas adorer. Léandre aussi.", "Léa"), "Bienvenue [prénom] ! [prénom], tu vas adorer. Léandre aussi.");
  assert.equal(slotName("On y va", ""), "On y va");
  const created = createInvite({ ...w, coach: mine }, f, "cli_nora", NOW);
  assert.equal(welcomeOf(created.clients.find((/** @type {any} */ x) => x.id === "cli_nora")), "Salut Nora ! On se lance.", "l'élève reçoit son message, prénom posé");
});

test("mot de bienvenue : rangé sur l'invitation, relu pour l'arrivée", () => {
  const w = world();
  const n = E.addClient(w, { firstName: "Lucas", id: "cli_lucas" }, NOW);
  assert.equal(storedWelcome(n.clients.find((/** @type {any} */ c) => c.id === "cli_lucas")), undefined);
  const m = withWelcome(n, "cli_lucas", "  Bienvenue Lucas !  ");
  const c = m.clients.find((/** @type {any} */ x) => x.id === "cli_lucas");
  assert.equal(welcomeOf(c), "Bienvenue Lucas !");
  assert.equal(withWelcome(m, "cli_lucas", "Bienvenue Lucas !"), m, "même mot : même monde");
  assert.equal(withWelcome(m, "inconnu", "x"), m);
  assert.equal(welcomeOf(null), "");
  const f = { ...initialForm(w), firstName: "Nora" };
  assert.equal(f.nutrition, "aucune", "suivi des repas par défaut : celui du niveau (Essentiel : aucun)");
  assert.equal(NUTRITION_INFO.length, 4);
  assert.equal(welcomeText(f), defaultWelcome("Nora"), "le mot suit le prénom tant qu'il n'est pas retouché");
  assert.equal(welcomeText({ ...f, templateId: "" }), defaultWelcome("Nora", false), "sans programme : le mot le dit (CP-14)");
  assert.equal(welcomeText({ ...f, welcome: "" }), "", "effacé : aucun mot");
  const created = createInvite(w, { ...f, welcome: "On se voit lundi !" }, "cli_nora", NOW);
  assert.equal(welcomeOf(created.clients.find((/** @type {any} */ x) => x.id === "cli_nora")), "On se voit lundi !");
  for (const o of [...LEVEL_INFO, ...NUTRITION_INFO]) assert.ok(!FORBIDDEN.test(o.sub), o.sub);
});

test("ouverture d'un lien : démo au nom du coach, élève invité courant, mot de bienvenue gardé", () => {
  const i = decodeInvite(paramsOf(inviteLink(inv({ welcome: "Salut Lucas, à lundi !" }), BASE)));
  assert.ok(i);
  const w = inviteWorld(i, NOW);
  assert.ok(w);
  const me = w.clients.find((/** @type {any} */ c) => c.id === w.me.clientId);
  assert.equal(me.firstName, "Lucas");
  assert.equal(w.coach?.firstName, "Léa");
  assert.equal(E.programFor(w, me.id)?.templateId, "tpl-haut-bas", "programme par défaut du niveau");
  assert.equal(welcomeOf(me), "Salut Lucas, à lundi !");
  assert.ok(!me.invite.joinedAt, "pas encore arrivé : son accueil commence");
});

/* ---------- Lien ouvert dans un navigateur qui a déjà une démo, ou pas (landInvite : trois cas) ---------- */

const NO_HEALTH = Object.fromEntries(HEALTH_IDS.map(id => [id, false]));
const SHARE = { seances: true, forme: true, corps: false, nutrition: false, photos: false };
/** Démo du coach de ce navigateur, avec une invitation créée ici (sans prénom, K11) et son lien. */
function coachDemo() {
  const w0 = simulate({ seed: DEMO_SEED, now: NOW });
  const w = createInvite(w0, { ...initialForm(w0), welcome: "On commence lundi !" }, "cli_invite_ici", NOW);
  const c = /** @type {any} */ (w.clients.find(x => x.id === "cli_invite_ici"));
  const coach = /** @type {any} */ (w.coach);
  const link = inviteLink({
    coach: { firstName: coach.firstName, lastName: coach.lastName, color: coach.brand?.color || "", word: coach.word || "élève" },
    student: { firstName: knownFirst(c), level: c.level, goal: c.goal.type, templateId: E.programFor(w, c.id)?.templateId || "", nutrition: nutritionOf(c) },
    code: c.invite.code, welcome: storedWelcome(c),
  }, BASE);
  return { w, c, link };
}
/** Navigateur simulé : note ce que `landInvite` y touche. @param {any} demo */
function fakeIO(demo) {
  /** @type {string[]} */
  const calls = [];
  return {
    calls,
    io: {
      demo: async () => demo,
      show: async (/** @type {string} */ id) => { calls.push(`show:${id}`); return true; },
      install: async () => { calls.push("install"); return true; },
    },
  };
}

test("lien créé dans ce navigateur (cas 1) : même monde, l'accueil de l'élève y marche, il apparaît arrivé côté coach", async () => {
  const { w, c, link } = coachDemo();
  assert.equal(paramsOf(link).j, c.invite.code, "le lien porte le code de l'invitation");
  const inv = decodeInvite(paramsOf(link));
  assert.ok(inv);
  assert.equal(inv.code, c.invite.code);
  assert.deepEqual(inviteTarget(inv, w), { kind: "here", clientId: c.id });
  const { calls, io } = fakeIO(w);
  assert.deepEqual(await landInvite(inv, io), { kind: "open" });
  assert.deepEqual(calls, [`show:${c.id}`], "rien n'est reconstruit : l'app élève passe sur lui");

  // Son accueil (JoinFlow → joinWorld) s'applique au monde du coach, pas seulement à un monde neuf.
  const shown = { ...w, me: { clientId: c.id } };
  const later = NOW + 2 * 60000;
  const j = joinWorld(shown, { clientId: c.id, firstName: "Lucas", answers: NO_HEALTH, share: SHARE }, later);
  assert.notEqual(j, shown);
  const me = /** @type {any} */ (j.clients.find(x => x.id === c.id));
  assert.equal(me.invite.joinedAt, later);
  assert.equal(me.firstName, "Lucas", "prénom provisoire remplacé");
  assert.equal(j.clients.length, w.clients.length, "aucun élève en double");
  assert.equal(j.coach?.firstName, w.coach?.firstName, "même coach, même démo");
  const thread = j.messages.filter(m => m.clientId === c.id);
  assert.ok(thread.some(m => m.from === "coach" && m.text === "On commence lundi !"), "le mot de bienvenue ouvre le fil");
  assert.ok(thread.some(m => /^Lucas a rejoint/.test(m.text || "")));
  assert.ok(E.queue(j, later + 60000, { all: true }).some(k => k.title === "Lucas a rejoint ton suivi"), "côté coach : carte d'arrivée");
});

test("autre démo dans ce navigateur (cas 2) : on demande d'abord, rien n'est touché", async () => {
  const { w } = coachDemo();
  const elsewhere = decodeInvite({ v: "2", c: "Sam", n: "Petit", p: "Inès", j: "ZZZ999" });
  assert.ok(elsewhere);
  assert.deepEqual(inviteTarget(elsewhere, w), { kind: "ask" }, "code inconnu ici");
  const { calls, io } = fakeIO(w);
  assert.deepEqual(await landInvite(elsewhere, io), { kind: "ask", keep: "/coach" });
  assert.deepEqual(calls, [], "ni démo remplacée, ni élève changé avant la réponse");
  const noCode = decodeInvite({ v: "2", c: "Sam", p: "Inès" });
  assert.ok(noCode);
  assert.deepEqual(inviteTarget(noCode, w), { kind: "ask" }, "lien sans code : on demande aussi");

  const t = replaceTexts(elsewhere);
  assert.equal(t.title, "Invitation de Sam Petit");
  assert.equal(t.text, "Ce lien ouvre l'app d'Inès sur ce navigateur et remplace la démo en cours.");
  assert.equal(t.open, "Ouvrir l'app d'Inès");
  const anon = replaceTexts(/** @type {any} */ (decodeInvite({ v: "2", c: "Sam", m: "c" })));
  assert.equal(anon.text, "Ce lien ouvre l'app d'un client de Sam sur ce navigateur et remplace la démo en cours.");
  assert.equal(anon.open, "Ouvrir l'app du client");
  assert.equal(replaceTexts(/** @type {any} */ (decodeInvite({ v: "2", c: "Léa", p: "Lucas" }))).open, "Ouvrir l'app de Lucas");

  // « Garder ma démo » ramène là d'où l'on vient.
  assert.equal(keepPath(w), "/coach");
  const phone = inviteWorld(/** @type {any} */ (decodeInvite({ v: "2", c: "Léa", p: "Lucas", j: "ABC234" })), NOW);
  assert.equal(keepPath(phone), "/eleve", "démo venue d'un lien : retour à l'app de l'élève");
  assert.equal(keepPath(null), "/coach");
});

test("bandeau de démo : la pastille du direct dans l'espace coach, seulement pendant le direct", () => {
  const w0 = simulate({ seed: DEMO_SEED, now: NOW });
  assert.deepEqual(demoTopOf(w0, "coach", NOW), { live: false, pill: false }, "avant le lancement : rien");
  const w1 = LIVE.startLive(w0, NOW, 4);
  assert.notEqual(w1, w0, "le direct démarre sur la démo du jour");
  assert.deepEqual(demoTopOf(w1, "coach", NOW + 1000), { live: true, pill: true });
  assert.deepEqual(demoTopOf(w1, "eleve", NOW + 1000), { live: true, pill: false }, "app élève : pas de pastille");
  const paused = LIVE.pauseLive(w1, NOW + 2000);
  assert.equal(demoTopOf(paused, "coach", NOW + 3000).pill, true, "en pause : elle reste, avec « Reprendre »");
  let w = paused;
  for (let i = 0; i < 30 && LIVE.liveState(w, NOW + 4000).running; i++) w = LIVE.stepLive(w, NOW + 4000 + i * 1000);
  assert.equal(LIVE.liveState(w, NOW + 60000).done, true, "scénario joué jusqu'au bout");
  assert.deepEqual(demoTopOf(w, "coach", NOW + 60000), { live: false, pill: false }, "fini : la pastille s'efface");
  const julie = liveStudent(w1);
  assert.ok(julie);
  const without = { ...w1, clients: w1.clients.filter(c => c.id !== julie.id) };
  assert.equal(demoTopOf(without, "coach", NOW + 1000).pill, false, "sans Julie : pas de pastille");
});

test("aucune démo (cas 3) : celle du lien s'installe ; rouvert sur ce téléphone, le lien retrouve l'élève", async () => {
  const inv = decodeInvite({ v: "2", c: "Léa", n: "Martin", p: "Lucas", j: "abc234" });
  assert.ok(inv);
  assert.equal(inv.code, "ABC234");
  assert.deepEqual(inviteTarget(inv, null), { kind: "new" });
  const { calls, io } = fakeIO(null);
  assert.deepEqual(await landInvite(inv, io), { kind: "open" });
  assert.deepEqual(calls, ["install"]);
  assert.deepEqual(await landInvite(inv, { ...io, install: async () => false }), { kind: "error" }, "échec : message d'erreur, pas d'app vide");

  const phone = inviteWorld(inv, NOW);
  assert.ok(phone);
  const me = /** @type {any} */ (phone.clients.find(c => c.id === phone.me.clientId));
  assert.equal(me.invite.code, "ABC234", "l'élève garde le code du lien");
  assert.deepEqual(inviteTarget(inv, phone), { kind: "here", clientId: me.id }, "lien rouvert : même élève, rien d'effacé");
  // Code d'une autre forme (ancien lien) : le code du moteur reste, l'arrivée marche.
  const odd = /** @type {any} */ (inviteWorld(/** @type {any} */ (decodeInvite({ v: "2", c: "Léa", p: "Lucas", j: "ab12" })), NOW));
  const me2 = odd.clients.find((/** @type {any} */ c) => c.id === odd.me.clientId);
  assert.notEqual(me2.invite.code, "AB12");
  assert.ok(E.acceptInvite(odd, { code: me2.invite.code }, NOW).clients.find((/** @type {any} */ c) => c.id === me2.id).invite.joinedAt);
  assert.deepEqual(inviteTarget(/** @type {any} */ (decodeInvite({ v: "2", c: "Léa", p: "Lucas", j: "ab12" })), odd), { kind: "here", clientId: me2.id },
    "code non repris : l'identifiant tiré du code retrouve quand même l'élève");
});

/** Lien au format 1 (base64 d'un tableau), comme ceux déjà envoyés. @param {any[]} a */
const v1Link = a => Buffer.from(JSON.stringify(a)).toString("base64url");
/** Liens rouverts par l'élève : avec ou sans code (`j`), avec ou sans prénom, format 1 avec ou sans code. */
const REOPEN = /** @type {[string, Record<string, string>, string][]} */ ([
  ["code et prénom", { v: "2", c: "Léa", n: "Martin", p: "Lucas", j: "K7M2QP" }, "Lucas"],
  ["code sans prénom", { v: "2", c: "Léa", n: "Martin", j: "Q8RT4M" }, "Emma"],
  ["sans code, prénom", { v: "2", c: "Léa", n: "Martin", p: "Lucas" }, "Lucas"],
  ["sans code ni prénom", { v: "2", c: "Léa", n: "Martin" }, "Emma"],
  ["format 1 avec code", { i: v1Link([1, "Léa", "Martin", "#0E7C66", "élève", "Hugo", "complet", "force", "tpl-haut-bas", "H7GK2Q"]) }, "Hugo"],
  ["format 1 sans code", { i: v1Link([1, "Léa", "Martin", "#0E7C66", "élève", "Hugo", "complet", "force", "tpl-haut-bas", ""]) }, "Hugo"],
]);

test("lien rouvert par l'élève déjà arrivé : son app telle quelle, sans question ni accueil (avec ou sans code, avec ou sans prénom)", async () => {
  for (const [what, params, first] of REOPEN) {
    const inv = /** @type {any} */ (decodeInvite(params));
    assert.ok(inv, what);
    const phone = /** @type {any} */ (inviteWorld(inv, NOW));
    const id = phone.me.clientId;
    assert.equal(id, inviteId(inv), `${what} : identifiant tiré du lien`);
    const joined = joinWorld(phone, { clientId: id, firstName: first, answers: NO_HEALTH, share: SHARE }, NOW + 5 * 60_000);
    const me = /** @type {any} */ (joined.clients.find(c => c.id === id));
    assert.ok(me.invite.joinedAt, `${what} : arrivé (pas d'accueil à refaire)`);
    // Même lien rouvert (relu depuis l'adresse) sur ce téléphone : rien n'est installé, l'app élève reste sur lui.
    const again = /** @type {any} */ (decodeInvite(params));
    assert.deepEqual(inviteTarget(again, joined), { kind: "here", clientId: id }, what);
    const { calls, io } = fakeIO(joined);
    assert.deepEqual(await landInvite(again, io), { kind: "open" }, what);
    assert.deepEqual(calls, [`show:${id}`], `${what} : aucun monde neuf`);
    assert.equal(me.firstName, first, `${what} : son prénom reste`);
  }
  // Téléphone d'un élève arrivé avant les identifiants propres (« inv-lien » pour tous les liens sans code) :
  // même coach et même prénom → c'est lui ; un autre coach ou un autre prénom → on demande.
  const old = /** @type {any} */ (decodeInvite({ v: "2", c: "Léa", n: "Martin", p: "Lucas" }));
  const built = /** @type {any} */ (inviteWorld(old, NOW));
  const legacy = { ...built, clients: built.clients.map((/** @type {any} */ c) => (c.id === built.me.clientId ? { ...c, id: "inv-lien" } : c)), me: { clientId: "inv-lien" } };
  assert.deepEqual(inviteTarget(old, legacy), { kind: "here", clientId: "inv-lien" });
  assert.deepEqual(inviteTarget(/** @type {any} */ (decodeInvite({ v: "2", c: "Léa", n: "Martin" })), legacy), { kind: "here", clientId: "inv-lien" }, "lien sans prénom");
  assert.deepEqual(inviteTarget(/** @type {any} */ (decodeInvite({ v: "2", c: "Léa", n: "Martin", p: "Emma" })), legacy), { kind: "ask" }, "autre prénom");
  assert.deepEqual(inviteTarget(/** @type {any} */ (decodeInvite({ v: "2", c: "Sam", p: "Lucas" })), legacy), { kind: "ask" }, "autre coach");
  assert.deepEqual(inviteTarget(/** @type {any} */ (decodeInvite({ v: "2", c: "Léa", n: "Martin", p: "Lucas", j: "K7M2QP" })), legacy), { kind: "ask" }, "lien avec un autre code");
});

test("deux invitations : deux identifiants distincts, tirés du code (ou du lien s'il n'en a pas), stables à la réouverture", async () => {
  const ids = REOPEN.map(([, params]) => /** @type {any} */ (inviteWorld(/** @type {any} */ (decodeInvite(params)), NOW)).me.clientId);
  assert.equal(new Set(ids).size, ids.length, ids.join(", "));
  for (const id of ids) assert.ok(/^inv-[a-z0-9]+$/.test(id) && id !== "inv-lien", id);
  assert.equal(ids[0], "inv-k7m2qp", "tiré du code");
  const a = /** @type {any} */ (decodeInvite({ v: "2", c: "Léa", p: "Lucas" }));
  const b = /** @type {any} */ (decodeInvite({ v: "2", c: "Léa", p: "Emma" }));
  assert.notEqual(inviteId(a), inviteId(b), "sans code : deux élèves différents");
  assert.equal(inviteId(a), inviteId(/** @type {any} */ (decodeInvite({ v: "2", c: "Léa", p: "Lucas" }))), "même lien : même identifiant");
  assert.notEqual(inviteId(/** @type {any} */ (decodeInvite({ v: "2", c: "Léa", p: "Lucas", j: "K7M2QP" }))),
    inviteId(/** @type {any} */ (decodeInvite({ v: "2", c: "Léa", p: "Lucas", j: "Q8RT4M" }))), "même prénom, deux codes : deux invitations");
  // Le lien de Lucas ouvert sur le téléphone d'Emma : une autre invitation, on demande avant de remplacer.
  const emma = /** @type {any} */ (inviteWorld(b, NOW));
  const { calls, io } = fakeIO(emma);
  assert.deepEqual(await landInvite(a, io), { kind: "ask", keep: "/eleve" });
  assert.deepEqual(calls, []);
});

test("règles : une phrase par réglage, jamais de vocabulaire médical", () => {
  assert.equal(theWord("élève"), "l'élève");
  assert.equal(theWord("client"), "le client");
  assert.equal(theWord("athlète"), "l'athlète");
  /** @type {any[]} */
  const variants = [];
  for (const missed of ["decaler", "sauter", "rattraper_weekend"]) for (const progression of ["double", "lineaire", "ressenti"])
    for (const mode of ["toutes", "signaux", "jamais"]) for (const assistant of ["saisies", "aide", "saisies_questions"]) for (const autoProgression of [true, false])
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

test("délai de réponse (K5) : une phrase, des choix courants que le moteur comprend", () => {
  const sp = (/** @type {string} */ x) => x.replace(/[\u00a0\u202f]/g, " ");
  assert.equal(sp(replyText("", null, "élève")), "Rien n'est annoncé : l'élève ne sait pas quand attendre ta réponse.");
  const t = sp(replyText("Sous 24 h en semaine", 24, "client"));
  assert.ok(t.includes("le client lit « Répond sous 24 h en semaine »"), t);
  assert.match(t, /le temps qui reste/);
  assert.match(replyText("quand je peux", null, "athlète"), /ta promesse/);
  for (const d of REPLY_PRESETS) {
    assert.ok(!FORBIDDEN.test(replyText(d, 24, "élève")));
    const w = E.setCoach(world(), { replyDelay: d }, NOW);
    assert.equal(w.coach.replyDelay, d, `${d} : accepté`);
    assert.ok(E.replyHoursOf(w.coach), `${d} : délai lu en heures`);
    assert.equal(E.setCoach(w, { replyDelay: null }, NOW).coach.replyDelay, undefined, "vide : retiré");
  }
});

test("tarifs envisagés", () => {
  assert.equal(planFor(0).id, "decouverte");
  assert.equal(planFor(3).id, "decouverte");
  assert.equal(planFor(4).id, "pro");
  assert.equal(planFor(30).id, "pro");
  assert.equal(planFor(31).id, "proplus");
  assert.equal(PLANS.length, 3);
  assert.equal(plansLine().replace(/\u00a0/g, " "), "Découverte 0 € · Pro 29 € · Pro+ 49 € HT/mois");
  assert.equal(plansLine().split(" · ").length, 3, "chaque formule reste d'un seul tenant");
});

test("arrivée simulée : le mot de bienvenue part avant l'arrivée, en tête du fil, une seule fois (comme le vrai parcours)", () => {
  const w0 = simulate({ seed: DEMO_SEED, now: NOW });
  const n = createInvite(w0, { ...initialForm(w0), firstName: "Lucas" }, "cli_lucas", NOW);
  // Une annonce est déjà dans le fil avant l'arrivée : le mot de bienvenue passe devant.
  const posted = E.sendMessage(n, { clientId: "cli_lucas", from: "coach", kind: "texte", text: "Je t'ai mis la séance A lundi." }, NOW + 1000);
  const later = NOW + 60_000;
  const thread = (/** @type {any} */ x) => x.messages.filter((/** @type {any} */ m) => m.clientId === "cli_lucas").sort((/** @type {any} */ p, /** @type {any} */ q) => p.at - q.at);
  const hello = defaultWelcome("Lucas");
  const a = simulateArrival(posted, "cli_lucas", "Lucas", later);
  const t = thread(a);
  assert.equal(t[0].from, "coach");
  assert.equal(t[0].text, hello, "premier message du fil : le mot du coach");
  assert.ok(t[0].at < t[1].at, "avant l'annonce déjà postée");
  assert.ok(t.findIndex((/** @type {any} */ m) => m.kind === "evenement" && /^Lucas a rejoint/.test(m.text)) > 0, "« Lucas a rejoint » vient après");
  assert.equal(t.filter((/** @type {any} */ m) => m.text === hello).length, 1, "une seule fois");
  // Mot déjà dans le fil (envoyé à la main) : pas de second envoi.
  const twice = E.sendMessage(n, { clientId: "cli_lucas", from: "coach", kind: "texte", text: hello }, NOW + 2000);
  assert.equal(thread(simulateArrival(twice, "cli_lucas", "Lucas", later)).filter((/** @type {any} */ m) => m.text === hello).length, 1, "sans doublon");
  // Démo telle quelle : le mot du coach, puis l'annonce du programme posée à l'invitation, puis l'arrivée.
  const plain = thread(simulateArrival(n, "cli_lucas", "Lucas", later));
  assert.deepEqual(plain.map((/** @type {any} */ m) => [m.from, m.kind]), [["coach", "texte"], ["app", "evenement"], ["app", "evenement"]]);
  assert.equal(plain[0].text, hello);
  assert.match(plain[1].text, /^Nouveau programme/);
  assert.match(plain[2].text, /^Lucas a rejoint/);
  // Même fil que le vrai parcours (joinWorld, côté élève), au même instant.
  const real = joinWorld({ ...posted, me: { clientId: "cli_lucas" } }, { clientId: "cli_lucas", firstName: "Lucas", answers: NO_HEALTH, share: SHARE }, later);
  const shape = (/** @type {any[]} */ list) => list.map(m => [m.from, m.kind, m.text, m.at]);
  assert.deepEqual(shape(t), shape(thread(real)));
  // Mot effacé par le coach, élève inconnu ou déjà arrivé : rien n'est posté.
  assert.equal(postWelcome(a, "cli_lucas", later + 1), a, "déjà arrivé");
  assert.equal(postWelcome(n, "inconnu", later), n);
  const none = createInvite(w0, { ...initialForm(w0), firstName: "Nora", welcome: "" }, "cli_nora", NOW);
  assert.equal(postWelcome(none, "cli_nora", later), none);
});

test("CP-14 : « Choisir plus tard » : ni programme ni « Ton programme est prêt », chez le coach comme sur le téléphone", () => {
  const w = world();
  const f = { ...initialForm(w), firstName: "Nadia", goal: /** @type {const} */ ("sante_bien_etre"), templateId: "" };
  const n = createInvite(w, f, "cli_nadia", NOW);
  const c = /** @type {any} */ (n.clients.find(x => x.id === "cli_nadia"));
  assert.equal(E.programFor(n, c.id), null);
  const hello = welcomeOf(c);
  assert.equal(hello, "Bienvenue Nadia ! Je prépare ton programme : tu le verras ici très vite. En attendant, écris-moi quand tu veux.");
  assert.ok(!/programme est prêt/.test(hello));
  const a = simulateArrival(n, "cli_nadia", "Nadia", NOW + 1000);
  const first = a.messages.filter((/** @type {any} */ m) => m.clientId === "cli_nadia" && m.from === "coach");
  assert.equal(first[0].text, hello);
  // Le lien dit « aucun programme » (t=-) ; le mot par défaut n'y est pas écrit, il est recalculé à l'identique.
  const link = inviteLink({ coach: { firstName: "Steeve", lastName: "", color: "#6D5BFF", word: "élève" },
    student: { firstName: "Nadia", level: "essentiel", goal: "sante_bien_etre", templateId: NO_TEMPLATE, nutrition: "aucune" }, code: c.invite.code, welcome: hello }, BASE);
  const p = paramsOf(link);
  assert.equal(p.t, "-");
  assert.equal(p.b, undefined);
  const back = decodeInvite(p);
  assert.ok(back);
  if (!back) return;
  assert.equal(back.student.templateId, NO_TEMPLATE);
  assert.equal(back.welcome, hello);
  const opened = inviteWorld(back, NOW);
  assert.ok(opened);
  if (!opened) return;
  const me = /** @type {any} */ (opened.clients.find(x => x.id === opened.me.clientId));
  assert.equal(E.programFor(opened, me.id), null, "pas de programme par défaut sur le téléphone non plus");
  assert.equal(welcomeOf(me), hello);
  // Un programme choisi : le mot habituel, rien d'écrit dans le lien pour le programme par défaut.
  assert.equal(defaultWelcome("Nadia", true), defaultWelcome("Nadia"));
});

test("EQ-16 : lieu d'entraînement → même programme adapté chez le coach et sur le téléphone, matériel dans le profil", () => {
  const w0 = simulate({ seed: DEMO_SEED, now: NOW });
  const f = { ...initialForm(w0), firstName: "Nadia", place: /** @type {const} */ ("corps") };
  const tpl = getTemplate(f.templateId);
  assert.ok(tpl);
  assert.match(placeNote(tpl, "corps"), /^Adapté sans matériel : \d+ exercices remplacés\.$/);
  assert.equal(placeNote(tpl, "salle"), "");
  assert.equal(startName(tpl, "corps"), "Full body débutant – maison");
  assert.equal(startName(tpl, "salle"), "Full body débutant");
  const n = createInvite(w0, f, "cli_nadia", NOW);
  const c = /** @type {any} */ (n.clients.find(x => x.id === "cli_nadia"));
  assert.deepEqual(c.equipment, equipmentOf("corps"));
  const prog = E.programFor(n, c.id);
  assert.ok(prog);
  if (!prog) return;
  assert.equal(prog.name, "Full body débutant – maison");
  const items = prog.sessions.flatMap(s => itemsOf(s));
  for (const it of items) assert.ok(!it.exerciseId || isFeasible(it.exerciseId, equipmentOf("corps")), it.exerciseId);
  // Le lien porte le lieu (q=c), et le téléphone construit exactement le même programme.
  const coach = /** @type {any} */ (n.coach);
  const link = inviteLink({ coach: { firstName: coach.firstName, lastName: coach.lastName, color: coach.brand?.color || "", word: coach.word || "élève" },
    student: { firstName: "Nadia", level: c.level, goal: c.goal.type, templateId: prog.templateId || "", nutrition: nutritionOf(c), place: "corps" },
    code: c.invite.code, welcome: storedWelcome(c) }, BASE);
  assert.equal(paramsOf(link).q, "c");
  const back = decodeInvite(paramsOf(link));
  assert.equal(back?.student.place, "corps");
  const opened = back && inviteWorld(back, NOW);
  assert.ok(opened);
  if (!opened) return;
  const me = /** @type {any} */ (opened.clients.find(x => x.id === opened.me.clientId));
  assert.deepEqual(me.equipment, equipmentOf("corps"));
  const theirs = E.programFor(opened, me.id);
  assert.equal(theirs?.name, prog.name);
  const ids = (/** @type {any} */ p) => p.sessions.flatMap((/** @type {any} */ s) => itemsOf(s).map(it => it.exerciseId));
  assert.deepEqual(ids(theirs), ids(prog));
  // Salle (par défaut) : rien d'écrit, rien d'adapté.
  const plain = decodeInvite(paramsOf(inviteLink(inv(), BASE)));
  assert.equal(plain?.student.place, undefined);
});

test("ED-04 : arrivée simulée comme une vraie arrivée : poids, repas, photos et cycle non partagés par défaut", () => {
  const w0 = simulate({ seed: DEMO_SEED, now: NOW });
  for (const level of /** @type {const} */ (["essentiel", "complet", "expert"])) {
    const n = createInvite(w0, { ...initialForm(w0), firstName: "Nadia", level }, "cli_nadia", NOW);
    const a = simulateArrival(n, "cli_nadia", "Nadia", NOW + 1000);
    const c = /** @type {any} */ (a.clients.find(x => x.id === "cli_nadia"));
    assert.ok(c.invite.joinedAt);
    assert.equal(c.consent.forme, true, level);
    assert.equal(c.consent.corps, false, level);
    assert.equal(c.consent.nutrition, false, level);
    assert.equal(c.consent.photos, false, level);
    assert.equal(c.consent.cycle, "rien", level);
  }
});
