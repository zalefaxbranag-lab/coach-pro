// Les questions courantes d'une vraie débutante ont leur réponse sur le téléphone, sans IA ni réseau (src/ai/faq-read.js, faq.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { ASKED as FIRST, NOT_ASKED } from "./faq-corpus.js";
import { ASKED_MORE } from "./faq-corpus-more.js";
import { topicsOf, plainAsk, isHello, SOFT } from "../../src/ai/faq-read.js";
import { TOPIC_IDS, EARLY, OVER_PAIN } from "../../src/ai/faq.js";
import { localAnswer, askText } from "../../src/ai/fallback.js";

/** Toutes les façons de poser chaque question courante, par sujet. @type {Record<string, string[]>} */
const ASKED = {};
for (const [id, list] of [...Object.entries(FIRST), ...Object.entries(ASKED_MORE)]) ASKED[id] = [...(ASKED[id] || []), ...list];

const CTX = { firstName: "Julie", coachFirstName: "Léa", sex: "F", today: "2026-12-21" };
/** Sa journée et ses réglages, comme le téléphone les donne (assistant-ctx.js). */
const FULL = {
  ...CTX, level: "complet", schedule: "fixe", missed: "decaler", plan: { kind: "seance", name: "Séance B", items: [{ name: "Squat goblet", exerciseId: "squat-goblet" }] }, program: [{ name: "Squat goblet", exerciseId: "squat-goblet" }],
  day: "seance", minutes: 40, perWeek: 3, ahead: [{ word: "aujourd'hui", name: "Séance B", move: "move" }, { word: "mercredi", name: "Séance C", move: "move" }], food: { mode: "habitudes" },
  seen: { forme: true, corps: true, nutrition: true, photos: false }, weigh: "today", cycle: true, canHabits: false, hasHabits: true, reply: "sous 24 h en semaine", raise: "auto", shared: true,
};
const SOLO = { ...FULL, coachFirstName: "", reply: undefined, shared: undefined, canHabits: true };
/** Des personnes différentes : la même question n'a pas la même réponse. @type {Record<string, Record<string, any>>} */
const WHO = {
  julie: FULL, solo: SOLO, "sans rien savoir": CTX, invitée: { ...FULL, coachUnreached: true, shared: undefined, canHabits: true },
  essentiel: { ...FULL, level: "essentiel", schedule: "souple", food: undefined, weigh: "lien" }, expert: { ...FULL, level: "expert", food: { mode: "macros", kcal: 2500, protein: 170, byCoach: true }, raise: "coach" },
  calories: { ...FULL, food: { mode: "calories", kcal: 2310 } }, présentiel: { ...FULL, day: "repos", ahead: [{ word: "mercredi", name: "Séance 2", move: "ask", inPerson: true }] },
  enceinte: { ...FULL, care: "grossesse", born: "attend" }, "après une naissance": { ...FULL, care: "grossesse", born: "attend", newborn: true }, alimentaire: { ...FULL, care: "alimentaire" }, mineure: { ...FULL, care: "mineur" },
  "feu vert attendu": { ...FULL, care: "feu_vert" }, pause: { ...FULL, day: "pause", ahead: [], plan: null }, malade: { ...FULL, day: "malade" }, "pas de programme": { ...FULL, day: "aucun", ahead: [], plan: null, program: undefined, schedule: undefined, perWeek: undefined, minutes: undefined },
  "pas de programme, seule": { ...SOLO, day: "aucun", ahead: [], plan: null, program: undefined, schedule: undefined, perWeek: undefined, minutes: undefined },
  "séance adaptée": { ...FULL, why: "Courte nuit et peu d'énergie : une série de moins par exercice." }, installée: { ...FULL, installed: true },
};
/** @param {string} q @param {string} [coach] */
const topics = (q, coach = "Léa") => topicsOf(askText(q, coach), coach ? "lea" : "").map(x => x.id);

test("chaque question courante est lue comme son sujet, et sa réponse n'est jamais « pas de réponse toute prête »", () => {
  /** @type {string[]} */
  const wrong = [];
  for (const [id, list] of Object.entries(ASKED)) {
    assert.ok(list.length >= 3, `${id} : au moins trois façons de le demander`);
    for (const q of list) {
      const got = topics(q), a = localAnswer(q, CTX);
      if (got[0] !== id) wrong.push(`« ${q} » : ${got[0] || "rien"} au lieu de ${id}`);
      if (a.generic || a.danger || !String(a.reply || "").trim()) wrong.push(`« ${q} » : sans réponse`);
    }
  }
  assert.deepEqual(wrong, []);
});

test("chaque sujet a ses exemples, et aucun exemple n'a perdu son sujet", () => {
  assert.deepEqual(TOPIC_IDS.filter(id => !ASKED[id]), []);
  assert.deepEqual(Object.keys(ASKED).filter(id => !TOPIC_IDS.includes(id)), []);
  for (const id of [...EARLY, ...OVER_PAIN, ...SOFT]) assert.ok(TOPIC_IDS.includes(id), id);
});

test("une phrase sans rapport n'est prise pour aucun sujet : mieux vaut le dire que répondre à côté", () => {
  for (const q of NOT_ASKED) assert.deepEqual(topics(q), [], q);
  for (const q of ["Il va pleuvoir demain ?", "raconte-moi une blague", "quelle est la capitale de l'Espagne ?"]) assert.equal(localAnswer(q, CTX).generic, true, q);
});

test("ce qui se lit ailleurs passe toujours avant : signe grave, douleur, grossesse, tristesse, régime dangereux", () => {
  for (const q of ["comment je note ma séance, j'ai une douleur dans la poitrine", "j'ai oublié de noter que j'ai fait un malaise", "c'est normal de ne plus sentir mon bras ?"]) assert.ok(localAnswer(q, FULL).danger || localAnswer(q, FULL).care, q);
  for (const q of ["j'ai mal au genou, je fais quoi ?", "je peux faire ma séance avec mal au dos ?"]) assert.ok(localAnswer(q, FULL).pain, q);
  assert.match(localAnswer("je suis enceinte, je peux continuer le sport ?", FULL).reply, /sage-femme/);
  assert.match(localAnswer("je pleure tous les soirs", FULL).reply, /3114/);
  assert.match(localAnswer("je veux perdre 10 kilos en 1 mois", FULL).reply, /n'est pas sans danger/);
  // Enceinte, des « règles » ne sont pas des règles.
  assert.match(localAnswer("je peux faire du sport pendant mes règles ?", WHO.enceinte).reply, /si tu saignes, même un peu, appelle ta maternité/);
});

test("la peur, la culpabilité et l'envie d'abandonner gardent leurs mots", () => {
  assert.match(localAnswer("j'ai peur de mal faire", FULL).reply, /Se tromper au début, tout le monde le fait/);
  assert.match(localAnswer("j'ai craqué sur une pizza", FULL).reply, /Un repas ne défait pas/);
  assert.match(localAnswer("je suis nulle", FULL).reply, /ça ne dit rien de ce que tu vaux/);
  for (const id of SOFT) assert.equal(localAnswer(ASKED[id][0], FULL).quick, undefined, `${id} : l'IA d'abord, si elle est là`);
});

const FORBIDDEN = /\b(trait(?:er|é|ée|és|ées|ement|ements|ons|ez|ent|e|es)?|soign\w*|guéri\w*|rééduc\w*|diagnost\w*|thérap\w*|patients?|patiente?s?|ordonnances?|prescri\w*|tendinite|entorse|lésion|déchirure|arthrose)\b/i;
test("chaque réponse, pour chaque personne : du français simple, court, tutoyé, sans jargon ni mot médical", () => {
  let n = 0;
  // Dix-neuf personnes, tous les sujets : trois questions chacun, sinon ce test dure deux minutes.
  for (const [who, c] of Object.entries(WHO)) for (const id of TOPIC_IDS) for (const q of ASKED[id].slice(0, 3)) {
    const a = localAnswer(q, c), t = a.reply, at = `${who}, ${q} : « ${t} »`;
    if (a.danger) continue;
    n++;
    assert.ok(t.trim().length >= 40 && t.length <= 700, `longueur ${t.length} ${at}`);
    assert.ok(!FORBIDDEN.test(t), `mot médical ${at}`);
    assert.ok(!/(?<!rendez-)\bvous (?!alt)|\bvotre\b|\bvos (?!messages)|\bRPE\b|\bRIR\b/i.test(t), `ton ${at}`);
    assert.ok(!/\s[,.]/.test(t) && !/[^\s][?!;:]/.test(t) && !/ {2,}/.test(t) && !/\$\{|undefined|NaN|\bnull\b/.test(t), `typographie ${at}`);
    assert.ok(!/[a-zé]\((?:e|ne|se|trice)\)|·e\b/.test(t), `écriture ${at}`);
  }
  assert.ok(n > 5000, String(n));
});

test("en solo : ni coach nommé, ni « transmets », ni rien à lui faire suivre", () => {
  for (const c of [SOLO, WHO["pas de programme, seule"]]) for (const id of TOPIC_IDS) for (const q of ASKED[id]) {
    if (/léa|lea\b|coach/i.test(q)) continue;
    const a = localAnswer(q, c);
    assert.ok(!/\bLéa\b|[Tt]ransmet|\bundefined\b/.test(a.reply), `${q} : « ${a.reply} »`);
    assert.equal(a.toCoach, false, q);
  }
});

test("prudence : jamais d'invitation à se peser, à se mesurer, à manger moins ou à jeûner", () => {
  for (const who of ["enceinte", "après une naissance", "alimentaire", "mineure"]) for (const id of TOPIC_IDS) for (const q of ASKED[id].slice(0, 6)) {
    const a = localAnswer(q, WHO[who]), at = `${who}, ${q} : « ${a.reply} »`;
    if (["corriger", "progres", "marche"].includes(id)) continue; // Corriger une pesée déjà notée, où sont les courbes : rien à encourager.
    assert.ok(!["pesee", "poids", "mesures"].includes(String(a.go || "")), at);
    assert.ok(!/une à trois fois par semaine|une fois par mois suffit|le matin, à jeun|un demi-kilo|\bkcal\b/i.test(a.reply), at);
  }
});

test("élève invité : l'app ne dit jamais que le coach est au courant", () => {
  for (const id of TOPIC_IDS) for (const q of ASKED[id].slice(0, 6)) {
    const a = localAnswer(q, WHO.invitée);
    assert.ok(!/Léa (?:voit|est au courant|s'en sert|répond)/.test(a.reply), `${q} : « ${a.reply} »`);
  }
});

test("deux questions dans le même message : les deux réponses, et la santé d'abord", () => {
  const two = localAnswer("comment je corrige une série ? et je dois boire combien d'eau ?", FULL);
  assert.match(two.reply, /touche-la[\s\S]*1,5 à 2 litres/);
  const sick = localAnswer("je suis malade, je peux déplacer ma séance ?", FULL);
  assert.deepEqual([sick.care, sick.quick], [true, undefined]);
  assert.match(sick.reply, /^Repose-toi/);
});

test("« bonjour » et « merci » reçoivent un mot, pas une excuse ; suivis d'une question, c'est la question qui compte", () => {
  for (const q of ["bonjour", "Salut !", "merci beaucoup", "ça va ?"]) assert.equal(isHello(plainAsk(q.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""))), true, q);
  assert.match(localAnswer("bonjour", CTX).reply, /^Bonjour !/);
  assert.match(localAnswer("bonjour, comment je change la langue ?", CTX).reply, /en français/);
  assert.match(localAnswer("merci ! et je mange quoi avant la séance ?", CTX).reply, /banane/);
});

test("la réponse suit sa journée : séance, repos, pause, rendez-vous, rien de prévu, séance adaptée", () => {
  const ask = (/** @type {string} */ q, /** @type {string} */ who) => localAnswer(q, WHO[who]);
  assert.match(ask("je fais quoi aujourd'hui ?", "julie").reply, /^Aujourd'hui : Séance B, environ 40 min\./);
  assert.match(ask("je fais quoi aujourd'hui ?", "présentiel").reply, /c'est repos/);
  assert.match(ask("je fais quoi aujourd'hui ?", "pause").reply, /en pause/);
  assert.match(ask("je peux déplacer ma séance ?", "présentiel").reply, /rendez-vous avec Léa.*« Pas possible mercredi \? »/);
  assert.match(ask("je peux déplacer ma séance ?", "pause").reply, /rien à déplacer/);
  assert.match(ask("je peux déplacer ma séance ?", "essentiel").reply, /pas de jours fixes/);
  assert.match(ask("pourquoi ma séance est plus courte ?", "séance adaptée").reply, /Courte nuit et peu d'énergie/);
  assert.match(ask("je dois manger combien de protéines ?", "expert").reply, /environ 170 g par jour, fixé par Léa/);
  assert.match(ask("combien de calories je dois manger ?", "calories").reply, /2.310 kcal/);
  assert.match(ask("comment installer l'app ?", "installée").reply, /déjà fait/);
});

test("lire une question reste instantané", () => {
  const all = Object.values(ASKED).flat(), t0 = performance.now();
  for (const q of all) localAnswer(q, FULL);
  const each = (performance.now() - t0) / all.length;
  assert.ok(each < 25, `${each.toFixed(1)} ms par question`);
});
