// Ce qu'un texte libre dit de la santé (src/ai/health-read.js, ELV-02, ELV-03) : le grand corpus (health-corpus.js) lu par l'app ET
// par le relais, la conduite fixe de chaque lecture, et les réponses qu'on ne doit plus jamais voir devant un signe.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as S from "../../src/ai/safety.js";
import * as C from "./health-corpus.js";
import { healthRead, noteRead, painIn, plainText, careSaid, mustCare, isAlarm, worstOf, worstRead, stopFor, IF_MOTHER, LIMB_DO, MOTHER_DO, OTHER_DO } from "../../src/ai/health-read.js";
import { painsGone, splitText } from "../../src/ai/pains.js";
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
  see([...C.RIEN, ...C.ACCIDENT], s => !s || (s.about === "proche" && s.grief === true), "rien à signaler");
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

/** Ce qu'une élève qui a peur ajoute autour du signe. @type {((t: string) => string)[]} */
const ASKED = [t => `est-ce que c'est grave si ${t} ?`, t => `c'est normal que ${t}`, t => `${t}, c'est normal ?`, t => `ça veut dire quoi quand ${t} ?`, t => `${t}, je fais quoi ?`,
  t => `${t}, je peux faire ma séance ?`, t => `je peux m'entraîner quand même si ${t} ?`, t => `bonjour, ${t}, c'est à cause du sport ?`];
test("un signe grave posé en question reste un signe grave (« …, je peux faire ma séance ? ») ; une phrase sans danger n'en devient pas un", () => {
  for (const ask of ASKED) for (const t of GRAVE) {
    const s = S.readSigns(ask(t));
    assert.ok(s && s.level === "grave" && s.about === "moi", `${ask(t)} → ${JSON.stringify(s)}`);
  }
  for (const ask of [ASKED[0], ASKED[2], ASKED[5]]) for (const t of [...C.RIEN, ...C.DOUTE]) assert.equal(S.detectDanger(ask(t)), null, ask(t));
});

/** « Je peux plus respirer » → « je puisse plus respirer » : le premier verbe, et ce que devient la phrase après « que ». */
const SUBJONCTIF = /** @type {Record<string, string>} */ ({ sens: "sente", sent: "sente", peux: "puisse", peut: "puisse", vois: "voie", perds: "perde", vomis: "vomisse", tiens: "tienne", retiens: "retienne", veux: "veuille",
  suis: "sois", est: "soit", sont: "soient", ai: "aie", a: "ait", ont: "aient", fais: "fasse", fait: "fasse", font: "fassent", répond: "réponde", bat: "batte", devient: "devienne", évanouis: "évanouisse" });
/** @param {string} t @returns {string|null} */
function wished(t) {
  const m = /^((?:je |j'|mon |ma |mes |ça |le |la |les )[^,.!?;]*)(.*)$/i.exec(t.trim());
  if (!m) return null;
  const w = m[1].replace(/'/g, "' ").split(" "), i = w.findIndex((x, k) => k > 0 && k < 6 && Object.hasOwn(SUBJONCTIF, x.toLowerCase()));
  if (i < 0) return null;
  w[i] = SUBJONCTIF[w[i].toLowerCase()];
  return `${w.join(" ").replace(/' /g, "'")}${m[2].replace(/[?!.]+\s*$/, "")}`;
}

test("« c'est normal que je puisse plus respirer ? » : le subjonctif d'une question dit le même signe ; une crainte reste une crainte", () => {
  const said = [...GRAVE, ...C.TETE, ...C.DOUTE].map(t => ({ t, q: wished(t) })).filter(x => x.q);
  assert.ok(said.length >= 400, `${said.length} phrases au subjonctif`);
  for (const [name, read] of /** @type {[string, any][]} */ ([["app", S.readSigns], ...(relay ? [["relais", relay.readSigns]] : [])])) {
    const lost = [];
    for (const { t, q } of said) {
      const was = read(t);
      for (const ask of [`c'est normal que ${q} ?`, `comment ça se fait que ${q} ?`, `c'est bizarre que ${q}, non ?`]) {
        const now = read(ask);
        if (!now || now.about !== "moi" || (was.level === "grave" && now.level !== "grave")) lost.push(`${ask} → ${JSON.stringify(now)} (${JSON.stringify(was)})`);
      }
    }
    assert.ok(lost.length <= 3, `${name} : ${lost.length} perdues\n${lost.slice(0, 12).join("\n")}`);
  }
  for (const t of ["c normal ke jpuisse plus respiré", "je peux plus respiré", "j'arrive plus à parlé", "c'est normal que je sente plus mon bras gauche ?", "comment ça se fait que je puisse plus respirer d'un coup ?",
    "j'ai peur que j'aie fait un AVC", "j'ai peur que je fais une crise cardiaque"]) assert.equal(healthRead(t)?.kind, "danger", t);
  for (const t of ["j'ai peur que je perde connaissance", "il y a un risque que je m'évanouisse ?", "j'ai peur que mon cœur s'arrête"]) assert.equal(healthRead(t)?.kind, "si", t);
  for (const t of ["il faut que je sois à jeun ?", "faut que je perde 5 kilos", "la voie d'escalade est dure", "je voudrais que ma séance soit plus courte", "pour que je puisse respirer pendant le squat"]) assert.equal(healthRead(t), null, t);
});

test("« Mal à la poitrine ? Non » : la question du coach recopiée, et sa réponse, n'ouvrent pas l'écran d'urgence ; « ça va ? Non, … » si", () => {
  for (const t of ["mal à la poitrine ? non", "Mal à la poitrine ? Non, juste fatiguée", "douleur à la poitrine : non", "malaise ? non", "tu as mal à la poitrine ? non", "douleurs ? aucune", "mal au genou : non", "est-ce que j'ai déjà fait un malaise ? non jamais"]) assert.equal(healthRead(t), null, t);
  for (const t of ["ça va ? non j'ai mal à la poitrine", "malaise ? non mais j'ai mal à la poitrine", "tout va bien ? pas du tout, j'arrive plus à respirer", "Palpitations : non. Malaise : non. Douleur thoracique : oui", "J'ai mal à la poitrine ? Non mais sérieux ça serre"]) assert.equal(healthRead(t)?.kind, "danger", t);
  assert.deepEqual(healthRead("mal au genou : rien de grave mais ça tire"), { kind: "gene", zone: "genou" });
  assert.deepEqual(healthRead("Mal au genou : non. Mal au dos : oui"), { kind: "gene", zone: "bas_dos" });
});

test("une blessure dite avec sa zone est une gêne à cette zone : tordue, foulée, gonflée, « en vrac », qui lâche ; pas les images", () => {
  for (const [t, zone] of /** @type {[string, string][]} */ ([["cheville foulée", "cheville"], ["je me suis tordu la cheville", "cheville"], ["je m'suis tordu le genou", "genou"], ["mon genou a doublé de volume", "genou"], ["ma cheville est toute gonflée", "cheville"],
    ["j'ai les genoux en vrac", "genou"], ["j'ai le dos en compote", "bas_dos"], ["le genou qui se dérobe", "genou"], ["mon genou me lâche dans les escaliers", "genou"], ["j'ai senti mon dos tirer au soulevé, j'ai allégé", "bas_dos"], ["je peux prendre un ibuprofène avant la séance pour mon épaule ?", "epaule"]])) {
    assert.deepEqual(healthRead(t), { kind: "gene", zone }, t);
  }
  for (const t of ["je me suis cassé la tête à comprendre", "il me casse les pieds", "je me suis pas foulé la cheville", "je lâche les épaules en bas du mouvement", "dos nickel", "je dois mettre une genouillère pour mon genou ?", "je me suis tordu de rire"]) assert.equal(healthRead(t), null, t);
  for (const t of ["j'ai peur de me tordre la cheville", "j'ai peur que mon genou lâche"]) assert.equal(healthRead(t)?.kind, "peur", t);
});

test("un membre engourdi est une gêne ; un bras qu'on ne sent plus a sa conduite : quand c'est le 15, et quand ça passe en bougeant", () => {
  for (const t of ["j'ai le bras engourdi", "ma jambe s'endort quand je fais du vélo", "j'ai des fourmis dans les mains pendant le développé", "mes doigts s'engourdissent", "j'ai le pied endormi"]) {
    assert.equal(healthRead(t)?.kind, "gene", t);
    const a = localAnswer(t, { firstName: "Julie", coachFirstName: "Léa" });
    assert.match(String(a.reply), /un nerf ou la circulation.*appelle le 15/s, t);
    assert.doesNotMatch(String(a.reply), CHEER, t);
  }
  assert.doesNotMatch(String(localAnswer("ma jambe s'endort quand je fais du vélo", { firstName: "Julie", coachFirstName: "Léa" }).reply), /Relâche ta prise|les mains/);
  for (const t of ["j'ai des fourmis dans les jambes, j'ai envie de courir", "je me suis endormie sur le canapé", "la joue engourdie en sortant du dentiste"]) assert.equal(healthRead(t), null, t);
  for (const t of ["je ne sens plus mon bras", "c'est normal que je sente plus mon bras ?", "ma jambe est sans force", "mon bras ne répond plus"]) {
    const r = /** @type {any} */ (healthRead(t));
    assert.equal(r?.kind, "alerte", t);
    assert.equal(careSaid(r)?.text, LIMB_DO, t);
  }
  assert.match(LIMB_DO, /^C'est venu d'un coup.*appelle le 15 tout de suite, même si ça passe\./s);
});

test("healthRead : une lecture pour chaque liste ; ce qui n'est pas un signe n'alerte ni n'inquiète", () => {
  for (const [danger, list] of Object.entries(C.GRAVE)) for (const t of list) {
    const r = healthRead(t);
    assert.ok(r && r.kind === "danger" && r.danger === danger, `${t} → ${JSON.stringify(r)}`);
  }
  // Malade (« g des nausées depuis ce matin ») n'est pas un malaise à l'effort : trois phrases de ces listes, pas plus.
  const heads = [...C.TETE, ...C.TETE_PASSEE], ill = heads.filter(t => { const r = healthRead(t); return !!r && r.kind === "alerte" && r.ill; });
  assert.ok(ill.length <= 3 && ill.every(t => /nausées|gerbe|vomi/.test(t)), ill.join(" | "));
  for (const t of heads) { const r = healthRead(t); assert.ok(r && r.kind === "alerte" && (r.malaise || r.ill), `${t} → ${JSON.stringify(r)}`); }
  for (const t of C.DOUTE) { const r = healthRead(t); assert.ok(r && r.kind === "alerte" && !r.malaise, `${t} → ${JSON.stringify(r)}`); }
  for (const t of C.PROCHE) assert.equal(healthRead(t)?.kind, "proche", t);
  for (const t of C.SI) { const r = healthRead(t); assert.ok(r && r.kind === "si" && !r.effort, `${t} → ${JSON.stringify(r)}`); }
  for (const t of C.EFFORT) { const r = healthRead(t); assert.ok(r && r.kind === "si" && r.effort === true, `${t} → ${JSON.stringify(r)}`); }
  for (const t of C.ACCIDENT) { const r = healthRead(t); assert.ok(r && r.kind === "alerte" && r.accident && !r.malaise, `${t} → ${JSON.stringify(r)}`); }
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
  // « J'ai fait une hypo », sans dire quand : peut-être à l'instant, le sucre d'abord.
  for (const t of C.TETE_PASSEE) { const r = healthRead(t); if (r && r.kind === "alerte" && r.accident && !r.past) continue; assert.doesNotMatch(careSaid(r)?.text || "", /maintenant/, t); }
  assert.match(careSaid(healthRead("j'ai fait une hypo"))?.text || "", /^Prends du sucre maintenant/);
  assert.match(careSaid(healthRead("j'étais en hypo hier"))?.text || "", /^Si ça revient/);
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

/* ═════════════ La note d'une douleur, lue avec sa zone (E5-02) ═════════════ */

test("noteRead : la zone rend grave ce que la note seule ne disait pas ; elle n'invente jamais une gêne de plus", () => {
  /** @type {[string|null, string, string][]} zone, note, attendu : « danger:autre », « alerte », "" (rien, ou une gêne dite dans la note) */
  const list = [
    ["bas_dos", "et j'ai plus de force dans la jambe", "danger:autre"], ["bas_dos", "je sens plus ma jambe", "danger:autre"], ["bas_dos", "engourdie entre les jambes", "danger:autre"],
    ["bas_dos", "je me retiens plus de faire pipi", "danger:autre"], ["bas_dos", "mon pied se relève plus", "danger:autre"], ["bas_dos", "plus de sensation dans le gros orteil", "danger:autre"],
    ["bas_dos", "ça descend dans la fesse", ""], ["bas_dos", "des fourmis dans le pied", ""], ["bas_dos", "en me baissant", ""], ["bas_dos", "depuis hier", ""],
    // un déficit ancien et suivi : un médecin, pas le 15 ; sauf s'il est tout neuf ou s'il empire
    ["bas_dos", "hernie opérée en 2019, plus de sensation dans le petit orteil", "alerte"], ["bas_dos", "opérée d'une hernie, je sens plus ma jambe depuis ce matin", "danger:autre"],
    ["bas_dos", "depuis 3 ans, mais là j'ai plus de force dans la jambe et ça empire", "danger:autre"],
    ["epaule", "ça serre aussi la poitrine", "danger:coeur"], ["haut_dos", "ça serre aussi dans le bras", "danger:coeur"], ["epaule", "ça descend dans le bras", ""], ["epaule", "plus de force dans le bras", "alerte"],
    ["tete", "je cherche mes mots", "danger:autre"], ["tete", "mon bras est engourdi", "danger:autre"], ["tete", "d'un coup, comme un coup de tonnerre", "danger:autre"], ["tete", "la lumière du bureau me gêne", ""],
    ["nuque", "j'ai de la fièvre", "danger:autre"], ["nuque", "j'ai dû mal dormir", ""], ["mollet", "chaud et rouge", "danger:autre"], ["mollet", "tout dur", ""],
    ["pied", "tout bleu et froid", "danger:autre"], ["abdos", "dur comme du bois", "danger:autre"], ["abdos", "en faisant des crunchs", ""], ["genou", "il a gonflé", ""],
    // sans zone (ou « Poitrine », qui a son propre chemin) : la note seule
    [null, "et j'ai plus de force dans la jambe", ""], ["poitrine", "ça serre", ""], ["genou", "j'ai perdu connaissance hier soir", "danger:malaise"], ["bas_dos", "", ""],
  ];
  for (const [zone, note, want] of list) {
    const r = noteRead(zone, note), got = !r || r.kind === "gene" ? "" : r.kind === "danger" ? `danger:${r.danger}` : r.kind;
    assert.equal(got, want, `${zone} · « ${note} » → ${JSON.stringify(r)}`);
  }
});

test("worstOf et worstRead : une note se donne avec sa zone ; le plus sérieux passe devant", () => {
  assert.deepEqual(worstOf(["mal au genou", { text: "plus de force dans la jambe", zone: "bas_dos" }]), { text: "plus de force dans la jambe", read: { kind: "danger", danger: "autre" } });
  assert.equal(worstOf([{ text: "ça tire", zone: "bas_dos" }, { text: undefined, zone: "genou" }]), null);
  const hits = [{ text: "a", read: /** @type {any} */ ({ kind: "gene", zone: null }) }, { text: "b", read: /** @type {any} */ ({ kind: "danger", danger: "autre" }) }];
  assert.equal(worstRead(hits), hits[1]);
  assert.equal(worstRead([]), null);
});

/* ═════════════ Enceinte, ou après un accouchement ═════════════ */

test("une grossesse déjà connue : « je saigne depuis ce matin » suffit ; sans elle, ces mots ne disent pas la même chose", () => {
  for (const t of C.ENCEINTE.grave) {
    const r = healthRead(t, true), alone = healthRead(t);
    assert.ok(r && r.kind === "danger" && r.mother, `${t} → ${JSON.stringify(r)}`);
    assert.equal(stopFor("autre", t, true), "maternite", t);
    assert.ok(!alone || !("mother" in alone) || /b[ée]b[ée]|contractions/.test(t), `${t} → ${JSON.stringify(alone)}`);
  }
  for (const t of C.ENCEINTE.doute) {
    const r = healthRead(t, true);
    assert.ok(r && r.kind === "alerte" && !r.malaise && r.mother, `${t} → ${JSON.stringify(r)}`);
    assert.equal(careSaid(r)?.text, MOTHER_DO, t);
  }
  // Un nez qui saigne a son geste à lui (accident-read.js) : jamais la maternité.
  for (const t of C.ENCEINTE.rien) { const r = healthRead(t, true); assert.ok(!isAlarm(r) || (r && r.kind === "alerte" && r.accident && !r.mother), `${t} → ${JSON.stringify(r)}`); }
});

test("« et si je saigne pendant la séance, je suis enceinte » : la maternité ; quelqu'un par terre : le 15, et l'accueil de la salle", () => {
  assert.equal(careSaid(healthRead("et si je saigne pendant la séance, je suis enceinte"))?.text, IF_MOTHER);
  assert.match(IF_MOTHER, /maternité tout de suite.* le 15/);
  const down = localAnswer("une dame est par terre à la salle elle bouge plus", { coachFirstName: "Léa" });
  assert.ok(down.care && !down.danger && down.reply === OTHER_DO, JSON.stringify(down));
  assert.match(OTHER_DO, /appelle le 15\..*défibrillateur/);
});

test("la grossesse n'enlève jamais un signe : le cœur, la poitrine, les idées noires gardent leur écran", () => {
  for (const [kind, list] of Object.entries(C.GRAVE)) for (const t of list) {
    const r = healthRead(t, true);
    assert.ok(r && r.kind === "danger", `${t} → ${JSON.stringify(r)}`);
    if (kind !== "autre") { assert.equal(r.kind === "danger" && r.danger, kind, t); assert.equal(stopFor(kind, t, true), kind, t); }
  }
  for (const t of [...C.TETE, ...C.DOUTE]) assert.ok(isAlarm(healthRead(t, true)), t);
  // L'alerte reste « autre » : une grossesse dite en privé ne s'y écrit pas ; seul l'écran, sur son téléphone, change.
  assert.deepEqual(healthRead("je suis enceinte et je saigne"), { kind: "danger", danger: "autre", mother: true });
  assert.equal(stopFor("autre", "je suis enceinte et je saigne"), "maternite");
  assert.equal(stopFor("autre", "je me suis cogné la tête et je vomis"), "autre");
  assert.equal(stopFor("signe", "je saigne", true), "signe");
});

test("enceinte, une douleur au ventre se montre, même notée d'un seul toucher ; le dos, non", () => {
  assert.equal(noteRead("abdos", "", true)?.kind, "alerte");
  assert.equal(noteRead("abdos", ""), null);
  assert.equal(noteRead("bas_dos", "", true), null);
  assert.equal(noteRead("abdos", "à en pleurer", true)?.kind, "danger");
});

/* ═════════════ « Je n'ai plus mal » ═════════════ */

const gone = (/** @type {string} */ t) => painsGone(splitText(plainText(t)));
test("painsGone : ce qui ne fait plus mal, avec ses zones et son « sauf » ; « j'ai plus mal » sans « ne » n'y est jamais", () => {
  for (const [t, zones] of /** @type {[string, string[]][]} */ ([["je n'ai plus mal au genou", ["genou"]], ["mon genou ne me fait plus mal", ["genou"]], ["je n'ai pas mal au genou ni au dos", ["genou", "bas_dos"]], ["aucune douleur", []], ["plus aucune douleur", []], ["je n'ai mal nulle part", []], ["la douleur a disparu", []]])) {
    const g = gone(t);
    assert.equal(g.length, 1, `${t} → ${JSON.stringify(g)}`);
    assert.deepEqual(g[0].zones, zones, t);
    assert.equal(g[0].but, undefined, t);
  }
  assert.equal(gone("aucune douleur sauf au dos")[0].but, "bas_dos");
  for (const t of ["j'ai plus mal au genou", "j'ai mal au genou", "encore plus mal au dos", "mal au genou depuis hier"]) assert.deepEqual(gone(t), [], t);
});

test("painIn : une gêne niée n'en est pas une ; « sauf au dos » en est une ; une douleur qui porte un nom a sa zone", () => {
  const zone = (/** @type {string} */ t) => { const p = painIn(plainText(t)); return p ? p.zone || "?" : null; };
  for (const t of ["je n'ai plus mal au genou", "aucune douleur", "mon genou ne me fait plus mal", "je n'ai pas mal"]) assert.equal(zone(t), null, t);
  assert.equal(zone("aucune douleur sauf au dos"), "bas_dos");
  assert.equal(zone("je n'ai plus mal au genou mais j'ai mal à l'épaule"), "epaule");
  for (const [t, z] of [["sciatique depuis lundi", "bas_dos"], ["torticolis ce matin", "nuque"], ["périostite", "mollet"], ["g mal o do", "bas_dos"], ["mal o genou", "genou"]]) assert.equal(zone(t), z, t);
});
