# src/ai — API publique côté app (contrat)

Tout est `// @ts-check` + JSDoc. Aucune fonction de `src/ai/` ne lève d'erreur : elles renvoient toujours une valeur.
Le relais serveur (`relay/coachpro-ai/`) fixe modèle, consignes et schémas ; l'app n'envoie que des données.

## 1. `relay.js` — appeler l'IA

```js
import { callAI, aiAvailable, resetAIAvailability, ERROR_MESSAGES, AI_LIMITS } from "../ai/relay.js";
// aussi : AI_FNS, AI_TIMEOUTS ({ import:120000, other:30000 }), SLOW_MESSAGE, ABORT_MESSAGE

const ac = new AbortController();                     // bouton « Annuler » → ac.abort()
const r = await callAI("dictee", { text, ctx }, { signal: ac.signal /*, timeoutMs */ });
if (r.ok && r.result.danger) showStopScreen(r.result.kind);        // TOUJOURS tester danger en premier
else if (r.ok) useResult(r.result);
else if (r.error.aborted) {/* annulé par l'utilisateur : ne rien afficher */}
else { toast(r.error.message); useFallback(); }      // message français, à afficher tel quel (texte)
```

- `callAI(fn, input, opts?) → Promise<AIResult>` ; ne rejette jamais.
  `fn` : `'import' | 'dictee' | 'question' | 'brouillon' | 'resume_bilan'` ; `opts` : `{ signal?: AbortSignal, timeoutMs?: number }`.
  Délai par défaut : **150 s pour `import`, 30 s pour les autres** (le relais abandonne avant : 140 s et 27 s).
- `AIResult` = `{ ok:true, result }` | `{ ok:false, error:{ code, message, aborted?:true } }` (typé `{ ok:boolean, result?, error? }`
  pour rester lisible sans narrowing strict). Les tailles sont contrôlées avant l'envoi (mêmes limites et messages que
  le relais) ; le résultat est vérifié selon `fn` (forme inattendue → `upstream`).
- **Signal grave** : pour TOUTE fn, `result` peut valoir `{ danger:true, kind }` (détecté localement avant tout réseau,
  ou par le relais). Élève → écran d'arrêt (`stopScreenFor(kind)`). Coach (`brouillon`, `resume_bilan`) → pas de
  brouillon ; afficher `COACH_DANGER_NOTE` (safety.js).
- `result` selon `fn` :

| fn | input | result |
|---|---|---|
| `dictee` | `{ text ≤ 2000 car., ctx: DicteeCtx }` | `{ actions: Action[] (brutes → `validateActions`), reply: string }` |
| `question` | `{ text ≤ 1500 car., ctx: QuestionCtx }` | `{ reply: string, toCoach: boolean }` |
| `brouillon` | `{ intent: 'repondre'\|'relancer'\|'feliciter'\|'bilan', ctx: BrouillonCtx }` | `{ text: string }` (≤ 60 mots, 70 pour un bilan) |
| `resume_bilan` | `{ metrics: CheckinMetrics, answers: Checkin["answers"], firstName }` | `{ text: string }` (3 phrases) |
| `import` | `{ kind:'pdf'\|'image'\|'texte', data, mediaType?, name? }` | `{ program: Program, lines: string[], unmapped: string[] }` |

  `import` : `data` = base64 **sans** préfixe `data:` (pdf ≤ 8 Mo, image ≤ 5 Mo après décodage : réduire les photos
  à ~2000 px en JPEG) ou texte brut (≤ 40 000 car.). `mediaType` : `application/pdf`, `image/jpeg|png|gif|webp`.
  Le `program` (ids `prg-imp-…`, `source:{kind:'import', title, lines}`, `version:1`) n'est pas relié à la
  bibliothèque : passer par `repairProgram(program, { linkExercises:true })` (src/domain/program.js) avant d'enregistrer.
- Codes d'erreur et message par défaut (`ERROR_MESSAGES[code]` ; le relais peut envoyer un message plus précis) :

| code | message par défaut | conduite |
|---|---|---|
| `offline` | Pas de connexion. L'IA reviendra quand tu seras en ligne. (Réseau présent mais relais injoignable : « L'assistant n'est pas joignable pour l'instant. », `UNREACHABLE_MESSAGE`.) | repli local |
| `not_configured` | L'assistant IA n'est pas disponible pour le moment. | repli local ; `aiAvailable()` reste faux 10 min |
| `rate_limited` | Beaucoup de demandes d'un coup. Réessaie dans quelques minutes. | repli local |
| `too_large` | C'est trop long pour l'IA. Raccourcis le texte ou choisis un fichier plus léger. | laisser corriger |
| `refused` | L'IA n'a pas pu répondre à cette demande. Reformule-la ou fais-le à la main. | saisie manuelle |
| `upstream` | L'IA n'a pas répondu correctement. Réessaie dans un instant. (délai dépassé : « L'IA met trop de temps à répondre. Réessaie dans un instant. » ; annulation : `aborted:true`, « Demande annulée. ») | repli local |
| `bad_request` | Demande incomplète. Mets l'app à jour ou réessaie. | journaliser |

- `aiAvailable(now?) → boolean` : faux si `FLAGS.ai` est faux, hors ligne, ou `not_configured` reçu il y a < 10 min
  (pendant ces 10 min, `callAI` répond `not_configured` sans appel réseau).
  `resetAIAvailability()` efface ce souvenir. `AI_LIMITS` : tailles maximales (pour les compteurs de l'interface).

## 2. Contextes à envoyer (et ce qu'il ne faut JAMAIS envoyer)

```js
/** DicteeCtx */  { firstName, coachFirstName, level /* 'essentiel'|'complet'|'expert' */, date /* 'YYYY-MM-DD' de l'élève */,
  session /* séance prévue aujourd'hui, ou absent */: { name, items: [{ id /* Item.id */, name, exerciseId?, sets?, reps?:[min,max], kg? }] },
  habits: [{ id /* clé de Day.habits */, label }], zones: ZONE_IDS /* src/domain/zones.js */ }
/** QuestionCtx */ { firstName, coachFirstName, level, goal /* client.goal.label */,
  planToday /* « Haut du corps : développé couché 4 × 8, rowing 3 × 10 » ou « Repos » */,
  recent /* string[] ≤ 10 faits courts des 7 derniers jours : « mardi : séance faite, effort 7/10 » */,
  fiche? /* ≤ 880 car. : la réponse toute prête la plus proche (`sheetFor`), pour les noms d'écrans et de boutons ; absente dès qu'elle
            touche à la santé, à un poids ou à une cible, ou qu'une raison de prudence la colore */ }
/** BrouillonCtx */ { coachFirstName, clientFirstName, facts /* string[] ≤ 12, ≤ 200 car. : « record au squat : 80 kg » */,
  lastMessages /* les 8 derniers au plus : [{ from:'coach'|'eleve', text }] */ }
```

JAMAIS : nom de famille, e-mail, téléphone, adresse, âge ou année de naissance, questionnaire santé, cycle, photos
(hors document importé), notes privées du coach, forfait/prix/paiements, code d'invitation, identifiants d'élèves,
monde entier (`World`), ni rien que l'élève ne partage pas avec le coach (`Consent`) pour les fonctions côté coach.
Le relais ne stocke ni ne journalise aucun contenu ; le traitement par le modèle a lieu hors UE (Anthropic).

## 3. `safety.js`

- `readSigns(text) → Sign | null` (le plus sérieux) : **la seule lecture des signes** (cœur, poitrine, souffle, malaise, tête qui tourne, vomissements,
  connaissance, idées noires), la même dans le relais (`relay/coachpro-ai/safety.ts` : mêmes tournures, mêmes règles, mêmes phrases
  de test, `tests/ai/health-corpus.js`). `Sign` : `{ level: 'grave'|'malaise'|'doute', kind, about: 'moi'|'proche'|'si', past?,
  before?, grief?, effort?, mother?, accident? }` ; `past` : c'est fini ; `before` : raconté après coup (« hier soir ») ; `si` : une crainte ou
  une question ; `accident` (`Mishap`) : chute sans pouvoir se relever, sang qui ne s'arrête pas, os, allergie, coup de chaleur, étouffement
  (règles « a- » : le mot ne suffit jamais, `accident()` demande ce qui le rend grave).
- `detectDanger(text) → { kind:'coeur'|'malaise'|'respiration'|'idees_noires'|'autre' } | null` ; `detectDangerIn(texts[])` : seulement les
  signes graves, pour décider **avant tout appel à l'IA**. Jamais suffisant pour un écran : « j'ai la tête qui tourne » n'est pas un
  signe grave, et a pourtant sa conduite. Un écran où l'élève écrit appelle `healthRead` (§3 bis).
- `stopScreenFor(kind) → { title, lead, line, steps: string[], numbers: [{ number, label, href }], footer }`
  Danger physique (`coeur`, `malaise`, `respiration`, `autre`) : « Arrête-toi maintenant », boutons 15, 112, SMS 114.
  Un accident grave a son écran, avec le geste (« Ne bouge pas », « Appuie fort ») : `STOP_SCREEN.accident`, choisi par `kind`.
  `idees_noires` : écran dédié (« Tu n'as pas à garder ça pour toi », aucune mention de séance), boutons 3114 (principal),
  15, 112, SMS 114. `STOP_SCREEN` : le contenu brut (`STOP_SCREEN.distress` pour les idées noires). Texte fixe, jamais IA.
- `COACH_DANGER_NOTE` : phrase à montrer au coach quand `brouillon`/`resume_bilan` renvoie `danger`.
- `FORBIDDEN_WORDS`, `checkVocabulary(text) → { ok:boolean, found:string[] }` (« À traiter », « sois patient »,
  « traitement des données » autorisés).
- `freeTexts(fn, input) → string[]` : les textes contrôlés avant appel (utilisé par `callAI`).

## 3 bis. `health-read.js` — ce qu'un texte dit de la santé

**Un seul lecteur**, appelé partout où l'élève écrit ou dicte (fil, dictée, assistant, fin de séance, « Arrêter là », bilan, notes de
douleur, repas, message tout prêt) et par le moteur (`said.js`) pour les réponses du coach (ELV-02, ELV-03). Léger et pur.
- `healthRead(text) → { kind, … } | null` : `danger` (`danger`, `past?`, `before?` : écran d'arrêt et alerte) · `alerte` (`malaise`, `past?` :
  la conduite, « Prévenir {coach} ») · `proche` (« C'est de toi que tu parles ? », `grief?`) · `si` (une crainte, une question ; `effort?` :
  « c'est normal d'être essoufflée au cardio ? ») · `gene` (`zone`) · `peur`. Le plus sérieux gagne.
- `careSaid(read) → { title, text, tone, call, tell } | null` : la conduite, **textes fixes, jamais l'IA** ; au passé quand c'est passé.
- `isAlarm` (un signe, pour soi) · `mustCare` (tout sauf une gêne ou une peur : ni « bien joué », ni « c'est normal ») · `worstOf(texts)` ·
  `signOf(kind, text)` (« mon cœur s'est emballé » : `rythme`, pas `coeur`) · `painIn` · `MALAISE_DO`, `DOUBT_DO`…
- À l'écran : `views/student/health-said.js` (`HealthSaid`, `useFieldSaid`, `SessionSaid`, `SaidToday`). Un nouveau champ libre : une de ces
  pièces, jamais une liste de mots à lui (`tests/views/mots-v7.test.js` le vérifie).
- Une tournure mal lue : l'ajouter au corpus (`tests/ai/health-corpus.js`), corriger `safety.js`, reporter dans `safety.ts`. Les phrases qui ne
  doivent RIEN déclencher (« ça me serre le cœur de partir ») comptent autant que les autres.
- **Comme on parle, comme on tape.** `readSigns` lit sans les « euh », « du coup », mots dits deux fois (`hums`, `unhum`), et remet d'aplomb un mot
  à une faute près (`respell` : lettre oubliée, en trop, changée, deux inversées). `KEY_WORDS` : les mots dont dépend une lecture, ceux qui alertent
  ET ceux qui rassurent (« ma brassière me serre la poitrine ») ; `REAL_WORDS` : les vrais mots voisins, jamais corrigés (« courir », « flemme »).
  Une faute vers une touche voisine compte moins qu'une autre ; à égalité avec un vrai mot, rien n'est corrigé, sauf si la première lecture n'a rien
  trouvé. `tidy(text)` rend le texte nettoyé aux autres lecteurs (`health-read`, `low-read`, `pregnancy-read`, l'assistant). Un nouveau signe : ajouter
  ses mots à `KEY_WORDS` ; un vrai mot pris pour lui : l'ajouter à `REAL_WORDS`. `tests/ai/tolerant-read.test.js` fait plus de 18 000 fautes et mesure
  ce qui se perd (moins de 5 %) et ce qui s'invente.
- **Sans apostrophe** (« jen peux plus », « ça moppresse », « il minterdit de sortir ») : `elide(t)` la remet avant toute lecture (`ELIDED`, une
  liste de débuts de mots, jamais une règle générale : « jarret », « laide » et « José » restent entiers), et `apostrophes(texte)` la remet dans un
  texte montré à l'écran. Branché dans `readSigns`, `tidy`, `plainText`, `violenceRead`, `plain` (moteur), `askText`, `localDictee`.
- **Un ventre dur** ne renvoie à la maternité que si une grossesse est dite ou connue ; sinon, la conduite du ventre (`BELLY_DO`).
- Une tournure figurée (`IDIOMS`) efface ses mots avant la lecture : elle ne doit jamais taire un vrai signe. « Ça me serre le cœur quand je
  pense à lui » (`FELT`) n'est pas « … quand je respire », « …, à gauche » (`BODILY`) ; « séance poitrine » n'est pas « la poitrine me serre »
  (`NO_HURT`). À chaque ajout, essayer aussi les vraies phrases qui lui ressemblent.

### Violences et moments délicats

- `violence-read.js` : `violenceRead(text) → { now?, other?, home?, sport?, you? } | null`. Lu avant toute gêne ; `careSaid` rend les numéros
  (`numbers` : 3919, 116 006, 119 ou 17 selon l'âge et le sexe), **jamais** une alerte au coach ni un envoi à l'IA (`callAI` refuse sans réseau,
  `KEPT_MESSAGE`). Le téléphone peut être lu par quelqu'un d'autre : rien sur l'accueil, et l'échange s'efface.
- `heavy-read.js` : `heavyRead(text)` → `manger`, `absentes`, `douloureuses`, `alcool`, `corps`, `grossir`, `arreter`, `trop`, `perdue` ou null. Le même
  lecteur pour l'assistant (`heavy-answers.js`) et le coach (`engine/heavy-replies.js`). `meanwhile(text)` : ce qui aide en attendant la réponse du
  coach, sous le message ou le bilan envoyé ; `meanwhileCall(text)` : le numéro qu'il cite, à toucher (`HeavySaid`, `views/student/health-said.js`).
- Un numéro d'aide cité dans une réponse se touche toujours : `callIn(text)` le trouve, `helpLink(n)` en fait un bouton. Un nouveau numéro s'ajoute à
  `CALLS` et `CITED` (`health-read.js`). Le 15, le 17 et le 114 ont leur écran.
- Exemples, à compléter avant de toucher un motif : `tests/ai/hard-moments-corpus.js` (autant de phrases qui ne doivent RIEN déclencher).

### Accidents

- `accident-read.js` : `accidentIn(texte lu) → { id, before?, harm? } | null` : `tete`, `crane`, `nez`, `coupe`, `ecrase`, `os`, `oeil`, `cou`, `barre`,
  `brulure`, `allergie`, `hypo`, `chaleur`, `panique`, `chute`, `boule`. Ce qui n'attend pas (15) est lu avant, par `safety.js` ; ici, tout le reste.
  Une vieille histoire, quelqu'un d'autre, une crainte ou une image (« tomber amoureuse », « tu m'as tapé dans l'œil ») : null.
- `accidentText(hit)` : le geste, au présent (`now`) ou après coup (`after`), et ce qui doit faire appeler le 15. `ACCIDENT_SESSION` : « je peux
  faire ma séance ? ». `TELL_COACH` : ceux où le coach est prévenu ; pas pour une petite coupure ni un orteil écrasé (une alerte arrête les séances).
- `healthRead` rend alors `{ kind: 'alerte'|'gene', accident, … }` : une seule conduite partout (`careSaid`), et la réponse prête du coach pose la
  bonne question (`engine/accident-replies.js`).
- Écrits à partir de consignes publiques de premiers secours et de santé, relus à plusieurs sources, **sans validation par un professionnel de
  santé** : à faire relire. Un geste sans source n'est pas donné (« rouler la barre »).
- Exemples : `tests/ai/accident-read.test.js` (dits, à ne pas lire, craintes, moments).

## 4. `actions.js` — actions de dictée

- `validateActions(raw, ctx: DicteeCtx) → { ok: Action[], rejected: { raw, why }[] }` : bornes strictes (répétitions
  1–200, kg 0–500, s 1–7200, m 1–100 000, séries 1–20, RIR 0–10, effort 1–10, sommeil 0–16 h, douleur 0–10 et zone
  connue, poids 25–350 kg, tours dans les bornes de `domain/measures.js` (« 34 », sans doute en pouces : gardé dans `said`,
  l'aperçu le demande), kcal 0–5000, protéines 0–400 g, habitude connue), textes tronqués, types inconnus rejetés, 30 actions au plus (`ACTION_BOUNDS`, `MAX_ACTIONS`). Niveau `essentiel` : kcal, protéines et RIR retirés.
- `Action` validée :
  `{type:'serie', itemId?, exerciseId?, exercise, sets?, reps?, kg?, sec?, m?, feel?:'facile'|'correct'|'dur', rir?}` ·
  `{type:'seance_faite', rpe?, note?}` · `{type:'forme', sleep?:1|2|3, energy?:1|2|3, sleepH?, pain?:{zone, score, note?}}` ·
  `{type:'repas', label, kcal?, protein?}` · `{type:'poids', kg}` · `{type:'mesure', zone:'taille'|'hanches'|'poitrine'|'cuisse'|'bras', cm, said?}` ·
  `{type:'habitude', id, done}` · `{type:'note_coach', text}`.
- `describeAction(action, ctx?) → string` : reçu (« Squat : 4 × 8 à 60 kg », « Forme : bien dormi, énergie moyenne »,
  « Repas : bol de riz poulet · 650 kcal », « Poids : 72,5 kg »).
- L'application au monde n'est PAS dans `src/ai/` (à écrire par l'intégration). Recommandé : une commande du
  moteur par action, `const now = Date.now(); const token = store.update(describeAction(a, ctx), w => E.run(w, name, args, now))`,
  puis toast « reçu + Annuler » → `store.revert(token)`. Correspondance (src/engine/README.md §3) :
  `serie` avec `itemId` → `logSets` (`sets` fois la même série, défaut 1 : `{itemId, exerciseId, reps, kg, sec, m, feel, rir}`),
  sans `itemId` (exercice hors séance) → à décider par l'intégration (ex. `note_coach`) ;
  `seance_faite` → `finishSession {rpe, note}` ; `forme` → `saveReadiness` (compléter `sleep`/`energy` absents avec
  la saisie du jour, sinon 2) ou `reportPain {zone, score}` si seule une douleur est dite ; `repas` → `logMeal {label,
  kcal, protein, by:'ia'}` ; `poids` → `logWeight {kg}` ; `mesure` → `logMeasures {values}` ; `habitude` → `setHabit {habit: id, done}` ;
  `note_coach` → `sendMessage {from:'eleve', kind:'texte', text, toCoach:true, ai:true}`.

## 5. `fallback.js` — replis locaux (libellé honnête à afficher)

| fonction | retour | libellé |
|---|---|---|
| `readPains(splitText(t))` (`pains.js`) | `{start, end, items:[{zone, score?, start, end, gone?}]}[]` : toutes les zones d'une phrase de douleur, avec leur note (« au genou et au dos 6 sur 10 » : la même pour les deux) ; une seule lecture pour `localDictee` et `painsToRate` | — |
| `healthRead(text)` | réexporté de `health-read.js` (§3 bis) | — |
| `localDictee(text, ctx: DicteeCtx)` | `{ actions (déjà validées), rejected?: { raw, why, hint? }[], reply, label, danger?:true, kind? }` (`rejected` : refusées par `validateActions`, « Squat barre : aucune répétition, durée ou distance », puis chaque morceau resté sans place, tel que dit, `{ raw: { text }, why: "texte non reconnu" }` : à montrer comme « pas compris », et une réponse « une partie n'a pas été comprise » a toujours de quoi le montrer ; avec `hint: { kind, … }` (`hints.js`), la phrase est comprise mais ne se note pas ici : une carte « voici quoi faire », jamais « pas compris » ; une série sans aucun chiffre est une question, « combien ? », `lacksCount`) ; `pain.note` : les mots de l'élève sur la douleur, côté et circonstances compris) | « analyse locale » |
| `autoSummary(metrics, answers, firstName)` | `{ text, label }` (3 phrases déterministes) | « résumé automatique » |
| `templateDraft(intent, ctx: BrouillonCtx, variant?)` | `{ text, label }` | « modèle » |
| `sampleImport(now?)` | `{ program, lines, unmapped, label }` (programme d'exemple réaliste) | « exemple » |
| `localAnswer(text, ctx: AnswerCtx)` | `{ reply, toCoach, label, known?:true, generic?:true, pain?:{ zone:string\|null }, alert?:'malaise'|'autre', how?:string, danger?:true, kind? }` (`known` : vraie réponse, calculée sur le téléphone ; `generic` : excuse, la question n'est pas comprise ; `pain` : proposer de noter la gêne (forme du jour, « J'ai mal »), zone si elle est dite ; `alert:'malaise'` : un mot d'alerte (tête qui tourne, nausée, vision trouble, cœur, souffle…), sa conduite fixe (`careSaid`), proposer de prévenir le coach, jamais automatiquement ; `how` : l'exercice demandé (« c'est quoi un hip thrust ? »), sa fiche « Comment faire ? » s'ouvre d'un toucher ; `danger` : écran d'arrêt, avant tout le reste. `toCoach:true` veut dire « proposer de transmettre » : l'élève transmet d'un geste, jamais automatiquement ; sans prénom de coach, mode solo : `toCoach:false`, rien n'est proposé) | « réponse automatique » |

`AnswerCtx` = `QuestionCtx` + champs lus sur le téléphone seulement (jamais envoyés à l'IA), tous facultatifs : `plan: { kind, name, items: [{ name, exerciseId, restSec, alternatives /* ids prévus par le coach */ }] }` (séance du jour, ex. `E.todayFor`), `missed: 'decaler'|'sauter'|'rattraper_weekend'` (règle de séance ratée), `schedule: 'fixe'|'souple'` (rythme du programme), `equipment: string[]` (matériel de l'élève). Sans eux, les réponses restent justes mais générales. Questions reconnues : remplacer ou retirer un exercice, repos entre les séries, séance ratée, gêne ou douleur, malaise à l'effort.

Étiquettes IA à l'écran : « Rédigé par l'IA » / « Brouillon IA » ; côté élève « l'assistant de {prénom du coach} »,
côté coach « ton copilote » ; jamais « coach ».

`localDictee` reconnaît, sans réseau : séries (« squat 4x8 à 60 », « 3 séries de 12 pompes », « gainage 3 fois 45
secondes », « 20 minutes de vélo », « course 5 km », « j'ai couru 5 km en 30 minutes », « footing de 40 min », « 8 km en courant », ressenti « facile », RIR et « RPE 8 » lu comme 2 répétitions en réserve ; la dictée coupée par le téléphone, « Squat, 80 kilos. 3 séries de 8. », est recollée), séance terminée (« séance finie, effort
7 »), pesée (`weigh-read.js` : « pesée 72,5 », « 84 kilos 5 », « je suis à 68 »), sommeil et énergie (`nights.js` : « mal dormi, crevé », « 5 h et demie », « couché à 23h30, levé à 7h »), douleur notée sur 10 avec une
zone connue (« mal au genou 6/10 » ; sans note : message au coach), repas (`parseMeal`, seulement s'il est sûr),
habitudes du contexte (`habit-read.js` : « 9000 pas » coche « 8 000 pas », pas « 5000 pas » ; « oublié les étirements »), un sport hors bibliothèque sous son nom (`sports.js` : « 1 h de yoga »), message au coach (« dis à mon coach que… »).
Avant tout, `tidy.js` enlève ce qui ne dit rien (« Salut Léa, », « euh », « du coup », « note : », puces, emojis, point final) sans perdre
la place de chaque caractère : la même phrase, ponctuée ou non, donne la même chose (`dictee-corpus.test.js`, 20 variantes). Puis
`spoken.js` (nombres en lettres), `ladder-read.js` (« 10, 8, 6 à 60 », « 20 à 30 minutes » → 20, « 80 3x8 », « 45 secondes de chaque côté »),
`run-on.js` (une dictée sans virgule coupée là où autre chose commence) et `tape-read.js` (mensurations : « tour de taille 82 » ; jamais une
hauteur, une taille de vêtement, une perte ni un but). « Ajouté 2 kg » n'est jamais la charge. Un aliment n'est jamais pris pour un exercice (« une pomme » n'est pas « Pompes »). Prudence :
rien d'inventé, négations respectées (« aucune douleur »), le reste est signalé (« une partie n'a pas été comprise »).
Consignes du modèle en clair : `src/ai/prompts-doc.md`.

## 6. Questions de l'élève : les réponses toutes prêtes

`localAnswer` répond sur le téléphone à environ 450 sujets et 150 mots du sport, sans réseau et sans dépenser d'IA. Une réponse à côté
est pire que pas de réponse : dans le doute, l'IA d'abord ; sans IA, la réponse la plus proche, et l'app dit qu'elle n'est pas sûre.

| fichier | rôle |
|---|---|
| `faq-read.js` | la lecture : `plainAsk` (minuscules, style SMS, prénom du coach → « coach »), `TOPICS` (`[id, motif, sauf?]`), `topicsOf` (une question par phrase, deux sujets au plus) |
| `faq.js` | les textes (`SAY[id](a)`, `a` = qui demande : coach ou solo, grossesse, prudence, séance du jour…) et `faqAnswer` |
| `faq-more.js`, `faq-fears.js` | la suite des sujets, motif et texte ensemble (`More`) ; `faq-fears.js` : les peurs d'une débutante, lues en premier |
| `faq-kit.js` | petits outils communs (`any`, `say`, `tel`, `tell`) |
| `faq-words.js`, `faq-with.js` | le garde-fou : les mots qu'un sujet connaît. `faq-with.js` est écrit par `node tools/faq-with.mjs` : à relancer après tout changement d'exemple, de motif ou de texte (un test le vérifie) |
| `coach-know.js` | les mêmes réponses, dites par le coach dans une réponse prête du fil (`COACH_KNOWS` : la liste des sujets permis) ; chargé à part, jamais par le moteur |
| `define.js`, `../domain/sport-words.js` | « c'est quoi un superset ? » : le dictionnaire, le même que la feuille « Les mots du sport » |

Ordre dans `localAnswer` : signe grave (écran d'arrêt) → conduites fixes de santé (`health-read.js`) et violences → grossesse → moments délicats
(`heavy-answers.js`) → douleur (avant une peur dite
à côté) → un mot du sport → un nom d'exercice → les sujets urgents (`EARLY`) → les autres → sinon `generic`.

Ce que la réponse porte, en plus de `reply` :
- `quick` : sûre et courte, elle s'affiche tout de suite, sans appeler l'IA (« Demander à l'IA » reste à un toucher ; la même question
  reposée part à l'IA) ;
- `unsure` : un mot de la phrase est inconnu du sujet. L'IA passe devant ; sans elle, la réponse est précédée de « je ne suis pas sûr de bien
  te lire » ;
- `go` : l'écran où le faire (`PLACES`, `views/student/assistant-ctx.js` ; chaque bouton est testé, `tests/views/assistant-places.test.js`) ;
- `next` : les questions à toucher ensuite (chacune doit avoir sa réponse) ;
- `care`, `health` : jamais remplacée par l'IA ; `toCoach` : « Transmettre à {coach} » ; `why` : pourquoi la séance a changé aujourd'hui.
- `sheetFor` choisit ce qu'on montre à l'IA quand elle prend la suite (`fiche` : la réponse de l'app sur ce sujet, jamais un poids ni une donnée
  de santé).

Écrire un sujet : ses exemples dans `tests/ai/faq-corpus*.js`, puis le motif, puis le texte. Règles, contrôlées par `tests/ai/faq.test.js` :
tutoiement, aucun genre supposé, aucun chiffre de calories en dehors de la cible affichée, aucun avis médical, jamais « c'est normal » pour une
peur du corps, jamais une invitation à se peser pour une personne à ménager (`CAREFUL`), un bouton seulement vers un écran qui existe.
