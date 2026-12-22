// @ts-check
/* Les deux espaces de données : la démo (coach et élèves fictifs, au nom choisi ; neuve chaque jour tant qu'on n'y a
   rien changé, gardée sinon, avec le choix d'en repartir) et le mode solo (données réelles de l'utilisateur, sur son
   appareil). Un seul monde est chargé à la fois dans le store. */
import { html, useEffect, useRef, useState } from "../../lib/html.js";
import { store, logError, useWorld, clearBlobs, repair } from "../../lib/store.js";
import { idbGet, idbKeys, idbSet, idbReadWorld, isUnavailable } from "../../lib/idb.js";
import { DEMO_SEED, DEFAULT_TZ, LS_PREFIX, VERSION } from "../../config.js";
import { dayKey, fmtLong } from "../../lib/dates.js";
import { clean } from "../../lib/format.js";
import { cleanPhone } from "../../lib/phone.js";
import { useNav } from "../../lib/nav.js";
import { simulate } from "../../demo/simulate.js";
import { applyAccent, isHex } from "../../ui/theme.js";
import { Button } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useConfirm, useToast } from "../../ui/screen.js";
import { WorldSync } from "./world-sync.js";
import { coachOnDevice as onDevice } from "../../engine/reach.js";
import { joinSolo, soloSessions } from "../../engine/solo-merge.js";

/** @typedef {import("../../lib/types.js").World} World */
/** `phone` : son numéro, s'il l'a donné (jamais celui de Léa). @typedef {{ firstName: string, lastName: string, color: string, phone?: string }} DemoProfile */

const PROFILE_KEY = `${LS_PREFIX}demo-profile`;
const SOLO_ACCENT_KEY = `${LS_PREFIX}solo-accent`;
const LAST_SPACE_KEY = `${LS_PREFIX}last-space`;
/** Espaces dont on retient le dernier ouvert (reprise à la réouverture de l'app, ED-02). */
const SPACES = ["coach", "eleve", "solo", "presentation"];

/** Retient le dernier espace ouvert sur cet appareil. @param {string} seg */
export function rememberSpace(seg) {
  if (!SPACES.includes(seg)) return;
  try { if (localStorage.getItem(LAST_SPACE_KEY) !== seg) localStorage.setItem(LAST_SPACE_KEY, seg); } catch { /* rien */ }
}
/** Dernier espace ouvert sur cet appareil (« » si aucun). @returns {string} */
export function lastSpace() {
  try { const v = localStorage.getItem(LAST_SPACE_KEY) || ""; return SPACES.includes(v) ? v : ""; } catch { return ""; }
}

/** Nom, couleur et numéro choisis pour la démo (ou null : Léa Martin). @returns {DemoProfile|null} */
export function demoProfile() {
  try {
    const v = JSON.parse(localStorage.getItem(PROFILE_KEY) || "null");
    if (v && typeof v === "object" && typeof v.firstName === "string" && v.firstName.trim()) {
      const phone = cleanPhone(v.phone);
      return { firstName: clean(v.firstName, 30), lastName: clean(v.lastName || "", 30), color: isHex(v.color) ? v.color : "", ...(phone ? { phone } : {}) };
    }
  } catch { /* valeur illisible : on l'ignore */ }
  return null;
}
/** @param {DemoProfile|null} p */
export function saveDemoProfile(p) {
  try { if (p) localStorage.setItem(PROFILE_KEY, JSON.stringify(p)); else localStorage.removeItem(PROFILE_KEY); } catch { /* rien */ }
}
export function soloAccent() { try { const c = localStorage.getItem(SOLO_ACCENT_KEY); return isHex(c) ? /** @type {string} */ (c) : ""; } catch { return ""; } }
/** @param {string} c */
export function saveSoloAccent(c) { try { if (isHex(c)) localStorage.setItem(SOLO_ACCENT_KEY, c); } catch { /* rien */ } }
/** Oublie la couleur choisie en solo. */
export function clearSoloAccent() { try { localStorage.removeItem(SOLO_ACCENT_KEY); } catch { /* rien */ } }
/** Efface tout le mode solo de cet appareil : monde, fichiers (vocaux, photos) et couleur. */
export async function wipeSolo() {
  await store.wipe("solo");
  clearSoloAccent();
}

/**
 * Espaces rangés sur cet appareil (« demo », « solo »). Navigateur qui n'enregistre rien (navigation privée :
 * `isUnavailable`) : aucun, rien ne peut y être caché. Rejette si le stockage n'a pas répondu : ce n'est PAS une absence,
 * l'appelant ne crée ni n'efface rien à la place (il le dit et propose de réessayer).
 * @returns {Promise<string[]>}
 */
export async function storedSpaces() {
  try {
    return (/** @type {any[]} */ (await idbKeys("worlds")) || []).filter(k => typeof k === "string");
  } catch (e) {
    if (isUnavailable(e)) return [];
    throw e;
  }
}
/**
 * Élève arrivé par un lien sur CET appareil (monde `inv-…`) : son prénom et celui de son coach, pour que l'accueil le
 * ramène dans son app (ED-02). null sinon, et aussi si le stockage ne répond pas (l'accueil reste alors tel quel).
 * @returns {Promise<{ student: string, coach: string }|null>}
 */
export async function linkStudent() {
  try {
    const r = await idbReadWorld("demo");
    const w = /** @type {World|undefined} */ (r && r.world);
    if (!w || !linkWorld(w)) return null;
    const id = w.me && typeof w.me.clientId === "string" ? w.me.clientId : "";
    const c = w.clients.find(x => x && x.id === id) || w.clients.find(x => x && typeof x.id === "string" && x.id.startsWith("inv-"));
    return { student: clean(c && c.firstName || "", 30), coach: clean(w.coach && w.coach.firstName || "", 30) };
  } catch (e) {
    if (!isUnavailable(e)) logError("accueil-lien", e);
    return null;
  }
}
/** Une démo existe-t-elle déjà sur cet appareil ? Rejette si le stockage n'a pas répondu (`storedSpaces`). */
export async function hasDemo() { return (await storedSpaces()).includes("demo"); }
/** Le suivi ouvert est-il celui de la personne qui tient ce téléphone (arrivée par un lien), et pas un élève fictif de la démo ? @param {World|null|undefined} w */
export const ownFollowUp = w => !!w && w.ns === "demo" && typeof w.me?.clientId === "string" && w.me.clientId.startsWith("inv-");
/**
 * Espace solo né de la démo (« Arrêter mon suivi » essayé avec Julie) : ses séances sont fictives, on ne les fait jamais passer pour
 * de vraies (E5-04). Celui d'une personne a l'élève « moi » (son accueil), ou « inv-… » (après un suivi). @param {World|null|undefined} w
 */
export function isTrialSolo(w) {
  const id = w && w.ns === "solo" ? w.me?.clientId || w.clients[0]?.id || "" : "";
  return !!id && id !== "moi" && !id.startsWith("inv-");
}
/** Espace solo rangé ici. `trial` : un essai né de la démo ; `sessions` : séances de son historique. @typedef {{ trial: boolean, sessions: number }} SoloKept */
/** @param {any} raw @returns {World|null} */
const soloOf = raw => { const w = raw ? repair(raw, "solo") : null; return w && w.clients.length ? w : null; };
/**
 * L'espace solo rangé sur cet appareil (null : aucun). Rejette si le stockage n'a pas répondu (`storedSpaces`).
 * @returns {Promise<SoloKept|null>}
 */
export async function soloSpace() {
  try {
    const w = soloOf((await idbReadWorld("solo")).world);
    return w ? { trial: isTrialSolo(w), sessions: soloSessions(w) } : null;
  } catch (e) {
    if (isUnavailable(e)) return null;
    throw e;
  }
}

/**
 * Fichiers (photos de progrès…) cités par les journées d'un monde. Pur.
 * @param {World} w @returns {string[]}
 */
export function blobIdsOf(w) {
  /** @type {Set<string>} */
  const ids = new Set();
  /** @param {unknown} v @param {number} depth */
  const walk = (v, depth) => {
    if (!v || typeof v !== "object" || depth > 6) return;
    if (Array.isArray(v)) { for (const x of v) walk(x, depth + 1); return; }
    for (const [k, x] of Object.entries(v)) {
      if (k === "blobId" && typeof x === "string" && x) ids.add(x);
      else walk(x, depth + 1);
    }
  };
  walk(w && w.days, 0);
  return [...ids];
}

/**
 * Range sur cet appareil l'espace solo d'un élève qui continue sans coach (K2), SANS le charger : l'espace courant
 * (la démo, partagée avec l'espace coach en mode présentation) ne bouge pas ; #/solo le chargera. Les photos de l'élève sont
 * recopiées depuis l'espace d'origine. Un espace solo déjà là n'est jamais effacé (E5-04) :
 * - « reuni » : ce que la personne avait noté sans coach et son suivi ne font plus qu'un (`joinSolo`) ;
 * - « garde » : un élève fictif de la démo ne touche pas au vrai espace de quelqu'un ; rien n'est rangé ;
 * - « pret » : il n'y en avait pas, ou c'était un essai né de la démo, qui laisse la place.
 * @param {World} solo monde solo (`E.soloWorldFrom`) @param {'demo'|'solo'} [from] espace d'origine @param {number} [now]
 * @returns {Promise<'pret'|'reuni'|'garde'|''>} « » si rien n'a pu être rangé
 */
export async function saveSoloFrom(solo, from = store.ns, now = Date.now()) {
  if (!solo || solo.ns !== "solo" || from === "solo") return "";
  await store.flush();
  let cleared = false;
  for (let i = 0; i < 4; i++) {
    const r = await idbReadWorld("solo"), before = soloOf(r.world), mine = !!before && !isTrialSolo(before);
    if (mine && isTrialSolo(solo)) return "garde";
    if (r.world && !mine && !cleared) { await store.wipe("solo"); cleared = true; continue; } // l'essai et ses fichiers
    for (const id of blobIdsOf(solo)) {
      // Même clé que putBlob (lib/store.js) : « <espace>:<id> ».
      try { const b = await idbGet("blobs", `${from}:${id}`); if (b) await idbSet("blobs", `solo:${id}`, b); } catch (e) { logError("solo-fichiers", e); }
    }
    if (await store.put("solo", { ...(mine ? joinSolo(before, solo, now) : solo), appVersion: VERSION }, r.rev)) return mine ? "reuni" : "pret";
  }
  throw new Error("l'espace solo est écrit par un autre onglet");
}

/**
 * La démo n'a pas pu être fabriquée (simulation ou réparation du monde en échec) : rien n'a été écrit ni effacé, et le
 * stockage n'y est pour rien (`spaceFailure` le dit autrement). `cause` garde l'erreur d'origine.
 */
export class DemoBuildError extends Error {
  /** @param {unknown} cause */
  constructor(cause) {
    // La cause dans le message : le journal local (exporté pour l'aide) dit ce qui a cassé.
    const why = cause instanceof Error ? `${cause.name} : ${cause.message}` : String(cause);
    super(`la démo n'a pas pu être fabriquée (${why.slice(0, 200)})`, { cause });
    this.name = "DemoBuildError";
  }
}

/** Le coach de la démo, pour `simulate` : nom, couleur et numéro du profil gardé (sans profil : Léa Martin). */
export function coachOptions() {
  const p = demoProfile();
  return { coachName: p ? `${p.firstName} ${p.lastName}`.trim() : undefined, color: p?.color || undefined, coachPhone: p?.phone };
}

/**
 * Fabrique le monde d'une démo neuve et son empreinte de départ, sans rien écrire. Rejette avec `DemoBuildError`.
 * @param {number} now @param {typeof simulate} [build] fabrique du monde (un test en passe une qui échoue)
 * @returns {{ world: World, base: DemoBase }}
 */
export function buildDemo(now, build = simulate) {
  try {
    let w = build({ seed: DEMO_SEED, now, ...coachOptions() });
    if (!w.me?.clientId && w.clients.length) w = { ...w, me: { clientId: (w.clients.find(c => /julie/i.test(c.firstName)) || w.clients[0]).id } };
    // Le monde tel que le store le gardera (réparé), et son empreinte AVANT qu'on puisse y toucher.
    const world = repair({ ...w, appVersion: VERSION }, "demo");
    return { world, base: { createdAt: world.createdAt, print: demoPrint(world), money: moneyPrint(world) } };
  } catch (e) {
    throw new DemoBuildError(e);
  }
}

/**
 * Fabrique une démo neuve pour aujourd'hui et l'installe (avec son empreinte de départ, `demoPrint`). Si la fabrication
 * échoue (`DemoBuildError`), rien n'est touché : ni l'empreinte, ni les fichiers, ni le monde rangé.
 * @param {number} [now] @param {typeof simulate} [build]
 */
export async function makeDemo(now = Date.now(), build = simulate) {
  const { world, base } = buildDemo(now, build);
  saveDemoBase(base);
  await clearBlobs("demo"); // les vocaux et photos de l'ancienne démo ne servent plus
  await store.init(world);
}

/* ---------- Démo gardée ou régénérée ---------- */

const BASE_KEY = `${LS_PREFIX}demo-base`;
const ASKED_KEY = `${LS_PREFIX}demo-asked`;

/** @typedef {{ createdAt: number, print: string, money?: string }} DemoBase empreinte de la démo à sa création ; `money` : les
 * échéances et les paiements que le moteur demande seul, suivis au fil des jours (`followDemo`) */

/** Empreinte de la démo à sa création (ou null). @returns {DemoBase|null} */
export function demoBase() {
  try {
    const v = JSON.parse(localStorage.getItem(BASE_KEY) || "null");
    return v && typeof v === "object" && typeof v.createdAt === "number" && typeof v.print === "string" ? { createdAt: v.createdAt, print: v.print, ...(typeof v.money === "string" ? { money: v.money } : {}) } : null;
  } catch { return null; }
}
/** @param {DemoBase} b */
function saveDemoBase(b) { try { localStorage.setItem(BASE_KEY, JSON.stringify(b)); } catch { /* sans stockage : la démo sera gardée */ } }
/** Jour où « Ta démo date du … » a déjà été proposé (ou null). */
function askedDay() { try { return localStorage.getItem(ASKED_KEY); } catch { return null; } }
/** @param {number} now */
function markAsked(now) { try { localStorage.setItem(ASKED_KEY, dayKey(now, DEFAULT_TZ)); } catch { /* rien */ } }

/** Empreinte courte d'un texte (cyrb53, 53 bits). @param {string} s */
function hash53(s) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/**
 * Empreinte de ce qu'une personne a pu changer dans la démo : coach, élèves (invitations, arrivées, profils), programmes,
 * journées (séances notées, forme, repas, alertes), messages, file du coach, assistant, bilans remplis, validés ou archivés,
 * décisions d'origine. Sans ce qui bouge tout seul : élève affiché (`me`), état du direct (`live` ; ses séances et
 * messages, eux, comptent), messages lus (`seenAt`), fiche ouverte par le coach (`lastCoachView`), bilans préparés et
 * décisions prises par le moteur après la création (le lendemain, par exemple), facturation qui avance avec le temps
 * (`syncBilling` : prochaine échéance, mensualités « en attente » qu'il crée), propositions encore sans réponse, que le
 * moteur retire ou refait quand elles ne sont plus vraies (`pruneProposals`, C09) ; approuvée ou refusée, elle compte. Pur.
 * @param {World} w @param {boolean} [pending] avec les propositions sans réponse (empreinte des versions d'avant)
 * @returns {string}
 */
export function demoPrint(w, pending = false) {
  const t0 = w.createdAt;
  const clients = (w.clients || []).map(c => billingPrint(c && c.consent && c.consent.lastCoachView ? { ...c, consent: { ...c.consent, lastCoachView: null } } : c));
  const messages = (w.messages || []).map(m => (m && m.seenAt ? { ...m, seenAt: null } : m));
  const checkins = (w.checkins || []).filter(c => c && (c.submittedAt || c.validatedAt || c.archivedAt || c.reply || c.answers));
  const decisions = (w.decisions || []).filter(d => d && !(d.at > t0) && (pending || d.status !== "proposee")).map(d => [d.id, d.status]);
  return hash53(JSON.stringify([w.coach, clients, w.programs, w.days, messages, w.cards, w.assistant || {}, checkins, decisions]));
}

/**
 * Facturation d'un élève sans ce que le moteur y fait tout seul au fil des jours (`syncBilling`) : l'échéance qui avance
 * (`nextDue`, `dueDay`) et les paiements « en attente » qu'il crée (id `pay_<élève>_<échéance>`). Payé, relancé ou
 * changé par le coach, le paiement compte (statut, ou fil et file). @param {any} c
 */
function billingPrint(c) {
  const b = c && c.billing;
  if (!b || typeof b !== "object") return c;
  const { nextDue, dueDay, ...rest } = b;
  const payments = Array.isArray(b.payments) ? b.payments.filter((/** @type {any} */ p) => !(p && p.status === "en_attente" && p.id === `pay_${c.id}_${p.date}`)) : b.payments;
  return { ...c, billing: { ...rest, payments } };
}

/**
 * Ce que `billingPrint` laisse de côté : la prochaine échéance de chaque élève, et les paiements « en attente » demandés par
 * le moteur. Supprimer l'un d'eux, corriger son montant ou son libellé, déplacer l'échéance : des gestes du coach, que rien
 * d'autre ne garde (VC-01). @param {World} w @returns {string}
 */
export function moneyPrint(w) {
  return hash53(JSON.stringify((w.clients || []).map(c => {
    const b = c && c.billing;
    if (!b || typeof b !== "object") return [c && c.id];
    const asked = (Array.isArray(b.payments) ? b.payments : []).filter(p => p && p.status === "en_attente" && p.id === `pay_${c.id}_${p.date}`);
    return [c.id, b.nextDue || "", b.dueDay || 0, asked];
  })));
}

/**
 * Le moteur vient de faire avancer la démo tout seul (WorldSync : une échéance atteinte, un paiement demandé) : l'empreinte
 * de l'argent le suit, si personne n'y avait touché. Un geste du coach, lui, ne la fait jamais avancer.
 * @param {World|null|undefined} before @param {World|null|undefined} after
 */
export function followDemo(before, after) {
  if (!before || !after || before === after) return;
  const base = demoBase();
  if (!base || typeof base.money !== "string" || base.createdAt !== after.createdAt || moneyPrint(before) !== base.money) return;
  const money = moneyPrint(after);
  if (money !== base.money) saveDemoBase({ ...base, money });
}

/**
 * Monde d'un élève arrivé par un lien sur CET appareil (élève `inv-…`, monde fabriqué par invite-link.js), même si le
 * menu de démo affiche un autre élève : c'est son app, jamais remplacée sans lui. La démo du coach n'a pas d'`inv-…`
 * (ses invités ont des identifiants `cli_…`).
 * @param {World} w
 */
function linkWorld(w) {
  return !!w && Array.isArray(w.clients) && w.clients.some(c => c && typeof c.id === "string" && c.id.startsWith("inv-"));
}

/**
 * La démo a-t-elle été changée depuis sa création ? Empreinte de départ inconnue (démo d'une version précédente,
 * stockage effacé) : oui, par prudence (rien ne se perd sans le dire).
 * @param {World} w @param {DemoBase|null|undefined} base
 */
export function demoTouched(w, base) {
  if (!base || base.createdAt !== w.createdAt || typeof base.print !== "string") return true;
  if (typeof base.money === "string" && moneyPrint(w) !== base.money) return true;
  return demoPrint(w) !== base.print && demoPrint(w, true) !== base.print;
}

/**
 * Garder la démo enregistrée, à l'ouverture ?
 * - monde d'un élève arrivé par un lien (son app) : toujours, même avant la fin de son accueil ;
 * - démo du coach du jour, dans la même version de l'app : oui ;
 * - démo d'un autre jour (ou d'une autre version) intacte : non, une démo neuve aux dates du jour ;
 * - démo modifiée (invitation, arrivée, programme, message, séance notée…) : oui, telle quelle (`askDemo` propose une
 *   fois par jour de repartir d'une démo du jour).
 * @param {World|null|undefined} w @param {number} now @param {string} version @param {DemoBase|null} [base]
 */
export function keepsDemo(w, now, version, base = null) {
  if (!w || !Array.isArray(w.clients) || !w.clients.length) return false;
  if (linkWorld(w)) return true;
  if (dayKey(w.createdAt, DEFAULT_TZ) === dayKey(now, DEFAULT_TZ) && w.appVersion === version) return true;
  return demoTouched(w, base);
}

/**
 * Proposer « Ta démo date du … » ? Pour une démo du coach d'un autre jour (gardée parce que modifiée), une fois par jour ;
 * jamais dans l'app d'un élève arrivé par un lien.
 * @param {World|null|undefined} w @param {number} now @param {string|null} asked jour où le choix a déjà été proposé
 */
export function askDemo(w, now, asked) {
  if (!w || w.ns !== "demo" || !Array.isArray(w.clients) || !w.clients.length || linkWorld(w)) return false;
  const today = dayKey(now, DEFAULT_TZ);
  return dayKey(w.createdAt, DEFAULT_TZ) !== today && asked !== today;
}

/**
 * « Ta démo date du samedi 19 décembre. » [Repartir d'une démo du jour] (après confirmation) / [Garder mes changements].
 * Une fois par jour, sans rien bloquer : on peut l'ignorer et continuer. À placer dans l'écran, sous la barre de démo.
 * @param {{ where: 'coach'|'eleve' }} props
 */
export function DemoAge({ where }) {
  const w = useWorld();
  const nav = useNav();
  const confirm = useConfirm();
  const toast = useToast();
  // `touched` : démo changée (le cas courant). Intacte, c'est que la démo du jour n'a pas pu se préparer (`openDemo`),
  // ou que l'onglet est resté ouvert depuis la veille : rien à perdre, on ne parle pas de « changements ».
  const [age] = useState(() => (askDemo(w, Date.now(), askedDay()) ? { day: dayKey(w.createdAt, DEFAULT_TZ), touched: demoTouched(w, demoBase()) } : null));
  const [open, setOpen] = useState(!!age);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (age) markAsked(Date.now()); }, []);
  if (!open || !age || dayKey(w.createdAt, DEFAULT_TZ) !== age.day) return null; // refaite entre-temps : plus rien à proposer
  const restart = async () => {
    const ok = await confirm({
      title: "Repartir d'une démo du jour ?",
      text: age.touched
        ? "La démo revient à son état de départ, aux dates d'aujourd'hui : tes changements sont effacés (invitations, messages, séances notées…). Le nom et la couleur restent."
        : "La démo revient à son état de départ, aux dates d'aujourd'hui. Le nom et la couleur restent.",
      confirmLabel: "Repartir", danger: age.touched,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await makeDemo();
      setOpen(false);
      toast("Démo du jour prête.", { tone: "ok" });
      nav.go(where === "eleve" ? "/eleve" : "/coach", { replace: true });
    } catch (e) {
      logError("demo-du-jour", e);
      toast(e instanceof DemoBuildError ? "La démo du jour n'a pas pu se préparer. Rien n'a changé : réessaie dans un instant." : "La démo n'a pas pu être recréée. Réessaie.", { tone: "danger" });
    }
    setBusy(false);
  };
  return html`<div class="sb-demo-age" role="region" aria-label="Date de la démo">
    <p class="sb-demo-age-t"><${Icon} name="calendar" /><span>Ta démo date du ${fmtLong(age.day)}.</span></p>
    <div class="sb-demo-age-acts">
      <${Button} kind="secondary" size="s" loading=${busy} onClick=${restart}>Repartir d'une démo du jour<//>
      <${Button} kind="ghost" size="s" disabled=${busy} onClick=${() => setOpen(false)}>${age.touched ? "Garder mes changements" : "Garder cette démo"}<//>
    </div>
  </div>`;
}

/**
 * L'espace du coach vit-il dans ce même monde, sur cet appareil ? Oui dans la démo (Julie, ou un lien d'invitation
 * ouvert là où il a été créé) : effacer l'espace élève efface aussi celui du coach. Non sur le téléphone d'un élève
 * invité (`inv-…`, monde fabriqué par invite-link.js) : le coach garde son dossier sur son propre appareil.
 * @param {World|null|undefined} w
 */
export const coachOnDevice = onDevice;

/**
 * Charge la démo ; la régénère seulement si elle date d'un autre jour (ou d'une autre version de l'app) SANS avoir été
 * changée (`keepsDemo`). L'app d'un élève arrivé par un lien n'est jamais régénérée. Si la démo du jour ne se prépare
 * pas (`DemoBuildError`), celle d'un autre jour reste ouverte ; sans elle, l'erreur remonte à `Space` (`spaceFailure`).
 */
export async function openDemo() {
  if (store.has() && store.ns === "demo") return true;
  const ok = await store.load("demo");
  if (ok && keepsDemo(store.get(), Date.now(), VERSION, demoBase())) return true;
  try {
    await makeDemo();
  } catch (e) {
    // La démo du jour n'a pas pu se préparer, mais celle d'un autre jour est là, intacte : on l'ouvre plutôt qu'un écran
    // d'erreur (« Ta démo date du … » le dit, et propose de réessayer).
    if (ok && e instanceof DemoBuildError && store.has() && store.ns === "demo") { logError("demo-du-jour", e); return true; }
    throw e;
  }
  return true;
}
/** Charge l'espace solo ; false s'il n'existe pas encore. */
export async function openSolo() {
  if (store.has() && store.ns === "solo") return true;
  return store.load("solo");
}

/**
 * Porte « Je m'entraîne sans coach ». Un espace d'essai né de la démo (`isTrialSolo`) n'est à personne : on le dit, il s'efface, et
 * l'accueil s'ouvre pour de vrai. Un vrai espace s'ouvre tel quel. Rejette si l'effacement échoue (rien n'est parti).
 * @param {(o: { title: string, text: string, confirmLabel: string, cancelLabel: string }) => Promise<boolean>} confirm
 * @returns {Promise<boolean>} false : la personne reste où elle est
 */
export async function soloDoor(confirm) {
  /** @type {SoloKept|null} */
  let space = null;
  try { space = await soloSpace(); } catch (e) { logError("porte-solo", e); } // le stockage ne répond pas : l'espace le dira lui-même
  if (!space || !space.trial) return true;
  const ok = await confirm({ title: "Commencer pour de vrai ?", confirmLabel: "Commencer", cancelLabel: "Pas maintenant",
    text: "L'espace solo de ce téléphone est un essai né de la démo : ses séances sont fictives. Il s'efface, et tu choisis ton objectif et ton programme." });
  if (!ok) return false;
  await wipeSolo();
  return true;
}
/** Espaces affichés, à relire sur demande. @type {Set<(ns: string) => void>} */
const shown = new Set();
/** L'espace affiché vient d'être effacé : son écran repart de ce qui est rangé (en solo : l'accueil). @param {'demo'|'solo'} ns */
export const reopen = ns => { for (const fn of [...shown]) fn(ns); };

/** Écran d'attente (le temps de charger ou de générer un monde). */
export function Boot() {
  return html`<div class="boot" aria-busy="true" aria-label="Chargement"><div class="app-logo" aria-hidden="true">é</div></div>`;
}

/**
 * Ce que dit l'écran quand un espace ne s'ouvre pas. Une démo qui n'a pas pu se fabriquer n'est pas une panne du
 * stockage : on ne le prétend pas, et l'accueil (mode solo, autre démo) reste à un geste. Pur.
 * @param {unknown} e erreur reçue en ouvrant l'espace
 * @returns {{ title: string, text: string, home: boolean }} `home` : proposer « Retour à l'accueil »
 */
export function spaceFailure(e) {
  // Des changements de l'espace d'avant n'ont pas pu être écrits (store.js `settle`) : il reste ouvert, rien n'est perdu.
  if (e instanceof Error && e.name === "UnsavedChanges") {
    return { title: "Tes derniers changements ne sont pas encore enregistrés", text: "Le stockage de ce téléphone est plein ou ne répond pas. Pour ne rien perdre, ton espace reste tel quel : libère de la place, puis réessaie.", home: true };
  }
  if (e instanceof DemoBuildError) {
    return { title: "La démo n'a pas pu se préparer", text: "Un souci est survenu pendant sa création. Rien n'a été effacé : réessaie dans un instant.", home: true };
  }
  return { title: "Impossible d'ouvrir l'espace", text: "Le stockage de l'appareil n'a pas répondu. Réessaie ; si ça persiste, ferme puis rouvre l'app.", home: false };
}

/**
 * Garantit que le monde de `ns` est chargé avant d'afficher `children`. Sans monde solo, affiche `fallback`.
 * @param {{ ns: 'demo'|'solo', fallback?: any, children?: any }} props
 */
export function Space({ ns, fallback = null, children }) {
  const nav = useNav();
  const ready0 = store.has() && store.ns === ns;
  const [state, setState] = useState(/** @type {'loading'|'ready'|'empty'|'error'} */ (ready0 ? "ready" : "loading"));
  const [failure, setFailure] = useState(/** @type {unknown} */ (null));
  const [attempt, setAttempt] = useState(0);
  // Ouverture en cours : le monde rangé est déjà là, mais la démo d'hier va peut-être céder la place à celle du jour. On
  // attend la fin, sinon elle s'affiche un instant, et « Ta démo date du … » reste sur une démo du jour.
  const opening = useRef(false);
  useEffect(() => {
    let alive = true;
    if (store.has() && store.ns === ns) { setState("ready"); return undefined; }
    setState("loading");
    opening.current = true;
    const done = (/** @type {() => void} */ then) => { if (alive) { opening.current = false; then(); } };
    (ns === "demo" ? openDemo() : openSolo())
      .then(ok => done(() => setState(ok ? "ready" : "empty")))
      .catch(e => { logError(`espace:${ns}`, e); done(() => { setFailure(e); setState("error"); }); });
    return () => { alive = false; opening.current = false; };
  }, [ns, attempt]);
  useEffect(() => {
    const again = (/** @type {string} */ n) => { if (n === ns) { setState("loading"); setAttempt(a => a + 1); } };
    shown.add(again);
    return () => { shown.delete(again); };
  }, [ns]);
  // Un monde installé ailleurs (fin de l'accueil solo, démo régénérée) rend l'espace prêt.
  useEffect(() => store.subscribe(w => { if (w.ns === ns && !opening.current) setState("ready"); }), [ns]);
  if (state === "loading") return html`<${Boot} />`;
  if (state === "empty") return fallback;
  if (state === "error") {
    const f = spaceFailure(failure);
    return html`<div class="crash" role="alert"><div class="box">
      <div class="empty" style="padding:0"><div class="ico"><${Icon} name="triangle-alert" /></div></div>
      <div class="h2">${f.title}</div>
      <div class="sub">${f.text}</div>
      <${Button} icon="rotate-ccw" onClick=${() => setAttempt(a => a + 1)}>Réessayer<//>
      ${f.home && html`<${Button} kind="ghost" icon="house" onClick=${() => nav.go("/", { replace: true })}>Retour à l'accueil<//>`}
    </div></div>`;
  }
  return html`<${AccentSync} /><${WorldSync} ns=${ns} />${children}`;
}

/** Applique la couleur du coach (ou celle choisie en solo) à toute l'interface. */
function AccentSync() {
  const w = useWorld();
  const color = w.coach?.brand?.color || (w.ns === "solo" ? soloAccent() : "");
  useEffect(() => { applyAccent(color); }, [color]);
  return null;
}
