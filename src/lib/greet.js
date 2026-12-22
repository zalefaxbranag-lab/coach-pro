// @ts-check
/* Saluer quelqu'un que le coach appelle par sa civilité (« Mme Leroy », « M. Durand », « Dr Petit ») : « Bonjour Mme Leroy ! », jamais « Salut
   Mme Leroy ! ». Appelé à la sortie des textes écrits d'avance par l'app (réponses prêtes, invitation) ; les mots du coach restent les siens. */
const TITLE = "(?:M|Mr|Mme|Mlle|Monsieur|Madame|Mademoiselle|Dr|Docteur|Pr|Professeur|Maître)";
const CASUAL = new RegExp(`^(?:Salut|Coucou)(?=\\s${TITLE}(?:\\.\\s*|\\s+)\\p{L})`, "iu");
/** @param {string} text */
export const polite = text => text.replace(CASUAL, "Bonjour");
