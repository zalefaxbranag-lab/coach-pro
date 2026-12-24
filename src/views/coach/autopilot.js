// @ts-check
/* « Déjà fait » (la ligne du bas d'« Aujourd'hui ») : ce que le coach a vu ou reporté aujourd'hui, qui se remet d'un geste ;
   ce qui reste à suivre, et quand ça revient ; puis ce que l'app a fait toute seule (séances décalées, charges, bilans
   préparés…), jour par jour, avec « Annuler », et le temps rendu (une estimation, toujours dite : son calcul s'ouvre). Ce qui
   attend un accord est dans « Aujourd'hui », pas ici. */
import { html, useState, useMemo } from "../../lib/html.js";
import { motOf, mots } from "../../lib/elision.js";
import { store, useWorld } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { dayKey, mondayOf, addDays, tsAt, fmtDayRel, fmtLong, fmtDuration, fmtTime } from "../../lib/dates.js";
import { cap, pluralWord, joinFr } from "../../lib/format.js";
import { autopilot, clientOf, coachDecision, coachTzOf, undoDecision, canUndo, decisionTitle, cardBack, absenceOfCard, daysOf, leftLog } from "../../engine/index.js";
import { TopBar, Avatar } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { useToast } from "../../ui/screen.js";
import { Icon } from "../../ui/icons.js";
import { useClock, minuteOf, boardOf, firstNameOf } from "./queue-data.js";
import { groupBy, roundMin, asSeenBy, savedOf, endDot, nameless, seenWords } from "./queue-logic.js";
import { openPath } from "./queue-card.js";
import { absenceBackText, leftBackText } from "./money-words.js";
import { decIcon } from "./client-today.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Decision} Decision */
/** @typedef {'semaine'|'mois'} Period */

/** Familles que l'app gère seule (les stratégies demandent toujours l'accord du coach). */
const AUTO = new Set(["logistique", "progression"]);
const PAGE = 25;

/**
 * Début de la période (4 h, fuseau du coach) : lundi de cette semaine, ou lundi trois semaines plus tôt.
 * @param {World} w @param {number} now @param {Period} p
 */
export function periodStart(w, now, p) {
  const tz = coachTzOf(w);
  const mon = mondayOf(dayKey(now, tz));
  return tsAt(p === "mois" ? addDays(mon, -21) : mon, 4, 0, tz);
}

/** « Aujourd'hui · 20 décembre », « Hier · 19 décembre », sinon « Jeudi 17 décembre ». @param {string} key @param {string} today */
export function dayTitle(key, today) {
  const rel = fmtDayRel(key, today);
  const full = fmtLong(key);
  return rel === "aujourd'hui" || rel === "hier" ? `${cap(rel)} · ${full.replace(/^\S+\s/, "")}` : cap(full);
}

/**
 * Une décision peut-elle être annulée d'ici ? Règle du moteur, vue par le coach (`receiptsFor(…, { by: "coach" })`) :
 * seulement si l'annulation défait vraiment quelque chose (séance décalée à venir, charge prévue, calories…).
 * @param {World} w @param {Decision} d @param {number} now
 */
export const undoable = (w, d, now) => canUndo(w, d, now, "coach");

/** Ajustements de routine, regroupés par jour (sinon ils noient ce qui compte : charges, séances décalées…). */
const ROUTINE = /** @type {Record<string, [string, string]>} */ ({
  bilan_prepare: ["bilan préparé", "bilans préparés"],
});
/** Pas montrés : les journées recalculées (portions après un repas) ne sont pas un travail que le coach ferait. */
const HIDDEN = new Set(["journee_recalculee"]);

/**
 * Décisions du détail : gérées seules (logistique, progression), sur la période, appliquées, approuvées ou annulées,
 * sans les journées recalculées ; de la plus récente à la plus ancienne.
 * @param {Decision[]|undefined} decisions @param {number} from @param {number} now @returns {Decision[]}
 */
export function detailList(decisions, from, now) {
  return (Array.isArray(decisions) ? decisions : [])
    .filter(d => d && AUTO.has(d.family) && !HIDDEN.has(d.kind) && d.at >= from && d.at <= now && (d.status === "appliquee" || d.status === "approuvee" || d.status === "annulee"))
    .sort((a, b) => b.at - a.at);
}

/** @typedef {{ kind: string, label: string, count: number, minutesEach: number, minutes: number }} SavedLine */

/**
 * Détail du calcul du temps gagné, en feuille : une ligne par type (« 12 séances décalées · 12 × 3 min · 36 min »),
 * puis le total. Les minutes viennent du barème du moteur (`E.SAVED_MINUTES`), jamais de la vue.
 * @param {{ open: boolean, onClose: () => void, lines: SavedLine[], intro?: string, note?: string }} props
 */
export function EstimateSheet({ open, onClose, lines, intro, note }) {
  const list = (Array.isArray(lines) ? lines : []).filter(l => l && l.count > 0 && Number.isFinite(l.minutes));
  const total = list.reduce((s, l) => s + l.minutes, 0);
  return html`<${Sheet} open=${open} onClose=${onClose} title="Comment on compte le temps gagné" size="auto">
    <div class="stack ca-est-body" style="--gap:14px">
      <p class="small sub">${intro || "Le temps que tu aurais passé à le faire toi-même. C'est une estimation : quelques minutes par tâche, toujours les mêmes."}</p>
      ${list.length ? html`<ul class="list ca-est-list">
        ${list.map(l => html`<li key=${l.kind} class="ca-est-row">
          <span class="grow stack" style="--gap:0"><span>${l.count} ${l.label}</span><span class="xs muted tnum">${l.count} × ${l.minutesEach} min</span></span>
          <span class="tnum strong">${fmtDuration(l.minutes)}</span>
        </li>`)}
        ${roundMin(total) === total
          ? html`<li class="ca-est-row ca-est-total"><span class="grow strong">Total</span><span class="tnum strong">${fmtDuration(total)}</span></li>`
          : html`<li class="ca-est-row ca-est-total"><span class="grow stack" style="--gap:0"><span class="strong">Total</span><span class="xs muted tnum">${fmtDuration(total)}, arrondi à 5 min</span></span>
              <span class="tnum strong">≈ ${fmtDuration(roundMin(total))}</span></li>`}
      </ul>` : html`<p class="small muted">Rien à compter pour l'instant.</p>`}
      ${note && html`<p class="xs muted">${note}</p>`}
    </div>
  <//>`;
}

/** @typedef {{ key: string, at: number, kind: string, d: Decision|null, group: Decision[]|null }} Entry */

/**
 * Lignes du détail : une par décision, sauf la routine regroupée par jour et par type (au premier rang du jour où elle apparaît).
 * @param {Decision[]} list triée du plus récent au plus ancien @param {(d: Decision) => string} dayOf
 * @returns {Entry[]}
 */
export function detailEntries(list, dayOf) {
  /** @type {Entry[]} */
  const out = [];
  /** @type {Map<string, Decision[]>} */
  const groups = new Map();
  for (const d of list) {
    if (!ROUTINE[d.kind] || d.status === "annulee") { out.push({ key: d.id, at: d.at, kind: d.kind, d, group: null }); continue; }
    const gk = `${dayOf(d)}:${d.kind}`;
    const g = groups.get(gk);
    if (g) { g.push(d); continue; }
    const items = [d];
    groups.set(gk, items);
    out.push({ key: gk, at: d.at, kind: d.kind, d: null, group: items });
  }
  return out;
}

/** « Antoine, Karim, Sarah et 3 autres ». @param {string[]} names */
export function namesLine(names) {
  const u = [...new Set(names.filter(Boolean))];
  if (u.length <= 4) return joinFr(u);
  return `${u.slice(0, 3).join(", ")} et ${u.length - 3} autres`;
}

/** @typedef {import("../../lib/types.js").Card} Card */

/**
 * « Vu aujourd'hui » : les cartes vues ou reportées depuis ce matin, chacune avec « Remettre » (des séances réglées d'un même
 * geste reviennent ensemble). Celles réglées par un vrai changement (réponse envoyée, paiement noté, proposition tranchée) ne
 * reviennent pas : leur sujet est clos (le toast « Annuler » les défait juste après).
 * @param {{ w: World, now: number, list: Card[] }} props `list` : `board().seen`
 */
function SeenToday({ w, now, list }) {
  const toast = useToast();
  const tz = coachTzOf(w);
  /** @param {Card} card @returns {string[]} */
  const idsOf = card => (card.ref && Array.isArray(card.ref.cardIds) ? card.ref.cardIds : [card.id]);
  /** @param {Card} card */
  const back = card => {
    // Absence décomptée ou facturée : « Remettre » la rend, et le dit (C01). Lu avant le geste.
    const t = Date.now(), ids = idsOf(card), abs = ids.length === 1 ? absenceOfCard(ids[0]) : null;
    const left = abs && card.ref && card.ref.left ? leftLog(daysOf(w, abs.clientId)[abs.date]) : null; // commencée par l'élève, pas terminée (V5C-05)
    const said = !abs ? "" : left ? leftBackText(clientOf(store.get(), abs.clientId), left, abs.date) : absenceBackText(clientOf(store.get(), abs.clientId), abs.date);
    const token = store.update("Sujet remis dans « Aujourd'hui »", x => ids.reduce((y, id) => cardBack(y, { cardId: id }, t), x));
    if (!token) return;
    haptic("tap");
    toast(said || "Remis dans « Aujourd'hui ».", { icon: "undo-2", undo: () => store.revert(token) });
  };
  return html`<section class="ca-sec2" aria-labelledby="ca-seen-h">
    <h2 class="ca-sec2-h" id="ca-seen-h">Vu aujourd'hui</h2>
    <ul class="list">
      ${list.map(card => {
        const day = card.ref && typeof card.ref.date === "string" ? card.ref.date : "", kind = card.ref && card.ref.kind, first = firstNameOf(w, card.clientId);
        const held = kind === "absences" || (kind === "absence" && !!/** @type {any} */ (daysOf(w, card.clientId)[day] || {}).cancelled) || (kind === "absence" && ((clientOf(w, card.clientId) || /** @type {any} */ ({})).billing.waived || []).includes(card.ref.left) && "sans toi");
        return html`<li key=${card.id} class="row ca-handled-row">
          <${Avatar} person=${clientOf(w, card.clientId)} />
          <span class="grow stack" style="--gap:2px"><span class="title wrap-any">${card.title}</span><span class="subline wrap-any">${cap(seenWords(card, (w.cards || {})[idsOf(card)[0]], tz, now, held))}</span></span>
          <button type="button" class="btn ghost ca-tap" onClick=${() => back(card)} aria-label=${`Remettre « ${card.title} » dans « Aujourd'hui » : ${first}`}>Remettre</button>
        </li>`;
      })}
    </ul>
  </section>`;
}

/**
 * « À suivre » : déjà vus ou relancés, et toujours là (élève relancé et silencieux, paiement rappelé et dû) ; chaque sujet
 * revient tout seul au jour dit. @param {{ w: World, base: string, list: import("../../engine/queue.js").FollowRow[] }} props
 */
function FollowList({ w, base, list }) {
  const nav = useNav();
  return html`<section class="ca-sec2" aria-labelledby="ca-follow-h">
    <h2 class="ca-sec2-h" id="ca-follow-h">À suivre</h2>
    <ul class="list ca-follow">
      ${list.map(x => html`<li key=${x.card ? x.card.id : x.clientId}>
        <button type="button" class="row" onClick=${() => { haptic("tap"); nav.go(x.card ? openPath(x.card, base) : `${base}/eleve/${encodeURIComponent(x.clientId)}`); }}>
          <${Avatar} person=${clientOf(w, x.clientId)} />
          <span class="grow stack" style="--gap:2px"><span class="title wrap-any">${x.title}</span><span class="subline wrap-any">${x.sub.replace(" · ", ", ")}</span></span>
          <${Icon} name="chevron-right" class="chev" />
        </button>
      </li>`)}
    </ul>
  </section>`;
}

/**
 * Un geste de l'app : qui, et une phrase. La toucher dit pourquoi, la règle suivie et l'heure ; « Annuler » s'il se défait encore.
 * @param {{ face: any, name: string, say: string, why?: string, rule?: string, off?: boolean, onUndo?: (() => void)|null }} props
 */
function DidRow({ face, name, say, why = "", rule = "", off = false, onUndo = null }) {
  const [open, setOpen] = useState(false);
  return html`<li class=${`ca-did${off ? " off" : ""}`}>
    <button type="button" class="row" aria-expanded=${String(open)} onClick=${() => { haptic("tick"); setOpen(!open); }}>
      ${face}<span class="grow stack" style="--gap:2px"><span class="title wrap-any">${name}</span><span class="subline wrap-any"><span class="ca-dec-title">${say}</span>${off && " · annulé"}</span></span>
    </button>
    ${onUndo && html`<button type="button" class="btn ghost ca-tap" onClick=${onUndo} aria-label=${`Annuler pour ${name} : ${say}`}>Annuler</button>`}
    ${open && html`<div class="ca-did-why"><p class="small sub wrap-any">${why}</p>${rule && html`<p class="ca-rule"><${Icon} name="sliders-horizontal" /><span>${rule}</span></p>`}</div>`}
  </li>`;
}

/** @param {{ base: string }} props */
export function AutopilotView({ base }) {
  const w = useWorld();
  const nav = useNav();
  const toast = useToast();
  const now = useClock(w);
  const k = minuteOf(now);
  const [period, setPeriod] = useState(/** @type {Period} */ ("semaine"));
  const [limit, setLimit] = useState(PAGE);
  const [est, setEst] = useState(false);
  const tz = coachTzOf(w), today = dayKey(now, tz), from = periodStart(w, now, period), month = period === "mois";
  const { seen, follow } = boardOf(w, now);
  const auto = useMemo(() => autopilot(w, from, now), [w, k, period]), minutes = roundMin(savedOf(auto));
  const lines = /** @type {SavedLine[]} */ (Array.isArray(/** @type {any} */ (auto).breakdown) ? /** @type {any} */ (auto).breakdown : []);
  const list = useMemo(() => detailList(w.decisions, from, now), [w, k, period]);
  const entries = useMemo(() => detailEntries(list, d => dayKey(d.at, tz)), [list, tz]);
  const shown = entries.slice(0, limit), days = groupBy(shown, e => dayKey(e.at, tz));
  // Calculé pour les seules lignes affichées (le moteur simule chaque annulation).
  const cancellable = useMemo(() => new Set(shown.flatMap(e => (e.d && undoable(w, e.d, now) ? [e.d.id] : []))), [w, k, entries, limit]);

  /** @param {Decision} d */
  const cancel = d => {
    const t = Date.now();
    const token = store.update(`Annulation : ${decisionTitle(d)}`, x => undoDecision(x, { decisionId: d.id, by: "coach" }, t));
    if (!token) { toast("Impossible d'annuler : la décision a changé.", { tone: "danger", icon: "triangle-alert" }); return; }
    haptic("success");
    toast(`Annulé pour ${firstNameOf(w, d.clientId)} : ${decisionTitle(d)}`, { icon: "undo-2", undo: () => store.revert(token) });
  };
  /** Une ligne : une décision, ou la routine du jour regroupée (« 3 bilans préparés »). @param {Entry} e */
  const row = e => {
    if (e.group) {
      const n = e.group.length, words = ROUTINE[e.kind] || ["ajustement", "ajustements"];
      return html`<${DidRow} key=${e.key} face=${html`<span class="tile" aria-hidden="true"><${Icon} name=${decIcon(e.kind)} /></span>`} name=${`${n} ${pluralWord(n, words[0], words[1])}`}
        say=${namesLine(e.group.map(x => firstNameOf(w, x.clientId)))} why=${endDot(cap(`${n > 1 ? `${fmtTime(e.group[n - 1].at, tz)} – ` : "à "}${fmtTime(e.at, tz)}`))} rule=${e.group[0].rule} />`;
    }
    if (!e.d) return null;
    const d = coachDecision(w, e.d), first = firstNameOf(w, d.clientId); // seulement ce que l'élève partage (VE-10, RE-02)
    return html`<${DidRow} key=${d.id} face=${html`<${Avatar} person=${clientOf(w, d.clientId)} />`} name=${first} say=${nameless(decisionTitle(d), first)} off=${d.status === "annulee"}
      why=${`${endDot(asSeenBy(d.why, first))} ${d.status === "approuvee" ? "Avec ton accord, à" : "À"} ${fmtTime(d.at, tz)}.`} rule=${d.rule} onUndo=${cancellable.has(d.id) ? () => cancel(d) : null} />`;
  };

  return html`<div class="scroll ca-scope ca-gere">
    <${EstimateSheet} open=${est} onClose=${() => setEst(false)} lines=${lines}
      note="Les journées recalculées après un repas ne comptent pas : tu ne les aurais pas faites à la main." />
    <${TopBar} title="Déjà fait" fallback=${base} />
    <div class="page">
      ${seen.length > 0 && html`<${SeenToday} w=${w} now=${now} list=${seen} />`}
      ${follow.length > 0 && html`<${FollowList} w=${w} base=${base} list=${follow} />`}
      <section class="ca-sec2" aria-labelledby="ca-gere-d">
        <h2 class="ca-sec2-h" id="ca-gere-d">Par l'app, toute seule</h2>
        <p class="ca-gere-text">${month ? "Ces 4 semaines" : "Cette semaine"} : ${auto.count > 0 ? endDot(auto.text.replace(/^./, x => x.toLowerCase()).replace(/\.$/, "")) : "rien à régler."}
          ${minutes > 0 && html` Environ ${fmtDuration(minutes)} gagnées. <button type="button" class="ca-link" onClick=${() => setEst(true)}>Comment c'est compté</button>`}</p>
        ${days.map(g => html`<div key=${g.key} class="ca-dayblock"><h3 class="ca-dayh">${dayTitle(g.key, today)}</h3><ul class="list">${g.items.map(row)}</ul></div>`)}
        ${!list.length && html`<p class="ca-gere-text">${`Tes ${mots(motOf(w))} ont suivi leur plan sans accroc.`}</p>`}
        ${entries.length > limit && html`<button type="button" class="btn secondary ca-more-btn" onClick=${() => setLimit(l => l + PAGE)}>Voir ${Math.min(PAGE, entries.length - limit)} de plus</button>`}
        <button type="button" class="ca-link" onClick=${() => { haptic("tick"); setPeriod(month ? "semaine" : "mois"); setLimit(PAGE); }}>${month ? "Revenir à cette semaine" : "Voir les 4 dernières semaines"}</button>
      </section>
      <button type="button" class="ca-foot-line" onClick=${() => { haptic("tap"); nav.go(`${base}/moi/facon`); }}>
        <span class="ca-foot-ico" aria-hidden="true"><${Icon} name="sliders-horizontal" /></span>
        <span class="grow strong">Choisir ce que l'app fait seule</span><${Icon} name="chevron-right" class="chev" />
      </button>
    </div>
  </div>`;
}
