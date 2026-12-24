// @ts-check
// Vraiment relié à son coach : un compte, des notifications, tout gardé en ligne. Les réponses toutes prêtes de la démo (« ni compte, ni
// notification », « ton suivi n'est que sur ton téléphone ») y seraient fausses.
import { test } from "node:test";
import assert from "node:assert/strict";
import { localAnswer } from "../../src/ai/fallback.js";
import { TOPIC_IDS } from "../../src/ai/faq.js";
import { LINKED } from "../../src/ai/faq-linked.js";
import { ASKED } from "./faq-corpus.js";
import { ASKED_MORE } from "./faq-corpus-more.js";
import { PLACES, placeOf } from "../../src/views/student/assistant-ctx.js";

const DEMO = { firstName: "Nadia", coachFirstName: "Léa", sex: "F", today: "2026-12-21" };
const REAL = { ...DEMO, linked: true };
const SAFE = { ...REAL, secured: true };
const ALL = /** @type {Record<string, string[]>} */ ({ ...ASKED, ...ASKED_MORE });
const said = (/** @type {string} */ q, /** @type {any} */ c = REAL) => /** @type {any} */ (localAnswer(q, c));

/** Ce qu'aucune réponse ne doit plus dire à une personne vraiment reliée. */
const FALSE_HERE = [/dans cette démo/i, /\bni compte\b/i, /sans compte\b/i, /ni rappel ni notification/i, /n'envoie (?:pas|aucune|ni)[^.]*notification/i,
  /que sur (?:ton|ce) téléphone/i, /reste(?:nt)? sur (?:ton|ce) téléphone/i, /nulle part sur internet/i, /ne demande jamais de code/i, /restée là-bas/i, /rien ne part de ce téléphone/i];

test("reliée : aucune réponse toute prête ne nie le compte, les notifications ou la copie en ligne", () => {
  /** @type {string[]} */
  const out = [];
  for (const [id, list] of Object.entries(ALL)) for (const q of list) for (const c of [REAL, SAFE]) {
    const t = String(said(q, c).reply || "");
    for (const re of FALSE_HERE) if (re.test(t)) out.push(`${id} · ${q} : ${t}`);
  }
  assert.deepEqual([...new Set(out)], []);
});

test("les réponses propres à la liaison parlent de sujets qui existent, et leur bouton mène quelque part", () => {
  for (const [id, say] of Object.entries(LINKED)) {
    assert.ok(TOPIC_IDS.includes(id), id);
    for (const c of [REAL, SAFE]) {
      const r = /** @type {any} */ (say(/** @type {any} */ ({ s: "", all: "", c, coach: "Léa", away: false, linked: true, care: "" })));
      assert.ok(r && r.t.length > 20, id);
      assert.doesNotMatch(r.t, /undefined|null|\bfalse\b/, id);
      if (r.go) assert.ok(placeOf(r.go, "Léa"), `${id} → ${r.go}`);
    }
  }
  assert.equal(PLACES.compte.path, "/compte");
  assert.equal(placeOf("compte", ""), null); // sans coach : pas de compte
});

test("en démo et sans coach, rien ne change : pas de compte promis", () => {
  for (const q of ["si je change de téléphone je perds tout ?", "l'app envoie des rappels ?", "j'ai oublié mon mot de passe"]) {
    assert.doesNotMatch(said(q, DEMO).reply, /« Mon compte »/, q);
    assert.doesNotMatch(said(q, { ...DEMO, coachFirstName: "", linked: true }).reply, /« Mon compte »/, q);
    assert.match(said(q).reply, /« Mon compte »/, q);
  }
});

test("nouveau téléphone : avec un mot de passe, le chemin du retour ; sans, le conseil d'en choisir un", () => {
  const q = "si je perds mon téléphone, je perds tout ?";
  assert.match(said(q, SAFE).reply, /J'ai déjà un compte/);
  assert.match(said(q, REAL).reply, /choisis un e-mail et un mot de passe/);
  assert.equal(said(q, REAL).go, "compte");
});
