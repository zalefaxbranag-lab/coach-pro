# Moteur Élan (`src/engine/`) et démo (`src/demo/`) — API publique

Tout ce qui est ici est **pur** : aucune horloge, aucun hasard, aucun DOM, aucun store. L'heure arrive en argument
(`now`, en ms), le fuseau vient de l'élève (`client.timezone`, repli `Europe/Paris`). Même entrée → même sortie.
Une journée commence à **4 h** (fuseau de l'élève) ; les jours sont des clés `'AAAA-MM-JJ'`.
Chaque `Decision` porte `engine: 'e1'` (`ENGINE_VERSION`). Les textes sont en français, tutoiement, phrases courtes.

```js
import * as E from "../../engine/index.js";          // lecture + commandes
import { simulate } from "../../demo/simulate.js";
import * as LIVE from "../../demo/live.js";
```

Ces signatures sont figées. On peut **ajouter** des champs aux retours, jamais en retirer.

---

## 1. Règles d'appel depuis l'UI

- **Commandes** (`src/engine/commands.js`) : `cmd(world, args, now) → World`. Immuables (le monde reçu n'est jamais
  modifié, partage structurel). **Argument invalide ou rien à faire → le même monde est renvoyé (même référence)** ;
  aucune commande ne lève d'erreur. Test côté UI : `if (next === world) …` (rien n'a changé).
- Capturer l'heure **avant** `store.update` (le store peut rejouer la fonction) :
  ```js
  const now = Date.now();
  store.update("Série notée", w => E.logSet(w, { clientId, itemId, kg: 40, reps: 10, feel: "correct" }, now));
  ```
- **Identifiants** : chaque commande qui crée quelque chose accepte un `id` facultatif (`/^[A-Za-z0-9_.:-]{1,80}$/`).
  Sans `id`, il est dérivé (préfixe + élève + instant), jamais aléatoire. Pour retrouver ce qui vient d'être créé :
  passer son propre `id`, ou relire (`sessionInProgress`, `todayFor`, `world.messages`…).
- **Synchronisation** : `E.syncWorld(world, now) → World` crée les décisions logistiques de l'agenda (séances
  décalées, sautées, express…) et les bilans hebdomadaires du jour (avec leurs propositions de stratégie). À appeler
  au chargement d'un monde et quand la journée change (ex. toutes les minutes : renvoie le même monde s'il n'y a rien
  à faire). `store.update("Mise à jour", w => E.syncWorld(w, now), { undoable: false })`.
- Le dispatcher `E.COMMANDS` (nom → fonction) et `E.run(world, name, args, now)` servent aux actions de l'IA
  (`src/ai/actions.js`) : nom inconnu → monde inchangé.
- **Mode solo** (`world.coach === null`) : aucun texte produit ne parle d'un coach (« Ton programme : Full body
  (3 séances par semaine). Il commence à ta prochaine séance. », « Comme prévu dans ton programme. », « Pas encore de
  programme : choisis-en un dans Séances. »). Les fonctions « monde » (`todayFor`, `agendaFor`, commandes) le
  détectent seules. Les fonctions sans monde (`agenda`, `todayPlan`, `nextTarget`, `nutritionFor`) sont neutres par
  défaut ; `opts.coachName` (prénom) personnalise (« Charge prévue par Léa : 20 kg. »), `opts.solo` force le solo.
- Les lectures `agenda` et `todayPlan` sont mémorisées par identité des objets du monde (immuable) et renvoient des
  copies : on peut modifier ce qu'elles renvoient sans risque. (En interne, `sharedPlan` renvoie la même séance sans
  copie : réservé au moteur, qui ne la modifie jamais.)
- **Nombres dans les textes** : tout nombre produit passe par le format `fr-FR` (`src/lib/format.js`) : virgule
  décimale, espace fine insécable (U+202F) entre les milliers (« il te reste 1 873 kcal », « jamais sous 1 810 kcal »).
  L'espace insécable avant « ! ? ; : » est ajoutée à l'affichage (`src/lib/html.js`),
  pas par le moteur. Pour « N séances sur M » : `E.doneOf(done, planned, unit?)` (« 2 séances sur 3 » ; au-delà du prévu, jamais
  « 2 séances sur 1 » mais « 2 séances faites (1 prévue) » ; `unit = 'série'` possible).
- **Durées** : `E.secTxt(sec)` → « 45 s », « 1 min 05 », « 1 min 30 », « 20 min », « 1 h 30 ». Toute durée produite
  par le moteur ou le direct passe par là (« Tiens 20 min par série. », « Tenu 1 min 30 à chaque série la dernière
  fois : vise 1 min 35. »), jamais « 1 200 s ».
- **Mobilité** : exercice de la région `mobilite` (mobilité, étirement, respiration, équilibre) ou exercice placé dans
  un bloc `mobilite` → consigne fixe (`kind:'prevu'`, jamais de hausse, jamais « Ralentis la descente pour corser ») :
  « En douceur, dans une amplitude confortable. », « Étire en douceur, sans douleur. », « Respire lentement, sans
  forcer. », « Cherche la stabilité, un appui à portée de main. ». Pas de record non plus (voir `recordable`).
- **Séance à cheval sur la nuit** : une séance commencée il y a moins de 12 h reste « en cours » même si la journée
  de l'app a changé (commencée à 23 h 40, il est 4 h 20) : `sessionInProgress` la renvoie (`date` = jour de la
  séance), `todayFor` montre « Séance en cours : Haut du corps. », `logSet`/`finishSession` écrivent dans ce jour-là.
  Au-delà de 12 h, elle n'est plus proposée (et la journée suivante reprend normalement).
- **Début de programme** : `assignProgram` pose `program.assignedAt` (instant). Avant ce jour (fuseau de l'élève),
  rien n'est jugé avec ce programme : une séance faite reste « faite », les autres jours sont « repos », jamais
  « manquée » ; la rotation part de la première séance (A) ce jour-là ; l'assiduité ne compte rien avant.
  `updateProgram` et `propagateTemplate` gardent `assignedAt`. Monde plus ancien sans ce champ : repli sur
  `client.since` (arrivée de l'élève).
- **Premier bilan** : un bilan hebdomadaire n'est créé qu'après au moins **6 jours de suivi** (de `client.since` au
  jour du bilan) ; un élève arrivé en fin de semaine a son premier bilan la semaine suivante.

---

## 2. Lecture (élève et coach)

| Fonction | Retour |
|---|---|
| `programFor(world, clientId)` | `Program \| null` (programme courant de l'élève) |
| `clientOf(world, clientId)` / `daysOf(world, clientId)` | `Client \| null` / `Record<date, Day>` |
| `todayOf(client, now)` | clé du jour de l'élève (journée à 4 h) |
| `agenda(client, program, days, rules, now, opts?)` | `Agenda` (ci-dessous) ; `opts: {decisions?, coachName?, solo?}` (`decisions = world.decisions` pour tenir compte des annulations) |
| `agendaFor(world, clientId, now)` | raccourci de `agenda` |
| `todayPlan(client, program, days, rules, now, opts?)` | `TodayPlan` (ci-dessous) ; `opts: {decisions, sessionId?, mode?, coachName?, solo?}` |
| `todayFor(world, clientId, now, opts?)` | `TodayPlan \| null` (raccourci, `opts: {sessionId?, mode?}`) |
| `canStartSession(world, clientId, now, sessionId?)` | `{ok:boolean, why:string}` (« Séance déjà faite aujourd'hui. ») |
| `sessionInProgress(world, clientId, now)` | `{log, date, setsDone, setsPlanned, name, startedAt} \| null` : séance ouverte du jour, ou celle d'hier commencée il y a moins de 12 h |
| `nextTarget(history, item, rules, opts?)` | `{kg?, reps?, sec?, m?, why, kind, increase}` ; `opts: {exercise?, hold?, coachName?, block?}` (`block` = type du bloc : `'mobilite'` → consigne de mobilité) |
| `alternativeFor(item, avoidZones, taken?)` | `{ex, byCoach, soft?} \| null` : alternative du coach, sinon de la bibliothèque, sinon une mobilité douce (`soft:true`) ; jamais un exercice de `taken` (déjà dans la séance ou déjà choisi) |
| `painOf(readiness)` | `{zone, score, note?} \| null` (douleur du jour, note comprise) |
| `recordable(exerciseId)` / `isRecordSet(set)` | un record n'a de sens que pour un exercice de la bibliothèque chargé ou compté en répétitions (pas mobilité, étirement, respiration, cardio, gainage tenu) ; `isRecordSet` = `set.pr` sur un tel exercice (filtre aussi les marques anciennes) |
| `readinessMode(readiness, rules, opts?)` | `{mode:'normale'\|'prudente'\|'legere'\|'repos', why}` ; `opts: {sick?, zones?}` |
| `metrics(client, days, from, to, opts?)` | `Metrics` ; `opts: {program, today, viewer:'coach'\|'eleve'}` (vue coach : consentements appliqués) ; `freeSets` = séries hors programme de la période |
| `nutritionFor(client, days, today, opts?)` | `{kcal, protein, floorKcal, eaten:{kcal,protein}, left:{kcal,protein}, over, why, meals, byCoach, estimated}` ; `opts: {program?, coachName?}` |
| `clientState(world, clientId, now)` | `{tone, label, icon, sentence, detail, lastActivityAt}` (ci-dessous) |
| `receiptsFor(world, clientId, now, opts?)` | reçus de décisions des 7 derniers jours : `{decision, canUndo, text}[]` ; `opts.by: 'eleve'` (défaut) ou `'coach'` |
| `canUndo(world, decision, now, by?)` | vrai seulement si « Annuler » défait vraiment quelque chose : agenda à venir (séance décalée, sautée, express…), séance en cours (exercice remplacé ou retiré à la main), charge prévue la prochaine fois (hausse, baisse), calories, séries du programme, semaine allégée à venir. Faux pour une journée recalculée, un remplacement imposé par la douleur ou d'une séance finie, une décision déjà dépassée. `by = 'eleve'` : logistique seulement ; `'coach'` : aussi progression et stratégie validée |
| `cycleInfo(client, days, today)` | `{enabled, regular, day?, inPeriod, nextPeriod?, feel?}` (estimation des règles par moyenne si cycle régulier ; jamais d'ovulation) |
| `coachCycleView(world, clientId, now)` | `null` si non partagé, sinon `{label}` : la phase seulement (« Jour 3 du cycle, règles », « Jour 12 du cycle ») ; jamais le flux ni le ressenti |
| `pendingCheckins(world, now)` | `Checkin[]` à valider, du plus ancien au plus récent |
| `checkinDecisions(world, checkin)` | `Decision[]` des propositions du bilan (`checkin.proposals` = ids de décisions) |
| `weeklyCheckin(client, program, days, weekStart, rules, now, opts?)` | `{week, from, to, due, metrics:CheckinMetrics, proposals, summary:{text, by:'auto'}, notes}` (calcul pur, sans écrire) |
| `queue(world, now, opts?)` | `Card[]` triées (§4) ; `opts.all` : toutes les cartes, masquées comprises (faites, repoussées), sans plafond — pour retrouver une carte précise |
| `allClear(world, now)` | `{clientId, sentence, tone, icon}[]` : élèves actifs sans carte (« Tout roule ») |
| `draftFor(world, cardOrRef, now)` | `string` : brouillon déterministe à afficher avec l'étiquette « modèle » (§4) |
| `autopilot(world, from, to)` | `{count, byKind:[{kind, label, n}], minutesSaved, minutesLabel, text, label:'estimation'}` ; `from`/`to` en ms (ou clés de jour) |
| `templatesOf(world)` | modèles : bibliothèque intégrée + programmes du coach sans `clientId` |
| `assignedTo(world, templateId)` | `Client[]` dont le programme est une copie de ce modèle |
| `propagationPreview(world, templateId)` | `{clientId, firstName, changes:{kind,label}[]}[]` (« Appliquer à ces 12 élèves ? ») |

Séries pour les graphiques (`metrics.js`) : `exerciseSeries(days, exerciseId)` → `{date, kg, reps, sec, pr}[]`
(meilleure série du jour ; `pr` seulement si `recordable`), `weightSeries(days, from, to)` → `{date, kg?, avg7?}[]`,
`weeklyAdherence(client, program, days, weeks, today)` → `{week, planned, done}[]`, `exercisesOf(days)` →
`{exerciseId, name, sessions, lastDate}[]`, `recordsOf(days)` → `{exerciseId, name, kg?, reps?, sec?, date}[]`,
`sessionList(days, limit?)` → `{date, log, name, sets, tonnage, prs, minutes}[]` (plus récente d'abord).
`metrics(…).pains` → `{date, zone, score, note?}[]` : la note de « J'ai mal » est gardée quel que soit le score et
visible du coach si l'élève partage sa forme (`consents.forme`), comme la douleur elle-même.

**Hors programme** (`logFreeSet`) : stocké dans `day.free` (`FreeLog = {id, at, name, exerciseId?, sets:[{reps?, kg?,
sec?, m?}], by:'eleve'|'coach'}`), à part des séances : ni l'agenda, ni la rotation, ni l'assiduité, ni `sessionList`
ne bougent. `freeOf(day)` → `FreeLog[]` (entrées valides) ; `freeList(days, limit?)` → `{date, entry, name, sets,
tonnage, at}[]` (plus récente d'abord, `sets` = nombre de séries) ; à fusionner avec `sessionList` dans l'historique.
Une saisie de l'élève compte comme activité (`lastActivityAt`, décrochage) ; avec un `exerciseId` de la
bibliothèque, ses séries entrent dans `exerciseSeries` et `exercisesOf`.

### Agenda
```js
{ date, today: { kind:'seance'|'repos'|'faite', why, session?, sessionId?, name?, express?, optional?, inProgress?,
                 logId?, sick?, paused?, abandoned? },
  week: [{ date, kind:'seance'|'repos', status:'faite'|'manquee'|'prevue'|'repos'|'aujourdhui', sessionId?, name?,
           optional?, express?, sick?, inProgress?, by? }],   // lundi → dimanche
  next: { date, sessionId, name } | null, lag: number, days: AgendaDay[], events: AgendaEvent[], schedule }
```
`why` : « Séance du jour : Séance A. », « Tu as raté mardi : la séance B passe à aujourd'hui. »,
« Repos aujourd'hui. Prochaine séance jeudi : Séance C. »…

### TodayPlan
```js
{ date, kind, why, sessionId?, name?, minutes?, express?, optional?, inProgress?, logId?, log?, deload?,
  mode:'normale'|'prudente'|'legere'|'repos', modeWhy, readiness, sick, consult?,   // consult : douleur > 7 jours
  blocks: [{ id, type, rounds?, minutes?, restSec?, text?, items: PlanItem[] }],
  items: [{ itemId, blockId, blockType, exerciseId?, name, unit:'reps'|'sec'|'m',
            sets: [{ set, kg?, reps?, sec?, m?, rir? }],          // valeurs préremplies (dernière fois + progression)
            target: { kg?, reps?, sec?, why, kind, increase }, restSec?, note?, tempo?, rir?, zones,
            sub?: { from, fromName, to, toName, why },              // exercice remplacé aujourd'hui
            done, alternatives }],                                 // done = séries déjà notées
  substitutions: [{ itemId, from, to, toName, why }], removed: [{ itemId, name, why }],
  setsPlanned, setsDone, nutrition?: DayNutrition /* Complet et Expert */, agenda }
```

### clientState
`tone: 'ok'|'info'|'warn'|'danger'`, `icon` parmi `circle-check, info, triangle-alert, shield-alert, flame, trophy,
dumbbell, moon, clock`. Exemples de `sentence` : « Julie est en séance : 3 séries sur 16. », « Thomas n'a rien noté
depuis 3 jours. », « Tout roule : 4 séances sur 4 cette semaine. ». `detail` : « Semaine 6 · 3 séances sur 3 · poids
−0,4 kg/sem. · genou à ménager ».

---

## 3. Commandes `(world, args, now) → World`

Élève — séance
| Commande | Arguments | Effet |
|---|---|---|
| `startSession` | `{clientId, sessionId?, mode?:'normale'\|'prudente'\|'legere', id?}` | journal `en_cours` (séance du jour par défaut ; jamais deux séances le même jour) ; remplacements du plan notés + décisions logistiques |
| `logSet` | `{clientId, itemId, reps?, kg?, sec?, m?, feel?:'facile'\|'correct'\|'dur', rir?, exerciseId?, logId?, id?}` | ajoute une série (numéro auto), record détecté (`pr:true`, seulement si `recordable`) ; écrit dans la séance en cours, même commencée hier soir (< 12 h) |
| `logSets` | `{clientId, logId?, sets:[…mêmes champs]}` | plusieurs séries d'un coup |
| `updateSet` | `{clientId, logId, itemId, set, patch:{reps?,kg?,sec?,m?,feel?,rir?}, date?}` | corrige une série |
| `removeSet` | `{clientId, logId, itemId, set, date?}` | retire une série (renumérote) |
| `substituteItem` | `{clientId, itemId, toExerciseId:string\|null, why?, logId?}` | remplace (ou retire si `null`) un exercice pour aujourd'hui + décision logistique |
| `reportPain` | `{clientId, zone, score:0..10, note?}` | « J'ai mal » : douleur du jour avec sa note (gardée quel que soit le score ; sans nouvelle note, celle de la même zone reste) ; ≥ seuil du coach → séance prudente, exercices de la zone remplacés par l'alternative du coach, sinon de la bibliothèque, sinon une mobilité douce (jamais deux fois le même remplaçant ni un exercice déjà dans la séance), sinon retirés ; message `app` dans le fil, carte Sécurité (la note y est citée) |
| `finishSession` | `{clientId, logId?, rpe?:1..10, note?}` | séance `faite` + décisions de progression (appliquées ou proposées selon les règles) |
| `abandonSession` | `{clientId, logId?}` | séance `abandonnee` |
| `logFreeSet` | `{clientId, name, sets:[{reps?, kg?, sec?, m?}], exerciseId?, date?, by?:'eleve'\|'coach', id?}` | séries hors programme (dictée, exercice en plus) dans `day.free` : nom de 1 à 60 caractères, 1 à 10 séries toutes mesurées (reps 1–1000, sec 1–36000 ou m 1–100000 ; kg 0–500), `exerciseId` de la bibliothèque ou rien, `date` ≤ 7 jours ; événement « Hors programme : Pompes au sol, 3 séries. » dans le fil. Aucune séance commencée ni comptée |
| `removeFreeSet` | `{clientId, freeId, date?}` | retire l'entrée, son événement du fil et les réactions à cet événement |

Élève — journée, corps, fil, bilan, vie privée
| Commande | Arguments | Effet |
|---|---|---|
| `saveReadiness` | `{clientId, sleep:1..3, energy:1..3, pain?:{zone, score, note?}\|null, sleepH?}` | bilan de forme du jour (la note de douleur déjà notée pour la même zone est gardée) |
| `setSick` | `{clientId, sick:boolean}` | malade aujourd'hui (repos, séance non comptée ratée) |
| `logWeight` | `{clientId, kg, date?}` | pesée |
| `logMeal` | `{clientId, text?, label?, kcal?, protein?, by?:'eleve'\|'ia', id?, date?}` | repas (texte seul → analyse locale) ; niveaux ≥ Complet : journée recalculée |
| `removeMeal` | `{clientId, mealId, date?}` | retire un repas |
| `setHabit` | `{clientId, habit, done:boolean, date?}` | habitude cochée (doit être dans `client.habits`) |
| `logCycle` | `{clientId, flow:'aucun'\|'leger'\|'moyen'\|'abondant', feel?:1..3, date?}` | jour de cycle (si activé) |
| `setCycleSettings` | `{clientId, enabled?, regular?, share?:'rien'\|'phase'}` | réglages du cycle (partage = consentement `cycle`) |
| `clearCycleDays` | `{clientId}` | efface le cycle de chaque journée (le reste est gardé ; journée vide retirée) ; rien à effacer → même monde |
| `sendMessage` | `{clientId, from:'coach'\|'eleve', kind:'texte'\|'vocal'\|'photo', text?, blobId?, sec?, ref?, ai?, toCoach?, id?}` | message dans le fil (vocal ≤ 120 s) |
| `react` | `{clientId, from, emoji, messageId?, ref?, id?}` | réaction (`kind:'reaction'`, `replyTo` = message visé) |
| `unreact` | `{clientId, from:'coach'\|'eleve', emoji, messageId}` | retire cette réaction de `from` sur ce message (aucune → même monde) |
| `markSeen` | `{clientId, by:'coach'\|'eleve'}` | marque lus les messages reçus par `by` |
| `submitCheckin` | `{clientId, answers:{energy, hunger, stress, sleep (1..5), win?, hard?}, week?}` | réponses au bilan de la semaine (crée le bilan s'il n'existe pas encore) |
| `setConsent` | `{clientId, scope:'forme'\|'corps'\|'nutrition'\|'photos'\|'cycle', value}` | périmètre partagé (`cycle` : `'rien'\|'phase'`) |
| `answerHealth` | `{clientId, answers:Record<id, boolean>}` | questionnaire santé (7 réponses) ; un « oui » → `flagged` + carte Sécurité |
| `addZone` / `removeZone` | `{clientId, zone, note?}` / `{clientId, zone}` | zones à ménager |
| `acceptInvite` | `{code}` | invitation acceptée (`invite.joinedAt`), `world.me.clientId` = cet élève |
| `undoDecision` | `{decisionId, by?:'eleve'\|'coach'}` | « Annuler » d'un reçu (voir décisions) |

Coach
| Commande | Arguments | Effet |
|---|---|---|
| `approveDecision` / `refuseDecision` | `{decisionId}` | décision `proposee` → `approuvee` (effet appliqué : calories, volume…) / `refusee` |
| `undoDecision` | `{decisionId, by?}` | décision appliquée ou approuvée → `annulee`, état d'avant restauré |
| `validateCheckin` | `{checkinId, reply?:{kind:'texte'\|'vocal', text?, blobId?, sec?}, ai?}` | bilan `valide` + message du coach dans le fil |
| `ackHealth` | `{clientId}` | « Vu avec l'élève » sur le questionnaire santé (`health.coachAck`) |
| `cardDone` / `cardLater` | `{cardId}` / `{cardId, until?}` | carte faite / repoussée à demain 4 h (fuseau du coach) |
| `assignProgram` | `{templateId, clientIds, id?}` | copie liée par élève (`assignedAt` = `now`, voir « Début de programme » §1), remplace le programme à partir de la prochaine séance, message `app` à l'élève |
| `propagateTemplate` | `{templateId, clientIds?}` | nouvelle version du modèle appliquée, réglages propres gardés (charges, alternatives, jours) |
| `updateProgram` | `{program}` | enregistre (réparé) un programme ou un modèle, `version + 1` |
| `markPaid` / `addPayment` | `{clientId, paymentId}` / `{clientId, amount, date?, label?, status?, id?}` | paiements marqués à la main |
| `setBilling` | `{clientId, formula?, price?, sessionsTotal?, sessionsUsed?, start?, nextDue?}` | formule |
| `addNote` / `removeNote` | `{clientId, text, id?}` / `{clientId, noteId}` | notes privées (jamais visibles par l'élève) |
| `setClientStatus` | `{clientId, status:'actif'\|'en_pause'\|'termine'}` | statut |
| `updateClient` | `{clientId, patch}` | profil : `firstName, lastName, level, goal, weekly, habits, nutrition, tags, timezone, heightCm, format, birthYear, sex` |
| `addClient` | `{firstName, lastName?, sex?, birthYear?, level?, goal?, format?, timezone?, templateId?, email?, id?}` | élève invité, `invite.code` (6 caractères `[A-Z2-9]`, déterministe, unique dans le monde) |
| `logSessionForClient` | `{clientId, sessionId?, date?, sets?:[{itemId, reps?, kg?, sec?, m?}], rpe?, note?, id?}` | séance en présentiel notée par le coach (`by:'coach'`), forfait décompté, paiement à la séance créé |
| `setCoachRules` | `{rules: Partial<CoachRules>}` | « Ma façon de coacher » |
| `setCoach` | `{firstName?, lastName?, color?, word?, proCard?}` | profil du coach |
| `coachViewed` | `{clientId, scopes?:string[]}` | date du dernier accès du coach par périmètre (« Ce que Léa voit ») |
| `syncWorld` | `(world, now)` | voir §1 |

Familles de décisions (`Decision.family`) : `logistique` (appliquée seule, annulable : `seance_decalee`,
`seance_sautee`, `rattrapage_propose`, `seance_retiree`, `seance_express`, `exercice_remplace`, `exercice_retire`,
`journee_recalculee`), `progression` (`hausse_charge`, `baisse_charge` : appliquée si `rules.autoProgression`, sinon
proposée), `strategie` (`calories`, `semaine_allegee`, `volume` : toujours `proposee`, attend le coach).

---

## 4. File « À traiter »

`queue(world, now) → Card[]`, triées par rang puis du plus récent au plus ancien, au plus 12, regroupées (3 bilans ou
plus → une carte ; plusieurs hausses de charge proposées d'un même élève → une carte). Cartes masquées si
`world.cards[id].done` ou `snoozedUntil > now`. Les ids sont **stables** (dérivés de la cause).

```js
Card = { id, clientId, type, rank, title, why, at, actions: [{ id, label, primary? }], ref }
```
| Rang | type | Exemple de titre | Actions (ids) | ref |
|---|---|---|---|---|
| 1 | `securite` | « Julie a mal au genou (6/10) » | `repondre`*, `vu`, `remplacer`/`ouvrir` | `{kind:'douleur'\|'sante'\|'perte', date?, zone?, score?, note?, logId?, subs?}` |
| 2 | `question` | « Inès t'a écrit » | `repondre`*, `vu`, `plus_tard` | `{messageIds, excerpt, firstAt}` |
| 3 | `bilan` | « Bilan d'Antoine à valider » / « 4 bilans à valider » | `ouvrir`*, `plus_tard` | `{checkinId}` ou `{checkinIds}` |
| 4 | `decrochage` | « Thomas n'a rien noté depuis 3 jours » | `relancer`*, `ouvrir`, `plus_tard` | `{lastActivityAt, missed}` |
| 5 | `decision` | « Antoine : −150 kcal par jour ? » | `approuver`*, `refuser`, `ouvrir` | `{decisionId}` ou `{decisionIds}` |
| 6 | `bravo` | « Karim a battu un record » | `feliciter`*, `vu` | `{kind:'record'\|'regularite', exerciseId?, kg?, reps?, weeks?}` |
| 7 | `activite` | « Forfait de Sophie : 2 séances restantes » / « Paiement en retard : Thomas » | `paye`* ou `relancer`*, `vu`, `plus_tard` | `{kind:'forfait'\|'paiement', paymentId?, remaining?}` |

(* = `primary`). `why` est toujours rempli (« Douleur signalée pendant la séance, au-dessus de ton seuil (4).
Exercice remplacé : Squat goblet → pont fessier, l'alternative que tu as prévue. » ; avec une note : « … Julie précise :
« ça tire en descendant les escaliers ». »).

**Traiter une carte** : `resolveCard(world, cardId, actionId, now, payload?) → World` (monde inchangé si la carte
n'est pas dans la file ou si l'action ne s'applique pas).
- `repondre` : `payload {text?} | {blobId, sec}` (+ `ai?`) → message du coach (requis) ; carte faite.
- `relancer`, `feliciter` : idem, et sans `payload.text` le brouillon `draftFor` est envoyé.
- `vu` : carte faite (questionnaire santé → `health.coachAck` ; question → messages lus).
- `remplacer` : `payload {itemId, toExerciseId}` → exercice remplacé dans la séance en cours, sinon alternative mise
  en tête dans le programme de l'élève.
- `approuver` / `refuser` : la ou les décisions de la carte. `paye` : paiement marqué payé.
- `plus_tard` : repoussée à demain 4 h (fuseau du coach = celui du premier élève, sinon Europe/Paris). `payload {until?}`.
- `ouvrir` : ne change rien (navigation de l'UI).

**Brouillons** : `draftFor(world, card, now) → string` pour `repondre`, `relancer`, `feliciter` (personnel, varié,
jamais générique). Pour la réponse à un bilan : `draftFor(world, {type:'bilan', clientId, ref:{checkinId}}, now)`.

**En-tête** : `autopilot(world, weekStartMs, now)` → « Ce que l'app a géré pour toi » ; `allClear(world, now)` →
liste « Tout roule (12) ».

---

## 5. Démo (`src/demo/`)

- `simulate({ seed, now, coachName?, color? }) → World` (`ns:'demo'`, `v:1`) : coach « Léa Martin » (ou
  `coachName` = « Prénom Nom »), 18 élèves, 12 semaines vécues jour par jour par le moteur, dates relatives à `now`,
  `me.clientId` = Julie. Même graine + même `now` → même monde.
- `PERSONAS` (`personas.js`) : les 18 profils (id, prénom, âge, niveau, objectif, format, formule, programme…).
- État de départ : 5 à 8 cartes (Sécurité, Question, Bilan, Décrochage, Décision, Bravo, Activité), 11 à 13 élèves
  « Tout roule ». Julie a une séance prévue aujourd'hui, pas encore commencée, sans douleur.
- « Ce que Léa voit » : chaque élève actif a un `coachViewed` (seulement les périmètres qu'il partage), la veille au
  soir entre 18 h et 21 h 30 dans son fuseau ; plus tôt pour Thomas (il y a 4 jours), Gérard (3) et Mehdi (5).
- Rapide : ≈ 120 à 150 ms par appel dans Node une fois le code chaud, 0,3 à 0,5 s au tout premier appel
  (compilation). Ne pas l'appeler à chaque rendu : une fois au chargement de la démo. `tests/demo/perf.test.js` mesure
  le temps CPU du fil principal (`process.threadCpuUsage`, insensible aux autres fichiers de test lancés en
  parallèle) sur 9 essais (jusqu'à 3 lots) : le meilleur essai doit tenir dans le budget de 150 ms (c'est lui qui
  attrape une vraie régression) et la médiane sous 300 ms (marge pour la charge de la suite complète).

### Direct (`live.js`) — Julie, 10 étapes
```js
LIVE_STEPS: [{ id, label, result, delayMs, apply(world, now) → World }]  // label : ce qui va se passer ;
                                                // result : ce qui s'est passé ; delayMs : attente avant l'étape, à ×1
startLive(world, now, speed = 1) → World        // world.live = {running:true, step:0, startedAt:now, speed, elapsed:0}
tickLive(world, now) → World                    // applique les étapes échues (rattrape si l'onglet dormait) ; rien d'échu → même monde
nextLiveDelay(world, now) → number | null       // ms avant la prochaine étape (null : pas lancé, en pause ou fini)
stepLive(world, now) → World                    // étape suivante tout de suite (bouton « Suivant »), même en pause
pauseLive(world, now) / resumeLive(world, now) / setLiveSpeed(world, speed /* 1 | 4 */, now) → World
resetLive(world, base) → World                  // remet Julie comme dans `base` (le monde d'avant le direct), efface world.live
liveState(world, now?) → { running, paused, step, total:10, speed, done, label, next:{id, label, inMs} | null }
```
`step` = étapes déjà jouées ; `label` = ce qui vient de se passer (« Série notée · Presse à cuisses : 10 × 61 kg. »),
ou l'invitation à lancer ; `next` = l'étape suivante et le temps restant à la vitesse choisie. Avant le lancement,
`setLiveSpeed` retient la vitesse (`world.live = {running:false, step:0, speed}`). `world.live` porte aussi
`elapsed` (temps du scénario à ×1 à l'instant `startedAt`) et `pausedAt` en pause.
L'UI : garder `base = store.get()` au démarrage ; minuteur `setTimeout(nextLiveDelay(w, Date.now()))` (ou
`setInterval` 500 ms) qui fait `store.update("Direct", w => LIVE.tickLive(w, now), { undoable:false })`.
Étapes (à ×1, ≈ 5 min 40) : forme du jour (5 s) → début de séance (15 s) → première série (55 s) → **4e étape,
douleur au genou à 2 min** (exercices du genou remplacés par l'alternative du coach, carte Sécurité de Julie en tête
de file) → 4 séries, d'abord sur l'exercice de remplacement → fin de séance (RPE 7 + note) → message de Julie (carte
Question).
