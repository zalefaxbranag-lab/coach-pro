// @ts-check
/* Fiche élève : une séance ouverte depuis « Aujourd'hui », la semaine ou « Séances passées » (C17).
   - Notée par le coach : il corrige une série, une charge, l'effort, ou retire la séance (notée pour la mauvaise personne, le
     mauvais jour). Avant de retirer, la feuille dit ce qui sera rendu, d'après le même calcul que le geste.
   - Faite par l'élève dans son app : elle se lit, elle ne se touche pas. C'est son journal, ses prochaines charges en
     partent, et l'élève seul sait ce qui a été fait ; le bouton ouvre le fil pour en parler. */
import { html, useMemo, useState } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { cap, eur, plural } from "../../lib/format.js";
import { fmtDayRel, fmtDuration, fmtLong, fmtShort, diffDays } from "../../lib/dates.js";
import {
  activeMinutes, clientOf, coachSession, countsForAgenda, daysOf, effortWordLow, fixSession, forfaitUsage, notedLines, notedPlan, programFor, removeSession,
  sessionCharge, sessionList, sessionOfLog, shownName, todayOf, laSeance, BACK_DAYS, sessionInProgress, metLeft, theirSets,
} from "../../engine/index.js";
import { forfaitOf } from "../../engine/index.js";
import { getExercise } from "../../domain/exercises.js";
import { Badge, Button, Empty, Notice } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { Icon } from "../../ui/icons.js";
import { useConfirm, useToast } from "../../ui/screen.js";
import { deNom, groupBy, queNom } from "./queue-logic.js";
import { TAP_GUARD_MS, SHORT_SAID } from "./client-status.js";
import { SessionMoney } from "./money-parts.js";
import { keptText } from "./money-words.js";
import { willRead } from "./away.js";
import { EffortField, SetRows, draftOf, oddRow, setsDone, setsSummary } from "./sets-rows.js";
import { itemsOf, restOf } from "./log-edits.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").SessionLog} SessionLog */
/** @typedef {import("./sets-rows.js").RowDraft} RowDraft */
/** @typedef {import("./sets-rows.js").RowItem} RowItem */

/** « aujourd'hui », « hier », « samedi dernier », « le samedi 5 décembre ». @param {string} day @param {string} today */
export const dayWords = (day, today) => (diffDays(day, today) < 7 ? fmtDayRel(day, today) : `le ${fmtLong(day)}`);

/** Séances d'un jour qui empêchent d'en noter une autre : faites, arrêtées avec des séries, ou en cours. @param {World} w @param {string} clientId @param {string} day @returns {SessionLog[]} */
export function notedOn(w, clientId, day) {
  const d = daysOf(w, clientId)[day];
  return (d && Array.isArray(d.sessions) ? d.sessions : []).filter(l => l && (l.status === "en_cours" || countsForAgenda(l)));
}

/** La séance d'un jour, chiffrée comme elle était à faire ce jour-là, avant ce qui l'a arrêté (VC-04 : `notedPlan`, noted-plan.js). */
export const planOn = notedPlan;

/* ---------------- L'argent, d'après le moteur ---------------- */

/**
 * Ce que le retrait rend, dit avant de le faire : la commande est rejouée, la phrase est celle du geste. Un paiement déjà
 * encaissé n'est jamais effacé, et c'est dit. « » : cette séance n'avait rien coûté. `short` : pour le message d'après, une fois
 * la phrase entière lue dans la question.
 * @param {World} w @param {string} clientId @param {string} date @param {SessionLog} log @param {number} now @param {boolean} [short]
 */
export function refundLine(w, clientId, date, log, now, short = false) {
  const a = clientOf(w, clientId), b = clientOf(removeSession(w, { clientId, date, logId: log.id }, now), clientId);
  const ch = a && sessionCharge(a, log, date);
  if (!a || !b || !ch) return "";
  if (ch.by === "paiement") {
    const left = Math.round((ch.amount - ch.cashed) * 100) / 100;
    if (!ch.cashed) return `Son paiement de ${eur(ch.amount)} en attente est retiré.`;
    // Payée d'avance : cet argent redevient une séance d'avance (RC-10).
    if (ch.payments.some(p => p.ahead)) return `Les ${eur(ch.cashed)} payés d'avance comptent de nouveau pour sa prochaine séance.${left > 0 && !short ? ` Les ${eur(left)} encore à payer seront demandés avec elle.` : ""}`;
    return short ? `Les ${eur(ch.cashed)} déjà encaissés ${a.billing.formula === "seance" ? "régleront sa prochaine séance" : "restent notés"}.` : keptText(a, ch.cashed, left, "dans « Formule et paiements »");
  }
  const u = forfaitUsage(forfaitOf(a)), v = forfaitUsage(forfaitOf(b)); // forfait quitté, mais gardé : il la récupère (VC-09)
  if (!u || !v) return "";
  return v.used < u.used ? `Elle est rendue au forfait : ${plural(v.used, "séance décomptée", "séances décomptées")} sur ${v.total}.`
    : v.total > u.total ? `Elle était sur le forfait d'avant : celui en cours passe à ${plural(v.total, "séance")}.` : "";
}

/* ---------------- La feuille d'une séance ---------------- */

/** Lignes d'une séance notée : les exercices de la séance, dans l'ordre ; les notés cochés, les autres prêts à l'être.
 * @param {World} w @param {string} clientId @param {string} date @param {SessionLog} log @param {number} now
 * @param {readonly string[]} [real] exercices oubliés, remplacés ce jour-là, dont le coach dit que c'est celui du programme (VC-04)
 * Commencée par l'élève dans son app (V5C-05) : seulement ce que le coach y a ajouté, et ce qu'il peut encore y ajouter.
 * @returns {{ items: RowItem[], rows: Record<string, RowDraft> }} */
export function linesOf(w, clientId, date, log, now, real = []) {
  const theirs = theirSets(log), session = sessionOfLog(w, clientId, log), sets = (log.sets || []).filter(s => !theirs.includes(s));
  const names = new Map((session ? session.blocks || [] : []).flatMap(b => b.items || []).map(it => [it.id, it]));
  // Ce qui était prévu, comme si la séance n'était pas encore notée : repère pour un chiffre étonnant, et valeurs d'un
  // exercice oublié. Remplacé ce jour-là mais noté tel qu'il est écrit : ses chiffres à lui.
  const bare = removeSession(w, { clientId, date, logId: log.id }, now), said = notedLines(bare, clientId, date, now, log.sessionId);
  const asWritten = sets.filter(s => s.exerciseId && s.exerciseId === (names.get(s.itemId) || {}).exerciseId).map(s => s.itemId);
  const planned = new Map(itemsOf(restOf(said.plan && said.plan.sessionId === log.sessionId ? said.lines : [], theirs.length ? log.was : null), [...real, ...asWritten]).map(it => [it.itemId, it]));
  /** @type {RowItem[]} */
  const items = [];
  /** @type {Record<string, RowDraft>} */
  const rows = {};
  for (const id of new Set([...names.keys(), ...sets.map(s => s.itemId)])) {
    const mine = sets.filter(s => s.itemId === id), p = planned.get(id), line = names.get(id);
    if (!mine.length && !p) continue;
    const exerciseId = (mine[0] && mine[0].exerciseId) || (p && p.exerciseId) || (line && line.exerciseId) || null;
    // Oublié ce jour-là : l'exercice qui l'attendait (remplacé pour une douleur, le remplaçant), celui dont on montre les chiffres.
    items.push({ itemId: id, exerciseId, name: mine.length ? setName(mine[0], line) : (p && p.name) || (line && line.name) || "Exercice", ref: p ? /** @type {any} */ (p.sets[0]) : null,
      ...(!mine.length && p && p.other ? { other: p.other, instead: p.instead } : {}), ...(theirs.some(s => s.itemId === id) ? { more: true } : {}) });
    rows[id] = { on: mine.length > 0, sets: mine.length ? mine.map(s => draftOf(s, true)) : (p ? p.sets : []).map(s => draftOf(s)) };
  }
  return { items, rows };
}

/** Une série retirée puis remise à l'identique garde son numéro : rien n'a changé. @param {any[]} list @param {SessionLog} log */
function renumber(list, log) {
  /** @type {Map<string, number>} */
  const nth = new Map();
  const used = new Set(list.filter(s => s.set !== undefined).map(s => `${s.itemId}|${s.set}`)), had = new Set((log.sets || []).map(s => `${s.itemId}|${s.set}`));
  return list.map(s => {
    const k = (nth.get(s.itemId) || 0) + 1, key = `${s.itemId}|${k}`;
    nth.set(s.itemId, k);
    if (s.set !== undefined || used.has(key) || !had.has(key)) return s;
    used.add(key);
    return { ...s, set: k };
  });
}

/**
 * Une séance de l'élève, ouverte depuis sa fiche. `onWrite` : ouvrir le fil (absent : le bouton n'est pas montré). `onLog` : la noter
 * faite avec le coach, quand l'élève l'a commencée sans la terminer (V5C-05).
 * @param {{ w: World, clientId: string, date: string, logId: string, now: number, onClose: () => void, onWrite?: () => void, onLog?: (date: string) => void }} props
 */
export function SessionSheet({ w: live, clientId, date, logId, now, onClose, onWrite, onLog }) {
  // Une fois le geste fait, la feuille garde ce qu'elle montrait le temps d'absorber un second toucher.
  const [kept, setKept] = useState(/** @type {World|null} */ (null));
  const w = kept || live;
  const client = clientOf(w, clientId);
  const log = client ? notedOn(w, clientId, date).find(l => l.id === logId) || null : null;
  if (!client || !log) return null;
  const done = !!kept, mine = !!coachSession(w, clientId, date, logId);
  /** @param {() => void} say */
  const finish = say => { setKept(live); setTimeout(() => { onClose(); say(); }, TAP_GUARD_MS); };
  const p = { w, client, date, log, now, onClose, finish, done };
  return mine ? html`<${MineSheet} key=${logId} ...${p} />` : html`<${TheirsSheet} key=${logId} ...${p} onWrite=${onWrite} onLog=${onLog} />`;
}

/** Jour, durée et effort d'une séance. @param {{ client: Client, date: string, log: SessionLog, now: number }} p */
function Facts({ client, date, log, now }) {
  const today = todayOf(client, now), min = log.endedAt && log.startedAt && log.by !== "coach" ? activeMinutes(log) : null;
  return html`<p class="small sub" style="margin:0">${cap(dayWords(date, today))}${diffDays(date, today) < 7 ? ` (${fmtShort(date)})` : ""}${min ? ` · ${fmtDuration(min)}` : ""}${log.short ? ` · ${SHORT_SAID}` : ""}${log.status === "abandonnee" ? " · arrêtée en route" : ""}</p>`;
}

/** @typedef {{ w: World, client: Client, date: string, log: SessionLog, now: number, onClose: () => void, finish: (say: () => void) => void, done: boolean }} SheetProps */

/** Séance notée par le coach : corriger, ou retirer. @param {SheetProps} props */
function MineSheet({ w, client, date, log, now, onClose, finish, done }) {
  const toast = useToast(), confirm = useConfirm();
  // « Séance de Julie Mo. retirée. Son paiement de 55 € … » : deux élèves au même prénom, l'initiale du nom (RC-12).
  const first = shownName(w, client) || "ton élève", today = todayOf(client, now), a = { clientId: client.id, date, logId: log.id };
  const [real, setReal] = useState(/** @type {string[]} */ ([]));
  const start = useMemo(() => linesOf(w, client.id, date, log, now, real), [log.id, real]);
  const [rows, setRows] = useState(start.rows);
  const [open, setOpen] = useState(/** @type {string|null} */ (null));
  const was = typeof log.rpe === "number" ? log.rpe : null, [rpe, setRpe] = useState(/** @type {number|null} */ (was));
  // Commencée par l'élève dans son app : ses séries à lui se lisent, elles ne se corrigent pas d'ici (V5C-05).
  const theirs = theirSets(log), kept = theirs.map(s => ({ itemId: s.itemId, set: s.set, reps: s.reps, kg: s.kg, sec: s.sec, m: s.m }));
  const sets = [...kept, ...renumber(setsDone(start.items, rows), log)], had = (log.sets || []).length > 0, none = had && !sets.length;
  const args = { ...a, ...(sets.length ? { sets } : {}), ...(rpe !== was ? { rpe } : {}) };
  /** Un exercice oublié, remplacé ce jour-là : le coach dit lequel des deux a été fait. @param {string} id */
  const swap = id => {
    if (done) return;
    const next = real.includes(id) ? real.filter(x => x !== id) : [...real, id];
    setReal(next);
    setRows(x => ({ ...x, [id]: { ...linesOf(w, client.id, date, log, now, next).rows[id], on: true } }));
  };
  const changed = !done && !none && fixSession(w, args, now) !== w;
  const name = laSeance(log.name || "Séance");
  /** Croix, fond, retour : une correction pas enregistrée ne se perd pas d'un geste de travers (RC-05, comme la feuille où elle se note). */
  const leave = async () => {
    if (done) return;
    if (changed && !(await confirm({ title: "Fermer sans enregistrer ?", text: "Tes corrections seront perdues.", confirmLabel: "Fermer", cancelLabel: "Continuer" }))) return;
    onClose();
  };

  const save = async () => {
    /** @type {Set<string>} */
    const seen = new Set();
    for (let odd = oddRow(start.items, rows, seen); odd; odd = oddRow(start.items, rows, seen)) {
      if (!(await confirm({ title: odd.title, text: odd.text, confirmLabel: "Oui, c'est bien ça", cancelLabel: "Corriger" }))) { setOpen(odd.item.itemId); return; }
      seen.add(odd.key);
    }
    const t = Date.now();
    const token = store.update(`Séance ${deNom(first)} corrigée`, x => fixSession(x, args, t));
    if (!token) { toast("Rien n'a été changé : cette séance vient de changer ailleurs.", { tone: "danger" }); return; }
    haptic("success");
    finish(() => toast(`${cap(name.slice(3))} ${deNom(first)} corrigée. Ses records et ses prochaines charges suivent.`, { tone: "ok", undo: () => store.revert(token) }));
  };
  const remove = async () => {
    haptic("tap");
    const money = refundLine(w, client.id, date, log, now), did = refundLine(w, client.id, date, log, now, true);
    // Notée il y a moins d'une demi-heure : l'annonce du fil s'en va sans rien dire de plus. Sinon, l'élève lit le retrait.
    const after = removeSession(w, a, now).messages, told = after.length > 0 && after[after.length - 1].at === now && after[after.length - 1].clientId === client.id;
    const ok = await confirm({
      title: `Retirer ${name} ${date === today ? "d'aujourd'hui" : `du ${fmtLong(date)}`} ?`,
      text: [theirs.length ? `Ce que tu y as ajouté s'en va. Ce ${queNom(first)} avait noté dans son app revient, pas terminé.` : `Elle disparaît du journal ${deNom(first)}, de ses records et de ses prochaines charges.`, money, told ? willRead(w, client, `${cap(first)} le lira dans vos messages.`, first) : ""].filter(Boolean).join(" "),
      confirmLabel: "Retirer la séance", cancelLabel: "La garder", danger: true,
    });
    if (!ok) return;
    const t = Date.now();
    const token = store.update(`Séance ${deNom(first)} retirée`, x => removeSession(x, a, t));
    if (!token) { toast("Rien n'a été retiré : cette séance vient de changer ailleurs.", { tone: "danger" }); return; }
    haptic("success");
    finish(() => toast(`${cap(name.slice(3))} ${deNom(first)} retirée. ${did}`.trim(), { tone: "ok", undo: () => store.revert(token) }));
  };

  return html`<${Sheet} open=${true} onClose=${leave} title=${cap(name.slice(3))}
      footer=${html`<${Button} kind="danger-soft" icon="trash-2" disabled=${done} onClick=${remove}>Retirer la séance<//>
        <${Button} kind="primary" icon="check" disabled=${done || !changed} onClick=${save}>Enregistrer<//>`}>
    <div class="stack ca-scope ca-log" style="--gap:14px">
      <div class="stack" style="--gap:4px"><${Facts} client=${client} date=${date} log=${log} now=${now} />
        <p class="small" style="margin:0">Notée par toi. Corrige un chiffre, ou retire la séance si elle est notée pour la mauvaise personne ou le mauvais jour.${theirs.length ? ` Ce ${queNom(first)} avait noté dans son app reste tel quel.` : ""}</p></div>
      ${theirs.length > 0 && html`<${LeftDone} w=${w} clientId=${client.id} log=${log} first=${first} sets=${theirs} />`}
      ${start.items.length ? html`<${SetRows} items=${start.items} rows=${rows} disabled=${done} open=${open} onOpen=${setOpen} onSwap=${swap}
          onRow=${(/** @type {string} */ id, /** @type {RowDraft} */ r) => setRows(x => ({ ...x, [id]: r }))} />`
        : !theirs.length && html`<${Notice} icon="dumbbell">Aucune série notée pour cette séance.<//>`}
      ${none && html`<${Notice} tone="warn" icon="info">Plus aucun exercice coché : si la séance n'a pas eu lieu, retire-la.<//>`}
      <${EffortField} value=${rpe} onChange=${setRpe} disabled=${done} />
      ${log.note && html`<blockquote class="ca-quote"><p class="pre wrap-any">${log.note}</p></blockquote>`}
      <${SessionMoney} w=${w} client=${client} date=${date} log=${log} now=${now} done=${done} finish=${finish} />
    </div>
  <//>`;
}

/**
 * L'exercice vraiment fait dans cette série (RE-15). `line` : sa ligne dans la séance ; remplacée depuis (« J'ai mal »), une
 * série notée avant garde le sien. @param {import("../../lib/types.js").SetLog} s @param {{ name?: string, exerciseId?: string }|undefined} line
 */
export function setName(s, line) {
  const ex = getExercise(s.exerciseId || "");
  return (ex && line && line.exerciseId !== ex.id ? ex.name : "") || (line && line.name) || (ex && ex.name) || "Exercice";
}

/**
 * Des séries à lire, une ligne par exercice fait : remplacé en route, celles d'avant et d'après ne se mêlent pas.
 * @param {{ w: World, clientId: string, log: SessionLog, sets?: import("../../lib/types.js").SetLog[] }} p `sets` : une partie seulement
 */
export function SetsRead({ w, clientId, log, sets = log.sets || [] }) {
  const session = useMemo(() => sessionOfLog(w, clientId, log), [log.id]);
  const names = new Map((session ? session.blocks || [] : []).flatMap(b => b.items || []).map(it => [it.id, it]));
  const keyOf = (/** @type {import("../../lib/types.js").SetLog} */ s) => `${s.itemId}|${s.exerciseId || ""}`;
  return html`<ul class="ca-log-list">
    ${groupBy(sets, keyOf).map(l => html`<li key=${l.key} class="ca-log-item"><div class="ca-log-row">
      <span class="grow stack" style="--gap:1px;min-width:0"><span class="small strong wrap-any">${setName(l.items[0], names.get(l.items[0].itemId))}</span>
        <span class="xs sub tnum">${setsSummary(l.items.map(s => draftOf(s)))}</span></span>
      ${l.items.some(s => s.pr) && html`<${Badge} tone="ok" icon="trophy">Record<//>`}
    </div></li>`)}
  </ul>`;
}
/** Ce que l'élève a noté dans son app d'une séance faite avec le coach, à lire (V5C-05). @param {{ w: World, clientId: string, log: SessionLog, first: string, sets?: import("../../lib/types.js").SetLog[] }} p */
export const LeftDone = ({ w, clientId, log, first, sets }) => html`<section class="stack ca-left" style="--gap:6px" aria-label=${`Déjà noté par ${first}`}>
  <span class="small strong wrap-any">Déjà noté par ${first}</span>
  <${SetsRead} w=${w} clientId=${clientId} log=${log} sets=${sets} />
</section>`;

/** Séance faite par l'élève dans son app : elle se lit. @param {SheetProps & { onWrite?: () => void, onLog?: (date: string) => void }} props */
function TheirsSheet({ w, client, date, log, now, onClose, finish, done, onWrite, onLog }) {
  const first = client.firstName || "ton élève";
  const going = sessionInProgress(w, client.id, now), live = !!going && going.log.id === log.id, left = log.status === "en_cours" && !live;
  // Commencée et pas terminée : si elle a été finie avec le coach, c'est ici aussi que ça se note.
  const join = !!onLog && metLeft(w, client, date, log);
  const canFix = diffDays(date, todayOf(client, now)) <= BACK_DAYS; // l'élève peut encore corriger ce jour-là (hier.js)
  return html`<${Sheet} open=${true} onClose=${onClose} title=${log.name || "Séance"}
      footer=${html`<${Button} kind="secondary" onClick=${onClose}>Fermer<//>${onWrite && html`<${Button} kind="primary" icon="message-circle" onClick=${() => { onClose(); onWrite(); }}>Écrire à ${first}<//>`}`}>
    <div class="stack ca-scope ca-log" style="--gap:14px">
      <div class="stack" style="--gap:4px"><${Facts} client=${client} date=${date} log=${log} now=${now} />
        <p class="small" style="margin:0">${live ? `${cap(first)} est en séance en ce moment.` : left ? `Quittée avant la fin, jamais terminée. ${first} peut encore garder ce qui est fait, ou la compléter, dans son app.` : `Notée par ${first} dans son app : c'est son journal, cette séance ne se corrige pas d'ici. Un chiffre te paraît faux ? ${canFix ? `Écris-lui : ${first} peut le corriger dans son app.` : "Parlez-en par message."}`}</p></div>
      ${join && html`<${Notice} icon="users" action=${html`<${Button} kind="secondary" size="s" icon="check" disabled=${done} onClick=${() => { haptic("tap"); /** @type {(d: string) => void} */ (onLog)(date); }}>La noter faite avec moi<//>`}>${live ? "Vous la faites ensemble ?" : "Vous l'avez finie ensemble ?"} Ce qui est déjà noté reste, tu ajoutes la suite.<//>`}
      ${(log.sets || []).length ? html`<${SetsRead} w=${w} clientId=${client.id} log=${log} />` : html`<${Notice} icon="dumbbell">Aucune série notée pour cette séance.<//>`}
      ${typeof log.rpe === "number" && html`<p class="small" style="margin:0">Effort ressenti : ${log.rpe}/10, ${effortWordLow(log.rpe)}.</p>`}
      ${log.note && html`<blockquote class="ca-quote"><p class="pre wrap-any">${log.note}</p></blockquote>`}
      <${SessionMoney} w=${w} client=${client} date=${date} log=${log} now=${now} done=${done} finish=${finish} />
    </div>
  <//>`;
}

/* ---------------- Séances passées ---------------- */

/** Séances montrées d'un coup. */
const PAGE = 10;
/**
 * Toutes les séances d'un élève, la plus récente en haut, sans celle en cours en ce moment ; quittée sans être terminée (ELV-09), elle y est,
 * et dite pour ce qu'elle est.
 * @param {World} w @param {Client} client @param {number} now
 */
export function pastOf(w, client, now) {
  const going = sessionInProgress(w, client.id, now), liveId = going ? going.log.id : "";
  return sessionList(daysOf(w, client.id), 500, programFor(w, client.id)).filter(s => s.log.id !== liveId);
}

/**
 * Page « Séances passées » : une séance, une ligne ; la toucher l'ouvre (lire ses séries, corriger ou retirer celle que le coach a notée).
 * @param {{ w: World, client: Client, now: number, onOpen: (date: string, logId: string) => void }} props
 */
export function PastSessions({ w, client, now, onOpen }) {
  const [show, setShow] = useState(PAGE);
  const today = todayOf(client, now), list = useMemo(() => pastOf(w, client, now), [w, client.id, Math.floor(now / 60000)]);
  if (!list.length) return html`<${Empty} icon="calendar" title="Aucune séance pour l'instant" text="Chaque séance faite se range ici." />`;
  return html`<div class="stack" style="--gap:12px">
    <ul class="list plain ca-past">
      ${list.slice(0, show).map(s => {
        const mine = s.log.by === "coach", what = [s.log.status === "en_cours" ? "pas finie" : s.log.status === "abandonnee" ? "arrêtée en route" : "", s.log.short ? "version courte" : "", s.sets ? plural(s.sets, "série") : "", typeof s.log.rpe === "number" ? `effort ${s.log.rpe}/10` : "", mine ? "avec toi" : ""].filter(Boolean).join(" · ");
        return html`<li key=${s.log.id}><button type="button" class="row" onClick=${() => { haptic("tap"); onOpen(s.date, s.log.id); }}
            aria-label=${`${s.name || "Séance"}, ${dayWords(s.date, today)}${mine ? ", avec toi" : ""} : ouvrir`}>
          <span class=${`tile${mine ? "" : " neutral"}`} aria-hidden="true"><${Icon} name=${mine ? "users" : "dumbbell"} /></span>
          <span class="grow stack" style="--gap:2px"><span class="title wrap-any">${s.name || "Séance"}</span><span class="subline">${cap(fmtShort(s.date))}${what ? ` · ${what}` : ""}</span></span>
          <${Icon} name="chevron-right" class="chev" />
        </button></li>`;
      })}
    </ul>
    ${list.length > show && html`<button type="button" class="btn ghost ca-more-btn" onClick=${() => setShow(n => n + 2 * PAGE)}>Voir les séances d'avant (${list.length - show})</button>`}
  </div>`;
}
