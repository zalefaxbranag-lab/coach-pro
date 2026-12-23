// @ts-check
/**
 * « J'ai mis du sel dans mon café » parle de café sans poser la question du café. Une réponse toute prête ne passe devant l'IA que si
 * chaque mot du message est ordinaire (ici) ou vient du motif de son sujet : un mot étranger change peut-être la question.
 * Pur, sans monde ni réseau.
 */

/** Des mots qui ne changent pas la question, dans la forme où ils arrivent (sans accents). Les mots d'une ou deux lettres ne comptent jamais. */
const PLAIN = new Set((
  // Liaisons, quantités, lieux et moments
  "afin ainsi alors apres assez auquel aussi autant autour autre autres aux avant avec bas beaucoup bien bref car ceci cela celle celles celui certain certaine certaines certains ces cet cette ceux chacun chacune chaque chez combien comme comment concretement contre "
  + "cote dans dedans dehors deja depuis dernier derniere derniers dernieres derriere des desormais dessous dessus deuxieme devant dont donc droite duquel elle elles encore enfin ensuite entre environ etc exactement expres facilement finalement franchement gauche "
  + "genre grace haut ici ils jamais jusqu jusque juste justement laquelle lequel les lesquels leur leurs loin longtemps lors lorsque lui maintenant mais malgre meme memes mes mien mienne mieux moi moins moitie mon normalement nos notre nous oui non par parce parfois "
  + "partout pas pendant peu pile plein plusieurs plus plutot pour pourquoi pourtant pres presque puis puisque quand quasi quasiment que quel quelle quelles quelqu quelque quelques quels qui quoi quoique rien sans sauf selon ses seul seule seulement simplement sinon soi "
  + "souvent sous sur surement surtout tant tard tellement tes toi ton totalement tot toujours tous tout toute toutes trop tres troisieme une vers vite voici voila vos votre vous vraiment zero "
  // Être, avoir, et les verbes qui servent à demander
  + "suis est sommes etes sont etais etait etaient etre ete serai sera serais serait seront soit soient avoir avons avez ont avais avait avaient aurai aura aurais aurait aie eue eus "
  + "fais fait faits faite faites faire font faisais faisait ferai fera ferais ferait vais vas vont aller allez allons allais allait alle allee irai ira irais faut faudra faudrait fallait "
  + "peux peut peuvent pouvez pouvoir pouvais pouvait pourrai pourra pourrais pourrait pourront puisse veux veut veulent voulez vouloir voulais voulait voulu voudrais voudrait souhaite souhaites souhaitez souhaiter souhaiterais aimerais aimerait dois doit doivent devez devoir devais devait devrai devra devrais devrait "
  + "sais sait savent savez savoir savais saurais vois voit voient voyez voir vais dis dit dites dire disent disait disais mets met mettez mettre mis mise mettent prends prend prenez prennent prendre pris prise prises viens vient venez viennent venir venu venue reviens revient revenir "
  + "crois croit croyais croire pense penses penser pensais trouve trouves trouver trouvez cherche cherches chercher laisse laisser donne donnes donner donnez passe passer arrive arrives arriver arrivent vaut vaudrait suffit sert servent servir suffire "
  + "commence commences commencer commencez continue continuer utilise utiliser essaye essaie essayer demande demander demandez aide aider aidez comprends comprend comprendre compris explique expliquer expliquez conseille conseiller conseillez propose proposes proposez regarde regarder "
  + "compte comptes conseil conseils cru besoin envie marche marches fonctionne existe agit concerne "
  // Le temps
  + "jour jours journee journees semaine semaines mois annee annees ans heure heures minute minutes min seconde secondes matin matins matinee midi midis soir soirs soiree aujourd hui demain hier lendemain veille lundi mardi mercredi jeudi vendredi samedi dimanche "
  + "lundis mardis mercredis jeudis vendredis samedis dimanches janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre week end fin debut moment moments temps fois prochain prochaine nouveau nouvelle nouvel recemment "
  // Les nombres
  + "deux trois quatre cinq six sept huit neuf dix onze douze treize quatorze quinze seize vingt trente quarante cinquante soixante septante huitante octante nonante cent mille premier premiere premieres premiers second quart demi demie kilo kilos gramme grammes metre metres "
  // Dire, lire, hésiter
  + "attend attends attendre attendez prefere preferes preferer signifie signifier lis lit lire lu lue lus relu relis ose oses oser doute doutes hesite hesites annonce annoncer raconte raconter parait semble imagine imaginez rappelle voulu jure promis avoue avouer "
  // La politesse et le remplissage
  + "plait plaisir prie remercie remercier infiniment patience avance gentil gentille aimable sincerement poliment haha hihi hehe mdr lol ptdr ouf bof zut oups oulala ouais ouai nan mouais dac okay okey super hyper mega carrement clairement apparemment visiblement evidemment "
  + "bizarrement heureusement malheureusement vachement absolument completement parfaitement suite milieu bout part coup cause ridicule malin "
  + "bonjour bonsoir salut coucou hello merci svp stp please pardon excuse excuses excusez pardonnez desole desolee madame monsieur hein euh ben bah bon bonne bons bonnes truc trucs chose choses question questions reponse reponses astuce astuces idee idees "
  + "petit petite petits petites grand grande grands grandes vrai vraie vrais vraies normal normale normaux grave graves important importante utile utiles obligatoire obligatoires oblige obligee necessaire possible impossible permis permise autorise interdit interdite droit "
  + "dangereux danger risque risques mauvais mauvaise mauvais simple simples facile faciles pareil pareille different differente differents sur sure surs certain raison sens cas probleme problemes facon maniere moyen solution type style "
  + "gens monde personne personnes quelqu truc bizarre serieux serieuse raisonnable honnete honnetement "
  // Le cadre : l'app et la séance
  + "app apps appli application coach seance seances sport sports exercice exercices entrainement entrainements entrainer entraine muscu musculation programme programmes"
).split(" "));

/** Le singulier, le masculin : « obligées » → « oblige ». @param {string} w */
const plainest = w => w.replace(/(?:es|s|e)$/, "");
const KNOWN = new Set([...PLAIN].map(plainest));

/** @type {WeakMap<RegExp, string[]>} */
const OWN = new WeakMap();
/** Les mots du motif d'un sujet, sans ce qu'il écarte (`(?!…)`). @param {RegExp} re */
export function wordsOf(re) {
  const had = OWN.get(re);
  if (had) return had;
  let s = re.source.replace(/\\[bwWdDsS]/g, " ");
  // « (?!…) » et « (?<!…) » : ce qui ne doit pas être là. Du plus profond au plus large.
  for (let i = 0; i < 6 && /\(\?<?!/.test(s); i++) s = s.replace(/\(\?<?!(?:[^()]|\([^()]*\))*\)/g, " ");
  const out = [...new Set(s.match(/[a-z]{3,}/g) || [])];
  OWN.set(re, out);
  return out;
}

/** Le mot vient-il du motif ? « balancer », « balance » ; « muscler », « musculaire » (même début de cinq lettres). @param {string} w @param {string[]} own */
const from = (w, own) => own.some(o => w === o || plainest(w) === plainest(o) || (o.length >= 4 && w.startsWith(o)) || (o.length >= 5 && w.length >= 5 && w.slice(0, 5) === o.slice(0, 5)));

/**
 * Les mots d'un message que ni la langue de tous les jours, ni le motif du sujet n'expliquent.
 * @param {string} s texte prêt à lire (`plainAsk`) @param {...(RegExp|string|undefined)} res les motifs, ou les mots, de ce qui a été lu @returns {string[]}
 */
export function strangers(s, ...res) {
  const own = res.flatMap(re => (typeof re === "string" ? re.split(/[^a-z]+/).filter(x => x.length > 2) : re ? wordsOf(re) : []));
  return s.split(/[^a-z0-9]+/).filter(w => w.length > 2 && !/\d/.test(w) && !PLAIN.has(w) && !KNOWN.has(plainest(w)) && !from(w, own));
}
