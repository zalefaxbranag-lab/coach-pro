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

/**
 * Téléphone de l'élève lui-même (espace solo, ou arrivé par un lien) : sa journée suit l'heure de son téléphone, en
 * voyage aussi (C14). Jamais dans la démo partagée : le téléphone du coach n'est pas celui de l'élève. Le moteur garde les
 * jours déjà notés et leurs heures d'alors (`moveZone`, engine/fuseau.js).
 * @param {import("../../lib/types.js").World} w @param {'demo'|'solo'} ns @param {string|undefined} tz @param {number} now
 */
export function followPhone(w, ns, tz, now) {
  const me = w.me ? E.clientOf(w, w.me.clientId) : null;
  if (!me || !tz || me.timezone === tz || !(ns === "solo" || invitedPhone(w))) return w;
  return E.moveZone(w, { clientId: me.id, timezone: tz }, now);
}

/** @param {'demo'|'solo'} ns */
function syncNow(ns) {
  if (!store.has() || store.ns !== ns) return;
  const now = Date.now(), before = store.get();
  store.update("Mise à jour", w => E.syncWorld(followPhone(w, ns, phoneTz(), now), now), { undoable: false });
  if (ns === "demo") followDemo(before, store.get());
}

/** @param {{ ns: 'demo'|'solo' }} props */
export function WorldSync({ ns }) {
  useEffect(() => {
    syncNow(ns);
    const t = setInterval(() => syncNow(ns), 60000);
    const onShow = () => { if (document.visibilityState === "visible") syncNow(ns); };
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
