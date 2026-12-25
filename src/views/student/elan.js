// @ts-check
/* L'élan : ce que l'élève a déjà fait, compris d'un coup d'œil. « Ma semaine » sur l'accueil, la page « Mon élan » dans Progrès (niveau,
   semaines d'affilée, paliers), et ce que la séance vient de rapporter, à la fin. Les règles du jeu vivent dans engine/game.js : rien ne se
   perd, personne n'est comparé à personne, et une séance courte vaut autant qu'une longue. */
import { html, useState } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { num, plural } from "../../lib/format.js";
import { fmtDayRel, dayShort, weekday } from "../../lib/dates.js";
import * as E from "../../engine/index.js";
import { Card, Collapsible } from "../../ui/components.js";
import { CountUp } from "../../ui/count-up.js";
import { Icon } from "../../ui/icons.js";
import { Ring, StepRing } from "../../ui/ring.js";

/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../engine/game.js").Mark} Mark */
/** @typedef {import("../../engine/game.js").Game} Game */
/** @typedef {import("../../engine/game.js").Gain} Gain */

const cx = (/** @type {any[]} */ ...a) => a.filter(Boolean).join(" ");

/** Le titre de la page, le même sur sa ligne dans Progrès. */
export const ELAN = "Mon élan";

/**
 * La semaine en deux mots : ce qu'il reste à faire tant que c'est possible, sinon ce qui est fait. Jamais un retard : quand les jours
 * manquent, on dit ce qui a été fait, ou qu'on repart lundi.
 * @param {{ of: number, done: number, ahead?: number }} g compte du moteur (`E.weekGoal`)
 */
export function weekTitle(g) {
  if (g.of > 0 && g.done >= g.of) return "Semaine complète";
  if (g.ahead) return `Encore ${plural(g.ahead, "séance")}`;
  return g.done ? `${plural(g.done, "séance")} cette semaine` : "On repart lundi";
}

/** Un jour de la semaine (agenda) en un point : fait, à faire aujourd'hui, prévu, ou rien. Un jour passé sans séance ne se montre pas du doigt. @param {any} d */
const dotOf = d => (d.inProgress || d.status === "aujourdhui" ? "now" : d.status === "faite" ? "done" : d.status === "prevue" ? "plan" : "");

/**
 * « Ma semaine », sur l'accueil : l'anneau des séances, les sept jours, les semaines d'affilée et le niveau. À partir de la première séance :
 * avant, il n'y a rien à montrer. Un toucher ouvre « Mon élan ».
 * @param {{ base: string, me: Client, w: World, now: number, week: any[], today: string }} p
 */
export function WeekCard({ base, me, w, now, week, today }) {
  const nav = useNav();
  const g = E.gameOf(w, me.id, now), goal = E.weekGoal(w, me.id, now);
  if (!g || !g.counts.sessions || !week.length || (goal.of < 1 && !goal.done)) return null;
  const of = Math.max(goal.of, goal.done), full = goal.of > 0 && goal.done >= goal.of, run = g.streak.now;
  const said = `Ma semaine : ${goal.done} sur ${of}. ${run > 1 ? `${run} semaines d'affilée. ` : ""}Niveau ${g.level.n}, ${g.level.name}.`;
  return html`<${Card} class=${cx("gm-week", full && "full")} label=${said} onClick=${() => { haptic("tap"); nav.go(`${base}/progres/elan`); }}>
    <span class="gm-week-top">
      <${StepRing} done=${goal.done} of=${of} size=${66} width=${8} tone="leaf">
        ${full ? html`<${Icon} name="check" size=${26} stroke=${3} />` : html`<b class="gm-n">${goal.done}<small>/${of}</small></b>`}
      <//>
      <span class="grow">
        <span class="gm-week-t">${weekTitle(goal)}</span>
        <span class="gm-days">${week.map(d => html`<i key=${d.date} class=${cx(dotOf(d), d.date === today && "today")}><em>${dayShort(weekday(d.date)).slice(0, 1).toUpperCase()}</em><span>${dotOf(d) === "done" && html`<${Icon} name="check" size=${11} stroke=${4} />`}</span></i>`)}</span>
      </span>
      ${run > 0 && html`<span class=${cx("gm-flame", g.streak.wait && "wait")}><${Icon} name="flame" size=${26} /><b class="tnum">${run}</b><small>sem.</small></span>`}
    </span>
    <${LevelLine} level=${g.level} />
  <//>`;
}

/** Le niveau en une ligne et une barre : où j'en suis, ce qu'il manque. @param {{ level: import("../../engine/game.js").Level, from?: number }} p `from` : la part d'avant, pour voir la barre avancer */
function LevelLine({ level, from }) {
  return html`<span class="gm-level">
    <span class="between"><span class="gm-level-n">Niveau ${level.n}<em> · ${level.name}</em></span><span class="tnum">encore ${plural(level.left, "point")}</span></span>
    <span class="gm-bar"><i style=${`--w:${(level.share * 100).toFixed(1)}%;--from:${((from ?? 0) * 100).toFixed(1)}%`}></i></span>
  </span>`;
}

/** Un palier : sa médaille, pleine une fois gagnée ; avant, l'anneau dit la part faite. @param {{ m: Mark, size?: number }} p */
export function Medal({ m, size = 56 }) {
  if (m.won) return html`<span class=${`gm-medal ${m.tone}`} style=${`--sz:${size}px`} aria-hidden="true"><${Icon} name=${m.icon} size=${Math.round(size * 0.42)} /></span>`;
  return html`<${Ring} share=${m.share} size=${size} width=${5} tone=${m.tone}><${Icon} name=${m.icon} size=${Math.round(size * 0.38)} /><//>`;
}

/** « 31 sur 50 », « 67 sur 100 tonnes ». @param {Mark} m */
export const markSaid = m => (m.kind === "kilos" ? `${m.of >= 1000 ? num(m.n / 1000, m.n < 10000 ? 1 : 0) : m.n} sur ${num(m.of / 1000, 0)}` : `${m.n} sur ${m.of}`);

/** Comment on gagne des points, en cinq lignes : aucune ne pousse à forcer. */
const RULES = [
  ["calendar-check", "leaf", "Une séance faite, même courte ou adaptée", E.POINTS.seance],
  ["flame", "flame", "Toutes tes séances de la semaine", E.POINTS.semaine],
  ["clipboard-list", "accent", "Ton bilan de la semaine", E.POINTS.bilan],
  ["trophy", "gold", "Un record", E.POINTS.record],
  ["check", "sky", "Une habitude cochée", E.POINTS.habitude],
];

/** La page « Mon élan » : le niveau, ce qui est fait, les prochains paliers et ceux déjà gagnés. @param {{ me: Client, w: World, now: number }} p */
export function ElanPage({ me, w, now }) {
  const [all, setAll] = useState(false);
  const g = E.gameOf(w, me.id, now), today = E.todayOf(me, now);
  if (!g) return null;
  const lv = g.level, won = g.marks.filter(m => m.won).sort((a, b) => ((a.won || "") < (b.won || "") ? 1 : a.won === b.won ? b.of - a.of : -1));
  const shown = all ? won : won.slice(0, 6), gentle = !!E.pregnancyCare(me), solo = !w.coach;
  const heavy = !gentle && g.counts.kilos >= 1000 ? E.heavyAs(g.counts.kilos) : "";
  const trio = [
    { icon: "flame", tone: "flame", v: g.streak.now, k: g.streak.now > 1 ? "semaines d'affilée" : "semaine" },
    { icon: "calendar-check", tone: "leaf", v: g.counts.sessions, k: g.counts.sessions > 1 ? "séances" : "séance" },
    { icon: "trophy", tone: "gold", v: g.counts.records, k: g.counts.records > 1 ? "records" : "record" },
  ];
  return html`
    <${Card} hero class="gm-top">
      <${Ring} share=${lv.share} size=${132} width=${11} label=${`Niveau ${lv.n}`}><b class="gm-top-n">${lv.n}</b><small>niveau</small><//>
      <h2 class="gm-top-t">${lv.name}</h2>
      <p class="tnum">Encore ${plural(lv.left, "point")} avant le niveau ${lv.n + 1}</p>
    <//>
    <div class="gm-trio">
      ${trio.map(x => html`<div class=${`card gm-stat ${x.tone}`} key=${x.k}><${Icon} name=${x.icon} size=${22} /><b><${CountUp} to=${x.v} /></b><span>${x.k}</span></div>`)}
    </div>
    ${heavy && html`<${Card} class="gm-heavy"><span class="gm-medal accent" style="--sz:52px" aria-hidden="true"><${Icon} name="dumbbell" size=${24} /></span>
      <span class="grow"><b>${E.tonsTxt(g.counts.kilos)} soulevées</b><span class="small sub">${heavy}, et même un peu plus</span></span><//>`}
    ${g.next.length > 0 && html`<section class="section" aria-labelledby="gm-next">
      <div class="section-head"><h2 class="h3" id="gm-next">Les prochains</h2></div>
      <div class="list gm-next">${g.next.slice(0, 3).map(m => html`<div class="row" key=${m.id}>
        <${Medal} m=${m} size=${52} />
        <span class="grow"><span class="title">${m.title}${m.kind === "semaines" ? ` ${m.sub}` : m.kind === "kilos" ? " soulevées" : ""}</span><span class="subline tnum">${markSaid(m)}</span></span>
      </div>`)}</div>
    </section>`}
    ${won.length > 0 && html`<section class="section" aria-labelledby="gm-won">
      <div class="section-head"><h2 class="h3" id="gm-won">Déjà gagnés</h2>
        ${won.length > 6 && html`<button type="button" class="sa-link" onClick=${() => setAll(!all)}>${all ? "Moins" : `Tous (${won.length})`}</button>`}</div>
      <div class="gm-grid" role="list">${shown.map(m => html`<div class="gm-won" role="listitem" key=${m.id}>
        <${Medal} m=${m} size=${60} /><b>${m.title}</b><span>${m.kind === "semaines" ? m.sub : m.won ? fmtDayRel(m.won, today) : ""}</span>
      </div>`)}</div>
    </section>`}
    <section class="section">
      <${Collapsible} title="Comment on gagne des points">
        <div class="gm-rules">${RULES.filter(r => !(solo && r[1] === "accent")).map(([icon, tone, text, pts]) => html`<div class="gm-rule" key=${text}>
          <span class=${`tile ${tone}`} aria-hidden="true"><${Icon} name=${icon} /></span><span class="grow">${text}</span><b class="tnum">+${pts}</b></div>`)}</div>
        <p class="small sub">Rien ne se perd : aucun point retiré, aucun classement. Une pause ou une maladie ne casse pas ta série.</p>
      <//>
    </section>`;
}

/**
 * Ce que la séance vient de rapporter, à la fin : l'anneau de la semaine qui avance, les points, le niveau, et un palier s'il vient d'être
 * atteint. Rien quand la séance ne compte pas. @param {{ me: Client, w: World, logId: string, now: number }} p
 */
export function GainBox({ me, w, logId, now }) {
  const [gain] = useState(() => E.sessionGain(w, me.id, logId, now));
  if (!gain) return null;
  const { after, before } = gain;
  return html`<div class="gm-gain">
    <div class="gm-points"><b>+<${CountUp} to=${gain.points} delay=${350} /></b><span>points</span></div>
    <div class="gm-why">${gain.lines.map(l => html`<span key=${l.kind} class=${`badge ${l.kind === "record" ? "gold" : l.kind === "semaine" ? "flame" : "leaf"}`}>${l.title}<b class="tnum">+${l.points}</b></span>`)}</div>
    ${gain.levelUp && html`<div class="gm-up"><span class="gm-medal gold" style="--sz:52px" aria-hidden="true"><b>${after.level.n}</b></span>
      <span class="grow"><b>Niveau ${after.level.n}</b><span>${after.level.name}</span></span><${Icon} name="party-popper" size=${26} /></div>`}
    ${gain.marks.map(m => html`<div class="gm-up" key=${m.id}><${Medal} m=${m} size=${48} />
      <span class="grow"><b>${m.title}</b><span>${m.sub ? m.sub : "Palier atteint"}</span></span></div>`)}
    ${!gain.levelUp && html`<div class="card gm-gain-level"><${LevelLine} level=${after.level} from=${before.level.share} /></div>`}
  </div>`;
}

/** L'anneau de la semaine, en grand, avec sa coche : il gagne un cran à la fin de la séance. @param {{ me: Client, w: World, now: number }} p */
export function WeekRing({ me, w, now }) {
  const goal = E.weekGoal(w, me.id, now), of = Math.max(goal.of, goal.done, 1);
  return html`<div class="gm-burst">
    ${Array.from({ length: 14 }, (_, i) => html`<i key=${i} style=${`--a:${Math.round((360 / 14) * i)}deg;--d:${(i % 3) * 14}px`} aria-hidden="true"></i>`)}
    <${StepRing} done=${goal.done} of=${of} size=${128} width=${12} tone="leaf" label=${`${goal.done} sur ${of} cette semaine`}><${Icon} name="check" size=${52} stroke=${3} /><//>
  </div>`;
}

/** « +5 » qui s'envole d'une case qu'on vient de cocher. @param {{ n: number }} p */
export const Fly = ({ n }) => html`<span class="gm-fly" aria-hidden="true">+${n}</span>`;

/** Des barres minuscules : une par semaine, pleine quand toutes les séances y sont. @param {{ weeks: { planned: number, done: number }[], label: string }} p */
export function MiniBars({ weeks, label }) {
  return html`<span class="gm-mini" role="img" aria-label=${label}>${weeks.map((a, i) => {
    const of = Math.max(a.planned, a.done, 1), full = a.planned > 0 && a.done >= a.planned;
    return html`<i key=${i} class=${full ? "full" : ""} style=${`--h:${Math.round((a.done / of) * 100)}%`}></i>`;
  })}</span>`;
}
