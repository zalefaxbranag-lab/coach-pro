# Couche domaine (`src/domain/`)

Données et fonctions **pures** d'Élan : aucune dépendance, aucun accès au DOM, au réseau, à `Date.now()` ni à
`Math.random`. Seules les fabriques appelées par l'interface (`newProgram`, `newSession`, `newBlock`, `newItem`)
tirent un identifiant aléatoire (`uid`). Tout le reste est déterministe : même entrée, même sortie.

Tests : `node --test tests/domain/` (le fichier `tests/domain/index.js` charge les `*.test.js`, car Node 22 traite un
dossier passé à `--test` comme un module). Types : `tsc -p .`.

## zones.js

| Export | Rôle |
|---|---|
| `ZONES` | `[{id, label}]` : nuque, epaule, coude, poignet, haut_dos, bas_dos, abdos, hanche, ischios (« Arrière de la cuisse »), genou, mollet, cheville, pied |
| `ZONE_IDS` | ids dans l'ordre |
| `zoneLabel(id)` | libellé (« Bas du dos ») ; id inconnu → version lisible de l'id ; vide → « Zone » |
| `isZone(id)` | vrai si la zone existe |

## exercises.js

`EXERCISES` : 187 exercices (salle, maison, extérieur), noms français usuels, ids ascii kebab-case **stables**.

```js
/** @typedef {{ id, name, aliases:string[], region:'haut'|'bas'|'tronc'|'cardio'|'mobilite', pattern, equipment:string[],
 *  unit:'reps'|'sec'|'m', load:'charge'|'poids_du_corps'|'aucune', incrementKg, zones:string[], alternatives:string[], cue? }} Exercise */
```

- `zones` : zones **sollicitées**, la principale en premier (sert à « douleur sur une zone sollicitée ») : ce qui travaille, et
  ce qui encaisse (une course ou un saut : genou, cheville, mollet, pied).
- `incrementKg` : 2,5 bas du corps barre/machine ; 2 haltères, kettlebell, poulie et barre haut du corps ;
  1 isolation (bras, élévations, arrière d'épaule) et développé militaire ; 0 sans charge.
- `alternatives` : 2 à 4 ids existants ; au moins une ménage la zone principale quand un exercice du même
  mouvement le permet (vérifié par les tests).
- `pattern` : squat, charniere, pont, fente, hanche_laterale, quadriceps, ischios, mollets, poussee_horizontale,
  poussee_verticale, ecarte, elevations, arriere_epaule, trapezes, tirage_horizontal, tirage_vertical, biceps, triceps,
  avant_bras, gainage, flexion_tronc, rotation, extension_dos, porte, complet, metabolique, pliometrie, cardio,
  mobilite, etirement, respiration, equilibre.

| Export | Rôle |
|---|---|
| `getExercise(id)` | `Exercise \| undefined` |
| `searchExercises(q, limit = 20)` | insensible casse/accents/pluriels, mots dans le désordre, une faute de frappe tolérée sur les mots longs ; meilleurs d'abord ; requête vide → début de la bibliothèque |
| `exerciseByName(name)` | correspondance floue pour l'import et la dictée (« dc », « développé-couché barre », « squats », « Tractions 4x8 ») ; `undefined` si rien de proche ou deux candidats aussi plausibles |
| `alternativesFor(id, avoidZones = [], limit = 8)` | `Exercise[]` : d'abord les alternatives listées, puis même mouvement, puis même région ; aucune ne sollicite une zone de `avoidZones` |
| `exercisesFor(equipment)` | exercices faisables avec ce matériel (tapis et chaise supposés disponibles) |
| `defaultPrescription(id)` | prescription de départ pour un ajout **manuel** dans l'éditeur (jamais pour un import) |
| `normText(s)` | normalisation de comparaison (minuscules, sans accents, ponctuation → espaces) |
| `EQUIPMENT`, `REGIONS` | `[{id, label}]` pour les filtres et l'accueil solo |

## effort.js

Ce que demande un exercice (VE-02) : `effortOf(id)` de 1 (doux) à 5 (exigeant), `impactOf(id)` de 0 (aucun choc) à 2 (sauts,
sprints), et `noHarder(to, from)` : `to` ne demande pas plus que `from`, et n'a pas plus de chocs. Un exercice ajouté à la
bibliothèque doit y avoir sa ligne (vérifié par les tests) ; sans elle, il compte comme exigeant.

## program.js

Champs d'un programme à bien distinguer (voir `Program` dans `src/lib/types.js`) :
- `name` : le nom que l'élève voit. Pour une copie d'élève, il peut différer du nom du modèle : à l'assignation, le coach
  donne aux élèves un nom propre (`E.assignProgram({ name })`, proposé par `cleanProgramName`, CP-17) ; ce nom compte
  comme un réglage de l'élève, gardé quand le modèle change.
- `notes` : **consignes pour l'élève**, montrées à l'élève (côté coach : « Consignes pour l'élève »). Une consigne de sécurité
  (« si douleur au genou au-dessus de 3 sur 10 : stop ») y a sa place, en français simple.
- `coachNotes` : **notes privées du coach**, jamais montrées à l'élève, jamais dans `diffPrograms` (donc ni dans un message à
  l'élève, ni dans l'aperçu « Appliquer »). L'import y range ce qui est interne : doutes (« ?? »), ratures, remarques sur un
  autre élève, abréviations seules.
- `level` : niveau de **suivi dans l'app** (Essentiel, Complet, Expert : ce que l'app montre et demande à l'élève) ;
  `audience` : public visé (niveau sportif), facultatif.

| Export | Rôle |
|---|---|
| `BLOCK_TYPES` | `[{type, label, hint}]` pour les 8 types de bloc |
| `GOALS`, `LEVELS` | `[{id, label}]` (objectifs et niveaux de suivi dans l'app, `'tous'` compris) |
| `AUDIENCES` | `[{id, label}]` : public visé (`debutant`, `intermediaire`, `confirme`), facultatif ; à ne pas confondre avec `level` |
| `newProgram(patch)` / `newSession(patch)` / `newBlock(type, patch)` / `newItem(exerciseIdOrName, patch)` | fabriques (id aléatoire). `newItem` reprend le nom de la bibliothèque si l'exercice est reconnu, **sans inventer de prescription** (pour un ajout manuel : `newItem(id, { ...defaultPrescription(id), alternatives: [...] })`) |
| `repairProgram(p, { linkExercises? })` | ne jette jamais ; complète et assainit (tableaux manquants ou imbriqués, nombres invalides ou négatifs, ids manquants ou en double, types inconnus → `texte` en gardant le texte lisible) ; déterministe et idempotent. `linkExercises: true` relie les exercices sans `exerciseId` à la bibliothèque par leur nom (utile après un import) |
| `validateProgram(p)` | liste des problèmes (vide = valide) |
| `cloneForClient(template, { clientId, id, now })` | copie profonde liée : `templateId`, `templateVersion = template.version`, `clientId`, `id`, `updatedAt = now`, `version = 1` ; ids des séances, blocs et exercices **conservés** ; aucune référence partagée. Garde la base de la fusion suivante : `templateItems` (`templateSig` : `itemBase`, une empreinte par groupe de champs), `templateHead` (`headSig` : nom, durée, notes, objectif, niveau, notes privées, public), `templateSessions` (`structureSig`) |
| `mergeCopyDetail(template, copy, now, take?)` | fusion à trois voies d'une copie d'élève avec la nouvelle version de son modèle (base : les empreintes de la copie), champ par champ : la copie ne reçoit que ce que le modèle a changé depuis, ce que le coach a changé pour l'élève reste ; ce qui a changé des deux côtés est un conflit (`conflicts` : `{ key, kind, where, what, mine, theirs }`), la version de l'élève sauf pour les clés de `take` ; exercice remplacé pour l'élève : jamais remis en douce ; jours de l'élève gardés ; copie plus ancienne ou sans empreinte : repli prudent. Règles détaillées : engine/README, « Propagation d'un modèle ». Pure, `now` en argument |
| `mergeCopy(template, copy, now)` | `mergeCopyDetail(...).program` : conflits tranchés pour l'élève |
| `structureSig(p)` / `blockSig(b)` / `templateSig(p)` / `headSig(p)` / `itemSig(it)` | empreintes de la base : structure ordonnée (séances et leurs champs, blocs et leurs réglages, ids des exercices), réglages d'un bloc, chaque exercice (sans charge ni alternatives), en-tête |
| `diffPrograms(a, b)` | `[{kind:'ajout'\|'retrait'\|'modif', label}]` : « Séance A : Squat goblet 3×10–12 → 4×6 », « Ajout : Fentes marchées (Séance B) », « Retrait : Séance C », « Planning : … → … », « Objectif : Force → Prise de muscle », « Séance A : durée 45 min → 60 min », « Séance A : Gainage passe en Superset · 3 tours », « Ordre des séances modifié ». Liste tout ce qui se voit : sert d'aperçu exact de la propagation d'un modèle |
| `describeItem(item)` | « 4 × 8–10 · 60 kg · RIR 2 · repos 1 min 30 », « 3 × 45 s », « 400 m », « 75 % du max » |
| `describeBlock(block)` | « Superset · 3 tours », « EMOM 12 min », « AMRAP 10 min », « Intervalles 8 × 30 s / 30 s », « Consigne » |
| `sessionMinutes(session)` | durée fixée par le coach (`session.minutes`) sinon estimation ; arrondie à 5 min |
| `estimateMinutes(session)` | estimation seule : séries × (exécution + repos + 15 s) + installation, blocs minutés, intervalles |
| `programSummary(p)` | « 4 séances · lun, mar, jeu, ven » / « 3 séances par semaine, jours libres » |
| `isBlankProgram(p)` | vrai pour un modèle laissé tel que `newProgram` l'a créé (« Nouveau programme », une « Séance A » vide, réglages par défaut, version 1, sans notes ni élève) : l'éditeur le retire quand on en sort sans rien y faire et n'y montre pas de point à vérifier (CP-23) |
| `cleanProgramName(name, { firstNames? })` | `{ name, removed }` : nom montrable à l'élève (CP-17, CP-20). Retire « (ma version) », une remarque après « ⚠ », les prénoms d'élèves donnés (et « de », « pour » devant), « PROG » en tête ; capitales en casse normale (sigles gardés : DC, EMOM…) ; morceaux joints par « – ». « NADIA — reprise ⚠ genou G » → « Reprise » ; « PROG FORCE – Karim – bloc 3 » → « Force – bloc 3 ». `removed` : ce qui a été retiré. Peut rendre "" (le nom n'était qu'un prénom) |
| `calmCaps(name)` | casse normale pour un nom écrit en capitales (« LUNDI » → « Lundi », « SÈCHE EMOM » → « Sèche EMOM ») ; sinon inchangé |
| `firstNamesIn(name, firstNames)` | les prénoms de la liste présents comme mots entiers dans le nom (accents et casse ignorés) |
| `itemsOf(session)` | exercices à plat, ordre des blocs |
| `findItem(program, itemId)` | `{session, block, item} \| null` |
| `fmtSec(s)`, `fmtDist(m)` | « 1 min 30 », « 1,5 km » |

Conventions des blocs : `superset`/`circuit` → `rounds` + `restSec` (repos entre tours), items sans `sets` ;
`emom`/`amrap` → `minutes` (EMOM : les items alternent minute par minute) ; `intervalles` → `rounds` × (item `sec`
ou `m`) / `restSec` ; `mobilite` → `minutes` facultatif ; `texte` → `text`.

## templates.js

`TEMPLATES` (9 modèles, `version: 1`, `updatedAt: 0`, `source: {kind:'bibliotheque'}`) et `getTemplate(id)`.
Ids des séances/blocs/exercices dérivés de la position : `tpl-…-s1`, `tpl-…-s1-b2`, `tpl-…-s1-b2-i3`.

| id | Niveau | Planning |
|---|---|---|
| `tpl-fullbody-debutant` | essentiel | fixe lun, mer, ven (A/B/C) |
| `tpl-reprise-douce` | essentiel | souple 2/sem |
| `tpl-haut-bas` | complet | fixe lun, mar, jeu, ven |
| `tpl-seche-expert` | expert | fixe lun, mar, jeu, ven, sam (4 muscu + intervalles, RIR, tempos) |
| `tpl-renfo-coureur` | complet | souple 2/sem (circuits, gainage, unilatéral, pliométrie légère) |
| `tpl-force-5x5` | expert | fixe lun, mer, ven (A/B en alternance) |
| `tpl-force-pourcent` | expert | fixe lun, mer, ven (4 semaines, 12 séances, charges en % du max : `src/engine/max.js`) |
| `tpl-perte-poids-circuit` | complet | souple 3/sem (EMOM, AMRAP, intervalles) |
| `tpl-mobilite-sante` | essentiel | souple 2/sem |

Les modèles sont des références partagées : ne jamais les modifier, passer par `cloneForClient`.

## health.js

`HEALTH_QUESTIONS` (7 questions oui/non, formulation maison, `{id, text, hint?}`), `HEALTH_IDS`, `isFlagged(answers)`
(un seul `true` suffit ; entrée abîmée → `false`), `missingAnswers(answers)`, `HEALTH_INTRO`, `HEALTH_NOTICE`
(au moins un « oui »), `HEALTH_OK` (tout « non »). Aucun avis médical.

## nutrition.js

| Export | Rôle |
|---|---|
| `bmr({sex, kg, cm, age})` | Mifflin-St Jeor ; X = moyenne H/F ; entrées bornées, jamais NaN |
| `targets({sex, kg, cm, age, activity, goal})` | `{kcal, protein, floorKcal}` ; `floorKcal` = métabolisme de base arrondi à la dizaine supérieure, **jamais franchi** ; perte de poids : −18 % (500 kcal au plus) ; prise de muscle : +10 % (350 au plus) ; force : +5 % ; protéines 1,6 à 2 g/kg (poids plafonné à un IMC de 27) |
| `FOODS` | ~150 aliments courants (valeurs pour 100 g ou 100 ml), alias, portion usuelle, pièce comptable, poids des contenants |
| `parseMeal(text)` | `{label, kcal, protein, items:[{name, qty, unit, kcal, protein, g, text, foodId}], confidence, unknown}` ou `null` |
| `getFood(id)` | aliment par id |

`parseMeal` gère « 2 œufs », « 150 g de riz », « 1,5 banane », « un yaourt grec », « une part de pizza », « 1/2 avocat »,
« une demi-baguette », « 2 tranches de jambon », « un verre de vin », « un litre de coca », « 2 tartines de pain
complet », pluriels et accents ; sans quantité : portion usuelle (pluriel d'un aliment comptable : la portion usuelle
en pièces, deux au moins, ex. « des sushis » → 8). « riz » et « pâtes » seuls = cuits ; « riz cru » pour le poids sec.
Une mesure explicite garde l'unité tapée (`qty: 1, unit: "l"`, `g: 1000`).
`confidence` : `haute` (tout compris, quantités données), `moyenne` (portions usuelles ou un reste non compris),
`basse` (autant de mots inconnus que d'aliments).
