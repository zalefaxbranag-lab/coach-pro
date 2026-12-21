// @ts-check
/* Feu vert médical, côté élève (ED-01). Après un « oui » (ou un « je ne sais pas ») à l'avis du médecin, à la poitrine
   ou au malaise, les séances restent douces (marche et mobilité, sans charge) tant que le feu vert d'un médecin n'est
   pas déclaré par l'élève ou noté par le coach. Carte calme, jamais alarmante : sur Aujourd'hui, avant la séance et
   dans Moi → Santé ; « J'ai eu le feu vert » demande une confirmation, puis la séance redevient normale (annulable). */
import { html } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { fmtDM, dayKey } from "../../lib/dates.js";
import * as E from "../../engine/index.js";
import { HEALTH_SHORT, clearanceIds, needsClearance } from "../../domain/health.js";
import { Button, Notice } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useConfirm, useToast } from "../../ui/screen.js";
import { coachReceives, notReceivedLine } from "./coach-reach.js";

/** @typedef {import("../../lib/types.js").Client} Client */

/** Première lettre en minuscule (« Douleur… » → « douleur… »). @param {string} s */
const low = s => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);

/**
 * Ce que le feu vert couvre, en clair : les « oui » et les « je ne sais pas » à part.
 * @param {Client} me @returns {{ yes: string[], unsure: string[] }}
 */
export function clearanceTopics(me) {
  const h = me.health;
  const unsure = new Set(h && Array.isArray(h.unsure) ? h.unsure : []);
  const ids = clearanceIds(h);
  return { yes: ids.filter(id => !unsure.has(id)).map(id => low(HEALTH_SHORT[id])), unsure: ids.filter(id => unsure.has(id)).map(id => low(HEALTH_SHORT[id])) };
}

/** « oui » à …, « je ne sais pas » à … : une phrase. @param {Client} me */
export function clearanceWhy(me) {
  const t = clearanceTopics(me);
  const parts = [];
  if (t.yes.length) parts.push(`Tu as répondu «\u00a0oui\u00a0» à\u00a0: ${t.yes.join(" ; ")}.`);
  if (t.unsure.length) parts.push(`Tu ne savais pas pour\u00a0: ${t.unsure.join(" ; ")}.`);
  return parts.join(" ");
}

/**
 * Déclarer le feu vert (confirmation, puis annulable).
 * @param {{ me: Client, coach: string|null }} p
 */
export function useDeclareClearance({ me, coach }) {
  const confirm = useConfirm();
  const toast = useToast();
  return async () => {
    // « {coach} est au courant » seulement s'il reçoit vraiment ce qui est noté ici (EQ-15) ; sinon, le dire.
    const w = store.get();
    const told = !!coach && coachReceives(w);
    const demo = coach ? notReceivedLine(w, coach) : "";
    const ok = await confirm({
      title: "Un médecin t'a donné son feu vert\u00a0?",
      text: `Tes séances redeviennent normales${told ? ` et ${coach} est au courant` : ""}. Si tu n'as pas encore vu de médecin, garde les séances douces.${demo ? ` ${demo}` : ""}`,
      confirmLabel: "Oui, j'ai le feu vert", cancelLabel: "Pas encore",
    });
    if (!ok) return;
    const at = Date.now();
    const token = store.update("Feu vert médical", x => E.clearHealth(x, { clientId: me.id, by: "eleve" }, at));
    if (!token) { toast("Impossible de l'enregistrer. Réessaie.", { tone: "danger" }); return; }
    haptic("ok");
    toast("Feu vert noté\u00a0: tes séances redeviennent normales.", { icon: "badge-check", tone: "ok", undo: () => store.revert(token) });
  };
}

/**
 * Carte « Feu vert médical en attente » (rien si aucun feu vert n'est attendu).
 * @param {{ me: Client, coach: string|null, compact?: boolean }} props
 *   compact : avant la séance (la ligne du mode dit déjà « séance douce ») ; sans la liste des réponses.
 */
export function ClearanceNotice({ me, coach, compact = false }) {
  const declare = useDeclareClearance({ me, coach });
  if (!needsClearance(me.health)) return null;
  return html`<${Notice} tone="info" icon="shield-alert" title="Feu vert médical en attente"
      action=${html`<${Button} kind="soft" size="s" icon="badge-check" onClick=${declare}>J'ai eu le feu vert<//>`}>
    ${compact
      ? "Par simple précaution, ta séance reste douce jusqu'au feu vert d'un médecin."
      : `${clearanceWhy(me)} Par simple précaution, tes séances restent douces jusqu'au feu vert d'un médecin.`}
  <//>`;
}

/**
 * Ligne d'état du feu vert dans Moi → Santé : déclaré, noté par le coach, ou rien.
 * @param {{ me: Client, coach: string|null, tz: string }} props
 */
export function ClearanceStatus({ me, coach, tz }) {
  const c = me.health && me.health.cleared;
  if (!c || needsClearance(me.health) || !clearanceIds(me.health).length) return null;
  const when = fmtDM(dayKey(c.at, tz));
  return html`<p class="sc-ack ok"><${Icon} name="badge-check" />
    <span>${c.by === "coach" && coach ? `Feu vert médical noté par ${coach} le ${when}.` : `Feu vert médical déclaré le ${when}.`}</span></p>`;
}
