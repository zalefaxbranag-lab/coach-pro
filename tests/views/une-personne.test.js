// @ts-check
// « Aujourd'hui » : les sujets d'une même personne sous un seul nom, et un seul nombre pour la phrase, la pastille et la liste (RC1-17) ; une
// douleur écrite dans un bilan se lit dès la liste (EL1-09) ; « à valider » ne compte que ce qui est envoyé (RC1-40) ; des chiffres vrais
// (RC1-20), des mots clairs (RC1-19, RC1-27, RC1-36). Les vrais écrans, sans navigateur.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { addDays, dayKey, mondayOf, tsAt } from "../../src/lib/dates.js";
import { html } from "../../src/lib/html.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { store } from "../../src/lib/store.js";
import { HEALTH_IDS } from "../../src/domain/health.js";
import { queueBadge } from "../../src/views/coach/badges.js";
import { AutopilotView } from "../../src/views/coach/autopilot.js";
import { ClientView } from "../../src/views/coach/client.js";
import { PauseSheet } from "../../src/views/coach/client-status.js";
import { trendsSay } from "../../src/views/coach/client-trends.js";
import { byPerson, roomOf, setSplit } from "../../src/views/coach/queue-lines.js";
import { QueueView } from "../../src/views/coach/queue.js";
import { rendu } from "../rendu.js";
import { closeReal, coachWorld, openReal } from "../lib/vrais-mondes.js";

/** @typedef {import("../../src/lib/types.js").World} World */
before(openReal);
after(closeReal);
const TZ = "Europe/Paris", MIN = 60000, DAY = 86400000, NOW = Date.now(), TODAY = dayKey(NOW, TZ);
const sp = (/** @type {unknown} */ s) => String(s ?? "").replace(/[\u00a0\u202f]/g, " ").replace(/\s+/g, " ").trim();
/** @param {any} View @param {World} w @param {string} [path] */
const show = async (View, w, path = "/coach") => {
  await store.init({ ...w, ns: "test" }).catch(() => {});
  return rendu(() => html`<${MemoryNav} start=${path}><${View} base="/coach" /><//>`);
};
/** Les lignes montrées, dans l'ordre : leur carte, leur titre entier (lu à voix haute), le nom et la phrase écrits. @param {ReturnType<typeof rendu>} r */
const rows = r => {
  const all = r.nodes(), from = all.flatMap((n, i) => (n.props["data-card"] ? [i] : []));
  return from.map((i, j) => {
    const own = all.slice(i, from[j + 1]), of = (/** @type {RegExp} */ cls) => own.find(x => cls.test(String(x.props.class || "")));
    return { id: String(all[i].props["data-card"]), title: sp(of(/^ca-hit$/)?.props["aria-label"]), name: sp(of(/^ca-item-name$/)?.text), say: sp(of(/^ca-item-say /)?.text) };
  });
};
/** Ouvrir une ligne, par son titre. @param {ReturnType<typeof rendu>} r @param {RegExp} title */
const open = async (r, title) => {
  const hit = r.nodes(n => n.props.class === "ca-hit" && title.test(sp(n.props["aria-label"])))[0];
  assert.ok(hit, `pas de ligne ${title}`);
  await r.act(() => hit.props.onClick({ currentTarget: null }));
};
/** Le nombre de la phrase du haut. @param {ReturnType<typeof rendu>} r */
const said = r => Number((sp(r.text()).match(/(\d+) choses? à voir\./) || [])[1]);
const unfold = async (/** @type {ReturnType<typeof rendu>} */ r) => { if (/Voir les \d+ autres/.test(r.text())) await r.tap(/Voir les \d+ autres/); };

test("RC1-17 : deux sujets de Julie : un seul visage, un seul nom, l'un sous l'autre ; la phrase et la pastille comptent les lignes", async () => {
  let w = E.reportPain(coachWorld(), { clientId: "julie", zone: "bas_dos", score: 6 }, NOW - 50 * MIN);
  w = E.sendMessage(w, { clientId: "julie", from: "eleve", kind: "texte", text: "Je peux remplacer les squats ?" }, NOW - 30 * MIN);
  const r = await show(QueueView, w), n = said(r);
  await unfold(r);
  const all = rows(r), cards = E.queue(w, Date.now()), who = (/** @type {string} */ id) => cards.find(c => c.id === id)?.clientId || id;
  assert.equal(all.length, n, "la phrase dit combien de lignes on voit");
  assert.equal(queueBadge(store.get(), Date.now()), n, "la pastille aussi");
  const people = all.map(x => who(x.id)).filter((x, i, l) => x !== l[i - 1]);
  assert.equal(new Set(people).size, people.length, `chacun une seule fois : ${people.join(", ")}`);
  const julie = all.filter(x => who(x.id) === "julie");
  assert.ok(julie.length >= 2, JSON.stringify(all.map(x => x.title)));
  assert.match(julie[0].title, /^Julie a mal au bas du dos \(6\/10\)/, "à la place du plus grave");
  assert.deepEqual(julie.map(x => x.name), ["Julie", ...julie.slice(1).map(() => "")], "son nom, une fois");
  const ask = julie.find(x => /remplacer les squats/.test(x.say));
  assert.equal(ask?.say, "« Je peux remplacer les squats ? »");
  assert.match(String(ask?.title), /Julie t'a écrit/, "lu à voix haute, le titre garde son nom");
  // Ouverte, la suivante a son geste, avec son nom ; toujours un seul bouton plein.
  const last = all[all.length - 1];
  await open(r, new RegExp(`^${last.title.slice(0, 12)}`));
  assert.deepEqual(rows(r).map(x => x.id), all.map(x => x.id), "rien ne bouge");
  assert.equal(r.nodes(x => x.type === "button" && /\bprimary\b/.test(String(x.props.class || ""))).length, 1);
});

test("RC1-17 : retour de dix jours : repliées ou dépliées, une par une ou ensemble, le même nombre partout", async () => {
  const w = /** @type {World} */ ({ ...simulate({ now: NOW - 10 * DAY }), ns: "pro" }), r = await show(QueueView, w), n = said(r);
  const hidden = Number((sp(r.text()).match(/Voir les (\d+) autres/) || [])[1] || 0);
  assert.ok(hidden > 1, "assez de lignes pour en replier");
  assert.equal(rows(r).length + hidden, n);
  await unfold(r);
  assert.equal(rows(r).length, n);
  assert.equal(queueBadge(store.get(), Date.now()), n);
  // « Une par une » : une ligne par séance, et la pastille le sait.
  const group = rows(r).find(x => /^c-act-abs-groupe/.test(x.id));
  assert.ok(group, "des séances en présentiel à noter");
  await open(r, /séances en présentiel/);
  await r.tap(/^Une par une$/);
  const apart = rows(r).length;
  const now = said(r), badge = queueBadge(store.get(), Date.now(), true);
  setSplit(false);
  assert.ok(apart > n, `${n} → ${apart}`);
  assert.deepEqual([now, badge], [apart, apart]);
});

test("RC1-17 : l'ordre et le pli : la personne prend la place de son sujet le plus grave ; sécurité, questions et la fin d'un groupe restent visibles", () => {
  const c = (/** @type {string} */ id, /** @type {string} */ clientId, type = "activite", ref = {}) => ({ id, card: /** @type {any} */ ({ id, clientId, type, ref }) }), g = (/** @type {string} */ id) => ({ id, card: null });
  const list = byPerson([c("a1", "a", "securite"), c("b1", "b", "question"), g("~bilans"), c("a2", "a"), c("m", "b", "activite", { clientIds: ["a", "b"] }), c("c1", "c"), c("b2", "b", "bravo"), c("one", "c", "activite", { clientIds: ["c"] })]);
  assert.deepEqual(list.map(x => `${x.next ? "+" : ""}${x.id}`), ["a1", "+a2", "b1", "+b2", "~bilans", "m", "c1", "+one"]);
  const many = Array.from({ length: 12 }, (_, i) => c(`x${i}`, `p${i}`));
  assert.equal(roomOf(many), 7);
  assert.equal(roomOf(many.slice(0, 8)), 8, "une seule ligne ne se replie pas");
  assert.equal(roomOf(many.map((x, i) => (i === 7 || i === 8 ? { ...x, next: true } : x))), 9, "un groupe ne se coupe pas en deux");
  assert.equal(roomOf(many.map((x, i) => (i === 9 ? c("q", "p9", "question") : x))), 12, "une question ne se replie jamais");
});

/** Nadia, arrivée il y a quinze jours, et son bilan. @param {any} [more] */
function sent(more = {}) {
  const w = coachWorld(), c = /** @type {any} */ (E.clientOf(w, "julie")), week = addDays(mondayOf(TODAY), -7);
  const bare = /** @type {World} */ ({ ...w, clients: [c], messages: [], decisions: [], cards: {}, checkins: [] });
  return E.submitCheckin(bare, { clientId: "julie", week, answers: { energy: 3, hunger: 3, stress: 3, sleep: 3, ...more } }, NOW - 40 * MIN);
}

test("EL1-09 : « mal au dos » écrit dans un bilan : la ligne des bilans le cite, au lieu de « Environ 2 min en tout »", async () => {
  const line = async (/** @type {any} */ more) => { const x = rows(await show(QueueView, sent(more))).find(y => y.id === "~bilans"); return [x?.name, x?.say]; };
  assert.deepEqual(await line({ win: "Trois séances", hard: "Mal au dos depuis mercredi" }), ["1 bilan à valider", "Julie : « Mal au dos depuis mercredi »"]);
  assert.match(String((await line({ win: "Trois séances", hard: "Le froid" }))[1]), /^Environ \d+ min en tout$/);
});

test("RC1-40 : préparé par l'app, pas encore envoyé : ce bilan n'est pas « à valider »", async () => {
  const w = sent(), chk = w.checkins[0], quiet = /** @type {World} */ ({ ...w, checkins: [{ ...chk, answers: undefined, submittedAt: undefined }] });
  assert.equal(E.pendingCheckins(w, NOW).length, 1);
  assert.equal(E.pendingCheckins(quiet, NOW).length, 0);
  assert.equal(E.queue(quiet, NOW).some(c => c.type === "bilan"), false);
  assert.doesNotMatch(E.clientState(quiet, "julie", NOW).sentence, /[Bb]ilan/);
  assert.equal(rows(await show(QueueView, quiet)).some(x => x.id === "~bilans"), false);
});

test("RC1-19 : « Déjà fait » vide ne dit pas que tout le monde a suivi son plan ; ce qui attend n'est pas « à suivre »", async () => {
  const w = /** @type {World} */ ({ ...coachWorld(), decisions: [], cards: {} }), r = await show(AutopilotView, w);
  assert.doesNotMatch(r.text(), /sans accroc|suivi leur plan/);
  assert.match(sp(r.text()), /Par l'app, toute seule Cette semaine : /);
});

test("RC1-20 : la fiche compte les séances déjà passées, pas celles de demain", () => {
  // Arrivée lundi, trois séances par semaine : celle de lundi faite, les autres à venir.
  const MON = "2027-01-04", t = (/** @type {string} */ k, h = 9, m = 0) => tsAt(k, h, m, TZ);
  let w = /** @type {World} */ ({ ...coachWorld(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {} });
  w = E.addClient(w, { id: "nadia", firstName: "Nadia", timezone: TZ, level: "complet", format: "distance" }, t(MON, 7));
  w = E.acceptInvite(w, { code: /** @type {any} */ (E.clientOf(w, "nadia")).invite.code }, t(MON, 7, 30));
  w = E.assignProgram(w, { templateId: "tpl-fullbody-debutant", clientIds: ["nadia"], id: "prg" }, t(MON, 7, 40));
  w = E.startSession(w, { clientId: "nadia" }, t(MON, 18));
  const it = E.todayFor(w, "nadia", t(MON, 18, 1))?.items.find(i => i.sets.length);
  assert.ok(it);
  w = E.finishSession(E.logSet(w, { clientId: "nadia", itemId: it.itemId, ...(it.unit === "sec" ? { sec: 30 } : { reps: 10 }) }, t(MON, 18, 10)), { clientId: "nadia", rpe: 6 }, t(MON, 18, 40));
  const on = (/** @type {string} */ k) => sp(trendsSay(w, /** @type {any} */ (E.clientOf(w, "nadia")), t(k, 20)));
  assert.match(on(MON), /^1 séance sur 1 depuis son arrivée/);
  assert.match(on("2027-01-07"), /^1 séance sur 2 depuis son arrivée/, "celle de mercredi est passée, pas faite");
});

test("RC1-20 : une forme notée un seul jour n'est pas une moyenne", () => {
  const w0 = coachWorld(), c = /** @type {any} */ (E.clientOf(w0, "julie")), week = addDays(mondayOf(TODAY), -7);
  const base = /** @type {World} */ ({ ...w0, clients: [c], messages: [], decisions: [], cards: {}, checkins: [], days: { julie: {} } });
  const form = (/** @type {World} */ w, /** @type {number} */ i) => E.saveReadiness(w, { clientId: "julie", sleep: 3, energy: 3, motivation: 3, pain: null }, tsAt(addDays(week, i), 8, 0, TZ));
  const bilan = (/** @type {World} */ w) => E.submitCheckin(w, { clientId: "julie", week, answers: { energy: 2, hunger: 3, stress: 4, sleep: 2 } }, NOW - 40 * MIN).checkins[0];
  const one = bilan(form(base, 1)), two = bilan(form(form(base, 1), 3));
  assert.doesNotMatch(one.summary.text, /en moyenne/);
  assert.equal(one.metrics.readinessAvg, undefined);
  assert.match(two.summary.text, /[Ff]orme du jour plutôt bonne en moyenne/);
  assert.ok(Number(two.metrics.readinessAvg) > 2);
});

test("RC1-27 : la pause se choisit par sa fin : « Reprise dans 1 semaine »", async () => {
  const w = coachWorld(), c = /** @type {any} */ (E.clientOf(w, "julie"));
  const r = rendu(() => html`<${MemoryNav} start="/coach"><${PauseSheet} w=${w} client=${c} now=${NOW} onClose=${() => {}} /><//>`);
  for (const t of ["Reprise dans 1 semaine", "Reprise dans 2 semaines", "Reprise dans 1 mois"]) assert.ok(sp(r.text()).includes(t), t);
  assert.doesNotMatch(sp(r.text()), /(?<!Reprise )[Dd]ans \d semaine/);
});

test("RC1-36 : une réponse de santé à voir se dit sur l'onglet « Infos », pas « Infos 1 »", async () => {
  const w = E.answerHealth(coachWorld(), { clientId: "julie", answers: Object.fromEntries(HEALTH_IDS.map((id, i) => [id, i === 0])) }, NOW - 40 * MIN);
  const r = await show(ClientView, w, "/coach/eleve/julie"), tab = r.nodes(n => n.type === "button" && n.props["aria-pressed"] !== undefined && /^Infos/.test(sp(n.text)))[0];
  assert.ok(tab);
  assert.match(sp(tab.text), /\(santé à voir\)$/);
  assert.doesNotMatch(sp(tab.text), /\d/);
});
