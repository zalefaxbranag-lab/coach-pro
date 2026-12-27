// IA — client du relais (src/ai/relay.js) : ne rejette jamais, erreurs en français, aucun appel réseau inutile.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { callAI, findProduct, aiAvailable, resetAIAvailability, PRODUCT_DOWN, ERROR_MESSAGES, AI_LIMITS, AI_FNS, AI_TIMEOUTS, SLOW_MESSAGE, SLOW_IMPORT_MESSAGE, ABORT_MESSAGE, UNREACHABLE_MESSAGE } from "../../src/ai/relay.js";
import { RELAY_URL, FLAGS } from "../../src/config.js";
import { checkVocabulary } from "../../src/ai/safety.js";

const realFetch = globalThis.fetch;
const navDesc = Object.getOwnPropertyDescriptor(globalThis, "navigator");
/** @type {{ url:string, init:any }[]} */
let calls = [];
/** @param {(url:string, init:any) => any} impl */
function stubFetch(impl) {
  globalThis.fetch = /** @type {any} */ (async (/** @type {any} */ url, /** @type {any} */ init) => {
    calls.push({ url: String(url), init });
    return impl(String(url), init);
  });
}
/** @param {number} status @param {unknown} body */
const reply = (status, body) => () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
/** Requête qui ne répond jamais, sauf annulation. */
const hang = (/** @type {string} */ _url, /** @type {any} */ init) =>
  new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(new DOMException("annulé", "AbortError"))));
/** @param {boolean} on */
const setOnline = on => Object.defineProperty(globalThis, "navigator", { value: { onLine: on }, configurable: true, writable: true });
const ok = (/** @type {unknown} */ result) => reply(200, { ok: true, result });
const DICTEE = { text: "squat 4x8 à 60", ctx: { firstName: "Julie" } };

beforeEach(() => {
  calls = [];
  resetAIAvailability();
  FLAGS.ai = true;
  setOnline(true);
});
afterEach(() => {
  globalThis.fetch = realFetch;
  if (navDesc) Object.defineProperty(globalThis, "navigator", navDesc);
  FLAGS.ai = true;
  resetAIAvailability();
});

test("envoi : POST JSON { fn, input, v:1 } au relais, sans cookies, annulable", async () => {
  stubFetch(ok({ actions: [{ type: "poids", kg: 72 }], reply: "C'est noté.", extra: "ignoré" }));
  const r = await callAI("dictee", DICTEE);
  assert.deepEqual(r, { ok: true, result: { actions: [{ type: "poids", kg: 72 }], reply: "C'est noté." } });
  assert.equal(calls.length, 1);
  const { url, init } = calls[0];
  assert.equal(url, RELAY_URL);
  assert.equal(init.method, "POST");
  assert.deepEqual(init.headers, { "content-type": "application/json" });
  assert.deepEqual(JSON.parse(init.body), { fn: "dictee", input: DICTEE, v: 1 });
  assert.equal(init.credentials, "omit");
  assert.ok(init.signal instanceof AbortSignal);
});

test("résultat vérifié selon la fonction ; forme inattendue → upstream", async () => {
  const cases = [
    ["question", { reply: "Oui, garde le même rythme.", toCoach: false }, { reply: "Oui, garde le même rythme.", toCoach: false }],
    ["question", { reply: "Oui" }, null],
    ["question", { reply: "  ", toCoach: true }, null],
    ["brouillon", { text: "Bravo Julie !" }, { text: "Bravo Julie !" }],
    ["brouillon", { text: "" }, null],
    ["resume_bilan", { text: "Trois phrases." }, { text: "Trois phrases." }],
    ["resume_bilan", "texte", null],
    ["import", { program: { id: "prg-imp-1", sessions: [] }, lines: ["a", 3], unmapped: [] }, { program: { id: "prg-imp-1", sessions: [] }, lines: ["a"], unmapped: [] }],
    ["import", { program: null, lines: [], unmapped: [] }, null],
    ["dictee", { actions: "aucune", reply: "x" }, null],
    ["dictee", { danger: true, kind: "malaise" }, { danger: true, kind: "malaise" }],
    ["dictee", { danger: true, kind: "bizarre" }, { danger: true, kind: "autre" }],
  ];
  const inputs = {
    question: { text: "Je peux faire mon footing demain ?" }, brouillon: { intent: "feliciter", ctx: {} }, resume_bilan: { metrics: {}, answers: {} },
    import: { kind: "texte", data: "Squat 4x8" }, dictee: DICTEE,
  };
  for (const [fn, result, want] of cases) {
    stubFetch(ok(result));
    const r = await callAI(/** @type {string} */ (fn), inputs[/** @type {keyof typeof inputs} */ (fn)]);
    if (want) assert.deepEqual(r, { ok: true, result: want }, `${fn} ${JSON.stringify(result)}`);
    else assert.deepEqual(r, { ok: false, error: { code: "upstream", message: ERROR_MESSAGES.upstream } }, `${fn} ${JSON.stringify(result)}`);
  }
  stubFetch(reply(500, { ok: true, result: { text: "x" } }));
  assert.equal((await callAI("brouillon", inputs.brouillon)).ok, false, "un succès avec un statut d'erreur n'est pas cru");
});

test("signal grave : détecté avant tout réseau, même IA coupée ou hors ligne", async () => {
  stubFetch(ok({ actions: [], reply: "" }));
  assert.deepEqual(await callAI("dictee", { text: "squat puis douleur dans la poitrine", ctx: {} }), { ok: true, result: { danger: true, kind: "coeur" } });
  assert.deepEqual(await callAI("question", { text: "j'ai envie d'en finir" }), { ok: true, result: { danger: true, kind: "idees_noires" } });
  assert.deepEqual(await callAI("brouillon", { intent: "repondre", ctx: { lastMessages: [{ from: "eleve", text: "j'ai fait un malaise" }] } }), { ok: true, result: { danger: true, kind: "malaise" } });
  assert.deepEqual(await callAI("resume_bilan", { metrics: {}, answers: { hard: "je suffoque la nuit" } }), { ok: true, result: { danger: true, kind: "respiration" } });
  FLAGS.ai = false;
  setOnline(false);
  assert.deepEqual(await callAI("dictee", { text: "malaise hier", ctx: {} }), { ok: true, result: { danger: true, kind: "malaise" } });
  assert.equal(calls.length, 0);
});

test("fonction inconnue, IA coupée, hors ligne : réponse immédiate, sans réseau", async () => {
  stubFetch(ok({ text: "x" }));
  assert.deepEqual(await callAI("autre", {}), { ok: false, error: { code: "bad_request", message: "Fonction d'IA inconnue." } });
  assert.deepEqual(await callAI(/** @type {any} */ (null), {}), { ok: false, error: { code: "bad_request", message: "Fonction d'IA inconnue." } });
  FLAGS.ai = false;
  assert.equal(aiAvailable(), false);
  assert.deepEqual(await callAI("dictee", DICTEE), { ok: false, error: { code: "not_configured", message: ERROR_MESSAGES.not_configured } });
  FLAGS.ai = true;
  setOnline(false);
  assert.equal(aiAvailable(), false);
  assert.deepEqual(await callAI("dictee", DICTEE), { ok: false, error: { code: "offline", message: "Pas de connexion. L'IA reviendra quand tu seras en ligne." } });
  setOnline(true);
  assert.equal(aiAvailable(), true);
  assert.equal(calls.length, 0);
});

test("tailles contrôlées avant l'envoi, avec les limites et messages du relais", async () => {
  stubFetch(ok({ actions: [], reply: "" }));
  const long = (/** @type {number} */ n) => "a".repeat(n);
  const tooLong = (/** @type {string} */ n) => ({ ok: false, error: { code: "too_large", message: `Ce texte est trop long (${n} caractères au plus).` } });
  assert.deepEqual(await callAI("dictee", { text: long(2001), ctx: {} }), tooLong("2\u202f000"));
  assert.deepEqual(await callAI("question", { text: long(1501) }), tooLong("1\u202f500"));
  assert.deepEqual(await callAI("import", { kind: "texte", data: long(40001) }), tooLong("40\u202f000"));
  /** Base64 qui décode exactement `bytes` octets. @param {number} bytes */
  const b64 = bytes => "A".repeat(Math.floor(bytes / 3) * 4) + ["", "AA==", "AAA="][bytes % 3];
  assert.deepEqual(await callAI("import", { kind: "pdf", data: b64(8 * 1024 * 1024 + 1) }), { ok: false, error: { code: "too_large", message: "Ce PDF est trop lourd (8 Mo au plus)." } });
  assert.deepEqual(await callAI("import", { kind: "image", data: `data:image/jpeg;base64,${b64(5 * 1024 * 1024 + 1)}` }), { ok: false, error: { code: "too_large", message: "Cette image est trop lourde (5 Mo au plus)." } });
  assert.deepEqual(await callAI("dictee", { text: "  \n ", ctx: {} }), { ok: false, error: { code: "bad_request", message: "Texte vide." } });
  assert.deepEqual(await callAI("question", {}), { ok: false, error: { code: "bad_request", message: "Question manquante." } });
  assert.deepEqual(await callAI("import", { kind: "heic", data: "x" }), { ok: false, error: { code: "bad_request", message: "Type de document inconnu." } });
  assert.deepEqual(await callAI("brouillon", null), { ok: false, error: { code: "bad_request", message: "Données manquantes." } });
  assert.equal(calls.length, 0);
  await callAI("dictee", { text: `${long(1990)}\r\n\r\n\r\n\r\n`, ctx: {} });
  await callAI("import", { kind: "pdf", data: b64(8 * 1024 * 1024) });
  assert.equal(calls.length, 2, "à la limite exacte : envoyé (les blancs de fin ne comptent pas)");
  assert.deepEqual(AI_LIMITS, { dicteeText: 2000, questionText: 1500, importText: 40000, pdfBytes: 8 * 1024 * 1024, imageBytes: 5 * 1024 * 1024, repasText: 600, repasBytes: 2 * 1024 * 1024 });
});

test("repas : aliments complets seulement, une question à deux réponses au moins, « rien » sinon", async () => {
  const riz = { name: "Riz blanc cuit", g: 180, kcal: 234, protein: 4.9, carbs: 50.4, fat: 0.5, group: "feculent" };
  const huile = { name: "Huile d'olive", g: 10, kcal: 90, protein: 0, carbs: 0, fat: 10 };
  stubFetch(ok({ kind: "repas", label: "Riz", foods: [riz, { name: "Bizarre", g: "beaucoup" }, { ...riz, kcal: -4 }], sure: "haute", ask: { question: "Avec de l'huile ?", options: [{ label: "Non" }, { label: "Oui", add: huile }, { label: " " }] }, look: "secret" }));
  assert.deepEqual(await callAI("repas", { data: "AAAA", text: "" }), { ok: true, result: { kind: "repas", label: "Riz", foods: [riz], sure: "haute", ask: { question: "Avec de l'huile ?", options: [{ label: "Non" }, { label: "Oui", add: huile }] } } });
  stubFetch(ok({ kind: "rien", label: "", foods: [], sure: "basse" }));
  assert.deepEqual(await callAI("repas", { data: "AAAA" }), { ok: true, result: { kind: "rien", label: "", foods: [], sure: "basse" } });
  stubFetch(ok({ foods: [riz] }));
  assert.equal((await callAI("repas", { text: "du riz" })).ok, false, "réponse sans « kind » : refusée");
  calls = [];
  assert.deepEqual(await callAI("repas", { text: "  " }), { ok: false, error: { code: "bad_request", message: "Photo ou texte manquant." } });
  assert.equal((await callAI("repas", { text: "une salade puis je me suis fait vomir" })).result.danger, true);
  assert.equal(calls.length, 0, "ni un repas vide, ni un signe grave ne partent");
});

const LABEL = { kind: "etiquette", name: " Far  breton ", unit: "g", per: "100", values: { kcal: 219, protein: 5, carbs: 35.7, fat: 5.8 }, portion: 100, piece: "1 part", net: 500, sure: true, doubt: [] };
test("regard : étiquette, balance, plat ou rien ; des nombres bornés, jamais « sûr » avec un trou", async () => {
  const look = async (/** @type {unknown} */ r) => { stubFetch(ok(r)); return callAI("regard", { data: "QUJD", mediaType: "image/jpeg" }); };
  assert.deepEqual((await look({ ...LABEL, extra: 1 })).result, { ...LABEL, name: "Far breton" });
  assert.equal(JSON.parse(calls[0].init.body).fn, "regard");
  // Un chiffre qui manque ou qui sort des bornes n'est ni inventé ni « sûr » : il est à lire sur le paquet.
  const hole = (await look({ ...LABEL, values: { ...LABEL.values, kcal: 2190, fat: null }, net: 0, portion: -3, piece: "" })).result;
  assert.deepEqual([hole.sure, hole.doubt, hole.values.kcal, hole.values.fat, hole.net, hole.portion, "piece" in hole], [false, ["kcal", "fat"], null, null, null, null, false]);
  const served = (await look({ ...LABEL, per: "portion", values: { kcal: 1200, protein: 40, carbs: 130, fat: 55 }, portion: null, unit: "ml", twin: true, doubt: ["fat", "sel"] })).result;
  assert.deepEqual([served.per, served.values.kcal, served.sure, served.unit, served.twin, served.doubt], ["portion", 1200, false, "ml", true, ["fat"]]);
  assert.deepEqual((await look({ kind: "balance", g: 152, unit: "g", name: "Riz", sure: true })).result, { kind: "balance", g: 152, unit: "g", name: "Riz", sure: true });
  for (const kind of ["repas", "rien"]) assert.deepEqual((await look({ kind, autre: 1 })).result, { kind });
  for (const bad of [{ kind: "balance", g: 0 }, { kind: "etiquette" }, { kind: "chat" }]) assert.equal((await look(bad)).ok, false);
  assert.equal((await callAI("regard", {})).error?.message, "Photo manquante.");
  assert.equal((await callAI("regard", { data: "A".repeat(3 * 1024 * 1024) })).error?.code, "too_large");
});

test("code-barres : la fiche publique, même IA coupée ; une panne dit quoi faire, et ne coupe pas l'IA", async () => {
  FLAGS.ai = false;
  const sheet = { found: true, code: "3017620422003", name: "Pâte à tartiner", brand: "Marque", unit: "g", values: { kcal: 539, protein: 6.3, carbs: 57.5, fat: 30.9 }, portion: 15, net: 400, holds: true };
  stubFetch(ok(sheet));
  const { code, ...rest } = sheet;
  assert.deepEqual(await findProduct(code), { ok: true, result: rest });
  assert.deepEqual(JSON.parse(calls[0].init.body), { fn: "produit", input: { code }, v: 1 });
  stubFetch(ok({ found: false, code }));
  assert.deepEqual((await findProduct(code)).result, { found: false });
  stubFetch(ok({ ...sheet, values: { ...sheet.values, fat: null } }));
  assert.equal((await findProduct(code)).result.holds, false, "une fiche à trous ne se tient pas");
  FLAGS.ai = true;
  for (const [status, err] of /** @type {[number, string][]} */ ([[503, "not_configured"], [502, "upstream"], [429, "rate_limited"]])) {
    stubFetch(reply(status, { ok: false, error: { code: err, message: "x" } }));
    assert.deepEqual((await findProduct(code)).error, { code: "upstream", message: PRODUCT_DOWN }, err);
  }
  assert.equal(aiAvailable(), true, "la base des produits en panne ne rend pas l'IA indisponible");
  stubFetch(reply(400, { ok: false, error: { code: "bad_request", message: "Code-barres illisible." } }));
  assert.equal((await findProduct("123")).error?.message, "Code-barres illisible.");
  stubFetch(hang);
  assert.deepEqual((await findProduct(code, { timeoutMs: 5 })).error, { code: "upstream", message: PRODUCT_DOWN });
  setOnline(false);
  assert.equal((await findProduct(code)).error?.code, "offline");
});

test("erreurs du relais : code et message transmis ; inconnu ou trop long → défaut", async () => {
  stubFetch(reply(429, { ok: false, error: { code: "rate_limited", message: "Beaucoup de demandes. Réessaie dans 3 min." } }));
  assert.deepEqual(await callAI("dictee", DICTEE), { ok: false, error: { code: "rate_limited", message: "Beaucoup de demandes. Réessaie dans 3 min." } });
  stubFetch(reply(422, { ok: false, error: { code: "refused" } }));
  assert.deepEqual(await callAI("dictee", DICTEE), { ok: false, error: { code: "refused", message: ERROR_MESSAGES.refused } });
  stubFetch(reply(502, { ok: false, error: { code: "offline", message: "x".repeat(301) } }));
  assert.deepEqual(await callAI("dictee", DICTEE), { ok: false, error: { code: "upstream", message: ERROR_MESSAGES.upstream } });
  stubFetch(reply(413, { ok: false, error: { code: "énorme", message: "Ce fichier est trop lourd pour l'IA (8 Mo au plus)." } }));
  assert.deepEqual(await callAI("dictee", DICTEE), { ok: false, error: { code: "too_large", message: "Ce fichier est trop lourd pour l'IA (8 Mo au plus)." } });
  stubFetch(reply(400, { ok: false, error: "illisible" }));
  assert.deepEqual(await callAI("dictee", DICTEE), { ok: false, error: { code: "bad_request", message: ERROR_MESSAGES.bad_request } });
});

test("réponse illisible : code d'après le statut HTTP", async () => {
  const cases = [[404, "not_configured"], [401, "not_configured"], [413, "too_large"], [429, "rate_limited"], [502, "upstream"], [503, "upstream"], [546, "upstream"], [200, "upstream"]];
  for (const [status, code] of cases) {
    resetAIAvailability();
    stubFetch(reply(/** @type {number} */ (status), "<html>erreur</html>"));
    assert.deepEqual(await callAI("question", { text: "Une question ?" }), { ok: false, error: { code, message: ERROR_MESSAGES[/** @type {keyof typeof ERROR_MESSAGES} */ (code)] } }, String(status));
  }
  stubFetch(reply(504, "Gateway Timeout"));
  assert.deepEqual(await callAI("question", { text: "Une question ?" }), { ok: false, error: { code: "upstream", message: SLOW_MESSAGE } });
  stubFetch(reply(200, { code: "NOT_FOUND" }));
  assert.equal((await callAI("question", { text: "Une question ?" })).error?.code, "upstream");
});

test("not_configured : l'IA reste indisponible 10 minutes, sans nouvel appel", async () => {
  stubFetch(reply(503, { ok: false, error: { code: "not_configured", message: "L'assistant IA n'est pas disponible pour le moment." } }));
  assert.equal((await callAI("dictee", DICTEE)).error?.code, "not_configured");
  assert.equal(aiAvailable(), false);
  assert.equal(aiAvailable(Date.now() + 10 * 60 * 1000 + 5), true, "oublié après 10 minutes");
  assert.equal((await callAI("dictee", DICTEE)).error?.code, "not_configured");
  assert.equal(calls.length, 1, "pas de second appel pendant 10 minutes");
  resetAIAvailability();
  assert.equal(aiAvailable(), true);
  stubFetch(ok({ actions: [], reply: "" }));
  assert.equal((await callAI("dictee", DICTEE)).ok, true);
});

test("réseau coupé → offline ; délai dépassé → message dédié ; jamais d'exception", async () => {
  // Téléphone en ligne, relais injoignable : pas de « Pas de connexion » mensonger.
  stubFetch(() => Promise.reject(new TypeError("Failed to fetch")));
  assert.deepEqual(await callAI("dictee", DICTEE), { ok: false, error: { code: "offline", message: UNREACHABLE_MESSAGE } });
  assert.equal(UNREACHABLE_MESSAGE, "L'IA n'est pas joignable pour l'instant.");
  // La connexion tombe pendant l'appel (navigateur hors ligne) : « Pas de connexion ».
  stubFetch(() => { setOnline(false); return Promise.reject(new TypeError("Failed to fetch")); });
  assert.deepEqual(await callAI("question", { text: "Une question ?" }), { ok: false, error: { code: "offline", message: ERROR_MESSAGES.offline } });
  setOnline(true);
  stubFetch(hang);
  assert.deepEqual(await callAI("dictee", DICTEE, { timeoutMs: 20 }), { ok: false, error: { code: "upstream", message: SLOW_MESSAGE } });
  stubFetch(() => ({ status: 200, ok: true, text: async () => { throw new Error("flux coupé"); } }));
  assert.deepEqual(await callAI("dictee", DICTEE), { ok: false, error: { code: "offline", message: UNREACHABLE_MESSAGE } });
  globalThis.fetch = /** @type {any} */ (() => { throw new Error("synchrone"); });
  assert.equal((await callAI("dictee", DICTEE)).ok, false);
  const cyclic = /** @type {any} */ ({ metrics: {}, answers: {} });
  cyclic.metrics.self = cyclic;
  assert.deepEqual(await callAI("resume_bilan", cyclic), { ok: false, error: { code: "bad_request", message: "Données illisibles." } });
  stubFetch(ok({ text: "x" }));
  assert.equal((await callAI("brouillon", { intent: "relancer", ctx: {} }, /** @type {any} */ ("options"))).ok, true);
});

test("annulation : aborted:true, rien à afficher", async () => {
  stubFetch(hang);
  const before = new AbortController();
  before.abort();
  assert.deepEqual(await callAI("dictee", DICTEE, { signal: before.signal }), { ok: false, error: { code: "upstream", message: ABORT_MESSAGE, aborted: true } });
  assert.equal(calls.length, 0);
  const during = new AbortController();
  const p = callAI("import", { kind: "texte", data: "Squat 4x8" }, { signal: during.signal });
  setTimeout(() => during.abort(), 5);
  assert.deepEqual(await p, { ok: false, error: { code: "upstream", message: ABORT_MESSAGE, aborted: true } });
});

test("délais par défaut : 30 s, et 120 s pour l'import", async t => {
  assert.deepEqual(AI_TIMEOUTS, { import: 150_000, other: 30_000 });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  stubFetch(hang);
  const flush = () => new Promise(r => setImmediate(r));
  for (const [fn, input, ms] of [["question", { text: "Une question ?" }, 30_000], ["import", { kind: "texte", data: "Squat 4x8" }, 150_000]]) {
    let done = null;
    const p = callAI(/** @type {string} */ (fn), input).then(r => (done = r));
    await flush();
    t.mock.timers.tick(/** @type {number} */ (ms) - 1);
    await flush();
    assert.equal(done, null, `${fn} : pas encore expiré`);
    t.mock.timers.tick(1);
    await p;
    assert.deepEqual(done, { ok: false, error: { code: "upstream", message: fn === "import" ? SLOW_IMPORT_MESSAGE : SLOW_MESSAGE } }, fn);
  }
});

test("constantes publiques", () => {
  assert.deepEqual([...AI_FNS], ["import", "dictee", "question", "brouillon", "resume_bilan", "repas", "regard"]);
  assert.deepEqual(Object.keys(ERROR_MESSAGES).sort(), ["bad_request", "not_configured", "offline", "rate_limited", "refused", "too_large", "upstream"]);
  for (const m of [...Object.values(ERROR_MESSAGES), SLOW_MESSAGE, SLOW_IMPORT_MESSAGE, ABORT_MESSAGE, UNREACHABLE_MESSAGE, PRODUCT_DOWN]) assert.ok(checkVocabulary(m).ok, m);
  assert.match(ERROR_MESSAGES.offline, /^Pas de connexion/);
  assert.ok(Object.isFrozen(ERROR_MESSAGES) && Object.isFrozen(AI_LIMITS));
});
