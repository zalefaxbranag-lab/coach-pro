import { test } from "node:test";
import assert from "node:assert/strict";
import { createAccounts } from "../../src/sync/account.js";
import { b64u, random, uuid } from "../../src/sync/bytes.js";
import { linkSecret, sealBox, secretKeys } from "../../src/sync/crypt.js";
import { fakeDb, offline } from "./faux.js";

/** Le serveur de comptes, en petit (mêmes règles que relay/coachpro-sync/schema.sql). */
function server() {
  const accounts = [], devices = new Map(), links = new Map(), passes = new Map(), S = { calls: [], lose: 0, down: false };
  const of = t => { const d = devices.get(t); return d && accounts.find(a => a.id === d.account); };
  /** L'élève a mis un mot de passe : le lien seul n'ouvre plus rien, sauf refait exprès par le coach (`again`). */
  const shut = l => !(l.again && !l.opened) && [...l.in].some(id => accounts.find(a => a.id === id)?.login);
  const device = (a, tk, label) => { if (!devices.has(tk)) devices.set(tk, { id: uuid(), account: a.id, label }); return devices.get(tk).id; };
  const ops = {
    new_account: a => {
      const was = of(a.token);
      if (was && was.space === a.space) return { account: was.id, device: devices.get(a.token).id, space: was.space };
      if (a.login && accounts.some(x => x.login === a.login)) return { error: "login_taken" };
      const x = { id: uuid(), kind: a.kind, space: a.space, login: a.login, kdf: a.kdf, auth: a.auth, wrap: a.wrap };
      accounts.push(x);
      return { account: x.id, device: device(x, a.token, a.label), space: a.space };
    },
    login_params: a => ({ kdf: accounts.find(x => x.login === a.login)?.kdf || { v: 1, iter: 600000, salt: b64u(random(16)) } }),
    login: a => { const x = accounts.find(y => y.login === a.login && y.auth === a.auth); return x ? { account: x.id, kind: x.kind, device: device(x, a.token, a.label), space: x.space, wrap: x.wrap } : { error: "login" }; },
    recover: a => { const x = accounts.find(y => y.rec === a.rec); return x ? { account: x.id, kind: x.kind, device: device(x, a.token, a.label), space: x.space, wrap: x.rec_wrap } : { error: "login" }; },
    set_password: a => { const x = of(a.t); if (!x) return { error: "device" }; if (accounts.some(y => y !== x && y.login === a.login)) return { error: "login_taken" }; Object.assign(x, { login: a.login, kdf: a.kdf, auth: a.auth, wrap: a.wrap }); return { ok: true }; },
    set_recovery: a => { const x = of(a.t); if (!x) return { error: "device" }; Object.assign(x, { rec: a.rec, rec_wrap: a.rec_wrap }); return { ok: true }; },
    peek_link: a => { const l = links.get(a.door); if (!l) return { error: "link" }; return shut(l) ? { space: l.space, guarded: true, opened: l.opened } : { space: l.space, sealed: l.sealed, opened: l.opened, ...(l.opened ? { last: { at: 5, on: "iPhone" } } : {}) }; },
    open_link: a => { const l = links.get(a.door), x = of(a.t); if (!x) return { error: "device" }; if (!l) return { error: "link" }; if (!l.in.has(x.id) && shut(l)) return { error: "guarded" }; if (!l.in.has(x.id)) { l.in.add(x.id); l.opened++; } return { space: l.space, sealed: l.sealed, role: "eleve", opened: l.opened }; },
    new_pass: a => { const x = of(a.t); if (!x) return { error: "device" }; passes.set(a.pass, { account: x.id, sealed: a.sealed, used: "" }); return { ok: true }; },
    open_pass: a => { const p = passes.get(a.pass); if (!p || (p.used && p.used !== a.token)) return { error: "pass" }; p.used = a.token; const x = accounts.find(y => y.id === p.account); return { account: x.id, kind: x.kind, device: device(x, a.token, a.label), space: x.space, sealed: p.sealed }; },
    drop_device: a => { const x = of(a.t); if (!x) return { error: "device" }; if (!a.device) devices.delete(a.t); else for (const [t, d] of devices) if (d.id === a.device && d.account === x.id) devices.delete(t); return { ok: true }; },
    delete_account: a => { const x = of(a.t); if (!x) return { error: "device" }; accounts.splice(accounts.indexOf(x), 1); for (const [t, d] of [...devices]) if (d.account === x.id) devices.delete(t); return { ok: true }; },
    me: a => { const x = of(a.t); return x ? { account: x.id, kind: x.kind, password: !!x.login, devices: [...devices.values()].filter(d => d.account === x.id) } : { error: "device" }; },
  };
  return { S, accounts, devices, links, async call(op, a) {
    S.calls.push([op, a]);
    if (S.down) throw offline("coupé");
    const r = JSON.parse(JSON.stringify(ops[op](a)));
    if (S.lose > 0) { S.lose--; throw offline("réponse perdue"); }
    return r;
  } };
}
const phone = srv => { const db = fakeDb(); return { db, ...createAccounts({ db, call: srv.call, label: () => "iPhone" }) }; };
async function invite(srv, name = "Nadia") {
  const secret = linkSecret(), { door, key } = await secretKeys(secret, "lien"), s = uuid();
  srv.links.set(door, { space: s, opened: 0, in: new Set(), sealed: await sealBox(key, "lien", { s, k: b64u(random(32)), c: `cli_${name}`, n: name, by: { firstName: "Léa" } }) });
  return { secret, s };
}
const PASS = { mail: " Lea@Exemple.FR ", password: "motdepasse solide" };

test("le coach crée son compte : ni l'e-mail ni le mot de passe ne partent ; un second téléphone retrouve la même clé", async () => {
  const srv = server(), a = phone(srv), r = await a.create(PASS);
  assert.equal(r.acct.state, "ok");
  assert.deepEqual([r.acct.ns, r.acct.role, r.acct.mail], ["pro", "coach", "lea@exemple.fr"]);
  assert.ok(!/exemple|motdepasse/i.test(JSON.stringify(srv.S.calls)), "rien de lisible n'est parti");
  const b = phone(srv), l = await b.login({ mail: "lea@exemple.fr", password: PASS.password });
  assert.deepEqual([l.acct.ns, l.acct.master, l.acct.space, l.acct.mail], ["pro", r.acct.master, r.acct.space, "lea@exemple.fr"]);
  assert.notEqual(l.acct.token, r.acct.token);
  assert.equal((await b.login({ mail: "lea@exemple.fr", password: "autre chose" })).error, "login");
  assert.equal((await phone(srv).create(PASS)).error, "login_taken");
  assert.equal((await phone(srv).read("pro")), null);
});

test("réponse perdue à la création : on réessaie (même avec un autre mot de passe), un seul compte, et c'est le dernier mot de passe qui ouvre", async () => {
  const srv = server(), a = phone(srv);
  srv.S.lose = 1;
  await assert.rejects(a.create({ mail: "lea@exemple.fr", password: "premier essai" }), { name: "Offline" });
  assert.equal((await a.read("pro")).state, "pending");
  const r = await a.create({ mail: "lea@exemple.fr", password: "second essai" });
  assert.equal(r.acct.state, "ok");
  assert.equal(srv.accounts.length, 1);
  assert.equal((await phone(srv).login({ mail: "lea@exemple.fr", password: "premier essai" })).error, "login");
  assert.equal((await phone(srv).login({ mail: "lea@exemple.fr", password: "second essai" })).acct.master, r.acct.master);
});

test("réponse perdue à la connexion : le nouvel essai ne laisse pas d'appareil fantôme", async () => {
  const srv = server(), a = phone(srv), b = phone(srv);
  await a.create(PASS);
  srv.S.lose = 0;
  const real = srv.call;
  let once = true;
  srv.call = async (op, x) => { const r = await real(op, x); if (op === "login" && once) { once = false; throw offline("perdue"); } return r; };
  const c = { db: b.db, ...createAccounts({ db: b.db, call: (op, x) => srv.call(op, x), label: () => "iPhone" }) };
  await assert.rejects(c.login(PASS));
  assert.ok((await c.login(PASS)).acct);
  assert.equal(srv.devices.size, 2);
});

test("code de secours : mot de passe oublié, tout revient ; un code neuf remplace l'ancien", async () => {
  const srv = server(), a = phone(srv), r = await a.create(PASS), { code } = await a.newRecovery("pro");
  assert.match(code, /^[0-9A-Z]{5}(-[0-9A-Z]{5}){4}$/);
  assert.equal((await phone(srv).recover(` ${code.toLowerCase().replace(/0/g, "o")} `)).acct.master, r.acct.master);
  const next = await a.newRecovery("pro");
  assert.equal((await phone(srv).recover(code)).error, "login");
  assert.ok((await phone(srv).recover(next.code)).acct);
  assert.equal((await phone(srv).recover("ABC")).error, "code");
});

test("l'élève ouvre le lien : aucun champ à remplir, son compte est relié au bon espace ; rouvert, c'est le même", async () => {
  const srv = server(), { secret, s } = await invite(srv), p = phone(srv);
  const seen = await p.peek(secret);
  assert.deepEqual([seen.box.n, seen.box.by.firstName, seen.opened], ["Nadia", "Léa", 0]);
  srv.S.lose = 1; // la réponse de la création se perd
  await assert.rejects(p.join(secret));
  const r = await p.join(secret);
  assert.deepEqual([r.acct.ns, r.acct.follow.s, r.acct.follow.c, r.opened], ["suivi", s, "cli_Nadia", 1]);
  assert.equal(srv.accounts.length, 1);
  assert.deepEqual(Object.keys((await p.db.kvGet("side:suivi"))[r.acct.space]), ["x-space:cli_Nadia"]);
  assert.equal((await p.join(secret)).again, true);
  assert.equal((await p.opened(secret)).account, r.acct.account);
  assert.equal(srv.accounts.length, 1);
  // Un autre lien, d'un autre suivi : on ne mélange rien.
  const other = await invite(srv, "Paul"), o = await p.join(other.secret);
  assert.deepEqual([o.error, o.box.n], ["other", "Paul"]);
  assert.equal((await p.join(linkSecret())).error, "link");
  assert.equal((await phone(srv).peek(linkSecret())).error, "link");
});

test("le coach refait son lien : le même compte y revient, avec l'accès ; espace repris à neuf : ce que le téléphone garde y repartira", async () => {
  const srv = server(), { secret, s } = await invite(srv), p = phone(srv), a = (await p.join(secret)).acct;
  // Même suivi, lien neuf (l'ancien ne marche plus).
  const next = linkSecret(), k = await secretKeys(next, "lien"), first = [...srv.links.keys()][0], was = srv.links.get(first), box = { s, k: b64u(random(32)), c: "cli_Nadia", n: "Nadia", by: { firstName: "Léa" } };
  srv.links.delete(first);
  srv.links.set(k.door, { ...was, in: new Set(), sealed: await sealBox(k.key, "lien", box) });
  p.db.rec.set(`suivi|${s}|x`, { k: `suivi|${s}|x`, id: "client", o: "x", v: 1, s: true, b: {} });
  const r = await p.join(next);
  assert.deepEqual([r.again, r.acct.account, r.acct.token], [true, a.account, a.token]);
  assert.equal(srv.links.get(k.door).in.size, 1);
  assert.equal(p.db.rec.size, 1, "même espace : ce qui est connu le reste");
  assert.equal((await p.opened(next)).account, a.account);
  assert.equal(srv.accounts.length, 1);
  // Un espace neuf pour le même élève.
  const s2 = uuid(), n2 = linkSecret(), k2 = await secretKeys(n2, "lien");
  srv.links.set(k2.door, { space: s2, opened: 0, in: new Set(), sealed: await sealBox(k2.key, "lien", { ...box, s: s2 }) });
  const r2 = await p.join(n2);
  assert.deepEqual([r2.again, r2.acct.follow.s], [true, s2]);
  assert.equal((await p.db.kvGet("side:suivi"))[a.space]["x-space:cli_Nadia"].id, s2);
  assert.equal(p.db.rec.size, 0, "rien de connu là-bas : tout repart");
  assert.equal((await p.join(linkSecret())).error, "link");
});

test("de Safari à l'icône : le passage ouvre le même compte, une seule fois", async () => {
  const srv = server(), { secret } = await invite(srv), safari = phone(srv), a = (await safari.join(secret)).acct;
  const pass = await safari.newPass("suivi"), icone = phone(srv);
  assert.equal(srv.S.calls.at(-1)[1].mins, 11520, "le temps de revenir ajouter l'icône");
  await safari.newPass("suivi", 15);
  assert.equal(srv.S.calls.at(-1)[1].mins, 15);
  srv.S.lose = 1;
  await assert.rejects(icone.openPass(pass));
  const r = await icone.openPass(pass); // réponse perdue : le même appareil peut relire
  assert.deepEqual([r.acct.account, r.acct.master, r.acct.space], [a.account, a.master, a.space]);
  assert.equal((await phone(srv).openPass(pass)).error, "pass");
  assert.equal(srv.devices.size, 2);
});

test("se déconnecter oublie le compte ici ; l'effacer l'efface partout", async () => {
  const srv = server(), a = phone(srv), b = phone(srv);
  await a.create(PASS); await b.login(PASS);
  assert.equal((await a.me("pro")).devices.length, 2);
  await b.leave("pro");
  assert.equal(await b.read("pro"), null);
  assert.equal((await a.me("pro")).devices.length, 1);
  assert.deepEqual(await a.destroy("pro"), {});
  assert.equal(srv.accounts.length, 0);
  assert.equal(await a.read("pro"), null);
});

test("mot de passe choisi : le lien seul n'ouvre plus le suivi à personne d'autre, et ne dit plus de qui il parle", async () => {
  const srv = server(), { secret, s } = await invite(srv), nadia = phone(srv), a = (await nadia.join(secret)).acct;
  const seen = await phone(srv).peek(secret);
  assert.deepEqual([seen.opened, seen.last, seen.space, seen.box.n], [1, { at: 5, on: "iPhone" }, s, "Nadia"], "sans mot de passe : ouvert une fois, et où");
  await nadia.setPassword("suivi", { mail: "nadia@exemple.fr", password: "motdepasse solide" });
  const x = phone(srv), shut = await x.peek(secret);
  assert.deepEqual([shut.guarded, shut.space, shut.box, shut.last], [true, s, undefined, undefined]);
  assert.equal((await x.join(secret)).error, "guarded");
  assert.equal(await x.opened(secret), null);
  // Elle, chez elle, n'est pas gênée ; ailleurs, son mot de passe la ramène au même compte.
  assert.equal((await nadia.join(secret)).again, true);
  assert.equal((await x.login({ mail: "nadia@exemple.fr", password: "motdepasse solide" })).acct.account, a.account);
  // Le coach refait son lien : sur son téléphone déjà relié, il passe tout seul ; ce téléphone suit quelqu'un d'autre : rien ne se mélange.
  const next = linkSecret(), k = await secretKeys(next, "lien"), first = [...srv.links.keys()][0], was = srv.links.get(first);
  srv.links.set(k.door, { ...was, opened: 1, sealed: await sealBox(k.key, "lien", { s, k: b64u(random(32)), c: "cli_Nadia", n: "Nadia", by: { firstName: "Léa" } }) });
  assert.equal((await nadia.peek(next)).guarded, true);
  assert.deepEqual([(await nadia.join(next)).again, (await nadia.opened(next)).account], [true, a.account]);
  const paul = phone(srv), his = await invite(srv, "Paul");
  await paul.join(his.secret);
  assert.equal((await paul.join(next)).error, "guarded");
  assert.equal((await paul.opened(his.secret)).follow.c, "cli_Paul", "son suivi à lui n'a pas bougé");
  // Refait pour un téléphone neuf, mot de passe oublié : il ouvre.
  srv.links.set(k.door, { ...srv.links.get(k.door), opened: 0, again: true });
  assert.equal((await phone(srv).join(next)).acct.follow.s, s);
});
