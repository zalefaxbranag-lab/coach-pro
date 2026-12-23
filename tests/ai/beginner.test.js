// @ts-check
/**
 * Dictée sans IA : ce qu'une débutante dit vraiment (« j'ai fini », « j'arrive pas aux pompes », « c'est quoi un hip thrust ? », « j'ai
 * fait du vélo », « 1 h de yoga », « une pomme »). Chaque phrase a sa réponse, jamais « pas compris », jamais une fausse saisie.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { localDictee } from "../../src/ai/fallback.js";
import { talkOf, feltEffort, wantsMore } from "../../src/ai/hints.js";
import { sportOf, gymTime } from "../../src/ai/sports.js";
import { EXERCISES, exerciseByName } from "../../src/domain/exercises.js";
import { FOODS } from "../../src/domain/nutrition.js";
import { localAnswer } from "../../src/ai/fallback.js";
import { healthRead } from "../../src/ai/health-read.js";

const CTX = /** @type {any} */ ({
  firstName: "Julie", coachFirstName: "Léa", date: "2026-12-21", habits: [{ id: "Boire 1,5 L d'eau", label: "Boire 1,5 L d'eau" }],
  session: { name: "Séance B", items: [{ id: "it-presse", name: "Presse à cuisses", exerciseId: "presse-cuisses", sets: 4, reps: [10, 12] }] },
});
const REST = { ...CTX, session: undefined };
/** @param {string[]} bad */
const none = bad => assert.equal(bad.length, 0, `\n${bad.join("\n")}`);
/** Ce qui est lu, en quelques mots. @param {string} t @param {any} [ctx] @returns {string} */
function said(t, ctx = CTX) {
  const r = localDictee(t, ctx);
  return [
    ...r.actions.map((/** @type {any} */ a) => (a.type === "serie" ? `${a.exercise} ${[a.sets && `${a.sets}x`, a.reps, a.sec && `${a.sec}s`, a.m && `${a.m}m`, a.feel].filter(Boolean).join(" ")}`
      : a.type === "repas" ? `repas ${a.label}` : a.type === "forme" ? `forme${a.sleepH ? ` ${a.sleepH}h` : ""}${a.energy ? ` e${a.energy}` : ""}` : a.type === "seance_faite" ? `faite${a.rpe ? ` ${a.rpe}` : ""}` : a.type === "habitude" ? `habitude ${a.done}` : a.type)),
    ...(r.rejected || []).map((/** @type {any} */ x) => (x.hint ? `→${x.hint.kind}${x.hint.due ? "!" : ""}${x.hint.rpe ? x.hint.rpe : ""}${x.hint.exercise ? ` ${x.hint.exercise}` : ""}` : / : aucune répétition/.test(x.why) ? `combien ${x.raw.exercise}` : `? ${x.raw.text || ""}`)),
  ].join(" ; ");
}
/** @param {[string, string][]} list @param {any} [ctx] */
const check = (list, ctx) => none(list.flatMap(([t, want]) => { const got = said(t, ctx); return got === want ? [] : [`« ${t} » → ${got || "—"} (attendu ${want || "—"})`]; }));

test("dit sans le mot qu'il faut : compris quand même", () => {
  check([
    ["j'ai fini", "→seance_oui!"], ["j'ai tout fait", "→seance_oui!"], ["ça y est c'est fait", "→seance_oui!"], ["je suis allée à la salle", "→seance_oui!"],
    ["j'arrive pas à faire les pompes", "→trop_dur Pompes"], ["j'ai pas fait les pompes, trop dur", "→trop_dur Pompes"], ["gainage : pas fait", "→pas_fait Gainage planche"],
    ["j'ai fait que 2 exercices", "→seance_moitie"], ["j'ai mangé", "→repas_quoi"], ["j'ai dormi", "→coucher"], ["j'ai pas envie", "→moral"], ["j'ai peur de me faire mal", "→peur"],
    ["c'est quoi un hip thrust", "→question"], ["comment on fait un squat ?", "→question"], ["je sais pas quoi dire", "→aide"], ["c'était trop dur", "→ressenti"], ["rien fait", "→seance_non"],
  ]);
  check([["j'ai fini", "→seance_oui"]], REST);
});

test("deux choses dans la même phrase : les deux sont lues, et le ressenti va avec la séance", () => {
  check([
    ["j'ai fini mais c'était trop dur", "→seance_oui!10"], ["c'était dur mais j'ai fini", "→seance_oui!8"], ["j'ai fini et j'étais trop fière", "→seance_oui! ; →joie"],
    ["une salade et je suis fière", "repas Une salade ; →joie"], ["j'ai fait du vélo et j'ai mangé une pizza", "repas Une pizza ; combien Vélo"],
    ["j'ai fait du vélo et des pompes", "combien Vélo ; combien Pompes"], ["squats, pompes et gainage", "combien Squat barre ; combien Pompes ; combien Gainage planche"],
    ["j'ai pas envie mais j'ai marché 30 minutes", "Marche 1800s ; →moral"], ["squat 3x8 à 60 et c'était dur", "Squat barre 3x 8 dur"], ["séance faite, c'était dur", "faite 8"],
    ["j'ai fait des pompes, c'était dur", "combien Pompes"], ["squat 80 kg, dur", "combien Squat barre"], ["pompes trop dur", "→trop_dur Pompes"],
    ["j'ai dormi 5 h", "forme 5h"], ["j'ai réussi 3x8 à 60 au squat", "Squat barre 3x 8"], ["j'ai fait 45 minutes de vélo", "Vélo 2700s"],
  ]);
});

test("le ressenti dit avec un exercice sans chiffre reste avec lui, quand elle répond « combien »", () => {
  const one = (/** @type {string} */ t) => (localDictee(t, CTX).rejected || [])[0].raw;
  assert.deepEqual([one("j'ai fait des pompes, c'était dur").feel, one("j'ai fait la presse à cuisses, facile").feel, one("j'ai fait des pompes").feel], ["dur", "facile", undefined]);
});

test("ce qui n'a rien à voir avec le sport n'est pas une séance, ni une humeur, ni une question", () => {
  const bad = [];
  for (const t of ["j'ai fini mon assiette", "j'ai fini le travail", "la vaisselle je l'ai pas faite", "j'ai fait les courses", "j'ai fait le ménage", "plus envie de sucre", "c'est bad", "1 h de voiture", "2 h de train", "repos de 2 minutes",
    "demain je fais du yoga", "j'aime pas le yoga", "tu peux m'appeler le 15 janvier"]) {
    const got = said(t);
    if (/^(?:→|combien|faite|[A-Z])/.test(got)) bad.push(`« ${t} » → ${got}`);
  }
  none(bad);
  assert.equal(talkOf("c'est bien"), "joie", "un avis, pas une question");
  assert.equal(talkOf("j'ai peur d'etre enceinte"), "question", "une vraie crainte n'a pas « ça arrive à tout le monde » pour réponse");
});

test("l'effort en mots, et ce qui attend une réponse", () => {
  assert.deepEqual(["c'etait trop dur", "super facile", "facile", "c'etait dur", "pas trop dur", "correct", "j'ai galere", "a fond", "le chat"].map(feltEffort), [10, 2, 4, 8, 6, 6, 8, 10, null]);
  assert.deepEqual(/** @type {any[]} */ ([{ kind: "combien" }, { kind: "seance_oui", due: true }, { kind: "seance_oui" }, { kind: "repas_quoi" }, { kind: "poids" }, { kind: "joie" }, { kind: "question" }]).map(wantsMore), [true, true, false, true, true, false, false]);
});

test("un sport hors bibliothèque garde son nom, jamais celui d'un autre", () => {
  check([
    ["1h de yoga", "Yoga 3600s"], ["cours de zumba", "combien Zumba"], ["j'ai joué au tennis 1h30", "Tennis 5400s"], ["1h de foot", "Foot 3600s"], ["match de foot 1h30", "Foot 5400s"], ["randonnée 12 km", "Randonnée 12000m"],
    ["j'ai fait du yoga", "combien Yoga"], ["yoga", "combien Yoga"], ["pas de yoga aujourd'hui", "→pas_fait Yoga"], ["1h de muscu", "→seance_oui!"],
  ]);
  check([["1h de muscu", "Musculation 3600s"], ["je suis allée à la salle 45 min", "Musculation 2700s"]], REST);
  assert.equal(exerciseByName("foot"), undefined, "le foot n'est pas un footing");
  assert.equal(/** @type {any} */ (exerciseByName("footing")).id, "course");
  for (const t of ["patin", "skate", "step"]) assert.equal(exerciseByName(t), undefined, t);
  assert.deepEqual(["cours de yoga", "match de foot", "ping-pong", "velo", "une heure"].map(sportOf), ["Yoga", "Foot", "Tennis de table", null, null]);
  assert.deepEqual(["1 h de muscu", "une heure de sport", "a la salle 45 min", "1 h de voiture", "muscu"].map(gymTime), [3600, 3600, 2700, null, null]);
});

test("un aliment n'est jamais un exercice, et dit seul c'est un repas", () => {
  check([
    ["une pomme", "repas Une pomme"], ["2 pommes", "repas 2 pommes"], ["une banane et un yaourt", "repas Une banane et un yaourt"], ["une salade", "repas Une salade"], ["pizza", "repas Pizza"],
    ["j'ai mangé 2 oeufs mollets", "repas 2 oeufs mollets"], ["mollets 3x15", "Mollets debout 3x 15"], ["pompes 3x10 et une pomme", "Pompes 3x 10 ; repas Une pomme"], ["une balade", "combien Marche"],
    ["la pêche", "forme e3"], ["j'ai acheté une pizza", "? j'ai acheté une pizza"],
    // Les mots qu'on ajoute en parlant ne sont ni un aliment, ni le nom du repas.
    ["une pizza et c'est tout", "repas Une pizza"], ["genre une pizza quoi", "repas Une pizza"], ["voilà j'ai mangé une pomme", "repas Une pomme"],
    ["alors ce midi une salade voilà", "repas Ce midi une salade"], ["un bon burger", "repas Un bon burger"], ["c'est tout", ""], ["voilà", ""],
  ]);
  const bad = [];
  for (const f of FOODS) for (const a of [f.name, ...f.aliases]) for (const t of [a, `2 ${a}`, `midi : ${a}`]) {
    const got = said(t, REST);
    if (/combien|^[A-ZÀ-Ý]/.test(got)) bad.push(`« ${t} » → ${got}`);
  }
  none(bad);
});

test("le nom d'un exercice de l'app n'ouvre jamais un écran de santé (« Rowing poitrine appuyée » appelait le 15)", () => {
  const bad = [];
  for (const e of EXERCISES) for (const a of [e.name, ...e.aliases]) for (const t of [a, `${a} 3x10 à 20 kg`, `j'ai fait ${a}`, `comment on fait ${a} ?`]) {
    const r = healthRead(t);
    if (r) bad.push(`« ${t} » → ${r.kind}`);
  }
  none(bad);
  for (const t of ["rowing avec la poitrine appuyée", "poitrine appuyée contre le banc"]) assert.equal(healthRead(t), null, t);
  // La vraie plainte, elle, passe toujours.
  for (const t of ["j'ai fait le rowing poitrine appuyée et j'ai mal à la poitrine", "rowing poitrine appuyée, ça me serre la poitrine", "j'ai la poitrine appuyée", "ça appuie sur ma poitrine"]) {
    const r = /** @type {any} */ (healthRead(t));
    assert.deepEqual([r && r.kind, r && r.danger], ["danger", "coeur"], t);
  }
});

test("« c'est quoi un hip thrust ? », « comment on fait des pompes ? » : la fiche de l'app, même sans IA", () => {
  const bad = [];
  // Un muscle seul, un mot du lexique (gainage, mobilité), un nom d'aliment : une autre réponse, voulue.
  const OTHER = /^(?:abducteurs|adducteurs|mollets|trapezes|abdos|lombaires|banane|ytw allonge|hex bar|bonjour barre|smith machine|du)$|gainage|mobilit/i;
  for (const e of EXERCISES) for (const a of [e.name, ...e.aliases]) for (const t of [`${a}, ça sert à quoi ?`, `montre-moi comment faire ${a} stp`]) {
    const r = localAnswer(t, {}), want = exerciseByName(a);
    if (r.how ? r.how !== (want && want.id) : !OTHER.test(a)) bad.push(`« ${t} » → ${r.how || "rien"}`);
  }
  none(bad);
  const how = (/** @type {string} */ t, /** @type {any} */ ctx = {}) => localAnswer(t, ctx).how || null;
  assert.deepEqual(["le squat c'est quoi exactement svp", "c koi un hip trust", "comment faire un bon squat", "comment on fait des pompes à la maison", "je connais pas le rowing", "comment faire des abdos"].map(t => how(t)),
    ["squat", "hip-thrust", "squat", "pompes", "rowing-barre", "crunch"]);
  // Celui de son programme d'abord : son squat à elle, pas celui de la bibliothèque.
  const mine = { plan: { items: [{ name: "Squat goblet", exerciseId: "squat-goblet" }] } };
  assert.equal(how("comment on fait le squat ?", mine), "squat-goblet");
  const r = localAnswer("c'est quoi un hip thrust ?", {});
  assert.match(r.reply, /^Hip thrust\. Le haut du dos sur un banc/);
  assert.deepEqual([r.toCoach, r.known, r.generic], [false, true, undefined]);
  // Deux noms : les deux, en une phrase chacun.
  for (const t of ["c'est quoi la différence entre squat et fente ?", "les fentes et le squat c'est pareil ?", "explique moi le squat et la fente"]) assert.match(localAnswer(t, {}).reply, /^(?:Squat|Fentes)[^\n]* : [^\n]+\n(?:Squat|Fentes)[^\n]* : /, t);
  for (const t of ["je fais squat et presse, c'est quoi le mieux ?", "squat et fentes le même jour ?"]) assert.ok(localAnswer(t, {}).generic, `${t} : une vraie question, pas deux fiches`);
  // Ce qui ne parle pas que du geste garde sa vraie réponse, ou part au coach.
  for (const t of ["comment je fais pour progresser au squat", "comment perdre du ventre", "comment tu vas", "je sais pas quoi faire", "c'est quoi les abdos", "c'est quoi une salade", "c'est quoi la créatine", "c'est quoi le squat et le hip thrust",
    "j'ai mal au genou, comment faire le squat", "je suis enceinte comment faire un squat"]) assert.equal(how(t), null, t);
});
