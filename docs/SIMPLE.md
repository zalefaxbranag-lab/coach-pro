# Élan — la règle de simplicité (elle prime sur tout le reste)

Demain, un coach et un élève ouvrent l'app pour la première fois, chacun sur son téléphone. Personne ne leur explique
rien. S'ils se demandent « je fais quoi, là ? », on a perdu. L'app reste aussi complète qu'avant : elle montre une
chose à la fois, et range le reste à un toucher.

## 1. Les dix règles

1. **Un écran = une question.** Coach, Aujourd'hui : « qui a besoin de moi ? ». Élève, Aujourd'hui : « je fais quoi
   maintenant ? ». Ce qui ne répond pas à la question de l'écran n'y est pas.
2. **Une seule action principale** : un seul bouton plein visible à la fois (`primary` ou `inverse`). Le deuxième geste
   utile peut être un bouton discret. Tous les autres vont dans « ⋯ » (`More`, `src/ui/more.js`).
3. **Au premier regard** : trois chiffres au plus, environ 60 mots au plus (hors barre d'onglets).
4. **La phrase d'abord**, le chiffre ensuite, le détail derrière une ligne qui s'ouvre (« Voir le détail »). « Tu as
   soulevé 4 kg de plus qu'en septembre » vaut mieux que quatre courbes.
5. **Rien à dire = rien à l'écran.** Pas de carte vide, pas de « 0 », pas de tuile à zéro. Seul l'état vide de la page
   entière parle : il dit la prochaine chose à faire, avec un bouton.
6. **Une seule fois.** Une information, un geste : un seul endroit par écran.
7. **Pas de mode d'emploi.** Aucun paragraphe sous chaque réglage. Une explication apparaît quand elle sert : la
   première fois, ou derrière « Pourquoi ? ».
8. **La couleur appelle à agir.** Le reste est neutre. Un badge coloré au plus par ligne.
9. **Une ligne de liste** = un visage (ou une icône), un nom, UNE phrase courte, un chevron. Pas de troisième ligne.
10. **Rien n'est perdu.** Chaque fonction d'avant reste atteignable, à deux touchers au plus de l'endroit où on la
    cherche. La sécurité ne se range jamais : alerte, douleur forte, réponse santé « oui », malaise restent visibles
    tout de suite, comme avant.

Mots : ceux de tous les jours. Une phrase tient en douze mots. Pas de jargon, pas d'abréviation, pas de sigle. Un
bouton dit ce qui va se passer (« Envoyer à Julie »), jamais « OK » ni « Valider » tout seul.

Espace : on respire. 24 px entre deux blocs, 16 px dans une carte. Moins de blocs, plus grands. Le pouce atteint
l'action principale sans changer de main.

Rythme : ce qu'on touche répond tout de suite (moins de 100 ms), et l'écran dit ce qui vient de se passer.

## 2. Les noms

| Avant | Après | Où |
|---|---|---|
| À traiter | **Aujourd'hui** | onglet et titre du coach |
| Activité | **Paiements** | onglet et titre du coach |
| Fil | **Messages** | onglet de la fiche élève ; onglet de l'élève (au lieu du prénom du coach) |
| Dossier (fiche) | **Infos** | onglet de la fiche |
| Aujourd'hui (fiche) | **Suivi** | premier onglet de la fiche |
| Inviter | **Ajouter un élève** | bouton des Élèves |

Les adresses (`#/coach/activite`, `?tab=fil`…) ne changent pas : les liens gardés par les gens marchent toujours.

## 3. La cible, écran par écran

### Coach

**Aujourd'hui** — « Qui a besoin de moi ? »
- Titre « Bonjour Léa », puis UNE phrase : « 13 choses à voir. » ou « Tout est à jour. » (le même nombre que la pastille).
- À droite du titre, l'anneau du jour avance à chaque sujet réglé. Sous la phrase, une bande : la semaine de ses élèves (séances,
  records, sept barres), qui ouvre « Mon élan ». Tout est réglé : l'anneau plein, une fois en fête.
- La plus importante est ouverte : visage, une phrase (« Nina a répondu oui au questionnaire santé »), deux lignes de
  détail au plus, UN bouton plein, un « ⋯ » pour le reste (appeler, voir les réponses, plus tard, pas besoin de réponse).
- Les autres sont des lignes : visage, nom, une phrase, chevron. Toucher une ligne l'ouvre (et referme la précédente).
  Les semblables sont groupées (« 5 bilans à valider »). Au-delà de six lignes : « Voir les 7 autres ».
- Le temps gagné, les réglages du copilote, ce qui a été fait tout seul : une ligne discrète en bas, pas en haut.
- Aucun élève encore : trois étapes cochées au fur et à mesure (« Ajoute ton premier élève », « Donne-lui un
  programme », « Envoie-lui son lien »), un seul bouton : l'étape du moment.

**Élèves** — « Comment va untel ? »
- Titre « Élèves », un bouton « Ajouter un élève ». Recherche à partir de 8 élèves. Deux choix : « Tous » / « À voir ».
- Une ligne par élève : visage, nom, une phrase qui dit où il en est, chevron. Trier, écrire à plusieurs, impayés : « ⋯ ».

**Fiche élève** — « Où en est cette personne, et qu'est-ce que je fais ? »
- En-tête court : visage, nom, une phrase d'état avec son icône. Un bouton « Écrire », un « ⋯ » (appeler, modifier la
  fiche, séance faite ensemble, pause, terminer…). Objectif, niveau, format, ancienneté : dans « Infos ».
- Onglets : Suivi · Programme · Messages · Infos. « Suivi » montre la semaine, une douleur et la séance
  du jour ; ce qui a changé tient sur une ligne (« 7 changements ») qui ouvre sa page.

**Programmes** — « Qu'est-ce que je donne à mes élèves ? »
- « Donnés à mes élèves » d'abord, les miens comme les modèles prêts, puis le reste des miens : nom, une phrase
  (« 3 séances par semaine, 3 élèves »), chevron.
- « + » ouvre trois choix : importer le mien (PDF, photo, texte), partir d'un modèle, partir de zéro.
- Les modèles : une ligne « Modèles prêts à l'emploi » qui ouvre leur page (la recherche et les filtres sont là).
- Aucun programme : ces trois choix, en grand, avec « Importer le mien » en premier.

**Paiements** — « Qui me doit quoi ? »
- Un grand chiffre : encaissé ce mois-ci ; en dessous une phrase : ce qui reste attendu.
- « À relancer » : une ligne par élève, un geste. Personne : « Tout le monde est à jour. »
- Le reste en lignes qui ouvrent leur page : par élève, chiffres du mois, seuils de l'année, exporter.

**Mon élan** — « Est-ce que mon travail porte ? » : la semaine en grand, qui mérite un bravo (un mot prêt, à relire et envoyer), les douze
dernières semaines, les paliers. Aucun classement, personne montré du doigt.

**Moi** — des lignes, chacune ouvre sa page : Mon profil et ma marque · Mon élan · Ma façon de coacher · Mon copilote · Mes tarifs ·
Mes données · Affichage · Aide et mentions. Sous chaque réglage : au plus une phrase.

**Éditeur, assignation, import** : garder la puissance, cacher les options rares derrière « Plus d'options » ; un seul
bouton plein ; ce qui est obligatoire d'abord.

### Élève

**Aujourd'hui** — « Je fais quoi maintenant ? »
- « Bonjour Julie », puis UNE carte : la séance du jour (nom, durée), un bouton « Commencer », un « ⋯ » (version courte,
  la déplacer, pas possible aujourd'hui, voir le contenu). Repos : « Repos aujourd'hui », et la prochaine séance.
- La forme (sommeil, énergie, douleur) se demande quand elle sert : au moment de commencer, en une feuille de trois
  questions qu'on peut passer. Les jours sans séance : une ligne « Comment tu te sens ? ».
- Un mot du coach non lu : une ligne avec son visage. Lu : il disparaît d'ici (il est dans Messages).
- « Ma semaine » : l'anneau des séances, les jours, la flamme des semaines d'affilée, le niveau. Toucher la carte ouvre « Mon élan ».
  Rien avant la première séance ; elle s'efface quand une douleur ou un signe passe avant.
- « Ma journée » : habitudes et repas du jour, en lignes à cocher ; le prochain repas prévu se lit en clair ; dessous, « Prendre mon
  plat en photo ».
- UN bouton discret « Noter quelque chose » : raconter ma journée, mon poids, un repas, une douleur, corriger hier.
- Premier jour, pas encore de programme : « Léa prépare ton programme. Tu le recevras ici. » et une seule chose à faire.

**Séance en cours** — « Je fais quoi, maintenant, là ? » : un exercice à la fois, gros chiffres, un bouton « Série
faite ». Tout le reste (remplacer, douleur, note, vidéo, réglages du repos) sous « ⋯ », sauf la douleur et le malaise, toujours
visibles.

**Séances** — « C'est quoi ma semaine ? » : la semaine, la suite en lignes, une ligne « Mon programme » qui ouvre le tout.

**Nutrition** — « Il me reste quoi, et je note comment ? » : la semaine en sept ronds, un anneau (ce qui reste), trois barres, UN gros
bouton « Prendre mon plat en photo ». Puis le prochain repas prévu (« Mangé » / « Autre chose »), les repas du jour, un seul conseil, ses
suivis. Le reste en lignes : Ma semaine · Ma journée type · Idées de repas · Mes réglages. Jamais un reproche, jamais « tu as dépassé ».

**Progrès** — « Est-ce que ça marche ? » : une phrase forte et vraie, puis trois lignes au plus (mes records, mon poids,
ma régularité) qui ouvrent chacune leur page, et la carte du corps : les muscles travaillés en quatre semaines. Pas encore de quoi le dire : « Tes premiers progrès arrivent après 2 séances. »

**Messages** — comme une messagerie connue. Un champ, un micro, une pièce jointe. L'assistant : une ligne en haut.

**Bilan** — une question par écran ou une seule page courte ; on voit la fin.

**Moi** — des lignes : Ce que Léa voit · Ma santé · Mon cycle (si utile) · Mes données · Affichage · Aide.

## 4. Budgets (écran de téléphone, 390 × 844)

`node tools/simple.mjs` les mesure dans la démo (élève et coach bien remplis : le pire cas). Hauteur de la page,
boutons de la page, boutons et mots du premier écran. Dépasser demande une raison écrite dans le rapport.
Les hauteurs comptent les 98 px que la page garde sous la barre d'onglets, qui flotte.
La nutrition a coûté 220 px à l'accueil du coach (« Dans leurs assiettes », tout en bas : des photos, rien à décider), une puce à la fiche et
l'avatar « Moi » aux pages de l'élève, dont la barre a gagné l'onglet Nutrition. Dans cet onglet, sept des boutons sont les jours de la semaine.

| Écran | Hauteur | Boutons | 1er écran | Mots | Avant |
|---|---|---|---|---|---|
| Accueil | 844 | 5 | 5 | 45 | 898 px, 8 boutons, 106 mots |
| Coach, Aujourd'hui | 1 420 | 18 | 9 | 70 | 2 313 px, 40 boutons dont 8 pleins, 131 mots |
| Élèves | 1 600 | 22 | 12 | 80 | 2 104 px, 25 boutons |
| Fiche élève | 1 200 | 14 | 12 | 70 | 1 983 px, 19 boutons |
| Fiche, Nutrition | 2 250 | 30 | 17 | 80 | n'existait pas |
| Programmes | 1 200 | 12 | 8 | 70 | 2 236 px, 24 boutons |
| Paiements | 1 200 | 12 | 8 | 60 | 3 452 px, 30 boutons |
| Coach, Moi | 900 | 12 | 11 | 60 | 4 197 px, 49 boutons |
| Élève, Aujourd'hui | 1 200 | 13 | 7 | 70 | 2 321 px, 27 boutons dont 3 pleins |
| Séances | 1 100 | 12 | 10 | 60 | 1 923 px, 23 boutons |
| Élève, Nutrition | 2 100 | 34 | 17 | 80 | n'existait pas |
| Progrès | 1 400 | 12 | 8 | 60 | 2 564 px, 18 boutons |
| Élève, Moi | 900 | 12 | 11 | 60 | 1 894 px, 17 boutons |

## 5. Les états du premier jour (vrais comptes)

Un vrai coach commence avec **zéro élève, zéro programme**. Un vrai élève commence avec **un coach, parfois pas encore
de programme, aucun message, aucun historique**. Ces écrans-là sont les premiers que verront tous les clients : ils
comptent autant que les écrans pleins. Jamais une page blanche, jamais une statistique à zéro, toujours la prochaine
chose à faire.
