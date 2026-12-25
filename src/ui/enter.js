// @ts-check
/* La touche Entrée fait ce qu'elle dit sur le clavier du téléphone (`enterkeyhint`) : « suivant » va au champ d'après, « OK » range le
   clavier. Sans ça, un iPhone ne fait rien, ou envoie le formulaire à moitié rempli, avec une erreur à la clé. */

const FIELDS = "input, textarea", ODD = ["checkbox", "radio", "file", "hidden", "submit", "button", "range"];
/** Les champs qu'on peut remplir, dans l'ordre. @param {Element} box @returns {(HTMLInputElement|HTMLTextAreaElement)[]} */
const fieldsOf = box => /** @type {any[]} */ ([...box.querySelectorAll(FIELDS)]).filter(x => !x.disabled && !x.readOnly && !ODD.includes(x.type));

/** @param {any} e l'appui sur une touche, dans un champ d'une ligne */
export function enterKey(e) {
  const at = e.target;
  if (e.key !== "Enter" || e.isComposing || e.defaultPrevented || !at || at.tagName !== "INPUT") return;
  const says = at.getAttribute("enterkeyhint");
  if (says === "next") {
    const form = at.closest("form"), all = fieldsOf(form || at.closest("[role=dialog], .page") || at.parentNode), after = all.slice(all.indexOf(at) + 1);
    // Tout est déjà rempli (gestionnaire de mots de passe) : Entrée envoie, comme partout.
    const to = form ? after.find(x => !x.value.trim()) : after[0];
    if (!to && form) return;
    e.preventDefault();
    if (to) to.focus(); else at.blur();
  } else if (says === "done") { e.preventDefault(); at.blur(); }
}

/** Un ordinateur, avec sa souris : aucun clavier ne monte à l'écran, et Entrée y valide un formulaire court. */
export function hasMouse() { try { return window.matchMedia("(hover: hover) and (pointer: fine)").matches; } catch { return false; } }

/** Le curseur dans le premier champ vide, sur un ordinateur : on tape tout de suite. Sur un téléphone, le clavier cacherait la page. @param {Element|null|undefined} box */
export function readyToType(box) {
  const to = box && hasMouse() ? fieldsOf(box).find(x => !x.value) : null;
  if (to) to.focus({ preventScroll: true });
}
