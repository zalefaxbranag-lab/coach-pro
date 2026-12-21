// @ts-check
// « Retour » de l'app après un retour du navigateur : jamais de sortie de l'app (about:blank), rang gardé dans
// history.state, repli sur le parent logique.
import { test } from "node:test";
import assert from "node:assert/strict";
import { hashHistory, parentOf, onBackGesture } from "../../src/lib/nav.js";

/** Onglet simulé : l'entrée 0 est la page d'avant (hors de l'app). @param {string} hash */
function tab(hash) {
  /** @type {{ url: string, state: any }[]} */
  const entries = [{ url: "about:blank", state: null }, { url: hash, state: null }];
  let i = 1;
  let backs = 0;
  const win = {
    location: { get hash() { return entries[i].url.startsWith("#") ? entries[i].url : ""; } },
    history: {
      get state() { return entries[i].state; },
      /** @param {any} s @param {string} _t @param {string} [url] */
      pushState(s, _t, url) { entries.splice(i + 1); entries.push({ url: url ?? entries[i].url, state: structuredClone(s) }); i++; },
      /** @param {any} s @param {string} _t @param {string} [url] */
      replaceState(s, _t, url) { entries[i] = { url: url ?? entries[i].url, state: structuredClone(s) }; },
      back() { backs++; if (i > 0) i--; },
    },
  };
  return {
    win: /** @type {any} */ (win),
    get url() { return entries[i].url; },
    get length() { return entries.length; },
    get backs() { return backs; },
    /** Lien tapé à la main ou hash changé hors de l'app : nouvelle entrée sans rang. @param {string} h */
    type(h) { entries.splice(i + 1); entries.push({ url: h, state: null }); i++; },
    browserBack() { i--; },
    browserForward() { i++; },
  };
}

test("scénario de la revue : lien direct, « Modifier », retour du navigateur, « Retour » de l'app → repli, pas about:blank", () => {
  const t = tab("#/coach/eleve/julie");
  let changes = 0;
  const nav = hashHistory(t.win, () => changes++);
  assert.equal(nav.index, 0);
  nav.go("/coach/programme/prg_julie");
  assert.equal(t.url, "#/coach/programme/prg_julie");
  assert.equal(nav.index, 1);
  t.browserBack(); nav.sync(); // glisser depuis le bord
  assert.equal(t.url, "#/coach/eleve/julie");
  assert.equal(nav.index, 0, "le rang suit le retour du navigateur");
  nav.back("/coach/eleves");
  assert.equal(t.url, "#/coach/eleves", "repli de la vue, en remplacement");
  assert.equal(t.backs, 0, "aucun history.back() vers la page d'avant");
  assert.ok(changes >= 3);
});

test("« Retour » avec une entrée de l'app derrière : history.back()", () => {
  const t = tab("#/coach");
  const nav = hashHistory(t.win, () => {});
  nav.go("/coach/eleves");
  nav.go("/coach/eleve/julie");
  nav.back("/coach/eleves");
  assert.equal(t.backs, 1);
  nav.sync();
  assert.equal(t.url, "#/coach/eleves");
  assert.equal(nav.index, 1);
});

test("rechargement : le rang est relu dans history.state", () => {
  const t = tab("#/coach");
  const a = hashHistory(t.win, () => {});
  a.go("/coach/eleves");
  const b = hashHistory(t.win, () => {}); // nouvelle page, même entrée
  assert.equal(b.index, 1);
  b.back("/");
  assert.equal(t.backs, 1, "retour dans l'app, pas un repli");
});

test("lien tapé à la main : compte comme la première entrée (au pire un repli, jamais une sortie)", () => {
  const t = tab("#/coach");
  const nav = hashHistory(t.win, () => {});
  nav.go("/coach/eleves");
  t.type("#/coach/eleve/julie"); nav.sync();
  assert.equal(nav.index, 0);
  nav.back("/coach/eleves");
  assert.equal(t.backs, 0);
  assert.equal(t.url, "#/coach/eleves");
});

test("go() vers l'URL courante n'empile rien ; replace garde le rang", () => {
  const t = tab("#/coach");
  const nav = hashHistory(t.win, () => {});
  nav.go("/coach");
  assert.equal(t.length, 2);
  nav.go("/coach/eleves");
  nav.go("/coach/eleves");
  assert.equal(t.length, 3);
  nav.go("/coach/reglages", true);
  assert.equal(t.length, 3);
  assert.equal(nav.index, 1);
  assert.equal(t.url, "#/coach/reglages");
});

test("parent logique", () => {
  assert.equal(parentOf("/coach/eleve/julie"), "/coach");
  assert.equal(parentOf("/eleve/seance/x?y=1"), "/eleve");
  assert.equal(parentOf("/coach"), "/");
  assert.equal(parentOf("/", "/"), "/");
});

test("N-11 : geste retour avec une feuille ouverte : la feuille se ferme, l'écran reste (jamais « #/ »)", () => {
  const t = tab("#/");
  let changes = 0;
  const nav = hashHistory(t.win, () => changes++);
  nav.go("/coach"); // « Je suis coach »
  nav.go("/coach/eleves", true); // onglets : en remplacement
  nav.go("/coach", true);
  const before = t.length;
  let closed = 0;
  const off = onBackGesture(() => { closed++; return true; });
  t.browserBack(); nav.pop(); // glisser depuis le bord, feuille « Répondre » ouverte
  assert.equal(closed, 1, "la feuille du dessus se ferme");
  assert.equal(t.url, "#/coach", "l'écran reste");
  assert.equal(nav.index, 1, "même rang");
  assert.equal(nav.path(), "/coach");
  assert.equal(t.length, before, "aucune entrée en plus");
  nav.sync(); // le `hashchange` qui suit ne change rien
  assert.equal(nav.path(), "/coach");
  off();
  // Feuille fermée : le geste retour revient à l'entrée d'avant, comme avant.
  t.browserBack(); nav.pop();
  assert.equal(t.url, "#/");
  assert.equal(nav.index, 0);
  assert.equal(closed, 1);
});

test("N-11 : « Retour » de l'app et geste « suivant » ne sont jamais retenus par une feuille ; la plus récente d'abord", () => {
  const t = tab("#/coach");
  const nav = hashHistory(t.win, () => {});
  nav.go("/coach/eleves");
  nav.go("/coach/eleve/julie");
  /** @type {string[]} */
  const calls = [];
  const offA = onBackGesture(() => { calls.push("A"); return true; });
  const offB = onBackGesture(() => { calls.push("B"); return true; });
  t.browserBack(); nav.pop();
  assert.deepEqual(calls, ["B"], "la feuille du dessus seulement");
  assert.equal(nav.path(), "/coach/eleve/julie");
  nav.back("/coach"); nav.pop(); // bouton Retour de l'app (une feuille qui navigue, par exemple)
  assert.deepEqual(calls, ["B"]);
  assert.equal(nav.path(), "/coach/eleves");
  t.browserForward(); nav.pop();
  assert.deepEqual(calls, ["B"], "le geste « suivant » navigue");
  assert.equal(nav.path(), "/coach/eleve/julie");
  offB(); offA();
});
