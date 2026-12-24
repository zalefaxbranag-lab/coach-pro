// @ts-check
/* Les notifications de cet appareil, pour un vrai coach et un vrai élève : les activer d'un geste, choisir ce qu'on reçoit, voir qu'elles
   arrivent. La question du téléphone ne s'ouvre que sous le doigt de la personne, et une seule fois : on ne la pose jamais sans prévenir. */
import { html, useState } from "../../lib/html.js";
import { haptic } from "../../lib/haptics.js";
import { isIos } from "../../lib/device.js";
import { APP_NAME } from "../../config.js";
import { deNom } from "../../lib/elision.js";
import { pushDoor, useSync } from "../../sync/state.js";
import { Button, List, Notice, Row, SectionHead, ToggleRow } from "../../ui/components.js";
import { useToast } from "../../ui/screen.js";
import { troubleOf } from "./account-words.js";
import { hush } from "./hush.js";
import { InstallSheet } from "./install.js";

/** @typedef {import("../../sync/notice.js").Kind} Kind */
const NB = "\u00a0";
/** Ce qu'on peut couper, dans l'ordre où ça compte. @param {'pro'|'suivi'} ns @param {string} coach @returns {{ kind: Kind, icon: string, title: string, sub?: string }[]} */
const kindsOf = (ns, coach) => (ns === "pro"
  ? [{ kind: "alerte", icon: "triangle-alert", title: "Douleurs et alertes" }, { kind: "msg", icon: "message-circle", title: "Messages" },
    { kind: "seance", icon: "dumbbell", title: "Séances faites" }, { kind: "bilan", icon: "flag", title: "Bilans et arrivées" }]
  : [{ kind: "msg", icon: "message-circle", title: `Messages ${deNom(coach || "ton coach")}` }, { kind: "suivi", icon: "clipboard-list", title: "Changements dans ton suivi", sub: "Programme, séance déplacée…" }]);

/** Où les débloquer, quand elles ont été refusées. */
const unblock = () => (isIos() ? `Elles sont bloquées. Ouvre Réglages, puis Notifications, puis ${APP_NAME}, et autorise-les.`
  : `Elles sont bloquées. Ouvre les réglages de ton navigateur et autorise les notifications pour ${APP_NAME}.`);

/** Allumer, éteindre, essayer : les mêmes mots partout. */
export function useNotify() {
  const toast = useToast();
  useSync();
  const [busy, setBusy] = useState("");
  const door = pushDoor();
  /** @param {string} what @param {() => Promise<void>} f */
  const run = async (what, f) => {
    if (busy) return;
    setBusy(what);
    try { await f(); } catch (e) { toast(troubleOf(e).text, { tone: "danger" }); }
    setBusy("");
  };
  return {
    busy, prefs: door ? door.prefs : null, way: door ? door.way() : "non",
    // Rien n'est attendu avant la question du téléphone : Safari ne l'ouvre que dans le geste.
    on: () => run("on", async () => {
      if (!door) return;
      const said = await door.on();
      if (said === "ok") { haptic("success"); toast("Notifications activées.", { tone: "ok", icon: "bell" }); return; }
      hush("notif", said === "refus" ? 90 : 3);
      if (said === "refus") toast(unblock());
    }),
    off: () => run("off", async () => { if (door) await door.off(); hush("notif", 90); }),
    /** @param {Kind[]} list */
    choose: list => run("choix", async () => { if (door) await door.choose(list); }),
    test: () => run("essai", async () => {
      if (door && await door.test()) toast("Partie. Elle arrive dans quelques secondes.", { tone: "ok", icon: "bell" });
      else toast("Elle n'est pas partie. Coupe les notifications, puis remets-les.", { tone: "danger" });
    }),
  };
}

/** La section de « Mon compte ». Rien quand cet appareil n'en reçoit pas. @param {{ ns: 'pro'|'suivi', coach: string }} props */
export function NotifyCard({ ns, coach }) {
  const n = useNotify(), [icon, setIcon] = useState(false);
  if (!n.prefs || (n.way === "non" && !isIos())) return null;
  const why = ns === "pro" ? "Un élève t'écrit, finit sa séance ou a mal : tu le sais tout de suite." : `Quand ${coach || "ton coach"} t'écrit ou change ton programme.`;
  const on = n.prefs.on && n.way === "oui", off = n.prefs.off;
  return html`<section class="stack" style="--gap:10px"><${SectionHead} title="Notifications" />
    ${n.way === "refus" ? html`<${Notice} tone="warn" icon="bell">${unblock()}<//>`
      : n.way === "non" ? html`<${Notice} tone="neutral" icon="bell">${`Mets ton iPhone à jour (iOS 16.4 ou plus) pour les recevoir.`}<//>`
      : n.way === "icone" ? html`<${List}><${Row} icon="bell" title="Notifications" sub="Sur iPhone, c'est l'icône de l'écran d'accueil qui les reçoit." onClick=${() => setIcon(true)} /><//>`
      : html`<${List}>
        <${ToggleRow} icon="bell" title="Sur cet appareil" sub=${on ? undefined : why} checked=${on} disabled=${!!n.busy} onChange=${(/** @type {boolean} */ v) => (v ? n.on() : n.off())} />
        ${on && kindsOf(ns, coach).map(k => html`<${ToggleRow} key=${k.kind} icon=${k.icon} tone="neutral" title=${k.title} sub=${k.sub} checked=${!off.includes(k.kind)} disabled=${!!n.busy}
          onChange=${(/** @type {boolean} */ v) => n.choose(v ? off.filter(x => x !== k.kind) : [...off, k.kind])} />`)}
      <//>
      ${on && html`<${Button} kind="ghost" size="s" loading=${n.busy === "essai"} onClick=${n.test}>${`M'en envoyer une pour voir`}<//>`}`}
    <${InstallSheet} open=${icon} onClose=${() => setIcon(false)} coach=${coach || null} />
  </section>`;
}
