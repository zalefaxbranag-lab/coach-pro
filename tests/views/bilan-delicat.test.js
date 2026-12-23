// @ts-check
// Un bilan délicat, à l'écran. Chez l'élève : ce qui aide d'ici la réponse (« je mange presque plus rien »), avec le numéro à toucher ;
// une phrase sur des violences ne reste pas affichée (ce téléphone est peut-être regardé) et la carte d'aide s'enlève pour de bon ; une
// réponse du coach effacée du téléphone ne se relit pas sur la page du bilan. Chez le coach : l'encart ne se répète pas.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rendu } from "../rendu.js";
import { html } from "../../src/lib/html.js";
import { store } from "../../src/lib/store.js";
import { MemoryNav } from "../../src/lib/nav.js";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { DEMO_SEED } from "../../src/config.js";
import { tsAt } from "../../src/lib/dates.js";
import { checkVocabulary } from "../../src/ai/safety.js";
import { Screen } from "../../src/ui/screen.js";
import { StudentShell } from "../../src/views/student/shell.js";
import { CheckinStep } from "../../src/views/coach/checkin-step.js";
import { myDataExport, myDataHtml } from "../../src/views/student/settings-data.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const NOW = tsAt("2026-12-21", 9, 30, "Europe/Paris"), DAY = 86400000;
const DEMO = simulate({ now: NOW, seed: DEMO_SEED });
/** @param {unknown} s */
const sp = s => String(s).replace(/[\u00a0\u202f]/g, " ").replace(/\s+/g, " ").trim();
/** Le stockage du téléphone, le temps d'un test. */
const kept = new Map();
globalThis.localStorage = /** @type {any} */ ({ getItem: (/** @type {string} */ k) => (kept.has(k) ? kept.get(k) : null), setItem: (/** @type {string} */ k, /** @type {string} */ v) => void kept.set(k, String(v)), removeItem: (/** @type {string} */ k) => void kept.delete(k) });

/** Le bilan de Julie, vraiment envoyé il y a une heure. @param {string} hard @param {string} [win] */
function sent(hard, win = "") {
  const c = /** @type {any} */ (E.clientOf(DEMO, "julie")), wk = E.currentCheckin(c, "2026-12-21").week;
  const bare = { ...DEMO, checkins: DEMO.checkins.filter(x => !(x.clientId === "julie" && x.week === wk)), messages: DEMO.messages.filter(m => !(m.clientId === "julie" && m.at > NOW - 3 * DAY)) };
  const w = E.submitCheckin(bare, { clientId: "julie", answers: { energy: 3, sleep: 3, stress: 3, hunger: 3, win, hard } }, NOW - 3600000);
  return { w, chk: /** @type {any} */ (w.checkins.find(x => x.clientId === "julie" && x.week === wk)) };
}
/** @param {World} w */
const load = w => store.init(/** @type {any} */ ({ ...w, ns: "test", me: { clientId: "julie" } })).catch(() => {});
const page = () => rendu(() => html`<${MemoryNav} start="/eleve/bilan"><${Screen}><${StudentShell} base="/eleve" mode="demo" /><//><//>`);
/** @param {any} r @param {RegExp} re */
const link = (r, re) => r.nodes((/** @type {any} */ n) => n.type === "a" && re.test(sp(n.text)));

test("chez l'élève : sous « Envoyé », ce qui aide d'ici la réponse, et le numéro cité se touche", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  /** @type {[string, RegExp, string|null][]} */
  const CASES = [["Je ne mange presque plus rien depuis dix jours", /Tu as bien fait de l'écrire\. D'ici là, mange quelque chose de simple/, "tel:0969325900"], ["J'en peux plus", /D'ici là, rien n'est obligatoire/, "tel:3114"],
    ["Je bois tous les soirs", /Alcool info service répond aussi/, "tel:0980980930"], ["Mes règles ont disparu depuis 4 mois", /D'ici là, prends rendez-vous avec ton médecin/, null]];
  for (const [hard, want, href] of CASES) {
    await load(sent(hard, "J'ai tenu mes séances").w);
    const r = page(), said = sp(r.text());
    assert.match(said, /Envoyé\. .*Léa te répond/, hard);
    assert.match(said, want, `${hard} : ${said.slice(0, 700)}`);
    assert.ok(said.indexOf("Envoyé.") < said.indexOf("Tu as bien fait"), "« d'ici là » vient après la date de la réponse");
    assert.deepEqual(link(r, /^Appeler le/).map((/** @type {any} */ n) => n.props.href), href ? [href] : [], hard);
    assert.equal(checkVocabulary(said).ok, true);
  }
  // Ce que Léa seule peut régler, ou une semaine ordinaire : rien de plus.
  for (const hard of ["Je veux arrêter", "Je déteste mon corps", "Les squats", ""]) { await load(sent(hard).w); assert.doesNotMatch(sp(page().text()), /Tu as bien fait|D'ici là/, hard); }
});

test("chez l'élève : une phrase sur des violences n'est pas affichée ; « Voir » la montre ; la carte d'aide s'enlève pour de bon", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  kept.clear();
  await load(sent("Mon mari me frappe", "3 séances sur 3").w);
  const r = page();
  assert.doesNotMatch(sp(r.text()), /Mon mari me frappe/);
  assert.match(sp(r.text()), /Ce qui a été dur Gardé pour Léa, pas affiché ici\. Voir/);
  assert.match(sp(r.text()), /3 séances sur 3/, "le reste de ses réponses se lit");
  assert.deepEqual(link(r, /^Appeler le 3919/).map((/** @type {any} */ n) => n.props.href), ["tel:3919"]);
  assert.match(sp(r.text()), /Quelqu'un regarde ton téléphone \? « Compris » enlève cette carte pour de bon\./);
  await r.tap("Voir");
  assert.match(sp(r.text()), /Mon mari me frappe Cacher/);
  await r.tap("Cacher");
  assert.doesNotMatch(sp(r.text()), /Mon mari me frappe/);
  await r.tap("Compris");
  assert.equal(link(r, /^Appeler le 3919/).length, 0);
  const again = sp(page().text());
  assert.doesNotMatch(again, /3919|Mon mari me frappe/, "rouverte : ni la carte, ni la phrase");
  assert.match(again, /Envoyé\./);
  assert.ok(![...kept.values()].some(v => /mari|frappe/.test(v)), "jamais les mots dans le stockage");
});

test("une réponse du coach effacée du téléphone ne se relit ni sur la page du bilan, ni dans ses données ; le coach la garde", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const { w, chk } = sent("Mon mari me frappe");
  const done = E.validateCheckin(w, { checkinId: chk.id, reply: { kind: "texte", text: "Je te crois. Le 3919 répond jour et nuit." } }, NOW - 60000);
  await load(done);
  assert.match(sp(page().text()), /La réponse de Léa .*Je te crois\. Le 3919 répond jour et nuit\./);
  const m = /** @type {any} */ (done.messages.find(x => x.clientId === "julie" && x.from === "coach" && x.ref && x.ref.type === "bilan" && x.ref.id === chk.id));
  const gone = E.hideMessage(done, { clientId: "julie", messageId: m.id }, NOW);
  await load(gone);
  const said = sp(page().text());
  assert.doesNotMatch(said, /3919 répond|Je te crois/);
  assert.match(said, /Léa a validé ton bilan .*Sa réponse est effacée de ton téléphone\./);
  assert.ok(!JSON.stringify(myDataExport(gone, "julie", NOW, true)).includes("Je te crois"));
  assert.ok(!myDataHtml(gone, "julie", NOW, "Europe/Paris").includes("Je te crois"));
  assert.ok(myDataHtml(done, "julie", NOW, "Europe/Paris").includes("Je te crois"), "avant de l'effacer, elle y est");
  assert.equal(/** @type {any} */ (gone.checkins.find(k => k.id === chk.id)).reply.text, "Je te crois. Le 3919 répond jour et nuit.");
});

test("chez le coach : la phrase est citée une fois, avec quoi faire ; la zone de réponse ne répète pas l'encart", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  /** @param {string} hard */
  const step = async hard => {
    const { w, chk } = sent(hard);
    await load(w);
    const r = rendu(() => html`<${MemoryNav} start="/coach/bilans"><${Screen}><${CheckinStep} w=${w} chk=${chk} client=${E.clientOf(w, "julie")} now=${NOW} flag=${null} last=${true} wide=${false} focus=${false}
      onValidate=${() => true} onArchive=${() => {}} onSkip=${() => {}} onOpenClient=${() => {}} /><//><//>`);
    return { said: sp(r.text()), draft: sp(r.nodes((/** @type {any} */ n) => n.type === "textarea").map((/** @type {any} */ n) => n.props.value).join(" ")) };
  };
  const harm = await step("Mon mari me frappe");
  assert.equal((harm.said.match(/Crois ses mots, sans juger/g) || []).length, 1, harm.said.slice(0, 1500));
  assert.equal((harm.said.match(/Ton copilote ne lit pas/g) || []).length, 1);
  assert.match(harm.draft, /Je te crois, et ce n'est pas ta faute/, "la réponse prête reste là");
  const food = await step("Je ne mange presque plus rien depuis dix jours");
  assert.match(food.said, /La réponse prête en parle d'abord, sans bravo ni chiffre de poids\./);
  assert.match(food.draft, /je commence par ce qui compte le plus|Avant les chiffres, toi/);
});
