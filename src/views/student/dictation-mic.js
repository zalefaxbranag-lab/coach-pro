// @ts-check
/* Dictée (EQ-23) : un gros micro qui dicte vraiment, avec la dictée du navigateur quand elle existe ; sinon, le clavier
   dessiné, son micro entouré. Ce qui est dicté s'ajoute au champ : l'élève relit avant d'analyser, rien n'est noté
   sans son accord. Le micro ne s'ouvre qu'au toucher, et s'arrête en quittant l'écran. */
import { html, useEffect, useRef, useState } from "../../lib/html.js";
import { haptic } from "../../lib/haptics.js";
import { Icon } from "../../ui/icons.js";

/** La dictée du navigateur (SpeechRecognition), ou null si elle n'existe pas ici. @returns {any} */
export function speechCtor() {
  if (typeof window === "undefined") return null;
  const w = /** @type {any} */ (window);
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

/**
 * Ajoute un morceau dicté au texte, à la suite, avec une majuscule en début de phrase ; jamais au-delà de `max`.
 * @param {string} text @param {string} said @param {number} max
 */
export function appendSaid(text, said, max) {
  const s = String(said || "").replace(/\s+/g, " ").trim();
  if (!s) return text;
  const t = String(text || "").replace(/\s+$/, "");
  const up = s.charAt(0).toUpperCase() + s.slice(1);
  const next = !t ? up : /[.!?]$/.test(t) ? `${t} ${up}` : `${t} ${s}`;
  return next.slice(0, max);
}

/** Ce que dit chaque échec de la dictée du navigateur. */
const ERRORS = /** @type {Record<string, string>} */ ({
  "not-allowed": "Le micro est bloqué pour ce site. Autorise-le dans les réglages du navigateur, ou utilise le micro de ton clavier.",
  "service-not-allowed": "La dictée n'est pas disponible ici. Utilise le micro de ton clavier, ou écris.",
  network: "La dictée a besoin d'internet. Écris ton texte, ou utilise le micro de ton clavier.",
  "no-speech": "Je n'ai rien entendu. Touche le micro, puis parle.",
  "audio-capture": "Aucun micro trouvé. Écris ton texte.",
});
const FAILED = "La dictée n'a pas marché. Écris ton texte, ou utilise le micro de ton clavier.";

/**
 * Le micro de la page de dictée. `onSaid` reçoit chaque phrase reconnue (à ajouter au champ).
 * @param {{ onSaid: (said: string) => void, disabled?: boolean }} p
 */
export function DictMic({ onSaid, disabled = false }) {
  const Ctor = speechCtor();
  const [on, setOn] = useState(false);
  const [live, setLive] = useState("");
  const [err, setErr] = useState("");
  const rec = useRef(/** @type {any} */ (null));
  const said = useRef(onSaid);
  said.current = onSaid;
  // En quittant l'écran : le micro se coupe.
  useEffect(() => () => { const r = rec.current; rec.current = null; if (r) { try { r.abort(); } catch { /* déjà coupé */ } } }, []);
  // Analyse lancée : on arrête d'écouter.
  useEffect(() => { if (disabled && rec.current) { try { rec.current.stop(); } catch { /* déjà coupé */ } } }, [disabled]);
  if (!Ctor) return html`<${KeyboardMic} />`;

  const stop = () => { haptic("tick"); try { if (rec.current) rec.current.stop(); } catch { /* déjà coupé */ } };
  const start = () => {
    setErr("");
    setLive("");
    /** @type {any} */ let r;
    try {
      r = new Ctor();
      r.lang = "fr-FR";
      r.interimResults = true;
      r.continuous = true;
      r.maxAlternatives = 1;
    } catch { setErr(FAILED); return; }
    r.onresult = (/** @type {any} */ e) => {
      let fin = "";
      let mid = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const x = e.results[i];
        if (x.isFinal) fin += ` ${x[0].transcript}`;
        else mid += ` ${x[0].transcript}`;
      }
      if (fin.trim()) said.current(fin);
      setLive(mid.trim());
    };
    r.onerror = (/** @type {any} */ e) => { const code = e && e.error; if (code !== "aborted") setErr(ERRORS[code] || FAILED); };
    r.onend = () => { if (rec.current === r) rec.current = null; setOn(false); setLive(""); };
    try { r.start(); rec.current = r; setOn(true); haptic("tick"); } catch { setErr(FAILED); }
  };
  return html`<div class="sc-mic">
    <button type="button" class=${`sc-mic-btn${on ? " on" : ""}`} aria-pressed=${String(on)} disabled=${disabled && !on}
      aria-label=${on ? "Arrêter la dictée" : "Dicter avec le micro"} onClick=${on ? stop : start}>
      <${Icon} name=${on ? "square" : "mic"} />
    </button>
    <div class="sc-mic-text" aria-live="polite">
      <b>${on ? "Je t'écoute…" : "Touche le micro et parle"}</b>
      ${err ? html`<span class="sc-mic-err">${err}</span>`
        : on && live ? html`<span class="sc-mic-live">${live}</span>`
        : html`<span>${on ? "Touche encore pour arrêter. Tu relis avant d'analyser." : "La dictée de ton navigateur écrit ce que tu dis. Tu relis avant d'analyser."}</span>`}
    </div>
  </div>`;
}

/* Rangées de touches du clavier dessiné (x de départ, nombre de touches). */
const ROWS = [[6, 10], [12, 9], [24, 7]];

/** Sans dictée du navigateur : le clavier du téléphone, son micro entouré. */
function KeyboardMic() {
  return html`<div class="sc-mic">
    <svg class="sc-kbd" viewBox="0 0 132 82" role="img" aria-label="Clavier du téléphone, son micro entouré">
      <rect class="b" x="0" y="0" width="132" height="82" rx="10" />
      ${ROWS.map(([x0, n], row) => Array.from({ length: n }, (_, k) => html`<rect key=${`${row}-${k}`} class="k" x=${x0 + k * 12} y=${7 + row * 14} width="9.5" height="11" rx="2" />`))}
      <rect class="k" x="6" y="49" width="18" height="11" rx="2" />
      <rect class="k" x="27" y="49" width="70" height="11" rx="2" />
      <rect class="k" x="100" y="49" width="26" height="11" rx="2" />
      <rect class="m" x="113" y="64.5" width="5" height="8.5" rx="2.5" />
      <path class="mm" d="M110.5 70.5a5 5 0 0 0 10 0M115.5 75.5v2" />
      <circle class="r" cx="115.5" cy="70.5" r="9" />
    </svg>
    <div class="sc-mic-text">
      <b>Pour dicter : le micro de ton clavier</b>
      <span>Touche-le (en bas du clavier), parle, puis relis avant d'analyser.</span>
    </div>
  </div>`;
}
