// @ts-check
/**
 * Bilan de forme → mode de la séance du jour. Règles lisibles, raison toujours donnée. Dans l'ordre (VE-05 : la douleur
 * passe avant le sommeil et l'énergie, elle n'est jamais oubliée en route) :
 * - malade (ou fièvre) → repos ; douleur forte → repos ;
 * - nuit difficile ET peu d'énergie, lendemain d'un jour malade, gros mal de tête → séance légère (marche, mobilité), sans
 *   rien qui sollicite une zone douloureuse ;
 * - douleur au seuil du coach ou au-dessus sur une zone sollicitée, ou douleur forte d'un jour d'avant sans nouvelles
 *   (VE-01) → séance prudente (une série de moins, plus de marge, exercices de la zone remplacés) ;
 * - sinon → séance normale. Une douleur sous le seuil n'interdit que la hausse de charge sur la zone.
 * Plusieurs douleurs le même jour (VE-04) : la plus forte décide, toutes les zones sont ménagées. Au seuil ou au-dessus,
 * jamais « la séance normale quand même » (`firm`). Ce que l'élève note de son cycle s'ajoute après, dans session.js (`easeFor`), jamais
 * par-dessus ces règles-ci ; le calendrier seul ne change rien.
 */
import { isHeadZone, zoneLabel } from "../domain/zones.js";
import { getExercise, onKnees } from "../domain/exercises.js";
import { cap, joinFr } from "../lib/format.js";
import { normRules, isNum, dn, kn, dayWord } from "./util.js";

/** @typedef {import("../lib/types.js").Readiness} Readiness */
/** @typedef {import("../lib/types.js").CoachRules} CoachRules */
/** @typedef {'normale'|'prudente'|'legere'|'repos'} Mode */
/** `seuil` : celui qui valait quand elle a été notée, si le coach l'a changé depuis (`limitOf`). @typedef {{ zone:string, score:number, note?:string, seuil?:number }} Pain */
/** Douleur forte d'un jour d'avant (`date`), sans nouvelles aujourd'hui ; `exam` : des nouvelles, mais pas encore examinée (exam.js). @typedef {Pain & { date:string, exam?:boolean }} Asked */
/**
 * pain : la plus forte douleur du jour ; firm : jamais « la séance normale quand même » ; byPain : le mode vient d'une
 * douleur (texte refait pour une séance courte, `prudentText`).
 * @typedef {{ mode:Mode, why:string, pain?:Pain|null, painActive?:boolean, severe?:boolean, firm?:boolean, byPain?:boolean }} ModeResult
 */

/** Formes grammaticales des zones : [à la zone, la zone, de la zone]. */
const FORMS = {
  nuque: ["à la nuque", "la nuque", "de la nuque"],
  epaule: ["à l'épaule", "l'épaule", "de l'épaule"],
  coude: ["au coude", "le coude", "du coude"],
  poignet: ["au poignet", "le poignet", "du poignet"],
  bras: ["au bras", "le bras", "du bras"],
  main: ["à la main", "la main", "de la main"],
  haut_dos: ["au haut du dos", "le haut du dos", "du haut du dos"],
  bas_dos: ["au bas du dos", "le bas du dos", "du bas du dos"],
  abdos: ["aux abdos", "les abdos", "des abdos"],
  hanche: ["à la hanche", "la hanche", "de la hanche"],
  ischios: ["à l'arrière de la cuisse", "l'arrière de la cuisse", "de l'arrière de la cuisse"],
  genou: ["au genou", "le genou", "du genou"],
  mollet: ["au mollet", "le mollet", "du mollet"],
  cheville: ["à la cheville", "la cheville", "de la cheville"],
  pied: ["au pied", "le pied", "du pied"],
  tete: ["à la tête", "la tête", "de la tête"],
  machoire: ["à la mâchoire", "la mâchoire", "de la mâchoire"],
};
/** @param {string} zone @returns {string[]} */
function forms(zone) {
  const f = /** @type {Record<string, string[]>} */ (FORMS)[zone];
  if (f) return f;
  const l = zoneLabel(zone).toLowerCase();
  return [`à la zone « ${l} »`, `la zone « ${l} »`, `de la zone « ${l} »`];
}
/** « au genou », « à l'épaule ». @param {string} zone */
export const zoneAu = zone => forms(zone)[0];
/** « le genou », « l'épaule ». @param {string} zone */
export const zoneLe = zone => forms(zone)[1];
/** « du genou », « de l'épaule ». @param {string} zone */
export const zoneDu = zone => forms(zone)[2];
/** « ne le sollicite pas », « ne la… », « ne les… » : le pronom de la zone. @param {string} zone */
const zoneIt = zone => (zone === "abdos" ? "les" : ["genou", "coude", "poignet", "bras", "haut_dos", "bas_dos", "ischios", "mollet", "pied"].includes(zone) ? "le" : "la");
/** « au genou (7/10) et à l'épaule (3/10) ». @param {readonly {zone:string, score:number}[]} list */
export const painsAu = list => joinFr(list.map(p => `${zoneAu(p.zone)} (${p.score}/10)`));
/** « le genou ou l'épaule » : zones à épargner, dites avec « ou ». @param {readonly {zone:string}[]} list */
const zonesOu = list => joinFr([...new Set(list.map(p => zoneLe(p.zone)))]).replace(/ et (?=[^,]*$)/, " ou ");
/** « ton genou », « ta hanche », « tes abdos », « le bas de ton dos ». @param {string} zone */
export function zoneTon(zone) {
  if (zone === "haut_dos" || zone === "bas_dos") return `le ${zone === "bas_dos" ? "bas" : "haut"} de ton dos`;
  if (zone === "ischios") return "l'arrière de ta cuisse";
  return zoneLe(zone).replace(/^les /, "tes ").replace(/^le /, "ton ").replace(/^la /, "ta ").replace(/^l'/, "ton ");
}
/** « ton genou et ton épaule ». @param {readonly {zone:string}[]} list */
export const zonesTon = list => joinFr([...new Set(list.map(p => zoneTon(p.zone)))]);

/** Douleur qui arrête la séance du jour, quelle que soit la zone (signal d'arrêt, pas de remplacement d'exercice). */
export const SEVERE_PAIN = 8;

/** Texte normalisé (minuscules, sans accents, ponctuation → espace). @param {unknown} t */
const norm = t => String(t ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
/** Signes de blessure aiguë : craquement, gonflement, déformation, blocage, articulation sortie, tordue ou qui lâche ; fourmis, décharges. « À chaque foulée » n'en est pas un. */
const ACUTE = /\b(?:craqu\w*|crac|claqu\w*|gonfl\w*|enfl\w*|deboit\w*|luxa\w*|entors\w*|foulures?|foulee? (?:la|le|ma|mon|une?)|dechir\w*|deform\w*|hematome\w*|bloque\w*|coince\w*|fractur\w*|(?:est|etre|suis|os) cassee?(?! la (?:gueule|figure|binette))|tordue?s?|derob\w*|double de volume|(?:genou|cheville|hanche|jambe|epaule|il|elle|ca) (?:(?:me|m|a|s|est) )*lach\w*|est sortie?|(?:est|tout|toute|partie?) de travers|pli\w* en deux|fourmis|fourmillements?|engourdi\w*|decharges?(?: electriques?)?)\b/g;
/** La zone ne porte plus, ne bouge plus, ne sent plus rien ou n'a plus de force. */
const NO_USE = /\b(?:peux|pouvais|peut|pu|arrive|arrivais|arrivait) (?:plus|pas|presque plus|presque pas|meme plus|meme pas) (?:a )?(?:poser|appuyer|plier|tendre|bouger|marcher|lever|porter|tourner|serrer)\b|\bimpossible de (?:poser|appuyer|plier|tendre|bouger|marcher|lever|porter|tourner|serrer)\b|\b(?:porte|repond|bouge) plus\b(?! (?:lourd\w*|de|d|qu\w*|souvent|vite|loin|longtemps|facile\w*|haut)\b)|\bplus (?:du tout |aucune )?(?:de |d )?(?:force|sensations?|sensibilite)\b|(?<!\bpas )\b(?:perdu|perds|perte) (?:(?:de|la|toute|ma) )*(?:force|sensations?|sensibilite)\b|\bsen(?:s|t|tais) (?:(?:presque|meme|quasiment) )?plus (?:rien|mon|ma|mes|le|la|les|l)\b(?! (?:\w+ )?(?:douleurs?|genes?|mal)|(?: \w+){1,4} qu)/;
/** Insensible, paralysé : dès 3/10, sauf « pas insensible ». */
const NUMB = /\b(?:insensibles?|insensibilite|paralys\w*)\b/g;
/** Le signe est-il nié (« ça ne gonfle pas », « sans gonflement », « pas bloqué ») ? @param {string} t @param {number} i @param {number} end */
const denied = (t, i, end) => /(?:^| )(?:pas|sans|aucun|aucune|ni|ne|n|jamais|zero)(?: \w+)?$/.test(t.slice(Math.max(0, i - 24), i).trimEnd())
  || /^ (?:pas|plus|jamais)\b/.test(t.slice(end, end + 8));

/** `re` (global) dit au moins une fois sans être nié ? @param {string} t @param {RegExp} re */
const says = (t, re) => [...t.matchAll(re)].some(m => !denied(t, m.index || 0, (m.index || 0) + m[0].length));

/**
 * Douleur qui doit arrêter la séance du jour : 8/10 ou plus ; ou une zone qui ne porte plus, ne bouge plus, n'a plus de force ou
 * ne sent plus rien (dès 3/10) ; ou un craquement, un gonflement, un blocage, une déformation, des fourmis (dès 5/10). Une
 * négation (« ça ne gonfle pas ») ne compte pas.
 * @param {unknown} score @param {unknown} [note]
 */
export function isSeverePain(score, note) {
  if (!isNum(score) || score <= 0) return false;
  if (score >= SEVERE_PAIN) return true;
  const t = norm(note);
  if (!t) return false;
  return score >= 3 && (NO_USE.test(t) || says(t, NUMB) || (score >= 5 && says(t, ACUTE)));
}

/**
 * Ce qu'il faut faire après une douleur (textes fixes, prudents, jamais générés), selon l'endroit : une jambe ou un bras se
 * met au froid et au repos, pas une tête ni un dos (VE-14). `do` : la conduite en une phrase après une douleur forte ;
 * `steps` : les gestes, pour les écrans ; `watch` : ce qui doit alerter après une douleur moins forte, et quoi faire sinon ;
 * `told` : la même conduite, redite au coach (« L'app lui a dit : … »), `when` : « aujourd'hui », « le jour même ».
 * @typedef {{ do:string, steps:readonly string[], watch:string, told:(when:string) => string }} PainAdvice
 */
/** @param {string} lost « t'appuyer dessus », « t'en servir » @param {string} unable la même chose, dite au coach @returns {PainAdvice} */
const limb = (lost, unable) => ({
  do: `Mets la zone au repos, avec du froid. Si ça gonfle, si ça bloque, si ça a craqué ou si tu ne peux plus ${lost} : fais-toi examiner aujourd'hui.`,
  steps: Object.freeze([
    "Arrête l'effort et mets la zone au repos.",
    "Du froid (glace dans un linge), 15 à 20 minutes, et surélève la zone si tu peux.",
    `Ça gonfle, ça bloque, ça a craqué, ou tu ne peux plus ${lost} : fais-toi examiner aujourd'hui (médecin ou urgences).`,
    "Douleur insupportable ou membre déformé : appelle le 15.",
  ]),
  watch: `Arrête et fais-toi examiner si la douleur augmente, si ça gonfle, si ça bloque ou si tu ne peux plus ${lost}. Sinon : ménage la zone, et on refait le point demain.`,
  told: when => `repos, froid, et se faire examiner ${when} si ça gonfle, bloque, a craqué ou ${unable}`,
});
const LEG = limb("t'appuyer dessus", "ne porte plus"), ARM = limb("t'en servir", "ne bouge plus normalement");
/** @type {PainAdvice} */
const BACK = {
  do: "Repose-toi dans la position qui te soulage, sans rien porter. Si la douleur descend dans un bras ou une jambe, si tu perds de la force ou des sensations, ou si elle ne se calme pas : fais-toi examiner aujourd'hui.",
  steps: Object.freeze([
    "Arrête l'effort et installe-toi dans la position qui te soulage.",
    "Ne porte rien et ne force pas pour bouger ou t'étirer.",
    "La douleur descend dans un bras ou une jambe, tu perds de la force ou des sensations, ou elle ne se calme pas : fais-toi examiner aujourd'hui (médecin ou urgences).",
    "Du mal à marcher ou à uriner, de la fièvre, ou une douleur insupportable : appelle le 15.",
  ]),
  watch: "Arrête et fais-toi examiner si la douleur augmente, si elle descend dans un bras ou une jambe, ou si tu perds de la force. Sinon : ménage la zone, et on refait le point demain.",
  told: when => `repos, sans rien porter, et se faire examiner ${when} si la douleur descend dans un bras ou une jambe, si la force baisse ou si rien ne se calme`,
};
/** @type {PainAdvice} */
const BELLY = {
  do: "Repose-toi, sans effort du ventre. Si ton ventre est dur, si tu vomis, si tu as de la fièvre ou si la douleur ne se calme pas : fais-toi examiner aujourd'hui.",
  steps: Object.freeze([
    "Arrête l'effort et allonge-toi, les genoux pliés si ça te soulage.",
    "Ton ventre est dur, tu vomis, tu as de la fièvre, ou la douleur ne se calme pas : fais-toi examiner aujourd'hui (médecin ou urgences).",
    "Douleur insupportable, ou tu ne tiens pas debout : appelle le 15.",
  ]),
  watch: "Arrête et fais-toi examiner si la douleur augmente, si ton ventre devient dur, si tu vomis ou si tu as de la fièvre. Sinon : ménage la zone, et on refait le point demain.",
  told: when => `repos, et se faire examiner ${when} si le ventre est dur, en cas de vomissements ou de fièvre, ou si rien ne se calme`,
};
/** @type {PainAdvice} */
const HEAD = {
  do: "Repose-toi au calme et bois un peu d'eau. Une douleur soudaine et très forte, après un choc, ou avec de la fièvre, des vomissements, la nuque raide, du mal à voir, à parler ou à bouger : appelle le 15. Sinon, si elle ne passe pas, vois un médecin aujourd'hui.",
  steps: Object.freeze([
    "Arrête l'effort et repose-toi au calme, sans écran si tu peux.",
    "Bois un peu d'eau.",
    "Douleur soudaine et très forte, après un choc, ou avec de la fièvre, des vomissements, la nuque raide, du mal à voir, à parler ou à bouger : appelle le 15.",
    "Elle ne passe pas : vois un médecin aujourd'hui.",
  ]),
  watch: "Arrête l'effort si elle augmente. Soudaine et très forte, après un choc, ou avec de la fièvre, des vomissements, la nuque raide, du mal à voir ou à parler : appelle le 15. Sinon : repose-toi, bois de l'eau, et on refait le point demain.",
  told: when => `repos au calme ; le 15 si la douleur est soudaine et très forte, après un choc, avec de la fièvre, des vomissements ou la nuque raide ; sinon un médecin ${when} si elle ne passe pas`,
};
/** Une douleur au bras ou à la mâchoire peut venir du cœur (EL1-31) : le 15 passe avant le reste. */
const HEART = "Ça serre dans la poitrine, tu respires mal, ou tu as des sueurs froides : appelle le 15.";
const HEART_TOLD = "le 15 si ça serre dans la poitrine, si le souffle manque ou en cas de sueurs froides";
/** @type {PainAdvice} */
const UPPER = { do: `${HEART} Sinon : ${ARM.do[0].toLowerCase()}${ARM.do.slice(1)}`, steps: Object.freeze([HEART, ...ARM.steps]), watch: `${HEART} ${ARM.watch}`, told: when => `${HEART_TOLD} ; sinon ${ARM.told(when)}` };
/** @type {PainAdvice} */
const JAW = {
  do: `${HEART} Sinon : arrête l'effort et repose-toi. Si elle revient à l'effort, ou ne passe pas : vois un médecin aujourd'hui.`,
  steps: Object.freeze([HEART, "Sinon, arrête l'effort et repose-toi, sans serrer les dents.", "Elle revient à l'effort, ou ne passe pas : vois un médecin aujourd'hui."]),
  watch: `${HEART} Si elle revient à l'effort, arrête-toi et vois un médecin. Sinon : desserre les dents pendant l'effort, et on refait le point demain.`,
  told: when => `${HEART_TOLD} ; sinon repos, et un médecin ${when} si elle revient à l'effort ou ne passe pas`,
};
/** @type {Record<string, PainAdvice>} */
const ADVICE = { tete: HEAD, machoire: JAW, nuque: BACK, haut_dos: BACK, bas_dos: BACK, abdos: BELLY, epaule: ARM, coude: ARM, poignet: ARM, main: ARM, bras: UPPER };
/** La conduite pour cette zone (jambe par défaut). @param {string|null|undefined} zone @returns {PainAdvice} */
export const painAdvice = zone => (zone && ADVICE[zone]) || LEG;

/**
 * Pas de séance pour une douleur forte, et quoi faire. @param {string} zone @param {number} score
 */
export const severePainWhy = (zone, score) => severeText([{ zone, score }]);
/** La même chose pour toutes les douleurs fortes du jour : « Douleur forte au genou (9/10) et à l'épaule (8/10) : … ». @param {readonly Pain[]} list */
export const severeText = list => `${list.length > 1 ? "Douleurs fortes" : "Douleur forte"} ${painsAu(list)} : pas de séance aujourd'hui. ${painAdvice(list[0].zone).do}`;

/** Ce qui doit alerter après une douleur (jambe ; pour une zone précise : `painAdvice(zone).watch`). */
export const PAIN_WATCH = LEG.watch;

/** Douleur valide (zone, note de 0 à 10, mots de l'élève), ou null. @param {any} p @returns {Pain|null} */
function cleanPain(p) {
  if (!p || typeof p.zone !== "string" || !p.zone || !isNum(p.score)) return null;
  /** @type {Pain} */
  const out = { zone: p.zone, score: Math.max(0, Math.min(10, Math.round(p.score))) };
  if (typeof p.note === "string" && p.note.trim()) out.note = p.note.trim();
  if (isNum(p.seuil)) out.seuil = p.seuil;
  return out;
}
/**
 * Le seuil qui juge CETTE douleur (VC-08) : celui que l'élève connaissait en la notant (`seuil`, gardé par seuil.js quand le
 * coach le change), sinon celui d'aujourd'hui. Un seuil baissé ne livre pas ce qui a été noté en confiance ; relevé, il ne
 * cache pas ce qui a été transmis et ne lève aucune protection. Toute comparaison entre une douleur notée et le seuil passe ici.
 * @param {{ seuil?:number }} p @param {number} threshold
 */
export const limitOf = (p, threshold) => (isNum(p.seuil) ? p.seuil : threshold);
/**
 * Douleur valide d'un bilan de forme (la plus forte s'il y en a plusieurs), avec la note de l'élève s'il en a laissé une.
 * @param {Readiness|null|undefined} r @returns {Pain|null}
 */
export const painOf = r => cleanPain(r && r.pain);
/**
 * Toutes les douleurs du jour (VE-04), une par zone, la plus forte d'abord : une douleur forte (`isSeverePain`), puis la
 * note. Un jour noté avant ce champ n'en a qu'une. @param {Readiness|null|undefined} r @returns {Pain[]}
 */
export function painListOf(r) {
  const main = painOf(r);
  const more = r && Array.isArray(r.pains) ? r.pains : null;
  if (!more) return main && main.score > 0 ? [main] : [];
  /** @type {Pain[]} */
  const out = [];
  for (const p of [main, ...more.map(cleanPain)]) {
    if (!p || !(p.score > 0)) continue;
    const i = out.findIndex(x => x.zone === p.zone);
    if (i < 0) out.push(p); else if (p.score > out[i].score) out[i] = p;
  }
  return out.length > 1 ? out.sort(byStrength) : out;
}
/** La plus forte d'abord. @param {Pain} a @param {Pain} b */
export const byStrength = (a, b) => (isSeverePain(b.score, b.note) ? 1 : 0) - (isSeverePain(a.score, a.note) ? 1 : 0) || b.score - a.score;
/** La douleur du jour qui touche une de ces zones, la plus forte (ou null). @param {Readiness|null|undefined} r @param {readonly string[]} zones */
export const painOn = (r, zones) => painListOf(r).find(p => zones.includes(p.zone)) || null;
/**
 * Ce que ce jour dit de CETTE zone : sa note, 0 (aucune douleur), ou null s'il n'en dit rien (une
 * douleur ailleurs ne répond pas pour le genou). @param {Readiness|null|undefined} r @param {string} zone @returns {number|null}
 */
export function painSaid(r, zone) {
  if (!r) return null;
  const p = painListOf(r).find(x => x.zone === zone);
  if (p) return p.score;
  return r.pain === null || (Array.isArray(r.noPain) && r.noPain.includes(zone)) ? 0 : null;
}

/** Forme moyenne (nuit difficile ou peu d'énergie) : en mots simples, sans « avant l'échec » (EN-10). */
export const AVERAGE_FORM = "Forme moyenne : séance normale. Arrête chaque série quand tu pourrais encore en faire 2 ou 3 : ça doit rester faisable.";

/**
 * Séance prudente pour une ou plusieurs douleurs, en disant ce qui est vraiment fait (EN-04). `kept` : une séance courte
 * (express, version découverte) garde ses séries, déjà 2 au plus : leur nombre s'il est le même pour chaque exercice, sinon
 * 0 ; absent : une séance complète, une série de moins. `ask` : douleurs fortes d'un jour d'avant, sans nouvelles ou pas encore
 * examinées (`exam`) ; `small` :
 * gênes sous le seuil, sollicitées aussi : elles se disent (VE-04), sans exercice remplacé.
 * @param {readonly Pain[]} list @param {readonly Asked[]} ask @param {string} today @param {number} [kept] @param {readonly Pain[]} [small]
 */
export function prudentText(list, ask, today, kept, small = []) {
  const sets = kept === undefined ? "une série de moins" : `on garde ${kept > 1 ? `${kept} séries par exercice` : kept === 1 ? "une série par exercice" : "tes séries"}, sans ajouter de poids`;
  const zones = [...list, ...ask].filter(p => !isHeadZone(p.zone));
  const swap = zones.length ? `, et les exercices qui sollicitent ${zonesOu(zones)} sont remplacés` : kept === undefined ? ", sans ajouter de poids" : "";
  const head = list.some(p => p.zone === "tete") ? " Si ta tête te fait plus mal, arrête-toi." : ask.some(p => p.zone === "tete") ? " Si ta tête te fait mal, arrête-toi." : "";
  const mild = small.length ? ` ${small.length > 1 ? "Gênes légères" : "Gêne légère"} ${painsAu(small)} : pas de poids en plus.` : "";
  const wait = ask.filter(p => !p.exam), seen = ask.filter(p => p.exam);
  const also = (wait.length ? ` Et ${zonesTon(wait)}, comment ça va depuis ${dayWord(wait[0].date, today)} ?` : "")
    + (seen.length ? ` On ménage aussi ${zonesTon(seen)}, en attendant ${EXAM_WAIT}.` : "");
  if (list.length) return `${painsHead(list)} : séance prudente. ${cap(sets)}${swap}.${head}${mild}${also}`;
  return `${askedText(ask, today)} : en attendant ${askWait(ask)}, séance prudente, ${sets}${swap}.${head}${mild}`;
}
/** Ce qu'attend une douleur forte dont la personne a donné des nouvelles : `examPending` (exam.js). */
const EXAM_WAIT = "l'avis d'un professionnel de santé";
/** « de tes nouvelles », « l'avis d'un professionnel de santé », ou les deux. @param {readonly Asked[]} ask */
const askWait = ask => [ask.some(p => !p.exam) ? "de tes nouvelles" : "", ask.some(p => p.exam) ? EXAM_WAIT : ""].filter(Boolean).join(" et ");
/** Les gênes sous le seuil sur une zone que la séance sollicite. @param {readonly Pain[]} list @param {number} threshold @param {readonly string[]} [zones] */
export const mildOf = (list, threshold, zones) => list.filter(p => p.score < limitOf(p, threshold) && !isHeadZone(p.zone) && !isSeverePain(p.score, p.note) && (!zones || zones.includes(p.zone)));
/** « Douleur au genou (7/10) », « Douleurs au genou (7/10) et à l'épaule (5/10) ». @param {readonly Pain[]} list */
const painsHead = list => `${list.length > 1 ? "Douleurs" : "Douleur"} ${painsAu(list)}`;
/** « Tu avais très mal au genou lundi (9/10) et à l'épaule le 3 févr. (8/10) ». @param {readonly Asked[]} ask @param {string} today */
export const askedText = (ask, today) => `Tu avais ${ask.every(p => p.score >= 7) ? "très mal" : "mal"} ${joinFr(ask.map(p => `${zoneAu(p.zone)} ${p.date === today ? "plus tôt aujourd'hui" : dayWord(p.date, today)} (${p.score}/10)`))}`;
/** Pour une seule douleur du jour (textes, tests). @param {string} zone @param {number} score @param {number} [kept] */
export const prudentWhy = (zone, score, kept) => prudentText([{ zone, score }], [], "", kept);

/** Raison de la séance légère du lendemain d'un jour malade, quand l'élève va « un peu » mieux (EQ-31). */
export const AFTER_SICK_SOFT = "Tu te remets d'un jour malade : séance légère aujourd'hui (marche, mobilité), pour reprendre en douceur.";

/** À partir de cette note, un mal de tête met la séance en version légère : rien à remplacer, c'est l'effort qui l'aggrave. */
export const HEAD_SOFT = 6;

/**
 * Ce qu'une séance légère peut contenir sans solliciter ces zones (VE-05) : pas de marche avec une cheville douloureuse, pas
 * de vélo avec un genou douloureux. `words` : « marche, mobilité ».
 * @param {readonly string[]} zones @returns {{ walk:boolean, bike:boolean, words:string }}
 */
export function lightParts(zones) {
  const free = (/** @type {string} */ id) => !(getExercise(id) || { zones: [] }).zones.some(z => zones.includes(z));
  const walk = free("marche"), bike = free("velo");
  return { walk, bike, words: walk ? "marche, mobilité" : bike ? "vélo, mobilité" : "mobilité" };
}

/** Zones que la marche fait travailler un peu : elle reste possible, mais seulement si elles le permettent (RE-10). */
const WALK_SOFT = ["genou", "hanche", "ischios", "bas_dos"];
/**
 * Ce qu'une séance légère épargne vraiment (RE-10) : « sans rien qui sollicite ton épaule » ; pour un genou, la marche fait
 * partie de la séance, donc « la marche seulement si ton genou le permet ». `tail` : suite d'une phrase ; `said` : phrases à
 * part (avec leur espace) ; `permits` : « si ton genou le permet ». "" quand il n'y a rien à dire.
 * @param {readonly {zone:string}[]} list
 */
export function lightSpares(list) {
  const body = list.filter(p => !isHeadZone(p.zone));
  const soft = lightParts(body.map(p => p.zone)).walk ? body.filter(p => WALK_SOFT.includes(p.zone)) : [];
  const rest = body.filter(p => !soft.includes(p)), ou = zonesTon(rest).replace(/ et (?=[^,]*$)/, " ou ");
  const permits = soft.length ? `si ${zonesTon(soft)} le ${new Set(soft.map(p => p.zone)).size > 1 ? "permettent" : "permet"}` : "";
  return {
    permits,
    tail: `${rest.length ? `, sans rien qui sollicite ${ou}` : ""}${permits ? `${rest.length ? ", et" : ","} la marche seulement ${permits}` : ""}`,
    said: `${rest.length ? ` Rien n'y sollicite ${ou}.` : ""}${permits ? ` La marche, seulement ${permits}.` : ""}`,
  };
}

/** Durée annoncée d'une séance légère : sans marche ni vélo, il n'en reste que quelques minutes (ELV-01). @param {{ walk:boolean, bike:boolean }} p */
export const lightMinutes = ({ walk, bike }) => (walk || bike ? 30 : 10);

/** « Quelques minutes de mobilité », en mots simples, quand la séance n'a pas ses mouvements à elle : jamais une zone à ménager, ni un
 * genou à ménager posé au sol. */
const MOVES = Object.freeze([["cercles-epaules", "de grands cercles avec les bras"], ["chat-vache", "le dos rond puis creux à quatre pattes"],
  ["mobilite-chevilles", "le genou avancé vers un mur sans décoller le talon"], ["etirement-nuque", "de petits mouvements lents de la tête"], ["respiration", "quelques respirations lentes"]]);

/**
 * La consigne d'une séance légère, avec ce qui reste possible.
 * @param {{ walk:boolean, bike:boolean }} p @param {readonly string[]} [zones] à ménager aujourd'hui
 * @param {boolean} [bare] la séance n'a aucun mouvement de mobilité à elle : la consigne en donne
 */
export function lightText({ walk, bike }, zones = [], bare = false) {
  const ok = lightSpares(zones.map(zone => ({ zone }))).permits;
  const free = bare ? MOVES.filter(([id]) => !(getExercise(id) || { zones: [] }).zones.some(z => zones.includes(z)) && !(zones.includes("genou") && onKnees(id))) : [];
  const moves = free.length ? ` : ${joinFr([...free.filter(([id]) => id !== "respiration").slice(0, 2), free[free.length - 1]].map(m => m[1]))}` : "";
  const end = `Puis quelques minutes de mobilité${moves}.`;
  if (walk && ok) return `Marche${bike ? " ou vélo" : ""} tranquille, 20 à 30 min, en pouvant parler, seulement ${ok} : dès que ça fait mal, arrête. ${end}`;
  if (walk && bike) return `Marche ou vélo tranquille, 20 à 30 min, en pouvant parler. ${end}`;
  if (walk) return `Marche tranquille, 20 à 30 min, en pouvant parler. Arrête si ça fait mal. ${end}`;
  if (bike) return `Si tu as un vélo : 20 à 30 min tranquilles, en pouvant parler. Pas de marche aujourd'hui. ${end}`;
  return moves ? `Pas de marche ni de vélo aujourd'hui. Quelques minutes de mobilité suffisent${moves}.` : "Pas de marche ni de vélo aujourd'hui : quelques minutes de mobilité suffisent.";
}

/**
 * Mode de séance du jour.
 * @param {Readiness|null|undefined} readiness
 * @param {CoachRules|null|undefined} rules
 * @param {{ sick?:boolean, zones?:string[], ask?:Asked[], today?:string }} [opts]  zones : zones sollicitées par la séance
 *   prévue (si connues) ; ask : douleurs fortes d'un jour d'avant, sans nouvelles aujourd'hui (`today`), ou pas encore examinées
 * @returns {ModeResult}
 */
export function readinessMode(readiness, rules, opts = {}) {
  const R = normRules(rules);
  const list = painListOf(readiness);
  const pain = list[0] || painOf(readiness);
  if (opts.sick) return { mode: "repos", why: "Tu es malade : repos aujourd'hui. La séance t'attendra.", pain };
  const strong = list.filter(p => isSeverePain(p.score, p.note));
  if (strong.length) return { mode: "repos", why: severeText(strong), pain, painActive: true, severe: true, firm: true };
  const ask = opts.ask || [], today = opts.today || "";
  const hits = (/** @type {Pain} */ p) => !Array.isArray(opts.zones) || opts.zones.includes(p.zone);
  const over = list.filter(p => p.score >= limitOf(p, R.painThreshold));
  const head = list.find(p => p.zone === "tete") || null;
  const firm = over.length > 0 || ask.length > 0;
  /** @type {Omit<ModeResult, "mode"|"why">} */
  const base = { pain, ...(list.length ? { painActive: true } : {}), ...(firm ? { firm: true } : {}) };
  // ---------- Séance légère : elle ménage aussi ce qui fait mal, et le dit. La douleur d'abord.
  const body = [...list, ...ask].filter(p => !isHeadZone(p.zone));
  // Une gêne d'aujourd'hui là où une douleur forte attend déjà quelque chose : elle est ménagée, rien de plus à dire.
  const mild = () => mildOf(list, R.painThreshold, opts.zones).filter(p => !ask.some(a => a.zone === p.zone));
  const light = () => `séance légère aujourd'hui (${lightParts(body.map(p => p.zone)).words})${lightSpares(body).tail}`;
  // Lendemain d'un jour malade, « un peu » mieux : séance légère, même avec une bonne nuit (EQ-31).
  if (readiness && readiness.afterSick === "unpeu") return { mode: "legere", why: AFTER_SICK_SOFT.replace("séance légère aujourd'hui (marche, mobilité)", light()), ...base };
  const sleep = readiness && readiness.sleep, energy = readiness && readiness.energy;
  if (sleep === 1 && energy === 1) {
    const why = over.length ? `${painsHead(over)}, nuit difficile et peu d'énergie : ${light()}.`
      : ask.length ? `${askedText(ask, today)}. En attendant ${askWait(ask)}, et après une nuit difficile : ${light()}.`
      : `Nuit difficile et peu d'énergie : ${light()}. Tu peux faire la séance normale quand même.`;
    return { mode: "legere", why, ...base };
  }
  if (head && head.score >= HEAD_SOFT) return { mode: "legere", why: `Mal de tête (${head.score}/10) : ${light()}. S'il augmente, arrête-toi.`, ...base };
  // ---------- Séance prudente : une douleur au seuil ou au-dessus sur une zone sollicitée, ou un mal de tête.
  const now = (/** @type {Pain} */ p) => hits(p) || isHeadZone(p.zone);
  if (over.some(now) || ask.some(now)) return { mode: "prudente", why: prudentText(over, ask, today, undefined, mild()), ...base, byPain: true };
  if (list.length || ask.length) {
    // Rien ne sollicite ce qui fait vraiment mal ; les gênes sollicitées gardent leur charge.
    const calm = [...over, ...ask];
    const held = mild();
    const small = list.filter(p => p.score < limitOf(p, R.painThreshold) && !held.includes(p));
    const untouched = (/** @type {readonly Pain[]} */ l) => `aucun exercice ne ${l.length > 1 ? "les" : zoneIt(l[0].zone)} sollicite aujourd'hui`;
    const parts2 = [];
    if (over.length) parts2.push(`${painsHead(over)} : ${untouched(over)}. Séance normale, à l'écoute de tes sensations.`);
    if (ask.length) parts2.push(`${askedText(ask, today)} : ${untouched(ask)}.`);
    if (held.length) {
      const on = held.length > 1 ? "qui les sollicitent" : zoneDu(held[0].zone);
      parts2.push(calm.length ? `${held.length > 1 ? "Gênes légères" : "Gêne légère"} ${painsAu(held)} : pas de hausse de charge sur les exercices ${on}.`
        : `${held.length > 1 ? "Gênes légères" : "Gêne légère"} ${painsAu(held)} : séance normale, sans hausse de charge sur les exercices ${on}.`);
    } else if (!calm.length && small.length) {
      parts2.push(small.length === 1 && head ? `Mal de tête léger (${head.score}/10) : séance normale. Bois un peu d'eau, et arrête-toi s'il augmente.`
        : `${small.length > 1 ? "Gênes légères" : "Gêne légère"} ${painsAu(small)} : ${untouched(small)}, séance normale.`);
    }
    return { mode: "normale", why: parts2.join(" "), ...base };
  }
  if (!readiness) return { mode: "normale", why: "Séance normale. Remplis ta forme du jour (20 s) pour l'adapter à ta journée.", pain: null };
  if (sleep === 1 || energy === 1) return { mode: "normale", why: AVERAGE_FORM, pain: null };
  return { mode: "normale", why: formWhy(sleep, energy), pain: null };
}

/** Mots de la forme du jour, ceux des boutons (« Moyen » = « sommeil moyen »). */
const SLEEP_SAID = { 1: "mal dormi", 2: "sommeil moyen", 3: "bien dormi" };
const ENERGY_SAID = { 1: "énergie basse", 2: "énergie moyenne", 3: "énergie haute" };
/**
 * Forme sans nuit difficile ni énergie basse, dite avec les mots de l'élève (NE-10 : « Moyen » et « Moyenne » ne
 * deviennent jamais « Bonne forme ») : « Bonne forme » seulement pour bien dormi et énergie haute.
 * @param {number|undefined} sleep @param {number|undefined} energy
 */
export function formWhy(sleep, energy) {
  if (sleep === 3 && energy === 3) return "Bonne forme : séance normale.";
  const said = [SLEEP_SAID[/** @type {1|2|3} */ (sleep)], ENERGY_SAID[/** @type {1|2|3} */ (energy)]].filter(Boolean).join(", ");
  return said ? `${said[0].toUpperCase()}${said.slice(1)} : séance normale.` : "Séance normale.";
}

/* ================= Depuis quand ? (C07) ================= */

/**
 * Une douleur est finie, et la suivante est une nouvelle douleur, après :
 * - `PAIN_GAP` jours pleins sans être notée (quelqu'un qui remplit sa forme une fois par semaine garde la même douleur) ;
 * - ou `PAIN_CLEARS` réponses « aucune douleur » (ou « je n'ai plus mal » pour cette zone) de suite. Une bonne journée au milieu
 *   ne remet pas le compte à zéro : elle va et vient, c'est la même. Un jour où une autre zone est notée ne dit rien de
 *   celle-ci (`painSaid`).
 */
export const PAIN_GAP = 7, PAIN_CLEARS = 3;
/** Au-delà de ce nombre de jours, une douleur « dure » : en parler à un professionnel de santé. */
export const PAIN_LONG = 7;

/**
 * Une douleur en cours. `days` : sa durée en jours, aujourd'hui compris (« depuis 42 jours »), le même nombre partout ;
 * `last` : dernier jour où elle est notée, à `score` ; `max` : au plus fort depuis le début.
 * @typedef {{ zone:string, since:string, last:string, days:number, score:number, max:number }} PainEpisode
 */

/**
 * Une douleur d'une zone, en cours aujourd'hui, ou null (jamais notée, finie, ou plus notée depuis trois jours alors que
 * l'élève a répondu « aucune douleur » entre-temps ; sans aucune réponse depuis, elle reste en cours `PAIN_GAP` jours).
 * Pour le coach : les journées telles qu'il les voit (`coachPainDays`, shared.js).
 * @param {Record<string, import("../lib/types.js").Day>|undefined} days @param {string} today @param {string} zone
 * @returns {PainEpisode|null}
 */
export function painEpisode(days, today, zone) {
  const D = days || {}, t = dn(today);
  /** @param {number} d */
  const at = d => D[kn(d)] && D[kn(d)].readiness;
  /** @param {number} d */
  const noted = d => painListOf(at(d)).find(p => p.zone === zone) || null;
  /** @param {number} d */
  const free = d => painSaid(at(d), zone) === 0;
  let last = t, clears = 0;
  while (!noted(last)) {
    if (free(last)) clears++;
    if (--last < t - PAIN_GAP || clears >= PAIN_CLEARS) return null;
  }
  if (clears && t - last > 2) return null;
  let first = last, max = 0;
  clears = 0;
  for (let d = last; first - d <= PAIN_GAP && clears < PAIN_CLEARS; d--) {
    const p = noted(d);
    if (p) { first = d; clears = 0; max = Math.max(max, p.score); } else if (free(d)) clears++;
  }
  return { zone, since: kn(first), last: kn(last), days: t - first + 1, score: /** @type {{score:number}} */ (noted(last)).score, max };
}

/**
 * Toutes les douleurs en cours (une par zone), la dernière notée d'abord.
 * @param {Record<string, import("../lib/types.js").Day>|undefined} days @param {string} today @returns {PainEpisode[]}
 */
export function painsNow(days, today) {
  const D = days || {}, t = dn(today);
  /** @type {Set<string>} */
  const zones = new Set();
  for (let d = t; d >= t - PAIN_GAP; d--) {
    const r = /** @type {any} */ (D[kn(d)] && D[kn(d)].readiness);
    if (r && (r.pain || r.pains)) for (const p of painListOf(r)) zones.add(p.zone);
  }
  if (!zones.size) return [];
  return [...zones].map(z => painEpisode(D, today, z)).filter(e => !!e);
}

/**
 * Douleur qui dure : notée sur plus de `PAIN_LONG` jours, et toujours en cours (la plus longue s'il y en a deux).
 * @param {Record<string, import("../lib/types.js").Day>} days @param {string} today @returns {PainEpisode|null}
 */
export function longPain(days, today) {
  return painsNow(days, today).filter(isLongPain).sort((a, b) => b.days - a.days)[0] || null;
}
/** Plus de `PAIN_LONG` jours entre la première et la dernière note ? @param {PainEpisode} e */
export const isLongPain = e => dn(e.last) - dn(e.since) >= PAIN_LONG;

/* ================= Suivis des jours d'après (EQ-08, EQ-31) ================= */

/** Une douleur se suit les jours d'après à partir de 4/10 (ou du seuil du coach, s'il est plus bas). */
export const PAIN_FOLLOW = 4;
/** Combien de jours en arrière on cherche une douleur ou un jour malade à suivre. */
const FOLLOW_DAYS = 7;

/** Ce qu'on dit quand une douleur augmente d'un jour à l'autre (fixe, jamais généré). */
export const PAIN_WORSE = "Elle augmente : fais-toi examiner par un professionnel de santé avant de forcer dessus. En attendant, ménage la zone.";

/** Forme du jour donnée en entier : le sommeil ET l'énergie. Dictée à moitié (« j'ai mal dormi »), le reste se demande encore,
 * jamais « énergie moyenne » à la place de l'élève. @param {Readiness|null|undefined} r */
export const formGiven = r => !!r && isNum(r.sleep) && isNum(r.energy);

/**
 * La forme du jour dit-elle quelque chose de la douleur ? Oui pour une douleur notée (forme, « J'ai mal », suivi, dictée),
 * « aucune » (`pain: null`) ou « je n'ai plus mal » pour une zone (`noPain`). Une réponse à « Tu vas mieux ? » seule n'en dit rien,
 * ni une forme notée sans répondre pour une douleur forte d'un jour d'avant (`pain` absent, VE-01), ni une nuit notée après
 * coup (`late`, engine/hier.js) : elles ne closent jamais le suivi d'une douleur.
 * @param {Readiness|null|undefined} r
 */
export function painAnswered(r) {
  return !!r && (r.pain !== undefined || (Array.isArray(r.noPain) && r.noPain.length > 0));
}

/** Les trois questions ont leur réponse : la carte « Ta forme du jour » a fini son travail. @param {Readiness|null|undefined} r */
export const formDone = r => formGiven(r) && painAnswered(r);

/** Une douleur forte (8/10 ou plus, signe de blessure) attend des nouvelles bien plus longtemps qu'une gêne : quatre semaines. */
export const STRONG_DAYS = 28;

/** Douleur d'un jour d'avant, à suivre. @typedef {{ zone:string, score:number, date:string, note?:string, severe:boolean }} FollowPain */
/**
 * Les douleurs des jours d'avant à suivre (EQ-08, VE-01, VE-04), une par zone, d'après la dernière chose dite de CETTE zone,
 * les fortes d'abord :
 * - une douleur forte (`isSeverePain`) reste à suivre `STRONG_DAYS` jours tant que la zone n'a pas eu de nouvelles : une
 *   autre douleur notée depuis, ou une nuit notée seule, n'en est pas une ;
 * - une douleur de 4/10 ou plus (ou au seuil du coach, s'il est plus bas) : 7 jours, sauf si une forme complète est venue
 *   après sans la noter ;
 * - « aucune douleur » répond pour toutes. Aujourd'hui ne compte pas : la vue regarde à part ce qu'aujourd'hui en dit
 *   (`painSaid`).
 * @param {Record<string, import("../lib/types.js").Day>} days @param {string} today @param {CoachRules|null|undefined} [rules]
 * @returns {FollowPain[]}
 */
export function painsToFollow(days, today, rules) {
  const D = days || {};
  const threshold = normRules(rules).painThreshold;
  const t = dn(today);
  /** @type {FollowPain[]} */
  const out = [];
  /** @type {string[]} */
  const known = [];
  let past = false;
  for (let d = t - 1; d >= t - STRONG_DAYS; d--) {
    const key = kn(d), r = D[key] && D[key].readiness;
    if (!r) continue;
    if (Array.isArray(r.noPain)) known.push(...r.noPain);
    for (const p of painListOf(r)) {
      if (known.includes(p.zone)) continue;
      known.push(p.zone);
      const severe = isSeverePain(p.score, p.note);
      if (severe || (!past && t - d <= FOLLOW_DAYS && p.score >= Math.min(PAIN_FOLLOW, limitOf(p, threshold)))) out.push({ zone: p.zone, score: p.score, date: key, ...(p.note ? { note: p.note } : {}), severe });
    }
    if (r.pain === null) break;
    if (isNum(r.sleep) && painAnswered(r)) past = true;
  }
  return out.length > 1 ? out.sort(byStrength) : out;
}
/** La première douleur à suivre, ou null. @param {Record<string, import("../lib/types.js").Day>} days @param {string} today @param {CoachRules|null|undefined} [rules] @returns {FollowPain|null} */
export const painToFollow = (days, today, rules) => painsToFollow(days, today, rules)[0] || null;

/**
 * Les douleurs fortes d'un jour d'avant dont aujourd'hui ne dit rien (VE-01) : la question passe avant « Commencer », et la
 * zone reste ménagée d'office jusqu'à la réponse.
 * @param {Record<string, import("../lib/types.js").Day>} days @param {string} today @returns {FollowPain[]}
 */
export const strongPending = (days, today) => unanswered(days, today, days && days[today] && days[today].readiness);
/** La même chose avec la forme du jour en train d'être notée. @param {Record<string, import("../lib/types.js").Day>} days @param {string} today @param {Readiness|null|undefined} r @returns {FollowPain[]} */
export function unanswered(days, today, r) {
  const list = painsToFollow(days, today);
  return list.length ? list.filter(p => p.severe && painSaid(r, p.zone) === null) : list;
}

/**
 * « Tu vas mieux ? » (EQ-31) : parmi les 7 jours d'avant, le dernier qui dit comment allait l'élève (malade, forme,
 * séance) était un jour malade, ou un jour où elle allait seulement « un peu » mieux. Null sinon, et null si aujourd'hui
 * a déjà sa réponse : malade, réponse donnée, forme complète, séance commencée ou faite.
 * @param {Record<string, import("../lib/types.js").Day>} days @param {string} today
 * @returns {{date:string, still:boolean}|null}  date : ce jour-là ; still : elle allait déjà « un peu » mieux
 */
export function recoveryToFollow(days, today) {
  const D = days || {};
  const cur = D[today];
  if (cur && (cur.sick || said(cur))) return null;
  const t = dn(today);
  for (let d = t - 1; d >= t - FOLLOW_DAYS; d--) {
    const day = D[kn(d)];
    if (!day) continue;
    if (day.sick) return { date: kn(d), still: false };
    if (day.readiness && day.readiness.afterSick === "unpeu") return { date: kn(d), still: true };
    if (said(day)) return null;
  }
  return null;
}

/**
 * Le jour dit-il comment allait l'élève ? Réponse à « Tu vas mieux ? », forme complète, ou séance commencée.
 * @param {import("../lib/types.js").Day} day
 */
function said(day) {
  const r = day.readiness;
  if (r && (r.afterSick || formGiven(r))) return true;
  return Array.isArray(day.sessions) && day.sessions.some(l => l && l.by !== "coach");
}
