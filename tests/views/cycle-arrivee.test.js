// @ts-check
// « Mon cycle menstruel » proposé dès l'arrivée : facultatif, éteint, privé. Allumé, l'accueil demande une fois les dernières règles ; un jour
// d'avant l'arrivée, noté après coup, n'est pas une absence.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { HEALTH_IDS } from "../../src/domain/health.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { addDays, tsAt } from "../../src/lib/dates.js";
import { html } from "../../src/lib/html.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { store } from "../../src/lib/store.js";
import { CycleOffer, offersCycle, startCycle } from "../../src/views/student/cycle-offer.js";
import { EffectBody } from "../../src/views/student/cycle-note.js";
import { draftFrom } from "../../src/views/student/join-draft.js";
import { joinWorld } from "../../src/views/student/onboarding.js";
import { TodayView } from "../../src/views/student/today.js";
import { awayDays } from "../../src/views/student/today-follow.js";
import { rendu } from "../rendu.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const TZ = "Europe/Paris", ID = "nadia", NO = Object.fromEntries(HEALTH_IDS.map(id => [id, false]));
const SHARE = { forme: true, corps: false, nutrition: false, photos: false };
const sp = (/** @type {unknown} */ s) => String(s ?? "").replace(/[\u00a0\u202f]/g, " ").replace(/\s+/g, " ").trim();
/** @param {number} t @param {any} [extra] @returns {World} */
const invited = (t, extra = {}) => E.addClient({ v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: ID } },
  { firstName: "Nadia", level: "essentiel", timezone: TZ, id: ID, templateId: "tpl-fullbody-debutant", ...extra }, t);
/** @param {World} w */
const nadia = w => /** @type {any} */ (E.clientOf(w, ID));

test("à l'arrivée : allumé, le suivi démarre sans date, avec sa pastille, et le coach n'en voit rien", () => {
  const t = tsAt("2026-11-02", 9, 0, TZ), at = (/** @type {any} */ a, /** @type {any} */ x = {}) => nadia(joinWorld(invited(t, x), { clientId: ID, firstName: "Nadia", answers: NO, share: SHARE, ...a }, t));
  const on = at({ cycle: true });
  assert.deepEqual([on.cycle.enabled, on.cycle.unsure, on.cycle.showOnHome, on.cycle.share, on.consent.cycle], [true, true, true, "rien", "rien"]);
  assert.ok(!(at({}).cycle || {}).enabled, "sans réponse, rien ne s'allume");
  assert.ok(!(at({ cycle: true, answers: { ...NO, grossesse: true } }).cycle || {}).enabled, "pas pendant une grossesse");
  assert.ok(!(at({ cycle: true }, { sex: "M" }).cycle || {}).enabled);
});

test("proposé à qui n'a pas dit être un homme, jamais pendant une grossesse, jamais deux fois ; l'interrupteur dit ce qu'il fait", async () => {
  assert.deepEqual([offersCycle(null, NO), offersCycle(/** @type {any} */ ({ sex: "F" }), {}), offersCycle(/** @type {any} */ ({ sex: "M" }), NO), offersCycle(null, { grossesse: true })], [true, true, false, false]);
  const t = tsAt("2026-11-02", 9, 0, TZ);
  assert.equal(offersCycle(nadia(startCycle(invited(t), ID, t)), NO), false, "déjà suivi");
  let on = false;
  const r = rendu(() => html`<${CycleOffer} on=${on} onChange=${(/** @type {boolean} */ v) => { on = v; }} coach="Léa" />`);
  assert.match(sp(r.text()), /Mon cycle menstruel .*Facultatif, et Léa ne le voit pas\. Les jours difficiles, ta séance s'allège\./);
  await r.tap("Suivre mon cycle menstruel");
  assert.equal(on, true);
  assert.doesNotMatch(sp(rendu(() => html`<${CycleOffer} on=${false} onChange=${() => {}} />`).text()), /ne le voit pas/, "sans coach, on n'en parle pas");
});

test("le brouillon de l'accueil garde l'interrupteur, et seulement s'il est allumé", () => {
  const now = tsAt("2026-11-02", 9, 0, TZ), raw = { clientId: ID, step: 2, name: "Nadia", answers: NO, zones: [], share: {}, at: now };
  assert.equal(draftFrom({ ...raw, cycle: true }, ID, now)?.cycle, true);
  for (const cycle of [undefined, false, "oui", 1]) assert.equal("cycle" in (draftFrom({ ...raw, cycle }, ID, now) || {}), false);
});

test("sur l'accueil : « C'était quand, tes dernières règles ? », puis plus rien quand un jour est noté, et jamais « Bon retour » le jour de l'arrivée", async () => {
  const now = Date.now(), w = joinWorld(invited(now), { clientId: ID, firstName: "Nadia", answers: NO, share: SHARE, cycle: true }, now), today = E.todayOf(nadia(w), now);
  const read = async (/** @type {World} */ x) => { await store.init(x).catch(() => {}); return sp(rendu(() => html`<${MemoryNav} start="/suivi"><${TodayView} base="/suivi" mode="suivi" /><//>`).text()); };
  assert.match(await read(w), /Mon cycle C'était quand, tes dernières règles \?/);
  const noted = E.logCycle(w, { clientId: ID, date: addDays(today, -6), flow: "moyen" }, now), text = await read(noted);
  assert.doesNotMatch(text, /tes dernières règles/);
  assert.match(text, /Jour 7/);
  assert.doesNotMatch(text, /Bon retour/);
  assert.equal(awayDays(noted, nadia(noted), today), null);
  assert.equal(awayDays(noted, nadia(noted), addDays(today, 1)), 0, "le lendemain non plus");
});

test("sans coach non plus : ses dernières règles, notées à l'arrivée, ne font pas une absence", () => {
  const today = "2026-11-02", t = tsAt(today, 9, 0, TZ), w0 = invited(t), c = nadia(w0), { invite: _, ...alone } = c;
  const w = E.logCycle(startCycle(/** @type {any} */ ({ ...w0, coach: null, clients: [{ ...alone, since: today }] }), ID, t), { clientId: ID, date: "2026-10-27", flow: "moyen" }, t);
  assert.equal(awayDays(w, nadia(w), today), null);
  assert.equal(awayDays(w, nadia(w), addDays(today, 1)), 0);
  assert.equal(awayDays(w, nadia(w), addDays(today, 4)), 3, "une vraie absence compte toujours");
});

test("sa toute première séance, un jour de crampes : déjà courte, et des charges légères (rien n'a encore de quoi monter)", () => {
  const now = tsAt("2026-11-02", 9, 0, TZ), w = E.logCycle(joinWorld(invited(now), { clientId: ID, firstName: "Nadia", answers: NO, share: SHARE, cycle: true }, now), { clientId: ID, date: "2026-11-02", flow: "moyen", feel: 1, signs: ["crampes"] }, now);
  const fx = /** @type {any} */ (E.cycleEffect(w, ID, now));
  assert.deepEqual([fx.by, fx.plan.discovery, fx.plan.mode, fx.sets.from === fx.sets.to], [true, true, "prudente", true]);
  assert.match(fx.plan.modeWhy, /^Crampes aujourd'hui : .*des charges légères\.$/);
  const said = sp(rendu(() => html`<${EffectBody} fx=${fx} />`).text());
  assert.match(said, /Déjà en version courte Des charges légères/);
  assert.doesNotMatch(said + fx.plan.modeWhy, /ne montent pas/);
});
