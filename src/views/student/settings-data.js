// @ts-check
/* Mes données : document lisible « Mon suivi » (HTML, EQ-29), fichier technique pour une autre application (JSON,
   portabilité) et sauvegarde du mode solo (export / restauration avec validation stricte). Les photos et les notes vocales
   sont dans les trois (VE-08, shared/backup-file.js). Le geste d'enregistrer est dans settings-files.js. */
import { repair } from "../../lib/store.js";
import { APP_NAME, VERSION } from "../../config.js";
import { dayKey, fmtLong, fmtTime, isKey } from "../../lib/dates.js";
import { kg as fmtKg, eur, plural } from "../../lib/format.js";
import { GOALS, itemsOf, programSummary } from "../../domain/program.js";
import { HEALTH_QUESTIONS } from "../../domain/health.js";
import { zoneLabel } from "../../domain/zones.js";
import { MEASURES } from "../../domain/measures.js";
import { nutritionModeOf, countsForAgenda, painListOf, deNom, queNom, cmTxt } from "../../engine/index.js";
import { mealNums } from "../../domain/plausible.js";
import { SCOPES } from "./privacy-scopes.js";
import { equipLabel } from "./onboarding-solo.js";
import { LEVEL_NAME, LEVEL_TEXT } from "./settings-words.js";
import { coachOnDevice } from "../../engine/reach.js";
import { MOMENT_NAMES, beforeSession, noDoses, planOf, trackedOn, tzOf, shownMessages } from "../../engine/index.js";
import { MARK, buildDocument, buildFile, mediaOf, mediaText } from "../shared/backup-file.js";

/** @typedef {import("../../lib/types.js").World} World */

const BACKUP_FORMAT = "elan1-solo";
const EXPORT_FORMAT = "elan1-mes-donnees";

/** « elan » (nom de l'app sans accent ni espace) pour les noms de fichiers. */
const slug = () => APP_NAME.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "app";

/** `mes-donnees-elan-AAAA-MM-JJ.json` (fichier technique) @param {number} now @param {string} tz */
export const exportFileName = (now, tz) => `mes-donnees-${slug()}-${dayKey(now, tz)}.json`;
/** `mon-suivi-elan-AAAA-MM-JJ.html` (document lisible) @param {number} now @param {string} tz */
export const readableFileName = (now, tz) => `mon-suivi-${slug()}-${dayKey(now, tz)}.html`;
/** `sauvegarde-elan-AAAA-MM-JJ.json` @param {number} now @param {string} tz */
export const backupFileName = (now, tz) => `sauvegarde-${slug()}-${dayKey(now, tz)}.json`;

/**
 * Toutes MES données, lisibles : profil, programme, journées, messages, bilans, échanges avec l'assistant, reçus.
 * Jamais les notes privées du coach, ses étiquettes ni le code d'invitation. `files` : les photos et vocaux suivent, dans
 * « fichiers » (`exportFile`).
 * @param {World} w @param {string} clientId @param {number} now @param {boolean} [files]
 */
export function myDataExport(w, clientId, now, files = false) {
  const c = w.clients.find(x => x.id === clientId);
  if (!c) return null;
  const { notes, tags, invite, ...profil } = /** @type {any} */ (c);
  void notes; void tags; void invite;
  const programs = w.programs.filter(p => p.clientId === clientId);
  return {
    format: EXPORT_FORMAT,
    app: APP_NAME,
    version: VERSION,
    exporteLe: new Date(now).toISOString(),
    aSavoir: files ? "Les photos et les notes vocales sont dans « fichiers », en base64 ; « blobId » dit où chacune est citée. « medias » les compte." : "Aucune photo ni note vocale dans tes données.",
    coach: w.coach ? { prenom: w.coach.firstName, nom: w.coach.lastName } : null,
    profil,
    programme: programs.find(p => p.id === c.programId) || null,
    anciensProgrammes: programs.filter(p => p.id !== c.programId),
    journees: (w.days && w.days[clientId]) || {},
    messages: shownMessages(w.messages).filter(m => m.clientId === clientId),
    bilans: w.checkins.filter(k => k.clientId === clientId).map(k => (k.replyHidden ? { ...k, reply: undefined } : k)),
    assistant: (w.assistant && w.assistant[clientId]) || [],
    decisions: w.decisions.filter(d => d.clientId === clientId),
  };
}

/* ---------- Document lisible « Mon suivi » (EQ-29) ---------- */

/** Texte sûr dans le document (aucune balise ne passe ; jamais placé dans un attribut). L'apostrophe reste telle quelle. @param {unknown} v */
const esc = v => String(v ?? "").replace(/[&<>"]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch] || ch);
/** @type {Record<string, string>} */
const NUTRITION_WORDS = {
  aucune: "Pas de suivi des repas",
  habitudes: "Repas notés, sans chiffres",
  calories: "Repas et calories",
  macros: "Repas, calories, protéines, glucides et lipides",
};
const SLEEP_WORDS = ["", "mal dormi", "sommeil moyen", "bien dormi"];
const ENERGY_WORDS = ["", "énergie basse", "énergie moyenne", "énergie haute"];
/** @type {Record<string, string>} */
const FEEL_WORDS = { facile: "facile", correct: "correct", dur: "dur" };
/** @type {Record<string, string>} */
const FLOW_WORDS = { aucun: "pas de règles", leger: "règles légères", moyen: "règles moyennes", abondant: "règles abondantes" };
/** @type {Record<string, string>} */
const STATUS_WORDS = { faite: "Faite", abandonnee: "Arrêtée avant la fin", en_cours: "Commencée" };
/** Les mots du bilan de la semaine, cran 1 → 5 (les mêmes que l'écran du bilan, weekly.js). */
export const CHECKIN_WORDS = /** @type {const} */ ([
  ["energy", "Énergie", ["très basse", "basse", "correcte", "haute", "très haute"]],
  ["hunger", "Faim", ["très faible", "faible", "normale", "forte", "très forte"]],
  ["stress", "Stress", ["très bas", "bas", "moyen", "élevé", "très élevé"]],
  ["sleep", "Sommeil", ["très mauvais", "mauvais", "moyen", "bon", "très bon"]],
]);
/** @type {Record<string, string>} */
const PAYMENT_WORDS = { paye: "Payé", en_attente: "À régler", en_retard: "À régler" };

/** « 45 s », « 10 min », « 1 min 30 s ». @param {number} sec */
const secText = sec => (sec < 60 ? `${Math.round(sec)} s` : `${Math.floor(sec / 60)} min${Math.round(sec % 60) ? ` ${Math.round(sec % 60)} s` : ""}`);
/** « 8 h », « 7 h 15 ». @param {number} h */
const hoursText = h => { const m = Math.round(h * 60); return `${Math.floor(m / 60)} h${m % 60 ? ` ${String(m % 60).padStart(2, "0")}` : ""}`; };
/** « 3 séries », « 1 série ». @param {number} n */
const seriesWord = n => `${n} ${n > 1 ? "séries" : "série"}`;
/** « 10 répétitions », « 1 répétition ». @param {number} n */
const repsWord = n => `${n} ${n > 1 ? "répétitions" : "répétition"}`;
/**
 * Dose prévue, en mots comme dans l'app (ED-09, P2-11) : « 3 séries de 10 à 12 répétitions », « 3 séries de 30 s »,
 * « 2 km ». Jamais « 3 × 10 à 12 ».
 * @param {any} it
 */
function dose(it) {
  const n = Number.isFinite(it.sets) && it.sets > 0 ? it.sets : 0;
  const head = n ? `${seriesWord(n)} de ` : "";
  if (Array.isArray(it.reps) && it.reps.length === 2) {
    const [a, b] = it.reps;
    return `${head}${a === b ? repsWord(a) : `${a} à ${repsWord(b)}`}`;
  }
  if (Number.isFinite(it.sec) && it.sec > 0) return `${head}${secText(it.sec)}`;
  if (Number.isFinite(it.m) && it.m > 0) return `${head}${it.m >= 1000 ? `${String(it.m / 1000).replace(".", ",")} km` : `${it.m} m`}`;
  return n ? seriesWord(n) : "";
}
/** Une série notée, en mots : « 10 répétitions à 12 kg », « 30 s », « 400 m ». @param {any} s */
function setText(s) {
  const reps = Number.isFinite(s.reps) ? repsWord(s.reps) : "";
  const kg = Number.isFinite(s.kg) && s.kg > 0 ? `${String(s.kg).replace(".", ",")} kg` : "";
  const head = reps && kg ? `${reps} à ${kg}` : reps || kg;
  const extra = Number.isFinite(s.sec) && s.sec > 0 ? secText(s.sec) : Number.isFinite(s.m) && s.m > 0 ? `${s.m} m` : "";
  return [head, extra].filter(Boolean).join(", ") + (s.feel && FEEL_WORDS[s.feel] ? ` (${FEEL_WORDS[s.feel]})` : "");
}
/**
 * Tableau HTML (en-têtes, lignes de cellules déjà échappées). Sur un téléphone (480 px au plus), chaque ligne devient un
 * bloc et chaque cellule reprend son en-tête (`data-label`, « Jour : … ») : rien ne déborde ni ne se coupe en plein mot.
 * @param {string[]} head @param {string[][]} rows
 */
const table = (head, rows) => {
  const labels = head.map(h => esc(/[?!:]$/.test(h) ? h : `${h}\u00a0:`));
  return `<table><thead><tr>${head.map(h => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((x, i) => `<td data-label="${labels[i] || ""}">${x}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
};
/** Section titrée, ou rien si vide. @param {string} title @param {string} body */
const section = (title, body) => (body ? `<section><h2>${esc(title)}</h2>${body}</section>` : "");
/** « lundi 21 décembre 2026 » (déjà échappé). @param {string} key */
const dayText = key => esc(isKey(key) ? `${fmtLong(key)} ${key.slice(0, 4)}` : key);

/**
 * « Mon suivi » : MES données, en clair, dans un document HTML qui s'ouvre partout (téléphone, ordinateur, imprimante).
 * Mêmes données que l'export technique, sans les notes privées du coach, ses étiquettes ni le code d'invitation.
 * Photos et notes vocales : à la fin (`documentFile` les y met, à `MARK`) ; `load` dit combien y sont, et combien n'y sont
 * pas. Pur : null si l'élève n'existe pas.
 * @param {World} w @param {string} clientId @param {number} now @param {string} tz @param {Pick<import("../shared/backup-file.js").Load, "kept"|"left"|"lost">|null} [load]
 * @returns {string|null}
 */
export function myDataHtml(w, clientId, now, tz, load = null) {
  const c = /** @type {any} */ (w.clients.find(x => x.id === clientId));
  if (!c) return null;
  const coach = w.coach;
  const coachName = coach ? coach.firstName : "";
  const first = String(c.firstName || "");
  const days = /** @type {Record<string, any>} */ ((w.days && w.days[clientId]) || {});
  const keys = Object.keys(days).filter(k => isKey(k)).sort().reverse();
  const programs = w.programs.filter(p => p.clientId === clientId);
  const program = /** @type {any} */ (programs.find(p => p.id === c.programId) || null);
  /** Nom de chaque exercice des programmes de l'élève (pour les séries notées). @type {Map<string, string>} */
  const names = new Map();
  for (const p of programs) for (const s of p.sessions || []) for (const it of itemsOf(s)) if (it && it.id && it.name) names.set(it.id, it.name);

  // Profil
  const goal = (c.goal && c.goal.label) || (GOALS.find(g => g.id === (c.goal && c.goal.type)) || { label: "" }).label;
  const level = /** @type {string} */ (c.level || "essentiel");
  const profile = [
    ["Prénom", esc(`${first}${c.lastName ? ` ${c.lastName}` : ""}`)],
    goal ? ["Objectif", esc(goal)] : null,
    ["Type de suivi", `${esc(LEVEL_NAME[/** @type {'essentiel'} */ (level)] || level)}<br><span class="muted">${esc(LEVEL_TEXT[/** @type {'essentiel'} */ (level)] || "")}</span>`],
    coach ? ["Coach", esc(`${coach.firstName} ${coach.lastName || ""}`.trim())] : null,
    c.since && isKey(c.since) ? [coach ? "Suivi depuis le" : "Sur l'app depuis le", dayText(c.since)] : null,
    ["Repas", esc(NUTRITION_WORDS[nutritionModeOf(c)] || "")],
    Array.isArray(c.equipment) && c.equipment.length ? ["Matériel", esc(c.equipment.map((/** @type {string} */ q) => equipLabel(q)).join(", "))] : null,
  ].filter(Boolean);
  const profileHtml = `<dl>${profile.map(r => `<dt>${esc(/** @type {string[]} */ (r)[0])}</dt><dd>${/** @type {string[]} */ (r)[1]}</dd>`).join("")}</dl>`;

  // Ce que le coach voit
  const consent = c.consent || {};
  // Téléphone d'un élève invité (EQ-15, P0-4) : le coach ne reçoit rien d'ici ; le document le dit comme l'écran.
  const unreached = !!coach && !coachOnDevice(w);
  const shareHead = unreached
    ? `<p class="muted">Démo : ${esc(coachName)} ne reçoit rien de ce téléphone. Ces réglages disent seulement ce que tu acceptes de partager.</p>`
    : "";
  const shareHtml = coach ? shareHead + table(["Ce que tu partages", unreached ? "Tu acceptes de le partager ?" : `${coachName} le voit ?`], SCOPES.map(sc => [
    esc(sc.title),
    esc(sc.locked ? "Oui, toujours" : sc.id === "cycle" ? (consent.cycle === "phase" ? "Oui, le jour seulement" : consent.cycle === "ressenti" ? "Oui, le jour et ton ressenti" : "Non") : consent[sc.id] ? "Oui" : "Non"),
  ])) : "";

  // Santé
  const h = c.health || {};
  const unsure = new Set(Array.isArray(h.unsure) ? h.unsure : []);
  const answers = h.answers || {};
  const healthRows = HEALTH_QUESTIONS.map(q => [esc(q.text), esc(unsure.has(q.id) ? "Je ne sais pas" : answers[q.id] === true ? "Oui" : answers[q.id] === false ? "Non" : "Pas de réponse")]);
  const zones = Array.isArray(h.zones) ? h.zones : [];
  const healthHtml = h.date || zones.length
    ? `${h.date && isKey(h.date) ? `<p>Questionnaire du ${dayText(h.date)}.</p>` : ""}${table(["Question", "Ta réponse"], healthRows)}${zones.length
      ? `<p><strong>Zones à ménager :</strong> ${esc(zones.map((/** @type {any} */ z) => `${zoneLabel(z.zone)}${z.note ? ` (${z.note})` : ""}`).join(", "))}</p>` : ""}`
    : "";

  // Programme en cours
  const programHtml = program ? `<p><strong>${esc(program.name)}</strong> · ${esc(programSummary(program))}</p>${(program.sessions || []).map((/** @type {any} */ s) => {
    const items = itemsOf(s);
    return `<h3>${esc(s.name)}</h3>${items.length ? `<ul>${items.map(it => `<li>${esc(it.name)}${dose(it) ? ` · ${esc(dose(it))}` : ""}</li>`).join("")}</ul>` : ""}`;
  }).join("")}` : "";

  // Séances, forme, poids, repas, cycle : jour par jour (le plus récent d'abord)
  /** @type {string[][]} */
  const sessions = [];
  /** @type {string[][]} */
  const forme = [];
  /** @type {string[][]} */
  const weights = [];
  /** @type {string[][]} */
  const tape = [];
  /** @type {string[][]} */
  const meals = [];
  /** @type {string[][]} */
  const cycle = [];
  /** @type {string[][]} */
  const kept = [];
  const bare = nutritionModeOf(c) === "habitudes"; // « Sans chiffres » : le document non plus (tout est dans l'export technique)
  for (const k of keys) {
    const d = days[k] || {};
    for (const l of Array.isArray(d.sessions) ? d.sessions : []) {
      /** @type {Map<string, string[]>} */
      const byItem = new Map();
      for (const st of Array.isArray(l.sets) ? l.sets : []) {
        const n = names.get(st.itemId) || "Exercice";
        byItem.set(n, [...(byItem.get(n) || []), setText(st)]);
      }
      const detail = [...byItem].map(([n, list]) => `${esc(n)} : ${esc(list.join(" ; "))}`).join("<br>");
      sessions.push([
        dayText(k), esc(l.name || ""), esc(STATUS_WORDS[l.status] || ""),
        `${detail || esc(plural((l.sets || []).length, "série"))}${Number.isFinite(l.rpe) ? `<br><span class="muted">Effort ressenti : ${esc(l.rpe)} sur 10</span>` : ""}${l.note ? `<br><span class="muted">Ta note : ${esc(l.note)}</span>` : ""}`,
      ]);
    }
    for (const f of Array.isArray(d.free) ? d.free : []) {
      sessions.push([dayText(k), esc(f.name || "Exercice"), "Noté en plus", esc((f.sets || []).map(setText).join(" ; "))]);
    }
    const r = d.readiness;
    if (r) {
      const pain = painListOf(r).map(p => `douleur ${p.score} sur 10 (${zoneLabel(p.zone).toLowerCase()})`).join(", ") || (r.pain === null ? "pas de douleur" : ""); // une par zone (VE-04)
      forme.push([dayText(k), esc([SLEEP_WORDS[r.sleep] || "", Number.isFinite(r.sleepH) ? `${hoursText(r.sleepH)} de sommeil` : "", ENERGY_WORDS[r.energy] || "", pain].filter(Boolean).join(", "))]);
    }
    const by = (/** @type {any} */ x) => (x && x.by === "coach" ? `<br><span class="muted">${esc(`Noté par ${coachName || "ton coach"}`)}</span>` : "");
    if (d.weight && Number.isFinite(d.weight.kg)) weights.push([dayText(k), `${esc(fmtKg(d.weight.kg))}${by(d.weight)}`]);
    for (const m of MEASURES) { const v = (d.measures || {})[m.id]; if (v && Number.isFinite(v.cm)) tape.push([dayText(k), esc(m.name), `${esc(cmTxt(v.cm))}${by(v)}`]); }
    for (const m of Array.isArray(d.meals) ? d.meals : []) {
      const n = mealNums(m), known = n.kcal > 0 || !m.kcal; // un repas mal lu avant se lit comme il compte (VE-11)
      const gram = (/** @type {string} */ f, /** @type {string} */ word) => (known && Number.isFinite(m[f]) ? `${Math.round(f === "protein" ? n.protein : m[f])} g de ${word}` : "");
      const nums = bare ? "" : [known && Number.isFinite(m.kcal) ? `${n.kcal} kcal` : "", gram("protein", "protéines"), gram("carbs", "glucides"), gram("fat", "lipides")].filter(Boolean).join(", ");
      const say = (/** @type {any} */ t) => (bare ? noDoses(t) : String(t || "")), what = m.text ? say(m.text) : (m.foods || []).map((/** @type {any} */ f) => (bare ? f.name : `${f.name} ${Math.round(f.g)} g`)).join(", ");
      meals.push([dayText(k), esc(say(m.label)), [esc(what), nums ? `<span class="muted">${esc(nums)}</span>` : ""].filter(Boolean).join("<br>")]);
    }
    const did = [...Object.keys(d.habits || {}).filter(h => d.habits[h] === true), ...trackedOn(w, clientId, k).filter(t => t.value !== null).map(t => `${t.name} : ${t.txt}`)];
    if (did.length) kept.push([dayText(k), did.map(esc).join("<br>")]);
    if (d.cycle && d.cycle.flow) cycle.push([dayText(k), esc(FLOW_WORDS[d.cycle.flow] || "")]);
  }

  // La journée type
  const plan = /** @type {any} */ (planOf(c)), menuOf = (/** @type {any[]} */ l) => table(["Repas", "Quoi"], l.map(m => [esc(MOMENT_NAMES[/** @type {'midi'} */ (m.moment)] || ""), esc((m.foods || []).map((/** @type {any} */ f) => (bare ? f.name : `${f.name} ${Math.round(f.g)} g`)).join(", "))]));
  const planHtml = plan ? `${menuOf(plan.meals)}${plan.rest && plan.rest.length ? `<h3>Les jours de repos</h3>${menuOf(plan.rest)}` : ""}${plan.note ? `<p class="muted">${esc(plan.by === "coach" ? `Le mot ${deNom(coachName || "ton coach")} : ${plan.note}` : plan.note)}</p>` : ""}` : "";

  // Messages (dans l'ordre), bilans, assistant
  const who = (/** @type {string} */ from) => (from === "coach" ? coachName || "Coach" : from === "eleve" ? "Toi" : APP_NAME);
  const msgs = shownMessages(w.messages).filter(m => m.clientId === clientId && m.kind !== "reaction").sort((a, b) => a.at - b.at).map(m => {
    const text = m.kind === "vocal" ? `(note vocale${m.sec ? `, ${m.sec} s` : ""})${m.text ? ` ${m.text}` : ""}` : m.kind === "photo" ? `(photo)${m.text ? ` ${m.text}` : ""}` : m.text || "";
    return [`${dayText(dayKey(m.at, tz))}<br><span class="muted">${esc(fmtTime(m.at, tz))}</span>`, esc(who(m.from)), esc(text)];
  });
  const checkins = w.checkins.filter(k => k.clientId === clientId && k.answers).sort((a, b) => (a.week < b.week ? 1 : -1)).map(k => {
    const a = /** @type {Record<string, any>} */ (k.answers);
    const scale = CHECKIN_WORDS.map(([key, label, words]) => (Number.isInteger(a[key]) && words[a[key] - 1] ? `${label} : ${words[a[key] - 1]}` : "")).filter(Boolean).join(" · ");
    const reply = k.replyHidden ? null : k.reply, lines = [
      scale, a.win ? `Ce qui a marché : ${a.win}` : "", a.hard ? `Ce qui a été dur : ${a.hard}` : "",
      reply && reply.text ? `Réponse ${deNom(coachName || "ton coach")} : ${reply.text}` : "",
      reply && reply.kind === "vocal" && !reply.text ? `Réponse ${deNom(coachName || "ton coach")} : une note vocale` : "",
    ].filter(Boolean);
    return [isKey(k.week) ? `Semaine du ${dayText(k.week)}` : esc(k.week || ""), lines.map(esc).join("<br>")];
  });
  const asked = ((w.assistant && w.assistant[clientId]) || []).map((/** @type {any} */ t) => [dayText(dayKey(t.at, tz)), esc(t.q || ""), esc(t.a || "")]);
  const pays = ((c.billing && Array.isArray(c.billing.payments)) ? c.billing.payments : []).slice().sort((/** @type {any} */ a, /** @type {any} */ b) => (a.date < b.date ? 1 : -1))
    .map((/** @type {any} */ p) => [p.status !== "paye" && beforeSession(p) ? "Avec la séance" : dayText(p.date), esc(p.label || ""), esc(eur(p.amount)), esc(PAYMENT_WORDS[p.status] || "")]);

  const today = dayKey(now, tz);
  const files = load && load.kept.photos + load.kept.vocaux > 0 ? load.kept : null;
  const lack = load ? { photos: load.left.photos + load.lost.photos, vocaux: load.left.vocaux + load.lost.vocaux } : { photos: 0, vocaux: 0 };
  const capital = (/** @type {string} */ s) => esc(s.replace(/^./, ch => ch.toUpperCase()));
  const mediaNote = [
    files ? `${capital(mediaText(files))} : à la fin du document. Il contient tout ton suivi${files.photos ? " et tes photos" : ""} : garde-le pour toi.` : "",
    lack.photos + lack.vocaux > 0 ? `${capital(mediaText(lack))} ${lack.photos + lack.vocaux > 1 ? "n'y sont" : "n'y est"} pas : ${load && load.left.photos + load.left.vocaux > 0 ? "c'était trop lourd pour un seul document" : "plus sur ce téléphone"}.` : "",
  ].filter(Boolean).join(" ");
  const body = [
    section("Profil", profileHtml),
    section(unreached ? `Ce que tu acceptes de partager avec ${coachName}` : `Ce ${queNom(coachName)} voit`, shareHtml),
    section("Santé", healthHtml),
    section("Programme en cours", programHtml),
    section("Séances", sessions.length ? table(["Jour", "Séance", "État", "Détail"], sessions) : ""),
    section("Forme du jour", forme.length ? table(["Jour", "Forme"], forme) : ""),
    section("Poids", weights.length ? table(["Jour", "Poids"], weights) : ""),
    section("Mensurations", tape.length ? table(["Jour", "Tour", "Mesure"], tape) : ""),
    section("Ma journée type", planHtml),
    section("Repas", meals.length ? table(["Jour", "Repas", "Ce que tu as noté"], meals) : ""),
    section("Habitudes et suivis", kept.length ? table(["Jour", "Fait"], kept) : ""),
    section("Cycle", cycle.length ? table(["Jour", "Noté"], cycle) : ""),
    section(coach ? `Messages avec ${coachName}` : "Messages", msgs.length ? table(["Quand", "Qui", "Message"], msgs) : ""),
    section("Bilans de la semaine", checkins.length ? table(["Semaine", "Ce que tu as dit"], checkins) : ""),
    section("Questions à l'assistant", asked.length ? table(["Jour", "Question", "Réponse"], asked) : ""),
    section("Paiements", coach && pays.length ? table(["Échéance", "Pour", "Montant", "État"], pays) : ""),
    files ? section(files.photos ? (files.vocaux ? "Photos et notes vocales" : "Photos") : "Notes vocales", `<div class="medias">${MARK}</div>`) : "",
  ].join("");
  const title = `Mon suivi — ${first}`;
  return `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'${files ? "; img-src data:; media-src data:" : ""}">
<title>${esc(title)}</title>
<style>
body{font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;color:#0E1117;background:#fff;margin:0;padding:24px 16px 48px}
main{max-width:760px;margin:0 auto}h1{font-size:26px;margin:0 0 4px}h2{font-size:20px;margin:32px 0 10px;padding-top:12px;border-top:1px solid #E3E5EA}
h3{font-size:16px;margin:16px 0 6px}p{margin:0 0 10px}.muted{color:#4A5161;font-size:14px}dl{display:grid;grid-template-columns:max-content 1fr;gap:6px 16px;margin:0}
dt{font-weight:650}dd{margin:0}table{width:100%;border-collapse:collapse;font-size:15px}th,td{text-align:left;vertical-align:top;padding:8px 6px;border-bottom:1px solid #E3E5EA}td:last-child{overflow-wrap:anywhere}
th{font-size:13px;text-transform:uppercase;letter-spacing:.04em;color:#4A5161}ul{margin:0 0 8px;padding-left:20px}.note{background:#F2F3F6;border-radius:10px;padding:10px 12px}
.medias{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:14px}figure{margin:0;break-inside:avoid}figure img{display:block;width:100%;height:auto;border-radius:10px}figure audio{width:100%}figcaption{font-size:14px;color:#4A5161;margin-top:4px}
@media (max-width:480px){table,tbody,tr,td{display:block}thead{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}tr{padding:8px 0;border-bottom:1px solid #E3E5EA}td{border:0;padding:2px 0;overflow-wrap:anywhere}td::before{content:attr(data-label) " ";font-weight:650;color:#4A5161}dl{grid-template-columns:1fr;gap:0}dd{margin:0 0 8px}}
@media print{body{padding:0}h2{break-after:avoid}tr{break-inside:avoid}}
</style></head>
<body><main>
<h1>${esc(title)}</h1>
<p class="muted">Créé par ${esc(APP_NAME)} le ${dayText(today)}${coach ? `, suivi avec ${esc(coachName)}` : ""}.</p>
${mediaNote ? `<p class="note">${mediaNote}</p>
` : ""}${body}
<p class="muted">Si tu changes d'app un jour : dans Moi, « Mes données », puis « Exporter vers une autre app ».</p>
</main></body></html>
`;
}

/** Sauvegarde complète du monde solo (pour la restaurer sur ce téléphone ou un autre). @param {World} w @param {number} now */
export function soloBackup(w, now) {
  return { format: BACKUP_FORMAT, app: APP_NAME, version: VERSION, exporteLe: new Date(now).toISOString(), world: w };
}

/* ---------- Les mêmes, photos et notes vocales dedans (VE-08) ---------- */
/** @typedef {(done: number, total: number) => void} OnStep */

/** Le fichier de sauvegarde, avec ses photos et vocaux. @param {World} w @param {number} now @param {OnStep} [onStep] */
export const backupFile = (w, now, onStep) => buildFile(soloBackup(w, now), mediaOf(w), onStep);
/** L'export technique, avec ses photos et vocaux. @param {World} w @param {string} clientId @param {number} now @param {OnStep} [onStep] */
export const exportFile = (w, clientId, now, onStep) => buildFile(/** @type {any} */ (myDataExport(w, clientId, now, true)), mediaOf(w, clientId), onStep);
/** Le document lisible, avec ses photos et vocaux. @param {World} w @param {string} clientId @param {number} now @param {string} tz @param {OnStep} [onStep] */
export function documentFile(w, clientId, now, tz, onStep) {
  const list = mediaOf(w, clientId);
  const caption = (/** @type {import("../shared/backup-file.js").Media} */ m) => {
    const day = m.date || (m.at ? dayKey(m.at, tz) : "");
    return `${m.what === "vocal" ? "Note vocale" : m.label ? esc(m.label) : "Photo"}${day ? `, ${dayText(day)}` : ""}`;
  };
  return buildDocument(load => /** @type {string} */ (myDataHtml(w, clientId, now, tz, load)), list, caption, onStep);
}

const ID_RE = /^[A-Za-z0-9_.:-]{1,80}$/;
const KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
/** @param {any} v */
const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * Relit une sauvegarde solo. Validation stricte : la moindre incohérence refuse le fichier (rien n'est remplacé).
 * @param {unknown} raw objet issu de JSON.parse
 * @returns {{ ok: true, world: World, firstName: string, days: number, sessions: number, savedAt: string, savedMs: number }
 *   | { ok: false, why: string }}  `savedAt` : le jour, chez l'élève ; `savedMs` : l'instant (0 s'il manque)
 */
export function validateSoloBackup(raw) {
  const no = (/** @type {string} */ why) => /** @type {{ok: false, why: string}} */ ({ ok: false, why });
  if (!isObj(raw)) return no(`Ce fichier n'est pas une sauvegarde ${APP_NAME}.`);
  const r = /** @type {any} */ (raw);
  if (r.format === EXPORT_FORMAT) return no("Ce fichier est un export de tes données, pas une sauvegarde : il ne peut pas être restauré.");
  if (r.format !== BACKUP_FORMAT || !isObj(r.world)) return no(`Ce fichier n'est pas une sauvegarde ${APP_NAME}.`);
  const w = r.world;
  if (w.v !== 1 || w.ns !== "solo") return no("Cette sauvegarde ne vient pas du mode « Je m'entraîne sans coach ».");
  if (w.coach !== null && w.coach !== undefined) return no("Cette sauvegarde contient un coach : elle ne vient pas du mode solo.");
  const clients = w.clients;
  if (!Array.isArray(clients) || clients.length < 1 || clients.length > 3) return no("Sauvegarde incomplète : le profil manque.");
  for (const c of clients) {
    if (!isObj(c) || typeof c.id !== "string" || !ID_RE.test(c.id) || typeof c.firstName !== "string" || !c.firstName.trim() || c.firstName.length > 80) return no("Sauvegarde abîmée : un profil est illisible.");
  }
  const meId = isObj(w.me) ? w.me.clientId : null;
  const me = clients.find((/** @type {any} */ c) => c.id === meId);
  if (!me) return no("Sauvegarde abîmée : on ne sait pas à qui elle appartient.");
  if (!Array.isArray(w.programs) || w.programs.length > 500) return no("Sauvegarde abîmée : les programmes sont illisibles.");
  for (const p of w.programs) if (!isObj(p) || typeof p.id !== "string" || !ID_RE.test(p.id) || !Array.isArray(p.sessions)) return no("Sauvegarde abîmée : un programme est illisible.");
  if (me.programId && !w.programs.some((/** @type {any} */ p) => p.id === me.programId)) return no("Sauvegarde abîmée : le programme en cours manque.");
  if (!isObj(w.days)) return no("Sauvegarde abîmée : les journées sont illisibles.");
  let days = 0, sessions = 0;
  for (const [cid, byDay] of Object.entries(w.days)) {
    if (!clients.some((/** @type {any} */ c) => c.id === cid) || !isObj(byDay)) return no("Sauvegarde abîmée : des journées n'appartiennent à personne.");
    for (const [k, d] of Object.entries(/** @type {Record<string, any>} */ (byDay))) {
      if (!KEY_RE.test(k) || !isObj(d) || (d.sessions !== undefined && !Array.isArray(d.sessions))) return no("Sauvegarde abîmée : une journée est illisible.");
      if (cid === me.id) { days++; sessions += (d.sessions || []).filter((/** @type {any} */ l) => l && countsForAgenda(l)).length; }
    }
  }
  for (const key of ["messages", "checkins", "decisions"]) if (w[key] !== undefined && (!Array.isArray(w[key]) || w[key].length > 50000)) return no("Sauvegarde abîmée : une liste est illisible.");
  if (w.assistant !== undefined && !isObj(w.assistant)) return no("Sauvegarde abîmée : les échanges avec l'assistant sont illisibles.");
  const world = repair({ ...w, coach: null, me: { clientId: me.id } }, "solo");
  const savedMs = (typeof r.exporteLe === "string" && /^\d{4}-\d{2}-\d{2}T/.test(r.exporteLe) && Date.parse(r.exporteLe)) || 0;
  const mine = world.clients.find(c => c.id === me.id);
  return { ok: true, world, firstName: String(me.firstName).trim().slice(0, 40), days, sessions, savedAt: savedMs ? dayKey(savedMs, mine ? tzOf(mine) : "Europe/Paris") : "", savedMs };
}
