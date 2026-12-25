// @ts-check
/* Fiche élève : « Programme » (avancement, cycle suivant prévu, séances dépliables, mise à jour depuis le modèle,
   modifier pour l'élève) ; ses règles ont leur page. */
import { html, useState, useMemo } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { fmtShort, dayKey, fmtDuration } from "../../lib/dates.js";
import { plural } from "../../lib/format.js";
import { programMuscles, muscleSaid, programFor, templateOf, propagateTemplate, propagationPreview, tzOf, todayOf, daysOf, rulesOf, programProgress, showLoads, sessionCounts, exercisesWords,
  repriseOf, repriseCut, breakSaid, resumePlanned, sessionsUnseen, doneInstead } from "../../engine/index.js";
import { describeItem, describeBlock, programSummary, sessionMinutes } from "../../domain/program.js";
import { Button, Notice, Empty, ProgressBar, Badge } from "../../ui/components.js";
import { progressText, cycleEnding, deNom, firstWords } from "./queue-logic.js";
import { NextCycle, nextCycleOf, ChangeList, propagationNote, quote, ConflictChoices, withTake } from "./programs-bits.js";
import { Icon } from "../../ui/icons.js";
import { BodyMap } from "../../ui/body-map.js";
import { useReveal } from "../../ui/reveal.js";
import { useToast } from "../../ui/screen.js";
import { linked } from "../../ui/linked.js";
import { useDrafts } from "./editor-drafts.js";
import { rulesSay } from "./client-rules.js";
import { Line } from "./client-today.js";
import { awayTail } from "./away.js";
import { perHandText } from "./editor-plan.js";
import { MaxRow } from "./client-maxes.js";
import { ProgramBack } from "./program-back.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Session} Session */

/** Une séance : son nom et une phrase ; ses exercices s'ouvrent dessous, avec ce que l'élève fait à la place (`instead`, RC1-09). @param {{ s: Session, instead: Map<string, string>, open: boolean, onToggle: () => void }} props */
function SessionItem({ s, instead, open, onToggle }) {
  const min = sessionMinutes(s);
  const n = exercisesWords(sessionCounts(s)); // « 5 exercices + mobilité », comme chez l'élève (NE-07)
  const id = `ca-ses-${s.id}`, box = useReveal(open, { atMount: false });
  return html`<li class="ca-ses" ref=${box}>
    <button type="button" class="row" aria-expanded=${String(open)} aria-controls=${id} onClick=${() => { haptic("tick"); onToggle(); }}>
      <span class="tile neutral" aria-hidden="true"><${Icon} name="dumbbell" /></span>
      <span class="grow stack" style="--gap:2px"><span class="title wrap-any">${s.name}</span>
        <span class="subline">${[min ? fmtDuration(min) : "", n].filter(Boolean).join(", ")}</span></span>
      <${Icon} name=${open ? "chevron-up" : "chevron-down"} class="chev" />
    </button>
    ${open && html`<div id=${id} class="ca-ses-body">
      ${s.focus && html`<p class="small sub wrap-any">${s.focus}</p>`}
      ${(s.blocks || []).map(b => html`<div key=${b.id} class="ca-block">
        ${b.type !== "series" && html`<div class="xs strong ca-block-h">${describeBlock(b)}</div>`}
        ${b.type === "texte" && b.text && html`<p class="small pre wrap-any">${linked(b.text)}</p>`}
        <ul class="ca-items">
          ${(b.items || []).map(it => html`<li key=${it.id} class="ca-exo">
            <span class="small strong wrap-any">${it.name}</span>
            <span class="small sub tnum">${perHandText(describeItem(it), it.exerciseId) || "—"}</span>
            ${instead.has(it.id) && html`<span class="cb-instead"><${Icon} name="repeat" />${instead.get(it.id)}</span>`}
            ${it.note && html`<span class="small muted wrap-any">${linked(it.note)}</span>`}
          </li>`)}
        </ul>
      </div>`)}
      ${s.notes && html`<p class="small muted pre wrap-any">${linked(s.notes)}</p>`}
    </div>`}
  </li>`;
}

/** Une ligne qui s'ouvre sur un texte : ses consignes, les notes du coach. @param {{ icon: string, title: string, sub?: string, text: string }} p */
function Fold({ icon, title, sub = "", text }) {
  const [open, setOpen] = useState(false), box = useReveal(open, { atMount: false });
  return html`<li class="ca-ses" ref=${box}>
    <button type="button" class="row" aria-expanded=${String(open)} onClick=${() => { haptic("tick"); setOpen(!open); }}>
      <span class="tile neutral" aria-hidden="true"><${Icon} name=${icon} /></span>
      <span class="grow stack" style="--gap:2px"><span class="title wrap-any">${title}</span>${!open && html`<span class="subline wrap-any">${sub}</span>`}</span>
      <${Icon} name=${open ? "chevron-up" : "chevron-down"} class="chev" />
    </button>
    ${open && html`<div class="ca-ses-body"><p class="small sub pre wrap-any">${linked(text)}</p></div>`}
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
 * Onglet « Programme » : où il en est, ses séances, et ce qui le règle (consignes, règles, max), une ligne chacun. `onPage` : ouvrir une page.
 * `busy` : le haut de la fiche a déjà son bouton plein.
 * @param {{ w: World, client: Client, base: string, now: number, busy?: boolean, onPage?: (page: string) => void }} props
 */
export function ProgramSection({ w, client, base, now, busy = false, onPage }) {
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
  const instead = useMemo(() => doneInstead(w, client.id, p, now), [w, p, client.id, today]);
  const worked = useMemo(() => (p ? programMuscles(p) : null), [p]);
  // Avancement (K7) : « Semaine 6 sur 8 », fin proche ou dépassée, sauf si le cycle suivant est déjà prévu.
  const { prog, newCycle: ending, tone, card } = programEnd(w, client, now);
  // La suite prévue n'est pas redite ici : la carte du cycle suivant est juste dessous.
  const progTxt = progressText(prog, today, false);
  const comeback = comebackNote(w, client, now);
  if (!p) {
    // Pas encore de programme, mais un cycle prévu (début à une date choisie) : sa carte, pas « Choisir un programme ».
    if (card) return html`<${NextCycle} clientId=${client.id} base=${base} />`;
    return html`<${Empty} icon="clipboard-list" title=${`${first} n'a pas encore de programme`} text="Choisis un modèle de ta bibliothèque et adapte-le en deux minutes."
      action=${html`<${Button} kind=${busy ? "soft" : "primary"} icon="plus" onClick=${() => nav.go(`${base}/programmes?pour=${encodeURIComponent(client.id)}`)}>Choisir un programme<//>`} />`;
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
  const made = `Version ${p.version || 1} du ${fmtShort(dayKey(p.updatedAt || now, tzOf(client)))}${t ? `, d'après «\u00a0${t.name}\u00a0»` : ""}`;
  return html`<div class="ca-tabbody">
    <div class="card pad ca-prog">
      <div class="ca-prog-top"><div class="stack" style="--gap:3px">
        <h2 class="ca-prog-t wrap-any">${p.name}</h2>
        <p class="small sub">${programSummary(p)}${p.weeks && !progTxt ? `, ${plural(p.weeks, "semaine")}` : ""}</p>
        ${drafts.has(p.id) && html`<span class="cb-draft-badge"><${Badge} tone="warn" icon="pencil">Brouillon non enregistré<//></span>`}
      </div>${worked && worked.total > 0 && html`<${BodyMap} share=${worked.share} size=${76} label=${muscleSaid(worked)} />`}</div>
      ${progTxt && html`<div class=${`stack ca-prog-at${ending ? " end" : ""}`} style="--gap:8px">
        <${ProgressBar} value=${prog.over ? 1 : Math.min(1, prog.week / prog.weeks)} tone=${tone} label=${progTxt} />
        <div class="between small"><span class="strong">${progTxt}</span>${prog && !prog.over && Number.isFinite(prog.daysLeft) && prog.daysLeft > 0 && html`<span class="muted tnum ca-nw">${prog.daysLeft > 1 ? `${prog.daysLeft} jours restants` : "1 jour restant"}</span>`}</div>
      </div>`}
      <div class="ca-row-acts">
        ${ending && html`<${Button} kind="primary" icon="repeat" onClick=${() => nav.go(`${base}/assigner/${encodeURIComponent(p.templateId || p.id)}?eleve=${encodeURIComponent(client.id)}&cycle=1`)}>Nouveau cycle<//>`}
        <${Button} kind="secondary" icon="pencil" onClick=${() => nav.go(`${base}/programme/${encodeURIComponent(p.id)}`)}>Modifier pour ${first}<//>
        <${ProgramBack} w=${w} client=${client} now=${now} />
      </div>
    </div>
    ${comeback && html`<${Notice} tone="info" icon="circle-play" title="Reprise en douceur">${comeback}<//>`}
    <${NextCycle} clientId=${client.id} base=${base} />
    ${t && (changes.length > 0 || conflicts.length > 0) && html`<${Notice} tone="info" icon="layers" title="Nouvelle version du modèle"
        action=${html`<${Button} kind=${ending ? "secondary" : "primary"} icon="repeat" onClick=${update}>${changes.length ? "Mettre à jour" : "Valider mes choix"}<//>`}>
      <div class="stack" style="--gap:8px">
        <span>${quote(t.name)} a changé. ${propagationNote([{ clientId: client.id, firstName: first, changes, conflicts }])}</span>
        ${changes.length > 0 && html`<${ChangeList} changes=${changes} compact=${true} />`}
        ${conflicts.length > 0 && html`<${ConflictChoices} conflicts=${conflicts} take=${take} first=${first}
          onPick=${(/** @type {any} */ c, /** @type {boolean} */ on) => setTake(x => withTake(x, c, on))} />`}
      </div>
    <//>`}
    <section class="ca-sec2"><h2 class="ca-sec2-h">Ses séances</h2>
      <ul class="list ca-sessions">
        ${((shown || p).sessions || []).map(s => html`<${SessionItem} key=${s.id} s=${s} instead=${instead} open=${open === s.id} onToggle=${() => setOpen(open === s.id ? null : s.id)} />`)}
      </ul></section>
    <${MaxRow} w=${w} client=${client} now=${now} />
    <ul class="list ca-lines">
      ${p.notes && html`<${Fold} icon="message-circle" title=${`Consignes pour ${first}`} sub=${firstWords(p.notes, 60).short} text=${p.notes} />`}
      ${p.coachNotes && html`<${Fold} icon="lock" title="Tes notes sur ce programme" sub=${`${first} ne les voit pas`} text=${p.coachNotes} />`}
      <${Line} icon="sliders-horizontal" title=${`Règles pour ${first}`} sub=${rulesSay(w, client)} onClick=${() => onPage && onPage("regles")} />
    </ul>
    <p class="small muted ca-foot-note">${made}</p>
  </div>`;
}
