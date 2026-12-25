// @ts-check
// Démo (C-P2-10) : le coach a trois programmes à lui (« Mes programmes »), bâtis sur la bibliothèque ; la moitié des
// élèves en suit une copie. Comptes, noms et propagation (copie en attente comprise) restent justes.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { COACH_PROGRAM_IDS, coachPrograms } from "../../src/demo/programs.js";
import { getTemplate } from "../../src/domain/templates.js";
import { headSig, repairProgram, validateProgram, structureSig, templateSig } from "../../src/domain/program.js";
import { followersByTemplate, followText, propagationWhere } from "../../src/views/coach/programs-bits.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Program} Program */

const NOW = Date.parse("2026-12-20T09:30:00Z"); // dimanche 20 décembre, 10 h 30 à Paris
const W = simulate({ seed: 20261220, now: NOW });
const FORBIDDEN = /\b(trait(er|e|é|ée|és|ées|ement|ements)|soign\w*|guéri\w*|rééducation|diagnostic\w*|thérapi\w*|patient(e|s|es)?|ordonnance\w*|prescription\w*|ovulation|fertil\w*)\b/i;
const FOLLOW = {
  prg_coach_fullbody: ["thomas", "emilie", "mehdi"],
  prg_coach_hautbas: ["sarah", "lucas", "hugo"],
  prg_coach_forme: ["martine", "sophie", "anne"],
};
const nb = (/** @type {string} */ x) => x.replace(/\u00a0/g, " ");
/** Modèle de la bibliothèque de départ de chaque programme du coach. */
const TEMPLATE_OF = /** @type {Record<string, string>} */ ({
  prg_coach_fullbody: "tpl-fullbody-debutant", prg_coach_hautbas: "tpl-haut-bas", prg_coach_forme: "tpl-reprise-douce",
});
/** Programmes du coach (ni copie d'élève, ni modèle de la bibliothèque). @param {World} w */
const mine = w => w.programs.filter(p => p && !p.clientId && !getTemplate(p.id));
/** Structure d'un programme : séances, blocs, exercices et leurs consignes chiffrées. @param {Program} p */
const shape = p => p.sessions.map(s => [s.id, s.name, s.blocks.map(b => [b.id, b.type, b.rounds, b.minutes, b.restSec,
  b.items.map(i => [i.id, i.exerciseId, i.sets, i.reps, i.sec, i.m, i.restSec])])]);

test("démo : trois programmes du coach, bâtis sur la bibliothèque, avec son nom, sa durée et ses consignes", () => {
  const own = mine(W);
  assert.deepEqual(own.map(p => p.id), COACH_PROGRAM_IDS);
  assert.deepEqual(own.map(p => p.name), ["Full body progressif", "Haut / Bas 4 jours", "Forme et équilibre"]);
  for (const p of own) {
    assert.deepEqual(validateProgram(p), [], p.id);
    assert.deepEqual(repairProgram(p), p, `${p.id} : déjà propre`);
    const src = /** @type {Program} */ (getTemplate(TEMPLATE_OF[p.id]));
    assert.ok(src, p.id);
    assert.deepEqual(p.source, { kind: "bibliotheque", title: src.name }, "« Copie du modèle … de la bibliothèque »");
    // Mêmes séances et exercices que le modèle (ids compris) : la simulation est celle de la bibliothèque.
    assert.deepEqual(shape(p), shape(src), p.id);
    assert.deepEqual(p.schedule, src.schedule);
    // Visiblement à lui : nom, notes et une consigne par séance.
    assert.notEqual(p.name, src.name);
    assert.ok(!/mod[eè]le\s*\d/i.test(p.name), p.name);
    assert.ok((p.notes || "").length > 120 && p.notes !== src.notes, `${p.id} : notes`);
    for (const s of p.sessions) assert.ok((s.notes || "").length > 40, `${p.id} ${s.name} : consigne`);
    assert.ok(p.version >= 2, "déjà retouché par le coach");
    assert.ok(p.updatedAt <= NOW);
    // Dernière modification avant l'arrivée de ses premiers élèves (toutes ses copies, anciens cycles compris).
    const copies = W.programs.filter(x => x.clientId && x.templateId === p.id);
    assert.ok(copies.length >= 3, p.id);
    for (const x of copies) assert.ok(p.updatedAt < /** @type {number} */ (/** @type {any} */ (x).assignedAt), `${p.id} avant ${x.id}`);
  }
  // Textes : tutoiement, aucun mot interdit, ni prénom du coach (il peut changer), ni nombre à 4 chiffres.
  const texts = own.flatMap(p => [p.name, p.notes || "", ...p.sessions.map(s => s.notes || "")]);
  for (const t of texts) {
    assert.ok(!FORBIDDEN.test(t), t);
    assert.ok(!/\b(Léa|Martin|vous|votre|vos)\b/i.test(t), t);
    assert.ok(!/(?<![\d])\d{4,}(?![\d])/.test(t), t);
  }
  // Un autre coach (Marc) : mêmes programmes, sans son nom.
  const marc = simulate({ seed: 20261220, now: NOW, coachName: "Marc Dupont" });
  assert.deepEqual(mine(marc), own);
  assert.ok(!/\b(Marc|Dupont)\b/.test(JSON.stringify(mine(marc))));
  // Chaque démo a ses propres objets (le mémo de programs.js n'est jamais dans un monde).
  assert.notEqual(mine(marc)[0], own[0]);
  for (const p of coachPrograms("2026-12-20", "Europe/Paris")) assert.ok(!W.programs.includes(p), p.id);
});

test("démo : la moitié des élèves suit une copie d'un programme du coach ; Julie garde « Full body débutant »", () => {
  const byTpl = new Map();
  for (const c of W.clients) {
    const p = /** @type {Program} */ (E.programFor(W, c.id));
    byTpl.set(p.templateId, [...(byTpl.get(p.templateId) || []), c.id]);
    const t = /** @type {Program} */ (E.templateOf(W, /** @type {string} */ (p.templateId)));
    assert.ok(t, `${c.id} : modèle ${p.templateId}`);
    // La copie porte le nom du programme suivi, à jour (version), avec les empreintes de sa base (en-tête, exercices,
    // structure) : la première mise à jour sera une vraie fusion à trois voies.
    assert.equal(p.name, t.name, c.id);
    assert.equal(p.templateVersion, t.version || 1, c.id);
    assert.deepEqual(p.templateHead, headSig(repairProgram(t)), c.id);
    assert.deepEqual(p.templateItems, templateSig(repairProgram(t)), c.id);
    assert.deepEqual(p.templateSessions, structureSig(repairProgram(t)), c.id);
    // Ancien cycle : copie du même programme.
    for (const past of c.pastPrograms || []) assert.equal(W.programs.find(x => x.id === past.programId)?.templateId, p.templateId, `${c.id} : cycle d'avant`);
  }
  for (const [id, who] of Object.entries(FOLLOW)) assert.deepEqual(byTpl.get(id), who, id);
  assert.equal(Object.values(FOLLOW).flat().length, W.clients.length / 2, "la moitié des élèves");
  assert.deepEqual(byTpl.get("tpl-fullbody-debutant"), ["julie"]);
  const julie = /** @type {Program} */ (E.programFor(W, "julie"));
  assert.deepEqual([julie.name, julie.sessions.map(s => s.name)], ["Full body débutant", ["Séance A", "Séance B", "Séance C"]]);
  // Les autres restent sur des copies de la bibliothèque.
  const lib = W.clients.filter(c => !Object.values(FOLLOW).flat().includes(c.id));
  for (const c of lib) assert.ok(getTemplate(/** @type {string} */ (E.programFor(W, c.id)?.templateId)), c.id);
  // « Utilisé par N élèves » : même compte dans Mes programmes et dans la bibliothèque, chaque élève une fois.
  const F = followersByTemplate(W);
  for (const t of [...mine(W), ...E.templatesOf(W).filter(x => getTemplate(x.id))]) {
    const f = F.get(t.id) || { following: [], upcoming: [] };
    assert.deepEqual(f.following.map(c => c.id), byTpl.get(t.id) || [], t.id);
    assert.deepEqual(E.assignedTo(W, t.id).map(c => c.id), byTpl.get(t.id) || [], `${t.id} : même liste que la propagation`);
  }
  assert.equal(nb(followText(/** @type {any} */ (F.get("prg_coach_fullbody")))), "Utilisé par 3 élèves");
  assert.equal(nb(followText(/** @type {any} */ (F.get("tpl-fullbody-debutant")))), "Utilisé par 1 élève");
  assert.equal(F.get("tpl-haut-bas"), undefined, "« Haut / Bas » de la bibliothèque : personne");
  assert.equal([...F.values()].reduce((n, f) => n + f.following.length, 0), W.clients.length);
  // Copies à jour : rien à propager au départ.
  for (const id of COACH_PROGRAM_IDS) assert.deepEqual(E.propagationPreview(W, id), [], id);
});

test("démo : modifier « Full body progressif » propose de mettre à jour ses 3 élèves, cycle prévu d'Émilie compris ; durée et charges gardées", () => {
  const now = NOW + 60_000;
  // Fin de cycle d'Émilie → Nouveau cycle du même programme, à la fin de l'actuel (dimanche 27 déc.).
  let w = E.assignProgram(W, { templateId: "prg_coach_fullbody", clientIds: ["emilie"], start: "apres_actuel" }, now);
  const next = /** @type {any} */ (E.clientOf(w, "emilie")).nextProgram;
  assert.equal(next.startsOn, "2026-12-27");
  const F = followersByTemplate(w).get("prg_coach_fullbody");
  assert.equal(nb(followText(/** @type {any} */ (F))), "Utilisé par 3 élèves", "Émilie comptée une fois, en suivi");
  // Le coach passe le squat goblet de la séance A à 4 séries.
  const t = /** @type {any} */ (structuredClone(E.templateOf(w, "prg_coach_fullbody")));
  t.sessions[0].blocks[1].items[0].sets = 4;
  w = E.updateProgram(w, { program: t }, now + 60_000);
  const prev = E.propagationPreview(w, "prg_coach_fullbody");
  assert.deepEqual(prev.map(e => e.clientId), FOLLOW.prg_coach_fullbody);
  for (const e of prev) {
    assert.equal(e.changes.length, 1, `${e.clientId} : ${JSON.stringify(e.changes)}`);
    assert.match(e.changes[0].label, /^Séance A : Squat goblet 3×10–12 · \d+ kg · repos 1 min 30 → 4×10–12 · \d+ kg · repos 1 min 30$/);
  }
  const em = /** @type {any} */ (prev.find(e => e.clientId === "emilie"));
  assert.deepEqual(em.programIds, ["prg_emilie", next.programId]);
  assert.equal(em.pending, undefined);
  assert.equal(nb(propagationWhere(w, em)), "Programme en cours, et le prochain dès le dimanche 27 déc.");
  // Appliqué : la séance change, les réglages de chacun restent (durée, jours, charges, nom), la fin aussi.
  const done = E.propagateTemplate(w, { templateId: "prg_coach_fullbody" }, now + 120_000);
  for (const id of FOLLOW.prg_coach_fullbody) {
    const a = /** @type {Program} */ (E.programFor(w, id)), b = /** @type {Program} */ (E.programFor(done, id));
    const ia = a.sessions[0].blocks[1].items[0], ib = b.sessions[0].blocks[1].items[0];
    assert.deepEqual([ib.sets, ib.kg, b.weeks, b.schedule, b.name], [4, ia.kg, a.weeks, a.schedule, a.name], id);
    assert.deepEqual(E.programProgress(done, id, now), E.programProgress(w, id, now), `${id} : même fin`);
    // Un seul message, et ce qui change derrière, en mots simples (RC1-10).
    const said = done.messages.filter(m => m.clientId === id && m.at === now + 120_000);
    assert.deepEqual(said.map(m => [m.text, m.change?.lines]), [["Léa a ajusté ton programme.", ["Squat goblet : 4 séries au lieu de 3"]]], id);
  }
  const pend = /** @type {Program} */ (done.programs.find(p => p.id === next.programId));
  assert.equal(pend.sessions[0].blocks[1].items[0].sets, 4, "cycle prévu d'Émilie mis à jour");
  // Donné il y a deux minutes : son message suffit, le régler dans la foulée n'en ajoute pas un.
  assert.deepEqual(done.messages.filter(m => m.clientId === "emilie" && m.change?.program === pend.id).map(m => [/^Nouveau programme de Léa : Full body progressif /.test(m.text || ""), m.change?.given, m.change?.lines]), [[true, true, undefined]]);
  assert.deepEqual(E.propagationPreview(done, "prg_coach_fullbody"), [], "à jour");
  // La fin de cycle d'Émilie reste dans la file tant que rien n'est prévu ; le cycle prévu l'en retire.
  assert.ok(E.queue(W, NOW).some(c => c.clientId === "emilie" && c.ref && /** @type {any} */ (c.ref).kind === "fin_programme"));
  assert.ok(!E.queue(done, now).some(c => c.clientId === "emilie" && c.ref && /** @type {any} */ (c.ref).kind === "fin_programme"));
});
