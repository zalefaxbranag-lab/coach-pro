// @ts-check
/* Séance guidée : blocs minutés et listes. EMOM (minute par minute), AMRAP (le plus de tours possible),
   intervalles (effort / récupération enchaînés), mobilité (liste à cocher, minuteur facultatif).
   Les horloges partent d'un instant enregistré (état local de l'appareil) : elles survivent à une mise en veille
   ou à un rechargement. Chaque effort fait devient une série notée dans le monde. */
import { html, useEffect, useRef, useState } from "../../lib/html.js";
import { haptic } from "../../lib/haptics.js";
import { plural } from "../../lib/format.js";
import { fmtSec, fmtDist, blockLabel } from "../../domain/program.js";
import { getExercise, onKnees } from "../../domain/exercises.js";
import { plainOf } from "../../domain/beginner.js";
import { deEx } from "../../engine/index.js";
import { Button } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import {
  emomClock, amrapClock, amrapRounds, amrapSet, amrapExtra, ivIdle, ivGo, ivAdvance, ivFinishEffort, ivTogglePause, ivClock,
  plannedValues, prescText, setText, clock, blockDoneTitle, KNEE_PAD,
} from "./session-plan.js";
import { NumField, SubPill, StepDone } from "./session-ui.js";

/** @typedef {import("./session-run.js").StepProps} StepProps */
/** @typedef {import("../../engine/session.js").PlanItem} PlanItem */

const cx = (/** @type {any[]} */ ...a) => a.filter(Boolean).join(" ");

/** Grand compteur rond (anneau de progression + temps). @param {{ value: string, ratio: number, label: string, tone?: string, sub?: string }} p */
function BigClock({ value, ratio, label, tone, sub }) {
  const r = 92, c = 2 * Math.PI * r;
  return html`<div class=${cx("sa-clock", tone)} role="timer" aria-label=${`${label} : ${value}`}>
    <svg viewBox="0 0 200 200" aria-hidden="true">
      <circle cx="100" cy="100" r=${r} class="trk" />
      <circle cx="100" cy="100" r=${r} class="val" stroke-dasharray=${c} stroke-dashoffset=${c * (1 - Math.max(0, Math.min(1, ratio)))} />
    </svg>
    <div class="sa-clock-in"><span class="sa-clock-k">${label}</span><span class="sa-clock-v tnum">${value}</span>${sub && html`<span class="sa-clock-s small">${sub}</span>`}</div>
  </div>`;
}

/**
 * Liste des exercices d'un bloc (aperçu). Avec `onHowTo`, chaque ligne a son « Comment faire ? » (fiche, et démo vidéo
 * du coach s'il y en a une).
 * @param {{ items: PlanItem[], progItem: StepProps["progItem"], what?: (it: PlanItem, i: number) => string,
 *   onHowTo?: StepProps["onHowTo"], video?: StepProps["video"] }} p
 */
function BlockItems({ items, progItem, what, onHowTo, video }) {
  return html`<div class="list sa-blist">
    ${items.map((it, i) => html`<div class="row" key=${it.itemId}>
      <span class="sa-letter" aria-hidden="true">${String.fromCharCode(65 + i)}</span>
      <span class="grow stack" style="--gap:2px"><span class="title wrap-any">${it.name}</span>
        <span class="subline tnum">${what ? what(it, i) : prescText(it, progItem(it.itemId))}</span></span>
      ${it.sub && html`<${Icon} name="repeat" size=${16} class="muted" />`}
      ${onHowTo && (it.exerciseId || (video && video(it))) && html`<button type="button" class="sa-help" aria-label=${`Comment faire : ${it.name}`} onClick=${() => onHowTo(it)}><${Icon} name="circle-help" /></button>`}
    </div>`)}
  </div>`;
}

/**
 * Lien « Comment faire ? » sous le nom d'un exercice (bloc minuté, mobilité) : la fiche, et la démo vidéo du coach s'il y
 * en a une (même pour un exercice hors bibliothèque).
 * @param {{ item: PlanItem, onHowTo: StepProps["onHowTo"], small?: boolean, video?: StepProps["video"] }} p
 */
function HowToLink({ item, onHowTo, small, video }) {
  if (!item.exerciseId && !(video && video(item))) return null;
  return html`<button type="button" class=${cx("sa-link sa-howto-link", small && "small")} onClick=${() => onHowTo(item)}
      aria-label=${`Comment faire : ${item.name}`}><${Icon} name="circle-help" size=${small ? 15 : 17} />Comment faire ?</button>`;
}

/** @param {StepProps} p */
function blockState(p) {
  const st = p.run.blocks[p.step.block.id];
  return st && typeof st === "object" ? st : null;
}
/** @param {StepProps} p @param {any} st */
function saveBlock(p, st) {
  p.setRun(r => ({ ...r, blocks: { ...r.blocks, [p.step.block.id]: st } }));
}

/* ================= EMOM ================= */

/** @param {StepProps} p */
export function StepEmom(p) {
  const { step, level, now, logOne, logMany, close, next, goNext, progItem, setAnnounce, run } = p;
  const b = step.block;
  const items = step.items;
  const minutes = Math.max(1, Math.round(b.minutes || 10));
  const st = blockState(p);
  const started = !!st && typeof st.start === "number";
  const clk = started ? emomClock(minutes, items.length, st.start, now) : null;
  const marks = started && Array.isArray(st.marks) ? /** @type {number[]} */ (st.marks) : [];
  const remaining = items.reduce((t, it) => t + Math.max(0, it.sets.length - it.done), 0);
  const finished = run.closed.includes(step.key) || remaining === 0;
  const lastMinute = useRef(-1);
  useEffect(() => {
    if (!clk || clk.over || clk.minute === lastMinute.current) return;
    const first = lastMinute.current === -1;
    lastMinute.current = clk.minute;
    if (!first) haptic("tick");
    setAnnounce(`Minute ${clk.minute + 1} sur ${minutes} : ${items[clk.itemIdx].name}.`);
  }, [clk && clk.minute, clk && clk.over]);
  const logRest = () => {
    const sets = items.flatMap(it => Array.from({ length: Math.max(0, it.sets.length - it.done) }, (_, k) => ({ itemId: it.itemId, ...plannedValues(it, it.done + k) })));
    if (sets.length && logMany(sets, "Minutes notées")) { close(); }
    else if (!sets.length) close();
  };
  /** Minutes écoulées jusqu'à `upTo` et pas cochées : une série prévue par minute, dans l'ordre des exercices. @param {number} upTo */
  const missedUpTo = upTo => {
    /** @type {Map<string, number>} */
    const extra = new Map();
    const sets = [];
    for (let m = 0; m < upTo; m++) {
      if (marks.includes(m)) continue;
      const x = items[m % items.length];
      const k = extra.get(x.itemId) || 0;
      if (x.done + k >= x.sets.length) continue;
      sets.push({ itemId: x.itemId, ...plannedValues(x, x.done + k) });
      extra.set(x.itemId, k + 1);
    }
    return sets;
  };
  // « Chaque minute · 10 min » (« EMOM 10 min » en Expert) : le nom du bloc suit le niveau de l'élève.
  const head = html`<div class="eyebrow">${blockLabel("emom", level, minutes)}</div>`;
  if (finished) {
    return html`<div class="sa-step">${head}<h2 class="h1 sa-ex-name">${blockDoneTitle("emom", level, "fait")}</h2>
      <${BlockItems} items=${items} progItem=${progItem} what=${it => `${it.done} sur ${it.sets.length} ${it.sets.length > 1 ? "minutes" : "minute"}`} />
      <${StepDone} level=${level} next=${next} goNext=${goNext} text=${`${plural(items.reduce((t, it) => t + it.done, 0), "minute notée", "minutes notées")}.`} /></div>`;
  }
  if (!started || !clk) {
    return html`<div class="sa-step">${head}
      <h2 class="h1 sa-ex-name">Une minute, un exercice</h2>
      <p class="sub">Au début de chaque minute, fais l'exercice indiqué, puis repose-toi jusqu'à la minute suivante.${items.length > 1 ? " Les exercices alternent." : ""}</p>
      <${BlockItems} items=${items} progItem=${progItem} onHowTo=${p.onHowTo} video=${p.video} what=${(it, i) => `${prescText(it, progItem(it.itemId))}${items.length > 1 ? ` · minutes ${i + 1}, ${i + 1 + items.length}…` : ""}`} />
      <${Button} size="l" block icon="play" class="mt16" onClick=${() => { haptic("ok"); saveBlock(p, { start: Date.now(), marks: [] }); }}>Lancer le chrono (${minutes} min)<//>
      <${Button} kind="ghost" block icon="check" class="mt8" onClick=${logRest}>Je l'ai fait sans chrono : tout noter<//>
    </div>`;
  }
  if (clk.over) {
    // Arrêté avant la fin : on ne propose que les minutes réellement écoulées.
    const stopped = typeof st.stopped === "number" && st.stopped < minutes ? /** @type {number} */ (st.stopped) : null;
    const missed = stopped !== null ? missedUpTo(stopped) : [];
    const left = stopped !== null ? missed.length : remaining;
    const noteMissed = () => {
      if (stopped === null) { logRest(); return; }
      if (missed.length && !logMany(missed, "Minutes notées")) return;
      close();
    };
    return html`<div class="sa-step">${head}
      <h2 class="h1 sa-ex-name">${stopped !== null ? "Chrono arrêté" : "Chrono terminé"}</h2>
      <p class="sub">${marks.length ? `${plural(marks.length, "minute notée", "minutes notées")} sur ${stopped !== null ? stopped : minutes}.` : "Aucune minute notée pendant le chrono."}${left ? (marks.length ? " Tu en as fait d'autres sans toucher l'écran ? Un geste suffit." : " Si tu as bougé sans toucher l'écran, un geste suffit pour le noter.") : ""}</p>
      <div class="stack mt16" style="--gap:8px">
        ${left > 0 && html`<${Button} size="l" block icon="check" onClick=${noteMissed}>Noter ${plural(left, "minute faite", "minutes faites")}<//>`}
        <${Button} kind=${left ? "secondary" : "primary"} size="l" block onClick=${() => { close(); goNext(); }}>${left ? "Non, passer à la suite" : "Continuer"}<//>
      </div>
    </div>`;
  }
  const it = items[clk.itemIdx];
  const doneHere = marks.includes(clk.minute);
  const nextIt = items[(clk.itemIdx + 1) % items.length];
  const occurrence = Math.floor(clk.minute / items.length);
  return html`<div class="sa-step">${head}
    <div class="sa-clockwrap">
      <${BigClock} value=${clock(clk.left)} ratio=${clk.left / 60} label=${`Minute ${clk.minute + 1} sur ${minutes}`} tone=${doneHere ? "ok" : ""}
        sub=${doneHere ? "Repos jusqu'à la minute suivante" : ""} />
    </div>
    <div class="card pad sa-now">
      <div class="eyebrow">Maintenant</div>
      <div class="h2 wrap-any">${it.name}</div>
      ${it.sub && html`<${SubPill} why=${it.sub.why} />`}
      <div class="sa-target-v tnum mt4">${setText(plannedValues(it, Math.min(occurrence, it.sets.length - 1)))}</div>
      <div class="mt8"><${HowToLink} item=${it} onHowTo=${p.onHowTo} video=${p.video} small /></div>
      <${Button} size="l" block icon="check" class="mt12" disabled=${doneHere}
        onClick=${() => { if (logOne(it, plannedValues(it, it.done))) saveBlock(p, { ...st, marks: [...marks, clk.minute] }); }}>${doneHere ? "Fait pour cette minute" : "Fait"}<//>
    </div>
    ${clk.minute + 1 < minutes && html`<p class="small muted mt8">Minute suivante : ${nextIt.name}</p>`}
    <${Button} kind="ghost" block icon="flag" class="mt8" onClick=${() => saveBlock(p, { ...st, start: Date.now() - minutes * 60000 - 1000, stopped: clk.minute + 1 })}>Arrêter le chrono<//>
  </div>`;
}

/* ================= AMRAP ================= */

/** @param {StepProps} p */
export function StepAmrap(p) {
  const { step, level, now, logMany, close, next, goNext, progItem, run, setAnnounce } = p;
  const b = step.block;
  const items = step.items;
  const minutes = Math.max(1, Math.round(b.minutes || 10));
  const st = blockState(p);
  const started = !!st && typeof st.start === "number";
  const clk = started ? amrapClock(minutes, st.start, now) : null;
  const ended = !!st && (st.ended || (clk && clk.over));
  const rounds = amrapRounds(items);
  const finished = run.closed.includes(step.key);
  const [roundsIn, setRoundsIn] = useState(/** @type {number|null} */ (null));
  const [extra, setExtra] = useState(0);
  const warned = useRef(false);
  useEffect(() => {
    if (clk && clk.over && !warned.current && !st.ended) { warned.current = true; haptic("success"); setAnnounce("Temps écoulé. Note ton dernier tour."); }
  }, [clk && clk.over]);
  // « Max de tours · 12 min » (« AMRAP 12 min » en Expert).
  const head = html`<div class="eyebrow">${blockLabel("amrap", level, minutes)}</div>`;
  const oneRound = () => logMany(items.map(it => amrapSet(it, progItem(it.itemId))), "Tour noté");
  if (finished) {
    return html`<div class="sa-step">${head}<h2 class="h1 sa-ex-name">${rounds || items.some(it => it.done) ? blockDoneTitle("amrap", level, "fait") : "Bloc passé"}</h2>
      <${StepDone} level=${level} next=${next} goNext=${goNext} text=${rounds ? `${plural(rounds, "tour complet", "tours complets")}.` : items.some(it => it.done) ? "Quelques répétitions notées." : "Aucun tour noté."} /></div>`;
  }
  if (!started && !(st && st.ended)) {
    return html`<div class="sa-step">${head}
      <h2 class="h1 sa-ex-name">Le plus de tours possible</h2>
      <p class="sub">Enchaîne ces exercices en boucle pendant ${minutes} min, à ton rythme. Touche « +1 tour » à chaque tour fini.</p>
      <${BlockItems} items=${items} progItem=${progItem} onHowTo=${p.onHowTo} video=${p.video} />
      <${Button} size="l" block icon="play" class="mt16" onClick=${() => { haptic("ok"); saveBlock(p, { start: Date.now() }); }}>Lancer le chrono (${minutes} min)<//>
      <${Button} kind="ghost" block icon="pencil" class="mt8" onClick=${() => saveBlock(p, { ended: true })}>Je l'ai fait sans chrono : noter mes tours<//>
    </div>`;
  }
  if (ended) {
    const want = roundsIn ?? rounds;
    // Moins de tours que ceux notés avec « +1 tour » (un appui de trop) : les tours en trop sont retirés.
    const drop = want < rounds ? amrapDrop(p.log, items, want) : [];
    // Aucun tour ni répétition : rien à enregistrer, on le dit au lieu de passer en silence.
    const nothing = want === 0 && extra === 0;
    const save = () => {
      const sets = [];
      for (let r = rounds; r < want; r++) for (const it of items) sets.push(amrapSet(it, progItem(it.itemId)));
      sets.push(...amrapExtra(items, items.map(it => progItem(it.itemId)).filter(Boolean), extra));
      if (drop.length && !p.dropSets(drop, "Tours corrigés")) return;
      if (sets.length && !logMany(sets, "Tours notés")) return;
      close();
      goNext();
    };
    return html`<div class="sa-step">${head}
      <h2 class="h1 sa-ex-name">${clk && clk.over ? "Temps écoulé" : level === "expert" ? "Ton AMRAP" : "Tes tours"}</h2>
      <p class="sub">Vérifie tes tours, puis ajoute les répétitions du dernier tour pas fini.</p>
      <div class="stack mt16" style="--gap:14px">
        <div class="sa-field"><span class="sa-field-k">Tours complets</span>
          <${NumField} value=${want} onChange=${(/** @type {number} */ v) => setRoundsIn(Math.max(0, Math.round(v)))} step=${1} min=${0} max=${200} unit="tours" label="Tours complets" decimals=${0} /></div>
        <div class="sa-field"><span class="sa-field-k">Répétitions en plus</span>
          <${NumField} value=${extra} onChange=${(/** @type {number} */ v) => setExtra(Math.max(0, Math.round(v)))} step=${1} min=${0} max=${500} unit="rép." label="Répétitions en plus" decimals=${0} /></div>
      </div>
      ${want < rounds && html`<p class="small sub mt12" role="status">${rounds - want > 1 ? `${rounds - want} tours notés seront retirés.` : "1 tour noté sera retiré."}</p>`}
      ${nothing
        ? html`<${Button} size="l" block kind="secondary" iconRight="arrow-right" class="mt16" onClick=${save}>Aucun tour : passer ce bloc<//>`
        : html`<${Button} size="l" block icon="check" class="mt16" onClick=${save}>Enregistrer mes tours<//>`}
    </div>`;
  }
  const left = clk ? clk.left : 0;
  return html`<div class="sa-step">${head}
    <div class="sa-clockwrap"><${BigClock} value=${clock(left)} ratio=${left / (minutes * 60)} label="Temps restant" sub=${plural(rounds, "tour fait", "tours faits")} /></div>
    <${Button} size="l" block icon="plus" class="sa-bigbtn" onClick=${oneRound}>+1 tour<//>
    <${BlockItems} items=${items} progItem=${progItem} onHowTo=${p.onHowTo} video=${p.video} />
    <${Button} kind="ghost" block icon="flag" class="mt8" onClick=${() => saveBlock(p, { ...st, ended: true })}>Terminer maintenant<//>
  </div>`;
}

/* ================= Intervalles ================= */

/** @param {StepProps} p */
export function StepIntervals(p) {
  const { step, level, now, logOne, logMany, close, next, goNext, progItem, run, setAnnounce, doneNow } = p;
  const b = step.block;
  const item = step.items[0];
  const first = plannedValues(item, 0);
  const dist = typeof first.m === "number" && first.m > 0;
  /** @type {import("./session-plan.js").IvConfig} */
  const cfg = { rounds: Math.max(1, item.sets.length), workSec: dist ? undefined : first.sec || 30, restSec: Math.max(0, b.restSec || item.restSec || 0) };
  const saved = blockState(p);
  /** @type {import("./session-plan.js").IvState} */
  const st = saved && saved.iv ? saved.iv : ivIdle(item.done);
  const finished = run.closed.includes(step.key) || item.done >= cfg.rounds;
  // Rattrape le temps (veille, rechargement) : efforts minutés terminés → séries notées, une seule fois chacune.
  useEffect(() => {
    if (finished || st.phase === "idle" || st.phase === "done") return;
    const { state, logs } = ivAdvance(st, cfg, now);
    if (state === st) return;
    for (const l of logs) {
      if (doneNow(item.itemId) >= l.round) continue;
      const v = { ...plannedValues(item, l.round - 1), sec: l.sec };
      logOne(item, v, l.at);
    }
    if (state.phase !== st.phase) {
      if (state.phase === "recup") { haptic("success"); setAnnounce(`Récupération : ${fmtSec(cfg.restSec)}.`); }
      else if (state.phase === "effort") { haptic("warn"); setAnnounce(`Effort ${state.round} sur ${cfg.rounds} : go.`); }
      else if (state.phase === "done") { haptic("success"); setAnnounce("Intervalles terminés."); }
    }
    saveBlock(p, { iv: state });
  }, [now]);
  const head = html`<div class="eyebrow">Intervalles</div>`;
  const work = dist ? fmtDist(/** @type {number} */ (first.m)) : fmtSec(/** @type {number} */ (cfg.workSec));
  const desc = `${cfg.rounds} × ${work}${cfg.restSec ? `, récupération ${fmtSec(cfg.restSec)}` : ""}`;
  if (finished) {
    const all = item.done >= cfg.rounds;
    return html`<div class="sa-step">${head}<h2 class="h1 sa-ex-name">${all ? "Intervalles faits" : "Intervalles arrêtés"}</h2>
      <p class="sub">${item.name} · ${item.done ? `${plural(item.done, "effort noté", "efforts notés")} sur ${cfg.rounds}` : "aucun effort noté"}.</p>
      <${StepDone} level=${level} next=${next} goNext=${goNext} text=${all ? "Bien tenu." : item.done ? "C'est noté, on passe à la suite." : "On passe à la suite."} /></div>`;
  }
  const logAll = () => {
    const sets = Array.from({ length: Math.max(0, cfg.rounds - item.done) }, (_, k) => ({ itemId: item.itemId, ...plannedValues(item, item.done + k) }));
    if (sets.length && logMany(sets, "Intervalles notés")) close();
  };
  if (st.phase === "idle") {
    return html`<div class="sa-step">${head}
      <h2 class="h1 sa-ex-name wrap-any">${item.name}</h2>
      ${item.sub && html`<${SubPill} why=${item.sub.why} />`}
      <div class="mt4"><${HowToLink} item=${item} onHowTo=${p.onHowTo} video=${p.video} /></div>
      <p class="sub">${desc}.${dist ? " Touche « Fait » à la fin de chaque effort : le temps est noté." : " Le chrono enchaîne efforts et récupérations, et note chaque effort."}</p>
      ${item.done > 0 && html`<p class="small strong mt4">${plural(item.done, "effort déjà noté", "efforts déjà notés")}.</p>`}
      <${Button} size="l" block icon="play" class="mt16" onClick=${() => { haptic("warn"); saveBlock(p, { iv: ivGo(st, Date.now()) }); }}>${item.done ? `Effort ${item.done + 1} : go` : "Go"}<//>
      <${Button} kind="ghost" block icon="check" class="mt8" onClick=${logAll}>Je l'ai fait sans chrono : tout noter<//>
    </div>`;
  }
  const c = ivClock(st, cfg, now);
  const paused = !!st.pausedAt;
  const pauseBtn = html`<${Button} kind="secondary" size="l" icon=${paused ? "play" : "pause"} onClick=${() => saveBlock(p, { iv: ivTogglePause(st, Date.now()) })}>${paused ? "Reprendre" : "Pause"}<//>`;
  if (st.phase === "effort") {
    return html`<div class="sa-step">${head}
      <div class="sa-clockwrap">
        <${BigClock} tone="effort" value=${c.left !== null ? clock(c.left) : clock(c.elapsed)} ratio=${c.left !== null && c.total ? c.left / c.total : 1}
          label=${`Effort ${st.round} sur ${cfg.rounds}`} sub=${paused ? "En pause" : `${item.name} · ${work}`} />
      </div>
      ${dist && html`<${Button} size="l" block icon="check" class="sa-bigbtn" onClick=${() => {
        const r = ivFinishEffort(st, cfg, Date.now());
        if (r.log && doneNow(item.itemId) < r.log.round) logOne(item, { ...plannedValues(item, r.log.round - 1), sec: r.log.sec }, r.log.at);
        saveBlock(p, { iv: r.state });
      }}>Fait : ${work}<//>`}
      <div class="sa-twobtn mt12">${pauseBtn}<${Button} kind="ghost" size="l" icon="flag" onClick=${() => { saveBlock(p, { iv: { phase: "done", round: st.round, t: Date.now() } }); close(); }}>Arrêter<//></div>
    </div>`;
  }
  if (st.phase === "recup") {
    return html`<div class="sa-step">${head}
      <div class="sa-clockwrap">
        <${BigClock} tone="rest" value=${clock(c.left || 0)} ratio=${c.total ? (c.left || 0) / c.total : 0} label="Récupération"
          sub=${paused ? "En pause" : `Effort ${st.round + 1} sur ${cfg.rounds} ensuite`} />
      </div>
      <div class="sa-twobtn mt12">${pauseBtn}<${Button} kind="secondary" size="l" icon="play" onClick=${() => saveBlock(p, { iv: ivGo(st, Date.now()) })}>Passer<//></div>
    </div>`;
  }
  return html`<div class="sa-step">${head}<h2 class="h1 sa-ex-name">Intervalles faits</h2>
    <${StepDone} level=${level} next=${next} goNext=${() => { close(); goNext(); }} text=${`${plural(item.done, "effort noté", "efforts notés")} sur ${cfg.rounds}.`} /></div>`;
}

/* ================= Mobilité ================= */

/**
 * Séries à retirer pour ne garder que `want` tours d'AMRAP : pour chaque exercice, ses séries au-delà des `want` premières.
 * @param {import("../../lib/types.js").SessionLog} log @param {PlanItem[]} items @param {number} want
 * @returns {{itemId: string, set: number}[]}
 */
export function amrapDrop(log, items, want) {
  const sets = Array.isArray(log.sets) ? log.sets : [];
  return items.flatMap(it => sets.filter(s => s.itemId === it.itemId).sort((a, b) => a.set - b.set).slice(Math.max(0, want))
    .map(s => ({ itemId: s.itemId, set: s.set })));
}

/**
 * Consigne courte d'un exercice (bibliothèque), affichée sous chaque ligne de mobilité ; en Essentiel, ce que l'on
 * fait en une phrase simple (« 90/90 » ne dit rien à qui débute, ED-09).
 * @param {PlanItem} it @param {string} level
 */
const cueOf = (it, level) => (level === "essentiel" && plainOf(it.exerciseId)) || (it.exerciseId && getExercise(it.exerciseId)?.cue) || "";

/** @param {StepProps} p */
export function StepMobility(p) {
  const { step, level, now, logOne, logMany, close, next, goNext, progItem, run, doneNow } = p;
  const items = step.items;
  const st = blockState(p);
  const timer = st && st.timer && typeof st.timer.start === "number" ? st.timer : null;
  const finished = run.closed.includes(step.key) || items.every(it => it.done >= it.sets.length);
  // Minuteur d'un exercice tenu : à la fin, la série est notée toute seule.
  useEffect(() => {
    if (!timer) return;
    const it = items.find(x => x.itemId === timer.itemId);
    if (!it) { saveBlock(p, { timer: null }); return; }
    if (now >= timer.start + timer.sec * 1000) {
      if (doneNow(it.itemId) <= timer.idx) logOne(it, { ...plannedValues(it, timer.idx), sec: timer.sec }, timer.start + timer.sec * 1000);
      haptic("success");
      saveBlock(p, { timer: null });
    }
  }, [now]);
  // L'échauffement d'une séance courte porte ce nom, comme la carte d'Aujourd'hui (« 3 exercices + échauffement », EN-07).
  const warm = !!step.block.warmup;
  const head = html`<div class="eyebrow">${warm ? "Échauffement" : "Mobilité"}${step.block.minutes ? ` · ${step.block.minutes} min` : ""}</div>`;
  const all = () => {
    const sets = items.flatMap(it => Array.from({ length: Math.max(0, it.sets.length - it.done) }, (_, k) => ({ itemId: it.itemId, ...plannedValues(it, it.done + k) })));
    if (sets.length) logMany(sets, warm ? "Échauffement noté" : "Mobilité notée");
  };
  return html`<div class="sa-step">${head}
    <h2 class="h1 sa-ex-name">${warm ? (finished ? "Échauffement fait" : "Échauffement") : finished ? "Mobilité faite" : "Mobilité"}</h2>
    ${!finished && html`<p class="sub">Coche chaque mouvement une fois fait. Sans forcer, en respirant.</p>`}
    <div class="sa-mob mt12" role="list">
      ${items.map(it => {
        const ok = it.done >= it.sets.length;
        const v = plannedValues(it, Math.min(it.done, it.sets.length - 1));
        const timed = it.unit === "sec" && typeof v.sec === "number" && v.sec > 0;
        const running = timer && timer.itemId === it.itemId;
        const left = running ? Math.max(0, timer.start + timer.sec * 1000 - now) / 1000 : 0;
        return html`<div role="listitem" key=${it.itemId} class=${cx("sa-mob-row", ok && "ok")}>
          <button type="button" class="sa-mob-check" aria-pressed=${String(ok)} disabled=${ok || running}
            aria-label=${ok ? `${it.name} : fait` : `${it.name} : noter comme fait`}
            onClick=${() => logOne(it, plannedValues(it, it.done))}>
            ${ok ? html`<${Icon} name="check" stroke=${3} />` : it.sets.length > 1 ? html`<span class="tnum">${it.done}/${it.sets.length}</span>` : null}
          </button>
          <span class="grow stack" style="--gap:2px">
            <span class="strong wrap-any">${it.name}</span>
            <span class="small muted tnum">${prescText(it, progItem(it.itemId))}${it.sets.length > 1 ? ` · ${it.sets.length} fois` : ""}${it.note ? ` · ${it.note}` : ""}</span>
            ${cueOf(it, level) && !ok && html`<span class="sa-mob-cue">${cueOf(it, level)}</span>`}
            ${p.knee && onKnees(it.exerciseId) && !ok && html`<span class="sa-mob-cue sa-knee"><${Icon} name="info" size=${14} /><span>${KNEE_PAD}</span></span>`}
            ${!ok && html`<span><${HowToLink} item=${it} onHowTo=${p.onHowTo} video=${p.video} small /></span>`}
          </span>
          ${timed && !ok && html`<button type="button" class=${cx("sa-mob-timer", running && "on")}
              aria-label=${running ? `Arrêter le minuteur ${deEx(it.name)}` : `Lancer un minuteur de ${fmtSec(/** @type {number} */ (v.sec))}`}
              onClick=${() => saveBlock(p, { timer: running ? null : { itemId: it.itemId, start: Date.now(), sec: v.sec, idx: it.done } })}>
            ${running ? html`<span class="tnum">${clock(left)}</span>` : html`<${Icon} name="play" /><span class="tnum">${fmtSec(/** @type {number} */ (v.sec))}</span>`}
          </button>`}
        </div>`;
      })}
    </div>
    ${finished
      ? html`<${StepDone} level=${level} next=${next} goNext=${goNext} text="Corps prêt." />`
      : html`<div class="stack mt16" style="--gap:8px">
          <${Button} kind="secondary" block icon="check" onClick=${all}>Tout cocher<//>
          <${Button} kind="ghost" block onClick=${() => { close(); goNext(); }}>${warm ? "Passer l'échauffement" : "Passer la mobilité"}<//>
        </div>`}
  </div>`;
}
