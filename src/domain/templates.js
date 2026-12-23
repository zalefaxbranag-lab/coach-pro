// @ts-check
/**
 * Modèles de programmes intégrés (bibliothèque). Version 1, updatedAt 0, source « bibliothèque ».
 * Les ids des séances, blocs et exercices sont stables et dérivés de la position :
 * « tpl-…-s1 », « tpl-…-s1-b2 », « tpl-…-s1-b2-i3 ».
 */
import { getExercise } from "./exercises.js";

/** @typedef {import("../lib/types.js").Program} Program */
/** @typedef {import("../lib/types.js").Session} Session */
/** @typedef {import("../lib/types.js").Block} Block */
/** @typedef {import("../lib/types.js").Item} Item */
/** @typedef {Omit<Item, "id">} ItemDraft */
/** @typedef {Omit<Block, "id"|"items"> & { items: ItemDraft[] }} BlockDraft */
/** @typedef {Omit<Session, "id"|"blocks"> & { blocks: BlockDraft[] }} SessionDraft */

/**
 * Exercice de séance (nom et alternatives repris de la bibliothèque).
 * @param {string} exId
 * @param {Partial<ItemDraft>} [p]
 * @returns {ItemDraft}
 */
function it(exId, p = {}) {
  const ex = getExercise(exId);
  return { exerciseId: exId, name: ex ? ex.name : exId, ...p, alternatives: p.alternatives || (ex ? ex.alternatives.slice(0, 3) : []) };
}
/** @param {[number, number]} reps @param {number} sets @param {Partial<ItemDraft>} [p] */
const R = (sets, reps, p = {}) => ({ sets, reps, ...p });
/**
 * @param {Block["type"]} type
 * @param {Partial<Omit<Block, "id"|"items"|"type">>} opts
 * @param {ItemDraft[]} items
 * @returns {BlockDraft}
 */
const blk = (type, opts, items) => ({ type, ...opts, items });
/**
 * @param {string} name @param {string} focus @param {BlockDraft[]} blocks @param {string} [notes]
 * @returns {SessionDraft}
 */
const ses = (name, focus, blocks, notes) => (notes ? { name, focus, blocks, notes } : { name, focus, blocks });
/** @param {string} text @returns {BlockDraft} */
const txt = text => ({ type: "texte", text, items: [] });

/**
 * Quatre semaines de force, trois séances par semaine, une séance par semaine du cycle (comme un document importé
 * « S1 : 70 %, S2 : 77,5 % » : `splitByWeek`) : 70, 77,5 puis 85 % du max, et une semaine allégée à 60 %.
 * @returns {SessionDraft[]}
 */
function forceWeeks() {
  const weeks = [{ pct: 70, sets: 5, reps: 5 }, { pct: 77.5, sets: 5, reps: 4 }, { pct: 85, sets: 4, reps: 3 }, { pct: 60, sets: 3, reps: 5, light: true }];
  const warm = () => txt("Échauffement : 5 min de vélo, puis monte par paliers : barre seule × 8, puis deux ou trois séries légères.");
  return weeks.flatMap((w, k) => {
    /** @param {number} d écart de pourcentage avec le mouvement principal @param {number} rest */
    const main = (d, rest) => R(w.sets, [w.reps, w.reps], { pct: w.pct + d, restSec: rest });
    const side = w.light ? 2 : 3;
    const name = (/** @type {string} */ l) => `Séance ${l} · semaine ${k + 1}${w.light ? " (allégée)" : ""}`;
    return [
      ses(name("A"), "Squat · développé couché", [warm(), blk("series", {}, [it("squat", main(0, 180)), it("developpe-couche", main(0, 180)), it("rowing-barre", R(side, [6, 8], { rir: 2, restSec: 120 }))]),
        blk("series", {}, [it("gainage-planche", { sets: side, sec: 45, restSec: 60 })])]),
      ses(name("B"), "Soulevé de terre · développé militaire", [warm(), blk("series", {}, [it("souleve-de-terre", main(0, 180)), it("developpe-militaire", main(0, 150)), it("tractions", R(side, [5, 8], { rir: 2, restSec: 150 }))]),
        blk("series", {}, [it("gainage-lateral", { sets: side, sec: 30, restSec: 45, note: PAR_COTE })])]),
      ses(name("C"), "Squat plus léger · développé couché", [warm(), blk("series", {}, [it("squat", main(-10, 150)), it("developpe-couche", main(-5, 150)), it("hip-thrust", R(side, [6, 8], { rir: 2, restSec: 120 }))]),
        blk("series", {}, [it("dips", R(side, [6, 10], { rir: 2, restSec: 90 }))])]),
    ];
  });
}

/**
 * Assemble un modèle et attribue les ids stables.
 * @param {string} id
 * @param {Omit<Program, "id"|"sessions"|"version"|"updatedAt"|"source">} fields
 * @param {SessionDraft[]} sessions
 * @returns {Program}
 */
function tpl(id, fields, sessions) {
  return {
    id,
    ...fields,
    sessions: sessions.map((s, i) => {
      const sid = `${id}-s${i + 1}`;
      return {
        ...s,
        id: sid,
        blocks: s.blocks.map((b, k) => {
          const bid = `${sid}-b${k + 1}`;
          return { ...b, id: bid, items: b.items.map((x, j) => ({ id: `${bid}-i${j + 1}`, ...x })) };
        }),
      };
    }),
    version: 1,
    updatedAt: 0,
    source: { kind: "bibliotheque" },
  };
}

const PAR_JAMBE = "Par jambe.";
const PAR_COTE = "Par côté.";
const PAR_BRAS = "Par bras.";

/** @type {Program[]} */
export const TEMPLATES = [
  /* ——— 1. Full body débutant ——— */
  tpl(
    "tpl-fullbody-debutant",
    {
      name: "Full body débutant",
      goal: "remise_en_forme",
      level: "essentiel",
      schedule: { mode: "fixe", days: [1, 3, 5] },
      weeks: 8,
      notes:
        "Trois séances par semaine, avec un jour de repos entre deux. Arrête chaque série quand tu pourrais encore " +
        "faire 2 ou 3 répétitions : c'est un effort, jamais une souffrance. Quand il est temps d'ajouter un peu de poids, " +
        "l'app te le propose.",
    },
    [
      ses("Séance A", "Corps entier", [
        blk("mobilite", { minutes: 5 }, [it("cercles-epaules", R(1, [10, 10])), it("mobilite-hanches", R(1, [6, 6], { note: PAR_COTE })), it("squat-pdc", R(1, [10, 10]))]),
        blk("series", {}, [
          it("squat-goblet", R(3, [10, 12], { restSec: 90 })),
          it("pompes-inclinees", R(3, [8, 12], { restSec: 90 })),
          it("tirage-horizontal", R(3, [10, 12], { restSec: 90 })),
          it("pont-fessier", R(3, [12, 15], { restSec: 60 })),
          it("gainage-planche", { sets: 3, sec: 20, restSec: 45 }),
        ]),
      ], "La première semaine sert à trouver tes charges. Commence léger."),
      ses("Séance B", "Corps entier", [
        blk("mobilite", { minutes: 5 }, [it("chat-vache", R(1, [8, 8])), it("mobilite-chevilles", R(1, [8, 8], { note: PAR_COTE })), it("cercles-epaules", R(1, [10, 10]))]),
        blk("series", {}, [
          it("presse-cuisses", R(3, [10, 12], { restSec: 90 })),
          it("developpe-couche-halteres", R(3, [10, 12], { restSec: 90 })),
          it("tirage-vertical", R(3, [10, 12], { restSec: 90 })),
          it("fentes-arriere", R(2, [8, 10], { restSec: 60, note: PAR_JAMBE })),
          it("dead-bug", R(3, [8, 10], { restSec: 45, note: PAR_COTE })),
        ]),
      ]),
      ses("Séance C", "Corps entier", [
        blk("mobilite", { minutes: 5 }, [it("rotation-thoracique", R(1, [6, 6], { note: PAR_COTE })), it("mobilite-hanches", R(1, [6, 6], { note: PAR_COTE })), it("squat-pdc", R(1, [10, 10]))]),
        blk("series", {}, [
          it("sdt-roumain-halteres", R(3, [10, 12], { restSec: 90 })),
          it("developpe-epaules-halteres", R(3, [10, 12], { restSec: 90 })),
          it("rowing-haltere", R(3, [10, 12], { restSec: 60, note: PAR_BRAS })),
          it("step-up", R(2, [8, 10], { restSec: 60, note: PAR_JAMBE })),
          it("gainage-lateral", { sets: 2, sec: 20, restSec: 30, note: PAR_COTE }),
        ]),
        blk("series", {}, [it("velo", { sec: 600, note: "Retour au calme, allure facile." })]),
      ]),
    ]
  ),

  /* ——— 2. Reprise en douceur ——— */
  tpl(
    "tpl-reprise-douce",
    {
      name: "Reprise en douceur",
      goal: "sante_bien_etre",
      level: "essentiel",
      schedule: { mode: "souple", perWeek: 2 },
      weeks: 8,
      notes:
        "Pour reprendre en douceur après une longue pause, à tout âge, y compris après 50 ans. " +
        "Deux séances par semaine, à ton rythme. Tu dois pouvoir parler pendant l'effort. " +
        "Si une gêne apparaît, arrête l'exercice et touche « J'ai mal » : la séance s'adapte. Marche aussi les autres jours.",
    },
    [
      ses("Séance 1", "Mobilité et renforcement léger", [
        blk("mobilite", { minutes: 8 }, [
          it("cercles-epaules", R(1, [10, 10])),
          it("chat-vache", R(1, [8, 8])),
          it("mobilite-hanches", R(1, [6, 6], { note: PAR_COTE })),
          it("mobilite-chevilles", R(1, [8, 8], { note: PAR_COTE })),
        ]),
        blk("series", {}, [
          it("assis-debout", R(2, [8, 10], { restSec: 60, note: "Avec une chaise stable, contre un mur." })),
          it("pompes-murales", R(2, [8, 10], { restSec: 60 })),
          it("rowing-elastique", R(2, [10, 12], { restSec: 60 })),
          it("pont-fessier", R(2, [10, 12], { restSec: 60 })),
          it("equilibre-une-jambe", { sets: 2, sec: 20, restSec: 30, note: "Par jambe, près d'un appui." }),
        ]),
        blk("series", {}, [it("marche-rapide", { sec: 900, note: "Allure confortable : tu peux parler." })]),
      ], "Prends ton temps entre les exercices. Bois un peu d'eau."),
      ses("Séance 2", "Équilibre et marche", [
        blk("mobilite", { minutes: 6 }, [
          it("rotation-thoracique", R(1, [6, 6], { note: PAR_COTE })),
          it("glissements-muraux", R(1, [8, 8])),
          it("etirement-mollets", { sets: 1, sec: 30, note: PAR_COTE }),
        ]),
        blk("circuit", { rounds: 2, restSec: 90 }, [
          it("step-up", R(1, [8, 8], { note: "Par jambe, sur une marche basse." })),
          it("gainage-planche-genoux", { sec: 20 }),
          it("abduction-allongee", R(1, [10, 10], { note: PAR_COTE })),
          it("marche-talon-pointe", { m: 10 }),
        ]),
        blk("series", {}, [it("marche-rapide", { sec: 1200, note: "Dehors si tu peux." })]),
        blk("mobilite", {}, [it("respiration", { sets: 1, sec: 120 })]),
      ]),
    ]
  ),

  /* ——— 3. Haut / Bas ——— */
  tpl(
    "tpl-haut-bas",
    {
      name: "Haut / Bas",
      goal: "prise_de_muscle",
      level: "complet",
      schedule: { mode: "fixe", days: [1, 2, 4, 5] },
      weeks: 10,
      notes:
        "Quatre séances : deux pour le haut du corps, deux pour le bas. Ajoute de la charge quand toutes les séries " +
        "atteignent le haut de la fourchette. Dors au moins 7 heures : c'est là que tu progresses.",
    },
    [
      ses("Haut A", "Haut du corps · lourd", [
        blk("mobilite", { minutes: 5 }, [it("cercles-epaules", R(1, [10, 10])), it("ecarte-elastique", R(2, [15, 15]))]),
        blk("series", {}, [
          it("developpe-couche", R(4, [6, 8], { restSec: 150 })),
          it("rowing-barre", R(4, [8, 10], { restSec: 120 })),
          it("developpe-epaules-halteres", R(3, [8, 10], { restSec: 90 })),
          it("tirage-vertical", R(3, [10, 12], { restSec: 90 })),
        ]),
        blk("superset", { rounds: 3, restSec: 60 }, [it("curl-halteres", R(1, [10, 12])), it("extension-triceps-poulie", R(1, [10, 12]))]),
      ]),
      ses("Bas A", "Bas du corps · lourd", [
        blk("mobilite", { minutes: 5 }, [it("mobilite-hanches", R(1, [6, 6], { note: PAR_COTE })), it("mobilite-chevilles", R(1, [8, 8], { note: PAR_COTE })), it("squat-pdc", R(1, [10, 10]))]),
        blk("series", {}, [
          it("squat", R(4, [6, 8], { restSec: 150 })),
          it("sdt-roumain", R(3, [8, 10], { restSec: 120 })),
          it("presse-cuisses", R(3, [10, 12], { restSec: 90 })),
          it("leg-curl", R(3, [10, 12], { restSec: 60 })),
          it("mollets-debout", R(3, [12, 15], { restSec: 60 })),
        ]),
        blk("series", {}, [it("gainage-planche", { sets: 3, sec: 40, restSec: 45 })]),
      ]),
      ses("Haut B", "Haut du corps · volume", [
        blk("series", {}, [
          it("developpe-incline-halteres", R(4, [8, 12], { restSec: 90 })),
          it("tirage-horizontal", R(4, [10, 12], { restSec: 90 })),
          it("dips", R(3, [8, 12], { restSec: 90 })),
          it("tractions-assistees", R(3, [6, 10], { restSec: 90 })),
        ]),
        blk("superset", { rounds: 3, restSec: 60 }, [it("elevations-laterales", R(1, [12, 15])), it("face-pull", R(1, [12, 15]))]),
        blk("superset", { rounds: 2, restSec: 60 }, [it("curl-marteau", R(1, [10, 12])), it("extension-triceps-nuque", R(1, [10, 12]))]),
      ]),
      ses("Bas B", "Bas du corps · volume", [
        blk("series", {}, [
          it("souleve-de-terre", R(3, [5, 6], { restSec: 180 })),
          it("fentes-bulgares", R(3, [8, 10], { restSec: 90, note: PAR_JAMBE })),
          it("hip-thrust", R(3, [10, 12], { restSec: 90 })),
          it("leg-extension", R(3, [12, 15], { restSec: 60 })),
          it("mollets-assis", R(3, [12, 15], { restSec: 60 })),
        ]),
        blk("series", {}, [it("releve-genoux-suspendu", R(3, [10, 12], { restSec: 60 }))]),
      ]),
    ]
  ),

  /* ——— 4. Sèche (expert) ——— */
  tpl(
    "tpl-seche-expert",
    {
      name: "Sèche",
      goal: "perte_de_poids",
      level: "expert",
      schedule: { mode: "fixe", days: [1, 2, 4, 5, 6] },
      weeks: 12,
      notes:
        "Quatre séances de musculation et une d'intervalles. Le but : garder tes charges pendant la sèche. " +
        "RIR = répétitions gardées en réserve. Tempo = descente, pause en bas, montée, pause en haut (en secondes). " +
        "Vise 8 000 à 10 000 pas par jour.",
    },
    [
      ses("Haut lourd", "Haut du corps · force", [
        txt("Échauffement : 5 min de rameur facile, puis 2 séries légères du premier exercice."),
        blk("series", {}, [
          it("developpe-couche", R(4, [5, 7], { rir: 2, tempo: "3-0-1-0", restSec: 180 })),
          it("tractions", R(4, [6, 8], { rir: 2, restSec: 150 })),
          it("developpe-militaire", R(3, [6, 8], { rir: 2, restSec: 150 })),
          it("rowing-poitrine-appuyee", R(3, [8, 10], { rir: 1, restSec: 120 })),
        ]),
        blk("superset", { rounds: 3, restSec: 60 }, [it("curl-incline", R(1, [10, 12], { rir: 1 })), it("barre-front", R(1, [10, 12], { rir: 1 }))]),
      ]),
      ses("Bas lourd", "Bas du corps · force", [
        txt("Échauffement : 5 min de vélo, puis montée progressive au squat (barre seule, 50 %, 70 %)."),
        blk("series", {}, [
          it("squat", R(4, [5, 7], { rir: 2, tempo: "3-1-1-0", restSec: 180 })),
          it("sdt-roumain", R(3, [6, 8], { rir: 2, tempo: "3-0-1-0", restSec: 150 })),
          it("fentes-bulgares", R(3, [8, 10], { rir: 1, restSec: 90, note: PAR_JAMBE })),
          it("leg-curl", R(3, [10, 12], { rir: 1, tempo: "2-0-1-1", restSec: 75 })),
          it("mollets-debout", R(4, [10, 12], { rir: 1, tempo: "2-2-1-0", restSec: 60 })),
        ]),
      ]),
      ses("Haut volume", "Haut du corps · volume", [
        blk("series", {}, [
          it("developpe-incline-halteres", R(4, [8, 10], { rir: 1, tempo: "3-0-1-0", restSec: 120 })),
          it("tirage-vertical", R(4, [10, 12], { rir: 1, restSec: 90 })),
          it("ecarte-poulie", R(3, [12, 15], { rir: 1, restSec: 60 })),
          it("rowing-haltere", R(3, [10, 12], { rir: 1, restSec: 60, note: PAR_BRAS })),
        ]),
        blk("superset", { rounds: 3, restSec: 60 }, [it("elevations-laterales", R(1, [12, 20], { rir: 0 })), it("reverse-pec-deck", R(1, [12, 15], { rir: 1 }))]),
        blk("superset", { rounds: 3, restSec: 60 }, [it("curl-poulie", R(1, [12, 15], { rir: 1 })), it("extension-triceps-poulie", R(1, [12, 15], { rir: 1 }))]),
      ]),
      ses("Bas volume", "Bas du corps · volume", [
        blk("series", {}, [
          it("presse-cuisses", R(4, [10, 12], { rir: 1, tempo: "3-0-1-0", restSec: 120 })),
          it("hip-thrust", R(4, [8, 10], { rir: 1, restSec: 90 })),
          it("leg-extension", R(3, [12, 15], { rir: 0, restSec: 60 })),
          it("nordic", R(3, [4, 6], { rir: 2, restSec: 90 })),
          it("abduction-machine", R(3, [15, 20], { rir: 1, restSec: 45 })),
        ]),
        blk("circuit", { rounds: 3, restSec: 60 }, [
          it("roue-abdos", R(1, [8, 10])),
          it("pallof", R(1, [10, 12], { note: PAR_COTE })),
          it("gainage-lateral", { sec: 30, note: PAR_COTE }),
        ]),
      ]),
      ses("Intervalles", "Cardio · intervalles", [
        txt("Échauffement : 8 min de vélo, de plus en plus vite."),
        blk("intervalles", { rounds: 10, restSec: 90 }, [it("velo", { sec: 30, rpe: 9, note: "Très fort, mais tenable sur les 10." })]),
        blk("series", {}, [it("marche-inclinee", { sec: 1200, note: "Allure facile, pente de 8 à 10 %." })]),
      ], "Pas de séance de jambes lourde la veille si possible."),
    ]
  ),

  /* ——— 5. Renfo coureur ——— */
  tpl(
    "tpl-renfo-coureur",
    {
      name: "Renfo coureur",
      goal: "course",
      level: "complet",
      schedule: { mode: "souple", perWeek: 2 },
      weeks: 8,
      notes:
        "Deux séances par semaine, loin de tes sorties dures (au moins 24 h, 48 h si possible). " +
        "Le but : des appuis solides, des hanches stables et un tronc qui tient.",
    },
    [
      ses("Force et stabilité", "Appuis et gainage", [
        blk("mobilite", { minutes: 6 }, [
          it("mobilite-chevilles", R(1, [10, 10], { note: PAR_COTE })),
          it("mobilite-hanches", R(1, [6, 6], { note: PAR_COTE })),
          it("fente-basse", { sets: 1, sec: 30, note: PAR_COTE }),
        ]),
        blk("series", {}, [
          it("fentes-bulgares", R(3, [8, 10], { restSec: 90, note: PAR_JAMBE })),
          it("sdt-une-jambe", R(3, [8, 10], { restSec: 75, note: PAR_JAMBE })),
          it("mollets-une-jambe", R(3, [12, 15], { restSec: 45, note: "Par jambe, descente lente." })),
          it("copenhague", { sets: 3, sec: 20, restSec: 45, note: PAR_COTE }),
        ]),
        blk("circuit", { rounds: 3, restSec: 60 }, [
          it("gainage-planche", { sec: 40 }),
          it("gainage-lateral", { sec: 30, note: PAR_COTE }),
          it("dead-bug", R(1, [10, 10], { note: PAR_COTE })),
        ]),
      ]),
      ses("Pliométrie et circuit", "Réactivité et endurance musculaire", [
        blk("mobilite", { minutes: 5 }, [
          it("rotation-thoracique", R(1, [6, 6], { note: PAR_COTE })),
          it("mobilite-chevilles", R(1, [10, 10], { note: PAR_COTE })),
          it("squat-profond-tenu", { sets: 1, sec: 30 }),
        ]),
        blk("series", {}, [
          it("pogo", { sets: 3, sec: 20, restSec: 60 }),
          it("sauts-lateraux", R(3, [6, 8], { restSec: 60, note: PAR_COTE })),
          it("box-jump", R(3, [5, 5], { restSec: 90, note: "Box basse. Qualité avant hauteur." })),
        ]),
        blk("circuit", { rounds: 3, restSec: 90 }, [
          it("step-up", R(1, [10, 10], { note: PAR_JAMBE })),
          it("pont-fessier-une-jambe", R(1, [10, 12], { note: PAR_JAMBE })),
          it("marche-laterale-elastique", R(1, [12, 12], { note: "Nombre de pas par côté." })),
          it("suitcase-carry", { m: 30, note: "Par main." }),
        ]),
      ], "Saute léger et sans bruit. Si tu as couru fort la veille, garde seulement le circuit."),
    ]
  ),

  /* ——— 6. Force 5×5 ——— */
  tpl(
    "tpl-force-5x5",
    {
      name: "Force 5×5",
      goal: "force",
      level: "expert",
      schedule: { mode: "fixe", days: [1, 3, 5] },
      weeks: 12,
      notes:
        "Séances A et B en alternance (A-B-A, puis B-A-B). La première semaine, pars avec de la marge : environ 75 % de ton " +
        "maximum sur une répétition (80 % au soulevé de terre). Quand les 5 × 5 passent avec au moins 1 répétition en réserve, " +
        "la charge monte à la séance suivante.",
    },
    [
      ses("Séance A", "Squat · développé couché · rowing", [
        txt("Échauffement : 5 min de vélo, puis montée progressive : barre seule × 8, 50 % × 5, 70 % × 3."),
        blk("series", {}, [
          it("squat", R(5, [5, 5], { rir: 2, restSec: 180 })),
          it("developpe-couche", R(5, [5, 5], { rir: 2, restSec: 180 })),
          it("rowing-barre", R(5, [5, 5], { rir: 2, restSec: 120 })),
        ]),
        blk("series", {}, [it("dips", R(3, [6, 8], { rir: 2, restSec: 120, note: "Ajoute du poids si les 8 passent bien." })), it("gainage-planche", { sets: 3, sec: 45, restSec: 60 })]),
      ]),
      ses("Séance B", "Squat · développé militaire · soulevé de terre", [
        txt("Échauffement : 5 min de vélo, puis montée progressive : barre seule × 8, 50 % × 5, 70 % × 3."),
        blk("series", {}, [
          it("squat", R(5, [5, 5], { rir: 2, restSec: 180 })),
          it("developpe-militaire", R(5, [5, 5], { rir: 2, restSec: 150 })),
          it("souleve-de-terre", R(1, [5, 5], { rir: 2, restSec: 180, note: "Une seule série lourde après tes séries d'approche." })),
        ]),
        blk("series", {}, [it("tractions", R(3, [5, 8], { rir: 2, restSec: 150 })), it("farmer-walk", { sets: 3, m: 30, kg: 20, restSec: 90, note: "Charge par main." })]),
      ], "Note tes charges à chaque série : c'est ce qui guide la progression."),
    ]
  ),

  /* ——— 7. Force : quatre semaines en % du max ——— */
  tpl(
    "tpl-force-pourcent",
    {
      name: "Force : 4 semaines en % du max",
      goal: "force",
      level: "expert",
      schedule: { mode: "fixe", days: [1, 3, 5] },
      weeks: 4,
      notes:
        "Tes charges sont des pourcentages de ton max sur une répétition : l'app les calcule en kilos, d'après tes séries. " +
        "De plus en plus lourd pendant trois semaines, puis une semaine allégée. Arrête une série dès que la technique se dégrade.",
    },
    forceWeeks()
  ),

  /* ——— 8. Perte de poids : circuits et cardio ——— */
  tpl(
    "tpl-perte-poids-circuit",
    {
      name: "Perte de poids : circuits et cardio",
      goal: "perte_de_poids",
      level: "complet",
      schedule: { mode: "souple", perWeek: 3 },
      weeks: 8,
      notes:
        "Trois séances par semaine, avec un jour sans séance entre deux. Version douce : remplace les sauts " +
        "par leur alternative sans saut. Bouge aussi les autres jours : la marche compte.",
    },
    [
      ses("Circuit force-cardio", "Corps entier", [
        blk("mobilite", { minutes: 5 }, [it("jacks-sans-saut", { sets: 1, sec: 30 }), it("squat-pdc", R(1, [10, 10])), it("cercles-epaules", R(1, [10, 10]))]),
        blk("circuit", { rounds: 4, restSec: 60 }, [
          it("squat-goblet", R(1, [12, 12])),
          it("pompes-inclinees", R(1, [10, 10])),
          it("kettlebell-swing", R(1, [15, 15])),
          it("rowing-haltere", R(1, [10, 10], { note: PAR_BRAS })),
          it("mountain-climbers", { sec: 30 }),
        ]),
        blk("emom", { minutes: 10 }, [it("burpees", R(1, [8, 8], { note: "Minutes impaires." })), it("gainage-planche", { sec: 30, note: "Minutes paires." })]),
      ]),
      ses("Circuit et gainage", "Endurance musculaire", [
        blk("mobilite", { minutes: 5 }, [it("high-knees", { sets: 1, sec: 30 }), it("mobilite-hanches", R(1, [6, 6], { note: PAR_COTE })), it("cercles-epaules", R(1, [10, 10]))]),
        blk("amrap", { minutes: 12 }, [
          it("fentes-arriere", R(1, [10, 10], { note: "En alternant les jambes." })),
          it("thruster", R(1, [10, 10])),
          it("rowing-elastique", R(1, [12, 12])),
          it("jumping-jacks", { sec: 30 }),
        ]),
        blk("circuit", { rounds: 3, restSec: 45 }, [
          it("dead-bug", R(1, [10, 10], { note: PAR_COTE })),
          it("gainage-lateral", { sec: 30, note: PAR_COTE }),
          it("crunch-velo", R(1, [16, 16], { note: "En tout : un côté, puis l'autre." })),
        ]),
      ], "Note ton nombre de tours : la prochaine fois, essaie d'en faire un de plus."),
      ses("Intervalles et marche", "Cardio", [
        txt("Échauffement : 5 min de vélo facile."),
        blk("intervalles", { rounds: 8, restSec: 60 }, [it("velo", { sec: 30, note: "Fort, mais régulier." })]),
        blk("intervalles", { rounds: 6, restSec: 90 }, [it("rameur", { m: 200 })]),
        blk("series", {}, [it("marche-rapide", { sec: 1200, note: "Allure facile pour finir." })]),
      ]),
    ]
  ),

  /* ——— 9. Mobilité et dos ——— */
  tpl(
    "tpl-mobilite-sante",
    {
      name: "Mobilité et dos",
      goal: "sante_bien_etre",
      level: "essentiel",
      schedule: { mode: "souple", perWeek: 2 },
      weeks: 6,
      notes:
        "Deux séances calmes par semaine, sans charge. Bouge sans douleur : une gêne légère qui passe vite, ça va. " +
        "Une douleur qui reste : arrête et parles-en à un professionnel de santé.",
    },
    [
      ses("Dos et hanches", "Mobilité", [
        txt("Installe-toi au calme, sur un tapis. Respire par le nez, sans forcer."),
        blk("mobilite", {}, [
          it("chat-vache", R(2, [8, 8])),
          it("rotation-thoracique", R(2, [6, 6], { note: PAR_COTE })),
          it("mobilite-hanches", R(2, [6, 6], { note: PAR_COTE })),
          it("fente-basse", { sets: 2, sec: 30, note: PAR_COTE }),
          it("etirement-fessiers", { sets: 2, sec: 30, note: PAR_COTE }),
          it("posture-enfant", { sets: 1, sec: 45 }),
        ]),
        blk("series", {}, [
          it("bird-dog", R(2, [6, 8], { restSec: 30, note: PAR_COTE })),
          it("pont-fessier", R(2, [10, 12], { restSec: 45 })),
          it("dead-bug", R(2, [6, 8], { restSec: 30, note: PAR_COTE })),
        ]),
        blk("mobilite", {}, [it("respiration", { sets: 1, sec: 120 })]),
      ]),
      ses("Posture et épaules", "Haut du dos", [
        blk("mobilite", {}, [
          it("cercles-epaules", R(1, [10, 10])),
          it("glissements-muraux", R(2, [8, 8])),
          it("extension-thoracique", R(2, [8, 8])),
          it("etirement-pectoraux", { sets: 2, sec: 30, note: PAR_COTE }),
          it("etirement-nuque", R(1, [6, 6])),
        ]),
        blk("series", {}, [
          it("rowing-elastique", R(3, [12, 15], { restSec: 45 })),
          it("ecarte-elastique", R(3, [12, 15], { restSec: 45 })),
          it("ytw", R(2, [6, 6], { restSec: 45 })),
          it("gainage-lateral-genoux", { sets: 2, sec: 20, restSec: 30, note: PAR_COTE }),
        ]),
        blk("series", {}, [it("marche-rapide", { sec: 900, note: "Dehors si possible." })]),
      ], "Épaules basses et détendues pendant toute la séance."),
    ]
  ),
];

const BY_ID = new Map(TEMPLATES.map(t => [t.id, t]));

/**
 * Modèle par id (référence partagée : ne pas modifier, copier avec cloneForClient).
 * @param {unknown} id
 * @returns {Program|undefined}
 */
export function getTemplate(id) {
  return typeof id === "string" ? BY_ID.get(id) : undefined;
}
