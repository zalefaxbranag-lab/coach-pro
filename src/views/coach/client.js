// @ts-check
/* Fiche élève : tout ce que le coach doit savoir d'un coup d'œil (état, aujourd'hui en direct, semaine, tendances,
   programme, fil, santé, activité, notes). Téléphone : onglets collants ; grand écran : deux colonnes. */
import { html, useState, useEffect, useMemo, useRef } from "../../lib/html.js";
import { store, useWorld } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { clientOf, coachViewed, markSeen, setClientStatus, logSessionForClient, sessionInProgress, coachCycleView, programFor } from "../../engine/index.js";
import { TopBar, IconButton, Avatar, Badge, Status, Notice, Button, Empty, Tabs, LinkButton } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { useClock, stateOf, useWide, fullName, queueOf, reducedMotion } from "./queue-data.js";
import { LEVEL_LABEL, FORMAT_LABEL, monthYear, withoutLabel } from "./queue-logic.js";
import { TodaySection, WeekSection } from "./client-today.js";
import { TrendsSection } from "./client-trends.js";
import { ProgramSection } from "./client-program.js";
import { ThreadSection } from "./client-thread.js";
import { HealthSection } from "./client-health.js";
import { ActivitySection, NotesSection } from "./client-admin.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */

const TABS = [
  { id: "aujourdhui", label: "Aujourd'hui" },
  { id: "semaine", label: "Semaine" },
  { id: "tendances", label: "Tendances" },
  { id: "programme", label: "Programme" },
  { id: "fil", label: "Fil" },
  { id: "sante", label: "Santé" },
  { id: "activite", label: "Activité" },
  { id: "notes", label: "Notes" },
];
const LEFT = ["aujourdhui", "semaine", "tendances", "programme"];
const RIGHT = ["fil", "sante", "activite", "notes"];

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
  if (k.corps === false) parts.push("son poids");
  if (k.forme === false) parts.push("sa forme du jour");
  if (k.nutrition === false && c.level !== "essentiel") parts.push("ses repas");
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
      <${TopBar} title="Élève" fallback=${`${base}/eleves`} />
      <div class="page"><${Empty} icon="users" title="Élève introuvable" text="Cette fiche n'existe plus ou a été retirée de cet espace."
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
  const start = TABS.some(t => t.id === nav.params.tab) ? nav.params.tab : "aujourdhui";
  const [tab, setTab] = useState(start);
  const [menu, setMenu] = useState(false);
  const [focusKey, setFocusKey] = useState(start === "fil" ? 1 : 0);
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
  // L'onglet actif reste visible dans la rangée défilante (ex. ouverture directe sur « Notes »).
  useEffect(() => {
    const root = rootRef.current;
    const chip = root && /** @type {HTMLElement|null} */ (root.querySelector('.ca-ftabs [aria-pressed="true"]'));
    const row = chip && /** @type {HTMLElement|null} */ (chip.closest(".chips"));
    if (!chip || !row || row.scrollWidth <= row.clientWidth) return;
    const r = row.getBoundingClientRect(), c = chip.getBoundingClientRect();
    if (c.left >= r.left + 12 && c.right <= r.right - 12) return;
    row.scrollTo({ left: row.scrollLeft + (c.left - r.left) - (r.width - c.width) / 2, behavior: reducedMotion() ? "auto" : "smooth" });
  }, [tab, wide]);
  const id = client.id;
  const first = client.firstName || "Ton élève";
  const name = fullName(client);
  const state = stateOf(w, id, now);
  const live = !!sessionInProgress(w, id, now);
  const cycle = coachCycleView(w, id, now);
  const k = client.consent || /** @type {any} */ ({});
  const notShared = notSharedText(client);
  const paused = client.status === "en_pause" || client.status === "termine";
  const pendingQ = useMemo(() => queueOf(w, now).find(c => c.clientId === id && c.type === "question"), [w, id, Math.floor(now / 60000)]);
  const unseen = useMemo(() => (w.messages || []).filter(m => m && m.clientId === id && m.from === "eleve" && !m.seenAt && m.at <= now).length, [w.messages, id, now]);

  // Ouverture : « vu par ton coach » (une fois) et messages lus.
  useEffect(() => {
    const t = Date.now();
    store.update(`Fiche de ${first} ouverte`, x => coachViewed(x, { clientId: id, scopes: sharedScopes(client) }, t), { undoable: false });
  }, [id]);
  const seenOnce = useRef(false);
  useEffect(() => {
    // À l'ouverture : tout est lu. Ensuite, seulement ce qui arrive pendant que le fil est sous les yeux.
    const firstRun = !seenOnce.current;
    seenOnce.current = true;
    if (!unseen || (!firstRun && !(wide || tab === "fil"))) return;
    const t = Date.now();
    store.update(`Messages de ${first} lus`, x => markSeen(x, { clientId: id, by: "coach" }, t), { undoable: false });
  }, [unseen, tab, wide]);

  /** @param {string} t */
  const select = t => { setTab(t); haptic("tick"); };
  const write = () => { haptic("tap"); setTab("fil"); setFocusKey(x => x + 1); };

  const setStatus = (/** @type {'actif'|'en_pause'} */ s) => {
    setMenu(false);
    const token = store.update(s === "actif" ? `Reprise du suivi de ${first}` : `Pause du suivi de ${first}`, x => setClientStatus(x, { clientId: id, status: s }, Date.now()));
    if (!token) return;
    haptic("success");
    toast(s === "actif" ? `Suivi de ${first} repris.` : `Suivi de ${first} en pause : rien de prévu, aucune relance.`, { tone: "ok", undo: () => store.revert(token) });
  };
  const logLive = () => {
    setMenu(false);
    const t = Date.now();
    const token = store.update(`Séance en présentiel de ${first}`, x => logSessionForClient(x, { clientId: id }, t));
    if (!token) { toast("Pas de séance à noter aujourd'hui (déjà faite ou pas de programme).", { tone: "danger" }); return; }
    haptic("success");
    toast(`Séance en présentiel notée pour ${first}.`, { tone: "ok", undo: () => store.revert(token) });
  };
  const canLog = (client.format === "presentiel" || client.format === "hybride") && !!programFor(w, id) && !paused;
  const wa = `https://wa.me/?text=${encodeURIComponent(`Bonjour ${first}, `)}`;

  /** @param {string} sid */
  const show = sid => wide || tab === sid;
  /** @param {string} sid @param {any} body */
  const section = (sid, body) => {
    if (!show(sid)) return null;
    const t = TABS.find(x => x.id === sid);
    return html`<section key=${sid} class="ca-sec" id=${`ca-sec-${sid}`} aria-labelledby=${`ca-h-${sid}`}>
      <h2 class=${`ca-sec-h${wide ? "" : " sr-only"}`} id=${`ca-h-${sid}`}>${t ? t.label : ""}</h2>
      ${body}
    </section>`;
  };
  const bodies = {
    aujourdhui: () => html`<${TodaySection} w=${w} client=${client} now=${now} />`,
    semaine: () => html`<${WeekSection} w=${w} client=${client} now=${now} />`,
    tendances: () => html`<${TrendsSection} w=${w} client=${client} now=${now} />`,
    programme: () => html`<${ProgramSection} w=${w} client=${client} base=${base} now=${now} />`,
    fil: () => html`<${ThreadSection} w=${w} client=${client} now=${now} focusKey=${focusKey} />`,
    sante: () => html`<${HealthSection} w=${w} client=${client} now=${now} />`,
    activite: () => html`<${ActivitySection} w=${w} client=${client} now=${now} />`,
    notes: () => html`<${NotesSection} w=${w} client=${client} now=${now} />`,
  };
  /** @param {string} sid */
  const render = sid => (show(sid) ? section(sid, /** @type {any} */ (bodies)[sid]()) : null);
  const flagged = client.health && client.health.flagged && !client.health.coachAck;
  const tabs = TABS.map(t => ({ ...t, count: t.id === "fil" && pendingQ ? (pendingQ.ref && Array.isArray(pendingQ.ref.messageIds) ? pendingQ.ref.messageIds.length : 1) : t.id === "sante" && flagged ? 1 : null }));

  return [html`<div class=${`scroll ca-scope ca-fiche${barName ? " ca-bar-name" : ""}`} ref=${rootRef} key="fiche">
    <${TopBar} title=${name} fallback=${`${base}/eleves`}
      right=${html`<${IconButton} icon="message-circle" label=${`Écrire à ${first}`} onClick=${write} />
        <${IconButton} icon="ellipsis" label="Plus d'actions" onClick=${() => { haptic("tap"); setMenu(true); }} />`} />
    <div class="page wide">
      <header class="ca-fhead">
        <${Avatar} person=${client} size="xl" presence=${live ? "live" : null} />
        <div class="grow stack" style="--gap:6px">
          <div class="h2 wrap-any ca-fname" ref=${nameRef}>${name}</div>
          ${client.goal && client.goal.label && html`<p class="sub wrap-any ca-goal"><${Icon} name="target" class="ca-inline" />${client.goal.label}</p>`}
          <div class="ca-chips">
            <${Badge} tone="accent">${LEVEL_LABEL[client.level] || "Essentiel"}<//>
            ${client.since && monthYear(client.since) && html`<span class="ca-pill">Suivi depuis ${monthYear(client.since)}</span>`}
            ${client.format && html`<span class="ca-pill">${FORMAT_LABEL[client.format] || ""}</span>`}
            ${(client.tags || []).slice(0, 4).map(t => html`<span key=${t} class="ca-pill">${t}</span>`)}
          </div>
        </div>
      </header>

      <div class=${`card pad ca-state t-${state.tone}`}>
        <div class="between" style="align-items:flex-start">
          <p class="ca-state-s wrap-any">${withoutLabel(state.sentence, state.label)}</p>
          <${Status} tone=${state.tone} icon=${state.icon} label=${state.label} />
        </div>
        ${state.detail && html`<p class="small sub wrap-any">${state.detail}</p>`}
        ${cycle && html`<p class="xs muted ca-cycle"><${Icon} name="circle-dot" class="ca-inline" />${cycle.label}</p>`}
      </div>

      ${paused && html`<${Notice} tone="info" icon="moon" title=${client.status === "termine" ? "Suivi terminé" : "Suivi en pause"}
        action=${html`<${Button} kind="secondary" icon="play" onClick=${() => setStatus("actif")}>Reprendre le suivi<//>`}>
        ${client.status === "termine" ? `Le suivi avec ${first} est terminé. Son historique reste consultable.` : `Rien n'est prévu pour ${first} et l'app ne relance pas pendant la pause.`}
      <//>`}
      ${notShared && html`<div class="ca-mt12"><${Notice} icon="lock">${notShared}<//></div>`}

      ${!wide && html`<div class="ca-ftabs"><${Tabs} label="Sections de la fiche" tabs=${tabs} active=${tab} onSelect=${select} /></div>`}

      <div class="ca-fcols">
        <div class="ca-fcol">${(wide ? LEFT : [tab]).filter(s => LEFT.includes(s)).map(render)}</div>
        <div class="ca-fcol">${(wide ? RIGHT : [tab]).filter(s => RIGHT.includes(s)).map(render)}</div>
      </div>
    </div>
  </div>`,
  menu && html`<div key="menu" class="ca-scope"><${Sheet} open=${true} onClose=${() => setMenu(false)} title=${first}>
    <div class="list plain ca-menu ca-scope">
      ${client.status === "actif" || !client.status
        ? html`<button type="button" class="row" onClick=${() => setStatus("en_pause")}><span class="tile neutral" aria-hidden="true"><${Icon} name="pause" /></span><span class="grow title">Mettre en pause le suivi</span></button>`
        : html`<button type="button" class="row" onClick=${() => setStatus("actif")}><span class="tile ok" aria-hidden="true"><${Icon} name="play" /></span><span class="grow title">Reprendre le suivi</span></button>`}
      ${canLog && html`<button type="button" class="row" onClick=${logLive}><span class="tile" aria-hidden="true"><${Icon} name="users" /></span>
        <span class="grow stack" style="--gap:2px"><span class="title">Noter une séance en présentiel</span><span class="subline">La séance du jour, faite avec toi.</span></span></button>`}
      <button type="button" class="row" onClick=${() => { setMenu(false); nav.go(`${base}/programme/${encodeURIComponent((programFor(w, client.id) || { id: "" }).id)}`); }} disabled=${!programFor(w, client.id)}>
        <span class="tile" aria-hidden="true"><${Icon} name="pencil" /></span><span class="grow title">Modifier son programme</span></button>
      <div class="ca-menu-link"><${LinkButton} href=${wa} kind="secondary" block=${true} icon="external-link" label=${`Continuer sur WhatsApp avec ${first} (nouvel onglet)`}>Continuer sur WhatsApp<//></div>
      <p class="xs muted ca-menu-note">WhatsApp s'ouvre sans numéro : choisis ${first} dans tes contacts.</p>
    </div>
  <//></div>`];
}
