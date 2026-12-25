// @ts-check
/* Photos du fil, côté coach : celle d'un élève (vignette, puis en grand d'un toucher) et celle que le coach lui envoie. */
import { html, useState, useEffect, useRef } from "../../lib/html.js";
import { putBlob, logError } from "../../lib/store.js";
import { photoRefused, shrinkPhoto, PHOTO_UNREADABLE } from "../../lib/photo.js";
import { urlFor, release } from "../../lib/audio.js";
import { haptic } from "../../lib/haptics.js";
import { Icon } from "../../ui/icons.js";
import { Button, IconButton, Input } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { useToast } from "../../ui/screen.js";
import { linked } from "../../ui/linked.js";
import { useFile } from "../shared/use-file.js";

/** @param {{ blobId?: string, alt: string, text?: string }} props  `text` : la légende */
export function Photo({ blobId, alt, text = "" }) {
  const { url, state } = useFile(blobId), [open, setOpen] = useState(false);
  if (!url) {
    return html`<span class="ca-photo ph" role="img" aria-label=${alt}><${Icon} name="image" />${state === "load" ? null
      : html`<span class="xs">${state === "late" ? "Photo pas encore arrivée" : "Photo absente de cet appareil"}</span>`}</span>`;
  }
  return html`<button type="button" class="ca-photo-btn" onClick=${() => setOpen(true)} aria-label=${`${alt} : agrandir`}><img class="ca-photo" src=${url} alt="" draggable="false" /></button>
    <${Sheet} open=${open} onClose=${() => setOpen(false)} size="full" title=${alt}>
      ${open && html`<div class="ca-photo-big"><img src=${url} alt=${text || alt} />${text && html`<p class="pre wrap-any">${linked(text)}</p>`}</div>`}
    <//>`;
}

/**
 * « Envoyer une photo » : un exercice, une posture, un plan écrit à la main. L'aperçu d'abord, un mot si on veut. Le bouton va dans la
 * barre d'écriture ; la feuille, elle, se pose en dehors (la barre est posée au bas de l'écran : dedans, la feuille s'y retrouvait écrasée).
 * @param {{ first: string, onSend: (p: { blobId: string, text: string, photo: true }) => boolean }} o @returns {{ button: any, sheet: any }}
 */
export function usePhotoPick({ first, onSend }) {
  const toast = useToast(), file = useRef(/** @type {HTMLInputElement|null} */ (null));
  const [photo, setPhoto] = useState(/** @type {{ file: File, url: string }|null} */ (null)), [said, setSaid] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => () => release(photo && photo.url), [photo]);
  /** @param {any} e */
  const onFile = e => {
    const f = /** @type {File|undefined} */ (e.currentTarget.files && e.currentTarget.files[0]);
    e.currentTarget.value = "";
    if (!f) return;
    const no = photoRefused(f);
    if (no) { toast(no, { tone: "danger" }); return; }
    setSaid(""); setPhoto({ file: f, url: urlFor(f) });
  };
  const send = async () => {
    if (!photo || busy) return;
    setBusy(true);
    try { if (onSend({ blobId: await putBlob(await shrinkPhoto(photo.file)), text: said.trim().slice(0, 1000), photo: true })) setPhoto(null); } catch (/** @type {any} */ e) {
      logError("fil:photo", e);
      toast((e && e.said) || "Photo impossible à garder sur cet appareil.", { tone: "danger" });
    }
    setBusy(false);
  };
  const button = html`<${IconButton} icon="image" kind="soft" label="Envoyer une photo" onClick=${() => { haptic("tap"); file.current?.click(); }} />
    <input ref=${file} type="file" accept="image/*" class="sr-only" tabindex="-1" aria-hidden="true" onChange=${onFile} />`;
  const sheet = html`<${Sheet} open=${!!photo} onClose=${() => setPhoto(null)} title=${`Photo pour ${first}`}
      footer=${html`<${Button} kind="secondary" onClick=${() => setPhoto(null)} disabled=${busy}>Annuler<//><${Button} kind="primary" icon="send" loading=${busy} onClick=${send}>Envoyer<//>`}>
      ${photo && html`<div class="ca-photo-big pick"><img src=${photo.url} alt="Aperçu de la photo choisie" onError=${() => { setPhoto(null); toast(PHOTO_UNREADABLE, { tone: "danger" }); }} />
        <${Input} value=${said} onInput=${setSaid} placeholder="Ajouter un mot (facultatif)" maxLength=${1000} label="Mot avec la photo" onEnter=${send} /></div>`}
    <//>`;
  return { button, sheet };
}
