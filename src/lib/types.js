// @ts-check
/* Types partagés (JSDoc uniquement). Source : docs/SPEC.md §3. */
/** @typedef {'essentiel'|'complet'|'expert'} Level */
/** @typedef {'remise_en_forme'|'perte_de_poids'|'prise_de_muscle'|'force'|'course'|'sante_bien_etre'|'performance'} GoalType */
/** @typedef {{ id:string, firstName:string, lastName:string, brand:{color:string}, word:'élève'|'client'|'athlète',
 *   rules:CoachRules, phone?:string, proCard?:string, replyDelay?:string, hello?:string, revenueBefore?:Record<string, number>, timezone?:string }} Coach
 * phone : son numéro, que ses élèves voient (lib/phone.js) ; timezone : fuseau de son téléphone (vrai compte) ;
 * replyDelay : délai de réponse annoncé (« sous 24 h en semaine », 60 caractères au plus) ;
 * hello : son premier message à chaque nouvel élève, « [prénom] » se remplit tout seul (« » : aucun ; absent : celui de l'app) ;
 * revenueBefore : € encaissés dans l'année avant Élan, par année (« 2026 » → 21000). */
/** @typedef {{ missed:'decaler'|'sauter'|'rattraper_weekend', progression:'double'|'lineaire'|'ressenti',
 *   deload:{mode:'toutes'|'signaux'|'jamais', every:number}, painThreshold:number,
 *   assistant:'saisies'|'aide'|'saisies_questions', autoProgression:boolean, reprise:'douceur'|'meme', short:boolean }} CoachRules
 * reprise : après deux semaines ou plus sans séance, séances allégées puis remontée (« douceur »), ou la charge d'avant,
 *   sans hausse (« meme ») : engine/reprise.js. */
/** @typedef {{ painThreshold?:number, autoProgression?:boolean, missed?:CoachRules['missed'], short?:boolean }} ClientRules
 * Règles propres d'un élève, fixées par le coach dans sa fiche (CP-31) : elles passent devant celles du coach. */
/** @typedef {'aucune'|'habitudes'|'calories'|'macros'} NutritionMode */
/** @typedef {{ id:string, firstName:string, lastName:string, phone?:string, hue:number, birthYear?:number, sex:'F'|'M'|'X',
 *   heightCm?:number, format?:'distance'|'presentiel'|'hybride', invite?:{code:string, sentAt:number, joinedAt?:number, welcome?:string, away?:boolean, toSend?:boolean, by?:'whatsapp'|'sms'|'copie'|'partage'|'main'},
 *   level:Level, goal:{type:GoalType, label:string, targetKg?:number}, since:string, timezone:string,
 *   status:'actif'|'en_pause'|'termine', programId:string, consent:Consent, health:Health,
 *   nutrition?:NutritionMode, nutritionSet?:boolean, targets?:{kcal:number, protein:number, carbs?:number, fat?:number, by?:'eleve'}, habits?:string[], billing:Billing, notes:Note[],
 *   mealPlan?:MealPlan, diet?:Diet[], trackers?:Tracker[], ownTrackers?:Tracker[],
 *   cycle?:{enabled:boolean, regular:boolean, unsure?:boolean, share:'rien'|'phase'|'ressenti', showOnHome?:boolean, adapt?:boolean}, tags:string[], weekly:{day:number},
 *   provisionalName?:boolean, endedBy?:'eleve'|'coach', endedAt?:number, erasedAt?:number, coachDays?:number[], equipment?:string[],
 *   pausedUntil?:string, pausedOn?:string, breaks?:{from:string, to:string}[], rules?:ClientRules,
 *   maxes?:Record<string, {kg:number, at:number}>, lossSeen?:string, hideWeight?:boolean, autoAt?:number,
 *   nextProgram?:{programId:string, startsOn:string, wait?:number},
 *   pastPrograms?:PastProgram[],
 *   tzBefore?:{tz:string, to:number}[],
 *   formats?:{to:string, format?:'distance'|'presentiel'|'hybride', coachDays?:number[], level?:Level}[] }} Client
 * phone : numéro noté par le coach (lib/phone.js : « 0612345678 » ou « +41… »), jamais dans le lien ni envoyé à l'IA.
 * birthYear : seulement s'il est connu (jamais inventé). sex « X » : non précisé.
 * nutrition : mode choisi par le coach ou l'élève (absent : « macros », l'espace nutrition est là de base) ; ancienne forme
 *   `{kcal, protein}` encore lue comme une cible. nutritionSet : ce choix a été fait exprès ; sans lui, « aucune » vient de l'ancien
 *   défaut du formulaire et ne cache rien. targets : cible fixée par le coach, ou par l'élève (`by: 'eleve'`).
 * mealPlan : sa journée type (engine/meal-plan.js) ; diet : ce qui ne se mange pas, pour les idées de repas ; trackers : ce qui se
 *   suit au jour le jour (engine/trackers.js), ownTrackers : ceux que l'élève garde pour lui (jamais envoyés au coach) ;
 * provisionalName : nom neutre (« Nouvel élève ») en attendant le prénom donné à l'arrivée.
 * cycle.unsure : « cycle régulier ? » répondu « je ne sais pas » (regular reste false : pas d'estimation de date) ;
 * cycle.adapt : false quand l'élève ne veut pas que ce qu'elle note adapte ses séances (absent : oui).
 * endedBy / endedAt : qui a arrêté le suivi, et quand. erasedAt : l'élève a effacé son compte, il ne reste que ce que le coach avait
 *   écrit pour lui-même (engine/erased.js). coachDays : jours (1–7) des séances en présentiel d'un hybride.
 * pausedUntil : jour de reprise prévu d'un suivi en pause (facultatif ; la reprise reste un geste du coach).
 * pausedOn : premier jour de la pause en cours ; breaks : périodes passées sans suivi (pause, ou fin puis reprise),
 *   `[from, to)`, 24 au plus (src/engine/pause.js).
 * rules : règles propres à cet élève (seuil de douleur, montée des charges, séance manquée), sinon celles du coach.
 * maxes : max (une répétition) notés par le coach, par exercice, pour les charges en « % du max » ; sans lui, le max est
 *   estimé d'après ses séries (src/engine/max.js).
 * lossSeen : jour où l'élève a lu « Ton poids baisse vite » (« Compris ») : pas redit avant une semaine (engine/weight.js).
 * hideWeight : l'élève cache son poids dans son app (pesées gardées, aucun chiffre à l'écran ni dans ce qu'on lui prépare).
 * autoAt : vrai suivi (deux téléphones reliés) : dernière fois que celui de l'élève a tenu son suivi à jour tout seul (agenda, séances
 *   oubliées, bilan) ; l'appareil du coach ne le fait qu'après 36 h sans lui (`syncWorld`).
 * invite.toSend : créée, mais pas encore envoyée (absent : partie, à `sentAt`). invite.by : par où elle est partie.
 * invite.welcome : mot de bienvenue du coach (lien d'invitation). invite.away : son app est sur un autre téléphone, d'où
 *   rien n'arrive en V1 (« Lucas a commencé : démarrer le suivi » ; engine/reach.js, `studentAway`).
 * nextProgram : cycle suivant assigné avec un début différé (K7, `assignProgram({start})`) ; il devient `programId` le
 *   jour `startsOn` (à la synchronisation, `syncWorld`), jamais pendant une pause : `wait`, jours de suivi qui restaient
 *   avant lui quand le suivi s'est arrêté (posé avec la pause, retiré à la reprise, qui fixe le nouveau jour).
 * pastPrograms : programmes d'avant (K7, 8 au plus, posés par le moteur quand le programme change) : jours suivis
 *   (`from` → `to` inclus) et rythme ; l'assiduité des semaines d'avant le programme en cours se juge avec eux, et le coach
 *   peut revenir au dernier (`backToProgram`, voir PastProgram).
 * tzBefore : fuseaux d'avant, en voyage (l'heure suit le téléphone de l'élève, engine/fuseau.js) : `to`, instant du
 *   changement ; ce qui a été noté avant se lit à l'heure d'alors (`tzAt`).
 * formats : fiches d'avant (« Modifier la fiche », 12 au plus, la plus ancienne d'abord) : format, jours avec le coach et
 *   niveau qui valaient jusqu'au jour `to` inclus ; chaque jour passé se juge avec la sienne (`ficheAt`, engine/util.js). */
/** Programme d'avant. aside : jours passés avec lui avant de revenir à un autre (« Revenir à … », engine/detour.js) ; idle :
 *   jours où ce programme-ci était remplacé par un autre que personne n'a commencé (assigné par erreur) ; rdv : ses séances avec le
 *   coach, pas notées, sont gardées jour par jour (`day.rdv`), aucune autre question ne se pose ces jours-là ; next : cycle suivant
 *   prévu quand le coach l'a remplacé, gardé pour le retour (`follows` : à la fin de ce programme). `to` avant `from` : quitté
 *   le jour même, aucun jour suivi.
 * @typedef {{ programId:string, from:string, to:string, schedule:Schedule, aside?:boolean, idle?:boolean, rdv?:boolean,
 *   next?:{ programId:string, startsOn:string, wait?:number, follows?:boolean } }} PastProgram */
/** @typedef {{ seances:true, forme:boolean, corps:boolean, nutrition:boolean, photos:boolean, cycle:'rien'|'phase'|'ressenti',
 *   grantedAt:number, lastCoachView?:Record<string,number>, off?:Partial<Record<ShareScope, number>>,
 *   priv?:Partial<Record<ShareScope, {from:number, to:number}[]>>, said?:Partial<Record<ShareScope, number>> }} Consent
 * off : quand chaque partage coupé l'a été ; priv : périodes restées privées après un partage redonné (« Seulement la
 *   suite »), en instants, `[from, to)`. Lus par `coachDays` (engine/shared.js), jamais montrés au coach. said : quand l'élève a
 *   répondu « Garder pour moi » à la question du partage (`shareOpen`) ; reste chez l'élève. */
/** @typedef {'forme'|'corps'|'nutrition'|'photos'} ShareScope */
/** Santé. unsure : questions répondues « je ne sais pas » (enregistrées « oui », par prudence). cleared : feu vert d'un
 *   médecin, déclaré par l'élève ou noté par le coach, pour les questions du feu vert à « oui » à ce moment-là (`ids`) ;
 *   un nouveau « oui » le redemande. Sans feu vert attendu, séances douces (`needsClearance`, domain/health.js).
 * talked : « J'en ai parlé » (grossesse, autre raison : en parler d'abord, EN-09), dit par l'élève ou noté par le coach,
 *   daté, questions couvertes ; d'ici là, séances douces. coachPlan : depuis quand le coach choisit lui-même les exercices
 *   d'une grossesse (l'app n'en remplace plus d'office, engine/session.js, ELV-06). careAt : depuis quand une grossesse, ou « je ne
 *   sais pas où », est au questionnaire (une charge que le coach règle ensuite est la sienne, `careSince`, engine/care.js).
 *   whereUnsure : « je ne sais pas où » sous les os et articulations (séance prudente tant qu'aucune zone n'est choisie,
 *   `jointWhere`). Le feu vert garde sa date : il couvre les signes graves signalés avant lui (`clearanceWait`).
 * said : grossesse ou accouchement récent dit ailleurs qu'au questionnaire (message, bilan, assistant) : la même prudence
 *   sur les calories et les séances, jusqu'à la réponse au questionnaire ou « Ce n'est pas ça ». priv : dit dans un échange privé (le
 *   coach n'en sait rien) (engine/care.js).
 * words : ce que l'élève précise sous un « oui », par question (`healthWords`, facultatif). newsAt : dernière mise à jour qui apporte du
 *   nouveau au coach (un « oui » ou une précision de plus) : sa carte revient tout de suite (`healthOf`, engine/subjects.js).
 * @typedef {{ answers:Record<string,boolean>, date:string, flagged:boolean, coachAck?:number, coachPlan?:number, careAt?:number, unsure?:string[],
 *   words?:Record<string,string>, newsAt?:number,
 *   said?:{ at:number, priv?:boolean, born?:boolean },
 *   cleared?:{ at:number, by:'eleve'|'coach', ids:string[], before?:{ at:number, by:'eleve'|'coach', ids:string[] } }, talked?:{ at:number, ids:string[] }, whereUnsure?:boolean,
 *   zones:{zone:string, since:string, note?:string}[] }} Health */
/** Facturation. nextDue : prochaine échéance (mensuel ; forfait : paiement du forfait d'une invitation) ; dueDay : son
 *   jour du mois (1–31), gardé d'un mois à l'autre, borné à la fin du mois. dueBefore : jours d'échéance d'avant, changés par le
 *   coach (le `day` jusqu'au `to` exclu, puis l'échéance du `next`), pour relire une pause passée (engine/pause.js). pack : le forfait
 *   quitté ; was : le prix et le début de chaque formule quittée, et la prochaine échéance de l'abonnement (`last` : son dernier mois
 *   noté), pour y revenir (engine/formule.js). sessionsUsed peut dépasser sessionsTotal :
 *   séances faites au-delà du forfait (dues, jamais plafonnées en silence). carried : séances de l'ancien forfait
 *   reportées au renouvellement, comprises dans sessionsTotal (le forfait acheté vaut sessionsTotal − carried).
 *   absences : jours des absences décomptées du forfait en cours (comprises dans sessionsUsed), remis à zéro au
 *   renouvellement ; absencesBefore : ceux des forfaits d'avant (deux derniers mois), pour qu'une absence ne se décompte
 *   jamais deux fois. counted : séances (journaux) décomptées du forfait en cours, notées par le coach ou terminées par
 *   l'élève ; countedBefore : celles des forfaits d'avant (les 40 dernières), pour rendre une séance retirée ; waived :
 *   celles que le coach a choisi de ne pas compter (offertes) ; offered : les mois (jour d'échéance) et forfaits (premier jour)
 *   offerts quand le prix est arrivé après eux. Voir engine/charges.js ; absents des mondes d'avant.
 * @typedef {{ formula:'mensuel'|'forfait'|'seance', price:number, sessionsTotal?:number, sessionsUsed?:number,
 *   carried?:number, absences?:string[], absencesBefore?:string[], counted?:string[], countedBefore?:string[], waived?:string[], offered?:string[], start:string, nextDue?:string,
 *   dueDay?:number, dueBefore?:{ day:number, to:string, next:string }[], pack?:PackLeft,
 *   was?:{ mensuel?:FormulaWas, forfait?:FormulaWas, seance?:FormulaWas }, payments:Payment[] }} Billing */
/** Une formule quittée (`Billing.was`). @typedef {{ price:number, start:string, nextDue?:string, last?:string }} FormulaWas */
/** Forfait quitté pour une autre formule, gardé tel quel jusqu'à ce que le coach le reprenne, le reporte ou le dise réglé
 *   (engine/formule.js, VC-09) : `on`, le jour où il l'a quitté ; `pays`, ses paiements. @typedef {{ on:string, price:number, start:string,
 *   total:number, used:number, carried?:number, absences?:string[], counted?:string[], pays?:string[], nextDue?:string }} PackLeft */
/** Paiement. date : échéance ; paidOn : jour de l'encaissement (jour du coach), posé quand il est payé. Un paiement payé
 *   compte comme encaissé au jour `paidOn` (repli : `date`, paiements enregistrés avant ce champ). method : mode de
 *   règlement d'un paiement payé (facultatif ; absent des paiements enregistrés avant ce champ).
 *   Ce qu'il règle (engine/payments.js, `payFor` ; absents des paiements d'avant) : `kind`, et `of`, le jour réglé
 *   (échéance d'origine, jour de la séance ou de l'absence), même si le coach repousse ensuite `date`. logId : la séance
 *   réglée. restOf : reste d'un paiement incomplet (l'identifiant du paiement encaissé). owing : ce qui en manque et n'est pas
 *   demandé pour l'instant (€), voir `onHold` : échéance payée en partie d'avance puis suspendue par une pause (demandé avec la
 *   suivante), séance retirée après un paiement partiel (demandé avec la séance qu'il règle).
 *   ahead : séance d'avance (à la séance), prise par la prochaine séance comptée ; sans `of` ni `logId`, elle n'est pas encore
 *   faite. Payée en plusieurs fois, ce qui en est payé et ce qui en manque, en attente, le portent tous : une seule séance
 *   (`aheadGroups`) ; payée, sa `date` est le jour de l'encaissement. aheadOn : sa `date` d'avant la séance, rendue si la séance
 *   est retirée. kept : argent d'une séance retirée, ou d'une absence remise dans la file : il vaut pour le jour `of` s'il est noté
 *   de nouveau, sinon pour la séance suivante.
 *   over : séances au-delà du forfait réglées par ce paiement (`n`), ajoutées au forfait commencé le `start` ; supprimé, elles
 *   redeviennent dues.
 * @typedef {{ id:string, date:string, amount:number, status:'paye'|'en_attente'|'en_retard', label:string, paidOn?:string,
 *   method?:PayMethod, kind?:PayKind, of?:string, logId?:string, restOf?:string, owing?:number, ahead?:boolean, aheadOn?:string, kept?:boolean,
 *   over?:{ n:number, start:string } }} Payment */
/** @typedef {'virement'|'especes'|'cheque'|'carte'|'autre'} PayMethod */
/** Ce que règle un paiement ; au_dela : séances faites au-delà du forfait ; autre : un paiement à part (aucune échéance).
 * @typedef {'abonnement'|'forfait'|'seance'|'absence'|'au_dela'|'autre'} PayKind */
/** Note privée du coach. editedAt : dernière modification (absent : jamais modifiée).
 * @typedef {{ id:string, at:number, text:string, editedAt?:number }} Note */

/** Programme v4 */
/** @typedef {{ id:string, name:string, goal:GoalType, level:Level|'tous', schedule:Schedule, weeks?:number,
 *   sessions:Session[], notes?:string, coachNotes?:string, audience?:'debutant'|'intermediaire'|'confirme',
 *   source?:{kind:'bibliotheque'|'import'|'manuel', title?:string, lines?:string[]},
 *   version:number, updatedAt:number, templateId?:string, templateVersion?:number, clientId?:string,
 *   assignedAt?:number, fromFirst?:boolean, rhythms?:{to:string, schedule:Schedule}[], templateItems?:Record<string, string>,
 *   templateHead?:{ name?:string, weeks?:string, notes?:string, goal?:string, level?:string, coachNotes?:string, audience?:string },
 *   templateSessions?:TemplateSession[] }} Program
 * name : le nom que l'élève voit (pour une copie d'élève, il peut différer du nom du modèle : nom nettoyé à
 * l'assignation, modifiable par le coach). notes : consignes pour l'élève, montrées à l'élève (« Consignes pour
 * l'élève » côté coach). coachNotes : notes privées du coach (doutes, ratures, abréviations, prénom d'un autre
 * élève…), jamais montrées à l'élève, jamais dans un message ni dans la liste des changements envoyée à l'élève.
 * level : niveau de suivi dans l'app (Essentiel, Complet, Expert : ce que l'app montre et demande à l'élève).
 * audience : public visé (niveau sportif : débutant, intermédiaire, confirmé), facultatif.
 * fromFirst (copie d'un élève) : son tout premier programme est une suite (« Séance A, B, C ») : il commence par la A, quel que soit le jour
 * de son arrivée (engine/arrival.js).
 * rhythms (copie d'un élève) : plannings d'avant, quand le coach a changé les jours en route : `to`, dernier jour où il
 * valait (12 au plus) ; chaque jour passé se juge avec le sien (`scheduleAt`, engine/agenda.js).
 * assignedAt : assignation à l'élève (début du programme). Empreintes d'une copie d'élève : le modèle tel qu'il était
 * à la copie ou à la dernière mise à jour (base de la fusion à trois voies, `mergeCopyDetail` : la copie ne reçoit que
 * ce que le modèle a changé depuis, ce que le coach a changé pour l'élève reste, champ par champ ; changé des deux
 * côtés : conflit, la version de l'élève par défaut) ; posées par `cloneForClient` et à chaque mise à jour, retirées
 * quand la copie devient un programme à part. templateItems : empreinte de chaque exercice (« 2: » puis une courte
 * empreinte par groupe de champs ; une seule empreinte pour les copies plus anciennes) ; templateHead : nom, durée,
 * notes, objectif, niveau, notes privées et public ; templateSessions : séances dans l'ordre (empreinte de leurs
 * champs, blocs dans l'ordre avec l'empreinte de leurs réglages). Copie plus ancienne, sans templateSessions (ou sans
 * goal / level) : repli prudent, voir `mergeCopyDetail`. */
/** Empreinte d'une séance du modèle (`Program.templateSessions`) : empreintes de son nom, son objectif, sa durée et ses
 * notes ; ses blocs dans l'ordre, chacun avec l'empreinte de ses réglages (`sig`) et les ids de ses exercices dans l'ordre.
 * @typedef {{ id:string, name?:string, focus?:string, minutes?:string, notes?:string,
 *   blocks:{ id:string, sig?:string, items:string[] }[] }} TemplateSession */
/** @typedef {{mode:'fixe', days:number[]}|{mode:'souple', perWeek:number}} Schedule  // days: 1=lundi … 7=dimanche */
/** @typedef {{ id:string, name:string, focus?:string, minutes?:number, blocks:Block[], notes?:string }} Session */
/** @typedef {{ id:string, type:'series'|'superset'|'circuit'|'emom'|'amrap'|'intervalles'|'mobilite'|'texte',
 *   rounds?:number, minutes?:number, restSec?:number, items:Item[], text?:string, sourceText?:string }} Block */
/** @typedef {{ id:string, exerciseId?:string, name:string, sets?:number, reps?:[number,number], sec?:number, m?:number,
 *   kg?:number, pct?:number, rir?:number, rpe?:number, tempo?:string, restSec?:number, note?:string,
 *   alternatives?:string[], sourceText?:string, videoUrl?:string, kgAt?:number, secAt?:number, pctAt?:number }} Item
 * videoUrl : lien vers la démo du coach (https://, 300 caractères au plus).
 * kgAt, secAt (copie d'un élève) : quand le coach a choisi à la main cette charge, cette durée pour l'élève ; elle est la
 * cible de sa prochaine séance, même avec un historique (engine/progression.js, `coachSetting`). pctAt : pareil pour un « % du max »,
 * qui se suit de toute façon ; sa date ne sert qu'à une grossesse (`careHold`). */

/** Familles d'aliments, les mêmes que l'IA du relais. @typedef {'proteine'|'feculent'|'legumineuse'|'legume'|'fruit'|'laitage'|'gras'|'sucre'|'boisson'|'autre'} FoodGroup */
/** Un aliment d'un repas, pour sa quantité `g`. @typedef {{ name:string, g:number, kcal:number, protein:number, carbs:number, fat:number, group?:FoodGroup }} Food */
/** @typedef {'matin'|'midi'|'gouter'|'soir'} MealMoment */
/** @typedef {'vegetarien'|'vegan'|'porc'|'lactose'|'gluten'|'poisson'|'noix'} Diet ce que l'élève ne mange pas (`porc` : sans porc…) */
/** Un repas prévu. @typedef {{ id:string, moment:MealMoment, name?:string, foods:Food[] }} PlanMeal */
/** Journée type : `meals`, et `rest` pour les jours sans séance si elle est différente. @typedef {{ at:number, by:'coach'|'app'|'eleve', meals:PlanMeal[], rest?:PlanMeal[], note?:string,
 *   asks?:{ id:string, at:number, planId:string, from:string, to:Food, why?:string }[] }} MealPlan `asks` : ce que l'élève demande de changer pour de bon dans celle de son coach */
/** Ce que l'élève a dit de sa journée type : `skip` repas sauté (et quand), `adj` portions du jour acceptées, `swap` aliments changés pour ce jour-là, `no` proposition refusée
 * (sa clé, `engine/meal-plan.js`). @typedef {{ skip?:Record<string, number>, adj?:Record<string, Food[]>, swap?:Record<string, { from:string, to:Food }[]>, no?:string, yes?:string }} DayPlan */
/** Ce qui se suit : `compte` (des verres, des portions), `nombre` (des pas, des minutes), `note` (1 à 5). `max` : le but est un maximum ;
 * `off` : plus suivi, l'historique reste. @typedef {{ id:string, name:string, icon:string, kind:'compte'|'nombre'|'note', unit?:string, goal?:number, max?:boolean, step?:number, by:'coach'|'eleve', off?:boolean }} Tracker */

/** Journal d'un élève, un document par jour (la journée commence à 4 h, fuseau de l'élève) */
/** `late` (pesée, repas, forme, séance) : noté après coup, à cet instant (engine/hier.js) ; son heure n'est pas connue, on
 * ne la montre pas. backAt : dernière fois que l'élève a, ce jour-là, noté ou corrigé un jour passé (c'est une activité).
 * @typedef {{ date:string, readiness?:Readiness, sessions:SessionLog[], weight?:{kg:number, at:number, late?:number, by?:'coach'}, measures?:Measures,
 *   photos?:{id:string, blobId?:string, at:number, pose:'face'|'profil'|'dos'}[], sick?:boolean,
 *   meals?:Meal[], habits?:Record<string,boolean>, cycle?:{flow?:'aucun'|'leger'|'moyen'|'abondant', feel?:1|2|3, signs?:import("../domain/cycle-day.js").CycleSign[], level?:0|1|2},
 *   plan?:DayPlan, track?:Record<string, number>, own?:Record<string, number>,
 *   steps?:number, free?:FreeEntry[], alerts?:Alert[], moveOut?:MoveOut, moveIn?:MoveIn, backAt?:number, cancelled?:{by:'coach', at:number},
 *   rdv?:{ programId:string, sessionId:string, name:string, or?:string } }} Day
 * measures, weight.by : prises par le coach (`by`), avec son mètre ou sa balance, ou par l'élève.
 * track, own : ce que l'élève suit (Client.trackers, ownTrackers), par identifiant ; own ne quitte jamais ses appareils.
 * cancelled : séance en présentiel de ce jour qui n'a pas eu lieu, dit par le coach (« Je n'étais pas là ») : rien n'est
 *   décompté, rien ne compte comme manqué (engine/presence.js).
 * rdv : séance avec le coach prévue ce jour-là par un planning changé depuis (autre programme, autres jours), gardée tant
 *   qu'elle attend sa réponse ; `or` : l'autre programme qui l'avait prévue aussi (engine/rdv.js). */
/** Mensurations du jour, en centimètres, par tour (domain/measures.js) ; chacune garde son instant : le partage se lit tour par tour.
 * @typedef {Partial<Record<import("../domain/measures.js").MeasureId, { cm:number, at:number, late?:number, by?:'coach' }>>} Measures */
/** Séance déplacée (rythme fixe) : celle prévue ce jour-là part au jour `to`. @typedef {{ to:string, by:'eleve'|'coach', at:number }} MoveOut */
/** Séance déplacée (rythme fixe) : une séance arrive ce jour-là, venue du jour `from` (`sessionId` : la séance qui y
 * était prévue, gardée tant qu'elle reste à faire). @typedef {{ from:string, sessionId?:string, by:'eleve'|'coach', at:number }} MoveIn */
/** Séries notées hors programme (dictée, exercice en plus) */
/** @typedef {{ id:string, at:number, name:string, exerciseId?:string, sets:{reps?:number, kg?:number, sec?:number, m?:number}[],
 *   by:'eleve'|'coach' }} FreeEntry */
/** Alerte de sécurité signalée par l'élève (K1) */
/** source "texte" : levée par un signe grave écrit (fil, bilan, note de séance, forme du jour), pas par le bouton ;
 * "bouton" : le bouton rouge de « J'ai mal » ; msgId : le message du fil qui l'a levée ; withdrawnAt : l'élève l'a
 * retirée (« ce n'était pas un signe chez moi » pour un signe physique écrit, « J'ai appuyé par erreur » pour le bouton) ;
 * kind "signe" : le bouton rouge, sans savoir lequel de ses trois signes ; namedAt : l'élève a répondu lequel (ELV-10) ;
 * kind "rythme" : un texte qui parle du cœur, sans douleur ni poitrine (« mon cœur s'est emballé »).
 * @typedef {{ id:string, at:number, kind:'coeur'|'malaise'|'respiration'|'idees_noires'|'autre'|'signe'|'rythme', note?:string,
 *   logId?:string, source?:'texte'|'bouton', msgId?:string, withdrawnAt?:number, namedAt?:number }} Alert */
/** @typedef {{ at:number, sleepH?:number, sleep?:1|2|3, energy?:1|2|3,
 *   pain?:{zone:string, score:number, note?:string, seuil?:number}|null, pains?:{zone:string, score:number, note?:string, seuil?:number}[], noPain?:string[],
 *   afterSick?:'oui'|'unpeu', afterSickAt?:number, afterAlert?:'oui'|'non', afterAlertAt?:number, afterAlertId?:string, late?:number,
 *   eased?:{zone:string, score:number, note?:string, seuil?:number}[], exams?:{zone:string, answer:'oui'|'zone'|'non'|'erreur', at:number}[] }} Readiness
 * pain : la plus forte douleur du jour ; null : « aucune douleur » ; absent : rien de dit (« Tu vas mieux ? » seul, ou une
 *   nuit notée alors qu'une douleur forte d'un jour d'avant attend toujours des nouvelles, VE-01).
 * pains : toutes les douleurs du jour, une par zone, la plus forte d'abord ; seulement s'il y en a au moins deux (VE-04).
 *   Se lisent avec `painListOf` (engine/readiness.js).
 * seuil (d'une douleur) : le seuil de douleur du coach quand elle a été notée, s'il a changé depuis (engine/seuil.js) ; absent : celui
 *   d'aujourd'hui. Se lit avec `limitOf` (engine/readiness.js).
 * noPain : zones dont l'élève a dit « je n'ai plus mal » aujourd'hui (réponse à « Ton genou aujourd'hui ? », ou douleur retirée).
 * late : noté après coup, à cet instant (engine/hier.js).
 * afterSick : réponse à « Tu vas mieux ? » le lendemain d'un jour malade (« un peu » : séance légère ce jour-là).
 * afterAlert : réponse à « Comment ça va depuis ? » après un signe grave d'un jour d'avant (« non » : repos ce jour-là, et la
 *   carte Sécurité du coach revient) ; afterAlertAt, afterAlertId : quand, et de quelle alerte.
 * eased : douleurs fortes de ce jour, baissées ou retirées le même jour ; exams : réponses à « As-tu pu faire examiner ton
 *   genou ? », une par zone (engine/exam.js). */
/** @typedef {{ id:string, sessionId:string, name:string, mode:'normale'|'prudente'|'legere',
 *   status:'en_cours'|'faite'|'abandonnee', startedAt:number, endedAt?:number, sets:SetLog[], rpe?:number,
 *   note?:string, by:'eleve'|'coach', subs:{itemId:string, from:string, to:string, why:string}[],
 *   stopReason?:string, deload?:boolean, express?:boolean, discovery?:boolean, short?:boolean, endReason?:string, warm?:string[],
 *   reprise?:{days:number, soft?:boolean}, session?:Session, late?:number, was?:SessionLog }} SessionLog
 * was : séance commencée par l'élève et notée ensuite par le coach (engine/left-open.js) : son journal tel qu'il l'avait laissé ;
 * session : contenu de la séance quand son programme a changé pendant qu'elle était en cours (`keepOpen`) : elle va
 * jusqu'au bout telle qu'elle a commencé ;
 * reprise : séance de reprise après une coupure (`days` jours sans séance d'entraînement, engine/reprise.js), notée au
 * départ : prudente sans douleur, et la charge remonte ensuite vers celle d'avant ;
 * warm : lignes de mobilité de sa séance (échauffement, mobilité), posées à la première série notée : leurs séries ne
 * sont pas des séries de travail (`setCounts`, NE-06) ;
 * stopReason : séance arrêtée par une alerte (K1), sa catégorie ; deload : séance d'une semaine allégée ;
 * express : séance express (reprise après une pause), le reste une fois commencée ; short : la même, choisie faute de temps ; endReason : raison d'un arrêt en
 * route donnée par l'élève (`END_REASONS` : douleur, dur, peur, temps, autre), jamais une alerte. */
/** @typedef {{ itemId:string, exerciseId?:string, set:number, reps?:number, kg?:number, sec?:number, m?:number,
 *   feel?:'facile'|'correct'|'dur', rir?:number, at:number, pr?:boolean }} SetLog */
/** `foods` : ses aliments (les totaux en viennent) ; `blobId` : sa photo ; `sure` : ce que vaut la lecture ; `wait` : photo pas encore lue
 * (sans réseau) ; `planId` : ce repas prévu, mangé (`other` : autre chose à sa place) ; `plus` : dit « en plus » de la journée type. Sans rien de
 * tout ça, l'heure et la taille disent s'il tient la place d'un repas prévu (engine/meal-plan.js).
 * @typedef {{ id:string, at:number, label:string, kcal?:number, protein?:number, carbs?:number, fat?:number, foods?:Food[], text?:string, by:'eleve'|'ia', late?:number,
 *   moment?:MealMoment, blobId?:string, sure?:'haute'|'moyenne'|'basse'|'etiquette', wait?:boolean, planId?:string, other?:boolean, plus?:boolean, cheer?:{ at:number, text?:string } }} Meal */

/** Fil de suivi */
/** @typedef {{ id:string, clientId:string, from:'coach'|'eleve'|'app', at:number,
 *   kind:'texte'|'vocal'|'photo'|'evenement'|'reaction', text?:string, blobId?:string, sec?:number,
 *   ref?:{type:'seance'|'serie'|'bilan'|'alerte', id:string, label:string}, ai?:boolean, seenAt?:number,
 *   toCoach?:boolean, replyTo?:string, broadcast?:boolean, card?:'relance'|'felicitations',
 *   move?:{from:string, to:string, sessionId:string, by:'eleve'|'coach'}, pause?:{until:string|null, start?:boolean}, decision?:string,
 *   fiche?:{format?:'distance'|'presentiel'|'hybride', coachDays?:number[], level?:Level, goal?:string, habits?:string[]}, seuil?:number,
 *   change?:{program:string, at:number, given?:true, lines?:string[], was?:Record<string, any>}, hiddenAt?:number,
 *   swap?:{id:string, planId:string, from:string, to:string} }} Message
 * swap : un échange demandé dans la journée type du coach (engine/meal-plan.js) ; la réponse se donne sur le message même ;
 * change : le message du jour sur son programme (engine/program-words.js) : donné (`given`) ou ajusté à `at`, ce qui change en phrases
 * simples (`lines`), et ce qu'il y avait avant le premier ajustement du jour (`was`), pour redire le tout au suivant ;
 * hiddenAt : l'élève l'a effacé de son téléphone ; le coach le garde (engine/unsend.js) ;
 * replyTo : message visé par une réaction ; broadcast : envoi groupé du coach (ne vaut pas réponse à une question) ;
 * card : mot proposé par une carte de la file (relance, félicitations), qui ne vaut pas réponse à une question non plus ;
 * move : événement « séance déplacée » (jour d'origine, jour d'arrivée), pour fusionner les déplacements faits à la suite ;
 * pause : événement « suivi mis en pause » (reprise prévue), pour fusionner une date de reprise changée juste après ;
 * decision : décision du coach annoncée par cet événement (calories, volume, semaine allégée), pour dire son annulation ;
 * fiche : événement « suivi mis à jour », la fiche d'avant, pour fondre en un seul mot les corrections faites à la suite. */
/** Bilan hebdomadaire */
/** @typedef {{ id:string, clientId:string, week:string, metrics:CheckinMetrics,
 *   answers?:{energy:number, hunger:number, stress:number, sleep:number, win?:string, hard?:string},
 *   summary?:{text:string, by:'ia'|'auto'}, proposals:string[], reply?:{kind:'texte'|'vocal', text?:string,
 *   blobId?:string, sec?:number}, status:'a_valider'|'valide'|'archive', validatedAt?:number, submittedAt?:number,
 *   archivedAt?:number, notes?:string[], care?:string, alerts?:{kind:string, date:string}[], replyHidden?:number }} Checkin
 * replyHidden : l'élève a effacé la réponse de son téléphone (engine/unsend.js) ; le coach la garde ;
 * notes : observations du moteur pour le coach (déjà reprises à la fin de `summary.text`). care : pourquoi l'app ne propose
 *   aucune baisse de calories (grossesse, feu vert attendu…), pour le coach seulement : jamais envoyé à l'IA.
 * alerts : signes graves signalés dans la semaine (engine/health-week.js), pour le coach seulement : jamais envoyés à l'IA.
 * archive : rangé par le coach sans réponse (`archivedAt`), ni lu ni validé ; l'élève peut encore l'envoyer, il redevient à
 *   valider. submittedAt : premier envoi (des réponses modifiées le gardent : la promesse de réponse se compte depuis lui). */
/** Décision du moteur (donnée, annulable) */
/** @typedef {{ id:string, clientId:string, at:number, family:'logistique'|'progression'|'strategie', kind:string,
 *   title:string, why:string, rule:string, status:'appliquee'|'proposee'|'approuvee'|'refusee'|'annulee',
 *   data?:any, engine:string }} Decision */
/** Carte de la file « À traiter » (calculée, jamais stockée ; seul son état l'est) */
/** @typedef {{ id:string, clientId:string, type:'securite'|'question'|'bilan'|'decrochage'|'decision'|'bravo'|'activite',
 *   rank:number, title:string, why:string, at:number, actions:{id:string, label:string, primary?:boolean}[], ref?:any,
 *   top?:boolean, follow?:Follow }} Card
 * top : alerte signalée par l'élève, avant toute autre carte Sécurité. follow : carte qui revient tant que sa cause dure
 *   (engine/follow.js) ; sans lui, une carte faite l'est pour de bon. */
/** Geste fait sur une carte : quand, lequel (« relancer », « vu », « repondre »…), et le cran du sujet à ce moment-là
 *   (note d'une douleur, forfait terminé ou dépassé). @typedef {{ at:number, how:string, level?:number }} Gesture */
/** Suivi d'une carte qui revient : gestes déjà faits, jour du rappel si rien ne change, du nouveau depuis (`news`), cran
 *   d'aujourd'hui, et le geste que veut dire un ancien état sans `log` (`legacy`).
 * @typedef {{ gestures:Gesture[], back:string|null, news:boolean, level?:number, legacy?:string }} Follow */
/** État gardé d'une carte. done : dernier geste ; log : tous les gestes d'une carte qui revient ; snoozedUntil : « Plus
 *   tard » ; reopened : « Remettre » touché à cet instant.
 * @typedef {{ done?:number, snoozedUntil?:number, log?:Gesture[], reopened?:number }} CardState */
/** Espace de données : démo, sans coach, vrai coach, vrai élève relié à son coach. @typedef {'demo'|'solo'|'pro'|'suivi'} Ns */
/** `sid` : identité de ce monde pour la liaison (src/sync/engine.js) : remplacé, il se relit au lieu de passer pour des effacements.
 * `owner` : le compte à qui il est (src/sync/live.js). `real` (solo) : la suite d'un vrai suivi, jamais un essai né de la démo.
 * @typedef {{ v:1, ns:Ns, seed?:number, appVersion?:string, createdAt:number, sid?:string, owner?:string, real?:boolean, coach:Coach|null, clients:Client[],
 *   programs:Program[], days:Record<string, Record<string, Day>>, messages:Message[], checkins:Checkin[],
 *   decisions:Decision[], cards:Record<string,CardState>, me:{clientId:string|null},
 *   live?:LiveRun, assistant?:Record<string, AssistantTurn[]> }} World */
/** Direct de la démo (src/demo/live.js) : `elapsed` = temps du scénario déjà écoulé à `startedAt` ; `cursor` = la série
 * que l'élève fait en ce moment (`setIndex` = séries déjà notées sur cet exercice). */
/** @typedef {{ running:boolean, step:number, startedAt:number, speed:number, elapsed?:number, pausedAt?:number,
 *   cursor?:{logId:string, itemId:string, exerciseId:string, setIndex:number}|null }} LiveRun */
/** Échange privé de l'élève avec l'assistant (jamais visible par le coach, sauf « Transmettre »). pain : l'élève a parlé
 * d'une douleur (zone reconnue, sinon null) et peut la noter dans sa forme du jour ; alert : signe d'alerte reconnu (voir
 * `ALERT_KINDS` du moteur) ; alertAt : quand l'alerte a été transmise au coach (`reportAlert`), une seule fois ;
 * other : signe grave chez quelqu'un d'autre, à confirmer (« C'est de toi que tu parles ? »), otherNo : « Non » ;
 * health : la réponse propose d'ouvrir Moi › Santé (grossesse, accouchement récent) ; how : la fiche « Comment faire ? » de cet exercice ;
 * harm : quelqu'un lui fait du mal, les numéros à appeler ; ni « Transmettre », ni IA ; call : le numéro d'aide que cite la réponse ; go : l'écran où mène la réponse (`PLACES`) ; next : les questions qui viennent ensuite, à toucher ; more : répondu sur le téléphone alors que l'IA était là, « Demander à l'IA » est proposé.
 * @typedef {{ id:string, at:number, q:string, a?:string, label?:string, ai?:boolean, toCoach?:boolean,
 *   sentAt?:number, pain?:{zone:string|null}, alert?:Alert["kind"],
 *   alertAt?:number, other?:Alert["kind"], otherNo?:boolean, health?:true, how?:string, go?:string, harm?:string[], call?:string, next?:string[], more?:boolean }} AssistantTurn */

/** Forme d'une semaine dite surtout à moitié (nuit ou énergie, pas les deux) : moyennes de 1 à 3 et jours notés ; `readinessAvg`
 * n'y est alors pas. @typedef {{ sleep?:number, sleepDays?:number, energy?:number, energyDays?:number }} FormHalf */
/** @typedef {{ planned:number, done:number, adherence:number, missed:string[], tonnage:number, tonnagePrev:number,
 *   prs:{exerciseId:string, name:string, kg?:number, reps?:number}[], weightAvg?:number, weightPrevAvg?:number,
 *   weightSlope?:number, readinessAvg?:number, formHalf?:FormHalf, pains:{zone:string, score:number, date:string, note?:string, seuil?:number}[],
 *   loggedDays:number, mealsDays?:number, kcalAvg?:number, proteinAvg?:number, habits?:{ habit:string, days:number }[], deload?:boolean, prevDeload?:boolean,
 *   stopped?:number, short?:number, unnoted?:string[], waiting?:number, ahead?:number,
 *   measures?:{ id:import("../domain/measures.js").MeasureId, cm:number, was?:number, since?:string }[] }} CheckinMetrics
 * measures : tours mesurés cette semaine-là, avec la valeur d'avant (`was`, notée le `since`).
 * planned : séances prévues de la semaine entière, comme sur la fiche ; ahead : parmi elles, celles encore à venir (bilan lu avant la
 * fin de sa semaine). adherence : sur ce qui était dû, sans elles.
 * waiting : séances prévues avant la première du programme en cours (pas commencé) : ni prévues ni manquées dans le bilan.
 * unnoted : séances en présentiel que personne n'a notées (jours) : ni prévues ni manquées dans le bilan, on ne sait pas.
 * stopped : parmi les séances faites (`done`), celles arrêtées avant la fin (elles comptent : `countsForAgenda`) ; short : celles
 * faites en version courte, faute de temps.
 * deload : semaine allégée ; prevDeload : la semaine d'avant était allégée (le volume se compare alors à une semaine plus
 * légère). kcalAvg : moyenne des jours où des repas chiffrés sont notés (le résumé ne la cite qu'en mode calories ou macros). */
/** @typedef {{ type:string, [k:string]:any }} Action */
export {};
