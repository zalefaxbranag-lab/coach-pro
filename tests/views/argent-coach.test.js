// @ts-check
// L'argent chez un vrai coach : le prix qui arrive après l'élève (RC1-01), ce qui est à recevoir (RC1-12), où mènent les lignes (RC1-13,
// RC1-28), ce qui est écrit quand il n'y a rien (RC1-29). Les vrais écrans, sans navigateur.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { addDays, dayKey, fmtDM, tsAt } from "../../src/lib/dates.js";
import { html } from "../../src/lib/html.js";
import { MemoryNav, useNav } from "../../src/lib/nav.js";
import { store } from "../../src/lib/store.js";
import { Screen } from "../../src/ui/screen.js";
import { ActivityView, headline } from "../../src/views/coach/activity.js";
import { asksWords } from "../../src/views/coach/activity-data.js";
import { RemindSheet } from "../../src/views/coach/activity-remind.js";
import { ActivitySection, BillingSheet, PaymentSheet } from "../../src/views/coach/client-admin.js";
import { rendu } from "../rendu.js";
import { closeReal, openReal } from "../lib/vrais-mondes.js";

/** @typedef {import("../../src/lib/types.js").World} World */
before(openReal);
after(closeReal);
const TZ = "Europe/Paris", NOW = Date.now(), TODAY = dayKey(NOW, TZ);
/** @param {string} k @param {number} h @param {number} [m] */
const T = (k, h, m = 0) => tsAt(k, h, m, TZ);
const sp = (/** @type {unknown} */ s) => String(s ?? "").replace(/[\u00a0\u202f]/g, " ");
/** @param {number} t @returns {World} */
const blank = t => /** @type {any} */ ({ v: 1, ns: "pro", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } });
/** Un élève invité et arrivé il y a `ago` jours, avec sa formule. @param {World} w @param {string} id @param {string} name @param {number} ago @param {any} billing @param {any} [more] */
function arrived(w, id, name, ago, billing, more = {}) {
  const day = addDays(TODAY, -ago), t = T(day, 9);
  let n = E.addClient(w, { firstName: name, level: "complet", timezone: TZ, id, templateId: "tpl-fullbody-debutant", ...more }, t);
  n = E.setBilling(n, { clientId: id, start: day, nextDue: billing.formula === "seance" ? null : day, ...billing }, t);
  n = E.acceptInvite(n, { code: /** @type {any} */ (E.clientOf(n, id)).invite.code }, T(day, 9, 30));
  for (let k = day; k < TODAY; k = addDays(k, 1)) n = E.syncWorld(n, T(k, 12));
  return E.syncWorld(n, NOW);
}
const C = (/** @type {World} */ w, /** @type {string} */ id) => /** @type {any} */ (E.clientOf(w, id));
const pays = (/** @type {World} */ w, /** @type {string} */ id) => C(w, id).billing.payments.map((/** @type {any} */ p) => `${p.label} ${p.status} ${p.amount}`);
/** @param {any} view */
const shown = view => rendu(() => html`<${MemoryNav} start="/"><${Screen}>${view()}<//><//>`);
/** Écrit dans un champ. @param {ReturnType<typeof rendu>} v @param {string} label @param {string} value */
const type = (v, label, value) => { const [i] = v.nodes(n => n.type === "input" && n.props["aria-label"] === label); return v.act(() => i.props.onInput({ currentTarget: { value } })); };

test("RC1-01 : le prix mis après l'arrivée demande ce que devient le mois en cours, « à payer » d'office", async () => {
  const w = arrived(blank(T(addDays(TODAY, -7), 8)), "sophie", "Sophie", 7, { formula: "mensuel", price: 0 }), since = fmtDM(addDays(TODAY, -7));
  await store.init(w);
  const v = shown(() => html`<${BillingSheet} w=${store.get()} client=${C(/** @type {World} */ (store.get()), "sophie")} now=${NOW} onClose=${() => {}} />`);
  assert.doesNotMatch(sp(v.text()), /mois en cours/, "pas de prix, pas de question");
  await type(v, "Prix par mois en euros", "80");
  assert.match(sp(v.text()), new RegExp(`Le mois en cours \\(depuis le ${since.replace(".", "\\.")}\\).*À payer.*Déjà payé.*Offert.*80 € en attente\\.`));
  await v.tap("Déjà payé");
  assert.match(sp(v.text()), new RegExp(`Noté payé le ${since.replace(".", "\\.")}\\.`));
  await v.tap("Offert");
  assert.match(sp(v.text()), /Rien n'est demandé\./);
  await v.tap("À payer");
  await v.tap("Enregistrer");
  const n = /** @type {World} */ (store.get());
  assert.equal(pays(n, "sophie").length, 1);
  assert.match(pays(n, "sophie")[0], /^Abonnement .* en_attente 80$/);
  // Rouverte, la feuille ne redemande rien : le prix est là, le mois a son paiement.
  const again = shown(() => html`<${BillingSheet} w=${n} client=${C(n, "sophie")} now=${NOW} onClose=${() => {}} />`);
  assert.doesNotMatch(sp(again.text()), /mois en cours|À payer/);
});

test("RC1-01 : plusieurs mois, un forfait, des séances déjà faites : la même question, une seule réponse pour tout", async () => {
  const at = T(addDays(TODAY, -70), 8);
  let w = arrived(blank(at), "ana", "Ana", 65, { formula: "mensuel", price: 0 });
  w = arrived(w, "bob", "Bob", 9, { formula: "forfait", price: 0, sessionsTotal: 10 });
  w = arrived(w, "zoe", "Zoé", 9, { formula: "mensuel", price: 0 }, { format: "presentiel" });
  w = E.logSessionForClient(w, { clientId: "zoe", date: addDays(TODAY, -5) }, T(addDays(TODAY, -5), 19));
  w = E.logSessionForClient(w, { clientId: "zoe", date: addDays(TODAY, -3) }, T(addDays(TODAY, -3), 19));
  const open = (/** @type {string} */ id, /** @type {any} */ to = undefined) => shown(() => html`<${BillingSheet} w=${w} client=${C(w, id)} now=${NOW} to=${to} onClose=${() => {}} />`);
  const a = open("ana");
  await type(a, "Prix par mois en euros", "80");
  assert.match(sp(a.text()), new RegExp(`Ses 3 mois depuis le ${fmtDM(addDays(TODAY, -65)).replace(".", "\\.")}.*3 paiements de 80 € en attente\\.`));
  const b = open("bob");
  await type(b, "Prix du forfait en euros", "450");
  assert.match(sp(b.text()), new RegExp(`Son forfait \\(depuis le ${fmtDM(addDays(TODAY, -9)).replace(".", "\\.")}\\).*450 € en attente\\.`));
  // Invitée sans rien choisir : « à la séance » compte depuis son arrivée, pas depuis aujourd'hui.
  const z = open("zoe", "seance");
  await type(z, "Prix par séance en euros", "45");
  assert.match(sp(z.text()), new RegExp(`Ses 2 séances depuis le ${fmtDM(addDays(TODAY, -5)).replace(".", "\\.")}.*2 paiements de 45 € en attente\\.`));
  assert.doesNotMatch(sp(z.text()), /Facturer la séance|Les paiements déjà enregistrés/, "rien d'autre à lire ni à cocher");
});

test("RC1-01 : prix mis avec l'ancienne version : « Noter un paiement reçu » propose le mois en cours, déjà choisi", async () => {
  const w = E.syncBilling(E.changeFormula(arrived(blank(T(addDays(TODAY, -7), 8)), "sophie", "Sophie", 7, { formula: "mensuel", price: 0 }), { clientId: "sophie", price: 80 }, NOW), "sophie", NOW);
  await store.init(w);
  const v = shown(() => html`<${PaymentSheet} w=${w} client=${C(w, "sophie")} now=${NOW} onClose=${() => {}} />`), text = sp(v.text());
  assert.match(text, new RegExp(`Commencé le ${fmtDM(addDays(TODAY, -7)).replace(".", "\\.")}, sans paiement`));
  assert.doesNotMatch(text, /Tout ce qui est dû/);
  await v.tap("Ajouter");
  assert.match(pays(/** @type {World} */ (store.get()), "sophie").join(), /^Abonnement .* paye 80$/);
});

test("RC1-05 : relancer quand le suivi est terminé : WhatsApp ou SMS d'abord, et jamais « il arrive dans vos messages »", async () => {
  const active = arrived(blank(T(addDays(TODAY, -20), 8)), "karim", "Karim", 12, { formula: "mensuel", price: 120 }, { phone: "+33 6 12 34 56 78" }), w = E.setClientStatus(active, { clientId: "karim", status: "termine" }, NOW);
  const sheet = (/** @type {World} */ x) => {
    const c = C(x, "karim"), payment = c.billing.payments[0];
    return shown(() => html`<${RemindSheet} target=${{ kind: "paiement", client: c, payment, daysLate: 12 }} onClose=${() => {}} />`);
  };
  const full = (/** @type {ReturnType<typeof rendu>} */ v) => v.nodes(n => (n.type === "a" || n.type === "button") && /\bprimary\b/.test(String(n.props.class))).map(n => sp(n.text).trim());
  await store.init(active);
  const before = sheet(active);
  assert.match(sp(before.text()), /Il arrive dans vos messages, dans l'app de Karim\./);
  assert.deepEqual(full(before), ["Envoyer"]);
  await store.init(w);
  const v = sheet(w), text = sp(v.text());
  assert.doesNotMatch(text, /arrive dans vos messages/);
  assert.match(text, /Suivi terminé : dans l'app, Karim ne le verra qu'en la rouvrant\./);
  assert.deepEqual(full(v), ["WhatsApp"], "un seul bouton plein, celui qui arrive vraiment");
  assert.ok(v.nodes(n => n.type === "a" && /^https:\/\/wa\.me\/33612345678\?/.test(String(n.props.href))).length === 1, "vers son numéro");
  await v.tap("Envoyer dans l'app");
  assert.equal(/** @type {World} */ (store.get()).messages.filter(m => m.from === "coach").length, 1);
});

/** Où mène un toucher : l'adresse de l'écran, à côté de lui. */
const Where = () => { const n = useNav(); return html`<i id="where" data-to=${`${n.path}${n.params.tab ? `?tab=${n.params.tab}` : ""}`}></i>`; };
/** Paiements. @param {World} w @param {string} [page] */
async function paiements(w, page = "") {
  await store.init(w);
  const v = rendu(() => html`<${MemoryNav} start=${`/coach/activite${page ? `/${page}` : ""}`}><${Screen}><${ActivityView} base="/coach" page=${page} /><${Where} /><//><//>`);
  return { ...v, text: () => sp(v.text()), at: () => v.nodes(n => n.props.id === "where")[0].props["data-to"] };
}
/** Trois élèves dont l'échéance tombe dans le mois en cours, au jour `ago` jours d'ici. */
const due = (/** @type {number} */ ago) => {
  let w = arrived(blank(T(addDays(TODAY, -20), 8)), "karim", "Karim", ago, { formula: "mensuel", price: 120 });
  w = arrived(w, "julie", "Julie", ago, { formula: "mensuel", price: 90 });
  return arrived(w, "marc", "Marc", ago, { formula: "forfait", price: 450, sessionsTotal: 10 });
};

test("RC1-12 : dès le jour de l'échéance, « À recevoir » dit qui doit quoi ; jamais « tout le monde est à jour » à côté", async () => {
  const v = await paiements(due(0)), text = v.text();
  assert.match(text, /660 €/);
  assert.match(text, /À recevoir .*Karim Aujourd'hui 120 €|À recevoir .*Julie Aujourd'hui 90 €/);
  for (const [who, sum] of [["Julie", 90], ["Karim", 120], ["Marc", 450]]) assert.match(text, new RegExp(`${who} Aujourd'hui ${sum} € Payé par ${who} Payé`));
  assert.doesNotMatch(text, /Tout le monde est à jour|À relancer|en retard/);
  // « Payé » : la feuille du paiement, déjà remplie ; puis la ligne s'en va.
  await v.tap("Payé par Karim");
  await v.tap("Marquer payé");
  assert.equal(pays(/** @type {World} */ (store.get()), "karim").filter((/** @type {string} */ p) => / paye 120$/.test(p)).length, 1);
  assert.doesNotMatch(v.text().replace(/Paiement .*$/, ""), /Payé par Karim/);
  assert.match(v.text(), /Payé par Julie/);
  // Cinq jours après : toujours là, avec son jour ; huit jours après : « À relancer », et plus « À recevoir ».
  const later = (await paiements(due(5))).text();
  assert.match(later, new RegExp(`À recevoir .*Karim Depuis ${sp(E.dayWord(addDays(TODAY, -5), TODAY)).replace(".", "\\.")} 120 €`));
  const late = (await paiements(due(8))).text();
  assert.match(late, /À relancer .*Karim En retard de 8 jours 120 €/);
  assert.doesNotMatch(late, /À recevoir|Tout le monde est à jour/);
});

test("RC1-29 : rien d'encaissé et des retards : une phrase qui se tient ; sans tarif, pas de « à jour »", async () => {
  const say = (/** @type {any} */ a) => { const h = headline(a); return h && sp(`${h.say}${h.late ? `${h.join}${h.late}.` : ""}`); };
  assert.equal(say({ paidMonth: 0, expected: 66000, lateTotal: 66000 }), "Rien d'encaissé pour l'instant, et 660 € en retard.");
  assert.equal(say({ paidMonth: 29000, expected: 53990, lateTotal: 37000 }), "Encore 539,90 € attendus, dont 370 € en retard.");
  const w = arrived(blank(T(addDays(TODAY, -7), 8)), "sophie", "Sophie", 7, { formula: "mensuel", price: 0 });
  const page = (/** @type {World} */ x) => sp(shown(() => html`<${ActivitySection} w=${x} client=${C(x, "sophie")} now=${NOW} />`).text());
  await store.init(w);
  assert.match(page(w), /Tarif non renseigné/);
  assert.doesNotMatch(page(w), /À jour/);
  // Un prix à virgule s'écrit comme sur une facture.
  const priced = E.syncBilling(E.changeFormula(w, { clientId: "sophie", price: 79.9, unasked: { as: "en_attente", keys: [addDays(TODAY, -7)] } }, NOW), "sophie", NOW);
  const sheet = shown(() => html`<${PaymentSheet} w=${priced} client=${C(priced, "sophie")} now=${NOW} onClose=${() => {}} />`);
  assert.equal(sheet.nodes(n => n.type === "input" && /Montant/.test(String(n.props["aria-label"])))[0].props.value, "79,90");
});

test("RC1-13, RC1-28 : une ligne de Paiements mène aux paiements de la personne ; les invités pas encore arrivés à part", async () => {
  // Marc, en présentiel et au forfait : trois séances passées que personne n'a notées.
  let w = arrived(blank(T(addDays(TODAY, -20), 8)), "marc", "Marc", 12, { formula: "forfait", price: 450, sessionsTotal: 10 }, { format: "presentiel" });
  const asks = E.moneyAsks(w, C(w, "marc"), NOW);
  assert.ok(asks.noted > 1 && !asks.counted, JSON.stringify(asks));
  const v = await paiements(w);
  assert.match(v.text(), new RegExp(`${asks.noted} séances à noter Marc`));
  await v.act(() => v.nodes(n => n.type === "button" && /séances à noter/.test(n.text))[0].props.onClick({ currentTarget: {} }));
  assert.equal(v.at(), "/coach/eleve/marc?tab=activite");
  assert.equal(sp(asksWords({ noted: 4, counted: 1 })), "4 séances à noter, 1 pas comptée", "les nombres des cartes d'Aujourd'hui, jamais leur somme");
  // Par élève : la rangée ouvre ses paiements ; deux invités sans argent sont derrière une ligne.
  w = E.addClient(w, { id: "lou", firstName: "Lou", timezone: TZ }, NOW);
  w = E.addClient(w, { id: "max", firstName: "Max", timezone: TZ }, NOW);
  const by = await paiements(w, "eleves");
  assert.match(by.text(), /Marc/);
  assert.doesNotMatch(by.text(), /\bLou\b|\bMax\b/);
  await by.tap("Voir les 2 qui n'ont pas encore ouvert leur lien");
  assert.match(by.text(), /\bLou\b.*\bMax\b/);
  await by.act(() => by.nodes(n => n.type === "button" && /Marc/.test(`${n.props["aria-label"] || ""} ${n.text}`))[0].props.onClick({ stopPropagation() {}, currentTarget: {} }));
  assert.equal(by.at(), "/coach/eleve/marc?tab=activite");
});
