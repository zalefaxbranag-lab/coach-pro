// @ts-check
/* Séance guidée : feuilles du bas. Plan de la séance, remplacer un exercice (« Machine prise ? », « Pas le matériel »,
   « Trop difficile »), arrêter là (pourquoi), quitter sans rien noter, « J'ai mal » (zone, intensité, note), « Comment
   faire ? » (dessin et consignes), les mots du sport, corriger une série. */
import { html, useEffect, useState } from "../../lib/html.js";
import { cap } from "../../lib/format.js";
import { useNav } from "../../lib/nav.js";
import { store } from "../../lib/store.js";
import { useSync } from "../../sync/state.js";
import { haptic } from "../../lib/haptics.js";
import * as E from "../../engine/index.js";
import { getExercise, isPerHand, EQUIPMENT } from "../../domain/exercises.js";
import { ZONES, zoneLabel } from "../../domain/zones.js";
import { healthRead, noteRead, isAlarm, stopFor } from "../../ai/health-read.js";
import { Button, Chip, LinkButton, Notice, SearchInput, TextArea } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { Icon } from "../../ui/icons.js";
import { useReveal } from "../../ui/reveal.js";
import { useToast, useStopScreen, useConfirm } from "../../ui/screen.js";
import { drawingOf, plainOf } from "../../domain/beginner.js";
import { SPORT_WORDS, findWords } from "../../domain/sport-words.js";
import {
  stepState, stepTitle, planRowSub, painWord, setText, isRecord, planChanges, replaceChoices, noReplaceText, KNEE_PAD,
  KIT_CHOICES, kitWords, oddValues, prudentWords, zoneWord,
} from "./session-plan.js";
import { NumField, FeelPicker, PainScale } from "./session-ui.js";
import { awareLine, coachHears, coachLater, coachReceives, notReceivedLine, painReachText } from "./coach-reach.js";
import { ReachButtons } from "./reach-sheet.js";
import { undoPress, MISTAKE_NOTE } from "./emergency-mistake.js";
import { HealthSaid } from "./health-said.js";
import { CHEST, ZonePick, alsoWords } from "./zone-pick.js";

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
 * Liste des étapes (feuille « Plan » et colonne sur grand écran), nommées selon le niveau de l'élève. Le numéro est celui de l'en-tête
 * (« exercice 1 sur 3 », qui ouvre ce plan) : ni l'échauffement, ni la mobilité, ni une consigne n'en ont (EN-07) ; un superset porte
 * celui de son premier exercice.
 * @param {{ steps: Step[], cur: number, closed: Set<string>, onGo: (i: number) => void, level: string }} p
 */
export function PlanList({ steps, cur, closed, onGo, level }) {
  const warm = (/** @type {Step} */ s) => !!s.block.warmup || s.block.id.startsWith("express-");
  const mobility = (/** @type {Step} */ s) => E.isWarmBlock(s.block.type);
  let n = 0;
  return html`<div class="sa-plan" role="list">
    ${steps.map((s, i) => {
      const st = stepState(steps, i, closed);
      const sub = planRowSub(s, st);
      // Étape passée sans rien noter : un tiret, « Passée », pas de « Fait ».
      const passed = st === "fait" && sub === "Passée";
      const counted = !warm(s) && !mobility(s) && s.items.length > 0, num = counted ? n + 1 : 0;
      if (counted) n += s.items.length;
      return html`<div role="listitem" key=${s.key}><button type="button" class=${cx("sa-plan-row", i === cur && "cur", st, passed && "passee")} onClick=${() => onGo(i)} aria-current=${i === cur ? "step" : undefined}>
        <span class="sa-plan-ico" aria-hidden="true">${st === "fait" ? html`<${Icon} name=${passed ? "minus" : "check"} stroke=${3} />` : num ? num : html`<${Icon} name=${warm(s) ? "flame" : mobility(s) ? "person-standing" : "info"} />`}</span>
        <span class="grow stack" style="--gap:1px"><span class="strong wrap-any">${stepTitle(s, level)}</span><span class="xs muted tnum">${sub}</span></span>
        <span class="sa-plan-st xs">${passed ? (i === cur ? "Ici" : "") : st === "fait" ? "Fait" : st === "en_cours" ? "En cours" : i === cur ? "Ici" : ""}</span>
      </button></div>`;
    })}
  </div>`;
}

/**
 * Plan de la séance. En bas, deux gestes qui ne disent pas la même chose (EQ-13) : « Arrêter là » (s'arrêter avant la
 * fin : on demande pourquoi) et « Terminer (j'ai fini) » (la séance est faite, place au récapitulatif).
 * @param {{ open: boolean, onClose: () => void, steps: Step[], cur: number, closed: Set<string>, onGo: (i: number) => void,
 *   onFinish: () => void, onAbandon: () => void, allDone: boolean, level: string }} p
 */
export function PlanSheet({ open, onClose, steps, cur, closed, onGo, onFinish, onAbandon, allDone, level }) {
  return html`<${Sheet} open=${open} onClose=${onClose} title="Plan de la séance"
    footer=${html`<${Button} kind="ghost" icon="circle-pause" onClick=${onAbandon}>Arrêter là<//><${Button} kind=${allDone ? "primary" : "secondary"} icon="flag" onClick=${onFinish}>Terminer (j'ai fini)<//>`}>
    <${PlanList} steps=${steps} cur=${cur} closed=${closed} onGo=${onGo} level=${level} />
    <p class="xs muted mt12">« Arrêter là » : tu t'arrêtes avant la fin, ce que tu as fait reste noté.</p>
  <//>`;
}

/* ================= Remplacer ================= */

/**
 * Pourquoi remplacer (EQ-06, ED-12). « Gêne ou douleur » ouvre « J'ai mal » : la douleur est notée et la séance
 * s'adapte à la zone (jamais un remplacement à part, sans douleur notée).
 */
export const REASONS = [
  { value: "machine", label: "Machine prise" },
  { value: "materiel", label: "Pas le matériel" },
  { value: "dur", label: "Trop difficile" },
  { value: "mal", label: "Gêne ou douleur" },
];

/**
 * Remplacer un exercice. Rien n'est coché d'avance : l'app ne devine pas pourquoi (EL1-26) ; deux idées d'abord, dessinées et dites en une
 * phrase, les autres d'un geste. « Pas le matériel » sans matériel connu : la question en un geste (« Qu'as-tu sous la
 * main ? »), retenue pour les séances suivantes ; en attendant, ce qui demande le moins de matériel d'abord.
 * « Trop difficile » : le même mouvement en plus facile.
 * @param {{ onClose: () => void, onPain: () => void, item: PlanItem, me: Client, w: World, plan: TodayPlan, logId: string }} p
 */
export function ReplaceSheet({ onClose, onPain, item, me, w, plan, logId }) {
  const toast = useToast();
  const [why, setWhy] = useState("");
  const [askKit, setAskKit] = useState(false), [all, setAll] = useState(false);
  const coach = w.coach;
  // Zones à ménager, et matériel du profil : seulement des remplacements faisables.
  const { coachAlts, others, easier, kneeling, avoid, kit, byKit } = replaceChoices(item, me, plan, why);
  const reason = REASONS.find(r => r.value === why), because = reason ? `${reason.label} : ` : "";
  /** @param {import("../../domain/exercises.js").Exercise|null} to */
  const choose = to => {
    const at = Date.now();
    const text = to ? `${because}${to.name} à la place ${E.deEx(item.name)}.` : `${because}${item.name} retiré pour aujourd'hui.`;
    const token = store.update(to ? "Exercice remplacé" : "Exercice retiré", x => E.substituteItem(x, { clientId: me.id, logId, itemId: item.itemId, toExerciseId: to ? to.id : null, why: text }, at));
    if (!token) { toast("Impossible de remplacer cet exercice.", { tone: "danger" }); return; }
    haptic("ok");
    onClose();
    toast(to ? `${to.name} à la place ${E.deEx(item.name)}.` : `${item.name} retiré pour aujourd'hui.`, { icon: "repeat", undo: () => store.revert(token) });
  };
  /** Une idée : son dessin, son nom, ce que l'on fait en une phrase (sinon son matériel). @param {import("../../domain/exercises.js").Exercise} e @param {boolean} byCoach */
  const row = (e, byCoach) => {
    const drawing = drawingOf(e.id);
    return html`<button type="button" class=${cx("row", drawing && "sa-idea")} key=${e.id} onClick=${() => choose(e)}>
      ${drawing ? html`<${Figure} drawing=${drawing} name=${e.name} small />`
        : html`<span class=${cx("tile", byCoach ? "" : "neutral")} aria-hidden="true"><${Icon} name=${byCoach ? "badge-check" : "dumbbell"} /></span>`}
      <span class="grow stack" style="--gap:2px"><span class="title wrap-any">${e.name}</span><span class="subline wrap-any">${plainOf(e.id) || gear(e)}</span>
        ${byCoach && html`<span class="xs muted">${coach && picked.includes(e) ? `Prévu par ${coach.firstName}` : "Prévu dans ton programme"}</span>`}</span>
    </button>`;
  };
  const asking = why === "materiel" && (kit === null || askKit);
  const hard = why === "dur";
  const nothing = !coachAlts.length && !others.length && !easier.length && !kneeling.length;
  // Le nom du coach, seulement sur ce qu'il a choisi lui-même (RC1-08).
  const picked = coach ? coachAlts.filter(e => E.coachPicked(item, e.id)) : [], given = coachAlts.filter(e => !picked.includes(e));
  // Trop difficile : plus facile d'abord. Sinon ce que le coach a choisi, ce que son programme prévoit, puis des idées proches.
  const ideas = [...easier.map(e => ({ e, byCoach: false })), ...[...picked, ...given].map(e => ({ e, byCoach: true })), ...(hard ? [] : others.map(e => ({ e, byCoach: false })))];
  const open = all || ideas.length < 2, more = !open && ideas.length + kneeling.length > 2;
  return html`<${Sheet} open=${true} onClose=${onClose} title=${`Remplacer ${item.name}`}>
    <div class="stack" style="--gap:14px">
      <div class="sa-reasons" role="group" aria-label="Pourquoi ?">
        ${REASONS.map(r => html`<${Chip} key=${r.value} pressed=${why === r.value} onClick=${() => { if (r.value === "mal") { onPain(); return; } setAll(false); setWhy(why === r.value ? "" : r.value); }}>${r.label}<//>`)}
      </div>
      ${asking && html`<${KitPicker} me=${me} onPicked=${() => setAskKit(false)} />`}
      ${why === "materiel" && kit !== null && !askKit && html`<div class="sa-kit-line small">
        <${Icon} name="check" size=${16} /><span class="grow">Ton matériel : ${kitWords(kit)}</span>
        <button type="button" class="sa-link" onClick=${() => setAskKit(true)}>Changer</button>
      </div>`}
      ${hard && !easier.length && html`<p class="small sub">Pas de version plus facile de cet exercice.</p>`}
      ${ideas.length > 0 && html`<div>
        <div class="list">${(open ? ideas : ideas.slice(0, 2)).map(x => row(x.e, x.byCoach))}</div>
        ${more && html`<${Button} kind="ghost" block onClick=${() => { haptic("tick"); setAll(true); }}>Voir d'autres idées<//>`}
      </div>`}
      ${hard && html`<p class="xs muted">Tu peux aussi le garder en plus léger : moins de poids, moins de répétitions, ou en descendant moins bas.</p>`}
      ${open && kneeling.length > 0 && html`<div>
        <div class="eyebrow sa-sheet-eyebrow">En appui sur les genoux</div>
        <div class="list">${kneeling.map(k => row(k.e, k.byCoach && !!coach && E.coachPicked(item, k.e.id)))}</div>
        <p class="xs sub mt8 sa-knee"><${Icon} name="info" size=${14} /><span>${KNEE_PAD} Si ça appuie ou fait mal, choisis-en un autre.</span></p>
      </div>`}
      ${nothing && !hard && html`<${Notice}>${noReplaceText(byKit, avoid.length)}<//>`}
      ${byKit && html`<p class="xs muted">Seulement ce qui se fait avec ton matériel.</p>`}
      ${avoid.length > 0 && html`<p class="xs muted">Sans les exercices qui sollicitent : ${avoid.map(z => zoneLabel(z).toLowerCase()).join(", ")}.</p>`}
      <${Button} kind="danger-soft" block icon="circle-x" onClick=${() => choose(null)}>Retirer cet exercice aujourd'hui<//>
    </div>
  <//>`;
}

/**
 * « Qu'as-tu sous la main ? » en un geste (ED-12) : gardé dans la fiche (`client.equipment`, la clé du mode solo) et
 * annulable ; les séances suivantes s'adaptent d'office (variantes faisables).
 * @param {{ me: Client, onPicked?: () => void }} p
 */
export function KitPicker({ me, onPicked }) {
  const toast = useToast();
  const kit = E.equipmentOf(me);
  /** @param {typeof KIT_CHOICES[number]} c */
  const pick = c => {
    const at = Date.now();
    const token = store.update("Matériel noté", x => E.updateClient(x, { clientId: me.id, equipment: c.kit }, at));
    if (!token) { toast("Impossible de noter ton matériel.", { tone: "danger" }); return; }
    haptic("ok");
    if (onPicked) onPicked();
    toast("Matériel retenu pour tes prochaines séances.", { icon: "check", undo: () => store.revert(token) });
  };
  return html`<div class="sa-kit" role="group" aria-labelledby="sa-kit-q">
    <div class="strong" id="sa-kit-q">Qu'as-tu sous la main ?</div>
    <p class="xs muted">Un geste, et tes séances en tiennent compte.</p>
    <div class="sa-kit-grid">
      ${KIT_CHOICES.map(c => html`<button type="button" key=${c.id} class=${cx("sa-kit-btn", kit && kitWords(kit) === c.label && "on")} aria-pressed=${kit ? String(kitWords(kit) === c.label) : undefined} onClick=${() => pick(c)}>
        <span class="strong">${c.label}</span><span class="xs muted">${c.sub}</span></button>`)}
    </div>
  </div>`;
}

/** Le matériel, depuis l'aperçu de la séance (« Je n'ai pas ce matériel ») : la séance du jour s'adapte tout de suite. @param {{ onClose: () => void, me: Client }} p */
export function KitSheet({ onClose, me }) {
  return html`<${Sheet} open=${true} onClose=${onClose} title="Ton matériel">
    <${KitPicker} me=${me} onPicked=${onClose} />
  <//>`;
}

/* ================= Arrêter là, quitter ================= */

/** Pourquoi s'arrêter avant la fin (EQ-13) : la raison part dans le suivi du coach. « J'avais mal » ouvre « J'ai mal ». */
export const STOP_REASONS = [
  { value: "douleur", label: "J'avais mal" },
  { value: "dur", label: "C'était trop dur" },
  { value: "peur", label: "J'avais peur de mal faire" },
  { value: "temps", label: "Plus le temps" },
  { value: "autre", label: "Autre chose" },
];

/**
 * Ce qui reste noté quand on s'arrête : « Tes 6 séries restent notées, ton échauffement aussi », « Ta série reste
 * notée », « Ton échauffement reste noté » (rien d'autre). @param {number} sets séries de travail @param {string|null} warm
 */
export function keptWords(sets, warm) {
  const own = warm === "mobilité" ? "ta mobilité" : "ton échauffement";
  if (sets <= 0) return warm ? `${own[0].toUpperCase()}${own.slice(1)} reste ${warm === "mobilité" ? "notée" : "noté"}` : "Rien n'est noté";
  const main = sets > 1 ? `Tes ${sets} séries restent notées` : "Ta série reste notée";
  return warm ? `${main}, ${own} aussi` : main;
}

/**
 * « Arrêter là » avec des séries notées (EQ-13) : pourquoi, en un geste (facultatif), et un mot pour le coach. La
 * raison et le mot partent dans son suivi ; « J'avais mal » ouvre « J'ai mal » (le même chemin que pendant la
 * séance). Un mot qui décrit un signe grave suit le chemin de l'alerte (écran d'arrêt) ; un mot d'alerte (« la tête qui
 * tourne ») a sa conduite sous le champ, tout de suite (health-said.js, ELV-03). Téléphone d'un élève invité
 * (rien ne part chez le coach, EQ-15) : la raison et le mot sont gardés ici, et l'écran le dit une fois.
 * @param {{ onClose: () => void, onPain: () => void, onStopped: (token: World, why: string|null, told: boolean) => void,
 *   me: Client, w: World, logId: string, setsDone: number, warm?: string|null, mode: 'demo'|'suivi'|'solo' }} p
 * `setsDone` : séries de travail notées ; `warm` : « échauffement » ou « mobilité » s'il en est noté (dit à part, NE-06).
 */
export function StopSheet({ onClose, onPain, onStopped, me, w, logId, setsDone, warm = null, mode }) {
  const toast = useToast();
  const stop = useStopScreen();
  const coach = mode !== "solo" ? w.coach : null;
  const reach = !!coach && coachReceives(w);
  const [why, setWhy] = useState(/** @type {string|null} */ (null));
  const [note, setNote] = useState("");
  const typed = coach ? note.trim() : "";
  const mother = E.isMother(me), read = healthRead(typed, mother), danger = read && read.kind === "danger" ? read : null;
  const dangerBox = useReveal(!!danger, { atMount: false, keepField: true });
  const go = () => {
    const at = Date.now();
    if (danger) {
      stop(stopFor(danger.danger, typed, mother), danger.before ? "repos" : "seance");
      store.update("Alerte signalée", x => alertWorld(x, { clientId: me.id, kind: danger.danger, note: typed, logId, source: "texte" }, at), { undoable: false });
      onClose();
      return;
    }
    const token = store.update("Séance arrêtée", x => E.abandonSession(x, { clientId: me.id, logId, why: why || undefined, note: typed || undefined }, at));
    if (!token) { toast("Impossible d'arrêter la séance.", { tone: "danger" }); return; }
    haptic("ok");
    onStopped(token, why, reach && !!(why || typed));
  };
  return html`<${Sheet} open=${true} onClose=${onClose} title="Arrêter là ?"
    footer=${html`<${Button} kind="secondary" onClick=${onClose}>Continuer la séance<//><${Button} icon=${danger ? "shield-alert" : "circle-pause"} kind=${danger ? "danger" : "primary"} onClick=${go}>${danger ? "Arrêter et signaler" : "Arrêter là"}<//>`}>
    <div class="stack" style="--gap:16px">
      <p class="sub">${keptWords(setsDone, warm)} : ce que tu as fait compte.</p>
      <div>
        <div class="sa-q">Pourquoi tu t'arrêtes ? <span class="sa-q-word">${coach && !reach ? "Facultatif, gardé avec ta séance" : "Facultatif"}</span></div>
        <div class="sa-reasons" role="group" aria-label="Pourquoi tu t'arrêtes">
          ${STOP_REASONS.map(r => html`<${Chip} key=${r.value} pressed=${why === r.value} onClick=${() => (r.value === "douleur" ? onPain() : setWhy(why === r.value ? null : r.value))}>${r.label}<//>`)}
        </div>
      </div>
      ${coach && html`<div>
        ${reach
          ? html`<div class="sa-q">Un mot pour ${coach.firstName} ? <span class="sa-q-word">Facultatif</span></div>`
          : html`<div class="sa-q">Un mot ? <span class="sa-q-word">Facultatif, gardé sur ce téléphone</span></div>`}
        <${TextArea} value=${note} onInput=${setNote} rows=${2} maxLength=${500} label=${reach ? `Un mot pour ${coach.firstName}` : "Un mot sur ta séance"} placeholder="Ce qui s'est passé…" />
        ${danger && html`<p class="small sa-danger-hint" role="status" ref=${dangerBox}><${Icon} name="triangle-alert" size=${16} />
          <span>Ce que tu décris peut être sérieux : « Arrêter et signaler » arrête la séance${coachHears(w) ? ` et prévient ${coach.firstName}` : ""}.</span></p>`}
        ${read && !danger && html`<div class="sa-said" role="status"><${HealthSaid} key=${read.kind} me=${me} text=${typed} read=${read} link=${{ logId }} /></div>`}
      </div>`}
      ${coach && !reach && html`<p class="small muted">${notReceivedLine(w, coach.firstName)}</p>`}
    </div>
  <//>`;
}

/**
 * Quitter sans rien de noté (ED-20) : séance lancée par erreur, ou pas le moment. Une seule façon de partir (EL1-24) : la séance ne compte
 * pas et reste à faire ; « la garder » ou « l'annuler » revenait au même pour l'élève.
 * @param {{ onClose: () => void, onLeave: () => void }} p
 */
export function LeaveSheet({ onClose, onLeave }) {
  return html`<${Sheet} open=${true} onClose=${onClose} title="Quitter la séance ?">
    <div class="stack" style="--gap:10px">
      <p class="sub">Rien n'est encore noté : elle reste à faire, quand tu veux.</p>
      <${Button} block icon="arrow-right" onClick=${onClose}>Continuer la séance<//>
      <${Button} block kind="secondary" icon="chevron-left" onClick=${onLeave}>Quitter<//>
    </div>
  <//>`;
}

/* ================= Les mots du sport ================= */

/** Ce qu'on demande à l'assistant pour un mot absent du lexique ; une vraie question part telle quelle. @param {string} said */
export function askAbout(said) {
  const t = said.trim().replace(/\s+/g, " ").slice(0, 200);
  return /\?|^(?:comment|pourquoi|combien|quand|quel|est-ce|c'est quoi|qu'est|o[uù] )/i.test(t) ? cap(t) : `C'est quoi « ${t} » ?`;
}

/**
 * Petit lexique (ED-09, EQ-04), ouvert par le « ? » à côté de la cible, depuis l'aperçu de la séance et « Moi » : les mots de base,
 * et une recherche sur tous. Un mot absent part d'un toucher à l'assistant ; questions coupées par le coach : c'est à lui de le dire.
 * @param {{ onClose: () => void, w: World, base: string }} p
 */
export function WordsSheet({ onClose, w, base }) {
  const nav = useNav();
  const [said, setSaid] = useState("");
  const coach = w.coach ? w.coach.firstName : "", off = !!coach && E.rulesOf(w).assistant === "saisies";
  const found = said.trim() ? findWords(said) : SPORT_WORDS;
  return html`<${Sheet} open=${true} onClose=${onClose} title="Les mots du sport" size="full"
    footer=${html`<${Button} icon="check" onClick=${onClose}>J'ai compris<//>`}>
    <div class="stack" style="--gap:16px">
      <${SearchInput} value=${said} onInput=${setSaid} placeholder="Superset, poulie, ischios…" label="Chercher un mot du sport" />
      ${!said.trim() && html`<p class="small muted">Les mots de base. Tape le tien pour les autres : muscles, matériel, repas.</p>`}
      ${!found.length && html`<div class="stack" style="--gap:12px">
        <p class="small sub" role="status">Ce mot n'est pas dans la liste.${off ? ` Demande à ${coach} ce qu'il veut dire.` : ""}</p>
        ${!off && html`<${Button} kind="soft" block icon="sparkles" onClick=${() => { onClose(); nav.go(`${base}/assistant?q=${encodeURIComponent(askAbout(said))}`); }}>Demander à l'assistant<//>`}
      </div>`}
      ${found.length > 0 && html`<dl class="sa-words">
        ${found.map(x => html`<div key=${x.word} class="sa-words-row"><dt class="strong">${x.word}</dt><dd class="small sub">${x.text}</dd></div>`)}
      </dl>`}
    </div>
  <//>`;
}

/* ================= J'ai mal ================= */

/** Le bouton rouge en tête de « J'ai mal » : un seul geste, sans zone ni note ; « Urgence » d'abord (NE-02). */
export const ALERT_BUTTON = "Urgence\u00a0: malaise, douleur dans la poitrine, souffle anormal";

/**
 * Signe grave pendant la séance (bouton rouge, ou note qui en décrit un) : l'alerte au coach (K1) et la séance arrêtée,
 * jamais une douleur de zone ni un remplacement d'exercice. Pure : renvoie le monde suivant (le même si rien ne change).
 * @param {World} w @param {{ clientId: string, kind: import("../../engine/alerts.js").AlertKind, note?: string, logId?: string, id?: string, source?: 'texte'|'bouton' }} a @param {number} now
 */
export function alertWorld(w, a, now) {
  return E.reportAlert(w, { clientId: a.clientId, kind: a.kind, note: a.note || undefined, logId: a.logId, id: a.id, source: a.source }, now);
}

export { CHEST };

/**
 * Douleur pendant la séance : zone, intensité, note facultative. Aucune zone n'est cochée d'office : les zones
 * probables (exercice en cours, profil santé) passent en premier. En tête, le bouton rouge « Urgence : malaise, douleur
 * dans la poitrine, souffle anormal » : écran d'arrêt tout de suite, alerte au coach, séance arrêtée (« J'ai appuyé par
 * erreur », en bas de l'écran d'arrêt, la retire après une question : NE-02) ; il vaut pour trois signes, l'alerte ne dit donc
 * que ce qu'on sait (`signe`), et lequel se demande après l'écran d'arrêt (which-sign.js, ELV-10). La puce « Poitrine » et
 * une note qui décrit un signe grave suivent le même chemin ; un mot d'alerte (« la tête qui tourne ») a sa conduite sous le
 * champ, même sans zone ni intensité (health-said.js, ELV-03). Douleur forte (`E.isSeverePain` : 8/10 ou plus, ou signe
 * de blessure dans la note) : « Arrêter la séance », sans exercice de remplacement ; l'écran de séance passe seul à
 * « Séance arrêtée ».
 * `onStop` : venu de « Arrêter là › J'avais mal » (EQ-13) ; une fois la douleur notée, le résultat propose d'arrêter la
 * séance (raison « douleur » transmise au coach) ou de continuer. Douleur forte et signe grave : le même chemin qu'ailleurs.
 * `onEnd` : « J'ai mal » en pleine séance ; le résultat propose aussi d'arrêter la séance (EN-03), en secondaire.
 * `withdrawn` : rouverte après « J'ai appuyé par erreur » sur l'écran d'urgence (NE-02) : la phrase du retrait.
 * @param {{ onClose: () => void, item: PlanItem|null, me: Client, w: World, plan: TodayPlan, mode: 'demo'|'suivi'|'solo', onStop?: () => void, onEnd?: () => void, withdrawn?: string }} p
 */
export function PainSheet({ onClose, item, me, w, plan, mode, onStop, onEnd, withdrawn }) {
  const toast = useToast(), confirm = useConfirm();
  const stop = useStopScreen();
  const coach = mode !== "solo" ? w.coach : null;
  // Le coach reçoit-il ce qui est noté ici ? Sinon (élève invité, EQ-15), rien ne dit qu'il est prévenu.
  const reach = !!coach && coachReceives(w), tells = coach && coachHears(w) ? ` et prévient ${coach.firstName}` : "";
  const R = E.rulesOf(w, me.id);
  const [zone, setZone] = useState(/** @type {string|null} */ (null));
  const [score, setScore] = useState(/** @type {number|null} */ (null));
  const [note, setNote] = useState("");
  const [result, setResult] = useState(/** @type {PainResult|null} */ (null));
  const healthZones = me.health && Array.isArray(me.health.zones) ? me.health.zones.map(z => z && z.zone).filter(Boolean) : [];
  const likely = [...(item ? item.zones : []), ...healthZones];
  const rank = (/** @type {string} */ id) => { const i = likely.indexOf(id); return i < 0 ? likely.length : i; };
  const zones = [...ZONES].sort((a, b) => rank(a.id) - rank(b.id));
  const typed = note.trim();
  // Déjà noté aujourd'hui : une autre zone s'ajoute, la même zone change de note ; rien d'autre ne bouge (VE-04).
  const known = E.painListOf(plan.readiness);
  const same = zone ? known.find(p => p.zone === zone) || null : null;
  const chest = zone === CHEST;
  const mother = E.isMother(me), read = noteRead(zone, typed, mother), said = read && read.kind === "danger" ? read : null;
  const danger = chest ? { kind: /** @type {import("../../ai/safety.js").DangerKind} */ ("coeur"), before: false } : said ? { kind: said.danger, before: !!said.before } : null;
  const severe = !danger && !!zone && score !== null && E.isSeverePain(score, typed || (same ? same.note : ""));
  // Le bouton du bas vient de changer : sa raison se voit aussitôt (elle naissait sous le champ, derrière lui).
  const dangerBox = useReveal(danger ? (chest ? "poitrine" : "mots") : "", { atMount: false, keepField: true }), severeBox = useReveal(severe, { atMount: false, keepField: true });
  /**
   * Écran d'arrêt d'abord, puis l'alerte (séance arrêtée). La feuille se ferme : l'écran de séance montre ensuite
   * « Séance arrêtée ». @param {import("../../engine/alerts.js").AlertKind} kind @param {import("../../ui/screen.js").StopKind} screen @param {string} [text]
   * @param {'texte'|'bouton'} [source] "bouton" : le bouton rouge (« J'ai appuyé par erreur » possible sur l'écran d'urgence) ;
   *   "texte" : la note l'a dit (« Ce n'était pas un signe chez moi » possible ensuite) @param {boolean} [before] raconté après coup
   */
  const raise = (kind, screen, text, source, before = false) => {
    const button = source === "bouton";
    const at = Date.now();
    const logId = plan.log ? plan.log.id : undefined;
    const id = `alert_${me.id}_${at.toString(36)}`;
    // Bouton rouge : « J'ai appuyé par erreur » en bas de l'écran d'urgence (NE-02).
    stop(screen, before ? "repos" : "seance", button ? { onMistake: undoPress({ me, id, logId, coach: coach ? coach.firstName : null, reach, toast }), note: MISTAKE_NOTE } : undefined);
    store.update("Alerte signalée", x => alertWorld(x, { clientId: me.id, kind, note: text, logId, id, source }, at), { undoable: false });
    onClose();
  };
  const send = () => {
    if (danger) { raise(danger.kind, stopFor(danger.kind, typed, mother), chest ? ["Douleur dans la poitrine pendant la séance.", typed].filter(Boolean).join(" ") : painAlertNote(zone, score, typed), chest ? undefined : "texte", danger.before); return; }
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
    const prudent = !!after && after.mode === "prudente" && before.mode !== "prudente";
    if (sc === 0) { onClose(); toast("Tant mieux ! C'est noté.", { icon: "activity", undo: () => store.revert(token) }); return; }
    setResult({ above: !!after && E.painListOf(after.readiness).some(p => p.zone === z && E.isSignal(p, R.painThreshold)), changes, prudent, prudentText: prudent ? prudentWords(before, after) : undefined, consult: after ? after.consult : undefined, zone: z, score: sc });
  };
  /**
   * Fermer (croix, fond, « Annuler ») avec une douleur déjà posée : l'app demande, elle ne la perd pas sans un mot (ELV-05).
   */
  const leave = async () => {
    if (!danger && !(zone && score)) { onClose(); return; }
    const ok = await confirm({ title: danger ? "Rien n'est encore signalé" : "Noter cette douleur ?", confirmLabel: danger ? "Arrêter et signaler" : "La noter", cancelLabel: "Ne rien noter",
      text: danger ? "Ce que tu décris peut être sérieux : « Arrêter et signaler » affiche les numéros d'urgence." : `${cap(E.zoneTon(/** @type {string} */ (zone)))}, ${score}/10 : rien n'est encore noté.` });
    if (ok) send(); else onClose();
  };
  if (result) return html`<${PainResultSheet} onClose=${onClose} result=${result} coach=${coach} w=${w} note=${note} onStop=${onStop} onEnd=${onEnd} setsDone=${plan.log && Array.isArray(plan.log.sets) ? plan.log.sets.length : 0} session=${plan.name} />`;
  const stopBtn = !!danger || severe;
  return html`<${Sheet} open=${true} onClose=${leave} title="J'ai mal"
    footer=${html`<${Button} kind="secondary" onClick=${leave}>Annuler<//><${Button} icon=${stopBtn ? "shield-alert" : "check"} kind=${stopBtn ? "danger" : "primary"} class=${stopBtn ? "sa-alert-go" : undefined} disabled=${!stopBtn && (!zone || score === null)} onClick=${send}>${danger ? "Arrêter et signaler" : severe ? "Arrêter la séance" : "Signaler"}<//>`}>
    <div class="stack" style="--gap:16px">
      ${withdrawn && html`<${Notice} tone="info" icon="undo-2">${withdrawn} Si tu as mal quelque part, dis-le ici.<//>`}
      <button type="button" class="btn danger block sa-alert-btn" onClick=${() => raise("signe", "autre", undefined, "bouton")}>
        <${Icon} name="shield-alert" /><span>${ALERT_BUTTON}</span>
      </button>
      ${known.length > 0 && html`<p class="small sub sa-p">Déjà noté aujourd'hui : ${known.map(p => `${zoneWord(p.zone)}\u00a0${p.score}/10`).join(", ")}. Tu as mal ailleurs ? Choisis l'endroit : ce qui est noté reste noté.</p>`}
      <div>
        <div class="sa-q">Où ?</div>
        <${ZonePick} zones=${zones} value=${zone} onPick=${(/** @type {string|null} */ z, /** @type {string|undefined} */ from) => { setZone(z); if (score === 0) setScore(null); if (z && from && !note.trim()) setNote(alsoWords(from)); }} />
      </div>
      ${!chest && html`<div>
        <div class="sa-q">À quel point ? <span class="sa-q-word">${score === null ? (same ? `${same.score}/10 tout à l'heure. Et maintenant ?` : "De 1 (gêne légère) à 10 (très forte)") : score === 0 ? "Aucune douleur" : `${score}/10 · ${painWord(score)}`}</span></div>
        <${PainScale} score=${score} onPick=${setScore} none=${!!same} />
      </div>`}
      <div>
        <div class="sa-q">${reach && coach ? `Un mot pour ${coach.firstName} ?` : "Un mot ?"} <span class="sa-q-word">${reach ? "Facultatif" : "Facultatif, gardé avec ta douleur"}</span></div>
        <${TextArea} value=${note} onInput=${setNote} rows=${2} maxLength=${500} label="Note sur la douleur" placeholder="Depuis quand, quel mouvement…" />
        ${danger && html`<p class="small sa-danger-hint" role="status" ref=${dangerBox}><${Icon} name="triangle-alert" size=${16} />
          <span>${chest ? "Une douleur dans la poitrine pendant l'effort doit être prise au sérieux" : "Ce que tu décris peut être sérieux"} : « Arrêter et signaler » arrête la séance${tells}.</span></p>`}
        ${read && !danger && html`<div class="sa-said" role="status"><${HealthSaid} key=${read.kind} me=${me} text=${typed} read=${read} link=${{ logId: plan.log ? plan.log.id : undefined }} /></div>`}
        ${severe && html`<p class="small sa-danger-hint" role="status" ref=${severeBox}><${Icon} name="triangle-alert" size=${16} />
          <span>Une douleur aussi forte est un signal d'arrêt : « Arrêter la séance » l'arrête, sans exercice de remplacement${tells && `,${tells}`}.</span></p>`}
      </div>
    </div>
  <//>`;
}

/**
 * @typedef {{above:boolean, changes:string[], prudent:boolean, prudentText?:string, consult?:string, zone:string, score:number}} PainResult
 * prudentText : ce que la séance prudente change vraiment (`prudentWords`, EN-04).
 */

/**
 * Douleur notée : ce qui change dans la séance. Après « Signaler », et aussi quand la douleur arrive d'ailleurs
 * (direct de la démo) : le téléphone montre alors la même chose. Avec `onStop` (venu de « Arrêter là ») : arrêter la
 * séance est le geste principal, continuer reste possible. Avec `onEnd` (« J'ai mal » en pleine séance) : dès que la
 * fiche dit d'arrêter si ça empire (« Ce qui doit t'alerter »), « Arrêter la séance » en secondaire, qui mène à la même
 * fin que « Arrêter là › J'avais mal » (EN-03). « Continuer la séance » (`sa-safe`) arrive là où était « Signaler »
 * (à droite, ou en bas quand les boutons passent l'un sous l'autre) : un double toucher sur « Signaler » ne peut pas
 * arrêter la séance (NE-03). Ce que le coach sait n'est dit que s'il reçoit vraiment ce
 * qui est noté ici ; sinon (élève invité, EQ-15, P2-8), une ligne le dit et le message est déjà écrit : un toucher
 * l'envoie par SMS ou WhatsApp (l'élève choisit le contact).
 * Une note qui parle d'un signe (« et la tête qui tourne », ELV-03) : sa conduite d'abord ; arrêter devient le geste principal,
 * et rien n'invite à continuer.
 * @param {{ onClose: () => void, result: PainResult, coach: import("../../lib/types.js").Coach|null|undefined, w: World, note: string, onStop?: () => void,
 *   onEnd?: () => void, setsDone?: number, session?: string }} p
 */
export function PainResultSheet({ onClose, result, coach, w, note, onStop, onEnd, setsDone = 0, session }) {
  useSync(); // le réseau revient ou s'en va pendant la lecture : la phrase suit
  // Là où l'écran dirait que le coach est prévenu (douleur au-dessus du seuil, note, arrêt) : la vérité, une fois. Sans réseau, rien
  // n'est parti (EL1-03) ; une petite douleur avec un mot ne presse pas : la ligne seule, sans les boutons pour prévenir soi-même.
  const hears = !!coach && coachHears(w), says = result.above || !!note.trim() || !!onStop;
  const unreached = !!coach && !hears && says ? awareLine(w, coach.firstName) : "", calm = !result.above && !onStop && coachLater(w);
  const me = w.me ? w.clients.find(c => c.id === w.me.clientId) : null;
  const read = noteRead(result.zone, note, E.isMother(me)), alarm = isAlarm(read), halt = onStop || (alarm ? onEnd : undefined);
  const toSend = unreached && coach ? painReachText(coach.firstName, me ? me.firstName : undefined,
    { where: E.zoneAu(result.zone), score: result.score, session, note }) : "";
  // « Ce qui doit t'alerter » (« Arrête… ») : arrêter la séance se fait aussi d'ici.
  const warn = result.above || result.score >= 3;
  const end = !halt && warn && onEnd ? onEnd : null;
  return html`<${Sheet} open=${true} onClose=${onClose} title="C'est noté"
    footer=${halt
      ? html`<${Button} kind="secondary" class="sa-safe" onClick=${onClose}>${alarm ? "Ça va mieux, je continue" : "Continuer la séance"}<//><${Button} icon="circle-pause" onClick=${halt}>Arrêter la séance<//>`
      : end
        ? html`<${Button} icon="arrow-right" class="sa-safe" onClick=${onClose}>Continuer la séance<//><${Button} kind="secondary" icon="circle-pause" onClick=${end}>Arrêter la séance<//>`
        : html`<${Button} icon="arrow-right" onClick=${onClose}>Continuer la séance<//>`}>
    <div class="stack" style="--gap:12px">
      ${me && read && html`<div class="sa-said" role="status"><${HealthSaid} me=${me} text=${note} read=${read} /></div>`}
      <div class="sa-painres">
        <span class=${cx("sa-painres-ico", result.above ? "warn" : "ok")} aria-hidden="true"><${Icon} name=${result.above ? "shield-alert" : "circle-check"} /></span>
        <div class="grow"><div class="strong">${painWord(result.score)} ${E.zoneAu(result.zone)} · ${result.score}/10</div>
          <div class="small sub">${onStop ? "T'arrêter quand ça fait mal, c'est le bon réflexe. Ce que tu as fait compte."
            : result.above ? "Ta séance s'adapte tout de suite." : alarm ? "Ta douleur est notée avec ta séance." : "Continue en écoutant tes sensations. Si ça augmente, arrête l'exercice et dis-le ici."}</div></div>
      </div>
      ${result.above && (result.changes.length
        ? html`<div><div class="eyebrow sa-sheet-eyebrow">${onStop ? "Si tu continues" : "Ce qui change"}</div><ul class="sa-list">${result.changes.map(c => html`<li key=${c}>${c}</li>`)}</ul></div>`
        : html`<p class="small sub">${result.prudent ? result.prudentText || "Ta séance passe en mode prudent : pas de poids en plus aujourd'hui." : `Aucun exercice restant ne sollicite ${E.zoneLe(result.zone)}.`}</p>`)}
      ${result.above && hears && html`<${Notice} tone="info" icon="message-circle">${coach.firstName} est au courant.<//>`}
      ${!result.above && hears && note.trim() && html`<p class="small muted">Ta note est partie chez ${coach.firstName}.</p>`}
      ${onStop && hears && html`<p class="small muted">Si tu arrêtes, ${coach.firstName} verra que c'est à cause d'une douleur.</p>`}
      ${unreached && calm && html`<p class="small muted">${unreached}</p>`}
      ${unreached && !calm && html`<div class="stack" style="--gap:8px"><${Notice} tone="warn" icon="smartphone">${unreached}<//>
        ${coach && html`<${ReachButtons} coach=${coach.firstName} text=${toSend} soft />`}</div>`}
      ${warn && html`<div class="sa-howto-box warn"><div class="sa-howto-k"><${Icon} name="triangle-alert" size=${16} />Ce qui doit t'alerter</div><p>${E.painAdvice(result.zone).watch}</p></div>`}
      ${result.consult && html`<${Notice} tone="warn">${result.consult}<//>`}
      ${end && html`<p class="small sub sa-painres-end"><${Icon} name="circle-pause" size=${16} /><span>${setsDone > 0
        ? "Tu préfères t'arrêter là ? « Arrêter la séance » : ce que tu as fait reste noté."
        : "Tu préfères t'arrêter là ? « Arrêter la séance » : ta séance reste à faire un autre jour."}</span></p>`}
    </div>
  <//>`;
}

/**
 * Les mots d'une alerte partie d'une douleur : l'endroit et la note, puis ceux de l'élève (« Douleur au bas du dos, 6/10. Et j'ai
 * plus de force dans la jambe »). Sans l'endroit, le coach lirait la moitié du signe.
 * @param {string|null} zone @param {number|null} score @param {string} text
 */
export const painAlertNote = (zone, score, text) => (zone && zone !== CHEST ? `Douleur ${E.zoneAu(zone)}${score ? `, ${score}/10` : ""}. ${cap(text)}` : text);

/* ================= Comment faire ? ================= */

/** Libellé du lien vers la démo vidéo du coach (K4) : « Voir la démo de Léa », « Voir la démo » sans coach. @param {string|null|undefined} coach */
export const videoLabel = coach => (coach ? `Voir la démo ${E.deNom(coach)}` : "Voir la démo");

/**
 * Dessin du geste (EQ-27, ED-31) : position de départ et d'arrivée côte à côte, avec leur légende. Le trait suit la
 * couleur du texte (thème clair ou sombre) ; les objets (mur, chaise, banc) sont en gris, ce qui se tient en main en
 * couleur. Pour les lecteurs d'écran, une phrase : les consignes écrites disent le reste.
 * @param {{ drawing: import("../../domain/beginner.js").Drawing, name: string, small?: boolean }} p
 */
export function Figure({ drawing, name, small }) {
  const caps = drawing.caps;
  return html`<div class=${cx("sa-fig", small && "small")} role="img" aria-label=${`Dessin ${E.deEx(name)} : ${caps.join(", puis ")}.`}>
    ${drawing.poses.map((pose, i) => html`${i > 0 && html`<span class="sa-fig-arrow" aria-hidden="true"><${Icon} name="arrow-right" size=${small ? 14 : 18} /></span>`}
      <div class="sa-fig-one" key=${i} aria-hidden="true">
        <svg viewBox="0 0 120 100" class="sa-fig-svg" focusable="false">
          <path class="sa-fig-floor" d="M4 94H116" />
          ${(pose.o || []).map((d, k) => html`<path key=${`o${k}`} class="sa-fig-prop" d=${d} />`)}
          ${(pose.c || []).map((d, k) => html`<path key=${`c${k}`} class="sa-fig-cable" d=${d} />`)}
          ${(pose.f || []).map((pt, k) => html`<polyline key=${`f${k}`} class="sa-fig-far" points=${pt} />`)}
          ${pose.n.map((pt, k) => html`<polyline key=${`n${k}`} class="sa-fig-body" points=${pt} />`)}
          <circle class="sa-fig-head" cx=${pose.h[0]} cy=${pose.h[1]} r="7" />
          ${(pose.w || []).map(([x, y], k) => html`<rect key=${`w${k}`} class="sa-fig-w" x=${x - 3} y=${y - 6} width="6" height="12" rx="2" />`)}
          ${(pose.d || []).map(([x, y], k) => html`<circle key=${`d${k}`} class="sa-fig-disc" cx=${x} cy=${y} r="9" />`)}
          ${(pose.g || []).map(([x, y], k) => html`<circle key=${`g${k}`} class="sa-fig-grip" cx=${x} cy=${y} r="3.5" />`)}
        </svg>
        ${!small && html`<span class="sa-fig-cap xs">${caps[i] || ""}</span>`}
      </div>`)}
  </div>`;
}

/**
 * « Comment faire ? » : le dessin du geste (départ, arrivée), 2 ou 3 consignes, l'erreur fréquente, à quoi sert
 * l'exercice (fiche chargée à la demande, K14), un repère « dans le doute », et le lien vers la démo vidéo du coach
 * quand il y en a une (K4, nouvel onglet).
 * `why` : d'où vient sa cible du jour (« Toutes tes séries à 12 répétitions la dernière fois : +2 kg. »).
 * @param {{ onClose: () => void, item: PlanItem, video?: string, coach?: string|null, why?: string }} p
 */
export function HowToSheet({ onClose, item, video, coach, why }) {
  const id = item.exerciseId || "";
  const [how, setHow] = useState(/** @type {undefined|null|import("../../domain/howto.js").HowTo} */ (undefined));
  useEffect(() => {
    let live = true;
    // La fiche (70 ko) n'est chargée qu'à la première ouverture, jamais au démarrage.
    import("../../domain/howto.js").then(m => { if (live) setHow(m.howTo(id)); }, () => { if (live) setHow(null); });
    return () => { live = false; };
  }, [id]);
  const ex = getExercise(id);
  const drawing = drawingOf(id);
  const doubt = ex && ex.load === "charge" ? "Dans le doute : fais-le sans poids, devant un miroir." : "Dans le doute : fais-le lentement, devant un miroir.";
  return html`<${Sheet} open=${true} onClose=${onClose} title=${item.name}
    footer=${html`<${Button} icon="check" onClick=${onClose}>J'ai compris<//>`}>
    <div class="stack sa-howto" style="--gap:14px" aria-busy=${how === undefined ? "true" : undefined}>
      ${drawing && html`<${Figure} drawing=${drawing} name=${item.name} />`}
      ${how === undefined && html`<p class="small muted">Un instant…</p>`}
      ${how && html`<ol class="sa-howto-steps">${how.steps.map(t => html`<li key=${t}>${t}</li>`)}</ol>
        <div class="sa-howto-box warn"><div class="sa-howto-k"><${Icon} name="triangle-alert" size=${16} />L'erreur fréquente</div><p>${how.mistake}</p></div>
        <div class="sa-howto-box"><div class="sa-howto-k"><${Icon} name="target" size=${16} />À quoi ça sert</div><p>${how.why}</p></div>`}
      ${how === null && (ex && ex.cue || !video) && html`<p class="sub">${ex && ex.cue ? ex.cue : coach ? `Pas encore de fiche pour cet exercice : demande à ${coach} comment le faire.` : "Pas encore de fiche pour cet exercice."}</p>`}
      ${why && html`<div class="sa-howto-box"><div class="sa-howto-k"><${Icon} name="trending-up" size=${16} />Ta cible du jour</div>${[why].flat().map(t => html`<p key=${t}>${t}</p>`)}</div>`}
      ${(how || drawing) && html`<p class="sa-howto-tip small"><${Icon} name="info" size=${16} /><span>${doubt}</span></p>`}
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
  const confirm = useConfirm();
  const ex = getExercise(s.exerciseId || item.exerciseId);
  const kgWord = level === "essentiel" ? "Poids" : "Charge";
  const [v, setV] = useState({ reps: s.reps, kg: s.kg, sec: s.sec, m: s.m, feel: s.feel, rir: s.rir });
  const showKg = typeof s.kg === "number" || (!!ex && ex.load === "charge");
  /** @param {any} patch */
  const set = patch => setV(x => ({ ...x, ...patch }));
  const save = async () => {
    /** @type {any} */
    const patch = {};
    for (const k of ["reps", "kg", "sec", "m", "feel", "rir"]) if (/** @type {any} */ (v)[k] !== /** @type {any} */ (s)[k]) patch[k] = /** @type {any} */ (v)[k] === undefined ? null : /** @type {any} */ (v)[k];
    if (!Object.keys(patch).length) { onClose(); return; }
    // Un chiffre étonnant (999 répétitions, 200 kg au lieu de 20) : on demande avant d'enregistrer (EQ-22).
    const odd = oddValues(v, s, isPerHand(s.exerciseId || item.exerciseId || ""), "note");
    if (odd && !(await confirm({ title: odd.title, text: odd.text, confirmLabel: "Oui, c'est bien ça", cancelLabel: "Corriger" }))) return;
    onSave(patch);
  };
  return html`<${Sheet} open=${true} onClose=${onClose} title=${title || `${item.name} · série ${s.set}`}
    footer=${html`<${Button} kind="danger-soft" icon="trash-2" onClick=${onDelete}>Supprimer<//><${Button} icon="check" onClick=${save}>Enregistrer<//>`}>
    <div class="stack" style="--gap:14px">
      <p class="small muted">Notée : <span class="tnum">${setText(s)}</span>${isRecord(s) ? " · record" : ""}</p>
      ${typeof v.reps === "number" && html`<div class="sa-field"><span class="sa-field-k">Répétitions</span>
        <${NumField} value=${v.reps} onChange=${(/** @type {number} */ x) => set({ reps: Math.round(x) })} step=${1} min=${0} max=${999} unit="rép." label="Répétitions" decimals=${0} /></div>`}
      ${showKg && html`<div class="sa-field"><span class="sa-field-k">${kgWord}</span>
        <${NumField} value=${typeof v.kg === "number" ? v.kg : null} onChange=${(/** @type {number} */ x) => set({ kg: x })} step=${E.incrementFor(ex || null)} min=${0} max=${500} unit="kg" label=${kgWord} decimals=${2} /></div>`}
      ${typeof v.sec === "number" && html`<div class="sa-field"><span class="sa-field-k">Durée</span>
        <${NumField} value=${v.sec} onChange=${(/** @type {number} */ x) => set({ sec: Math.round(x) })} step=${5} min=${0} max=${36000} unit="s" label="Durée en secondes" decimals=${0} /></div>`}
      ${typeof v.m === "number" && html`<div class="sa-field"><span class="sa-field-k">Distance</span>
        <${NumField} value=${v.m} onChange=${(/** @type {number} */ x) => set({ m: Math.round(x) })} step=${10} min=${0} max=${100000} unit="m" label="Distance en mètres" decimals=${0} /></div>`}
      ${(typeof v.reps === "number" || typeof v.sec === "number") && html`<div class="sa-field"><span class="sa-field-k">${level === "expert" ? "En réserve" : "Ressenti"}</span>
        <${FeelPicker} level=${level} s=${/** @type {any} */ ({ ...s, feel: v.feel, rir: v.rir })} onFeel=${set} /></div>`}
    </div>
  <//>`;
}
