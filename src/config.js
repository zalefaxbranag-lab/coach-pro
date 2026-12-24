// @ts-check
/** Constantes de l'application. Changer le nom du produit ici suffit. */
export const APP_NAME = "Élan";
export const APP_TAGLINE = "Le copilote des coachs indépendants";
export const VERSION = "1.0.0";
export const LS_PREFIX = "elan1.";
export const IDB_NAME = "elan1-data";
export const RELAY_URL = "https://otyavxlxfswmchnmtyno.supabase.co/functions/v1/coachpro-ai";
/** Liaison coach–élève (relay/coachpro-sync) : ne reçoit que du contenu chiffré par les téléphones. */
export const SYNC_URL = "https://otyavxlxfswmchnmtyno.supabase.co/functions/v1/coachpro-sync";
/** Démo : graine fixe pour que deux démos se ressemblent, dates relatives à aujourd'hui. */
export const DEMO_SEED = 20261220;
export const DEFAULT_TZ = "Europe/Paris";
export const DEFAULT_ACCENT = "#6D5BFF";
export const ACCENTS = [
  { name: "Violet", color: "#6D5BFF" },
  { name: "Bleu", color: "#2F6BFF" },
  { name: "Émeraude", color: "#12A67A" },
  { name: "Corail", color: "#F2643D" },
  { name: "Rose", color: "#E5487A" },
  { name: "Ardoise", color: "#3F4A5A" },
];
/** Drapeaux de fonctions (coupables par simple publication). */
export const FLAGS = { ai: true, live: true, solo: true, presentation: true };
