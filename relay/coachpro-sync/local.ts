/**
 * Banc d'essai de la liaison, sur cette machine : le vrai gestionnaire et la vraie base (schema.sql appliqué à un
 * PostgreSQL local), un stockage en mémoire et un faux service de notifications. Jamais déployé.
 *
 *   COACHPRO_SYNC_PG=postgres://postgres@127.0.0.1:55432/postgres deno run --allow-net --allow-env --allow-read local.ts 8787
 *
 * Boutons de test : POST /__test {"down":true} (serveur en panne), {"delay":800} (réseau lent), {"drop":1} (la réponse
 * de la prochaine demande se perd en route), GET /__push/<x> (notifications reçues par cette adresse).
 */
import postgres from "npm:postgres@3.4.5";
import { createHandler, type FileStore, type Limits } from "./handler.ts";
import { createPusher } from "./push.ts";

export function localService(pg: string, opts: { tickMs?: number; limits?: Partial<Limits>; log?: (o: Record<string, unknown>) => void } = {}) {
  const sql = postgres(pg, { max: 6, onnotice: () => {} });
  const rpc = async (op: string, a: Record<string, unknown>) => {
    const r = await sql`select public.coachpro_sync(${op}, ${sql.json(a as never)}) as v`;
    return r[0].v as Record<string, unknown>;
  };
  const disk = new Map<string, Uint8Array>();
  const files: FileStore = {
    put: async (p, b) => void disk.set(p, b.slice()),
    get: async (p) => disk.get(p) ?? null,
    del: async (ps) => ps.forEach((p) => disk.delete(p)),
    clear: async (s) => [...disk.keys()].filter((k) => k.startsWith(s + "/")).forEach((k) => disk.delete(k)),
  };
  const push = createPusher({ rpc, allowLocal: true });
  const handler = createHandler({ rpc, files, push, tickMs: opts.tickMs ?? 300, limits: opts.limits, log: opts.log });
  return { handler, sql, rpc, disk, push, close: () => sql.end({ timeout: 2 }) };
}

if (import.meta.main) {
  const pg = Deno.env.get("COACHPRO_SYNC_PG") ?? "postgres://postgres@127.0.0.1:55432/postgres";
  const port = Number(Deno.args[0] ?? 8787);
  const svc = localService(pg, { limits: { accountPerHour: 5000, doorPer10Min: 50000, allPer10Min: 500000 }, log: (o) => console.log(JSON.stringify(o)) });
  const state = { down: false, delay: 0, drop: 0 };
  const inbox = new Map<string, { topic: string | null; ttl: string | null; urgency: string | null; body: string }[]>();
  Deno.serve({ port, hostname: "127.0.0.1" }, async (req) => {
    const u = new URL(req.url);
    if (u.pathname === "/__test") {
      Object.assign(state, await req.json());
      return Response.json(state);
    }
    if (u.pathname.startsWith("/__push/")) {
      if (req.method === "POST") {
        const list = inbox.get(u.pathname) ?? [];
        list.push({ topic: req.headers.get("topic"), ttl: req.headers.get("ttl"), urgency: req.headers.get("urgency"), body: btoa(String.fromCharCode(...new Uint8Array(await req.arrayBuffer()))) });
        inbox.set(u.pathname, list);
        return new Response(null, { status: 201 });
      }
      return Response.json(inbox.get(u.pathname) ?? []);
    }
    if (state.delay) await new Promise((r) => setTimeout(r, state.delay));
    if (state.down) return new Response("panne", { status: 503 });
    const res = await svc.handler(req);
    if (state.drop > 0) {
      state.drop--;
      await res.body?.cancel();
      return new Response("perdu", { status: 502 });
    }
    return res;
  });
}
