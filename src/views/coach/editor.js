// @ts-check
/**
 * Éditeur de programme (`/coach/programme/:id`). Trois cas :
 *  - programme du coach (modèle) : modifiable, assignable ; après enregistrement, propose d'appliquer aux élèves qui le suivent ;
 *  - copie d'un élève : modifiable (l'élève reçoit un message), rappel du modèle d'origine et de ses changements ;
 *  - modèle de la bibliothèque : lecture seule, « Dupliquer pour l'adapter ».
 * Brouillon local (rien n'est écrit avant « Enregistrer »), gardé si l'on change d'onglet. Téléphone : édition dans
 * des feuilles ; ordinateur (≥ 860 px) : plan à gauche, panneau d'édition à droite. Ctrl/Cmd + S enregistre.
 */
import { html, useMemo, useRef, useState, useEffect } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { store, useWorld, removeProgram } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { uid } from "../../lib/ids.js";
import { plural, cap } from "../../lib/format.js";
import { APP_NAME } from "../../config.js";
import { Button, IconButton, Empty, Notice, TopBar, Row, List } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { Sheet } from "../../ui/sheet.js";
import { useToast, useConfirm } from "../../ui/screen.js";
import * as E from "../../engine/index.js";
import { getTemplate } from "../../domain/templates.js";
import { programSummary } from "../../domain/program.js";
import { duplicateProgram } from "./editor-model.js";
import { useWidth } from "./editor-fields.js";
import { Plan, ProgramHead, IssuesBox } from "./editor-plan.js";
import { NodePanel } from "./editor-panels.js";
import { PropagateSheet } from "./editor-sheets.js";
import { useWorkspace, useLocal } from "./editor-workspace.js";
import { goalLabel, levelLabel, programFacts, AvatarStack, studentsLabel, leMot, quote, approxMin } from "./programs-bits.js";
import { wordPlural } from "./shell.js";

/** @typedef {import("../../lib/types.js").Program} Program */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("./editor-workspace.js").Act} Act */

/** Brouillons non enregistrés, gardés le temps de la visite (changement d'onglet, retour). @type {Map<string, { draft: Program, version: number }>} */
const DRAFTS = new Map();

/** Largeur (px) à partir de laquelle l'éditeur passe en deux colonnes. */
const WIDE = 860;

/** Même contenu (version et date ignorées). @param {Program} a @param {Program} b */
function sameContent(a, b) {
  if (a === b) return true;
  const strip = (/** @type {Program} */ p) => JSON.stringify({ ...p, version: 0, updatedAt: 0 });
  return strip(a) === strip(b);
}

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
  const followers = useMemo(() => E.assignedTo(w, t.id).filter(c => c.status !== "termine"), [w, t.id]);
  const [collapsed, setCollapsed] = useState(/** @type {Set<string>} */ (new Set()));
  const f = programFacts(t);
  /** @type {Act} */
  const act = useMemo(() => /** @type {any} */ ({
    toggle: (/** @type {string} */ id) => setCollapsed(c => { const x = new Set(c); if (x.has(id)) x.delete(id); else x.add(id); return x; }),
    issueOf: () => "", markOf: () => "", isHl: () => false, select: () => {}, addSession: () => {}, addBlock: () => {}, addItem: () => {},
  }), []);
  const duplicate = () => {
    const now = Date.now();
    const copy = duplicateProgram(t, { id: uid("prg"), now, name: `${t.name} (ma version)`.slice(0, 120) });
    const token = store.update("Programme dupliqué", x => E.updateProgram(x, { program: copy }, now));
    if (!token) { toast("Impossible de dupliquer ce modèle. Réessaie.", { tone: "danger" }); return; }
    haptic("success");
    // Annuler retire la copie et ramène au modèle (l'écran de la copie n'existe plus).
    const back = `${base}/programme/${encodeURIComponent(t.id)}`;
    toast(`Copie ajoutée à ${quote("Mes programmes")} : adapte-la à ta façon.`, { tone: "ok", undo: () => { if (store.revert(token)) nav.go(back, { replace: true }); } });
    nav.go(`${base}/programme/${encodeURIComponent(copy.id)}`, { replace: true });
  };
  const assign = () => nav.go(`${base}/assigner/${encodeURIComponent(t.id)}`);
  const facts = [goalLabel(t.goal), levelLabel(t.level), programSummary(t), f.minutes ? `${approxMin(f.minutes)} par séance` : "", t.weeks ? plural(t.weeks, "semaine") : ""].filter(Boolean);
  return html`<div class="scroll cb-ro" ref=${rootRef}>
    <${TopBar} title=${t.name} fallback=${`${base}/programmes`} />
    <div class="page wide cb-ro-page">
      <div class="card cb-ro-head">
        <div class="eyebrow">Modèle ${APP_NAME}</div>
        <h2 class="h2 wrap-any">${t.name}</h2>
        <p class="sub small cb-facts">${facts.join(" · ")}</p>
        ${t.notes && html`<p class="small pre wrap-any cb-ro-notes">${t.notes}</p>`}
        <div class="cb-ro-who small">
          ${followers.length
            ? html`<${AvatarStack} people=${followers} /><span>Suivi par ${studentsLabel(followers.length, word)}</span>`
            : html`<span class="muted">Aucun ${word || "élève"} ne le suit pour l'instant.</span>`}
        </div>
      </div>
      <${Notice} tone="info" icon="lock">Les modèles de la bibliothèque ne se modifient pas. Duplique-le pour l'adapter : ta copie rejoint ${quote("Mes programmes")}.<//>
      <div class="cb-ro-plan">
        <${Plan} program=${t} act=${act} selId="" selSession="" open=${(/** @type {string} */ id) => !collapsed.has(id)} extKeys=${NO_KEYS} readOnly=${true} />
      </div>
    </div>
    <div class="cb-bar">
      <div class="cb-bar-in">
        <${Button} kind="secondary" icon="users" onClick=${assign}>Assigner<//>
        <${Button} kind="primary" icon="copy" onClick=${duplicate}>Dupliquer pour l'adapter<//>
      </div>
    </div>
  </div>`;
}
/** @type {Map<string, string>} */
const NO_KEYS = new Map();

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

  // Brouillon : null = rien de modifié (on montre la version enregistrée).
  const savedRef = useRef(saved);
  savedRef.current = saved;
  const restored = useMemo(() => { const d = DRAFTS.get(id); return d && d.version === saved.version ? d.draft : null; }, []);
  const [draft, local] = useLocal(/** @type {Program|null} */ (restored));
  const current = draft || saved;
  const dirty = useMemo(() => !!draft && !sameContent(draft, saved), [draft, saved]);
  const draftApi = useMemo(() => ({
    get: () => local.get() || savedRef.current,
    set: (/** @type {Program} */ p) => local.set(p),
    edit: (/** @type {(p: Program) => Program} */ fn) => {
      const cur = local.get() || savedRef.current;
      const next = fn(cur);
      if (next && next !== cur) local.set(next);
      return next;
    },
  }), []);
  const ws = useWorkspace({ program: current, draft: draftApi, wide, rootRef });

  useEffect(() => {
    if (dirty && draft) DRAFTS.set(id, { draft, version: saved.version });
    else DRAFTS.delete(id);
  }, [draft, dirty]);
  useEffect(() => {
    if (!dirty) return undefined;
    /** @param {BeforeUnloadEvent} e */
    const h = e => { e.preventDefault(); e.returnValue = ""; };
    addEventListener("beforeunload", h);
    return () => removeEventListener("beforeunload", h);
  }, [dirty]);
  // Nouveau programme : le nom est prêt à être tapé.
  useEffect(() => {
    if (nav.params.nouveau !== "1") return undefined;
    const t = setTimeout(() => { const el = nameRef.current; if (el) { el.focus(); try { el.select(); } catch { /* rien */ } } }, 120);
    return () => clearTimeout(t);
  }, []);

  // Contexte : élève de la copie, modèle d'origine, élèves qui suivent ce modèle
  const client = saved.clientId ? E.clientOf(w, saved.clientId) : null;
  const tpl = saved.templateId ? E.templateOf(w, saved.templateId) : null;
  const tplChanges = useMemo(() => {
    if (!client || !saved.templateId || !tpl) return [];
    const x = E.propagationPreview(w, saved.templateId).find(p => p.clientId === client.id);
    return x ? x.changes : [];
  }, [w, client, saved.templateId, tpl]);
  const followers = useMemo(() => (saved.clientId ? [] : E.assignedTo(w, id).filter(c => c.status !== "termine")), [w, id, saved.clientId]);
  const isTemplate = !saved.clientId;

  const [prop, setProp] = useState(/** @type {{ preview: any[], then?: (() => void)|null }|null} */ (null));
  const [menu, setMenu] = useState(false);
  const [showChanges, setShowChanges] = useState(false);

  /** @param {{ then?: () => void }} [o] */
  const save = (o = {}) => {
    const cur = local.get();
    if (!cur || sameContent(cur, savedRef.current)) { local.set(null); DRAFTS.delete(id); o.then?.(); return; }
    const now = Date.now();
    const program = { ...cur, name: (cur.name || "").trim() || "Programme sans nom" };
    const nIssues = ws.issues.length;
    const token = store.update("Programme enregistré", x => E.updateProgram(x, { program }, now));
    local.set(null);
    DRAFTS.delete(id);
    if (!token) { toast("Rien à enregistrer.", { duration: 2000 }); o.then?.(); return; }
    haptic("success");
    const msg = client ? `Enregistré. ${client.firstName} voit ces changements à sa prochaine séance.`
      : nIssues ? `Programme enregistré. ${nIssues > 1 ? `${nIssues} points` : "1 point"} à vérifier.` : "Programme enregistré.";
    toast(msg, { tone: "ok", undo: () => store.revert(token) });
    if (isTemplate) {
      const preview = E.propagationPreview(token, id);
      if (preview.length) { setProp({ preview, then: o.then || null }); return; }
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
    DRAFTS.delete(id);
    haptic("tick");
  };
  const leave = async () => {
    if (dirty) {
      const ok = await confirm({ title: "Quitter sans enregistrer ?", text: "Tes modifications seront perdues.",
        confirmLabel: "Quitter sans enregistrer", cancelLabel: "Rester", danger: true });
      if (!ok) return;
      local.set(null);
      DRAFTS.delete(id);
    }
    nav.back(client ? `${base}/eleve/${encodeURIComponent(client.id)}` : `${base}/programmes`);
  };
  const goAssign = () => nav.go(`${base}/assigner/${encodeURIComponent(id)}`);
  const assign = async () => {
    if (!dirty) { goAssign(); return; }
    const ok = await confirm({ title: "Enregistrer avant d'assigner ?", text: `Tes ${words} recevront la version enregistrée.`,
      confirmLabel: "Enregistrer et continuer", cancelLabel: "Rester ici" });
    if (ok) save({ then: goAssign });
  };
  /** @param {string[]} ids */
  const apply = ids => {
    const then = prop && prop.then;
    setProp(null);
    const now = Date.now();
    const token = store.update("Modèle appliqué", x => E.propagateTemplate(x, { templateId: id, clientIds: ids }, now));
    if (token) {
      haptic("success");
      toast(`Appliqué à ${studentsLabel(ids.length, word)}. Effet à leur prochaine séance.`, { tone: "ok", undo: () => store.revert(token) });
    }
    then?.();
  };
  const closeProp = () => { const then = prop && prop.then; setProp(null); then?.(); };
  const takeTemplate = () => {
    if (!client || !saved.templateId) return;
    if (dirty) { toast("Enregistre ou annule d'abord tes modifications.", { tone: "danger" }); return; }
    const now = Date.now();
    const token = store.update("Changements du modèle repris", x => E.propagateTemplate(x, { templateId: /** @type {string} */ (saved.templateId), clientIds: [client.id] }, now));
    setShowChanges(false);
    if (token) { haptic("success"); toast(`Programme de ${client.firstName} mis à jour.`, { tone: "ok", undo: () => store.revert(token) }); }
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
    const n = followers.length;
    const ok = await confirm({
      title: "Supprimer ce programme ?",
      text: n > 1 ? `${studentsLabel(n, word)} le suivent : leurs copies restent, rien ne change de leur côté.`
        : n ? `1 ${word || "élève"} le suit : sa copie reste, rien ne change de son côté.` : `Il disparaît de ${quote("Mes programmes")}.`,
      confirmLabel: "Supprimer", danger: true,
    });
    if (!ok) return;
    const token = store.update("Programme supprimé", x => removeProgram(x, id));
    DRAFTS.delete(id);
    if (!token) return;
    haptic("warn");
    toast("Programme supprimé.", { undo: () => store.revert(token) });
    nav.go(`${base}/programmes`, { replace: true });
  };

  const banners = html`
    ${restored && dirty && html`<${Notice} tone="info" icon="undo-2">Tes modifications non enregistrées ont été gardées.<//>`}
    ${client && html`<div class="card cb-copy">
      <span class="tile" aria-hidden="true"><${Icon} name="user" /></span>
      <div class="grow stack" style="--gap:2px">
        <div class="strong clamp1">Programme de ${client.firstName}</div>
        <div class="small sub wrap-any">${tpl ? `Copie de ${quote(tpl.name)}. Tes changements ne touchent que ${client.firstName}.` : `Copie d'un modèle qui n'existe plus. Tes changements ne touchent que ${client.firstName}.`}</div>
      </div>
      <${Button} kind="ghost" size="s" onClick=${() => nav.go(`${base}/eleve/${encodeURIComponent(client.id)}`)}>Fiche<//>
    </div>`}
    ${client && tplChanges.length > 0 && html`<${Notice} tone="info" icon="sparkles" title="Le modèle a changé depuis cette copie"
      action=${html`<${Button} kind="soft" size="s" onClick=${() => setShowChanges(true)}>Voir les ${plural(tplChanges.length, "changement")}<//>`}>
      Tu peux reprendre ses changements en gardant les réglages propres de ${client.firstName}.
    <//>`}
    ${isTemplate && followers.length > 0 && html`<div class="cb-who small">
      <${AvatarStack} people=${followers} />
      <span class="sub">Suivi par ${studentsLabel(followers.length, word)}</span>
    </div>`}`;

  const selIsProgram = !ws.sel || ws.sel.kind === "program";
  const left = html`
    ${banners}
    <${ProgramHead} p=${current} act=${ws.act} selected=${wide && selIsProgram} nameRef=${nameRef} />
    <${IssuesBox} issues=${ws.issues} act=${ws.act} />
    <${Plan} ...${ws.planProps} />`;

  const right = html`
    ${isTemplate && html`<${IconButton} icon="users" label=${`Assigner à des ${words}`} onClick=${assign} />`}
    <${IconButton} icon="ellipsis" label="Plus d'actions" onClick=${() => setMenu(true)} />`;

  const nIssues = ws.issues.length;
  const saveBar = dirty && html`<div class="cb-savebar" role="region" aria-label="Modifications non enregistrées">
    <div class="cb-savebar-in">
      <span class="cb-savebar-t"><i class="cb-dot" aria-hidden="true"></i>Modifications non enregistrées${nIssues ? html`<span class="muted"> · ${plural(nIssues, "point")} à vérifier</span>` : ""}</span>
      <div class="cb-savebar-btns">
        <${Button} kind="ghost" size="s" onClick=${discard}>Annuler les modifications<//>
        <${Button} kind="primary" icon=${wide ? "check" : undefined} onClick=${() => save()}>Enregistrer<//>
      </div>
    </div>
  </div>`;

  return html`
    <div class=${`scroll cb-ed${wide ? " is-wide" : ""}`} ref=${rootRef}>
      <${TopBar} title=${current.name || "Programme"} onBack=${leave} right=${right} />
      ${wide
        ? html`<div class="cb-ed-cols">
            <div class="cb-ed-left" onKeyDown=${ws.onPlanKey}><div class="cb-ed-left-in">${left}</div></div>
            <div class="cb-ed-right" aria-label="Modifier l'élément choisi" role="region">
              <${NodePanel} program=${current} sel=${ws.sel || { kind: "program", id }} act=${ws.act} wide=${true} />
            </div>
          </div>`
        : html`<div class="page cb-ed-page" onKeyDown=${ws.onPlanKey}>${left}</div>`}
      ${saveBar}
    </div>
    ${ws.sheets}
    <${PropagateSheet} open=${!!prop} onClose=${closeProp} preview=${prop ? prop.preview : []} word=${word} onApply=${apply} />
    <${Sheet} open=${menu} onClose=${() => setMenu(false)} title=${current.name || "Programme"}>
      <${List} plain=${true}>
        ${isTemplate && html`<${Row} icon="users" title=${`Assigner à des ${words}`} onClick=${() => { setMenu(false); assign(); }} />`}
        ${client && html`<${Row} icon="user" title=${`Voir la fiche de ${client.firstName}`} onClick=${() => { setMenu(false); nav.go(`${base}/eleve/${encodeURIComponent(client.id)}`); }} />`}
        ${isTemplate && html`<${Row} icon="copy" title="Dupliquer ce programme" sub=${dirty ? "Enregistre d'abord tes modifications." : `La copie rejoint ${quote("Mes programmes")}.`}
          onClick=${dirty ? undefined : duplicate} />`}
        ${isTemplate && html`<${Row} icon="trash-2" tone="danger" title="Supprimer ce programme"
          sub=${followers.length > 1 ? `Les ${studentsLabel(followers.length, word)} qui le suivent gardent leur copie.` : followers.length ? `${cap(leMot(word || "élève"))} qui le suit garde sa copie.` : null} onClick=${remove} />`}
      <//>
    <//>
    <${Sheet} open=${showChanges} onClose=${() => setShowChanges(false)} title="Changements du modèle"
      footer=${html`<${Button} kind="secondary" onClick=${() => setShowChanges(false)}>Plus tard<//><${Button} kind="primary" onClick=${takeTemplate}>Reprendre ces changements<//>`}>
      <div class="stack" style="--gap:10px">
        <p class="sub small" style="margin:0">${client ? `Les réglages propres de ${client.firstName} sont gardés` : "Les réglages propres sont gardés"} (charges, alternatives, jours). Effet à sa prochaine séance.</p>
        <ul class="cb-changes">${tplChanges.map((c, i) => html`<li key=${i}><${Icon} name=${c.kind === "ajout" ? "plus" : c.kind === "retrait" ? "minus" : "pencil"} /><span class="wrap-any">${c.label}</span></li>`)}</ul>
      </div>
    <//>`;
}
