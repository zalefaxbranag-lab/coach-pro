// @ts-check
/* Un bilan à l'écran : chiffres de la semaine, douleurs, réponses de l'élève, résumé (automatique ou copilote),
   propositions du moteur (un geste chacune) et réponse (modèle, copilote ou note vocale). Le pied porte l'action
   dominante « Valider et suivant » (⌘/Ctrl + Entrée sur ordinateur). */
import { html, useMemo, useEffect, useRef } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { fmtLong, fmtDM, dayName, weekday } from "../../lib/dates.js";
import { num, kg as fmtKg, signed, cap, pluralWord } from "../../lib/format.js";
import { approveDecision, refuseDecision, draftFor, zoneAu, checkinDecisions } from "../../engine/index.js";
import { Avatar, Badge, AiBadge, Status, Notice, Stat, Button, IconButton } from "../../ui/components.js";
import { useToast } from "../../ui/screen.js";
import { Icon } from "../../ui/icons.js";
import { detectDangerIn } from "../../ai/safety.js";
import { FLAGS } from "../../config.js";
import { fullName } from "./queue-data.js";
import { answerWord, cut, LEVEL_LABEL } from "./queue-logic.js";
import { useCopilot, summaryOr, COACH_DANGER_NOTE } from "./queue-ai.js";
import { useReply } from "./queue-reply.js";
import { canRecord } from "./client-voice.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Checkin} Checkin */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Decision} Decision */
/** @typedef {import("../../lib/types.js").CheckinMetrics} CheckinMetrics */
/** @typedef {{kind:'texte', text:string}|{kind:'vocal', blobId:string, sec:number}} CheckinReply */
/** @typedef {{ key:string, k:string, v:string, delta?:string|null, dir?:'up'|'down'|'flat', good?:boolean|null, sub?:string }} Kpi */

/** Touche de raccourci affichée : ⌘ sur Mac, Ctrl ailleurs. */
const MOD_KEY = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent || "") ? "⌘" : "Ctrl";

/** Réponses chiffrées du bilan, dans l'ordre d'affichage. @type {('energy'|'sleep'|'stress'|'hunger')[]} */
const ANSWER_KEYS = ["energy", "sleep", "stress", "hunger"];

/** @param {unknown} v @returns {v is number} */
const isNum = v => typeof v === "number" && Number.isFinite(v);
/** @param {number} v */
const r1 = v => Math.round(v * 10) / 10;

/**
 * Chiffres d'un bilan limités à ce que l'élève partage avec son coach (le moteur le fait déjà ; double sécurité
 * avant d'afficher ou d'envoyer au copilote).
 * @param {CheckinMetrics} m @param {Client} c @returns {CheckinMetrics}
 */
export function shareableMetrics(m, c) {
  const consent = (c && c.consent) || /** @type {any} */ ({});
  /** @type {CheckinMetrics} */
  const out = { ...m, missed: Array.isArray(m.missed) ? m.missed : [], prs: Array.isArray(m.prs) ? m.prs : [], pains: Array.isArray(m.pains) ? m.pains : [] };
  if (consent.corps === false) { delete out.weightAvg; delete out.weightPrevAvg; delete out.weightSlope; }
  if (consent.forme === false) { delete out.readinessAvg; out.pains = []; }
  if (consent.nutrition === false) { delete out.mealsDays; delete out.kcalAvg; delete out.proteinAvg; }
  return out;
}

/** « 80 kg × 5 », « 12 répétitions », « 60 kg ». @param {{kg?:number, reps?:number}} p */
export function prTxt(p) {
  if (isNum(p.kg) && p.kg > 0 && isNum(p.reps)) return `${fmtKg(p.kg)} × ${p.reps}`;
  if (isNum(p.kg) && p.kg > 0) return fmtKg(p.kg);
  if (isNum(p.reps)) return `${p.reps} ${pluralWord(p.reps, "répétition")}`;
  return "nouveau record";
}

/**
 * Chiffres clés (4 au plus) : assiduité, volume, poids moyen et forme si partagés, sinon records et jours notés.
 * @param {CheckinMetrics} m @param {Client} c @returns {Kpi[]}
 */
export function checkinKpis(m, c) {
  /** @type {Kpi[]} */
  const out = [];
  const planned = isNum(m.planned) ? m.planned : 0, done = isNum(m.done) ? m.done : 0;
  const missed = Array.isArray(m.missed) ? m.missed.length : 0;
  out.push({
    key: "seances", k: "Assiduité", v: planned > 0 ? `${done} sur ${planned}` : String(done),
    sub: planned > 0 ? `séances${missed ? ` · ${missed} manquée${missed > 1 ? "s" : ""}` : ""}` : done ? pluralWord(done, "séance faite", "séances faites") : "aucune séance prévue",
  });
  const t = isNum(m.tonnage) ? m.tonnage : 0, tp = isNum(m.tonnagePrev) ? m.tonnagePrev : 0;
  if (t > 0 || tp > 0) {
    const d = tp > 0 ? Math.round(((t - tp) / tp) * 100) : null;
    out.push({
      key: "volume", k: "Volume soulevé", v: t >= 1000 ? `${num(t / 1000, 1)} t` : `${num(t, 0)} kg`,
      delta: d === null ? null : d === 0 ? "stable" : `${signed(d, 0)} %`, dir: d === null || d === 0 ? "flat" : d > 0 ? "up" : "down", good: null,
      sub: d === null ? "première semaine notée" : "par rapport à la semaine d'avant",
    });
  }
  const consent = c.consent || /** @type {any} */ ({});
  if (consent.corps !== false && isNum(m.weightAvg)) {
    const diff = isNum(m.weightPrevAvg) ? r1(m.weightAvg - m.weightPrevAvg) : null;
    const goal = c.goal && c.goal.type;
    const good = diff === null || diff === 0 ? null : goal === "perte_de_poids" ? diff < 0 : goal === "prise_de_muscle" ? diff > 0 : null;
    out.push({
      key: "poids", k: "Poids moyen 7 j", v: fmtKg(r1(m.weightAvg)),
      delta: diff === null ? null : diff === 0 ? "stable" : `${signed(diff, 1)} kg`, dir: diff === null || diff === 0 ? "flat" : diff > 0 ? "up" : "down", good,
      sub: diff === null ? "pas de pesée la semaine d'avant" : "par rapport à la semaine d'avant",
    });
  }
  if (consent.forme !== false && isNum(m.readinessAvg)) {
    const f = m.readinessAvg;
    out.push({ key: "forme", k: "Forme moyenne", v: f >= 2.5 ? "Bonne" : f >= 1.8 ? "Correcte" : "En baisse", sub: `${num(f, 1)} sur 3` });
  }
  const prs = Array.isArray(m.prs) ? m.prs : [];
  out.push({ key: "records", k: "Records", v: String(prs.length), sub: prs.length ? cut(`${prs[0].name} : ${prTxt(prs[0])}`, 42) : "aucun cette semaine" });
  const logged = isNum(m.loggedDays) ? Math.min(7, m.loggedDays) : 0;
  out.push({ key: "jours", k: "Jours notés", v: `${logged} sur 7`, sub: "saisies de la semaine" });
  return out.slice(0, 4);
}

/** Faits courts du bilan pour le copilote (prénoms seulement, rien d'interdit). @param {Checkin} chk @param {CheckinMetrics} m */
function bilanFacts(chk, m) {
  /** @type {string[]} */
  const f = [];
  if (isNum(m.planned) && m.planned > 0) f.push(`cette semaine-là : ${m.done} ${m.done > 1 ? "séances faites" : "séance faite"} sur ${m.planned} prévues`);
  for (const p of (m.prs || []).slice(0, 2)) f.push(`record ${String(p.name || "").toLowerCase()} : ${prTxt(p)}`);
  if (isNum(m.tonnagePrev) && m.tonnagePrev > 0 && isNum(m.tonnage) && m.tonnage > 0) {
    const d = Math.round(((m.tonnage - m.tonnagePrev) / m.tonnagePrev) * 100);
    f.push(d === 0 ? "volume soulevé stable" : `volume soulevé ${d > 0 ? "en hausse" : "en baisse"} de ${Math.abs(d)} %`);
  }
  const a = chk.answers;
  if (a) {
    const words = ANSWER_KEYS.map(k => answerWord(k, /** @type {any} */ (a)[k])).filter(Boolean)
      .map(x => `${/** @type {any} */ (x).label.toLowerCase()} ${/** @type {any} */ (x).word}`);
    if (words.length) f.push(`réponses au bilan : ${words.join(", ")}`);
    if (typeof a.win === "string" && a.win.trim()) f.push(`sa victoire de la semaine : « ${cut(a.win, 150)} »`);
    if (typeof a.hard === "string" && a.hard.trim()) f.push(`ce qui a été dur : « ${cut(a.hard, 150)} »`);
  }
  f.push(`bilan de la semaine du ${fmtDM(chk.week)}`);
  return f;
}

/**
 * Modèle local de réponse (copilote absent) : un point fort, un point à surveiller.
 * « 4 séances sur 5 et 5 records », « énergie basse cette semaine ».
 * @param {Checkin} chk @param {any} m @returns {string[]}
 */
export function bilanTemplateFacts(chk, m) {
  const prs = Array.isArray(m.prs) ? m.prs.length : 0;
  const strong = isNum(m.planned) && m.planned > 0 && isNum(m.done)
    ? `${m.done} ${m.done > 1 ? "séances" : "séance"} sur ${m.planned}${prs ? ` et ${prs} ${prs > 1 ? "records" : "record"}` : ""}`
    : prs ? `${prs} ${prs > 1 ? "records" : "record"} cette semaine` : "";
  const a = chk.answers || /** @type {any} */ ({});
  const low = ANSWER_KEYS.map(k => answerWord(k, a[k])).find(x => x && x.tone === "warn");
  const watch = low ? `${low.label.toLowerCase()} ${low.word} cette semaine`
    : typeof a.hard === "string" && a.hard.trim() ? cut(a.hard.trim().replace(/[.!?…]+$/, ""), 70).replace(/^\p{Lu}/u, x => x.toLowerCase()) : "";
  return [strong, watch].filter(Boolean);
}

/** Statut d'une proposition déjà tranchée (icône + mot). */
const DEC_STATUS = {
  approuvee: { tone: "ok", icon: "circle-check", label: "Approuvée" },
  appliquee: { tone: "ok", icon: "circle-check", label: "Appliquée" },
  refusee: { tone: "neutral", icon: "circle-x", label: "Refusée" },
  annulee: { tone: "neutral", icon: "undo-2", label: "Annulée" },
};

/**
 * Résumé : d'abord celui du moteur (« résumé automatique »), puis « Résumer avec le copilote » (annulable, repli local).
 * @param {{ chk: Checkin, m: CheckinMetrics, first: string, blocked: boolean }} props
 */
function SummaryBlock({ chk, m, first, blocked }) {
  const cop = useCopilot();
  const base = chk.summary && typeof chk.summary.text === "string" && chk.summary.text.trim() ? chk.summary : null;
  const st = cop.st;
  const ask = () => {
    haptic("tap");
    const answers = chk.answers || {};
    cop.run("resume_bilan", { metrics: m, answers, firstName: first }, F => summaryOr(F, m, answers, first, base ? base.text : ""));
  };
  let text = base ? base.text : "";
  let ai = !!base && base.by === "ia";
  if (st.status === "done") { text = st.text; ai = true; }
  else if (st.status === "fallback" && st.text) { text = st.text; ai = false; }
  const loading = st.status === "loading";
  const aiOn = FLAGS.ai && !blocked;
  return html`<div class="ca-sum stack" style="--gap:10px">
    <div class="ca-sum-tools">
      ${ai ? html`<${AiBadge} label="Rédigé par l'IA" />` : html`<${Badge} icon="file-text">résumé automatique<//>`}
      ${aiOn && (loading
        ? html`<span class="hstack ca-ai-wait" role="status"><${Icon} name="loader-circle" class="spin" /><span class="small">Ton copilote résume…</span>
            <button type="button" class="btn ghost ca-tap" onClick=${cop.cancel}>Annuler</button></span>`
        : st.status === "done"
          ? html`<button type="button" class="ca-link" onClick=${cop.cancel}>Revenir au résumé automatique</button>`
          : html`<button type="button" class="btn soft ca-tap ca-ai-btn" onClick=${ask}><${Icon} name="sparkles" />Résumer avec le copilote</button>`)}
    </div>
    ${st.status === "danger" && !blocked && html`<${Notice} tone="danger" icon="shield-alert">${COACH_DANGER_NOTE}<//>`}
    ${text ? html`<p class="ca-sum-text wrap-any" aria-busy=${loading ? "true" : undefined}>${text}</p>`
      : html`<p class="small muted">Pas de résumé pour cette semaine : les chiffres ci-dessus font foi.</p>`}
    ${st.status === "fallback" && html`<p class="xs muted ca-note" role="status">${st.note} Résumé automatique à la place.</p>`}
  </div>`;
}

/**
 * Une proposition du moteur : titre, raison, règle, puis Approuver / Refuser (un geste) ou son statut.
 * @param {{ d: Decision, onDecide: (d: Decision, ok: boolean) => void }} props
 */
function ProposalCard({ d, onDecide }) {
  const data = d.data || {};
  const st = d.status !== "proposee" ? /** @type {any} */ (DEC_STATUS)[d.status] : null;
  const kcal = d.kind === "calories" && isNum(data.from) && isNum(data.to);
  return html`<article class=${`card pad ca-prop${st ? " decided" : ""}`}>
    <div class="between">
      <h4 class="ca-h4">${d.title}</h4>
      ${st && html`<${Status} tone=${st.tone} icon=${st.icon} label=${st.label} />`}
    </div>
    ${kcal && html`<p class="ca-kcal tnum"><span>${num(data.from, 0)}</span><${Icon} name="arrow-right" /><span class="strong">${num(data.to, 0)} kcal</span><span class="muted">par jour</span></p>`}
    <p class="small sub wrap-any">${d.why}</p>
    ${d.rule && html`<p class="ca-rule"><${Icon} name="sliders-horizontal" /><span>${d.rule}</span></p>`}
    ${!st && html`<div class="ca-prop-acts">
      <button type="button" class="btn primary ca-act" onClick=${() => onDecide(d, true)}><${Icon} name="check" />Approuver</button>
      <button type="button" class="btn secondary ca-act" onClick=${() => onDecide(d, false)}>Refuser</button>
    </div>`}
  </article>`;
}

/**
 * Écran d'un bilan.
 * @param {{ w: World, chk: Checkin, client: Client, now: number, flag: {tone:'danger'|'warn', icon:string, label:string}|null,
 *   last: boolean, wide: boolean, focus: boolean, onValidate: (reply: CheckinReply|undefined, ai: boolean) => boolean,
 *   onSkip: () => void, onOpenClient: () => void }} props
 */
export function CheckinStep({ w, chk, client, now, flag, last, wide, focus, onValidate, onSkip, onOpenClient }) {
  const toast = useToast();
  const first = client.firstName || "Ton élève";
  const m = useMemo(() => shareableMetrics(chk.metrics || /** @type {any} */ ({}), client), [chk.id, chk.metrics, client.consent]);
  const kpis = useMemo(() => checkinKpis(m, client), [m]);
  const answers = chk.answers || null;
  const blocked = useMemo(() => !!detectDangerIn([answers && answers.win, answers && answers.hard].filter(s => typeof s === "string")), [answers]);
  const decisions = checkinDecisions(w, chk);
  const open = decisions.filter(d => d.status === "proposee").length;
  const draft = useMemo(() => draftFor(w, { type: "bilan", clientId: client.id, ref: { checkinId: chk.id } }, now), [chk.id]);
  const facts = useMemo(() => bilanFacts(chk, m), [chk.id]);
  const tplFacts = useMemo(() => bilanTemplateFacts(chk, m), [chk.id]);
  const headRef = useRef(/** @type {HTMLHeadingElement|null} */ (null));

  /** @param {{ text?: string, blobId?: string, sec?: number, ai?: boolean }} p */
  const validate = p => {
    /** @type {CheckinReply|undefined} */
    const reply = p.blobId && isNum(p.sec) ? { kind: "vocal", blobId: p.blobId, sec: p.sec } : p.text && p.text.trim() ? { kind: "texte", text: p.text.trim() } : undefined;
    return onValidate(reply, !!p.ai && !!reply && reply.kind === "texte");
  };
  const r = useReply({
    w, clientId: client.id, now, intent: "bilan", draft, card: null, aiAllowed: true, sendLabel: "Valider et envoyer",
    onSend: validate, extraFacts: facts, placeholder: `Ta réponse à ${first}…`, rows: 4, voice: true,
    label: `Ta réponse à ${first}`, submit: () => validateNow(), hideDangerNote: blocked,
    templateFacts: tplFacts, variant: tplFacts.length > 1 ? 0 : 1,
  });
  const validateNow = () => { if (r.busy || r.recording) return; validate({ text: r.text, ai: r.ai }); };
  const latest = useRef(validateNow);
  latest.current = validateNow;

  // ⌘/Ctrl + Entrée n'importe où dans le parcours (le champ de réponse le gère lui-même).
  useEffect(() => {
    /** @param {KeyboardEvent} e */
    const on = e => {
      if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey) || e.defaultPrevented || e.isComposing) return;
      e.preventDefault();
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
    toast(ok ? `Approuvé : ${d.title}` : `Refusé : ${d.title}`, { icon: ok ? "circle-check" : "circle-x", tone: ok ? "ok" : undefined, undo: () => store.revert(token) });
  };

  const weekTxt = fmtLong(chk.week).replace(/^\S+\s/, "");
  const prs = m.prs || [];
  const pains = (m.pains || []).slice().sort((a, b) => (a.date < b.date ? -1 : 1));
  const scores = answers ? ANSWER_KEYS.map(k => ({ k, v: /** @type {any} */ (answers)[k], a: answerWord(k, /** @type {any} */ (answers)[k]) })).filter(x => x.a) : [];
  const win = answers && typeof answers.win === "string" && answers.win.trim() ? answers.win.trim() : "";
  const hard = answers && typeof answers.hard === "string" && answers.hard.trim() ? answers.hard.trim() : "";
  const hasText = !!r.text.trim();
  const hint = r.busy ? "Ton copilote écrit…" : hasText ? `Ta réponse part à ${first} avec la validation.` : "Sans réponse : le bilan est simplement validé.";

  const facts1 = html`
    <section class="ca-ck-sec" aria-labelledby=${`ck-k-${chk.id}`}>
      <h3 class="ca-ck-h" id=${`ck-k-${chk.id}`}>La semaine en chiffres</h3>
      <div class="kpis ca-kpis">
        ${kpis.map(k => html`<div key=${k.key} class="card pad ca-kpi"><${Stat} k=${k.k} v=${k.v} delta=${k.delta} dir=${k.dir || "flat"} good=${k.good ?? null} sub=${k.sub} /></div>`)}
      </div>
      ${prs.length > 0 && html`<ul class="ca-prs" aria-label="Records de la semaine">
        ${prs.slice(0, 4).map(p => html`<li key=${p.exerciseId}><${Icon} name="trophy" /><span class="clamp1">${p.name}</span><span class="tnum strong">${prTxt(p)}</span></li>`)}
      </ul>`}
    </section>
    ${pains.length > 0 && html`<section class="ca-ck-sec" aria-labelledby=${`ck-p-${chk.id}`}>
      <h3 class="ca-ck-h" id=${`ck-p-${chk.id}`}>Douleurs de la semaine</h3>
      <ul class="ca-pains">
        ${pains.map((p, i) => {
          const tone = p.score >= 7 ? "danger" : p.score >= 4 ? "warn" : "neutral";
          const glyph = p.score >= 7 ? "shield-alert" : "triangle-alert";
          return html`<li key=${`${p.date}-${p.zone}-${i}`} class=${`ca-pain t-${tone}`}>
            <${Icon} name=${glyph} />
            <span class="grow">Douleur ${zoneAu(p.zone)}</span>
            <span class="small muted">${cap(dayName(weekday(p.date)))}</span>
            <span class="tnum strong">${p.score}/10</span>
          </li>`;
        })}
      </ul>
    </section>`}
    <section class="ca-ck-sec" aria-labelledby=${`ck-a-${chk.id}`}>
      <h3 class="ca-ck-h" id=${`ck-a-${chk.id}`}>Ses réponses</h3>
      ${!answers ? html`<${Notice} icon="inbox">Pas de réponse cette semaine. Les chiffres viennent de ses saisies.<//>`
        : html`<div class="stack" style="--gap:10px">
          ${scores.length > 0 && html`<div class="ca-ans-grid">
            ${scores.map(x => html`<div key=${x.k} class=${`ca-ans t-${/** @type {any} */ (x.a).tone}`}>
              <${Icon} name=${/** @type {any} */ (x.a).icon} />
              <span class="xs muted">${/** @type {any} */ (x.a).label}</span>
              <span class="strong">${cap(/** @type {any} */ (x.a).word)}</span>
              <span class="xs muted tnum">${x.v} sur 5</span>
            </div>`)}
          </div>`}
          ${win && html`<figure class="ca-quote ok"><figcaption class="xs strong">Sa victoire</figcaption><blockquote class="pre">${win}</blockquote></figure>`}
          ${hard && html`<figure class="ca-quote"><figcaption class="xs strong">Ce qui a été dur</figcaption><blockquote class="pre">${hard}</blockquote></figure>`}
          ${!win && !hard && !scores.length && html`<p class="small muted">Réponses vides cette semaine.</p>`}
        </div>`}
    </section>`;

  const facts2 = html`
    <section class="ca-ck-sec" aria-labelledby=${`ck-s-${chk.id}`}>
      <h3 class="ca-ck-h" id=${`ck-s-${chk.id}`}>Résumé</h3>
      <${SummaryBlock} chk=${chk} m=${m} first=${first} blocked=${blocked} />
    </section>
    ${decisions.length > 0 && html`<section class="ca-ck-sec" aria-labelledby=${`ck-d-${chk.id}`}>
      <h3 class="ca-ck-h" id=${`ck-d-${chk.id}`}>Propositions${open ? html` <span class="muted tnum">(${open})</span>` : null}</h3>
      ${open > 0 && html`<p class="xs muted ca-mb8">Sans décision, ${open > 1 ? "elles restent" : "elle reste"} dans ta file « À traiter ».</p>`}
      <div class="stack" style="--gap:10px">${decisions.map(d => html`<${ProposalCard} key=${d.id} d=${d} onDecide=${decide} />`)}</div>
    </section>`}
    <section class="ca-ck-sec" aria-labelledby=${`ck-r-${chk.id}`}>
      <h3 class="ca-ck-h" id=${`ck-r-${chk.id}`}>Ta réponse à ${first}</h3>
      ${r.recording ? html`<p class="small muted ca-rec-hint"><${Icon} name="mic" />Note vocale en cours, en bas de l'écran.</p>` : r.body}
    </section>`;

  return html`<div class="ca-ck-step">
    <div class="scroll ca-ck-scroll">
      <div class=${`page ca-ck-page${wide ? " wide" : ""}`}>
        <header class="ca-ck-head">
          <${Avatar} person=${client} size="l" />
          <div class="grow stack" style="--gap:2px">
            <h2 class="h2 clamp1 ca-ck-name" tabindex="-1" ref=${headRef}>${fullName(client)}</h2>
            <span class="small sub clamp1">Semaine du ${weekTxt} · ${LEVEL_LABEL[client.level] || "Essentiel"}</span>
          </div>
          ${flag && html`<${Status} tone=${flag.tone} icon=${flag.icon} label=${flag.label} />`}
          <${IconButton} icon="user" label=${`Ouvrir la fiche de ${first}`} onClick=${onOpenClient} />
        </header>
        ${blocked && html`<div class="ca-mt12"><${Notice} tone="danger" icon="shield-alert" title="Signe grave dans ses réponses">${COACH_DANGER_NOTE}<//></div>`}
        <div class="ca-ck-grid">
          <div class="ca-ck-col">${facts1}</div>
          <div class="ca-ck-col">${facts2}</div>
        </div>
      </div>
    </div>
    <div class=${`ca-ck-foot${r.recording ? " rec" : ""}`}>
      ${r.recording ? r.body : html`
        <p class="xs muted ca-ck-hint" role="status">${hint}</p>
        <div class="ca-ck-btns">
          ${canRecord() && html`<${IconButton} icon="mic" kind="soft" label=${`Répondre à ${first} par une note vocale`} onClick=${r.startVoice} />`}
          <button type="button" class="btn ghost ca-tap" onClick=${onSkip}>Passer</button>
          <${Button} kind="primary" size="l" class="ca-ck-go" icon="check" disabled=${r.busy} onClick=${validateNow}>
            ${last ? "Valider et terminer" : "Valider et suivant"}
          <//>
          ${wide && html`<span class="ca-kbd" aria-hidden="true"><kbd>${MOD_KEY}</kbd><kbd>Entrée</kbd></span>`}
        </div>`}
    </div>
  </div>`;
}
