// @ts-check
/* Séances (`…/seances`) : la semaine en un coup d'œil, ce qui vient, puis deux lignes qui ouvrent le reste : « Mon programme »
   (`seances/programme` : le mot du coach, chaque séance avec ses charges préparées, ce qui a changé) et « Historique »
   (`seances/historique` : le détail de chaque séance passée). Noter ou corriger un jour passé : dans « ⋯ », ou en touchant le jour.
   Un jour sans séance est « Pas faite », en gris : jamais une croix (EQ-18, ED-18) ; un jour de repos ne dit rien de plus que sa
   date ; avant la toute première séance, rien n'était commencé : un jour passé sans séance reste neutre et le compteur dit ce
   qui reste possible (EN-14). */
import { html, useState, useRef, useEffect, Fragment } from "../../lib/html.js";
import { useWorld, useNow } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { plural, cap, joinFr } from "../../lib/format.js";
import { fmtDayRel, fmtShort, fmtDuration, weekday, dayName, dayShort, diffDays } from "../../lib/dates.js";
import * as E from "../../engine/index.js";
import { Button, Card, Empty, List, PageHead, Row, TopBar } from "../../ui/components.js";
import { More } from "../../ui/more.js";
import { Icon } from "../../ui/icons.js";
import { StepRing } from "../../ui/ring.js";
import { linked } from "../../ui/linked.js";
import { MeButton } from "./me-button.js";
import { SessionPreviewSheet, FreeSheet } from "./sessions-sheets.js";
import { PastEntry, usePastFlow } from "./past-day.js";
import { countRecords, setText, sessionAbout, lowerFirst } from "./session-plan.js";
import { MoveAsk, useMoveFlow } from "./move-entry.js";
import { FIRST_OFFER_SHORT, planCount, versionOf, shortWords, planOn } from "./first-offer.js";
import { ChangesSheet, changesOf } from "./today-parts.js";
import { markSeenIds } from "./seen.js";
import { waitSaid } from "./talk-words.js";
import { NB } from "./settings-words.js";

/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Program} Program */
/** @typedef {ReturnType<typeof E.sessionList>[number]} HistEntry */
/** @typedef {ReturnType<typeof E.freeList>[number]} FreeEntry */
/** Une ligne d'historique : une séance, ou des séries hors programme (dictées, notées hors séance). */
/** @typedef {{ kind: 'seance', at: number, h: HistEntry } | { kind: 'libre', at: number, f: FreeEntry }} HistRow */

const cx = (/** @type {any[]} */ ...a) => a.filter(Boolean).join(" ");

/** Statut d'un jour de la semaine : icône + mot (jamais la couleur seule). */
const DAY_STATUS = {
  faite: { icon: "circle-check", word: "Faite", tone: "ok" },
  // Jour passé sans séance : un rond gris et « Pas faite », factuel ; pas de croix ni d'orange qui culpabilisent.
  manquee: { icon: "circle-dot", word: "Pas faite", tone: "rest" },
  prevue: { icon: "calendar", word: "Prévue", tone: "plan" },
  repos: { icon: "moon", word: "Repos", tone: "rest" },
  aujourdhui: { icon: "circle-play", word: "À faire", tone: "today" },
};

/**
 * La semaine tient sur une rangée tant que chaque mot (« Prévue », « Arrêtée », « Suggérée »…) tient en entier dans sa
 * case ; sinon (iPhone SE, grande taille de texte) elle passe sur deux rangées (4 + 3), jamais un mot coupé en deux
 * (NC-10). Mesuré sur l'écran, quand la largeur ou les mots changent. Renvoie le `ref` à poser sur `.sa-week`.
 * @returns {(el: HTMLElement|null) => void}
 */
function useWeekFit() {
  const st = useRef(/** @type {{ el: HTMLElement|null, ro: ResizeObserver|null, mo: MutationObserver|null, ref: ((el: HTMLElement|null) => void)|null }} */ ({ el: null, ro: null, mo: null, ref: null }));
  const s = st.current;
  if (!s.ref) {
    const fit = () => {
      const el = s.el;
      if (!el) return;
      el.classList.remove("two-rows");
      const over = [...el.querySelectorAll(".sa-wd-w")].some(x => x.scrollWidth > x.clientWidth + 0.5);
      el.classList.toggle("two-rows", over);
    };
    s.ref = el => {
      if (el === s.el) return;
      s.ro?.disconnect(); s.mo?.disconnect(); s.ro = null; s.mo = null;
      s.el = el;
      if (!el) return;
      fit();
      if (typeof ResizeObserver === "function") { s.ro = new ResizeObserver(fit); s.ro.observe(el.parentElement || el); }
      s.mo = new MutationObserver(fit);
      s.mo.observe(el, { childList: true, subtree: true, characterData: true });
    };
  }
  useEffect(() => () => { st.current.ref?.(null); }, []);
  return /** @type {(el: HTMLElement|null) => void} */ (s.ref);
}

/**
 * Ce qu'affiche un jour de la semaine. Une séance arrêtée en route ou restée ouverte n'est pas « Faite » (EQ-17) :
 * « Arrêtée » ou « Pas finie », même si ses séries comptent. Avant la toute première séance (agenda : `before`), rien
 * n'était commencé : un jour passé sans séance est un repos, jamais « Pas faite » (EN-14). Séance en présentiel que
 * personne n'a notée (`absent`) : « Pas notée », l'app ne sait pas si elle a eu lieu.
 * Jour excusé (moteur, excused.js) : « Malade », ou « Repos » quand l'app a dit de ne pas s'entraîner (RE-12).
 * @param {{ status: string, inProgress?: boolean, sick?: boolean, stop?: string, abandoned?: boolean, unfinished?: boolean, before?: boolean, absent?: boolean }} d
 * @returns {{ icon: string, word: string, tone: string }}
 */
export function dayStatus(d) {
  if (d.inProgress) return { icon: "circle-play", word: "En cours", tone: "today" };
  if (d.before && d.status === "manquee") return DAY_STATUS.repos;
  if (d.sick && d.status !== "faite") return { icon: "heart", word: d.stop ? "Repos" : "Malade", tone: "rest" };
  if (d.absent) return { icon: "circle-dot", word: "Pas notée", tone: "rest" };
  if (d.status === "faite" && d.unfinished) return { icon: "circle-pause", word: "Pas finie", tone: "rest" };
  if (d.status === "faite" && d.abandoned) return { icon: "circle-pause", word: "Arrêtée", tone: "rest" };
  return DAY_STATUS[/** @type {keyof typeof DAY_STATUS} */ (d.status)] || DAY_STATUS.repos;
}

/**
 * Le compteur de la semaine (EN-14). Avant la toute première séance, un jour passé sans séance ne compte pas (`before` :
 * rien n'était commencé) et la première séance proposée dès aujourd'hui un jour de repos (agenda : `today.first`)
 * compte : « 0 séance sur 2 possibles ». Sinon, les mots communs à Séances, au Bilan et à Progrès (« 1 séance sur 3 »).
 * `of` : le total de la barre de progression.
 * @param {{ kind: string, optional?: boolean, before?: boolean }[]} week @param {number} done @param {boolean} firstToday
 * @returns {{ text: string, of: number }}
 */
export function weekCount(week, done, firstToday) {
  // La règle vit dans le moteur (`E.weekCount`), la même pour la fiche du coach (NC-05).
  const r = E.weekCount(week, done, firstToday);
  return { text: r.text, of: r.of };
}

/**
 * À côté de « Cette semaine » : « 1 séance sur 3 » ; rien de fait encore : ce qui est prévu, jamais un « 0 ».
 * @param {{ text: string, of: number, done: number, possible: boolean, unsaid?: number }} g compte du moteur (`E.weekGoal`)
 */
export const weekSaid = g => (g.done > 0 || g.of < 1 || g.unsaid ? g.text : `${plural(g.of, "séance")} ${g.possible ? "possible" : "prévue"}${g.of > 1 ? "s" : ""}`);

/** Les pages de Séances, et leur titre. @type {Record<string, string>} */
const PARTS = { programme: "Mon programme", historique: "Historique" };

/** @param {{ base: string, mode: 'demo'|'suivi'|'solo', part?: string }} props `part` : la page ouverte (« programme »…), vide pour la semaine */
export function SessionsView({ base, mode, part = "" }) {
  const w = useWorld();
  const nav = useNav();
  const now = useNow(60000);
  // Aperçu d'une séance : `date` quand elle est prévue un jour précis (« Pas possible jeudi ? »).
  const [preview, setPreview] = useState(/** @type {{ id: string, date: string|null }|null} */ (null));
  const [free, setFree] = useState(/** @type {FreeEntry|null} */ (null));
  const [more, setMore] = useState(false), [changed, setChanged] = useState(false);
  const weekRef = useWeekFit();
  const me = w.clients.find(c => c.id === w.me.clientId) || null;
  const flow = useMoveFlow({ w, me, now, base, mode });
  // Détail d'une séance passée, et noter ou corriger un jour passé (VE-12) : les feuilles vivent dans past-day.js.
  const past = usePastFlow({ w, me, now, base, mode });
  const openHist = (/** @type {HistEntry} */ h) => past.openLog(h.log.id);
  // `?jour=2026-12-23` (« Ajouter les chiffres », depuis la dictée) : la séance de ce jour-là s'ouvre d'emblée.
  const asked = nav.params.jour;
  useEffect(() => {
    if (!me || !asked) return;
    nav.go(`${base}/seances`, { replace: true });
    if (E.pastSessions(w, me.id, asked, now).ok) past.openLate(asked);
    else if (past.days.includes(asked)) past.openDay(asked);
  }, [asked]);
  if (!me) {
    return html`<div class="scroll"><div class="page"><${PageHead} title="Séances" />
      <${Empty} icon="user" title="Aucun profil élève" text="Choisis un élève dans le menu de la démo." /></div></div>`;
  }
  const program = E.programFor(w, me.id);
  const days = E.daysOf(w, me.id) || {};
  const today = E.todayOf(me, now);
  const ag = program && program.sessions.length ? E.agendaFor(w, me.id, now) : null;
  const history = E.sessionList(days, 60, program);
  const frees = E.freeList(days, 60);
  const rows = mergeHistory(history, frees);
  const coach = mode !== "solo" ? w.coach : null;
  const long = rows.length > 9, shown = more || !long ? rows : rows.slice(0, 8);
  /** La séance d'un jour passé (celle de l'agenda, même restée ouverte). @param {{date: string, logId?: string}} d */
  const histOf = d => (d.logId && history.find(h => h.log.id === d.logId)) || history.find(h => h.date === d.date && h.log.status !== "en_cours") || null;
  const coachNotes = program && typeof program.notes === "string" ? program.notes.trim() : "";

  /**
   * Un jour de la semaine : séance faite → son détail ; à venir → aperçu ; aujourd'hui → séance ; un jour passé (pas faite,
   * pas finie, repos) → sa feuille, pour noter ou corriger ce qui manque (VE-12).
   * @param {any} d
   */
  const openDay = d => {
    if (past.days.includes(d.date) && (d.status !== "faite" || d.unfinished || !histOf(d))) { past.openDay(d.date); return; }
    if (d.status === "faite") { const h = histOf(d); if (h) openHist(h); return; }
    if (d.date === today && d.kind === "seance") { nav.go(`${base}/seance/aujourdhui`); return; }
    if (d.sessionId) setPreview({ id: d.sessionId, date: d.kind === "seance" && d.date >= today ? d.date : null });
  };

  const week = ag ? ag.week : [];
  // Première séance proposée dès aujourd'hui, un jour de repos (moteur : `today.first`) : la même phrase qu'Aujourd'hui.
  const offer = ag && ag.today.first && ag.next ? ag.next : null;
  // L'objectif de la semaine : calculé dans le moteur, le même que sur la fiche du coach (NC-05).
  const count = E.weekGoal(w, me.id, now);
  // À venir : la version prévue ce jour-là (découverte, express, séance douce) avec les chiffres du moteur, ceux
  // d'Aujourd'hui (EN-07) ; la séance entière dit ce qu'elle travaille et sa durée.
  const upcoming = (ag ? upcomingOf(ag, today) : []).map(u => {
    const p = planOn(w, me, u, now);
    return { ...u, plan: p && (p.express || p.mode === "legere") ? p : null, minutes: p ? p.minutes : E.usualMinutes(w, me.id, u.sessionId || "", now), offered: !!offer && u.date === offer.date };
  });
  // La séance qui se fera d'abord en version découverte : le programme le dit aussi sous elle (« 40 min » sinon).
  const discovery = upcoming.find(u => u.plan && u.plan.discovery) || null;
  const waiting = waitSaid(w, me);

  const changes = ag ? changesOf(w, me, now, ag) : [], here = PARTS[part] ? part : "";
  const openChanges = () => { markSeenIds(w, me.id, "change", changes.map(r => r.decision.id)); setChanged(true); };
  /** @param {string} id */
  const open = id => nav.go(`${base}/seances/${id}`);

  /** Un jour de la semaine : sa date, et ce qui s'y passe quand il s'y passe quelque chose. @param {any} d */
  const dayCell = d => {
    // Rythme libre : « Suggérée », le même mot que chez le coach (E.plannedWord).
    const st = d.status === "prevue" ? { ...dayStatus(d), word: E.plannedWord(ag && ag.schedule.mode) } : dayStatus(d), isToday = d.date === today, rest = st === DAY_STATUS.repos;
    // Jour d'avant la première séance : un repos, rien à ouvrir ; un jour passé s'ouvre toujours (VE-12).
    const can = past.days.includes(d.date) || (d.status === "faite" ? !!histOf(d) : !!d.sessionId && !d.before);
    const what = d.before ? "" : isToday && offer ? `, ${FIRST_OFFER_SHORT}` : d.name ? `, ${d.name}` : "";
    const label = `${cap(dayName(weekday(d.date)))} ${Number(d.date.slice(8))}${isToday ? ", aujourd'hui" : ""} : ${st.word}${what}`;
    const inside = html`<span class="sa-wd-k" aria-hidden="true">${dayShort(weekday(d.date)).slice(0, 3)}</span>
      <span class="sa-wd-n tnum" aria-hidden="true">${Number(d.date.slice(8))}</span>
      <span class=${cx("sa-wd-ico", rest && "none")} aria-hidden="true">${!rest && html`<${Icon} name=${st.icon} size=${18} />`}</span>
      <span class="sa-wd-w" aria-hidden="true">${rest ? "" : st.word}</span>`;
    const cls = cx("sa-wd", st.tone, isToday && "today");
    return html`<div role="listitem" key=${d.date} class="sa-wd-cell">
      ${can ? html`<button type="button" class=${cls} aria-label=${label} onClick=${() => openDay(d)}>${inside}</button>` : html`<div class=${cls}><span class="sr-only">${label}</span>${inside}</div>`}
    </div>`;
  };

  /** Une séance à venir : son jour, ce qu'elle travaille, sa durée (« Corps entier · 40 min » : « Séance B » ne dit rien, ED-26). @param {(typeof upcoming)[number]} u */
  const nextRow = u => {
    // Version découverte, express ou douce : ses chiffres à elle, ceux d'Aujourd'hui, jamais la durée de la séance entière.
    // La toute première, possible dès aujourd'hui : le jour et la durée ; « version courte » se lit sur sa carte d'Aujourd'hui.
    const about = u.plan ? (u.offered ? planCount(u.plan) : `${lowerFirst(versionOf(u.plan))} · ${planCount(u.plan)}`)
      : u.express ? "version courte"
      : sessionAbout(program && Array.isArray(program.sessions) ? program.sessions.find(s => s && s.id === u.sessionId) : null, u.minutes);
    // Proposée dès aujourd'hui (première séance) : elle s'ouvre comme sur Aujourd'hui.
    const now_ = u.date === today || u.offered;
    return html`<button type="button" class="row" key=${u.date} onClick=${() => (now_ ? nav.go(`${base}/seance/aujourdhui`) : setPreview({ id: u.sessionId, date: u.date }))}>
      <span class=${cx("tile", now_ ? "" : "neutral")} aria-hidden="true"><${Icon} name=${now_ ? "play" : "calendar"} /></span>
      <span class="grow stack" style="--gap:2px">
        <span class="title wrap-any">${u.name}</span>
        <span class="subline">${cap(fmtDayRel(u.date, today))}${u.offered ? ", ou dès aujourd'hui" : ""}${about ? ` · ${about}` : ""}${u.optional ? " · si tu en as envie" : ""}</span>
      </span>
      <${Icon} name="chevron-right" class="chev" />
    </button>`;
  };

  const histText = [history.length ? plural(history.length, "séance") : "", frees.length ? `${frees.length} hors programme` : ""].filter(Boolean).join(", ");
  const none = !program || !program.sessions.length;

  const weekPage = () => html`<div class="page sa-sess">
    <${PageHead} title="Séances" right=${html`${!none && past.days.length > 0 && html`<${More} title="Séances" items=${[
      changes.length > 0 && { icon: "calendar-clock", label: "Ce qui a changé", sub: "Dans ton programme, ces derniers jours", onClick: openChanges },
      { icon: "pencil", label: "Noter ou corriger un jour passé", sub: "Séance, poids, repas, forme", onClick: () => past.openDay(past.days[0]) }]} />`}<${MeButton} base=${base} />`} />
    ${none
      ? html`<${Card} pad="l">
          <${Empty} icon="clipboard-list" title=${mode === "solo" ? "Choisis un programme" : "Ton programme arrive"}
            text=${mode === "solo" ? "Les plus adaptés à ton objectif sont en premier." : `${coach ? coach.firstName : "Ton coach"} le prépare. Tes séances apparaîtront ici.`}
            action=${mode === "solo" && html`<${Button} icon="arrow-right" onClick=${() => nav.go(`${base}/moi?voir=programme`)}>Choisir mon programme<//>`} />
        <//>`
      : html`<section class="section" aria-labelledby="sa-week-h">
          <div class="section-head"><h2 class="h3" id="sa-week-h">Cette semaine</h2><span class="gm-count">${count.done > 0 && html`<${StepRing} done=${count.done} of=${Math.max(count.of, count.done)} size=${26} width=${4} tone="leaf" />`}<span class="small tnum">${weekSaid(count)}</span></span></div>
          <${Card} class="sa-weekcard">
            <div class="sa-week" role="list" aria-label="Jours de la semaine" ref=${weekRef}>${week.map(dayCell)}</div>
            <${PastEntry} me=${me} w=${w} now=${now} days=${past.days} onLate=${past.openLate} />
          <//>
        </section>
        <section class="section" aria-labelledby="sa-next-h">
          <div class="section-head"><h2 class="h3" id="sa-next-h">À venir</h2></div>
          ${upcoming.length ? html`<div class="list">${upcoming.map(nextRow)}</div>`
            : html`<p class="small muted sa-p sa-pad">${ag && ag.today.paused ? ag.today.why : "Rien de prévu pour l'instant."}</p>`}
          ${waiting && html`<p class="small sub sa-p sa-pad">${waiting}</p>`}
        </section>`}
    ${(!none || rows.length > 0) && html`<section class="section">
      <${List}>
        ${!none && program && html`<${Row} icon="clipboard-list" title="Mon programme" sub=${program.name} onClick=${() => open("programme")} />`}
        ${rows.length > 0 && html`<${Row} icon="clock" tone="neutral" title="Historique" sub=${histText} onClick=${() => open("historique")} />`}
      <//>
    </section>`}
  </div>`;

  const programPage = () => (none || !program ? weekPage() : html`<div class="page wrap-rows">
    <div class="sa-proghead"><h2 class="h2 wrap-any">${program.name}</h2><p class="sub">${scheduleText(program)}</p></div>
    ${coachNotes && html`<${Card} class="sa-prognotes">
      <div class="eyebrow">${coach ? `Le mot ${E.deNom(coach.firstName)}` : "Notes du programme"}</div>
      <p class="pre wrap-any sa-pre-notes mt4">${linked(coachNotes)}</p>
    <//>`}
    <section class="section" aria-label="Les séances du programme">
      <div class="list">
        ${program.sessions.map(s => {
          // Ce qu'elle travaille et sa durée un jour ordinaire, telle qu'elle se fera (matériel, zones à ménager, ELV-01) ;
          // ses exercices se lisent dans l'aperçu, à un toucher (sans rien d'autre à dire : leur nombre, ici).
          const usual = E.usualPlan(w, me.id, s.id, now), mins = usual && usual.minutes ? `${usual.minutes} min` : "";
          return html`<button type="button" class="row" key=${s.id} onClick=${() => setPreview({ id: s.id, date: null })}>
            <span class="tile" aria-hidden="true"><${Icon} name="dumbbell" /></span>
            <span class="grow stack" style="--gap:2px">
              <span class="title wrap-any">${s.name}</span>
              <span class="subline">${[s.focus, s.focus && mins ? mins : usual ? planCount(usual) : ""].filter(Boolean).join(" · ")}</span>
              ${discovery && discovery.sessionId === s.id && html`<span class="subline">La première fois${NB}: ${shortWords(discovery.plan)}</span>`}
            </span>
            <${Icon} name="chevron-right" class="chev" />
          </button>`;
        })}
      </div>
    </section>
    ${(changes.length > 0 || mode === "solo") && html`<section class="section">
      <${List}>
        ${changes.length > 0 && html`<${Row} icon="calendar-clock" tone="neutral" title="Ce qui a changé" sub="Ces derniers jours" onClick=${openChanges} />`}
        ${mode === "solo" && html`<${Row} icon="repeat" tone="neutral" title="Changer de programme" sub="Ton historique est gardé." onClick=${() => nav.go(`${base}/moi?voir=programme`)} />`}
      <//>
    </section>`}
  </div>`);

  const historyPage = () => html`<div class="page wrap-rows">
    ${rows.length
      ? html`<section class="section" aria-label="Séances passées">
          <div class="section-head"><h2 class="h3">${histText}</h2></div>
          <div class="list">
            ${shown.map(r => r.kind === "libre"
              ? html`<button type="button" class="row" key=${`libre:${r.f.entry.id}`} onClick=${() => setFree(r.f)}>
                  <span class="tile neutral" aria-hidden="true"><${Icon} name="dumbbell" /></span>
                  <span class="grow stack" style="--gap:2px">
                    <span class="title wrap-any">${r.f.name}</span>
                    <span class="subline tnum wrap-any">${freeLine(r.f, today)}</span>
                  </span>
                  <${Icon} name="chevron-right" class="chev" />
                </button>`
              : html`<button type="button" class="row" key=${r.h.log.id} onClick=${() => openHist(r.h)}>
                  <span class=${cx("tile", r.h.log.status === "faite" ? "ok" : r.h.log.status === "en_cours" ? "info" : "neutral")} aria-hidden="true">
                    <${Icon} name=${r.h.log.status === "faite" ? "circle-check" : r.h.log.status === "en_cours" ? "circle-play" : "circle-pause"} /></span>
                  <span class="grow stack" style="--gap:2px">
                    <span class="hstack wrap" style="--gap:4px 8px"><span class="title wrap-any">${r.h.name}</span>
                      ${countRecords(r.h.log.sets) > 0 && html`<span class="sa-pr sm"><${Icon} name="trophy" />${countRecords(r.h.log.sets) > 1 ? `${countRecords(r.h.log.sets)} records` : "Record"}</span>`}</span>
                    <span class="subline tnum wrap-any">${histLine(r.h, today, E.notedBy(w, r.h.log))}</span>
                  </span>
                  <${Icon} name="chevron-right" class="chev" />
                </button>`)}
          </div>
          ${long && html`<${Button} kind="ghost" block class="mt8" onClick=${() => setMore(!more)}>${more ? "Voir moins" : `Voir tout (${rows.length})`}<//>`}
        </section>`
      : html`<${Card}><${Empty} icon="dumbbell" title="Pas encore de séance" text="Tes séances apparaîtront ici, avec tes séries et tes records." /><//>`}
  </div>`;

  return html`<${Fragment}>
    <div class="scroll">
      ${here && html`<${TopBar} title=${PARTS[here]} fallback=${`${base}/seances`} />`}
      ${here === "programme" ? programPage() : here === "historique" ? historyPage() : weekPage()}
    </div>
    ${changed && changes.length > 0 && html`<${ChangesSheet} me=${me} w=${w} now=${now} list=${changes} onLate=${past.openLate} onClose=${() => setChanged(false)} />`}
    ${preview && html`<${SessionPreviewSheet} base=${base} me=${me} w=${w} sessionId=${preview.id} now=${now} onClose=${() => setPreview(null)}
      onLate=${!preview.date || preview.date === today ? () => { const id = preview.id; setPreview(null); past.openLate(today, undefined, id); } : null}
      aside=${preview.date && html`<${MoveAsk} w=${w} me=${me} date=${preview.date} now=${now} hasCoach=${flow.hasCoach}
        onOpen=${(/** @type {string} */ d) => { setPreview(null); flow.open(d); }} />`} />`}
    ${flow.sheets}
    ${past.sheets}
    ${free && html`<${FreeSheet} me=${me} entry=${free} onClose=${() => setFree(null)} />`}
  <//>`;
}

/**
 * Séances et séries hors programme dans un seul historique, la plus récente d'abord (par jour, puis par heure).
 * @param {HistEntry[]} history @param {FreeEntry[]} frees @returns {HistRow[]}
 */
export function mergeHistory(history, frees) {
  /** @type {(HistRow & {date: string})[]} */
  const rows = [
    ...history.map(h => ({ kind: /** @type {const} */ ("seance"), date: h.date, at: h.log.startedAt || 0, h })),
    ...frees.map(f => ({ kind: /** @type {const} */ ("libre"), date: f.date, at: f.at || 0, f })),
  ];
  rows.sort((a, b) => (a.date === b.date ? b.at - a.at : a.date < b.date ? 1 : -1));
  return rows;
}

/** Une ligne hors programme : « Hier · Hors programme · 3 × 8 × 80 kg ». @param {FreeEntry} f @param {string} today */
function freeLine(f, today) {
  const when = diffDays(f.date, today) <= 6 ? cap(fmtDayRel(f.date, today)) : fmtShort(f.date);
  const sets = f.entry.sets;
  const same = sets.length > 1 && sets.every(x => setText(x) === setText(sets[0]));
  const what = same ? `${sets.length} × ${setText(sets[0])}` : sets.length === 1 ? setText(sets[0]) : plural(sets.length, "série");
  return [when, "hors programme", what].filter(Boolean).join(" · ");
}

/**
 * Une ligne d'historique : « Hier · 42 min · 15 séries » / « version courte » / « arrêtée en route » / « pas terminée » (restée
 * ouverte un jour passé). Durée : le temps actif ; notée par le coach, ou après coup, elle n'est pas connue : qui l'a notée
 * (`by`, V5C-06). Séries de travail seulement (`E.sessionList`, NE-06) : la mobilité se lit dans le détail, à un toucher.
 * @param {HistEntry} h @param {string} today @param {string} [by] `E.notedBy`
 */
export function histLine(h, today, by = "") {
  const when = diffDays(h.date, today) <= 6 ? cap(fmtDayRel(h.date, today)) : fmtShort(h.date);
  const status = h.log.status === "en_cours" ? (h.date < today ? "pas terminée" : "en cours") : h.log.status === "abandonnee" ? "arrêtée en route" : "";
  return [when, status, h.log.short ? "version courte" : "", by || (h.minutes ? fmtDuration(h.minutes) : ""), h.sets ? plural(h.sets, "série") : E.setsWords({ work: 0, warm: h.warm || 0 }, E.warmWord(h.log))].filter(Boolean).join(" · ");
}

/**
 * Séances à venir : aujourd'hui (si pas faite), le reste de la semaine, puis la suivante si la semaine est finie.
 * @param {ReturnType<typeof E.agendaFor>} ag @param {string} today
 */
function upcomingOf(ag, today) {
  /** @type {{date: string, sessionId: string, name: string, express?: boolean, discovery?: boolean, optional?: boolean}[]} */
  const out = [];
  for (const d of ag.week) {
    if (d.date < today || d.kind !== "seance" || !d.sessionId) continue;
    if (d.status === "faite" || d.status === "manquee") continue;
    out.push({ date: d.date, sessionId: d.sessionId, name: d.name || "Séance", express: d.express, discovery: d.discovery, optional: d.optional });
  }
  const nx = ag.next;
  if (nx && !out.some(u => u.date === nx.date)) {
    // Semaine suivante : sa version (découverte, express) vient de l'agenda complet.
    const d = ag.days.find(x => x.date === nx.date);
    out.push({ date: nx.date, sessionId: nx.sessionId, name: nx.name, express: !!(d && d.express), discovery: !!(d && d.discovery) });
  }
  return out.slice(0, 5);
}

/** Rythme du programme en mots. @param {Program} p */
function scheduleText(p) {
  const s = p.schedule;
  if (!s) return "";
  if (s.mode === "souple") return `${plural(s.perWeek, "séance")} par semaine`;
  const names = [...s.days].sort((a, b) => a - b).map(d => dayName(d));
  return names.length ? cap(joinFr(names)) : "";
}
