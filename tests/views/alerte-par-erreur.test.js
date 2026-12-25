// @ts-check
// Le bouton « Urgence » touché par erreur (EL1-08) : on doit pouvoir le dire tout de suite, là où l'app demande « C'était quoi ? », et la
// sortie de l'écran rouge se voit sans défiler. Vu en vrai : « J'ai compris » touché trop vite, puis aucun moyen de dire l'erreur ; la
// journée bloquée, et le coach alerté pour rien.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { html } from "../../src/lib/html.js";
import { store } from "../../src/lib/store.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { Screen, StopScreen } from "../../src/ui/screen.js";
import * as E from "../../src/engine/index.js";
import { StudentShell } from "../../src/views/student/shell.js";
import { rendu } from "../rendu.js";
import { closeReal, openReal } from "../lib/vrais-mondes.js";
import { A, EV, clean, running } from "../lib/seance-ouverte.js";

const g = /** @type {any} */ (globalThis);
before(async () => { await openReal(); g.requestAnimationFrame = () => 0; });
after(() => { closeReal(); delete g.requestAnimationFrame; });

const at = (/** @type {string} */ to) => rendu(() => html`<${Screen}><${MemoryNav} start=${`/suivi${to}`}><${StudentShell} base="/suivi" mode="suivi" /><//><//>`, { layout: true });
/** Un bouton qui ouvre une question : on n'attend pas sa réponse. @param {ReturnType<typeof at>} v @param {string} label */
const ask = (v, label) => { const b = v.nodes(n => n.type === "button" && clean(n.text) === label); assert.equal(b.length, 1, `« ${label} » : ${v.text().slice(0, 600)}`); return v.act(() => { void b[0].props.onClick(EV); }); };
const alerts = () => E.alertsOf(E.daysOf(store.get(), "julie")[E.todayOf(store.get().clients[0], Date.now())]);
/** Séance en cours, une série faite, bouton rouge touché, « J'ai compris » aussi. */
const pressed = async () => {
  const w = running([A]), now = Date.now(), logId = E.todayFor(w, "julie", now)?.logId || "";
  await store.init(E.reportAlert(w, { clientId: "julie", kind: "signe", source: "bouton", logId }, now));
};

for (const [where, to] of [["la séance arrêtée", "/seance/aujourdhui"], ["Aujourd'hui", ""]]) {
  test(`${where} : « C'était une erreur » retire l'alerte, après la question de sécurité, et la séance reprend`, async () => {
    await pressed();
    assert.ok(!E.todayFor(store.get(), "julie", Date.now())?.inProgress, "le bouton rouge arrête la séance");
    const v = at(to);
    assert.match(v.text(), /C'était quoi \? .*C'était une erreur/);
    await ask(v, "C'était une erreur");
    assert.match(v.text(), /Pas de malaise, pas de douleur dans la poitrine, pas de souffle anormal \?/);
    assert.equal(alerts().filter(a => a.withdrawnAt).length, 0, "rien n'est retiré avant la réponse");
    await v.tap("Aucun de ces signes");
    assert.equal(alerts().filter(a => a.withdrawnAt).length, 1);
    assert.equal(E.todayFor(store.get(), "julie", Date.now())?.inProgress, true);
    assert.match(store.get().messages.map(m => m.text || "").join(" "), /bouton d'urgence touché par erreur/, "le coach le lit dans le fil");
  });
  test(`${where} : « J'ai un de ces signes » garde l'alerte et rouvre l'écran du 15`, async () => {
    await pressed();
    const v = at(to);
    await ask(v, "C'était une erreur");
    await v.tap("J'ai un de ces signes");
    assert.equal(alerts().filter(a => a.withdrawnAt).length, 0);
    assert.equal(v.nodes(n => n.props.role === "alertdialog").length, 1, v.text().slice(0, 300));
    assert.ok(v.nodes(n => n.type === "a" && n.props.href === "tel:15").length >= 1);
  });
}

test("écran rouge : « J'ai compris » et « J'ai appuyé par erreur » restent au bas de l'écran, sans défiler", () => {
  const css = readFileSync(new URL("../../src/views/student/student-a.css", import.meta.url), "utf8");
  assert.match(css, /\.stop \.sa-stop-out \{ position: sticky; bottom: 0;/);
  const v = rendu(() => html`<${StopScreen} kind="autre" mistake=${{ onMistake: () => true, note: "" }} onClose=${() => {}} />`);
  const out = v.nodes(n => n.props.class === "sa-stop-out");
  assert.equal(out.length, 1);
  assert.match(clean(out[0].text), /^J'ai compris J'ai appuyé par erreur$/);
});

test("écran rouge : une question à la fois ; pendant « Pas de malaise… ? », « J'ai compris » attend", async () => {
  const v = rendu(() => html`<${StopScreen} kind="autre" mistake=${{ onMistake: () => true, note: "L'alerte sera retirée." }} onClose=${() => {}} />`);
  await v.tap("J'ai appuyé par erreur");
  assert.deepEqual(v.nodes(n => n.type === "button").map(n => clean(n.text)), ["J'ai un de ces signes", "Aucun de ces signes"]);
  await v.tap("J'ai un de ces signes");
  assert.deepEqual(v.nodes(n => n.type === "button").map(n => clean(n.text)), ["J'ai compris", "J'ai appuyé par erreur"]);
});

test("« C'est de toi que tu parles ? » vient juste sous les numéros, avant les consignes : ses deux réponses se voient sans défiler (EL1-35)", async () => {
  let said = 0, closed = 0;
  const me = { question: "C'est de toi que tu parles ?", yes: "Oui, préviens Léa", no: "Non", note: "Si c'est oui : repos aujourd'hui.", onYes: () => { said++; } };
  const v = rendu(() => html`<${StopScreen} kind="poitrine" mistake=${{ me }} onClose=${() => { closed++; }} />`);
  const read = v.text(), at114 = read.indexOf("Écrire au 114"), ask = read.indexOf("C'est de toi que tu parles"), steps = read.indexOf(clean(v.nodes(n => n.type === "li")[0].text));
  assert.ok(at114 >= 0 && at114 < ask && ask < steps, `numéros ${at114}, question ${ask}, consignes ${steps} : ${read.slice(0, 700)}`);
  assert.deepEqual(v.nodes(n => n.type === "button").map(n => clean(n.text)), ["Oui, préviens Léa", "Non"], "une seule question, pas de « J'ai compris »");
  await v.tap("Oui, préviens Léa");
  assert.deepEqual([said, closed], [1, 1]);
});
