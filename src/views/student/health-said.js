// @ts-check
/**
 * Après un texte qui parle de santé : UNE carte, la même partout où l'élève écrit ou dicte (fil, dictée, fin de séance, séance
 * arrêtée, note d'une douleur, bilan, repas, message tout prêt). Le texte est lu par `healthRead`, la conduite vient de
 * `careSaid` (textes fixes, jamais l'IA). Devant la tête qui tourne ou le cœur qui s'emballe : ni « c'est normal », ni « bien
 * joué », ni « rien à noter » (ELV-02, ELV-03).
 * - Mot d'alerte : quoi faire, « Appeler le 15 », et « Prévenir {coach} » : une alerte avec ses mots, qui s'annule. Téléphone d'un
 *   élève invité (rien n'en part) : SMS et WhatsApp, message déjà écrit, comme dans l'assistant.
 * - Quelqu'un d'autre : « C'est de toi que tu parles ? » ; « Oui » suit le chemin d'un signe grave (alerte, écran d'arrêt).
 * - Signe grave : l'écran d'arrêt l'a dit ; la carte reste après lui.
 * - Quelqu'un lui fait du mal : le 17, le 114, le 3919 ou le 116 006, le 119 ; aucune alerte, et rien sur l'accueil (un autre peut
 *   regarder le téléphone).
 * - Des larmes, plus de forces, enceinte ou après une naissance : à qui le dire, et « Appeler le 3114 ».
 * - Gêne d'une zone : où la noter et ce qui doit alerter, jamais le 15 (seulement si l'écran donne `onPain`).
 * « Alerte envoyée » se lit dans le monde, jamais dans l'écran : annulée ou retirée, la carte ne le dit plus.
 */
import { html, useState } from "../../lib/html.js";
import { store, useWorld } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { cleanText } from "../../lib/format.js";
import * as E from "../../engine/index.js";
import { healthRead, noteRead, careAlert, careSaid, worstOf, worstRead, mustCare, signOf, stopFor, helpLink, plainText, bellyAche, STEP_DO, BELLY_DO, HEAD_DO } from "../../ai/health-read.js";
import { STOP_SCREEN } from "../../ai/safety.js";
import { meanwhile, meanwhileCall } from "../../ai/heavy-answers.js";
import { isCareZone } from "../../domain/zones.js";
import { LS_PREFIX } from "../../config.js";
import { hash } from "../../lib/rng.js";
import { Button, Notice } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast, useStopScreen } from "../../ui/screen.js";
import { useReveal } from "../../ui/reveal.js";
import { coachReceives, coachAway, alertLine, alertReachText } from "./coach-reach.js";
import { ReachButtons } from "./reach-sheet.js";
import { askWho, raiseSaid, SOLO_ALERT } from "./danger-ask.js";
import { stopEcho } from "./echo.js";
import { heardDark } from "./listen.js";

/** @typedef {import("../../ai/health-read.js").HealthRead} HealthRead */
/** Des mots de l'élève, ce qu'ils disent, et ce à quoi une alerte se rattache. @typedef {{ text: string, read: HealthRead, link: import("./danger-ask.js").AlertLink }} Said */

const NB = "\u00a0";
/** Ce qui doit alerter après une gêne : quand arrêter et montrer la zone à un médecin. */
export const GENE_WATCH = `Ce qui doit t'alerter${NB}: la douleur augmente, ça gonfle, ça bloque, ou tu ne peux plus t'appuyer dessus. Alors arrête, et fais-toi examiner par un médecin.`;
/** La même chose pour une gêne sans articulation ni muscle nommés (tête, « mal partout », « c'est grave ? »). */
export const GENE_WATCH_ANY = `Ce qui doit t'alerter${NB}: la douleur augmente ou ne passe pas. Alors arrête, et fais-toi examiner par un médecin.`;

/**
 * Ce qu'une séance laisse de plus sérieux en mots (`E.sessionWords` : mot de fin, mot d'« Arrêter là » ; la note d'une douleur de
 * ce jour-là, si elle parle d'un signe), et ce à quoi une alerte se rattache : la séance, et le message déjà parti dans le fil.
 * null : pas de mot, ou rien sur la santé.
 * @param {import("../../lib/types.js").World} w @param {string} clientId @param {import("../../lib/types.js").SessionLog|null|undefined} log
 * @returns {Said|null}
 */
export function sessionSaid(w, clientId, log) {
  const words = log ? E.sessionWords(w, clientId, log) : [], mother = E.isMother(E.clientOf(w, clientId));
  const day = log ? Object.values(E.daysOf(w, clientId)).find(d => !!d && Array.isArray(d.sessions) && d.sessions.some(l => l && l.id === log.id)) : null;
  const hit = worstOf([...words.map(x => x.text), ...E.painWords(day).filter(x => mustCare(noteRead(x.zone, x.text, mother)))], mother);
  if (!log || !hit) return null;
  const msg = words.find(x => x.msgId && x.text === hit.text);
  return { ...hit, link: { logId: log.id, ...(msg ? { msgId: msg.msgId, quoted: true } : {}) } };
}

/** L'empreinte de ces mots, pour un jour ou une page (jamais les mots). @param {import("../../lib/types.js").Client} me @param {string} text @param {string} when */
const saidId = (me, text, when) => `${when}:${hash(`${me.id}|${text}`).toString(36)}`;

/** Le signe déjà signalé aujourd'hui avec ce texte (alerte encore active) ? @param {import("../../lib/types.js").World} w @param {import("../../lib/types.js").Client} me @param {string} text */
const toldOf = (w, me, text) => { const note = cleanText(text, 500); return E.activeAlertsOf(E.daysOf(w, me.id)[E.todayOf(me, Date.now())]).some(a => a.note === note); };

/** La gêne de cette zone est-elle déjà notée aujourd'hui (« J'ai mal », forme du jour) ? @param {import("../../lib/types.js").World} w @param {import("../../lib/types.js").Client} me @param {string|null} zone */
const painNoted = (w, me, zone) => { const day = E.daysOf(w, me.id)[E.todayOf(me, Date.now())]; return E.painListOf(day && day.readiness).some(p => !zone || p.zone === zone); };

/**
 * Ces mots ont-ils eu leur suite aujourd'hui : signalés avec une alerte, ou la gêne notée ? (la dictée n'attend plus)
 * @param {import("../../lib/types.js").World} w @param {import("../../lib/types.js").Client} me @param {string} text @param {HealthRead} read
 */
export const saidDone = (w, me, text, read) => (read.kind === "gene" ? painNoted(w, me, read.zone) : toldOf(w, me, text));

/** Les numéros d'aide, chacun à un toucher ; le premier en rouge s'il y a danger maintenant (le 17). @param {{ numbers: string[] }} p */
export const HelpNumbers = ({ numbers }) => html`<div class="hstack wrap" style="--gap:8px">${numbers.map((n, i) => { const go = helpLink(n);
  return go && html`<a key=${n} class=${`btn ${n === "17" && i === 0 ? "danger" : "secondary"}`} href=${go.href}><${Icon} name=${n === "114" ? "message-circle" : "phone"} />${go.label}</a>`; })}</div>`;
/** Une conduite en plusieurs lignes : la première, les numéros tout de suite après (petit écran : ils ne sont jamais sous le pli), puis le reste. @param {{ text: string, acts: any, more?: string[] }} p */
export function HelpLines({ text, acts, more = [] }) {
  const [lead, ...rest] = [...text.split("\n"), ...more].filter(Boolean);
  return html`<div class="sb-help"><p>${lead}</p>${acts}${rest.map(p => html`<p key=${p}>${p}</p>`)}</div>`;
}

/**
 * Ce qui pèse sans être un signe (« j'en peux plus », « je mange presque plus rien »), sous le message ou le bilan qui vient de partir :
 * ce qui aide en attendant, et le numéro cité, à toucher. `before` : une phrase devant ; `alone` : personne ne va répondre ; `onClose` :
 * « Compris ». null : rien à ajouter.
 * @param {{ me: import("../../lib/types.js").Client|null|undefined, text: string, before?: string, alone?: boolean, onClose?: (() => void)|null }} p
 */
export function HeavySaid({ me, text, before = "", alone = false, onClose = null }) {
  const born = !!me && !!E.isMother(me), say = meanwhile(text, { born, alone }), call = meanwhileCall(text, { born });
  if (!say) return null;
  return html`<${Notice} tone="info" icon="heart" action=${(call || onClose) && html`<div class="hstack wrap" style="--gap:8px" onClickCapture=${stopEcho}>${call && html`<${HelpNumbers} numbers=${[call]} />`}
      ${onClose && html`<${Button} kind="ghost" onClick=${onClose}>Compris<//>`}</div>`}>${before ? `${before} ` : ""}${say}<//>`;
}

/**
 * @param {{ me: import("../../lib/types.js").Client, text: string, read?: HealthRead|null, link?: import("./danger-ask.js").AlertLink,
 *   past?: boolean, more?: string, once?: string, inThread?: boolean, quiet?: boolean, onPain?: ((zone: string|null) => void)|null, onClose?: (() => void)|null, onAnswer?: ((mine: boolean) => void)|null }} p
 *   read : la lecture, si l'écran l'a déjà ; link : la séance ou le message auquel l'alerte se rattache ; past : l'écran parle du
 *   passé (bilan de la semaine) ; more : une phrase après la conduite (« Léa a ton message… ») ; onPain : ouvrir la note d'une
 *   douleur (une gêne, ou la zone d'un accident) ; onClose : « Compris » (sinon la carte reste) ; onAnswer : « C'est de toi que tu parles ? » a sa réponse ; once : une
 *   page qu'on rouvre (« bilan-2026-12-21 »), où un « Non » reste répondu, et où la carte des violences, une fois lue, ne revient pas ;
 *   inThread : ces mots sont un message du fil (il s'efface) ; quiet : ils partent déjà au coach (questionnaire), rien d'autre à envoyer
 */
export function HealthSaid({ me, text, read, link, past = false, more = "", once = "", inThread = false, quiet = false, onPain = null, onClose = null, onAnswer = null }) {
  const w = useWorld();
  const toast = useToast();
  const stop = useStopScreen();
  const [off, setOff] = useState(false);
  const said = read === undefined ? healthRead(text, E.isMother(me)) : read;
  const r = past && said && said.kind === "alerte" ? { ...said, past: /** @type {const} */ (true) } : said;
  if (!r || off) return null;
  const coach = w.coach ? w.coach.firstName : null;
  const harmed = r.kind === "violence", kept = harmed && !!once;
  if (kept && readIds().includes(saidId(me, text, once))) return null;
  const close = () => {
    haptic("tick");
    if ((r.kind === "proche" || harmed) && once) markRead([saidId(me, text, once)]);
    if (r.kind === "proche" && onAnswer) onAnswer(false);
    if (onClose) onClose(); else setOff(true);
  };
  if (r.kind === "gene") {
    const belly = !r.zone && bellyAche(plainText(text)), zone = belly ? "abdos" : r.zone;
    // Déjà notée aujourd'hui : rien à redemander.
    if (!onPain || painNoted(w, me, zone)) return null;
    return html`<${Notice} tone="info" icon="hand" title=${belly ? `Mal au ventre${NB}?` : zone ? `Une gêne ${E.zoneAu(zone)}${NB}?` : `Une gêne${NB}?`}
      action=${html`<div class="hstack wrap" style="--gap:8px" onClickCapture=${stopEcho}><${Button} kind="secondary" icon="hand" onClick=${() => onPain(zone)}>Noter une douleur<//>
        ${onClose && html`<${Button} kind="ghost" onClick=${close}>Compris<//>`}</div>`}>
      ${belly ? BELLY_DO : zone === "tete" ? HEAD_DO : r.step ? `${STEP_DO} Puis note-la dans ta forme du jour${NB}: tes séances en tiennent compte.` : `Note-la dans ta forme du jour${NB}: tes séances en tiennent compte. ${isCareZone(zone) ? GENE_WATCH : GENE_WATCH_ANY}`}${more ? ` ${more}` : ""}
    <//>`;
  }
  const c = careSaid(r, E.helpWho(me, E.todayOf(me, Date.now())));
  if (!c) return null;
  const told = toldOf(w, me, text), away = coachAway(w);
  // Un accident sans alerte (« un haltère sur le pied ») : la zone se note, et ses séances la ménagent.
  const hitZone = onPain && r.kind === "alerte" && r.accident && r.zone && !c.tell && !painNoted(w, me, r.zone) ? r.zone : null;
  if (r.kind === "proche" && !told && once && readIds().includes(saidId(me, text, once))) return null;
  const ask = r.kind === "proche" && !told ? askWho({ me, kind: r.danger, text, coach, reach: !!coach && coachReceives(w), link }) : undefined;
  // Prévenu, mais rien ne part d'ici : le message à envoyer soi-même, déjà écrit.
  const reach = told && away && coach ? html`<${ReachButtons} coach=${coach} text=${alertReachText(signOf(r.kind === "proche" ? r.danger : careAlert(r), text), coach, me.firstName)} />` : null;
  if (r.kind === "proche" && told) return html`<${Notice} tone="danger" icon="shield-alert" action=${reach && html`<div class="sh-said-acts" onClickCapture=${stopEcho}>${reach}</div>`}>${coach ? alertLine(w, coach) : SOLO_ALERT}<//>`;
  /** Prévenir le coach (ou noter le malaise, l'accident) : une alerte avec ses mots, comme dans l'assistant ; elle s'annule. */
  const tell = () => {
    const token = raiseSaid({ me, kind: careAlert(r), text, link, undoable: true });
    if (!token) { toast(coach ? `Impossible de prévenir ${coach} d'ici. Écris-lui directement.` : "Impossible à noter pour l'instant. Réessaie.", { tone: "danger" }); return; }
    haptic("success");
    toast(coach ? alertLine(store.get(), coach) : SOLO_ALERT, { tone: away ? "info" : "ok", icon: away ? "smartphone" : "shield-alert", undo: () => store.revert(token) });
  };
  /** « Oui, c'est de moi » : l'alerte, puis l'écran d'arrêt (sans reposer la question). */
  const itsMe = () => {
    if (!ask || !ask.me || r.kind !== "proche") return;
    ask.me.onYes();
    stop(stopFor(r.danger, text, E.isMother(me)), "repos");
    if (onAnswer) onAnswer(true);
  };
  const numbers = c.numbers ? html`<${HelpNumbers} numbers=${c.numbers} />` : null;
  return html`<${Notice} tone=${c.tone} icon=${c.tone === "danger" ? "shield-alert" : r.kind === "proche" ? "circle-help" : c.listen || c.harm ? "heart" : "info"} title=${c.title}
    action=${html`<div class="stack sh-said-acts" style="--gap:8px" onClickCapture=${stopEcho}>${reach}<div class="hstack wrap" style="--gap:8px">
      ${c.call && html`<a class="btn secondary" href="tel:15"><${Icon} name="phone" />Appeler le 15</a>`}
      ${c.listen && html`<a class="btn secondary" href=${STOP_SCREEN.prevention.href}><${Icon} name="phone" />Appeler le ${STOP_SCREEN.prevention.number}</a>`}
      ${c.tell && !told && !quiet && html`<${Button} kind="danger-soft" icon="shield-alert" onClick=${tell}>${coach ? `Prévenir ${coach}` : careAlert(r) === "autre" ? "Noter cet accident" : "Noter ce malaise"}<//>`}
      ${hitZone && html`<${Button} kind="secondary" icon="hand" onClick=${() => onPain && onPain(hitZone)}>Noter une douleur<//>`}
      ${ask && ask.me && html`<${Button} kind="secondary" onClick=${itsMe}>${ask.me.yes}<//><${Button} kind="ghost" onClick=${close}>${ask.me.no}<//>`}
      ${(onClose || kept) && r.kind !== "proche" && html`<${Button} kind="ghost" onClick=${close}>Compris<//>`}
    </div></div>`}>
    ${c.harm ? "" : c.text}${ask && ask.me && ask.me.note ? ` ${ask.me.note}` : ""}${told ? ` ${coach ? alertLine(w, coach) : SOLO_ALERT}` : ""}${c.harm ? html`<${HelpLines} text=${c.text} more=${[`L'app ne prévient personne à ta place.${more ? ` ${more}` : ""}`, inThread ? `Quelqu'un regarde ton téléphone${NB}? Touche ton message pour l'effacer d'ici.` : kept ? `Quelqu'un regarde ton téléphone${NB}? «${NB}Compris${NB}» enlève cette carte pour de bon.` : ""]} acts=${numbers} />` : more && !(told && away) ? ` ${more}` : ""}
  <//>`;
}

/**
 * Un champ qui n'est ni un message, ni une note de santé (repas, message tout prêt pour un SMS) : `check(texte)` au moment de noter
 * ou d'envoyer. Signe grave : l'écran d'arrêt, puis « C'est de toi que tu parles ? », comme la dictée ; un mot d'alerte : sa carte,
 * à poser sous le champ (`card`), jusqu'à « Compris ». Le reste : rien. `check` dit s'il y a quelque chose à lire. La carte vient
 * sous les yeux d'elle-même : en bas d'une feuille, elle s'ouvrait derrière les boutons.
 * @param {import("../../lib/types.js").Client|null|undefined} me @returns {{ check: (text: string) => boolean, card: any }}
 */
export function useFieldSaid(me) {
  const stop = useStopScreen();
  const [text, setText] = useState("");
  const seen = useReveal(text);
  const check = (/** @type {string} */ t) => {
    const mother = E.isMother(me), r = me ? healthRead(t, mother) : null;
    const care = mustCare(r);
    setText(care ? t : "");
    if (!me || !r || r.kind !== "danger") return care;
    const w = store.get();
    if (r.danger === "idees_noires") heardDark(me.id);
    stop(stopFor(r.danger, t, mother), "repos", askWho({ me, kind: r.danger, text: t, coach: w.coach ? w.coach.firstName : null, reach: !!w.coach && coachReceives(w) }));
    return true;
  };
  return { check, card: me && text ? html`<div class="sa-said" role="status" ref=${seen}><${HealthSaid} key=${text} me=${me} text=${text} onClose=${() => setText("")} /></div>` : null };
}

/** Cartes du jour déjà lues sur cet appareil (« Compris », « Non ») : elles ne reviennent pas à chaque ouverture. Une empreinte
 * des mots et du jour, jamais les mots. */
const READ_KEY = `${LS_PREFIX}sa-dit-lu`;
/** @returns {string[]} */
const readIds = () => { try { const v = JSON.parse(localStorage.getItem(READ_KEY) || "[]"); return Array.isArray(v) ? v.filter(x => typeof x === "string") : []; } catch { return []; } };
/** @param {string[]} ids */
const markRead = ids => { try { localStorage.setItem(READ_KEY, JSON.stringify([...readIds().filter(x => !ids.includes(x)), ...ids].slice(-20))); } catch { /* stockage plein ou interdit : la carte reviendra */ } };

/**
 * UNE carte pour les mots d'aujourd'hui : les plus sérieux que l'élève n'a pas encore lus ; « Compris » vaut pour tous. Une gêne
 * a son bouton « Noter une douleur ».
 * @param {{ base: string, me: import("../../lib/types.js").Client, hits: Said[] }} p
 */
function SaidCard({ base, me, hits }) {
  const nav = useNav();
  const [, again] = useState(0);
  const idOf = (/** @type {Said} */ h) => saidId(me, h.text, E.todayOf(me, Date.now()));
  const seen = readIds(), left = hits.filter(h => !seen.includes(idOf(h))), hit = worstRead(left);
  if (!hit || (hit.read.kind !== "gene" && !careSaid(hit.read))) return null;
  return html`<div class="sa-said" role="status"><${HealthSaid} key=${hit.text} me=${me} text=${hit.text} read=${hit.read} link=${hit.link} onClose=${() => { markRead(left.map(idOf)); again(n => n + 1); }}
    onPain=${(/** @type {string|null} */ zone) => nav.go(`${base}/forme?douleur=1${zone ? `&zone=${encodeURIComponent(zone)}` : ""}`)} /></div>`;
}

/**
 * La carte du mot laissé avec une séance (félicitations, « Séance faite ») : la conduite d'abord, tant que l'élève ne l'a pas lue.
 * @param {{ base: string, me: import("../../lib/types.js").Client, w: import("../../lib/types.js").World, log: import("../../lib/types.js").SessionLog }} p
 */
export function SessionSaid({ base, me, w, log }) {
  const hit = sessionSaid(w, me.id, log);
  return html`<${SaidCard} base=${base} me=${me} hits=${hit ? [hit] : []} />`;
}

/**
 * Sur Aujourd'hui, au-dessus de la carte du jour : un mot d'aujourd'hui parle d'un signe (« la tête qui tourne à la fin »,
 * « arrêtée, j'ai vomi », la note d'une douleur). La conduite passe avant « Commencer » et « Séance faite ». Rien une fois
 * l'alerte envoyée : sa carte parle ; ni pour une gêne : « Séance faite » dit où la noter ; ni pour des violences : l'accueil est
 * l'écran qu'un autre peut voir.
 * @param {{ base: string, me: import("../../lib/types.js").Client, w: import("../../lib/types.js").World, date: string }} p
 */
export function SaidToday({ base, me, w, date }) {
  const day = E.daysOf(w, me.id)[date];
  if (!day || E.activeAlertsOf(day).length) return null;
  const note = worstOf(E.painWords(day), E.isMother(me)), logs = Array.isArray(day.sessions) ? day.sessions : [];
  const hits = [...logs.map(l => (l && l.status !== "en_cours" ? sessionSaid(w, me.id, l) : null)), note ? { ...note, link: {} } : null];
  return html`<${SaidCard} base=${base} me=${me} hits=${/** @type {Said[]} */ (hits.filter(h => !!h && mustCare(h.read) && h.read.kind !== "violence"))} />`;
}
