// @ts-check
/* Accueil : deux portes. « Je suis coach » crée un espace, « J'ai un coach » ouvre le lien reçu. Le reste (compte existant, démo,
   entraînement sans coach) tient en trois boutons discrets.
   - Reprise (ED-02) : l'app rouverte sur l'accueil (icône de l'écran d'accueil, adresse tapée) ramène directement chez soi : l'espace du
     coach, le suivi de l'élève, l'entraînement solo, ou l'app d'un élève de la démo. Une seule tentative par ouverture : l'accueil
     choisi ensuite reste l'accueil.
   - Icône de l'écran d'accueil d'un iPhone, à sa première ouverture : elle ne voit rien de ce qui est rangé dans Safari (choix d'Apple),
     sauf un passage laissé par l'app (lib/link.js). Il ouvre le même compte, sans rien demander. */
import { html, useState, useEffect, useLayoutEffect } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { logError } from "../../lib/store.js";
import { APP_NAME, VERSION, FLAGS, DEFAULT_ACCENT } from "../../config.js";
import { Icon } from "../../ui/icons.js";
import { Button, Field, Notice, TextArea } from "../../ui/components.js";
import { useConfirm, useToast } from "../../ui/screen.js";
import { applyAccent } from "../../ui/theme.js";
import { haptic } from "../../lib/haptics.js";
import { deNom } from "../../lib/elision.js";
import { isIosHomeApp } from "../../lib/device.js";
import { dropPass, findLink, readPass } from "../../lib/link.js";
import { accountsHere } from "../../sync/here.js";
import { lazy, Missing, ready } from "../../ui/lazy.js";
import { Boot } from "../../ui/boot-view.js";
import { Say } from "../../ui/say.js";
import { Sheet } from "../../ui/sheet.js";
import { EntryTop } from "../../ui/entry-top.js";
import { demoProfile, soloAccent, storedSpaces, linkStudent, lastSpace, realHints, soloDoor, soloSpace } from "./kept.js";
import { PersonalizeSheet } from "./personalize.js";
import { useWindowWidth } from "./window.js";

/** Touchée avant d'être arrivée (peu de réseau) : la feuille s'ouvre quand même, et le dit. @param {{ open: boolean, onClose: () => void, failed: boolean }} props */
const PasteWait = ({ open, onClose, failed }) => html`<${Sheet} open=${open} onClose=${onClose} title="Retrouver mon suivi">
  ${failed ? html`<${Missing} />` : html`<p class="sub" role="status">Un instant, ça se télécharge…</p>`}
<//>`;
const PasteSheet = lazy("coller", () => import("./transfer-ui.js"), m => m.PasteSheet, PasteWait, { ownFail: true });

/** L'app a-t-elle démarré sur l'accueil ? Lu une fois, au chargement de la page. */
const BOOT_HOME = /^#?\/?$/.test(typeof location !== "undefined" ? location.hash || "" : "");
/** La reprise a-t-elle déjà été tentée pendant cette ouverture de l'app ? */
let resumeTried = false;
/** Ouverte depuis l'icône de l'écran d'accueil d'un iPhone ou d'un iPad ? Lu une fois, au chargement de la page. */
const HOME_APP = isIosHomeApp();

/** @typedef {{ pro: boolean, suivi: boolean, demo: boolean, solo: boolean, link: { student: string, coach: string }|null }} Found */

/** Ce qui est rangé sur cet appareil. @returns {Promise<Found>} */
async function look() {
  const [real, kept] = await Promise.all([accountsHere(), storedSpaces()]);
  // Un espace solo né de la démo n'est à personne (E5-04) : ni « Reprendre mon entraînement », ni reprise automatique.
  const demo = kept.includes("demo"), solo = kept.includes("solo") ? await soloSpace() : null;
  return { ...real, demo, solo: !!solo && !solo.trial, link: demo ? await linkStudent() : null };
}
/** Où ramener la personne qui rouvre l'app : son vrai espace d'abord, la démo jamais. @param {Found} f @param {string} last dernier espace ouvert */
export function resumeTo(f, last) {
  if (last === "suivi" && f.suivi) return "/suivi";
  if (last === "solo" && f.solo) return "/solo";
  if (f.pro) return "/pro";
  if (f.suivi) return "/suivi";
  return f.link && last !== "coach" && last !== "presentation" ? "/eleve" : "";
}

/** @param {{ icon: string, tone?: string, title: string, text: string, primary?: boolean, onClick: () => void }} p */
const Door = ({ icon, tone = "", title, text, primary, onClick }) => html`<button type="button" class=${`door${primary ? " primary" : ""}`} onClick=${() => { haptic("tap"); onClick(); }}>
  <span class=${`tile ${tone}`}><${Icon} name=${icon} /></span>
  <span class="grow"><span class="h3">${title}</span><span class="small sub">${text}</span></span>
  <${Icon} name="chevron-right" class="chev" />
</button>`;

export function Entry() {
  const nav = useNav();
  const confirm = useConfirm(), toast = useToast();
  // Espaces déjà rangés ici : null le temps de lire ; « error » si le stockage n'a pas répondu, ce qui n'est pas une absence.
  const [found, setFound] = useState(/** @type {Found|null|'error'} */ (null));
  // Reprise : seulement au premier affichage de l'accueil, et seulement si l'app a démarré ici.
  const [resume] = useState(() => { const t = BOOT_HOME && !resumeTried; resumeTried = true; return t; });
  const [leaving, setLeaving] = useState(false);
  const [pass, setPass] = useState(/** @type {''|'cherche'|'hors-ligne'|'perdu'} */ (""));
  const [check, setCheck] = useState(0);
  const [perso, setPerso] = useState(false), [demos, setDemos] = useState(false);
  const [paste, setPaste] = useState(/** @type {''|'lien'|'suivi'|'fichier'} */ (nav.params.lien ? "lien" : ""));
  const [old, setOld] = useState("");
  const profile = demoProfile();
  useLayoutEffect(() => { applyAccent(DEFAULT_ACCENT); }, []);
  useEffect(() => {
    let alive = true;
    setFound(null);
    look().then(f => { if (alive) setFound(f); }, e => { logError("accueil-espaces", e); if (alive) setFound("error"); });
    return () => { alive = false; };
  }, [check]);
  // Le temps de lire ce qui est rangé (quelques millisecondes), l'accueil reste en place mais invisible : les portes n'apparaissent
  // qu'une fois justes, et un doigt rapide ne touche pas la mauvaise. Une lecture qui traîne n'y laisse pas l'écran vide.
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    setWaited(false);
    const t = setTimeout(() => setWaited(true), 1000);
    return () => clearTimeout(t);
  }, [check]);
  const settling = found === null && !waited;
  const known = found === "error" ? null : found;
  const real = !!known && (known.pro || known.suivi);

  /** Le passage laissé par Safari ouvre le même compte dans l'icône. */
  const follow = async () => {
    const p = readPass();
    if (!p) { setPass(""); return; }
    setPass("cherche");
    try {
      const { accounts } = await import("../../sync/live.js");
      const r = await accounts.openPass(p.secret);
      dropPass();
      if (r.error || !r.acct) { setPass("perdu"); return; }
      await ready(r.acct.ns === "pro" ? "coach" : "eleve");
      nav.go(`/${r.acct.ns}`, { replace: true });
    } catch (e) { logError("passage-icône", e); setPass("hors-ligne"); }
  };
  useEffect(() => {
    if (!resume || !known || leaving) return;
    const to = resumeTo(known, lastSpace());
    if (to && (to !== "/solo" || FLAGS.solo)) { setLeaving(true); if (to === "/solo") applyAccent(soloAccent() || DEFAULT_ACCENT); nav.go(to, { replace: true }); return; }
    if (HOME_APP && !real) void follow();
  }, [known]);

  const go = (/** @type {string} */ to) => { haptic("tap"); nav.go(to); };
  const enterSolo = async () => {
    haptic("tap");
    try { if (!(await soloDoor(confirm))) return; } catch (e) { logError("essai-effacer", e); toast("L'espace d'essai n'a pas pu s'effacer. Rien n'a changé : réessaie dans un instant.", { tone: "danger" }); return; }
    applyAccent(soloAccent() || DEFAULT_ACCENT);
    nav.go("/solo");
  };
  if (pass === "cherche") return html`<${Say} title="On retrouve ton espace" text="Le même que dans Safari. Quelques secondes." busy />`;
  if (pass === "hors-ligne") {
    return html`<${Say} icon="wifi-off" title="Il faut du réseau, une seule fois" text="Pour retrouver ici ton espace ouvert dans Safari. Ensuite, l'app s'ouvre même sans réseau.">
      <${Button} size="l" block icon="rotate-ccw" onClick=${follow}>Réessayer<//>
      <${Button} kind="ghost" size="l" block onClick=${() => setPass("")}>Plus tard<//>
    <//>`;
  }
  // Le temps de savoir s'il faut reprendre un espace : l'écran d'attente, pas l'accueil.
  if (leaving || (resume && found === null)) return html`<${Boot} />`;

  const hints = realHints(), link = known ? known.link : null, solo = !!known && known.solo, demo = !!known && known.demo;
  // L'icône d'un iPhone, encore vide : le suivi copié dans Safari (sans compte) se colle ici, comme l'a dit « Mets Élan sur ton écran d'accueil ».
  const bare = HOME_APP && !!known && !real && !link && !solo;
  return html`<div class="scroll">
    <main class="entry" aria-busy=${settling ? "true" : "false"} style=${settling ? "visibility:hidden" : ""}>
      <${EntryTop} mark="é" name=${APP_NAME} title=${html`<span>Un coach,</span> <span>ses élèves,</span> <span>une seule app.</span>`} />
      <div class="entry-body">
      ${found === "error" && html`<${Notice} tone="warn" icon="triangle-alert" title="Le stockage de l'appareil n'a pas répondu"
        action=${html`<${Button} kind="secondary" size="s" icon="rotate-ccw" onClick=${() => setCheck(c => c + 1)}>Réessayer<//>`}>Impossible de savoir ce qui y est déjà enregistré. Rien n'a été effacé.<//>`}
      ${/* L'icône vient d'être ajoutée et rien n'est venu de Safari : dire où est l'espace, et quoi toucher (EL1-22). */ bare && pass !== "perdu" && html`<${Notice} tone="info" icon="info" title="Déjà un espace dans Safari ?">Élève${"\u00a0"}: touche «${"\u00a0"}J'ai un coach${"\u00a0"}» et colle ton lien. Coach${"\u00a0"}: connecte-toi.<//>`}
      ${pass === "perdu" && html`<${Notice} tone="info" icon="info" title="Ton espace n'est pas venu tout seul">Colle ton lien, ou connecte-toi : tout t'attend.<//>`}
      <div class="stack" style="--gap:12px">
        ${known && known.pro && html`<${Door} icon="clipboard-list" primary title="Ouvrir mon espace" text=${hints.pro && hints.pro.name ? `L'espace ${deNom(hints.pro.name)}` : "Mon espace coach"} onClick=${() => nav.go("/pro")} />`}
        ${known && known.suivi && html`<${Door} icon="smartphone" tone="ok" primary title="Ouvrir mon suivi" text=${hints.suivi && hints.suivi.coach ? `Avec ${hints.suivi.coach}` : "Avec mon coach"} onClick=${() => nav.go("/suivi")} />`}
        ${link && !real && html`<${Door} icon="smartphone" tone="ok" primary title="Reprendre mon app" text=${[link.student, link.coach ? `avec ${link.coach}` : ""].filter(Boolean).join(", ") || "Ton suivi, là où tu l'as laissé"} onClick=${() => nav.go("/eleve")} />`}
        ${!(known && known.pro) && html`<${Door} icon="clipboard-list" primary=${!real && !link} title="Je suis coach" text="Crée ton espace en une minute" onClick=${() => nav.go("/creer")} />`}
        ${!(known && known.suivi) && html`<${Door} icon="smartphone" tone="ok" primary=${!real && !link} title="J'ai un coach" text="Ouvre le lien qu'on t'a envoyé" onClick=${() => setPaste("lien")} />`}
      </div>
      <div class="li-more">
        ${!real && html`<${Button} kind="secondary" block onClick=${() => go("/connexion")}>J'ai déjà un compte<//>`}
        ${bare && html`<${Button} kind="ghost" block onClick=${() => { haptic("tap"); setPaste("suivi"); }}>Coller mon suivi<//>`}
        <div class="li-pair">
          <${Button} kind="ghost" onClick=${() => { haptic("tap"); setDemos(true); }}>Voir la démo<//>
          ${FLAGS.solo && html`<${Button} kind="ghost" onClick=${enterSolo}>${solo ? "Mon entraînement" : "Sans coach"}<//>`}
        </div>
      </div>
      <footer class="entry-foot"><div class="links">
        <button type="button" onClick=${() => go("/mentions")}>Mentions et confidentialité</button>
        <span class="muted small">Version ${VERSION}</span>
      </div></footer>
      </div>
    </main>
    <${DemoSheet} open=${demos} onClose=${() => setDemos(false)} profile=${known && demo ? profile : null} link=${link} asDoor=${!real}
      onCoach=${() => { setDemos(false); if (!known || (demo && profile)) nav.go("/coach"); else setPerso(true); }} onRename=${() => { setDemos(false); setPerso(true); }} />
    <${PersonalizeSheet} open=${perso} onClose=${() => setPerso(false)} onDone=${() => { setPerso(false); nav.go("/coach"); }} />
    <${LinkSheet} open=${paste === "lien"} onClose=${() => setPaste("")} onOther=${(/** @type {string} */ text) => { setOld(text); setPaste("suivi"); }} onFile=${() => setPaste("fichier")} />
    ${(paste === "suivi" || paste === "fichier") && html`<${PasteSheet} saved=${paste === "fichier"} first=${old} open onClose=${() => { setPaste(""); setOld(""); }} stored=${[demo ? "demo" : "", solo ? "solo" : ""].filter(Boolean)} />`}
  </div>`;
}

/**
 * La démo : tout voir sans rien créer. @param {{ open: boolean, onClose: () => void, profile: import("./kept.js").DemoProfile|null, link: Found["link"], asDoor: boolean, onCoach: () => void, onRename: () => void }} p
 */
function DemoSheet({ open, onClose, profile, link, asDoor, onCoach, onRename }) {
  const nav = useNav(), wide = useWindowWidth() >= 1100, name = profile ? profile.firstName : "Léa";
  return html`<${Sheet} open=${open} onClose=${onClose} title="La démo">
    <p class="sub sc-sheet-lead">Des élèves fictifs. Touche à tout : rien ne part de cet appareil, sauf ce que tu demandes à l'IA.</p>
    <div class="stack" style="--gap:10px">
      <${Door} icon="clipboard-list" title="Côté coach" text=${profile ? `L'espace ${deNom(name)}, 18 élèves` : "18 élèves, à ton nom"} onClick=${onCoach} />
      ${!(link && asDoor) && html`<${Door} icon="smartphone" tone="ok" title="Côté élève" text=${`L'app ${deNom((link && link.student) || "Julie")}, élève ${deNom((link && link.coach) || name)}`} onClick=${() => nav.go("/eleve")} />`}
      ${FLAGS.presentation && wide && html`<${Door} icon="monitor" tone="neutral" title="Les deux côte à côte" text="En direct, sur cet écran" onClick=${() => nav.go("/presentation")} />`}
      ${profile && html`<${Button} kind="ghost" block icon="pencil" onClick=${() => { haptic("tap"); onRename(); }}>Changer le nom ou la couleur<//>`}
    </div>
  <//>`;
}

/**
 * « J'ai un coach » : le lien reçu, collé tel quel, même au milieu de son message. Autre chose (un suivi copié dans la démo, un
 * fichier) part vers la feuille qui sait le lire.
 * @param {{ open: boolean, onClose: () => void, onOther: (text: string) => void, onFile: () => void }} p
 */
function LinkSheet({ open, onClose, onOther, onFile }) {
  const nav = useNav();
  const [text, setText] = useState(""), [say, setSay] = useState(""), [none, setNone] = useState(false);
  useEffect(() => { if (!open) { setText(""); setSay(""); setNone(false); } }, [open]);
  /** @param {string} v */
  const read = v => {
    const l = findLink(v);
    if (l) { haptic("success"); nav.go(l.path); return; }
    if (v.trim().length > 40) { onOther(v); return; }
    haptic("warn");
    setSay(v.trim() ? "Ce n'est pas un lien Élan. Copie tout le message reçu, puis réessaie." : "Rien à coller. Copie d'abord le lien dans le message reçu (appui long, puis « Copier »).");
  };
  const paste = async () => {
    haptic("tap");
    /** @type {string} */
    let v;
    try { v = await navigator.clipboard.readText(); } catch { setSay("Appuie longuement dans le cadre, puis « Coller »."); return; }
    read(v);
  };
  return html`<${Sheet} open=${open} onClose=${onClose} title="Ouvre ton lien">
    <div class="stack" style="--gap:14px">
      <p class="sub" style="margin:0">Touche le lien dans le message de ton coach. Sinon, copie-le et colle-le ici.</p>
      <${Button} size="l" block icon="clipboard-list" onClick=${paste}>Coller mon lien<//>
      ${say && html`<${Notice} tone="warn" icon="triangle-alert">${say}<//>`}
      <${Field} label="Ou ici"><${TextArea} value=${text} onInput=${setText} rows=${2} maxLength=${400000} label="Le lien de ton coach" /><//>
      ${text.trim() && html`<${Button} kind="secondary" size="l" block iconRight="arrow-right" onClick=${() => read(text)}>Continuer<//>`}
      ${none ? html`<${Notice} tone="info" icon="info">Demande à ton coach de t'ajouter dans ${APP_NAME} : tu recevras ton lien.<//>`
        : html`<div class="li-foot"><button type="button" class="li-link" onClick=${() => setNone(true)}>Je n'ai pas de lien</button>
          <button type="button" class="li-link" onClick=${onFile}>J'ai une sauvegarde</button></div>`}
    </div>
  <//>`;
}
