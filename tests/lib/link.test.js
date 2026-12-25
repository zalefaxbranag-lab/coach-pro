// Les adresses qu'on s'envoie (src/lib/link.js), et ce que l'app sait de l'appareil (src/lib/device.js).
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { coachLink, passLink, realInvite, findLink, readPass, isLinked, secretIn } from "../../src/lib/link.js";
import { iconFollows, inAppBrowser, isIos, isIosHomeApp } from "../../src/lib/device.js";

const K = "AbCdEfGhIjKlMnOpQrStUv", BASE = "https://exemple.test/app/";

test("le lien d'un coach s'ouvre tel quel, et se retrouve au milieu d'un message", () => {
  const url = coachLink(K, "Léa", BASE);
  assert.equal(url, `${BASE}#/rejoindre?de=L%C3%A9a&k=${K}`);
  assert.deepEqual(findLink(url), { kind: "coach", secret: K, coach: "Léa", path: `/rejoindre?de=L%C3%A9a&k=${K}` });
  for (const said of [`Salut Nadia ! Voici ton app : ${url}`, `Ton app (${url}). À tout de suite`, `<a href="${url.replace(/&/g, "&amp;")}">Ouvrir</a>`, `« ${url} »`]) {
    const l = findLink(said);
    assert.ok(l, said);
    assert.equal(l.secret, K, said);
    assert.equal(l.coach, "Léa", said);
  }
  // Sans prénom : le lien marche quand même.
  assert.equal(findLink(coachLink(K, "", BASE)).path, `/rejoindre?k=${K}`);
});

test("un lien de connexion est reconnu, et jamais pris pour l'invitation d'un coach", () => {
  assert.deepEqual(findLink(`Ouvre ça : ${passLink(K, BASE)}`), { kind: "passage", secret: K, coach: "", path: `/passage?k=${K}` });
});

test("un lien coupé, une invitation de la démo ou n'importe quoi : pas de lien, pas d'erreur", () => {
  for (const t of ["", null, undefined, "bonjour", `${BASE}#/rejoindre?de=Lea&k=court`, `${BASE}#/passage?k=`, `${BASE}#/rejoindre?v=2&c=Lea`, `${BASE}#/rejoindre?de=%E0%A4%A&k=court`, "x".repeat(50000)]) assert.equal(findLink(t), null);
  assert.equal(realInvite({ v: "2", k: K }), null, "la démo porte sa version");
  assert.equal(realInvite({ i: "abc", k: K }), null);
  assert.equal(realInvite(undefined), null);
  assert.deepEqual(realInvite({ k: K, de: "  Léa\u0000  " }), { secret: K, coach: "Léa" });
});

test("touché avec le point ou la parenthèse de la phrase, le lien s'ouvre quand même ; coupé ou rallongé, jamais", () => {
  for (const end of [".", ")", " »", ",", "…", "?"]) assert.deepEqual(realInvite({ k: K + end, de: "Léa" }), { secret: K, coach: "Léa" }, end);
  for (const k of [K.slice(0, 21), `${K}x`, `${K}-`, "", "."]) { assert.equal(realInvite({ k }), null, k); assert.equal(secretIn(k), "", k); }
});

test("le passage vers l'icône se lit dans les cookies, et seulement s'il est entier", () => {
  assert.deepEqual(readPass(`autre=1; elan1-passage=suivi.${K}; x=2`), { ns: "suivi", secret: K });
  assert.deepEqual(readPass(`elan1-passage=pro.${K}`), { ns: "pro", secret: K });
  for (const jar of ["", `elan1-passage=demo.${K}`, "elan1-passage=pro.court", `pas-elan1-passage=pro.${K}`, `elan1-passage=pro.${K}xx`]) assert.equal(readPass(jar), null, jar);
});

test("les vrais espaces, et eux seuls, sont reliés", () => {
  assert.deepEqual(["pro", "suivi", "demo", "solo", "", null].map(isLinked), [true, true, false, false, false, false]);
});

const was = Object.getOwnPropertyDescriptor(globalThis, "navigator");
afterEach(() => { if (was) Object.defineProperty(globalThis, "navigator", was); else delete globalThis.navigator; delete globalThis.window; });
/** @param {string} userAgent @param {{ touch?: number, icon?: boolean }} [o] */
const on = (userAgent, { touch = 0, icon = false } = {}) => {
  Object.defineProperty(globalThis, "navigator", { value: { userAgent, maxTouchPoints: touch, standalone: icon }, configurable: true });
  globalThis.window = { matchMedia: () => ({ matches: icon }) };
};
const IPHONE = v => `Mozilla/5.0 (iPhone; CPU iPhone OS ${v.replace(".", "_")} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/${v} Mobile/15E148 Safari/604.1`;

test("iPhone : l'icône ne suit toute seule que depuis Safari 17.2", () => {
  for (const [v, yes] of [["16.4", false], ["17.0", false], ["17.1", false], ["17.2", true], ["18.0", true], ["26.1", true]]) { on(IPHONE(v)); assert.equal(iconFollows(), yes, v); }
  on(IPHONE("18.0"), { icon: true });
  assert.equal(iconFollows(), false, "déjà dans l'icône");
  assert.equal(isIosHomeApp(), true);
  // Chrome sur iPhone ne dit pas « Version/ » : on ne promet rien, on donne le lien à coller.
  on("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0 Mobile/15E148 Safari/604.1");
  assert.equal(iconFollows(), false);
  assert.equal(isIos(), true);
  // iPad : se présente comme un Mac, mais il a un écran tactile.
  on("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15", { touch: 5 });
  assert.equal(isIos(), true);
  on("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15");
  assert.equal(isIos(), false);
});

test("un lien ouvert dans Instagram, WhatsApp ou TikTok : l'app sait d'où faire sortir la personne", () => {
  on(`${IPHONE("18.0")} Instagram 350.0`); assert.equal(inAppBrowser(), "Instagram"); assert.equal(iconFollows(), false);
  on("Mozilla/5.0 (iPhone) [FBAN/FBIOS;FBAV/480.0]"); assert.equal(inAppBrowser(), "Facebook");
  on("Mozilla/5.0 (Linux; Android 14) musical_ly_2024"); assert.equal(inAppBrowser(), "TikTok");
  on("Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0 Mobile Safari/537.36 Telegram-Android/11.4"); assert.equal(inAppBrowser(), "Telegram");
  // Une app qui ne dit pas son nom ; l'icône de l'écran d'accueil, elle, n'écrit pas « Safari/ » non plus : ce n'est pas une app étrangère.
  const bare = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
  on(bare); assert.equal(inAppBrowser(), "cette app");
  on(bare, { icon: true }); assert.equal(inAppBrowser(), "");
  on("Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0 Mobile Safari/537.36"); assert.equal(inAppBrowser(), "cette app");
  on("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36"); assert.equal(inAppBrowser(), "");
  on(IPHONE("18.0")); assert.equal(inAppBrowser(), "");
});
