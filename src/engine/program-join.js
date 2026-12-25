// @ts-check
/**
 * Le même programme changé à deux endroits par le coach : son téléphone et son ordinateur, ou deux onglets (RC1-02). Ce que chacun a
 * changé depuis la version de départ est gardé, champ par champ : la même fusion à trois que pour les modèles (`mergeCopyDetail`,
 * domain/program.js), entre ce qu'on enregistre ici et ce qui a été enregistré ailleurs entre-temps.
 * La même chose changée des deux côtés, chacun à sa façon : un choix à faire (`conflicts`) ; sans réponse, ce qu'on enregistre ici.
 * Vaut pour un modèle comme pour le programme d'un élève. Pur.
 */
import { headSig, mergeCopyDetail, programSummary, repairProgram, structureSig, templateSig } from "../domain/program.js";
import { settleLoads } from "./progression.js";

/** @typedef {import("../lib/types.js").Program} Program */
/**
 * Un choix : `mine`, ce qui est écrit ici ; `theirs`, ce qui l'est ailleurs, en mots. Vide : retiré de ce côté-là (et changé de l'autre).
 * @typedef {{ key:string, kind:string, where:string, what:string, mine:string, theirs:string }} Choice
 */

/** Lien et empreintes du modèle : jamais changés dans l'éditeur, toujours ceux de la version enregistrée. */
const LINK = /** @type {const} */ (["clientId", "templateId", "templateVersion", "templateItems", "templateHead", "templateSessions"]);
/** @param {unknown} a @param {unknown} b */
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** Même contenu, à la version et à la date près ? @param {Program} a @param {Program} b */
export const sameProgram = (a, b) => a === b || same({ ...repairProgram(a), version: 1, updatedAt: 0 }, { ...repairProgram(b), version: 1, updatedAt: 0 });

/**
 * @param {Program} base  version de départ, la même pour les deux @param {Program} mine  ce qu'on enregistre ici
 * @param {Program} theirs  ce qui a été enregistré ailleurs depuis @param {Iterable<string>} [take]  clés des choix faits pour l'autre côté
 * @returns {{ program: Program, conflicts: Choice[] }}
 */
export function joinVersions(base, mine, theirs, take) {
  const from = repairProgram(base), here = repairProgram(mine), there = repairProgram(theirs), other = new Set(take || []);
  const sigs = { templateItems: templateSig(from), templateHead: headSig(from), templateSessions: structureSig(from) };
  // Retiré ici, mais changé ailleurs : la même fusion, vue de l'autre côté (elle ne demande que pour ce que l'un retire et que l'autre a changé).
  const cut = mergeCopyDetail(here, { ...there, ...sigs }).conflicts.filter(c => c.kind.endsWith("-gone")).map(c => ({ ...c, key: `+${c.key}`, mine: "", theirs: c.mine }));
  // Repris d'ailleurs : hors de la version de départ, il compte comme un ajout, à sa place.
  const back = new Set(cut.filter(c => other.has(c.key)).map(c => c.key.slice(c.key.indexOf(":") + 1)));
  const templateSessions = sigs.templateSessions.filter(s => !back.has(s.id))
    .map(s => ({ ...s, blocks: s.blocks.filter(b => !back.has(b.id)).map(b => ({ ...b, items: b.items.filter(i => !back.has(i)) })) }));
  const r = mergeCopyDetail(there, { ...here, ...sigs, templateSessions }, here.updatedAt, other);
  /** @type {Choice[]} */
  const conflicts = [...cut, ...r.conflicts];
  // Les jours : ceux que l'un des deux a changés.
  let { schedule } = here;
  if (same(schedule, from.schedule)) schedule = there.schedule;
  else if (!same(there.schedule, from.schedule) && !same(there.schedule, schedule)) {
    const days = (/** @type {Program["schedule"]} */ s) => programSummary(/** @type {any} */ ({ schedule: s, sessions: [] }));
    conflicts.push({ key: "h:schedule", kind: "head", where: "", what: "Jours de séance", mine: days(schedule), theirs: days(there.schedule) });
    if (other.has("h:schedule")) schedule = there.schedule;
  }
  /** @type {any} */
  const program = { ...r.program, schedule };
  for (const k of LINK) {
    if (theirs[k] === undefined) delete program[k];
    else program[k] = theirs[k];
  }
  return { program, conflicts };
}

/**
 * Le programme à écrire, depuis ce que l'éditeur montre (`settleLoads`) et la version d'où il est parti ; ce qui a été enregistré ailleurs
 * depuis s'y ajoute. Sans `base` (import, copie, app plus ancienne) : tel quel.
 * @param {Program} program @param {Program|null|undefined} base @param {Program|null|undefined} saved  version enregistrée aujourd'hui
 * @param {Iterable<string>|undefined} take @param {number} now
 * @returns {{ program: Program, conflicts: Choice[] }}
 */
export function joinToSave(program, base, saved, take, now) {
  const from = base && Array.isArray(base.sessions) ? base : saved, raw = settleLoads(program, from, now);
  return !from || !saved || from === saved ? { program: raw, conflicts: [] } : joinVersions(from, raw, saved, take);
}

/**
 * Un brouillon ouvert pendant que le programme change ailleurs : il reçoit ce qui a changé, et garde ce que le coach est en train d'écrire.
 * Le même brouillon s'il n'y a rien de neuf ; null s'il y a un choix à faire (la question vient à l'enregistrement).
 * @param {Program} draft @param {Program} base @param {Program} saved @param {number} now @returns {Program|null}
 */
export function joinDraft(draft, base, saved, now) {
  const raw = settleLoads(draft, base, now), { program, conflicts } = joinVersions(base, raw, saved);
  if (conflicts.length) return null;
  if (sameProgram(program, raw)) return draft;
  // Une charge ou une durée que le coach vient d'écrire reste marquée comme telle (`cur`) : sans cela, réécrire l'ancienne valeur
  // enregistrée (20 kg, quand 24 kg étaient montrés) ne serait plus un choix.
  /** @type {Map<string, any>} */
  const typed = new Map();
  const items = (/** @type {Program} */ p) => p.sessions.flatMap(s => s.blocks.flatMap(b => b.items));
  const shown = new Map(items(draft).map(i => [i.id, /** @type {any} */ (i)]));
  for (const i of items(raw)) if (i.kgAt === now || i.secAt === now || i.pctAt === now) typed.set(i.id, shown.get(i.id));
  return { ...program, sessions: program.sessions.map(s => ({ ...s, blocks: s.blocks.map(b => ({ ...b, items: b.items.map(i => {
    const d = typed.get(i.id);
    if (!d || !d.cur || (d.exerciseId || "") !== (i.exerciseId || "")) return i;
    const { kg, pct, sec, kgAt, pctAt, secAt, ...rest } = i;
    /** @type {any} */
    const x = rest;
    for (const k of ["kg", "pct", "sec", "cur"]) if (d[k] !== undefined) x[k] = d[k];
    return x;
  }) })) })) };
}
