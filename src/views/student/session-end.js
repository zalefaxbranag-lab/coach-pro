// @ts-check
/* Séance guidée, après : récapitulatif (durée, séries, records, tonnage en Expert), effort ressenti, mot au coach
   (texte, note vocale si possible), puis écran de félicitations sobre. Aussi : « séance déjà faite aujourd'hui », et
   sous le héros d'Aujourd'hui, la séance restée ouverte un jour passé ou lancée par erreur (`SessionNotices`).
   Le mot de fin est lu comme le fil et la dictée (`healthRead`, ELV-03) : « la tête qui tourne à la fin » n'est jamais
   félicité ; la conduite d'abord (health-said.js).
   Les durées sont du temps actif (`E.activeMinutes`) : une séance quittée puis reprise ne dure pas des heures. */
import { html, useEffect, useRef, useState } from "../../lib/html.js";
import { store, putBlob, useNow } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { setBusy } from "../../lib/busy.js";
import { canRecord, startRecording, urlFor, release } from "../../lib/audio.js";
import { num, plural, cap } from "../../lib/format.js";
import { fmtDayRel, fmtDuration } from "../../lib/dates.js";
import * as E from "../../engine/index.js";
import { getExercise } from "../../domain/exercises.js";
import { healthRead, mustCare, stopFor } from "../../ai/health-read.js";
import { Button, LinkButton, Notice, TextArea, TopBar, Stat } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast, useStopScreen, useConfirm } from "../../ui/screen.js";
import { RPE_SIMPLE, rpeWord, sessionRecords, tonnage, clock, countRecords, alertView, finishGate, painWord, sessionAbout, exerciseCount, endModeLine, workSetsOf } from "./session-plan.js";
import { coachAway, coachReceives, coachUnreached, awareLine, alertLine, alertReachText, painDayText, sessionReachText } from "./coach-reach.js";
import { TellCoach } from "./reach-sheet.js";
import { painsToTell } from "./severe-steps.js";
import { mistakeAgain } from "./emergency-mistake.js";
import { SessionSaid, sessionSaid } from "./health-said.js";
import { WhichSign } from "./which-sign.js";
import { planOn, shortWords } from "./first-offer.js";
import { NB } from "./settings-words.js";
import { GainBox, WeekRing } from "./elan.js";

/** @typedef {import("../../engine/session.js").TodayPlan} TodayPlan */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").SessionLog} SessionLog */

const cx = (/** @type {any[]} */ ...a) => a.filter(Boolean).join(" ");
/** @param {string} id */
const nameOf = id => getExercise(id)?.name || "Exercice";
/**
 * Séries notées en mots, l'échauffement (ou la mobilité) à part, comme partout (`E.setsWords`, NE-06) : « 6 séries
 * notées + échauffement », « échauffement fait », "" (rien de noté).
 * @param {{ work: number, warm: number }} c @param {string} word `E.warmWord` de la séance
 */
const notedWords = (c, word) => c.work ? `${plural(c.work, "série notée", "séries notées")}${c.warm ? ` + ${word}` : ""}` : E.setsWords(c, word);

/** Records d'une séance, en liste. @param {{ log: SessionLog }} p */
function Records({ log }) {
  const recs = sessionRecords(log, nameOf);
  if (!recs.length) return null;
  return html`<div class="list sa-recs">
    ${recs.map(r => html`<div class="row" key=${r.exerciseId}>
      <span class="tile gold" aria-hidden="true"><${Icon} name="trophy" /></span>
      <span class="grow stack" style="--gap:2px"><span class="title wrap-any">${r.name}</span><span class="subline tnum">${r.text}</span></span>
      <span class="sa-pr"><${Icon} name="trophy" />Record</span>
    </div>`)}
  </div>`;
}

/**
 * Fin de séance : le récapitulatif et deux questions faciles. Rien n'est enregistré tant que l'élève n'a pas validé ;
 * « Reprendre » revient à la séance.
 * @param {{ base: string, mode: 'demo'|'suivi'|'solo', me: Client, w: World, plan: TodayPlan, log: SessionLog,
 *   onBack: () => void, onDone: () => void }} p
 */
export function FinishView({ mode, me, w, plan, log, onBack, onDone }) {
  const toast = useToast();
  const stop = useStopScreen();
  const now = useNow(15000);
  const coach = mode !== "solo" ? w.coach : null;
  // Le mot de fin part chez le coach seulement s'il reçoit ce qui est noté ici (EQ-15) : sinon, une note pour soi.
  const reach = !!coach && coachReceives(w);
  const level = me.level || "essentiel";
  const [rpe, setRpe] = useState(/** @type {number|null} */ (null));
  const [note, setNote] = useState("");
  const [rec, setRec] = useState(/** @type {null|{stop: () => Promise<any>, cancel: () => void}} */ (null));
  const [recSec, setRecSec] = useState(0);
  const [voice, setVoice] = useState(/** @type {null|{blobId: string, sec: number, url: string}} */ (null));
  const [saving, setSaving] = useState(false);
  const voiceRef = useRef(voice);
  voiceRef.current = voice;
  useEffect(() => () => { release(voiceRef.current?.url); setBusy("note-vocale", false); }, []);
  const sets = log.sets || [];
  const prs = countRecords(sets);
  // Temps actif (EQ-17) : une séance quittée puis reprise des heures plus tard ne dure pas tout ce temps.
  const mins = E.activeMinutes(log, now) || 1;
  // Exercices touchés / prévus : le même compte que « 8 exercices » ou « 3 exercices + échauffement » sur Aujourd'hui
  // et que l'en-tête de la séance (`exerciseCount`, EN-07).
  const ec = exerciseCount(plan);
  const exPlanned = ec.total;
  const exTouched = ec.touched;
  // Séance courte : la tuile « Séries » compte les séries des exercices, pas celles de l'échauffement (`workSetsOf`).
  const work = workSetsOf(plan, sets);
  // L'échauffement (ou la mobilité) fait se dit sous le chiffre, à part (NE-06), en mots : « 6 » puis « échauffement en plus »,
  // qui passe à la ligne sans laisser un « + » tout seul dans une tuile étroite.
  const warmSub = sets.length > work.done && ec.warm ? `${ec.warm} en plus` : "";
  // Journée légère (marche et mobilité) : pas d'exercice ni de série de travail ; ses mouvements de mobilité, jamais
  // « Séries 0 » ni « Exercices 0 sur 0 ».
  const onlyWarm = !ec.total && !work.planned && ec.moves > 0;
  const modeLine = endModeLine(plan);

  /** @param {{blob: Blob, sec: number}|null} res */
  const keep = async res => {
    setRec(null);
    setBusy("note-vocale", false);
    if (!res) return;
    try {
      const id = await putBlob(res.blob);
      release(voiceRef.current?.url);
      setVoice({ blobId: id, sec: Math.max(1, Math.min(120, res.sec)), url: urlFor(res.blob) });
    } catch { toast("La note vocale n'a pas pu être gardée.", { tone: "danger" }); }
  };
  const startRec = async () => {
    try {
      setRecSec(0);
      const r = await startRecording({ maxSec: 120, onTick: setRecSec, onAutoStop: keep });
      setBusy("note-vocale", true);
      setRec(r);
      haptic("tap");
    } catch (e) { toast(e instanceof Error ? e.message : "Micro indisponible.", { tone: "danger" }); }
  };
  const stopRec = async () => { if (rec) keep(await rec.stop()); };

  const save = () => {
    if (saving) return;
    if (rec) { rec.cancel(); setRec(null); setBusy("note-vocale", false); }
    const text = note.trim();
    const mother = E.isMother(me), read = healthRead(text, mother), danger = read && read.kind === "danger" ? read : null;
    const at = Date.now();
    const v = voice;
    // Le moteur refuse de terminer une séance sans aucune série notée : retour à la séance, où « Terminer » propose
    // « Reprendre » ou « Annuler la séance » (rien n'est perdu de ce qui a été écrit ici tant qu'on n'a pas validé).
    const gate = finishGate(store.get(), me.id, at, log.id);
    if (gate.kind !== "ok") { toast(gate.title, { icon: "info" }); onBack(); return; }
    setSaving(true);
    const token = store.update("Séance terminée", x => {
      let n = E.finishSession(x, { clientId: me.id, logId: log.id, rpe: rpe ?? undefined, note: text || undefined }, at);
      if (n !== x && v && coach) {
        n = E.sendMessage(n, { clientId: me.id, from: "eleve", kind: "vocal", blobId: v.blobId, sec: v.sec, ref: { type: "seance", id: log.id, label: log.name } }, at);
      }
      // Signe grave écrit dans la note de fin (« douleur dans la poitrine au dernier exercice ») : alerte au coach (K1),
      // comme le bouton rouge ; plus de séance aujourd'hui.
      if (n !== x && danger) n = E.reportAlert(n, { clientId: me.id, kind: danger.danger, note: text, logId: log.id, source: "texte" }, at);
      return n;
    }, { undoable: false });
    setSaving(false);
    if (!token) { toast("La séance n'a pas pu être enregistrée. Réessaie.", { tone: "danger" }); return; }
    haptic(mustCare(read) ? "warn" : "success");
    onDone();
    // Raconté après coup (« hier soir ») : l'écran « hors séance », comme dans le fil et la dictée.
    if (danger) stop(stopFor(danger.danger, text, mother), danger.before ? "repos" : "seance");
  };

  // Essentiel : pas de tuile « Records — Pas cette fois » à chaque séance sans record.
  const noRecTile = level === "essentiel" && prs === 0;
  const tiles = 2 + (noRecTile ? 0 : 1) + (onlyWarm && level !== "expert" ? 0 : 1);
  const rpeOptions = level === "essentiel" ? RPE_SIMPLE : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => ({ value: n, label: String(n) }));
  return html`<div class="sa-run">
    <div class="scroll">
      <${TopBar} title="Fin de séance" onBack=${onBack} />
      <div class="page sa-finish">
        <div class=${cx("kpis", tiles === 3 && "three")}>
          <div class="card pad"><${Stat} k="Durée" v=${fmtDuration(mins)} /></div>
          ${onlyWarm
            ? html`<div class="card pad"><${Stat} k=${cap(ec.warm || "mobilité")} v=${html`${ec.movesDone}<span class="sa-of">${level === "essentiel" ? " sur " : " / "}${ec.moves}</span>`} sub=${ec.moves > 1 ? "mouvements" : "mouvement"} /></div>`
            : html`<div class="card pad"><${Stat} k="Séries" v=${level === "essentiel" ? String(work.done) : html`${work.done}<span class="sa-of"> / ${work.planned}</span>`} sub=${warmSub} /></div>`}
          ${!noRecTile && html`<div class=${cx("card pad", prs > 0 && "gm-gold")}><${Stat} k="Records" v=${prs ? String(prs) : "—"} sub=${prs ? "" : "Pas cette fois"} /></div>`}
          ${level === "expert"
            ? html`<div class="card pad"><${Stat} k="Tonnage" v=${`${num(tonnage(sets), 0)} kg`} /></div>`
            : !onlyWarm && html`<div class="card pad"><${Stat} k="Exercices" v=${html`${exTouched}<span class="sa-of">${level === "essentiel" ? " sur " : " / "}${Math.max(exPlanned, exTouched)}</span>`} /></div>`}
        </div>
        ${modeLine && html`<p class="small sub mt12">${modeLine}</p>`}
        ${prs > 0 && html`<section class="section"><div class="section-head"><h2 class="h3">Tes records</h2></div><${Records} log=${log} /></section>`}
        <section class="section">
          <div class="section-head"><h2 class="h3">Comment c'était, dans l'ensemble ?</h2></div>
          <div class=${cx("sa-rpe", level === "essentiel" && "simple")} role="group" aria-label="Effort ressenti">
            ${rpeOptions.map(o => html`<button type="button" key=${o.value} aria-pressed=${String(rpe === o.value)}
                aria-label=${level === "essentiel" ? o.label : `${o.value} sur 10 : ${rpeWord(o.value)}`}
                onClick=${() => { haptic("tick"); setRpe(o.value); }}>${o.label}</button>`)}
          </div>
          <p class="small sub sa-rpe-word" aria-live="polite">${rpe === null ? (level === "essentiel" ? "Touche le mot qui te ressemble." : "1 : très facile · 10 : à fond") : level === "essentiel" ? "" : `${rpe}/10 · ${rpeWord(rpe)}`}</p>
        </section>
        <section class="section">
          <div class="section-head"><h2 class="h3">${reach && coach ? `Un mot pour ${coach.firstName} ?` : coach ? "Un mot sur ta séance ?" : "Une note pour toi ?"}</h2><span class="small muted">Facultatif</span></div>
          <${TextArea} value=${note} onInput=${setNote} rows=${3} maxLength=${1000} label=${reach && coach ? `Message pour ${coach.firstName}` : "Note de séance"}
            placeholder=${coach ? "Ce qui a été facile, dur, une gêne…" : "Ce que tu veux retenir pour la prochaine fois"} />
          ${coach && canRecord() && html`<div class="sa-voice mt8">
            ${rec
              ? html`<${Button} kind="danger-soft" icon="square" onClick=${stopRec}>Arrêter · <span class="tnum">${clock(recSec)}</span><//><span class="small muted">Enregistrement…</span>`
              : voice
                ? html`<audio class="sa-audio" controls src=${voice.url} preload="metadata"></audio>
                    <button type="button" class="sa-link" onClick=${() => { release(voice.url); setVoice(null); }}><${Icon} name="trash-2" size=${16} />Effacer</button>`
                : html`<${Button} kind="secondary" icon="mic" onClick=${startRec}>Note vocale<//>`}
          </div>`}
          ${coach && html`<p class="xs muted mt8">${reach ? `${coach.firstName} verra ta séance${note.trim() || voice ? " et ton mot" : ""} dans ton suivi.` : `Démo${NB}: ${coach.firstName} ne reçoit pas ce que tu notes sur ce téléphone. Juste après, tu pourras lui envoyer le résumé de ta séance, avec ce mot.`}</p>`}
        </section>
      </div>
    </div>
    <div class="sa-dock"><div class="sa-dock-in">
      <${Button} size="l" block icon="check" loading=${saving} onClick=${save}>Enregistrer la séance<//>
    </div></div>
  </div>`;
}

/**
 * Félicitations, sobres et chaleureuses. Un mot de fin qui parle d'un signe (tête qui tourne, nausée, cœur, souffle…) n'est
 * jamais félicité (ELV-03) : ni trophée, ni « Bien joué », la conduite d'abord. Une gêne : où la noter.
 * @param {{ base: string, mode: 'demo'|'suivi'|'solo', me: Client, w: World, logId: string, date: string }} p
 */
export function Congrats({ base, mode, me, w, logId, date }) {
  const nav = useNav();
  const now = useNow(60000);
  const day = E.daysOf(w, me.id)[date];
  const log = day ? (day.sessions || []).find(l => l.id === logId) || null : null;
  const said = sessionSaid(w, me.id, log), care = !!said && mustCare(said.read);
  useEffect(() => { if (!care) haptic("success"); }, []);
  const coach = mode !== "solo" ? w.coach : null;
  const ag = E.agendaFor(w, me.id, now);
  const next = ag && ag.next;
  // Essentiel : ce que la prochaine séance travaille et sa durée, sous son nom (ED-26).
  const program = E.programFor(w, me.id);
  const nextPlan = next && ag ? planOn(w, me, { date: next.date, sessionId: next.sessionId, express: ag.days.some(d => d.date === next.date && d.express) }, now) : null;
  const nextAbout = next && (me.level || "essentiel") === "essentiel" && program && Array.isArray(program.sessions)
    ? shortWords(nextPlan) || sessionAbout(program.sessions.find(x => x && x.id === next.sessionId), (nextPlan && nextPlan.minutes) || E.usualMinutes(w, me.id, next.sessionId, now)) : "";
  const mins = log ? E.activeMinutes(log) : null;
  // Les séries de travail, l'échauffement à part : « 6 séries + échauffement », comme la fin de séance (NE-06).
  const did = log ? E.setsWords(E.logSetCounts(w, me.id, log), E.warmWord(log)) : "";
  const prs = log ? countRecords(log.sets) : 0;
  return html`<div class="sa-run"><div class="scroll">
    <div class="page sa-congrats">
      ${care || !log ? html`<div class="sa-congrats-ico" aria-hidden="true"><${Icon} name="check" stroke=${3} /></div>` : html`<${WeekRing} me=${me} w=${w} now=${now} />`}
      <h1 class="h1">Séance enregistrée</h1>
      <p class="sub tnum">${[log ? log.name : "", mins ? fmtDuration(mins) : "", did].filter(Boolean).join(" · ")}</p>
      ${log && html`<${SessionSaid} base=${base} me=${me} w=${w} log=${log} />`}
      ${care ? coach && coachReceives(w) && html`<p class="sa-congrats-msg">${coach.firstName} verra ta séance${log && log.note ? " et ton mot" : ""} dans ton suivi.</p>`
        : html`<p class="sa-congrats-msg">${coach && coachReceives(w) ? `Bien joué, ${me.firstName}. ${coach.firstName} la verra dans ton suivi.` : `Bien joué, ${me.firstName}. Récupère bien : c'est là que tu progresses.`}</p>`}
      ${log && !care && html`<${GainBox} me=${me} w=${w} logId=${log.id} now=${now} />`}
      ${log && prs > 0 && !care && html`<div class="sa-congrats-recs"><${Records} log=${log} /></div>`}
      ${next && html`<div class="card pad sa-congrats-next">
        <span class="tile" aria-hidden="true"><${Icon} name="calendar" /></span>
        <span class="grow stack" style="--gap:2px"><span class="small muted">Prochaine séance</span><span class="strong wrap-any">${next.name} · ${fmtDayRel(next.date, ag ? ag.date : date)}</span>
          ${nextAbout && html`<span class="small sub wrap-any">${nextAbout}</span>`}</span>
      </div>`}
      ${log && !care && html`<${SendRecap} w=${w} me=${me} log=${log} class="mt16" />`}
      <${Button} kind="ghost" block class="mt8" onClick=${() => nav.go(`${base}/progres`, { replace: true })}>Voir mes progrès<//>
    </div>
  </div>
  <div class="sa-dock"><div class="sa-dock-in"><${Button} size="l" block icon="house" onClick=${() => nav.go(base, { replace: true })}>Retour à Aujourd'hui<//></div></div></div>`;
}

/**
 * Téléphone d'une élève invitée, d'un élève invité : rien ne part tout seul (V1). « Envoyer le résumé à Léa » : durée, séries, effort,
 * records et le mot de fin, en une phrase déjà écrite. Rien quand le coach voit la séance, ni en solo.
 * @param {{ w: World, me: Client, log: SessionLog, class?: string }} p
 */
function SendRecap({ w, me, log, class: extra = "" }) {
  if (!w.coach || !coachUnreached(w) || log.by === "coach") return null; // le coach l'a notée : rien à lui envoyer
  const coach = w.coach.firstName, mins = E.activeMinutes(log), why = /** @type {any} */ (log).endReason;
  const text = sessionReachText(coach, me.firstName, {
    name: log.name, finished: log.status === "faite", facts: [mins ? fmtDuration(mins) : "", E.setsWords(E.logSetCounts(w, me.id, log), E.warmWord(log))],
    effort: typeof log.rpe === "number" ? E.effortWordLow(log.rpe) : "", why: why && Object.hasOwn(E.END_REASONS, why) ? /** @type {any} */ (E.END_REASONS)[why] : "",
    records: E.recordsSentence(E.recordsOfSets(log.sets || [])), note: log.note });
  return html`<${TellCoach} coach=${coach} label=${`Envoyer le résumé à ${coach}`} text=${text} class=${extra} />`;
}

/**
 * Séance déjà faite (ou arrêtée) aujourd'hui : ce qui a été fait. `reason` : pourquoi on n'en recommence pas une (vide
 * si une autre séance reste possible) ; `more` : proposer d'en choisir une autre dans Séances. Un mot de fin qui parle d'un
 * signe : la conduite d'abord, ni records en fête, ni « tu progresses » (ELV-03).
 * @param {{ base: string, me: Client, w: World, log: SessionLog, date: string, reason: string, more?: boolean }} p
 */
export function DoneToday({ base, me, w, log, reason, more }) {
  const nav = useNav();
  const sets = log.sets || [];
  const did = E.setsWords(E.logSetCounts(w, me.id, log), E.warmWord(log)); // « 6 séries + échauffement » (NE-06)
  const mins = E.activeMinutes(log);
  const level = me.level || "essentiel";
  const said = sessionSaid(w, me.id, log), care = !!said && mustCare(said.read);
  return html`<div class="scroll"><${TopBar} title="Séance du jour" fallback=${base} />
    <div class="page stack" style="--gap:16px">
      <${SessionSaid} base=${base} me=${me} w=${w} log=${log} />
      <div class="card pad-l sa-donetoday">
        <div class="hstack"><span class="sa-alldone-ico" aria-hidden="true"><${Icon} name=${log.status === "faite" ? "badge-check" : "circle-pause"} /></span>
          <div class="grow"><h2 class="h2">${log.status === "faite" ? "Séance faite" : "Séance arrêtée en route"}</h2>
            <div class="sub tnum">${[log.name, E.notedBy(w, log) || (mins ? fmtDuration(mins) : ""), did, level === "expert" && tonnage(sets) ? `${num(tonnage(sets), 0)} kg soulevés` : ""].filter(Boolean).join(" · ")}</div></div></div>
        ${typeof log.rpe === "number" && html`<p class="small sub mt8">Effort ressenti : ${level === "expert" ? `${log.rpe}/10 · ${rpeWord(log.rpe)}` : rpeWord(log.rpe)}</p>`}
      </div>
      ${!care && html`<${Records} log=${log} />`}
      ${reason ? html`<${Notice} icon="bed">${reason}<//>` : !care && html`<${Notice} icon="bed">Récupère bien : c'est aussi là que tu progresses.<//>`}
      ${!care && html`<${SendRecap} w=${w} me=${me} log=${log} />`}
      <${Button} kind="secondary" block icon="arrow-left" onClick=${() => nav.go(base, { replace: true })}>Retour à Aujourd'hui<//>
      ${more && html`<${Button} kind="ghost" block icon="list" onClick=${() => nav.go(`${base}/seances`)}>Faire une autre séance<//>`}
    </div>
  </div>`;
}

/**
 * « Prévenir Léa » après une alerte qui n'est pas partie : le bouton et son message (`TellCoach`). Idées noires : « Parler à Léa ».
 * @param {import("../../lib/types.js").Alert|null|undefined} alert @param {string} coach @param {string} first
 */
export const tellAlert = (alert, coach, first) => ({
  text: alertReachText(alert ? alert.kind : "autre", coach, first),
  label: alert && alert.kind === "idees_noires" ? `Parler à ${coach}` : undefined,
});

/**
 * Après une alerte de sécurité (bouton rouge de « J'ai mal », ou note qui décrit un signe grave) : la séance est
 * arrêtée, le coach a l'alerte, l'écran d'arrêt peut être rouvert. Jamais « Continuer la séance ». Bouton rouge : lequel des
 * trois signes, une fois l'écran du 15 passé (which-sign.js, ELV-10).
 * @param {{ base: string, me: Client, w: World, today: TodayPlan, coach: import("../../lib/types.js").Coach|null }} p
 */
export function StoppedToday({ base, me, w, today, coach }) {
  const nav = useNav();
  const stop = useStopScreen();
  const toast = useToast();
  const day = E.daysOf(w, me.id)[today.date];
  if (today.agenda.today.painStop && !today.agenda.today.alert) return html`<${PainStopped} base=${base} me=${me} w=${w} today=${today} coach=${coach} />`;
  const alert = E.activeAlertsOf(day).slice(-1)[0];
  const logs = day && Array.isArray(day.sessions) ? day.sessions : [];
  const log = logs.find(l => l && /** @type {any} */ (l).stopReason) || null;
  const v = alertView({ kind: alert ? alert.kind : "autre", stopped: !!log, why: today.agenda.today.why, mother: !!alert && stopFor(alert.kind, alert.note, E.isMother(me)) === "maternite" });
  // « Alerte envoyée » seulement si le coach la reçoit vraiment (EQ-15) ; sinon, la transmettre soi-même.
  const sent = coach ? alertLine(w, coach.firstName) : "";
  const did = log ? E.setsWords(E.logSetCounts(w, me.id, log), E.warmWord(log)) : ""; // NE-06
  const mins = log ? E.activeMinutes(log) : null;
  const mistake = () => mistakeAgain({ me, alert, coach: coach ? coach.firstName : null, reach: !!coach && coachReceives(store.get()), toast, inSession: true });
  const urgent = () => stop(stopFor(v.screen, alert && alert.note, E.isMother(me)), "repos", mistake());
  return html`<div class="scroll"><${TopBar} title="Séance du jour" fallback=${base} />
    <div class="page stack" style="--gap:16px">
      <div class="card pad-l sa-donetoday" role="status">
        <div class="hstack"><span class="sa-alldone-ico danger" aria-hidden="true"><${Icon} name="shield-alert" /></span>
          <div class="grow"><h2 class="h2">${v.title}</h2>
            ${log && html`<div class="sub tnum">${[log.name, mins ? fmtDuration(mins) : "", did].filter(Boolean).join(" · ")}</div>`}</div></div>
        ${sent && html`<p class="strong mt12">${sent}</p>`}
        ${v.text && html`<p class="sub sa-p mt8">${v.text}</p>`}
      </div>
      <${Button} kind="danger-soft" block icon="phone" onClick=${urgent}>${v.again}<//>
      <${TellCoach} coach=${coach && coach.firstName} ...${tellAlert(alert, coach ? coach.firstName : "", me.firstName)} />
      <${WhichSign} key=${alert ? alert.id : ""} me=${me} alert=${alert} coach=${coach ? coach.firstName : null} mistake=${mistake} urgent=${urgent} />
      <${Button} kind="secondary" block icon="arrow-left" onClick=${() => nav.go(base, { replace: true })}>Retour à Aujourd'hui<//>
      <${WithdrawAlert} me=${me} alert=${alert || null} coach=${coach ? coach.firstName : null} />
    </div>
  </div>`;
}

/**
 * « Ce n'était pas un signe chez moi » : retirer une alerte levée par un TEXTE (la détection lit les mots, pas
 * l'intention : « j'ai fait un malaise rien qu'en lisant le programme »). Jamais le bouton rouge, jamais les
 * idées noires (`E.withdrawable`). La confirmation dit quand la garder ; le coach voit le retrait dans le fil.
 * @param {{ me: import("../../lib/types.js").Client, alert: import("../../lib/types.js").Alert|null, coach: string|null }} p
 */
export function WithdrawAlert({ me, alert, coach }) {
  const confirm = useConfirm();
  const toast = useToast();
  if (!alert || !E.withdrawable(alert)) return null;
  const id = alert.id;
  const go = async () => {
    const ok = await confirm({
      title: "Retirer l'alerte ?",
      text: `Garde-la si tu as eu une douleur dans la poitrine, un malaise ou un souffle anormal, même passés. Retire-la si tu parlais d'une peur ou de quelqu'un d'autre${coach && coachReceives(store.get()) ? ` : ${coach} le verra dans vos messages` : ""}.`,
      confirmLabel: "Retirer l'alerte", cancelLabel: "Garder l'alerte",
    });
    if (!ok) return;
    const t = Date.now();
    const token = store.update("Alerte retirée", x => E.withdrawAlert(x, { clientId: me.id, id }, t), { undoable: false });
    if (!token) { toast("Impossible de retirer l'alerte. Réessaie.", { tone: "danger" }); return; }
    haptic("tick");
    const after = E.todayFor(token, me.id, t);
    toast(after && after.agenda.today.kind === "seance" ? "Alerte retirée : ta séance du jour est de retour." : "Alerte retirée.", { tone: "ok" });
  };
  return html`<button type="button" class="btn ghost block sa-withdraw" onClick=${go}>
    <${Icon} name="undo-2" />Ce n'était pas un signe chez moi
  </button>`;
}

/**
 * Douleur forte aujourd'hui (8/10 ou plus, ou signe de blessure : `E.isSeverePain`) : la séance est arrêtée, ou n'a
 * pas lieu, sans aucun exercice de remplacement. Les gestes fixes (repos, froid, quand se faire examiner, le 15), la
 * douleur notée et de quoi la corriger (mauvais chiffre). Jamais « Continuer la séance ».
 * @param {{ base: string, me: Client, w: World, today: TodayPlan, coach: import("../../lib/types.js").Coach|null }} p
 */
function PainStopped({ base, me, w, today, coach }) {
  const nav = useNav();
  const day = E.daysOf(w, me.id)[today.date];
  // Toutes les douleurs fortes du jour (VE-04), et la conduite de chacune quand elle n'est pas la même (un genou, la tête).
  const strong = E.painListOf(day && day.readiness).filter(p => E.isSeverePain(p.score, p.note));
  const acts = strong.filter((p, i) => strong.findIndex(x => E.painAdvice(x.zone) === E.painAdvice(p.zone)) === i);
  const logs = day && Array.isArray(day.sessions) ? day.sessions : [];
  const log = logs.find(l => l && /** @type {any} */ (l).stopReason === "douleur") || null;
  const did = log ? notedWords(E.logSetCounts(w, me.id, log), E.warmWord(log)) : ""; // NE-06
  const mins = log ? E.activeMinutes(log) : null;
  return html`<div class="scroll"><${TopBar} title="Séance du jour" fallback=${base} />
    <div class="page stack" style="--gap:16px">
      <div class="card pad-l sa-donetoday" role="status">
        <div class="hstack"><span class="sa-alldone-ico danger" aria-hidden="true"><${Icon} name="shield-alert" /></span>
          <div class="grow"><h2 class="h2">${log ? "Séance arrêtée" : "Pas de séance aujourd'hui"}</h2>
            ${log && html`<div class="sub tnum">${[log.name, mins ? fmtDuration(mins) : "", did].filter(Boolean).join(" · ")}</div>`}</div></div>
        ${strong.map(p => html`<div class="mt12" key=${p.zone}><p class="strong sa-p">${painWord(p.score)} ${E.zoneAu(p.zone)} · ${p.score}/10</p>
          ${p.note && html`<p class="small sub mt4">« ${p.note} »</p>`}</div>`)}
        <p class="sub sa-p mt8">Une douleur aussi forte est un signal d'arrêt : ne force pas, et pas d'autre exercice à la place aujourd'hui.</p>
      </div>
      <div class="card pad-l">
        <div class="eyebrow sa-sheet-eyebrow">Ce que tu fais maintenant</div>
        ${acts.map(p => html`<div key=${p.zone} class="sa-steps-of">
          ${acts.length > 1 && html`<div class="strong small">Pour ${E.zoneTon(p.zone)}</div>`}
          <ol class="sa-howto-steps">${E.painAdvice(p.zone).steps.map(t => html`<li key=${t}>${t}</li>`)}</ol></div>`)}
        <div class="mt12"><${LinkButton} href="tel:15" kind="danger-soft" block icon="phone" label="Appeler le 15">Appeler le 15<//></div>
      </div>
      ${coach && (!coachAway(w)
        ? html`<${Notice} tone="info" icon="message-circle">${awareLine(w, coach.firstName)}<//>
            <${Button} block icon="message-circle" onClick=${() => nav.go(`${base}/fil`)}>Écrire à ${coach.firstName}<//>`
        : html`<${Notice} tone="warn" icon="smartphone">${awareLine(w, coach.firstName)}<//>
            <${TellCoach} kind="primary" coach=${coach.firstName} text=${painDayText(coach.firstName, me.firstName, { pains: painsToTell(strong), end: log ? "J'ai arrêté ma séance." : "" })} />`)}
      <${Button} kind="secondary" block icon="pencil" onClick=${() => nav.go(`${base}/forme`)}>Corriger la douleur notée<//>
      <${Button} kind="ghost" block icon="arrow-left" onClick=${() => nav.go(base, { replace: true })}>Retour à Aujourd'hui<//>
    </div>
  </div>`;
}

/**
 * Sous le héros d'Aujourd'hui. Une séance d'un jour passé restée ouverte (EQ-17) : elle n'est ni faite ni en cours ;
 * « Garder ce que j'ai fait » la range à sa dernière série (ses séries comptent), sans rien de noté elle s'annule. Une
 * séance lancée par erreur aujourd'hui, sans rien de noté (ED-20) : « Pas maintenant ? » l'annule, elle reste à faire.
 * Chaque geste s'annule depuis le message.
 * @param {{ me: Client, w: World, plan: TodayPlan, now: number }} p
 */
export function SessionNotices({ me, w, plan, now }) {
  const toast = useToast();
  const stale = E.unfinishedSessions(w, me.id, now)[0] || null;
  const open = plan.inProgress && plan.log && plan.log.status === "en_cours" ? plan.log : null;
  const empty = open && !(open.sets || []).length ? open : null;
  if (!stale && !empty) return null;
  // Séries de travail et, à part, celles de l'échauffement ou de la mobilité (NE-06) : une séance où seul
  // l'échauffement est noté se garde aussi (elle a quelque chose de noté), et le dit.
  const sc = stale ? { work: stale.sets, warm: stale.warm } : { work: 0, warm: 0 };
  const word = stale ? E.warmWord(stale.log) : "";
  const noted = sc.work + sc.warm;
  const yours = word === "mobilité" ? "ta mobilité" : "ton échauffement";
  /** @param {string} logId */
  const close = logId => {
    const at = Date.now();
    const token = store.update(noted ? "Séance gardée" : "Séance annulée", x => E.abandonSession(x, { clientId: me.id, logId }, at));
    if (!token) { toast("Ça n'a pas marché. Réessaie.", { tone: "danger" }); return; }
    haptic("tick");
    toast(sc.work ? `C'est gardé : ${plural(sc.work, "série")} ${sc.work > 1 ? "comptent" : "compte"}${sc.warm ? `, ${yours} aussi` : ""}.`
      : noted ? `C'est gardé : ${yours} compte.` : "Séance annulée : elle ne compte pas.",
      { tone: "ok", undo: () => store.revert(token) });
  };
  const cancelToday = () => {
    if (!empty) return;
    const at = Date.now();
    const token = store.update("Séance annulée", x => E.abandonSession(x, { clientId: me.id, logId: empty.id }, at));
    if (!token) { toast("Ça n'a pas marché. Réessaie.", { tone: "danger" }); return; }
    haptic("tick");
    toast("Ta séance reste à faire.", { tone: "ok", action: { label: "Reprendre", onClick: () => { if (!store.revert(token)) toast("Impossible de la reprendre : quelque chose a changé depuis.", { tone: "danger" }); } } });
  };
  return html`${empty && html`<div class="sa-notnow">
      <button type="button" class="sa-link" onClick=${cancelToday}><${Icon} name="circle-x" size=${16} />Pas maintenant ? La faire plus tard</button>
    </div>`}
    ${stale && html`<div class="card pad sa-stale" role="status">
      <div class="hstack" style="--gap:12px">
        <span class="tile" aria-hidden="true"><${Icon} name="circle-pause" /></span>
        <div class="grow stack" style="--gap:2px">
          <h2 class="h3">Séance pas terminée</h2>
          <span class="small sub tnum wrap-any">${[stale.log.name, cap(fmtDayRel(stale.date, plan.date)), notedWords(sc, word)].filter(Boolean).join(" · ")}</span>
        </div>
      </div>
      <p class="small sub sa-p mt8">${noted
        ? "Ce que tu as fait compte : garde-le, et passe à la suite."
        : "Rien n'y est noté : annule-la, elle ne comptera pas."}</p>
      <div class="mt12"><${Button} kind="secondary" block icon=${noted ? "check" : "circle-x"} onClick=${() => close(stale.log.id)}>
        ${noted ? "Garder ce que j'ai fait" : "Annuler cette séance"}<//></div>
    </div>`}`;
}
