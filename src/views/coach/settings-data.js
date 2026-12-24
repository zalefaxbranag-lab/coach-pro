// @ts-check
/* Moi › Mes données : sauvegarde complète (un fichier, photos et notes vocales comprises), restauration avec aperçu et
   accord, dossier d'une seule personne (dans sa fiche), et, dans la démo, repartir de zéro. Vrai espace : tout est déjà gardé en
   ligne ; le fichier est une copie, et rien ne se restaure par-dessus (les élèves écrivent en même temps). */
import { html, useState } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { store, logError } from "../../lib/store.js";
import { fmtLong } from "../../lib/dates.js";
import { saveText } from "../../lib/csv.js";
import { haptic } from "../../lib/haptics.js";
import * as E from "../../engine/index.js";
import { Collapsible, List, Row } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast, useConfirm } from "../../ui/screen.js";
import { makeDemo } from "../shared/spaces.js";
import { nb } from "./activity-data.js";
import { coachBackup, coachBackupName, validateCoachBackup, backupCounts, MAX_COACH_BACKUP_BYTES } from "./settings-backup.js";
import { buildFile, mediaOf } from "../shared/backup-file.js";
import { SaveSheet, useRestore } from "../shared/backup-ui.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Coach} Coach */

/** Ce que la restauration dit d'une sauvegarde de coach. @type {import("../shared/backup-ui.js").BackupKind} */
const RESTORE = {
  check: raw => { const r = validateCoachBackup(raw); return "why" in r ? { ...r, why: nb(r.why) } : r; },
  say: r => nb(`Sauvegarde${r.savedAt ? ` du ${fmtLong(r.savedAt)} ${r.savedAt.slice(0, 4)}` : ""} : ${backupCounts(r, (r.world.coach && r.world.coach.word) || "élève")}`),
  tail: "Elle remplace tout ce qui est sur cet appareil, côté coach. Pense à faire une sauvegarde d'abord si tu veux garder l'état actuel.",
  maxPlain: MAX_COACH_BACKUP_BYTES,
};
const spin = () => html`<${Icon} name="loader-circle" class="spin" />`;

/** @param {{ base: string, w: World, coach: Coach }} props */
export function DataPage({ base, w, coach }) {
  const nav = useNav();
  const toast = useToast();
  const confirm = useConfirm();
  const [busy, setBusy] = useState(/** @type {''|'json'|'reset'} */ (""));
  // Photos et notes vocales comprises (VE-08) : le fichier se prépare dans une feuille (instant du toucher).
  const [saving, setSaving] = useState(0);
  const restoring = useRestore({ kind: RESTORE, onDone: () => nav.go(base, { replace: true }) });
  const presenting = nav.root !== "/", real = w.ns === "pro";
  const word = coach.word || "élève", words = `${word}s`;

  // Sauvegarde complète : un fichier qui se restaure ici (« Restaurer »), sur ce téléphone ou un autre.
  const save = async () => {
    if (busy) return;
    const t = Date.now();
    if (mediaOf(store.get()).length) { haptic("tap"); setSaving(t); return; }
    setBusy("json");
    try {
      const name = coachBackupName(t, E.coachTzOf(w));
      const res = await saveText(name, JSON.stringify(coachBackup(store.get(), t)), "application/json");
      if (res !== "annule") { haptic("success"); saved(name); }
    } catch (e) {
      logError("export-json", e);
      toast("La sauvegarde n'a pas pu se faire. Réessaie.", { tone: "danger" });
    } finally { setBusy(""); }
  };
  /** @param {string} name */
  const saved = name => toast(nb(`Sauvegarde prête : ${name}. Garde-la en lieu sûr.`), { tone: "ok", icon: "download" });
  const reset = async () => {
    const ok = await confirm({ title: "Repartir de zéro ?", text: `La démo revient à son état de départ : tes changements sont effacés. Ton nom et ta couleur restent.`, confirmLabel: "Repartir de zéro", danger: true });
    if (!ok) return;
    setBusy("reset");
    try {
      await makeDemo();
      haptic("success");
      toast("Démo remise à zéro.", { tone: "ok" });
      nav.go(base, { replace: true });
    } catch (e) {
      logError("reinitialiser", e);
      toast("La démo n'a pas pu être recréée. Réessaie.", { tone: "danger" });
      setBusy("");
    }
  };

  return html`
    ${real && html`<p class="sub cc-page-lead">Tout est déjà gardé en ligne, chiffré : rien à faire. Un téléphone perdu ne perd rien.</p>`}
    <${List}>
      <${Row} icon="download" title=${real ? "En garder une copie" : "Sauvegarder"} sub="Tout, dans un fichier à garder." right=${busy === "json" ? spin() : undefined} onClick=${save} />
      ${!presenting && !real && html`<${Row} icon="upload" title="Restaurer" sub="Depuis un fichier, avec ton accord."
        right=${restoring.busy ? spin() : undefined} onClick=${() => { if (!busy) restoring.pick(); }} />`}
    <//>
    <${List}>
      <${Row} icon="file-text" tone="neutral" title=${`Le dossier d'un ${word}`} sub="Dans sa fiche, bouton « ⋯ »." onClick=${() => nav.go(`${base}/eleves`)} />
      ${store.ns === "demo" && html`<${Row} icon="rotate-ccw" tone="warn" title="Repartir de zéro" sub="La démo d'origine, à ton nom."
        right=${busy === "reset" ? spin() : undefined} onClick=${reset} />`}
    <//>
    <${Collapsible} title=${real ? "Ce que contient la copie" : "Ce que contient la sauvegarde"}>
      <p class="small sub cc-lead">${nb(`Tes ${words}, programmes, messages (photos et notes vocales comprises), paiements et notes. ${real ? "" : "Elle se restaure ici ou sur un autre téléphone, et remplace alors ce qui est sur l'appareil, après ta confirmation. "}Le dossier d'un ${word} (séances, bilans, messages, paiements) se lit, lui, comme un texte.`)}</p>
    <//>
    ${!presenting && restoring.view}
    ${saving > 0 && html`<${SaveSheet} title="Ta sauvegarde complète" name=${coachBackupName(saving, E.coachTzOf(w))}
      make=${(/** @type {(done: number, total: number) => void} */ onStep) => buildFile(coachBackup(store.get(), saving), mediaOf(store.get()), onStep)}
      lines=${[nb(`${w.clients.length} ${w.clients.length > 1 ? words : word}, programmes, messages, paiements et notes.`)]}
      hint=${nb(`Garde-la en lieu sûr : elle contient tout le suivi de tes ${words}.`)}
      onSaved=${() => saved(coachBackupName(saving, E.coachTzOf(w)))} onClose=${() => setSaving(0)} />`}`;
}
