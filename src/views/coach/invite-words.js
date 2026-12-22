// @ts-check
/* Où s'arrête un nom, dans une ligne de notes : « Samira a déjà payé », « Nadia elle reprend lundi », « Paul mal au dos ». Un nom de
   famille s'écrit souvent sans majuscule (« samira benali ») : seuls des mots connus l'arrêtent, jamais « un mot en minuscules ». Ce qui
   suit part en note, tel quel. Appelé par `invite-list.js`. */

/** Écrits en minuscules après un prénom, ces mots commencent une phrase ou une note. Aucun nom de famille courant n'y est (« Cousin », « Voisin », « Neveu »). */
const SAY = new RegExp(`^(?:${[
  // Avoir, être, aller, faire, pouvoir… et ce qu'un coach note à côté d'un nom.
  "a|à|ai|as|ont|avait|aura|aurait|[ée]tait|sera|serait|va|vais|vont|ira|fait|fera|faisait|peut|pourra|pourrait|dois|devra|devait|faut|faudra|voulait|aime|aimerait|pr[ée]f[èe]re|pense|sait",
  "commen(?:ce|c[ée]e?|cera|cer)|d[ée]marr(?:e|[ée]e?|era|er)|d[ée]but(?:e|[ée]e?|era|er)|attends?|attente|pa(?:ie|ient|iera|yera|yer)|r[èe]gle(?:ra|r)?|vers(?:e|[ée]e?|era|er)|arr[êe]te(?:ra|r)",
  "reprendr(?:a|e|ait)|viendra|venait|travaille|r[ée]pond(?:u|ra)?|confirm[ée]e?|annul[ée]e?|rappel(?:le|lera|[ée]e?)|relanc[ée]e?|appel[ée]e?",
  // Petits mots.
  "je|tu|il|elle|on|nous|vous|ils|elles|me|te|se|lui|leur|moi|toi|ne|ça|ca|ce|cet|cette|ces|un|une|en|au|aux|mais|car|donc|ou|où|si|quand|comme|puis|sinon|sauf|d[èe]s|vers|environ",
  "encore|toujours|jamais|bient[ôo]t|aussi|plus|moins|tr[èe]s|trop|seulement|peut-[êe]tre|hier|demain|aujourd['’]hui|maintenant|avant|apr[èe]s|mal|oui|non",
  // Combien, qui c'est.
  "acompte|solde|sold[ée]e?|tarifs?|prix|promo|remise|r[ée]duc(?:tion)?|caution|[ée]tudiante?|retrait[ée]e?|prof|voisine|cousine|coll[èe]gue|ni[èe]ce|tante|oncle|(?:beau|belle)-(?:p[èe]re|fr[èe]re|m[èe]re|s[œo]e?ur|fil(?:s|le))|parents|enfants?|b[ée]b[ée]",
  // Où ça fait mal.
  "genoux?|[ée]paules?|chevilles?|hanches?|poignets?|lombaires?|cervicales?|hernie|sciatique|tendinite|entorse|op[ée]r[ée]e?|bloqu[ée]e?|fragiles?|sensibles?|douleurs?|kin[ée]|asthme|diab[èe]te|allergi(?:e|que)",
].join("|")})$`, "u");
/** « n'a pas payé », « m'a payé », « j'attends », « c'est » ; pas « N'Diaye », « M'Barek » ni « d'Artagnan », même en minuscules. */
const ELIDED = /^(?:(?:j|c|qu|jusqu|lorsqu|puisqu)['’]\p{Ll}.*|n['’](?:a|ai|as|est|ont|aura|avait|[ée]tait|y|en|aime|arrive|habite|ira)|m['’](?:a|ont|avait|en|appelle|envoie|enverra|attend|[ée]crit)|t['’](?:a|as|es)|s['’](?:est|il|y|en|appelle|inscrit|entra[îi]ne|occupe|arr[êe]te|absente)|l['’](?:a|ai|an|[ée]t[ée]|hiver|autre|avait)|d['’](?:accord|ici|habitude|abord|ailleurs|un|une))$/u;
/** Ambigus (« Ana A Santos », « Dos Santos », « Le Goff » ; « Son » et « Ma » sont aussi des noms) : seulement devant un autre mot de phrase (« A DÉJÀ PAYÉ », « son mari », « dos bloqué », « la voisine »). */
const PAIR = /^(?:a|à|un|une|le|la|sa|son|ses|ma|mon|mes|notre|leur|dos)$/;
/** « cousin de Paul », « voisin du dessus » : devant « de » seulement. */
const OF = /^(?:cousin|voisin|neveu|parent)$/;
/** Rien à garder d'une suite de ces mots (« Samira c'est 80 € », « Samira est à 80 € »). */
const NOTHING = /^(?:veu[tx]|voudrait|cherche|souhaite|pour|avec|est|qui|que|doit|ok|les|par|chaque|a|à|c['’]est|en|au|il|elle|on)$/i;

/** Sans ponctuation autour. @param {string|undefined} w */
const bare = w => (w || "").replace(/[^\p{L}'’-]/gu, "");
/** Le nom est-il tout en capitales (« SAMIRA A DEJA PAYE ») ? Ses mots se lisent alors comme en minuscules. @param {string[]} words */
const shouted = words => { const s = words.map(bare).join(""); return s.length > 3 && s === s.toLocaleUpperCase("fr") && s !== s.toLocaleLowerCase("fr"); };

/**
 * Le mot `i` commence-t-il une phrase plutôt qu'un nom ? Jamais le premier mot de la ligne, sauf devant un autre mot de phrase (« A payé :
 * Samira », « Sa fille Léa ») ; ni celui qui suit « et » (« Samira et son mari » : deux personnes, c'est demandé au coach).
 * @param {string[]} words @param {number} i @param {RegExp} stop les mots qui arrêtent toujours un nom, quelle que soit la casse
 * @param {boolean} [after] un prénom est juste avant (dans une autre colonne)
 */
export function says(words, i, stop, after = i > 0) {
  const w = bare(words[i]);
  if (!w || (i > 0 && /^(?:et|&|\+)$/i.test(words[i - 1]))) return false;
  const low = w.toLocaleLowerCase("fr"), as = shouted(words) ? low : w, next = bare(words[i + 1]), nextLow = next.toLocaleLowerCase("fr");
  if (after && (SAY.test(as) || ELIDED.test(as)) && !(as !== w && PAIR.test(low))) return true;
  if (PAIR.test(low)) return next ? stop.test(next) || SAY.test(nextLow) || ELIDED.test(nextLow) : low === "dos" && after;
  return after && OF.test(as) && /^(?:de|du|des|d['’].+)$/.test(nextLow);
}

/** « reste 5 séances », « encore 3 cours », « a déjà fait 2 séances » : des séances, mais pas le total d'un forfait. */
export const COUNTED = /(?<!\p{L})(?:(?:(?:il\s+)?(?:lui\s+|en\s+)?rest(?:e|ent|ait)(?:\s+encore)?|encore|plus que)\s+\d{1,3}(?!\d)(?:\s*(?:s[ée]ances?|cours)(?!\p{L}))?|(?:(?:a|avait)\s+)?(?:d[ée]j[àa]\s+)?(?:fait|fera|fini|avait)(?:\s+d[ée]j[àa])?\s+\d{1,3}\s*(?:s[ée]ances?|cours)(?!\p{L}))(?!\s*(?:€|euros?|\/))/giu;

/** Le début d'une phrase sur la personne du dessus : « a déjà payé 80 € » à la ligne, sans majuscule. @param {string} raw */
export const goesOn = raw => { const w = bare(raw.trim().split(/\s+/)[0]); return SAY.test(w) || ELIDED.test(w) || /^(?:veut|voudrait|cherche|souhaite|doit|prend|vient|revient|reprend|d[ée]j[àa]|(?:im)?pay[ée]e?|r[ée]gl[ée]e?)$/u.test(w); };

/** Des mots qui ne disent rien de plus que la ligne : pas la peine de les garder en note. @param {string} rest */
export const idle = rest => rest.split(/\s+/).every(w => NOTHING.test(w));
