// @ts-check
/* Les seuls conseils que l'app donne d'elle-même dans un vrai espace. Un coach dont un élève est là : d'abord son code de secours (perdre
   ce compte, ce serait perdre tous ses élèves). Puis garder Élan sur l'écran d'accueil (demain, personne ne veut chercher le message du
   coach) et activer les notifications (un message sans réponse, c'est un élève qui s'en va). Enfin, une seule fois : l'assistant de ses
   élèves peut-il répondre avec l'IA, à son nom ? Un seul conseil à la fois, sur la page d'accueil seulement, jamais avant le premier vrai
   geste, et il se referme. */
import { html, useEffect, useState } from "../../lib/html.js";
import { store, useWorld } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { deNom, mots } from "../../lib/elision.js";
import { haptic } from "../../lib/haptics.js";
import { codeMissing } from "../../sync/state.js";
import { rulesOf, setCoachRules } from "../../engine/index.js";
import { useNotify } from "./notify.js";
import { Button, List, Row } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { Sheet } from "../../ui/sheet.js";
import { useToast } from "../../ui/screen.js";
import { hush, hushed } from "./hush.js";
import { INSTALL_TITLE, InstallSheet, installWhy, useInstallWay } from "./install.js";

/** @typedef {import("../../lib/types.js").World} World */

const came = (/** @type {import("../../lib/types.js").Client|null|undefined} */ c) => !!c && (!c.invite || typeof c.invite.joinedAt === "number");
/** Son lien est parti (ou il a déjà servi) : les trois premiers pas sont faits. */
const reached = (/** @type {import("../../lib/types.js").Client} */ c) => came(c) || !!(c && c.invite && c.invite.sentAt);

/**
 * Le conseil du moment, « » s'il n'y en a pas (pur). `push` : les notifications sont possibles ici et n'ont jamais été demandées ;
 * `code` : ce coach n'a pas de code de secours ; `quiet` : refermé il y a peu.
 * @param {{ ns: 'pro'|'suivi', way: import("./install.js").InstallWay, w: World, push: boolean, code: boolean, quiet: (kind: string) => boolean }} p @returns {''|'icone'|'notif'|'code'|'ia'}
 */
export function tipOf({ ns, way, w, push, code, quiet }) {
  // Le premier geste d'abord : ajouter un élève et lui envoyer son lien, répondre aux questions de départ. Suivi terminé : plus rien à conseiller.
  const me = w.clients.find(c => c.id === w.me.clientId);
  if (ns === "pro" ? !w.clients.some(reached) : !came(me) || me?.status === "termine") return "";
  const here = ns === "pro" && arrived(w);
  if (here && code && !quiet("code")) return "code";
  if (way !== "deja" && way !== "ordi" && !quiet("icone")) return "icone";
  if (push && !quiet("notif")) return "notif";
  return here && !!w.coach && rulesOf(w).assistant === "aide" && !quiet("ia") ? "ia" : "";
}
/** Une personne invitée est arrivée. @param {World} w */
const arrived = w => w.clients.some(c => c && !!c.invite && came(c));

/** Ce que dit la bande : le geste, puis (s'il en faut une) sa raison. @type {Record<string, [icon: string, said: (w: World) => string, why?: (w: World) => string]>} */
const SAID = {
  icone: ["smartphone", () => INSTALL_TITLE, w => installWhy(w.ns || "", w.ns === "suivi" && w.coach ? w.coach.firstName : null, w.coach?.word)],
  notif: ["bell", () => "Active les notifications"],
  code: ["lock", () => "Mot de passe perdu\u00a0? Garde un code"],
  ia: ["sparkles", w => `Une IA peut aider tes ${mots(w.coach?.word || "élève")} à ta place`],
};

/** @param {{ ns: 'pro'|'suivi' }} props */
export function LinkTip({ ns }) {
  const nav = useNav(), w = useWorld(), way = useInstallWay(), n = useNotify();
  const [sheet, setSheet] = useState(""), [code, setCode] = useState(false), [, again] = useState(0);
  const home = nav.path === `/${ns}`, coach = ns === "suivi" && w.coach ? w.coach.firstName : null;
  const push = n.way === "oui" && !!n.prefs && !!n.prefs.fresh;
  const kind = home ? tipOf({ ns, way, w, push, code, quiet: hushed }) : "";
  // Au serveur de dire si ce coach a son code : il l'a peut-être fait sur un autre appareil. Une fois par ouverture, élève arrivé.
  const ask = ns === "pro" && home && arrived(w);
  useEffect(() => { let on = true; if (ask) void codeMissing().then(x => { if (on) setCode(x); }); return () => { on = false; }; }, [ask]);
  const go = () => { if (kind === "notif") void n.on(); else if (kind === "code") nav.go(`/${ns}/compte?code=1`); else setSheet(kind); };
  return html`${kind && html`<div class="link-top tip">
      <${Icon} name=${SAID[kind][0]} />
      <button type="button" class="grow tip-go" onClick=${go}>${kind === "notif" && n.busy ? "Un instant…" : SAID[kind][1](w)}${SAID[kind][2] && html`<small>${SAID[kind][2]?.(w)}</small>`}</button>
      <button type="button" class="tip-x" aria-label="Plus tard" onClick=${() => { hush(kind, kind === "ia" ? 30 : 7); again(n => n + 1); }}><${Icon} name="x" /></button>
    </div>`}
    <${InstallSheet} open=${sheet === "icone"} onClose=${() => setSheet("")} coach=${coach} />
    ${ns === "pro" && html`<${HelperSheet} open=${sheet === "ia"} onClose=${() => setSheet("")} w=${w} />`}`;
}

/**
 * L'assistant des élèves : avec l'IA et au nom du coach, ou les réponses écrites de l'app seulement. Demandé une fois ; ensuite, c'est
 * dans Moi › Ma façon de coacher. @param {{ open: boolean, onClose: () => void, w: World }} props
 */
function HelperSheet({ open, onClose, w }) {
  const toast = useToast(), word = w.coach?.word || "élève", name = w.coach ? w.coach.firstName : "";
  const choose = (/** @type {boolean} */ yes) => {
    hush("ia", 3650);
    haptic(yes ? "success" : "tick");
    onClose();
    if (!yes) return;
    const token = store.update("Assistant avec l'IA", x => setCoachRules(x, { rules: { assistant: "saisies_questions" } }, Date.now()));
    if (token) toast("L'assistant répond aussi avec l'IA.", { tone: "ok", undo: () => store.revert(token) });
  };
  return html`<${Sheet} open=${open} onClose=${onClose} title=${`L'assistant de tes ${mots(word)}`}
    footer=${html`<div class="stack" style="--gap:8px"><${Button} kind="primary" size="l" block icon="sparkles" onClick=${() => choose(true)}>Activer l'IA<//>
      <${Button} kind="ghost" block onClick=${() => choose(false)}>Garder sans IA<//></div>`}>
    <div class="stack" style="--gap:14px">
      <p class="sub">Aujourd'hui, il répond aux questions simples avec des réponses déjà écrites. Avec l'IA :</p>
      <${List}>
        <${Row} icon="message-circle" tone="neutral" title="Il répond aussi sur ton programme" sub="« Je peux remplacer le squat ? », à toute heure." />
        <${Row} icon="user" tone="neutral" title=${`Il s'appelle « L'assistant ${deNom(name)} »`} sub="Chaque réponse de l'IA est signalée comme telle." />
        <${Row} icon="heart" tone="neutral" title="Douleurs et décisions te reviennent" sub="Il ne change ni séance ni charge." />
      <//>
      <p class="small muted">Tu changes d'avis quand tu veux : Moi, Ma façon de coacher.</p>
    </div>
  <//>`;
}
