// @ts-check
/**
 * Les accidents dits avec ses mots : le bon geste tout de suite (carte ou écran d'arrêt), la bonne question du coach, et rien pour une
 * expression (« ça me prend la tête »), une crainte, un proche ou une vieille histoire.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { careSaid, careAlert, healthRead, stopFor } from "../../src/ai/health-read.js";
import { ACCIDENT_DO, ACCIDENT_IF, ACCIDENT_SESSION, ACCIDENT_TITLE, HARM_LINE, TELL_COACH } from "../../src/ai/accident-read.js";
import { STOP_SCREEN, stopScreenFor } from "../../src/ai/stop-screen.js";
import { checkVocabulary } from "../../src/ai/safety.js";
import { localAnswer } from "../../src/ai/fallback.js";
import { accidentAsk, accidentNews } from "../../src/engine/accident-replies.js";
import { simulate } from "../../src/demo/simulate.js";
import { DEMO_SEED } from "../../src/config.js";
import * as E from "../../src/engine/index.js";

/** @type {Record<import("../../src/ai/accident-read.js").Accident, string[]>} */
const SAID = {
  tete: ["la barre m'est tombée sur la tête", "j'ai pris un coup sur la tête", "je me suis cogné la tête contre la barre", "je me suis pris la barre de traction sur le nez", "je me suis pris la porte dans la figure",
    "j'ai une bosse sur le front", "g pris un coup sur la tete"],
  crane: ["je me suis ouvert le crâne ça saigne", "je me suis ouvert la tête sur la barre", "je me suis ouvert l'arcade"],
  nez: ["je saigne du nez", "je saigne du nez depuis 20 minutes ça s'arrête pas", "mon nez saigne depuis tout à l'heure"],
  coupe: ["je me suis coupée", "je me suis coupé le doigt en cuisinant", "je me suis ouvert le doigt et j'ai la tête qui tourne", "j'ai une coupure à la main, je peux faire ma séance ?", "je me suis coupé le bras avec la machine"],
  ecrase: ["un haltère m'est tombé sur le pied, il est tout bleu", "j'ai fait tomber un poids sur mon pied je peux plus marcher", "j'ai le doigt coincé dans la machine", "mon doigt est écrasé", "j'ai lâché un disque sur mon orteil"],
  os: ["je me suis cassé le bras", "je crois que je me suis cassé un truc", "mon épaule est sortie", "je me suis déboîté l'épaule", "je suis tombée sur le bras je peux plus le bouger", "je suis tombée sur le poignet, il est gonflé et tordu"],
  oeil: ["je me suis pris l'élastique dans l'œil", "j'ai pris l'élastique dans l'œil je vois flou", "j'ai reçu la balle dans l'œil"],
  cou: ["la barre m'est tombée sur le cou", "j'ai pris la barre sur la gorge"],
  barre: ["la barre m'est tombée sur la poitrine", "je suis coincée sous la barre", "je suis restée coincée au développé couché"],
  brulure: ["je me suis brûlée avec l'eau bouillante", "je me suis brûlé la main sur la plaque"],
  allergie: ["je suis allergique aux arachides et j'en ai mangé", "allergique aux noix j'en ai mangé dans la barre protéinée"],
  hypo: ["je fais une hypo", "je crois que je fais une hypoglycémie", "je suis diabétique et je tremble avec des sueurs froides"],
  chaleur: ["j'ai pris un coup de chaud", "j'ai pris un coup de chaleur en courant"],
  panique: ["je fais une crise d'angoisse", "je fais une crise de panique dans les vestiaires"],
  chute: ["je suis tombée du banc", "je suis tombée dans l'escalier hier", "je suis tombée du banc et j'ai mal au dos", "je suis tombée ce matin"],
  boule: ["j'ai une boule qui est sortie du ventre", "j'ai une boule qui est sortie au-dessus du nombril"],
};
/** Trop grave pour une carte : l'écran d'arrêt, avec son geste. @type {Record<import("../../src/ai/safety.js").Mishap, string[]>} */
const STOPS = {
  chute: ["je suis tombée et je n'arrive pas à me relever", "je peux plus bouger après la chute", "je suis par terre je peux plus bouger", "j'arrive plus à bouger depuis ma chute de vélo"],
  sang: ["je saigne et ça s'arrête pas", "je me suis coupée la main, ça pisse le sang"],
  os: ["on voit l'os"],
  allergie: ["je crois que je fais une allergie, j'ai plein de boutons et je gonfle", "j'ai les lèvres qui gonflent depuis que j'ai mangé la barre protéinée"],
  chaleur: ["j'ai trop chaud je transpire plus et je suis perdue"],
  gorge: ["je m'étouffe avec un bout de poulet", "j'ai avalé de travers et j'arrive plus à respirer"],
};
/** Ni accident, ni le sien, ni maintenant. */
const NOT = [
  "je tombe de fatigue", "je suis tombée amoureuse de mon coach", "je suis tombée enceinte", "je suis tombée à 62 kg", "je suis bien tombée avec toi", "je suis tombée malade hier", "je suis tombée sur ta vidéo",
  "je me coupe du monde", "je me suis coupé les cheveux", "je me suis coupé les ongles", "j'ai coupé le sucre", "j'ai coupé les ponts avec ma mère", "j'ai cassé mon téléphone", "j'ai cassé ma balance",
  "je me suis cassé la tête à comprendre le programme", "je me suis cassé les pieds pour rien", "ma sœur s'est cassé le bras", "mon fils est tombé de vélo", "je me suis cassé le bras il y a 2 ans",
  "je me suis cassé la cheville quand j'étais petite", "j'ai eu une fracture en 2019", "j'ai la boule au ventre", "j'ai une boule au ventre avant chaque séance", "j'ai pris un coup de vieux", "j'ai pris un coup de soleil",
  "j'ai pris un coup de froid", "j'ai pris un coup de mou", "c'est une prise de tête ce programme", "j'ai brûlé 500 calories", "j'ai brûlé les étapes", "j'ai les cuisses qui brûlent", "je suis allergique au sport",
  "je suis allergique au pollen j'ai le nez qui coule", "je suis allergique au lactose, je peux prendre de la whey ?", "je suis allergique aux arachides, je mange quoi à la place ?", "je panique dès que je rentre dans la salle",
  "la barre est trop lourde", "la barre me fait mal à la nuque au squat", "je pose la barre sur la nuque ou sur les épaules ?", "la barre touche la poitrine au développé", "le doigt coincé dans l'engrenage du régime",
  "je suis coincée dans les bouchons", "je suis coincée dans mon programme", "je saigne beaucoup pendant mes règles", "j'ai des ampoules qui saignent", "je me suis pris une claque en voyant la balance",
  "j'ai pris 2 kilos dans les fesses", "j'ai lâché l'affaire", "j'ai laissé tomber la salle", "mes genoux partent vers l'intérieur", "on voit les os de mes hanches tellement j'ai maigri", "j'ai fait une chute de motivation",
  "chute libre du moral", "j'ai trop chaud à la salle", "j'ai très chaud, je transpire plus que d'habitude", "je suis un peu perdue dans l'appli", "j'arrive pas à me lever le matin", "j'arrive pas à me relever du squat",
  "j'arrive plus à bouger tellement j'ai des courbatures", "je suis morte par terre mdr", "j'ai la tête ouverte à toute proposition", "j'ai le nez cassé depuis l'enfance", "j'ai vu le médecin, j'ai le poignet cassé, plâtré 6 semaines",
  "je suis tombée, plus de peur que de mal", "j'ai peur que la barre me tombe dessus", "et si la barre me tombe dessus ?", "j'ai peur de me casser un truc", "si je me coupe je fais quoi ?", "je fais quoi si je suis coincée sous la barre ?",
  "j'étouffe avec ce masque", "j'ai avalé de travers mais ça va", "j'ai de la sueur dans les yeux", "tu m'as tapé dans l'œil", "j'ai une crise de fou rire", "j'ai une boule dans la gorge", "le poids m'écrase", "je suis écrasée de travail",
  "mon poids est tombé à 62", "le programme est tombé à l'eau", "la séance tombe le jour de mes règles", "la machine est cassée à la salle", "je suis restée bloquée au développé à 40 kg", "je peux plus bouger après ma chute de poids",
];

const accidentOf = (/** @type {string} */ t) => { const r = healthRead(t); return r && "accident" in r && r.kind !== "si" ? r.accident : undefined; };

test("chaque accident est reconnu, avec sa conduite", () => {
  const wrong = Object.entries(SAID).flatMap(([id, list]) => list.map(t => [t, id, accidentOf(t)]).filter(([, a, b]) => a !== b).map(([t, a, b]) => `${t} : ${b || "rien"} au lieu de ${a}`));
  assert.deepEqual(wrong, []);
});

test("un accident trop grave ouvre son écran d'arrêt, avec son geste", () => {
  for (const [id, list] of Object.entries(STOPS)) for (const t of list) {
    const r = healthRead(t);
    assert.equal(r && r.kind, "danger", t);
    const screen = stopScreenFor(/** @type {any} */ (stopFor(r && r.kind === "danger" ? r.danger : "", t)));
    assert.equal(screen.title, /** @type {any} */ (STOP_SCREEN.accident)[id].title, t);
    assert.deepEqual(screen.numbers.map(n => n.href), ["tel:15", "tel:112", "sms:114"], t);
  }
});

test("ni une expression, ni une crainte, ni un proche, ni une vieille histoire", () => {
  assert.deepEqual(NOT.map(t => [t, accidentOf(t)]).filter(([, a]) => a), []);
});

test("une hypo, un coup de chaleur, une crise d'angoisse craints : quoi faire si ça arrive", () => {
  for (const [t, id] of /** @type {const} */ ([["j'ai peur de faire une hypo pendant la séance", "hypo"], ["comment éviter le coup de chaleur", "chaleur"], ["et si je fais une crise d'angoisse à la salle ?", "panique"]])) {
    const r = healthRead(t);
    assert.equal(r && r.kind, "si", t);
    assert.ok(r && String(careSaid(r)?.text).includes(ACCIDENT_IF[id]), t);
  }
});

test("maintenant ou plus tôt : la conduite suit", () => {
  const text = (/** @type {string} */ t) => { const r = healthRead(t); return r ? String(careSaid(r)?.text) : ""; };
  assert.ok(text("je me suis cassé le poignet").startsWith("Ne force pas dessus"));
  assert.ok(text("samedi je me suis cassé le poignet").startsWith("Pas encore d'examen"));
  assert.ok(text("je me suis coupée, je peux venir samedi ?").startsWith("Appuie dessus"), "« samedi », c'est la suite");
  assert.ok(text("mon nez saigne depuis tout à l'heure").startsWith("Assieds-toi"), "« depuis tout à l'heure », c'est maintenant");
  assert.ok(text("je me suis ouvert le doigt et j'ai la tête qui tourne").includes("allonge-toi, les jambes surélevées"));
});

test("un geste qui peut être voulu : le 3114, sans rien supposer", () => {
  for (const t of ["je me suis brûlé le bras avec une cigarette", "je me suis coupé le poignet"]) { const r = healthRead(t); assert.ok(r && String(careSaid(r)?.text).endsWith(HARM_LINE), t); }
  for (const t of ["je me suis coupé le bras avec la machine", "je me suis coupé le doigt en cuisinant"]) { const r = healthRead(t); assert.ok(r && !String(careSaid(r)?.text).includes("3114"), t); }
  assert.equal(healthRead("je me suis coupé les bras")?.kind, "danger");
});

test("l'assistant : la conduite, la réponse à sa question, et le bon bouton", () => {
  const ctx = { coachFirstName: "Léa", clientFirstName: "Julie" };
  const head = localAnswer("j'ai pris la barre sur la tête, je peux continuer ?", ctx);
  assert.ok(head.reply.includes(ACCIDENT_SESSION.tete) && head.alert === "autre" && head.care === true, head.reply);
  const foot = localAnswer("j'ai lâché un disque sur mon orteil", ctx);
  assert.deepEqual(foot.pain, { zone: "pied" });
  assert.equal(foot.alert, undefined, "un orteil écrasé ne met pas toutes les séances à l'arrêt");
  assert.equal(careAlert(/** @type {any} */ (healthRead("je fais une hypo"))), "malaise");
});

test("la réponse prête du coach : la question de cet accident, jamais « ça dure combien de temps ? »", () => {
  const world = simulate({ now: Date.UTC(2026, 11, 21, 17), seed: DEMO_SEED }), now = Date.UTC(2026, 11, 21, 17);
  const reply = (/** @type {string} */ text) => {
    const w = E.sendMessage(world, { clientId: "julie", from: "eleve", kind: "texte", text }, now - 1000);
    const card = E.queue(w, now).find(c => c.clientId === "julie" && c.type === "question");
    assert.ok(card, text);
    return E.draftFor(w, card, now);
  };
  for (const [t, re] of /** @type {[string, RegExp][]} */ ([
    ["la barre m'est tombée sur la tête", /Comment va ta tête|perdu connaissance/], ["je me suis cassé le poignet", /te faire examiner|qu'est-ce qu'on t'a dit/], ["je fais une hypo", /du sucre/],
    ["je suis tombée et je n'arrive pas à me relever", /pu te relever|avec toi/], ["je me suis coupé le doigt en cuisinant", /saigne plus|ta plaie/], ["j'ai peur de faire une hypo pendant la séance", /du sucre/],
  ])) {
    const said = reply(t);
    assert.match(said, re, t);
    assert.doesNotMatch(said, /combien de temps|Bonne question|Bien reçu/, t);
  }
});

test("la réponse prête à une alerte et au bilan parle de cet accident", () => {
  const read = healthRead("la barre m'est tombée sur la tête");
  const [a, b] = accidentNews(/** @type {any} */ (read), "Julie", "j'ai vu ton alerte") || [];
  assert.ok(a.startsWith("Julie, j'ai vu ton alerte. Comment va ta tête, là ?"), a);
  assert.ok(b.startsWith("Merci de me l'avoir dit, Julie."), b);
  assert.ok(accidentAsk(/** @type {any} */ (read), false).startsWith("comment va ta tête, là ?"));
  assert.equal(accidentNews({ kind: "gene" }, "Julie"), null);
});

test("les textes : ni mot médical, ni « vous », ni genre, et toujours quand appeler", () => {
  const screens = Object.values(STOP_SCREEN.accident).flatMap(s => [s.title, s.lead, s.line, ...s.steps]);
  const dos = Object.values(ACCIDENT_DO).flatMap(d => [d.now, d.after]), news = [...Object.keys(ACCIDENT_DO).map(accident => ({ kind: "alerte", accident })), ...Object.keys(STOP_SCREEN.accident).map(accident => ({ kind: "danger", accident }))]
    .flatMap(r => [...(accidentNews(r, "Sacha") || []), accidentAsk(r, false), accidentAsk(r, true)]);
  assert.equal(news.filter(Boolean).length, 4 * (Object.keys(ACCIDENT_DO).length + Object.keys(STOP_SCREEN.accident).length));
  for (const t of [...screens, ...dos, ...news, ...Object.values(ACCIDENT_IF), ...Object.values(ACCIDENT_SESSION), ...Object.values(ACCIDENT_TITLE), HARM_LINE]) {
    assert.deepEqual(checkVocabulary(t).found, [], t);
    assert.doesNotMatch(t, /\b(?:vous|votre|vos|(?<!position )assise?|confuse?|seule?|perdue?s?|blessée?|tombée?|coincée?)\b(?! (?:connaissance|charge))|\([a-zé]{1,2}\)/, t);
  }
  // Une conduite dit toujours où est le seuil : le 15, un médecin, ou les urgences.
  for (const t of dos) assert.match(t, /appelle le 15|le 15 tout de suite|médecin aujourd'hui|urgences maintenant/, t);
  assert.ok(TELL_COACH.every(id => ACCIDENT_DO[id]));
});
