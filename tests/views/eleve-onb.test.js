// @ts-check
// Élève qui débute (lot eleve-onb) : brouillon de l'accueil (ED-08), installation (ED-15), taille du texte (ED-13),
// « Effacer et recommencer » d'un élève arrivé par un lien (ED-16, ED-17), document lisible « Mon suivi » (EQ-29) et
// niveaux décrits pareil des deux côtés (EQ-30). Pur.
import { test } from "node:test";
import assert from "node:assert/strict";
import { HEALTH_IDS, UNSURE } from "../../src/domain/health.js";
import { tsAt } from "../../src/lib/dates.js";
import { draftFrom, joinStepFor, DRAFT_DAYS } from "../../src/views/student/join-draft.js";
import { installWay } from "../../src/views/student/install-help.js";
import { textZoom, readZoom, TEXT_SCALE, TEXT_MIN_WIDTH } from "../../src/ui/theme.js";
import { textSizeNote } from "../../src/views/student/settings-words.js";
import { decodeInvite, inviteWorld, inviteOf, inviteId, isLinkApp, keepPath, NO_TEMPLATE } from "../../src/views/shared/invite-link.js";
import { joinWorld } from "../../src/views/student/onboarding.js";
import { myDataHtml, readableFileName, CHECKIN_WORDS } from "../../src/views/student/settings-data.js";
import { SCALES } from "../../src/views/student/weekly.js";
import { LEVEL_TEXT } from "../../src/views/student/settings-words.js";
import { LEVEL_INFO } from "../../src/views/coach/invite-data.js";

const TZ = "Europe/Paris";
const NOW = tsAt("2026-12-20", 10, 0, TZ);
const DAY = 86_400_000;
const NO = Object.fromEntries(HEALTH_IDS.map(id => [id, false]));
const SHARE = { seances: true, forme: true, corps: false, nutrition: false, photos: false };

/* ---------- Brouillon de l'accueil ---------- */

test("brouillon : celui de cet élève seulement, de moins de 7 jours, valeurs nettoyées", () => {
  const raw = {
    clientId: "inv-k7m2qp", step: 3, name: "Nadia", at: NOW - 3600_000,
    answers: { ...NO, [HEALTH_IDS[0]]: UNSURE, inconnue: true, [HEALTH_IDS[1]]: "oui" },
    zones: ["genou", "genou", "inconnue", 4], share: { forme: false, corps: "oui", pirate: true },
  };
  const d = draftFrom(raw, "inv-k7m2qp", NOW);
  assert.ok(d);
  assert.equal(d.step, 3);
  assert.equal(d.name, "Nadia");
  assert.equal(d.answers[HEALTH_IDS[0]], UNSURE);
  assert.equal(d.answers[HEALTH_IDS[1]], undefined, "réponse illisible : à redonner");
  assert.equal("inconnue" in d.answers, false);
  assert.deepEqual(d.zones, ["genou"]);
  assert.deepEqual(d.share, { forme: false });
  assert.equal(draftFrom(raw, "inv-autre", NOW), null, "brouillon d'un autre élève");
  assert.equal(draftFrom({ ...raw, at: NOW - (DRAFT_DAYS + 1) * DAY }, "inv-k7m2qp", NOW), null, "trop vieux");
  assert.equal(draftFrom({ ...raw, at: NOW + 3600_000 }, "inv-k7m2qp", NOW), null, "daté du futur");
  assert.equal(draftFrom({ ...raw, step: 99 }, "inv-k7m2qp", NOW)?.step, 4);
  assert.equal(draftFrom({ ...raw, name: "x".repeat(80) }, "inv-k7m2qp", NOW)?.name.length, 40);
  for (const bad of [null, "texte", [], 42]) assert.equal(draftFrom(bad, "inv-k7m2qp", NOW), null);
});

test("étape de l'accueil : jamais au-delà d'une étape à remplir", () => {
  const all = { ...NO };
  assert.equal(joinStepFor(4, { name: "Nadia", answers: all }), 4);
  assert.equal(joinStepFor(4, { name: "  ", answers: all }), 1, "sans prénom : le prénom d'abord");
  assert.equal(joinStepFor(3, { name: "Nadia", answers: { ...NO, [HEALTH_IDS[6]]: undefined } }), 2, "une réponse manque");
  assert.equal(joinStepFor(3, { name: "Nadia", answers: { ...NO, [HEALTH_IDS[6]]: UNSURE } }), 3, "« je ne sais pas » est une réponse");
  assert.equal(joinStepFor(2, { name: "Nadia", answers: {} }), 2);
  for (const v of [-3, 1.5, NaN, "2", undefined]) assert.equal(joinStepFor(v, { name: "Nadia", answers: all }), 0, `étape ${String(v)}`);
  assert.equal(joinStepFor(12, { name: "Nadia", answers: all }), 4);
});

/* ---------- Installation ---------- */

test("installation : le bon geste selon l'appareil", () => {
  const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1";
  const ipad = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.1 Safari/605.1.15";
  const android = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36";
  assert.equal(installWay({ standalone: true, ua: iphone, touch: 5, offer: false }), "deja");
  assert.equal(installWay({ standalone: false, ua: iphone, touch: 5, offer: false }), "iphone");
  assert.equal(installWay({ standalone: false, ua: ipad, touch: 5, offer: false }), "iphone", "iPadOS se présente comme un Mac");
  assert.equal(installWay({ standalone: false, ua: ipad, touch: 0, offer: false }), "ordi", "un vrai Mac");
  assert.equal(installWay({ standalone: false, ua: android, touch: 5, offer: true }), "bouton");
  assert.equal(installWay({ standalone: false, ua: android, touch: 5, offer: false }), "android");
});

/* ---------- Taille du texte ---------- */

test("taille du texte : l'agrandissement choisi, jamais une mise en page plus étroite que 320 px", () => {
  assert.equal(TEXT_MIN_WIDTH, 320);
  assert.equal(textZoom("normale", 390), 1);
  assert.equal(textZoom("grande", 390), TEXT_SCALE.grande);
  assert.equal(textZoom("tres-grande", 430), TEXT_SCALE["tres-grande"]);
  for (const [pref, width] of [["tres-grande", 390], ["tres-grande", 375], ["grande", 340], ["tres-grande", 320], ["grande", 300]]) {
    const z = textZoom(pref, width);
    assert.ok(z >= 1 && z <= TEXT_SCALE[/** @type {'grande'} */ (pref)], `${pref} à ${width} px : ${z}`);
    assert.ok(z === 1 || width / z >= TEXT_MIN_WIDTH, `${pref} à ${width} px : ${width / z} px utiles`);
  }
  assert.equal(textZoom("tres-grande", 320), 1, "iPhone SE (1re génération) : déjà à la limite");
  assert.equal(textZoom("inconnue", 390), 1);
  assert.equal(textZoom("grande", 0), TEXT_SCALE.grande, "largeur inconnue : la taille choisie");
});

test("taille du texte : l'aide dit ce qui se passe vraiment sur un écran étroit (P2-6, EN-18)", () => {
  assert.equal(textSizeNote("normale", 320), "");
  assert.equal(textSizeNote("tres-grande", 430), "");
  assert.equal(textSizeNote("tres-grande", 393), "", "1,22 au lieu de 1,25 : rien qui se voie");
  // iPhone SE : l'écran garde sa taille, mais les textes à lire grandissent (jamais « rien ne change »).
  const se = textSizeNote("tres-grande", 320);
  assert.match(se, /les textes à lire \(consignes, fiches, cartes\) grandissent\u00a0; les titres, les boutons et les menus gardent leur taille/);
  assert.equal(textSizeNote("grande", 320), se);
  assert.match(textSizeNote("tres-grande", 360), /les textes à lire grandissent comme demandé\u00a0; le reste grandit un peu moins/);
  assert.match(textSizeNote("tres-grande", 340), /grandit un peu moins/);
});

test("taille du texte à 320 px : les textes à lire prennent la taille choisie, l'écran entier ne rétrécit jamais (EN-18)", () => {
  // Ce qui manque à l'écran pour atteindre la taille choisie : les textes à lire le prennent en plus (--read-zoom).
  assert.equal(readZoom("normale", 320), 1);
  assert.equal(readZoom("grande", 320), TEXT_SCALE.grande, "iPhone SE : « Grande » agrandit les textes à lire");
  assert.equal(readZoom("tres-grande", 320), TEXT_SCALE["tres-grande"], "iPhone SE : « Très grande » plus encore");
  assert.ok(readZoom("tres-grande", 320) > readZoom("grande", 320), "deux tailles, deux effets");
  assert.equal(readZoom("grande", 390), 1, "iPhone 13 : tout l'écran grandit déjà");
  assert.equal(readZoom("tres-grande", 430), 1);
  assert.equal(readZoom("grande", 0), 1, "largeur inconnue : l'écran entier");
  for (const [pref, width] of [["grande", 300], ["grande", 320], ["grande", 340], ["tres-grande", 320], ["tres-grande", 340], ["tres-grande", 360], ["tres-grande", 375], ["tres-grande", 390]]) {
    const total = textZoom(pref, width) * readZoom(pref, width);
    assert.ok(Math.abs(total - TEXT_SCALE[/** @type {'grande'} */ (pref)]) <= 0.02, `${pref} à ${width} px : textes à lire à ${total}`);
  }
});

/* ---------- Élève arrivé par un lien : « Effacer et recommencer » ---------- */

/** @param {Record<string, string>} params */
function linkApp(params) {
  const inv = decodeInvite(params);
  assert.ok(inv);
  const w = inv && inviteWorld(inv, NOW);
  assert.ok(w);
  if (!inv || !w) throw new Error("lien");
  return { inv, w };
}

test("« Effacer et recommencer » rouvre la même invitation : même élève, même code, jamais une autre élève", () => {
  const { inv, w } = linkApp({ v: "2", c: "Steeve", n: "Durand", k: "E4572E", p: "Nadia", l: "e", o: "pp", u: "a", q: "c", j: "K7M2QP", b: "Salut Nadia !" });
  assert.equal(isLinkApp(w), true);
  assert.equal(keepPath(w), "/eleve");
  const id = w.me.clientId;
  const joined = joinWorld(w, { clientId: id, firstName: "Nadia", answers: NO, share: SHARE }, NOW + 120_000);
  const again = inviteOf(joined);
  assert.ok(again);
  if (!again) return;
  assert.equal(inviteId(again), id, "même identifiant : le lien du coach, rouvert, retrouve cette app");
  assert.equal(again.code, "K7M2QP");
  assert.deepEqual(again.coach, inv.coach);
  assert.equal(again.student.firstName, "Nadia");
  assert.equal(again.student.level, "essentiel");
  assert.equal(again.student.goal, "perte_de_poids");
  assert.equal(again.student.nutrition, "aucune");
  assert.equal(again.student.place, "corps");
  assert.equal(again.welcome, "Salut Nadia !");
  const fresh = inviteWorld(again, NOW + DAY);
  assert.ok(fresh);
  const me = fresh && fresh.clients.find(c => c.id === fresh.me.clientId);
  assert.equal(me && me.id, id);
  assert.equal(me && me.invite && me.invite.joinedAt, undefined, "l'inscription recommence");
  assert.equal(me && me.firstName, "Nadia");
});

test("« Effacer et recommencer » : sans programme, il n'en invente pas ; hors lien, rien", () => {
  const { w } = linkApp({ v: "2", c: "Steeve", p: "Nadia", t: NO_TEMPLATE, j: "K7M2QR" });
  const again = inviteOf(w);
  assert.equal(again && again.student.templateId, NO_TEMPLATE);
  const demo = { ...w, me: { clientId: w.clients[0].id } };
  assert.equal(isLinkApp(demo), false);
  assert.equal(inviteOf(demo), null, "la démo du coach : pas d'invitation à refaire");
  assert.equal(inviteOf(null), null);
});

/* ---------- Document lisible « Mon suivi » ---------- */

/** Monde d'une élève invitée, arrivée, avec une séance, une forme, un message et un bilan. */
function nadia() {
  const { w } = linkApp({ v: "2", c: "Steeve", n: "Durand", p: "Nadia", l: "e", j: "K7M2QS" });
  const id = w.me.clientId;
  let x = joinWorld(w, { clientId: id, firstName: "Nadia <b>", answers: { ...NO, [HEALTH_IDS[3]]: UNSURE }, zones: ["genou"], share: SHARE }, NOW);
  const me = /** @type {any} */ (x.clients.find(c => c.id === id));
  const program = /** @type {any} */ (x.programs.find(p => p.id === me.programId));
  const item = program.sessions[0].blocks.flatMap((/** @type {any} */ b) => b.items)[0];
  x = {
    ...x,
    clients: x.clients.map(c => (c.id === id ? { ...c, notes: [{ id: "n1", at: NOW, text: "NOTE-PRIVEE-DU-COACH" }], tags: ["ETIQUETTE-COACH"] } : c)),
    days: { ...x.days, [id]: {
      "2026-12-19": { date: "2026-12-19", sessions: [{ id: "l1", sessionId: program.sessions[0].id, name: program.sessions[0].name, mode: "normale", status: "faite", startedAt: NOW - DAY, sets: [{ itemId: item.id, set: 1, reps: 10, kg: 8, feel: "facile", at: NOW - DAY }], rpe: 6, by: "eleve", subs: [] }],
        readiness: { at: NOW - DAY, sleep: 3, sleepH: 7.5, energy: 2, pain: null }, weight: { kg: 64.25, at: NOW - DAY } },
    } },
    messages: [...x.messages, { id: "m-x", clientId: id, from: "eleve", at: NOW, kind: "texte", text: "Merci <script>alert(1)</script> & à lundi" }],
    checkins: [...x.checkins, { id: "k-x", clientId: id, week: "2026-12-14", metrics: /** @type {any} */ ({}), answers: { energy: 4, hunger: 3, stress: 2, sleep: 5, win: "J'ai tenu" }, proposals: [], status: "valide" }],
  };
  return { w: x, id, item };
}

test("« Mon suivi » : lisible, complet, échappé, sans rien de privé du coach", () => {
  const { w, id, item } = nadia();
  const doc = myDataHtml(w, id, NOW, TZ);
  assert.ok(doc);
  if (!doc) return;
  assert.match(doc, /^<!DOCTYPE html>/);
  assert.match(doc, /Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"/, "aucun script ne peut s'y exécuter");
  assert.match(doc, /<title>Mon suivi — Nadia &lt;b&gt;<\/title>/);
  assert.ok(!doc.includes("<script>"), "texte de l'élève échappé");
  assert.match(doc, /Merci &lt;script&gt;alert\(1\)&lt;\/script&gt; &amp; à lundi/);
  assert.ok(doc.includes(item.name), "les exercices de la séance");
  assert.match(doc, /10 répétitions à 8 kg \(facile\)/, "en mots, pas « 10 × 8 kg » (P2-11)");
  assert.ok(!/\d ×/.test(doc), "aucune notation « 3 × 10 »");
  assert.match(doc, /séries? de \d+( à \d+)? répétitions/, "la dose prévue en mots");
  assert.match(doc, /Effort ressenti : 6 sur 10/);
  assert.match(doc, /bien dormi, 7 h 30 de sommeil, énergie moyenne, pas de douleur/);
  assert.match(doc, /64,25 kg/);
  assert.match(doc, /Je ne sais pas/, "la réponse « je ne sais pas » telle quelle");
  assert.match(doc, /Zones à ménager :<\/strong> Genou/);
  assert.match(doc, /Semaine du lundi 14 décembre 2026/);
  assert.match(doc, /Énergie : haute · Faim : normale · Stress : bas · Sommeil : très bon/);
  // Téléphone d'une élève invitée : Steeve ne reçoit rien d'ici ; le document le dit, comme l'écran (P0-4).
  assert.match(doc, /Ce que tu acceptes de partager avec Steeve/);
  assert.match(doc, /Démo : Steeve ne reçoit rien de ce téléphone\. Ces réglages disent seulement ce que tu acceptes de partager\./);
  assert.ok(!/Steeve le voit/.test(doc), "jamais « Steeve le voit ? Oui » sur ce téléphone");
  assert.ok(!doc.includes("NOTE-PRIVEE-DU-COACH") && !doc.includes("ETIQUETTE-COACH"), "notes et étiquettes du coach");
  const me = /** @type {any} */ (w.clients.find(c => c.id === id));
  assert.ok(!doc.includes(me.invite.code), "pas de code d'invitation");
  assert.ok(!/undefined|NaN|null|\[object/.test(doc.replace(/<style>[\s\S]*?<\/style>/, "")));
  assert.equal(myDataHtml(w, "personne", NOW, TZ), null);
  assert.equal(readableFileName(NOW, TZ), "mon-suivi-elan-2026-12-20.html");
});

test("« Mon suivi » : les mots du bilan sont ceux de l'écran du bilan", () => {
  assert.deepEqual(CHECKIN_WORDS.map(([key]) => key), SCALES.map(s => s.key));
  CHECKIN_WORDS.forEach(([, label, words], i) => {
    assert.equal(label, SCALES[i].label);
    assert.deepEqual(words, SCALES[i].words.map(x => x.toLowerCase()));
  });
});

/* ---------- Niveaux : ce que le coach lit = ce que l'élève lit (EQ-30) ---------- */

test("niveaux : l'élève lit ce que le coach a lu en l'invitant, sans promesse de repas", () => {
  const text = /** @type {Record<string, string>} */ (LEVEL_TEXT);
  for (const l of LEVEL_INFO) assert.ok(text[l.value], `niveau ${l.value}`);
  assert.match(text.essentiel, /séance guidée/);
  assert.match(text.essentiel, /ressenti en mots/);
  assert.match(text.essentiel, /progrès/);
  for (const k of ["raison de chaque charge", "dernières séries", "repos", "effort sur 10", "poids"]) {
    assert.match(LEVEL_INFO[1].sub, new RegExp(k));
    assert.match(text.complet, new RegExp(k));
  }
  for (const k of ["RIR", "tonnage"]) { assert.match(LEVEL_INFO[2].sub, new RegExp(k)); assert.match(text.expert, new RegExp(k)); }
  for (const t of Object.values(text)) assert.doesNotMatch(t, /repas|calorie|protéine/i);
});
