// @ts-check
/* Élèves : recherche sans accents, filtres (à voir, tous, en pause, terminés). Téléphone : liste ; grand écran :
   vrai tableau (niveau, semaine, dernière saisie, formule, statut) à en-têtes collants. */
import { html, useState, useMemo, useRef } from "../../lib/html.js";
import { useWorld } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { fmtAgo, dayShort, weekday } from "../../lib/dates.js";
import { cap, eur } from "../../lib/format.js";
import { lastActivityAt, agendaFor } from "../../engine/index.js";
import { PageHead, Avatar, Status, SearchInput, Chips, Chip, Empty, Button } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { wordPlural } from "./shell.js";
import { useClock, queueOf, stateOf, minuteOf, useWide, fullName } from "./queue-data.js";
import { matchesQuery, searchFields, LEVEL_LABEL, FORMULA_LABEL, withoutLabel } from "./queue-logic.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {'avoir'|'tous'|'pause'|'termines'} Filter */

/** Pastilles de semaine compactes pour le tableau. @param {{ ag: import("../../engine/agenda.js").Agenda|null }} props */
function MiniWeek({ ag }) {
  if (!ag) return html`<span class="xs muted">Sans programme</span>`;
  const planned = ag.week.filter(d => d.kind === "seance" && !d.optional).length;
  const done = ag.week.filter(d => d.status === "faite").length;
  const missed = ag.week.filter(d => d.status === "manquee" && !d.sick).length;
  const label = `Cette semaine : ${done} ${done > 1 ? "séances faites" : "séance faite"} sur ${Math.max(planned, done)}${missed ? `, ${missed} manquée${missed > 1 ? "s" : ""}` : ""}`;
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
  const word = (w.coach && w.coach.word) || "élève";
  const words = wordPlural(word);

  const rows = useMemo(() => {
    /** @type {Map<string, number>} */
    const see = new Map();
    for (const card of queueOf(w, now)) {
      for (const id of new Set([card.clientId, ...(card.ref && Array.isArray(card.ref.clientIds) ? card.ref.clientIds : [])])) if (id) see.set(id, (see.get(id) || 0) + 1);
    }
    return (w.clients || []).filter(Boolean).map(c => ({ c, st: stateOf(w, c.id, now), last: lastActivityAt(w, c, now), see: see.has(c.id), topics: see.get(c.id) || 0 }))
      .sort((a, b) => Number(b.see) - Number(a.see) || (b.last || 0) - (a.last || 0) || a.c.firstName.localeCompare(b.c.firstName, "fr"));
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
        right=${html`<${Button} kind="soft" icon="user-plus" onClick=${() => { haptic("tap"); nav.go(`${base}/inviter`); }} label=${`Inviter un ${word}`}>Inviter<//>`} />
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
                  <span class="stack" style="--gap:1px;min-width:0"><span class="strong clamp1">${fullName(c)}</span><span class="xs sub clamp1">${withoutLabel(st.sentence, st.label)}</span></span>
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
                <span class="subline clamp1">${withoutLabel(st.sentence, st.label)}</span>
                <span class="xs muted clamp1"><span class="ca-lvl">${LEVEL_LABEL[c.level] || "Essentiel"}</span>${last ? ` · ${fmtAgo(last, now)}` : " · aucune saisie"}${topics > 0 && html` · <span class="ca-see-n">${topics} ${topics > 1 ? "sujets" : "sujet"} à voir</span>`}</span>
              </span>
              <${Icon} name="chevron-right" class="chev" />
            </button>
          </li>`)}
        </ul>`}
      ${shown.length > 0 && html`<p class="xs muted ca-foot-note">${shown.length} ${shown.length > 1 ? words : word} affiché${shown.length > 1 ? "s" : ""} · mis à jour à l'instant</p>`}
    </div>
  </div>`;
}

