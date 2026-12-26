// @ts-check
/**
 * Ce que le coach voit d'un élève : une seule porte (VE-10). « Ce que tu ne partages pas n'apparaît nulle part chez
 * Léa » n'est vrai que si tout ce que le coach lit (bilan, tendances, tuiles, dossier, propositions, copilote) passe ici.
 *
 * - Un partage coupé (`consent.corps === false`…) : la donnée n'existe pas pour le coach, passé compris.
 * - Un partage redonné : l'élève choisit. « Tout montrer », ou « Seulement la suite » : les données notées pendant la
 *   période privée le restent (`consent.priv[domaine]`, `[from, to)` en instants). Sans choix, elles restent privées.
 * - `consent.off[domaine]` : quand le partage a été coupé. Sans lui (données d'avant ce champ), on ne sait pas depuis
 *   quand : tout ce qui a été noté jusque-là compte comme privé.
 * - Une raison ou un bilan écrit pendant le partage peut citer un poids (« 65,2 kg → 66 kg ») : le partage coupé, la
 *   phrase se tait aussi (`coachWhy`, et `coachCheckin` dans checkin.js).
 * - Sauf la sécurité, comme avant : alerte signalée (subjects.js lit les journées entières pour elles), douleur à partir
 *   du seuil du coach, ou forte (`coachPainDays`).
 * - Une gêne sous le seuil d'une forme pas partagée ne se devine pas non plus par ce qu'elle a changé (RE-02) : les
 *   séances sont toujours partagées, donc l'échange d'exercices se lit, jamais la douleur, sa zone ni la raison
 *   (`coachSwap`, `coachDecision`), et le fil dit « en baisse », sans la note (`coachEvent`).
 * - Une grossesse dite dans un échange privé (assistant, dictée) non plus : même règle, `pregnancyHushed` (domain/pregnancy.js).
 * Pur.
 */
import { isNum, isKey, at, tzOf, num, daysOf, clientOf, dayKeyOf, rulesOf } from "./util.js";
import { painListOf, isSeverePain, limitOf, strongPending, zoneAu, zoneLe } from "./readiness.js";
import { examPending } from "./exam.js";
import { zoneLabel } from "../domain/zones.js";
import { pregnancyHushed } from "../domain/pregnancy.js";
import { cycleHushed } from "../domain/cycle-day.js";
import { exName, queNom, speaksToStudent } from "./words.js";
import { motOf, leMot, duMot } from "../lib/elision.js";

/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Consent} Consent */
/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {import("../lib/types.js").Decision} Decision */
/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Message} Message */
/** @typedef {'forme'|'corps'|'nutrition'|'photos'} ShareScope */
/** Période privée, en instants : `[from, to)`. @typedef {{ from:number, to:number }} Span */

/** Domaines réglés par un interrupteur. @type {ShareScope[]} */
export const SHARE_SCOPES = ["forme", "corps", "nutrition", "photos"];

/** Le coach voit-il ce domaine ? (une valeur absente, très ancienne, se lit « oui » comme partout côté coach)
 * @param {Client|null|undefined} c @param {ShareScope} scope */
export const coachSees = (c, scope) => !(c && c.consent && c.consent[scope] === false);
/** Coupé dans la minute de son arrivée : c'est l'accueil, où rien n'est coché d'avance. */
const JOINING = 60000;
/**
 * Pas partagé, et l'élève n'a encore rien décidé : l'app peut le lui proposer, une fois. Coupé plus tard, ou « Garder pour moi » : c'est
 * répondu. @param {Client|null|undefined} c @param {ShareScope} scope
 */
export const shareOpen = (c, scope) => {
  const k = c && c.consent, off = k && k.off ? k.off[scope] : undefined, joined = c && c.invite && isNum(c.invite.joinedAt) ? c.invite.joinedAt : 0;
  return !!k && k[scope] === false && !(k.said && isNum(k.said[scope])) && !(isNum(off) && /** @type {number} */ (off) > joined + JOINING);
};

/** Fiches déjà lues, par objet (immuable). @type {WeakMap<Client, Client>} */
const SEEN = new WeakMap();
/**
 * La fiche telle que le coach la lit : repas gardés pour soi, la journée type, le repère et les suivis que l'élève s'est choisis le
 * restent aussi. Ceux que le coach a posés se lisent toujours. Rien à cacher : le même objet. @param {Client} c @returns {Client}
 */
export function coachClient(c) {
  if (!c || coachSees(c, "nutrition")) return c;
  const plan = !!c.mealPlan && c.mealPlan.by !== "coach", aim = !!c.targets && c.targets.by === "eleve", all = c.trackers || [], theirs = all.filter(t => t && t.by === "coach");
  if (!plan && !aim && theirs.length === all.length) return c;
  const hit = SEEN.get(c);
  if (hit) return hit;
  const { mealPlan, targets, trackers, ...rest } = c;
  const out = /** @type {Client} */ ({ ...rest, ...(mealPlan && !plan ? { mealPlan } : {}), ...(targets && !aim ? { targets } : {}), ...(theirs.length ? { trackers: theirs } : {}) });
  SEEN.set(c, out);
  return out;
}

/** Périodes privées gardées d'un domaine. @param {Consent|undefined|null} k @param {ShareScope} scope @returns {Span[]} */
function spansOf(k, scope) {
  const l = k && k.priv && typeof k.priv === "object" ? k.priv[scope] : null;
  return Array.isArray(l) ? l.filter(s => s && isNum(s.from) && isNum(s.to) && s.from < s.to) : [];
}

/**
 * Une journée sans ce que les règles cachent. `hide` : pour chaque domaine, `null` (tout) ou des périodes.
 * @param {string} key @param {Day} d @param {Map<ShareScope, Span[]|null>} hide @param {string} tz @returns {Day}
 */
function maskDay(key, d, hide, tz) {
  /** @type {any} */
  let out = d;
  const drop = (/** @type {string} */ f) => { if (out === d) out = { ...d }; delete out[f]; };
  /** Noté pendant une période privée ? Sans heure : midi de ce jour-là. Noté ou corrigé un autre jour (engine/hier.js) :
   * privé si ce jour-là l'était, même corrigé depuis que le partage est revenu. @param {Span[]} spans @param {unknown} t */
  const inside = (spans, t) => {
    const noon = isKey(key) ? at(key, 12, 0, tz) : 0;
    const when = !isNum(t) ? [noon] : isKey(key) && dayKeyOf(t, tz) !== key ? [t, noon] : [t];
    return spans.some(s => when.some(x => x >= s.from && x < s.to));
  };
  for (const [scope, spans] of hide) {
    if (scope === "corps") {
      if (d.weight && (!spans || inside(spans, d.weight.at))) drop("weight");
      // Tour par tour : celui du matin, noté sans partage, reste privé à côté de celui du soir.
      const all = Object.entries(d.measures || {}), keep = spans ? all.filter(([, m]) => !inside(spans, m && m.at)) : [];
      if (keep.length !== all.length) { drop("measures"); if (keep.length) out.measures = Object.fromEntries(keep); }
    }
    else if (scope === "forme") { if (d.readiness && (!spans || inside(spans, d.readiness.at))) drop("readiness"); }
    else {
      const f = scope === "photos" ? "photos" : "meals";
      const list = /** @type {any} */ (d)[f];
      if (Array.isArray(list) && list.length) {
        const keep = spans ? list.filter((/** @type {any} */ m) => !inside(spans, m && m.at)) : [];
        if (keep.length !== list.length) { drop(f); if (keep.length) out[f] = keep; }
      }
      // Habitudes, suivis et ce qui est dit de la journée type suivent les repas.
      if (scope === "nutrition" && (!spans || inside(spans, null))) for (const k of ["habits", "track", "plan"]) if (/** @type {any} */ (d)[k]) drop(k);
    }
  }
  return out;
}

/** Journées déjà filtrées, par objet `days` (immuable) puis par réglage. @type {WeakMap<object, Map<string, Record<string, Day>>>} */
const MEMO = new WeakMap();
/**
 * Les journées d'un élève telles que le coach les voit : poids, mensurations, forme, repas, habitudes et photos retirés quand ils ne
 * sont pas partagés, ou notés pendant une période restée privée. Rien à cacher : le même objet.
 * @param {Client|null|undefined} client @param {Record<string, Day>} days @returns {Record<string, Day>}
 */
export function coachDays(client, days) {
  const k = client && client.consent;
  if (!k || !days || typeof days !== "object") return days;
  /** @type {Map<ShareScope, Span[]|null>} */
  const hide = new Map();
  let sig = "";
  for (const s of SHARE_SCOPES) {
    if (k[s] === false) { hide.set(s, null); sig += `${s};`; continue; }
    const spans = spansOf(k, s);
    if (spans.length) { hide.set(s, spans); sig += `${s}:${spans.map(x => `${x.from}-${x.to}`).join(",")};`; }
  }
  if (!hide.size) return days;
  const tz = tzOf(client);
  let memo = MEMO.get(days);
  if (!memo) { memo = new Map(); MEMO.set(days, memo); }
  const hit = memo.get(`${sig}${tz}`);
  if (hit) return hit;
  /** @type {Record<string, Day>|null} */
  let out = null;
  for (const key in days) {
    const d = days[key];
    if (!d || typeof d !== "object") continue;
    const m = maskDay(key, d, hide, tz);
    if (m !== d) { if (!out) out = { ...days }; out[key] = m; }
  }
  const res = out || days;
  memo.set(`${sig}${tz}`, res);
  return res;
}
/** Journées avec les seules douleurs que le coach peut lire, par objet `days` puis par réglage. @type {WeakMap<object, Map<string, Record<string, Day>>>} */
const PAINS = new WeakMap();
/**
 * Les journées d'un élève pour ses douleurs, telles que le coach peut les lire : tout ce qui est partagé (`coachDays`), et,
 * d'une forme du jour qui ne l'est pas (ou restée privée), seulement ce qui est transmis pour sa sécurité : une douleur à
 * partir du seuil (celui de cette douleur, `limitOf`), ou forte. Ni le reste de la forme, ni « aucune douleur ». Rien à cacher : le même objet.
 * @param {Client|null|undefined} client @param {Record<string, Day>} days @param {number} threshold @returns {Record<string, Day>}
 */
export function coachPainDays(client, days, threshold) {
  const seen = coachDays(client, days);
  if (seen === days) return days;
  let memo = PAINS.get(seen);
  if (!memo) { memo = new Map(); PAINS.set(seen, memo); }
  const hit = memo.get(String(threshold));
  if (hit) return hit;
  const out = { ...seen };
  for (const key in days) {
    const r = days[key] && days[key].readiness;
    if (!r || (seen[key] && seen[key].readiness)) continue;
    const told = painListOf(r).filter(p => p.score >= limitOf(p, threshold) || isSeverePain(p.score, p.note));
    if (told.length) out[key] = { ...seen[key], readiness: /** @type {any} */ ({ at: r.at, pain: told[0], ...(told.length > 1 ? { pains: told } : {}) }) };
  }
  memo.set(String(threshold), out);
  return out;
}
/** `coachDays` d'un élève du monde. @param {World} w @param {string} clientId */
export const coachDaysOf = (w, clientId) => coachDays(clientOf(w, clientId), daysOf(w, clientId));
/**
 * La forme de ce jour-là se lit-elle chez le coach ? Ni quand le partage est coupé, ni quand elle a été notée pendant une période
 * restée privée. Rien de noté ce jour-là : ce que dit le réglage.
 * @param {Client|null|undefined} client @param {Record<string, Day>} days @param {string} date
 */
export function formSeen(client, days, date) {
  if (!coachSees(client, "forme")) return false;
  return !(days[date] && days[date].readiness) || !!(coachDays(client, days)[date] || {}).readiness;
}

/** Saisies d'un domaine dans une journée : pesées, formes du jour, repas, photos. @param {Day|undefined} d @param {ShareScope} scope */
function countIn(d, scope) {
  if (!d) return 0;
  if (scope === "corps") return d.weight ? 1 : 0;
  if (scope === "forme") return d.readiness ? 1 : 0;
  const l = scope === "photos" ? d.photos : d.meals;
  return Array.isArray(l) ? l.length : 0;
}

/** Des habitudes cochées ce jour-là ? @param {Day|undefined} d */
const ticked = d => (d && d.habits && Object.values(d.habits).some(v => v === true) ? 1 : 0);
/** Tours mesurés ce jour-là. @param {Day|undefined} d */
const taped = d => (d && d.measures ? Object.keys(d.measures).length : 0);

/** @param {Client|null|undefined} client @param {Record<string, Day>} days @param {(d: Day|undefined) => number} count */
function hiddenBy(client, days, count) {
  const seen = coachDays(client, days);
  let n = 0;
  if (seen !== days) for (const key in days) if (seen[key] !== days[key]) n += count(days[key]) - count(seen[key]);
  return n;
}
/** Saisies que le coach ne voit pas aujourd'hui dans ce domaine. @param {Client|null|undefined} client @param {Record<string, Day>} days @param {ShareScope} scope */
export const hiddenCount = (client, days, scope) => hiddenBy(client, days, d => countIn(d, scope));
/** Jours dont le coach ne voit pas les habitudes cochées : elles suivent le partage des repas. @param {Client|null|undefined} client @param {Record<string, Day>} days */
export const hiddenHabits = (client, days) => hiddenBy(client, days, ticked);
/** Mensurations que le coach ne voit pas : elles suivent le partage du poids. @param {Client|null|undefined} client @param {Record<string, Day>} days */
export const hiddenMeasures = (client, days) => hiddenBy(client, days, taped);

/**
 * Consentement après un changement de partage. Couper : l'instant est gardé. Redonner : `past: "tout"` montre aussi ce
 * qui a été noté sans partage ; sinon, s'il y en a (`hidden` : `privateCount`), cette période reste privée.
 * @param {Consent} consent @param {ShareScope} scope @param {boolean} value @param {number} now @param {{ past?:unknown, hidden?:number }} [o]
 * @returns {Consent}
 */
export function shareScope(consent, scope, value, now, o = {}) {
  const k = consent || /** @type {any} */ ({});
  /** @type {Partial<Record<ShareScope, number>>} */
  const off = { ...(k.off || {}) };
  /** @type {Partial<Record<ShareScope, Span[]>>} */
  const priv = { ...(k.priv || {}) };
  if (!value) off[scope] = now;
  else {
    const from = isNum(off[scope]) ? /** @type {number} */ (off[scope]) : 0;
    delete off[scope];
    if (o.past === "tout") delete priv[scope];
    else if (o.hidden && from < now) {
      // Une période après l'autre ; celles qui se touchent n'en font qu'une.
      const list = [...spansOf(k, scope), { from, to: now }].sort((a, b) => a.from - b.from);
      priv[scope] = list.reduce((/** @type {Span[]} */ out, s) => {
        const last = out[out.length - 1];
        if (last && s.from <= last.to) last.to = Math.max(last.to, s.to); else out.push({ ...s });
        return out;
      }, []);
    }
  }
  const out = { ...k, [scope]: value, grantedAt: now, off, priv };
  if (!Object.keys(off).length) delete /** @type {any} */ (out).off;
  if (!Object.keys(priv).length) delete /** @type {any} */ (out).priv;
  return out;
}

/**
 * Saisies notées sans partage : celles que « Montrer aussi mes 21 pesées » rendrait visibles, et que « Seulement la
 * suite » garde privées. Ce qui était partagé avant de couper n'en fait pas partie : le coach l'avait déjà vu, et le
 * revoit. @param {Client|null|undefined} client @param {Record<string, Day>} days @param {ShareScope} scope @param {number} now
 */
export const privateCount = (client, days, scope, now) => (client && client.consent ? hiddenCount(asShared(client, scope, now), days, scope) : 0);
/** La même chose pour les habitudes : jours cochés sans partage. @param {Client|null|undefined} client @param {Record<string, Day>} days @param {number} now */
export const privateHabits = (client, days, now) => (client && client.consent ? hiddenHabits(asShared(client, "nutrition", now), days) : 0);
/** La même chose pour les mensurations, notées sans partager son poids. @param {Client|null|undefined} client @param {Record<string, Day>} days @param {number} now */
export const privateMeasures = (client, days, now) => (client && client.consent ? hiddenMeasures(asShared(client, "corps", now), days) : 0);
/** L'élève, comme si ce domaine redevenait partagé maintenant, « seulement la suite ». @param {Client} client @param {ShareScope} scope @param {number} now @returns {Client} */
const asShared = (client, scope, now) => ({ ...client, consent: coachSees(client, scope) ? client.consent : shareScope(client.consent, scope, true, now, { hidden: 1 }) });

/* ================= Phrases qui citent une donnée ================= */

/**
 * Domaines cités par la raison d'une décision (`data.cites`, posé par proposals.js). Décision d'avant ce champ : ce que
 * son type cite toujours (un poids pour les calories), et les mots de la phrase.
 * @param {Decision|null|undefined} d @returns {ShareScope[]}
 */
export function citesOf(d) {
  if (!d) return [];
  const c = d.data && d.data.cites;
  if (Array.isArray(c)) return c.filter(s => SHARE_SCOPES.includes(s));
  const why = String(d.why || "");
  if (d.kind === "calories") return /repas|apport/i.test(why) ? ["corps", "nutrition"] : ["corps"];
  if (d.kind === "journee_recalculee") return ["nutrition"];
  if (d.kind === "volume") return ["forme"];
  if (d.kind === "semaine_allegee") return /forme|douleur/i.test(why) ? ["forme"] : [];
  // Exercice changé pour une simple gêne : elle ne se lit qu'avec la forme. Au seuil du coach, c'est un signal : elle se lit toujours.
  if (isSwap(d)) return mayHide(why, d.rule || "") ? ["forme"] : [];
  return [];
}

/** « l'alternative prévue par Léa », lue par Léa : « ton alternative ». Écrite une fois pour l'élève (session.js, commands.js). */
const COACH_ALT = /(?:l'|une )?alternative prévue par .+?(?=\.(?:\s|$)|\s:|,|$)/gi;
/** @param {string} t */
const yourAlt = t => t.replace(COACH_ALT, x => (x[0] === "A" ? "Ton alternative" : "ton alternative"));
/** Écrit pour l'élève, lu par son coach (RC1-08) : « pour ménager ton genou » → « son genou » ; « Choisi par Léa. » → « Ton alternative. » */
const SPARED = /^Remplacé par l'app pour ménager .+? : /, PICKED = /^Choisi par .+\.$/;
/** @param {string} t */
const aboutHim = t => t.replace(PICKED, "Ton alternative.").replace(SPARED, x => x.replace(/\bt(on|a|es)\b/g, "s$1"));
/** Une raison, telle que le coach la lit. Si elle tutoie l'élève (« en attendant de tes nouvelles »), elle lui est montrée citée (« Expliqué à Julie : « … » ») : les mots de l'élève, sans y toucher. @param {string} said */
const toCoach = said => { const t = aboutHim(said); return speaksToStudent(t) ? t : yourAlt(t); };
/** Une règle, que seul le coach lit, avec son mot pour la personne : « Choix du client. » @param {World} w @param {string} t */
const inHisWords = (w, t) => yourAlt(t).replace(/^Choix du coach\.$/, "Ton choix.").replace(/\bpar l'élève\b/, `par ${leMot(motOf(w))}`).replace(/\bde l'élève\b/, duMot(motOf(w)));

/** Le coach peut-il lire ce que cite cette décision ? @param {Client|null|undefined} client @param {Decision|null|undefined} d */
export const whyShared = (client, d) => citesOf(d).every(s => coachSees(client, s)) && !offThatDay(client, d);
/**
 * Exercice changé pour une gêne, un jour où la forme est restée privée, même un moment : sans les journées, on ne sait pas quand
 * elle a été notée, la raison se tait (`coachDecision`, avec le monde, le sait). @param {Client|null|undefined} client @param {Decision|null|undefined} d
 */
function offThatDay(client, d) {
  if (!client || !d || !isSwap(d) || !mayHide(String(d.why || ""), d.rule || "")) return false;
  const tz = tzOf(client), from = at(d.data && isKey(d.data.date) ? d.data.date : dayKeyOf(d.at, tz), 4, 0, tz);
  return spansOf(client.consent, "forme").some(s => s.from < from + 86400000 && s.to > from);
}

/**
 * Raison d'une décision telle que le coach peut la lire maintenant : la phrase d'origine, ou, si elle cite une donnée que
 * l'élève ne partage plus, une phrase sans elle. À utiliser partout où le coach lit `decision.why`.
 * @param {Client|null|undefined} client @param {Decision|null|undefined} d @returns {string}
 */
export function coachWhy(client, d) {
  if (!d) return "";
  if (isSwap(d) && (pregnancyHushed(client, String(d.why || ""), d.rule) || cycleHushed(client, String(d.why || ""), d.rule))) return swapAlone(d);
  if (whyShared(client, d)) return isSwap(d) ? toCoach(String(d.why || "")) : d.why;
  if (isSwap(d)) return swapAlone(d);
  const data = d.data || {};
  const first = (client && client.firstName) || "ton élève";
  if (d.kind === "calories" && isNum(data.from) && isNum(data.to)) return `${num(data.from, 0)} → ${num(data.to, 0)} kcal par jour, avec ton accord. La raison reposait sur des données ${queNom(first)} ne partage plus.`;
  return `La raison repose sur des données ${queNom(first)} ne partage plus.`;
}

/* ================= Exercice changé pour une douleur (RE-02) ================= */

/** Décision « exercice remplacé » ou « exercice retiré ». @param {Decision} d */
const isSwap = d => d.kind === "exercice_remplace" || d.kind === "exercice_retire";
/** Ce qui reste d'une raison gardée privée : le titre dit déjà l'échange. @param {Decision} d */
const swapAlone = d => `Exercice ${d.data && d.data.to ? "adapté" : "retiré"} par l'app pour cette séance.`;
/** Règle d'un changement fait pour une gêne sous le seuil du coach (`LIGHT_RULE`, session.js), et celle d'une douleur transmise (`painRule`, commands.js). */
const MILD = /^Séance légère\b/, TOLD = /^Douleur au-dessus\b/;
/** Raisons qui parlent d'une douleur : « Douleur au genou (5/10) : … », « Retiré aujourd'hui : … », « Genou à ménager en attendant de tes nouvelles : … » (session.js, commands.js) ; « Gêne ou douleur : … » (anciens mondes). */
const PAIN_WHY = /^Douleur |^Gêne ou douleur\b|^Retiré aujourd'hui : | à ménager en attendant (?:de tes nouvelles|un avis médical)\b/;
/** Cette raison peut-elle parler d'une gêne que le coach n'a pas reçue ? @param {string} why @param {string} rule */
const mayHide = (why, rule) => MILD.test(rule) || (PAIN_WHY.test(why) && !TOLD.test(rule));

/**
 * Cet exercice a-t-il changé pour une douleur à CET endroit ? Lu dans sa raison : la carte d'une douleur ne compte que ses
 * remplacements à elle (RE-11). Une zone à ménager du profil santé n'en est pas une.
 * @param {{ why?:string }|null|undefined} s @param {string} zone
 */
export function swapSpares(s, zone) {
  const why = String((s && s.why) || "");
  return PAIN_WHY.test(why) && (why.includes(`Douleur ${zoneAu(zone)}`) || why.includes(`sollicite ${zoneLe(zone)}`) || why.startsWith(`${zoneLabel(zone)} à ménager`));
}

/**
 * La raison d'un exercice changé dans la séance de ce jour-là reste-t-elle privée ? Oui si elle parle d'une gêne sous le seuil et que
 * la forme de ce jour ne se lit pas. Une séance en cours garde ses raisons sans leur règle : la douleur citée est alors
 * transmise si sa note l'est, ou si le coach reçoit cette zone (au seuil, forte, ou forte d'avant sans nouvelles) ; dans le
 * doute, elle se tait.
 * @param {World} w @param {Client} c @param {string} date @param {{ why?:string, rule?:string }} s
 */
function privateSwap(w, c, date, s) {
  const why = String(s.why || ""), rule = s.rule || "";
  if (pregnancyHushed(c, why, rule)) return true; // grossesse dite dans un échange privé
  if (cycleHushed(c, why, rule)) return true; // ce que l'élève note de son cycle, sans le partager
  if (!mayHide(why, rule)) return false;
  const days = daysOf(w, c.id);
  if (formSeen(c, days, date)) return false;
  if (MILD.test(rule)) return true;
  const threshold = rulesOf(w, c.id).painThreshold, said = /\((\d+)\/10\)/.exec(why);
  const cited = painListOf((days[date] || {}).readiness).find(p => swapSpares(s, p.zone));
  if (said && Number(said[1]) >= limitOf(cited || {}, threshold)) return false;
  const told = [...painListOf((coachPainDays(c, days, threshold)[date] || {}).readiness), ...strongPending(days, date), ...examPending(days, date)];
  return !told.some(p => swapSpares(s, p.zone));
}

/**
 * Un exercice remplacé ou retiré aujourd'hui, tel que le coach le lit (fiche, séance en direct) : la raison écrite pour l'élève,
 * ou, si elle reste privée, l'échange seul : « Mobilité des chevilles → Étirement des mollets : exercice adapté aujourd'hui. »
 * @param {World} w @param {Client} c @param {string} date jour de la séance
 * @param {{ from?:string, to?:string|null, why?:string, rule?:string }} s @returns {string}
 */
export function coachSwap(w, c, date, s) {
  if (!privateSwap(w, c, date, s)) return toCoach(String(s.why || ""));
  return s.to ? `${exName(s.from)} → ${exName(s.to)} : exercice adapté aujourd'hui.` : `${exName(s.from)} : exercice retiré aujourd'hui.`;
}

/**
 * Une décision telle que le coach peut la lire, dans tout écran : la même, ou sans la raison (`coachWhy`) ni la règle qui la dirait
 * autrement (« aucun exercice ne sollicite une zone douloureuse »). À utiliser partout où le coach lit `decision.why` ou `decision.rule`.
 * @param {World} w @param {Decision} d @returns {Decision}
 */
export function coachDecision(w, d) {
  const c = d && clientOf(w, d.clientId);
  if (!c) return d;
  if (!isSwap(d)) { const why = coachWhy(c, d); return why === d.why ? d : { ...d, why }; }
  const data = d.data || {};
  // `safety` : la même pour toute raison gardée privée. Il ne peut pas l'annuler, et rien ne dit laquelle c'est.
  if (privateSwap(w, c, isKey(data.date) ? data.date : "", d)) return { ...d, why: swapAlone(d), rule: "", data: { ...data, zone: null, safety: "zone" } };
  const why = toCoach(String(d.why || "")), rule = inHisWords(w, String(d.rule || ""));
  return why === (d.why || "") && rule === (d.rule || "") ? d : { ...d, why, rule };
}

/** Baisse d'une douleur signalée plus tôt le même jour (`hurt`, commands.js) : « Douleur au genou : 2/10 maintenant (6/10 plus tôt aujourd'hui). », « Ana n'a plus mal au genou (…) ». */
const EASED = /^(?:Douleur (.+?) : \d+\/10 maintenant|.+? n'a plus mal (.+?)) \((\d+\/10) plus tôt aujourd'hui\)\./;
/**
 * Un événement du fil, tel que le coach le lit : le coach a reçu la douleur d'avant (à son seuil), il apprend qu'elle baisse ; la
 * nouvelle note, sous son seuil, et les mots de l'élève ne se lisent qu'avec la forme du jour.
 * @param {Client|null|undefined} c @param {Message} m
 */
export function coachEvent(c, m) {
  const text = m.text || "", x = m.from === "app" ? EASED.exec(text) : null;
  if (!x || !c || (coachSees(c, "forme") && !spansOf(c.consent, "forme").some(s => m.at >= s.from && m.at < s.to))) return text;
  return `Douleur ${x[1] || x[2]} : en baisse (${x[3]} plus tôt aujourd'hui).`;
}
