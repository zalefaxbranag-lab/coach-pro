// @ts-check
/* Paiements › Chiffres du mois et Seuils de l'année, et la feuille « Exporter ». Tout est calculé depuis le monde
   (activity-data.js) : rien n'est écrit en dur. Une invitation pas encore ouverte ne compte nulle part : elle est dite à part. */
import { html, useState, useSeeded } from "../../lib/html.js";
import { store, logError } from "../../lib/store.js";
import * as E from "../../engine/index.js";
import { eur, plural, cap, num, parseEuros } from "../../lib/format.js";
import { toCSV, saveText } from "../../lib/csv.js";
import { haptic } from "../../lib/haptics.js";
import { APP_NAME } from "../../config.js";
import { SectionHead, Card, Stat, Button, Collapsible, List, Notice, Field, Input, Segmented, ToggleRow } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { paymentRows, paymentYears, monthLabel, monthName, slug, nb, aroundText, invitesText, heldText } from "./activity-data.js";
import { nameOf } from "./programs-bits.js";
import { RevenueChart } from "./activity-chart.js";
import { money } from "./activity-rows.js";

/** @typedef {ReturnType<typeof import("./activity-data.js").activityOf>} Activity */

/** « la période du 1er au 20 novembre », « le 1er novembre ». @param {string} to dernier jour comparé */
function periodText(to) {
  const d = Number(to.slice(8, 10));
  const m = monthName(to.slice(0, 7));
  return d === 1 ? `au 1er ${m}` : `à la période du 1er au ${d} ${m}`;
}
/** Écart avec le mois dernier, en mots : « 510 € de moins », « 13 de plus », « Pareil ». @param {number} d @param {(n: number) => string} [fmt] */
const moved = (d, fmt = n => num(n, 0)) => (d === 0 ? { delta: "Pareil", dir: /** @type {const} */ ("flat") }
  : { delta: `${fmt(Math.abs(d))} de ${d > 0 ? "plus" : "moins"}`, dir: d > 0 ? /** @type {const} */ ("up") : /** @type {const} */ ("down") });
const NONE = { delta: null, dir: /** @type {const} */ ("flat") };

/**
 * Chiffres du mois : quatre chiffres, comparés à la même période du mois dernier (ton neutre), puis les invitations pas encore
 * ouvertes, à part : elles ne comptent dans aucun chiffre avant l'arrivée ; puis les échéances suspendues par une pause
 * (hors de l'attendu, NC-08). Les suivis en pause ne comptent pas parmi les actifs : le chiffre le dit. Enfin les revenus par mois.
 * @param {{ a: Activity, words: string }} p
 */
export function MonthPage({ a, words }) {
  const before = !!(a.paidPrev || a.activePrev || a.sessionsPrev);
  const paid = before ? moved(a.paidMonth - a.paidPrev, money) : NONE, act = before ? moved(a.active - a.activePrev) : NONE, ses = before ? moved(a.sessions - a.sessionsPrev) : NONE;
  const pausedSub = a.paused > 0 ? `${plural(a.paused, "suivi en pause", "suivis en pause")}, non ${a.paused > 1 ? "comptés" : "compté"}` : null;
  const over = a.overTotal > 0 ? `${money(a.overTotal)} au-delà ${a.rows.filter(r => r.forfait && r.forfait.over > 0).length > 1 ? "des forfaits" : "d'un forfait"}` : "";
  const expectedSub = a.lateTotal > 0 ? html`<span class="cc-late-sub">dont ${money(a.lateTotal)} en retard</span>${over && html`<br />et ${over}`}` : over ? `dont ${over}` : a.expected > 0 ? null : "Rien en attente";
  return html`
    <p class="sub cc-page-lead">${before ? `${cap(monthName(a.ym))}, comparé ${periodText(a.prevTo)}.` : `${monthLabel(a.ym)}.`}</p>
    <div class="kpis">
      <${Card} class="cc-kpi"><${Stat} k="Encaissé ce mois" v=${money(a.paidMonth)} delta=${paid.delta} dir=${paid.dir} /><//>
      <${Card} class="cc-kpi"><${Stat} k="Attendu ce mois" v=${money(a.expected)} sub=${expectedSub} /><//>
      <${Card} class="cc-kpi"><${Stat} k=${`${cap(words)} actifs`} v=${num(a.active, 0)} delta=${act.delta} dir=${act.dir} sub=${pausedSub} /><//>
      <${Card} class="cc-kpi"><${Stat} k="Séances faites" v=${num(a.sessions, 0)} delta=${ses.delta} dir=${ses.dir}
        sub=${a.sessionsWithMe > 0 ? `dont ${a.sessionsWithMe} avec toi` : null} /><//>
    </div>
    ${(a.invites.length > 0 || a.held.length > 0) && html`<div class="stack" style="--gap:8px">
      ${a.invites.length > 0 && html`<p class="small cc-invites"><${Icon} name="send" size=${16} /><span>${nb(`${cap(invitesText(a.invites, nameOf))}.`)}</span></p>`}
      ${a.held.length > 0 && html`<p class="small cc-invites cc-held"><${Icon} name="circle-pause" size=${16} /><span>${nb(heldText(a.held, a.today, nameOf))}</span></p>`}
    </div>`}
    ${a.months.some(m => m.paid > 0 || m.expected > 0) && html`<section class="section" aria-labelledby="cc-rev">
      <${SectionHead} id="cc-rev" title="Revenus par mois" />
      <${Revenue} a=${a} />
    </section>`}`;
}

/** Revenus des derniers mois (on ne montre pas les mois d'avant le premier paiement noté). @param {{ a: Activity }} p */
function Revenue({ a }) {
  let months = a.months;
  const first = months.findIndex(m => m.paid > 0 || m.expected > 0);
  if (first > 0) months = months.slice(Math.min(first, months.length - 3));
  const cur = months[months.length - 1];
  const total = months.reduce((s, m) => s + m.paid, 0);
  const hasExpected = cur && cur.expected > 0;
  return html`<${Card}>
    <div class="between cc-rev-head">
      <div class="stack" style="--gap:2px">
        <span class="xs muted">${months.length > 1 ? `${cap(monthName(months[0].ym))} – ${monthName(cur.ym)}` : monthLabel(cur.ym)}</span>
        <span class="mid-num">${money(total)}</span>
      </div>
      <span class="small muted cc-right">encaissés</span>
    </div>
    <div class="mt12"><${RevenueChart} months=${months} label=${`Revenus encaissés par mois, ${months.length} derniers mois`} /></div>
    <div class="chart-legend" aria-hidden="true">
      <span><i class="sw cc-sw-paid"></i>Encaissé</span>
      ${hasExpected && html`<span><i class="sw cc-sw-exp"></i>${nb(`Attendu en ${monthName(cur.ym)} : ${money(cur.expected)}`)}</span>`}
    </div>
  <//>`;
}

/** Première lettre en minuscule, sigles gardés : « franchise de TVA ». @param {string} s */
const lc1 = s => (s ? s[0].toLowerCase() + s.slice(1) : s);
/** Montant arrondi à la centaine : « 3 100 € ». @param {number} c centimes */
const about = c => eur(Math.round(c / 10000) * 100);

/** Où en est l'année face aux seuils : la ligne de « Paiements » (`short`) et la page disent la même chose. @param {Activity} a */
export function yearWords(a) {
  const ts = a.thresholds, near = ts.find(t => t.near), passed = ts.filter(t => t.passed), next = ts.find(t => !t.passed);
  const left = next ? eur(Math.max(0, next.amount - Math.round(a.total) / 100)) : "";
  return { near, passed, next, left, alert: !!near || passed.length > 0,
    short: !a.total ? "TVA et micro-entreprise" : next ? `Encore ${left} avant ${next.id === "tva" ? "la TVA" : "le plafond micro"}` : "Les deux seuils sont dépassés" };
}

/**
 * Seuils de l'année (indicatifs) : la phrase d'abord, puis la jauge (déjà encaissé avant l'app + noté dans l'app), la projection,
 * et le calcul derrière une ligne. Ton neutre, alerte ambre à 80 %. @param {{ a: Activity }} p
 */
export function YearPage({ a }) {
  const [editing, setEditing] = useState(false);
  const ts = a.thresholds, { near, passed, next, left, alert } = yearWords(a);
  const scale = ts[ts.length - 1].amount * 100, at = (/** @type {number} */ c) => `width:${(Math.min(1, c / scale) * 100).toFixed(2)}%`;
  const what = (/** @type {{ id: string }} */ t) => (t.id === "tva" ? "le seuil de TVA" : "le plafond micro-entreprise");
  const pr = a.projection, nextYear = String(Number(a.year) + 1);
  // La projection compte aussi ce qui est en retard (il est attendu) : la phrase le dit.
  const ifPaid = `si tout ce qui est attendu est payé${a.lateTotal > 0 ? ", retard compris" : ""}`;
  return html`
    <p class="h2 cc-year-say">${nb(next ? `Encore ${left} avant ${what(next)}.` : "Les deux seuils sont dépassés.")}</p>
    ${alert && html`<${Notice} tone="warn" title=${near ? `Tu approches du seuil : ${lc1(near.short)} (${Math.round(near.ratio * 100)} %)` : `Seuil dépassé : ${lc1(passed[passed.length - 1].short)}`}>
      Parles-en à ton comptable pour anticiper.<//>`}
    <${Card}>
      <div class="stack" style="--gap:2px"><span class="small sub">Encaissé en ${a.year}</span><span class="mid-num">${money(a.total)}</span></div>
      ${(a.before > 0 || !a.covered) && html`<div class="cc-before">
        ${a.before > 0
          ? html`<span class="small sub">${nb(`dont ${money(a.before)} avant ${APP_NAME}`)}</span>
            <${Button} kind="ghost" size="s" icon="pencil" class="cc-before-edit" onClick=${() => setEditing(true)} label=${`Modifier le montant encaissé en ${a.year} avant ${APP_NAME}`}>Modifier<//>`
          : html`<span class="small sub">${nb(`Déjà encaissé en ${a.year} avant ${APP_NAME} ?`)}</span>
            <${Button} kind="secondary" size="s" icon="plus" class="cc-before-edit" onClick=${() => setEditing(true)}>Indiquer<//>`}
      </div>`}
      <div class="cc-gauge mt16" role="img" aria-label=${`${money(a.total)} encaissés en ${a.year}${a.before > 0 ? `, dont ${money(a.before)} avant ${APP_NAME}` : ""}. ${ts.map(t => `${t.label} : ${eur(t.amount)}, tu en es à ${Math.round(t.ratio * 100)} %`).join(". ")}.`}>
        <div class=${`cc-gauge-track${alert ? " warn" : ""}`}>
          <i style=${at(a.total)}></i>
          ${a.before > 0 && html`<i class="cc-gauge-before" style=${at(a.before)}></i>`}
        </div>
        ${ts.map(t => {
          const pos = (t.amount * 100) / scale;
          return html`<span key=${t.id} class=${`cc-tick${pos >= 0.999 ? " end" : ""}${t.passed ? " passed" : ""}`} style=${`left:${(pos * 100).toFixed(2)}%`}>
            <b class="tnum">${eur(t.amount)}</b><span>${t.short}</span>
          </span>`;
        })}
      </div>
      ${a.before > 0 && html`<div class="chart-legend cc-gauge-legend" aria-hidden="true">
        <span><i class=${`sw cc-sw-before${alert ? " warn" : ""}`}></i>Avant ${APP_NAME}</span><span><i class=${`sw cc-sw-app${alert ? " warn" : ""}`}></i>Dans ${APP_NAME}</span>
      </div>`}
    <//>
    ${pr && pr.target && html`<section class="section" aria-labelledby="cc-suite"><${SectionHead} id="cc-suite" title="Et la suite" />
      <p class="cc-gauge-text cc-proj">${pr.reachOn
        ? html`${pr.later ? html`À ce rythme (≈${"\u00a0"}${about(pr.perMonth)}/mois)` : cap(ifPaid)}, <b class="tnum">${eur(pr.target.amount)}</b> atteints vers ${aroundText(pr.reachOn, a.year)}.`
        : pr.later
          ? html`À ce rythme (≈${"\u00a0"}${about(pr.perMonth)}/mois), environ <b class="tnum">${about(pr.endOfYear)}</b> fin ${a.year}.`
          : html`Fin ${a.year} : environ <b class="tnum">${about(pr.endOfYear)}</b> ${ifPaid}.`}</p>
      ${!pr.reachOn && html`<p class="cc-gauge-text cc-proj">${pr.reachNextOn
        ? html`En ${nextYear}, à ce rythme (≈${"\u00a0"}${about(pr.perMonth)}/mois), ${eur(pr.target.amount)} seraient atteints vers ${aroundText(pr.reachNextOn, nextYear)}.`
        : html`Sur ${nextYear}, à ce rythme (≈${"\u00a0"}${about(pr.perMonth)}/mois) : environ ${about(pr.nextYear)}, ${pr.nextYear >= pr.target.amount * 90 ? "juste " : ""}sous ${what(pr.target)}.`}</p>`}
    </section>`}
    <${Collapsible} title="Comment c'est calculé">
      <p class="small sub cc-lead">${nb(`Seuils indicatifs ${a.year} (prestations de services), à vérifier avec ton comptable. Calcul : paiements notés dans ${APP_NAME}${a.before > 0 ? `, montant d'avant ${APP_NAME}` : ""}${pr ? `, rythme des ${pr.months > 1 ? `${pr.months} derniers mois pleins` : "dernier mois plein"}` : ""}.`)}</p>
    <//>
    <${BeforeSheet} open=${editing} year=${a.year} before=${a.before} onClose=${() => setEditing(false)} />`;
}

/**
 * « Déjà encaissé en 2026 avant Élan » : ce que le coach a encaissé cette année avant de noter ses paiements dans
 * l'app. Il compte pour la jauge des seuils (contrat K5, `revenueBefore`).
 * @param {{ open: boolean, year: string, before: number, onClose: () => void }} p
 */
function BeforeSheet({ open, year, before, onClose }) {
  const toast = useToast();
  const [text, setText] = useSeeded(open, () => (before > 0 ? num(Math.round(before) / 100, 2).replace(/\u202f|\u00a0/g, " ") : ""));
  const [error, setError] = useSeeded(open, () => "");
  const title = `Déjà encaissé en ${year} avant ${APP_NAME}`;
  /** @param {number|null} euros null : effacer */
  const commit = euros => {
    const now = Date.now();
    const token = store.update(euros == null ? "Montant d'avant effacé" : "Montant d'avant noté", x => E.setCoach(x, { revenueBefore: { [year]: euros } }, now));
    onClose();
    if (!token) return;
    haptic("success");
    toast(euros == null ? "Montant effacé." : nb(`${eur(euros)} comptés pour ${year}.`), { tone: "ok", undo: () => store.revert(token) });
  };
  const save = () => {
    const t = text.trim();
    if (!t) { if (before > 0) commit(null); else onClose(); return; }
    const v = parseEuros(t);
    if (!Number.isFinite(v) || v < 0 || v > 1000000) { setError(`Écris un montant comme 21000 ou 21 000, entre 0 et ${eur(1000000)}.`); return; }
    commit(Math.round(v * 100) / 100);
  };
  return html`<${Sheet} open=${open} onClose=${onClose} title=${title}
    footer=${html`${before > 0 && html`<${Button} kind="ghost" onClick=${() => commit(null)}>Effacer<//>`}
      <${Button} kind="secondary" onClick=${onClose}>Annuler<//>
      <${Button} kind="primary" icon="check" onClick=${save}>Enregistrer<//>`}>
    <div class="stack" style="--gap:12px">
      <p class="small sub cc-before-lead">${nb(`Ce que tu as encaissé depuis le 1er janvier ${year}, avant de suivre tes paiements dans ${APP_NAME}. Ça compte pour les seuils, pas dans tes revenus par mois.`)}</p>
      <${Field} label="Montant en euros" error=${error} hint="Ton relevé URSSAF te le donne.">
        <${Input} value=${text} onInput=${v => { setText(v); if (error) setError(""); }} inputMode="decimal" placeholder="21 000" label="Montant en euros" onEnter=${save} autoFocus=${true} />
      <//>
    </div>
  <//>`;
}

/**
 * « Exporter les paiements » : quelle année (l'année en cours, les années d'avant, ou tout), et les impayés des années
 * d'avant (cochés par défaut : ce qui reste dû ne disparaît jamais d'un export au 1er janvier). Livre des recettes en
 * CSV, Excel français (voir paymentRows) ; nom du fichier : « elan-paiements-2026.csv ».
 * @param {{ open: boolean, year: string, word: string, onClose: () => void }} p
 */
export function ExportSheet({ open, year, word, onClose }) {
  const toast = useToast();
  const [pick, setPick] = useSeeded(open, () => year);
  const [unpaid, setUnpaid] = useSeeded(open, () => true);
  const [busy, setBusy] = useState(false);
  const w = store.get();
  const years = open ? paymentYears(w, Date.now()) : [year];
  const options = [...years.slice(0, 3).map(y => ({ value: y, label: y })), { value: "tout", label: "Tout" }];
  const older = pick !== "tout" && paymentRows(w, Date.now(), word, { year: pick, unpaidBefore: true }).length > paymentRows(w, Date.now(), word, { year: pick }).length;
  const run = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const rows = paymentRows(store.get(), Date.now(), word, { year: pick, unpaidBefore: unpaid });
      const res = await saveText(`${slug(APP_NAME)}-paiements-${pick}.csv`, toCSV(rows));
      if (res !== "annule") {
        haptic("success");
        toast(rows.length > 1 ? "Fichier prêt." : `Fichier prêt (aucun paiement ${pick === "tout" ? "noté" : `en ${pick}`}).`, { tone: "ok", icon: "download" });
        onClose();
      }
    } catch (e) {
      logError("export-csv", e);
      toast("L'export n'a pas pu se faire. Réessaie.", { tone: "danger" });
    } finally { setBusy(false); }
  };
  return html`<${Sheet} open=${open} onClose=${onClose} title="Exporter les paiements"
    footer=${html`<${Button} kind="secondary" onClick=${onClose}>Annuler<//>
      <${Button} kind="primary" icon="download" loading=${busy} onClick=${run} label="Exporter les paiements de l'année (CSV)">Exporter<//>`}>
    <div class="stack" style="--gap:14px">
      <div class="field"><span class="label">Quelle année ?</span>
        <${Segmented} label="Année de l'export" value=${pick} onChange=${(/** @type {string} */ v) => setPick(v)} options=${options} />
      </div>
      ${older && html`<${List}>
        <${ToggleRow} icon="triangle-alert" tone="warn" title="Impayés d'avant" checked=${unpaid} onChange=${setUnpaid} sub=${`Ce qui reste dû d'avant ${pick}.`} />
      <//>`}
      <p class="small sub" style="margin:0">${nb("Un tableau qui s'ouvre dans Excel : chaque paiement, son échéance et le jour où tu l'as reçu.")}</p>
    </div>
  <//>`;
}

