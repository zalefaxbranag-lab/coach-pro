// @ts-check
/**
 * Dictée : de quel jour parle l'élève ? (VE-12)
 *
 * « Hier squat 3 séries de 8, avant-hier pizza, et ce matin 63,9 sur la balance » : trois jours dans une phrase. L'analyse
 * (IA ou locale) ne connaît que le jour de son contexte : le texte est donc coupé ici, jour par jour, avant de lui être
 * donné, et chaque morceau s'analyse avec la séance de SON jour. Les mots du jour sont retirés du morceau.
 * - Compris : hier (matin, midi, soir), avant-hier, il y a trois jours, lundi (le dernier), lundi dernier, lundi 21, le 21
 *   (décembre), et les mots d'aujourd'hui (ce matin, cette nuit…).
 * - Un jour vaut pour ce qui le suit, jusqu'au jour d'après ; dit à la fin (« …, c'était hier »), pour ce qui précède.
 * - Pas sûr : jamais noté sans demander (`sure: false`, `options` : les jours possibles, le plus probable d'abord). Une
 *   nuit et une pesée dites plus loin après « hier » (elles sont souvent de ce matin), « mal dormi hier » (cette nuit, ou
 *   celle d'avant ?), « la séance de lundi » (faite lundi, ou rattrapée ?), « jeudi » un jeudi, « hier » entre minuit et 4 h.
 * - Un jour trop ancien ou à venir : `out`, rien n'en sera noté.
 * - « Je pourrai pas faire ma séance demain » : pas un jour à noter non plus ; sa carte dit quoi faire (ai/hints.js).
 * - Ne sont pas des jours : « depuis lundi », « mieux qu'hier », « avant jeudi », « on est jeudi », et tout ce qui est dit au
 *   coach. « La séance que je devais faire hier, je l'ai faite ce matin » : un renvoi, le jour est « ce matin ».
 * Pur : le jour et l'heure arrivent en arguments.
 */
import { addDays, weekday } from "../../lib/dates.js";
import { cap } from "../../lib/format.js";
import { mealCheck, sameMealAs } from "../../engine/index.js";
import { painsToRate } from "../../ai/fallback.js";
import { apostrophes } from "../../ai/safety.js";
import { comingIn } from "../../ai/hints.js";
import { lacksCount, painNote, painsLeft } from "./dictation-text.js";

/** @typedef {'matin'|'midi'|'gouter'|'soir'} Moment */
/**
 * Un morceau du texte et son jour. `date` : le jour (ou le plus probable) ; `ask` : la question à poser quand ce n'est pas
 * sûr (« nuit » : cette nuit ou celle d'avant ; « seance » : faite quel jour ; « jour »). `moment` : « hier soir ».
 * @typedef {{ text: string, date: string, sure: boolean, ask?: 'nuit'|'seance'|'jour', options: string[], moment?: Moment, moments?: (Moment|null)[], out?: 'vieux'|'futur' }} DayPart
 */
/** @typedef {{ a: number, b: number, days: string[], sure: boolean, ask?: 'nuit'|'seance'|'jour', options?: string[], moment?: Moment, now?: boolean, ref?: boolean, vague?: boolean, future?: boolean, hier?: boolean }} Mention */

const WD = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];
const WDS = WD.join("|");
const MONTHS = ["janvier", "fevrier", "mars", "avril", "mai", "juin", "juillet", "aout", "septembre", "octobre", "novembre", "decembre"];
const MOM = "(?: (?:(?:au|en|dans la|dans l'|l')? ?)(soiree|soir|matinee|matin|midi|apres[- ]midi|aprem|nuit))?";
/** @type {Record<string, number>} */
const NUM = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10 };
/** Petits mots : un morceau qui n'a que ça (et un jour) ne dit rien d'autre que le jour (« c'était hier »). */
const SMALL = new Set("et puis ensuite alors donc mais euh heu sinon aussi bon voila tout ca cela etait etais c fait faite faits faites je j l ai la le les du coup en a au ete date oui ben bah plutot seulement que n ne m d de on finalement oublie avais avait noter dire mettre".split(" "));

/** Texte sans accents ni majuscules, et la position de chaque lettre dans l'original. @param {string} t */
function foldMap(t) {
  let n = "";
  /** @type {number[]} */
  const map = [];
  for (let i = 0; i < t.length; i++) {
    const f = t[i].normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/œ/g, "oe").replace(/[’‘`´]/g, "'").replace(/[\u00a0\u202f\t]/g, " ");
    for (const ch of f) { n += ch; map.push(i); }
  }
  map.push(t.length);
  return { n, map };
}

/** @param {string|undefined} w @returns {Moment|undefined} */
const momentOf = w => (!w ? undefined : /^soir|^nuit/.test(w) ? "soir" : /^mat/.test(w) ? "matin" : w === "midi" ? "midi" : "gouter");
/** Le moment d'un repas de plus dans la même journée, redit tel que l'analyse le lit. @type {Record<Moment, string>} */
const SAID_MOMENT = { matin: "Ce matin", midi: "Ce midi", gouter: "Au goûter", soir: "Ce soir" };
/** Le dernier de ce jour de semaine avant aujourd'hui (jamais aujourd'hui). @param {string} today @param {number} wd 1..7 */
const lastWeekday = (today, wd) => addDays(today, -(((weekday(today) - wd + 7) % 7) || 7));

/** Ce qui précède un jour et l'empêche d'en être un : « depuis lundi », « mieux qu'hier », « avant jeudi », « les restes d'hier ». */
const NOT_A_DAY = /(?:^|[^a-z])(?:restes?(?: (?:de |du |des |d')[a-z' ]{1,30})? ?(?:de |d')|(?:on|nous) (?:est|etait|sommes|etions)|depuis|jusqu'a|jusqu'au|jusqu'|comme|avant|apres|des|a partir de|a partir d'|par rapport a|pour|sauf|d'ici|(?:mieux|pire|plus|moins|pareil|autant|meme|difference|differente?)(?: [a-z]+){0,3} (?:que|qu'))\s*(?:le |la |ce |celle d'|celle de |celui d'|celui de )?$/;
/** « que je devais faire hier », « prévue lundi », « ratée mercredi » : le jour où elle était prévue, pas celui où elle a été faite. */
const PLANNED = /(?:^|[^a-z])(?:(?:devais|devait|aurais du|voulais|pensais)(?: la| l')? ?faire|prevue?s?|programmee?s?|ratee?s?|loupee?s?|manquee?s?|sautee?s?)\s*(?:pour )?(?:le )?$/;
/** « séance de lundi », « nuit d'hier », « repas d'hier soir ». */
const OF_THING = /(?:^|[^a-z])(seance|entrainement|training|nuit|sommeil|repas|diner|dejeuner|petit[- ]dej[a-z]*|gouter|pesee|poids|mensuration|(?:tour de )?(?:taille|hanche|poitrine|cuisse|bras)|forme)s? (?:d'|de |du |de la )$/;

/**
 * Les jours nommés dans le texte, dans l'ordre. @param {string} n @param {{ today: string, from: string, hour: number }} o @param {[number, number][]} skip
 * @returns {Mention[]}
 */
function mentionsOf(n, o, skip) {
  /** @type {Mention[]} */
  const out = [];
  const { today, hour } = o;
  const taken = (/** @type {number} */ a, /** @type {number} */ b) => out.some(m => a < m.b && b > m.a) || skip.some(([x, y]) => a < y && b > x);
  /** @param {RegExp} re @param {(m: RegExpMatchArray) => Omit<Mention, "a"|"b">|null} fn */
  const scan = (re, fn) => {
    for (const m of n.matchAll(re)) {
      const a = /** @type {number} */ (m.index), b = a + m[0].length;
      if (taken(a, b)) continue;
      const before = n.slice(Math.max(0, a - 40), a);
      if (NOT_A_DAY.test(before)) { skip.push([a, b]); continue; }
      const x = fn(m);
      if (!x) continue;
      if (!x.now && !x.future && x.days.length && PLANNED.test(before)) { out.push({ ...x, a, b, sure: false, ask: "seance", options: [x.days[0], today], ref: true }); continue; }
      const of = x.now ? null : before.match(OF_THING);
      if (of) {
        // « pesée d'hier », « repas de lundi » : c'est le jour ; « nuit de lundi », « séance de lundi » : à demander.
        const lead = before.length - (/** @type {number} */ (of.index) + of[0].length - (of[0].match(/(?:d'|de |du |de la )$/) || [""])[0].length);
        const day = x.days[0];
        if (/^(?:nuit|sommeil)/.test(of[1])) out.push({ ...x, a: a - lead, b, sure: false, ask: "nuit", options: x.hier ? [today, day] : [day, addDays(day, 1)], days: [x.hier ? today : day] });
        else if (/^(?:seance|entrainement|training)/.test(of[1])) out.push({ ...x, a: a - lead, b, sure: false, ask: "seance", options: [day, today], ref: true });
        else out.push({ ...x, a: a - lead, b });
        continue;
      }
      out.push({ ...x, a, b });
    }
  };
  // « La nuit de lundi à mardi » : le réveil de mardi.
  scan(new RegExp(`\\b(?:la )?nuit (?:de |du )(${WDS}) (?:a|au) (${WDS})\\b`, "g"), m => {
    const wd = WD.indexOf(m[2]) + 1;
    return { days: [wd === weekday(today) ? today : lastWeekday(today, wd)], sure: true };
  });
  scan(new RegExp(`\\b(?:apres[- ]demain|demain|(?:${WDS}|semaine|mois) prochaine?|dans (?:\\d+|un|une|deux|trois) (?:jours?|semaines?))\\b`, "g"), () => ({ days: [], sure: true, future: true }));
  scan(new RegExp(`\\bavant[- ]hier${MOM}\\b`, "g"), m => ({ days: [addDays(today, -2)], sure: hour >= 4, ...(hour < 4 ? { ask: /** @type {const} */ ("jour"), options: [addDays(today, -1), addDays(today, -2)] } : {}), ...mom(m[1]) }));
  scan(new RegExp(`\\bhier${MOM}\\b`, "g"), m => (hour < 4
    // Entre minuit et 4 h, la journée de l'app n'est pas finie : « hier » peut être elle.
    ? { days: [today], sure: false, ask: "jour", options: [today, addDays(today, -1)], ...mom(m[1]) }
    : { days: [addDays(today, -1)], sure: true, hier: true, ...mom(m[1]) }));
  scan(/\b(?:il )?y a (\d{1,2}|une?|deux|trois|quatre|cinq|six|sept|huit|neuf|dix) (jours?|semaines?)\b/g, m => {
    const k = (NUM[m[1]] || Number(m[1])) * (m[2].startsWith("s") ? 7 : 1);
    return k > 0 && k < 400 ? { days: [addDays(today, -k)], sure: true } : null;
  });
  scan(new RegExp(`\\b(?:ce |le )?(${WDS})(?: (dernier|passe))?(?: (?:le )?(\\d{1,2}|1er)(?! ?(?:kg|kilos?|km|min|reps?|series?|fois|x|h\\b|heures?|:|,\\d|\\.\\d))(?: (${MONTHS.join("|")})(?: 20\\d\\d)?)?)?${MOM}\\b`, "g"), m => {
    const wd = WD.indexOf(m[1]) + 1;
    if (m[3]) { const d = dateOf(today, parseInt(m[3], 10), m[4]); if (d && weekday(d) === wd) return { days: [d], sure: true, ...mom(m[5]) }; }
    const last = lastWeekday(today, wd);
    // « Jeudi » dit un jeudi : aujourd'hui, ou il y a une semaine ?
    if (wd === weekday(today) && !m[2]) return { days: [today], sure: false, ask: "jour", options: [today, last], ...mom(m[5]) };
    return { days: [last], sure: true, ...mom(m[5]) };
  });
  // « Séance du 12/12 : squat… » se date comme « le 12/12 » ; « du 12 » tout seul, non.
  scan(new RegExp(`(?:\\ble|(?<=\\b(?:seance|entrainement|training|nuit|repas|pesee|journee|mensuration|mesure)s? )du) (\\d{1,2}|1er)(?: (${MONTHS.join("|")})(?: 20\\d\\d)?|\\/(\\d{1,2})(?:\\/(?:20)?\\d\\d)?)?(?! ?(?:kg|kilos?|km|min|reps?|series?|fois|x|h\\b|heures?|e\\b))\\b`, "g"), m => {
    const d = dateOf(today, parseInt(m[1], 10), m[2] || (m[3] ? MONTHS[Number(m[3]) - 1] : undefined));
    // « Le 10 » tout seul, trop loin pour être un jour à noter : un chiffre comme un autre.
    return d && (m[2] || m[3] || (d >= o.from && !/^du/.test(m[0]))) ? { days: [d], sure: true } : null;
  });
  scan(/\b(?:la semaine (?:derniere|passee)|cette semaine|(?:ce|le) week[- ]?end(?: dernier| passe)?|l'autre jour|ces derniers jours|ces jours[- ]ci|la veille|tous les jours|chaque jour|il y a quelques jours)\b/g, m => {
    const wd = weekday(today), sun = wd >= 6 && /^ce/.test(m[0]) ? addDays(today, 7 - wd) : lastWeekday(today, 7);
    const options = /week/.test(m[0]) ? [addDays(sun, -1), sun].filter(k => k <= today) : /veille/.test(m[0]) ? [addDays(today, -1), addDays(today, -2)] : [];
    return { days: [options[0] || addDays(today, -1)], sure: false, ask: "jour", options, vague: true };
  });
  scan(/\b(?:aujourd ?'? ?hui|ce matin|ce midi|cet(?:te)? apres[- ]midi|cet aprem|ce soir|cette nuit|la nuit derniere|tout a l'heure|a l'instant)\b/g, () => ({ days: [today], sure: true, now: true }));
  out.sort((x, y) => x.a - y.a);
  return out;
}
/** @param {string|undefined} w */
const mom = w => { const m = momentOf(w); return m ? { moment: m } : {}; };
/** « le 21 », « le 21 décembre » : le dernier passé (ou aujourd'hui). @param {string} today @param {number} d @param {string|undefined} month @returns {string|null} */
function dateOf(today, d, month) {
  if (!(d >= 1 && d <= 31)) return null;
  let [y, m] = today.split("-").map(Number);
  if (month) { m = MONTHS.indexOf(month) + 1; }
  const p = (/** @type {number} */ k) => String(k).padStart(2, "0");
  for (let i = 0; i < 14; i++) {
    const k = `${y}-${p(m)}-${p(d)}`;
    if (k <= today && addDays(k, 0) === k) return k;
    if (month) y -= 1; else { m -= 1; if (m < 1) { m = 12; y -= 1; } }
  }
  return null;
}

/** De quoi parle un morceau (pour savoir si un jour dit plus tôt vaut encore pour lui). @param {string} n @returns {'poids'|'serie'|'forme'|'seance'|'repas'|'autre'} */
function kindOf(n) {
  if (/\b(?:pesee|pese|pesais|balance|poids(?! du corps)|mensurations?|tours? (?:de |d'|des )[a-z]{3,})\b/.test(n)) return "poids";
  if (/\d ?(?:x|×|\*) ?\d/.test(n) || (/\d|\b(?:un|une|deux|trois|quatre|cinq|six|sept|huit|dix|douze|quinze|vingt|trente)\b/.test(n) && /\b(?:series?|reps?|repetitions?|fois|km|kilometres?|metres?|rpe|rir)\b/.test(n))) return "serie";
  if (/\b(?:dormi|sommeil|nuit|insomnies?|fatiguee?s?|creve[a-z]*|epuise[a-z]*|naze|energie|en (?:pleine )?forme|la (?:forme|peche|patate)|mal (?:au|aux|a la|a l'|dans)|douleurs?|gene|courbatures?)\b/.test(n)) return "forme";
  if (/\b(?:seances?|entrainements?|training|muscu|salle|sport|footing|course|couru|velo|natation|nage|marche|yoga)\b/.test(n)) return "seance";
  if (/\b(?:mange|repas|petit[- ]dej[a-z]*|dejeuner|dejeune|diner|dine|gouter|brunch|collation)\b/.test(n) || sameMealAs(n) || mealCheck(n).status === "ok") return "repas";
  return "autre";
}
/** « Hier rien », « repos », « bonjour » : rien à analyser. */
const EMPTY_SAID = /^\W*(?:(?:et|mais|donc|alors|puis)\s+)*(?:rien(?: du tout| de special| a noter)?|repos|(?:jour|journee) (?:de )?(?:repos|off)|off|bonjour|bonsoir|salut|coucou|hello|merci)\W*$/;
const SLEEP_SAID = /\b(?:dormi|sommeil|nuit|insomnies?)\b/;

/**
 * Coupe un texte dicté par jour. Un seul jour, aujourd'hui, sans doute : `plain` (le texte reste tel quel).
 * @param {string} text @param {{ today: string, from: string, hour?: number, coachName?: string }} o  `from` : premier jour
 *   qu'on peut encore noter ; `hour` : heure locale (« hier », entre minuit et 4 h)
 * @returns {{ plain: boolean, parts: DayPart[] }}
 */
export function splitDays(text, o) {
  const src = apostrophes(String(text || ""));
  const { today, from } = o, hour = typeof o.hour === "number" ? o.hour : 12;
  const { n, map } = foldMap(src);
  // Ce qui est dit au coach garde ses mots (« dis à mon coach que je serai absente lundi »).
  /** @type {[number, number][]} */
  const skip = [];
  const coach = foldMap(o.coachName || "").n.replace(/[^a-z' -]/g, "").trim();
  for (const m of n.matchAll(new RegExp(`\\b(?:dis|dites|previens|signale|explique|rappelle|demande|message|note|mot)(?: lui)? (?:a|au|pour)(?: mon| ma| le| la)? (?:coache?|entraineu[a-z]*${coach ? `|${coach}` : ""})\\b[^.;!?\\n]*`, "g"))) skip.push([/** @type {number} */ (m.index), /** @type {number} */ (m.index) + m[0].length]);
  const mine = skip.length;
  for (const c of comingIn(n)) skip.push([c.start, c.end]);
  let found = mentionsOf(n, { today, from, hour }, skip);
  const told = skip.slice(0, mine);

  /* ---------- Morceaux ---------- */
  /** @type {{ a: number, b: number, sent: number, m: Mention|null, pos: ''|'lead'|'trail'|'mid'|'bare', kind: string, told: boolean }[]} */
  const chunks = [];
  let sent = 0, start = 0;
  const words = (/** @type {number} */ a, /** @type {number} */ b) => (n.slice(a, b).match(/[a-z0-9]+/g) || []);
  const quiet = (/** @type {number} */ a, /** @type {number} */ b) => words(a, b).every(w => SMALL.has(w));
  /** @param {number} a @param {number} b */
  const push = (a, b) => {
    const ms = found.filter(m => m.a >= a && m.b <= b);
    if (!ms.length && quiet(a, b)) return; // rien, ou seulement une liaison (« et puis »)
    const real = ms.some(m => !m.ref) ? ms.filter(m => !m.ref) : ms;
    // Plusieurs jours dans un morceau sans ponctuation : on coupe à chaque nouveau jour.
    const cuts = real.length > 1 ? real.slice(1).filter((m, i) => !quiet(real[i].b, m.a)).map(m => m.a) : [];
    let x = a;
    for (const c of [...cuts, b]) {
      const m = real.filter(q => q.a >= x && q.b <= c), one = m[m.length - 1] || null;
      const list = m.length > 1 ? { .../** @type {Mention} */ (one), days: [...new Set(m.flatMap(q => q.days))], a: m[0].a } : one;
      const lead = !!list && quiet(x, list.a), trail = !!list && quiet(/** @type {Mention} */ (one).b, c);
      let bare = "";
      for (let i = x; i < c; i++) bare += real.some(q => i >= q.a && i < q.b) ? " " : n[i];
      chunks.push({ a: x, b: c, sent, m: list, pos: !list ? "" : lead && trail ? "bare" : lead ? "lead" : trail ? "trail" : "mid", kind: EMPTY_SAID.test(bare) ? "vide" : kindOf(bare), told: told.some(([p, q]) => x < q && c > p) });
      x = c;
    }
  };
  // Un renvoi (« la séance de lundi ») ne compte pas quand la phrase dit aussi le vrai jour.
  const sentenceAt = (/** @type {number} */ i) => (n.slice(0, i).match(/[;!?\n]|\.(?!\d)/g) || []).length;
  found = found.filter(m => !m.ref || !found.some(q => q !== m && !q.ref && sentenceAt(q.a) === sentenceAt(m.a)));
  for (const s of n.matchAll(/[;!?\n]+|\.(?!\d)|,(?!\d)|(?<!\d),|\s(?=(?:et|puis|ensuite|mais|sinon|apres quoi)\s)/g)) {
    const a = /** @type {number} */ (s.index), b = a + s[0].length;
    if (told.some(([x, y]) => a > x && a < y) || found.some(m => a >= m.a && b <= m.b)) continue;
    push(start, a);
    if (/[;!?\n.]/.test(s[0])) sent++;
    start = b;
  }
  push(start, n.length);

  /* ---------- Le jour de chaque morceau ---------- */
  /** @typedef {{ days: string[], sure: boolean, ask?: 'nuit'|'seance'|'jour', options?: string[], moment?: Moment, out?: 'vieux'|'futur' }} When */
  /** @type {(When|null)[]} */
  const when = chunks.map(() => null);
  /** @param {Mention} m @returns {When} */
  const of = m => (m.future ? { days: [today], sure: true, out: "futur" } : { days: m.days, sure: m.sure, ...(m.ask ? { ask: m.ask } : {}), ...(m.options ? { options: m.options } : {}), ...(m.moment ? { moment: m.moment } : {}) });
  /** Jour dit plus tôt, encore valable (`bare` : dit tout seul, juste avant ce rang-là). @type {{ w: When, sent: number, lead: boolean, session: boolean, now: boolean, bare?: number }|null} */
  let carry = null;
  /** « Ma séance, je l'ai faite hier » : ce que dit le morceau du jour, à garder avec celui d'avant. @type {Map<number, number>} */
  const tails = new Map();
  /** @type {string[]} */
  let listed = [];
  const gone = new Set();
  chunks.forEach((c, i) => {
    if (c.told) { when[i] = { days: [today], sure: true }; return; }
    const m = c.m;
    if (m) {
      const w = of(m);
      const nextLead = chunks[i + 1] && chunks[i + 1].sent === c.sent && chunks[i + 1].m && (chunks[i + 1].pos === "lead" || chunks[i + 1].pos === "bare");
      const open = (/** @type {boolean} */ same) => chunks.map((_, j) => j).filter(j => j < i && !when[j] && !gone.has(j) && (!same || chunks[j].sent === c.sent) && (j > lastDated()));
      if (c.pos === "bare") {
        gone.add(i);
        const before = open(false).filter(j => chunks[j].sent === c.sent || i === 0 || chunks[i - 1].sent !== c.sent);
        if (nextLead) { listed.push(...w.days); return; } // « lundi et mercredi, séance faite »
        const after = chunks[i + 1] && chunks[i + 1].sent === c.sent && !chunks[i + 1].m;
        const all = listed.length ? { ...w, days: [...new Set([...listed, ...w.days])] } : w;
        listed = [];
        if (before.length && !(after && before.every(j => chunks[j].sent !== c.sent))) {
          for (const j of before) when[j] = { ...all, ...(all.moment ? { moment: undefined } : {}) };
          const j = before[before.length - 1];
          if (j === i - 1 && chunks[j].kind === "seance" && /\b(?:faite?s?|finie?|terminee?)\b/.test(n.slice(c.a, c.b))) tails.set(j, i);
          carry = { w: all, sent: c.sent, lead: false, session: before.some(j => /serie|seance/.test(chunks[j].kind)), now: !!m.now };
        } else carry = { w: all, sent: c.sent, lead: true, session: false, now: !!m.now, bare: i };
        return;
      }
      const all = listed.length ? { ...w, days: [...new Set([...listed, ...w.days])] } : { ...w };
      listed = [];
      // Dit après coup dans la même phrase (« squat 3 × 8, développé couché hier ») : ce qui précède est sans doute du même jour.
      if (c.pos !== "lead" && !m.now && !all.out && all.sure) for (const j of open(true)) if (/serie|seance|repas/.test(chunks[j].kind)) when[j] = { days: all.days, sure: false, ask: "jour", options: [all.days[0], today] };
      // « Mal dormi hier » : cette nuit, ou celle d'avant ?
      if (m.hier && SLEEP_SAID.test(n.slice(c.a, c.b)) && !all.out) Object.assign(all, { days: [today], sure: false, ask: "nuit", options: [today, addDays(today, -1)] });
      when[i] = all;
      carry = { w: { ...all, ...(m.hier && all.ask === "nuit" ? { days: [addDays(today, -1)], sure: true, ask: undefined, options: undefined } : {}) }, sent: c.sent, lead: c.pos === "lead", session: /serie|seance/.test(c.kind), now: !!m.now };
      return;
    }
    if (!carry) return;
    const w = { ...carry.w, moment: undefined };
    if (carry.now || w.out) { when[i] = w; return; }
    const doubt = (/** @type {string[]} */ options) => ({ days: [options[0]], sure: false, ask: /** @type {const} */ ("jour"), options });
    const d = w.days[0];
    if (c.kind === "autre") { when[i] = when[i - 1] && !gone.has(i - 1) ? { .../** @type {When} */ (when[i - 1]), moment: undefined } : w; return; }
    const same = carry.sent === c.sent;
    if (c.kind === "forme" || c.kind === "poids") {
      const night = SLEEP_SAID.test(n.slice(c.a, c.b));
      // « Hier, 64,2 sur la balance » : le jour est dit juste avant. Une nuit, elle, reste à demander.
      if (same && carry.bare === i - 1 && !night) when[i] = w;
      else when[i] = night && d === addDays(today, -1) ? { days: [today], sure: false, ask: "nuit", options: [today, d] } : doubt([today, d]);
      return;
    }
    const ok = c.kind === "repas" ? same && carry.lead : carry.lead || carry.session;
    when[i] = ok ? w : doubt([d, today]);
    if (ok && /serie|seance/.test(c.kind)) carry.session = true;
  });
  /** Dernier morceau qui a son jour, avant celui en cours. */
  function lastDated() { for (let j = when.length - 1; j >= 0; j--) if (when[j] && chunks[j] && !chunks[j].told) return j; return -1; }

  // La nuit et la pesée hésitent entre les mêmes jours : une seule question.
  when.forEach((w, i) => {
    if (w && w.ask === "nuit" && !chunks[i].m && when.some(x => x && x.ask === "jour" && String(x.options) === String(w.options))) when[i] = { ...w, ask: "jour" };
  });

  /* ---------- Assemblage ---------- */
  /** @type {Map<string, DayPart & { last: number }>} */
  const parts = new Map();
  /** Les mots d'un morceau, sans son jour. @param {{ a: number, b: number, told: boolean, kind?: string }} c */
  const saidOf = c => {
    let said = "";
    for (let k = c.a; k < c.b; k++) {
      const m = found.find(q => k >= q.a && k < q.b);
      // « Ce midi une quiche, ce soir une soupe » : chaque repas d'aujourd'hui garde son moment.
      if (!m || c.told || m.future || (m.now && c.kind === "repas")) said += k === 0 || map[k] !== map[k - 1] ? src[map[k]] : "";
      else if (k === m.a) said += " ";
    }
    return said.replace(/\s+/g, " ");
  };
  chunks.forEach((c, i) => {
    if (gone.has(i) || (!c.told && c.kind === "vide")) return;
    const w = when[i] || { days: [today], sure: true }, tail = tails.get(i);
    const said = saidOf(c) + (tail === undefined ? "" : `${src.slice(map[c.b], map[chunks[tail].a])}${saidOf(chunks[tail])}`).trimEnd();
    const own = said.replace(/^(?:[\s,.;:]+|(?:et|puis|ensuite|mais|sinon|alors|donc)\s+)+/i, "").trim();
    if (!own) return;
    // « Hier soir pizza » : un repas, même sans verbe (l'analyse locale en attend un).
    const eat = w.moment && c.kind === "repas" && !/\b(?:mang|repas|d[iî]n|d[eé]j|go[uû]t)/i.test(own) ? "mangé " : "";
    // « Hier midi riz poulet, hier soir pizza » : deux repas ; le deuxième garde son moment, sinon il se perd dans le premier.
    const again = (/** @type {DayPart} */ q) => (w.moment && c.kind === "repas" && q.moments && q.moments[q.moments.length - 1] !== w.moment ? `. ${SAID_MOMENT[w.moment]} ` : "");
    for (const day of w.days) {
      const old = day < from;
      const opts = [...new Set((w.options || []).filter(k => k >= from && k <= today))];
      // Un seul jour possible (« jeudi » un jeudi, l'élève étant là depuis lundi) : rien à demander.
      const sure = w.sure || old || (w.ask === "jour" && opts.length === 1 && opts[0] === day);
      const options = sure ? [] : opts;
      const key = `${day}|${sure ? "" : options.join(",") + (w.ask || "")}|${w.out || (old ? "vieux" : "")}`;
      let p = parts.get(key);
      if (!p) { p = { text: "", date: day, sure, ...(sure ? {} : { ask: w.ask || "jour" }), options, ...(w.out || old ? { out: w.out || "vieux" } : {}), last: -2 }; parts.set(key, p); }
      // Morceaux qui se suivent : la ponctuation et les liaisons de l'élève restent (« pizza et salade », « 6,5 »).
      const more = again(p);
      p.text = !p.text ? eat + own : more ? `${p.text.replace(/[\s,;:.]+$/, "")}${more}${eat}${own}` : p.last === i - 1 ? `${p.text}${src.slice(map[chunks[i - 1].b], map[c.a])}${said}`.replace(/\s+/g, " ").trim() : `${p.text.replace(/[\s,;:]+$/, "")}${/[.!?]$/.test(p.text) ? "" : "."} ${eat}${own}`;
      p.last = i;
      // Le moment de chaque repas, dans l'ordre (null : pas dit) ; `moment` : celui du premier.
      if (c.kind === "repas" && (!p.moments || more)) { if (!p.moments && w.moment) p.moment = w.moment; p.moments = [...(p.moments || []), w.moment || null]; }
    }
  });
  const list = [...parts.values()].map(({ last, ...p }) => p);
  // « Hier, repos », « samedi rien » : rien à noter, mais ce n'est pas d'aujourd'hui qu'on parle (la séance du jour ne bouge pas).
  const past = list.length ? [] : found.filter(m => !m.ref), off = [...new Set(past.flatMap(m => m.days))], day0 = off[off.length - 1];
  if (past.length && past.every(m => !m.now && !m.future) && off.length && off.every(d => d < today && d >= from)) {
    const own = chunks.filter((c, i) => c.kind === "vide" && !gone.has(i)).map(c => saidOf(c).replace(/^[\s,.;:]+|[\s,;:]+$/g, "")).filter(Boolean).join(", ");
    if (own) return { plain: false, parts: [{ text: own, date: day0, sure: true, options: [] }] };
  }
  const plain = list.length === 0 || (list.length === 1 && list[0].date === today && list[0].sure && !list[0].out);
  // « Hier rien. Aujourd'hui squat… » : ce qui est dit d'un autre jour n'est pas donné à lire comme d'aujourd'hui.
  const other = plain && list.length === 1 && found.some(m => !m.now && !m.ref);
  return { plain, parts: plain ? [{ text: other ? list[0].text : src, date: today, sure: true, options: [] }] : list };
}

/* ================= Ce qui a été compris, jour par jour ================= */

/** Le jour d'une ligne de l'aperçu. `sure: false` : à demander avant de noter. @typedef {{ date: string, sure: boolean, ask?: 'nuit'|'seance'|'jour', options: string[] }} ActionDay */
/** @typedef {import("../../lib/types.js").Action & { day?: ActionDay, moment?: Moment }} DatedAction */

/**
 * Les lignes comprises d'un morceau, avec leur jour. `moment` : « hier soir » vaut pour le premier repas du morceau ; dits
 * chacun à leur moment (`moments` : « hier midi…, hier soir… »), autant de repas que de moments : chacun garde le sien.
 * Une douleur garde les mots de l'élève de ce jour-là, pas ceux d'un autre morceau. `again` : la place des repas à retrouver (« comme
 * samedi ») parmi eux ; ils ont le leur (`momentAt`).
 * @param {import("../../lib/types.js").Action[]} actions @param {DayPart} part @param {number[]} [again] @returns {DatedAction[]}
 */
export function withDay(actions, part, again = []) {
  const each = part.moments && part.moments.length === actions.filter(a => a.type === "repas").length + again.length ? part.moments.filter((_, i) => !again.includes(i)) : [];
  let moment = part.moment;
  const day = dayOfPart(part);
  return actions.map(a => {
    /** @type {any} */
    const x = { ...a, day };
    if (x.type === "repas" && (each.length || again.length)) {
      const m = each.shift();
      if (m) x.moment = m;
      // « Ce soir » n'a servi qu'à l'analyse : ce repas est d'hier, et son moment se lit à côté.
      if (m && typeof x.label === "string") x.label = cap(x.label.replace(/^(?:ce matin|ce midi|au go[uû]ter|ce soir)\s+(?:(?:(?:j['’]ai|on a|ai)\s+)?mang[ée]\s+)?/i, "")) || x.label;
    }
    else if (x.type === "repas" && moment) { x.moment = moment; moment = undefined; }
    if (x.type === "forme" && x.pain && !x.pain.note) { const said = painNote(part.text, x.pain.zone); if (said) x.pain = { ...x.pain, note: said }; }
    return x;
  });
}
/** @param {DayPart} p @returns {ActionDay} */
const dayOfPart = p => ({ date: p.date, sure: p.sure, ...(p.ask ? { ask: p.ask } : {}), options: p.options });

/** Le contexte d'une ligne, au jour où elle sera notée : « hier 65 kg » se compare à la pesée d'avant-hier, pas à celle
 * d'hier qu'elle corrige (dictation-doubt.js). @template {{ date: string }} C @param {{ day?: ActionDay }} a @param {C} ctx @returns {C} */
export const ctxOn = (a, ctx) => (a && a.day ? { ...ctx, date: a.day.date } : ctx);

/** Les lignes, avec leur jour là où l'application le lit (`date`, dictation-apply.js). @param {DatedAction[]} actions @returns {any[]} */
export const dated = actions => actions.map(a => (a.day ? { ...a, date: a.day.date } : a));

/**
 * Les morceaux lus un par un (IA ou téléphone), en une seule lecture. `plain` : un seul, d'aujourd'hui : la lecture telle
 * quelle, comme avant. @template {{ actions: any[], rejected: any[], reply: string, ai: boolean, note?: string }} A
 * @param {string} text @param {any} ctx @param {DayPart[]} parts @param {A[]} reads @param {boolean} plain
 * @returns {A & { text: string, ctx: any, parts?: DayPart[] }}
 */
export function joinReads(text, ctx, parts, reads, plain) {
  if (plain) return { ...reads[0], text, ctx };
  const ai = reads.some(r => r.ai), first = reads.find(r => r.ai) || reads[0], note = reads.map(r => r.note).find(Boolean);
  const again = reads.map(r => r.rejected.filter(x => x.hint && x.hint.kind === "comme"));
  /** Le moment d'un repas à retrouver : le sien, parmi ceux du morceau. @param {any} x @param {number} i */
  const momentAt = (x, i) => { const p = parts[i], k = again[i].indexOf(x); return k < 0 ? null : (p.moments && p.moments.length > 1 && p.moments[x.hint.nth || 0]) || p.moment || null; };
  return { ...first, text, ctx, ai, reply: "", ...(note ? { note } : {}), parts, actions: parts.flatMap((p, i) => (p.out ? [] : withDay(reads[i].actions, p, again[i].map(x => x.hint.nth || 0)))),
    rejected: reads.flatMap((r, i) => r.rejected.map(x => { const m = momentAt(x, i); return x.hint || lacksCount(x) ? { ...x, day: dayOfPart(parts[i]), ...(m ? { moment: m } : {}) } : x; })) };
}

/**
 * Douleurs dites sans note de 1 à 10, avec le jour du morceau où elles ont été dites (EQ-11, VE-12).
 * @param {{ text: string, ctx: { zones?: string[], date?: string }, parts?: DayPart[], actions: DatedAction[] }} res
 * @returns {{ zone: string, said: string, day?: ActionDay }[]}
 */
export function ratesOf(res) {
  const zones = /** @type {string[]} */ (res.ctx.zones);
  if (!res.parts) return painsLeft(painsToRate(res.text, zones), res.actions);
  return res.parts.filter(p => !p.out).flatMap(p => painsLeft(painsToRate(p.text, zones), res.actions.filter(a => !a.day || a.day.date === p.date)).map(x => ({ ...x, day: dayOfPart(p) })));
}

/**
 * Les lignes regroupées par jour : celles dont le jour est à demander d'abord, puis du plus ancien à aujourd'hui.
 * @param {DatedAction[]} actions @param {string} today
 * @returns {{ key: string, day: ActionDay, ids: number[] }[]}
 */
export function dayGroups(actions, today) {
  /** @type {Map<string, { key: string, day: ActionDay, ids: number[] }>} */
  const out = new Map();
  actions.forEach((a, i) => {
    const day = a.day || { date: today, sure: true, options: [] };
    const key = day.sure ? day.date : `?${day.ask || ""}${day.options.join(",")}${day.date}`;
    const g = out.get(key);
    if (g) g.ids.push(i); else out.set(key, { key, day, ids: [i] });
  });
  return [...out.values()].sort((x, y) => Number(x.day.sure) - Number(y.day.sure) || (x.day.date < y.day.date ? -1 : x.day.date > y.day.date ? 1 : 0));
}
