// @ts-check
/* L'élan du coach. Sur « Aujourd'hui » : l'anneau du jour, qui se remplit à chaque sujet réglé, et la semaine de ses élèves en une bande.
   Une page, « Mon élan » : cette semaine, ce qui mérite un bravo (un mot prêt, rien ne part tout seul), puis le chemin depuis le début et ses
   paliers. Aucun classement, aucun nom montré du doigt : ce qui ne va pas est dans la file, avec des mots choisis (engine/team.js). */
import { html, useEffect, useMemo, useRef, useState } from "../../lib/html.js";
import { LS_PREFIX } from "../../config.js";
import { useWorld } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { dayKey, dayShort, weekday, fmtDayRel, fmtDM } from "../../lib/dates.js";
import { num, plural, cap } from "../../lib/format.js";
import { teamOf, heavyAs, liftedTxt, coachTzOf, clientOf, shownName } from "../../engine/index.js";
import { Avatar, Card, TopBar, Empty } from "../../ui/components.js";
import { CountUp } from "../../ui/count-up.js";
import { Icon } from "../../ui/icons.js";
import { Ring } from "../../ui/ring.js";
import { Burst, Medal, markSaid } from "../shared/medal.js";
import { useClock, minuteOf, queueOf } from "./queue-data.js";
import { wordPlural } from "./queue-logic.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../engine/team.js").Team} Team */

/** Le titre de la page, le même sur sa ligne dans « Moi ». */
export const ELAN = "Mon élan";

/** @type {WeakMap<World, { k: number, v: Team }>} */
const MEMO = new WeakMap();
/** L'élan de ses élèves, gardé par monde et par minute. @param {World} w @param {number} now */
export function teamNow(w, now) {
  const k = minuteOf(now), hit = MEMO.get(w);
  if (hit && hit.k === k) return hit.v;
  // Une alerte attend dans la file : elle passe avant tout bravo.
  const t = teamOf(w, now), alarms = new Set(queueOf(w, now).filter(c => c.type === "securite").map(c => c.clientId)), v = { ...t, shines: t.shines.filter(s => !alarms.has(s.clientId)) };
  MEMO.set(w, { k, v });
  return v;
}

/* ---------- Ma journée ---------- */
const DAY_KEY = `${LS_PREFIX}coach-jour`;
/** Ce que la file a montré depuis ce matin, sur cet appareil. @typedef {{ key: string, ids: string[], fete?: boolean }} Seen */
/** @param {string} key @returns {Seen} */
function readDay(key) {
  try {
    const s = JSON.parse(localStorage.getItem(DAY_KEY) || "null");
    if (s && s.key === key && Array.isArray(s.ids)) return { key, ids: s.ids.filter((/** @type {any} */ x) => typeof x === "string"), fete: s.fete === true };
  } catch { /* stockage refusé ou abîmé : la journée repart de ce qui attend maintenant */ }
  return { key, ids: [] };
}
/** @param {Seen} s */
const saveDay = s => { try { localStorage.setItem(DAY_KEY, JSON.stringify(s)); } catch { /* rien d'autre à faire */ } };

/**
 * La journée du coach : combien de sujets sont réglés, sur tous ceux que la file a montrés depuis ce matin. Un sujet remis revient, un nouveau
 * s'ajoute. `fresh` : tout vient d'être fini, pour la première fois aujourd'hui.
 * @param {World} w @param {number} now @param {string[]} ids les lignes qui attendent @returns {{ done: number, of: number, fresh: boolean }}
 */
export function useDay(w, now, ids) {
  const key = `${w.ns}|${w.createdAt}|${dayKey(now, coachTzOf(w))}`, box = useRef(/** @type {Seen|null} */ (null));
  if (!box.current || box.current.key !== key) box.current = readDay(key);
  const s = box.current, known = new Set(s.ids), added = ids.filter(id => !known.has(id));
  if (added.length) box.current = { ...s, ids: [...s.ids, ...added] };
  const of = box.current.ids.length, done = of - ids.length, over = of > 0 && !ids.length, [fresh] = useState(() => over && !s.fete), party = useRef(fresh);
  if (over && !box.current.fete) party.current = true;
  useEffect(() => {
    const cur = /** @type {Seen} */ (box.current), end = over && !cur.fete;
    if (end) { box.current = { ...cur, fete: true }; haptic("success"); }
    if (added.length || end) saveDay(/** @type {Seen} */ (box.current));
  });
  return { done, of, fresh: party.current };
}

/** L'anneau du jour, à droite du bonjour : il avance à chaque sujet réglé. Rien quand rien n'attendait. @param {{ day: { done: number, of: number }, label?: string }} p */
export function DayRing({ day, label }) {
  if (day.of < 1) return null;
  const all = day.done >= day.of;
  return html`<${Ring} share=${day.done / day.of} size=${52} width=${6} tone=${all ? "leaf" : "accent"} label=${label || `${day.done} sur ${day.of} ${day.of > 1 ? "réglées" : "réglée"} aujourd'hui`}>
    ${all ? html`<${Icon} name="check" size=${22} stroke=${3} />` : html`<b class="ca-day-n">${day.done}<small>/${day.of}</small></b>`}<//>`;
}

/* ---------- La semaine de ses élèves ---------- */
/** Une barre par jour : les séances faites par tous. @param {{ t: Team, big?: boolean }} p */
function WeekBars({ t, big = false }) {
  const max = Math.max(1, ...t.days.map(d => d.done));
  return html`<span class=${`ca-wk-bars${big ? " big" : ""}`} role="img" aria-label=${t.days.filter(d => !d.ahead).map(d => `${cap(weekday(d.date) ? dayShort(weekday(d.date)) : "")} ${d.done}`).join(", ")}>
    ${t.days.map((d, i) => html`<i key=${d.date} class=${d.today ? "today" : d.ahead ? "ahead" : ""} style=${`--h:${Math.round((d.done / max) * 100)}%;--i:${i}`}>
      ${big && !d.ahead && html`<b class="tnum">${d.done || ""}</b>`}<span></span><em>${dayShort(weekday(d.date)).slice(0, 1).toUpperCase()}</em></i>`)}
  </span>`;
}

/** « cette semaine, 17 élèves sur 18 » ; à un seul élève, rien à compter. @param {Team} t @param {string} word */
const movedSaid = (t, word) => `cette semaine${t.active < 2 || !t.moved ? "" : t.moved >= t.active ? `, par tes ${plural(t.active, word)}` : `, ${plural(t.moved, word)} sur ${t.active}`}`;

/**
 * La semaine de ses élèves, en une bande : combien de séances, et quand. Rien avant la toute première séance.
 * @param {{ base: string, w: World, now: number }} p
 */
export function WeekStrip({ base, w, now }) {
  const nav = useNav(), t = teamNow(w, now), word = (w.coach && w.coach.word) || "élève";
  if (!t.totals.sessions) return null;
  const none = !t.sessions, title = none ? "La semaine commence" : plural(t.sessions, "séance");
  const sub = none ? (t.last ? `${plural(t.last, "séance")} la semaine dernière` : "") : movedSaid(t, word);
  return html`<button type="button" class="card interactive ca-wk" aria-label=${`${[title, sub, t.records ? plural(t.records, "record") : ""].filter(Boolean).join(", ")}. Ouvrir ${ELAN}`} onClick=${() => { haptic("tap"); nav.go(`${base}/elan`); }}>
    <span class="grow stack" style="--gap:3px">
      ${none ? html`<span class="ca-wk-t">${title}</span>` : html`<span class="ca-wk-t"><b class="tnum">${num(t.sessions, 0)}</b> ${t.sessions > 1 ? "séances" : "séance"}
        ${t.records > 0 && html`<span class="ca-wk-rec tnum"><${Icon} name="trophy" size=${15} />${num(t.records, 0)}</span>`}</span>`}
      ${sub && html`<span class="small sub">${sub}</span>`}
    </span>
    <${WeekBars} t=${t} />
  </button>`;
}

/* ---------- La page ---------- */
/** Combien de bravos avant « Voir les autres ». */
const SHINES = 5;

/** @param {{ base: string }} props */
export function CoachElan({ base }) {
  const w = useWorld(), nav = useNav(), now = useClock(w);
  const t = useMemo(() => teamNow(w, now), [w, minuteOf(now)]), word = (w.coach && w.coach.word) || "élève", words = wordPlural(word);
  const [allShines, setAllShines] = useState(false), [allWon, setAllWon] = useState(false);
  const top = html`<${TopBar} title=${ELAN} fallback=${base} />`;
  if (!t.totals.sessions) return html`<div class="scroll">${top}<div class="page"><${Card}><${Empty} icon="trending-up" title="Tout commence à la première séance"
    text=${`Les séances, les records et les paliers de tes ${words} se liront ici, d'un coup d'œil.`} /><//></div></div>`;
  const today = dayKey(now, coachTzOf(w)), of = Math.max(t.planned, t.sessions), left = Math.max(0, of - t.sessions);
  const won = t.marks.filter(m => m.won).sort((a, b) => ((a.won || "") < (b.won || "") ? 1 : a.won === b.won ? b.of - a.of : -1)), shown = allWon ? won : won.slice(0, 6);
  const shines = allShines || t.shines.length <= SHINES + 1 ? t.shines : t.shines.slice(0, SHINES), heavy = heavyAs(t.totals.kilos);
  const trio = [
    { icon: "users", tone: "accent", v: t.moved, k: `${t.moved > 1 ? words : word}${t.active > 1 ? ` sur ${t.active}` : ""} ${t.moved > 1 ? "ont" : "a"} bougé` },
    { icon: "trophy", tone: "gold", v: t.records, k: t.records > 1 ? "records battus" : "record battu" },
    { icon: "dumbbell", tone: "leaf", v: t.kilos >= 1000 ? Math.round(t.kilos / 1000) : t.kilos, k: t.kilos >= 1500 ? "tonnes soulevées" : t.kilos >= 1000 ? "tonne soulevée" : "kg soulevés" },
  ].filter(x => x.v > 0);
  const max = Math.max(1, ...t.weeks.map(x => x.done));
  return html`<div class="scroll ca-scope">${top}<div class="page wrap-rows ca-elan">
    <${Card} hero class="gm-top">
      <${Ring} share=${of ? t.sessions / of : 0} size=${132} width=${11} label=${of ? `${plural(t.sessions, "séance")} sur ${of}` : "Aucune séance prévue"}><b class="gm-top-n"><${CountUp} to=${t.sessions} /></b><small>${t.sessions > 1 ? "séances" : "séance"}</small><//>
      <h2 class="gm-top-t">${t.sessions || !of ? "Cette semaine" : "La semaine commence"}</h2>
      <p class="tnum">${left ? `Encore ${plural(left, "séance prévue", "séances prévues")} d'ici dimanche` : of ? "Toutes les séances prévues sont faites" : "Aucune séance prévue cette semaine"}</p>
    <//>
    ${trio.length > 1 && html`<div class=${`gm-trio${trio.length < 3 ? " pair" : ""}`}>
      ${trio.map(x => html`<div class=${`card gm-stat ${x.tone}`} key=${x.icon}><${Icon} name=${x.icon} size=${22} /><b><${CountUp} to=${x.v} /></b><span>${x.k}</span></div>`)}
    </div>`}

    ${shines.length > 0 && html`<section class="section" aria-labelledby="ca-shine">
      <div class="section-head"><h2 class="h3" id="ca-shine">Ça mérite un bravo</h2></div>
      <div class="list ca-shines">${shines.map(s => { const c = clientOf(w, s.clientId), name = shownName(w, s.clientId) || cap(word); return html`<div class="row" key=${s.clientId}>
        <button type="button" class="ca-shine-who" onClick=${() => { haptic("tap"); nav.go(`${base}/eleve/${encodeURIComponent(s.clientId)}`); }}>
          <span class="ca-face"><${Avatar} person=${c} /><i class=${`ca-kind-dot ca-shine-dot ${s.tone}`} aria-hidden="true"><${Icon} name=${s.icon} /></i></span>
          <span class="grow stack" style="--gap:1px"><span class="title clamp1">${name}</span><span class="subline">${s.text}</span></span>
        </button>
        ${s.sent ? html`<span class="ca-shine-ok"><${Icon} name="check" size=${16} />Envoyé</span>`
          : html`<button type="button" class="btn soft s ca-tap" aria-label=${`Féliciter ${name}`} onClick=${() => { haptic("tap"); nav.go(`${base}/eleve/${encodeURIComponent(s.clientId)}?tab=fil&texte=${encodeURIComponent(s.bravo)}`); }}>Bravo</button>`}
      </div>`; })}</div>
      ${shines.length < t.shines.length && html`<button type="button" class="btn ghost ca-tap" onClick=${() => { haptic("tick"); setAllShines(true); }}>Voir les ${t.shines.length - shines.length} autres</button>`}
    </section>`}

    ${t.weeks.length > 1 && html`<section class="section" aria-labelledby="ca-weeks">
      <div class="section-head"><h2 class="h3" id="ca-weeks">Semaine après semaine</h2></div>
      <${Card}>
        <div class="ca-weeks" role="img" aria-label=${`Séances par semaine : ${t.weeks.map(x => `${fmtDM(x.monday)}, ${x.done}`).join(" ; ")}`}>
          ${t.weeks.map((x, i) => html`<i key=${x.monday} class=${i === t.weeks.length - 1 ? "now" : ""} style=${`--h:${Math.round((x.done / max) * 100)}%;--i:${i}`}><b class="tnum">${x.done}</b><span></span></i>`)}
        </div>
        <div class="between small sub ca-weeks-x"><span>${fmtDM(t.weeks[0].monday)}</span><span>Cette semaine</span></div>
      <//>
    </section>`}

    <section class="section" aria-labelledby="ca-since">
      <div class="section-head"><h2 class="h3" id="ca-since">Depuis le début</h2></div>
      <${Card} class="gm-heavy"><span class="gm-medal leaf" style="--sz:52px" aria-hidden="true"><${Icon} name="calendar-check" size=${24} /></span>
        <span class="grow"><b>${plural(t.totals.sessions, "séance")}${t.totals.records > 0 && `, ${plural(t.totals.records, "record")}`}</b><span class="small sub">${heavy ? `${liftedTxt(t.totals.kilos)}. ${heavy}, et même un peu plus.` : `Avec ${plural(t.totals.clients, word)}.`}</span></span><//>
      ${t.next.length > 0 && html`<div class="list gm-next mt12">${t.next.slice(0, 3).map(m => html`<div class="row" key=${m.id}>
        <${Medal} m=${m} size=${52} /><span class="grow"><span class="title">${m.title} ${m.sub}</span><span class="subline tnum">${markSaid(m)}</span></span></div>`)}</div>`}
    </section>
    ${won.length > 0 && html`<section class="section" aria-labelledby="ca-won">
      <div class="section-head"><h2 class="h3" id="ca-won">Tes paliers</h2>
        ${won.length > 6 && html`<button type="button" class="ca-link" onClick=${() => setAllWon(!allWon)}>${allWon ? "Moins" : `Tous (${won.length})`}</button>`}</div>
      <div class="gm-grid" role="list">${shown.map(m => html`<div class="gm-won" role="listitem" key=${m.id}>
        <${Medal} m=${m} size=${60} /><b>${m.title}</b><span>${m.won ? fmtDayRel(m.won, today) : ""}</span></div>`)}</div>
    </section>`}
  </div></div>`;
}

/** La file est vide parce que tout est réglé : la journée se fête, une fois. @param {{ day: { done: number, fresh: boolean } }} p */
export function DayDone({ day }) {
  const ring = html`<${Ring} share=${1} size=${104} width=${10} tone="leaf"><${Icon} name="check" size=${44} stroke=${3} /><//>`;
  return day.fresh ? html`<${Burst}>${ring}<//>` : ring;
}
