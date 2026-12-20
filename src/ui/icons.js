// @ts-check
/* Icônes Lucide (ISC) rendues en SVG Preact, sans innerHTML. Noms disponibles : clés de ICONS (icon-data.js). */
import { h } from "../lib/html.js";
import { ICONS } from "./icon-data.js";

/** Le nom existe-t-il ? @param {string} name */
export const hasIcon = name => Object.prototype.hasOwnProperty.call(ICONS, name);

/**
 * @param {{ name: string, size?: number, stroke?: number, class?: string, title?: string, style?: any }} props
 * Décorative par défaut (aria-hidden). Avec `title`, elle est annoncée (role="img").
 */
export function Icon({ name, size = 20, stroke = 2, class: cls, title, style }) {
  const parts = ICONS[hasIcon(name) ? name : "circle-help"];
  return h(
    "svg",
    {
      xmlns: "http://www.w3.org/2000/svg", width: size, height: size, viewBox: "0 0 24 24", fill: "none",
      stroke: "currentColor", "stroke-width": stroke, "stroke-linecap": "round", "stroke-linejoin": "round",
      class: cls, style, focusable: "false",
      "aria-hidden": title ? undefined : "true", role: title ? "img" : undefined,
    },
    title ? h("title", null, title) : null,
    ...parts.map(([tag, attrs], i) => h(tag, { ...attrs, key: i })),
  );
}
