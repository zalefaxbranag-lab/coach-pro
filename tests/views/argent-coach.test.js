// @ts-check
// L'argent chez un vrai coach : le prix qui arrive après l'élève (RC1-01), ce qui est à recevoir (RC1-12), où mènent les lignes (RC1-13,
// RC1-28), ce qui est écrit quand il n'y a rien (RC1-29). Les vrais écrans, sans navigateur.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { addDays, dayKey, fmtDM, tsAt } from "../../src/lib/dates.js";
import { html } from "../../src/lib/html.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { store } from "../../src/lib/store.js";
import { Screen } from "../../src/ui/screen.js";
import { RemindSheet } from "../../src/views/coach/activity-remind.js";
import { BillingSheet, PaymentSheet } from "../../src/views/coach/client-admin.js";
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
