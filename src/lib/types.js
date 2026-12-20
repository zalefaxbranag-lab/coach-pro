// @ts-check
/* Types partagés (JSDoc uniquement). Source : docs/SPEC.md §3. */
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
 *   nutrition?:{kcal:number, protein:number}, habits?:string[], billing:Billing, notes:Note[],
 *   cycle?:{enabled:boolean, regular:boolean, share:'rien'|'phase'}, tags:string[], weekly:{day:number} }} Client */
/** @typedef {{ seances:true, forme:boolean, corps:boolean, nutrition:boolean, photos:boolean, cycle:'rien'|'phase',
 *   grantedAt:number, lastCoachView?:Record<string,number> }} Consent */
/** @typedef {{ answers:Record<string,boolean>, date:string, flagged:boolean, coachAck?:number,
 *   zones:{zone:string, since:string, note?:string}[] }} Health */
/** @typedef {{ formula:'mensuel'|'forfait'|'seance', price:number, sessionsTotal?:number, sessionsUsed?:number,
 *   start:string, nextDue?:string, payments:Payment[] }} Billing */
/** @typedef {{ id:string, date:string, amount:number, status:'paye'|'en_attente'|'en_retard', label:string }} Payment */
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
 *   assistant?:Record<string, AssistantTurn[]> }} World */
/** Échange privé de l'élève avec l'assistant (jamais visible par le coach, sauf « Transmettre »)
 * @typedef {{ id:string, at:number, q:string, a?:string, label?:string, ai?:boolean, toCoach?:boolean,
 *   sentAt?:number }} AssistantTurn */

/** @typedef {{ planned:number, done:number, adherence:number, missed:string[], tonnage:number, tonnagePrev:number,
 *   prs:{exerciseId:string, name:string, kg?:number, reps?:number}[], weightAvg?:number, weightPrevAvg?:number,
 *   weightSlope?:number, readinessAvg?:number, pains:{zone:string, score:number, date:string}[],
 *   loggedDays:number, mealsDays?:number, kcalAvg?:number, proteinAvg?:number }} CheckinMetrics */
/** @typedef {{ type:string, [k:string]:any }} Action */
export {};
