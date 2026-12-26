// @ts-check
import { logError } from "./store.js";

/**
 * Image décodée, dans le bon sens : prise téléphone debout, une photo est rangée couchée, avec la consigne de la tourner. Un Safari
 * qui ignore cette consigne refuse aussi l'option : `<img>`, le second moyen, la suit partout. Illisible : exception.
 * @param {Blob} file @returns {Promise<{ w: number, h: number, draw: (ctx: CanvasRenderingContext2D, W: number, H: number) => void, done: () => void }>}
 */
export async function decode(file) {
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(file, /** @type {any} */ ({ imageOrientation: "from-image" }));
      return { w: bmp.width, h: bmp.height, draw: (ctx, W, H) => ctx.drawImage(bmp, 0, 0, W, H), done: () => { try { bmp.close(); } catch { /* rien */ } } };
    } catch { /* le second moyen */ }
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
/** Une photo que cet appareil ne sait pas ouvrir (celle d'un iPhone, sur un PC) : elle ne part pas, en face l'image serait cassée. */
export const PHOTO_UNREADABLE = "Cette photo ne s'ouvre pas ici. Choisis-en une autre, ou fais-en une capture d'écran.";
/**
 * Une photo prête à garder et à envoyer : 1 600 px au plus, en JPEG, sur fond blanc (un schéma transparent ne part pas en noir). Une
 * photo d'appareil est toujours refaite, même petite : le lieu où elle a été prise n'en fait plus partie, et celle d'un iPhone (HEIC)
 * s'ouvre aussi sur un Android. Une petite capture ou un petit dessin ne change pas. Illisible ici : exception, `said` le dit.
 * @param {File|Blob} file @param {number} [max] @param {number} [quality] @returns {Promise<Blob>}
 */
export async function shrinkPhoto(file, max = 1600, quality = 0.85) {
  if (typeof document === "undefined") return file;
  const img = await decode(file).catch(e => { logError("photo", e); throw Object.assign(new Error("photo illisible"), { said: PHOTO_UNREADABLE }); });
  try {
    const scale = Math.min(1, max / Math.max(img.w, img.h));
    if (scale >= 1 && file.size < 1_500_000 && /^image\/(?:png|webp|gif)$/.test(file.type)) return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.w * scale)); canvas.height = Math.max(1, Math.round(img.h * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
    img.draw(ctx, canvas.width, canvas.height);
    const out = await new Promise(resolve => { canvas.toBlob(b => resolve(b), "image/jpeg", quality); });
    return out instanceof Blob && out.size > 0 ? out : file;
  } catch (e) {
    logError("photo", e);
    return file;
  } finally { img.done(); }
}
/** Ce que l'app dit d'un fichier qu'elle ne prend pas ; "" si la photo convient. @param {File} f */
export const photoRefused = f => (!/^image\//.test(f.type) ? "Choisis une image (photo ou capture)." : f.size > 30 * 1024 * 1024 ? "Image trop lourde (30 Mo au plus)." : "");
