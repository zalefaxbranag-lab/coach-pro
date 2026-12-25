// @ts-check
/* Paiements (onglet coach) : « Qui me doit quoi ? ». Un grand chiffre (encaissé ce mois-ci) et la phrase qui dit le reste ;
   « À relancer » (en retard) et « À recevoir » (l'échéance est arrivée), une ligne par personne ; « À prévoir », les forfaits qui finissent et les séances pas comptées ; puis des
   lignes qui ouvrent leur page : `${base}/activite/<page>` (par élève, chiffres du mois, seuils), et l'export. */
import { html, useEffect, useState, useMemo } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { useWorld, useNow } from "../../lib/store.js";
import * as E from "../../engine/index.js";
import { eur, plural, cap, joinFr } from "../../lib/format.js";
import { fmtAgo, fmtDM, fmtShort } from "../../lib/dates.js";
import { haptic } from "../../lib/haptics.js";
import { PageHead, TopBar, SectionHead, Card, Button, Avatar, Badge, List, Row, Empty, ProgressBar, SearchInput } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { Icon } from "../../ui/icons.js";
import { useReveal } from "../../ui/reveal.js";
import { activityOf, nb, asksWords, monthShort } from "./activity-data.js";
import { ByStudent, money, rowWords } from "./activity-rows.js";
import { ExportSheet, MonthPage, YearPage, yearWords } from "./activity-year.js";
import { RemindSheet, remindersSent, targetOfCard } from "./activity-remind.js";
import { RenewSheet, PaySheet, PaymentSheet } from "./client-admin.js";
import { TAP_GUARD_MS } from "./client-status.js";

export { followText, dueText, rowSub, payBadge } from "./activity-rows.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("./activity-data.js").ClientRow} ClientRow */
/** @typedef {import("./activity-data.js").LateItem} LateItem */
/** @typedef {import("./activity-data.js").ForfaitItem} ForfaitItem */
/** @typedef {import("./activity-remind.js").RemindTarget} RemindTarget */
/** @typedef {ReturnType<typeof activityOf>} Activity */

/** « 8 déc. », « 1er déc. » @param {string} key */
const dm = key => fmtDM(key).replace(/^1 /, "1er ");

/** Une personne en retard : ses paiements du plus ancien au plus récent, leur total. @typedef {{ client: Client, items: LateItem[], sum: number, days: number }} Owing */
/**
 * Qui relancer : une entrée par personne, la plus en retard d'abord, même si elle doit plusieurs mois. Pur.
 * @param {LateItem[]} late @returns {Owing[]}
 */
export function owingOf(late) {
  /** @type {Map<string, Owing>} */
  const by = new Map();
  for (const it of late) {
    const o = by.get(it.client.id) || { client: it.client, items: [], sum: 0, days: 0 };
    o.items.push(it); o.sum += Math.round(it.payment.amount * 100); o.days = Math.max(o.days, it.daysLate);
    by.set(it.client.id, o);
  }
  return [...by.values()].map(o => ({ ...o, items: o.items.sort((x, y) => y.daysLate - x.daysLate) })).sort((x, y) => y.days - x.days);
}

/**
 * Le grand chiffre et sa phrase. Début de mois, rien d'encaissé : ce qui est attendu passe devant (jamais un « 0 € » en grand).
 * Null : ni l'un ni l'autre. Pur. @param {{ paidMonth: number, expected: number, lateTotal: number }} a
 */
export function headline(a) {
  const late = a.lateTotal > 0 ? `${money(a.lateTotal)} en retard` : "";
  if (a.paidMonth > 0) return { label: "Encaissé ce mois-ci", amount: money(a.paidMonth), say: a.expected > 0 ? `Encore ${money(a.expected)} attendus` : "Plus rien d'attendu ce mois-ci.", join: ", dont ", late };
  return a.expected > 0 ? { label: "Attendu ce mois-ci", amount: money(a.expected), say: "Rien d'encaissé pour l'instant", join: ", et ", late } : null;
}

/** @param {{ base: string, page?: string, mode?: 'demo'|'solo' }} props `page` : « eleves », « mois », « seuils » ; vide : l'écran. */
export function ActivityView({ base, page = "" }) {
  const w = useWorld();
  const now = useNow(60000);
  const a = useMemo(() => activityOf(w, now), [w, now]);
  const word = w.coach?.word || "élève";
  const at = page === "eleves" && a.rows.length ? { title: `Par ${word}`, wide: true, view: html`<${ByStudent} a=${a} base=${base} word=${word} />` }
    : page === "mois" ? { title: "Chiffres du mois", view: html`<${MonthPage} a=${a} words=${`${word}s`} />` }
    : page === "seuils" ? { title: "Seuils de l'année", view: html`<${YearPage} a=${a} />` } : null;
  if (at) return html`<div class="scroll">
    <${TopBar} title=${at.title} fallback=${`${base}/activite`} />
    <div class=${`page wrap-rows cc-act cc-act-page${at.wide ? " wide" : ""}`}>${at.view}</div>
  </div>`;
  return html`<${Payments} w=${w} a=${a} now=${now} base=${base} word=${word} />`;
}

/** Personnes « à recevoir » montrées d'abord ; les autres derrière « Voir les N autres ». */
const FIRST = 6;

/** L'écran : le chiffre, à relancer, à recevoir, à prévoir, les lignes. @param {{ w: World, a: Activity, now: number, base: string, word: string }} p */
function Payments({ w, a, now, base, word }) {
  const nav = useNav();
  const [remind, setRemind] = useState(/** @type {RemindTarget|null} */ (null));
  const [renew, setRenew] = useState("");
  const [asking, setAsking] = useState(false);
  const [exporting, setExporting] = useState(false);
  /** Paiement à noter : `payment`, celui-là ; sinon la feuille demande « C'est pour quoi ? ». */
  const [paying, setPaying] = useState(/** @type {{ id: string, payment?: string }|null} */ (null));
  const sent = useMemo(() => (a.late.length ? remindersSent(w, now) : {}), [w, now, a.late.length]);
  const owing = useMemo(() => owingOf(a.late), [a]), getting = useMemo(() => owingOf(a.toGet), [a]);
  const [allDue, setAllDue] = useState(false);
  const go = (/** @type {string} */ to) => () => nav.go(`${base}${to}`);
  /** Ses paiements, tout droit : c'est là que tout se règle, ses séances pas comptées aussi (RC1-13). @param {Client} c */
  const fiche = c => nav.go(`${base}/eleve/${encodeURIComponent(c.id)}?tab=activite`);
  // Un signe grave attend le coach : pas de rappel d'argent à cette personne, comme dans la file ; le lien mène à sa carte (RC-07).
  const care = (/** @type {Client} */ c) => E.careFirst(w, c, now), toCare = () => nav.go(base);
  // Séances que l'argent attend (pas notées, pas comptées) : tant qu'il y en a, rien n'est « à jour » (V5C-01, V5C-05).
  const asked = a.rows.filter(r => r.asks && asksWords(r.asks));
  const head = headline(a), priced = a.rows.some(r => r.price != null), soon = a.forfaits.length + asked.length > 0;
  const client = paying ? E.clientOf(w, paying.id) : null, renewing = renew ? E.clientOf(w, renew) : null;
  const payment = client && paying?.payment ? (client.billing?.payments || []).find(p => p && p.id === paying.payment) || null : null;

  /** Plusieurs mois dus : la feuille les montre tous ; un seul : le sien. @param {Owing} o */
  const paid = o => { haptic("tap"); setPaying(o.items.length > 1 ? { id: o.client.id } : { id: o.client.id, payment: o.items[0].payment.id }); };
  /** Un seul rappel pour le total : la carte de la file quand elle les réunit. @param {Owing} o */
  const reminder = o => {
    const it = o.items[0], card = o.items.length > 1 ? E.queue(w, now).find(c => c.type === "activite" && c.clientId === o.client.id && c.ref && Array.isArray(c.ref.cardIds)) : null;
    setRemind((card && targetOfCard(w, card, now)) || { kind: "paiement", client: o.client, payment: it.payment, daysLate: it.daysLate });
  };
  const note = () => { haptic("tap"); if (a.rows.length === 1) setPaying({ id: a.rows[0].client.id }); else setAsking(true); };

  if (!a.rows.length) return html`<div class="scroll"><div class="page cc-act">
    <${PageHead} title="Paiements" />
    <${Card}><${Empty} icon="wallet" title="Tes paiements se suivront ici" text=${nb(`Ajoute un ${word}, fixe son tarif : l'app te dit qui a payé, et qui relancer.`)}
      action=${html`<${Button} kind="primary" icon="user-plus" onClick=${go("/inviter")}>Ajouter un ${word}<//>`} /><//>
    <div class="mt16"><${List}><${YearRow} a=${a} onClick=${go("/activite/seuils")} /><//></div>
  </div></div>`;

  return html`<div class="scroll"><div class="page wide wrap-rows cc-act">
    <${PageHead} title="Paiements" />
    <div class="cc-act-grid">
      <div class="cc-act-col">
        <${Card} class="cc-head">
          ${head ? html`
            <div class="cc-head-top"><div class="stack" style="--gap:6px"><span class="small sub">${head.label}</span><span class=${head.amount.length > 9 ? "cc-huge long" : "cc-huge"}>${head.amount}</span></div><${MonthSpark} a=${a} /></div>
            ${a.bestMonth && html`<div><${Badge} tone="gold" icon="trophy">Ton meilleur mois<//></div>`}
            ${a.paidMonth > 0 && a.expected > 0 && html`<${MonthBar} a=${a} />`}
            <p class="sub cc-say">${nb(head.say)}${head.late ? html`${head.join}<b class="cc-flag danger">${head.late}</b>.` : head.say.endsWith(".") ? "" : "."}</p>`
          : html`<p class="sub cc-say">${priced ? "Rien d'attendu ce mois-ci." : `Fixe le tarif de chaque ${word} : l'app compte le reste.`}</p>`}
          ${head || priced ? html`<${Button} kind="primary" icon="plus" block onClick=${note}>Noter un paiement reçu<//>`
            : html`<${Button} kind="primary" icon="euro" block onClick=${go("/moi/tarifs")}>Fixer mes tarifs<//>`}
        <//>
        ${owing.length > 0 && html`<section class="section" aria-labelledby="cc-relancer">
            <${SectionHead} id="cc-relancer" title="À relancer" />
            <div class="card cc-owes">${owing.map(o => html`<${OwingItem} key=${o.client.id} o=${o} care=${care(o.client)} onCare=${toCare} sentAt=${Math.max(0, ...o.items.map(i => sent[i.payment.id] || 0))} now=${now}
              onOpen=${fiche} onPaid=${() => paid(o)} onRemind=${() => reminder(o)} />`)}</div>
          </section>`}
        ${getting.length > 0 && html`<section class="section" aria-labelledby="cc-recevoir">
            <${SectionHead} id="cc-recevoir" title="À recevoir" />
            <div class="card cc-owes">${(allDue || getting.length <= FIRST + 1 ? getting : getting.slice(0, FIRST)).map(o => html`<${DueItem} key=${o.client.id} o=${o} today=${a.today} onOpen=${fiche} onPaid=${() => paid(o)} />`)}</div>
            ${!allDue && getting.length > FIRST + 1 && html`<button type="button" class="btn ghost ca-tap" onClick=${() => { haptic("tick"); setAllDue(true); }}>Voir les ${getting.length - FIRST} autres</button>`}
          </section>`}
        ${head && !owing.length && !getting.length && !asked.length && !a.overTotal && html`<p class="cc-calm"><${Icon} name="circle-check" size=${20} />Tout le monde est à jour.</p>`}
      </div>
      <div class="cc-act-col">
        ${soon && html`<section class="section" aria-labelledby="cc-prevoir">
          <${SectionHead} id="cc-prevoir" title="À prévoir" />
          <div class="list">
            ${a.forfaits.map(item => html`<${PackItem} key=${item.client.id} item=${item} care=${care(item.client)} onCare=${toCare}
              onRenew=${() => { haptic("tap"); setRenew(item.client.id); }} onRemind=${() => setRemind({ kind: "forfait", client: item.client, forfait: item.forfait })} />`)}
            ${asked.length > 0 && html`<${Row} icon="circle-help" tone="neutral" title=${cap(asksWords(sumAsks(asked)))}
              sub=${nb(joinFr(asked.map(r => E.shownName(w, r.client))))}
              onClick=${() => { if (asked.length > 1) nav.go(base); else fiche(asked[0].client); }} />`}
          </div>
        </section>`}
        <section class=${`section${soon ? "" : " cc-first"}`} aria-label="Le détail">
          <${List}>
            <${Row} icon="users" title=${`Par ${word}`} sub="Ce que chacun a payé" onClick=${go("/activite/eleves")} />
            <${Row} icon="trending-up" title="Chiffres du mois" sub="Comparés au mois dernier" onClick=${go("/activite/mois")} />
            <${YearRow} a=${a} onClick=${go("/activite/seuils")} />
            <${Row} icon="download" title="Exporter" label="Exporter les paiements (CSV)" sub="Un fichier pour ton comptable" onClick=${() => { haptic("tap"); setExporting(true); }} />
          <//>
        </section>
      </div>
    </div>
    <${WhoPaid} open=${asking} rows=${a.rows} today=${a.today} word=${word} onPick=${(/** @type {string} */ id) => { setAsking(false); setPaying({ id }); }} onClose=${() => setAsking(false)} />
    <${RemindSheet} target=${remind} onClose=${() => setRemind(null)} />
    ${renewing && html`<${RenewSheet} w=${w} client=${renewing} now=${now} onClose=${() => setRenew("")} />`}
    ${client && (paying?.payment ? payment && html`<${PaySheet} key=${payment.id} w=${w} client=${client} payment=${payment} mode="encaisser" now=${now} onClose=${() => setPaying(null)} />`
      : html`<${PaymentSheet} key=${client.id} w=${w} client=${client} now=${now} title=${`Paiement reçu ${E.deNom(E.shownName(w, client))}`} onClose=${() => setPaying(null)} />`)}
    <${ExportSheet} open=${exporting} year=${a.year} word=${word} onClose=${() => setExporting(false)} />
  </div></div>`;
}

/** @param {ClientRow[]} rows */
const sumAsks = rows => rows.reduce((n, r) => ({ noted: n.noted + (r.asks?.noted || 0), counted: n.counted + (r.asks?.counted || 0) }), { noted: 0, counted: 0 });

/** Seuils de l'année, en une ligne ; elle se colore quand un seuil approche. @param {{ a: Activity, onClick: () => void }} p */
function YearRow({ a, onClick }) {
  const y = yearWords(a);
  return html`<${Row} icon="target" tone=${y.alert ? "warn" : "accent"} title="Seuils de l'année" sub=${nb(y.short)} onClick=${onClick} />`;
}

/** Les derniers mois, en petit : ce mois-ci en plein, ce qu'on attend encore en clair. Rien avant deux mois d'argent (« Chiffres du mois » les détaille). @param {{ a: Activity }} p */
function MonthSpark({ a }) {
  const first = a.months.findIndex(m => m.paid > 0), months = first < 0 ? [] : a.months.slice(first), max = Math.max(1, ...months.map(m => m.paid + m.expected));
  if (months.length < 2) return null;
  const h = (/** @type {number} */ v) => `height:${((v / max) * 100).toFixed(1)}%`;
  return html`<span class="cc-spark" aria-hidden="true">${months.map((m, i) => html`<i key=${m.ym} class=${i === months.length - 1 ? "now" : ""}>
    <span>${m.expected > 0 && html`<u style=${h(m.expected)}></u>`}<b style=${h(m.paid)}></b></span><em>${monthShort(m.ym).slice(0, 1).toUpperCase()}</em></i>`)}</span>`;
}

/** Le mois en une barre : encaissé, en retard, encore attendu (la phrase dessous dit les montants). @param {{ a: Activity }} p */
function MonthBar({ a }) {
  const all = a.paidMonth + a.expected, pct = (/** @type {number} */ c) => `width:${((c / all) * 100).toFixed(1)}%`;
  return html`<div class="cc-monthbar" aria-hidden="true"><i style=${pct(a.paidMonth)}></i>${a.lateTotal > 0 && html`<i class="late" style=${pct(Math.min(a.lateTotal, a.expected))}></i>`}</div>`;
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
 * Une personne en retard : depuis quand, combien, et les deux gestes de tous les jours. `care` : un signe grave attend le coach,
 * prendre des nouvelles d'abord.
 * @param {{ o: Owing, care: string, onCare: () => void, sentAt: number, now: number, onOpen: (c: Client) => void, onPaid: () => void, onRemind: () => void }} p
 */
function OwingItem({ o, care, onCare, sentAt, now, onOpen, onPaid, onRemind }) {
  const c = o.client, name = `${c.firstName} ${c.lastName}`.trim(), n = o.items.length, late = `En retard de ${plural(o.days, "jour")}`;
  return html`<div class="cc-owe">
    <button type="button" class="cc-who" onClick=${() => onOpen(c)}>
      <${Avatar} person=${c} />
      <span class="grow stack" style="--gap:2px">
        <span class="strong wrap-any">${name}</span>
        <span class="small sub"><b class="cc-flag danger">${late}</b>${n > 1 ? ` · ${n} paiements` : o.items[0].payment.restOf ? " · le reste d'un paiement" : ""}${sentAt ? ` · relancé ${fmtAgo(sentAt, now)}` : ""}</span>
      </span>
      <span class="cc-amount tnum">${eur(o.sum / 100)}</span>
    </button>
    ${care && html`<${CareFirst} text=${care} onCare=${onCare} />`}
    <div class=${`cc-two${care ? " one" : ""}`}>
      <${Button} kind="ok-soft" icon="check" onClick=${onPaid}>Marquer payé<//>
      ${!care && html`<${Button} kind="secondary" icon="send" onClick=${onRemind}>Relancer<//>`}
    </div>
  </div>`;
}

/**
 * Une personne dont l'échéance est arrivée : depuis quand, combien, et « Payé ». Rien à relancer encore.
 * @param {{ o: Owing, today: string, onOpen: (c: Client) => void, onPaid: () => void }} p
 */
function DueItem({ o, today, onOpen, onPaid }) {
  const c = o.client, name = `${c.firstName} ${c.lastName}`.trim(), n = o.items.length, since = E.dayWord(o.items[0].payment.date, today);
  return html`<div class="cc-due">
    <button type="button" class="cc-who" onClick=${() => onOpen(c)}>
      <${Avatar} person=${c} />
      <span class="grow stack" style="--gap:2px"><span class="strong wrap-any">${name}</span>
        <span class="small sub">${o.items[0].daysLate ? `Depuis ${since}` : "Aujourd'hui"}${n > 1 ? ` · ${n} paiements` : ""}</span></span>
      <span class="cc-amount tnum">${eur(o.sum / 100)}</span>
    </button>
    <${Button} kind="ok-soft" icon="check" label=${`Payé par ${name}`} onClick=${onPaid}>Payé<//>
  </div>`;
}

/**
 * Forfait bientôt fini, terminé ou dépassé : une phrase ; touchée, la rangée montre le compte et ses deux gestes. Les séances
 * décomptées au-delà du forfait sont dites telles quelles : elles sont dues. Un signe grave : ouverte d'office, la raison se voit.
 * @param {{ item: ForfaitItem, care: string, onCare: () => void, onRenew: () => void, onRemind: () => void }} p
 */
function PackItem({ item, care, onCare, onRenew, onRemind }) {
  const [touched, setTouched] = useState(false), open = touched || !!care, box = useReveal(open, { atMount: false });
  const c = item.client, f = item.forfait, name = `${c.firstName} ${c.lastName}`.trim();
  // Fin : la dernière séance prévue par l'agenda quand il la place (la même que la file), sinon une estimation.
  const end = !f.endsAround ? "" : f.endPlanned ? `dernière séance prévue ${fmtShort(f.endsAround)}` : `fin vers le ${dm(f.endsAround)}`;
  const line = f.over > 0 ? `Forfait dépassé de ${plural(f.over, "séance")}` : f.left <= 0 ? "Forfait terminé" : `Forfait : ${plural(f.left, "séance restante", "séances restantes")}`;
  // Le compte dit « décomptées » : une absence décomptée en fait partie, ce n'est pas une séance faite.
  const done = `${E.forfaitUsedText(f)}${f.over ? `, soit ${f.over} au-delà du forfait` : ""}`;
  return html`<div class="cc-pack" ref=${box}>
    <button type="button" class="row" aria-expanded=${String(open)} onClick=${() => { haptic("tick"); setTouched(!touched); }}>
      <${Avatar} person=${c} />
      <span class="grow stack" style="--gap:2px"><span class="title wrap-any">${name}</span>
        <span class="subline">${f.over > 0 ? html`<b class="cc-flag warn">${line}</b>` : line}</span></span>
      <${Icon} name=${open ? "chevron-up" : "chevron-down"} class="chev" />
    </button>
    ${open && html`<div class="cc-pack-body">
      <${ProgressBar} value=${f.total ? f.used / f.total : 0} tone="warn" label=${`Forfait : ${done}`} height=${6} />
      <p class="small sub">${cap(done)}${f.left > 0 && end ? ` · ${end}` : ""}</p>
      ${care && html`<${CareFirst} text=${care} onCare=${onCare} />`}
      <div class=${`cc-two${care ? " one" : ""}`}>
        <${Button} kind="soft" icon="repeat" label="Renouveler le forfait" onClick=${onRenew}>Renouveler<//>
        ${!care && html`<${Button} kind="secondary" icon="send" label="Préparer un rappel" onClick=${onRemind}>Lui écrire<//>`}
      </div>
    </div>`}
  </div>`;
}

/** Sans accents ni majuscules. @param {string} s */
const plain = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
/** Au-delà, chercher un prénom va plus vite que défiler. */
const SEARCH_FROM = 9;
/**
 * « Qui t'a payé ? » : ceux qui doivent quelque chose d'abord, puis tout le monde ; toucher un nom ouvre « Ajouter un paiement »,
 * réglé sur ce qui est dû. @param {{ open: boolean, rows: ClientRow[], today: string, word: string, onPick: (id: string) => void, onClose: () => void }} p
 */
function WhoPaid({ open, rows, today, word, onPick, onClose }) {
  const [q, setQ] = useState("");
  useEffect(() => { if (!open) setQ(""); }, [open]);
  const rank = (/** @type {ClientRow} */ r) => (r.late.length ? 0 : r.owedNow && r.owedNow.n ? 1 : r.owed ? 2 : 3);
  const name = (/** @type {ClientRow} */ r) => `${r.client.firstName} ${r.client.lastName}`.trim();
  const list = open ? rows.filter(r => plain(name(r)).includes(plain(q))).sort((x, y) => rank(x) - rank(y)) : [];
  return html`<${Sheet} open=${open} onClose=${onClose} title="Qui t'a payé ?">
    <div class="stack cc-whopaid" style="--gap:14px">
      ${rows.length >= SEARCH_FROM && html`<${SearchInput} value=${q} onInput=${setQ} placeholder=${`Chercher un ${word}`} label=${`Chercher un ${word}`} />`}
      ${list.length ? html`<${List}>${list.map(r => { const t = rowWords(r, today); return html`<${Row} key=${r.client.id} avatar=${html`<${Avatar} person=${r.client} />`} title=${name(r)}
          sub=${html`${t.flag && html`<b class=${`cc-flag ${t.flag.tone}`}>${t.flag.label}</b>${r.late.length ? " " : " · "}`}${nb(t.text)}`} onClick=${() => { haptic("tap"); onPick(r.client.id); }} />`; })}<//>`
        : html`<p class="small sub">Personne à ce nom.</p>`}
    </div>
  <//>`;
}
