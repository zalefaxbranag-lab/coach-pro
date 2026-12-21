// @ts-check
/**
 * État d'un élève vu par le coach : dernière activité, phrase d'état (« Julie est en séance : 3 séries sur 16. »),
 * ton et icône. Respecte les consentements (rien de ce que l'élève ne partage pas n'apparaît).
 */
import { signed } from "../lib/format.js";
import { fmtLong } from "../lib/dates.js";
import { fmtKg } from "./util.js";
import { zoneLabel } from "../domain/zones.js";
import { agenda, progressOf, moveAt, scheduleAt } from "./agenda.js";
import { metrics, lastEntryAt, rapidLoss, sessionsCounted } from "./metrics.js";
import { painOf, zoneAu, longPain } from "./readiness.js";
import { sessionInProgress, liveWords } from "./session.js";
import { rulesOf, clientOf, daysOf, programFor, todayOf, tzOf, dn, kn, wdn, gap, shift, mondayDn, logsOf, countsForAgenda, isNum, isKey, roundTo, dayWord, dayKeyOf, awaitingInvite, endDot, programStart, hasCounted } from "./util.js";
import { seanceNom, doneOf, deNom, low, lateTxt } from "./words.js";
import { arr } from "./ops.js";
import { recordsOfDay, recordsWord } from "./records.js";
import { activeAlertsOf, alertTitle } from "./alerts.js";
import { flaggedAnswers } from "../domain/health.js";
import { pausesOf, offIn, resumedOn } from "./pause.js";
import { aloneSince, withCoachSince } from "./fiche.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Program} Program */
/** @typedef {import("../lib/types.js").Day} Day */
/**
 * @typedef {{ tone:'ok'|'info'|'warn'|'danger', label:string,
 *   icon:'circle-check'|'info'|'triangle-alert'|'shield-alert'|'flame'|'trophy'|'dumbbell'|'moon'|'clock',
 *   sentence:string, detail:string, lastActivityAt:number|null }} ClientState
 */

/**
 * Dernière activité d'un élève : ses saisies, ses messages, et les séances notées par le coach en présentiel.
 * @param {World} world @param {Client} c @param {number} now @returns {number|null}
 */
export function lastActivityAt(world, c, now) {
  const days = daysOf(world, c.id);
  const t = dn(todayOf(c, now));
  let last = 0;
  for (let d = t; d >= t - 90 && !last; d--) {
    const day = days[kn(d)];
    if (!day) continue;
    last = Math.max(last, lastEntryAt(day));
    // Notée par le coach, quel que soit le format d'aujourd'hui : passer à distance n'efface pas ces séances (C17).
    for (const l of logsOf(day)) if (l.by === "coach" && countsForAgenda(l)) last = Math.max(last, l.endedAt || l.startedAt || 0);
  }
  for (const m of arr(world.messages)) if (m && m.clientId === c.id && m.from === "eleve" && m.at <= now && m.at > last) last = m.at;
  return last > 0 && last <= now ? last : last > now ? now : null;
}

/**
 * Semaines d'affilée sans séance manquée (semaines pleines, au moins 2 séances faites), jusqu'à aujourd'hui : une
 * séance manquée cette semaine (absence en présentiel comprise) remet le compte à zéro.
 * @param {import("./agenda.js").Agenda} ag
 */
export function streakWeeks(ag) {
  const t = dn(ag.date);
  const lastMon = mondayDn(t) - 7;
  if (ag.days.some(d => dn(d.date) >= lastMon + 7 && dn(d.date) < t && d.status === "manquee" && !d.sick)) return 0;
  let n = 0;
  for (let w = lastMon; w >= lastMon - 7 * 8; w -= 7) {
    const days = ag.days.filter(d => dn(d.date) >= w && dn(d.date) < w + 7);
    if (days.length < 7) break;
    // Semaine de pause du suivi : ni comptée, ni cassée.
    if (days.every(d => d.paused)) continue;
    if (days.some(d => d.status === "manquee" && !d.sick)) break;
    if (days.filter(d => d.status === "faite").length < 2) break;
    n++;
  }
  return n;
}

/**
 * Phrase d'état d'un élève pour le coach.
 * @param {World} world @param {string} clientId @param {number} now @returns {ClientState}
 */
export function clientState(world, clientId, now) {
  const c = clientOf(world, clientId);
  if (!c) return { tone: "info", label: "Inconnu", icon: "info", sentence: "Élève introuvable.", detail: "", lastActivityAt: null };
  const first = c.firstName || "Ton élève";
  const days = daysOf(world, c.id);
  const today = todayOf(c, now);
  const R = rulesOf(world, c.id);
  const last = lastActivityAt(world, c, now);
  const consent = c.consent || /** @type {any} */ ({});
  const program = programFor(world, c.id);
  const detail = detailOf(world, c, now);
  /** @param {ClientState["tone"]} tone @param {string} label @param {ClientState["icon"]} icon @param {string} sentence @returns {ClientState} */
  const out = (tone, label, icon, sentence) => ({ tone, label, icon, sentence, detail, lastActivityAt: last });
  if (c.status === "en_pause") return out("info", "En pause", "moon", pauseSentence(c, first, today));
  if (c.status === "termine") return out("info", "Terminé", "moon", c.endedBy === "eleve" ? `${first} a arrêté son suivi.` : `Suivi terminé avec ${first}.`);
  if (awaitingInvite(c, days)) return out("info", "Invitation envoyée", "clock", "Invitation envoyée, pas encore ouverte.");
  // Alerte signalée par l'élève (K1) : « Sécurité » tant que la carte n'est pas traitée, quel que soit le consentement.
  for (const date of [today, shift(today, -1)]) {
    const al = activeAlertsOf(days[date]).filter(x => !(world.cards && world.cards[`c-sec-alert-${x.id}`] && isNum(world.cards[`c-sec-alert-${x.id}`].done))).pop();
    if (al) return out("danger", "Sécurité", "shield-alert", `${alertTitle(al.kind, first)} ${date === today ? "aujourd'hui" : "hier"}.`);
  }
  const live = sessionInProgress(world, c.id, now);
  if (live) return out("info", "En séance", "dumbbell", `${first} est en séance : ${liveWords(live).text}.`);
  // Sécurité
  if (c.health && c.health.flagged && !c.health.coachAck) return out("danger", "Sécurité", "shield-alert", `${first} a répondu « ${flaggedAnswers(c.health).word} » au questionnaire santé.`);
  // Douleur à partir du seuil : transmise quel que soit le consentement « forme », comme la carte Sécurité (queue.js) ;
  // « Sécurité » tant que sa carte n'est pas traitée, comme une alerte.
  for (const date of [today, shift(today, -1)]) {
    const p = painOf(days[date] && days[date].readiness);
    const handled = p && world.cards && world.cards[`c-sec-pain-${c.id}-${date}-${p.zone}`] && isNum(world.cards[`c-sec-pain-${c.id}-${date}-${p.zone}`].done);
    if (p && p.score >= R.painThreshold && !handled) return out("danger", "Sécurité", "shield-alert", `${first} a mal ${zoneAu(p.zone)} (${p.score}/10) ${date === today ? "aujourd'hui" : "depuis hier"}.`);
  }
  if (consent.forme !== false) {
    const lp = longPain(days, today);
    if (lp) return out("warn", "À surveiller", "triangle-alert", `${first} signale une douleur ${zoneAu(lp.zone)} depuis plus de 7 jours.`);
  }
  if (consent.corps !== false && rapidLoss(days, today)) return out("danger", "Sécurité", "shield-alert", `${first} perd plus de 1 % de son poids par semaine.`);
  // Nouvel élève : arrivé (invitation ouverte) il y a moins de 3 jours
  const joined = c.invite && isNum(c.invite.joinedAt) ? dayKeyOf(c.invite.joinedAt, tzOf(c)) : c.since;
  if (joined && gap(joined, today) < 3 && gap(joined, today) >= 0) return out("info", "Nouveau", "info", endDot(`${first} a rejoint ton suivi ${dayWord(joined, today)}`));
  // Décrochage. Après une pause, ou un passage à distance (`aloneSince`), le silence se compte depuis ce jour-là, pas depuis
  // la dernière saisie d'avant.
  const lastDay = last ? dayKeyOf(last, tzOf(c)) : null;
  const back = [resumedOn(c, today), aloneSince(c)].filter(Boolean).sort().pop() || null;
  const quietFrom = lastDay && (!back || lastDay > back) ? lastDay : back || c.since;
  const silent = quietFrom ? gap(quietFrom, today) : 0;
  const ag = program ? agenda(c, program, days, R, now, { decisions: world.decisions }) : null;
  if (c.format !== "presentiel" && silent >= 3 && ag) {
    const missed = ag.days.filter(d => d.status === "manquee" && !d.sick && !d.absent && (!lastDay || d.date > lastDay) && d.date < today);
    if (missed.length || (ag.schedule.mode === "souple" && silent >= 4)) return out("warn", "À relancer", "triangle-alert", `${first} n'a rien noté depuis ${silent} jours.`);
  }
  // Question sans réponse : la même que la carte « Question » de la file. « Pas besoin de réponse » la ferme ; un
  // nouveau message de l'élève la rouvre.
  if (unansweredOf(world, c.id, now).length) return out("warn", "Question", "clock", `${first} attend ta réponse.`);
  // Sujets ouverts (C-P2-8) : passent avant « Record » et « Tout roule ».
  const props = arr(world.decisions).filter(d => d && d.clientId === c.id && d.status === "proposee");
  const strat = props.find(d => d.family !== "progression");
  if (strat) return out("info", "À valider", "clock", `${first} : ${low(strat.title)}, à valider.`);
  if (props.length) return out("info", "À valider", "clock", props.length > 1 ? `${props.length} hausses de charge à valider.` : "Hausse de charge à valider.");
  if (arr(world.checkins).some(k => k && k.clientId === c.id && k.status === "a_valider")) return out("info", "Bilan", "clock", `Bilan ${deNom(first)} à valider.`);
  const late = c.billing ? arr(c.billing.payments).find(p => p && p.status !== "paye" && typeof p.date === "string" && (p.status === "en_retard" || gap(p.date, today) > 7)) : null;
  if (late) return out("warn", "Paiement", "triangle-alert", `${lateTxt(late.amount, gap(late.date, today))}.`);
  if (ag && program && withCoachSince(c, shift(today, -7))) {
    const abs = ag.days.filter(d => d.absent && !d.sick && d.date < today && gap(d.date, today) <= 7 && !(world.cards && world.cards[`c-act-abs-${c.id}-${d.date}`] && isNum(world.cards[`c-act-abs-${c.id}-${d.date}`].done))).pop();
    if (abs) return out("warn", "Absence", "triangle-alert", endDot(`Séance en présentiel non notée ${dayWord(abs.date, today)}`));
  }
  const pp = program && !c.nextProgram ? progressOf(c, program, today, days) : null;
  if (pp && (pp.over || pp.daysLeft <= 7)) {
    const since = gap(pp.endsOn, today);
    return out("info", "Fin de programme", "clock", pp.over ? `Programme terminé ${since === 1 ? "hier" : `depuis ${since} jours`}.`
      : pp.daysLeft === 0 ? "Programme : dernier jour aujourd'hui." : `Programme terminé ${pp.daysLeft === 1 ? "demain" : `dans ${pp.daysLeft} jours`}.`);
  }
  if (!ag) return out("info", "Sans programme", "info", `${first} attend son programme.`);
  // Bravo
  for (const date of [today, shift(today, -1)]) {
    const recs = recordsOfDay(days[date]); // même compte que la carte « Bravo » et le fil (NC-09)
    if (recs.length) return out("ok", "Record", "trophy", `${first} a battu ${recordsWord(recs.length)} ${date === today ? "aujourd'hui" : "hier"}.`);
  }
  const td = ag.today;
  if (td.kind === "faite" && !td.abandoned) return out("ok", "Séance faite", "circle-check", `Séance faite aujourd'hui : ${td.name}.`);
  const streak = streakWeeks(ag);
  if (streak >= 4) return out("ok", "Régulier", "flame", `${first} n'a manqué aucune séance depuis ${streak} semaines.`);
  // La semaine : le compteur que voit l'élève (`weekGoal`, une seule règle), dit dès qu'une séance compte.
  const goal = program ? weekGoalOf(c, program, days, ag, today) : null;
  const week = goal && goal.done > 0 && goal.text ? `${goal.text} cette semaine` : "";
  // Séance du jour pas encore faite : c'est elle qu'on nomme (« Séance B prévue aujourd'hui. »), jamais la suivante.
  // « Prochaine séance » seulement un jour sans séance (la première séance d'un nouvel élève, possible dès aujourd'hui,
  // reste au jour prévu), ou une fois celle du jour faite (« Séance faite aujourd'hui » plus haut).
  if (td.kind === "seance" && !td.first && !td.inProgress) {
    const what = td.optional ? `rattrapage possible aujourd'hui (${seanceNom(td.name)})` : `${seanceNom(td.name)} prévue aujourd'hui`;
    return out("ok", "Tout roule", "circle-check", `Tout roule : ${what}${week ? `, déjà ${week}` : ""}.`);
  }
  if (week) return out("ok", "Tout roule", "circle-check", `Tout roule : ${week}.`);
  if (ag.next) return out("ok", "Tout roule", "circle-check", `Tout roule : prochaine séance ${dayWord(ag.next.date, today)} (${seanceNom(ag.next.name)}).`);
  return out("ok", "Tout roule", "circle-check", "Tout roule.");
}

/**
 * Un message du coach vaut-il réponse à ce que l'élève a écrit avant ? Pas un envoi groupé (il ne répond à personne en
 * particulier), ni la réponse à un bilan (elle parle du bilan : une question posée à côté reste ouverte, CR-03). Pour
 * fermer la question en validant le bilan, le parcours des bilans y répond à part, dans le même envoi.
 * @param {import("../lib/types.js").Message|null|undefined} m
 */
export const answersStudent = m => !!m && m.from === "coach" && !m.broadcast && !m.card && !(m.ref && m.ref.type === "bilan");

/**
 * Messages de l'élève qui attendent une réponse, comme la carte « Question » de la file (queue.js) : après le dernier
 * message du coach qui vaut réponse (`answersStudent` : ni envoi groupé, ni réponse de bilan), texte, note vocale ou
 * photo, sans les simples « merci », ni le message porté par une alerte encore active (carte Sécurité). Vide quand le
 * coach a dit « Pas besoin de réponse » (carte `c-q-<dernier message>` faite) ; un nouveau message de l'élève change la
 * carte et rouvre la question. « Plus tard » ne ferme rien : la question attend toujours.
 * @param {World} world @param {string} clientId @param {number} now @returns {import("../lib/types.js").Message[]}
 */
export function unansweredOf(world, clientId, now) {
  const c = clientOf(world, clientId);
  if (!c) return [];
  const msgs = arr(world.messages).filter(m => m && m.clientId === c.id);
  const lastCoach = msgs.reduce((t, m) => (answersStudent(m) && m.at <= now ? Math.max(t, m.at) : t), 0);
  const days = daysOf(world, c.id);
  const today = todayOf(c, now);
  const alertMsgs = new Set([today, shift(today, -1)].flatMap(d => activeAlertsOf(days[d]).map(x => x.msgId).filter(Boolean)));
  const pending = msgs.filter(m => m.from === "eleve" && m.at > lastCoach && m.at <= now && ["texte", "vocal", "photo"].includes(m.kind)
    && !(m.kind === "texte" && isAck(m.text)) && !alertMsgs.has(m.id)).sort((a, b) => a.at - b.at);
  if (!pending.length) return [];
  const st = world.cards && world.cards[`c-q-${pending[pending.length - 1].id}`];
  return st && isNum(st.done) ? [] : pending;
}

/** Accusé de réception pur (« merci », « ok »…) : n'appelle pas de réponse. @param {string|undefined} t */
export function isAck(t) {
  if (typeof t !== "string") return false;
  const s = t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim();
  if (!s) return true;
  return /^(merci( beaucoup| bien| a toi| encore)?( coach)?|ok( merci)?|okay|d accord( merci)?|top( merci)?|super( merci)?|parfait( merci)?|genial|cool|ca marche( merci)?|yes|oui|bien recu|recu|nickel|bonne soiree|bonne journee|a demain|merci pour tout)( [a-z]+)?$/.test(s) && s.split(" ").length <= 4;
}

/**
 * Détail de la fiche : « Semaine 6 · 3 séances sur 3 · poids −0,4 kg/sem. · genou à ménager ». La semaine : le même
 * compteur que l'élève voit dans Séances (`weekGoal`) : « Semaine 1 · 0 séance sur 2 possibles » le jour d'arrivée.
 * @param {World} world @param {Client} c @param {number} now
 */
function detailOf(world, c, now) {
  const today = todayOf(c, now);
  const parts = [];
  if (c.since) parts.push(`Semaine ${Math.max(1, Math.floor(gap(c.since, today) / 7) + 1)}`);
  const program = programFor(world, c.id);
  if (program) {
    const goal = weekGoal(world, c.id, now);
    if (goal.text) parts.push(goal.text);
    const consent = c.consent || /** @type {any} */ ({});
    if (consent.corps !== false) {
      const m4 = metrics(c, daysOf(world, c.id), shift(today, -27), today, { program, today, viewer: "coach" });
      if (isNum(m4.weightSlope)) parts.push(`poids ${signed(roundTo(m4.weightSlope, 1))} kg/sem.`);
      else if (isNum(m4.weightLast)) parts.push(`poids ${fmtKg(m4.weightLast)}`);
    }
  }
  const zones = c.health && Array.isArray(c.health.zones) ? c.health.zones : [];
  if (zones.length && (!c.consent || c.consent.forme !== false)) parts.push(`${zones.map(z => zoneLabel(z.zone).toLowerCase()).join(", ")} à ménager`);
  return parts.join(" · ").replace(/ +/g, " ");
}


/**
 * Suivi en pause, en une phrase (liste des élèves, fiche) : « Suivi en pause jusqu'au lundi 4 janvier : rien de prévu
 * pour Julie. » ; reprise prévue atteinte : « Reprise prévue aujourd'hui, à confirmer : le suivi de Julie est encore en
 * pause. » ; sans date : « Suivi en pause, sans date de reprise : rien de prévu pour Julie. »
 * @param {Client} c @param {string} first @param {string} today
 */
function pauseSentence(c, first, today) {
  const until = isKey(c.pausedUntil) ? /** @type {string} */ (c.pausedUntil) : null;
  if (!until) return `Suivi en pause, sans date de reprise : rien de prévu pour ${first}.`;
  if (until > today) return `Suivi en pause jusqu'au ${fmtLong(until)} : rien de prévu pour ${first}.`;
  return `Reprise prévue ${until === today ? "aujourd'hui" : `le ${fmtLong(until)}`}, à confirmer : le suivi ${deNom(first)} est encore en pause.`;
}

/**
 * Ce qui est prévu aujourd'hui, en une ligne, vu par le coach (fiche, file « À traiter ») : la même chose que ce que
 * voit l'élève, d'après l'agenda. Première séance proposée dès aujourd'hui un jour de repos (`today.first`) : « Première
 * séance prévue demain (Séance C), possible dès aujourd'hui », jamais « Prévu aujourd'hui » (NC-05) ; rattrapage :
 * « Rattrapage possible aujourd'hui : Séance B ».
 * @param {import("./agenda.js").AgendaToday} t @param {string} today
 * @param {{ date:string, name:string }|null} next prochaine séance prévue (agenda : `next`)
 */
export function todayTitle(t, today, next) {
  const name = t.name || "séance";
  if (t.paused) return t.resumeOn === undefined ? "Suivi terminé : rien de prévu" : "Suivi en pause : rien de prévu aujourd'hui";
  if (t.waiting) return "Rien de prévu avant son arrivée";
  if (t.kind === "faite") return `${t.abandoned ? "Séance arrêtée" : "Séance faite"} aujourd'hui : ${name}`;
  if (t.kind === "seance" && t.inProgress) return `En séance : ${name}`;
  if (t.kind === "seance" && t.first) return next ? `Première séance prévue ${dayWord(next.date, today)} (${next.name}), possible dès aujourd'hui` : `Première séance possible dès aujourd'hui : ${name}`;
  if (t.kind === "seance" && t.optional) return `Rattrapage possible aujourd'hui : ${name}`;
  if (t.kind === "seance") return `Prévu aujourd'hui : ${name}`;
  if (t.sick) return "Malade : repos aujourd'hui";
  return "Repos aujourd'hui";
}

/**
 * Le compteur de la semaine (lundi → dimanche), en mots : `done` séances qui comptent face à l'objectif. Une seule
 * règle pour l'élève (Séances) et le coach (fiche, phrase d'état) : voir `weekGoal`.
 * - Rythme fixe : les jours de séance de l'agenda (déplacements compris), sans les rattrapages proposés ni les jours
 *   malades ; une séance faite un jour de repos, ou en plus dans la journée, ne change pas l'objectif (`o.planned` dit
 *   si la séance faite ce jour-là était prévue), sauf la toute première, proposée dès l'arrivée.
 * - Rythme libre (`o.perWeek`) : n séances, au plus une par jour suivi dans la semaine (`o.live`).
 * - Avant la toute première séance (EN-14) : un jour passé sans séance ne compte pas (`before`), la première séance
 *   proposée dès aujourd'hui un jour de repos compte (`firstToday`) : « 0 séance sur 2 possibles ».
 * - Plus de séances que prévu : « 4 séances faites (3 prévues) » ; rien de prévu : « 1 séance faite », sinon "".
 * `of` : le total de la barre de progression.
 * @param {{ kind:string, status?:string, optional?:boolean, catchup?:boolean, sick?:boolean, before?:boolean, date?:string }[]} week
 * @param {number} done séances qui comptent (`sessionsCounted`) @param {boolean} firstToday
 * @param {{ planned?: (d: any) => boolean, perWeek?: number, live?: number }} [o]
 * @returns {{ text:string, of:number, done:number, possible:boolean }}
 */
export function weekCount(week, done, firstToday, o = {}) {
  const pl = o.planned;
  /** @param {any} d */
  const counts = d => d.kind === "seance" && !d.optional && !d.catchup && !d.sick && (d.status !== "faite" || !pl || pl(d));
  const before = week.filter(d => counts(d) && d.before).length;
  const possible = before > 0 || firstToday;
  const of = isNum(o.perWeek) ? Math.max(0, Math.min(/** @type {number} */ (o.perWeek), isNum(o.live) ? /** @type {number} */ (o.live) : 7))
    : Math.max(0, week.filter(counts).length - before) + (firstToday ? 1 : 0);
  const n = Math.max(0, Math.round(isNum(done) ? done : 0));
  const made = n > 1 ? `${n} séances faites` : n === 1 ? "1 séance faite" : "";
  if (possible) {
    if (n > of || of === 0) return { text: made, of: Math.max(n, of), done: n, possible };
    return { text: `${doneOf(n, of)} ${of > 1 ? "possibles" : "possible"}`, of, done: n, possible };
  }
  return { text: of > 0 ? doneOf(n, of) : made, of, done: n, possible };
}

/**
 * Objectif de la semaine d'un élève et où il en est : le compteur de Séances (élève) et de la fiche (coach), calculé
 * ici seulement (NC-05). Voir `weekCount`.
 * @param {World} world @param {string} clientId @param {number} now
 * @returns {{ text:string, of:number, done:number, possible:boolean }}
 */
export function weekGoal(world, clientId, now) {
  const c = clientOf(world, clientId);
  const program = c ? programFor(world, clientId) : null;
  if (!c || !program || !Array.isArray(program.sessions) || !program.sessions.length) return { text: "", of: 0, done: 0, possible: false };
  const days = daysOf(world, c.id);
  return weekGoalOf(c, program, days, agenda(c, program, days, rulesOf(world, c.id), now, { decisions: world.decisions }), todayOf(c, now));
}

/**
 * @param {Client} c @param {Program} program @param {Record<string, Day>} days @param {import("./agenda.js").Agenda} ag
 * @param {string} today
 */
function weekGoalOf(c, program, days, ag, today) {
  const week = ag.week;
  if (!week.length) return { text: "", of: 0, done: 0, possible: false };
  const done = sessionsCounted(days, week[0].date, week[week.length - 1].date, today);
  const first = !!(ag.today.first && ag.next);
  const ps = programStart(c, program).key;
  const start = [isKey(c.since) ? c.since : "", ps || ""].reduce((a, x) => (x > a ? x : a), "");
  const spans = pausesOf(c, days, today);
  if (ag.schedule.mode === "souple") {
    const live = week.filter(d => d.date >= start && !offIn(spans, d.date) && !(days[d.date] && days[d.date].sick)).length;
    return weekCount(week, done, first, { perWeek: ag.schedule.perWeek || 3, live });
  }
  let firstEver = "";
  for (const k in days) if (isKey(k) && (!firstEver || k < firstEver) && hasCounted(days[k])) firstEver = k;
  /** Séance faite ce jour-là : était-elle prévue ? Jours neutres (pause, avant le programme) : oui, comme au Bilan. @param {{ date: string, movedFrom?: string }} d */
  const planned = d => {
    if (offIn(spans, d.date) || (start && d.date < start) || d.movedFrom) return true; // movedFrom : faite ici au lieu d'un autre jour
    const mv = moveAt(days, d.date, today);
    const sc = scheduleAt(program, d.date); // le planning de ce jour-là (C06)
    if (mv ? mv.kind === "in" : sc.mode === "fixe" && sc.days.includes(wdn(dn(d.date)))) return true;
    return d.date === firstEver;
  };
  return weekCount(week, done, first, { planned });
}
