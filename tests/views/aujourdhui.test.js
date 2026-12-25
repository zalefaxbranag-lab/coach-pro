// @ts-check
// « Aujourd'hui », « Élèves » et « Déjà fait », tels que le coach les lit (docs/SIMPLE.md) : un seul bouton plein, une phrase
// par personne, rien à lire quand il n'y a rien à dire, et chaque geste d'avant encore à sa place.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { html } from "../../src/lib/html.js";
import { store } from "../../src/lib/store.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { QueueView } from "../../src/views/coach/queue.js";
import { CardWhy } from "../../src/views/coach/queue-card.js";
import { ClientsView } from "../../src/views/coach/clients.js";
import { AutopilotView } from "../../src/views/coach/autopilot.js";
import { StartSteps, startOf } from "../../src/views/coach/queue-start.js";
import { askOf, doneLine, firstWords, gesturesOf, nameless, rowSay, toldIn } from "../../src/views/coach/queue-logic.js";
import { rendu } from "../rendu.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const DAY = 86400000, NOW = Date.now(), demo = simulate({ now: NOW });
/** @param {any} View @param {World} w */
const show = async (View, w) => {
  await store.init({ ...w, ns: "test" }).catch(() => {});
  return rendu(() => html`<${MemoryNav} start="/coach"><${View} base="/coach" /><//>`);
};
/** Les boutons pleins d'un écran. @param {ReturnType<typeof rendu>} r */
const full = r => r.nodes(n => n.type === "button" && /\bprimary\b/.test(String(n.props.class || ""))).map(n => n.text.trim());
const sp = (/** @type {string} */ s) => s.replace(/[\u00a0\u202f]/g, " ");
/** Compte neuf avec un élève invité. @param {Partial<import("../../src/lib/types.js").Client>} more @returns {World} */
const solo = more => {
  const c = /** @type {any} */ (demo.clients.find(x => x.id === "julie"));
  return /** @type {any} */ ({ ...demo, clients: [{ ...c, programId: null, invite: { code: "ABCD", sentAt: NOW - DAY, toSend: true }, ...more }], days: {}, messages: [], checkins: [], decisions: [], cards: {} });
};

test("Aujourd'hui : une phrase, un seul sujet ouvert, un seul bouton plein ; chaque sujet garde son titre entier", async () => {
  const r = await show(QueueView, demo), cards = E.queue(store.get(), Date.now());
  assert.ok(cards.length > 5);
  assert.match(sp(r.text()), /\d+ choses à voir\./);
  assert.doesNotMatch(sp(r.text()), /choses à voir, environ/);
  assert.equal(full(r).length, 1, full(r).join(" | "));
  const hits = r.nodes(n => n.props.class === "ca-hit"), first = cards[0];
  assert.ok(String(hits[0].props["aria-label"]).startsWith(first.title.replace(/[.!?…]$/, "")), hits[0].props["aria-label"]);
  assert.equal(r.nodes(n => /\bca-item\b.*\bopen\b/.test(String(n.props.class || ""))).length, 1);
  assert.doesNotMatch(r.text(), /undefined|NaN|null|≈/);
});

test("plusieurs hausses d'un coup : trois citées, le nombre des autres, et « voir plus » les dit toutes", async () => {
  const T = ["Squat goblet : 20 kg → 22 kg", "Presse à cuisses : 40 kg → 45 kg", "Tirage horizontal : 30 kg → 32 kg", "Développé couché : 14 kg → 16 kg", "Rameur : 8 min → 9 min"];
  const only = solo({ programId: "p1", invite: undefined });
  const w = /** @type {any} */ ({ ...only, programs: demo.programs.filter(p => p.clientId === "julie").map(p => ({ ...p, id: "p1" })), checkins: [], coach: { ...only.coach, rules: { .../** @type {any} */ (only.coach).rules, autoProgression: false } },
    decisions: T.map((title, i) => ({ id: `h${i}`, clientId: "julie", kind: "hausse_charge", family: "progression", status: "proposee", by: "regle", title, why: "Toutes les séries en haut de la fourchette.", rule: "Progression", at: NOW - 3600000 - i, data: { exerciseId: `x${i}` } })) });
  const card = E.queue(w, NOW).find(c => /hausses de charge pour Julie/.test(c.title));
  if (!card) return assert.fail("pas de carte groupée");
  assert.match(sp(card.why), /, .* et 2 de plus\. Selon ta règle de progression\.$/);
  assert.doesNotMatch(card.why, /…/);
  const r = rendu(() => html`<${CardWhy} w=${w} card=${card} now=${NOW} />`);
  assert.doesNotMatch(sp(r.text()), /Rameur/);
  await r.tap("voir plus");
  for (const t of T) assert.ok(sp(r.text()).includes(sp(t)), t);
});

test("une alerte dit d'abord les mots de la personne, sans rien ouvrir ; rien d'autre ne se perd", async () => {
  const w = E.reportAlert({ ...demo, alerts: undefined }, { clientId: "julie", kind: "coeur", note: "en montant les escaliers, puis encore ce matin en me levant du lit" }, NOW - 60000) || demo;
  const card = E.queue(w, NOW).find(c => c.type === "securite" && c.clientId === "julie");
  if (!card) return assert.fail("pas d'alerte pour Julie");
  assert.match(sp(card.why), /Julie précise : « en montant les escaliers/);
  const r = rendu(() => html`<${CardWhy} w=${w} card=${card} now=${NOW} />`), before = sp(r.text());
  assert.match(before, /^\s*« en montant les escaliers, puis encore ce matin en me levant du lit »/);
  assert.doesNotMatch(before, /précise/);
  await r.tap("voir plus");
  assert.match(sp(r.text()), /Prends des nouvelles maintenant, par téléphone si tu peux\./);
  assert.deepEqual(toldIn("Signalé hier. Mme Leroy précise : « ça serre ». Depuis : 2/10.", "Mme Leroy"), { told: "« ça serre »", rest: "Signalé hier. Depuis : 2/10." });
  assert.deepEqual(toldIn("Signalé hier.", "Julie"), { told: "", rest: "Signalé hier." });
  assert.deepEqual(toldIn("Julie précise : « il m'a dit « repose-toi » hier ». Prends des nouvelles.", "Julie"), { told: "« il m'a dit « repose-toi » hier »", rest: "Prends des nouvelles." });
});

test("Aujourd'hui, compte tout neuf : trois pas qui se cochent, un seul bouton, celui du moment", async () => {
  const none = /** @type {any} */ ({ ...solo({}), clients: [] });
  const steps = async (/** @type {World} */ w) => { const r = await show(QueueView, w); return { text: sp(r.text()), full: full(r), done: r.nodes(n => n.type === "li" && n.props.class === "done").length }; };
  const a = await steps(none);
  assert.match(a.text, /Trois étapes pour commencer\./);
  assert.deepEqual([a.full, a.done], [["Ajouter un élève"], 0]);
  assert.doesNotMatch(a.text, /\b0\b/, "aucun zéro à l'écran");
  const b = await steps(solo({}));
  assert.deepEqual([b.full, b.done], [["Choisir un programme"], 1]);
  assert.match(b.text, /Julie est dans ta liste/);
  const p = demo.programs[0], c = await steps({ ...solo({ programId: p.id }), programs: [p] });
  assert.deepEqual([c.full, c.done], [["Envoyer son lien"], 2]);
  const d = await steps({ ...solo({ programId: p.id, invite: /** @type {any} */ ({ code: "ABCD", sentAt: NOW - DAY }) }), programs: [p] });
  assert.deepEqual([d.full, d.done], [[], 3]);
  assert.match(d.text, /Julie n'a pas encore ouvert son lien\./);
  assert.equal(startOf(demo), null, "dès qu'une personne est arrivée, c'est le quotidien");
  // Le troisième pas dit par où le lien est parti : « Copié » n'est pas « Envoyé » (RC1-38).
  for (const [by, said] of [["copie", "Copié il y a"], ["partage", "Envoyé il y a"], ["whatsapp", "Envoyé par WhatsApp il y a"], [undefined, "Envoyé il y a"]]) {
    const w = /** @type {World} */ ({ ...solo({ programId: p.id, invite: /** @type {any} */ ({ code: "ABCD", sentAt: NOW - 3 * 60000, by }) }), programs: [p] }), start = startOf(w);
    if (!start) return assert.fail("plus de compte neuf");
    assert.ok(sp(rendu(() => html`<${MemoryNav} start="/pro"><${StartSteps} w=${w} now=${NOW} base="/pro" start=${start} /><//>`).text()).includes(`${said} 3 min`), String(by));
  }
});

test("Élèves : une ligne, un visage, un nom, une phrase ; « Tous » ou « À voir » ; le reste dans « ⋯ »", async () => {
  const r = await show(ClientsView, demo), rows = r.nodes(n => n.type === "button" && /\bca-crow\b/.test(String(n.props.class || "")));
  assert.equal(rows.length, demo.clients.length);
  const words = rows.map(n => sp(n.text));
  for (const x of words) assert.doesNotMatch(x, /undefined|NaN|\.$|sujets? à voir|Essentiel|Complet|Expert/, x);
  assert.match(r.text(), /Rechercher un élève/);
  assert.equal(full(r).length, 0, "regarder d'abord : « Ajouter un élève » reste discret");
  await r.tap(/^À voir/);
  assert.ok(r.nodes(n => /\bca-crow\b/.test(String(n.props.class || ""))).length < rows.length);
  // Deux élèves : ni recherche, ni filtres.
  const two = await show(ClientsView, /** @type {any} */ ({ ...demo, clients: demo.clients.slice(0, 2) }));
  assert.doesNotMatch(two.text(), /Rechercher|À voir/);
  // Personne : une phrase, un bouton.
  const none = await show(ClientsView, /** @type {any} */ ({ ...solo({}), clients: [] }));
  assert.deepEqual(full(none), ["Ajouter un élève"]);
});

test("Déjà fait : ce qui est vu se remet, ce qui est à suivre se lit, et l'app dit ce qu'elle a fait seule", async () => {
  // Relance envoyée hier : le sujet dure encore, il se lit dans « En attente ».
  const hier = NOW - DAY, before = simulate({ now: hier }), card = E.queue(before, hier).find(c => c.type === "decrochage");
  assert.ok(card);
  const sent = E.resolveCard(before, card.id, "relancer", hier, { reply: { text: "Salut, tout va bien ?" } });
  const later = await show(AutopilotView, sent);
  assert.match(sp(later.text()), /En attente.*Relance envoyée hier/);
  // Relance envoyée aujourd'hui : « Vu aujourd'hui », et de quoi la remettre.
  const card2 = E.queue(demo, NOW).find(c => c.type === "decrochage");
  assert.ok(card2);
  const r = await show(AutopilotView, E.resolveCard(demo, card2.id, "relancer", NOW, { reply: { text: "Salut, tout va bien ?" } }));
  assert.match(r.text(), /Déjà fait/);
  assert.match(r.text(), /Vu aujourd'hui/);
  assert.match(r.text(), /Par l'app, toute seule/);
  const back = r.nodes(n => n.type === "button" && /^Remettre « /.test(String(n.props["aria-label"] || "")));
  assert.ok(back.length >= 1);
  assert.equal(full(r).length, 0);
});

test("une carte en une phrase : sans le nom écrit au-dessus, sans jargon, sans coupure au milieu", () => {
  assert.equal(nameless("Thomas n'a rien noté depuis 3 jours", "Thomas"), "N'a rien noté depuis 3 jours");
  assert.equal(nameless("Sophie : 90 € en retard", "Sophie"), "90 € en retard");
  assert.equal(nameless("Programme d'Émilie : fin dans 5 jours", "Émilie"), "Programme : fin dans 5 jours");
  assert.equal(nameless("5 séances pas notées", "Léa"), "5 séances pas notées");
  assert.equal(sp(askOf(/** @type {any} */ ({ kind: "calories", title: "−150 kcal par jour", data: { from: 2620, to: 2470, floorKcal: 1900 } }))), "Passer à 2 470 kcal par jour ?");
  assert.equal(sp(askOf(/** @type {any} */ ({ kind: "calories", title: "−500 kcal par jour", data: { from: 2000, to: 1500, floorKcal: 1700 } }))), "Passer à 1 700 kcal par jour ?", "jamais sous le plancher");
  assert.deepEqual(firstWords("Une phrase courte."), { short: "Une phrase courte.", more: false });
  const long = firstWords(`Première phrase. ${"Une autre phrase assez longue pour déborder. ".repeat(4)}`);
  assert.ok(long.more && /\.$/.test(long.short) && long.short.length <= 110, long.short);
  assert.equal(doneLine(4, 2, ""), "4 choses vues aujourd'hui, 2 en attente");
  assert.equal(doneLine(1, 0, "environ 4 h gagnées cette semaine"), "1 chose vue aujourd'hui");
  assert.equal(doneLine(0, 0, "environ 4 h gagnées cette semaine"), "Environ 4 h gagnées cette semaine");
  assert.equal(doneLine(0, 0, ""), "");
});

test("la phrase d'un élève dans la liste : courte, sans son nom ni son étiquette", () => {
  const say = (/** @type {string} */ label, /** @type {string} */ sentence) => rowSay({ label, sentence }, "Julie");
  assert.equal(say("Tout roule", "Tout roule : séance B prévue aujourd'hui."), "Séance B prévue aujourd'hui");
  assert.equal(say("Régularité", "Julie n'a manqué aucune séance depuis 10 semaines."), "Rien manqué depuis 10 semaines");
  assert.equal(say("Séance faite", "Séance faite aujourd'hui : Haut A."), "Séance faite aujourd'hui");
  assert.equal(say("Invitation envoyée", "Invitation envoyée, en attente de son arrivée."), "N'a pas encore ouvert son lien");
  assert.equal(say("À envoyer", "Invitation prête, pas encore envoyée."), "Son lien est à envoyer");
  assert.equal(say("En pause", "Suivi en pause, sans date de reprise : rien de prévu pour Julie."), "Suivi en pause");
  assert.equal(say("Terminé", "Suivi terminé avec Julie."), "Suivi terminé");
  assert.equal(say("Sans programme", "Julie attend son programme."), "Attend son programme");
});

test("les gestes d'une carte santé : « Écrire » d'abord, « Appeler » à côté, « Vu avec » jamais loin ; rien de perdu (RC1-16)", () => {
  const at = Date.parse("2026-12-21T09:30:00+01:00"), alarm = E.queue(simulate({ now: at }), at).find(c => c.type === "securite");
  assert.ok(alarm);
  const g = gesturesOf(alarm, true), bare = gesturesOf(alarm, false);
  assert.deepEqual([g.main?.id, g.second], ["repondre", "appeler"]);
  assert.deepEqual([bare.main?.id, /** @type {any} */ (bare.second)?.id], ["repondre", "vu"], "sans numéro : « Vu avec » à côté");
  assert.deepEqual(g.rest.map(a => a.id), ["vu", "ouvrir"]);
  assert.ok(g.rest.some(a => a.label === "Voir les réponses"));
});
