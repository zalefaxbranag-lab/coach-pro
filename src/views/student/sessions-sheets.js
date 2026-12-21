// @ts-check
/* Séances : feuilles d'aperçu d'une séance du programme (avec les charges préparées par le moteur), détail d'une
   séance passée (séries par exercice, records, ressenti, note) et détail d'une série hors programme. */
import { html } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { useToast } from "../../ui/screen.js";
import { cap, num } from "../../lib/format.js";
import { fmtLong, fmtTime, fmtDuration } from "../../lib/dates.js";
import * as E from "../../engine/index.js";
import { findItem, sessionMinutes } from "../../domain/program.js";
import { getExercise } from "../../domain/exercises.js";
import { Button, Notice, Status } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { Icon } from "../../ui/icons.js";
import { PreBlock, modeBadge } from "./session.js";
import { setText, rpeWord, feelWord, isRecord, countRecords } from "./session-plan.js";

/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").SessionLog} SessionLog */
/** @typedef {import("../../lib/types.js").SetLog} SetLog */

/**
 * Aperçu d'une séance du programme, telle qu'elle serait faite aujourd'hui (charges préremplies par le moteur).
 * `aside` : sous l'en-tête (« Pas possible jeudi ? » pour une séance prévue un jour précis).
 * @param {{ base: string, me: Client, w: World, sessionId: string, now: number, onClose: () => void, aside?: any }} p
 */
export function SessionPreviewSheet({ base, me, w, sessionId, now, onClose, aside }) {
  const nav = useNav();
  const program = E.programFor(w, me.id);
  const session = program ? program.sessions.find(s => s.id === sessionId) : null;
  if (!program || !session) return null;
  const level = me.level || "essentiel";
  const plan = E.todayFor(w, me.id, now, { sessionId });
  const can = E.canStartSession(w, me.id, now, sessionId);
  const today = E.todayFor(w, me.id, now);
  const running = !!(today && today.inProgress && today.log);
  const progItem = (/** @type {string} */ id) => findItem(program, id)?.item || null;
  const mins = sessionMinutes(session);
  // Les exercices sans la mobilité, dite à part (« 5 exercices + mobilité »), comme partout (NE-07).
  const nItems = E.exercisesWords(E.sessionCounts(session));
  const isToday = !!today && today.kind === "seance" && today.sessionId === sessionId;
  const footer = running
    ? html`<${Button} block icon="play" onClick=${() => nav.go(`${base}/seance/aujourdhui`)}>Reprendre ma séance<//>`
    : can.ok
      ? html`<${Button} block icon="play" onClick=${() => nav.go(isToday ? `${base}/seance/aujourdhui` : `${base}/seance/${encodeURIComponent(sessionId)}`)}>
          ${isToday ? "Commencer ma séance" : "Faire cette séance aujourd'hui"}<//>`
      : html`<${Button} block kind="secondary" onClick=${onClose}>Fermer<//>`;
  return html`<${Sheet} open=${true} onClose=${onClose} title=${session.name} footer=${footer}>
    <div class="stack" style="--gap:14px">
      <div class="sa-prev-meta">
        ${session.focus && html`<span class="badge"><span>${session.focus}</span></span>`}
        ${mins > 0 && html`<span class="badge"><${Icon} name="clock" /><span>${mins} min</span></span>`}
        ${nItems && html`<span class="badge"><${Icon} name="dumbbell" /><span>${nItems}</span></span>`}
      </div>
      ${aside || null}
      ${!can.ok && !running && html`<${Notice} tone="info" icon="info">${can.why}<//>`}
      ${running && html`<${Notice} tone="info" icon="play">Une séance est en cours : termine-la d'abord.<//>`}
      ${session.notes && html`<p class="small sub pre wrap-any sa-p">${session.notes}</p>`}
      ${plan && plan.blocks.length > 0
        ? html`<div class="stack" style="--gap:10px">${plan.blocks.map(b => html`<${PreBlock} key=${b.id} block=${b} level=${level} progItem=${progItem} cues=${true} />`)}</div>`
        : html`<p class="small muted">Rien à afficher pour cette séance.</p>`}
      ${level !== "essentiel" && html`<p class="xs muted">Charges proposées d'après tes dernières séances : tu peux toujours les ajuster pendant la séance.</p>`}
    </div>
  <//>`;
}

/**
 * Détail d'une séance passée.
 * `entry.sets` : séries de travail ; `entry.warm` : séries d'échauffement ou de mobilité, dites à part (NE-06).
 * @param {{ me: Client, w: World, entry: {date: string, log: SessionLog, name: string, sets: number, warm?: number, tonnage: number, prs: number, minutes?: number},
 *   mode: 'demo'|'solo', base: string, onClose: () => void }} p
 */
export function HistorySheet({ me, w, entry, mode, base, onClose }) {
  const nav = useNav();
  const level = me.level || "essentiel";
  const log = entry.log;
  const program = E.programOfLog(w, me.id, log);
  const tz = E.tzOf(me);
  const groups = groupSets(log.sets || []);
  const prs = countRecords(log.sets);
  // « 0 record » ne se dit pas quand il n'y a rien à comparer (toute première séance), ni en Essentiel, comme à la fin
  // de la séance (EN-17).
  const recTile = prs > 0 || (level !== "essentiel" && !firstLog(E.daysOf(w, me.id), entry.date, log));
  /** @param {string} itemId @param {string|undefined} exId */
  const nameOf = (itemId, exId) => {
    // Chaque série garde l'exercice réellement fait ; une série sans exercice date d'avant tout remplacement.
    const ex = exId ? getExercise(exId) : null;
    if (ex) return ex.name;
    const f = program ? findItem(program, itemId) : null;
    return f ? f.item.name : "Exercice";
  };
  const status = log.status === "faite" ? html`<${Status} tone="ok" label="Faite" />`
    : log.status === "en_cours" ? html`<${Status} tone="info" icon="circle-play" label="En cours" />`
      : html`<${Status} tone="neutral" icon="circle-pause" label="Arrêtée en route" />`;
  const footer = log.status === "en_cours"
    ? html`<${Button} block icon="play" onClick=${() => nav.go(`${base}/seance/aujourdhui`)}>Reprendre<//>`
    : html`<${Button} block kind="secondary" onClick=${onClose}>Fermer<//>`;
  return html`<${Sheet} open=${true} onClose=${onClose} title=${entry.name || "Séance"} footer=${footer}>
    <div class="stack" style="--gap:14px">
      <div class="small sub">${fmtLong(entry.date)}${typeof log.startedAt === "number" ? ` · ${fmtTime(log.startedAt, tz)}` : ""}</div>
      <div class="hstack wrap" style="--gap:6px">${status}${modeBadge(log.mode)}</div>
      <div class="sa-recap tnum" role="list">
        ${entry.minutes && html`<span role="listitem"><b>${fmtDuration(entry.minutes)}</b><small>durée</small></span>`}
        ${entry.sets > 0 || !entry.warm
          ? html`<span role="listitem"><b>${entry.sets}</b><small>${entry.sets > 1 ? "séries" : "série"}${entry.warm ? ` + ${E.warmWord(log)}` : ""}</small></span>`
          : html`<span role="listitem"><b>${cap(E.warmWord(log))}</b><small>${E.warmWord(log) === "mobilité" ? "faite" : "fait"}</small></span>`}
        ${recTile && html`<span role="listitem"><b>${prs}</b><small>${prs > 1 ? "records" : "record"}</small></span>`}
        ${level === "expert" && entry.tonnage > 0 && html`<span role="listitem"><b>${num(entry.tonnage, 0)}</b><small>kg soulevés</small></span>`}
      </div>
      ${typeof log.rpe === "number" && html`<div class="small"><span class="muted">Effort ressenti : </span><b>${rpeWord(log.rpe)}</b>${level === "expert" ? html` <span class="muted tnum">(${log.rpe}/10)</span>` : null}</div>`}
      ${log.note && html`<div class="sa-hist-note"><div class="xs muted">${mode === "demo" ? "Ton mot" : "Ta note"}</div><p class="pre wrap-any sa-p">${log.note}</p></div>`}
      ${groups.length
        ? html`<div class="list sa-hist">
            ${groups.map(g => html`<div class="sa-hist-ex" key=${g.key}>
              <div class="strong clamp2 wrap-any">${nameOf(g.itemId, g.exerciseId)}</div>
              <ol class="sa-hist-sets">
                ${g.sets.map((s, i) => html`<li key=${s.set} class="tnum">
                  <span class="muted">${i + 1}.</span> ${setText(s)}
                  ${level === "expert" && typeof s.rir === "number" ? html`<span class="muted"> · RIR ${s.rir}</span>` : s.feel ? html`<span class="muted"> · ${feelWord(s.feel).toLowerCase()}</span>` : null}
                  ${isRecord(s) && html`<span class="sa-pr sm"><${Icon} name="trophy" />Record</span>`}
                </li>`)}
              </ol>
            </div>`)}
          </div>`
        : html`<p class="small muted">Aucune série notée.</p>`}
      ${(log.subs || []).length > 0 && html`<div class="xs muted">${(log.subs || []).map(s => s.why).filter(Boolean).join(" ")}</div>`}
    </div>
  <//>`;
}

/**
 * Séries hors programme (dictées, ou notées hors séance) : le détail, et « Retirer » si c'est une erreur (annulable).
 * @param {{ me: Client, entry: ReturnType<typeof E.freeList>[number], onClose: () => void }} p
 */
export function FreeSheet({ me, entry, onClose }) {
  const toast = useToast();
  const e = entry.entry;
  const tz = E.tzOf(me);
  const remove = () => {
    const at = Date.now();
    const token = store.update("Série retirée", x => E.removeFreeSet(x, { clientId: me.id, date: entry.date, freeId: e.id }, at));
    if (!token) { toast("Impossible de retirer ces séries.", { tone: "danger" }); return; }
    haptic("ok");
    onClose();
    toast(`Retiré : ${entry.name}.`, { icon: "trash-2", undo: () => store.revert(token) });
  };
  return html`<${Sheet} open=${true} onClose=${onClose} title=${entry.name}
    footer=${html`<${Button} kind="danger-soft" icon="trash-2" onClick=${remove}>Retirer<//><${Button} kind="secondary" onClick=${onClose}>Fermer<//>`}>
    <div class="stack" style="--gap:14px">
      <div class="small sub">${fmtLong(entry.date)}${entry.at ? ` · ${fmtTime(entry.at, tz)}` : ""}</div>
      <div class="hstack wrap" style="--gap:6px"><${Status} tone="neutral" icon="dumbbell" label="Hors programme" /></div>
      <ol class="sa-hist-sets">
        ${e.sets.map((x, i) => html`<li key=${i} class="tnum"><span class="muted">${i + 1}.</span> ${setText(x)}</li>`)}
      </ol>
      <p class="xs muted">${e.exerciseId ? "Elles comptent dans tes courbes de progrès, pas dans ton programme." : "Elles restent dans ton historique, hors programme."}</p>
    </div>
  <//>`;
}

/**
 * Toute première séance notée de l'élève (aucune série notée avant, ce jour-là ou un jour d'avant) : rien à comparer.
 * @param {Record<string, import("../../lib/types.js").Day>} days @param {string} date @param {SessionLog} log
 */
export function firstLog(days, date, log) {
  const at = typeof log.startedAt === "number" ? log.startedAt : Infinity;
  for (const [k, d] of Object.entries(days || {})) {
    if (k > date || !d || !Array.isArray(d.sessions)) continue;
    for (const l of d.sessions) {
      if (!l || l === log || l.id === log.id || !Array.isArray(l.sets) || !l.sets.length) continue;
      if (k < date || (typeof l.startedAt === "number" && l.startedAt < at)) return false;
    }
  }
  return true;
}

/**
 * Séries regroupées par exercice, dans l'ordre où elles ont été faites. Un exercice remplacé en cours de séance
 * garde son propre groupe (même ligne du programme, autre exercice) : jamais de charges mélangées.
 * @param {SetLog[]} sets
 */
export function groupSets(sets) {
  /** @type {{key: string, itemId: string, exerciseId?: string, sets: SetLog[]}[]} */
  const out = [];
  for (const s of sets) {
    if (!s) continue;
    const key = `${s.itemId}:${s.exerciseId || ""}`;
    let g = out.find(x => x.key === key);
    if (!g) { g = { key, itemId: s.itemId, sets: [] }; if (s.exerciseId) g.exerciseId = s.exerciseId; out.push(g); }
    g.sets.push(s);
  }
  for (const g of out) g.sets.sort((a, b) => a.set - b.set);
  return out;
}
