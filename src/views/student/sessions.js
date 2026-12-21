// @ts-check
/* Séances (`…/seances`) : la semaine en un coup d'œil (icône + mot par jour), ce qui vient, le programme (le mot du
   coach sur le programme, l'aperçu de chaque séance avec les charges préparées) et l'historique (détail de chaque
   séance passée). Un jour sans séance est « Pas faite », en gris : jamais une croix (EQ-18, ED-18). */
import { html, useState, Fragment } from "../../lib/html.js";
import { useWorld, useNow } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { plural, cap, joinFr } from "../../lib/format.js";
import { fmtDayRel, fmtShort, fmtDuration, weekday, dayName, dayShort, diffDays } from "../../lib/dates.js";
import * as E from "../../engine/index.js";
import { sessionMinutes } from "../../domain/program.js";
import { Button, Card, Empty, PageHead, ProgressBar } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { SessionPreviewSheet, HistorySheet, FreeSheet } from "./sessions-sheets.js";
import { countRecords, setText, sessionAbout, sessionsDoneText } from "./session-plan.js";
import { MoveAsk, useMoveFlow } from "./move-entry.js";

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
 * Ce qu'affiche un jour de la semaine. Une séance arrêtée en route ou restée ouverte n'est pas « Faite » (EQ-17) :
 * « Arrêtée » ou « Pas finie », même si ses séries comptent.
 * @param {{ status: string, inProgress?: boolean, sick?: boolean, abandoned?: boolean, unfinished?: boolean }} d
 * @returns {{ icon: string, word: string, tone: string }}
 */
export function dayStatus(d) {
  if (d.inProgress) return { icon: "circle-play", word: "En cours", tone: "today" };
  if (d.sick && d.status !== "faite") return { icon: "heart", word: "Malade", tone: "rest" };
  if (d.status === "faite" && d.unfinished) return { icon: "circle-pause", word: "Pas finie", tone: "rest" };
  if (d.status === "faite" && d.abandoned) return { icon: "circle-pause", word: "Arrêtée", tone: "rest" };
  return DAY_STATUS[/** @type {keyof typeof DAY_STATUS} */ (d.status)] || DAY_STATUS.repos;
}

/** @param {{ base: string, mode: 'demo'|'solo' }} props */
export function SessionsView({ base, mode }) {
  const w = useWorld();
  const nav = useNav();
  const now = useNow(60000);
  // Aperçu d'une séance : `date` quand elle est prévue un jour précis (« Pas possible jeudi ? »).
  const [preview, setPreview] = useState(/** @type {{ id: string, date: string|null }|null} */ (null));
  const [hist, setHist] = useState(/** @type {HistEntry|null} */ (null));
  const [free, setFree] = useState(/** @type {FreeEntry|null} */ (null));
  const [more, setMore] = useState(false);
  const me = w.clients.find(c => c.id === w.me.clientId) || null;
  const flow = useMoveFlow({ w, me, now, base, mode });
  if (!me) {
    return html`<div class="scroll"><div class="page"><${PageHead} title="Séances" />
      <${Empty} icon="user" title="Aucun profil élève" text="Choisis un élève dans le menu de la démo." /></div></div>`;
  }
  const program = E.programFor(w, me.id);
  const days = E.daysOf(w, me.id) || {};
  const today = E.todayOf(me, now);
  const ag = program && program.sessions.length ? E.agendaFor(w, me.id, now) : null;
  const history = E.sessionList(days, 60);
  const frees = E.freeList(days, 60);
  const rows = mergeHistory(history, frees);
  const coach = mode === "demo" ? w.coach : null;
  const shown = more ? rows : rows.slice(0, 8);
  /** La séance d'un jour passé (celle de l'agenda, même restée ouverte). @param {{date: string, logId?: string}} d */
  const histOf = d => (d.logId && history.find(h => h.log.id === d.logId)) || history.find(h => h.date === d.date && h.log.status !== "en_cours") || null;
  const coachNotes = program && typeof program.notes === "string" ? program.notes.trim() : "";

  /** Un jour de la semaine : séance faite → détail ; à venir → aperçu ; aujourd'hui → séance. @param {any} d */
  const openDay = d => {
    if (d.status === "faite") { const h = histOf(d); if (h) setHist(h); return; }
    if (d.date === today && d.kind === "seance") { nav.go(`${base}/seance/aujourdhui`); return; }
    if (d.sessionId) setPreview({ id: d.sessionId, date: d.kind === "seance" && d.date >= today ? d.date : null });
  };

  const week = ag ? ag.week : [];
  const planned = week.filter(d => d.kind === "seance" && !d.optional).length;
  // Ce qui compte : la règle du Bilan et de Progrès (une séance arrêtée ou laissée ouverte compte dès sa première série ;
  // celle en cours aujourd'hui, pas encore), P2-4.
  const done = week.length ? E.sessionsCounted(days, week[0].date, week[week.length - 1].date, today) : 0;
  const upcoming = ag ? upcomingOf(ag, today) : [];

  return html`<${Fragment}>
    <div class="scroll">
      <div class="page wide sa-sess">
        <${PageHead} eyebrow=${program ? program.name : ""} title="Séances" />
        ${!program || !program.sessions.length
          ? html`<${Card} pad="l">
              <${Empty} icon="clipboard-list" title=${mode === "solo" ? "Choisis un programme" : "Ton programme arrive"}
                text=${mode === "solo" ? "Quelques questions, et ton assistant te propose un programme adapté." : `${coach ? coach.firstName : "Ton coach"} le prépare. Tes séances apparaîtront ici.`}
                action=${mode === "solo" && html`<${Button} icon="arrow-right" onClick=${() => nav.go(`${base}/moi`)}>Choisir mon programme<//>`} />
            <//>`
          : html`<div class="sa-sess-grid">
              <div class="sa-sess-main">
                <section class="section" aria-labelledby="sa-week-h">
                  <div class="section-head"><h2 class="h3" id="sa-week-h">Cette semaine</h2>
                    <span class="small muted tnum">${planned > 0 || done > 0 ? sessionsDoneText(done, planned) : ""}</span></div>
                  <${Card} class="sa-weekcard">
                    <div class="sa-week" role="list" aria-label="Jours de la semaine">
                      ${week.map(d => {
                        // Rythme libre : « Suggérée », le même mot que chez le coach (E.plannedWord).
                        const st = d.status === "prevue" ? { ...dayStatus(d), word: E.plannedWord(ag && ag.schedule.mode) } : dayStatus(d);
                        const isToday = d.date === today;
                        const can = d.status === "faite" ? !!histOf(d) : !!d.sessionId;
                        const label = `${cap(dayName(weekday(d.date)))} ${Number(d.date.slice(8))}${isToday ? ", aujourd'hui" : ""} : ${st.word}${d.name ? `, ${d.name}` : ""}`;
                        return html`<div role="listitem" key=${d.date} class="sa-wd-cell">
                          <button type="button" class=${cx("sa-wd", st.tone, isToday && "today")} disabled=${!can} aria-label=${label}
                              onClick=${() => openDay(d)}>
                            <span class="sa-wd-k" aria-hidden="true">${dayShort(weekday(d.date)).slice(0, 3)}</span>
                            <span class="sa-wd-n tnum" aria-hidden="true">${Number(d.date.slice(8))}</span>
                            <span class="sa-wd-ico" aria-hidden="true"><${Icon} name=${st.icon} size=${18} /></span>
                            <span class="sa-wd-w" aria-hidden="true">${st.word}</span>
                          </button>
                        </div>`;
                      })}
                    </div>
                    ${planned > 0 && html`<div class="sa-week-bar"><${ProgressBar} value=${done / planned} tone="ok" label="Séances faites cette semaine" /></div>`}
                  <//>
                </section>

                <section class="section" aria-labelledby="sa-next-h">
                  <div class="section-head"><h2 class="h3" id="sa-next-h">À venir</h2></div>
                  ${upcoming.length
                    ? html`<div class="list">
                        ${upcoming.map(u => {
                          // Ce que la séance travaille et sa durée (« Corps entier · 40 min ») : « Séance B » ne dit rien (ED-26).
                          // Version express : la durée du programme serait fausse, on ne dit que « version express ».
                          const about = u.express ? "" : sessionAbout(program && Array.isArray(program.sessions) ? program.sessions.find(s => s && s.id === u.sessionId) : null);
                          return html`<button type="button" class="row" key=${u.date}
                            onClick=${() => (u.date === today ? nav.go(`${base}/seance/aujourdhui`) : setPreview({ id: u.sessionId, date: u.date }))}>
                          <span class=${cx("tile", u.date === today ? "" : "neutral")} aria-hidden="true"><${Icon} name=${u.date === today ? "play" : "calendar"} /></span>
                          <span class="grow stack" style="--gap:2px">
                            <span class="title clamp1">${u.name}</span>
                            <span class="subline">${cap(fmtDayRel(u.date, today))}${about ? ` · ${about}` : ""}${u.discovery ? " · version découverte" : u.express ? " · version express" : ""}${u.optional ? " · si tu en as envie" : ""}</span>
                          </span>
                          <${Icon} name="chevron-right" class="chev" />
                        </button>`;
                        })}
                      </div>`
                    : html`<p class="small muted sa-p sa-pad">Rien de prévu pour l'instant.</p>`}
                </section>

                <section class="section" aria-labelledby="sa-prog-h">
                  <div class="section-head"><h2 class="h3" id="sa-prog-h">Ton programme</h2><span class="small muted">${scheduleText(program)}</span></div>
                  ${coachNotes && html`<${Card} class="sa-prognotes">
                    <div class="eyebrow">${coach ? `Le mot de ${coach.firstName} sur ton programme` : "Notes du programme"}</div>
                    <p class="pre wrap-any sa-pre-notes mt4">${coachNotes}</p>
                  <//>`}
                  <div class=${cx("list", coachNotes && "mt12")}>
                    ${program.sessions.map(s => {
                      const n = s.blocks.reduce((k, b) => k + (b.type === "texte" ? 0 : b.items.length), 0);
                      const mins = sessionMinutes(s);
                      return html`<button type="button" class="row" key=${s.id} onClick=${() => setPreview({ id: s.id, date: null })}>
                        <span class="tile" aria-hidden="true"><${Icon} name="dumbbell" /></span>
                        <span class="grow stack" style="--gap:2px">
                          <span class="title clamp1">${s.name}</span>
                          <span class="subline">${[s.focus, mins ? `${mins} min` : "", plural(n, "exercice")].filter(Boolean).join(" · ")}</span>
                        </span>
                        <${Icon} name="chevron-right" class="chev" />
                      </button>`;
                    })}
                  </div>
                </section>
              </div>

              <div class="sa-sess-side">
                <section class="section" aria-labelledby="sa-hist-h">
                  <div class="section-head"><h2 class="h3" id="sa-hist-h">Historique</h2>${rows.length > 0 && html`<span class="small muted tnum">${[history.length ? plural(history.length, "séance") : "", frees.length ? `${frees.length} hors programme` : ""].filter(Boolean).join(" · ")}</span>`}</div>
                  ${rows.length
                    ? html`<div class="list">
                        ${shown.map(r => r.kind === "libre"
                          ? html`<button type="button" class="row" key=${`libre:${r.f.entry.id}`} onClick=${() => setFree(r.f)}>
                              <span class="tile neutral" aria-hidden="true"><${Icon} name="dumbbell" /></span>
                              <span class="grow stack" style="--gap:2px">
                                <span class="title clamp1">${r.f.name}</span>
                                <span class="subline tnum clamp2">${freeLine(r.f, today)}</span>
                              </span>
                              <${Icon} name="chevron-right" class="chev" />
                            </button>`
                          : html`<button type="button" class="row" key=${r.h.log.id} onClick=${() => setHist(r.h)}>
                              <span class=${cx("tile", r.h.log.status === "faite" ? "ok" : r.h.log.status === "en_cours" ? "info" : "neutral")} aria-hidden="true">
                                <${Icon} name=${r.h.log.status === "faite" ? "circle-check" : r.h.log.status === "en_cours" ? "circle-play" : "circle-pause"} /></span>
                              <span class="grow stack" style="--gap:2px">
                                <span class="title clamp1">${r.h.name}</span>
                                <span class="subline tnum clamp2">${histLine(r.h, today)}</span>
                              </span>
                              ${countRecords(r.h.log.sets) > 0 && html`<span class="sa-pr sm"><${Icon} name="trophy" />${countRecords(r.h.log.sets) > 1 ? `${countRecords(r.h.log.sets)} records` : "Record"}</span>`}
                              <${Icon} name="chevron-right" class="chev" />
                            </button>`)}
                      </div>
                      ${rows.length > 8 && html`<${Button} kind="ghost" block class="mt8" onClick=${() => setMore(!more)}>${more ? "Voir moins" : `Voir tout (${rows.length})`}<//>`}`
                    : html`<${Card}><${Empty} icon="dumbbell" title="Pas encore de séance" text="Tes séances apparaîtront ici, avec tes séries et tes records." /><//>`}
                </section>
              </div>
            </div>`}
      </div>
    </div>
    ${preview && html`<${SessionPreviewSheet} base=${base} me=${me} w=${w} sessionId=${preview.id} now=${now} onClose=${() => setPreview(null)}
      aside=${preview.date && html`<${MoveAsk} w=${w} me=${me} date=${preview.date} now=${now} hasCoach=${flow.hasCoach}
        onOpen=${(/** @type {string} */ d) => { setPreview(null); flow.open(d); }} />`} />`}
    ${flow.sheets}
    ${hist && html`<${HistorySheet} base=${base} me=${me} w=${w} entry=${hist} mode=${mode} onClose=${() => setHist(null)} />`}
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
 * Une ligne d'historique : « Hier · 42 min · 17 séries » / « arrêtée en route » / « pas terminée » (restée ouverte un
 * jour passé). Durée : le temps actif (`E.sessionList`). @param {HistEntry} h @param {string} today
 */
export function histLine(h, today) {
  const when = diffDays(h.date, today) <= 6 ? cap(fmtDayRel(h.date, today)) : fmtShort(h.date);
  const status = h.log.status === "en_cours" ? (h.date < today ? "pas terminée" : "en cours") : h.log.status === "abandonnee" ? "arrêtée en route" : "";
  return [when, status, h.minutes ? fmtDuration(h.minutes) : "", plural(h.sets, "série")].filter(Boolean).join(" · ");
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
  if (ag.next && !out.some(u => u.date === ag.next?.date)) out.push({ date: ag.next.date, sessionId: ag.next.sessionId, name: ag.next.name });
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
