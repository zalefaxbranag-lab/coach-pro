// @ts-check
/**
 * Dictée : ce que l'app a compris sans pouvoir le noter ici (ai/hints.js) : ses règles, une séance pas faite, un repas sauté, 5 000 pas
 * pour un but de 8 000… et ce qu'une débutante dit sans le mot qu'il faut (« j'ai fini », « j'ai peur », « c'est quoi un hip thrust ? »).
 * Jamais « Pas compris » : une carte dit quoi faire, avec le bouton qui y mène. Certaines posent une question (« ton genou : plus mal du
 * tout, ou encore plus mal ? », « 68 kg : ta pesée ? », « ta séance est faite ? », « vélo : combien de temps ? ») : la réponse devient une
 * ligne de l'aperçu.
 * Ses règles restent en privé : leur carte ne propose jamais de les dire au coach.
 */
import { html } from "../../lib/html.js";
import * as E from "../../engine/index.js";
import { useNav } from "../../lib/nav.js";
import { cap, cleanText, num } from "../../lib/format.js";
import { addDays, weekday } from "../../lib/dates.js";
import { fmtSec } from "../../domain/program.js";
import { measureOf } from "../../domain/measures.js";
import { missedText } from "../../ai/fallback.js";
import { HINT_WHY, asksBack, wantsMore } from "../../ai/hints.js";
import { getExercise, exerciseByName } from "../../domain/exercises.js";
import { lacksCount } from "./dictation-text.js";
import { Button, Notice } from "../../ui/components.js";
import { freeText, moveWay } from "./move-entry.js";
import { stopEcho } from "./echo.js";
import { ofPast, pastWord } from "./past-words.js";
import { NB } from "./settings-words.js";
import { canPickHabits } from "./my-habits.js";
import { measuresOffered } from "./my-measures.js";
import { nothingSame } from "./meal-again.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../ai/hints.js").HintSaid} HintSaid */
/** @typedef {import("./dictation-days.js").ActionDay} ActionDay */
/** Ce qui a été compris sans se noter : les mots de l'élève, leur jour (absent : celui du texte), et le moment d'un repas. @typedef {{ hint: HintSaid, text: string, day?: ActionDay, moment?: string }} Hinted */

/** Même jour ? @param {{ day?: ActionDay }} a @param {{ day?: ActionDay }} b */
const sameDay = (a, b) => !a.day || !b.day || a.day.date === b.day.date;
export { asksBack, wantsMore };

/**
 * Ce que l'écran doit encore dire : chaque élément compris sans être noté, sauf ceux que les lignes de l'aperçu disent déjà (la réponse à
 * une question, un repas noté…). Des mots qui demandent de l'aide (`heard`) ont déjà leur carte : jamais « ça arrive » à côté.
 * @param {{ rejected: readonly any[], actions: readonly any[], heard?: any }} res @returns {Hinted[]}
 */
export const hintsOf = res => res.rejected.filter(r => r && (r.hint || lacksCount(r)))
  .map(r => ({ hint: r.hint || /** @type {HintSaid} */ ({ kind: "combien", exercise: cleanText(r.raw.exercise, 80), raw: r.raw }), text: r.raw && typeof r.raw.text === "string" ? r.raw.text : "", ...(r.day ? { day: r.day } : {}), ...(r.moment ? { moment: r.moment } : {}) }))
  .filter(h => {
    const mine = res.actions.filter(a => sameDay(a, h)), k = h.hint.kind;
    // « Pas de séance, c'était repos », « repos actif, 30 min de marche » : le reste dit déjà tout.
    if (k === "repos") return !mine.some(a => a.type === "serie" || a.type === "seance_faite") && !res.rejected.some(r => r && r.hint && r.hint.kind === "seance_non" && sameDay(r, h));
    // « Échauffement, puis squat 3 × 10 » : le reste dit déjà tout.
    if (k === "echauffement") return !mine.some(a => a.type === "serie" || a.type === "seance_faite");
    if (k === "plus_mal" || k === "mieux") return !mine.some(a => a.type === "forme" && a.pain && a.pain.zone === h.hint.zone);
    if (k === "poids" || k === "kilos") return !mine.some(a => a.type === "poids");
    if (k === "coucher" || k === "sieste") return !mine.some(a => a.type === "forme" && a.sleepH !== undefined);
    if (k === "seance_non" || k === "seance_moitie") return !mine.some(a => a.type === "seance_faite");
    // « Je suis allée à la salle, squat 3 × 8 » : les séries le disent déjà.
    if (k === "seance_oui") return !mine.some(a => a.type === "seance_faite" || a.type === "serie");
    if (k === "comme") return !mine.some(a => a.type === "repas" && a.from === h.text);
    if (k === "combien") return !mine.some(a => a.type === "serie" && a.exercise === h.hint.exercise);
    if (k === "repas_quoi") return !mine.some(a => a.type === "repas");
    if (k === "moral" || k === "joie" || k === "peur") return !res.heard;
    // « Taille 82, j'ai perdu 2 cm » : le chiffre du jour suffit, l'écart se calcule.
    if (k === "mesure" && !h.hint.tape) return !mine.some(a => a.type === "mesure" && (!h.hint.tour || a.zone === h.hint.tour));
    if (k === "objectif") return !mine.some(a => a.type === "habitude" && a.id === h.hint.habit);
    return true;
  })
  // « Vendredi, samedi et dimanche : repos » : une carte, pas trois. Celle d'aujourd'hui, elle, peut déplacer la séance.
  .filter((h, i, all) => h.hint.kind !== "repos" || !h.day || !all.some((x, j) => j < i && x.hint.kind === "repos" && !!x.day));

/** Ce à quoi l'IA vient de répondre avec ses mots. @type {Set<string>} */
const SPOKEN_TO = new Set(["moral", "joie", "peur", "ressenti", "aide", "repas_quoi"]);
/**
 * La lecture de l'IA, relue par celle du téléphone : un nombre se compare (« 5 000 pas » ne coche pas « 8 000 pas »), « j'ai plus mal »
 * se demande au lieu de se deviner, ses règles ne partent pas dans un message au coach, et ce qu'elle laisse de côté sans le dire (une
 * séance pas faite, « j'ai fini » sans séance notée, un exercice sans son chiffre) a sa carte. Une humeur, non : elle vient d'y répondre.
 * Un tour de taille lu sur le téléphone et oublié par l'IA est repris (`addTape`).
 * @param {any[]} actions celles de l'IA, validées @param {readonly any[]} local `rejected` de la lecture du téléphone @param {readonly any[]} [read] ses `actions`
 * @returns {{ actions: any[], hints: any[] }}
 */
export function checkAI(actions, local, read = []) {
  // « Une quiche, et ce soir pareil » : l'IA a pu noter les deux ; sinon, c'est sa quiche à elle qui revient, avec ses chiffres.
  const ate = actions.filter(a => a.type === "repas" && !E.sameMealAs(String(a.label))), told = read.filter(a => a && a.type === "repas");
  const hints = local.filter(r => r && r.hint && !SPOKEN_TO.has(r.hint.kind) && !(r.hint.kind === "comme" && r.raw.meal && ate.length > told.length))
    .map(r => (r.hint.kind === "comme" && r.raw.meal && ate.length === told.length ? { ...r, raw: { ...r.raw, meal: ate[told.findIndex(a => a.label === r.raw.meal.label)] || r.raw.meal } } : r));
  const wrong = (/** @type {any} */ a) => hints.some(({ hint: h }) => (h.kind === "objectif" && a.type === "habitude" && a.id === h.habit && a.done === true)
    || ((h.kind === "plus_mal" || h.kind === "mieux") && a.type === "forme" && !!a.pain && a.pain.zone === h.zone && a.pain.score === 0)
    || (h.tape === "hauteur" && a.type === "mesure" && a.zone === "taille" && a.cm >= 140)); // « taille 170 » : sa hauteur
  const secret = hints.some(r => r.hint.kind === "regles");
  // « Ce midi, comme hier » : l'écran retrouve le vrai repas, jamais une ligne « Comme hier » avec des calories devinées.
  const again = actions.filter(a => a.type === "repas" && E.sameMealAs(String(a.label)));
  if (again.length && !hints.some(r => r.hint.kind === "comme")) hints.push(...again.map(a => ({ raw: { text: a.label }, why: HINT_WHY, hint: { kind: "comme" } })));
  const kept = addTape(actions.filter(a => !again.includes(a)), read).flatMap(a => {
    // Ses règles, dites sans demander de prévenir le coach : jamais dans un message qui lui part.
    if (secret && a.type === "note_coach") {
      const text = String(a.text || "").split(/(?<=[.!?])\s+/).filter(t => !/\b(?:r[èe]gles|menstru\w*)\b/i.test(t)).join(" ").trim();
      return text ? [{ ...a, text }] : [];
    }
    if (!wrong(a)) return [a];
    const { pain, ...rest } = a;
    return a.type === "forme" && Object.keys(rest).length > 1 ? [rest] : []; // « bien dormi, plus mal au genou » : la nuit reste
  });
  // « Rien mangé ce matin » n'a pas besoin de sa carte quand l'IA a déjà noté le repas qui suit ; un exercice sans son chiffre non plus,
  // quand elle a noté des séries.
  const has = (/** @type {string} */ type) => kept.some(a => a.type === type);
  return { actions: kept, hints: [...hints.filter(r => r.hint.kind !== "jeun" || !has("repas")), ...(has("serie") ? [] : local.filter(lacksCount))] };
}

/**
 * Les tours lus par le téléphone (« tour de taille 82 ») : ceux que l'IA a laissés de côté s'ajoutent, et une pesée de 82 kg ou un message
 * au coach qui ne fait que les redire part. @param {any[]} actions @param {readonly any[]} read @returns {any[]}
 */
function addTape(actions, read) {
  const tape = read.filter(a => a && a.type === "mesure"), has = (/** @type {string} */ type) => read.some(a => a && a.type === type);
  if (!tape.length) return actions;
  const cms = new Set(tape.flatMap(a => [a.cm, a.said]));
  const echo = (/** @type {any} */ a) => (a.type === "poids" ? !has("poids") && cms.has(a.kg)
    : a.type === "note_coach" && !has("note_coach") && /\b(?:tours? d|mensurations?\b)/i.test(a.text) && (String(a.text).match(/\d+(?:[.,]\d+)?/g) || []).every(n => cms.has(Number(n.replace(",", ".")))));
  const kept = actions.filter(a => !echo(a));
  return [...kept, ...tape.filter(t => !kept.some(a => a.type === "mesure" && a.zone === t.zone))];
}

/** « 1,5 L », « 5 000 pas ». @param {number} n @param {'pas'|'eau'|undefined} count */
const howMuch = (n, count) => (count === "eau" ? `${num(n, 2)}${NB}L` : `${num(n, 0)}${NB}pas`);

/**
 * Ce que dit une carte. `go` : une adresse ; `move` : le jour de la séance à déplacer, et le mot du bouton ; `ask` : une question ;
 * `tell` : le dire au coach (`say` : le message, quand les mots dictés ne suffisent pas ; `ring` : le mot du bouton) ; `picks` : des
 * réponses toutes prêtes (ce qui manque à la série, et le mot du bouton) ; `fill` : de quoi saisir le reste soi-même ; `meals` : les repas
 * à refaire.
 * @typedef {{ icon: string, title: string, text: string, tone?: 'info', go?: { to: string, label: string, icon: string }, move?: { date: string, label: string }, tell?: boolean, say?: string, ring?: string, ask?: boolean, picks?: { label: string, patch: any }[], fill?: { label: string, start: any }, meals?: import("../../lib/types.js").Meal[] }} HintCard
 */
/** @typedef {{ w: World, me: Client, coach: string, today: string, now: number, actions: readonly any[], base: string }} HintCtx */

/** « Avec les règles de Léa… » au milieu d'une phrase. @param {string} t */
const uncap = t => t.charAt(0).toLowerCase() + t.slice(1);
/** Le jour de la séance dont parle le texte : celui du texte, ou un jour à venir (« demain », « jeudi »). @param {Hinted} h @param {string} today */
const sessionDay = ({ hint: h, day }, today) => (h.when === undefined ? (day ? day.date : today) : addDays(today, h.week ? (h.when - weekday(today) + 7) % 7 : h.when));

/** Durées proposées d'un toucher, pour un sport ou un effort continu. */
const TIMES = [15, 20, 30, 45, 60];
/** Jusqu'où un chiffre dit sans unité peut être des kilomètres (absent : seulement une durée). @type {Record<string, number>} */
const KM = { course: 60, "course-fractionnee": 30, marche: 50, "marche-rapide": 50, "marche-inclinee": 20, velo: 250, "velo-air": 60, rameur: 42, "ski-erg": 42, natation: 10 };
/** « Vélo 45 » : ce que ce 45 peut vouloir dire, d'un toucher. @param {number} n @param {string} id @returns {{ label: string, patch: any }[]} */
const heardAs = (n, id) => [
  ...(Number.isInteger(n) && n >= 1 && n <= 300 ? [{ label: n % 60 ? `${n}${NB}min` : `${n / 60}${NB}h`, patch: { sec: n * 60 } }] : []),
  ...(n <= (KM[id] || 0) ? [{ label: `${num(n, 1)}${NB}km`, patch: { m: Math.round(n * 1000) } }] : []),
  ...(KM[id] && Number.isInteger(n) && n >= 100 && n % 50 === 0 ? [{ label: `${num(n)}${NB}m`, patch: { m: n } }] : []),
];
/**
 * « J'ai fait du vélo », « les squats, c'était dur » : il ne manque que combien. Un sport : sa durée, d'un toucher. Un exercice de la
 * séance du jour : « comme prévu ». Sinon, la feuille des séries, vide : un chiffre rempli d'avance se validerait sans être lu.
 * @param {Hinted} h @param {HintCtx} o @returns {HintCard}
 */
function countCard({ hint: h, day }, { w, me, today, now }) {
  const raw = h.raw || {}, name = h.exercise || "Exercice", ex = getExercise(raw.exerciseId) || exerciseByName(name);
  const kg = typeof raw.kg === "number" && raw.kg > 0 ? ` à ${num(raw.kg, 2)}${NB}kg` : "";
  // Un sport de la vie (yoga, foot), ou un effort continu (vélo, course) : une durée.
  if (!ex || (ex.region === "cardio" && ex.pattern === "cardio")) {
    // « Vélo 3 × 10 » : trois fois dix minutes, ou trois fois dix kilomètres.
    const times = raw.sets > 1 ? `${raw.sets}${NB}×${NB}` : "", heard = typeof raw.hear === "number" ? heardAs(raw.hear, ex ? ex.id : "").map(x => ({ ...x, label: `${times}${x.label}` })) : [];
    if (heard.length) {
      return { icon: "timer", title: `${name}${NB}: ${heard.map(x => x.label).join(" ou ")}${NB}?`, text: "Touche la bonne réponse, et la ligne est prête.", tone: "info",
        picks: heard, fill: { label: "Autre chose", start: { ...raw, sec: 1800 } } };
    }
    return { icon: "timer", title: `${name}${NB}: combien de temps${NB}?`, text: "Touche la durée, et la ligne est prête.", tone: "info",
      picks: TIMES.map(m => ({ label: m === 60 ? `1${NB}h` : `${m}${NB}min`, patch: { sec: m * 60 } })), fill: { label: "Autre durée", start: { ...raw, sec: 1800 } } };
  }
  const plan = !day || day.date === today ? E.todayFor(w, me.id, now) : null;
  /** @type {any} */
  const it = plan && plan.kind === "seance" ? plan.items.find((/** @type {any} */ i) => i && (raw.itemId ? i.itemId === raw.itemId : i.exerciseId === ex.id) && (i.blockType === "series" || i.blockType === "superset") && Array.isArray(i.sets) && i.sets.length) : null;
  const hold = ex.unit === "sec", goal = it ? (it.target && it.target.reps) || it.sets[0].reps : 0, secs = it ? it.sets[0].sec : 0;
  const load = raw.kg || (it && it.target && it.target.kg) || 0, sets = it ? it.sets.length : 0;
  const asPlanned = hold ? (secs > 0 ? { sets, sec: secs } : null) : goal > 0 ? { sets, reps: goal, ...(load > 0 ? { kg: load } : {}) } : null;
  return { icon: "dumbbell", title: `${name}${kg}${NB}: combien${NB}?`, text: hold ? "Il manque la durée, par exemple 3 fois 30 secondes." : "Il manque tes séries et tes répétitions.", tone: "info",
    ...(asPlanned ? { picks: [{ label: `Comme prévu${NB}: ${sets}${NB}×${NB}${hold ? fmtSec(secs) : goal}${!hold && load > 0 ? ` à ${num(load, 2)}${NB}kg` : ""}`, patch: asPlanned }] } : {}),
    fill: { label: asPlanned ? "Autre chose" : "Dire combien", start: { ...raw, ...(hold ? { sec: secs || 30 } : {}) } } };
}

/**
 * Une séance pas faite, ou qu'on ne pourra pas faire : ce que prévoient ses règles, et le geste s'il y en a un (la mettre un autre
 * jour, prévenir le coach d'un rendez-vous). @param {string} date @param {HintCtx} o @returns {HintCard}
 */
function missedCard(date, { w, me, coach, today, now, base }) {
  const see = { to: `${base}/seances`, label: "Voir mes séances", icon: "calendar" };
  if (date < today) return { icon: "calendar-x", title: "Pas de souci, rien à noter.", text: "L'app l'a déjà vue, et ton programme continue. Tu n'as rien à faire.", tell: true, go: see };
  const ag = E.agendaFor(w, me.id, now), d = ag.days.find(x => x.date === date), which = E.deJour(date, today);
  if (d && d.status === "faite") return { icon: "circle-check", title: `Ta séance ${which} est déjà notée.`, text: "Rien ne change.", go: see };
  if (!d || d.kind !== "seance" || !d.sessionId || d.optional) return { icon: "calendar-x", title: `Pas de séance prévue ${E.dayWord(date, today)}.`, text: "Rien à rattraper : ton programme continue comme avant.", tell: true, go: see };
  const way = moveWay(w, me, date, now, !!coach), program = E.programFor(w, me.id);
  if (way && way.inPerson) return { icon: "calendar-clock", title: `Ta séance ${which} est un rendez-vous avec ${coach}.`, text: `Préviens ${coach}${NB}: ton message est déjà écrit.`, move: { date, label: `Prévenir ${coach}` } };
  const rules = missedText({ schedule: program ? E.scheduleOf(program).mode : undefined, missed: E.rulesOf(w, me.id).missed }, coach).replace(/^Pas de souci\. /, "");
  const move = way && way.kind === "move" ? { move: { date, label: "La mettre un autre jour" } } : {};
  if (date > today) return { icon: "calendar-clock", title: `Ta séance ${which} peut changer de jour.`, text: `${move.move ? `Choisis-en un autre, ou laisse faire${NB}: ` : ""}${move.move ? uncap(rules) : rules}`, tell: !move.move, ...move };
  return { icon: "calendar-clock", title: "Pas de souci, rien à noter.", text: way && way.kind === "free" ? freeText(w, me, now) : rules, tell: true, ...move };
}

/** De quoi montrer comment le dire. @type {Record<string, number>} */
const SAMPLE_CM = { taille: 82, hanches: 98, poitrine: 95, cuisse: 56, bras: 31 };
/**
 * Un tour dit sans le chiffre du jour, que l'app ne suit pas, ou dit deux fois ; ou sa taille debout (ai/tape-read.js).
 * @param {HintSaid} h @param {HintCtx} o @returns {HintCard}
 */
function tapeCard(h, { w, me, coach, today, base }) {
  const m = measureOf(h.tour), icon = "ruler";
  if (h.tape === "autre") return { icon, title: "Ce tour-là ne se suit pas ici.", text: "L'app garde la taille, les hanches, la poitrine, une cuisse et un bras.", tell: true };
  if (h.tape === "hauteur") return { icon, title: "Ta taille debout ne se note pas ici.", ...(coach ? { text: `Elle sert à calculer tes besoins${NB}: ${coach} peut la noter sur ta fiche.`, tell: true }
    : { text: "Elle sert à calculer tes besoins : elle est dans Moi, « Mon profil ».", go: { to: `${base}/moi?voir=profil`, label: "Ouvrir mon profil", icon: "user" } }) };
  if (h.tape === "deux" && m) return m.id === "bras" || m.id === "cuisse" ? { icon, title: `${m.id === "bras" ? "Un seul bras" : "Une seule cuisse"} suffit.`, text: `Le premier chiffre est gardé. ${m.id === "bras" ? "Mesure toujours le même" : "Mesure toujours la même"}${NB}: tu verras mieux ce qui change.` }
    : { icon, title: `Ton ${m.low} est dit deux fois.`, text: "Le premier chiffre est gardé : touche sa ligne pour le corriger." };
  const days = E.daysOf(w, me.id), can = E.measureLines(days).length > 0 || measuresOffered(me, days, today);
  return { icon, title: `${m ? `Ton ${m.low}` : "Tes mensurations"}, à combien${NB}?`, text: `Dis le chiffre du jour${NB}: « ${m ? m.low : "tour de taille"} ${SAMPLE_CM[m ? m.id : "taille"]}${NB}cm ». L'app calcule la différence toute seule.`,
    ...(can ? { go: { to: `${base}/progres?mesures=1`, label: "Noter mes mensurations", icon } } : {}) };
}

/** @param {Hinted} said @param {HintCtx} o @returns {HintCard} */
export function hintSaid(said, o) {
  const { hint: h, day } = said, { w, me, coach, today, now, actions, base } = o;
  const date = day ? day.date : today, zone = E.zoneTon(h.zone || "");
  switch (h.kind) {
    case "regles": {
      const on = !!(me.cycle && me.cycle.enabled);
      return { icon: "droplet", title: "Tes règles se notent dans « Mon cycle ».",
        text: on ? (coach ? `En privé${NB}: dis comment tu te sens, ta séance s'adapte. Tu choisis si ${coach} le voit.` : `En privé${NB}: dis comment tu te sens, ta séance s'adapte.`)
          : `En privé. Si tu l'actives, ta séance s'adapte les jours où ça ne va pas${coach ? `, et ${coach} n'en voit rien sans ton accord` : ""}.`,
        go: { to: `${base}/cycle`, label: on ? "Dire comment je me sens" : "Ouvrir « Mon cycle »", icon: "droplet" } };
    }
    case "seance_non": return missedCard(sessionDay(said, today), o);
    case "seance_moitie": {
      const sets = actions.some(a => a.type === "serie" && sameDay(a, { day })), title = "Une séance à moitié faite, ça compte.";
      if (date !== today) return { icon: "dumbbell", title, text: sets ? "Tes séries seront notées à ce jour-là." : `Dis ce que tu as fait (« squat, 3 séries de 8 »)${NB}: ce sera noté à ce jour-là.`, tell: true };
      const plan = E.agendaFor(w, me.id, now).today, due = plan.kind === "seance" && !!plan.sessionId;
      if (plan.kind === "faite") return { icon: "dumbbell", title, text: "Celle d'aujourd'hui est déjà notée.", tell: true, go: { to: `${base}/seances`, label: "Voir mes séances", icon: "calendar" } };
      return { icon: "dumbbell", title, tell: true,
        text: sets ? (due ? `Une fois tes séries notées, ouvre ta séance et touche « Arrêter là »${NB}: elle compte.` : "Tes séries comptent, même sans le reste.")
          : `Dis ce que tu as fait (« squat, 3 séries de 8 »)${due ? `, ou ouvre ta séance${NB}: note ce qui est fait, puis touche « Arrêter là »` : ""}.`,
        ...(due && !sets ? { go: { to: `${base}/seance/aujourdhui`, label: "Ouvrir ma séance", icon: "dumbbell" } } : {}) };
    }
    case "repos": {
      const due = date === today ? E.agendaFor(w, me.id, now).days.find(x => x.date === today) : undefined;
      if (due && due.kind === "seance" && due.status !== "faite" && due.sessionId && !due.optional) return missedCard(date, o);
      return { icon: "circle-check", title: "Un jour de repos ne se note pas.", text: "Le repos compte autant que les séances : tu n'as rien à faire.",
        ...(/m[ée]decin|docteur|kin[ée]|ost[ée]o|sage-femme|infirmi/i.test(said.text) ? { tell: true } : {}) };
    }
    case "echauffement": return { icon: "flame", title: "L'échauffement ne se note pas à part.", text: `Il compte, et tu as bien fait. Si c'était du vélo ou du tapis, dis-le${NB}: « 10 min de vélo ».` };
    case "pas_fait": return { icon: "info", title: "Ce que tu n'as pas fait ne se note pas.", text: "Tu n'as rien à faire de plus.", tell: true };
    case "seance_oui": {
      const see = { to: `${base}/seances`, label: "Voir mes séances", icon: "calendar" }, plan = date === today ? E.agendaFor(w, me.id, now).today : null;
      if (h.due) return { icon: "circle-check", title: `Ta séance ${ofPast(date, today)} est faite${NB}?`, text: `Même sans les chiffres, elle compte${NB}: tu pourras les ajouter après.${h.rpe ? ` Ton ressenti sera noté${NB}: « ${E.effortWordLow(h.rpe)} »${me.level === "essentiel" ? "" : ` (${h.rpe}/10)`}.` : ""}`, tone: "info", ask: true };
      if (plan && plan.kind === "faite") return { icon: "circle-check", title: "Ta séance d'aujourd'hui est déjà notée.", text: "Tu as fait autre chose en plus ? Dis quoi : « 30 min de vélo ».", go: see };
      return { icon: "dumbbell", title: `Pas de séance à noter ${pastWord(date, today)}.`, text: "Dis ce que tu as fait, ça compte en plus : « 30 min de vélo », « squat, 3 séries de 8 ».", go: see };
    }
    case "trop_dur": return { icon: "dumbbell", title: `${cleanText(h.exercise, 60)}${NB}: trop dur pour l'instant${NB}?`, tell: true,
      text: "Ça arrive, surtout au début. Pendant ta séance, touche « Remplacer », puis « Trop difficile » : l'app propose plus facile." };
    // « Séance 8/10 » : une bonne séance, ou un effort de 8 ? L'app note l'effort, et le demande.
    case "ressenti": if (/\d/.test(said.text)) return { icon: "activity", title: "L'app note l'effort : facile, correct ou dur.", text: "Elle te le demande quand tu termines ta séance. Pour une séance dictée, dis « séance faite, c'était dur ».", tell: true };
      return { icon: "activity", title: "Dis-le en terminant ta séance.", text: "L'app te demande si c'était facile, correct ou dur. Pour une séance dictée, dis tout ensemble : « séance faite, c'était dur ».", tell: true };
    case "repas_quoi": return { icon: "utensils", title: `Tu as mangé quoi${NB}?`, text: "Dis-le simplement : « midi : riz, poulet, yaourt ». Un écart aussi se note : c'est un repas comme un autre." };
    case "comme": return h.again && h.again.list.length
      ? { icon: "utensils", tone: "info", title: `Le même repas${NB}: lequel${NB}?`, text: "Touche-le, et la ligne est prête.", meals: h.again.list.map(x => x.meal) }
      : { icon: "utensils", title: h.again && h.again.day ? `${nothingSame(h.again, today)}.` : "Je ne retrouve pas ce repas.", text: "Dis ce que tu as mangé : « midi : riz, poulet, yaourt »." };
    case "moral": return { icon: "heart", title: "Ça arrive à tout le monde.", tell: true,
      text: coach ? `Ça ne se note pas, mais ça compte${NB}: ${coach} peut t'aider si tu le dis.` : "Ça ne se note pas, mais ça compte. Fais court aujourd'hui, ou repose-toi." };
    case "joie": return { icon: "heart", title: "Bien joué.", text: coach ? `Ça ne se note pas, mais ça fera plaisir à ${coach}.` : "Garde ce rythme.", tell: true };
    case "peur": return { icon: "heart", title: "Avoir peur, ça arrive à tout le monde.", tell: true,
      text: coach ? `Va à ton rythme${NB}: une séance s'arrête quand tu veux. Dis à ${coach} ce qui te fait peur, ça se règle ensemble.` : "Va à ton rythme : une séance s'arrête quand tu veux." };
    case "question": if (coach && E.rulesOf(w).assistant === "saisies") return { icon: "circle-help", title: `Une question${NB}?`, text: `Ici, tu racontes ta journée. Ta question, pose-la à ${coach}.`, tell: true, ring: `Demander à ${coach}` };
      return { icon: "circle-help", title: `Une question${NB}?`, text: `Ici, tu racontes ta journée. L'assistant te répond tout de suite${coach ? `, ${coach} aussi peut répondre` : ""}.`,
      go: { to: `${base}/assistant?q=${encodeURIComponent(cap(said.text))}`, label: "Demander à l'assistant", icon: "sparkles" }, tell: true, ring: `Demander à ${coach}` };
    case "combien": return countCard(said, { w, me, coach, today, now, actions, base });
    case "aide": return { icon: "info", title: "Dis juste ce que tu as fait, mangé ou dormi.", text: "Par exemple : « séance faite », « bien dormi », « midi : riz, poulet, yaourt »." };
    case "kilos": return { icon: "scale", title: "Dis plutôt ta pesée du jour.", text: `Par exemple « pesée 68,4 kg »${NB}: l'app calcule la différence toute seule.` };
    case "poids": return h.kg !== undefined
      ? { icon: "scale", title: `${num(h.kg, 1)}${NB}kg${NB}: ta pesée${NB}?`, text: "Si c'était la charge d'un exercice, redis-la avec son nom.", tone: "info", ask: true }
      : { icon: "scale", title: `Ta pesée, à combien${NB}?`, text: "Redis-la avec son chiffre : « pesée 68,4 kg »." };
    case "jeun": return { icon: "utensils", title: "Ce que tu n'as pas mangé ne se note pas.", text: "L'app compte seulement ce que tu manges." };
    case "coucher": return { icon: "moon", title: "Il manque la durée de ta nuit.", text: "Redis-la : « dormi 6 h », ou « dormi de minuit à 6 h »." };
    case "sieste": return { icon: "moon", title: "Une sieste ne compte pas dans ta nuit.", text: "Ici, dis seulement les heures de la nuit : « dormi 6 h »." };
    case "mesure": return tapeCard(h, o);
    case "plus_mal": return { icon: "hand", title: `${cap(zone)}${NB}: plus mal du tout, ou encore plus mal${NB}?`, text: "Ça se dit pareil : à toi de choisir, pour ne pas noter l'inverse.", tone: "info", ask: true };
    case "mieux": return { icon: "hand", title: `${cap(zone)} ${/^tes /.test(zone) ? "vont" : "va"} mieux${NB}: encore un peu mal${NB}?`, text: "Ta séance du jour en tient compte.", tone: "info", ask: true };
    case "objectif": {
      const rec = E.daysOf(w, me.id)[date], done = !!(rec && rec.habits && rec.habits[h.habit || ""]), name = cleanText(h.habit, 60);
      return { icon: "repeat", title: `${howMuch(h.n || 0, h.count)}${NB}: ton but est ${howMuch(h.goal || 0, h.count)}.`,
        text: done ? `« ${name} » est pourtant déjà coché : décoche-le si ce n'est pas atteint.` : `« ${name} » n'est donc pas coché.${date === today ? " Si tu l'atteins plus tard, coche-le sur l'accueil." : ""}` };
    }
    case "compteur": {
      const title = h.count === "eau" ? "L'eau ne se note pas toute seule." : "Les pas ne se notent pas tout seuls.";
      return canPickHabits(w) ? { icon: "repeat", title, text: `Il faut une habitude pour ça${NB}: choisis-la, puis coche-la d'un toucher chaque jour.`, go: { to: `${base}/moi?habitudes=1`, label: "Choisir mes habitudes", icon: "circle-check" } }
        : { icon: "repeat", title, text: `Il faut une habitude pour ça, et tu n'en as pas${NB}: ${coach} peut l'ajouter.`, tell: true, say: `${cap(said.text)}. Peux-tu m'ajouter une habitude pour ${h.count === "eau" ? "l'eau" : "mes pas"}${NB}?` };
    }
    default: return { icon: "info", title: "Ça ne se note pas ici.", text: "" };
  }
}

/**
 * Les cartes, dans l'aperçu puis dans le reçu (`done` : les questions n'y ajoutent plus de ligne, elles mènent à leur écran).
 * @param {{ items: Hinted[], w: World, me: Client, base: string, coach: string, now: number, today: string, actions: readonly any[], done?: boolean,
 *   onMove: (date: string) => void, onPain?: (h: Hinted, gone: boolean) => void, onWeigh?: (h: Hinted) => void, onSession?: (h: Hinted) => void,
 *   onCount?: (h: Hinted, serie: any) => void, onFill?: (h: Hinted, start: any) => void, onMeal?: (h: Hinted, meal: import("../../lib/types.js").Meal) => void }} p
 */
export function HintCards({ items, w, me, base, coach, now, today, actions, done = false, onMove, onPain, onWeigh, onSession, onCount, onFill, onMeal }) {
  const nav = useNav();
  if (!items.length) return null;
  const many = items.length + actions.length > 1;
  return html`<section class="section sb-hints" onClickCapture=${stopEcho}>
    <div class="section-head"><h2 class="h3">${items.every(h => wantsMore(h.hint)) ? "À compléter" : "À savoir"}</h2></div>
    <div class="stack" style="--gap:10px">${items.map(h => {
      const said = hintSaid(h, { w, me, coach, today, now, actions, base }), k = h.hint.kind;
      const zone = h.hint.zone ? `&zone=${encodeURIComponent(h.hint.zone)}` : "";
      /** @type {any[]} */
      const acts = [];
      if (said.ask && k === "seance_oui") acts.push(done || !onSession ? html`<${Button} kind="secondary" icon="calendar" onClick=${() => nav.go(`${base}/seances`)}>Voir mes séances<//>`
        : html`<${Button} kind="secondary" icon="check" onClick=${() => onSession(h)}>Oui, la noter faite<//>`);
      else if (said.ask && k !== "poids") {
        if (done || !onPain) acts.push(html`<${Button} kind="secondary" icon="hand" onClick=${() => nav.go(`${base}/forme?douleur=1${zone}`)}>Dire comment ça va<//>`);
        else acts.push(html`<${Button} kind="secondary" onClick=${() => onPain(h, true)}>${k === "mieux" ? "Plus du tout" : "Plus mal du tout"}<//>`,
          html`<${Button} kind="secondary" onClick=${() => onPain(h, false)}>${k === "mieux" ? "Encore un peu" : "Encore plus mal"}<//>`);
      }
      if (said.ask && k === "poids") acts.push(done || !onWeigh ? html`<${Button} kind="secondary" icon="scale" onClick=${() => nav.go(`${base}/progres`)}>Noter ma pesée<//>`
        : html`<${Button} kind="secondary" icon="check" onClick=${() => onWeigh(h)}>Oui, c'est ma pesée<//>`);
      if (said.meals && onMeal) acts.push(...said.meals.map(m => html`<${Button} key=${m.id} kind="secondary" icon="repeat" onClick=${() => onMeal(h, m)}>${cleanText(m.label, 70)}<//>`));
      if (said.picks && onCount) acts.push(...said.picks.map(p => html`<${Button} key=${p.label} kind="secondary" onClick=${() => onCount(h, { ...h.hint.raw, ...p.patch })}>${p.label}<//>`));
      if (said.fill && onFill) { const { label, start } = said.fill; acts.push(html`<${Button} kind=${acts.length ? "ghost" : "secondary"} icon="pencil" onClick=${() => onFill(h, start)}>${label}<//>`); }
      if (said.move) { const { date, label } = said.move; acts.push(html`<${Button} kind="secondary" icon="calendar-clock" onClick=${() => onMove(date)}>${label}<//>`); }
      if (said.go) { const { to, label, icon } = said.go; acts.push(html`<${Button} kind="secondary" icon=${icon} onClick=${() => nav.go(to)}>${label}<//>`); }
      if (said.tell && coach) acts.push(html`<${Button} kind=${acts.length ? "ghost" : "secondary"} icon="message-circle" onClick=${() => nav.go(`${base}/fil?texte=${encodeURIComponent(said.say || cap(h.text))}`)}>${said.ring || `Le dire à ${coach}`}<//>`);
      return html`<${Notice} key=${`${k}${h.hint.zone || ""}${h.hint.count || ""}${h.hint.exercise || ""}${h.hint.tape || ""}${h.hint.tour || ""}${k === "comme" ? h.text : ""}${h.day ? h.day.date : ""}`} tone=${said.tone || "neutral"} icon=${said.icon} title=${said.title}
        action=${acts.length > 0 && html`<div class="hstack wrap sb-hint-acts" style="--gap:8px">${acts}</div>`}>
        ${many && h.text && html`<span class="sb-hint-said">« ${h.text} »</span> `}${said.text}
      <//>`;
    })}</div>
  </section>`;
}
