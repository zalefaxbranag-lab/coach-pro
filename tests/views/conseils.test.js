// Les seuls conseils donnés d'office dans un vrai espace (src/views/shared/link-tips.js), et la reprise de l'accueil (entry.js).
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { tipOf } from "../../src/views/shared/link-tips.js";
import { hush, hushed } from "../../src/views/shared/hush.js";
import { resumeTo } from "../../src/views/shared/entry.js";
import { noteReal, realHints } from "../../src/views/shared/kept.js";
import { DEFAULT_RULES } from "../../src/engine/index.js";

const kept = new Map();
globalThis.localStorage = { getItem: k => (kept.has(k) ? kept.get(k) : null), setItem: (k, v) => { kept.set(k, String(v)); }, removeItem: k => { kept.delete(k); } };
beforeEach(() => kept.clear());

const never = () => false;
const pro = (clients, assistant = "saisies_questions") => ({ ns: "pro", clients, me: { clientId: null }, coach: { firstName: "Karim", rules: { ...DEFAULT_RULES, assistant } } }), suivi = invite => ({ ns: "suivi", clients: [{ id: "c1", invite }], me: { clientId: "c1" } });
const NEW = { id: "c1", invite: { code: "A", sentAt: 1 } }, HERE = { id: "c1", invite: { code: "A", sentAt: 1, joinedAt: 2 } };

test("coach : rien avant son premier élève, puis l'icône ; dès que quelqu'un est là, le code de secours d'abord", () => {
  const p = { ns: "pro", code: true, quiet: never };
  assert.equal(tipOf({ ...p, way: "iphone", w: pro([]) }), "", "le premier geste d'abord : ajouter un élève");
  assert.equal(tipOf({ ...p, way: "iphone", w: pro([{ id: "c1", invite: { code: "A" } }]) }), "", "son lien n'est pas encore parti : une chose à la fois");
  assert.equal(tipOf({ ...p, way: "iphone", w: pro([NEW]) }), "icone");
  assert.equal(tipOf({ ...p, way: "deja", w: pro([NEW]) }), "", "personne n'est arrivé : rien à protéger encore");
  assert.equal(tipOf({ ...p, way: "deja", w: pro([HERE]) }), "code");
  assert.equal(tipOf({ ...p, way: "iphone", push: true, w: pro([HERE]) }), "code", "perdre ce compte, c'est perdre tous ses élèves : avant l'icône et les notifications");
  assert.equal(tipOf({ ...p, way: "iphone", push: true, w: pro([HERE]), code: false }), "icone");
  assert.equal(tipOf({ ...p, way: "ordi", w: pro([HERE]) }), "code", "sur un ordinateur, pas d'icône à ajouter");
  assert.equal(tipOf({ ...p, way: "deja", w: pro([HERE]), code: false }), "", "il a déjà son code");
});

test("les notifications : après l'icône et le code, et seulement si on peut les demander ici", () => {
  const p = { ns: "pro", code: true, push: true, quiet: never }, me = suivi({ code: "A", sentAt: 1, joinedAt: 2 });
  assert.equal(tipOf({ ...p, way: "deja", w: pro([]) }), "", "personne à attendre encore");
  assert.equal(tipOf({ ...p, way: "android", w: pro([NEW]) }), "icone");
  assert.equal(tipOf({ ...p, way: "deja", w: pro([NEW]) }), "notif", "l'élève invité peut arriver d'une minute à l'autre");
  assert.equal(tipOf({ ...p, way: "ordi", w: pro([HERE]) }), "code");
  assert.equal(tipOf({ ...p, way: "ordi", w: pro([HERE]), code: false }), "notif");
  assert.equal(tipOf({ ...p, way: "deja", w: pro([HERE]), quiet: k => k === "code" }), "notif");
  assert.equal(tipOf({ ...p, ns: "suivi", way: "deja", w: me }), "notif");
  assert.equal(tipOf({ ...p, ns: "suivi", way: "deja", w: me, push: false }), "");
});

test("l'assistant de ses élèves avec l'IA : en dernier, une fois quelqu'un arrivé, et seulement au coach qui n'a rien choisi", () => {
  const p = { ns: "pro", code: false, push: false, way: "deja", quiet: never };
  assert.equal(tipOf({ ...p, w: pro([HERE], "aide") }), "ia");
  assert.equal(tipOf({ ...p, w: pro([NEW], "aide") }), "", "personne n'est arrivé : personne à aider");
  assert.equal(tipOf({ ...p, code: true, w: pro([HERE], "aide") }), "code");
  assert.equal(tipOf({ ...p, push: true, w: pro([HERE], "aide") }), "notif");
  assert.equal(tipOf({ ...p, w: pro([HERE], "aide"), quiet: k => k === "ia" }), "", "déjà répondu, ou « Plus tard »");
  for (const chosen of ["saisies", "saisies_questions"]) assert.equal(tipOf({ ...p, w: pro([HERE], chosen) }), "", "il a choisi dans Ma façon de coacher");
});

test("élève : l'icône, une fois les questions de départ passées ; jamais le code de secours", () => {
  const p = { ns: "suivi", code: true, quiet: never };
  assert.equal(tipOf({ ...p, way: "iphone", w: suivi({ code: "A", sentAt: 1 }) }), "");
  assert.equal(tipOf({ ...p, way: "android", w: suivi({ code: "A", sentAt: 1, joinedAt: 2 }) }), "icone");
  assert.equal(tipOf({ ...p, way: "deja", w: suivi({ code: "A", sentAt: 1, joinedAt: 2 }) }), "");
  const over = suivi({ code: "A", sentAt: 1, joinedAt: 2 });
  over.clients[0].status = "termine";
  assert.equal(tipOf({ ...p, push: true, way: "android", w: over }), "", "suivi terminé : plus rien à conseiller");
});

test("« Plus tard » : le conseil se tait, l'autre peut parler, et il revient", t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 11, 25, 9) });
  hush("icone", 7);
  assert.equal(hushed("icone"), true);
  assert.equal(hushed("code"), false);
  assert.equal(tipOf({ ns: "pro", way: "iphone", w: pro([HERE]), code: true, quiet: hushed }), "code");
  hush("icone", 3); // vu entre-temps : jamais plus tôt que prévu
  t.mock.timers.setTime(Date.UTC(2026, 11, 30, 9));
  assert.equal(hushed("icone"), true);
  t.mock.timers.setTime(Date.UTC(2027, 0, 2, 9));
  assert.equal(hushed("icone"), false);
  kept.set("elan1.plus-tard", "{illisible");
  assert.equal(hushed("icone"), false);
});

test("rouvrir l'app ramène chez soi : le vrai espace d'abord, la démo du coach jamais", () => {
  const none = { pro: false, suivi: false, demo: false, solo: false, link: null }, link = { student: "Nadia", coach: "Léa" };
  assert.equal(resumeTo(none, ""), "");
  assert.equal(resumeTo({ ...none, demo: true }, "coach"), "", "une démo vue une fois ne se rouvre pas toute seule");
  assert.equal(resumeTo({ ...none, pro: true }, ""), "/pro");
  assert.equal(resumeTo({ ...none, suivi: true, demo: true }, "coach"), "/suivi");
  assert.equal(resumeTo({ ...none, pro: true, suivi: true }, "suivi"), "/suivi", "les deux ici : le dernier ouvert");
  assert.equal(resumeTo({ ...none, pro: true, suivi: true }, "pro"), "/pro");
  assert.equal(resumeTo({ ...none, pro: true, solo: true }, "solo"), "/solo");
  assert.equal(resumeTo({ ...none, suivi: true }, "solo"), "/suivi", "l'espace solo n'est plus là");
  assert.equal(resumeTo({ ...none, demo: true, link }, "eleve"), "/eleve");
  assert.equal(resumeTo({ ...none, demo: true, link }, "coach"), "");
});

test("l'accueil nomme les vrais espaces de cet appareil, et oublie ceux qui sont partis", () => {
  assert.deepEqual(realHints(), {});
  noteReal("pro", { name: "Léa" });
  noteReal("suivi", { name: "Nadia", coach: "Karim" });
  assert.deepEqual(realHints(), { pro: { name: "Léa" }, suivi: { name: "Nadia", coach: "Karim" } });
  noteReal("pro", null);
  assert.deepEqual(realHints(), { suivi: { name: "Nadia", coach: "Karim" } });
  kept.set("elan1.espaces", "[1,2");
  assert.deepEqual(realHints(), {});
});
