/**
 * Point d'entrée Supabase Edge Function « coachpro-sync » (Deno) : liaison coach–élève de l'app Élan.
 *
 * Déploiement : verify_jwt = false (l'accès se fait par jeton d'appareil, dont la base ne garde que l'empreinte).
 * Rien à saisir : la fonction utilise l'adresse et la clé secrète que le projet donne à ses fonctions, pour appeler
 * une seule fonction SQL (`public.coachpro_sync`, voir schema.sql) et un seul seau privé (« coachpro-sync », bucket.sql).
 */
import { createHandler, type FileStore } from "./handler.ts";
import { createPusher } from "./push.ts";

type GetEnv = (name: string) => string | undefined;
const BUCKET = "coachpro-sync";

/** Clé secrète du projet : nouvelle clé (en-tête apikey seul) sinon clé service_role historique. */
export function projectSecret(getEnv: GetEnv): { value: string; legacy: boolean } | null {
  const raw = getEnv("SUPABASE_SECRET_KEYS");
  if (raw) {
    try {
      const o: unknown = JSON.parse(raw);
      if (o && typeof o === "object" && !Array.isArray(o)) {
        const rec = o as Record<string, unknown>;
        const v = typeof rec.default === "string" && rec.default ? rec.default : Object.values(rec).find((x) => typeof x === "string" && x);
        if (typeof v === "string" && v.trim()) return { value: v.trim(), legacy: false };
      }
    } catch {
      /* dictionnaire illisible : clé historique */
    }
  }
  const legacy = (getEnv("SUPABASE_SERVICE_ROLE_KEY") ?? "").trim();
  return legacy ? { value: legacy, legacy: true } : null;
}

async function timed(go: typeof fetch, url: string, init: RequestInit, ms: number): Promise<Response> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    return await go(url, { ...init, signal: ctl.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** La base et le stockage du projet, en REST. `go` : uniquement pour les tests. */
export function project(getEnv: GetEnv, go: typeof fetch = fetch) {
  const base = (getEnv("SUPABASE_URL") ?? "").trim().replace(/\/+$/, "");
  const key = projectSecret(getEnv);
  if (!base || !key) throw new Error("projet : adresse ou clé absente");
  const auth: Record<string, string> = { apikey: key.value };
  // Les nouvelles clés secrètes ne sont pas des JWT : jamais dans Authorization.
  if (key.legacy) auth.authorization = `Bearer ${key.value}`;

  async function rpc(op: string, a: Record<string, unknown>): Promise<Record<string, unknown>> {
    const res = await timed(go, `${base}/rest/v1/rpc/coachpro_sync`, {
      method: "POST",
      headers: { ...auth, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ op, a }),
    }, 12_000);
    const text = await res.text();
    if (!res.ok) throw new Error(`base ${op} : HTTP ${res.status} ${text.slice(0, 120)}`);
    const v: unknown = JSON.parse(text);
    if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error(`base ${op} : réponse illisible`);
    return v as Record<string, unknown>;
  }

  const files: FileStore = {
    async put(path, bytes) {
      const res = await timed(go, `${base}/storage/v1/object/${BUCKET}/${path}`, {
        method: "POST",
        headers: { ...auth, "content-type": "application/octet-stream", "x-upsert": "true" },
        body: bytes as Uint8Array<ArrayBuffer>,
      }, 60_000);
      const t = await res.text();
      if (!res.ok) throw new Error(`fichier : HTTP ${res.status} ${t.slice(0, 120)}`);
    },
    async get(path) {
      const res = await timed(go, `${base}/storage/v1/object/${BUCKET}/${path}`, { headers: auth }, 60_000);
      if (res.ok) return new Uint8Array(await res.arrayBuffer());
      const t = await res.text();
      if (res.status === 404 || (res.status === 400 && /not.?found/i.test(t))) return null;
      throw new Error(`fichier : HTTP ${res.status} ${t.slice(0, 120)}`);
    },
    async del(paths) {
      const res = await timed(go, `${base}/storage/v1/object/${BUCKET}`, {
        method: "DELETE",
        headers: { ...auth, "content-type": "application/json" },
        body: JSON.stringify({ prefixes: paths }),
      }, 30_000);
      await res.body?.cancel().catch(() => {});
    },
    async clear(space) {
      for (let i = 0; i < 40; i++) {
        const res = await timed(go, `${base}/storage/v1/object/list/${BUCKET}`, {
          method: "POST",
          headers: { ...auth, "content-type": "application/json" },
          body: JSON.stringify({ prefix: `${space}/`, limit: 200, offset: 0 }),
        }, 30_000);
        if (!res.ok) {
          await res.body?.cancel().catch(() => {});
          return;
        }
        const list = await res.json() as { name?: string }[];
        const names = Array.isArray(list) ? list.map((x) => x?.name).filter((x): x is string => typeof x === "string" && !!x) : [];
        if (!names.length) return;
        await files.del(names.map((n) => `${space}/${n}`));
      }
    },
  };
  return { rpc, files };
}

const getEnv: GetEnv = (name) => Deno.env.get(name);
// Tests seulement (jamais posé en ligne) : faux service de notification sur cette machine.
const allowLocal = getEnv("COACHPRO_SYNC_TEST") === "1";

// COACHPRO_NO_SERVE=1 : uniquement pour les tests (importer ce module sans ouvrir de port).
if (getEnv("COACHPRO_NO_SERVE") !== "1") {
  const { rpc, files } = project(getEnv);
  const push = createPusher({ rpc, allowLocal });
  const log = (o: Record<string, unknown>) => console.log(JSON.stringify(o));
  // Ce qui se finit après la réponse garde l'instance en vie (fourni par la plateforme).
  const edge = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  Deno.serve(createHandler({ rpc, files, push, log, later: (p) => edge?.waitUntil?.(p) }));
}
