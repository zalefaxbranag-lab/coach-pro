/* Thème posé avant le premier affichage (script classique et externe : compatible avec la CSP stricte). */
(function () {
  try {
    var p = localStorage.getItem("elan1.theme");
    var dark = p === "sombre" || (p !== "clair" && !!window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
  } catch (e) { /* stockage indisponible : thème clair */ }
})();
