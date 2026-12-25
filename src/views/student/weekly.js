// @ts-check
/**
 * Bilan de la semaine : une question par écran, cinq réponses en toutes lettres, un toucher répond et passe à la suite. À la fin,
 * une victoire et une difficulté (facultatives), les réponses à corriger d'un toucher, et l'envoi au coach. Déjà envoyé :
 * récapitulatif, puis réponse du coach quand le bilan est validé (texte ou note vocale). Solo : le bilan reste privé.
 * Quitter en route ne perd rien : les réponses attendent le retour sur l'écran.
 * Les deux textes sont lus comme le fil et la dictée (`healthRead`, ELV-03) : « la tête qui tourne deux fois » passe avant
 * « Envoyé », avec quoi faire et « Prévenir {coach} » (health-said.js). Ce qui pèse sans être un signe (« je mange presque plus rien ») a,
 * sous « Envoyé », ce qui aide d'ici la réponse. Une phrase sur des violences ne reste pas affichée : ce téléphone est peut-être regardé.
 */
import { html, useState, useMemo, useRef, useEffect, useLayoutEffect } from "../../lib/html.js";
import * as E from "../../engine/index.js";
import { store, useWorld, useNow } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { cap, plural, cleanText } from "../../lib/format.js";
import { addDays, dayKey, diffDays, fmtDM, fmtDayRel, fmtLong, fmtTime } from "../../lib/dates.js";
import { TopBar, Button, TextArea, Field, Empty, Status, Avatar } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast, useStopScreen } from "../../ui/screen.js";
import { linked } from "../../ui/linked.js";
import { VoicePlayer } from "./thread-voice.js";
import { frSpace } from "./thread-model.js";
import { coachReceives, coachLater, stillHere, notReceivedLine, bilanReachText } from "./coach-reach.js";
import { TellCoach } from "./reach-sheet.js";
import { sessionsDoneText } from "./session-plan.js";
import { HealthSaid, HeavySaid } from "./health-said.js";
import { useGuardTwice } from "./session-ui.js";
import { NB } from "./settings-words.js";
import { useSync } from "../../sync/state.js";
import { healthRead, worstOf, mustCare, stopFor } from "../../ai/health-read.js";
import { heavyIn } from "../../ai/heavy-read.js";

/** @typedef {import("../../lib/types.js").Checkin} Checkin */
/** @typedef {'energy'|'hunger'|'stress'|'sleep'} ScaleKey */
/** @typedef {{ energy:number|null, hunger:number|null, stress:number|null, sleep:number|null, win:string, hard:string }} Draft */

/** Les 4 réglages : un mot à chaque cran (1 → 5). */
export const SCALES = /** @type {{ key: ScaleKey, label: string, icon: string, words: string[] }[]} */ ([
  { key: "energy", label: "Énergie", icon: "zap", words: ["Très basse", "Basse", "Correcte", "Haute", "Très haute"] },
  { key: "hunger", label: "Faim", icon: "utensils", words: ["Très faible", "Faible", "Normale", "Forte", "Très forte"] },
  { key: "stress", label: "Stress", icon: "activity", words: ["Très bas", "Bas", "Moyen", "Élevé", "Très élevé"] },
  { key: "sleep", label: "Sommeil", icon: "moon", words: ["Très mauvais", "Mauvais", "Moyen", "Bon", "Très bon"] },
]);
/** La question de chaque écran. @type {Record<ScaleKey, string>} */
const ASK = { energy: "Ton énergie, cette semaine ?", hunger: "Ta faim ?", stress: "Ton stress ?", sleep: "Ton sommeil ?" };
/** Pourquoi on demande, quand ça surprend : sans raison, « Ta faim ? » se lit comme une surveillance (EL1-25). @type {Partial<Record<ScaleKey, string>>} */
const WHY = { hunger: "Pour voir si tu manges assez." };
/** Les quatre réponses, puis un mot. */
const STEPS = SCALES.length + 1;
/** Le temps de voir sa réponse choisie, avant la question suivante. */
const NEXT_MS = 240;
/** Réponses en cours, gardées le temps de la visite : un aller-retour dans l'app ne les perd pas. @type {{ id: string, d: Draft, step: number }|null} */
let kept = null;
/** Le moteur garde 300 caractères pour la victoire et la difficulté. */
const MAX_TXT = 300;

/** « Énergie : haute (4/5) », pour le message à envoyer soi-même ; "" sans réponse. @param {typeof SCALES[number]} s @param {unknown} v */
const scaleLine = (s, v) => (typeof v === "number" && s.words[v - 1] ? `${s.label} : ${s.words[v - 1].toLowerCase()} (${v}/5)` : "");

/** « du 14 au 20 déc. », « du 28 déc. au 3 janv. » @param {string} week */
export function weekRange(week) {
  const end = addDays(week, 6);
  const same = week.slice(0, 7) === end.slice(0, 7);
  return `du ${same ? Number(week.slice(8, 10)) : fmtDM(week)} au ${fmtDM(end)}`;
}

/** « demain », « jeudi », « le lundi 4 janvier ». @param {string} key @param {string} today */
function whenDay(key, today) {
  const n = diffDays(today, key);
  return n >= 0 && n < 7 ? fmtDayRel(key, today) : `le ${fmtLong(key)}`;
}

/**
 * Le bilan envoyé, côté élève : quand attendre la réponse. Le délai est celui que le coach annonce, lu comme dans le fil
 * (`replyPromise`), compté depuis l'envoi : il ne glisse pas d'un jour à l'autre (C16). Jour promis passé : on le dit
 * simplement, avec le moyen d'écrire. Bilan rangé par le coach sans réponse (`archive`) : ni « lu », ni « validé ».
 * @param {import("../../lib/types.js").Coach} coach @param {Checkin} chk @param {number} now @param {string} tz @param {string} today
 * @returns {{ text: string, when: string, waiting: boolean, write: boolean }}
 */
export function sentLine(coach, chk, now, tz, today) {
  const at = typeof chk.submittedAt === "number" ? chk.submittedAt : undefined;
  const day = at === undefined ? "" : dayKey(at, tz);
  const when = at === undefined ? "" : `Envoyé ${diffDays(day, today) < 7 ? fmtDayRel(day, today) : `le ${fmtLong(day)}`} à ${fmtTime(at, tz)}`;
  if (chk.status === "archive") return { text: `${coach.firstName} n'a pas pu répondre à ce bilan. Si tu veux en parler, écris-lui.`, when, waiting: false, write: true };
  const p = E.replyPromise(coach, at, now, tz), said = E.replyWords(coach);
  if (p.late) return { text: `${coach.firstName} n'a pas encore pu te répondre. Un petit message peut aider.`, when, waiting: true, write: true };
  // Le délai annoncé reste écrit à côté du jour promis : les mêmes mots que dans le fil.
  return { text: `${coach.firstName} te répond ${p.text}.`, when: [when, p.by && said ? `répond ${said}` : ""].filter(Boolean).join(" · "), waiting: true, write: false };
}

/** @param {{ base: string, mode?: 'demo'|'suivi'|'solo' }} props */
export function WeeklyView({ base, mode = "demo" }) {
  const w = useWorld();
  const now = useNow(60000);
  const me = w.clients.find(c => c.id === w.me.clientId) || null;
  const coach = mode === "solo" ? null : w.coach;
  const minute = Math.floor(now / 60000);
  const info = useMemo(() => {
    if (!me) return null;
    const c = E.clientOf(w, me.id);
    if (!c) return null;
    const program = E.programFor(w, c.id);
    const today = E.todayOf(c, now);
    const cur = E.currentCheckin(c, today);
    const chk = (w.checkins || []).find(x => x && x.id === E.checkinId(c.id, cur.week)) || null;
    const days = E.daysOf(w, c.id) || {};
    const to = addDays(cur.week, 6) < today ? addDays(cur.week, 6) : today;
    const m = program ? E.metrics(c, days, cur.week, to, { program, today, viewer: "eleve", begun: true }) : null;
    const records = m ? new Set(m.prs.map(p => p.exerciseId)).size : 0;
    // Séances qui comptent : la règle de Séances et de Progrès (arrêtée ou laissée ouverte : comptée dès sa première
    // série), P2-4.
    // Le prévu est celui de la semaine entière, comme dans Séances et sur la fiche du coach ; ce qui reste se dit (V5C-07).
    const tally = program ? E.withoutUnsaid(w, c, E.weekTally(c, program, days, cur.week, today)) : null;
    const done = tally ? tally.done : E.sessionsCounted(days, cur.week, to, today), planned = tally ? tally.planned : 0, ahead = tally ? tally.ahead || 0 : 0;
    // Règle du moteur : pas de bilan pour une semaine d'avant l'arrivée, et le premier bilan vient après au moins
    // 6 jours de suivi.
    const ready = (/** @type {string} */ wk) => E.checkinOpen(c, wk);
    const tooNew = !chk && !ready(cur.week);
    let first = addDays(cur.week, 7);
    for (let i = 0; i < 4 && !ready(first); i++) first = addDays(first, 7);
    const nextDue = E.dueOf(c, tooNew ? first : addDays(cur.week, 7));
    return { c, program, today, cur, chk, m, records, tooNew, nextDue, done, planned, ahead };
  }, [w, me, minute]);

  const top = html`<${TopBar} title="Bilan de la semaine" fallback=${base} />`;
  if (!info) return html`<div class="scroll">${top}<div class="page"><${Empty} icon="user" title="Profil introuvable" /></div></div>`;
  const { c, program, today, cur, chk, m, records, tooNew, nextDue, done, planned, ahead } = info;
  const coachName = coach ? coach.firstName : "";

  if (!program || (c.status && c.status !== "actif")) {
    return html`<div class="scroll">${top}<div class="page">
      <${Empty} icon="clipboard-list" title="Pas encore de bilan"
        text=${coach ? `Ton premier bilan arrive quand ${coachName} aura préparé ton programme.` : "Ton premier bilan arrive avec ton programme."} />
    </div></div>`;
  }
  if (tooNew) {
    return html`<div class="scroll">${top}<div class="page">
      <${Empty} icon="calendar-clock" title="Ton premier bilan arrive bientôt"
        text=${`Rendez-vous ${whenDay(nextDue, today)} : 2 minutes pour faire le point sur ta semaine.`} />
    </div></div>`;
  }
  return html`<div class="scroll">${top}<div class="page sb-weekly">
    <${Weekly} key=${cur.week} base=${base} coach=${coach} c=${c} today=${today} now=${now} week=${cur.week} chk=${chk} m=${m}
      records=${records} nextDue=${nextDue} done=${done} planned=${planned} ahead=${ahead} />
  </div></div>`;
}

/**
 * @param {{ base: string, coach: import("../../lib/types.js").Coach|null, c: import("../../lib/types.js").Client,
 *   today: string, now: number, week: string, chk: Checkin|null, m: any, records: number, nextDue: string, done: number, planned: number, ahead: number }} p
 */
function Weekly({ base, coach, c, today, now, week, chk, m, records, nextDue, done, planned, ahead }) {
  const nav = useNav();
  const toast = useToast();
  const stop = useStopScreen();
  useSync(); // écrit sans réseau, il part tout seul : « Envoyé » s'affiche à ce moment-là
  const coachName = coach ? coach.firstName : "";
  // « Envoyé à {coach} » seulement s'il reçoit ce qui est noté ici (EQ-15) : sur le téléphone d'un élève invité, le
  // bilan est gardé ici, et l'écran le dit.
  const reach = !!coach && coachReceives(store.get());
  const sent = !!(chk && chk.answers);
  const validated = !!(chk && chk.status === "valide");
  const [editing, setEditing] = useState(false);
  const a = /** @type {any} */ (chk && chk.answers) || {};
  const id = E.checkinId(c.id, week), back = kept && kept.id === id && !sent ? kept : null;
  const saved = /** @type {Draft} */ ({ energy: a.energy ?? null, hunger: a.hunger ?? null, stress: a.stress ?? null, sleep: a.sleep ?? null, win: a.win || "", hard: a.hard || "" });
  const [d, setD] = useState(back ? back.d : saved);
  // Une question par écran ; `fix` : une réponse à corriger, on revient ensuite à la fin.
  const [step, setStep] = useState(back ? back.step : 0), [fix, setFix] = useState(false);
  const timer = useRef(/** @type {any} */ (null)), ask = useRef(/** @type {HTMLElement|null} */ (null));
  useEffect(() => () => clearTimeout(timer.current), []);
  const head = useRef(/** @type {HTMLDivElement|null} */ (null));
  // Changement d'état (modifier, envoyé) : on repart du haut de la page, pas du milieu du formulaire. Avant l'affichage : la page ne
  // se montre jamais au mauvais endroit, même un instant.
  const view = validated && !editing ? "done" : sent && !editing ? "sent" : "form";
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) { first.current = false; return; }
    const sc = head.current && head.current.closest(".scroll");
    if (sc) sc.scrollTo({ top: 0, behavior: "auto" });
  }, [view]);
  const missing = SCALES.filter(s => d[s.key] == null).length, form = view === "form";
  useGuardTwice(form);
  useEffect(() => { if (form && !sent) kept = { id, d, step }; }, [form, sent, id, d, step]);
  const moved = useRef(step);
  useLayoutEffect(() => { if (moved.current === step) return;
    moved.current = step;
    const h = ask.current, sc = h && h.closest(".scroll");
    if (sc) sc.scrollTo({ top: 0, behavior: "auto" });
    if (h) h.focus({ preventScroll: true });
  }, [step]);

  // Le compte des séances se lit une fois, sous le bilan envoyé : répété à chaque question, il ressemble à une note (EL1-25). Rien de
  // fait : l'élève le sait, son coach le voit ; ici, on n'en dit rien.
  const facts = [cap(weekRange(week)), m && done > 0 ? sessionsDoneText(done, planned, ahead) : "", m && records > 0 ? plural(records, "record").replace(" ", "\u00a0") : ""].filter(Boolean).join(" · ");
  const recap = html`<p class="sb-wk-head small sub tnum" ref=${head}>${facts}</p>`;
  /** @param {number} to */
  const goTo = to => { clearTimeout(timer.current); setStep(to); };
  /** Répondre, puis la question suivante (ou la fin, pour une correction). @param {ScaleKey} key @param {number} v */
  const answer = (key, v) => {
    haptic("tick");
    setD(x => ({ ...x, [key]: v }));
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { setStep(x => (fix ? STEPS - 1 : Math.min(STEPS - 1, x + 1))); setFix(false); }, NEXT_MS);
  };

  const submit = () => {
    if (missing) return;
    const win = cleanText(d.win, MAX_TXT), hard = cleanText(d.hard, MAX_TXT);
    // Signe grave écrit dans le bilan : le bilan part ET le coach reçoit une alerte (K1), dès le premier envoi ; puis
    // l'écran d'arrêt « hors séance ». Le texte qui l'a levée est celui qui l'a décrit. Un mot d'alerte (tête qui tourne,
    // nausée) : sa carte, au-dessus de « Envoyé ».
    const mother = E.isMother(c), heard = worstOf([win, hard], mother);
    const danger = heard && heard.read.kind === "danger" ? heard.read.danger : null, said = heard ? heard.text : "";
    /** @type {any} */
    const answers = { energy: d.energy, hunger: d.hunger, stress: d.stress, sleep: d.sleep };
    if (win) answers.win = win;
    if (hard) answers.hard = hard;
    const t = Date.now();
    const token = store.update(reach ? (danger ? "Bilan envoyé · alerte transmise" : "Bilan envoyé") : "Bilan gardé", x => {
      const n = E.submitCheckin(x, { clientId: c.id, answers, week }, t);
      return danger && n !== x ? E.reportAlert(n, { clientId: c.id, kind: danger, note: said, source: "texte" }, t) : n;
    }, danger ? { undoable: false } : undefined);
    if (!token) { toast("Bilan impossible à envoyer : il a peut-être déjà été validé.", { tone: "danger" }); return; }
    setEditing(false); kept = null;
    if (danger) { haptic("warn"); stop(stopFor(danger, said, mother), "repos"); return; }
    haptic(heard && mustCare(heard.read) ? "warn" : "success");
    if (reach && coachLater(store.get())) { toast(`Pas de réseau${NB}: ton bilan partira tout seul, dès que tu en retrouves.`, { tone: "info", icon: "wifi-off", undo: () => store.revert(token) }); return; }
    toast(sent ? (reach ? `Bilan mis à jour pour ${coachName}.` : "Bilan mis à jour.") : reach ? `Bilan envoyé à ${coachName}.` : coach ? "Bilan gardé sur ce téléphone." : "Bilan gardé.",
      { tone: "ok", undo: () => store.revert(token) });
  };

  if (validated && !editing) {
    return html`${recap}
      <${Done} coach=${coach} chk=${/** @type {Checkin} */ (chk)} c=${c} today=${today} nextDue=${nextDue} onThread=${() => nav.go(`${base}/fil`)} />`;
  }
  if (sent && !editing) {
    // Vrai suivi, écrit sans réseau : pas encore parti, et c'est dit.
    const late = reach && !!chk && typeof chk.submittedAt === "number" && stillHere(store.get(), chk.submittedAt);
    const line = reach && coach && chk && !late ? sentLine(coach, chk, now, E.tzOf(c), today) : null;
    // Un signe raconté dans le bilan parle de la semaine passée : la conduite « après coup ».
    const heard = worstOf([a.win, a.hard], E.isMother(c)), weighs = heard && mustCare(heard.read) ? null : heavyIn([a.hard, a.win], !!E.isMother(c));
    return html`${recap}
      ${heard && mustCare(heard.read) && html`<div class="sb-wk-care" role="status"><${HealthSaid} key=${heard.text} me=${c} text=${heard.text} read=${heard.read} past=${true} once=${`bilan-${week}`} /></div>`}
      <div class="sb-sent card pad-l">
        <span class="sb-sent-ico" aria-hidden="true"><${Icon} name=${late ? "wifi-off" : "circle-check"} /></span>
        <div class="grow stack" style="--gap:4px">
          <div class="h3">${late ? "C'est noté." : reach ? "Envoyé." : "C'est gardé."}</div>
          <div class="sub">${late ? `Pas de réseau${NB}: ton bilan partira tout seul, dès que tu en retrouves.` : line ? line.text : coach ? notReceivedLine(store.get(), coachName) : "Ton bilan est gardé dans tes progrès."}</div>
          ${line && line.when && html`<div class="xs muted">${line.when}</div>`}
          ${line && line.write && html`<div class="mt8"><${Button} kind="secondary" icon="message-circle" onClick=${() => nav.go(`${base}/fil`)}>Écrire à ${coachName}<//></div>`}
        </div>
      </div>
      ${weighs && html`<div class="sb-wk-care" role="status"><${HeavySaid} key=${weighs.text} me=${c} text=${weighs.text} alone=${!reach} before="Tu as bien fait de l'écrire." /></div>`}
      ${/* Relié, il part tout seul, même plus tard : rien à envoyer soi-même (EL1-17). */ coach && !reach && html`<${TellCoach} kind="primary" call=${false} class="sb-wk-tell" coach=${coachName} label=${`Envoyer mon bilan à ${coachName}`} text=${bilanReachText(coachName, c.firstName,
        { range: weekRange(week), lines: [...(m && planned > 0 ? [`Séances : ${sessionsDoneText(done, planned, ahead)}`] : []), ...SCALES.map(s => scaleLine(s, a[s.key])).filter(Boolean)], win: a.win, hard: a.hard })} />`}
      <${Answers} a=${a} coachName=${reach ? coachName : ""} />
      <div class="sb-wk-actions">
        <${Button} kind="secondary" icon="pencil" onClick=${() => { setD(saved); goTo(STEPS - 1); setEditing(true); }}>${chk && chk.status === "archive" ? "Compléter et renvoyer" : "Modifier mes réponses"}<//>
      </div>
      <p class="xs muted sb-wk-next">Prochain bilan : ${fmtLong(nextDue)}.</p>`;
  }

  const q = step < SCALES.length ? SCALES[step] : null;
  return html`<div class="sb-wk-top" ref=${head}>
      <div class="sb-wk-bar" role="progressbar" aria-label="Avancée du bilan" aria-valuemin="1" aria-valuemax=${STEPS} aria-valuenow=${step + 1} aria-valuetext=${`Question ${step + 1} sur ${STEPS}`}>
        ${Array.from({ length: STEPS }, (_, k) => html`<i key=${k} class=${k <= step ? "on" : ""}></i>`)}</div>
      <p class="small sub tnum">${cap(weekRange(week))}</p>
    </div>
    ${q ? html`<div class="sb-step" key=${q.key}>
        <h2 class="h2 sb-wk-q" tabindex="-1" ref=${ask}>${frSpace(ASK[q.key])}${WHY[q.key] && html` <small>${WHY[q.key]}</small>`}</h2>
        <div class="sb-scale-keys" role="radiogroup" aria-label=${q.label}>
          ${q.words.map((word, k) => html`<button type="button" key=${k} role="radio" aria-checked=${String(d[q.key] === k + 1)} aria-label=${`${word} (${k + 1} sur 5)`} class="sb-key" onClick=${() => answer(q.key, k + 1)}>
            <span class="sb-key-bars" aria-hidden="true">${[1, 2, 3, 4, 5].map(n => html`<i key=${n} class=${n <= k + 1 ? "on" : ""}></i>`)}</span>
            <span>${word}</span>
          </button>`)}
        </div>
        ${step > 0 && html`<${Button} kind="ghost" block icon="chevron-left" onClick=${() => { setFix(false); goTo(fix ? STEPS - 1 : step - 1); }}>${fix ? "Garder ma réponse" : "Question précédente"}<//>`}
      </div>`
    : html`<div class="sb-step" key="mot">
        <h2 class="h2 sb-wk-q" tabindex="-1" ref=${ask}>${coach ? `Un mot pour ${coachName}${NB}?` : `Un mot sur ta semaine${NB}?`} <small>facultatif</small></h2>
        <div class="stack" style="--gap:14px">
          <${Field} label="Ta victoire de la semaine">
            <${TextArea} value=${d.win} onInput=${v => setD({ ...d, win: v })} rows=${2} maxLength=${MAX_TXT}
              placeholder="Ex. : j'ai marché dimanche" label="Ta victoire de la semaine" />
          <//>
          <${Field} label="Ce qui a été dur">
            <${TextArea} value=${d.hard} onInput=${v => setD({ ...d, hard: v })} rows=${2} maxLength=${MAX_TXT}
              placeholder="Ex. : peu de sommeil mardi" label="Ce qui a été dur" />
          <//>
        </div>
        <div class="sb-wk-said" role="group" aria-label="Tes réponses, à corriger d'un toucher">
          ${SCALES.map((s, k) => { const v = d[s.key]; return html`<button type="button" key=${s.key} class=${`sb-wk-ans${v ? "" : " todo"}`} aria-label=${`${s.label} : ${v ? s.words[v - 1].toLowerCase() : "à choisir"}. Corriger`} onClick=${() => { haptic("tap"); setFix(true); goTo(k); }}>
            <span>${s.label}</span><b>${v ? s.words[v - 1] : "À choisir"}</b></button>`; })}
        </div>
        <div class="sb-wk-submit">
          <${Button} kind="primary" size="l" block icon=${reach ? "send" : "check"} disabled=${missing > 0 || validated} onClick=${submit}>
            ${sent ? "Mettre à jour" : reach ? `Envoyer à ${coachName}` : "Garder mon bilan"}
          <//>
          <p class="xs muted text-center">${missing > 0
            ? `Encore ${plural(missing, "réponse")} à choisir.`
            : reach ? `${coachName} te répond ${E.replyPromise(coach, now, now, E.tzOf(c)).text}.` : coach ? notReceivedLine(store.get(), coachName) : "Ton bilan est gardé dans tes progrès."}</p>
          ${editing && html`<${Button} kind="ghost" block onClick=${() => setEditing(false)}>Annuler les changements<//>`}
        </div>
      </div>`}`;
}

/**
 * Les mots de l'élève. Une phrase qui dit des violences est gardée sans être montrée : « Voir » l'affiche, le temps de la page.
 * @param {{ text: string, coachName: string }} p
 */
function Words({ text, coachName }) {
  const hush = useMemo(() => (healthRead(text) || { kind: "" }).kind === "violence", [text]), [seen, setSeen] = useState(false);
  if (!hush) return html`<span class="subline pre">${text}</span>`;
  return html`<span class=${`subline${seen ? " pre" : ""}`}>${seen ? text : coachName ? `Gardé pour ${coachName}, pas affiché ici.` : "Gardé, pas affiché ici."}</span>
    <button type="button" class="sa-link sb-ans-see" aria-expanded=${seen ? "true" : "false"} onClick=${() => { haptic("tick"); setSeen(!seen); }}>${seen ? "Cacher" : "Voir"}</button>`;
}

/** Ce qui a été envoyé. `coachName` : le coach qui l'a reçu, "" sinon. @param {{ a: any, coachName: string }} p */
function Answers({ a, coachName }) {
  return html`<section class="section">
    <div class="section-head"><h3 class="h3">Tes réponses</h3></div>
    <div class="list">
      ${SCALES.map(s => html`<div class="row" key=${s.key}>
        <span class="tile" aria-hidden="true"><${Icon} name=${s.icon} /></span>
        <span class="grow title">${s.label}</span>
        <span class="meta sb-ans">${Number.isInteger(a[s.key]) && a[s.key] >= 1 && a[s.key] <= 5 ? s.words[a[s.key] - 1] : "—"}</span>
      </div>`)}
      ${a.win && html`<div class="row sb-ans-txt"><span class="tile ok" aria-hidden="true"><${Icon} name="trophy" /></span>
        <span class="grow stack" style="--gap:2px"><span class="title">Ta victoire</span><${Words} text=${a.win} coachName=${coachName} /></span></div>`}
      ${a.hard && html`<div class="row sb-ans-txt"><span class="tile warn" aria-hidden="true"><${Icon} name="flame" /></span>
        <span class="grow stack" style="--gap:2px"><span class="title">Ce qui a été dur</span><${Words} text=${a.hard} coachName=${coachName} /></span></div>`}
    </div>
  </section>`;
}

/**
 * Bilan validé : la réponse du coach (texte ou note vocale).
 * @param {{ coach: import("../../lib/types.js").Coach|null, chk: Checkin, c: import("../../lib/types.js").Client,
 *   today: string, nextDue: string, onThread: () => void }} p
 */
function Done({ coach, chk, c, today, nextDue, onThread }) {
  const coachName = coach ? coach.firstName : "";
  // Effacée du fil (« Effacer de mon téléphone »), elle ne reste pas lisible ici.
  const erased = !!chk.replyHidden, reply = erased ? null : /** @type {any} */ (chk.reply);
  const tz = E.tzOf(c);
  // Lue ici : « Vu » chez le coach, et plus de pastille « 1 message » pour la même réponse dans le fil.
  useEffect(() => { if (reply) store.update("Réponse au bilan lue", w => E.markSeen(w, { clientId: c.id, by: "eleve", refId: chk.id }, Date.now()), { undoable: false }); }, [chk.id, !!reply]);
  const when = Number.isFinite(chk.validatedAt) ? E.todayOf(c, /** @type {number} */ (chk.validatedAt)) : null;
  return html`
    <div class="sb-reply card pad-l">
      <div class="hstack" style="--gap:12px">
        ${coach ? html`<${Avatar} person=${coach} size="m" />` : html`<span class="tile ok" aria-hidden="true"><${Icon} name="circle-check" /></span>`}
        <div class="grow stack" style="--gap:2px">
          <div class="h3">${coach ? (reply ? `La réponse ${E.deNom(coachName)}` : `${coachName} a validé ton bilan`) : "Bilan gardé"}</div>
          ${when && html`<div class="xs muted">${`${fmtDayRel(when, today)}${Number.isFinite(chk.validatedAt) ? ` à ${fmtTime(/** @type {number} */ (chk.validatedAt), tz)}` : ""}`}</div>`}
          ${erased && html`<div class="small sub">Sa réponse est effacée de ton téléphone.</div>`}
        </div>
        <${Status} tone="ok" label="Validé" />
      </div>
      ${reply && reply.kind === "texte" && reply.text && html`<div class="sb-reply-t pre">${linked(reply.text, frSpace)}</div>`}
      ${reply && reply.kind === "vocal" && html`<div class="mt12"><${VoicePlayer} blobId=${reply.blobId} sec=${reply.sec} who=${coachName} /></div>`}
      ${coach && html`<div class="mt12"><${Button} kind="secondary" icon="message-circle" onClick=${onThread}>Répondre à ${coachName}<//></div>`}
    </div>
    ${chk.answers ? html`<${Answers} a=${chk.answers} coachName=${coachName} />` : html`<p class="small muted mt12">${coachName} a fait le point sans attendre tes réponses.</p>`}
    <p class="xs muted sb-wk-next">Prochain bilan : ${fmtLong(nextDue)}.</p>`;
}
