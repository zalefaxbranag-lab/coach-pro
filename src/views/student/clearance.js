// @ts-check
/* Feu vert médical, côté élève (ED-01, NE-01). Après un « oui » (ou un « je ne sais pas ») à l'avis du médecin, à la
   poitrine ou au malaise, ou après un signe grave signalé (séance, forme du jour, fil), les séances restent douces
   (marche et mobilité, sans charge) tant que le feu vert d'un médecin n'est pas déclaré par l'élève ou noté par le
   coach : la règle est UNE fonction du moteur (`E.clearanceWait`), lue ici, avant la séance, dans Moi → Santé et sur
   la fiche du coach. Carte calme, jamais alarmante : sur Aujourd'hui, avant la séance et dans Moi → Santé ; « J'ai eu le
   feu vert » demande une confirmation, puis la séance redevient normale (annulable).
   « En parler d'abord » (EN-09, ELV-06) : grossesse ou « autre raison » ; les mêmes séances douces, et le même rappel sur
   Aujourd'hui, avant la séance et dans Moi → Santé, jusqu'à « J'en ai parlé » (ou au feu vert d'un médecin). Ce que les
   séances deviennent ensuite : talk-words.js. */
import { html } from "../../lib/html.js";
import { store, useWorld } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { fmtDM, fmtLong, dayKey } from "../../lib/dates.js";
import * as E from "../../engine/index.js";
import { CLEARANCE_IDS, HEALTH_SHORT, clearanceIds, talkPending, talkLine } from "../../domain/health.js";
import { Button, Notice } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useConfirm, useToast } from "../../ui/screen.js";
import { coachHears, notReceivedLine } from "./coach-reach.js";
import { noSessionYet } from "./session-plan.js";
import { backShort, backWords, nowWords, saidElsewhere, talkConfirm } from "./talk-words.js";

/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").World} World */

/** Première lettre en minuscule (« Douleur… » → « douleur… »). @param {string} s */
const low = s => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);
const NB = "\u00a0";

/**
 * Ce que le feu vert couvre, en clair : les « oui » et les « je ne sais pas » à part.
 * @param {Client} me @param {string[]} [only] seulement ces questions
 * @returns {{ yes: string[], unsure: string[] }}
 */
export function clearanceTopics(me, only) {
  const h = me.health;
  const unsure = new Set(h && Array.isArray(h.unsure) ? h.unsure : []);
  const ids = only || clearanceIds(h);
  return { yes: ids.filter(id => !unsure.has(id)).map(id => low(HEALTH_SHORT[id])), unsure: ids.filter(id => unsure.has(id)).map(id => low(HEALTH_SHORT[id])) };
}

/** « oui » à …, « je ne sais pas » à … : une phrase. @param {Client} me @param {string[]} [only] */
export function clearanceWhy(me, only) {
  const t = clearanceTopics(me, only);
  const parts = [];
  if (t.yes.length) parts.push(`Tu as répondu «${NB}oui${NB}» à${NB}: ${t.yes.join(" ; ")}.`);
  if (t.unsure.length) parts.push(`Tu as répondu «${NB}je ne sais pas${NB}» à${NB}: ${t.unsure.join(" ; ")}.`);
  return parts.join(" ");
}

/** Le feu vert attendu de cet élève (la règle du moteur), ou null. @param {World} w @param {Client} me */
export const waitOf = (w, me) => E.clearanceWait(me, E.daysOf(w, me.id));

/**
 * Le signe grave qui attend le feu vert, en une phrase : « Tu as signalé un malaise lundi 21 décembre. »
 * @param {{ date: string, kind: import("../../engine/alerts.js").AlertKind }} alert @param {string} today
 */
export function alertSaid(alert, today) {
  const when = alert.date === today ? "aujourd'hui" : fmtLong(alert.date);
  return `Tu as signalé ${E.alertWhat(alert.kind)} ${when}.`;
}

/**
 * Un « oui » (ou « je ne sais pas ») à la poitrine ou au malaise, et une séance douce proposée juste après (EL1-20) : si c'est maintenant,
 * ce n'est pas une séance qu'il faut. "" sinon.
 * @param {Client|null|undefined} me
 */
export function call15Now(me) {
  const ids = clearanceIds(me && me.health);
  return ids.includes("douleur_poitrine") ? "Si tu as mal à la poitrine maintenant, appelle le 15."
    : ids.includes("malaise") ? "Si tu te sens mal maintenant, appelle le 15." : "";
}

/**
 * Le texte de la carte : pourquoi un feu vert est attendu, puis ce que ça change. `compact` : avant la séance (la
 * ligne du mode dit déjà « séance douce »).
 * @param {Client} me @param {{ ids: string[], alert: any }} wait @param {string} today @param {boolean} compact
 */
export function clearanceText(me, wait, today, compact) {
  if (!wait.alert) {
    return compact
      ? `Par simple précaution, ta séance reste douce jusqu'au feu vert d'un médecin. ${call15Now(me)}`.trim()
      : `${clearanceWhy(me)} Par simple précaution, tes séances restent douces jusqu'au feu vert d'un médecin.`;
  }
  const said = alertSaid(wait.alert, today);
  // Le jour même, la journée reste au repos : pas « ta séance reste douce » ce jour-là.
  const now = wait.alert.date === today;
  if (compact) return now
    ? `${said} Pas d'autre séance aujourd'hui${NB}; ensuite, tes séances restent douces jusqu'au feu vert d'un médecin.`
    : `${said} Ta séance reste douce jusqu'au feu vert d'un médecin. Si ça revient, appelle le 15.`;
  const why = wait.ids.length ? ` ${clearanceWhy(me)}` : "";
  return `${said}${why}${now ? " Pas d'autre séance aujourd'hui." : ""} Avant de reprendre normalement, demande l'avis d'un médecin. En attendant, tes séances restent douces${NB}: marche et mobilité, sans charge.`;
}

/**
 * Déclarer le feu vert (confirmation, puis annulable).
 * @param {{ me: Client, coach: string|null }} p
 */
export function useDeclareClearance({ me, coach }) {
  const confirm = useConfirm();
  const toast = useToast();
  return async () => {
    // « {coach} est au courant » seulement s'il reçoit vraiment ce qui est noté ici (EQ-15), et maintenant (EL1-03) ; sinon, le dire.
    const w = store.get();
    const hears = !!coach && coachHears(w);
    const demo = coach ? notReceivedLine(w, coach) : "";
    // Le jour d'un signe grave, la journée reste au repos : séances normales à partir de demain.
    const later = E.stoppedToday(w, me, Date.now());
    const when = later ? " dès demain" : "";
    const ok = await confirm({
      title: `Un médecin t'a donné son feu vert${NB}?`,
      text: `${backWords(me, coach, when)}.${hears ? ` ${coach} est au courant.` : ""} Si tu n'as pas encore vu de médecin, garde les séances douces.${demo ? ` ${demo}` : ""}`,
      confirmLabel: "Oui, j'ai le feu vert", cancelLabel: "Pas encore",
    });
    if (!ok) return;
    const at = Date.now();
    const token = store.update("Feu vert médical", x => E.clearHealth(x, { clientId: me.id, by: "eleve" }, at));
    if (!token) { toast("Impossible de l'enregistrer. Réessaie.", { tone: "danger" }); return; }
    haptic("ok");
    toast(`Feu vert noté${NB}: ${backShort(me, coach, when)}.`, { icon: "badge-check", tone: "ok", undo: () => store.revert(token) });
  };
}

/**
 * Carte « Feu vert médical en attente » (rien si aucun feu vert n'est attendu) : questionnaire ou signe grave signalé.
 * @param {{ me: Client, coach: string|null, compact?: boolean }} props
 *   compact : avant la séance (la ligne du mode dit déjà « séance douce ») ; sans la liste des réponses.
 */
export function ClearanceNotice({ me, coach, compact = false }) {
  const w = useWorld();
  const declare = useDeclareClearance({ me, coach });
  const wait = waitOf(w, me);
  if (!wait) return null;
  const today = E.todayOf(me, Date.now());
  return html`<${Notice} tone="info" icon="shield-alert" title="Feu vert médical en attente"
      action=${html`<${Button} kind="soft" size="s" icon="badge-check" onClick=${declare}>J'ai eu le feu vert<//>`}>
    ${clearanceText(me, wait, today, compact)}
  <//>`;
}

/**
 * Ligne d'état du feu vert dans Moi → Santé : déclaré, noté par le coach, ou rien. Il couvre le questionnaire ou un
 * signe grave signalé avant lui.
 * @param {{ me: Client, coach: string|null, tz: string }} props
 */
export function ClearanceStatus({ me, coach, tz }) {
  const w = useWorld(), confirm = useConfirm(), toast = useToast();
  const c = me.health && me.health.cleared;
  if (!c || waitOf(w, me)) return null;
  const covered = clearanceIds(me.health).length > 0 || E.physicalAlertsOf(E.daysOf(w, me.id)).some(a => a.at <= c.at);
  if (!covered) return null;
  const when = fmtDM(dayKey(c.at, tz));
  // Déclaré par erreur, ou trop vite : il se reprend ici, à tout moment (ELV-07). Le message « Annuler » ne dure que quelques secondes.
  const back = async () => {
    const ok = await confirm({ title: `Tu n'as pas encore vu de médecin${NB}?`, text: `Tes séances redeviennent douces${NB}: marche et mobilité, sans charge, jusqu'à son feu vert.`,
      confirmLabel: "Séances douces", cancelLabel: "Garder le feu vert" });
    if (!ok) return;
    const at = Date.now(), token = store.update("Feu vert repris", x => E.unclearHealth(x, { clientId: me.id, by: "eleve" }, at));
    if (!token) { toast("Impossible de l'enregistrer. Réessaie.", { tone: "danger" }); return; }
    haptic("ok");
    toast(`C'est noté${NB}: tes séances sont douces en attendant.`, { icon: "shield-alert", undo: () => store.revert(token) });
  };
  return html`<div class="stack" style="--gap:2px"><p class="sc-ack ok"><${Icon} name="badge-check" />
      <span>${E.endDot(c.by === "coach" && coach ? `Feu vert médical noté par ${coach} le ${when}` : `Feu vert médical déclaré le ${when}`)} ${nowWords(me, coach)}.</span></p>
    <div><button type="button" class="sa-link sc-unclear" onClick=${back}><${Icon} name="undo-2" size=${16} />Je n'ai pas encore vu de médecin</button></div></div>`;
}
/**
 * Les réponses que le feu vert d'un médecin ne couvre pas encore : une fois donné, « tes séances restent douces » n'est plus vrai (ELV-07).
 * @param {import("../../domain/health.js").HealthForm} form @param {Client} me @returns {import("../../domain/health.js").HealthForm}
 */
export function uncovered(form, me) {
  const ids = (me.health && me.health.cleared && me.health.cleared.ids) || [];
  return ids.length ? Object.fromEntries(Object.entries(form).map(([id, v]) => [id, CLEARANCE_IDS.includes(id) && ids.includes(id) ? false : v])) : form;
}

/* ================= En parler d'abord (EN-09, ELV-06) ================= */

/**
 * Le texte du rappel « en parler d'abord » : la réponse donnée (ou ce qui a été écrit ailleurs dans l'app), puis à qui en parler
 * et ce que sont les séances d'ici là ; vide si rien n'attend. `compact` : avant la séance, sans la réponse donnée.
 * @param {Client} me @param {string|null} coach @param {boolean} first aucune séance encore faite @param {boolean} [compact]
 */
export function talkText(me, coach, first, compact = false) {
  const ids = talkPending(me.health);
  if (!ids.length) return "";
  const line = talkLine(ids, coach, first);
  if (compact) return line;
  const said = saidElsewhere(me) && ids.includes("grossesse"), asked = ids.filter(id => !(said && id === "grossesse"));
  return [said ? "Tu as parlé dans l'app d'une grossesse ou d'un accouchement récent." : "", asked.length ? clearanceWhy(me, asked) : "", line].filter(Boolean).join(" ");
}

/**
 * Carte « À voir avec un professionnel de santé » (grossesse, autre raison) : la même réponse sur Aujourd'hui, avant la
 * séance et dans Moi → Santé, jusqu'à « J'en ai parlé » : les séances ne sont alors plus seulement marche et mobilité. Rien
 * sinon, ni tant qu'un feu vert est attendu (sa carte passe d'abord, et le feu vert couvre aussi ce rappel).
 * @param {{ me: Client, coach: string|null, compact?: boolean }} props
 */
export function TalkNotice({ me, coach, compact = false }) {
  const w = useWorld();
  const confirm = useConfirm();
  const toast = useToast();
  if (!talkPending(me.health).length || waitOf(w, me)) return null;
  const first = noSessionYet(E.daysOf(w, me.id));
  const done = async () => {
    const ok = await confirm({
      title: `Tu en as parlé à un professionnel de santé${NB}?`,
      text: talkConfirm(store.get(), me, coach),
      confirmLabel: "Oui, j'en ai parlé", cancelLabel: "Pas encore",
    });
    if (!ok) return;
    const at = Date.now();
    const token = store.update("J'en ai parlé", x => E.talkHealth(x, { clientId: me.id }, at));
    if (!token) { toast("Impossible de l'enregistrer. Réessaie.", { tone: "danger" }); return; }
    haptic("ok");
    toast(`C'est noté${NB}: ${backShort(me, coach)}.`, { icon: "badge-check", tone: "ok", undo: () => store.revert(token) });
  };
  return html`<${Notice} tone="info" icon="heart" title="À voir avec un professionnel de santé"
      action=${html`<${Button} kind="soft" size="s" icon="badge-check" onClick=${done}>J'en ai parlé<//>`}>
    ${talkText(me, coach, first, compact)}
  <//>`;
}
