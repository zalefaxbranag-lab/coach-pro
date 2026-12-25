// Faux serveur de liaison (mêmes règles que relay/coachpro-sync/schema.sql), faux store et fausse base : deux téléphones dans un test.
export function fakeServer() {
  const spaces = new Map(), devices = new Map(), links = new Map(), files = new Map(), wakers = new Set();
  const S = { spaces, devices, links, files, down: false, dropAfter: 0, calls: /** @type {string[]} */ ([]), latency: 0, page: 60 };
  const member = (t, id) => { const d = devices.get(t), s = spaces.get(id); return d && s && s.members.has(d.account) ? s : null; };
  const ring = () => { for (const f of [...wakers]) f(); };
  /** Élève : le dernier entré par un lien après ce compte. */
  const guests = (s, account) => { const i = s.came.findIndex(c => c.account === account); return i < 0 ? [] : s.came.slice(i + 1).filter(c => s.members.has(c.account)); };
  const pull = (t, list) => {
    const out = [];
    let room = S.page;
    for (const { id, q } of list) {
      const s = member(t, id);
      if (!s) { out.push({ id, gone: true, ...(spaces.get(id)?.cut.has(devices.get(t).account) ? { cut: true } : {}) }); continue; }
      if (s.seq <= q) continue;
      if (room <= 0) { out.push({ id, q, more: true, r: [] }); continue; }
      const rows = [...s.recs].filter(([, r]) => r.seq > q).sort((a, b) => a[1].seq - b[1].seq), cut = rows.slice(0, room), more = rows.length > cut.length;
      room -= cut.length;
      const g = guests(s, devices.get(t).account).at(-1);
      out.push({ id, q: more ? cut[cut.length - 1][1].seq : s.seq, more, r: cut.map(([i, r]) => ({ i, v: r.v, d: r.d, b: r.b })), ...(g ? { g: { at: g.at, on: g.on } } : {}) });
    }
    return { s: out };
  };
  const ops = {
    new_account: a => { if (!devices.has(a.token)) { const account = `acc${devices.size}`; devices.set(a.token, { account, device: `dev${devices.size}` }); spaces.set(a.space, { seq: 0, recs: new Map(), came: [], cut: new Set(), members: new Map([[account, "moi"]]) }); } const d = devices.get(a.token); return { account: d.account, device: d.device, space: a.space }; },
    more_device: a => { const d = devices.get(a.t); devices.set(a.token, { account: d.account, device: `dev${devices.size}` }); return { ok: true }; },
    new_space: a => { const d = devices.get(a.t); if (!spaces.has(a.id)) spaces.set(a.id, { seq: 0, recs: new Map(), came: [], cut: new Set(), members: new Map([[d.account, "coach"]]) }); return { ok: true }; },
    new_link: a => { for (const [d, l] of [...links]) if (l.space === a.id && d !== a.door) links.delete(d); links.set(a.door, { space: a.id, sealed: a.sealed }); return { ok: true }; },
    drop_link: a => { for (const [d, l] of [...links]) if (l.space === a.id) links.delete(d); return { ok: true }; },
    leave_space: a => { const d = devices.get(a.t), s = spaces.get(a.id); if (s) { s.members.delete(d.account); if (!s.members.size) { spaces.delete(a.id); for (const [k, l] of [...links]) if (l.space === a.id) links.delete(k); } } return { ok: true }; },
    open_link: a => { const l = links.get(a.door), d = devices.get(a.t); if (!l) return { error: "link" }; const s = spaces.get(l.space); if (!s.members.has(d.account)) { s.members.set(d.account, "eleve"); s.came.push({ account: d.account, at: 1000 + s.came.length, on: "Mac" }); s.seq += 1; ring(); } return { space: l.space, sealed: l.sealed, role: "eleve", opened: 0 }; },
    cut_others: a => { const s = member(a.t, a.id); if (!s) return { error: "space" }; for (const [k, l] of [...links]) if (l.space === a.id) links.delete(k); for (const g of guests(s, devices.get(a.t).account)) { s.members.delete(g.account); s.cut.add(g.account); } s.seq += 1; ring(); return { ok: true }; },
    push: a => {
      const s = member(a.t, a.s); if (!s) return { error: "space" };
      const r = a.r.map(x => {
        const cur = s.recs.get(x.i);
        if ((cur ? cur.v : 0) !== x.v) return cur ? { i: x.i, v: cur.v, c: true, d: cur.d, b: cur.b } : { i: x.i, v: 0, c: true, d: true, b: "" };
        s.seq += 1; s.recs.set(x.i, { v: x.v + 1, seq: s.seq, d: !!x.d, b: x.d ? "" : x.b });
        return { i: x.i, v: x.v + 1 };
      });
      ring();
      return { q: s.seq, r };
    },
    pull: a => pull(a.t, a.s),
    kick: a => { const s = member(a.t, a.id); if (!s) return { error: "space" }; for (const [k, l] of [...links]) if (l.space === a.id) links.delete(k); for (const [k, r] of [...s.members]) if (r === "eleve") s.members.delete(k); ring(); return { ok: true }; },
    file_del: a => { files.delete(`${a.s}/${a.i}`); return { ok: true }; },
  };
  const api = {
    async call(op, a, o = {}) {
      S.calls.push(op);
      if (S.latency) await new Promise(r => setTimeout(r, Math.random() * S.latency));
      if (S.down) throw offline("coupé");
      if (a.t !== undefined && !devices.has(a.t)) return { error: "device" };
      if (op === "wait") {
        const now = pull(a.t, a.s);
        if (now.s.length) return now;
        await new Promise(res => { const t = setTimeout(done, 300); function done() { clearTimeout(t); wakers.delete(done); o.signal?.removeEventListener("abort", done); res(undefined); } wakers.add(done); o.signal?.addEventListener("abort", done); });
        if (o.signal?.aborted) throw offline("arrêté");
        if (S.down) throw offline("coupé");
        return pull(a.t, a.s);
      }
      const r = ops[op](JSON.parse(JSON.stringify(a)));
      if (S.dropAfter && Math.random() < S.dropAfter) throw offline("réponse perdue"); // fait là-bas, jamais su ici
      return JSON.parse(JSON.stringify(r));
    },
    async putFile(a, bytes) { if (S.down) throw offline("coupé"); files.set(`${a.s}/${a.i}`, new Uint8Array(bytes)); return { ok: true }; },
    async getFile(a) { if (S.down) throw offline("coupé"); return files.get(`${a.s}/${a.i}`) || null; },
  };
  return { ...S, set down(v) { S.down = v; ring(); }, get down() { return S.down; }, set dropAfter(v) { S.dropAfter = v; }, set latency(v) { S.latency = v; }, set page(v) { S.page = v; }, api, state: S };
}
export function offline(why) { const e = new Error(why); e.name = "Offline"; /** @type {any} */ (e).wait = 0; return e; }

export function fakeDb() {
  const kv = new Map(), rec = new Map(), copy = v => (v === undefined ? undefined : structuredClone(v));
  const put = o => { for (const k in o) if (o[k] === undefined) kv.delete(k); else kv.set(k, copy(o[k])); };
  return {
    SYNC_DB: "x", kv, rec,
    kvGet: async k => copy(kv.get(k)), kvSet: async (k, v) => put({ [k]: v }),
    readRecs: async ns => [...rec].filter(([k]) => k.startsWith(`${ns}|`)).map(([, v]) => copy(v)),
    saveRecs: async (l, o = {}) => { for (const r of l) rec.set(r.k, copy(r)); put(o); },
    dropRecs: async (p, o = {}) => { for (const k of [...rec.keys()]) if (k.startsWith(p)) rec.delete(k); put(o); },
  };
}
/** Le strict nécessaire de src/lib/store.js. `disk` : ce qui survivrait à une coupure. */
export function fakeStore(world) {
  const subs = new Set();
  const s = {
    ns: world.ns, world, disk: world, passive: false, full: false,
    has: () => !!s.world, get: () => s.world,
    update(_l, fn) { if (s.passive) return null; const n = fn(s.world); if (!n || n === s.world) return null; s.world = n; for (const f of [...subs]) f(n); return n; },
    subscribe(f) { subs.add(f); return () => subs.delete(f); },
    async persisted() { if (s.full) return false; s.disk = s.world; return true; },
  };
  return s;
}
export const later = ms => new Promise(r => setTimeout(r, ms));
/** Attend que `fn` soit vrai (ou échoue avec `what`). */
export async function until(fn, what, ms = 4000) {
  const end = Date.now() + ms;
  for (;;) { if (await fn()) return; if (Date.now() > end) throw new Error(`jamais : ${what}`); await later(15); }
}
