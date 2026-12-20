// @ts-check
/**
 * « Dis-moi ce que tu as fait » : l'élève raconte (dictée du clavier ou texte), l'assistant comprend, l'élève coche,
 * l'app note tout d'un coup, au bon endroit, et tout s'annule d'un geste.
 * Étapes : saisie → analyse (IA annulable, sinon analyse locale, libellée) → aperçu (une ligne par action, cochée)
 * → reçus (liens vers la séance, la forme, la journée, les progrès, le fil).
 * Sécurité : `detectDanger` avant toute analyse (écran d'arrêt, aucun appel).
 */
import { html, useState, useEffect, useMemo, useRef } from "../../lib/html.js";
import * as E from "../../engine/index.js";
import { store, useWorld, useNow } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { cleanText, num, plural } from "../../lib/format.js";
import { callAI, aiAvailable } from "../../ai/relay.js";
import { validateActions, describeAction } from "../../ai/actions.js";
import { localDictee } from "../../ai/fallback.js";
import { detectDanger } from "../../ai/safety.js";
import { TopBar, Button, TextArea, Check, Chip, Chips, Notice, AiBadge, Badge, Empty, List, Row } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast, useStopScreen } from "../../ui/screen.js";
import { dicteeCtx } from "./dictation-ctx.js";
import { applyActionsReport } from "./dictation-apply.js";
import { byKind, unclearLines } from "./dictation-text.js";
import { frSpace } from "./thread-model.js";

/** @typedef {import("../../lib/types.js").Action} Action */
/** @typedef {import("./dictation-ctx.js").DicteeCtx} DicteeCtx */
/** @typedef {import("./dictation-apply.js").ApplyReport} ApplyReport */
/**
 * `note` : l'IA n'a pas répondu, l'analyse locale a pris le relais (dit dans l'aperçu, pas dans un toast qui
 * couvrirait les boutons).
 * @typedef {{ text: string, ctx: DicteeCtx, actions: Action[], rejected: { raw?: unknown, why: string }[], reply: string,
 *   ai: boolean, label: string, note?: string }} Analysis
 */

const MAX = 2000;
const PLACEHOLDER = "Squat 3 séries de 8 à 60 kg, bien dormi, midi : riz poulet";

/** Icône, ton et destination d'une action. @param {any} a */
function look(a) {
  switch (a && a.type) {
    case "serie": return { icon: "dumbbell", tone: "accent", where: "Séance du jour" };
    case "seance_faite": return { icon: "circle-check", tone: "ok", where: "Fin de séance" };
    case "forme": return a.pain ? { icon: "triangle-alert", tone: "warn", where: "Forme du jour · douleur signalée" } : { icon: "moon", tone: "accent", where: "Forme du jour" };
    case "repas": return { icon: "utensils", tone: "accent", where: "Repas du jour" };
    case "poids": return { icon: "scale", tone: "accent", where: "Pesée" };
    case "habitude": return { icon: "repeat", tone: "accent", where: "Habitudes du jour" };
    case "note_coach": return { icon: "message-circle", tone: "info", where: "Message" };
    default: return { icon: "info", tone: "neutral", where: "" };
  }
}
/** Lien d'un reçu. @param {import("./dictation-apply.js").ApplyLink} link @param {string} base @param {string} coachName */
function linkOf(link, base, coachName) {
  switch (link) {
    case "seance": return { to: `${base}/seance/aujourdhui`, label: "Voir ma séance" };
    case "seances": return { to: `${base}/seances`, label: "Voir mes séances" };
    case "forme": return { to: `${base}/forme`, label: "Voir ma forme" };
    case "progres": return { to: `${base}/progres`, label: "Voir mes progrès" };
    case "fil": return { to: `${base}/fil`, label: `Voir le fil avec ${coachName}` };
    default: return { to: base, label: "Voir ma journée" };
  }
}

/** @param {{ base: string, mode?: 'demo'|'solo' }} props */
export function DictationView({ base, mode = "demo" }) {
  const w = useWorld();
  const nav = useNav();
  const toast = useToast();
  const stop = useStopScreen();
  const now = useNow(60000);
  const me = w.clients.find(c => c.id === w.me.clientId) || null;
  const coach = mode === "solo" ? null : w.coach;
  const coachName = coach ? coach.firstName : "";
  const who = coach ? `L'assistant de ${coachName}` : "Ton assistant";
  const [text, setText] = useState("");
  const [phase, setPhase] = useState(/** @type {'input'|'busy'|'preview'|'done'} */ ("input"));
  const [res, setRes] = useState(/** @type {Analysis|null} */ (null));
  const [checked, setChecked] = useState(/** @type {boolean[]} */ ([]));
  const [done, setDone] = useState(/** @type {{ report: ApplyReport, token: any }|null} */ (null));
  const ac = useRef(/** @type {AbortController|null} */ (null));
  const alive = useRef(true);
  const online = aiAvailable();
  useEffect(() => () => { alive.current = false; }, []);

  const minute = Math.floor(now / 60000);
  const examples = useMemo(() => (me && mode === "demo" ? examplesFor(w, me.id, now) : []), [w, me, mode, minute]);

  if (!me) return html`<div class="scroll sb-dict-scroll"><${TopBar} title="Dis-moi ce que tu as fait" fallback=${base} /><div class="page"><${Empty} icon="user" title="Profil introuvable" /></div></div>`;

  /** Analyse locale (repli honnête). @param {string} t @param {DicteeCtx} ctx @returns {Analysis|null} */
  const local = (t, ctx) => {
    const l = /** @type {any} */ (localDictee(t, /** @type {any} */ (ctx)));
    if (l && l.danger) { stop((l.danger && l.danger.kind) || l.kind || "autre"); return null; }
    const v = validateActions(l && Array.isArray(l.actions) ? l.actions : [], /** @type {any} */ (ctx));
    return { text: t, ctx, actions: v.ok, rejected: v.rejected, reply: (l && l.reply) || "", ai: false, label: (l && l.label) || "analyse locale" };
  };
  /** En solo, pas de coach à prévenir : les notes au coach sont écartées dès l'aperçu. @param {Analysis} a */
  const solo = a => {
    if (coach) return a;
    const keep = a.actions.filter(x => x.type !== "note_coach");
    const out = a.actions.filter(x => x.type === "note_coach").map(() => ({ why: "pas de coach à prévenir : rien n'est envoyé" }));
    return { ...a, actions: keep, rejected: [...a.rejected, ...out] };
  };

  const analyze = async () => {
    const t = cleanText(text, MAX);
    if (!t || phase === "busy") return;
    const d = detectDanger(t);
    if (d) { stop(d.kind); return; }
    const ctx = dicteeCtx(store.get(), me.id, Date.now());
    if (!ctx) return;
    haptic("tap");
    /** @type {Analysis|null} */
    let a = null;
    if (online) {
      setPhase("busy");
      const ctl = new AbortController();
      ac.current = ctl;
      const r = await callAI("dictee", { text: t, ctx }, { signal: ctl.signal });
      ac.current = null;
      if (!alive.current) return;
      if (r.ok && r.result && r.result.danger) { setPhase("input"); stop(r.result.kind); return; }
      if (r.ok && r.result) {
        const v = validateActions(r.result.actions, /** @type {any} */ (ctx));
        a = { text: t, ctx, actions: v.ok, rejected: v.rejected, reply: typeof r.result.reply === "string" ? r.result.reply : "", ai: true, label: "Rédigé par l'IA" };
      } else if (!r.ok && r.error && r.error.aborted) { setPhase("input"); return; }
      else {
        a = local(t, ctx);
        if (a) a = { ...a, note: "L'IA n'a pas répondu" };
      }
    } else a = local(t, ctx);
    if (!a) { setPhase("input"); return; }
    a = solo(a);
    a = { ...a, actions: byKind(a.actions) };
    setRes(a);
    setChecked(a.actions.map(() => true));
    setPhase("preview");
    haptic("tick");
  };

  const apply = () => {
    if (!res) return;
    const acts = res.actions.filter((_, i) => checked[i]);
    if (!acts.length) return;
    const t = Date.now();
    const ctx = { clientId: me.id, date: res.ctx.date };
    /** @type {ApplyReport|null} */
    let report = null;
    const token = store.update("Dictée notée", x => {
      const r = applyActionsReport(x, ctx, acts, t);
      if (!report) report = r;
      return r.world;
    });
    const rep = /** @type {ApplyReport} */ (report || applyActionsReport(store.get(), ctx, [], t));
    setDone({ report: rep, token });
    setPhase("done");
    const n = rep.applied.length;
    if (token && n) {
      haptic("success");
      toast(`${plural(n, "élément noté", "éléments notés")}.`, { tone: "ok", undo: () => { const ok = store.revert(token); if (ok) { setDone(null); setPhase("preview"); } return ok; } });
    } else haptic("warn");
  };
  const undoAll = () => {
    if (!done || !done.token) return;
    if (store.revert(done.token)) { haptic("tick"); toast("Annulé : rien n'est noté.", { icon: "undo-2" }); setDone(null); setPhase("preview"); }
    else toast("Impossible d'annuler : quelque chose a changé depuis.", { tone: "danger" });
  };
  const restart = () => { setText(""); setRes(null); setDone(null); setChecked([]); setPhase("input"); };
  const cancel = () => { if (ac.current) ac.current.abort(); };

  const top = html`<${TopBar} title="Dis-moi ce que tu as fait" fallback=${base} />`;
  /** Basculer une case. @param {number} i @param {boolean} v */
  const pick = (i, v) => setChecked(cs => cs.map((c, j) => (j === i ? v : c)));

  /* ---------- Reçus ---------- */
  if (phase === "done" && done && res) {
    const { report } = done;
    const n = report.applied.length;
    const main = report.applied.some(x => x.link === "seance") ? linkOf("seance", base, coachName) : null;
    const lost = unclearLines(res.rejected.filter(r => !/^pas de coach/.test(r.why)));
    return html`<div class="scroll sb-dict-scroll">${top}<div class="page sb-dict">
      <div class=${`sb-done${n ? "" : " none"}`}>
        <span class="sb-done-ico" aria-hidden="true"><${Icon} name=${n ? "circle-check" : "info"} /></span>
        <h2 class="h2">${n ? `${plural(n, "élément noté", "éléments notés")}` : "Rien n'a été noté"}</h2>
        <p class="sub">${n ? "Rangé au bon endroit. Tu peux tout annuler." : "Rien ne correspondait à ta journée : voici pourquoi."}</p>
      </div>
      ${report.started && html`<div class="mt16"><${Notice} tone="ok" icon="dumbbell" title=${`Ta séance « ${report.started.name} » est commencée.`}
        action=${html`<${Button} kind="secondary" iconRight="chevron-right" onClick=${() => nav.go(`${base}/seance/aujourdhui`)}>Continuer ma séance<//>`}>
        Les séries dictées y sont déjà. Termine-la quand tu as fini.
      <//></div>`}
      ${n > 0 && html`<section class="section">
        <div class="section-head"><h3 class="h3">Noté</h3></div>
        <${List} label="Ce qui a été noté">
          ${report.applied.map(x => { const l = look(x.action); const go = linkOf(x.link, base, coachName); return html`<${Row} key=${`a${x.index}`}
            icon=${l.icon} tone=${l.tone} title=${describeAction(x.action, /** @type {any} */ (res.ctx))} sub=${go.label}
            onClick=${() => nav.go(go.to)} label=${`${describeAction(x.action, /** @type {any} */ (res.ctx))} : ${go.label}`} />`; })}
        <//>
      </section>`}
      ${report.skipped.length > 0 && html`<section class="section">
        <div class="section-head"><h3 class="h3">Pas noté</h3></div>
        <${List} label="Ce qui n'a pas été noté">
          ${report.skipped.map(x => html`<${Row} key=${`s${x.index}`} icon="info" tone="neutral"
            title=${describeAction(x.action, /** @type {any} */ (res.ctx))} sub=${x.why} />`)}
        <//>
      </section>`}
      ${coach && lost.length > 0 && html`<div class="mt16"><${Notice} tone="info" icon="circle-help"
          title=${`Pas compris : ${lost.slice(0, 3).join(", ")}${lost.length > 3 ? "…" : ""}`}
          action=${html`<${Button} kind="secondary" icon="message-circle" onClick=${() => nav.go(`${base}/fil?texte=${encodeURIComponent(res.text)}`)}>Le dire à ${coachName}<//>`}>
        Ton texte est repris dans le fil : tu le relis avant d'envoyer.
      <//></div>`}
      <div class="sb-dict-actions">
        ${main && html`<${Button} kind="primary" size="l" block iconRight="chevron-right" onClick=${() => nav.go(main.to)}>${main.label}<//>`}
        <${Button} kind=${main ? "secondary" : "primary"} size="l" block icon="mic" onClick=${restart}>Dicter autre chose<//>
        ${done.token && n > 0 && html`<${Button} kind="ghost" block icon="undo-2" onClick=${undoAll}>Tout annuler<//>`}
      </div>
    </div></div>`;
  }

  /* ---------- Aperçu ---------- */
  if (phase === "preview" && res) {
    const count = checked.filter(Boolean).length;
    const all = count === res.actions.length;
    const lines = unclearLines(res.rejected);
    const redo = res.rejected.some(r => !/^pas de coach/.test(r.why));
    return html`<div class="scroll sb-dict-scroll">${top}<div class="page sb-dict">
      <div class="sb-ai-reply">
        <span class="sb-ai-mark" aria-hidden="true"><${Icon} name="sparkles" /></span>
        <div class="grow stack" style="--gap:6px">
          <div class="hstack wrap" style="--gap:8px"><span class="strong">${who}</span>
            ${res.ai ? html`<${AiBadge} />` : html`<${Badge} icon="scan-text">Analyse locale<//>`}</div>
          <p class="sb-ai-text">${frSpace(res.reply) || (res.actions.length ? "Voici ce que j'ai compris. Décoche ce qui est faux." : "Je n'ai rien reconnu à noter.")}</p>
        </div>
      </div>
      ${res.note && html`<div class="mt12"><${Notice} tone="info" icon="cloud-off"
          action=${online ? html`<${Button} kind="secondary" icon="rotate-ccw" onClick=${analyze}>Réessayer avec l'IA<//>` : null}>
        ${res.note} : analyse faite sur ton téléphone, en plus simple.
      <//></div>`}
      <blockquote class="sb-said pre">${res.text}</blockquote>
      ${res.actions.length > 0
        ? html`<section class="section">
            <div class="section-head"><h2 class="h3">À noter</h2><span class="small muted tnum">${count} sur ${res.actions.length}</span></div>
            <${List} label="Ce que l'assistant a compris">
              ${res.actions.map((a, i) => { const l = look(a); const d = describeAction(a, /** @type {any} */ (res.ctx)); return html`<${Row} key=${i}
                icon=${l.icon} tone=${l.tone} title=${d} sub=${a.type === "note_coach" && coachName ? `Message à ${coachName}` : l.where}
                tap=${(/** @type {MouseEvent} */ e) => { if (e.target instanceof Element && e.target.closest(".check, a, button")) return; haptic("tick"); pick(i, !checked[i]); }}
                right=${html`<${Check} checked=${!!checked[i]} onChange=${v => pick(i, v)} label=${`Noter : ${d}`} />`} />`; })}
            <//>
          </section>`
        : html`<${Empty} icon="scan-text" title="Rien à noter" text="Essaie avec des chiffres : « squat 3 × 8 à 60 kg, bien dormi, midi riz poulet »." />`}
      ${lines.length > 0 && html`<div class="sb-rejected-box">
        <ul class="sb-rejected" aria-label="Pas compris">${lines.map(l => html`<li key=${l}><${Icon} name="circle-help" /><span>Pas compris : ${l}</span></li>`)}</ul>
        ${redo && html`<p class="xs muted sb-rejected-hint">Redis-le autrement avec « Modifier le texte »${coach ? `, ou dis-le à ${coachName} une fois le reste noté` : ""}.</p>`}
      </div>`}
      <div class="sb-dict-actions">
        ${res.actions.length > 0 && html`<${Button} kind="primary" size="l" block icon="check" disabled=${count === 0} onClick=${apply}>
          ${all ? "Tout noter" : count ? `Noter ${plural(count, "élément")}` : "Coche au moins un élément"}
        <//>`}
        <${Button} kind="secondary" size="l" block icon="pencil" onClick=${() => setPhase("input")}>Modifier le texte<//>
      </div>
    </div></div>`;
  }

  /* ---------- Saisie ---------- */
  const busy = phase === "busy";
  const len = text.length;
  /** @param {string} ex */
  const addExample = ex => { haptic("tick"); setText(t => (t.trim() ? `${t.trim().replace(/[.,;]$/, "")}, ${ex}` : ex).slice(0, MAX)); };
  return html`<div class="scroll sb-dict-scroll">${top}<div class="page sb-dict">
    <p class="sub sb-dict-lead">Raconte comme tu parles : séance, forme, repas. ${who} range tout au bon endroit, et tu valides.</p>
    <div class=${`sb-dict-box${busy ? " busy" : ""}`}>
      <${TextArea} value=${text} onInput=${setText} rows=${6} maxLength=${MAX} placeholder=${PLACEHOLDER} autoFocus=${true}
        label="Ce que tu as fait" onSubmit=${analyze} />
      <div class="sb-dict-foot">
        <span class="hstack small muted" style="--gap:6px"><${Icon} name="mic" />Appuie sur le micro du clavier pour dicter.</span>
        <span class=${`xs tnum sb-count${len > MAX - 200 ? " warn" : ""}`}>${num(len, 0)} / ${num(MAX, 0)}</span>
      </div>
    </div>
    ${examples.length > 0 && !busy && html`<div class="sb-examples">
      <div class="eyebrow">Exemples</div>
      <${Chips} label="Exemples à essayer">${examples.map(ex => html`<${Chip} key=${ex} icon="plus" onClick=${() => addExample(ex)}>${ex}<//>`)}<//>
    </div>`}
    ${!online && html`<div class="mt12"><${Notice} tone="info" icon="cloud-off">Hors ligne : l'analyse se fait sur ton téléphone, en plus simple.<//></div>`}
    <div class="sb-dict-actions">
      <${Button} kind="primary" size="l" block icon="wand-sparkles" loading=${busy} disabled=${!text.trim()} onClick=${analyze}>
        ${busy ? `${who} lit ta journée…` : "Analyser"}
      <//>
      ${busy && html`<${Button} kind="ghost" block onClick=${cancel}>Annuler<//>`}
    </div>
    <p class="xs muted text-center sb-dict-note"><${Icon} name="lock" />Rien n'est noté sans ton accord. Le texte passe par l'IA, qui n'en garde rien.</p>
  </div></div>`;
}

/**
 * Exemples cliquables tirés du monde (séance du jour, habitudes, dernière pesée) : rien d'inventé hors contexte.
 * @param {import("../../lib/types.js").World} w @param {string} clientId @param {number} now
 * @returns {string[]}
 */
function examplesFor(w, clientId, now) {
  const c = E.clientOf(w, clientId);
  if (!c) return [];
  const out = [];
  const plan = E.todayFor(w, clientId, now);
  const it = plan && plan.kind === "seance"
    ? plan.items.find(i => i && i.unit === "reps" && (i.blockType === "series" || i.blockType === "superset") && Array.isArray(i.sets) && i.sets.length)
    : null;
  if (it) {
    const reps = (it.target && Number.isFinite(it.target.reps) ? it.target.reps : it.sets[0].reps) || 8;
    const kg = it.target && Number.isFinite(it.target.kg) && it.target.kg > 0 ? it.target.kg : null;
    out.push(`${it.name} ${it.sets.length} séries de ${reps}${kg ? ` à ${num(kg, 2)} kg` : ""}, bien dormi`);
  } else out.push("Bien dormi, pleine forme");
  out.push(c.level === "essentiel" ? "Midi : riz poulet" : "Midi : riz poulet et salade");
  const habits = Array.isArray(c.habits) ? c.habits : [];
  if (habits.length && c.level !== "essentiel") out.push(`${habits[0]} : fait`);
  if (plan && (plan.kind === "seance" || plan.inProgress)) out.push("Séance finie, dure mais bien, effort 8 sur 10");
  return out.slice(0, 4);
}
