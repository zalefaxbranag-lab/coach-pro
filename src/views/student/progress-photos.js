// @ts-check
/* Photos de progrès (privées) : prise ou choix d'une photo (face, profil, dos), galerie par date, comparaison
   avant / après au curseur. Images dans le stockage de l'appareil (IndexedDB) ; le coach ne les voit que si
   l'élève l'a accepté (consentement « photos »). */
import { html, useState, useEffect, useRef } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { store, setDay, putBlob, getBlob } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { urlFor, release } from "../../lib/audio.js";
import { uid } from "../../lib/ids.js";
import { fmtShort, fmtDM } from "../../lib/dates.js";
import { plural } from "../../lib/format.js";
import * as E from "../../engine/index.js";
import { Button, Card, Chip, Empty } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { Sheet } from "../../ui/sheet.js";
import { useToast, useConfirm } from "../../ui/screen.js";
import { coachUnreached } from "./coach-reach.js";

/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {{ id: string, blobId?: string, at: number, pose: 'face'|'profil'|'dos', date: string }} Photo */

const POSES = /** @type {const} */ ([
  { id: "face", label: "Face" },
  { id: "profil", label: "Profil" },
  { id: "dos", label: "Dos" },
]);
/** @param {string} p */
const poseLabel = p => (POSES.find(x => x.id === p) || POSES[0]).label;

/** Toutes les photos de l'élève, de la plus récente à la plus ancienne. @param {World} w @param {string} clientId @returns {Photo[]} */
export function photosOf(w, clientId) {
  const days = E.daysOf(w, clientId) || {};
  /** @type {Photo[]} */
  const out = [];
  for (const [date, d] of Object.entries(days)) {
    for (const p of (d && Array.isArray(d.photos) ? d.photos : [])) {
      if (p && typeof p.id === "string" && typeof p.at === "number") out.push({ ...p, pose: p.pose || "face", date });
    }
  }
  return out.sort((a, b) => b.at - a.at);
}

/** URL d'un blob de l'appareil, libérée au démontage. @param {string|undefined} blobId */
function useBlobUrl(blobId) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    let live = true, made = "";
    setUrl("");
    if (!blobId) return undefined;
    getBlob(blobId).then(b => {
      if (!live) return;
      if (b instanceof Blob && b.size > 0) { made = urlFor(b); setUrl(made); }
    }).catch(() => { /* image absente de cet appareil */ });
    return () => { live = false; if (made) release(made); };
  }, [blobId]);
  return url;
}

/**
 * Réduit une photo (bord long 1600 px, JPEG) pour ménager le stockage. Repli : le fichier tel quel.
 * @param {File} file @returns {Promise<Blob>}
 */
async function shrink(file) {
  try {
    if (typeof createImageBitmap !== "function") return file;
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    if (k >= 1 && file.size < 1_500_000) { bmp.close?.(); return file; }
    const cw = Math.round(bmp.width * k), ch = Math.round(bmp.height * k);
    const canvas = document.createElement("canvas");
    canvas.width = cw; canvas.height = ch;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bmp, 0, 0, cw, ch);
    bmp.close?.();
    const out = await new Promise(res => canvas.toBlob(b => res(b), "image/jpeg", 0.86));
    return out instanceof Blob && out.size > 0 ? out : file;
  } catch { return file; }
}

/**
 * Section « Photos » de l'écran Progrès.
 * @param {{ base: string, me: Client, w: World, mode: 'demo'|'solo' }} p
 */
export function PhotosSection({ base, me, w, mode }) {
  const nav = useNav();
  const toast = useToast();
  const confirm = useConfirm();
  const input = useRef(/** @type {HTMLInputElement|null} */ (null));
  const [pose, setPose] = useState(/** @type {'face'|'profil'|'dos'} */ ("face"));
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(/** @type {Photo|null} */ (null));
  const all = photosOf(w, me.id);
  const coach = mode === "demo" ? w.coach : null;
  const shared = !!coach && !!(me.consent && me.consent.photos);
  // Téléphone d'un élève invité (EQ-15) : même partagées, les photos ne partent pas d'ici.
  const unreached = shared && coachUnreached(w);
  const samePose = all.filter(p => p.pose === pose && p.blobId);
  const canCompare = samePose.length >= 2;

  /** @param {Event} e */
  const onFile = async e => {
    const el = /** @type {HTMLInputElement} */ (e.currentTarget);
    const file = el.files && el.files[0];
    el.value = "";
    if (!file) return;
    if (!/^image\//.test(file.type || "image/")) { toast("Ce fichier n'est pas une image.", { tone: "danger" }); return; }
    setBusy(true);
    try {
      const blob = await shrink(file);
      const blobId = await putBlob(blob);
      const at = Date.now();
      const id = uid("ph");
      const p = pose;
      const date = E.todayOf(me, at);
      const token = store.update("Photo ajoutée", x => setDay(x, me.id, date, d => ({ ...d, photos: [...(Array.isArray(d.photos) ? d.photos : []), { id, blobId, at, pose: p }] })));
      if (!token) { toast("Photo non enregistrée.", { tone: "danger" }); return; }
      haptic("ok");
      toast(`Photo de ${poseLabel(p).toLowerCase()} ajoutée.`, { icon: "camera", undo: () => store.revert(token) });
    } catch {
      toast("Impossible d'enregistrer la photo sur cet appareil.", { tone: "danger" });
    } finally { setBusy(false); }
  };

  /** @param {Photo} ph */
  const remove = async ph => {
    const ok = await confirm({ title: "Supprimer cette photo ?", text: "Elle disparaît de ta galerie.", confirmLabel: "Supprimer", danger: true });
    if (!ok) return;
    const token = store.update("Photo supprimée", x => setDay(x, me.id, ph.date, d => ({ ...d, photos: (Array.isArray(d.photos) ? d.photos : []).filter(q => q.id !== ph.id) })));
    if (!token) return;
    setOpen(null);
    toast("Photo supprimée.", { icon: "trash-2", undo: () => store.revert(token) });
  };

  return html`<section class="section" aria-labelledby="sa-ph-h" data-part="photos">
    <div class="section-head"><h2 class="h3" id="sa-ph-h">Photos</h2>
      <span class="sa-privacy small"><${Icon} name=${unreached ? "smartphone" : shared ? "eye" : "lock"} size=${15} />${unreached ? "Restent sur ce téléphone" : shared ? `Visible par ${coach ? coach.firstName : ""}` : "Visible seulement par toi"}</span></div>
    <${Card}>
      <div class="stack" style="--gap:14px">
        <div class="sa-ph-add">
          <div class="chips" role="group" aria-label="Pose">
            ${POSES.map(p => html`<${Chip} key=${p.id} pressed=${pose === p.id} onClick=${() => setPose(p.id)}>${p.label}<//>`)}
          </div>
          <input ref=${input} type="file" accept="image/*" capture="environment" class="sr-only" tabindex="-1" aria-hidden="true" onChange=${onFile} />
          <${Button} icon="camera" loading=${busy} onClick=${() => input.current && input.current.click()}>Ajouter une photo<//>
        </div>
        ${canCompare && html`<${Compare} before=${samePose[samePose.length - 1]} after=${samePose[0]} />`}
        ${all.length
          ? html`<div class="sa-ph-grid" role="list" aria-label=${plural(all.length, "photo")}>
              ${all.slice(0, 12).map(ph => html`<div role="listitem" key=${ph.id}><${Thumb} ph=${ph} onOpen=${() => setOpen(ph)} /></div>`)}
            </div>`
          : html`<${Empty} icon="camera" title="Pas encore de photo" text="Même pose, même lumière, toutes les deux ou trois semaines : la comparaison parle d'elle-même." />`}
        ${coach
          ? html`<div class="sa-ph-foot">
              <span class="xs muted grow">${unreached ? `${coach.firstName} ne reçoit pas tes photos d'ici (démo).` : shared ? `${coach.firstName} peut voir tes photos.` : `${coach.firstName} ne voit pas tes photos.`}</span>
              <${Button} kind="ghost" size="s" onClick=${() => nav.go(`${base}/confidentialite`)}>Changer<//>
            </div>`
          : html`<p class="xs muted sa-p">Personne d'autre que toi ne voit tes photos.</p>`}
      </div>
    <//>
    ${open && html`<${PhotoView} ph=${open} onClose=${() => setOpen(null)} onDelete=${() => remove(open)} />`}
  </section>`;
}

/** Vignette. @param {{ ph: Photo, onOpen: () => void }} p */
function Thumb({ ph, onOpen }) {
  const url = useBlobUrl(ph.blobId);
  return html`<button type="button" class="sa-ph-thumb" onClick=${onOpen} aria-label=${`Photo de ${poseLabel(ph.pose).toLowerCase()}, ${fmtShort(ph.date)}`}>
    ${url ? html`<img src=${url} alt="" decoding="async" />` : html`<span class="sa-ph-missing" aria-hidden="true"><${Icon} name="image" /></span>`}
    <span class="sa-ph-cap">${poseLabel(ph.pose)} · ${fmtDM(ph.date)}</span>
  </button>`;
}

/** Photo en grand, avec suppression. @param {{ ph: Photo, onClose: () => void, onDelete: () => void }} p */
function PhotoView({ ph, onClose, onDelete }) {
  const url = useBlobUrl(ph.blobId);
  return html`<${Sheet} open=${true} onClose=${onClose} title=${`${poseLabel(ph.pose)} · ${fmtShort(ph.date)}`} size="full"
      footer=${html`<${Button} kind="danger-soft" icon="trash-2" onClick=${onDelete}>Supprimer<//><${Button} kind="secondary" onClick=${onClose}>Fermer<//>`}>
    <div class="sa-ph-view">${url ? html`<img src=${url} alt=${`Photo de ${poseLabel(ph.pose).toLowerCase()}, ${fmtShort(ph.date)}`} />`
      : html`<${Empty} icon="image" title="Image introuvable" text="Elle n'est pas sur cet appareil." />`}</div>
  <//>`;
}

/** Avant / après au curseur. @param {{ before: Photo, after: Photo }} p */
function Compare({ before, after }) {
  const a = useBlobUrl(before.blobId), b = useBlobUrl(after.blobId);
  const [pos, setPos] = useState(50);
  if (!a || !b) return null;
  return html`<figure class="sa-cmp">
    <div class="sa-cmp-box" style=${`--pos:${pos}%`}>
      <img src=${b} alt="" class="sa-cmp-after" />
      <div class="sa-cmp-before"><img src=${a} alt="" /></div>
      <span class="sa-cmp-line" aria-hidden="true"></span>
      <span class="sa-cmp-tag l">Avant · ${fmtDM(before.date)}</span>
      <span class="sa-cmp-tag r">Après · ${fmtDM(after.date)}</span>
    </div>
    <input type="range" class="sa-cmp-range" min="0" max="100" step="1" value=${pos}
      aria-label=${`Comparer avant (${fmtShort(before.date)}) et après (${fmtShort(after.date)})`}
      onInput=${(/** @type {any} */ e) => setPos(Number(e.currentTarget.value))} />
    <figcaption class="xs muted">Fais glisser pour comparer : ${poseLabel(before.pose).toLowerCase()}, ${E.endDot(`${fmtShort(before.date)} et ${fmtShort(after.date)}`)}</figcaption>
  </figure>`;
}
