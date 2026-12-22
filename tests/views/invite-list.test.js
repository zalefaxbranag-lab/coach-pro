// Lire une liste d'élèves collée telle quelle (src/views/coach/invite-list.js) : ce que l'app comprend, ce qu'elle range en
// note privée faute de mieux, et ce qu'elle refuse de cocher toute seule. Chaque liste est une vraie façon d'écrire : notes, tableur, conversation.
import { test } from "node:test";
import assert from "node:assert/strict";
import { LIST_MAX, readList, replaceLines, splitName, splitPeople } from "../../src/views/coach/invite-list.js";

/** @typedef {import("../../src/views/coach/invite-list.js").Person} Person */
/** « Prénom | Nom · numéro · prix formule ×séances · objectif · format · !doute ~qui · (en note) ». @param {Person} p */
const say = p => [`${p.firstName} | ${p.lastName}`.trim(), p.phone, p.price === null && !p.formula ? "" : `${p.price ?? "?"}${p.formula ? ` ${p.formula}` : ""}${p.sessions ? ` ×${p.sessions}` : ""}`,
  p.goal, p.format, p.issue ? `!${p.issue}${p.twin ? ` ~${p.twin}` : ""}` : p.twin ? `~${p.twin}` : "", p.left ? `(${p.left})` : ""].filter(Boolean).join(" · ");
/** @param {string} text @param {Parameters<typeof readList>[1]} [o] */
const read = (text, o) => readList(text, o).people.map(say);
/** Une ligne, une personne : ce qu'elle donne. @param {Record<string, string>} lines */
const each = lines => { for (const [line, wanted] of Object.entries(lines)) assert.deepEqual(read(`${line}\nZoé Témoin`)[0], wanted, line); };
/** @param {string} id @param {string} firstName @param {string} lastName @param {string} [phone] */
const client = (id, firstName, lastName, phone) => /** @type {any} */ ({ id, firstName, lastName, phone });

test("notes du téléphone : prénom, nom, numéro, prix, formule, objectif ; le reste se voit", () => {
  assert.deepEqual(read(`Nadia 06 12 34 56 78 120 €
Marc Dupont - 0698765432 - 150€/mois
- Paul (mardi 18h) 07 11 22 33 44
3. Sophie BERNARD, 06.55.44.33.22, perte de poids
BERNARD Julie 0611111111
mme Leroy 06 22 22 22 22 90 euros
Karim, forfait 10 séances 450 €
Lucas 1x/sem 45€ la séance
Émilie née le 12/03/1990 70 kg 1m68 prise de masse
Jean-Pierre de la Tour 60`), [
    "Nadia | · 0612345678 · 120",
    "Marc | Dupont · 0698765432 · 150 mensuel",
    "Paul | · 0711223344 · (mardi 18h)",
    "Sophie | Bernard · 0655443322 · perte_de_poids",
    "Julie | Bernard · 0611111111",
    "Mme Leroy | · 0622222222 · 90",
    "Karim | · 450 forfait ×10",
    "Lucas | · 45 seance · (1x/sem)",
    "Émilie | · prise_de_muscle · (née le 12/03/1990 · 70 kg · 1m68)",
    "Jean-Pierre | de la Tour · 60",
  ]);
});

test("tableur : les titres de colonnes, en français ou en anglais, et le zéro du numéro qui a sauté", () => {
  assert.deepEqual(read("Prénom;Nom;Téléphone;Tarif;Objectif;E-mail\nNadia;BERNARD;612345678;120;Perte de poids;nadia@example.com\nMarc;DUPONT;698765432;150,00 €;Force;marc@example.com\nZoé;;;;;"),
    ["Nadia | Bernard · 0612345678 · 120 · perte_de_poids · (nadia@example.com)", "Marc | Dupont · 0698765432 · 150 · force · (marc@example.com)", "Zoé |"]);
  assert.deepEqual(read("Nom\tPrénom\tÂge\tPortable\tPrix\tCréneau\tSéances\nBERNARD\tNadia\t35\t06 12 34 56 78\t120\tmardi 18h\t10\nLE GOFF\tYann\t41\t145678901\t90\tjeudi\t"),
    ["Nadia | Bernard · 0612345678 · 120 forfait ×10 · (35 · mardi 18h)", "Yann | Le Goff · 0145678901 · 90 · (41 · jeudi)"]);
  // Export d'une autre app, contacts Google (« Phone 1 - Value »).
  assert.deepEqual(read("Client\tStatus\tEmail\tPhone\tGoal\nNadia Bernard\tActive\tnadia@example.com\t0612345678\tWeight loss\nMarc Dupont\tInactive\tmarc@example.com\t\tStrength"),
    ["Nadia | Bernard · 0612345678 · perte_de_poids · (Active · nadia@example.com)", "Marc | Dupont · force · (Inactive · marc@example.com)"]);
  assert.deepEqual(read("First Name,Middle Name,Last Name,Labels,E-mail 1 - Label,E-mail 1 - Value,Phone 1 - Label,Phone 1 - Value\nNadia,,Bernard,* myContacts,Home,nadia@example.com,Mobile,+33 6 12 34 56 78"),
    ["Nadia | Bernard · +33612345678 · (nadia@example.com)"]);
  assert.deepEqual(read('"Nom","Prénom","Téléphone"\n"Le Goff","Yann","06 98 76 54 32"'), ["Yann | Le Goff · 0698765432"]);
  assert.deepEqual(read("Nom Prénom Téléphone Tarif\nBernard Nadia 0612345678 120"), ["Nadia | Bernard · 0612345678 · 120"], "titres séparés par des espaces : le nom d'abord");
  assert.deepEqual(read("| Prénom | Tarif |\n|---|---|\n| Nadia | 120 € |"), ["Nadia | · 120"]);
  assert.deepEqual(read("Nadia\t120\nMarc\t90\nTotal\t1 210 €"), ["Nadia | · 120", "Marc | · 90"], "la ligne de total n'est personne");
});

test("titres, traits et paquets : « Forfait 10 séances 450 € » au-dessus vaut pour ceux qui suivent, jamais pour celui d'avant", () => {
  assert.deepEqual(read("Mes élèves\nLundi :\nNadia 18h\nMarc 19h30\n------\nMardi matin\nPaul 7h\nTotal : 3 élèves"), ["Nadia | · (18h)", "Marc | · (19h30)", "Paul | · (7h)"]);
  assert.deepEqual(read("MENSUEL 120€\nNadia\nMarc\n\nFORFAIT 10 SÉANCES 450€\nPaul\nZoé 60 € la séance"),
    ["Nadia | · 120 mensuel", "Marc | · 120 mensuel", "Paul | · 450 forfait ×10", "Zoé | · 60 seance"]);
  assert.deepEqual(read("Présentiel :\nNadia 45€ la séance\n\nEn ligne :\nPaul\n\nPerte de poids :\nTom"), ["Nadia | · 45 seance · presentiel", "Paul | · distance", "Tom | · perte_de_poids"]);
  assert.deepEqual(read("120 €\nNadia\nMarc\n\n90 €\nPaul"), ["Nadia | · 120", "Marc | · 120", "Paul | · 90"]);
});

test("un contact sur plusieurs lignes : la même personne", () => {
  assert.deepEqual(read("Nadia Bernard\n06 12 34 56 78\n120 €\n\nMarc Dupont\n+33 6 98 76 54 32\n\nPaul Durand\nTél : 07 11 22 33 44\nTarif : 90 €/mois"),
    ["Nadia | Bernard · 0612345678 · 120", "Marc | Dupont · +33698765432", "Paul | Durand · 0711223344 · 90 mensuel"]);
  assert.deepEqual(read("Nadia Bernard\nmobile\n+33 6 12 34 56 78\n\nMarc Dupont\nportable\n06 98 76 54 32\nE-mail\nmarc@example.com\nInsta : @marc.d"), ["Nadia | Bernard · +33612345678", "Marc | Dupont · 0698765432 · (marc@example.com · Insta : @marc.d)"]);
  assert.deepEqual(read("Nadia\n\n120 €\n\nMarc\n\n90 €"), ["Nadia | · 120", "Marc | · 90"], "une ligne vide partout ne sépare rien");
  assert.deepEqual(read("Nadia Bernard :\n06 12 34 56 78\n120 €\n\nMarc :\n06 98 76 54 32"), ["Nadia | Bernard · 0612345678 · 120", "Marc | · 0698765432"]);
});

test("des prénoms à la suite, un groupe, une conversation copiée : une personne chacun", () => {
  for (const line of ["Nadia, Marc et Paul", "Nadia ; Marc ; Paul", "nadia, marc, paul", "Nadia - Marc - Paul"]) assert.deepEqual(readList(line).people.map(p => p.firstName), ["Nadia", "Marc", "Paul"], line);
  assert.deepEqual(read("Nadia, Marc, Paul,\nZoé, Tom, Léa"), ["Nadia |", "Marc |", "Paul |", "Zoé |", "Tom |", "Léa |"]);
  assert.deepEqual(read("Lundi 18h : Nadia, Marc, Paul\nMardi 12h : Zoé, Tom\nMercredi : Léa"), ["Nadia |", "Marc |", "Paul |", "Zoé |", "Tom |", "Léa | · (Mercredi)"]);
  assert.deepEqual(read("[20/12/2026 18:32] Moi : Nadia 120€\n20/12/2026 18:33 - Moi: Marc 90€"), ["Nadia | · 120", "Marc | · 90"]);
  // Mais une personne reste une personne.
  assert.deepEqual(read("Nadia Bernard, genou gauche fragile"), ["Nadia | Bernard · (genou gauche fragile)"]);
  assert.deepEqual(read("Nadia,Bernard,Lyon\nMarc,Dupont,Paris"), ["Nadia | Bernard · (Lyon)", "Marc | Dupont · (Paris)"]);
});

test("les prix : la formule, le forfait, et jamais une année ni une autre monnaie", () => {
  each({
    "Nadia 1 200 euros": "Nadia | · 1200", "Nadia 59,90 € / mois": "Nadia | · 59.9 mensuel", "Nadia 120e": "Nadia | · 120", "Nadia 120/m": "Nadia | · 120 mensuel", "Nadia = 120": "Nadia | · 120", "Nadia (120€)": "Nadia | · 120",
    "Nadia abonnement 90": "Nadia | · 90 mensuel", "Nadia 60 € de l'heure": "Nadia | · 60 seance", "Nadia à la séance 45": "Nadia | · 45 seance", "Nadia 10 x 45 €": "Nadia | · 45 seance · (10 x)",
    "Nadia 450 € pour 10": "Nadia | · 450 forfait ×10", "Nadia 450€ les 10 séances": "Nadia | · 450 forfait ×10", "Nadia 3/10 séances 450€": "Nadia | · 450 forfait ×10 · (3/10 séances)",
    "Nadia forfait 20 séances 800€ (reste 6)": "Nadia | · 800 forfait ×20 · (reste 6)", "Nadia 10 séances faites 450€": "Nadia | · 450 · (10 séances faites)", "Nadia 2 séances/semaine 200€/mois": "Nadia | · 200 mensuel · (2 séances/semaine)",
    "Nadia 120€ + 30€ nutrition": "Nadia | · 120 · (30€ · nutrition)", "Nadia 30 € par semaine": "Nadia | · (30 € par semaine)", "Nadia 300€/3 mois": "Nadia | · (300€/3 mois)", "Nadia 1 200 €/an": "Nadia | · (1 200 €/an)",
    "Nadia essai gratuit": "Nadia | · 0 · (essai)", "Nadia 180 CHF": "Nadia | · (180 CHF)", "Nadia 120$": "Nadia | · (120$)",
    "Nadia depuis janvier 2025": "Nadia | · (depuis janvier 2025)", "Nadia Bernard 2024": "Nadia | Bernard · (2024)", "Nadia 120€ le 5 du mois": "Nadia | · 120 · (le 5 du mois)",
  });
});

test("les numéros : partout dans la ligne, français ou non ; le deuxième se voit ; ce qui n'en est pas un n'est jamais un nom", () => {
  each({
    "Nadia:0612345678": "Nadia | · 0612345678", "0612345678 Nadia Bernard": "Nadia | Bernard · 0612345678", "Nadia (06 12 34 56 78)": "Nadia | · 0612345678", "Nadia +32 470 12 34 56": "Nadia | · +32470123456",
    "Nadia 06 11 22 33 44 / 06 55 66 77 88 35 €": "Nadia | · 0611223344 · 35 · (06 55 66 77 88)", "Nadia 514-555-0123": "Nadia | · (514-555-0123)",
    "@nadia_fit 0612345678": "| · 0612345678 · !prenom · (@nadia_fit)", "+33 6 12 34 56 78": "| · +33612345678 · !prenom",
  });
});

test("le reste de la ligne se relit comme il a été écrit : créneaux entiers, dans l'ordre", () => {
  each({
    "Nadia mardi 18h et jeudi 12h30": "Nadia | · (mardi 18h et jeudi 12h30)", "Lun. 18h Nadia": "Nadia | · (Lun. 18h)", "Mar 18h-19h Nadia Bernard": "Nadia | Bernard · (Mar 18h-19h)", "18h-19h Nadia": "Nadia | · (18h-19h)",
    "Nadia, dispo le soir, 2 enfants, genou fragile": "Nadia | · (dispo le soir · 2 enfants · genou fragile)", "Nadia Bernard, 35 ans, Lyon, 06 12 34 56 78": "Nadia | Bernard · 0612345678 · (35 ans · Lyon)",
    // « Sam » est aussi un prénom.
    "Sam 18h": "Sam | · (18h)", "Sam. 18h Nadia": "Nadia | · (Sam. 18h)",
  });
  assert.deepEqual(read("nadia@example.com"), [], "un e-mail tout seul n'est personne");
});

test("les noms : capitales, particules, civilités, puces, cases et emojis ; ce qui n'est pas un nom s'arrête là", () => {
  each({
    "Dos Santos Maria": "Maria | Dos Santos", "Maria Dos Santos": "Maria | Dos Santos", "LE GOFF Yann": "Yann | Le Goff", "Ben 50": "Ben | · 50", "Loïc Le Bihan 90": "Loïc | Le Bihan · 90", "Sophie-Anne de La Fayette": "Sophie-Anne | de La Fayette",
    "[x] Nadia": "Nadia |", "- [ ] Nadia 90": "Nadia | · 90", "1/ Nadia": "Nadia |", "✅ Nadia": "Nadia |", "Nadia🔥🔥 120": "Nadia | · 120", "Nadia_Bernard": "Nadia | Bernard", "Julie 2": "Julie | 2", "JB": "JB |", "Avril Martin": "Avril | Martin", "Иван": "Иван |",
    "Nadia veut perdre 5 kg, dispo lundi soir": "Nadia | · perte_de_poids · (dispo lundi soir)", "Nadia 45 € la séance de 1h": "Nadia | · 45 seance · (1h)", "Nadia deux fois par semaine": "Nadia | · (deux fois par semaine)",
    "Nadia : genou, dos": "Nadia | · sante_bien_etre · (genou)", "Nadia impayé 2 mois": "Nadia | · (impayé 2 mois)", "Nadia nadia@example.com https://example.com/n": "Nadia | · (nadia@example.com · https://example.com/n)",
  });
  assert.deepEqual(splitName("nadia BERNARD"), { firstName: "Nadia", lastName: "Bernard" });
  assert.deepEqual(splitName("M. Paul Durand"), { firstName: "Paul", lastName: "Durand" });
  assert.deepEqual(splitName("McKenzie Anna", true), { firstName: "Anna", lastName: "McKenzie" });
  assert.deepEqual(splitName("123"), { firstName: "", lastName: "" });
  assert.deepEqual(read("Bernard Nadia 120\nDupont Marc 90\nLEROY Zoé\nPetit;Léa", { flip: true }), ["Nadia | Bernard · 120", "Marc | Dupont · 90", "Zoé | Leroy", "Léa | Petit"], "« Inverser prénom et nom »");
});

test("jamais cochée d'office : une note, plusieurs personnes sur une ligne, quelqu'un déjà suivi ou déjà écrit", () => {
  const clients = [client("a", "Antoine", "Moreau", "0612345678"), client("b", "Thomas", "Petit"), client("c", "Karim", "Haddad", "0699887766"), { ...client("d", "Nouvel élève", ""), provisionalName: true }];
  assert.deepEqual(read(`Rappeler les nouveaux
Nadia
Nadia
Antoine 06 12 34 56 78
antoine moreau
Thomas
Thomas Bernard
Karim 07 11 22 33 44
Marc 07 11 22 33 44
Nadia et Marc 80 €
Paul 120 Zoé 90
Léa 06 11 11 11 11 - Tom 06 22 22 22 22`, { clients }).map(x => x.replace(/ · \(.*\)$/, "")), [
    "Rappeler les nouveaux | · !note", "Nadia |", "Nadia | · !double ~Nadia", "Antoine | · 0612345678 · !deja ~Antoine Moreau", "Antoine | Moreau · !deja ~Antoine Moreau",
    "Thomas | · !peutetre ~Thomas Petit", "Thomas | Bernard", "Karim | · 0711223344 · ~Karim Haddad", "Marc | · 0711223344 · !double ~Karim",
    "Nadia et Marc | · 80 · !deux", "Paul | · 90 · !deux", "Léa | · 0611111111 · !deux",
  ]);
});

test("une correction tient, et la personne est comparée de nouveau", () => {
  const clients = [client("b", "Thomas", "Petit")], text = "Thomas\n06 12 34 56 78 90 €";
  const [p] = readList(text, { clients }).people;
  assert.deepEqual([p.issue, p.from, p.to], ["peutetre", 0, 1]);
  assert.deepEqual(read(text, { clients, fixes: { [p.key]: { lastName: "Bernard" } } }), ["Thomas | Bernard · 0612345678 · 90"]);
  assert.deepEqual(read(text, { clients, fixes: { [p.key]: { lastName: "Petit" } } }), ["Thomas | Petit · 0612345678 · 90 · !deja ~Thomas Petit"]);
  const nameless = readList("06 12 34 56 78").people[0];
  assert.equal(nameless.issue, "prenom");
  assert.deepEqual(read("06 12 34 56 78", { fixes: { [nameless.key]: { firstName: "Nadia" } } }), ["Nadia | · 0612345678"]);
  // Une ligne ajoutée au-dessus ne fait pas passer la correction sur quelqu'un d'autre.
  assert.deepEqual(read(`Paul\n${text}`, { clients, fixes: { [p.key]: { lastName: "Bernard" } } }), ["Paul |", "Thomas | Bernard · 0612345678 · 90"]);
});

test("découper une ligne : chacun la sienne ; quand les noms manquent, elle reste telle quelle", () => {
  assert.equal(splitPeople("- Nadia et Marc 80 €"), "Nadia 80 €\nMarc");
  assert.equal(splitPeople("3. Nadia, Marc et Paul Durand 06 12 34 56 78"), "Nadia 06 12 34 56 78\nMarc\nPaul Durand");
  assert.equal(splitPeople("Nadia 120 Marc 90 Paul 80"), "Nadia 120\nMarc 90\nPaul 80");
  assert.equal(splitPeople("Nadia 06 12 34 56 78 - Marc 06 98 76 54 32"), "Nadia 06 12 34 56 78\nMarc 06 98 76 54 32");
  for (const line of ["Nadia et son mari 150€", "M. et Mme Durand 150 €", "Nadia Bernard"]) assert.equal(splitPeople(line), line);
  assert.equal(replaceLines("a\nb\nc", 1, 1, "x\ny"), "a\nx\ny\nc");
  assert.equal(replaceLines("a\r\nb\r\nc", 1, 2, " "), "a", "tout effacé : la ligne disparaît");
});

test(`au-delà de ${LIST_MAX} personnes : la suite est rendue, avec ses titres de colonnes`, () => {
  const name = (/** @type {number} */ i) => `P${"abcdefghijklmnopqrstuvwxyz"[i % 26]}${"abc"[Math.floor(i / 26)]}`;
  const rows = Array.from({ length: LIST_MAX + 2 }, (_, i) => `${name(i)};${60 + i}`);
  const { people, more, rest } = readList(["Prénom;Tarif", ...rows].join("\n"));
  assert.deepEqual([people.length, more], [LIST_MAX, 2]);
  assert.equal(rest, ["Prénom;Tarif", ...rows.slice(LIST_MAX)].join("\n"));
  assert.deepEqual(read(rest), [`${people[0].firstName[0]}ic | · 120`, `Pjc | · 121`]);
  assert.deepEqual(readList(""), { people: [], more: 0, rest: "" });
});
