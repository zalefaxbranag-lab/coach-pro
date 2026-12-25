// @ts-check
/**
 * Le compte d'une personne : le créer, y revenir depuis un autre appareil, le protéger, l'effacer.
 *
 * - Le coach : e-mail (jamais envoyé, seule son empreinte part) et mot de passe (jamais envoyé non plus). L'élève : rien à remplir, son
 *   compte naît en ouvrant le lien de son coach ; il peut y mettre un e-mail et un mot de passe ensuite.
 * - Une clé maîtresse, tirée au hasard sur le premier appareil, ouvre l'espace privé de la personne ; elle ne part que sous une enveloppe
 *   que seul le mot de passe, le code de secours ou un passage (navigateur → icône) sait ouvrir.
 * - Une réponse peut se perdre en route : ce qui sert à la demande (jeton, espace) est rangé AVANT de partir, et redemandé tel quel.
 *
 * Chaque geste rend `{ acct }` ou `{ error }` ; il ne rejette que sans réseau (`Offline`), sans stockage ou sans chiffrement.
 */
import { b64u, random, token, uuid } from "./bytes.js";
import { cleanCode, cleanMail, linkSecret, loginOf, newKdf, newRecoveryCode, openBox, passwordKeys, recoveryKeys, sealBox, secretKeys, sha256hex } from "./crypt.js";

/** @typedef {import("./engine.js").Acct} Acct */
/** @typedef {{ s: string, k: string, c: string, n: string, by: { firstName: string, lastName?: string, brand?: any, word?: string } }} LinkBox ce que le coach a mis dans son lien */
/** @typedef {{ acct?: Acct, error?: string, [k: string]: any }} Out */
/** Durée d'un passage vers l'icône : le temps de revenir l'ajouter (minutes). */
const PASS_MIN = 11520;

/** Espace de données d'un genre de compte. @param {string} kind @returns {'pro'|'suivi'} */
export const nsOf = kind => (kind === "coach" ? "pro" : "suivi");

/** L'appareil, en un mot (« iPhone », « Mac ») : pour s'y retrouver dans « Mes appareils ». */
export function deviceLabel() {
  if (typeof navigator === "undefined") return "Appareil";
  const ua = navigator.userAgent || "", touch = navigator.maxTouchPoints > 1;
  const what = /iPhone|iPod/.test(ua) ? "iPhone" : /iPad/.test(ua) || (/Macintosh/.test(ua) && touch) ? "iPad" : /Android/.test(ua) ? (/Mobile/.test(ua) ? "Téléphone Android" : "Tablette Android")
    : /Macintosh/.test(ua) ? "Mac" : /Windows/.test(ua) ? "PC Windows" : /CrOS/.test(ua) ? "Chromebook" : /Linux/.test(ua) ? "PC Linux" : "Appareil";
  const app = typeof matchMedia === "function" && matchMedia("(display-mode: standalone)").matches;
  return app && /iPhone|iPad|Android/.test(what) ? `${what}, icône` : what;
}

/**
 * @param {{ db: typeof import("./db.js"), call: typeof import("./api.js").call, label?: () => string, now?: () => number }} deps
 */
export function createAccounts({ db, call, label = deviceLabel, now = Date.now }) {
  /** @param {'pro'|'suivi'} ns @returns {Promise<Acct|null>} */
  const read = async ns => (await db.kvGet(`acct:${ns}`)) || null;
  /** @param {Acct} a */
  const keep = async a => { await db.kvSet(`acct:${a.ns}`, a); return a; };
  /** @param {'pro'|'suivi'} ns @param {Record<string, any>} [more] @returns {Acct} */
  const fresh = (ns, more = {}) => ({ ns, role: ns === "pro" ? "coach" : "eleve", state: "pending", token: token(), space: uuid(), master: b64u(random(32)), since: now(), ...more });
  /** Tout ce que cet appareil sait d'un compte, sauf le monde (lib/store.js). @param {'pro'|'suivi'} ns @param {Record<string, any>} [then] rangé dans la même écriture */
  const forget = (ns, then = {}) => db.dropRecs(`${ns}|`, { ...Object.fromEntries(["acct", "cur", "side", "sid", "files", "links", "leave", "push", "guest"].map(k => [`${k}:${ns}`, undefined])), ...then });

  /** Compte rejoint depuis cet appareil. @param {any} r réponse du serveur @param {string} tk @param {any} box clé maîtresse et e-mail @returns {Promise<Out>} */
  async function arrive(r, tk, box) {
    const ns = nsOf(r.kind), was = await read(ns);
    if (was && was.state === "ok" && was.token !== tk) {
      // Déjà ouvert ici : l'appareil en double s'en va. Un autre compte, peut-être avec des changements pas encore partis, n'est jamais remplacé en silence.
      await call("drop_device", { t: tk }).catch(() => {});
      await db.kvSet("try:login", undefined); await db.kvSet("try:pass", undefined);
      return was.account === r.account ? { acct: was, again: true } : { error: "busy", ns };
    }
    /** @type {Acct} */
    const a = { ns, role: r.kind, state: "ok", token: tk, space: r.space, master: box.m, account: r.account, device: r.device, since: now(), ...(box.mail ? { mail: box.mail } : {}) };
    await forget(ns, { [`acct:${ns}`]: a, "try:login": undefined, "try:pass": undefined });
    return { acct: a };
  }
  /** Un seul jeton par essai, même répété : la réponse perdue d'un essai ne laisse pas d'appareil fantôme. @param {string} what @param {string} of */
  async function tryToken(what, of) {
    const was = await db.kvGet(`try:${what}`);
    if (was && was.of === of) return /** @type {string} */ (was.token);
    const tk = token();
    await db.kvSet(`try:${what}`, { of, token: tk });
    return tk;
  }

  return {
    read, forget,
    /** Cet appareil a été déconnecté d'ailleurs : retenu, pour le dire à la prochaine ouverture. @param {'pro'|'suivi'} ns */
    async out(ns) { const a = await read(ns); if (a && a.state === "ok") await keep({ ...a, state: "out" }); },

    /**
     * Le compte d'un coach. `login_taken` : cet e-mail en a déjà un. Un essai interrompu reprend, jamais deux comptes.
     * @param {{ mail: string, password: string }} o @returns {Promise<Out>}
     */
    async create({ mail, password }) {
      const m = cleanMail(mail), here = await read("pro"), was = here && here.state !== "out" ? here : null;
      if (was && was.state === "ok") return { acct: was, again: true };
      const again = !!was && was.mail === m, a = again && was ? was : fresh("pro", { mail: m });
      const kdf = newKdf(), { auth, key } = await passwordKeys(password, kdf), wrap = await sealBox(key, "mdp", { m: a.master, mail: m }), login = await loginOf(m);
      await keep(a);
      const r = await call("new_account", { kind: "coach", space: a.space, token: a.token, label: label(), login, kdf, auth, wrap });
      if (r.error) { if (r.error !== "rate") await db.kvSet("acct:pro", here && here.state === "out" ? here : undefined); return { error: r.error }; }
      // Le premier essai était passé sans qu'on le sache, peut-être avec un autre mot de passe : c'est celui-ci qui compte.
      if (again) { const s = await call("set_password", { t: a.token, login, kdf, auth, wrap }); if (s.error) return { error: s.error }; }
      return { acct: await keep({ ...a, state: "ok", account: r.account, device: r.device }) };
    },

    /** Se connecter ici à un compte qui existe (coach ou élève : `acct.ns` le dit). @param {{ mail: string, password: string }} o @returns {Promise<Out>} */
    async login({ mail, password }) {
      const m = cleanMail(mail), login = await loginOf(m), p = await call("login_params", { login });
      if (p.error) return { error: p.error };
      const { auth, key } = await passwordKeys(password, p.kdf), tk = await tryToken("login", login);
      const r = await call("login", { login, auth, token: tk, label: label() });
      if (r.error) return { error: r.error, wait: r.wait };
      return arrive(r, tk, { ...(await openBox(key, "mdp", r.wrap)), mail: m });
    },
    /** Se connecter avec son code de secours. @param {string} typed @returns {Promise<Out>} */
    async recover(typed) {
      const code = cleanCode(typed);
      if (!code) return { error: "code" };
      const { rec, key } = await recoveryKeys(code), tk = await tryToken("login", await sha256hex(`secours:${rec}`));
      const r = await call("recover", { rec, token: tk, label: label() });
      return r.error ? { error: r.error } : arrive(r, tk, await openBox(key, "secours", r.wrap));
    },

    /**
     * Ce qu'un lien annonce (de qui, pour qui), sans rien ouvrir. `last` : le dernier appareil entré par lui. `guarded` : l'élève a mis un
     * mot de passe, le lien seul n'ouvre plus rien (et ne dit plus rien).
     * @param {string} secret @returns {Promise<{ box?: LinkBox, space?: string, opened?: number, last?: { at: number, on: string }, guarded?: boolean, error?: string }>}
     */
    async peek(secret) {
      const { door, key } = await secretKeys(secret, "lien"), r = await call("peek_link", { door });
      if (r.error) return { error: r.error };
      const said = { space: r.space, opened: r.opened || 0 };
      if (r.guarded) return { ...said, guarded: true };
      try { return { ...said, box: await openBox(key, "lien", r.sealed), ...(r.last ? { last: r.last } : {}) }; } catch { return { error: "link" }; }
    },
    /** Ce lien a-t-il déjà été ouvert ici, par cette personne ? @param {string} secret @returns {Promise<Acct|null>} */
    async opened(secret) {
      const a = await read("suivi");
      return a && a.state === "ok" && a.link === await sha256hex(`elan1:lien:${secret}`) ? a : null;
    },
    /** Le coach qui ouvre le lien qu'il vient de préparer : l'élève dont il parle. @param {string} space @returns {Promise<string>} "" : pas à lui */
    async mine(space) {
      const side = (await db.kvGet("side:pro")) || {};
      for (const id in side) for (const k in side[id]) if (k.startsWith("x-space:") && side[id][k] && side[id][k].id === space) return k.slice(8);
      return "";
    },
    /**
     * L'élève entre par le lien de son coach : son compte naît, relié à l'espace que ce lien ouvre. Déjà relié au même suivi (le coach a
     * refait son lien, ou repris un suivi effacé) : le compte reste, le lien rouvre l'accès. `other` : ce téléphone suit déjà quelqu'un
     * d'autre. `guarded` : suivi protégé par un mot de passe, il faut se connecter.
     * @param {string} secret @returns {Promise<Out>}
     */
    async join(secret) {
      const { door, key } = await secretKeys(secret, "lien"), link = await sha256hex(`elan1:lien:${secret}`);
      let a = await read("suivi");
      if (a && a.state === "ok") {
        if (a.link === link) return { acct: a, again: true };
        const p = await this.peek(secret);
        if (p.error) return { error: p.error };
        // Protégé, le lien ne dit plus de qui il parle : il ne rouvre que le suivi que ce téléphone a déjà.
        if (p.guarded && !(a.follow && a.follow.s === p.space)) return { error: "guarded" };
        const side = (await db.kvGet("side:suivi")) || {}, own = side[a.space] || {};
        if (p.box && !own[`x-space:${p.box.c}`] && !(a.follow && a.follow.c === p.box.c)) return { error: "other", acct: a, box: p.box };
        const l = await call("open_link", { t: a.token, door });
        if (l.error) return { error: l.error };
        /** @type {LinkBox} */
        let box;
        try { box = p.box || await openBox(key, "lien", l.sealed); } catch { return { error: "link" }; }
        const k = `x-space:${box.c}`, had = own[k];
        const next = { ...a, link, follow: { s: box.s, c: box.c } }, kvs = { "acct:suivi": next, "side:suivi": { ...side, [a.space]: { ...own, [k]: { id: box.s, key: box.k, made: true } } } };
        // Un espace neuf : ce que ce téléphone a gardé y repart en entier.
        if (had && had.id !== box.s) await db.dropRecs(`suivi|${had.id}|`, kvs); else await db.saveRecs([], kvs);
        return { acct: next, box, again: true };
      }
      if (!a || a.state === "out" || a.link !== link) a = fresh("suivi", { link });
      await forget("suivi", { "acct:suivi": a });
      const r = await call("new_account", { kind: "eleve", space: a.space, token: a.token, label: label() });
      if (r.error) return { error: r.error };
      const l = await call("open_link", { t: a.token, door });
      if (l.error) return { error: l.error };
      /** @type {LinkBox} */
      let box;
      try { box = await openBox(key, "lien", l.sealed); } catch { return { error: "link" }; }
      /** @type {Acct} */
      const done = { ...a, state: "ok", account: r.account, device: r.device, follow: { s: box.s, c: box.c } };
      await db.saveRecs([], { "acct:suivi": done, "side:suivi": { [a.space]: { [`x-space:${box.c}`]: { id: box.s, key: box.k, made: true } } } });
      return { acct: done, box, opened: l.opened || 0 };
    },

    /* ---------- Du navigateur à l'icône de l'écran d'accueil : la même personne ---------- */

    /** Un passage à usage unique vers ce compte, pour `mins` minutes. @param {'pro'|'suivi'} ns @param {number} [mins] @returns {Promise<string>} "" : pas maintenant */
    async newPass(ns, mins = PASS_MIN) {
      const a = await read(ns);
      if (!a || a.state !== "ok") return "";
      const secret = linkSecret(), { door, key } = await secretKeys(secret, "passage");
      const r = await call("new_pass", { t: a.token, pass: door, sealed: await sealBox(key, "passage", { m: a.master, mail: a.mail || "" }), mins });
      return r.error ? "" : secret;
    },
    /** @param {string} secret @returns {Promise<Out>} */
    async openPass(secret) {
      const { door, key } = await secretKeys(secret, "passage"), tk = await tryToken("pass", await sha256hex(`passage:${door}`));
      const r = await call("open_pass", { pass: door, token: tk, label: label() });
      if (r.error) return { error: r.error };
      try { return await arrive(r, tk, await openBox(key, "passage", r.sealed)); } catch { return { error: "pass" }; }
    },

    /* ---------- Protéger, voir, quitter ---------- */

    /** Pose ou change l'e-mail et le mot de passe. @param {'pro'|'suivi'} ns @param {{ mail: string, password: string }} o @returns {Promise<Out>} */
    async setPassword(ns, { mail, password }) {
      const a = await read(ns);
      if (!a) return { error: "device" };
      const m = cleanMail(mail), kdf = newKdf(), { auth, key } = await passwordKeys(password, kdf);
      const r = await call("set_password", { t: a.token, login: await loginOf(m), kdf, auth, wrap: await sealBox(key, "mdp", { m: a.master, mail: m }) });
      return r.error ? { error: r.error } : { acct: await keep({ ...a, mail: m }) };
    },
    /** Un code de secours neuf (l'ancien ne marche plus). @param {'pro'|'suivi'} ns @returns {Promise<{ code?: string, acct?: Acct, error?: string }>} */
    async newRecovery(ns) {
      const a = await read(ns);
      if (!a) return { error: "device" };
      const code = newRecoveryCode(), { rec, key } = await recoveryKeys(cleanCode(code));
      const r = await call("set_recovery", { t: a.token, rec, rec_wrap: await sealBox(key, "secours", { m: a.master, mail: a.mail || "" }) });
      return r.error ? { error: r.error } : { code, acct: await keep({ ...a, code: true }) };
    },
    /** Ce compte a déjà un code de secours, fait sur un autre appareil. @param {'pro'|'suivi'} ns */
    async coded(ns) { const a = await read(ns); return a ? keep({ ...a, code: true }) : null; },
    /** Le compte vu du serveur : appareils, mot de passe posé ou non. @param {'pro'|'suivi'} ns @returns {Promise<any>} */
    async me(ns) { const a = await read(ns); return a ? call("me", { t: a.token }) : { error: "device" }; },
    /** Déconnecte un autre appareil. @param {'pro'|'suivi'} ns @param {string} device @returns {Promise<any>} */
    async dropDevice(ns, device) { const a = await read(ns); return a ? call("drop_device", { t: a.token, device }) : { error: "device" }; },
    /** Se déconnecter ici : le compte et ses données restent, cet appareil les oublie (le monde : à l'appelant). @param {'pro'|'suivi'} ns */
    async leave(ns) { const a = await read(ns); if (a && a.state === "ok") await call("drop_device", { t: a.token }); await forget(ns); },
    /** Efface le compte et ce qu'il garde, partout. @param {'pro'|'suivi'} ns @returns {Promise<{ error?: string }>} */
    async destroy(ns) {
      const a = await read(ns);
      if (a && a.state === "ok") { const r = await call("delete_account", { t: a.token }); if (r.error && r.error !== "device") return { error: r.error }; }
      await forget(ns);
      return {};
    },
  };
}
