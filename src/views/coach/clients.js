// @ts-check
/* Élèves : recherche sans accents, filtres (à voir, tous, en pause, terminés). Téléphone : liste ; grand écran :
   vrai tableau (niveau, semaine, dernière saisie, formule, statut) à en-têtes collants. Un sujet ouvert dans la file
   prime sur « Tout roule ». « Message à plusieurs » : un même message à tous, à la liste affichée ou aux élèves
   cochés (un message par fil, annulable). */
import { html, useState, useMemo, useRef } from "../../lib/html.js";
import { store, useWorld } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { fmtAgo, dayShort, weekday } from "../../lib/dates.js";
import { cap, eur } from "../../lib/format.js";
import { lastActivityAt, agendaFor, doneOf, broadcast } from "../../engine/index.js";
import { PageHead, Avatar, Status, SearchInput, Chips, Chip, Empty, Button, IconButton, Segmented, TextArea, Check, Notice } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { useToast } from "../../ui/screen.js";
import { Icon } from "../../ui/icons.js";
import { useClock, queueOf, stateOf, minuteOf, useWide, fullName } from "./queue-data.js";
import { matchesQuery, searchFields, LEVEL_LABEL, FORMULA_LABEL, withoutLabel, wordPlural, topicState } from "./queue-logic.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Card} Card */
/** @typedef {'avoir'|'tous'|'pause'|'termines'} Filter */
/** @typedef {'tous'|'liste'|'choix'} Audience */

/** Un suivi reçoit les messages groupés : actif (ni en pause, ni terminé). @param {Client} c */
const reachable = c => !c.status || c.status === "actif";

/**
 * Destinataires d'un message à plusieurs (identifiants, sans doublon, suivis actifs seulement).
 * @param {Audience} who @param {Client[]} all @param {Client[]} listed @param {Set<string>} picked @returns {string[]}
 */
export function audienceOf(who, all, listed, picked) {
  const src = who === "liste" ? listed : who === "choix" ? all.filter(c => picked.has(c.id)) : all;
  return [...new Set(src.filter(c => c && reachable(c)).map(c => c.id))];
}

/**
 * Feuille « Message à plusieurs » : à qui (tous, la liste affichée, ou cocher), le texte, « Envoyer à 12 élèves ».
 * @param {{ w: World, listed: Client[], word: string, words: string, onClose: () => void }} props
 */
function BroadcastSheet({ w, listed, word, words, onClose }) {
  const toast = useToast();
  const all = useMemo(() => (w.clients || []).filter(c => c && reachable(c)).sort((a, b) => a.firstName.localeCompare(b.firstName, "fr")), [w.clients]);
  const shownActive = listed.filter(reachable);
  const narrowed = shownActive.length > 0 && shownActive.length < all.length;
  const [who, setWho] = useState(/** @type {Audience} */ (narrowed ? "liste" : "tous"));
  const [picked, setPicked] = useState(() => new Set(/** @type {string[]} */ ([])));
  const [text, setText] = useState("");
  const ids = audienceOf(who, all, shownActive, picked);
  const n = ids.length;
  const left = 2000 - text.trim().length;
  const off = (w.clients || []).filter(c => c && !reachable(c)).length;
  const toWho = `${n} ${n > 1 ? words : word}`;
  const can = n > 0 && n <= 200 && text.trim().length > 0 && left >= 0;

  const send = () => {
    if (!can) return;
    const t = Date.now();
    const body = text.trim();
    const token = store.update(`Message à ${toWho}`, x => broadcast(x, { clientIds: ids, text: body }, t));
    if (!token) { toast("Rien n'a été envoyé : vérifie le message et les destinataires.", { tone: "danger", icon: "triangle-alert" }); return; }
    haptic("success");
    toast(`Message envoyé à ${toWho}, chacun dans son fil.`, { tone: "ok", icon: "send", undo: () => store.revert(token) });
    onClose();
  };
  /** @param {string} id @param {boolean} on */
  const toggle = (id, on) => setPicked(p => { const nx = new Set(p); if (on) nx.add(id); else nx.delete(id); return nx; });
  /** @type {{ value: Audience, label: string }[]} */
  const options = [{ value: "tous", label: `Tous (${all.length})` }];
  if (narrowed) options.push({ value: "liste", label: `Liste affichée (${shownActive.length})` });
  options.push({ value: "choix", label: "Choisir" });

  const footer = html`<div class="ca-bc-foot">
    <button type="button" class="btn ghost ca-tap" onClick=${onClose}>Annuler</button>
    <${Button} kind="primary" icon="send" disabled=${!can} onClick=${send}>${n > 0 ? `Envoyer à ${toWho}` : "Envoyer"}<//>
  </div>`;
  return html`<${Sheet} open=${true} onClose=${onClose} title="Message à plusieurs" footer=${footer}>
    <div class="stack ca-scope ca-bc" style="--gap:14px">
      <div class="stack" style="--gap:8px">
        <span class="ca-field-l">À qui ?</span>
        <${Segmented} label="Destinataires" value=${who} onChange=${(/** @type {Audience} */ v) => setWho(v)} options=${options} />
        ${who === "choix" && html`<div class="stack" style="--gap:6px">
          <div class="between"><span class="xs muted">${picked.size ? `${picked.size} ${picked.size > 1 ? "cochés" : "coché"}` : `Coche les ${words}.`}</span>
            <button type="button" class="ca-link" onClick=${() => setPicked(picked.size === all.length ? new Set() : new Set(all.map(c => c.id)))}>${picked.size === all.length ? "Tout décocher" : "Tout cocher"}</button></div>
          <ul class="list ca-bc-list" aria-label=${`Choisir les ${words}`}>
            ${all.map(c => html`<li key=${c.id} class="ca-bc-row">
              <${Check} checked=${picked.has(c.id)} onChange=${(/** @type {boolean} */ v) => toggle(c.id, v)} label=${fullName(c)} />
              <button type="button" class="ca-bc-name" onClick=${() => toggle(c.id, !picked.has(c.id))}>
                <${Avatar} person=${c} size="s" /><span class="clamp1">${fullName(c)}</span>
              </button>
            </li>`)}
          </ul>
        </div>`}
        ${who === "liste" && html`<p class="xs muted clamp2">${shownActive.slice(0, 6).map(c => c.firstName).join(", ")}${shownActive.length > 6 ? ` et ${shownActive.length - 6} autres` : ""}.</p>`}
      </div>
      <div class="stack" style="--gap:6px">
        <${TextArea} value=${text} onInput=${setText} rows=${5} maxLength=${2000} label="Ton message"
          placeholder="Ex. : planning des fêtes. Pas de séance le 25 décembre, reprise le 27. Bonnes fêtes !" onSubmit=${send} />
        <div class="between xs muted"><span>Chacun le reçoit dans son fil ; les réponses arrivent une par une.</span><span class="tnum">${left < 200 ? `${Math.max(0, left)} caractères restants` : ""}</span></div>
      </div>
      ${off > 0 && html`<${Notice} icon="info">Les suivis en pause ou terminés ne le reçoivent pas.<//>`}
    </div>
  <//>`;
}

/** Pastilles de semaine compactes pour le tableau. @param {{ ag: import("../../engine/agenda.js").Agenda|null }} props */
function MiniWeek({ ag }) {
  if (!ag) return html`<span class="xs muted">Sans programme</span>`;
  const planned = ag.week.filter(d => d.kind === "seance" && !d.optional).length;
  const done = ag.week.filter(d => d.status === "faite").length;
  const missed = ag.week.filter(d => d.status === "manquee" && !d.sick).length;
  const label = `Cette semaine : ${doneOf(done, planned)}${missed ? `, ${missed} manquée${missed > 1 ? "s" : ""}` : ""}`;
  return html`<span class="ca-mweek" role="img" aria-label=${label} title=${label}>
    ${ag.week.map(d => {
      const st = d.status === "faite" ? "ok" : d.status === "manquee" && !d.sick ? "ko" : d.kind === "seance" ? "plan" : "rest";
      return html`<i key=${d.date} class=${`${st}${d.date === ag.date ? " today" : ""}`}><b>${dayShort(weekday(d.date)).slice(0, 1).toUpperCase()}</b></i>`;
    })}
  </span>`;
}

/** « d'élèves », « de clients », « d'athlètes ». @param {string} words */
const deMot = words => (/^[aeiouyhàâéèêîôû]/i.test(words) ? `d'${words}` : `de ${words}`);

/** @param {{ base: string }} props */
export function ClientsView({ base }) {
  const w = useWorld();
  const nav = useNav();
  const now = useClock(w);
  const k = minuteOf(now);
  const rootRef = useRef(/** @type {HTMLDivElement|null} */ (null));
  const wide = useWide(rootRef);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState(/** @type {Filter} */ ("tous"));
  const [bcOpen, setBcOpen] = useState(false);
  const word = (w.coach && w.coach.word) || "élève";
  const words = wordPlural(word);

  const rows = useMemo(() => {
    /** @type {Map<string, Card[]>} */
    const see = new Map();
    for (const card of queueOf(w, now)) {
      for (const id of new Set([card.clientId, ...(card.ref && Array.isArray(card.ref.clientIds) ? card.ref.clientIds : [])])) {
        if (!id) continue;
        const l = see.get(id);
        if (l) l.push(card); else see.set(id, [card]);
      }
    }
    return (w.clients || []).filter(Boolean).map(c => {
      const mine = see.get(c.id) || [];
      return { c, st: topicState(stateOf(w, c.id, now), mine), last: lastActivityAt(w, c, now), see: mine.length > 0, topics: mine.length };
    }).sort((a, b) => Number(b.see) - Number(a.see) || (b.last || 0) - (a.last || 0) || a.c.firstName.localeCompare(b.c.firstName, "fr"));
  }, [w, k]);
  const agendas = useMemo(() => (wide ? new Map(rows.map(r => [r.c.id, agendaFor(w, r.c.id, now)])) : new Map()), [w, k, wide]);

  const count = {
    avoir: rows.filter(r => r.see).length,
    tous: rows.filter(r => r.c.status !== "termine").length,
    pause: rows.filter(r => r.c.status === "en_pause").length,
    termines: rows.filter(r => r.c.status === "termine").length,
  };
  /** @param {{c: Client, see: boolean}} r */
  const inFilter = r => (filter === "avoir" ? r.see : filter === "pause" ? r.c.status === "en_pause" : filter === "termines" ? r.c.status === "termine" : r.c.status !== "termine");
  const shown = rows.filter(r => inFilter(r) && matchesQuery(searchFields(r.c), q));
  /** @param {string} id */
  const go = id => { haptic("tap"); nav.go(`${base}/eleve/${encodeURIComponent(id)}`); };
  /** @param {Filter} f */
  const pick = f => { haptic("tick"); setFilter(f); };

  return html`<div class="scroll ca-scope ca-clients" ref=${rootRef}>
    <div class=${`page${wide ? " wide" : ""}`}>
      <${PageHead} eyebrow=${`${count.tous} ${count.tous > 1 ? words : word} suivi${count.tous > 1 ? "s" : ""}`} title=${cap(words)}
        right=${html`<div class="hstack ca-head-acts">
          ${rows.some(r => reachable(r.c)) && (wide
            ? html`<${Button} kind="secondary" icon="send" onClick=${() => { haptic("tap"); setBcOpen(true); }}>Message à plusieurs<//>`
            : html`<${IconButton} icon="send" kind="filled" label="Message à plusieurs" onClick=${() => { haptic("tap"); setBcOpen(true); }} />`)}
          <${Button} kind="soft" icon="user-plus" onClick=${() => { haptic("tap"); nav.go(`${base}/inviter`); }} label=${`Inviter un ${word}`}>Inviter<//>
        </div>`} />
      <div class="ca-tools">
        <${SearchInput} value=${q} onInput=${setQ} placeholder="Prénom, objectif, étiquette…" label=${`Rechercher un ${word}`} />
        <${Chips} label="Filtrer la liste">
          <${Chip} pressed=${filter === "avoir"} count=${count.avoir} onClick=${() => pick("avoir")}>À voir<//>
          <${Chip} pressed=${filter === "tous"} count=${count.tous} onClick=${() => pick("tous")}>Tous<//>
          <${Chip} pressed=${filter === "pause"} count=${count.pause} onClick=${() => pick("pause")}>En pause<//>
          ${count.termines > 0 && html`<${Chip} pressed=${filter === "termines"} count=${count.termines} onClick=${() => pick("termines")}>Terminés<//>`}
        <//>
      </div>

      ${!shown.length ? html`<div class="card pad-l">
          ${q.trim()
            ? html`<${Empty} icon="search" title=${`Aucun ${word} ne correspond à « ${q.trim()} ».`} text="Vérifie l'orthographe ou cherche un objectif, une étiquette."
                action=${html`<${Button} kind="secondary" onClick=${() => setQ("")}>Effacer<//>`} />`
            : filter === "avoir" ? html`<${Empty} icon="circle-check" title="Personne à voir pour l'instant." text="Tout roule : l'app te préviendra." />`
            : filter === "pause" ? html`<${Empty} icon="moon" title="Aucun suivi en pause." />`
            : html`<${Empty} icon="users" title=${`Pas encore ${deMot(words)}`} text=${`Invite ton premier ${word} : il reçoit un lien et son programme.`}
                action=${html`<${Button} kind="primary" icon="user-plus" onClick=${() => nav.go(`${base}/inviter`)}>Inviter<//>`} />`}
        </div>`
      : wide ? html`<div class="card ca-table-wrap">
          <table class="ca-table">
            <thead><tr>
              <th scope="col">${cap(word)}</th><th scope="col">Niveau</th><th scope="col">Cette semaine</th>
              <th scope="col">Dernière saisie</th><th scope="col">Formule</th><th scope="col">Statut</th>
            </tr></thead>
            <tbody>
              ${shown.map(({ c, st, last, see, topics }) => html`<tr key=${c.id} class=${see ? "see" : ""} onClick=${() => go(c.id)}>
                <td><button type="button" class="ca-cell-name" onClick=${(/** @type {Event} */ e) => { e.stopPropagation(); go(c.id); }}>
                  <${Avatar} person=${c} size="s" presence=${st.label === "En séance" ? "live" : null} />
                  <span class="stack" style="--gap:1px;min-width:0"><span class="strong clamp1">${fullName(c)}</span><span class="xs sub clamp2">${withoutLabel(st.sentence, st.label)}</span></span>
                </button></td>
                <td><span class="ca-pill">${LEVEL_LABEL[c.level] || "Essentiel"}</span></td>
                <td><${MiniWeek} ag=${agendas.get(c.id) || null} /></td>
                <td class="tnum small">${last ? fmtAgo(last, now) : html`<span class="muted">Jamais</span>`}</td>
                <td class="small"><span class="clamp1">${c.billing ? `${FORMULA_LABEL[c.billing.formula] || "—"}${c.billing.price > 0 ? ` · ${eur(c.billing.price)}` : ""}` : "—"}</span></td>
                <td><span class="stack" style="--gap:4px;align-items:flex-start"><${Status} tone=${st.tone} icon=${st.icon} label=${st.label} />
                  ${topics > 0 && html`<span class="xs ca-see-n">${topics} ${topics > 1 ? "sujets" : "sujet"} à voir</span>`}</span></td>
              </tr>`)}
            </tbody>
          </table>
        </div>`
      : html`<ul class="list ca-clist" aria-label=${cap(words)}>
          ${shown.map(({ c, st, last, topics }) => html`<li key=${c.id}>
            <button type="button" class="row ca-crow" onClick=${() => go(c.id)}>
              <${Avatar} person=${c} presence=${st.label === "En séance" ? "live" : null} />
              <span class="grow stack" style="--gap:3px">
                <span class="ca-crow-top"><span class="title clamp1">${fullName(c)}</span><${Status} tone=${st.tone} icon=${st.icon} label=${st.label} /></span>
                <span class="subline clamp2">${withoutLabel(st.sentence, st.label)}</span>
                <span class="xs muted clamp1"><span class="ca-lvl">${LEVEL_LABEL[c.level] || "Essentiel"}</span>${last ? ` · ${fmtAgo(last, now)}` : " · aucune saisie"}${topics > 0 && html` · <span class="ca-see-n">${topics} ${topics > 1 ? "sujets" : "sujet"} à voir</span>`}</span>
              </span>
              <${Icon} name="chevron-right" class="chev" />
            </button>
          </li>`)}
        </ul>`}
      ${shown.length > 0 && html`<p class="xs muted ca-foot-note">${shown.length} ${shown.length > 1 ? words : word} affiché${shown.length > 1 ? "s" : ""} · mis à jour à l'instant</p>`}
    </div>
    ${bcOpen && html`<${BroadcastSheet} w=${w} listed=${shown.map(r => r.c)} word=${word} words=${words} onClose=${() => setBcOpen(false)} />`}
  </div>`;
}

