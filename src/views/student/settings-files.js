// @ts-check
/* « Mes données » : enregistrer sur le téléphone le document lisible, le fichier technique, la sauvegarde (solo) ou ses
   photos, et la feuille « Effacer mes données » (solo). Avec des photos ou des notes vocales, le fichier se prépare dans
   une feuille qui dit ce qu'il contient et son poids (VE-08, shared/backup-ui.js) ; sinon il s'enregistre tout de suite. */
import { html, useState } from "../../lib/html.js";
import { logError } from "../../lib/store.js";
import { fmtLong } from "../../lib/dates.js";
import { joinFr, plural } from "../../lib/format.js";
import { haptic } from "../../lib/haptics.js";
import * as E from "../../engine/index.js";
import { Button, Notice } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { useToast } from "../../ui/screen.js";
import { backupMark, countMedia, lastBackup, mediaOf, mediaText, noteBackup, saveFile } from "../shared/backup-file.js";
import { PhotosSheet, SaveSheet } from "../shared/backup-ui.js";
import { backupFile, backupFileName, documentFile, exportFile, exportFileName, myDataExport, myDataHtml, readableFileName, soloBackup } from "./settings-data.js";
import { transferFile, transferFileName } from "../shared/transfer.js";
import { NB } from "./settings-words.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../shared/backup-file.js").LastBackup} LastBackup */
/** @typedef {import("../shared/backup-file.js").Load} Load */
/** « complet » : la sauvegarde d'un élève invité (tout ce qui est sur ce téléphone, relu depuis l'accueil). @typedef {'sauvegarde'|'complet'|'document'|'technique'} FileKind */

/** Ce que l'élève a sur ce téléphone, en nombres. @param {World} w @param {string} clientId */
export function ownCounts(w, clientId) {
  const days = E.daysOf(w, clientId) || {}, keys = Object.keys(days);
  return { days: keys.length, sessions: keys.reduce((n, k) => n + (days[k].sessions || []).filter(l => l && E.countsForAgenda(l)).length, 0), ...countMedia(mediaOf(w, clientId)) };
}

/** « 42 journées notées, 18 séances faites » : ce qui vaut zéro ne se dit pas. @param {{ days: number, sessions: number }} o */
const countWords = o => [o.days ? plural(o.days, "journée notée", "journées notées") : "", o.sessions ? plural(o.sessions, "séance faite", "séances faites") : ""].filter(Boolean);

/* ================= Enregistrer ================= */

/** Les fichiers : leur nom, le titre de la feuille, ce qu'on en dit. */
const FILES = {
  complet: { name: (/** @type {number} */ at) => transferFileName(at), title: "Ta sauvegarde", word: "Sauvegarde", e: "e", refus: "La sauvegarde" },
  sauvegarde: { name: backupFileName, title: "Ta sauvegarde", word: "Sauvegarde", e: "e", refus: "La sauvegarde" },
  document: { name: readableFileName, title: "Ton suivi, à lire ou imprimer", word: "Document", e: "", refus: "L'export" },
  technique: { name: exportFileName, title: "Tes données, pour une autre app", word: "Fichier", e: "", refus: "L'export" },
};
/** « Sauvegarde enregistrée : … » ; par la feuille de partage, on ne sait pas où elle est allée : « prête ». @param {FileKind} what @param {string} name @param {string} how */
const savedText = (what, name, how) => `${FILES[what].word} ${how === "partage" ? "prêt" : "enregistré"}${FILES[what].e}${NB}: ${name}${what === "document" ? ". Il s'ouvre dans ton navigateur." : ""}`;

/** Le fichier et ses photos. @param {FileKind} what @param {World} w @param {Client} me @param {number} at @param {(done: number, total: number) => void} onStep */
const fileOf = (what, w, me, at, onStep) => (what === "complet" ? transferFile(at, onStep) : what === "sauvegarde" ? backupFile(w, at, onStep) : what === "document" ? documentFile(w, me.id, at, E.tzOf(me), onStep) : exportFile(w, me.id, at, onStep));
/** Le même, sans photo : du texte. @param {FileKind} what @param {World} w @param {Client} me @param {number} at */
const textOf = (what, w, me, at) => (what === "document" ? myDataHtml(w, me.id, at, E.tzOf(me)) || "" : JSON.stringify(what === "sauvegarde" ? soloBackup(w, at) : myDataExport(w, me.id, at), null, 2));

/**
 * `save(w, me, quoi)` au toucher ; `view` est à poser dans l'écran. « photos » : les photos seules, dans le téléphone.
 * @returns {{ save: (w: World, me: Client, what: FileKind|'photos') => void, view: any }}
 */
export function useDataFiles() {
  const toast = useToast();
  const [open, setOpen] = useState(/** @type {{ what: FileKind|'photos', w: World, me: Client, at: number }|null} */ (null));
  /** @param {FileKind} what @param {string} name @param {string} how @param {number} at @param {Load|null} load */
  const done = (what, name, how, at, load) => {
    if (what === "sauvegarde" || what === "complet") noteBackup({ ...backupMark(at, load), full: what === "complet" });
    toast(savedText(what, name, how), { tone: "ok", icon: "download" });
  };
  /** @param {World} w @param {Client} me @param {FileKind|'photos'} what */
  const save = async (w, me, what) => {
    const at = Date.now();
    if (what === "photos" || what === "complet" || mediaOf(w, me.id).length) { haptic("tap"); setOpen({ what, w, me, at }); return; }
    const f = FILES[what], name = f.name(at, E.tzOf(me));
    const how = await saveFile(name, new Blob([textOf(what, w, me, at)], { type: `${what === "document" ? "text/html" : "application/json"};charset=utf-8` }))
      .catch(e => { logError("mes-donnees", e); return "refus"; });
    if (how === "refus") toast(`${f.refus} n'a pas pu se faire sur cet appareil.`, { tone: "danger" });
    else if (how !== "annule") done(what, name, how, at, null);
  };
  const close = () => setOpen(null);
  if (!open) return { save, view: null };
  const { what, w, me, at } = open;
  if (what === "photos") return { save, view: html`<${PhotosSheet} list=${mediaOf(w, me.id)} onClose=${close} />` };
  const own = ownCounts(w, me.id), name = FILES[what].name(at, E.tzOf(me)), yours = own.photos ? (own.photos > 1 ? "tes photos" : "ta photo") : own.vocaux ? "tes notes vocales" : "";
  return { save, view: html`<${SaveSheet} key=${`${what}-${at}`} name=${name} title=${FILES[what].title}
    lines=${[`Ton programme et tout ton suivi${countWords(own).length ? `${NB}: ${countWords(own).join(", ")}` : ""}.`]}
    hint=${what === "sauvegarde" || what === "complet" ? `Range-la ailleurs que sur ce téléphone${NB}: iCloud, Drive, ou un e-mail à toi-même. ${what === "complet"
        ? `Sur un nouveau téléphone, ouvre l'app, touche «${NB}J'ai un coach${NB}», puis «${NB}J'ai une sauvegarde${NB}»${NB}: tu retrouves tout.` : "Sur un nouveau téléphone, c'est elle qui remet tout."} ${yours ? `Elle contient ${yours}${NB}: garde-la` : "Garde-la"} pour toi.`
      : `Il contient ${yours} et tout ton suivi${NB}: garde-le pour toi.`}
    make=${(/** @type {(done: number, total: number) => void} */ onStep) => fileOf(what, w, me, at, onStep)}
    onSaved=${(/** @type {string} */ how, /** @type {Load} */ load) => done(what, name, how, at, load)} onClose=${close} />` };
}

/* ================= Effacer (solo) ================= */

/**
 * « Dernière sauvegarde : lundi 21 décembre, avec 10 photos. », ou qu'il n'y en a pas. `next` : ce qu'il faut encore faire
 * pour ne rien perdre (« sauvegarde » : jamais faite, ou vieille ; « photos » : trop lourdes pour le fichier ; "" : tout y
 * est). Pur : la sauvegarde et le jour arrivent en argument.
 * @param {LastBackup|null} last @param {{ photos: number, vocaux: number }} own @param {string} today @param {string} tz
 * @returns {{ text: string, more: string, next: 'sauvegarde'|'photos'|'' }}
 */
export function backupLine(last, own, today, tz) {
  if (!last) return { text: "Tu n'as pas encore fait de sauvegarde sur ce téléphone.", more: "", next: "sauvegarde" };
  const day = E.todayOf(/** @type {any} */ ({ timezone: tz }), last.at), inside = mediaText(last);
  const old = day !== today || own.photos + own.vocaux > last.all, what = own.vocaux ? "photo ou note vocale" : "photo";
  return {
    text: `Dernière sauvegarde${NB}: ${day === today ? "aujourd'hui" : fmtLong(day)}${inside ? `, avec ${inside}` : own.photos ? ", sans photo" : ""}.`,
    more: old ? "Ce que tu as noté depuis n'y est pas." : last.left ? `${last.left > 1 ? `${last.left} ${own.vocaux ? "photos ou notes vocales" : "photos"}, trop lourdes, n'y sont pas` : `Une ${what}, trop lourde, n'y est pas`}.` : "",
    next: old ? "sauvegarde" : last.left ? "photos" : "",
  };
}

/** Rien n'existe ailleurs : effacer sans sauvegarde, c'est pour de bon ; la feuille le dit, et la propose d'abord.
 * @param {{ w: World, me: Client, now: number, onBackup: () => void, onPhotos: () => void, onWipe: () => Promise<void>, onClose: () => void }} p */
export function WipeSheet({ w, me, now, onBackup, onPhotos, onWipe, onClose }) {
  const [busy, setBusy] = useState(false);
  const wipe = () => { if (!busy) { setBusy(true); onWipe(); } };
  const own = ownCounts(w, me.id), line = backupLine(lastBackup(), own, E.todayOf(me, now), E.tzOf(me));
  const parts = ["Ton programme", "tes réglages", ...countWords(own), mediaText(own)].filter(Boolean);
  const action = line.next === "sauvegarde" ? html`<${Button} kind="secondary" size="s" icon="file-up" onClick=${onBackup}>Faire une sauvegarde d'abord<//>`
    : line.next === "photos" ? html`<${Button} kind="secondary" size="s" icon="image" onClick=${onPhotos}>Enregistrer mes photos<//>` : null;
  return html`<${Sheet} open=${true} onClose=${onClose} dismissable=${!busy} title=${`Effacer toutes tes données${NB}?`}
    footer=${html`<${Button} kind="secondary" disabled=${busy} onClick=${onClose}>Annuler<//><${Button} kind="danger" icon="trash-2" loading=${busy} onClick=${wipe}>Tout effacer<//>`}>
    <div class="stack" style="--gap:14px">
      <p class="sub sa-p">${`${joinFr(parts)} seront supprimés de ce téléphone. C'est définitif${NB}: seule une sauvegarde les ramènera.`}</p>
      <${Notice} tone=${line.next ? "warn" : "ok"} icon=${line.next ? "triangle-alert" : "circle-check"} action=${action}>${[line.text, line.more].filter(Boolean).join(" ")}<//>
    </div>
  <//>`;
}
