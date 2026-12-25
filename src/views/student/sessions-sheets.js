// @ts-check
/* Séances : feuilles d'aperçu d'une séance du programme (avec les charges préparées par le moteur), détail d'une
   séance passée (séries par exercice, records, ressenti, note), qui se corrige pendant sept jours (VE-12), et détail d'une
   série hors programme. */
import { html, useEffect, useRef, useState } from "../../lib/html.js";
import { scrollInto } from "../../lib/scroll.js";
import { useNav } from "../../lib/nav.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { useToast } from "../../ui/screen.js";
import { cap, joinFr, num, plural } from "../../lib/format.js";
import { fmtLong, fmtTime, fmtDuration } from "../../lib/dates.js";
import * as E from "../../engine/index.js";
import { findItem } from "../../domain/program.js";
import { getExercise } from "../../domain/exercises.js";
import { Button, Notice, Status } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { Icon } from "../../ui/icons.js";
import { linked } from "../../ui/linked.js";
import { PreBlock, modeBadge } from "./session.js";
import { setText, rpeWord, feelWord, isRecord, countRecords, sessionNotes } from "./session-plan.js";
import { EditSetSheet } from "./session-sheets.js";

/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").SessionLog} SessionLog */
/** @typedef {import("../../lib/types.js").SetLog} SetLog */

/**
 * Aperçu d'une séance du programme, telle qu'elle serait faite aujourd'hui (charges préremplies par le moteur).
 * `aside` : sous l'en-tête (« Pas possible jeudi ? » pour une séance prévue un jour précis). `onLate` : elle est déjà faite
 * aujourd'hui, sans l'app : la noter d'un coup (VE-12).
 * @param {{ base: string, me: Client, w: World, sessionId: string, now: number, onClose: () => void, aside?: any, onLate?: (() => void)|null }} p
 */
export function SessionPreviewSheet({ base, me, w, sessionId, now, onClose, aside, onLate = null }) {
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
  const mins = (plan && plan.minutes) || E.usualMinutes(w, me.id, sessionId, now);
  // Les exercices qu'on y verra, sans la mobilité, dite à part (« 5 exercices + mobilité »), comme partout (NE-07).
  const nItems = plan && plan.blocks.length ? E.planWords(plan) : E.exercisesWords(E.sessionCounts(session)), soft = !!plan && plan.mode === "legere";
  const isToday = !!today && today.kind === "seance" && today.sessionId === sessionId, notes = sessionNotes(session, plan);
  const footer = running
    ? html`<${Button} block icon="play" onClick=${() => nav.go(`${base}/seance/aujourdhui`)}>Reprendre ma séance<//>`
    : can.ok
      ? html`<${Button} block icon="play" onClick=${() => nav.go(isToday ? `${base}/seance/aujourdhui` : `${base}/seance/${encodeURIComponent(sessionId)}`)}>
          ${isToday ? "Commencer ma séance" : "Faire cette séance aujourd'hui"}<//>`
      : html`<${Button} block kind="secondary" onClick=${onClose}>Fermer<//>`;
  return html`<${Sheet} open=${true} onClose=${onClose} title=${session.name} footer=${footer}>
    <div class="stack" style="--gap:14px">
      <div class="sa-prev-meta">
        ${session.focus && !soft && html`<span class="badge"><span>${session.focus}</span></span>`}
        ${mins > 0 && html`<span class="badge"><${Icon} name="clock" /><span>${mins} min</span></span>`}
        ${nItems && html`<span class="badge"><${Icon} name="dumbbell" /><span>${nItems}</span></span>`}
      </div>
      ${aside || null}
      ${plan && plan.mode !== "normale" && plan.blocks.length > 0 && html`<div class="stack" style="--gap:6px"><div>${modeBadge(plan.mode, plan.modeBy)}</div><p class="small sub sa-p">${plan.modeWhy}</p></div>`}
      ${!can.ok && !running && html`<${Notice} tone="info" icon="info">${can.why}<//>`}
      ${running && html`<${Notice} tone="info" icon="play">Une séance est en cours : termine-la d'abord.<//>`}
      ${notes && html`<p class="small sub pre wrap-any sa-p">${linked(notes)}</p>`}
      ${plan && plan.blocks.length > 0
        ? html`<div class="stack" style="--gap:10px">${plan.blocks.map(b => html`<${PreBlock} key=${b.id} block=${b} level=${level} progItem=${progItem} cues=${true} />`)}</div>`
        : html`<p class="small muted">Rien à afficher pour cette séance.</p>`}
      ${level !== "essentiel" && html`<p class="xs muted">Charges proposées d'après tes dernières séances : tu peux toujours les ajuster pendant la séance.</p>`}
      ${onLate && !running && E.pastSessions(w, me.id, E.todayOf(me, now), now).ok && html`<div><button type="button" class="sa-link sh-quiet" onClick=${onLate}><${Icon} name="check" size=${16} />Déjà faite aujourd'hui, sans l'app ? La noter</button></div>`}
    </div>
  <//>`;
}

/**
 * Détail d'une séance passée. Pendant sept jours, elle se corrige : une série touchée s'ouvre, une série ou un exercice
 * oublié s'ajoute (`onComplete`), une séance notée après coup par erreur se retire (VE-12). Restée ouverte : « Pas
 * terminée », à compléter ou à garder telle quelle ; « Reprendre » seulement pour la séance vraiment en cours.
 * `entry.sets` : séries de travail ; `entry.warm` : séries d'échauffement ou de mobilité, dites à part (NE-06).
 * `onDay` : le reste de ce jour-là (pesée, repas, forme).
 * @param {{ me: Client, w: World, entry: {date: string, log: SessionLog, name: string, sets: number, warm?: number, tonnage: number, prs: number, minutes?: number},
 *   mode: 'demo'|'suivi'|'solo', base: string, now: number, onClose: () => void, onComplete?: () => void, onDay?: (() => void)|null }} p
 */
export function HistorySheet({ me, w, entry, mode, base, now, onClose, onComplete, onDay = null }) {
  const nav = useNav();
  const toast = useToast();
  const [edit, setEdit] = useState(/** @type {SetLog|null} */ (null));
  // Un poids corrigé, le même faux poids sur d'autres séries : les corriger d'un geste.
  const [again, setAgain] = useState(/** @type {{ itemId: string, exerciseId?: string, from: number, to: number }|null} */ (null));
  const level = me.level || "essentiel";
  const log = entry.log;
  const program = E.programOfLog(w, me.id, log);
  const going = E.sessionInProgress(w, me.id, now), live = !!going && going.log.id === log.id;
  const fix = E.fixableLog(w, me.id, entry.date, log.id, now);
  // Commencée avec l'app et complétable : jamais une séance arrêtée pour un signe grave ou une douleur.
  const canAdd = !!fix && !!onComplete && E.pastSessions(w, me.id, entry.date, now, log.id).ok;
  const stale = log.status === "en_cours" && !live;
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
    : live ? html`<${Status} tone="info" icon="circle-play" label="En cours" />`
      : html`<${Status} tone="neutral" icon="circle-pause" label=${stale ? "Pas terminée" : "Arrêtée en route"} />`;
  /** Exercices de la séance sans aucune série notée (retirés ce jour-là : ils n'y étaient pas). */
  const session = program ? program.sessions.find(s => s && s.id === log.sessionId) : null;
  const gone = new Set((log.subs || []).filter(s => s && !s.to).map(s => s.itemId));
  const kept = !log.express && log.mode !== "legere";
  const missing = canAdd && kept && session ? session.blocks.filter(b => b && !E.isWarmBlock(b.type)).flatMap(b => b.items || []).filter(it => it && !gone.has(it.id) && !groups.some(g => g.itemId === it.id)) : [];
  const ref = { clientId: me.id, date: entry.date, logId: log.id };
  /** @param {string} label @param {(x: World, at: number) => World} fn @param {string} said */
  const write = (label, fn, said) => {
    const at = Date.now();
    const token = store.update(label, x => fn(x, at));
    if (!token) { toast("Rien n'a changé. Vérifie les chiffres, puis réessaie.", { tone: "info" }); return false; }
    haptic("ok");
    toast(said, { icon: "check", undo: () => store.revert(token) });
    return true;
  };
  /** @param {SetLog} s @param {any} patch */
  const save = (s, patch) => {
    const next = { ...s, ...patch };
    if (!write("Série corrigée", (x, at) => E.fixPastSet(x, { ...ref, itemId: s.itemId, set: s.set, patch }, at), `Corrigé : ${setText(next)}.`)) return;
    setEdit(null);
    const same = typeof patch.kg === "number" && typeof s.kg === "number" && (log.sets || []).some(o => o !== s && o.itemId === s.itemId && o.exerciseId === s.exerciseId && o.kg === s.kg);
    setAgain(same ? { itemId: s.itemId, ...(s.exerciseId ? { exerciseId: s.exerciseId } : {}), from: /** @type {number} */ (s.kg), to: patch.kg } : null);
  };
  /** @param {SetLog} s */
  const drop = s => { if (write("Série supprimée", (x, at) => E.fixPastSet(x, { ...ref, itemId: s.itemId, set: s.set, patch: null }, at), "Série supprimée.")) { setEdit(null); setAgain(null); } };
  /** @param {{ itemId: string, exerciseId?: string, sets: SetLog[] }} g */
  const addSet = g => {
    const { reps, kg, sec, m } = g.sets[g.sets.length - 1];
    const v = { ...(typeof reps === "number" ? { reps } : {}), ...(typeof kg === "number" ? { kg } : {}), ...(typeof sec === "number" ? { sec } : {}), ...(typeof m === "number" ? { m } : {}) };
    write("Série ajoutée", (x, at) => E.addPastSet(x, { ...ref, itemId: g.itemId, ...(g.exerciseId ? { exerciseId: g.exerciseId } : {}), ...v }, at), `Série ajoutée : ${setText(v)}. Touche-la pour la corriger.`);
  };
  const others = again ? (log.sets || []).filter(s => s.itemId === again.itemId && s.exerciseId === again.exerciseId && s.kg === again.from) : [];
  const fixAll = () => {
    if (!again) return;
    if (write("Séries corrigées", (x, at) => others.reduce((n, s) => E.fixPastSet(n, { ...ref, itemId: s.itemId, set: s.set, patch: { kg: again.to } }, at), x), `Corrigé : ${plural(others.length, "série")} à ${num(again.to, 2)} kg.`)) setAgain(null);
  };
  const keep = () => { if (write("Séance gardée", (x, at) => E.abandonSession(x, { clientId: me.id, logId: log.id }, at), groups.length ? "C'est gardé : ce que tu as fait compte." : "Séance annulée : elle ne compte pas.")) onClose(); };
  // Notée au mauvais jour (celle d'hier, faite « en direct » ce matin) : elle garde tout et va à son vrai jour.
  const today = E.todayOf(me, now), otherDays = fix ? E.moveLogDays(w, me.id, entry.date, log.id, now) : [];
  const [moving, setMoving] = useState(false), askRef = useRef(/** @type {HTMLElement|null} */ (null));
  useEffect(() => { if (moving) scrollInto(askRef.current, "center"); }, [moving]);
  /** @param {string} to */
  const moveTo = to => { if (write("Séance changée de jour", (x, at) => E.movePastSession(x, { ...ref, to }, at), `${entry.name || "Séance"} : notée ${E.dayWord(to, today)}.`)) setMoving(false); };
  const remove = () => { if (write("Séance retirée", (x, at) => E.dropPastSession(x, ref, at), `${entry.name || "Séance"} retirée.`)) onClose(); };
  if (edit) {
    return html`<${EditSetSheet} onClose=${() => setEdit(null)} s=${edit} item=${/** @type {any} */ ({ name: nameOf(edit.itemId, edit.exerciseId), exerciseId: edit.exerciseId })} level=${level}
      title=${`${nameOf(edit.itemId, edit.exerciseId)} · série ${edit.set}`} onSave=${(/** @type {any} */ patch) => save(edit, patch)} onDelete=${() => drop(edit)} />`;
  }
  const footer = live
    ? html`<${Button} block icon="play" onClick=${() => nav.go(`${base}/seance/aujourdhui`)}>Reprendre<//>`
    : stale && fix
      ? html`<${Button} kind="secondary" onClick=${keep}>${groups.length ? "Garder ce que j'ai fait" : "Annuler cette séance"}<//>${canAdd && html`<${Button} icon="check" onClick=${onComplete}>${groups.length ? "La compléter" : "Je l'ai faite"}<//>`}`
      : html`<${Button} block kind="secondary" onClick=${onClose}>Fermer<//>`;
  // L'heure : celle d'alors (en voyage, le fuseau a pu changer) ; notée après coup, ou par le coach, elle n'est pas connue (V5C-06).
  const by = E.notedBy(w, log), blank = !!by && !groups.length; // notée sans les chiffres : ni « 0 série », ni « 0 record »
  const when = by ? ` · ${by}` : typeof log.startedAt === "number" ? ` · ${fmtTime(log.startedAt, E.tzAt(me, log.startedAt))}` : "";
  return html`<${Sheet} open=${true} onClose=${onClose} title=${entry.name || "Séance"} footer=${footer}>
    <div class="stack" style="--gap:14px">
      <div class="small sub">${fmtLong(entry.date)}${when}</div>
      <div class="hstack wrap" style="--gap:6px">${status}${log.short && html`<${Status} tone="info" icon="timer" label="Version courte" />`}${modeBadge(log.mode, E.loggedForCycle(me, (E.daysOf(w, me.id) || {})[entry.date], log) ? "cycle" : undefined)}</div>
      ${!blank && html`<div class="sa-recap tnum" role="list">
        ${entry.minutes && html`<span role="listitem"><b>${fmtDuration(entry.minutes)}</b><small>durée</small></span>`}
        ${entry.sets > 0 || !entry.warm
          ? html`<span role="listitem"><b>${entry.sets}</b><small>${entry.sets > 1 ? "séries" : "série"}${entry.warm ? ` + ${E.warmWord(log)}` : ""}</small></span>`
          : html`<span role="listitem"><b>${cap(E.warmWord(log))}</b><small>${E.warmWord(log) === "mobilité" ? "faite" : "fait"}</small></span>`}
        ${recTile && html`<span role="listitem"><b>${prs}</b><small>${prs > 1 ? "records" : "record"}</small></span>`}
        ${level === "expert" && entry.tonnage > 0 && html`<span role="listitem"><b>${num(entry.tonnage, 0)}</b><small>kg soulevés</small></span>`}
      </div>`}
      ${typeof log.rpe === "number" && html`<div class="small"><span class="muted">Effort ressenti : </span><b>${rpeWord(log.rpe)}</b>${level === "expert" ? html` <span class="muted tnum">(${log.rpe}/10)</span>` : null}</div>`}
      ${log.note && html`<div class="sa-hist-note"><div class="xs muted">${mode !== "solo" ? "Ton mot" : "Ta note"}</div><p class="pre wrap-any sa-p">${log.note}</p></div>`}
      ${fix && groups.length > 0 && html`<p class="small sub sa-p">Une erreur ? Touche une série pour la corriger.</p>`}
      ${groups.length
        ? html`<div class="list sa-hist">
            ${groups.map(g => html`<div class="sa-hist-ex" key=${g.key}>
              <div class="strong wrap-any">${nameOf(g.itemId, g.exerciseId)}</div>
              <ol class="sa-hist-sets">
                ${g.sets.map((s, i) => {
                  const body = html`<span class="muted">${i + 1}.</span> <span>${setText(s)}</span>
                  ${level === "expert" && typeof s.rir === "number" ? html`<span class="muted"> · RIR ${s.rir}</span>` : s.feel ? html`<span class="muted"> · ${feelWord(s.feel).toLowerCase()}</span>` : null}
                  ${isRecord(s) && html`<span class="sa-pr sm"><${Icon} name="trophy" />Record</span>`}`;
                  return html`<li key=${s.set} class="tnum">${fix
                    ? html`<button type="button" class="sh-set" aria-label=${`Série ${i + 1} : ${setText(s)}${isRecord(s) ? ", record" : ""}. Corriger`} onClick=${() => { haptic("tick"); setEdit(s); }}>${body}<${Icon} name="pencil" class="sh-set-ico" /></button>`
                    : body}</li>`;
                })}
              </ol>
              ${again && again.itemId === g.itemId && again.exerciseId === g.exerciseId && others.length > 0 && html`<div class="mt8"><${Button} kind="secondary" size="s" icon="check" onClick=${fixAll}>
                ${others.length > 1 ? `Les ${others.length} autres séries à ${num(again.from, 2)} kg aussi` : `L'autre série à ${num(again.from, 2)} kg aussi`}<//></div>`}
              ${fix && html`<button type="button" class="sa-link sh-quiet sh-addset" onClick=${() => addSet(g)}><${Icon} name="plus" size=${16} />Ajouter une série</button>`}
            </div>`)}
          </div>`
        : html`<p class="small muted">${blank ? "Notée sans les chiffres." : "Aucune série notée."}</p>`}
      ${canAdd && !groups.length && !stale && html`<div><${Button} kind="secondary" size="s" icon="plus" onClick=${onComplete}>Ajouter les chiffres<//></div>`}
      ${missing.length > 0 && groups.length > 0 && !stale && html`<div class="sh-missing">
        <p class="small sub sa-p">Pas noté : ${joinFr(missing.slice(0, 4).map(it => it.name || "Exercice"))}${missing.length > 4 ? "…" : ""}.</p>
        <${Button} kind="secondary" size="s" icon="plus" onClick=${onComplete}>Je l'ai fait aussi<//>
      </div>`}
      ${log.by === "coach" && !blank && entry.date >= E.backFrom(me, now) && html`<p class="small muted sa-p">Un chiffre faux ? Dis-le à ${E.coachWord(w)}.</p>`}
      ${moving && otherDays.length > 0 && html`<div class="card pad stack" style="--gap:10px" role="group" aria-labelledby="sh-move-h" ref=${askRef}>
        <div class="strong" id="sh-move-h">C'était quel jour ?</div>
        <div class="hstack wrap" style="--gap:8px">${otherDays.map(k => html`<${Button} key=${k} kind="secondary" size="s" onClick=${() => moveTo(k)}>${cap(E.dayWord(k, today))}<//>`)}</div>
        <p class="xs muted sa-p">Tes séries, ton ressenti et ton mot restent. Ta semaine et tes prochaines charges suivent.</p>
      </div>`}
      ${(onDay || (fix && (log.late || otherDays.length > 0))) && html`<div class="sh-entry">
        ${otherDays.length > 0 && !moving && html`<button type="button" class="sa-link sh-quiet" onClick=${() => { haptic("tick"); setMoving(true); }}><${Icon} name="calendar" size=${16} />Ce n'était pas ce jour-là</button>`}
        ${onDay && html`<button type="button" class="sa-link sh-quiet" onClick=${onDay}><${Icon} name="pencil" size=${16} />Le reste de ce jour-là (forme, pesée…)</button>`}
        ${fix && log.late && html`<button type="button" class="sa-link sh-quiet" onClick=${remove}><${Icon} name="trash-2" size=${16} />Retirer cette séance</button>`}
      </div>`}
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
    for (const l of E.visitsOf(d)) {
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
