// @ts-check
/**
 * Les notifications de cet appareil, pour le compte ouvert ici.
 *
 * L'abonnement vient du navigateur. Son adresse ne va qu'au serveur de liaison ; ses clés ne vont qu'aux gens reliés, dans un
 * enregistrement chiffré de chaque suivi (« x-push:<appareil> »). Le téléphone qui prévient écrit et chiffre le texte
 * (src/sync/notice.js) : personne entre les deux ne le lit.
 */
import { isIos, isStandalone } from "../lib/device.js";
import { b64u, unb64u } from "./bytes.js";

/** @typedef {import("./engine.js").Acct} Acct */
/** @typedef {import("./notice.js").Kind} Kind */
/** « oui » : possible ici ; « icone » : sur iPhone, seulement depuis l'icône ; « refus » : bloquées dans les réglages de l'appareil. @typedef {'oui'|'icone'|'refus'|'non'} PushWay */
/** Ce que cet appareil a choisi. `ep`, `p`, `a` : son abonnement ; `dev` : l'appareil qui l'a déposé ; `seen` : dernière vérification au serveur ; `fresh` : on ne lui a encore rien demandé. @typedef {{ on: boolean, off: Kind[], fresh?: boolean, ep?: string, p?: string, a?: string, at?: number, dev?: string, seen?: number }} Prefs */

/** @returns {PushWay} */
export function pushWay() {
  if (typeof window === "undefined" || typeof navigator === "undefined") return "non";
  if (!("serviceWorker" in navigator && "PushManager" in window && "Notification" in window)) return isIos() && !isStandalone() ? "icone" : "non";
  return Notification.permission === "denied" ? "refus" : "oui";
}

/** Ce qu'on partage aux gens reliés. @param {Acct} a @param {Prefs} s */
export const shared = (a, s) => (s.on && s.p && s.a ? { r: a.role, p: s.p, a: s.a, at: s.at || 0, ...(s.off.length ? { off: s.off } : {}) } : undefined);
/** @param {string|undefined} device */
export const shareId = device => `x-push:${device}`;

/** Rappel du serveur au plus deux fois par jour : a-t-il toujours l'adresse de cet appareil ? */
const CHECK_MS = 12 * 3600000;

/**
 * @param {{ kvGet: (k: string) => Promise<any>, kvSet: (k: string, v: any) => Promise<any>, call: (a: Acct, op: string, x?: Record<string, any>) => Promise<any>,
 *   others: (ns: string) => Promise<string[]>, worker: () => Promise<ServiceWorkerRegistration>, now?: () => number }} deps
 * `others` : appareils des autres comptes ouverts dans ce même navigateur (un coach et un élève sur le même téléphone).
 */
export function createPush({ kvGet, kvSet, call, others, worker, now = Date.now }) {
  /** @param {string} ns @returns {Promise<Prefs>} */
  const read = async ns => { const v = await kvGet(`push:${ns}`); return v && typeof v === "object" ? { ...v, off: Array.isArray(v.off) ? v.off : [] } : { on: false, off: [], fresh: true }; };
  /** Clé publique du serveur : sans elle, le service de notifications d'Apple ou de Google refuse. */
  async function vapid(/** @type {Acct} */ a) {
    const known = await kvGet("vapid");
    if (typeof known === "string") return known;
    const r = await call(a, "vapid");
    if (typeof r.key !== "string") throw new Error("vapid");
    await kvSet("vapid", r.key);
    return r.key;
  }
  /** S'abonne s'il le faut, et le dit au serveur si l'adresse a changé. @param {Acct} a @param {Prefs} s @param {boolean} [again] tout refaire @returns {Promise<Prefs>} */
  async function subscribe(a, s, again = false) {
    const [reg, key] = await Promise.all([worker(), vapid(a)]);
    let sub = await reg.pushManager.getSubscription();
    const at = sub && sub.options && sub.options.applicationServerKey;
    if (sub && (again || (at && b64u(new Uint8Array(at)) !== key))) { await sub.unsubscribe().catch(() => {}); sub = null; }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: unb64u(key) });
    const j = sub.toJSON(), k = j.keys || {};
    if (!sub.endpoint || !k.p256dh || !k.auth) throw new Error("abonnement");
    const same = s.ep === sub.endpoint && s.dev === a.device;
    if (!same || again) {
      const r = await call(a, "push_set", { endpoint: sub.endpoint, keep: await others(a.ns) });
      if (r.error) throw new Error(`push_set ${r.error}`);
    }
    const next = { ...s, on: true, fresh: false, ep: sub.endpoint, p: k.p256dh, a: k.auth, dev: a.device, at: same && s.at ? s.at : now(), seen: now() };
    await kvSet(`push:${a.ns}`, next);
    return next;
  }
  return {
    read,
    /** La question du téléphone ne s'ouvre que dans le geste : rien n'est attendu avant elle. @param {Acct} a @returns {Promise<{ prefs: Prefs|null, why: ''|'refus'|'rien' }>} */
    async turnOn(a) {
      const said = await Notification.requestPermission();
      if (said !== "granted") return { prefs: null, why: said === "denied" ? "refus" : "rien" };
      return { prefs: await subscribe(a, await read(a.ns)), why: "" };
    },
    /** Cet appareil ne reçoit plus rien pour ce compte ; un autre compte ouvert ici garde les siennes. @param {Acct} a @returns {Promise<Prefs>} */
    async turnOff(a) {
      const r = await call(a, "push_set", { endpoint: null });
      if (r.error) throw new Error(`push_set ${r.error}`);
      const s = await read(a.ns), next = { on: false, off: s.off };
      await kvSet(`push:${a.ns}`, next);
      return next;
    },
    /** @param {Acct} a @param {Kind[]} off @returns {Promise<Prefs>} */
    async choose(a, off) { const next = { ...(await read(a.ns)), fresh: false, off, at: now() }; await kvSet(`push:${a.ns}`, next); return next; },
    /**
     * À chaque ouverture : l'abonnement a pu changer (app réinstallée, clé neuve) ou se perdre côté serveur (refus passager d'Apple).
     * @param {Acct} a @returns {Promise<Prefs>}
     */
    async check(a) {
      const s = await read(a.ns);
      if (!s.on || pushWay() !== "oui" || Notification.permission !== "granted") return s.on && pushWay() === "refus" ? { ...s, p: undefined } : s;
      const due = !(s.seen && now() - s.seen < CHECK_MS);
      if (due) {
        const me = await call(a, "me"), d = me.devices && me.devices.find((/** @type {any} */ x) => x.id === me.device);
        if (d && !d.push) return subscribe(a, s, true);
      }
      const reg = await worker(), sub = await reg.pushManager.getSubscription();
      return !due && sub && sub.endpoint === s.ep && s.dev === a.device ? s : subscribe(a, s);
    },
  };
}
