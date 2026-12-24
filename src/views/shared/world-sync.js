// @ts-check
/* Horloges du monde : le moteur rattrape la journée (séances décalées, bilans du jour) au chargement, toutes les
   minutes et au retour sur l'app ; en démo, le scénario en direct avance tout seul. Rien n'est dessiné. */
import { html, useEffect } from "../../lib/html.js";
import { store, useWorld } from "../../lib/store.js";
import * as E from "../../engine/index.js";
import { invitedPhone } from "../../engine/reach.js";
import * as LIVE from "../../demo/live.js";
import { phoneTz } from "../../lib/dates.js";
import { followDemo } from "./spaces.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Ns} Ns */

/**
 * Téléphone de l'élève lui-même (espace solo, vrai suivi, ou arrivé par un lien de la démo) : sa journée suit l'heure de son
 * téléphone, en voyage aussi (C14). Jamais dans la démo partagée : le téléphone du coach n'est pas celui de l'élève. Le moteur garde
 * les jours déjà notés et leurs heures d'alors (`moveZone`, engine/fuseau.js). Chez un vrai coach, c'est son heure à lui qui suit : elle
 * sert à ses mois, à ses échéances, et aux élèves qu'il ajoute.
 * @param {World} w @param {Ns} ns @param {string|undefined} tz @param {number} now
 */
export function followPhone(w, ns, tz, now) {
  if (ns === "pro") return tz && w.coach && w.coach.timezone !== tz ? { ...w, coach: { ...w.coach, timezone: tz } } : w;
  const me = w.me ? E.clientOf(w, w.me.clientId) : null;
  if (!me || !tz || me.timezone === tz || !(ns === "solo" || ns === "suivi" || invitedPhone(w))) return w;
  return E.moveZone(w, { clientId: me.id, timezone: tz }, now);
}

/** L'heure du téléphone à la dernière lecture. @type {string|undefined} */
let zone;
/** @param {Ns} ns @param {boolean} [back] l'espace vient de s'ouvrir, ou d'être retrouvé */
function syncNow(ns, back = false) {
  if (!store.has() || store.ns !== ns) return;
  const now = Date.now(), before = store.get(), tz = phoneTz();
  // L'heure du téléphone se relit en ouvrant l'app, ou quand elle change : deux appareils de la même personne, restés ouverts dans deux
  // pays, ne se la disputent pas chaque minute.
  const moved = back || tz !== zone;
  zone = tz;
  store.update("Mise à jour", w => E.syncWorld(followPhone(w, ns, moved ? tz : undefined, now), now), { undoable: false });
  if (ns === "demo") followDemo(before, store.get());
}

/** @param {{ ns: Ns }} props */
export function WorldSync({ ns }) {
  useEffect(() => {
    syncNow(ns, true);
    const t = setInterval(() => syncNow(ns), 60000);
    const onShow = () => { if (document.visibilityState === "visible") syncNow(ns, true); };
    document.addEventListener("visibilitychange", onShow);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onShow); };
  }, [ns]);
  return ns === "demo" ? html`<${LiveRunner} />` : null;
}

/** Fait avancer le direct (étapes échues, rattrapage après une mise en veille). Une seule instance : dans l'espace démo. */
function LiveRunner() {
  const w = useWorld();
  const running = !!w.live?.running;
  useEffect(() => {
    if (!running) return undefined;
    const tick = () => {
      if (!store.has() || store.ns !== "demo") return;
      const now = Date.now();
      store.update("Direct", x => LIVE.tickLive(x, now), { undoable: false });
    };
    tick();
    const t = setInterval(tick, 500);
    const onShow = () => { if (document.visibilityState === "visible") tick(); };
    document.addEventListener("visibilitychange", onShow);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onShow); };
  }, [running]);
  return null;
}
