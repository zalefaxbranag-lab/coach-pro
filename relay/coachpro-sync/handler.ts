/**
 * Liaison coach–élève : ce que la fonction Edge « coachpro-sync » accepte et répond.
 *
 * Le serveur ne voit que du chiffré : les téléphones chiffrent chaque enregistrement et chaque fichier avec des clés
 * qu'ils gardent. Il range, il numérote, il prévient. Les jetons (appareil, porte d'un lien, passage, connexion)
 * arrivent en clair sur la ligne TLS et n'atteignent la base que sous forme d'empreintes SHA-256.
 *
 * Forme des requêtes : POST en text/plain (requête « simple » : pas de pré-vérification CORS, un aller-retour de moins
 * à chaque échange), corps JSON `{op, …}`, ou, pour un fichier, [longueur u32][JSON][octets].
 */

export const ALLOWED_ORIGIN = "https://zalefaxbranag-lab.github.io";
const LOCAL_ORIGIN = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/;

/** Origine autorisée : le site publié, ou cette machine (tests). */
export function originAllowed(origin: string | null): origin is string {
  return !!origin && (origin === ALLOWED_ORIGIN || LOCAL_ORIGIN.test(origin));
}

/** Taille maximale d'une requête : un fichier de 9 Mo et sa petite étiquette. */
export const MAX_BODY = 9_200_000;
/** Attente la plus longue d'un « du nouveau ? » (la passerelle coupe à 150 s). */
export const MAX_WAIT_MS = 25_000;

type Json = Record<string, unknown>;

export interface FileStore {
  put(path: string, bytes: Uint8Array): Promise<void>;
  /** null si le fichier n'existe pas. */
  get(path: string): Promise<Uint8Array | null>;
  del(paths: string[]): Promise<void>;
  /** Vide un espace entier. */
  clear(space: string): Promise<void>;
}

export interface Pusher {
  key(): Promise<string>;
  send(endpoint: string, body: Uint8Array, opts: { ttl: number; urgency: string; topic: string | null }): Promise<number>;
  okEndpoint(s: unknown): boolean;
}

export interface Deps {
  /** La base : `public.coachpro_sync(op, a)`. Lève une erreur si elle ne répond pas. */
  rpc(op: string, a: Json): Promise<Json>;
  files: FileStore;
  push: Pusher;
  now?: () => number;
  /** Intervalle de relecture des espaces attendus, en ms. */
  tickMs?: number;
  log?: (o: Json) => void;
  limits?: Partial<Limits>;
  /** Garde l'instance en vie pour ce qui se finit après la réponse (prévenir l'autre téléphone). */
  later?: (p: Promise<unknown>) => void;
}

/** Limites par adresse IP (au mieux : mémoire de l'instance). Larges : une salle entière peut partager une adresse. */
export interface Limits {
  accountPerHour: number;
  doorPer10Min: number;
  allPer10Min: number;
}
export const LIMITS: Readonly<Limits> = Object.freeze({ accountPerHour: 60, doorPer10Min: 90, allPer10Min: 3000 });

const STATUS: Readonly<Record<string, number>> = Object.freeze({
  bad_request: 400,
  forbidden_origin: 403,
  method: 405,
  too_large: 413,
  rate: 429,
  server: 503,
});

/* ═══════════════════════ Petites aides ═══════════════════════ */

const te = new TextEncoder();
const TOKEN = /^[A-Za-z0-9_-]{22,64}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const OPAQUE = /^[A-Za-z0-9_-]{16,64}$/;

export async function sha256hex(s: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", te.encode(s)));
  let out = "";
  for (const b of d) out += b.toString(16).padStart(2, "0");
  return out;
}
export function unb64u(s: string): Uint8Array<ArrayBuffer> {
  const t = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(t + "=".repeat((4 - (t.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function slidingWindow(limit: number, windowMs: number, maxKeys = 5000) {
  const hits = new Map<string, number[]>();
  return (key: string, now: number): boolean => {
    const arr = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
    const ok = arr.length < limit;
    if (ok) arr.push(now);
    hits.delete(key);
    hits.set(key, arr);
    while (hits.size > maxKeys) {
      const oldest = hits.keys().next().value;
      if (oldest === undefined) break;
      hits.delete(oldest);
    }
    return ok;
  };
}

function clientIp(req: Request): string {
  const xff = req.headers.get("x-forwarded-for");
  return ((xff ? xff.split(",")[0].trim() : "") || req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || "inconnu").slice(0, 64);
}

async function readBody(req: Request): Promise<Uint8Array | null | "too_large"> {
  const len = Number(req.headers.get("content-length") ?? "");
  if (Number.isFinite(len) && len > MAX_BODY) return "too_large";
  if (!req.body) return null;
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY) {
        reader.cancel().catch(() => {});
        return "too_large";
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }
  const buf = new Uint8Array(size);
  let off = 0;
  for (const c of chunks) {
    buf.set(c, off);
    off += c.byteLength;
  }
  return buf;
}

/** Corps JSON, ou étiquette JSON suivie d'octets (premier octet nul : la longueur, sur 4 octets, est toujours < 16 Mo). */
export function parseBody(raw: Uint8Array): { a: Json; bytes: Uint8Array | null } | null {
  try {
    let text: string, bytes: Uint8Array | null = null;
    if (raw.length > 4 && raw[0] === 0) {
      const n = (raw[1] << 16) | (raw[2] << 8) | raw[3];
      if (n < 2 || 4 + n > raw.length) return null;
      text = new TextDecoder().decode(raw.subarray(4, 4 + n));
      bytes = raw.subarray(4 + n);
    } else text = new TextDecoder().decode(raw);
    const a: unknown = JSON.parse(text);
    return a && typeof a === "object" && !Array.isArray(a) ? { a: a as Json, bytes } : null;
  } catch {
    return null;
  }
}

class Bad extends Error {}
const need = (ok: unknown): void => {
  if (!ok) throw new Bad();
};
const str = (x: unknown, re: RegExp): string => {
  need(typeof x === "string" && re.test(x));
  return x as string;
};
const text = (x: unknown, max: number): string => {
  need(typeof x === "string" && x.length > 0 && x.length <= max);
  return x as string;
};

/** Des notifications à envoyer : un texte déjà chiffré par appareil visé (RFC 8291). */
interface Notice {
  msgs: { d: string; b: string }[];
  urgency: string;
  topic: string | null;
  ttl: number;
}
function notice(a: Json): Notice {
  need(Array.isArray(a.to) && a.to.length > 0 && a.to.length <= 24);
  return {
    msgs: (a.to as Json[]).map((x) => ({ d: str(x?.d, UUID), b: str(x?.b, /^[A-Za-z0-9_-]{138,5600}$/) })),
    urgency: ["very-low", "low", "normal", "high"].includes(a.urg as string) ? (a.urg as string) : "normal",
    topic: typeof a.topic === "string" && /^[A-Za-z0-9_-]{1,32}$/.test(a.topic) ? a.topic : null,
    ttl: Math.max(60, Math.min(259_200, Math.round(Number(a.ttl) || 86_400))),
  };
}

/** Réglages de dérivation d'un mot de passe : bornés, pour ne jamais ranger ni rendre autre chose. */
function kdf(x: unknown): Json {
  need(x && typeof x === "object");
  const o = x as Json;
  need(o.v === 1 && Number.isInteger(o.iter) && (o.iter as number) >= 100_000 && (o.iter as number) <= 5_000_000);
  return { v: 1, iter: o.iter as number, salt: str(o.salt, TOKEN) };
}

/* ═══════════════════════ Le gestionnaire ═══════════════════════ */

export function createHandler(deps: Deps): (req: Request) => Promise<Response> {
  const now = deps.now ?? Date.now;
  const tick = deps.tickMs ?? 900;
  const lim = { ...LIMITS, ...(deps.limits ?? {}) };
  const perAll = slidingWindow(lim.allPer10Min, 600_000);
  const perDoor = slidingWindow(lim.doorPer10Min, 600_000);
  const perAccount = slidingWindow(lim.accountPerHour, 3_600_000);

  /** Après la réponse : l'erreur se dit dans le journal, jamais au téléphone. */
  const later = (p: Promise<unknown>) => {
    const q = p.catch((e) => deps.log?.({ op: "deliver", error: String((e as Error)?.message ?? e).slice(0, 160) }));
    if (deps.later) deps.later(q);
  };
  /** Envoie à chaque appareil visé, s'il est à quelqu'un du même espace. `off` : il ne reçoit plus rien, son adresse est oubliée. */
  async function deliver(t: string, s: string, n: Notice): Promise<Json> {
    const r = await deps.rpc("push_to", { t, s, to: n.msgs.map((m) => m.d) });
    if (r.error) return r;
    const to = (r.to ?? {}) as Record<string, string>;
    const done = await Promise.all(
      n.msgs.filter((m) => typeof to[m.d] === "string").map(async (m) => ({ d: m.d, st: await deps.push.send(to[m.d], unb64u(m.b), { ttl: n.ttl, urgency: n.urgency, topic: n.topic }) })),
    );
    if (done.length) await deps.rpc("push_done", { r: done }).catch(() => ({}));
    return { ok: true, sent: done.filter((x) => x.st >= 200 && x.st < 300).map((x) => x.d), off: done.filter((x) => x.st === 404 || x.st === 410).map((x) => x.d) };
  }

  /* ---------- Attente : une seule relecture de la base pour tous les téléphones qui attendent ici ---------- */

  interface Waiter {
    q: Map<string, number>;
    wake: () => void;
  }
  const waiters = new Set<Waiter>();
  let polling = false;
  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

  function news(h: Json, gone: boolean): void {
    for (const w of [...waiters]) {
      for (const [id, q] of w.q) {
        const head = h[id];
        if (typeof head === "number" ? head > q : gone) {
          w.wake();
          break;
        }
      }
    }
  }
  async function poll(): Promise<void> {
    if (polling) return;
    polling = true;
    try {
      while (waiters.size) {
        await sleep(tick);
        const ids = new Set<string>();
        for (const w of waiters) for (const id of w.q.keys()) ids.add(id);
        const all = [...ids];
        for (let i = 0; i < all.length; i += 2000) {
          const part = all.slice(i, i + 2000);
          try {
            const r = await deps.rpc("heads", { s: part });
            const h = (r.h ?? {}) as Json;
            const seen: Json = {};
            for (const id of part) seen[id] = typeof h[id] === "number" ? h[id] : null;
            news(seen, true);
          } catch {
            await sleep(tick * 2); // base occupée : on laisse souffler, le téléphone relira de toute façon
          }
        }
      }
    } finally {
      polling = false;
    }
  }

  async function wait(a: Json, signal: AbortSignal | undefined): Promise<Json> {
    const list = spaces(a.s);
    const w = await deps.rpc("watch", { t: a.t, s: list.map((x) => x.id) });
    if (w.error) return w;
    const h = (w.h ?? {}) as Json;
    if (list.some((x) => !(typeof h[x.id] === "number") || (h[x.id] as number) > x.q)) return await deps.rpc("pull", { t: a.t, s: list });
    const ms = Math.max(1000, Math.min(MAX_WAIT_MS, Number(a.ms) || MAX_WAIT_MS));
    const woken = await new Promise<boolean>((resolve) => {
      const end = (v: boolean) => {
        clearTimeout(timer);
        waiters.delete(me);
        signal?.removeEventListener("abort", quit);
        resolve(v);
      };
      const quit = () => end(false);
      const me: Waiter = { q: new Map(list.map((x) => [x.id, x.q])), wake: () => end(true) };
      const timer = setTimeout(() => end(false), ms);
      waiters.add(me);
      signal?.addEventListener("abort", quit);
      poll();
    });
    if (!woken || signal?.aborted) return { s: [] };
    return await deps.rpc("pull", { t: a.t, s: list });
  }

  /* ---------- Lecture des demandes ---------- */

  function spaces(x: unknown): { id: string; q: number }[] {
    need(Array.isArray(x) && x.length > 0 && x.length <= 600);
    return (x as Json[]).map((s) => {
      const q = Number(s?.q ?? 0);
      need(Number.isSafeInteger(q) && q >= 0);
      return { id: str(s?.id, UUID), q };
    });
  }
  const label = (x: unknown) => (typeof x === "string" ? x.replace(/[^\p{L}\p{N} .,'’()-]/gu, "").slice(0, 40) : "");
  const hash = async (x: unknown) => await sha256hex(str(x, TOKEN));
  const login = (x: unknown) => str(x, HEX64);

  /** Efface les fichiers des espaces disparus (au mieux). */
  async function clean(r: Json): Promise<Json> {
    const gone = Array.isArray(r.gone) ? (r.gone as unknown[]).filter((x): x is string => typeof x === "string" && UUID.test(x)) : [];
    for (const id of gone) await deps.files.clear(id).catch(() => {});
    const { gone: _g, ...rest } = r;
    return rest;
  }

  async function run(op: string, a: Json, bytes: Uint8Array | null, ip: string, signal?: AbortSignal): Promise<Json | Uint8Array> {
    const at = now();
    switch (op) {
      case "ping":
        return { ok: true };
      case "new_account": {
        need(a.kind === "coach" || a.kind === "eleve");
        if (!perAccount(ip, at)) return { error: "rate" };
        const p: Json = { kind: a.kind, space: str(a.space, UUID), token: await hash(a.token), label: label(a.label) };
        if (a.login !== undefined) Object.assign(p, { login: login(a.login), kdf: kdf(a.kdf), auth: await hash(a.auth), wrap: text(a.wrap, 2000) });
        if (a.rec !== undefined) Object.assign(p, { rec_auth: await hash(a.rec), rec_wrap: text(a.rec_wrap, 2000) });
        return await deps.rpc("new_account", p);
      }
      case "login_params":
        if (!perDoor(ip, at)) return { error: "rate" };
        return await deps.rpc("login_params", { login: login(a.login) });
      case "login":
        if (!perDoor(ip, at)) return { error: "rate" };
        return await deps.rpc("login", { login: login(a.login), auth: await hash(a.auth), token: await hash(a.token), label: label(a.label) });
      case "recover":
        if (!perDoor(ip, at)) return { error: "rate" };
        return await deps.rpc("recover", { rec: await hash(a.rec), token: await hash(a.token), label: label(a.label) });
      case "peek_link":
        if (!perDoor(ip, at)) return { error: "rate" };
        return await deps.rpc("peek_link", { door: await hash(a.door) });
      case "open_pass":
        if (!perDoor(ip, at)) return { error: "rate" };
        return await deps.rpc("open_pass", { pass: await hash(a.pass), token: await hash(a.token), label: label(a.label) });
      case "vapid":
        return { key: await deps.push.key() };
    }

    // Tout le reste demande un appareil connu.
    const t = await hash(a.t);
    switch (op) {
      case "pull":
        return await deps.rpc("pull", { t, s: spaces(a.s) });
      case "wait":
        return await wait({ t, s: a.s, ms: a.ms }, signal);
      case "push": {
        const s = str(a.s, UUID);
        need(Array.isArray(a.r) && a.r.length > 0 && a.r.length <= 300);
        const r = (a.r as Json[]).map((x) => {
          const v = Number(x?.v ?? 0);
          need(Number.isSafeInteger(v) && v >= 0);
          const o: Json = { i: str(x.i, OPAQUE), v };
          if (x.d === true) o.d = true;
          else o.b = text(x.b, 700_000);
          return o;
        });
        const res = await deps.rpc("push", { t, s, r });
        if (typeof res.q === "number") news({ [s]: res.q }, false);
        // Prévenir l'autre part avec l'envoi : un téléphone verrouillé juste après n'a rien de plus à faire. Seulement si
        // l'enregistrement annoncé vient d'entrer (un envoi rejoué ne prévient pas deux fois) ; mal formé, il ne bloque pas l'envoi.
        if (a.n && !res.error && Array.isArray(res.r)) {
          let n: Notice & { i: string } | null = null;
          try {
            n = { ...notice(a.n as Json), i: str((a.n as Json).i, OPAQUE) };
          } catch { /* rien à annoncer */ }
          if (n && (res.r as Json[]).some((x) => x.i === n.i && !x.c)) later(deliver(t, s, n));
        }
        return res;
      }
      case "me":
        return await deps.rpc("me", { t });
      case "set_password":
        return await deps.rpc("set_password", { t, login: login(a.login), kdf: kdf(a.kdf), auth: await hash(a.auth), wrap: text(a.wrap, 2000) });
      case "set_recovery":
        return await deps.rpc("set_recovery", { t, rec_auth: await hash(a.rec), rec_wrap: text(a.rec_wrap, 2000) });
      case "drop_device":
        return await deps.rpc("drop_device", a.device === undefined ? { t } : { t, device: str(a.device, UUID) });
      case "delete_account":
        return await clean(await deps.rpc("delete_account", { t }));
      case "new_space":
        return await deps.rpc("new_space", { t, id: str(a.id, UUID) });
      case "leave_space":
        return await clean(await deps.rpc("leave_space", { t, id: str(a.id, UUID) }));
      case "new_link":
        return await deps.rpc("new_link", { t, id: str(a.id, UUID), door: await hash(a.door), sealed: text(a.sealed, 60_000), again: a.again === true });
      case "drop_link":
        return await deps.rpc("drop_link", { t, id: str(a.id, UUID) });
      case "kick":
        return await deps.rpc("kick", { t, id: str(a.id, UUID) });
      case "cut_others":
        return await deps.rpc("cut_others", { t, id: str(a.id, UUID) });
      case "open_link":
        if (!perDoor(ip, at)) return { error: "rate" };
        return await deps.rpc("open_link", { t, door: await hash(a.door) });
      case "new_pass": {
        const mins = Number(a.mins);
        return await deps.rpc("new_pass", { t, pass: await hash(a.pass), sealed: text(a.sealed, 4000), mins: Number.isInteger(mins) ? mins : 15 });
      }
      case "file_put": {
        const s = str(a.s, UUID), i = str(a.i, OPAQUE);
        need(bytes && bytes.length > 0);
        const r = await deps.rpc("file", { t, s, i, do: "put", n: bytes!.length });
        if (r.error) return r;
        try {
          await deps.files.put(`${s}/${i}`, bytes!);
        } catch (e) {
          await deps.rpc("file", { t, s, i, do: "del" }).catch(() => {});
          throw e;
        }
        return { ok: true };
      }
      case "file_get": {
        const s = str(a.s, UUID), i = str(a.i, OPAQUE);
        const r = await deps.rpc("file", { t, s, i, do: "get" });
        if (r.error) return r;
        return (await deps.files.get(`${s}/${i}`)) ?? { error: "file" };
      }
      case "file_del": {
        const s = str(a.s, UUID), i = str(a.i, OPAQUE);
        const r = await deps.rpc("file", { t, s, i, do: "del" });
        if (!r.error) await deps.files.del([`${s}/${i}`]).catch(() => {});
        return r;
      }
      case "push_set": {
        if (a.endpoint === null) return await deps.rpc("push_set", { t });
        need(deps.push.okEndpoint(a.endpoint));
        need(a.keep === undefined || (Array.isArray(a.keep) && a.keep.length <= 4));
        return await deps.rpc("push_set", { t, endpoint: a.endpoint, keep: ((a.keep as unknown[] | undefined) ?? []).map((x) => str(x, UUID)) });
      }
      case "notify":
        return await deliver(t, str(a.s, UUID), notice(a));
    }
    return { error: "bad_request" };
  }

  return async (req: Request): Promise<Response> => {
    const t0 = now();
    const origin = req.headers.get("origin");
    const ok = originAllowed(origin);
    const h = new Headers({ "cache-control": "no-store", "x-content-type-options": "nosniff", vary: "Origin" });
    if (ok) h.set("access-control-allow-origin", origin);
    const out = (body: Json, status = 200) => {
      h.set("content-type", "application/json; charset=utf-8");
      return new Response(JSON.stringify(body), { status, headers: h });
    };
    if (req.method === "OPTIONS") {
      if (ok) {
        h.set("access-control-allow-methods", "POST, OPTIONS");
        h.set("access-control-allow-headers", "content-type");
        h.set("access-control-max-age", "86400");
      }
      return new Response(null, { status: ok ? 204 : 403, headers: h });
    }
    if (!ok) return out({ error: "forbidden_origin" }, 403);
    if (req.method !== "POST") return out({ error: "method" }, 405);
    const ip = clientIp(req);
    if (!perAll(ip, t0)) return out({ error: "rate" }, 429);
    const raw = await readBody(req);
    if (raw === "too_large") return out({ error: "too_large" }, 413);
    const parsed = raw ? parseBody(raw) : null;
    if (!parsed || typeof parsed.a.op !== "string") return out({ error: "bad_request" }, 400);
    const op = parsed.a.op;
    let code = "ok";
    try {
      const r = await run(op, parsed.a, parsed.bytes, ip, req.signal);
      if (r instanceof Uint8Array) {
        h.set("content-type", "application/octet-stream");
        return new Response(r as Uint8Array<ArrayBuffer>, { status: 200, headers: h });
      }
      if (typeof r.error === "string") code = r.error;
      return out(r, STATUS[code] ?? 200);
    } catch (e) {
      if (e instanceof Bad) {
        code = "bad_request";
        return out({ error: "bad_request" }, 400);
      }
      code = "server";
      deps.log?.({ op: op.slice(0, 16), code, ms: now() - t0, why: String((e as Error)?.message ?? e).slice(0, 160) });
      return out({ error: "server" }, 503);
    } finally {
      // Journal sobre : jamais de jeton, d'identifiant ni de contenu.
      if (code !== "ok" && code !== "server") deps.log?.({ op: op.slice(0, 16), code, ms: now() - t0 });
    }
  };
}
