// @ts-check
/* Séance guidée (`…/seance/:id`, id = séance du programme ou « aujourdhui »). Écran immersif, sans onglets.
   Avant : la séance du jour et pourquoi elle est ainsi. Pendant : une chose à la fois (session-run.js).
   Après : récapitulatif, effort ressenti, mot au coach, puis félicitations (session-end.js).
   Tout geste est une commande du moteur, écrite tout de suite : fermer, recharger ou revenir deux heures plus tard
   reprend exactement là où on en était. */
import { html, useEffect, useMemo, useState } from "../../lib/html.js";
import { store, useWorld, useNow } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { setBusy } from "../../lib/busy.js";
import { haptic } from "../../lib/haptics.js";
import { plural } from "../../lib/format.js";
import { fmtDayRel } from "../../lib/dates.js";
import * as E from "../../engine/index.js";
import { describeBlock, findItem } from "../../domain/program.js";
import { getExercise } from "../../domain/exercises.js";
import { Button, Card, Badge, Notice, Empty, TopBar, Status } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast, useConfirm } from "../../ui/screen.js";
import { targetText, prescText } from "./session-plan.js";
import { Running } from "./session-run.js";
import { Congrats, DoneToday, StoppedToday } from "./session-end.js";
import { ClearanceNotice } from "./clearance.js";

/** @typedef {import("../../engine/session.js").TodayPlan} TodayPlan */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").SessionLog} SessionLog */

/** Mode lisible : pastille icône + mot. @param {string} m */
export function modeBadge(m) {
  if (m === "prudente") return html`<${Status} tone="warn" icon="shield-alert" label="Séance prudente" />`;
  if (m === "legere") return html`<${Status} tone="info" icon="footprints" label="Séance légère" />`;
  if (m === "repos") return html`<${Status} tone="neutral" icon="bed" label="Repos" />`;
  return null;
}

/** Consigne de la bibliothèque pour un exercice du plan (note du coach d'abord). @param {{ exerciseId?: string, note?: string }} it */
const cueOf = it => (it.note ? it.note : (it.exerciseId && getExercise(it.exerciseId)?.cue) || "");

/** @param {string} path @param {string} base */
const routeId = (path, base) => decodeURIComponent((path.startsWith(base) ? path.slice(base.length) : path).split("/").filter(Boolean)[1] || "aujourdhui");

/** @param {{ base: string, mode: 'demo'|'solo' }} props */
export function SessionRunner({ base, mode }) {
  const w = useWorld();
  const nav = useNav();
  const planNow = useNow(30000);
  const me = w.clients.find(c => c.id === w.me.clientId) || null;
  const id = routeId(nav.path, base);
  /** @type {[{kind:'run'}|{kind:'done', logId:string, date:string}, any]} */
  const [phase, setPhase] = useState(/** @type {any} */ ({ kind: "run" }));
  useEffect(() => { setBusy("seance", true); return () => setBusy("seance", false); }, []);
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
 * Avant de commencer : la séance, sa durée, son mode et pourquoi, les exercices et leurs cibles.
 * @param {{ base: string, mode: 'demo'|'solo', me: Client, w: World, id: string, today: TodayPlan, now: number }} p
 */
function BeforeStart({ base, mode, me, w, id, today, now }) {
  const nav = useNav();
  const toast = useToast();
  const confirm = useConfirm();
  const [override, setOverride] = useState(/** @type {'normale'|null} */ (null));
  const chosen = id !== "aujourdhui" ? id : undefined;
  const plan = useMemo(() => (chosen || override ? E.todayFor(w, me.id, now, { sessionId: chosen, mode: override || undefined }) : today), [w, me.id, now, chosen, override, today]);
  const check = E.canStartSession(w, me.id, now, chosen);
  const program = E.programFor(w, me.id);
  const coach = w.coach;
  const level = me.level || "essentiel";

  // Alerte de sécurité (K1) ou douleur forte aujourd'hui : séance arrêtée ou annulée ; jamais « Continuer la séance ».
  if ((today.agenda.today.alert || today.agenda.today.painStop) && (!chosen || !check.ok)) {
    return html`<${StoppedToday} base=${base} me=${me} w=${w} today=${today} coach=${mode === "demo" ? coach : null} />`;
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
          ? html`<${Button} icon="settings" onClick=${() => nav.go(`${base}/moi`)}>Choisir un programme<//>`
          : html`<${Button} kind="secondary" icon="arrow-left" onClick=${() => nav.back(base)}>Retour<//>`} />
    </div></div>`;
  }
  // Repos (jour sans séance, ou malade) : on le dit, et on laisse faire la prochaine séance si l'élève y tient.
  if (!chosen && plan.kind === "repos") {
    const next = plan.agenda.next;
    return html`<div class="scroll"><${TopBar} title="Séance" fallback=${base} /><div class="page stack" style="--gap:16px">
      <${Empty} icon=${plan.sick ? "heart" : "bed"} title=${plan.sick ? "Repos : prends soin de toi" : "Repos aujourd'hui"} text=${plan.why} />
      ${next && !plan.sick && html`<${Card}>
        <div class="stack" style="--gap:10px">
          <div class="sub">Envie de bouger quand même ? Ta prochaine séance est prévue ${fmtDayRel(next.date, plan.date)}.</div>
          <${Button} kind="secondary" icon="play" block onClick=${() => nav.go(`${base}/seance/${encodeURIComponent(next.sessionId)}`, { replace: true })}>Voir ${next.name}<//>
        </div>
      <//>`}
    </div></div>`;
  }

  const start = async () => {
    // Deuxième séance dans la journée : permise, avec une question douce (« Deuxième séance aujourd'hui ? Léa le verra. »).
    if (check.second) {
      const why = check.why || "Deuxième séance aujourd'hui ?";
      const q = why.indexOf("? ");
      const ok = await confirm({ title: q > 0 ? why.slice(0, q + 1) : why, text: q > 0 ? why.slice(q + 2) : undefined, confirmLabel: "C'est parti", cancelLabel: "Pas maintenant" });
      if (!ok) return;
    }
    const at = Date.now();
    const sid = plan.sessionId;
    const mode = override || undefined;
    // Séance du jour : si le moteur refuse l'id explicite (rattrapage, décalage…), on le laisse choisir lui-même.
    const token = store.update("Séance commencée", x => {
      const n = E.startSession(x, { clientId: me.id, sessionId: sid, mode }, at);
      return n !== x || chosen ? n : E.startSession(x, { clientId: me.id, mode }, at);
    }, { undoable: false });
    if (!token) { toast("Impossible de commencer la séance. Réessaie.", { tone: "danger" }); return; }
    haptic("ok");
  };
  const nItems = plan.items.length;
  const readinessDone = !!(plan.readiness && plan.readiness.sleep);
  // Feu vert médical attendu : la séance reste douce, sans « séance normale quand même » (ED-01).
  const canOverride = plan.mode === "legere" && !override && !plan.clearance;
  /** @param {string} itemId */
  const progItem = itemId => (program ? findItem(program, itemId)?.item || null : null);
  return html`<div class="sa-run">
    <div class="scroll">
      <${TopBar} title=${chosen ? "Séance choisie" : "Ta séance du jour"} fallback=${base} />
      <div class="page sa-pre">
        <${Card} hero pad="l">
          <div class="stack" style="--gap:6px">
            <div class="eyebrow">${plan.express ? "Version express" : plan.optional ? "Séance en plus, si tu veux" : chosen ? "Séance choisie" : "Aujourd'hui"}</div>
            <h2 class="h1 sa-pre-title wrap-any">${plan.name || "Séance"}</h2>
            <div class="sa-pre-meta tnum">
              ${plan.minutes ? html`<span><${Icon} name="clock" size=${16} />${plan.minutes} min</span>` : null}
              ${nItems ? html`<span><${Icon} name="dumbbell" size=${16} />${plural(nItems, "exercice")}</span>` : plan.mode === "legere" ? html`<span><${Icon} name="footprints" size=${16} />Marche et mobilité</span>` : null}
            </div>
          </div>
        <//>
        <div class="stack mt16" style="--gap:10px">
          ${plan.mode !== "normale" && html`<div class="sa-mode">${modeBadge(plan.mode)}<span class="small">${plan.clearance ? "Marche et mobilité, sans charge." : plan.modeWhy}</span></div>`}
          ${plan.mode === "normale" && readinessDone && html`<div class="sa-mode ok"><${Status} tone="ok" label="Séance normale" /><span class="small">${plan.modeWhy}</span></div>`}
          ${canOverride && html`<${Button} kind="secondary" size="s" icon="zap" onClick=${() => setOverride("normale")}>Faire la séance normale quand même<//>`}
          ${plan.clearance && html`<${ClearanceNotice} me=${me} coach=${coach && mode === "demo" ? coach.firstName : null} compact=${true} />`}
          ${override && html`<${Notice} tone="info" title="Séance normale, comme tu l'as choisi">Écoute tes sensations : tu peux alléger à tout moment.<//>`}
          ${!readinessDone && !plan.sick && html`<${Notice} tone="info" icon="activity" title="Ta forme du jour adapte la séance"
              action=${html`<${Button} kind="soft" size="s" icon="activity" onClick=${() => nav.go(`${base}/forme`)}>Remplir ma forme (20 s)<//>`}>
            Sommeil, énergie, douleur : trois touches.<//>`}
          ${plan.deload && html`<${Notice} tone="info" icon="waves" title="Semaine allégée">Charges et volume un peu plus bas cette semaine : c'est voulu.<//>`}
          ${(plan.substitutions.length > 0 || plan.removed.length > 0) && html`<${Notice} tone="warn" icon="repeat" title="Adaptée pour aujourd'hui">
            <ul class="sa-list">
              ${plan.substitutions.map(s => html`<li key=${s.itemId}>${s.why}</li>`)}
              ${plan.removed.map(r => html`<li key=${r.itemId}>${r.why}</li>`)}
            </ul>
          <//>`}
          ${plan.consult && html`<${Notice} tone="warn" icon="info">${plan.consult}<//>`}
        </div>
        <section class="section">
          <div class="section-head"><h2 class="h3">Au programme</h2><span class="small muted">${plural(plan.setsPlanned, "série")}</span></div>
          <div class="stack" style="--gap:10px">
            ${plan.blocks.map(b => html`<${PreBlock} key=${b.id} block=${b} level=${level} progItem=${progItem} />`)}
            ${!plan.blocks.length && html`<${Notice}>Rien de prévu dans cette séance pour aujourd'hui.<//>`}
          </div>
        </section>
        ${coach && mode === "demo" && html`<p class="small muted mt16 text-center">${coach.firstName} voit ta séance dès que tu la notes.</p>`}
      </div>
    </div>
    <div class="sa-dock">
      <div class="sa-dock-in">
        <${Button} size="l" block icon="play" onClick=${start} disabled=${!plan.blocks.length}>C'est parti<//>
      </div>
    </div>
  </div>`;
}

/**
 * Un bloc dans l'aperçu avant de commencer.
 * Avec `cues`, la consigne de l'exercice (bibliothèque) s'affiche sous la cible.
 * @param {{ block: import("../../engine/session.js").PlanBlock, level: string, progItem: (id: string) => any, cues?: boolean }} p
 */
export function PreBlock({ block, level, progItem, cues }) {
  if (block.type === "texte") {
    return html`<div class="sa-pre-text"><${Icon} name="info" size=${18} /><span class="pre wrap-any">${block.text}</span></div>`;
  }
  // En-tête selon le niveau de l'élève : « Circuit · 3 tours », « Chaque minute · 10 min » (« EMOM 10 min » en Expert).
  const head = block.type === "series" ? "" : describeBlock(/** @type {any} */ ({ ...block, items: block.items.map(i => progItem(i.itemId) || {}) }), level);
  return html`<div class="list sa-pre-block">
    ${head && html`<div class="sa-pre-head"><${Icon} name=${block.type === "mobilite" ? "person-standing" : block.type === "intervalles" ? "timer" : "layers"} size=${16} />${head}</div>`}
    ${block.items.map(it => html`<div class="row" key=${it.itemId}>
      <span class="grow stack" style="--gap:2px">
        <span class="title clamp2 wrap-any">${it.name}</span>
        <span class="subline tnum">${(block.type === "amrap" ? prescText(it, progItem(it.itemId)) : targetText(it, progItem(it.itemId))) || "Selon la consigne"}</span>
        ${level !== "essentiel" && block.type !== "mobilite" && it.target.why && it.target.kind !== "prevu" && html`<span class="xs muted clamp2">${it.target.why}</span>`}
        ${cues && cueOf(it) && html`<span class="xs sub clamp3 sa-cue-line"><${Icon} name="info" size=${13} />${cueOf(it)}</span>`}
      </span>
      ${it.sub && html`<${Badge} tone="warn" icon="repeat">Remplacé<//>`}
    </div>`)}
  </div>`;
}
