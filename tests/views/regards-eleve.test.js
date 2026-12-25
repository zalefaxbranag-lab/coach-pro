// @ts-check
// L'espace d'un vrai élève, lu par une personne qui l'ouvre pour la première fois (rapport du 24 décembre, EL1-…) : des mots vrais, tout de suite.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { html, useState } from "../../src/lib/html.js";
import { store } from "../../src/lib/store.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { Screen } from "../../src/ui/screen.js";
import { StudentShell } from "../../src/views/student/shell.js";
import { Legal } from "../../src/views/shared/legal.js";
import { consentReceipt } from "../../src/views/student/privacy-scopes.js";
import { eventForStudent, alertForStudent } from "../../src/views/student/thread-list-words.js";
import { HealthQuestions } from "../../src/views/student/health-questions.js";
import { joinWorld } from "../../src/views/student/onboarding.js";
import { defaultWelcome, withWelcome } from "../../src/views/shared/invite-link.js";
import { localAnswer } from "../../src/ai/fallback.js";
import { fearLine } from "../../src/ai/heavy-answers.js";
import { localCtx } from "../../src/views/student/assistant-ctx.js";
import { HEALTH_IDS, HEALTH_INTRO, UNSURE, healthAdvice } from "../../src/domain/health.js";
import { addDays } from "../../src/lib/dates.js";
import { setDoors } from "../../src/sync/state.js";
import { rendu } from "../rendu.js";
import { DEMO, DEMO_WORDS, NOW, closeReal, openReal, state, studentWorld } from "../lib/vrais-mondes.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const cid = "julie", coach = /** @type {any} */ (DEMO.coach).firstName;
before(openReal);
after(closeReal);

/** Le compte de cet élève : une adresse (un mot de passe est choisi), ou « » : arrivé par son lien, rien choisi encore. @param {string} mail */
const account = mail => setDoors(/** @type {any} */ ({ link: () => ({ url: "", live: true }), relink: async () => ({}), unsent: () => false, pass: async () => "", mail: () => mail, codeless: async () => false,
  push: { way: () => "icone", prefs: { on: false, off: [] }, on: async () => {}, off: async () => {}, choose: async () => {}, test: async () => {} } }));
/** L'app de l'élève à cette adresse. @param {World} w @param {string} start @param {'suivi'|'solo'} [mode] */
async function app(w, start, mode = "suivi") {
  await store.init(w);
  return rendu(() => html`<${Screen}><${MemoryNav} start=${start}><${StudentShell} base=${`/${mode}`} mode=${mode} /><//><//>`);
}
/** Son seuil de douleur, choisi par son coach. @param {World} w @param {number} n */
const pain = (w, n) => /** @type {any} */ ({ ...w, coach: { ...w.coach, rules: { .../** @type {any} */ (w.coach).rules, painThreshold: n } } });
/** Le titre de l'écran, dans sa barre. @param {ReturnType<typeof rendu>} v */
const title = v => v.nodes(n => n.props.role === "heading" && n.props["aria-level"] === "1").map(n => n.text.trim()).join(" | ");

test("Assistant (EL1-10, EL1-34) : avant la première question, qui ne voit rien, et que certaines questions partent à une IA", async () => {
  state("ok");
  const v = await app(studentWorld(cid), "/suivi/assistant"), txt = v.text();
  assert.equal(title(v), "Assistant", "un titre court, jamais coupé");
  assert.match(txt, new RegExp(`${coach} ne voit rien ici\\.`));
  assert.match(txt, /Certaines questions partent à une IA \(États-Unis\)\./);
  await v.tap("Autres actions");
  await v.tap(/^Où vont mes questions/);
  const said = v.nodes(n => /\bwrap-rows\b/.test(String(n.props.class || "")) && /Les autres questions/.test(n.text));
  assert.equal(said.length, 1, "la réponse se lit en entier (lignes dépliées)");
  assert.match(said[0].text.replace(/\s+/g, " "), /avec ton prénom, celui de \S+, ton objectif et tes séances de la semaine/);
  for (const re of DEMO_WORDS) assert.doesNotMatch(txt, re);
});

test("Forme du jour coupée (EL1-11) : l'exception se dit tout de suite, au vrai seuil du coach, et reste sous l'interrupteur", async () => {
  assert.equal(consentReceipt("forme", false, "Sam", false, false, 4), "Sam ne voit plus ta forme du jour, sauf une douleur à partir de 4/10.");
  assert.equal(consentReceipt("photos", false, "Sam", false, false, 4), "Sam ne voit plus tes photos.", "les autres partages n'ont pas d'exception");
  for (const n of [4, 6]) {
    state("ok");
    const v = await app(pain(studentWorld(cid), n), "/suivi/confidentialite");
    assert.doesNotMatch(v.text(), /voit seulement une douleur/, "partagée : rien de plus à lire");
    const forme = v.nodes(x => x.type === "button" && x.props.role === "switch" && /forme du jour/.test(String(x.props["aria-label"])));
    assert.equal(forme.length, 1);
    await v.act(() => forme[0].props.onClick({ stopPropagation() {}, preventDefault() {} }));
    assert.equal(store.get().clients[0].consent.forme, false);
    assert.ok(v.text().includes(`${coach} voit seulement une douleur à partir de ${n}/10.`), v.text().slice(0, 600));
  }
});

test("Confidentialité (EL1-14) : trois lignes d'abord, avec le prénom de son coach ; « Tout lire » ouvre le reste ; l'exception y est", async () => {
  const page = (/** @type {string} */ start) => rendu(() => html`<${Screen}><${MemoryNav} start=${start}><${Legal} /><//><//>`);
  const v = page("/mentions?coach=Samuel"), first = v.text();
  assert.equal(title(v), "Confidentialité", "un titre court, jamais coupé");
  assert.match(first, /Samuel voit Tes séances et tes réponses santé\./);
  assert.match(first, /Poids, repas, photos Seulement si tu l'allumes\./);
  assert.match(first, /Tu peux tout effacer/);
  assert.ok(first.split(" ").length <= 60, `${first.split(" ").length} mots au premier regard`);
  assert.doesNotMatch(first, /Hébergement/);
  await v.tap("Tout lire");
  for (const h of ["Avec un compte", "Intelligence artificielle", "Santé", "Hébergement", "Crédits"]) assert.ok(v.nodes(n => n.type === "h2" && n.text.trim() === h).length === 1, h);
  assert.match(v.text(), /une douleur à partir du seuil fixé par son coach, ou une alerte \(malaise…\), lui est toujours transmise/);
  // Depuis l'accueil, on ne sait pas qui lit : rien n'est dit « ton coach voit » à un coach.
  const home = page("/mentions").text();
  assert.match(home, /Chiffré avant de partir/);
  assert.doesNotMatch(home, /Ton coach voit/);
});

test("Mes données (EL1-15) : sans mot de passe, l'app ne promet jamais de tout rendre ; elle dit comment", async () => {
  account("");
  const moi = (await app(studentWorld(cid), "/suivi/moi")).text();
  assert.match(moi, /Mon compte Un mot de passe, si tu veux/, "l'arrivée a promis « sans mot de passe pour commencer » : rien d'inquiétant ici (EL1-21)");
  const bare = await app(studentWorld(cid), "/suivi/moi/donnees");
  assert.doesNotMatch(bare.text(), /te rend tout/);
  assert.match(bare.text(), /Choisir un mot de passe Il te rendra tout sur un nouveau téléphone\./);
  account("lea@exemple.test");
  const safe = await app(studentWorld(cid), "/suivi/moi/donnees");
  assert.match(safe.text(), /« Mon compte » te rend tout\./);
  assert.doesNotMatch(safe.text(), /Choisir un mot de passe/);
});

const HOUR = 3600000, NO = Object.fromEntries(HEALTH_IDS.map(id => [id, false]));
/** Une vraie élève qui vient d'ouvrir son lien ; son coach a tapé son propre prénom vite, en minuscules. @returns {World} */
function invited() {
  const w = /** @type {any} */ ({ v: 1, ns: "suivi", createdAt: 0, clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: "nadia" },
    coach: { id: "coach", firstName: "Samuel", lastName: "Roy", brand: { color: "#123456" }, word: "élève", rules: E.normRules({ ...E.DEFAULT_RULES }) } });
  const x = E.addClient(w, { id: "nadia", firstName: "Nadia", level: "essentiel", format: "distance", timezone: "Europe/Paris", goal: "remise_en_forme" }, NOW - HOUR);
  return E.assignProgram(x, { templateId: "tpl-fullbody-debutant", clientIds: ["nadia"], id: "prg" }, NOW - HOUR + 1);
}

test("Bilan (EL1-25) : pendant les questions, aucun compte de séances ; la faim dit pourquoi ; l'exemple ne note pas", async () => {
  state("ok");
  const v = await app({ ...studentWorld(cid), checkins: [] }, "/suivi/bilan"), seen = [v.text()];
  for (const q of [/^Correcte/, /^Normale/, /^Bas /, /^Bon /]) {
    await v.tap(q);
    await v.act(() => new Promise(r => setTimeout(r, 300))); // le temps de voir sa réponse choisie
    seen.push(v.text());
  }
  for (const t of seen) assert.doesNotMatch(t, /séances? sur \d|mes 3 séances/, t.slice(0, 300));
  assert.match(seen[1], /Ta faim \? Pour voir si tu manges assez\./);
  assert.match(seen[4], new RegExp(`Un mot pour ${coach} \\?`));
  await v.tap(new RegExp(`^Envoyer à ${coach}$`));
  assert.match(v.text(), /séances? sur \d/, "le compte se lit une fois, sous le bilan envoyé");
  const none = E.submitCheckin({ ...studentWorld(cid), checkins: [], days: { [cid]: {} } }, { clientId: cid, answers: { energy: 2, hunger: 3, stress: 4, sleep: 2 } }, NOW);
  const bare = (await app(none, "/suivi/bilan")).text();
  assert.match(bare, /Envoyé\./);
  assert.doesNotMatch(bare, /Aucune séance|0 séance/, "une semaine sans rien : personne ne le lui redit");
});

test("Bilan (EL1-17) : sans réseau, il part tout seul ; rien d'autre à envoyer soi-même", async () => {
  const answers = { energy: 4, hunger: 3, stress: 2, sleep: 4 }, base = { ...studentWorld(cid), checkins: [] };
  for (const phase of /** @type {const} */ (["off", "ok"])) {
    state(phase);
    const txt = (await app(E.submitCheckin(base, { clientId: cid, answers }, NOW), "/suivi/bilan")).text();
    assert.match(txt, phase === "off" ? /C'est noté\. Pas de réseau : ton bilan partira tout seul/ : new RegExp(`Envoyé\\. ${coach} te répond`));
    assert.doesNotMatch(txt, /Envoyer mon bilan/, phase);
  }
});

test("Progrès (EL1-29) : « Ma régularité » attend deux semaines ; après, elle est là", async () => {
  state("ok");
  const w = studentWorld(cid), me = w.clients[0], today = E.todayOf(me, NOW), plan = w.programs.find(p => p.id === me.programId);
  assert.ok(plan);
  /** Arrivée il y a `n` jours, avec une séance faite le jour même. @param {number} n */
  const since = n => {
    const from = addDays(today, -n), at = NOW - n * 24 * HOUR, days = Object.fromEntries(Object.entries(w.days[cid]).filter(([k]) => k >= from));
    const log = { id: "l0", sessionId: plan.sessions[0].id, name: plan.sessions[0].name, status: "faite", startedAt: at - HOUR, endedAt: at, exos: [{ itemId: "i", exerciseId: "squat_goblet", name: "Squat goblet", sets: [{ reps: 10, at }] }] };
    return /** @type {any} */ ({ ...w, clients: [{ ...me, since: from, invite: { ...(me.invite || {}), joinedAt: at } }], days: { [cid]: { ...days, [from]: { ...(days[from] || {}), sessions: [log] } } } });
  };
  for (const n of [0, 6, 13]) assert.doesNotMatch((await app(since(n), "/suivi/progres")).text(), /Ma régularité/, `${n} jours`);
  assert.match((await app(since(21), "/suivi/progres")).text(), /Ma régularité/);
});

test("Messages (EL1-30, RC1-33) : dans mon propre fil, l'app me parle à moi ; mes mots, eux, restent les miens", () => {
  const line = (/** @type {string} */ t) => eventForStudent(t, "Nadia", "Samuel");
  /** @type {[string, string][]} */
  const SAID = [["Nadia a rejoint le suivi de Samuel.", "Tu as rejoint le suivi de Samuel."], ["Nadia a rejoint le suivi de samuel.", "Tu as rejoint le suivi de Samuel."],
    ["Nouveau programme de samuel : Full body débutant.", "Nouveau programme de Samuel : Full body débutant."], ["Nadia a arrêté son suivi.", "Tu as arrêté ton suivi."],
    ["Séance faite : Nadia et la barre", "Séance faite : Nadia et la barre"], ["Samuel a noté ta séance.", "Samuel a noté ta séance."]];
  for (const [text, want] of SAID) assert.equal(line(text), want);
  assert.equal(alertForStudent("nadia a mal au bas du dos (6/10)"), "ta douleur au bas du dos (6/10)");
  assert.equal(alertForStudent("Nadia a répondu « oui » au questionnaire santé"), "ta santé");
  assert.equal(alertForStudent("Douleur au genou (6/10)"), "douleur au genou (6/10)");
});

test("Messages (EL1-30) : le vrai fil, à l'arrivée puis après une réponse du coach depuis sa carte", async () => {
  state("ok");
  const w = E.acceptInvite(invited(), { code: invited().clients[0].invite?.code, firstName: "Nadia" }, NOW - 1800000);
  const said = E.sendMessage(w, { clientId: "nadia", from: "coach", kind: "texte", text: "On évite les squats.", ref: { type: "alerte", id: "x", label: "Nadia a mal au bas du dos (6/10)" } }, NOW - 60000);
  const v = await app(said, "/suivi/fil");
  assert.match(v.text(), /Tu as rejoint le suivi de Samuel\./);
  assert.match(v.text(), /À propos de : ta douleur au bas du dos \(6\/10\)/);
  assert.doesNotMatch(v.text(), /[Nn]adia a /);
});

test("« J'ai honte » (EL1-30) : ni « avoir peur, c'est normal », ni la fréquence des pesées", () => {
  const ctx = /** @type {any} */ (localCtx(studentWorld(cid), cid, NOW)), reply = (/** @type {string} */ t) => /** @type {any} */ (localAnswer(t, ctx)).reply;
  for (const t of ["Je pèse 92 kg et j'ai honte", "j'ai honte de mon poids", "J'ai honte, je pèse 92 kg"]) {
    assert.match(fearLine(t), /Ton corps ne dit pas ce que tu vaux\./, t);
    assert.match(reply(t), /il ne dit pas ce que tu vaux/, t);
  }
  assert.match(fearLine("j'ai honte d'aller à la salle"), /Tu n'as à avoir honte de rien/);
  assert.match(fearLine("j'ai peur de me faire mal"), /Avoir peur au début, c'est normal/, "à une peur, la phrase d'avant");
  for (const t of ["j'ai honte je prends que 2 kg", "je pèse 92 g de riz"]) assert.doesNotMatch(reply(t), /ce que tu vaux/, t);
});

test("Santé (EL1-19) : on peut ne pas répondre, sans rien perdre de la prudence, et on sait ce que le coach lira", async () => {
  state("ok");
  await store.init(studentWorld(cid));
  /** @type {any} */ let form = {};
  function Host() {
    const [f, setF] = useState({});
    form = f;
    return html`<${HealthQuestions} form=${f} onChange=${setF} coach="Samuel" />`;
  }
  const v = rendu(() => html`<${Screen}><${MemoryNav} start="/suivi/sante"><${Host} /><//><//>`);
  assert.match(HEALTH_INTRO.replace(/\u00a0/g, " "), /si tu préfères ne pas répondre, choisis « Je ne sais pas »/);
  await v.tap("Je préfère ne pas répondre");
  assert.equal(form.grossesse, UNSURE);
  assert.match(v.text(), /Samuel lira « Ne sait pas »\./);
  const on = v.nodes(n => n.type === "button" && n.props["aria-pressed"] === "true").map(n => n.text.trim());
  assert.deepEqual(on, ["Je préfère ne pas répondre"], "une seule réponse cochée");
  assert.deepEqual(healthAdvice({ ...NO, grossesse: UNSURE }, "Samuel"), healthAdvice({ ...NO, ...form }, "Samuel"), "la même prudence que « Je ne sais pas »");
});

test("« Bienvenue » (écran trop chargé n° 2) : ce qui décide, la séance, « C'est parti » ; les conseils se rouvrent", async () => {
  state("ok");
  const g = /** @type {any} */ (globalThis), had = Object.getOwnPropertyDescriptor(g, "localStorage"), kept = new Map();
  Object.defineProperty(g, "localStorage", { configurable: true, value: { getItem: (/** @type {string} */ k) => kept.get(k) ?? null, setItem: (/** @type {string} */ k, /** @type {string} */ x) => void kept.set(k, String(x)), removeItem: (/** @type {string} */ k) => void kept.delete(k) } });
  try {
    kept.set("elan1.join-draft", JSON.stringify({ clientId: "nadia", step: 4, name: "Nadia", answers: { ...NO, malaise: true }, zones: [], share: {}, at: NOW }));
    const v = await app(invited(), "/suivi?e=4"), txt = v.text();
    assert.match(txt, /Bienvenue, Nadia !/);
    assert.match(txt, /Il te faut d'abord le feu vert d'un médecin\. En attendant, ta première séance reste douce/, "la sécurité ne se range pas");
    assert.doesNotMatch(txt, /tu peux aussi la faire maintenant/, "jamais à côté de « d'abord le feu vert »");
    assert.equal(txt.split(/marche et mobilité/).length - 1, 1, "dit une seule fois");
    assert.doesNotMatch(txt, /Garde Élan sous la main/, "l'accueil le propose déjà, à l'arrivée");
    assert.doesNotMatch(txt, /Avant ta première séance/);
    const main = v.nodes(n => n.type === "button" && /\bprimary\b/.test(String(n.props.class || ""))).map(n => n.text.trim());
    assert.deepEqual(main, ["C'est parti"]);
    await v.tap(/^Relire les conseils/);
    assert.match(v.text(), /Avant ta première séance/, "rien n'est perdu");
  } finally { if (had) Object.defineProperty(g, "localStorage", had); else delete g.localStorage; }
});

test("Moi (EL1-33) : aucun mot d'informaticien, et la même chose ne se dit pas deux fois", async () => {
  state("ok");
  const v = await app(studentWorld(cid), "/suivi/moi/donnees");
  assert.match(v.text(), /Exporter vers une autre app Si tu changes d'app un jour\./);
  assert.doesNotMatch(v.text(), /JSON|fichier technique/);
});

test("« samuel » (RC1-33) : un prénom tapé en minuscules prend sa majuscule, celui du coach déjà enregistré aussi", () => {
  const w0 = /** @type {any} */ ({ ...invited(), ns: "pro" }), low = { ...w0, coach: { ...w0.coach, firstName: "samuel" } };
  assert.equal(E.syncWorld(low, NOW).coach?.firstName, "Samuel", "un compte déjà ouvert");
  assert.equal(E.setCoach(w0, { firstName: "jean-marc" }, NOW).coach?.firstName, "Jean-Marc");
  const names = (/** @type {World} */ w) => w.clients.map(c => c.firstName);
  assert.deepEqual(names(E.addClient(w0, { id: "z", firstName: "élise" }, NOW)), ["Nadia", "Élise"]);
  assert.deepEqual(names(E.updateClient(w0, { clientId: "nadia", patch: { firstName: "nadège" } }, NOW)), ["Nadège"]);
  assert.deepEqual(names(E.updateClient(w0, { clientId: "nadia", patch: { firstName: "McKenna" } }, NOW)), ["McKenna"], "écrit autrement : on n'y touche pas");
  // Le mot de bienvenue, préparé au prénom tapé vite ; celui que le coach a écrit lui-même reste le sien.
  const hello = (/** @type {string} */ text, firstName = "Nadia") => joinWorld(withWelcome(invited(), "nadia", text), { clientId: "nadia", firstName, answers: NO, share: {} }, NOW).messages.filter(m => m.from === "coach").map(m => m.text);
  assert.deepEqual(hello(defaultWelcome("nadia")), [defaultWelcome("Nadia")]);
  assert.deepEqual(hello(defaultWelcome("nadia"), "sam"), [defaultWelcome("Sam")]);
  assert.deepEqual(hello("salut nadia !"), ["salut nadia !"]);
});
