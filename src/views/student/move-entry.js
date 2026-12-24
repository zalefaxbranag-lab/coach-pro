// @ts-check
/* « Pas possible aujourd'hui ? » : un seul bouton sous une séance prévue (Aujourd'hui, aperçu d'une séance à venir).
   Ce qu'il fait dépend de la séance :
   - rythme fixe : l'élève choisit un autre jour (feuille « Déplacer la séance ») ;
   - rendez-vous en présentiel (ou aucun jour libre) : seul le coach la déplace ; l'élève lui écrit, message déjà
     écrit (dans le fil, ou par SMS / WhatsApp sur le téléphone d'un élève invité, d'où rien ne part vers le coach) ;
   - rythme libre, aujourd'hui : rien n'est raté, l'agenda se réorganise seul ; on le dit, avec le prochain jour.
   La vue qui affiche le bouton héberge les feuilles (`useMoveFlow`) : après un déplacement, la carte du jour change et
   le bouton disparaît, mais le message pour le coach doit encore pouvoir s'ouvrir. */
import { html, useState } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { fmtLong } from "../../lib/dates.js";
import * as E from "../../engine/index.js";
import { Button } from "../../ui/components.js";
import { useToast } from "../../ui/screen.js";
import { MoveSheet } from "../shared/move-sheet.js";
import { ShortOffer } from "./short-ask.js";
import { ReachSheet } from "./reach-sheet.js";
import { coachUnreached, reachText, sendItSelf } from "./coach-reach.js";
import { NB } from "./settings-words.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {{ kind: 'move'|'ask'|'free', name: string, inPerson: boolean }} MoveWay */

/**
 * Ce que l'élève peut faire d'une séance prévue le jour `date` qu'il ne peut pas faire (fonction pure).
 * 'move' : il choisit un autre jour ; 'ask' : le coach seul la déplace (rendez-vous en présentiel, ou aucun jour libre) ;
 * 'free' : rythme libre, aujourd'hui, rien n'est raté. null : rien à proposer (séance faite, commencée, facultative,
 * passée, trop loin, ou sans coach à qui demander).
 * @param {World} w @param {Client} me @param {string} date @param {number} now @param {boolean} hasCoach
 * @returns {MoveWay|null}
 */
export function moveWay(w, me, date, now, hasCoach) {
  const opt = E.moveOptions(w, me.id, date, now, "eleve");
  if (opt && opt.to.length) return { kind: "move", name: opt.name, inPerson: false };
  // Le coach peut la déplacer et pas l'élève : c'est un rendez-vous en présentiel (seule différence de `moveOptions`).
  const co = hasCoach ? opt || E.moveOptions(w, me.id, date, now, "coach") : null;
  if (co) return { kind: "ask", name: co.name, inPerson: co.inPerson };
  if (opt) return null;
  const program = E.programFor(w, me.id);
  if (date !== E.todayOf(me, now) || !program || E.scheduleOf(program).mode !== "souple") return null;
  const d = E.agendaFor(w, me.id, now).days.find(x => x.date === date);
  if (!d || d.kind !== "seance" || !d.sessionId || d.optional || d.inProgress || d.status !== "aujourdhui") return null;
  const name = d.name || "Séance";
  // Rendez-vous en présentiel ce jour-là : la règle commune du moteur (`inPersonOn`, jour d'origine compris).
  if (E.inPersonOn(me, date, d.movedFrom || null)) return hasCoach ? { kind: "ask", name, inPerson: true } : null;
  return { kind: "free", name, inPerson: false };
}

/*
 * Messages déjà écrits : les jours en clair (« mardi 22 décembre »), jamais « demain » ou « aujourd'hui », qui deviennent
 * faux si le message part plus tard (EN-19). `today` reste dans les signatures (appels existants), sans servir.
 */

/**
 * Message pour le coach quand l'élève ne peut pas déplacer la séance lui-même.
 * @param {MoveWay} way @param {string} date @param {string} [today]
 */
export function askText(way, date, today) {
  return way.inPerson
    ? `Je ne pourrai pas être là pour notre séance du ${fmtLong(date)} (${way.name}). Peut-on la déplacer${NB}?`
    : `Je ne pourrai pas faire ma séance du ${fmtLong(date)} (${way.name}), et je n'ai aucun jour libre dans les deux semaines qui viennent. Comment fait-on${NB}?`;
}

/** Message pour le coach après un déplacement (téléphone invité). @param {string} name @param {string} from @param {string} to @param {string} [today] */
export function movedText(name, from, to, today) {
  return `J'ai changé le jour de ma séance (${name})${NB}: je la ferai ${fmtLong(to)} au lieu de ${fmtLong(from)}.`;
}

/**
 * « Finalement, je la fais aujourd'hui » : le geste qui remet une séance déplacée à son jour, dit depuis aujourd'hui
 * (EN-13). @param {string} from jour d'origine @param {string} today
 */
export function backLabel(from, today) {
  return from === today ? "Finalement, je la fais aujourd'hui" : `Finalement, je la garde ${E.dayWord(from, today)}`;
}

/**
 * Rythme libre : rien n'est raté ; quand revient la prochaine séance (l'agenda vu de demain, aujourd'hui sans séance).
 * @param {World} w @param {Client} me @param {number} now
 */
export function freeText(w, me, now) {
  const today = E.todayOf(me, now);
  const head = `Aucun souci${NB}: en rythme libre, rien n'est raté.`;
  const tm = E.agendaFor(w, me.id, now + 86400000);
  if (tm.date === today) return head;
  if (tm.today.kind === "seance" && tm.today.sessionId) return `${head} Ta séance t'attend ${E.dayWord(tm.date, today)}.`;
  if (tm.next) return `${head} Prochaine séance ${E.dayWord(tm.next.date, today)}${NB}: ${tm.next.name}.`;
  return head;
}

/**
 * Le bouton « Pas possible {jour} ? » (rien quand il n'y a rien à proposer).
 * @param {{ w: World, me: Client, date: string, now: number, hasCoach: boolean, onOpen: (date: string) => void }} p
 */
export function MoveAsk({ w, me, date, now, hasCoach, onOpen }) {
  const way = moveWay(w, me, date, now, hasCoach);
  if (!way) return null;
  const day = E.dayWord(date, E.todayOf(me, now));
  return html`<${Button} kind="ghost" block icon="calendar-clock" class="sa-move-ask" onClick=${() => onOpen(date)}>Pas possible ${day}${NB}?<//>`;
}

/**
 * La même entrée, dans le « ⋯ » d'une séance ; null quand il n'y a rien à proposer.
 * @param {{ w: World, me: Client, date: string, now: number, hasCoach: boolean, onOpen: (date: string) => void }} p
 */
export function moveItem({ w, me, date, now, hasCoach, onOpen }) {
  const way = moveWay(w, me, date, now, hasCoach);
  if (!way) return null;
  const sub = way.kind === "move" ? "La faire un autre jour" : way.kind === "ask" ? `Voir avec ${(w.coach && w.coach.firstName) || "ton coach"}` : "Rien n'est raté";
  return { icon: "calendar-clock", label: `Pas possible ${E.dayWord(date, E.todayOf(me, now))}`, sub, onClick: () => onOpen(date) };
}

/**
 * Les feuilles du déplacement, hébergées par une vue toujours montée : `open(date)` fait ce que `moveWay` dit.
 * `me` peut manquer (la vue l'appelle avant de savoir s'il y a un élève) : rien ne s'ouvre alors.
 * @param {{ w: World, me: Client|null, now: number, base: string, mode: 'demo'|'suivi'|'solo' }} p
 */
export function useMoveFlow({ w, me, now, base, mode }) {
  const nav = useNav();
  const toast = useToast();
  const [moving, setMoving] = useState(/** @type {{ from: string, name: string }|null} */ (null));
  // `back` : la séance vient d'être déplacée (de `from` à `to`) ; la feuille « Prévenir » propose de la remettre (EN-13).
  const [reach, setReach] = useState(/** @type {{ text: string, title?: string, lead?: string, back?: { from: string, to: string, name: string } }|null} */ (null));
  const coach = mode !== "solo" && w.coach ? w.coach.firstName || "ton coach" : null;
  const unreached = !!coach && coachUnreached(w);
  const hasCoach = !!coach;

  /** @param {string} date */
  const open = date => {
    if (!me) return;
    const today = E.todayOf(me, now);
    const way = moveWay(w, me, date, now, hasCoach);
    if (!way) { toast("Cette séance ne peut plus changer de jour.", { tone: "info" }); return; }
    haptic("tap");
    if (way.kind === "move") { setMoving({ from: date, name: way.name }); return; }
    if (way.kind === "free") { toast(freeText(w, me, now), { icon: "smile", duration: 7000 }); return; }
    if (!coach) return;
    const text = askText(way, date, today);
    const lead = way.inPerson
      ? `C'est un rendez-vous en présentiel${NB}: seul ${coach} peut le déplacer. Cette app n'envoie rien à ${coach} depuis ce téléphone${NB}: envoie-lui ce message toi-même.`
      : `Aucun jour libre dans les deux semaines qui viennent${NB}: vois avec ${coach}. Cette app n'envoie rien à ${coach} depuis ce téléphone${NB}: envoie-lui ce message toi-même.`;
    if (unreached) { setReach({ text: reachText(coach, me.firstName, text), title: `Prévenir ${coach}`, lead }); return; }
    toast(way.inPerson ? `Rendez-vous en présentiel${NB}: c'est ${coach} qui le déplace. Ton message est prêt.` : `Pas de jour libre${NB}: ton message pour ${coach} est prêt.`,
      { icon: "message-circle", duration: 5000 });
    nav.go(`${base}/fil?texte=${encodeURIComponent(text)}`);
  };

  /** Déplacée : sur un téléphone invité, le message pour le coach s'ouvre aussitôt (le coach ne reçoit rien d'ici). @param {string} to */
  const done = to => {
    const m = moving;
    setMoving(null);
    if (!m || !me || !unreached || !coach) return;
    const today = E.todayOf(me, now);
    setReach({
      text: reachText(coach, me.firstName, movedText(m.name, m.from, to, today)),
      title: `Prévenir ${coach}`,
      lead: `Ta séance a changé de jour sur ce téléphone, mais ${coach} ne reçoit rien d'ici. ${sendItSelf(w, coach)}`,
      back: { from: m.from, to, name: m.name },
    });
  };

  /**
   * « Finalement, je la fais aujourd'hui » (feuille « Prévenir ») : la séance revient à son jour, par la commande de retour
   * du moteur (`unmoveSession`), annulable. Le « Annuler » du toast du déplacement a pu disparaître pendant la lecture.
   */
  const putBack = () => {
    const b = reach && reach.back;
    setReach(null);
    if (!b || !me) return;
    const at = Date.now();
    const token = store.update("Séance remise à son jour", x => E.unmoveSession(x, { clientId: me.id, date: b.to, by: "eleve" }, at));
    if (!token) { toast("Cette séance ne peut plus changer de jour.", { tone: "info" }); return; }
    haptic("ok");
    toast(E.endDot(`${b.name}${NB}: remise ${E.aJour(b.from, E.todayOf(me, at))}`), { tone: "ok", undo: () => store.revert(token) });
  };
  const rb = reach && reach.back && me ? reach.back : null;
  // Seulement tant que le retour est possible (jour d'origine encore libre, pas passé).
  const back = rb && me && E.moveBack(w, me.id, rb.to, now, "eleve") ? { label: backLabel(rb.from, E.todayOf(me, now)), onClick: putBack } : null;

  const sheets = me ? html`
    ${moving && html`<${MoveSheet} w=${w} clientId=${me.id} from=${moving.from} now=${now} by="eleve" tellAfter=${unreached}
      top=${moving.from === E.todayOf(me, now) && html`<${ShortOffer} w=${w} me=${me} now=${now} base=${base} onClose=${() => setMoving(null)} />`}
      onClose=${() => setMoving(null)} onDone=${done} onUndo=${() => setReach(null)} />`}
    ${coach && html`<${ReachSheet} open=${!!reach} coach=${coach} text=${reach ? reach.text : ""} title=${reach ? reach.title : undefined}
      lead=${reach ? reach.lead : undefined} back=${back} onClose=${() => setReach(null)} />`}` : null;
  return { open, sheets, hasCoach };
}
