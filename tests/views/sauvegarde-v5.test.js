// @ts-check
// Sauvegarde, exports et passage de Safari à l'icône AVEC les photos et les notes vocales (VE-08) : un seul fichier, relu
// ligne par ligne ; une sauvegarde d'avant se relit toujours ; après restauration, chaque photo s'ouvre.
import { test, before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { fakeIndexedDB } from "../lib/fake-idb.js";
import { idbGet, idbKeys, idbSet } from "../../src/lib/idb.js";
import { emptyWorld, repair } from "../../src/lib/store.js";
import { tsAt } from "../../src/lib/dates.js";
import { HEALTH_IDS } from "../../src/domain/health.js";
import { buildSoloWorld } from "../../src/views/student/onboarding-solo.js";
import { backupFile, documentFile, exportFile, myDataHtml, soloBackup, validateSoloBackup } from "../../src/views/student/settings-data.js";
import { backupLine, ownCounts } from "../../src/views/student/settings-files.js";
import {
  BackupError, backupMark, buildFile, countMedia, dropFiles, linesOf, mediaOf, mediaText, openBackup, pickMedia, restoreFiles, sizeText, tidyFiles,
  withoutPhotos, yourMedia,
} from "../../src/views/shared/backup-file.js";
import { applyTransfer, makeTransfer, readFile, transferFile } from "../../src/views/shared/transfer.js";

const TZ = "Europe/Paris";
const NOW = tsAt("2026-12-21", 10, 0, TZ);
const T = { timeout: 15000 };
const fake = fakeIndexedDB();
const quiet = console.error;
before(() => { /** @type {any} */ (globalThis).indexedDB = fake.indexedDB; console.error = () => {}; });
after(() => { console.error = quiet; });
beforeEach(async () => { fake.faults.quota = false; for (const k of await idbKeys("blobs")) await dropFiles([k]); for (const n of ["worlds", "kv"]) fake.data.get(n)?.clear(); });

const NO = Object.fromEntries(HEALTH_IDS.map(id => [id, false]));
const base = () => /** @type {any} */ (buildSoloWorld({ firstName: "Nadia", goal: "force", level: "expert", days: 3, answers: NO, templateId: "tpl-force-5x5", timezone: TZ }, NOW));
/** Des octets reconnaissables, différents pour chaque fichier. @param {number} seed @param {number} size */
const bytes = (seed, size) => Uint8Array.from({ length: size }, (_, i) => (seed * 31 + i * 7) % 256);
/** @param {string} id @param {number} [size] @param {string} [type] @param {'solo'|'demo'} [ns] */
const put = (id, size = 900, type = "image/jpeg", ns = "solo") => idbSet("blobs", `${ns}:${id}`, new Blob([bytes(id.length + size, size)], { type }));
/** Monde solo de Nadia, avec `n` photos (la plus récente en dernier), rangées sur l'appareil. @param {number} n */
async function withPhotos(n) {
  const w = base(), me = w.clients[0].id, days = { ...w.days, [me]: { ...(w.days[me] || {}) } };
  for (let i = 1; i <= n; i++) {
    const k = `2026-12-${String(i).padStart(2, "0")}`, at = tsAt(k, 8, 0, TZ);
    days[me][k] = { date: k, sessions: [], weight: { kg: 65 - i / 10, at }, photos: [{ id: `p${i}`, blobId: `b_${i}`, at, pose: ["face", "profil", "dos"][i % 3] }] };
    await put(`b_${i}`, 800 + i);
  }
  return repair({ ...w, days }, "solo");
}
/** @param {string} id @param {'solo'|'demo'} [ns] */
const bytesOf = async (id, ns = "solo") => { const b = await idbGet("blobs", `${ns}:${id}`); return b ? [...new Uint8Array(await b.arrayBuffer())] : null; };

test("fenêtre privée de Safari : un fichier s'y range en octets, avec son type ; ceux d'avant, rangés tels quels, se lisent toujours", async () => {
  await put("b_neuf", 700, "audio/mp4");
  const raw = /** @type {any} */ (fake.data.get("blobs")).get("solo:b_neuf");
  assert.ok(!(raw instanceof Blob), "Safari refuse un fichier tel quel dans une fenêtre privée");
  assert.deepEqual([raw.file, raw.bytes.byteLength], ["audio/mp4", 700]);
  const back = await idbGet("blobs", "solo:b_neuf");
  assert.ok(back instanceof Blob && back.type === "audio/mp4" && back.size === 700, "relu comme il a été donné");
  /** @type {any} */ (fake.data.get("blobs")).set("solo:b_avant", new Blob([bytes(3, 40)], { type: "image/png" }));
  assert.equal((await idbGet("blobs", "solo:b_avant")).type, "image/png");
  assert.equal(await idbGet("blobs", "solo:b_rien"), undefined);
});

test("quels fichiers : photos de progrès, photos et vocaux du fil, réponses aux bilans ; une fois chacun, ceux de l'élève seulement", () => {
  const w = /** @type {any} */ ({ ...emptyWorld("demo"),
    days: { julie: { "2026-12-01": { date: "2026-12-01", sessions: [], photos: [{ id: "p", blobId: "b1", at: 5, pose: "face" }, { id: "vide", at: 6, pose: "dos" }] }, "2026-12-02": { date: "2026-12-02", sessions: [], ancien: { blobId: "b9" } } },
      marc: { "2026-12-01": { date: "2026-12-01", sessions: [], photos: [{ id: "p", blobId: "b2", at: 9, pose: "dos" }] } } },
    messages: [{ id: "m1", clientId: "julie", kind: "vocal", blobId: "b3", at: 20 }, { id: "m2", clientId: "marc", kind: "photo", blobId: "b4", at: 30 }, { id: "m3", clientId: "julie", kind: "texte", at: 40 }, { id: "m4", clientId: "julie", kind: "vocal", blobId: "b3", at: 50 }],
    checkins: [{ id: "c", clientId: "julie", validatedAt: 10, reply: { kind: "vocal", blobId: "b5", sec: 4 } }] });
  assert.deepEqual(mediaOf(w).map(m => m.id), ["b4", "b3", "b5", "b2", "b1", "b9"], "les plus récentes d'abord, une seule fois");
  assert.deepEqual(mediaOf(w, "julie").map(m => `${m.what} ${m.id} ${m.date} ${m.label}`.trim()), ["vocal b3", "vocal b5", "photo b1 2026-12-01 Face", "photo b9"]);
  assert.deepEqual(countMedia(mediaOf(w)), { photos: 4, vocaux: 2 });
  assert.deepEqual(mediaOf(/** @type {any} */ ({ ns: "solo" })), [], "un monde sans rien ne casse pas");
});

test("aller-retour : chaque photo revient à l'identique, dans un fichier qui reste du JSON ordinaire", T, async () => {
  const w = await withPhotos(6), steps = /** @type {string[]} */ ([]);
  const before = await Promise.all([1, 2, 3, 4, 5, 6].map(i => bytesOf(`b_${i}`)));
  const { blob, load } = await backupFile(w, NOW, (d, t) => steps.push(`${d}/${t}`));
  assert.deepEqual([load.kept.photos, load.left.photos, load.lost.photos], [6, 0, 0]);
  assert.deepEqual([steps[0], steps.at(-1)], ["0/6", "6/6"]);
  const whole = JSON.parse(await blob.text());
  assert.equal(whole.fichiers.length, 7, "six photos et la fin");
  assert.deepEqual([whole.medias.photos, whole.medias.vocaux, whole.medias.cles.length], [6, 0, 6]);
  assert.equal(/** @type {any} */ (validateSoloBackup(whole)).ok, true, "une version d'avant de l'app relit ce fichier");
  // Nouveau téléphone.
  for (const k of await idbKeys("blobs")) await dropFiles([k]);
  const b = await openBackup(blob), r = /** @type {any} */ (validateSoloBackup(b.raw));
  assert.equal(r.ok, true);
  assert.deepEqual([r.firstName, r.savedAt, r.savedMs], ["Nadia", "2026-12-21", NOW]);
  const wanted = mediaOf(r.world), done = await restoreFiles(b.files, wanted);
  assert.deepEqual([done.written.length, done.absent.length, done.cut], [6, 0, false]);
  for (let i = 1; i <= 6; i++) {
    assert.deepEqual(await bytesOf(`b_${i}`), before[i - 1]);
    assert.equal((await idbGet("blobs", `solo:b_${i}`)).type, "image/jpeg");
  }
  assert.equal(withoutPhotos(r.world, done.absent), r.world, "rien ne manque : le monde ne bouge pas");
});

test("trop lourd pour un fichier : les photos les plus récentes d'abord, les vocaux ensuite, et ce qui reste est compté", T, async () => {
  const w = await withPhotos(5), list = mediaOf(w);
  const { blob, load } = await buildFile(/** @type {any} */ (soloBackup(w, NOW)), list, () => {}, 2500);
  assert.deepEqual([load.kept.photos, load.left.photos], [3, 2]);
  assert.deepEqual(load.leftList.map(m => m.id), ["b_2", "b_1"], "les plus anciennes restent dehors");
  const raw = JSON.parse(await blob.text());
  assert.deepEqual(raw.medias.laisses, { photos: 2, vocaux: 0 });
  assert.deepEqual(raw.medias.cles, ["solo:b_5", "solo:b_4", "solo:b_3"]);
  const p = pickMedia([{ what: "vocal", size: 10 }, { what: "photo", size: 10 }, { what: "photo", size: 50 }, { what: "photo", size: 5 }], 20);
  assert.deepEqual([p.kept.map(m => `${m.what}${m.size}`), p.left.length], [["photo10", "photo5"], 2]);
  // Une photo citée mais plus sur l'appareil : comptée à part, jamais promise.
  await dropFiles(["solo:b_5"]);
  const lost = await backupFile(w, NOW);
  assert.deepEqual([lost.load.kept.photos, lost.load.lost.photos], [4, 1]);
});

test("sauvegarde d'avant (sans photo) : elle se relit, ce qui manque est compté, aucune case vide ne reste", T, async () => {
  const w = await withPhotos(4), me = w.clients[0].id;
  const old = new Blob([JSON.stringify(soloBackup(w, NOW), null, 2)], { type: "application/json" });
  // Même téléphone, photos encore là : elles restent.
  let b = await openBackup(old);
  assert.equal(b.files, null);
  let r = await restoreFiles(b.files, mediaOf(b.raw.world));
  assert.deepEqual([r.written.length, r.absent.length, r.cut], [0, 0, false]);
  // Nouveau téléphone : elles ne sont nulle part.
  for (const k of await idbKeys("blobs")) if (k !== "solo:b_2") await dropFiles([k]);
  b = await openBackup(old);
  r = await restoreFiles(b.files, mediaOf(b.raw.world));
  assert.deepEqual(r.absent.map(m => m.id), ["b_4", "b_3", "b_1"]);
  const clean = withoutPhotos(w, r.absent);
  assert.deepEqual(Object.values(clean.days[me]).flatMap(d => (d.photos || []).map(p => p.blobId)), ["b_2"]);
  assert.equal(clean.days[me]["2026-12-03"].weight?.kg, w.days[me]["2026-12-03"].weight?.kg, "la pesée du même jour reste");
  assert.ok(!("photos" in clean.days[me]["2026-12-03"]), "pas de liste vide");
});

test("fichier coupé en route : ce qui se lit est rangé et compté, et tout se reprend si on refuse", T, async () => {
  const w = await withPhotos(5), { blob } = await backupFile(w, NOW), text = await blob.text();
  for (const k of await idbKeys("blobs")) await dropFiles([k]);
  const lines = text.split("\n"), third = lines.slice(0, 4).join("\n").length;
  for (const [name, part, kept] of /** @type {[string, string, number][]} */ ([["au milieu d'une photo", text.slice(0, third + 300), 2], ["juste entre deux photos", `${lines.slice(0, 5).join("\n")}\n`, 3]])) {
    const b = await openBackup(new Blob([part])), r = await restoreFiles(b.files, mediaOf(b.raw.world));
    assert.deepEqual([r.cut, r.written.length, r.absent.length], [true, kept, 5 - kept], name);
    await dropFiles(r.written);
    assert.deepEqual(await idbKeys("blobs"), []);
  }
  await assert.rejects(openBackup(new Blob([text.slice(0, 200)])), BackupError, "l'enveloppe elle-même coupée");
  await assert.rejects(openBackup(new Blob(["coucou"])), /illisible/);
});

test("plus de place : ce qui vient d'être écrit est repris, ce qui était là reste, l'erreur remonte", T, async () => {
  const w = await withPhotos(4), { blob } = await backupFile(w, NOW);
  for (const k of await idbKeys("blobs")) await dropFiles([k]);
  await put("b_4", 804);
  await put("autre", 50);
  const b = await openBackup(blob);
  await assert.rejects(restoreFiles(b.files, mediaOf(b.raw.world), done => { fake.faults.quota = done >= 3; }), { name: "QuotaExceededError" });
  fake.faults.quota = false;
  assert.deepEqual((await idbKeys("blobs")).filter((/** @type {string} */ k) => ["solo:b_4", "solo:autre"].includes(k)).length, 2, "rien de ce qui était là n'est parti");
  await dropFiles(["solo:b_1", "solo:b_2", "solo:b_3"]);
  // La lecture du fichier casse au milieu : l'appareil retrouve exactement ce qu'il avait.
  const again = await openBackup(blob);
  async function* broken() { let n = 0; for await (const l of /** @type {AsyncGenerator<string>} */ (again.files)) { if (++n > 3) throw new Error("fichier retiré"); yield l; } }
  await assert.rejects(restoreFiles(broken(), mediaOf(w)), /fichier retiré/);
  assert.deepEqual(await idbKeys("blobs"), ["solo:autre", "solo:b_4"]);
});

test("le ménage retire ce que plus rien ne cite, dans cet espace seulement", T, async () => {
  const w = await withPhotos(2);
  await put("orpheline");
  await put("b_1", 40, "image/jpeg", "demo");
  await tidyFiles("solo", mediaOf(w));
  assert.deepEqual(await idbKeys("blobs"), ["demo:b_1", "solo:b_1", "solo:b_2"]);
});

test("un fichier bricolé ne range que des photos citées : ni SVG, ni identifiant étrange, ni fichier en trop, ni taille fausse", T, async () => {
  const w = await withPhotos(4);
  for (const k of await idbKeys("blobs")) await dropFiles([k]);
  const data = Buffer.from("bonjour").toString("base64");
  const row = (/** @type {any} */ e) => `${JSON.stringify(e)},`;
  const head = JSON.stringify(soloBackup(w, NOW)).slice(0, -1);
  const file = new Blob([`${head},\n"fichiers":[\n`, [
    row({ ns: "solo", id: "b_1", type: "image/svg+xml", octets: 7, data }),
    row({ ns: "solo", id: "../x", type: "image/jpeg", octets: 7, data }),
    row({ ns: "solo", id: "pas-citee", type: "image/jpeg", octets: 7, data }),
    row({ ns: "demo", id: "b_2", type: "image/jpeg", octets: 7, data }),
    row({ ns: "solo", id: "b_3", type: "image/jpeg", octets: 9, data }),
    row({ ns: "solo", id: "b_4", type: "image/jpeg", octets: 7, data }),
    "null]}", ""].join("\n")]);
  const b = await openBackup(file), r = await restoreFiles(b.files, mediaOf(b.raw.world));
  assert.deepEqual(r.written, ["solo:b_4"]);
  assert.deepEqual([r.absent.length, r.cut], [3, false]);
});

test("un fichier remis en forme par une autre app garde ses photos", T, async () => {
  const w = await withPhotos(3), { blob } = await backupFile(w, NOW);
  const pretty = new Blob([JSON.stringify(JSON.parse(await blob.text()), null, 2)]);
  for (const k of await idbKeys("blobs")) await dropFiles([k]);
  const b = await openBackup(pretty), r = await restoreFiles(b.files, mediaOf(b.raw.world));
  assert.deepEqual([r.written.length, r.cut], [3, false]);
});

test("lecture par morceaux : les accents coupés entre deux morceaux se relisent", T, async () => {
  const text = "éàü\nséance « d'hier »\n\nfin sans retour 🏋️";
  for (const step of [1, 2, 3, 5, 7, 1000]) {
    const out = [];
    for await (const l of linesOf(new Blob([text]), step)) out.push(l);
    assert.deepEqual(out, text.split("\n"), `morceaux de ${step} octets`);
  }
});

test("document lisible : les photos dedans, comptées ; celles qui manquent sont dites, sans promesse", T, async () => {
  const w = await withPhotos(3), me = w.clients[0].id;
  let { blob, load } = await documentFile(w, me, NOW, TZ);
  let doc = await blob.text();
  assert.equal(load.kept.photos, 3);
  assert.equal((doc.match(/<img alt="[^"]+" src="data:image\/jpeg;base64,[A-Za-z0-9+/=]+">/g) || []).length, 3);
  assert.match(doc, /3 photos : à la fin du document/);
  assert.match(doc, /<figcaption>Face, .*3 décembre/);
  assert.match(doc, /img-src data:; media-src data:"/, "les images du document, rien d'autre");
  assert.ok(!/ne sont pas dans ce document/.test(doc));
  await dropFiles(["solo:b_1", "solo:b_2"]);
  ({ blob, load } = await documentFile(w, me, NOW, TZ));
  doc = await blob.text();
  assert.equal((doc.match(/<img /g) || []).length, 1);
  assert.match(doc, /Une photo : à la fin du document/);
  assert.match(doc, /2 photos n&#39;y sont pas : plus sur ce téléphone|2 photos n'y sont pas : plus sur ce téléphone/);
  // Sans photo : ni section vide, ni phrase sur les photos.
  const plain = /** @type {string} */ (myDataHtml(base(), base().clients[0].id, NOW, TZ));
  assert.ok(!/<h2>Photos|fichiers|notes vocales/.test(plain));
  const x = JSON.parse(await (await exportFile(w, me, NOW)).blob.text());
  assert.deepEqual([x.format, x.fichiers.length, x.medias.photos], ["elan1-mes-donnees", 2, 1]);
});

test("de Safari à l'icône : la copie compte tout ce qui n'y entre pas ; le fichier ramène tout", T, async () => {
  const solo = await withPhotos(2);
  const demo = /** @type {any} */ ({ ...emptyWorld("demo"), coach: { id: "coach", firstName: "Léa", lastName: "Martin", brand: { color: "#6D5BFF" }, word: "élève", rules: {} },
    clients: [{ ...solo.clients[0], id: "nadia", firstName: "Nadia", programId: null, invite: { code: "abc", joinedAt: 1, source: "lien" } }], me: { clientId: "nadia" }, days: { nadia: {} },
    messages: [{ id: "m1", clientId: "nadia", from: "eleve", at: 5, kind: "vocal", blobId: "v1", sec: 3 }], checkins: [{ id: "c1", clientId: "nadia", week: "2026-12-14", status: "valide", validatedAt: 6, reply: { kind: "vocal", blobId: "v2", sec: 9 } }] });
  await put("v1", 300, "audio/webm;codecs=opus", "demo");
  await put("v2", 310, "audio/mp4", "demo");
  await idbSet("worlds", "solo", solo);
  await idbSet("worlds", "demo", repair(demo, "demo"));
  const copy = await makeTransfer(NOW);
  assert.deepEqual(copy.files, { photos: 2, vocaux: 2 }, "le fil et les bilans comptent aussi");
  const v1 = await bytesOf("v1", "demo");
  const { blob, load } = await transferFile(NOW);
  assert.deepEqual([load.kept.photos, load.kept.vocaux], [2, 2]);
  // L'app de l'icône, vide.
  for (const k of await idbKeys("blobs")) await dropFiles([k]);
  for (const n of ["worlds", "kv"]) fake.data.get(n)?.clear();
  const f = await readFile(blob);
  assert.equal(f.res.kind, "suivi");
  if (f.res.kind !== "suivi" || !f.files) throw new Error("suivi attendu");
  assert.deepEqual([f.files.inside, f.files.lack], [{ photos: 2, vocaux: 2 }, { photos: 0, vocaux: 0 }]);
  await applyTransfer(f.res.transfer, f.files.lines);
  assert.deepEqual((await idbKeys("blobs")), ["demo:v1", "demo:v2", "solo:b_1", "solo:b_2"]);
  assert.deepEqual(await bytesOf("v1", "demo"), v1);
  assert.equal((await idbGet("blobs", "demo:v1")).type, "audio/webm;codecs=opus");
  assert.equal((await idbGet("worlds", "solo")).clients[0].firstName, "Nadia");
  // Une sauvegarde du mode solo s'ouvre au même endroit ; un export, non.
  const s = await readFile((await backupFile(solo, NOW)).blob);
  assert.equal(s.res.kind, "suivi");
  assert.equal((await readFile((await exportFile(solo, solo.clients[0].id, NOW)).blob)).res.kind, "rien");
});

test("fichier de Safari coupé : refusé en entier, rien n'est rangé", T, async () => {
  const solo = await withPhotos(3);
  await idbSet("worlds", "solo", solo);
  const text = await (await transferFile(NOW)).blob.text();
  for (const k of await idbKeys("blobs")) await dropFiles([k]);
  fake.data.get("worlds")?.clear();
  const f = await readFile(new Blob([text.slice(0, -900)]));
  if (f.res.kind !== "suivi" || !f.files) throw new Error("suivi attendu");
  await assert.rejects(applyTransfer(f.res.transfer, f.files.lines), /incomplet/);
  assert.deepEqual([await idbKeys("blobs"), await idbKeys("worlds")], [[], []]);
});

test("ce qu'on en dit : nombres, poids, dernière sauvegarde", () => {
  assert.equal(mediaText({ photos: 10, vocaux: 2 }), "10 photos et 2 notes vocales");
  assert.equal(mediaText({ photos: 1, vocaux: 0 }), "une photo");
  assert.equal(yourMedia({ photos: 1, vocaux: 2 }), "ta photo et tes 2 notes vocales");
  assert.equal(yourMedia({ photos: 3, vocaux: 1 }), "tes 3 photos et ta note vocale");
  assert.deepEqual([sizeText(300), sizeText(320 * 1024), sizeText(8.44 * 1024 * 1024), sizeText(48 * 1024 * 1024)], ["1 Ko", "320 Ko", "8,4 Mo", "48 Mo"]);
  const own = { photos: 10, vocaux: 0 }, n = (/** @type {number} */ photos) => ({ photos, vocaux: 0, octets: 0 });
  const mark = (/** @type {number} */ k, /** @type {number} */ l, /** @type {number} */ x, at = NOW) => backupMark(at, { kept: n(k), left: n(l), lost: n(x) });
  assert.deepEqual(backupLine(null, own, "2026-12-21", TZ).next, "sauvegarde");
  assert.deepEqual(backupLine(mark(10, 0, 0), own, "2026-12-21", TZ), { text: "Dernière sauvegarde\u00a0: aujourd'hui, avec 10 photos.", more: "", next: "" });
  assert.equal(backupLine(mark(8, 0, 2), own, "2026-12-21", TZ).next, "", "deux déjà perdues : la sauvegarde ne peut pas mieux faire");
  assert.deepEqual([backupLine(mark(8, 2, 0), own, "2026-12-21", TZ).next, backupLine(mark(8, 2, 0), own, "2026-12-21", TZ).more], ["photos", "2 photos, trop lourdes, n'y sont pas."]);
  assert.equal(backupLine(mark(9, 1, 0), { photos: 9, vocaux: 1 }, "2026-12-21", TZ).more, "Une photo ou note vocale, trop lourde, n'y est pas.");
  assert.equal(backupLine(mark(8, 0, 0), own, "2026-12-21", TZ).next, "sauvegarde", "deux photos ajoutées depuis");
  assert.deepEqual(backupLine(mark(10, 0, 0), own, "2026-12-23", TZ), { text: "Dernière sauvegarde\u00a0: lundi 21 décembre, avec 10 photos.", more: "Ce que tu as noté depuis n'y est pas.", next: "sauvegarde" });
  assert.match(backupLine(backupMark(NOW, null), own, "2026-12-22", TZ).text, /sans photo\.$/);
  const w = base();
  assert.deepEqual(ownCounts(w, w.clients[0].id), { days: 0, sessions: 0, photos: 0, vocaux: 0 });
});
