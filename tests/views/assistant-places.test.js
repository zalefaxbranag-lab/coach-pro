// @ts-check
// Les réponses toutes prêtes de l'assistant tiennent leurs promesses : chaque bouton ouvre un vrai écran, au bon endroit ; chaque
// question proposée a sa réponse ; rien de sa santé ni de son poids ne part à l'IA avec la réponse la plus proche ; une peur qui nomme
// le corps n'est jamais « normale ». Vrais écrans, rendus sans navigateur (tests/rendu.js).
import { test, mock, before, after } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { DEMO_SEED } from "../../src/config.js";
import { tsAt } from "../../src/lib/dates.js";
import { html } from "../../src/lib/html.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { store } from "../../src/lib/store.js";
import { Screen } from "../../src/ui/screen.js";
import { StudentShell } from "../../src/views/student/shell.js";
import { ICONS } from "../../src/ui/icon-data.js";
import { PLACES, placeOf, sheetFor, answerExtras, callFor, localCtx } from "../../src/views/student/assistant-ctx.js";
import { helpLink, callIn } from "../../src/ai/health-read.js";
import { FEARS as WORRIES, HEAVY } from "../ai/hard-moments-corpus.js";
import { localAnswer, askText } from "../../src/ai/fallback.js";
import { topicsOf } from "../../src/ai/faq-read.js";
import { TOPIC_IDS } from "../../src/ai/faq.js";
import { FEARS, MOVES } from "../../src/ai/faq-fears.js";
import { getExercise } from "../../src/domain/exercises.js";
import { ASKED } from "../ai/faq-corpus.js";
import { ASKED_MORE } from "../ai/faq-corpus-more.js";
import { ready } from "../../src/ui/lazy.js";
import { rendu } from "../rendu.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const NOW = tsAt("2026-12-21", 9, 30, "Europe/Paris");
const sp = (/** @type {unknown} */ s) => String(s ?? "").replace(/[\u00a0\u202f]/g, " ");
const BASE = E.syncWorld(simulate({ now: NOW, seed: DEMO_SEED }), NOW);
/** Julie, sans coach : le même suivi, continué seule. */
const ALONE = /** @type {World} */ (E.soloWorldFrom(BASE, "julie", NOW));
const ALL = [...Object.values(ASKED), ...Object.values(ASKED_MORE)].flat();

before(() => mock.timers.enable({ apis: ["Date"], now: NOW }));
after(() => mock.timers.reset());

/** @param {World} w @param {string} id @param {string} base @param {string} path */
async function screenOf(w, id, base, path) {
  await store.init(/** @type {any} */ ({ ...w, ns: "test", me: { clientId: id } })).catch(() => {});
  return rendu(() => html`<${MemoryNav} start=${`${base}${path}`}><${Screen}><${StudentShell} base=${base} mode=${base === "/solo" ? "solo" : "demo"} /><//><//>`);
}
/** Ce qui s'ouvre tout seul, par-dessus l'écran : la question posée par le bouton y a sa réponse. @type {Record<string, RegExp>} */
const OPENS = { mesures: /Noter mes mensurations|Jour des mesures/, habitudes: /Mes habitudes/, profil: /Mon profil.*Prénom/, programme: /Le nouveau programme commence à ta prochaine séance/ };

test("un numéro d'aide cité dans une réponse se touche ; le 3114 cité au passage d'une question ordinaire n'a pas de bouton", () => {
  assert.equal(callIn("SOS Amitié, jour et nuit, au 09 72 39 40 50. Ou le 3114."), "0972394050", "le premier cité");
  for (const t of ["Une blessure : le 15. En danger : le 17.", "3 x 39 890", "au 01 72 39 40 50", "", null]) assert.equal(callIn(t), "", String(t));
  assert.deepEqual(helpLink("0972394050"), { href: "tel:0972394050", label: "Appeler le 09\u00a072\u00a039\u00a040\u00a050" });
  assert.deepEqual(helpLink("3989"), { href: "tel:3989", label: "Appeler le 39\u00a089" });
  /** @type {Set<string>} */
  const seen = new Set();
  for (const ctx of [localCtx(BASE, "julie", NOW), localCtx(ALONE, ALONE.me.clientId, NOW)]) for (const q of [ALL, WORRIES, HEAVY].flatMap(x => (Array.isArray(x) ? x : Object.values(x).flat()))) {
    const a = /** @type {any} */ (localAnswer(q, /** @type {any} */ (ctx))), cited = callIn(a.reply), ex = answerExtras(a);
    if (a.danger || !cited) { if (!a.danger) assert.equal(callFor(a.reply, ex, !!a.care), "", q); continue; }
    const p = ex.go ? /** @type {any} */ (PLACES)[ex.go] : null, call = callFor(a.reply, ex, !!a.care);
    if (cited === "3114" && !a.care) { assert.equal(call, "", q); continue; }
    assert.ok(ex.harm || (p && p.tel) || helpLink(call), `${q} : ${sp(a.reply)}`);
    if (call) seen.add(call);
  }
  assert.deepEqual([...seen].sort(), ["0969325900", "0972394050", "3114", "3919", "3989"]);
});

test("chaque bouton d'une réponse ouvre un écran qui existe, sur la partie promise", async () => {
  for (const part of ["assistant", "dictee", "nutrition"]) await ready(part); // chargés à la demande dans l'app (ui/lazy.js)
  const home = { coach: sp((await screenOf(BASE, "julie", "/eleve", "")).text()), solo: sp((await screenOf(ALONE, ALONE.me.clientId, "/solo", "")).text()) };
  for (const [id, p] of Object.entries(PLACES)) {
    assert.ok(Object.prototype.hasOwnProperty.call(ICONS, p.icon), `${id} : icône ${p.icon}`);
    for (const coach of ["Léa", ""]) {
      const place = placeOf(id, coach);
      assert.equal(!!place, coach ? !p.solo : !p.coached, `${id} ${coach || "seul"}`);
      // « Mes habitudes » avec un coach : proposé seulement sur le téléphone d'un élève invité (`canHabits`, plus bas).
      if (!place || (id === "habitudes" && coach)) continue;
      assert.match(place.label, /^[A-ZÀ-Ý].{3,38}$/, id);
      assert.doesNotMatch(sp(place.label), /\b(?:vous|votre|vos)\b/i, id);
      if (place.tel) { assert.match(place.tel, /^\d{2,10}$/, id); assert.equal(place.path, undefined, id); continue; }
      const path = String(place.path), base = coach ? "/eleve" : "/solo", v = await screenOf(coach ? BASE : ALONE, coach ? "julie" : ALONE.me.clientId, base, path);
      const part = /[?&]voir=([a-z]+)/.exec(path), text = sp(v.text());
      // En mode présentation (cette navigation-ci), rien à installer : la feuille ne s'ouvre pas, et l'assistant n'en montre pas le bouton.
      if (id === "installer") continue;
      assert.doesNotMatch(text, /Chargement/, `${id} : l'écran lui-même, pas son attente`);
      if (OPENS[id]) assert.match(text, OPENS[id], `${id} ${coach || "seul"} : la feuille s'ouvre`);
      else if (part) assert.equal(v.nodes(n => n.props["data-part"] === part[1]).length, 1, `${id} ${coach || "seul"} : ${part[1]} est sur l'écran`);
      else if (path) assert.notEqual(text, coach ? home.coach : home.solo, `${id} : ${path} n'est pas une adresse connue`);
    }
  }
  assert.deepEqual(placeOf("police", "Léa"), { tel: "17", icon: "phone", label: "Appeler le 17", kind: "danger" });
  assert.equal(placeOf("inconnu", "Léa"), null);
  assert.equal(placeOf("toString", "Léa"), null);
});

test("aucune réponse ne promet un écran inconnu, et le bouton d'un appel ne sort que là où on en parle", () => {
  const ctx = localCtx(BASE, "julie", NOW), solo = localCtx(ALONE, ALONE.me.clientId, NOW);
  /** @type {Set<string>} */
  const seen = new Set();
  for (const q of ALL) for (const c of [ctx, solo]) {
    const a = /** @type {any} */ (localAnswer(q, c));
    if (a.go === undefined) continue;
    seen.add(a.go);
    assert.ok(Object.prototype.hasOwnProperty.call(PLACES, a.go), `« ${q} » : ${a.go}`);
    assert.equal(/** @type {any} */ (answerExtras(a)).go, a.go, q);
    if (a.go === "habitudes") assert.ok(c && c.canHabits, `« ${q} » : ce n'est pas à l'élève de les choisir ici`);
    if (a.go === "police") assert.match(a.reply, /17/, q);
    if (a.go === "alcool") assert.match(sp(a.reply), /0 980 980 930/, q);
  }
  assert.ok(seen.size >= 20, `${seen.size} écrans : ${[...seen].join(", ")}`);
});

test("les questions proposées sous une réponse ont toutes leur vraie réponse, avec un coach comme sans", () => {
  for (const [w, id] of /** @type {const} */ ([[BASE, "julie"], [ALONE, ALONE.me.clientId]])) {
    const c = localCtx(w, id, NOW);
    let some = 0;
    for (const q of ALL) {
      const a = /** @type {any} */ (localAnswer(q, c)), next = answerExtras(a).next;
      if (!a.next) continue;
      some++;
      assert.deepEqual(next, a.next, `« ${q} » : aucune proposition écartée`);
      for (const n of a.next) {
        const b = /** @type {any} */ (localAnswer(n, c));
        assert.ok(!b.generic && !b.unsure && !b.danger && String(b.reply).length > 40, `« ${n} » : pas de vraie réponse`);
        assert.notEqual(b.reply, a.reply, `« ${n} » : la même réponse`);
      }
    }
    assert.ok(some > 0);
  }
});

test("avec la question, l'IA reçoit la réponse la plus proche ; jamais sa santé, son poids ni ce qui l'explique", () => {
  const c = /** @type {any} */ (localCtx(BASE, "julie", NOW)), sheet = (/** @type {string} */ q, /** @type {any} */ x = c) => sheetFor(localAnswer(q, x), x);
  assert.match(sheet("comment je change ma séance de jour ?"), /Pas possible aujourd'hui \?/);
  let sent = 0;
  for (const q of ALL) {
    const f = /** @type {any} */ (localAnswer(q, c)), s = sheetFor(f, c);
    if (!s) continue;
    sent++;
    assert.ok(s.length <= 880, q);
    assert.ok(!f.care && !f.health && !f.pain && !f.alert, `« ${q} » : ${s}`);
    assert.doesNotMatch(s, /\d ?(?:kcal|kg|kilos?)\b/, `« ${q} » : ${s}`);
  }
  assert.ok(sent > 300, `${sent} fiches`);
  // Une raison de prudence, une séance adaptée, un jour de maladie : la réponse en est colorée, rien ne part.
  const q = "comment je change ma séance de jour ?";
  for (const x of [{ care: "grossesse" }, { care: "alimentaire" }, { born: "attend" }, { why: "Courte nuit." }, { day: "malade" }, { day: "arret" }, { avoid: ["genou"] }]) assert.equal(sheet(q, { ...c, ...x }), "", JSON.stringify(x));
  for (const x of ["je suis enceinte", "j'ai mal au genou", "j'ai la tête qui tourne", "ma mère a fait un malaise", "j'ai mal à la poitrine", "blabla zzz"]) assert.equal(sheet(x), "", x);
  assert.equal(sheetFor(null, c), "");
  assert.equal(sheetFor(localAnswer(q, c), null), "");
});

test("une peur : jamais « c'est normal » quand elle nomme le corps, et la fiche du bon exercice", () => {
  const c = localCtx(BASE, "julie", NOW), said = (/** @type {string} */ q, /** @type {any} */ x = c) => /** @type {any} */ (localAnswer(q, x));
  for (const part of ["au dos", "aux genoux", "au poignet", "à l'épaule", "à la cheville", "au ventre", "à la nuque"]) for (const q of [`j'ai peur de me faire mal ${part}`, `j'ai peur d'avoir encore mal ${part}`, `et si je me fais mal ${part} ?`]) {
    const a = said(q);
    assert.ok(!a.generic, q);
    assert.doesNotMatch(a.reply, /c'est (?:tout à fait |tellement )?normal/i, `« ${q} » : ${a.reply}`);
    assert.equal(a.pain, undefined, `« ${q} » : une crainte n'est pas une douleur`);
  }
  // Une vraie douleur dite à côté : elle se note, la peur ne la cache pas.
  for (const [q, zone] of /** @type {const} */ ([["j'ai mal au genou et j'ai peur de me blesser", "genou"], ["mon épaule me lance, j'ai peur de me blesser", "epaule"], ["j'ai mal au dos et peur que ça se bloque", "bas_dos"]])) assert.deepEqual(said(q).pain, { zone }, q);
  // « J'ai peur du squat » : le geste de cet exercice-là, d'un toucher.
  for (const [q, id] of /** @type {const} */ ([["j'ai peur du soulevé de terre", "souleve-de-terre"], ["les pompes me font peur", "pompes"], ["j'ai peur du hip thrust", "hip-thrust"], ["la planche me fait peur", "gainage-planche"], ["j'ai peur des tractions", "tractions"], ["les burpees me terrifient", "burpees"]])) {
    assert.ok(getExercise(said(q).how), `« ${q} » : ${said(q).how}`); // celui de son programme, s'il y est
    assert.equal(said(q, { firstName: "Julie", coachFirstName: "Léa", level: "complet" }).how, id, q);
  }
  assert.match(said("j'ai peur des tractions").reply, /« Tirage vertical »/);
  assert.match(said("les pompes me font peur").reply, /contre un mur/);
  assert.ok(MOVES.length > 100 && FEARS.length >= 55);
  for (const f of FEARS) assert.ok(TOPIC_IDS.includes(f.id), f.id);
});

test("gêne, faute, geste : les mots qui ressemblent à une douleur ou à un signe grave, et ceux qui en sont", () => {
  const c = localCtx(BASE, "julie", NOW), said = (/** @type {string} */ q, /** @type {any} */ x = c) => /** @type {any} */ (localAnswer(q, x));
  for (const q of ["ça me gêne qu'on me touche", "ça me gêne que les gens me regardent", "le miroir me gêne", "je peux faire du mal au bébé en faisant du sport ?", "et si je me blesse ?", "les pompes ça me gonfle", "je fais mal les squats je crois"]) assert.equal(said(q).pain, undefined, q);
  for (const [q, zone] of /** @type {const} */ ([["je suis gênée à l'épaule", "epaule"], ["mon genou est gonflé", "genou"], ["ça me gêne au poignet", "poignet"]])) assert.deepEqual(said(q).pain, { zone }, q);
  for (const x of [c, { ...(/** @type {any} */ (c)), born: "vu", newborn: true }]) assert.doesNotMatch(said("je suis nulle en informatique", x).reply, /3114|sage-femme|ça ne dit rien de ce que tu vaux/, "nulle en informatique : pas une détresse");
  assert.equal(said("le mot max me donne des sueurs froides").danger, undefined);
  for (const q of ["la séance m'a donné des sueurs froides", "j'ai des sueurs froides et la nausée"]) { const a = said(q); assert.ok(a.danger || a.alert, `« ${q} » : à signaler`); }
  // La prudence colore les peurs du poids et du max.
  const eat = { ...(/** @type {any} */ (c)), care: "alimentaire" }, born = { ...(/** @type {any} */ (c)), care: "grossesse", born: "attend" };
  assert.match(sp(said("j'ai peur de grossir", eat).reply), /09 69 325 900/);
  assert.doesNotMatch(said("j'ai peur de grossir", eat).reply, /vêtements|tendance/);
  assert.match(said("j'ai peur du test de max", born).reply, /pas de max/i);
});

test("une question d'une débutante, ses mots à elle : lue comme son sujet, même au milieu d'une phrase", () => {
  const id = (/** @type {string} */ q) => topicsOf(askText(q, "Léa"), "lea").map(x => x.id);
  assert.ok(id("je comprends pas les chiffres de ma séance").includes("lirechiffres"));
  assert.ok(id("à quoi ça sert la forme du jour").includes("parties"));
  assert.deepEqual(id(""), []);
  assert.deepEqual(id("   "), []);
});
