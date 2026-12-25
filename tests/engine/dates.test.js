// @ts-check
// Journée qui commence à 4 h (fuseau de l'élève), changements d'heure (Paris, New York), Tokyo : jours et séances.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { tsAt, addDays } from "../../src/lib/dates.js";
import { momentTxt } from "../../src/engine/words.js";

/** @typedef {import("../../src/lib/types.js").World} World */

/** @param {string} tz */
const client = tz => /** @type {any} */ ({ id: "x", timezone: tz });
/** @param {string} iso @param {string} tz */
const dayOf = (iso, tz) => E.todayOf(client(tz), Date.parse(iso));

/** @type {Map<string, Intl.DateTimeFormat>} */
const FMT = new Map();
/** Calcul indépendant : date locale (Intl), moins un jour avant 4 h. @param {number} ts @param {string} tz */
function expectedDay(ts, tz) {
  let f = FMT.get(tz);
  if (!f) { f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }); FMT.set(tz, f); }
  const parts = Object.fromEntries(f.formatToParts(new Date(ts)).map(p => [p.type, p.value]));
  const d = new Date(Date.UTC(+parts.year, +parts.month - 1, +parts.day));
  if (+parts.hour < 4) d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

test("bascule de 4 h : 3 h 59 appartient encore à la veille", () => {
  // Paris, hiver (UTC+1)
  assert.equal(dayOf("2026-01-15T02:59:00Z", "Europe/Paris"), "2026-01-14");
  assert.equal(dayOf("2026-01-15T03:00:00Z", "Europe/Paris"), "2026-01-15");
  // Paris, été (UTC+2)
  assert.equal(dayOf("2026-06-15T01:59:00Z", "Europe/Paris"), "2026-06-14");
  assert.equal(dayOf("2026-06-15T02:00:00Z", "Europe/Paris"), "2026-06-15");
  // Minuit passé, avant 4 h : toujours la veille.
  assert.equal(dayOf("2026-06-14T23:30:00Z", "Europe/Paris"), "2026-06-14");
});

test("« Lien ouvert cette nuit, 1 h 30 » : jamais « ce soir, 1 h 30 » ; le matin commence à 4 h", () => {
  const tz = "Europe/Paris", at = (/** @type {string} */ d, /** @type {number} */ h, m = 0) => tsAt(d, h, m, tz), said = (/** @type {number} */ ts, /** @type {number} */ now) => momentTxt(ts, now, tz).replace(/[\u00a0\u202f]/g, " ");
  assert.equal(said(at("2026-12-25", 1, 30), at("2026-12-25", 1, 31)), "cette nuit, 1 h 30");
  assert.equal(said(at("2026-12-25", 1, 30), at("2026-12-25", 9)), "cette nuit, 1 h 30", "lu le lendemain matin");
  assert.equal(said(at("2026-12-25", 3, 59), at("2026-12-25", 9)), "cette nuit, 3 h 59");
  assert.equal(said(at("2026-12-25", 4, 5), at("2026-12-25", 9)), "ce matin, 4 h 05");
  assert.equal(said(at("2026-12-24", 23, 40), at("2026-12-24", 23, 50)), "ce soir, 23 h 40");
  assert.equal(said(at("2026-12-24", 23, 40), at("2026-12-25", 9)), "hier soir, 23 h 40");
  assert.equal(said(at("2026-12-24", 14, 5), at("2026-12-24", 20)), "cet après-midi, 14 h 05");
});

test("changement d'heure à Paris : mars et octobre", () => {
  // 29 mars 2026 : 2 h → 3 h. 3 h 59 (heure d'été) = 1 h 59 UTC ; 4 h = 2 h UTC.
  assert.equal(dayOf("2026-03-29T01:59:00Z", "Europe/Paris"), "2026-03-28");
  assert.equal(dayOf("2026-03-29T02:00:00Z", "Europe/Paris"), "2026-03-29");
  assert.equal(dayOf("2026-03-29T00:30:00Z", "Europe/Paris"), "2026-03-28");
  // 25 octobre 2026 : 3 h → 2 h. 2 h 30 locale existe deux fois, toujours la veille ; 4 h (heure d'hiver) = 3 h UTC.
  assert.equal(dayOf("2026-10-25T00:30:00Z", "Europe/Paris"), "2026-10-24");
  assert.equal(dayOf("2026-10-25T01:30:00Z", "Europe/Paris"), "2026-10-24");
  assert.equal(dayOf("2026-10-25T02:59:00Z", "Europe/Paris"), "2026-10-24");
  assert.equal(dayOf("2026-10-25T03:00:00Z", "Europe/Paris"), "2026-10-25");
  assert.equal(dayOf("2026-10-26T02:59:00Z", "Europe/Paris"), "2026-10-25");
  assert.equal(dayOf("2026-10-26T03:00:00Z", "Europe/Paris"), "2026-10-26");
});

test("New York et Tokyo : même instant, journées différentes", () => {
  // New York : heure d'été le 8 mars 2026, heure d'hiver le 1er novembre 2026.
  assert.equal(dayOf("2026-03-08T07:59:00Z", "America/New_York"), "2026-03-07");
  assert.equal(dayOf("2026-03-08T08:00:00Z", "America/New_York"), "2026-03-08");
  assert.equal(dayOf("2026-11-01T08:59:00Z", "America/New_York"), "2026-10-31");
  assert.equal(dayOf("2026-11-01T09:00:00Z", "America/New_York"), "2026-11-01");
  // Tokyo (UTC+9, sans changement d'heure) : 4 h = 19 h UTC la veille.
  assert.equal(dayOf("2026-06-14T18:59:00Z", "Asia/Tokyo"), "2026-06-14");
  assert.equal(dayOf("2026-06-14T19:00:00Z", "Asia/Tokyo"), "2026-06-15");
  const iso = "2026-06-15T03:30:00Z";
  assert.deepEqual(["Europe/Paris", "America/New_York", "Asia/Tokyo"].map(tz => dayOf(iso, tz)), ["2026-06-15", "2026-06-14", "2026-06-15"]);
  // Fuseau inconnu → Europe/Paris.
  assert.equal(dayOf("2026-06-15T01:59:00Z", "Mars/Olympus"), "2026-06-14");
});

test("journée de l'élève = calcul indépendant (Intl), sur toute l'année et minute par minute autour des bascules", () => {
  const tzs = ["Europe/Paris", "America/New_York", "Asia/Tokyo", "Australia/Lord_Howe", "Asia/Kathmandu", "America/St_Johns"];
  let n = 0;
  for (const tz of tzs) {
    const c = client(tz);
    for (let ts = Date.parse("2026-01-01T00:00:00Z"); ts < Date.parse("2027-01-02T00:00:00Z"); ts += 13 * 60000) {
      assert.equal(E.todayOf(c, ts), expectedDay(ts, tz), `${tz} ${new Date(ts).toISOString()}`);
      n++;
    }
    for (const key of ["2026-03-08", "2026-03-29", "2026-10-25", "2026-11-01", "2026-04-05", "2026-10-04"]) {
      const from = tsAt(key, 0, 0, tz);
      for (let ts = from; ts < from + 8 * 3600000; ts += 60000) { assert.equal(E.todayOf(c, ts), expectedDay(ts, tz)); n++; }
    }
  }
  assert.ok(n > 200000);
});

/** Monde d'un élève à jours fixes (lundi, mercredi, vendredi), coach Léa. @param {string} tz @param {string} start */
function fixedWorld(tz, start) {
  const t = tsAt(start, 9, 0, tz);
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.addClient(w, { firstName: "Alex", level: "complet", timezone: tz, id: "alex", templateId: "tpl-fullbody-debutant" }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  const p = E.programFor(w, "alex");
  assert.ok(p, "programme assigné");
  w = E.updateProgram(w, { program: { ...p, schedule: { mode: "fixe", days: [1, 3, 5] } } }, t);
  return w;
}

test("changement d'heure : l'agenda garde les bons jours de la semaine (Paris, New York, Tokyo)", () => {
  for (const [tz, key] of /** @type {const} */ ([["Europe/Paris", "2026-03-23"], ["Europe/Paris", "2026-10-19"], ["America/New_York", "2026-03-02"], ["America/New_York", "2026-10-26"], ["Asia/Tokyo", "2026-03-23"]])) {
    let w = fixedWorld(tz, key);
    for (let d = 0; d < 14; d++) {
      const day = addDays(key, d);
      // tsAt(jour, h, m) : heure murale de la journée de l'app (avant 4 h = la nuit suivante, même journée).
      const start = tsAt(day, 4, 0, tz);
      assert.equal(E.agendaFor(w, "alex", start - 60000)?.date, addDays(day, -1), `${tz} ${day} : 3 h 59 = la veille`);
      for (const [h, m] of [[4, 0], [12, 0], [23, 59], [3, 59]]) {
        const now = tsAt(day, h, m, tz);
        const ag = E.agendaFor(w, "alex", now);
        assert.ok(ag);
        assert.equal(ag.date, day, `${tz} ${day} ${h} h ${m}`);
        for (const a of ag.days) {
          const wd = new Date(`${a.date}T12:00:00Z`).getUTCDay() || 7;
          if (a.kind === "seance" && a.status === "prevue" && !a.express && !a.catchup) assert.ok([1, 3, 5].includes(wd), `${tz} : séance prévue un jour ${wd} (${a.date})`);
        }
      }
      // Séance faite tard le soir et finie après minuit : rangée le bon jour, même la nuit du changement d'heure.
      const plan = E.todayFor(w, "alex", tsAt(day, 21, 0, tz));
      if (plan && plan.kind === "seance" && !plan.log) {
        w = E.startSession(w, { clientId: "alex" }, tsAt(day, 22, 50, tz));
        const it = E.todayFor(w, "alex", tsAt(day, 22, 55, tz))?.items.find(i => i.sets.length);
        if (it) w = E.logSet(w, { clientId: "alex", itemId: it.itemId, reps: 10, kg: it.sets[0].kg }, tsAt(day, 23, 10, tz));
        w = E.finishSession(w, { clientId: "alex", rpe: 6 }, tsAt(day, 0, 20, tz)); // 0 h 20 la nuit suivante
        const log = (E.daysOf(w, "alex")[day]?.sessions || [])[0];
        assert.ok(log, `${tz} ${day} : séance rangée le jour même`);
        assert.equal(log.status, "faite");
      }
    }
    // Deux semaines : 6 séances faites, une par jour d'entraînement.
    const done = Object.values(E.daysOf(w, "alex")).filter(d => (d.sessions || []).some(l => l.status === "faite")).length;
    assert.equal(done, 6, tz);
  }
});

test("journée à 4 h : à 3 h du matin, c'est encore la veille (deuxième séance signalée), nouvelle journée à 4 h", () => {
  const tz = "Europe/Paris";
  let w = fixedWorld(tz, "2026-03-27"); // vendredi ; la nuit du 28 au 29 change d'heure
  const fri = "2026-03-27";
  w = E.startSession(w, { clientId: "alex" }, tsAt(fri, 20, 0, tz));
  const it = E.todayFor(w, "alex", tsAt(fri, 20, 5, tz))?.items.find(i => i.sets.length);
  assert.ok(it);
  w = E.logSet(w, { clientId: "alex", itemId: it.itemId, reps: 10, kg: it.sets[0].kg }, tsAt(fri, 20, 10, tz));
  w = E.finishSession(w, { clientId: "alex", rpe: 7 }, tsAt(fri, 21, 0, tz));
  // 3 h 30 du matin le samedi : encore la journée de vendredi → deuxième séance du vendredi, signalée sans bloquer (K10).
  const late = tsAt(fri, 3, 30, tz);
  assert.equal(new Date(late).toISOString(), "2026-03-28T02:30:00.000Z");
  const c = E.clientOf(w, "alex");
  assert.ok(c);
  assert.equal(E.todayOf(c, late), fri);
  const again = E.canStartSession(w, "alex", late);
  assert.deepEqual([again.ok, again.second], [true, true]);
  assert.match(again.why, /^Deuxième séance aujourd'hui \? .+ le verra\.$/);
  const w1 = E.startSession(w, { clientId: "alex" }, late);
  assert.notEqual(w1, w);
  assert.deepEqual(E.daysOf(w1, "alex")[fri]?.sessions?.map(l => l.status), ["faite", "en_cours"], "rangée sur vendredi");
  assert.equal(E.daysOf(w1, "alex")["2026-03-28"], undefined);
  // Côté coach, une séance en présentiel ne se note pas deux fois le même jour.
  assert.equal(E.logSessionForClient(w, { clientId: "alex", date: fri }, late), w);
  // 4 h 05 : samedi, une séance choisie est possible.
  const sat = tsAt("2026-03-28", 4, 5, tz);
  const w2 = E.startSession(w, { clientId: "alex", sessionId: E.programFor(w, "alex")?.sessions[0].id }, sat);
  assert.notEqual(w2, w);
  assert.equal(E.daysOf(w2, "alex")["2026-03-28"]?.sessions?.[0]?.status, "en_cours");
  // Dimanche du changement d'heure, 3 h 59 (heure d'été) : toujours samedi, séance en cours → refus.
  assert.equal(E.startSession(w2, { clientId: "alex" }, Date.parse("2026-03-29T01:59:00Z")), w2);
});

test("pesée et forme du jour rangées sur la journée de l'élève, pas celle du serveur", () => {
  let w = fixedWorld("Asia/Tokyo", "2026-06-15");
  // 20 h UTC le 14 = 5 h à Tokyo le 15.
  w = E.logWeight(w, { clientId: "alex", kg: 70 }, Date.parse("2026-06-14T20:00:00Z"));
  assert.equal(E.daysOf(w, "alex")["2026-06-15"]?.weight?.kg, 70);
  // 18 h UTC le 15 = 3 h à Tokyo le 16 : encore le 15.
  w = E.saveReadiness(w, { clientId: "alex", sleep: 2, energy: 2 }, Date.parse("2026-06-15T18:00:00Z"));
  assert.ok(E.daysOf(w, "alex")["2026-06-15"]?.readiness);
  assert.equal(E.daysOf(w, "alex")["2026-06-16"], undefined);
});
