// @ts-check
/* Fiche élève › menu « ⋯ » : mettre en pause avec un jour de reprise (la file le rappelle ce jour-là), terminer le
   suivi après confirmation (dernier message prérempli, à relire ou à ne pas envoyer ; dossier lisible à garder), et
   exporter le dossier d'un élève. Tout reste annulable. */
import { html, useState } from "../../lib/html.js";
import { store, logError } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { addDays, diffDays, fmtLong, fmtShort, isKey } from "../../lib/dates.js";
import { cleanText, plural } from "../../lib/format.js";
import { saveText } from "../../lib/csv.js";
import { setClientStatus, sendMessage, todayOf, coachTzOf, programProgress, endDot } from "../../engine/index.js";
import { Button, Chip, Chips, Field, TextArea, ToggleRow, List, Row } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { DateInput } from "./client-admin.js";
import { deNom } from "./queue-logic.js";
import { paymentsOf, pauseMoneyText } from "./activity-data.js";
import { clientDossier, dossierName } from "./settings-backup.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */

/**
 * Après un geste qui change le suivi (pause, reprise), le temps pendant lequel un second toucher involontaire (60 à
 * 300 ms) est absorbé : il ne tombe jamais sur ce qui apparaît dessous.
 */
export const TAP_GUARD_MS = 400;

/** Reprises proposées (en jours) ; « date » : un jour au choix ; « aucune » : sans date. */
const PAUSES = /** @type {const} */ ([
  { id: "7", label: "Dans 1 semaine", days: 7 }, { id: "14", label: "Dans 2 semaines", days: 14 }, { id: "30", label: "Dans 1 mois", days: 30 },
  { id: "date", label: "Autre date", days: 0 }, { id: "aucune", label: "Sans date", days: 0 },
]);

/**
 * Jour de reprise d'après le choix ; null sans date. @param {string} pick @param {string} date @param {string} today
 * @returns {string|null}
 */
export function resumeDay(pick, date, today) {
  if (pick === "aucune") return null;
  if (pick === "date") return date;
  const p = PAUSES.find(x => x.id === pick);
  return addDays(today, p ? p.days : 14);
}

/**
 * Dernier message proposé à la fin du suivi (à relire) : chaleureux, sans promesse. @param {string} first
 * @param {string} [since] début du suivi @param {string} [today]
 */
export function farewellText(first, since, today) {
  const long = isKey(since) && isKey(today) && diffDays(/** @type {string} */ (since), /** @type {string} */ (today)) >= 60;
  const who = first ? `, ${first}` : "";
  return `Merci pour ${long ? "ces mois" : "ces semaines"} ensemble${who}. Ton historique reste chez moi : si tu veux reprendre un jour, écris-moi, ce sera avec plaisir. Bonne continuation !`;
}

/** Télécharge le dossier lisible d'un élève ; renvoie le nom du fichier, ou "" (annulé ou refusé). @param {World} w @param {Client} c */
export async function exportDossier(w, c) {
  const t = Date.now();
  const name = dossierName(c, t, coachTzOf(w));
  const text = clientDossier(store.has() ? store.get() : w, c.id, t);
  if (!text) return "";
  try {
    const res = await saveText(name, text, "text/plain;charset=utf-8");
    return res === "annule" ? "" : name;
  } catch (e) { logError("dossier", e); return ""; }
}

/**
 * Ce que la pause change, en mots, avant de la poser (NC-07, NC-08) : rien n'est prévu ni manqué, ce que l'élève en voit
 * (la pause et sa reprise prévue dans son app, un mot dans votre fil), l'argent, d'après la règle du moteur
 * (échéances suspendues jusqu'à la reprise prévue, la suivante demandée ; paiements en attente toujours dus), et le
 * programme, qui garde ses dates (`prog` : `E.programProgress`) : « Semaine 6 sur 10 » avant une pause de deux
 * semaines, « Semaine 8 sur 10 » à la reprise ; le coach le sait avant.
 * @param {Client} client @param {string|null} until reprise prévue (null : sans date) @param {string} today
 * @param {{ endsOn: string, over: boolean }|null} [prog]
 * @returns {{ plan: string, seen: string, money: string, program: string }}
 */
export function pauseSheetText(client, until, today, prog = null) {
  const first = (!client.provisionalName && client.firstName) || "ton élève";
  const already = client.status === "en_pause";
  /** @type {Client} */
  const next = { ...client, status: "en_pause", pausedOn: already && isKey(client.pausedOn) ? client.pausedOn : today };
  if (until) next.pausedUntil = until; else delete next.pausedUntil;
  const plan = `Pendant la pause, rien n'est prévu pour ${first}, rien ne compte comme manqué et l'app ne relance pas.`;
  const seen = already ? `${cap1(first)} voit ${until ? "la nouvelle date" : "que la pause n'a plus de date"} dans son app, et un mot s'ajoute à votre fil.`
    : `${cap1(first)} voit la pause${until ? " et la date de reprise" : ""} dans son app, et un mot s'ajoute à votre fil.`;
  const program = !prog || prog.over || !isKey(prog.endsOn) ? ""
    : until && until > prog.endsOn ? `Son programme se termine le ${fmtShort(prog.endsOn)}, pendant la pause : à la reprise, tu choisiras la suite.`
    : endDot(`La pause ne rallonge pas son programme : il se termine toujours le ${fmtShort(prog.endsOn)}`);
  return { plan, seen, money: pauseMoneyText(next, today, { future: true }), program };
}
/** @param {string} s */
const cap1 = s => (s ? s[0].toUpperCase() + s.slice(1) : s);

/**
 * « Mettre en pause le suivi » : jour de reprise (1 semaine, 2 semaines, 1 mois, autre date, sans date). Déjà en
 * pause : changer la date de reprise. La feuille dit ce que la pause change (planning, ce que voit l'élève, argent).
 * @param {{ w: World, client: Client, now: number, onClose: () => void }} props
 */
export function PauseSheet({ w, client, now, onClose }) {
  const toast = useToast();
  const first = client.firstName || "ton élève";
  const today = todayOf(client, now);
  const already = client.status === "en_pause";
  const kept = already && isKey(client.pausedUntil) && /** @type {string} */ (client.pausedUntil) > today ? /** @type {string} */ (client.pausedUntil) : "";
  const [pick, setPick] = useState(/** @type {string} */ (already ? (kept ? "date" : "aucune") : "14"));
  const [date, setDate] = useState(kept || addDays(today, 21));
  const until = resumeDay(pick, date, today);
  const ok = until === null || (isKey(until) && until > today);
  const said = pauseSheetText(client, ok ? until : null, today, programProgress(w, client.id, now));
  const [closing, setClosing] = useState(false);
  const go = () => {
    if (!ok || closing) return;
    const token = store.update(already ? `Reprise ${deNom(first)} déplacée` : `Pause du suivi ${deNom(first)}`, x => setClientStatus(x, { clientId: client.id, status: "en_pause", until }, Date.now()));
    if (!token) { onClose(); return; }
    haptic("success");
    // Un second toucher (60 à 300 ms) tombe sur la feuille encore là, boutons inactifs : jamais sur l'écran dessous
    // (barre d'onglets, « Annuler » du message qui suit).
    setClosing(true);
    setTimeout(() => { onClose(); confirmDone(token); }, TAP_GUARD_MS);
  };
  /** @param {World} token */
  const confirmDone = token => {
    const done = already ? (until ? `Reprise ${deNom(first)} prévue le ${fmtLong(until)}.` : `Plus de date de reprise pour ${first} : tu reprendras depuis sa fiche.`)
      : until ? `Suivi ${deNom(first)} en pause jusqu'au ${fmtLong(until)} : la file te le rappellera ce jour-là.` : `Suivi ${deNom(first)} en pause : rien de prévu, aucune relance.`;
    toast(done, { tone: "ok", undo: () => store.revert(token) });
  };
  return html`<${Sheet} open=${true} onClose=${onClose} title=${already ? `Reprise du suivi ${deNom(first)}` : `Mettre en pause le suivi ${deNom(first)}`}
      footer=${html`<${Button} kind="secondary" disabled=${closing} onClick=${onClose}>Annuler<//><${Button} kind="primary" icon=${already ? "calendar" : "pause"} disabled=${!ok || closing} onClick=${go}>${already ? "Enregistrer" : "Mettre en pause"}<//>`}>
    <div class="stack ca-scope" style="--gap:14px">
      <p class="small sub" style="margin:0">${said.plan} ${said.seen}</p>
      <div class="ca-wrapchips"><${Chips} label="Reprise prévue">
        ${PAUSES.map(p => html`<${Chip} key=${p.id} pressed=${pick === p.id} onClick=${() => setPick(p.id)}>${p.label}<//>`)}
      <//></div>
      ${pick === "date" && html`<${Field} label="Reprise le" error=${ok ? null : "Choisis un jour après aujourd'hui."}>
        <${DateInput} value=${date} onInput=${setDate} min=${addDays(today, 1)} label="Jour de reprise" />
      <//>`}
      <p class="small" style="margin:0">${until && ok ? `Reprise prévue le ${fmtLong(until)} : ce jour-là, une carte « À traiter » te propose de reprendre.` : until ? "" : "Sans date : tu reprendras quand tu voudras, depuis sa fiche."}</p>
      ${said.program && (ok || !until) && html`<p class="small ca-pause-money" style="margin:0"><${Icon} name="calendar" class="ca-inline" />${said.program}</p>`}
      ${said.money && (ok || !until) && html`<p class="small ca-pause-money" style="margin:0"><${Icon} name="wallet" class="ca-inline" />${said.money}</p>`}
    </div>
  <//>`;
}

/**
 * « Terminer le suivi » : confirmation, dernier message prérempli (envoyé seulement si coché), dossier à exporter.
 * Invitation jamais ouverte : seulement la confirmation.
 * @param {{ w: World, client: Client, now: number, waiting: boolean, onClose: () => void }} props
 */
export function EndSheet({ w, client, now, waiting, onClose }) {
  const toast = useToast();
  const first = client.firstName || "ton élève";
  const today = todayOf(client, now);
  const [say, setSay] = useState(!waiting);
  const [text, setText] = useState(() => farewellText(client.provisionalName ? "" : client.firstName || "", client.since, today));
  const [busy, setBusy] = useState(false);
  const msg = cleanText(text, 2000);
  const unpaid = paymentsOf(client).filter(p => p.status !== "paye").length;
  const go = () => {
    const t = Date.now();
    const sends = say && !waiting && !!msg;
    const token = store.update(`Fin du suivi ${deNom(first)}`, x => {
      const n = sends ? sendMessage(x, { clientId: client.id, from: "coach", kind: "texte", text: msg }, t) : x;
      return setClientStatus(n, { clientId: client.id, status: "termine" }, t);
    });
    onClose();
    if (!token) return;
    haptic("success");
    toast(waiting ? `Invitation ${deNom(first)} retirée.` : `Suivi ${deNom(first)} terminé${sends ? ", ton dernier message est parti" : ""} : son historique reste consultable.`,
      { tone: "ok", undo: () => store.revert(token) });
  };
  const dossier = async () => {
    if (busy) return;
    setBusy(true);
    const name = await exportDossier(w, client);
    setBusy(false);
    if (name) { haptic("success"); toast(`Dossier prêt : ${name}.`, { tone: "ok", icon: "download" }); }
  };
  return html`<${Sheet} open=${true} onClose=${onClose} title=${waiting ? `Retirer l'invitation ${deNom(first)} ?` : `Terminer le suivi ${deNom(first)} ?`}
      footer=${html`<div class="ca-foot-wrap"><${Button} kind="secondary" onClick=${onClose}>Annuler<//><${Button} kind="danger" icon="circle-x" onClick=${go}>${waiting ? "Retirer l'invitation" : say && msg ? "Envoyer et terminer" : "Terminer le suivi"}<//></div>`}>
    <div class="stack ca-scope" style="--gap:14px">
      <p class="small sub" style="margin:0">${waiting ? `${first} n'a pas encore ouvert son lien : son invitation ne sert plus. Annulable juste après.`
        : `Plus de séances prévues, de bilans ni de relances. Son historique reste dans sa fiche, et tu peux reprendre le suivi plus tard.${unpaid ? ` ${plural(unpaid, "paiement encore en attente", "paiements encore en attente")} : ${unpaid > 1 ? "ils restent" : "il reste"} dans Activité.` : ""}`}</p>
      ${!waiting && html`<${List}>
        <${ToggleRow} title="Un dernier message" checked=${say} onChange=${setSay}
          sub=${say ? "Relis-le : il part dans votre fil quand tu termines." : "Rien ne part : le suivi se termine sans message."} />
      <//>`}
      ${!waiting && say && html`<${Field} label="Ton dernier message">
        <${TextArea} value=${text} onInput=${setText} rows=${4} maxLength=${2000} label="Ton dernier message" />
      <//>`}
      ${!waiting && html`<${List}>
        <${Row} icon="file-text" tone="neutral" title="Exporter son dossier" sub="Texte lisible, sans tes notes privées."
          right=${busy ? html`<span class="small muted">…</span>` : undefined} onClick=${dossier} />
      <//>`}
    </div>
  <//>`;
}
