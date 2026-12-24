// @ts-check
/* Les comptes de cet appareil, sans charger la liaison : tout ce que l'accueil a besoin d'en savoir. */
import { kvGet } from "./db.js";

/** @returns {Promise<{ pro: boolean, suivi: boolean }>} un compte déconnecté d'ailleurs compte aussi : son écran le dit */
export async function accountsHere() {
  const [pro, suivi] = await Promise.all([kvGet("acct:pro"), kvGet("acct:suivi")]);
  const here = (/** @type {any} */ a) => !!a && (a.state === "ok" || a.state === "out");
  return { pro: here(pro), suivi: here(suivi) };
}
