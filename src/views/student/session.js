// @ts-check
/* Séance guidée (`…/seance/:id`, id = séance du programme ou « aujourdhui »). Écran immersif, sans onglets.
   Avant : la séance du jour et pourquoi elle est ainsi ; une douleur forte ou un signe grave d'un jour d'avant, sans
   nouvelles, se demande d'abord (VE-01). Pendant : une chose à la fois (session-run.js).
   Après : récapitulatif, effort ressenti, mot au coach, puis félicitations (session-end.js).
   Tout geste est une commande du moteur, écrite tout de suite : fermer, recharger ou revenir deux heures plus tard
   reprend exactement là où on en était. */
import { html, useEffect, useMemo, useState } from "../../lib/html.js";
import { useWorld, useNow } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { setBusy } from "../../lib/busy.js";
import { plural } from "../../lib/format.js";
import * as E from "../../engine/index.js";
import { describeBlock, findItem, videoUrlOf } from "../../domain/program.js";
import { getExercise, EQUIPMENT } from "../../domain/exercises.js";
import { plainOf } from "../../domain/beginner.js";
import { Button, Card, Badge, Notice, Empty, TopBar, Status, Collapsible } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { More } from "../../ui/more.js";
import { linked } from "../../ui/linked.js";
import { targetText, prescText, progFor, kitWords, focusOf, noSessionYet, sessionEyebrow, exerciseCount, lightWords, lightSpared, lowerFirst } from "./session-plan.js";
import { useStart } from "./start.js";
import { StrongAsk, askPending } from "./today-follow.js";
import { ExamNotice } from "./exam-ask.js";
import { leadLine } from "./talk-words.js";
import { Running } from "./session-run.js";
import { HowToSheet, WordsSheet, KitSheet } from "./session-sheets.js";
import { Congrats, DoneToday, StoppedToday } from "./session-end.js";
import { ClearanceNotice, TalkNotice } from "./clearance.js";
import { useGuardTwice } from "./session-ui.js";
import { coachReceives, notReceivedLine } from "./coach-reach.js";
import { NB } from "./settings-words.js";
import { ShortPick, previewPath } from "./short-ask.js";

/** @typedef {import("../../engine/session.js").TodayPlan} TodayPlan */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").SessionLog} SessionLog */

/** Mode lisible : pastille icône + mot. `by` « reprise » : allégée après une coupure, rien ne fait mal ; « cycle » : pour ce que l'élève a noté. @param {string} m @param {string} [by] */
export function modeBadge(m, by) {
  if (by === "cycle" && (m === "prudente" || m === "legere")) return html`<${Status} tone="rose" icon=${m === "legere" ? "footprints" : "wand-sparkles"} label=${m === "legere" ? "Séance douce" : "Séance adaptée"} />`;
  if (m === "prudente" && by === "reprise") return html`<${Status} tone="info" icon="circle-play" label="Séance de reprise" />`;
  if (m === "prudente") return html`<${Status} tone="warn" icon="shield-alert" label="Séance prudente" />`;
  if (m === "legere") return html`<${Status} tone="info" icon="footprints" label="Séance légère" />`;
  if (m === "repos") return html`<${Status} tone="neutral" icon="bed" label="Repos" />`;
  return null;
}

/** Pourquoi cette cible (« Toutes tes séries à 12 répétitions la dernière fois : +2 kg. ») : au détail de l'exercice. @param {import("../../engine/session.js").PlanItem} it */
const whyOf = it => (it.blockType !== "mobilite" && it.target.kind !== "prevu" && it.target.why) || "";

/** Consigne de la bibliothèque pour un exercice du plan (note du coach d'abord). @param {{ exerciseId?: string, note?: string }} it */
const cueOf = it => (it.note ? it.note : (it.exerciseId && getExercise(it.exerciseId)?.cue) || "");

/** Matériel en mots pour l'aperçu (ED-10, EQ-04) : ce qui se remplace par ce qu'on a à la maison est dit. */
const GEAR_WORDS = /** @type {Record<string, string>} */ ({
  halteres: "Haltères (ou bouteilles d'eau)", tapis: "Tapis (ou serviette)", chaise: "Chaise", box: "Marche ou box",
});
/** Toujours là à la maison (le matériel « Rien de spécial ») : pas besoin de remplacer un exercice pour ça. */
const AT_HOME = new Set(["tapis", "chaise", "box", "baton"]);

/**
 * Ce qu'il faut pour la séance : le matériel des exercices du jour, dans l'ordre de la liste du matériel, puis ce qui
 * n'est pas du matériel mais se prévoit (« Table ou plan de travail (stable) », NE-12), toujours là à la maison.
 * @param {TodayPlan} plan @returns {{ id: string, label: string, home?: true }[]}
 */
export function gearOfPlan(plan) {
  const exs = plan.items.map(it => (it.exerciseId && getExercise(it.exerciseId)) || null);
  const need = new Set(exs.flatMap(e => (e ? e.equipment : [])));
  /** @type {{ id: string, label: string, home?: true }[]} */
  const out = EQUIPMENT.filter(e => need.has(e.id)).map(e => ({ id: e.id, label: GEAR_WORDS[e.id] || e.label }));
  for (const e of exs) if (e && e.setup && !out.some(g => g.label === e.setup)) out.push({ id: `appui-${e.id}`, label: e.setup, home: true });
  return out;
}

/** @param {string} path @param {string} base */
const routeId = (path, base) => decodeURIComponent((path.startsWith(base) ? path.slice(base.length) : path).split("/").filter(Boolean)[1] || "aujourdhui");

/** @param {{ base: string, mode: 'demo'|'suivi'|'solo' }} props */
export function SessionRunner({ base, mode }) {
  const w = useWorld();
  const nav = useNav();
  const planNow = useNow(30000);
  const me = w.clients.find(c => c.id === w.me.clientId) || null;
  const id = routeId(nav.path, base);
  /** @type {[{kind:'run'}|{kind:'done', logId:string, date:string}, any]} */
  const [phase, setPhase] = useState(/** @type {any} */ ({ kind: "run" }));
  useEffect(() => { setBusy("seance", true); return () => setBusy("seance", false); }, []);
  // Double toucher (NE-05) : pendant toute la séance, un second toucher au même endroit ne fait rien (`guardTwice`).
  useGuardTwice();
  const today = useMemo(() => (me ? E.todayFor(w, me.id, planNow) : null), [w, me && me.id, planNow]);

  if (!me || !today) {
    return html`<div class="scroll"><${TopBar} title="Séance" fallback=${base} /><div class="page">
      <${Empty} icon="user" title="Aucun profil élève" text="Choisis un élève dans le menu de la démo." /></div></div>`;
  }
  if (phase.kind === "done") return html`<${Congrats} base=${base} mode=${mode} me=${me} w=${w} logId=${phase.logId} date=${phase.date} />`;

  // Séance en cours : elle prime (une seule par jour).
  if (today.inProgress && today.log) {
    if (id !== "aujourdhui" && id !== today.log.sessionId) return html`<${OtherInProgress} base=${base} name=${today.log.name} />`;
    // Direct de la démo : la série que l'élève fait en ce moment (`world.live.cursor`), pour que l'écran la suive.
    const live = w.live && w.live.cursor && w.live.cursor.logId === today.log.id ? w.live.cursor : null;
    return html`<${Running} base=${base} mode=${mode} me=${me} w=${w} plan=${today} cursor=${live}
      onFinished=${(/** @type {string} */ logId, /** @type {string} */ date) => setPhase({ kind: "done", logId, date })} />`;
  }
  return html`<${BeforeStart} base=${base} mode=${mode} me=${me} w=${w} id=${id} today=${today} now=${planNow} />`;
}

/** Une autre séance est en cours. @param {{ base: string, name: string }} p */
function OtherInProgress({ base, name }) {
  const nav = useNav();
  return html`<div class="scroll"><${TopBar} title="Séance" fallback=${base} /><div class="page">
    <${Empty} icon="timer" title="Une séance est déjà en cours" text=${`${name} : reprends-la, ou termine-la avant d'en commencer une autre.`}
      action=${html`<${Button} icon="play" onClick=${() => nav.go(`${base}/seance/aujourdhui`, { replace: true })}>Reprendre ${name}<//>`} />
  </div></div>`;
}

/**
 * Nombre d'exercices d'une séance, l'échauffement ou la mobilité à part : « 3 exercices + échauffement » (version courte :
 * express, découverte, comme l'annonce son encadré « l'échauffement, puis 3 exercices »), « 5 exercices + mobilité »
 * (séance entière), "" sans exercice (marche et mobilité). Le même compte que l'en-tête de la séance, la fin de séance,
 * Séances et la fiche du coach (`exerciseCount`, `E.exercisesWords`, EN-07, NE-07).
 * @param {{ items: { blockType: string, sets: unknown[], done: number }[], express?: boolean }} plan
 */
export function shortCount(plan) {
  const ec = exerciseCount(plan);
  return E.exercisesWords({ exercises: ec.total, warm: ec.warm });
}

/**
 * Avant de commencer : ce que la séance contient, et « Commencer ». Le rare (matériel, mots du sport, séance normale) est dans « ⋯ ».
 * @param {{ base: string, mode: 'demo'|'suivi'|'solo', me: Client, w: World, id: string, today: TodayPlan, now: number }} p
 */
function BeforeStart({ base, mode, me, w, id, today, now }) {
  const nav = useNav();
  const [override, setOverride] = useState(/** @type {'normale'|null} */ (null));
  const [sheet, setSheet] = useState(/** @type {null|{kind:'howto', item: import("../../engine/session.js").PlanItem}|{kind:'words'}|{kind:'kit'}} */ (null));
  const go = useStart({ w, me, now, base });
  const chosen = id !== "aujourdhui" ? id : undefined;
  const full = useMemo(() => (chosen || override ? E.todayFor(w, me.id, now, { sessionId: chosen, mode: override || undefined }) : today), [w, me.id, now, chosen, override, today]);
  // Faute de temps : la version courte, si cette séance en a une (short-ask.js).
  const brief = useMemo(() => E.shortVersion(w, me.id, now, { sessionId: chosen, mode: override || undefined }), [w, me.id, now, chosen, override]);
  const short = !!brief && nav.params.court === "1", plan = short ? brief : full;
  const check = E.canStartSession(w, me.id, now, chosen);
  const program = E.programFor(w, me.id);
  const coach = mode !== "solo" ? w.coach : null;
  const level = me.level || "essentiel";
  // Une douleur forte ou un signe grave d'un jour d'avant attend des nouvelles (VE-01) : la question est en tête, et revient
  // si on touche « Commencer » sans avoir répondu (start.js).
  const asking = !!plan && askPending(w, me, plan);

  // Alerte de sécurité (K1) ou douleur forte aujourd'hui : séance arrêtée ou annulée ; jamais « Continuer la séance ».
  if ((today.agenda.today.alert || today.agenda.today.painStop) && (!chosen || !check.ok)) {
    return html`<${StoppedToday} base=${base} me=${me} w=${w} today=${today} coach=${coach} />`;
  }
  // Déjà faite aujourd'hui : on montre ce qui a été fait (une autre séance reste possible, choisie dans Séances).
  const doneLog = today.log && today.log.status !== "en_cours" ? today.log : null;
  if (doneLog && (!check.ok || !chosen)) {
    return html`<${DoneToday} base=${base} me=${me} w=${w} log=${doneLog} date=${today.date} reason=${check.ok ? "" : check.why} more=${check.ok} />`;
  }
  if (!check.ok || !plan) {
    const noProgram = !program || !program.sessions || !program.sessions.length;
    return html`<div class="scroll"><${TopBar} title="Séance" fallback=${base} /><div class="page">
      <${Empty} icon=${noProgram ? "clipboard-list" : "calendar-x"} title=${noProgram ? (mode === "solo" ? "Choisis un programme" : "Ton programme arrive") : "Pas de séance possible"}
        text=${check.why || "Cette séance n'est pas disponible."}
        action=${noProgram && mode === "solo"
          ? html`<${Button} icon="settings" onClick=${() => nav.go(`${base}/moi?voir=programme`)}>Choisir un programme<//>`
          : html`<${Button} kind="secondary" icon="arrow-left" onClick=${() => nav.back(base)}>Retour<//>`} />
    </div></div>`;
  }
  // Repos (jour sans séance, ou malade) : on le dit, et on laisse faire la prochaine séance si l'élève y tient.
  if (!chosen && plan.kind === "repos") {
    const next = plan.agenda.next;
    return html`<div class="scroll"><${TopBar} title="Séance" fallback=${base} /><div class="page">
      <${Empty} icon=${plan.sick ? "heart" : "bed"} title=${plan.sick ? "Repos : prends soin de toi" : "Repos aujourd'hui"} text=${plan.why}
        action=${next && !plan.sick ? html`<${Button} kind="secondary" icon="list" onClick=${() => nav.go(`${base}/seance/${encodeURIComponent(next.sessionId)}`, { replace: true })}>Voir ${next.name}<//>` : null} />
    </div></div>`;
  }

  const nItems = plan.items.length;
  const essentiel = level === "essentiel";
  // Essentiel : ce que la séance travaille, sous son nom (« Séance A » seule ne dit rien, ED-26).
  const focus = essentiel && plan.mode !== "legere" && program && Array.isArray(program.sessions)
    ? focusOf(program.sessions.find(x => x && x.id === plan.sessionId), plan) : "";
  // Ce qu'il te faut (ED-10, EQ-04) : le matériel des exercices du jour, et ce qui se fait sans.
  const gear = gearOfPlan(plan);
  const kit = E.equipmentOf(me);
  const special = gear.some(g => !g.home && !AT_HOME.has(g.id));
  // Le mot du coach sur le programme (CP-06), à la première vraie séance du programme : pas sous une séance légère
  // (marche et mobilité, feu vert médical attendu), à qui ses charges et ses répétitions en réserve ne disent rien (P2-2).
  const days = E.daysOf(w, me.id);
  const notes = program && typeof program.notes === "string" && program.notes.trim() && plan.mode !== "legere" && !plan.clearance
    && noSessionYet(days, true) ? program.notes.trim() : "";
  const video = (/** @type {import("../../engine/session.js").PlanItem} */ it) => (it.sub ? "" : videoUrlOf(progItem(it.itemId)?.videoUrl));
  // Feu vert médical attendu, ou « en parler d'abord » (ELV-06) : la séance reste douce, sans « séance normale quand même » (ED-01). Une douleur au seuil du
  // coach ou au-dessus (ou sans nouvelles) non plus : la douleur passe avant (VE-05).
  const canOverride = plan.mode === "legere" && !override && !plan.clearance && !plan.talk && !plan.firm;
  const led = leadLine(me, coach ? coach.firstName : null, plan.mode);
  const lines = [plan.minutes ? `${plan.minutes} min` : "", nItems && shortCount(plan) ? shortCount(plan) : plan.mode === "legere" ? lightWords(plan) : ""].filter(Boolean).join(" · ");
  const adapted = [...plan.substitutions, ...plan.removed];
  /** @param {string} itemId */
  const progItem = itemId => (program ? findItem(program, itemId)?.item || null : null);
  const kitOpen = () => setSheet({ kind: "kit" });
  return html`<div class="sa-run">
    <div class="scroll">
      <${TopBar} title=${chosen ? "Séance choisie" : "Ta séance du jour"} fallback=${base} right=${html`<${More} title=${plan.name || "Séance"} size="l" items=${[
        plan.discovery && !chosen && plan.sessionId && { icon: "play", label: "Faire la séance entière", sub: "Plus longue que la version courte", onClick: () => nav.go(`${base}/seance/${encodeURIComponent(/** @type {string} */ (plan.sessionId))}`, { replace: true }) },
        canOverride && { icon: "zap", label: "Faire la séance normale quand même", onClick: () => setOverride("normale") },
        (special || kit) && { icon: "house", label: kit ? "Changer mon matériel" : "Je n'ai pas ce matériel", sub: kit ? `Aujourd'hui${NB}: ${kitWords(kit)}` : "La séance s'adapte", onClick: kitOpen },
        essentiel && { icon: "circle-help", label: "Les mots du sport", onClick: () => setSheet({ kind: "words" }) },
      ]} />`} />
      <div class="page sa-pre">
        ${asking && html`<${Card} class="sc-follow sc-ask"><${StrongAsk} me=${me} w=${w} plan=${plan} /><//>`}
        <header class="sa-pre-top">
          <div class="eyebrow">${sessionEyebrow(plan, { first: noSessionYet(days), chosen: !!chosen, fallback: "Aujourd'hui" })}</div>
          <h2 class="h1 sa-pre-title wrap-any">${plan.name || "Séance"}</h2>
          ${focus && html`<div class="sa-pre-focus">${focus}</div>`}
          ${lines && html`<div class="sa-pre-meta tnum">${lines}</div>`}
          ${plan.discovery && !chosen && html`<p class="small sub sa-p">${`Juste ${plural(plan.items.filter(it => it.blockType !== "mobilite").length, "exercice")}, pour apprendre les mouvements sans te presser.`}</p>`}
        </header>
        ${brief && full && html`<div class="mt16"><${ShortPick} full=${full} brief=${brief} on=${short} seenBy=${coach && coachReceives(w) ? coach.firstName : null}
          onPick=${(/** @type {boolean} */ on) => nav.go(previewPath(base, on, chosen), { replace: true })} /></div>`}
        <div class="stack mt16 sa-pre-notes-top" style="--gap:10px">
          ${plan.mode !== "normale" && html`<div class="sa-mode">${modeBadge(plan.mode, plan.modeBy)}<span class="small">${plan.clearance || (plan.talk && plan.mode === "legere") ? `${lightWords(plan)}, sans charge${lightSpared(plan).tail}.` : plan.modeWhy}</span></div>`}
          ${override && plan.mode === "normale" && html`<div class="sa-mode ok"><${Status} tone="ok" label="Séance normale" /><span class="small">Tu l'as choisi : tu peux alléger à tout moment.</span></div>`}
          ${plan.clearance && html`<${ClearanceNotice} me=${me} coach=${coach ? coach.firstName : null} compact=${true} />`}
          ${plan.talk && html`<${TalkNotice} me=${me} coach=${coach ? coach.firstName : null} compact=${true} />`}
          <${ExamNotice} me=${me} plan=${plan} />
          ${led && html`<${Notice} tone="info" icon="heart" title=${`${coach ? coach.firstName : "Ton coach"} choisit tes exercices`}>${led}<//>`}
          ${plan.deload && html`<div class="sa-mode"><${Status} tone="info" icon="waves" label="Semaine allégée" /><span class="small">Un peu moins lourd cette semaine : c'est voulu.</span></div>`}
          ${adapted.length > 0 && html`<${Collapsible} title=${`Adaptée pour toi${NB}: ${plural(adapted.length, "changement")}`}>
            <ul class="sa-list">${adapted.map(s => html`<li key=${s.itemId}>${s.why}</li>`)}</ul>
          <//>`}
          ${plan.thin && html`<${Notice} tone="info" icon="info" title="Séance plus courte aujourd'hui">
            ${plan.thin.why} ${coach ? `Dis-le à ${coach.firstName} : ton programme peut s'adapter.` : "Tu peux aussi choisir une autre séance dans Séances."}<//>`}
          ${plan.unsure && html`<${Notice} tone="info" icon="info">
            ${`${plan.unsure.map(n => `« ${n} »`).join(", ")}${NB}: l'app ne sait pas ce que ${plan.unsure.length > 1 ? "ces exercices sollicitent. S'ils font" : "cet exercice sollicite. S'il fait"} travailler ce que tu ménages, laisse-${plan.unsure.length > 1 ? "les" : "le"} de côté aujourd'hui.`}<//>`}
          ${plan.consult && html`<${Notice} tone="warn" icon="info">${plan.consult}<//>`}
        </div>
        ${notes && html`<${Card} class="mt16"><div class="stack" style="--gap:4px">
          <div class="small strong">${coach ? `Le mot ${E.deNom(coach.firstName)} sur ton programme` : "Notes du programme"}</div>
          <p class="pre wrap-any sa-pre-notes">${linked(notes)}</p>
        </div><//>`}
        <section class="section" aria-label="Exercices">
          <div class="stack" style="--gap:12px">
            ${plan.blocks.map(b => html`<${PreBlock} key=${b.id} block=${b} level=${level} progItem=${progItem} onHowTo=${(/** @type {any} */ it) => setSheet({ kind: "howto", item: it })} />`)}
            ${!plan.blocks.length && html`<${Notice}>Rien de prévu dans cette séance pour aujourd'hui.<//>`}
          </div>
        </section>
        ${gear.length > 0 && html`<p class="small sub sa-pre-gear"><b>Ce qu'il te faut${NB}:</b> ${gear.map(g => lowerFirst(g.label)).join(", ")}.${special && !kit ? html` <button type="button" class="sa-link" onClick=${kitOpen}>Je n'ai pas ce matériel</button>` : ""}</p>`}
        ${coach && !coachReceives(w) && html`<p class="small muted mt16">${notReceivedLine(w, coach.firstName)}</p>`}
      </div>
    </div>
    <div class="sa-dock">
      <div class="sa-dock-in">
        <${Button} size="l" block icon="play" onClick=${() => go.start({ id: chosen, short, mode: override || undefined })} disabled=${!plan.blocks.length}>Commencer<//>
      </div>
    </div>
    ${sheet?.kind === "howto" && html`<${HowToSheet} onClose=${() => setSheet(null)} item=${sheet.item} video=${video(sheet.item)} coach=${coach ? coach.firstName : null} why=${whyOf(sheet.item)} />`}
    ${sheet?.kind === "words" && html`<${WordsSheet} onClose=${() => setSheet(null)} w=${w} base=${base} />`}
    ${sheet?.kind === "kit" && html`<${KitSheet} onClose=${() => setSheet(null)} me=${me} />`}
    ${go.sheets}
  </div>`;
}

/**
 * Un bloc dans l'aperçu avant de commencer.
 * Avec `cues`, la consigne de l'exercice (bibliothèque) s'affiche sous la cible. Avec `onHowTo`, chaque exercice a son
 * « Comment faire ? » (ED-10). Niveau Essentiel : la cible en mots, et ce que l'on fait en une phrase simple.
 * @param {{ block: import("../../engine/session.js").PlanBlock, level: string, progItem: (id: string) => any, cues?: boolean,
 *   onHowTo?: (item: import("../../engine/session.js").PlanItem) => void }} p
 */
export function PreBlock({ block, level, progItem, cues, onHowTo }) {
  if (block.type === "texte") {
    return html`<div class="sa-pre-text"><${Icon} name="info" size=${18} /><span class="pre wrap-any">${linked(block.text)}</span></div>`;
  }
  const words = level === "essentiel";
  // En-tête selon le niveau de l'élève : « Circuit · 3 tours », « Chaque minute · 10 min » (« EMOM 10 min » en Expert).
  const head = block.type === "series" ? "" : describeBlock(/** @type {any} */ ({ ...block, items: block.items.map(i => progFor(i, progItem(i.itemId)) || {}) }), level);
  return html`<div class="list sa-pre-block">
    ${head && html`<div class="sa-pre-head"><${Icon} name=${block.type === "mobilite" ? "person-standing" : block.type === "intervalles" ? "timer" : "layers"} size=${16} />${head}</div>`}
    ${block.items.map(it => {
      const plain = words && !cues ? plainOf(it.exerciseId) : "", open = onHowTo && it.exerciseId;
      const body = html`<span class="grow stack" style="--gap:2px">
          <span class="title wrap-any">${it.name}</span>
          ${plain && html`<span class="xs sub">${plain}</span>`}
          <span class="subline tnum">${(block.type === "amrap" ? prescText(it, progItem(it.itemId)) : targetText(it, progItem(it.itemId), undefined, level)) || "Selon la consigne"}</span>
          ${it.target.say && block.type !== "mobilite" && it.target.why && it.target.kind !== "prevu" && html`<span class="xs muted">${it.target.why}</span>`}
          ${cues && cueOf(it) && html`<span class="xs sub sa-cue-line"><${Icon} name="info" size=${13} /><span class="wrap-any">${linked(cueOf(it))}</span></span>`}
        </span>
        ${it.sub && html`<${Badge} tone="warn" icon="repeat">Remplacé<//>`}`;
      return open ? html`<button type="button" class="row tap sa-ex" key=${it.itemId} aria-label=${`Comment faire : ${it.name}`} aria-haspopup="dialog" onClick=${() => onHowTo(it)}>${body}<${Icon} name="chevron-right" class="chev" /></button>`
        : html`<div class="row" key=${it.itemId}>${body}</div>`;
    })}
  </div>`;
}
