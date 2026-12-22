// @ts-check
/* Activité (onglet coach) : l'argent du mois d'un coup d'œil, puis ce qui demande un geste (paiements en retard,
   forfaits à renouveler), les revenus des derniers mois, les seuils (franchise de TVA, plafond micro), le détail par
   élève et l'export CSV. Tout est calculé depuis le monde (activity-data.js) : rien n'est écrit en dur. Une invitation
   pas encore ouverte ne compte nulle part (ni attendu, ni élève actif, ni projection) : elle est dite à part. */
import { html, useEffect, useState, useMemo, useSeeded } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { store, useWorld, useNow, logError } from "../../lib/store.js";
import * as E from "../../engine/index.js";
import { eur, plural, cap, num, parseEuros, joinFr } from "../../lib/format.js";
import { fmtDM, fmtDayRel, fmtAgo, fmtShort } from "../../lib/dates.js";
import { toCSV, saveText } from "../../lib/csv.js";
import { haptic } from "../../lib/haptics.js";
import { APP_NAME } from "../../config.js";
import { PageHead, SectionHead, Card, Stat, Button, Avatar, Status, Chip, Chips, List, Row, Notice, Empty, ProgressBar, Field, Input, Segmented, ToggleRow } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { activityOf, paymentRows, paymentYears, monthLabel, monthShort, monthName, slug, nb, aroundText, followWords, arrivalOf, awaitedWords, soonWords, nextAfterOwed, invitesText, heldText, asksWords } from "./activity-data.js";
import { nameOf } from "./programs-bits.js";
import { RevenueChart } from "./activity-chart.js";
import { RemindSheet, remindersSent } from "./activity-remind.js";
import { RenewSheet, PaySheet } from "./client-admin.js";
import { TAP_GUARD_MS } from "./client-status.js";

/** « 8 déc. », « 1er déc. » @param {string} key */
const dm = key => fmtDM(key).replace(/^1 /, "1er ");
/** « dim. 27 déc. », « vendredi », « ven. 1er janv. » @param {string} key @param {string} today */
const rel = (key, today) => fmtDayRel(key, today).replace(/(^|\s)1 (?=\p{L}+\.?$)/u, "$11er ");

/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("./activity-data.js").ClientRow} ClientRow */
/** @typedef {import("./activity-data.js").LateItem} LateItem */
/** @typedef {import("./activity-data.js").ForfaitItem} ForfaitItem */
/** @typedef {import("./activity-remind.js").RemindTarget} RemindTarget */
/** @typedef {ReturnType<typeof activityOf>} Activity */

/** Centimes → « 1 240 € ». @param {number} c */
const money = c => eur(Math.round(c) / 100);
/** Écart signé en euros : « +120 € », « −40 € ». @param {number} c centimes */
const signedMoney = c => `${c > 0 ? "+" : "−"}${eur(Math.abs(Math.round(c)) / 100)}`;
/** « la période du 1er au 20 novembre », « le 1er novembre ». @param {string} to dernier jour comparé */
function periodText(to) {
  const d = Number(to.slice(8, 10));
  const m = monthName(to.slice(0, 7));
  return d === 1 ? `le 1er ${m}` : `la période du 1er au ${d} ${m}`;
}
const FORMULA = { mensuel: "Mensuel", forfait: "Forfait", seance: "À la séance" };
/** @param {ClientRow} r */
function formulaText(r) {
  if (r.formula === "forfait") return r.forfait ? `Forfait ${r.forfait.total} séances` : "Forfait";
  return r.formula ? FORMULA[r.formula] : "Non renseignée";
}
/** @param {ClientRow} r */
function priceText(r) {
  if (r.price == null) return "Prix non renseigné";
  return r.formula === "mensuel" ? `${eur(r.price)}/mois` : r.formula === "seance" ? `${eur(r.price)}/séance` : r.formula === "forfait" ? `${eur(r.price)} le forfait` : eur(r.price);
}
/** Garde un nombre avec son unité sur la même ligne (« 150 €/mois », « 8 déc. »). @param {string} s */
const keep = s => s.replace(/(\d) (?=[€\p{L}])/gu, "$1\u00a0");
/** Une date d'échéance d'un seul tenant (« lun. 28 déc. ») : sur une ligne étroite, elle passe entière à la ligne. @param {string} s */
const whole = s => s.replace(/ /g, "\u00a0");
/**
 * Suivi en pause ou terminé, en mots : « En pause jusqu'au 5 janv. », « Reprise prévue le 4 janv., à confirmer » (date
 * de reprise passée, suivi toujours en pause), « En pause », « Terminé le 21 déc. », « Terminé » ; "" pour un suivi
 * actif. @param {Client} c @param {string} today
 */
export const followText = (c, today) => followWords(c, today);
/**
 * Suivi en pause, mensuel : l'échéance du mois suspendue et la prochaine vraiment demandée (NC-08) : « échéance du
 * 28 déc. suspendue, puis jeu. 28 janv. ». "" sinon. @param {ClientRow} r @param {string} today
 */
function pauseDue(r, today) {
  if (r.client.status !== "en_pause") return "";
  const held = r.held ? `échéance du ${whole(dm(r.held))} suspendue` : "";
  const next = r.asked ? whole(rel(r.asked, today)) : "";
  return held && next ? `${held}, puis ${next}` : held || (next ? `prochaine échéance ${next}` : "");
}
/**
 * Échéance d'une ligne : un retard prime ; invitation pas encore ouverte : « À son arrivée » ; puis un paiement attendu
 * (« 130 € attendus depuis hier (5 janv.) · puis ven. 5 févr. ») ; en pause ou terminé, on le dit ; sinon la prochaine
 * échéance. @param {ClientRow} r @param {string} today
 */
export function dueText(r, today) {
  if (r.late.length) return keep(`Impayé depuis le ${dm(r.late[0].payment.date)}`);
  // Invitation pas encore ouverte : rien n'est dû avant l'arrivée.
  const due = arrivalOf(r.client);
  if (r.waiting) return r.formula === "seance" ? "À chaque séance" : !r.formula ? "Non prévue" : keep(due.left || (!due.paid ? "À son arrivée" : r.formula === "forfait" ? "Déjà payé" : "Déjà payée"));
  const follow = followText(r.client, today);
  if (follow) { const p = pauseDue(r, today); return keep(p ? `${follow} · ${p}` : follow); }
  const awaited = awaitedWords(r, today) || soonWords(r, today);
  if (awaited) { const next = nextAfterOwed(r, today); return keep(`${awaited}${next ? ` · puis ${next}` : ""}`); }
  if (r.nextDue) return keep(cap(rel(r.nextDue, today)));
  return r.formula === "seance" ? "À chaque séance" : r.formula === "forfait" ? "Au renouvellement" : "Non prévue";
}
/**
 * Ligne courte pour le téléphone : « 150 €/mois · échéance dim. 27 déc. » ; un paiement attendu passe devant :
 * « 130 € attendus depuis hier (5 janv.) · puis échéance ven. 5 févr. » (jamais une échéance future à côté d'un
 * badge « en attente »), comme ce qui manque à un mois payé en partie (« 100 € à payer dim. 28 févr. · puis… », V5C-02) ; invitation pas encore ouverte : « 150 €/mois · première échéance à son arrivée ».
 * @param {ClientRow} r @param {string} today
 */
export function rowSub(r, today) {
  const price = r.price == null ? "prix non renseigné" : eur(r.price);
  if (r.waiting && !r.late.length) {
    const due = arrivalOf(r.client);
    if (r.formula === "mensuel") return keep(`${r.price == null ? price : `${price}/mois`} · ${due.left || `première échéance ${due.paid ? "déjà payée" : "à son arrivée"}`}`);
    if (r.formula === "forfait") return keep(`Forfait · ${price} · ${due.left || (due.paid ? "déjà payé" : "à payer à son arrivée")}`);
  }
  const follow = followText(r.client, today);
  const tail = follow ? ` · ${follow[0].toLowerCase()}${follow.slice(1)}` : "";
  if (r.formula === "forfait") return keep(`Forfait · ${price}${r.forfait ? ` · ${r.forfait.used}/${r.forfait.total} séances` : ""}${tail}`);
  if (r.formula === "seance") return keep(`À la séance · ${price}${tail}`);
  if (r.formula !== "mensuel") return keep(`Formule non renseignée${tail}`);
  const awaited = !r.late.length && !follow ? awaitedWords(r, today) || soonWords(r, today) : "";
  if (awaited) { const next = nextAfterOwed(r, today); return keep(`${awaited}${next ? ` · puis échéance ${whole(next)}` : ""}`); }
  const held = follow ? pauseDue(r, today) : "";
  const due = r.late.length ? `impayé depuis le ${dm(r.late[0].payment.date)}` : follow ? `${tail.slice(3)}${held ? ` · ${held}` : ""}` : r.nextDue ? `échéance ${whole(rel(r.nextDue, today))}` : "";
  return keep(`${r.price == null ? price : `${price}/mois`}${due ? ` · ${due}` : ""}`);
}
/** @param {ClientRow} r */
function sessionsText(r) {
  if (r.forfait) return `${r.forfait.used}/${r.forfait.total}`;
  return `${r.monthSessions} ce mois`;
}
/**
 * Où en sont ses paiements (icône + mot) : « 150 € en retard » (rouge) ; « Échéance sam. 26 » (neutre) pour un
 * paiement à venir, « En attente » une fois son échéance arrivée (la ligne dit depuis quand) ; séances au-delà du forfait :
 * « Forfait dépassé », la pastille de sa fiche (RC-11) ; suivi terminé, payé et pas fait : « Payé d'avance » (RC-09) ; une séance dont
 * l'argent attend une réponse : « 1 séance à noter » (V5C-05) ; sinon « À jour » (vert) ; invitation pas encore ouverte : « Invitation envoyée », ou « à envoyer ».
 * @param {{ r: ClientRow, today: string }} p
 */
function PayStatus({ r, today }) {
  const b = payBadge(r, today);
  return b ? html`<${Status} tone=${b.tone} icon=${b.icon} label=${b.label} />` : html`<span class="xs muted">Aucun paiement</span>`;
}
/** Badge de la ligne (voir `PayStatus`), ou null sans paiement. @param {ClientRow} r @param {string} today */
export function payBadge(r, today) {
  if (r.late.length) return { tone: /** @type {const} */ ("danger"), icon: "triangle-alert", label: keep(`${eur(r.lateSum / 100)} en retard`) };
  if (r.owed && (r.waiting || E.beforeSession(r.owed) || r.owed.date <= today)) return { tone: /** @type {const} */ ("neutral"), icon: "clock", label: "En attente" };
  // La première des deux : un reste demandé d'avance peut attendre plus loin que la prochaine échéance (V5C-02).
  if (r.owed) return { tone: /** @type {const} */ ("neutral"), icon: "clock", label: keep(`Échéance ${rel(r.nextDue && r.nextDue < r.owed.date ? r.nextDue : r.owed.date, today)}`) };
  if (r.forfait && r.forfait.over > 0) return { tone: /** @type {const} */ ("warn"), icon: "triangle-alert", label: "Forfait dépassé" };
  if (r.prepaid) return { tone: /** @type {const} */ ("warn"), icon: "wallet", label: "Payé d'avance" };
  if (r.asks && asksWords(r.asks)) return { tone: /** @type {const} */ ("warn"), icon: "circle-help", label: keep(asksWords(r.asks)) };
  if (r.status === "paye") return { tone: /** @type {const} */ ("ok"), icon: undefined, label: "À jour" };
  if (r.waiting) return { tone: /** @type {const} */ ("info"), icon: "send", label: r.toSend ? "Invitation à envoyer" : "Invitation envoyée" };
  return null;
}

/** @param {{ base: string, mode?: 'demo'|'solo' }} props */
export function ActivityView({ base }) {
  const w = useWorld();
  const nav = useNav();
  const toast = useToast();
  const now = useNow(60000);
  const [filter, setFilter] = useState(/** @type {'tous'|'retard'|'forfaits'} */ ("tous"));
  const [remind, setRemind] = useState(/** @type {RemindTarget|null} */ (null));
  const [renew, setRenew] = useState(/** @type {string|null} */ (null));
  const [beforeOpen, setBeforeOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [paying, setPaying] = useState(/** @type {{clientId: string, paymentId: string}|null} */ (null));
  const a = activityOf(w, now);
  const sent = useMemo(() => (a.late.length ? remindersSent(w, now) : {}), [w, now, a.late.length]);
  const word = w.coach?.word || "élève";
  const words = `${word}s`;
  /** @param {Client} c */
  const open = c => nav.go(`${base}/eleve/${encodeURIComponent(c.id)}`);
  // Un signe grave attend le coach : pas de rappel d'argent à cet élève, comme dans la file ; le lien mène à sa carte (RC-07).
  const care = { of: (/** @type {Client} */ c) => E.careFirst(w, c, now), go: () => nav.go(base) };

  /** « Marquer payé » : jour de l'encaissement et mode de règlement d'abord (feuille). @param {LateItem} item */
  const markPaid = item => { haptic("tap"); setPaying({ clientId: item.client.id, paymentId: item.payment.id }); };
  const payClient = paying ? E.clientOf(w, paying.clientId) : null;
  const payment = payClient && payClient.billing ? (payClient.billing.payments || []).find(p => p && p.id === paying?.paymentId) || null : null;

  const todoCount = a.late.length + a.forfaits.length;
  // Séances que l'argent attend (pas notées, pas comptées) : tant qu'il y en a, rien n'est « à jour » (V5C-01, V5C-05).
  const asked = /** @type {(ClientRow & { asks: { noted: number, counted: number } })[]} */ (a.rows.filter(r => r.asks && asksWords(r.asks)));
  const renewing = renew ? E.clientOf(w, renew) : null;
  const rows = filter === "retard" ? a.rows.filter(r => r.late.length) : filter === "forfaits" ? a.rows.filter(r => r.forfaitSoon) : a.rows;
  return html`<div class="scroll"><div class="page wide cc-act">
    <${PageHead} eyebrow=${monthLabel(a.ym)} title="Activité"
      right=${html`<${Button} kind="secondary" size="s" icon="download" class="cc-export" onClick=${() => { haptic("tap"); setExportOpen(true); }}
        label="Exporter les paiements (CSV)">Exporter (CSV)<//>`} />

    <${Kpis} a=${a} words=${words} />

    <div class="cc-act-grid">
      <section class="section cc-act-todo" aria-labelledby="cc-todo">
        <${SectionHead} id="cc-todo" title=${html`À faire${todoCount ? html` <span class="cc-count tnum">${todoCount}</span>` : null}`} />
        ${todoCount === 0
          ? !asked.length && html`<${Notice} tone="ok" title="Tout est à jour">Aucun paiement en retard, aucun forfait à renouveler.<//>`
          : html`<div class="stack" style="--gap:10px">
              ${a.late.map(item => html`<${LateCard} key=${`p-${item.payment.id}`} item=${item} care=${care.of(item.client)} onCare=${care.go} sentAt=${sent[item.payment.id] || null} now=${now} onOpen=${open} onPaid=${markPaid}
                onRemind=${() => setRemind({ kind: "paiement", client: item.client, payment: item.payment, daysLate: item.daysLate })} />`)}
              ${a.forfaits.map(item => html`<${ForfaitCard} key=${`f-${item.client.id}`} item=${item} care=${care.of(item.client)} onCare=${care.go} onOpen=${open}
                onRenew=${() => { haptic("tap"); setRenew(item.client.id); }}
                onRemind=${() => setRemind({ kind: "forfait", client: item.client, forfait: item.forfait })} />`)}
            </div>`}
        ${asked.length > 0 && html`<div class=${todoCount ? "mt12" : ""}><${Notice} icon="circle-help" title=${cap(asksWords(asked.reduce((n, r) => ({ noted: n.noted + r.asks.noted, counted: n.counted + r.asks.counted }), { noted: 0, counted: 0 })))}
            action=${html`<${Button} kind="secondary" size="s" onClick=${() => { haptic("tap"); if (asked.length > 1) nav.go(base); else open(asked[0].client); }}>${asked.length > 1 ? "Ouvrir « À traiter »" : "Ouvrir sa fiche"}<//>`}>${E.endDot(`Pas encore ${asked.reduce((n, r) => n + r.asks.noted + r.asks.counted, 0) > 1 ? "comptées" : "comptée"} : ${joinFr(asked.map(r => E.shownName(w, r.client)))}`)}<//></div>`}
      </section>
      <div class="cc-act-side">
        <section class="section" aria-labelledby="cc-rev">
          <${SectionHead} id="cc-rev" title="Revenus par mois" />
          <${Revenue} a=${a} />
        </section>
        <section class="section" aria-labelledby="cc-seuils">
          <${SectionHead} id="cc-seuils" title="Seuils" />
          <${Thresholds} a=${a} onBefore=${() => setBeforeOpen(true)} />
        </section>
      </div>
    </div>

    <section class="section" aria-labelledby="cc-par">
      <${SectionHead} id="cc-par" title=${`Par ${word}`} />
      ${a.rows.length > 0 && html`<${Chips} label=${`Filtrer les ${words}`}>
        <${Chip} pressed=${filter === "tous"} count=${a.rows.length} onClick=${() => setFilter("tous")}>Tous<//>
        <${Chip} pressed=${filter === "retard"} count=${a.rows.filter(r => r.late.length).length} onClick=${() => setFilter("retard")}>En retard<//>
        <${Chip} pressed=${filter === "forfaits"} count=${a.rows.filter(r => r.forfaitSoon).length} onClick=${() => setFilter("forfaits")}>Forfaits à renouveler<//>
      <//>`}
      <div class="mt12">
        ${a.rows.length === 0
          ? html`<${Card}><${Empty} icon="users" title=${`Aucun ${word} pour l'instant`} text=${`Invite ton premier ${word} : ses paiements apparaîtront ici.`}
              action=${html`<${Button} icon="user-plus" onClick=${() => nav.go(`${base}/inviter`)}>Inviter<//>`} /><//>`
          : rows.length === 0
            ? html`<${Notice} tone="ok">${filter === "retard" ? "Aucun paiement en retard." : "Aucun forfait ne se termine bientôt."}<//>`
            : html`<${ClientTable} rows=${rows} today=${a.today} word=${word} onOpen=${open} />`}
      </div>
    </section>

    <section class="section">
      <${Notice} icon="info">${nb("Encaissement en ligne (carte, prélèvement), relances automatiques et factures conformes : dans la prochaine version.")}<//>
    </section>
    <${RemindSheet} target=${remind} onClose=${() => setRemind(null)} />
    ${renewing && html`<${RenewSheet} w=${w} client=${renewing} now=${now} onClose=${() => setRenew(null)} />`}
    ${payClient && payment && html`<${PaySheet} key=${payment.id} w=${w} client=${payClient} payment=${payment} mode="encaisser" now=${now} onClose=${() => setPaying(null)} />`}
    <${BeforeSheet} open=${beforeOpen} year=${a.year} before=${a.before} onClose=${() => setBeforeOpen(false)} />
    <${ExportSheet} open=${exportOpen} year=${a.year} word=${word} onClose=${() => setExportOpen(false)} />
  </div></div>`;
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
      <${Field} label="Montant en euros" error=${error} hint="Ton comptable ou ton relevé URSSAF te le donne.">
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
function ExportSheet({ open, year, word, onClose }) {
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
      <${Button} kind="primary" icon="download" loading=${busy} onClick=${run} label="Exporter les paiements de l'année (CSV)">Exporter (CSV)<//>`}>
    <div class="stack" style="--gap:14px">
      <div class="field"><span class="label">Quelle année ?</span>
        <${Segmented} label="Année de l'export" value=${pick} onChange=${(/** @type {string} */ v) => setPick(v)} options=${options} />
      </div>
      ${pick !== "tout" && html`<${List}>
        <${ToggleRow} icon="triangle-alert" tone="warn" title="Impayés d'avant" checked=${unpaid} onChange=${setUnpaid}
          sub=${older ? `Ce qui reste dû d'avant ${pick}, avec son échéance.` : `Aucun impayé avant ${pick}.`} />
      <//>`}
      <p class="small sub" style="margin:0">${nb("Un paiement compte l'année où tu l'as encaissé ; un impayé, celle de son échéance. Colonnes : échéance, encaissé le, montant, statut, mode de règlement, reste dû.")}</p>
    </div>
  <//>`;
}

/**
 * Les quatre chiffres du mois, comparés à la même période du mois dernier (ton neutre), puis les invitations pas encore
 * ouvertes, à part : elles ne comptent dans aucun chiffre avant l'arrivée ; puis les échéances suspendues par une pause
 * (hors de l'attendu, NC-08). Les suivis en pause ne comptent pas parmi les actifs : le chiffre le dit.
 * @param {{ a: Activity, words: string }} p
 */
function Kpis({ a, words }) {
  const prev = monthShort(a.prevYm);
  /** @param {number} d @param {(d: number) => string} fmt */
  const cmp = (d, fmt) => (d === 0 ? { delta: `Stable vs ${prev}`, dir: /** @type {const} */ ("flat") } : { delta: `${fmt(d)} vs ${prev}`, dir: d > 0 ? /** @type {const} */ ("up") : /** @type {const} */ ("down") });
  const paid = a.paidMonth || a.paidPrev ? cmp(a.paidMonth - a.paidPrev, signedMoney) : { delta: null, dir: /** @type {const} */ ("flat") };
  const act = cmp(a.active - a.activePrev, d => `${d > 0 ? "+" : "−"}${num(Math.abs(d), 0)}`);
  // Suivis en pause : pas comptés parmi les actifs, le chiffre le dit (NC-08).
  const pausedSub = a.paused > 0 ? `${plural(a.paused, "suivi en pause", "suivis en pause")}, non ${a.paused > 1 ? "comptés" : "compté"}` : null;
  const ses = a.sessions || a.sessionsPrev ? cmp(a.sessions - a.sessionsPrev, d => `${d > 0 ? "+" : "−"}${num(Math.abs(d), 0)}`) : { delta: null, dir: /** @type {const} */ ("flat") };
  const over = a.overTotal > 0 ? `${money(a.overTotal)} au-delà ${a.rows.filter(r => r.forfait && r.forfait.over > 0).length > 1 ? "des forfaits" : "d'un forfait"}` : "";
  const expectedSub = a.lateTotal > 0 ? html`<span class="cc-late-sub">dont ${money(a.lateTotal)} en retard</span>${over && html`<br />et ${over}`}` : over ? `dont ${over}` : a.expected > 0 ? "Reste à encaisser" : "Rien en attente";
  return html`<div>
    <div class="kpis">
      <${Card} class="cc-kpi"><${Stat} k="Encaissé ce mois" v=${money(a.paidMonth)} delta=${paid.delta} dir=${paid.dir} /><//>
      <${Card} class="cc-kpi"><${Stat} k="Attendu ce mois" v=${money(a.expected)} sub=${expectedSub} /><//>
      <${Card} class="cc-kpi"><${Stat} k=${`${cap(words)} actifs`} v=${num(a.active, 0)} delta=${act.delta} dir=${act.dir} sub=${pausedSub} /><//>
      <${Card} class="cc-kpi"><${Stat} k=${`Séances faites par tes ${words}`} v=${num(a.sessions, 0)} delta=${ses.delta} dir=${ses.dir}
        sub=${a.sessionsWithMe > 0 ? `dont ${a.sessionsWithMe} avec toi, en présentiel` : null} /><//>
    </div>
    ${a.invites.length > 0 && html`<p class="small cc-invites"><${Icon} name="send" size=${16} /><span>${nb(`${cap(invitesText(a.invites, nameOf))}.`)}</span></p>`}
    ${a.held.length > 0 && html`<p class="small cc-invites cc-held"><${Icon} name="circle-pause" size=${16} /><span>${nb(heldText(a.held, a.today, nameOf))}</span></p>`}
    <p class="xs muted cc-foot">Comparaisons avec ${periodText(a.prevTo)}.</p>
  </div>`;
}

/**
 * Pourquoi aucun rappel ne part pour l'instant, et le chemin vers l'alerte (RC-07). L'écran change un instant après : le second
 * toucher d'un doigt qui insiste (60 à 300 ms) tombe ici, jamais sur un bouton de la file.
 * @param {{ text: string, onCare: () => void }} p
 */
function CareFirst({ text, onCare }) {
  const [going, setGoing] = useState(false);
  useEffect(() => { if (!going) return undefined; const id = setTimeout(() => { setGoing(false); onCare(); }, TAP_GUARD_MS); return () => clearTimeout(id); }, [going]);
  return html`<button type="button" class="cc-care" onClick=${() => { haptic("tap"); setGoing(true); }}><${Icon} name="shield-alert" size=${18} /><span class="grow">${nb(text)}</span><${Icon} name="chevron-right" class="chev" /></button>
    ${going && html`<div class="ca-tapguard" aria-hidden="true"></div>`}`;
}

/**
 * Paiement en retard : marquer payé, ou relancer. `care` : un signe grave attend le coach, prendre des nouvelles d'abord.
 * @param {{ item: LateItem, care: string, onCare: () => void, sentAt: number|null, now: number, onOpen: (c: Client) => void, onPaid: (i: LateItem) => void, onRemind: () => void }} p
 */
function LateCard({ item, care, onCare, sentAt, now, onOpen, onPaid, onRemind }) {
  const c = item.client, p = item.payment;
  const name = `${c.firstName} ${c.lastName}`.trim();
  return html`<${Card} class="cc-todo">
    <div class="cc-todo-head">
      <button type="button" class="cc-who" onClick=${() => onOpen(c)} aria-label=${`Fiche ${E.deNom(name)}`}>
        <${Avatar} person=${c} />
        <span class="grow stack" style="--gap:4px">
          <span class="strong wrap-any">${name}</span>
          <span class="cc-todo-line"><${Status} tone="danger" icon="triangle-alert" label=${`En retard de ${plural(item.daysLate, "jour")}`} />
            <span class="small muted">${p.restOf ? "reste d'un paiement, " : ""}échéance du ${whole(dm(p.date))}</span></span>
          ${sentAt && html`<span class="small muted cc-sent"><${Icon} name="send" size=${14} /> Rappel envoyé ${fmtAgo(sentAt, now)}</span>`}
        </span>
      </button>
      <span class="cc-amount tnum">${eur(p.amount)}</span>
    </div>
    ${care && html`<${CareFirst} text=${care} onCare=${onCare} />`}
    <div class=${`cc-todo-actions${care ? " one" : ""}`}>
      <${Button} kind="ok-soft" icon="check" onClick=${() => onPaid(item)}>Marquer payé<//>
      ${!care && html`<${Button} kind="secondary" icon="send" onClick=${onRemind}>Relancer<//>`}
    </div>
  <//>`;
}

/**
 * Forfait bientôt fini, terminé ou dépassé : « Renouveler le forfait » (action principale), ou préparer un rappel.
 * Les séances décomptées au-delà du forfait sont dites telles quelles : elles sont dues. `care` : comme `LateCard`.
 * @param {{ item: ForfaitItem, care: string, onCare: () => void, onOpen: (c: Client) => void, onRenew: () => void, onRemind: () => void }} p
 */
function ForfaitCard({ item, care, onCare, onOpen, onRenew, onRemind }) {
  const c = item.client, f = item.forfait;
  const name = `${c.firstName} ${c.lastName}`.trim();
  // Fin : la dernière séance prévue par l'agenda quand il la place (la même que la file), sinon une estimation.
  const end = !f.endsAround ? "" : f.endPlanned ? ` · dernière séance prévue ${fmtShort(f.endsAround)}` : ` · fin vers le ${dm(f.endsAround)}`;
  const line = f.over > 0 ? `${plural(f.over, "séance")} au-delà du forfait, encore ${f.over > 1 ? "dues" : "due"}`
    : f.left <= 0 ? E.forfaitUsedText(f)
    : `${plural(f.left, "séance restante", "séances restantes")}${end}`;
  // Le compte dit « décomptées » : une absence décomptée en fait partie, ce n'est pas une séance faite.
  const done = `${E.forfaitUsedText(f)}${f.over ? `, soit ${f.over} au-delà du forfait` : ""}`;
  return html`<${Card} class="cc-todo">
    <div class="cc-todo-head">
      <button type="button" class="cc-who" onClick=${() => onOpen(c)} aria-label=${`Fiche ${E.deNom(name)}`}>
        <${Avatar} person=${c} />
        <span class="grow stack" style="--gap:4px">
          <span class="strong wrap-any">${name}</span>
          <span class="cc-todo-line"><${Status} tone="warn" icon=${f.over > 0 ? "triangle-alert" : "hourglass"} label=${f.over > 0 ? "Forfait dépassé" : f.left <= 0 ? "Forfait terminé" : "Bientôt fini"} />
            <span class=${f.over > 0 ? "small strong" : "small muted"}>${line}</span></span>
        </span>
      </button>
      <span class="cc-amount tnum" aria-label=${done}>${f.used}/${f.total}</span>
    </div>
    <${ProgressBar} value=${f.total ? f.used / f.total : 0} tone="warn" label=${`Forfait : ${done}`} height=${6} />
    ${care && html`<${CareFirst} text=${care} onCare=${onCare} />`}
    <div class="cc-todo-actions fit">
      <${Button} kind="primary" icon="repeat" onClick=${onRenew}>Renouveler le forfait<//>
      ${!care && html`<${Button} kind="secondary" icon="send" onClick=${onRemind}>Préparer un rappel<//>`}
    </div>
  <//>`;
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

/**
 * Chiffre d'affaires de l'année face aux seuils (indicatifs) : déjà encaissé avant l'app + noté dans l'app, rythme et
 * projection, ton neutre, alerte ambre à 80 %.
 * @param {{ a: Activity, onBefore: () => void }} p
 */
function Thresholds({ a, onBefore }) {
  const ts = a.thresholds;
  const scale = ts[ts.length - 1].amount * 100;
  const fillBefore = Math.min(1, a.before / scale);
  const fill = Math.min(1, a.total / scale);
  const near = ts.find(t => t.near);
  const passed = ts.filter(t => t.passed);
  const alert = !!near || passed.length > 0;
  const next = ts.find(t => !t.passed);
  const what = (/** @type {{ id: string }} */ t) => (t.id === "tva" ? "le seuil de TVA" : "le plafond micro-entreprise");
  const pr = a.projection;
  const nextYear = String(Number(a.year) + 1);
  // La projection compte aussi ce qui est en retard (il est attendu) : la phrase le dit.
  const ifPaid = `si tout ce qui est attendu est payé${a.lateTotal > 0 ? ", retard compris" : ""}`;
  return html`<${Card}>
    <div class="between cc-rev-head">
      <div class="stack" style="--gap:2px">
        <span class="xs muted">Chiffre d'affaires ${a.year}, encaissé depuis le 1er janvier</span>
        <span class="mid-num">${money(a.total)}</span>
      </div>
    </div>
    ${(a.before > 0 || !a.covered) && html`<div class="cc-before">
      ${a.before > 0
        ? html`<span class="small sub">${nb(`dont ${money(a.before)} avant ${APP_NAME} et ${money(a.ytd)} notés dans ${APP_NAME}`)}</span>
          <${Button} kind="ghost" size="s" icon="pencil" class="cc-before-edit" onClick=${onBefore} label=${`Modifier le montant encaissé en ${a.year} avant ${APP_NAME}`}>Modifier<//>`
        : html`<span class="small sub">${nb(`Déjà encaissé en ${a.year} avant ${APP_NAME} ?`)}</span>
          <${Button} kind="secondary" size="s" icon="plus" class="cc-before-edit" onClick=${onBefore}>Indiquer<//>`}
    </div>`}
    <div class="cc-gauge mt16" role="img" aria-label=${`${money(a.total)} encaissés en ${a.year}${a.before > 0 ? `, dont ${money(a.before)} avant ${APP_NAME}` : ""}. ${ts.map(t => `${t.label} : ${eur(t.amount)}, tu en es à ${Math.round(t.ratio * 100)} %`).join(". ")}.`}>
      <div class=${`cc-gauge-track${alert ? " warn" : ""}`}>
        <i style=${`width:${(fill * 100).toFixed(2)}%`}></i>
        ${a.before > 0 && html`<i class="cc-gauge-before" style=${`width:${(fillBefore * 100).toFixed(2)}%`}></i>`}
      </div>
      ${ts.map(t => {
        const at = (t.amount * 100) / scale;
        return html`<span key=${t.id} class=${`cc-tick${at >= 0.999 ? " end" : ""}${t.passed ? " passed" : ""}`} style=${`left:${(at * 100).toFixed(2)}%`}>
          <b class="tnum">${eur(t.amount)}</b><span>${t.short}</span>
        </span>`;
      })}
    </div>
    ${a.before > 0 && html`<div class="chart-legend cc-gauge-legend" aria-hidden="true">
      <span><i class=${`sw cc-sw-before${alert ? " warn" : ""}`}></i>Avant ${APP_NAME}</span><span><i class=${`sw cc-sw-app${alert ? " warn" : ""}`}></i>Noté dans ${APP_NAME}</span>
    </div>`}
    <p class="small cc-gauge-text">${next
      ? html`Encore <b class="tnum">${eur(Math.max(0, next.amount - Math.round(a.total) / 100))}</b> avant ${what(next)}.`
      : html`Les deux seuils sont dépassés.`}</p>
    ${pr && pr.target && html`<p class="small cc-gauge-text cc-proj">${pr.reachOn
      ? html`${pr.later ? html`À ce rythme (≈${"\u00a0"}${about(pr.perMonth)}/mois)` : cap(ifPaid)}, <b class="tnum">${eur(pr.target.amount)}</b> atteints vers ${aroundText(pr.reachOn, a.year)}.`
      : html`${pr.later
        ? html`À ce rythme (≈${"\u00a0"}${about(pr.perMonth)}/mois), environ <b class="tnum">${about(pr.endOfYear)}</b> fin ${a.year}.`
        : html`Fin ${a.year} : environ <b class="tnum">${about(pr.endOfYear)}</b> ${ifPaid}.`} ${pr.reachNextOn
        ? html`En ${nextYear}, à ce rythme (≈${"\u00a0"}${about(pr.perMonth)}/mois), ${eur(pr.target.amount)} seraient atteints vers ${aroundText(pr.reachNextOn, nextYear)}.`
        : html`Sur ${nextYear}, à ce rythme (≈${"\u00a0"}${about(pr.perMonth)}/mois) : environ ${about(pr.nextYear)}, ${pr.nextYear >= pr.target.amount * 90 ? "juste " : ""}sous ${what(pr.target)}.`}`}</p>`}
    ${alert && html`<div class="mt12"><${Notice} tone="warn" title=${near ? `Tu approches du seuil : ${lc1(near.short)} (${Math.round(near.ratio * 100)} %)` : `Seuil dépassé : ${lc1(passed[passed.length - 1].short)}`}>
      Parles-en à ton comptable pour anticiper (TVA, statut).<//></div>`}
    <p class="xs muted mt12 cc-note"><${Icon} name="info" size=${14} />${nb(`Seuils indicatifs ${a.year} (prestations de services), à vérifier avec ton comptable. Calcul : paiements notés dans ${APP_NAME}${a.before > 0 ? `, montant d'avant ${APP_NAME}` : ""}${pr ? `, rythme des ${pr.months > 1 ? `${pr.months} derniers mois pleins` : "dernier mois plein"}` : ""}.`)}</p>
  <//>`;
}

/** Tableau (écran large) ou rangées (téléphone). @param {{ rows: ClientRow[], today: string, word: string, onOpen: (c: Client) => void }} p */
function ClientTable({ rows, today, word, onOpen }) {
  return html`
    <div class="cc-only-wide">
      <div class="card cc-table-card">
        <table class="cc-table">
          <caption class="sr-only">Paiements et formules par ${word}</caption>
          <thead><tr>
            <th scope="col">${cap(word)}</th><th scope="col">Formule</th><th scope="col">Prix</th>
            <th scope="col">Prochaine échéance</th><th scope="col">Séances</th><th scope="col">Paiements</th>
          </tr></thead>
          <tbody>
            ${rows.map(r => {
              const c = r.client, name = `${c.firstName} ${c.lastName}`.trim();
              return html`<tr key=${c.id} onClick=${() => onOpen(c)} class=${r.late.length ? "late" : undefined}>
                <td><button type="button" class="cc-cell-who" onClick=${(/** @type {Event} */ e) => { e.stopPropagation(); onOpen(c); }} aria-label=${`Fiche ${E.deNom(name)}`}>
                  <${Avatar} person=${c} size="s" /><span class="clamp1">${name}</span></button></td>
                <td><span class="clamp1">${keep(formulaText(r))}</span></td>
                <td class="tnum"><span class="clamp1">${keep(priceText(r))}</span></td>
                <td>${r.client.status === "en_pause" ? html`<span>${dueText(r, today)}</span>` : html`<span class="clamp1">${dueText(r, today)}</span>`}</td>
                <td class="tnum">${r.forfait ? html`<span class="cc-ses">${sessionsText(r)}${r.forfaitSoon ? html` <${Icon} name=${r.forfait.over > 0 ? "triangle-alert" : "hourglass"} size=${14}
                  title=${r.forfait.over > 0 ? `Forfait dépassé : ${plural(r.forfait.over, "séance")} au-delà` : r.forfait.left <= 0 ? "Forfait terminé" : "Forfait bientôt fini"} />` : null}</span>` : sessionsText(r)}</td>
                <td><${PayStatus} r=${r} today=${today} /></td>
              </tr>`;
            })}
          </tbody>
        </table>
      </div>
    </div>
    <div class="cc-only-narrow">
      <${List} label=${`Paiements par ${word}`}>
        ${rows.map(r => {
          const c = r.client;
          return html`<${Row} key=${c.id} avatar=${html`<${Avatar} person=${c} />`} title=${`${c.firstName} ${c.lastName}`.trim()}
            sub=${rowSub(r, today)}
            right=${html`<${PayStatus} r=${r} today=${today} />`} onClick=${() => onOpen(c)} />`;
        })}
      <//>
    </div>`;
}
