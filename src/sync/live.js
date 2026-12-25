// @ts-check
/**
 * La liaison vue de l'app : le compte de cet appareil, un moteur allumé pour l'espace affiché, et ce que l'écran peut en dire.
 *
 * Un seul moteur à la fois, dans l'onglet qui a la main sur l'espace (lib/store.js) : un onglet qui la perd s'éteint, celui qui la
 * reprend relit d'abord ce que l'autre a rangé. L'app en arrière-plan n'écoute plus ; elle relit dès qu'on y revient.
 */
import { dropBlob, emptyWorld, logError, redraw, setBlobSource, store } from "../lib/store.js";
import { idbGet, idbSet } from "../lib/idb.js";
import { DEFAULT_ACCENT, LS_PREFIX } from "../config.js";
import { clean } from "../lib/format.js";
import { phoneTz } from "../lib/dates.js";
import { isIos, isStandalone } from "../lib/device.js";
import { coachLink, keepPass, readPass } from "../lib/link.js";
import * as db from "./db.js";
import { call, getFile, isOffline, putFile } from "./api.js";
import { createAccounts } from "./account.js";
import { createEngine } from "./engine.js";
import { announce } from "./notice.js";
import { sealPush } from "./seal-push.js";
import { createPush, pushWay, shared, shareId } from "./push.js";
import { registerSW } from "../lib/update.js";
import { ring, setDoors, setLost, setState, syncState, watch } from "./state.js";
import { afterArrival, afterGone } from "./after.js";
import { DEFAULT_RULES } from "../engine/util.js";

/** @typedef {import("./engine.js").Acct} Acct */
/** @typedef {'pro'|'suivi'} LinkedNs */
/** @typedef {import("../lib/types.js").World} World */

export const accounts = createAccounts({ db, call });

const NO_PUSH = /** @type {import("./push.js").Prefs} */ ({ on: false, off: [] });
/** @type {{ acct: Acct, engine: ReturnType<typeof createEngine>, push: import("./push.js").Prefs }|null} */
let live = null;
/** Les notifications de cet appareil (src/sync/push.js). */
const pushes = createPush({
  kvGet: db.kvGet, kvSet: db.kvSet,
  call: (a, op, x = {}) => call(op, { t: a.token, ...x }),
  others: async ns => (await Promise.all(["pro", "suivi"].filter(x => x !== ns).map(x => accounts.read(/** @type {LinkedNs} */ (x))))).flatMap(o => (o && o.state === "ok" && o.device ? [o.device] : [])),
  // Première visite : le service worker s'installe d'habitude en dernier ; ici, on en a besoin tout de suite.
  worker: () => { void registerSW(); return Promise.race([navigator.serviceWorker.ready, new Promise((_, no) => { setTimeout(() => no(new Error("service worker")), 30000); })]); },
});
/** Ce que cet appareil partage de lui dans chaque suivi : de quoi le prévenir. Rien à changer : rien ne part. */
function tellMine() { const l = live; if (l && l.acct.device) void l.engine.share(shareId(l.acct.device), shared(l.acct, l.push)).catch(e => logError("prévenir", e)); }
/** @param {Acct} a @param {import("./push.js").Prefs|null} next */
function setPush(a, next) { if (!next || !live || live.acct.token !== a.token) return; live.push = next; tellMine(); ring(); }
// Réseau perdu ou revenu, tout est parti : ce que disent les écrans (« Envoyé », « Pas de réseau ») suit.
watch(redraw);
/** Plus rien d'allumé. */
const dark = () => { live = null; setDoors(null); setBlobSource(null); };

/** Le monde d'un compte, avant que quoi que ce soit n'arrive. `owner` : ce monde est à ce compte, jamais à un autre. @param {Acct} a @returns {World} */
export const firstWorld = a => ({ ...emptyWorld(a.ns), owner: a.space, me: { clientId: (a.follow && a.follow.c) || null } });

/** Le profil d'un coach qui commence : son prénom, le reste par défaut (tout se change dans Moi). L'assistant de ses élèves s'en tient aux
 * réponses écrites de l'app : l'IA ne répond en son nom que s'il le demande (link-tips.js le lui propose une fois). @param {string} first @returns {import("../lib/types.js").Coach} */
export const newCoach = first => ({ id: "coach", firstName: clean(first, 40), lastName: "", brand: { color: DEFAULT_ACCENT }, word: "élève", rules: { ...DEFAULT_RULES, assistant: "aide" }, timezone: phoneTz() });
/** Range l'espace neuf d'un coach, prêt à s'ouvrir. @param {Acct} a @param {string} first */
export const startPro = (a, first) => store.init({ ...firstWorld(a), coach: newCoach(first) });

/** Le moteur de l'espace ouvert (null : rien d'allumé). */
export const engine = () => (live && !live.engine.stopped ? live.engine : null);
/** Le compte de l'espace ouvert. */
export const account = () => live && live.acct;

/** @param {Acct} a */
function light(a) {
  if (live) live.engine.stop();
  const ns = a.ns;
  const e = createEngine({
    acct: a, store, db, api: { call, putFile, getFile }, log: logError,
    tell: s => { if (live && live.engine === e) { setState(s); if (s.ready) tellMine(); } },
    onCut: () => { void shutOut(ns); },
    onOut: () => { void accounts.out(ns).catch(err => logError("liaison-fermée", err)); ring(); },
    onGone: cid => {
      setLost(cid);
      store.update("Liaison", w => (w.ns === ns ? afterGone(a.role, cid)(w) : w), { undoable: false });
      for (const f of goneSubs) f(cid);
      ring();
    },
    blobs: { get: id => /** @type {Promise<Blob|undefined>} */ (idbGet("blobs", `${ns}:${id}`)), set: (id, b) => idbSet("blobs", `${ns}:${id}`, b), drop: id => dropBlob(id, ns) },
    after: afterArrival(a.role),
    announce: (cid, rows) => announce({ role: a.role, w: store.get(), cid, rows, devices: e.side(cid, "x-push:"), now: Date.now() }),
    visible: () => typeof document === "undefined" || document.visibilityState !== "hidden",
  });
  live = { acct: a, engine: e, push: NO_PUSH };
  setDoors({
    link: cid => { const l = a.role === "coach" && !e.stopped ? e.link(cid) : null, k = store.has() ? store.get().coach : null; return l ? { url: coachLink(l.secret, k ? k.firstName : ""), live: l.live } : null; },
    relink: async (cid, cut) => { if (cut) { const r = await e.kick(cid); if (r.error) return r; } return (await e.newLink(cid)) ? {} : { error: "space" }; },
    unsent: (cid, id) => e.unsent(cid, id),
    pass: () => iconPass(ns, true),
    mail: () => (live && live.acct.mail) || "",
    codeless: () => codeless(ns),
    known: () => e.known(),
    cutOthers: () => e.cutOthers(),
    push: {
      way: pushWay,
      get prefs() { return live && live.engine === e ? live.push : NO_PUSH; },
      async on() { const r = await pushes.turnOn(a); setPush(a, r.prefs); return r.prefs ? "ok" : r.why || "rien"; },
      async off() { setPush(a, await pushes.turnOff(a)); },
      async choose(off) { setPush(a, await pushes.choose(a, off)); },
      async test() {
        const p = live && live.push;
        if (!p || !p.on || !p.p || !p.a || !a.device) return false;
        const b = await sealPush(p.p, p.a, JSON.stringify({ t: "Élan", b: "Les notifications marchent.", u: `/${ns}`, g: "essai", k: "msg" }));
        const r = await call("notify", { t: a.token, s: a.space, to: [{ d: a.device, b }], urg: "high", ttl: 120 });
        return !!r.sent && r.sent.includes(a.device);
      },
    },
  });
  setBlobSource(e.fetchBlob);
  void e.start().catch(err => logError("liaison-départ", err));
  void pushes.read(ns).then(p => { setPush(a, p); return pushes.check(a); }).then(p => setPush(a, p), err => { if (!isOffline(err)) logError("notifications", err); });
  void quiet(ns);
}
/** L'espace est sous les yeux : ce que ses notifications disaient se lit ici. Elles se referment, le compteur de l'icône repart de zéro. @param {LinkedNs} ns */
async function quiet(ns) {
  try {
    if (document.visibilityState === "hidden" || !("serviceWorker" in navigator)) return;
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg || !reg.getNotifications) return;
    for (const n of await reg.getNotifications()) if (n.data && typeof n.data.u === "string" && n.data.u.startsWith(`/${ns}`)) n.close();
    await /** @type {any} */ (navigator).clearAppBadge?.();
  } catch { /* pas de notifications ici */ }
}
/** @type {Set<(cid: string) => void>} */
const goneSubs = new Set();
/** Prévient quand l'espace d'un élève n'existe plus sur le serveur. @param {(cid: string) => void} fn */
export const onGone = fn => { goneSubs.add(fn); return () => { goneSubs.delete(fn); }; };

/**
 * Ouvre l'espace d'un compte de cet appareil, et l'allume. « rien » : pas de compte ici (l'écran d'entrée le propose) ; « coupé » :
 * déconnecté depuis un autre appareil. Rejette si le stockage n'a pas répondu, comme les autres espaces.
 * @param {LinkedNs} ns @returns {Promise<'ouvert'|'rien'|'coupé'>}
 */
export async function openLinked(ns) {
  want = ns;
  const a = await accounts.read(ns);
  if (a && a.state === "out") return "coupé";
  if (!a || a.state !== "ok") return "rien";
  if (!(store.has() && store.ns === ns)) await store.load(ns);
  if (want !== ns) return "ouvert";
  // Rien de rangé, ou le monde d'un autre compte : on part de rien, tout revient du serveur.
  if (!store.has() || store.ns !== ns || /** @type {any} */ (store.get()).owner !== a.space) await store.init(firstWorld(a));
  if (want === ns && (!live || live.acct.token !== a.token || live.engine.stopped)) light(a);
  return "ouvert";
}
/** L'espace que l'écran veut ouvert : quitté pendant son ouverture, rien ne s'allume après coup. @type {LinkedNs|""} */
let want = "";
/** L'écran de cet espace se ferme : plus rien n'écoute ni n'envoie (ce qui attend partira à la prochaine ouverture). @param {LinkedNs} ns */
export function closeLinked(ns) {
  if (want === ns) want = "";
  if (!live || live.acct.ns !== ns) return;
  void live.engine.flush();
  live.engine.stop();
  dark();
}

/** L'aperçu d'un écran change le monde, puis le remet : rien ne part ni n'arrive pendant ce temps. @param {boolean} on */
export const holdSync = on => { const e = engine(); if (e) e.hold(on); };

/** Attend que tout soit parti (se déconnecter, passer à l'icône). @param {number} [ms] @returns {Promise<boolean>} false : il en reste, ou pas de réseau */
export async function allSent(ms = 8000) {
  const e = engine(), end = Date.now() + ms;
  if (!e) return false;
  for (;;) {
    await e.flush();
    if (!e.state.pending) return e.state.phase !== "off";
    if (Date.now() > end || e.stopped) return false;
    await new Promise(r => setTimeout(r, 250));
  }
}

/** Ce qu'une personne garde sur cet appareil pour cet espace s'efface : monde, fichiers, clés. @param {LinkedNs} ns */
async function clear(ns) {
  if (live && live.acct.ns === ns) { live.engine.stop(); dark(); }
  await store.wipe(ns);
}
/** @type {Set<(ns: LinkedNs) => void>} */
const cutSubs = new Set();
/** Prévient l'écran juste avant que tout s'efface : cet appareil était entré avec le lien de quelqu'un, qui l'a coupé. @param {(ns: LinkedNs) => void} fn */
export const onShutOut = fn => { cutSubs.add(fn); return () => { cutSubs.delete(fn); }; };
/** Coupé par l'élève : ni son suivi ni ce compte ne restent ici. Le monde d'abord : interrompu, la prochaine ouverture recommence. @param {LinkedNs} ns */
async function shutOut(ns) {
  for (const f of cutSubs) f(ns);
  await new Promise(r => setTimeout(r, 0)); // l'écran s'en va avant ce qu'il montrait
  await clear(ns).catch(e => logError("accès-coupé", e));
  await accounts.destroy(ns).catch(e => { logError("accès-coupé", e); return accounts.forget(ns); });
}
/**
 * Un geste qui ferme cet espace ici : l'écoute s'arrête d'abord, le serveur répond, l'écran s'en va (`away`), puis tout s'efface. Le
 * serveur n'a pas répondu, ou refuse : rien n'a changé, l'espace se rallume.
 * @param {LinkedNs} ns @param {() => void} away @param {() => Promise<{ error?: string }|void>} act @returns {Promise<{ error?: string }>}
 */
async function quit(ns, away, act) {
  const was = live && live.acct.ns === ns ? live : null;
  if (was) was.engine.stop();
  /** @type {{ error?: string }|void} */
  let r;
  try { r = await act(); } catch (e) { if (was && live === was) light(was.acct); throw e; }
  if (r && r.error) { if (was && live === was) light(was.acct); return r; }
  away();
  await clear(ns);
  return {};
}
/** Pose ou change l'e-mail et le mot de passe du compte ouvert. @param {LinkedNs} ns @param {{ mail: string, password: string }} o */
export async function setPassword(ns, o) {
  const r = await accounts.setPassword(ns, o);
  if (r.acct && live && live.acct.ns === ns) { live.acct = r.acct; ring(); }
  return r;
}
/** Un code de secours neuf : l'ancien ne marche plus. @param {LinkedNs} ns */
export async function newCode(ns) {
  const r = await accounts.newRecovery(ns);
  if (r.acct && live && live.acct.ns === ns) { live.acct = r.acct; ring(); }
  return r;
}
/** Pas de code de secours ? Demandé au serveur (il a pu être fait sur un autre appareil), une fois par ouverture. @param {LinkedNs} ns @returns {Promise<boolean>} */
async function codeless(ns) {
  if (!live || live.acct.code) return false;
  try {
    const r = await accounts.me(ns);
    if (r.recovery) { const a = await accounts.coded(ns); if (a && live && live.acct.ns === ns) live.acct = a; }
    return !r.error && r.recovery === false;
  } catch { return false; }
}
/** Se déconnecter de cet appareil. Le compte reste, avec tout ce qu'il contient. @param {LinkedNs} ns @param {() => void} away */
export const signOut = (ns, away) => quit(ns, away, () => accounts.leave(ns));
/** Cet appareil n'est déjà plus relié (coupé depuis un autre) : il oublie le reste. @param {LinkedNs} ns @param {() => void} away */
export const forgetHere = (ns, away) => quit(ns, away, () => accounts.forget(ns));
/** Efface le compte partout, puis ici. @param {LinkedNs} ns @param {() => void} away */
export const destroyAccount = (ns, away) => quit(ns, away, () => accounts.destroy(ns));

const PASS_KEY = `${LS_PREFIX}passage-le`;
/**
 * Dans Safari, sur iPhone et iPad : de quoi retrouver ce compte dans l'icône de l'écran d'accueil (lib/link.js). Renouvelé une fois par
 * jour, et juste avant d'ajouter l'icône (`now`). @param {LinkedNs} ns @param {boolean} [now] @returns {Promise<string>} le secret, « » s'il n'y en a pas de neuf
 */
export async function iconPass(ns, now = false) {
  if (!isIos() || isStandalone()) return "";
  const was = readPass();
  try {
    if (!now && was && was.ns === ns && Date.now() - Number(localStorage.getItem(PASS_KEY) || 0) < 86400000) return "";
    const secret = await accounts.newPass(ns);
    if (!secret) return "";
    keepPass(ns, secret);
    localStorage.setItem(PASS_KEY, String(Date.now()));
    return secret;
  } catch (e) { if (!isOffline(e)) logError("passage", e); return ""; }
}

/* ---------- Ce qui réveille ou endort ---------- */
if (typeof window !== "undefined" && typeof document !== "undefined") {
  addEventListener("online", () => { const e = engine(); if (e) { e.wake(); void e.flush(); } });
  addEventListener("pagehide", () => { const e = engine(); if (e) void e.flush(); });
  addEventListener("pageshow", ev => { if (/** @type {PageTransitionEvent} */ (ev).persisted) { const e = engine(); if (e) e.wake(); } });
  document.addEventListener("visibilitychange", () => {
    const e = engine();
    if (!e) return;
    if (document.visibilityState === "hidden") void e.flush(); else { e.wake(); if (live) void quiet(live.acct.ns); }
  });
  store.onTabs(() => {
    if (!live) return;
    if (store.passive) live.engine.stop();
    else if (live.engine.stopped && !syncState().out && store.ns === live.acct.ns) light(live.acct); // ce que l'autre onglet a rangé d'abord
  });
}
