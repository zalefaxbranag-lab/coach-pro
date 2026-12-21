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
import { fmtDayRel, fmtDuration, fmtLong, fmtShort, tsAt, diffDays } from "../../lib/dates.js";
import {
  activeMinutes, clientOf, coachSession, countsForAgenda, daysOf, effortWordLow, fixSession, forfaitUsage, programFor, programOn, removeSession, rulesOf,
  sessionCharge, sessionList, sessionOfLog, todayOf, todayPlan, tzOf, logSessionForClient,
} from "../../engine/index.js";
import * as E from "../../engine/index.js";
import { getExercise } from "../../domain/exercises.js";
import { Badge, Button, Collapsible, Notice, Stepper } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { Icon } from "../../ui/icons.js";
import { useConfirm, useToast } from "../../ui/screen.js";
import { deNom } from "./queue-logic.js";
import { TAP_GUARD_MS } from "./client-status.js";
import { SetRows, draftOf, oddRow, setsOfRows, setsSummary } from "./sets-rows.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").SessionLog} SessionLog */
/** @typedef {import("./sets-rows.js").RowDraft} RowDraft */
/** @typedef {import("./sets-rows.js").RowItem} RowItem */

/** « la séance A », « la séance « Haut A » » dans une phrase. @param {string} name */
const laSeance = name => (/^s[ée]ance\b/i.test(name) ? `la s${name.slice(1)}` : `la séance « ${name} »`);
/** « aujourd'hui », « hier », « samedi dernier », « le samedi 5 décembre ». @param {string} day @param {string} today */
export const dayWords = (day, today) => (diffDays(day, today) < 7 ? fmtDayRel(day, today) : `le ${fmtLong(day)}`);

/** Séances d'un jour qui empêchent d'en noter une autre : faites, arrêtées avec des séries, ou en cours. @param {World} w @param {string} clientId @param {string} day @returns {SessionLog[]} */
export function notedOn(w, clientId, day) {
  const d = daysOf(w, clientId)[day];
  return (d && Array.isArray(d.sessions) ? d.sessions : []).filter(l => l && (l.status === "en_cours" || countsForAgenda(l)));
}

/**
 * La séance d'un jour, chiffrée comme elle était à faire ce jour-là, avec le programme d'alors (`programOn` : une séance
 * oubliée d'avant le cycle en cours garde ses exercices). @param {World} w @param {string} clientId @param {string} day
 * @param {number} now @param {string} [sessionId] une autre séance de ce programme
 */
export function planOn(w, clientId, day, now, sessionId) {
  const c = clientOf(w, clientId);
  if (!c) return null;
  const at = day === todayOf(c, now) ? now : tsAt(day, 12, 0, tzOf(c));
  return todayPlan(c, programOn(w, clientId, day), daysOf(w, clientId), rulesOf(w, clientId), at, { sessionId, decisions: w.decisions, coachName: w.coach ? w.coach.firstName : undefined, solo: !w.coach });
}

/* ---------------- L'argent, d'après le moteur ---------------- */

/**
 * Ce que coûtera « Séance faite avec moi » ce jour-là, avant de valider : la commande est rejouée sur le monde du moment, la
 * phrase dit donc toujours ce qui sera fait (absence du même jour déjà comptée comprise). « » : rien ne change (abonnement).
 * @param {World} w @param {string} clientId @param {string} day @param {string} sessionId @param {number} now
 */
export function costLine(w, clientId, day, sessionId, now) {
  const a = clientOf(w, clientId), n = logSessionForClient(w, { clientId, date: day, sessionId }, now), b = clientOf(n, clientId);
  if (!a || !b || n === w || !a.billing) return "";
  const u = forfaitUsage(a.billing), v = forfaitUsage(b.billing);
  if (u && v) {
    return v.used === u.used ? `Rien de plus n'est décompté du forfait : l'absence de ce jour-là l'était déjà (${v.used} sur ${v.total}).`
      : `1 séance décomptée du forfait (${v.used} sur ${v.total} après celle-ci)${v.over ? ` : ${plural(v.over, "séance")} au-delà, à régler` : ""}.`;
  }
  if (a.billing.formula !== "seance" || !(a.billing.price > 0)) return "";
  const was = new Set((a.billing.payments || []).map(p => p.id)), more = (b.billing.payments || []).filter(p => !was.has(p.id));
  return more.length ? `Un paiement de ${eur(more.reduce((s, p) => s + p.amount, 0))} est créé (séance à l'unité).` : "Rien de plus n'est demandé : l'absence de ce jour-là était déjà facturée.";
}

/** Où en est l'argent d'une séance : « Décomptée du forfait (9 sur 10) », « Paiement de 45 € en attente » ; « » : rien. @param {Client} client @param {SessionLog} log @param {string} date */
export function moneyLine(client, log, date) {
  const ch = sessionCharge(client, log, date), u = forfaitUsage(client.billing);
  if (!ch) return "";
  if (ch.by === "paiement") return ch.cashed >= ch.amount ? `Payée (${eur(ch.cashed)}).` : ch.cashed ? `${eur(ch.cashed)} payés, ${eur(ch.amount - ch.cashed)} en attente.` : `Paiement de ${eur(ch.amount)} en attente.`;
  return ch.by === "avant" ? "Décomptée du forfait d'avant." : `Décomptée du forfait${u ? ` (${u.used} sur ${u.total})` : ""}.`;
}

/**
 * Ce que le retrait rend, dit avant de le faire : la commande est rejouée, la phrase est celle du geste. Un paiement déjà
 * encaissé n'est jamais effacé, et c'est dit. « » : cette séance n'avait rien coûté.
 * @param {World} w @param {string} clientId @param {string} date @param {SessionLog} log @param {number} now
 */
export function refundLine(w, clientId, date, log, now) {
  const a = clientOf(w, clientId), b = clientOf(removeSession(w, { clientId, date, logId: log.id }, now), clientId);
  const ch = a && sessionCharge(a, log, date);
  if (!a || !b || !ch) return "";
  if (ch.by === "paiement") {
    const left = Math.round((ch.amount - ch.cashed) * 100) / 100;
    if (!ch.cashed) return `Son paiement de ${eur(ch.amount)} en attente est retiré.`;
    return `Les ${eur(ch.cashed)} déjà encaissés restent notés : si tu les rends, supprime ce paiement dans « Activité et paiements ».${left > 0 ? ` Les ${eur(left)} encore en attente ne sont plus demandés.` : ""}`;
  }
  const u = forfaitUsage(a.billing), v = forfaitUsage(b.billing);
  if (!u || !v) return "";
  return v.used < u.used ? `Elle est rendue au forfait : ${plural(v.used, "séance décomptée", "séances décomptées")} sur ${v.total}.`
    : v.total > u.total ? `Elle était sur le forfait d'avant : celui en cours passe à ${plural(v.total, "séance")}.` : "";
}

/* ---------------- La feuille d'une séance ---------------- */

/** Lignes d'une séance notée : les exercices de la séance, dans l'ordre ; les notés cochés, les autres prêts à l'être.
 * @param {World} w @param {string} clientId @param {string} date @param {SessionLog} log @param {number} now
 * @returns {{ items: RowItem[], rows: Record<string, RowDraft> }} */
function linesOf(w, clientId, date, log, now) {
  // Ce qui était prévu, comme si la séance n'était pas encore notée : repère pour un chiffre étonnant, et valeurs d'un
  // exercice oublié.
  const bare = removeSession(w, { clientId, date, logId: log.id }, now);
  const plan = planOn(bare, clientId, date, now, log.sessionId);
  const planned = new Map((plan && plan.sessionId === log.sessionId ? plan.items : []).filter(it => it.sets.length > 0).map(it => [it.itemId, it]));
  const session = sessionOfLog(w, clientId, log), sets = log.sets || [];
  const names = new Map((session ? session.blocks || [] : []).flatMap(b => b.items || []).map(it => [it.id, it]));
  /** @type {RowItem[]} */
  const items = [];
  /** @type {Record<string, RowDraft>} */
  const rows = {};
  for (const id of new Set([...names.keys(), ...sets.map(s => s.itemId)])) {
    const mine = sets.filter(s => s.itemId === id), p = planned.get(id), line = names.get(id);
    if (!mine.length && !p) continue;
    const exerciseId = (mine[0] && mine[0].exerciseId) || (p && p.exerciseId) || (line && line.exerciseId) || null;
    items.push({ itemId: id, exerciseId, name: (mine[0] && mine[0].exerciseId && line && line.exerciseId !== mine[0].exerciseId ? (getExercise(mine[0].exerciseId) || { name: "" }).name : "") || (line && line.name) || (p && p.name) || (getExercise(exerciseId || "") || { name: "Exercice" }).name, ref: p ? /** @type {any} */ (p.sets[0]) : null });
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
 * Une séance de l'élève, ouverte depuis sa fiche. `onWrite` : ouvrir le fil (absent : le bouton n'est pas montré).
 * @param {{ w: World, clientId: string, date: string, logId: string, now: number, onClose: () => void, onWrite?: () => void }} props
 */
export function SessionSheet({ w: live, clientId, date, logId, now, onClose, onWrite }) {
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
  return mine ? html`<${MineSheet} key=${logId} ...${p} />` : html`<${TheirsSheet} key=${logId} ...${p} onWrite=${onWrite} />`;
}

/** Jour, durée et effort d'une séance. @param {{ client: Client, date: string, log: SessionLog, now: number }} p */
function Facts({ client, date, log, now }) {
  const today = todayOf(client, now), min = log.endedAt && log.startedAt && log.by !== "coach" ? activeMinutes(log) : null;
  return html`<p class="small sub" style="margin:0">${cap(dayWords(date, today))}${diffDays(date, today) < 7 ? ` (${fmtShort(date)})` : ""}${min ? ` · ${fmtDuration(min)}` : ""}${log.status === "abandonnee" ? " · arrêtée en route" : ""}</p>`;
}

/** @typedef {{ w: World, client: Client, date: string, log: SessionLog, now: number, onClose: () => void, finish: (say: () => void) => void, done: boolean }} SheetProps */

/** Séance notée par le coach : corriger, ou retirer. @param {SheetProps} props */
function MineSheet({ w, client, date, log, now, onClose, finish, done }) {
  const toast = useToast(), confirm = useConfirm();
  const first = client.firstName || "ton élève", today = todayOf(client, now), a = { clientId: client.id, date, logId: log.id };
  const start = useMemo(() => linesOf(w, client.id, date, log, now), [log.id]);
  const [rows, setRows] = useState(start.rows);
  const [open, setOpen] = useState(/** @type {string|null} */ (null));
  const [rpe, setRpe] = useState(typeof log.rpe === "number" ? log.rpe : 7);
  const sets = renumber(setsOfRows(start.items, rows), log), had = (log.sets || []).length > 0, none = had && !sets.length;
  const args = { ...a, ...(sets.length ? { sets } : {}), ...(rpe !== log.rpe && (typeof log.rpe === "number" || rpe !== 7) ? { rpe } : {}) };
  const changed = !done && !none && fixSession(w, args, now) !== w;
  const name = laSeance(log.name || "Séance");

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
    const money = refundLine(w, client.id, date, log, now);
    // Notée il y a moins d'une demi-heure : l'annonce du fil s'en va sans rien dire de plus. Sinon, l'élève lit le retrait.
    const after = removeSession(w, a, now).messages, told = after.length > 0 && after[after.length - 1].at === now && after[after.length - 1].clientId === client.id;
    const ok = await confirm({
      title: `Retirer ${name} ${date === today ? "d'aujourd'hui" : `du ${fmtLong(date)}`} ?`,
      text: [`Elle disparaît du journal ${deNom(first)}, de ses records et de ses prochaines charges.`, money, told ? `${cap(first)} le lira dans votre fil.` : ""].filter(Boolean).join(" "),
      confirmLabel: "Retirer la séance", cancelLabel: "La garder", danger: true,
    });
    if (!ok) return;
    const t = Date.now();
    const token = store.update(`Séance ${deNom(first)} retirée`, x => removeSession(x, a, t));
    if (!token) { toast("Rien n'a été retiré : cette séance vient de changer ailleurs.", { tone: "danger" }); return; }
    haptic("success");
    finish(() => toast(`${cap(name.slice(3))} ${deNom(first)} retirée. ${money}`.trim(), { tone: "ok", undo: () => store.revert(token) }));
  };

  const money = moneyLine(client, log, date);
  return html`<${Sheet} open=${true} onClose=${onClose} title=${cap(name.slice(3))}
      footer=${html`<${Button} kind="danger-soft" icon="trash-2" disabled=${done} onClick=${remove}>Retirer la séance<//>
        <${Button} kind="primary" icon="check" disabled=${done || !changed} onClick=${save}>Enregistrer<//>`}>
    <div class="stack ca-scope ca-log" style="--gap:14px">
      <div class="stack" style="--gap:4px"><${Facts} client=${client} date=${date} log=${log} now=${now} />
        <p class="small" style="margin:0">Notée par toi. Corrige un chiffre, ou retire la séance si elle est notée pour la mauvaise personne ou le mauvais jour.</p></div>
      ${start.items.length ? html`<${SetRows} items=${start.items} rows=${rows} disabled=${done} open=${open} onOpen=${setOpen}
          onRow=${(/** @type {string} */ id, /** @type {RowDraft} */ r) => setRows(x => ({ ...x, [id]: r }))} />`
        : html`<${Notice} icon="dumbbell">Aucune série notée pour cette séance.<//>`}
      ${none && html`<${Notice} tone="warn" icon="info">Plus aucun exercice coché : si la séance n'a pas eu lieu, retire-la.<//>`}
      <div class="ca-log-effort">
        <span class="stack" style="--gap:1px"><span class="small strong">Effort ressenti</span><span class="xs muted">${rpe}/10 : ${effortWordLow(rpe)}</span></span>
        <${Stepper} value=${rpe} min=${1} max=${10} step=${1} decimals=${0} label="Effort ressenti sur 10" onChange=${(/** @type {number} */ v) => setRpe(Math.round(v))} />
      </div>
      ${log.note && html`<blockquote class="ca-quote"><p class="pre wrap-any">${log.note}</p></blockquote>`}
      ${money && html`<p class="xs muted" style="margin:0"><${Icon} name="wallet" class="ca-inline" />${money}</p>`}
    </div>
  <//>`;
}

/** Séance faite par l'élève dans son app : elle se lit. @param {SheetProps & { onWrite?: () => void }} props */
function TheirsSheet({ w, client, date, log, now, onClose, onWrite }) {
  const first = client.firstName || "ton élève";
  const session = useMemo(() => sessionOfLog(w, client.id, log), [log.id]);
  const names = new Map((session ? session.blocks || [] : []).flatMap(b => b.items || []).map(it => [it.id, it]));
  const sets = log.sets || [], ids = [...new Set(sets.map(s => s.itemId))], money = moneyLine(client, log, date), live = log.status === "en_cours";
  // Quand l'élève peut corriger ses jours passés dans son app (lot « hier » : `fixPastSet`, `BACK_DAYS`), on le dit au coach.
  const { fixPastSet, BACK_DAYS } = /** @type {any} */ (E), canFix = typeof fixPastSet === "function" && diffDays(date, todayOf(client, now)) <= (BACK_DAYS || 7);
  /** @param {string} id */
  const nameOf = id => { const s = sets.find(x => x.itemId === id), line = names.get(id), ex = getExercise((s && s.exerciseId) || ""); return (ex && line && line.exerciseId !== ex.id ? ex.name : "") || (line && line.name) || (ex && ex.name) || "Exercice"; };
  return html`<${Sheet} open=${true} onClose=${onClose} title=${log.name || "Séance"}
      footer=${html`<${Button} kind="secondary" onClick=${onClose}>Fermer<//>${onWrite && html`<${Button} kind="primary" icon="message-circle" onClick=${() => { onClose(); onWrite(); }}>Écrire à ${first}<//>`}`}>
    <div class="stack ca-scope ca-log" style="--gap:14px">
      <div class="stack" style="--gap:4px"><${Facts} client=${client} date=${date} log=${log} now=${now} />
        <p class="small" style="margin:0">${live ? `${cap(first)} est en séance en ce moment.` : `Notée par ${first} dans son app : c'est son journal, cette séance ne se corrige pas d'ici. Un chiffre te paraît faux ? ${canFix ? `Écris-lui : ${first} peut le corriger dans son app.` : "Parlez-en dans votre fil."}`}</p></div>
      ${ids.length ? html`<ul class="ca-log-list">
        ${ids.map(id => html`<li key=${id} class="ca-log-item"><div class="ca-log-row">
          <span class="grow stack" style="--gap:1px;min-width:0"><span class="small strong clamp2">${nameOf(id)}</span>
            <span class="xs sub tnum">${setsSummary(sets.filter(s => s.itemId === id).map(s => draftOf(s)))}</span></span>
          ${sets.some(s => s.itemId === id && s.pr) && html`<${Badge} tone="ok" icon="trophy">Record<//>`}
        </div></li>`)}
      </ul>` : html`<${Notice} icon="dumbbell">Aucune série notée pour cette séance.<//>`}
      ${typeof log.rpe === "number" && html`<p class="small" style="margin:0">Effort ressenti : ${log.rpe}/10, ${effortWordLow(log.rpe)}.</p>`}
      ${log.note && html`<blockquote class="ca-quote"><p class="pre wrap-any">${log.note}</p></blockquote>`}
      ${money && html`<p class="xs muted" style="margin:0"><${Icon} name="wallet" class="ca-inline" />${money}</p>`}
    </div>
  <//>`;
}

/* ---------------- Séances passées ---------------- */

/** Séances montrées d'un coup. */
const PAGE = 10;
/**
 * « Séances passées (24) » : toutes les séances, la plus récente d'abord, chacune ouvrable (lire, corriger, retirer).
 * @param {{ w: World, client: Client, now: number, onOpen: (date: string, logId: string) => void }} props
 */
export function PastSessions({ w, client, now, onOpen }) {
  const [show, setShow] = useState(PAGE);
  const days = daysOf(w, client.id), program = programFor(w, client.id), today = todayOf(client, now);
  const list = useMemo(() => sessionList(days, 500, program).filter(s => s.log.status !== "en_cours"), [days, program]);
  if (!list.length) return null;
  return html`<${Collapsible} title="Séances passées" count=${list.length}>
    <ul class="list plain ca-past">
      ${list.slice(0, show).map(s => {
        const mine = s.log.by === "coach", what = [s.sets ? plural(s.sets, "série") : "", typeof s.log.rpe === "number" ? `effort ${s.log.rpe}/10` : "", mine ? "avec toi" : ""].filter(Boolean).join(" · ");
        return html`<li key=${s.log.id}><button type="button" class="row" onClick=${() => { haptic("tap"); onOpen(s.date, s.log.id); }}
            aria-label=${`${s.name || "Séance"}, ${dayWords(s.date, today)}${mine ? ", avec toi" : ""} : ouvrir`}>
          <span class=${`tile${mine ? "" : " neutral"}`} aria-hidden="true"><${Icon} name=${mine ? "users" : "dumbbell"} /></span>
          <span class="grow stack" style="--gap:2px"><span class="title clamp1">${s.name || "Séance"}</span><span class="subline">${cap(fmtShort(s.date))}${what ? ` · ${what}` : ""}</span></span>
          <${Icon} name="chevron-right" class="chev" />
        </button></li>`;
      })}
    </ul>
    ${list.length > show && html`<button type="button" class="btn ghost ca-tap" onClick=${() => setShow(n => n + 2 * PAGE)}>Voir les séances d'avant (${list.length - show})</button>`}
  <//>`;
}
