// @ts-check
/* Élèves : recherche sans accents, filtres (à voir, tous, en pause, terminés). Téléphone : liste ; grand écran :
   vrai tableau (niveau, semaine, dernière saisie, formule, statut) à en-têtes collants. Un sujet ouvert dans la file
   prime sur « Tout roule ». « Message à plusieurs » : un même message à tous, à la liste affichée ou aux élèves
   cochés (un message par fil, annulable). */
import { html, useState, useMemo, useRef } from "../../lib/html.js";
import { deNom } from "../../lib/elision.js";
import { store, useWorld } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { fmtAgo, dayShort, weekday } from "../../lib/dates.js";
import { phoneMatches, phoneOf } from "../../lib/phone.js";
import { cap, eur, plural } from "../../lib/format.js";
import { lastActivityAt, agendaFor, doneOf, broadcast, todayOf, awaitingInvite, daysOf, weekGoal, absenceKnown, nextAskedDue, studentAway, sessionsUnseen } from "../../engine/index.js";
import { farAway, groupWords } from "./away.js";
import { PageHead, Avatar, Status, SearchInput, Chips, Chip, Empty, Button, IconButton, Segmented, TextArea, Check, Notice, Select } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { useToast } from "../../ui/screen.js";
import { Icon } from "../../ui/icons.js";
import { useClock, queueOf, stateOf, minuteOf, useWide, fullName, firstNameOf } from "./queue-data.js";
import { matchesQuery, searchFields, LEVEL_LABEL, FORMULA_LABEL, withoutLabel, wordPlural, topicState, cardSubjects, endDot } from "./queue-logic.js";
import { paymentsOf, isLate, cents } from "./activity-data.js";
import { loadDraft, saveDraft, clearDraft, GROUP_KEY } from "./queue-drafts.js";
import { ToSendBar } from "./invite-bar.js";

/** Espace insécable : « Complet · il y a 2 h » ne se coupe qu'après un point médian (NC-10). */
const NB = "\u00a0";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Card} Card */
/** @typedef {'avoir'|'tous'|'retard'|'pause'|'termines'} Filter */
/** @typedef {'priorite'|'prenom'|'activite'|'echeance'} Sort */
/** @typedef {'tous'|'liste'|'choix'} Audience */

/** Un suivi reçoit les messages groupés : actif (ni en pause, ni terminé). @param {Client} c */
const reachable = c => !c.status || c.status === "actif";

/**
 * En-tête de la liste : « 17 élèves suivis · 1 en pause · 1 invitation en attente ». Un suivi en pause, ou une invitation
 * que personne n'a encore ouverte (`awaitingInvite`, la règle de l'arrivée), ne compte pas comme suivi ; chacun est dit à
 * part. Les suivis terminés n'y figurent pas (filtre « Terminés »). Espaces insécables : sur un écran étroit, la ligne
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
 * Feuille « Message à plusieurs » : à qui (tous, la liste affichée, ou cocher), le texte, « Envoyer à 12 élèves ».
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
      toast("Brouillon gardé : tu le retrouveras en rouvrant « Message à plusieurs ».", { icon: "file-text", action: { label: "Effacer", onClick: () => clearDraft(w, GROUP_KEY) } });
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
  return html`<${Sheet} open=${true} onClose=${close} title="Message à plusieurs" footer=${footer}>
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
        ${who === "liste" && html`<p class="xs muted clamp2">${endDot(`${shownActive.slice(0, 6).map(c => firstNameOf(w, c.id)).join(", ")}${shownActive.length > 6 ? ` et ${shownActive.length - 6} autres` : ""}`)}</p>`}
      </div>
      <div class="stack" style="--gap:6px">
        ${restored && kept && html`<div class="between ca-draft-line" role="status"><span class="hstack xs"><${Icon} name="file-text" />Brouillon gardé · ${fmtAgo(kept.at, Date.now())}</span>
          <button type="button" class="ca-link" onClick=${forget}>Effacer</button></div>`}
        <${TextArea} value=${text} onInput=${type} rows=${5} maxLength=${2000} label="Ton message"
          placeholder="Ex. : planning des fêtes. Pas de séance le 25 décembre, reprise le 27. Bonnes fêtes !" onSubmit=${send} />
        <div class="between xs muted"><span>Il part dans chaque fil ; les réponses arrivent une par une.</span><span class="tnum">${left < 200 ? `${Math.max(0, left)} caractères restants` : ""}</span></div>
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
 * Paiements d'un élève : centimes en retard (même règle que la file et Activité) et prochaine échéance à payer.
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
  // Mensuel : la prochaine échéance vraiment demandée (ni payée d'avance, ni suspendue), la même qu'Activité.
  const next = c.billing && c.billing.formula === "mensuel" ? nextAskedDue(c) : c.billing && c.billing.nextDue;
  return { late, due: due || next || "" };
}

/**
 * Ordre de la liste. « priorite » : celui de la file À traiter (sécurité d'abord, puis questions, bilans…), puis les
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

/** Les filtres, comme sur leurs puces. @type {Record<Filter, string>} */
const FILTER_LABEL = { avoir: "À voir", tous: "Tous", retard: "Impayés", pause: "En pause", termines: "Terminés" };

/** @param {{ base: string }} props */
export function ClientsView({ base }) {
  const w = useWorld();
  const nav = useNav();
  const now = useClock(w);
  const k = minuteOf(now);
  const rootRef = useRef(/** @type {HTMLDivElement|null} */ (null));
  const wide = useWide(rootRef);
  // Le tableau et ses six colonnes, seulement quand le nom y tient : sur une tablette, la liste (la colonne de gauche prend 248 px).
  const table = useWide(rootRef, 1120);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState(/** @type {Filter} */ ("tous"));
  const [sort, setSort] = useState(/** @type {Sort} */ ("priorite"));
  const [bcOpen, setBcOpen] = useState(false);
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
      const mine = see.get(c.id) || [];
      const money = moneyOf(c, now);
      // Chaque bilan est un sujet, comme dans la file et le badge « À traiter » (lot coach-queue, CR-06).
      return { c, st: topicState(stateOf(w, c.id, now), mine), last: lastActivityAt(w, c, now), see: mine.length > 0, topics: mine.reduce((n, x) => n + cardSubjects(x, c.id), 0),
        order: order.has(c.id) ? /** @type {number} */ (order.get(c.id)) : 1e6, late: money.late, due: money.due };
    });
  }, [w, k]);
  const agendas = useMemo(() => (wide ? new Map(rows.map(r => [r.c.id, agendaFor(w, r.c.id, now)])) : new Map()), [w, k, wide]);
  const goals = useMemo(() => (wide ? new Map(rows.map(r => [r.c.id, weekGoal(w, r.c.id, now)])) : new Map()), [w, k, wide]);

  const count = {
    avoir: rows.filter(r => r.see).length,
    tous: rows.filter(r => r.c.status !== "termine").length,
    retard: rows.filter(r => r.late > 0).length,
    pause: rows.filter(r => r.c.status === "en_pause").length,
    termines: rows.filter(r => r.c.status === "termine").length,
  };
  // Invitation pas encore ouverte : pas encore suivi (dite à part, comme dans Activité).
  /** @param {{c: Client, see: boolean, late: number}} r */
  const inFilter = r => (filter === "avoir" ? r.see : filter === "retard" ? r.late > 0 : filter === "pause" ? r.c.status === "en_pause" : filter === "termines" ? r.c.status === "termine" : r.c.status !== "termine");
  /** « retard », « impayé » : trouvent les élèves qui doivent de l'argent. @param {{late: number}} r */
  const extra = r => (r.late > 0 ? ["retard", "paiement en retard", "impayé"] : []);
  /** Le nom, l'objectif, une étiquette… ou le numéro de téléphone (« qui vient de m'appeler ? »). @param {{ c: Client, late: number }} r */
  const found = r => matchesQuery(searchFields(r.c, extra(r)), q) || phoneMatches(phoneOf(r.c), q);
  const shown = sortRows(rows.filter(r => inFilter(r) && found(r)), sort);
  /** Rien dans ce filtre, mais la personne existe : on dit où (« Terminés »), au lieu de « aucun élève ». */
  const elsewhere = q.trim() && !shown.length ? rows.filter(found) : [];
  /** Pastille « 150 € en retard » (rouge). @param {number} late centimes */
  const latePill = late => (late > 0 ? html`<span class="ca-latepill"><${Icon} name="euro" />${eur(late / 100)} en retard</span>` : null);
  /** @param {string} id */
  const go = id => { haptic("tap"); nav.go(`${base}/eleve/${encodeURIComponent(id)}`); };
  /** @param {Filter} f */
  const pick = f => { haptic("tick"); setFilter(f); };

  return html`<div class="scroll ca-scope ca-clients" ref=${rootRef}>
    <div class=${`page${wide ? " wide" : ""}`}>
      <${PageHead} eyebrow=${followLine(w, word)} title=${cap(words)}
        right=${html`<div class="hstack ca-head-acts">
          ${rows.some(r => reachable(r.c)) && (wide
            ? html`<${Button} kind="secondary" icon="send" onClick=${() => { haptic("tap"); setBcOpen(true); }}>Message à plusieurs<//>`
            : html`<${IconButton} icon="send" kind="filled" label="Message à plusieurs" onClick=${() => { haptic("tap"); setBcOpen(true); }} />`)}
          <${Button} kind="soft" icon="user-plus" onClick=${() => { haptic("tap"); nav.go(`${base}/inviter`); }} label=${`Inviter un ${word}`}>Inviter<//>
        </div>`} />
      <${ToSendBar} w=${w} base=${base} />
      <div class="ca-tools">
        <${SearchInput} value=${q} onInput=${setQ} placeholder=${table ? "Nom, objectif…" : "Prénom, objectif, retard…"} label=${`Rechercher un ${word}`} />
        <${Chips} label="Filtrer la liste">
          <${Chip} pressed=${filter === "avoir"} count=${`· ${count.avoir} ${count.avoir > 1 ? words : word}`} onClick=${() => pick("avoir")}>À voir<//>
          <${Chip} pressed=${filter === "tous"} count=${count.tous} onClick=${() => pick("tous")}>Tous<//>
          ${(count.retard > 0 || filter === "retard") && html`<${Chip} pressed=${filter === "retard"} count=${count.retard} onClick=${() => pick("retard")}>Impayés<//>`}
          ${(count.pause > 0 || filter === "pause") && html`<${Chip} pressed=${filter === "pause"} count=${count.pause} onClick=${() => pick("pause")}>En pause<//>`}
          ${count.termines > 0 && html`<${Chip} pressed=${filter === "termines"} count=${count.termines} onClick=${() => pick("termines")}>Terminés<//>`}
        <//>
        <label class="ca-sort"><span class="xs muted">Trier :</span>
          <${Select} label="Trier la liste" value=${sort} onChange=${(/** @type {Sort} */ v) => { haptic("tick"); setSort(v); }}
            options=${[{ value: "priorite", label: "Priorité (comme À traiter)" }, { value: "prenom", label: "Prénom" }, { value: "activite", label: "Dernière activité" }, { value: "echeance", label: "Échéance de paiement" }]} />
        </label>
      </div>

      ${!shown.length ? html`<div class="card pad-l">
          ${elsewhere.length
            ? html`<${Empty} icon="search" title=${elsewhere.length > 1 ? `Pas dans « ${FILTER_LABEL[filter]} », mais ${elsewhere.length} ${words} ailleurs.`
                  : elsewhere[0].c.status === "termine" ? `${fullName(elsewhere[0].c)} : suivi terminé.` : `${fullName(elsewhere[0].c)} n'est pas dans « ${FILTER_LABEL[filter]} ».`}
                text=${elsewhere.length > 1 ? elsewhere.slice(0, 3).map(r => `${fullName(r.c)}${r.c.status === "termine" ? " (suivi terminé)" : ""}`).join(", ") + (elsewhere.length > 3 ? "…" : "") : ""}
                action=${html`<${Button} kind="secondary" onClick=${() => pick(elsewhere.every(r => r.c.status === "termine") ? "termines" : "tous")}>${elsewhere.length > 1 ? "Les voir" : "Voir sa ligne"}<//>`} />`
            : q.trim()
            ? html`<${Empty} icon="search" title=${`Aucun ${word} ne correspond à « ${q.trim()} ».`} text="Vérifie l'orthographe, ou cherche un objectif, une étiquette, un numéro."
                action=${html`<${Button} kind="secondary" onClick=${() => setQ("")}>Effacer<//>`} />`
            : filter === "avoir" ? html`<${Empty} icon="circle-check" title="Personne à voir pour l'instant." text="Tout roule : l'app te préviendra." />`
            : filter === "pause" ? html`<${Empty} icon="moon" title="Aucun suivi en pause." />`
            : filter === "retard" ? html`<${Empty} icon="circle-check" title="Aucun paiement en retard." text="Tout est à jour." />`
            : filter === "termines" ? html`<${Empty} icon="flag" title="Aucun suivi terminé." />`
            : html`<${Empty} icon="users" title=${`Pas encore ${deNom(words)}`} text=${`Invite ton premier ${word} : un lien, et son programme est dans son téléphone. Tu en suis déjà plusieurs ? Colle ta liste.`}
                action=${html`<div class="hstack cc-first-acts"><${Button} kind="primary" icon="user-plus" onClick=${() => nav.go(`${base}/inviter`)}>Inviter<//>
                  <${Button} kind="secondary" icon="clipboard-list" onClick=${() => nav.go(`${base}/inviter?liste=1`)}>Coller ma liste<//></div>`} />`}
        </div>`
      : table ? html`<div class="card ca-table-wrap">
          <table class="ca-table">
            <thead><tr>
              <th scope="col">${cap(word)}</th><th scope="col">Suivi dans l'app</th><th scope="col">Cette semaine</th>
              <th scope="col">Dernière saisie</th><th scope="col">Formule</th><th scope="col">Statut</th>
            </tr></thead>
            <tbody>
              ${shown.map(({ c, st, last, see, topics, late }) => html`<tr key=${c.id} class=${see ? "see" : ""} onClick=${() => go(c.id)}>
                <td><button type="button" class="ca-cell-name" onClick=${(/** @type {Event} */ e) => { e.stopPropagation(); go(c.id); }}>
                  <${Avatar} person=${c} size="s" presence=${st.label === "En séance" ? "live" : null} />
                  <span class="stack" style="--gap:1px;min-width:0"><span class="strong clamp1">${fullName(c)}</span><span class="xs sub clamp2">${withoutLabel(st.sentence, st.label)}</span></span>
                </button></td>
                <td><span class="ca-pill">${LEVEL_LABEL[c.level] || "Essentiel"}</span></td>
                <td>${farAway(w, c) ? html`<span class="xs muted">Sur son téléphone</span>` : html`<${MiniWeek} ag=${agendas.get(c.id) || null} goal=${sessionsUnseen(w, c) ? { text: "en partie sur son téléphone" } : goals.get(c.id) || null} known=${(/** @type {string} */ d) => absenceKnown(w, c.id, d)} />`}</td>
                <td class="tnum small">${last ? fmtAgo(last, now) : html`<span class="muted">${studentAway(w, c) ? "Sur son téléphone" : "Jamais"}</span>`}</td>
                <td class="small"><span class="stack" style="--gap:4px;align-items:flex-start"><span class="clamp1">${c.billing ? `${FORMULA_LABEL[c.billing.formula] || "—"}${c.billing.price > 0 ? ` · ${eur(c.billing.price)}` : ""}` : "—"}</span>
                  ${latePill(late)}</span></td>
                <td><span class="stack" style="--gap:4px;align-items:flex-start"><${Status} tone=${st.tone} icon=${st.icon} label=${st.label} />
                  ${topics > 0 && html`<span class="xs ca-see-n">${topics} ${topics > 1 ? "sujets" : "sujet"} à voir</span>`}</span></td>
              </tr>`)}
            </tbody>
          </table>
        </div>`
      : html`<ul class="list ca-clist" aria-label=${cap(words)}>
          ${shown.map(({ c, st, last, topics, late }) => html`<li key=${c.id}>
            <button type="button" class="row ca-crow" onClick=${() => go(c.id)}>
              <${Avatar} person=${c} presence=${st.label === "En séance" ? "live" : null} />
              <span class="grow stack" style="--gap:3px">
                <span class="ca-crow-top"><span class="title wrap-any">${fullName(c)}</span><${Status} tone=${st.tone} icon=${st.icon} label=${st.label} /></span>
                <span class="subline clamp2">${withoutLabel(st.sentence, st.label)}</span>
                ${latePill(late)}
                <span class="xs muted ca-crow-meta">${topics > 0 && html`<span class="ca-see-n ca-nw">${topics} ${topics > 1 ? "sujets" : "sujet"} à voir</span>${NB}· `}<span class="ca-lvl ca-nw">${LEVEL_LABEL[c.level] || "Essentiel"}</span>${NB}· <span class="ca-nw">${last ? fmtAgo(last, now) : studentAway(w, c) ? "saisies sur son téléphone" : "aucune saisie"}</span></span>
              </span>
              <${Icon} name="chevron-right" class="chev" />
            </button>
          </li>`)}
        </ul>`}
      ${shown.length > 0 && html`<p class="xs muted ca-foot-note">${shown.length} ${shown.length > 1 ? words : word} · mis à jour à l'instant</p>`}
    </div>
    ${bcOpen && html`<${BroadcastSheet} w=${w} listed=${shown.map(r => r.c)} word=${word} words=${words} onClose=${() => setBcOpen(false)} />`}
  </div>`;
}

