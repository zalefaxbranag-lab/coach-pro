// @ts-check
/* Morceaux de l'app chargés à la demande. Le premier affichage n'attend que l'accueil (une salle en sous-sol, une barre de réseau) ;
   les espaces, l'assistant, la dictée et l'import arrivent juste après, pendant qu'on lit (`warm`). Un écran demandé avant l'arrivée de
   son morceau montre l'attente ; un morceau qui ne vient pas (réseau coupé) le dit, avec « Réessayer », jamais un écran vide.
   La liste des fichiers de chaque morceau (`chunks.js`) est écrite par tools/sw-manifest.mjs : tous sont demandés ensemble, au lieu
   d'être découverts import par import. */
import { html, useEffect, useState } from "../lib/html.js";
import { logError } from "../lib/store.js";
import { CHUNKS } from "./chunks.js";
import { Boot } from "./boot-view.js";
import { Button } from "./components.js";

/** Les morceaux déclarés jusqu'ici, et de quoi les charger. @type {Map<string, () => Promise<void>>} */
const PARTS = new Map();
/** Fichiers déjà demandés d'avance. @type {Set<string>} */
const asked = new Set();

/** Demande d'avance tous les fichiers d'un morceau (sans effet sur un navigateur qui ne connaît pas `modulepreload`). @param {string} name */
export function preload(name) {
  if (typeof document === "undefined" || !document.head) return;
  for (const f of CHUNKS[name] || []) {
    if (asked.has(f)) continue;
    asked.add(f);
    const l = document.createElement("link");
    l.rel = "modulepreload";
    l.href = f;
    document.head.append(l);
  }
}

/** Ce que demande chaque adresse, en plus de l'accueil. @type {Record<string, string[]>} */
const ROUTES = {
  coach: ["coach"], eleve: ["eleve"], solo: ["eleve"], presentation: ["presentation"], rejoindre: ["rejoindre", "eleve"],
  pro: ["coach"], suivi: ["eleve"], creer: ["compte", "coach"], connexion: ["compte"], secours: ["compte"], passage: ["compte"],
  mentions: ["mentions"],
};
/** Les morceaux de l'adresse ouverte. Le vrai lien d'un coach (`k=…`) n'attend pas la démo, une invitation de la démo si. @param {string} hash */
export const partsOf = hash => {
  const seg = (/^#?\/([a-z]+)/.exec(hash || "") || [])[1] || "";
  return seg === "rejoindre" && /[?&]k=/.test(hash) && !/[?&][vi]=/.test(hash) ? ["arrivee", "eleve"] : ROUTES[seg] || [];
};
/** Leurs fichiers, dès le départ (boot.js), sans attendre que l'app démarre. @param {string} hash */
export function preloadRoute(hash) { for (const name of partsOf(hash)) preload(name); }

/**
 * Un écran dont le code se charge à la demande. Le nom et l'import s'écrivent sur la même ligne : tools/sw-manifest.mjs les y lit.
 * `Wait` : ce qu'on voit pendant ce temps (sinon le logo). Il reçoit les réglages de l'écran, et `failed` quand le morceau n'est pas venu
 * (il le dit alors avec `Missing`) ; sans `failed` dans ses réglages, c'est `Missing` seul qui s'affiche.
 * @param {string} name @param {() => Promise<any>} load @param {(m: any) => any} pick @param {any} [Wait] @param {{ ownFail?: boolean }} [opts]
 * @returns {(props: any) => any}
 */
export function lazy(name, load, pick, Wait, opts = {}) {
  /** @type {any} */
  let Comp = null;
  /** @type {Promise<void>|null} */
  let coming = null;
  const get = () => {
    if (!coming) {
      preload(name);
      coming = load().then(m => { Comp = pick(m); }, e => { coming = null; throw e; });
    }
    return coming;
  };
  PARTS.set(name, get);
  /** @param {any} props */
  function Part(props) {
    const [state, setState] = useState(Comp ? "la" : "attente");
    useEffect(() => {
      if (Comp) { setState("la"); return undefined; }
      let live = true;
      get().then(() => { if (live) setState("la"); }, e => { logError(`morceau:${name}`, e); if (live) setState("panne"); });
      return () => { live = false; };
    }, []);
    if (Comp) return html`<${Comp} ...${props} />`;
    const failed = state === "panne";
    if (failed && !opts.ownFail) return html`<${Missing} />`;
    return Wait ? html`<${Wait} ...${props} failed=${failed} />` : html`<${Boot} long />`;
  }
  return Part;
}

/** Attend qu'un morceau soit là (tout de suite s'il l'est déjà) ; un échec ne lève pas : il se dira à l'ouverture de l'écran. @param {string} name */
export const ready = async name => { const get = PARTS.get(name); if (get) await get().catch(() => {}); };

/** Le morceau n'est pas arrivé. On recharge la page : certains navigateurs retiennent l'échec d'un import. */
export function Missing() {
  return html`<div class="crash late" role="alert"><div class="box">
    <div class="h2">Cet écran n'est pas encore arrivé</div>
    <div class="sub">Le réseau a coupé pendant le premier téléchargement. Rien n'est perdu : réessaie dès qu'il revient. Ensuite, l'app s'ouvre même sans réseau.</div>
    <${Button} icon="rotate-ccw" onClick=${() => location.reload()}>Réessayer<//>
  </div></div>`;
}

/**
 * Charge tous les morceaux, un par un (ceux qu'un morceau déclare à son tour aussi) : le toucher suivant n'attend rien. Un échec
 * n'arrête pas les autres ; il se dira si on ouvre cet écran.
 * @param {string[]} [first] à prendre d'abord
 */
export async function warm(first = []) {
  /** @type {Set<string>} */
  const seen = new Set();
  for (;;) {
    const name = first.find(n => PARTS.has(n) && !seen.has(n)) || [...PARTS.keys()].find(n => !seen.has(n));
    if (!name) return;
    seen.add(name);
    try { await /** @type {() => Promise<void>} */ (PARTS.get(name))(); } catch { /* dit à l'ouverture de l'écran */ }
    await new Promise(r => setTimeout(r, 30)); // un doigt qui touche passe avant
  }
}
