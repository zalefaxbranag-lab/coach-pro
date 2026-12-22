// @ts-check
/**
 * Des idées d'habitudes : simples, à cocher une fois par jour, que la dictée sait lire (`src/ai/habit-read.js`). `code` : une lettre
 * dans le lien d'invitation. Ces codes sont figés : en changer un changerait les liens déjà envoyés.
 */
export const HABIT_IDEAS = /** @type {{ code: string, text: string }[]} */ ([
  { code: "e", text: "Boire 1,5 L d'eau" },
  { code: "p", text: "8 000 pas" },
  { code: "m", text: "Marcher 30 min" },
  { code: "d", text: "Dormir 7 h" },
  { code: "f", text: "5 fruits et légumes" },
  { code: "r", text: "Protéines à chaque repas" },
  { code: "t", text: "Étirements le soir" },
  { code: "s", text: "Pas d'écran après 22 h" },
]);
