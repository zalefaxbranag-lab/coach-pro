// @ts-check
/* Déplacer une séance à un autre jour (rythme fixe) : « je ne peux pas jeudi, je la fais samedi ». Partagée par la fiche
   élève du coach et l'agenda de l'élève. Les jours possibles vont d'aujourd'hui à 13 jours. Le plus tôt des jours qui
   laissent le plus de repos autour est « Conseillé » ; un jour qui enchaîne plus de séances que d'habitude (et au moins
   trois) le dit. */
import { html, useMemo, useState } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { fmtShort, fmtLong, weekday, addDays } from "../../lib/dates.js";
import { cap } from "../../lib/format.js";
import { moveOptions, moveSession, agendaFor, clientOf, todayOf, dayWord, deJour, aJour, endDot } from "../../engine/index.js";
import { Sheet } from "../../ui/sheet.js";
import { Button, Notice, Badge } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { coachUnreached } from "../student/coach-reach.js";
import { NB } from "../student/settings-words.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../engine/agenda.js").Agenda} Agenda */
/** @typedef {{ date:string, run:number, warn:boolean, best:boolean, origin:boolean, hint:string }} DayChoice */

const WORDS = ["", "une", "deux", "trois", "quatre", "cinq", "six", "sept"];

/** Plus long enchaînement de jours dans un rythme hebdomadaire (lun-mer-ven : 1 ; lun-mar + jeu-ven-sam : 3). @param {number[]} wk */
export function usualRun(wk) {
  let usual = 0;
  for (let i = 1; i <= 7; i++) {
    let n = 0;
    while (n < 7 && wk.includes(((i - 1 + n) % 7) + 1)) n++;
    usual = Math.max(usual, n);
  }
  return usual;
}

/**
 * Jours proposés, jugés (fonction pure) : `run` = séances d'affilée si la séance tombe ce jour-là (la séance quitte `from`) ;
 * `warn` quand c'est plus que l'habitude de l'élève et au moins trois ; `best` = le plus tôt des jours les moins chargés
 * (jamais le jour d'origine : on l'a déplacée exprès). « Deux jours d'affilée » ne se dit que s'il existe mieux.
 * @param {Agenda|null} ag @param {string} from @param {string[]} list @param {string|null} origin
 * @returns {DayChoice[]}
 */
export function dayChoices(ag, from, list, origin) {
  const seen = new Map(ag ? ag.days.map(d => [d.date, d.kind === "seance" && d.date !== from && d.status !== "manquee"]) : []);
  const wk = ag && Array.isArray(ag.schedule.days) ? ag.schedule.days : [];
  /** Jour d'entraînement : d'après l'agenda ; au-delà de son horizon, d'après le rythme fixe. @param {string} k */
  const train = k => (seen.has(k) ? !!seen.get(k) : wk.includes(weekday(k)));
  /** @param {string} k */
  const runOf = k => {
    let n = 1;
    for (let i = 1; i < 7 && train(addDays(k, -i)); i++) n++;
    for (let i = 1; i < 7 && train(addDays(k, i)); i++) n++;
    return n;
  };
  const runs = list.map(runOf);
  const others = runs.filter((_, i) => list[i] !== origin);
  const fewest = others.length ? Math.min(...others) : 9;
  const bestAt = list.findIndex((d, i) => d !== origin && runs[i] === fewest);
  const tooMany = Math.max(3, usualRun(wk) + 1);
  return list.map((date, i) => {
    const run = runs[i];
    const isOrigin = date === origin;
    const warn = !isOrigin && run >= tooMany;
    const hint = isOrigin ? "jour prévu au départ" : warn ? `${WORDS[run] || run} jours d'affilée` : run === 2 && fewest < 2 ? "deux jours d'affilée" : "";
    return { date, run, warn, best: i === bestAt, origin: isOrigin, hint };
  });
}

/**
 * Côté élève, trois jours d'abord (EL1-23) : son jour d'origine, le conseillé, le plus proche, puis ceux qui laissent du repos autour ; jamais
 * un jour qui aligne trop de séances. Les autres, d'un geste. @param {readonly DayChoice[]} choices @param {number} [max] @returns {DayChoice[]}
 */
export function firstDays(choices, max = 3) {
  const near = choices.find(c => !c.warn);
  const rank = (/** @type {DayChoice} */ c) => (c.origin ? 0 : c.best ? 1 : c === near ? 2 : c.warn ? 5 : c.hint ? 4 : 3);
  const kept = new Set(choices.map((c, i) => ({ c, i })).sort((a, b) => rank(a.c) - rank(b.c) || a.i - b.i).slice(0, max).map(x => x.c));
  return choices.filter(c => kept.has(c));
}

/**
 * Feuille « Déplacer la séance ». Côté élève, sur un téléphone invité (le coach ne reçoit rien d'ici), elle le dit ;
 * `tellAfter` : la vue ouvre juste après le message déjà écrit pour le coach. `onUndo` : « Annuler » du toast.
 * @param {{ w: World, clientId: string, from: string, now: number, by: 'eleve'|'coach', onClose: () => void, onDone?: (to: string) => void,
 *   tellAfter?: boolean, onUndo?: () => void }} props
 */
export function MoveSheet({ w, clientId, from, now, by, onClose, onDone, tellAfter, onUndo }) {
  const toast = useToast();
  const [all, setAll] = useState(by === "coach");
  const minute = Math.floor(now / 60000);
  const opt = useMemo(() => moveOptions(w, clientId, from, now, by), [w, clientId, from, by, minute]);
  const ag = useMemo(() => agendaFor(w, clientId, now), [w, clientId, minute]);
  const c = clientOf(w, clientId);
  const today = c ? todayOf(c, now) : from;
  const first = c ? c.firstName || "ton élève" : "ton élève";
  const coach = w.coach ? w.coach.firstName || "ton coach" : null;
  // Jour d'origine d'une séance déjà déplacée : « Remettre ».
  const here = ag ? ag.days.find(d => d.date === from) : null;
  const origin = here && here.movedFrom ? here.movedFrom : null;
  const choices = useMemo(() => (opt ? dayChoices(ag, from, opt.to, origin) : []), [ag, from, opt, origin]);

  if (!opt) {
    return html`<${Sheet} open=${true} onClose=${onClose} title="Déplacer la séance"
        footer=${html`<${Button} kind="secondary" block onClick=${onClose}>Fermer<//>`}>
      <${Notice} icon="calendar">Cette séance ne peut plus être déplacée (déjà faite, commencée ou passée).<//>
    <//>`;
  }
  const name = opt.name;
  /** @param {string} to */
  const pick = to => {
    const t = Date.now();
    const token = store.update(to === origin ? "Séance remise à son jour" : "Séance déplacée", x => moveSession(x, { clientId, from, to, by }, t));
    if (!token) { toast("Cette séance ne peut plus être déplacée.", { tone: "danger" }); onClose(); return; }
    haptic("success");
    toast(endDot(`${name} : ${to === origin ? "remise" : "déplacée"} ${aJour(to, today)}`),
      { tone: "ok", undo: () => { store.revert(token); if (onUndo) onUndo(); } });
    if (onDone) onDone(to); else onClose();
  };
  // Élève : le coach le voit dans le fil… sauf sur le téléphone d'un élève invité, d'où rien ne part (pas de synchro en V1).
  const who = by === "coach"
    ? `${cap(first)} voit le nouveau jour dans son agenda${coach ? ", et un mot s'ajoute à vos messages" : ""}.`
    : !coach ? ""
      : coachUnreached(w)
        ? `Démo${NB}: ${coach} ne reçoit rien de ce téléphone. ${tellAfter ? "Juste après, tu pourras lui envoyer un message déjà écrit (SMS, WhatsApp)." : `Préviens ${coach} toi-même (SMS ou appel).`}`
        : `${coach} le voit dans vos messages.`;
  /** Titre du jour : « Demain », « Jeudi », « Mardi prochain », sinon « Dimanche 3 janvier ». @param {string} d */
  const titleOf = d => { const x = dayWord(d, today); return x.startsWith("le ") ? cap(fmtLong(d)) : cap(x); };

  return html`<${Sheet} open=${true} onClose=${onClose} title="Déplacer la séance"
      footer=${html`<${Button} kind="secondary" block onClick=${onClose}>Annuler<//>`}>
    <div class="stack mv-sheet" style="--gap:12px">
      <p class="small sub" style="margin:0">
        <span class="strong">${name}</span>, prévue ${dayWord(from, today)}${origin ? ` (déplacée ${deJour(origin, today)})` : ""}. Choisis le jour où ${by === "coach" ? `${first} la fera` : "tu la feras"}.
      </p>
      ${opt.inPerson && html`<${Notice} icon="users">Rendez-vous en présentiel : il reste en présentiel le jour choisi.<//>`}
      ${choices.length === 0
        ? html`<${Notice} icon="calendar-x">Aucun jour libre dans les deux semaines qui viennent.<//>`
        : html`<div class="list plain mv-days" role="group" aria-label="Jours possibles">
            ${(all ? choices : firstDays(choices)).map(ch => {
              const d = ch.date;
              const far = dayWord(d, today).startsWith("le ");
              const sub = [far ? "" : fmtShort(d), ch.hint].filter(Boolean).join(" · ");
              const title = ch.origin ? `Remettre ${dayWord(d, today)}` : titleOf(d);
              const badge = ch.best ? (ch.warn ? "Le moins chargé" : "Conseillé") : "";
              return html`<button type="button" key=${d} class=${`row tap mv-day${ch.best ? " best" : ""}`} onClick=${() => pick(d)}
                  aria-label=${[title, badge.toLowerCase(), sub].filter(Boolean).join(", ")}>
                <span class=${`tile ${ch.origin ? "" : ch.best ? "ok" : "neutral"}`} aria-hidden="true">${ch.origin
                  ? html`<${Icon} name="undo-2" />` : html`<span class="tnum strong">${Number(d.slice(8))}</span>`}</span>
                <span class="grow stack" style="--gap:1px;min-width:0">
                  <span class="mv-title"><span class="title wrap-any">${title}</span>${badge && html`<${Badge} tone="ok">${badge}<//>`}</span>
                  ${sub && html`<span class=${`subline${ch.warn ? " mv-warn" : ""}`}>${sub}</span>`}
                </span>
                <${Icon} name="chevron-right" class="chev" />
              </button>`;
            })}
          </div>
          ${!all && choices.length > 3 && html`<${Button} kind="ghost" block onClick=${() => setAll(true)}>Voir d'autres jours<//>`}`}
      ${who && html`<p class="xs muted" style="margin:0">${who}</p>`}
    </div>
  <//>`;
}
