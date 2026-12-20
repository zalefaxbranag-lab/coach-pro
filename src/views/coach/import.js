// @ts-check
/**
 * Importer un programme (`/coach/importer`) : PDF, photo d'une feuille ou texte collé → ton copilote le met en forme
 * (IA réelle via le relais) → relecture côte à côte → « Enregistrer comme modèle » → assigner ou ouvrir dans l'éditeur.
 * Rien d'inventé : ce qui n'est pas compris reste en texte, à sa place. Lecture annulable ; repli honnête sur
 * un exemple (libellé « exemple ») quand l'IA est indisponible. Les étapes tiennent dans un seul écran.
 */
import { html, useState, useRef, useEffect } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { store, useWorld } from "../../lib/store.js";
import { setBusy } from "../../lib/busy.js";
import { haptic } from "../../lib/haptics.js";
import { uid } from "../../lib/ids.js";
import { plural } from "../../lib/format.js";
import { Button, Choices, Notice, TopBar, Field } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import * as E from "../../engine/index.js";
import { callAI, aiAvailable } from "../../ai/relay.js";
import { sampleImport } from "../../ai/fallback.js";
import { newProgram } from "../../domain/program.js";
import { getTemplate } from "../../domain/templates.js";
import { countItems } from "./editor-model.js";
import { importDraft } from "./import-model.js";
import { ReviewStep } from "./import-review.js";
import { useWord, quote } from "./programs-bits.js";
import { toBase64, photoToJpeg, isPdf, isImage, fmtBytes, MAX_PDF, MAX_TEXT, MAX_PHOTO_IN, PHOTO_UNREADABLE } from "./import-file.js";

/** @typedef {import("../../lib/types.js").Program} Program */
/** @typedef {import("./import-review.js").Review} Review */
/** @typedef {{ kind: 'pdf'|'image'|'texte', data: string, mediaType?: string, name?: string }} ImportInput */
/** @typedef {{ code: string, message: string }} ImportError */
/** @typedef {{ step: 'source', error?: ImportError|null, retry?: ImportInput|null, text?: string, mode?: 'pdf'|'image'|'texte'|null }
 *   | { step: 'reading', name: string, kind: 'pdf'|'image'|'texte', startedAt: number }
 *   | { step: 'review', review: Review }
 *   | { step: 'done', programId: string, sessions: number, linked: number, kept: number, name: string }} State */

/** L'import en cours survit à un changement d'onglet (relecture non enregistrée, écran de fin). @type {State|null} */
let KEEP = null;

const STEPS = ["Je lis le document", "Je repère les séances", "Je relie les exercices à la bibliothèque"];
/** Titre de l'alerte selon l'erreur (le message détaille quoi faire). @type {Record<string, string>} */
const ERR_TITLE = { too_large: "Fichier trop lourd", file_type: "Fichier non pris en charge", file_read: "Fichier illisible", danger: "Import arrêté" };

/** @param {{ base: string, mode?: 'demo'|'solo' }} props */
export function ImportView({ base }) {
  const w = useWorld();
  const nav = useNav();
  const toast = useToast();
  const [st, setSt] = useState(/** @type {State} */ (KEEP && KEEP.step !== "reading" ? KEEP : { step: "source" }));
  const acRef = useRef(/** @type {AbortController|null} */ (null));
  /** Dernier document envoyé : après une annulation, le texte collé revient tel quel. */
  const lastRef = useRef(/** @type {ImportInput|null} */ (null));
  const { words } = useWord();

  /** @param {State} s */
  const go = s => { KEEP = s.step === "source" && !s.text ? null : s; setSt(s); };
  useEffect(() => () => {
    // On quitte l'écran pendant la lecture : on l'annule (rien ne reste en suspens).
    if (acRef.current) { acRef.current.abort(); acRef.current = null; }
    setBusy("import", false);
  }, []);

  /**
   * Résultat de l'IA (ou de l'exemple) → relecture. `importDraft` relie les exercices à la bibliothèque
   * (`repairProgram(…, { linkExercises: true })`) avant tout affichage et tout enregistrement.
   * @param {{ program: Program, lines: string[], unmapped: string[] }} r @param {'ia'|'exemple'} label @param {string} fileName
   */
  const toReview = (r, label, fileName) => {
    go({ step: "review", review: importDraft(r, label, fileName) });
    setBusy("import-review", true);
  };

  /** Retour au choix de la source : le texte collé n'est jamais perdu. @param {ImportInput|null} input @returns {State} */
  const backTo = input => (input && input.kind === "texte" ? { step: "source", text: input.data, mode: "texte" } : { step: "source" });

  /** @param {ImportInput} input @param {string} name @param {AbortController|null} [own] lecture déjà commencée (photo réduite) */
  const run = async (input, name, own = null) => {
    lastRef.current = input;
    let ac = own;
    if (!ac || acRef.current !== ac) {
      if (acRef.current) acRef.current.abort();
      ac = new AbortController();
      acRef.current = ac;
      setSt({ step: "reading", name, kind: input.kind, startedAt: Date.now() });
    }
    setBusy("import", true);
    const r = await callAI("import", input, { signal: ac.signal });
    if (acRef.current !== ac) return; // annulé, remplacé ou écran quitté
    acRef.current = null;
    setBusy("import", false);
    if (!r.ok) {
      if (r.error.aborted) { go(backTo(input)); toast("Lecture annulée.", { duration: 2200 }); return; }
      haptic("warn");
      const message = r.error.code === "not_configured" ? "Ton copilote n'est pas disponible pour le moment." : r.error.message;
      go({ step: "source", error: { code: r.error.code, message }, retry: input, text: input.kind === "texte" ? input.data : "", mode: input.kind });
      return;
    }
    const res = /** @type {any} */ (r.result);
    if (res && res.danger) {
      go({ step: "source", error: { code: "danger", message: "Ce document évoque un signe grave pour la santé : ton copilote ne le met pas en forme. Saisis ce programme toi-même." } });
      return;
    }
    if (!res || !res.program) { go({ step: "source", error: { code: "upstream", message: "L'IA n'a pas répondu correctement. Réessaie dans un instant." }, retry: input }); return; }
    haptic("success");
    toReview(res, "ia", name);
  };

  /** @param {File|null|undefined} file @param {'pdf'|'image'} kind */
  const fromFile = async (file, kind) => {
    if (!file) return;
    lastRef.current = null;
    if (kind === "pdf") {
      if (!isPdf(file)) { go({ step: "source", mode: "pdf", error: { code: "file_type", message: `Ce fichier n'est pas un PDF. Choisis un PDF, ou passe par ${quote("Photo d'une feuille")}.` } }); return; }
      if (file.size > MAX_PDF) { go({ step: "source", mode: "pdf", error: { code: "too_large", message: `Ce PDF fait ${fmtBytes(file.size)} : c'est trop lourd pour l'IA (8 Mo au plus). Choisis un fichier plus léger.` } }); return; }
      try {
        const data = await toBase64(file);
        run({ kind: "pdf", data, mediaType: "application/pdf", name: file.name.slice(0, 200) }, file.name || "Document PDF");
      } catch {
        go({ step: "source", mode: "pdf", error: { code: "file_read", message: "Impossible de lire ce fichier. Réessaie, ou choisis-en un autre." } });
      }
      return;
    }
    if (!isImage(file)) { go({ step: "source", mode: "image", error: { code: "file_type", message: `Ce fichier n'est pas une image. Choisis une photo, ou passe par ${quote("PDF")}.` } }); return; }
    if (file.size > MAX_PHOTO_IN) { go({ step: "source", mode: "image", error: { code: "too_large", message: `Cette photo fait ${fmtBytes(file.size)} : trop lourde à lire sur ce téléphone. Choisis une photo plus légère ou une capture d'écran.` } }); return; }
    // La photo est réduite avant l'envoi : l'écran de lecture s'affiche tout de suite, et reste annulable.
    if (acRef.current) acRef.current.abort();
    const ac = new AbortController();
    acRef.current = ac;
    setSt({ step: "reading", name: file.name || "Photo", kind: "image", startedAt: Date.now() });
    setBusy("import", true);
    try {
      const img = await photoToJpeg(file, 2000);
      if (ac.signal.aborted || acRef.current !== ac) return;
      run({ kind: "image", data: img.data, mediaType: img.mediaType, name: (file.name || "photo.jpg").slice(0, 200) }, file.name || "Photo", ac);
    } catch {
      if (acRef.current !== ac) return;
      acRef.current = null;
      setBusy("import", false);
      go({ step: "source", mode: "image", error: { code: "file_read", message: PHOTO_UNREADABLE } });
    }
  };

  /** @param {string} text */
  const fromText = text => {
    const t = text.trim();
    if (!t) return;
    if (t.length > MAX_TEXT) { go({ step: "source", error: { code: "too_large", message: `Ce texte fait ${t.length.toLocaleString("fr-FR")} caractères : 40 000 au plus. Raccourcis-le.` }, text, mode: "texte" }); return; }
    run({ kind: "texte", data: t, name: "Texte collé" }, "Texte collé");
  };

  const sample = () => {
    haptic("tap");
    toReview(sampleImport(Date.now()), "exemple", "Exemple de programme");
  };
  const cancel = () => {
    const ac = acRef.current;
    acRef.current = null;
    if (ac) ac.abort();
    setBusy("import", false);
    go(backTo(lastRef.current));
    toast("Lecture annulée.", { duration: 2200 });
  };

  /** @param {Program} p */
  const save = p => {
    const now = Date.now();
    const taken = (/** @type {string} */ x) => (w.programs || []).some(q => q && q.id === x) || !!getTemplate(x);
    const program = taken(p.id) ? { ...p, id: uid("prg") } : p;
    const token = store.update("Programme importé", x => E.updateProgram(x, { program: { ...program, clientId: undefined } }, now));
    if (!token) { toast("Impossible d'enregistrer ce programme. Réessaie.", { tone: "danger" }); return; }
    haptic("success");
    setBusy("import-review", false);
    const c = countItems(program);
    const kept = st.step === "review" ? st.review.kept.reduce((n, k) => n + k.lines.length, 0) : 0;
    go({ step: "done", programId: program.id, sessions: program.sessions.length, linked: c.linked, kept, name: program.name });
  };
  const restart = () => { setBusy("import-review", false); go({ step: "source" }); };
  const toPrograms = () => { setBusy("import-review", false); KEEP = null; nav.go(`${base}/programmes`, { replace: true }); };

  if (st.step === "review") {
    const review = st.review;
    return html`<${ReviewStep} key=${review.draft.id} review=${review} onSave=${save} onRestart=${restart} back=${toPrograms}
      onChange=${(/** @type {Program} */ d) => { if (KEEP && KEEP.step === "review") KEEP = { step: "review", review: { ...review, draft: d, edited: true } }; }} />`;
  }
  if (st.step === "reading") return html`<${Reading} name=${st.name} kind=${st.kind} startedAt=${st.startedAt} onCancel=${cancel} />`;
  if (st.step === "done") {
    const d = st;
    const facts = [plural(d.sessions, "séance"), `${plural(d.linked, "exercice")} ${d.linked > 1 ? "reliés" : "relié"} à la bibliothèque`, `${plural(d.kept, "ligne")} ${d.kept > 1 ? "gardées" : "gardée"} en texte`];
    return html`<div class="scroll">
      <${TopBar} title="Programme enregistré" fallback=${`${base}/programmes`} onBack=${toPrograms} />
      <div class="page cb-done">
        <div class="cb-done-ico" aria-hidden="true"><${Icon} name="circle-check" /></div>
        <h2 class="h2 wrap-any text-center">${d.name}</h2>
        <p class="sub text-center">${facts[0]}, ${facts[1]}, ${facts[2]}.</p>
        <p class="small muted text-center">Il est dans ${quote("Mes programmes")}. Assigne-le en un geste à un ou plusieurs ${words}.</p>
        <div class="stack cb-done-acts" style="--gap:10px">
          <${Button} kind="primary" size="l" block icon="users" onClick=${() => { KEEP = null; nav.go(`${base}/assigner/${encodeURIComponent(d.programId)}`); }}>Assigner à des ${words}<//>
          <${Button} kind="secondary" block icon="pencil" onClick=${() => { KEEP = null; nav.go(`${base}/programme/${encodeURIComponent(d.programId)}`); }}>Ouvrir dans l'éditeur<//>
          <${Button} kind="ghost" block icon="file-up" onClick=${() => go({ step: "source" })}>Importer un autre programme<//>
        </div>
      </div>
    </div>`;
  }
  return html`<${Source} base=${base} st=${st} onFile=${fromFile} onText=${fromText} onSample=${sample}
    onRetry=${() => { if (st.retry) run(st.retry, st.retry.name || "Document"); }}
    onClear=${() => go({ step: "source", text: st.text, mode: st.mode })}
    onText2=${(/** @type {string} */ text, /** @type {any} */ mode) => { KEEP = { step: "source", text, mode }; }}
    onManual=${() => {
      const now = Date.now();
      const p = newProgram({ name: "Nouveau programme", updatedAt: now });
      const token = store.update("Programme créé", x => E.updateProgram(x, { program: p }, now));
      if (token) { KEEP = null; nav.go(`${base}/programme/${encodeURIComponent(p.id)}?nouveau=1`); }
    }} />`;
}

/**
 * Étape 1 : choisir la source.
 * @param {{ base: string, st: { error?: ImportError|null, retry?: ImportInput|null, text?: string, mode?: 'pdf'|'image'|'texte'|null },
 *   onFile: (f: File|null|undefined, kind: 'pdf'|'image') => void, onText: (t: string) => void, onSample: () => void,
 *   onRetry: () => void, onClear: () => void, onManual: () => void, onText2: (t: string, mode: any) => void }} props
 */
function Source({ base, st, onFile, onText, onSample, onRetry, onClear, onManual, onText2 }) {
  const { words } = useWord();
  const [mode, setMode] = useState(/** @type {'pdf'|'image'|'texte'|null} */ (st.mode || null));
  const [text, setText] = useState(st.text || "");
  const [drag, setDrag] = useState(false);
  const pdfRef = useRef(/** @type {HTMLInputElement|null} */ (null));
  const imgRef = useRef(/** @type {HTMLInputElement|null} */ (null));
  const areaRef = useRef(/** @type {HTMLTextAreaElement|null} */ (null));
  const available = aiAvailable();
  const err = st.error;
  useEffect(() => { onText2(text, mode); }, [text, mode]);
  /** @param {'pdf'|'image'|'texte'} v */
  const choose = v => {
    setMode(v);
    if (err) onClear();
    if (v === "pdf") pdfRef.current?.click();
    else if (v === "image") imgRef.current?.click();
    else setTimeout(() => areaRef.current?.focus(), 60);
  };
  /** @param {any} e @param {'pdf'|'image'} kind */
  const picked = (e, kind) => {
    const input = /** @type {HTMLInputElement} */ (e.currentTarget);
    const f = input.files && input.files[0];
    input.value = "";
    onFile(f, kind);
  };
  /** @param {DragEvent} e */
  const onDrop = e => {
    e.preventDefault();
    setDrag(false);
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (!f) return;
    onFile(f, isPdf(f) ? "pdf" : "image");
  };
  const n = text.length;
  const retryable = err && st.retry && ["offline", "rate_limited", "upstream", "bad_request"].includes(err.code);
  const fallbackOk = err && ["offline", "not_configured", "rate_limited", "upstream", "refused"].includes(err.code);
  return html`<div class=${`scroll cb-import${drag ? " is-drag" : ""}`}
      onDragOver=${(/** @type {DragEvent} */ e) => { if (e.dataTransfer && [...(e.dataTransfer.types || [])].includes("Files")) { e.preventDefault(); setDrag(true); } }}
      onDragLeave=${(/** @type {DragEvent} */ e) => { if (e.currentTarget === e.target) setDrag(false); }}
      onDrop=${onDrop}>
    <${TopBar} title="Importer" fallback=${`${base}/programmes`} />
    <div class="page cb-import-page">
      <div class="cb-import-intro">
        <h2 class="h2">Apporte ton programme</h2>
        <p class="sub">PDF, photo ou texte collé : ton copilote le met en forme, tu relis, c'est prêt. Rien n'est inventé.</p>
      </div>

      ${!available && !err && html`<${Notice} tone="warn" icon="cloud-off" title="Ton copilote n'est pas joignable pour le moment"
        action=${html`<${Button} kind="secondary" size="s" icon="sparkles" onClick=${onSample}>Essayer avec l'exemple<//>`}>
        Hors ligne ou indisponible. Tu peux quand même voir le résultat sur un exemple.
      <//>`}

      ${err && html`<div class="cb-err" role="alert">
        <${Notice} tone="danger" icon=${err.code === "offline" ? "wifi-off" : "triangle-alert"} title=${err.code === "too_large" && mode === "texte" ? "Texte trop long" : ERR_TITLE[err.code] || "La lecture n'a pas abouti"}
          action=${html`<div class="hstack wrap" style="--gap:8px">
            ${retryable && html`<${Button} kind="secondary" size="s" icon="rotate-ccw" onClick=${onRetry}>Réessayer<//>`}
            ${fallbackOk && html`<${Button} kind="secondary" size="s" icon="sparkles" onClick=${onSample}>Essayer avec l'exemple<//>`}
            ${["refused", "danger", "not_configured", "offline"].includes(err.code) ? html`<${Button} kind="secondary" size="s" icon="pencil" onClick=${onManual}>Saisir à la main<//>` : null}
            ${(err.code === "too_large" || err.code === "file_type" || err.code === "file_read") && mode !== "texte" ? html`<${Button} kind="secondary" size="s" icon="file-up" onClick=${() => choose(mode === "image" ? "image" : "pdf")}>Choisir un autre fichier<//>` : null}
          </div>`}>
          ${err.message}
        <//>
      </div>`}

      <${Choices} label="D'où vient ton programme ?" value=${mode} cols=${3} onChange=${choose}
        options=${[
          { value: "pdf", label: "PDF", icon: "file-text", sub: "8 Mo au plus" },
          { value: "image", label: "Photo d'une feuille", icon: "camera", sub: "nette et droite" },
          { value: "texte", label: "Texte collé", icon: "clipboard-list", sub: "copié d'un message" },
        ]} />
      <input ref=${pdfRef} type="file" accept="application/pdf,.pdf" class="sr-only" tabindex="-1" aria-hidden="true" onChange=${(/** @type {any} */ e) => picked(e, "pdf")} />
      <input ref=${imgRef} type="file" accept="image/*,.heic,.heif" class="sr-only" tabindex="-1" aria-hidden="true" onChange=${(/** @type {any} */ e) => picked(e, "image")} />

      ${mode === "texte" && html`<div class="stack cb-paste" style="--gap:10px">
        <${Field} label="Colle ton programme" hint=${html`<span class=${`tnum${n > MAX_TEXT ? " cb-over" : ""}`}>${n.toLocaleString("fr-FR")} / 40 000 caractères</span>`}>
          <textarea ref=${areaRef} class="textarea cb-paste-area" rows="9" value=${text} maxlength=${MAX_TEXT} aria-label="Texte du programme"
            placeholder=${"Séance A - Haut du corps\nDéveloppé couché 4 x 8, repos 2 min\nRowing 3 x 10…"}
            onInput=${(/** @type {any} */ e) => setText(e.currentTarget.value)}
            onKeyDown=${(/** @type {KeyboardEvent} */ e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); onText(text); } }}></textarea>
        <//>
        <${Button} kind="primary" block icon="scan-text" disabled=${!text.trim()} onClick=${() => onText(text)}>Lire le texte<//>
      </div>`}

      <div class="cb-import-more">
        <${Button} kind="ghost" icon="sparkles" onClick=${onSample}>Essayer avec un exemple<//>
      </div>

      <${Notice} tone="neutral" icon="lock">Le document est lu par l'IA (Anthropic, hors UE) puis oublié. N'importe pas de données de santé.<//>

      <ol class="cb-how" aria-label="Comment ça marche">
        <li><span class="cb-how-n">1</span><span>Ton copilote lit le document et le découpe en séances.</span></li>
        <li><span class="cb-how-n">2</span><span>Tu relis côte à côte : l'original à gauche, le programme à droite.</span></li>
        <li><span class="cb-how-n">3</span><span>Tu l'enregistres, puis tu l'assignes à tes ${words}.</span></li>
      </ol>
      <p class="xs muted cb-drop-hint wide-only">Sur ordinateur, tu peux aussi glisser un PDF ou une photo ici.</p>
    </div>
  </div>`;
}

/**
 * Étape 2 : lecture en cours (vivante, annulable).
 * @param {{ name: string, kind: 'pdf'|'image'|'texte', startedAt: number, onCancel: () => void }} props
 */
function Reading({ name, kind, startedAt, onCancel }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  const sec = Math.max(0, Math.floor((now - startedAt) / 1000));
  const step = sec < 5 ? 0 : sec < 14 ? 1 : 2;
  return html`<div class="scroll">
    <${TopBar} title="Lecture" back=${false} />
    <div class="page cb-reading" aria-busy="true">
      <div class="cb-read-card card">
        <div class="cb-read-ico" aria-hidden="true"><${Icon} name=${kind === "image" ? "camera" : kind === "texte" ? "clipboard-list" : "file-text"} /><span class="cb-read-scan"></span></div>
        <div class="eyebrow">Ton copilote lit</div>
        <div class="h3 clamp1 cb-read-name">${name}</div>
        <ol class="live-steps cb-read-steps" aria-live="polite">
          ${STEPS.map((s, i) => html`<li key=${i} class=${i < step ? "done" : i === step ? "cur" : ""}>
            <span class="mk">${i < step ? html`<${Icon} name="check" size=${14} stroke=${3} />` : i + 1}</span>
            <span>${s}${i === step ? "…" : ""}</span>
          </li>`)}
        </ol>
        <div class="cb-read-time small muted tnum">${sec < 60 ? `${sec} s` : `${Math.floor(sec / 60)} min ${String(sec % 60).padStart(2, "0")}`}</div>
        ${sec >= 25 && html`<p class="small sub text-center" style="margin:0">Un long document peut demander jusqu'à 2 minutes.</p>`}
        <${Button} kind="secondary" icon="x" onClick=${onCancel}>Annuler<//>
      </div>
      <p class="xs muted text-center">Le document est lu par l'IA (Anthropic, hors UE) puis oublié.</p>
    </div>
  </div>`;
}

