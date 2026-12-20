// @ts-check
/* Séances (`…/seances`) : la semaine en un coup d'œil (icône + mot par jour), ce qui vient, le programme (aperçu de
   chaque séance avec les charges préparées) et l'historique (détail de chaque séance passée). */
import { html, useState, Fragment } from "../../lib/html.js";
import { useWorld, useNow } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { plural, cap, joinFr } from "../../lib/format.js";
import { fmtDayRel, fmtShort, fmtDuration, weekday, dayName, dayShort, diffDays } from "../../lib/dates.js";
import * as E from "../../engine/index.js";
import { sessionMinutes } from "../../domain/program.js";
import { Button, Card, Empty, PageHead, ProgressBar } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { SessionPreviewSheet, HistorySheet } from "./sessions-sheets.js";
import { countRecords } from "./session-plan.js";

/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Program} Program */
/** @typedef {ReturnType<typeof E.sessionList>[number]} HistEntry */

const cx = (/** @type {any[]} */ ...a) => a.filter(Boolean).join(" ");

/** Statut d'un jour de la semaine : icône + mot (jamais la couleur seule). */
const DAY_STATUS = {
  faite: { icon: "circle-check", word: "Faite", tone: "ok" },
  manquee: { icon: "circle-x", word: "Manquée", tone: "warn" },
  prevue: { icon: "calendar", word: "Prévue", tone: "plan" },
  repos: { icon: "moon", word: "Repos", tone: "rest" },
  aujourdhui: { icon: "circle-play", word: "À faire", tone: "today" },
};

/** @param {{ base: string, mode: 'demo'|'solo' }} props */
export function SessionsView({ base, mode }) {
  const w = useWorld();
  const nav = useNav();
  const now = useNow(60000);
  const [preview, setPreview] = useState(/** @type {string|null} */ (null));
  const [hist, setHist] = useState(/** @type {HistEntry|null} */ (null));
  const [more, setMore] = useState(false);
  const me = w.clients.find(c => c.id === w.me.clientId) || null;
  if (!me) {
    return html`<div class="scroll"><div class="page"><${PageHead} title="Séances" />
      <${Empty} icon="user" title="Aucun profil élève" text="Choisis un élève dans le menu de la démo." /></div></div>`;
  }
  const program = E.programFor(w, me.id);
  const days = E.daysOf(w, me.id) || {};
  const today = E.todayOf(me, now);
  const ag = program && program.sessions.length ? E.agendaFor(w, me.id, now) : null;
  const history = E.sessionList(days, 60);
  const coach = mode === "demo" ? w.coach : null;
  const shown = more ? history : history.slice(0, 8);
  /** @param {string} date */
  const histOf = date => history.find(h => h.date === date && h.log.status !== "en_cours") || null;

  /** Un jour de la semaine : séance faite → détail ; à venir → aperçu ; aujourd'hui → séance. @param {any} d */
  const openDay = d => {
    if (d.status === "faite") { const h = histOf(d.date); if (h) setHist(h); return; }
    if (d.date === today && d.kind === "seance") { nav.go(`${base}/seance/aujourdhui`); return; }
    if (d.sessionId) setPreview(d.sessionId);
  };

  const week = ag ? ag.week : [];
  const planned = week.filter(d => d.kind === "seance" && !d.optional).length;
  const done = week.filter(d => d.status === "faite").length;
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
                    <span class="small muted tnum">${done} sur ${Math.max(planned, done)} ${planned > 1 ? "séances" : "séance"}</span></div>
                  <${Card} class="sa-weekcard">
                    <div class="sa-week" role="list" aria-label="Jours de la semaine">
                      ${week.map(d => {
                        const st = d.inProgress ? { icon: "circle-play", word: "En cours", tone: "today" }
                          : d.sick && d.status !== "faite" ? { icon: "heart", word: "Malade", tone: "rest" }
                            : DAY_STATUS[/** @type {keyof typeof DAY_STATUS} */ (d.status)] || DAY_STATUS.repos;
                        const isToday = d.date === today;
                        const can = d.status === "faite" ? !!histOf(d.date) : !!d.sessionId;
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
                        ${upcoming.map(u => html`<button type="button" class="row" key=${u.date}
                            onClick=${() => (u.date === today ? nav.go(`${base}/seance/aujourdhui`) : setPreview(u.sessionId))}>
                          <span class=${cx("tile", u.date === today ? "" : "neutral")} aria-hidden="true"><${Icon} name=${u.date === today ? "play" : "calendar"} /></span>
                          <span class="grow stack" style="--gap:2px">
                            <span class="title clamp1">${u.name}</span>
                            <span class="subline">${cap(fmtDayRel(u.date, today))}${u.express ? " · version express" : ""}${u.optional ? " · si tu en as envie" : ""}</span>
                          </span>
                          <${Icon} name="chevron-right" class="chev" />
                        </button>`)}
                      </div>`
                    : html`<p class="small muted sa-p sa-pad">Rien de prévu pour l'instant.</p>`}
                </section>

                <section class="section" aria-labelledby="sa-prog-h">
                  <div class="section-head"><h2 class="h3" id="sa-prog-h">Ton programme</h2><span class="small muted">${scheduleText(program)}</span></div>
                  <div class="list">
                    ${program.sessions.map(s => {
                      const n = s.blocks.reduce((k, b) => k + (b.type === "texte" ? 0 : b.items.length), 0);
                      const mins = sessionMinutes(s);
                      return html`<button type="button" class="row" key=${s.id} onClick=${() => setPreview(s.id)}>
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
                  <div class="section-head"><h2 class="h3" id="sa-hist-h">Historique</h2>${history.length > 0 && html`<span class="small muted tnum">${plural(history.length, "séance")}</span>`}</div>
                  ${history.length
                    ? html`<div class="list">
                        ${shown.map(h => html`<button type="button" class="row" key=${h.log.id} onClick=${() => setHist(h)}>
                          <span class=${cx("tile", h.log.status === "faite" ? "ok" : h.log.status === "en_cours" ? "info" : "neutral")} aria-hidden="true">
                            <${Icon} name=${h.log.status === "faite" ? "circle-check" : h.log.status === "en_cours" ? "circle-play" : "circle-pause"} /></span>
                          <span class="grow stack" style="--gap:2px">
                            <span class="title clamp1">${h.name}</span>
                            <span class="subline tnum clamp1">${histLine(h, today)}</span>
                          </span>
                          ${countRecords(h.log.sets) > 0 && html`<span class="sa-pr sm"><${Icon} name="trophy" />${countRecords(h.log.sets) > 1 ? `${countRecords(h.log.sets)} records` : "Record"}</span>`}
                          <${Icon} name="chevron-right" class="chev" />
                        </button>`)}
                      </div>
                      ${history.length > 8 && html`<${Button} kind="ghost" block class="mt8" onClick=${() => setMore(!more)}>${more ? "Voir moins" : `Voir tout (${history.length})`}<//>`}`
                    : html`<${Card}><${Empty} icon="dumbbell" title="Pas encore de séance" text="Tes séances apparaîtront ici, avec tes séries et tes records." /><//>`}
                </section>
              </div>
            </div>`}
      </div>
    </div>
    ${preview && html`<${SessionPreviewSheet} base=${base} me=${me} w=${w} sessionId=${preview} now=${now} onClose=${() => setPreview(null)} />`}
    ${hist && html`<${HistorySheet} base=${base} me=${me} w=${w} entry=${hist} mode=${mode} onClose=${() => setHist(null)} />`}
  <//>`;
}

/** Une ligne d'historique : « Hier · 42 min · 17 séries » / « Arrêtée en route ». @param {HistEntry} h @param {string} today */
function histLine(h, today) {
  const when = diffDays(h.date, today) <= 6 ? cap(fmtDayRel(h.date, today)) : fmtShort(h.date);
  const status = h.log.status === "en_cours" ? "en cours" : h.log.status === "abandonnee" ? "arrêtée en route" : "";
  return [when, status, h.minutes ? fmtDuration(h.minutes) : "", plural(h.sets, "série")].filter(Boolean).join(" · ");
}

/**
 * Séances à venir : aujourd'hui (si pas faite), le reste de la semaine, puis la suivante si la semaine est finie.
 * @param {ReturnType<typeof E.agendaFor>} ag @param {string} today
 */
function upcomingOf(ag, today) {
  /** @type {{date: string, sessionId: string, name: string, express?: boolean, optional?: boolean}[]} */
  const out = [];
  for (const d of ag.week) {
    if (d.date < today || d.kind !== "seance" || !d.sessionId) continue;
    if (d.status === "faite" || d.status === "manquee") continue;
    out.push({ date: d.date, sessionId: d.sessionId, name: d.name || "Séance", express: d.express, optional: d.optional });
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
