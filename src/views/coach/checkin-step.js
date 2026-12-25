// @ts-check
/* Un bilan à l'écran, sur une seule page : ce que l'élève en dit, ce qui attend une décision, la réponse, déjà prête ; puis sa semaine
   en une phrase, et ses chiffres (recalculés tant qu'il n'est pas validé : les mêmes que la fiche).
   Ce qui touche à la santé passe avant tout et reste toujours visible. Rien ne part à l'IA sans geste, sauf si le coach a
   choisi « Bilans préparés » (Moi) : alors résumé et brouillon arrivent seuls à l'ouverture.
   Le pied ne porte qu'un bouton : « Envoyer à Julie », ou « Valider sans répondre » (⌘/Ctrl + Entrée sur ordinateur). Tant que la réponse
   n'a pas été à l'écran jusqu'au bout, il dit « Lire avant d'envoyer » et l'amène : rien ne part sans avoir été vu (RC1-06). */
import { html, useState, useMemo, useEffect, useRef } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { fmtLong, fmtDM, dayName, dayShort, weekday, diffDays, mondayOf, addDays } from "../../lib/dates.js";
import { num, kg as fmtKg, signed, cap, pluralWord } from "../../lib/format.js";
import { approveDecision, bilanAsks, refuseDecision, draftFor, zoneAu, checkinCareNow, careNotice, checkinTold, toldNotice, toldQuiet, checkinDecisions, daysOf, freshCheckin, dueOf, todayOf, proposalExpired, decisionTitle, coachWhy, shownName, third, rulesOf, liftedBefore, painWord, stillAhead, unsaidSaid, cmTxt, cmDiff, dateIn, hidesWeight } from "../../engine/index.js";
import { measureOf } from "../../domain/measures.js";
import { Avatar, AiBadge, Status, Notice, Button, IconButton, Skeleton } from "../../ui/components.js";
import { useToast } from "../../ui/screen.js";
import { Icon } from "../../ui/icons.js";
import { useReveal } from "../../ui/reveal.js";
import { detectDangerIn } from "../../ai/safety.js";
import { FLAGS } from "../../config.js";
import { fullName, longName } from "./queue-data.js";
import { answerWord, cut, firstWords, shareableMetrics, prTxt, approvedToast, lightOf, checkinNotes, deNom, queNom, endDot, keepUnits, openQuestion, bilanLateDays } from "./queue-logic.js";
import { useCopilot, summaryOr, bilanCard, bilanRequests, readyCopilot, copilotOn, autoBilans, COACH_DANGER_NOTE } from "./queue-ai.js";
import { useReply, CardContext } from "./queue-reply.js";
import { useReadFirst } from "./read-first.js";
import { useKnow } from "./know.js";
import { useAskedDay } from "./reply-move.js";
import { bilanKey } from "./queue-drafts.js";
import { canRecord } from "./client-voice.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Checkin} Checkin */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Decision} Decision */
/** @typedef {import("../../lib/types.js").CheckinMetrics} CheckinMetrics */
/** @typedef {{kind:'texte', text:string}|{kind:'vocal', blobId:string, sec:number}} CheckinReply */
/** Réponse à la question restée ouverte, envoyée avec la validation du bilan (CR-03).
 * @typedef {{ cardId:string, clientId:string, text:string, ai:boolean }} CheckinAnswer */
/** @typedef {{ key:string, k:string, v:string, delta?:string|null, dir?:'up'|'down'|'flat', good?:boolean|null, sub?:string }} Kpi */

/** Touche du raccourci : ⌘ sur Mac, Ctrl ailleurs. */
const MOD_KEY = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent || "") ? "⌘" : "Ctrl";

/** Réponses chiffrées du bilan, dans l'ordre d'affichage. @type {('energy'|'sleep'|'stress'|'hunger')[]} */
const ANSWER_KEYS = ["energy", "sleep", "stress", "hunger"];

/** @param {unknown} v @returns {v is number} */
const isNum = v => typeof v === "number" && Number.isFinite(v);
/** @param {number} v */
const r1 = v => Math.round(v * 10) / 10;
/** Espace insécable entre un nombre et son unité (« 1,8\u00a0t », « −76\u00a0% »). */
const NB = "\u00a0";

export { shareableMetrics, prTxt };

/** Jours des séances manquées, en court : « (mer., dim.) ». @param {unknown} list */
export function missedDays(list) {
  const days = Array.isArray(list) ? list.filter(d => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d)).sort() : [];
  return days.length && days.length <= 4 ? ` (${days.map(d => dayShort(weekday(d))).join(", ")})` : "";
}

/** Forme moyenne de la semaine (forme du jour notée de 1 à 3) en un mot. @param {number} f */
export const formeWord = f => third(f, "Basse", "Correcte", "Bonne");

/**
 * Chiffres clés (4 au plus) : séances, total soulevé, poids moyen et forme si partagés, sinon records et jours notés.
 * `light` : semaine allégée (`week`) ou semaine d'avant allégée (`prev`), pour ne pas lire un « +91 % » sans contexte ; charges déjà
 * notées la semaine d'avant (`last`) ou plus tôt (`ever`) : « première semaine notée » seulement si c'est vrai (V5C-10).
 * Semaine pas finie (`m.ahead`) : le total de la fiche, « une encore prévue », et pas de volume comparé à une semaine entière (V5C-07).
 * @param {CheckinMetrics} m @param {Client} c @param {{ week?: boolean, prev?: boolean, last?: boolean, ever?: boolean }} [light] @returns {Kpi[]}
 */
export function checkinKpis(m, c, light = {}) {
  /** @type {Kpi[]} */
  const out = [];
  const planned = isNum(m.planned) ? m.planned : 0, done = isNum(m.done) ? m.done : 0;
  const missed = Array.isArray(m.missed) ? m.missed.length : 0;
  // Présentiel que personne n'a noté : ni fait, ni manqué (la file le demande au coach).
  const un = (m.unnoted || []).length, blank = un ? `${unsaidSaid(un)}${missedDays(m.unnoted)}` : "", left = stillAhead(m.ahead);
  // Arrêtées avant la fin : comptées comme chez l'élève, et dites à côté (VE-13).
  const stop = isNum(m.stopped) && m.stopped > 0 ? `${m.stopped} ${m.stopped > 1 ? "arrêtées" : "arrêtée"} avant la fin` : "", early = stop && ` · ${stop}`;
  out.push({
    key: "seances", k: "Séances", v: planned > 0 && done <= planned ? `${done} sur ${planned}` : String(done),
    sub: planned > 0 && done > planned ? `${pluralWord(done, "séance faite", "séances faites")} (${planned} ${planned > 1 ? "prévues" : "prévue"})${early}`
      : planned > 0 ? [stop, left, missed ? `${missed} pas faite${missed > 1 ? "s" : ""}${missedDays(m.missed)}` : "", blank].filter(Boolean).join(" · ") : done ? `${pluralWord(done, "séance faite", "séances faites")}${early}${blank && ` · ${blank}`}` : blank || (m.waiting ? `programme pas commencé, ${m.waiting} ${m.waiting > 1 ? "séances prévues" : "séance prévue"}` : "aucune séance prévue"),
  });
  const t = isNum(m.tonnage) ? m.tonnage : 0, tp = isNum(m.tonnagePrev) ? m.tonnagePrev : 0;
  if (t > 0 || tp > 0) {
    const d = tp > 0 && t > 0 && !left ? Math.round(((t - tp) / tp) * 100) : null;
    out.push({
      key: "volume", k: "Total soulevé", v: t >= 1000 ? `${num(t / 1000, 1)}${NB}t` : `${num(t, 0)}${NB}kg`,
      delta: d === null ? null : d === 0 ? "stable" : `${signed(d, 0)}${NB}%`, dir: d === null || d === 0 ? "flat" : d > 0 ? "up" : "down", good: null,
      sub: !t ? `rien de soulevé${left ? " pour l'instant" : ""}` : left || (d === null && light.last) ? "semaine pas encore finie" : d === null ? (light.ever ? "rien de soulevé la semaine d'avant" : "première semaine notée") : light.week ? "semaine allégée, prévue" : light.prev ? "semaine d'avant allégée" : "par rapport à la semaine d'avant",
    });
  }
  const consent = c.consent || /** @type {any} */ ({});
  if (consent.corps !== false && isNum(m.weightAvg)) {
    const diff = isNum(m.weightPrevAvg) ? r1(m.weightAvg - m.weightPrevAvg) : null;
    const goal = c.goal && c.goal.type;
    const good = diff === null || diff === 0 ? null : goal === "perte_de_poids" ? diff < 0 : goal === "prise_de_muscle" ? diff > 0 : null;
    out.push({
      key: "poids", k: "Poids moyen", v: keepUnits(fmtKg(r1(m.weightAvg))),
      delta: diff === null ? null : diff === 0 ? "stable" : `${signed(diff, 1)}${NB}kg`, dir: diff === null || diff === 0 ? "flat" : diff > 0 ? "up" : "down", good,
      sub: diff === null ? "pas de pesée la semaine d'avant" : "par rapport à la semaine d'avant",
    });
  }
  if (consent.forme !== false && isNum(m.readinessAvg)) {
    // En mots seulement : les réponses du bilan sont notées sur 5, une seule échelle chiffrée à l'écran. Seuils du
    // résumé (≥ 2,5 plutôt bonne, ≥ 1,8 correcte, sinon basse) ; « Basse » et non « En baisse » : c'est une moyenne.
    out.push({ key: "forme", k: "Forme du jour", v: formeWord(m.readinessAvg), sub: "en moyenne" });
  } else if (consent.forme !== false && m.formHalf) {
    // Dite à moitié : la tuile dit laquelle des deux on connaît, et ce qui manque (RC-04).
    const h = m.formHalf, d = h.sleepDays || 0, e = h.energyDays || 0;
    out.push(isNum(h.sleep) ? { key: "forme", k: d > 1 ? "Nuits de la semaine" : "Nuit notée", v: d > 1 ? third(h.sleep, "Mauvaises", "Correctes", "Bonnes") : third(h.sleep, "Mauvaise", "Correcte", "Bonne"), sub: `${d > 1 ? `${d} notées` : "une seule"}, énergie ${isNum(h.energy) ? third(h.energy, "basse", "moyenne", "haute") : "pas dite"}` }
      : { key: "forme", k: "Énergie de la semaine", v: isNum(h.energy) ? third(h.energy, "Basse", "Moyenne", "Haute") : "Pas dite", sub: `${e} ${pluralWord(e, "jour noté", "jours notés")}, nuits pas dites` });
  }
  const prs = Array.isArray(m.prs) ? m.prs : [];
  out.push({ key: "records", k: "Records", v: String(prs.length), sub: prs.length ? keepUnits(cut(`${prs[0].name} : ${prTxt(prs[0])}`, 42)) : "aucun sur la semaine" });
  const logged = isNum(m.loggedDays) ? Math.min(7, m.loggedDays) : 0;
  out.push({ key: "jours", k: "Jours notés", v: `${logged} sur 7`, sub: "saisies de la semaine" });
  return out.slice(0, 4);
}

/** Les tours mesurés cette semaine-là, avec l'écart depuis la fois d'avant : dit, jamais jugé. @param {CheckinMetrics} m @param {string} to fin de la semaine */
export const measureLinesOf = (m, to) => (m.measures || []).flatMap(x => {
  const k = measureOf(x.id);
  return k ? [{ id: k.id, name: k.name, v: cmTxt(x.cm), sub: isNum(x.was) && x.since ? `${cmDiff(x.cm - x.was).replace(/^s/, "S")} depuis le ${dateIn(x.since, to)}` : "Première mesure" }] : [];
});

/** Statut d'une proposition déjà tranchée (icône + mot). */
const DEC_STATUS = {
  approuvee: { tone: "ok", icon: "circle-check", label: "Approuvée" },
  appliquee: { tone: "ok", icon: "circle-check", label: "Appliquée" },
  refusee: { tone: "neutral", icon: "circle-x", label: "Refusée" },
  annulee: { tone: "neutral", icon: "undo-2", label: "Annulée" },
};

/** Une ligne de chiffres : le nom et ce qui l'explique, la valeur à droite. @param {{ k: any, sub?: any, v: any, d?: string|null, good?: boolean|null }} p */
const Fact = ({ k, sub, v, d, good }) => html`<li class="ca-fact">
  <span class="ca-fact-k wrap-any">${k}${sub && html`<span class="small muted">${sub}</span>`}</span>
  <span class="ca-fact-v tnum">${v}${d && html`<span class=${`small${good === true ? " ok" : good === false ? " warn" : ""}`}>${d}</span>`}</span>
</li>`;

/** « Thomas : 1 séance sur 3. … » sous « Sa semaine » : sans son nom, et le début seulement quand les chiffres sont repliés. @param {string} text @param {string} first @param {boolean} full */
function weekSaid(text, first, full) {
  const own = [first, first.replace(/ \p{Lu}\.$/u, "")].find(n => text.startsWith(`${n} : `)); // deux Thomas : « Thomas P. » à l'écran, « Thomas » dans le résumé
  const t = own ? cap(text.slice(own.length + 3)) : text;
  return full ? t : firstWords(t, 125).short;
}

/** Une zone qui a fait mal cette semaine : la note la plus haute, et le jour (ou combien de jours). @param {{ p: any, word: string, tone: string, days: number }} props */
const PainLine = ({ p, word, tone, days }) => html`<p class=${`ca-pain t-${tone}`}>
  <${Icon} name=${tone === "danger" ? "shield-alert" : tone === "warn" ? "triangle-alert" : "info"} />
  <span class="grow">${cap(word)} ${zoneAu(p.zone)}, ${days > 1 ? `${days} jours` : dayName(weekday(p.date))}</span>
  <span class="tnum strong">${p.score}/10</span>
</p>`;

/**
 * Sa semaine en une phrase : le résumé du moteur ; celui du copilote sur demande (« Résumer avec ton copilote »), ou tout
 * seul à l'ouverture si le coach l'a choisi (souvent déjà prêt : préparé pendant le bilan d'avant). S'il ne répond
 * pas, la phrase du moteur reste.
 * @param {{ chk: Checkin, input: any, first: string, blocked: boolean, auto: boolean, full: boolean, children?: any }} props
 *   `full` : le résumé entier (chiffres ouverts), sinon son début ; `children` : entre la phrase et le copilote
 */
function SummaryBlock({ chk, input, first, blocked, auto, full, children }) {
  const cop = useCopilot();
  const base = chk.summary && typeof chk.summary.text === "string" && chk.summary.text.trim() ? chk.summary : null;
  const aiOn = FLAGS.ai && !blocked;
  const ready = useMemo(() => (aiOn ? readyCopilot("resume_bilan", input) : ""), []);
  const ask = (/** @type {boolean} */ shared) => cop.run("resume_bilan", input, F => (chk.metrics && chk.metrics.ahead && base ? base.text : summaryOr(F, input.metrics, input.answers, first, base ? base.text : "")), { shared });
  useEffect(() => {
    if (!auto || !aiOn || ready || !copilotOn()) return;
    ask(true);
  }, []);
  const st = cop.st;
  let text = base ? base.text : "";
  let ai = !!base && base.by === "ia";
  if (ready) { text = ready; ai = true; }
  else if (st.status === "done") { text = st.text; ai = true; }
  else if (st.status === "fallback" && st.text) { text = st.text; ai = false; }
  const loading = st.status === "loading";
  return html`<div class="ca-sum" aria-busy=${loading ? "true" : undefined}>
    ${loading
      ? html`<span class="hstack ca-ai-wait" role="status"><${Icon} name="loader-circle" class="spin" /><span class="small">Ton copilote résume la semaine…</span></span>
        <div class="stack" style="--gap:6px" aria-hidden="true"><${Skeleton} h=${14} /><${Skeleton} h=${14} /><${Skeleton} h=${14} w="70%" /></div>`
      : html`${ai && html`<${AiBadge} label="Résumé par ton copilote" />`}
        ${text ? html`<p class="ca-sum-text wrap-any">${ai ? text : weekSaid(text, first, full)}</p>` : html`<p class="small muted">Rien à résumer cette semaine.</p>`}`}
    ${st.status === "fallback" && html`<p class="xs muted ca-note" role="status">${st.note}</p>`}
    ${st.status === "danger" && !blocked && html`<${Notice} tone="danger" icon="shield-alert">${COACH_DANGER_NOTE}<//>`}
    ${children}
    ${!loading && aiOn && !ai && st.status !== "fallback" && html`<button type="button" class="btn ghost ca-tap ca-sum-ai" onClick=${() => { haptic("tap"); ask(false); }}><${Icon} name="sparkles" />Résumer avec ton copilote</button>`}
  </div>`;
}

/**
 * Titre d'une proposition : celui du moteur (`E.decisionTitle`), en date absolue pour une semaine allégée
 * (« Semaine du 21 décembre allégée »), le même dans la réponse préremplie et le reçu de la fiche (CR-07).
 * @param {Decision} d
 */
export const proposalTitle = d => decisionTitle(d);

/**
 * Une proposition du moteur : titre, raison (le reste et la règle derrière « voir plus »), puis Approuver / Refuser (un geste)
 * ou son statut. Une semaine allégée dont la semaine est passée ne s'approuve plus : elle écrirait dans le passé.
 * @param {{ d: Decision, client: Client, today: string, onDecide: (d: Decision, ok: boolean) => void }} props
 */
function ProposalCard({ d, client, today, onDecide }) {
  const [more, setMore] = useState(false);
  const data = d.data || {};
  const expired = proposalExpired(d, today);
  const st = expired ? { tone: "neutral", icon: "clock", label: "Semaine passée" } : d.status !== "proposee" ? /** @type {any} */ (DEC_STATUS)[d.status] : null;
  const kcal = d.kind === "calories" && isNum(data.from) && isNum(data.to);
  const why = coachWhy(client, d), said = firstWords(why);
  return html`<article class=${`card pad ca-prop${st ? " decided" : ""}`}>
    <div class="between">
      <h4 class="ca-h4">${proposalTitle(d)}</h4>
      ${st && html`<${Status} tone=${st.tone} icon=${st.icon} label=${st.label} />`}
    </div>
    ${kcal && html`<p class="ca-kcal tnum"><span>${num(data.from, 0)}</span><${Icon} name="arrow-right" /><span class="strong">${num(data.to, 0)} kcal</span><span class="muted">par jour</span></p>`}
    <p class="small sub wrap-any">${more ? why : said.short}</p>
    ${more && d.rule && html`<p class="ca-rule"><${Icon} name="sliders-horizontal" /><span>${d.rule}</span></p>`}
    ${(said.more || !!d.rule) && html`<button type="button" class="ca-link ca-more" aria-expanded=${String(more)} onClick=${() => { setMore(!more); haptic("tick"); }}>${more ? "voir moins" : "voir plus"}</button>`}
    ${expired && html`<p class="small strong">${`Elle visait la semaine du ${fmtDM(data.week)}, déjà passée : rien ne change.`}</p>`}
    ${!st && html`<div class="ca-prop-acts">
      <button type="button" class="btn soft" onClick=${() => onDecide(d, true)}><${Icon} name="check" />Approuver</button>
      <button type="button" class="btn secondary" onClick=${() => onDecide(d, false)}>Refuser</button>
    </div>`}
  </article>`;
}

/**
 * Écran d'un bilan.
 * @param {{ w: World, chk: Checkin, client: Client, now: number, flag: {tone:'danger'|'warn', icon:string, label:string}|null,
 *   wide: boolean, focus: boolean, detail?: boolean, onDetail?: (open: boolean) => void,
 *   onValidate: (reply: CheckinReply|undefined, ai: boolean, answer?: CheckinAnswer) => boolean,
 *   onArchive: () => void, onOpenClient: () => void, holding?: () => boolean }} props
 *   detail : les chiffres de la semaine sont ouverts (gardé d'un bilan à l'autre) ; onArchive : range un vieux bilan sans
 *   réponse, sans le valider ; holding : vrai juste après l'arrivée du bilan (double toucher, NC-04) : le raccourci clavier attend aussi.
 */
export function CheckinStep({ w, chk: stored, client, now, flag, wide, focus, detail = false, onDetail, onValidate, onArchive, onOpenClient, holding }) {
  const toast = useToast();
  const first = shownName(w, client) || "Ton élève";
  // Réglage lu une fois par bilan : le copilote ne part seul que si le coach l'a demandé.
  const [auto] = useState(() => autoBilans());
  // Chiffres recalculés sur les saisies du moment (séance manquée ou rattrapée depuis la date du bilan) : les mêmes
  // que la fiche, et ceux qui partent avec la réponse (figés à la validation).
  const chk = freshCheckin(w, stored, now);
  const m = useMemo(() => shareableMetrics(chk.metrics || /** @type {any} */ ({}), client), [chk.id, chk.metrics, client.consent]);
  const light = useMemo(() => ({ ...lightOf(w.decisions || [], client.id, chk.week), ...liftedBefore(daysOf(w, client.id), chk.week) }), [chk.id, w.decisions, w.days]);
  const limit = rulesOf(w, client.id).painThreshold;
  const notes = checkinNotes(chk);
  const kpis = useMemo(() => checkinKpis(m, client, light), [m, light]);
  const tape = measureLinesOf(m, addDays(chk.week, 6));
  const answers = chk.answers || null;
  const blocked = useMemo(() => !!detectDangerIn([answers && answers.win, answers && answers.hard].filter(s => typeof s === "string")), [answers]);
  const decisions = checkinDecisions(w, chk);
  const today = todayOf(client, now);
  // Signe grave ou douleur forte dans la semaine, ou depuis (VC-05), ou signe dit dans ses réponses : en premier, et ni résumé ni brouillon
  // du copilote (RE-07, ELV-03). La réponse prête prend des nouvelles (`careWords`) : elle reste, même devant un signe grave.
  const cared = useMemo(() => checkinCareNow(w, chk, now), [chk, client, today, w.days, w.cards]);
  const care = useMemo(() => cared && careNotice(cared, client, daysOf(w, client.id), today), [cared]);
  // Dit dans ses réponses : l'encart du haut le cite et dit quoi faire. La zone de réponse ne le répète pas.
  const quoted = !!cared && cared.kind === "dit";
  // Une grossesse annoncée, « j'en peux plus », « je saute des repas » : dit en premier aussi, et ces mots ne partent pas à l'IA.
  const told = useMemo(() => (care ? null : checkinTold(chk, client, today)), [answers, client, today, !!care]), notice = told && toldNotice(told, client);
  const own = !!care || toldQuiet(told);
  const open = decisions.filter(d => d.status === "proposee" && !proposalExpired(d, today)).length;
  // Décisions validées à cet instant : le brouillon (copilote ou modèle) se réécrit avec, tant que rien n'est tapé. Le
  // modèle du moteur les dit lui-même dans sa 3e phrase (`E.decisionSentence`).
  const decKey = decisions.filter(d => d.status === "approuvee" || d.status === "appliquee").map(d => d.id).sort().join(",");
  const card = useMemo(() => bilanCard(chk), [chk.id]);
  // Une question posée dans ses réponses : montrée au coach, et la réponse prête y répond quand l'app la connaît (RC1-06).
  const wonders = useMemo(() => bilanAsks(answers), [answers]), know = useKnow(wonders.length > 0);
  const draft = useMemo(() => draftFor(w, { type: "bilan", clientId: client.id, ref: { checkinId: chk.id } }, now, know || undefined), [chk.id, decKey, !!know]);
  const summaryIn = useMemo(() => bilanRequests(w, chk, client, now).summary, [chk.id, chk.metrics]);
  const headRef = useRef(/** @type {HTMLHeadingElement|null} */ (null));
  // Question restée ouverte (CR-03) : montrée ici, avec « Répondre aussi à sa question ». La réponse au bilan ne la
  // ferme jamais ; seule une réponse à la question, envoyée avec la validation, la ferme (comme la carte « Question »).
  const q = useMemo(() => openQuestion(w, client.id, now), [w, client.id, Math.floor(now / 60000)]);
  const qDay = useAskedDay({ w, card: q, now });
  const [answerQ, setAnswerQ] = useState(false);
  const answering = !!q && answerQ;

  /** @param {{ text?: string, blobId?: string, sec?: number, ai?: boolean }} p */
  const validate = p => {
    /** @type {CheckinReply|undefined} */
    const reply = p.blobId && isNum(p.sec) ? { kind: "vocal", blobId: p.blobId, sec: p.sec } : p.text && p.text.trim() ? { kind: "texte", text: p.text.trim() } : undefined;
    const t = answering && q ? qr.text.trim() : "";
    /** @type {CheckinAnswer|undefined} */
    const answer = q && t ? { cardId: q.id, clientId: client.id, text: t, ai: qr.ai } : undefined;
    return onValidate(reply, !!p.ai && !!reply && reply.kind === "texte", answer);
  };
  const typedNow = useRef(""), read = useReadFirst(typedNow);
  const r = useReply({
    w, clientId: client.id, now, intent: "bilan", draft, card, aiAllowed: !own, sendLabel: `Envoyer à ${first}`, low: read.end,
    onSend: validate, placeholder: `Ta réponse à ${first}…`, rows: 4, voice: true,
    label: `Ta réponse à ${first}`, submit: () => validateNow(), hideDangerNote: blocked || quoted, auto, follow: true, ctxKey: decKey, draftKey: bilanKey(chk.id), news: own,
  });
  typedNow.current = r.text;
  // Réponse à la question (même modèle que la carte « Question », brouillon de l'élève repris s'il y en a un).
  const qr = useReply({
    w, clientId: client.id, now, intent: "repondre", draft: qDay.draft, card: q, aiAllowed: true, low: true,
    onSend: () => false, placeholder: "Ta réponse à sa question…", rows: 3, voice: false, label: `Ta réponse à la question ${deNom(first)}`,
    submit: () => validateNow(), follow: true, ctxKey: q ? `${q.id} ${qDay.key}` : "",
  });
  // Rien ne part sans avoir été à l'écran jusqu'au bout : sinon, on l'amène (RC1-06).
  const unread = !!r.text.trim() && !r.recording && !read.seen;
  const validateNow = () => {
    if (r.busy || r.recording || (answering && qr.busy) || (holding && holding())) return;
    if (r.text.trim() && !read.ready()) { if (unread) { haptic("tap"); read.show(); } return; }
    validate({ text: r.text, ai: r.ai });
  };
  // Ouverts par le coach : les chiffres viennent à l'écran. Ouverts d'office (grand écran, bilan suivant) : rien ne défile.
  const [asked, setAsked] = useState(false), box = useReveal(detail && asked, { atMount: false });
  const latest = useRef(validateNow);
  latest.current = validateNow;

  // ⌘/Ctrl + Entrée n'importe où dans le parcours (le champ de réponse le gère lui-même).
  useEffect(() => {
    /** @param {KeyboardEvent} e */
    const on = e => {
      if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey) || e.defaultPrevented || e.isComposing) return;
      e.preventDefault();
      if (e.repeat) return; // touche gardée enfoncée : un seul bilan validé, jamais le suivant sans l'avoir vu (NC-04)
      latest.current();
    };
    document.addEventListener("keydown", on);
    return () => document.removeEventListener("keydown", on);
  }, []);
  // Le titre de l'élève reçoit le focus à chaque nouveau bilan (lecteurs d'écran, clavier).
  useEffect(() => { if (focus) try { headRef.current?.focus({ preventScroll: true }); } catch { /* rien */ } }, []);

  /** @param {Decision} d @param {boolean} ok */
  const decide = (d, ok) => {
    const t = Date.now();
    const token = store.update(ok ? `Proposition approuvée pour ${first}` : `Proposition refusée pour ${first}`,
      x => (ok ? approveDecision : refuseDecision)(x, { decisionId: d.id }, t));
    if (!token) { toast("Cette proposition vient de changer.", { tone: "danger", icon: "triangle-alert" }); return; }
    haptic(ok ? "success" : "tap");
    toast(ok ? approvedToast([d], first) : endDot(`Refusé : rien ne change pour ${first}`), { icon: ok ? "circle-check" : "circle-x", tone: ok ? "ok" : undefined, undo: () => store.revert(token) });
  };

  const weekTxt = fmtLong(chk.week).replace(/^\S+\s/, "");
  // Bilan déjà ancien, on le dit (dates absolues) et on peut l'archiver sans réponse : en retard de plus d'une semaine
  // (même seuil que la file, `isOldBilan`), ou sur une semaine d'il y a deux semaines ou plus (CR-07 : « Semaine du
  // 7 décembre » lue le 21 décembre).
  const dueDay = dueOf(client, chk.week);
  const lateDays = bilanLateDays(w, chk, now);
  const weeksAgo = Math.floor(diffDays(chk.week, mondayOf(today)) / 7);
  const late = lateDays > 7;
  const old = late || weeksAgo >= 2;
  const ago = lateDays > 0 ? ` Bilan attendu le ${fmtDM(dueDay)}, il y a ${lateDays} ${lateDays > 1 ? "jours" : "jour"}.` : "";
  const prs = (m.prs || []).slice(0, 4);
  // Ce qui a fait mal, toujours à l'écran : une ligne par zone (sauf la douleur que l'encart du haut dit déjà). Le même mot que le résumé
  // et la réponse : « douleur » dès le seuil du coach, « gêne » en dessous (V5C-09). Le détail jour par jour est avec les chiffres.
  const pains = (m.pains || []).slice().sort((a, b) => (a.date < b.date ? -1 : 1));
  const on = care && cared && cared.kind === "douleur" ? /** @type {any} */ (cared).pain : null;
  const zones = [...new Set(pains.map(p => p.zone))].map(z => {
    const all = pains.filter(p => p.zone === z), p = all.reduce((a, b) => (b.score > a.score ? b : a)), word = painWord(p, limit);
    return { p, word, days: new Set(all.map(x => x.date)).size, tone: p.score >= 7 || word === "douleur forte" ? "danger" : word === "douleur" ? "warn" : "neutral" };
  }).filter(x => !(on && x.p.zone === on.zone && x.p.score <= on.score));
  const scores = answers ? ANSWER_KEYS.map(k => answerWord(k, /** @type {any} */ (answers)[k])).filter(Boolean) : [];
  const win = answers && typeof answers.win === "string" && answers.win.trim() ? answers.win.trim() : "";
  const hard = answers && typeof answers.hard === "string" && answers.hard.trim() ? answers.hard.trim() : "";
  const sends = !!r.text.trim() || (answering && !!qr.text.trim());
  // Sa semaine en deux mots, à côté de la date : le reste est plus bas.
  const done = isNum(m.done) ? m.done : 0, count = isNum(m.planned) && m.planned >= done && m.planned > 0 ? `${pluralWord(done, `${done} séance`, `${done} séances`)} sur ${m.planned}` : done ? `${pluralWord(done, "1 séance", `${done} séances`)}` : "";
  const busy = r.busy || (answering && qr.busy);
  // Sa question, en tête de l'étape (CR-03) : « Inès t'a aussi écrit », ses messages, et la réponse si le coach le veut.
  const question = q && html`<section class="card pad ca-ck-q" aria-labelledby=${`ck-q-${chk.id}`}>
    <h3 class="ca-ck-q-h" id=${`ck-q-${chk.id}`}><${Icon} name="message-circle" /><span>${q.title.replace(/ t'a /, " t'a aussi ")}</span></h3>
    <${CardContext} w=${w} card=${q} now=${now} />
    ${answering
      ? html`${qr.recording ? null : html`${qDay.body}${qr.body}`}
        <button type="button" class="ca-link" onClick=${() => { haptic("tap"); setAnswerQ(false); }}>Ne pas répondre maintenant</button>`
      : html`<${Button} kind="secondary" icon="message-circle" onClick=${() => { haptic("tap"); setAnswerQ(true); }}>Répondre aussi à sa question<//>
        <p class="small muted">Sinon, elle reste dans « Aujourd'hui ».</p>`}
  </section>`;

  const answered = !!(win || hard || scores.length);
  const said = (answered || zones.length > 0) && html`<section class="ca-ck-sec" aria-labelledby=${`ck-a-${chk.id}`}>
    <h3 class="ca-sec2-h" id=${`ck-a-${chk.id}`}>${answered ? `Ce ${queNom(first)} en dit` : "Ce qui a fait mal"}</h3>
    <div class="card pad ca-ck-said">
      ${win && html`<figure><${Icon} name="smile" class="ok" /><div><figcaption class="small muted">Sa victoire</figcaption><blockquote class="pre wrap-any">${win}</blockquote></div></figure>`}
      ${hard && html`<figure><${Icon} name="meh" /><div><figcaption class="small muted">Ce qui a été dur</figcaption><blockquote class="pre wrap-any">${hard}</blockquote></div></figure>`}
      ${scores.length > 0 && html`<p class="ca-ck-scores">${scores.map((/** @type {any} */ x, i) => html`${i ? ", " : ""}<span class=${x.tone === "warn" ? "strong" : undefined}>${i ? x.label.toLowerCase() : x.label} ${x.word}</span>`)}.</p>`}
      ${wonders.length > 0 && html`<p class="ca-ck-ask"><${Icon} name="message-circle" /><span class="wrap-any">${`${first} te pose ${wonders.length > 1 ? `${wonders.length} questions` : "une question"}.`}</span></p>`}
      ${zones.length > 0 && html`<div class="ca-ck-pains">${zones.map(z => html`<${PainLine} key=${z.p.zone} ...${z} />`)}</div>`}
    </div>
  </section>`;

  const figures = html`<ul class="ca-facts" aria-label="Les chiffres de la semaine">
    ${kpis.filter(k => k.key !== "records").map(k => html`<${Fact} key=${k.key} k=${k.k} sub=${k.sub} v=${k.v} d=${k.delta} good=${k.good} />`)}
    ${prs.map(p => html`<${Fact} key=${p.exerciseId} k=${p.name} sub="Record" v=${prTxt(p)} />`)}
    ${tape.map(t => html`<${Fact} key=${t.id} k=${t.name} sub=${t.sub} v=${t.v} />`)}
    ${pains.length > zones.length && pains.map((p, i) => html`<${Fact} key=${`${p.date}-${p.zone}-${i}`} k=${`${cap(painWord(p, limit))} ${zoneAu(p.zone)}`} sub=${cap(dayName(weekday(p.date)))} v=${`${p.score}/10`} />`)}
  </ul>`;

  const week = html`<section class="ca-ck-sec" aria-labelledby=${`ck-k-${chk.id}`}>
    <h3 class="ca-sec2-h" id=${`ck-k-${chk.id}`}>Sa semaine</h3>
    <div class="card ca-ck-week">
      <${SummaryBlock} chk=${chk} input=${summaryIn} first=${first} blocked=${blocked || own} auto=${auto} full=${detail}>
        ${!answered && html`<p class="small muted">${answers ? `${first} n'a rien ajouté au bilan.` : `${first} n'a pas répondu au bilan : l'app résume ses saisies.`}</p>`}
        ${notes.map((n, i) => html`<${Notice} key=${i} tone="warn" icon="triangle-alert" title="À vérifier">${n}<//>`)}
        ${chk.care && html`<${Notice} tone="info" icon="heart" title="Pas de baisse de calories">${chk.care}<//>`}
      <//>
      <button type="button" class="ca-ck-more" aria-expanded=${String(detail)} onClick=${() => { haptic("tick"); setAsked(true); if (onDetail) onDetail(!detail); }}><span>${detail ? "Masquer les chiffres" : "Voir les chiffres"}</span><${Icon} name=${detail ? "chevron-up" : "chevron-down"} /></button>
      ${detail && html`<div ref=${box}>${figures}</div>`}
    </div>
  </section>`;

  const props = decisions.length > 0 && html`<section class="ca-ck-sec" aria-labelledby=${`ck-d-${chk.id}`}>
    <h3 class="ca-sec2-h" id=${`ck-d-${chk.id}`}>${open ? "À décider" : "Décidé"}</h3>
    <div class="stack" style="--gap:12px">${decisions.map(d => html`<${ProposalCard} key=${d.id} d=${d} client=${client} today=${today} onDecide=${decide} />`)}</div>
    ${open > 0 && html`<p class="small muted ca-ck-else">Sinon, ${open > 1 ? "elles restent" : "elle reste"} dans « Aujourd'hui ».</p>`}
  </section>`;

  const reply = html`<section class="ca-ck-sec" aria-labelledby=${`ck-r-${chk.id}`}>
    <h3 class="ca-sec2-h" id=${`ck-r-${chk.id}`}>Ta réponse à ${first}</h3>
    ${hidesWeight(client) && isNum(m.weightAvg) && (client.consent || /** @type {any} */ ({})).corps !== false && html`<p class="small sub ca-hides ca-mb8"><${Icon} name="eye-off" size=${16} /><span>${first} cache son poids dans son app${NB}: la réponse n'en cite aucun chiffre.</span></p>`}
    ${r.recording ? html`<p class="small muted ca-rec-hint"><${Icon} name="mic" />Note vocale en cours, en bas de l'écran.</p>` : r.body}
  </section>`;

  return html`<div class="ca-ck-step">
    <div class="scroll ca-ck-scroll">
      <div class=${`page ca-ck-page${wide ? " wide" : ""}`}>
        <header class="ca-ck-head">
          <${Avatar} person=${client} size="l" />
          <div class="grow">
            <h2 class=${`h2 wrap-any ca-ck-name${longName(fullName(client)) ? " long" : ""}`} tabindex="-1" ref=${headRef}><button type="button" title="Ouvrir sa fiche" onClick=${onOpenClient}>${fullName(client)}<${Icon} name="chevron-right" class="ca-go" /></button></h2>
            <p class="ca-ck-sub">Semaine du ${weekTxt}${count && html` · <span>${count}</span>`}</p>
            ${flag && !(care && flag.tone === "danger") && html`<p class=${`ca-ck-flag t-${flag.tone}`}><${Icon} name=${flag.icon} /><span class="wrap-any">${flag.tone === "danger" && html`<span class="sr-only">Sécurité : </span>`}${flag.label}</span></p>`}
          </div>
        </header>
        ${blocked && !care && html`<${Notice} tone="danger" icon="shield-alert" title="Signe grave dans ses réponses">${COACH_DANGER_NOTE}<//>`}
        ${care && html`<${Notice} tone=${care.tone || "danger"} icon=${care.tone === "info" ? "heart" : "shield-alert"} title=${care.title}>${care.text}${quoted && FLAGS.ai ? " Ton copilote ne lit pas ce bilan." : ""}<//>`}
        ${notice && html`<${Notice} tone="info" icon="heart" title=${notice.title}>${notice.text}<//>`}
        ${old && html`<${Notice} tone="warn" icon="clock" title=${late ? `En retard : semaine du ${fmtDM(chk.week)}` : `Bilan d'il y a ${weeksAgo} semaines`}
          action=${html`<${Button} kind="secondary" icon="inbox" onClick=${() => { if (!(holding && holding())) onArchive(); }}>Archiver sans réponse<//>`}>
          ${`${late ? "" : `Ce bilan porte sur la semaine du ${weekTxt}.`}${ago}${open ? " Vérifie ses propositions avant d'approuver : elles datent de ce bilan." : ""}`.trim()}
        <//>`}
        ${question}
        ${wide ? html`<div class="ca-ck-grid">
          <div class="ca-ck-col">${said}${week}</div>
          <div class="ca-ck-col">${props}${reply}</div>
        </div>` : html`<div class="ca-ck-col">${said}${props}${reply}${week}</div>`}
      </div>
    </div>
    <div class="ca-ck-foot" data-toast-clear>
      ${r.recording ? r.body : html`<div class="ca-ck-btns">
          ${canRecord() && html`<${IconButton} icon="mic" kind="soft" label=${`Répondre à ${first} par une note vocale`} onClick=${r.startVoice} />`}
          <${Button} kind="primary" size="l" class="ca-ck-go" icon=${busy ? "loader-circle" : unread ? "chevron-down" : sends ? "send" : "check"} disabled=${busy} title=${wide ? `${MOD_KEY} + Entrée` : undefined} onClick=${validateNow}>
            ${busy ? "Ton copilote écrit…" : unread ? "Lire avant d'envoyer" : sends ? `Envoyer à ${first}` : "Valider sans répondre"}
          <//>
        </div>`}
    </div>
    ${qDay.sheet}
  </div>`;
}
