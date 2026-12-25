// @ts-check
// Le coach colle une vidéo, une visio, une page de paiement : l'élève doit pouvoir la toucher, et jamais ouvrir autre chose.
import { test } from "node:test";
import assert from "node:assert/strict";
import { linkParts } from "../../src/lib/links.js";

/** @param {string} s */
const hrefs = s => linkParts(s).flatMap(p => (typeof p === "string" ? [] : [p.href]));
/** @param {string} s */
const joined = s => linkParts(s).map(p => (typeof p === "string" ? p : p.text)).join("");

test("les liens qu'un coach colle vraiment, avec ou sans https", () => {
  for (const [s, href] of [
    ["https://youtu.be/dQw4w9WgXcQ", "https://youtu.be/dQw4w9WgXcQ"],
    ["Regarde : https://www.youtube.com/watch?v=abc&t=12s", "https://www.youtube.com/watch?v=abc&t=12s"],
    ["youtu.be/abc?si=X_y-9", "https://youtu.be/abc?si=X_y-9"],
    ["www.instagram.com/reel/abc/", "https://www.instagram.com/reel/abc/"],
    ["Visio ici : meet.google.com/abc-defg-hij à 18 h", "https://meet.google.com/abc-defg-hij"],
    ["Tu peux régler là : paypal.me/leacoach/60", "https://paypal.me/leacoach/60"],
    ["https://fr.wikipedia.org/wiki/Squat_(musculation)", "https://fr.wikipedia.org/wiki/Squat_(musculation)"],
    ["HTTPS://EXEMPLE.FR/Plan", "https://exemple.fr/Plan"],
  ]) assert.deepEqual(hrefs(s), [href], s);
});

test("la ponctuation de la phrase reste hors du lien, et rien ne se perd", () => {
  for (const s of ["Regarde https://youtu.be/abc.", "Tu as vu https://youtu.be/abc ?", "Tu as vu https://youtu.be/abc?", "(https://youtu.be/abc)", "« https://youtu.be/abc »", "https://youtu.be/abc, puis dis-moi.", "https://youtu.be/abc…", "Vidéo :\nhttps://youtu.be/abc\nBon courage !"]) {
    assert.deepEqual(hrefs(s), ["https://youtu.be/abc"], s);
    assert.equal(joined(s), s);
  }
  assert.deepEqual(hrefs("https://a.fr/1 et https://b.fr/2"), ["https://a.fr/1", "https://b.fr/2"]);
});

test("ce qui n'est pas un lien reste du texte", () => {
  for (const s of ["", "3.5/10 ce matin", "8.5/10", "3x10/jambe", "squat.Puis pompes/gainage", "lea@exemple.fr", "ecris a lea@exemple.fr/perso", "https://", "https://exemple", "www.", "javascript:alert(1)", "data:text/html,abc", "1h30.fr", "Repos 1.30 min"]) {
    assert.deepEqual(hrefs(s), [], s);
    assert.equal(joined(s), s);
  }
});

test("jamais une adresse déguisée", () => {
  for (const s of ["https://banque.fr@example.org/x", "https://banque.fr:pass@example.org/x"]) assert.deepEqual(hrefs(s), [], s);
});
