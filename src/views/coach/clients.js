// @ts-check
/* Élèves : « Comment va untel ? ». Une ligne par élève : son visage, son nom, une phrase, et une petite icône posée sur le
   visage quand il y a quelque chose à voir. « Tous » ou « À voir » ; la recherche (sans accents : nom, objectif, étiquette,
   numéro, « retard ») arrive avec le huitième élève. Le reste est dans « ⋯ » : écrire à plusieurs (un message par fil,
   annulable), envoyer les invitations, coller une liste, trier, impayés, en pause, terminés. Grand écran : un tableau, avec
   la semaine, la dernière saisie et la formule. */
import { html, useState, useMemo, useRef } from "../../lib/html.js";
import { deNom } from "../../lib/elision.js";
import { store, useWorld } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { fmtAgo, dayShort, weekday } from "../../lib/dates.js";
import { phoneMatches, phoneOf } from "../../lib/phone.js";
import { cap, eur, plural, joinFr } from "../../lib/format.js";
import { lastActivityAt, agendaFor, doneOf, broadcast, todayOf, awaitingInvite, daysOf, weekGoal, absenceKnown, nextAskedDue, studentAway, sessionsUnseen } from "../../engine/index.js";
import { farAway, groupWords } from "./away.js";
import { PageHead, Avatar, SearchInput, Empty, Button, Segmented, TextArea, Check, Notice } from "../../ui/components.js";
import { More } from "../../ui/more.js";
import { Sheet } from "../../ui/sheet.js";
import { useToast } from "../../ui/screen.js";
import { Icon } from "../../ui/icons.js";
import { StepRing } from "../../ui/ring.js";
import { useClock, queueOf, stateOf, minuteOf, useWide, fullName, firstNameOf } from "./queue-data.js";
import { matchesQuery, searchFields, FORMULA_LABEL, wordPlural, topicState, rowSay, endDot } from "./queue-logic.js";
import { paymentsOf, isLate, cents } from "./activity-data.js";
import { loadDraft, saveDraft, clearDraft, GROUP_KEY } from "./queue-drafts.js";
import { toSendOf } from "./invite-data.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Card} Card */
/** @typedef {'avoir'|'tous'|'retard'|'pause'|'termines'} Filter */
/** @typedef {'priorite'|'prenom'|'activite'|'echeance'} Sort */
/** @typedef {'tous'|'liste'|'choix'} Audience */

/** Un suivi reçoit les messages groupés : actif (ni en pause, ni terminé). @param {Client} c */
const reachable = c => !c.status || c.status === "actif";

/**
 * Bas de la liste : « 17 élèves suivis · 1 en pause · 1 invitation en attente ». Un suivi en pause, ou une invitation
 * que personne n'a encore ouverte (`awaitingInvite`, la règle de l'arrivée), ne compte pas comme suivi ; chacun est dit à
 * part. Les suivis terminés n'y figurent pas (« ⋯ » › « Voir les suivis terminés »). Espaces insécables : sur un écran étroit, la ligne
 * se coupe entre deux parties, jamais dans « 1 en pause ».
 * @param {World} w @param {string} [word] mot du coach pour ses élèves
 */
export function followLine(w, word = "élève") {
  const list = (w.clients || []).filter(Boolean);
  const active = list.filter(reachable);
  const waiting = active.filter(c => awaitingInvite(c, daysOf(w, c.id))).length;
  const n = active.length - waiting;
  const pause = list.filter(c => c.status === "en_pause").length;
  return [`${n}\u00a0${n > 1 ? wordPlural(word) : word} suivi${n > 1 ? "s" : ""}`, pause > 0 ? `${pause}\u00a0en\u00a0pause` : "",
    waiting > 0 ? `${plural(waiting, "invitation").replace(" ", "\u00a0")} en\u00a0attente` : ""].filter(Boolean).join("\u00a0· ");
}

/**
 * Destinataires d'un message à plusieurs (identifiants, sans doublon, suivis actifs seulement).
 * @param {Audience} who @param {Client[]} all @param {Client[]} listed @param {Set<string>} picked @returns {string[]}
 */
export function audienceOf(who, all, listed, picked) {
  const src = who === "liste" ? listed : who === "choix" ? all.filter(c => picked.has(c.id)) : all;
  return [...new Set(src.filter(c => c && reachable(c)).map(c => c.id))];
}

/**
 * Feuille « Écrire à plusieurs » : à qui (tous, la liste affichée, ou cocher), le texte, « Envoyer à 12 élèves ».
 * @param {{ w: World, listed: Client[], word: string, words: string, onClose: () => void }} props
 */
function BroadcastSheet({ w, listed, word, words, onClose }) {
  const toast = useToast();
  const all = useMemo(() => (w.clients || []).filter(c => c && reachable(c)).sort((a, b) => a.firstName.localeCompare(b.firstName, "fr")), [w.clients]);
  const shownActive = listed.filter(reachable);
  const narrowed = shownActive.length > 0 && shownActive.length < all.length;
  const [who, setWho] = useState(/** @type {Audience} */ (narrowed ? "liste" : "tous"));
  const [picked, setPicked] = useState(() => new Set(/** @type {string[]} */ ([])));
  // Brouillon gardé sur l'appareil : tap à côté, retour ou rechargement ne perdent pas le message en cours.
  const kept = useMemo(() => loadDraft(w, GROUP_KEY), []);
  const [text, setText] = useState(kept ? kept.text : "");
  const [restored, setRestored] = useState(!!kept);
  /** @param {string} v */
  const type = v => { setText(v); saveDraft(w, GROUP_KEY, v); };
  const sent = useRef(false);
  /** Fermer : un texte en cours reste en brouillon (le toast permet de l'effacer). */
  const close = () => {
    if (!sent.current && text.trim()) {
      saveDraft(w, GROUP_KEY, text);
      toast("Brouillon gardé : tu le retrouveras en rouvrant « Écrire à plusieurs ».", { icon: "file-text", action: { label: "Effacer", onClick: () => clearDraft(w, GROUP_KEY) } });
    }
    onClose();
  };
  const forget = () => { clearDraft(w, GROUP_KEY); setText(""); setRestored(false); };
  const ids = audienceOf(who, all, shownActive, picked);
  const n = ids.length;
  const left = 2000 - text.trim().length;
  const off = (w.clients || []).filter(c => c && !reachable(c)).length;
  // Élèves dont l'app est sur un autre téléphone (V1) : leur message reste ici, l'app le dit avant et après.
  const g = groupWords(w, ids, word, words), toWho = g.who, allFar = n > 0 && g.far === n;
  const can = n > 0 && n <= 200 && text.trim().length > 0 && left >= 0;

  const send = () => {
    if (!can) return;
    const t = Date.now();
    const body = text.trim();
    const token = store.update(`Message à ${allFar ? "plusieurs" : toWho}`, x => broadcast(x, { clientIds: ids, text: body }, t));
    if (!token) { toast("Rien n'a été envoyé : vérifie le message et les destinataires.", { tone: "danger", icon: "triangle-alert" }); return; }
    haptic("success");
    sent.current = true;
    clearDraft(w, GROUP_KEY);
    toast(g.done, { tone: "ok", icon: "send", undo: () => { const ok = store.revert(token); if (ok) saveDraft(w, GROUP_KEY, body); return ok; } });
    onClose();
  };
  /** @param {string} id @param {boolean} on */
  const toggle = (id, on) => setPicked(p => { const nx = new Set(p); if (on) nx.add(id); else nx.delete(id); return nx; });
  /** @type {{ value: Audience, label: string }[]} */
  const options = [{ value: "tous", label: `Tous (${all.length})` }];
  if (narrowed) options.push({ value: "liste", label: `Liste affichée (${shownActive.length})` });
  options.push({ value: "choix", label: "Choisir" });

  const footer = html`<div class="ca-bc-foot">
    <button type="button" class="btn ghost ca-tap" onClick=${close}>Fermer</button>
    <${Button} kind="primary" icon="send" disabled=${!can} onClick=${send}>${allFar ? "Garder ce message" : n > 0 ? `Envoyer à ${toWho}` : "Envoyer"}<//>
  </div>`;
  return html`<${Sheet} open=${true} onClose=${close} title="Écrire à plusieurs" footer=${footer}>
    <div class="stack ca-scope ca-bc" style="--gap:14px">
      <div class="stack" style="--gap:8px">
        <span class="ca-field-l">À qui ?</span>
        <${Segmented} label="Destinataires" value=${who} onChange=${(/** @type {Audience} */ v) => setWho(v)} options=${options} />
        ${who === "choix" && html`<div class="stack" style="--gap:6px">
          <div class="between"><span class="xs muted">${picked.size ? `${picked.size} ${picked.size > 1 ? "cochés" : "coché"}` : `Coche les ${words}.`}</span>
            <button type="button" class="ca-link" onClick=${() => setPicked(picked.size === all.length ? new Set() : new Set(all.map(c => c.id)))}>${picked.size === all.length ? "Tout décocher" : "Tout cocher"}</button></div>
          <ul class="list ca-bc-list" aria-label=${`Choisir les ${words}`}>
            ${all.map(c => html`<li key=${c.id} class="ca-bc-row">
              <${Check} checked=${picked.has(c.id)} onChange=${(/** @type {boolean} */ v) => toggle(c.id, v)} label=${fullName(c)} />
              <button type="button" class="ca-bc-name" onClick=${() => toggle(c.id, !picked.has(c.id))}>
                <${Avatar} person=${c} size="s" /><span class="clamp1">${fullName(c)}</span>
              </button>
            </li>`)}
          </ul>
        </div>`}
        ${who === "liste" && html`<p class="xs muted clamp2">${endDot(joinFr(shownActive.length > 7 ? [...shownActive.slice(0, 6).map(c => firstNameOf(w, c.id)), `${shownActive.length - 6} autres`] : shownActive.map(c => firstNameOf(w, c.id))))}</p>`}
      </div>
      <div class="stack" style="--gap:6px">
        ${restored && kept && html`<div class="between ca-draft-line" role="status"><span class="hstack xs"><${Icon} name="file-text" />Brouillon gardé · ${fmtAgo(kept.at, Date.now())}</span>
          <button type="button" class="ca-link" onClick=${forget}>Effacer</button></div>`}
        <${TextArea} value=${text} onInput=${type} rows=${5} maxLength=${2000} label="Ton message"
          placeholder="Ex. : planning des fêtes. Pas de séance le 25 décembre, reprise le 27. Bonnes fêtes !" onSubmit=${send} />
        <div class="between xs muted"><span>Il part dans chaque conversation ; les réponses arrivent une par une.</span><span class="tnum">${left < 200 ? `${Math.max(0, left)} caractères restants` : ""}</span></div>
      </div>
      ${g.hint && html`<${Notice} icon="smartphone">${g.hint}<//>`}
      ${off > 0 && html`<${Notice} icon="info">Les suivis en pause ou terminés ne le reçoivent pas.<//>`}
    </div>
  <//>`;
}

/**
 * Pastilles de semaine compactes pour le tableau. `goal` : l'objectif de la semaine, celui de la fiche et de l'élève
 * (`weekGoal`, NC-05). `known` : absences dites par le coach ; une autre séance en présentiel sans rien de noté n'est pas
 * « manquée ». @param {{ ag: import("../../engine/agenda.js").Agenda|null, goal?: { text: string }|null, known: (date: string) => boolean }} props
 */
function MiniWeek({ ag, goal, known }) {
  if (!ag) return html`<span class="xs muted">Sans programme</span>`;
  const planned = ag.week.filter(d => d.kind === "seance" && !d.optional).length;
  const done = ag.week.filter(d => d.status === "faite").length;
  const isMissed = (/** @type {import("../../engine/agenda.js").AgendaDay} */ d) => d.status === "manquee" && !d.sick && !d.before && !(d.absent && !known(d.date));
  const missed = ag.week.filter(isMissed).length;
  const label = `Cette semaine : ${goal && goal.text ? goal.text : doneOf(done, planned)}${missed ? `, ${missed} manquée${missed > 1 ? "s" : ""}` : ""}`;
  return html`<span class="ca-mweek" role="img" aria-label=${label} title=${label}>
    ${ag.week.map(d => {
      // Rythme libre : jour suggéré (contour en tirets), pas un rendez-vous ; comme les pastilles de la fiche.
      const st = d.status === "faite" ? "ok" : isMissed(d) ? "ko" : d.status === "manquee" ? "rest" : d.kind === "seance" ? (ag.schedule.mode === "souple" && !d.optional ? "plan sugg" : "plan") : "rest";
      return html`<i key=${d.date} class=${`${st}${d.date === ag.date ? " today" : ""}`}><b>${dayShort(weekday(d.date)).slice(0, 1).toUpperCase()}</b></i>`;
    })}
  </span>`;
}

/**
 * Paiements d'un élève : centimes en retard (même règle que la file et Paiements) et prochaine échéance à payer.
 * @param {Client} c @param {number} now @returns {{ late: number, due: string }}
 */
export function moneyOf(c, now) {
  const today = todayOf(c, now);
  let late = 0, due = "";
  for (const p of paymentsOf(c)) {
    if (p.status === "paye") continue;
    if (isLate(p, today)) late += cents(p.amount);
    if (!due || p.date < due) due = p.date;
  }
  // Mensuel : la prochaine échéance vraiment demandée (ni payée d'avance, ni suspendue), la même que dans Paiements.
  const next = c.billing && c.billing.formula === "mensuel" ? nextAskedDue(c) : c.billing && c.billing.nextDue;
  return { late, due: due || next || "" };
}

/**
 * Ordre de la liste. « priorite » : celui d'« Aujourd'hui » (sécurité d'abord, puis questions, bilans…), puis les
 * autres par dernière activité ; « prenom » ; « activite » (dernière saisie d'abord) ; « echeance » (retards d'abord,
 * puis la prochaine échéance). Pure, testée.
 * @template {{ c: Client, order: number, last: number|null, late: number, due: string }} R
 * @param {R[]} rows @param {Sort} sort @returns {R[]}
 */
export function sortRows(rows, sort) {
  const name = (/** @type {R} */ a, /** @type {R} */ b) => `${a.c.firstName} ${a.c.lastName}`.localeCompare(`${b.c.firstName} ${b.c.lastName}`, "fr", { sensitivity: "base" });
  const recent = (/** @type {R} */ a, /** @type {R} */ b) => (b.last || 0) - (a.last || 0);
  const list = rows.slice();
  if (sort === "prenom") return list.sort(name);
  if (sort === "activite") return list.sort((a, b) => recent(a, b) || name(a, b));
  if (sort === "echeance") return list.sort((a, b) => b.late - a.late || (a.due || "9999") .localeCompare(b.due || "9999") || name(a, b));
  return list.sort((a, b) => a.order - b.order || recent(a, b) || name(a, b));
}

/** Les filtres, comme ils s'affichent. @type {Record<Filter, string>} */
const FILTER_LABEL = { avoir: "À voir", tous: "Tous", retard: "Impayés", pause: "En pause", termines: "Terminés" };
/** @type {{ value: Sort, label: string }[]} */
const SORTS = [{ value: "priorite", label: "Ceux à voir d'abord" }, { value: "prenom", label: "Par prénom" }, { value: "activite", label: "Dernière activité d'abord" }, { value: "echeance", label: "Prochain paiement d'abord" }];
/** L'icône d'un sujet, la même que dans « Aujourd'hui ». @type {Record<string, string>} */
const ROW_ICON = { Question: "message-circle", "À relancer": "clock", "À noter": "calendar-check", "Sans programme": "clipboard-list", "En pause": "circle-pause", "Terminé": "flag", "Invitation envoyée": "hourglass" };
/** Le prix, comme on le dit : « 120 € par mois ». @param {Client["billing"]} b */
const priceSay = b => (!b ? "—" : b.price > 0 ? `${eur(b.price)} ${b.formula === "mensuel" ? "par mois" : b.formula === "forfait" ? "le forfait" : "la séance"}` : FORMULA_LABEL[b.formula] || "—");
/** La recherche arrive avec le huitième élève ; « Tous / À voir », avec le quatrième. */
const SEARCH_FROM = 8, FILTER_FROM = 4;

/** « Trier la liste ». @param {{ value: Sort, onPick: (s: Sort) => void, onClose: () => void }} props */
const SortSheet = ({ value, onPick, onClose }) => html`<${Sheet} open=${true} onClose=${onClose} title="Trier la liste" size="auto">
  <div class="list ca-scope" role="group" aria-label="Trier la liste">
    ${SORTS.map(o => html`<button type="button" key=${o.value} class="row" aria-pressed=${String(o.value === value)} onClick=${() => { haptic("tick"); onPick(o.value); onClose(); }}>
      <span class="grow">${o.label}</span>${o.value === value && html`<${Icon} name="check" class="ca-on" />`}</button>`)}
  </div>
<//>`;

/** @param {{ base: string }} props */
export function ClientsView({ base }) {
  const w = useWorld();
  const nav = useNav();
  const now = useClock(w);
  const k = minuteOf(now);
  const rootRef = useRef(/** @type {HTMLDivElement|null} */ (null));
  const wide = useWide(rootRef);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState(/** @type {Filter} */ ("tous"));
  const [sort, setSort] = useState(/** @type {Sort} */ ("priorite"));
  const [sheet, setSheet] = useState(/** @type {''|'ecrire'|'trier'} */ (""));
  const word = (w.coach && w.coach.word) || "élève";
  const words = wordPlural(word);

  const rows = useMemo(() => {
    /** @type {Map<string, Card[]>} */
    const see = new Map();
    /** Rang de l'élève dans la file (sa première carte) : la liste suit le même ordre. @type {Map<string, number>} */
    const order = new Map();
    queueOf(w, now).forEach((card, i) => {
      for (const id of new Set([card.clientId, ...(card.ref && Array.isArray(card.ref.clientIds) ? card.ref.clientIds : [])])) {
        if (!id) continue;
        const l = see.get(id);
        if (l) l.push(card); else see.set(id, [card]);
        if (!order.has(id)) order.set(id, i);
      }
    });
    return (w.clients || []).filter(Boolean).map(c => {
      const mine = see.get(c.id) || [], money = moneyOf(c, now), st = topicState(stateOf(w, c.id, now), mine);
      return { c, st, last: lastActivityAt(w, c, now), see: mine.length > 0, order: order.has(c.id) ? /** @type {number} */ (order.get(c.id)) : 1e6, late: money.late, due: money.due };
    });
  }, [w, k]);
  const agendas = useMemo(() => (wide ? new Map(rows.map(r => [r.c.id, agendaFor(w, r.c.id, now)])) : new Map()), [w, k, wide]);
  const goals = useMemo(() => new Map(rows.map(r => [r.c.id, weekGoal(w, r.c.id, now)])), [w, k]);

  const count = {
    avoir: rows.filter(r => r.see).length,
    retard: rows.filter(r => r.late > 0).length,
    pause: rows.filter(r => r.c.status === "en_pause").length,
    termines: rows.filter(r => r.c.status === "termine").length,
  };
  /** @typedef {(typeof rows)[number]} R */
  const inFilter = (/** @type {R} */ r) => (filter === "avoir" ? r.see : filter === "retard" ? r.late > 0 : filter === "pause" ? r.c.status === "en_pause" : filter === "termines" ? r.c.status === "termine" : r.c.status !== "termine");
  /** « retard », « impayé » : trouvent les élèves qui doivent de l'argent. */
  const owes = (/** @type {R} */ r) => r.late > 0 && matchesQuery(["retard", "paiement en retard", "impayé"], q);
  /** Le nom, l'objectif, une étiquette… ou le numéro de téléphone (« qui vient de m'appeler ? »). */
  const found = (/** @type {R} */ r) => matchesQuery(searchFields(r.c), q) || owes(r) || phoneMatches(phoneOf(r.c), q);
  const shown = sortRows(rows.filter(r => inFilter(r) && found(r)), sort);
  /** Rien dans ce filtre, mais la personne existe : on dit où (« Terminés »), au lieu de « aucun élève ». */
  const elsewhere = q.trim() && !shown.length ? rows.filter(found) : [];
  /** Une phrase par élève ; dans « Impayés », ou quand on cherche « retard », ce qui est dû. */
  const sayFor = (/** @type {R} */ r) => (r.late > 0 && (filter === "retard" || (q.trim() && owes(r))) ? `${eur(r.late / 100)} en retard` : rowSay(r.st, firstNameOf(w, r.c.id)));
  /** L'icône posée sur le visage : seulement quand il y a quelque chose à voir, ou pas encore de suivi. */
  const dotOf = (/** @type {R} */ r) => (r.st.label === "En séance" || (!r.see && r.st.tone === "ok") ? null : html`<i class=${`ca-kind-dot t-${r.see ? r.st.tone : "info"}`} aria-hidden="true"><${Icon} name=${ROW_ICON[r.st.label] || r.st.icon} /></i>`);
  const faceOf = (/** @type {R} */ r) => html`<span class="ca-face"><${Avatar} person=${r.c} presence=${r.st.label === "En séance" ? "live" : null} />${dotOf(r)}</span>`;
  const alarm = (/** @type {R} */ r) => r.see && r.st.tone === "danger";
  /** Sa semaine, en un anneau : une part par séance prévue. Rien quand rien n'est prévu, ou quand ses séances sont sur un autre téléphone. */
  const weekOf = (/** @type {R} */ r) => {
    const g = goals.get(r.c.id), of = g ? Math.max(g.of, g.done) : 0;
    if (!g || of < 1 || (r.c.status && r.c.status !== "actif") || farAway(w, r.c) || sessionsUnseen(w, r.c)) return null;
    return html`<${StepRing} done=${g.done} of=${of} size=${34} width=${4.5} tone="leaf" label=${`${g.done} sur ${of} cette semaine`}>${g.done >= of ? html`<${Icon} name="check" size=${15} stroke=${3} />` : html`<b class="ca-ring-n tnum">${g.done}</b>`}<//>`;
  };
  /** @param {string} id */
  const go = id => { haptic("tap"); nav.go(`${base}/eleve/${encodeURIComponent(id)}`); };
  /** @param {Filter} f */
  const pick = f => { haptic("tick"); setFilter(f); };
  const add = () => { haptic("tap"); nav.go(`${base}/inviter`); };

  const toSend = toSendOf(w), n = toSend.length;
  const filters = [{ value: /** @type {Filter} */ ("tous"), label: "Tous" }, { value: /** @type {Filter} */ ("avoir"), label: count.avoir ? `À voir (${count.avoir})` : "À voir" }];
  if (filter !== "tous" && filter !== "avoir") filters.push({ value: filter, label: FILTER_LABEL[filter] });
  const more = html`<${More} title=${cap(words)} label=${`Autres gestes pour tes ${words}`} kind="plain" items=${[
    rows.some(r => reachable(r.c)) && { icon: "send", label: "Écrire à plusieurs", sub: "Un même message, dans chaque conversation.", onClick: () => setSheet("ecrire") },
    n > 0 && { icon: "user-plus", label: n > 1 ? `Envoyer les ${n} liens` : `Envoyer le lien ${deNom(firstNameOf(w, toSend[0].id))}`, onClick: () => nav.go(n > 1 ? `${base}/inviter?envoyer=1` : `${base}/inviter?eleve=${encodeURIComponent(toSend[0].id)}`) },
    { icon: "clipboard-list", label: "Coller toute une liste", sub: "Tes élèves actuels, d'un coup.", onClick: () => nav.go(`${base}/inviter?liste=1`) },
    rows.length >= FILTER_FROM && { icon: "sliders-horizontal", label: "Trier la liste", sub: `${(SORTS.find(o => o.value === sort) || SORTS[0]).label}.`, onClick: () => setSheet("trier") },
    count.retard > 0 && filter !== "retard" && { icon: "euro", label: "Voir les impayés", sub: plural(count.retard, word, words), onClick: () => pick("retard") },
    count.pause > 0 && filter !== "pause" && { icon: "circle-pause", label: "Voir les suivis en pause", sub: plural(count.pause, word, words), onClick: () => pick("pause") },
    count.termines > 0 && filter !== "termines" && { icon: "flag", label: "Voir les suivis terminés", sub: plural(count.termines, word, words), onClick: () => pick("termines") },
  ]} />`;

  return html`<div class="scroll ca-scope ca-clients" ref=${rootRef}>
    <div class=${`page${wide ? " wide" : ""}`}>
      <${PageHead} title=${cap(words)} right=${rows.length > 0 && html`<${Button} kind="soft" icon="user-plus" onClick=${add} label=${`Ajouter un ${word}`}><span>Ajouter<span class="ca-long">${` un ${word}`}</span></span><//>${more}`} />
      ${rows.length >= FILTER_FROM && html`<div class="ca-tools">
        ${rows.length >= SEARCH_FROM && html`<${SearchInput} value=${q} onInput=${setQ} placeholder=${`Rechercher un ${word}`} label=${`Rechercher un ${word}`} />`}
        <${Segmented} label="Qui montrer" value=${filter} onChange=${pick} options=${filters} />
      </div>`}

      ${!shown.length ? html`<div class="card pad-l">
          ${elsewhere.length
            ? html`<${Empty} icon="search" title=${elsewhere.length > 1 ? `Pas dans « ${FILTER_LABEL[filter]} », mais ${elsewhere.length} ${words} ailleurs.`
                  : elsewhere[0].c.status === "termine" ? `${fullName(elsewhere[0].c)} : suivi terminé.` : `${fullName(elsewhere[0].c)} n'est pas dans « ${FILTER_LABEL[filter]} ».`}
                text=${elsewhere.length > 1 ? elsewhere.slice(0, 3).map(r => `${fullName(r.c)}${r.c.status === "termine" ? " (suivi terminé)" : ""}`).join(", ") + (elsewhere.length > 3 ? "…" : "") : ""}
                action=${html`<${Button} kind="secondary" onClick=${() => pick(elsewhere.every(r => r.c.status === "termine") ? "termines" : "tous")}>${elsewhere.length > 1 ? "Les voir" : "Voir sa ligne"}<//>`} />`
            : q.trim()
            ? html`<${Empty} icon="search" title=${`Personne ne correspond à « ${q.trim()} ».`} text="Essaie un prénom, un objectif ou un numéro."
                action=${html`<${Button} kind="secondary" onClick=${() => setQ("")}>Effacer<//>`} />`
            : filter === "avoir" ? html`<${Empty} icon="circle-check" title="Personne à voir pour l'instant." />`
            : filter === "retard" ? html`<${Empty} icon="circle-check" title="Aucun paiement en retard." />`
            : filter === "pause" ? html`<${Empty} icon="circle-pause" title="Aucun suivi en pause." />`
            : filter === "termines" ? html`<${Empty} icon="flag" title="Aucun suivi terminé." />`
            : rows.length ? html`<${Empty} icon="flag" title="Tous tes suivis sont terminés." action=${html`<${Button} kind="secondary" onClick=${() => pick("termines")}>Les voir<//>`} />`
            : html`<${Empty} icon="users" title=${`Pas encore ${deNom(word)}`} text="Un prénom suffit pour commencer."
                action=${html`<div class="stack ca-first"><${Button} kind="primary" size="l" icon="user-plus" onClick=${add}>${`Ajouter un ${word}`}<//>
                  <button type="button" class="ca-link" onClick=${() => { haptic("tap"); nav.go(`${base}/inviter?liste=1`); }}>Coller toute une liste</button></div>`} />`}
        </div>`
      : wide ? html`<div class="card ca-table-wrap">
          <table class="ca-table">
            <thead><tr><th scope="col">${cap(word)}</th><th scope="col">Cette semaine</th><th scope="col">Dernière saisie</th><th scope="col">Formule</th></tr></thead>
            <tbody>
              ${shown.map(r => html`<tr key=${r.c.id} onClick=${() => go(r.c.id)}>
                <td><button type="button" class="ca-cell-name" onClick=${(/** @type {Event} */ e) => { e.stopPropagation(); go(r.c.id); }}>
                  ${faceOf(r)}<span class="stack" style="--gap:1px;min-width:0"><span class="strong clamp1">${fullName(r.c)}</span><span class=${`small sub ${alarm(r) ? "ca-alert clamp2" : "clamp1"}`}>${sayFor(r)}</span></span>
                </button></td>
                <td>${farAway(w, r.c) ? html`<span class="small muted">Sur son téléphone</span>` : html`<${MiniWeek} ag=${agendas.get(r.c.id) || null} goal=${sessionsUnseen(w, r.c) ? { text: "en partie sur son téléphone" } : goals.get(r.c.id) || null} known=${(/** @type {string} */ d) => absenceKnown(w, r.c.id, d)} />`}</td>
                <td class="tnum small">${r.last ? fmtAgo(r.last, now) : html`<span class="muted">${studentAway(w, r.c) ? "Sur son téléphone" : "Jamais"}</span>`}</td>
                <td class="small">${priceSay(r.c.billing)}${r.late > 0 && html`<span class="ca-late">${eur(r.late / 100)} en retard</span>`}</td>
              </tr>`)}
            </tbody>
          </table>
        </div>`
      : html`<ul class="list ca-clist" aria-label=${cap(words)}>
          ${shown.map(r => html`<li key=${r.c.id}><button type="button" class="row ca-crow" onClick=${() => go(r.c.id)}>
            ${faceOf(r)}<span class="grow stack" style="--gap:1px"><span class="title clamp1">${fullName(r.c)}</span> <span class=${`subline ${alarm(r) ? "ca-alert clamp2" : "clamp1"}`}>${sayFor(r)}</span></span>
            ${weekOf(r)}<${Icon} name="chevron-right" class="chev" />
          </button></li>`)}
        </ul>`}
      ${shown.length > 0 && !q.trim() && filter === "tous" && rows.length >= FILTER_FROM && html`<p class="small muted ca-foot-note">${followLine(w, word)}</p>`}
    </div>
    ${sheet === "ecrire" && html`<${BroadcastSheet} w=${w} listed=${shown.map(r => r.c)} word=${word} words=${words} onClose=${() => setSheet("")} />`}
    ${sheet === "trier" && html`<${SortSheet} value=${sort} onPick=${setSort} onClose=${() => setSheet("")} />`}
  </div>`;
}
