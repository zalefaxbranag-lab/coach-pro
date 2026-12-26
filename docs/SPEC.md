# Élan V1 — spécification de construction

Nom de travail : **Élan** (constante `APP_NAME` dans `src/config.js`, à changer en une ligne).
Cible : coachs sportifs indépendants (France) et leurs élèves. Une seule app, deux espaces.
Sources : revue de Fable 5.2 (`/home/user/revue_fable/Revue du plan V1 par Fable.md`), 5 notes de recherche
(`/home/user/research_notes/Marché des applis de coaching sportif/`), plan du fondateur.

## 0. Ce qu'est la V1 (et ce qu'elle n'est pas)

La V1 est ce que le fondateur montre aux coachs pour recueillir leurs retours. Elle doit les faire dire « c'est ça que je veux ».

1. **Monde de démo complet, sans compte et sans serveur** (sauf le relais d'IA) : un coach fictif (personnalisable à son
   nom et sa couleur en 10 s), 18 élèves fictifs, 12 semaines d'historique **produites par le vrai moteur**, dates
   relatives à aujourd'hui, scénario « en direct » rejouable. Tout marche hors ligne.
2. **Espace coach** complet sur téléphone ET ordinateur (pas de « va sur ordinateur »).
3. **App élève** complète, 3 niveaux de suivi, voix, séance guidée, santé, cycle privé, confidentialité.
4. **Mode présentation** (écran ≥ 1100 px) : espace coach à gauche, téléphone de l'élève à droite, même état : une
   série faite à droite apparaît à gauche instantanément.
5. **Mode solo réel** : un élève sans coach utilise l'app pour de vrai, données sur son téléphone (P1).
6. **IA réelle** via un relais serveur sans état (import de programme, dictée, brouillons, résumés), étiquetée partout,
   avec replis hors ligne honnêtes.

Hors V1 (V1.1/V2, après les retours) : vrais comptes, synchronisation chiffrée de bout en bout entre appareils,
invitations réelles, notifications, passkeys, encaissement et factures, vidéos hébergées, montres, mineurs.
L'architecture de la V1 doit les rendre faciles (moteur pur, données par élève, aucune hypothèse « un seul appareil »).

## 1. Règles non négociables

- **Zéro perte de donnée, zéro plantage, zéro écran blanc.** Toute vue est dans une barrière d'erreur qui affiche
  « Un souci sur cet écran » + « Revenir » et journalise localement. Une donnée abîmée n'efface jamais le reste.
- **Isolement total de l'app perso du fondateur** (même origine `zalefaxbranag-lab.github.io`) :
  `localStorage` uniquement avec le préfixe `elan1.` ; IndexedDB uniquement `elan1-*` ; caches du service worker
  uniquement `elan1-*` (ne JAMAIS supprimer un cache qui ne commence pas par `elan1-`) ; le service worker doit survivre
  à la suppression de ses caches par un autre service worker (repli réseau + re-cache).
- **Aucun HTML construit par chaînes.** Rendu Preact + htm uniquement (échappement par défaut). Interdits :
  `innerHTML`, `dangerouslySetInnerHTML`, `eval`, `new Function`, `document.write`, gestionnaires en attribut texte.
- **Tout texte venu d'ailleurs est hostile** (noms, notes, messages, lignes de PDF, réponses d'IA) : affiché comme texte.
- **Aucune ressource tierce** (polices, icônes, scripts vendorisés). CSP stricte en balise meta.
- **Pas de médical.** Vocabulaire interdit dans l'interface : traiter, soigner, guérir, rééducation, diagnostic,
  thérapie, patient, ordonnance, prescription médicale. On dit : « zone à ménager », « confort », « parles-en à un
  professionnel de santé ». Aucune prédiction d'ovulation ni de fertilité.
- **Sécurité physique** : signaux graves (douleur thoracique, malaise, essoufflement anormal, perte de connaissance,
  idées noires) → écran d'arrêt fixe avec 15 et 112, jamais une réponse d'IA.
- **IA étiquetée** (« Rédigé par l'IA », « Brouillon IA ») ; un brouillon validé par le coach devient un message du coach.
- **L'IA ne s'appelle pas « coach »** : côté élève « l'assistant de {prénom du coach} », côté coach « ton copilote ».
- **Démo = données fictives**, bandeau discret « Démo — données fictives » toujours visible en mode démo.
- **Le coach garde la main** : trois familles d'adaptation. Logistique (séance décalée, exercice remplacé par
  l'alternative choisie par le coach) = automatique ; progression = selon la règle du coach ;
  stratégie (calories, semaine allégée, volume) = proposée, attend l'accord du coach. Tout est annulable et expliqué,
  sauf une adaptation de sécurité (exercice remplacé pour une zone à ménager ou une douleur) : elle ne saute jamais
  d'un toucher, on la lève en changeant le profil santé ou la douleur du jour. Une annulation ne réécrit jamais des
  séries déjà faites.
- **Les portions du jour ne bougent que si l'élève l'a dit** : « je l'ai sauté », « autre chose ». L'app propose alors d'ajuster la
  suite, et rien ne change sans son « D'accord ». Un repas pas noté n'est jamais un repas sauté.
- **Planchers de sécurité** non négociables : jamais de calories sous le métabolisme de base estimé ; alerte si perte
  > 1 % du poids/semaine sur 3 semaines ; pas de hausse de charge le jour d'une douleur sur la zone.
- **Français partout**, tutoiement côté élève et côté coach, phrases courtes, aucun jargon technique.

## 2. Architecture technique

- **Pas d'étape de compilation.** Modules ES natifs servis tels quels (GitHub Pages). Ce qui est testé est ce qui est servi.
- **Preact 10.29.8 + hooks + htm 3.1.1** vendorisés dans `vendor/` (importer via `src/lib/html.js` uniquement).
- `// @ts-check` + JSDoc dans chaque fichier JS ; `tsc --noEmit --allowJs --checkJs` doit passer (types du §3).
- iOS Safari 16.4+ (web app installée), Chrome, Firefox ; mobile d'abord, ordinateur soigné.
- Stockage : IndexedDB `elan1-data` (stores `worlds`, `blobs`, `log`) via `src/lib/idb.js` ; `localStorage` `elan1.*`
  pour de petits réglages seulement.
- État : un « monde » (§3) par espace de noms (`demo`, `solo`) en mémoire, persisté (écriture regroupée 300 ms,
  atomique). **Mises à jour immuables uniquement** via les fonctions de `src/lib/store.js` (§2.2).
- **Première ouverture avec peu de réseau** : l'accueil ne charge que ce qu'il affiche (40 modules, ~115 Ko ; `tests/ui/lazy.test.js` le garde) ;
  les espaces, l'assistant, la dictée, l'import et la feuille « Retrouver mon suivi » sont des morceaux chargés à la demande
  (`lazy("nom", () => import("…"), m => m.X)`, `src/ui/lazy.js`), puis tous derrière, sans qu'on les demande (`warm`). Un écran pas encore
  arrivé montre l'attente ; s'il ne vient pas, il le dit, avec « Réessayer ». `tools/sw-manifest.mjs` écrit la liste des fichiers de
  chaque morceau (`src/ui/chunks.js`), demandés tous ensemble. À la première visite, le service worker ne s'installe qu'après, sans rien
  télécharger deux fois.
- Routage par hash dans l'app principale ; en mode présentation, chaque volet a sa propre navigation (contexte `Nav`).
- Relais IA : fonction Supabase Edge `coachpro-ai` (Deno), sans état, sans base de données (§8).

### 2.1 Arborescence et propriétaires

```
index.html  manifest.webmanifest  sw.js  styles.css  icons/  fonts/  vendor/
src/config.js                 constantes (APP_NAME, VERSION, RELAY_URL, drapeaux)
src/app.js                    démarrage, barrière d'erreur, thème, routes, SW
src/lib/  html.js dates.js rng.js format.js ids.js idb.js store.js nav.js csv.js audio.js haptics.js
src/ui/   components.js icons.js charts.js sheet.js toast.js lazy.js (morceaux) boot-view.js (attente) chunks.js (écrit par l'outil)
src/domain/ exercises.js zones.js program.js templates.js health.js nutrition.js
src/engine/ index.js agenda.js session.js progression.js readiness.js metrics.js checkin.js queue.js decisions.js autopilot.js
src/demo/ personas.js simulate.js live.js
src/ai/   relay.js actions.js fallback.js prompts-doc.md
src/views/shared/ entry.js presentation.js demo-bar.js legal.js kept.js (ce qui est rangé ici, léger) spaces.js (ouvrir un espace)
src/views/coach/  shell.js queue.js clients.js client.js checkin.js autopilot.js programs.js editor.js import.js assign.js activity.js settings.js
src/views/student/ shell.js today.js readiness.js session.js progress.js thread.js assistant.js privacy.js cycle.js health.js weekly.js onboarding.js settings.js
relay/coachpro-ai/index.ts    fonction Edge (Deno)
tests/                        node:test (moteur, simulateur, domaine), deno test (relais), Playwright (vues)
```

### 2.2 API du store (`src/lib/store.js`)

```js
store.ns                        // 'demo' | 'solo'
store.get()                     // World (référence immuable)
store.subscribe(fn) -> unsub
store.update(label, fn)         // fn(world) -> nouveau World (immuable) ; garde le précédent pour annuler
store.undo() / store.canUndo()  // pile de 30 états (partage structurel)
store.flush()                   // force l'écriture
// Assistants immuables (à utiliser dans fn ou directement) :
setClient(w, id, patch|fn) ; setDay(w, clientId, date, fn) ; pushMessage(w, msg) ; upsertProgram(w, p) ;
pushDecision(w, d) ; setDecision(w, id, patch) ; setCardState(w, cardId, patch) ; upsertCheckin(w, c) ; setCoach(w, patch)
// Hooks Preact :
useWorld()                      // re-rend à chaque changement du monde
useNow(intervalMs)              // horloge (démo : réelle)
```

## 3. Modèle de données (types JSDoc dans `src/lib/types.js`)

```js
/** @typedef {'essentiel'|'complet'|'expert'} Level */
/** @typedef {'remise_en_forme'|'perte_de_poids'|'prise_de_muscle'|'force'|'course'|'sante_bien_etre'|'performance'} GoalType */
/** @typedef {{ id:string, firstName:string, lastName:string, brand:{color:string}, word:'élève'|'client'|'athlète',
 *   rules:CoachRules, proCard?:string }} Coach */
/** @typedef {{ missed:'decaler'|'sauter'|'rattraper_weekend', progression:'double'|'lineaire'|'ressenti',
 *   deload:{mode:'toutes'|'signaux'|'jamais', every:number}, painThreshold:number,
 *   assistant:'saisies'|'saisies_questions', autoProgression:boolean }} CoachRules */
/** @typedef {{ id:string, firstName:string, lastName:string, hue:number, birthYear:number, sex:'F'|'M'|'X',
 *   heightCm?:number, format?:'distance'|'presentiel'|'hybride', invite?:{code:string, sentAt:number, joinedAt?:number},
 *   level:Level, goal:{type:GoalType, label:string, targetKg?:number}, since:string, timezone:string,
 *   status:'actif'|'en_pause'|'termine', programId:string, consent:Consent, health:Health,
 *   nutrition?:'macros'|'calories'|'habitudes'|'aucune', targets?:{kcal, protein, carbs?, fat?, by?}, mealPlan?, diet?, trackers?,
 *   ownTrackers? (jamais envoyés au coach), habits?:string[], billing:Billing, notes:Note[],
 *   cycle?:{enabled:boolean, regular:boolean, share:'rien'|'phase'|'ressenti'}, tags:string[], weekly:{day:number} }} Client */
/** @typedef {{ seances:true, forme:boolean, corps:boolean, nutrition:boolean, photos:boolean, cycle:'rien'|'phase'|'ressenti',
 *   grantedAt:number, lastCoachView?:Record<string,number> }} Consent */
/** @typedef {{ answers:Record<string,boolean>, date:string, flagged:boolean, coachAck?:number,
 *   zones:{zone:string, since:string, note?:string}[] }} Health */
/** @typedef {{ formula:'mensuel'|'forfait'|'seance', price:number, sessionsTotal?:number, sessionsUsed?:number,
 *   start:string, nextDue?:string, dueDay?:number, payments:Payment[] }} Billing */
/** @typedef {{ id:string, date:string, amount:number, status:'paye'|'en_attente'|'en_retard', label:string, paidOn?:string }} Payment */
/** @typedef {{ id:string, at:number, text:string }} Note */

/** Programme v4 */
/** @typedef {{ id:string, name:string, goal:GoalType, level:Level|'tous', schedule:Schedule, weeks?:number,
 *   sessions:Session[], notes?:string, source?:{kind:'bibliotheque'|'import'|'manuel', title?:string, lines?:string[]},
 *   version:number, updatedAt:number, templateId?:string, templateVersion?:number, clientId?:string }} Program */
/** @typedef {{mode:'fixe', days:number[]}|{mode:'souple', perWeek:number}} Schedule  // days: 1=lundi … 7=dimanche */
/** @typedef {{ id:string, name:string, focus?:string, minutes?:number, blocks:Block[], notes?:string }} Session */
/** @typedef {{ id:string, type:'series'|'superset'|'circuit'|'emom'|'amrap'|'intervalles'|'mobilite'|'texte',
 *   rounds?:number, minutes?:number, restSec?:number, items:Item[], text?:string, sourceText?:string }} Block */
/** @typedef {{ id:string, exerciseId?:string, name:string, sets?:number, reps?:[number,number], sec?:number, m?:number,
 *   kg?:number, pct?:number, rir?:number, rpe?:number, tempo?:string, restSec?:number, note?:string,
 *   alternatives?:string[], sourceText?:string }} Item */

/** Journal d'un élève, un document par jour (la journée commence à 4 h, fuseau de l'élève) */
/** @typedef {{ date:string, readiness?:Readiness, sessions:SessionLog[], weight?:{kg:number, at:number},
 *   photos?:{id:string, blobId?:string, at:number, pose:'face'|'profil'|'dos'}[], sick?:boolean,
 *   meals?:Meal[], habits?:Record<string,boolean>, cycle?:{flow:'aucun'|'leger'|'moyen'|'abondant', feel?:1|2|3},
 *   steps?:number }} Day */
/** @typedef {{ at:number, sleepH?:number, sleep:1|2|3, energy:1|2|3, pain:{zone:string, score:number}|null }} Readiness */
/** @typedef {{ id:string, sessionId:string, name:string, mode:'normale'|'prudente'|'legere',
 *   status:'en_cours'|'faite'|'abandonnee', startedAt:number, endedAt?:number, sets:SetLog[], rpe?:number,
 *   note?:string, by:'eleve'|'coach', subs:{itemId:string, from:string, to:string, why:string}[] }} SessionLog */
/** @typedef {{ itemId:string, exerciseId?:string, set:number, reps?:number, kg?:number, sec?:number, m?:number,
 *   feel?:'facile'|'correct'|'dur', rir?:number, at:number, pr?:boolean }} SetLog */
/** @typedef {{ id:string, at:number, label:string, kcal?:number, protein?:number, text?:string, by:'eleve'|'ia' }} Meal */

/** Fil de suivi */
/** @typedef {{ id:string, clientId:string, from:'coach'|'eleve'|'app', at:number,
 *   kind:'texte'|'vocal'|'photo'|'evenement'|'reaction', text?:string, blobId?:string, sec?:number,
 *   ref?:{type:'seance'|'serie'|'bilan'|'alerte', id:string, label:string}, ai?:boolean, seenAt?:number,
 *   toCoach?:boolean }} Message */
/** Bilan hebdomadaire */
/** @typedef {{ id:string, clientId:string, week:string, metrics:CheckinMetrics,
 *   answers?:{energy:number, hunger:number, stress:number, sleep:number, win?:string, hard?:string},
 *   summary?:{text:string, by:'ia'|'auto'}, proposals:string[], reply?:{kind:'texte'|'vocal', text?:string,
 *   blobId?:string, sec?:number}, status:'a_valider'|'valide', validatedAt?:number }} Checkin */
/** Décision du moteur (donnée, annulable) */
/** @typedef {{ id:string, clientId:string, at:number, family:'logistique'|'progression'|'strategie', kind:string,
 *   title:string, why:string, rule:string, status:'appliquee'|'proposee'|'approuvee'|'refusee'|'annulee',
 *   data?:any, engine:string }} Decision */
/** Carte de la file « À traiter » (calculée, jamais stockée ; seul son état l'est) */
/** @typedef {{ id:string, clientId:string, type:'securite'|'question'|'bilan'|'decrochage'|'decision'|'bravo'|'activite',
 *   rank:number, title:string, why:string, at:number, actions:{id:string, label:string, primary?:boolean}[], ref?:any }} Card */
/** @typedef {{ v:1, ns:'demo'|'solo', seed?:number, appVersion?:string, createdAt:number, coach:Coach|null, clients:Client[],
 *   programs:Program[], days:Record<string, Record<string, Day>>, messages:Message[], checkins:Checkin[],
 *   decisions:Decision[], cards:Record<string,{done?:number, snoozedUntil?:number}>, me:{clientId:string|null},
 *   live?:{running:boolean, step:number, startedAt:number, speed:number},
 *   assistant?:Record<string, {id, at, q, a?, label?, ai?, toCoach?, sentAt?}[]> }} World  // assistant : privé à l'élève */
```

## 4. Moteur (`src/engine/`, pur)

Aucun accès au DOM, au réseau, à `Date.now()` ni au store : tout arrive en argument (`now`, `tz`). Même entrée → même
sortie. `ENGINE_VERSION = 'e1'`. Exécutable dans Node (tests), le navigateur et le simulateur.

- `agenda(client, program, days, rules, now)` → `{ today: {kind:'seance'|'repos'|'faite', session?, why}, week:[{date,
  kind, sessionId?, status:'faite'|'manquee'|'prevue'|'repos'|'aujourdhui'}], next:{date, sessionId}, lag:number }`.
  Fixe ou souple ; séance manquée selon `rules.missed` ; niveau Essentiel : jamais plus d'une séance de retard, après
  2 ratées propose une « séance courte » de 20 min ; une seule séance par jour.
- `todayPlan(client, program, days, rules, now)` → séance du jour avec prescriptions chiffrées (charges cibles par la
  progression), mode `normale|prudente|legere` + raison (forme + douleur), substitutions (zone douloureuse → alternative
  du coach, sinon retrait), et cibles nutrition du jour (sauf « Sans chiffres »).
- `nextTarget(itemHistory, item, rules)` → `{kg?, reps?, why}` (double progression : toutes les séries en haut de la
  fourchette avec « correct/facile » ou RIR ≥ 1 → +2,5 kg (bas du corps) / +1 kg (haut du corps / haltères) ;
  linéaire ; au ressenti). Jamais de hausse si douleur sur la zone ce jour-là.
- `readinessMode(readiness, rules)` → `{mode, why}` (douleur ≥ seuil sur une zone sollicitée → prudente ;
  sommeil 1 + énergie 1 → légère ; fièvre/malade → repos ; sinon normale).
- `metrics(client, days, from, to)` → assiduité, séances faites/prévues, tonnage, records, moyenne de poids 7 j,
  pente kg/sem, forme moyenne, douleurs.
- `weeklyCheckin(client, program, days, weekStart, rules, now)` → `CheckinMetrics` + propositions (stratégie).
- `queue(world, now)` → `Card[]` triées (rangs du §6.1), raison toujours affichée, plafonnées et regroupées.
- `autopilot(world, from, to)` → résumé « ce que l'app a géré » (décisions logistique/progression appliquées, par type,
  + estimation du temps gagné, libellée « estimation »).
- `dayKey(ts, tz)` : journée qui commence à 4 h (reprendre la logique de v15).

## 5. Monde de démo (`src/demo/`)

- `simulate({seed, now, coachName?, color?})` → `World` complet et cohérent : coach fictif (Léa Martin par défaut,
  remplacé par le prénom/couleur saisis), **18 personas** (`personas.js`), 12 semaines vécues jour par jour **via le
  moteur** (agenda, séances avec séries réalistes et progression bruitée, forme, douleurs, poids, repas pour complet/
  expert, messages, bilans, décisions, paiements). Générateur pseudo-aléatoire à graine fixe (`rng.js`). Rapide
  (< 400 ms sur iPhone).
- Personas obligatoires : Julie (34, complet, live), débutante de 52 ans en reprise (essentiel), pratiquant en sèche
  (expert), coureuse qui ajoute du renfo, celui qui décroche (3 j sans saisie), celle qui a mal au genou, forfait qui
  expire, paiement en retard, record battu hier, question sans réponse, nouvelle élève avec « oui » au questionnaire,
  cycle partagé (« ressenti » : le jour, comment elle se sent, et sa séance adaptée), élève présentiel (séances notées par le coach), etc.
- État de démarrage : file « À traiter » de 5 à 8 cartes de types variés, 11 à 13 élèves « Tout roule ».
- `live.js` : scénario en direct de Julie, 10 étapes rejouables (début de séance, une série toutes les 40 s, douleur au
  genou à 2 min → exercice remplacé → carte Sécurité en tête de file, fin de séance, bilan envoyé). Vitesse ×1/×4,
  pause, reprise, réinitialisation. Purement local.

## 6. Espace coach

Navigation mobile en bas : **À traiter · Élèves · Programmes · Activité · Moi**. Ordinateur (≥ 1024 px) : barre
latérale, À traiter en 3 colonnes (file | fiche | contexte).

### 6.1 À traiter (écran d'accueil)
Cartes triées : 1 Sécurité, 2 Question/message sans réponse, 3 Bilan à valider, 4 Décrochage, 5 Décision à approuver,
6 Bravo (record, régularité), 7 Activité (forfait, paiement). Chaque carte : avatar, titre, **pourquoi**, ancienneté,
1 à 3 actions en un geste (répondre texte/vocal avec brouillon IA, remplacer l'exercice, marquer « vu », approuver/
refuser, relancer avec message proposé, féliciter, marquer payé). « Plus tard » → demain. En-tête : « Bonjour Léa ·
4 sujets » + carte « Ce que l'app a géré pour toi cette semaine ». En bas, repliés : « Déjà vus aujourd'hui » (chaque
carte se remet dans la file), « En attente » (sujets déjà vus ou relancés dont la cause dure, avec le jour où leur carte
revient) et « Tout roule (12) » (jamais un élève à relancer, un paiement en retard ni une alerte de santé). File vide :
« Tout est traité. 17 élèves suivent leur plan. »

### 6.2 Élèves et fiche élève
Liste avec recherche, filtres (À voir, Tous, En pause), statut coloré (avec icône, jamais la couleur seule).
Fiche : phrase d'état écrite par le moteur ; Aujourd'hui (séance faite/en cours en direct, forme, poids, repas selon
consentement) ; Semaine (agenda) ; Tendances (charges, poids, assiduité, forme) ; Programme (copie assignée,
modifier) ; Fil (messages, vocal, rattachés) ; Santé (questionnaire, zones) ; Activité (formule, paiements) ; Notes
privées (jamais visibles par l'élève). Les périmètres non partagés affichent « {Prénom} ne partage pas … ».
Bouton « Continuer sur WhatsApp » (lien wa.me sans numéro en démo).

### 6.3 Bilans du lundi
Parcours « Bilans (7) » : un écran par élève (assiduité, charges, poids, forme, douleurs, réponses de l'élève,
3 phrases rédigées par l'IA à partir des chiffres, propositions du moteur avec raisons), réponse en note vocale ou
texte (brouillon IA), « Valider et suivant ». Compteur « 7 bilans · 11 min · ≈ 2 h 40 gagnées (estimation) ».

### 6.4 Programmes
Bibliothèque (modèles intégrés + mes modèles), éditeur (séances → blocs → exercices, tous les types de bloc,
recherche d'exercice FR, alternatives, fourchettes, RIR/RPE, repos, notes ; clavier sur ordinateur), **Importer**
(PDF, photo, texte collé) → IA → relecture côte à côte (lignes d'origine à gauche, structure à droite, ce qui n'est
pas structuré reste en texte, rien d'inventé) → enregistrer comme modèle → **Assigner** à N élèves (copie liée,
version). Modifier un modèle assigné : différence affichée + « Appliquer à ces 12 élèves ? » (réglages propres
conservés, effet à partir de la prochaine séance, reçu côté élève).

### 6.5 Activité
Revenus du mois (encaissés / attendus), élèves actifs, forfaits qui finissent sous 14 jours, paiements en retard,
séances réalisées ; par élève : formule, prix, échéance, séances consommées, paiements marqués à la main.
Export CSV (séparateur `;`, décimales à la virgule, UTF-8 BOM). Pas de facture ni d'encaissement.

### 6.6 Moi (réglages coach)
Profil, couleur de marque (6 préréglages + personnalisée), mot pour ses clients (élève/client/athlète),
« Ma façon de coacher » (5 réglages), seuils d'alerte, carte pro (facultatif), export de toutes les données (JSON),
réinitialiser la démo, thème, mentions.

## 7. App élève

Navigation : **Aujourd'hui · Séances · Progrès · {Prénom du coach} · Moi**. Couleur et initiales du coach.

- **Aujourd'hui** : une action dominante (« Ta séance : Haut du corps · 45 min · Commencer » / « Repos aujourd'hui.
  Prochaine séance jeudi. »), bilan de forme (3 touches : sommeil, énergie, douleur zone+note, + heures de sommeil),
  pesée si demandée, le prochain repas (photo d'un toucher), habitudes, cycle (si activé), reçus des décisions (« Séance
  décalée à jeudi : tu as raté mardi. Annuler »), dernier mot du coach.
- **Séance guidée** : bloc par bloc ; valeurs de la dernière fois préremplies ; une touche valide la série ;
  « facile / correct / dur » (essentiel) ou RIR (expert) ; minuteur de repos ; remplacer un exercice (alternatives du
  coach) ; « J'ai mal » (zone + note → adaptation + carte coach) ; supersets/circuits/EMOM/AMRAP/intervalles gérés ;
  fin : récap, records, RPE séance, note au coach (texte/vocal). Rien ne se perd si l'app est fermée en cours.
- **Cycle et séance** : ce que l'élève note (ressenti, signes, règles abondantes) adapte la séance du jour tout de suite, et la suite d'une
  séance commencée ; jamais le calendrier seul. « Moyen » avec un signe, ou « Difficile » : séance adaptée ; « Difficile » avec deux
  signes forts : séance douce ; « Garder la séance normale » à un geste ; le programme ne change pas. Une douleur, un feu vert attendu ou
  une grossesse passent avant (`engine/cycle-effect.js`). « D'un cycle à l'autre » : ce qui revient, et ses séances les jours difficiles.
  Proposé à l'arrivée, sous les questions santé, éteint (jamais à un homme, ni pendant une grossesse) ; allumé, l'accueil demande une fois les
  dernières règles. Le compte tient quand tout n'est pas noté : moins de dix jours après un début, des règles notées sont les mêmes ; sans autre
  note, elles sont « en cours » jusqu'au cinquième jour ; « Aucun » dit qu'elles sont finies (`periodStarts`, `cycleInfo`).
- **Élan** : points, niveaux et paliers calculés depuis ce qui est noté, rien à enregistrer (`engine/game.js`) : séance 50, record 10 (3 par
  séance au plus), semaine complète 50, bilan 20, habitude 5 (4 par jour au plus). Règles du jeu : `docs/UI.md`.
- **Muscles travaillés** : séries par zone sur quatre semaines, ou par programme (`engine/muscles.js`, `domain/muscles.js`).
- **Voix** : bouton micro « Dis-moi ce que tu as fait » (dictée du clavier iOS dans un champ) → IA → reçus annulables.
- **Progrès** : charges par exercice, records, assiduité, poids (moyenne 7 j), mensurations (taille, hanches, poitrine, cuisse, bras :
  facultatives, notées par l'élève ou par le coach en séance), photos avant/après (privées).
- **Cacher mon poids** (Moi › Affichage, Progrès, assistant) : ni chiffre ni courbe dans son app ; les pesées restent notées, le coach
  les voit et sait qu'il ne faut pas les citer. La balance ne se propose pas d'office en cas de grossesse, d'alerte sur l'alimentation,
  avant 18 ans ou si le poids est déjà bas.
- **Fil avec le coach** : texte, note vocale (≤ 120 s), photo, réactions ; rattachement à une séance ; assistant
  (questions pratiques dans le cadre du plan, privé, « Transmettre à Léa »).
- **Bilan de la semaine** (le jour choisi par le coach) : 4 curseurs + victoire + difficulté + photo facultative.
- **Moi** : « Ce que Léa voit » (un interrupteur par périmètre, date du dernier accès), cycle (privé par défaut,
  partage rien / phase / ressenti), questionnaire santé, zones à ménager, export de mes données, préférences.
- **Habitudes** : le coach les choisit pour chaque élève, à tous les niveaux (fiche ou invitation : les siennes d'abord, des idées, une
  à lui ; huit au plus) ; l'élève sans coach choisit les siennes. Sept derniers jours dans la fiche, comptées dans le bilan.
- Niveaux : **Essentiel** (séance + forme + fil), **Complet**, **Expert** (+ RIR, tonnage, décisions détaillées). La nutrition ne dépend
  plus du niveau : elle est là pour tout le monde (ci-dessous).
- **Nutrition**, de base : un onglet chez l'élève, une puce dans la fiche chez le coach.
  - Quatre affichages, que l'élève et le coach peuvent changer : Complète (d'office), Calories, Sans chiffres, Aucune. « Sans chiffres » :
    ni calories, ni macros, ni grammes, des deux côtés, jusque dans le nom des repas (`noDoses`).
  - **Photo du plat** : réduite à 1 024 px, sans lieu, notée AVANT d'être lue. Sans réseau ou en panne, elle attend et se relit seule. Lue
    par la fonction `repas` du relais. Erreur mesurée le 26/12/2026 sur 24 plats pesés et vus de dessus : 20 % des calories en moyenne
    par plat, 16 % en médiane, surtout le gras qu'on ne voit pas. L'écran dit « ≈ » et une portion se corrige d'un doigt.
  - **Mots** : lus sur le téléphone (`domain/nutrition.js`) ; l'IA seulement quand un mot n'est pas compris.
  - **Journée type** (`engine/meal-plan.js`) : écrite par le coach, par l'app ou par l'élève ; une autre possible pour les jours de repos.
    Un repas noté à l'heure d'un repas prévu en tient la place. Un échange d'aliment se demande au coach d'un toucher.
    « Ma liste de courses » (`engine/shopping.js`) en sort pour trois ou sept jours : par rayon, le riz en poids sec, la viande en poids cru.
  - **Suivre ce qu'on veut** (`engine/trackers.js`) : douze suivis au plus, posés par l'un ou l'autre ; « Juste pour moi » ne quitte pas les
    appareils de l'élève.
  - **Repas gardés pour soi** : les repas, les suivis, la journée type et le repère que l'élève s'est choisis ne partent pas
    (`coachClient`, `engine/shared.js`) ; ce que le coach a écrit, si.
  - **Prudence** : jamais sous le métabolisme de base ; mineur, grossesse ou signe alimentaire : aucun chiffre ; une journée incomplète
    n'entre pas dans les moyennes ; cinq points par repas noté, trois par jour, jamais un de plus pour avoir moins mangé.
- **Solo (P1)** : accueil « Je m'entraîne seul » → objectif, niveau, jours, matériel → programme de la bibliothèque
  ou import → même app, l'assistant tient le rôle de guide, tout reste sur le téléphone, export/import de sauvegarde.

## 8. IA

Relais `relay/coachpro-ai/index.ts` (Supabase Edge, Deno, SDK officiel `npm:@anthropic-ai/sdk`) :
POST `{fn, input, v:1}` → `{ok:true, result}` | `{ok:false, error:{code, message}}`. Le relais fixe modèle,
consignes, schéma de sortie (sorties structurées) et taille maximale par fonction ; le client n'envoie que des
données. Aucun journal de contenu. Origines autorisées : `https://zalefaxbranag-lab.github.io`, `http://localhost:*`
(tests). Coupe-circuit `COACHPRO_AI_OFF=1`. Clé `COACHPRO_ANTHROPIC_KEY` (secret de fonction posé par le fondateur).
Limites best-effort par IP. Codes d'erreur : `offline`, `not_configured`, `rate_limited`, `too_large`, `refused`,
`upstream`, `bad_request`.

| fn | Entrée | Sortie | Modèle (table `MODELS`, décision du fondateur) |
|---|---|---|---|
| `import` | `{kind:'pdf'|'image'|'texte', data, mediaType?, name?}` | `{program:Program, lines:string[], unmapped:string[]}` | Opus 5.5 |
| `dictee` | `{text, ctx}` | `{actions:Action[], reply:string}` | à décider |
| `question` | `{text, ctx}` | `{reply:string, toCoach?:boolean}` | à décider |
| `brouillon` | `{ctx, intent}` | `{text:string}` | à décider |
| `resume_bilan` | `{metrics, answers, firstName}` | `{text:string}` | à décider |

Côté app (`src/ai/`) : `relay.js` (appel, délai 90 s, annulation, erreurs typées), `actions.js` (exécution locale des
actions avec reçu + Annuler, validation stricte de chaque action), `fallback.js` (hors ligne / non configuré :
analyseur local séries+poids+repas, résumé automatique déterministe libellé « résumé automatique », brouillon par
modèle de phrase libellé « modèle », import d'exemple enregistré libellé « exemple »). Avant tout appel : détection
locale des signaux graves → écran d'arrêt, pas d'appel.

## 9. Design

- Polices : Inter Tight (titres, chiffres, `font-variant-numeric: tabular-nums`) et Inter (texte), variables, latin.
- Thèmes clair et sombre (suit le système, réglable). Jetons CSS dans `styles.css` (`--bg`, `--surface`, `--surface-2`,
  `--line`, `--text`, `--text-2`, `--text-3`, `--accent` = couleur du coach, `--accent-ink`, `--danger`, `--warn`,
  `--ok`, `--info`, rayons 12/16/22, espacements 4/8/12/16/20/24/32).
- Couleur d'accent par défaut `#6D5BFF` ; statuts réservés (rouge, ambre, vert) toujours avec icône + mot.
- Composants (`src/ui/components.js`) : Button, IconButton, Card, Row, Avatar, Badge, Pill, Segmented, Toggle,
  Field, Stepper, ProgressBar, Stat, Empty, Sheet (feuille du bas), Toast avec Annuler, Tabs, Skeleton.
- Graphiques SVG (`src/ui/charts.js`) : sparkline, barres d'assiduité, courbe de poids (moyenne 7 j + points),
  une seule échelle, survol/tap avec infobulle, tableau accessible.
- Mouvement discret (≤ 200 ms), `prefers-reduced-motion` respecté, retours haptiques si disponibles.
- Zones sûres iOS (`env(safe-area-inset-*)`), cibles tactiles ≥ 44 px, contraste AA, focus visible, libellés ARIA.

## 10. Tests et critères de fin

1. Moteur : tests unitaires + propriétés sur ≥ 2 000 historiques simulés (jamais 2 séances le même jour, aucune
   valeur NaN/négative, même entrée → même sortie, bascule 4 h, changement d'heure, fuseaux, aucune hausse de charge
   un jour de douleur sur la zone, planchers caloriques).
2. Simulateur : invariants du monde (références valides, dates cohérentes, file de démarrage conforme, < 400 ms).
3. Relais : tests Deno avec API simulée (chaque fn, chaque erreur, origine, tailles, coupe-circuit, schémas).
4. Vues : Playwright (iPhone 15 + ordinateur 1440 px, clair et sombre) : robot qui clique tout dans chaque espace et
   niveau, aucune erreur console, aucun débordement horizontal, captures relues.
5. Injection : corpus de charges dans chaque champ (noms, notes, messages, import, réponses d'IA simulées) : rien ne
   s'exécute.
6. Parcours de démo rejoué 50 fois de suite (dont hors ligne).
7. Isolement : l'app v15 (même origine) reste intacte après installation/usage/mise à jour de la V1 et inversement.
8. Revue indépendante (agent neuf) du code, de la sécurité et de l'expérience avant publication.
