// @ts-check
/* Les vrais espaces : celui d'un coach (« pro ») et celui d'un élève suivi (« suivi »). Ils s'ouvrent avec le compte de ce téléphone,
   sont reliés aux autres en direct (src/sync/live.js) et marchent sans réseau : ce qui attend part tout seul. L'écran ne parle de la
   liaison que quand il y a quelque chose à dire. */
import { html, useEffect, useState } from "../../lib/html.js";
import { store, useWorld, logError } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { clean } from "../../lib/format.js";
import { APP_NAME } from "../../config.js";
import { deNom } from "../../lib/elision.js";
import { Button, Field, Input } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { Say } from "../../ui/say.js";
import { Boot } from "../../ui/boot-view.js";
import { Screen, useConfirm, useToast } from "../../ui/screen.js";
import { closeLinked, forgetHere, iconPass, newCoach, onShutOut, openLinked } from "../../sync/live.js";
import { useSync } from "../../sync/state.js";
import { AccentSync, spaceFailure } from "./spaces.js";
import { noteReal, realHints, shown } from "./kept.js";
import { WorldSync } from "./world-sync.js";
import { AccountPage } from "./account-page.js";
import { Stranger } from "./guests.js";
import { LinkTip } from "./link-tips.js";

/** @typedef {import("../../sync/live.js").LinkedNs} LinkedNs */
/** @typedef {import("../../lib/types.js").World} World */

/** La personne à qui cet espace appartient, si son monde est arrivé. @param {World} w @param {LinkedNs} ns */
export const ownerOf = (w, ns) => (ns === "pro" ? w.coach : w.clients.find(c => c.id === w.me.clientId) || null);

/**
 * L'espace d'un compte de ce téléphone : ouvert, relié, puis affiché. Sinon, un écran dit pourquoi, avec le geste qui en sort.
 * @param {{ ns: LinkedNs, children?: any }} props
 */
export function LinkedSpace({ ns, children }) {
  const [state, setState] = useState(/** @type {'attente'|'ouvert'|'rien'|'coupé'|'dehors'|'panne'} */ ("attente"));
  const [failure, setFailure] = useState(/** @type {unknown} */ (null));
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    setState("attente");
    openLinked(ns).then(s => { if (alive) setState(s); }, e => { if (alive) { logError(`espace:${ns}`, e); setFailure(e); setState("panne"); } });
    return () => { alive = false; closeLinked(ns); };
  }, [ns, attempt]);
  useEffect(() => onShutOut(n => { if (n === ns) { noteReal(ns, null); setState("dehors"); } }), [ns]);
  useEffect(() => {
    const again = (/** @type {string} */ n) => { if (n === ns) setAttempt(a => a + 1); };
    shown.add(again);
    return () => { shown.delete(again); };
  }, [ns]);
  if (state === "rien") return html`<${NoAccount} ns=${ns} />`;
  if (state === "coupé") return html`<${CutOff} ns=${ns} />`;
  if (state === "dehors") return html`<${ShutOut} />`;
  if (state === "panne") {
    const f = spaceFailure(failure);
    return html`<${Screen} noTabs><${Say} icon="triangle-alert" title=${f.title} text=${f.text} role="alert">
      <${Button} size="l" block icon="rotate-ccw" onClick=${() => setAttempt(a => a + 1)}>Réessayer<//>
    <//><//>`;
  }
  if (state !== "ouvert" || !store.has() || store.ns !== ns) return html`<${Boot} />`;
  return html`<${Inside} ns=${ns}>${children}<//>`;
}

/** @param {{ ns: LinkedNs, children?: any }} props */
function Inside({ ns, children }) {
  const w = useWorld(), s = useSync(), nav = useNav(), me = ownerOf(w, ns);
  const name = me ? me.firstName : "", coach = ns === "suivi" && w.coach ? w.coach.firstName : "";
  // L'accueil nomme cet espace sans l'ouvrir ; l'icône de l'écran d'accueil (iPhone) y mène sans mot de passe.
  useEffect(() => { if (name) noteReal(ns, coach ? { name, coach } : { name }); }, [ns, name, coach]);
  useEffect(() => { if (s.ready && !s.out) void iconPass(ns); }, [ns, s.ready, s.out]);
  if (s.out) return html`<${CutOff} ns=${ns} />`;
  if (!me) return html`<${AccentSync} />${ns === "pro" && s.ready ? html`<${FirstName} />` : html`<${Coming} ns=${ns} />`}`;
  return html`<${AccentSync} /><${WorldSync} ns=${ns} />${nav.path === `/${ns}/compte` ? html`<${Screen} noTabs><${AccountPage} ns=${ns} /><//>` : children}`;
}

/** Le monde de cet espace arrive (nouvel appareil, premier lancement). @param {{ ns: LinkedNs }} props */
function Coming({ ns }) {
  const nav = useNav(), s = useSync();
  const [slow, setSlow] = useState(false);
  useEffect(() => { const t = setTimeout(() => setSlow(true), 7000); return () => clearTimeout(t); }, []);
  const off = s.phase === "off", coach = realHints().suivi?.coach || "Ton coach";
  const text = off ? "Pas de réseau. Ça reprend tout seul dès qu'il revient."
    : ns === "suivi" && s.ready ? `Le lien marche. Il reste à ${coach === "Ton coach" ? "ton coach" : coach} d'ouvrir ${APP_NAME} avec du réseau pour t'envoyer ton suivi.`
    : slow ? "Le réseau est lent. Ça avance." : "Quelques secondes, la première fois.";
  return html`<${Screen} noTabs><${Say} title=${ns === "pro" ? "Ton espace arrive" : "Ton suivi arrive"} text=${html`<span role="status">${text}</span>`} busy>
    ${(slow || off) && html`<${Button} kind="ghost" block onClick=${() => nav.go("/", { replace: true })}>Retour à l'accueil<//>`}
  <//><//>`;
}

/** Le compte existe, mais son profil ne s'est jamais rangé (téléphone éteint au mauvais moment) : on ne redemande que le prénom. */
function FirstName() {
  const [first, setFirst] = useState("");
  const go = () => { if (clean(first, 40)) store.update("Profil", w => (w.coach ? w : { ...w, coach: newCoach(first) }), { undoable: false }); };
  return html`<${Screen} noTabs><${Say} title="Comment tu t'appelles ?" text="C'est le nom que tes élèves verront.">
    <${Field}><${Input} value=${first} onInput=${setFirst} maxLength=${40} label="Ton prénom" placeholder="Ton prénom" autoComplete="given-name" enterKeyHint="go" onEnter=${go} /><//>
    <${Button} size="l" block disabled=${!clean(first, 40)} onClick=${go}>Ouvrir mon espace<//>
  <//><//>`;
}

/** Une adresse d'espace ouverte sur un téléphone qui n'a pas ce compte. @param {{ ns: LinkedNs }} props */
function NoAccount({ ns }) {
  const nav = useNav();
  return html`<${Screen} noTabs>${ns === "pro"
    ? html`<${Say} title="Ton espace n'est pas encore sur cet appareil" text="Connecte-toi pour le retrouver, ou crée le tien.">
      <${Button} size="l" block onClick=${() => nav.go("/connexion", { replace: true })}>Me connecter<//>
      <${Button} kind="secondary" size="l" block onClick=${() => nav.go("/creer", { replace: true })}>Créer mon espace<//>
    <//>`
    : html`<${Say} title="Ton suivi n'est pas encore sur cet appareil" text="Rouvre le lien envoyé par ton coach : il t'y ramène.">
      <${Button} size="l" block onClick=${() => nav.go("/?lien=1", { replace: true })}>Coller mon lien<//>
      <${Button} kind="ghost" size="l" block onClick=${() => nav.go("/connexion", { replace: true })}>J'ai un mot de passe<//>
    <//>`}<//>`;
}

/** Entré avec le lien de quelqu'un, qui n'a pas reconnu cet appareil : plus rien n'est là. */
function ShutOut() {
  const nav = useNav();
  return html`<${Screen} noTabs><${Say} icon="lock" title="Cet accès a été coupé" text="La personne à qui est ce suivi n'a pas reconnu cet appareil. Rien n'en reste ici."
    foot=${html`<p class="li-small">C'était toi ? Ton mot de passe, ou un nouveau lien de ton coach, t'y ramène.</p>`}>
    <${Button} size="l" block onClick=${() => nav.go("/", { replace: true })}>Retour à l'accueil<//>
  <//><//>`;
}

/** Déconnecté depuis un autre appareil (téléphone perdu, vendu…) : rien ne se lit plus ici, et rien ne s'efface sans la personne. @param {{ ns: LinkedNs }} props */
function CutOff({ ns }) {
  return html`<${Screen} noTabs><${CutOffIn} ns=${ns} /><//>`;
}
/** @param {{ ns: LinkedNs }} props */
function CutOffIn({ ns }) {
  const nav = useNav(), confirm = useConfirm(), toast = useToast();
  const erase = async () => {
    const ok = await confirm({ title: "Effacer de cet appareil ?", text: "Ton compte et tout ce qu'il contient restent en ligne. Seule la copie rangée ici s'efface, avec ce qui n'était pas encore parti.", confirmLabel: "Effacer", danger: true });
    if (!ok) return;
    try { await forgetHere(ns, () => { noteReal(ns, null); nav.go("/", { replace: true }); }); } catch (e) { logError("oubli", e); toast("Rien n'a pu s'effacer. Réessaie dans un instant.", { tone: "danger" }); }
  };
  return html`<${Say} icon="log-out" title="Cet appareil n'est plus relié à ton compte" text="Il a été déconnecté depuis un autre. Tes données sont toujours là.">
    ${ns === "suivi" && html`<${Button} size="l" block onClick=${() => nav.go("/?lien=1", { replace: true })}>Coller le lien de mon coach<//>`}
    <${Button} kind=${ns === "pro" ? "primary" : "secondary"} size="l" block onClick=${() => nav.go("/connexion", { replace: true })}>${ns === "pro" ? "Me reconnecter" : "J'ai un mot de passe"}<//>
    <${Button} kind="ghost" block onClick=${erase}>Effacer ce qui reste ici<//>
  <//>`;
}

/**
 * En haut de l'écran, une seule chose à la fois, seulement quand ça compte : ce suivi a été fermé de l'autre côté, quelqu'un d'autre
 * vient d'y entrer, plus de place, du travail attend le réseau ; sinon, un conseil (link-tips.js).
 * @param {{ ns: LinkedNs }} props
 */
export function LinkTop({ ns }) {
  const w = useWorld(), s = useSync(), nav = useNav();
  const waiting = s.phase === "off" && s.pending > 0;
  // Un tunnel, un ascenseur : quelques secondes sans réseau ne méritent pas un message.
  const [late, setLate] = useState(false);
  useEffect(() => { if (!waiting) { setLate(false); return undefined; } const t = setTimeout(() => setLate(true), 5000); return () => clearTimeout(t); }, [waiting]);
  const closed = ns === "suivi" && !!w.me.clientId && s.lost.has(w.me.clientId);
  if (closed) {
    return html`<div class="link-top warn" role="status"><${Icon} name="log-out" /><span class="grow">${`Ce lien est fermé. Demande le nouveau${w.coach ? ` à ${w.coach.firstName}` : ""}.`}</span>
      <button type="button" onClick=${() => nav.go("/?lien=1")}>Le coller</button></div>`;
  }
  if (ns === "suivi" && s.guest) return html`<${Stranger} key=${s.guest.at} guest=${s.guest} />`;
  if (s.phase === "full") return html`<div class="link-top warn" role="status"><${Icon} name="triangle-alert" /><span class="grow">Plus de place en ligne : tes derniers changements restent sur cet appareil.</span></div>`;
  if (late) return html`<div class="link-top" role="status"><${Icon} name="wifi-off" /><span class="grow">Pas de réseau. Tout est gardé ici, ça partira tout seul.</span></div>`;
  return s.ready ? html`<${LinkTip} ns=${ns} />` : null;
}

/** « l'espace de Léa », « ton suivi avec Léa » : les deux espaces d'un téléphone, nommés pareil partout. @param {LinkedNs} ns */
export function spaceName(ns) {
  const h = realHints()[ns];
  return ns === "pro" ? (h ? `l'espace ${deNom(h.name)}` : "ton espace coach") : h && h.coach ? `ton suivi avec ${h.coach}` : "ton suivi";
}
