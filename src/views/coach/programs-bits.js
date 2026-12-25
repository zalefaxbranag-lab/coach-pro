// @ts-check
/**
 * Petits morceaux partagés par les écrans Programmes, Éditeur, Import et Assignation (lot D2) :
 * libellés d'objectif et de niveau, icône d'objectif, pile d'avatars, chiffres d'un programme, `memo` léger,
 * et le cycle suivant déjà prévu pour un élève (K7 : `NextCycle`, aussi pour la fiche élève).
 */
import { html, h, useRef, useEffect, useState } from "../../lib/html.js";
import { deNom, queNom, leMot, duMot, auMot, motOf } from "../../lib/elision.js";
import { useNav } from "../../lib/nav.js";
import { Avatar, Button } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast, useConfirm } from "../../ui/screen.js";
import { GOALS, LEVELS, AUDIENCES, sessionMinutes, itemsOf } from "../../domain/program.js";
import { getTemplate } from "../../domain/templates.js";
import { plural, cap, oneDot } from "../../lib/format.js";
import { dayName, fmtDM, fmtShort, isKey, weekday } from "../../lib/dates.js";
import { haptic } from "../../lib/haptics.js";
import { scrollInto } from "../../lib/scroll.js";
import { store, useWorld } from "../../lib/store.js";
import * as E from "../../engine/index.js";
import { awayTail } from "./away.js";
import { wordPlural } from "./shell.js";

/** @typedef {import("../../lib/types.js").Program} Program */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").World} World */

/** Icône de chaque objectif. */
export const GOAL_ICON = /** @type {Record<string, string>} */ ({
  remise_en_forme: "activity", perte_de_poids: "flame", prise_de_muscle: "dumbbell", force: "zap",
  course: "footprints", sante_bien_etre: "heart", performance: "target",
});
/** @param {string|undefined} id */
export const goalIcon = id => GOAL_ICON[id || ""] || "clipboard-list";
/** @param {string|undefined} id */
export const goalLabel = id => (GOALS.find(g => g.id === id) || { label: "Objectif libre" }).label;
/** @param {string|undefined} id */
export const levelLabel = id => (LEVELS.find(l => l.id === id) || { label: "Tous niveaux" }).label;
/**
 * Le suivi dans l'app pour lequel un programme est pensé (CP-12), dit comme tel pour ne pas le confondre avec un
 * niveau sportif : « Suivi Essentiel », « Suivi Expert » ; « Tout suivi » pour un programme qui convient à tous.
 * @param {string|undefined} id
 */
export const levelFact = id => (id === "essentiel" || id === "complet" || id === "expert" ? `Suivi ${levelLabel(id)}` : "Tout suivi");
/** Public visé (niveau sportif), facultatif : « Débutant », ou "" s'il n'est pas précisé. @param {string|undefined} id */
export const audienceLabel = id => (AUDIENCES.find(a => a.id === id) || { label: "" }).label;
/** Choix du suivi dans l'app (éditeur, enregistrement d'un import). */
export const LEVEL_OPTS = [
  { value: "essentiel", label: "Essentiel" }, { value: "complet", label: "Complet" },
  { value: "expert", label: "Expert" }, { value: "tous", label: "Tous" },
];
/** Choix du public visé ; "" : non précisé. */
export const AUDIENCE_OPTS = [{ value: "", label: "Non précisé" }, ...AUDIENCES.map(a => ({ value: a.id, label: a.label }))];
/**
 * Ce que veut dire chaque suivi, sous le choix (CP-12) : c'est ce que l'app montre et demande à l'élève, pas son niveau
 * sportif (« Public »).
 * @param {string|undefined} id @param {string} word le mot du coach (« élève », « client »)
 */
export function levelHelp(id, word) {
  const what = id === "essentiel" ? "Pensé pour le suivi Essentiel : consignes simples, sans RPE ni RIR."
    : id === "complet" ? "Pensé pour le suivi Complet : charges, progrès et habitudes."
    : id === "expert" ? "Pensé pour le suivi Expert : RPE, RIR et le détail de chaque décision."
    : `Convient à tout suivi : l'app adapte les détails à celui de chaque ${word}.`;
  return `${what} Ce n'est pas le niveau sportif : il se règle dans ${quote("Public")}.`;
}

/** Modèle de la bibliothèque intégrée (jamais modifiable). @param {Program|null|undefined} p */
export const isLibrary = p => !!p && !p.clientId && !!getTemplate(p.id);

/** « 3 élèves », « 1 client ». @param {number} n @param {string|undefined} word */
export const studentsLabel = (n, word) => plural(n, word || "élève", wordPlural(word));

/** Le mot du coach pour ses élèves (« élève », « client », « athlète ») et son pluriel. */
export function useWord() {
  const w = useWorld();
  const word = motOf(w);
  return { word, words: wordPlural(word) };
}
/** « ≈ 45 min » insécable : la durée ne se coupe jamais en fin de ligne. @param {number} m */
export const approxMin = m => `\u2248\u00a0${m}\u00a0min`;
/** Guillemets français avec espaces insécables : « Mes programmes » ne se coupe jamais avant le ». @param {string} s */
export const quote = s => `\u00ab\u00a0${s}\u00a0\u00bb`;
/** « de Julie », « d'Émilie » ; « que Julie », « qu'Émilie » : la règle de toute l'app. */
export { deNom, queNom, leMot, duMot, auMot };

/** Prénom d'un élève tel que le coach le lit : « Julie Mo. » s'il y a deux Julie. @param {Client} c */
export const nameOf = c => (store.has() && E.shownName(store.get(), c)) || c.firstName;

/** Chiffres d'un programme : séances, exercices, durée moyenne d'une séance (min, 0 si inconnue). @param {Program} p */
export function programFacts(p) {
  const sessions = Array.isArray(p.sessions) ? p.sessions : [];
  let items = 0;
  /** @type {number[]} */
  const mins = [];
  for (const s of sessions) {
    items += itemsOf(s).length;
    const m = sessionMinutes(s);
    if (m > 0) mins.push(m);
  }
  const avg = mins.length ? Math.max(5, Math.round(mins.reduce((a, b) => a + b, 0) / mins.length / 5) * 5) : 0;
  return { sessions: sessions.length, items, minutes: avg };
}

/**
 * Pile d'avatars (3 au plus, puis « +n »). Purement décorative : le texte à côté dit le nombre. `later` : élèves
 * « à venir » (cycle suivant, K7), après les autres et en retrait ; même taille.
 * @param {{ people: Client[], later?: Client[], max?: number }} p
 */
export function AvatarStack({ people, later = NO_ONE, max = 3 }) {
  const all = later.length ? [...people, ...later] : people;
  if (!all.length) return null;
  const shown = all.slice(0, max);
  const more = all.length - shown.length;
  return html`<span class="cb-stack" aria-hidden="true">
    ${shown.map((c, i) => (i < people.length ? html`<${Avatar} key=${c.id} person=${c} size="s" />`
      : html`<span key=${c.id} class="cb-stack-later"><${Avatar} person=${c} size="s" /></span>`))}
    ${more > 0 && html`<span class="cb-stack-more tnum">+${more}</span>`}
  </span>`;
}
/** @type {Client[]} */
const NO_ONE = [];

/* ---------- Cycle suivant déjà prévu (K7) ---------- */

/** « lundi 28 déc. » @param {string} key */
export const dayLabel = key => `${dayName(weekday(key))} ${fmtDM(key)}`;
/** Point final, sauf après une date abrégée (« 28 déc. ») ou une ponctuation : jamais « déc.. ». @param {string} s */
export const dot = s => (/[.!?…]$/.test(s) ? s : `${s}.`);

/**
 * Cycle suivant déjà prévu pour un élève (K7, `client.nextProgram`) : l'élève, la copie en attente, son jour de début
 * et le programme en cours ; null s'il n'y en a pas. Suivi en pause sans date de reprise : `startsOn` vide (il commencera
 * après la reprise), et `when` le dit : « dès le lundi 28 déc. », sinon « après la reprise du suivi ».
 * @param {World} w @param {string} clientId @param {number} [now]
 * @returns {{ client: Client, program: Program, startsOn: string, when: string, current: Program|null }|null}
 */
export function nextCycleOf(w, clientId, now = Date.now()) {
  const client = E.clientOf(w, clientId);
  const nx = client && client.nextProgram;
  if (!client || !nx || typeof nx.programId !== "string" || !isKey(nx.startsOn)) return null;
  const program = (w.programs || []).find(p => !!p && p.id === nx.programId) || null;
  const startsOn = E.nextStartOf(client, E.todayOf(client, now)) || "";
  return program ? { client, program, startsOn, when: startsOn ? `dès le ${dayLabel(startsOn)}` : "après la reprise du suivi", current: E.programFor(w, client.id) } : null;
}

/* ---------- Modèle modifié, appliqué aux élèves (aperçu `E.propagationPreview`, K7) ---------- */

/** @typedef {import("../../domain/program.js").Change} Change */
/** Conflit d'une copie (`E.propagationPreview`) : le modèle et le coach ont changé la même chose pour cet élève.
 * @typedef {import("../../domain/program.js").MergeConflict & { programId: string }} Conflict */
/** @typedef {{ clientId: string, firstName: string, pending?: boolean, programIds?: string[], conflicts?: Conflict[] }} Touched */
/**
 * Entrée de `E.propagationPreview` : `copies`, chaque copie touchée, ses changements et ses conflits (programme en cours
 * d'abord).
 * @typedef {Touched & { changes: Change[], copies?: { programId: string, pending: boolean, changes: Change[] }[] }} TouchedChanges
 */
/** Choix « prendre la version du modèle », par copie : clés des conflits (`take` de `E.propagationPreview`). @typedef {Record<string, string[]>} Take */

/**
 * Quelle copie de l'élève change, quand ce n'est pas seulement son programme en cours. Seule la copie en attente
 * (`pending`, cycle suivant) : « Prochain programme, dès le lundi 28 déc. » — le programme en cours ne bouge pas.
 * Les deux : « Programme en cours, et le prochain dès le lundi 28 déc. ». Sinon "".
 * @param {World} w @param {Touched} entry
 */
export function propagationWhere(w, entry) {
  const nx = entry ? nextCycleOf(w, entry.clientId) : null;
  // « dès le dimanche 27 déc. » d'un seul tenant : la ligne se coupe avant, jamais entre le jour et la date.
  const when = nx ? (nx.startsOn ? nx.when.replace(/ /g, "\u00a0") : nx.when) : "";
  if (entry && entry.pending) return when ? `Prochain programme, ${when}` : "Prochain programme";
  if (entry && Array.isArray(entry.programIds) && entry.programIds.length > 1) return when ? `Programme en cours, et le prochain ${when}` : "Programme en cours et le prochain";
  return "";
}

/**
 * Changements d'un élève à montrer, par copie touchée : une seule liste quand une seule copie change, ou que ses deux
 * copies changent pareil (`where` : `propagationWhere`) ; sinon le programme en cours, puis la copie en attente
 * (« Prochain programme, dès le lundi 28 déc. »), chacun avec ses changements.
 * @param {World} w @param {TouchedChanges} entry @returns {{ key: string, where: string, changes: Change[] }[]}
 */
export function propagationGroups(w, entry) {
  const copies = Array.isArray(entry.copies) && entry.copies.length ? entry.copies : null;
  const labels = (/** @type {Change[]} */ ch) => ch.map(c => c.label).join("\n");
  if (!copies || copies.every(c => labels(c.changes) === labels(copies[0].changes))) {
    return [{ key: "all", where: propagationWhere(w, entry), changes: copies ? copies[0].changes : entry.changes || [] }];
  }
  return copies.map(c => ({
    key: c.programId,
    where: c.pending ? propagationWhere(w, { clientId: entry.clientId, firstName: entry.firstName, pending: true }) : "Programme en cours",
    changes: c.changes,
  }));
}

/**
 * Texte au-dessus des changements d'un modèle à appliquer (feuille « Appliquer à… ? », changements repris depuis
 * l'éditeur ou la fiche élève). Vrai par construction (fusion à trois voies, `mergeCopyDetail`) : seuls les
 * changements listés s'appliquent ; ce que le coach a changé pour l'élève reste ; là où le modèle a changé la même
 * chose (conflit), le réglage de l'élève reste, sauf si le coach choisit le modèle. Puis quand l'effet arrive :
 * prochaine séance, ou rien sur le programme en cours quand seule la copie en attente change.
 * @param {TouchedChanges[]} preview @param {string} [word]
 */
export function propagationNote(preview, word) {
  const n = preview.length, later = preview.filter(e => e && e.pending).length, many = n > 1;
  const who = many ? `chaque ${word || "élève"}` : (preview[0] && preview[0].firstName) || leMot(word || "élève");
  const clash = preview.some(e => e && Array.isArray(e.conflicts) && e.conflicts.length);
  if (clash && !preview.some(moves)) return `Le modèle change un réglage que tu avais choisi pour ${who} : le tien reste, sauf si tu choisis le modèle.`;
  const keep = `Seuls ces changements s'appliquent : ce que tu as changé pour ${who} reste.${clash
    ? ` Là où le modèle a changé la même chose, ${many ? "leur" : "son"} réglage est gardé, sauf si tu choisis le modèle.` : ""}`;
  if (!later) return `${keep} Effet à partir de ${many ? "leur" : "sa"} prochaine séance.`;
  if (later === n) return `${keep} ${many ? "Leur" : "Son"} programme en cours ne change pas.`;
  return `${keep} Effet à leur prochaine séance, ou au début du prochain programme quand c'est indiqué.`;
}

/** Ce conflit est-il tranché pour le modèle ? @param {Take} take @param {Conflict} c */
export const isTaken = (take, c) => !!take && Array.isArray(take[c.programId]) && take[c.programId].includes(c.key);
/** Choix d'un conflit : nouvelle table `take` (garder : retiré ; prendre : ajouté). @param {Take} take @param {Conflict} c @param {boolean} on */
export function withTake(take, c, on) {
  const cur = (take && take[c.programId]) || [];
  const next = on ? [...new Set([...cur, c.key])] : cur.filter(k => k !== c.key);
  const out = { ...take };
  if (next.length) out[c.programId] = next;
  else delete out[c.programId];
  return out;
}
/** Pourquoi ce choix est demandé. @param {Conflict} c @param {string} first */
function conflictWhy(c, first) {
  if (c.kind === "swap") return `Ce n'est plus le même exercice pour ${first} et dans le modèle : l'un ou l'autre, en entier.`;
  if (c.kind === "order") return `Ordre changé pour ${first}, et aussi dans le modèle.`;
  if (c.kind.endsWith("-gone")) return oneDot(`Retiré du modèle, mais tu l'avais adapté pour ${first}.`);
  return `Changé pour ${first}, et aussi dans le modèle.`;
}
/** Les deux réponses, celle de l'élève (ou d'ici) d'abord. @param {Conflict} c @param {string|undefined} first */
function conflictSays(c, first) {
  if (first === undefined) {
    // Le même programme changé ici et ailleurs (RC1-02) : un côté sans texte l'a retiré.
    const say = (/** @type {string} */ a, /** @type {string} */ b) => (!a ? "Retirer" : b ? cap(a) : `Garder : ${a}`);
    return [{ title: say(c.mine, c.theirs), sub: "Écrit ici" }, { title: say(c.theirs, c.mine), sub: "Enregistré ailleurs" }];
  }
  return c.kind.endsWith("-gone") ? [{ title: `Garder pour ${first}`, sub: c.mine }, { title: "Retirer, comme le modèle", sub: "Retiré du modèle" }]
    : [{ title: `Garder : ${c.mine}`, sub: `Réglé pour ${first}` }, { title: `Prendre : ${c.theirs}`, sub: "Version du modèle" }];
}

/**
 * Choix pour chaque conflit d'une copie : « Garder » (par défaut : ce qui a été réglé pour l'élève) ou « Prendre » la
 * version du modèle ; pour ce que le modèle a retiré : « Garder pour Nadia » ou « Retirer, comme le modèle ».
 * Boutons radio (flèches au clavier), textes entiers, jamais coupés. Sans `first` : le même programme, ici et ailleurs.
 * @param {{ conflicts: Conflict[], take: Take, onPick: (c: Conflict, theirs: boolean) => void, first?: string }} props
 */
export function ConflictChoices({ conflicts, take, onPick, first }) {
  return html`<div class="stack cb-conflicts" style="--gap:10px">
    ${conflicts.map(c => {
      const theirs = isTaken(take, c);
      const label = `${c.what}${c.where ? `, ${c.where}` : ""}`;
      const opts = conflictSays(c, first).map((x, i) => ({ ...x, v: i === 1 }));
      /** @param {boolean} v */
      const pick = v => { if (v !== theirs) { haptic("tick"); onPick(c, v); } };
      /** @param {KeyboardEvent} e */
      const onKey = e => {
        const d = /** @type {Record<string, number>} */ ({ ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 })[e.key];
        if (!d) return;
        e.preventDefault();
        const j = theirs ? 0 : 1;
        pick(opts[j].v);
        const btn = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.currentTarget).querySelectorAll('[role="radio"]')[j] || null);
        if (btn) btn.focus();
      };
      return html`<div key=${`${c.programId}|${c.key}`} class="cb-conflict">
        <div class="cb-conflict-q">${first !== undefined && html`<${Icon} name="triangle-alert" />`}<span class="small wrap-any"><span class="strong">${c.what}</span>${c.where ? ` · ${c.where}` : ""}</span></div>
        ${first !== undefined && html`<p class="xs sub cb-conflict-why">${conflictWhy(c, first)}</p>`}
        <div class="list cb-when cb-conflict-opts" role="radiogroup" aria-label=${label} onKeyDown=${onKey}>
          ${opts.map(o => {
            const on = o.v === theirs;
            return html`<button type="button" key=${String(o.v)} class=${`row cb-when-row${on ? " is-on" : ""}`} role="radio" aria-checked=${String(on)}
                tabIndex=${on ? 0 : -1} onClick=${() => pick(o.v)}>
              <span class="cb-radio" aria-hidden="true"></span>
              <span class="grow stack" style="--gap:2px">
                <span class="title wrap-any">${o.title}</span>
                <span class="subline wrap-any">${o.sub}</span>
              </span>
            </button>`;
          })}
        </div>
      </div>`;
    })}
  </div>`;
}

/** Icône de chaque sorte de changement. */
const CHANGE_ICON = /** @type {Record<string, string>} */ ({ ajout: "plus", retrait: "minus", modif: "pencil" });

/**
 * Changements d'une copie, en entier (jamais coupés). Au-delà de `first` + 1, les suivants se déplient
 * (« Voir les 4 autres changements ») ; `compact` : texte plus petit (liste par élève).
 * @param {{ changes: Change[], first?: number, compact?: boolean }} props
 */
export function ChangeList({ changes, first = 3, compact = false }) {
  const [all, setAll] = useState(false);
  const fold = changes.length > first + 1;
  const shown = fold && !all ? changes.slice(0, first) : changes;
  return html`<div class=${`cb-changes-box${compact ? " is-compact" : ""}`}>
    <ul class="cb-changes">${shown.map((c, i) => html`<li key=${i}><${Icon} name=${CHANGE_ICON[c.kind] || "pencil"} /><span class="wrap-any">${c.label}</span></li>`)}</ul>
    ${fold && html`<button type="button" class="link small cb-changes-more" aria-expanded=${String(all)} onClick=${() => { haptic("tick"); setAll(!all); }}>${all
      ? "Voir moins" : `Voir les ${plural(changes.length - first, "autre changement", "autres changements")}`}</button>`}
  </div>`;
}

/** Quelque chose change-t-il pour cet élève ? Non quand il ne reste que des réglages à lui, tous gardés (RC1-11). @param {TouchedChanges} e */
const moves = e => (e.copies && e.copies.length ? e.copies.some(c => c.changes.length > 0) : (e.changes || []).length > 0);
/** Ceux pour qui « Appliquer » change vraiment quelque chose. @param {TouchedChanges[]} preview @param {string[]} ids élèves cochés */
export const movedBy = (preview, ids) => preview.filter(e => e && ids.includes(e.clientId) && moves(e));
/**
 * Toast après l'application : pour qui quelque chose a changé, et quand l'effet arrive. Tous les réglages gardés : rien n'a changé, et c'est dit.
 * @param {TouchedChanges[]} preview @param {string[]} ids élèves cochés @param {string} [word]
 */
export function appliedText(preview, ids, word) {
  const chosen = movedBy(preview, ids);
  const later = chosen.filter(e => e.pending).length;
  if (!chosen.length) return `Rien n'a changé : tu as gardé ${ids.length > 1 ? "leurs" : "ses"} réglages.`;
  if (chosen.length === 1) {
    const who = deNom(chosen[0].firstName);
    return later ? `Appliqué au prochain programme ${who}.` : `Appliqué au programme ${who}. Effet à sa prochaine séance.`;
  }
  const who = studentsLabel(chosen.length, word);
  if (later === chosen.length) return `Appliqué au prochain programme ${deNom(who)}.`;
  return `Appliqué à ${who}. Effet à leur prochaine séance${later ? ", ou au début de leur prochain programme" : ""}.`;
}

/* ---------- Qui suit un modèle : « suivi » ou « à venir » (K7) ---------- */

/**
 * Élèves d'un modèle. `following` : son programme en cours en vient (compté une seule fois, même avec une copie en
 * attente du même modèle). `upcoming` : seule sa copie en attente (cycle suivant) en vient ; `startsOn` : le premier
 * jour où l'un d'eux le commence. Élèves au suivi terminé exclus. `E.assignedTo` reste la liste de la propagation.
 * @typedef {{ following: Client[], upcoming: Client[], startsOn: string }} Follow
 */

/** Personne. @type {Follow} */
export const NO_FOLLOW = { following: NO_ONE, upcoming: NO_ONE, startsOn: "" };

/** Élèves de chaque modèle (`Follow` par id de modèle), en un passage. @param {World} w @returns {Map<string, Follow>} */
export function followersByTemplate(w) {
  /** @type {Map<string, Follow>} */
  const out = new Map();
  /** @param {string} id @returns {Follow} */
  const of = id => {
    let f = out.get(id);
    if (!f) { f = { following: [], upcoming: [], startsOn: "" }; out.set(id, f); }
    return f;
  };
  for (const c of w.clients || []) {
    if (!c || c.status === "termine") continue;
    const cur = E.programFor(w, c.id);
    const curT = cur && cur.templateId ? cur.templateId : "";
    if (curT) of(curT).following.push(c);
    const nx = nextCycleOf(w, c.id);
    const nxT = nx && nx.program.templateId ? nx.program.templateId : "";
    if (!nx || !nxT || nxT === curT) continue;
    const f = of(nxT);
    f.upcoming.push(c);
    if (nx.startsOn && (!f.startsOn || nx.startsOn < f.startsOn)) f.startsOn = nx.startsOn;
  }
  return out;
}

/** Élèves d'un seul modèle. @param {World} w @param {string} templateId @returns {Follow} */
export const followersOf = (w, templateId) => followersByTemplate(w).get(templateId) || NO_FOLLOW;

/**
 * Le compteur d'un modèle : « Utilisé par 2 élèves · 1 à venir », « Utilisé par 2 élèves », « À venir pour 1 élève, dès le
 * dim. 27 déc. » (date d'un seul tenant), « À venir pour 2 élèves » ; "" quand personne (chaque écran garde son texte).
 * @param {Follow} f @param {string} [word]
 */
export function followText(f, word) {
  const n = f.following.length, m = f.upcoming.length;
  if (n) return `Utilisé par ${studentsLabel(n, word)}${m ? ` · ${m}\u00a0à\u00a0venir` : ""}`;
  if (!m) return "";
  const when = m === 1 && isKey(f.startsOn) ? `, ${`dès le ${fmtShort(f.startsOn)}`.replace(/ /g, "\u00a0")}` : "";
  return `À venir pour ${studentsLabel(m, word)}${when}`;
}

/**
 * Le même compteur sous le titre « Élèves » d'un tableau : « 2 élèves · 1 à venir ». @param {Follow} f @param {string} [word]
 */
export const followShort = (f, word) => followText(f, word).replace(/^Utilisé par /, "");

/** Séances par semaine, jours fixes ou libres. @param {Program} p */
function weekly(p) {
  const sc = p.schedule, days = sc && sc.mode === "fixe" && Array.isArray(sc.days) ? new Set(sc.days).size : 0;
  return days || (sc && sc.mode === "souple" && sc.perWeek) || Math.min(7, Math.max(1, (p.sessions || []).length));
}
/** « 3 séances par semaine ». @param {Program} p */
export const perWeek = p => `${plural(weekly(p), "séance")} par semaine`;
/** Un programme en une phrase : « 3 séances de 40 min par semaine, pendant 8 semaines. » @param {Program} p */
export function programSentence(p) {
  const m = programFacts(p).minutes;
  return `${plural(weekly(p), "séance")}${m ? ` de ${m}\u00a0min` : ""} par semaine${p.weeks ? `, pendant ${plural(p.weeks, "semaine")}` : ""}.`;
}
/**
 * Un de mes programmes en une phrase : « 3 séances par semaine, 3 élèves ». Personne ne le suit : on n'en parle pas.
 * @param {Program} p @param {Follow} f @param {string} [word]
 */
export function programLine(p, f, word) {
  const n = f.following.length, m = f.upcoming.length;
  if (!(p.sessions || []).length) return "Encore vide";
  return `${perWeek(p)}${n ? `, ${studentsLabel(n, word).replace(" ", "\u00a0")}${m ? ` et ${m}\u00a0à\u00a0venir` : ""}` : m ? `, bientôt ${studentsLabel(m, word)}` : ""}`;
}

/**
 * Supprimer un modèle : ce que deviennent les copies des élèves (elles restent). "" quand personne n'en a.
 * « 2 élèves le suivent, 1 va le commencer : leurs copies restent, rien ne change de leur côté. »
 * @param {Follow} f @param {string} [word]
 */
export function removeCopiesText(f, word) {
  const n = f.following.length, m = f.upcoming.length;
  if (!n && !m) return "";
  const who = [
    n ? `${studentsLabel(n, word)} le ${n > 1 ? "suivent" : "suit"}` : "",
    m ? `${n ? m : studentsLabel(m, word)} ${m > 1 ? "vont" : "va"} le commencer` : "",
  ].filter(Boolean).join(", ");
  return n + m > 1 ? `${who} : leurs copies restent, rien ne change de leur côté.` : `${who} : sa copie reste, rien ne change de son côté.`;
}

/**
 * Sous-titre de « Supprimer ce programme » : « Les 2 élèves qui le suivent gardent leur copie. » ; null quand personne.
 * @param {Follow} f @param {string} [word] @returns {string|null}
 */
export function removeRowSub(f, word) {
  const n = f.following.length, m = f.upcoming.length, all = n + m;
  if (!all) return null;
  const verb = n && m ? "le suivent ou vont le commencer" : n ? (all > 1 ? "le suivent" : "le suit") : all > 1 ? "vont le commencer" : "va le commencer";
  return all > 1 ? `Les ${studentsLabel(all, word)} qui ${verb} gardent leur copie.` : `${cap(leMot(word || "élève"))} qui ${verb} garde sa copie.`;
}

/**
 * Démarrer tout de suite, ou annuler après confirmation, le cycle prévu d'un élève (K7). Chaque action est un seul
 * changement, avec Annuler dans le toast. `warn` s'ajoute au texte de la confirmation (modifications non enregistrées
 * qui seront perdues…) ; `onCancelled` suit une annulation (l'éditeur de la copie annulée quitte son écran).
 * @param {string} clientId @param {{ warn?: string, onCancelled?: () => void }} [o]
 */
export function useNextCycle(clientId, o = {}) {
  const w = useWorld();
  const toast = useToast();
  const confirm = useConfirm();
  const next = nextCycleOf(w, clientId);
  const start = () => {
    const x = nextCycleOf(store.get(), clientId);
    if (!x) return;
    const now = Date.now();
    const token = store.update(`Cycle démarré : ${x.program.name}`, v => E.startNextProgramNow(v, { clientId }, now));
    if (!token) { toast("Rien n'a changé : réessaie dans un instant.", { tone: "info" }); return; }
    haptic("success");
    toast(dot(`${quote(x.program.name)} commence aujourd'hui pour ${nameOf(x.client)}`), { tone: "ok", undo: () => store.revert(token) });
  };
  const cancel = async () => {
    const x = nextCycleOf(store.get(), clientId);
    if (!x) return;
    const who = nameOf(x.client), far = awayTail(store.get(), [clientId]);
    const keep = x.current ? `${who} garde ${quote(x.current.name)}${far ? "." : " et reçoit un message."}${far ? ` ${far}` : ""}` : far || `${who} reçoit un message.`;
    const ok = await confirm({
      title: "Annuler le cycle prévu ?",
      text: `${dot(`${quote(x.program.name)} ne commencera pas ${x.startsOn ? `le ${dayLabel(x.startsOn)}` : "après la reprise"}`)} ${keep}${o.warn ? ` ${o.warn}` : ""}`,
      confirmLabel: "Annuler ce cycle", cancelLabel: "Garder", danger: true,
    });
    if (!ok) return;
    const now = Date.now();
    const token = store.update(`Cycle annulé : ${x.program.name}`, v => E.cancelNextProgram(v, { clientId }, now));
    if (!token) { toast("Rien n'a changé : réessaie dans un instant.", { tone: "info" }); return; }
    haptic("warn");
    toast(x.current ? `Cycle annulé. ${nameOf(x.client)} garde ${quote(x.current.name)}.` : "Cycle annulé.", { undo: () => store.revert(token) });
    o.onCancelled?.();
  };
  return { next, start, cancel };
}

/** Cycles prévus dont la carte a déjà été montrée au retour de « Prévoir » (`clientId:programId`). */
const SHOWN_NEXT = new Set();

/**
 * Carte du cycle suivant déjà prévu (K7) : « Ensuite : Haut / Bas, dès le lundi 28 déc. », avec « Voir » (l'éditeur
 * de ce programme), « Démarrer maintenant » et « Annuler » (avec confirmation). Rien s'il n'y en a pas.
 * Pour la fiche élève et l'éditeur du programme en cours. `base` : racine de l'espace coach (« /coach »).
 * @param {{ clientId: string, base: string }} props
 */
export function NextCycle({ clientId, base }) {
  const nav = useNav();
  const { next, start, cancel } = useNextCycle(clientId);
  const ref = useRef(/** @type {HTMLElement|null} */ (null));
  // Retour de « Prévoir le nouveau cycle » (`&suite=1`) : la carte est montrée tout de suite, au-dessus du toast.
  // Une seule fois par cycle prévu : revenir sur l'onglet plus tard ne fait plus défiler.
  const key = next ? `${clientId}:${next.program.id}` : "";
  const show = nav.params.suite === "1" && !!next && !SHOWN_NEXT.has(key);
  useEffect(() => {
    if (!show) return undefined;
    const t = setTimeout(() => {
      const el = ref.current;
      if (!el) return;
      SHOWN_NEXT.add(key);
      const r = el.getBoundingClientRect();
      const box = (el.closest(".scroll") || document.documentElement).getBoundingClientRect();
      const bottom = Math.min(box.bottom, document.documentElement.clientHeight) - 120; // place du toast
      if (r.top >= Math.max(0, box.top) && r.bottom <= bottom) return;
      scrollInto(el, "center");
    }, 160);
    return () => clearTimeout(t);
  }, [show]);
  if (!next) return null;
  const { client, program, when, current } = next;
  return html`<section ref=${ref} class="card cb-next" aria-label=${`Cycle suivant ${deNom(nameOf(client))}`}>
    <div class="cb-next-head">
      <span class="tile" aria-hidden="true"><${Icon} name="calendar-clock" /></span>
      <div class="grow stack cb-next-text" style="--gap:2px">
        <span class="strong wrap-any">Ensuite : ${program.name}, ${when}</span>
        ${current && html`<span class="small sub wrap-any">${nameOf(client)} termine d'abord ${quote(current.name)}.</span>`}
      </div>
      <${Button} kind="ghost" size="s" iconRight="chevron-right" label=${`Voir le programme ${program.name}`}
        onClick=${() => nav.go(`${base}/programme/${encodeURIComponent(program.id)}`)}>Voir<//>
    </div>
    <div class="cb-next-acts">
      <${Button} kind="secondary" size="s" icon="play" onClick=${start}>Démarrer maintenant<//>
      <${Button} kind="ghost" size="s" label="Annuler le cycle prévu" onClick=${cancel}>Annuler<//>
    </div>
  </section>`;
}

/**
 * Composant mémorisé (comparaison superficielle des propriétés), comme `memo` de preact/compat.
 * Les enfants (`children`) changent à chaque rendu : ne passer que des données et des fonctions stables.
 * @template P @param {(props: P) => any} fn @returns {(props: P) => any}
 */
export function memo(fn) {
  /** @this {any} @param {any} next */
  function shouldUpdate(next) {
    const prev = this.props;
    for (const k in prev) if (!(k in next)) return true;
    for (const k in next) if (next[k] !== prev[k]) return true;
    return false;
  }
  /** @this {any} @param {any} props */
  function Memoed(props) {
    this.shouldComponentUpdate = shouldUpdate;
    return h(/** @type {any} */ (fn), props);
  }
  return /** @type {any} */ (Memoed);
}

/**
 * Un grand choix : une icône, un titre, une phrase (« Importer le mien », « Un PDF »…). `first` : celui qu'on conseille.
 * @param {{ icon: string, title: string, sub: string, first?: boolean, onClick: () => void }} props
 */
export function Way({ icon, title, sub, first = false, onClick }) {
  return html`<button type="button" class=${`cb-way${first ? " first" : ""}`} onClick=${onClick}>
    <span class="cb-way-ico" aria-hidden="true"><${Icon} name=${icon} /></span>
    <span class="grow stack" style="--gap:2px"><span class="strong">${title}</span><span class="small sub">${sub}</span></span>
    <${Icon} name="chevron-right" class="chev" />
  </button>`;
}
