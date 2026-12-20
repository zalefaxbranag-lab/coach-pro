// @ts-check
/* Scénario en direct de la démo : Julie fait sa séance pendant que le coach regarde (séries, douleur au genou,
   exercice remplacé, carte Sécurité en tête de file, message de fin). Le moteur (src/demo/live.js) décide de tout ;
   ici, seulement les boutons. LiveControls vit dans le menu Démo, LiveBar sous le téléphone du mode présentation.
   L'horloge qui fait avancer les étapes est dans world-sync.js. */
import { html } from "../../lib/html.js";
import { store, useWorld, useNow } from "../../lib/store.js";
import { DEMO_SEED } from "../../config.js";
import * as LIVE from "../../demo/live.js";
import { simulate } from "../../demo/simulate.js";
import { Button, Segmented, ProgressBar, Notice } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { haptic } from "../../lib/haptics.js";
import { demoProfile, makeDemo } from "./spaces.js";

/** @typedef {import("../../lib/types.js").World} World */

/** Le monde d'avant le direct, pour remettre Julie au début. Perdu au rechargement : on le recalcule alors. */
let liveBase = /** @type {World|null} */ (null);

/** L'élève du scénario. @param {World} w */
export function liveStudent(w) {
  return w.clients.find(c => c.id === "julie") || w.clients.find(c => /^julie$/i.test(c.firstName)) || null;
}

/** Durée du scénario à ×1, en minutes arrondies. */
function totalMinutes() {
  const ms = LIVE.LIVE_STEPS.reduce((a, s) => a + (Number(s.delayMs) || 0), 0);
  return Math.max(1, Math.round(ms / 60000));
}

/** @param {number} ms */
function inText(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")}`;
}

/** Lance le direct (Julie devient l'élève affichée). @param {1|4} speed */
export function startDirect(speed = 1) {
  if (!store.has() || store.ns !== "demo") return false;
  const w0 = store.get();
  const julie = liveStudent(w0);
  if (!julie) return false;
  liveBase = w0;
  const now = Date.now();
  const next = store.update("Direct lancé", w => {
    const shown = w.me.clientId === julie.id ? w : { ...w, me: { clientId: julie.id } };
    return LIVE.startLive(shown, now, speed);
  }, { undoable: false });
  return !!next;
}

/** @param {World} w @returns {World|null} */
function baseFor(w) {
  if (liveBase && liveBase.createdAt === w.createdAt) return liveBase;
  // Page rechargée pendant le direct : la même graine au même instant redonne exactement la démo de départ.
  try {
    const p = demoProfile();
    const fresh = simulate({ seed: DEMO_SEED, now: w.createdAt, coachName: p ? `${p.firstName} ${p.lastName}`.trim() : undefined, color: p?.color || undefined });
    return fresh && fresh.createdAt === w.createdAt ? fresh : null;
  } catch { return null; }
}

/** Remet Julie comme avant le direct. Renvoie false si la démo a dû être recréée en entier. */
export async function resetDirect() {
  if (!store.has() || store.ns !== "demo") return false;
  const base = baseFor(store.get());
  if (!base) { await makeDemo(); liveBase = null; return false; }
  store.update("Direct remis à zéro", w => LIVE.resetLive(w, base), { undoable: false });
  return true;
}

/** @param {(w: World, now: number) => World} fn @param {string} label */
function act(fn, label) {
  const now = Date.now();
  haptic("tap");
  store.update(label, w => fn(w, now), { undoable: false });
}

const SPEEDS = [{ value: 1, label: "×1 · temps réel" }, { value: 4, label: "×4 · rapide" }];

/** Les commandes complètes, dans le menu Démo. */
export function LiveControls() {
  const w = useWorld();
  const now = useNow(1000);
  const toast = useToast();
  const julie = liveStudent(w);
  const s = LIVE.liveState(w, now);
  const started = s.running || s.done || s.step > 0;
  const speed = s.speed === 4 ? 4 : 1;
  if (!julie) return html`<${Notice} tone="info" icon="circle-play">Le scénario en direct suit Julie, absente de cette démo. « Repartir de zéro » la fait revenir.<//>`;
  const name = julie.firstName;
  const reset = async () => {
    haptic("tap");
    const ok = await resetDirect().catch(() => null);
    if (ok === null) toast("La démo n'a pas pu être remise en état. Réessaie.", { tone: "danger" });
    else toast(ok ? `${name} est revenue au début.` : "La démo est revenue à son départ.", { tone: "ok" });
  };
  const steps = html`<ol class="live-steps" aria-label="Étapes du scénario">
    ${LIVE.LIVE_STEPS.map((st, i) => {
      const done = i < s.step;
      const cur = !s.done && i === s.step && started;
      return html`<li key=${st.id} class=${done ? "done" : cur ? "cur" : ""} aria-current=${cur ? "step" : undefined}>
        <span class="mk" aria-hidden="true">${done ? html`<${Icon} name="check" size=${14} stroke=${3} />` : i + 1}</span>
        <span class="clamp1">${st.label}</span>
      </li>`;
    })}
  </ol>`;
  if (!started) {
    return html`<div class="live-box stack" style="--gap:12px">
      <div>
        <div class="strong">${name} fait sa séance, en vrai</div>
        <div class="small muted">${LIVE.LIVE_STEPS.length} étapes, environ ${totalMinutes()} min à ×1. Ses séries arrivent chez toi au fil de l'eau, une douleur au genou fait remplacer l'exercice et passe en tête de ta file.</div>
      </div>
      <${Segmented} value=${speed} options=${SPEEDS} label="Vitesse du direct" onChange=${(/** @type {number} */ v) => { const sp = v === 4 ? 4 : 1; if (s.speed !== sp) act((x, t) => LIVE.setLiveSpeed(x, sp, t), "Vitesse du direct"); }} />
      <${Button} icon="play" block onClick=${() => { haptic("success"); if (!startDirect(speed)) toast("Le direct n'a pas pu démarrer.", { tone: "danger" }); }}>Lancer le direct<//>
    </div>`;
  }
  return html`<div class="live-box stack" style="--gap:12px">
    <div aria-live="polite">
      <div class="strong clamp2">${s.done ? "Scénario terminé" : `Étape ${Math.min(s.step + 1, s.total)} sur ${s.total} · ${s.label}`}</div>
    </div>
    <${ProgressBar} value=${s.done ? 1 : s.step / Math.max(1, s.total)} tone=${s.done ? "ok" : "accent"} label="Avancement du direct" />
    ${s.done
      ? html`<${Notice} tone="ok" icon="circle-check">La carte Sécurité de ${name} et son message t'attendent dans « À traiter ».<//>`
      : html`<div class="small muted">${s.paused ? "En pause." : s.next ? `Ensuite : ${s.next.label}, dans ${inText(s.next.inMs)}.` : ""}</div>`}
    ${!s.done && html`<div class="hstack" style="--gap:8px">
      <${Button} kind="secondary" icon=${s.paused ? "play" : "pause"} block
        onClick=${() => act((x, t) => (s.paused ? LIVE.resumeLive(x, t) : LIVE.pauseLive(x, t)), s.paused ? "Direct repris" : "Direct en pause")}>${s.paused ? "Reprendre" : "Pause"}<//>
      <${Button} kind="secondary" icon="arrow-right" block onClick=${() => act((x, t) => LIVE.stepLive(x, t), "Étape suivante")}>Étape suivante<//>
    </div>`}
    ${!s.done && html`<${Segmented} value=${speed} options=${SPEEDS} label="Vitesse du direct" onChange=${(/** @type {number} */ v) => act((x, t) => LIVE.setLiveSpeed(x, v === 4 ? 4 : 1, t), "Vitesse du direct")} />`}
    ${steps}
    <div class="hstack" style="--gap:8px">
      ${s.done && html`<${Button} icon="repeat" block onClick=${async () => { await reset(); startDirect(speed); }}>Rejouer<//>`}
      <${Button} kind=${s.done ? "secondary" : "ghost"} icon="rotate-ccw" block onClick=${reset}>Remettre ${name} au début<//>
    </div>
  </div>`;
}

/** Barre compacte sous le téléphone (mode présentation). */
export function LiveBar() {
  const w = useWorld();
  const now = useNow(1000);
  const toast = useToast();
  const julie = liveStudent(w);
  if (!julie) return null;
  const s = LIVE.liveState(w, now);
  const started = s.running || s.done || s.step > 0;
  const speed = s.speed === 4 ? 4 : 1;
  if (!started) {
    return html`<div class="livebar" role="group" aria-label="Scénario en direct">
      <span class="lb-text">Direct : ${julie.firstName} fait sa séance, ta file réagit en vrai.</span>
      <button type="button" aria-pressed=${String(speed === 4)} onClick=${() => act((x, t) => LIVE.setLiveSpeed(x, speed === 4 ? 1 : 4, t), "Vitesse du direct")} aria-label="Vitesse ×4">×4</button>
      <button type="button" onClick=${() => { haptic("success"); if (!startDirect(speed)) toast("Le direct n'a pas pu démarrer.", { tone: "danger" }); }}><${Icon} name="play" />Lancer</button>
    </div>`;
  }
  const text = s.done ? "Scénario terminé · regarde « À traiter »"
    : `${Math.min(s.step + 1, s.total)}/${s.total} · ${s.label}${s.paused ? " · en pause" : s.next ? ` · suite dans ${inText(s.next.inMs)}` : ""}`;
  return html`<div class="livebar" role="group" aria-label="Scénario en direct">
    <span class="lb-text" title=${text}>${text}</span>
    <${ProgressBar} value=${s.done ? 1 : s.step / Math.max(1, s.total)} label="Avancement du direct" />
    ${!s.done && html`<button type="button" aria-label=${s.paused ? "Reprendre" : "Pause"}
      onClick=${() => act((x, t) => (s.paused ? LIVE.resumeLive(x, t) : LIVE.pauseLive(x, t)), s.paused ? "Direct repris" : "Direct en pause")}><${Icon} name=${s.paused ? "play" : "pause"} /></button>`}
    ${!s.done && html`<button type="button" aria-label="Étape suivante" onClick=${() => act((x, t) => LIVE.stepLive(x, t), "Étape suivante")}><${Icon} name="arrow-right" /></button>`}
    ${!s.done && html`<button type="button" aria-pressed=${String(speed === 4)} aria-label="Vitesse ×4" onClick=${() => act((x, t) => LIVE.setLiveSpeed(x, speed === 4 ? 1 : 4, t), "Vitesse du direct")}>×4</button>`}
    <button type="button" aria-label=${`Remettre ${julie.firstName} au début`} onClick=${async () => {
      haptic("tap");
      const ok = await resetDirect().catch(() => null);
      if (ok === null) toast("La démo n'a pas pu être remise en état. Réessaie.", { tone: "danger" });
    }}><${Icon} name="rotate-ccw" /></button>
  </div>`;
}
