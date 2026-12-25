// @ts-check
/* Point d'entrée. Charge l'app ; si son code ne peut pas se charger (fichier manquant, ancienne version en cache),
   affiche un écran de secours construit sans HTML (textContent uniquement) avec « Recharger » et « Réparer ». */
const root = /** @type {HTMLElement} */ (document.getElementById("app"));

// Téléphone ou navigateur trop ancien : theme-early.js dit déjà quoi faire, les fichiers de l'app ne s'y liraient pas.
if (!document.documentElement.hasAttribute("data-old")) {
  import("./app.js").then(m => m.start(root)).catch(fatal);
  // Une adresse directe (lien d'invitation, espace) : ses fichiers sont demandés tout de suite, sans attendre que l'app démarre.
  import("./ui/lazy.js").then(m => m.preloadRoute(location.hash)).catch(() => {});
}

/** @param {string} tag @param {string} [cls] @param {string} [text] */
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}
/** @param {unknown} err */
function fatal(err) {
  try { console.error("[démarrage]", err); } catch { /* rien */ }
  root.textContent = "";
  const crash = el("div", "crash");
  const box = el("div", "box");
  box.append(
    el("div", "h2", "L'app n'a pas pu démarrer"),
    el("div", "sub", "Souvent une mise à jour interrompue. Tes données sont sur cet appareil et restent intactes."),
  );
  const again = el("button", "btn primary", "Recharger");
  again.setAttribute("type", "button");
  again.addEventListener("click", () => location.reload());
  const fix = el("button", "btn secondary", "Réparer et recharger");
  fix.setAttribute("type", "button");
  fix.addEventListener("click", () => { fix.textContent = "Réparation…"; repair(); });
  box.append(again, fix);
  crash.append(box);
  root.append(crash);
}
/** Retire NOTRE service worker et NOS caches (préfixe elan1-), jamais ceux d'une autre app de la même origine. */
async function repair() {
  const here = new URL(".", location.href).pathname;
  try {
    const regs = (await navigator.serviceWorker?.getRegistrations?.()) || [];
    for (const r of regs) if (new URL(r.scope).pathname === here) await r.unregister();
  } catch { /* rien */ }
  try { for (const k of await caches.keys()) if (k.startsWith("elan1-")) await caches.delete(k); } catch { /* rien */ }
  location.reload();
}
