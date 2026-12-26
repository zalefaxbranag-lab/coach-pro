// @ts-check
/**
 * Assistant privé de l'élève : ses questions sur la séance, l'assiette et l'app, réponses de l'IA étiquetées, transmission au coach
 * en un geste. Historique privé (`w.assistant[clientId]`) : le coach ne voit rien, sauf ce qui lui est transmis.
 * Une question courante (src/ai/faq.js) a sa réponse tout de suite, sans IA : le téléphone connaît les écrans, les réglages et le
 * programme, pas l'IA. « Demander à l'IA » reste à un toucher, et la même question posée deux fois y va d'elle-même.
 * Sécurité : `healthRead` avant tout appel (écran d'arrêt, aucun appel). Un mot d'alerte (tête qui tourne, souffle, cœur),
 * la crainte d'un signe ou un signe chez quelqu'un d'autre : la conduite fixe, la même que dans le fil et la dictée, sans IA
 * (`care`, ELV-02). Quelqu'un lui fait du mal (`harm`) : les numéros d'aide, rien vers l'IA ni vers le coach, et « Effacer cet
 * échange ». Repli honnête si l'IA ne répond pas (« réponse automatique »). Solo : pas de transmission.
 * Tant que le coach n'a pas voulu de l'IA (règle « aide ») : les réponses écrites de l'app, rien d'autre ; le reste se transmet.
 * Sous le titre, avant la première question : qui ne voit rien ici, et que certaines questions partent à une IA (EL1-10).
 */
import { html, useState, useEffect, useMemo, useRef, useLayoutEffect } from "../../lib/html.js";
import * as E from "../../engine/index.js";
import { store, useWorld, useNow, pushAssistant, setAssistant, dropAssistant } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { uid } from "../../lib/ids.js";
import { haptic } from "../../lib/haptics.js";
import { cleanText } from "../../lib/format.js";
import { calendarKey, fmtTime } from "../../lib/dates.js";
import { scrollInto } from "../../lib/scroll.js";
import { callAI, aiAvailable } from "../../ai/relay.js";
import { localAnswer } from "../../ai/fallback.js";
import { healthRead, signOf, stopFor, helpLink } from "../../ai/health-read.js";
import { MeButton } from "./me-button.js";
import { HelpLines, HelpNumbers } from "./health-said.js";
import { TopBar, PageHead, AiBadge, Badge, Button, IconButton, LinkButton, List, Row, TextArea, Notice, Chip, Chips, Skeleton, Status } from "../../ui/components.js";
import { More } from "../../ui/more.js";
import { Sheet } from "../../ui/sheet.js";
import { Icon } from "../../ui/icons.js";
import { useToast, useConfirm, useStopScreen } from "../../ui/screen.js";
import { dayLabel, frSpace } from "./thread-model.js";
import { questionCtx, localCtx, sheetFor, answersLocally, answerExtras, callFor, alertWorld, placeOf } from "./assistant-ctx.js";
import { dangerAlreadyShown } from "./thread-composer.js";
import { coachAway, coachLater, coachUnreached, stillHere, alertLine, notReceivedLine, reachText, alertReachText } from "./coach-reach.js";
import { askWho, SOLO_ALERT } from "./danger-ask.js";
import { heardDark, ListenCard } from "./listen.js";
import { ReachSheet } from "./reach-sheet.js";
import { HowToSheet } from "./session-sheets.js";
import { useInstallWay } from "./install-help.js";
import { getExercise } from "../../domain/exercises.js";
import { videoUrlOf } from "../../domain/program.js";
import { NB } from "./settings-words.js";

/** @typedef {import("../../lib/types.js").AssistantTurn} AssistantTurn */

const MAX_Q = 1500;
/** Questions proposées quand le fil est vide (des mots qui ne culpabilisent pas : « pas pu », jamais « raté », EN-15). */
export const SUGGESTIONS = Object.freeze(["Comment marche l'app ?", "Quel poids prendre pour commencer ?", "Je mange quoi avant ma séance ?", "Je peux remplacer le squat ?", "Je n'ai pas pu faire ma séance, je fais quoi ?", "Je ressens une gêne au genou"]);
/** Devant une réponse toute prête dont le téléphone n'est pas sûr (`unsure`, fallback.js), quand l'IA ne peut pas la relire. */
const UNSURE = "Sans l'IA, je ne suis pas sûr de bien te lire. La réponse la plus proche :";
/** La même, quand la panne vient d'être dite. */
const UNSURE_DOWN = "Je ne suis pas sûr de bien te lire. La réponse la plus proche :";
/** Réponse fixe (jamais générée) quand le relais signale un danger que l'analyse locale n'avait pas vu. */
const SAFE_REPLY = "Ce que tu décris peut être sérieux : je ne peux pas te répondre là-dessus. Si tu te sens mal maintenant, appelle le 15 ou le 112.";
const reduced = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };
/** Dernière question venue du fil (« Question pratique ? ») déjà posée : un retour sur l'écran ne la repose pas. */
let askedFromThread = "";

/** @param {{ base: string, mode?: 'demo'|'suivi'|'solo' }} props */
export function AssistantView({ base, mode = "demo" }) {
  const w = useWorld();
  const nav = useNav();
  const toast = useToast();
  const stop = useStopScreen();
  const confirm = useConfirm();
  const now = useNow(30000);
  const me = w.clients.find(c => c.id === w.me.clientId) || null;
  const coach = mode === "solo" ? null : w.coach;
  const coachName = coach ? coach.firstName : "";
  const title = "Assistant";
  const turns = useMemo(() => (me && w.assistant && Array.isArray(w.assistant[me.id]) ? w.assistant[me.id] : []), [w.assistant, me]);
  const questionsOff = !!coach && E.rulesOf(w).assistant === "saisies";
  /** Ce coach s'en tient aux réponses écrites de l'app : pas une panne, un choix. */
  const written = !!coach && E.rulesOf(w).assistant === "aide", online = !written && aiAvailable();
  const installed = useInstallWay() === "deja";
  /** Question venue du fil (`?q=`) : posée tout de suite, une seule fois. */
  const fromThread = cleanText((nav.params && nav.params.q) || "", MAX_Q);
  const [text, setText] = useState(() => (fromThread && fromThread !== askedFromThread ? fromThread : ""));
  const [pending, setPending] = useState(/** @type {{ id: string, ac: AbortController }|null} */ (null));
  const [blocked, setBlocked] = useState(/** @type {string|null} */ (null));
  /** L'écran d'écoute s'est ouvert pendant cette visite. */
  const [listen, setListen] = useState(false);
  /** Téléphone d'un élève invité : message prêt à envoyer soi-même au coach (SMS, WhatsApp), feuille ouverte. */
  const [reach, setReach] = useState(/** @type {{ text: string, title?: string }|null} */ (null));
  /** « Où vont mes questions ? » ; toutes les idées de questions. */
  const [about, setAbout] = useState(false), [ideas, setIdeas] = useState(false);
  /** Fiche « Comment faire ? » ouverte depuis une réponse (id d'exercice). */
  const [how, setHow] = useState("");
  const scroller = useRef(/** @type {HTMLDivElement|null} */ (null));
  const box = useRef(/** @type {HTMLDivElement|null} */ (null));
  const tz = me ? E.tzOf(me) : "Europe/Paris";
  const todayCal = calendarKey(now, tz);

  const atBottom = useRef(true);
  /** @param {boolean} smooth */
  const toBottom = smooth => {
    const el = scroller.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth && !reduced() ? "smooth" : "auto" });
    atBottom.current = true;
  };
  /** La dernière réponse, en entier ou depuis son début : plus haute que l'écran, la montrer par la fin en cacherait l'essentiel. @param {boolean} smooth */
  const toLast = smooth => {
    const el = scroller.current, turn = el ? [...el.querySelectorAll(".sb-turn")].pop() : null, card = turn ? turn.querySelector(".sb-answer") : null;
    if (el && card && card.getBoundingClientRect().height > el.clientHeight - 24) { atBottom.current = false; scrollInto(card, "start", smooth); }
    else toBottom(smooth);
  };
  useLayoutEffect(() => { toLast(false); }, []);
  // La zone de saisie grandit (texte, avertissement) : on reste collé en bas si on y était.
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    let h = el.clientHeight;
    if (atBottom.current) el.scrollTop = el.scrollHeight; // le composer a pu grandir avant (texte repris)
    const ro = new ResizeObserver(() => {
      if (el.clientHeight !== h && atBottom.current) el.scrollTop = el.scrollHeight;
      h = el.clientHeight;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const onScroll = () => { const el = scroller.current; if (el) atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; };
  const count = turns.length;
  // IA injoignable (K16) : seules les suggestions auxquelles la réponse automatique répond vraiment.
  const suggestions = useMemo(() => {
    if (online || !me || count) return SUGGESTIONS;
    const ctx = localCtx(w, me.id, now);
    return SUGGESTIONS.filter(s => answersLocally(localAnswer, s, ctx));
  }, [online, me, count, w, now]);
  const lastA = count ? turns[count - 1].a || "" : "";
  useEffect(() => { requestAnimationFrame(() => toLast(true)); }, [count, lastA, pending ? pending.id : ""]);
  useEffect(() => {
    const ta = /** @type {HTMLTextAreaElement|null} */ (box.current && box.current.querySelector("textarea"));
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = `${Math.min(ta.scrollHeight + 2, 132)}px`;
  }, [text]);

  // Question venue du fil : posée dès l'ouverture (`ask` est prêt quand l'effet tourne, après le rendu).
  useEffect(() => {
    if (!fromThread || fromThread === askedFromThread || questionsOff || !me) return;
    askedFromThread = fromThread;
    ask(fromThread);
  }, []);
  if (!me) return null;

  /** Signe grave dans une question : l'écran d'arrêt, qui demande de qui il s'agit (RE-05) ; des idées noires ne restent pas dans le
   * champ, une porte ouverte prend leur place (E5-07). @param {any} kind @param {string} q @param {() => void} [after] */
  const halt = (kind, q, after) => {
    if (kind === "idees_noires") { heardDark(me.id); setText(""); setBlocked(null); setListen(true); }
    stop(stopFor(kind, q, E.isMother(me)), "repos", askWho({ me, kind, text: q, coach: coach ? coachName : null, reach: !!coach && !coachUnreached(store.get()),
      after: () => { if (after) after(); nav.go(base, { replace: true }); } }));
  };
  /**
   * Pose une question (nouvelle, ou reposée après une réponse interrompue). `deep` : « Demander à l'IA », même si le téléphone sait répondre.
   * @param {string} raw @param {AssistantTurn} [again] @param {boolean} [deep]
   */
  const ask = async (raw, again, deep) => {
    const q = cleanText(raw, MAX_Q);
    if (!q || pending) return;
    const d = healthRead(q, E.isMother(me));
    if (d && d.kind === "danger") { setText(q); setBlocked(q); halt(d.danger, q, () => { setText(""); setBlocked(null); }); return; }
    setBlocked(null);
    const t0 = Date.now();
    const id = again ? again.id : uid("as"), before = turns[turns.length - 1];
    // La même question, mot pour mot, juste après sa réponse toute prête : elle n'a pas suffi.
    const toAI = deep || (!again && !!before && before.more === true && before.q.toLowerCase() === q.toLowerCase());
    /** @type {any} */
    let token = null;
    if (!again) {
      token = store.update("Question à l'assistant", x => E.noteSaid(pushAssistant(x, me.id, { id, at: t0, q }), { clientId: me.id, text: q, priv: true }, t0)); // grossesse dite ici : prudence sur les calories, sans rien dire au coach (VE-07)
      if (!token) { toast("Question impossible à enregistrer.", { tone: "danger" }); return; }
      setText("");
    }
    haptic("tap");
    // Deux contextes : `ctx` part à l'IA (minimal) ; `lctx` (plan, règles, matériel) reste sur le téléphone.
    const ctx = questionCtx(store.get(), me.id, t0);
    const lctx = localCtx(store.get(), me.id, t0);
    const f = /** @type {any} */ (localAnswer(q, /** @type {any} */ ({ ...lctx, installed })));
    // Gêne à noter, malaise ou accident à signaler : proposés quelle que soit la réponse (IA ou automatique).
    const extras = answerExtras(f);
    /** @param {Partial<AssistantTurn>} patch @param {string} label */
    const answer = (patch, label) => {
      const safety = patch.label === "message de sécurité"; // rien d'autre à côté d'un message de sécurité
      store.update(label, x => setAssistant(x, me.id, id, /** @type {any} */ (safety ? patch : { ...patch, ...extras, call: callFor(patch.a, extras, patch.ai === true || !!(f && f.care)) || undefined })), { undoable: false });
    };
    /** @param {string} [why] pourquoi l'IA n'a pas répondu, dit en tête de la réponse */
    const fallback = why => {
      if (f && f.danger) {
        halt(f.kind || "autre", q);
        answer({ a: SAFE_REPLY, label: "message de sécurité", ai: false, toCoach: !!coach }, "Message de sécurité");
        return;
      }
      // `toCoach` veut dire « proposer de transmettre » : rien ne part sans le geste de l'élève (« Transmettre à … »).
      const said = f && typeof f.reply === "string" && f.reply.trim() ? f.reply : "Je ne peux pas te répondre pour le moment.";
      // Un mot que cette réponse n'explique pas : le téléphone le dit, au lieu de répondre à côté avec assurance.
      const a = [why, f && f.unsure && !f.care && (why || written ? UNSURE_DOWN : UNSURE), said].filter(Boolean).join("\n");
      answer({ a, label: (f && f.label) || "réponse automatique", ai: false, toCoach: !!coach && !!f && f.toCoach === true, more: online && !!ctx && !(f && f.care && !f.unsure) ? true : undefined }, "Réponse automatique");
    };
    if (!online || !ctx || (f && (f.care || (f.quick && !toAI)))) { fallback(); return; }
    const ac = new AbortController();
    setPending({ id, ac });
    const fiche = sheetFor(f, lctx);
    const r = await callAI("question", { text: q, ctx: fiche ? { ...ctx, fiche } : ctx }, { signal: ac.signal });
    setPending(null);
    if (r.ok && r.result && r.result.danger) {
      halt(r.result.kind || "autre", q);
      answer({ a: SAFE_REPLY, label: "message de sécurité", ai: false, toCoach: !!coach }, "Message de sécurité");
      return;
    }
    if (r.ok && r.result && typeof r.result.reply === "string" && r.result.reply.trim()) {
      answer({ a: r.result.reply, ai: true, label: undefined, more: undefined, toCoach: !!coach && r.result.toCoach === true }, "Réponse de l'assistant");
      haptic("tick");
      return;
    }
    if (!r.ok && r.error && r.error.aborted) {
      // Annulé : la question disparaît et revient dans le champ.
      if (token && store.revert(token)) setText(q);
      return;
    }
    // Le téléphone sait répondre : sa réponse suffit. L'élève demandait l'IA, ou il ne reste rien à lire : la panne se dit en tête
    // de la réponse, pas dans un message posé par-dessus (petit écran, grands textes : il la cachait).
    fallback(toAI || !f || f.generic ? (!r.ok && r.error && r.error.message) || "L'IA n'est pas joignable pour l'instant." : "");
  };

  /** @param {AssistantTurn} turn */
  const forward = turn => {
    if (!coach) return;
    const t = Date.now();
    const token = store.update(`Question pour ${coachName}`, x => {
      const n = E.sendMessage(x, { clientId: me.id, from: "eleve", kind: "texte", text: turn.q, toCoach: true }, t);
      // L'heure du message, pas la nôtre : c'est elle qui relie la question à son message, si on le retire (unsend.js).
      return n === x ? x : setAssistant(n, me.id, turn.id, { sentAt: n.messages[n.messages.length - 1].at });
    });
    if (!token) { toast("Transmission impossible.", { tone: "danger" }); return; }
    haptic("success");
    // Téléphone d'un élève invité : la question reste ici, le coach ne la reçoit pas (EQ-15).
    // Le même texte, prêt à partir par SMS ou WhatsApp : un toucher sur « L'envoyer ».
    if (coachUnreached(store.get())) {
      toast(notReceivedLine(store.get(), coachName), { tone: "info", icon: "smartphone", undo: () => store.revert(token),
        action: { label: "L'envoyer", onClick: () => setReach({ text: reachText(coachName, me ? me.firstName : undefined, turn.q) }) } });
    } else if (coachLater(store.get())) toast(`Pas de réseau${NB}: ${coachName} l'aura dès que tu en retrouves.`, { tone: "info", icon: "wifi-off", undo: () => store.revert(token) });
    else toast(`Transmis à ${coachName}.`, { tone: "ok", undo: () => store.revert(token) });
  };

  /**
   * Prévenir le coach d'un malaise ou d'un accident (K1) : alerte rangée, séance en cours arrêtée, événement dans le fil. Annulable.
   * @param {AssistantTurn} turn
   */
  const alertCoach = turn => {
    const t = Date.now();
    const token = store.update(coach ? `Alerte pour ${coachName}` : turn.alert === "autre" ? "Accident noté" : "Malaise noté", x => alertWorld(x, me.id, turn, t));
    if (!token) { toast(coach ? `Impossible de prévenir ${coachName} d'ici. Écris-lui directement.` : "Impossible à noter pour l'instant. Réessaie.", { tone: "danger" }); return; }
    haptic("success");
    if (!coach) { toast(SOLO_ALERT, { tone: "ok", icon: "shield-alert", undo: () => store.revert(token) }); return; }
    // Jamais « transmise » là où rien ne part (démo reçue par un lien, pas de réseau) : dire de prévenir le coach soi-même.
    // L'élève a demandé à prévenir son coach : la feuille s'ouvre tout de suite avec le message écrit.
    if (coachAway(store.get())) {
      setReach({ text: alertReachText(signOf(String(turn.alert || ""), turn.q), coachName, me ? me.firstName : undefined), title: `Prévenir ${coachName} maintenant` });
      toast(alertLine(store.get(), coachName), { tone: "info", icon: "smartphone", undo: () => store.revert(token) });
    } else toast(`Alerte transmise à ${coachName}.`, { tone: "ok", icon: "shield-alert", undo: () => store.revert(token) });
  };
  /**
   * « C'est de toi que tu parles ? » › « Oui » : l'alerte avec ses mots, puis l'écran d'arrêt ; « Non » : la question s'en va.
   * @param {AssistantTurn} turn @param {boolean} mine
   */
  const sayWho = (turn, mine) => {
    const t = Date.now();
    haptic(mine ? "warn" : "tick");
    if (!mine) { store.update("Réponse à l'assistant", x => setAssistant(x, me.id, turn.id, { otherNo: true }), { undoable: false }); return; }
    store.update("Alerte signalée", x => alertWorld(x, me.id, { ...turn, alert: turn.other }, t), { undoable: false });
    stop(stopFor(/** @type {any} */ (turn.other), turn.q, E.isMother(me)), "repos");
  };
  /** Effacer un échange, ou tous. Pour de bon : la question est posée d'abord. @param {string} [id] */
  const erase = async id => {
    haptic("tap");
    const sure = await confirm(id ? { title: `Effacer cet échange${NB}?`, text: "Ta question et la réponse disparaissent de ce téléphone.", confirmLabel: "Effacer", danger: true }
      : { title: `Effacer tous tes échanges${NB}?`, text: `Tes questions et les réponses disparaissent de ce téléphone.${coach ? ` Ce que tu as déjà transmis à ${coachName} reste dans vos messages.` : ""}`, confirmLabel: "Effacer", danger: true });
    if (sure && store.update("Échange effacé", x => dropAssistant(x, me.id, id), { undoable: false })) toast(id ? "Échange effacé." : "Échanges effacés.", { tone: "ok" });
  };
  /** « Noter une douleur » : la forme du jour, question douleur ouverte. @param {AssistantTurn} turn */
  const notePain = turn => {
    const p = /** @type {any} */ (turn).pain;
    const zone = p && typeof p.zone === "string" ? p.zone : "";
    nav.go(`${base}/forme?douleur=1${zone ? `&zone=${encodeURIComponent(zone)}` : ""}`);
  };

  /** Vers le fil ; `shown` : l'écran d'arrêt a déjà été montré pour ce texte. @param {string} q @param {boolean} [shown] */
  const writeCoach = (q, shown) => {
    if (q && shown) dangerAlreadyShown(q);
    nav.go(`${base}/fil${q ? `?texte=${encodeURIComponent(q)}` : ""}`);
  };
  // Téléphone d'un élève invité (P2-8) : rien ne part d'ici. Signe grave décrit, alerte gardée ici : le message pour le
  // coach est déjà écrit, un toucher l'envoie par SMS ou WhatsApp.
  const unreachedHere = !!coach && coachUnreached(w), awayHere = !!coach && coachAway(w);
  /** @param {string} kind */
  const reachAlert = kind => setReach({ text: alertReachText(kind, coachName, me.firstName), title: `Prévenir ${coachName} maintenant` });
  const empty = turns.length === 0 && !pending;
  /** L'exercice de la fiche ouverte, avec la démo du coach s'il en a mis une dans le programme. */
  const shown = how ? getExercise(how) : null;
  const mine = shown ? (E.programFor(w, me.id)?.sessions || []).flatMap(s => s.blocks.flatMap(b => b.items)).find(i => i.exerciseId === shown.id && i.videoUrl) : null;

  const menu = html`<${More} title=${title} items=${[
    { icon: "lock", label: `Où vont mes questions${NB}?`, onClick: () => setAbout(true) },
    count > 0 && !pending && { icon: "trash-2", label: "Effacer mes échanges", danger: true, onClick: () => erase() }]} />`;
  // La barre du haut reste hors de la zone qui défile : l'arrivée en bas ne cache jamais le début.
  return html`<div class="sb-thread sb-assistant">
    ${coach ? html`<${TopBar} title=${title} fallback=${`${base}/fil`} right=${menu} />` : null}
    <div class="scroll sb-scroll" ref=${scroller} onScroll=${onScroll}>
      <div class="sb-list">
        ${!coach && html`<${PageHead} title=${title} right=${html`${menu}<${MeButton} base=${base} />`} />`}
        <div class="sb-ai-intro">
          <span class="sb-ai-mark" aria-hidden="true"><${Icon} name="sparkles" /></span>
          <div class="grow">
            <p class="sb-ai-lead">${written ? `Un mot, un geste, un bouton${NB}? Demande.` : "Demande tout, même le plus simple."}</p>
            <p class="sb-ai-private"><${Icon} name="lock" /><span>${coach ? `${coachName} ne voit rien ici.` : "C'est privé."}</span></p>
            ${online && !questionsOff && html`<p class="sb-ai-private"><${Icon} name="send" /><span>Certaines questions partent à une IA (États-Unis).</span></p>`}
          </div>
        </div>

        ${!online && !questionsOff && !written && html`<div class="mt12"><${Notice} tone="info" icon="cloud-off" title="L'assistant revient bientôt."
          action=${coach ? html`<${Button} kind="secondary" icon="message-circle" onClick=${() => writeCoach("")}>Écrire à ${coachName}<//>` : null}>
          En attendant, une réponse automatique te guide.
        <//></div>`}
        ${questionsOff && html`<div class="mt12"><${Notice} tone="info" icon="message-circle" title=${`Tes questions vont directement à ${coachName}.`}
          action=${html`<div class="hstack wrap" style="--gap:8px">
            <${Button} kind="primary" icon="message-circle" onClick=${() => writeCoach("")}>Écrire à ${coachName}<//>
            <${Button} kind="secondary" icon="mic" onClick=${() => nav.go(`${base}/dicter`)}>Dis-moi ce que tu as fait<//>
          </div>`}>
          L'assistant s'occupe de noter ce que tu as fait : séances, forme, repas.
        <//></div>`}

        <div class="spacer"></div>

        ${empty && !questionsOff && suggestions.length > 0 && html`<div class="sb-suggest-box">
          <${Chips} label="Questions fréquentes">
            ${(ideas ? suggestions : suggestions.slice(0, 4)).map(s => html`<${Chip} key=${s} onClick=${() => ask(s)}>${s}<//>`)}
          <//>
          ${!ideas && suggestions.length > 4 && html`<button type="button" class="sa-link sb-ideas" onClick=${() => { haptic("tick"); setIdeas(true); }}>Plus d'idées</button>`}
        </div>`}

        <div class="sb-rows" role="log" aria-label="Échanges avec l'assistant" aria-live="polite">
          ${turns.map((t, i) => html`<${Turn} key=${t.id} t=${t} tz=${tz} todayCal=${todayCal} coachName=${coachName}
            showDay=${i === 0 || calendarKey(turns[i - 1].at, tz) !== calendarKey(t.at, tz)}
            pending=${!!pending && pending.id === t.id} onCancel=${() => pending && pending.ac.abort()}
            onForward=${forward} onRetry=${() => ask(t.q, t)} onMore=${online && !questionsOff ? () => ask(t.q, t, true) : null} onOpenThread=${() => nav.go(`${base}/fil`)} busy=${!!pending}
            place=${t.go === "installer" && nav.root !== "/" ? null : placeOf(t.go, coachName)} onGo=${(/** @type {string} */ path) => { haptic("tap"); nav.go(`${base}${path}`); }}
            onNext=${i === turns.length - 1 && !questionsOff ? ask : null} onPain=${notePain} onHow=${setHow} onHealth=${() => nav.go(`${base}/sante`)} onErase=${erase} onAlert=${alertCoach} onWho=${sayWho} unreached=${unreachedHere} waits=${coach && !unreachedHere ? (/** @type {number} */ at) => stillHere(w, at) : null}
            onReach=${awayHere ? (/** @type {AssistantTurn} */ turn) => reachAlert(signOf(String(/** @type {any} */ (turn).alert || ""), turn.q)) : null} />`)}
        </div>
      </div>
    </div>

    ${!questionsOff && html`<div class="sb-composer">
      <div class="sb-composer-in">
        ${listen && html`<div class="sb-composer-note"><${ListenCard} me=${me} w=${w} now=${now} /></div>`}
        ${blocked && blocked === cleanText(text, MAX_Q) && html`<div class="sb-composer-note"><${Notice} tone="warn" icon="shield-alert"
          action=${coach ? (awayHere
            ? html`<${Button} kind="secondary" icon="send" onClick=${() => { const d = healthRead(blocked); reachAlert(d && d.kind === "danger" ? signOf(d.danger, blocked) : "autre"); }}>${`Prévenir ${coachName} (SMS, WhatsApp)`}<//>`
            : html`<${Button} kind="secondary" icon="message-circle" onClick=${() => writeCoach(blocked, true)}>Écrire à ${coachName}<//>`) : null}>
          ${coach ? `L'assistant ne peut pas répondre à ça. Écris directement à ${coachName}.` : "L'assistant ne peut pas répondre à ça. Parles-en à un professionnel de santé."}
        <//></div>`}
        <div class="sb-inputrow">
          <div class="sb-input" ref=${box}>
            <${TextArea} value=${text} onInput=${v => setText(v)} rows=${1} maxLength=${MAX_Q} placeholder="Pose ta question…"
              label="Question pour l'assistant" onSubmit=${() => ask(text)} />
          </div>
          <${IconButton} icon="send" kind="accent" label="Envoyer la question" onClick=${() => ask(text)} disabled=${!text.trim() || !!pending} class="sb-cbtn sb-send" />
        </div>
        ${text.length > MAX_Q - 200 && html`<div class="sb-count tnum">${text.length} / ${MAX_Q}</div>`}
      </div>
    </div>`}
    <${Sheet} open=${about} onClose=${() => setAbout(false)} title=${`Où vont mes questions${NB}?`}>
      <div class="wrap-rows"><${List}>
        <${Row} icon="lock" title="Ici, c'est privé" sub=${coach ? `${coachName} ne voit rien, sauf ce que tu lui transmets.` : "Personne d'autre ne lit ces échanges."} />
        <${Row} icon="smartphone" title="Questions courantes" sub="La réponse est déjà sur ton téléphone." />
        ${written && html`<${Row} icon="message-circle" title="Les autres questions" sub=${`Tu les transmets à ${coachName} d'un geste.`} />`}
        ${online && html`<${Row} icon="send" title="Les autres questions" sub=${`Elles partent à l'IA d'Anthropic (États-Unis), avec ton prénom, ${coach ? `celui ${E.deNom(coachName)}, ` : ""}ton objectif et tes séances de la semaine. Elle peut les garder jusqu'à 30 jours, sans s'en servir pour apprendre.`} />`}
      <//></div>
    <//>
    ${coach && html`<${ReachSheet} open=${!!reach} coach=${coachName} text=${reach ? reach.text : ""} title=${reach ? reach.title : undefined} onClose=${() => setReach(null)} />`}
    ${shown && html`<${HowToSheet} onClose=${() => setHow("")} item=${/** @type {any} */ ({ name: mine ? mine.name : shown.name, exerciseId: shown.id })} video=${mine ? videoUrlOf(mine.videoUrl) : ""} coach=${coachName || null} />`}
  </div>`;
}

/**
 * Un échange : la question (à droite), la réponse étiquetée (carte), les gestes proposés (noter une douleur, prévenir
 * le coach d'un malaise : le jour même seulement ; ouvrir le bon écran), « Demander à l'IA » sous une réponse toute prête, la transmission au coach.
 * @param {{ t: AssistantTurn, tz: string, todayCal: string, coachName: string, showDay: boolean, pending: boolean,
 *   busy: boolean, onCancel: () => void, onForward: (t: AssistantTurn) => void, onRetry: () => void, onMore: (() => void)|null, onOpenThread: () => void,
 *   place: ReturnType<typeof placeOf>, onGo: (path: string) => void, onNext?: ((q: string) => void)|null,
 *   onPain: (t: AssistantTurn) => void, onHow: (id: string) => void, onHealth: () => void, onErase: (id: string) => void, onAlert: ((t: AssistantTurn) => void)|null, onWho: (t: AssistantTurn, mine: boolean) => void, unreached?: boolean,
 *   onReach?: ((t: AssistantTurn) => void)|null, waits?: ((at: number) => boolean)|null }} p
 *   unreached : démo reçue par un lien, d'où rien ne part (EQ-15) : « gardé sur ce téléphone », jamais « transmis ».
 *   waits : vrai suivi ; écrit à cette heure-là, est-ce encore ici, faute de réseau ?
 */
function Turn({ t, tz, todayCal, coachName, showDay, pending, busy, onCancel, onForward, onRetry, onMore, onOpenThread, place, onGo, onNext = null, onPain, onHow, onHealth, onErase, onAlert, onWho, unreached = false, onReach = null, waits = null }) {
  const day = calendarKey(t.at, tz);
  const x = /** @type {AssistantTurn & { pain?: { zone: string|null }, alert?: string, alertAt?: number }} */ (t);
  const isToday = day === todayCal;
  const alertAt = typeof x.alertAt === "number" ? x.alertAt : 0;
  const late = !!waits && typeof t.sentAt === "number" && waits(t.sentAt); // transmis sans réseau : pas encore parti
  const canAlert = !!onAlert && typeof x.alert === "string" && !alertAt && isToday;
  const canPain = !!x.pain && isToday, canHealth = !!x.health && isToday, canHow = !!getExercise(x.how);
  const askWho = typeof t.other === "string" && !t.otherNo && !alertAt && isToday;
  const harm = Array.isArray(t.harm) && t.harm.length ? t.harm : null; // quelqu'un lui fait du mal : ni « Transmettre », ni IA
  const call = harm ? null : helpLink(t.call); // le numéro d'aide que cite la réponse
  const canMore = !!onMore && t.more === true && !t.ai && isToday && !t.sentAt;
  const more = canMore ? html`<${Button} kind="ghost" size="s" icon="sparkles" onClick=${onMore} disabled=${busy}>Demander à l'IA<//>` : null;
  return html`<div class="sb-turn">
    ${showDay && html`<div class="sb-day" role="separator"><span>${dayLabel(day, todayCal)}</span></div>`}
    <div class="sb-row mine first last">
      <div class="sb-col">
        <div class="sb-bubble"><div class="sb-text pre">${frSpace(t.q)}</div></div>
        <div class="sb-time">${fmtTime(t.at, tz)}</div>
      </div>
    </div>
    ${pending
      ? html`<div class="sb-answer card pad" aria-busy="true">
          <div class="hstack between"><span class="hstack small muted" style="--gap:8px"><${Icon} name="loader-circle" class="spin" />L'assistant réfléchit…</span>
            <${Button} kind="ghost" onClick=${onCancel}>Annuler<//></div>
          <div class="stack mt12" style="--gap:8px"><${Skeleton} w="92%" h=${12} /><${Skeleton} w="78%" h=${12} /><${Skeleton} w="55%" h=${12} /></div>
        </div>`
      : t.a
        ? html`<div class="sb-answer card pad">
            <div class="hstack between wrap" style="--gap:8px">
              ${t.ai ? html`<${AiBadge} />` : html`<${Badge} icon="bot">${cap1(t.label || "réponse automatique")}<//>`}
            </div>
            ${harm ? html`<div class="sb-answer-t"><${HelpLines} text=${frSpace(t.a)} acts=${html`<${HelpNumbers} numbers=${harm} />`} /></div>` : html`<div class="sb-answer-t pre">${frSpace(t.a)}</div>`}
            ${harm && html`<div class="sb-answer-acts mt12">
              <${Button} kind="ghost" icon="trash-2" onClick=${() => onErase(t.id)}>Effacer cet échange<//>
            </div>`}
            ${(canAlert || canPain || canHealth || canHow || place || call) && html`<div class="sb-answer-acts mt12">
              ${call && html`<${LinkButton} kind="secondary" href=${call.href} icon="phone">${call.label}<//>`}
              ${canAlert && html`<${Button} kind="danger-soft" icon="shield-alert" onClick=${() => onAlert && onAlert(t)}>${coachName ? `Prévenir ${coachName}` : x.alert === "autre" ? "Noter cet accident" : "Noter ce malaise"}<//>`}
              ${canPain && html`<${Button} kind="secondary" icon="hand" onClick=${() => onPain(t)}>Noter une douleur<//>`}
              ${canHealth && html`<${Button} kind="secondary" icon="heart" onClick=${onHealth}>Mettre à jour ma santé<//>`}
              ${canHow && html`<${Button} kind="secondary" icon="circle-help" onClick=${() => onHow(String(x.how))}>Comment faire${NB}?<//>`}
              ${place && (place.tel ? html`<${LinkButton} kind=${place.kind || "secondary"} href=${`tel:${place.tel}`} icon=${place.icon}>${place.label}<//>`
                : html`<${Button} kind="secondary" icon=${place.icon} onClick=${() => onGo(place.path || "")}>${place.label}<//>`)}
            </div>`}
            ${onNext && isToday && !busy && Array.isArray(t.next) && t.next.length > 0 && html`<div class="sb-suggest-box"><${Chips} label="Questions suivantes">
              ${t.next.map(q => html`<${Chip} key=${q} onClick=${() => onNext(q)}>${q}<//>`)}<//></div>`}
            ${askWho && html`<div class="mt12 stack" role="group" aria-label="De qui parles-tu ?" style="--gap:8px"><p class="strong">C'est de toi que tu parles${NB}?</p>
              <div class="hstack wrap" style="--gap:8px"><${Button} kind="secondary" onClick=${() => onWho(t, true)}>${coachName && !unreached ? `Oui, préviens ${coachName}` : "Oui, c'est moi"}<//>
                <${Button} kind="ghost" onClick=${() => onWho(t, false)}>Non<//></div></div>`}
            ${alertAt > 0 && (!coachName ? html`<div class="mt12"><${Status} tone="ok" label=${`Malaise noté · ${fmtTime(alertAt, tz)}`} /></div>` : unreached || (waits && waits(alertAt))
              ? html`<div class="mt12 stack" style="--gap:8px">
                  <${Status} tone="warn" icon="smartphone" label=${`${unreached ? "Alerte gardée sur ce téléphone" : "Alerte en attente du réseau"} · ${fmtTime(alertAt, tz)}`} />
                  <p class="small sub">${unreached ? "Elle ne part pas d'ici" : "Elle partira toute seule, plus tard"}${NB}: préviens ${coachName} toi-même (SMS ou appel).</p>
                  ${onReach && html`<div><${Button} kind="secondary" icon="send" onClick=${() => onReach(t)}>${`Prévenir ${coachName} (SMS, WhatsApp)`}<//></div>`}
                </div>`
              : html`<div class="sb-sent-row mt12">
                  <${Status} tone="ok" label=${`Alerte transmise à ${coachName} · ${fmtTime(alertAt, tz)}`} />
                  <${Button} kind="ghost" iconRight="chevron-right" onClick=${onOpenThread}>Voir mes messages<//>
                </div>`)}
            ${coachName && !harm && (t.sentAt
              ? html`<div class="sb-sent-row mt12">
                  <${Status} tone=${unreached || late ? "neutral" : "ok"} icon=${unreached ? "smartphone" : late ? "wifi-off" : undefined}
                    label=${`${unreached ? "Gardé sur ce téléphone" : late ? "En attente du réseau" : `Transmis à ${coachName}`} · ${fmtTime(t.sentAt, tz)}`} />
                  <${Button} kind="ghost" iconRight="chevron-right" onClick=${onOpenThread}>Voir mes messages<//>
                </div>`
              // Alerte transmise : la question est déjà chez le coach (note de l'alerte), rien à transmettre en plus.
              : alertAt > 0 ? null
              // Malaise : « Prévenir … » est le geste principal ; transmettre reste possible, en retrait.
              : t.toCoach && !canAlert
                ? html`${more && html`<div class="mt8 sb-fwd-ghost">${more}</div>`}<div class=${`sb-forward ${more ? "mt4" : "mt12"}`}>
                    <span class="small sub">Cette question est pour ${coachName}.</span>
                    <${Button} kind="primary" icon="send" onClick=${() => onForward(t)}>Transmettre à ${coachName}<//>
                  </div>`
                : html`<div class="mt8 sb-fwd-ghost">${more}<${Button} kind="ghost" size="s" icon="send" onClick=${() => onForward(t)}>Transmettre à ${coachName}<//></div>`)}
            ${!coachName && more && html`<div class="mt8 sb-fwd-ghost">${more}</div>`}
          </div>`
        : html`<div class="sb-answer card pad">
            <div class="small sub">Réponse interrompue.</div>
            <div class="mt8"><${Button} kind="secondary" icon="rotate-ccw" onClick=${onRetry} disabled=${busy}>Reposer la question<//></div>
          </div>`}
  </div>`;
}

/** @param {string} s */
const cap1 = s => (s ? s[0].toUpperCase() + s.slice(1) : s);
