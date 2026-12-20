// @ts-check
/* QR code en SVG (un seul chemin), dessiné par Preact : aucune chaîne HTML. Bibliothèque : vendor/qrcode.mjs (MIT). */
import { html, useMemo } from "../lib/html.js";
import qrcode from "../../vendor/qrcode.mjs";

/** @param {{ text: string, size?: number, label?: string, level?: 'L'|'M'|'Q'|'H' }} props */
export function QrCode({ text, size = 200, label = "Code QR", level = "M" }) {
  const model = useMemo(() => {
    try {
      const q = qrcode(0, level);
      q.addData(text);
      q.make();
      const n = q.getModuleCount();
      let d = "";
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
      return { n: n + 8, d };
    } catch { return null; }
  }, [text, level]);
  if (!model) return html`<div class="notice warn" role="img" aria-label=${label}>Lien trop long pour un code QR.</div>`;
  return html`<svg width=${size} height=${size} viewBox=${`0 0 ${model.n} ${model.n}`} role="img" aria-label=${label} shape-rendering="crispEdges" style="background:#fff;border-radius:12px">
    <path d=${model.d} fill="#0E1117" />
  </svg>`;
}
