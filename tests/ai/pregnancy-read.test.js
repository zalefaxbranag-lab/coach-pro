// Une grossesse, ou un accouchement récent, dits comme on les dit (E5-05). Une phrase mal lue s'ajoute d'abord ici.
import { test } from "node:test";
import assert from "node:assert/strict";
import { asksPregnancy, pregnancyRead, RECENT } from "../../src/ai/pregnancy-read.js";

const today = "2026-12-21";
/** Une grossesse en cours, la sienne. */
const GROSSESSE = [
  "je suis enceinte", "Je suis enceinte de 3 mois, je peux courir ?", "je pense être enceinte", "je suis tombée enceinte", "mon test de grossesse est positif !!!",
  "mon test de grossesse est positif, est-ce que je peux continuer le sport ?", "j'ai fait un test de grossesse, il est positif !",
  "J'ai fait un test de grossesse hier. Il est positif.", "test de grossesse positif ce matin", "le test de grossesse est +",
  "j'ai fait 3 tests de grossesse, tous positifs", "deux barres sur le test de grossesse", "je suis encinte", "je suis enseinte", "je suis ensinte", "chui enceinte",
  "jsuis enceinte", "chuis encinte de 2 mois", "je suis anceinte", "je suis enciente", "je sui enceinte", "je suis en ceinte", "j'attends un bb", "j'attends un bébé",
  "j'attend un bebe", "jattends un bébé", "J'attends un heureux événement", "j'attends des jumeaux", "j'attends un petit garçon", "j'attends une fille",
  "j'attends mon deuxième enfant", "j'attends mon premier bébé", "j'attends mon deuxième pour mai", "on attend un bébé", "on attend notre premier enfant",
  "nous attendons un bébé", "je vais être maman", "je vais être maman !!!", "je vais devenir maman", "je v etre maman", "jvais être maman",
  "je vais être maman pour la deuxième fois", "je suis une future maman", "je vais bientôt être maman", "bébé en route !", "un bébé est en route", "bébé pour avril",
  "je suis à 20 SA", "je suis à 12 semaines de grossesse", "je suis au 5e mois de grossesse", "je suis en début de grossesse",
  "j'entame mon deuxième trimestre de grossesse", "ma grossesse se passe bien", "ma grossesse avance bien", "ma grossesse me fatigue",
  "mon 1er trimestre est dur, nausées tous les matins", "mon deuxième trimestre commence", "j'ai appris que j'étais enceinte hier",
  "je viens d'apprendre que je suis enceinte", "j'ai découvert que j'étais enceinte", "mon médecin m'a confirmé ma grossesse", "je suis peut-être enceinte",
  "il se peut que je sois enceinte", "j'ai peur d'être enceinte", "enceinte de trois mois, est-ce que je peux faire du squat ?", "Enceinte, je peux courir ?",
  "Suis enceinte de 4 mois", "je suis de nouveau enceinte", "je suis fatiguée et enceinte", "comme je suis enceinte je fais attention",
  "en étant enceinte je peux faire du vélo ?", "j'accouche dans 2 mois", "j'accouche en mars", "je dois accoucher fin mai", "je vais accoucher bientôt",
  "mon accouchement est prévu pour juin", "mon terme est le 12 mai", "je suis en congé maternité", "je suis en congé mat", "je pars en congé mat vendredi",
  "je suis en cloque", "je sens le bébé bouger pendant les squats", "j'ai un bébé dans le ventre", "j'ai une grossesse à risque", "c'est ma deuxième grossesse",
  "avec ma grossesse je suis crevée", "j'ai fait une fausse couche l'an dernier et là je suis enceinte de 3 mois",
  "j'ai peur de faire une fausse couche, je suis enceinte de 2 mois", "Bonjour Léa, petite nouvelle : je suis enceinte ! Est-ce que je continue ?",
  "bonne nouvelle... j'attends un bébé 😊", "je suis bien enceinte", "je crois que je suis enceinte", "je suis enceinte jusqu'aux yeux",
  "je vais avoir un enfant", "je vais avoir un garçon", "je vais avoir un enfant en mai", "je vais avoir un petit garçon", "on va avoir un enfant", "je vais bientôt avoir un enfant",
  "je porte la vie", "je porte des jumeaux", "je suis future mère", "bientôt mère", "je vais etre mere", "je suis future mere", "bientot mere", "JE VAIS AVOIR UN GARÇON",
  "je suis tombée enceinte il y a 2 mois", "première écho du bébé demain", "je suis enceinte et j'ai mal au dos", "j'suis enceinte", "oups je suis enceinte",
  "j'ai du retard, je pense que je suis enceinte", "je me sens enceinte", "je suis au début de ma grossesse", "fatiguée par le début de grossesse",
  "je suis enceinte, ma soeur aussi", "mon homme et moi on attend un bébé", "nausées toute la journée depuis que je suis enceinte",
  "Coucou, je voulais te dire que je suis enceinte", "j'ai une nouvelle à t'annoncer : je suis enceinte de 7 semaines", "alors voilà... je suis enceinte",
  "on a appris hier que j'étais enceinte", "je viens d'avoir la confirmation, je suis bien enceinte", "le labo a confirmé, je suis enceinte",
  "prise de sang positive, je suis enceinte", "la prise de sang est positive je suis enceinte de 5 semaines", "j'attends un petit bout pour juillet",
  "j'attends un p'tit bout", "on attend un petit deuxième", "j'attends un petit bébé", "j'attends mon 2e bébé", "j'attends mon troisième enfant",
  "je suis enceinte de jumeaux", "enceinte de 5 mois je peux continuer les squats", "enceinte 3 mois", "3 mois de grossesse et toujours motivée",
  "je suis à 4 mois de grossesse", "je suis à mon 4e mois de grossesse", "je rentre dans mon 6e mois de grossesse", "je suis dans mon troisième mois de grossesse",
  "Je suis au premier trimestre de ma grossesse", "deuxième trimestre de grossesse, j'ai plus d'énergie", "je débute une grossesse",
  "ma grossesse se passe super bien", "la grossesse se passe bien pour l'instant", "ma sage-femme dit que ma grossesse est normale",
  "j'ai le droit de courir pendant ma grossesse ?", "quels exos pendant ma grossesse ?", "je peux continuer la muscu pendant ma grossesse",
  "est-ce que le sport est ok avec ma grossesse", "je suis enceinte, c'est grave si je force ?", "est ce que je dois arreter vu que je suis enceinte",
  "je suis enceinte et j'ai peur de faire du mal au bébé", "j'ai peur pour le bébé", "j'ai peur de faire du mal au bébé", "je vais avoir un bébé",
  "je vais avoir un bb en juin", "on va avoir un bébé", "bébé prévu pour mars", "bébé est prévu en juin", "naissance prévue en avril", "j'accouche bientôt",
  "j'accouche dans 6 semaines", "je suis enceinte de 38 semaines", "37 SA aujourd'hui", "je suis à 37 sa et 2 jours", "je suis à 14SA",
  "j'ai passé la première écho tout va bien", "j'ai fait l'écho des 12 semaines", "test positif, je suis enceinte", "2 traits sur le test de grossesse 😱",
  "le test de grossesse est positif", "test de grossesse : positif", "mon test grossesse positif", "j'ai fait un test, je suis enceinte", "je suis enceintee",
  "je suis enceintte", "je suis enseinte de 2 mois", "jsui enceinte", "j sui enceinte", "jss enceinte", "je suis enceintes", "JE SUIS ENCEINTE", "jesuis enceinte",
  "je suis enceinte😍", "j'suis peut etre enceinte", "je suis possiblement enceinte", "y'a des chances que je sois enceinte", "je me demande si je suis pas enceinte",
  "je suis surement enceinte, j'ai 2 semaines de retard", "futur maman ici", "je deviens maman en mai", "je serai maman en mai", "je serai bientôt maman",
  "je vais être mère", "bébé 2 arrive en mars", "un petit frère arrive en mars", "j'ai un polichinelle dans le tiroir", "je suis pregnant",
  "jai un bebe dans le bidon", "j'ai appris ma grossesse la semaine dernière", "je porte des jumeaux", "je suis en arrêt pour ma grossesse",
  "je suis arrêtée, grossesse à risque", "mon gynéco m'interdit le sport, grossesse à risque",
];
/** Un accouchement de moins de six mois. */
const NAISSANCE = [
  "j'ai eu un enfant il y a 2 mois", "j'ai eu un garçon il y a 3 semaines", "mon garçon est né il y a 2 mois", "mon garçon est né la semaine dernière", "j'ai eu un enfant hier",
  "J'ai accouché il y a 3 semaines", "g acouché ya 1 mois", "j'ai accouché le mois dernier", "je viens d'accoucher", "j'viens d'accoucher",
  "j'ai accouché il y a deux mois", "jai accoucher ya 2 semaines", "J'allaite encore", "j'allaite", "j'allaite mon fils la nuit", "je suis en post-partum",
  "post partum depuis 2 mois", "césarienne il y a 2 mois", "j'ai eu une césarienne il y a 3 semaines", "je me remets de ma césarienne", "cesarienne ya 1 mois",
  "mon bébé a 2 mois", "j'ai un bébé de 3 mois", "mon bébé est né il y a 3 semaines", "ma fille a 3 semaines", "je suis maman depuis 2 mois",
  "je suis devenue maman il y a 6 semaines", "je veux reprendre le sport après mon accouchement", "reprise après un accouchement",
  "je m'entraîne depuis 5 ans et j'ai accouché il y a 2 mois", "j'ai accouché il y a 2 mois et je ne m'entraîne plus depuis un an", "j'ai accouché en novembre",
  "mon accouchement remonte à 2 mois", "j'ai accouché par césarienne", "j'ai bien accouché", "c'est mon retour de couches", "je tire mon lait 4 fois par jour",
  "voilà un mois que j'ai accouché", "il y a trois semaines j'ai accouché", "j'ai accouché ! c'était il y a 10 jours",
  "je peux faire des abdos avec un bébé de 2 mois ?", "je suis en plein allaitement", "depuis mon accouchement il y a 6 semaines j'ai des fuites",
  "j'ai accouché vendredi", "j'ai accouché la semaine dernière", "j'ai accouché ce matin", "j'ai accouchée il y a 1 mois", "j'ai acoucher", "jai accouché",
  "j'ai donné naissance à ma fille il y a 3 semaines", "j'ai eu mon bébé il y a un mois", "j'ai eu un bébé il y a 2 mois", "mon fils est né il y a 5 semaines",
  "ma fille est née le mois dernier", "mon bébé vient de naître", "je viens d'avoir un bébé", "on m'a fait une césarienne il y a un mois", "césarienne en novembre",
  "opérée d'une césarienne le mois dernier", "j'ai eu une cesarienne y a 6 semaines, je peux faire des abdos ?", "6 semaines après mon accouchement je peux courir ?",
  "2 mois post accouchement", "je suis à 8 semaines post-partum", "jeune maman d'un bébé de 2 mois", "maman d'un petit garçon de 3 semaines",
  "j'allaite et j'ai tout le temps faim", "j'allaite, je peux faire un régime ?", "jallaite ma fille", "je suis allaitante", "je donne le sein",
  "je reprends le sport après bébé", "reprise du sport après bébé, il a 3 mois", "ma sage femme m'autorise à reprendre, j'ai accouché il y a 8 semaines",
  "visite post natale demain", "je sors de la maternité", "je rentre de la maternité avec ma fille", "accouchement il y a 5 semaines, épisio",
  "j'ai eu une épisiotomie il y a 1 mois",
];
/** Ni l'un ni l'autre : quelqu'un d'autre, une crainte, un projet, il y a longtemps, une façon de parler, une enceinte qui fait de la musique. */
const RIEN = [
  "je vais avoir un enfant à garder samedi", "je vais avoir une fille dans mon équipe", "j'ai eu un garçon dans mon cours hier", "j'ai eu une fille au téléphone hier",
  "je porte la vie de famille sur mes épaules", "mon garçon est né en 2015", "je vais avoir des enfants à la maison toute la semaine", "je vais avoir un enfant malade à gérer",
  "on va avoir un enfant à la maison ce week-end", "j'ai eu mon enfant au téléphone hier", "je vais avoir mon garçon ce week-end", "j'ai eu un enfant il y a 10 ans",
  "je vais avoir un bébé à garder", "je vais avoir un petit creux",
  "Je ne suis pas enceinte", "je suis pas enceinte", "je suis plus enceinte", "je ne suis plus enceinte", "Ma sœur est enceinte de 6 mois", "ma femme est enceinte",
  "ma femme attend un bébé", "Et si je suis enceinte ?", "si je tombe enceinte", "si jamais je suis enceinte", "quand je serai enceinte", "je veux tomber enceinte",
  "J'ai accouché il y a trois ans", "j'ai accouché il y a 8 mois", "j'ai accouché en 2019", "j'ai accouché l'année dernière", "il y a trois ans j'ai accouché",
  "J'ai accouché ! C'était il y a 3 ans.", "j'ai une amie enceinte", "J'ai peur de tomber enceinte", "mon test de grossesse est négatif",
  "j'ai fait un test de grossesse", "test de grossesse négatif ouf", "j'ai le ventre gonflé, on dirait que je suis enceinte",
  "on dirait que je suis enceinte de 6 mois après ce repas", "j'ai l'air enceinte avec ce ventre", "j'ai l'impression d'être enceinte tellement je suis gonflée",
  "on me demande si je suis enceinte", "quand j'étais enceinte j'ai pris 20 kg", "j'étais enceinte de 6 mois à ce moment", "pendant ma grossesse j'ai pris 20 kilos",
  "j'ai pris 15 kg pendant ma première grossesse", "depuis ma grossesse j'ai mal au dos", "depuis mon accouchement j'ai des fuites", "j'attends mon premier programme",
  "J'attends mon premier bilan avec impatience", "j'attends un petit peu avant de reprendre", "j'attends mon petit déjeuner", "j'attends ta réponse",
  "j'attends ma fille à la sortie de l'école", "j'attends mon enfant devant l'école", "j'attends un colis", "on attend un ami pour commencer",
  "j'attends une séance plus dure", "j'attends mon deuxième bilan", "je vais être maman solo ce week-end", "je vais être maman d'un chiot", "je vais être en retard",
  "je vais être mamie", "je vais être marraine", "je suis maman de deux enfants", "je suis maman depuis 5 ans", "je suis maman et je travaille", "mon bébé a 2 ans",
  "mon bébé a 14 mois", "ma fille a 2 ans", "ma fille a 8 mois", "mon fils a 6 ans", "mon chien a 3 mois", "j'ai acheté une enceinte bluetooth",
  "mon enceinte est cassée", "enceinte bluetooth ou écouteurs ?", "je suis dans l'enceinte du club", "je suis en seine et marne", "je suis en seine-saint-denis",
  "je suis en cent pour cent motivée", "je suis en sueur", "ensuite j'ai fait du squat", "ma collègue est en congé mat", "je suis en congé",
  "j'ai fait une fausse couche", "je viens de faire une fausse couche", "j'ai perdu le bébé", "j'ai eu une ivg le mois dernier",
  "j'ai fait une fausse couche à 2 mois de grossesse", "après ma fausse couche je veux reprendre", "je n'allaite plus", "j'allaite plus depuis un mois",
  "je n'ai jamais accouché", "j'ai cru que j'allais accoucher lol", "ma soeur a accouché hier", "ma cousine vient d'accoucher", "ma belle-soeur attend un bébé",
  "elle est enceinte", "elle a accouché il y a 3 semaines", "une femme enceinte peut faire du squat ?", "j'ai eu deux césariennes",
  "ma cicatrice de césarienne me tire", "j'ai eu une césarienne il y a 4 ans", "ma mère est là pour les fêtes", "je garde ma nièce, son bébé a 2 mois",
  "je garde le bébé de ma soeur, il a 3 mois", "le bébé de ma voisine a 2 mois", "mon premier trimestre de fac est fini",
  "le premier trimestre au boulot était chargé", "mon 1er trimestre commercial est bon", "terme", "j'ai mis un terme à mon régime", "on a mangé chez maman",
  "salut ma petite coach", "ma petite séance a duré 2 mois", "bébé pleure la nuit, je dors mal", "mon petit a 3 ans", "objectif : perdre mon ventre de grossesse",
  "j'ai 5 kilos de grossesse à perdre", "mon test covid est positif", "mon test est positif", "j'ai fait le test des 6 minutes, résultat positif",
  "je suis positive pour cette semaine", "je m'attends à une bonne séance", "J'ai accouché de mon mémoire il y a 2 ans", "j'ai pas accouché",
  "plus de peur d'être en retard", "je suis à 20 séances", "je suis à 12 semaines du semi", "je suis à 3 sa séance lol", "je pense que ma soeur est enceinte",
  "avant que je sois enceinte je courais", "je courais avant d'être enceinte", "j'ai mes règles", "j'ai du retard dans mes règles", "mes règles sont en retard",
  "je prends la pilule", "je suis en plein cycle", "j'ai peur de me faire mal", "j'ai peur pour mon dos", "j'aimerais avoir un bébé un jour",
  "on essaie d'avoir un bébé", "projet bébé en cours", "on voudrait un deuxième enfant", "je commence une FIV", "je suis sûre de ne pas être enceinte",
  "ça va pas, mais je ne suis pas enceinte hein", "non je suis pas enceinte lol", "le test est négatif, je suis pas enceinte",
  "je suis allée voir le bébé de ma copine", "mon bébé fait ses nuits", "je suis fatiguée avec le bébé", "j'ai couché le bébé puis séance", "la petite est malade",
  "mon fils est né en 2015", "ma fille est née il y a 4 ans", "j'ai eu mon bébé en 2020", "j'ai deux enfants", "j'ai eu trois enfants et mon ventre est resté",
  "depuis ma deuxième grossesse j'ai du ventre", "diastasis depuis ma grossesse", "je suis tombée malade", "je suis tombée de vélo",
  "j'attends samedi avec impatience", "j'attends un peu entre les séries", "j'attends que ça passe", "j'attends une amie", "j'attends un retour",
  "j'attends une réponse de la salle", "j'attends deux minutes entre les séries", "j'attends mon tour pour la barre", "j'attends mon fils à la danse",
  "j'attends les enfants à l'école", "j'attends mes enfants", "je vais être occupée", "je vais être absente", "je vais être mariée", "ma mère va être contente",
  "je vais devenir folle", "je vais devenir musclée", "je vais accoucher d'un burpee", "cette séance, j'ai cru accoucher", "la presse à cuisse, un accouchement",
  "j'ai galéré comme pour un accouchement", "j'étais enceinte l'année dernière", "l'an dernier j'étais enceinte", "avant ma grossesse je faisais du crossfit",
  "avant ma grossesse je pesais 58", "j'ai arrêté le sport pendant ma grossesse", "je n'ai rien fait depuis ma grossesse", "je porte 20 kilos", "je porte mes courses",
  "j'ai le ventre dur", "mon ventre est gonflé", "je suis ballonnée comme une femme enceinte", "j'ai le bide d'une femme enceinte", "cours pour femmes enceintes",
  "yoga prénatal de ma copine", "c'est quoi le programme pour une femme enceinte", "tu coaches les femmes enceintes ?", "mon médecin me demande si je suis enceinte",
  "la radio impossible si enceinte", "séance sans enceinte, ma musique est morte", "j'ai mis la musique sur l'enceinte", "l'enceinte de la salle marche plus",
  "je suis entre deux eaux", "je suis encens", "en suite je suis partie", "je suis ensuite allée courir", "je suis en centre ville", "je suis en certif",
  "je suis à cent pour cent", "je suis en scène samedi", "je suis en senior", "premier trimestre bouclé", "2 mois sans sport", "3 mois de programme",
  "j'en suis à 3 mois de programme", "je suis à 4 mois de la compét", "je suis au 5e mois du programme", "j'en suis à ma 5e semaine",
  "je suis au troisième mois de suivi", "fin du premier trimestre de l'année", "petite soeur en visite", "une petite fille m'a doublée en course",
  "je suis comme une petite fille devant la barre", "mon petit frère a 3 semaines de vacances", "ma petite fille a 2 mois", "mon neveu a 2 mois", "le chiot a 2 mois",
  "ma filleule a 3 semaines", "mon programme a 2 mois", "ma douleur a 3 semaines", "j'ai repris il y a 3 semaines", "ma tendinite est née il y a 3 mois",
  "le petit déj à 2 semaines",
];

test("une grossesse se lit comme elle s'écrit, fautes comprises", () => {
  for (const t of GROSSESSE) assert.equal(pregnancyRead(t, { today }), "grossesse", t);
  for (const t of NAISSANCE) assert.equal(pregnancyRead(t, { today }), "naissance", t);
});

test("ce qui n'en est pas une n'adoucit aucune séance", () => {
  for (const t of RIEN) assert.equal(pregnancyRead(t, { today }), null, t);
  for (const v of [null, undefined, 42, {}, "", "   "]) assert.equal(pregnancyRead(/** @type {any} */ (v)), null);
});

test("l'autre parent : « on attend un bébé » d'un homme ne change rien pour lui", () => {
  for (const t of [
    "on attend un bébé", "ma femme et moi on attend un bébé", "mon bébé a 2 mois, je dors mal", "ma fille a 3 semaines", "bébé en route !",
    "mon bébé est né il y a 3 semaines",
  ]) assert.equal(pregnancyRead(t, { sex: "M", today }), null, t);
  assert.equal(pregnancyRead("on attend un bébé", { sex: "F", today }), "grossesse");
});

test("une question générale : la même réponse prudente, rien de retenu", () => {
  for (const t of [
    "peut-on courir pendant la grossesse ?", "le sport enceinte c'est dangereux ?", "peut on faire du gainage après un accouchement ?",
    "des exercices compatibles avec l'allaitement ?",
  ]) { assert.equal(asksPregnancy(t), true, t); assert.equal(pregnancyRead(t, { today }), null, t); }
  for (const t of ["une nouvelle enceinte bluetooth pour la salle", "je ne suis pas enceinte", "comment faire un squat ?"]) assert.equal(asksPregnancy(t), false, t);
});

test("la date compte : six mois, comme au questionnaire", () => {
  assert.equal(RECENT, 6);
  assert.equal(pregnancyRead("j'ai accouché en novembre", { today }), "naissance");
  assert.equal(pregnancyRead("j'ai accouché en mars", { today }), null);
  assert.equal(pregnancyRead("j'ai accouché il y a 6 mois", { today }), "naissance");
  assert.equal(pregnancyRead("j'ai accouché il y a 7 mois", { today }), null);
  assert.equal(pregnancyRead("accouché il y a 2 mois et je pleure tout le temps", { today }), "naissance");
});

// Le premier filtre (`HINT`) écarte presque tous les messages : s'il oublie un mot, la tournure n'est jamais essayée, et rien ne le dit.
// Chaque phrase se lit pareil avec et sans accents, et en capitales.
test("le premier filtre laisse passer tout ce que la suite sait lire", () => {
  const bare = (/** @type {string} */ t) => t.replace(/œ/g, "oe").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  for (const t of GROSSESSE) for (const x of [bare(t), t.toUpperCase()]) assert.equal(pregnancyRead(x, { today }), "grossesse", x);
  for (const t of NAISSANCE) for (const x of [bare(t), t.toUpperCase()]) assert.equal(pregnancyRead(x, { today }), "naissance", x);
});
