// @ts-check
/* Grossesse, accouchement récent ou « autre raison », côté coach (ELV-06) : ce que font vraiment les séances de l'élève, ce que
   l'app remplace dans son programme, et qui choisit. Le même texte dans la fiche (« Santé ») et dans l'éditeur de son programme.
   - Tant que l'élève n'en a pas parlé à un professionnel de santé : séances douces ; le coach peut noter que c'est fait.
   - Ensuite : séances adaptées d'office (domain/pregnancy.js), ou « Je choisis ses exercices » : le coach garde la main.
   Une grossesse dite dans un échange privé n'apparaît jamais ici (`careSwaps`, `careSessions`). */
import { html, useMemo } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { fmtLong, dayKey } from "../../lib/dates.js";
import { cap, joinFr, plural } from "../../lib/format.js";
import * as E from "../../engine/index.js";
import { HEALTH_SHORT, jointWhere, talkPending } from "../../domain/health.js";
import { PREGNANCY_WITHOUT } from "../../domain/pregnancy.js";
import { Button, Notice } from "../../ui/components.js";
import { useConfirm, useToast } from "../../ui/screen.js";
import { willRead } from "./away.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Program} Program */

const NB = "\u00a0";
/** Ce que le coach sait d'une grossesse (questionnaire, ou dit dans le fil), ou null. @param {Client} c */
const knownCare = c => { const care = E.pregnancyCare(c); return care && !care.priv ? care : null; };

/**
 * Après un feu vert, ou « En a parlé » : ce que deviennent ses séances, sans point. `done` : c'est fait (« Ses séances ont repris »).
 * @param {Client} c @param {{ soon?: string, done?: boolean }} [o]
 */
export function backSaid(c, { soon = "", done = false } = {}) {
  const care = E.pregnancyCare(c), nsp = jointWhere(c.health) === "nsp";
  if (!care && !nsp) return done ? "Ses séances sont redevenues normales" : `Ses séances redeviennent normales${soon}`;
  const how = care ? (care.priv ? "" : E.leads(c) ? ", avec tes exercices" : ", adaptées") : ", prudentes pour ses articulations";
  return `${done ? "Ses séances ont repris" : `Ses séances reprennent${soon}`}${how}`;
}

/** « Superman → Bird-dog, Burpees → Marche et 3 autres » ; « (retiré) » quand rien d'assez doux ne prend la place. @param {ReturnType<typeof E.careSwaps>} list */
export function swapsText(list) {
  const seen = [...new Map(list.map(x => [`${x.from}|${x.to}`, x])).values()];
  const one = (/** @type {{ from: string, to: string }} */ x) => (x.to ? `${x.from} → ${x.to}` : `${x.from} (retiré)`);
  return seen.length > 4 ? `${seen.slice(0, 3).map(one).join(", ")} et ${plural(seen.length - 3, "autre")}` : joinFr(seen.map(one));
}

/**
 * Avant de donner le programme `t` à cet élève : ce que ses séances en feront, ou null (rien de particulier, ou rien que le coach doive
 * savoir). @param {World} w @param {Client} c @param {Program} t @param {number} [now] @returns {{ title: string, sub: string }|null}
 */
export function careCheck(w, c, t, now = Date.now()) {
  if (E.careHushed(c)) return null;
  const who = E.shownName(w, c) || c.firstName || "Ton élève";
  if (talkPending(c.health).length) return { title: `${who} : avis d'un professionnel de santé attendu`, sub: "Quel que soit le programme, ses séances restent douces d'ici là (marche et mobilité, sans charge)." };
  if (!knownCare(c)) return null;
  const swaps = E.careSwaps(w, c.id, now, t);
  return { title: `${who} : grossesse ou accouchement récent`, sub: E.leads(c) ? "Tu choisis ses exercices : l'app laisse ceux de ce programme tels quels, même les sauts, le plat ventre ou les abdos."
    : swaps.length ? `L'app adapte ses séances : ${swapsText(swaps)}.` : "Dans ce programme, aucun exercice n'est remplacé pour ça." };
}

/** L'éditeur montre les charges d'un jour ordinaire : dit tant que ses séances n'en ont aucune. */
const LATER = " Les charges que tu règles ici vaudront quand elles reprendront.";
/**
 * La carte. Rien quand rien n'attend, ou si le coach n'en sait rien. Un feu vert attendu passe d'abord : la fiche a déjà sa carte,
 * l'éditeur le dit ici. `program` : celui qu'il a sous les yeux (l'éditeur) ; sinon celui en cours.
 * @param {{ w: World, client: Client, now?: number, program?: Program|null }} p
 */
export function CareCard({ w, client, now = Date.now(), program = null }) {
  const toast = useToast(), confirm = useConfirm();
  const first = E.shownName(w, client) || client.firstName || "ton élève", care = knownCare(client), h = client.health;
  const left = E.careHushed(client) ? [] : talkPending(h), leads = E.leads(client);
  const swaps = useMemo(() => (care && !left.length ? E.careSwaps(w, client.id, now, program) : []), [w, client, program]);
  if (E.clearanceWait(client, E.daysOf(w, client.id))) return program ? html`<${Notice} tone="warn" icon="shield-alert" title="Feu vert médical attendu">
      ${`En attendant le feu vert d'un médecin, ses séances restent douces${NB}: marche et mobilité, sans charge.${LATER}`}<//>` : null;
  if (!h || (!left.length && !care)) return null;
  /** @param {string} label @param {(x: World, t: number) => World} run @param {string} said */
  const act = (label, run, said) => {
    const t = Date.now(), token = store.update(label, x => run(x, t));
    if (!token) return;
    haptic("success");
    toast(said, { tone: "ok", undo: () => store.revert(token) });
  };
  const talked = async () => {
    if (!(await confirm({ title: `${cap(first)} en a parlé à un professionnel de santé${NB}?`,
      text: `${backSaid(client)}${care && !leads ? `${NB}: ${PREGNANCY_WITHOUT}` : ""}. ${willRead(w, client, `${cap(first)} le voit dans ses messages.`, first)}`, confirmLabel: "Oui, c'est fait", cancelLabel: "Pas encore" }))) return;
    act(`${cap(first)} en a parlé`, (x, t) => E.talkHealth(x, { clientId: client.id, by: "coach" }, t), `Noté${NB}: ${backSaid(client).replace(/^S/, "s")}.`);
  };
  const lead = async () => {
    if (!(await confirm({ title: `Choisir toi-même les exercices ${E.deNom(first)}${NB}?`,
      text: `L'app laisse ceux de son programme tels quels, même les sauts, le plat ventre ou les abdos${NB}: à toi de les adapter, avec l'avis de son professionnel de santé. Elle n'ajoute toujours pas de poids toute seule. ${willRead(w, client, "C'est dit dans son app.", first)}`,
      confirmLabel: "Je choisis ses exercices", cancelLabel: "Laisser l'app adapter" }))) return;
    act("Exercices choisis par toi", (x, t) => E.leadPlan(x, { clientId: client.id, on: true }, t), `Noté${NB}: l'app ne remplace plus ses exercices.`);
  };
  const back = () => act("L'app adapte ses exercices", (x, t) => E.leadPlan(x, { clientId: client.id, on: false }, t), `L'app adapte de nouveau les séances ${E.deNom(first)}.`);
  if (left.length) {
    const said = !!care && !!care.said && left.includes("grossesse"), asked = left.filter(id => !(said && id === "grossesse"));
    const why = [said ? `${cap(first)} t'a parlé d'une grossesse ou d'un accouchement récent.` : "", asked.length ? `Au questionnaire${NB}: ${joinFr(asked.map(id => HEALTH_SHORT[id].charAt(0).toLowerCase() + HEALTH_SHORT[id].slice(1)))}.` : ""].filter(Boolean).join(" ");
    return html`<${Notice} tone="warn" icon="heart" title="Avis d'un professionnel de santé attendu"
        action=${html`<${Button} kind="soft" size="s" icon="badge-check" onClick=${talked}>En a parlé<//>`}>
      ${`${why} D'ici là, ses séances restent douces${NB}: marche et mobilité, sans charge.${program ? LATER : ""} ${cap(first)} peut aussi le dire dans son app.`}<//>`;
  }
  if (leads) return html`<${Notice} tone="info" icon="heart" title=${`Grossesse ou accouchement récent${NB}: tu choisis ses exercices`}
      action=${html`<${Button} kind="soft" size="s" icon="undo-2" onClick=${back}>Laisser l'app adapter<//>`}>
    ${`Depuis le ${fmtLong(dayKey(/** @type {number} */ (h.coachPlan), E.tzOf(client)))}, l'app laisse tels quels ceux de son programme. Elle n'ajoute jamais de poids toute seule, et ce qu'elle remplace encore (matériel, douleur) reste doux.`}<//>`;
  return html`<${Notice} tone="info" icon="heart" title=${`Grossesse ou accouchement récent${NB}: ses séances s'adaptent`}
      action=${html`<${Button} kind="soft" size="s" icon="pencil" onClick=${lead}>Je choisis ses exercices<//>`}>
    ${`Une série de moins, et l'app n'ajoute pas de poids toute seule${NB}; ${PREGNANCY_WITHOUT}. ${swaps.length ? `Dans ${program ? "ce" : "son"} programme${NB}: ${swapsText(swaps)}.` : `Dans ${program ? "ce" : "son"} programme, aucun exercice n'est remplacé pour ça.`}`}<//>`;
}
