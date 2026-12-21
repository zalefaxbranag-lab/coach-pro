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
 * Pur.
 */
import { isNum, isKey, at, tzOf, num, daysOf, clientOf, dayKeyOf } from "./util.js";
import { painListOf, isSeverePain } from "./readiness.js";

/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Consent} Consent */
/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {import("../lib/types.js").Decision} Decision */
/** @typedef {import("../lib/types.js").World} World */
/** @typedef {'forme'|'corps'|'nutrition'|'photos'} ShareScope */
/** Période privée, en instants : `[from, to)`. @typedef {{ from:number, to:number }} Span */

/** Domaines réglés par un interrupteur. @type {ShareScope[]} */
export const SHARE_SCOPES = ["forme", "corps", "nutrition", "photos"];

/** Le coach voit-il ce domaine ? (une valeur absente, très ancienne, se lit « oui » comme partout côté coach)
 * @param {Client|null|undefined} c @param {ShareScope} scope */
export const coachSees = (c, scope) => !(c && c.consent && c.consent[scope] === false);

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
    if (scope === "corps") { if (d.weight && (!spans || inside(spans, d.weight.at))) drop("weight"); }
    else if (scope === "forme") { if (d.readiness && (!spans || inside(spans, d.readiness.at))) drop("readiness"); }
    else {
      const f = scope === "photos" ? "photos" : "meals";
      const list = /** @type {any} */ (d)[f];
      if (Array.isArray(list) && list.length) {
        const keep = spans ? list.filter((/** @type {any} */ m) => !inside(spans, m && m.at)) : [];
        if (keep.length !== list.length) { drop(f); if (keep.length) out[f] = keep; }
      }
      if (scope === "nutrition" && d.habits && (!spans || inside(spans, null))) drop("habits");
    }
  }
  return out;
}

/** Journées déjà filtrées, par objet `days` (immuable) puis par réglage. @type {WeakMap<object, Map<string, Record<string, Day>>>} */
const MEMO = new WeakMap();
/**
 * Les journées d'un élève telles que le coach les voit : poids, forme, repas, habitudes et photos retirés quand ils ne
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
 * partir du seuil, ou forte. Ni le reste de la forme, ni « aucune douleur ». Rien à cacher : le même objet.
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
    const told = painListOf(r).filter(p => p.score >= threshold || isSeverePain(p.score, p.note));
    if (told.length) out[key] = { ...seen[key], readiness: /** @type {any} */ ({ at: r.at, pain: told[0], ...(told.length > 1 ? { pains: told } : {}) }) };
  }
  memo.set(String(threshold), out);
  return out;
}
/** `coachDays` d'un élève du monde. @param {World} w @param {string} clientId */
export const coachDaysOf = (w, clientId) => coachDays(clientOf(w, clientId), daysOf(w, clientId));

/** Saisies d'un domaine dans une journée : pesées, formes du jour, repas, photos. @param {Day|undefined} d @param {ShareScope} scope */
function countIn(d, scope) {
  if (!d) return 0;
  if (scope === "corps") return d.weight ? 1 : 0;
  if (scope === "forme") return d.readiness ? 1 : 0;
  const l = scope === "photos" ? d.photos : d.meals;
  return Array.isArray(l) ? l.length : 0;
}

/** Saisies que le coach ne voit pas aujourd'hui dans ce domaine. @param {Client|null|undefined} client @param {Record<string, Day>} days @param {ShareScope} scope */
export function hiddenCount(client, days, scope) {
  const seen = coachDays(client, days);
  let n = 0;
  if (seen !== days) for (const key in days) if (seen[key] !== days[key]) n += countIn(days[key], scope) - countIn(seen[key], scope);
  return n;
}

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
export function privateCount(client, days, scope, now) {
  if (!client || !client.consent) return 0;
  return hiddenCount({ ...client, consent: coachSees(client, scope) ? client.consent : shareScope(client.consent, scope, true, now, { hidden: 1 }) }, days, scope);
}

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
  return [];
}

/** Le coach peut-il lire ce que cite cette décision ? @param {Client|null|undefined} client @param {Decision|null|undefined} d */
export const whyShared = (client, d) => citesOf(d).every(s => coachSees(client, s));

/**
 * Raison d'une décision telle que le coach peut la lire maintenant : la phrase d'origine, ou, si elle cite une donnée que
 * l'élève ne partage plus, une phrase sans elle. À utiliser partout où le coach lit `decision.why`.
 * @param {Client|null|undefined} client @param {Decision|null|undefined} d @returns {string}
 */
export function coachWhy(client, d) {
  if (!d) return "";
  if (whyShared(client, d)) return d.why;
  const data = d.data || {};
  const first = (client && client.firstName) || "ton élève";
  if (d.kind === "calories" && isNum(data.from) && isNum(data.to)) return `${num(data.from, 0)} → ${num(data.to, 0)} kcal par jour, avec ton accord. La raison reposait sur des données que ${first} ne partage plus.`;
  return `La raison repose sur des données que ${first} ne partage plus.`;
}
