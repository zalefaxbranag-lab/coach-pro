// @ts-check
/* « À traiter » : la file du jour du coach. Téléphone : une colonne, toucher une carte ouvre la fiche.
   Grand écran : file compacte à gauche (flèches haut/bas), aperçu de l'élève au centre, contexte et réponse à droite.
   Bilans de plus de 7 jours (2 ou plus) : une carte à part, « Archiver sans réponse » (annulable). En bas, « Déjà vus
   aujourd'hui » : chaque carte vue ou reportée se remet dans la file d'un geste (pas seulement la dernière) ; « À
   suivre » : les sujets déjà vus dont la cause dure (élève relancé, paiement rappelé), et quand ils reviennent ;
   puis « Tout roule ». Tout vient d'un seul calcul du moteur (`board`). */
import { html, useState, useEffect, useMemo, useRef } from "../../lib/html.js";
import { store, useWorld } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { scrollInto } from "../../lib/scroll.js";
import { dayKey, fmtLong, fmtDM, mondayOf, tsAt } from "../../lib/dates.js";
import { cap, eur } from "../../lib/format.js";
import { autopilot, sessionInProgress, clientOf, coachTzOf, archiveCheckins, cardBack, absenceOfCard, daysOf, leftLog, MAX_CARDS, greeting } from "../../engine/index.js";
import { PageHead, Avatar, Empty, Collapsible, Button } from "../../ui/components.js";
import { useToast } from "../../ui/screen.js";
import { Icon } from "../../ui/icons.js";
import { useClock, boardOf, splitBoardOf, firstNameOf, pendingOf, minuteOf, useWide, useHold } from "./queue-data.js";
import { activeNowOf, invitePending } from "./activity-data.js";
import { ToSendBar } from "./invite-bar.js";
import { loadKnow } from "./know.js";
import { absenceBackText, leftBackText } from "./money-words.js";
import { effortOf, effortLabel, roundMin, withoutLabel, wordPlural, splitQueue, bilansMinutes, savedLine, savedOf, isOldBilan, cardMeta, cardSubjects, sessionsIn, seenWords, leadOf, careLine } from "./queue-logic.js";
import { QueueCard, useCardActions, openPath } from "./queue-card.js";
import { QueuePreview, QueueContext, NothingSelected } from "./queue-detail.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Card} Card */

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
  const { cards, seen: handled, follow, clear } = (apart ? splitBoardOf : boardOf)(w, now);
  const pending = pendingOf(w, now);
  const hero = pending.length > 0;
  // Bilans de plus de 7 jours : à part dès qu'il y en a deux (retour de vacances), pour ne pas tout ouvrir un par un.
  const old = pending.filter(c => isOldBilan(w, c, now));
  const late = old.length >= 2;
  const recent = late ? pending.filter(c => !old.includes(c)) : pending;
  // Ordre affiché : sécurité et questions, bandeau des bilans, puis le reste.
  const parts = splitQueue(cards, hero);
  // Au-delà de 12 cartes, le reste se replie derrière « Encore N sujets », qui dit ce qu'il contient (N-01) : la
  // sécurité et les questions ne se replient jamais, et le moteur ne coupe plus rien en silence.
  const [unfolded, setUnfolded] = useState(false);
  const room = Math.max(4, MAX_CARDS - parts.top.length);
  const fold = !unfolded && parts.rest.length > room + 2;
  const restShown = fold ? parts.rest.slice(0, room) : parts.rest;
  const folded = fold ? parts.rest.slice(room) : [];
  const list = [...parts.top, ...restShown];
  const effort = effortOf(cards, pending.length);
  const tz = coachTzOf(w);
  const today = dayKey(now, tz);
  const auto = useMemo(() => autopilot(w, tsAt(mondayOf(today), 4, 0, tz), now), [w, k]);
  const live = useMemo(() => new Set([...new Set([...cards, ...follow, ...clear].map(x => x.clientId))].filter(id => sessionInProgress(w, id, now))), [w, k]);
  /** « Une par une » : la carte groupée laisse la place à ses séances. @param {Card} card */
  const split = card => {
    for (const x of sessionsIn(card)) if (seen.current) seen.current.add(x.id); // déjà annoncées par la carte : pas « Nouveau »
    setApart(true);
  };
  const actions = useCardActions({ w, now, base, onSplit: split });
  // Double toucher (NC-04) : quand une carte part (« Vu », « Approuver »…, dès le début de sa sortie) ou arrive, celle
  // qui prend sa place sous le doigt ignore les touchers un court instant : le deuxième toucher n'agit jamais sur une
  // carte qu'on n'a pas lue.
  const hold = useHold(list.map(c => (actions.leaving.has(c.id) ? `~${c.id}` : c.id)).join("|"), { atMount: false });
  const coach = w.coach;
  const word = (coach && coach.word) || "élève";
  // Élèves arrivés seulement : une invitation pas encore ouverte ne « suit » rien (le même compte qu'Activité et Moi).
  const active = (w.clients || []).filter(c => c && activeNowOf(w, c)).length;
  const invited = (w.clients || []).filter(c => c && invitePending(w, c)).length;

  // « Nouveau » : cartes arrivées pendant que l'écran est ouvert (pas au premier affichage, pas après une annulation).
  const seen = useRef(/** @type {Set<string>|null} */ (null));
  const [fresh, setFresh] = useState(/** @type {Set<string>} */ (new Set()));
  const timers = useRef(/** @type {number[]} */ ([]));
  const arriving = seen.current ? cards.filter(c => !(/** @type {Set<string>} */ (seen.current)).has(c.id)).map(c => c.id) : [];
  useEffect(() => {
    if (!seen.current) { seen.current = new Set(cards.map(c => c.id)); return; }
    if (!arriving.length) return;
    for (const id of arriving) seen.current.add(id);
    setFresh(s => new Set([...s, ...arriving]));
    timers.current.push(/** @type {any} */ (setTimeout(() => setFresh(s => { const n = new Set(s); for (const id of arriving) n.delete(id); return n; }), 6000)));
  }, [cards]);
  useEffect(() => () => { for (const t of timers.current) clearTimeout(t); }, []);
  // Une question attend : la réponse aux questions générales se charge derrière, elle est là quand le coach l'ouvre.
  const asks = cards.some(c => c.type === "question");
  useEffect(() => { const t = asks ? setTimeout(loadKnow, 800) : 0; return () => clearTimeout(t); }, [asks]);
  const isFresh = (/** @type {string} */ id) => fresh.has(id) || arriving.includes(id);

  // Sélection (grand écran) : la carte choisie, sinon sa voisine quand elle disparaît.
  const [sel, setSel] = useState(/** @type {string|null} */ (null));
  const lastIdx = useRef(0);
  let selIdx = list.findIndex(c => c.id === sel);
  if (selIdx < 0 && list.length) selIdx = Math.min(lastIdx.current, list.length - 1);
  const selected = selIdx >= 0 ? list[selIdx] : null;
  useEffect(() => { if (selIdx >= 0) lastIdx.current = selIdx; }, [selIdx]);

  /** @param {Card} card */
  const open = card => {
    if (wide) { setSel(card.id); haptic("tick"); return; }
    haptic("tap");
    if (sessionsIn(card).length) { split(card); return; }
    nav.go(`${base}/eleve/${encodeURIComponent(card.clientId)}`);
  };
  /** @param {KeyboardEvent} e */
  const onKey = e => {
    if (!wide || (e.key !== "ArrowDown" && e.key !== "ArrowUp") || !list.length) return;
    const t = /** @type {HTMLElement|null} */ (e.target);
    if (t && (t.tagName === "TEXTAREA" || t.tagName === "INPUT")) return;
    e.preventDefault();
    const i = Math.max(0, Math.min(list.length - 1, selIdx + (e.key === "ArrowDown" ? 1 : -1)));
    const next = list[i];
    setSel(next.id);
    const el = /** @type {HTMLElement|null} */ (rootRef.current && rootRef.current.querySelector(`[data-card="${CSS.escape(next.id)}"] .ca-hit`));
    if (el) { el.focus({ preventScroll: true }); scrollInto(el, "nearest", false); }
  };

  const long = cap(fmtLong(today));
  const saved = savedLine(roundMin(savedOf(auto)), auto.count);
  /** @param {Card[]} group @param {string} key */
  const cardList = (group, key) => group.length > 0 && html`<div class="ca-cards" role="list" key=${key}
      aria-label=${key === "top" ? "Sécurité et questions" : key === "safe" ? "Sécurité" : key === "asks" ? "Questions" : "Autres sujets"} onKeyDown=${onKey}>
    ${group.map(card => html`<div role="listitem" key=${card.id}><${QueueCard} w=${w} card=${card} now=${now} live=${live.has(card.clientId)}
      selected=${wide && selected !== null && selected.id === card.id} fresh=${isFresh(card.id)} enter=${isFresh(card.id)}
      leaving=${actions.leaving.has(card.id)} compact=${wide} onOpen=${open} onAction=${actions.run} /></div>`)}
  </div>`;
  // Une réponse à lire d'abord (« je mange presque plus rien ») : le bandeau des bilans passe juste après la sécurité, avant les questions.
  const toRead = recent.map(p => ({ p, why: leadOf(w, p, now) })).filter(x => x.why), lead = toRead.length > 0;
  const bar = recent.length > 0 && html`<${BilansBar} key="bilans" w=${w} n=${recent.length} ids=${recent.map(p => p.clientId)} care=${careLine(toRead.map(x => firstNameOf(w, x.p.clientId)), toRead.every(x => x.why === "sante"))}
    onStart=${() => { haptic("tap"); nav.go(`${base}/bilans${late ? "?recents=1" : ""}`); }} />`;
  return [html`<div class=${`ca-q ca-scope${hold.held ? " held" : ""}`} ref=${rootRef} key="q" onClickCapture=${hold.swallow}>
    <div class="scroll ca-q-list">
      <div class="page">
        <${PageHead} eyebrow=${long} title=${`${greeting(now, tz)} ${(coach && coach.firstName) || ""}`.trim()} />
        <p class="ca-effort tnum">${effortLabel(effort.subjects, effort.seconds)}</p>
        ${saved && html`<button type="button" class="ca-saved-line" onClick=${() => { haptic("tap"); nav.go(`${base}/gere`); }}
            aria-label=${`Ce que l'app a géré pour toi : ${saved}, estimation. Voir le détail`}>
          <${Icon} name="zap" /><span class="tnum">${saved}</span><${Icon} name="chevron-right" class="chev" />
        </button>`}

        ${lead ? [cardList(parts.top.filter(c => c.type === "securite"), "safe"), bar, cardList(parts.top.filter(c => c.type !== "securite"), "asks")] : cardList(parts.top, "top")}
        <${ToSendBar} w=${w} base=${base} />
        ${!lead && bar}
        ${late && html`<${OldBilans} list=${old} onOpen=${() => { haptic("tap"); nav.go(`${base}/bilans?anciens=1`); }} />`}
        ${cardList(restShown, "rest")}
        ${folded.length > 0 && html`<${MoreSubjects} cards=${folded} word=${word} onShow=${() => { haptic("tap"); setUnfolded(true); }} />`}
        ${!list.length && !hero && html`<div class="card pad-l ca-done-all">
          <${Empty} icon="circle-check" title="Tout est à jour."
            text=${active ? `${active} ${active > 1 ? wordPlural(word) : word} ${active > 1 ? "suivent leur" : "suit son"} plan.`
              : invited ? `${invited > 1 ? `${invited} invitations attendent` : "Ton invitation attend"} : le suivi commence à l'arrivée.` : `Invite ton premier ${word} pour commencer.`}
            action=${html`<button type="button" class="ca-link" onClick=${() => nav.go(`${base}/gere`)}>Voir ce que l'app a géré</button>`} />
        </div>`}

        ${handled.length > 0 && html`<${HandledToday} w=${w} now=${now} list=${handled} />`}

        ${follow.length > 0 && html`<div class="ca-clear ca-follow">
          <${Collapsible} title="À suivre" count=${follow.length} defaultOpen=${!list.length}>
            <p class="xs muted ca-follow-note">Déjà vus ou relancés, et toujours là. Chaque carte revient toute seule au jour dit.</p>
            <ul class="list" aria-label="Sujets à suivre">
              ${follow.map(x => html`<li key=${x.card ? x.card.id : x.clientId}>
                <button type="button" class="row" onClick=${() => { haptic("tap"); nav.go(x.card ? openPath(x.card, base) : `${base}/eleve/${encodeURIComponent(x.clientId)}`); }}>
                  <${Avatar} person=${clientOf(w, x.clientId)} size="s" presence=${live.has(x.clientId) ? "live" : null} />
                  <span class="grow stack" style="--gap:2px"><span class="title wrap-any">${x.title}</span><span class="subline wrap-any">${x.sub}</span></span>
                  <${Icon} name="chevron-right" class="chev" />
                </button>
              </li>`)}
            </ul>
          <//>
        </div>`}

        ${clear.length > 0 && html`<div class="ca-clear">
          <${Collapsible} title="Tout roule" count=${clear.length} defaultOpen=${!list.length}>
            <div class="list">
              ${clear.map(x => {
                const c = clientOf(w, x.clientId);
                return html`<button type="button" key=${x.clientId} class="row" onClick=${() => { haptic("tap"); nav.go(`${base}/eleve/${encodeURIComponent(x.clientId)}`); }}>
                  <${Avatar} person=${c} size="s" presence=${live.has(x.clientId) ? "live" : null} />
                  <span class="grow stack" style="--gap:2px"><span class="title wrap-any">${firstNameOf(w, x.clientId)}</span><span class="subline wrap-any">${withoutLabel(x.sentence, "Tout roule")}</span></span>
                  <${Icon} name="chevron-right" class="chev" />
                </button>`;
              })}
            </div>
          <//>
        </div>`}
      </div>
    </div>
    ${wide && html`<div class="ca-q-side">
      <div class="scroll ca-q-prev">${selected ? html`<${QueuePreview} w=${w} card=${selected} now=${now} base=${base} />` : html`<${NothingSelected} empty=${!list.length} bilans=${hero ? pending.length : 0} />`}</div>
      ${selected && html`<div class="scroll ca-q-ctx"><${QueueContext} key=${selected.id} w=${w} card=${selected} now=${now} base=${base} onAction=${actions.run} /></div>`}
    </div>`}
  </div>`, html`<div key="sheets" class="ca-scope">${actions.sheets}</div>`];
}

/** Ce que dit « Encore N sujets » de chaque sorte de carte repliée : [singulier, pluriel]. */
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
 * Lignes de « Encore N sujets » (N-01) : l'argent dû d'abord, avec son montant, puis la reprise prévue, puis le reste
 * dans l'ordre de la file. « 9 paiements en retard · 1 400 € », « 6 élèves silencieux ».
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

/**
 * « Encore 26 sujets » sous les 12 premières cartes (N-01) : ce qui est replié est nommé (paiements et montant
 * d'abord), et « Tout afficher » déplie la file entière. Rien n'est caché sans le dire.
 * @param {{ cards: Card[], word: string, onShow: () => void }} props
 */
function MoreSubjects({ cards, word, onShow }) {
  const n = cards.reduce((s, c) => s + cardSubjects(c), 0);
  const lines = foldLines(cards, word);
  return html`<div class="card pad ca-bilans-old ca-more">
    <div class="ca-bilans-old-top">
      <span class="tile neutral" aria-hidden="true"><${Icon} name="layers" /></span>
      <div class="grow stack" style="--gap:2px">
        <span class="strong tnum">Encore ${n} ${n > 1 ? "sujets" : "sujet"}</span>
        ${lines.map(l => html`<span key=${l.key} class=${`small tnum ${l.money ? "strong" : "sub"}`}>${l.text}</span>`)}
      </div>
    </div>
    <div class="ca-row-acts">
      <${Button} kind="secondary" icon="chevron-down" onClick=${onShow}>Tout afficher<//>
    </div>
  </div>`;
}

/**
 * Bandeau des bilans de la semaine, sur une ligne : « 6 bilans à valider · ≈ 9 min › ». Une réponse parle de santé (ELV-03) :
 * une ligne de plus dit de qui (`care`), le parcours commence par là.
 * @param {{ w: World, n: number, ids: string[], care?: string, onStart: () => void }} props
 */
function BilansBar({ w, n, ids, care = "", onStart }) {
  const people = [...new Set(ids)].slice(0, 3).map(id => clientOf(w, id)).filter(Boolean);
  const min = bilansMinutes(n);
  const label = `${n} ${n > 1 ? "bilans" : "bilan"} à valider`;
  return html`<button type="button" class="card ca-bilans" onClick=${onStart}
      aria-label=${`${label}, environ ${min} min. ${care ? `${care}. ` : ""}Commencer les bilans de la semaine`}>
    <span class="tile" aria-hidden="true"><${Icon} name="clipboard-list" /></span>
    <span class="ca-bilans-txt" aria-hidden="true"><span class="strong tnum">${label}</span><span class="ca-bilans-min tnum"><span class="ca-bilans-sep">·</span>≈ ${min} min</span>${care && html`<span class="ca-bilans-care">${care}</span>`}</span>
    <span class="ca-faces" aria-hidden="true">${people.map(c => html`<${Avatar} key=${c && c.id} person=${c} size="s" />`)}</span>
    <span class="ca-bilans-go" aria-hidden="true">Commencer</span>
    <${Icon} name="chevron-right" class="chev" />
  </button>`;
}

/**
 * Bilans de plus de 7 jours, à part : « 30 bilans de plus de 7 jours », « Archiver sans réponse » (un geste, annulable :
 * rangés, ni lus ni validés, aucune minute gagnée ; l'élève ne lit pas « validé », C16) ou « Les ouvrir ».
 * @param {{ list: import("../../lib/types.js").Checkin[], onOpen: () => void }} props
 */
function OldBilans({ list, onOpen }) {
  const toast = useToast();
  const weeks = list.map(c => c.week).sort();
  const n = list.length;
  const archive = () => {
    const t = Date.now();
    const ids = list.map(c => c.id);
    const token = store.update(`${n} bilans archivés`, x => archiveCheckins(x, { checkinIds: ids }, t));
    if (!token) { toast("Ces bilans viennent de changer : rien n'a été archivé.", { tone: "danger", icon: "triangle-alert" }); return; }
    haptic("success");
    toast(`${n} bilans archivés sans réponse.`, { tone: "ok", icon: "inbox", undo: () => store.revert(token) });
  };
  const span = weeks[0] === weeks[weeks.length - 1] ? `Semaine du ${fmtDM(weeks[0])}` : `Semaines du ${fmtDM(weeks[0])} au ${fmtDM(weeks[weeks.length - 1])}`;
  return html`<div class="card pad ca-bilans-old">
    <div class="ca-bilans-old-top">
      <span class="tile neutral" aria-hidden="true"><${Icon} name="hourglass" /></span>
      <div class="grow stack" style="--gap:2px">
        <span class="strong tnum">${n} bilans de plus de 7 jours</span>
        <span class="small sub">${span} : archive-les sans réponse (annulable), ou ouvre-les un par un.</span>
      </div>
    </div>
    <div class="ca-row-acts">
      <${Button} kind="primary" icon="inbox" onClick=${archive}>Archiver sans réponse<//>
      <${Button} kind="secondary" onClick=${onOpen}>Les ouvrir<//>
    </div>
  </div>`;
}

/**
 * « Déjà vus aujourd'hui (5) » : les cartes vues ou reportées depuis le début de la journée, chacune avec « Remettre »
 * (des séances réglées d'un même geste reviennent ensemble). Les cartes réglées par un vrai changement (réponse envoyée,
 * paiement noté, proposition tranchée) ne reviennent pas : leur sujet est clos (le toast « Annuler » les défait juste après).
 * @param {{ w: World, now: number, list: Card[] }} props `list` : `board().seen`
 */
function HandledToday({ w, now, list }) {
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
    const token = store.update("Carte remise dans la file", x => ids.reduce((y, id) => cardBack(y, { cardId: id }, t), x));
    if (!token) return;
    haptic("tap");
    toast(said || "Remise dans la file.", { icon: "undo-2", undo: () => store.revert(token) });
  };
  return html`<div class="ca-clear ca-handled">
    <${Collapsible} title="Déjà vus aujourd'hui" count=${list.length}>
      <ul class="list" aria-label="Cartes vues ou reportées aujourd'hui">
        ${list.map(card => {
          const day = card.ref && typeof card.ref.date === "string" ? card.ref.date : "";
          const kind = card.ref && card.ref.kind, held = kind === "absences" || (kind === "absence" && !!/** @type {any} */ (daysOf(w, card.clientId)[day] || {}).cancelled) || (kind === "absence" && ((clientOf(w, card.clientId) || /** @type {any} */ ({})).billing.waived || []).includes(card.ref.left) && "sans toi");
          return html`<li key=${card.id} class="row ca-handled-row">
            <${Avatar} person=${clientOf(w, card.clientId)} size="s" />
            <span class="grow stack" style="--gap:2px"><span class="title wrap-any">${card.title}</span><span class="subline wrap-any">${cardMeta(card).label} · ${seenWords(card, (w.cards || {})[idsOf(card)[0]], tz, now, held)}</span></span>
            <button type="button" class="btn ghost ca-tap" onClick=${() => back(card)} aria-label=${`Remettre « ${card.title} » dans la file`}>Remettre</button>
          </li>`;
        })}
      </ul>
    <//>
  </div>`;
}
