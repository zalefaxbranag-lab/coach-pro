// @ts-check
/* Forme du jour (`…/forme`) : trois questions à grosses touches (sommeil, énergie, douleur), et une quatrième pour qui suit son cycle. La séance du jour
   s'adapte aussitôt (moteur) et l'écran dit ce qui change, avec la raison. « Je suis malade » met la journée au repos.
   Plusieurs douleurs (VE-04, pains-field.js) : une ligne par zone, chaque geste ne change que la sienne ; une douleur forte
   d'un jour d'avant, sans nouvelles, est demandée en premier (VE-01).
   Quitter l'écran n'efface rien (ELV-05) : ce qui est dit s'enregistre, et s'annule d'un toucher.
   Préremplissage : paramètres `?sommeil=&energie=&douleur=1` (« Oui » à la douleur en touchant « Commencer », start.js : la séance
   démarre ensuite d'ici), `?douleur=1&zone=genou` (« Noter une douleur » de l'assistant) ou forme déjà notée. */
import { html, useRef, useState } from "../../lib/html.js";
import { store, useWorld, useNow } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { scrollInto } from "../../lib/scroll.js";
import { cap, num } from "../../lib/format.js";
import * as E from "../../engine/index.js";
import { isZone } from "../../domain/zones.js";
import { isAlarm, mustCare, worstOf, stopFor } from "../../ai/health-read.js";
import { sleepCheck } from "../../domain/plausible.js";
import { Button, Empty, Notice, TopBar } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useReveal } from "../../ui/reveal.js";
import { useToast, useConfirm, useStopScreen } from "../../ui/screen.js";
import { NumField, useSettled } from "./session-ui.js";
import { painWord } from "./session-plan.js";
import { SLEEP, ENERGY } from "./today-parts.js";
import { coachReceives, coachHears, coachAway, awareLine, alertLine, painDayText } from "./coach-reach.js";
import { TellCoach } from "./reach-sheet.js";
import { ALERT_BUTTON, CHEST, painAlertNote } from "./session-sheets.js";
import { PainsField, AskRow, startRows, savedRows, saidOf, formMissing, rowsMissing, optionalLeft, halfRow, rowsWords, graveOf } from "./pains-field.js";
import { HealthSaid } from "./health-said.js";
import { undoPress, MISTAKE_NOTE, MISTAKE_NOTE_DAY } from "./emergency-mistake.js";
import { SevereSteps, painsToTell, strongOf } from "./severe-steps.js";
import { useKeepSaid } from "./keep-said.js";
import { startAfter, useStart } from "./start.js";
import { FeelPick, asksCycle, logCycleNote } from "./cycle-note.js";
import { NB } from "./settings-words.js";

/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../engine/session.js").TodayPlan} TodayPlan */
/** @typedef {{ mode: string, modeBy?: string, modeWhy: string, kind: string, changes: string[], coachAware: boolean, consult?: string,
 *   severe?: import("../../engine/readiness.js").Pain[], said?: NonNullable<ReturnType<typeof worstOf>> }} Result
 * severe : les douleurs fortes du jour, la plus forte d'abord : pas de séance ; said : le mot du jour qui parle d'un signe (« la
 * tête qui tourne ») : sa conduite avant tout le reste (ELV-03). */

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

/** Venu dire une douleur (« Une douleur », l'assistant, « Oui » avant de commencer) : elle seule, sans demander le sommeil d'abord (EL1-31).
 * @param {Record<string, string>|null|undefined} q */
const hurts = q => !!q && q.douleur === "1";

/** @param {{ base: string, mode: 'demo'|'suivi'|'solo' }} props */
export function ReadinessView({ base, mode }) {
  const w = useWorld();
  const now = useNow(30000);
  const me = w.clients.find(c => c.id === w.me.clientId) || null;
  const plan = me ? E.todayFor(w, me.id, now) : null;
  const top = html`<${TopBar} title=${hurts(useNav().params) ? "Une douleur" : "Ta forme du jour"} fallback=${base} />`;
  if (!me || !plan) {
    return html`<div class="scroll">${top}<div class="page"><${Empty} icon="user" title="Aucun profil élève" text="Choisis un élève dans le menu de la démo." /></div></div>`;
  }
  return html`<${ReadinessForm} key=${`${me.id}-${plan.date}`} base=${base} mode=${mode} me=${me} plan=${plan} top=${top} />`;
}

/**
 * @param {{ base: string, mode: 'demo'|'suivi'|'solo', me: Client, plan: TodayPlan, top: any }} p
 */
function ReadinessForm({ base, mode, me, plan, top }) {
  const nav = useNav();
  const toast = useToast();
  const confirm = useConfirm();
  const stop = useStopScreen();
  const w = useWorld();
  const coach = mode !== "solo" ? w.coach : null;
  // La note part chez le coach seulement s'il reçoit ce qui est noté ici (EQ-15) ; sinon, elle reste avec la douleur.
  const reach = !!coach && coachReceives(w), tells = coach && coachHears(w) ? ` et prévient ${coach.firstName}` : "";
  const r = plan.readiness && (plan.readiness.sleep || plan.readiness.energy) ? plan.readiness : null;
  const q = nav.params || {}, only = hurts(q);
  const [sleep, setSleep] = useState(/** @type {number|null} */ (p13(q.sommeil) || (r && r.sleep) || null));
  const [sleepH, setSleepH] = useState(/** @type {number|null} */ (r && typeof r.sleepH === "number" ? r.sleepH : null));
  // « 80 », « 14 » : une question avant de noter, comme pour la pesée, jamais « 16 h » à la place (VE-11).
  const [sleepOk, setSleepOk] = useState(/** @type {number|null} */ (r && typeof r.sleepH === "number" ? r.sleepH : null));
  const [hours, setHours] = useState(sleepH !== null); // les heures : à qui veut les donner
  const hoursBox = useReveal(hours, { atMount: false });
  const sleepAsk = sleepH !== null && sleepOk !== sleepH ? sleepCheck(sleepH) : null;
  const askRef = useRef(/** @type {HTMLElement|null} */ (null));
  const [energy, setEnergy] = useState(/** @type {number|null} */ (p13(q.energie) || (r && r.energy) || null));
  // Douleurs déjà dites aujourd'hui, même sans sommeil ni énergie (suivi d'une douleur, « J'ai mal »), et douleurs fortes
  // sans nouvelles : chacune a sa ligne, jamais effacée en enregistrant la forme (EQ-08, VE-04). Zone venue de
  // l'assistant : sa ligne est prête.
  const [rows, setRows] = useState(() => startRows(plan, zoneParam(q), only));
  const [pain, setPain] = useState(/** @type {boolean|null} */ (only || E.painListOf(plan.readiness).length ? true : E.painAnswered(plan.readiness) ? false : null));
  const [result, setResult] = useState(/** @type {Result|null} */ (null));
  const touched = useRef(false);
  /** Un geste de l'élève sur ses réponses. @template T @param {(v: T) => void} fn @returns {(v: T) => void} */
  const by = fn => v => { touched.current = true; fn(v); };
  // « Poitrine » (P1-1) : pas une zone à ménager, un signe grave, comme dans « J'ai mal » : écran d'arrêt et alerte,
  // sans intensité à donner ni sommeil à remplir d'abord.
  const chest = !!pain && rows.some(x => x.zone === CHEST);
  // Un signe grave écrit dans un mot (« j'ai perdu connaissance hier soir ») : pareil, même sans zone ni intensité.
  const mother = E.isMother(me), grave = graveOf(rows, pain, mother);
  const asks = rows.map((x, i) => ({ x, i })).filter(o => o.x.from === "avant");
  // Une douleur forte sans nouvelles se demande d'abord ; puis le sommeil, l'énergie, et « Une (autre) douleur ? ». Une douleur
  // dite s'enregistre seule.
  const missing = only ? rowsMissing(rows, pain) : formMissing({ rows, pain, sleep, energy }), ready = chest || !!grave || !missing;
  // Forte, et pas encore enregistrée : dit tout de suite, sous la ligne.
  const severe = !chest && !grave && saidOf(rows, pain).some(p => E.isSeverePain(p.score, p.note) && !rows.some(x => x.zone === p.zone && x.from === "jour" && x.was === p.score && x.told === (p.note || "")));
  const onYes = () => { touched.current = true; setPain(true); if (!rows.some(x => x.from !== "avant")) setRows([...rows, { zone: null, from: "ici", score: null, note: "" }]); };
  /** « Aucune » avec des douleurs notées aujourd'hui : elles se retirent en les nommant, jamais d'un toucher (VE-04). */
  const onNone = async () => {
    const noted = rows.filter(x => x.from === "jour" && x.score);
    if (noted.length) {
      const ok = await confirm({ title: "Aucune douleur maintenant ?", text: `Tu avais noté aujourd'hui : ${rowsWords(noted)}.`, confirmLabel: "Aucune douleur", cancelLabel: "Garder ce que j'ai noté" });
      if (!ok) return;
      setRows(rs => rs.map(x => (x.from === "jour" ? { ...x, score: 0 } : x)));
    }
    touched.current = true;
    setPain(false);
  };

  /**
   * Signe grave (P1-1) : bouton rouge « Urgence : malaise, douleur dans la poitrine, souffle anormal », ou puce « Poitrine ».
   * Écran d'arrêt d'abord, puis l'alerte (la journée passe au repos) ; sommeil, énergie et douleurs gardés s'ils sont donnés.
   * Le bouton vaut pour trois signes : l'alerte ne dit que ce qu'on sait (`signe`), lequel se demande après (which-sign.js, ELV-10).
   * @param {"signe"|"coeur"} kind @param {string} why @param {boolean} [button] le bouton rouge (« J'ai appuyé par erreur », NE-02)
   */
  const raise = (kind, why, button = false) => {
    const at = Date.now();
    touched.current = false;
    const typed = rows.filter(x => x.from === "ici").map(x => x.note.trim()).filter(Boolean).join(" ");
    const s = sleep, e = energy, h = sleepH, said = saidOf(rows, pain);
    const running = E.sessionInProgress(store.get(), me.id, at);
    const id = `alert_${me.id}_${at.toString(36)}`;
    stop(kind === "coeur" ? "coeur" : "autre", running ? "seance" : "repos", button
      ? { onMistake: undoPress({ me, id, coach: coach ? coach.firstName : null, reach, toast, inSession: false }), note: running ? MISTAKE_NOTE : MISTAKE_NOTE_DAY } : undefined);
    store.update("Alerte signalée", x => {
      const n = s || e ? E.saveReadiness(x, { clientId: me.id, ...(s ? { sleep: s } : {}), ...(e ? { energy: e } : {}), ...(pain !== null || said.length ? { pains: said } : {}), ...(typeof h === "number" ? { sleepH: h } : {}) }, at)
        : said.reduce((y, p) => E.reportPain(y, { clientId: me.id, ...p }, at), x);
      return E.reportAlert(n, { clientId: me.id, kind, note: [why, typed].filter(Boolean).join(" "), id, source: button ? "bouton" : undefined }, at);
    }, { undoable: false });
    nav.go(base, { replace: true });
  };

  /**
   * Tout ce qui est rempli, même à moitié, prêt à être rangé d'un coup : « Je suis malade » n'en perd rien, pas plus
   * qu'« Enregistrer » (RE-06). Un signe grave écrit dans une note (`grave`) part en alerte (K1), pas en douleur de zone.
   * @param {number} at
   */
  const filled = at => {
    const said = saidOf(rows, pain);
    // Mots nouveaux : ceux d'une ligne ajoutée ou réécrite ici.
    const fresh = said.filter(p => p.note && !rows.some(x => x.zone === p.zone && x.told === p.note));
    const keep = grave ? said.filter(p => p.zone !== grave.zone) : said;
    const s = sleep, e = energy, h = sleepAsk ? null : sleepH, R = E.rulesOf(w, me.id);
    const date = plan.date;
    /** @param {import("../../lib/types.js").World} x */
    const run = x => {
      // La note reste avec la douleur : elle sert à repérer une blessure (« ça a craqué, ça gonfle ») même hors ligne.
      let n = s || e || typeof h === "number"
        ? E.saveReadiness(x, { clientId: me.id, ...(s ? { sleep: s } : {}), ...(e ? { energy: e } : {}), ...(pain !== null || keep.length ? { pains: keep } : {}), ...(typeof h === "number" ? { sleepH: h } : {}) }, at)
        : keep.reduce((y, p) => E.reportPain(y, { clientId: me.id, ...p }, at), x);
      if (grave) return E.reportAlert(n, { clientId: me.id, kind: grave.kind, note: painAlertNote(grave.zone, grave.score, grave.note), source: "texte" }, at);
      // Une seule règle pour la note, ici comme dans « J'ai mal » : à partir du seuil du coach, elle part dans l'événement de
      // la douleur (moteur) ; en dessous, comme un message de l'élève.
      if (n !== x && coach) for (const p of fresh) {
        if (p.score > 0 && !E.isSignal(p, R.painThreshold)) n = E.sendMessage(n, { clientId: me.id, from: "eleve", kind: "texte", text: p.note,
          ref: { type: "alerte", id: `pain_${date}_${p.zone}`, label: `Douleur ${E.zoneAu(p.zone)}` } }, at);
      }
      return n;
    };
    return run;
  };
  /** Signe grave écrit : l'écran d'arrêt, dit comme il faut (en séance, au repos, ou raconté après coup). @param {number} at @param {boolean} [stay] l'élève quitte déjà l'écran */
  const stopGrave = (at, stay = false) => { if (grave) stop(stopFor(grave.kind, grave.note, mother), !grave.before && E.sessionInProgress(store.get(), me.id, at) ? "seance" : "repos"); if (!stay) nav.go(base, { replace: true }); };

  // Quitter sans « Enregistrer » (retour, onglet) : rien de ce qui est dit ne se perd (ELV-05). Lu au dernier instant ;
  // rien touché depuis l'ouverture, « Enregistrer » ou « Annuler » : rien à faire.
  useKeepSaid(() => {
    const at = Date.now();
    if (!touched.current || E.todayOf(me, at) !== plan.date) return;
    if (chest) { toast("Douleur dans la poitrine : rien n'est signalé.", { tone: "danger", duration: 12000, action: { label: "Signaler", onClick: () => raise("coeur", "Douleur dans la poitrine.") } }); return; }
    const token = store.update("Forme du jour", filled(at), { undoable: !grave });
    if (grave) { stopGrave(at, true); return; }
    const said = saidOf(rows, pain).filter(p => p.score > 0), half = halfRow(rows, pain);
    if (half) { toast(`${cap(E.zoneTon(half))} : pas enregistré, il manque la note de 1 à 10.`, { action: { label: "La noter", onClick: () => nav.go(`${base}/forme?douleur=1&zone=${half}`) } }); return; }
    if (token) toast(said.length ? `Douleur notée : ${rowsWords(savedRows(rows, pain))}.` : "Forme notée.", { icon: "activity", undo: () => store.revert(token) });
  });

  const save = () => {
    if (chest) { raise("coeur", "Douleur dans la poitrine."); return; }
    if (!ready) return;
    if (sleepAsk && !grave) { haptic("warn"); scrollInto(askRef.current, "center", false); return; }
    const at = Date.now(), run = filled(at), R = E.rulesOf(w, me.id);
    const token = store.update("Forme du jour", run, { undoable: !grave });
    touched.current = false;
    if (grave) { stopGrave(at); return; }
    if (!token) { touched.current = true; toast("Forme non enregistrée. Réessaie.", { tone: "danger" }); return; }
    haptic("success");
    setRows(savedRows(rows, pain));
    const after = E.todayFor(token, me.id, at);
    /** @type {string[]} */
    const changes = [];
    if (after) {
      for (const x of after.substitutions) if (!plan.substitutions.some(b => b.itemId === x.itemId && b.to === x.to)) changes.push(x.why);
      for (const x of after.removed) if (!plan.removed.some(b => b.itemId === x.itemId)) changes.push(x.why);
    }
    const now = after ? E.painListOf(after.readiness) : [];
    const coachAware = !!coach && now.some(p => E.isSignal(p, R.painThreshold));
    const strong = after && after.agenda.today.painStop ? strongOf(now) : [], said = worstOf(now.map(p => ({ text: p.note, zone: p.zone })), mother);
    setResult({ mode: after ? after.mode : plan.mode, modeBy: after ? after.modeBy : undefined, modeWhy: after ? after.modeWhy : "", kind: after ? after.kind : plan.kind, changes, coachAware,
      consult: after ? after.consult : undefined, ...(strong.length ? { severe: strong } : {}), ...(said && mustCare(said.read) ? { said } : {}) });
    // Annuler : le formulaire revient tel qu'il était, questions sans réponse comprises.
    toast("Forme enregistrée.", { icon: "activity", undo: () => { const ok = store.revert(token); if (ok) { setRows(rows); setResult(null); } return ok; } });
  };

  /**
   * « Je suis malade » : repos, et tout ce qui est rempli au-dessus est gardé (RE-06). Un signe grave passe avant : l'écran
   * d'arrêt. Une douleur forte : la conduite, comme après « Enregistrer » ; elle reste à suivre une fois guérie.
   */
  const sick = async () => {
    if (chest) { raise("coeur", "Douleur dans la poitrine."); return; }
    const half = pain && rows.some(x => x.from === "ici" && x.zone && x.score === null);
    const ok = await confirm({ title: "Repos pour aujourd'hui ?", text: `${E.rulesOf(w, me.id).missed === "decaler" ? "Ta séance t'attendra." : "On reprend quand ça va mieux."} Prends soin de toi.${half ? " Ta douleur n'a pas encore de note de 1 à 10 : pour la garder, touche « Non » et note-la d'abord." : ""}`, confirmLabel: "Oui, je suis malade", cancelLabel: "Non" });
    if (!ok) return;
    const at = Date.now(), run = filled(at);
    touched.current = false;
    const token = store.update("Malade aujourd'hui", x => E.setSick(run(x), { clientId: me.id, sick: true }, at), grave ? { undoable: false } : undefined);
    if (grave) { stopGrave(at); return; }
    if (!token) { toast("Déjà noté : repos aujourd'hui.", { icon: "heart" }); nav.go(base, { replace: true }); return; }
    haptic("ok");
    const strong = strongOf(E.painListOf((E.daysOf(token, me.id)[plan.date] || {}).readiness));
    if (strong.length) {
      setRows(savedRows(rows, pain));
      setResult({ mode: "repos", modeWhy: "", kind: "repos", changes: [], coachAware: !!coach, severe: strong });
      toast("Repos aujourd'hui. Prends soin de toi.", { icon: "heart", undo: () => { const back = store.revert(token); if (back) { setRows(rows); setResult(null); } return back; } });
      return;
    }
    nav.go(base, { replace: true });
    toast("Repos aujourd'hui. Prends soin de toi.", { icon: "heart", undo: () => store.revert(token) });
  };

  // Douleur forte : « Enregistrer » ne sera pas un simple enregistrement, et ça se lit avant de le toucher.
  const severeBox = useReveal(severe, { atMount: false, keepField: true });

  if (result) return html`<${ResultView} base=${base} me=${me} result=${result} coach=${coach} onEdit=${() => setResult(null)} top=${top} />`;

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
      ${!only && html`<p class="sub sa-p sa-ready-intro">${asks.length ? "Quelques questions" : asksCycle(me) ? "Quatre questions" : "Trois questions"}. Ta séance s'adapte à ta journée.</p>`}
      ${asks.map(({ x, i }) => html`<${AskRow} key=${x.zone} row=${x} onChange=${by((/** @type {any} */ p) => setRows(rs => rs.map((y, k) => (k === i ? { ...y, ...p } : y))))} />`)}
      ${!only && html`${choices({ id: "sa-rq-sleep", title: "Comment as-tu dormi ?", opts: SLEEP, value: sleep, onPick: by(setSleep) })}
      ${hours ? html`<div class="sa-hours" ref=${hoursBox}>
        <div class="grow small strong">Heures de sommeil</div>
        <${NumField} value=${sleepH} onChange=${by(setSleepH)} step=${0.5} min=${0} max=${999} unit="h" label="Heures de sommeil" decimals=${2} from=${7} placeholder="—" onBad=${() => setSleepH(null)} />
      </div>` : html`<button type="button" class="sa-link sa-hours-more" onClick=${() => { haptic("tick"); setHours(true); }}>Noter mes heures</button>`}
      ${sleepAsk && html`<div class="mt12" ref=${askRef}><${Notice} tone="warn" icon="moon" action=${html`<div class="hstack wrap" style="--gap:8px">
          ${sleepAsk.fix !== null && html`<${Button} kind="primary" size="s" onClick=${() => { haptic("tick"); setSleepOk(sleepAsk.fix); setSleepH(sleepAsk.fix); }}>${`Noter ${hoursText(/** @type {number} */ (sleepAsk.fix))}`}<//>`}
          ${sleepAsk.keep && html`<${Button} kind="secondary" size="s" onClick=${() => { haptic("tick"); setSleepOk(sleepH); }}>${`Oui, ${hoursText(/** @type {number} */ (sleepH))}`}<//>`}
          <${Button} kind="ghost" size="s" onClick=${() => { haptic("tick"); setSleepH(null); }}>Effacer<//>
        </div>`}><span role="alert">${sleepAsk.msg}</span><//></div>`}
      ${choices({ id: "sa-rq-energy", title: "Ton énergie ?", opts: ENERGY, value: energy, onPick: by(setEnergy) })}
      ${asksCycle(me) && html`<section class="sa-rq" aria-labelledby="sa-rq-cycle">
        <h2 class="sa-rq-t" id="sa-rq-cycle">Ton cycle, aujourd'hui${NB}?</h2>
        <${FeelPick} value=${((E.daysOf(w, me.id) || {})[plan.date] || {}).cycle} label="Ton cycle : comment tu te sens" onLog=${(/** @type {any} */ p) => logCycleNote(me.id, plan.date, p)} />
      </section>`}`}
      <${PainsField} rows=${rows} setRows=${by(setRows)} pain=${pain} onNone=${onNone} onYes=${onYes} me=${me} only=${only}
        alertButton=${html`<button type="button" class="btn danger block sa-alert-btn" onClick=${() => raise("signe", "", true)}>
          <${Icon} name="shield-alert" /><span>${ALERT_BUTTON}</span></button>`}
        chestHint=${html`<p class="small sa-danger-hint" role="status"><${Icon} name="triangle-alert" size=${16} />
          <span>Une douleur dans la poitrine doit être prise au sérieux : « Signaler » affiche les numéros d'urgence${tells}.</span></p>`}
        graveHint=${html`<p class="small sa-danger-hint" role="status"><${Icon} name="triangle-alert" size=${16} />
          <span>Ce que tu décris peut être sérieux : « Signaler » affiche les numéros d'urgence${tells}.</span></p>`}
        noteLabel=${() => html`<div class="sa-q">${reach && coach ? `Un mot pour ${coach.firstName} ?` : "Un mot ?"} <span class="sa-q-word">${reach ? "Facultatif" : "Facultatif, gardé avec ta douleur"}</span></div>`}
        noteName=${reach && coach ? `Note pour ${coach.firstName}` : "Note sur la douleur"} />
      ${severe && html`<p class="small sa-danger-hint" role="status" ref=${severeBox}><${Icon} name="triangle-alert" size=${16} />
        <span>Une douleur aussi forte est un signal d'arrêt : pas d'effort maintenant. « Enregistrer » te montre quoi faire${tells}.</span></p>`}
      ${!only && html`<div class="sa-sick">
        <${Button} kind="ghost" icon="heart" onClick=${sick}>Je suis malade aujourd'hui<//>
      </div>`}
    </div>
  </div>
  <div class="sa-dock">
    <div class="sa-dock-in">
      ${!ready && missing ? html`<div class="sa-dock-hint small muted" aria-live="polite">${missing}</div>`
        : !only && !chest && !grave && optionalLeft(sleep, energy) && html`<div class="sa-dock-hint small muted" aria-live="polite">${optionalLeft(sleep, energy)}</div>`}
      ${chest || grave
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
/** Allégée pour ce que l'élève a noté de son cycle : les mêmes mots que partout. */
const CYCLE_VIEW = /** @type {Record<string, { icon: string, tone: string, title: string }>} */ ({
  prudente: { icon: "wand-sparkles", tone: "rose", title: "Séance adaptée" }, legere: { icon: "footprints", tone: "rose", title: "Séance douce" },
});

/**
 * Ce que la forme change à la séance du jour.
 * @param {{ base: string, me: Client, result: Result, coach: import("../../lib/types.js").Coach|null, onEdit: () => void, top: any }} p
 */
function ResultView({ base, me, result, coach, onEdit, top }) {
  const nav = useNav();
  // « Enregistrer » touché deux fois : le second toucher tombe ici, sur un bouton que l'élève n'a pas encore lu.
  const settled = useSettled();
  const go = (/** @type {string} */ to) => { if (settled()) nav.go(to, { replace: true }); };
  const w = useWorld(), run = useStart({ w, me, now: useNow(30000), base });
  const said = result.said, card = said && html`<div class="sa-said" role="status"><${HealthSaid} me=${me} text=${said.text} read=${said.read} /></div>`;
  /** Rien ne part de ce téléphone : de quoi le dire soi-même, juste sous la consigne. @param {readonly import("../../engine/readiness.js").Pain[]} list */
  const tell = list => coach && list.length > 0 && html`<${TellCoach} class="mt8" coach=${coach.firstName} text=${painDayText(coach.firstName, me.firstName, { pains: painsToTell(list) })} />`;
  // Douleur forte (8/10 ou plus, ou blessure décrite) : pas de séance aujourd'hui, et quoi faire, sans détour. Plusieurs :
  // la conduite de chacune, quand elle n'est pas la même (un genou et la tête).
  if (result.severe) {
    const sv = result.severe;
    return html`<div class="scroll">
      ${top}
      <div class="page sa-ready">
        ${card}
        <div class="sa-result" role="status">
          <span class="sa-result-ico danger" aria-hidden="true"><${Icon} name="shield-alert" /></span>
          <h2 class="sa-result-t">Pas de séance aujourd'hui</h2>
          <p class="sub sa-p">${sv.map(p => `${painWord(p.score)} ${E.zoneAu(p.zone)} · ${p.score}/10`).join(", ")}. Une douleur aussi forte est un signal d'arrêt.</p>
        </div>
        <section class="section" aria-labelledby="sa-res-do">
          <div class="section-head"><h2 class="h3" id="sa-res-do">Ce que tu fais maintenant</h2></div>
          <${SevereSteps} pains=${sv} />
        </section>
        ${result.coachAware && coach && html`<div class="mt16">${coachAway(w)
          ? html`<${Notice} tone="warn" icon="smartphone">${alertLine(w, coach.firstName)}<//>`
          : html`<${Notice} tone="info" icon="message-circle">${awareLine(w, coach.firstName)}<//>`}${tell(sv)}</div>`}
        <div class="stack mt24" style="--gap:10px">
          <${Button} size="l" block onClick=${() => go(base)}>Retour à Aujourd'hui<//>
          <${Button} kind="ghost" block icon="pencil" onClick=${onEdit}>Modifier mes réponses<//>
        </div>
      </div>
    </div>`;
  }
  // « Et la tête qui tourne » : rien n'invite à aller à la séance tant que la conduite n'est pas lue (ELV-03).
  const seance = result.kind === "seance" && !(said && isAlarm(said.read));
  const after = seance ? startAfter(nav.params) : null; // la forme demandée en touchant « Commencer » (start.js) : la séance suit
  const v = seance ? (result.modeBy === "cycle" && CYCLE_VIEW[result.mode]) || MODE_VIEW[/** @type {keyof typeof MODE_VIEW} */ (result.mode)] || MODE_VIEW.normale : { icon: "circle-check", tone: "ok", title: "Forme notée" };
  return html`<div class="scroll">
    ${top}
    <div class="page sa-ready">
      ${card}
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
        ${result.coachAware && coach && html`<${Notice} tone=${coachAway(w) ? "warn" : "info"} icon=${coachAway(w) ? "smartphone" : "message-circle"}>${awareLine(w, coach.firstName)}<//>
          ${tell(E.painListOf((E.daysOf(w, me.id)[E.todayOf(me, Date.now())] || {}).readiness))}`}
        ${result.consult && html`<${Notice} tone="warn" icon="info">${result.consult}<//>`}
      </div>
      <div class="stack mt24" style="--gap:10px">
        ${after ? html`<${Button} size="l" block icon="play" onClick=${() => { if (settled()) run.start(after); }}>C'est parti<//>`
          : html`<${Button} size="l" block onClick=${() => go(base)}>Retour à Aujourd'hui<//>`}
        ${after ? html`<${Button} kind="ghost" block onClick=${() => go(base)}>Pas maintenant<//>`
          : seance && html`<${Button} kind="ghost" block icon="list" onClick=${() => go(`${base}/seance/aujourdhui`)}>Voir ma séance<//>`}
        <${Button} kind="ghost" block icon="pencil" onClick=${onEdit}>Modifier mes réponses<//>
      </div>
    </div>
    ${run.sheets}
  </div>`;
}
