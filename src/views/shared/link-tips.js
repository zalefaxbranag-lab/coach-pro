// @ts-check
/* Les deux seuls conseils que l'app donne d'elle-même dans un vrai espace : garder Élan sur l'écran d'accueil (demain, personne ne veut
   chercher le message du coach), puis, pour un coach dont un élève est là, garder un code de secours. Un seul à la fois, sur la page
   d'accueil seulement, jamais avant le premier vrai geste, et il se referme. */
import { html, useEffect, useState } from "../../lib/html.js";
import { useWorld } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { APP_NAME } from "../../config.js";
import { codeMissing } from "../../sync/state.js";
import { Icon } from "../../ui/icons.js";
import { hush, hushed } from "./hush.js";
import { InstallSheet, useInstallWay } from "./install.js";

/** @typedef {import("../../lib/types.js").World} World */

const came = (/** @type {import("../../lib/types.js").Client|null|undefined} */ c) => !!c && (!c.invite || typeof c.invite.joinedAt === "number");

/**
 * Le conseil du moment, « » s'il n'y en a pas (pur). `code` : ce coach n'a pas de code de secours ; `quiet` : refermé il y a peu.
 * @param {{ ns: 'pro'|'suivi', way: import("./install.js").InstallWay, w: World, code: boolean, quiet: (kind: string) => boolean }} p @returns {''|'icone'|'code'}
 */
export function tipOf({ ns, way, w, code, quiet }) {
  // Le premier geste d'abord : ajouter un élève, répondre aux questions de départ.
  if (ns === "pro" ? !w.clients.length : !came(w.clients.find(c => c.id === w.me.clientId))) return "";
  if (way !== "deja" && way !== "ordi" && !quiet("icone")) return "icone";
  return ns === "pro" && code && !quiet("code") && w.clients.some(c => c && !!c.invite && came(c)) ? "code" : "";
}

/** @param {{ ns: 'pro'|'suivi' }} props */
export function LinkTip({ ns }) {
  const nav = useNav(), w = useWorld(), way = useInstallWay();
  const [sheet, setSheet] = useState(false), [code, setCode] = useState(false), [, again] = useState(0);
  const home = nav.path === `/${ns}`, coach = ns === "suivi" && w.coach ? w.coach.firstName : null;
  const kind = home ? tipOf({ ns, way, w, code, quiet: hushed }) : "";
  // Au serveur de dire si ce coach a son code : il l'a peut-être fait sur un autre appareil. Une fois par ouverture, élève arrivé.
  const ask = ns === "pro" && home && w.clients.some(c => c && !!c.invite && came(c));
  useEffect(() => { let on = true; if (ask) void codeMissing().then(x => { if (on) setCode(x); }); return () => { on = false; }; }, [ask]);
  const go = () => { if (kind === "icone") setSheet(true); else nav.go(`/${ns}/compte`); };
  return html`${kind && html`<div class="link-top tip">
      <${Icon} name=${kind === "icone" ? "smartphone" : "lock"} />
      <button type="button" class="grow tip-go" onClick=${go}>${kind === "icone" ? `Garde ${APP_NAME} sur ton écran d'accueil` : "Garde ton code de secours"}</button>
      <button type="button" class="tip-x" aria-label="Plus tard" onClick=${() => { hush(kind, 7); again(n => n + 1); }}><${Icon} name="x" /></button>
    </div>`}
    <${InstallSheet} open=${sheet} onClose=${() => setSheet(false)} coach=${coach} />`;
}
