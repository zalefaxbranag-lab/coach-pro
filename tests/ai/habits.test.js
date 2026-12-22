// @ts-check
// Habitudes dites dans la dictée sans IA (src/ai/habit-read.js) : le coach écrit ce qu'il veut (« Préparer mes repas », « Pas d'écran après
// 22 h »), et une phrase ne coche que ce qu'elle dit vraiment : tous les mots du libellé, le bon compte, jamais l'inverse.
import { test } from "node:test";
import assert from "node:assert/strict";
import { localDictee } from "../../src/ai/fallback.js";

/** Habitudes d'un élève → ce qu'il dit → ce qui se coche (« libellé:oui », « libellé:non »), rien sinon. @type {[string[], [string, string][]][]} */
const SAID = [
  [["Préparer mes repas"], [["repas : poulet riz", ""], ["repas du midi : pâtes bolo", ""], ["j'ai préparé mes repas", "Préparer mes repas:oui"], ["pas préparé mes repas", "Préparer mes repas:non"], ["préparer mes repas : fait", "Préparer mes repas:oui"]]],
  [["Manger des légumes"], [["j'ai mangé une pizza", ""], ["mangé des légumes", "Manger des légumes:oui"], ["j'ai mangé des légumes à midi", "Manger des légumes:oui"], ["pas mangé de légumes", "Manger des légumes:non"]]],
  [["Bien manger"], [["j'ai mangé une pizza", ""], ["bien manger", "Bien manger:oui"]]],
  [["Protéines à chaque repas"], [["repas : poulet", ""], ["protéines à chaque repas", "Protéines à chaque repas:oui"], ["des protéines à chaque repas c'est fait", "Protéines à chaque repas:oui"]]],
  [["5 fruits et légumes"], [["j'ai mangé 5 fruits et légumes", "5 fruits et légumes:oui"], ["j'ai mangé 2 fruits", ""], ["mangé cinq légumes", "5 fruits et légumes:oui"], ["mes 5 fruits et légumes", "5 fruits et légumes:oui"], ["pas mangé 5 fruits et légumes", "5 fruits et légumes:non"]]],
  [["Étirements le soir"], [["étirements faits", "Étirements le soir:oui"], ["j'ai fait mes étirements", "Étirements le soir:oui"], ["oublié mes étirements", "Étirements le soir:non"], ["je me suis étirée", "Étirements le soir:oui"]]],
  [["Pas de sucre"], [["pas de sucre aujourd'hui", "Pas de sucre:oui"], ["j'ai pas mangé de sucre", "Pas de sucre:oui"], ["un café sans sucre", ""], ["j'ai mangé du sucre", ""], ["zéro sucre", "Pas de sucre:oui"]]],
  [["Pas d'alcool"], [["pas d'alcool", "Pas d'alcool:oui"], ["j'ai pas bu d'alcool", "Pas d'alcool:oui"], ["j'ai bu de l'alcool", ""], ["bière sans alcool", ""], ["bu 2 verres de vin", ""]]],
  [["Pas de grignotage"], [["j'ai pas grignoté", "Pas de grignotage:oui"], ["j'ai grignoté", ""], ["pas de grignotage aujourd'hui", "Pas de grignotage:oui"]]],
  [["Pas d'écran après 22 h"], [["pas d'écran après 22h", "Pas d'écran après 22 h:oui"], ["pas d'écran ce soir", "Pas d'écran après 22 h:oui"], ["j'ai mal aux yeux avec l'écran", ""]]],
  [["Lire 10 pages"], [["j'ai lu 10 pages", "Lire 10 pages:oui"], ["j'ai lu 3 pages", ""], ["j'ai dormi 8 h", ""]]],
  [["Lire avant de dormir"], [["j'ai dormi 8 h", ""], ["j'ai lu avant de dormir", "Lire avant de dormir:oui"]]],
  [["Méditer 10 min"], [["j'ai médité", "Méditer 10 min:oui"], ["pas médité", "Méditer 10 min:non"], ["méditation faite", "Méditer 10 min:oui"]]],
  [["Prendre l'escalier"], [["j'ai pris l'escalier", "Prendre l'escalier:oui"], ["pas pris les escaliers", "Prendre l'escalier:non"]]],
  [["Vitamine D"], [["vitamine d prise", "Vitamine D:oui"], ["oublié ma vitamine d", "Vitamine D:non"], ["j'ai dormi 6h", ""]]],
  [["Créatine"], [["créatine prise", "Créatine:oui"], ["j'ai pris ma créatine", "Créatine:oui"]]],
  [["Moins de sel"], [["pas de sel", ""], ["j'ai mangé salé", ""]]],
  [["Au lit avant 23 h"], [["au lit avant 23h", "Au lit avant 23 h:oui"], ["couché à 23h30", ""]]],
  [["Boire 1,5 L d'eau", "Étirements le soir", "Pas de sucre"], [["j'ai fait toutes mes habitudes", "Boire 1,5 L d'eau:oui, Étirements le soir:oui, Pas de sucre:oui"], ["toutes mes habitudes sont faites", "Boire 1,5 L d'eau:oui, Étirements le soir:oui, Pas de sucre:oui"], ["pas fait toutes mes habitudes", ""], ["toutes mes habitudes sauf l'eau", "Boire 1,5 L d'eau:non, Étirements le soir:oui, Pas de sucre:oui"], ["toutes mes habitudes sauf une", ""], ["bu 2 litres et étirements faits", "Boire 1,5 L d'eau:oui, Étirements le soir:oui"]]],
  [["Marcher après le repas"], [["repas : poulet riz", ""], ["j'ai marché après le repas", "Marcher après le repas:oui"], ["marché après manger", ""]]],
  [["10 000 pas", "Dormir 7 h"], [["dormi 5 h", ""], ["dormi 8 h", "Dormir 7 h:oui"], ["12000 pas", "10 000 pas:oui"], ["4000 pas", ""]]],
  [["Yoga"], [["j'ai fait du yoga", "Yoga:oui"], ["1 h de yoga", "Yoga:oui"]]],
  [["Méditer 10 min"], [["j'ai médité 5 min", ""], ["médité 15 minutes", "Méditer 10 min:oui"]]],
  [["Dormir 7 h", "Pas de téléphone au lit"], [["pas de téléphone au lit", "Pas de téléphone au lit:oui"], ["dormi 8h, pas de téléphone au lit", "Pas de téléphone au lit:oui, Dormir 7 h:oui"]]],
  [["Vélo le dimanche"], [["20 min de vélo", ""], ["j'ai fait du vélo dimanche", "Vélo le dimanche:oui"]]],
];

for (const [habits, list] of SAID) {
  test(`habitudes « ${habits.join(" », « ")} »`, () => {
    const ctx = /** @type {any} */ ({ firstName: "Julie", coachFirstName: "Léa", level: "complet", habits: habits.map(h => ({ id: h, label: h })), zones: [] });
    for (const [text, want] of list) {
      const got = localDictee(text, ctx).actions.filter((/** @type {any} */ x) => x.type === "habitude").map((/** @type {any} */ x) => `${x.id}:${x.done ? "oui" : "non"}`).join(", ");
      assert.equal(got, want, `« ${text} »`);
    }
  });
}
