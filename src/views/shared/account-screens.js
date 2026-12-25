// @ts-check
/* Créer son espace (coach), s'y connecter depuis un autre appareil (coach ou élève), revenir avec un code de secours, ouvrir un lien de
   connexion. L'e-mail et le mot de passe ne quittent jamais l'appareil (src/sync/account.js) : personne ne peut les renvoyer, et l'écran
   le dit avant que ça compte. */
import { html, useEffect, useLayoutEffect, useRef, useState } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { clean } from "../../lib/format.js";
import { haptic } from "../../lib/haptics.js";
import { DEFAULT_ACCENT } from "../../config.js";
import { secretIn } from "../../lib/link.js";
import { okMail } from "../../sync/crypt.js";
import { accounts, startPro } from "../../sync/live.js";
import { applyAccent } from "../../ui/theme.js";
import { enterKey, readyToType } from "../../ui/enter.js";
import { ready } from "../../ui/lazy.js";
import { Button, Field, IconButton, Input, Notice, TopBar } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { PASS_MIN, mailFix, trouble, troubleOf } from "./account-words.js";
import { demoProfile, rememberSpace } from "./kept.js";

/** @typedef {import("./account-words.js").Trouble} Trouble */

/**
 * Mot de passe, avec « voir » (sur un téléphone, on se trompe une fois sur trois sans le voir).
 * @param {{ value: string, onInput: (v: string) => void, fresh?: boolean, label?: string, hint?: string, error?: string }} p
 */
export function PasswordField({ value, onInput, fresh, label = "Mot de passe", hint, error }) {
  const [seen, setSeen] = useState(false);
  return html`<${Field} label=${label} hint=${hint} error=${error}><span class="li-pass">
    <input class="input" type=${seen ? "text" : "password"} value=${value} maxlength="200" aria-label=${label} autocomplete=${fresh ? "new-password" : "current-password"}
      autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="go" onInput=${(/** @type {any} */ e) => onInput(e.currentTarget.value)} />
    <${IconButton} icon=${seen ? "eye-off" : "eye"} label=${seen ? "Cacher le mot de passe" : "Voir le mot de passe"} onClick=${(/** @type {Event} */ e) => { e.preventDefault(); setSeen(!seen); }} />
  </span><//>`;
}
/** @param {{ value: string, onInput: (v: string) => void, error?: any }} p */
export function MailField({ value, onInput, error }) {
  const fix = mailFix(value);
  return html`<div class="stack" style="--gap:6px"><${Field} label="Ton e-mail" error=${error}>
      <input class="input" type="email" inputmode="email" value=${value} maxlength="200" aria-label="Ton e-mail" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="next"
        placeholder="prenom@exemple.fr" onInput=${(/** @type {any} */ e) => onInput(e.currentTarget.value)} onKeyDown=${enterKey} />
    <//>
    ${fix && html`<button type="button" class="li-fix" onClick=${() => { haptic("tap"); onInput(fix); }}>Tu voulais écrire <b>${fix}</b> ?</button>`}</div>`;
}

/** Le champ à corriger prend le curseur, dans le geste même : un iPhone n'ouvre pas son clavier après coup. @param {string} [field] */
const toField = field => {
  const css = { first: "input[autocomplete=given-name]", mail: "input[type=email]", pass: ".li-pass input", code: ".li-code" }[field || ""];
  const form = document.querySelector(".sheet form") || document.querySelector(".li-form");
  if (css && form) /** @type {HTMLElement|null} */ (form.querySelector(css))?.focus();
};

/**
 * Les champs à corriger, tous d'un coup (RC1-43) ; chacun se tait dès qu'il est juste. `check` : ce qui ne va pas, dans l'ordre de l'écran.
 * @param {() => Record<string, string|false>} check @param {Trouble|null} t ce que le compte a répondu
 */
export function useWrong(check, t) {
  const [on, setOn] = useState(false), now = on ? check() : {};
  return {
    /** L'erreur de ce champ. @param {string} f */
    err: f => now[f] || (t && t.field === f && !t.go ? t.text : undefined),
    /** Tout est juste ? Sinon, le premier champ à corriger prend le curseur. */
    ok: () => {
      const bad = check(), first = Object.keys(bad).find(k => bad[k]);
      setOn(!!first);
      if (first) { haptic("warn"); toField(first); }
      return !first;
    },
  };
}
const NO_MAIL = "Vérifie ton e-mail.";
/** Une adresse et un mot de passe neuf. @param {string} mail @param {string} pass @returns {Record<string, string|false>} */
export const wrongNew = (mail, pass) => ({ mail: !okMail(mail) && NO_MAIL, pass: pass.length < PASS_MIN && `Il faut ${PASS_MIN} caractères au moins.` });

/** @param {{ t: Trouble|null }} p */
function Says({ t }) {
  const nav = useNav();
  if (!t || (t.field && !t.go)) return null;
  return html`<${Notice} tone="warn" icon="triangle-alert" action=${t.go && html`<${Button} kind="secondary" size="s" onClick=${() => nav.go(/** @type {any} */ (t.go).to, { replace: true })}>${t.go.label}<//>`}>${t.text}<//>`;
}

/** Une page de compte : un titre, une phrase, un formulaire. @param {{ title: string, lead?: any, onSubmit: () => void, children?: any, foot?: any }} p */
function Page({ title, lead, onSubmit, children, foot }) {
  const form = useRef(/** @type {HTMLFormElement|null} */ (null));
  useEffect(() => { readyToType(form.current); }, []);
  return html`<${TopBar} title="" fallback="/" /><div class="scroll"><form ref=${form} class="li-form" novalidate onSubmit=${(/** @type {Event} */ e) => { e.preventDefault(); onSubmit(); }}>
    <div class="li-head"><h1 class="h1">${title}</h1>${lead && html`<p class="li-say-text">${lead}</p>`}</div>
    ${children}
    ${foot && html`<div class="li-foot">${foot}</div>`}
  </form></div>`;
}

/** L'espace du compte s'ouvre. @param {import("../../lib/nav.js").Nav} nav @param {'pro'|'suivi'} ns */
async function enter(nav, ns) {
  await ready(ns === "pro" ? "coach" : "eleve"); // pas d'écran d'attente entre deux
  rememberSpace(ns);
  nav.go(`/${ns}`, { replace: true });
}
/** Un compte déjà ouvert ici : on y va, au lieu d'en refaire un. @param {'pro'|'suivi'} ns */
const here = async ns => { try { const a = await accounts.read(ns); return !!a && a.state === "ok"; } catch { return false; } };

/** « Crée ton espace » : trois champs, et l'app est à lui. */
export function CreateScreen() {
  const nav = useNav();
  // Le prénom donné à la démo (« ta démo à ton nom ») n'est pas redemandé.
  const [first, setFirst] = useState(() => { const d = demoProfile(); return d ? d.firstName : ""; }), [mail, setMail] = useState(""), [pass, setPass] = useState("");
  const [busy, setBusy] = useState(false);
  const [t, setT] = useState(/** @type {Trouble|null} */ (null));
  const { err, ok } = useWrong(() => ({ first: !clean(first, 40) && "Écris ton prénom.", ...wrongNew(mail, pass) }), t);
  useLayoutEffect(() => { applyAccent(DEFAULT_ACCENT); }, []);
  useEffect(() => { void here("pro").then(yes => { if (yes) void enter(nav, "pro"); }); void ready("coach"); }, []);
  const go = async () => {
    if (busy) return;
    setT(null);
    if (!ok()) return;
    setBusy(true);
    try {
      const r = await accounts.create({ mail, password: pass });
      if (r.error) { setT(trouble(r.error)); setBusy(false); haptic("warn"); return; }
      if (!r.again) await startPro(/** @type {any} */ (r.acct), first);
      haptic("success");
      await enter(nav, "pro");
    } catch (e) { setT(troubleOf(e)); setBusy(false); }
  };
  return html`<${Page} title="Crée ton espace" lead="Une minute, et tu ajoutes ton premier élève." onSubmit=${go}
    foot=${html`<button type="button" class="li-link" onClick=${() => nav.go("/connexion", { replace: true })}>J'ai déjà un compte</button>
      <p class="li-small">Ce que tes élèves notent est chiffré sur leur téléphone : seuls eux et toi pouvez le lire. <button type="button" class="li-link inline" onClick=${() => nav.go("/mentions")}>Confidentialité</button></p>`}>
    <${Field} label="Ton prénom" error=${err("first")}><${Input} value=${first} onInput=${setFirst} maxLength=${40} label="Ton prénom" autoComplete="given-name" enterKeyHint="next" /><//>
    <${MailField} value=${mail} onInput=${setMail} error=${err("mail")} />
    <${PasswordField} value=${pass} onInput=${setPass} fresh hint=${`${PASS_MIN} caractères au moins. Garde-le bien : personne ne peut te le renvoyer.`} error=${err("pass")} />
    <${Says} t=${t} />
    <${Button} type="submit" size="l" block loading=${busy}>${busy ? "On prépare ton espace…" : "Créer mon espace"}<//>
  <//>`;
}

/** « Content de te revoir » : coach ou élève, le même formulaire ; le compte sait où aller. */
export function LoginScreen() {
  const nav = useNav();
  const [mail, setMail] = useState(""), [pass, setPass] = useState("");
  const [busy, setBusy] = useState(false), [lost, setLost] = useState(false);
  const [t, setT] = useState(/** @type {Trouble|null} */ (null));
  const { err, ok } = useWrong(() => ({ mail: !okMail(mail) && NO_MAIL, pass: !pass && "Écris ton mot de passe." }), t);
  useLayoutEffect(() => { applyAccent(DEFAULT_ACCENT); }, []);
  const go = async () => {
    if (busy) return;
    setT(null);
    if (!ok()) return;
    setBusy(true);
    try {
      const r = await accounts.login({ mail, password: pass });
      if (r.error) { setT(trouble(r.error, r)); setBusy(false); haptic("warn"); return; }
      haptic("success");
      await enter(nav, /** @type {any} */ (r.acct).ns);
    } catch (e) { setT(troubleOf(e)); setBusy(false); }
  };
  return html`<${Page} title="Content de te revoir" onSubmit=${go}
    foot=${html`<button type="button" class="li-link" onClick=${() => setLost(true)}>Mot de passe oublié ?</button>
      <button type="button" class="li-link" onClick=${() => nav.go("/creer", { replace: true })}>Je suis coach, je crée mon espace</button>`}>
    <${MailField} value=${mail} onInput=${setMail} error=${err("mail")} />
    <${PasswordField} value=${pass} onInput=${setPass} error=${err("pass")} />
    <${Says} t=${t} />
    <${Button} type="submit" size="l" block loading=${busy}>${busy ? "On ouvre ton espace…" : "Me connecter"}<//>
    <${Sheet} open=${lost} onClose=${() => setLost(false)} title="Mot de passe oublié">
      <div class="stack" style="--gap:16px">
        <p class="sub" style="margin:0">Personne ne connaît ton mot de passe, même pas nous : c'est ce qui protège tes données. Trois façons de revenir.</p>
        <div class="li-ways">
          <div><b>Un autre appareil est encore connecté ?</b><span>Ouvre-y Moi, puis Mon compte : tu y changes ton mot de passe.</span></div>
          <div><b>Tu as gardé ton code de secours ?</b><span><button type="button" class="li-link inline" onClick=${() => { setLost(false); nav.go("/secours"); }}>Entrer mon code</button></span></div>
          <div><b>Tu es élève ?</b><span>Demande un nouveau lien à ton coach : ton suivi revient avec.</span></div>
        </div>
      </div>
    <//>
  <//>`;
}

/** Revenir avec son code de secours, puis choisir un mot de passe neuf. */
export function RecoverScreen() {
  const nav = useNav();
  const [code, setCode] = useState(""), [mail, setMail] = useState(""), [pass, setPass] = useState("");
  const [busy, setBusy] = useState(false);
  const [back, setBack] = useState(/** @type {any} */ (null));
  const [t, setT] = useState(/** @type {Trouble|null} */ (null));
  const { err, ok } = useWrong(() => (back ? wrongNew(mail, pass) : {}), t);
  const open = async () => {
    if (busy) return;
    setBusy(true); setT(null);
    try {
      const r = await accounts.recover(code);
      if (r.error) { setT(trouble(r.error === "login" ? "code" : r.error, r)); haptic("warn"); } else { haptic("success"); setMail(r.acct?.mail || ""); setBack(r.acct); }
    } catch (e) { setT(troubleOf(e)); }
    setBusy(false);
  };
  const keep = async () => {
    if (busy) return;
    setT(null);
    if (!ok()) return;
    setBusy(true);
    try {
      const r = await accounts.setPassword(back.ns, { mail, password: pass });
      if (r.error) { setT(trouble(r.error, r)); setBusy(false); return; }
      await enter(nav, back.ns);
    } catch (e) { setT(troubleOf(e)); setBusy(false); }
  };
  if (back) {
    return html`<${Page} title="Choisis un nouveau mot de passe" lead="Tout est retrouvé. L'ancien mot de passe ne marchera plus." onSubmit=${keep}
      foot=${html`<button type="button" class="li-link" onClick=${() => void enter(nav, back.ns)}>Plus tard</button>`}>
      <${MailField} value=${mail} onInput=${setMail} error=${err("mail")} />
      <${PasswordField} value=${pass} onInput=${setPass} fresh hint=${`${PASS_MIN} caractères au moins.`} error=${err("pass")} />
      <${Says} t=${t} />
      <${Button} type="submit" size="l" block loading=${busy}>Garder et ouvrir mon espace<//>
    <//>`;
  }
  return html`<${Page} title="Ton code de secours" lead="Les lettres et les chiffres que tu as notés. Les tirets et les majuscules ne comptent pas." onSubmit=${open}>
    <${Field} label="Code de secours" error=${err("code")}><input class="input li-code" value=${code} maxlength="60" aria-label="Code de secours" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" enterkeyhint="go"
      onInput=${(/** @type {any} */ e) => setCode(e.currentTarget.value)} /><//>
    <${Says} t=${t} />
    <${Button} type="submit" size="l" block loading=${busy} disabled=${!code.trim()}>Retrouver mon espace<//>
  <//>`;
}

/** Un lien de connexion (`#/passage?k=…`) : le même compte, sur cet appareil. Un geste le confirme, jamais une simple visite. */
export function PassScreen() {
  const nav = useNav(), secret = secretIn(nav.params.k), ok = !!secret;
  const [busy, setBusy] = useState(false);
  const [t, setT] = useState(/** @type {Trouble|null} */ (ok ? null : trouble("pass")));
  const once = useRef(false);
  const go = async () => {
    if (once.current || !ok) return;
    once.current = true; setBusy(true); setT(null);
    try {
      const r = await accounts.openPass(secret);
      if (r.error) { setT(trouble(r.error, r)); setBusy(false); once.current = r.error === "pass"; return; }
      haptic("success");
      await enter(nav, /** @type {any} */ (r.acct).ns);
    } catch (e) { setT(troubleOf(e)); setBusy(false); once.current = false; }
  };
  return html`<${Page} title="Ouvrir ton espace ici" lead="Le même compte que sur ton autre appareil. Tout s'y met à jour des deux côtés." onSubmit=${go}
    foot=${html`<button type="button" class="li-link" onClick=${() => nav.go("/", { replace: true })}>Ce n'est pas mon compte</button>`}>
    <${Says} t=${t} />
    <${Button} type="submit" size="l" block loading=${busy} disabled=${!ok || once.current && !busy}>Ouvrir mon espace<//>
  <//>`;
}

/** @param {{ page: string }} props */
export function AccountScreens({ page }) {
  return page === "creer" ? html`<${CreateScreen} />` : page === "secours" ? html`<${RecoverScreen} />` : page === "passage" ? html`<${PassScreen} />` : html`<${LoginScreen} />`;
}
