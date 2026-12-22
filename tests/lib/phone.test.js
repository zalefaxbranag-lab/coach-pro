// @ts-check
import test from "node:test";
import assert from "node:assert/strict";
import { cleanPhone, showPhone, worldDigits, worldPhone, homePhone, homeCode, codeOfTz, phoneExample, phoneOf, ownPhone, phoneOk, isFictional, fictionalPhone, telHref, smsHref, whatsappHref, phoneIn, phoneMatches } from "../../src/lib/phone.js";

const nb = (/** @type {string} */ s) => s.replace(/\u00a0/g, " ");

test("numéro : lu comme on l'écrit, refusé quand il manque des chiffres", () => {
  for (const [raw, want] of /** @type {[string, string|null][]} */ ([
    ["06 12 34 56 78", "0612345678"], ["06.12.34.56.78", "0612345678"], ["06-12-34-56-78", "0612345678"], ["0612345678", "0612345678"],
    ["+33 6 12 34 56 78", "+33612345678"], ["+33 (0)6 12 34 56 78", "+33612345678"], ["0033 6 12 34 56 78", "+33612345678"], ["+33 06 12 34 56 78", "+33612345678"],
    ["+41 79 123 45 67", "+41791234567"], ["0032 470 12 34 56", "+32470123456"], ["02 123 45 67", "021234567"], ["514 555 0123", "5145550123"], ["621 123 456", "621123456"],
    ["06 12 34 56 7", null], ["06 12 34 56", null], ["+33 6 12 34 56 7", null], ["06 12 34 56 78 9", null], ["120", null], ["", null], ["Nadia", null], ["06 12 34 56 78 (perso)", null], ["a@b.fr", null],
  ])) assert.equal(cleanPhone(raw), want, raw);
  assert.equal(cleanPhone(null), null);
  assert.equal(cleanPhone(612345678), "612345678");
});

test("numéro : affiché par deux, d'un seul tenant, indicatif à part", () => {
  assert.equal(nb(showPhone("0612345678")), "06 12 34 56 78");
  assert.equal(nb(showPhone("+33612345678")), "+33 6 12 34 56 78");
  assert.equal(nb(showPhone("+352621123456")), "+352 621 123 456", "coupé comme on l'écrit là-bas");
  assert.equal(nb(showPhone("+41791234567")), "+41 79 123 45 67");
  assert.equal(nb(showPhone("+32470123456")), "+32 470 12 34 56");
  assert.equal(nb(showPhone("+212612345678")), "+212 6 12 34 56 78");
  assert.equal(showPhone("0612345678").includes(" "), false, "un numéro ne se coupe pas en deux lignes");
  assert.equal(showPhone(null), "");
});

test("WhatsApp : la conversation du bon numéro, au format international du pays du coach", () => {
  assert.equal(worldDigits("0612345678"), "33612345678");
  assert.equal(worldDigits("0470123456", "32"), "32470123456");
  assert.equal(worldDigits("0791234567", "41"), "41791234567");
  assert.equal(worldDigits("5145550123", "1"), "15145550123");
  assert.equal(worldDigits("3331234567", "39"), "393331234567");
  assert.equal(worldDigits("0612345678", "39"), "390612345678", "en Italie, le 0 du début reste");
  assert.equal(worldDigits("0707123456", "225"), "2250707123456", "en Côte d'Ivoire aussi");
  assert.equal(worldDigits("0692123456"), "262692123456", "un mobile de La Réunion, écrit à la française");
  assert.equal(worldDigits("0696123456"), "596696123456");
  assert.equal(worldDigits("0262123456"), "262262123456", "un fixe de La Réunion");
  assert.equal(worldDigits("+41791234567"), "41791234567");
  assert.equal(whatsappHref("Salut !", "0612345678"), "https://wa.me/33612345678?text=Salut%20!");
  assert.equal(whatsappHref("Salut", null), "https://wa.me/?text=Salut");
  assert.equal(whatsappHref("Salut", "0639980012"), "https://wa.me/?text=Salut", "numéro de démo : on choisit le contact, WhatsApp n'affiche pas d'erreur");
  assert.equal(smsHref("Ça va ?", "0612345678"), "sms:0612345678?&body=%C3%87a%20va%20%3F");
  assert.equal(smsHref("Ça", null), "sms:?&body=%C3%87a");
  assert.equal(telHref("+33612345678"), "tel:+33612345678");
});

test("pays pas sûr : WhatsApp s'ouvre sans numéro, jamais chez un inconnu", () => {
  assert.equal(homeCode(null, "Europe/Paris", "Europe/Paris"), "33");
  assert.equal(homeCode(null, "Europe/Paris", "Indian/Reunion"), "33", "l'outre-mer s'écrit comme la France");
  assert.equal(homeCode(null, "Europe/Paris", "Africa/Casablanca"), "", "coach français en vacances au Maroc");
  assert.equal(whatsappHref("Salut", "0612345678", ""), "https://wa.me/?text=Salut");
  assert.equal(homeCode("+41791234567", "Europe/Paris", "Europe/Zurich"), "41", "son propre numéro dit son pays");
  assert.equal(homeCode("+262692123456", "Europe/Paris", "Indian/Reunion"), "33");
  assert.equal(homeCode("+46701234567", "Europe/Paris", "Europe/Stockholm"), "", "pays que l'app ne connaît pas");
  assert.equal(homeCode(null, "Europe/Stockholm", "Europe/Stockholm"), "");
  assert.equal(homeCode(null, "Europe/Paris", undefined), "");
  assert.equal(codeOfTz("Europe/Brussels"), "32");
  assert.equal(codeOfTz(undefined), "");
});

test("numéro donné à quelqu'un d'autre : avec l'indicatif ; relu chez soi : comme on l'écrit", () => {
  assert.equal(worldPhone("0612345678", "33"), "+33612345678");
  assert.equal(worldPhone("0692123456", "33"), "+262692123456");
  assert.equal(worldPhone("0612345678", ""), "0612345678", "pays inconnu : tel quel, rien d'inventé");
  assert.equal(worldPhone("+41791234567", "33"), "+41791234567");
  assert.equal(homePhone("+33612345678"), "0612345678");
  assert.equal(homePhone("+262692123456"), "0692123456");
  assert.equal(homePhone("+32470123456", "32"), "0470123456");
  assert.equal(homePhone("+32470123456", "33"), "+32470123456", "d'un autre pays : avec son indicatif");
  assert.equal(homePhone("+34612345678", "34"), "+34612345678", "pas de 0 en Espagne : tel quel");
  assert.equal(homePhone("0612345678"), "0612345678");
  assert.equal(phoneExample("Europe/Paris"), "06 12 34 56 78");
  assert.equal(phoneExample("Europe/Zurich"), "+41…");
  assert.equal(phoneExample(undefined), "06 12 34 56 78");
});

test("numéro noté sur une fiche : propre ou rien, celui de la démo n'est pas un vrai numéro", () => {
  assert.equal(phoneOf({ phone: "06 12 34 56 78" }), "0612345678");
  for (const bad of [null, undefined, {}, { phone: null }, { phone: 12 }, { phone: { a: 1 } }, { phone: "bonjour" }, { phone: "javascript:alert(1)" }]) assert.equal(phoneOf(/** @type {any} */ (bad)), null);
  assert.equal(isFictional(fictionalPhone(7)), true);
  assert.equal(isFictional("+33639980007"), true);
  assert.equal(isFictional("0639970007"), false);
  assert.equal(ownPhone({ phone: fictionalPhone(1) }), null);
  assert.equal(ownPhone({ phone: "0612345678" }), "0612345678");
  assert.equal(phoneOk(""), true);
  assert.equal(phoneOk("  "), true);
  assert.equal(phoneOk("06 12"), false);
  assert.equal(phoneOk("06 12 34 56 78"), true);
});

test("numéro au milieu d'une ligne : trouvé, sans manger le prix d'à côté", () => {
  /** @param {string} s */
  const f = s => { const r = phoneIn(s); return r && [r.phone, r.rest.replace(/\s+/g, " ").trim()]; };
  assert.deepEqual(f("Nadia 06 12 34 56 78 120 €"), ["0612345678", "Nadia 120 €"]);
  assert.deepEqual(f("Nadia +33 6 12 34 56 78"), ["+33612345678", "Nadia"]);
  assert.deepEqual(f("Marc 0041 79 123 45 67"), ["+41791234567", "Marc"]);
  assert.equal(f("Marc 120 €"), null);
  assert.equal(f("né le 12/03/1990"), null);
  // Hors de France aussi : le numéro s'arrête où il est complet.
  assert.deepEqual(f("+41 79 123 45 67 120 €"), ["+41791234567", "120 €"]);
  assert.deepEqual(f("0032 470 12 34 56 80€"), ["+32470123456", "80€"]);
  assert.deepEqual(f("+352 26 12 34 56 120 €"), ["+35226123456", "120 €"]);
  assert.deepEqual(f("+1 514 555 0123 200"), ["+15145550123", "200"]);
  assert.deepEqual(f("+33 (0)6 12 34 56 78 90"), ["+33612345678", "90"]);
  assert.deepEqual(f("00 33 6 12 34 56 78"), ["+33612345678", ""]);
  // Écrit comme en Suisse ou en Belgique, sans indicatif.
  assert.deepEqual(f("Nadia 079 123 45 67 120 €"), ["0791234567", "Nadia 120 €"]);
  assert.deepEqual(f("Marc 0470 12 34 56, 90"), ["0470123456", "Marc , 90"]);
});

test("chercher par numéro : entier ou la fin, toutes les écritures ; jamais sur trois chiffres ni sur un mot", () => {
  const home = "0639980123", away = "+41791234567", intl = "+33639980123";
  for (const q of ["06 39 98 01 23", "0639980123", "+33 6 39 98 01 23", "0033639980123", "+33 (0)6 39 98 01 23", "06.39.98.01.23", "98 01 23", "0123", "01 23"]) {
    assert.ok(phoneMatches(home, q), `${q} → ${home}`);
    assert.ok(phoneMatches(intl, q), `${q} → ${intl}`);
  }
  for (const q of ["+41 79 123 45 67", "0041 79 123 45 67", "079 123 45 67", "4567"]) assert.ok(phoneMatches(away, q), `${q} → ${away}`);
  for (const q of ["", "   ", "123", "Julie", "78 kg", "06 39 98 01 24", "+41 6 39 98 01 24", "retard"]) assert.ok(!phoneMatches(home, q), `« ${q} » trouve ${home}`);
  assert.ok(!phoneMatches(null, "0639980123") && !phoneMatches(undefined, "0639980123") && !phoneMatches("", "0639980123"));
});
