// @ts-check
/* Séance guidée : feuilles du bas. Plan de la séance, remplacer un exercice (« Machine prise ? »),
   « J'ai mal » (zone, intensité, note), corriger une série. */
import { html, useEffect, useState } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import * as E from "../../engine/index.js";
import { getExercise, EQUIPMENT } from "../../domain/exercises.js";
import { ZONES, zoneLabel } from "../../domain/zones.js";
import { detectDanger } from "../../ai/safety.js";
import { Button, Chip, LinkButton, Notice, TextArea } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { Icon } from "../../ui/icons.js";
import { useToast, useStopScreen } from "../../ui/screen.js";
import { stepState, stepTitle, planRowSub, painWord, setText, isRecord, planChanges, replaceChoices, noReplaceText } from "./session-plan.js";
import { NumField, FeelPicker, PainScale } from "./session-ui.js";

/** @typedef {import("../../engine/session.js").TodayPlan} TodayPlan */
/** @typedef {import("../../engine/session.js").PlanItem} PlanItem */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").SetLog} SetLog */
/** @typedef {import("./session-plan.js").Step} Step */

const cx = (/** @type {any[]} */ ...a) => a.filter(Boolean).join(" ");
const EQ = new Map(EQUIPMENT.map(e => [e.id, e.label]));
/** Matériel d'un exercice, en mots. @param {import("../../domain/exercises.js").Exercise} ex */
const gear = ex => (ex.equipment.length ? ex.equipment.map(id => EQ.get(id) || id).join(" · ") : "Sans matériel");

/* ================= Plan ================= */

/**
 * Liste des étapes (feuille « Plan » et colonne sur grand écran), nommées selon le niveau de l'élève.
 * @param {{ steps: Step[], cur: number, closed: Set<string>, onGo: (i: number) => void, level: string }} p
 */
export function PlanList({ steps, cur, closed, onGo, level }) {
  return html`<div class="sa-plan" role="list">
    ${steps.map((s, i) => {
      const st = stepState(steps, i, closed);
      const sub = planRowSub(s, st);
      // Étape passée sans rien noter : un tiret, « Passée », pas de « Fait ».
      const passed = st === "fait" && sub === "Passée";
      return html`<div role="listitem" key=${s.key}><button type="button" class=${cx("sa-plan-row", i === cur && "cur", st, passed && "passee")} onClick=${() => onGo(i)} aria-current=${i === cur ? "step" : undefined}>
        <span class="sa-plan-ico" aria-hidden="true">${st === "fait" ? html`<${Icon} name=${passed ? "minus" : "check"} stroke=${3} />` : i + 1}</span>
        <span class="grow stack" style="--gap:1px"><span class="clamp1 strong">${stepTitle(s, level)}</span><span class="xs muted tnum">${sub}</span></span>
        <span class="sa-plan-st xs">${passed ? (i === cur ? "Ici" : "") : st === "fait" ? "Fait" : st === "en_cours" ? "En cours" : i === cur ? "Ici" : ""}</span>
      </button></div>`;
    })}
  </div>`;
}

/**
 * @param {{ open: boolean, onClose: () => void, steps: Step[], cur: number, closed: Set<string>, onGo: (i: number) => void,
 *   onFinish: () => void, onAbandon: () => void, allDone: boolean, level: string }} p
 */
export function PlanSheet({ open, onClose, steps, cur, closed, onGo, onFinish, onAbandon, allDone, level }) {
  return html`<${Sheet} open=${open} onClose=${onClose} title="Plan de la séance"
    footer=${html`<${Button} kind="ghost" icon="circle-x" onClick=${onAbandon}>Arrêter<//><${Button} kind=${allDone ? "primary" : "secondary"} icon="flag" onClick=${onFinish}>Terminer<//>`}>
    <${PlanList} steps=${steps} cur=${cur} closed=${closed} onGo=${onGo} level=${level} />
  <//>`;
}

/* ================= Remplacer ================= */

const REASONS = [
  { value: "machine", label: "Machine prise" },
  { value: "materiel", label: "Pas le matériel" },
  { value: "gene", label: "Gêne" },
];

/** @param {{ onClose: () => void, item: PlanItem, me: Client, w: World, plan: TodayPlan, logId: string }} p */
export function ReplaceSheet({ onClose, item, me, w, plan, logId }) {
  const toast = useToast();
  const [why, setWhy] = useState("machine");
  const coach = w.coach;
  // Zones à ménager, et matériel du profil (élève autonome) : seulement des remplacements faisables.
  const { coachAlts, others, avoid, byKit } = replaceChoices(item, me, plan, why);
  const reason = (REASONS.find(r => r.value === why) || REASONS[0]).label;
  /** @param {import("../../domain/exercises.js").Exercise|null} to */
  const choose = to => {
    const at = Date.now();
    const text = to ? `${reason} : ${to.name} à la place de ${item.name}.` : `${reason} : ${item.name} retiré pour aujourd'hui.`;
    const token = store.update(to ? "Exercice remplacé" : "Exercice retiré", x => E.substituteItem(x, { clientId: me.id, logId, itemId: item.itemId, toExerciseId: to ? to.id : null, why: text }, at));
    if (!token) { toast("Impossible de remplacer cet exercice.", { tone: "danger" }); return; }
    haptic("ok");
    onClose();
    toast(to ? `${to.name} à la place de ${item.name}.` : `${item.name} retiré pour aujourd'hui.`, { icon: "repeat", undo: () => store.revert(token) });
  };
  /** @param {import("../../domain/exercises.js").Exercise} e @param {boolean} byCoach */
  const row = (e, byCoach) => html`<button type="button" class="row" key=${e.id} onClick=${() => choose(e)}>
    <span class=${cx("tile", byCoach ? "" : "neutral")} aria-hidden="true"><${Icon} name=${byCoach ? "badge-check" : "dumbbell"} /></span>
    <span class="grow stack" style="--gap:2px"><span class="title clamp1">${e.name}</span><span class="subline clamp1">${gear(e)}</span></span>
    <${Icon} name="chevron-right" class="chev" />
  </button>`;
  return html`<${Sheet} open=${true} onClose=${onClose} title=${`Remplacer ${item.name}`}>
    <div class="stack" style="--gap:14px">
      <div class="sa-reasons" role="group" aria-label="Pourquoi ?">
        ${REASONS.map(r => html`<${Chip} key=${r.value} pressed=${why === r.value} onClick=${() => setWhy(r.value)}>${r.label}<//>`)}
      </div>
      ${coachAlts.length > 0 && html`<div>
        <div class="eyebrow sa-sheet-eyebrow">${coach ? `Prévu par ${coach.firstName}` : "Prévu dans ton programme"}</div>
        <div class="list">${coachAlts.map(e => row(e, true))}</div>
      </div>`}
      ${others.length > 0 && html`<div>
        <div class="eyebrow sa-sheet-eyebrow">${coachAlts.length ? "Autres idées" : "Idées proches"}</div>
        <div class="list">${others.map(e => row(e, false))}</div>
      </div>`}
      ${!coachAlts.length && !others.length && html`<${Notice}>${noReplaceText(byKit, avoid.length)}<//>`}
      ${byKit && html`<p class="xs muted">Seulement ce qui se fait avec ton matériel.</p>`}
      ${avoid.length > 0 && html`<p class="xs muted">Sans les exercices qui sollicitent : ${avoid.map(z => zoneLabel(z).toLowerCase()).join(", ")}.</p>`}
      <${Button} kind="danger-soft" block icon="circle-x" onClick=${() => choose(null)}>Retirer cet exercice aujourd'hui<//>
    </div>
  <//>`;
}

/* ================= J'ai mal ================= */

/** Le bouton rouge en tête de « J'ai mal » : un seul geste, sans zone ni note. */
export const ALERT_BUTTON = "Malaise, douleur dans la poitrine, souffle anormal";

/**
 * Signe grave pendant la séance (bouton rouge, ou note qui en décrit un) : l'alerte au coach (K1) et la séance arrêtée,
 * jamais une douleur de zone ni un remplacement d'exercice. Pure : renvoie le monde suivant (le même si rien ne change).
 * @param {World} w @param {{ clientId: string, kind: import("../../ui/screen.js").StopKind, note?: string, logId?: string }} a @param {number} now
 */
export function alertWorld(w, a, now) {
  return E.reportAlert(w, { clientId: a.clientId, kind: a.kind, note: a.note || undefined, logId: a.logId }, now);
}

/** Puce « Poitrine » de « J'ai mal » : pas une zone du corps à ménager, un signe grave (écran d'arrêt, alerte). */
export const CHEST = "poitrine";

/**
 * Douleur pendant la séance : zone, intensité, note facultative. Aucune zone n'est cochée d'office : les zones
 * probables (exercice en cours, profil santé) passent en premier. En tête, le bouton rouge « Malaise, douleur dans la
 * poitrine, souffle anormal » : écran d'arrêt tout de suite, alerte au coach, séance arrêtée ; la puce « Poitrine » et
 * une note qui décrit un signe grave suivent le même chemin. Douleur forte (`E.isSeverePain` : 8/10 ou plus, ou signe
 * de blessure dans la note) : « Arrêter la séance », sans exercice de remplacement ; l'écran de séance passe seul à
 * « Séance arrêtée ».
 * @param {{ onClose: () => void, item: PlanItem|null, me: Client, w: World, plan: TodayPlan, mode: 'demo'|'solo' }} p
 */
export function PainSheet({ onClose, item, me, w, plan, mode }) {
  const toast = useToast();
  const stop = useStopScreen();
  const coach = mode === "demo" ? w.coach : null;
  const R = E.rulesOf(w);
  const [zone, setZone] = useState(/** @type {string|null} */ (null));
  const [score, setScore] = useState(/** @type {number|null} */ (null));
  const [note, setNote] = useState("");
  const [result, setResult] = useState(/** @type {null|{above:boolean, changes:string[], prudent:boolean, consult?:string, zone:string, score:number}} */ (null));
  const healthZones = me.health && Array.isArray(me.health.zones) ? me.health.zones.map(z => z && z.zone).filter(Boolean) : [];
  const likely = [...(item ? item.zones : []), ...healthZones];
  const rank = (/** @type {string} */ id) => { const i = likely.indexOf(id); return i < 0 ? likely.length : i; };
  const zones = [...ZONES].sort((a, b) => rank(a.id) - rank(b.id));
  const typed = note.trim();
  const chest = zone === CHEST;
  const danger = chest ? { kind: /** @type {import("../../ui/screen.js").StopKind} */ ("coeur") } : typed ? detectDanger(typed) : null;
  const severe = !danger && !!zone && score !== null && E.isSeverePain(score, typed);
  /**
   * Écran d'arrêt d'abord, puis l'alerte (séance arrêtée). La feuille se ferme : l'écran de séance montre ensuite
   * « Séance arrêtée ». @param {import("../../ui/screen.js").StopKind} kind @param {import("../../ui/screen.js").StopKind} screen @param {string} [text]
   */
  const raise = (kind, screen, text) => {
    const at = Date.now();
    stop(screen);
    store.update("Alerte signalée", x => alertWorld(x, { clientId: me.id, kind, note: text, logId: plan.log ? plan.log.id : undefined }, at), { undoable: false });
    onClose();
  };
  const send = () => {
    if (danger) { raise(danger.kind, danger.kind, chest ? ["Douleur dans la poitrine pendant la séance.", typed].filter(Boolean).join(" ") : typed); return; }
    if (!zone || score === null) return;
    const at = Date.now();
    const before = plan;
    const z = zone, sc = score;
    // Une seule règle pour la note, ici comme dans la forme du jour : elle part chez le coach. À partir du seuil (ou
    // douleur forte), dans l'alerte de l'app ; en dessous, comme un message de l'élève. Elle reste aussi avec la douleur.
    // Seul ce qui vient (à partir de l'exercice en cours) est adapté : les étapes déjà faites ne sont jamais réécrites.
    const token = store.update(severe ? "Séance arrêtée : douleur forte" : "Douleur signalée", x => {
      let n = E.reportPain(x, { clientId: me.id, zone: z, score: sc, note: typed || undefined, at: item ? item.itemId : undefined }, at);
      if (n !== x && typed && coach && sc < R.painThreshold && !severe) {
        n = E.sendMessage(n, { clientId: me.id, from: "eleve", kind: "texte", text: typed,
          ref: { type: "alerte", id: `pain_${plan.date}_${z}`, label: `Douleur ${E.zoneAu(z)}` } }, at);
      }
      return n;
    }, severe ? { undoable: false } : undefined);
    if (!token) { toast("Impossible d'enregistrer. Réessaie.", { tone: "danger" }); return; }
    if (severe) { haptic("warn"); onClose(); return; } // l'écran de séance passe à « Séance arrêtée » (douleur forte)
    const after = E.todayFor(token, me.id, at);
    const changes = planChanges(before, after);
    haptic("ok");
    setResult({ above: sc >= R.painThreshold, changes, prudent: !!after && after.mode === "prudente" && before.mode !== "prudente", consult: after ? after.consult : undefined, zone: z, score: sc });
  };
  if (result) return html`<${PainResultSheet} onClose=${onClose} result=${result} coach=${coach} note=${note} />`;
  const stopBtn = !!danger || severe;
  return html`<${Sheet} open=${true} onClose=${onClose} title="J'ai mal"
    footer=${html`<${Button} kind="secondary" onClick=${onClose}>Annuler<//><${Button} icon=${stopBtn ? "shield-alert" : "check"} kind=${stopBtn ? "danger" : "primary"} class=${stopBtn ? "sa-alert-go" : undefined} disabled=${!stopBtn && (!zone || score === null)} onClick=${send}>${danger ? "Arrêter et signaler" : severe ? "Arrêter la séance" : "Signaler"}<//>`}>
    <div class="stack" style="--gap:16px">
      <button type="button" class="btn danger block sa-alert-btn" onClick=${() => raise("malaise", "autre")}>
        <${Icon} name="shield-alert" /><span>${ALERT_BUTTON}</span>
      </button>
      <div>
        <div class="sa-q">Où ?</div>
        <div class="sa-zones" role="group" aria-label="Zone">
          <${Chip} key=${CHEST} pressed=${chest} onClick=${() => setZone(CHEST)}>Poitrine<//>
          ${zones.map(z => html`<${Chip} key=${z.id} pressed=${zone === z.id} onClick=${() => setZone(z.id)}>${z.label}<//>`)}
        </div>
      </div>
      ${!chest && html`<div>
        <div class="sa-q">À quel point ? <span class="sa-q-word">${score === null ? "De 1 (gêne légère) à 10 (très forte)" : `${score}/10 · ${painWord(score)}`}</span></div>
        <${PainScale} score=${score} onPick=${setScore} />
      </div>`}
      <div>
        <div class="sa-q">${coach ? `Un mot pour ${coach.firstName} ?` : "Un mot ?"} <span class="sa-q-word">${coach ? `Facultatif, envoyé à ${coach.firstName}` : "Facultatif"}</span></div>
        <${TextArea} value=${note} onInput=${setNote} rows=${2} maxLength=${500} label="Note sur la douleur" placeholder="Depuis quand, quel mouvement…" />
        ${danger && html`<p class="small sa-danger-hint" role="status"><${Icon} name="triangle-alert" size=${16} />
          <span>${chest ? "Une douleur dans la poitrine pendant l'effort doit être prise au sérieux" : "Ce que tu décris peut être sérieux"} : « Arrêter et signaler » arrête la séance${coach ? ` et prévient ${coach.firstName}` : ""}.</span></p>`}
        ${severe && html`<p class="small sa-danger-hint" role="status"><${Icon} name="triangle-alert" size=${16} />
          <span>Une douleur aussi forte est un signal d'arrêt : « Arrêter la séance » l'arrête, sans exercice de remplacement${coach ? `, et prévient ${coach.firstName}` : ""}.</span></p>`}
      </div>
    </div>
  <//>`;
}

/**
 * @typedef {{above:boolean, changes:string[], prudent:boolean, consult?:string, zone:string, score:number}} PainResult
 */

/**
 * Douleur notée : ce qui change dans la séance. Après « Signaler », et aussi quand la douleur arrive d'ailleurs
 * (direct de la démo) : le téléphone montre alors la même chose.
 * @param {{ onClose: () => void, result: PainResult, coach: import("../../lib/types.js").Coach|null|undefined, note: string }} p
 */
export function PainResultSheet({ onClose, result, coach, note }) {
  return html`<${Sheet} open=${true} onClose=${onClose} title="C'est noté"
    footer=${html`<${Button} icon="arrow-right" onClick=${onClose}>Continuer la séance<//>`}>
    <div class="stack" style="--gap:12px">
      <div class="sa-painres">
        <span class=${cx("sa-painres-ico", result.above ? "warn" : "ok")} aria-hidden="true"><${Icon} name=${result.above ? "shield-alert" : "circle-check"} /></span>
        <div class="grow"><div class="strong">${painWord(result.score)} ${E.zoneAu(result.zone)} · ${result.score}/10</div>
          <div class="small sub">${result.above ? "Ta séance s'adapte tout de suite." : "Continue en écoutant tes sensations. Si ça augmente, arrête l'exercice et dis-le ici."}</div></div>
      </div>
      ${result.above && (result.changes.length
        ? html`<div><div class="eyebrow sa-sheet-eyebrow">Ce qui change</div><ul class="sa-list">${result.changes.map(c => html`<li key=${c}>${c}</li>`)}</ul></div>`
        : html`<p class="small sub">${result.prudent ? "Séance passée en mode prudent : une série de moins et pas de hausse de charge." : `Aucun exercice restant ne sollicite ${E.zoneLe(result.zone)}.`}</p>`)}
      ${result.above && coach && html`<${Notice} tone="info" icon="message-circle">${coach.firstName} est au courant.<//>`}
      ${!result.above && coach && note.trim() && html`<p class="small muted">Ta note est partie chez ${coach.firstName}.</p>`}
      ${(result.above || result.score >= 3) && html`<div class="sa-howto-box warn"><div class="sa-howto-k"><${Icon} name="triangle-alert" size=${16} />Ce qui doit t'alerter</div><p>${E.PAIN_WATCH}</p></div>`}
      ${result.consult && html`<${Notice} tone="warn">${result.consult}<//>`}
    </div>
  <//>`;
}

/* ================= Comment faire ? ================= */

/** Libellé du lien vers la démo vidéo du coach (K4) : « Voir la démo de Léa », « Voir la démo » sans coach. @param {string|null|undefined} coach */
export const videoLabel = coach => (coach ? `Voir la démo de ${coach}` : "Voir la démo");

/**
 * « Comment faire ? » : 2 ou 3 consignes, l'erreur fréquente, à quoi sert l'exercice (fiche chargée à la demande, K14),
 * et le lien vers la démo vidéo du coach quand il y en a une (K4, nouvel onglet).
 * @param {{ onClose: () => void, item: PlanItem, video?: string, coach?: string|null }} p
 */
export function HowToSheet({ onClose, item, video, coach }) {
  const id = item.exerciseId || "";
  const [how, setHow] = useState(/** @type {undefined|null|import("../../domain/howto.js").HowTo} */ (undefined));
  useEffect(() => {
    let live = true;
    // La fiche (70 ko) n'est chargée qu'à la première ouverture, jamais au démarrage.
    import("../../domain/howto.js").then(m => { if (live) setHow(m.howTo(id)); }, () => { if (live) setHow(null); });
    return () => { live = false; };
  }, [id]);
  const ex = getExercise(id);
  return html`<${Sheet} open=${true} onClose=${onClose} title=${item.name}
    footer=${html`<${Button} icon="check" onClick=${onClose}>J'ai compris<//>`}>
    <div class="stack sa-howto" style="--gap:14px" aria-busy=${how === undefined ? "true" : undefined}>
      ${how === undefined && html`<p class="small muted">Un instant…</p>`}
      ${how && html`<ol class="sa-howto-steps">${how.steps.map(t => html`<li key=${t}>${t}</li>`)}</ol>
        <div class="sa-howto-box warn"><div class="sa-howto-k"><${Icon} name="triangle-alert" size=${16} />L'erreur fréquente</div><p>${how.mistake}</p></div>
        <div class="sa-howto-box"><div class="sa-howto-k"><${Icon} name="target" size=${16} />À quoi ça sert</div><p>${how.why}</p></div>`}
      ${how === null && (ex && ex.cue || !video) && html`<p class="sub">${ex && ex.cue ? ex.cue : coach ? `Pas encore de fiche pour cet exercice : demande à ${coach} comment le faire.` : "Pas encore de fiche pour cet exercice."}</p>`}
      ${video && html`<div class="stack" style="--gap:6px">
        <${LinkButton} href=${video} kind="secondary" icon="circle-play" block label=${`${videoLabel(coach)} (nouvel onglet)`}>${videoLabel(coach)}<//>
        <p class="xs muted text-center">S'ouvre dans un nouvel onglet.</p>
      </div>`}
    </div>
  <//>`;
}

/* ================= Corriger une série ================= */

/**
 * @param {{ onClose: () => void, s: SetLog, item: PlanItem, level: string, onSave: (patch: any) => void, onDelete: () => void,
 *   title?: string }} p  title : « Squat goblet · série 1 » (numéro dans l'exercice, même après un remplacement)
 */
export function EditSetSheet({ onClose, s, item, level, onSave, onDelete, title }) {
  const ex = getExercise(s.exerciseId || item.exerciseId);
  const [v, setV] = useState({ reps: s.reps, kg: s.kg, sec: s.sec, m: s.m, feel: s.feel, rir: s.rir });
  const showKg = typeof s.kg === "number" || (!!ex && ex.load === "charge");
  /** @param {any} patch */
  const set = patch => setV(x => ({ ...x, ...patch }));
  const save = () => {
    /** @type {any} */
    const patch = {};
    for (const k of ["reps", "kg", "sec", "m", "feel", "rir"]) if (/** @type {any} */ (v)[k] !== /** @type {any} */ (s)[k]) patch[k] = /** @type {any} */ (v)[k] === undefined ? null : /** @type {any} */ (v)[k];
    if (!Object.keys(patch).length) { onClose(); return; }
    onSave(patch);
  };
  return html`<${Sheet} open=${true} onClose=${onClose} title=${title || `${item.name} · série ${s.set}`}
    footer=${html`<${Button} kind="danger-soft" icon="trash-2" onClick=${onDelete}>Supprimer<//><${Button} icon="check" onClick=${save}>Enregistrer<//>`}>
    <div class="stack" style="--gap:14px">
      <p class="small muted">Notée : <span class="tnum">${setText(s)}</span>${isRecord(s) ? " · record" : ""}</p>
      ${typeof v.reps === "number" && html`<div class="sa-field"><span class="sa-field-k">Répétitions</span>
        <${NumField} value=${v.reps} onChange=${(/** @type {number} */ x) => set({ reps: Math.round(x) })} step=${1} min=${0} max=${200} unit="rép." label="Répétitions" decimals=${0} /></div>`}
      ${showKg && html`<div class="sa-field"><span class="sa-field-k">Charge</span>
        <${NumField} value=${typeof v.kg === "number" ? v.kg : null} onChange=${(/** @type {number} */ x) => set({ kg: x })} step=${E.incrementFor(ex || null)} min=${0} max=${500} unit="kg" label="Charge" decimals=${2} /></div>`}
      ${typeof v.sec === "number" && html`<div class="sa-field"><span class="sa-field-k">Durée</span>
        <${NumField} value=${v.sec} onChange=${(/** @type {number} */ x) => set({ sec: Math.round(x) })} step=${5} min=${0} max=${36000} unit="s" label="Durée en secondes" decimals=${0} /></div>`}
      ${typeof v.m === "number" && html`<div class="sa-field"><span class="sa-field-k">Distance</span>
        <${NumField} value=${v.m} onChange=${(/** @type {number} */ x) => set({ m: Math.round(x) })} step=${10} min=${0} max=${100000} unit="m" label="Distance en mètres" decimals=${0} /></div>`}
      ${(typeof v.reps === "number" || typeof v.sec === "number") && html`<div class="sa-field"><span class="sa-field-k">${level === "expert" ? "En réserve" : "Ressenti"}</span>
        <${FeelPicker} level=${level} s=${/** @type {any} */ ({ ...s, feel: v.feel, rir: v.rir })} onFeel=${set} /></div>`}
    </div>
  <//>`;
}
