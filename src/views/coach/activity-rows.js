// @ts-check
/* Paiements › Par élève : où en est chacun (une phrase), et ce qu'il a payé cette année. Rangées sur téléphone, tableau sur
   grand écran. Un statut ne se montre que s'il y a quelque chose à voir : « à jour » se tait. */
import { html, useState } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import * as E from "../../engine/index.js";
import { eur, plural, cap } from "../../lib/format.js";
import { fmtDM, fmtDayRel } from "../../lib/dates.js";
import { haptic } from "../../lib/haptics.js";
import { Avatar, Chip, Chips, List, Row, SectionHead, Status } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { followWords, arrivalOf, awaitedWords, soonWords, nextAfterOwed, asksWords, paidIn, nb } from "./activity-data.js";

/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("./activity-data.js").ClientRow} ClientRow */
/** @typedef {ReturnType<typeof import("./activity-data.js").activityOf>} Activity */

/** « 8 déc. », « 1er déc. » @param {string} key */
const dm = key => fmtDM(key).replace(/^1 /, "1er ");
/** « dim. 27 déc. », « vendredi », « ven. 1er janv. » @param {string} key @param {string} today */
const rel = (key, today) => fmtDayRel(key, today).replace(/(^|\s)1 (?=\p{L}+\.?$)/u, "$11er ");
/** Centimes → « 1 240 € ». @param {number} c */
export const money = c => eur(Math.round(c) / 100);
/** @param {ClientRow} r */
function priceText(r) {
  if (r.price == null) return "Prix non renseigné";
  return r.formula === "mensuel" ? `${eur(r.price)}/mois` : r.formula === "seance" ? `${eur(r.price)}/séance` : r.formula === "forfait" ? `${eur(r.price)} le forfait` : eur(r.price);
}
/** Garde un nombre avec son unité sur la même ligne (« 150 €/mois », « 8 déc. »). @param {string} s */
const keep = s => s.replace(/(\d) (?=[€\p{L}])/gu, "$1\u00a0");
/** Une date d'échéance d'un seul tenant (« lun. 28 déc. ») : sur une ligne étroite, elle passe entière à la ligne. @param {string} s */
const whole = s => s.replace(/ /g, "\u00a0");
/**
 * Suivi en pause ou terminé, en mots : « En pause jusqu'au 5 janv. », « Reprise prévue le 4 janv., à confirmer » (date
 * de reprise passée, suivi toujours en pause), « En pause », « Terminé le 21 déc. », « Terminé » ; "" pour un suivi
 * actif. @param {Client} c @param {string} today
 */
export const followText = (c, today) => followWords(c, today);
/**
 * Suivi en pause, mensuel : l'échéance du mois suspendue et la prochaine vraiment demandée (NC-08) : « échéance du
 * 28 déc. suspendue, puis jeu. 28 janv. ». "" sinon. @param {ClientRow} r @param {string} today
 */
function pauseDue(r, today) {
  if (r.client.status !== "en_pause") return "";
  const held = r.held ? `échéance du ${whole(dm(r.held))} suspendue` : "";
  const next = r.asked ? whole(rel(r.asked, today)) : "";
  return held && next ? `${held}, puis ${next}` : held || (next ? `prochaine échéance ${next}` : "");
}
/**
 * Échéance d'une ligne : un retard prime ; invitation pas encore ouverte : « À son arrivée » ; puis un paiement attendu
 * (« 130 € attendus depuis hier (5 janv.) · puis ven. 5 févr. ») ; en pause ou terminé, on le dit ; sinon la prochaine
 * échéance. @param {ClientRow} r @param {string} today
 */
export function dueText(r, today) {
  if (r.late.length) return keep(`Impayé depuis le ${dm(r.late[0].payment.date)}`);
  // Invitation pas encore ouverte : rien n'est dû avant l'arrivée.
  const due = arrivalOf(r.client);
  if (r.waiting) return r.formula === "seance" ? "À chaque séance" : !r.formula ? "Non prévue" : keep(due.left || (!due.paid ? "À son arrivée" : r.formula === "forfait" ? "Déjà payé" : "Déjà payée"));
  const follow = followText(r.client, today);
  if (follow) { const p = pauseDue(r, today); return keep(p ? `${follow} · ${p}` : follow); }
  const awaited = awaitedWords(r, today) || soonWords(r, today);
  if (awaited) { const next = nextAfterOwed(r, today); return keep(`${awaited}${next ? ` · puis ${next}` : ""}`); }
  if (r.nextDue) return keep(cap(rel(r.nextDue, today)));
  return r.formula === "seance" ? "À chaque séance" : r.formula === "forfait" ? "Au renouvellement" : "Non prévue";
}
/**
 * Ligne courte pour le téléphone : « 150 €/mois · échéance dim. 27 déc. » ; un paiement attendu passe devant :
 * « 130 € attendus depuis hier (5 janv.) · puis échéance ven. 5 févr. » (jamais une échéance future à côté d'un
 * badge « en attente »), comme ce qui manque à un mois payé en partie (« 100 € à payer dim. 28 févr. · puis… », V5C-02) ; invitation pas encore ouverte : « 150 €/mois · première échéance à son arrivée ».
 * @param {ClientRow} r @param {string} today
 */
export function rowSub(r, today) {
  const price = r.price == null ? "prix non renseigné" : eur(r.price);
  if (r.waiting && !r.late.length) {
    const due = arrivalOf(r.client);
    if (r.formula === "mensuel") return keep(`${r.price == null ? price : `${price}/mois`} · ${due.left || `première échéance ${due.paid ? "déjà payée" : "à son arrivée"}`}`);
    if (r.formula === "forfait") return keep(`Forfait · ${price} · ${due.left || (due.paid ? "déjà payé" : "à payer à son arrivée")}`);
  }
  const follow = followText(r.client, today);
  const tail = follow ? ` · ${follow[0].toLowerCase()}${follow.slice(1)}` : "";
  if (r.formula === "forfait") return keep(`Forfait · ${price}${r.forfait ? ` · ${r.forfait.used}/${plural(r.forfait.total, "séance")}` : ""}${tail}`);
  if (r.formula === "seance") return keep(`À la séance · ${price}${tail}`);
  if (r.formula !== "mensuel") return keep(`Formule non renseignée${tail}`);
  const awaited = !r.late.length && !follow ? awaitedWords(r, today) || soonWords(r, today) : "";
  if (awaited) { const next = nextAfterOwed(r, today); return keep(`${awaited}${next ? ` · puis échéance ${whole(next)}` : ""}`); }
  const held = follow ? pauseDue(r, today) : "";
  const due = r.late.length ? `impayé depuis le ${dm(r.late[0].payment.date)}` : follow ? `${tail.slice(3)}${held ? ` · ${held}` : ""}` : r.nextDue ? `échéance ${whole(rel(r.nextDue, today))}` : "";
  return keep(`${r.price == null ? price : `${price}/mois`}${due ? ` · ${due}` : ""}`);
}
/** @param {ClientRow} r */
const sessionsText = r => (r.forfait ? `${r.forfait.used}/${r.forfait.total}` : `${r.monthSessions} ce mois`);
/**
 * Où en sont ses paiements (icône + mot) : « 150 € en retard » (rouge) ; « Échéance sam. 26 » (neutre) pour un
 * paiement à venir, « En attente » une fois son échéance arrivée (la ligne dit depuis quand) ; séances au-delà du forfait :
 * « Forfait dépassé », la pastille de sa fiche (RC-11) ; suivi terminé, payé et pas fait : « Payé d'avance » (RC-09) ; une séance dont
 * l'argent attend une réponse : « 1 séance à noter » (V5C-05) ; sinon « À jour » (vert) ; invitation pas encore ouverte : « Invitation
 * envoyée », ou « à envoyer ». Null sans paiement. @param {ClientRow} r @param {string} today
 */
export function payBadge(r, today) {
  if (r.late.length) return { tone: /** @type {const} */ ("danger"), icon: "triangle-alert", label: keep(`${eur(r.lateSum / 100)} en retard`) };
  if (r.owed && (r.waiting || E.beforeSession(r.owed) || r.owed.date <= today)) return { tone: /** @type {const} */ ("neutral"), icon: "clock", label: "En attente" };
  // La première des deux : un reste demandé d'avance peut attendre plus loin que la prochaine échéance (V5C-02).
  if (r.owed) return { tone: /** @type {const} */ ("neutral"), icon: "clock", label: keep(`Échéance ${rel(r.nextDue && r.nextDue < r.owed.date ? r.nextDue : r.owed.date, today)}`) };
  if (r.forfait && r.forfait.over > 0) return { tone: /** @type {const} */ ("warn"), icon: "triangle-alert", label: "Forfait dépassé" };
  if (r.prepaid) return { tone: /** @type {const} */ ("warn"), icon: "wallet", label: "Payé d'avance" };
  if (r.asks && asksWords(r.asks)) return { tone: /** @type {const} */ ("warn"), icon: "circle-help", label: keep(asksWords(r.asks)) };
  if (r.status === "paye") return { tone: /** @type {const} */ ("ok"), icon: undefined, label: r.price == null ? "Payé" : "À jour" }; // sans prix, rien ne dit « à jour » (RC1-29)
  if (r.waiting) return { tone: /** @type {const} */ ("info"), icon: "send", label: r.toSend ? "Invitation à envoyer" : "Invitation envoyée" };
  return null;
}


/**
 * La phrase d'une rangée : ce qu'il y a à voir d'abord (`flag`, en couleur s'il faut agir), puis la suite : « 120 € attendus lun.
 * 28 déc. », ou ce que dit `rowSub`. `flag` null : à jour, ou la phrase le dit déjà (« 130 € attendus depuis hier »).
 * @param {ClientRow} r @param {string} today
 */
export function rowWords(r, today) {
  const b = payBadge(r, today), plain = r.formula === "mensuel" && r.price != null && r.nextDue && !r.waiting && !r.owed && !r.late.length && !followText(r.client, today);
  const text = plain ? keep(`${eur(/** @type {number} */ (r.price))} attendus ${whole(rel(/** @type {string} */ (r.nextDue), today))}`) : rowSub(r, today);
  if (!b || b.tone === "ok" || (b.tone === "neutral" && r.formula === "mensuel")) return { flag: null, text };
  return { flag: b, text: r.late.length ? keep(`depuis le ${dm(r.late[0].payment.date)}`) : text };
}

/** Lien pas encore ouvert, et aucun argent en jeu : ni payé, ni attendu. @param {ClientRow} r */
const awaits = r => r.waiting && !r.late.length && !r.owed && !E.paymentsOf(r.client).length;

/** @param {{ a: Activity, base: string, word: string }} props */
export function ByStudent({ a, base, word }) {
  const nav = useNav();
  const [filter, setFilter] = useState(/** @type {'tous'|'retard'|'forfaits'} */ ("tous"));
  // La rangée mène à ses paiements, tout droit (RC1-28).
  /** @param {Client} c */
  const open = c => nav.go(`${base}/eleve/${encodeURIComponent(c.id)}?tab=activite`);
  const late = a.rows.filter(r => r.late.length), ending = a.rows.filter(r => r.forfaitSoon);
  // Lien pas encore ouvert, rien de payé : à part, derrière une ligne. Ils ne doivent rien.
  const [guests, setGuests] = useState(false), here = a.rows.filter(r => !awaits(r)), away = a.rows.length - here.length;
  const rows = filter === "retard" && late.length ? late : filter === "forfaits" && ending.length ? ending : guests || !here.length ? a.rows : here, all = rows === a.rows || rows === here;
  return html`
    ${(late.length > 0 || ending.length > 0) && html`<${Chips} label=${`Filtrer les ${word}s`}>
      <${Chip} pressed=${all} onClick=${() => setFilter("tous")}>Tous<//>
      ${late.length > 0 && html`<${Chip} pressed=${rows === late} count=${late.length} onClick=${() => setFilter("retard")}>En retard<//>`}
      ${ending.length > 0 && html`<${Chip} pressed=${rows === ending} count=${ending.length} onClick=${() => setFilter("forfaits")}>À renouveler<//>`}
    <//>`}
    <section class="cc-by" aria-labelledby="cc-par">
      <${SectionHead} id="cc-par" title=${`Payé en ${a.year}`} action=${all && a.ytd > 0 && html`<span class="cc-price tnum">${money(a.ytd)}</span>`} />
      <${StudentRows} rows=${rows} year=${a.year} today=${a.today} word=${word} onOpen=${open} />
      ${rows === here && away > 0 && html`<button type="button" class="btn ghost ca-tap" onClick=${() => { haptic("tick"); setGuests(true); }}>Voir ${away > 1 ? `les ${away} qui n'ont` : "la personne qui n'a"} pas encore ouvert ${away > 1 ? "leur" : "son"} lien</button>`}
    </section>`;
}

/** @param {{ rows: ClientRow[], year: string, today: string, word: string, onOpen: (c: Client) => void }} p */
function StudentRows({ rows, year, today, word, onOpen }) {
  const nameOf = (/** @type {Client} */ c) => `${c.firstName} ${c.lastName}`.trim();
  return html`
    <div class="cc-only-wide"><div class="card cc-table-card">
      <table class="cc-table">
        <caption class="sr-only">Paiements par ${word}</caption>
        <thead><tr>
          <th scope="col">${cap(word)}</th><th scope="col">Tarif</th><th scope="col">Prochaine échéance</th>
          <th scope="col">Séances</th><th scope="col">État</th><th scope="col">En ${year}</th>
        </tr></thead>
        <tbody>
          ${rows.map(r => {
            const c = r.client, b = payBadge(r, today), paid = paidIn(c, year);
            return html`<tr key=${c.id} onClick=${() => onOpen(c)} class=${r.late.length ? "late" : undefined}>
              <td><button type="button" class="cc-cell-who" onClick=${(/** @type {Event} */ e) => { e.stopPropagation(); onOpen(c); }}>
                <${Avatar} person=${c} size="s" /><span class="clamp1">${nameOf(c)}</span></button></td>
              <td class="tnum"><span class="clamp1">${keep(priceText(r))}</span></td>
              <td>${c.status === "en_pause" ? html`<span>${dueText(r, today)}</span>` : html`<span class="clamp1">${dueText(r, today)}</span>`}</td>
              <td class="tnum">${r.forfait ? html`<span class="cc-ses">${sessionsText(r)}${r.forfaitSoon ? html` <${Icon} name=${r.forfait.over > 0 ? "triangle-alert" : "hourglass"} size=${14}
                title=${r.forfait.over > 0 ? `Forfait dépassé : ${plural(r.forfait.over, "séance")} au-delà` : r.forfait.left <= 0 ? "Forfait terminé" : "Forfait bientôt fini"} />` : null}</span>` : sessionsText(r)}</td>
              <td>${!b ? html`<span class="small muted">Aucun paiement</span>` : b.tone === "ok" ? html`<span class="small muted">${b.label}</span>` : html`<${Status} tone=${b.tone} icon=${b.icon} label=${b.label} />`}</td>
              <td class="cc-price tnum">${paid > 0 ? money(paid) : ""}</td>
            </tr>`;
          })}
        </tbody>
      </table>
    </div></div>
    <div class="cc-only-narrow">
      <${List} label=${`Paiements par ${word}`}>
        ${rows.map(r => {
          const c = r.client, t = rowWords(r, today), paid = paidIn(c, year), name = nameOf(c);
          // Un nom très long et une grosse somme ne tiennent pas côte à côte : la somme passe dans la phrase, le nom reste lisible.
          const inline = paid > 0 && name.length + money(paid).length > 30;
          return html`<${Row} key=${c.id} avatar=${html`<${Avatar} person=${c} />`} title=${name}
            sub=${html`${t.flag && html`<b class=${`cc-flag ${t.flag.tone}`}>${t.flag.label}</b>${r.late.length ? " " : " · "}`}${nb(t.text)}${inline ? nb(` · ${money(paid)} payés`) : ""}`}
            right=${paid > 0 && !inline && html`<span class="cc-price tnum">${money(paid)}</span>`} onClick=${() => onOpen(c)} />`;
        })}
      <//>
    </div>`;
}
