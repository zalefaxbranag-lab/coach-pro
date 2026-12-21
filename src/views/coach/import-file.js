// @ts-check
/**
 * Lecture des fichiers à importer, dans le navigateur : base64 sans préfixe `data:` (contrat de `callAI('import')`),
 * photo réduite à ~2000 px en JPEG (canvas) pour rester sous 5 Mo et garder un texte lisible.
 */

import { AI_LIMITS } from "../../ai/relay.js";

/** Tailles maximales acceptées par le relais (après décodage). */
export const MAX_PDF = AI_LIMITS.pdfBytes;
export const MAX_IMAGE = AI_LIMITS.imageBytes;
export const MAX_TEXT = AI_LIMITS.importText;
/** Photo d'origine acceptée avant réduction (au-delà, le décodage risque de saturer la mémoire d'un téléphone). */
export const MAX_PHOTO_IN = 40 * 1024 * 1024;
/** Message quand une photo ne se décode pas (HEIC non pris en charge par le navigateur, fichier abîmé…). */
export const PHOTO_UNREADABLE = "Cette photo n'a pas pu être lue : prends une capture d'écran du PDF ou exporte-la en JPEG.";

/**
 * Contenu d'un fichier en base64, sans le préfixe « data:…;base64, ».
 * @param {Blob} blob @returns {Promise<string>}
 */
export function toBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onerror = () => reject(r.error || new Error("lecture"));
    r.onload = () => {
      const s = typeof r.result === "string" ? r.result : "";
      const i = s.indexOf(",");
      resolve(i >= 0 ? s.slice(i + 1) : "");
    };
    r.readAsDataURL(blob);
  });
}

/** Taille réelle des données d'un base64. @param {string} b64 */
export const base64Bytes = b64 => Math.floor((b64.length * 3) / 4) - (b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0);

/**
 * Image décodée (orientation de l'appareil respectée quand c'est possible).
 * @param {Blob} file @returns {Promise<{ w: number, h: number, draw: (ctx: CanvasRenderingContext2D, W: number, H: number) => void, done: () => void }>}
 */
async function decode(file) {
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(file, /** @type {any} */ ({ imageOrientation: "from-image" }));
      return { w: bmp.width, h: bmp.height, draw: (ctx, W, H) => ctx.drawImage(bmp, 0, 0, W, H), done: () => { try { bmp.close(); } catch { /* rien */ } } };
    } catch { /* repli ci-dessous */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return { w: img.naturalWidth, h: img.naturalHeight, draw: (ctx, W, H) => ctx.drawImage(img, 0, 0, W, H), done: () => URL.revokeObjectURL(url) };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

/**
 * Toute photo choisie (JPEG, PNG, HEIC d'iPhone…) → JPEG d'au plus `maxPx` sur le grand côté, qualité 0,85, fond blanc,
 * sous 5 Mo (le relais refuse le HEIC). Décodage par `createImageBitmap`, sinon `<img>` + canvas ; échec → exception.
 * @param {Blob} file @param {number} [maxPx]
 * @returns {Promise<{ data: string, mediaType: 'image/jpeg', bytes: number }>}
 */
export async function photoToJpeg(file, maxPx = 2000) {
  const img = await decode(file);
  try {
    if (!img.w || !img.h) throw new Error("image vide");
    for (const [side, quality] of /** @type {[number, number][]} */ ([[maxPx, 0.85], [1600, 0.78], [1200, 0.7]])) {
      const scale = Math.min(1, side / Math.max(img.w, img.h));
      const W = Math.max(1, Math.round(img.w * scale)), H = Math.max(1, Math.round(img.h * scale));
      const canvas = document.createElement("canvas");
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("canvas");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, W, H);
      img.draw(ctx, W, H);
      const blob = await new Promise(res => canvas.toBlob(b => res(b), "image/jpeg", quality));
      if (!blob) throw new Error("jpeg");
      const data = await toBase64(/** @type {Blob} */ (blob));
      const bytes = base64Bytes(data);
      if (bytes <= MAX_IMAGE) return { data, mediaType: "image/jpeg", bytes };
    }
    throw new Error("trop lourde");
  } finally {
    img.done();
  }
}

/** Le fichier ressemble-t-il à un PDF ? @param {File} f */
export const isPdf = f => f.type === "application/pdf" || /\.pdf$/i.test(f.name || "");
/** Le fichier ressemble-t-il à une image ? @param {File} f */
export const isImage = f => /^image\//.test(f.type || "") || /\.(jpe?g|png|gif|webp|heic|heif)$/i.test(f.name || "");

/** Fichier texte lisible tel quel (CSV, TSV, TXT…) : il se lit comme un texte collé. @param {File} f */
export const isTextFile = f => /^text\/(?:plain|csv|tab-separated-values|markdown)$/i.test(f.type || "") || /\.(csv|tsv|txt|text|md)$/i.test(f.name || "");
/** Fichier de bureautique que l'app ne lit pas encore (Excel, Numbers, Word, Pages…). @param {File} f */
export const isOfficeFile = f => /\.(xlsx?|xlsm|ods|numbers|docx?|odt|pages|rtf|pptx?|key)$/i.test(f.name || "")
  || /(?:spreadsheet|ms-excel|msword|wordprocessing|opendocument|apple\.(?:numbers|pages))/i.test(f.type || "");
/** Tableur plutôt que document texte (pour le message). @param {File} f */
export const isSheetFile = f => /\.(xlsx?|xlsm|ods|numbers)$/i.test(f.name || "") || /(?:spreadsheet|ms-excel|apple\.numbers)/i.test(f.type || "");

/**
 * Ce qu'est un fichier choisi ou glissé (CP-09) : PDF, image, texte (lu comme un texte collé), bureautique (pas encore
 * lu : on explique comment faire), autre.
 * @param {File} f @returns {'pdf'|'image'|'texte'|'office'|'autre'}
 */
export function fileKind(f) {
  if (isPdf(f)) return "pdf";
  if (isImage(f)) return "image";
  if (isTextFile(f)) return "texte";
  if (isOfficeFile(f)) return "office";
  return "autre";
}

/** « Texte collé » entre guillemets insécables. */
const PASTE = "\u00ab\u00a0Texte collé\u00a0\u00bb";
/** Message pour un fichier de bureautique : comment l'importer quand même. @param {File} f */
export const officeMessage = f => (isSheetFile(f)
  ? `Les fichiers Excel et Numbers ne sont pas encore lus. Sélectionne les cellules, copie-les et colle-les dans ${PASTE}, ou exporte le fichier en PDF.`
  : `Les fichiers Word et Pages ne sont pas encore lus. Copie le texte et colle-le dans ${PASTE}, ou exporte le fichier en PDF.`);

/** « 2,4 Mo », « 830 ko ». @param {number} bytes */
export function fmtBytes(bytes) {
  if (bytes >= 1024 * 1024) return `${String(Math.round((bytes / (1024 * 1024)) * 10) / 10).replace(".", ",")} Mo`;
  return `${Math.max(1, Math.round(bytes / 1024))} ko`;
}
