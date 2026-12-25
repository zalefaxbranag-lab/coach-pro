// @ts-check
/* L'app va jusqu'au bord de l'écran, même quand l'iPhone se trompe. Ouverte depuis son icône, une page peut y être annoncée trop
   courte, de la hauteur exacte de la barre d'état (WebKit 313800) : il reste une bande vide sous la barre du bas. La feuille de style
   s'en charge dès le premier affichage (`html`, styles.css) quand `100vh` dit vrai ; ici, le cas où lui aussi est trop court. */

/**
 * Hauteur à donner à l'app (px), ou 0 : la feuille de style suffit (pur). Seulement si tout concorde : ouverte depuis son icône, tenue
 * droite, sous la barre d'état, et il manque exactement la hauteur de cette barre.
 * @param {{ standalone: boolean, width: number, inner: number, vh: number, top: number, screenW: number, screenH: number }} at
 */
export function missingHeight({ standalone, width, inner, vh, top, screenW, screenH }) {
  if (!standalone || width !== screenW || top < 20) return 0;
  return Math.abs(screenH - inner - top) <= 2 && vh <= inner + 2 ? screenH : 0;
}

/** Ouverte depuis l'icône de l'écran d'accueil ? */
const standalone = () => { try { return matchMedia("(display-mode: standalone)").matches || /** @type {any} */ (navigator).standalone === true; } catch { return false; } };

/** Mesure, et corrige au besoin : au démarrage, puis à chaque changement de taille ou retour dans l'app. */
export function keepFullHeight() {
  if (typeof document === "undefined" || !standalone()) return;
  const root = document.documentElement;
  const check = () => {
    const probe = document.createElement("div");
    probe.setAttribute("aria-hidden", "true");
    probe.style.cssText = "position:absolute;top:0;left:0;width:0;height:100vh;visibility:hidden;pointer-events:none;box-sizing:content-box;border-top:0 solid;padding-top:env(safe-area-inset-top,0px)";
    document.body.appendChild(probe);
    const top = parseFloat(getComputedStyle(probe).paddingTop) || 0, vh = probe.offsetHeight - top;
    probe.remove();
    const h = missingHeight({ standalone: true, width: innerWidth, inner: innerHeight, vh, top, screenW: screen.width, screenH: screen.height });
    if (h) root.style.setProperty("--app-h", `${h}px`); else root.style.removeProperty("--app-h");
  };
  check();
  let t = 0;
  // Les mesures d'un iPhone se posent parfois un instant après l'ouverture ou la rotation.
  const later = () => { check(); clearTimeout(t); t = /** @type {any} */ (setTimeout(check, 400)); };
  addEventListener("resize", later);
  addEventListener("orientationchange", later);
  addEventListener("pageshow", later);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") later(); });
  setTimeout(check, 400);
}
