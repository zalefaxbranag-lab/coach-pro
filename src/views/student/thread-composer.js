// @ts-check
/**
 * Composer du fil : texte qui grandit (5 lignes au plus), note vocale (≤ 120 s, minuteur, Annuler, Envoyer), photo
 * (aperçu + légende), rattachement facultatif à une séance récente. Vit dans la colonne de l'écran, au-dessus de la
 * barre d'onglets (jamais en position fixe). Tout texte passe par `detectDanger` avant l'envoi : signal grave → écran
 * d'arrêt d'abord ; le message reste là et peut ensuite être envoyé (le coach doit savoir).
 */
import { html, useState, useEffect, useRef } from "../../lib/html.js";
import * as E from "../../engine/index.js";
import { store, putBlob, logError } from "../../lib/store.js";
import { canRecord, startRecording, urlFor, release } from "../../lib/audio.js";
import { setBusy } from "../../lib/busy.js";
import { haptic } from "../../lib/haptics.js";
import { cleanText, plural, cap } from "../../lib/format.js";
import { fmtClock, fmtDayRel, diffDays } from "../../lib/dates.js";
import { detectDanger } from "../../ai/safety.js";
import { TextArea, IconButton, Button, Input, Notice, List, Row, Empty } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { Icon } from "../../ui/icons.js";
import { useToast, useStopScreen } from "../../ui/screen.js";
import { shrinkPhoto } from "./thread-voice.js";

/** @typedef {{ type:'seance', id:string, label:string }} SessionRef */
/** @typedef {{ id:string, date:string, name:string, sets:number }} RecentSession */

const MAX_SEC = 120;
/** Texte dont l'écran d'arrêt vient d'être montré ailleurs (assistant) : on ne le remontre pas ici. Mémoire seulement. */
let dangerSeen = "";
/** L'assistant a déjà montré l'écran d'arrêt pour ce texte (repris dans le fil). @param {string} t */
export function dangerAlreadyShown(t) { dangerSeen = cleanText(t, 4000); }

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
 * `onSent({ token, text, ref })` : jeton du store (pour « Annuler l'envoi »), texte et séance rattachée (repris si on annule).
 * `restore` : brouillon à remettre dans la zone (après une annulation), `n` change à chaque demande.
 * @param {{ clientId: string, coachName: string, today: string, sessions: RecentSession[], prefill?: string,
 *   onSent: (sent: { token: any, text: string, ref: SessionRef|null }) => void,
 *   restore?: { text: string, ref: SessionRef|null, n: number }|null }} p
 */
export function Composer({ clientId, coachName, today, sessions, prefill = "", onSent, restore = null }) {
  const toast = useToast();
  const stop = useStopScreen();
  const [text, setText] = useState(() => cleanText(prefill, 4000));
  const [ref, setRef] = useState(/** @type {SessionRef|null} */ (null));
  const [dangerOk, setDangerOk] = useState(() => {
    const p = cleanText(prefill, 4000);
    return /** @type {string|null} */ (p && p === dangerSeen ? p : null);
  });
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

  const focusText = () => { const ta = box.current && box.current.querySelector("textarea"); if (ta) /** @type {HTMLTextAreaElement} */ (ta).focus(); };

  /* ---------- Texte ---------- */
  const sendText = () => {
    const t = cleanText(text, 4000);
    if (!t || sending) return;
    const d = detectDanger(t);
    if (d && dangerOk !== t) { setDangerOk(t); stop(d.kind); return; }
    const now = Date.now();
    const r = ref;
    const token = store.update("Message envoyé", w => E.sendMessage(w, { clientId, from: "eleve", kind: "texte", text: t, ref: r || undefined }, now));
    if (!token) { toast("Message impossible à envoyer. Réessaie.", { tone: "danger" }); return; }
    haptic("tap");
    setText(""); setRef(null); setDangerOk(null);
    onSent({ token, text: t, ref: r });
    focusText();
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
    const d = cap1 ? detectDanger(cap1) : null;
    if (d && dangerOk !== cap1) { setDangerOk(cap1); stop(d.kind); return; }
    setSending(true);
    try {
      const blob = await shrinkPhoto(photo.file);
      const blobId = await putBlob(blob);
      const now = Date.now();
      const r = ref;
      const token = store.update("Photo envoyée", w => E.sendMessage(w, { clientId, from: "eleve", kind: "photo", blobId, text: cap1 || undefined, ref: r || undefined }, now));
      if (!token) toast("Photo impossible à envoyer.", { tone: "danger" });
      else { haptic("success"); setRef(null); setDangerOk(null); closePhoto(); onSent({ token, text: "", ref: null }); }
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
    focusText();
  };
  const refSession = ref ? sessions.find(s => s.id === ref.id) : null;
  /** Séance la plus récente (3 derniers jours) : proposée dès qu'on écrit, en un toucher. */
  const suggestion = !ref && trimmed && sessions.length && diffDays(sessions[0].date, today) <= 3 ? sessions[0] : null;

  const recording = rec === "rec" || rec === "ready" || rec === "saving" || rec === "starting";
  const showDanger = !!dangerOk && dangerOk === cleanText(text, 4000);

  // Les feuilles vivent hors du composer (positionné, flouté) : elles se placent sur toute la colonne de l'écran.
  return html`<div class="sb-composer">
    <div class="sb-composer-in">
      ${showDanger && html`<div class="sb-composer-note"><${Notice} tone="warn" icon="shield-alert">
        Ton message est prêt. Envoie-le à ${coachName} : c'est important.
      <//></div>`}
      ${ref && html`<div class="sb-refchip" role="group" aria-label="Séance rattachée">
        <${Icon} name="dumbbell" />
        <span class="grow clamp1">À propos de : ${refSession ? `${seanceDe(refSession.date, today)} · ${refSession.name}` : ref.label}</span>
        <button type="button" class="sb-refchip-x" onClick=${() => setRef(null)} aria-label="Retirer la séance rattachée"><${Icon} name="x" /></button>
      </div>`}
      ${suggestion && !recording && html`<button type="button" class="sb-suggest" onClick=${() => pick(/** @type {RecentSession} */ (suggestion))}>
        <${Icon} name="paperclip" /><span class="clamp1">Rattacher à ta ${seanceDe(/** @type {RecentSession} */ (suggestion).date, today)}</span>
      </button>`}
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
        <${IconButton} icon="paperclip" label="Rattacher à une séance" onClick=${() => setAttach(true)} class="sb-cbtn" />
        <div class="sb-input" ref=${box}>
          <${TextArea} value=${text} onInput=${v => setText(v)} rows=${1} maxLength=${4000}
            placeholder=${`Écris à ${coachName}…`} label=${`Message à ${coachName}`} onSubmit=${sendText} />
        </div>
        ${!trimmed && html`<${IconButton} icon="camera" label="Envoyer une photo" onClick=${() => file.current && file.current.click()} class="sb-cbtn" />`}
        ${trimmed || !mic
          ? html`<${IconButton} icon="send" kind="accent" label=${`Envoyer à ${coachName}`} onClick=${sendText} disabled=${!trimmed} class="sb-cbtn sb-send" />`
          : html`<${IconButton} icon="mic" kind="soft" label="Enregistrer une note vocale" onClick=${startRec} class="sb-cbtn sb-send" />`}
      </div>`}
      <input ref=${file} type="file" accept="image/*" class="sr-only" tabindex="-1" aria-hidden="true" onChange=${onFile} />
    </div>
  </div>

    <${Sheet} open=${attach} onClose=${() => setAttach(false)} title="Rattacher à une séance">
      <p class="sub small" style="margin:0 0 12px">${coachName} saura de quelle séance tu parles.</p>
      ${sessions.length
        ? html`<${List}>${sessions.map(s => html`<${Row} key=${s.id} icon="dumbbell" title=${s.name}
            sub=${`${cap(dayOnly(s.date, today))} · ${plural(s.sets, "série")}`} selected=${!!ref && ref.id === s.id}
            onClick=${() => pick(s)} />`)}<//>`
        : html`<${Empty} icon="dumbbell" title="Aucune séance récente" text="Les séances des 14 derniers jours apparaissent ici." />`}
    <//>

    <${Sheet} open=${!!photo} onClose=${closePhoto} title="Envoyer une photo"
      footer=${html`<${Button} kind="secondary" onClick=${closePhoto} disabled=${sending}>Annuler<//>
        <${Button} kind="primary" icon="send" loading=${sending} onClick=${sendPhoto}>Envoyer<//>`}>
      ${photo && html`<div class="stack" style="--gap:12px">
        <img class="sb-preview" src=${photo.url} alt="Aperçu de la photo choisie" />
        <${Input} value=${caption} onInput=${setCaption} placeholder="Ajouter un mot (facultatif)" maxLength=${1000}
          label="Légende de la photo" onEnter=${sendPhoto} />
        ${ref && html`<span class="xs muted">Rattachée à : ${ref.label}</span>`}
      </div>`}
    <//>`;
}
