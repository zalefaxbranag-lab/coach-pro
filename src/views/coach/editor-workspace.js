// @ts-check
/**
 * Atelier d'édition partagé par l'éditeur de programme et la relecture d'un import : brouillon local, sélection,
 * actions (`act`, stables d'un rendu à l'autre), feuilles (choix d'exercice, type de bloc, panneau sur téléphone).
 * Le brouillon vit hors du monde : rien n'est écrit avant « Enregistrer ».
 */
import { html, useState, useRef, useMemo, useReducer, useEffect } from "../../lib/html.js";
import { Sheet } from "../../ui/sheet.js";
import { Button } from "../../ui/components.js";
import { useToast, useConfirm } from "../../ui/screen.js";
import { haptic } from "../../lib/haptics.js";
import { scrollInto } from "../../lib/scroll.js";
import { plural } from "../../lib/format.js";
import { getExercise } from "../../domain/exercises.js";
import { itemsOf } from "../../domain/program.js";
import * as M from "./editor-model.js";
import { NodePanel, panelTitle } from "./editor-panels.js";
import { ExercisePicker, BlockTypePicker, TextBlockSheet } from "./editor-sheets.js";
import { MaxSheet } from "./client-maxes.js";
import { HowToPreview } from "./editor-fiche.js";

/** @typedef {import("../../lib/types.js").Program} Program */
/** @typedef {import("../../lib/types.js").Block} Block */
/** @typedef {{ kind: 'program'|'session'|'block'|'item', id: string }} Sel */
/**
 * @typedef {{
 *   select: (kind: Sel["kind"], id: string) => void, reveal: (id: string) => void, show: (id: string) => void,
 *   toggle: (sessionId: string) => void,
 *   patchProgram: (patch: Record<string, any>) => void,
 *   patchSession: (id: string, patch: Record<string, any>) => void, moveSession: (id: string, dir: -1|1) => void,
 *   duplicateSession: (id: string) => void, removeSession: (id: string) => void, addSession: () => void,
 *   patchBlock: (id: string, patch: Record<string, any>) => void, moveBlock: (id: string, dir: -1|1) => void,
 *   duplicateBlock: (id: string) => void, removeBlock: (id: string) => void, setBlockType: (id: string, type: Block["type"]) => void,
 *   placeBlock: (id: string, end: 'haut'|'fin') => void,
 *   addBlock: (sessionId: string, afterId: string|null) => void,
 *   patchItem: (id: string, patch: Record<string, any>) => void, moveItem: (id: string, dir: -1|1) => void,
 *   duplicateItem: (id: string) => void, removeItem: (id: string) => void, addItem: (blockId: string) => void,
 *   addExercise: (sessionId: string) => void,
 *   pickExercise: (mode: 'replace'|'link'|'alt', itemId: string) => void,
 *   issueOf: (id: string) => string, markOf: (id: string) => string, insteadOf: (id: string) => string, isHl: (id: string) => boolean,
 *   doubtOf: (id: string) => string, confirmLink: (id: string) => void,
 *   howto: (item: import("../../lib/types.js").Item) => void, maxes: () => void,
 * }} Act
 */
/** @typedef {{ get: () => Program, set: (p: Program) => void, edit: (fn: (p: Program) => Program) => Program }} DraftApi */

/**
 * Brouillon synchrone : chaque modification part de la dernière version (deux gestes rapprochés ne s'écrasent pas).
 * @template T @param {T} initial @returns {[T, { get: () => T, set: (v: T) => void }]}
 */
export function useLocal(initial) {
  const ref = useRef(initial);
  const [, force] = useReducer(x => x + 1, 0);
  const api = useMemo(() => ({
    get: () => ref.current,
    /** @param {T} v */
    set: v => { if (v !== ref.current) { ref.current = v; force(0); } },
  }), []);
  return [ref.current, api];
}

/**
 * `doubts` (relecture d'un import) : exercice relié par devinette → pourquoi le vérifier ; `onConfirm` : le coach
 * confirme la liaison.
 * @param {{ program: Program, draft: DraftApi, wide: boolean, readOnly?: boolean,
 *   marks?: Map<string, string>|null, hl?: Set<string>|null, rootRef: { current: HTMLElement|null },
 *   doubts?: Map<string, string>|null, onConfirm?: ((id: string) => void)|null, quiet?: boolean, openAt?: string[]|null,
 *   instead?: Map<string, string>|null }} o
 * `instead` : ce que l'élève de cette copie fait à la place d'un exercice (`E.doneInstead`, RC1-09).
 * `quiet` : aucun point à vérifier montré (programme vide tout juste créé, CP-23). `openAt` : séances dépliées à l'arrivée
 * (absent : toutes, ou la première seulement d'un gros programme).
 */
export function useWorkspace({ program, draft, wide, marks = null, hl = null, rootRef, doubts = null, onConfirm = null, quiet = false, openAt = null, instead = null }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [sel, setSel] = useState(/** @type {Sel|null} */ (null));
  const [sheet, setSheet] = useState(false);
  const [picker, setPicker] = useState(/** @type {{ mode: 'add'|'replace'|'link'|'alt', id: string, sessionId?: string }|null} */ (null));
  const [typeFor, setTypeFor] = useState(/** @type {{ sessionId: string, afterId: string|null }|null} */ (null));
  // Bloc d'exercices passé en « Texte libre » : on demande avant (CP-03).
  const [toText, setToText] = useState(/** @type {{ id: string, names: string[] }|null} */ (null));
  // Fiche « Comment faire ? » de l'élève, vue par le coach (CP-22).
  const [howto, setHowto] = useState(/** @type {import("../../lib/types.js").Item|null} */ (null));
  const [maxes, setMaxes] = useState(false); // copie d'un élève : ses max, pour les charges en « % du max »
  const maxPrograms = useMemo(() => [program], [program]);
  // Après « Ajouter une séance », la page bouge : un 2e tap rapide ne doit rien ouvrir d'autre (CP-24).
  const calmUntil = useRef(0);
  const [collapsed, setCollapsed] = useState(() => {
    if (openAt) return new Set(program.sessions.map(s => s.id).filter(id => !openAt.includes(id)));
    // Gros programme : seule la première séance est ouverte au départ.
    const total = program.sessions.reduce((n, s) => n + itemsOf(s).length, 0);
    return new Set(total > 30 ? program.sessions.slice(1).map(s => s.id) : []);
  });

  const issues = useMemo(() => (quiet ? NO_ISSUES : M.reviewDraft(program)), [program, quiet]);
  /** Séance de chaque élément (pour l'empreinte des séances). */
  const nodeSession = useMemo(() => {
    /** @type {Map<string, string>} */
    const m = new Map();
    for (const s of program.sessions) {
      m.set(s.id, s.id);
      for (const b of s.blocks) { m.set(b.id, s.id); for (const it of b.items) m.set(it.id, s.id); }
    }
    return m;
  }, [program]);
  const issueMap = useMemo(() => {
    /** @type {Map<string, string>} */
    const m = new Map();
    for (const x of issues) {
      const id = x.itemId || x.blockId || x.sessionId;
      if (id && !m.has(id)) m.set(id, x.text);
    }
    return m;
  }, [issues]);
  const extKeys = useMemo(() => {
    /** @type {Map<string, string>} */
    const k = new Map();
    /** @param {string} id @param {string} v */
    const add = (id, v) => { const sid = nodeSession.get(id); if (sid) k.set(sid, `${k.get(sid) || ""}${id}:${v}|`); };
    for (const [id, t] of issueMap) add(id, t);
    if (marks) for (const [id, t] of marks) add(id, `m${t}`);
    if (hl) for (const id of hl) add(id, "h");
    if (doubts) for (const [id, t] of doubts) add(id, `d${t}`);
    if (instead) for (const [id, t] of instead) add(id, `i${t}`);
    return k;
  }, [issueMap, marks, hl, doubts, instead, nodeSession]);

  const live = useRef(/** @type {any} */ ({}));
  live.current = { wide, issueMap, marks, hl, program, doubts, onConfirm, instead };

  /** @type {Act} */
  const act = useMemo(() => {
    /** @param {(p: Program) => Program} fn */
    const edit = fn => draft.edit(fn);
    /** @param {string} id */
    const expand = id => setCollapsed(c => { if (!c.has(id)) return c; const x = new Set(c); x.delete(id); return x; });
    /** @param {string} id @param {ScrollLogicalPosition} [block] */
    const scrollTo = (id, block = "nearest") => {
      requestAnimationFrame(() => {
        const root = rootRef.current;
        const el = root ? /** @type {HTMLElement|null} */ (root.querySelector(`[data-node="${cssEscape(id)}"]`)) : null;
        if (el) scrollInto(el, block);
      });
    };
    /** Vrai pendant 400 ms après l'ajout d'une séance : les taps suivants sont ignorés. */
    const calm = () => Date.now() < calmUntil.current;
    /** @param {Sel["kind"]} kind @param {string} id */
    const select = (kind, id) => {
      if (calm()) return;
      setSel({ kind, id });
      if (!live.current.wide) setSheet(true);
    };
    /** Sélectionne un élément d'après son id (séance, bloc ou exercice) et l'amène à l'écran. @param {string} id */
    const reveal = id => {
      const path = M.findPath(draft.get(), id);
      if (!path) return;
      expand(path.session.id);
      const kind = path.item ? "item" : path.block ? "block" : "session";
      select(kind, id);
      scrollTo(id);
    };
    /** Amène un élément au milieu de l'écran (séance dépliée), sans l'ouvrir. @param {string} id */
    const show = id => {
      const path = M.findPath(draft.get(), id);
      if (!path) return;
      expand(path.session.id);
      scrollTo(id, "center");
    };
    /** Si l'élément sélectionné disparaît, on referme. */
    const dropSel = () => {
      setSel(s => (s && s.kind !== "program" && !M.findPath(draft.get(), s.id) ? null : s));
    };
    return {
      select, reveal, show,
      toggle: id => { if (calm()) return; haptic("tick"); setCollapsed(c => { const x = new Set(c); if (x.has(id)) x.delete(id); else x.add(id); return x; }); },
      patchProgram: patch => edit(p => M.patchProgram(p, patch)),

      patchSession: (id, patch) => edit(p => M.patchSession(p, id, patch)),
      moveSession: (id, dir) => { haptic("tick"); edit(p => M.moveSession(p, id, dir)); scrollTo(id); },
      duplicateSession: id => {
        let nid = null;
        edit(p => { const r = M.duplicateSession(p, id); nid = r.id; return r.program; });
        if (nid) { haptic("success"); toast("Séance dupliquée."); expand(nid); select("session", nid); scrollTo(nid); }
      },
      removeSession: async id => {
        const path = M.findPath(draft.get(), id);
        if (!path) return;
        const n = itemsOf(path.session).length;
        const ok = await confirm({
          title: `Supprimer ${path.session.name} ?`,
          text: n ? `${plural(n, "exercice")} ${n > 1 ? "seront retirés" : "sera retiré"} de ce programme. Rien n'est enregistré tant que tu n'as pas validé.` : "Elle est vide.",
          confirmLabel: "Supprimer", danger: true,
        });
        if (!ok) return;
        edit(p => M.removeSession(p, id));
        haptic("warn");
        setSheet(false); dropSel();
      },
      addSession: () => {
        if (calm()) return;
        let nid = null;
        edit(p => { const r = M.addSession(p); nid = r.id; return r.program; });
        if (nid) { calmUntil.current = Date.now() + 400; haptic("tap"); expand(nid); setSel({ kind: "session", id: nid }); scrollTo(nid, "start"); }
      },

      patchBlock: (id, patch) => edit(p => M.patchBlock(p, id, patch)),
      moveBlock: (id, dir) => { haptic("tick"); edit(p => M.moveBlock(p, id, dir)); scrollTo(id); },
      placeBlock: (id, end) => { haptic("tick"); edit(p => M.moveBlockTo(p, id, end)); scrollTo(id); },
      duplicateBlock: id => {
        let nid = null;
        edit(p => { const r = M.duplicateBlock(p, id); nid = r.id; return r.program; });
        if (nid) { haptic("success"); toast("Bloc dupliqué."); select("block", nid); scrollTo(nid); }
      },
      removeBlock: async id => {
        const path = M.findPath(draft.get(), id);
        if (!path || !path.block) return;
        const n = path.block.items.length;
        if (n || (path.block.text || "").trim()) {
          const ok = await confirm({
            title: path.block.type === "texte" ? "Supprimer cette consigne ?" : "Supprimer ce bloc ?",
            text: n ? `${plural(n, "exercice")} ${n > 1 ? "seront retirés" : "sera retiré"}.` : "Le texte sera retiré.",
            confirmLabel: "Supprimer", danger: true,
          });
          if (!ok) return;
        }
        edit(p => M.removeBlock(p, id));
        haptic("warn");
        setSheet(false); dropSel();
      },
      setBlockType: (id, type) => {
        const path = M.findPath(draft.get(), id);
        const b = path && path.block;
        if (type === "texte" && b && b.type !== "texte" && b.items.length) { setToText({ id, names: b.items.map(it => it.name) }); return; }
        edit(p => M.setBlockType(p, id, type));
      },
      addBlock: (sessionId, afterId) => { if (!calm()) setTypeFor({ sessionId, afterId }); },

      patchItem: (id, patch) => edit(p => M.patchItem(p, id, patch)),
      moveItem: (id, dir) => { haptic("tick"); edit(p => M.moveItem(p, id, dir)); scrollTo(id); },
      duplicateItem: id => {
        let nid = null;
        edit(p => { const r = M.duplicateItem(p, id); nid = r.id; return r.program; });
        if (nid) { haptic("success"); toast("Exercice dupliqué."); select("item", nid); scrollTo(nid); }
      },
      removeItem: id => {
        const path = M.findPath(draft.get(), id);
        if (!path || !path.item || !path.block) return;
        const { item, block, i } = path;
        edit(p => M.removeItem(p, id));
        haptic("warn");
        setSheet(false); dropSel();
        toast(`${item.name} retiré.`, {
          undo: () => {
            const r = M.insertItemAt(draft.get(), block.id, i, item);
            if (!r) return false;
            draft.set(r);
            return true;
          },
        });
      },
      addItem: blockId => { if (!calm()) setPicker({ mode: "add", id: blockId }); },
      // À la fin de la séance : dans son dernier bloc de séries, sinon dans un nouveau (créé avec l'exercice choisi).
      addExercise: sessionId => {
        const s = draft.get().sessions.find(x => x.id === sessionId);
        if (!s || calm()) return;
        const end = s.blocks[s.blocks.length - 1];
        setPicker({ mode: "add", id: end && end.type === "series" ? end.id : "", sessionId });
      },
      pickExercise: (mode, itemId) => setPicker({ mode, id: itemId }),

      issueOf: id => live.current.issueMap.get(id) || "",
      markOf: id => (live.current.marks && live.current.marks.get(id)) || "",
      insteadOf: id => (live.current.instead && live.current.instead.get(id)) || "",
      isHl: id => !!(live.current.hl && live.current.hl.has(id)),
      doubtOf: id => (live.current.doubts && live.current.doubts.get(id)) || "",
      confirmLink: id => { if (live.current.onConfirm) live.current.onConfirm(id); },
      howto: item => { haptic("tap"); setHowto(item); },
      maxes: () => { haptic("tap"); setMaxes(true); },
    };
  }, []);

  // Choix d'un exercice (ajout, remplacement, liaison, alternative)
  /** @param {{ exerciseId?: string, name?: string }} what */
  const onPick = what => {
    const pk = picker;
    if (!pk) return;
    setPicker(null);
    if (pk.mode === "add") {
      const path = pk.id ? M.findPath(draft.get(), pk.id) : null, sid = path ? path.session.id : pk.id ? "" : pk.sessionId || "";
      if (!sid || (pk.id && !(path && path.block))) return;
      const item = M.makeItem(what, path && path.block ? path.block.type : "series");
      draft.edit(p => {
        if (pk.id) return M.addItem(p, pk.id, item);
        const r = M.addBlock(p, sid, "series");
        return r.id ? M.addItem(r.program, r.id, item) : p;
      });
      haptic("success");
      expand(sid);
      // Laisse la feuille de choix se fermer avant d'ouvrir l'exercice.
      setTimeout(() => act.reveal(item.id), 60);
      return;
    }
    const path = M.findPath(draft.get(), pk.id);
    if (!path || !path.item) return;
    const it = path.item;
    const ex = getExercise(what.exerciseId);
    if (pk.mode === "replace") {
      if (!ex && !what.name) return;
      const next = M.swapItem(it, what, path.block ? path.block.type : "series");
      draft.edit(p => M.putItem(p, next));
      toast(`Exercice changé, avec ses réglages de départ.${it.note ? " La note de l'ancien est retirée." : ""}`, {
        undo: () => { if (!M.findPath(draft.get(), it.id)) return false; draft.set(M.putItem(draft.get(), it)); return true; },
      });
    } else if (pk.mode === "link" && ex) {
      act.patchItem(it.id, { exerciseId: ex.id });
    } else if (pk.mode === "alt" && ex) {
      const alts = Array.isArray(it.alternatives) ? it.alternatives : [];
      if (!alts.includes(ex.id) && ex.id !== it.exerciseId) act.patchItem(it.id, { alternatives: [...alts, ex.id].slice(0, 10) });
    }
    haptic("tick");
  };
  /** @param {string} id */
  function expand(id) { setCollapsed(c => { if (!c.has(id)) return c; const x = new Set(c); x.delete(id); return x; }); }

  /** @param {Block["type"]} type @param {boolean} [top] en haut de la séance (CP-34) */
  const onType = (type, top = false) => {
    const tf = typeFor;
    if (!tf) return;
    setTypeFor(null);
    let nid = null;
    draft.edit(p => { const r = M.addBlock(p, tf.sessionId, type, top ? { first: true } : { afterId: tf.afterId }); nid = r.id; return r.program; });
    if (!nid) return;
    const id = /** @type {string} */ (nid);
    expand(tf.sessionId);
    if (type === "texte") setTimeout(() => act.reveal(id), 60);
    else setTimeout(() => setPicker({ mode: "add", id }), 60);
  };

  /** Consigne ajoutée au-dessus du bloc, qui garde ses exercices ; elle s'ouvre pour être écrite. */
  const textAbove = () => {
    const tt = toText;
    if (!tt) return;
    setToText(null);
    let nid = null;
    draft.edit(p => { const r = M.addTextAbove(p, tt.id); nid = r.id; return r.program; });
    if (!nid) return;
    const id = /** @type {string} */ (nid);
    setTimeout(() => act.reveal(id), 60);
  };
  /** Bloc remplacé par une consigne : ses exercices sont retirés (« Annuler » dans le toast les remet). */
  const textReplace = () => {
    const tt = toText;
    if (!tt) return;
    setToText(null);
    const path = M.findPath(draft.get(), tt.id);
    const old = path && path.block;
    if (!old) return;
    draft.edit(p => M.setBlockType(p, tt.id, "texte"));
    const n = old.items.length;
    toast(`${plural(n, "exercice")} ${n > 1 ? "retirés" : "retiré"} : le bloc devient une consigne.`, {
      undo: () => {
        const cur = draft.get();
        if (!M.findPath(cur, old.id)) return false;
        draft.set(M.patchBlock(cur, old.id, { type: old.type, items: old.items, rounds: old.rounds ?? null, minutes: old.minutes ?? null,
          restSec: old.restSec ?? null, text: old.text ?? null }));
        return true;
      },
    });
  };

  // La sélection disparaît (élément retiré, annulation) : on ferme la feuille.
  const selPath = sel && sel.kind !== "program" ? M.findPath(program, sel.id) : null;
  const selValid = !!sel && (sel.kind === "program" || !!selPath);
  useEffect(() => { if (sel && !selValid) { setSel(null); setSheet(false); } }, [selValid]);

  const pickerItem = picker && picker.mode !== "add" ? M.findPath(program, picker.id)?.item : null;
  const pickerTitle = !picker ? "" : picker.mode === "add" ? "Ajouter un exercice" : picker.mode === "replace" ? "Changer d'exercice"
    : picker.mode === "link" ? "Relier à la bibliothèque" : "Ajouter une alternative";
  const exclude = picker && picker.mode === "alt" && pickerItem
    ? [pickerItem.exerciseId || "", ...(pickerItem.alternatives || [])].filter(Boolean) : EMPTY;

  const narrowSheet = !wide && sheet && selValid && sel;
  const sheets = html`
    <${Sheet} open=${!!narrowSheet} onClose=${() => setSheet(false)} title=${sel && selValid ? panelTitle(program, sel) : ""}
      size=${sel && (sel.kind === "item" || sel.kind === "program") ? "full" : "auto"}
      footer=${html`<${Button} kind="primary" block onClick=${() => setSheet(false)}>Terminé<//>`}>
      ${narrowSheet && html`<${NodePanel} program=${program} sel=${sel} act=${act} wide=${false} />`}
    <//>
    <${ExercisePicker} open=${!!picker} onClose=${() => setPicker(null)} title=${pickerTitle} onPick=${onPick}
      allowFree=${!!picker && (picker.mode === "add" || picker.mode === "replace")} exclude=${exclude}
      initial=${picker && picker.mode === "link" && pickerItem ? pickerItem.name : ""} />
    <${BlockTypePicker} open=${!!typeFor} onClose=${() => setTypeFor(null)} onPick=${onType} canTop=${!!typeFor && !!typeFor.afterId} />
    <${TextBlockSheet} open=${!!toText} onClose=${() => setToText(null)} names=${toText ? toText.names : EMPTY}
      onAbove=${textAbove} onReplace=${textReplace} />
    ${maxes && program.clientId && html`<${MaxSheet} onClose=${() => setMaxes(false)} clientId=${program.clientId} programs=${maxPrograms} />`}
    <${HowToPreview} item=${howto} onClose=${() => setHowto(null)} />`;

  /** Flèches haut / bas pour passer d'une rangée du plan à l'autre (clavier). @param {KeyboardEvent} e */
  const onPlanKey = e => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const t = /** @type {HTMLElement} */ (e.target);
    if (!t || !t.matches || !t.matches("[data-nav]")) return;
    const root = rootRef.current;
    if (!root) return;
    const all = /** @type {HTMLElement[]} */ ([...root.querySelectorAll("[data-nav]")]);
    const i = all.indexOf(t);
    const next = all[i + (e.key === "ArrowDown" ? 1 : -1)];
    if (next) { e.preventDefault(); next.focus(); }
  };

  const selSession = selPath ? selPath.session.id : "";
  return {
    act, sel: selValid ? sel : null, setSel, issues, sheets, onPlanKey,
    planProps: {
      program, act, selId: sel && selValid ? sel.id : "", selSession,
      open: (/** @type {string} */ id) => !collapsed.has(id), extKeys,
    },
  };
}
/** @type {string[]} */
const EMPTY = [];
/** @type {import("./editor-model.js").Issue[]} */
const NO_ISSUES = [];

/** @param {string} s */
function cssEscape(s) {
  try { return CSS.escape(s); } catch { return s.replace(/["\\]/g, "\\$&"); }
}
