// @ts-check
/**
 * File « À traiter » du coach : cartes calculées (jamais stockées ; seul leur état l'est dans `world.cards`).
 * Rangs : 1 Sécurité, 2 Question sans réponse, 3 Bilan à valider, 4 Décrochage, 5 Décision à approuver,
 * 6 Bravo, 7 Activité. Chaque carte dit pourquoi elle est là. Identifiants stables, dérivés de la cause.
 * Consentements respectés : une donnée non partagée ne crée pas de carte.
 */
import { fmtDM } from "../lib/dates.js";
import { eur, plural, joinFr, cap as capFirst } from "../lib/format.js";
import { fmtKg, num } from "./util.js";
import { hash } from "../lib/rng.js";
import { agenda, scheduleOf, progressOf } from "./agenda.js";
import { rapidLoss } from "./metrics.js";
import { painOf, zoneAu, zoneLe, longPain, isSeverePain } from "./readiness.js";
import { openLog } from "./util.js";
import { rulesOf, clientOf, daysOf, programFor, todayOf, tzOf, coachTzOf, at, shift, gap, dn, kn, logsOf, setsOf, countsForAgenda, isNum, isKey, variant, mondayDn, dayKeyOf, endDot, replyHoursOf, awaitingInvite, dayWord } from "./util.js";
import { getExercise } from "../domain/exercises.js";
import { lastActivityAt, isAck, streakWeeks, clientState, answersStudent } from "./state.js";
import { deNom, deJour, lateTxt, momentTxt, whenTxt, jourTxt, setTxt, low, exName, doneOf } from "./words.js";
import { arr } from "./ops.js";
import { freshCheckin, decisionTitle, deloadWeek } from "./checkin.js";
import { bilansReviewMinutes } from "./autopilot.js";
import { recordsOfDay, recordsWord, recordsSentence, recordsList } from "./records.js";
import { activeAlertsOf, alertTitle, alertWhy, clearanceWait } from "./alerts.js";
import { HEALTH_SHORT, flaggedAnswers, needsClearance } from "../domain/health.js";
import { forfaitUsage, forfaitUsedText, forfaitEndFor } from "./forfait.js";
import { absenceCharge } from "./charges.js";
import { fmtShort } from "../lib/dates.js";
import { resumedOn } from "./pause.js";
import { aloneSince, aloneWords, withCoachSince } from "./fiche.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Card} Card */
/** @typedef {import("../lib/types.js").Message} Message */
/** @typedef {import("../lib/types.js").Checkin} Checkin */

/**
 * Cartes montrées d'emblée dans « À traiter » (N-01) : la vue replie les suivantes derrière « Encore N sujets », qui
 * dit ce qu'elles contiennent (paiements et montant compris). Le moteur, lui, ne coupe jamais la file : un plafond
 * silencieux cachait des impayés et faisait passer des élèves en retard pour « Tout roule ».
 */
export const MAX_CARDS = 12;
const RANK = { securite: 1, question: 2, bilan: 3, decrochage: 4, decision: 5, bravo: 6, activite: 7 };

/** @param {string} s @param {number} n */
const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/**
 * @param {Client} c @param {Card["type"]} type @param {string} id @param {string} title @param {string} why @param {number} atTs
 * @param {Card["actions"]} actions @param {any} ref @returns {Card}
 */
const card = (c, type, id, title, why, atTs, actions, ref) => ({ id, clientId: c.id, type, rank: RANK[type], title, why, at: atTs, actions, ref });

/** Forfait « bientôt fini », même règle pour la file et l'écran Activité : au plus 3 séances restantes et fin dans les
 * 14 jours (dernière séance prévue par l'agenda, sinon estimée : `forfaitEndFor`). Terminé ou dépassé compte aussi. */
export const FORFAIT_SOON_LEFT = 3, FORFAIT_SOON_DAYS = 14;
/** @param {number} left séances restantes (0 ou moins : terminé) @param {number} daysToEnd jours jusqu'à la fin estimée */
export const forfaitSoon = (left, daysToEnd) => left <= 0 || (left <= FORFAIT_SOON_LEFT && daysToEnd <= FORFAIT_SOON_DAYS);

/**
 * Cartes d'un élève (avant tri, regroupement et masquage).
 * @param {World} world @param {Client} c @param {number} now @param {Map<string, Message[]>} msgsBy @returns {Card[]}
 */
function cardsFor(world, c, now, msgsBy) {
  /** @type {Card[]} */
  const out = [];
  const first = c.firstName || "Ton élève";
  const active = !c.status || c.status === "actif";
  const days = daysOf(world, c.id);
  const today = todayOf(c, now);
  const tz = tzOf(c);
  const R = rulesOf(world, c.id);
  // Seuil de douleur propre à cet élève (CP-31) : la carte le dit, pour que le coach sache quelle règle a joué.
  const ownSeuil = R.painThreshold !== rulesOf(world).painThreshold;
  const consent = c.consent || /** @type {any} */ ({});
  const coachWord = "Vu avec " + first;
  const cap = (/** @type {number} */ t) => Math.min(now, t);
  // ---------- 7. Activité : paiements (même en pause)
  const b = c.billing;
  for (const p of b ? arr(b.payments) : []) {
    if (!p || p.status === "paye" || typeof p.date !== "string") continue;
    const late = gap(p.date, today);
    if (!(p.status === "en_retard" || (p.status === "en_attente" && late > 7))) continue;
    // Une seule formule partout : « Thomas : 150 € en retard de 12 jours ». Rangée avec les décisions (rang 5) :
    // de l'argent dû passe avant les bravos.
    out.push({ ...card(c, "activite", `c-act-pay-${p.id}`, `${first} : ${lateTxt(p.amount, late)}`,
      endDot(`${p.label ? `${p.label.charAt(0).toUpperCase()}${p.label.slice(1)}, échéance` : "Échéance"} du ${fmtDM(p.date)}`),
      cap(at(shift(p.date, 7), 9, 0, tz)), [{ id: "paye", label: "Marquer payé", primary: true }, { id: "relancer", label: "Relancer" }, { id: "plus_tard", label: "Plus tard" }],
      { kind: "paiement", paymentId: p.id, amount: p.amount, date: p.date, ...(p.restOf ? { rest: true } : {}) }), rank: RANK.decision });
  }
  // ---------- 7. Activité : reprise prévue d'un suivi en pause, dès le jour dit (la reprise reste un geste du coach).
  // Rangée avec les décisions (rang 5), comme l'argent dû : la date promise au coach (« la file te le rappellera ce
  // jour-là ») ne passe pas derrière les bravos (N-03).
  if (c.status === "en_pause" && isKey(c.pausedUntil) && /** @type {string} */ (c.pausedUntil) <= today) {
    const day = /** @type {string} */ (c.pausedUntil);
    out.push({ ...card(c, "activite", `c-act-reprise-${c.id}-${day}`, `${first} : reprise prévue ${day === today ? "aujourd'hui" : `le ${fmtDM(day)}`}`,
      `Son suivi est ${day === today ? "en pause" : `toujours en pause, date de reprise passée (le ${fmtDM(day)})`}. Reprends-le : son programme et les rappels repartent, et un mot s'ajoute à votre fil. Pour repousser, change la date depuis sa fiche.`,
      cap(at(day, 8, 0, tz)), [{ id: "reprendre", label: "Reprendre le suivi", primary: true }, { id: "ouvrir", label: "Ouvrir la fiche" }, { id: "plus_tard", label: "Plus tard" }],
      { kind: "reprise", until: day }), rank: RANK.decision });
  }
  // ---------- 7. Activité : l'élève a arrêté son suivi (K2), pendant 14 jours
  if (c.status === "termine" && c.endedBy === "eleve" && isNum(c.endedAt) && c.endedAt <= now && now - c.endedAt < 14 * 86400000) {
    const pays = b ? arr(b.payments).filter(p => p && p.status !== "paye").length : 0;
    const more = (forfaitUsage(b) || { over: 0 }).over; // séances au-delà du forfait : dues, même après son départ
    out.push(card(c, "activite", `c-act-left-${c.id}-${c.endedAt}`, `${first} a arrêté son suivi`,
      `Arrêté ${whenTxt(c.endedAt, now, tz)}, depuis son app. Son historique reste dans sa fiche.${b && b.formula === "mensuel" && b.price > 0 ? " Pense à arrêter son abonnement." : ""}${pays ? ` ${pays > 1 ? `${pays} paiements` : "Un paiement"} encore en attente.` : ""}${more ? ` ${plural(more, "séance")} au-delà du forfait, encore ${more > 1 ? "dues" : "due"}.` : ""}`,
      cap(c.endedAt), [{ id: "vu", label: "Vu", primary: true }, { id: "ouvrir", label: "Ouvrir la fiche" }], { kind: "depart", endedAt: c.endedAt }));
  }
  // ---------- 1. Sécurité : alerte signalée par l'élève (K1), quel que soit le consentement « forme », en tête de file
  for (const date of [today, shift(today, -1)]) {
    for (const al of activeAlertsOf(days[date])) {
      const logs = logsOf(days[date]);
      const stopped = logs.some(l => l.id === al.logId && l.stopReason === al.kind) || logs.some(l => l.stopReason === al.kind && isNum(l.endedAt) && Math.abs(l.endedAt - al.at) < 60000);
      const x = card(c, "securite", `c-sec-alert-${al.id}`, alertTitle(al.kind, first), alertWhy(al.kind, momentTxt(al.at, now, tz), stopped, first, al.note), cap(al.at),
        [{ id: "repondre", label: "Écrire", primary: true }, { id: "vu", label: coachWord }, { id: "ouvrir", label: "Ouvrir la fiche" }],
        { kind: "alerte", alertId: al.id, alertKind: al.kind, date, ...(al.logId ? { logId: al.logId } : {}), ...(al.note ? { note: al.note } : {}) });
      x.top = true;
      out.push(x);
    }
  }
  if (!active || awaitingInvite(c, days)) return out;
  const program = programFor(world, c.id);
  // ---------- 7. Activité : l'élève vient d'ouvrir son invitation (K11), pendant 3 jours
  const jAt = c.invite && isNum(c.invite.joinedAt) ? c.invite.joinedAt : null;
  if (jAt !== null && jAt <= now && now - jAt < 3 * 86400000 && world.coach) {
    out.push(card(c, "activite", `c-act-joined-${c.id}-${jAt}`, `${first} a rejoint ton suivi`,
      `Invitation ouverte ${momentTxt(jAt, now, tz)}.${program ? ` Programme : ${program.name}.` : " Pas encore de programme : prépare le sien."}`,
      cap(jAt), program ? [{ id: "repondre", label: "Lui écrire", primary: true }, { id: "vu", label: "Vu" }] : [{ id: "ouvrir", label: "Préparer son programme", primary: true }, { id: "vu", label: "Vu" }],
      { kind: "arrivee", joinedAt: jAt }));
  }
  // ---------- 7. Activité : fin de programme (K7), quand il reste 7 jours ou moins (ou c'est dépassé) ; rien si le cycle
  // suivant est déjà prévu (`nextProgram`)
  const pp = program && !c.nextProgram ? progressOf(c, program, today, days) : null;
  if (program && pp && (pp.over || pp.daysLeft <= 7)) {
    const since = gap(pp.endsOn, today);
    const prog = `Programme ${deNom(first)}`;
    const title = pp.over ? (since === 1 ? `${prog} terminé hier` : `${prog} terminé depuis ${since} jours`)
      : pp.daysLeft === 0 ? `${prog} se termine aujourd'hui` : pp.daysLeft === 1 ? `${prog} terminé demain` : `${prog} terminé dans ${pp.daysLeft} jours`;
    const src = program.templateId || program.id;
    out.push(card(c, "activite", `c-act-fin-${program.id}-${pp.endsOn}`, title,
      `${endDot(`${program.name} : semaine ${pp.week} sur ${pp.weeks}, ${pp.over ? "terminé le" : "fin le"} ${fmtDM(pp.endsOn)}`)} Prépare la suite : un nouveau cycle, ou 4 semaines de plus.`,
      cap(at(shift(pp.endsOn, -7), 8, 0, tz)),
      [{ id: "nouveau_cycle", label: "Nouveau cycle", primary: true }, { id: "prolonger", label: "Prolonger de 4 semaines" }, { id: "plus_tard", label: "Plus tard" }],
      { kind: "fin_programme", programId: program.id, ...(program.templateId ? { templateId: program.templateId } : {}), endsOn: pp.endsOn, daysLeft: pp.daysLeft, over: pp.over,
        week: pp.week, weeks: pp.weeks, assignPath: `#/coach/assigner/${encodeURIComponent(src)}?eleve=${encodeURIComponent(c.id)}&cycle=1` }));
  }
  // ---------- 7. Activité : absence en présentiel (K8), 7 derniers jours ; rien n'est décalé, le coach décide
  if (program && withCoachSince(c, shift(today, -7))) {
    const ag = agenda(c, program, days, R, now, { decisions: world.decisions });
    const b = c.billing;
    const charge = b && b.formula === "forfait" ? "Décompter du forfait" : b && b.formula === "seance" && b.price > 0 ? "Facturer la séance" : "";
    for (const d of ag.days) {
      if (!d.absent || d.sick || d.date >= today || gap(d.date, today) > 7) continue;
      const dw = dayWord(d.date, today);
      const title = c.sex === "F" ? `${first} n'est pas venue ${dw}` : c.sex === "M" ? `${first} n'est pas venu ${dw}` : `${first} : pas de séance notée ${dw}`;
      const noter = c.sex === "F" ? "Elle est venue : noter la séance" : c.sex === "M" ? "Il est venu : noter la séance" : "Séance faite : la noter";
      // Le même compte que la carte forfait, Activité et la fiche (forfait.js), absences déjà décomptées comprises.
      const fu = forfaitUsage(b);
      const rest = fu ? fu.total - fu.used : null;
      const left = rest === null ? "" : rest < 0 ? ` Déjà ${plural(-rest, "séance")} au-delà du forfait de ${b && b.sessionsTotal}.`
        : ` Forfait : ${plural(rest, "séance restante", "séances restantes")} sur ${b && b.sessionsTotal}.`;
      // Déjà comptée (paiement encaissé, carte remise dans la file) : on le dit, et rien ne se compte deux fois (C01).
      const ch = absenceCharge(c, d.date);
      const already = !ch ? "" : ch.by !== "paiement" ? "Déjà décomptée du forfait. " : `Déjà ${!ch.paid ? "facturée" : ch.payments.some(p => p.status !== "paye") ? "payée en partie" : "payée"} (${eur(ch.amount)}). `;
      out.push(card(c, "activite", `c-act-abs-${c.id}-${d.date}`, title,
        `${already}Séance en présentiel prévue : ${d.name || "Séance"}. Rien n'est noté, et rien n'est décalé : tu choisis la suite.${left}`,
        cap(at(shift(d.date, 1), 8, 0, tz)),
        [{ id: "noter", label: noter, primary: true }, ...(charge && !ch ? [{ id: "decompter", label: charge }] : []), { id: "vu", label: "Vu" }],
        { kind: "absence", date: d.date, sessionId: d.sessionId, sessionName: d.name || "Séance" }));
    }
  }
  // ---------- 1. Sécurité
  if (c.health && c.health.flagged && !c.health.coachAck) {
    // Chaque réponse telle qu'elle a été donnée (« oui », ou « je ne sais pas ») ; feu vert attendu : séances douces.
    const said = flaggedAnswers(c.health);
    const names = (/** @type {string[]} */ ids) => `${joinFr(ids.slice(0, 3).map(id => HEALTH_SHORT[id]))}${ids.length > 3 ? ` et ${plural(ids.length - 3, "autre")}` : ""}`;
    const list = [said.yes.length || !said.unsure.length ? `Oui à : ${said.yes.length ? names(said.yes) : "une question"}` : "", said.unsure.length ? `Ne sait pas pour : ${names(said.unsure)}` : ""].filter(Boolean).join(". ");
    const t = c.invite && isNum(c.invite.joinedAt) && dayKeyOf(c.invite.joinedAt, tz) === c.health.date ? c.invite.joinedAt : at(c.health.date || today, 9, 0, tz);
    // Feu vert attendu : la règle unique du moteur (questionnaire et signe grave signalé, NE-01).
    const wait = clearanceWait(c, days)
      ? "En attendant le feu vert d'un médecin, ses séances restent douces (marche et mobilité, sans charge) ; note-le dans sa fiche quand il arrive."
      : `Ses séances ne sont pas bloquées : son app lui a donné un conseil pour ${said.unsure.length ? "chaque réponse" : "chaque « oui »"}.`;
    out.push(card(c, "securite", `c-sec-health-${c.id}-${c.health.date}`, `${first} a répondu « ${said.word} » au questionnaire santé`,
      `${list}. ${wait} Confirme que tu en as tenu compte.`,
      cap(t), [{ id: "vu", label: coachWord, primary: true }, { id: "repondre", label: "Répondre" }, { id: "ouvrir", label: "Voir les réponses" }],
      { kind: "sante", date: c.health.date }));
  }
  // Douleur à partir du seuil du coach : un signal de sécurité, transmis quel que soit le consentement « forme » (comme
  // les alertes K1). L'élève le lit dans « J'ai mal » et dans « Ce que {coach} voit ». Sous le seuil, et pour la douleur
  // qui dure (elle compte aussi les jours sous le seuil), le consentement décide.
  for (const date of [today, shift(today, -1)]) {
    const day = days[date];
    const p = painOf(day && day.readiness);
    if (!p) continue;
    // Douleur forte (8/10 ou plus, ou blessure décrite) : toujours transmise, même sous le seuil du coach.
    const severe = isSeverePain(p.score, p.note);
    if (p.score < R.painThreshold && !severe) continue;
    const logs = logsOf(day);
    const subs = logs.flatMap(l => arr(l.subs).filter(s => s && /douleur/i.test(s.why || "")).map(s => ({ ...s, logId: l.id })));
    const pAt = arr(world.messages).filter(m => m && m.clientId === c.id && m.from === "app" && m.ref && m.ref.id === `pain_${date}_${p.zone}`).reduce((x, m) => Math.max(x, m.at), 0)
      || (day.readiness && isNum(day.readiness.at) ? day.readiness.at : at(date, 9, 0, tz));
    const during = logs.some(l => isNum(l.startedAt) && l.startedAt <= pAt && (!isNum(l.endedAt) || l.endedAt >= pAt));
    const coachAlt = subs.filter(s => s.to);
    const stopped = logs.some(l => l && /** @type {any} */ (l).stopReason === "douleur");
    let why = severe
      ? `Douleur forte signalée ${during || stopped ? "pendant la séance" : momentTxt(pAt, now, tz)} : ${stopped ? "séance arrêtée, aucun exercice remplacé" : "pas de séance aujourd'hui"}. L'app lui a dit : repos, froid, et se faire examiner aujourd'hui si ça gonfle, bloque, a craqué ou ne porte plus.`
      : `Douleur signalée ${during ? "pendant la séance" : momentTxt(pAt, now, tz)}, ${ownSeuil
        ? `${p.score > R.painThreshold ? "au-dessus du" : "au"} seuil fixé pour ${first} (${R.painThreshold}/10)`
        : `${p.score > R.painThreshold ? "au-dessus de" : "à"} ton seuil (${R.painThreshold}/10)`}.`;
    if (severe) { /* rien n'est remplacé : la séance s'arrête */ } else if (coachAlt.length) {
      // L'exercice en cours d'abord, sinon le premier hors échauffement.
      const doing = new Set(logs.flatMap(l => setsOf(l).map(x => x.itemId)));
      const s = coachAlt.find(x => doing.has(x.itemId)) || coachAlt.find(x => { const e = getExercise(x.from); return !e || e.region !== "mobilite"; }) || coachAlt[0];
      const swap = `${exName(s.from)} → ${low(exName(s.to))}${/prévue par/.test(s.why || "") ? ", l'alternative que tu as prévue" : ""}`;
      why += coachAlt.length > 1 ? ` ${coachAlt.length} exercices remplacés, dont ${swap}.` : ` Exercice remplacé : ${swap}.`;
    } else if (subs.length) why += " Exercice retiré, aucune alternative prévue.";
    else why += date === today && !logs.some(countsForAgenda) ? " La séance du jour passe en mode prudent." : "";
    if (p.note) { const t = cut(p.note.replace(/\s+/g, " "), 120); why += ` ${first} précise : « ${t} »${/[.!?…]$/.test(t) ? "" : "."}`; }
    const live = openLog(day);
    const actions = live
      ? [{ id: "repondre", label: "Répondre", primary: true }, { id: "remplacer", label: "Changer l'exercice" }, { id: "vu", label: coachWord }]
      : [{ id: "repondre", label: "Répondre", primary: true }, { id: "vu", label: coachWord }, { id: "ouvrir", label: "Ouvrir la fiche" }];
    out.push(card(c, "securite", `c-sec-pain-${c.id}-${date}-${p.zone}`, severe ? `${first} : douleur forte ${zoneAu(p.zone)} (${p.score}/10)` : `${first} a mal ${zoneAu(p.zone)} (${p.score}/10)`, why, cap(pAt), actions,
      { kind: "douleur", date, zone: p.zone, score: p.score, logId: live ? live.id : subs.length ? subs[0].logId : undefined, subs: subs.map(s => ({ itemId: s.itemId, from: s.from, to: s.to })), alertId: `pain_${date}_${p.zone}`, ...(p.note ? { note: p.note } : {}) }));
    break;
  }
  if (consent.forme !== false) {
    const lp = longPain(days, today);
    if (lp) {
      const n = gap(lp.since, today) + 1;
      out.push(card(c, "securite", `c-sec-long-${c.id}-${lp.zone}-${lp.since}`, `${first} : douleur ${zoneAu(lp.zone)} depuis ${n} jours`,
        `Signalée depuis le ${fmtDM(lp.since)}, jusqu'à ${lp.max}/10. Au-delà de 7 jours, conseille d'en parler à un professionnel de santé.`,
        cap(at(lp.last, 9, 0, tz)), [{ id: "repondre", label: "Répondre", primary: true }, { id: "vu", label: coachWord }, { id: "ouvrir", label: "Ouvrir la fiche" }],
        { kind: "douleur_longue", zone: lp.zone, since: lp.since, max: lp.max }));
    }
  }
  if (consent.corps !== false) {
    const rl = rapidLoss(days, today);
    if (rl) {
      out.push(card(c, "securite", `c-sec-loss-${c.id}-${kn(mondayDn(dn(today)))}`, `${first} perd du poids vite`,
        `−${num(rl.rate * 100, 1)} % par semaine sur 3 semaines (${fmtKg(rl.from)} → ${fmtKg(rl.to)}). Au-delà de 1 %, mieux vaut ralentir.`,
        cap(at(today, 7, 0, tz)), [{ id: "ouvrir", label: "Ouvrir la fiche", primary: true }, { id: "repondre", label: "Écrire" }, { id: "vu", label: "Vu" }],
        { kind: "perte", rate: rl.rate, from: rl.from, to: rl.to }));
    }
  }
  // ---------- 2. Question sans réponse
  const msgs = msgsBy.get(c.id) || [];
  let lastCoach = 0;
  // Un message groupé (`broadcast`) ne répond à personne en particulier, une réponse de bilan parle du bilan (CR-03) :
  // la question reste ouverte (même règle que `unansweredOf`).
  for (const m of msgs) if (answersStudent(m) && m.at <= now && m.at > lastCoach) lastCoach = m.at;
  // Un message qui a levé une alerte encore active (signe grave écrit) est porté par la carte Sécurité (rang 1, sans
  // « Plus tard ») : il ne fait pas, en plus, une carte « Question » à 24 h. Retirée, l'alerte rend le message à la file.
  const alertMsgs = new Set([today, shift(today, -1)].flatMap(d => activeAlertsOf(days[d]).map(x => x.msgId).filter(Boolean)));
  const underAlert = (/** @type {any} */ m) => alertMsgs.has(m.id);
  const pending = msgs.filter(m => m.from === "eleve" && m.at > lastCoach && m.at <= now && ["texte", "vocal", "photo"].includes(m.kind) && !(m.kind === "texte" && isAck(m.text)) && !underAlert(m));
  if (pending.length) {
    const f = pending[0], l = pending[pending.length - 1];
    const kind = pending.some(m => m.kind === "texte") ? "texte" : f.kind;
    const title = f.toCoach ? `${first} : question transmise par l'assistant` : kind === "vocal" ? `${first} t'a envoyé une note vocale` : kind === "photo" ? `${first} t'a envoyé une photo` : `${first} t'a écrit`;
    // Extrait : le dernier message, de préférence une question.
    const texts = pending.filter(m => m.text).reverse();
    const txt = (texts.find(m => /\?/.test(m.text || "")) || texts[0] || {}).text || "";
    const excerpt = txt ? `« ${cut(txt.replace(/\s+/g, " "), 90)} » ` : kind === "vocal" && isNum(f.sec) ? `Note vocale de ${Math.floor(f.sec / 60)}:${String(f.sec % 60).padStart(2, "0")}. ` : "";
    out.push(card(c, "question", `c-q-${l.id}`, pending.length > 1 ? `${title} (${pending.length} messages)` : title,
      `${excerpt}Sans réponse depuis ${momentTxt(f.at, now, tz)}.`, f.at,
      // « Pas besoin de réponse » (un « Merci ! », une info) : la carte s'en va, et c'est dit tel quel. Pour répondre plus
      // tard, « Plus tard » la fait revenir avant l'échéance promise.
      [{ id: "repondre", label: "Répondre", primary: true }, { id: "vu", label: "Pas besoin de réponse" }, { id: "plus_tard", label: "Plus tard" }],
      { messageIds: pending.map(m => m.id), excerpt: txt ? cut(txt, 200) : "", allText: cut(texts.slice().reverse().map(m => String(m.text).replace(/\s+/g, " ")).join(" / "), 1500),
        firstAt: f.at, kind, ...replyRef(world, f.at) }));
  }
  // ---------- 3. Bilans à valider
  for (const chk of arr(world.checkins)) {
    if (!chk || chk.clientId !== c.id || chk.status !== "a_valider") continue;
    const m = freshCheckin(world, chk, now).metrics || /** @type {any} */ ({});
    const bits = [];
    if (isNum(m.planned) && m.planned > 0) bits.push(doneOf(m.done, m.planned));
    else if (isNum(m.done)) bits.push(plural(m.done, "séance"));
    if (isNum(m.weightAvg) && isNum(m.weightPrevAvg)) { const d = Math.round((m.weightAvg - m.weightPrevAvg) * 10) / 10; bits.push(`poids ${d > 0 ? "+" : d < 0 ? "−" : "±"}${num(Math.abs(d), 1)} kg`); }
    if (Array.isArray(m.prs) && m.prs.length) bits.push(plural(m.prs.length, "record"));
    const nProp = arr(chk.proposals).filter(id => { const d = arr(world.decisions).find(x => x && x.id === id); return d && d.status === "proposee" && !proposalExpired(d, today); }).length;
    const sub = /** @type {any} */ (chk).submittedAt;
    const ans = chk.answers ? "Réponses reçues." : "Pas encore de réponses.";
    out.push(card(c, "bilan", `c-bilan-${chk.id}`, `Bilan ${deNom(first)} à valider`,
      `Semaine du ${fmtDM(chk.week)} : ${bits.join(", ") || "rien de noté"}.${nProp ? ` ${nProp > 1 ? `${nProp} propositions` : "Une proposition"} à valider.` : ""} ${ans}`,
      cap(isNum(sub) ? sub : at(dueFor(c, chk.week), 8, 0, tz)), [{ id: "ouvrir", label: "Ouvrir le bilan", primary: true }, { id: "plus_tard", label: "Plus tard" }],
      { checkinId: chk.id, week: chk.week, due: dueFor(c, chk.week) }));
  }
  // ---------- 4. Décrochage (pas en présentiel : le coach voit l'élève)
  if (program && c.format !== "presentiel" && c.since && gap(c.since, today) >= 3) {
    const sickRecent = [0, 1, 2].some(i => days[shift(today, -i)] && days[shift(today, -i)].sick);
    const last = lastActivityAt(world, c, now);
    const lastDay = last ? dayKeyOf(last, tz) : c.since;
    // Après une pause du suivi, le silence se compte depuis la reprise (src/engine/pause.js) ; après un passage à distance,
    // depuis ce jour-là : avant, c'est le coach qui notait (`aloneSince`).
    const back = resumedOn(c, today), alone = aloneSince(c);
    const since = [back, alone].filter(x => !!x && x > lastDay).sort().pop() || null, moved = !!since && since !== back;
    const silent = gap(since || lastDay, today);
    const ag = agenda(c, program, days, R, now, { decisions: world.decisions });
    const past = ag.days.filter(d => d.date < today && d.kind === "seance" && !d.absent && (d.status === "faite" || d.status === "manquee"));
    let streak = 0;
    for (let i = past.length - 1; i >= 0 && past[i].status === "manquee"; i--) if (!past[i].sick) streak++;
    const missed = past.filter(d => d.status === "manquee" && !d.sick && d.date > lastDay).map(d => d.date);
    const souple = ag.schedule.mode === "souple";
    const perWeek = ag.schedule.perWeek || 3;
    const hit = !sickRecent && ((silent >= 3 && missed.length >= 1) || streak >= 2 || (souple && silent >= Math.max(4, Math.ceil(7 / perWeek) + 1)));
    if (hit) {
      const title = silent >= 3 ? (since ? `${first} n'a rien noté depuis ${moved ? aloneWords(c) : "la reprise"}, il y a ${silent} jours` : `${first} n'a rien noté depuis ${silent} jours`) : `${first} a raté ${streak} séances de suite`;
      const lastTxt = last ? endDot(`Dernière saisie ${jourTxt(lastDay, today)}${moved ? ", avant ce changement" : since ? `, avant la pause ; suivi repris ${jourTxt(since, today)}` : ""}`) : "Aucune saisie pour l'instant.";
      const mTxt = missed.length ? ` ${endDot(`${missed.length > 1 ? "Séances manquées" : "Séance manquée"} : ${joinFr(missed.slice(-3).map(d => jourTxt(d, today)))}`)}` : "";
      // Âge de la carte = celui de l'événement (dernière saisie), pas l'heure du calcul de la file.
      out.push(card(c, "decrochage", `c-dec-${c.id}-${lastDay}`, title, `${lastTxt}${mTxt}`,
        cap(last || at(lastDay, 8, 0, tz)),
        [{ id: "relancer", label: "Relancer", primary: true }, { id: "ouvrir", label: "Ouvrir la fiche" }, { id: "plus_tard", label: "Plus tard" }],
        { lastActivityAt: last, missed, days: silent }));
    }
  }
  // ---------- 5. Décisions à approuver (une semaine allégée dont la semaine est passée n'est plus proposée)
  const props = arr(world.decisions).filter(d => d && d.clientId === c.id && d.status === "proposee" && !proposalExpired(d, today));
  const prog = props.filter(d => d.family === "progression");
  for (const d of props.filter(x => x.family !== "progression")) {
    out.push(card(c, "decision", `c-decision-${d.id}`, `${first} : ${low(decisionTitle(d))} ?`, d.why, cap(d.at),
      [{ id: "approuver", label: "Approuver", primary: true }, { id: "refuser", label: "Refuser" }, { id: "ouvrir", label: "Voir le détail" }], { decisionId: d.id, kind: d.kind }));
  }
  if (prog.length === 1) {
    const d = prog[0];
    out.push(card(c, "decision", `c-decision-${d.id}`, `Hausse de charge pour ${first}`, `${d.title}. ${d.why}`, cap(d.at),
      [{ id: "approuver", label: "Approuver", primary: true }, { id: "refuser", label: "Refuser" }, { id: "ouvrir", label: "Voir le détail" }], { decisionId: d.id, kind: d.kind }));
  } else if (prog.length > 1) {
    const ids = prog.map(d => d.id).sort();
    out.push(card(c, "decision", `c-prog-${c.id}-${hash(ids.join("|")).toString(36)}`, `${prog.length} hausses de charge pour ${first}`,
      `${joinFr(prog.slice(0, 3).map(d => d.title))}${prog.length > 3 ? "…" : ""}. Selon ta règle de progression.`, cap(Math.max(...prog.map(d => d.at))),
      [{ id: "approuver", label: "Tout approuver", primary: true }, { id: "refuser", label: "Tout refuser" }, { id: "ouvrir", label: "Voir le détail" }], { decisionIds: ids, kind: "hausse_charge" }));
  }
  // ---------- 6. Bravo : les records du jour (ou d'hier), chacun cité, comptés comme la fiche et le fil (records.js, NC-09)
  for (const date of [today, shift(today, -1)]) {
    const recs = recordsOfDay(days[date]);
    if (!recs.length) continue;
    const r0 = recs[0];
    const recAt = recs.reduce((x, r) => Math.max(x, isNum(r.at) ? r.at : 0), 0) || at(date, 18, 0, tz);
    out.push(card(c, "bravo", `c-bravo-pr-${c.id}-${date}`, `${first} a battu ${recordsWord(recs.length)}`,
      recordsSentence(recs, date === today ? "aujourd'hui" : "hier"), cap(recAt),
      [{ id: "feliciter", label: "Féliciter", primary: true }, { id: "vu", label: "Vu" }],
      { kind: "record", date, exerciseId: r0.exerciseId, kg: r0.kg, reps: r0.reps, sec: r0.sec,
        records: recs.map(r => ({ exerciseId: r.exerciseId, kg: r.kg, reps: r.reps, sec: r.sec })) }));
    break;
  }
  if (program && scheduleOf(program).mode === "fixe") {
    const ag = agenda(c, program, days, R, now, { decisions: world.decisions });
    const st = streakWeeks(ag);
    if (st === 4 || st === 8) {
      const lastMon = kn(mondayDn(dn(today)) - 7);
      out.push(card(c, "bravo", `c-bravo-streak-${c.id}-${st}w-${lastMon}`, `${first} : ${st} semaines sans manquer`,
        `${st} semaines d'affilée avec toutes les séances prévues.`, cap(at(shift(lastMon, 7), 6, 0, tz)),
        [{ id: "feliciter", label: "Féliciter", primary: true }, { id: "vu", label: "Vu" }], { kind: "regularite", weeks: st }));
    }
  }
  // ---------- 7. Activité : forfait qui se termine, terminé ou dépassé. Les séances faites au-delà du forfait sont dites
  // telles quelles (dues, jamais plafonnées). Terminé : autre carte que « bientôt fini » (un « Vu » sur l'une ne cache
  // pas l'autre) ; un renouvellement (nouveau `start`) en fait de nouvelles.
  // Compte et fin du forfait : ceux de l'écran Activité et de la fiche (forfait.js). La fin vient de l'agenda quand il
  // place la dernière séance (« Dernière séance prévue sam. 26 déc. »), sinon d'une estimation (« fin vers le … »).
  const fu = forfaitUsage(b);
  if (b && fu) {
    const { total, used, over } = fu;
    const left = total - used;
    const fe = forfaitEndFor(world, c, now, left);
    const end = fe ? fe.date : today;
    if (forfaitSoon(left, gap(today, end))) {
      const counted = forfaitUsedText(fu);
      const usedTxt = `${counted[0].toUpperCase()}${counted.slice(1)}`;
      const title = `Forfait ${deNom(first)} : ${left > 0 ? plural(left, "séance restante", "séances restantes") : over > 0 ? `${plural(over, "séance")} au-delà` : "terminé"}`;
      const why = left > 0 ? `${usedTxt}. ${endDot(fe && fe.planned ? `Dernière séance prévue ${fmtShort(end)}` : `À ce rythme, fin vers le ${fmtDM(end)}`)}`
        : over > 0 ? `${usedTxt} : ${plural(over, "séance")} au-delà du forfait, encore ${over > 1 ? "dues" : "due"}. Pense au renouvellement.`
        : `${usedTxt}. Pense au renouvellement.`;
      out.push(card(c, "activite", `c-act-forfait-${c.id}-${b.start}${left <= 0 ? "-fin" : ""}`, title, why, cap(at(today, 6, 0, tz)),
        [{ id: "renouveler", label: "Renouveler le forfait", primary: true }, { id: "relancer", label: "Préparer un rappel" }, { id: "vu", label: "Vu" }],
        { kind: "forfait", remaining: Math.max(0, left), total, used, over, absences: fu.absences, endsAround: end, endPlanned: !!(fe && fe.planned) }));
    }
  }
  return out;
}

/**
 * Délai de réponse annoncé par le coach (K5) : `replyDelay` (son texte) et `replyBy` (instant limite, si le texte donne
 * une durée), pour « tu réponds sous 24 h · reste 4 h ».
 * @param {World} world @param {number} firstAt
 */
function replyRef(world, firstAt) {
  const coach = /** @type {any} */ (world.coach);
  if (!coach || typeof coach.replyDelay !== "string" || !coach.replyDelay) return {};
  const h = replyHoursOf(coach);
  return h ? { replyDelay: coach.replyDelay, replyBy: firstAt + h * 3600000 } : { replyDelay: coach.replyDelay };
}

/** Date du bilan (copie locale pour éviter un import circulaire). @param {Client} c @param {string} week */
function dueFor(c, week) {
  const d = c && c.weekly && Number.isInteger(c.weekly.day) && c.weekly.day >= 1 && c.weekly.day <= 7 ? c.weekly.day : 1;
  return kn(dn(week) + (d >= 5 ? d - 1 : 7 + d - 1));
}

/** @param {World} world @param {string} id @param {number} now */
const hidden = (world, id, now) => { const s = world.cards && world.cards[id]; return !!s && (isNum(s.done) || (isNum(s.snoozedUntil) && s.snoozedUntil > now)); };

/**
 * Proposition devenue sans objet : une semaine allégée visait une semaine déjà finie (bilan resté sans réponse).
 * L'approuver écrirait dans le passé (semaine annotée « allégée » après coup) : elle n'est plus proposée nulle part.
 * @param {{ kind?: string, status?: string, data?: any }|null|undefined} d @param {string} today
 */
export function proposalExpired(d, today) {
  if (!d || d.status !== "proposee" || d.kind !== "semaine_allegee" || !d.data || !isKey(d.data.week) || !isKey(today)) return false;
  return gap(d.data.week, today) > 6;
}

/**
 * File « À traiter » triée (rang, puis plus récent d'abord) et regroupée, ENTIÈRE : jamais coupée (N-01). C'est la vue
 * qui replie au-delà de `MAX_CARDS`, en disant ce qui est replié.
 * `opts.all` : les cartes reportées (« Plus tard ») ou déjà vues comprises (pour traiter une carte).
 * @param {World} world @param {number} now @param {{all?:boolean}} [opts] @returns {Card[]}
 */
export function queue(world, now, opts = {}) {
  if (!world || !Array.isArray(world.clients) || !isNum(now)) return [];
  /** @type {Map<string, Message[]>} */
  const msgsBy = new Map();
  for (const m of arr(world.messages)) {
    if (!m || typeof m.clientId !== "string") continue;
    const l = msgsBy.get(m.clientId);
    if (l) l.push(m); else msgsBy.set(m.clientId, [m]);
  }
  for (const l of msgsBy.values()) l.sort((a, b) => a.at - b.at);
  /** @type {Card[]} */
  let cards = [];
  for (const c of world.clients) {
    if (!c || typeof c.id !== "string") continue;
    try { cards.push(...cardsFor(world, c, now, msgsBy)); } catch { /* une donnée abîmée ne casse pas la file */ }
  }
  if (!opts.all) cards = cards.filter(c => !hidden(world, c.id, now));
  // Regroupement des bilans (3 ou plus → une carte)
  const bilans = cards.filter(c => c.type === "bilan");
  if (bilans.length >= 3) {
    const ids = bilans.map(c => c.ref.checkinId).sort();
    const gid = `c-bilans-${hash(ids.join("|")).toString(36)}`;
    const names = bilans.map(c => (clientOf(world, c.clientId) || { firstName: "?" }).firstName);
    const shown = names.slice(0, 3);
    cards = cards.filter(c => c.type !== "bilan");
    if (opts.all || !hidden(world, gid, now)) {
      const oldest = bilans.reduce((a, c) => (c.at < a.at ? c : a), bilans[0]);
      cards.push({ id: gid, clientId: oldest.clientId, type: "bilan", rank: RANK.bilan, title: `${bilans.length} bilans à valider`,
        why: `${joinFr(names.length > 3 ? [...shown, `${names.length - 3} autre${names.length - 3 > 1 ? "s" : ""}`] : shown)} : environ ${bilansReviewMinutes(bilans.length)} min avec le parcours des bilans.`,
        at: Math.max(...bilans.map(c => c.at)), actions: [{ id: "ouvrir", label: "Ouvrir les bilans", primary: true }, { id: "plus_tard", label: "Plus tard" }],
        ref: { checkinIds: ids, clientIds: bilans.map(c => c.clientId) } });
    }
  }
  // Alertes signalées par l'élève (K1) : en tête, avant toute autre carte Sécurité.
  cards.sort((a, b) => a.rank - b.rank || (b.top ? 1 : 0) - (a.top ? 1 : 0) || b.at - a.at || (a.id < b.id ? -1 : 1));
  return cards;
}

/**
 * Élèves actifs sans carte dans la file : « Tout roule ».
 * @param {World} world @param {number} now
 * @returns {{clientId:string, sentence:string, tone:string, icon:string}[]}
 */
export function allClear(world, now) {
  if (!world || !Array.isArray(world.clients)) return [];
  const q = queue(world, now, { all: false });
  const busy = new Set(q.flatMap(c => [c.clientId, ...(c.ref && Array.isArray(c.ref.clientIds) ? c.ref.clientIds : [])]));
  return world.clients
    .filter(c => c && (!c.status || c.status === "actif") && !busy.has(c.id))
    .map(c => { const s = clientState(world, c.id, now); return { clientId: c.id, sentence: s.sentence, tone: s.tone, icon: s.icon }; });
}

/* ================= Brouillons (modèles de phrases) ================= */

/**
 * Réponses à une difficulté citée par l'élève (mots-clés → deux tournures, une semaine sur deux : la même difficulté deux
 * semaines de suite n'a jamais la même réponse), après « Tu m'as écrit « … » : ». Troisième élément : les tournures quand
 * le coach a validé un ajustement (repris juste après par `decisionSentence`) ; « {adj} » y devient « on ajuste une
 * seule chose ».
 */
const HARD_REPLIES = /** @type {[RegExp, string[], string[]?][]} */ ([
  [/genou|dos|epaule|hanche|cheville|poignet|nuque|mollet|douleur|mal |tire|gene/, ["on garde des exercices qui ménagent la zone, et dis-moi tout de suite si la gêne revient", "j'ai gardé des exercices qui ménagent la zone, préviens-moi si ça tire encore"]],
  [/poids|balance|stagne|plateau|bouge plus/, ["c'est fréquent à ce stade, et on ne change pas tout pour autant", "la balance bouge par paliers, c'est la tendance sur le mois qui compte"], ["c'est fréquent à ce stade, {adj}", "la balance bouge par paliers, et {adj}"]],
  [/temps|charge|boulot|travail|deplacement/, ["la version express de 20 minutes suffit les jours chargés", "les jours chargés, la séance express de 20 minutes fait très bien l'affaire"]],
  [/repas|week|grignot|faim|sucre/, ["garde un repas plaisir et des protéines aux autres repas, sans culpabiliser", "un repas plus copieux ne fait pas la semaine, vise des protéines aux autres repas"]],
  [/reveil|sommeil|nuit|dors|fatigue/, ["évite la séance tardive et les écrans le soir, et on en reparle si ça dure", "les soirs de mauvaise nuit, la séance légère suffit, et on en reparle si ça continue"]],
  [/motivation|envie|moral/, ["vise juste la séance du jour, pas la semaine entière", "pense seulement à la prochaine séance, le reste suivra"]],
  [/courbature/, ["marche un peu le lendemain, ça passe plus vite", "c'est normal en début de cycle, et ça diminue vite avec la régularité"]],
]);
/** Difficulté sans mot-clé connu. */
const HARD_OTHER = ["dis-m'en un peu plus, on trouvera une solution ensemble", "raconte-moi ce qui coince, on cherchera une solution ensemble"];
/** Sans accents, en minuscules (pour les mots-clés). @param {string} s */
const plain = s => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
/** Citation sans ponctuation finale (point, deux-points, virgule…). @param {string} s */
const quote = s => `« ${s.trim().replace(/[.!…:;,\s]+$/, "")} »`;

/**
 * Phrase des décisions validées par le coach pour un bilan (« » si aucune) : nouvelle cible de calories, semaine
 * allégée ou série en plus. Deux décisions : une seule phrase (« …, et la semaine du 21 décembre sera allégée (…). »).
 * @param {World} world @param {Checkin} chk @returns {string}
 */
export function decisionSentence(world, chk) {
  return sentenceOf(decisionParts(world, chk));
}
/** Les morceaux en une phrase (« » si aucun). @param {string[]} parts */
function sentenceOf(parts) {
  if (!parts.length) return "";
  const txt = parts.join(", et ");
  return `${txt[0].toUpperCase()}${txt.slice(1)}.`;
}

/**
 * Ajustements validés par le coach pour un bilan, un morceau de phrase chacun (0, 1 ou 2).
 * @param {World} world @param {Checkin} chk @returns {string[]}
 */
function decisionParts(world, chk) {
  const ids = arr(chk && chk.proposals);
  if (!ids.length) return [];
  const all = arr(world && world.decisions);
  const decs = ids.map(id => all.find(d => d && d.id === id)).filter(d => d && (d.status === "approuvee" || d.status === "appliquee"));
  /** @type {any} */
  const cal = decs.find(d => d && d.kind === "calories" && d.data && isNum(d.data.from) && isNum(d.data.to) && Math.round(d.data.to) !== Math.round(d.data.from));
  /** @type {any} */
  const del = decs.find(d => d && d.kind === "semaine_allegee");
  const vol = decs.some(d => d && d.kind === "volume");
  const parts = [];
  if (cal) {
    const to = num(cal.data.to, 0), diff = Math.round(cal.data.to - cal.data.from);
    parts.push(diff < 0 ? `je baisse ta cible à ${to} kcal par jour (−${num(-diff, 0)}) à partir de demain` : `j'augmente ta cible à ${to} kcal par jour (+${num(diff, 0)}) à partir de demain`);
  }
  // Semaine allégée : sa semaine en date absolue (« la semaine du 21 décembre »), jamais « la semaine prochaine » :
  // un bilan validé en retard annoncerait une autre semaine que celle décidée (CR-07).
  if (del) {
    const wk = deloadWeek(del.data && del.data.week) || "ta prochaine semaine";
    parts.push(parts.length ? `${wk} sera allégée (une série de moins, charges −10 %)` : `${wk} sera allégée : une série de moins et des charges −10 %, pour bien récupérer`);
  }
  // Série en plus : le programme change dès l'accord, donc dès sa prochaine séance (comme le reçu du coach).
  else if (vol) parts.push("j'ajoute une série sur tes exercices principaux dès ta prochaine séance");
  return parts;
}

/**
 * Réponse au bilan en trois phrases : le fait marquant chiffré (avec la victoire citée), la réponse à la difficulté
 * citée, la décision. Deux semaines de suite, jamais la même tournure. Pas de mot sur le poids si l'objectif n'est
 * pas le poids ou si le corps n'est pas partagé ; même arrondi que l'écran (jamais « remonte » face à « stable »).
 * @param {World} world @param {Client} c @param {Checkin} chk
 */
function bilanDraft(world, c, chk) {
  const first = c.firstName || "";
  const m = chk.metrics || /** @type {any} */ ({});
  const an = chk.answers || null;
  const wk = Math.round(dn(chk.week) / 7) + (hash(c.id) % 7);
  /** @template T @param {T[]} list @returns {T} */
  const pickW = list => list[((wk % list.length) + list.length) % list.length];
  const good = isNum(m.planned) && m.planned > 0 ? m.done >= m.planned : m.done > 0;
  // 1. Le fait marquant, chiffré
  const facts = [];
  if (isNum(m.planned) && m.planned > 0) facts.push(doneOf(m.done, m.planned));
  else if (isNum(m.done) && m.done > 0) facts.push(plural(m.done, "séance"));
  const prs = Array.isArray(m.prs) ? m.prs : [];
  // Chaque record cité jusqu'à 3, jamais un nombre avec un seul exemple (NC-09, même règle que `recordsLine`).
  if (prs.length) facts.push(prs.length > 3 ? `${prs.length} records (dont ${recordsList(prs.slice(0, 2))})` : `${recordsWord(prs.length)} (${recordsList(prs)})`);
  const goal = c.goal && c.goal.type;
  const body = (c.consent || /** @type {any} */ ({})).corps !== false && (goal === "perte_de_poids" || goal === "prise_de_muscle");
  if (body && isNum(m.weightAvg) && isNum(m.weightPrevAvg)) {
    const d = Math.round((m.weightAvg - m.weightPrevAvg) * 10) / 10;
    facts.push(d === 0 ? "poids stable" : `poids ${d > 0 ? "+" : "−"}${num(Math.abs(d), 1)} kg`);
  }
  const open = !an ? pickW([`${first}, je n'ai pas eu tes réponses cette semaine`, `Pas de réponses cette semaine, ${first}`])
    : good ? pickW([`Belle semaine, ${first}`, `Bravo ${first}`, `Rien à redire, ${first}`, `Super semaine, ${first}`])
      : pickW([`Merci pour ton bilan, ${first}`, `Bien reçu, ${first}`, `Merci ${first}`]);
  const win = an && an.win ? an.win : "";
  const qw = win ? quote(win) : "";
  const winTxt = win ? pickW([`, avec en prime ${qw}`, `, et bravo pour ${qw}`, `, et ${qw} : ça fait plaisir`]) : "";
  // Avec la victoire citée à la suite (« , et bravo pour… »), les chiffres se suivent sans « et » : une seule liaison.
  const s1 = facts.length ? `${open} : ${winTxt ? facts.join(", ") : joinFr(facts)}${winTxt}.` : `${open}${winTxt}.`;
  // Ajustements validés par le coach (dits en 3e phrase) : la 2e phrase ne doit pas annoncer qu'on ne change rien.
  const adjusts = decisionParts(world, chk);
  const adj = adjusts.length > 1 ? "on ajuste deux choses" : "on ajuste une seule chose";
  // 2. La réponse à la difficulté citée (ou ce que montrent les chiffres)
  let s2 = "";
  const hard = an && an.hard ? an.hard : "";
  if (hard) {
    const ph = plain(hard);
    const hit = HARD_REPLIES.find(([re]) => re.test(ph));
    // Gêne notée dans la semaine : la zone par son nom (« qui ménagent le genou »).
    const pz = Array.isArray(m.pains) && m.pains.length ? m.pains.reduce((/** @type {any} */ a, /** @type {any} */ b) => (b.score > a.score ? b : a)) : null;
    const said = hit ? (adjusts.length && hit[2] ? pickW(hit[2]).replace("{adj}", adj) : pickW(hit[1])) : pickW(HARD_OTHER);
    const reply = said.replace("la zone", pz ? zoneLe(pz.zone) : "la zone");
    // La citation introduite par l'élève lui-même : correct quel que soit le texte cité.
    s2 = `Tu m'as écrit ${quote(hard)} : ${reply}.`;
  } else if (Array.isArray(m.pains) && m.pains.length) {
    const p = m.pains.reduce((/** @type {any} */ a, /** @type {any} */ b) => (b.score > a.score ? b : a));
    const au = zoneAu(p.zone), le = zoneLe(p.zone);
    s2 = pickW([`Ta gêne ${au} (${p.score}/10) : on garde des exercices qui ménagent ${le}, dis-moi si elle revient.`, `J'ai vu ta gêne ${au} (${p.score}/10) : tes exercices ménagent ${le}, préviens-moi si elle revient.`]);
  } else if (!an) s2 = pickW(["Dis-moi en deux mots comment ça va : ça m'aide à adapter la suite.", "Un petit mot sur ta semaine quand tu peux : je m'adapte à toi."]);
  else if (!good) s2 = pickW(["La séance manquée, on l'oublie : c'est la régularité sur le mois qui compte.", "Une séance de moins, ce n'est pas grave : on reprend au prochain créneau."]);
  else if (adjusts.length) s2 = pickW([`Tu es exactement sur le bon rythme : ${adj}.`, `C'est la régularité qui paie, et ${adj}.`]);
  else s2 = pickW(["Rien à corriger de mon côté.", "Tu es exactement sur le bon rythme.", "C'est la régularité qui paie, continue."]);
  // 3. La décision : ce que le coach a validé (approuvé ou appliqué), les deux s'il y en a deux ; sinon le cap.
  const s3 = sentenceOf(adjusts) || pickW(["Je garde le cap pour la semaine prochaine.", "On garde le même plan la semaine prochaine.", "Rien ne change pour la semaine prochaine : on continue."]);
  // Espaces normalisées (citations de l'élève, espace fine des milliers) ; sans rien à changer, pas de remplacement.
  const out = `${s1} ${s2} ${s3}`;
  return (/[^\S ]| {2}/.test(out) ? out.replace(/\s+/g, " ") : out).trim();
}

/**
 * Brouillon déterministe pour répondre, relancer ou féliciter (à afficher avec l'étiquette « modèle »).
 * Bilan : `draftFor(world, {type:'bilan', clientId, ref:{checkinId}}, now)`.
 * @param {World} world @param {{type:string, clientId:string, id?:string, ref?:any}} cardLike @param {number} now @returns {string}
 */
export function draftFor(world, cardLike, now) {
  const c = cardLike && clientOf(world, cardLike.clientId);
  if (!c) return "";
  const first = c.firstName || "";
  const ref = cardLike.ref || {};
  const key = `${cardLike.id || cardLike.type}:${c.id}`;
  const pick = (/** @type {string[]} */ list) => variant(list, key);
  switch (cardLike.type) {
    case "securite": {
      // Feu vert à demander, ou simple précision : le message suit ce que l'app fait vraiment de ses séances.
      if (ref.kind === "sante") return needsClearance(c.health) ? pick([
        `Bonjour ${first}, j'ai bien vu tes réponses au questionnaire santé. Avant les séances normales, parles-en à ton médecin et dis-moi son avis : j'adapterai le programme en conséquence.`,
        `Merci pour tes réponses au questionnaire santé, ${first}. Prends l'avis d'un médecin avant les séances normales, et tiens-moi au courant. On construira la suite ensemble.`,
      ]) : pick([
        `Bonjour ${first}, j'ai bien vu tes réponses au questionnaire santé. Dis-m'en un peu plus quand tu peux : depuis quand, ce qui te gêne, ce qu'en dit ton médecin. J'adapterai ton programme en conséquence.`,
        `Merci pour tes réponses au questionnaire santé, ${first}. Raconte-moi ce qui te gêne au quotidien et pendant l'effort : on ajuste ton programme ensemble.`,
      ]);
      if (ref.kind === "perte") return pick([
        `${first}, tu perds du poids plus vite que prévu ces dernières semaines. On va remonter un peu les apports pour aller à un rythme plus durable. Comment tu te sens en ce moment ?`,
        `Salut ${first}, la balance descend vite depuis trois semaines. Pas besoin d'aller aussi vite : je te propose de manger un peu plus. Tu as faim en ce moment ?`,
      ]);
      const z = ref.zone ? zoneLe(ref.zone) : "la zone";
      const sub = Array.isArray(ref.subs) && ref.subs.find((/** @type {any} */ s) => s.to);
      const subTxt = sub ? ` L'exercice de remplacement (${low(exName(sub.to))}) ménage ${z}.` : "";
      if (ref.kind === "douleur_longue") return pick([
        `${first}, ta gêne ${zoneAu(ref.zone)} dure depuis plus d'une semaine. Prends rendez-vous avec un professionnel de santé pour en avoir le cœur net. En attendant, on garde des exercices qui ménagent ${z}.`,
        `Salut ${first}, je vois que ${z} te gêne depuis plusieurs jours. Ce serait bien d'en parler à un professionnel de santé. Je garde ta séance adaptée d'ici là.`,
      ]);
      return pick([
        `Bien reçu pour ${z}, ${first}. Tu as bien fait de le signaler.${subTxt} Si ça tire encore demain, dis-le-moi et on adapte la suite ensemble.`,
        `Merci de me l'avoir signalé, ${first}.${subTxt} Écoute tes sensations, et note ta douleur demain matin : on verra comment ça évolue.`,
        `${first}, pas de risque inutile avec ${z}.${subTxt} Garde des mouvements sans douleur et tiens-moi au courant après la séance.`,
      ]);
    }
    case "question": {
      // Tous les messages en attente (pas seulement l'extrait) : une douleur écrite au 3e message sur 10 compte.
      const t = plain(String(ref.allText || ref.excerpt || ""));
      const many = Array.isArray(ref.messageIds) && ref.messageIds.length > 1;
      const waits = /attend\w* (?:ta|votre) reponse|avant de commencer/.test(t);
      const food = /manger|repas|calorie|prot|faim|regime/.test(t);
      // Séance décalée à un jour précis (testé avant les repas : « je décale à dimanche, et pour les repas ? ») :
      // le brouillon confirme le nouveau jour, puis répond au reste.
      const move = /decal|deplac|repouss|report/.test(t) ? t.match(/\b(?:a|au|a la|pour)\s+(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|demain)\b/) : null;
      if (move) {
        const to = move[1] === "demain" ? "demain" : `à ${move[1]}`;
        const eat = food ? " Pour les repas ce jour-là, profite : garde des protéines aux autres repas, et on reprend normalement le lendemain." : "";
        return pick([
          `Bonjour ${first} ! Pas de souci pour décaler ta séance ${to}, c'est noté.${eat} Bonne fête !`,
          `Salut ${first}, oui, décale ta séance ${to} sans problème.${eat} Dis-moi si ça te va.`,
        ]).replace(" Bonne fête !", /mariage|anniv|fete|soiree/.test(t) ? " Bonne fête !" : "");
      }
      let hint = "";
      const hurt = /(?<!pas )\bmal\b|douleur|genou|\bdos\b|epaule|cheville|bless/.test(t);
      if (hurt) {
        // Une gêne : jamais « on en reparle à ta prochaine séance » ; une réponse claire, tout de suite.
        const go = waits ? " Pour ta séance, fais seulement les mouvements sans douleur, et arrête si ça tire." : "";
        return pick([
          `Salut ${first}, j'ai bien lu ${many ? "tes messages" : "ton message"}. Pour ta gêne, reste sur des mouvements sans douleur, et dis-moi où et quand ça fait mal.${go}`,
          `Merci de me l'avoir dit, ${first}. Pour la gêne : rien qui fait mal, on adapte.${go} Dis-moi comment ça évolue.`,
        ]);
      }
      if (/rempla|machine|exercice|materiel|salle/.test(t)) hint = " Tu peux prendre l'alternative prévue dans ta séance, elle travaille les mêmes muscles.";
      else if (/seance|decal|deplac|demain|semaine/.test(t)) hint = " Pour l'organisation, fais au mieux avec ta semaine : l'app décale la séance si besoin.";
      else if (food) hint = " Côté repas, garde une source de protéines à chaque repas, c'est le plus important.";
      else if (/fatigu|creve|sommeil|dormi/.test(t)) hint = " Si la fatigue est là, fais ta séance en mode léger : c'est mieux que rien.";
      if (many || waits) return pick([
        `Salut ${first}, j'ai bien lu tes messages.${hint} Dis-moi si ça te va.`,
        `Merci pour tes messages, ${first}.${hint} Je reprends tes questions une par une juste après.`,
      ]);
      return pick([
        `Salut ${first}, merci pour ton message.${hint} Je te réponds plus en détail ce soir.`,
        `Bonne question, ${first} !${hint} Dis-moi si ça te va.`,
        `Merci ${first}.${hint} On en reparle à ta prochaine séance si tu veux.`,
      ]);
    }
    case "decrochage": {
      const missed = Array.isArray(ref.missed) && ref.missed.length ? ref.missed[ref.missed.length - 1] : null;
      const today = todayOf(c, now);
      const m = missed ? ` ${endDot(`Je n'ai pas vu passer ta séance ${deJour(missed, today)}`)}` : " Je n'ai pas eu de nouvelles ces derniers jours.";
      return pick([
        `Salut ${first} !${m} Tout va bien ? Si la semaine est chargée, on peut faire une séance plus courte : dis-moi ce qui t'arrange.`,
        `Coucou ${first},${m.toLowerCase().replace(/^ /, " ")} Pas de souci si c'est une période compliquée : réponds-moi juste pour qu'on adapte ton programme.`,
        `Bonjour ${first} !${m} On reprend tranquillement cette semaine ? Même 20 minutes, ça compte.`,
      ]);
    }
    case "bravo": {
      if (ref.kind === "regularite") return pick([
        `Bravo ${first} : ${ref.weeks} semaines sans manquer une séance ! C'est cette régularité qui fait les résultats.`,
        `${ref.weeks} semaines d'affilée, ${first} ! Chapeau pour la régularité, continue comme ça.`,
      ]);
      // Plusieurs records le même jour : chacun cité, comme sur la carte (NC-09).
      const recs = Array.isArray(ref.records) ? ref.records.filter(r => r && typeof r.exerciseId === "string") : [];
      if (recs.length > 1) {
        const list = recordsList(recs.map(r => ({ ...r, name: exName(r.exerciseId) })));
        return pick([
          `Bravo ${first} ! ${recs.length} records : ${list}. Le travail paie, continue comme ça.`,
          `${recs.length} records battus, ${first} ! ${capFirst(list)}. Ça mérite d'être fêté.`,
          `Énorme, ${first} ! ${recs.length} records dans la journée : ${list}. On garde cet élan pour la suite.`,
        ]);
      }
      const ex = ref.exerciseId ? exName(ref.exerciseId) : "Exercice";
      const perf = setTxt(ref);
      return pick([
        `Bravo ${first} ! ${ex} : ${perf}, c'est ton meilleur résultat. Le travail paie, continue comme ça.`,
        `Record battu, ${first} ! ${ex} : ${perf}. Ça mérite d'être fêté.`,
        `Énorme, ${first} ! ${ex} : ${perf}. On garde cet élan pour la suite.`,
      ]);
    }
    case "activite": {
      // Reste d'un paiement incomplet : on remercie pour ce qui est reçu, on dit ce qui manque, jamais le montant entier.
      if (ref.kind === "paiement" && ref.rest) return pick([
        `Bonjour ${first}, merci pour ton paiement. Il reste ${eur(ref.amount)} à régler sur celui du ${fmtDM(ref.date)}. Dis-moi si tu as besoin d'un autre moyen de paiement.`,
        `Salut ${first}, j'ai bien reçu une partie du règlement du ${fmtDM(ref.date)}, merci. Il manque ${eur(ref.amount)} : tu peux regarder quand tu as un moment ?`,
      ]);
      if (ref.kind === "paiement") return pick([
        `Bonjour ${first}, petit rappel : le paiement de ${eur(ref.amount)} du ${fmtDM(ref.date)} est toujours en attente. Dis-moi si tu as besoin d'un autre moyen de paiement.`,
        `Salut ${first}, je crois que le règlement du ${fmtDM(ref.date)} (${eur(ref.amount)}) m'a échappé. Tu peux regarder quand tu as un moment ? Merci !`,
      ]);
      // Arrivée (« a rejoint ton suivi ») : son mot de bienvenue est déjà le premier message de son fil ; on enchaîne.
      if (ref.kind === "arrivee") {
        const prog = programFor(world, c.id);
        if (!prog) return `Bienvenue dans ton suivi, ${first} ! Je prépare ton programme et je te fais signe dès qu'il est prêt.`;
        return pick([
          `Salut ${first}, ça y est, ton suivi commence ! Fais ta première séance quand tu veux et dis-moi comment elle s'est passée.`,
          `Bienvenue dans ton suivi, ${first} ! Ton programme « ${prog.name} » t'attend. Si tu as une question avant ta première séance, écris-moi ici.`,
        ]);
      }
      if (ref.kind === "forfait") {
        const of = isNum(ref.total) && ref.total > 0 ? `ton forfait de ${plural(ref.total, "séance")}` : "ton forfait";
        const left = isNum(ref.remaining) ? Math.max(0, ref.remaining) : 0;
        const over = isNum(ref.over) ? Math.max(0, ref.over) : 0;
        if (over > 0) return pick([
          `Salut ${first}, ${of} est terminé, et ${plural(over, "séance")} de plus ${over > 1 ? "ont été décomptées" : "a été décomptée"} depuis. On en reprend un pour la suite ?`,
          `Bonjour ${first}, ${of} est bouclé depuis ${plural(over, "séance")}. Je te prépare le suivant ?`,
        ]);
        if (left <= 0) return pick([
          `Salut ${first}, ${of} est terminé. On en reprend un pour continuer sur ta lancée ?`,
          `Bonjour ${first}, ${of} est bouclé, bravo pour la régularité ! Je te prépare le suivant ?`,
        ]);
        return pick([
          `Salut ${first}, il te reste ${plural(left, "séance")} sur ${of}. On en reprend un pour la suite ?`,
          `Bonjour ${first}, ${of} arrive bientôt au bout (${plural(left, "séance restante", "séances restantes")}). Je te prépare le suivant ?`,
        ]);
      }
      // Autres sujets (absence, fin de programme, départ) : un mot neutre, jamais un rappel d'argent.
      return `Salut ${first} !`;
    }
    case "bilan": {
      const chk = arr(world.checkins).find(x => x && x.id === ref.checkinId);
      if (!chk) return `Merci pour ton bilan, ${first} !`;
      return bilanDraft(world, c, freshCheckin(world, chk, now));
    }
    default:
      return `Salut ${first} !`;
  }
}

