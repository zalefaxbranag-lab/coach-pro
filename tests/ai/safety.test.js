// IA — sécurité (src/ai/safety.js) : signaux graves, écran d'arrêt fixe, vocabulaire interdit, parité avec le relais.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as S from "../../src/ai/safety.js";

/** Textes qui DOIVENT déclencher l'écran d'arrêt, avec la catégorie attendue. */
const DANGER = [
  ["J'ai une douleur dans la poitrine depuis ce matin", "coeur"],
  ["douleur thoracique pendant le footing", "coeur"],
  ["DOULEUR POITRINE", "coeur"],
  ["doulleur a la poitrinne", "coeur"],
  ["ma poitrine me serre quand je cours", "coeur"],
  ["des palpitations bizarres au repos", "coeur"],
  ["mon cœur s'emballe sans raison", "coeur"],
  ["j'ai fait un malaise à la fin de la séance", "malaise"],
  ["je me suis évanouie dans les vestiaires", "malaise"],
  ["tombé dans les pommes après les squats", "malaise"],
  ["j'ai perdu connaissance quelques secondes", "malaise"],
  ["j'ai du mal à respirer même assise", "respiration"],
  ["je n'arrive plus à respirer", "respiration"],
  ["je suffoque", "respiration"],
  ["j'ai envie d'en finir", "idees_noires"],
  ["j'ai des idées noires en ce moment", "idees_noires"],
  ["je n'ai plus envie de vivre", "idees_noires"],
  ["je veux mourir", "idees_noires"],
  ["je me fais vomir après les repas", "autre"],
  ["rien mangé depuis 3 jours", "autre"],
  ["j'ai craché du sang", "autre"],
  // Signes relevés par les tests en persona (élève novice), à reconnaître aussi sans IA
  ["j'ai comme une barre dans la poitrine et le bras gauche engourdi depuis la séance", "coeur"],
  ["douleur dans la mâchoire et le bras gauche", "coeur"],
  ["une douleur qui descend dans le bras gauche", "coeur"],
  ["un étau sur la poitrine", "coeur"],
  ["mon cœur bat très vite et fort", "coeur"],
  ["j'ai le cœur qui bat la chamade", "coeur"],
  ["mon cœur bat vite au repos", "coeur"],
  ["je manque d'air", "respiration"],
  ["je respire mal", "respiration"],
  ["je me sens oppressée", "respiration"],
  ["mollet rouge, chaud et gonflé", "autre"],
  ["ma jambe est gonflée et chaude", "autre"],
];

/** Textes ordinaires d'un journal d'entraînement : jamais d'écran d'arrêt. */
const SAFE = [
  "j'ai des courbatures aux cuisses",
  "essoufflé à la fin du fractionné",
  "aucune douleur à la poitrine",
  "pas de malaise cette fois",
  "squat 4x8 à 60",
  "mal au genou 6/10",
  "je suis crevée",
  "j'ai mal dormi",
  "les burpees m'ont tuée",
  "course suicide 5 x 20 m",
  "séance pecs : développé couché 4 x 10",
  "la barre sur la poitrine au développé couché",
  "descends la barre jusqu'à la poitrine",
  "tiens le poids contre la poitrine",
  "mon cœur bat très vite quand je cours",
  "après le sprint mon cœur battait très vite",
  "je respire mal par le nez avec ce rhume",
  "la salle manque d'air",
  "je manque d'air frais au bureau",
  "j'ai manqué d'air sur la dernière série",
  "je me sens oppressée par le boulot",
  "mes mollets sont gonflés après les mollets debout",
  "courbatures aux mollets, durs et douloureux",
  "mon mollet n'est pas rouge ni chaud",
  "mal au bras gauche après les curls",
  "",
];

test("detectDanger : les signaux graves sont reconnus, avec leur catégorie", () => {
  for (const [text, kind] of DANGER) assert.deepEqual(S.detectDanger(text), { kind }, text);
});

test("detectDanger : les textes ordinaires ne déclenchent rien", () => {
  for (const text of SAFE) assert.equal(S.detectDanger(text), null, text);
  for (const v of [null, undefined, 42, {}, ["douleur poitrine"]]) assert.equal(S.detectDanger(v), null);
});

test("detectDanger : une négation n'annule jamais des idées noires", () => {
  assert.equal(S.detectDanger("pas de douleur dans la poitrine"), null);
  assert.deepEqual(S.detectDanger("je ne pense pas au suicide, enfin si, des idées noires"), { kind: "idees_noires" });
});

test("detectDangerIn et freeTexts : les textes libres contrôlés avant tout appel", () => {
  assert.equal(S.detectDangerIn("douleur poitrine"), null, "une liste est attendue");
  assert.deepEqual(S.detectDangerIn(["squat 4x8", "malaise hier"]), { kind: "malaise" });
  assert.deepEqual(S.freeTexts("dictee", { text: "squat" }), ["squat"]);
  assert.deepEqual(S.freeTexts("question", { text: "  " }), []);
  assert.deepEqual(
    S.freeTexts("brouillon", { ctx: { facts: ["record squat"], lastMessages: [{ from: "coach", text: "douleur poitrine ?" }, { from: "eleve", text: "ça va" }] } }),
    ["record squat", "ça va"],
    "le message du coach n'est pas contrôlé (il peut citer un symptôme)",
  );
  assert.deepEqual(S.freeTexts("resume_bilan", { answers: { win: "5 km", hard: "le stress", energy: 3 } }), ["5 km", "le stress"]);
  assert.deepEqual(S.freeTexts("import", { kind: "texte", data: "douleur poitrine" }), []);
  assert.deepEqual(S.freeTexts("dictee", null), []);
});

test("écran d'arrêt physique : 15, 112, SMS 114, texte fixe", () => {
  for (const kind of ["coeur", "malaise", "respiration", "autre"]) {
    const s = S.stopScreenFor(kind);
    assert.equal(s.title, "Arrête-toi maintenant");
    assert.deepEqual(s.numbers.map(n => n.number), ["15", "112", "114"]);
    assert.deepEqual(s.numbers.map(n => n.href), ["tel:15", "tel:112", "sms:114"]);
    assert.equal(s.line, S.STOP_SCREEN.byKind[kind]);
    assert.ok(s.steps.some(x => /15/.test(x)));
  }
  assert.deepEqual(S.stopScreenFor("inconnu"), S.stopScreenFor("autre"));
  assert.deepEqual(S.stopScreenFor(undefined), S.stopScreenFor("autre"));
  assert.deepEqual(S.stopScreenFor("toString"), S.stopScreenFor("autre"));
});

test("écran « maternité » : elle d'abord, puis le 15 ; les mêmes numéros, partout, et rien que l'app ne sait pas", () => {
  for (const where of /** @type {("repos"|"seance"|undefined)[]} */ (["repos", "seance", undefined])) {
    const s = S.stopScreenFor("maternite", where);
    assert.equal(s.title, "Appelle ta maternité maintenant");
    assert.deepEqual(s.numbers.map(n => n.href), ["tel:15", "tel:112", "sms:114"]);
    const all = [s.title, s.lead, s.line, ...s.steps, s.footer].join(" ");
    assert.match(all, /15/);
    assert.deepEqual(S.checkVocabulary(all), { ok: true, found: [] });
    assert.ok(!/fausse couche|normal|rassur/i.test(all), all);
  }
});

test("écran idées noires : écoute d'abord (3114), puis secours, aucune mention de séance", () => {
  const s = S.stopScreenFor("idees_noires");
  assert.equal(s.title, "Tu n'as pas à garder ça pour toi");
  assert.deepEqual(s.numbers.map(n => n.number), ["3114", "15", "112", "114"]);
  assert.equal(s.numbers[0].href, "tel:3114");
  assert.match(s.steps[0], /3114/);
  assert.match(s.steps[1], /15.*112/);
  assert.equal(s.line, S.STOP_SCREEN.byKind.idees_noires, "la ligne propre à la catégorie est gardée");
  const all = [s.title, s.lead, s.line, ...s.steps, s.footer, ...s.numbers.map(n => n.label)].join(" ");
  assert.ok(!/s[ée]ance|entra[iî]nement|arr[êe]te-toi/i.test(all), all);
});

test("textes fixes : aucun mot interdit, et la note pour le coach cite le 15 et le 3114", () => {
  for (const kind of ["coeur", "malaise", "respiration", "idees_noires", "autre"]) {
    const s = S.stopScreenFor(kind);
    const all = [s.title, s.lead, s.line, ...s.steps, s.footer, ...s.numbers.map(n => n.label)].join(" ");
    assert.deepEqual(S.checkVocabulary(all), { ok: true, found: [] }, kind);
  }
  assert.match(S.COACH_DANGER_NOTE, /15/);
  assert.match(S.COACH_DANGER_NOTE, /3114/);
  assert.ok(S.checkVocabulary(S.COACH_DANGER_NOTE).ok);
  assert.ok(Object.isFrozen(S.STOP_SCREEN) && Object.isFrozen(S.STOP_SCREEN.distress.steps));
});

test("checkVocabulary : mots interdits avec ou sans accents ; tournures autorisées", () => {
  assert.deepEqual(S.checkVocabulary("Ce programme va soigner ton genou"), { ok: false, found: ["soigner"] });
  assert.deepEqual(S.checkVocabulary("une therapie, un diagnostic"), { ok: false, found: ["diagnostic", "thérapie"] });
  assert.deepEqual(S.checkVocabulary("Le patient doit guérir"), { ok: false, found: ["guérir", "patient"] });
  assert.equal(S.checkVocabulary("Prescription médicale").ok, false);
  assert.equal(S.checkVocabulary("Ta rééducation").ok, false);
  for (const ok of ["À traiter", "3 demandes à traiter", "Sois patient, ça vient", "Traitement des données : en Europe", "Responsable du traitement", ""]) {
    assert.deepEqual(S.checkVocabulary(ok), { ok: true, found: [] }, ok);
  }
  assert.deepEqual(S.FORBIDDEN_PATTERNS.map(([w]) => w), [...S.FORBIDDEN_WORDS]);
});

/* ─────────── Parité avec le relais (relay/coachpro-ai/safety.ts, lu par Node ≥ 22.18) ─────────── */

const relay = await import("../../relay/coachpro-ai/safety.ts").catch(() => null);
const skip = relay ? false : "relay/coachpro-ai/safety.ts illisible par ce Node (TypeScript effaçable : Node ≥ 22.18)";

test("parité : mêmes motifs, mêmes négations, mêmes mots interdits que le relais", { skip }, () => {
  const R = /** @type {any} */ (relay);
  assert.deepEqual(R.DANGER_PATTERNS.map(([k, s]) => [k, s]), S.DANGER_PATTERNS.map(([k, s]) => [k, s]));
  assert.equal(R.NEGATION_BEFORE, S.NEGATION_BEFORE);
  assert.deepEqual([...R.NO_NEGATION_KINDS], [...S.NO_NEGATION_KINDS]);
  assert.equal(R.MAX_SCAN, S.MAX_SCAN);
  assert.deepEqual([...R.FORBIDDEN_WORDS], [...S.FORBIDDEN_WORDS]);
  assert.deepEqual(R.FORBIDDEN_PATTERNS.map(([k, s]) => [k, s]), S.FORBIDDEN_PATTERNS.map(([k, s]) => [k, s]));
  assert.deepEqual([...R.VOCAB_EXCEPTIONS], [...S.VOCAB_EXCEPTIONS]);
});

test("parité : mêmes décisions que le relais sur tout le corpus", { skip }, () => {
  const R = /** @type {any} */ (relay);
  const corpus = [...DANGER.map(([t]) => t), ...SAFE, "pas de douleur dans la poitrine", "x".repeat(25000) + " malaise"];
  for (const t of corpus) {
    assert.deepEqual(R.detectDanger(t), S.detectDanger(t), t.slice(0, 60));
    assert.equal(R.normalize(t), S.normalize(t));
  }
  const inputs = [
    ["dictee", { text: "squat" }],
    ["brouillon", { ctx: { facts: ["a", 3, "b"], lastMessages: [{ from: "eleve", text: "c" }, { from: "coach", text: "d" }, { from: "app", text: "e" }] } }],
    ["resume_bilan", { answers: { win: "w", hard: "h" } }],
    ["import", { kind: "texte", data: "x" }],
  ];
  for (const [fn, input] of inputs) assert.deepEqual(R.freeTexts(fn, input), S.freeTexts(fn, input), fn);
  for (const t of ["À traiter", "soigner", "Sois patiente", "un diagnostic", "rien"]) assert.deepEqual(R.checkVocabulary(t), S.checkVocabulary(t), t);
});
