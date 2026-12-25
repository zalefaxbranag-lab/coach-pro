// @ts-check
/**
 * Éditeur de programme (`/coach/programme/:id`). Trois cas :
 *  - programme du coach (modèle) : modifiable, assignable ; après enregistrement, propose d'appliquer aux élèves qui le suivent ;
 *  - copie d'un élève : modifiable (l'élève reçoit un message), rappel du modèle d'origine et de ses changements ;
 *    programme en cours ou cycle prévu : chaque charge et chaque durée tenue montrées sont celles de sa prochaine séance
 *    (`E.showLoads`), et une valeur changée devient la cible de cette séance (NC-01) ;
 *  - modèle de la bibliothèque : lecture seule, « L'adapter » en fait un de mes programmes.
 * Brouillon local (rien n'est écrit dans le monde avant « Enregistrer »), gardé si l'on change d'écran, recharge la
 * page ou si iOS ferme l'app (`editor-drafts.js`). Téléphone : édition dans des feuilles ; ordinateur (≥ 860 px) : plan
 * à gauche, panneau d'édition à droite. Ctrl/Cmd + S enregistre.
 */
import { html, useMemo, useRef, useState, useEffect } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { store, useWorld, removeProgram } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { uid } from "../../lib/ids.js";
import { plural } from "../../lib/format.js";
import { tonMot } from "../../lib/elision.js";
import { fmtAgo } from "../../lib/dates.js";
import { APP_NAME } from "../../config.js";
import { Button, IconButton, Empty, Notice, TopBar, Row, List } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { Sheet } from "../../ui/sheet.js";
import { useToast, useConfirm } from "../../ui/screen.js";
import * as E from "../../engine/index.js";
import { awayTail, willRead } from "./away.js";
import { getTemplate } from "../../domain/templates.js";
import { isBlankProgram } from "../../domain/program.js";
import { duplicateProgram, programToSave, rebaseDraft, sameContent } from "./editor-model.js";
import { getDraft, putDraft, dropDraft, draftKept, restoreOf, startOf, useDrafts, draftsAtRisk, flushDrafts } from "./editor-drafts.js";
import { useWidth } from "./editor-fields.js";
import { Plan, ProgramHead, ProgramMuscles, ProgramNotes, NotesBox, IssuesBox } from "./editor-plan.js";
import { NodePanel } from "./editor-panels.js";
import { KeepSheet, PropagateSheet } from "./editor-sheets.js";
import { keptText } from "./kept-days.js";
import { useWorkspace, useLocal } from "./editor-workspace.js";
import { goalLabel, levelFact, audienceLabel, programSentence, AvatarStack, quote, NextCycle, nextCycleOf, useNextCycle, dayLabel, deNom, queNom, dot,
  propagationGroups, propagationNote, ChangeList, appliedText, movedBy, followersOf, followText, removeCopiesText, removeRowSub, NO_FOLLOW,
  ConflictChoices, withTake, leMot } from "./programs-bits.js";
import { wordPlural } from "./shell.js";
import { HowToPreview } from "./editor-fiche.js";
import { CareCard } from "./client-care.js";

/** Demi-seconde pendant laquelle la barre d'enregistrement qui vient d'apparaître ne prend aucun tap (CP-24). */
export const BAR_CALM_MS = 500;

/** @typedef {import("../../lib/types.js").Program} Program */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("./editor-workspace.js").Act} Act */
/** @typedef {import("./programs-bits.js").Take} Take */

/** Largeur (px) à partir de laquelle l'éditeur passe en deux colonnes. */
const WIDE = 860;

/** @param {string} path */
function idFromPath(path) {
  const seg = path.split("/").filter(Boolean).pop() || "";
  try { return decodeURIComponent(seg); } catch { return seg; }
}

/** @param {{ base: string, mode?: 'demo'|'solo' }} props */
export function ProgramEditor({ base }) {
  const w = useWorld();
  const nav = useNav();
  const id = idFromPath(nav.path);
  const own = (w.programs || []).find(p => p && p.id === id) || null;
  if (own) return html`<${EditView} key=${id} base=${base} saved=${own} />`;
  const lib = getTemplate(id);
  if (lib) return html`<${LibraryView} key=${id} base=${base} t=${lib} />`;
  return html`<div class="scroll">
    <${TopBar} title="Programme" fallback=${`${base}/programmes`} />
    <div class="page">
      <${Empty} icon="clipboard-list" title="Programme introuvable" text="Il a peut-être été supprimé."
        action=${html`<${Button} kind="secondary" icon="arrow-left" onClick=${() => nav.go(`${base}/programmes`, { replace: true })}>Voir les programmes<//>`} />
    </div>
  </div>`;
}

/* ================= Modèle de la bibliothèque (lecture seule) ================= */

/** @param {{ base: string, t: Program }} props */
function LibraryView({ base, t }) {
  const w = useWorld();
  const nav = useNav();
  const toast = useToast();
  const word = w.coach?.word;
  const words = wordPlural(word);
  const rootRef = useRef(/** @type {HTMLElement|null} */ (null));
  // Suivi (programme en cours) ou à venir (cycle suivant prévu, K7) : « Utilisé par 2 élèves · 1 à venir ».
  const follow = useMemo(() => followersOf(w, t.id), [w, t.id]);
  const followed = followText(follow, word);
  const [opened, setOpened] = useState(/** @type {Set<string>} */ (new Set()));
  // Toucher un exercice ouvre la fiche « Comment faire ? » que lit l'élève (CP-22).
  const [howto, setHowto] = useState(/** @type {import("../../lib/types.js").Item|null} */ (null));
  /** @type {Act} */
  const act = useMemo(() => /** @type {any} */ ({
    toggle: (/** @type {string} */ id) => setOpened(c => { const x = new Set(c); if (x.has(id)) x.delete(id); else x.add(id); return x; }),
    issueOf: () => "", markOf: () => "", insteadOf: () => "", doubtOf: () => "", confirmLink: () => {}, isHl: () => false, select: () => {}, addSession: () => {},
    addBlock: () => {}, addItem: () => {},
    howto: (/** @type {import("../../lib/types.js").Item} */ it) => { haptic("tap"); setHowto(it); },
  }), []);
  const duplicate = () => {
    const now = Date.now();
    const copy = duplicateProgram(t, { id: uid("prg"), now, name: `${t.name} (ma version)`.slice(0, 120) });
    const token = store.update("Programme dupliqué", x => E.updateProgram(x, { program: copy }, now));
    if (!token) { toast("Impossible de dupliquer ce modèle. Réessaie.", { tone: "danger" }); return; }
    haptic("success");
    // Annuler retire la copie et ramène au modèle (l'écran de la copie n'existe plus).
    const back = `${base}/programme/${encodeURIComponent(t.id)}`;
    toast(`Copie ajoutée à tes programmes : adapte-la à ta façon.`, { tone: "ok", undo: () => { if (store.revert(token)) nav.go(back, { replace: true }); } });
    nav.go(`${base}/programme/${encodeURIComponent(copy.id)}`, { replace: true });
  };
  const assign = () => nav.go(`${base}/assigner/${encodeURIComponent(t.id)}`);
  return html`<div class="scroll cb-ro" ref=${rootRef}>
    <${TopBar} title=${`Modèle ${APP_NAME}`} fallback=${`${base}/programmes/modeles`} />
    <div class="page cb-ro-page">
      <div class="cb-ro-head">
        <h2 class="h2 wrap-any">${t.name}</h2>
        <p class="cb-ro-say">${programSentence(t)}</p>
        <p class="small muted cb-facts">${[goalLabel(t.goal), audienceLabel(t.audience), t.level === "tous" ? "" : levelFact(t.level)].filter(Boolean).join(" · ")}</p>
        ${followed && html`<p class="cb-who small sub"><${AvatarStack} people=${follow.following} later=${follow.upcoming} /><span>${followed}</span></p>`}
      </div>
      <${Plan} program=${t} act=${act} selId="" selSession="" open=${(/** @type {string} */ id) => opened.has(id)} extKeys=${NO_KEYS} readOnly=${true} />
      <${ProgramMuscles} p=${t} />
      ${t.notes && html`<${NotesBox} id=${`cb-notes-${t.id}`} label=${`Ce que lira ${leMot(word || "élève")}`} icon="message-circle" text=${t.notes} full=${false} />`}
    </div>
    <div class="cb-bar">
      <div class="cb-bar-in">
        <${Button} kind="secondary" icon="users" onClick=${assign}>Donner à mes ${words}<//>
        <${Button} kind="primary" icon="pencil" onClick=${duplicate}>L'adapter<//>
      </div>
    </div>
    <${HowToPreview} item=${howto} onClose=${() => setHowto(null)} />
  </div>`;
}
/** @type {Map<string, string>} */
const NO_KEYS = new Map();

/**
 * Copie que l'élève suit ou suivra : son programme en cours ou son cycle prévu (pas un ancien programme).
 * @param {import("../../lib/types.js").World} w @param {string} clientId @param {string} programId
 */
function isLiveCopy(w, clientId, programId) {
  const active = E.programFor(w, clientId);
  if (active && active.id === programId) return true;
  const nx = nextCycleOf(w, clientId);
  return !!nx && nx.program.id === programId;
}

/* ================= Programme du coach ou copie d'un élève ================= */

/** @param {{ base: string, saved: Program }} props */
function EditView({ base, saved }) {
  const w = useWorld();
  const nav = useNav();
  const toast = useToast();
  const confirm = useConfirm();
  const word = w.coach?.word;
  const words = wordPlural(word);
  const id = saved.id;
  const rootRef = useRef(/** @type {HTMLElement|null} */ (null));
  const nameRef = useRef(/** @type {HTMLTextAreaElement|null} */ (null));
  const width = useWidth(rootRef);
  const wide = width >= WIDE;

  // Brouillon : null = rien de modifié (on montre la version enregistrée). Un brouillon gardé (rechargement, app fermée
  // par iOS, retour arrière) est repris (CP-02).
  const savedRef = useRef(saved);
  savedRef.current = saved;
  // Copie d'un élève, programme en cours ou cycle prévu : on montre les charges et durées tenues de sa prochaine
  // séance, telles que sa séance les affichera (`E.showLoads`), pas celles du modèle (NC-01). Un modèle et un ancien
  // programme gardent les leurs.
  const liveCopy = !!saved.clientId && isLiveCopy(w, saved.clientId, id);
  const wRef = useRef(w);
  wRef.current = w;
  const liveRef = useRef(liveCopy);
  liveRef.current = liveCopy;
  /** Programme tel que l'éditeur le montre (brouillon compris : ce que le coach a changé reste tel qu'il l'a écrit). @param {Program} p */
  const shownOf = p => (liveRef.current && savedRef.current.clientId ? E.showLoads(wRef.current, savedRef.current.clientId, p, savedRef.current, Date.now()) : p);
  const shown = useMemo(() => (liveCopy && saved.clientId ? E.showLoads(w, saved.clientId, saved, saved, Date.now()) : saved), [w, saved, liveCopy]);
  const shownRef = useRef(shown);
  shownRef.current = shown;
  const drafts = useDrafts();
  const first = useMemo(() => restoreOf(getDraft(id), saved), []);
  // Le programme d'où part le brouillon. Enregistré ailleurs entre-temps (autre appareil, mise à jour du modèle), il le rejoint :
  // rien ne s'efface (RC1-02).
  const baseRef = useRef(first.rec && startOf(first.rec) || saved);
  /** Le brouillon, avec ce qui a changé ailleurs. La même chose des deux côtés : il ne bouge pas, `save` demandera. @param {Program} d */
  const join = d => {
    const s = savedRef.current, r = sameContent(s, baseRef.current) ? d : E.joinDraft(d, baseRef.current, s, Date.now());
    if (r) baseRef.current = s;
    return r || d;
  };
  const kept = useMemo(() => (first.kind === "same" && first.rec ? shownOf(join(first.rec.draft)) : null), []);
  const [draft, local] = useLocal(/** @type {Program|null} */ (kept));
  const [restored, setRestored] = useState(first.kind === "same");
  const [stale, setStale] = useState(/** @type {import("./editor-drafts.js").DraftRec|null} */ (first.kind === "stale" ? first.rec : null));
  const current = draft || shown;
  const dirty = useMemo(() => !!draft && !sameContent(draft, shown), [draft, shown]);
  // Barre d'enregistrement : elle apparaît au premier changement, souvent sous le doigt (« Ajouter une séance » en bas
  // d'écran). Un 2e tap qui arrive dans la demi-seconde ne touche aucun de ses boutons (CP-24).
  const barSince = useMemo(() => (dirty ? Date.now() : 0), [dirty]);
  const [, setBarTick] = useState(0);
  useEffect(() => {
    if (!dirty) return undefined;
    const t = setTimeout(() => setBarTick(n => n + 1), BAR_CALM_MS + 20);
    return () => clearTimeout(t);
  }, [dirty]);
  const barNew = dirty && Date.now() - barSince < BAR_CALM_MS;
  /** @param {() => any} fn */
  const barTap = fn => () => { if (Date.now() - barSince >= BAR_CALM_MS) fn(); };
  // Chaque modification repasse par `shownOf` : une autre fourchette de répétitions peut changer la charge de la
  // prochaine séance, et ce qui est montré doit rester ce que l'élève fera.
  const draftApi = useMemo(() => ({
    get: () => local.get() || shownRef.current,
    set: (/** @type {Program} */ p) => { if (!local.get()) baseRef.current = savedRef.current; local.set(shownOf(p)); },
    edit: (/** @type {(p: Program) => Program} */ fn) => {
      const had = local.get();
      const cur = had || shownRef.current;
      const next = fn(cur);
      if (!next || next === cur) return next;
      const out = shownOf(next);
      if (!had) baseRef.current = savedRef.current;
      local.set(out);
      return out;
    },
  }), []);
  // Programme tout juste créé par « + », encore vide : pas de « points à vérifier » avant la 1re modification (CP-23).
  const blank = !saved.clientId && !draft && isBlankProgram({ ...saved, coachNotes: "" });
  // À l'arrivée, les séances sont repliées : on lit le programme d'un coup d'œil. Dépliées d'office : la prochaine séance de
  // l'élève (celle qu'on vient ajuster), la séance d'un programme qui n'en a qu'une, et tout programme encore vide.
  const openAt = useMemo(() => {
    const ss = current.sessions;
    if (ss.length < 2 || !ss.some(s => s.blocks.length)) return ss.map(s => s.id);
    const ag = liveCopy && saved.clientId ? E.agendaFor(w, saved.clientId, Date.now()) : null;
    const next = ag && ag.days.find(d => d.date >= ag.date && d.kind === "seance" && d.sessionId && d.status !== "faite");
    return next && next.sessionId && ss.some(s => s.id === next.sessionId) ? [next.sessionId] : liveCopy ? [ss[0].id] : [];
  }, []);
  // Sous chaque exercice, ce que l'élève fait à la place en ce moment (genou à ménager…) : l'éditeur et sa séance disent pareil (RC1-09).
  const instead = useMemo(() => (liveCopy ? E.doneInstead(w, saved.clientId, current, Date.now()) : null), [w, liveCopy, saved.clientId, current]);
  const ws = useWorkspace({ program: current, draft: draftApi, wide, rootRef, quiet: blank, openAt, instead });

  // Brouillons rangés lus après l'ouverture (rechargement sur cet écran) : même reprise, si rien n'a encore été modifié.
  useEffect(() => {
    if (!drafts.ready || local.get() || restored || stale) return;
    const r = restoreOf(getDraft(id), savedRef.current);
    if (r.kind === "same" && r.rec) { baseRef.current = startOf(r.rec) || savedRef.current; local.set(shownOf(join(r.rec.draft))); setRestored(true); }
    else if (r.kind === "stale" && r.rec) setStale(r.rec);
  }, [drafts.ready]);
  // Le monde change pendant la modification (séance faite, hausse validée, son autre appareil) : ce que le coach n'a pas touché suit.
  const firstWorld = useRef(true);
  useEffect(() => {
    if (firstWorld.current) { firstWorld.current = false; return; }
    const d = local.get();
    if (!d) return;
    const both = join(d);
    local.set(shownOf(both));
    if (both !== d) toast("Tu as aussi changé ce programme ailleurs : tout est gardé.");
  }, [w]);
  useEffect(() => {
    if (dirty && draft) putDraft(id, draft, baseRef.current.version || 1, baseRef.current);
    else if (draft) dropDraft(id); // revenu à la version enregistrée
  }, [draft, dirty]);
  // Le brouillon est rangé : recharger ne perd rien, plus d'alerte du navigateur. Elle reste si le rangement n'est pas
  // sûr (stockage refusé, écriture pas encore confirmée).
  useEffect(() => {
    if (!dirty) return undefined;
    /** @param {BeforeUnloadEvent} e */
    const h = e => {
      flushDrafts();
      if (draftsAtRisk()) { e.preventDefault(); e.returnValue = ""; }
    };
    addEventListener("beforeunload", h);
    return () => removeEventListener("beforeunload", h);
  }, [dirty]);
  // Sortie de l'éditeur (Retour, onglet, geste retour) : le même sort partout. Un travail pas enregistré reste en brouillon, et c'est
  // dit (RC1-25) ; un programme resté vide depuis « + » est retiré, rien ne traîne dans « Mes programmes » (CP-23). Un élève qui le suit le garde.
  useEffect(() => () => {
    const p = savedRef.current, rec = getDraft(p.id);
    if (rec) toast(draftKept(), { icon: "pencil", action: { label: "Effacer", onClick: () => {
      dropDraft(p.id);
      toast("Brouillon effacé.", { undo: () => putDraft(p.id, rec.draft, rec.version, rec.base) });
    } } });
    if (local.get() || rec || !isBlankProgram(p)) return;
    const now = store.get();
    // Déjà retiré (« Supprimer »), ou assigné (une copie d'élève part de lui) : on n'y touche pas.
    if (!now || !now.programs.some(x => x.id === p.id) || now.programs.some(x => x.templateId === p.id)) return;
    const token = store.update("Programme vide retiré", x => removeProgram(x, p.id));
    if (token) toast("Programme vide supprimé.", { undo: () => store.revert(token) });
  }, []);
  // Nouveau programme : le nom est prêt à être tapé.
  useEffect(() => {
    if (nav.params.nouveau !== "1") return undefined;
    const t = setTimeout(() => { const el = nameRef.current; if (el) { el.focus(); try { el.select(); } catch { /* rien */ } } }, 120);
    return () => clearTimeout(t);
  }, []);

  // Contexte : élève de la copie, modèle d'origine, élèves qui suivent ce modèle
  const client = saved.clientId ? E.clientOf(w, saved.clientId) : null;
  /** Son prénom, tel que le coach le lit : « Julie Mo. » s'il y a deux Julie. */
  const who = client ? E.shownName(w, client) || client.firstName : "";
  const tpl = saved.templateId ? E.templateOf(w, saved.templateId) : null;
  // Changements du modèle pour cette copie-ci (programme en cours ou cycle prévu), exactement ceux de la fusion, avec
  // les choix faits sur ses conflits (CP-01 : « Garder » par défaut, ou « Prendre » le modèle).
  const [copyTake, setCopyTake] = useState(/** @type {Take} */ ({}));
  const tplInfo = useMemo(() => {
    if (!client || !saved.templateId || !tpl) return { changes: [], conflicts: [] };
    const x = E.propagationPreview(w, saved.templateId, copyTake, Date.now()).find(p => p.clientId === client.id);
    const mine = x ? x.copies.find(c => c.programId === id) : null;
    return mine ? { changes: mine.changes, conflicts: mine.conflicts } : { changes: [], conflicts: [] };
  }, [w, client, saved.templateId, tpl, id, copyTake]);
  const tplChanges = tplInfo.changes;
  // Suivi (programme en cours) ou à venir (cycle suivant prévu, K7) ; la propagation garde `E.assignedTo`.
  const follow = useMemo(() => (saved.clientId ? NO_FOLLOW : followersOf(w, id)), [w, id, saved.clientId]);
  const followed = followText(follow, word);
  const isTemplate = !saved.clientId;
  // Cycle suivant (K7) : cette copie est-elle le programme en cours de l'élève, son cycle prévu, ou un ancien programme ?
  const pending = client ? nextCycleOf(w, client.id) : null;
  const isNext = !!pending && pending.program.id === id;
  const active = client ? E.programFor(w, client.id) : null;
  const isOld = !!client && !isNext && (!active || active.id !== id);
  const nextActs = useNextCycle(client ? client.id : "", {
    warn: dirty ? "Tes modifications non enregistrées seront perdues." : "",
    onCancelled: () => { local.set(null); dropDraft(id); if (client) nav.go(`${base}/eleve/${encodeURIComponent(client.id)}`, { replace: true }); },
  });

  // Feuille « Appliquer à… ? » : ouverte après l'enregistrement d'un modèle suivi. Son aperçu est recalculé à chaque
  // changement du monde et des choix (`take`) : annuler l'enregistrement depuis le toast le vide (CP-30).
  const [prop, setProp] = useState(/** @type {{ then?: (() => void)|null, days?: string }|null} */ (null));
  const [take, setTake] = useState(/** @type {Take} */ ({}));
  const livePreview = useMemo(() => (prop && isTemplate ? E.propagationPreview(w, id, take, Date.now()).map(e => ({ ...e, groups: propagationGroups(w, e) })) : []),
    [prop, w, take, id, isTemplate]);
  const [menu, setMenu] = useState(false);
  const [showChanges, setShowChanges] = useState(false);
  // « Que gardes-tu ? » : la même chose changée ici et ailleurs, demandé avant d'écrire (RC1-02).
  const [ask, setAsk] = useState(/** @type {{ then?: () => void }|null} */ (null));
  const [keep, setKeep] = useState(/** @type {Take} */ ({}));
  const asked = useMemo(() => (ask && draft ? E.joinToSave(programToSave(draft), baseRef.current, saved, [], Date.now()).conflicts : [])
    .map(c => /** @type {import("./programs-bits.js").Conflict} */ ({ ...c, programId: id })), [ask, draft, saved]);

  /** @param {{ then?: () => void, take?: string[] }} [o] `take` : ses réponses à « Que gardes-tu ? » */
  const save = (o = {}) => {
    const cur = local.get();
    if (!cur || sameContent(cur, shownRef.current)) { local.set(null); dropDraft(id); setRestored(false); o.then?.(); return; }
    const at = Date.now();
    // Le jour de début reste celui du monde (`updateProgram` le garde) : jamais celui, peut-être dépassé, du brouillon ;
    // les empreintes du modèle aussi (un brouillon repris peut dater d'avant une mise à jour).
    const program = programToSave(rebaseDraft(cur, savedRef.current)), from = baseRef.current;
    if (!o.take && E.joinToSave(program, from, savedRef.current, [], at).conflicts.length) { setKeep({}); setAsk({ then: o.then }); return; }
    const nIssues = ws.issues.length;
    const before = store.get();
    const was = savedRef.current;
    const token = store.update("Programme enregistré", x => E.updateProgram(x, { program, base: from, take: o.take }, at));
    local.set(null);
    dropDraft(id);
    setRestored(false);
    setStale(null);
    if (!token) { toast("Rien à enregistrer.", { duration: 2000 }); o.then?.(); return; }
    haptic("success");
    // Ce que l'élève verra vraiment changer à sa prochaine séance (même calcul que son message) : rien, rien d'annoncé.
    const after = token.programs.find(x => x && x.id === id);
    const seen = client && !isOld && !isNext && before && after ? E.studentChanges(before, token, client.id, was, after, at).length : 0;
    const msg = client && isNext && pending ? dot(`Enregistré. ${who} commencera cette version ${pending.startsOn ? `le ${dayLabel(pending.startsOn)}` : pending.when}`)
      : client && (isOld || !seen) ? "Enregistré."
      // Invitation pas encore ouverte : personne ne « voit » encore rien.
      : client && E.awaitingInvite(client, E.daysOf(token, client.id)) ? dot(`Enregistré dans le programme ${deNom(client.provisionalName ? tonMot(token) : who)}`)
      : client ? `Enregistré. ${willRead(token, client, `${who} voit ces changements à sa prochaine séance.`, who)}`
      : nIssues ? `Programme enregistré. ${nIssues > 1 ? `${nIssues} points` : "1 point"} à vérifier.` : "Programme enregistré.";
    // Les jours changés d'un modèle ne changent pas ceux des élèves qui le suivent : c'est dit, une fois (V5C-04).
    const days = isTemplate ? keptText(token, was, word) : "", apply = isTemplate && E.propagationPreview(token, id, undefined, at).length > 0;
    toast(apply || !days ? msg : `${msg} ${days}`, { tone: "ok", undo: () => store.revert(token) });
    if (apply) {
      // Changements par copie touchée ; copie en attente (cycle suivant, K7) : « Prochain programme, dès le … ».
      setTake({});
      setProp({ then: o.then || null, days });
      return;
    }
    o.then?.();
  };
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    /** @param {KeyboardEvent} e */
    const onKey = e => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && (e.key === "s" || e.key === "S")) { e.preventDefault(); saveRef.current(); }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  const discard = async () => {
    const ok = await confirm({ title: "Annuler les modifications ?", text: "Le programme revient à sa dernière version enregistrée.",
      confirmLabel: "Annuler les modifications", cancelLabel: "Garder", danger: true });
    if (!ok) return;
    local.set(null);
    dropDraft(id);
    setRestored(false);
    haptic("tick");
  };
  // Brouillon repris : « Jeter » le retire tout de suite, « Annuler » dans le toast le rend.
  const throwAway = () => {
    const d = local.get();
    const base = baseRef.current;
    local.set(null);
    dropDraft(id);
    setRestored(false);
    haptic("tick");
    if (d) toast("Modifications jetées.", { undo: () => { baseRef.current = base; local.set(shownOf(d)); setRestored(true); } });
  };
  // Brouillon d'une app plus ancienne, qui ne sait pas d'où il part : le reprendre remplace la version enregistrée (au prochain « Enregistrer »).
  const takeStale = () => {
    if (!stale) return;
    baseRef.current = savedRef.current;
    local.set(shownOf(stale.draft));
    setStale(null);
    setRestored(true);
    haptic("tick");
  };
  const dropStale = () => {
    const rec = stale;
    setStale(null);
    dropDraft(id);
    if (rec) toast("Modifications jetées.", { undo: () => { putDraft(id, rec.draft, rec.version); setStale(rec); } });
  };
  const leave = () => nav.back(client ? `${base}/eleve/${encodeURIComponent(client.id)}` : `${base}/programmes`);
  const goAssign = () => nav.go(`${base}/assigner/${encodeURIComponent(id)}`);
  const assign = async () => {
    if (!dirty) { goAssign(); return; }
    const ok = await confirm({ title: "Enregistrer d'abord ?", text: `Tes ${words} recevront la version enregistrée.`,
      confirmLabel: "Enregistrer et continuer", cancelLabel: "Rester ici" });
    if (ok) save({ then: goAssign });
  };
  /** @param {string[]} ids */
  const apply = ids => {
    const then = prop && prop.then;
    const shown = livePreview;
    setProp(null);
    const now = Date.now();
    const token = store.update("Modèle appliqué", x => E.propagateTemplate(x, { templateId: id, clientIds: ids, take }, now));
    if (token) {
      haptic("success");
      toast([appliedText(shown, ids, word), awayTail(token, movedBy(shown, ids).map(e => e.clientId))].filter(Boolean).join(" "), { tone: "ok", undo: () => store.revert(token) });
    }
    then?.();
  };
  const closeProp = () => { const then = prop && prop.then; setProp(null); then?.(); };
  const takeTemplate = () => {
    if (!client || !saved.templateId) return;
    if (dirty) { toast("Enregistre ou annule d'abord tes modifications.", { tone: "danger" }); return; }
    const now = Date.now();
    // Cette copie seulement : la liste montrée est la sienne, avec les choix faits sur ses conflits.
    const token = store.update("Changements du modèle repris", x => E.propagateTemplate(x, { templateId: /** @type {string} */ (saved.templateId), clientIds: [client.id], programIds: [id], take: copyTake }, now));
    setShowChanges(false);
    setCopyTake({});
    if (token) { haptic("success"); toast([`Programme ${deNom(who)} mis à jour.`, awayTail(token, [client.id])].filter(Boolean).join(" "), { tone: "ok", undo: () => store.revert(token) }); }
  };
  const duplicate = () => {
    setMenu(false);
    const now = Date.now();
    const copy = duplicateProgram(saved, { id: uid("prg"), now, name: `${saved.name} (copie)` });
    const token = store.update("Programme dupliqué", x => E.updateProgram(x, { program: copy }, now));
    if (!token) return;
    haptic("success");
    const back = `${base}/programme/${encodeURIComponent(id)}`;
    toast("Copie créée.", { tone: "ok", undo: () => { if (store.revert(token)) nav.go(back, { replace: true }); } });
    nav.go(`${base}/programme/${encodeURIComponent(copy.id)}`, { replace: true });
  };
  const remove = async () => {
    setMenu(false);
    const ok = await confirm({
      title: "Supprimer ce programme ?",
      text: removeCopiesText(follow, word) || "Il disparaît de tes programmes.",
      confirmLabel: "Supprimer", danger: true,
    });
    if (!ok) return;
    const token = store.update("Programme supprimé", x => removeProgram(x, id));
    if (token) dropDraft(id);
    if (!token) return;
    haptic("warn");
    toast("Programme supprimé.", { undo: () => store.revert(token) });
    nav.go(`${base}/programmes`, { replace: true });
  };

  const banners = html`
    ${restored && dirty && html`<${Notice} tone="info" icon="undo-2"
      action=${html`<${Button} kind="ghost" size="s" onClick=${throwAway}>Jeter<//>`}>
      Tes modifications non enregistrées ont été gardées.
    <//>`}
    ${stale && !draft && html`<${Notice} tone="warn" icon="undo-2" title=${`Modifications non enregistrées (${fmtAgo(stale.at, Date.now())})`}
      action=${html`<div class="cb-notice-acts"><${Button} kind="secondary" size="s" onClick=${takeStale}>Reprendre mes modifications<//><${Button} kind="ghost" size="s" onClick=${dropStale}>Jeter<//></div>`}>
      ${client ? `Le programme ${deNom(who)}` : "Ce programme"} a été enregistré depuis. Si tu les reprends, elles remplaceront cette version quand tu enregistreras.
    <//>`}
    ${client && isNext && pending && html`<section class="card cb-next" aria-label=${`Prochain cycle ${deNom(who)}`}>
      <div class="cb-next-head">
        <span class="tile" aria-hidden="true"><${Icon} name="calendar-clock" /></span>
        <div class="grow stack cb-next-text" style="--gap:2px">
          <span class="strong wrap-any">Prochain cycle ${deNom(who)}, ${pending.when}</span>
          <span class="small sub wrap-any">${pending.current ? `Il prend la suite de ${quote(pending.current.name)}. ` : ""}${dot(`Tes changements ne touchent ${queNom(who)}`)}</span>
        </div>
        <${Button} kind="ghost" size="s" onClick=${() => nav.go(`${base}/eleve/${encodeURIComponent(client.id)}`)}>Fiche<//>
      </div>
      <div class="cb-next-acts">
        <${Button} kind="secondary" size="s" icon="play" onClick=${nextActs.start}>Démarrer maintenant<//>
        <${Button} kind="ghost" size="s" onClick=${nextActs.cancel}>Annuler ce cycle<//>
      </div>
    </section>`}
    ${client && !isNext && !isOld && html`<${NextCycle} clientId=${client.id} base=${base} />`}
    ${client && !isOld && html`<${CareCard} w=${w} client=${client} program=${current} />`}
    ${client && (tplChanges.length > 0 || tplInfo.conflicts.length > 0) && html`<${Notice} tone="info" icon="sparkles" title="Le modèle a changé depuis cette copie"
      action=${html`<${Button} kind="soft" size="s" onClick=${() => setShowChanges(true)}>${tplChanges.length > 1 ? `Voir les ${tplChanges.length} changements` : tplChanges.length ? "Voir le changement" : "Voir"}<//>`}>
      ${tplChanges.length ? `Tu peux reprendre ses changements : ce que tu as changé pour ${who} reste.`
        : `Il a changé ce que tu avais réglé pour ${who} : ses réglages restent tant que tu ne choisis pas le modèle.`}
    <//>`}
    `;
  // Une ligne sous la phrase : à qui il est, ou qui le suit.
  const say = client ? !isNext && html`<p class="small sub wrap-any">${isOld
      ? (active ? `${who} suit maintenant ${quote(active.name)}. Celui-ci reste dans son historique.` : `${who} n'a plus de programme en cours. Celui-ci reste dans son historique.`)
      : dot(`${tpl ? `Copie de ${quote(tpl.name)}. ` : ""}Tes changements ne touchent ${queNom(who)}`)}</p>`
    : followed && html`<p class="cb-who small sub"><${AvatarStack} people=${follow.following} later=${follow.upcoming} /><span>${followed}</span></p>`;

  // « Saisir à la main » après une lecture ratée : le texte collé reste sous les yeux (RC1-39).
  const beside = nav.params.texte === "1" ? (current.coachNotes || "").trim() : "";
  const selIsProgram = !ws.sel || ws.sel.kind === "program";
  const left = html`
    ${banners}
    <${ProgramHead} p=${current} act=${ws.act} selected=${wide && selIsProgram} nameRef=${nameRef} say=${say} />
    ${beside && html`<${NotesBox} id="cb-beside" label=${`Ton texte, ${leMot(word || "élève")} ne le voit pas`} icon="clipboard-list" text=${beside} full=${true} private=${true} beside=${true} />`}
    <${IssuesBox} issues=${ws.issues} act=${ws.act} />
    <${Plan} ...${ws.planProps} />
    <${ProgramMuscles} p=${current} />
    <${ProgramNotes} p=${current} own=${!beside} />`;

  const right = html`<${IconButton} icon="ellipsis" label="Plus d'actions" onClick=${() => setMenu(true)} />`;
  const title = !client ? "Programme" : `${isNext ? "Prochain cycle" : isOld ? "Ancien programme" : "Programme"} ${deNom(who)}`;

  const nIssues = ws.issues.length;
  const saveBar = dirty && html`<div class=${`cb-savebar${barNew ? " is-new" : ""}`} role="region" aria-label="Modifications non enregistrées">
    <div class="cb-savebar-in">
      <span class="cb-savebar-t"><i class="cb-dot" aria-hidden="true"></i>Modifications non enregistrées${nIssues ? html`<span class="muted"> · ${plural(nIssues, "point")} à vérifier</span>` : ""}</span>
      <div class="cb-savebar-btns">
        <${Button} kind="ghost" size="s" label="Annuler les modifications" onClick=${barTap(discard)}>Annuler<//>
        <${Button} kind="primary" icon=${wide ? "check" : undefined} onClick=${barTap(() => save())}>Enregistrer<//>
      </div>
    </div>
  </div>`;
  // Rien à enregistrer : le geste suivant d'un programme à soi est de le donner (dès qu'il contient un exercice).
  const giveBar = !dirty && isTemplate && current.sessions.some(s => s.blocks.some(b => b.items.length)) && html`<div class="cb-bar">
    <div class="cb-bar-in"><${Button} kind="primary" icon="users" onClick=${assign}>Donner à mes ${words}<//></div>
  </div>`;

  return html`
    <div class=${`scroll cb-ed${wide ? " is-wide" : ""}`} ref=${rootRef}>
      <${TopBar} title=${title} onBack=${leave} right=${right} />
      ${wide
        ? html`<div class="cb-ed-cols">
            <div class="cb-ed-left" onKeyDown=${ws.onPlanKey}><div class="cb-ed-left-in">${left}</div></div>
            <div class="cb-ed-right" aria-label="Modifier l'élément choisi" role="region">
              <${NodePanel} program=${current} sel=${ws.sel || { kind: "program", id }} act=${ws.act} wide=${true} />
            </div>
          </div>`
        : html`<div class="page cb-ed-page" onKeyDown=${ws.onPlanKey}>${left}</div>`}
      ${saveBar || giveBar}
    </div>
    ${ws.sheets}
    <${PropagateSheet} open=${!!prop} onClose=${closeProp} preview=${livePreview} word=${word} days=${prop ? prop.days : ""} onApply=${apply}
      take=${take} onTake=${(/** @type {any} */ c, /** @type {boolean} */ on) => setTake(t => withTake(t, c, on))} />
    <${KeepSheet} open=${asked.length > 0} onClose=${() => setAsk(null)} conflicts=${asked} take=${keep}
      onTake=${(/** @type {any} */ c, /** @type {boolean} */ on) => setKeep(t => withTake(t, c, on))}
      onSave=${() => { const o = ask; setAsk(null); save({ then: o ? o.then : undefined, take: keep[id] || [] }); }} />
    <${Sheet} open=${menu} onClose=${() => setMenu(false)} title=${current.name || "Programme"}>
      <${List} plain=${true}>
        ${isTemplate && dirty && html`<${Row} icon="users" title=${`Donner à mes ${words}`} onClick=${() => { setMenu(false); assign(); }} />`}
        ${client && html`<${Row} icon="user" title=${`Voir la fiche ${deNom(who)}`} onClick=${() => { setMenu(false); nav.go(`${base}/eleve/${encodeURIComponent(client.id)}`); }} />`}
        ${isTemplate && html`<${Row} icon="copy" title="Dupliquer ce programme" sub=${dirty ? "Enregistre d'abord tes modifications." : "La copie rejoint tes programmes."}
          onClick=${dirty ? undefined : duplicate} />`}
        ${isTemplate && html`<${Row} icon="trash-2" tone="danger" title="Supprimer ce programme"
          sub=${removeRowSub(follow, word)} onClick=${remove} />`}
      <//>
    <//>
    <${Sheet} open=${showChanges} onClose=${() => setShowChanges(false)} title="Changements du modèle"
      footer=${html`<${Button} kind="secondary" onClick=${() => setShowChanges(false)}>Plus tard<//><${Button} kind="primary" onClick=${takeTemplate}>${tplChanges.length ? "Reprendre ces changements" : "Valider mes choix"}<//>`}>
      <div class="stack" style="--gap:10px">
        <p class="sub small" style="margin:0">${propagationNote([{ clientId: client ? client.id : "", firstName: who, pending: isNext, ...tplInfo }], word)}</p>
        ${tplChanges.length > 0 && html`<${ChangeList} changes=${tplChanges} first=${Infinity} />`}
        ${tplInfo.conflicts.length > 0 && html`<${ConflictChoices} conflicts=${tplInfo.conflicts} take=${copyTake} first=${who}
          onPick=${(/** @type {any} */ c, /** @type {boolean} */ on) => setCopyTake(t => withTake(t, c, on))} />`}
      </div>
    <//>`;
}
