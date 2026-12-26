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
  à faire). Elle retire aussi les propositions qui ne sont plus vraies (§6, « Une proposition ne survit pas à ses
  raisons »). `store.update("Mise à jour", w => E.syncWorld(w, now), { undoable: false })`.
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
  par le moteur ou le direct passe par là (« Tiens 20 min par série. »), jamais « 1 200 s ». Une durée **visée** est
  ronde (S-P2-7) : `E.roundSec(sec, how?)` (pas de 5 s sous la minute, de 15 s jusqu'à 10 min, d'une minute au-delà ;
  `how` : `"near"` par défaut, `"down"`, `"next"` = strictement au-dessus). Gainage tenu : le palier rond suivant
  (« Tenu 46 s à chaque série la dernière fois : vise 50 s. », 56 s → « vise 1 min », 1 min → « vise 1 min 15 »,
  1 min 30 → « vise 1 min 45 ») ; en maintien, le temps tenu arrondi (58 s ou 1 min 01 → « Vise 1 min par série. ») ;
  la durée écrite par le coach reste telle quelle (« Tiens 42 s par série. »). Une mesure (« Tenu 46 s ») n'est jamais
  arrondie.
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
  « manquée » ; l'assiduité ne compte rien avant. **Rotation au départ** : rythme fixe avec autant de séances que de
  jours (ou un multiple), chaque jour garde sa séance quel que soit le jour d'attribution (séances A, C, B, D sur lundi,
  mardi, jeudi, samedi, attribuées un mercredi : jeudi B, samedi D, lundi A, mardi C) ; sinon (rythme souple, ou 4
  séances sur 3 jours) la rotation part de la première séance (A).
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
| `weekTally(client, program, days, week, today)` | `{week, planned, done, missed, ahead?}` : **le** compte d'une semaine, lu par la fiche, Séances, Progrès, le bilan, sa réponse et Tendances (V5C-07, §6 « La semaine en mots »). `planned` : la semaine entière, même lue avant dimanche ; `ahead` : ce qui reste à faire, jamais « manqué » |
| `moveAsk(world, card, now)` | `MoveAsk \| null` : l'élève demande-t-il un autre jour, lequel, et où en est son agenda ? (V5C-11, §6) |
| `monthsAhead(client)` | `{key, left, paid}[]` : les mois qui ont déjà leur paiement, à partir de la prochaine échéance, et ce qui en reste à payer (V5C-02, §6 Argent) |
| `notedBy(world, log)` / `timeKnown(log)` | « notée par Léa », « notée après coup » ou « » ; son heure et sa durée sont-elles connues ? (V5C-06, §6) |
| `canStartSession(world, clientId, now, sessionId?)` | `{ok:boolean, second?:true, why:string}` (voir K10, §6) |
| `canFinishSession(world, clientId, now, logId?)` | `{ok:true, why:""}` ; `{ok:false, reason:'none', why:"Aucune séance en cours."}` ; `{ok:false, reason:'empty', why:"Tu n'as noté aucune série. Reprends la séance pour les noter, ou abandonne-la : elle ne comptera pas."}` (aucune série notée alors que la séance a des exercices à noter : `finishSession` refuse, proposer Reprendre ou `abandonSession`) |
| `sessionInProgress(world, clientId, now)` | `{log, date, setsDone, setsPlanned, name, startedAt} \| null` : séance ouverte du jour, ou celle d'hier commencée il y a moins de 12 h |
| `nextTarget(history, item, rules, opts?)` | `{kg?, reps?, sec?, m?, why, kind, increase}` ; `opts: {exercise?, hold?, ask?, coachName?, block?, level?, help?}` (`block` = type du bloc : `'mobilite'` → consigne de mobilité ; `help` : ce que l'app sait en plus de la ligne, voir §7) |
| `nextTargets(world, clientId, program, now)` | `Map<itemId, Target>` : charges de la prochaine séance, exercice par exercice (fiche, éditeur) ; mêmes règles que la séance du jour |
| `percentMaxes(world, clientId, now, programs?)` | exercices en « % du max » du programme de l'élève et son max sur chacun (§7) |
| `repriseOf(days, key)` | reprise après une coupure : `{days, last, back, soft?} \| null` (§7) |
| `alternativeFor(item, avoidZones, taken?)` | `{ex, byCoach, soft?} \| null` : alternative du coach, sinon de la bibliothèque, sinon une mobilité douce (`soft:true`) ; jamais un exercice de `taken` (déjà dans la séance ou déjà choisi). Une seule règle pour tous les remplacements d'office (`swap.js`), voir « Remplacer d'office » |
| `painOf(readiness)` | `{zone, score, note?} \| null` : la plus forte douleur du jour, note comprise |
| `painListOf(readiness)` | `{zone, score, note?}[]` : toutes les douleurs du jour, une par zone, la plus forte d'abord (une douleur forte, `isSeverePain`, passe devant une note plus haute) ; `[]` sinon |
| `painSaid(readiness, zone)` | ce que ce jour dit de CETTE zone : sa note, 0 (elle n'a plus mal), ou `null` (rien de dit : une douleur ailleurs ne répond pas pour elle) |
| `formGiven(readiness)` | la forme du jour est-elle donnée en entier (sommeil **et** énergie) ? Dictée à moitié (« j'ai mal dormi »), le reste se demande encore : `saveReadiness` accepte l'un sans l'autre, et l'app n'invente jamais « énergie moyenne ». `formDone` : la douleur aussi a sa réponse (`painAnswered`), la carte « Ta forme du jour » a fini |
| `excusedBy(day)` (`excused.js`) | `'malade' \| 'alerte' \| 'douleur' \| ''` : jour **excusé**, l'élève était malade ou l'app lui a dit de ne pas s'entraîner (signe grave, douleur forte). Une seule règle pour l'agenda (`AgendaDay.sick`, et `stop` qui dit pourquoi), les chiffres et les propositions : jamais « pas faite », jamais « manquée », aucune série cassée |
| `lightSpares(zones)` | ce qu'une séance légère épargne vraiment : « sans rien qui sollicite ton épaule » ; pour un genou, une hanche, le bas du dos ou l'arrière de la cuisse, « la marche seulement si ton genou le permet » (elle est dans la séance) |
| `painsToFollow(days, today, rules?)` / `strongPending(days, today)` | douleurs des jours d'avant à suivre, une par zone ; celles qui sont fortes et sans nouvelles (`STRONG_DAYS`, 28 jours) : la question passe avant « Commencer », et la zone reste ménagée d'office |
| `examPending(days, today, busy?)` / `strongPains(days, today)` | douleurs fortes récentes qui ont eu des nouvelles mais que personne n'a examinées : « As-tu pu faire examiner ton genou ? » (§6) ; toutes les douleurs fortes récentes, et ce qui s'est dit depuis |
| `usualPlan(world, clientId, sessionId, now, program?)` / `usualMinutes(…)` / `programMinutes(world, clientId, program, now)` | la séance telle qu'elle se fera un jour ordinaire (son matériel, ses zones, une fois que plus rien n'attend), sa durée, et celles de tout un programme (ELV-01) |
| `careSessions(client)` / `careSwaps(world, clientId, now)` | grossesse ou « en parler d'abord » : ce que deviennent ses séances, et les exercices de son programme que l'app change (« Superman → Bird-dog »), pour le coach ; vides s'il n'a pas à le savoir (§6) |
| `alertToFollow(client, days, today)` | le signe grave physique d'un jour d'avant sans nouvelles (« Comment ça va depuis ? »), ou `null` ; jamais les idées noires, ni après un feu vert |
| `painAdvice(zone)` | `{do, steps, watch}` : la conduite fixe après une douleur, selon l'endroit (jambe, bras, dos, ventre, tête) |
| `painsNow(days, today)` / `longPain(days, today)` | `{zone, since, last, days, score, max}` : douleurs en cours et leur **vraie** durée (`days` : aujourd'hui compris), le même nombre sur la carte, la fiche, chez l'élève et dans le bilan. Finie après 7 jours pleins sans être notée, ou 3 réponses « aucune » de suite ; une bonne journée au milieu ne remet pas à zéro. `longPain` : plus de 7 jours |
| `painsOf(world, client, now)` | les douleurs d'un élève vues par son coach (`src/engine/pains.js`) : une par épisode, avec ce qu'il en a déjà vu |
| `silenceOf(world, client, now)` | `Silence \| null` : l'élève décroche-t-il ? **La seule règle** de la carte « Décrochage », de la liste, de la fiche et de « Tout roule » (`src/engine/silence.js`) |
| `openProposals(world, client, today)` | `Decision[]` à trancher : ni périmées (`proposalExpired`), ni fondées sur un poids que l'élève ne partage pas (plus), ni une hausse de charge que ses séances ne feraient pas (`noRaise`, §6) |
| `shownName(world, clientOuId)` | le nom que lit le **coach** : « Julie », ou « Julie M. » quand un autre élève a le même prénom (« Julie Mo. » si l'initiale ne suffit pas). Jamais dans un texte que l'élève lit, ni dans ce qui part au copilote |
| `recordable(exerciseId)` / `isRecordSet(set)` | un record n'a de sens que pour un exercice de la bibliothèque chargé ou compté en répétitions (pas mobilité, étirement, respiration, cardio, gainage tenu) ; `isRecordSet` = `set.pr` sur un tel exercice (filtre aussi les marques anciennes) |
| `recordsOfSets(sets)` / `recordsOfDay(day)` | `{exerciseId, name, kg?, reps?, sec?, at?}[]` : records d'une séance ou d'une journée (séances de l'élève qui comptent, pas celles notées par le coach), un par exercice (sa meilleure série), dans l'ordre où ils ont été battus. **Seule source** de la carte « Bravo », de la phrase d'état de la fiche, du message « Séance faite » du fil et du mot « Féliciter » (NC-09) ; `recordsList` / `recordsSentence(list, when?)` / `recordsWord(n)` les disent, chacun cité (« 2 records hier : squat barre 147,5 kg × 6 et soulevé de terre 195 kg × 7. ») |
| `greeting(ts, tz?)` | « Bonjour », ou « Bonsoir » de 18 h à 4 h (heure de la personne) : accueil du coach et de l'élève (NC-11) |
| `mainItemsOf(session)` | `Set<itemId>` : exercices principaux, les seuls où une série peut être un record (blocs de séries seulement : les deux premiers exercices à record, plus squat, soulevé de terre, développés couché et militaire à toute place ; jamais circuit, superset, EMOM, AMRAP, intervalles, mobilité) |
| `readinessMode(readiness, rules, opts?)` | `{mode:'normale'\|'prudente'\|'legere'\|'repos', why, firm?, severe?}` ; `opts: {sick?, zones?, ask?, today?}`. Dans l'ordre : malade ou douleur forte → repos ; « un peu » mieux, nuit difficile et peu d'énergie, mal de tête à 6/10 ou plus → légère (elle ménage aussi ce qui fait mal) ; douleur au seuil ou au-dessus sur une zone sollicitée, mal de tête au seuil, douleur forte sans nouvelles (`ask`) → prudente ; sinon normale. `firm` : jamais « la séance normale quand même » |
| `metrics(client, days, from, to, opts?)` | `Metrics` ; `opts: {program, today, viewer:'coach'\|'eleve'}` (vue coach : consentements et périodes privées appliqués, §6 « Ce que le coach voit ») ; `done` : séances qui comptent (terminées, ou arrêtées en route avec au moins une série : `countsForAgenda`, le même compte partout), dont `abandoned` arrêtées avant la fin ; `freeSets` = séries hors programme de la période ; `prs` : au plus un record par exercice (sa meilleure série de la période), les `PRS_MAX` (5) plus récents, dans l'ordre des dates ; `tonnagePrev`, `deload` / `prevDeload` (semaine allégée) |
| `autoSummary(client, metrics, today, long?)` | résumé du bilan en phrases courtes : forme du jour en mots (« Forme du jour plutôt bonne / correcte / plutôt basse en moyenne. »), jamais « /3 » ; `long` : douleur qui dure (`longPain`), dite avec sa vraie durée |
| `regularWeeks(world, clientId, now)` | `{weeks, last, now, broken}` : semaines d'affilée où tout le prévu a été fait, **sans plafond**, le **même compte** pour l'élève (Progrès) et son coach. `now` : avec la semaine en cours si elle est déjà complète (c'est lui qu'on affiche) ; `broken` : une séance manque déjà cette semaine (le coach ne lit alors plus « aucune séance manquée »). Rythme libre : une semaine est complète ou non, aucun jour n'y est « manqué ». Ni comptée ni cassée : une semaine où rien n'était prévu (pause, maladie, séance annulée par le coach) |
| `nutritionFor(client, days, today, opts?)` | `{kcal, protein, floorKcal, eaten:{kcal,protein}, left:{kcal,protein}, over, why, meals, byCoach, estimated}` ; `opts: {program?, coachName?}` |
| `clientState(world, clientId, now)` | `{tone, label, icon, sentence, detail, lastActivityAt}` (ci-dessous) |
| `receiptsFor(world, clientId, now, opts?)` | reçus de décisions des 7 derniers jours : `{decision, canUndo, text}[]` ; `opts.by: 'eleve'` (défaut) ou `'coach'` |
| `canUndo(world, decision, now, by?)` | vrai seulement si « Annuler » défait vraiment quelque chose : agenda à venir (séance décalée, sautée, express…), séance en cours (exercice remplacé ou retiré à la main), charge prévue la prochaine fois (hausse, baisse), calories, séries du programme, semaine allégée à venir. Faux pour une journée recalculée, un remplacement imposé par la douleur ou d'une séance finie, une décision déjà dépassée. `by = 'eleve'` : logistique seulement ; `'coach'` : aussi progression et stratégie validée |
| `cycleInfo(client, days, today)` | `{enabled, regular, day?, inPeriod, nextPeriod?, feel?, paused?, bleeding?}` (estimation des règles par moyenne si cycle régulier ; jamais d'ovulation ; grossesse ou accouchement récent : `paused`, ni jour ni date) |
| `coachCycleView(world, clientId, now)` | `null` si non partagé, sinon `{label}` : la phase seulement (« Jour 3 du cycle, règles », « Jour 12 du cycle ») ; jamais le flux ni le ressenti |
| `pendingCheckins(world, now)` | `Checkin[]` à valider, ceux que l'élève a envoyés (`answers`, RC1-40), du plus ancien au plus récent |
| `checkinDecisions(world, checkin)` | `Decision[]` des propositions du bilan (`checkin.proposals` = ids de décisions) |
| `weeklyCheckin(client, program, days, weekStart, rules, now, opts?)` | `{week, from, to, due, metrics:CheckinMetrics, proposals, summary:{text, by:'auto'}, notes, care}` (calcul pur, sans écrire ; propositions : proposals.js) |
| `freshCheckin(world, checkin, now)` | le bilan tel que le coach le lit, partout : chiffres du moment tant qu'il n'est pas validé ; validé : tel quel, sans ce que l'élève ne partage plus (`coachCheckin`) |
| `queue(world, now, opts?)` | `Card[]` triées (§4) ; `opts.all` : toutes les cartes, masquées comprises (faites, repoussées, à suivre), pour retrouver une carte précise ; `opts.split` : séances en présentiel pas notées une par une |
| `board(world, now, opts?)` | tout l'écran « À traiter » d'un seul calcul : `{cards, seen, follow, clear}` = la file, « Déjà vus aujourd'hui », « À suivre » (`{clientId, title, sub, card}[]`), « Tout roule ». Chaque élève suivi est dans au moins une partie |
| `decisionSentence(world, checkin)` | `string` : phrase des ajustements validés (approuvés ou appliqués) d'un bilan, « » s'il n'y en a pas : « Je baisse ta cible à 2 350 kcal par jour (−150) à partir de demain. », « La semaine prochaine sera allégée : une série de moins et des charges −10 %, pour bien récupérer. », « J'ajoute une série sur tes exercices principaux la semaine prochaine. » ; deux : une phrase (« …, et la semaine prochaine sera allégée (une série de moins, charges −10 %). ») |
| `allClear(world, now)` | `board().clear` : `{clientId, sentence, tone, icon}[]`, élèves actifs sans carte, sans sujet à suivre et sans état à surveiller (« Tout roule ») |
| `draftFor(world, cardOrRef, now)` | `string` : brouillon déterministe à afficher avec l'étiquette « modèle » (§4) |
| `autopilot(world, from, to)` | `{count, byKind:[{kind, label, n}], minutesSaved, minutesLabel, text, label:'estimation'}` ; `from`/`to` en ms (ou clés de jour) |
| `templatesOf(world)` | modèles : bibliothèque intégrée + programmes du coach sans `clientId` |
| `assignedTo(world, templateId)` | `Client[]` dont le programme en cours, ou la copie en attente (cycle suivant, `client.nextProgram`), est une copie de ce modèle ; jamais un ancien programme (`client.pastPrograms`), ni un suivi terminé (`propagationPreview` et `propagateTemplate` non plus) |
| `propagationPreview(world, templateId, take?)` | `{clientId, firstName, changes:{kind,label}[], conflicts, programIds:string[], copies:{programId, pending, changes, conflicts}[], pending?:true}[]` (« Appliquer à ces 12 élèves ? ») : une entrée par élève **pour qui quelque chose change ou qui a un conflit** ; `copies` = chaque copie touchée, ses changements et ses conflits (en cours puis en attente) ; `changes` = ceux de la première ; `conflicts` = ceux de toutes ses copies (avec `programId`) ; `take` = `{ [programId]: clés }` des conflits tranchés pour le modèle ; `programIds` = leurs ids ; `pending: true` = seule la copie en attente l'est (« prochain programme ») ; exactement ce que `propagateTemplate` fera (même fusion à trois voies, voir « Propagation d'un modèle ») |
| `programProgress(world, clientId, now)` / `progressOf(client, program, today)` | `{week, weeks, startedOn, endsOn, daysLeft, over, next?} \| null` (K7, §6) |
| `programsBefore(world, clientId, now)` | programmes auxquels le coach peut revenir (deux au plus, du dernier quitté au plus ancien) : `{programId, name, leftOn, week, weeks, over, replaces:{name, kept}\|null, next:{name, startsOn}\|null}[]` (K7, §6) |
| `canComeBack(world, clientId, programId, now)` | après un changement (`world` : le monde d'après), le programme quitté se reprend-il pendant quatre semaines ? Terminé, ou dans ses sept derniers jours : non (seulement jusqu'à la première séance du suivant). Dit avant d'assigner, et avant de changer de programme sans coach |
| `blockLabel(type, level, minutes?)` | nom d'un type de bloc pour un niveau (S-P2-3, `src/domain/program.js`, réexporté) : élève « Chaque minute · 10 min », « Max de tours · 12 min », « Consigne » ; Expert et coach (`"expert"`) : « EMOM 10 min », « AMRAP 12 min » ; autres types : leur nom (« Circuit », « Mobilité · 8 min ») |
| `describeBlock(block, level?)` | description d'un bloc (défaut `"expert"`), avec `blockLabel` pour EMOM et AMRAP |
| `roundSec(sec, how?)` | durée visée ronde (§1, Durées) |

Séries pour les graphiques (`metrics.js`) : `exerciseSeries(days, exerciseId)` → `{date, kg, reps, sec, pr}[]`
(meilleure série du jour ; `pr` seulement si `recordable`), `weightSeries(days, from, to)` → `{date, kg?, avg7?}[]`,
`weeklyAdherence(client, program, days, weeks, today)` → `{week, planned, done, missed}[]`, à lire avec `withoutUnsaid(world, client, x)`
(comme `metrics`) : les séances en présentiel que personne n'a notées sortent de `planned` et de `missed`, et se comptent dans `unsaid`
(« 1 pas notée ») (`done` : `sessionsCounted` ; `planned` : **un seul
compte**, `plannedIn`, lu aussi par le bilan, la série d'affilée et `weekGoal`, donc par la fiche et Séances : programme ou jours changés en
pleine semaine, maladie, pause, arrivée un jeudi, tous donnent le même total ; `tests/engine/semaine.test.js` le vérifie sur 220 semaines), `exercisesOf(days)` →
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
  setsPlanned, setsDone, nutrition?: DayNutrition /* Complet et Expert */, agenda,
  pains?, ask?,        // ce qui fait mal ; les douleurs fortes d'un jour d'avant sans nouvelles
  exam?,               // celles qui ont eu des nouvelles, mais que personne n'a examinées (jamais avec `ask` pour la même zone)
  talk?, clearance?,   // ce dont il faut d'abord parler (grossesse, autre raison) ; feu vert d'un médecin attendu
  firm?, light?,       // pas de séance normale aujourd'hui ; ce que contient la séance légère (« vélo, mobilité »)
  thin?: { left, of, why }, unsure? }   // séance réduite de moitié ou plus ; exercices écrits à la main, zones inconnues
```
**Remplacer d'office** (`swap.js`, VE-02, VE-03, VE-15) : une seule règle pour la douleur du jour, une zone à ménager, une
articulation, le matériel qui manque. Un remplaçant ne sollicite jamais une zone à épargner (douleurs au seuil ou au-dessus,
douleurs fortes sans nouvelles, zones à ménager ; en séance légère, toute gêne) ; il n'est jamais plus exigeant ni avec plus
de chocs que l'exercice prévu (`src/domain/effort.js`), même s'il vient des alternatives du coach ; pour ménager, il ne saute
pas ; il se fait avec le matériel noté ; à choix égal, il laisse aussi tranquille une gêne sous le seuil. Rien ne convient :
l'exercice est retiré, `removed[].why` dit pourquoi, et la durée de la séance suit. Balayage complet dans
`tests/engine/sante-v5.test.js`. Les zones de chaque exercice (`src/domain/exercises.js`) : un saut ou une course compte pour le genou,
la cheville, le pied et le bas du dos ; une charge au-dessus de la tête pour l'épaule, la nuque et le bas du dos (ELV-08).

**Exercice remplacé** (douleur, ou choix de l'élève avec `substituteItem`) : `sets`, `target`, `restSec`, `rir` sont ceux
du **nouvel** exercice (S-P2-9, `replacementItem(item, exercise, block)` dans `session.js`). Même unité et même famille
(mobilité ou non) : la prescription du coach, sans charge ni consigne écrite (`note`). Sinon, la **dose** (`dose.js`, `doseFor`,
ELV-01) : le même temps d'effort que l'exercice prévu, en valeurs rondes (6 × 200 m de rameur → 6 × 55 s de vélo ou de marche
rapide, huit burpees → 30 s de marche). Elle tient dans son bloc (« Chaque minute » : 45 s au plus, `MINUTE_MAX`) ; seul un cardio
tranquille dure (`LASTS`) : dix minutes de vélo ne deviennent pas dix minutes de planche, mais des séries courtes ; une mobilité
garde sa dose à elle. La même règle vaut pour « Changer d'exercice » dans l'éditeur (`dosePatch`) et pour un programme adapté au
matériel à l'accueil. `repairDoses` (à la synchronisation) répare les programmes enregistrés avant : leurs intervalles de vingt
minutes, et rien d'autre. Le nombre de séries du coach est gardé ; une mobilité qui remplace un exercice d'une autre famille :
2 séries et 30 s de repos au plus, hors bloc enchaîné (superset, circuit, EMOM, AMRAP : tours et repos du bloc). Pas de vidéo du
coach sur un exercice remplacé (`sub` présent).

**Durée et tours** : `plan.minutes`, `blocks[].rounds` et `blocks[].minutes` sont ceux de la séance vraiment construite
(`builtMinutes`, `realCounts`), pas ceux du programme ; hors du jour même, `usualMinutes`. Une vue n'affiche jamais
`sessionMinutes` à un élève. Balayage : `tests/engine/effort-v7.test.js`.

### clientState
`tone: 'ok'|'info'|'warn'|'danger'`, `icon` parmi `circle-check, info, triangle-alert, shield-alert, flame, trophy,
dumbbell, moon, clock`. Exemples de `sentence` : « Julie est en séance : 3 séries sur 16. », « Thomas n'a rien noté
depuis 3 jours. », « Tout roule : 4 séances sur 4 cette semaine. ». `detail` : « Semaine 6 · 3 séances sur 3 · poids
−0,4 kg/sem. · genou à ménager ». La sécurité d'abord, même en pleine séance : une douleur au seuil ou un « oui » au questionnaire, pas
encore vus, passent avant « Julie est en séance ».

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
| `reportPain` | `{clientId, zone, score:0..10, note?, at?}` | « J'ai mal » : la douleur de CETTE zone, avec sa note (gardée quel que soit le score ; sans nouvelle note, celle de la même zone reste) ; les autres douleurs du jour restent ; 0 = elle n'a plus mal. ≥ seuil du coach (celui d'aujourd'hui : « Seuil de douleur changé », §6) → séance prudente (une séance légère reste légère), exercices à venir qui sollicitent la zone remplacés ou retirés (« Remplacer d'office ») ; douleur forte → séance arrêtée ; un message `app` par zone dans le fil (et sa baisse le même jour), carte Sécurité (la note y est citée) |
| `finishSession` | `{clientId, logId?, rpe?:1..10, note?}` | séance `faite` + décisions de progression (appliquées ou proposées selon les règles) ; message « Séance faite : Haut A, 12 séries en 48 min, effort 7/10. 2 records : squat barre 100 kg × 5 et développé couché 80 kg × 6 ! » (chaque record cité, `recordsOfSets`) (consigne seule : « Séance faite : Marche, 30 min. »). Aucune série notée alors qu'il y a des exercices à noter → **même monde** (voir `canFinishSession`) |
| `abandonSession` | `{clientId, logId?}` | séance `abandonnee` : ne compte pour rien (ni assiduité, ni records), une autre séance peut commencer |
| `logFreeSet` | `{clientId, name, sets:[{reps?, kg?, sec?, m?}], exerciseId?, date?, by?:'eleve'\|'coach', id?}` | séries hors programme (dictée, exercice en plus) dans `day.free` : nom de 1 à 60 caractères, 1 à 10 séries toutes mesurées (reps 1–1000, sec 1–36000 ou m 1–100000 ; kg 0–500), `exerciseId` de la bibliothèque ou rien, `date` ≤ 7 jours ; événement « Hors programme : Pompes au sol, 3 séries. » dans le fil. Aucune séance commencée ni comptée |
| `removeFreeSet` | `{clientId, freeId, date?}` | retire l'entrée, son événement du fil et les réactions à cet événement |

Élève — journée, corps, fil, bilan, vie privée
| Commande | Arguments | Effet |
|---|---|---|
| `saveReadiness` | `{clientId, sleep?:1..3, energy?:1..3, pain?:{zone, score, note?}\|null, pains?:[…], sleepH?}` | bilan de forme du jour : au moins `sleep`, `energy` ou `sleepH` (le reste, pas dit, reste à demander). Les douleurs se disent zone par zone (VE-04) : chaque entrée ne change que sa zone (0 = elle n'a plus mal) ; `null` ou rien n'efface ni une douleur déjà notée aujourd'hui, ni une douleur forte d'un jour d'avant sans nouvelles (`readiness.pain` reste alors absent). Au seuil ou au-dessus : les mêmes suites que `reportPain` |
| `nameAlert` | `{clientId, id, kind:'malaise'\|'coeur'\|'respiration'\|'signe'}` | « C'était quoi ? » après le bouton rouge (ELV-10, K1) : lequel des trois signes, ou « Je ne sais pas » (`signe`). Se corrige ; mêmes effets, seuls les mots changent |
| `answerAlert` | `{clientId, answer:'oui'\|'non'}` | « Comment ça va depuis ton malaise ? » (VE-01) ; « non » : repos aujourd'hui, et le coach l'apprend. Le feu vert d'un médecin reste demandé |
| `answerExam` | `{clientId, zone, answer:'oui'\|'zone'\|'non'\|'erreur'}` | « As-tu pu faire examiner ton genou ? » après une douleur forte (§6) : reprise possible ; à ménager encore (la zone rejoint le profil) ; pas encore ; note fausse. Le coach l'apprend, sauf « non » |
| `setSick` | `{clientId, sick:boolean}` | malade aujourd'hui (repos, séance non comptée ratée) |
| `logWeight` | `{clientId, kg, date?}` | pesée |
| `logMeal` | `{clientId, text?, label?, kcal?, protein?, by?:'eleve'\|'ia', id?, date?, moment?:'matin'\|'midi'\|'gouter'\|'soir'}` | repas (texte seul → analyse locale, au plus 10 000 kcal : au-delà, le repas est gardé sans énergie) ; niveaux ≥ Complet : journée recalculée ; `moment` : gardé seulement si ses mots et l'heure de saisie en diraient un autre (le déjeuner noté le soir) |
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
| `setConsent` | `{clientId, scope:'forme'\|'corps'\|'nutrition'\|'photos'\|'cycle', value, past?}` | périmètre partagé (`cycle` : `'rien'\|'phase'`) ; redonné, seulement la suite, sauf `past: 'tout'` (§6 « Ce que le coach voit ») |
| `answerHealth` | `{clientId, answers:Record<id, boolean>}` | questionnaire santé (7 réponses) ; un « oui » → `flagged` + carte Sécurité |
| `talkHealth` | `{clientId, by?:'coach'}` | « J'en ai parlé » (grossesse, autre raison), ou « En a parlé » par le coach : les séances reprennent (§6) |
| `addZone` / `removeZone` | `{clientId, zone, note?}` / `{clientId, zone}` | zones à ménager |
| `acceptInvite` | `{code}` | invitation acceptée (`invite.joinedAt`), `world.me.clientId` = cet élève |
| `undoDecision` | `{decisionId, by?:'eleve'\|'coach'}` | « Annuler » d'un reçu (voir décisions) |

Coach
| Commande | Arguments | Effet |
|---|---|---|
| `approveDecision` / `refuseDecision` | `{decisionId}` | décision `proposee` → `approuvee` (effet appliqué : calories, volume…) / `refusee` ; une proposition de stratégie qui n'est plus vraie à cet instant (`stillTrue`) : même monde |
| `undoDecision` | `{decisionId, by?}` | décision appliquée ou approuvée → `annulee`, état d'avant restauré |
| `validateCheckin` | `{checkinId, reply?:{kind:'texte'\|'vocal', text?, blobId?, sec?}, ai?}` | bilan `valide` + message du coach dans le fil |
| `ackHealth` | `{clientId}` | « Vu avec l'élève » sur le questionnaire santé (`health.coachAck`) |
| `leadPlan` | `{clientId, on:boolean}` | grossesse ou accouchement récent : le coach choisit lui-même les exercices (`health.coachPlan`), ou laisse de nouveau l'app adapter (§6) |
| `cardDone` / `cardLater` | `{cardId, how?, level?}` / `{cardId, until?}` | carte faite (`how` : `'relancer'`, `'rappel'` hors de l'app, `'vu'`, `'repondre'` ; gardé dans `log` pour une carte qui revient, §4) / repoussée à demain 4 h (fuseau du coach) |
| `cardBack` | `{cardId}` | « Remettre » : l'état d'avant le geste. Un message parti reste dit (« Relance envoyée aujourd'hui ») ; une séance « pas eu lieu » redevient à noter |
| `assignProgram` | `{templateId, clientIds, id?, start?:'maintenant'\|'apres_actuel'\|'AAAA-MM-JJ', name?}` | `name` (CP-17) : nom vu par ces élèves (texte court, 120 caractères au plus ; vide : celui du modèle), porté par la copie et gardé comme un réglage de l'élève quand le modèle change ; copie liée par élève (`assignedAt` = `now`, voir « Début de programme » §1), remplace le programme à partir de la prochaine séance, message `app` à l'élève ; `start` différé : voir K7 (§6). L'ancien programme passe dans `client.pastPrograms` (`{programId, from, to, schedule}`, 8 au plus : ses jours restent jugés avec son rythme, `metrics().planned` compris) |
| `startNextProgramNow` / `cancelNextProgram` | `{clientId}` | cycle en attente : commencé tout de suite / annulé (K7, §6) |
| `backToProgram` | `{clientId, programId}` | « Revenir à « Full body débutant » (semaine 6) » : un programme quitté depuis moins de quatre semaines (`programsBefore`) reprend, avec ses réglages, sa semaine et son histoire (K7, §6) |
| `propagateTemplate` | `{templateId, clientIds?, programIds?, take?}` | nouvelle version du modèle fusionnée (trois voies) dans le programme en cours **et la copie en attente** (cycle suivant) ; `programIds` : seulement ces copies (l'éditeur d'une copie, la fiche élève) ; `take` : conflits tranchés pour le modèle. Ce que le coach a changé pour l'élève reste, voir « Propagation d'un modèle » ; une copie que la fusion ne change pas n'est pas réécrite (avec des conflits gardés : nouvelle base sans bruit, même version, aucun message) ; message par copie changée, un seul par jour (`tellAdjusted`, program-words.js) : « Léa a ajusté ton programme. », ses vrais changements en phrases dans `change.lines` (« Voir ce qui change ») ; copie en attente : « Léa a ajusté ton prochain programme (« Haut / Bas », dès le 28 déc.). » |
| `updateProgram` | `{program}` | enregistre (réparé) un programme ou un modèle, `version + 1`. Message à l'élève : un seul par jour, mis à jour à chaque « Enregistrer » : programme en cours → « Léa a ajusté ton programme. » ; copie en attente → « Léa a ajusté ton prochain programme (« X », dès le 27 déc.). » ; ancien programme → aucun message |
| `markPaid` / `addPayment` | `{clientId, paymentId, paidOn?, method?}` / `{clientId, amount, date?, label?, status?, kind?, of?, id?}` | paiements marqués à la main (`kind`, `of` : ce qu'il règle, voir « Argent ») |
| `takePayment` | `{clientId, key, amount, paidOn?, method?, rest?, spill?}` | encaisse ce qui est dû (`key` de `dueItems` ; à la séance, `avance` : une séance pas encore faite, `reste:<id>` : ce qui manque à l'argent d'une séance retirée) : ce qui manque reste dû (sauf `rest: false`), le surplus paie la suite avec `spill` |
| `editPayment` / `removePayment` | `{clientId, paymentId, amount?, date?, status?, paidOn?, method?, label?, rest?}` / `{clientId, paymentId}` | corrige, supprime un paiement ; déplacé, il règle toujours la même échéance ; montant corrigé : son reste suit (`correctionOf`) ; supprimé : la dette suit `removalOf` |
| `setBilling` | `{clientId, formula?, price?, sessionsTotal?, sessionsUsed?, start?, nextDue?, carry?}` | formule ; une autre : celle d'avant laisse son prix (`was`), et le forfait quitté est gardé (`pack`) ; `carry` : ses séances reportées dans un nouveau forfait |
| `changeFormula` | comme `setBilling`, et `{resume?, undo?}` | changer de formule depuis la fiche (VC-09) ; `resume` : le forfait quitté reprend où il en était ; `undo` : la formule quittée était une erreur, ce qu'elle demandait ne l'est plus |
| `closePack` | `{clientId}` | le forfait quitté est réglé (rendu, ou fait autrement) : la fiche ne le garde plus |
| `renewForfait` | `{clientId, sessionsTotal?, price?, over?:'deduire'\|'facturer'\|'offrir', sessionsUsed?, carry?, payment?, paidOn?}` | nouveau forfait ; ses séances au-delà : déduites (défaut), facturées ou offertes, comme `renewPlan` |
| `billOver` | `{clientId, offer?}` | facture à part les séances au-delà du forfait (autre formule, fin du suivi) ; `offer: true` : le coach les offre, elles ne sont plus dues |
| `billSession` / `offerSession` | `{clientId, date, logId}` / `{clientId, logId}` | séance que rien n'a comptée : le coach la compte, ou l'offre |
| `addNote` / `removeNote` | `{clientId, text, id?}` / `{clientId, noteId}` | notes privées (jamais visibles par l'élève) |
| `setClientStatus` | `{clientId, status:'actif'\|'en_pause'\|'termine', until?}` | statut ; pause : le programme et le cycle suivant attendent (§7) ; reprise : l'échéance du jour est demandée tout de suite (VC-10) |
| `setMax` | `{clientId, exerciseId, kg\|null}` | max (une répétition) noté par le coach, pour les charges en « % du max » ; `null` : retour à l'estimation |
| `archiveCheckins` | `{checkinIds}` | bilans rangés sans réponse (`archive`), ni lus ni validés, aucune minute gagnée |
| `updateClient` | `{clientId, patch, tell?}` | profil : `firstName, lastName, level, goal, weekly, habits, nutrition, tags, timezone, heightCm, format, birthYear, sex` ; voir « Fiche corrigée » ; `rules` : ses règles à lui, `null` celles du coach (seuil de douleur : pour la suite seulement, dit dans son fil, §6) |
| `addClient` | `{firstName, lastName?, sex?, birthYear?, level?, goal?, format?, timezone?, templateId?, habits?, email?, id?}` | élève invité, `invite.code` (6 caractères `[A-Z2-9]`, déterministe, unique dans le monde) |
| `logSessionForClient` | `{clientId, sessionId?, date?, sets?:[{itemId, reps?, kg?, sec?, m?}], rpe?, note?, id?}` | séance en présentiel notée par le coach (`by:'coach'`), un jour arrêté aussi (`notedPlan`) ; sans `rpe`, aucun effort n'est noté ; forfait décompté ou paiement à la séance créé, une seule fois (`countSession`) ; absence déjà comptée ce jour-là : la séance prend sa place |
| `setCoachRules` | `{rules: Partial<CoachRules>}` | « Ma façon de coacher » ; un seuil de douleur changé ne vaut que pour la suite, et chaque élève concerné le lit dans son fil (§6) |
| `setCoach` | `{firstName?, lastName?, color?, word?, proCard?}` | profil du coach |
| `coachViewed` | `{clientId, scopes?:string[]}` | date du dernier accès du coach par périmètre (« Ce que Léa voit ») |
| `syncWorld` | `(world, now)` | voir §1 |

Familles de décisions (`Decision.family`) : `logistique` (appliquée seule, annulable : `seance_decalee`,
`seance_sautee`, `rattrapage_propose`, `seance_retiree`, `seance_express`, `exercice_remplace`, `exercice_retire`,
`journee_recalculee`), `progression` (`hausse_charge`, `baisse_charge` : appliquée si `rules.autoProgression`, sinon
proposée), `strategie` (`calories`, `semaine_allegee`, `volume` : toujours `proposee`, attend le coach).

---

## 4. File « À traiter »

`queue(world, now) → Card[]`, triées par rang puis du plus récent au plus ancien, jamais coupées (la vue replie au-delà de
`MAX_CARDS`), regroupées (3 bilans ou plus → une carte ; plusieurs hausses de charge proposées d'un même élève → une carte ;
séances en présentiel pas notées, K8 ; paiements en retard d'un même élève). Dans la sécurité : un signe grave (K1), puis une douleur forte, puis le reste. Les ids
sont **stables** (dérivés de la cause).

```js
Card = { id, clientId, type, rank, title, why, at, actions: [{ id, label, primary? }], ref, follow? }
```

**Ce qui revient** (`src/engine/follow.js`). Une carte réglée pour de bon (bravo, question, bilan…) est masquée par
`world.cards[id].done` ; reportée, par `snoozedUntil > now`. Mais un sujet dont la **cause dure** a un `follow` : élève
silencieux, paiement en retard, forfait terminé ou dépassé, douleur, perte de poids rapide, feu vert d'un médecin attendu,
idées noires (une seule fois).
- La carte traitée se tait 7 jours, puis revient ; ensuite tous les 14 jours (`E.REMIND_DAYS`). Une semaine laisse le temps de
  répondre, de payer, de refaire une séance ou de prendre un rendez-vous ; après, le coach sait, il lui faut un repère, pas une
  alarme. Elle dit ce qui a été fait : « Relance envoyée le 17 nov., toujours rien. »
- Elle revient **tout de suite** s'il y a du nouveau : douleur forte, deux points de plus, seuil du coach atteint, « J'ai mal »
  pendant une séance, autre zone ; la même douleur, au seuil, redite un autre jour (`again`, RC1-18 ; tous les 3 jours au plus quand elle
  dure) ; forfait terminé puis dépassé.
- Entre-temps, le sujet est dans « En attente » (`board().follow`), jamais dans « Tout roule » ; l'état de l'élève le dit aussi.
- L'identifiant ne bouge pas tant que la cause dure ; la cause disparue, la carte n'existe plus.
- **Argent : un élève, une carte, un rappel.** Deux paiements en retard ou plus : « Gérard : 715 € en retard (13 paiements) »
  (`c-act-pays-<élève>-<hash>`, sans état à elle ; `ref: { kind: "paiement", paymentId, amount, date, to, cardIds, again }`, `amount` : le
  total, `paymentId` et `date` : le plus ancien). `relancer` : un seul message, noté sur chaque paiement ; `plus_tard` : tous ;
  `paye` : le plus ancien. Un paiement qui passe en retard après un rappel attend le prochain avec les autres
  (`latePaymentsOf`) ; un rappel envoyé pour un seul d'entre eux (Activité) ne vaut que pour lui.
  `queue(world, now, { all: true })` garde chaque paiement à part : les montants s'y additionnent sans doublon.
- État gardé : `world.cards[id] = { done, log: [{ at, how, level? }], snoozedUntil?, reopened? }`. Un ancien état (`done` seul)
  se lit comme un geste.

**Les règles vivent dans leurs modules**, lus aussi par la liste et la fiche (`clientState`) : `silence.js` (décrochage),
`pains.js` (douleurs), `subjects.js` (signes graves, feu vert, perte rapide, argent), `presence.js` (présentiel pas noté).

| Rang | type | Exemple de titre | Actions (ids) | ref |
|---|---|---|---|---|
| 1 | `securite` | « Julie a mal au genou (6/10) », « Ana : douleur au genou depuis 42 jours », « Nadia attend toujours le feu vert d'un médecin », « Nadia dit avoir le feu vert d'un médecin » (EL1-07) | `repondre`*, `vu`, `remplacer`/`ouvrir` | `{kind:'alerte'\|'douleur'\|'douleur_longue'\|'sante'\|'perte'\|'feu_vert'\|'feu_vert_dit', date?, zone?, score?, severe?, since?, days?, note?, logId?, subs?}` |
| 2 | `question` | « Inès t'a écrit » | `repondre`*, `vu`, `plus_tard` | `{messageIds, excerpt, firstAt, care?}` (`care` : ses mots parlent d'un signe, voir « Des nouvelles d'abord ») |
| 3 | `bilan` | « Bilan d'Antoine à valider » / « 4 bilans à valider » | `ouvrir`*, `plus_tard` | `{checkinId, care?}` ou `{checkinIds, careIds?}` |
| 4 | `decrochage` | « Thomas n'a rien noté depuis 3 jours » (aucune nouvelle d'aucune sorte), « Julie : pas de séance depuis le 1er janv. » | `relancer`*, `ouvrir`, `plus_tard` | `{lastActivityAt, missed, days, quiet, again, care?}` (`again` : relances déjà parties ; `care` : signe grave ou douleur forte depuis sa dernière séance, on prend des nouvelles) |
| 5 | `decision` | « Antoine : −150 kcal par jour ? » | `approuver`*, `refuser`, `ouvrir` | `{decisionId}` ou `{decisionIds}` |
| 6 | `bravo` | « Karim a battu 2 records » (pourquoi : « 2 records hier : squat barre 147,5 kg × 6 et soulevé de terre 195 kg × 7. ») | `feliciter`*, `vu` | `{kind:'record'\|'regularite', exerciseId?, kg?, reps?, records?, weeks?}` |
| 7 | `activite` | « Forfait de Sophie : 2 séances restantes » / « Thomas : 150 € en retard de 12 jours » / « Sophie : séance de vendredi pas notée » / « Programme d'Émilie terminé dans 6 jours » / « Julie a arrêté son suivi » / « Lucas a rejoint ton suivi » / « Nadia est malade : repos aujourd'hui » (EL1-18) | `paye`* ou `relancer`*, `noter`*, `decompter`, `pas_la`, `une_par_une`, `nouveau_cycle`*, `prolonger`, `vu`, `plus_tard` | `{kind:'forfait'\|'paiement'\|'absence'\|'absences'\|'fin_programme'\|'depart'\|'arrivee'\|'malade', …}` (§6) |

(* = `primary`). `why` est toujours rempli (« Douleur signalée pendant la séance, au-dessus de ton seuil (4).
Exercice remplacé : Squat goblet → pont fessier, l'alternative que tu as prévue. » ; avec une note : « … Julie précise :
« ça tire en descendant les escaliers ». »).

**Des nouvelles d'abord** (`src/engine/said.js`, ELV-02, ELV-03). Le moteur lit les mots de l'élève avec la même lecture que ses
propres écrans (`healthRead`, `src/ai/health-read.js`), jamais une autre liste de mots. Un message, un mot de fin de séance, la note
d'une douleur ou un bilan qui parle de cœur, de poitrine, de souffle, de malaise, de tête qui tourne ou de vomissements :
- `ref.care` : la carte le dit (« Prends d'abord de ses nouvelles », ses mots en tête d'une carte de douleur), le copilote n'écrit pas
  (`aiForCard`) et `draftFor` prend des nouvelles (`newsReplies`, deux tournures par cas : signe grave, malaise, cœur ou souffle,
  crainte, un proche, un deuil). Jamais « Bonne question », « Super semaine » ni « Bien reçu pour le genou » seul ;
- ce jour-là, pas de carte « Bravo » ni « Record » (`noCheer`) ; un silence qui suit prend des nouvelles au lieu de relancer
  (`Silence.care`) ;
- bilan : `checkinCare` → `{ kind: "dit", said }` (après un signe signalé, avant une douleur forte) ; la file et le parcours des bilans le
  mettent devant, et le bandeau des bilans remonte avant les questions (« Julie parle de sa santé : à lire d'abord »).

**Moments délicats** (`heavy-replies.js`, `said.js`, `pain-replies.js`, `birth-news.js`, `food-talk.js` ; lecture : `heavyRead`,
`violenceRead`, `healthRead`, dans `src/ai/`). Violences, repas sautés, règles absentes ou douloureuses, alcool, dégoût de son corps,
« j'en peux plus », « je veux arrêter », perdu dans l'app, un pied qui ne se pose plus, mal au ventre, une grossesse annoncée :
- le fil et le bilan ont chacun leur réponse, avec le bon numéro selon l'âge et le sexe connus (`helpWho`) ; jamais « Bravo », « Bonne
  question », ni un genre supposé. Le ventre n'est ni un muscle ni une articulation (`bellyReplies` : repos, et ce qui se montre le jour même) ;
- **au bilan, lus d'abord** : une seule règle, `bilanFirst(chk, c, today)` → « sante » (un signe, un pied qui ne se pose plus), « violence »,
  « mot » (larmes, naissance, `readFirst`) ou "". Elle donne `ref.care` et `ref.told` sur la carte, `ref.careIds` sur la carte groupée, et la
  ligne du bandeau. Un tel bilan ne part jamais dans « Archiver sans réponse », même vieux ; `checkinTold` → `toldNotice` dans son écran ;
- **sa réponse prête parle d'abord de ça** (`bilanDraft`), ensuite de la victoire et des chiffres, jamais d'un bravo à qui ne mange plus ;
- **une question posée dans ses réponses** (`bilan-asks.js`, `bilanAsks(answers)`) n'est ni une victoire, ni une difficulté : la réponse prête y répond à part quand l'app la connaît (`dayReplies`, `knownReplies`), sinon « je regarde et je te réponds vite », et l'écran du coach la signale (RC1-06) ;
- **rien ne part au copilote** (`noCopilot`, `quietWords`, `dangerIn` côté vues), personne n'est prévenu à la place de l'élève ;
- `foodTalk(w, c, now)` : a écrit ne plus manger, ou ne plus avoir ses règles, il y a moins de 21 jours (fil et bilans, jamais l'assistant) :
  aucune baisse de calories proposée (`proposals.js`, `weeklyCheckin`, `settle.js`), et `foodTalkLine` dit pourquoi au coach ;
- ce qui n'a été dit qu'à l'assistant ne se devine jamais ici (`care.js`, `priv`).

**Accidents** (`accident-replies.js` ; lecture : `healthRead().accident`) : `accidentNews(r, prénom, vu)` → deux tournures ou null, au fil et sur la
carte d'alerte ; `accidentAsk(r)` au bilan. Deux questions (« tu as pu poser le pied ? »), la suite, et le 15 quand il faut : jamais un avis.

**Messages de tous les jours** (`day-topics.js` : la lecture ; `day-replies.js` : les réponses). « Séance faite ! », « tu as reçu mon
paiement ? », « je peux décaler ? », « bof » : environ 100 sujets, deux dans un même message ont chacun leur phrase. Une réponse ne dit que
ce que l'app sait (`factsOf` : séance notée, record, somme due, prochaine séance, cible, partage, avis médical attendu) ; un élève à ménager
ne reçoit ni kilos ni repas à surveiller, et n'est jamais poussé à l'effort. Ordre dans `draftFor` (`case "question"`) : des nouvelles
d'abord → naissance → moments délicats → malade → sujets du jour → jour à déplacer (`move-ask.js`) → gêne → peur → manque de temps
(`short-ask.js`) → questions générales → repli honnête (« je regarde »). Le 4e paramètre `know` (facultatif) apporte ces réponses générales
(`src/ai/coach-know.js`) : trop lourdes pour le moteur, les vues les chargent à part (`views/coach/know.js`). Un sujet nouveau : ses exemples dans
`tests/engine/day-corpus.js` ; lu à tort, il est pire que « je regarde ».

**Difficulté d'un bilan** (`hard-replies.js`) : `hardTopic(texte)` → un sujet, « rien », « gene » ou "" ; `hardSays(sujet, { solo, short, careful })`
→ deux tournures, alternées d'une semaine à l'autre. Un geste cité existe dans l'app de CET élève (`solo` : il s'entraîne avec l'app ; `short` : version
courte permise).

**Retirer un message** (`unsend.js`) : `unsendState(w, m, by)` dit ce qui est possible ; `unsend`, `unsendAll` (message groupé) tant que l'autre ne l'a
pas ouvert, et ce qu'il avait réglé revient (carte, bilan, relance) ; `hideMessage` l'efface du téléphone de l'élève, le coach garde le sien ;
une réponse à un bilan ne se relit alors plus sur la page du bilan ni dans l'export (`chk.replyHidden`).
Un message qui a levé une alerte ne se retire pas. Toujours lire le fil par `shownMessages`.

**Version courte** (`dose.js`, `short-ask.js`, règle `short`) : la séance du jour en 20 minutes au plus, à la demande (`startSession({ short: true })`,
`log.short`). Elle compte dans la semaine, ne déclenche aucune hausse, et le coach la voit comme telle ; il peut l'interdire à tous ou à un élève.
`hasShort`, `shortVersion` : seulement si elle fait gagner au moins dix minutes. Elle garde l'échauffement, puis trois exercices en deux séries, ou le
bloc au chrono (tours, intervalles) qui ouvre la séance, ramené à 12 minutes (`shortBlock`) ; `coreSaid(plan)` le dit en mots.

**Tours au chrono** (`lapsOf`, `timePart`) : les tours d'un « max de tours » ne sont pas des séries prévues ; ils se comptent à part (« 3 tours,
2 séries sur 9 »). Une séance qui n'a que ce bloc avance avec son temps.

**Traiter une carte** : `resolveCard(world, cardId, actionId, now, payload?) → World` (monde inchangé si la carte
n'est pas dans la file ou si l'action ne s'applique pas).
- `repondre` : `payload {text?} | {blobId, sec}` (+ `ai?`) → message du coach (requis) ; carte faite.
- `relancer`, `feliciter` : idem, et sans `payload.text` le brouillon `draftFor` est envoyé.
- `vu` : carte faite (questionnaire santé → `health.coachAck` ; question → messages lus).
- `remplacer` : `payload {itemId, toExerciseId}` → exercice remplacé dans la séance en cours, sinon alternative mise
  en tête dans le programme de l'élève.
- `approuver` / `refuser` : la ou les décisions de la carte. `paye` : paiement marqué payé.
- `plus_tard` : repoussée à demain 4 h (fuseau du coach = celui du premier élève, sinon Europe/Paris). `payload {until?}`.
- `ouvrir`, `une_par_une` : ne changent rien (navigation de l'UI ; la vue déplie les séances en présentiel avec `opts.split`).
- `pas_la` : séances en présentiel qui n'ont pas eu lieu (K8).

**Brouillons** : `draftFor(world, card, now, know?) → string` pour `repondre`, `relancer`, `feliciter` (personnel, varié,
jamais générique). Pour la réponse à un bilan : `draftFor(world, {type:'bilan', clientId, ref:{checkinId}}, now)`, en
**trois phrases** : (1) le fait marquant chiffré, avec la victoire citée (« Belle semaine, Inès : 3 séances sur 3, et
« Je dors mieux » : ça fait plaisir. ») ; (2) la réponse à la difficulté, introduite par l'élève (« Tu m'as écrit « Le
poids ne bouge plus depuis deux semaines » : c'est fréquent à ce stade, et on ne change pas tout pour autant. »), sinon
la gêne de la semaine ou ce que disent les chiffres ; (3) `decisionSentence` mot pour mot s'il y a un ajustement validé,
sinon le cap (« Je garde le cap pour la suite. » : jamais « la semaine prochaine », le bilan se lit et se valide souvent plus tard).
Semaine finie, elle s'appelle par sa date ; pas finie, ce qui reste à faire est dit ; une douleur reçue par le coach demande des nouvelles
(§6 « La semaine en mots »). Avec un ajustement validé, la phrase (2) ne dit jamais
qu'on ne change rien : « …c'est fréquent à ce stade, on ajuste une seule chose. Je baisse ta cible à 2 350 kcal par
jour (−150) à partir de demain. » (« on ajuste deux choses » s'il y en a deux), « Tu es exactement sur le bon rythme :
on ajuste une seule chose. ». Chaque phrase a au moins deux tournures, alternées d'une semaine à l'autre : jamais la
même phrase deux semaines de suite. Pas de mot sur le poids si l'objectif n'est pas le poids ou si le corps n'est pas
partagé.

**À quelqu'un que le coach appelle « Mme Leroy » ou « M. Durand »**, `draftFor` et l'invitation disent « Bonjour », jamais « Salut »
(`polite`, `src/lib/greet.js`) ; ce que le coach écrit lui-même n'est pas retouché.

**En-tête** : `autopilot(world, weekStartMs, now)` → « Ce que l'app a géré pour toi ». **Pied** : `board(world, now)` →
« Déjà vus aujourd'hui », « À suivre », « Tout roule (12) ».

---

## 5. Démo (`src/demo/`)

- `simulate({ seed, now, coachName?, color? }) → World` (`ns:'demo'`, `v:1`) : coach « Léa Martin » (ou
  `coachName` = « Prénom Nom »), 18 élèves, 12 semaines vécues jour par jour par le moteur, dates relatives à `now`,
  `me.clientId` = Julie. Même graine + même `now` → même monde.
- `PERSONAS` (`personas.js`) : les 18 profils (id, prénom, âge, niveau, objectif, format, formule, programme…).
- Programmes du coach (`programs.js`, « Mes programmes ») : `coachPrograms(today, tz)` → 3 programmes sans élève,
  bâtis sur la bibliothèque (mêmes séances, blocs et exercices, ids compris ; `source: { kind: "bibliotheque", title }`)
  avec le nom, la durée, le niveau, les notes et une consigne par séance du coach, modifiés pour la dernière fois avant
  l'arrivée de leurs premiers élèves : « Full body progressif » (Thomas, Émilie, Mehdi), « Haut / Bas 4 jours »
  (Sarah, Lucas, Hugo), « Forme et équilibre » (Martine, Sophie, Anne). Les 9 autres élèves, dont Julie (« Full body
  débutant »), suivent une copie d'un modèle de la bibliothèque. `COACH_PROGRAM_IDS` : leurs ids. Mémo du dernier jour
  demandé (mêmes objets d'un appel à l'autre, à ne pas modifier) : le monde rendu en reçoit des copies (`copyProgram`).
  Textes au tutoiement, sans le prénom du coach.
- État de départ : **9 cartes au plus, une par fonction montrée**, Sécurité d'abord : Sécurité (Nina, questionnaire
  santé), Question (Inès), « 4 bilans à valider » (Antoine, Karim, Inès, Émilie ; celui d'Hugo est déjà validé et
  répondu ; Thomas n'a pas répondu au sien : préparé, il n'attend rien du coach, RC1-40), Décrochage (Thomas), Décision (Antoine, −150 kcal), Bravo (Karim, 2 records), absence en
  présentiel (Sophie, vendredi), fin de programme (Émilie, dans 6 jours), paiement en retard (Thomas, 150 €, 12 jours) ;
  aucun élève n'a deux cartes du même type ; 11 à 13 élèves « Tout roule ». Julie a une séance prévue aujourd'hui, pas
  encore commencée, sans douleur.
- Repas (`meals.js`, `plates.js`) : 18 élèves, chaque plat avec ses aliments (« id:grammes[:Nom] »), les mêmes que `foodsIn` lit dans
  ses mots (contrôlé par `tests/demo/meals.test.js`) ; les parts suivent l'appétit (`servedTo`), sans dépasser une vraie assiette. Julie
  a une journée type écrite par le coach, quatre photos de plats, une collation dite « sautée » trois fois (donc une proposition) et deux
  suivis ; Camille a deux photos, Sarah et Inès une chacune (`SNAPS`). Une photo de la démo se lit `plat:<nom>` (`src/demo/plats`), sans IndexedDB.
- « Ce que Léa voit » : chaque élève actif a un `coachViewed` (seulement les périmètres qu'il partage), la veille au
  soir entre 18 h et 21 h 30 dans son fuseau ; plus tôt pour Thomas (il y a 4 jours), Gérard (3) et Mehdi (5).
- Rapide : ≈ 200 à 280 ms de calcul par appel dans Node une fois le code chaud, 0,5 à 1 s au tout premier appel
  (compilation). Ne pas l'appeler à chaque rendu : une fois au chargement de la
  démo. Les mémos du moteur (copie de modèle par `cloneForClient`, index de jours, records) sont des caches de
  fonctions pures : ils ne changent jamais le résultat. `tests/demo/perf.test.js` compare
  le temps CPU du fil principal à celui d'un travail étalon mesuré juste avant (au plus 3,6 fois au meilleur essai) :
  une machine lente ou chargée ralentit les deux, une vraie régression un seul.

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
`elapsed` (temps du scénario à ×1 à l'instant `startedAt`), `pausedAt` en pause, et **`cursor`** : la série que Julie
fait en ce moment, pour que la vue de séance suive le direct : `{ logId, itemId, exerciseId, setIndex }` (`setIndex` =
séries déjà notées sur cet exercice ; `exerciseId` = l'exercice réellement fait, remplacement compris ; jamais
l'échauffement ni la mobilité), ou `null` hors séance (avant le début, après la fin).
L'UI : garder `base = store.get()` au démarrage ; minuteur `setTimeout(nextLiveDelay(w, Date.now()))` (ou
`setInterval` 500 ms) qui fait `store.update("Direct", w => LIVE.tickLive(w, now), { undoable:false })`.
Étapes (10 min de scénario à ×1, 2 min 30 à ×4) : forme du jour → début de séance → première série → **4e étape,
douleur au genou à 2 min de scénario (30 s à ×4)** (exercices du genou remplacés par l'alternative du coach, carte
Sécurité de Julie en tête de file) → 4 séries, d'abord sur l'exercice de remplacement → fin de séance (« effort 7/10 »
+ note, jamais « RPE ») → message de Julie (carte Question).

---

## 6. Contrats de la V1 (K1–K13)

Formes exactes des retours ; un test par contrat dans `tests/engine/contracts.test.js`.

### K1. Alerte malaise
`E.reportAlert(world, { clientId, kind, note?, logId? }, now)`
- `kind` : `"coeur" | "malaise" | "respiration" | "idees_noires" | "autre"` (= `DangerKind`), et deux signes que seule l'alerte
  connaît (ELV-10). `note` : texte ≤ 500 car.
  - `"signe"` : le bouton rouge « Urgence : malaise, douleur dans la poitrine, souffle anormal ». Il ne sait pas lequel des trois : l'élève,
    le fil et le coach lisent « un signe grave (malaise, poitrine ou souffle) ». L'écran du 15 d'abord, sans aucune question ; ensuite
    seulement « C'était quoi ? » (`E.nameable(alerte)`), et `nameAlert` range la réponse (`namedAt`), la raison de l'arrêt de la
    séance, la carte du coach et UNE ligne du fil (« Julie précise : une douleur à la poitrine. », refaite si la réponse change).
    « Je ne sais pas » : `signe` avec `namedAt`, la carte le dit. Sans réponse, la carte et la réponse type le demandent (`ref.ask`).
  - `"rythme"` : un texte (`source: "texte"`) qui parle du cœur sans parler de douleur ni de poitrine (« mon cœur s'est emballé ») :
    « Battements de cœur inhabituels », jamais « une douleur à la poitrine » (`signOf`).
  Tous les signes physiques ont exactement les mêmes effets (séance arrêtée, repos, séances douces jusqu'au feu vert) : préciser ne
  change que les mots.
- Range `{ id, at, kind, note?, logId? }` dans `world.days[clientId][jour].alerts` (`E.alertsOf(day)` les lit).
- Séance ouverte → `status: "abandonnee"`, `endedAt: now`, `stopReason: kind`. Aucun remplacement, aucune douleur.
- Avec coach : message `{ from: "app", kind: "evenement", text, ref: { type: "alerte", id: <alert.id>, label: E.ALERT_LABELS[kind] } }`,
  ex. « Malaise signalé pendant la séance : séance arrêtée. Alerte transmise à Léa. Note de Julie : « … » » (idées noires : + 3114).
- Carte : `type: "securite"`, id `c-sec-alert-<alert.id>`, **`top: true`** (en tête de toute la file), titre « Julie a signalé un malaise »,
  actions `repondre` (« Écrire », principale) · `vu` (« Vu avec Julie ») · `ouvrir` ;
  `ref: { kind: "alerte", alertId, alertKind, date, logId?, note?, ask? }`. Quel que soit le consentement « forme » et l'état du suivi, elle reste en
  tête **tant que le coach ne l'a pas vue**, sans limite de temps, avec sa date (« Signalé vendredi à 18 h 12 ») : l'app a dit à l'élève que
  son coach était prévenu (VE-01). Une douleur forte (`isSeverePain`) suit la même règle.
- « Comment ça va depuis ? » → « Pas encore bien » (`answerAlert`, gardé avec son heure et le signe dont il parle :
  `readiness.afterAlertAt`, `afterAlertId`) : la carte revient en tête, même déjà vue, « Julie ne va pas encore bien depuis son malaise
  de lundi » (`notBetter` dans `alerts.js`), et la journée de l'élève passe en repos. « Vu » la referme jusqu'à la réponse suivante.
  Puis « Je vais mieux » (`answerRecovery`, avec son heure `afterSickAt`) : `betterSince` le lit, la carte devient « Julie : du mieux
  depuis son malaise de lundi » et cite les deux réponses.
- Signe grave dicté ou écrit à l'assistant : l'écran d'arrêt demande « C'est de toi que tu parles ? » (`views/student/danger-ask.js`).
  « Oui » range la même alerte (solo compris) ; « Non » ne change rien.
- Un mot d'alerte qui n'est pas un signe grave (« la tête qui tourne ») n'envoie rien tout seul : l'élève lit la conduite et touche
  « Prévenir Léa » (`views/student/health-said.js`). L'alerte part alors avec ses mots, et la carte dit ce que l'app a montré
  (`fromCare` : « Son app lui a dit quoi faire, et quand appeler le 15 », jamais « L'écran des secours s'est affiché »).
- Bilan de cette semaine-là (`health-week.js`) : `checkin.alerts` (jamais envoyé à l'IA) ; `checkinCare(chk)` dit ce qui passe avant le
  reste (dernier signe grave, sinon ce que ses réponses en disent, sinon la plus forte des douleurs fortes). Le résumé le dit en premier, la réponse type commence par prendre
  des nouvelles (`careWords`), l'écran l'affiche (`careNotice`), et le copilote n'écrit ni résumé ni brouillon.
- Ce qui attend **maintenant** (`care-now.js`) : `careNow(world, client, now)` → un signe grave pas vu, ou de moins de 7 jours, sans feu vert
  depuis ; sinon une douleur forte qui dure ou pas vue ; `null` sinon. Tant qu'il y en a un : aucune carte « Bravo », et « Assigner » le dit
  avant tout le reste. `checkinCareNow(world, chk, now)` : la semaine du bilan **ou** ce qui est arrivé depuis ; la réponse au bilan, son
  écran et le copilote le lisent (un malaise de ce matin passe avant le bilan de la semaine finie).
- Tant qu'elle est ouverte : ni carte « Décrochage », ni relance d'argent, ni « Tout roule » ; `E.clientState` → `label: "Sécurité"`. L'alerte compte
  comme une saisie (`lastEntryAt`).
- Un message de l'élève porté par une alerte active (`msgId`, ou le même texte au même moment : note de fin de séance) ne fait jamais une carte
  « Question » (`E.alertCovers(world, client)` → `Map<msgId, kind>`). Alerte retirée (`withdrawnAt`) : il revient à la file.
- Vue, elle ne tombe pas dans « Tout roule » : un signe physique laisse la place au feu vert attendu (`c-sec-wait-…`) ; des idées noires reviennent
  une fois, une semaine après, « Nadia : reprendre des nouvelles ».
- Ce jour-là : `agenda.today = { kind: "repos", alert: true, why }` (physique : « Séance arrêtée : pas d'autre séance aujourd'hui.
  Avant de reprendre, demande l'avis d'un médecin. » ; idées noires : 3114) ; `E.canStartSession` → `{ ok: false }` après une alerte physique.
- Solo : alerte rangée + séance arrêtée, aucun message.
- `E.ALERT_LABELS` : `{ coeur: "Douleur à la poitrine", malaise: "Malaise", respiration: "Souffle difficile", idees_noires: "Idées noires", autre: "Signe inquiétant", signe: "Signe grave", rythme: "Battements de cœur inhabituels" }` ; `E.ALERT_KINDS`.

### K2. Arrêter le suivi
- `E.leaveCoach(world, { clientId }, now)` → `client.status = "termine"`, `endedBy: "eleve"`, `endedAt: now`, événement « Julie a arrêté son suivi. ».
- `E.rejoinCoach(world, { clientId }, now)` : l'élève reprend un suivi qu'il a arrêté par erreur, avec les règles d'une reprise par le coach
  (`setClientStatus`) et un seul mot dans le fil. Terminé par le coach, ou en cours : même monde.
  Déjà terminé ou pas de coach → même monde.
- Carte (14 jours) : `type: "activite"`, id `c-act-left-<clientId>-<endedAt>`, titre « Julie a arrêté son suivi »,
  actions `vu` (principale) · `ouvrir` ; `ref: { kind: "depart", endedAt }`. Statut : « Julie a arrêté son suivi. ».
- `E.soloWorldFrom(world, clientId, now)` → `World | null` (fonction pure) :
  `{ v: 1, ns: "solo", createdAt: now, coach: null, clients: [moi], programs: [son programme], days: { [id]: ses journées },
  messages: [], checkins: [], decisions: [], cards: {}, me: { clientId }, assistant?, appVersion? }`.
  `moi` : profil gardé (objectifs, cible `targets`, cycle, santé, consentements sans `lastCoachView`), `status: "actif"`, `format: "distance"`,
  `notes: []`, `tags: []`, facturation remise à zéro ; **retirés** : `invite` (donc `invite.welcome`, K12), `endedBy`, `endedAt`,
  `provisionalName`, `coachDays`. Programme : `clientId` gardé, sans `templateId` / `templateVersion` / `templateItems` / `templateHead` / `templateSessions`.
  Journées : tout (séances, séries, repas, poids, forme, cycle, alertes) sauf la `note` écrite par le coach sur une séance qu'il a notée.
  Jours en pause, ou depuis la fin du suivi : gardés dans `breaks`, comme à une reprise par le coach ; aucune séance n'y est manquée, et
  le programme reprend à la même semaine. `leaveCoach` pendant une pause range aussi cette pause dans `breaks`.

### K3. Envoi groupé
`E.broadcast(world, { clientIds, text }, now)` : un message `{ from: "coach", kind: "texte", text, broadcast: true }` par élève **actif**
(inconnus, en pause, terminés : ignorés ; doublons : une fois). 1 à 200 ids, texte 1 à 2000 caractères (après nettoyage) ; sinon,
ou aucun destinataire actif, ou pas de coach → même monde. Un message `broadcast` ne ferme pas une carte Question.

### K4. Vidéo d'exercice
- `item.videoUrl` : `https://` seulement, ≤ 300 caractères, sans espace ni identifiants ; sinon retiré par `repairProgram`.
- `videoUrlOf(v) → string` (`src/domain/program.js`) : l'URL nettoyée, ou `""` si invalide.
- Gardé par `cloneForClient` / `E.assignProgram`, `E.updateProgram`, `E.propagateTemplate` (le lien de l'élève reste s'il n'y en a pas dans le modèle).
- `diffPrograms` : « Séance A : Squat goblet, lien de démo ajouté » (ou « modifié », « retiré »).

### K5. Champs du coach
`E.setCoach(world, { replyDelay?, revenueBefore? }, now)`
- `replyDelay` : 1–60 caractères ; `null` ou `""` l'efface. `E.replyHoursOf(coach) → number | null` (« sous 24 h en semaine » → 24, « 2 jours » → 48).
- `revenueBefore` : `{ "2026": 21000 }` (année 2000–2100 → € 0–1 000 000, arrondi au centime) ; fusionné avec l'existant ; une année à `null` est effacée.
- Carte Question : `ref.replyDelay` (texte) et `ref.replyBy` (instant limite = 1er message + heures) quand un délai est réglé.
- Démo : Léa `replyDelay: "sous 24 h en semaine"`, `revenueBefore: { "<année en cours>": 21000 }`.

### K6. Mode nutrition
- `client.nutrition` : `"aucune" | "habitudes" | "calories" | "macros"`. **Lire avec `E.nutritionModeOf(client)`** : champ absent →
  `"aucune"` en Essentiel, `"habitudes"` sinon ; ancien objet `{ kcal, protein }` → `"calories"`. `E.NUTRITION_MODES`.
- Cible fixée par le coach : `client.targets = { kcal, protein }` (lue avec `E.coachTargetsOf(client)` ; l'ancien objet `client.nutrition` est encore lu).
- `E.updateClient(world, { clientId, nutrition })` (`null` : retour au défaut) ; `{ clientId, targets: { kcal 800–8000, protein 0–500 } }` ou `targets: null`.
  La forme `{ clientId, patch: { … } }` marche aussi. Valeur invalide ou rien à changer → même monde.
- `E.nutritionFor(world, clientId, now, date?)` → **`null` en mode « aucune »**, sinon :
```js
{
  mode,                        // "habitudes" | "calories" | "macros"
  date,                        // jour affiché
  list: Meal[],                // repas du jour
  meals: number,               // NOMBRE de repas du jour (= list.length)
  eaten: { kcal, protein },    // total du jour
  target: { kcal, protein /* null si inconnue */, floorKcal, byCoach, refKg?, refDate?, refOld?, rest? } | null,
                               // null : ni fixée par le coach, ni calculable (une pesée ET taille ET année de naissance ET sexe F/M) ;
                               // refOld : la dernière pesée a plus de 60 jours (`why` dit sa date) ; rest : entretien, sans déficit
  care?, held?, coachNote?,    // manger moins n'a pas de sens en ce moment (§6 « Pas de baisse de calories ») ; le coach lit coachNote
  week: { from, to, days, kcalAvg, proteinAvg } | null,   // mode "calories" seulement : 7 jours finissant HIER, days = jours avec repas chiffrés
  left: { kcal, protein },     // mode "macros" seulement (0 sinon) : reste du jour
  over: number,                // mode "macros" seulement (0 sinon) : kcal au-dessus de la cible
  missing: string[],           // "poids" | "taille" | "âge" | "sexe" (ce qui manque au calcul)
  why: string,                 // « Léa voit tes repas, sans chiffres. » / « Cible fixée par Léa : 2 620 kcal par jour, en moyenne sur la semaine. »
                               // / « Pas encore de cible chiffrée : il manque une pesée récente et ta taille. Léa peut aussi la fixer. »
  // compatibilité, à ne plus utiliser : kcal, protein, floorKcal, byCoach, estimated (0 sans cible)
}
```
  Affichage : « habitudes » (« Sans chiffres » à l'écran : rien à voir avec les habitudes à cocher, voir plus bas) → ni calories, ni macros, ni grammes, des deux côtés ; « calories » → total du jour + `week.kcalAvg` face à `target.kcal`, jamais « Reste » ni verdict ;
  « macros » → `left` / `over` permis. `plan.nutrition` (todayFor) : même objet, absent en mode « aucune ».
- Décisions « calories » : seulement en mode `calories` / `macros`, avec poids partagé ; approuvées, elles écrivent
  `client.targets` (annulables). Selon l'objectif et la tendance du poids (`weightTrend`) : perte trop rapide → +150 (tous objectifs) ;
  perte de poids et poids stable → −150 ; en hausse → une question sur les repas dans `notes`, et −150 seulement si les repas sont notés
  deux semaines de suite autour de la cible ; prise de muscle stable ou en baisse → +150 ; force, performance, course en vraie baisse → +150. Bilan : repas notés ≥ 5 jours et moyenne < 85 % de la cible → pas de baisse, observation
  « Apport noté bien sous la cible (1 379 / 2 620 kcal) : vérifier avec Antoine avant de baisser. », à la fin de `checkin.summary.text`
  et dans **`checkin.notes: string[]`** (nouveau champ facultatif).
- `logMeal` ne crée une « journée recalculée » qu'en mode `macros` avec une cible.

### Refaire un repas (engine/meals-again.js, domain/meal-same.js)

- `E.mealsAgain(world, clientId, now, { text?, date?, moment?, typing? })` → `{ kind, list, moment, to, day, sure }`, trois repas au plus :
  `heure` (rien tapé : ceux qui reviennent à ce moment de la journée depuis deux semaines, puis le dernier ; rien si ce repas est déjà
  noté), `lettres` (trois lettres ou plus : chaque mot tapé commence un mot du repas, sur deux mois), `comme` (« comme hier midi »,
  « pareil que lundi », « petit déj comme d'habitude », « les restes d'hier »). `sure` : une seule réponse possible, « Noter » suffit.
  Jamais proposés : un repas noté avec un mot dur envers soi (« j'ai craqué »), ni « pizza d'hier ».
- `E.sameMealAs(text, { typing? })` lit ces mots ; un aliment en plus (« comme hier avec du pain ») et c'est `null` : un repas comme un
  autre. `E.mealCopy(meal, moment?)` → de quoi appeler `logMeal` ou `logPastMeal`, mêmes mots, mêmes chiffres.
- Dictée : la lecture du téléphone rend une carte `comme` (`src/ai/hints.js`), que `views/student/dictation-same.js` change en vraie ligne ;
  l'IA a pour consigne de laisser ces repas à l'application.

### Habitudes à cocher (engine/habits.js)
- `client.habits: string[]` : ce que l'élève coche chaque jour sur son accueil, huit au plus (`E.HABIT_MAX`), soixante caractères chacune.
  Choisies par le coach (fiche, invitation : clé `h` du lien), ou par l'élève sans coach et l'élève invité (sur son téléphone, V1 sans
  synchro : `canPickHabits`, `views/student/my-habits.js`). **Toujours passer par `E.cleanHabits`** (`updateClient` et `addClient` le font).
- Le texte est la clé : `day.habits["Dormir 7 h"]`. Retirée puis remise à l'identique, une habitude retrouve ses jours ;
  `E.sameHabit(a, b)` compare sans casse, espaces ni accents d'écriture. `E.setHabit` refuse un texte absent de `client.habits`.
- `E.habitWeek(w, clientId, now, { coach })` → `{ habit, days: boolean[7], done, ever }[]`, du plus ancien à aujourd'hui (`coach: true` :
  sans ce qui n'est pas partagé). `E.habitsUsed(w, saufCetÉlève)` : celles que ce coach donne déjà, la plus donnée d'abord.
  `src/domain/habits.js` : les idées proposées ; leurs lettres sont figées (des liens sont déjà partis avec).
- `updateClient({ …, tell: true })` : l'élève le lit dans son fil (« de nouvelles habitudes à cocher chaque jour, « … » »).
- Bilan : `checkin.metrics.habits = [{ habit, days }]`, dit à la fin du résumé (« Habitudes cochées : « Dormir 7 h » 3 jours. »), jamais un
  pourcentage. Partage : c'est le périmètre « nutrition » (« Repas et habitudes » quand l'élève en a) ; voir « Ce que le coach voit ».

### Ce que le coach voit (engine/shared.js, VE-10)
- **Une seule porte** : `E.coachDays(client, days)` (ou `E.coachDaysOf(world, clientId)`) rend les journées sans poids, forme, repas,
  habitudes ni photos non partagés, ou notés pendant une période restée privée. À utiliser dans **tout** écran, export ou contexte
  d'IA côté coach qui lit une de ces données. Exception, comme avant : les signaux de sécurité (alerte, douleur au seuil) se lisent
  dans les journées entières.
- `consent.off[domaine]` : quand le partage a été coupé ; `consent.priv[domaine]` : périodes `[from, to)` gardées privées.
- Redonner un partage : `E.privateCount(client, days, domaine, now)` dit combien de saisies ont été notées sans partage
  (`E.privateHabits(client, days, now)` : combien de jours où seules des habitudes ont été cochées) ; l'écran demande
  (`views/student/share-ask.js`), puis `setConsent({ …, value: true, past: "tout" })` ou sans `past` (seulement la suite).
- Phrases : `E.coachDecision(world, decision)` avant de montrer `why` ou `rule` d'une décision ; `receiptsFor(…, { by: "coach" })` le fait
  déjà ; `E.freshCheckin(…)` pour tout bilan, validé ou non ; `E.coachNutrition(world, clientId, now)` pour ses repas du jour.
- **Une gêne sous le seuil ne se devine pas par ce qu'elle change** (RE-02) : les séances sont toujours partagées, l'échange
  d'exercices se lit donc, jamais la douleur, sa zone ni la raison si la forme de ce jour-là ne se lit pas (`E.formSeen`).
  `E.coachSwap(world, client, jour, remplacement)` pour une ligne du plan ou de la séance en direct ; `E.coachEvent(client, message)`
  pour un événement du fil (« Douleur au genou : en baisse (6/10 plus tôt aujourd'hui). », sans la nouvelle note). Au seuil ou au-dessus,
  forte, ou alerte : rien ne change, c'est transmis. `tests/views/partage-v6.test.js` relit tous les textes du coach : à compléter
  avec tout nouvel écran.

### Seuil de douleur changé (engine/seuil.js, VC-08)
- **Il ne vaut que pour la suite.** Une douleur déjà notée garde le seuil que l'élève connaissait en la notant : `pain.seuil`, posé
  par `newThresholds` (appelé par `setCoachRules` et `updateClient`) quand le seuil de cet élève change vraiment ; absent, c'est celui
  d'aujourd'hui ; revenu à sa valeur, la marque s'en va. Baissé, il ne livre pas ce qui a été noté en confiance, même un mois avant ;
  relevé, il ne cache pas ce qui a été transmis et ne lève aucune protection.
- **Une seule comparaison** : `limitOf(douleur, seuil)` (readiness.js), ou `E.isSignal(douleur, seuil)`. Jamais `score >= painThreshold`
  sur une douleur notée. Le mode de la séance, la carte Sécurité (« au seuil d'alors (4/10) »), le dossier, le suivi des jours d'après
  et les échanges d'exercices passent tous par là.
- Redite le même jour (`withPains`) : telle quelle dans la forme, elle garde le sien ; « J'ai mal », une autre note ou un mot de plus
  se jugent au nouveau. Sauf une douleur déjà transmise qui n'a pas baissé : elle ne perd ni la séance prudente, ni sa carte.
- **L'élève le lit** dans le fil (`thresholdText`), avec les mots de « Ce que Léa voit » (« une douleur à partir de 2/10 », jamais
  « seuil »), au plus un mot par réglage : des touches rapprochées se fondent, et revenir au départ le retire. Rien pour un suivi
  terminé ou une invitation pas encore ouverte. « Ce que Léa voit » dit toujours le réglage du jour. Le coach ne lit « Julie le lit dans
  votre fil » que si le mot y est vraiment (`thresholdTold`).

### Sa journée, dite au coach (engine/coach-day.js)
- `E.formOfDay(world, client, now)` → `{ lines, said }` : la forme telle qu'elle a été donnée, même à moitié (nuit, énergie, heures
  seules), une ligne par douleur, puis « Pas dit : … ». Une douleur forte d'un jour d'avant sans nouvelles (`strongPending`, comme la
  séance) passe en tête ; « Aucune douleur » seulement si l'élève l'a dit pour toutes (`pain: null`).
- `E.modeSaid(world, client, plan)` : pourquoi la séance est adaptée, dans l'ordre où elle se décide (feu vert d'un médecin, puis « en
  parler d'abord », puis la grossesse) ; sans la raison quand elle n'est pas partagée.
- `E.hiddenToday(world, client, jour)` : ce qui a été noté ce jour-là pendant une période restée privée : ni « noté », ni « rien noté ».
- **Le bilan aussi (RC-04)** : une semaine dite surtout à moitié (nuits sans l'énergie, ou l'inverse) a `metrics.formHalf` (moyennes de 1 à 3 et
  jours notés) à la place de `readinessAvg` ; `E.formWords(metrics)` l'écrit partout pareil (« nuits plutôt mauvaises (5 notées), énergie
  pas dite »). Tout ce qui masque la forme non partagée retire les deux (`sharedMetrics`, `shareableMetrics`, `coachCheckin`).

### Pas de baisse de calories (engine/care.js, VE-07 et VE-09)
- `E.careOf(client, days, today, { seen })` → raison ou `null` : `grossesse` (questionnaire « oui » ou « je ne sais pas », ou dit dans un
  message, un bilan, l'assistant, la dictée, la note d'une séance, d'un arrêt, d'une douleur ou d'un signe grave : `health.said`,
  `noteSaid` / `clearSaid`, `heard` et `heardPain` dans commands.js ; la note que le coach ne lit pas reste privée), `alimentaire` (alerte qui parle d'alimentation), `mineur`,
  `imc` (sous 18,5), `feu_vert` (`clearanceWait`), `perte` (trop rapide, et personne d'autre ne voit le poids).
- Effet : aucune baisse proposée, aucune cible calculée en déficit ; `grossesse`, `alimentaire`, `mineur` : pas de cible calculée du
  tout. Une cible du coach sous les besoins d'entretien n'est pas montrée à l'élève (`held`), et le coach le lit ; sans coach
  (`targetFor(…, { seen: false, solo: true })`), celle de l'ancien coach non plus, quelle que soit la raison.
- `E.careLine(targetFor(…), mode)` : la phrase de l'élève, la même dans Aujourd'hui et dans « Mon profil » ; "" sans raison.
- Le coach lit pourquoi (`E.careForCoach`, `nutrition.coachNote`, `checkin.care`), sans rien d'une donnée privée. `checkin.care` ne part
  jamais à l'IA (à ne pas mêler à `notes`).
- `E.lossNotice(client, days, today)` : « Ton poids baisse vite » à l'élève, seule ou suivie ; `E.ackLoss` : « Compris », une semaine.
- `E.scaleAside(client, days, today)` → la raison (`grossesse`, `alimentaire`, `mineur`, `imc`) ou `""` : l'app ne propose alors ni de se
  peser ni de se mesurer. Qui se pèse déjà garde sa carte, sauf après une alerte sur son alimentation ; ce qui est noté reste dans Progrès.

### Cacher son poids (engine/weight.js, `client.hideWeight`)
- Un choix de l'élève, porté par sa fiche : il suit ses sauvegardes et son espace solo. `E.hideWeight(world, { clientId, hide })` (même monde si
  rien ne change), `E.hidesWeight(client)`. Aucune pesée n'est effacée, et ce que son coach voit ne change pas.
- Dans son app : ni chiffre ni courbe (carte Pesée, Progrès, jours passés, question d'une pesée étonnante, phrase de sa cible). Restent la
  mise en garde d'une perte trop rapide (sans chiffre) et l'export complet, demandé par lui.
- Ce qu'on lui prépare n'en parle plus : `draftFor` (réponse au bilan), les faits donnés au copilote (`copilotFacts`, `bilanFacts`), et
  `studentWhy`. Le coach le lit dans la fiche et dans le bilan. Un message déjà envoyé ne se réécrit pas.
- `studentWhy(decision, client)` (proposals.js) : une stratégie validée par le coach, dite à l'élève dans `receiptsFor` (« Ta cible passe de
  2 500 à 2 350 kcal par jour. … »). `decision.why`, lui, parle au coach (« Proposition : … », « métabolisme de base », « RPE »).

### Mensurations (engine/measures.js, domain/measures.js)
- `day.measures = { taille: { cm, at, late?, by? }, hanches, poitrine, cuisse, bras }`, au demi-centimètre ; même partage que le poids.
- `E.logMeasures(world, { clientId, date?, values, kg?, by? }, now)` : aujourd'hui ou l'un des sept derniers jours ; `null` retire un tour, les
  autres restent. `by: "coach"` seulement si le corps est partagé ; il ne réécrit jamais ce que l'élève a noté de sa main ce jour-là.
- `E.measureLines(days)`, `E.lastMeasures(days, date)`, `E.hasMeasure(day)` ; une semaine de bilan : `metrics.measures` ; `E.measuresLine` et
  `E.measureParts` les écrivent. `E.dateIn(date, autreDate)` ajoute l'année au-delà de dix mois d'écart.
- `waistShift(days, today)` : la dernière mesure de la taille (14 jours au plus) face à celle prise 10 à 45 jours avant. Un poids stable avec un
  tour de taille qui baisse d'un centimètre n'est pas un plateau : aucune baisse de calories, et une proposition déjà faite s'en va
  (`caloriesTrue`, `settleWaist`). `measureWin` donne à la réponse au bilan le tour qui va dans le sens de l'objectif ; les autres, le coach les lit.

### Un feu vert repris (ELV-07)

`clearHealth({ clientId, by })` garde celui d'avant dans `health.cleared.before`. `unclearHealth({ clientId, by: "eleve"|"coach" })` : déclaré
par erreur, ou sans avoir vu de médecin ; les séances redeviennent douces, le feu vert d'avant reprend ce qu'il couvrait, et le fil le dit.
Si rien n'attendrait de feu vert sans lui (alerte retirée, réponses changées) : même monde.

### Grossesse, accouchement récent, « autre raison » (domain/pregnancy.js, engine/care-plan.js, ELV-06)
L'app ne donne pas d'avis médical : elle s'abstient, et renvoie vers la sage-femme ou le médecin. Deux temps, sans limite de durée :
1. **En parler d'abord** (`talkPending(health)`, `plan.talk`) : un « oui » ou « je ne sais pas » à `grossesse` ou `autre`, ou une grossesse
   écrite dans un message (`health.said`). Séances légères seulement (marche et mobilité, sans charge), comme pour un feu vert attendu,
   jamais « normale quand même ». Fin : « J'en ai parlé » (`talkHealth`), ou « En a parlé » par le coach. Répondre au questionnaire
   avec un nouveau « oui » attend de nouveau. Le coach qui a vu le questionnaire en reçoit le rappel (`talkSince`).
2. **Ensuite, pour une grossesse** : séance prudente (une série de moins, aucune hausse), sans saut, ni plat ventre, ni abdos forcés, ni
   effort soutenu (`pregnancyBar`), sans « max de tours » (`calmBlock` : les mêmes minutes, à son rythme). « Autre raison » : la séance du
   programme.
- **Le programme proposé en solo** : seulement ceux qui restent eux-mêmes (`pregnancyFit`, un exercice sur cinq remplacé au plus).
- **Le coach** le lit comme le reste du questionnaire (file, fiche, éditeur : `CareCard`), avec ce que l'app change (`careSwaps`). Il garde
  la main : « Je choisis ses exercices » (`leadPlan`) ; l'app ne remplace plus rien d'office, n'ajoute jamais de poids d'elle-même, et le dit
  à l'élève. Ce geste ne lève pas l'étape 1.
- **Les charges** : l'app n'en monte aucune, dans les deux cas (`careHold`, le même mot dans la séance et dans l'éditeur). Une charge ou un
  « % du max » que le coach règle en le sachant (`careSince`) est suivi une fois ; réglé avant, il n'ajoute rien. Une hausse « Avec mon
  accord » n'est ni montrée ni approuvable pendant ce temps, ni pendant l'attente d'un feu vert (`noRaise`) : gardée, elle revient ensuite.
- **Dite dans un échange privé** (`said.priv`) : la séance s'adapte, et rien ne l'apprend au coach (`careHushed`, `pregnancyHushed`) : ni carte,
  ni raison, ni bouton.
- **« En douceur »** ne s'écrit qu'au-dessus d'une séance vraiment adoucie (`plan.mode === "legere"`).
- **Ce que l'app ne choisit ni ne propose** (`guardOf`, swap.js ; `guardFor(client, plan)`) : la même règle pour les remplacements d'office,
  « Remplacer », la réponse automatique de l'assistant (`ctx.ban`, jamais envoyé à l'IA) et « Changer l'exercice » chez le coach. Grossesse :
  ce que ses séances écartent. Séance légère, quelle qu'en soit la raison : ni saut, ni poids, ni effort (`isCalm`) ; un poids écrit dans
  l'échauffement laisse aussi sa place. Séance prudente : une idée de l'app n'est jamais plus dure que l'exercice à remplacer.

### Après une douleur forte (engine/exam.js, ELV-08)
« Aucune douleur » le lendemain d'un « ça a craqué » ne dit pas que tout est réglé. Dans l'ordre :
1. sans nouvelles : « Ton genou aujourd'hui ? » (`strongPending`, `plan.ask`), séance prudente ;
2. des nouvelles, mais pas d'examen : « As-tu pu faire examiner ton genou ? » (`examPending`, `plan.exam`), séance prudente, zone ménagée. Sans
   réponse, ou « Pas encore », la prudence reste et rien n'est bloqué. Jamais les deux questions ensemble ; aucune si la zone est déjà
   à ménager, ou si un feu vert est attendu ;
3. « Oui, et je peux reprendre » : séance normale, mais la première fois que l'exercice revient, la même charge et pas une répétition de
   plus sur cette zone (`afterStrong`). Une charge écrite par le coach depuis passe telle quelle.
Une douleur forte baissée le même jour compte toujours (`readiness.eased`, `keepStrong`). Sans réponse, la question se tait après trois
« aucune douleur » de suite (`PAIN_CLEARS`), sauf si une blessure était décrite, et au bout de 28 jours dans tous les cas.

### Une proposition ne survit pas à ses raisons (engine/proposals.js, C09)
- `E.stillTrue(world, decision, now)` : encore vraie à cet instant ? Calories : poids qui bouge, perte rapide, raison santé, partage coupé,
  objectif, suivi ou cible changés, tour de taille qui baisse. Volume : douleur au seuil, séance manquée, maladie, feu vert attendu, reprise, exercice parti ou
  changé. Semaine allégée : semaine passée, élève déjà au repos, règle « jamais ». Suivi en pause : aucune.
- `E.pruneProposals(world, now, clientId?)` les retire : appelé par `syncWorld`, `setConsent`, `answerHealth`, `updateClient`. Chaque bilan
  refait le calcul de la semaine (une seule proposition de calories et de volume ouverte par élève). `approveDecision` vérifie aussi.
- « Semaine allégée toutes les N semaines » : N semaines vraiment entraînées d'affilée (`trainedWeeks`), pas celles du calendrier.

### K7. Fin de programme
- `E.programProgress(world, clientId, now)` → `{ week, weeks, startedOn, endsOn, daysLeft, over } | null`
  (null : élève inconnu, pas de programme, programme sans `weeks`, invitation pas encore ouverte).
  `startedOn` = jour d'assignation (jamais avant l'arrivée) ; `endsOn` = `startedOn + weeks × 7 − 1` ; `week` ∈ [1, weeks] ;
  `daysLeft` = jours après aujourd'hui jusqu'à `endsOn` (0 le dernier jour et après) ; `over` = aujourd'hui > `endsOn`.
  Aussi `E.progressOf(client, program, today)` (forme pure).
- Carte quand `daysLeft <= 7` ou `over` : `type: "activite"`, id `c-act-fin-<programId>-<endsOn>`, titres
  « Programme de Julie terminé dans 7 jours » · « … terminé demain » · « … se termine aujourd'hui » · « … terminé hier » · « … terminé depuis 5 jours »
  (« Programme d'Antoine … ») ; why « Full body débutant : semaine 8 sur 8, fin le 27 déc. Prépare la suite : un nouveau cycle, ou 4 semaines de plus. » ;
  actions `[{ id: "nouveau_cycle", label: "Nouveau cycle", primary: true }, { id: "prolonger", label: "Prolonger de 4 semaines" }, { id: "plus_tard", label: "Plus tard" }]` ;
  `ref: { kind: "fin_programme", programId, templateId?, endsOn, daysLeft, over, week, weeks, assignPath }`,
  `assignPath = "#/coach/assigner/<templateId || programId>?eleve=<clientId>&cycle=1"` (encodé).
- `E.resolveCard(w, cardId, "prolonger", now)` : `weeks + 4` (≤ 104), `version + 1`, événement « Full body débutant prolongé de 4 semaines par Léa : fin le 24 janv. »,
  carte faite (la nouvelle échéance donne un autre id). `"nouveau_cycle"` → **même monde** (la vue navigue vers `assignPath`).
  Nouveau programme assigné → autre `programId` → la carte disparaît.
- **Nouveau cycle à début différé** : `E.assignProgram(world, { templateId, clientIds, id?, start? }, now)` ;
  `start` absent ou `"maintenant"` : comme avant (tout de suite) ; `"apres_actuel"` : commence le lendemain de `endsOn` du
  programme en cours (tout de suite s'il n'a pas de `weeks` ou s'il est déjà fini) ; une date `"AAAA-MM-JJ"` : ce jour-là
  (tout de suite si ce n'est pas dans le futur). Toute autre valeur → **même monde**.
  Différé : la copie est créée tout de suite (`assignedAt` = ce jour-là à 4 h), l'élève **garde son programme** et reçoit
  `client.nextProgram = { programId, startsOn }` ; un cycle déjà en attente est remplacé (sa copie retirée) ; un
  assignProgram immédiat efface `nextProgram` (gardé avec le programme quitté tant que le coach peut y revenir). Message à l'élève : « Nouveau programme de Léa : Haut / Bas (4 séances par
  semaine). Il prend la suite de ton programme actuel le 28 déc. » (date choisie : « Il commence le 4 janv. »).
  Le jour `startsOn`, **`E.syncWorld`** (et `E.startNextProgram(world, clientId, now)`, exporté) bascule :
  `programId = nextProgram.programId`, `nextProgram` supprimé, événement « Haut / Bas commence aujourd'hui. » (app ouverte plus
  tard : « Haut / Bas a commencé le lundi 28 décembre. »).
  Tant qu'un cycle est en attente : **pas de carte ni de statut « fin de programme »**, et `E.programProgress` ajoute
  `next: { programId, name, startsOn }`.
- `E.cancelNextProgram(world, { clientId }, now)` (commande, aussi dans `E.COMMANDS`) : retire `client.nextProgram` et sa
  copie jamais commencée ; événement « Le programme Haut / Bas prévu le 28 déc. est annulé. ». Rien en attente → même monde.
  La carte « fin de programme » revient si la fin est dans 7 jours ou moins.
- `E.startNextProgramNow(world, { clientId }, now)` (commande, aussi dans `E.COMMANDS`) : bascule tout de suite —
  `programId` = la copie, `nextProgram` supprimé, copie **redatée** (`assignedAt = now` : semaine 1 dès aujourd'hui, des
  séances prévues tout de suite) ; événement « Haut / Bas commence aujourd'hui. ». Rien en attente → même monde.
- **Revenir au programme d'avant (VC-07 ; `program-back.js`, `detour.js`)** : assigné par erreur, ou essayé puis arrêté.
  - `E.programsBefore` : quitté depuis 28 jours au plus (`RETURN_DAYS`), avec quelque chose à retrouver (une séance commencée, ou une copie
    adaptée : `version > 1`), jamais un cycle qui s'est fini normalement (terminé ou à 7 jours de sa fin, et le suivant commencé).
  - `E.backToProgram(world, { clientId, programId }, now)` : la copie quittée redevient `programId`, telle quelle. Les jours passés ailleurs
    sont un détour : comme une pause, ils ne comptent pas dans ses semaines, rien n'y est prévu ni manqué. Le jour même : exactement l'état
    d'avant. Événement « Léa te remet ton programme d'avant : Full body débutant (3 séances par semaine). Tu le reprends à ta prochaine
    séance, là où tu en étais (semaine 6 sur 10). ». Aucune journée n'est réécrite.
  - Dans `client.pastPrograms` : `aside: true`, jours faits avec l'autre programme (ils restent les siens : `programOn`, assiduité avec son
    rythme dès la première séance) ; `idle: true`, jours où l'autre programme n'a jamais été commencé, au nom du programme repris ; `rdv: true` : les
    séances avec le coach que ces jours-là attendaient, d'un programme ou de l'autre, sont gardées jour par jour (`day.rdv`, K8) ; `next` : le cycle en attente que l'assignation avait remplacé. Il
    revient avec le programme : à la fin de celui-ci s'il la suivait (`follows`), sinon à sa date, jamais avant demain.
  - Le programme de l'erreur : ni commencé ni adapté, sa copie s'en va ; sinon il devient un programme d'avant, et on peut y revenir aussi.
- Démo : programmes dimensionnés pour que la plupart des élèves soient en cours ; Émilie finit dans 6 jours (carte visible au départ).

### K8. Absence en présentiel
- Élève `format: "presentiel"`, ou `"hybride"` les jours `client.coachDays: number[]` (1 = lundi … 7 = dimanche, via `E.updateClient(w, { clientId, coachDays })`, `null` l'efface).
- Jours fixes seulement : séance prévue non faite → jamais décalée, aucun événement ni décision, la rotation n'avance pas (la même séance
  attend le prochain rendez-vous) ; jour d'agenda `{ status: "manquee", absent: true, sessionId, name }`.
- L'app ne sait pas ce qui s'est passé (séance faite et pas notée, élève absent, ou coach absent) : elle dit « **pas notée** », jamais « n'est pas
  venu », dans la file, la liste (`À noter`) et la fiche. Carte (aussi un jour « malade » : `ref.sick`, le coach dit si la séance a eu lieu) : `type: "activite"`, id `c-act-abs-<clientId>-<date>`,
  titre « Sophie : séance de vendredi pas notée » ; actions `noter` (principale : « Séance faite : la noter »), `decompter` (« Décompter du
  forfait » si forfait, « Facturer la séance » si paiement à la séance > 0 €, absente sinon), `pas_la` (« Pas eu lieu »), `vu` sans rien à
  décompter ; `ref: { kind: "absence", date, sessionId, sessionName }`. La carte Décrochage ignore ces jours.
- Durée : 7 jours **de travail du coach**. Le délai ne court pas tant qu'il n'a rien noté pour personne depuis cette séance (35 jours au plus) :
  au retour de vacances, toutes les séances de la période sont là, et une première séance notée ne les efface pas.
- **Pause, fin du suivi, nouveau programme (RC-08)** : les séances d'avant attendent toujours leur réponse, avec les mêmes gestes
  (`E.unnotedOpen(w, c, now)`) ; les jours de pause, ou d'après la fin, ne comptent pas dans les 7 jours. Les feuilles « Mettre en pause », « Terminer le suivi » et « Formule et
  tarif » les disent avant ; `E.todayUnnoted(w, c, now)` : celle d'aujourd'hui, prévue et pas notée (demain, elle ne serait plus proposée).
- **Le planning change, la question reste (V5C-01 ; `rdv.js`)** : autre programme « tout de suite », « Revenir à… », autres jours, autre
  rythme. Le planning d'aujourd'hui ne dit plus rien de lundi : le jour garde donc lui-même ce qui y était prévu,
  `day.rdv = { programId, sessionId, name, or? }` (`or` : l'autre programme qui l'avait prévu aussi). `keepRdv` (la séance d'aujourd'hui, posée par
  chaque geste qui change le planning), `askedAside` (les jours passés avec un programme quitté sans l'avoir commencé), `withRdv` (l'agenda la
  montre « pas notée »). File, fiche, liste, Activité et bilan la demandent comme avant ; la feuille de note propose les séances des deux programmes
  (`E.programsOn(w, id, jour)`). Un jour où rien n'était prévu ne devient jamais une question ; un programme assigné et repris le jour même n'en laisse aucune.
- **Commencée par l'élève, finie avec le coach (V5C-05 ; `left-open.js`)** : l'élève ouvre sa séance, coche deux exercices, range son téléphone.
  - `E.logSessionForClient` la note quand même, tout de suite ou plus tard : c'est la même séance (même `id`, donc un seul compte), ses séries à lui
    restent telles quelles (`E.theirSets` : elles ne se corrigent pas d'ici), le coach ajoute la suite. `log.was` garde le journal d'avant : retirée, la
    séance redevient exactement ce qu'elle était. Une autre séance notée ce jour-là : la sienne se ferme, comme arrêtée en route.
  - Laissée ouverte un jour passé, elle vaut pour l'argent une séance arrêtée en route (`leftCounts`) : `E.uncountedSessions` la montre dès le lendemain.
  - Un jour prévu avec le coach (`E.metLeft`), la file la demande dès le lendemain, « Gérard : séance de vendredi pas terminée », avec
    « Faite avec moi : la noter », « Facturer la séance » ou « Décompter du forfait », « Pas avec moi ». Un jour où l'élève s'entraîne seul : jamais.
- **Noter ce qui a été fait (VC-04 ; `noted-plan.js`)** : le jour d'une douleur forte, d'un signe grave ou d'un « malade », la séance de l'élève
  s'arrête (`todayPlan` : rien à faire), celle donnée par le coach se note quand même. `E.notedPlan(w, clientId, date, now, sessionId?)` : la
  séance telle qu'elle était prévue avant le signalement (`beforeStop`), avec les exercices remplacés en séance s'il y en a.
  `E.notedLines(…)` → `{ plan, lines: [{ itemId, name, exerciseId?, sets, planned, was? }], stop: "malade" | "alerte" | "douleur" | "", wait }` :
  les lignes de la feuille ; `was` : l'exercice du programme quand un autre l'a remplacé (le coach dit lequel a été fait) ; `planned: false` :
  de côté ce jour-là (feu vert d'un médecin attendu), montré sans être coché. La séance notée un jour arrêté est `mode: "prudente"`
  (`notedMode`) : elle compte, sans proposer de hausse. Ce que l'élève signale un autre jour ne change pas la séance d'avant.
- Deux élèves, ou trois séances : **une seule carte** (`c-act-abs-groupe-<hash>`, sans état à elle), « 6 séances en présentiel pas notées »,
  `ref: { kind: "absences", cardIds, clientIds, items: [{ id, clientId, date }], from, to }` ; actions `pas_la` (« Je n'étais pas là »), `une_par_une`,
  `plus_tard`. Le geste principal est « Je n'étais pas là » si le coach n'a rien noté depuis la première, sinon « Une par une ».
- `E.resolveCard(…, "pas_la")` : `day.cancelled = { by: "coach", at }` : jour neutre (agenda `{ kind: "repos", cancelled: true, name }`, bilans, série),
  rien de décompté. « Remettre » rend l'état d'avant. Une séance notée ensuite quand même compte.
- `E.absenceKnown(world, clientId, date)` : le coach a dit que l'élève manquait (décomptée, facturée, « Vu ») ; la fiche dit alors « Manquée ».
- Bilan (`freshCheckin`) : tant que le coach n'a rien dit, ces séances sont dans `metrics.unnoted`, ni prévues ni manquées : « Sophie : 2 séances
  en présentiel pas notées cette semaine. » (`E.sessionsSaid(metrics)` : les mêmes mots dans la file et la colonne de droite). La réponse proposée
  ne parle pas de « séance manquée ». Le champ ne part pas à l'IA.
- `E.resolveCard(…, "decompter")` : forfait `sessionsUsed + 1` (le jour est gardé dans `billing.absences`), ou paiement « en attente » id
  `pay_abs_<clientId>_<date>` ; une seule fois par date, carte faite. `E.cardBack` (« Remettre ») la rend : une séance de moins au compte, ou le
  paiement en attente retiré ; déjà encaissé, il reste (`E.absenceCharge(c, date)` dit avant ce qui sera rendu).
  `"noter"` → même monde : la vue ouvre « Séance faite avec moi » à `ref.date` → `E.logSessionForClient(w, { clientId, date })` (la carte disparaît).

### K9. Temps gagné
- `E.SAVED_MINUTES` (gelé) : `{ seance_decalee: 3, seance_sautee: 2, rattrapage_propose: 3, seance_retiree: 3, seance_express: 4,
  exercice_remplace: 4, exercice_retire: 3, hausse_charge: 2, baisse_charge: 2, bilan_prepare: 10 }` — `journee_recalculee` n'y est pas.
- `E.autopilot(world, from, to)` (instants ou jours) → `{ count, minutes, breakdown: [{ kind, label, count, minutesEach, minutes }], byKind,
  minutesSaved /* = minutes */, minutesLabel, text, label: "estimation" }` ; `breakdown` trié par minutes décroissantes, `label` sans nombre
  (« séances décalées »), `minutes = Σ breakdown[].minutes`.

### K10. Deuxième séance le même jour
`E.canStartSession(world, clientId, now, sessionId?)` :
```js
{ ok: true, why: "" }                                                     // séance possible
{ ok: true, second: true, why: "Deuxième séance aujourd'hui ? Léa le verra." } // une séance déjà comptée aujourd'hui (« Troisième… », solo : « Deuxième séance aujourd'hui ? »)
{ ok: false, why: "Une séance est déjà en cours." }                       // ou : pas de programme, séance introuvable, alerte physique du jour
```
`second` n'existe que s'il vaut `true`. `E.startSession` accepte la 2e séance : sans `sessionId`, c'est la **suivante** du programme
(pas celle déjà faite). Agenda : jour `{ status: "faite", count: 2 }` (`count` seulement au-delà d'une) ; chaque séance avance la rotation.
`E.logSessionForClient` (coach) refuse toujours un jour déjà noté ; pour corriger ou retirer la séance, voir « Fiche corrigée ».

### K11. Invitation sans prénom
- `E.addClient(world, { firstName: "", … }, now)` : `firstName` doit être une chaîne (vide permise ; absent → même monde).
  Vide → « Nouvel élève » (« Nouvel élève 2 »…, ou « Nouveau client » / « Nouvel athlète » selon le mot du coach) et `provisionalName: true`.
  Rien d'inventé : `sex: "X"` par défaut, pas de `birthYear` s'il n'est pas donné. Accepte aussi `nutrition` (mode) et `coachDays`.
- `E.acceptInvite(world, { code, firstName? }, now)` : `invite.joinedAt` (la 1re fois), remplace le nom **seulement s'il est provisoire**
  (supprime `provisionalName`), `me.clientId`. 1re arrivée avec coach : événement « Lucas a rejoint le suivi de Léa. » et carte
  `c-act-joined-<clientId>-<joinedAt>` (3 jours, `ref: { kind: "arrivee", joinedAt }`, titre « Lucas a rejoint ton suivi »).
- Avant l'arrivée (`E.awaitingInvite(client, days?)` : invitation sans `joinedAt` et aucune séance notée) : `clientState` →
  `{ tone: "info", label: "Invitation envoyée", icon: "clock", sentence: "Invitation envoyée, en attente de son arrivée." }` (jamais « pas encore ouverte » : ouverte sur un autre téléphone, l'app ne le sait pas),
  `agenda.today = { kind: "repos", waiting: true, why: "Invitation envoyée : rien n'est prévu avant son arrivée." }`,
  aucun jour « prévu », aucune carte. Le programme commence le jour de l'arrivée.
- **Le suivi commence à l'arrivée, pas à l'invitation (`arrival.js`)** : `acceptInvite` pose `client.since` au jour de l'arrivée (ou de sa première séance
  déjà notée par le coach). « Semaine 1 », le premier bilan (six jours de suivi au moins, `E.checkinOpen`) et « Suivi depuis le… » en partent.
  `billing.start` ne bouge pas (l'argent déjà reçu en dépend) : à l'écran, « depuis le… » se demande à `E.formulaSince(c, days)`, « » avant l'arrivée.

### K13. Pastille du cycle
`E.setCycleSettings(world, { clientId, showOnHome: boolean }, now)` → `client.cycle.showOnHome` (absent = faux). Rien ne change ou
valeur non booléenne → même monde.

### Le cycle et la séance du jour (`domain/cycle-day.js`)
`E.logCycle(world, { clientId, date?, flow?, feel?, signs?, at? }, now)` : ce qui n'est pas dit reste, `null` (ou `signs: []`) l'enlève.
Ce que l'élève NOTE aujourd'hui adapte la séance du jour, tout de suite ; jamais le calendrier, ni le flux seul ; le programme ne bouge pas.
- « Bien » : normale. « Moyen » avec un signe, ou « Difficile » : `prudente` (une série de moins, pas de hausse). « Difficile » et deux signes
  forts (crampes, fatigue, mal de tête, flux abondant) : `legere`. Un signe écarte aussi des exercices (`cycleBar`).
- `plan.modeBy === "cycle"`, `plan.ease`, et la règle `CYCLE_RULE` sur chaque exercice changé. Une douleur, un feu vert attendu ou une
  grossesse passent avant. `{ mode: "normale" }` (« Garder la séance normale ») rend la séance entière, sauf douleur.
- Séance ouverte : ce qui reste s'allège, ce qui est fait reste. L'élève peut annuler chaque échange ; son coach, jamais.
- `cycle.adapt === false` : lien coupé par l'élève (absent : allumé).
- Le coach lit selon `consent.cycle` : « rien » ; « phase » (le jour) ; « ressenti » (en plus : comment l'élève se sent, ses signes, et l'effet
  sur sa séance). Jamais le flux. Sans « ressenti », il lit l'échange d'exercice sans sa raison (`cycleHushed`).

### Propagation d'un modèle (C-P1-8, CP-01) : fusion à trois voies, champ par champ
`E.propagationPreview(world, templateId, take?)` → `[]` tant que `modèle.version <= copie.templateVersion`. Sinon, chaque copie en
retard est fusionnée avec la nouvelle version du modèle (`mergeCopyDetail`, domain/program.js) et l'aperçu liste, par élève et par
copie, **exactement et en entier** la différence entre la copie et le résultat (`diffPrograms`), et les **conflits** (ce que le
modèle et le coach ont changé tous les deux pour cet élève) : rien d'inventé, et un élève pour qui rien ne change, sans conflit,
n'a pas d'entrée. `take` (`{ [programId]: clés[] }`) : conflits tranchés pour le modèle ; sans lui, la version de l'élève reste.
`propagateTemplate({ templateId, clientIds?, programIds?, take? })` écrit ce même résultat.

**Base.** Le modèle tel qu'il était à la copie (ou à la dernière application), gardé dans la copie par trois empreintes posées
par `cloneForClient` (assignation, démo) et remises à jour à chaque application, retirées par `duplicateProgram` et `soloWorldFrom` :
- `templateItems` : empreinte de chaque exercice, champ par champ (`itemBase` : « 2: » puis une courte empreinte par groupe :
  exercice, nom, séries, volume, charge, effort, tempo, repos, note, alternatives, lien de démo ; copies plus anciennes : une
  seule empreinte `itemSig`, sans charge ni alternatives) ;
- `templateHead` (`{ name, weeks, notes, goal, level, coachNotes, audience }`) : textes hachés, durée (« 0 » sans durée),
  objectif et niveau en clair ;
- `templateSessions` (`structureSig`) : les séances dans l'ordre (empreinte de leur nom, objectif, durée, notes), leurs blocs
  dans l'ordre (`sig` : `blockSig`, une empreinte par réglage : type, tours, durée, repos, consigne) et les ids de leurs
  exercices dans l'ordre. Réparée par `repairProgram` (ids sur une ligne et uniques, empreintes de 16 caractères au plus par
  champ de séance, 64 pour les réglages d'un bloc, 80 par exercice, 40 séances, 60 blocs par séance, 60 exercices par bloc,
  2 400 exercices en tout ; tableau vide gardé : base connue).

**Règles** (modèle = nouvelle version, élève = la copie). Ce que le coach a changé pour l'élève n'est **jamais** écrasé en douce :
- exercice, bloc ou séance ajouté au modèle depuis la base → ajouté, après son voisin dans le modèle ; retiré du modèle →
  retiré, **sauf** s'il a été adapté pour l'élève (exercice modifié, ajout dedans, réglage changé) : conflit `…-gone`, gardé par
  défaut avec ce qu'il contient ;
- ajouté pour l'élève (absent de la base) → gardé ; retiré pour l'élève (dans la base, absent de la copie) → reste retiré, même
  si le modèle l'a modifié ou y a ajouté quelque chose ;
- exercice présent des deux côtés : chaque groupe de champs vient du modèle s'il est seul à l'avoir changé, sinon de l'élève
  (charge et alternatives comprises) ; changé des deux côtés, chacun à sa façon → conflit `item`, la version de l'élève par
  défaut. Exercice remplacé d'un côté (« Changer d'exercice ») et modifié de l'autre → conflit `swap` : tout l'exercice de
  l'élève, ou tout celui du modèle (ses réglages ne vont jamais à un autre exercice) ;
- séance : nom, objectif, durée et notes champ par champ ; bloc : type, tours, durée, repos et consigne champ par champ (type
  changé d'un côté, réglage changé de l'autre : tout le bloc) ; programme : nom, durée, consignes, objectif, niveau, notes
  privées et public champ par champ (`templateHead`) ; même règle, conflits `session`, `block`, `head` ; les jours
  (`schedule`) restent toujours ceux de l'élève : l'éditeur le dit avant, à l'enregistrement et dans « Appliquer à… »
  (`views/coach/kept-days.js`, V5C-04) ;
- place et ordre : ceux du modèle s'il est seul à les avoir changés depuis la base, sinon ceux de la copie ; ordre changé des
  deux côtés → conflit `order`.

**Conflit** : `{ key, kind, where, what, mine, theirs, programId }` (`kind` : `item`, `swap`, `block`, `session`, `head`,
`order`, `item-gone`, `block-gone`, `session-gone` ; `mine` / `theirs` en mots). L'écran montre un choix par conflit : « Garder »
(par défaut) ou « Prendre » le modèle (« Retirer, comme le modèle » pour ce qu'il a retiré). Appliquer avec des conflits gardés
remet la base de la copie à jour sans bruit (même version, aucun message) : le même conflit ne revient pas.

**Copies plus anciennes.** Empreinte d'un seul tenant par exercice : modifié pour l'élève seulement → gardé ; par le modèle
seulement → sa version avec la charge, les alternatives et la vidéo de l'élève ; des deux côtés → conflit (l'élève par défaut).
Sans `templateSessions` (seulement `templateItems`) : un exercice retiré pour l'élève ne revient pas, un exercice ajouté pour
lui reste ; un bloc ou une séance qui contient un exercice de la base en faisait partie, un bloc ou une séance qui ne contient
que des ajouts de l'élève est à lui ; le reste (champs des séances et des blocs, ordre, bloc ou séance sans exercice) suit le
modèle, comme avant. Sans aucune empreinte : la version du modèle avec les charges et alternatives de l'élève, et sa durée
(comme avant), sans conflit. Dans tous les cas, la première application pose les empreintes récentes : la suivante est une
fusion complète. Sans `goal` / `level` dans `templateHead` (copie d'avant) : l'objectif et le niveau du modèle sont repris.

**Limites connues.** Une copie à qui la nouvelle version n'apporte rien, sans conflit, n'est pas réécrite : sa base reste
l'ancienne version (sans effet visible). Les notes privées du coach (`coachNotes`) ne sont jamais dans `diffPrograms` : elles ne
sont ni annoncées à l'élève ni listées dans l'aperçu.

### Hier et les jours d'avant (VE-12 ; `hier.js`, `settle.js`, `fuseau.js`)
L'élève note ou corrige les **sept derniers jours** (`E.BACK_DAYS`) ; `E.backDays(w, clientId, now)` les donne, d'hier au plus
ancien, jamais avant son arrivée. Une séance notée après coup se joue dans le monde de ce jour-là (jours d'après retirés,
programme et fuseau d'alors), puis son seul journal est greffé à sa date, terminé : jamais « en cours ».
- **Séance** : `E.pastSessions(w, clientId, date, now, logId?)` → `{ ok, why, list, pick, auto, planned, log }` (peut-on, et
  laquelle) ; `E.pastPlan(w, { clientId, date, sessionId?, logId?, mode? }, now)` → `{ plan, log, resumed }|null` (les séries prévues
  ce jour-là) ; `E.logPastSession({ clientId, date, sessionId?, logId?, sets?, rpe?, note?, id? })` (`sets` comme `logSets` ; aucune :
  « faite », sans les chiffres ; `logId` : compléter une séance). `E.dropPastSession({ clientId, date, logId })` : une séance `late`.
- **Séance notée au mauvais jour** (celle d'hier, faite « en direct » ce matin) : `E.moveLogDays(w, clientId, date, logId, now)` donne les
  jours où elle peut aller (sept jours, sans autre séance, même programme) ; `E.movePastSession({ clientId, date, logId, to })` l'y met avec
  ses séries, son ressenti et son mot : exactement ce qu'aurait donné `logPastSession` ce jour-là (agenda, charges, records, argent, fil),
  vérifié sur 160 histoires (`tests/engine/changer-de-jour.test.js`).
- **Séries d'une séance finie** : `E.fixPastSet({ clientId, date, logId, itemId, set, patch|null })`, `E.addPastSet(…)` ; `E.fixableLog`
  dit si c'est permis (jamais une séance notée par le coach, `by: "coach"`).
- **Reste de la journée** : `E.setPastWeight({ clientId, date, kg|null })`, `E.logPastMeal({ …logMeal, date, moment? })`,
  `E.dropPastMeal`, `E.setPastHabit`, `E.setPastForm({ clientId, date, sleep?, energy?, sleepH? })`, `E.reportPastPain({ clientId,
  date, zone, score, note? })` (elle s'ajoute, ne baisse ni n'efface jamais une douleur).
- **Ce qui en dépend** : tout ce qui se calcule suit seul ; `settle(before, after, clientId, from, now)` remet d'accord ce que le monde
  garde (records, hausses et baisses de charge, décisions de l'agenda, propositions des bilans pas validés, chiffres du fil). Un
  bilan validé, une décision prise par le coach ne bougent pas. Le fil dit une phrase, une fois par jour (« Julie a corrigé sa séance
  du mercredi 30 décembre. »), jamais pour le jour même.
- **Repères** : `late` (instant de la saisie : séance, pesée, repas, forme) : l'heure affichée n'est pas connue, ne pas l'écrire ;
  `meal.moment` ; `day.backAt` (dernière correction : le bilan se relit).
- **Séance oubliée ouverte** : au-delà de sept jours (`FORGOTTEN_DAYS`), `E.syncWorld` la clôt à sa dernière série (`abandonnee`).
- **Fuseau** : `E.moveZone(w, { clientId, timezone }, now)`, appelé par le téléphone de l'élève seulement (`followPhone`,
  views/shared/world-sync.js). `client.tzBefore: { tz, to }[]` garde les fuseaux d'avant, lus par `E.tzAt(client, instant)`. Vers
  l'ouest, il attend que l'heure locale ait rejoint la journée déjà commencée.

### Argent (`payments.js`, `charges.js`, `forfait.js`, `formule.js`, `solde.js`)
Jamais un montant demandé deux fois, jamais un montant dû qui disparaît sans que le coach l'ait décidé.
- **Ce qu'un paiement règle** : `E.payFor(c, p)` → `{ kind, of }` (`Payment.kind` : `abonnement`, `forfait`, `seance`, `absence`, `au_dela`,
  `autre` ; `of` : l'échéance d'origine, ou le jour de la séance). Le coach peut repousser `date` : il règle toujours la même chose. Paiements
  enregistrés avant ces champs : l'échéance d'origine se lit dans l'identifiant `pay_<élève>_<AAAA-MM-JJ>`.
- **Échéances** : `E.dueCovered(c, jour)`, `duePaid`, `dueLeft` : couverte par SON paiement, jamais par un autre du même jour. Payée d'avance puis
  suspendue par une pause : elle vaut pour la première demandée ensuite (`E.nextAskedDue` le dit), et ce qui en restait dû (`owing`)
  est demandé avec elle. Échéance déplacée, ou invité arrivé plus tard : les mois payés d'avance suivent (`shiftDues`).
- **Échéance et pause (VC-10)** : suspendue du premier jour de la pause à la veille de la reprise ; le jour de la reprise n'est plus un jour de
  pause, son échéance est demandée à l'instant où le coach reprend le suivi (`setClientStatus`). Celle du jour même n'avance donc que le
  lendemain. Suspendue pour de bon, elle est dite (`E.suspendedDues`, lu par la fiche et par Activité) ; payée en partie d'avance, ce qui en
  manque attend avec elle : ni dû, ni dans l'attendu du mois (`heldRest`, activity-data.js). Jour d'échéance changé : celui d'avant est gardé
  (`billing.dueBefore`), pour relire une pause passée sans perdre une échéance ni en inventer une (`monthlyDues`).
- **Un versement qui s'arrête au milieu d'un mois (V5C-02, V5C-03 ; `months.js`)** : `E.monthsAhead(c)` donne, mois par mois à partir de `nextDue`, ce
  qui est payé et ce qui reste (`left`, en centimes) ; `E.monthsText(liste)` : « Il reste 100 € à payer pour février ; décembre et janvier sont déjà
  payés. ». La carte, « Formule et tarif », le message et Activité ne lisent que cette liste : un mois à moitié payé n'est jamais « déjà payé », et
  la date dite est celle que le moteur demandera (`nextAskedDue`). `E.prepaidOf` le dit aussi (`months.part`, `sessions.part` : « dont 1 payé en partie »).
- **Des séances attendent leur réponse** : `E.moneyAsks(w, c, now)` → `{ noted, counted, days }`, à dire à la place de « À jour » (fiche, Activité).
- **Ce qui est à payer** : `E.dueItems(c, today)` (en attente, séances au-delà du forfait, prochaine échéance ou séance) et `E.payPlan(c, { key, amount, spill },
  today)` : la répartition d'un montant, écrite dans la feuille, puis suivie par `takePayment`. Le reste d'un paiement incomplet est un paiement
  « … (reste) » (`restOf`), même échéance : Activité, fiche, file, relance et export le comptent comme les autres. L'attendu d'Activité compte
  aussi les séances au-delà d'un forfait, au même montant (RC-11).
- **Le total réclamé pour une séance ne dépasse jamais son prix (VC-02, VC-03)** : une séance d'avance payée en plusieurs fois est UNE séance.
  `E.waitingSessions(c)` donne, séance par séance et dans l'ordre où elles le prendront, l'argent qui attend et ce qui en manque (`E.paidIn`,
  `E.missingIn`) ; `E.familyOf(c, p)` : tout ce qui règle la même chose qu'un paiement. Ce qui manque est UN paiement en attente, « Séance
  d'avance (reste) » (`ahead`, `restOf`) : `dueItems` le propose avant une séance de plus (`nth` : son rang, `paid` : déjà payé), il se corrige et se
  supprime comme un autre, et tant que la séance n'est pas faite (`E.beforeSession(p)`) il n'est ni dû, ni « en retard », ni relancé. Payée avant
  d'être faite, elle n'a pas d'échéance : sa `date` est le jour de l'encaissement, quelle que soit la façon de payer (`onPaidDay`). Notée, la séance
  prend toute la suite ; retirée, elle la rend telle quelle (`aheadOn` : la date d'avant) ; déplacée, elle l'emmène (`moveCharge`).
  Supprimer une partie ne coupe jamais la suite en deux (`withoutPayments`). Tests au hasard : `tests/engine/argent-v6.test.js`.
- **Corriger, supprimer** : la feuille écrit ce que devient la dette, la commande fait la même chose. `E.correctionOf(c, p, centimes)` (RC-01) : le
  tout ne change pas, le reste suit (100 € sur 130 € corrigés à 130 €, les 30 € ne sont plus demandés ; à 80 €, il en reste 50) ; `rest: false` :
  soldé. `E.removalOf(c, p)` (RC-02) → `{ fate, lost, rest, count, due, on }` : `perdu` (la dette partirait avec le paiement : la feuille propose
  « Pas encore payé » d'abord), `au_dela` (ses séances au-delà du forfait redeviennent dues, `Payment.over`), `plus_tard` (payé d'avance :
  l'échéance `on`, ou la prochaine séance, sera demandée), `rien`. Remis « Pas encore payé », un paiement reprend ce qui restait à payer avec
  lui, sauf ce que le coach a repoussé à un autre jour (`E.apartOf`). Un montant à recevoir écrit au-delà du prix : le coach peut le vouloir, la feuille le dit.
- **À la séance, l'argent déjà reçu (RC-10)** : `E.receivedFor(c, date)`, dit par `E.receivedOn(c, date)` → `{ sum, how, left }`. La prochaine séance
  comptée (ou l'absence facturée), quel que soit son jour, prend une « Séance d'avance » (`ahead`, `E.aheadSessions(c)`) et n'est pas redemandée ;
  retirée, elle la rend. Pareil pour un paiement du jour même noté sans dire pour quoi (« Paiement du 22 déc. »), et pour l'argent d'une séance payée
  puis retirée (`kept`, `E.keptDays(c)`) : pour ce jour-là s'il est noté de nouveau, sinon pour la séance suivante (notée au mauvais jour).
- **Ce qui manque** (`owing`, RC-03) : payée en partie, puis retirée ou remise dans la file, la séance n'est plus due ; notée, seul ce manque est
  demandé. `E.onHold(p)` : payé, et rien d'autre n'est demandé pour l'instant.
- **Payé, pas encore fait (RC-09)** : `E.prepaidOf(c, now)` (mois d'avance, séances d'avance, séances restantes du forfait) et sa phrase
  `E.prepaidText(p)`, dite avant de terminer ou de changer de formule, et sur la carte d'un élève qui arrête. `E.strandedOf` : ce que plus rien ne
  fera ; la fiche le garde écrit. L'app ne rembourse rien : elle le dit. L'inverse, demandé et pas encore dû : `E.askedEarly`, `E.askedEarlyText`.
- **Changer de formule, et revenir (`formule.js`, VC-09)** : le forfait quitté est gardé tel quel (`billing.pack` : compte, prix, début, paiements ;
  `E.packOf(c)`, qui le retrouve aussi dans un ancien monde d'après son dernier paiement). Ce qui en est payé et pas fait (`E.packRest`) reste écrit sur la
  fiche jusqu'à ce que le coach le reprenne, le reporte dans un nouveau forfait (`carry`) ou le dise réglé (`closePack`). `E.resumePlan(w, c, now, { undo })`
  calcule la reprise, la feuille l'écrit, `changeFormula({ resume: true })` la fait : rien n'est redemandé, les séances faites entre-temps et pas payées s'en
  décomptent tant qu'il y a de la place ; payées à part, ou comprises dans un abonnement, elles n'y touchent pas. Une séance ou une absence de ce forfait
  retirée entre-temps lui revient ; pour lire son compte, en cours ou gardé : `E.forfaitUsage(E.forfaitOf(c))`.
  Formule prise par erreur (`E.freshFormula` : une semaine au plus, rien d'encaissé) : `undo` retire ce qu'elle demandait, et les séances faites depuis
  comptent dans l'autre. `billing.was` garde le prix de chaque formule quittée et la prochaine échéance de l'abonnement (`E.dueBack`), pour les proposer au retour.
  Avant un vrai changement, la feuille « Formule et tarif » prévient des séances que rien n'a comptées : elles seraient oubliées. Une erreur annulée ne prévient
  de rien si l'abonnement retrouvé les comprend, ou si l'autre formule les compte ou les demande encore (`uncountedLost`, vues du coach, V5C-03).
- **Rappel d'argent (RC-07)** : `E.careFirst(w, c, now)` → la phrase à montrer tant qu'un signe grave n'est pas vu (`alertUnseen`, la règle de la
  file), « » sinon. À lire partout où un rappel peut partir ; `resolveCard(…, "relancer")` et `sendRemind` ne font rien dans ce cas.
- **Séances** : `countSession(w, clientId, date, logId, now, { force })` compte une séance une seule fois. Terminée par l'élève, elle compte toute
  seule à distance, et avec le coach les jours prévus avec lui (`E.countsAlone`) ; arrêtée en route, jamais : `E.uncountedSessions(w, c, today)` la
  montre au coach.
- **Notée des deux côtés** (RC1-14 : par l'élève sans réseau, et par le coach) : même jour, même `sessionId`, un journal de chacun = une séance.
  Les deux restent écrits ; `E.visitsOf(day)` la rend une fois (à lire pour compter ou lister, `logsOf` pour changer la journée), `E.twinOf(day,
  log)` rend l'autre journal, `E.billedLog(w, c, date, log)` celui qui porte l'argent. Rien à trancher pour le coach.
- **Retirer une séance** : `E.sessionCharge(c, log, date)` dit ce qu'elle a coûté, `E.releaseSession(w, clientId, logId)` le rend (une séance au
  forfait, ou son paiement en attente et son reste) ; à appeler avant de retirer le journal. Un paiement encaissé n'est jamais effacé : il
  vaut pour la prochaine séance.
- `E.renewPlan(billing, { total, carry, over, used })` : le renouvellement calculé, avant de valider.
- `syncBilling` remet au propre (`tidyMoney(w, id, now)`) : une séance qui n'existe plus rend ce qu'elle avait coûté ; une absence facturée deux fois dans un ancien
  monde ne l'est plus qu'une ; une séance d'avance dont ce qui manque y était écrit à deux endroits (88 € pour une séance à 55 €) n'en garde qu'un.

### La semaine en mots (`week-said.js`, V5C-07 à V5C-10)
- **Un seul total.** Le bilan se remplit dès le vendredi, avant la fin de sa semaine : `metrics.planned` est celui de la semaine entière, comme sur la
  fiche ; `metrics.ahead`, ce qui reste à faire. `E.weekDone(m)` : « 2 séances sur 3, une encore prévue », et « 1 séance encore prévue » quand rien n'est
  fait, jamais « 0 sur 1 ». À l'élève : `weekFact` (« déjà 2 séances sur 3 ») et `leftLine` (« Il te reste une séance d'ici dimanche. »).
  `metrics.adherence` se calcule sur ce qui était dû, sans ce qui reste.
- **La bonne semaine.** `E.weekOver(week, today)` : finie, elle s'appelle « la semaine du 14 décembre » dans la réponse, et l'accueil de l'élève rappelle
  de quel bilan il s'agit.
- **Le même mot pour une douleur.** `E.painWord(p, seuil)` : « douleur forte », « douleur » dès le seuil du coach, « gêne » en dessous ; le résumé, la
  liste et la réponse lisent cette règle. `E.bilanPains(w, c, week, now)` : les douleurs que la réponse ne peut pas ignorer (celles de la semaine du
  bilan, celles en cours si le coach le lit plus tard). Dès le seuil : « comment ça va maintenant ? », et jamais « rien ne change ».
- **« Première semaine notée »** (volume soulevé) : seulement si rien n'a été soulevé avant (`E.liftedBefore`).

### « Je décale ma séance à dimanche, ok ? » (`move-ask.js`, V5C-11)
- `readMove` lit la demande **à la date du message** (`tzAt`, journée à 4 h) : « demain », écrit mercredi soir, est jeudi, quel que soit le jour de la réponse.
  Le dernier jour demandé l'emporte ; « je garde ma séance » efface la demande.
  - Un jour se lit **dans son bout de phrase** (`part`, `next`) : dans « je peux pas la faire demain, dimanche ça irait ? », demain ne va pas (`no`), c'est
    dimanche qui est demandé. Un simple souhait compte aussi (« je peux faire ma séance samedi ? »), mais pas une question sur autre chose (`CLOSE`, `HOW`).
  - « J'annule demain », « la salle est fermée demain », « à 18 h plutôt ? » (`hour`), « on inverse les deux ? » (`swap`), « d'un jour » : chacun a sa
    réponse. L'agenda n'a pas d'heure. Un paiement, un appel, un repas à décaler (`OTHER`) n'est pas une séance.
- **La suite de la conversation** (`asks-day.js`, sans import) : quand le coach vient d'écrire « Quel jour t'arrange ? » ou « je te propose samedi », « Dimanche »,
  « Ok samedi » ou « oui » sont des réponses, pas des accusés de réception (`openMessages`, state.js), et la séance dont on parle est celle du message d'avant.
- `E.moveAsk` la compare à l'agenda : `done` (déjà déplacée), `can` (possible), `there` (déjà ce jour-là), `taken` (jour pris : les jours libres), `late`, `past`,
  `made`, `clear`, `free` (pas de jour fixe), `hour`, `swap`, `ask` (le reste). Où une séance peut aller se demande à `moveOptions`, la règle de la feuille « Déplacer la séance ».
- `draftFor` n'écrit « c'est fait » que pour `done` ; le jour est toujours écrit en entier. `views/coach/reply-move.js` propose le geste à côté de la
  réponse (« Déplacer à dimanche 27 déc. », « Autre jour », « Remettre »), puis la réécrit. Un rendez-vous avec le coach ne se promet pas à sa place.
- « Je suis malade » (l'élève, pas son enfant : `isSick`) : du repos d'abord (`sickReplies`), jamais un jour à trouver tout de suite. Et « Bonne question » ne
  répond qu'à une question.
- Le copilote reçoit les mêmes faits (`E.moveFact`), et le jour où « demain » a été écrit (`E.writtenOn`).
- `move-ask.js` et `commands.js` s'importent l'un l'autre : `moveOptions` n'est appelée que dans des fonctions, rien au chargement.

### Notée par le coach : ni heure, ni durée (`noted-by.js`, V5C-06)
La feuille « Séance faite avec moi » ne demande ni l'une ni l'autre : `E.timeKnown(log)` est faux (aussi pour une séance `late`), `activeMinutes` rend `null`,
et l'élève lit « notée par Léa » (`E.notedBy`). `startedAt` et `endedAt` n'y servent qu'à ranger la journée. Vrai aussi des anciennes séances, où
« 18 h 00 » et « 1 h » étaient écrits d'office.

### Une douleur forte notée après coup, un mot à plusieurs, les vrais jours
- Douleur forte notée un autre jour que le sien (« Hier », dictée) : la conduite s'affiche tout de suite (`views/student/severe-steps.js`),
  et la carte du coach dit « notée après coup, … L'app lui a montré quoi faire : … », jamais une consigne que personne n'a lue.
- `broadcast` vaut une relance pour un élève déjà silencieux (`reachedOut`, silence.js) ; il ne vaut toujours pas réponse à une question.
- Éditeur : la copie d'un élève montre **ses** jours (`realDays` dans `views/coach/editor-model.js`, lus dans son agenda), pas ceux du
  modèle ; quand on ne sait pas, l'ordre des séances, sans jour.

### Un élève sur un autre téléphone (`reach.js`)
En V1, rien ne passe d'un appareil à l'autre. `coachOnDevice(w)` : le coach reçoit-il ce qui est noté ici ? `invitedPhone(w)` : est-on
chez un élève arrivé par un lien ? `studentAway(w, client)` : l'app de cet élève vit-elle ailleurs (lien parti, ou « a commencé »
déclaré) ? Alors l'app du coach ne dit ni « envoyé », ni « n'a rien noté » : pas de silence (`silenceOf` → null), pas de bilan ni de
reçu écrit à sa place (`syncWorld`), état « Sur son téléphone », et les vues proposent WhatsApp, SMS ou copier (`views/coach/away.js`).
Santé, forme, pesées, repas : l'app ne dit pas « aucune douleur », « rien noté » ni « questionnaire pas rempli », elle dit que c'est sur
son téléphone (RC-06) ; elle ne promet ni « son app s'adapte », ni « un message lui annonce ».
`sessionsUnseen(w, client)` : la même chose pour les séances (en présentiel, le coach les note lui-même, il les voit donc).

### Le bilan d'un programme pas commencé
`metrics.waiting` (`checkin.js`) : séances prévues avant la toute première du programme en cours. Elles sortent du compte
(`planned`, `missed`) : le bilan, la carte et la réponse type disent « programme pas commencé » (`sessionsSaid`), jamais « 0
séance sur 3 ».

### Divers livrés
- `checkin.notes?: string[]` (voir K6). `Card.top?: boolean` (K1). `Card.follow?`, `CardState.log?`, `CardState.reopened?` (§4). `Day.cancelled?` (K8). `Message.broadcast?: true` (K3).
- `E.progressOf`, `E.awaitingInvite`, `E.replyHoursOf`, `E.targetFor`, `E.weekIntake`, `E.coachTargetsOf` exportés.

### Fiche corrigée en route, séance reprise, promesse de réponse (C16, C17)
- **Format, jours avec le coach, niveau** (`updateClient`) : la nouvelle fiche vaut dès aujourd'hui, l'ancienne reste celle des
  jours passés (`client.formats: { to, format, coachDays?, level }[]`, 12 au plus). `E.ficheAt(client, jour)` la lit ;
  `E.inPersonOn` et l'agenda jugent chaque jour avec la sienne : aucune absence, séance décalée ou retirée inventée dans le passé.
  `E.aloneSince(client)` : jour où l'élève a commencé à noter sans le coach (présentiel ou hybride passé à autre chose) ; le
  silence se compte au plus tôt de ce jour-là. `E.withCoachSince(client, jour)` : s'entraînait-il encore avec le coach depuis ce jour ?
- **Prénom** : changé dans les textes écrits par l'app (événements du fil, décisions, bilans), jamais dans un message envoyé ni
  entre « … ». **Objectif** : une proposition de calories ouverte, calculée sur l'ancien, tombe. **Niveau** : le suivi des repas reste.
  `tell: true` : un événement « Léa a mis à jour ton suivi : … » (corrections de moins de 30 min fondues en une seule).
- **Séance notée par le coach** : `E.removeSession(w, { clientId, date, logId }, now)` la retire de partout (journal, rotation,
  records, hausses qui en venaient, fil) et rend l'argent (`releaseSession`) ; un paiement encaissé reste. `E.fixSession(w, {
  clientId, date, logId, sets, rpe? }, now)` : `sets` est la liste entière, telle qu'elle doit être (`set` : la série corrigée, absent :
  une série en plus) ; `rpe: null` retire l'effort. `E.coachSession(w, clientId, date, logId)` : la séance si elle est au coach, sinon null (celle de l'élève ne se
  touche pas). `E.logSessionForClient` un jour passé : l'événement dit le jour, records et hausses des séances d'après suivent.
- **Délai de réponse** (`engine/reply.js`) : `E.replyPromise(coach, envoyéÀ, now, tz) → { text, by, late }` (« d'ici demain »,
  délai libre tel quel, « dès que possible »), `E.replyWords`, `E.replyDeadline`, `E.replyHours` : fil, bilan et file lisent le même.

---

## 7. Charges, coupures, programme dans le temps

### D'où vient la charge d'un exercice (`progression.js`)
Dans l'ordre : (1) la charge ou la durée que le coach a choisie pour cet élève (`item.kgAt`, `secAt` : `coachSetting`),
jusqu'à ce qu'il l'ait faite ; (2) un « % du max » (`item.pct`) ; (3) la progression du coach (double, linéaire, au
ressenti) depuis la dernière séance de référence (ni légère, ni de semaine allégée) ; (4) la même chose faite ailleurs
(autre programme, autre séance : `knownTarget`) ; (5) un premier poids à trouver. `TargetHelp` (`targetHelp`) apporte ce
que la ligne seule ne dit pas ; sans lui, `nextTarget` ne regarde que la ligne. Une hausse est retenue par la douleur, une
séance prudente ou une semaine allégée (`hold`), ou par l'accord du coach (`hold` + `ask`, `historyHold` : la même règle
pour la séance et la fiche). Retenue ce jour-là, elle l'est aussi sans charge : ni secondes de gainage, ni répétitions en
plus ; l'accord du coach, lui, ne porte que sur les charges. `Target.say` : la raison se dit même en Essentiel. Dans un bloc
« Chaque minute », une tenue ne dépasse jamais 45 s (sauf durée écrite par le coach) : il faut le temps de souffler.

- **« % du max »** (`max.js`, `pctTarget`) : pourcentage × max, au cran de l'exercice. Max noté par le coach
  (`client.maxes`, `setMax`) ou estimé d'après les séries des six derniers mois (Epley, réserve comprise, 12 répétitions
  au plus). Séance ratée : pas plus lourd ; deux de suite : max abaissé (`tired`), puis remontée par étapes. « Avec mon
  accord » : max estimé figé au début du programme (`live` : ce que donnent ses séries depuis). Les hausses du plan
  n'attendent pas d'accord. `showLoads` garde le pourcentage et met les kilos à côté (`cur.of`).
- **Charges possibles** (`weights.js`) : `minKg` (barre seule 20 kg, premier poids d'un appareil 5 kg, plus petit
  haltère 1 ou 2 kg) : en dessous, une répétition de plus à la fois. `firstLoad` : premier poids proposé à un exercice
  validé « sans poids » (facile, ou deux séances de suite). `canLoad` : matériel noté sans rien pour charger → aucune
  cible en kilos ; de retour, la charge d'avant (`loadedTarget`).
- **Hausses en attente** (`decisions.js`) : une seule par exercice (`closeRaises`), retirée quand l'exercice n'est plus
  au programme ou que l'élève a cessé de s'entraîner (`pruneRaises`, à la synchronisation), appliquée quand le coach
  repasse en automatique (`applyOpenRaises`). Un accord annulé se dit à l'élève (`undoNotice`).

### Reprise après une coupure (`reprise.js`, règle `rules.reprise` : `douceur` (défaut) ou `meme`)
Deux semaines ou plus sans séance d'entraînement (une séance légère n'en est pas une) : charges −10 % (−20 % dès quatre
semaines, −30 % dès huit), séances de la première semaine prudentes (`plan.reprise`, `plan.modeBy = 'reprise'`,
`log.reprise`), puis remontée à mi-chemin à chaque fois (`climbKg`). Un exercice remplacé deux semaines suit la même règle
(`breakFor`). Une charge choisie par le coach pendant la coupure passe telle quelle (`choiceKnown`).

### Le programme dans le temps
- **Pause du suivi** : le programme attend (`progressOf` : jours de pause gelés, `paused`, `open`), le cycle suivant aussi
  (`client.nextProgram.wait` : jours de suivi qui restaient avant lui ; le jour revient à la reprise). Son abonnement : voir « Argent ».
- **Durée changée** : le cycle suivant suit la fin du cycle en cours (`followEnd`), et le fil le dit.
- **Jours changés** : le passé se juge avec les jours d'alors (`program.rhythms`, `scheduleAt`).
- **Séance faite un autre jour de la semaine** : elle compte pour celle qui manquait (`madeUp`, `movedTo`), jamais
  « pas faite » à côté de « 3 séances sur 3 ».
- **Programme changé pendant une séance** : la séance en cours garde son contenu (`log.session`, `keepOpen`).
- **Règle « séance manquée » changée** : elle vaut pour la suite (`overridesFrom`) ; ce qui a été annoncé reste vrai.
- **Fuseau** : un élève invité par lien, ou seul, vit à l'heure de son téléphone (`inviteWorld(inv, now, tz)`,
  `followPhone`).
- **Continuer sans son coach** (`soloWorldFrom`) : hausses refusées, seuil de douleur et règle des séances manquées
  gardés ; plus rien n'attend un accord.
