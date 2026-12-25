// @ts-check
/**
 * Composer du fil : une photo (aperçu + légende), un texte qui grandit (5 lignes au plus), une note vocale (≤ 120 s, minuteur,
 * Annuler, Envoyer). De quelle séance on parle : proposé dès qu'il y a quelque chose à envoyer, jamais avant. Vit dans la
 * colonne de l'écran, au-dessus de la barre d'onglets (jamais en position fixe). Tout texte passe par `healthRead`, la même lecture que l'assistant et la
 * dictée (NE-08, ELV-02) : un signe grave écrit part chez le coach DÈS le premier envoi, avec une alerte Sécurité (en
 * tête de sa file), puis l'écran d'arrêt s'affiche (variante « hors séance » si aucune séance n'est ouverte, ou si c'est
 * raconté après coup). Un mot d'alerte (tête qui tourne, nausée, souffle, cœur…) reçoit sa conduite fixe (health-said.js) ;
 * une gêne (douleur d'une zone, ça gonfle, ça saigne, « c'est grave ? ») une réponse calme : la noter (forme du jour,
 * « J'ai mal ») et ce qui doit alerter, jamais le 15 ; une peur (« j'ai peur de mal faire », « je ne veux pas te
 * décevoir ») un mot rassurant, jamais le 15 (EN-02), et jamais « c'est normal » si elle parle du cœur ou du souffle ;
 * une question pratique propose l'assistant, qui répond tout de suite ; ce qui pèse (« j'en peux plus », « je mange plus rien ») reçoit ce
 * qui aide en attendant la réponse. Une grossesse, ou un accouchement récent (E5-05) : ce que
 * l'app en fait déjà, et « Ce n'est pas ça » ; elle passe avant une peur (« enceinte, j'ai peur pour le bébé »).
 */
import { html, useState, useEffect, useRef } from "../../lib/html.js";
import * as E from "../../engine/index.js";
import { store, putBlob, logError } from "../../lib/store.js";
import { canRecord, startRecording, urlFor, release } from "../../lib/audio.js";
import { setBusy } from "../../lib/busy.js";
import { haptic } from "../../lib/haptics.js";
import { cleanText, cap } from "../../lib/format.js";
import { fmtClock, fmtDayRel, diffDays } from "../../lib/dates.js";
import { normalize } from "../../ai/safety.js";
import { healthRead, stopFor, plainText, bellyAche, STEP_DO, BELLY_DO, HEAD_DO } from "../../ai/health-read.js";
import { meanwhile } from "../../ai/heavy-answers.js";
import { isCareZone } from "../../domain/zones.js";
import { TextArea, IconButton, Button, Input, Notice, List, Row, Empty } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { Icon } from "../../ui/icons.js";
import { useToast, useStopScreen } from "../../ui/screen.js";
import { shrinkPhoto } from "./thread-voice.js";
import { NB } from "./settings-words.js";
import { helperOf, onceSent } from "./coach-reach.js";
import { useSync } from "../../sync/state.js";
import { HealthSaid, HeavySaid, GENE_WATCH, GENE_WATCH_ANY } from "./health-said.js";
import { saidElsewhere } from "./talk-words.js";
import { SaidNotice } from "./weight-care.js";

export { GENE_WATCH, GENE_WATCH_ANY };

/** @typedef {{ type:'seance', id:string, label:string }} SessionRef */
/** @typedef {{ id:string, date:string, name:string, sets:number, warm?:number, express?:boolean }} RecentSession */

const MAX_SEC = 120;
/** Texte dont l'écran d'arrêt vient d'être montré ailleurs (assistant) : on ne le remontre pas ici. Mémoire seulement. */
let dangerSeen = "";
/** L'assistant a déjà montré l'écran d'arrêt pour ce texte (repris dans le fil). @param {string} t */
export function dangerAlreadyShown(t) { dangerSeen = cleanText(t, 4000); }

/** Identifiant de message choisi ici : l'alerte levée par ce message s'y rattache (la carte Sécurité le porte). */
const newMsgId = () => `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** Question pratique (à l'assistant) : « c'est quoi un squat ? », « je dois manger avant la séance ? ». */
const PRACTICAL = /^(?:c ?est quoi|c est quoi|qu ?est ?ce qu|que veut dire|ca veut dire quoi|comment|combien|pourquoi|quel(?:le)?s?|est ?ce qu(?:e|') ?(?:je|il faut|on)|je (?:dois|peux|fais comment)|faut ?il|dois ?je|on (?:doit|peut)|il faut)\b/;
/** Ce qui s'adresse au coach lui-même (agenda, paiement, relation) : jamais renvoyé à l'assistant. */
const FOR_COACH = /\b(?:tu|te|toi|ton|ta|tes|vous|votre|rdv|rendez ?vous|decaler|deplacer|annuler|reporter|payer|paiement|facture|virement|tarif|prix|abonnement|forfait|demain|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\b/;

/**
 * Ce que le composer propose sous le texte en cours : rien, ou l'assistant (question pratique, courte, sans
 * inquiétude ni signe grave, qui ne parle pas d'agenda ou d'argent).
 * @param {string} text
 */
export function practicalQuestion(text) {
  const t = cleanText(text, 4000);
  if (!t || t.length > 200 || healthRead(t)) return false;
  const n = normalize(t);
  if (FOR_COACH.test(n)) return false;
  return PRACTICAL.test(n) || (/\?\s*$/.test(t) && /\b(?:c ?est quoi|veut dire|ca sert a quoi|combien de|comment on|comment faire)\b/.test(n));
}
/**
 * Ce qu'un message de l'élève dit, sans signe grave (le signe grave, lui, lève l'alerte), d'après la lecture commune
 * (`healthRead`, la même partout, NE-08) : « sante » (mot d'alerte : malaise, tête qui tourne, souffle… ; « si ça
 * m'arrive ? » ; un signe grave chez quelqu'un d'autre) → sa conduite fixe ; « gene » (douleur d'une zone, ça gonfle, ça
 * saigne, « c'est grave ? ») → une réponse calme, sans le 15 ; « peur » (peur, stress, crainte de décevoir, sans
 * symptôme) → un mot rassurant, jamais le 15 (EN-02) ; null pour le reste. « J'ai peur, j'ai mal au genou » : le symptôme
 * passe d'abord.
 * @param {string} text @returns {'sante'|'gene'|'peur'|null}
 */
export function worryOf(text) { return worryFrom(healthRead(cleanText(text, 4000))); }
/** Un deuil (« mon père est mort d'une crise cardiaque ») : aucun repère, le message part tel quel. @param {import("../../ai/health-read.js").HealthRead|null} r @returns {'sante'|'gene'|'peur'|null} */
const worryFrom = r => (!r || r.kind === "danger" || (r.kind === "proche" && r.grief) ? null : r.kind === "gene" || r.kind === "peur" ? r.kind : "sante");
/** Message inquiet (symptôme ou peur) sans signe grave. @param {string} text */
export const worried = text => worryOf(text) !== null;
/** Zone d'une gêne écrite (« genou »), si elle est nommée : le repère qui suit dépend d'elle. @param {string} text */
export const geneZoneOf = text => { const r = healthRead(cleanText(text, 4000)); return r && r.kind === "gene" ? r.zone : null; };

/**
 * Réponse calme à une gêne écrite dans le fil (NE-08) : vrai sur ce téléphone (le coach reçoit-il le message ?), puis
 * où la noter pour que la séance s'adapte, et ce qui doit alerter. Jamais le 15 : une gêne n'est pas une urgence.
 * @param {string} coach @param {boolean} unreached téléphone d'un élève invité @param {string} delay @param {boolean} photo
 * @param {string|null} [zone] zone nommée : une articulation ou un muscle (genou, dos…) a ses propres repères
 * @param {boolean} [step] le pied ne se pose plus : quoi faire maintenant, avant tout le reste
 * @param {boolean} [belly] mal au ventre : du repos, jamais « J'ai mal » pendant la séance
 * @param {string} [waits] sans réseau : ce qui le dit, à la place de « {coach} a ton message » (EL1-03)
 */
export function geneText(coach, unreached, delay, photo, zone = null, step = false, belly = false, waits = "") {
  const reach = unreached
    ? `Démo${NB}: ce message reste sur ce téléphone, ${coach} ne le reçoit pas. Préviens ${coach} toi-même${photo ? " (SMS ou appel)" : ` : « Envoyer à ${coach} », sous ton message`}.`
    : waits || `${coach} a ton message et te répond ${delay || E.REPLY_ASAP}.`;
  if (step) return `${STEP_DO} ${reach} Note-le aussi dans ta forme du jour${NB}: ta séance s'adapte.`;
  if (belly || zone === "tete") return `${belly ? BELLY_DO : HEAD_DO} ${reach}`;
  return `${reach} Note ta gêne dans ta forme du jour, ou avec «${NB}J'ai mal${NB}» pendant la séance${NB}: ta séance s'adapte. ${isCareZone(zone) ? GENE_WATCH : GENE_WATCH_ANY}`;
}

/**
 * « séance d'hier », « séance de jeudi », « séance du 14 déc. ».
 * @param {string} date @param {string} today
 */
export function seanceDe(date, today) {
  const rel = fmtDayRel(date, today);
  if (rel === "aujourd'hui") return "séance d'aujourd'hui";
  if (rel === "hier") return "séance d'hier";
  if (rel === "demain") return "séance de demain";
  if (/^[a-z]+( dernier)?$/.test(rel)) return `séance de ${rel.replace(/ dernier$/, "")}`;
  return `séance du ${rel.replace(/^[a-z]+\. /, "")}`;
}

/** « aujourd'hui », « hier », « jeudi », « 8 déc. » @param {string} date @param {string} today */
const dayOnly = (date, today) => fmtDayRel(date, today).replace(/ dernier$/, "").replace(/^[a-z]+\. /, "");

/**
 * `onSent({ token, text, ref, undoable })` : jeton du store (pour « Annuler l'envoi »), texte et séance rattachée (repris
 * si on annule) ; `undoable: false` pour un message qui a levé une alerte (il est parti, l'alerte aussi).
 * `restore` : brouillon à remettre dans la zone (après une annulation), `n` change à chaque demande. `gone` : message qui vient de
 * quitter ce téléphone, la carte qui en parle s'en va aussi.
 * `delay` : délai de réponse annoncé par le coach (« sous 24 h en semaine »), vide sinon ; `onAsk(texte)` : poser le
 * texte à l'assistant (question pratique). `unreached` : téléphone d'un élève invité (EQ-15), le coach ne reçoit rien
 * d'ici : jamais « {coach} te répond … », mais « préviens-le toi-même ».
 * @param {{ clientId: string, coachName: string, today: string, sessions: RecentSession[], prefill?: string,
 *   onSent: (sent: { token: any, text: string, ref: SessionRef|null, undoable?: boolean }) => void,
 *   restore?: { text: string, ref: SessionRef|null, n: number }|null, gone?: string|null, delay?: string, onAsk?: ((text: string) => void)|null,
 *   unreached?: boolean, base: string }} p
 */
export function Composer({ clientId, coachName, today, sessions, prefill = "", onSent, restore = null, gone = null, delay = "", onAsk = null, unreached = false, base }) {
  const toast = useToast();
  const stop = useStopScreen();
  const [text, setText] = useState(() => cleanText(prefill, 4000));
  const [ref, setRef] = useState(/** @type {SessionRef|null} */ (null));
  /**
   * Repère après un message inquiet : « sante » (la conduite fixe de ce qu'il dit, puis « {coach} te répond … »), « gene »
   * (la noter, ce qui doit t'alerter, sans le 15), « grossesse » (ce que l'app en fait), ou « peur » (un mot rassurant, puis prévenir
   * {coach}). `photo` :
   * message parti avec une photo (sa légende) ; `text`, `id` : le message, auquel une alerte se rattache.
   */
  const [care, setCare] = useState(/** @type {null|{ kind: 'sante'|'gene'|'grossesse'|'peur'|'lourd', text: string, id: string, photo?: boolean, zone?: string|null, step?: boolean }} */ (null));
  const [attach, setAttach] = useState(false);
  const [photo, setPhoto] = useState(/** @type {{ file: File, url: string }|null} */ (null));
  const [caption, setCaption] = useState("");
  const [sending, setSending] = useState(false);
  // Note vocale : idle → starting → rec → (ready si arrêt automatique) → saving
  const [rec, setRec] = useState(/** @type {'idle'|'starting'|'rec'|'ready'|'saving'} */ ("idle"));
  const [sec, setSec] = useState(0);
  const recRef = useRef(/** @type {import("../../lib/audio.js").Recording|null} */ (null));
  const clipRef = useRef(/** @type {{blob: Blob, sec: number, mime: string}|null} */ (null));
  const gen = useRef(0);
  const box = useRef(/** @type {HTMLDivElement|null} */ (null));
  const file = useRef(/** @type {HTMLInputElement|null} */ (null));
  const mic = canRecord();
  const me = E.clientOf(store.get(), clientId);
  const trimmed = text.trim();

  // Zone de texte qui grandit avec le contenu (5 lignes au plus).
  useEffect(() => {
    const ta = /** @type {HTMLTextAreaElement|null} */ (box.current && box.current.querySelector("textarea"));
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = `${Math.min(ta.scrollHeight + 2, 132)}px`;
  }, [text]);

  // Démontage : rien ne reste en cours.
  useEffect(() => () => {
    gen.current++;
    if (recRef.current) { try { recRef.current.cancel(); } catch { /* rien */ } recRef.current = null; }
    setBusy("vocal", false);
  }, []);
  useEffect(() => () => { if (photo) release(photo.url); }, [photo]);

  // Envoi annulé : le texte revient dans la zone, prêt à être corrigé.
  useEffect(() => {
    if (!restore || !restore.text) return;
    setText(cur => (cur.trim() ? cur : restore.text));
    if (restore.ref) setRef(restore.ref);
    requestAnimationFrame(() => focusText());
  }, [restore && restore.n]);
  useEffect(() => { if (gone) setCare(x => (x && x.id === gone ? null : x)); }, [gone]);

  const focusText = () => { const ta = box.current && box.current.querySelector("textarea"); if (ta) /** @type {HTMLTextAreaElement} */ (ta).focus(); };

  /**
   * Envoie un message (texte, ou photo avec légende). Signe grave écrit : le message part ET l'alerte est levée dans
   * la même mise à jour (rien à annuler), puis l'écran d'arrêt (sauf si l'assistant vient de le montrer pour ce texte).
   * Raconté après coup (« hier soir ») : l'écran « hors séance », même pendant une séance. `care` : le repère à montrer.
   * @param {string} label @param {(w: any, id: string, now: number) => any} send @param {string} written @param {boolean} [photo]
   * @returns {{ token: any, danger: boolean }|null}
   */
  const deliver = (label, send, written, photo = false) => {
    const mother = E.isMother(E.clientOf(store.get(), clientId)), read = written ? healthRead(written, mother) : null;
    const d = read && read.kind === "danger" ? read : null;
    const now = Date.now();
    const mid = newMsgId();
    const live = d ? !!E.sessionInProgress(store.get(), clientId, now) : false;
    const token = store.update(d ? `${label} · alerte` : label, w => {
      const n = send(w, mid, now);
      return d && n !== w ? E.reportAlert(n, { clientId, kind: d.danger, note: written, source: "texte", quoted: true, msgId: mid }, now) : n;
    }, d ? { undoable: false } : undefined);
    if (!token) return null;
    if (d) {
      haptic("warn");
      if (dangerSeen !== written) stop(stopFor(d.danger, written, mother), live && !d.before ? "seance" : "repos");
      dangerSeen = "";
    }
    const worry = worryFrom(read), who = E.clientOf(store.get(), clientId);
    const kind = (!worry || worry === "peur") && who && saidElsewhere(who) && E.saysPregnant(written, { sex: who.sex, today }) ? "grossesse" : worry || (written && meanwhile(written, { born: !!mother }) ? "lourd" : null);
    setCare(kind ? { kind, text: written, id: mid, photo, zone: read && read.kind === "gene" ? read.zone : null, step: !!read && read.kind === "gene" && !!read.step } : null);
    return { token, danger: !!d };
  };

  /* ---------- Texte ---------- */
  const sendText = () => {
    const t = cleanText(text, 4000);
    if (!t || sending) return;
    const r = ref;
    const res = deliver("Message envoyé", (w, id, now) => E.sendMessage(w, { id, clientId, from: "eleve", kind: "texte", text: t, ref: r || undefined }, now), t);
    if (!res) { toast("Message impossible à envoyer. Réessaie.", { tone: "danger" }); return; }
    if (!res.danger) haptic("tap");
    setText(""); setRef(null);
    onSent({ token: res.token, text: t, ref: r, undoable: !res.danger });
    if (!res.danger) focusText();
  };

  /* ---------- Note vocale ---------- */
  const resetRec = () => { recRef.current = null; clipRef.current = null; setRec("idle"); setSec(0); setBusy("vocal", false); };
  const startRec = async () => {
    if (rec !== "idle") return;
    const g = ++gen.current;
    setRec("starting"); setSec(0);
    try {
      const r = await startRecording({
        maxSec: MAX_SEC,
        onTick: s => { if (gen.current === g) setSec(Math.min(MAX_SEC, s)); },
        onAutoStop: clip => {
          if (gen.current !== g) return;
          recRef.current = null;
          if (clip) { clipRef.current = clip; setSec(MAX_SEC); setRec("ready"); haptic("warn"); toast("2 minutes atteintes : ta note est prête à envoyer."); }
          else resetRec();
        },
      });
      if (gen.current !== g) { r.cancel(); return; }
      recRef.current = r;
      setBusy("vocal", true);
      setRec("rec");
      haptic("tap");
    } catch (e) {
      if (gen.current !== g) return;
      resetRec();
      toast(e instanceof Error && e.message ? e.message : "Enregistrement impossible.", { tone: "danger" });
    }
  };
  const cancelRec = () => {
    gen.current++;
    if (recRef.current) { try { recRef.current.cancel(); } catch { /* rien */ } }
    resetRec();
    haptic("tick");
  };
  const sendRec = async () => {
    if (rec !== "rec" && rec !== "ready") return;
    const g = gen.current;
    setRec("saving");
    let clip = clipRef.current;
    if (!clip && recRef.current) {
      const r = recRef.current;
      recRef.current = null;
      try { clip = await r.stop(); } catch (e) { logError("fil:vocal", e); clip = null; }
    }
    if (gen.current !== g) return;
    if (!clip || !clip.blob || clip.blob.size === 0) { resetRec(); toast("Note vocale vide : rien n'est envoyé."); return; }
    try {
      const blobId = await putBlob(clip.blob);
      const len = Math.min(MAX_SEC, Math.max(1, Math.round(clip.sec)));
      const now = Date.now();
      const r = ref;
      const token = store.update("Note vocale envoyée", w => E.sendMessage(w, { clientId, from: "eleve", kind: "vocal", blobId, sec: len, ref: r || undefined }, now));
      if (!token) toast("Note vocale impossible à envoyer.", { tone: "danger" });
      else { haptic("success"); setRef(null); onSent({ token, text: "", ref: null }); }
    } catch (e) {
      logError("fil:vocal", e);
      toast("Note vocale impossible à garder sur cet appareil.", { tone: "danger" });
    }
    resetRec();
  };

  /* ---------- Photo ---------- */
  /** @param {any} e */
  const onFile = e => {
    const f = /** @type {File|undefined} */ (e.currentTarget.files && e.currentTarget.files[0]);
    e.currentTarget.value = "";
    if (!f) return;
    if (!/^image\//.test(f.type)) { toast("Choisis une image (photo ou capture).", { tone: "danger" }); return; }
    if (f.size > 30 * 1024 * 1024) { toast("Image trop lourde (30 Mo au plus).", { tone: "danger" }); return; }
    setCaption("");
    setPhoto({ file: f, url: urlFor(f) });
  };
  const closePhoto = () => { setPhoto(null); setCaption(""); };
  const sendPhoto = async () => {
    if (!photo || sending) return;
    const cap1 = cleanText(caption, 1000);
    setSending(true);
    try {
      const blob = await shrinkPhoto(photo.file);
      const blobId = await putBlob(blob);
      const r = ref;
      const res = deliver("Photo envoyée", (w, id, now) => E.sendMessage(w, { id, clientId, from: "eleve", kind: "photo", blobId, text: cap1 || undefined, ref: r || undefined }, now), cap1, true);
      if (!res) toast("Photo impossible à envoyer.", { tone: "danger" });
      else {
        if (!res.danger) haptic("success");
        setRef(null); closePhoto();
        onSent({ token: res.token, text: "", ref: null, undoable: !res.danger });
      }
    } catch (e) {
      logError("fil:photo", e);
      toast("Photo impossible à garder sur cet appareil.", { tone: "danger" });
    }
    setSending(false);
  };

  /* ---------- Séance rattachée ---------- */
  /** @param {RecentSession} s */
  const pick = s => {
    setRef({ type: "seance", id: s.id, label: `${s.name} · ${seanceDe(s.date, today)}`.slice(0, 80) });
    setAttach(false);
    haptic("tick");
    if (!photo && rec === "idle") focusText();
  };
  const refSession = ref ? sessions.find(s => s.id === ref.id) : null;
  /** Séance la plus récente (3 derniers jours) : proposée dès qu'il y a quelque chose à envoyer, en un toucher ; une autre, en deux. */
  const last = !ref && sessions.length && diffDays(sessions[0].date, today) <= 3 ? sessions[0] : null;
  const linkAsk = () => (ref || !sessions.length ? null : html`<div class="sb-links">
    ${last && html`<button type="button" class="sb-suggest" onClick=${() => pick(last)}><${Icon} name="dumbbell" /><span class="clamp1">Sur ta ${seanceDe(last.date, today)}${NB}?</span></button>`}
    ${(!last || sessions.length > 1) && html`<button type="button" class="sb-suggest" onClick=${() => setAttach(true)}><span class="clamp1">${last ? "Une autre" : "Sur une séance ?"}</span></button>`}
  </div>`);

  const recording = rec === "rec" || rec === "ready" || rec === "saving" || rec === "starting";
  /** Question pratique en cours d'écriture : l'assistant peut répondre tout de suite (l'envoi à {coach} reste possible). */
  const practical = !!onAsk && !recording && practicalQuestion(text);
  const showCare = !!care && !trimmed && !recording;
  // Sans réseau, le message attend ici : ni « a ton message », ni « te répond » (EL1-03). Le réseau revient : la phrase suit.
  useSync();
  const has = onceSent(store.get(), coachName, `${coachName} a ton message et te répond ${delay || E.REPLY_ASAP}.`);
  const answers = onceSent(store.get(), coachName, `${coachName} te répond ${delay || E.REPLY_ASAP}.`);

  // Les feuilles vivent hors du composer (positionné, flouté) : elles se placent sur toute la colonne de l'écran.
  return html`<div class=${showCare ? "sb-composer noted" : "sb-composer"}>
    <div class="sb-composer-in">
      ${showCare && care && care.kind === "sante" && me && html`<div class="sb-composer-note" role="status"><${HealthSaid} key=${care.id} me=${me}
        text=${care.text} link=${{ msgId: care.id, quoted: true }} inThread onClose=${() => setCare(null)}
        more=${unreached ? `Démo${NB}: ce message reste sur ce téléphone, ${coachName} ne le reçoit pas. Préviens ${coachName} toi-même (SMS ou appel).` : answers} /></div>`}
      ${showCare && care && care.kind === "grossesse" && me && saidElsewhere(me) && html`<div class="sb-composer-note" role="status"><${SaidNotice} me=${me} base=${base} coach=${coachName} onNo=${() => setCare(null)}
        more=${unreached ? `Démo${NB}: ce message reste sur ce téléphone, ${coachName} ne le reçoit pas.` : answers} /></div>`}
      ${showCare && care && care.kind === "gene" && html`<div class="sb-composer-note" role="status"><${Notice} tone="info" icon="hand"
        action=${html`<button type="button" class="btn ghost sm" onClick=${() => setCare(null)}>Compris</button>`}>
        ${geneText(coachName, unreached, delay, !!care.photo, care.zone || null, !!care.step, !care.zone && bellyAche(plainText(care.text)), has)}
      <//></div>`}
      ${showCare && care && care.kind === "lourd" && html`<div class="sb-composer-note" role="status"><${HeavySaid} me=${me} text=${care.text} alone=${unreached} onClose=${() => setCare(null)}
        before=${unreached ? `Démo${NB}: ce message reste sur ce téléphone, ${coachName} ne le reçoit pas. Préviens ${coachName} toi-même (SMS ou appel).` : has} /></div>`}
      ${showCare && care && care.kind === "peur" && html`<div class="sb-composer-note" role="status"><${Notice} tone="info" icon="heart"
        action=${html`<button type="button" class="btn ghost sm" onClick=${() => setCare(null)}>Compris</button>`}>
        ${unreached
          ? `Avoir peur au début, c'est normal : tu avances à ton rythme. Démo${NB}: ce message reste sur ce téléphone, ${coachName} ne le reçoit pas. Préviens ${coachName} toi-même${care.photo ? " (SMS ou appel)" : ` : « Envoyer à ${coachName} », sous ton message`}.`
          : `Avoir peur au début, c'est normal : tu avances à ton rythme. ${has}`}
      <//></div>`}
      ${ref && html`<div class="sb-refchip" role="group" aria-label="Séance rattachée">
        <${Icon} name="dumbbell" />
        <span class="grow clamp1">À propos de : ${refSession ? `${seanceDe(refSession.date, today)} · ${refSession.name}` : ref.label}</span>
        <button type="button" class="sb-refchip-x" onClick=${() => setRef(null)} aria-label="Retirer la séance rattachée"><${Icon} name="x" /></button>
      </div>`}
      ${practical && html`<button type="button" class="sb-suggest sb-suggest-ai" onClick=${() => onAsk && onAsk(cleanText(text, 4000))}>
        <${Icon} name="sparkles" /><span class="clamp1">Demander à l'assistant ${helperOf(store.get(), coachName)}${NB}?</span>
      </button>`}
      ${(trimmed || recording) && !practical && linkAsk()}
      ${recording ? html`<div class="sb-recbar" role="group" aria-label="Note vocale">
        <${Button} kind="ghost" icon="trash-2" onClick=${cancelRec} disabled=${rec === "saving"}>Annuler<//>
        <div class="sb-rec-mid">
          <span class=${`sb-rec-dot${rec === "rec" ? " on" : ""}`} aria-hidden="true"></span>
          <span class="tnum strong">${fmtClock(sec)}</span><span class="muted tnum">/ ${fmtClock(MAX_SEC)}</span>
          <span class="sb-rec-bar" aria-hidden="true"><i style=${`width:${Math.round((sec / MAX_SEC) * 100)}%`}></i></span>
          <span class="sr-only">${rec === "starting" ? "Ouverture du micro" : rec === "ready" ? "Note prête" : "Enregistrement en cours"}</span>
        </div>
        <${Button} kind="primary" icon="send" loading=${rec === "saving" || rec === "starting"} onClick=${sendRec}>Envoyer<//>
      </div>` : html`<div class="sb-inputrow">
        <${IconButton} icon="image" label="Envoyer une photo" onClick=${() => file.current && file.current.click()} class="sb-cbtn" />
        <div class="sb-input" ref=${box}>
          <${TextArea} value=${text} onInput=${v => setText(v)} rows=${1} maxLength=${4000}
            placeholder=${`Écris à ${coachName}…`} label=${`Message à ${coachName}`} onSubmit=${sendText} />
        </div>
        ${trimmed || !mic
          ? html`<${IconButton} icon="send" kind="accent" label=${`Envoyer à ${coachName}`} onClick=${sendText} disabled=${!trimmed} class="sb-cbtn sb-send" />`
          : html`<${IconButton} icon="mic" kind="soft" label="Enregistrer une note vocale" onClick=${startRec} class="sb-cbtn sb-send" />`}
      </div>`}
      <input ref=${file} type="file" accept="image/*" class="sr-only" tabindex="-1" aria-hidden="true" onChange=${onFile} />
    </div>
  </div>

    <${Sheet} open=${!!photo} onClose=${closePhoto} title="Envoyer une photo"
      footer=${html`<${Button} kind="secondary" onClick=${closePhoto} disabled=${sending}>Annuler<//>
        <${Button} kind="primary" icon="send" loading=${sending} onClick=${sendPhoto}>Envoyer<//>`}>
      ${photo && html`<div class="stack" style="--gap:12px">
        <img class="sb-preview" src=${photo.url} alt="Aperçu de la photo choisie" />
        <${Input} value=${caption} onInput=${setCaption} placeholder="Ajouter un mot (facultatif)" maxLength=${1000}
          label="Légende de la photo" onEnter=${sendPhoto} />
        ${ref ? html`<span class="small sub">À propos de : ${ref.label}</span>` : last ? linkAsk() : null}
      </div>`}
    <//>

    <${Sheet} open=${attach} onClose=${() => setAttach(false)} title="De quelle séance parles-tu ?">
      ${sessions.length
        ? html`<${List}>${sessions.map(s => html`<${Row} key=${s.id} icon="dumbbell" title=${s.name}
            sub=${[cap(dayOnly(s.date, today)), E.setsWords({ work: s.sets, warm: s.warm || 0 }, E.warmWord(s))].filter(Boolean).join(" · ")} selected=${!!ref && ref.id === s.id}
            onClick=${() => pick(s)} />`)}<//>`
        : html`<${Empty} icon="dumbbell" title="Aucune séance récente" text="Les séances des 14 derniers jours apparaissent ici." />`}
    <//>`;
}
