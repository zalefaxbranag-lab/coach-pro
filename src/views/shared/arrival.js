// @ts-check
/* L'élève ouvre le lien de son coach (`#/rejoindre?de=Léa&k=…`) : une page, un bouton, et son app est reliée. Le même lien y ramène
   ensuite aussi souvent qu'il veut. Rien n'est simulé ici : la démo a ses propres liens (invite-link.js). */
import { html, useEffect, useState } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { logError } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { copyText } from "../../lib/clipboard.js";
import { inAppBrowser, isIos } from "../../lib/device.js";
import { coachLink, realInvite } from "../../lib/link.js";
import { deNom } from "../../lib/elision.js";
import { DEFAULT_ACCENT } from "../../config.js";
import { isOffline } from "../../sync/api.js";
import { accounts, allSent, openLinked, closeLinked, signOut } from "../../sync/live.js";
import { applyAccent } from "../../ui/theme.js";
import { ready } from "../../ui/lazy.js";
import { Button, Notice } from "../../ui/components.js";
import { Say } from "../../ui/say.js";
import { useConfirm, useToast } from "../../ui/screen.js";
import { noteReal, realHints, rememberSpace } from "./kept.js";
import { Welcome } from "./arrival-hello.js";
import { trouble, troubleOf } from "./account-words.js";

/** @typedef {import("../../sync/account.js").LinkBox} LinkBox */

export function Arrival() {
  const nav = useNav(), confirm = useConfirm(), toast = useToast();
  const [inv] = useState(() => realInvite(nav.params) || { secret: "", coach: "" });
  const [box, setBox] = useState(/** @type {LinkBox|null} */ (null));
  const [opened, setOpened] = useState(0);
  const [dead, setDead] = useState(false);
  const [mine, setMine] = useState("");
  const [other, setOther] = useState(false);
  const [busy, setBusy] = useState(false);
  const [t, setT] = useState(/** @type {string} */ (""));
  const [tries, setTries] = useState(0);
  const coach = (box && box.by && box.by.firstName) || inv.coach, first = (box && box.n) || "", app = inAppBrowser();

  /** Dans son app. Le prénom, le coach l'a déjà donné : l'accueil ne le redemande que s'il manque. @param {boolean} again @param {string} [name] */
  const enter = async (again, name = first) => {
    if (coach) noteReal("suivi", { name: again ? realHints().suivi?.name || name : name, coach });
    await ready("eleve");
    rememberSpace("suivi");
    nav.go(again ? "/suivi" : `/suivi?e=${name ? 2 : 1}`, { replace: true });
  };

  useEffect(() => {
    let alive = true;
    applyAccent(DEFAULT_ACCENT);
    void (async () => {
      try { if (await accounts.opened(inv.secret)) { if (alive) await enter(true); return; } } catch (e) { logError("arrivée", e); }
      try {
        const p = await accounts.peek(inv.secret);
        if (!alive) return;
        setDead(!p.box);
        if (!p.box) return;
        setBox(p.box); setOpened(p.opened || 0);
        applyAccent((p.box.by && p.box.by.brand && p.box.by.brand.color) || DEFAULT_ACCENT);
        const cid = await accounts.mine(p.box.s);
        if (alive) setMine(cid);
      } catch (e) { if (!isOffline(e)) logError("arrivée-lien", e); } // sans réseau, la page reste : « Commencer » le dira
    })();
    return () => { alive = false; };
  }, [tries]);

  const start = async () => {
    if (busy) return;
    haptic("tap"); setBusy(true); setT("");
    try {
      const r = await accounts.join(inv.secret);
      if (r.error === "other") { setOther(true); setBusy(false); return; }
      if (r.error === "link") { setDead(true); setBusy(false); return; }
      if (r.error) { setT(trouble(r.error, r).text); setBusy(false); haptic("warn"); return; }
      haptic("success");
      await enter(!!r.again, (r.box && r.box.n) || first);
    } catch (e) { setT(troubleOf(e).text); setBusy(false); }
  };
  const swap = async () => {
    const was = realHints().suivi?.coach || "ton autre coach";
    if (!(await confirm({ title: `Quitter ton suivi avec ${was} ici ?`, text: `Il s'efface de cet appareil. ${was === "ton autre coach" ? "Ton autre coach" : was} garde ce que tu lui as partagé. Pour y revenir un jour, mets-y d'abord un mot de passe : Moi, puis Mon compte.`, confirmLabel: "Passer au nouveau", danger: true }))) return;
    setBusy(true);
    try {
      // Ce qui attendait encore part d'abord.
      await openLinked("suivi"); await allSent(8000); closeLinked("suivi");
      await signOut("suivi", () => noteReal("suivi", null));
      setOther(false); setBusy(false);
      await start();
    } catch (e) { setT(troubleOf(e).text); setOther(false); setBusy(false); }
  };

  if (dead) {
    return html`<${Say} icon="triangle-alert" title="Ce lien ne marche pas" text=${`Si ${coach || "ton coach"} vient de le créer, attends une minute et réessaie. Sinon, demande-lui un nouveau lien.`}>
      <${Button} size="l" block icon="rotate-ccw" onClick=${() => { haptic("tap"); setDead(false); setTries(n => n + 1); }}>Réessayer<//>
      <${Button} kind="ghost" size="l" block onClick=${() => nav.go("/", { replace: true })}>Retour à l'accueil<//>
    <//>`;
  }
  if (other) {
    const was = realHints().suivi?.coach || "";
    return html`<${Say} icon="users" title=${was ? `Tu es déjà avec ${was} ici` : "Tu as déjà un suivi ici"} text="Un appareil suit un coach à la fois.">
      <${Button} size="l" block onClick=${() => void enter(true)}>${was ? `Ouvrir mon suivi avec ${was}` : "Ouvrir mon suivi"}<//>
      <${Button} kind="secondary" size="l" block loading=${busy} onClick=${swap}>${coach ? `Passer au suivi avec ${coach}` : "Passer au nouveau suivi"}<//>
    <//>`;
  }
  if (mine) {
    return html`<${Say} icon="send" title=${first ? `C'est le lien ${deNom(first)}` : "C'est le lien de ton élève"} text=${`Envoie-le${first ? ` à ${first}` : ""} : c'est sur son téléphone qu'il s'ouvre.`}>
      <${Button} size="l" block onClick=${() => nav.go(`/pro/inviter?eleve=${encodeURIComponent(mine)}`, { replace: true })}>Revenir à mon espace<//>
      <${Button} kind="ghost" size="l" block onClick=${() => setMine("")}>L'ouvrir ici, pour essayer<//>
    <//>`;
  }
  const copy = async () => { toast((await copyText(coachLink(inv.secret, inv.coach))) ? "Lien copié." : "Appuie longuement sur l'adresse pour la copier.", { tone: "ok" }); };
  const real = isIos() ? "Safari" : "ton navigateur";
  return html`<${Welcome} coach=${coach} first=${first} busy=${busy} onStart=${start} onLegal=${() => nav.go(`/mentions?coach=${encodeURIComponent(coach || "Ton coach")}`)}
    note=${html`
      ${app && html`<${Notice} tone="warn" icon="triangle-alert" title=${`Ouvre ce lien dans ${real}`} action=${html`<${Button} kind="secondary" size="s" icon="copy" onClick=${copy}>Copier le lien<//>`}>${`Ici, dans ${app}, ce que tu notes ne serait pas gardé.`}<//>`}
      ${opened > 0 && !app && html`<${Notice} tone="info" icon="smartphone">Déjà ouvert sur un autre appareil. C'était toi ? Continue : ton suivi t'attend.<//>`}
      ${t && html`<${Notice} tone="warn" icon="triangle-alert">${t}<//>`}`} />`;
}
