// @ts-check
// Choisir ses habitudes : la feuille (shared/habits-edit.js), le lien d'invitation (clé `h`), qui peut les choisir (my-habits.js), et ce
// que l'élève lit de leur partage (privacy-scopes.js, share-ask.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { HABIT_IDEAS } from "../../src/domain/habits.js";
import { habitRows } from "../../src/views/shared/habits-edit.js";
import { decodeInvite, inviteLink, inviteOf, inviteWorld } from "../../src/views/shared/invite-link.js";
import { canPickHabits, habitsSummary } from "../../src/views/student/my-habits.js";
import { consentReceipt, mealsWhat, seenLine, scopeOf, sharedSummary } from "../../src/views/student/privacy-scopes.js";
import { hiddenWords, shareReceipt } from "../../src/views/student/share-ask.js";
import { habitLine } from "../../src/views/coach/client-habits.js";
import { linkOf } from "../../src/views/coach/invite-data.js";
import { ficheTab } from "../../src/views/coach/queue-logic.js";
import { DEMO_SEED } from "../../src/config.js";
import { simulate } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";

/** @type {any} */ (globalThis).location = { origin: "https://exemple.test", pathname: "/app/", href: "https://exemple.test/app/" };
const BASE = "https://exemple.test/app/", NOW = tsAt("2026-12-21", 9, 30, "Europe/Paris");
/** @param {string} link @returns {Record<string, string>} */
const paramsOf = link => Object.fromEntries(new URLSearchParams(link.split("?").slice(1).join("?")));
/** @param {string[]} [habits] @returns {any} */
const inv = habits => ({ coach: { firstName: "Léa", lastName: "Martin", accent: "#6C5CE7" }, welcome: "Bienvenue !",
  student: { firstName: "Emma", level: "essentiel", goal: "remise_en_forme", templateId: "tpl-fullbody-debutant", nutrition: "aucune", ...(habits ? { habits } : {}) } });

test("la feuille : celles en place, puis celles du coach, puis des idées ; jamais deux fois la même ligne", () => {
  const r = habitRows(["Dormir 7 h", "Lire 10 pages"], ["10 000 pas", "dormir 7h", "Boire 1,5 L d'eau"]);
  assert.deepEqual(r.now, ["Dormir 7 h", "Lire 10 pages"]);
  assert.deepEqual(r.mine, ["10 000 pas"], "ni celle en place, ni une idée de la liste d'en dessous");
  assert.ok(!r.ideas.includes("Dormir 7 h") && r.ideas.includes("Boire 1,5 L d'eau"));
  const all = [...r.now, ...r.mine, ...r.ideas];
  assert.equal(new Set(all).size, all.length);
});

test("lien d'invitation : une idée tient en une lettre, une phrase libre passe telle quelle, un ancien lien n'en a pas", () => {
  const mine = ["Boire 1,5 L d'eau", "Pas d'écran après 22 h", "Manger sans téléphone ~ midi & soir", "É"];
  const link = inviteLink(inv(mine), BASE), back = decodeInvite(paramsOf(link));
  assert.ok(back);
  assert.deepEqual(back.student.habits, ["Boire 1,5 L d'eau", "Pas d'écran après 22 h", "Manger sans téléphone - midi & soir"], "« ~ » sépare : il devient un tiret ; une lettre inconnue est ignorée");
  assert.match(inviteLink(inv(HABIT_IDEAS.map(i => i.text)), BASE), /[?&]h=e~p~m~d~f~r~t~s(?:&|$)/);
  const none = decodeInvite(paramsOf(inviteLink(inv(), BASE)));
  assert.ok(none && !("habits" in none.student));
  assert.doesNotMatch(inviteLink(inv(), BASE), /[?&]h=/);
  const w = inviteWorld(/** @type {any} */ (back), NOW, "Europe/Paris");
  assert.deepEqual(w.clients.find(c => c.id === w.me.clientId)?.habits, back.student.habits, "elles attendent l'élève sur son téléphone");
  assert.equal(inviteOf(w)?.student.habits?.length, 3, "et suivent son suivi quand il passe sur un autre appareil");
});

test("du coach au lien, et retour : les mêmes habitudes", () => {
  const w0 = simulate({ now: NOW, seed: DEMO_SEED });
  const w = E.addClient(w0, { firstName: "Emma", level: "essentiel", format: "distance", templateId: "tpl-fullbody-debutant", id: "cli_emma", habits: ["8 000 pas", "Lire 10 pages"] }, NOW);
  const c = w.clients.find(x => x.id === "cli_emma");
  const link = linkOf(w, /** @type {any} */ (c));
  assert.match(link, /[?&]h=p~Lire/);
  assert.deepEqual(decodeInvite(paramsOf(link))?.student.habits, ["8 000 pas", "Lire 10 pages"]);
});

test("qui les choisit : l'élève sans coach et l'élève invité ; jamais à la place d'un coach qui voit tout ici", () => {
  const demo = simulate({ now: NOW, seed: DEMO_SEED });
  assert.equal(canPickHabits(demo), false);
  assert.equal(canPickHabits(null), false);
  assert.equal(canPickHabits({ ...demo, coach: null }), true);
  assert.equal(canPickHabits(inviteWorld(/** @type {any} */ (decodeInvite(paramsOf(inviteLink(inv(), BASE)))), NOW, "Europe/Paris")), true, "rien de ce que règle son coach n'arrive sur ce téléphone");
  assert.equal(habitsSummary(/** @type {any} */ ({ habits: ["8 000 pas", "Dormir 7 h"] })), "8 000 pas et Dormir 7 h");
  assert.match(habitsSummary(/** @type {any} */ ({ habits: ["a", "b", "c"] })), /^3 habitudes à cocher chaque jour$/);
  assert.match(habitsSummary(/** @type {any} */ ({})), /à cocher chaque jour/);
});

test("ce que l'élève lit : le partage des repas montre aussi ses habitudes, et c'est écrit", () => {
  assert.equal(scopeOf("nutrition").title, "Repas");
  assert.equal(scopeOf("nutrition", true).title, "Repas et habitudes");
  for (const m of ["aucune", "habitudes", "calories", "macros"]) {
    assert.match(mealsWhat(m, true), /habitudes que tu coches/);
    assert.doesNotMatch(mealsWhat(m), /habitude/);
  }
  const on = { forme: true, corps: true, nutrition: true, photos: false }, off = { ...on, nutrition: false };
  assert.equal(sharedSummary(on, false, true), "Séances, questionnaire santé, forme, poids, mensurations, repas et habitudes");
  assert.equal(seenLine(off, false, true), "Tout, sauf repas, habitudes et photos");
  assert.equal(consentReceipt("nutrition", true, "Léa", false, true), "Léa voit maintenant tes repas et tes habitudes.");
  assert.equal(consentReceipt("nutrition", false, "Léa", false, true), "Léa ne voit plus tes repas ni tes habitudes.");
  assert.equal(consentReceipt("nutrition", false, "Léa", true, true), "Partage de tes repas et de tes habitudes retiré.");
  assert.equal(consentReceipt("corps", false, "Léa", false, true), "Léa ne voit plus ton poids ni tes mensurations.");
});

test("redonner le partage : ce qui est resté privé est nommé, repas, habitudes ou les deux", () => {
  assert.equal(hiddenWords("nutrition", { n: 12, hab: true }, true), "mes 12 repas et mes habitudes");
  assert.equal(hiddenWords("nutrition", { n: 1, hab: false }), "ton repas");
  assert.equal(hiddenWords("nutrition", { n: 0, hab: true }, true), "mes habitudes cochées");
  assert.equal(hiddenWords("corps", { n: 21, hab: false }, true), "mes 21 pesées");
  assert.equal(shareReceipt("nutrition", { n: 0, hab: true }, false, "Léa", false, true), "Léa voit maintenant tes repas et tes habitudes. Tes habitudes cochées sans partage restent pour toi.");
  assert.equal(shareReceipt("nutrition", { n: 12, hab: true }, false, "Léa", false, true), "Léa voit maintenant tes repas et tes habitudes. Tes 12 repas et tes habitudes notés sans partage restent pour toi.");
  assert.equal(shareReceipt("nutrition", { n: 12, hab: true }, true, "Léa", false, true), "Léa voit maintenant tes repas et tes habitudes, ceux d'avant compris.");
  assert.equal(shareReceipt("corps", { n: 21, hab: false }, true, "Léa", false), "Léa voit maintenant ton poids et tes mensurations, avec tes 21 pesées d'avant.");
  assert.equal(shareReceipt("corps", { n: 1, hab: false }, false, "Léa", false), "Léa voit maintenant ton poids et tes mensurations. Ta pesée notée sans partage reste pour toi.");
});

test("fiche du coach : ce que dit chaque habitude, et l'adresse de la section", () => {
  assert.equal(habitLine({ done: 5, ever: true }), "5 jours cochés sur les 7 derniers");
  assert.equal(habitLine({ done: 1, ever: true }), "1 jour coché sur les 7 derniers");
  assert.equal(habitLine({ done: 0, ever: true }), "Pas cochée ces 7 derniers jours");
  assert.equal(habitLine({ done: 0, ever: false }), "Pas encore cochée");
  assert.equal(ficheTab("habitudes").tab, "dossier"); assert.equal(ficheTab("nutrition").tab, "nutrition");
});
