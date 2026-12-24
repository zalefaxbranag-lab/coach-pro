// @ts-check
/* « Ce que l'app a géré » : les ajustements faits seule (séances décalées, charges, bilans préparés…), le temps
   rendu au coach (estimation, toujours dite : toucher « estimation » ouvre le détail du calcul, barème unique du
   moteur), le détail par jour avec « Annuler », et ce qui attend son accord. */
import { html, useState, useMemo, useRef } from "../../lib/html.js";
import { motOf, mots } from "../../lib/elision.js";
import { store, useWorld } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { dayKey, mondayOf, addDays, tsAt, fmtDayRel, fmtLong, fmtDuration, fmtTime } from "../../lib/dates.js";
import { cap, pluralWord, joinFr } from "../../lib/format.js";
import { autopilot, clientOf, coachDecision, coachTzOf, undoDecision, approveDecision, refuseDecision, canUndo, todayOf, openProposals, decisionTitle } from "../../engine/index.js";
import { TopBar, Segmented, Avatar, Status, Empty, Button } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { useToast } from "../../ui/screen.js";
import { Icon } from "../../ui/icons.js";
import { useClock, minuteOf, useWide, firstNameOf } from "./queue-data.js";
import { groupBy, splitCount, roundMin, asSeenBy, savedOf, approvedToast, endDot } from "./queue-logic.js";
import { decIcon } from "./client-today.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Decision} Decision */
/** @typedef {'semaine'|'mois'} Period */

/** Familles que l'app gère seule (les stratégies demandent toujours l'accord du coach). */
const AUTO = new Set(["logistique", "progression"]);
/** Statut d'une décision (icône + mot). */
const STATUS = {
  appliquee: { tone: "ok", icon: "circle-check", label: "Appliquée" },
  approuvee: { tone: "accent", icon: "badge-check", label: "Approuvée" },
  annulee: { tone: "neutral", icon: "undo-2", label: "Annulée" },
};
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

/**
 * Bouton « estimation » d'un temps gagné (ouvre le détail du calcul ; pas d'infobulle au survol).
 * @param {{ onClick: () => void }} props
 */
export const EstimateButton = ({ onClick }) => html`<button type="button" class="ca-est" onClick=${onClick}
    aria-label="Estimation : voir le détail du calcul"><${Icon} name="info" /><span>estimation</span></button>`;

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

/** @param {{ base: string }} props */
export function AutopilotView({ base }) {
  const w = useWorld();
  const nav = useNav();
  const toast = useToast();
  const now = useClock(w);
  const k = minuteOf(now);
  const rootRef = useRef(/** @type {HTMLDivElement|null} */ (null));
  const wide = useWide(rootRef);
  const [period, setPeriod] = useState(/** @type {Period} */ ("semaine"));
  const [limit, setLimit] = useState(PAGE);
  const tz = coachTzOf(w);
  const today = dayKey(now, tz);
  const from = periodStart(w, now, period);

  const auto = useMemo(() => autopilot(w, from, now), [w, k, period]);
  const [est, setEst] = useState(false);
  const minutes = roundMin(savedOf(auto));
  const lines = /** @type {SavedLine[]} */ (Array.isArray(/** @type {any} */ (auto).breakdown) ? /** @type {any} */ (auto).breakdown : []);
  const list = useMemo(() => detailList(w.decisions, from, now), [w, k, period]);
  // Les mêmes propositions que la file, la liste et la fiche (`openProposals`).
  const toApprove = useMemo(() => (w.clients || []).filter(Boolean).flatMap(c => openProposals(w, c, todayOf(c, now))).filter(d => d.at <= now)
    .sort((a, b) => b.at - a.at), [w, k]);
  const entries = useMemo(() => detailEntries(list, d => dayKey(d.at, tz)), [list, tz]);
  const shown = entries.slice(0, limit);
  const days = groupBy(shown, e => dayKey(e.at, tz));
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
  /** @param {Decision} d @param {boolean} ok */
  const decide = (d, ok) => {
    const t = Date.now();
    const first = firstNameOf(w, d.clientId);
    const token = store.update(ok ? `Approuvé pour ${first}` : `Refusé pour ${first}`, x => (ok ? approveDecision : refuseDecision)(x, { decisionId: d.id }, t));
    if (!token) { toast("Cette proposition vient de changer.", { tone: "danger", icon: "triangle-alert" }); return; }
    haptic(ok ? "success" : "tap");
    toast(ok ? approvedToast([d], first) : endDot(`Refusé : rien ne change pour ${first}`), { icon: ok ? "circle-check" : "circle-x", tone: ok ? "ok" : undefined, undo: () => store.revert(token) });
  };
  /** @param {Period} p */
  const pick = p => { setPeriod(p); setLimit(PAGE); };

  const hero = html`<section class="card pad-l ca-gere-hero" aria-labelledby="ca-gere-n">
    <div class="ca-gere-top">
      <span class="ca-gere-ico" aria-hidden="true"><${Icon} name="zap" /></span>
      <span class="eyebrow">${period === "mois" ? "Ces 4 semaines" : "Cette semaine"}</span>
    </div>
    ${auto.count > 0 ? html`
      <div class="ca-gere-figs">
        <p class="ca-gere-fig" id="ca-gere-n"><span class="big-num">${auto.count}</span><span class="sub">${pluralWord(auto.count, "ajustement fait pour toi", "ajustements faits pour toi")}</span></p>
        ${minutes > 0 && html`<p class="ca-gere-fig"><span class="big-num ca-saved">≈ ${fmtDuration(minutes)}</span>
          <span class="sub">gagnées <${EstimateButton} onClick=${() => setEst(true)} /></span></p>`}
      </div>
      <p class="ca-gere-text">${auto.text}</p>`
    : html`<p class="h3" id="ca-gere-n">Rien à gérer pour l'instant.</p>
      <p class="small sub">Quand une séance est manquée, une charge à ajuster ou un bilan à préparer, l'app s'en charge et te le montre ici.</p>`}
  </section>`;

  const breakdown = auto.byKind.length > 0 && html`<section class="ca-sec2" aria-labelledby="ca-gere-k">
    <h2 class="ca-sec2-h" id="ca-gere-k">Par type</h2>
    <ul class="list ca-kinds">
      ${auto.byKind.map(b => { const s = splitCount(b.label); return html`<li key=${b.kind} class="ca-kind">
        <span class="tile" aria-hidden="true"><${Icon} name=${decIcon(b.kind)} /></span>
        <span class="grow">${cap(s.words)}</span>
        <span class="mid-num">${b.n}</span>
      </li>`; })}
    </ul>
  </section>`;

  const pendingSec = toApprove.length > 0 && html`<section class="ca-sec2" aria-labelledby="ca-gere-a">
    <h2 class="ca-sec2-h" id="ca-gere-a">À approuver <span class="muted tnum">(${toApprove.length})</span></h2>
    <div class="stack" style="--gap:10px">
      ${toApprove.map(x => { const c = clientOf(w, x.clientId), d = coachDecision(w, x); return html`<article key=${d.id} class="card pad ca-dec">
        <div class="ca-dec-head">
          <${Avatar} person=${c} size="s" />
          <span class="grow stack" style="--gap:0">
            <span class="xs muted wrap-any">${firstNameOf(w, d.clientId)} · ${fmtDayRel(dayKey(d.at, tz), today)}</span>
            <h3 class="ca-h4">${decisionTitle(d)}</h3>
          </span>
          <span class="tile" aria-hidden="true"><${Icon} name=${decIcon(d.kind)} /></span>
        </div>
        <p class="small sub wrap-any">${asSeenBy(d.why, firstNameOf(w, d.clientId))}</p>
        ${d.rule && html`<p class="ca-rule"><${Icon} name="sliders-horizontal" /><span>${d.rule}</span></p>`}
        <div class="ca-prop-acts">
          <button type="button" class="btn primary ca-act" onClick=${() => decide(d, true)}><${Icon} name="check" />Approuver</button>
          <button type="button" class="btn secondary ca-act" onClick=${() => decide(d, false)}>Refuser</button>
        </div>
      </article>`; })}
    </div>
  </section>`;

  const detail = html`<section class="ca-sec2" aria-labelledby="ca-gere-d">
    <h2 class="ca-sec2-h" id="ca-gere-d">Le détail</h2>
    ${!list.length ? html`<div class="card"><${Empty} icon="circle-check" title="Aucun ajustement sur la période." text=${`Tes ${mots(motOf(w))} ont suivi leur plan sans accroc.`} /></div>`
      : html`<div class="stack" style="--gap:18px">
        ${days.map(g => html`<div key=${g.key} class="ca-dayblock">
          <h3 class="ca-dayh">${dayTitle(g.key, today)}</h3>
          <ul class="list ca-decs">
            ${g.items.map(e => {
              if (e.group) {
                const n = e.group.length;
                const words = ROUTINE[e.kind] || ["ajustement", "ajustements"];
                const names = namesLine(e.group.map(x => firstNameOf(w, x.clientId)));
                const rule = e.group[0].rule;
                return html`<li key=${e.key} class="ca-decrow ca-decgroup">
                  <span class="tile" aria-hidden="true"><${Icon} name=${decIcon(e.kind)} /></span>
                  <div class="grow stack" style="--gap:3px">
                    <div class="ca-decrow-top">
                      <span class="strong clamp1">${n} ${pluralWord(n, words[0], words[1])}</span>
                      <span class="xs muted tnum">${n > 1 ? `${fmtTime(e.group[n - 1].at, tz)} – ${fmtTime(e.at, tz)}` : fmtTime(e.at, tz)}</span>
                    </div>
                    <span class="small sub clamp2 wrap-any">${names}</span>
                    ${rule && html`<span class="ca-rule"><${Icon} name="sliders-horizontal" /><span>${rule}</span></span>`}
                    <div class="ca-decrow-foot"><${Status} tone="ok" icon="circle-check" label=${n > 1 ? "Appliquées" : "Appliquée"} /></div>
                  </div>
                </li>`;
              }
              if (!e.d) return null;
              const d = coachDecision(w, e.d); // seulement ce que l'élève partage (VE-10, RE-02)
              const c = clientOf(w, d.clientId);
              const st = /** @type {any} */ (STATUS)[d.status] || STATUS.appliquee;
              return html`<li key=${d.id} class=${`ca-decrow${d.status === "annulee" ? " off" : ""}`}>
                <${Avatar} person=${c} size="s" />
                <div class="grow stack" style="--gap:3px">
                  <div class="ca-decrow-top">
                    <span class="strong wrap-any">${firstNameOf(w, d.clientId)}</span>
                    <span class="xs muted tnum">${fmtTime(d.at, tz)}</span>
                  </div>
                  <span class="ca-dec-title">${decisionTitle(d)}</span>
                  <span class="small sub wrap-any">${asSeenBy(d.why, firstNameOf(w, d.clientId))}</span>
                  ${d.rule && html`<span class="ca-rule"><${Icon} name="sliders-horizontal" /><span>${d.rule}</span></span>`}
                  <div class="ca-decrow-foot">
                    <${Status} tone=${st.tone} icon=${st.icon} label=${st.label} />
                    ${cancellable.has(d.id) && html`<button type="button" class="btn ghost ca-tap ca-undo" onClick=${() => cancel(d)}
                        aria-label=${`Annuler pour ${firstNameOf(w, d.clientId)} : ${decisionTitle(d)}`}><${Icon} name="undo-2" />Annuler</button>`}
                  </div>
                </div>
              </li>`;
            })}
          </ul>
        </div>`)}
        ${entries.length > limit && html`<button type="button" class="btn secondary ca-tap ca-more-btn" onClick=${() => setLimit(l => l + PAGE)}>
          Voir ${Math.min(PAGE, entries.length - limit)} de plus <span class="muted tnum">(${entries.length - limit} restants)</span></button>`}
      </div>`}
  </section>`;

  const link = html`<${Button} kind="soft" icon="sliders-horizontal" iconRight="chevron-right" onClick=${() => nav.go(`${base}/moi/facon`)}>Changer ma façon de coacher<//>`;

  const estSheet = html`<${EstimateSheet} open=${est} onClose=${() => setEst(false)} lines=${lines}
    note="Les journées recalculées après un repas ne comptent pas : tu ne les aurais pas faites à la main." />`;

  return html`<div class="scroll ca-scope ca-gere" ref=${rootRef}>
    ${estSheet}
    <${TopBar} title="Ce que l'app a géré" fallback=${base} />
    <div class=${`page${wide ? " wide" : ""}`}>
      <div class="ca-gere-seg">
        <${Segmented} label="Période" value=${period} onChange=${pick}
          options=${[{ value: /** @type {Period} */ ("semaine"), label: "Cette semaine" }, { value: /** @type {Period} */ ("mois"), label: "4 semaines" }]} />
      </div>
      ${wide
        ? html`<div class="ca-gere-cols">
            <div class="stack" style="--gap:20px">${hero}${pendingSec}${breakdown}${link}</div>
            <div>${detail}</div>
          </div>`
        : html`<div class="stack" style="--gap:20px">${hero}${pendingSec}${breakdown}${detail}${link}</div>`}
    </div>
  </div>`;
}
