// @ts-check
/* Fiche élève : « Programme » (avancement, cycle suivant prévu, séances dépliables, mise à jour depuis le modèle,
   modifier pour l'élève). */
import { html, useState, useMemo } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { fmtShort, dayKey, fmtDuration } from "../../lib/dates.js";
import { programFor, templateOf, propagateTemplate, propagationPreview, tzOf, todayOf, daysOf, rulesOf, programProgress, showLoads, sessionCounts, exercisesWords,
  repriseOf, repriseCut, breakSaid, resumePlanned, sessionsUnseen } from "../../engine/index.js";
import { describeItem, describeBlock, programSummary, sessionMinutes } from "../../domain/program.js";
import { Button, Notice, Empty, ProgressBar, Badge } from "../../ui/components.js";
import { progressText, cycleEnding, deNom } from "./queue-logic.js";
import { NextCycle, nextCycleOf, ChangeList, propagationNote, quote, ConflictChoices, withTake } from "./programs-bits.js";
import { Icon } from "../../ui/icons.js";
import { useReveal } from "../../ui/reveal.js";
import { useToast } from "../../ui/screen.js";
import { useDrafts } from "./editor-drafts.js";
import { ClientRulesCard } from "./client-rules.js";
import { awayTail } from "./away.js";
import { perHandText } from "./editor-plan.js";
import { MaxRow } from "./client-maxes.js";
import { ProgramBack } from "./program-back.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Session} Session */

/** Une séance dépliable. @param {{ s: Session, open: boolean, onToggle: () => void }} props */
function SessionItem({ s, open, onToggle }) {
  const min = sessionMinutes(s);
  const n = exercisesWords(sessionCounts(s)); // « 5 exercices + mobilité », comme chez l'élève (NE-07)
  const id = `ca-ses-${s.id}`, box = useReveal(open, { atMount: false });
  return html`<li class="ca-ses" ref=${box}>
    <button type="button" class="row" aria-expanded=${String(open)} aria-controls=${id} onClick=${() => { haptic("tick"); onToggle(); }}>
      <span class="tile" aria-hidden="true"><${Icon} name="dumbbell" /></span>
      <span class="grow stack" style="--gap:2px"><span class="title wrap-any">${s.name}</span>
        <span class="subline">${[s.focus, min ? fmtDuration(min) : "", n].filter(Boolean).join(" · ")}</span></span>
      <${Icon} name=${open ? "chevron-up" : "chevron-down"} class="chev" />
    </button>
    ${open && html`<div id=${id} class="ca-ses-body">
      ${(s.blocks || []).map(b => html`<div key=${b.id} class="ca-block">
        ${b.type !== "series" && html`<div class="xs strong ca-block-h">${describeBlock(b)}</div>`}
        ${b.type === "texte" && b.text && html`<p class="small pre wrap-any">${b.text}</p>`}
        <ul class="ca-items">
          ${(b.items || []).map(it => html`<li key=${it.id} class="ca-item">
            <span class="small strong wrap-any">${it.name}</span>
            <span class="xs sub tnum">${perHandText(describeItem(it), it.exerciseId) || "—"}</span>
            ${it.note && html`<span class="xs muted wrap-any">${it.note}</span>`}
          </li>`)}
        </ul>
      </div>`)}
      ${s.notes && html`<p class="xs muted pre wrap-any">${s.notes}</p>`}
    </div>`}
  </li>`;
}

/**
 * Avancement du programme (K7) et ce qu'il montre : `newCycle` (fin à 7 jours ou moins, ou dépassée) affiche
 * « Nouveau cycle » et met la barre en alerte (ton « warn », classe `end`) ; `card` : la carte du cycle suivant prévu,
 * qui règle la fin (ni alerte ni bouton, même si le programme actuel est fini). Recalculé du monde à chaque rendu :
 * annuler le cycle prévu fait revenir le bouton.
 * @param {World} w @param {Client} client @param {number} now
 * @returns {{ prog: ReturnType<typeof programProgress>, newCycle: boolean, tone: "warn"|"accent", card: boolean }}
 */
export function programEnd(w, client, now) {
  const prog = programFor(w, client.id) ? programProgress(w, client.id, now) : null;
  const newCycle = cycleEnding(prog, client);
  return { prog, newCycle, tone: newCycle ? "warn" : "accent", card: !!nextCycleOf(w, client.id) };
}

/**
 * Reprise après une coupure, dite au coach à côté de ses charges (engine/reprise.js) : les premières séances sont
 * allégées, il peut choisir d'autres charges. Suivi en pause avec un jour de reprise : la coupure se compte jusque-là.
 * "" : pas de coupure, règle « même charge », ou séances faites sur un autre téléphone (l'app ne sait pas s'il y a eu coupure).
 * @param {World} w @param {Client} client @param {number} now
 */
export function comebackNote(w, client, now) {
  if (client.status === "termine" || rulesOf(w, client.id).reprise === "meme" || sessionsUnseen(w, client)) return "";
  const today = todayOf(client, now);
  const on = resumePlanned(client, today);
  const r = repriseOf(daysOf(w, client.id), on || today);
  if (!r) return "";
  const first = client.firstName || "ton élève";
  const cut = Math.round(repriseCut(r.days) * 100);
  const head = r.back < today ? `${first} a repris après ${breakSaid(r)} : cette première semaine est allégée`
    : `Au retour ${deNom(first)}, après ${breakSaid(r)}, la première semaine est allégée`;
  return `${head} (une série de moins, des charges environ ${cut} % plus basses). Elles remontent ensuite de séance en séance. Pour en choisir d'autres, touche « Modifier pour ${first} ».`;
}

/**
 * Section « Programme ».
 * @param {{ w: World, client: Client, base: string, now: number }} props
 */
export function ProgramSection({ w, client, base, now }) {
  const nav = useNav();
  const toast = useToast();
  const p = programFor(w, client.id);
  const [open, setOpen] = useState(/** @type {string|null} */ (null));
  // Modifications commencées pour l'élève sans être enregistrées (brouillon gardé, CP-35).
  const drafts = useDrafts();
  const first = client.firstName || "ton élève";
  const t = p && p.templateId ? templateOf(w, p.templateId) : null;
  const newer = !!t && (t.version || 1) > (p && p.templateVersion ? p.templateVersion : 0);
  // Ce que la mise à jour change dans le programme en cours (fusion à trois voies), avec les choix faits sur ses
  // conflits (CP-01 : « Garder » le réglage de l'élève par défaut, ou « Prendre » le modèle) ; rien : pas d'encart.
  const [take, setTake] = useState(/** @type {import("./programs-bits.js").Take} */ ({}));
  const { changes, conflicts } = useMemo(() => {
    const x = newer && t && p ? propagationPreview(w, t.id, take, now).find(e => e.clientId === client.id) : null;
    const mine = x ? x.copies.find(c => c.programId === p.id) : null;
    return mine ? { changes: mine.changes, conflicts: mine.conflicts } : { changes: [], conflicts: [] };
  }, [w, newer, t && t.id, p && p.id, client.id, take]);
  // Charges et durées tenues de sa prochaine séance, telles que sa séance les affichera et que l'éditeur les montre
  // (NC-01), pas celles du modèle.
  const today = todayOf(client, now);
  const shown = useMemo(() => (p ? showLoads(w, client.id, p, p, now) : null), [w, p, client.id, today]);
  // Avancement (K7) : « Semaine 6 sur 8 », fin proche ou dépassée, sauf si le cycle suivant est déjà prévu.
  const { prog, newCycle: ending, tone, card } = programEnd(w, client, now);
  // La suite prévue n'est pas redite ici : la carte du cycle suivant est juste dessous.
  const progTxt = progressText(prog, today, false);
  const comeback = comebackNote(w, client, now);
  if (!p) {
    // Pas encore de programme, mais un cycle prévu (début à une date choisie) : sa carte, pas « Choisir un programme ».
    if (card) return html`<${NextCycle} clientId=${client.id} base=${base} />`;
    return html`<${Empty} icon="clipboard-list" title=${`${first} n'a pas encore de programme`} text="Choisis un modèle de ta bibliothèque et adapte-le en deux minutes."
      action=${html`<${Button} kind="primary" icon="plus" onClick=${() => nav.go(`${base}/programmes?pour=${encodeURIComponent(client.id)}`)}>Choisir un programme<//>`} />`;
  }
  const update = () => {
    if (!t) return;
    const at = Date.now();
    // Le programme en cours seulement : celui de l'encart et de sa liste.
    const token = store.update(`Mise à jour du programme ${deNom(first)}`, x => propagateTemplate(x, { templateId: t.id, clientIds: [client.id], programIds: [p.id], take }, at));
    setTake({});
    if (!token) { toast("Le programme est déjà à jour.", { tone: "ok" }); return; }
    haptic("success");
    toast([`Programme ${deNom(first)} mis à jour.`, awayTail(token, [client.id])].filter(Boolean).join(" "), { tone: "ok", undo: () => store.revert(token) });
  };
  return html`<div class="stack" style="--gap:14px">
    <div class="card pad flat">
      <div class="between" style="align-items:flex-start">
        <div class="stack grow" style="--gap:2px">
          <span class="strong wrap-any">${p.name}</span>
          <span class="small sub">${programSummary(p)}${p.weeks && !progTxt ? ` · ${p.weeks} semaines` : ""}</span>
          <span class="xs muted">Version ${p.version || 1} du ${fmtShort(dayKey(p.updatedAt || now, tzOf(client)))}${t ? ` · d'après «\u00a0${t.name}\u00a0»` : ""}</span>
          ${drafts.has(p.id) && html`<span class="cb-draft-badge"><${Badge} tone="warn" icon="pencil">Brouillon non enregistré<//></span>`}
        </div>
      </div>
      ${progTxt && html`<div class=${`stack ca-prog${ending ? " end" : ""}`} style="--gap:6px">
        <div class="between small"><span class="strong">${progTxt}</span>${prog && !prog.over && Number.isFinite(prog.daysLeft) && prog.daysLeft > 0 && html`<span class="xs muted tnum ca-nw">${prog.daysLeft > 1 ? `${prog.daysLeft} jours restants` : "1 jour restant"}</span>`}</div>
        <${ProgressBar} value=${prog.over ? 1 : Math.min(1, prog.week / prog.weeks)} tone=${tone} label=${progTxt} />
      </div>`}
      <div class="ca-row-acts mt12">
        ${ending && html`<${Button} kind="primary" icon="repeat" onClick=${() => nav.go(`${base}/assigner/${encodeURIComponent(p.templateId || p.id)}?eleve=${encodeURIComponent(client.id)}&cycle=1`)}>Nouveau cycle<//>`}
        <${Button} kind="secondary" icon="pencil" onClick=${() => nav.go(`${base}/programme/${encodeURIComponent(p.id)}`)}>Modifier pour ${first}<//>
        <${ProgramBack} w=${w} client=${client} now=${now} />
      </div>
    </div>
    ${comeback && html`<${Notice} tone="info" icon="circle-play" title="Reprise en douceur">${comeback}<//>`}
    <${MaxRow} w=${w} client=${client} now=${now} />
    <${NextCycle} clientId=${client.id} base=${base} />
    ${t && (changes.length > 0 || conflicts.length > 0) && html`<${Notice} tone="info" icon="layers" title="Nouvelle version du modèle"
        action=${html`<${Button} kind="primary" icon="repeat" onClick=${update}>${changes.length ? "Mettre à jour" : "Valider mes choix"}<//>`}>
      <div class="stack" style="--gap:8px">
        <span>${quote(t.name)} a changé. ${propagationNote([{ clientId: client.id, firstName: first, conflicts }])}</span>
        ${changes.length > 0 && html`<${ChangeList} changes=${changes} compact=${true} />`}
        ${conflicts.length > 0 && html`<${ConflictChoices} conflicts=${conflicts} take=${take} first=${first}
          onPick=${(/** @type {any} */ c, /** @type {boolean} */ on) => setTake(x => withTake(x, c, on))} />`}
      </div>
    <//>`}
    <ul class="list ca-sessions">
      ${((shown || p).sessions || []).map(s => html`<${SessionItem} key=${s.id} s=${s} open=${open === s.id} onToggle=${() => setOpen(open === s.id ? null : s.id)} />`)}
    </ul>
    ${p.notes && html`<div class="cb-phead-notes-box">
      <span class="xs cb-phead-lbl"><${Icon} name="message-circle" size=${13} />Consignes pour ${first}</span>
      <p class="small sub pre wrap-any cb-phead-notes">${p.notes}</p>
    </div>`}
    ${p.coachNotes && html`<div class="cb-phead-notes-box is-private">
      <span class="xs cb-phead-lbl"><${Icon} name="lock" size=${13} />Notes pour toi, ${first} ne les voit pas</span>
      <p class="small sub pre wrap-any cb-phead-notes">${p.coachNotes}</p>
    </div>`}
    <${ClientRulesCard} w=${w} client=${client} />
  </div>`;
}
