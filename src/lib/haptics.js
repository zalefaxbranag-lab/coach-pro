// @ts-check
/* Retours haptiques discrets. Android : navigator.vibrate. iPhone (iOS 18+) : l'interrupteur natif <input switch>
   déclenche le retour haptique du système quand on le bascule pendant un geste de l'utilisateur. Sans effet ailleurs. */
/** @type {HTMLLabelElement|null} */
let iosSwitch = null;
function iosTap() {
  try {
    if (!iosSwitch) {
      const label = document.createElement("label");
      label.setAttribute("aria-hidden", "true");
      label.style.cssText = "position:fixed;left:-9999px;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.setAttribute("switch", "");
      input.tabIndex = -1;
      label.appendChild(input);
      document.body.appendChild(label);
      iosSwitch = label;
    }
    iosSwitch.click();
  } catch { /* rien */ }
}
const reduced = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };
/** @param {'tap'|'tick'|'ok'|'success'|'warn'} [kind] */
export function haptic(kind = "tap") {
  if (typeof navigator === "undefined" || reduced()) return;
  try {
    const v = /** @type {any} */ (navigator).vibrate;
    if (typeof v === "function") {
      v.call(navigator, kind === "ok" || kind === "success" ? [12, 40, 12] : kind === "warn" ? [30, 50, 30] : 8);
      return;
    }
    if (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) {
      iosTap();
      if (kind === "ok" || kind === "success" || kind === "warn") setTimeout(iosTap, 90);
    }
  } catch { /* rien */ }
}
