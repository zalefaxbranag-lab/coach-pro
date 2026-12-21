// @ts-check
/* Forme du jour (`…/forme`) : trois questions à grosses touches (sommeil, énergie, douleur). La séance du jour
   s'adapte aussitôt (moteur) et l'écran dit ce qui change, avec la raison. « Je suis malade » met la journée au repos.
   Préremplissage : paramètres `?sommeil=&energie=&douleur=1` (widget d'Aujourd'hui), `?douleur=1&zone=genou` (bouton
   « Noter une douleur » de l'assistant) ou forme déjà notée. */
import { html, useEffect, useRef, useState } from "../../lib/html.js";
import { store, useWorld, useNow } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { num } from "../../lib/format.js";
import * as E from "../../engine/index.js";
import { ZONES, isZone } from "../../domain/zones.js";
import { detectDanger } from "../../ai/safety.js";
import { sleepCheck } from "../../domain/plausible.js";
import { Button, Chip, Empty, LinkButton, Notice, TextArea, TopBar } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast, useConfirm, useStopScreen } from "../../ui/screen.js";
import { NumField, PainScale } from "./session-ui.js";
import { painWord } from "./session-plan.js";
import { SLEEP, ENERGY } from "./today-parts.js";
import { coachReceives, coachUnreached, awareLine, alertLine } from "./coach-reach.js";
import { ALERT_BUTTON, CHEST } from "./session-sheets.js";
import { undoPress, MISTAKE_NOTE, MISTAKE_NOTE_DAY } from "./emergency-mistake.js";

/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../engine/session.js").TodayPlan} TodayPlan */
/** @typedef {{ mode: string, modeWhy: string, kind: string, changes: string[], coachAware: boolean, consult?: string,
 *   severe?: { zone: string, score: number } }} Result */

const cx = (/** @type {any[]} */ ...a) => a.filter(Boolean).join(" ");

/** « 7,5 h » @param {number} h */
const hoursText = h => `${num(h, 2)} h`;

/** Entier 1..3 depuis un paramètre d'URL, sinon null. @param {string|undefined} v */
const p13 = v => { const n = Number(v); return Number.isInteger(n) && n >= 1 && n <= 3 ? n : null; };

/**
 * Zone à présélectionner depuis l'URL (`?douleur=1&zone=genou`, envoyé par « Noter une douleur » de l'assistant) :
 * l'id d'une zone connue, sinon null (zone inconnue ou absente, ou pas de `douleur=1`).
 * @param {Record<string, string>|null|undefined} q
 * @returns {string|null}
 */
export const zoneParam = q => (q && q.douleur === "1" && isZone(q.zone) ? q.zone : null);

/** @param {{ base: string, mode: 'demo'|'solo' }} props */
export function ReadinessView({ base, mode }) {
  const w = useWorld();
  const now = useNow(30000);
  const me = w.clients.find(c => c.id === w.me.clientId) || null;
  const plan = me ? E.todayFor(w, me.id, now) : null;
  const top = html`<${TopBar} title="Ta forme du jour" fallback=${base} />`;
  if (!me || !plan) {
    return html`<div class="scroll">${top}<div class="page"><${Empty} icon="user" title="Aucun profil élève" text="Choisis un élève dans le menu de la démo." /></div></div>`;
  }
  return html`<${ReadinessForm} key=${`${me.id}-${plan.date}`} base=${base} mode=${mode} me=${me} plan=${plan} top=${top} />`;
}

/**
 * @param {{ base: string, mode: 'demo'|'solo', me: Client, plan: TodayPlan, top: any }} p
 */
function ReadinessForm({ base, mode, me, plan, top }) {
  const nav = useNav();
  const toast = useToast();
  const confirm = useConfirm();
  const stop = useStopScreen();
  const w = useWorld();
  const coach = mode === "demo" ? w.coach : null;
  // La note part chez le coach seulement s'il reçoit ce qui est noté ici (EQ-15) ; sinon, elle reste avec la douleur.
  const reach = !!coach && coachReceives(w);
  const r = plan.readiness && plan.readiness.sleep ? plan.readiness : null;
  // Douleur déjà dite aujourd'hui, même sans sommeil ni énergie (suivi d'une douleur, « J'ai mal ») : elle préremplit
  // l'écran, pour ne jamais l'effacer en enregistrant la forme (EQ-08).
  const told = E.painAnswered(plan.readiness) ? plan.readiness : null;
  const painNow = told ? E.painOf(told) : null;
  const q = nav.params || {};
  const [sleep, setSleep] = useState(/** @type {number|null} */ (p13(q.sommeil) || (r ? r.sleep : null)));
  const [sleepH, setSleepH] = useState(/** @type {number|null} */ (r && typeof r.sleepH === "number" ? r.sleepH : null));
  // « 80 », « 14 » : une question avant de noter, comme pour la pesée, jamais « 16 h » à la place (VE-11).
  const [sleepOk, setSleepOk] = useState(/** @type {number|null} */ (r && typeof r.sleepH === "number" ? r.sleepH : null));
  const sleepAsk = sleepH !== null && sleepOk !== sleepH ? sleepCheck(sleepH) : null;
  const askRef = useRef(/** @type {HTMLElement|null} */ (null));
  const [energy, setEnergy] = useState(/** @type {number|null} */ (p13(q.energie) || (r ? r.energy : null)));
  const [pain, setPain] = useState(/** @type {boolean|null} */ (q.douleur === "1" ? true : told ? !!(painNow && painNow.score > 0) : null));
  // Zone venue de l'assistant : cochée d'office. L'intensité déjà notée ne vaut que pour la même zone.
  const asked = zoneParam(q);
  const [zone, setZone] = useState(/** @type {string|null} */ (asked || (painNow ? painNow.zone : null)));
  const [score, setScore] = useState(/** @type {number|null} */ (painNow && (!asked || painNow.zone === asked) ? painNow.score : null));
  const [note, setNote] = useState("");
  const [result, setResult] = useState(/** @type {Result|null} */ (null));
  const healthZones = (me.health && Array.isArray(me.health.zones) ? me.health.zones : []).map(z => z.zone);
  const zones = [...ZONES].sort((a, b) => (healthZones.includes(b.id) ? 1 : 0) - (healthZones.includes(a.id) ? 1 : 0));
  // « Poitrine » (P1-1) : pas une zone à ménager, un signe grave, comme dans « J'ai mal » : écran d'arrêt et alerte,
  // sans intensité à donner ni sommeil à remplir d'abord.
  const chest = !!pain && zone === CHEST;
  const ready = chest || (!!sleep && !!energy && pain !== null && (!pain || (!!zone && score !== null)));
  const missing = !sleep ? "Dis-moi comment tu as dormi." : !energy ? "Dis-moi ton énergie." : pain === null ? "Une douleur aujourd'hui ?"
    : pain && !zone ? "Où as-tu mal ?" : pain && score === null ? "À quel point ?" : "";

  /**
   * Signe grave (P1-1) : bouton rouge « Urgence : malaise, douleur dans la poitrine, souffle anormal », ou puce « Poitrine ».
   * Écran d'arrêt d'abord, puis l'alerte (la journée passe au repos) ; sommeil et énergie gardés s'ils sont donnés.
   * @param {"malaise"|"coeur"} kind @param {string} why @param {boolean} [button] le bouton rouge (« J'ai appuyé par erreur », NE-02)
   */
  const raise = (kind, why, button = false) => {
    const at = Date.now();
    const typed = note.trim();
    const s = sleep, e = energy, h = sleepH;
    const running = E.sessionInProgress(store.get(), me.id, at);
    const id = `alert_${me.id}_${at.toString(36)}`;
    stop(kind === "coeur" ? "coeur" : "autre", running ? "seance" : "repos", button
      ? { onMistake: undoPress({ me, id, coach: coach ? coach.firstName : null, reach, toast, inSession: false }), note: running ? MISTAKE_NOTE : MISTAKE_NOTE_DAY } : undefined);
    store.update("Alerte signalée", x => {
      const n = s && e ? E.saveReadiness(x, { clientId: me.id, sleep: s, energy: e, pain: null, ...(typeof h === "number" ? { sleepH: h } : {}) }, at) : x;
      return E.reportAlert(n, { clientId: me.id, kind, note: [why, typed].filter(Boolean).join(" "), id, source: button ? "bouton" : undefined }, at);
    }, { undoable: false });
    nav.go(base, { replace: true });
  };

  const save = () => {
    if (chest) { raise("coeur", "Douleur dans la poitrine."); return; }
    if (!ready || !sleep || !energy) return;
    if (sleepAsk) { haptic("warn"); askRef.current?.scrollIntoView({ block: "center" }); return; }
    const text = pain ? note.trim() : "";
    const danger = text ? detectDanger(text) : null;
    const at = Date.now();
    const z = zone, sc = score, s = sleep, e = energy, h = sleepH;
    const date = plan.date;
    const token = store.update("Forme du jour", x => {
      // Signe grave dans la note (poitrine, malaise…) : une alerte au coach (K1), pas une douleur de zone.
      let n = E.saveReadiness(x, {
        // La note reste avec la douleur : elle sert à repérer une blessure (« ça a craqué, ça gonfle ») même hors ligne.
        clientId: me.id, sleep: s, energy: e, pain: !danger && pain && z && sc !== null ? { zone: z, score: sc, ...(text ? { note: text } : {}) } : null,
        ...(typeof h === "number" ? { sleepH: h } : {}),
      }, at);
      if (danger) return E.reportAlert(n, { clientId: me.id, kind: danger.kind, note: text, source: "texte" }, at);
      if (n !== x && text && coach && pain && z) {
        n = E.sendMessage(n, { clientId: me.id, from: "eleve", kind: "texte", text,
          ref: { type: "alerte", id: `pain_${date}_${z}`, label: `Douleur ${E.zoneAu(z)}` } }, at);
      }
      return n;
    }, { undoable: !danger });
    if (danger) { stop(danger.kind, E.sessionInProgress(store.get(), me.id, at) ? "seance" : "repos"); nav.go(base, { replace: true }); return; }
    if (!token) { toast("Forme non enregistrée. Réessaie.", { tone: "danger" }); return; }
    haptic("success");
    const after = E.todayFor(token, me.id, at);
    /** @type {string[]} */
    const changes = [];
    if (after) {
      for (const x of after.substitutions) if (!plan.substitutions.some(b => b.itemId === x.itemId && b.to === x.to)) changes.push(x.why);
      for (const x of after.removed) if (!plan.removed.some(b => b.itemId === x.itemId)) changes.push(x.why);
    }
    // `all` : une douleur que le coach a déjà vue n'a plus de carte dans sa file, mais il la suit (C07).
    const coachAware = !!coach && !!pain && E.queue(token, at, { all: true }).some(c => c.type === "securite" && c.clientId === me.id && c.ref && c.ref.kind === "douleur");
    const severe = !!after && !!after.agenda.today.painStop && !!z && sc !== null ? { zone: z, score: sc } : undefined;
    setResult({ mode: after ? after.mode : plan.mode, modeWhy: after ? after.modeWhy : "", kind: after ? after.kind : plan.kind, changes, coachAware,
      consult: after ? after.consult : undefined, severe });
    toast("Forme enregistrée.", { icon: "activity", undo: () => { const ok = store.revert(token); if (ok) setResult(null); return ok; } });
  };

  const sick = async () => {
    const ok = await confirm({ title: "Repos pour aujourd'hui ?", text: "Ta séance t'attendra. Prends soin de toi.", confirmLabel: "Oui, je suis malade", cancelLabel: "Non" });
    if (!ok) return;
    const at = Date.now();
    const token = store.update("Malade aujourd'hui", x => E.setSick(x, { clientId: me.id, sick: true }, at));
    if (!token) { toast("Déjà noté : repos aujourd'hui.", { icon: "heart" }); nav.go(base, { replace: true }); return; }
    haptic("ok");
    nav.go(base, { replace: true });
    toast("Repos aujourd'hui. Prends soin de toi.", { icon: "heart", undo: () => store.revert(token) });
  };

  // Venue pour noter une douleur (« Oui » d'Aujourd'hui, assistant), sommeil et énergie déjà connus : la question
  // douleur s'affiche d'emblée, sans avoir à faire défiler.
  const painRef = useRef(/** @type {HTMLElement|null} */ (null));
  const jump = useRef(q.douleur === "1" && !!sleep && !!energy);
  useEffect(() => {
    const el = painRef.current;
    if (!jump.current || !el) return;
    jump.current = false;
    el.scrollIntoView({ block: "start" });
  }, []);

  if (result) return html`<${ResultView} base=${base} result=${result} coach=${coach} onEdit=${() => setResult(null)} top=${top} />`;

  /** @param {{ id: string, title: string, opts: {value: number, label: string, icon: string}[], value: number|null, onPick: (v: number) => void }} p */
  const choices = ({ id, title, opts, value, onPick }) => html`<section class="sa-rq" aria-labelledby=${id}>
    <h2 class="sa-rq-t" id=${id}>${title}</h2>
    <div class="sa-rq-opts" role="group" aria-labelledby=${id}>
      ${opts.map(o => html`<button type="button" class="choice" key=${o.value} aria-pressed=${String(value === o.value)}
          onClick=${() => { haptic("tick"); onPick(o.value); }}><${Icon} name=${o.icon} /><span>${o.label}</span></button>`)}
    </div>
  </section>`;

  return html`<div class="scroll">
    ${top}
    <div class="page sa-ready">
      <p class="sub sa-p sa-ready-intro">Trois questions. Ta séance s'adapte à ta journée.</p>
      ${choices({ id: "sa-rq-sleep", title: "Comment as-tu dormi ?", opts: SLEEP, value: sleep, onPick: setSleep })}
      <div class="sa-hours">
        <div class="grow"><div class="small strong">Heures de sommeil</div><div class="xs muted">Facultatif</div></div>
        <${NumField} value=${sleepH} onChange=${setSleepH} step=${0.5} min=${0} max=${999} unit="h" label="Heures de sommeil" decimals=${2} from=${7} placeholder="—" onBad=${() => setSleepH(null)} />
      </div>
      ${sleepAsk && html`<div class="mt12" ref=${askRef}><${Notice} tone="warn" icon="moon" action=${html`<div class="hstack wrap" style="--gap:8px">
          ${sleepAsk.fix !== null && html`<${Button} kind="primary" size="s" onClick=${() => { haptic("tick"); setSleepOk(sleepAsk.fix); setSleepH(sleepAsk.fix); }}>${`Noter ${hoursText(/** @type {number} */ (sleepAsk.fix))}`}<//>`}
          ${sleepAsk.keep && html`<${Button} kind="secondary" size="s" onClick=${() => { haptic("tick"); setSleepOk(sleepH); }}>${`Oui, ${hoursText(/** @type {number} */ (sleepH))}`}<//>`}
          <${Button} kind="ghost" size="s" onClick=${() => { haptic("tick"); setSleepH(null); }}>Effacer<//>
        </div>`}><span role="alert">${sleepAsk.msg}</span><//></div>`}
      ${choices({ id: "sa-rq-energy", title: "Ton énergie ?", opts: ENERGY, value: energy, onPick: setEnergy })}
      <section class="sa-rq" aria-labelledby="sa-rq-pain" ref=${painRef}>
        <h2 class="sa-rq-t" id="sa-rq-pain">Une douleur ?</h2>
        <div class="sa-rq-opts two" role="group" aria-labelledby="sa-rq-pain">
          <button type="button" class="choice" aria-pressed=${String(pain === false)} onClick=${() => { haptic("tick"); setPain(false); }}><${Icon} name="circle-check" /><span>Aucune</span></button>
          <button type="button" class="choice" aria-pressed=${String(pain === true)} onClick=${() => { haptic("tick"); setPain(true); }}><${Icon} name="hand" /><span>Oui</span></button>
        </div>
        ${pain && html`<div class="sa-paindetail stack" style="--gap:16px">
          <button type="button" class="btn danger block sa-alert-btn" onClick=${() => raise("malaise", "", true)}>
            <${Icon} name="shield-alert" /><span>${ALERT_BUTTON}</span>
          </button>
          <div>
            <div class="sa-q">Où ?</div>
            <div class="sa-zones" role="group" aria-label="Zone de la douleur">
              <${Chip} key=${CHEST} pressed=${chest} onClick=${() => setZone(CHEST)}>Poitrine<//>
              ${zones.map(z => html`<${Chip} key=${z.id} pressed=${zone === z.id} onClick=${() => setZone(z.id)}>${z.label}<//>`)}
            </div>
          </div>
          ${chest ? html`<p class="small sa-danger-hint" role="status"><${Icon} name="triangle-alert" size=${16} />
              <span>Une douleur dans la poitrine doit être prise au sérieux : « Signaler » affiche les numéros d'urgence${reach && coach ? ` et prévient ${coach.firstName}` : ""}.</span></p>`
            : html`<div>
            <div class="sa-q">À quel point ? <span class="sa-q-word">${score === null ? "De 1 (gêne légère) à 10 (très forte)" : `${score}/10 · ${painWord(score)}`}</span></div>
            <${PainScale} score=${score} onPick=${setScore} />
          </div>`}
          <div>
            <div class="sa-q">${reach && coach ? `Un mot pour ${coach.firstName} ?` : "Un mot ?"} <span class="sa-q-word">${reach && coach ? `Facultatif, envoyé à ${coach.firstName} comme un message` : "Facultatif, gardé avec ta douleur"}</span></div>
            <${TextArea} value=${note} onInput=${setNote} rows=${2} maxLength=${500} label=${reach && coach ? `Note pour ${coach.firstName}` : "Note sur la douleur"} placeholder="Depuis quand, quel mouvement…" />
          </div>
        </div>`}
      </section>
      <div class="sa-sick">
        <${Button} kind="ghost" icon="heart" onClick=${sick}>Je suis malade aujourd'hui<//>
      </div>
    </div>
  </div>
  <div class="sa-dock">
    <div class="sa-dock-in">
      ${!ready && missing && html`<div class="sa-dock-hint small muted" aria-live="polite">${missing}</div>`}
      ${chest
        ? html`<${Button} size="l" block kind="danger" icon="shield-alert" class="sa-alert-go" onClick=${save}>Signaler<//>`
        : html`<${Button} size="l" block icon="check" disabled=${!ready} onClick=${save}>${r ? "Mettre à jour" : "Enregistrer"}<//>`}
    </div>
  </div>`;
}

const MODE_VIEW = {
  normale: { icon: "circle-check", tone: "ok", title: "Séance normale" },
  prudente: { icon: "shield-alert", tone: "warn", title: "Séance prudente" },
  legere: { icon: "footprints", tone: "info", title: "Séance légère" },
  repos: { icon: "bed", tone: "info", title: "Repos aujourd'hui" },
};

/**
 * Ce que la forme change à la séance du jour.
 * @param {{ base: string, result: Result, coach: import("../../lib/types.js").Coach|null, onEdit: () => void, top: any }} p
 */
function ResultView({ base, result, coach, onEdit, top }) {
  const nav = useNav();
  const w = useWorld();
  // Douleur forte (8/10 ou plus, ou blessure décrite) : pas de séance aujourd'hui, et quoi faire, sans détour.
  if (result.severe) {
    const sv = result.severe;
    return html`<div class="scroll">
      ${top}
      <div class="page sa-ready">
        <div class="sa-result" role="status">
          <span class="sa-result-ico danger" aria-hidden="true"><${Icon} name="shield-alert" /></span>
          <h2 class="sa-result-t">Pas de séance aujourd'hui</h2>
          <p class="sub sa-p">${painWord(sv.score)} ${E.zoneAu(sv.zone)} · ${sv.score}/10. Une douleur aussi forte est un signal d'arrêt.</p>
        </div>
        <section class="section" aria-labelledby="sa-res-do">
          <div class="section-head"><h2 class="h3" id="sa-res-do">Ce que tu fais maintenant</h2></div>
          <div class="card pad"><ol class="sa-howto-steps">${E.SEVERE_PAIN_STEPS.map(t => html`<li key=${t}>${t}</li>`)}</ol>
            <div class="mt12"><${LinkButton} href="tel:15" kind="danger-soft" block icon="phone" label="Appeler le 15">Appeler le 15<//></div></div>
        </section>
        ${result.coachAware && coach && html`<div class="mt16">${coachUnreached(w)
          ? html`<${Notice} tone="warn" icon="smartphone">${alertLine(w, coach.firstName)}<//>`
          : html`<${Notice} tone="info" icon="message-circle">${awareLine(w, coach.firstName)}<//>`}</div>`}
        <div class="stack mt24" style="--gap:10px">
          <${Button} size="l" block onClick=${() => nav.go(base, { replace: true })}>Retour à Aujourd'hui<//>
          <${Button} kind="ghost" block icon="pencil" onClick=${onEdit}>Modifier mes réponses<//>
        </div>
      </div>
    </div>`;
  }
  const seance = result.kind === "seance";
  const v = seance ? MODE_VIEW[/** @type {keyof typeof MODE_VIEW} */ (result.mode)] || MODE_VIEW.normale : { icon: "circle-check", tone: "ok", title: "Forme notée" };
  return html`<div class="scroll">
    ${top}
    <div class="page sa-ready">
      <div class="sa-result" role="status">
        <span class=${cx("sa-result-ico", v.tone)} aria-hidden="true"><${Icon} name=${v.icon} /></span>
        <h2 class="sa-result-t">${v.title}</h2>
        <p class="sub sa-p">${seance ? result.modeWhy : "Merci. C'est noté pour aujourd'hui."}</p>
      </div>
      ${result.changes.length > 0 && html`<section class="section" aria-labelledby="sa-res-ch">
        <div class="section-head"><h2 class="h3" id="sa-res-ch">Ce qui change</h2></div>
        <ul class="sa-list card pad">${result.changes.map(c => html`<li key=${c}>${c}</li>`)}</ul>
      </section>`}
      <div class="stack mt16" style="--gap:10px">
        ${result.coachAware && coach && (coachUnreached(w)
          ? html`<${Notice} tone="warn" icon="smartphone">${awareLine(w, coach.firstName)}<//>`
          : html`<${Notice} tone="info" icon="message-circle">${awareLine(w, coach.firstName)}<//>`)}
        ${result.consult && html`<${Notice} tone="warn" icon="info">${result.consult}<//>`}
      </div>
      <div class="stack mt24" style="--gap:10px">
        ${seance && html`<${Button} size="l" block icon="dumbbell" onClick=${() => nav.go(`${base}/seance/aujourdhui`, { replace: true })}>Voir ma séance<//>`}
        <${Button} kind=${seance ? "secondary" : "primary"} size=${seance ? "m" : "l"} block onClick=${() => nav.go(base, { replace: true })}>Retour à Aujourd'hui<//>
        <${Button} kind="ghost" block icon="pencil" onClick=${onEdit}>Modifier mes réponses<//>
      </div>
    </div>
  </div>`;
}
