// @ts-check
/**
 * File « À traiter » du coach : cartes calculées (jamais stockées ; seul leur état l'est dans `world.cards`).
 * Rangs : 1 Sécurité, 2 Question sans réponse, 3 Bilan à valider, 4 Décrochage, 5 Décision à approuver,
 * 6 Bravo, 7 Activité. Chaque carte dit pourquoi elle est là. Identifiants stables, dérivés de la cause.
 * Consentements respectés : une donnée non partagée ne crée pas de carte.
 */
import { fmtDM } from "../lib/dates.js";
import { eur, plural, joinFr } from "../lib/format.js";
import { fmtKg, num } from "./util.js";
import { hash } from "../lib/rng.js";
import { agenda, scheduleOf } from "./agenda.js";
import { rapidLoss } from "./metrics.js";
import { painOf, zoneAu, zoneLe, longPain } from "./readiness.js";
import { openLog } from "./util.js";
import { rulesOf, clientOf, daysOf, programFor, todayOf, tzOf, coachTzOf, at, shift, gap, dn, kn, logsOf, setsOf, countsForAgenda, isNum, variant, mondayDn, dayKeyOf, endDot } from "./util.js";
import { getExercise } from "../domain/exercises.js";
import { lastActivityAt, isAck, streakWeeks, clientState } from "./state.js";
import { deNom, momentTxt, jourTxt, setTxt, low, exName, doneOf } from "./words.js";
import { arr } from "./ops.js";
import { isRecordSet } from "./progression.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Card} Card */
/** @typedef {import("../lib/types.js").Message} Message */

export const MAX_CARDS = 12;
const RANK = { securite: 1, question: 2, bilan: 3, decrochage: 4, decision: 5, bravo: 6, activite: 7 };

const HEALTH_SHORT = {
  avis_medecin: "effort déconseillé par un médecin",
  douleur_poitrine: "douleur dans la poitrine à l'effort",
  malaise: "malaise ou perte de connaissance",
  os_articulations: "os ou articulation qui empire en bougeant",
  coeur_tension: "médicaments pour la tension ou le cœur",
  grossesse: "grossesse ou accouchement récent",
  autre: "autre raison de faire attention",
};

/** @param {string} s @param {number} n */
const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/**
 * @param {Client} c @param {Card["type"]} type @param {string} id @param {string} title @param {string} why @param {number} atTs
 * @param {Card["actions"]} actions @param {any} ref @returns {Card}
 */
const card = (c, type, id, title, why, atTs, actions, ref) => ({ id, clientId: c.id, type, rank: RANK[type], title, why, at: atTs, actions, ref });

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
  const R = rulesOf(world);
  const consent = c.consent || /** @type {any} */ ({});
  const coachWord = "Vu avec " + first;
  const cap = (/** @type {number} */ t) => Math.min(now, t);
  // ---------- 7. Activité : paiements (même en pause)
  const b = c.billing;
  for (const p of b ? arr(b.payments) : []) {
    if (!p || p.status === "paye" || typeof p.date !== "string") continue;
    const late = gap(p.date, today);
    if (!(p.status === "en_retard" || (p.status === "en_attente" && late > 7))) continue;
    out.push(card(c, "activite", `c-act-pay-${p.id}`, `Paiement en retard : ${first}`,
      `${eur(p.amount)} du ${fmtDM(p.date)}${p.label ? ` (${low(p.label)})` : ""}, en attente depuis ${plural(Math.max(1, late), "jour")}.`,
      cap(at(shift(p.date, 7), 9, 0, tz)), [{ id: "paye", label: "Marquer payé", primary: true }, { id: "relancer", label: "Préparer un rappel" }, { id: "plus_tard", label: "Plus tard" }],
      { kind: "paiement", paymentId: p.id, amount: p.amount, date: p.date }));
  }
  if (!active) return out;
  const program = programFor(world, c.id);
  // ---------- 1. Sécurité
  if (c.health && c.health.flagged && !c.health.coachAck) {
    const yes = Object.entries(c.health.answers || {}).filter(([, v]) => v === true).map(([k]) => /** @type {any} */ (HEALTH_SHORT)[k] || k);
    const t = c.invite && isNum(c.invite.joinedAt) && dayKeyOf(c.invite.joinedAt, tz) === c.health.date ? c.invite.joinedAt : at(c.health.date || today, 9, 0, tz);
    out.push(card(c, "securite", `c-sec-health-${c.id}-${c.health.date}`, `${first} a répondu « oui » au questionnaire santé`,
      `Oui à : ${joinFr(yes.slice(0, 3)) || "une question"}. Le conseil d'en parler à un professionnel de santé s'est affiché. Confirme que tu en as tenu compte.`,
      cap(t), [{ id: "vu", label: coachWord, primary: true }, { id: "repondre", label: "Répondre" }, { id: "ouvrir", label: "Voir les réponses" }],
      { kind: "sante", date: c.health.date }));
  }
  if (consent.forme !== false) {
    for (const date of [today, shift(today, -1)]) {
      const day = days[date];
      const p = painOf(day && day.readiness);
      if (!p || p.score < R.painThreshold) continue;
      const logs = logsOf(day);
      const subs = logs.flatMap(l => arr(l.subs).filter(s => s && /douleur/i.test(s.why || "")).map(s => ({ ...s, logId: l.id })));
      const pAt = arr(world.messages).filter(m => m && m.clientId === c.id && m.from === "app" && m.ref && m.ref.id === `pain_${date}_${p.zone}`).reduce((x, m) => Math.max(x, m.at), 0)
        || (day.readiness && isNum(day.readiness.at) ? day.readiness.at : at(date, 9, 0, tz));
      const during = logs.some(l => isNum(l.startedAt) && l.startedAt <= pAt && (!isNum(l.endedAt) || l.endedAt >= pAt));
      const coachAlt = subs.filter(s => s.to);
      let why = `Douleur signalée ${during ? "pendant la séance" : momentTxt(pAt, now, tz)}, au-dessus de ton seuil (${R.painThreshold}).`;
      if (coachAlt.length) {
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
      out.push(card(c, "securite", `c-sec-pain-${c.id}-${date}-${p.zone}`, `${first} a mal ${zoneAu(p.zone)} (${p.score}/10)`, why, cap(pAt), actions,
        { kind: "douleur", date, zone: p.zone, score: p.score, logId: live ? live.id : subs.length ? subs[0].logId : undefined, subs: subs.map(s => ({ itemId: s.itemId, from: s.from, to: s.to })), alertId: `pain_${date}_${p.zone}`, ...(p.note ? { note: p.note } : {}) }));
      break;
    }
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
  for (const m of msgs) if (m.from === "coach" && m.at <= now && m.at > lastCoach) lastCoach = m.at;
  const pending = msgs.filter(m => m.from === "eleve" && m.at > lastCoach && m.at <= now && ["texte", "vocal", "photo"].includes(m.kind) && !(m.kind === "texte" && isAck(m.text)));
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
      [{ id: "repondre", label: "Répondre", primary: true }, { id: "vu", label: "Marquer comme lu" }, { id: "plus_tard", label: "Plus tard" }],
      { messageIds: pending.map(m => m.id), excerpt: txt ? cut(txt, 200) : "", firstAt: f.at, kind }));
  }
  // ---------- 3. Bilans à valider
  for (const chk of arr(world.checkins)) {
    if (!chk || chk.clientId !== c.id || chk.status !== "a_valider") continue;
    const m = chk.metrics || /** @type {any} */ ({});
    const bits = [];
    if (isNum(m.planned) && m.planned > 0) bits.push(doneOf(m.done, m.planned));
    else if (isNum(m.done)) bits.push(plural(m.done, "séance"));
    if (isNum(m.weightAvg) && isNum(m.weightPrevAvg)) { const d = Math.round((m.weightAvg - m.weightPrevAvg) * 10) / 10; bits.push(`poids ${d > 0 ? "+" : d < 0 ? "−" : "±"}${num(Math.abs(d), 1)} kg`); }
    if (Array.isArray(m.prs) && m.prs.length) bits.push(plural(m.prs.length, "record"));
    const nProp = arr(chk.proposals).filter(id => { const d = arr(world.decisions).find(x => x && x.id === id); return d && d.status === "proposee"; }).length;
    const sub = /** @type {any} */ (chk).submittedAt;
    const ans = chk.answers ? "Réponses reçues." : "Pas encore de réponses.";
    out.push(card(c, "bilan", `c-bilan-${chk.id}`, `Bilan ${deNom(first)} à valider`,
      `Semaine du ${fmtDM(chk.week)} : ${bits.join(", ") || "rien de noté"}.${nProp ? ` ${nProp > 1 ? `${nProp} propositions` : "Une proposition"} à valider.` : ""} ${ans}`,
      cap(isNum(sub) ? sub : at(dueFor(c, chk.week), 8, 0, tz)), [{ id: "ouvrir", label: "Ouvrir le bilan", primary: true }, { id: "plus_tard", label: "Plus tard" }],
      { checkinId: chk.id, week: chk.week }));
  }
  // ---------- 4. Décrochage (pas en présentiel : le coach voit l'élève)
  if (program && c.format !== "presentiel" && c.since && gap(c.since, today) >= 3) {
    const sickRecent = [0, 1, 2].some(i => days[shift(today, -i)] && days[shift(today, -i)].sick);
    const last = lastActivityAt(world, c, now);
    const lastDay = last ? dayKeyOf(last, tz) : c.since;
    const silent = gap(lastDay, today);
    const ag = agenda(c, program, days, R, now, { decisions: world.decisions });
    const past = ag.days.filter(d => d.date < today && d.kind === "seance" && (d.status === "faite" || d.status === "manquee"));
    let streak = 0;
    for (let i = past.length - 1; i >= 0 && past[i].status === "manquee"; i--) if (!past[i].sick) streak++;
    const missed = past.filter(d => d.status === "manquee" && !d.sick && d.date > lastDay).map(d => d.date);
    const souple = ag.schedule.mode === "souple";
    const perWeek = ag.schedule.perWeek || 3;
    const hit = !sickRecent && ((silent >= 3 && missed.length >= 1) || streak >= 2 || (souple && silent >= Math.max(4, Math.ceil(7 / perWeek) + 1)));
    if (hit) {
      const title = silent >= 3 ? `${first} n'a rien noté depuis ${silent} jours` : `${first} a raté ${streak} séances de suite`;
      const lastTxt = last ? `Dernière saisie ${jourTxt(lastDay, today)}.` : "Aucune saisie pour l'instant.";
      const mTxt = missed.length ? ` ${missed.length > 1 ? "Séances manquées" : "Séance manquée"} : ${joinFr(missed.slice(-3).map(d => jourTxt(d, today)))}.` : "";
      out.push(card(c, "decrochage", `c-dec-${c.id}-${lastDay}`, title, `${lastTxt}${mTxt}`,
        cap(missed.length ? at(shift(missed[0], 1), 8, 0, tz) : (last || now) + 3 * 86400000),
        [{ id: "relancer", label: "Relancer", primary: true }, { id: "ouvrir", label: "Ouvrir la fiche" }, { id: "plus_tard", label: "Plus tard" }],
        { lastActivityAt: last, missed, days: silent }));
    }
  }
  // ---------- 5. Décisions à approuver
  const props = arr(world.decisions).filter(d => d && d.clientId === c.id && d.status === "proposee");
  const prog = props.filter(d => d.family === "progression");
  for (const d of props.filter(x => x.family !== "progression")) {
    out.push(card(c, "decision", `c-decision-${d.id}`, `${first} : ${low(d.title)} ?`, d.why, cap(d.at),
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
  // ---------- 6. Bravo
  for (const date of [today, shift(today, -1)]) {
    const prs = logsOf(days[date]).filter(l => l.by !== "coach" && countsForAgenda(l)).flatMap(l => setsOf(l)).filter(s => isRecordSet(s) && s.exerciseId);
    if (!prs.length) continue;
    const best = prs.reduce((a, s) => ((s.kg || 0) > (a.kg || 0) ? s : a), prs[0]);
    const name = exName(best.exerciseId);
    const nEx = new Set(prs.map(s => s.exerciseId)).size;
    out.push(card(c, "bravo", `c-bravo-pr-${c.id}-${date}`, `${first} a battu ${nEx > 1 ? `${nEx} records` : "un record"}`,
      `${name} : ${setTxt(best)}, ${date === today ? "aujourd'hui" : "hier"}. Meilleur résultat jusqu'ici.`, cap(best.at),
      [{ id: "feliciter", label: "Féliciter", primary: true }, { id: "vu", label: "Vu" }], { kind: "record", date, exerciseId: best.exerciseId, kg: best.kg, reps: best.reps, sec: best.sec }));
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
  // ---------- 7. Activité : forfait qui se termine
  if (b && b.formula === "forfait" && isNum(b.sessionsTotal) && b.sessionsTotal > 0) {
    const used = isNum(b.sessionsUsed) ? b.sessionsUsed : 0;
    const left = b.sessionsTotal - used;
    const sc = scheduleOf(program);
    const perWeek = sc.mode === "fixe" ? sc.days.length : sc.perWeek || 2;
    const end = shift(today, Math.max(0, Math.ceil((Math.max(0, left) / perWeek) * 7)));
    if (left <= 0 || (left <= 3 && gap(today, end) <= 14)) {
      out.push(card(c, "activite", `c-act-forfait-${c.id}-${b.start}`, `Forfait ${deNom(first)} : ${left > 0 ? `${left} ${left > 1 ? "séances restantes" : "séance restante"}` : "terminé"}`,
        `${used > b.sessionsTotal ? `${used} séances utilisées pour un forfait de ${b.sessionsTotal}.` : `${used} ${used > 1 ? "séances" : "séance"} sur ${b.sessionsTotal} ${used > 1 ? "utilisées" : "utilisée"}.`}${left > 0 ? ` ${endDot(`À ce rythme, fin vers le ${fmtDM(end)}`)}` : " Pense au renouvellement."}`,
        cap(at(today, 6, 0, tz)), [{ id: "relancer", label: "Préparer un rappel", primary: true }, { id: "vu", label: "Vu" }, { id: "plus_tard", label: "Plus tard" }],
        { kind: "forfait", remaining: left, total: b.sessionsTotal, endsAround: end }));
    }
  }
  return out;
}

/** Date du bilan (copie locale pour éviter un import circulaire). @param {Client} c @param {string} week */
function dueFor(c, week) {
  const d = c && c.weekly && Number.isInteger(c.weekly.day) && c.weekly.day >= 1 && c.weekly.day <= 7 ? c.weekly.day : 1;
  return kn(dn(week) + (d >= 5 ? d - 1 : 7 + d - 1));
}

/** @param {World} world @param {string} id @param {number} now */
const hidden = (world, id, now) => { const s = world.cards && world.cards[id]; return !!s && (isNum(s.done) || (isNum(s.snoozedUntil) && s.snoozedUntil > now)); };

/**
 * File « À traiter » triée (rang, puis plus récent d'abord), regroupée et plafonnée.
 * `opts.all` : toutes les cartes, masquées comprises, sans plafond (pour traiter une carte).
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
        why: `${joinFr(names.length > 3 ? [...shown, `${names.length - 3} autre${names.length - 3 > 1 ? "s" : ""}`] : shown)} : environ ${Math.max(1, Math.round(bilans.length * 1.5))} min avec le parcours des bilans.`,
        at: Math.max(...bilans.map(c => c.at)), actions: [{ id: "ouvrir", label: "Ouvrir les bilans", primary: true }, { id: "plus_tard", label: "Plus tard" }],
        ref: { checkinIds: ids, clientIds: bilans.map(c => c.clientId) } });
    }
  }
  cards.sort((a, b) => a.rank - b.rank || b.at - a.at || (a.id < b.id ? -1 : 1));
  return opts.all ? cards : cards.slice(0, MAX_CARDS);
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
      if (ref.kind === "sante") return pick([
        `Bonjour ${first}, j'ai bien vu ta réponse au questionnaire santé. Avant qu'on démarre, parles-en à ton médecin et dis-moi son avis : j'adapterai le programme en conséquence.`,
        `Merci pour tes réponses, ${first}. Tu as répondu « oui » à une question : prends l'avis d'un professionnel de santé avant de reprendre, et tiens-moi au courant. On construira la suite ensemble.`,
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
      const t = String(ref.excerpt || "").toLowerCase();
      let hint = "";
      if (/mal|douleur|genou|dos|épaule|epaule|cheville/.test(t)) hint = " Pour la gêne, reste sur des mouvements sans douleur et dis-moi comment ça évolue.";
      else if (/rempla|machine|exercice|matériel|materiel|salle/.test(t)) hint = " Tu peux prendre l'alternative prévue dans ta séance, elle travaille les mêmes muscles.";
      else if (/manger|repas|calorie|prot|faim|régime|regime/.test(t)) hint = " Côté repas, garde une source de protéines à chaque repas, c'est le plus important.";
      else if (/fatigu|crevé|creve|sommeil|dormi/.test(t)) hint = " Si la fatigue est là, fais ta séance en mode léger : c'est mieux que rien.";
      else if (/séance|seance|décaler|decaler|demain|semaine/.test(t)) hint = " Pour l'organisation, fais au mieux avec ta semaine : l'app décale la séance si besoin.";
      return pick([
        `Salut ${first}, merci pour ton message.${hint} Je te réponds plus en détail ce soir.`,
        `Bonne question, ${first} !${hint} Dis-moi si ça te va.`,
        `Merci ${first}.${hint} On en reparle à ta prochaine séance si tu veux.`,
      ]);
    }
    case "decrochage": {
      const missed = Array.isArray(ref.missed) && ref.missed.length ? ref.missed[ref.missed.length - 1] : null;
      const today = todayOf(c, now);
      const m = missed ? ` Je n'ai pas vu passer ta séance de ${jourTxt(missed, today)}.` : " Je n'ai pas eu de nouvelles ces derniers jours.";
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
      const ex = ref.exerciseId ? exName(ref.exerciseId) : "Exercice";
      const perf = setTxt(ref);
      return pick([
        `Bravo ${first} ! ${ex} : ${perf}, c'est ton meilleur résultat. Le travail paie, continue comme ça.`,
        `Record battu, ${first} ! ${ex} : ${perf}. Ça mérite d'être fêté.`,
        `Énorme, ${first} ! ${ex} : ${perf}. On garde cet élan pour la suite.`,
      ]);
    }
    case "activite": {
      if (ref.kind === "paiement") return pick([
        `Bonjour ${first}, petit rappel : le paiement de ${eur(ref.amount)} du ${fmtDM(ref.date)} est toujours en attente. Dis-moi si tu as besoin d'un autre moyen de paiement.`,
        `Salut ${first}, je crois que le règlement du ${fmtDM(ref.date)} (${eur(ref.amount)}) m'a échappé. Tu peux regarder quand tu as un moment ? Merci !`,
      ]);
      const left = isNum(ref.remaining) ? ref.remaining : 0;
      return pick([
        `Salut ${first}, il te reste ${plural(Math.max(0, left), "séance")} sur ton forfait de ${num(ref.total, 0)}. On en reprend un pour la suite ?`,
        `Bonjour ${first}, ton forfait arrive bientôt au bout (${plural(Math.max(0, left), "séance")} ${left > 1 ? "restantes" : "restante"}). Je te prépare le suivant ?`,
      ]);
    }
    case "bilan": {
      const chk = arr(world.checkins).find(x => x && x.id === ref.checkinId);
      if (!chk) return `Merci pour ton bilan, ${first} !`;
      const m = chk.metrics || /** @type {any} */ ({});
      const parts = [];
      if (isNum(m.planned) && m.planned > 0) parts.push(m.done >= m.planned ? `${doneOf(m.done, m.planned)}, rien à redire` : `${doneOf(m.done, m.planned)}, on vise un peu plus la semaine prochaine`);
      if (Array.isArray(m.prs) && m.prs.length) parts.push(`et ${m.prs.length > 1 ? `${m.prs.length} records` : `un record en ${low(m.prs[0].name)}`}`);
      const w = isNum(m.weightAvg) && isNum(m.weightPrevAvg) ? m.weightAvg - m.weightPrevAvg : null;
      const wTxt = w === null ? "" : Math.abs(w) < 0.15 ? " Le poids est stable." : w < 0 ? " Le poids baisse tranquillement." : " Le poids remonte un peu.";
      const win = chk.answers && chk.answers.win ? ` Bravo pour ta victoire de la semaine !` : "";
      return pick([
        `Belle semaine ${first} : ${parts.join(" ") || "merci pour tes saisies"}.${wTxt}${win} On continue comme ça.`,
        `Merci pour ton bilan, ${first}. ${parts.length ? `${parts.join(" ")}.` : ""}${wTxt}${win} Je garde le cap pour la semaine prochaine.`,
      ]).replace(/\s+/g, " ").trim();
    }
    default:
      return `Salut ${first} !`;
  }
}

