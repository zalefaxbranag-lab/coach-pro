// Passage du suivi de Safari à l'app de l'écran d'accueil (iPhone, src/views/shared/transfer.js) : le texte copié se
// relit à l'identique et ramène l'élève arrivé par un lien (avec son coach), le solo ou la démo du coach ; ce qui est
// coupé, abîmé ou étranger est refusé avec quoi faire ; le lien d'invitation du coach est reconnu, même au milieu de
// son message.
import { test } from "node:test";
import assert from "node:assert/strict";
import { tsAt } from "../../src/lib/dates.js";
import { repair, emptyWorld } from "../../src/lib/store.js";
import { decodeInvite, inviteWorld, inviteLink } from "../../src/views/shared/invite-link.js";
import { simulate } from "../../src/demo/simulate.js";
import { DEMO_SEED, LS_PREFIX } from "../../src/config.js";
import { encodeTransfer, readPasted, checkTransfer, linkOf, whoOf, localSettings, TRANSFER_FORMAT, HEAD, HEAD_RAW } from "../../src/views/shared/transfer.js";

const NOW = tsAt("2026-12-20", 10, 0, "Europe/Paris");
const HERE = { origin: "https://exemple.test", pathname: "/coach-pro/" };
const INV = /** @type {any} */ (decodeInvite({ v: "2", c: "Steeve", n: "Durand", p: "Nadia" }));

/** Monde de l'élève arrivé par le lien de Steeve, tel que le store le range. */
const linkWorld = () => repair(/** @type {any} */ (inviteWorld(INV, NOW)), "demo");
/** @param {any} worlds @param {Record<string, string>} [kv] */
const transferOf = (worlds, kv = {}) => ({ format: TRANSFER_FORMAT, v: /** @type {1} */ (1), at: new Date(NOW).toISOString(), worlds, kv });

test("le suivi copié se relit à l'identique et ramène Nadia, suivie par Steeve, dans son app", async () => {
  const w = linkWorld();
  const kv = { [`${LS_PREFIX}theme`]: "sombre", [`${LS_PREFIX}last-space`]: "eleve", [`${LS_PREFIX}text-size`]: "grande" };
  const text = await encodeTransfer(transferOf({ demo: w }, kv));
  assert.ok(text.startsWith(HEAD), "texte compressé");
  assert.ok(text.length < 800_000, `texte trop long pour le presse-papiers : ${text.length} caractères`);
  const r = await readPasted(text, HERE);
  assert.equal(r.kind, "suivi");
  if (r.kind !== "suivi") return;
  assert.deepEqual({ ns: r.who.ns, path: r.who.path, first: r.who.first, coach: r.who.coach, media: r.who.media }, { ns: "demo", path: "/eleve", first: "Nadia", coach: "Steeve", media: 0 });
  assert.equal(JSON.stringify(r.transfer.worlds.demo), JSON.stringify(w), "le monde revient tel quel");
  assert.deepEqual(r.transfer.kv, kv);
  // Collé avec des retours à la ligne, des espaces autour ou une phrase avant : toujours lisible.
  const wrapped = `Mon suivi :\n${text.slice(0, HEAD.length)}${text.slice(HEAD.length).replace(/(.{76})/g, "$1\n")}  \n`;
  const again = await readPasted(wrapped, HERE);
  assert.equal(again.kind, "suivi");
});

test("suivi coupé en route, abîmé ou étranger : refusé, avec quoi faire, rien n'est rangé", async () => {
  const text = await encodeTransfer(transferOf({ demo: linkWorld() }));
  const cut = await readPasted(text.slice(0, Math.floor(text.length / 2)), HERE);
  assert.equal(cut.kind, "rien");
  assert.match(/** @type {any} */ (cut).why, /coupé en route.*Copier mon suivi/);
  assert.match(/** @type {any} */ (await readPasted(`${HEAD}pas@du#base64`, HERE)).why, /coupé en route/);
  assert.match(/** @type {any} */ (checkTransfer({ format: "autre", v: 1, worlds: {}, kv: {} })).why, /ne vient pas de «\u00a0Copier mon suivi\u00a0»/);
  const bad = checkTransfer(transferOf({ demo: { ...linkWorld(), ns: "solo" } }));
  assert.match(/** @type {any} */ (bad).why, /abîmé/);
  assert.match(/** @type {any} */ (checkTransfer(transferOf({}))).why, /vide/);
  assert.match(/** @type {any} */ (await readPasted("", HERE)).why, /Rien à coller/);
  assert.match(/** @type {any} */ (await readPasted("bonjour", HERE)).why, /ni ton suivi ni le lien de ton coach/);
});

test("navigateur sans compression : le texte en clair se relit aussi", async () => {
  const w = linkWorld();
  const r = await readPasted(HEAD_RAW + JSON.stringify(transferOf({ demo: w })), HERE);
  assert.equal(r.kind, "suivi");
});

test("réglages : ceux de l'app passent (inscription en cours comprise), pas ceux propres au téléphone ni ceux d'autres apps", () => {
  const raw = { [`${LS_PREFIX}theme`]: "clair", [`${LS_PREFIX}tabs`]: "{}", [`${LS_PREFIX}join-draft`]: "{}", [`${LS_PREFIX}persist-at`]: "1", "coach-v15.plan": "x" };
  const kept = { [`${LS_PREFIX}theme`]: "clair", [`${LS_PREFIX}join-draft`]: "{}" };
  const r = checkTransfer(transferOf({ demo: linkWorld() }, raw));
  assert.equal(r.kind, "suivi");
  if (r.kind === "suivi") assert.deepEqual(r.transfer.kv, kept);
  const keys = Object.keys(raw);
  const ls = /** @type {any} */ ({ length: keys.length, key: (/** @type {number} */ i) => keys[i], getItem: (/** @type {string} */ k) => raw[k] });
  assert.deepEqual(localSettings(ls), kept);
  assert.deepEqual(localSettings(null), {});
});

test("qui revient : le solo, l'élève du lien (ou le solo s'il était ouvert en dernier), la démo du coach ; photos comptées", () => {
  const solo = { ...emptyWorld("solo"), clients: [{ id: "moi", firstName: "Marc" }], me: { clientId: "moi" },
    days: { moi: { "2026-12-19": { date: "2026-12-19", sessions: [], photo: { blobId: "b-1" } }, "2026-12-20": { date: "2026-12-20", sessions: [] } } } };
  const s = whoOf(transferOf({ solo: repair(solo, "solo") }));
  assert.deepEqual(s, { ns: "solo", path: "/solo", first: "Marc", coach: "", days: 2, media: 1 });
  const both = transferOf({ demo: linkWorld(), solo: repair(solo, "solo") });
  assert.equal(whoOf(both).path, "/eleve");
  assert.equal(whoOf({ ...both, kv: { [`${LS_PREFIX}last-space`]: "solo" } }).path, "/solo");
  const demo = repair({ ...simulate({ seed: DEMO_SEED, now: NOW, coachName: "Léa Martin" }), me: { clientId: "julie" } }, "demo");
  const c = whoOf(transferOf({ demo }));
  assert.deepEqual({ path: c.path, first: c.first, coach: c.coach }, { path: "/coach", first: "Léa", coach: "" });
});

test("lien du coach : reconnu dans son message, refusé s'il mène ailleurs ou n'invite personne", async () => {
  const url = inviteLink(INV, "https://exemple.test/coach-pro/");
  const r = await readPasted(`Salut Nadia ! Voici ton lien pour l'app : ${url} À bientôt.`, HERE);
  assert.deepEqual(r, { kind: "lien", url, coach: "Steeve" });
  assert.equal(linkOf(`${url}.`, HERE).kind, "lien", "point final de la phrase ignoré");
  assert.equal(linkOf(url.replace("/coach-pro/", "/coach-pro/index.html"), HERE).kind, "lien");
  assert.match(/** @type {any} */ (linkOf(url.replace("exemple.test", "ailleurs.test"), HERE)).why, /ne mène pas à Élan/);
  assert.match(/** @type {any} */ (linkOf("https://exemple.test/coach-pro/#/coach", HERE)).why, /pas un lien d'invitation/);
});
