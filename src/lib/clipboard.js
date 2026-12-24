// @ts-check
/** Copie un texte, pendant un geste (Safari refuse sinon). @param {string} text @returns {Promise<boolean>} false : à copier à la main */
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* vieux navigateur, ou navigateur caché dans une app */ }
  try {
    const el = document.createElement("textarea");
    el.value = text; el.readOnly = true;
    el.style.cssText = "position:absolute;left:-9999px;top:0;font-size:16px";
    document.body.append(el);
    el.select(); el.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    el.remove();
    return ok;
  } catch { return false; }
}
