// @ts-check
/* « Mon compte » (coach et élève), depuis Moi : de quoi revenir si on perd tout, ses appareils, et partir. Tout ce qui ferme ou efface
   dit d'abord ce qui reste et ce qui disparaît. L'adresse et le mot de passe ne quittent jamais l'appareil (src/sync/account.js). */
import { html, useEffect, useRef, useState } from "../../lib/html.js";
import { store, useNow, useWorld } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { copyText } from "../../lib/clipboard.js";
import { fmtAgo } from "../../lib/dates.js";
import { haptic } from "../../lib/haptics.js";
import { passLink } from "../../lib/link.js";
import { deNom } from "../../lib/elision.js";
import * as E from "../../engine/index.js";
import { accounts, allSent, destroyAccount, newCode, setPassword, signOut } from "../../sync/live.js";
import { useSync } from "../../sync/state.js";
import { okMail } from "../../sync/crypt.js";
import { Button, Card, Field, Input, List, Notice, Row, SectionHead, TopBar } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { QrCode } from "../../ui/qr.js";
import { Sheet } from "../../ui/sheet.js";
import { useConfirm, useToast } from "../../ui/screen.js";
import { MailField, PasswordField } from "./account-screens.js";
import { PASS_MIN, trouble, troubleOf } from "./account-words.js";
import { noteReal } from "./kept.js";
import { NotifyCard } from "./notify.js";
import { useCutGuests } from "./guests.js";

/** @typedef {import("../../sync/live.js").LinkedNs} LinkedNs */
/** @typedef {import("./account-words.js").Trouble} Trouble */
/** Validité d'un lien de connexion fait ici (minutes) : le temps de prendre l'autre appareil. */
const LINK_MIN = 15;
const NB = "\u00a0";

/** @param {{ ns: LinkedNs }} props */
export function AccountPage({ ns }) {
  const w = useWorld(), nav = useNav(), toast = useToast(), confirm = useConfirm(), sync = useSync(), now = useNow(60000);
  const [me, setMe] = useState(/** @type {any} */ (null)), [mail, setMail] = useState("");
  const [t, setT] = useState(/** @type {Trouble|null} */ (null));
  const [open, setOpen] = useState(/** @type {''|'mdp'|'code'|'lien'|'effacer'} */ ("")), [busy, setBusy] = useState("");
  const alive = useRef(true);
  const load = async () => {
    try {
      const a = await accounts.read(ns), r = await accounts.me(ns);
      if (!alive.current) return;
      setMail((a && a.mail) || "");
      if (r.error) setT(trouble(r.error, r)); else { setMe(r); setT(null); }
    } catch (e) { if (alive.current) setT(troubleOf(e)); }
  };
  useEffect(() => { alive.current = true; void load(); return () => { alive.current = false; }; }, [ns]);
  useEffect(() => { if (sync.phase !== "off" && t && !me) void load(); }, [sync.phase]);
  const coach = ns === "suivi" && w.coach ? w.coach.firstName : "", safe = !!me && (me.password || me.recovery);
  const away = () => { noteReal(ns, null); nav.go("/", { replace: true }); };
  // Entrés avec le lien du coach après cet élève : ses autres navigateurs, ou quelqu'un d'autre.
  const guests = ns === "suivi" && me ? (me.spaces || []).flatMap((/** @type {any} */ s) => s.guests || []) : [], guest = useCutGuests(() => void load());

  /** @param {{ id: string, label: string }} d */
  const drop = async d => {
    if (!(await confirm({ title: `Déconnecter « ${d.label} » ?`, text: "Il ne recevra plus rien. Ton compte et tes données ne changent pas.", confirmLabel: "Déconnecter" }))) return;
    setBusy(d.id);
    try { const r = await accounts.dropDevice(ns, d.id); if (r.error) throw new Error(r.error); haptic("success"); toast("Appareil déconnecté.", { tone: "ok" }); await load(); } catch (e) { toast(troubleOf(e).text, { tone: "danger" }); }
    setBusy("");
  };
  const leave = async () => {
    const ok = await confirm({
      title: "Te déconnecter ici ?",
      text: safe ? "Tout reste en ligne. Reviens quand tu veux avec ton e-mail et ton mot de passe."
        : `Tu n'as pas de mot de passe${NB}: seul un nouveau lien ${deNom(coach || "ton coach")} te ramènera, et ce que tu n'as pas partagé sera perdu. Choisis plutôt un mot de passe d'abord.`,
      confirmLabel: safe ? "Me déconnecter" : "Me déconnecter quand même", danger: !safe,
    });
    if (!ok) return;
    setBusy("partir");
    try {
      if (!(await allSent())) { toast("Des changements attendent encore le réseau. Réessaie quand il revient.", { tone: "danger" }); setBusy(""); return; }
      const r = await signOut(ns, away);
      if (r.error) throw new Error(r.error);
    } catch (e) { toast(troubleOf(e).text, { tone: "danger" }); setBusy(""); }
  };

  return html`<div class="scroll"><${TopBar} title="Mon compte" fallback=${`/${ns}/moi`} />
    <div class="page li-acct">
      ${me && !me.password && html`<${Card} pad><div class="stack" style="--gap:12px">
        <div class="stack" style="--gap:4px"><h2 class="h3">Protège ton suivi</h2>
          <p class="sub" style="margin:0">Téléphone perdu ou changé${NB}? Avec un e-mail et un mot de passe, tout revient.</p></div>
        <${Button} block icon="lock" onClick=${() => setOpen("mdp")}>Choisir un mot de passe<//>
      </div><//>`}
      ${t && html`<${Notice} tone="warn" icon=${sync.phase === "off" ? "wifi-off" : "triangle-alert"} action=${html`<${Button} kind="secondary" size="s" onClick=${load}>Réessayer<//>`}>${t.text}<//>`}
      ${!me && !t && html`<p class="sub text-center" role="status">Un instant…</p>`}
      ${me && html`
        ${(me.password || me.recovery) && html`<${List}>
          ${me.password && html`<${Row} icon="user" title=${mail || "E-mail et mot de passe"} sub="Changer d'e-mail ou de mot de passe" onClick=${() => setOpen("mdp")} />`}
          <${Row} icon="lock" title="Code de secours" sub=${me.recovery ? "Tu en as un. Perdu ? Refais-le." : "Il te ramène ici si tu oublies ton mot de passe."} onClick=${() => setOpen("code")} />
        <//>`}
        <${NotifyCard} ns=${ns} coach=${coach} />
        <section class="stack" style="--gap:10px"><${SectionHead} title="Mes appareils" />
          <${List}>
            ${me.devices.map((/** @type {any} */ d) => html`<${Row} key=${d.id} icon=${/Mac|PC|Chromebook/.test(d.label) ? "laptop" : "smartphone"} tone="neutral" title=${d.label || "Appareil"}
              sub=${d.id === me.device ? "Cet appareil" : `Vu ${fmtAgo(Math.min(now, Date.parse(d.seen) || now), now)}`}
              right=${d.id !== me.device ? html`<${Button} size="s" kind="ghost" loading=${busy === d.id} label=${`Déconnecter ${d.label}`} onClick=${() => drop(d)}>Déconnecter<//>` : null} />`)}
            ${guests.length > 0 && html`<${Row} icon="shield-alert" tone="warn" title=${guests.length > 1 ? `${guests.length} autres appareils` : guests[0].on || "Autre appareil"}
              sub=${guests.length > 1 ? `Entrés avec ton lien, le dernier ${fmtAgo(guests[0].at, now)}` : `Entré avec ton lien, ${fmtAgo(guests[0].at, now)}`}
              right=${html`<${Button} size="s" kind="ghost" loading=${guest.busy} onClick=${guest.cut}>Couper<//>`} />`}
            <${Row} icon="plus" title="Ajouter un appareil" sub="Téléphone, tablette ou ordinateur" onClick=${() => setOpen("lien")} />
          <//></section>
        <div class="stack" style="--gap:4px">
          <${Button} kind="ghost" block icon="log-out" loading=${busy === "partir"} onClick=${leave}>Me déconnecter ici<//>
          <${Button} kind="ghost" block icon="trash-2" class="li-end" onClick=${() => setOpen("effacer")}>Effacer mon compte<//>
        </div>`}
    </div>
    <${Sheet} open=${open === "mdp"} onClose=${() => setOpen("")} title=${me && me.password ? "E-mail et mot de passe" : "Protège ton suivi"}>
      ${open === "mdp" && html`<${PasswordForm} ns=${ns} mail=${mail} has=${!!me && me.password} onDone=${() => { setOpen(""); toast("C'est gardé.", { tone: "ok" }); void load(); }} />`}<//>
    <${Sheet} open=${open === "code"} onClose=${() => { setOpen(""); void load(); }} title="Code de secours">${open === "code" && html`<${CodeForm} ns=${ns} has=${!!me && me.recovery} onDone=${() => { setOpen(""); void load(); }} />`}<//>
    <${Sheet} open=${open === "lien"} onClose=${() => { setOpen(""); void load(); }} title="Ajouter un appareil">${open === "lien" && html`<${LinkForm} ns=${ns} />`}<//>
    <${Sheet} open=${open === "effacer"} onClose=${() => setOpen("")} title="Effacer mon compte">${open === "effacer" && html`<${EraseForm} ns=${ns} coach=${coach} away=${away} />`}<//>
  </div>`;
}

/** @param {{ t: Trouble|null }} p */
const Says = ({ t }) => (t && !t.field ? html`<${Notice} tone="warn" icon="triangle-alert">${t.text}<//>` : null);

/** @param {{ ns: LinkedNs, mail: string, has: boolean, onDone: () => void }} props */
function PasswordForm({ ns, mail: was, has, onDone }) {
  const [mail, setMail] = useState(was), [pass, setPass] = useState(""), [busy, setBusy] = useState(false);
  const [t, setT] = useState(/** @type {Trouble|null} */ (null));
  const err = (/** @type {string} */ f) => (t && t.field === f ? t.text : undefined);
  const go = async (/** @type {Event} */ e) => {
    e.preventDefault();
    if (busy) return;
    /** @type {Trouble|null} */
    const bad = !okMail(mail) ? { field: "mail", text: "Vérifie ton e-mail." } : pass.length < PASS_MIN ? { field: "pass", text: `Il faut ${PASS_MIN} caractères au moins.` } : null;
    setT(bad);
    if (bad) { haptic("warn"); return; }
    setBusy(true);
    try {
      const r = await setPassword(ns, { mail, password: pass });
      if (r.error) { const x = trouble(r.error, r); setT({ field: x.field, text: r.error === "login_taken" ? "Cet e-mail sert déjà à un autre compte." : x.text }); setBusy(false); haptic("warn"); return; }
      haptic("success");
      onDone();
    } catch (x) { setT(troubleOf(x)); setBusy(false); }
  };
  return html`<form class="stack" style="--gap:16px" novalidate onSubmit=${go}>
    <${MailField} value=${mail} onInput=${setMail} error=${err("mail")} />
    <${PasswordField} value=${pass} onInput=${setPass} fresh label=${has ? "Nouveau mot de passe" : "Mot de passe"} hint=${`${PASS_MIN} caractères au moins. Garde-le bien : personne ne peut te le renvoyer.`} error=${err("pass")} />
    <${Says} t=${t} />
    <${Button} type="submit" size="l" block loading=${busy}>Garder<//>
  </form>`;
}

/** @param {{ ns: LinkedNs, has: boolean, onDone: () => void }} props */
function CodeForm({ ns, has, onDone }) {
  const toast = useToast();
  const [code, setCode] = useState(""), [busy, setBusy] = useState(false), [t, setT] = useState(/** @type {Trouble|null} */ (null));
  const make = async () => {
    setBusy(true); setT(null);
    try { const r = await newCode(ns); if (r.code) { haptic("success"); setCode(r.code); } else setT(trouble(r.error || "")); } catch (e) { setT(troubleOf(e)); }
    setBusy(false);
  };
  if (!code) {
    return html`<div class="stack" style="--gap:16px">
      <p class="sub" style="margin:0">Une suite de lettres et de chiffres, à garder hors de ce téléphone. Mot de passe oublié${NB}? Elle te rend ton compte.</p>
      ${has && html`<p class="sub" style="margin:0">Ton ancien code ne marchera plus.</p>`}
      <${Says} t=${t} />
      <${Button} size="l" block loading=${busy} onClick=${make}>${has ? "Faire un nouveau code" : "Voir mon code"}<//>
    </div>`;
  }
  return html`<div class="stack" style="--gap:16px">
    <p class="sub" style="margin:0">Écris-le sur papier, ou envoie-le toi. Il ne s'affichera plus.</p>
    <div class="li-rec" aria-label="Ton code de secours">${code.split("-").map(p => html`<span key=${p}>${p}</span>`)}</div>
    <${Button} size="l" block icon="copy" onClick=${async () => { if (await copyText(code)) toast("Code copié.", { tone: "ok", icon: "copy" }); else toast("Copie impossible ici : écris-le.", { tone: "danger" }); }}>Copier<//>
    <${Button} kind="ghost" block onClick=${onDone}>C'est noté<//>
  </div>`;
}

/** @param {{ ns: LinkedNs }} props */
function LinkForm({ ns }) {
  const toast = useToast();
  const [link, setLink] = useState(""), [t, setT] = useState(/** @type {Trouble|null} */ (null)), [seen, setSeen] = useState(false);
  const make = async () => { setT(null); setLink(""); try { const s = await accounts.newPass(ns, LINK_MIN); if (s) setLink(passLink(s)); else setT(trouble("")); } catch (e) { setT(troubleOf(e)); } };
  useEffect(() => { void make(); }, [ns]);
  return html`<div class="stack li-add" style="--gap:16px">
    <p class="sub" style="margin:0">Scanne ce code avec l'appareil photo de l'autre appareil${NB}: ton compte s'y ouvre.</p>
    ${t ? html`<${Notice} tone="warn" icon="triangle-alert" action=${html`<${Button} kind="secondary" size="s" onClick=${make}>Réessayer<//>`}>${t.text}<//>`
      : html`<div class="li-qr"><div class="cc-qr">${link ? html`<${QrCode} text=${link} size=${200} label="Code QR de connexion" />` : html`<div class="li-qr-wait" role="status" aria-label="Préparation du code"></div>`}</div></div>`}
    <${Button} kind="secondary" block icon="copy" disabled=${!link} onClick=${async () => { if (await copyText(link)) toast("Lien copié : ouvre-le sur l'autre appareil.", { tone: "ok", icon: "copy" }); else setSeen(true); }}>Copier le lien<//>
    ${seen && html`<p class="small wrap-any" style="margin:0;user-select:all;-webkit-user-select:all">${link}</p>`}
    <p class="small muted text-center li-safe" style="margin:0"><${Icon} name="lock" size=${14} />${`Il ouvre ton compte, une seule fois, pendant ${LINK_MIN} minutes. Ne le montre à personne.`}</p>
  </div>`;
}

/** @param {{ ns: LinkedNs, coach: string, away: () => void }} props */
function EraseForm({ ns, coach, away }) {
  const [typed, setTyped] = useState(""), [busy, setBusy] = useState(false), [t, setT] = useState(/** @type {Trouble|null} */ (null));
  const ok = typed.trim().toUpperCase() === "EFFACER";
  const go = async () => {
    if (!ok || busy) return;
    setBusy(true); setT(null);
    // Chaque élève l'apprend : son suivi se termine chez lui, au lieu d'écrire à quelqu'un qui n'est plus là.
    const token = ns === "pro" ? store.update("Fin des suivis", w => w.clients.reduce((n, c) => (c.status === "termine" ? n : E.setClientStatus(n, { clientId: c.id, status: "termine" }, Date.now())), w)) : null;
    const undo = () => { if (token) store.revert(token); };
    try {
      if (token && !(await allSent(20000))) { undo(); setT({ text: "Pas de réseau. Réessaie dès qu'il revient." }); setBusy(false); return; }
      const r = await destroyAccount(ns, away);
      if (r.error) { undo(); setT(trouble(r.error, r)); setBusy(false); }
    } catch (e) { undo(); setT(troubleOf(e)); setBusy(false); }
  };
  return html`<div class="stack" style="--gap:16px">
    <p class="sub" style="margin:0">${ns === "pro"
      ? "Tes élèves, tes programmes et tes paiements s'effacent partout, pour toujours. Chaque élève voit que son suivi est terminé, et garde ce qu'il a noté."
      : `Ton suivi s'efface partout, pour toujours : ici, et chez ${coach || "ton coach"}. Il n'y reste que ton nom, ton numéro, tes paiements et ses propres notes.`}</p>
    <p class="sub" style="margin:0">${ns === "pro" ? "Tu veux une copie ? Exporte-la d'abord : Moi, puis Mes données." : "Tu veux juste arrêter le suivi ? C'est dans Moi, et tu gardes tout."}</p>
    <${Field} label="Écris EFFACER pour confirmer"><${Input} value=${typed} onInput=${setTyped} maxLength=${12} label="Écris EFFACER pour confirmer" autoComplete="off" enterKeyHint="done" /><//>
    <${Says} t=${t} />
    <${Button} kind="danger" size="l" block disabled=${!ok} loading=${busy} onClick=${go}>Effacer pour toujours<//>
  </div>`;
}
