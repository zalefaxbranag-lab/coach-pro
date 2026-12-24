/**
 * Notifications (Web Push) : signature VAPID et envoi. Le texte arrive déjà chiffré pour l'appareil visé (RFC 8291,
 * fait par le téléphone qui prévient) : ce serveur ne peut pas le lire et ne le garde pas.
 * La clé de signature naît ici au premier besoin et reste dans le coffre du projet (Vault).
 */
import type { Pusher } from "./handler.ts";
import { unb64u } from "./handler.ts";

const PUSH_HOSTS = [
  /^web\.push\.apple\.com$/,
  /^[a-z0-9-]+\.push\.apple\.com$/,
  /^fcm\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^[a-z0-9-]+\.notify\.windows\.com$/,
];
/** Contact exigé par les services de notification. */
const SUBJECT = "https://zalefaxbranag-lab.github.io/coach-pro/";

const te = new TextEncoder();
const b64u = (b: Uint8Array) => {
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

export function createPusher(deps: {
  rpc(op: string, a: Record<string, unknown>): Promise<Record<string, unknown>>;
  fetchImpl?: typeof fetch;
  now?: () => number;
  /** Tests seulement : accepte un faux service de notification sur cette machine. */
  allowLocal?: boolean;
}): Pusher {
  const now = deps.now ?? Date.now;
  const go = deps.fetchImpl ?? fetch;
  let keys: Promise<{ pub: string; key: CryptoKey }> | null = null;

  async function load(): Promise<{ pub: string; key: CryptoKey }> {
    let raw = (await deps.rpc("vapid", {})).jwk;
    if (typeof raw !== "string") {
      const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
      const j = await crypto.subtle.exportKey("jwk", kp.privateKey);
      raw = (await deps.rpc("vapid", { jwk: JSON.stringify({ kty: j.kty, crv: j.crv, x: j.x, y: j.y, d: j.d }) })).jwk;
      if (typeof raw !== "string") throw new Error("vapid");
    }
    const j = JSON.parse(raw) as { x: string; y: string; d: string };
    const key = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x: j.x, y: j.y, d: j.d }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
    return { pub: b64u(new Uint8Array([4, ...unb64u(j.x), ...unb64u(j.y)])), key };
  }
  const vapid = () => (keys ??= load().catch((e) => {
    keys = null;
    throw e;
  }));

  const jwts = new Map<string, { t: string; exp: number }>();
  async function jwt(aud: string): Promise<string> {
    const s = Math.floor(now() / 1000), c = jwts.get(aud);
    if (c && c.exp - s > 900) return c.t;
    const v = await vapid(), exp = s + 3600;
    const enc = (o: unknown) => b64u(te.encode(JSON.stringify(o)));
    const data = enc({ typ: "JWT", alg: "ES256" }) + "." + enc({ aud, exp, sub: SUBJECT });
    const t = data + "." + b64u(new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, v.key, te.encode(data))));
    jwts.set(aud, { t, exp });
    return t;
  }

  function okEndpoint(s: unknown): boolean {
    if (typeof s !== "string" || s.length > 1024) return false;
    let u: URL;
    try {
      u = new URL(s);
    } catch {
      return false;
    }
    if (deps.allowLocal && u.protocol === "http:" && /^(127\.0\.0\.1|localhost)$/.test(u.hostname)) return true;
    return u.protocol === "https:" && !u.port && !u.username && PUSH_HOSTS.some((r) => r.test(u.hostname));
  }

  return {
    okEndpoint,
    key: async () => (await vapid()).pub,
    async send(endpoint, body, { ttl, urgency, topic }) {
      if (!okEndpoint(endpoint)) return 410;
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 8000);
      try {
        const h: Record<string, string> = {
          TTL: String(ttl),
          Urgency: urgency,
          "Content-Encoding": "aes128gcm",
          "Content-Type": "application/octet-stream",
          Authorization: `vapid t=${await jwt(new URL(endpoint).origin)}, k=${(await vapid()).pub}`,
        };
        if (topic) h.Topic = topic;
        const r = await go(endpoint, { method: "POST", headers: h, body: body as Uint8Array<ArrayBuffer>, signal: ctl.signal });
        await r.body?.cancel().catch(() => {});
        return r.status;
      } catch {
        return 0;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
