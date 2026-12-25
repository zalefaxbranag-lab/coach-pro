// @ts-check
/* « Santé » : questionnaire (date, résultat, mise à jour), suivi par le coach d'un « oui », zones à ménager (ajout
   avec note facultative passée au contrôle de sécurité, retrait annulable) et le rappel fixe des numéros d'urgence.
   Vocabulaire : « zone à ménager », « parles-en à un professionnel de santé » ; jamais de vocabulaire médical. */
import { html, useState } from "../../lib/html.js";
import { store, useWorld, useNow } from "../../lib/store.js";
import * as E from "../../engine/index.js";
import { Button, Chip, Empty, IconButton, LinkButton, Notice, SectionHead, TextArea, TopBar } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { Sheet } from "../../ui/sheet.js";
import { useStopScreen, useToast } from "../../ui/screen.js";
import { HEALTH_IDS, HEALTH_OK, WHERE_UNSURE, formOf, splitForm, isAnswered, jointWhere } from "../../domain/health.js";
import { CARE_ZONES, zoneLabel, isCareZone } from "../../domain/zones.js";
import { noteRead, mustCare, stopFor } from "../../ai/health-read.js";
import { dayKey, fmtDM, fmtLong } from "../../lib/dates.js";
import { cleanText } from "../../lib/format.js";
import { HealthQuestions, HealthAdvice, allAnswered, zonesAsked } from "./health-questions.js";
import { coachReceives, notReceivedLine } from "./coach-reach.js";
import { ClearanceNotice, ClearanceStatus, TalkNotice, uncovered, waitOf } from "./clearance.js";
import { talkedDone } from "./talk-words.js";
import { NB } from "./settings-words.js";
import { HealthSaid } from "./health-said.js";

/** @param {{ base: string, mode?: 'demo'|'suivi'|'solo' }} props */
export function HealthView({ base }) {
  const w = useWorld();
  const toast = useToast();
  const stop = useStopScreen();
  const now = useNow(60000);
  const [quizOpen, setQuizOpen] = useState(false);
  const [draft, setDraft] = useState(/** @type {import("../../domain/health.js").HealthForm} */ ({}));
  const [draftZones, setDraftZones] = useState(/** @type {string[]} */ ([]));
  const [draftWords, setDraftWords] = useState(/** @type {Record<string, string>} */ ({}));
  const [addOpen, setAddOpen] = useState(false);
  const [zone, setZone] = useState(/** @type {string|null} */ (null));
  const [note, setNote] = useState("");
  const me = w.clients.find(c => c.id === w.me.clientId) || null;
  if (!me) {
    return html`<div class="scroll"><${TopBar} title="Ma santé" fallback=${`${base}/moi`} />
      <div class="page"><${Empty} icon="user" title="Aucun profil" text="Choisis un élève dans le menu de la démo." /></div></div>`;
  }
  const coach = w.coach;
  const name = coach ? coach.firstName : "";
  const tz = E.tzOf(me);
  const h = me.health || { answers: {}, date: "", flagged: false, zones: [] };
  const zones = (Array.isArray(h.zones) ? h.zones : []).filter(z => z && typeof z.zone === "string");
  const filled = !!h.date && HEALTH_IDS.every(id => typeof h.answers?.[id] === "boolean");
  const form = formOf(h);
  const free = CARE_ZONES.filter(z => !zones.some(x => x.zone === z.id));
  // « Où ? » tel qu'enregistré (NC-02) : zones à ménager, « je ne sais pas où », ou rien de choisi.
  const where = jointWhere(h);
  const shownZones = [...zones.map(z => z.zone), ...(where === "nsp" ? [WHERE_UNSURE] : [])];

  const openQuiz = () => {
    // « Je ne sais pas » revient tel quel ; les zones à ménager déjà là sont cochées sous « Où ? ».
    const f = formOf(h);
    setDraft(filled ? f : Object.fromEntries(HEALTH_IDS.filter(id => isAnswered(f[id])).map(id => [id, f[id]])));
    setDraftZones([...zones.map(z => z.zone).filter(id => CARE_ZONES.some(c => c.id === id)), ...(h.whereUnsure === true ? [WHERE_UNSURE] : [])]);
    setDraftWords({ ...(h.words || {}) });
    setQuizOpen(true);
  };
  const saveQuiz = () => {
    if (!allAnswered(draft)) return;
    const t = Date.now();
    const { answers, unsure } = splitForm(draft);
    const had = zones.map(z => z.zone);
    // « Où ? » ne compte qu'avec un « oui » (ou un « je ne sais pas ») aux os et articulations : ce qui est coché
    // devient une zone à ménager, ce qui est décoché est retiré ; sinon les zones restent comme elles sont.
    const sync = zonesAsked(draft);
    // « Je ne sais pas où » (sans zone cochée) : séance prudente jusqu'à ce qu'une zone soit choisie (NC-02).
    const whereUnsure = sync ? draftZones.includes(WHERE_UNSURE) && !draftZones.some(isCareZone) : undefined;
    const token = store.update("Questionnaire santé", x => {
      let n = E.answerHealth(x, { clientId: me.id, answers, unsure, whereUnsure, words: draftWords }, t);
      if (sync) {
        for (const z of draftZones) if (isCareZone(z) && !had.includes(z)) n = E.addZone(n, { clientId: me.id, zone: z }, t);
        for (const z of had) if (CARE_ZONES.some(c => c.id === z) && !draftZones.includes(z)) n = E.removeZone(n, { clientId: me.id, zone: z }, t);
      }
      return n;
    });
    setQuizOpen(false);
    if (token) toast("Questionnaire enregistré.", { tone: "ok", undo: () => store.revert(token) });
  };
  const openAdd = () => { setZone(null); setNote(""); setAddOpen(true); };
  // La précision lue pendant qu'il écrit : un mot d'alerte (« la tête qui tourne ») a sa conduite tout de suite (ELV-02).
  const mother = E.isMother(me) && !!note.trim(); // une zone à ménager, sans un mot : pas un mal d'aujourd'hui
  const said = addOpen ? noteRead(zone, note, mother) : null;
  const saveZone = () => {
    if (!zone) return;
    const text = cleanText(note, 200);
    const read = noteRead(zone, text, mother), danger = read && read.kind === "danger" ? read : null;
    const t = Date.now();
    // Signe grave écrit dans la note (« douleur dans la poitrine quand je cours ») : alerte au coach (K1), retirable si
    // ce n'était pas un signe chez l'élève, puis l'écran d'arrêt « hors séance ».
    const token = store.update(danger ? "Zone à ménager · alerte transmise" : "Zone à ménager", x => {
      const n = E.addZone(x, { clientId: me.id, zone, note: text }, t);
      return danger ? E.reportAlert(n, { clientId: me.id, kind: danger.danger, note: text, source: "texte" }, t) : n;
    }, danger ? { undoable: false } : undefined);
    setAddOpen(false);
    if (danger) { stop(stopFor(danger.danger, text, mother), "repos"); return; }
    if (token) toast(`Zone à ménager ajoutée${NB}: ${zoneLabel(zone).toLowerCase()}.`, { tone: "ok", undo: () => store.revert(token) });
  };
  /** @param {string} id */
  const removeZone = id => {
    const token = store.update("Zone retirée", x => E.removeZone(x, { clientId: me.id, zone: id }, Date.now()));
    if (token) toast(`Zone retirée${NB}: ${zoneLabel(id).toLowerCase()}.`, { undo: () => store.revert(token) });
  };

  return html`<div class="scroll">
    <${TopBar} title="Ma santé" fallback=${`${base}/moi`} />
    <div class="page">
      <section class="section">
        <${SectionHead} title="Questionnaire" />
        <div class="card pad stack" style="--gap:12px">
          <div class="sc-quiz-head">
            <span class="tile" aria-hidden="true"><${Icon} name="clipboard-list" /></span>
            <div class="grow stack" style="--gap:2px">
              <div class="sc-fact-t">${filled ? `Rempli le ${fmtLong(h.date)}` : "Pas encore rempli"}</div>
              ${!filled && html`<div class="sc-fact-s">Sept questions, avant de commencer ou de reprendre.</div>`}
            </div>
          </div>
          ${filled
            ? (h.flagged
              ? html`<${HealthAdvice} form=${uncovered(form, me)} coach=${coach ? name : null} zones=${shownZones} title="Tes réponses" done=${talkedDone(me)} />`
              // Un signe grave signalé depuis : « Rien à signaler » ne vaut plus que pour le questionnaire (ELV-07).
              : waitOf(w, me) ? html`<${Notice} tone="neutral">Questionnaire${NB}: tu as répondu «${NB}Non${NB}» partout. Depuis, tu as signalé un signe grave.<//>`
              : html`<p class="sc-ack ok"><${Icon} name="circle-check" /><span>Rien à signaler. Si ta santé change, mets-le à jour.</span></p>`)
            : html`<p class="sub small">Quelques secondes, pour commencer en confiance. Ce n'est pas un avis médical.</p>`}
          ${filled && html`<${ClearanceNotice} me=${me} coach=${coach ? name : null} compact=${true} />`}
          ${filled && html`<${ClearanceStatus} me=${me} coach=${coach ? name : null} tz=${tz} />`}
          <${TalkNotice} me=${me} coach=${coach ? name : null} />
          ${filled && h.flagged && coach && html`<p class=${`sc-ack${h.coachAck ? " ok" : ""}`}>
            <${Icon} name=${h.coachAck ? "badge-check" : "clock"} />
            <span>${h.coachAck ? E.endDot(`${name} a vu tes réponses le ${fmtDM(dayKey(h.coachAck, tz))}`) : coachReceives(w) ? `${name} n'a pas encore confirmé les avoir lues.` : notReceivedLine(w, name)}</span>
          </p>`}
          <div><${Button} kind=${filled ? "secondary" : "primary"} icon=${filled ? "pencil" : "clipboard-list"} onClick=${openQuiz}>
            ${filled ? "Mettre à jour" : "Remplir le questionnaire"}<//></div>
        </div>
      </section>

      <section class="section">
        <${SectionHead} title="Zones à ménager" />
        ${zones.length
          ? html`<div class="sc-zones">
              ${zones.map(z => html`<div class="sc-zone" key=${z.zone}>
                <span class="tile warn" aria-hidden="true"><${Icon} name="person-standing" /></span>
                <div class="grow stack sc-zone-body" style="--gap:2px">
                  <div class="sc-zone-t">${zoneLabel(z.zone)}</div>
                  ${z.since && html`<div class="sc-zone-s">${`Depuis le ${fmtDM(z.since)}`}</div>`}
                  ${z.note && html`<p class="sc-zone-n">${z.note}</p>`}
                </div>
                <${IconButton} icon="trash-2" label=${`Retirer${NB}: ${zoneLabel(z.zone)}`} onClick=${() => removeZone(z.zone)} />
              </div>`)}
            </div>`
          : where === "nsp"
          ? html`<div class="card pad sc-zones-empty">
              <div class="sc-fact-t">Os ou articulation, sans savoir où</div>
              <div class="sc-fact-s">Tes séances restent prudentes, sans exercice exigeant, et l'app n'ajoute pas de poids. Dès que tu sais où, ajoute la zone${NB}: seuls les exercices qui la sollicitent seront alors remplacés.</div>
            </div>`
          : html`<div class="card pad sc-zones-empty">
              <div class="sc-fact-t">Aucune zone à ménager</div>
              <div class="sc-fact-s">Un genou, un dos fragile${NB}? Ajoute-le, tes séances en tiendront compte.</div>
            </div>`}
        ${zones.length > 0 && html`<p class="sc-hint">${coach
          ? `Les exercices qui sollicitent ces zones sont remplacés par les alternatives prévues par ${name}.`
          : "Les exercices qui sollicitent ces zones sont remplacés par les alternatives prévues dans ton programme."}</p>`}
        ${free.length > 0 && html`<div class="mt8"><${Button} kind="soft" icon="plus" onClick=${openAdd}>Ajouter une zone<//></div>`}
      </section>

      <section class="section">
        <div class="sc-sos" role="note">
          <${Icon} name="phone" />
          <div class="grow stack" style="--gap:10px">
            <p>Douleur dans la poitrine, malaise, essoufflement inhabituel${NB}: appelle le 15 ou le 112.</p>
            <div class="hstack wrap" style="--gap:8px">
              <${LinkButton} href="tel:15" size="s" icon="phone" label="Appeler le 15">Appeler le 15<//>
              <${LinkButton} href="tel:112" size="s" icon="phone" label="Appeler le 112">Appeler le 112<//>
            </div>
          </div>
        </div>
      </section>
    </div>

    <${Sheet} open=${quizOpen} onClose=${() => setQuizOpen(false)} title="Questionnaire santé" size="full"
      footer=${html`<${Button} kind="secondary" onClick=${() => setQuizOpen(false)}>Annuler<//>
        <${Button} kind="primary" disabled=${!allAnswered(draft)} onClick=${saveQuiz}>Enregistrer<//>`}>
      <p class="sub small sc-sheet-lead">Vérifie chaque réponse. Si tu hésites, «${NB}Je ne sais pas${NB}» compte comme un oui, par prudence.</p>
      <${HealthQuestions} form=${draft} onChange=${setDraft} coach=${coach ? name : null} idPrefix="sante-hq" okText=${HEALTH_OK}
        zones=${draftZones} onZones=${setDraftZones} me=${me} words=${draftWords} onWords=${setDraftWords} />
    <//>

    <${Sheet} open=${addOpen} onClose=${() => setAddOpen(false)} title="Ajouter une zone à ménager"
      footer=${html`<${Button} kind="secondary" onClick=${() => setAddOpen(false)}>Annuler<//>
        <${Button} kind="primary" disabled=${!zone} onClick=${saveZone}>Ajouter<//>`}>
      <div class="stack" style="--gap:14px">
        <div class="sc-chip-wrap" role="group" aria-label="Zone">
          ${free.map(z => html`<${Chip} key=${z.id} pressed=${zone === z.id} onClick=${() => setZone(z.id)}>${z.label}<//>`)}
        </div>
        <label class="field">
          <span class="label">Une précision${NB}? <span class="muted">Facultatif</span></span>
          <${TextArea} value=${note} onInput=${setNote} rows=${3} maxLength=${200} label="Précision sur la zone"
            placeholder="Par exemple : gêne en montant les escaliers." />
          <span class="hint">${coach && coachReceives(w) ? `${name} la verra avec la zone.` : coach ? `Elle reste sur ce téléphone${NB}: ${name} ne la reçoit pas d'ici.` : "Elle reste sur ce téléphone."}</span>
        </label>
        ${mustCare(said) && said && said.kind !== "danger" && html`<div class="sa-said" role="status"><${HealthSaid} key=${said.kind} me=${me} text=${note.trim()} read=${said} /></div>`}
      </div>
    <//>
  </div>`;
}
