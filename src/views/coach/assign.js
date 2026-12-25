// @ts-check
/**
 * Donner un programme (bibliothèque ou « Mes programmes ») à des élèves : « Pour qui ? », puis « Quand ? ». Des cases à
 * cocher, ce que chacun suit aujourd'hui, et la barre du bas dit quand il commence. `assignProgram`, avec Annuler et
 * retour aux programmes. Le choix du début et l'aperçu des séances (calculé sur une copie simulée du monde, rien n'est
 * écrit) sont à côté sur ordinateur, sous l'élève quand on vient pour lui seul, sinon dans la feuille « Quand ? ».
 * Contrat K7 : la source peut aussi être le programme d'un élève (dupliqué dans « Mes programmes », puis donné) ;
 * `?eleve=<id>` coche cet élève d'emblée, `&cycle=1` titre « Nouveau cycle pour Julie ». Début différé : dès qu'un
 * élève coché a un programme en cours qui a une fin, « Quand ? » propose de commencer à la fin de ce programme (par
 * défaut) ou de le remplacer dès sa prochaine séance.
 * Nom vu par les élèves (CP-17) : proposé sans prénom d'élève ni remarque interne, modifiable (« ⋯ »), alerte s'il garde
 * le prénom d'un autre élève. Avant de donner à plusieurs (CP-15) : confirmation avec ce qui mérite un regard (santé,
 * reprise face à un programme exigeant, programme déjà suivi), chaque groupe à décocher. « Changer de programme » pour
 * l'élève venu de sa fiche ou d'un nouveau cycle (CP-16), sans la liste de tous les élèves.
 */
import { html, useMemo, useRef, useState, useSeeded } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { store, useWorld, useNow } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { addDays, fmtDM, tsAt } from "../../lib/dates.js";
import { cap, joinFr, plural } from "../../lib/format.js";
import { APP_NAME } from "../../config.js";
import { isLinked } from "../../lib/link.js";
import * as E from "../../engine/index.js";
import { careZonesOf } from "../../engine/session.js";
import { awayTail } from "./away.js";
import { programSummary, cleanProgramName, firstNamesIn, itemsOf } from "../../domain/program.js";
import { getExercise, normText } from "../../domain/exercises.js";
import { isFlagged } from "../../domain/health.js";
import { zoneLabel } from "../../domain/zones.js";
import { TEMPLATES } from "../../domain/templates.js";
import { careCheck } from "./client-care.js";
import { Avatar, Button, Empty, Notice, SearchInput, TopBar } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { Sheet } from "../../ui/sheet.js";
import { More } from "../../ui/more.js";
import { useToast } from "../../ui/screen.js";
import { uid } from "../../lib/ids.js";
import { goalIcon, goalLabel, isLibrary, perWeek, programFacts, studentsLabel, quote, dayLabel, deNom, dot, nameOf } from "./programs-bits.js";
import { useWidth, TextField } from "./editor-fields.js";
import { wordPlural } from "./shell.js";
import { duplicateProgram } from "./editor-model.js";

/** @typedef {import("../../lib/types.js").Program} Program */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {{ date: string, name: string, today: boolean }} Upcoming */
/** `back` : « Tu pourras y revenir… », "" sinon. @typedef {{ upcoming: Upcoming[], souple: boolean, startsOn: string|null, back: string }} Preview */
/** Quand commence le programme assigné (K7) : à la fin du programme actuel, ou tout de suite. @typedef {'apres'|'maintenant'} StartPick */
/** Élève dont le programme actuel a une fin à venir : il peut commencer le lendemain (`startsOn` ; vide : suivi en pause sans date
 * de reprise, le jour n'est pas connu). @typedef {{ id: string, startsOn: string, endsOn: string, week: number, weeks: number }} Later */
/** « le lundi 28 déc. », « après la reprise du suivi ». @param {string} on */
const startWords = on => (on ? `le ${dayLabel(on)}` : "après la reprise du suivi");
/** Point à vérifier avant de donner (CP-15) : un groupe d'élèves, à décocher pour ne pas le leur donner. @typedef {{ id: string, icon: string, title: string, sub: string, ids: string[] }} Check */

/** Largeur (px) de la vue à partir de laquelle la liste et le résumé sont côte à côte. */
const WIDE = 860;
/** Recherche affichée au-delà de ce nombre d'élèves. */
const SEARCH_FROM = 7;

/** @param {string} path */
function idFromPath(path) {
  const seg = path.split("/").filter(Boolean).pop() || "";
  try { return decodeURIComponent(seg); } catch { return seg; }
}

/** Élève actif (le statut absent vaut « actif »). @param {Client|null|undefined} c */
const isActive = c => !!c && (!c.status || c.status === "actif");

/**
 * Source d'une assignation : un modèle (bibliothèque ou « Mes programmes »), sinon le programme d'un élève (K7).
 * @param {World} w @param {string} id @returns {Program|null}
 */
export function sourceOf(w, id) {
  return E.templateOf(w, id) || (w.programs || []).find(p => !!p && p.id === id && !!p.clientId) || null;
}

/**
 * Élèves (parmi `ids`) dont le programme en cours a une fin à venir (K7) : ils peuvent commencer le nouveau programme
 * le lendemain de cette fin. Même calcul que le moteur (`E.programProgress`) : un programme sans durée, déjà fini, ou
 * un invité pas encore arrivé n'en font pas partie (ils commencent tout de suite).
 * @param {World} w @param {string[]} ids @param {number} now @returns {Later[]}
 */
export function laterOf(w, ids, now) {
  /** @type {Later[]} */
  const out = [];
  for (const id of ids) {
    const pp = E.programProgress(w, id, now);
    if (pp && !pp.over) out.push({ id, startsOn: pp.open ? "" : addDays(pp.endsOn, 1), endsOn: pp.endsOn, week: pp.week, weeks: pp.weeks });
  }
  return out;
}

/**
 * Assigne la source aux élèves choisis, en un seul changement rejouable (l'id de la copie vient de l'appelant).
 * Programme d'élève : d'abord dupliqué dans « Mes programmes » sous son nom, puis assigné comme un modèle ; son
 * élève garde son historique, la copie neuve remplace l'ancienne.
 * `later` (K7) : élèves qui commencent à la fin de leur programme actuel (`start: "apres_actuel"`), les autres tout
 * de suite. Ils viennent de `laterOf`, calculé avec le même `now`.
 * `name` (CP-17) : le nom que voient les élèves, s'il diffère de celui de la source.
 * @param {World} w @param {Program} src @param {string[]} clientIds @param {string} copyId @param {number} now
 * @param {string[]} [later] @param {string} [name] @returns {World}
 */
export function assignFrom(w, src, clientIds, copyId, now, later = [], name = "") {
  const late = clientIds.filter(id => later.includes(id));
  const soon = clientIds.filter(id => !later.includes(id));
  const shown = name && name.trim() !== src.name ? { name: name.trim() } : {};
  /** @param {World} n @param {string} templateId */
  const give = (n, templateId) => {
    let r = n;
    if (soon.length) r = E.assignProgram(r, { templateId, clientIds: soon, ...shown }, now);
    if (late.length) r = E.assignProgram(r, { templateId, clientIds: late, start: "apres_actuel", ...shown }, now);
    return r;
  };
  if (!src.clientId) return give(w, src.id);
  // duplicateProgram retire déjà le lien vers le modèle et les empreintes de la copie (templateItems, templateHead,
  // templateSessions).
  const copy = duplicateProgram(src, { id: copyId, now, name: src.name });
  const n = E.updateProgram(w, { program: copy }, now);
  if (n === w || !E.templateOf(n, copyId)) return w;
  const done = give(n, copyId);
  return done === n ? w : done;
}

/**
 * Nom proposé aux élèves (CP-17) : celui de la source sans prénom d'élève, sans remarque « ⚠ » ni capitales
 * (`cleanProgramName`) ; celui de la source s'il ne reste rien.
 * @param {Program} src @param {string[]} firstNames prénoms des élèves du coach
 */
export function shownNameOf(src, firstNames) {
  return cleanProgramName(src.name, { firstNames }).name || src.name;
}

/** Rang du suivi dans l'app : un élève en dessous du programme mérite un regard. */
const RANK = /** @type {Record<string, number>} */ ({ essentiel: 1, complet: 2, expert: 3 });
/** Élève à ménager : suivi Essentiel, ou en reprise (remise en forme, santé et bien-être). @param {Client} c */
const gentle = c => c.level === "essentiel" || (!!c.goal && (c.goal.type === "remise_en_forme" || c.goal.type === "sante_bien_etre"));
/** « Nina », « Nina et Paul », « Nina, Paul et 3 autres » ; deux Julie : « Julie Mo. et Julie Ma. ». @param {Client[]} list @param {World} [w] */
export const someNames = (list, w) => {
  const name = (/** @type {Client} */ c) => (w && E.shownName(w, c)) || c.firstName;
  return list.length > 3 ? joinFr([...list.slice(0, 2).map(name), `${list.length - 2} autres`]) : joinFr(list.map(name));
};

/**
 * Ce qui mérite un regard avant d'assigner `t` à ces élèves (CP-15), par groupes. D'abord ce qui passe avant tout
 * programme (VC-06) : un signe grave signalé, le feu vert d'un médecin attendu, une douleur forte. Puis questionnaire santé
 * « oui » pas encore vu avec le coach ; élèves en reprise ou en suivi Essentiel face à un programme exigeant (suivi Expert ou public
 * confirmé) ; programme déjà suivi (une copie neuve remplace la leur, réglages propres compris). Une zone à ménager n'en est pas un :
 * l'app s'en sert déjà (`zonesLine`). Un élève n'apparaît que dans le premier groupe qui le concerne.
 * @param {World} w @param {Program} t @param {Client[]} chosen @param {number} [now] @returns {Check[]}
 */
export function assignChecks(w, t, chosen, now = Date.now()) {
  /** @type {Check[]} */
  const out = [];
  /** @type {Set<string>} */
  const seen = new Set();
  /**
   * @param {string} id @param {string} icon @param {Client[]} list @param {(l: Client[]) => string} title
   * @param {string|((many: boolean) => string)} sub
   */
  const add = (id, icon, list, title, sub) => {
    const fresh = list.filter(c => !seen.has(c.id));
    if (!fresh.length) return;
    for (const c of fresh) seen.add(c.id);
    out.push({ id, icon, title: title(fresh), sub: typeof sub === "function" ? sub(fresh.length > 1) : sub, ids: fresh.map(c => c.id) });
  };
  // Un élève par ligne : ce qui est arrivé, quand, et ce que l'app fait déjà de ses séances.
  for (const c of chosen) {
    const care = E.careNow(w, c, now), wait = E.clearanceWait(c, E.daysOf(w, c.id)), today = E.todayOf(c, now), dark = !!care && care.kind === "alerte" && care.alert.kind === "idees_noires";
    if (!care && !wait) continue;
    const gentleNow = "L'avis d'un médecin est attendu : quel que soit le programme, ses séances restent douces (marche et mobilité, sans charge).";
    add(`soin-${c.id}`, "shield-alert", [c], l => (!care ? `${someNames(l, w)} attend le feu vert d'un médecin`
      : care.kind === "alerte" ? `${someNames(l, w)} a signalé ${E.alertWhat(/** @type {any} */ (care.alert.kind))} ${E.dayWord(care.alert.date, today)}` : `${someNames(l, w)} : ${care.pain.score}/10 ${E.zoneAu(care.pain.zone)} ${E.dayWord(care.pain.date, today)}`),
      !care ? gentleNow : `Prends d'abord de ses nouvelles.${wait && !dark ? ` ${gentleNow}` : care.kind === "douleur" ? " Une douleur aussi forte passe avant un nouveau programme." : ""}`);
  }
  const flagged = chosen.filter(c => !!c.health && (c.health.flagged || isFlagged(c.health.answers)) && !c.health.coachAck);
  add("sante", "shield-alert", flagged, l => `${someNames(l, w)} : questionnaire santé « oui »`,
    many => `Tu n'as pas encore confirmé avoir vu ${many ? "leurs" : "ses"} réponses (dans « Aujourd'hui »).`);
  // Grossesse, avis attendu (ELV-06) : ce que l'app fera de ce programme.
  for (const c of chosen) { const x = careCheck(w, c, t); if (x) add(`avis-${c.id}`, "heart", [c], () => x.title, x.sub); }
  const demanding = t.level === "expert" || t.audience === "confirme";
  const below = demanding ? chosen.filter(c => gentle(c) || (RANK[c.level] || 0) < (RANK[t.level] || 0)) : [];
  add("niveau", "triangle-alert", below, l => `${someNames(l, w)} : en reprise ou en suivi Essentiel`,
    `Ce programme est pensé pour ${t.level === "expert" ? "le suivi Expert" : "un public confirmé"}.`);
  const again = chosen.filter(c => { const p = E.programFor(w, c.id); return !!p && (p.templateId === t.id || p.id === t.id); });
  add("deja", "repeat", again, l => `${someNames(l, w)} ${l.length > 1 ? "suivent" : "suit"} déjà ce programme`,
    many => many ? "Une copie neuve remplace la leur : leurs réglages propres (charges, alternatives, jours) repartent du modèle."
      : "Une copie neuve remplace la sienne : ses réglages propres (charges, alternatives, jours) repartent du modèle.");
  return out;
}

/**
 * Ce qui passe avant tout programme, dit sur la rangée de l'élève : jamais seulement plus bas ou derrière un geste.
 * @param {World} w @param {Client} c @param {number} now
 */
export function careLine(w, c, now) {
  const care = E.careNow(w, c, now), today = E.todayOf(c, now);
  if (care && care.kind === "alerte") return `A signalé ${E.alertWhat(/** @type {any} */ (care.alert.kind))} ${E.dayWord(care.alert.date, today)}`;
  if (care && care.kind === "douleur") return `Douleur ${care.pain.score}/10 ${E.zoneAu(care.pain.zone)} ${E.dayWord(care.pain.date, today)}`;
  if (E.clearanceWait(c, E.daysOf(w, c.id))) return "Attend le feu vert d'un médecin";
  return c.health && (c.health.flagged || isFlagged(c.health.answers)) && !c.health.coachAck ? "Questionnaire santé à lire" : "";
}

/**
 * Zones à ménager d'un élève coché, dites une fois, sur sa rangée, sans rien à cocher (RC1-26) : ses séances les épargnent déjà
 * (« Zones à ménager du profil santé », engine/session.js), sauf un exercice que l'app ne connaît pas : elle ne promet pas de l'adapter.
 * "" : aucune. @param {Client} c @param {Program} t
 */
export function zonesLine(c, t) {
  const zones = careZonesOf(c).map(z => zoneLabel(z).toLowerCase());
  if (!zones.length) return "";
  const known = (t.sessions || []).every(s => itemsOf(s).every(it => !!getExercise(it.exerciseId || "")));
  return `${cap(joinFr(zones))} à ménager : l'app adapte ${known ? "ses exercices" : "les exercices qu'elle connaît"}.`;
}

/**
 * Confirmer avant d'assigner (CP-15) : à partir de 3 élèves, ou dès 2 s'il y a un point à vérifier ou des programmes
 * en cours remplacés tout de suite. Un seul élève : tout est déjà dit dans l'aperçu.
 * @param {number} n @param {number} checks @param {number} replacing
 */
export const needsConfirm = (n, checks, replacing) => n >= 3 || (n >= 2 && (checks > 0 || replacing > 0));

/**
 * Où revenir après l'assignation. Nouveau cycle d'un élève (« Prévoir » ou « Lancer », venu de sa fiche) : l'onglet
 * Programme de sa fiche ; prévu pour plus tard (`planned`), la carte « Ensuite » y est montrée (`&suite=1`).
 * Sinon : la liste des programmes.
 * @param {string} base @param {boolean} isCycle @param {string[]} ids élèves assignés @param {string} [targetId] l'élève du cycle
 * @param {boolean} [planned] le cycle commence plus tard (début différé)
 */
export function afterAssign(base, isCycle, ids, targetId, planned = false) {
  return isCycle && ids.length === 1 && !!targetId && ids[0] === targetId
    ? `${base}/eleve/${encodeURIComponent(targetId)}?tab=programme${planned ? "&suite=1" : ""}` : `${base}/programmes`;
}

/**
 * Ceux à qui leur programme d'aujourd'hui pourra être rendu (« Revenir à… » sur leur fiche, VC-07) s'il est remplacé tout de suite.
 * @param {World} w @param {Program} t @param {Client[]} list @param {number} now @returns {Client[]}
 */
export function returnable(w, t, list, now) {
  const sim = list.length ? assignFrom(w, t, list.map(c => c.id), "prg_apercu", now, []) : w;
  return sim === w ? [] : list.filter(c => !!c.programId && E.canComeBack(sim, c.id, c.programId, now));
}

/**
 * « Tu pourras y revenir pendant 4 semaines, depuis sa fiche. » : `backs` parmi les `n` programmes remplacés ; "" : aucun.
 * @param {Client[]} backs @param {number} n @param {World|null} [w]
 */
export function returnText(backs, n, w = null) {
  if (!backs.length) return "";
  const where = backs.length > 1 ? "leur" : "sa", who = backs.length < n ? `Pour ${someNames(backs, w)}, tu` : "Tu";
  return `${who} pourras y revenir pendant ${E.RETURN_DAYS / 7} semaines, depuis ${where} fiche.`;
}

/**
 * Séances que verrait cet élève avec une copie neuve du modèle : on assigne sur une copie du monde (fonction pure,
 * rien n'est enregistré) puis on lit son agenda ; début différé (`late`) : l'agenda du jour où il commence.
 * @param {World} w @param {Program} t @param {Client} c @param {number} now @param {boolean} late
 * @returns {Preview|null}
 */
function previewFor(w, t, c, now, late) {
  let sim = assignFrom(w, t, [c.id], "prg_apercu", now, late ? [c.id] : []);
  if (sim === w) return null;
  const back = !late && !!c.programId && E.canComeBack(sim, c.id, c.programId, now) ? returnText([c], 1) : "";
  // Suivi en pause : l'agenda d'après la reprise prévue ; sans date, aucun jour à montrer.
  if (c.status === "en_pause") {
    const on = E.resumePlanned(c, E.todayOf(c, now));
    if (!on) return { upcoming: [], souple: false, startsOn: late ? "" : null, back };
    now = tsAt(on, 12, 0, E.tzOf(c));
    sim = E.setClientStatus(sim, { clientId: c.id, status: "actif" }, now);
  }
  const sc = E.clientOf(sim, c.id);
  const nx = sc && sc.nextProgram;
  const at = nx ? tsAt(nx.startsOn, 12, 0, E.tzOf(c)) : now;
  const ag = E.agendaFor(nx ? E.startNextProgram(sim, c.id, at) : sim, c.id, at);
  if (!ag) return null;
  const today = E.todayOf(c, now);
  const upcoming = ag.days
    .filter(d => d.date >= ag.date && d.kind === "seance" && !d.optional && (d.status === "prevue" || d.status === "aujourdhui"))
    .slice(0, 4)
    .map(d => ({ date: d.date, name: d.name || "Séance", today: d.date === today }));
  return { upcoming, souple: !!ag.schedule && ag.schedule.mode === "souple", startsOn: nx ? nx.startsOn : null, back };
}

/** @param {{ base: string, mode?: 'demo'|'solo' }} props */
export function AssignView({ base }) {
  const w = useWorld();
  const nav = useNav();
  const t = sourceOf(w, idFromPath(nav.path));
  if (!t) {
    return html`<div class="scroll">
      <${TopBar} title="Programme" fallback=${`${base}/programmes`} />
      <div class="page">
        <${Empty} icon="clipboard-list" title="Programme introuvable" text="Il a peut-être été supprimé. Choisis-en un autre dans tes programmes."
          action=${html`<${Button} kind="primary" icon="arrow-left" onClick=${() => nav.go(`${base}/programmes`)}>Voir les programmes<//>`} />
      </div>
    </div>`;
  }
  return html`<${Assign} key=${`${t.id}|${nav.params.eleve || ""}`} base=${base} t=${t} eleve=${nav.params.eleve || ""} cycle=${nav.params.cycle === "1"} />`;
}

/** @param {{ base: string, t: Program, eleve: string, cycle: boolean }} props */
function Assign({ base, t, eleve, cycle }) {
  const w = useWorld();
  const nav = useNav();
  const toast = useToast();
  const tick = useNow(60000);
  const rootRef = useRef(/** @type {HTMLDivElement|null} */ (null));
  const width = useWidth(rootRef);
  const wide = width >= WIDE;
  const word = (w.coach && w.coach.word) || "élève";
  const [q, setQ] = useState("");
  const [pick, setPick] = useState(/** @type {StartPick|null} */ (null));
  const owner = t.clientId ? E.clientOf(w, t.clientId) : null;
  // « Changer de programme » (CP-16) ; la liste de tous les élèves, repliée quand on vient pour un seul élève.
  const [picker, setPicker] = useState(false);
  const [everyone, setEveryone] = useState(false);
  // « ⋯ » : changer le nom vu par les élèves ; téléphone : la feuille « Quand ? ».
  const [naming, setNaming] = useState(false);
  const [look, setLook] = useState(false);
  // Confirmation avant d'assigner à plusieurs (CP-15) ; une seule assignation par geste (double tap).
  const [ask, setAsk] = useState(false);
  const doneRef = useRef(false);
  // Nom vu par les élèves (CP-17) : proposé sans prénom d'élève ni remarque interne ; null tant que le coach n'y touche pas.
  const firstNames = useMemo(() => (w.clients || []).map(c => (c ? c.firstName : "")).filter(Boolean), [w.clients]);
  const proposed = useMemo(() => shownNameOf(t, firstNames), [t.name, firstNames]);
  const [typed, setTyped] = useState(/** @type {string|null} */ (null));
  const shownName = (typed ?? proposed).trim() || proposed;

  const clients = useMemo(() => {
    // Venu de la fiche d'un élève en pause (préparer son prochain cycle) : lui aussi, son programme l'attend.
    const list = (w.clients || []).filter(c => isActive(c) || (!!c && c.id === eleve && c.status === "en_pause"));
    /** @param {Client} c */
    const has = c => (E.programFor(w, c.id) ? 1 : 0);
    // Nouveau cycle : l'élève concerné en tête de liste, déjà coché.
    /** @param {Client} c */
    const head = c => (cycle && c.id === eleve ? 0 : 1);
    return list.sort((a, b) => head(a) - head(b) || has(a) - has(b) || a.firstName.localeCompare(b.firstName, "fr") || (a.lastName || "").localeCompare(b.lastName || "", "fr"));
  }, [w, cycle, eleve]);
  const target = eleve ? clients.find(c => c.id === eleve) || null : null;
  const [sel, setSel] = useState(/** @type {string[]} */ (target ? [target.id] : []));
  const isCycle = cycle && !!target;
  // Venu pour un seul élève (sa fiche, un nouveau cycle) : lui seul, les autres à la demande (CP-16, CP-32).
  const single = !!target && !everyone;
  // « Quand ? » et l'aperçu sur la page (à côté, ou sous la seule personne), sinon dans une feuille ouverte par la barre.
  const inline = wide || single;
  const away = (w.clients || []).filter(c => c && !isActive(c)).length;
  const current = useMemo(() => new Map(clients.map(c => [c.id, E.programFor(w, c.id)])), [w, clients]);
  // Fin du programme actuel de chaque élève (K7) : de quoi proposer « à la fin de son programme actuel ».
  const ends = useMemo(() => new Map(laterOf(w, clients.map(c => c.id), Date.now()).map(l => [l.id, l])), [w, clients, tick]);
  const nq = normText(q).trim();
  const shown = single && target ? [target] : nq ? clients.filter(c => normText(`${c.firstName} ${c.lastName || ""} ${(c.tags || []).join(" ")}`).includes(nq)) : clients;
  const chosen = sel.map(id => clients.find(c => c.id === id)).filter(/** @returns {c is Client} */ c => !!c);
  const first = chosen[0] || null;
  /** @type {Later[]} */
  const later = chosen.map(c => ends.get(c.id)).filter(/** @returns {l is Later} */ l => !!l);
  const start = /** @type {StartPick} */ (later.length ? pick || "apres" : "maintenant");
  const late = start === "apres";
  const firstLate = late && !!first && ends.has(first.id);
  const preview = useMemo(() => (first ? previewFor(w, t, first, Date.now(), firstLate) : null), [w, t, first && first.id, tick, firstLate]);
  const again = chosen.filter(c => { const p = current.get(c.id); return !!p && (p.templateId === t.id || p.id === t.id); });
  const progress = useMemo(() => (isCycle && target ? E.programProgress(w, target.id, Date.now()) : null), [w, isCycle, target && target.id, tick]);
  const minutes = programFacts(t).minutes;
  const cares = useMemo(() => new Map(clients.map(c => [c.id, careLine(w, c, Date.now())])), [w, clients, tick]);

  /** @param {string} id */
  const toggle = id => { haptic("tick"); setSel(s => (s.includes(id) ? s.filter(x => x !== id) : [...s, id])); };
  const allShown = shown.length > 0 && shown.every(c => sel.includes(c.id));
  const toggleAll = () => {
    haptic("tick");
    const ids = shown.map(c => c.id);
    // Tout sélectionner : chacun commence à la fin de son programme actuel, par défaut (CP-15).
    if (!allShown) setPick(null);
    setSel(s => (allShown ? s.filter(x => !ids.includes(x)) : [...s, ...ids.filter(x => !s.includes(x))]));
  };

  // Ce qui mérite un regard (CP-15), et les programmes en cours arrêtés tout de suite.
  const checks = useMemo(() => assignChecks(w, t, chosen, Date.now()), [w, t, sel.join("|"), tick]);
  const replacing = late ? [] : chosen.filter(c => !!current.get(c.id) && ends.has(c.id));
  const backs = useMemo(() => (ask ? returnable(w, t, replacing, Date.now()) : []), [ask, w, t, sel.join("|"), late, tick]);
  // Prénom d'un autre élève dans le nom vu par les élèves (CP-17) : le sien seul ne compte pas.
  const leak = firstNamesIn(shownName, firstNames).filter(f => !(chosen.length === 1 && normText(f) === normText(chosen[0].firstName)));

  const assign = () => {
    if (!chosen.length) return;
    setLook(false);
    if (needsConfirm(chosen.length, checks.length, replacing.length)) { haptic("tap"); setAsk(true); return; }
    doAssign(chosen.map(c => c.id));
  };
  /** @param {string[]} ids */
  const doAssign = ids => {
    if (!ids.length || doneRef.current) return;
    const now = Date.now();
    const copyId = uid("prg");
    const token = store.update(`${isCycle ? "Nouveau cycle" : "Programme donné"} : ${shownName}`,
      x => assignFrom(x, t, ids, copyId, now, late ? laterOf(x, ids, now).map(l => l.id) : [], shownName));
    if (!token) { toast("Rien n'a changé : réessaie dans un instant.", { tone: "info" }); return; }
    doneRef.current = true;
    setAsk(false);
    haptic("success");
    const one = ids.length === 1;
    const one1 = one ? E.clientOf(token, ids[0]) : null;
    const who = one1 ? nameOf(one1) : studentsLabel(ids.length, word);
    // Jours réels relus dans le monde écrit : qui attend la fin de son programme actuel, et jusqu'à quand.
    const waits = ids.map(id => E.clientOf(token, id)).filter(c => !!c && !!c.nextProgram).map(c => E.nextStartOf(c, E.todayOf(c, now)) || "");
    const rest = ids.length - waits.length;
    const text = !waits.length
      ? `${isCycle && one ? "Nouveau cycle donné" : "Programme donné"} à ${who}. Il démarre à ${one ? "sa" : "leur"} prochaine séance.`
      : one ? dot(`${isCycle ? "Nouveau cycle prévu" : "Programme prévu"} pour ${who} : il commence ${startWords(waits[0])}`)
      : !rest ? `Programme donné à ${who}. Chacun le commence à la fin de son programme actuel.`
      : `Programme donné à ${who} : ${waits.length > 1 ? `${waits.length} le commencent à la fin de leur programme actuel` : "1 le commence à la fin de son programme actuel"}, ${rest > 1 ? "les autres dès leur prochaine séance" : "l'autre dès sa prochaine séance"}.`;
    toast([text, awayTail(token, ids)].filter(Boolean).join(" "), { tone: "ok", undo: () => store.revert(token) });
    nav.go(afterAssign(base, isCycle, ids, target ? target.id : "", waits.length > 0), { replace: true });
  };

  const n = chosen.length;
  const forTarget = n === 1 && !!first && !!target && first.id === target.id;
  const cta = !n ? `Coche un ${word}` : isCycle && forTarget && first ? `${firstLate ? "Prévoir" : "Lancer"} le nouveau cycle ${deNom(nameOf(first))}`
    : first && n === 1 ? `Donner à ${nameOf(first)}` : `Donner à ${studentsLabel(n, word)}`;
  // « Nouveau cycle pour Julie » quand il tient dans la barre (côtés de 104 px, ~9 px par caractère) ; sinon
  // « Nouveau cycle », et le prénom passe dans la première ligne de la page.
  const fullTitle = isCycle && target ? `Nouveau cycle pour ${nameOf(target)}` : "";
  const fits = !!fullTitle && width - 224 >= fullTitle.length * 9;
  const title = isCycle ? (fits ? fullTitle : "Nouveau cycle") : single && target ? `Pour ${nameOf(target)}` : "Pour qui ?";
  const lead = isCycle && target && !fits && html`<p class="cb-as-lead">Pour <strong>${nameOf(target)}</strong>${current.get(target.id)
    ? html`, à la suite de <span class="wrap-any">${quote(/** @type {Program} */ (current.get(target.id)).name)}</span>` : ""}.</p>`;

  const from = t.clientId ? `Programme ${owner ? deNom(nameOf(owner)) : `de ton ${word}`}, ` : "";
  const renamed = proposed !== t.name && typed == null && !naming;
  const head = html`<section class="card cb-as-tpl" aria-labelledby="cb-as-name">
    <span class="tile" aria-hidden="true"><${Icon} name=${goalIcon(t.goal)} /></span>
    <div class="grow stack cb-as-tpl-text" style="--gap:2px">
      <h2 class="h3 wrap-any" id="cb-as-name">${t.name}</h2>
      <span class="subline">${from}${perWeek(t)}${!from && minutes ? `, ${minutes}\u00a0min` : ""}</span>
      ${renamed && html`<span class="subline wrap-any">Tes ${wordPlural(word)} liront ${quote(proposed)}.</span>`}
      ${target && html`<div class="cb-as-change">
        <${Button} kind="secondary" size="s" icon="repeat" onClick=${() => setPicker(true)}>Changer de programme<//>
      </div>`}
    </div>
    <${More} title=${t.name} label="Plus d'options" class="cb-as-dots" items=${[
      { icon: "eye", label: "Voir le programme", onClick: () => nav.go(`${base}/programme/${encodeURIComponent(t.id)}`) },
      !naming && { icon: "pencil", label: `Changer le nom que verront tes ${wordPlural(word)}`, onClick: () => setNaming(true) },
    ]} />
  </section>`;

  const list = clients.length
    ? html`<section class="stack cb-as-who" style="--gap:12px" aria-label="Pour qui ?">
        ${!single && clients.length >= SEARCH_FROM && html`<${SearchInput} value=${q} onInput=${setQ} placeholder="Prénom, nom ou étiquette" label=${`Rechercher un ${word}`} />`}
        ${!single && html`<div class="section-head">
          <h2 class="h3">Tes ${wordPlural(word)}</h2>
          <button type="button" class="link cb-as-all" onClick=${toggleAll} disabled=${!shown.length}>${allShown ? "Tout décocher" : "Tout cocher"}</button>
        </div>`}
        ${shown.length
          ? html`<div class="list cb-as-list" role="group" aria-label=${`Tes ${wordPlural(word)}`}>
              ${shown.map(c => { const e = late ? ends.get(c.id) : null; return html`<${ClientCheck} key=${c.id} c=${c} on=${sel.includes(c.id)} prog=${current.get(c.id) || null} t=${t} care=${cares.get(c.id) || ""}
                onToggle=${toggle} cycle=${isCycle && !!target && c.id === target.id} after=${e ? (e.startsOn ? `dès le ${fmtDM(e.startsOn)}` : "après la reprise") : ""} />`; })}
            </div>`
          : html`<p class="cb-none">Aucun ${word} ne correspond à ${quote(q.trim())}.</p>`}
        ${single && clients.length > 1 && html`<button type="button" class="link small cb-as-more" onClick=${() => { haptic("tick"); setEveryone(true); }}>
          Donner aussi à d'autres ${wordPlural(word)}</button>`}
        ${!single && away > 0 && html`<p class="xs muted cb-as-away">${away > 1 ? `Les ${studentsLabel(away, word)} en pause ou au suivi terminé n'apparaissent pas ici.` : `Un ${word} en pause ou au suivi terminé n'apparaît pas ici.`}</p>`}
      </section>`
    : html`<div class="card cb-empty-card"><${Empty} icon="users" title=${`Aucun ${word} actif pour l'instant`}
        text=${`Ajoute un ${word} : ce programme l'attendra.`}
        action=${html`<${Button} kind="primary" icon="plus" onClick=${() => nav.go(`${base}/inviter`)}>${`Ajouter un ${word}`}<//>`} /></div>`;

  const when = later.length > 0 && html`<${WhenChoice} value=${start} onChange=${setPick} chosen=${chosen} later=${later} current=${current} sheet=${!inline} />`;
  const others = chosen.slice(1);
  const othersLate = late ? others.filter(c => ends.has(c.id)).length : 0;
  const pending = first ? nextOf(w, first) : null;
  // Élèves dont l'app est sur un autre téléphone (RC-06) : le dire avant d'assigner, pas seulement après.
  const far = awayTail(w, chosen.map(c => c.id));
  const summary = first && html`<${Summary} t=${t} first=${first} n=${n} preview=${preview} prog=${first ? current.get(first.id) || null : null}
    again=${again} word=${word} cycle=${isCycle && !!first && !!target && first.id === target.id} progress=${progress}
    startsOn=${firstLate && preview ? preview.startsOn : null} othersLate=${othersLate} pending=${pending}
    checks=${checks.filter(c => c.id !== "deja")} name=${shownName} far=${far} unseen=${E.studentAway(w, first)}
    resend=${!!first && !isLinked(w.ns) && E.awaitingInvite(first, E.daysOf(w, first.id))} />`;
  const nameCard = naming && html`<${ShownName} value=${typed ?? proposed} source=${t.name} leak=${leak} word=${word}
    onChange=${(/** @type {string} */ v) => setTyped(v)} />`;

  // Téléphone, plusieurs élèves à l'écran : la barre dit ce que fera le bouton ; le choix et l'aperçu sont à un toucher.
  const one = n === 1, busy = chosen.some(c => !!current.get(c.id));
  const soon = !later.length ? `${!busy ? "Commence" : one ? "Remplace son programme" : "Remplace leurs programmes"} ${busy ? "dès" : "à"} ${one ? "sa" : "leur"} prochaine séance.`
    : !late ? `${one ? "Remplace son programme" : "Remplace leurs programmes"} dès ${one ? "sa" : "leur"} prochaine séance.`
    : one ? dot(`Commence ${startWords(later[0].startsOn)}${later[0].startsOn ? ", à la fin de son programme" : ""}`)
    : later.length === n ? "Chacun commence à la fin de son programme."
    : `${later.length > 1 ? `${later.length} commencent à la fin de leur` : "1 commence à la fin de son"} programme, ${n - later.length > 1 ? "les autres" : "l'autre"} tout de suite.`;
  const regard = checks.filter(c => c.id !== "deja");
  const openLook = () => { haptic("tap"); setLook(true); };
  const button = html`<${Button} kind="primary" size="l" block icon=${n ? "check" : undefined} disabled=${!n} onClick=${assign}>${cta}<//>`;
  const sheets = html`
    <${Sheet} open=${look && !inline && !!first} onClose=${() => setLook(false)} title=${later.length ? "Quand ?" : "Ce qui va se passer"}
      footer=${html`<${Button} kind="secondary" onClick=${() => setLook(false)}>OK<//><${Button} kind="primary" onClick=${assign}>${cta}<//>`}>
      <div class="stack" style="--gap:20px">${when}${summary}</div>
    <//>
    <${ConfirmSheet} open=${ask} onClose=${() => setAsk(false)} onConfirm=${doAssign} chosen=${chosen} checks=${checks}
      replacing=${replacing} backs=${backs} late=${late} nLate=${late ? later.length : 0} name=${shownName} word=${word} far=${far} />
    <${ProgramPicker} open=${picker} onClose=${() => setPicker(false)} w=${w} t=${t} goal=${target && target.goal ? target.goal.type : t.goal}
      who=${target ? target.firstName : ""}
      onPick=${(/** @type {Program} */ p) => {
        setPicker(false);
        haptic("tap");
        nav.go(`${base}/assigner/${encodeURIComponent(p.id)}?eleve=${encodeURIComponent(target ? target.id : "")}${isCycle ? "&cycle=1" : ""}`, { replace: true });
      }} />`;

  return html`<div class=${`scroll cb-assign${wide ? " is-wide" : ""}`} ref=${rootRef}>
    <${TopBar} title=${title} fallback=${`${base}/programmes`} />
    ${wide
      ? html`<div class="page wide cb-as-cols">
          <div class="stack cb-as-main" style="--gap:20px">${lead}${head}${nameCard}${list}</div>
          ${clients.length > 0 && html`<aside class="cb-as-side" aria-label="Quand ?">
            <div class="stack" style="--gap:16px">${when}${summary}${button}</div>
          </aside>`}
        </div>`
      : html`<div class="page cb-as-page">
          <div class="stack" style="--gap:20px">${lead}${head}${nameCard}${list}${inline && when}${inline && summary}</div>
        </div>
        ${clients.length > 0 && html`<div class="cb-bar"><div class=${`cb-bar-in${n && !inline ? " has-when" : ""}`}>
          ${n > 0 && !inline && html`
            ${regard.length > 0 && html`<button type="button" class="cb-bar-check" onClick=${openLook}><${Icon} name="triangle-alert" />
              <span class="grow">${regard.length > 1 ? plural(regard.length, "point à vérifier", "points à vérifier") : regard[0].title}</span><${Icon} name="chevron-right" /></button>`}
            <p class="cb-bar-when"><span class="grow" role="status">${soon}</span>
              <button type="button" class="link" aria-label=${later.length ? "Changer quand ça commence" : "Voir ce qui va se passer"} onClick=${openLook}>${later.length ? "Changer" : "Voir"}</button></p>`}
          ${button}</div></div>`}`}
    ${sheets}
  </div>`;
}

/**
 * Nom que verront les élèves (CP-17) : celui proposé (sans prénom d'élève ni remarque interne), à changer ici.
 * Prévient s'il contient le prénom d'un autre élève.
 * @param {{ value: string, source: string, leak: string[], word: string, onChange: (v: string) => void }} props
 */
function ShownName({ value, source, leak, word, onChange }) {
  return html`<section class="card cb-as-name" aria-labelledby="cb-as-name-t">
    <h2 class="small strong" id="cb-as-name-t">Nom que verront tes ${wordPlural(word)}</h2>
    <${TextField} value=${value} onChange=${onChange} label=${`Nom que verront tes ${wordPlural(word)}`} placeholder=${source} maxLength=${120} class="cb-as-name-in" />
    ${value.trim() !== source.trim() && html`<p class="xs muted cb-as-name-src wrap-any">Ton programme garde son nom : ${quote(source)}.</p>`}
    ${leak.length > 0 && html`<${Notice} tone="warn" icon="triangle-alert">
      Ce nom contient ${leak.length > 1 ? `les prénoms ${joinFr(leak)}` : `le prénom ${deNom(leak[0]).replace(/^d'|^de /, "")}`} : chaque ${word} qui reçoit ce programme le verra.
    <//>`}
  </section>`;
}

/**
 * Confirmation avant d'assigner à plusieurs (CP-15) : ce qui se passe pour leur programme en cours, puis chaque point
 * à vérifier, en groupe coché d'office : le décocher retire ces élèves de l'assignation.
 * @param {{ open: boolean, onClose: () => void, onConfirm: (ids: string[]) => void, chosen: Client[], checks: Check[],
 *   replacing: Client[], backs: Client[], late: boolean, nLate: number, name: string, word: string, far?: string }} props
 */
function ConfirmSheet({ open, onClose, onConfirm, chosen, checks, replacing, backs, late, nLate, name, word, far }) {
  const [off, setOff] = useSeeded(open, () => /** @type {string[]} */ ([]));
  const out = new Set(checks.filter(c => off.includes(c.id)).flatMap(c => c.ids));
  const ids = chosen.map(c => c.id).filter(id => !out.has(id));
  const n = chosen.length;
  /** @param {string} id */
  const toggle = id => { haptic("tick"); setOff(o => (o.includes(id) ? o.filter(x => x !== id) : [...o, id])); };
  const title = replacing.length ? `Remplacer le programme de ${studentsLabel(replacing.length, word)} ?` : `Donner à ${studentsLabel(n, word)} ?`;
  const what = late
    ? (nLate === n ? `Chaque ${word} le commence à la fin de son programme actuel.` : `${nLate > 1 ? `${nLate} le commencent à la fin de leur` : "1 le commence à la fin de son"} programme actuel, ${n - nLate > 1 ? "les autres dès leur" : "l'autre dès sa"} prochaine séance.`)
    : replacing.length
      ? `${replacing.length === n ? "Leur programme en cours s'arrête" : `Le programme en cours ${deNom(someNames(replacing, store.get()))} s'arrête`} à ${replacing.length > 1 ? "leur prochaine séance. Leur" : "sa prochaine séance. Son"} historique reste intact. ${returnText(backs, replacing.length, store.get())}`.trim()
      : `Chaque ${word} le commence à sa prochaine séance.`;
  return html`<${Sheet} open=${open} onClose=${onClose} title=${title}
    footer=${html`<${Button} kind="secondary" onClick=${onClose}>Annuler<//>
      <${Button} kind=${replacing.length ? "danger" : "primary"} disabled=${!ids.length} onClick=${() => onConfirm(ids)}>
        ${ids.length ? `Donner à ${studentsLabel(ids.length, word)}` : `Aucun ${word} choisi`}<//>`}>
    <div class="stack cb-as-confirm" style="--gap:14px">
      <p class="sub"><span class="strong wrap-any">${quote(name)}</span> pour ${studentsLabel(n, word)}. ${what}</p>
      ${far && html`<p class="small sub"><${Icon} name="smartphone" class="ca-inline" />${far}</p>`}
      ${checks.length > 0 && html`<div class="stack" style="--gap:8px">
        <h3 class="h3">À vérifier</h3>
        <p class="xs muted">Décoche une ligne pour ne pas leur donner ce programme.</p>
        <div class="list cb-as-checks" role="group" aria-label="À vérifier">
          ${checks.map(c => {
            const on = !off.includes(c.id);
            return html`<button type="button" key=${c.id} class=${`row cb-check-row cb-as-check${on ? " is-on" : ""}`} role="checkbox" aria-checked=${String(on)}
                onClick=${() => toggle(c.id)}>
              <span class="check" data-on=${String(on)} aria-hidden="true"><${Icon} name="check" stroke=${3} /></span>
              <span class="grow stack" style="--gap:2px">
                <span class="title wrap-any">${c.title}</span>
                <span class="subline wrap-any">${c.sub}</span>
              </span>
            </button>`;
          })}
        </div>
      </div>`}
    </div>
  <//>`;
}

/**
 * Choisir un autre programme pour cet élève (CP-16) : ceux du même objectif d'abord, « Mes programmes » avant la
 * bibliothèque. Le choix rouvre l'écran pour le même élève.
 * @param {{ open: boolean, onClose: () => void, w: World, t: Program, goal: string, who: string, onPick: (p: Program) => void }} props
 */
function ProgramPicker({ open, onClose, w, t, goal, who, onPick }) {
  const [q, setQ] = useSeeded(open, () => "");
  const all = useMemo(() => {
    const mine = (w.programs || []).filter(p => !!p && !p.clientId && !TEMPLATES.some(x => x.id === p.id))
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    return [...mine, ...TEMPLATES].filter(p => p.id !== t.id && p.id !== t.templateId);
  }, [w.programs, t.id, t.templateId]);
  const nq = normText(q).trim();
  const list = nq ? all.filter(p => normText(`${p.name} ${goalLabel(p.goal)}`).includes(nq)) : all;
  const same = list.filter(p => p.goal === goal);
  const rest = list.filter(p => p.goal !== goal);
  /** @param {Program} p */
  const row = p => html`<button type="button" key=${p.id} class="row cb-as-pick" onClick=${() => onPick(p)}>
    <span class="tile" aria-hidden="true"><${Icon} name=${goalIcon(p.goal)} /></span>
    <span class="grow stack" style="--gap:2px">
      <span class="title wrap-any">${p.name}</span>
      <span class="subline wrap-any">${[isLibrary(p) ? `Modèle ${APP_NAME}` : "Mon programme", goalLabel(p.goal), programSummary(p)].join(" · ")}</span>
    </span>
    <${Icon} name="chevron-right" class="chev" />
  </button>`;
  return html`<${Sheet} open=${open} onClose=${onClose} title="Changer de programme" size="full"
    footer=${html`<${Button} kind="secondary" block onClick=${onClose}>Garder ${quote(t.name)}<//>`}>
    <div class="stack" style="--gap:14px">
      ${who && html`<p class="sub">Le programme choisi sera proposé à ${who}, avec le même début.</p>`}
      ${all.length > 8 && html`<${SearchInput} value=${q} onInput=${setQ} placeholder="Programme ou objectif" label="Rechercher un programme" />`}
      ${same.length > 0 && html`<section class="stack" style="--gap:8px" aria-label=${`Même objectif : ${goalLabel(goal)}`}>
        <h3 class="h3">Même objectif : ${goalLabel(goal).toLowerCase()}</h3>
        <div class="list">${same.map(row)}</div>
      </section>`}
      ${rest.length > 0 && html`<section class="stack" style="--gap:8px" aria-label="Autres programmes">
        <h3 class="h3">${same.length ? "Autres programmes" : "Programmes"}</h3>
        <div class="list">${rest.map(row)}</div>
      </section>`}
      ${!list.length && html`<p class="cb-none">Aucun programme ne correspond à ${quote(q.trim())}.</p>`}
    </div>
  <//>`;
}

/** Cycle déjà prévu pour cet élève (K7) : son nom et son jour, ou null. @param {World} w @param {Client} c */
function nextOf(w, c) {
  const nx = c.nextProgram;
  const p = nx ? (w.programs || []).find(x => !!x && x.id === nx.programId) : null;
  return nx && p ? { name: p.name, startsOn: E.nextStartOf(c, E.todayOf(c, Date.now())) || "" } : null;
}

/**
 * « Quand ? » (K7) : commencer à la fin du programme actuel (choix par défaut quand il a une fin) ou le remplacer dès
 * la prochaine séance. Plusieurs élèves : chacun à sa date ; ceux sans fin à venir commencent tout de suite.
 * @param {{ value: StartPick, onChange: (v: StartPick) => void, chosen: Client[], later: Later[], current: Map<string, Program|null>, sheet?: boolean }} props `sheet` : dans la feuille, qui a déjà le titre
 */
function WhenChoice({ value, onChange, chosen, later, current, sheet = false }) {
  const one = chosen.length === 1;
  const c0 = chosen[0];
  const p0 = current.get(c0.id) || null;
  /** @param {string} id */
  const whoIs = id => { const c = chosen.find(x => x.id === id); return c ? nameOf(c) : ""; };
  let lateSub = "";
  if (one && p0) lateSub = `${later[0].startsOn ? dot(`Le ${dayLabel(later[0].startsOn)}`) : "Après la reprise du suivi."} ${nameOf(c0)} termine d'abord ${quote(p0.name)}.`;
  else {
    const shown = later.length > 3 ? later.slice(0, 2) : later;
    const more = later.length - shown.length;
    const dates = shown.map(l => `${whoIs(l.id)} ${l.startsOn ? `le ${fmtDM(l.startsOn)}` : "après la reprise du suivi"}`);
    const rest = chosen.filter(c => !later.some(l => l.id === c.id));
    lateSub = dot(joinFr(more ? [...dates, `${more} autres, à leur date`] : dates))
      + (rest.length === 1 ? ` ${nameOf(rest[0])} : dès sa prochaine séance.` : rest.length > 1 ? ` Les ${rest.length} autres : dès leur prochaine séance.` : "");
  }
  const opts = /** @type {{ v: StartPick, title: string, sub: string }[]} */ ([
    { v: "apres", title: `À la fin de ${one ? "son" : "leur"} programme actuel`, sub: lateSub },
    { v: "maintenant", title: `Dès ${one ? "sa" : "leur"} prochaine séance`,
      sub: one && p0 ? `${quote(p0.name)} s'arrête là.` : "Les programmes en cours s'arrêtent là. L'historique reste intact." },
  ]);
  /** @param {StartPick} v */
  const choose = v => { if (v !== value) { haptic("tick"); onChange(v); } };
  /** Flèches : passer d'un choix à l'autre (groupe de boutons radio). @param {KeyboardEvent} e */
  const onKey = e => {
    const d = /** @type {Record<string, number>} */ ({ ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 })[e.key];
    if (!d) return;
    e.preventDefault();
    const i = Math.max(0, opts.findIndex(o => o.v === value));
    const j = (i + d + opts.length) % opts.length;
    choose(opts[j].v);
    const btn = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.currentTarget).querySelectorAll('[role="radio"]')[j] || null);
    if (btn) btn.focus();
  };
  return html`<section class="stack cb-as-when" style="--gap:12px" aria-labelledby="cb-as-when-t">
    <h2 class=${sheet ? "sr-only" : "h3"} id="cb-as-when-t">Quand ?</h2>
    <div class="list cb-when" role="radiogroup" aria-labelledby="cb-as-when-t" onKeyDown=${onKey}>
      ${opts.map(o => {
        const on = o.v === value;
        return html`<button type="button" key=${o.v} class=${`row cb-when-row${on ? " is-on" : ""}`} role="radio" aria-checked=${String(on)}
            tabIndex=${on ? 0 : -1} onClick=${() => choose(o.v)}>
          <span class="cb-radio" aria-hidden="true"></span>
          <span class="grow stack" style="--gap:2px">
            <span class="title wrap-any">${o.title}</span>
            <span class="subline wrap-any">${o.sub}</span>
          </span>
        </button>`;
      })}
    </div>
  </section>`;
}

/**
 * Une rangée à cocher : avatar, nom, et ce que le programme remplace (ou, début différé, après quoi il vient).
 * @param {{ c: Client, on: boolean, prog: Program|null, t: Program, onToggle: (id: string) => void, cycle?: boolean, after?: string, care?: string }} props `care` : ce qui passe avant tout programme (`careLine`)
 */
function ClientCheck({ c, on, prog, t, onToggle, cycle, after, care = "" }) {
  const name = `${c.firstName} ${c.lastName || ""}`.trim();
  const same = !!prog && (prog.templateId === t.id || prog.id === t.id);
  const sub = cycle
    ? (prog ? (after ? `Nouveau cycle après ${quote(prog.name)}, ${after}` : `Nouveau cycle, remplace ${quote(prog.name)}`) : "Nouveau cycle")
    : same ? "Suit déjà ce programme"
    : !prog ? "Sans programme" : !on ? `Suit ${quote(prog.name)}` : after ? `Après ${quote(prog.name)}, ${after}` : `Remplace ${quote(prog.name)}`;
  const zones = on ? zonesLine(c, t) : "";
  return html`<button type="button" class=${`row cb-check-row cb-as-row${on ? " is-on" : ""}`} role="checkbox" aria-checked=${String(on)}
      aria-label=${[name, care, sub, zones].filter(Boolean).join(", ")} onClick=${() => onToggle(c.id)}>
    <span class="check" data-on=${String(on)} aria-hidden="true"><${Icon} name="check" stroke=${3} /></span>
    <${Avatar} person=${c} />
    <span class="grow stack" style="--gap:2px">
      <span class="title wrap-any">${name}</span>
      <span class=${`subline wrap-any${!prog ? " cb-as-free" : ""}`}>
        ${same && html`<${Icon} name="circle-check" size=${14} class="cb-as-same" />`}${sub}
      </span>
      ${care && html`<span class="cb-as-care"><${Icon} name="shield-alert" size=${15} />${care}</span>`}
      ${zones && html`<span class="subline wrap-any">${zones}</span>`}
    </span>
  </button>`;
}

/**
 * Ce que verra le premier élève coché, ce que ça remplace (ou après quoi ça vient), et ce qui se passe pour les autres.
 * `startsOn` : jour où il commence quand il attend la fin de son programme actuel ("" : après la reprise du suivi, sans
 * date ; null : tout de suite) ; `othersLate` : combien des autres
 * attendent aussi la fin du leur ; `pending` : cycle déjà prévu pour lui, que celui-ci remplace.
 * `checks` : ce qui mérite un regard (santé, reprise face à un programme exigeant), sous l'aperçu (CP-15) ;
 * `name` : le nom que verront les élèves (CP-17) ; `far` : ce qui n'arrive pas chez ceux dont l'app est sur un autre téléphone
 * ("" : tout arrive), `unseen` : c'est le cas du premier, `resend` : il n'a pas encore ouvert son lien, à renvoyer.
 * @param {{ t: Program, first: Client|null, n: number, preview: Preview|null, prog: Program|null,
 *   again: Client[], word: string, cycle?: boolean, progress?: { week: number, weeks: number, endsOn: string, daysLeft: number, over: boolean, open?: boolean }|null,
 *   startsOn?: string|null, othersLate?: number, pending?: { name: string, startsOn: string }|null, checks?: Check[], name?: string,
 *   far?: string, unseen?: boolean, resend?: boolean }} props
 */
function Summary({ t, first, n, preview, prog, again, word, cycle, progress, startsOn, othersLate = 0, pending, checks = [], name, far = "", unseen = false, resend = false }) {
  if (!first) return null;
  const up = preview ? preview.upcoming : [];
  const waits = typeof startsOn === "string"; // début différé ("" : après la reprise du suivi)
  const others = n - 1;
  const othersSoon = others - othersLate;
  const othersText = !othersLate ? `Et ${studentsLabel(others, word)} de plus, dès ${others > 1 ? "leur" : "sa"} prochaine séance.`
    : !othersSoon ? `Et ${studentsLabel(others, word)} de plus, à la fin de ${others > 1 ? "leur" : "son"} programme actuel.`
    : `Et ${studentsLabel(others, word)} de plus : ${othersLate} à la fin de ${othersLate > 1 ? "leur" : "son"} programme actuel, ${othersSoon} dès ${othersSoon > 1 ? "leur" : "sa"} prochaine séance.`;
  return html`<section class="card cb-as-sum" aria-labelledby="cb-as-sum-t" aria-live="polite">
    <div class="cb-as-sum-head">
      <${Avatar} person=${first} size="s" />
      <h2 class="h3 wrap-any" id="cb-as-sum-t">${unseen ? `Aperçu pour ${nameOf(first)}` : `${nameOf(first)} verra`}</h2>
    </div>
    ${up.length
      ? html`<ol class="cb-as-days">
          ${up.map((d, i) => html`<li key=${d.date + i} class="cb-as-day">
            <span class="cb-as-date tnum">${dayLabel(d.date)}${d.today && html`<span class="cb-as-today">aujourd'hui</span>`}</span>
            <span class="cb-as-ses wrap-any">${d.name}</span>
          </li>`)}
        </ol>
        ${preview && preview.souple && html`<p class="xs muted cb-as-note">Jours libres : ${programSummary(t).replace(/, jours libres$/, "")}, les dates sont des propositions.</p>`}`
      : html`<p class="sub small">${programSummary(t)}, ${dot(startsOn ? `à partir du ${dayLabel(startsOn)}` : waits ? "après la reprise du suivi" : "à partir de sa prochaine séance")}</p>`}
    <ul class="cb-as-facts">
      ${cycle && progress && html`<li><${Icon} name="calendar-clock" size=${16} />
        <span>${progress.over
          ? `Son programme actuel est terminé depuis ${dayLabel(progress.endsOn)} (${plural(progress.weeks, "semaine")}).`
          : dot(`Son programme actuel en est à la semaine ${progress.week} sur ${progress.weeks} et ${progress.open ? "attend la reprise du suivi" : `se termine ${dayLabel(progress.endsOn)}`}`)}</span></li>`}
      ${!(prog && waits) && html`<li><${Icon} name="repeat" size=${16} />
        <span>${prog
          ? html`Remplace <span class="wrap-any">${quote(prog.name)}</span> dès sa prochaine séance. Son historique reste intact.${preview && preview.back ? ` ${preview.back}` : ""}`
          : "Pas de programme en cours pour l'instant."}</span></li>`}
      ${pending && html`<li><${Icon} name="calendar-x" size=${16} />
        <span>Le cycle déjà prévu, <span class="wrap-any">${quote(pending.name)}</span>${pending.startsOn ? ` (${dayLabel(pending.startsOn)})` : ""}, est remplacé.</span></li>`}
      ${!unseen && html`<li><${Icon} name="message-circle" size=${16} /><span>Un message dans l'app lui annonce ${name ? html`<span class="wrap-any">${quote(name)}</span>` : "le changement"}.</span></li>`}
      ${far && html`<li><${Icon} name="smartphone" size=${16} /><span>${far}${resend ? " Le lien déjà envoyé garde l'ancien programme : renvoie-le ensuite." : ""}</span></li>`}
      ${others > 0 && html`<li><${Icon} name="users" size=${16} /><span>${othersText}</span></li>`}
    </ul>
    ${checks.length > 0 && html`<${Notice} tone="warn" icon="triangle-alert" title="À vérifier">
      <ul class="cb-as-warn">${checks.map(c => html`<li key=${c.id}><span class="strong">${c.title}.</span> ${c.sub}</li>`)}</ul>
    <//>`}
    ${again.length > 0 && !(cycle && again.length === 1 && first && again[0].id === first.id) && html`<${Notice} tone="warn" icon="triangle-alert">
      ${joinFr(again.map(nameOf))} ${again.length > 1 ? "suivent" : "suit"} déjà ce programme : une copie neuve remplacera la ${again.length > 1 ? "leur et effacera leurs" : "sienne et effacera ses"} réglages (charges, alternatives, jours).
    <//>`}
  </section>`;
}
