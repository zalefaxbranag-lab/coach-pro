// @ts-check
/* Sauvegarder, exporter et restaurer, photos comprises (VE-08, backup-file.js) :
   - `SaveSheet` prépare le fichier, dit ce qu'il contient et son poids, puis l'enregistre d'un toucher (Safari exige le
     geste) ; ce qui n'y entre pas (trop lourd, plus sur l'appareil) est compté avant, et s'enregistre à part ;
   - `PhotosSheet` enregistre des photos sur le téléphone ;
   - `useRestore` relit une sauvegarde (d'avant ou d'aujourd'hui), dit ce qu'elle contient et ce qu'elle remplace, et remet
     les photos d'abord : si la place manque, rien n'a changé. */
import { html, useEffect, useRef, useState } from "../../lib/html.js";
import { store, logError } from "../../lib/store.js";
import { isUnavailable } from "../../lib/idb.js";
import { setBusy } from "../../lib/busy.js";
import { haptic } from "../../lib/haptics.js";
import { fmtLong } from "../../lib/dates.js";
import { plural } from "../../lib/format.js";
import { deNom } from "../../engine/words.js";
import { Button, Notice, ProgressBar } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { Sheet } from "../../ui/sheet.js";
import { useConfirm, useToast } from "../../ui/screen.js";
import { UNAVAILABLE_LEAD } from "../../ui/app-overlays.js";
import { validateSoloBackup } from "../student/settings-data.js";
import {
  BackupError, countMedia, dropFiles, isIos, keyOf, mediaOf, mediaText, noteBackup, onDevice, openBackup, photoFiles, restoreFiles,
  saveFile, savePhotos, sizeText, tidyFiles, withoutPhotos,
} from "./backup-file.js";

/** @typedef {import("./backup-file.js").Load} Load */
/** @typedef {import("./backup-file.js").Media} Media */
/** @typedef {import("../../lib/types.js").World} World */
const NB = "\u00a0";
/** @param {{ photos: number, vocaux: number }} c */
const nOf = c => c.photos + c.vocaux;
/** @param {{ photos: number, vocaux: number }} c */
const some = c => nOf(c) > 1;
/** @param {string} t */
const cap1 = t => (t ? t[0].toUpperCase() + t.slice(1) : t);

/**
 * Prépare un fichier, dit ce qu'il contient, l'enregistre.
 * @param {{ title: string, name: string, make: (onStep: (done: number, total: number) => void) => Promise<{ blob: Blob, load: Load }>,
 *   lines?: string[], hint?: string, onSaved: (how: string, load: Load) => void, onClose: () => void }} p
 *   `lines` : ce que le fichier contient en plus des photos et vocaux ; `hint` : où le ranger
 */
export function SaveSheet({ title, name, make, lines = [], hint = "", onSaved, onClose }) {
  const toast = useToast();
  const [made, setMade] = useState(/** @type {{ blob: Blob, load: Load }|null|'error'} */ (null));
  const [step, setStep] = useState({ done: 0, total: 0 });
  const [photos, setPhotos] = useState(/** @type {Media[]|null} */ (null));
  const [saving, setSaving] = useState(false);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let alive = true;
    setMade(null);
    setBusy("sauvegarde", true); // pas de mise à jour de l'app pendant ce temps
    make((done, total) => { if (alive) setStep({ done, total }); })
      .then(r => { if (alive) { setMade(r); haptic("tick"); } })
      .catch(e => { logError("sauvegarde-fichier", e); if (alive) setMade("error"); })
      .finally(() => setBusy("sauvegarde", false));
    return () => { alive = false; setBusy("sauvegarde", false); };
  }, [tries]);
  if (photos) return html`<${PhotosSheet} list=${photos} onClose=${() => setPhotos(null)} />`;
  const save = async () => {
    if (!made || made === "error" || saving) return;
    setSaving(true);
    const how = await saveFile(name, made.blob).catch(e => { logError("sauvegarde-enregistrer", e); return "refus"; });
    setSaving(false);
    if (how === "annule") return;
    if (how === "refus") { toast("L'enregistrement n'a pas pu se faire sur cet appareil.", { tone: "danger" }); return; }
    haptic("success");
    onSaved(how, made.load);
    onClose();
  };
  const load = made && made !== "error" ? made.load : null;
  return html`<${Sheet} open=${true} onClose=${onClose} title=${title}
    footer=${made === "error" ? html`<${Button} kind="secondary" onClick=${onClose}>Fermer<//><${Button} icon="rotate-ccw" onClick=${() => setTries(tries + 1)}>Réessayer<//>`
      : html`<${Button} block icon="download" loading=${!made || saving} onClick=${save}>${made ? "Enregistrer le fichier" : "Préparation…"}<//>`}>
    <div class="stack" style="--gap:14px">
      ${made === "error" && html`<${Notice} tone="danger" icon="triangle-alert">Le fichier n'a pas pu être préparé. Rien n'est perdu${NB}: tes données sont toujours sur ce téléphone.<//>`}
      ${made === null && html`<div class="stack" style="--gap:8px" role="status">
        <div class="small sub">${step.total > 1 ? `Préparation${NB}: ${step.done} sur ${step.total}. Garde l'app ouverte.` : "Préparation du fichier."}</div>
        <${ProgressBar} value=${step.total ? step.done / step.total : 0} label="Préparation du fichier" />
      </div>`}
      ${load && html`<div class="sh-inside" role="list">
        ${lines.map(l => html`<div key=${l} role="listitem"><${Icon} name="check" /><span>${l}</span></div>`)}
        ${nOf(load.kept) > 0 && html`<div key="medias" role="listitem"><${Icon} name="check" /><span>${`${cap1(mediaText(load.kept))}, dans le fichier.`}</span></div>`}
        <div key="poids" role="listitem"><${Icon} name="file-text" /><span class="tnum">${`${sizeText(/** @type {{ blob: Blob }} */ (made).blob.size)} en tout.`}</span></div>
      </div>`}
      ${load && nOf(load.left) > 0 && html`<${Notice} tone="warn" icon="image" title=${`${cap1(mediaText(load.left))} n'y ${some(load.left) ? "sont" : "est"} pas`}
        action=${load.left.photos > 0 ? html`<${Button} kind="secondary" size="s" icon="image" onClick=${() => setPhotos(load.leftList.filter(m => m.what === "photo"))}>${load.left.photos > 1 ? "Enregistrer ces photos à part" : "Enregistrer cette photo à part"}<//>` : null}>
        C'est trop lourd pour un seul fichier${NB}: les photos les plus récentes sont dedans.<//>`}
      ${load && nOf(load.lost) > 0 && html`<p class="small muted sa-p">${`${cap1(mediaText(load.lost))} ${some(load.lost) ? "ne sont" : "n'est"} plus sur ce téléphone${NB}: le fichier ne ${some(load.lost) ? "les" : "la"} contient pas.`}</p>`}
      ${load && hint && html`<p class="small sub sa-p">${hint}</p>`}
    </div>
  <//>`;
}

/** Photos enregistrées par lots : la feuille de partage de l'iPhone en prend beaucoup, pas des centaines. */
const BATCH = 30;
/**
 * Enregistrer des photos sur le téléphone : dans Photos sur iPhone (« Enregistrer 12 images »), sinon un fichier chacune.
 * @param {{ list: Media[], onClose: () => void }} p
 */
export function PhotosSheet({ list, onClose }) {
  const toast = useToast();
  const [files, setFiles] = useState(/** @type {File[]|null} */ (null));
  const [from, setFrom] = useState(0);
  const [busy, setBusyNow] = useState(false);
  useEffect(() => {
    let alive = true;
    photoFiles(list).then(f => { if (alive) setFiles(f); }, e => { logError("photos-fichiers", e); if (alive) setFiles([]); });
    return () => { alive = false; };
  }, []);
  const total = files ? files.length : 0, part = files ? files.slice(from, from + BATCH) : [], left = total - from - part.length;
  const save = async () => {
    if (!part.length || busy) return;
    setBusyNow(true);
    const how = await savePhotos(part).catch(e => { logError("photos-enregistrer", e); return "refus"; });
    setBusyNow(false);
    if (how === "annule") return;
    if (how === "refus") { toast("Les photos n'ont pas pu être enregistrées sur cet appareil.", { tone: "danger" }); return; }
    haptic("success");
    toast(`${plural(part.length, "photo enregistrée", "photos enregistrées")}.`, { tone: "ok", icon: "image" });
    if (left > 0) setFrom(from + part.length); else onClose();
  };
  const word = part.length === 1 ? "la photo" : from || left > 0 ? `${part.length} photos` : `mes ${part.length} photos`;
  return html`<${Sheet} open=${true} onClose=${onClose} title="Enregistrer mes photos"
    footer=${files && !total ? html`<${Button} block kind="secondary" onClick=${onClose}>Fermer<//>`
      : html`<${Button} block icon="download" loading=${!files || busy} onClick=${save}>${files ? `Enregistrer ${word}` : "Préparation…"}<//>`}>
    <div class="stack" style="--gap:12px">
      ${files && !total ? html`<${Notice} tone="info" icon="image">Aucune photo sur ce téléphone.<//>`
        : html`<p class="sub sa-p">${isIos()
          ? `Dans la feuille qui s'ouvre, choisis «${NB}Enregistrer ${part.length > 1 ? `${part.length} images` : "l'image"}${NB}»${NB}: tu ${part.length > 1 ? "les retrouves" : "la retrouves"} dans l'app Photos.`
          : `${part.length > 1 ? "Elles vont" : "Elle va"} dans tes téléchargements${part.length > 1 ? ", un fichier par photo" : ""}.`}</p>`}
      ${files && list.length > total && total > 0 && html`<p class="small muted sa-p">${`${plural(list.length - total, "autre photo n'est", "autres photos ne sont")} plus sur ce téléphone.`}</p>`}
      ${(from > 0 || left > 0) && html`<p class="small muted sa-p">${`${from ? `${plural(from, "photo déjà enregistrée", "photos déjà enregistrées")}` : `${total} photos en tout`}${left > 0 ? `, puis ${plural(left, "autre", "autres")}` : ""}.`}</p>`}
    </div>
  <//>`;
}

/**
 * Ce que `useRestore` doit savoir d'une sorte de sauvegarde. `check` la relit (rien d'autre n'est gardé), `say` la décrit
 * (« Sauvegarde de Nadia du lundi 21 décembre : 42 journées notées »), `tail` dit ce qu'elle remplace.
 * @typedef {{ check: (raw: any) => any, say: (r: any) => string, tail: string, maxPlain?: number, note?: boolean }} BackupKind
 */
/** Une sauvegarde du mode solo, ou le suivi complet (« Tout enregistrer », pour l'app de l'icône) qui en contient un. @type {BackupKind} */
const SOLO = {
  check: raw => (!raw || raw.format !== "elan1-transfert" || !raw.worlds ? validateSoloBackup(raw)
    : raw.worlds.solo ? validateSoloBackup({ format: "elan1-solo", exporteLe: raw.at, world: raw.worlds.solo })
    : { ok: false, why: `Ce fichier est ton suivi avec ton coach. Ouvre-le depuis l'accueil de l'app${NB}: «${NB}J'ai un coach${NB}», puis «${NB}J'ai une sauvegarde${NB}».` }),
  say: r => `Sauvegarde ${deNom(r.firstName)}${r.savedAt ? ` du ${fmtLong(r.savedAt)}` : ""}${NB}: ${plural(r.days, "journée notée", "journées notées")}, ${plural(r.sessions, "séance faite", "séances faites")}`,
  tail: "Elle remplace tout ce qui est sur ce téléphone.",
  note: true,
};

/**
 * Restaurer une sauvegarde : `pick()` ouvre le choix du fichier ; `view` est à poser dans l'écran (le champ caché et la
 * feuille d'avancement). `onDone` : tout est en place. Par défaut, celle du mode solo.
 * @param {{ onDone?: () => void, fresh?: boolean, kind?: BackupKind }} [o]  `fresh` : rien ici à remplacer (premier démarrage)
 */
export function useRestore({ onDone, fresh = false, kind = SOLO } = {}) {
  const toast = useToast();
  const confirm = useConfirm();
  const input = useRef(/** @type {HTMLInputElement|null} */ (null));
  const [work, setWork] = useState(/** @type {{ done: number, total: number }|null} */ (null));
  const busy = useRef(false);
  /** @param {File} f */
  const run = async f => {
    setWork({ done: 0, total: 0 });
    const b = await openBackup(f, kind.maxPlain);
    const r = kind.check(b.raw);
    if ("why" in r) throw new BackupError(r.why);
    /** @type {World} */
    const world = r.world;
    // Ce que le fichier apporte, et ce qui manquera (une sauvegarde d'avant n'a aucune photo) ; celles encore sur ce
    // téléphone restent.
    const wanted = mediaOf(world), here = await onDevice(wanted);
    const keys = new Set(b.files && b.raw.medias && Array.isArray(b.raw.medias.cles) ? b.raw.medias.cles : []);
    const inside = countMedia(wanted.filter(m => keys.has(keyOf(m)))), lack = countMedia(wanted.filter(m => !keys.has(keyOf(m)) && !here.has(keyOf(m))));
    // Et ce qui partira d'ici : les photos que cette sauvegarde ne connaît pas (prises depuis).
    const cited = new Set(wanted.map(keyOf)), gone = countMedia(fresh || !store.has() ? [] : mediaOf(store.get()).filter(m => !cited.has(keyOf(m))));
    setWork(null);
    const ok = await confirm({
      title: "Restaurer cette sauvegarde ?",
      text: [`${kind.say(r)}${nOf(inside) ? `, ${mediaText(inside)}` : ""}.`,
        nOf(lack) ? `${cap1(mediaText(lack))} n'y ${some(lack) ? "sont" : "est"} pas${NB}: ${some(lack) ? "elles ne reviendront pas" : "elle ne reviendra pas"}.` : "",
        fresh ? "" : kind.tail,
        nOf(gone) ? `${cap1(mediaText(gone))} de ce téléphone n'y ${some(gone) ? "sont pas et seront effacées" : "est pas et sera effacée"}.` : ""].filter(Boolean).join(" "),
      confirmLabel: "Restaurer", cancelLabel: "Annuler", danger: !fresh,
    });
    if (!ok) return;
    setWork({ done: 0, total: wanted.length });
    // Les photos d'abord : si la place manque, cet appareil garde exactement ce qu'il avait.
    const { written, absent, cut } = await restoreFiles(b.files, wanted, (done, total) => setWork({ done, total }));
    const back = countMedia(wanted.filter(m => !absent.includes(m)));
    if (cut && absent.length) {
      setWork(null);
      const go = await confirm({
        title: "Ce fichier est incomplet",
        text: `Il a été coupé en route${NB}: ${mediaText(countMedia(absent))} ne s'y ${absent.length > 1 ? "lisent" : "lit"} plus. Le reste est bon${NB}: ${kind.say(r).replace(/^[^:]*:\s*/, "")}${nOf(back) ? `, ${mediaText(back)}` : ""}. Si tu as une autre copie de ta sauvegarde, prends-la plutôt.`,
        confirmLabel: "Restaurer ce qui reste", cancelLabel: "Annuler", danger: !fresh,
      });
      if (!go) { await dropFiles(written); return; }
    }
    // Une photo qui n'est nulle part ne laisse pas de case vide.
    const clean = withoutPhotos(world, absent);
    try { await store.init(clean); } catch (e) { await dropFiles(written); throw e; }
    await tidyFiles(clean.ns, mediaOf(clean)).catch(e => logError("restaurer-menage", e));
    if (kind.note) noteBackup(r.savedMs ? { at: r.savedMs, ...inside, left: 0, all: nOf(inside) } : null);
    haptic("success");
    toast(`Sauvegarde restaurée${nOf(back) ? `, ${mediaText(back)} ${some(back) ? "comprises" : "comprise"}` : ""}.`, { tone: "ok" });
    if (onDone) onDone();
  };
  /** @param {any} e */
  const onFile = async e => {
    const el = /** @type {HTMLInputElement} */ (e.currentTarget), f = el.files && el.files[0];
    el.value = "";
    if (!f || busy.current) return;
    busy.current = true;
    setBusy("restauration", true);
    try { await run(f); } catch (err) {
      if (err instanceof BackupError) toast(err.message, { tone: "danger", duration: 8000 });
      // Stockage refusé (navigation privée…) : réessayer n'y changerait rien ; même phrase que le reste de l'app.
      else if (isUnavailable(err)) toast(`${UNAVAILABLE_LEAD} : ta sauvegarde ne peut pas y être restaurée.`, { tone: "danger", duration: 9000 });
      else {
        logError("restaurer", err);
        toast(/** @type {any} */ (err)?.name === "QuotaExceededError" ? `Il n'y a plus assez de place sur ce téléphone. Rien n'a changé${NB}: libère de la place, puis réessaie.`
          : `La sauvegarde n'a pas pu être restaurée. Rien n'a changé${NB}: réessaie.`, { tone: "danger", duration: 8000 });
      }
    } finally { busy.current = false; setBusy("restauration", false); setWork(null); }
  };
  const view = html`<input ref=${input} type="file" accept="application/json,.json" class="sr-only" tabindex="-1" aria-hidden="true" onChange=${onFile} />
    ${work && html`<${Sheet} open=${true} onClose=${() => {}} dismissable=${false} title="Restauration en cours">
      <div class="stack" style="--gap:8px" role="status">
        <div class="small sub">${work.total > 1 ? `Photos et notes vocales${NB}: ${work.done} sur ${work.total}. Garde l'app ouverte.` : "Lecture de ta sauvegarde. Garde l'app ouverte."}</div>
        <${ProgressBar} value=${work.total ? work.done / work.total : 0} label="Restauration" />
      </div>
    <//>`}`;
  return { pick: () => { if (!busy.current) input.current?.click(); }, view, busy: !!work };
}
