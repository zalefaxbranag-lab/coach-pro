// @ts-check
/* Lien d'invitation de la démo, sans serveur. Le lien (et son QR code) porte le prénom de l'élève, son niveau, son
   objectif, le programme de départ et l'identité du coach (nom, couleur, mot pour ses élèves). L'appareil qui l'ouvre
   (le téléphone que le coach tend, ou le sien) fabrique sa propre démo au nom de ce coach, y ajoute l'élève invité et
   affiche son accueil : « ton élève est en ligne en 30 secondes », pour de vrai, sur un deuxième téléphone.
   Aucune donnée de santé ni de contact dans le lien. */
import { html, useEffect, useState } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { store, logError, clearBlobs } from "../../lib/store.js";
import { clean } from "../../lib/format.js";
import { isHex } from "../../ui/theme.js";
import { DEMO_SEED, VERSION } from "../../config.js";
import { simulate } from "../../demo/simulate.js";
import * as E from "../../engine/index.js";
import { getTemplate } from "../../domain/templates.js";
import { GOALS } from "../../domain/program.js";
import { saveDemoProfile, Boot } from "./spaces.js";
import { Button, Empty } from "../../ui/components.js";

/** @typedef {import("../../lib/types.js").Level} Level */
/** @typedef {import("../../lib/types.js").GoalType} GoalType */
/** @typedef {{ coach: { firstName: string, lastName: string, color: string, word: 'élève'|'client'|'athlète' },
 *   student: { firstName: string, level: Level, goal: GoalType, templateId: string }, code: string }} Invite */

const LEVELS = /** @type {Level[]} */ (["essentiel", "complet", "expert"]);
const WORDS = /** @type {Invite["coach"]["word"][]} */ (["élève", "client", "athlète"]);
/** Programme de départ quand le lien n'en donne pas (ou en donne un que cet appareil n'a pas). */
const DEFAULT_TEMPLATE = { essentiel: "tpl-fullbody-debutant", complet: "tpl-haut-bas", expert: "tpl-seche-expert" };

/** @param {string} s */
function toB64url(s) {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
/** @param {string} s */
function fromB64url(s) {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "===".slice((b64.length + 3) % 4));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/**
 * Lien complet à mettre dans le QR code et les messages d'invitation.
 * @param {Invite} inv @param {string} [href] adresse de l'app (par défaut, la page courante)
 */
export function inviteLink(inv, href) {
  const base = (href || `${location.origin}${location.pathname}`).split("#")[0];
  const c = inv.coach, s = inv.student;
  const packed = [1, c.firstName, c.lastName, c.color, c.word, s.firstName, s.level, s.goal, s.templateId || "", inv.code];
  return `${base}#/rejoindre?i=${toB64url(JSON.stringify(packed))}`;
}

/**
 * Relit un lien (valeur du paramètre `i`). Tout est contrôlé : une valeur douteuse est remplacée ou refusée.
 * @param {string|undefined} raw @returns {Invite|null}
 */
export function decodeInvite(raw) {
  if (!raw || raw.length > 1200 || !/^[A-Za-z0-9_-]+$/.test(raw)) return null;
  try {
    const a = JSON.parse(fromB64url(raw));
    if (!Array.isArray(a) || a[0] !== 1 || a.length !== 10) return null;
    const [, cf, cl, color, word, sf, level, goal, tpl, code] = a;
    const coachFirst = clean(String(cf || ""), 30), studentFirst = clean(String(sf || ""), 30);
    if (!coachFirst || !studentFirst) return null;
    const lvl = LEVELS.includes(level) ? level : "complet";
    const goalOk = GOALS.some(g => g.id === goal) ? /** @type {GoalType} */ (goal) : "remise_en_forme";
    const templateId = typeof tpl === "string" && getTemplate(tpl) ? tpl : DEFAULT_TEMPLATE[lvl];
    return {
      coach: { firstName: coachFirst, lastName: clean(String(cl || ""), 30), color: isHex(color) ? color : "", word: WORDS.includes(word) ? word : "élève" },
      student: { firstName: studentFirst, level: lvl, goal: goalOk, templateId },
      code: /^[A-Za-z0-9]{4,12}$/.test(String(code)) ? String(code).toUpperCase() : "",
    };
  } catch { return null; }
}

/**
 * Installe sur CET appareil une démo au nom du coach du lien, avec l'élève invité comme élève courant.
 * @param {Invite} inv @param {number} [now] @returns {Promise<boolean>}
 */
export async function openInvite(inv, now = Date.now()) {
  const c = inv.coach, s = inv.student;
  saveDemoProfile({ firstName: c.firstName, lastName: c.lastName, color: c.color });
  let w = simulate({ seed: DEMO_SEED, now, coachName: `${c.firstName} ${c.lastName}`.trim(), color: c.color || undefined });
  w = E.setCoach(w, { word: c.word }, now);
  const id = `inv-${(inv.code || "lien").toLowerCase()}`;
  const label = GOALS.find(g => g.id === s.goal)?.label || "";
  w = E.addClient(w, { firstName: s.firstName, level: s.level, goal: { type: s.goal, label }, templateId: s.templateId, id }, now);
  if (!w.clients.some(x => x.id === id)) return false;
  await clearBlobs("demo");
  await store.init({ ...w, me: { clientId: id }, appVersion: VERSION });
  return true;
}

/** Page d'arrivée d'un lien d'invitation (#/rejoindre?i=…). */
export function InviteLanding() {
  const nav = useNav();
  const [state, setState] = useState(/** @type {'loading'|'bad'|'error'} */ ("loading"));
  useEffect(() => {
    const inv = decodeInvite(nav.params.i);
    if (!inv) { setState("bad"); return; }
    let alive = true;
    openInvite(inv)
      .then(ok => { if (!alive) return; if (ok) nav.go("/eleve", { replace: true }); else setState("error"); })
      .catch(e => { logError("invitation", e); if (alive) setState("error"); });
    return () => { alive = false; };
  }, []);
  if (state === "loading") return html`<${Boot} />`;
  return html`<div class="scroll"><div class="page top-safe">
    <${Empty} icon="triangle-alert" title=${state === "bad" ? "Lien d'invitation illisible" : "L'invitation n'a pas pu s'ouvrir"}
      text="Demande à ton coach de te renvoyer le lien, ou ouvre la démo depuis l'accueil."
      action=${html`<${Button} kind="primary" onClick=${() => nav.go("/", { replace: true })}>Aller à l'accueil<//>`} />
  </div></div>`;
}
