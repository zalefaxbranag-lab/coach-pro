// @ts-check
/** CSV pour Excel français : séparateur « ; », décimales à la virgule, BOM UTF-8, champs entre guillemets si besoin. */
/** @param {(string|number|null|undefined)[][]} rows */
export function toCSV(rows) {
  const cell = (/** @type {any} */ v) => {
    if (v == null) return "";
    // Un nombre reste un nombre (−3,5 et non '-3,5) : seul le texte peut porter une formule.
    if (typeof v === "number") return Number.isFinite(v) ? String(v).replace(".", ",") : "";
    let s = String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // pas de formule exécutée à l'ouverture
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "\uFEFF" + rows.map(r => r.map(cell).join(";")).join("\r\n");
}
/** Télécharge un fichier texte (feuille de partage sur iPhone si disponible). @param {string} name @param {string} text @param {string} [type] */
export async function saveText(name, text, type = "text/csv;charset=utf-8") {
  const blob = new Blob([text], { type });
  const file = typeof File === "function" ? new File([blob], name, { type }) : null;
  const nav = /** @type {any} */ (navigator);
  if (file && nav.canShare && nav.canShare({ files: [file] })) {
    try { await nav.share({ files: [file], title: name }); return "partage"; } catch (e) { if (/** @type {any} */ (e)?.name === "AbortError") return "annule"; }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  return "telecharge";
}
