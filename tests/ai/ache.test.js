// @ts-check
/**
 * « J'ai trop mal », « j'ai encore mal », « ça commence à faire mal » : la même chose que « j'ai mal », pour l'assistant, le fil et les
 * réponses prêtes du coach. Avant, seul « j'ai mal », collé, était lu. Et « j'ai mal compté mes séries » n'est pas une douleur.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { healthRead, painIn, plainText, strongPain } from "../../src/ai/health-read.js";
import { localAnswer, localDictee } from "../../src/ai/fallback.js";
import { emptyWorld } from "../../src/lib/store.js";
import * as E from "../../src/engine/index.js";

const HOW = ["", "super", "trop", "très", "vraiment", "encore", "toujours", "tellement", "hyper", "déjà", "un peu", "un petit peu", "assez", "de plus en plus", "encore un peu", "vraiment trop", "carrément", "tout le temps", "extrêmement", "encore plus", "eu"];
const END = ["", ", j'arrête", " pendant la séance", " depuis hier", " !!", " partout", " c'est normal ?"];
const SAID = [a => `j'ai ${a} mal`, a => `jai ${a} mal`, a => `ça fait ${a} mal`, a => `ça me fait ${a} mal`, a => `ça m'a fait ${a} mal`, a => `j'avais ${a} mal`];
const read = t => { const r = healthRead(t); return !!r && ["gene", "alerte", "danger"].includes(r.kind); };

test("« j'ai … mal », quel que soit le mot du milieu : une douleur", () => {
  const missed = [];
  for (const say of SAID) for (const how of HOW) for (const end of END) {
    const t = `${say(how).replace(/ +/g, " ")}${end}`;
    if (/fait eu|m'a fait eu/.test(t)) continue;
    if (!read(t)) missed.push(t);
  }
  assert.deepEqual(missed, []);
});

test("les autres façons de dire qu'on a mal", () => {
  const missed = ["je commence à avoir mal", "ça commence à faire mal", "ça continue à me faire mal", "ça me refait mal", "je me suis refait mal", "ça me lance", "ça fait un mal de chien", "ça fait un mal fou", "j'ai plus mal qu'hier",
    "je souffre du dos", "mon genou me fait souffrir", "aïe mon dos", "je sens une pointe au genou", "mon épaule est sensible", "mon genou est raide", "mon genou va pas bien", "j'ai le genou qui chauffe", "j'ai un souci au genou", "g trop mal"].filter(t => !read(t));
  assert.deepEqual(missed, []);
  assert.equal(painIn(plainText("je souffre du dos"))?.zone, "bas_dos");
  assert.equal(painIn(plainText("aïe mon genou"))?.zone, "genou");
});

test("mal fait n'est pas mal quelque part", () => {
  const wrong = ["j'ai mal compté mes séries", "j'ai encore mal compté", "j'ai mal placé mes pieds", "j'ai mal réglé le banc", "j'ai mal commencé la semaine", "j'ai mal vécu la séance", "j'ai trop mal dormi", "j'ai super mal géré ma semaine", "j'ai vraiment mal mangé ce weekend",
    "j'ai du mal à me motiver", "j'ai toujours du mal à finir", "j'ai trop de mal à me lever", "j'ai eu un mal fou à finir", "j'ai pas mal", "j'ai pas mal bossé", "j'ai pas trop mal dormi", "je n'ai plus mal", "j'ai jamais eu mal", "ça fait plus mal du tout", "ça ne fait pas mal", "c'était pas mal",
    "je suis trop mal à l'aise", "ça s'est super mal passé", "je le fais trop mal", "je fais super mal les squats", "je garde le dos raide", "mes épaules sont en feu", "sur la pointe des pieds", "je vais avoir du mal à venir mardi"].filter(t => { const r = healthRead(t); return !!r && r.kind === "gene"; });
  assert.deepEqual(wrong, []);
});

const CTX = { firstName: "Julie", coachFirstName: "Léa", today: "2026-12-21", plan: { kind: "seance", name: "Séance B", items: [] }, day: "seance" };

test("l'assistant : une douleur forte, on arrête d'abord ; la réponse est là tout de suite", () => {
  assert.equal(strongPain(plainText("j'ai super mal au genou")), true);
  assert.equal(strongPain(plainText("j'ai un peu mal au genou")), false);
  const a = localAnswer("j'ai super mal au genou", CTX);
  assert.match(a.reply, /^Arrête l'exercice et pose-toi\./);
  assert.match(a.reply, /ménager ton genou et Léa est au courant/);
  assert.match(a.reply, /insupportable : appelle le 15/);
  assert.equal(a.care, true, "sans attendre l'IA");
  assert.deepEqual(a.pain, { zone: "genou" });
  assert.doesNotMatch(localAnswer("j'ai super mal au genou", { ...CTX, coachUnreached: true }).reply, /au courant/, "téléphone invité : son coach ne voit rien arriver");
  assert.doesNotMatch(localAnswer("j'ai trop mal", { ...CTX, coachFirstName: "" }).reply, /Léa|coach/);
  assert.match(localAnswer("j'ai un peu mal au genou", CTX).reply, /^Je ne peux pas savoir d'où vient une gêne/);
});

test("l'assistant : « je vais avoir mal ? », « faut souffrir pour progresser ? », pas de courbatures", () => {
  for (const q of ["je vais avoir mal ?", "j'aurai mal demain ?", "on a mal après la première séance ?", "ça fait mal le sport ?", "je vais avoir des courbatures ?", "j'ai peur d'avoir mal"]) {
    const a = localAnswer(q, CTX);
    assert.match(a.reply, /^Peut-être un peu, un jour ou deux après/, q);
    assert.ok(!a.pain, `${q} : rien à noter`);
  }
  for (const q of ["faut avoir mal pour progresser ?", "no pain no gain c'est vrai ?", "j'ai pas de courbatures c'est normal ?", "si j'ai pas mal ça veut dire que ça marche pas ?"]) assert.match(localAnswer(q, CTX).reply, /^Non, pas besoin d'avoir mal pour progresser/, q);
  assert.match(localAnswer("j'ai pas de courbatures", CTX).reply, /^Très bien : pas besoin de courbatures/);
  // Une zone nommée reste une douleur, ou sa peur ; jamais « peut-être un peu ».
  for (const q of ["j'ai peur d'avoir mal au dos", "ça va me faire mal au genou ?", "j'ai encore mal au dos"]) assert.doesNotMatch(localAnswer(q, CTX).reply, /^Peut-être un peu/, q);
  assert.match(localAnswer("j'ai des courbatures partout", CTX).reply, /^Les courbatures viennent d'un effort inhabituel.*urines très foncées : appelle un médecin aujourd'hui/s);
});

test("mal fait ou mal vécu n'est pas une douleur ; avec une zone, si", () => {
  for (const q of ["je dors mal en ce moment", "je dors très mal quand il fait chaud", "je mange mal au boulot", "je digère mal en ce moment", "je me place mal au squat", "je me tiens mal au bureau", "ça se passe mal au travail",
    "ça tombe mal en ce moment", "je m'organise mal en semaine", "je m'hydrate mal en journée", "je le vis mal en ce moment", "mon fils dort mal en ce moment"]) assert.equal(healthRead(q), null, q);
  for (const [q, zone] of /** @type {[string, string|null][]} */ ([["j'ai mal en ce moment", null], ["j'ai mal quand je dors", null], ["je dors mal à cause de mon épaule", "epaule"], ["je dors mal, j'ai mal au dos", "bas_dos"], ["mon dos me fait mal en ce moment", "bas_dos"]])) {
    const r = /** @type {any} */ (healthRead(q));
    assert.deepEqual([r && r.kind, r && r.zone], ["gene", zone], q);
  }
  assert.doesNotMatch(ready("je dors mal en ce moment"), /gêne|douleur/);
});

test("la dictée note aussi ces douleurs, avec leurs mots", () => {
  const pain = t => { const a = localDictee(t, { today: "2026-12-21" }).actions.find(x => x.type === "forme" && x.pain); return a && a.pain; };
  assert.deepEqual(pain("une pointe au genou 5/10"), { zone: "genou", score: 5, note: "pointe au genou 5/10" });
  assert.deepEqual(pain("genou raide ce matin 3/10"), { zone: "genou", score: 3, note: "genou raide ce matin 3/10" });
  assert.equal(pain("je souffre du dos 4 sur 10").zone, "bas_dos");
  assert.equal(pain("mollets 3x15 sur la pointe des pieds"), undefined);
});

const T0 = Date.UTC(2026, 11, 21, 9, 0);
/** La réponse prête du coach à un message. @param {string} text */
function ready(text) {
  let w = E.setCoach({ ...emptyWorld(), ns: "test" }, { patch: { firstName: "Léa", lastName: "Martin" } }, T0);
  w = E.addClient(w, { firstName: "Nadia", lastName: "Roux", level: "complet", goal: { type: "forme" } }, T0);
  const { id, invite } = w.clients[w.clients.length - 1];
  w = E.acceptInvite(w, { code: /** @type {any} */ (invite).code }, T0 + 500);
  w = E.sendMessage(w, { clientId: id, from: "eleve", kind: "texte", text }, T0 + 1000);
  const card = E.queue(w, T0 + 2000).find(c => c.clientId === id && c.type === "question");
  assert.ok(card, `une carte pour « ${text} »`);
  return E.draftFor(w, card, T0 + 2000);
}

test("le coach : la réponse prête ne minimise pas une douleur forte, et reconnaît des courbatures", () => {
  assert.match(ready("j'ai trop mal au genou"), /repos pour ton genou|On laisse ton genou au repos/);
  assert.match(ready("j'ai trop mal"), /fais-toi examiner aujourd'hui|te faire examiner aujourd'hui/);
  assert.match(ready("j'ai encore mal au genou"), /Pour ta gêne au genou/);
  assert.match(ready("j'ai mal partout depuis hier"), /courbatures/);
  assert.doesNotMatch(ready("j'ai mal partout depuis hier"), /dis-moi où/i);
  assert.doesNotMatch(ready("j'ai mal compté mes séries"), /gêne|mal/);
});
