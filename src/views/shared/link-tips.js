// @ts-check
/* Les seuls conseils que l'app donne d'elle-même dans un vrai espace : garder Élan sur l'écran d'accueil (demain, personne ne veut
   chercher le message du coach), activer les notifications (un message sans réponse, c'est un élève qui s'en va), puis, pour un coach dont
   un élève est là, garder un code de secours. Un seul à la fois, sur la page d'accueil seulement, jamais avant le premier vrai geste, et
   il se referme. */
import { html, useEffect, useState } from "../../lib/html.js";
import { useWorld } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { APP_NAME } from "../../config.js";
import { codeMissing } from "../../sync/state.js";
import { useNotify } from "./notify.js";
import { Icon } from "../../ui/icons.js";
import { hush, hushed } from "./hush.js";
import { InstallSheet, useInstallWay } from "./install.js";

/** @typedef {import("../../lib/types.js").World} World */

const came = (/** @type {import("../../lib/types.js").Client|null|undefined} */ c) => !!c && (!c.invite || typeof c.invite.joinedAt === "number");
/** Son lien est parti (ou il a déjà servi) : les trois premiers pas sont faits. */
const reached = (/** @type {import("../../lib/types.js").Client} */ c) => came(c) || !!(c && c.invite && c.invite.sentAt);

/**
 * Le conseil du moment, « » s'il n'y en a pas (pur). `push` : les notifications sont possibles ici et n'ont jamais été demandées ;
 * `code` : ce coach n'a pas de code de secours ; `quiet` : refermé il y a peu.
 * @param {{ ns: 'pro'|'suivi', way: import("./install.js").InstallWay, w: World, push: boolean, code: boolean, quiet: (kind: string) => boolean }} p @returns {''|'icone'|'notif'|'code'}
 */
export function tipOf({ ns, way, w, push, code, quiet }) {
  // Le premier geste d'abord : ajouter un élève et lui envoyer son lien, répondre aux questions de départ. Suivi terminé : plus rien à conseiller.
  const me = w.clients.find(c => c.id === w.me.clientId);
  if (ns === "pro" ? !w.clients.some(reached) : !came(me) || me?.status === "termine") return "";
  if (way !== "deja" && way !== "ordi" && !quiet("icone")) return "icone";
  if (push && !quiet("notif")) return "notif";
  return ns === "pro" && code && !quiet("code") && w.clients.some(c => c && !!c.invite && came(c)) ? "code" : "";
}

/** @param {{ ns: 'pro'|'suivi' }} props */
export function LinkTip({ ns }) {
  const nav = useNav(), w = useWorld(), way = useInstallWay(), n = useNotify();
  const [sheet, setSheet] = useState(false), [code, setCode] = useState(false), [, again] = useState(0);
  const home = nav.path === `/${ns}`, coach = ns === "suivi" && w.coach ? w.coach.firstName : null;
  const push = n.way === "oui" && !!n.prefs && !!n.prefs.fresh;
  const kind = home ? tipOf({ ns, way, w, push, code, quiet: hushed }) : "";
  // Au serveur de dire si ce coach a son code : il l'a peut-être fait sur un autre appareil. Une fois par ouverture, élève arrivé.
  const ask = ns === "pro" && home && w.clients.some(c => c && !!c.invite && came(c));
  useEffect(() => { let on = true; if (ask) void codeMissing().then(x => { if (on) setCode(x); }); return () => { on = false; }; }, [ask]);
  const go = () => { if (kind === "icone") setSheet(true); else if (kind === "notif") void n.on(); else nav.go(`/${ns}/compte`); };
  const said = kind === "icone" ? `Garde ${APP_NAME} sur ton écran d'accueil` : kind === "notif" ? (n.busy ? "Un instant…" : "Active les notifications") : "Garde ton code de secours";
  return html`${kind && html`<div class="link-top tip">
      <${Icon} name=${kind === "icone" ? "smartphone" : kind === "notif" ? "bell" : "lock"} />
      <button type="button" class="grow tip-go" onClick=${go}>${said}</button>
      <button type="button" class="tip-x" aria-label="Plus tard" onClick=${() => { hush(kind, 7); again(n => n + 1); }}><${Icon} name="x" /></button>
    </div>`}
    <${InstallSheet} open=${sheet} onClose=${() => setSheet(false)} coach=${coach} />`;
}
