// @ts-check
/* Ce qu'une notification dit à l'autre téléphone. Écrite ici, par celui qui envoie, puis chiffrée pour chaque appareil visé : le serveur
   n'en lit rien. Un écran verrouillé se lit par-dessus l'épaule : jamais ce qui touche à la santé, seulement « ouvre son suivi ». Pur. */
import { sealPush } from "./seal-push.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {'msg'|'alerte'|'seance'|'bilan'|'suivi'} Kind */
/** Un enregistrement qui part : sa valeur, et la dernière version commune (absente : il est neuf). @typedef {{ id: string, val: any, base?: any, fresh: boolean }} Going */
/** @typedef {{ id: string, kind: Kind, line: string, to: string }} News */
/** L'abonnement d'un appareil, partagé chiffré entre gens reliés : ses deux clés, à qui il est, ce qu'il ne veut pas recevoir. @typedef {{ r: 'coach'|'eleve', p: string, a: string, at: number, off?: Kind[] }} PushKey */

/** Ce que chacun peut choisir de recevoir, dans l'ordre d'importance. @type {Record<'coach'|'eleve', Kind[]>} */
export const KINDS = { coach: ["alerte", "msg", "seance", "bilan"], eleve: ["msg", "suivi"] };
const RANK = /** @type {Kind[]} */ (["alerte", "msg", "bilan", "seance", "suivi"]);
/** Au-delà, ce qui s'est passé hors ligne se lit dans l'app ; un message, lui, prévient toujours. */
const OLD_MS = 2 * 86400000;
const TTL_S = 3 * 86400;
/** Mots qu'un écran verrouillé ne montre pas. */
const PRIVATE = /m[ée]dic|m[ée]decin|sant[ée]|douleur|alerte|bless|enceinte|grossesse|r[èe]gles|cycle|poids|kcal|calorie/i;

/** @param {unknown} s @param {number} [max] */
const cut = (s, max = 220) => { const t = String(s || "").replace(/\s+/g, " ").trim(); return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t; };
/** @param {any} m */
const said = m => (m.kind === "vocal" ? `Note vocale${m.sec ? ` (${Math.floor(m.sec / 60)}:${String(Math.round(m.sec) % 60).padStart(2, "0")})` : ""}`
  : m.kind === "photo" ? (m.text ? `Photo : ${cut(m.text)}` : "Photo") : m.kind === "texte" ? cut(m.text) : "");

/** Ce qui, dans un envoi, mérite de prévenir l'autre. `role` : qui envoie. @param {{ role: 'coach'|'eleve', w: World, cid: string, rows: Going[], now: number }} p @returns {News[]} */
export function newsOf({ role, w, cid, rows, now }) {
  /** @type {News[]} */
  const out = [];
  const file = `/pro/eleve/${encodeURIComponent(cid)}`;
  /** @param {string} id @param {Kind} kind @param {string} line @param {string} to */
  const add = (id, kind, line, to) => { if (line) out.push({ id, kind, line, to }); };
  for (const { id, val, base, fresh } of rows) {
    if (!val) continue;
    if (id.startsWith("msg:")) {
      if (!fresh || val.hiddenAt || val.kind === "reaction") continue;
      if (val.from === role) { add(id, "msg", said(val), role === "eleve" ? `${file}?tab=fil` : "/suivi/fil"); continue; }
      if (val.from !== "app" || !(val.at > now - OLD_MS)) continue;
      const ref = val.ref && val.ref.type;
      if (role === "coach") add(id, "suivi", PRIVATE.test(val.text || "") ? "Du nouveau dans ton suivi." : cut(val.text), "/suivi/fil");
      else if (ref === "alerte") {
        const known = w.messages.some(m => m && m.clientId === cid && m.id !== val.id && m.ref && m.ref.type === "alerte" && m.ref.id === val.ref.id && m.at <= val.at);
        add(id, "alerte", known ? "Donne de ses nouvelles. Ouvre son suivi." : /^Douleur/.test(val.ref.label || "") ? "Signale une douleur. Ouvre son suivi." : "A besoin de toi. Ouvre son suivi dès que tu peux.", file);
      } else if (ref === "seance") add(id, "seance", cut(String(val.text || "").replace(/ Raison : .*$/, "")), file);
    } else if (role === "eleve" && id.startsWith("checkin:")) {
      if (val.status === "a_valider" && val.answers && !(base && base.answers)) add(id, "bilan", "Bilan de la semaine envoyé.", file);
    } else if (role === "eleve" && id === "client") {
      if (val.invite && val.invite.joinedAt && !(base && base.invite && base.invite.joinedAt)) add(id, "bilan", "Vient d'arriver dans ton suivi.", file);
      else if (val.status === "termine" && base && base.status !== "termine") add(id, "bilan", "A arrêté son suivi.", file);
    }
  }
  return out.sort((a, b) => RANK.indexOf(a.kind) - RANK.indexOf(b.kind));
}

/** Le texte montré à un appareil qui ne veut pas de `off`. null : rien pour lui. @param {string} who @param {News[]} news @param {Kind[]} [off] */
export function wordsOf(who, news, off = []) {
  const list = news.filter(n => !off.includes(n.kind));
  if (!list.length) return null;
  const more = list.length - 3;
  return { t: who, b: [...list.slice(0, 3).map(n => n.line), ...(more > 0 ? [`Et ${more} autre${more > 1 ? "s" : ""}.`] : [])].join("\n"), u: list[0].to, g: list[0].id, k: list[0].kind };
}

/**
 * L'annonce qui part avec un envoi : un texte chiffré par appareil de l'autre personne. null : rien à dire, ou personne à prévenir.
 * @param {{ role: 'coach'|'eleve', w: World, cid: string, rows: Going[], devices: [string, any][], now: number }} p
 * @returns {Promise<{ id: string, to: { d: string, b: string }[], urg: string, ttl: number }|null>}
 */
export async function announce({ role, w, cid, rows, devices, now }) {
  const them = devices.filter(([, v]) => v && v.r && v.r !== role && v.p && v.a).sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, 24);
  if (!them.length) return null;
  const news = newsOf({ role, w, cid, rows, now });
  if (!news.length) return null;
  const c = w.clients.find(x => x && x.id === cid), k = w.coach;
  const who = role === "coach" ? (k && k.firstName) || "Ton coach" : (c && [c.firstName, c.lastName].filter(Boolean).join(" ")) || "Un élève";
  /** @type {{ d: string, b: string }[]} */
  const to = [];
  for (const [id, v] of them) {
    const x = wordsOf(who, news, v.off);
    if (x) try { to.push({ d: id.slice("x-push:".length), b: await sealPush(v.p, v.a, JSON.stringify(x)) }); } catch { /* clés abîmées : cet appareil les refera */ }
  }
  return to.length ? { id: news[0].id, to, urg: news.some(n => n.kind === "alerte" || n.kind === "msg") ? "high" : "normal", ttl: TTL_S } : null;
}
