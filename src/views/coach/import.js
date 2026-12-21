// @ts-check
/**
 * Importer un programme (`/coach/importer`) : PDF, photo d'une feuille ou texte collé → ton copilote le met en forme
 * (IA réelle via le relais) → relecture côte à côte → « Enregistrer comme modèle » → assigner ou ouvrir dans l'éditeur.
 * Rien d'inventé : ce qui n'est pas compris reste en texte, à sa place. Lecture annulable ; repli honnête sur
 * un exemple (libellé « exemple ») quand l'IA est indisponible. Les étapes tiennent dans un seul écran.
 * Attente honnête : seules les étapes vraiment finies sont cochées (« 4 séances trouvées » arrive avec la réponse),
 * et l'exemple se regarde pendant la lecture, qui continue : un bandeau prévient quand le document est lu.
 */
import { html, useState, useRef, useEffect, useMemo } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { store, useWorld } from "../../lib/store.js";
import { setBusy } from "../../lib/busy.js";
import { haptic } from "../../lib/haptics.js";
import { uid } from "../../lib/ids.js";
import { plural, joinFr } from "../../lib/format.js";
import { fmtAgo } from "../../lib/dates.js";
import { Button, Choices, Notice, TopBar, Field, Status } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast, useConfirm } from "../../ui/screen.js";
import * as E from "../../engine/index.js";
import { callAI, aiAvailable, AI_TIMEOUTS } from "../../ai/relay.js";
import { sampleImport } from "../../ai/fallback.js";
import { newProgram } from "../../domain/program.js";
import { getTemplate } from "../../domain/templates.js";
import { countItems } from "./editor-model.js";
import { importDraft } from "./import-model.js";
import { ReviewStep } from "./import-review.js";
import { useWord, quote } from "./programs-bits.js";
import { toBase64, photoToJpeg, fileKind, officeMessage, fmtBytes, MAX_PDF, MAX_TEXT, MAX_PHOTO_IN, PHOTO_UNREADABLE } from "./import-file.js";
import { keepReview, dropKept, loadKept } from "./import-keep.js";

/** @typedef {import("../../lib/types.js").Program} Program */
/** @typedef {import("./import-review.js").Review} Review */
/** @typedef {import("./import-keep.js").KeptReview} KeptReview */
/** @typedef {{ kind: 'pdf'|'image'|'texte', data: string, mediaType?: string, name?: string }} ImportInput */
/** @typedef {{ code: string, message: string }} ImportError */
/** @typedef {{ sessions: number, items: number, linked: number }} Found */
/** @typedef {{ step: 'source', error?: ImportError|null, retry?: ImportInput|null, text?: string, mode?: 'pdf'|'image'|'texte'|null }
 *   | { step: 'reading', name: string, kind: 'pdf'|'image'|'texte', startedAt: number, prepared: boolean, found?: Found|null }
 *   | { step: 'review', review: Review }
 *   | { step: 'done', programId: string, sessions: number, linked: number, kept: number, name: string }} State */
/**
 * Lecture qui continue pendant que le coach regarde l'exemple.
 * @typedef {{ name: string, kind: 'pdf'|'image'|'texte', startedAt: number, status: 'reading'|'ready'|'error',
 *   res?: any, error?: ImportError, retry?: ImportInput|null }} Background
 */

/** L'import en cours survit à un changement d'onglet (relecture non enregistrée, écran de fin). @type {State|null} */
let KEEP = null;

/** Le temps de lire ce qui a été trouvé avant d'ouvrir la relecture. */
const FOUND_MS = 900;
/** Délai au bout duquel l'app abandonne, annoncé dès le début de la lecture, sans l'arrondir (150 s : « 2 min 30 »). */
const MAX_WAIT = (() => {
  const sec = Math.round(AI_TIMEOUTS.import / 1000), m = Math.floor(sec / 60), r = sec % 60;
  return r ? `${m}\u00a0min\u00a0${String(r).padStart(2, "0")}` : `${m}\u00a0minutes`;
})();
/** Étape de lecture : en cours, puis finie. */
const READ = { pdf: ["Lecture du document", "Document lu"], image: ["Lecture de la photo", "Photo lue"], texte: ["Lecture du texte", "Texte lu"] };
/** Ce que la réponse contient vraiment. @param {Review} review @returns {Found} */
const foundOf = review => ({ sessions: review.draft.sessions.length, ...countItems(review.draft) });
/** Titre de l'alerte selon l'erreur (le message détaille quoi faire). @type {Record<string, string>} */
const ERR_TITLE = { too_large: "Fichier trop lourd", file_type: "Fichier non pris en charge", file_read: "Fichier illisible", danger: "Import arrêté",
  office: "Ce fichier n'est pas encore lu" };
/** Au-delà (ms) de lecture, « Annuler » demande confirmation : la lecture serait à relancer (CP-18). */
const CANCEL_ASK_MS = 10000;
/** Fichier texte (CSV, TXT) lu comme un texte collé : au-delà, ce n'est sans doute pas un programme. */
const MAX_TEXT_FILE = 2 * 1024 * 1024;

/** @param {{ base: string, mode?: 'demo'|'solo' }} props */
export function ImportView({ base }) {
  const w = useWorld();
  const nav = useNav();
  const toast = useToast();
  const confirm = useConfirm();
  const [st, setSt] = useState(/** @type {State} */ (KEEP && KEEP.step !== "reading" ? KEEP : { step: "source" }));
  const acRef = useRef(/** @type {AbortController|null} */ (null));
  /** Dernier document envoyé : après une annulation, le texte collé revient tel quel. */
  const lastRef = useRef(/** @type {ImportInput|null} */ (null));
  /** Pause « séances trouvées » avant la relecture. */
  const foundRef = useRef(/** @type {any} */ (null));
  /** Lecture qui continue derrière l'exemple. */
  const bgRef = useRef(/** @type {Background|null} */ (null));
  const [bg, setBgState] = useState(/** @type {Background|null} */ (null));
  const { words } = useWord();
  /** Prénoms des élèves : retirés du nom proposé, et alerte s'il en garde un (CP-17). */
  const firstNames = useMemo(() => (w.clients || []).map(c => c && c.firstName).filter(Boolean), [w.clients]);
  /** Relecture rangée (rechargement, app fermée par iOS) : à reprendre ou abandonner (CP-08). */
  const [saved, setSaved] = useState(/** @type {KeptReview|null} */ (null));
  useEffect(() => {
    if (st.step !== "source") return undefined;
    let alive = true;
    loadKept().then(r => {
      // Le coach est déjà passé à autre chose (lecture lancée, relecture ouverte) : rien à proposer.
      if (!alive || acRef.current || (KEEP && KEEP.step !== "source")) return;
      if (r && nav.params.reprendre === "1") { showReview(r.review); return; }
      setSaved(r);
    });
    return () => { alive = false; };
  }, []);

  /** Relecture gardée jusqu'à « Enregistrer » ou « Abandonner » (en mémoire pour la visite, et dans IndexedDB). @param {State} s */
  const go = s => {
    KEEP = s.step === "source" && !s.text ? null : s;
    if (s.step === "review") keepReview(s.review);
    else if (s.step === "done") dropKept();
    setSt(s);
  };
  /** La relecture change (exercice corrigé, liaison confirmée…) : gardée telle quelle. @param {Partial<Review>} patch */
  const patchReview = patch => {
    if (!KEEP || KEEP.step !== "review") return;
    KEEP = { step: "review", review: { ...KEEP.review, ...patch } };
    keepReview(KEEP.review);
  };
  /** @param {Background|null} b */
  const setBg = b => { bgRef.current = b; setBgState(b); };
  const stopFound = () => { if (foundRef.current) { clearTimeout(foundRef.current); foundRef.current = null; } };
  useEffect(() => () => {
    // On quitte l'écran pendant la lecture : on l'annule (rien ne reste en suspens).
    if (acRef.current) { acRef.current.abort(); acRef.current = null; }
    stopFound();
    bgRef.current = null;
    setBusy("import", false);
  }, []);

  /**
   * Résultat de l'IA (ou de l'exemple) → relecture. `importDraft` relie les exercices à la bibliothèque
   * (`repairProgram(…, { linkExercises: true })`) avant tout affichage et tout enregistrement.
   * @param {{ program: Program, lines: string[], unmapped: string[] }} r @param {'ia'|'exemple'} label @param {string} fileName
   */
  const toReview = (r, label, fileName) => showReview(importDraft(r, label, fileName, { firstNames }));
  /** @param {Review} review */
  const showReview = review => {
    stopFound();
    setSaved(null);
    go({ step: "review", review });
    setBusy("import-review", true);
  };

  /** Retour au choix de la source : le texte collé n'est jamais perdu. @param {ImportInput|null} input @returns {State} */
  const backTo = input => (input && input.kind === "texte" ? { step: "source", text: input.data, mode: "texte" } : { step: "source" });

  /**
   * La lecture a échoué : sur l'écran de départ, ou dans le bandeau si le coach regarde l'exemple.
   * @param {ImportError} error @param {ImportInput|null} retry @param {ImportInput|null} input
   */
  const failed = (error, retry, input) => {
    const b = bgRef.current;
    if (b) { setBg({ ...b, status: "error", error, retry }); return; }
    go({ step: "source", error, retry, text: input && input.kind === "texte" ? input.data : "", mode: input ? input.kind : null });
  };

  /** @param {ImportInput} input @param {string} name @param {AbortController|null} [own] lecture déjà commencée (photo réduite) */
  const run = async (input, name, own = null) => {
    lastRef.current = input;
    let ac = own;
    if (!ac || acRef.current !== ac) {
      if (acRef.current) acRef.current.abort();
      stopFound();
      setBg(null);
      ac = new AbortController();
      acRef.current = ac;
      setSt({ step: "reading", name, kind: input.kind, startedAt: Date.now(), prepared: true });
    } else {
      setSt(s => (s.step === "reading" ? { ...s, prepared: true } : s));
    }
    setBusy("import", true);
    const r = await callAI("import", input, { signal: ac.signal });
    if (acRef.current !== ac) return; // annulé, remplacé ou écran quitté
    acRef.current = null;
    setBusy("import", false);
    if (!r.ok) {
      if (r.error.aborted) {
        if (bgRef.current) { setBg(null); return; }
        go(backTo(input)); toast("Lecture annulée.", { duration: 2200 }); return;
      }
      haptic("warn");
      // « Indisponible » générique : dit avec le mot du coach ; un motif précis du relais (plafond du mois) reste lisible.
      const generic = r.error.code === "not_configured" && (!r.error.message || /n'est pas disponible pour le moment/.test(r.error.message));
      const message = generic ? "Ton copilote n'est pas disponible pour le moment." : r.error.message;
      failed({ code: r.error.code, message }, input, input);
      return;
    }
    const res = /** @type {any} */ (r.result);
    if (res && res.danger) {
      failed({ code: "danger", message: "Ce document évoque un signe grave pour la santé : ton copilote ne le met pas en forme. Saisis ce programme toi-même." }, null, null);
      return;
    }
    if (!res || !res.program) { failed({ code: "upstream", message: "L'IA n'a pas répondu correctement. Réessaie dans un instant." }, input, input); return; }
    haptic("success");
    const b = bgRef.current;
    if (b) {
      setBg({ ...b, status: "ready", res });
      toast(`${b.kind === "image" ? "Ta photo est lue" : b.kind === "texte" ? "Ton texte est lu" : "Ton document est lu"}.`, { tone: "ok", action: { label: "Voir", onClick: () => openBg() } });
      return;
    }
    // Étape visible et vraie : ce qui a été trouvé, un court instant, puis la relecture.
    const review = importDraft(res, "ia", name, { firstNames });
    setSt(s => (s.step === "reading" ? { ...s, found: foundOf(review) } : s));
    stopFound();
    foundRef.current = setTimeout(() => { foundRef.current = null; showReview(review); }, FOUND_MS);
  };

  /** Pendant la lecture : voir l'exemple, la lecture continue derrière. */
  const peek = () => {
    if (st.step !== "reading" || !acRef.current || st.found) return;
    haptic("tap");
    setBg({ name: st.name, kind: st.kind, startedAt: st.startedAt, status: "reading" });
    toReview(sampleImport(Date.now()), "exemple", "Exemple de programme");
  };
  /** Le document lu derrière l'exemple : on l'ouvre. */
  const openBg = () => {
    const b = bgRef.current;
    if (!b || b.status !== "ready") return;
    setBg(null);
    haptic("tap");
    toReview(b.res, "ia", b.name);
  };
  const cancelBg = async () => {
    const b = bgRef.current;
    if (b && Date.now() - b.startedAt >= CANCEL_ASK_MS && !(await askStop())) return;
    if (!bgRef.current || bgRef.current.status !== "reading") return;
    const ac = acRef.current;
    acRef.current = null;
    if (ac) ac.abort();
    setBusy("import", false);
    setBg(null);
    toast("Lecture annulée.", { duration: 2200 });
  };
  const retryBg = () => {
    const b = bgRef.current;
    setBg(null);
    if (b && b.retry) run(b.retry, b.retry.name || b.name);
  };
  const banner = bg && html`<${BgBanner} bg=${bg} onOpen=${openBg} onCancel=${cancelBg} onRetry=${retryBg} onClose=${() => setBg(null)} />`;

  /**
   * Un fichier choisi ou glissé, selon ce qu'il est vraiment (CP-09) : PDF, photo, texte (CSV, TXT : lu comme un texte
   * collé), Excel ou Word (pas encore lus : comment faire), autre.
   * @param {File|null|undefined} file @param {'pdf'|'image'} kind le bouton qui l'a choisi (glissé : selon le fichier)
   */
  const fromFile = async (file, kind) => {
    if (!file) return;
    lastRef.current = null;
    const what = fileKind(file);
    if (what === "texte") { fromTextFile(file); return; }
    if (what === "office") { go({ step: "source", mode: "texte", error: { code: "office", message: officeMessage(file) } }); return; }
    if (what === "autre" && kind === "pdf") {
      go({ step: "source", mode: "pdf", error: { code: "file_type", message: `Ce fichier n'est pas un PDF. Choisis un PDF ou une photo, ou colle le texte dans ${quote("Texte collé")}.` } });
      return;
    }
    if (what === "pdf") {
      if (file.size > MAX_PDF) { go({ step: "source", mode: "pdf", error: { code: "too_large", message: `Ce PDF fait ${fmtBytes(file.size)} : c'est trop lourd pour l'IA (8 Mo au plus). Choisis un fichier plus léger.` } }); return; }
      try {
        const data = await toBase64(file);
        run({ kind: "pdf", data, mediaType: "application/pdf", name: file.name.slice(0, 200) }, file.name || "Document PDF");
      } catch {
        go({ step: "source", mode: "pdf", error: { code: "file_read", message: "Impossible de lire ce fichier. Réessaie, ou choisis-en un autre." } });
      }
      return;
    }
    if (what === "autre" && !/^$|^application\/octet-stream$/.test(file.type || "")) {
      go({ step: "source", mode: "image", error: { code: "file_type", message: `Ce fichier n'est ni une photo ni un PDF. Choisis une photo ou un PDF, ou colle le texte dans ${quote("Texte collé")}.` } });
      return;
    }
    if (file.size > MAX_PHOTO_IN) { go({ step: "source", mode: "image", error: { code: "too_large", message: `Cette photo fait ${fmtBytes(file.size)} : trop lourde à lire sur ce téléphone. Choisis une photo plus légère ou une capture d'écran.` } }); return; }
    // La photo est réduite avant l'envoi : l'écran de lecture s'affiche tout de suite, et reste annulable.
    if (acRef.current) acRef.current.abort();
    const ac = new AbortController();
    acRef.current = ac;
    stopFound();
    setBg(null);
    setSt({ step: "reading", name: file.name || "Photo", kind: "image", startedAt: Date.now(), prepared: false });
    setBusy("import", true);
    try {
      const img = await photoToJpeg(file, 2000);
      if (ac.signal.aborted || acRef.current !== ac) return;
      run({ kind: "image", data: img.data, mediaType: img.mediaType, name: (file.name || "photo.jpg").slice(0, 200) }, file.name || "Photo", ac);
    } catch {
      if (acRef.current !== ac) return;
      acRef.current = null;
      setBusy("import", false);
      if (bgRef.current) { setBg({ ...bgRef.current, status: "error", error: { code: "file_read", message: PHOTO_UNREADABLE }, retry: null }); return; }
      go({ step: "source", mode: "image", error: { code: "file_read", message: PHOTO_UNREADABLE } });
    }
  };

  /** @param {string} text @param {string} [name] nom du fichier texte lu */
  const fromText = (text, name = "Texte collé") => {
    const t = text.trim();
    if (!t) return;
    if (t.length > MAX_TEXT) { go({ step: "source", error: { code: "too_large", message: `Ce texte fait ${t.length.toLocaleString("fr-FR")} caractères : 40 000 au plus. Raccourcis-le.` }, text, mode: "texte" }); return; }
    run({ kind: "texte", data: t, name: name.slice(0, 200) }, name);
  };
  /** CSV, TSV, TXT : lu comme un texte collé (CP-09). @param {File} file */
  const fromTextFile = async file => {
    if (file.size > MAX_TEXT_FILE) { go({ step: "source", mode: "texte", error: { code: "too_large", message: `Ce fichier fait ${fmtBytes(file.size)} : c'est trop long pour un programme. Copie seulement le programme et colle-le ici.` } }); return; }
    try {
      const text = await file.text();
      if (!text.trim()) { go({ step: "source", mode: "texte", error: { code: "file_read", message: "Ce fichier est vide. Choisis-en un autre, ou colle le texte ici." } }); return; }
      fromText(text, file.name || "Fichier texte");
    } catch {
      go({ step: "source", mode: "texte", error: { code: "file_read", message: "Impossible de lire ce fichier. Copie son contenu et colle-le ici." } });
    }
  };

  const sample = () => {
    haptic("tap");
    toReview(sampleImport(Date.now()), "exemple", "Exemple de programme");
  };
  /** « Annuler » après 10 s de lecture : on demande, la lecture serait à relancer (CP-18). */
  const askStop = () => confirm({ title: "Arrêter la lecture ?", text: "Il faudra la relancer depuis le début.", confirmLabel: "Arrêter", cancelLabel: "Continuer", danger: true });
  const cancel = async () => {
    if (st.step === "reading" && Date.now() - st.startedAt >= CANCEL_ASK_MS && !(await askStop())) return;
    const ac = acRef.current;
    // La relecture s'est ouverte pendant la question : elle reste (« Abandonner » y est).
    if (!ac && !foundRef.current) return;
    acRef.current = null;
    if (ac) ac.abort();
    stopFound();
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
  const restart = () => { setBusy("import-review", false); dropKept(); go({ step: "source" }); };
  const toPrograms = () => { setBusy("import-review", false); if (st.step === "review") dropKept(); KEEP = null; nav.go(`${base}/programmes`, { replace: true }); };
  const resumeSaved = () => { if (saved) { haptic("tap"); showReview(saved.review); } };
  const dropSaved = async () => {
    const ok = await confirm({ title: "Abandonner cette relecture ?", text: "Le programme lu sera oublié.", confirmLabel: "Abandonner", cancelLabel: "Garder", danger: true });
    if (!ok) return;
    dropKept();
    setSaved(null);
  };

  if (st.step === "review") {
    const review = st.review;
    return html`<${ReviewStep} key=${review.draft.id} review=${review} onSave=${save} onRestart=${restart} back=${toPrograms} banner=${banner}
      sent=${bg ? (bg.status === "reading" ? "reading" : "done") : null} firstNames=${firstNames}
      onChange=${(/** @type {Program} */ d) => patchReview({ draft: d, edited: true })}
      onMeta=${patchReview} />`;
  }
  if (st.step === "reading") {
    return html`<${Reading} name=${st.name} kind=${st.kind} startedAt=${st.startedAt} prepared=${st.prepared} found=${st.found || null}
      onCancel=${cancel} onPeek=${peek} />`;
  }
  if (st.step === "done") {
    const d = st;
    // « 0 ligne gardée » n'apporte rien : la mention n'apparaît que s'il y en a.
    const facts = [plural(d.sessions, "séance"), `${plural(d.linked, "exercice")} ${d.linked > 1 ? "reliés" : "relié"} à la bibliothèque`,
      d.kept ? `${plural(d.kept, "ligne")} ${d.kept > 1 ? "gardées" : "gardée"} en texte` : ""].filter(Boolean);
    return html`<div class="scroll">
      <${TopBar} title="Programme enregistré" fallback=${`${base}/programmes`} onBack=${toPrograms} />
      <div class="page cb-done">
        ${banner}
        <div class="cb-done-ico" aria-hidden="true"><${Icon} name="circle-check" /></div>
        <h2 class="h2 wrap-any text-center">${d.name}</h2>
        <p class="sub text-center">${joinFr(facts)}.</p>
        <p class="small muted text-center">Il est dans ${quote("Mes programmes")}. Assigne-le en un geste à un ou plusieurs ${words}.</p>
        <div class="stack cb-done-acts" style="--gap:10px">
          <${Button} kind="primary" size="l" block icon="users" onClick=${() => { KEEP = null; nav.go(`${base}/assigner/${encodeURIComponent(d.programId)}`); }}>Assigner à des ${words}<//>
          <${Button} kind="secondary" block icon="pencil" onClick=${() => { KEEP = null; nav.go(`${base}/programme/${encodeURIComponent(d.programId)}`); }}>Ouvrir dans l'éditeur<//>
          <${Button} kind="ghost" block icon="file-up" onClick=${() => go({ step: "source" })}>Importer un autre programme<//>
        </div>
      </div>
    </div>`;
  }
  return html`<${Source} base=${base} st=${st} banner=${banner} onFile=${fromFile} onText=${fromText} onSample=${sample}
    saved=${saved} onResume=${resumeSaved} onDropSaved=${dropSaved}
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
 * `saved` : relecture rangée (rechargement, app fermée) : « Reprendre » ou « Abandonner » (CP-08).
 * @param {{ base: string, st: { error?: ImportError|null, retry?: ImportInput|null, text?: string, mode?: 'pdf'|'image'|'texte'|null },
 *   banner?: any, onFile: (f: File|null|undefined, kind: 'pdf'|'image') => void, onText: (t: string) => void, onSample: () => void,
 *   onRetry: () => void, onClear: () => void, onManual: () => void, onText2: (t: string, mode: any) => void,
 *   saved?: KeptReview|null, onResume?: () => void, onDropSaved?: () => void }} props
 */
function Source({ base, st, banner, onFile, onText, onSample, onRetry, onClear, onManual, onText2, saved, onResume, onDropSaved }) {
  const { words } = useWord();
  const [mode, setMode] = useState(/** @type {'pdf'|'image'|'texte'|null} */ (st.mode || null));
  const [text, setText] = useState(st.text || "");
  const [drag, setDrag] = useState(false);
  const pdfRef = useRef(/** @type {HTMLInputElement|null} */ (null));
  const imgRef = useRef(/** @type {HTMLInputElement|null} */ (null));
  /** Fichier texte ou tableur choisi depuis « Texte collé » (CP-09). */
  const txtRef = useRef(/** @type {HTMLInputElement|null} */ (null));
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
    onFile(f, fileKind(f) === "pdf" ? "pdf" : "image");
  };
  const n = text.length;
  const retryable = err && st.retry && ["offline", "rate_limited", "upstream", "bad_request"].includes(err.code);
  const fallbackOk = err && ["offline", "not_configured", "rate_limited", "upstream", "refused"].includes(err.code);
  /** « Essayer avec l'exemple » n'apparaît qu'une fois : dans l'alerte quand elle le propose, sinon en bas. */
  const sampleInNotice = (!available && !err) || !!fallbackOk;
  return html`<div class=${`scroll cb-import${drag ? " is-drag" : ""}`}
      onDragOver=${(/** @type {DragEvent} */ e) => { if (e.dataTransfer && [...(e.dataTransfer.types || [])].includes("Files")) { e.preventDefault(); setDrag(true); } }}
      onDragLeave=${(/** @type {DragEvent} */ e) => { if (e.currentTarget === e.target) setDrag(false); }}
      onDrop=${onDrop}>
    <${TopBar} title="Importer" fallback=${`${base}/programmes`} />
    <div class="page cb-import-page">
      ${banner}
      ${saved && html`<section class="card cb-resume" aria-labelledby="cb-resume-t">
        <span class="tile" aria-hidden="true"><${Icon} name="file-text" /></span>
        <div class="grow stack cb-resume-text" style="--gap:2px">
          <span class="strong" id="cb-resume-t">Relecture en cours</span>
          <span class="small sub wrap-any">${saved.review.fileName} · ${fmtAgo(saved.at, Date.now())}</span>
        </div>
        <div class="cb-resume-acts">
          <${Button} kind="primary" size="s" icon="arrow-right" onClick=${onResume}>Reprendre<//>
          <${Button} kind="ghost" size="s" onClick=${onDropSaved}>Abandonner<//>
        </div>
      </section>`}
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
            ${err.code === "office" ? html`<${Button} kind="secondary" size="s" icon="clipboard-list" onClick=${() => choose("texte")}>Coller le texte<//>` : null}
          </div>`}>
          ${err.message}
        <//>
      </div>`}

      <${Choices} label="D'où vient ton programme ?" value=${mode} cols=${3} onChange=${choose}
        options=${[
          { value: "pdf", label: "PDF", icon: "file-text", sub: "8 Mo au plus" },
          { value: "image", label: "Photo d'une feuille", icon: "camera", sub: "nette et droite" },
          { value: "texte", label: "Texte collé", icon: "clipboard-list", sub: "message ou tableur" },
        ]} />
      <input ref=${pdfRef} type="file" accept="application/pdf,.pdf" class="sr-only" tabindex="-1" aria-hidden="true" onChange=${(/** @type {any} */ e) => picked(e, "pdf")} />
      <input ref=${imgRef} type="file" accept="image/*,.heic,.heif" class="sr-only" tabindex="-1" aria-hidden="true" onChange=${(/** @type {any} */ e) => picked(e, "image")} />
      <input ref=${txtRef} type="file" accept=".csv,.tsv,.txt,text/plain,text/csv,text/tab-separated-values,.xlsx,.xls,.numbers,.ods,.docx,.doc,.pages,.odt"
        class="sr-only" tabindex="-1" aria-hidden="true" onChange=${(/** @type {any} */ e) => picked(e, "image")} />

      ${mode === "texte" && html`<div class="stack cb-paste" style="--gap:10px">
        <${Field} label="Colle ton programme" hint=${html`<span class=${`tnum${n > MAX_TEXT ? " cb-over" : ""}`}>${n.toLocaleString("fr-FR")} / 40 000 caractères</span>`}>
          <textarea ref=${areaRef} class="textarea cb-paste-area" rows="9" value=${text} maxlength=${MAX_TEXT} aria-label="Texte du programme"
            placeholder=${"Séance A - Haut du corps\nDéveloppé couché 4 x 8, repos 2 min\nRowing 3 x 10…"}
            onInput=${(/** @type {any} */ e) => setText(e.currentTarget.value)}
            onKeyDown=${(/** @type {KeyboardEvent} */ e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); onText(text); } }}></textarea>
        <//>
        <${Button} kind="primary" block icon="scan-text" disabled=${!text.trim()} onClick=${() => onText(text)}>Lire le texte<//>
        <button type="button" class="link small cb-paste-file" onClick=${() => txtRef.current?.click()}>Ou choisis un fichier texte (.csv, .txt)</button>
      </div>`}

      ${!sampleInNotice && html`<div class="cb-import-more">
        <${Button} kind="ghost" icon="sparkles" onClick=${onSample}>Essayer avec l'exemple<//>
      </div>`}

      <${Notice} tone="neutral" icon="lock">Le document passe par l'IA d'Anthropic (États-Unis), qui peut le garder jusqu'à 30 jours sans s'en servir pour apprendre. Rien n'est enregistré sans ta relecture. N'importe pas de données de santé.<//>

      <ol class="cb-how" aria-label="Comment ça marche">
        <li><span class="cb-how-n">1</span><span>Ton copilote lit le document et le découpe en séances.</span></li>
        <li><span class="cb-how-n">2</span><span>Tu relis côte à côte : l'original à gauche, le programme à droite.</span></li>
        <li><span class="cb-how-n">3</span><span>Tu l'enregistres, puis tu l'assignes à tes ${words}.</span></li>
      </ol>
      <p class="xs muted cb-drop-hint wide-only">Sur ordinateur, tu peux aussi glisser ici un PDF, une photo ou un fichier texte (.csv, .txt).</p>
    </div>
  </div>`;
}

/** « 12 s », « 1 min 05 ». @param {number} sec */
const clock = sec => (sec < 60 ? `${sec} s` : `${Math.floor(sec / 60)} min ${String(sec % 60).padStart(2, "0")}`);

/** Secondes écoulées depuis `startedAt`, rafraîchies deux fois par seconde. @param {number} startedAt */
function useElapsed(startedAt) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  return Math.max(0, Math.floor((now - startedAt) / 1000));
}

/**
 * Étape 2 : lecture en cours (vivante, annulable). Honnête : une étape n'est cochée que lorsqu'elle est vraiment
 * finie ; « séances trouvées » arrive avec la réponse, chiffres réels. L'exemple se regarde pendant l'attente.
 * @param {{ name: string, kind: 'pdf'|'image'|'texte', startedAt: number, prepared: boolean, found: Found|null,
 *   onCancel: () => void, onPeek: () => void }} props
 */
function Reading({ name, kind, startedAt, prepared, found, onCancel, onPeek }) {
  const sec = useElapsed(startedAt);
  /** @typedef {{ label: string, state: 'done'|'cur'|'todo' }} Step */
  /** @type {Step[]} */
  const prep = kind === "image" ? [{ label: prepared ? "Photo préparée sur ton téléphone" : "Préparation de la photo", state: prepared ? "done" : "cur" }] : [];
  /** @type {Step[]} */
  const steps = [
    ...prep,
    { label: READ[kind][found ? 1 : 0], state: found ? "done" : prepared ? "cur" : "todo" },
    { label: found ? (found.sessions ? `${plural(found.sessions, "séance trouvée", "séances trouvées")}` : "Aucune séance trouvée") : "Séances trouvées", state: found ? "done" : "todo" },
    { label: found ? `${found.linked} exercice${found.linked > 1 ? "s" : ""} sur ${found.items} relié${found.linked > 1 ? "s" : ""} à la bibliothèque` : "Exercices reliés à la bibliothèque", state: found ? "done" : "todo" },
  ];
  return html`<div class="scroll">
    <${TopBar} title="Lecture" back=${false} />
    <div class="page cb-reading" aria-busy=${found ? "false" : "true"}>
      <div class="cb-read-card card">
        <div class="cb-read-ico" aria-hidden="true"><${Icon} name=${kind === "image" ? "camera" : kind === "texte" ? "clipboard-list" : "file-text"} />${!found && html`<span class="cb-read-scan"></span>`}</div>
        <div class="eyebrow">${found ? "C'est lu" : "Ton copilote lit"}</div>
        <div class="h3 clamp1 cb-read-name">${name}</div>
        <ol class="live-steps cb-read-steps" aria-live="polite">
          ${steps.map((x, i) => html`<li key=${i} class=${x.state === "done" ? "done" : x.state === "cur" ? "cur" : ""}>
            <span class="mk">${x.state === "done" ? html`<${Icon} name="check" size=${14} stroke=${3} />` : i + 1}</span>
            <span>${x.label}${x.state === "cur" ? "…" : ""}</span>
          </li>`)}
        </ol>
        ${!found && html`<div class="cb-read-time small muted tnum">${clock(sec)}</div>
          <p class="small sub text-center cb-read-wait">Selon sa longueur, la lecture peut prendre jusqu'à ${MAX_WAIT}.</p>
          <div class="cb-read-acts">
            <${Button} kind="secondary" icon="sparkles" onClick=${onPeek}>Voir l'exemple en attendant<//>
          </div>
          <p class="xs muted text-center cb-read-note">La lecture continue pendant que tu regardes l'exemple.</p>
          <div class="cb-read-stop">
            <${Button} kind="ghost" size="s" icon="x" onClick=${onCancel}>Annuler<//>
          </div>`}
      </div>
      <p class="xs muted text-center">Le document passe par l'IA d'Anthropic (États-Unis), qui peut le garder jusqu'à 30 jours sans s'en servir pour apprendre.</p>
    </div>
  </div>`;
}

/**
 * Bandeau de la lecture qui continue derrière l'exemple : en cours (annulable), prête (« Voir »), ou échouée.
 * @param {{ bg: Background, onOpen: () => void, onCancel: () => void, onRetry: () => void, onClose: () => void }} props
 */
function BgBanner({ bg, onOpen, onCancel, onRetry, onClose }) {
  const sec = useElapsed(bg.startedAt);
  if (bg.status === "ready") {
    return html`<div class="cb-bg ok" role="status">
      <${Status} tone="ok" label=${READ[bg.kind][1]} />
      <span class="small grow cb-bg-name clamp1">${bg.name}</span>
      <${Button} kind="primary" size="s" icon="arrow-right" onClick=${onOpen}>Voir<//>
    </div>`;
  }
  if (bg.status === "error") {
    const err = bg.error;
    return html`<div class="cb-bg danger" role="alert">
      <${Status} tone="danger" label="Lecture interrompue" />
      <span class="small grow cb-bg-name">${err ? err.message : "La lecture n'a pas abouti."}</span>
      <div class="hstack" style="--gap:6px">
        ${bg.retry && html`<${Button} kind="secondary" size="s" icon="rotate-ccw" onClick=${onRetry}>Réessayer<//>`}
        <${Button} kind="ghost" size="s" onClick=${onClose}>Fermer<//>
      </div>
    </div>`;
  }
  return html`<div class="cb-bg" role="status">
    <span class="cb-bg-dot" aria-hidden="true"></span>
    <span class="small grow cb-bg-name"><span class="strong">${READ[bg.kind][0]} en cours</span> · <span class="tnum">${clock(sec)}</span></span>
    <${Button} kind="ghost" size="s" icon="x" onClick=${onCancel}>Annuler<//>
  </div>`;
}

