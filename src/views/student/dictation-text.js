// @ts-check
/**
 * Dictée : ce que l'élève lit. Les raisons de refus du validateur (src/ai/actions.js) sont écrites pour le code
 * (« type d'action inconnu », « séries hors limites ») ; ici, elles deviennent des mots simples, à lire après
 * « Pas compris : ». Et l'ordre d'affichage suit la journée : séance, forme, pesée, repas, habitudes, messages.
 * Pur, sans navigateur.
 */
import { cleanText, num } from "../../lib/format.js";
import { MEAL_MOMENTS, nutritionModeOf, daysOf, painListOf, strongPending, dayWord } from "../../engine/index.js";
import { durationText } from "../../ai/actions.js";
import { NB } from "./settings-words.js";

/** @typedef {import("../../lib/types.js").Action} Action */

const RANK = { serie: 0, seance_faite: 1, forme: 2, poids: 3, mesure: 4, repas: 5, habitude: 6, note_coach: 7 };

/**
 * Douleurs dites sans note (« un peu mal au genou », `painsToRate`) qui ne sont pas déjà une ligne « forme » de
 * l'aperçu (EQ-11). « Tout noter » demande d'abord leur note ; laissées sans note, le reçu les dit « pas notées ».
 * @template {{ zone: string }} P @param {readonly P[]} pains @param {readonly unknown[]} actions @returns {P[]}
 */
export function painsLeft(pains, actions) {
  const noted = new Set((Array.isArray(actions) ? actions : [])
    .map(a => /** @type {any} */ (a))
    .filter(a => a && a.type === "forme" && a.pain && typeof a.pain.zone === "string")
    .map(a => a.pain.zone));
  return (Array.isArray(pains) ? pains : []).filter(p => p && !noted.has(p.zone));
}
/** Cette ligne de forme parle-t-elle d'aujourd'hui ? @param {any} a @param {string} today */
const ofToday = (a, today) => !!a && a.type === "forme" && (!a.day || (a.day.sure && a.day.date === today));
/**
 * Les douleurs qu'« aucune douleur » concerne : celles notées aujourd'hui, et une douleur forte d'avant qui attend des nouvelles.
 * @param {import("../../lib/types.js").World} w @param {string} clientId @param {string} today @returns {{ zone: string, score: number, date: string }[]}
 */
function painsHere(w, clientId, today) {
  const days = daysOf(w, clientId), out = painListOf(days[today] && days[today].readiness).map(p => ({ zone: p.zone, score: p.score, date: today }));
  for (const p of strongPending(days, today)) if (!out.some(x => x.zone === p.zone)) out.push({ zone: p.zone, score: p.score, date: p.date });
  return out;
}
/**
 * « Aucune douleur » alors qu'une douleur est notée aujourd'hui, ou qu'une douleur forte d'avant attend des nouvelles : une ligne par
 * zone (« plus mal au genou »), que l'élève valide en la voyant. Un mot général n'efface jamais une douleur (VE-01, VE-04). « Plus mal
 * au dos » : celui des deux qui est noté.
 * @param {import("../../lib/types.js").World} w @param {string} clientId @param {any} a une ligne @param {readonly any[]} actions toutes les lignes
 * @param {string} today @returns {any[]} cette ligne, ou celles qui la remplacent
 */
export function spellNone(w, clientId, a, actions, today) {
  if (!ofToday(a, today)) return [a];
  const here = painsHere(w, clientId, today).map(p => p.zone);
  if (a.pain && a.pain.score === 0 && a.pain.zone === "bas_dos" && here.includes("haut_dos") && !here.includes("bas_dos") && !/bas du dos|lombaire|reins/i.test(a.pain.note || "")) return [{ ...a, pain: { ...a.pain, zone: "haut_dos" } }];
  if (a.noPain !== true) return [a];
  const zones = here.filter(z => !actions.some(x => x !== a && ofToday(x, today) && x.pain && x.pain.zone === z));
  if (!zones.length) return [a];
  const { noPain, ...rest } = a;
  return [...(rest.sleep !== undefined || rest.energy !== undefined || rest.sleepH !== undefined ? [rest] : []),
    ...zones.map(zone => ({ type: "forme", pain: { zone, score: 0 }, ...(a.day ? { day: a.day } : {}) }))];
}
/**
 * « Plus mal au genou » : ce qui était noté, dit sous la ligne (« Notée 4/10 aujourd'hui »), pour valider en connaissance de cause. "" : rien.
 * @param {import("../../lib/types.js").World} w @param {string} clientId @param {any} a @param {string} today @returns {string}
 */
export function wasPain(w, clientId, a, today) {
  const p = ofToday(a, today) && a.pain && a.pain.score === 0 ? painsHere(w, clientId, today).find(x => x.zone === a.pain.zone) : null;
  return p ? `Notée ${p.score}/10 ${dayWord(p.date, today)}` : "";
}

/** Sous-ligne d'une douleur dite sans note, dans l'aperçu (EQ-11). */
export const PAIN_TO_RATE = `Sans note de 1 à 10, elle ne sera pas notée. Touche pour la noter.`;
/** Sous-ligne d'une douleur laissée sans note, dans le reçu (EQ-11). */
export const PAIN_NOT_NOTED = `Pas notée${NB}: tu n'as pas donné de note de 1 à 10.`;

/**
 * Trie les actions pour l'aperçu et l'application (tri stable : deux séries gardent l'ordre dicté, et la fin de
 * séance passe après les séries).
 * @param {Action[]} actions @returns {Action[]}
 */
export function byKind(actions) {
  const rank = (/** @type {any} */ a) => (a && a.type in RANK ? RANK[/** @type {keyof typeof RANK} */ (a.type)] : 9);
  return (Array.isArray(actions) ? actions : [])
    .map((a, i) => ({ a, i }))
    .sort((p, q) => rank(p.a) - rank(q.a) || p.i - q.i)
    .map(p => p.a);
}

/**
 * Un exercice compris, sans son chiffre (« j'ai fait du vélo », « squat 80 kilos ») : il manque ses répétitions, sa durée ou sa distance.
 * @param {any} r @returns {boolean}
 */
export const lacksCount = r => !!r && !r.hint && !!r.raw && typeof r.raw === "object" && r.raw.type === "serie" && / : aucune répétition/.test(String(r.why || ""));

/**
 * Ce qui n'a pas été compris, dit simplement ; se lit après « Pas compris : ». Chaîne vide : rien à montrer (ce qui a été compris sans se
 * noter ici a sa carte, dictation-hints.js). Le texte venu de l'IA (nom d'exercice, mot dicté) reste du texte, coupé à 60 caractères.
 * @param {{ raw?: unknown, why?: unknown }} r @returns {string}
 */
export function unclear(r) {
  if (r && /** @type {any} */ (r).hint) return "";
  const why = typeof (r && r.why) === "string" ? String(r.why).trim() : "";
  const raw = r && r.raw && typeof r.raw === "object" ? /** @type {Record<string, unknown>} */ (r.raw) : {};
  const said = [raw.text, raw.label, raw.exercise, raw.name].find(v => typeof v === "string" && v.trim());
  const quote = typeof said === "string" ? `« ${cleanText(said, 60)} »` : "";
  const m = /^(.+) : (.+) hors limites$/.exec(why);
  if (m) return `${m[1]} (${m[2]} à vérifier)`;
  const n = /^(.+) : aucune répétition/.exec(why);
  if (n) return `${n[1]} (répétitions ou durée ?)`;
  if (why === "exercice manquant") return "une série sans nom d'exercice";
  if (/^douleur : zone/.test(why)) return "l'endroit de la douleur";
  if (/^douleur : note/.test(why)) return "la note de la douleur (0 à 10)";
  if (/^effort/.test(why)) return "la note d'effort (1 à 10)";
  if (/^heures de sommeil/.test(why)) return "tes heures de sommeil";
  if (/^sommeil/.test(why)) return "ton sommeil";
  if (/^énergie/.test(why)) return "ton énergie";
  if (/^forme/.test(why)) return "ta forme";
  if (/^repas/.test(why)) return "le repas";
  if (/^calories/.test(why)) return "les calories du repas";
  if (/^protéines/.test(why)) return "les protéines du repas";
  if (/^poids/.test(why)) return "la pesée (poids à vérifier)";
  const t = /^(tour de .+) : chiffre à vérifier/.exec(why);
  if (t || /^mesure/.test(why)) return t ? `ton ${t[1]} (en centimètres, à vérifier)` : "une mensuration";
  if (/^habitude inconnue/.test(why)) {
    // Les habitudes ont pour identifiant leur libellé (dictation-ctx.js) : l'id renvoyé est ce que l'IA a cru entendre.
    // Un identifiant technique (« h-eau », « sommeil_8h ») se lit comme des mots, jamais tel quel.
    const id = typeof raw.id === "string" ? raw.id.trim() : "";
    const word = /^[a-z0-9]+(?:[-_][a-z0-9]+)+$/.test(id) ? id.replace(/^h[-_]/, "").replace(/[-_]+/g, " ") : id;
    const h = word ? `« ${cleanText(word, 60)} »` : quote;
    return h ? `${h} (pas dans tes habitudes)` : "une habitude (pas dans ta liste)";
  }
  if (/^habitude/.test(why)) return "une habitude : faite ou pas ?";
  if (/^message vide/.test(why)) return "";
  if (/^trop d'actions/.test(why)) return "la fin (trop de choses d'un coup : dicte la suite à part)";
  if (/^pas de coach/.test(why)) return "le message pour un coach (en solo, rien n'est envoyé)";
  return quote || "une partie de ton texte";
}

/**
 * Lignes « Pas compris » sans doublons, dans l'ordre.
 * @param {{ raw?: unknown, why?: unknown }[]} rejected @returns {string[]}
 */
export function unclearLines(rejected) {
  return [...new Set((Array.isArray(rejected) ? rejected : []).map(unclear).filter(Boolean))];
}

/**
 * Tout ce qu'une analyse locale n'a pas pu retenir : ce qu'elle a écarté elle-même (« Squat barre » sans répétitions),
 * puis ce que le validateur refuse.
 * @param {{ rejected?: unknown }|null|undefined} local résultat de `localDictee`
 * @param {{ rejected?: unknown }|null|undefined} valid résultat de `validateActions`
 * @returns {{ raw?: unknown, why: string }[]}
 */
export function allRejected(local, valid) {
  const list = (/** @type {any} */ o) => (o && Array.isArray(o.rejected) ? o.rejected.filter((/** @type {any} */ r) => r && typeof r.why === "string") : []);
  return [...list(local), ...list(valid)];
}

/* ---------------- Durée d'une série : saisie lisible ---------------- */

/** Durée maximale d'une série dictée : 6 h (long footing, sortie vélo), comme la validation des actions. */
export const DUR_MAX = 21600;

/** @param {unknown} x @returns {x is number} */
const pos = x => typeof x === "number" && Number.isFinite(x) && x > 0;

/**
 * Échelle de saisie d'une durée dans l'aperçu : secondes pour un effort court (gainage 45 s), minutes à partir de 3 min
 * (footing 45 min, vélo 2 h 30 = 150 min). Jamais « 9000 s » à lire.
 * @param {unknown} sec @returns {'s'|'min'}
 */
export const durScale = sec => (pos(sec) && sec >= 180 ? "min" : "s");

/**
 * Nombre montré dans le champ pour cette échelle (en minutes : arrondi à la minute, 1 au moins).
 * @param {unknown} sec @param {'s'|'min'} scale @returns {number}
 */
export function durField(sec, scale) {
  const s = pos(sec) ? sec : 30;
  return scale === "min" ? Math.max(1, Math.round(s / 60)) : Math.max(1, Math.round(s));
}

/**
 * Secondes depuis le nombre saisi, de 1 s à 6 h.
 * @param {unknown} x @param {'s'|'min'} scale @returns {number}
 */
export function durFromField(x, scale) {
  const n = pos(x) ? x : 1;
  return Math.min(DUR_MAX, Math.max(1, Math.round(scale === "min" ? n * 60 : n)));
}

/**
 * Autre échelle, en gardant le nombre lu : « 10 » compris en secondes alors que c'était 10 minutes (comme le choix
 * répétitions / durée / distance, qui garde aussi le nombre). Le rappel lisible montre aussitôt le résultat.
 * @param {unknown} sec @param {'s'|'min'} from @returns {{ scale: 's'|'min', sec: number }}
 */
export function switchScale(sec, from) {
  const scale = from === "min" ? "s" : "min";
  return { scale, sec: durFromField(durField(sec, from), scale) };
}

/**
 * Rappel lisible sous le champ quand le nombre seul ne se lit pas d'un coup (« 150 min » → « 2 h 30 »,
 * « 90 s » → « 1 min 30 s ») ; vide quand le champ dit déjà tout (« 45 s », « 45 min »).
 * @param {unknown} sec @param {'s'|'min'} scale @returns {string}
 */
export function durHint(sec, scale) {
  if (!pos(sec)) return "";
  const s = Math.round(sec);
  const plain = scale === "min" ? s < 3600 && s % 60 === 0 : s < 60;
  return plain ? "" : durationText(s);
}

/* ---------------- Repas estimés ---------------- */

/** Marge des estimations de repas, dite à côté de chaque chiffre estimé. */
export const MEAL_MARGIN = "± 25 %";

/**
 * Chiffres d'un repas estimé, avec leur marge : « ≈ 240 kcal · 15 g de protéines · ± 25 % ».
 * Vide quand il n'y a rien à montrer (aucun chiffre, ou pas de chiffres pour cet élève).
 * @param {{ kcal?: unknown, protein?: unknown }|null|undefined} a @param {boolean} show @param {boolean} [margin] non : un repas déjà noté, refait
 */
export function mealFigures(a, show, margin = true) {
  if (!show || !a) return "";
  const parts = [];
  if (typeof a.kcal === "number" && Number.isFinite(a.kcal)) parts.push(`≈ ${num(a.kcal, 0)} kcal`);
  if (typeof a.protein === "number" && Number.isFinite(a.protein)) parts.push(`${num(a.protein, 0)} g de protéines`);
  return parts.length ? `${parts.join(" · ")}${margin ? ` · ${MEAL_MARGIN}` : ""}` : "";
}

/**
 * Sous un repas de l'aperçu : quand il se note, d'où il vient, ses chiffres (« Midi · comme samedi midi · ≈ 520 kcal »).
 * @param {{ kcal?: unknown, protein?: unknown, moment?: string, same?: string }} a @param {boolean} show
 */
export const mealSub = (a, show) => [a.moment ? /** @type {Record<string, string>} */ (MEAL_MOMENTS)[a.moment] : "", a.same || "", mealFigures(a, show, !a.same)].filter(Boolean).join(" · ");

/**
 * Chiffres des repas montrés à l'élève ? Selon le mode nutrition (K6, `nutritionModeOf` du moteur) : « calories » et
 * « macros » : oui ; « habitudes » et « aucune » (défauts sans réglage, selon le niveau) : non.
 * @param {{ nutrition?: unknown, level?: unknown }|null|undefined} client
 */
export function showMealNumbers(client) {
  if (!client) return false;
  const m = nutritionModeOf(/** @type {any} */ (client));
  return m === "calories" || m === "macros";
}

/* ---------------- Douleur : les mots de l'élève ---------------- */

/** Mots de chaque zone (sans accents), pour retrouver la phrase de l'élève qui parle de sa douleur. */
const ZONE_WORDS = /** @type {Record<string, string>} */ ({
  nuque: "nuque|cou",
  epaule: "epaules?",
  coude: "coudes?",
  poignet: "poignets?",
  haut_dos: "haut du dos|trapezes?|omoplates?",
  bas_dos: "bas du dos|lombaires?|reins|dos",
  abdos: "abdominaux|abdos?",
  hanche: "hanches?|aine",
  ischios: "ischio[- ]?jambiers?|ischios?|arriere (?:de la|des) cuisses?",
  genou: "genoux|genou|rotules?",
  mollet: "mollets?",
  cheville: "chevilles?|tendon d'?achille|achille",
  pied: "pieds?|talons?|voute plantaire",
});
/** Mots de la douleur (« mal », « gêne », « ça tire », « 6/10 »), sans « mal dormi ». */
const PAIN_WORDS = /\b(?:mal(?! dormi)|douleurs?|douloureu(?:x|se)|genee?s?|gener?|tirer?|tire|tiraill\w*|coinc\w*|bobo|sensible|raide|craqu\w*|lanc\w*|brul\w*|\d{1,2} ?(?:\/|sur) ?10)\b/;
/** @param {string} s */
const fold = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/**
 * Les mots de l'élève sur sa douleur, tirés du texte dicté : les morceaux qui nomment la zone (de préférence avec
 * « mal », « gêne »…). Gardés avec la douleur (`reportPain {note}`) : le coach lit ce que l'élève a dit. Vide sinon.
 * @param {unknown} text @param {unknown} zone @returns {string}
 */
export function painNote(text, zone) {
  const words = typeof zone === "string" && Object.prototype.hasOwnProperty.call(ZONE_WORDS, zone) ? ZONE_WORDS[zone] : "";
  if (typeof text !== "string" || !text.trim() || !words) return "";
  const re = new RegExp(`\\b(?:${words})\\b`);
  // Coupe aux phrases et aux virgules, pas dans un nombre (« 6,5 sur 10 », « 72.5 kg »).
  const parts = text.split(/[;!?\n]+|[.,](?!\d)\s*/).map(p => p.trim()).filter(Boolean);
  const named = parts.filter(p => re.test(fold(p)));
  const hurt = named.filter(p => PAIN_WORDS.test(fold(p)));
  return cleanText((hurt.length ? hurt : named).join(", "), 200);
}
