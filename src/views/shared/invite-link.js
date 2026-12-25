// @ts-check
/* Lien d'invitation de la démo, sans serveur. Le lien (et son QR code) porte le prénom de l'élève (facultatif), son
   niveau, son objectif, le programme de départ (ou « aucun pour l'instant »), son lieu d'entraînement (salle, maison
   avec haltères, sans matériel), le suivi des repas, ses habitudes à cocher, le mot de bienvenue du coach, l'identité du coach (nom, couleur,
   mot pour ses élèves, son numéro s'il l'a noté dans son profil) et le code de l'invitation. Aucune donnée de santé, et
   jamais le numéro de l'élève.

   Format 2 (court) : `#/rejoindre?v=2&c=Léa&n=Martin&p=Lucas&j=K7M2QP…`, une lettre par clé, valeurs par défaut
   omises. Le format 1 (`#/rejoindre?i=` + JSON en base64) reste lu : les liens déjà envoyés marchent toujours.

   À l'ouverture (`landInvite`), tout dépend de la démo déjà présente dans ce navigateur :
   1. elle contient déjà l'élève de cette invitation (lien créé ici : l'élève qui porte ce code ; lien déjà ouvert ici :
      l'élève qu'il a fabriqué, identifiant `inviteId` tiré du code) : rien n'est reconstruit. L'app élève passe sur lui
      dans le même monde ; son accueil commence s'il n'est pas encore arrivé (côté coach, il apparaît arrivé), sinon il
      retrouve son app telle quelle ;
   2. une autre démo : on demande avant de la remplacer, et rien n'est touché avant la réponse ;
   3. aucune démo : l'appareil fabrique sa démo au nom du coach du lien, avec l'élève invité (« ton élève est en ligne
      en 30 secondes », pour de vrai, sur le téléphone que le coach tend).

   Mot de bienvenue (contrat K12) : rangé dans `client.invite.welcome` de l'élève invité ; `welcomeOf(client)` le
   relit (« » s'il n'y en a pas). L'app de l'élève le poste comme premier message du coach à son arrivée. */
import { html, useEffect, useState } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { store, logError, clearBlobs, repair } from "../../lib/store.js";
import { idbGet } from "../../lib/idb.js";
import { clean, cleanText, properName } from "../../lib/format.js";
import { phoneTz } from "../../lib/dates.js";
import { deNom } from "../../lib/elision.js";
import { cleanPhone, ownPhone } from "../../lib/phone.js";
import { isHex } from "../../ui/theme.js";
import { DEFAULT_ACCENT, DEMO_SEED, VERSION } from "../../config.js";
import { simulate } from "../../demo/simulate.js";
import * as E from "../../engine/index.js";
import { getTemplate } from "../../domain/templates.js";
import { GOALS } from "../../domain/program.js";
import { HABIT_IDEAS } from "../../domain/habits.js";
import { saveDemoProfile } from "./spaces.js";
import { InviteHello } from "./invite-hello.js";
import { ready } from "../../ui/lazy.js";
import { EQUIP_PRESETS, equipmentOf, presetOf, withEquipment } from "../student/onboarding-solo.js";
import { clearJoinDraft } from "../student/join-draft.js";
import { Button, Empty } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Level} Level */
/** @typedef {import("../../lib/types.js").GoalType} GoalType */
/** @typedef {'aucune'|'habitudes'|'calories'|'macros'} NutritionMode */
/** @typedef {'élève'|'client'|'athlète'} CoachWord */
/** @typedef {import("../student/onboarding-solo.js").EquipPreset} EquipPreset */
/**
 * `welcome` absent : mot de bienvenue par défaut ; « » : aucun mot. `code` : code de l'invitation (clé `j` du format 2,
 * dernier champ du format 1), absent des liens qui n'en portent pas. `templateId` : « » pour le programme par défaut du
 * niveau, `NO_TEMPLATE` pour aucun programme (le coach le prépare). `place` : lieu d'entraînement, absent pour la salle.
 * `habits` : ce que l'élève cochera chaque jour, absent s'il n'y en a pas.
 * `coach.phone` : son numéro, avec l'indicatif (l'élève peut être dans un autre pays), absent s'il ne l'a pas noté.
 * @typedef {{ coach: { firstName: string, lastName: string, color: string, word: CoachWord, phone?: string },
 *   student: { firstName: string, level: Level, goal: GoalType, templateId: string, nutrition?: NutritionMode, place?: EquipPreset, habits?: string[] },
 *   code?: string, welcome?: string }} Invite
 */

const LEVELS = /** @type {Level[]} */ (["essentiel", "complet", "expert"]);
const WORDS = /** @type {CoachWord[]} */ (["élève", "client", "athlète"]);
export const NUTRITION_MODES = /** @type {NutritionMode[]} */ (["aucune", "habitudes", "calories", "macros"]);
/** Programme de départ quand le lien n'en donne pas (ou en donne un que cet appareil n'a pas). */
const DEFAULT_TEMPLATE = { essentiel: "tpl-fullbody-debutant", complet: "tpl-haut-bas", expert: "tpl-seche-expert" };
/**
 * « Aucun programme pour l'instant » (« Choisir plus tard ») : écrit `t=-` dans le lien. Une version plus ancienne de
 * l'app ne connaît pas ce code et prend le programme par défaut du niveau, comme avant.
 */
export const NO_TEMPLATE = "-";
/** Mot de bienvenue : 280 caractères au plus. */
export const WELCOME_MAX = 280;

/* Codes courts du format 2 : la valeur par défaut n'a pas de code (elle n'est pas écrite dans le lien). Ces tables
   sont figées : les changer casserait les liens déjà envoyés (il faudrait un format 3). */
/** @type {Record<string, string>} */
const LEVEL_CODE = { essentiel: "e", expert: "x" };
/** @type {Record<string, string>} */
const WORD_CODE = { client: "c", "athlète": "a" };
/** @type {Record<string, string>} */
const GOAL_CODE = { perte_de_poids: "pp", prise_de_muscle: "pm", force: "f", course: "c", sante_bien_etre: "s", performance: "pe" };
/** @type {Record<string, string>} */
const NUTRITION_CODE = { aucune: "a", calories: "c", macros: "m" };
/** Lieu d'entraînement (clé `q`, ajoutée sans changer de format : un lien sans `q`, c'est la salle). @type {Record<string, string>} */
const PLACE_CODE = { halteres: "h", corps: "c" };
/**
 * Habitudes (clé `h`, ajoutée sans changer de format : une version plus ancienne l'ignore) : séparées par « ~ » ; une lettre seule est
 * une idée de l'app (domain/habits.js), le reste est écrit tel quel. @param {string[]} list
 */
const habitsCode = list => E.cleanHabits(list).map(h => (HABIT_IDEAS.find(i => i.text === h) || { code: h.replace(/~/g, "-") }).code).join("~");
/** @param {string|undefined} code @returns {string[]} */
const habitsFromCode = code => (code ? E.cleanHabits(code.split("~").map(x => (x.length === 1 ? (HABIT_IDEAS.find(i => i.code === x) || { text: "" }).text : x))) : []);
/** @param {Record<string, string>} map @param {string|undefined} code @param {string} fallback */
const fromCode = (map, code, fallback) => (code ? Object.keys(map).find(k => map[k] === code) || fallback : fallback);
/** Code d'invitation lu dans un lien (lettres et chiffres, 4 à 12), en majuscules ; « » s'il est douteux. @param {unknown} v */
const cleanCode = v => (typeof v === "string" && /^[A-Za-z0-9]{4,12}$/.test(v) ? v.toUpperCase() : "");

/** Empreinte courte et stable d'un texte (FNV-1a 32 bits, base 36). @param {string} s */
function print36(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36).padStart(7, "0");
}

/**
 * Identifiant de l'élève que fabrique ce lien sur l'appareil qui l'ouvre, propre à chaque invitation : tiré du code
 * (`inv-k7m2qp`), ou, pour un lien sans code (liens d'avant le code), de son contenu (`inv-l0x8f2ka`). Le même lien
 * rouvert donne toujours le même identifiant : c'est ce qui retrouve l'élève déjà arrivé.
 * @param {Invite} inv
 */
export function inviteId(inv) {
  const code = cleanCode(inv.code);
  if (code) return `inv-${code.toLowerCase()}`;
  const c = inv.coach, s = inv.student;
  return `inv-l${print36(JSON.stringify([c.firstName, c.lastName, c.color, c.word, s.firstName, s.level, s.goal, s.templateId, s.nutrition || "", inv.welcome || ""]))}`;
}
/** Identifiant unique des démos fabriquées par un lien sans code avant `inviteId` (même pour tous les liens). */
const LEGACY_ID = "inv-lien";

/**
 * Mot de bienvenue proposé (le coach le modifie à sa façon). Sans programme de départ, il ne promet pas un programme
 * « prêt » : il dit que le coach le prépare.
 * @param {string} [first] prénom de l'élève, s'il est connu @param {boolean} [hasProgram] programme de départ choisi
 */
export function defaultWelcome(first, hasProgram = true) {
  const f = properName(clean(first, 40));
  return hasProgram
    ? `Bienvenue${f ? ` ${f}` : ""} ! Ton programme est prêt. Avant chaque séance, remplis ta forme du jour : la séance s'adapte. Écris-moi quand tu veux.`
    : `Bienvenue${f ? ` ${f}` : ""} ! Je prépare ton programme : tu le verras ici très vite. En attendant, écris-moi quand tu veux.`;
}
/** @param {unknown} v */
export const cleanWelcome = v => cleanText(v, WELCOME_MAX);

/**
 * Mot de bienvenue au prénom que l'élève a choisi en arrivant (P2-1) : le texte automatique (`defaultWelcome`), écrit au
 * prénom donné par le coach dans le lien, reprend le prénom choisi ; un mot écrit par le coach reste tel quel.
 * @param {string} welcome mot rangé sur l'invitation @param {string} linkFirst prénom du lien
 * @param {string} first prénom choisi par l'élève (vide : rien ne change)
 */
export function welcomeFor(welcome, linkFirst, first) {
  const f = clean(first, 40);
  if (!welcome || !f) return welcome;
  for (const has of [true, false]) if (welcome === defaultWelcome(linkFirst, has)) return defaultWelcome(f, has);
  return welcome;
}

/** Mot de bienvenue rangé sur l'invitation, tel quel (`undefined` : jamais réglé). @param {Client|null|undefined} c */
export function storedWelcome(c) {
  const v = c && c.invite ? c.invite.welcome : undefined;
  return typeof v === "string" ? cleanWelcome(v) : undefined;
}
/** Mot de bienvenue à poster à l'arrivée de l'élève (« » s'il n'y en a pas). @param {Client|null|undefined} c */
export const welcomeOf = c => storedWelcome(c) || "";

/**
 * Range le mot de bienvenue sur l'invitation de l'élève (« » : aucun mot). Même monde si rien ne change.
 * @param {World} w @param {string} clientId @param {string} text @returns {World}
 */
export function withWelcome(w, clientId, text) {
  const c = w.clients.find(x => x && x.id === clientId);
  if (!c || !c.invite) return w;
  const welcome = cleanWelcome(text);
  if (c.invite.welcome === welcome) return w;
  return { ...w, clients: w.clients.map(x => (x === c && x.invite ? { ...x, invite: { ...x.invite, welcome } } : x)) };
}

/**
 * Poste le mot de bienvenue du coach avant l'arrivée de l'élève invité (K12), comme dans le vrai parcours : premier
 * message de son fil, signé du coach, avant les annonces déjà posées (nouveau programme…), une seule fois. Même monde
 * s'il n'y a pas de mot, si l'élève est déjà arrivé ou si son fil a déjà ce message.
 * @param {World} w @param {string} clientId @param {number} now @returns {World}
 */
export function postWelcome(w, clientId, now) {
  const c = w.clients.find(x => x && x.id === clientId);
  if (!c || !c.invite || c.invite.joinedAt) return w;
  const welcome = welcomeOf(c);
  if (!welcome) return w;
  const thread = (Array.isArray(w.messages) ? w.messages : []).filter(m => m && m.clientId === clientId);
  if (thread.some(m => m.from === "coach" && m.text === welcome)) return w;
  const oldest = thread.reduce((t, m) => (Number.isFinite(m.at) && m.at < t ? m.at : t), Infinity);
  return E.sendMessage(w, { clientId, from: "coach", kind: "texte", text: welcome, opens: true }, oldest <= now ? oldest - 1 : now);
}

/** @param {string} s */
function fromB64url(s) {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "===".slice((b64.length + 3) % 4));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/** Identifiant de programme dans le lien : modèle intégré sans son préfixe « tpl- ». @param {string} id */
const templateCode = id => (id.startsWith("tpl-") && getTemplate(id) ? id.slice(4) : id);
/** @param {string|undefined} code */
function templateFromCode(code) {
  if (!code || !/^[A-Za-z0-9_-]{1,60}$/.test(code)) return "";
  return getTemplate(`tpl-${code}`) ? `tpl-${code}` : code;
}

/**
 * Lien complet à mettre dans le QR code et les messages d'invitation (format 2).
 * @param {Invite} inv @param {string} [href] adresse de l'app (par défaut, la page courante)
 */
export function inviteLink(inv, href) {
  const base = (href || `${location.origin}${location.pathname}`).split("#")[0];
  const c = inv.coach, s = inv.student;
  const level = LEVELS.includes(s.level) ? s.level : "complet";
  const first = clean(s.firstName, 30);
  /** @type {[string, string][]} */
  const kv = [["v", "2"], ["c", clean(c.firstName, 30)]];
  const last = clean(c.lastName, 30);
  if (last) kv.push(["n", last]);
  if (isHex(c.color) && c.color.toUpperCase() !== DEFAULT_ACCENT.toUpperCase()) kv.push(["k", c.color.slice(1).toUpperCase()]);
  if (WORD_CODE[c.word]) kv.push(["m", WORD_CODE[c.word]]);
  const tel = ownPhone(c);
  if (tel) kv.push(["a", tel]);
  if (first) kv.push(["p", first]);
  if (LEVEL_CODE[level]) kv.push(["l", LEVEL_CODE[level]]);
  if (GOAL_CODE[s.goal]) kv.push(["o", GOAL_CODE[s.goal]]);
  const tpl = s.templateId || "";
  if (tpl === NO_TEMPLATE) kv.push(["t", NO_TEMPLATE]);
  else if (tpl && tpl !== DEFAULT_TEMPLATE[level]) kv.push(["t", templateCode(tpl)]);
  if (s.nutrition && NUTRITION_CODE[s.nutrition]) kv.push(["u", NUTRITION_CODE[s.nutrition]]);
  if (s.place && PLACE_CODE[s.place]) kv.push(["q", PLACE_CODE[s.place]]);
  if (s.habits && s.habits.length) kv.push(["h", habitsCode(s.habits)]);
  const code = cleanCode(inv.code);
  if (code) kv.push(["j", code]);
  if (inv.welcome !== undefined) {
    const welcome = cleanWelcome(inv.welcome);
    if (welcome !== defaultWelcome(first, tpl !== NO_TEMPLATE)) kv.push(["b", welcome]);
  }
  return `${base}#/rejoindre?${kv.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&")}`;
}

/**
 * Relit un lien d'invitation : paramètres de l'adresse (format 2), ou valeur du paramètre `i` (format 1, liens
 * déjà envoyés). Tout est contrôlé : une valeur douteuse est remplacée ou refusée.
 * @param {Record<string, string>|string|undefined} params @returns {Invite|null}
 */
export function decodeInvite(params) {
  if (typeof params === "string") return decodeV1(params);
  if (!params || typeof params !== "object") return null;
  if (typeof params.i === "string" && params.i) return decodeV1(params.i);
  if (params.v !== "2") return null;
  /** @param {string} k */
  const get = k => (typeof params[k] === "string" ? params[k] : undefined);
  if (Object.values(params).some(v => typeof v === "string" && v.length > 1200)) return null;
  const coachFirst = clean(get("c"), 30);
  if (!coachFirst) return null;
  const color = get("k");
  const studentFirst = clean(get("p"), 30);
  const b = get("b");
  const code = cleanCode(get("j"));
  const templateId = templateFromCode(get("t"));
  const place = /** @type {EquipPreset} */ (fromCode(PLACE_CODE, get("q"), "salle"));
  const phone = cleanPhone(get("a")), habits = habitsFromCode(get("h"));
  return {
    coach: {
      firstName: coachFirst, lastName: clean(get("n"), 30),
      color: color && /^[0-9A-Fa-f]{6}$/.test(color) ? `#${color.toUpperCase()}` : DEFAULT_ACCENT,
      word: /** @type {CoachWord} */ (fromCode(WORD_CODE, get("m"), "élève")),
      ...(phone ? { phone } : {}),
    },
    student: {
      firstName: studentFirst,
      level: /** @type {Level} */ (fromCode(LEVEL_CODE, get("l"), "complet")),
      goal: /** @type {GoalType} */ (fromCode(GOAL_CODE, get("o"), "remise_en_forme")),
      templateId,
      nutrition: /** @type {NutritionMode} */ (fromCode(NUTRITION_CODE, get("u"), "habitudes")),
      ...(place !== "salle" ? { place } : {}),
      ...(habits.length ? { habits } : {}),
    },
    ...(code ? { code } : {}),
    welcome: b === undefined ? defaultWelcome(studentFirst, templateId !== NO_TEMPLATE) : cleanWelcome(b),
  };
}

/** Format 1 : `[1, prénom coach, nom coach, couleur, mot, prénom élève, niveau, objectif, programme, code]` en base64. @param {string|undefined} raw @returns {Invite|null} */
function decodeV1(raw) {
  if (!raw || raw.length > 1200 || !/^[A-Za-z0-9_-]+$/.test(raw)) return null;
  try {
    const a = JSON.parse(fromB64url(raw));
    if (!Array.isArray(a) || a[0] !== 1 || a.length !== 10) return null;
    const [, cf, cl, color, word, sf, level, goal, tpl, code] = a;
    const coachFirst = clean(String(cf || ""), 30), studentFirst = clean(String(sf || ""), 30);
    if (!coachFirst || !studentFirst) return null;
    const lvl = LEVELS.includes(level) ? level : "complet";
    const goalOk = GOALS.some(g => g.id === goal) ? /** @type {GoalType} */ (goal) : "remise_en_forme";
    const templateId = typeof tpl === "string" && getTemplate(tpl) ? tpl : DEFAULT_TEMPLATE[/** @type {Level} */ (lvl)];
    return {
      coach: { firstName: coachFirst, lastName: clean(String(cl || ""), 30), color: isHex(color) ? color : "", word: WORDS.includes(word) ? word : "élève" },
      student: { firstName: studentFirst, level: lvl, goal: goalOk, templateId },
      code: cleanCode(code),
      welcome: "",
    };
  } catch { return null; }
}

/**
 * Monde de démo de CET appareil, au nom du coach du lien, avec l'élève invité comme élève courant (pur : `now` en
 * argument). null si l'élève n'a pas pu être ajouté. `tz` : fuseau du téléphone qui ouvre le lien (C14) : à La Réunion ou à
 * Montréal, sa journée commence à 4 h chez lui, pas à Paris.
 * @param {Invite} inv @param {number} now @param {string} [tz] @returns {World|null}
 */
export function inviteWorld(inv, now, tz) {
  const c = inv.coach, s = inv.student;
  let w = simulate({ seed: DEMO_SEED, now, coachName: `${c.firstName} ${c.lastName}`.trim(), color: c.color || undefined });
  w = E.setCoach(w, { word: c.word, phone: c.phone || null }, now);
  const id = inviteId(inv);
  const label = GOALS.find(g => g.id === s.goal)?.label || "";
  const level = LEVELS.includes(s.level) ? s.level : "complet";
  // Aucun programme (« Choisir plus tard ») : l'élève n'en a pas non plus ici, comme chez son coach.
  const templateId = s.templateId === NO_TEMPLATE ? undefined
    : s.templateId && E.templateOf(w, s.templateId) ? s.templateId : DEFAULT_TEMPLATE[level];
  w = E.addClient(w, { firstName: s.firstName, level, goal: { type: s.goal, label }, templateId, id, nutrition: s.nutrition, habits: s.habits, timezone: tz }, now);
  if (!w.clients.some(x => x.id === id)) return null;
  // Lieu d'entraînement : même programme adapté que chez le coach (exercices remplacés, matériel dans le profil).
  if (s.place && s.place !== "salle" && EQUIP_PRESETS[s.place]) w = withEquipment(w, id, equipmentOf(s.place));
  // L'élève garde le code du lien (s'il a la forme d'un code du moteur) : rouvrir ce lien sur ce téléphone le retrouve.
  const code = inv.code || "";
  if (/^[A-Z2-9]{6}$/.test(code) && !w.clients.some(x => x.id !== id && x.invite && x.invite.code === code)) {
    w = { ...w, clients: w.clients.map(x => (x.id === id && x.invite ? { ...x, invite: { ...x.invite, code } } : x)) };
  }
  if (inv.welcome) w = withWelcome(w, id, inv.welcome);
  return { ...w, me: { clientId: id } };
}

/**
 * Installe sur CET appareil une démo au nom du coach du lien, avec l'élève invité comme élève courant.
 * @param {Invite} inv @param {number} [now] @returns {Promise<boolean>}
 */
export async function openInvite(inv, now = Date.now()) {
  const c = inv.coach;
  const w = inviteWorld(inv, now, phoneTz());
  if (!w) return false;
  // L'espace ouvert d'abord : s'il garde des changements non écrits (stockage plein), rien n'est touché ici.
  await store.leaveFor("demo");
  saveDemoProfile({ firstName: c.firstName, lastName: c.lastName, color: c.color, ...(c.phone ? { phone: c.phone } : {}) });
  await clearBlobs("demo");
  await store.init({ ...w, appVersion: VERSION });
  // Invitation neuve : l'accueil repart de zéro (un brouillon d'avant, même pour ce lien, appartenait à l'app effacée).
  clearJoinDraft();
  return true;
}

/** Même texte, sans tenir compte des majuscules ni des espaces autour. @param {unknown} a @param {unknown} b */
const sameText = (a, b) => String(a || "").trim().toLocaleLowerCase("fr") === String(b || "").trim().toLocaleLowerCase("fr");

/**
 * Ce que fait un lien d'invitation sur ce navigateur (pur), selon la démo qui s'y trouve déjà (`demo` ; null : aucune).
 * `here` : elle contient déjà l'élève de cette invitation, soit l'élève qui porte ce code (lien créé ici), soit l'élève
 * que ce lien a fabriqué (lien déjà ouvert ici : même identifiant, voir `inviteId`) ; `ask` : c'est une autre démo, à
 * ne pas remplacer sans demander ; `new` : aucune démo, celle du lien s'installe.
 * @param {Invite} inv @param {World|null} demo
 * @returns {{ kind: 'here', clientId: string } | { kind: 'ask' } | { kind: 'new' }}
 */
export function inviteTarget(inv, demo) {
  if (!demo) return { kind: "new" };
  const list = (Array.isArray(demo.clients) ? demo.clients : []).filter(x => !!x && typeof x.id === "string");
  const code = cleanCode(inv.code);
  const byCode = code ? list.find(x => x.invite && x.invite.code === code) : null;
  if (byCode) return { kind: "here", clientId: byCode.id };
  const id = inviteId(inv);
  if (list.some(x => x.id === id)) return { kind: "here", clientId: id };
  // Démo fabriquée sur cet appareil par un lien sans code, avant `inviteId` (« inv-lien » pour tous) : c'est la même
  // invitation si le coach est le même et le prénom aussi (quand le lien en donne un).
  const legacy = code ? null : list.find(x => x.id === LEGACY_ID);
  const coach = demo.coach;
  const sameCoach = !!coach && sameText(`${coach.firstName || ""} ${coach.lastName || ""}`, `${inv.coach.firstName} ${inv.coach.lastName}`);
  if (legacy && sameCoach && (!inv.student.firstName || sameText(legacy.firstName, inv.student.firstName))) return { kind: "here", clientId: legacy.id };
  return { kind: "ask" };
}

/**
 * L'app ouverte est-elle celle d'un élève arrivé sur CE téléphone par un lien (élève courant `inv-…`, monde fabriqué
 * par `inviteWorld`) ? Le menu de la démo y reste simple (ED-16). @param {World|null|undefined} w
 */
export const isLinkApp = w => !!(w && w.me && typeof w.me.clientId === "string" && w.me.clientId.startsWith("inv-"));

/**
 * Où « Garder ma démo » ramène : l'app de l'élève si cette démo vient d'un lien ouvert ici (élève `inv-…`), sinon
 * l'espace coach. @param {World|null} demo
 */
export const keepPath = demo => (isLinkApp(demo) ? "/eleve" : "/coach");

/**
 * L'invitation d'où vient l'app de cet élève (pur), pour la rouvrir de zéro sur ce téléphone (« Effacer et recommencer »,
 * ED-17) : même coach, même prénom proposé, niveau, objectif, programme de départ, repas, lieu, habitudes et mot de bienvenue, et
 * même code, pour que le lien du coach, rouvert plus tard, retrouve cette app (même `inviteId`). Jamais une autre
 * élève. null si l'app n'est pas celle d'un élève arrivé par un lien.
 * @param {World|null|undefined} w @returns {Invite|null}
 */
export function inviteOf(w) {
  if (!w || !isLinkApp(w) || !w.coach) return null;
  const c = w.clients.find(x => x && x.id === w.me.clientId);
  if (!c) return null;
  const coach = w.coach;
  const program = c.programId ? w.programs.find(p => p.id === c.programId) : null;
  const place = presetOf(c.equipment);
  const welcome = storedWelcome(c);
  /** @type {Invite} */
  const base = {
    coach: { firstName: clean(coach.firstName, 30), lastName: clean(coach.lastName, 30), color: isHex(coach.brand && coach.brand.color) ? coach.brand.color : DEFAULT_ACCENT, word: WORDS.includes(coach.word) ? coach.word : "élève", ...(ownPhone(coach) ? { phone: /** @type {string} */ (ownPhone(coach)) } : {}) },
    student: {
      firstName: clean(c.provisionalName ? "" : c.firstName, 30),
      level: LEVELS.includes(c.level) ? c.level : "complet",
      goal: c.goal && GOALS.some(g => g.id === c.goal.type) ? c.goal.type : "remise_en_forme",
      templateId: !program ? NO_TEMPLATE : program.templateId || "",
      ...(typeof c.nutrition === "string" && NUTRITION_MODES.includes(c.nutrition) ? { nutrition: c.nutrition } : {}),
      ...(place && place !== "salle" ? { place } : {}),
      ...(E.habitsOf(c).length ? { habits: E.habitsOf(c) } : {}),
    },
    ...(welcome !== undefined ? { welcome } : {}),
  };
  // Le code du lien : celui que l'élève garde (forme du moteur), sinon celui que dit son identifiant.
  const fromId = /^inv-([a-z0-9]{4,12})$/.exec(c.id);
  const codes = [c.invite && c.invite.code, fromId && fromId[1].toUpperCase()].filter(x => typeof x === "string" && cleanCode(x));
  for (const code of codes) if (inviteId({ ...base, code: /** @type {string} */ (code) }) === c.id) return { ...base, code: /** @type {string} */ (code) };
  return base;
}

/**
 * @typedef {{ demo: () => Promise<World|null>, show: (clientId: string) => Promise<boolean>,
 *   install: (inv: Invite) => Promise<boolean> }} LandingIO
 */
/** Ce que `landInvite` touche dans le navigateur (remplacé dans les tests). @type {LandingIO} */
const BROWSER = {
  // La démo chargée dans cet onglet (plus fraîche que celle rangée), sinon celle rangée sur l'appareil.
  async demo() {
    if (store.has() && store.ns === "demo") return store.get();
    const raw = await idbGet("worlds", "demo");
    return raw ? repair(raw, "demo") : null;
  },
  // Même monde : l'app élève passe sur cet élève (comme pickStudent, demo-bar.js).
  async show(clientId) {
    if (!(store.has() && store.ns === "demo") && !(await store.load("demo"))) return false;
    if (!store.get().clients.some(c => c.id === clientId)) return false;
    store.update("Changer d'élève", w => (w.me.clientId === clientId ? w : { ...w, me: { clientId } }), { undoable: false });
    return true;
  },
  install: inv => openInvite(inv),
};

/**
 * Ouvre un lien d'invitation sur ce navigateur (cas de `inviteTarget`). `open` : l'app élève est prête (#/eleve) ;
 * `ask` : rien n'a été touché, la personne choisit (`keep` : où « Garder ma démo » ramène).
 * @param {Invite} inv @param {LandingIO} [io]
 * @returns {Promise<{ kind: 'open' } | { kind: 'ask', keep: string } | { kind: 'error' }>}
 */
export async function landInvite(inv, io = BROWSER) {
  const demo = await io.demo();
  const t = inviteTarget(inv, demo);
  if (t.kind === "ask") return { kind: "ask", keep: keepPath(demo) };
  const ok = t.kind === "here" ? await io.show(t.clientId) : await io.install(inv);
  return ok ? { kind: "open" } : { kind: "error" };
}

/** @type {Record<string, string>} */
const A_WORD = { "élève": "d'un élève", client: "d'un client", "athlète": "d'un athlète" };
/** @type {Record<string, string>} */
const THE_WORD = { "élève": "de l'élève", client: "du client", "athlète": "de l'athlète" };
/**
 * Textes de la question posée quand une autre démo existe ici. @param {Invite} inv
 * @returns {{ title: string, text: string, open: string }}
 */
export function replaceTexts(inv) {
  const c = inv.coach, first = clean(inv.student.firstName, 30);
  const whose = first ? deNom(first) : `${A_WORD[c.word] || A_WORD["élève"]} ${deNom(c.firstName)}`;
  return {
    title: `Invitation ${deNom(`${c.firstName} ${c.lastName}`.trim())}`,
    text: `Ce lien ouvre l'app ${whose} sur ce navigateur et remplace la démo en cours.`,
    open: `Ouvrir l'app ${first ? deNom(first) : THE_WORD[c.word] || THE_WORD["élève"]}`,
  };
}

/** Changements de l'espace ouvert pas encore écrits (store.js `settle`). @param {unknown} e */
const unsavedError = e => e instanceof Error && e.name === "UnsavedChanges";

/** Page d'arrivée d'un lien d'invitation (#/rejoindre?v=2&… ou #/rejoindre?i=…). */
export function InviteLanding() {
  const nav = useNav();
  const [state, setState] = useState(/** @type {'loading'|'bad'|'error'|'ask'|'unsaved'} */ ("loading"));
  const [ask, setAsk] = useState(/** @type {{ inv: Invite, keep: string }|null} */ (null));
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const inv = decodeInvite(nav.params);
    if (!inv) { setState("bad"); return; }
    let alive = true;
    landInvite(inv)
      .then(async r => {
        // L'app de l'élève se télécharge encore : le mot d'accueil reste jusqu'à ce qu'elle soit là.
        if (r.kind === "open") await ready("eleve");
        if (!alive) return;
        if (r.kind === "open") nav.go("/eleve", { replace: true });
        else if (r.kind === "ask") { setAsk({ inv, keep: r.keep }); setState("ask"); }
        else setState("error");
      })
      .catch(e => { logError("invitation", e); if (alive) setState(unsavedError(e) ? "unsaved" : "error"); });
    return () => { alive = false; };
  }, []);
  if (state === "loading") return html`<${InviteHello} />`;
  if (state === "ask" && ask) {
    const t = replaceTexts(ask.inv);
    const replace = async () => {
      if (busy) return;
      setBusy(true);
      try {
        if (await openInvite(ask.inv)) { nav.go("/eleve", { replace: true }); return; }
      } catch (e) { logError("invitation", e); if (unsavedError(e)) { setBusy(false); setState("unsaved"); return; } }
      setBusy(false);
      setState("error");
    };
    return html`<div class="scroll"><div class="page top-safe cc-land">
      <div class="cc-land-box">
        <div class="cc-land-ico" aria-hidden="true"><${Icon} name="smartphone" /></div>
        <h1 class="h2">${t.title}</h1>
        <p class="cc-land-text">${t.text}</p>
        <div class="cc-land-actions">
          <${Button} kind="primary" size="l" block loading=${busy} onClick=${replace}>${t.open}<//>
          <${Button} kind="secondary" size="l" block disabled=${busy} onClick=${() => nav.go(ask.keep, { replace: true })}>Garder ma démo<//>
        </div>
      </div>
    </div></div>`;
  }
  if (state === "unsaved") {
    return html`<div class="scroll"><div class="page top-safe">
      <${Empty} icon="triangle-alert" title="Tes derniers changements ne sont pas encore enregistrés"
        text="Le stockage de ce téléphone est plein ou ne répond pas : l'invitation attend, pour ne rien perdre. Libère de la place, puis rouvre le lien."
        action=${html`<${Button} kind="primary" onClick=${() => nav.go("/", { replace: true })}>Aller à l'accueil<//>`} />
    </div></div>`;
  }
  // Le vrai lien d'un coach, coupé en route (copié à moitié, message tronqué) : le geste qui le répare d'abord.
  const cut = state === "bad" && !!nav.params.k && !nav.params.v && !nav.params.i, by = clean(nav.params.de || "", 30) || "ton coach";
  return html`<div class="scroll"><div class="page top-safe">
    <${Empty} icon="triangle-alert" title=${cut ? "Il manque un bout du lien" : state === "bad" ? "Lien d'invitation illisible" : "L'invitation n'a pas pu s'ouvrir"}
      text=${cut ? `Retourne dans le message reçu et touche le lien. Toujours rien ? Demande à ${by} de te le renvoyer.` : "Demande à ton coach de te renvoyer le lien, ou ouvre la démo depuis l'accueil."}
      action=${html`<${Button} kind="primary" onClick=${() => nav.go("/", { replace: true })}>Aller à l'accueil<//>`} />
  </div></div>`;
}
