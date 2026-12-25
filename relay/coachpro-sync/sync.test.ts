/**
 * La liaison de bout en bout, sur une vraie base (schema.sql appliqué à un PostgreSQL local) :
 *   COACHPRO_SYNC_PG=postgres://postgres@127.0.0.1:55432/postgres deno test -A --node-modules-dir=none relay/coachpro-sync/
 * Sans COACHPRO_SYNC_PG, seuls les tests sans base tournent.
 */
import { createHandler, parseBody, sha256hex } from "./handler.ts";
import { project, projectSecret } from "./index.ts";
import { localService } from "./local.ts";

const PG = Deno.env.get("COACHPRO_SYNC_PG");
const ORIGIN = "http://127.0.0.1:9999";

function ok(v: unknown, m = "attendu vrai"): asserts v {
  if (!v) throw new Error(m);
}
function eq(a: unknown, b: unknown, m = "") {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(`${m} : obtenu ${x}, attendu ${y}`);
}
const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const rnd = (n = 32) => b64u(crypto.getRandomValues(new Uint8Array(n)));
const hex = () => [...crypto.getRandomValues(new Uint8Array(32))].map((x) => x.toString(16).padStart(2, "0")).join("");

type H = (r: Request) => Promise<Response>;
type J = Record<string, any>;
async function call(h: H, body: J, o: { origin?: string | null; ip?: string; signal?: AbortSignal } = {}): Promise<J> {
  const headers: Record<string, string> = { "content-type": "text/plain" };
  if (o.origin !== null) headers.origin = o.origin ?? ORIGIN;
  if (o.ip) headers["x-forwarded-for"] = o.ip;
  const r = await h(new Request("http://x/coachpro-sync", { method: "POST", headers, body: JSON.stringify(body), signal: o.signal }));
  return { ...(await r.json()), status: r.status };
}
async function callFile(h: H, a: J, bytes?: Uint8Array): Promise<J | Uint8Array> {
  let body: BodyInit = JSON.stringify(a);
  if (bytes) {
    const j = new TextEncoder().encode(JSON.stringify(a));
    const out = new Uint8Array(4 + j.length + bytes.length);
    new DataView(out.buffer).setUint32(0, j.length);
    out.set(j, 4);
    out.set(bytes, 4 + j.length);
    body = out;
  }
  const r = await h(new Request("http://x/", { method: "POST", headers: { origin: ORIGIN, "content-type": "text/plain" }, body }));
  return r.headers.get("content-type") === "application/octet-stream" ? new Uint8Array(await r.arrayBuffer()) : await r.json();
}

/* ═══════════════════════ Sans base ═══════════════════════ */

const nothing = { put: async () => {}, get: async () => null, del: async () => {}, clear: async () => {} };
const noPush = { key: async () => "k", send: async () => 201, okEndpoint: () => true };

Deno.test("origines, méthodes et corps refusés", async () => {
  const h = createHandler({ rpc: async () => ({ ok: true }), files: nothing, push: noPush });
  eq((await call(h, { op: "ping" }, { origin: null })).status, 403);
  eq((await call(h, { op: "ping" }, { origin: "https://exemple.fr" })).status, 403);
  eq((await call(h, { op: "ping" }, { origin: "https://zalefaxbranag-lab.github.io" })).ok, true);
  eq((await call(h, { op: "ping" }, { origin: "https://zalefaxbranag-lab.github.io.evil.fr" })).status, 403);
  eq((await h(new Request("http://x/", { headers: { origin: ORIGIN } }))).status, 405);
  eq((await h(new Request("http://x/", { method: "OPTIONS", headers: { origin: ORIGIN } }))).status, 204);
  const bad = await h(new Request("http://x/", { method: "POST", headers: { origin: ORIGIN }, body: "pas du json" }));
  eq(bad.status, 400);
  await bad.body?.cancel();
  eq((await call(h, { op: "inconnu", t: rnd() })).status, 400);
  eq((await call(h, { op: "pull", s: [] })).status, 400, "sans jeton");
  eq((await call(h, { op: "push", t: rnd(), s: "pas-un-espace", r: [{ i: rnd(), v: 0, b: "x" }] })).status, 400);
  const big = await h(new Request("http://x/", { method: "POST", headers: { origin: ORIGIN }, body: new Uint8Array(9_300_000) }));
  eq(big.status, 413);
  await big.body?.cancel();
});

Deno.test("fichier : étiquette et octets", () => {
  const j = new TextEncoder().encode('{"op":"file_put"}');
  const raw = new Uint8Array(4 + j.length + 3);
  new DataView(raw.buffer).setUint32(0, j.length);
  raw.set(j, 4);
  raw.set([1, 2, 3], 4 + j.length);
  const p = parseBody(raw);
  eq(p?.a, { op: "file_put" });
  eq([...(p?.bytes ?? [])], [1, 2, 3]);
  eq(parseBody(new Uint8Array([0, 0, 9, 9, 1])), null);
  eq(parseBody(new TextEncoder().encode("[1]")), null);
});

Deno.test("base en panne : 503, sans détail pour le téléphone", async () => {
  const logs: J[] = [];
  const h = createHandler({ rpc: async () => { throw new Error("secret interne"); }, files: nothing, push: noPush, log: (o) => logs.push(o) });
  const r = await call(h, { op: "me", t: rnd() });
  eq(r, { error: "server", status: 503 });
  eq(logs.length, 1);
});

Deno.test("limites par adresse", async () => {
  const h = createHandler({ rpc: async () => ({ ok: true }), files: nothing, push: noPush, limits: { accountPerHour: 2, doorPer10Min: 2, allPer10Min: 5 } });
  const acc = () => call(h, { op: "new_account", kind: "eleve", space: crypto.randomUUID(), token: rnd() }, { ip: "1.1.1.1" });
  eq((await acc()).ok, true);
  eq((await acc()).ok, true);
  eq((await acc()).status, 429);
  eq((await call(h, { op: "ping" }, { ip: "1.1.1.1" })).ok, true);
  eq((await call(h, { op: "ping" }, { ip: "1.1.1.1" })).ok, true);
  eq((await call(h, { op: "ping" }, { ip: "1.1.1.1" })).status, 429);
  eq((await call(h, { op: "ping" }, { ip: "2.2.2.2" })).ok, true);
});

Deno.test("clé du projet : nouvelle clé en apikey seul, ancienne en Authorization", async () => {
  eq(projectSecret((n) => (n === "SUPABASE_SECRET_KEYS" ? '{"default":"sb_secret_a"}' : undefined)), { value: "sb_secret_a", legacy: false });
  eq(projectSecret((n) => (n === "SUPABASE_SERVICE_ROLE_KEY" ? "jwt" : undefined)), { value: "jwt", legacy: true });
  const seen: J[] = [];
  const fake = (async (url: string, init: RequestInit) => {
    seen.push({ url, h: init.headers });
    return new Response('{"ok":true}');
  }) as typeof fetch;
  await project((n) => ({ SUPABASE_URL: "https://p.example", SUPABASE_SECRET_KEYS: '{"default":"sb_secret_a"}' } as J)[n], fake).rpc("me", {});
  eq(seen[0].url, "https://p.example/rest/v1/rpc/coachpro_sync");
  eq(seen[0].h.apikey, "sb_secret_a");
  eq(seen[0].h.authorization, undefined);
});

/* ═══════════════════════ Avec la base ═══════════════════════ */

interface Person { token: string; space: string; account: string; device: string }
async function person(h: H, kind: "coach" | "eleve", extra: J = {}): Promise<Person> {
  const token = rnd(), space = crypto.randomUUID();
  const r = await call(h, { op: "new_account", kind, token, space, label: "iPhone", ...extra });
  ok(r.account, "compte : " + JSON.stringify(r));
  return { token, space, account: r.account, device: r.device };
}
async function pair(h: H) {
  const coach = await person(h, "coach"), eleve = await person(h, "eleve");
  const id = crypto.randomUUID(), door = rnd(16);
  eq((await call(h, { op: "new_space", t: coach.token, id })).ok, true);
  eq((await call(h, { op: "new_link", t: coach.token, id, door, sealed: "scelle" })).ok, true);
  const o = await call(h, { op: "open_link", t: eleve.token, door });
  eq([o.space, o.role, o.sealed, o.opened], [id, "eleve", "scelle", 0]);
  return { coach, eleve, id, door };
}

if (PG) {
  const svc = localService(PG, { tickMs: 120, limits: { accountPerHour: 1e6, doorPer10Min: 1e6, allPer10Min: 1e6 } });
  const h = svc.handler;
  const opt = { sanitizeOps: false, sanitizeResources: false };

  Deno.test("compte coach : créer, reconnaître, refuser, ralentir", opt, async () => {
    const login = hex(), auth = rnd(), kdf = { v: 1, iter: 600000, salt: rnd(16) };
    const c = await person(h, "coach", { login, auth, kdf, wrap: "coffre" });
    // Même demande rejouée (réponse perdue) : même compte, pas de doublon.
    const again = await call(h, { op: "new_account", kind: "coach", token: c.token, space: c.space, login, auth, kdf, wrap: "coffre" });
    eq(again.account, c.account);
    eq((await call(h, { op: "new_account", kind: "coach", token: rnd(), space: crypto.randomUUID(), login, auth, kdf, wrap: "x" })).error, "login_taken");
    eq((await call(h, { op: "login_params", login })).kdf, kdf);
    const ghost = hex(), p1 = await call(h, { op: "login_params", login: ghost }), p2 = await call(h, { op: "login_params", login: ghost });
    eq(p1.kdf, p2.kdf, "faux réglages stables");
    eq([p1.kdf.v, p1.kdf.iter, p1.kdf.salt.length], [1, 600000, 22]);
    const t2 = rnd(), l = await call(h, { op: "login", login, auth, token: t2, label: "Ordinateur" });
    eq([l.account, l.wrap, l.space, l.kind], [c.account, "coffre", c.space, "coach"]);
    eq((await call(h, { op: "login", login, auth, token: t2 })).device, l.device, "rejoué : même appareil");
    const me = await call(h, { op: "me", t: t2 });
    eq([me.devices.length, me.password, me.recovery], [2, true, false]);
    for (let i = 0; i < 10; i++) eq((await call(h, { op: "login", login, auth: rnd(), token: rnd() })).error, "login");
    const slow = await call(h, { op: "login", login, auth, token: rnd() });
    eq(slow.error, "slow");
    ok(slow.wait > 0 && slow.wait <= 900);
    eq((await call(h, { op: "me", t: c.token })).account, c.account, "l'appareil connecté n'est pas gêné");
  });

  Deno.test("mot de passe posé plus tard, code de secours, appareil retiré", opt, async () => {
    const e = await person(h, "eleve");
    const login = hex(), auth = rnd(), kdf = { v: 1, iter: 600000, salt: rnd(16) }, rec = rnd();
    eq((await call(h, { op: "set_password", t: e.token, login, auth, kdf, wrap: "w1" })).ok, true);
    eq((await call(h, { op: "set_recovery", t: e.token, rec, rec_wrap: "w2" })).ok, true);
    const t2 = rnd(), r = await call(h, { op: "recover", rec, token: t2 });
    eq([r.account, r.wrap], [e.account, "w2"]);
    eq((await call(h, { op: "recover", rec: rnd(), token: rnd() })).error, "login");
    const auth2 = rnd();
    eq((await call(h, { op: "set_password", t: t2, login, auth: auth2, kdf, wrap: "w3" })).ok, true);
    eq((await call(h, { op: "login", login, auth, token: rnd() })).error, "login", "ancien mot de passe");
    eq((await call(h, { op: "login", login, auth: auth2, token: rnd() })).wrap, "w3");
    eq((await call(h, { op: "drop_device", t: t2, device: e.device })).ok, true);
    eq((await call(h, { op: "me", t: e.token })).error, "device");
    const other = await person(h, "coach");
    eq((await call(h, { op: "set_password", t: other.token, login, auth, kdf, wrap: "w" })).error, "login_taken");
    eq((await call(h, { op: "drop_device", t: other.token, device: r.device })).ok, true);
    eq((await call(h, { op: "me", t: t2 })).account, e.account, "on ne retire pas l'appareil d'un autre");
  });

  Deno.test("lien : regarder, entrer, refaire, couper", opt, async () => {
    const { coach, eleve, id, door } = await pair(h);
    const peek = await call(h, { op: "peek_link", door });
    eq([peek.space, peek.sealed, peek.opened], [id, "scelle", 1]);
    eq((await call(h, { op: "open_link", t: eleve.token, door })).role, "eleve", "rouvrir : rien ne change");
    eq((await call(h, { op: "peek_link", door })).opened, 1);
    eq((await call(h, { op: "open_link", t: coach.token, door })).role, "coach", "le coach ouvre son propre lien : il reste coach");
    eq((await call(h, { op: "peek_link", door: rnd(16) })).error, "link");
    eq((await call(h, { op: "new_link", t: eleve.token, id, door: rnd(16), sealed: "x" })).error, "space", "seul le coach fait des liens");
    const door2 = rnd(16);
    eq((await call(h, { op: "new_link", t: coach.token, id, door: door2, sealed: "neuf" })).ok, true);
    eq((await call(h, { op: "peek_link", door })).error, "link", "l'ancien lien est fermé");
    eq((await call(h, { op: "pull", t: eleve.token, s: [{ id, q: 1 }] })).s, [], "l'élève reste relié");
    eq((await call(h, { op: "kick", t: eleve.token, id })).error, "space");
    const k = await call(h, { op: "kick", t: coach.token, id });
    eq([k.ok, k.n], [true, 1]);
    eq((await call(h, { op: "pull", t: eleve.token, s: [{ id, q: 0 }] })).s, [{ id, gone: true }]);
    eq((await call(h, { op: "peek_link", door: door2 })).error, "link");
    const me = await call(h, { op: "me", t: coach.token });
    eq(me.spaces, [{ id, role: "coach", guests: [], others: 0 }]);
  });

  Deno.test("quelqu'un entre par le lien : l'élève l'apprend, le voit, et peut le couper ; pas l'inverse", opt, async () => {
    const { coach, eleve, id, door } = await pair(h);
    const wait = call(h, { op: "wait", t: eleve.token, s: [{ id, q: 1 }], ms: 20000 });
    const near = Date.now(), seen = await call(h, { op: "peek_link", door });
    eq([seen.last.on, Math.abs(seen.last.at - near) < 60000], ["iPhone", true], "ce qu'un inconnu lit : un appareil et une heure, jamais un nom");
    const x = await person(h, "eleve", { label: "Mac" });
    eq((await call(h, { op: "open_link", t: x.token, door })).role, "eleve");
    const [got] = (await wait).s;
    eq([got.id, got.q, got.more, got.r, got.g.on, Math.abs(got.g.at - near) < 60000], [id, 2, false, [], "Mac", true], "réveillé par son arrivée");
    eq((await call(h, { op: "pull", t: x.token, s: [{ id, q: 0 }] })).s[0].g, undefined, "entré après : il n'apprend rien de l'élève");
    eq((await call(h, { op: "pull", t: coach.token, s: [{ id, q: 0 }] })).s[0].g, undefined);
    eq((await call(h, { op: "me", t: eleve.token })).spaces.map((s: J) => [s.id, s.guests.map((g: J) => g.on)]), [[id, ["Mac"]]]);
    eq((await call(h, { op: "me", t: x.token })).spaces[0].guests, []);
    // Entré après elle, il ne peut pas la mettre dehors ; le coach et un inconnu n'ont pas ce bouton.
    eq((await call(h, { op: "cut_others", t: x.token, id })).n, 0);
    eq((await call(h, { op: "pull", t: eleve.token, s: [{ id, q: 0 }] })).s[0].gone, undefined, "elle est toujours là");
    eq((await call(h, { op: "cut_others", t: coach.token, id })).error, "space");
    eq((await call(h, { op: "cut_others", t: (await person(h, "eleve")).token, id })).error, "space");
    eq((await call(h, { op: "cut_others", t: rnd(), id })).error, "device");
    eq((await call(h, { op: "peek_link", door })).error, "link", "couper ferme aussi le lien");
    eq((await call(h, { op: "cut_others", t: eleve.token, id })).n, 1);
    eq((await call(h, { op: "pull", t: x.token, s: [{ id, q: 0 }] })).s, [{ id, cut: true, gone: true }], "coupé par l'élève : son appareil saura qu'il doit oublier ce qu'il a lu");
    eq((await call(h, { op: "pull", t: eleve.token, s: [{ id, q: 0 }] })).s[0].g, undefined, "plus personne à signaler");
    eq((await call(h, { op: "pull", t: coach.token, s: [{ id, q: 0 }] })).s[0].gone, undefined, "le coach reste relié");
  });

  Deno.test("un mot de passe ferme le lien : il faut se connecter ; un lien refait par le coach ouvre encore, le temps de s'installer", opt, async () => {
    const { coach, eleve, id, door } = await pair(h);
    const kdf = { v: 1, iter: 600000, salt: rnd(16) }, protect = (t: string) => call(h, { op: "set_password", t, login: hex(), kdf, auth: rnd(), wrap: "coffre" });
    // Le code de secours seul ne ferme rien ; le mot de passe, si.
    eq((await call(h, { op: "set_recovery", t: eleve.token, rec: rnd(), rec_wrap: "coffre" })).ok, true);
    eq((await call(h, { op: "peek_link", door })).sealed, "scelle");
    eq((await protect(eleve.token)).ok, true);
    const shut = await call(h, { op: "peek_link", door });
    eq([shut.space, shut.guarded, shut.opened, shut.sealed, shut.last], [id, true, 1, undefined, undefined], "plus rien de ce que le coach avait scellé");
    const x = await person(h, "eleve");
    eq((await call(h, { op: "open_link", t: x.token, door })).error, "guarded");
    eq((await call(h, { op: "pull", t: x.token, s: [{ id, q: 0 }] })).s, [{ id, gone: true }], "il n'est pas entré");
    eq((await call(h, { op: "open_link", t: eleve.token, door })).role, "eleve", "l'élève, elle, y est déjà");
    // Le coach redépose le même lien (son nom a changé) : toujours fermé.
    eq((await call(h, { op: "new_link", t: coach.token, id, door, sealed: "neuf", again: true })).ok, true);
    eq((await call(h, { op: "peek_link", door })).guarded, true);
    // Il le refait exprès : trois appareils, en une heure.
    const door2 = rnd(16);
    eq((await call(h, { op: "new_link", t: coach.token, id, door: door2, sealed: "refait", again: true })).ok, true);
    eq((await call(h, { op: "peek_link", door: door2 })).sealed, "refait");
    for (const n of [1, 2, 3]) eq((await call(h, { op: "open_link", t: (await person(h, "eleve")).token, door: door2 })).role, "eleve", `ouverture ${n}`);
    eq((await call(h, { op: "open_link", t: x.token, door: door2 })).error, "guarded", "la quatrième, non");
    const door3 = rnd(16);
    await call(h, { op: "new_link", t: coach.token, id, door: door3, sealed: "refait", again: true });
    eq((await call(h, { op: "open_link", t: (await person(h, "eleve")).token, door: door3 })).role, "eleve");
    await svc.sql`update coachpro_sync.links set opened_at = now() - interval '61 minutes' where space = ${id}`;
    eq((await call(h, { op: "peek_link", door: door3 })).guarded, true, "une heure plus tard, non plus");
    // Couper l'accès : plus d'élève, plus de mot de passe à demander, le lien neuf ouvre.
    eq((await call(h, { op: "kick", t: coach.token, id })).ok, true);
    const door4 = rnd(16);
    await call(h, { op: "new_link", t: coach.token, id, door: door4, sealed: "neuf" });
    eq((await call(h, { op: "open_link", t: x.token, door: door4 })).role, "eleve");
  });

  Deno.test("enregistrements : versions, conflits, ordre, effacement", opt, async () => {
    const { coach, eleve, id } = await pair(h);
    const a = rnd(), b = rnd();
    const p = await call(h, { op: "push", t: coach.token, s: id, r: [{ i: a, v: 0, b: "A1" }, { i: b, v: 0, b: "B1" }] });
    eq([p.q, p.r], [3, [{ i: a, v: 1 }, { i: b, v: 1 }]], "l'arrivée de l'élève a pris le premier numéro");
    const g = await call(h, { op: "pull", t: eleve.token, s: [{ id, q: 0 }] });
    eq(g.s, [{ q: 3, r: [{ b: "A1", d: false, i: a, v: 1 }, { b: "B1", d: false, i: b, v: 1 }], id, more: false }]);
    eq((await call(h, { op: "push", t: eleve.token, s: id, r: [{ i: a, v: 1, b: "A2" }] })).r, [{ i: a, v: 2 }]);
    const c = await call(h, { op: "push", t: coach.token, s: id, r: [{ i: a, v: 1, b: "A2 du coach" }, { i: b, v: 1, d: true }] });
    eq(c.r[0], { b: "A2", c: true, d: false, i: a, v: 2 }, "version dépassée : celle du serveur revient");
    eq(c.r[1], { i: b, v: 2 }, "le reste de l'envoi passe");
    const g2 = await call(h, { op: "pull", t: eleve.token, s: [{ id, q: 3 }] });
    eq(g2.s[0].r.map((x: J) => [x.i, x.v, x.d]), [[a, 2, false], [b, 2, true]]);
    eq((await call(h, { op: "pull", t: eleve.token, s: [{ id, q: g2.s[0].q }] })).s, []);
    const stranger = await person(h, "eleve");
    eq((await call(h, { op: "push", t: stranger.token, s: id, r: [{ i: a, v: 2, b: "pirate" }] })).error, "space");
    eq((await call(h, { op: "pull", t: stranger.token, s: [{ id, q: 0 }] })).s, [{ id, gone: true }]);
    eq((await call(h, { op: "pull", t: rnd(), s: [{ id, q: 0 }] })).error, "device");
    // Envoi d'un enregistrement que le serveur ne connaît pas (version > 0) : conflit « effacé », le téléphone le renvoie neuf.
    eq((await call(h, { op: "push", t: coach.token, s: id, r: [{ i: rnd(), v: 7, b: "x" }] })).r[0].c, true);
  });

  Deno.test("deux envois au même instant : un seul gagne, l'autre fusionne", opt, async () => {
    const { coach, eleve, id } = await pair(h);
    const i = rnd();
    const rs = await Promise.all(Array.from({ length: 8 }, (_, k) => call(h, { op: "push", t: k % 2 ? coach.token : eleve.token, s: id, r: [{ i, v: 0, b: "n" + k }] })));
    eq(rs.filter((r) => !r.r[0].c).length, 1);
    const seqs = await Promise.all(Array.from({ length: 20 }, () => call(h, { op: "push", t: coach.token, s: id, r: [{ i: rnd(), v: 0, b: "z" }] })));
    eq(new Set(seqs.map((s) => s.q)).size, 20, "numéros tous différents");
    const all = await call(h, { op: "pull", t: eleve.token, s: [{ id, q: 0 }] });
    eq(all.s[0].r.length, 21);
  });

  Deno.test("gros rattrapage : par lots, sans trou", opt, async () => {
    const { coach, eleve, id } = await pair(h);
    const body = "x".repeat(30000), want = new Set<string>();
    for (let k = 0; k < 4; k++) {
      const r = Array.from({ length: 30 }, () => ({ i: rnd(), v: 0, b: body }));
      r.forEach((x) => want.add(x.i));
      eq((await call(h, { op: "push", t: coach.token, s: id, r })).error, undefined);
    }
    let q = 0, n = 0, turns = 0;
    for (;;) {
      const g = await call(h, { op: "pull", t: eleve.token, s: [{ id, q }] });
      if (!g.s.length) break;
      turns++;
      n += g.s[0].r.length;
      g.s[0].r.forEach((x: J) => want.delete(x.i));
      q = g.s[0].q;
      if (!g.s[0].more) break;
      ok(turns < 20);
    }
    eq([n, want.size], [120, 0]);
    ok(turns >= 3, "plusieurs lots : " + turns);
  });

  Deno.test("attente : réveillée par l'autre téléphone, rend la main sinon", opt, async () => {
    const { coach, eleve, id } = await pair(h);
    const t0 = Date.now();
    const w = call(h, { op: "wait", t: coach.token, s: [{ id, q: 1 }, { id: coach.space, q: 0 }], ms: 20000 });
    await new Promise((r) => setTimeout(r, 250));
    await call(h, { op: "push", t: eleve.token, s: id, r: [{ i: rnd(), v: 0, b: "coucou" }] });
    const got = await w;
    ok(Date.now() - t0 < 2500, "réveil lent : " + (Date.now() - t0));
    eq(got.s[0].r[0].b, "coucou");
    eq((await call(h, { op: "wait", t: coach.token, s: [{ id, q: 0 }], ms: 20000 })).s[0].r.length, 1, "déjà du nouveau : réponse tout de suite");
    const t1 = Date.now();
    eq((await call(h, { op: "wait", t: coach.token, s: [{ id, q: got.s[0].q }], ms: 1000 })).s, []);
    ok(Date.now() - t1 >= 950 && Date.now() - t1 < 2500);
    // Par une autre instance du service (rien en mémoire commune) : la relecture de la base suffit.
    const w2 = call(h, { op: "wait", t: coach.token, s: [{ id, q: got.s[0].q }], ms: 20000 });
    await new Promise((r) => setTimeout(r, 200));
    const raw = await sha256hex(eleve.token);
    await svc.rpc("push", { t: raw, s: id, r: [{ i: rnd(), v: 0, b: "ailleurs" }] });
    eq((await w2).s[0].r[0].b, "ailleurs");
    // Accès coupé pendant l'attente : elle se réveille.
    const w3 = call(h, { op: "wait", t: eleve.token, s: [{ id, q: (await w2).s[0].q }], ms: 20000 });
    await new Promise((r) => setTimeout(r, 200));
    await call(h, { op: "delete_account", t: eleve.token });
    eq((await w3).error, "device");
  });

  Deno.test("passage vers l'icône : une seule fois, relisible par le même appareil", opt, async () => {
    const e = await person(h, "eleve");
    const pass = rnd();
    eq((await call(h, { op: "new_pass", t: e.token, pass, sealed: "paquet", mins: 60 })).ok, true);
    const t2 = rnd(), a = await call(h, { op: "open_pass", pass, token: t2, label: "iPhone" });
    eq([a.account, a.sealed, a.space, a.kind], [e.account, "paquet", e.space, "eleve"]);
    eq((await call(h, { op: "open_pass", pass, token: t2 })).device, a.device);
    eq((await call(h, { op: "open_pass", pass, token: rnd() })).error, "pass");
    for (let i = 0; i < 6; i++) await call(h, { op: "new_pass", t: e.token, pass: rnd(), sealed: "p", mins: 60 });
    const [{ n }] = await svc.sql`select count(*)::int as n from coachpro_sync.passes where account = ${e.account}`;
    ok(n <= 4, "passages gardés : " + n);
  });

  Deno.test("fichiers : envoyer, relire, refuser, effacer", opt, async () => {
    const { coach, eleve, id } = await pair(h);
    const i = rnd(), data = crypto.getRandomValues(new Uint8Array(50000));
    eq(await callFile(h, { op: "file_put", t: eleve.token, s: id, i }, data), { ok: true });
    const got = await callFile(h, { op: "file_get", t: coach.token, s: id, i });
    ok(got instanceof Uint8Array && got.length === 50000 && got[123] === data[123]);
    const stranger = await person(h, "coach");
    eq(await callFile(h, { op: "file_get", t: stranger.token, s: id, i }), { error: "space" });
    eq(await callFile(h, { op: "file_get", t: coach.token, s: id, i: rnd() }), { error: "file" });
    const before = (await svc.sql`select fbytes::int as f from coachpro_sync.spaces where id = ${id}`)[0].f;
    eq(before, 50000);
    eq((await call(h, { op: "file_del", t: eleve.token, s: id, i })).ok, true);
    eq((await svc.sql`select fbytes::int as f from coachpro_sync.spaces where id = ${id}`)[0].f, 0);
    eq(await callFile(h, { op: "file_get", t: coach.token, s: id, i }), { error: "file" });
  });

  Deno.test("compte effacé : l'élève emporte ses données, le coach laisse les siennes à l'élève", opt, async () => {
    const one = await pair(h);
    await call(h, { op: "push", t: one.eleve.token, s: one.id, r: [{ i: rnd(), v: 0, b: "santé" }] });
    await callFile(h, { op: "file_put", t: one.eleve.token, s: one.id, i: rnd() }, new Uint8Array(10));
    eq(await call(h, { op: "delete_account", t: one.eleve.token }), { ok: true, status: 200 });
    eq((await call(h, { op: "pull", t: one.coach.token, s: [{ id: one.id, q: 0 }] })).s, [{ id: one.id, gone: true }]);
    ok(![...svc.disk.keys()].some((k) => k.startsWith(one.id)), "fichiers effacés aussi");
    eq((await svc.sql`select count(*)::int as n from coachpro_sync.records where space = ${one.id}`)[0].n, 0);
    const two = await pair(h);
    eq((await call(h, { op: "delete_account", t: two.coach.token })).ok, true);
    eq((await call(h, { op: "pull", t: two.eleve.token, s: [{ id: two.id, q: 1 }] })).s, [], "l'espace vit encore pour l'élève");
    eq((await call(h, { op: "delete_account", t: two.eleve.token })).ok, true);
    eq((await svc.sql`select count(*)::int as n from coachpro_sync.spaces where id = ${two.id}`)[0].n, 0);
  });

  Deno.test("notifications : seulement entre gens reliés ; adresse morte oubliée", opt, async () => {
    const got: string[] = [];
    const srv = Deno.serve({ port: 0, hostname: "127.0.0.1", onListen: () => {} }, (r) => {
      got.push(r.headers.get("authorization")?.slice(0, 8) + " " + r.headers.get("topic"));
      return new Response(null, { status: r.url.endsWith("/mort") ? 410 : 201 });
    });
    const at = `http://127.0.0.1:${(srv.addr as Deno.NetAddr).port}`;
    const { coach, eleve, id } = await pair(h);
    eq((await call(h, { op: "push_set", t: eleve.token, endpoint: "https://exemple.fr/x" })).status, 400);
    eq((await call(h, { op: "push_set", t: eleve.token, endpoint: at + "/ok" })).device, eleve.device);
    const b = rnd(200);
    eq(await call(h, { op: "notify", t: coach.token, s: id, to: [{ d: eleve.device, b }], topic: "fil", urg: "high" }), { ok: true, sent: [eleve.device], off: [], status: 200 });
    eq(got, ["vapid t= fil"]);
    const stranger = await pair(h);
    eq((await call(h, { op: "notify", t: stranger.coach.token, s: id, to: [{ d: eleve.device, b }] })).error, "space");
    eq((await call(h, { op: "notify", t: stranger.coach.token, s: stranger.id, to: [{ d: eleve.device, b }] })).sent, [], "pas dans cet espace");
    await call(h, { op: "push_set", t: eleve.token, endpoint: at + "/mort" });
    eq((await call(h, { op: "notify", t: coach.token, s: id, to: [{ d: eleve.device, b }] })).off, [eleve.device]);
    eq((await call(h, { op: "notify", t: coach.token, s: id, to: [{ d: eleve.device, b }] })).sent, []);
    const k1 = (await call(h, { op: "vapid" })).key, k2 = (await call(h, { op: "vapid" })).key;
    ok(k1 === k2 && k1.length === 87, "clé publique stable");
    await srv.shutdown();
  });

  Deno.test("l'envoi prévient l'autre téléphone, une seule fois, et jamais à la place de ce qu'il range", opt, async () => {
    const got: string[] = [];
    const srv = Deno.serve({ port: 0, hostname: "127.0.0.1", onListen: () => {} }, (r) => {
      got.push(new URL(r.url).pathname + " " + r.headers.get("urgency"));
      return new Response(null, { status: 201 });
    });
    const at = `http://127.0.0.1:${(srv.addr as Deno.NetAddr).port}`;
    const { coach, eleve, id } = await pair(h);
    await call(h, { op: "push_set", t: coach.token, endpoint: at + "/coach" });
    const i = rnd(), n = { i, to: [{ d: coach.device, b: rnd(200) }], urg: "high" }, send = { op: "push", t: eleve.token, s: id, r: [{ i, v: 0, b: "message" }], n };
    const until = async (k: number) => { for (let j = 0; j < 60 && got.length < k; j++) await new Promise((r) => setTimeout(r, 25)); };
    eq((await call(h, send)).r[0].c, undefined, "rangé");
    await until(1);
    eq(got, ["/coach high"]);
    // La réponse s'est perdue, le téléphone renvoie : déjà rangé, rien de neuf à annoncer.
    ok((await call(h, send)).r[0].c, "déjà là");
    // Une annonce illisible, ou pour un enregistrement qui n'est pas dans l'envoi : ce qui est envoyé se range quand même.
    for (const bad of [{ i, to: [] }, { i: "?", to: n.to }, { ...n, i: rnd() }, "x"]) eq((await call(h, { ...send, r: [{ i: rnd(), v: 0, b: "x" }], n: bad })).r[0].c, undefined);
    await until(2);
    await new Promise((r) => setTimeout(r, 120));
    eq(got.length, 1, "une seule annonce");
    await srv.shutdown();
  });

  Deno.test("un coach et un élève sur le même appareil : chacun garde ses notifications", opt, async () => {
    const { coach, eleve } = await pair(h), at = "https://web.push.apple.com/" + rnd(), n = async () => (await svc.sql`select count(*)::int as n from coachpro_sync.pushes where endpoint = ${at}`)[0].n;
    await call(h, { op: "push_set", t: coach.token, endpoint: at });
    eq((await call(h, { op: "push_set", t: eleve.token, endpoint: at, keep: [coach.device] })).ok, true);
    eq(await n(), 2);
    // Sans rien garder : l'appareil a changé de mains, le compte d'avant n'y reçoit plus rien.
    await call(h, { op: "push_set", t: eleve.token, endpoint: at });
    eq(await n(), 1);
    eq((await call(h, { op: "push_set", t: eleve.token, endpoint: at, keep: ["x"] })).status, 400);
  });

  Deno.test("la base ne contient aucun jeton ni secret en clair", opt, async () => {
    const login = hex(), auth = rnd(), rec = rnd();
    const c = await person(h, "coach", { login, auth, kdf: { v: 1, iter: 600000, salt: rnd(16) }, wrap: "w", rec, rec_wrap: "r" });
    const id = crypto.randomUUID(), door = rnd(16), pass = rnd();
    await call(h, { op: "new_space", t: c.token, id });
    await call(h, { op: "new_link", t: c.token, id, door, sealed: "s" });
    await call(h, { op: "new_pass", t: c.token, pass, sealed: "s" });
    let dump = "";
    for (const t of ["accounts", "devices", "links", "passes", "tries", "spaces", "members"]) dump += JSON.stringify(await svc.sql.unsafe(`select * from coachpro_sync.${t}`));
    for (const [n, s] of Object.entries({ login, auth, rec, token: c.token, door, pass })) ok(!dump.includes(s), n + " en clair dans la base");
  });

  Deno.test("rôles publics : rien d'accessible", opt, async () => {
    for (const role of ["anon", "authenticated"]) {
      for (const q of ["select public.coachpro_sync('ping','{}')", "select * from coachpro_sync.accounts", "select coachpro_sync.op_vapid('{}')"]) {
        let refused = false;
        await svc.sql.begin(async (tx) => {
          await tx.unsafe(`set local role ${role}`);
          await tx.unsafe(q);
        }).catch((e: Error) => (refused = /permission denied/.test(e.message)));
        ok(refused, `${role} : ${q}`);
      }
    }
  });

  Deno.test("fin", opt, async () => {
    await svc.close();
  });
}
