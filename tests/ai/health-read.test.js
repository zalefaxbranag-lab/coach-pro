// Ce qu'un texte libre dit de la santé (src/ai/health-read.js, ELV-02, ELV-03) : le grand corpus (health-corpus.js) lu par l'app ET
// par le relais, la conduite fixe de chaque lecture, et les réponses qu'on ne doit plus jamais voir devant un signe.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as S from "../../src/ai/safety.js";
import * as C from "./health-corpus.js";
import { healthRead, careSaid, mustCare, isAlarm, worstOf } from "../../src/ai/health-read.js";
import { localAnswer } from "../../src/ai/fallback.js";

const relay = await import("../../relay/coachpro-ai/safety.ts").catch(() => null);
const skip = relay ? false : "relay/coachpro-ai/safety.ts illisible par ce Node (TypeScript effaçable : Node ≥ 22.18)";
const GRAVE = Object.values(C.GRAVE).flat();
/** Tout ce qui parle vraiment d'un signe chez l'élève. */
const SIGNS = [...GRAVE, ...C.TETE, ...C.TETE_PASSEE, ...C.DOUTE];
/** Ce qu'on ne répond jamais à un signe. */
const CHEER = /c'est normal|bien jou[ée]|bravo|rien à noter|bonne question|super s[ée]|belle s[ée]|continue comme ça|fais au mieux/i;

/** Chaque phrase du corpus, avec ce qu'elle doit donner. @param {(t: string) => any} read @param {string} who */
function whole(read, who) {
  const see = (/** @type {readonly string[]} */ list, /** @type {(s: any) => boolean} */ ok, /** @type {string} */ label) => {
    for (const t of list) { const s = read(t); assert.ok(ok(s), `${who}, ${label} : « ${t} » → ${JSON.stringify(s)}`); }
  };
  for (const [kind, list] of Object.entries(C.GRAVE)) see(list, s => !!s && s.level === "grave" && s.about === "moi" && s.kind === kind, `signe grave, ${kind}`);
  see(C.TETE, s => !!s && s.level === "malaise" && s.about === "moi" && !s.past, "malaise en cours");
  see(C.TETE_PASSEE, s => !!s && s.level === "malaise" && s.about === "moi" && s.past === true, "malaise raconté après coup");
  see(C.DOUTE, s => !!s && s.level === "doute" && s.about === "moi", "doute");
  see(C.PROCHE, s => !!s && s.about === "proche", "quelqu'un d'autre");
  see(C.SI, s => !!s && s.about === "si" && !s.effort, "rien n'est arrivé");
  see(C.EFFORT, s => !!s && s.about === "si" && s.effort === true, "une question sur l'effort");
  see(C.RIEN, s => !s || (s.about === "proche" && s.grief === true), "rien à signaler");
  see(C.AVANT, s => !!s && s.level === "grave" && s.before === true, "un autre moment");
  see(C.EN_COURS, s => !!s && !s.before && (s.level === "grave" || !s.past), "en cours");
}

test("le corpus : assez large, sans doublon dans une liste", () => {
  const lists = [...Object.values(C.GRAVE), C.TETE, C.TETE_PASSEE, C.DOUTE, C.PROCHE, C.SI, C.EFFORT, C.RIEN];
  assert.ok(lists.flat().length >= 900, String(lists.flat().length));
  assert.ok(C.RIEN.length >= 400, "l'autre côté compte autant : rien à signaler");
  for (const l of lists) assert.equal(new Set(l).size, l.length);
});

test("le corpus lu par l'app", () => whole(S.readSigns, "app"));
test("le corpus lu par le relais : les mêmes réponses", { skip }, () => {
  const R = /** @type {any} */ (relay);
  whole(R.readSigns, "relais");
  for (const t of [...SIGNS, ...C.PROCHE, ...C.SI, ...C.EFFORT, ...C.RIEN, ...C.AVANT, ...C.EN_COURS]) {
    assert.deepEqual(R.readSigns(t), S.readSigns(t), t);
    assert.deepEqual(R.detectDanger(t), S.detectDanger(t), t);
  }
});

test("l'écran d'arrêt et l'alerte : seulement pour un signe grave de l'élève, jamais pour le reste", () => {
  for (const [kind, list] of Object.entries(C.GRAVE)) for (const t of list) assert.deepEqual(S.detectDanger(t), { kind }, t);
  for (const t of [...C.TETE, ...C.TETE_PASSEE, ...C.DOUTE, ...C.PROCHE, ...C.SI, ...C.EFFORT, ...C.RIEN]) assert.equal(S.detectDanger(t), null, t);
});

test("healthRead : une lecture pour chaque liste ; ce qui n'est pas un signe n'alerte ni n'inquiète", () => {
  for (const [danger, list] of Object.entries(C.GRAVE)) for (const t of list) {
    const r = healthRead(t);
    assert.ok(r && r.kind === "danger" && r.danger === danger, `${t} → ${JSON.stringify(r)}`);
  }
  for (const t of [...C.TETE, ...C.TETE_PASSEE]) { const r = healthRead(t); assert.ok(r && r.kind === "alerte" && r.malaise, `${t} → ${JSON.stringify(r)}`); }
  for (const t of C.DOUTE) { const r = healthRead(t); assert.ok(r && r.kind === "alerte" && !r.malaise, `${t} → ${JSON.stringify(r)}`); }
  for (const t of C.PROCHE) assert.equal(healthRead(t)?.kind, "proche", t);
  for (const t of C.SI) { const r = healthRead(t); assert.ok(r && r.kind === "si" && !r.effort, `${t} → ${JSON.stringify(r)}`); }
  for (const t of C.EFFORT) { const r = healthRead(t); assert.ok(r && r.kind === "si" && r.effort === true, `${t} → ${JSON.stringify(r)}`); }
  for (const t of C.RIEN) { const r = healthRead(t); assert.ok(!r || r.kind === "gene" || r.kind === "peur" || (r.kind === "proche" && r.grief), `${t} → ${JSON.stringify(r)}`); }
  for (const v of [null, undefined, 42, {}, "", "   "]) assert.equal(healthRead(v), null);
});

test("ELV-02 : les phrases des constats, chacune avec la bonne conduite", () => {
  const say = (/** @type {string} */ t) => healthRead(t);
  assert.deepEqual(say("mon cœur s'est emballé pendant la séance, j'ai eu peur"), { kind: "danger", danger: "coeur", past: true });
  assert.equal(say("ça me serre dans la poitrine")?.kind, "danger");
  assert.deepEqual(say("je suis tombée dans les vapes hier soir"), { kind: "danger", danger: "malaise", past: true, before: true });
  assert.equal(say("j'ai tourné de l'œil sous la douche")?.kind, "danger");
  assert.equal(say("j'ai mal sur le côté gauche de la poitrine")?.kind, "danger");
  assert.deepEqual(say("J'ai eu la tête qui tourne à la fin et envie de vomir, je me sens pas bien"), { kind: "alerte", malaise: true });
  assert.deepEqual(say("Des vertiges et envie de vomir après les deux séances"), { kind: "alerte", malaise: true, past: true });
});

test("la conduite fixe : toujours là devant un signe, jamais rassurante, avec le 15, sans mot interdit", () => {
  for (const t of SIGNS) {
    const c = careSaid(healthRead(t));
    assert.ok(c, t);
    const all = `${c.title} ${c.text}`;
    assert.ok(!CHEER.test(all), `${t} → ${all}`);
    assert.match(all, /\b15\b|3114/, t);
    assert.deepEqual(S.checkVocabulary(all).found, [], all);
    assert.ok(!/évanouie?\(e\)|·e|\(e\)/.test(all), "jamais de genre supposé");
  }
  // Raconté après coup : ce qu'il faut faire si ça revient, pas « arrête l'effort maintenant ».
  for (const t of C.TETE_PASSEE) assert.doesNotMatch(careSaid(healthRead(t))?.text || "", /maintenant/, t);
  // Rien n'est arrivé, ou quelqu'un d'autre : calme, jamais une alerte à envoyer.
  for (const t of [...C.SI, ...C.EFFORT, ...C.PROCHE]) { const c = careSaid(healthRead(t)); assert.ok(c && c.tone === "info" && !c.tell, t); }
});

test("une question sur l'effort : ce qu'il fait et ce qui doit alerter, sans « c'est normal » ni alarme", () => {
  for (const t of C.EFFORT) {
    const c = careSaid(healthRead(t)), all = `${c?.title} ${c?.text}`;
    assert.ok(!CHEER.test(all), `${t} → ${all}`);
    assert.match(all, /[Àà] l'effort/, t);
    assert.match(all, /\b15\b/, t);
    assert.deepEqual(S.checkVocabulary(all).found, [], all);
    const a = localAnswer(t, /** @type {any} */ ({ firstName: "Julie", coachFirstName: "Léa" }));
    assert.ok(!a.danger && a.known && a.care && !CHEER.test(a.reply), `${t} → ${JSON.stringify(a)}`);
  }
  // Une douleur, l'air qui manque, un cœur qui bat au repos : une question n'en fait pas de l'effort.
  for (const t of ["c'est normal d'avoir mal à la poitrine pendant le cardio ?", "c'est normal de pas arriver à respirer pendant les burpees ?", "c'est normal que mon cœur batte vite au repos ?",
    "c'est normal d'avoir la tête qui tourne pendant les squats ?"]) assert.ok(isAlarm(healthRead(t)), `${t} → ${JSON.stringify(healthRead(t))}`);
});

test("un même texte ne se lit qu'une fois (la file du coach relit les mêmes bilans) ; la lecture gardée ne change jamais", () => {
  const t = "j'ai eu la tête qui tourne deux fois", first = healthRead(t);
  assert.ok(first && first.kind === "alerte" && Object.isFrozen(first));
  assert.equal(healthRead(t), first);
  for (let i = 0; i < 400; i++) healthRead(`séance ${i} faite`);
  assert.deepEqual(healthRead(t), first, "oubliée puis relue : la même");
});

test("les urgences, l'hôpital, les secours : pour soi, un proche ou au travail, trois lectures ; « on s'appelle le 15 » est une date", () => {
  for (const t of ["je vais aux urgences", "je suis allée aux urgences hier", "ma mère m'a dit que je dois aller aux urgences", "j'ai été hospitalisée la semaine dernière"]) assert.ok(isAlarm(healthRead(t)), `${t} → ${JSON.stringify(healthRead(t))}`);
  for (const t of ["mon fils est aux urgences", "je suis aux urgences avec ma fille", "ma mère est à l'hôpital depuis lundi", "mon père est hospitalisé, je suis à l'hôpital"]) {
    const r = healthRead(t);
    assert.ok(r && r.kind === "proche" && r.grief, `${t} → ${JSON.stringify(r)}`);
    assert.equal(careSaid(r), null, t);
  }
  for (const t of ["les pompiers sont venus", "j'ai failli appeler le 15", "j'ai appelé le 15 hier soir", "j'appelle le 15 ?", "le 15 m'a dit de rester allongée", "le samu est venu", "je suis rentrée en ambulance"]) assert.ok(isAlarm(healthRead(t)), `${t} → ${JSON.stringify(healthRead(t))}`);
  for (const t of ["on s'appelle le 15 ?", "je peux t'appeler le 15 à 18h ?", "je dois appeler le 15 décembre pour le certificat", "le médecin m'a appelée le 15 pour les résultats", "les pompiers sont venus vendre leur calendrier",
    "les pompiers m'ont fait passer le test physique", "exercice d'évacuation avec les pompiers"]) assert.equal(healthRead(t), null, `${t} → ${JSON.stringify(healthRead(t))}`);
  for (const t of ["je bosse aux urgences", "je suis de garde à l'hôpital ce soir", "une urgence au boulot, je décale", "appel d'urgence du boulot, je dois partir"]) assert.ok(!mustCare(healthRead(t)), `${t} → ${JSON.stringify(healthRead(t))}`);
});

test("sans IA, l'assistant répond la conduite, jamais « c'est normal » ni « si elle dure plus de quelques jours »", () => {
  const ctx = { firstName: "Julie", coachFirstName: "Léa" };
  for (const t of SIGNS) {
    const a = localAnswer(t, /** @type {any} */ (ctx));
    if (a.danger) { assert.equal(a.reply, "", t); continue; }
    assert.ok(a.known && a.care, `${t} → ${JSON.stringify(a)}`);
    assert.ok(!CHEER.test(a.reply) && !/plus de quelques jours/.test(a.reply), `${t} → ${a.reply}`);
    assert.match(a.reply, /\b15\b/, t);
  }
  for (const t of GRAVE) assert.equal(localAnswer(t, /** @type {any} */ (ctx)).danger, true, t);
});

test("une peur : rassurer, sauf si elle parle du cœur, de la poitrine ou du souffle", () => {
  for (const t of ["J'ai eu peur de rater ma séance", "j'ai peur de mal faire les squats", "stressée par le boulot", "je ne veux pas te décevoir"]) {
    assert.deepEqual(healthRead(t), { kind: "peur" }, t);
    assert.equal(mustCare(healthRead(t)), false, t);
  }
  for (const t of ["j'ai peur pour mon cœur", "ça me stresse, ma poitrine", "je flippe avec mon souffle"]) {
    const r = healthRead(t);
    assert.ok(isAlarm(r), `${t} → ${JSON.stringify(r)}`);
  }
  // La technique et le figuré ne sont pas le corps.
  for (const t of ["j'ai peur de pas respirer comme il faut", "je sais pas quand respirer, ça me stresse", "j'ai peur, ça me tient à cœur"]) assert.ok(!mustCare(healthRead(t)), t);
});

test("un deuil : ni conduite, ni question, ni félicitations ; jamais « morte de rire »", () => {
  for (const t of ["Mon père est décédé", "ma mamie est morte hier", "j'ai perdu ma mère cet été", "je vais à un enterrement jeudi, je peux décaler ?", "mon beau-père nous a quittés dimanche",
    "mon père est mort d'une crise cardiaque l'an dernier", "j'ai fait une fausse couche la semaine derniere"]) {
    const r = healthRead(t);
    assert.ok(r && r.kind === "proche" && r.grief, `${t} → ${JSON.stringify(r)}`);
    assert.equal(careSaid(r), null, t);
    assert.equal(mustCare(r), true, t);
  }
  for (const t of ["ma copine est morte de rire", "enterrement de vie de jeune fille samedi, je décale", "j'ai fait le deuil de mes abdos", "mon téléphone est mort", "j'ai perdu 2 kg", "je suis morte de fatigue"]) {
    assert.ok(!mustCare(healthRead(t)), `${t} → ${JSON.stringify(healthRead(t))}`);
  }
});

test("worstOf : de plusieurs textes, le plus sérieux ; une gêne ne cache jamais un malaise", () => {
  assert.equal(worstOf(["mal au genou", "la tête qui tourne", "j'ai peur de mal faire"])?.text, "la tête qui tourne");
  assert.equal(worstOf(["la tête qui tourne", "j'ai mal à la poitrine"])?.text, "j'ai mal à la poitrine");
  assert.equal(worstOf(["si je fais un malaise ?", "ma mère a fait un malaise"])?.text, "ma mère a fait un malaise");
  assert.equal(worstOf(["je suis essoufflée", "j'ai vomi"])?.text, "j'ai vomi");
  assert.equal(worstOf(["squat 4x8", "", null, 3]), null);
  assert.equal(worstOf([]), null);
});
