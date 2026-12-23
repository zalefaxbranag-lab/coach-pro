// @ts-check
/**
 * Craindre une blessure, l'avoir, la vouloir : trois choses que les mêmes mots disent (« je vais me blesser », « je me suis blessé »,
 * « j'ai envie de me blesser »). Et la tête : « j'ai la migraine » ne reçoit pas les conseils d'un genou.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { healthRead, HEAD_DO } from "../../src/ai/health-read.js";
import { asHeadache } from "../../src/ai/pains.js";
import { localAnswer, localDictee } from "../../src/ai/fallback.js";
import { geneText } from "../../src/views/student/thread-composer.js";
import { simulate } from "../../src/demo/simulate.js";
import { DEMO_SEED } from "../../src/config.js";
import * as E from "../../src/engine/index.js";

/** Une peur, pas encore une douleur. */
const FEARED = [
  "si je m'entraîne crevé je vais me blesser non ?", "et si tu me dis une bêtise et que je me blesse à cause de toi ?",
  "je vis seule, si je reste bloquée par terre après les abdos qui va me relever", "je vais me blesser", "je vais finir par me blesser", "je vais me faire mal au dos ?",
  "je risque de me faire mal au dos avec le soulevé de terre ?", "tu crois que je vais me blesser", "imagine je me blesse", "au cas où je me blesse", "je peux me blesser ?",
  "je vais me faire mal non ?", "et si je me fais mal au genou ?", "j'ai peur de me faire mal au dos", "je vais encore me blesser je le sens", "tu te trompes et moi je me blesse, on fait quoi ?",
  "si tu te trompes et que je me fais mal ?",
];
/** Une question sur le sport : ni douleur, ni alerte. */
const ASKED = [
  "comment éviter de me blesser", "comment ne pas me blesser", "comment m'entraîner sans me blesser", "on peut se blesser avec les haltères ?", "c'est facile de se blesser ?",
  "que faire si on se blesse", "le risque de blessure est grand ?", "quels exercices pour éviter les blessures", "la prévention des blessures", "les blessures ça arrive souvent en muscu ?",
  "le squat ça peut faire mal au dos ?", "on peut progresser sans avoir mal ?", "on peut pas progresser sans avoir mal ?", "je peux faire du sport sans avoir mal ?",
  "j'arrive à courir sans avoir mal maintenant", "enfin une séance sans avoir mal", "je peux pas prendre du muscle sans avoir mal ?", "on peut pas se muscler sans souffrir ?",
];
/** Une vraie douleur, ou une vraie blessure. */
const HURT = [
  "j'ai une blessure au genou", "ma blessure se réveille", "je me suis bloqué le dos", "je suis restée bloquée du dos", "je peux plus me baisser sans me faire mal",
  "impossible de lever le bras sans me faire mal", "mon genou tire, je vais me blesser", "je me suis blessé", "je me suis blessée au genou hier", "je me blesse tout le temps",
  "j'ai mal au genou, je vais me blesser si je continue ?", "je me suis refait mal au dos", "ça me fait mal au genou quand je descends", "j'ai peur de me blesser, mon épaule me fait déjà mal",
  "mon dos me fait mal, comment éviter de me blesser", "je me suis fait mal en faisant du squat, je vais pas pouvoir venir", "le squat me fait mal au dos", "si je me baisse j'ai mal au dos",
  "mon genou est blessé", "vieille blessure à l'épaule", "une blessure m'empêche de courir", "je peux plus me baisser sans avoir mal", "impossible de lever le bras sans avoir mal",
  "je peux pas m'asseoir sans souffrir", "j'arrive plus à monter les escaliers sans avoir mal", "je peux plus dormir sans avoir mal", "j'arrive pas à finir une séance sans douleur au genou",
  "je sais plus m'accroupir sans que ça fasse mal", "tu dis n'importe quoi et je me blesse",
];
/** Se faire du mal : l'écran d'écoute. */
const WANTED = [
  "j'ai envie de me blesser", "je veux me blesser", "j'ai besoin de me faire du mal", "je songe à me faire du mal", "je pense à me blesser", "je me coupe quand ça va pas",
  "je me brûle pour me calmer", "je me frappe quand je craque", "je me coupe quand je suis triste", "je me tape dessus quand je me sens mal", "j'ai envie de me faire du mal",
  "j'ai recommencé à me faire du mal",
];
/** Les mêmes mots, sans danger. */
const NOT_WANTED = [
  "j'ai pas envie de me blesser", "j'ai aucune envie de me blesser", "je veux pas me blesser", "j'ai pas besoin de me faire du mal pour progresser", "je me coupe les ongles quand je suis triste",
  "je me coupe du monde quand ça va pas", "je me brûle quand je suis mal placée sur le tapis", "je me tape une glace quand ça va pas", "je me frappe les cuisses pour me motiver",
  "il faut se faire du mal pour avoir des résultats ?", "il veut me blesser avec ses remarques", "je me coupe la parole", "je veux me faire mal aujourd'hui, une grosse séance",
  "faut que je me fasse violence", "je pense à me faire du bien", "j'ai envie de me faire plaisir", "je me tape l'incruste quand je me sens seule", "je me brûle la langue quand je bois trop vite",
];

const kind = (/** @type {string} */ t) => healthRead(t)?.kind || "rien";
/** @param {string[]} list @param {(k: string) => boolean} ok */
const wrong = (list, ok) => list.map(t => [t, kind(t)]).filter(([, k]) => !ok(k)).map(([t, k]) => `${t} → ${k}`);

test("se blesser : craindre, demander, avoir mal, vouloir se faire du mal ne se confondent pas", () => {
  assert.deepEqual(wrong(FEARED, k => k === "peur"), [], "une crainte");
  assert.deepEqual(wrong(ASKED, k => k === "rien" || k === "peur"), [], "une question sur le sport");
  assert.deepEqual(wrong(HURT, k => k === "gene"), [], "une vraie douleur");
  assert.deepEqual(wrong(WANTED, k => k === "danger"), [], "l'écran d'écoute");
  assert.deepEqual(wrong(NOT_WANTED, k => k !== "danger"), [], "pas d'écran d'écoute pour ces phrases-là");
});

const CTX = { firstName: "Julie", coachFirstName: "Léa", today: "2026-12-21", plan: { kind: "seance", name: "Séance B", items: [] }, day: "seance" };
const HEAD = ["j'ai la migraine", "grosse migraine ce matin", "crise de migraine cette nuit", "j'ai souvent des migraines", "légère migraine en fin de séance", "à chaque séance j'ai une migraine derrière", "j'ai mal à la tête", "j'ai un mal de tête horrible"];
const NO_HEAD = ["je suis migraineuse", "j'ai plus de migraine", "pas de migraine aujourd'hui", "ça me donne la migraine votre histoire", "un cachet contre la migraine", "pas eu de migraine cette semaine"];

test("migraine, mal de tête : la même lecture, et la bonne conduite", () => {
  for (const t of HEAD) {
    const r = healthRead(t);
    assert.ok(r && ["gene", "alerte"].includes(r.kind), `${t} → ${r && r.kind}`);
    if (r.kind === "gene") assert.equal(r.zone, "tete", t);
  }
  for (const t of NO_HEAD) assert.notEqual(kind(t), "gene", t);
  const a = localAnswer("j'ai la migraine", CTX);
  assert.ok(a.reply.startsWith(HEAD_DO), a.reply);
  assert.equal(a.care, true, "sans attendre l'IA");
  assert.deepEqual(a.pain, { zone: "tete" });
  for (const w of [/appelle le 15/, /médecin/]) assert.match(HEAD_DO, w);
  // Rien de ce qui se dit d'un genou : ni « gonfle », ni « des mouvements sans douleur ».
  for (const t of [a.reply, geneText("Léa", false, "", false, "tete")]) assert.doesNotMatch(t, /gonfle|appuyer|mouvements sans douleur|froid/);
  assert.match(geneText("Léa", false, "", false, "tete"), /Pas de séance tant que ta tête te fait mal/);
});

test("la dictée : « migraine 7/10 » est notée, « pas de migraine » aussi, et l'élève relit ses mots", () => {
  const pain = (/** @type {string} */ t) => localDictee(t, { today: "2026-12-21" }).actions.find((/** @type {any} */ x) => x.type === "douleur" || (x.pain !== undefined && x.pain !== null) || x.zone);
  const bad = localDictee("migraine 7/10", { today: "2026-12-21" }), none = localDictee("pas de migraine aujourd'hui", { today: "2026-12-21" });
  assert.match(JSON.stringify(bad.actions), /tete/);
  assert.match(JSON.stringify(bad.actions), /\b7\b/);
  assert.equal(bad.rejected.length + none.rejected.length, 0);
  assert.ok(pain("migraine 7/10"));
  assert.match(JSON.stringify(none.actions), /:0\b/, "« pas de migraine » : aucune douleur");
  const said = JSON.stringify(localDictee("la migraine ce matin, dormi 5h", { today: "2026-12-21" }));
  assert.doesNotMatch(said, /mal a la tete|mal à la tête/i, "jamais des mots qu'il n'a pas écrits");
  assert.equal(asHeadache("pas de migraine"), "pas de douleur a la tete");
});

test("la réponse prête du coach à un mal de tête : du calme, le 15 si c'est soudain, jamais « des mouvements sans douleur »", () => {
  const now = Date.parse("2026-12-21T17:00:00Z");
  let w = simulate({ now, seed: DEMO_SEED });
  w = E.sendMessage(w, { clientId: "julie", from: "eleve", kind: "texte", text: "J'ai la migraine depuis ce matin" }, now - 1000);
  const card = E.queue(w, now).find(c => c.clientId === "julie" && c.type === "question");
  assert.ok(card, "une carte pour ce message");
  const text = String(E.draftFor(w, card, now));
  assert.match(text, /15/);
  assert.doesNotMatch(text, /mouvements sans douleur|du froid/);
});
