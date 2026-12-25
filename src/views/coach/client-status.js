// @ts-check
/* Fiche élève › menu « ⋯ » : mettre en pause avec un jour de reprise (la file le rappelle ce jour-là), terminer le
   suivi après confirmation (dernier message prérempli, à relire ou à ne pas envoyer ; dossier lisible à garder), et
   exporter le dossier d'un élève. Les deux feuilles disent d'abord les séances pas encore notées (RC-08) ; celle de la fin, ce que
   l'élève a déjà payé et qui n'est pas fait (RC-09). Tout reste annulable. */
import { html, useState } from "../../lib/html.js";
import { store, logError } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { addDays, diffDays, fmtLong, fmtShort, isKey } from "../../lib/dates.js";
import { cleanText, plural, eur } from "../../lib/format.js";
import { saveText } from "../../lib/csv.js";
import { setClientStatus, sendMessage, todayOf, coachTzOf, programProgress, endDot, daysOf, rulesOf, repriseOf, repriseCut, billOver, forfaitUsage, forfaitUnit, studentAway, shownName, prepaidOf, prepaidText } from "../../engine/index.js";
import { askedEarly, askedEarlyText, inviteToSend } from "../../engine/index.js";
import { alreadyPaid, dropInvite } from "./invite-data.js";
import { willRead } from "./away.js";
import { isLinked } from "../../lib/link.js";
import { Button, Chip, Chips, Field, Notice, TextArea, ToggleRow, List, Row } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { DateInput } from "./client-admin.js";
import { deNom } from "./queue-logic.js";
import { tonMot } from "../../lib/elision.js";
import { paymentsOf, pauseMoneyText } from "./activity-data.js";
import { clientDossier, dossierName } from "./settings-backup.js";
import { MoneyRow, UnnotedFirst } from "./money-parts.js";
import { unnotedNote, stillUnnoted, uncountedNote, uncountedAlone } from "./money-words.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */

/** Version courte choisie par l'élève, faute de temps (`log.short`) : les mêmes mots partout chez le coach. */
export const SHORT_SAID = "version courte, faute de temps";
/**
 * Après un geste qui change le suivi (pause, reprise), le temps pendant lequel un second toucher involontaire (60 à
 * 300 ms) est absorbé : il ne tombe jamais sur ce qui apparaît dessous.
 */
export const TAP_GUARD_MS = 400;

/** Reprises proposées (en jours) ; « date » : un jour au choix ; « aucune » : sans date. */
const PAUSES = /** @type {const} */ ([
  { id: "7", label: "Reprise dans 1 semaine", days: 7 }, { id: "14", label: "Reprise dans 2 semaines", days: 14 }, { id: "30", label: "Reprise dans 1 mois", days: 30 },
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
 * (échéances suspendues jusqu'à la reprise prévue, la suivante demandée ; paiements en attente toujours dus), le
 * programme, qui attend l'élève (`prog` : `E.programProgress`, aujourd'hui) : la même semaine à la reprise, une fin
 * repoussée d'autant, le cycle suivant aussi ; et le retour, allégé après deux semaines sans séance (`rep` :
 * `E.repriseOf` au jour de la reprise, null si la règle du coach n'allège pas).
 * @param {Client} client @param {string|null} until reprise prévue (null : sans date) @param {string} today
 * @param {{ week: number, weeks: number, endsOn: string, daysLeft: number, over: boolean, paused?: boolean }|null} [prog]
 * @param {{ days: number }|null} [rep] @param {string} [who] sans prénom connu : le mot du coach (`tonMot`)
 * @returns {{ plan: string, seen: string, money: string, program: string, back: string }}
 */
export function pauseSheetText(client, until, today, prog = null, rep = null, who = "ton élève") {
  const first = (!client.provisionalName && client.firstName) || who;
  const already = client.status === "en_pause";
  /** @type {Client} */
  const next = { ...client, status: "en_pause", pausedOn: already && isKey(client.pausedOn) ? client.pausedOn : today };
  if (until) next.pausedUntil = until; else delete next.pausedUntil;
  const plan = `Pendant la pause, rien n'est prévu pour ${first}, rien ne compte comme manqué et l'app ne relance pas.`;
  const seen = already ? `${cap1(first)} voit ${until ? "la nouvelle date" : "que la pause n'a plus de date"} dans son app, et un mot s'ajoute à vos messages.`
    : `${cap1(first)} voit la pause${until ? " et la date de reprise" : ""} dans son app, et un mot s'ajoute à vos messages.`;
  return { plan, seen, money: pauseMoneyText(next, today, { future: true }), program: programWaits(client, until, today, prog),
    back: !rep ? "" : until ? `À la reprise, la première semaine est allégée : une série de moins, charges −${Math.round(repriseCut(rep.days) * 100)} %. Elles remontent ensuite de séance en séance.`
      : "Après deux semaines ou plus sans séance, sa première semaine sera allégée, puis ses charges remonteront de séance en séance." };
}
/**
 * Le programme pendant la pause : il attend. « Son programme attend : semaine 6 sur 10 à la reprise, fin le mar. 2 févr. au
 * lieu du mar. 19 janv. » ; sans date de reprise, « sa fin recule d'autant » ; le cycle suivant déjà prévu recule aussi.
 * @param {Client} client @param {string|null} until @param {string} today
 * @param {{ week: number, weeks: number, endsOn: string, daysLeft: number, over: boolean, paused?: boolean }|null} prog
 */
function programWaits(client, until, today, prog) {
  if (!prog || prog.over || !isKey(prog.endsOn)) return "";
  const nx = client.nextProgram;
  const head = `Son programme attend : semaine ${prog.week} sur ${prog.weeks} à la reprise`;
  if (!until) return `${head}, sa fin recule d'autant.${nx ? " Le cycle suivant attend aussi." : ""}`;
  // Jours de suivi qui restent, aujourd'hui compris (il devient un jour de pause) : la fin se recompte depuis la reprise.
  const left = prog.paused ? prog.daysLeft : prog.daysLeft + 1;
  const end = addDays(until, left - 1);
  const was = prog.paused || end === prog.endsOn ? "" : ` au lieu du ${fmtShort(prog.endsOn)}`;
  const wait = nx ? nx.wait ?? Math.max(0, diffDays(today, nx.startsOn)) : 0;
  return `${endDot(`${head}, fin le ${fmtShort(end)}${was}`)}${nx ? ` ${endDot(`Le cycle suivant commencera le ${fmtShort(addDays(until, wait))}`)}` : ""}`;
}
/** @param {string} s */
const cap1 = s => (s ? s[0].toUpperCase() + s.slice(1) : s);

/**
 * « Mettre en pause le suivi » : jour de reprise (1 semaine, 2 semaines, 1 mois, autre date, sans date). Déjà en
 * pause : changer la date de reprise. La feuille dit ce que la pause change (planning, ce que voit l'élève, argent), et les
 * séances pas encore notées : `onLog` les ouvre, la feuille reste dessous.
 * @param {{ w: World, client: Client, now: number, onClose: () => void, onLog?: (date: string) => void }} props
 */
export function PauseSheet({ w, client, now, onClose, onLog }) {
  const toast = useToast();
  const first = shownName(w, client) || "ton élève"; // deux élèves au même prénom : l'initiale du nom (RC-12)
  const today = todayOf(client, now);
  const already = client.status === "en_pause";
  const kept = already && isKey(client.pausedUntil) && /** @type {string} */ (client.pausedUntil) > today ? /** @type {string} */ (client.pausedUntil) : "";
  const [pick, setPick] = useState(/** @type {string} */ (already ? (kept ? "date" : "aucune") : "14"));
  const [date, setDate] = useState(kept || addDays(today, 21));
  const until = resumeDay(pick, date, today);
  const ok = until === null || (isKey(until) && until > today);
  // Retour après deux semaines ou plus sans séance : allégé (règle du coach). Sans date de reprise, on le dit au conditionnel.
  const rep = rulesOf(w, client.id).reprise === "meme" ? null : until && ok ? repriseOf(daysOf(w, client.id), until) : { days: 14 };
  const said = pauseSheetText(client, ok ? until : null, today, programProgress(w, client.id, now), rep, tonMot(w)), note = already ? null : unnotedNote(w, client, now);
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
      : until ? `Suivi ${deNom(first)} en pause jusqu'au ${fmtLong(until)} : « Aujourd'hui » te le rappellera ce jour-là.` : `Suivi ${deNom(first)} en pause : rien de prévu, aucune relance.`;
    toast(`${done}${stillUnnoted(note)}`, { tone: "ok", undo: () => store.revert(token) });
  };
  return html`<${Sheet} open=${true} onClose=${onClose} title=${already ? `Reprise du suivi ${deNom(first)}` : `Mettre en pause le suivi ${deNom(first)}`}
      footer=${html`<${Button} kind="secondary" disabled=${closing} onClick=${onClose}>Annuler<//><${Button} kind="primary" icon=${already ? "calendar" : "pause"} disabled=${!ok || closing} onClick=${go}>${already ? "Enregistrer" : "Mettre en pause"}<//>`}>
    <div class="stack ca-scope" style="--gap:14px">
      <${UnnotedFirst} note=${note} onLog=${closing ? undefined : onLog} />
      <p class="small sub" style="margin:0">${said.plan} ${willRead(w, client, said.seen, first)}</p>
      <div class="ca-wrapchips"><${Chips} label="Reprise prévue">
        ${PAUSES.map(p => html`<${Chip} key=${p.id} pressed=${pick === p.id} onClick=${() => setPick(p.id)}>${p.label}<//>`)}
      <//></div>
      ${pick === "date" && html`<${Field} label="Reprise le" error=${ok ? null : "Choisis un jour après aujourd'hui."}>
        <${DateInput} value=${date} onInput=${setDate} min=${addDays(today, 1)} label="Jour de reprise" />
      <//>`}
      <p class="small" style="margin:0">${until && ok ? `Reprise prévue le ${fmtLong(until)} : ce jour-là, « Aujourd'hui » te propose de reprendre.` : until ? "" : "Sans date : tu reprendras quand tu voudras, depuis sa fiche."}</p>
      ${said.program && (ok || !until) && html`<p class="small ca-pause-money" style="margin:0"><${Icon} name="calendar" class="ca-inline" />${said.program}</p>`}
      ${said.back && (ok || !until) && html`<p class="small ca-pause-money" style="margin:0"><${Icon} name="dumbbell" class="ca-inline" />${said.back}</p>`}
      ${said.money && (ok || !until) && html`<p class="small ca-pause-money" style="margin:0"><${Icon} name="wallet" class="ca-inline" />${said.money}</p>`}
    </div>
  <//>`;
}

/**
 * « Terminer le suivi » : ce qui reste à régler d'abord (séances pas notées, argent des deux côtés), dernier message prérempli
 * (envoyé seulement si coché), dossier à exporter. Invitation jamais ouverte : la confirmation, et ce qui est déjà payé.
 * @param {{ w: World, client: Client, now: number, waiting: boolean, onClose: () => void, onLog?: (date: string) => void, onGone: () => void }} props
 * `onGone` : la fiche n'existe plus (invitation jamais envoyée, retirée).
 */
export function EndSheet({ w, client, now, waiting, onClose, onLog, onGone }) {
  const toast = useToast();
  const first = shownName(w, client) || "ton élève"; // jamais dans le dernier message : l'élève y lit son prénom (RC-12)
  const today = todayOf(client, now);
  const [say, setSay] = useState(!waiting);
  const [text, setText] = useState(() => farewellText(client.provisionalName ? "" : client.firstName || "", client.since, today));
  const [busy, setBusy] = useState(false);
  const msg = cleanText(text, 2000), away = studentAway(w, client);
  const open = paymentsOf(client).filter(p => p.status !== "paye"), unpaid = open.length;
  // Ce que l'élève a déjà payé et qui n'est pas fait (RC-09), et l'inverse : demandé, et pas encore dû.
  const owes = prepaidText(prepaidOf(client, now)), early = askedEarlyText(askedEarly(client, now));
  const note = waiting ? null : unnotedNote(w, client, now), free = waiting ? "" : uncountedNote(uncountedAlone(w, client, now));
  const todo = [early, free ? `${free} Tu peux aussi le faire après.` : ""].filter(Boolean).join(" ");
  // Séances au-delà du forfait : facturées en partant (coché), jamais oubliées en silence (C02) ; décoché, elles sont offertes.
  const f = forfaitUsage(client.billing), owed = f && f.over ? Math.round(f.over * forfaitUnit(client.billing) * 100) / 100 : 0;
  const [charge, setCharge] = useState(true);
  // Jamais envoyée : personne n'a son lien, rien à garder (sauf de l'argent déjà encaissé). Retour à la liste.
  const unsent = waiting && inviteToSend(client, daysOf(w, client.id)), paid = unsent && alreadyPaid(client);
  const go = () => {
    const t = Date.now();
    if (unsent) {
      const gone = store.update(`Invitation ${deNom(first)} retirée`, x => dropInvite(x, client.id, t));
      onClose();
      if (!gone) return;
      haptic("success");
      onGone();
      toast(`Invitation ${deNom(first)} retirée.${paid ? " Ce qui est déjà payé reste dans Paiements." : ""}`, { tone: "ok", undo: () => store.revert(gone) });
      return;
    }
    const sends = say && !waiting && !!msg;
    const token = store.update(`Fin du suivi ${deNom(first)}`, x0 => {
      const x = owed > 0 ? billOver(x0, { clientId: client.id, offer: !charge }, t) : x0;
      const n = sends ? sendMessage(x, { clientId: client.id, from: "coach", kind: "texte", text: msg }, t) : x;
      return setClientStatus(n, { clientId: client.id, status: "termine" }, t);
    });
    onClose();
    if (!token) return;
    haptic("success");
    toast(waiting ? `Invitation ${deNom(first)} retirée.` : `Suivi ${deNom(first)} terminé${sends ? (away ? ", ton dernier message est gardé ici" : ", ton dernier message est parti") : ""} : son historique reste consultable.${owed > 0 && charge ? ` ${eur(owed)} en attente dans Paiements.` : ""}${stillUnnoted(note)}`,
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
      footer=${html`<div class="ca-foot-wrap"><${Button} kind="secondary" onClick=${onClose}>Annuler<//><${Button} kind="danger" icon="circle-x" onClick=${go}>${waiting ? "Retirer l'invitation" : say && msg && !away ? "Envoyer et terminer" : "Terminer le suivi"}<//></div>`}>
    <div class="stack ca-scope" style="--gap:14px">
      <p class="small sub" style="margin:0">${unsent ? `Personne n'a reçu son lien : il ne reste rien de cette invitation${paid ? ", sauf ce qui est déjà payé, gardé dans Paiements" : ""}. Annulable juste après.`
        : waiting && isLinked(w.ns) ? "Son lien ne marchera plus. Annulable juste après."
        : waiting ? `Cette invitation ne compte plus ici. Annulable juste après.${away ? ` Le lien déjà envoyé, lui, marche encore sur son téléphone : préviens ${first} toi-même.` : ""}`
        : `Plus de séances prévues, de bilans ni de relances. Son historique reste dans sa fiche, et tu peux reprendre le suivi plus tard.${unpaid ? ` ${plural(unpaid, "paiement encore en attente", "paiements encore en attente")} : ${unpaid > 1 ? "ils restent" : "il reste"} dans Paiements.` : ""}`}</p>
      ${todo && html`<p class="small sub" style="margin:0">${todo}</p>`}
      <${UnnotedFirst} note=${note} onLog=${onLog} />
      ${owes && html`<${Notice} tone="warn" icon="wallet">${owes} L'app ne rembourse rien : c'est à voir avec ${endDot(first)}<//>`}
      ${owed > 0 && html`<${MoneyRow} icon="clock" tone="warn" title=${`Facturer ${eur(owed)}`} checked=${charge} onChange=${setCharge}
        sub=${`${f && f.over > 1 ? `Ses ${f.over} séances` : "Sa séance"} au-delà du forfait${charge ? ", « en attente » dans Paiements." : f && f.over > 1 ? " : elles ne seront plus demandées." : " : elle ne sera plus demandée."}`} />`}
      ${!waiting && html`<${List}>
        <${ToggleRow} title="Un dernier message" checked=${say} onChange=${setSay}
          sub=${say ? willRead(w, client, `Relis-le : ${first} le lira sur sa page de fin de suivi.`, first) : "Rien ne part : le suivi se termine sans message."} />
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
