// @ts-check
/* « Aujourd'hui » : qui a besoin de moi ? Une phrase, puis une liste où le plus important est ouvert : deux lignes de détail,
   un geste. Les autres sujets sont des lignes ; en toucher une l'ouvre et referme la précédente, et la suivante s'ouvre toute
   seule quand un sujet est réglé. Au-delà de sept, « Voir les autres » dit ce qu'il contient. En bas, une seule ligne : ce qui
   est déjà fait (vu aujourd'hui, à suivre, temps gagné), à l'adresse /gere.
   Grand écran : la même liste à gauche (flèches haut et bas), le sujet choisi à droite, où l'on répond sans changer d'écran.
   Compte neuf : trois pas (queue-start.js). */
import { html, useState, useEffect, useLayoutEffect, useMemo, useRef } from "../../lib/html.js";
import { store, useWorld } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { scrollInto, scrollerOf } from "../../lib/scroll.js";
import { dayKey, fmtDM, mondayOf, tsAt } from "../../lib/dates.js";
import { eur, joinFr, plural } from "../../lib/format.js";
import { autopilot, sessionInProgress, coachTzOf, archiveCheckins, greeting } from "../../engine/index.js";
import { PageHead, Button } from "../../ui/components.js";
import { useToast } from "../../ui/screen.js";
import { Icon } from "../../ui/icons.js";
import { useClock, boardOf, splitBoardOf, firstNameOf, pendingOf, minuteOf, useWide, useHold } from "./queue-data.js";
import { activeNowOf } from "./activity-data.js";
import { toSendOf } from "./invite-data.js";
import { loadKnow } from "./know.js";
import { effortOf, effortLabel, roundMin, wordPlural, splitQueue, bilansMinutes, savedLine, savedOf, doneLine, isOldBilan, cardSubjects, sessionsIn, leadOf, careLine } from "./queue-logic.js";
import { QueueItem, useCardActions } from "./queue-card.js";
import { QueuePreview, QueueContext } from "./queue-detail.js";
import { StartSteps, startOf, startLine } from "./queue-start.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Card} Card */
/** @typedef {import("../../lib/types.js").Checkin} Checkin */
/** Une ligne de la liste : un sujet du moteur, ou un travail groupé (bilans de la semaine, vieux bilans, invitations à envoyer).
 * @typedef {{ id: string, card: Card|null }} Item */

/** Lignes montrées avant « Voir les autres » : le sujet ouvert et six autres. */
const SHOWN = 7;
/** Le sujet ouvert, gardé quelques minutes : en revenant d'une fiche, on retrouve sa place. `known` : les alertes déjà montrées. */
const kept = { id: "", until: 0, known: /** @type {Set<string>} */ (new Set()) };

/** @param {{ base: string }} props */
export function QueueView({ base }) {
  const w = useWorld();
  const nav = useNav();
  const now = useClock(w);
  const k = minuteOf(now);
  const rootRef = useRef(/** @type {HTMLDivElement|null} */ (null));
  const wide = useWide(rootRef);
  // Séances en présentiel pas notées : une carte pour toutes, ou une par une quand le coach l'a demandé.
  const [apart, setApart] = useState(false);
  const { cards, seen: handled, follow } = (apart ? splitBoardOf : boardOf)(w, now);
  const pending = pendingOf(w, now);
  // Bilans de plus de 7 jours : à part dès qu'il y en a deux (retour de vacances), pour ne pas tout ouvrir un par un.
  const old = pending.filter(c => isOldBilan(w, c, now));
  const late = old.length >= 2;
  const recent = late ? pending.filter(c => !old.includes(c)) : pending;
  const { top, rest } = splitQueue(cards, pending.length > 0);
  // Une réponse à lire d'abord (« je mange presque plus rien ») : les bilans passent juste après la sécurité, avant les questions.
  const toRead = recent.map(p => ({ p, why: leadOf(w, p, now) })).filter(x => x.why);
  const care = careLine(toRead.map(x => firstNameOf(w, x.p.clientId)), toRead.every(x => x.why === "sante"));
  const unsent = toSendOf(w), start = startOf(w);
  /** @param {string} id @param {boolean} on @returns {Item[]} */
  const own = (id, on) => (on ? [{ id, card: null }] : []);
  const of = (/** @type {Card[]} */ list) => list.map(card => ({ id: card.id, card }));
  const bilans = own("~bilans", recent.length > 0);
  const items = /** @type {Item[]} */ ([...of(top.filter(c => c.type === "securite")), ...(care ? bilans : []), ...of(top.filter(c => c.type !== "securite")),
    ...own("~envoi", unsent.length > 0), ...(care ? [] : bilans), ...own("~anciens", late), ...of(rest)]);
  // Au-delà de sept lignes, le reste se replie et se nomme (N-01) ; la sécurité et les questions, jamais. Une seule ligne ne se replie pas.
  const [unfolded, setUnfolded] = useState(false);
  const room = Math.max(SHOWN, top.length + 1), folded = !unfolded && items.length > room + 1 ? items.slice(room) : [];
  const list = folded.length ? items.slice(0, room) : items;

  // Le sujet ouvert : celui qu'on a touché, sinon le premier ; quand il est réglé, son voisin prend sa place. En revenant sur l'écran, une
  // alerte arrivée entre-temps (douleur à la poitrine…) passe devant la place gardée : c'est elle qui s'ouvre.
  const alarms = list.filter(x => x.card && x.card.type === "securite").map(x => x.id);
  const [, redraw] = useState(0), [back] = useState(() => (now >= kept.until ? "" : alarms.find(id => !kept.known.has(id)) || kept.id)), cur = useRef({ id: back, i: 0 });
  let at = list.findIndex(x => x.id === cur.current.id);
  if (at < 0) at = Math.min(cur.current.i, list.length - 1);
  const shown = list[at] || null, shownId = shown ? shown.id : "";
  // Noté pendant le dessin, pas après : un toucher arrivé juste avant la fin du dessin serait effacé par ce qu'on montrait avant.
  cur.current = { id: shownId, i: Math.max(0, at) };
  useEffect(() => { kept.id = shownId; kept.until = Date.now() + 5 * 60000; kept.known = new Set(alarms); });
  const stay = useStay(shownId);
  /** @param {string} id @param {Event} [e] */
  const show = (id, e) => { if (e) stay(e); cur.current = { ...cur.current, id }; redraw(x => x + 1); };

  const seen = useRef(/** @type {Set<string>|null} */ (null));
  const actions = useCardActions({ w, now, base,
    // « Une par une » : la carte groupée laisse la place à ses séances, déjà annoncées par elle : pas « Nouveau ».
    onSplit: card => { for (const x of sessionsIn(card)) if (seen.current) seen.current.add(x.id); setApart(true); } });
  const fresh = useFresh(cards, seen);
  // Double toucher (NC-04) : quand un sujet part (« Vu », « Approuver »…, dès le début de sa sortie), arrive ou s'ouvre, ce qui
  // prend sa place sous le doigt ignore les touchers un court instant : le deuxième n'agit jamais sur ce qu'on n'a pas lu.
  const hold = useHold(`${shownId}|${list.map(x => (actions.leaving.has(x.id) ? `~${x.id}` : x.id)).join("|")}`, { atMount: false });
  const live = useMemo(() => new Set([...new Set(cards.map(c => c.clientId))].filter(id => sessionInProgress(w, id, now))), [w, k]);
  // Une question attend : la réponse aux questions générales se charge derrière, elle est là quand le coach l'ouvre.
  const asks = cards.some(c => c.type === "question");
  useEffect(() => { const t = asks ? setTimeout(loadKnow, 800) : 0; return () => clearTimeout(t); }, [asks]);

  const go = (/** @type {string} */ path) => { haptic("tap"); nav.go(`${base}${path}`); };
  /** Ouvrir une ligne. Une question ouvre aussi sa réponse, déjà prête : la lire et répondre, un seul toucher. @param {Card} card @param {Event} e */
  const pick = (card, e) => {
    haptic("tick");
    show(card.id, e);
    const reply = !wide && card.type === "question" && card.actions.find(a => a.id === "repondre");
    if (reply) actions.run(card, reply);
  };
  /** @param {KeyboardEvent} e */
  const onKey = e => {
    if (!wide || (e.key !== "ArrowDown" && e.key !== "ArrowUp") || !list.length) return;
    const t = /** @type {HTMLElement|null} */ (e.target);
    if (t && (t.tagName === "TEXTAREA" || t.tagName === "INPUT")) return;
    e.preventDefault();
    const next = list[Math.max(0, Math.min(list.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)))];
    show(next.id);
    const el = /** @type {HTMLElement|null} */ (rootRef.current && rootRef.current.querySelector(`[data-card="${CSS.escape(next.id)}"] .ca-hit`));
    if (el) { el.focus({ preventScroll: true }); scrollInto(el, "nearest", false); }
  };

  const tz = coachTzOf(w), word = (w.coach && w.coach.word) || "élève";
  const effort = effortOf(cards, pending.length);
  const auto = useMemo(() => autopilot(w, tsAt(mondayOf(dayKey(now, tz)), 4, 0, tz), now), [w, k]);
  const done = doneLine(handled.length, follow.length, savedLine(roundMin(savedOf(auto)), auto.count));
  // Élèves arrivés seulement : une invitation pas encore ouverte ne « suit » rien (le même compte que Paiements et Moi).
  const active = (w.clients || []).filter(c => c && activeNowOf(w, c)).length;
  const first = !!start && !cards.length && !pending.length, side = wide && !first && !!shown;
  /** Les travaux groupés : quoi, et où ils mènent. @param {string} id */
  const group = id => (id === "~bilans" ? { icon: "clipboard-list", name: `${plural(recent.length, "bilan")} à valider`, say: care || `Environ ${bilansMinutes(recent.length)} min en tout`, alert: !!care,
      act: "Commencer les bilans", go: () => go(`/bilans${late ? "?recents=1" : ""}`) }
    : id === "~envoi" ? { icon: "send", name: `${plural(unsent.length, "lien")} à envoyer`, say: `${joinFr(unsent.slice(0, 2).map(c => firstNameOf(w, c.id)))}${unsent.length > 2 ? `, et ${unsent.length - 2} de plus` : ""}`, alert: false,
      act: unsent.length > 1 ? "Envoyer les liens" : "Envoyer son lien", go: () => go(unsent.length > 1 ? "/inviter?envoyer=1" : `/inviter?eleve=${encodeURIComponent(unsent[0].id)}`) }
      : { icon: "hourglass", name: `${old.length} bilans de plus de 7 jours`, say: oldSpan(old), alert: false, act: "", go: () => {} });

  return [html`<div class=${`ca-q ca-scope${hold.held ? " held" : ""}${side ? "" : " alone"}`} ref=${rootRef} key="q" onClickCapture=${hold.swallow}>
    <div class="scroll ca-q-list">
      <div class="page">
        <${PageHead} title=${`${greeting(now, tz)} ${(w.coach && w.coach.firstName) || ""}`.trim()} />
        <p class="ca-effort tnum">${first && start ? startLine(w, start) : effortLabel(effort.subjects, effort.seconds)}</p>
        ${first && start ? html`<${StartSteps} w=${w} now=${now} base=${base} start=${start} />`
          : list.length ? html`<ul class="ca-cards" aria-label="Ce qui t'attend" onKeyDown=${onKey}>
            ${list.map(x => html`<li key=${x.id}>${x.card ? html`<${QueueItem} w=${w} card=${x.card} now=${now} open=${x === shown} live=${live.has(x.card.clientId)} compact=${wide}
                fresh=${fresh.has(x.id)} enter=${fresh.has(x.id)} leaving=${actions.leaving.has(x.id)} onPick=${pick} onAction=${actions.run} onLater=${actions.snooze}
                onFiche=${(/** @type {Card} */ c) => go(`/eleve/${encodeURIComponent(c.clientId)}`)} />`
              : html`<${GroupItem} id=${x.id} g=${group(x.id)} open=${x === shown} compact=${wide} onPick=${(/** @type {Event} */ e) => { haptic("tick"); show(x.id, e); }}
                extra=${x.id === "~anciens" ? html`<${OldBilans} list=${old} onOpen=${() => go("/bilans?anciens=1")} />` : null} />`}</li>`)}
          </ul>`
          : html`<div class="ca-clear"><span class="ca-clear-ico" aria-hidden="true"><${Icon} name="check" /></span>
            <p class="ca-clear-t">${active ? `${active} ${active > 1 ? wordPlural(word) : word} ${active > 1 ? "suivent leur" : "suit son"} plan.` : "Rien ne t'attend pour l'instant."}</p>
            <${Button} kind="secondary" iconRight="chevron-right" onClick=${() => go("/eleves")}>Voir mes ${wordPlural(word)}<//>
          </div>`}
        ${folded.length > 0 && html`<button type="button" class="ca-foot-line" onClick=${() => { haptic("tap"); setUnfolded(true); }}>
          <span class="ca-foot-ico" aria-hidden="true"><${Icon} name="chevron-down" /></span>
          <span class="grow stack" style="--gap:1px"><span class="strong">Voir les ${folded.length} autres</span><span class="small sub">${cap2(foldLines(folded.flatMap(x => (x.card ? [x.card] : [])), word).map(l => l.text))}</span></span>
        </button>`}
        ${done && html`<button type="button" class="ca-foot-line" onClick=${() => go("/gere")}>
          <span class="ca-foot-ico ok" aria-hidden="true"><${Icon} name="check" /></span>
          <span class="grow stack" style="--gap:1px"><span class="strong">Déjà fait</span><span class="small sub">${done}</span></span>
          <${Icon} name="chevron-right" class="chev" />
        </button>`}
      </div>
    </div>
    ${side && html`<div class="ca-q-side" key=${shownId}>
      ${shown.card ? html`<div class="scroll"><${QueueContext} w=${w} card=${shown.card} now=${now} base=${base} onAction=${actions.run} onLater=${actions.snooze} /></div>
        ${!sessionsIn(shown.card).length && html`<div class="scroll ca-q-prev"><${QueuePreview} w=${w} card=${shown.card} now=${now} base=${base} /></div>`}`
      : html`<div class="scroll"><div class="ca-ctxcol"><${GroupItem} id=${shown.id} g=${group(shown.id)} open=${true} onPick=${() => {}}
          extra=${shown.id === "~anciens" ? html`<${OldBilans} list=${old} onOpen=${() => go("/bilans?anciens=1")} />` : null} /></div></div>`}
    </div>`}
  </div>`, html`<div key="sheets" class="ca-scope">${actions.sheets}</div>`];
}

/** Deux choses au plus, sur une ligne : « 3 paiements en retard · 270 €, 2 bravos à envoyer… ». @param {string[]} l */
const cap2 = l => (l.length ? `${l.slice(0, 2).join(", ")}${l.length > 2 ? "…" : ""}` : "");

/**
 * « Nouveau » : les cartes arrivées pendant que l'écran est ouvert (pas au premier affichage, ni après une annulation), 6 s.
 * @param {Card[]} cards @param {{ current: Set<string>|null }} seen déjà vues @returns {Set<string>}
 */
function useFresh(cards, seen) {
  const [fresh, setFresh] = useState(/** @type {Set<string>} */ (new Set()));
  const timers = useRef(/** @type {any[]} */ ([]));
  const arriving = seen.current ? cards.filter(c => !(/** @type {Set<string>} */ (seen.current)).has(c.id)).map(c => c.id) : [];
  useEffect(() => {
    if (!seen.current) { seen.current = new Set(cards.map(c => c.id)); return; }
    if (!arriving.length) return;
    for (const id of arriving) seen.current.add(id);
    setFresh(s => new Set([...s, ...arriving]));
    timers.current.push(setTimeout(() => setFresh(s => new Set([...s].filter(id => !arriving.includes(id)))), 6000));
  }, [cards]);
  useEffect(() => () => { for (const t of timers.current) clearTimeout(t); }, []);
  return new Set([...fresh, ...arriving]);
}

/**
 * La ligne touchée reste sous le doigt quand celle du dessus se referme, puis sa carte se montre en entier.
 * @param {string} openId @returns {(e: Event) => void} à appeler au toucher
 */
function useStay(openId) {
  const from = useRef(/** @type {{ el: Element, top: number }|null} */ (null));
  useLayoutEffect(() => {
    const f = from.current, sc = f ? scrollerOf(f.el) : null;
    from.current = null;
    if (!f || !sc) return;
    sc.scrollTop += f.el.getBoundingClientRect().top - f.top;
    scrollInto(f.el, "nearest");
  }, [openId]);
  return e => {
    const el = /** @type {Element|null} */ (e.currentTarget && /** @type {Element} */ (e.currentTarget).closest(".ca-qwrap"));
    if (el) from.current = { el, top: el.getBoundingClientRect().top };
  };
}

/** @typedef {{ icon: string, name: string, say: string, alert: boolean, act: string, go: () => void }} Group */
/**
 * Un travail groupé (bilans de la semaine, invitations à envoyer, vieux bilans). Fermé, une ligne : elle mène droit au travail ;
 * les vieux bilans, eux, s'ouvrent (`extra` : ranger ou lire). En tête de liste, ouvert, avec son bouton.
 * @param {{ id: string, g: Group, open?: boolean, compact?: boolean, extra?: any, onPick: (e: Event) => void }} props
 */
function GroupItem({ id, g, open = false, compact = false, extra = null, onPick }) {
  const shown = open && !compact;
  const body = html`<span class="ca-face"><span class=${`ca-tileface${g.alert ? " alert" : ""}`} aria-hidden="true"><${Icon} name=${g.icon} /></span></span>
    <span class="ca-item-txt"><span class="ca-item-name"><span class="wrap-any tnum">${g.name}</span></span><span class=${`ca-item-say wrap-any${shown || g.alert ? "" : " clamp1"}${g.alert ? " alert" : ""}`}>${g.say}</span></span>`;
  return html`<div class=${`ca-qwrap${shown ? " is-open" : ""}`} data-card=${id}><div class="ca-qclip"><article class=${`ca-item${shown ? " card open" : ""}${compact && open ? " selected" : ""}`}>
    <div class="ca-item-head"><h2>${shown ? html`<div class="ca-hit">${body}</div>`
      : html`<button type="button" class="ca-hit" aria-expanded=${extra ? "false" : undefined} aria-current=${compact && open ? "true" : undefined} aria-label=${`${g.name}. ${g.say}.${g.act ? ` ${g.act}` : ""}`}
          onClick=${extra ? onPick : g.go}>${body}${!compact && html`<${Icon} name=${extra ? "chevron-down" : "chevron-right"} class="chev" />`}</button>`}</h2></div>
    ${shown && html`<div class="ca-item-body">${extra || html`<div class="ca-acts"><${Button} kind="primary" class="ca-main" onClick=${g.go}>${g.act}<//></div>`}</div>`}
  </article></div></div>`;
}

/** @param {Checkin[]} list « Semaines du 1 déc. au 8 déc. » */
const oldSpan = list => {
  const weeks = list.map(c => c.week).sort(), a = weeks[0], b = weeks[weeks.length - 1];
  return a === b ? `Semaine du ${fmtDM(a)}` : `Semaines du ${fmtDM(a)} au ${fmtDM(b)}`;
};

/**
 * Bilans de plus de 7 jours : « Archiver sans réponse » (un geste, annulable : rangés, ni lus ni validés, aucune minute gagnée ;
 * l'élève ne lit pas « validé », C16) ou « Les ouvrir », un par un.
 * @param {{ list: Checkin[], onOpen: () => void }} props
 */
function OldBilans({ list, onOpen }) {
  const toast = useToast(), n = list.length;
  const archive = () => {
    const t = Date.now(), ids = list.map(c => c.id);
    const token = store.update(`${n} bilans archivés`, x => archiveCheckins(x, { checkinIds: ids }, t));
    if (!token) { toast("Ces bilans viennent de changer : rien n'a été archivé.", { tone: "danger", icon: "triangle-alert" }); return; }
    haptic("success");
    toast(`${n} bilans archivés sans réponse.`, { tone: "ok", icon: "inbox", undo: () => store.revert(token) });
  };
  return html`<p class="ca-why">Ils datent : range-les d'un geste, ou lis-les un par un.</p>
    <div class="ca-acts"><${Button} kind="primary" class="ca-main" onClick=${archive}>Archiver sans réponse<//><${Button} kind="secondary" onClick=${onOpen}>Les ouvrir<//></div>`;
}

/** Ce que dit « Voir les N autres » de chaque sorte de carte repliée : [singulier, pluriel]. */
const FOLD_WORDS = /** @type {Record<string, [string, string]>} */ ({
  paiement: ["paiement en retard", "paiements en retard"],
  reprise: ["reprise prévue", "reprises prévues"],
  fin_programme: ["fin de programme", "fins de programme"],
  forfait: ["forfait à renouveler", "forfaits à renouveler"], // bientôt fini, terminé ou dépassé (RC-11)
  absence: ["séance en présentiel à noter", "séances en présentiel à noter"],
  arrivee: ["arrivée", "arrivées"],
  depart: ["arrêt de suivi", "arrêts de suivi"],
  decision: ["proposition à trancher", "propositions à trancher"],
  bravo: ["bravo à envoyer", "bravos à envoyer"],
  bilan: ["bilan à valider", "bilans à valider"],
  question: ["question", "questions"],
  securite: ["alerte", "alertes"],
});

/**
 * Ce qui est replié (N-01), nommé : l'argent dû d'abord, avec son montant, puis la reprise prévue, puis le reste dans l'ordre
 * de la file. « 9 paiements en retard · 1 400 € », « 6 élèves silencieux ».
 * @param {Card[]} cards @param {string} word mot du coach pour ses élèves @returns {{ key: string, text: string, money: boolean }[]}
 */
export function foldLines(cards, word) {
  /** @type {Map<string, { n: number, amount: number }>} */
  const by = new Map();
  for (const c of Array.isArray(cards) ? cards : []) {
    if (!c) continue;
    const own = c.type === "activite" && c.ref && typeof c.ref.kind === "string" ? c.ref.kind : c.type;
    const kind = own === "absences" ? "absence" : own;
    const g = by.get(kind) || { n: 0, amount: 0 };
    g.n += kind === "paiement" && c.ref && Array.isArray(c.ref.cardIds) ? c.ref.cardIds.length : cardSubjects(c);
    if (kind === "paiement" && c.ref && Number.isFinite(c.ref.amount)) g.amount += c.ref.amount;
    by.set(kind, g);
  }
  const keys = [...by.keys()].sort((a, b) => (a === "paiement" ? -1 : b === "paiement" ? 1 : a === "reprise" ? -1 : b === "reprise" ? 1 : 0));
  return keys.map(kind => {
    const g = /** @type {{ n: number, amount: number }} */ (by.get(kind));
    const many = g.n > 1;
    const text = kind === "decrochage" ? `${g.n} ${many ? wordPlural(word) : word} silencieux`
      : FOLD_WORDS[kind] ? `${g.n} ${FOLD_WORDS[kind][many ? 1 : 0]}` : `${g.n} ${many ? "autres sujets" : "autre sujet"}`;
    return { key: kind, text: kind === "paiement" && g.amount > 0 ? `${text} · ${eur(g.amount)}` : text, money: kind === "paiement" };
  });
}
