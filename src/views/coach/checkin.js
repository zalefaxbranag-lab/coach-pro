// @ts-check
/* Bilans de la semaine — « le dimanche soir en 10 minutes ». Un élève par écran (sécurité et décrochage d'abord),
   « Valider et suivant », transition latérale, chrono, puis récap du temps gagné (estimation, barème du moteur).
   La série du jour (bilans validés, temps passé) est gardée dans l'onglet tant que des bilans attendent : en revenant,
   « Bilan 3 sur 5 » et le chrono reprennent où ils en étaient. `?recents=1` : seulement les bilans des 7 derniers jours
   (les plus anciens s'archivent depuis la file). Si le coach l'a choisi (Moi), ton copilote prépare le bilan suivant
   pendant qu'on lit celui-ci ; sinon, rien ne part à l'IA sans geste. */
import { html, useState, useEffect, useRef } from "../../lib/html.js";
import { store, useWorld } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { dayKey, weekday, fmtDuration } from "../../lib/dates.js";
import { LS_PREFIX } from "../../config.js";
import { plural, pluralWord } from "../../lib/format.js";
import { clientOf, coachTzOf, SAVED_MINUTES, BILAN_REVIEW_MINUTES, archiveCheckins } from "../../engine/index.js";
import { Avatar, Button, IconButton, ProgressBar, Empty } from "../../ui/components.js";
import { useToast } from "../../ui/screen.js";
import { Icon } from "../../ui/icons.js";
import { useClock, queueOf, pendingOf, useWide, firstNameOf, useHold } from "./queue-data.js";
import { reducedMotion } from "../../lib/scroll.js";
import { checkinOrder, savedMinutes, fmtElapsed, fmtChrono, nextCheckinDay, deNom, endDot, isOldBilan, validateBilan } from "./queue-logic.js";
import { activeNowOf } from "./activity-data.js";
import { clearDraft, saveDraft, replyKey } from "./queue-drafts.js";
import { CheckinStep } from "./checkin-step.js";
import { prefetchBilan } from "./queue-ai.js";
import { EstimateSheet } from "./autopilot.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Checkin} Checkin */
/** @typedef {import("./checkin-step.js").CheckinReply} CheckinReply */
/** @typedef {import("./checkin-step.js").CheckinAnswer} CheckinAnswer */
/** `answered` : sa question restée ouverte a eu sa réponse dans le même envoi (CR-03).
 * @typedef {{ id: string, clientId: string, reply: 'texte'|'vocal'|null, answered?: boolean }} DoneItem */

/** Série du jour dans cet onglet : bilans validés et temps passé (jamais sur le disque). */
const SERIES_KEY = `${LS_PREFIX}bilans-serie`;
/** @typedef {{ done: DoneItem[], spent: number }} Series */

/** Série gardée pour cet espace et ce jour, limitée aux bilans toujours validés. @param {World} w @param {number} now @returns {Series|null} */
function loadSeries(w, now) {
  try {
    const raw = sessionStorage.getItem(SERIES_KEY);
    const s = raw ? JSON.parse(raw) : null;
    if (!s || s.of !== w.createdAt || s.day !== dayKey(now, coachTzOf(w)) || !Array.isArray(s.done) || typeof s.spent !== "number") return null;
    const valid = new Set((w.checkins || []).filter(c => c && c.status === "valide").map(c => c.id));
    const done = s.done.filter((/** @type {any} */ d) => d && typeof d.id === "string" && valid.has(d.id));
    return done.length ? { done, spent: Math.max(0, Math.min(s.spent, 6 * 3600000)) } : null;
  } catch {
    return null;
  }
}
/** @param {World} w @param {number} now @param {Series|null} s */
function saveSeries(w, now, s) {
  try {
    if (!s || !s.done.length) sessionStorage.removeItem(SERIES_KEY);
    else sessionStorage.setItem(SERIES_KEY, JSON.stringify({ of: w.createdAt, day: dayKey(now, coachTzOf(w)), done: s.done, spent: s.spent }));
  } catch { /* stockage refusé : la série repart de zéro, rien d'autre */ }
}

/** « 1 min 30 » : temps de validation d'un bilan (barème du moteur, en minutes). @param {number} min */
const reviewTxt = min => { const m = Math.floor(min), s = Math.round((min - m) * 60); return s ? `${m} min ${String(s).padStart(2, "0")}` : `${m} min`; };

/** Chrono du parcours (se met à jour chaque seconde sans re-rendre l'écran). @param {{ since: number, until: number|null }} props */
function Chrono({ since, until }) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (until) return undefined;
    const t = setInterval(() => tick(x => x + 1), 1000);
    return () => clearInterval(t);
  }, [until]);
  const ms = (until || Date.now()) - since;
  return html`<span class="ca-chrono" role="timer" aria-label=${`Temps passé : ${fmtElapsed(ms)}`}>
    <${Icon} name="clock" /><span class="tnum" aria-hidden="true">${fmtChrono(ms)}</span>
  </span>`;
}

/** @param {{ base: string }} props */
export function CheckinFlow({ base }) {
  const w = useWorld();
  const nav = useNav();
  const toast = useToast();
  const now = useClock(w);
  const rootRef = useRef(/** @type {HTMLDivElement|null} */ (null));
  const wide = useWide(rootRef);
  // « ?recents=1 » : les bilans de la semaine seulement ; « ?anciens=1 » : ceux de plus de 7 jours seulement (« Les
  // ouvrir » de la carte des anciens bilans, N-02). Le compte de la série est alors celui de la carte.
  const recents = nav.params.recents === "1";
  const anciens = !recents && nav.params.anciens === "1";
  const pendingAll = pendingOf(w, now);
  const pending = recents ? pendingAll.filter(c => !isOldBilan(w, c, now)) : anciens ? pendingAll.filter(c => isOldBilan(w, c, now)) : pendingAll;
  const cards = queueOf(w, now);
  // Série du jour reprise (bilans déjà validés dans cet onglet, temps passé).
  const kept = useRef(/** @type {Series|null|undefined} */ (undefined));
  if (kept.current === undefined) kept.current = loadSeries(w, Date.now());
  const keptDone = kept.current ? kept.current.done : [];

  // Ordre figé à l'ouverture (sécurité, décrochage, puis moteur ; ?id= en tête), les arrivées en direct à la fin.
  const order = useRef(/** @type {string[]|null} */ (null));
  if (!order.current) order.current = [...new Set([...keptDone.map(d => d.id), ...checkinOrder(pending, cards, nav.params.id || null)])];
  else for (const c of pending) if (!order.current.includes(c.id)) order.current = [...order.current, c.id];
  const startedAt = useRef(Date.now() - (kept.current ? kept.current.spent : 0));
  const endedAt = useRef(/** @type {number|null} */ (null));
  const [done, setDone] = useState(/** @type {DoneItem[]} */ (keptDone));
  const [skipped, setSkipped] = useState(/** @type {string[]} */ ([]));
  /** Bilans archivés sans réponse pendant ce passage : dits à part dans le récap, jamais comptés comme validés (C16). */
  const [stored, setStored] = useState(0);
  const [est, setEst] = useState(false);

  const pendingIds = new Set(pending.map(c => c.id));
  const doneIds = new Set(done.map(d => d.id));
  const alive = order.current.filter(id => doneIds.has(id) || pendingIds.has(id));
  const currentId = alive.find(id => !doneIds.has(id) && !skipped.includes(id)) || null;
  const chk = currentId ? /** @type {Checkin|undefined} */ (pending.find(c => c.id === currentId)) || null : null;
  const client = chk ? clientOf(w, chk.clientId) : null;
  const n = alive.length;
  const i = currentId ? alive.indexOf(currentId) + 1 : n;
  const leftSkipped = skipped.filter(id => pendingIds.has(id));
  const finished = !chk && done.length > 0;
  // Le bilan suivant se prépare pendant qu'on lit celui-ci (après les demandes du bilan à l'écran).
  const nextId = currentId ? alive.slice(alive.indexOf(currentId) + 1).find(id => !doneIds.has(id) && !skipped.includes(id) && pendingIds.has(id)) || null : null;
  useEffect(() => {
    if (!nextId) return undefined;
    const t = setTimeout(() => {
      const c = pending.find(x => x.id === nextId);
      if (c) prefetchBilan(w, c, now);
    }, 1500);
    return () => clearTimeout(t);
  }, [nextId]);
  if (finished && !endedAt.current) endedAt.current = Date.now();
  if (!finished && endedAt.current) endedAt.current = null;
  // Série gardée à chaque bilan validé, et en quittant ; oubliée quand plus aucun bilan n'attend.
  const live = useRef({ done, left: pending.length });
  live.current = { done, left: pending.length };
  useEffect(() => { saveSeries(w, Date.now(), pending.length ? { done, spent: Date.now() - startedAt.current } : null); }, [done]);
  useEffect(() => () => {
    const t = Date.now();
    const x = store.has() ? store.get() : w;
    saveSeries(x, t, live.current.left ? { done: live.current.done, spent: (endedAt.current || t) - startedAt.current } : null);
  }, []);

  // Nouveau bilan à l'écran : on remonte en haut.
  const scrollTopKey = chk ? chk.id : finished ? "fin" : "vide";
  // Double toucher (NC-04) : le bilan qui arrive (ou le récap) ignore les touchers un court instant ; le deuxième
  // toucher sur « Valider et suivant » visait le bilan d'avant, il ne valide jamais celui qu'on n'a pas vu.
  const hold = useHold(scrollTopKey);
  useEffect(() => {
    const el = rootRef.current && rootRef.current.querySelector(".ca-ck-scroll");
    if (el) el.scrollTop = 0;
  }, [scrollTopKey]);

  const close = () => { haptic("tap"); nav.go(base, { replace: true }); };

  /**
   * Valide le bilan ; avec `answer`, répond aussi à sa question restée ouverte, dans le même envoi (un seul « Annuler »).
   * @param {Checkin} c @param {CheckinReply|undefined} reply @param {boolean} ai @param {CheckinAnswer} [answer]
   */
  const validate = (c, reply, ai, answer) => {
    const t = Date.now();
    const first = firstNameOf(w, c.clientId);
    const token = store.update(`Bilan ${deNom(first)} validé`, x => validateBilan(x, { checkinId: c.id, reply, ai, answer }, t));
    if (!token) { toast("Ce bilan vient de changer. Réessaie.", { tone: "danger", icon: "triangle-alert" }); return false; }
    haptic("success");
    // La réponse à sa question est partie : son brouillon (partagé avec la file et le fil de la fiche) s'efface.
    if (answer) clearDraft(w, replyKey(c.clientId));
    setDone(d => [...d.filter(x => x.id !== c.id), { id: c.id, clientId: c.clientId, reply: reply ? reply.kind : null, answered: !!answer }]);
    const msg = endDot(answer
      ? (!reply ? `Bilan validé, réponse à sa question envoyée à ${first}` : reply.kind === "vocal" ? `Bilan validé, note vocale et réponse à sa question envoyées à ${first}`
        : `Bilan validé, réponses au bilan et à sa question envoyées à ${first}`)
      : !reply ? `Bilan ${deNom(first)} validé` : reply.kind === "vocal" ? `Bilan validé, note vocale envoyée à ${first}` : `Bilan validé, réponse envoyée à ${first}`);
    toast(msg, {
      icon: "circle-check", tone: "ok",
      undo: () => {
        const ok = store.revert(token);
        if (ok) { setDone(d => d.filter(x => x.id !== c.id)); if (answer) saveDraft(w, replyKey(c.clientId), answer.text); }
        return ok;
      },
    });
    return true;
  };
  /** Range le bilan sans réponse : ni lu, ni validé, aucune minute gagnée. @param {Checkin} c */
  const archive = c => {
    const t = Date.now(), first = firstNameOf(w, c.clientId);
    const token = store.update(`Bilan ${deNom(first)} archivé`, x => archiveCheckins(x, { checkinIds: [c.id] }, t));
    if (!token) { toast("Ce bilan vient de changer. Réessaie.", { tone: "danger", icon: "triangle-alert" }); return; }
    haptic("success");
    setStored(x => x + 1);
    toast(`Bilan ${deNom(first)} archivé sans réponse.`, { icon: "inbox", tone: "ok", undo: () => { const ok = store.revert(token); if (ok) setStored(x => Math.max(0, x - 1)); return ok; } });
  };
  /** @param {string} id */
  const skip = id => { haptic("tap"); setSkipped(s => (s.includes(id) ? s : [...s, id])); };

  const flagOf = (/** @type {string} */ clientId) => {
    const types = cards.filter(c => c.clientId === clientId).map(c => c.type);
    if (types.includes("securite")) return { tone: /** @type {'danger'} */ ("danger"), icon: "shield-alert", label: "Sécurité" };
    if (types.includes("decrochage")) return { tone: /** @type {'warn'} */ ("warn"), icon: "clock", label: "Décrochage" };
    return null;
  };

  const elapsed = (endedAt.current || Date.now()) - startedAt.current;
  const title = chk ? `Bilan ${i} sur ${n}` : finished ? "Bilans terminés" : "Bilans de la semaine";
  const progress = n ? (finished ? 1 : (i - 1) / n) : 0;
  const motion = !reducedMotion();

  let body;
  if (chk && client) {
    body = html`<${CheckinStep} key=${chk.id} w=${w} chk=${chk} client=${client} now=${now} flag=${flagOf(chk.clientId)}
      last=${alive.filter(id => !doneIds.has(id) && !skipped.includes(id)).length === 1} wide=${wide} focus=${done.length + skipped.length > 0}
      onValidate=${(/** @type {CheckinReply|undefined} */ r, /** @type {boolean} */ ai, /** @type {CheckinAnswer|undefined} */ a) => validate(chk, r, ai, a)}
      onArchive=${() => archive(chk)} onSkip=${() => skip(chk.id)} onOpenClient=${() => nav.go(`${base}/eleve/${encodeURIComponent(chk.clientId)}`)} holding=${hold.holding} />`;
  } else if (finished) {
    const each = /** @type {any} */ (SAVED_MINUTES).bilan_prepare;
    const saved = savedMinutes(done.length, each);
    const replies = done.filter(d => d.reply).length;
    body = html`<div class="scroll ca-ck-scroll"><div class="page ca-ck-end">
      <div class=${`card pad-l ca-ck-recap${motion ? " ca-pop" : ""}`}>
        <span class="ca-ck-end-ico" aria-hidden="true"><${Icon} name="circle-check" /></span>
        <h2 class="h1 text-center">${done.length} ${pluralWord(done.length, "bilan validé", "bilans validés")} en ${fmtElapsed(elapsed)}</h2>
        ${saved > 0 && html`<p class="small sub text-center ca-ck-saved">Environ ${fmtDuration(saved)} gagnées. <button type="button" class="ca-link" onClick=${() => setEst(true)}>Comment c'est compté</button></p>`}
        <p class="small sub text-center">${replies === 1 ? "1 réponse envoyée, elle est dans son fil." : replies > 1 ? `${replies} réponses envoyées, chacune dans son fil.` : "Aucune réponse envoyée cette fois."}</p>
        <ul class="ca-ck-people" aria-label="Bilans validés">
          ${done.map(d => { const c = clientOf(w, d.clientId); return html`<li key=${d.id}>
            <${Avatar} person=${c} size="s" />
            <span class="grow wrap-any">${firstNameOf(w, d.clientId)}</span>
            <span class="xs muted">${d.reply === "vocal" ? "note vocale" : d.reply === "texte" ? "réponse écrite" : d.answered ? "" : "sans réponse"}${d.answered ? `${d.reply ? " + " : ""}réponse à sa question` : ""}</span>
          </li>`; })}
        </ul>
        ${stored > 0 && html`<p class="small muted text-center">${plural(stored, "bilan archivé", "bilans archivés")} sans réponse.</p>`}
        ${leftSkipped.length > 0 && html`<div class="ca-ck-left">
          <p class="small">${plural(leftSkipped.length, "bilan passé", "bilans passés")}, toujours à valider.</p>
          <${Button} kind="secondary" icon="rotate-ccw" onClick=${() => setSkipped([])}>Reprendre<//>
        </div>`}
        <${Button} kind="primary" size="l" block icon="arrow-left" onClick=${close}>Retour à la file<//>
      </div>
      <${EstimateSheet} open=${est} onClose=${() => setEst(false)}
        lines=${[{ kind: "bilan_prepare", label: done.length > 1 ? "bilans préparés" : "bilan préparé", count: done.length, minutesEach: each, minutes: done.length * each }]}
        intro="Le temps que tu aurais passé à préparer chaque bilan toi-même : relire ses saisies, faire les calculs, résumer la semaine. C'est une estimation, toujours la même par bilan."
        note=${`Relire et valider chaque bilan te prend environ ${reviewTxt(BILAN_REVIEW_MINUTES)} : c'est ce temps-là que compte ta file « À traiter ». Les minutes gagnées s'ajoutent à « gagnées cette semaine », en haut de ta file.`} />
    </div></div>`;
  } else if (leftSkipped.length > 0) {
    body = html`<div class="scroll ca-ck-scroll"><div class="page"><div class="card pad-l">
      <${Empty} icon="clipboard-list" title=${`${plural(leftSkipped.length, "bilan passé", "bilans passés")}`} text="Tu les as mis de côté. Reprends-les quand tu veux."
        action=${html`<div class="hstack wrap" style="justify-content:center"><${Button} kind="primary" icon="rotate-ccw" onClick=${() => setSkipped([])}>Reprendre<//><${Button} kind="secondary" onClick=${close}>Retour à la file<//></div>`} />
    </div></div></div>`;
  } else {
    const tz = coachTzOf(w);
    // Élèves arrivés seulement : une invitation pas encore ouverte n'a pas de bilan (le même compte qu'Activité).
    const next = nextCheckinDay((w.clients || []).filter(c => c && activeNowOf(w, c)), weekday(dayKey(now, tz)));
    const word = (w.coach && w.coach.word) || "élève";
    const when = next ? (next.inDays === 1 ? "demain" : next.inDays === 7 ? `${next.day} prochain` : next.day) : "";
    body = html`<div class="scroll ca-ck-scroll"><div class="page"><div class="card pad-l">
      <${Empty} icon="circle-check" title="Aucun bilan à valider."
        text=${next ? `Les prochains arrivent ${when}, pour ${plural(next.count, word)}.` : "Les bilans arrivent chaque semaine, prêts à valider."}
        action=${html`<${Button} kind="secondary" icon="arrow-left" onClick=${close}>Retour à la file<//>`} />
    </div></div></div>`;
  }

  return html`<div class="ca-scope ca-ck" ref=${rootRef}>
    <header class="ca-ck-top">
      <div class="ca-ck-bar">
        <${IconButton} icon="x" label="Fermer les bilans" onClick=${close} />
        <div class="ca-ck-title" role="heading" aria-level="1">${title}</div>
        ${(chk || finished) ? html`<${Chrono} since=${startedAt.current} until=${endedAt.current} />` : html`<span class="ca-chrono-ph"></span>`}
      </div>
      ${n > 0 && html`<${ProgressBar} value=${progress} label=${title} height=${4} />`}
    </header>
    <div class=${`ca-ck-body${motion ? " ca-motion" : ""}${hold.held ? " held" : ""}`} key=${scrollTopKey} onClickCapture=${hold.swallow}>${body}</div>
  </div>`;
}
