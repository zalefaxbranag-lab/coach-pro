// @ts-check
/* Fiche élève : « où en est cette personne, et qu'est-ce que je fais ? » (docs/SIMPLE.md). Un visage, un nom, une phrase ; « Écrire » ; le
   reste des gestes dans « ⋯ ». Quatre onglets (Suivi, Programme, Messages, Infos) ; le détail d'une ligne est sa page (`?tab=sante`), avec
   son retour. Grand écran : l'onglet à gauche, vos messages à droite. */
import { html, useState, useEffect, useLayoutEffect, useMemo, useRef } from "../../lib/html.js";
import { store, useWorld } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { showFromTabs } from "../../lib/scroll.js";
import { fmtAgo, fmtLong, isKey, dayKey, addDays } from "../../lib/dates.js";
import { cap } from "../../lib/format.js";
import { tonMot, motOf } from "../../lib/elision.js";
import { isFictional, phoneOf, showPhone, telHref } from "../../lib/phone.js";
import { isLinked } from "../../lib/link.js";
import { cycleShared } from "../../domain/cycle-day.js";
import { clientOf, coachViewed, markSeen, setClientStatus, sessionInProgress, programFor, daysOf, todayOf, withCoachSince, studentAway, unnotedOpen, inviteToSend, habitsOf, isErased, written, swapAsked } from "../../engine/index.js";
import { farAway, willRead } from "./away.js";
import { TopBar, IconButton, Avatar, Button, Empty, Tabs, LinkButton } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { Icon } from "../../ui/icons.js";
import { lazy } from "../../ui/lazy.js";
import { useToast } from "../../ui/screen.js";
import { linksTo } from "../shared/outside-links.js";
import { CallButton } from "../shared/call.js";
import { useClock, stateOf, useWide, fullName, longName } from "./queue-data.js";
import { withoutLabel, FICHE_TABS, ficheTab, deNom, queNom, openQuestion } from "./queue-logic.js";
import { WeekSection, LogSessionSheet, lastUnnoted } from "./client-today.js";
import { Changes, SuiviTab } from "./client-suivi.js";
import { InfosTab } from "./client-infos.js";
import { TrendsSection } from "./client-trends.js";
import { ProgramSection } from "./client-program.js";
import { ClientRulesCard } from "./client-rules.js";
import { ThreadSection } from "./client-thread.js";
import { HealthSection } from "./client-health.js";
import { ActivitySection, NotesSection } from "./client-admin.js";
import { HabitsSection } from "./client-habits.js";
import { CycleSection } from "./client-cycle.js";
import { ErasedFiche } from "./client-erased.js";
import { hasDraft, replyKey } from "./queue-drafts.js";
import { PauseSheet, EndSheet, exportDossier, TAP_GUARD_MS } from "./client-status.js";
import { resumeAskText } from "./money-words.js";
import { EditSheet } from "./client-edit.js";
import { PastSessions, SessionSheet } from "./client-sessions.js";
import { StartFollowButton } from "./invite-share.js";
import { sentWords } from "./invite-data.js";
import { swapsOpen } from "./swap-ask.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */

const FoodWait = () => html`<div class="nu-card nu-wait" role="status"><span class="sr-only">Chargement</span></div>`;
const FoodTab = lazy("fiche-nutrition", () => import("./client-food.js"), m => m.FoodTab, FoodWait);

/**
 * Suivi en pause (la phrase du haut dit déjà jusqu'à quand) : ce que la pause change, ce que l'élève en voit, et la reprise, qui reste un geste
 * du coach (NC-07).
 * @param {Client} client @param {string} first @param {string} today @param {boolean} [away] son app est sur un autre téléphone
 */
export function pauseNotice(client, first, today, away = false) {
  const until = isKey(client.pausedUntil) ? /** @type {string} */ (client.pausedUntil) : "";
  const next = !until ? "Tu reprends quand tu veux." : until > today ? "Le jour prévu, « Aujourd'hui » te propose de reprendre." : "« Aujourd'hui » te propose de reprendre.";
  return `Rien n'est compté comme manqué.${away ? "" : ` ${first} voit la pause${until ? " et la date" : ""} dans son app.`} ${next}`;
}

/** Les pages rangées derrière une ligne d'un onglet, par leur adresse (`?tab=sante`) : leur titre, avec le nom. @type {Record<string, (who: string) => string>} */
const PAGES = {
  semaine: who => `Semaine ${deNom(who)}`, tendances: who => `Progrès ${deNom(who)}`, passees: who => `Séances ${deNom(who)}`, changements: () => "Changements",
  regles: who => `Règles pour ${who}`, sante: who => `Santé ${deNom(who)}`, habitudes: who => `Habitudes ${deNom(who)}`,
  cycle: who => `Cycle ${deNom(who)}`, activite: who => `Paiements ${deNom(who)}`, notes: who => `Notes sur ${who}`,
};

/** Périmètres partagés, pour « vu par ton coach ». @param {Client} c */
function sharedScopes(c) {
  const k = c.consent || /** @type {any} */ ({});
  const out = ["seances"];
  if (k.forme !== false) out.push("forme");
  if (k.corps !== false) out.push("corps");
  if (k.nutrition !== false) out.push("nutrition");
  if (k.photos === true) out.push("photos");
  if (cycleShared(c)) out.push("cycle");
  return out;
}

/** « Antoine : −150 kcal par jour, à valider. » : le nom est écrit juste au-dessus. @param {string} say @param {string} first */
const ownLine = (say, first) => (say.startsWith(`${first} : `) ? cap(say.slice(first.length + 3)) : say);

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
  return isErased(client) ? html`<${ErasedFiche} w=${w} client=${client} now=${now} base=${base} />` : html`<${Fiche} w=${w} client=${client} now=${now} base=${base} />`;
}

/** @param {{ w: World, client: Client, now: number, base: string }} props */
function Fiche({ w, client, now, base }) {
  const nav = useNav();
  const toast = useToast();
  const rootRef = useRef(/** @type {HTMLDivElement|null} */ (null));
  const wide = useWide(rootRef);
  // Grand écran : la conversation tient dans la fenêtre, sa réponse comprise (`.ca-fside`), quelle que soit la hauteur.
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el || !wide) return undefined;
    const fit = () => el.style.setProperty("--ca-fh", `${el.clientHeight}px`);
    fit();
    if (typeof ResizeObserver !== "function") return undefined;
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [wide]);
  // L'adresse dit la page (« ?tab=sante ») ou l'onglet ; l'onglet touché ensuite se garde ici, le retour d'une page le retrouve.
  const start = ficheTab(nav.params.tab), page = start.section && PAGES[start.section] ? start.section : "";
  const [tab, setTab] = useState(start.tab);
  // Une adresse venue d'ailleurs choisit l'onglet ; une page ouverte d'ici, et son retour, laissent celui où l'on était.
  const param = useRef(nav.params.tab), mine = useRef(false);
  useEffect(() => {
    if (param.current === nav.params.tab) return;
    if (!mine.current && !ficheTab(param.current).section) setTab(start.tab);
    param.current = nav.params.tab;
    mine.current = false;
  }, [nav.params.tab]);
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
  // Grand titre façon iOS : le nom ne passe dans la barre du haut qu'une fois le grand nom sorti de l'écran. Une page a le sien, toujours là.
  const nameRef = useRef(/** @type {HTMLDivElement|null} */ (null));
  const [barName, setBarName] = useState(false);
  useEffect(() => {
    const root = rootRef.current, el = nameRef.current;
    if ((page && !wide) || !root || !el || typeof IntersectionObserver !== "function") { setBarName(true); return; }
    const io = new IntersectionObserver(([e]) => setBarName(!e.isIntersecting), { root, rootMargin: "-60px 0px 0px 0px", threshold: 0 });
    io.observe(el);
    return () => io.disconnect();
  }, [page, wide]);
  // Une page s'ouvre en haut ; le retour retrouve l'onglet où on l'avait laissé.
  const kept = useRef(0), was = useRef(page);
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el || was.current === page) return;
    el.scrollTop = page ? 0 : kept.current;
    was.current = page;
  }, [page]);
  const id = client.id;
  const first = client.firstName || "Ton élève";
  /** Son app est sur un autre téléphone (V1) : rien ne passe d'une app à l'autre, la fiche le dit. */
  const away = studentAway(w, client), far = farAway(w, client);
  const name = fullName(client);
  const state = stateOf(w, id, now);
  const live = !!sessionInProgress(w, id, now);
  const notShared = away ? "" : notSharedText(client); // app sur un autre téléphone : ses choix de partage n'arrivent pas ici
  const paused = client.status === "en_pause" || client.status === "termine";
  // Invité qui n'a pas encore ouvert son lien (K11 : statut du moteur, sinon invitation sans arrivée ni saisie).
  const toSend = client.status !== "termine" && inviteToSend(client, daysOf(w, id));
  const waiting = client.status !== "termine" && (toSend || state.label === "Invitation envoyée"
    || (!!client.invite && !Number.isFinite(client.invite.joinedAt) && !Object.keys(daysOf(w, id) || {}).length));
  const pendingQ = useMemo(() => openQuestion(w, id, now), [w, id, Math.floor(now / 60000)]), swap = useMemo(() => (pendingQ ? swapAsked(w, pendingQ) : null), [w, pendingQ]);
  const unseen = useMemo(() => (w.messages || []).filter(m => m && m.clientId === id && m.from === "eleve" && !m.seenAt && written(m.at, now)).length, [w.messages, id, now]);

  // Ouverture : « vu par ton coach » (une fois) et messages lus.
  useEffect(() => {
    const t = Date.now();
    store.update(`Fiche ${deNom(first)} ouverte`, x => coachViewed(x, { clientId: id, scopes: sharedScopes(client) }, t), { undoable: false });
  }, [id]);
  useEffect(() => {
    // « Vu » chez l'élève seulement quand ses messages sont vraiment à l'écran : l'onglet « Messages », ou un grand écran, où
    // ils sont toujours là. Ouvrir la fiche sur un autre onglet ne marque rien.
    if (!unseen || !(wide || (tab === "fil" && !page))) return;
    const t = Date.now();
    store.update(`Messages ${deNom(first)} lus`, x => markSeen(x, { clientId: id, by: "coach" }, t), { undoable: false });
  }, [unseen, tab, page, wide]);

  /** Sur ordinateur, les onglets restent là quand une page est ouverte : en toucher un la quitte. @param {string} t */
  const select = t => { setTab(t); setPicked(x => x + 1); haptic("tick"); if (page) { mine.current = true; nav.go(`${nav.path}?tab=${t}`, { replace: true }); } };
  const tabsRef = useRef(/** @type {HTMLDivElement|null} */ (null)), colsRef = useRef(/** @type {HTMLDivElement|null} */ (null));
  // Le fil va de lui-même au dernier message.
  useLayoutEffect(() => { if (picked && tab !== "fil") showFromTabs(tabsRef.current, colsRef.current); }, [picked]);
  /** Les messages, avec un mot déjà écrit : le coach le relit et l'envoie. @param {string} text */
  const say = text => { const to = wide ? tab : "fil"; if (!wide) { mine.current = true; setTab(to); } nav.go(`${nav.path}?tab=${to}&texte=${encodeURIComponent(text)}`, { replace: true }); };
  /** Ouvre la page d'une ligne : une adresse à elle, que « Retour » quitte ; ou l'onglet de ce nom. @param {string} p */
  const openPage = p => { if (FICHE_TABS.some(t => t.id === p)) { select(p); return; } mine.current = true; if (!page && rootRef.current) kept.current = rootRef.current.scrollTop; nav.go(`${nav.path}?tab=${p}`); };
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
    const back = away ? "" : !added ? "le mot de la pause, posé juste avant, est retiré de vos messages"
      : programFor(store.get(), id) ? `${first} le voit dans vos messages, avec sa prochaine séance` : `${first} le voit dans vos messages`;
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

  /** « ⋯ » : tout ce qui n'est pas « Écrire », du plus courant au plus rare. @type {{ icon: string, label: string, sub?: string, go: () => void }[]} */
  const items = /** @type {any} */ ([
    (canLogLate || left.length > 0) && { icon: "users", label: "Séance faite avec moi", sub: "Aujourd'hui ou un jour oublié", go: openLog },
    { icon: "pencil", label: "Modifier la fiche", sub: "Nom, téléphone, objectif, format, taille, âge", go: openEdit },
    !!programFor(w, id) && { icon: "clipboard-list", label: "Modifier son programme", go: () => { setMenu(false); nav.go(`${base}/programme/${encodeURIComponent((programFor(w, id) || { id: "" }).id)}`); } },
    !!client.invite && { icon: "share-2", label: "Revoir l'invitation", sub: "Son QR code et son lien", go: invite },
    !waiting && (client.status === "actif" || !client.status) && { icon: "pause", label: "Mettre en pause le suivi", go: () => askStatus("pause") },
    !waiting && paused && { icon: "play", label: "Reprendre le suivi", go: () => setStatus("actif") },
    client.status === "en_pause" && { icon: "calendar", label: "Changer la date de reprise", sub: isKey(client.pausedUntil) ? `Prévue le ${fmtLong(/** @type {string} */ (client.pausedUntil))}` : "Aucune date prévue", go: () => askStatus("pause") },
    !waiting && { icon: "file-text", label: "Exporter son dossier", sub: "Un fichier à lire, sans tes notes privées", go: dossier },
    client.status !== "termine" && { icon: "circle-x", label: "Terminer le suivi", sub: waiting ? "L'invitation n'a plus lieu d'être" : "Son historique reste consultable", go: () => askStatus("fin") },
  ].filter(Boolean));

  /** @type {Record<string, () => any>} */
  const bodies = {
    aujourdhui: () => html`<${SuiviTab} w=${w} client=${client} now=${now} base=${base} waiting=${waiting} far=${far} busy=${led()} onOpen=${openSession} onPage=${openPage} />`,
    programme: () => html`<${ProgramSection} w=${w} client=${client} base=${base} now=${now} busy=${led()} onPage=${openPage} />`,
    fil: () => html`<${ThreadSection} w=${w} client=${client} now=${now} focusKey=${focusKey} ready=${nav.params.texte || ""} />`,
    dossier: () => html`<${InfosTab} w=${w} client=${client} now=${now} who=${who} waiting=${waiting} away=${away} notShared=${notShared} onEdit=${openEdit} onPage=${openPage} />`,
    semaine: () => html`<${WeekSection} w=${w} client=${client} now=${now} onOpen=${openSession} />`,
    passees: () => html`<${PastSessions} w=${w} client=${client} now=${now} onOpen=${openSession} />`,
    changements: () => html`<${Changes} w=${w} client=${client} now=${now} />`,
    tendances: () => html`<${TrendsSection} w=${w} client=${client} now=${now} />`,
    regles: () => html`<${ClientRulesCard} w=${w} client=${client} />`,
    sante: () => html`<${HealthSection} w=${w} client=${client} now=${now} />`,
    nutrition: () => html`<${FoodTab} w=${w} client=${client} now=${now} waiting=${waiting} asked=${wide && swap ? swap.id : ""} onSay=${say} />`,
    habitudes: () => html`<${HabitsSection} w=${w} client=${client} now=${now} waiting=${waiting} toSend=${toSend} />`,
    cycle: () => html`<${CycleSection} w=${w} client=${client} now=${now} onWrite=${wide ? null : write} />`,
    activite: () => html`<${ActivitySection} w=${w} client=${client} now=${now} onLog=${programFor(w, id) && !waiting ? logDayOf : undefined} />`,
    notes: () => html`<${NotesSection} w=${w} client=${client} now=${now} />`,
  };
  // Grand écran : les messages ont leur colonne, l'onglet « Messages » n'y sert pas.
  const at = wide && tab === "fil" ? "aujourdhui" : tab;
  const flagged = client.health && client.health.flagged && !client.health.coachAck;
  // Un message commencé reste en brouillon : l'onglet « Messages » le signale (crayon) quand on est ailleurs.
  const drafting = tab !== "fil" && hasDraft(w, replyKey(id));
  const tabs = FICHE_TABS.filter(t => !wide || t.id !== "fil").map(t => ({ ...t,
    label: t.id === "fil" && drafting ? html`${t.label}<span class="ca-tab-draft" title="Brouillon en cours"><${Icon} name="pencil" /><span class="sr-only"> (brouillon en cours)</span></span>`
      : t.id === "dossier" && flagged ? html`${t.label}<span class="ca-tab-draft alert" title="Santé à voir"><${Icon} name="heart" /><span class="sr-only"> (santé à voir)</span></span>` : t.label,
    count: t.id === "fil" && pendingQ ? (pendingQ.ref && Array.isArray(pendingQ.ref.messageIds) ? pendingQ.ref.messageIds.length : 1)
      : t.id === "nutrition" ? swapsOpen(client).filter(a => !swap || a.id !== swap.id).length || null : null }));
  const endDay = client.status === "termine" && Number.isFinite(client.endedAt) ? dayKey(/** @type {number} */ (client.endedAt), client.timezone || "Europe/Paris") : "";
  // La phrase du haut. « Tout roule », « Séance faite » : le détail du jour est juste dessous, dans « Suivi ». Une alerte garde sa couleur et ses gestes.
  const alarm = state.tone === "danger", calm = state.label === "Tout roule";
  /** Le haut de la fiche a déjà son bouton plein (appeler, reprendre, envoyer le lien) : ceux d'en dessous restent discrets. */
  const led = () => alarm || paused || (waiting && toSend);
  const said = waiting ? (toSend ? "Son lien est prêt, il reste à l'envoyer." : client.invite && Number.isFinite(client.invite.sentAt) ? `Invitation ${sentWords(client.invite).toLowerCase().replace("whatsapp", "WhatsApp").replace("sms", "SMS")} ${fmtAgo(client.invite.sentAt, now)}, pas encore ouverte.` : "Invitation pas encore ouverte.")
    : client.status === "termine" ? `Suivi terminé${endDay ? ` le ${fmtLong(endDay)}` : ""}`
    : client.status === "en_pause" ? (isKey(client.pausedUntil) ? `En pause jusqu'au ${fmtLong(/** @type {string} */ (client.pausedUntil))}` : "En pause, sans date de reprise")
    : calm ? "Tout roule" : state.label === "Séance faite" ? "Séance faite aujourd'hui" : ownLine(withoutLabel(state.sentence, state.label), first);
  const stateLine = html`<p class=${`ca-fstate t-${waiting ? "info" : state.tone}`}><${Icon} name=${waiting ? (toSend ? "send" : "clock") : state.icon} />${!calm && !waiting && html`<span class="sr-only">${state.label} : </span>`}<span class="wrap-any">${said}</span></p>`;
  const notes = [
    waiting && [away ? `Tu ne vois pas son arrivée d'ici : dès ${queNom(who)} te le dit, démarre le suivi.` : "", provisional ? "Nom provisoire : son prénom s'affichera dès son arrivée." : ""].filter(Boolean).join(" "),
    paused && (client.status === "termine" ? "Son historique reste consultable." : pauseNotice(client, first, todayOf(client, now), away)),
    away && !waiting && !(far && at === "aujourdhui") && (state.label === "Sur son téléphone" ? `Ce que tu changes ici n'arrive pas non plus sur son téléphone : préviens ${first} toi-même.`
      : `En démo, rien ne passe entre ton app et le téléphone ${deNom(first)} : préviens ${first} toi-même de ce que tu changes ici.`),
  ].filter(Boolean);
  // Un seul bouton plein : l'invitation tant que le lien n'est pas parti, sinon la reprise d'un suivi arrêté. « Écrire » reste discret.
  const acts = [
    waiting && html`<${Button} key="lien" kind=${toSend ? "primary" : "soft"} icon=${toSend ? "send" : "share-2"} onClick=${invite}>${toSend ? "Envoyer son lien" : "Renvoyer son lien"}<//>`,
    waiting && client.status !== "en_pause" && html`<${StartFollowButton} key="demarrer" client=${client} who=${who} />`,
    paused && html`<${Button} key="reprendre" kind="primary" icon="play" onClick=${() => setStatus("actif")}>Reprendre le suivi<//>`,
    !waiting && !wide && at !== "fil" && html`<${Button} key="ecrire" kind=${paused ? "secondary" : "soft"} icon="message-circle" onClick=${write}>Écrire<//>`,
    logTop && html`<${Button} key="noter" kind="secondary" icon="users" onClick=${openLog}>Séance faite avec moi<//>`,
  ].filter(Boolean);
  const more = html`<${IconButton} icon="ellipsis" label="Plus d'actions" onClick=${() => { haptic("tap"); setMenu(true); }} />`;
  const pageTitle = page ? PAGES[page](provisional ? who : first) : "";
  const thread = html`<section class="ca-sec ca-side" id="ca-sec-fil" aria-label="Messages"><h2 class="ca-sec2-h">Messages</h2>${bodies.fil()}</section>`;

  return [html`<div class=${`scroll ca-scope ca-fiche${barName ? " ca-bar-name" : ""}${page ? " ca-onpage" : ""}${!wide && !page && at === "fil" ? " ca-onfil" : ""}`} ref=${rootRef} key="fiche">
    <${TopBar} title=${page && !wide ? pageTitle : name} fallback=${page ? `${nav.path}?tab=${tab}` : `${base}/eleves`} right=${page && !wide ? null : more} />
    <div class=${`page wide${wide ? " ca-fgrid" : ""}`}>
      ${page && !wide ? html`<section class="ca-sec ca-subpage" id=${`ca-sec-${page}`} key=${page} aria-label=${pageTitle}>${bodies[page]()}</section>` : html`<div class="ca-fmain" key="fiche">
      <header class="ca-fhead">
        <${Avatar} person=${client} size="l" presence=${live ? "live" : null} />
        <div class="grow">
          <div class=${`h2 wrap-any ca-fname${longName(name) ? " long" : ""}`} ref=${nameRef}>${name}</div>
          ${!alarm && stateLine}
        </div>
      </header>
      ${alarm && html`<div class="card pad ca-state t-danger" role="status">${stateLine}
        <div class="ca-row-acts"><${CallButton} person=${client} name=${first} kind="primary" /><${Button} kind="secondary" onClick=${() => openPage("sante")}>Voir le détail<//></div></div>`}
      ${notes.map(t => html`<p key=${t} class="small sub ca-fnote wrap-any">${t}</p>`)}
      ${acts.length > 0 && html`<div class="ca-fhead-acts">${acts}</div>`}

      <div class="ca-ftabs" ref=${tabsRef}><${Tabs} label="Sections de la fiche" tabs=${tabs} active=${at} onSelect=${select} /></div>

      <div class="ca-fcols" ref=${colsRef}>
        <div class="ca-fcol">${page ? html`<section class="ca-sec" id=${`ca-sec-${page}`} key=${page} aria-label=${pageTitle}>
            <div class="ca-pagehead"><${IconButton} icon="chevron-left" label="Revenir" onClick=${() => nav.back(`${nav.path}?tab=${tab}`)} /><h2 class="ca-sec2-h">${pageTitle}</h2></div>${bodies[page]()}</section>`
          : html`<section class="ca-sec" id=${`ca-sec-${at}`} key=${at} aria-label=${(FICHE_TABS.find(t => t.id === at) || FICHE_TABS[0]).label}>${(bodies[at] || bodies.aujourdhui)()}</section>`}</div>
      </div>
      </div>
      ${wide && html`<div class="ca-fside" key="fil">${thread}</div>`}`}
    </div>
  </div>`,
  menu && html`<div key="menu" class="ca-scope"><${Sheet} open=${true} onClose=${() => setMenu(false)} title=${first}>
    <div class="list plain ca-scope">
      ${tel ? html`<div class="ca-menu-call">
          <p class="small muted tnum">${showPhone(tel)}</p>
          <div class="ca-call">
            <a class="ca-call-b" href=${telHref(tel)} onClick=${() => haptic("tap")} aria-label=${`Appeler ${who}`}><${Icon} name="phone" /><span>Appeler</span></a>
            <a class="ca-call-b" href=${links.sms} onClick=${() => haptic("tap")} aria-label=${`Écrire un SMS à ${who}`}><${Icon} name="message-square-text" /><span>SMS</span></a>
            <a class="ca-call-b" href=${links.whatsapp} target="_blank" rel="noopener noreferrer" onClick=${() => haptic("tap")} aria-label=${`Continuer sur WhatsApp avec ${who} (nouvel onglet)`}><${Icon} name="message-circle" /><span>WhatsApp</span></a>
          </div>
          ${!isLinked(w.ns) && isFictional(tel) && html`<p class="xs muted">Numéro fictif de la démo : WhatsApp s'ouvre sans lui.</p>`}
        </div>`
      : html`<div class="ca-menu-call">
          <${Button} kind="soft" icon="phone" block onClick=${openEdit}>Ajouter son numéro<//>
        </div>`}
      ${items.map(it => html`<button key=${it.label} type="button" class="row" onClick=${it.go}><span class="tile neutral" aria-hidden="true"><${Icon} name=${it.icon} /></span>
        <span class="grow stack" style="--gap:2px"><span class="title">${it.label}</span>${it.sub && html`<span class="subline">${it.sub}</span>`}</span></button>`)}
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
