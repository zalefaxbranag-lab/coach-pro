// @ts-check
/* Fiche élève : tout ce que le coach doit savoir d'un coup d'œil (état, aujourd'hui en direct, semaine, tendances,
   programme, fil, santé, activité, notes). Téléphone : quatre onglets collants (Aujourd'hui, Programme, Fil, Dossier) ;
   grand écran : deux colonnes avec toutes les sections. */
import { html, useState, useEffect, useLayoutEffect, useMemo, useRef } from "../../lib/html.js";
import { store, useWorld } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { scrollInto, showFromTabs } from "../../lib/scroll.js";
import { fmtAgo, fmtLong, isKey, dayKey, addDays } from "../../lib/dates.js";
import { cap } from "../../lib/format.js";
import { tonMot, motOf } from "../../lib/elision.js";
import { isFictional, phoneOf, showPhone, telHref } from "../../lib/phone.js";
import { clientOf, coachViewed, markSeen, setClientStatus, sessionInProgress, coachCycleView, programFor, daysOf, todayOf, programProgress, withCoachSince, studentAway, unnotedOpen, inviteToSend, habitsOf } from "../../engine/index.js";
import { farAway, willRead } from "./away.js";
import { TopBar, IconButton, Avatar, Badge, Status, Notice, Button, Empty, Tabs, LinkButton } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { CallIcon } from "../shared/call.js";
import { linksTo } from "../shared/outside-links.js";
import { useClock, stateOf, useWide, fullName, longName } from "./queue-data.js";
import { LEVEL_LABEL, FORMAT_LABEL, monthYear, withoutLabel, detailWithout, FICHE_TABS, ficheTab, progressText, withProgress, extraTags, keepUnits, deNom, queNom, openQuestion } from "./queue-logic.js";
import { TodaySection, WeekSection, LogSessionSheet, lastUnnoted } from "./client-today.js";
import { TrendsSection } from "./client-trends.js";
import { ProgramSection } from "./client-program.js";
import { ThreadSection } from "./client-thread.js";
import { HealthSection } from "./client-health.js";
import { ActivitySection, NotesSection, NutritionSection } from "./client-admin.js";
import { HabitsSection } from "./client-habits.js";
import { hasDraft, replyKey } from "./queue-drafts.js";
import { PauseSheet, EndSheet, exportDossier, TAP_GUARD_MS } from "./client-status.js";
import { resumeAskText } from "./money-words.js";
import { EditSheet } from "./client-edit.js";
import { SessionSheet } from "./client-sessions.js";
import { StartFollowButton } from "./invite-share.js";
import { sentWords } from "./invite-data.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */

/**
 * Encadré d'un suivi en pause (la phrase du haut dit déjà jusqu'à quand) : ce que la pause change, ce que l'élève en
 * voit, et la reprise, qui reste un geste du coach (NC-07).
 * @param {Client} client @param {string} first @param {string} today @param {boolean} [away] son app est sur un autre téléphone
 */
export function pauseNotice(client, first, today, away = false) {
  const until = isKey(client.pausedUntil) ? /** @type {string} */ (client.pausedUntil) : "";
  const next = !until ? "Tu reprends quand tu veux." : until > today ? "Le jour prévu, une carte « À traiter » te propose de reprendre." : "Une carte « À traiter » te propose de reprendre.";
  return `Rien ne compte comme manqué et l'app ne relance pas pendant la pause.${away ? "" : ` ${first} voit la pause${until ? " et la date de reprise" : ""} dans son app.`} ${next}`;
}

/** Toutes les sections (grand écran : deux colonnes ; téléphone : rangées dans les quatre onglets). @type {Record<string, string>} */
const SECTIONS = {
  aujourdhui: "Aujourd'hui", semaine: "Semaine", tendances: "Tendances", programme: "Programme",
  fil: "Fil", sante: "Santé", nutrition: "Nutrition", habitudes: "Habitudes", activite: "Activité et paiements", notes: "Notes privées",
};
const LEFT = ["aujourdhui", "semaine", "tendances", "programme"];
const RIGHT = ["fil", "sante", "nutrition", "habitudes", "activite", "notes"];
/** Onglet du téléphone → ses sections, dans l'ordre. @type {Record<string, string[]>} */
const IN_TAB = { aujourdhui: ["aujourdhui", "semaine"], programme: ["programme", "tendances"], fil: ["fil"], dossier: ["sante", "nutrition", "habitudes", "activite", "notes"] };

/** Périmètres partagés, pour « vu par ton coach ». @param {Client} c */
function sharedScopes(c) {
  const k = c.consent || /** @type {any} */ ({});
  const out = ["seances"];
  if (k.forme !== false) out.push("forme");
  if (k.corps !== false) out.push("corps");
  if (k.nutrition !== false) out.push("nutrition");
  if (k.photos === true) out.push("photos");
  if (k.cycle === "phase") out.push("cycle");
  return out;
}

/** Ce que l'élève ne partage pas, en une phrase. @param {Client} c */
function notSharedText(c) {
  const k = c.consent || /** @type {any} */ ({});
  const parts = [];
  if (k.corps === false) parts.push("son poids", "ses mensurations");
  if (k.forme === false) parts.push("sa forme du jour");
  if (k.nutrition === false && c.level !== "essentiel") parts.push("ses repas");
  if (k.nutrition === false && habitsOf(c).length) parts.push("ses habitudes");
  if (!parts.length) return "";
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} et ${parts[parts.length - 1]}` : parts[0];
  return `${c.firstName || "Cet élève"} ne partage pas ${list}.`;
}

/** @param {{ base: string }} props */
export function ClientView({ base }) {
  const w = useWorld();
  const nav = useNav();
  const now = useClock(w);
  const segs = nav.path.split("/").filter(Boolean);
  let id = "";
  try { id = decodeURIComponent(segs[segs.length - 1] || ""); } catch { id = ""; }
  const client = clientOf(w, id);
  if (!client) {
    return html`<div class="scroll ca-scope">
      <${TopBar} title=${cap(motOf(w))} fallback=${`${base}/eleves`} />
      <div class="page"><${Empty} icon="users" title=${`${cap(motOf(w))} introuvable`} text="Cette fiche n'existe plus ou a été retirée de cet espace."
        action=${html`<${Button} kind="primary" onClick=${() => nav.go(`${base}/eleves`, { replace: true })}>Voir la liste<//>`} /></div>
    </div>`;
  }
  return html`<${Fiche} w=${w} client=${client} now=${now} base=${base} />`;
}

/** @param {{ w: World, client: Client, now: number, base: string }} props */
function Fiche({ w, client, now, base }) {
  const nav = useNav();
  const toast = useToast();
  const rootRef = useRef(/** @type {HTMLDivElement|null} */ (null));
  const wide = useWide(rootRef);
  const start = ficheTab(nav.params.tab);
  const [tab, setTab] = useState(start.tab);
  const [picked, setPicked] = useState(0); // un onglet vient d'être touché
  const [menu, setMenu] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  // Séance à noter ouverte depuis la feuille de pause ou de fin du suivi, qui reste dessous (RC-08).
  const [logFirst, setLogFirst] = useState("");
  // « Modifier la fiche », et une séance ouverte depuis la fiche (C17).
  const [editOpen, setEditOpen] = useState(false);
  const [seen, setSeen] = useState(/** @type {{ date: string, logId: string }|null} */ (null));
  // « Séance faite avec moi » ouverte sur un jour précis : une séance que l'élève a commencée, ou que l'argent attend (V5C-01, V5C-05).
  const [logOn, setLogOn] = useState("");
  // Pause (jour de reprise) et fin du suivi (confirmation, dernier message) : une feuille avant d'agir.
  const [statusSheet, setStatusSheet] = useState(/** @type {''|'pause'|'fin'} */ (""));
  // Juste après « Reprendre le suivi » (menu ou encadré, qui disparaissent) : un second toucher involontaire est absorbé.
  const [guard, setGuard] = useState(0);
  useEffect(() => { if (!guard) return undefined; const id = setTimeout(() => setGuard(0), TAP_GUARD_MS); return () => clearTimeout(id); }, [guard]);
  const [focusKey, setFocusKey] = useState(start.tab === "fil" ? 1 : 0);
  // Grand titre façon iOS : le nom ne passe dans la barre du haut qu'une fois le grand nom sorti de l'écran.
  const nameRef = useRef(/** @type {HTMLDivElement|null} */ (null));
  const [barName, setBarName] = useState(false);
  useEffect(() => {
    const root = rootRef.current, el = nameRef.current;
    if (!root || !el || typeof IntersectionObserver !== "function") { setBarName(true); return; }
    const io = new IntersectionObserver(([e]) => setBarName(!e.isIntersecting), { root, rootMargin: "-60px 0px 0px 0px", threshold: 0 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  // Lien direct vers une section rangée dans un onglet (« ?tab=sante ») : on la montre.
  useEffect(() => {
    if (!start.section) return undefined;
    const t = setTimeout(() => {
      scrollInto(rootRef.current && rootRef.current.querySelector(`#ca-sec-${start.section}`), "start");
    }, 120);
    return () => clearTimeout(t);
  }, []);
  const id = client.id;
  const first = client.firstName || "Ton élève";
  /** Son app est sur un autre téléphone (V1) : rien ne passe d'une app à l'autre, la fiche le dit. */
  const away = studentAway(w, client), far = farAway(w, client);
  const name = fullName(client);
  const state = stateOf(w, id, now);
  const live = !!sessionInProgress(w, id, now);
  const cycle = coachCycleView(w, id, now);
  const notShared = away ? "" : notSharedText(client); // app sur un autre téléphone : ses choix de partage n'arrivent pas ici
  const paused = client.status === "en_pause" || client.status === "termine";
  // Invité qui n'a pas encore ouvert son lien (K11 : statut du moteur, sinon invitation sans arrivée ni saisie).
  const toSend = client.status !== "termine" && inviteToSend(client, daysOf(w, id));
  const waiting = client.status !== "termine" && (toSend || state.label === "Invitation envoyée"
    || (!!client.invite && !Number.isFinite(client.invite.joinedAt) && !Object.keys(daysOf(w, id) || {}).length));
  const pendingQ = useMemo(() => openQuestion(w, id, now), [w, id, Math.floor(now / 60000)]);
  const unseen = useMemo(() => (w.messages || []).filter(m => m && m.clientId === id && m.from === "eleve" && !m.seenAt && m.at <= now).length, [w.messages, id, now]);

  // Ouverture : « vu par ton coach » (une fois) et messages lus.
  useEffect(() => {
    const t = Date.now();
    store.update(`Fiche ${deNom(first)} ouverte`, x => coachViewed(x, { clientId: id, scopes: sharedScopes(client) }, t), { undoable: false });
  }, [id]);
  useEffect(() => {
    // « Vu » chez l'élève seulement quand ses messages sont vraiment à l'écran : le fil (onglet Fil, ou grand écran où
    // le fil est affiché). Ouvrir la fiche sur un autre onglet ne marque rien.
    if (!unseen || !(wide || tab === "fil")) return;
    const t = Date.now();
    store.update(`Messages ${deNom(first)} lus`, x => markSeen(x, { clientId: id, by: "coach" }, t), { undoable: false });
  }, [unseen, tab, wide]);

  /** @param {string} t */
  const select = t => { setTab(t); setPicked(x => x + 1); haptic("tick"); };
  const tabsRef = useRef(/** @type {HTMLDivElement|null} */ (null)), colsRef = useRef(/** @type {HTMLDivElement|null} */ (null));
  // Le fil va de lui-même au dernier message.
  useLayoutEffect(() => { if (picked && tab !== "fil") showFromTabs(tabsRef.current, colsRef.current); }, [picked]);
  const write = () => { haptic("tap"); setTab("fil"); setFocusKey(x => x + 1); };
  const invite = () => { setMenu(false); haptic("tap"); nav.go(`${base}/inviter?eleve=${encodeURIComponent(id)}`); };

  /** @param {'actif'|'en_pause'|'termine'} s */
  const setStatus = s => {
    setMenu(false);
    const label = s === "actif" ? `Reprise du suivi ${deNom(first)}` : s === "termine" ? `Fin du suivi ${deNom(first)}` : `Pause du suivi ${deNom(first)}`;
    const t = Date.now();
    const token = store.update(label, x => setClientStatus(x, { clientId: id, status: s }, t));
    if (!token) return;
    setGuard(Date.now());
    haptic("success");
    // Reprise : un mot s'ajoute au fil (moteur, `setClientStatus`), avec la prochaine séance s'il y en a une ; juste
    // après la pause, le mot de la pause est retiré à la place. Le message dit ce qui s'est vraiment passé.
    const thread = store.has() ? (store.get().messages || []).filter(m => m && m.clientId === id) : [];
    const last = thread[thread.length - 1];
    const added = !!last && last.from === "app" && last.kind === "evenement" && !last.pause && last.at === t;
    const back = away ? "" : !added ? "le mot de la pause, posé juste avant, est retiré de votre fil"
      : programFor(store.get(), id) ? `${first} le voit dans votre fil, avec sa prochaine séance` : `${first} le voit dans votre fil`;
    const msg = s === "actif" ? away ? `Suivi ${deNom(first)} repris. ${willRead(store.get(), client, "", first)}` : `Suivi ${deNom(first)} repris : ${back}.` : s === "termine" ? `Suivi ${deNom(first)} terminé : son historique reste consultable.` : `Suivi ${deNom(first)} en pause : rien de prévu, aucune relance.`;
    // L'échéance du jour est demandée dès la reprise : dit ici (VC-10).
    const asked = s === "actif" ? resumeAskText(client, clientOf(token, id), todayOf(client, t)) : "";
    toast(asked ? `${msg} ${asked}` : msg, { tone: "ok", undo: () => store.revert(token) });
  };
  /** @param {'pause'|'fin'} s */
  const askStatus = s => { setMenu(false); haptic("tap"); setStatusSheet(s); };
  const dossier = async () => {
    setMenu(false);
    const name = await exportDossier(w, client);
    if (name) { haptic("success"); toast(`Dossier prêt : ${name}.`, { tone: "ok", icon: "download" }); }
  };
  // « Séance faite avec moi » : en présentiel ou hybride ; dans le menu, deux semaines encore après un passage à distance
  // (une séance oubliée d'avant le changement se note toujours pour son jour) ; en haut aussi, tant que la fiche la dit pas notée.
  // En pause ou terminé : tant qu'une séance d'avant attend d'être notée (RC-08).
  const left = paused ? unnotedOpen(w, client, now) : [];
  const logOk = !!programFor(w, id) && !paused && !waiting, canLog = logOk && (client.format === "presentiel" || client.format === "hybride");
  const canLogLate = logOk && withCoachSince(client, addDays(todayOf(client, now), -14)), lateDay = !canLog && canLogLate ? lastUnnoted(w, client, now) : "";
  const logTop = canLog || left.length > 0 || (!!lateDay && (state.label === "Absence" || state.label === "À noter")), logDay = left.length ? left[left.length - 1].date : lateDay;
  const openLog = () => { setMenu(false); haptic("tap"); setLogOpen(true); };
  const logDayOf = (/** @type {string} */ date) => { setSeen(null); setLogOn(date); setLogOpen(true); };
  const openEdit = () => { setMenu(false); haptic("tap"); setEditOpen(true); };
  const openSession = (/** @type {string} */ date, /** @type {string} */ logId) => setSeen({ date, logId });
  // Nom provisoire (K11, « Nouvel élève ») : jamais repris dans une phrase ni dans un message.
  const provisional = !!client.provisionalName;
  const who = provisional ? tonMot(w) : first;
  const tel = phoneOf(client), links = linksTo(w, client, provisional ? "Bonjour, " : `Bonjour ${first}, `);

  /** @type {Record<string, () => any>} */
  const bodies = {
    aujourdhui: () => html`<${TodaySection} w=${w} client=${client} now=${now} waiting=${waiting} onOpen=${openSession} />`,
    semaine: () => html`<${WeekSection} w=${w} client=${client} now=${now} onOpen=${openSession} />`,
    tendances: () => html`<${TrendsSection} w=${w} client=${client} now=${now} />`,
    programme: () => html`<${ProgramSection} w=${w} client=${client} base=${base} now=${now} />`,
    fil: () => html`<${ThreadSection} w=${w} client=${client} now=${now} focusKey=${focusKey} />`,
    sante: () => html`<${HealthSection} w=${w} client=${client} now=${now} />`,
    nutrition: () => html`<${NutritionSection} w=${w} client=${client} now=${now} />`,
    habitudes: () => html`<${HabitsSection} w=${w} client=${client} now=${now} waiting=${waiting} toSend=${toSend} />`,
    activite: () => html`<${ActivitySection} w=${w} client=${client} now=${now} onLog=${programFor(w, id) && !waiting ? logDayOf : undefined} />`,
    notes: () => html`<${NotesSection} w=${w} client=${client} now=${now} />`,
  };
  /** @param {string} sid */
  const render = sid => {
    if ((waiting || far) && (sid === "semaine" || sid === "tendances")) return null;
    // Sur téléphone, le titre de la première section d'un onglet est celui de l'onglet.
    const hidden = !wide && sid === tab;
    return html`<section key=${sid} class="ca-sec" id=${`ca-sec-${sid}`} aria-labelledby=${`ca-h-${sid}`}>
      <h2 class=${`ca-sec-h${hidden ? " sr-only" : ""}`} id=${`ca-h-${sid}`}>${SECTIONS[sid] || ""}</h2>
      ${bodies[sid]()}
    </section>`;
  };
  const flagged = client.health && client.health.flagged && !client.health.coachAck;
  // Un message commencé dans le Fil reste en brouillon : l'onglet le signale (crayon) quand on est ailleurs.
  const drafting = tab !== "fil" && hasDraft(w, replyKey(id));
  const tabs = FICHE_TABS.map(t => ({ ...t,
    label: t.id === "fil" && drafting ? html`${t.label}<span class="ca-tab-draft" title="Brouillon en cours"><${Icon} name="pencil" /><span class="sr-only"> (brouillon en cours)</span></span>` : t.label,
    count: t.id === "fil" && pendingQ ? (pendingQ.ref && Array.isArray(pendingQ.ref.messageIds) ? pendingQ.ref.messageIds.length : 1) : t.id === "dossier" && flagged ? 1 : null }));
  // Avancement du programme (K7, `E.programProgress` dès que le moteur l'exporte) : « Semaine 6 sur 8 ».
  const prog = waiting ? null : programProgress(w, id, now);
  // En pause ou terminé : rien n'est prévu, donc pas de « 0 séance sur 3 » ; l'encadré dit la date de reprise ou de fin.
  const detail = paused ? "" : keepUnits(withProgress(detailWithout(state.detail, state.sentence), progressText(prog, todayOf(client, now))));
  const endDay = client.status === "termine" && Number.isFinite(client.endedAt) ? dayKey(/** @type {number} */ (client.endedAt), client.timezone || "Europe/Paris") : "";

  return [html`<div class=${`scroll ca-scope ca-fiche${barName ? " ca-bar-name" : ""}`} ref=${rootRef} key="fiche">
    <${TopBar} title=${name} fallback=${`${base}/eleves`}
      right=${html`<${CallIcon} person=${client} name=${who} /><${IconButton} icon="message-circle" label=${`Écrire à ${first}`} onClick=${write} />
        <${IconButton} icon="ellipsis" label="Plus d'actions" onClick=${() => { haptic("tap"); setMenu(true); }} />`} />
    <div class="page wide">
      <header class="ca-fhead">
        <${Avatar} person=${client} size="xl" presence=${live ? "live" : null} />
        <div class="grow stack" style="--gap:6px">
          <div class="ca-fname-row"><div class=${`h2 wrap-any ca-fname${longName(name) ? " long" : ""}`} ref=${nameRef}>${name}</div>
            <${IconButton} icon="pencil" label="Modifier la fiche" onClick=${openEdit} /></div>
          ${client.goal && client.goal.label && html`<p class="sub wrap-any ca-goal"><${Icon} name="target" class="ca-inline" />${client.goal.label}</p>`}
          <div class="ca-chips">
            <${Badge} tone="accent">${LEVEL_LABEL[client.level] || "Essentiel"}<//>
            ${client.since && monthYear(client.since) && !waiting && html`<span class="ca-pill">Depuis ${monthYear(client.since)}</span>`}
            ${client.format && html`<span class="ca-pill">${FORMAT_LABEL[client.format] || ""}</span>`}
            ${extraTags(client).map(t => html`<span key=${t} class="ca-pill">${cap(t)}</span>`)}
          </div>
          ${logTop && html`<div class="ca-fhead-acts"><${Button} kind="secondary" icon="users" onClick=${openLog}>Séance faite avec moi<//></div>`}
        </div>
      </header>

      ${waiting ? html`<div class="card pad ca-state t-info ca-invite-wait">
          <div class="between" style="align-items:flex-start">
            <p class="ca-state-s wrap-any">${toSend ? "Invitation prête, pas encore envoyée." : "Invitation envoyée."}</p>
            <${Status} tone="info" icon=${toSend ? "send" : "clock"} label=${toSend ? "À envoyer" : "En attente"} />
          </div>
          <p class="small sub wrap-any">${client.invite && !toSend && Number.isFinite(client.invite.sentAt) ? `${sentWords(client.invite)} ${fmtAgo(client.invite.sentAt, now)}. ` : ""}Rien n'est prévu avant son arrivée : son programme démarre quand ${who} ouvre le lien.${away ? ` Tu ne le vois pas d'ici : dès ${queNom(who)} te le dit, démarre le suivi.` : ""}${provisional ? " Nom provisoire : son prénom s'affichera dès son arrivée." : ""}</p>
          <div class="ca-row-acts"><${Button} kind="primary" icon=${toSend ? "send" : "share-2"} onClick=${invite}>${toSend ? "Envoyer l'invitation" : "Revoir le QR / renvoyer"}<//>${client.status !== "en_pause" && html`<${StartFollowButton} client=${client} who=${who} />`}</div>
        </div>`
      : html`<div class=${`card pad ca-state t-${state.tone}`}>
          <div class="between" style="align-items:flex-start">
            <p class="ca-state-s wrap-any">${withoutLabel(state.sentence, state.label)}</p>
            <${Status} tone=${state.tone} icon=${state.icon} label=${state.label} />
          </div>
          ${detail && html`<p class="small sub wrap-any">${detail}</p>`}
          ${away && html`<p class="small sub wrap-any">${state.label === "Sur son téléphone" ? `Ce que tu changes ici n'arrive pas non plus sur son téléphone : préviens ${first} toi-même.`
            : `En démo, rien ne passe entre ton app et le téléphone ${deNom(first)} : préviens ${first} toi-même de ce que tu changes ici.`}</p>`}
          ${cycle && html`<p class="xs muted ca-cycle"><${Icon} name="circle-dot" class="ca-inline" />${cycle.label}</p>`}
        </div>`}

      ${paused && html`<${Notice} tone="info" icon="moon" title=${client.status === "termine" ? "Suivi terminé" : "Suivi en pause"}
        action=${html`<${Button} kind="secondary" icon="play" onClick=${() => setStatus("actif")}>Reprendre le suivi<//>`}>
        ${client.status === "termine" ? `${endDay ? `Le suivi avec ${first} s'est terminé le ${fmtLong(endDay)}.` : `Le suivi avec ${first} est terminé.`} Son historique reste consultable.` : pauseNotice(client, first, todayOf(client, now), away)}
      <//>`}
      ${notShared && html`<div class="ca-mt12"><${Notice} icon="lock">${notShared}<//></div>`}

      ${!wide && html`<div class="ca-ftabs" ref=${tabsRef}><${Tabs} label="Sections de la fiche" tabs=${tabs} active=${tab} onSelect=${select} /></div>`}

      ${wide ? html`<div class="ca-fcols">
          <div class="ca-fcol">${LEFT.map(render)}</div>
          <div class="ca-fcol">${RIGHT.map(render)}</div>
        </div>`
      : html`<div class="ca-fcols" ref=${colsRef}><div class="ca-fcol">${(IN_TAB[tab] || IN_TAB.aujourdhui).map(render)}</div></div>`}
    </div>
  </div>`,
  menu && html`<div key="menu" class="ca-scope"><${Sheet} open=${true} onClose=${() => setMenu(false)} title=${first}>
    <div class="list plain ca-menu ca-scope">
      ${tel ? html`<div class="ca-menu-call">
          <p class="small muted tnum">${showPhone(tel)}</p>
          <div class="ca-call">
            <a class="ca-call-b" href=${telHref(tel)} onClick=${() => haptic("tap")} aria-label=${`Appeler ${who}`}><${Icon} name="phone" /><span>Appeler</span></a>
            <a class="ca-call-b" href=${links.sms} onClick=${() => haptic("tap")} aria-label=${`Écrire un SMS à ${who}`}><${Icon} name="message-square-text" /><span>SMS</span></a>
            <a class="ca-call-b" href=${links.whatsapp} target="_blank" rel="noopener noreferrer" onClick=${() => haptic("tap")} aria-label=${`Continuer sur WhatsApp avec ${who} (nouvel onglet)`}><${Icon} name="message-circle" /><span>WhatsApp</span></a>
          </div>
          ${isFictional(tel) && html`<p class="xs muted">Numéro fictif de la démo : WhatsApp s'ouvre sans lui.</p>`}
        </div>`
      : html`<div class="ca-menu-call">
          <${Button} kind="soft" icon="phone" block onClick=${openEdit}>Ajouter son numéro<//>
          <p class="xs muted">Pour l'appeler ou lui écrire d'un geste.</p>
        </div>`}
      <button type="button" class="row" onClick=${openEdit}><span class="tile" aria-hidden="true"><${Icon} name="user" /></span>
        <span class="grow stack" style="--gap:2px"><span class="title">Modifier la fiche</span><span class="subline">Nom, téléphone, format, suivi dans l'app, objectif, taille, âge.</span></span></button>
      ${(canLogLate || left.length > 0) && html`<button type="button" class="row" onClick=${openLog}><span class="tile" aria-hidden="true"><${Icon} name="users" /></span>
        <span class="grow stack" style="--gap:2px"><span class="title">Séance faite avec moi</span><span class="subline">Aujourd'hui, ou une séance oubliée des deux dernières semaines.</span></span></button>`}
      ${client.invite && html`<button type="button" class="row" onClick=${invite}><span class="tile" aria-hidden="true"><${Icon} name="share-2" /></span>
        <span class="grow stack" style="--gap:2px"><span class="title">Revoir l'invitation</span><span class="subline">${waiting ? "QR code et lien à renvoyer." : "Son QR code et son lien d'invitation."}</span></span></button>`}
      <button type="button" class="row" onClick=${() => { setMenu(false); nav.go(`${base}/programme/${encodeURIComponent((programFor(w, client.id) || { id: "" }).id)}`); }} disabled=${!programFor(w, client.id)}>
        <span class="tile" aria-hidden="true"><${Icon} name="pencil" /></span><span class="grow title">Modifier son programme</span></button>
      ${waiting ? null : client.status === "actif" || !client.status
        ? html`<button type="button" class="row" onClick=${() => askStatus("pause")}><span class="tile neutral" aria-hidden="true"><${Icon} name="pause" /></span><span class="grow title">Mettre en pause le suivi</span></button>`
        : html`<button type="button" class="row" onClick=${() => setStatus("actif")}><span class="tile ok" aria-hidden="true"><${Icon} name="play" /></span><span class="grow title">Reprendre le suivi</span></button>`}
      ${client.status === "en_pause" && html`<button type="button" class="row" onClick=${() => askStatus("pause")}><span class="tile neutral" aria-hidden="true"><${Icon} name="calendar" /></span>
        <span class="grow stack" style="--gap:2px"><span class="title">Changer la date de reprise</span><span class="subline">${isKey(client.pausedUntil) ? `Prévue le ${fmtLong(/** @type {string} */ (client.pausedUntil))}.` : "Aucune date prévue."}</span></span></button>`}
      ${client.status !== "termine" && html`<button type="button" class="row" onClick=${() => askStatus("fin")}><span class="tile neutral" aria-hidden="true"><${Icon} name="circle-x" /></span>
        <span class="grow stack" style="--gap:2px"><span class="title">Terminer le suivi</span><span class="subline">${waiting ? "Pour une invitation qui n'a plus lieu d'être. Annulable juste après." : "Tu confirmes d'abord, avec un dernier message à relire. Son historique reste consultable."}</span></span></button>`}
      ${!waiting && html`<button type="button" class="row" onClick=${dossier}><span class="tile neutral" aria-hidden="true"><${Icon} name="file-text" /></span>
        <span class="grow stack" style="--gap:2px"><span class="title">Exporter son dossier</span><span class="subline">Un fichier texte lisible : séances, bilans, messages, paiements (sans tes notes privées).</span></span></button>`}
      ${!tel && html`<div class="ca-menu-link"><${LinkButton} href=${links.whatsapp} kind="secondary" block=${true} icon="external-link" label=${`Continuer sur WhatsApp avec ${who} (nouvel onglet)`}>Continuer sur WhatsApp<//></div>
      <p class="xs muted ca-menu-note">WhatsApp s'ouvre sans numéro : choisis ${who} dans tes contacts.</p>`}
    </div>
  <//></div>`,
  logOpen && html`<div key="log" class="ca-scope"><${LogSessionSheet} w=${w} clientId=${id} date=${logOn || logDay || undefined} now=${now} onClose=${() => { setLogOpen(false); setLogOn(""); }} onWrite=${() => { setLogOpen(false); setLogOn(""); write(); }} /></div>`,
  seen && html`<div key="seance" class="ca-scope"><${SessionSheet} w=${w} clientId=${id} date=${seen.date} logId=${seen.logId} now=${now} onClose=${() => setSeen(null)} onWrite=${write} onLog=${logDayOf} /></div>`,
  editOpen && html`<div key="fiche-edit" class="ca-scope"><${EditSheet} w=${w} client=${client} now=${now} waiting=${waiting} onClose=${() => setEditOpen(false)} /></div>`,
  guard > 0 && html`<div key="guard" class="ca-tapguard" aria-hidden="true"></div>`,
  statusSheet === "pause" && html`<div key="pause" class="ca-scope"><${PauseSheet} w=${w} client=${client} now=${now} onLog=${setLogFirst} onClose=${() => setStatusSheet("")} /></div>`,
  statusSheet === "fin" && html`<div key="fin" class="ca-scope"><${EndSheet} w=${w} client=${client} now=${now} waiting=${waiting} onLog=${setLogFirst} onClose=${() => setStatusSheet("")} onGone=${() => nav.go(`${base}/eleves`, { replace: true })} /></div>`,
  statusSheet && logFirst && html`<div key="log-first" class="ca-scope ca-over"><${LogSessionSheet} key=${logFirst} w=${w} clientId=${id} date=${logFirst} now=${now} onClose=${() => setLogFirst("")} onWrite=${() => { setLogFirst(""); setStatusSheet(""); write(); }} /></div>`];
}
