/* Avant le premier affichage : le thème, et un téléphone trop ancien prévenu tout de suite, avec quoi faire (script classique et
   externe, compatible avec la CSP stricte ; écrit pour être lu même par un vieux navigateur : ni module, ni flèche, ni « ?. »). */
(function () {
  var root = document.documentElement;
  try {
    var p = localStorage.getItem("elan1.theme");
    var dark = p === "sombre" || (p !== "clair" && !!window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
    root.setAttribute("data-theme", dark ? "dark" : "light");
  } catch (e) { /* stockage indisponible : thème clair */ }
  // Ouverte depuis son icône, l'app commence par l'image de l'écran de lancement (launch/, styles.css : `data-launch`), sans éclair
  // blanc ; dès que sa première page est là, l'image s'efface dessus en s'ouvrant.
  var icon = false;
  try { icon = /** @type {any} */ (navigator).standalone === true || window.matchMedia("(display-mode: standalone)").matches; } catch (e) { /* un navigateur ordinaire */ }
  if (icon) {
    root.setAttribute("data-launch", "");
    document.addEventListener("DOMContentLoaded", function () {
      var app = document.getElementById("app"), watch = new MutationObserver(ready);
      function ready() {
        if (!root.hasAttribute("data-launch") || (app && app.querySelector(".boot"))) return;
        watch.disconnect();
        root.removeAttribute("data-launch");
        var veil = document.createElement("div"), mark = document.createElement("div");
        veil.className = "launch"; mark.className = "app-logo"; mark.textContent = "é";
        veil.setAttribute("aria-hidden", "true");
        veil.appendChild(mark);
        document.body.appendChild(veil);
        setTimeout(function () { document.body.removeChild(veil); }, 620);
      }
      if (app) watch.observe(app, { childList: true, subtree: true });
      ready();
    });
  }
  // Un iPhone ne montre `:active` (le bouton qui s'enfonce) que si la page écoute le doigt.
  document.addEventListener("touchstart", function () {}, { passive: true });
  // Ce dont l'app ne peut pas se passer (Safari 16.4, Chrome 111, Firefox 113) : sans ça, ses fichiers ne se lisent même pas.
  var old = false;
  try {
    old = !new RegExp("(?<=a)b").test("ab") || !("DecompressionStream" in window) || !CSS.supports("color", "color-mix(in srgb, red, blue)");
  } catch (e) { old = true; }
  if (!old) return;
  root.setAttribute("data-old", ""); // boot.js : ne démarre pas
  var ua = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1), android = /Android/.test(ua);
  var lines = ios ? ["Ouvre Réglages, puis Général, puis Mise à jour logicielle. Élan demande iOS 16.4 ou plus récent.",
    "Aucune mise à jour proposée ? Ouvre ton lien sur un autre téléphone, une tablette ou un ordinateur."]
    : android ? ["Ouvre le Play Store, cherche Chrome, puis touche « Mettre à jour ».", "Ensuite, rouvre ton lien dans Chrome."]
      : ["Mets ton navigateur à jour, ou ouvre cette page avec un autre."];
  function show() {
    var app = document.getElementById("app"), crash = document.createElement("div"), box = document.createElement("div"), h = document.createElement("h1");
    if (!app) return;
    crash.className = "crash"; box.className = "box"; h.className = "h2";
    h.textContent = ios || android ? "Ton téléphone a besoin d'une mise à jour" : "Ton navigateur a besoin d'une mise à jour";
    box.appendChild(h);
    for (var i = 0; i < lines.length; i++) { var d = document.createElement("p"); d.className = "sub"; d.textContent = lines[i]; box.appendChild(d); }
    app.textContent = "";
    crash.appendChild(box);
    app.appendChild(crash);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", show); else show();
})();
