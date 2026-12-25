// @ts-check
/* Les deux gestes du passage Safari → app de l'écran d'accueil (iPhone, voir transfer.js) : « Copier mon suivi », dans
   la feuille « Mets Élan sur ton écran d'accueil » ouverte dans Safari, et « Coller mon suivi », sur l'accueil de l'app de
   l'écran d'accueil quand elle est encore vide. Avec des photos ou des notes vocales, trop lourdes pour la copie : un
   fichier qui contient tout, à enregistrer dans Safari et à ouvrir dans l'app de l'icône (VE-08). */
import { html, useEffect, useRef, useState } from "../../lib/html.js";
import { Button, Notice, Field, ProgressBar, TextArea } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { logError } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { findLink } from "../../lib/link.js";
import { useNav } from "../../lib/nav.js";
import { APP_NAME } from "../../config.js";
import { deNom } from "../../engine/words.js";
import { makeTransfer, readPasted, applyTransfer, fileCounts, readFile, transferFile, transferFileName, MAX_PASTE } from "./transfer.js";
import { BackupError, yourMedia } from "./backup-file.js";
import { SaveSheet } from "./backup-ui.js";
import { storedSpaces } from "./spaces.js";

/** @typedef {import("./transfer.js").Pasted} Pasted */
const NB = "\u00a0";

/** « Tes 10 photos et ta note vocale » @param {{ photos: number, vocaux: number }} c */
const yours = c => yourMedia(c).replace(/^t/, "T");
/** @param {{ photos: number, vocaux: number }} c */
const some = c => c.photos + c.vocaux > 1;
/** Ce que la copie laisse dans Safari, et comment l'avoir ici. @param {{ photos: number, vocaux: number }} c */
const staysText = c => `${yours(c)} ${some(c) ? "restent" : "reste"} dans Safari. Pour ${some(c) ? "les avoir" : "l'avoir"} ici${NB}: dans Safari, touche «${NB}Tout enregistrer${NB}», puis ici «${NB}J'ai un fichier${NB}».`;
/** Ce que le fichier ramène, et ce qui n'y est pas. @param {import("./transfer.js").FileMedia} f @param {boolean} safari commencé dans Safari, sur ce téléphone */
const comesText = (f, safari) => [
  f.inside.photos + f.inside.vocaux ? `${yours(f.inside)} ${some(f.inside) ? "reviennent" : "revient"} avec.` : "",
  f.lack.photos + f.lack.vocaux ? `${yours(f.lack)} n'y ${some(f.lack) ? "sont" : "est"} pas${safari ? `${NB}: ${some(f.lack) ? "elles restent" : "elle reste"} dans Safari` : ""}.` : "",
].filter(Boolean).join(" ");

/**
 * Bouton « Copier mon suivi ». Le texte est préparé dès l'affichage : le toucher copie aussitôt (Safari n'autorise la
 * copie que pendant le geste). Si la copie est refusée, le texte s'affiche pour une copie à la main.
 */
export function CopySuivi() {
  const [ready, setReady] = useState(/** @type {{ text: string, files: { photos: number, vocaux: number } }|null|'error'} */ (null));
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [at] = useState(Date.now());
  const [state, setState] = useState(/** @type {'idle'|'copied'|'manual'} */ ("idle"));
  useEffect(() => {
    let alive = true;
    makeTransfer()
      .then(r => { if (alive) setReady({ text: r.text, files: r.files }); })
      .catch(e => { logError("transfert-copie", e); if (alive) setReady("error"); });
    return () => { alive = false; };
  }, []);
  const copy = () => {
    if (!ready || ready === "error") return;
    haptic("tap");
    try {
      const p = navigator.clipboard && navigator.clipboard.writeText(ready.text);
      if (!p) { setState("manual"); return; }
      p.then(() => { setState("copied"); haptic("success"); }, () => setState("manual"));
    } catch { setState("manual"); }
  };
  if (ready === "error") return html`<${Notice} tone="danger" icon="triangle-alert">Ton suivi n'a pas pu être lu sur ce téléphone. Réessaie dans un moment${NB}: rien n'est perdu.<//>`;
  const copied = state === "copied";
  const files = ready && ready.files.photos + ready.files.vocaux > 0 ? ready.files : null;
  return html`<div class="stack transfer-copy" style="--gap:8px">
    ${files && html`<p class="small sub">${`${yours(files)} ${some(files) ? "sont trop lourdes" : "est trop lourde"} pour la copie${NB}: passe par un fichier, tout y est.`}</p>
      <${Button} kind=${saved ? "secondary" : "primary"} block icon=${saved ? "check" : "download"} onClick=${() => { haptic("tap"); setSaving(true); }}>${saved ? "Fichier enregistré" : "Tout enregistrer"}<//>
      ${saved && html`<p class="small sub" role="status">${`Dans l'app de l'icône, touche «${NB}Coller mon suivi${NB}», puis «${NB}J'ai un fichier${NB}».`}</p>`}
      ${saving && html`<${SaveSheet} title="Tout ton suivi, dans un fichier" name=${transferFileName(at)} make=${(/** @type {any} */ onStep) => transferFile(at, onStep)}
        lines=${["Ton programme, tout ton historique et tes réglages."]}
        hint=${`Choisis «${NB}Enregistrer dans Fichiers${NB}»${NB}: l'app de l'icône ira l'y chercher. Il contient tout ton suivi${NB}: garde-le pour toi.`}
        onSaved=${() => setSaved(true)} onClose=${() => setSaving(false)} />`}`}
    <${Button} kind=${copied || files ? "secondary" : "primary"} size=${files ? undefined : "l"} block icon=${copied ? "check" : "copy"} loading=${ready === null} onClick=${copy}>
      ${copied ? "Suivi copié" : files ? (files.photos ? "Copier sans les photos" : "Copier sans les vocaux") : "Copier mon suivi"}<//>
    ${copied && html`<p class="small sub" role="status">C'est dans le presse-papiers. Passe aux gestes ci-dessous. Il contient tout ton suivi${NB}: ne le colle que dans ${APP_NAME}.</p>`}
    ${state === "manual" && ready && html`<${Notice} tone="warn" icon="triangle-alert">
      Safari n'a pas pu le copier. Touche le cadre, puis «${NB}Tout sélectionner${NB}» et «${NB}Copier${NB}».<//>
      <textarea class="textarea transfer-code" rows="3" readonly aria-label="Ton suivi à copier" value=${ready.text}
        onFocus=${(/** @type {any} */ e) => e.currentTarget.select()}></textarea>`}
  </div>`;
}

/** Ce que le suivi collé ramène, en une phrase. @param {import("./transfer.js").TransferWho} w */
function suiviWords(w) {
  const who = w.first ? `Le suivi ${deNom(w.first)}` : "Ton suivi";
  const days = w.days > 0 ? `${NB}: ${w.days} jour${w.days > 1 ? "s" : ""} noté${w.days > 1 ? "s" : ""}` : "";
  return `${who}${w.coach ? `, avec ${w.coach}` : ""}${days}.`;
}

/** Le presse-papiers vidé (au geste « Ouvrir mon suivi ») : le suivi complet n'y traîne pas après usage. */
function forgetClipboard() {
  try { const p = navigator.clipboard && navigator.clipboard.writeText(""); if (p) p.catch(() => { /* refusé : tant pis */ }); } catch { /* rien */ }
}

/**
 * « Coller mon suivi » : l'app de l'écran d'accueil reçoit le suivi copié dans Safari, ou le lien du coach. `saved` : sur un
 * nouveau téléphone, « J'ai une sauvegarde » : un fichier, rien à coller.
 * `stored` : les espaces déjà rangés ici (« demo », « solo ») ; ceux que le suivi contient aussi seront remplacés.
 * `first` : un texte déjà collé ailleurs, lu tout de suite.
 * @param {{ open: boolean, onClose: () => void, stored?: string[], saved?: boolean, first?: string }} p
 */
export function PasteSheet({ open, onClose, stored = [], saved = false, first = "" }) {
  const nav = useNav();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(/** @type {Pasted|null} */ (null));
  // Un fichier : ses photos, lues une par une au moment de ranger.
  const files = useRef(/** @type {import("./transfer.js").FileMedia|null} */ (null));
  const input = useRef(/** @type {HTMLInputElement|null} */ (null));
  const [step, setStep] = useState(/** @type {{ done: number, total: number }|null} */ (null));
  useEffect(() => { if (!open) { setText(""); setRes(null); setBusy(false); setStep(null); files.current = null; } else if (first) void check(first); }, [open]);
  /** @param {string} v */
  const check = async v => {
    // Le vrai lien d'un coach, ou un lien de connexion : il s'ouvre, rien à ranger.
    const real = findLink(v);
    if (real) { haptic("success"); onClose(); nav.go(real.path); return; }
    files.current = null;
    setBusy(true);
    try { setRes(await readPasted(v, location)); } catch (e) { logError("transfert-collage", e); setRes({ kind: "rien", why: `Ce texte n'a pas pu être relu. Dans Safari, touche à nouveau «${NB}Copier mon suivi${NB}».` }); }
    setBusy(false);
  };
  const paste = async () => {
    haptic("tap");
    /** @type {string} */
    let v;
    try { v = await navigator.clipboard.readText(); } catch {
      setRes({ kind: "rien", why: `Le téléphone n'a pas donné le presse-papiers. Appuie longuement dans le cadre ci-dessous, puis «${NB}Coller${NB}».` });
      return;
    }
    await check(v);
  };
  /** @param {any} e */
  const onFile = async e => {
    const el = /** @type {HTMLInputElement} */ (e.currentTarget), f = el.files && el.files[0];
    el.value = "";
    if (!f) return;
    setBusy(true);
    try { const r = await readFile(f); files.current = r.files; setRes(r.res); } catch (err) { logError("transfert-fichier", err); setRes({ kind: "rien", why: "Ce fichier n'a pas pu être relu. Réessaie." }); }
    setBusy(false);
  };
  const go = async () => {
    if (!res || res.kind === "rien") return;
    haptic("tap");
    if (res.kind === "lien") { onClose(); location.assign(res.url); return; }
    if (!files.current) forgetClipboard(); // pendant le geste : Safari refuse l'écriture ensuite
    setBusy(true);
    try {
      const path = await applyTransfer(res.transfer, files.current && files.current.lines, (done, total) => setStep({ done, total }));
      haptic("success");
      // Sans `popstate` : la feuille ouverte prendrait ce changement d'adresse pour un « retour » et resterait où elle est.
      history.replaceState(null, "", `${location.pathname}${location.search}#${path}`);
      location.reload();
    } catch (e) {
      logError("transfert-rangement", e);
      setBusy(false);
      setStep(null);
      setRes({ kind: "rien", why: e instanceof BackupError ? e.message : files.current ? `Le téléphone n'a pas pu ranger ton suivi (plus assez de place${NB}?). Rien n'a changé${NB}: libère de la place, puis choisis à nouveau ton fichier.` : `Le téléphone n'a pas pu ranger ton suivi. Réessaie${NB}: dans Safari, il est toujours là.` });
    }
  };
  const found = res && res.kind !== "rien";
  const word = saved ? "sauvegarde" : "suivi";
  const media = res && res.kind === "suivi" && res.who.media > 0 ? fileCounts(res.transfer) : null;
  const replaces = !!res && res.kind === "suivi" && stored.some(ns => !!(/** @type {any} */ (res.transfer.worlds))[ns]);
  return html`<${Sheet} open=${open} onClose=${onClose} title="Retrouver mon suivi">
    ${!found && saved && html`<p class="sub sc-sheet-lead">${`Choisis le fichier de ta sauvegarde${NB}: son nom commence par «${NB}mon-suivi-complet${NB}» ou «${NB}sauvegarde${NB}». Il est là où tu l'as rangé${NB}: Fichiers, iCloud, Drive, ou un e-mail.`}</p>
      <div class="stack" style="--gap:12px">
        ${res && res.kind === "rien" && html`<${Notice} tone="warn" icon="triangle-alert">${res.why}<//>`}
        <${Button} kind="primary" size="l" block icon="file-text" loading=${busy} onClick=${() => { haptic("tap"); input.current?.click(); }}>Choisir mon fichier<//>
      </div>`}
    ${!found && !saved && html`<p class="sub sc-sheet-lead">Dans Safari, tu as touché «${NB}Copier mon suivi${NB}»${NB}? Touche «${NB}Coller${NB}».
      Tu as seulement le lien de ton coach${NB}? Copie-le dans son message (appui long sur le lien, puis «${NB}Copier${NB}»), puis touche «${NB}Coller${NB}».</p>
      <div class="stack" style="--gap:12px">
        <${Button} kind="primary" size="l" block icon="clipboard-list" loading=${busy} onClick=${paste}>Coller<//>
        ${res && res.kind === "rien" && html`<${Notice} tone="warn" icon="triangle-alert">${res.why}<//>`}
        <${Field} label="Ou colle-le ici" hint=${`Appui long dans le cadre, puis «${NB}Coller${NB}».`}>
          <${TextArea} value=${text} onInput=${setText} rows=${3} maxLength=${MAX_PASTE} label="Ton suivi ou le lien de ton coach" />
        <//>
        ${text.trim() && html`<${Button} kind="secondary" block icon="arrow-right" disabled=${busy} onClick=${() => check(text)}>Continuer<//>`}
        <${Button} kind="ghost" block icon="file-text" disabled=${busy} onClick=${() => { haptic("tap"); input.current?.click(); }}>J'ai un fichier<//>
      </div>`}
    <input ref=${input} type="file" accept="application/json,.json" class="sr-only" tabindex="-1" aria-hidden="true" onChange=${onFile} />
    ${res && res.kind === "suivi" && html`<div class="stack" style="--gap:12px">
      <${Notice} tone="ok" icon="circle-check" title="Suivi retrouvé">${suiviWords(res.who)}<//>
      ${media && html`<p class="small sub">${files.current ? comesText(files.current, !saved) : staysText(media)}</p>`}
      ${busy && step && step.total > 0 && html`<div class="stack" style="--gap:6px" role="status"><div class="small sub">${`Photos et notes vocales${NB}: ${step.done} sur ${step.total}.`}</div><${ProgressBar} value=${step.done / step.total} label="Rangement" /></div>`}
      ${replaces && html`<${Notice} tone="warn" icon="triangle-alert">${saved ? "Elle" : "Il"} remplace le suivi déjà ouvert sur ce téléphone${NB}: ce que tu y as noté depuis n'est plus là.<//>`}
      <${Button} kind="primary" size="l" block icon="arrow-right" loading=${busy} onClick=${go}>${replaces ? `Remplacer par ${saved ? "cette" : "ce"} ${word}` : "Ouvrir mon suivi"}<//>
      <${Button} kind="ghost" block disabled=${busy} onClick=${() => setRes(null)}>Ce n'est pas le mien<//>
    </div>`}
    ${res && res.kind === "lien" && html`<div class="stack" style="--gap:12px">
      <${Notice} tone="ok" icon="circle-check" title=${res.coach ? `Le lien ${deNom(res.coach)}` : "Le lien de ton coach"}>
        Quelques questions, 2 minutes, pas plus. Tout restera dans cette app.<//>
      <${Button} kind="primary" size="l" block icon="arrow-right" onClick=${go}>Commencer<//>
      <${Button} kind="ghost" block onClick=${() => setRes(null)}>Coller autre chose<//>
    </div>`}
  <//>`;
}

/**
 * « J'ai une sauvegarde de mon suivi », là où l'élève la cherche (RE-01) : écran d'invitation, Moi. Ce que le fichier
 * remplacerait se lit à l'ouverture. `fresh` : invitation pas encore commencée, rien à perdre de ce côté.
 * @param {{ open: boolean, onClose: () => void, fresh?: boolean }} p
 */
export function SavedSheet({ open, onClose, fresh = false }) {
  const [stored, setStored] = useState(/** @type {string[]} */ ([]));
  useEffect(() => {
    if (!open) return;
    let alive = true;
    storedSpaces().then(k => { if (alive) setStored(k.filter(ns => !(fresh && ns === "demo"))); }).catch(e => logError("sauvegarde-espaces", e));
    return () => { alive = false; };
  }, [open]);
  return html`<${PasteSheet} saved=${true} open=${open} onClose=${onClose} stored=${stored} />`;
}
