// @ts-check
// Placement des toasts : juste au-dessus des barres du bas de l'écran (zone de saisie de l'assistant, barre
// d'enregistrement de l'éditeur, dock de séance), jamais sous une barre d'une autre vue ou d'une feuille.
import { test } from "node:test";
import assert from "node:assert/strict";
import { toastClearance, toastLift, toastTop, leavingToasts } from "../../src/ui/screen.js";

/** @param {number} top @param {number} bottom @param {number} [width] */
const rect = (top, bottom, width = 393) => ({ top, bottom, height: bottom - top, width, left: 0, right: width });
/** Écran 393 × 852 avec ses barres. @param {{ top: number, bottom: number, width?: number, sheet?: boolean, other?: boolean }[]} bars */
function screenWith(bars) {
  /** @type {any} */
  const screen = { getBoundingClientRect: () => rect(0, 852) };
  const els = bars.map(b => ({
    getBoundingClientRect: () => rect(b.top, b.bottom, b.width ?? 393),
    closest: (/** @type {string} */ sel) => (sel === ".screen" ? (b.other ? {} : screen) : sel === ".sheet" ? (b.sheet ? {} : null) : null),
  }));
  screen.querySelectorAll = () => els;
  return /** @type {any} */ ({ parentElement: screen });
}

test("toast posé 10 px au-dessus de la barre du bas la plus haute", () => {
  assert.equal(toastClearance(screenWith([{ top: 729, bottom: 790 }])), 852 - 729 + 10);
  assert.equal(toastClearance(screenWith([{ top: 779, bottom: 852 }, { top: 700, bottom: 760 }])), 852 - 700 + 10);
});

test("rien à éviter : placement par défaut (barre d'onglets)", () => {
  assert.equal(toastClearance(screenWith([])), 0);
  assert.equal(toastClearance(screenWith([{ top: 100, bottom: 160 }])), 0, "barre dans la moitié haute : pas une barre du bas");
  assert.equal(toastClearance(screenWith([{ top: 729, bottom: 790, width: 0 }])), 0, "barre cachée");
  assert.equal(toastClearance(screenWith([{ top: 729, bottom: 790, sheet: true }])), 0, "barre d'une feuille : la feuille passe devant");
  assert.equal(toastClearance(screenWith([{ top: 729, bottom: 790, other: true }])), 0, "barre d'un autre écran (présentation)");
  assert.equal(toastClearance(/** @type {any} */ ({ parentElement: null })), 0);
});

test("séance en cours : le toast se pose 8 px sous l'en-tête marqué, jamais sur la carte de série (EQ-14)", () => {
  /** @param {{ top: number, bottom: number, width?: number, sheet?: boolean }[]} heads @param {boolean} [sheetOpen] */
  const withHeads = (heads, sheetOpen = false) => {
    const box = screenWith(heads);
    box.parentElement.querySelector = (/** @type {string} */ sel) => (sel === ".sheet:not(.gone)" && sheetOpen ? {} : null);
    return box;
  };
  assert.equal(toastTop(withHeads([{ top: 0, bottom: 104 }])), 104 + 8);
  assert.equal(toastTop(withHeads([])), 0, "rien de marqué : placement habituel au-dessus des barres du bas");
  assert.equal(toastTop(withHeads([{ top: 0, bottom: 104 }], true)), 0, "feuille ouverte : sa propre règle");
  assert.equal(toastTop(withHeads([{ top: 0, bottom: 104, width: 0 }])), 0, "en-tête caché");
  assert.equal(toastTop(withHeads([{ top: 500, bottom: 560 }])), 0, "pas un en-tête : dans la moitié basse");
  assert.equal(toastTop(/** @type {any} */ ({ parentElement: null })), 0);
});

/* ---------- Un message reste en bas de l'écran (RC1-24), sans jamais couvrir un bouton principal (NC-03) ---------- */
/** Place d'un message de 52 px (« Annuler » à droite), au-dessus des onglets. @param {{ top: number, bottom: number, primary?: boolean }[]} under ce qu'il y a dessous */
function liftOver(under) {
  /** @type {any} */
  const screen = { getBoundingClientRect: () => rect(0, 852) };
  const els = under.map(u => ({ getBoundingClientRect: () => rect(u.top, u.bottom), closest: (/** @type {string} */ sel) => (sel === ".screen" ? screen : null), matches: () => !!u.primary, parentElement: screen }));
  screen.querySelectorAll = () => els;
  const bubble = { getBoundingClientRect: () => ({ ...rect(728, 780), left: 24, right: 369, width: 345 }) }, undo = { getBoundingClientRect: () => ({ ...rect(732, 776), left: 280, right: 365, width: 85 }) };
  const box = /** @type {any} */ ({ parentElement: screen, children: [bubble], contains: () => false, querySelectorAll: () => [undo], getBoundingClientRect: () => rect(728, 780) });
  const g = /** @type {any} */ (globalThis), old = g.getComputedStyle;
  g.getComputedStyle = () => ({ overflowX: "visible", overflowY: "visible" });
  try { return toastLift(box, 72); } finally { if (old) g.getComputedStyle = old; else delete g.getComputedStyle; }
}

test("un message reste en bas de l'écran : une liste de lignes ne le fait pas remonter au milieu", () => {
  const rows = Array.from({ length: 9 }, (_, i) => ({ top: 440 + i * 40, bottom: 480 + i * 40 })), above = [{ top: 200, bottom: 380 }];
  assert.equal(liftOver([]), 72);
  assert.equal(liftOver([...above, ...rows]), 72, "le trou entre deux listes (380 à 440) n'est plus sa place");
  assert.equal(liftOver([{ top: 740, bottom: 780 }]), 72 + 44, "une ligne seule : il se pose juste au-dessus");
});

test("un bouton principal n'est jamais couvert, même s'il faut monter", () => {
  assert.equal(liftOver([{ top: 700, bottom: 750, primary: true }]), 160, "852 − (700 − 6), au pas de 4");
  const high = liftOver([{ top: 450, bottom: 780, primary: true }]);
  assert.ok(852 - high <= 450 - 6, `le bas du message est à ${852 - high}`);
});

/* ---------- Barres collées en bas trouvées sans être déclarées (règle générale) ---------- */
/**
 * Écran 393 × 852 sondable : `elementsFromPoint` renvoie tous les éléments sous le point, les plus profonds d'abord.
 * @param {{ cls: string, top: number, bottom: number, position?: string, bottom0?: boolean, parent?: string }[]} spec
 */
function probedScreen(spec) {
  /** @type {any} */
  const screen = { cls: "screen", getBoundingClientRect: () => rect(0, 852), parentElement: null };
  /** @type {Record<string, any>} */
  const byCls = { screen };
  const els = spec.map(s => {
    const el = /** @type {any} */ ({
      cls: s.cls, style: { position: s.position || "static", bottom: s.bottom0 ? "0px" : "auto" },
      getBoundingClientRect: () => rect(s.top, s.bottom),
      matches: (/** @type {string} */ sel) => sel.split(",").some(x => x.trim() === `.${s.cls}`),
      closest: (/** @type {string} */ sel) => (sel === ".screen" ? screen : null),
    });
    byCls[s.cls] = el;
    return el;
  });
  spec.forEach((s, i) => { els[i].parentElement = byCls[s.parent || "screen"]; });
  const depth = (/** @type {any} */ e) => { let d = 0; for (let x = e; x && x !== screen; x = x.parentElement) d++; return d; };
  screen.querySelectorAll = () => [];
  screen.querySelector = (/** @type {string} */ sel) => (sel === ".tabbar" ? byCls.tabbar || null : null);
  screen.ownerDocument = {
    elementsFromPoint: (/** @type {number} */ _x, /** @type {number} */ y) => {
      const under = els.filter(e => { const r = e.getBoundingClientRect(); return y >= r.top && y < r.bottom; });
      return [...under.sort((a, b) => depth(b) - depth(a)), screen];
    },
  };
  return /** @type {any} */ ({ parentElement: screen });
}
/** @param {() => void} fn */
function withStyles(fn) {
  const g = /** @type {any} */ (globalThis), old = g.getComputedStyle;
  g.getComputedStyle = (/** @type {any} */ e) => e.style;
  try { fn(); } finally { if (old) g.getComputedStyle = old; else delete g.getComputedStyle; }
}

test("barre d'action collée en bas, non déclarée (ex. « Enregistrer » de l'éditeur) : le toast passe au-dessus", () => {
  withStyles(() => {
    const box = probedScreen([
      { cls: "scroll", top: 52, bottom: 790 },
      { cls: "editor-bar", top: 720, bottom: 790, position: "sticky", bottom0: true, parent: "scroll" },
      { cls: "save", top: 730, bottom: 780, parent: "editor-bar" },
      { cls: "tabbar", top: 790, bottom: 852 },
    ]);
    assert.equal(toastClearance(box), 852 - 720 + 10);
  });
});

test("barre fixe d'une séance en cours : le toast passe au-dessus ; écran sans barre : placement par défaut", () => {
  withStyles(() => {
    const dock = probedScreen([
      { cls: "page", top: 0, bottom: 852 },
      { cls: "dock", top: 770, bottom: 852, position: "fixed", bottom0: true, parent: "page" },
    ]);
    assert.equal(toastClearance(dock), 852 - 770 + 10);
    const plain = probedScreen([
      { cls: "scroll", top: 52, bottom: 790 },
      { cls: "card", top: 600, bottom: 789, parent: "scroll" },
      { cls: "tabbar", top: 790, bottom: 852 },
    ]);
    assert.equal(toastClearance(plain), 0);
  });
});

test("pas des barres : en-tête collé en haut, calque plein écran, le toast lui-même", () => {
  withStyles(() => {
    const box = probedScreen([
      { cls: "scroll", top: 52, bottom: 790 },
      { cls: "day-head", top: 740, bottom: 780, position: "sticky", parent: "scroll" }, // collé par le haut (bottom: auto)
      { cls: "overlay", top: 0, bottom: 852, position: "fixed", bottom0: true }, // plein écran : pas une barre
      { cls: "toasts", top: 720, bottom: 790, position: "absolute", bottom0: true },
      { cls: "toast", top: 730, bottom: 780, parent: "toasts" },
      { cls: "tabbar", top: 790, bottom: 852 },
    ]);
    assert.equal(toastClearance(box), 0);
  });
});

/* ---------- Changement d'écran : le toast de l'écran d'avant se ferme (EQ-21) ---------- */
test("changement d'écran : restent seulement les toasts lancés par le geste qui a changé l'écran", () => {
  const forme = { id: "forme", born: 10_000 }; // forme notée…
  const gesture = 10_800; // … puis « Commencer », 0,8 s après
  const saved = { id: "saved", born: 10_810 }; // toast lancé par ce même geste (« Séance enregistrée », puis navigation)
  assert.deepEqual(leavingToasts([forme, saved], 10_850, gesture).map(t => t.id), ["saved"]);
  assert.deepEqual(leavingToasts([forme], 10_850, gesture), [], "le toast de forme ne suit pas l'élève dans la séance");
  // Navigation sans geste dans la page (retour du navigateur) : un toast tout récent reste, un ancien se ferme.
  assert.deepEqual(leavingToasts([forme], 10_500, 0).map(t => t.id), ["forme"]);
  assert.deepEqual(leavingToasts([forme], 12_000, 0), []);
});
