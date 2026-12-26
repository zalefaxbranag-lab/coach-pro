// @ts-check
/* « Moi » : quelques lignes, une par question, chacune ouvre sa page (mon suivi, ce que le coach voit, ma santé, mon cycle,
   mes données, affichage, aide). Les pages d'ici : `moi/suivi`, `moi/donnees`, `moi/affichage`, `moi/aide`.
   Élève suivi : arrêter son suivi (K2 : l'historique part dans un espace solo), effacer ses données de ce téléphone.
   Vrai suivi (relié à son coach) : son compte (shared/account-page.js) porte la connexion, les notifications, les appareils et
   l'effacement ; ici, une ligne y mène.
   En solo (pas de coach) : changer de programme, sauvegarder, restaurer, effacer, couleur de l'app. */
import { html, useEffect, useState } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { store, useWorld, useNow, logError } from "../../lib/store.js";
import * as E from "../../engine/index.js";
import { Avatar, Badge, Button, Empty, List, Notice, PageHead, Row, Segmented, TopBar } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { Sheet } from "../../ui/sheet.js";
import { appToast, useConfirm, useToast } from "../../ui/screen.js";
import { applyAccent, setThemePref, themePref, setTextSizePref, textSizePref } from "../../ui/theme.js";
import { haptic } from "../../lib/haptics.js";
import { coachOnDevice, ownFollowUp, realHints, saveSoloAccent, saveSoloFrom, soloAccent, soloSpace, wipeSolo } from "../shared/spaces.js";
import { coachLater, coachUnreached, helperOf } from "./coach-reach.js";
import { accountMail, unsent, useSync } from "../../sync/state.js";
import { APP_NAME, ACCENTS, DEFAULT_ACCENT } from "../../config.js";
import { fmtLong } from "../../lib/dates.js";
import { plural } from "../../lib/format.js";
import { GOALS, LEVELS, programSummary } from "../../domain/program.js";
import { pregnancyFit } from "../../domain/pregnancy.js";
import { seenLine } from "./privacy-scopes.js";
import { useRestore } from "../shared/backup-ui.js";
import { VersionLine } from "../shared/version-line.js";
import { SavedSheet } from "../shared/transfer-ui.js";
import { lastBackup, mediaText, noteBackup } from "../shared/backup-file.js";
import { WipeSheet, backupLine, ownCounts, useDataFiles } from "./settings-files.js";
import { InstallSheet, installWhy, useInstallWay } from "./install-help.js";
import { useShowPart } from "./show-part.js";
import { WordsSheet } from "./session-sheets.js";
import { SoloProfileSheet } from "./solo-profile.js";
import { MyHabits, canPickHabits, habitsSummary } from "./my-habits.js";
import { HideWeightRow } from "./weight-hide.js";
import { LastWords, lastWords, wordsFrom } from "./thread-list.js";
import { beforeSub, beforeText, LEVEL_NAME, LEVEL_TEXT, monthText, NB, textSizeNote, wipeNothingElsewhere } from "./settings-words.js";

/** Un essai né de la démo laisse la place : il n'y a rien de vrai à y perdre, et on le dit quand même. */
const TRIAL_LEAVES = "L'espace solo d'essai de ce téléphone, aux séances fictives, laisse la place à celui-ci.";
/** Effacement refusé par le stockage : rien n'est parti, et on le dit. */
export const WIPE_FAILED = "L'effacement n'a pas pu se faire : tes données sont toujours sur ce téléphone. Réessaie dans un instant.";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Program} Program */
/** @typedef {import("../../engine/program-back.js").ProgramBefore} ProgramBefore */
/** @typedef {import("../../ui/theme.js").ThemePref} ThemePref */
/** @typedef {import("../../ui/theme.js").TextSizePref} TextSizePref */

/** @type {{ value: ThemePref, label: string, icon: string }[]} */
const THEMES = [
  { value: "auto", label: "Auto", icon: "smartphone" },
  { value: "clair", label: "Clair", icon: "sun" },
  { value: "sombre", label: "Sombre", icon: "moon" },
];
/** Taille du texte (ED-13) : un « A » de plus en plus grand montre l'effet avant de toucher. @type {{ value: TextSizePref, label: string, px: number }[]} */
const TEXT_SIZES = [
  { value: "normale", label: "Normale", px: 15 },
  { value: "grande", label: "Grande", px: 18 },
  { value: "tres-grande", label: "Très grande", px: 22 },
];
/** Largeur de la fenêtre (px CSS), 0 si inconnue. */
const viewWidth = () => (typeof innerWidth === "number" ? innerWidth : 0);

/** Les pages de Moi, et leur titre. @type {Record<string, string>} */
const PARTS = { suivi: "Mon suivi", donnees: "Mes données", affichage: "Affichage", aide: "Aide" };
/** L'assistant mène ici (`?voir=…`) : à la page qui répond. @type {Record<string, string>} */
const SHOWS = { suivi: "suivi", donnees: "donnees", affichage: "affichage", cacher: "affichage", installer: "aide" };

/** @param {{ base: string, mode?: 'demo'|'suivi'|'solo', part?: string }} props `part` : la page ouverte (« donnees »…), vide pour la liste */
export function StudentSettings({ base, mode, part = "" }) {
  const w = useWorld();
  const nav = useNav();
  const toast = useToast();
  const confirm = useConfirm();
  const now = useNow(60000);
  const [theme, setTheme] = useState(themePref());
  const [textSize, setTextSize] = useState(textSizePref());
  /** Une page, ou une feuille déjà ouverte (`?voir=profil`). */
  const voir = nav.params.voir, page = useShowPart(voir === "cacher" ? voir : undefined);
  const [installOpen, setInstallOpen] = useState(voir === "installer" && nav.root === "/");
  const [wordsOpen, setWordsOpen] = useState(false);
  const installWay = useInstallWay();
  const [accent, setAccent] = useState(() => soloAccent() || DEFAULT_ACCENT);
  const [programsOpen, setProgramsOpen] = useState(voir === "programme");
  const [profileOpen, setProfileOpen] = useState(voir === "profil"); // sans coach : prénom, niveau, objectif, repas (VE-15)
  const [habitsOpen, setHabitsOpen] = useState(() => !!nav.params.habitudes); // la dictée y mène (« 5 000 pas » sans habitude pour les compter)
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const files = useDataFiles();
  const [wiping, setWiping] = useState(false);
  const [saved, setSaved] = useState(false);
  const restoring = useRestore();
  if (!w) return null; // espace solo en cours d'effacement : l'écran s'en va
  const me = w.clients.find(c => c.id === w.me.clientId) || null;
  if (!me) {
    return html`<div class="scroll"><div class="page"><${PageHead} title="Moi" />
      <${Empty} icon="user" title="Aucun profil" text="Choisis un élève dans le menu de la démo." /></div></div>`;
  }
  const coach = w.coach;
  const solo = mode === "solo" || !coach, real = mode === "suivi";
  const tz = E.tzOf(me);
  const today = E.todayOf(me, now);
  const program = w.programs.find(p => p.id === me.programId) || null;
  const consent = me.consent || /** @type {any} */ ({});
  const cycleOn = !!(me.cycle && me.cycle.enabled);
  const showCycle = cycleOn || me.sex !== "M";
  const health = me.health || { answers: {}, date: "", flagged: false, zones: [] };
  const zones = Array.isArray(health.zones) ? health.zones.length : 0;
  const month = monthText(me.since, today);
  const name = coach ? coach.firstName : "ton coach";
  // Sans coach, après un vrai suivi : ses messages se relisent, dans l'espace de ce suivi (toujours relié : une relance y arrive aussi).
  const was = solo && w.real ? realHints().suivi?.coach || "" : "";
  // Mode présentation : l'espace coach partage ce monde ; on ne change pas d'espace et on n'efface rien ici.
  const presenting = nav.root !== "/";
  // Démo sur l'appareil du coach : effacer remet toute la démo à zéro, espace du coach compris (dit avant, jamais caché).
  const sharedDevice = !solo && !real && coachOnDevice(w);
  // Téléphone d'un élève invité : le coach n'a rien reçu d'ici (EN-12).
  const unreached = !solo && coachUnreached(w);
  // Sa sauvegarde à lui contient tout ce qui est sur ce téléphone ; celle du mode solo n'a pas ce suivi.
  const kept = lastBackup(), keptFull = kept && kept.full ? kept : null;

  // Ce qui est à l'élève sur ce téléphone, et ses photos et vocaux.
  const own = ownCounts(w, me.id), media = own.photos + own.vocaux > 0;
  // Document lisible (EQ-29) ; le fichier technique (JSON) est à part, pour une autre application.
  const exportData = () => files.save(w, me, "document");
  const wipe = async () => {
    haptic("warn");
    // Monde, fichiers (vocaux, photos) et couleur ; puis retour à l'accueil, avec la couleur d'origine. En échec, rien
    // n'est effacé (store.wipe) : on le dit et on reste ici, plutôt que de faire croire que tout est parti. La feuille
    // reste ouverte jusqu'au départ : cet écran ne doit pas se redessiner pendant que son monde s'efface.
    try { await wipeSolo(); } catch (e) { logError("effacer-solo", e); setWiping(false); toast(WIPE_FAILED, { tone: "danger", duration: 9000 }); return; }
    noteBackup(null);
    applyAccent(DEFAULT_ACCENT);
    nav.go("/", { replace: true });
  };
  /**
   * Élève suivi : efface tout ce qui est sur ce téléphone. Dans la démo, les deux espaces sont sur le même appareil : tout
   * est effacé, des deux côtés, et c'est dit. Téléphone d'un élève invité : le coach n'a rien reçu d'ici, rien n'existe
   * ailleurs, et c'est dit (EN-12) ; « {coach} garde son dossier » seulement quand il en a vraiment un.
   */
  const wipeCoached = async () => {
    const ok = await confirm(sharedDevice ? {
      title: "Effacer la démo de cet appareil ?",
      text: `Ici, ton espace et celui ${E.deNom(name)} sont sur le même appareil : tout est effacé, des deux côtés. La démo repart de zéro à la prochaine ouverture. Sur ton propre téléphone, ${name} garderait son dossier de ton suivi.`,
      confirmLabel: "Tout effacer", danger: true,
    } : {
      title: "Effacer tes données de ce téléphone ?",
      text: unreached
        ? `Ton programme, tes séances, tes notes${media ? `, tes messages, ${mediaText(own)}` : " et tes messages"} seront supprimés de ce téléphone. ${wipeNothingElsewhere(name)}`
        : `Ton programme, tes séances, tes notes${media ? `, tes messages, ${mediaText(own)}` : " et tes messages"} seront supprimés de ce téléphone. ${name} garde son dossier de ton suivi : tu peux lui demander de l'effacer. Exporte tes données avant si tu veux les garder. C'est définitif.`,
      confirmLabel: "Tout effacer", danger: true,
    });
    if (!ok) return;
    haptic("warn");
    try { await store.wipe(store.ns); } catch (e) { logError("effacer-eleve", e); toast(WIPE_FAILED, { tone: "danger", duration: 9000 }); return; }
    applyAccent(DEFAULT_ACCENT);
    nav.go("/", { replace: true });
  };
  /** K2 : espace solo rangé d'abord (rien ne change s'il échoue), puis suivi arrêté, puis bascule vers le solo. */
  const leave = async () => {
    if (leaving) return;
    if (E.sessionInProgress(w, me.id, Date.now())) { toast("Termine d'abord ta séance en cours.", { tone: "danger" }); return; }
    setLeaving(true);
    const r = await continueSolo(me.id, name, true);
    setLeaving(false);
    if (r === "solo" || r === "leave") {
      toast(r === "solo" ? "Ton espace solo n'a pas pu être préparé. Rien n'a changé." : "Ton suivi n'a pas pu être arrêté. Réessaie.", { tone: "danger" });
      return;
    }
    setLeaveOpen(false);
    haptic("success");
    // Vrai suivi : l'écran « Ton suivi est terminé » reste là, le temps que le coach l'apprenne ; l'espace solo est à un toucher.
    if (real) { nav.go(base, { replace: true }); return; }
    // Élève de la démo, et un vrai espace solo sur ce téléphone (E5-04) : on reste dans la démo, sur « Ton suivi est terminé ».
    if (r === "garde") toast(`Suivi arrêté, dans la démo : ${name} le voit dans son espace. Ton vrai espace solo n'a pas changé.`, { tone: "ok" });
    else if (presenting) toast(`Suivi arrêté : ${name} le voit dans son espace. Ton espace solo est prêt.`, { tone: "ok" });
    else {
      nav.go("/solo", { replace: true });
      // Touché par erreur : le chemin du retour est là, tout de suite (ELV-11), puis sur « Ton suivi est terminé ».
      const here = ownFollowUp(w) ? "Ici, c'est ton espace solo." : "Ici, c'est la suite de la démo, sans coach.";
      setTimeout(() => appToast(`Suivi avec ${name} arrêté. ${here}`, { duration: 12000, action: { label: "C'était une erreur", onClick: () => { location.hash = "#/eleve"; } } }), 900);
    }
  };
  /** @param {ThemePref} v */
  const pickTheme = v => { setThemePref(v); setTheme(v); };
  /** @param {TextSizePref} v */
  const pickTextSize = v => { haptic("tick"); setTextSizePref(v); setTextSize(v); };
  // Écran étroit : l'agrandissement est réduit pour que tout reste affiché ; on dit ce qui se passe vraiment (P2-6).
  const textNote = textSizeNote(textSize, viewWidth());
  /** @param {string} c */
  const pickAccent = c => { haptic("tick"); saveSoloAccent(c); applyAccent(c); setAccent(c); };
  const openLegal = () => {
    const to = `/mentions?${solo ? "seul=1" : `coach=${encodeURIComponent(name)}`}`;
    if (nav.root === "/") nav.go(to);
    else window.open(`#${to}`, "_blank", "noopener"); // mode présentation : l'app garde son cadre
  };
  // Sans coach : les programmes quittés depuis peu, à reprendre là où ils en étaient (VC-07, comme sur la fiche du coach).
  const before = solo ? E.programsBefore(w, me.id, now) : [];
  /** @param {Program} t */
  const changeProgram = async t => {
    setProgramsOpen(false);
    if (program && (program.templateId === t.id || program.id === t.id)) { toast("C'est déjà ton programme."); return; }
    if (E.sessionInProgress(w, me.id, Date.now())) { toast("Termine d'abord ta séance en cours.", { tone: "danger" }); return; }
    const sim = Date.now(), after = E.assignProgram(w, { templateId: t.id, clientIds: [me.id] }, sim);
    // Un programme quitté depuis peu, choisi de nouveau dans la liste : ici il repart de zéro, le reprendre est à côté.
    const was = before.find(x => !x.over && w.programs.some(p => p.id === x.programId && p.templateId === t.id));
    const ok = await confirm({
      title: `Passer à « ${t.name} » ?`,
      text: ["Ton programme actuel s'arrête ; le nouveau commence à ta prochaine séance. Tout ton historique est gardé.",
        was ? `Tu avais déjà commencé « ${was.name} »${NB}: ici, il repart du début. Pour le reprendre là où tu en étais, touche plutôt « Revenir à… », en haut de la liste.`
          : program && E.canComeBack(after, me.id, program.id, sim) && `Tu pourras revenir à l'ancien pendant ${E.RETURN_DAYS / 7} semaines, dans Moi, « Mon programme ».`].filter(Boolean).join(" "),
      confirmLabel: "Changer de programme",
    });
    if (!ok) return;
    const t0 = Date.now();
    const token = store.update("Changer de programme", x => E.assignProgram(x, { templateId: t.id, clientIds: [me.id] }, t0));
    if (token) toast(`Nouveau programme${NB}: ${t.name}.`, { tone: "ok", undo: () => store.revert(token) });
  };
  /** @param {ProgramBefore} x */
  const goBack = async x => {
    if (E.sessionInProgress(w, me.id, Date.now())) { toast("Termine d'abord ta séance en cours.", { tone: "danger" }); return; }
    if (!await confirm({ title: `Revenir à « ${x.name} » ?`, text: beforeText(x), confirmLabel: "Y revenir", cancelLabel: "Garder l'actuel" })) return;
    const t0 = Date.now(), token = store.update(`Retour au programme${NB}: ${x.name}`, v => E.backToProgram(v, { clientId: me.id, programId: x.programId }, t0));
    if (!token) { toast("Rien n'a changé : réessaie dans un instant.", { tone: "info" }); return; }
    haptic("success");
    toast(`« ${x.name} » est de retour${x.over || !x.week ? "" : `, semaine ${x.week} sur ${x.weeks}`}.`, { tone: "ok", undo: () => store.revert(token) });
  };

  const cycleSub = !cycleOn ? "Tes séances peuvent s'y adapter" : solo ? "Tes séances s'y adaptent" : consent.cycle === "phase" ? `${name} voit le jour` : consent.cycle === "ressenti" ? `${name} voit le jour et ton ressenti` : "Privé";
  const healthSub = !health.date ? "Questionnaire à remplir" : zones ? plural(zones, "zone à ménager", "zones à ménager") : health.flagged ? "Tes réponses au questionnaire" : "Aucune zone à ménager";
  const goalLabel = me.goal && me.goal.label ? me.goal.label : (GOALS.find(g => g.id === me.goal?.type)?.label || "");
  // Ses habitudes à cocher, quand personne d'autre ne peut les choisir (my-habits.js).
  const habitsRow = canPickHabits(w) ? html`<${Row} icon="circle-check" tone="leaf" title="Mes habitudes" sub=${habitsSummary(me)} onClick=${() => { haptic("tap"); setHabitsOpen(true); }} />` : null;

  const at = PARTS[part] ? part : SHOWS[voir || ""] || "", here = at === "suivi" && solo ? "" : at;
  /** Feuille fermée : l'adresse ne la rouvrira pas. @param {(open: boolean) => void} set */
  const shut = set => () => { set(false); if (voir) nav.go(`${base}/moi${here ? `/${here}` : ""}`, { replace: true }); };
  /** @param {string} id */
  const open = id => nav.go(`${base}/moi/${id}`);
  const since = month ? (coach ? `Avec ${coach.firstName} depuis ${month}` : `Sur ${APP_NAME} depuis ${month}`) : goalLabel;

  const list = () => html`<${TopBar} title="Moi" fallback=${base} /><div class="page wrap-rows">
    <${List} class="sc-me">
      <${Row} avatar=${html`<${Avatar} person=${me} size="l" />`} title=${`${me.firstName}${me.lastName ? ` ${me.lastName}` : ""}`} sub=${since}
        label=${solo ? `Mon profil : ${me.firstName}` : `Mon suivi : ${me.firstName}`} onClick=${() => { if (solo) setProfileOpen(true); else open("suivi"); }} />
    <//>

    <section class="section">
      <${List}>
        ${!solo && html`<${Row} icon="eye" tone="sky" title=${`Ce ${E.queNom(name)} voit`} sub=${seenLine(consent, cycleOn, E.habitsOf(me).length > 0)} onClick=${() => nav.go(`${base}/confidentialite`)} />`}
        ${solo && html`<${Row} icon="clipboard-list" title="Mon programme" sub=${program ? program.name : "À choisir"} onClick=${() => setProgramsOpen(true)} />`}
        ${solo && habitsRow}
        <${Row} icon="heart" title="Ma santé" sub=${healthSub} onClick=${() => nav.go(`${base}/sante`)} />
        <${Row} icon="utensils" title="Ma nutrition" sub=${E.nutritionModeOf(me) === "aucune" ? "Coupée : touche pour la rallumer" : "Repère, ce que je mange, sans chiffres"} onClick=${() => nav.go(`${base}/nutrition${E.nutritionModeOf(me) === "aucune" ? "" : "/reglages"}`)} />
        ${showCycle && html`<${Row} icon="droplet" tone="rose" title="Mon cycle" sub=${cycleSub} onClick=${() => nav.go(`${base}/cycle`)} />`}
      <//>
    </section>

    <section class="section">
      <${List}>
        ${was && html`<${Row} icon="message-circle" tone="neutral" title=${`Mes messages avec ${was}`} sub="À relire quand tu veux." onClick=${() => nav.go("/suivi/fil")} />`}
        ${real && html`<${Row} icon="lock" tone=${accountMail() ? "neutral" : "warn"} title="Mon compte" sub=${accountMail() ? "Connexion, notifications, appareils" : "Un mot de passe, si tu veux"} onClick=${() => nav.go(`${base}/compte`)} />`}
        <${Row} icon="smartphone" tone="neutral" title="Mes données" sub="Les garder, les effacer" onClick=${() => open("donnees")} />
        <${Row} icon="sun" tone="neutral" title="Affichage" sub="Clair, sombre, taille du texte" onClick=${() => open("affichage")} />
        <${Row} icon="circle-help" tone="neutral" title="Aide" sub="Les mots du sport, installer l'app" onClick=${() => open("aide")} />
      <//>
    </section>
  </div>`;

  // Élève suivi : qui le suit, ce que son niveau montre, ses habitudes, arrêter.
  const suivi = () => html`<div class="page wrap-rows" data-part="suivi">
    <div class="sc-who">
      <${Avatar} person=${me} size="xl" />
      <div class="h2 sc-who-name">${me.firstName}${me.lastName ? ` ${me.lastName}` : ""}</div>
      ${month && html`<div class="sub">${since}</div>`}
      ${coach && coach.proCard && html`<div class="sc-pro small"><${Icon} name="badge-check" />Carte professionnelle renseignée</div>`}
    </div>
    <section class="section">
      <div class="list">
        ${goalLabel && html`<${Row} icon="target" title="Mon objectif" sub=${goalLabel} />`}
        <${Row} icon="layers" title=${`Suivi ${LEVEL_NAME[me.level] || "Essentiel"}, choisi par ${name}`}><span class="subline">${LEVEL_TEXT[me.level] || LEVEL_TEXT.essentiel}</span><//>
        ${habitsRow}
      </div>
    </section>
    <section class="section">
      <${List}>
        <${Row} icon="log-out" tone="warn" title=${`Arrêter mon suivi avec ${name}`} sub="Tu gardes ton historique." onClick=${() => setLeaveOpen(true)} />
      <//>
    </section>
  </div>`;

  const canSave = solo || (unreached && !presenting);
  // Sans mot de passe, rien ne revient sur un nouveau téléphone : ne jamais le promettre, dire comment (EL1-15).
  const unlocked = real && !accountMail();
  const donnees = () => html`<div class="page wrap-rows" data-part="donnees">
    <section class="section">
      <${List}>
        ${unlocked && html`<${Row} icon="lock" tone="warn" title="Choisir un mot de passe" sub="Il te rendra tout sur un nouveau téléphone." onClick=${() => nav.go(`${base}/compte`)} />`}
        <${Row} icon="download" title="Exporter mes données" sub=${`Un document à lire ou imprimer${own.photos ? ", photos comprises" : ""}.`} onClick=${exportData} />
        ${own.photos > 0 && html`<${Row} icon="image" title="Enregistrer mes photos" sub=${`${own.photos > 1 ? `Tes ${own.photos} photos` : "Ta photo"}, hors de l'app.`} onClick=${() => files.save(w, me, "photos")} />`}
        ${canSave && (solo
          ? html`<${Row} icon="file-up" title="Créer une sauvegarde" sub=${kept ? backupLine(kept, own, today, tz).text : "Pour tout retrouver sur un autre téléphone."} onClick=${() => files.save(w, me, "sauvegarde")} />
            <${Row} icon="upload" title="Restaurer une sauvegarde" sub="Elle remplace les données de ce téléphone." onClick=${restoring.pick} />`
          : html`<${Row} icon="file-up" title="Créer une sauvegarde" sub=${keptFull ? backupLine(keptFull, own, today, tz).text : "Pour tout retrouver sur un autre téléphone."} onClick=${() => files.save(w, me, "complet")} />
            <${Row} icon="upload" title="Restaurer une sauvegarde" sub=${`Elle remplace ton suivi ici${NB}; tu confirmes avant.`} onClick=${() => { haptic("tap"); setSaved(true); }} />`)}
        <${Row} icon="share-2" title="Exporter vers une autre app" sub="Si tu changes d'app un jour." onClick=${() => files.save(w, me, "technique")} />
      <//>
      ${solo && restoring.view}
      ${unreached && !presenting && html`<${SavedSheet} open=${saved} onClose=${() => setSaved(false)} />`}
      <p class="sc-hint">${solo
        ? `Tout reste sur ce téléphone${NB}: seule une sauvegarde te suit sur un nouveau.`
        : unreached ? `Tout reste sur ce téléphone${NB}: en démo, ${name} n'en reçoit rien. Seule une sauvegarde te suit sur un nouveau.`
        : unlocked ? "Tout est aussi gardé en ligne, chiffré."
        : real ? `Tout est aussi gardé en ligne, chiffré. Nouveau téléphone${NB}? « Mon compte » te rend tout.`
        : `Tes données servent uniquement à ton suivi avec ${name}.`}</p>
    </section>
    ${(solo || !presenting) && html`<section class="section">
      <${List}>
        ${solo ? html`<${Row} icon="trash-2" tone="danger" title="Effacer mes données" sub="Tout ce qui est sur ce téléphone, pour de bon." onClick=${() => { haptic("tap"); setWiping(true); }} />`
          : real ? html`<${Row} icon="trash-2" tone="danger" title="Effacer mes données" sub=${`Ici, en ligne et chez ${name}${NB}: dans « Mon compte ».`} onClick=${() => nav.go(`${base}/compte`)} />`
          : html`<${Row} icon="trash-2" tone="danger" title="Effacer mes données"
              sub=${sharedDevice ? `Démo : tout repart de zéro, l'espace ${E.deNom(name)} compris.` : unreached ? `Tout ce qui est sur ce téléphone, pour de bon${NB}: ${name} n'en a rien reçu.` : `Tout ce qui est sur ce téléphone. ${name} garde son dossier.`}
              onClick=${wipeCoached} />`}
      <//>
    </section>`}
  </div>`;

  const affichage = () => html`<div class="page" data-part="affichage">
    <section class="section">
      <div class="card pad stack" style="--gap:22px">
        <div class="sc-set sc-set-col sc-set-tiles">
          <span class="sc-set-l" id="sc-theme">Thème</span>
          <${Segmented} value=${theme} options=${THEMES} onChange=${pickTheme} label="Thème" />
        </div>
        ${!presenting && html`<div class="sc-set sc-set-col">
          <span class="sc-set-l" id="sc-textsize">Taille du texte</span>
          <div class="textsize" role="radiogroup" aria-labelledby="sc-textsize">
            ${TEXT_SIZES.map(o => html`<button type="button" key=${o.value} class="textsize-opt" role="radio" aria-checked=${String(textSize === o.value)}
                onClick=${() => pickTextSize(o.value)}>
              <span class="textsize-a" aria-hidden="true" style=${`font-size:${o.px}px`}>A</span><span class="textsize-l">${o.label}</span>
            </button>`)}
          </div>
          ${textNote && html`<p class="sc-hint sc-textsize-hint">${textNote}</p>`}
        </div>`}
        <${HideWeightRow} me=${me} w=${w} today=${today} />
        ${solo && html`<div class="sc-set">
          <span class="sc-set-l">Couleur</span>
          <div class="sc-swatches compact" role="radiogroup" aria-label="Couleur de l'app">
            ${ACCENTS.map(a => html`<button type="button" key=${a.color} class="sc-swatch" role="radio" aria-checked=${String(accent === a.color)}
                aria-label=${a.name} title=${a.name} style=${`--sw:${a.color}`} onClick=${() => pickAccent(a.color)}>
              <span class="sc-swatch-dot" aria-hidden="true"><${Icon} name="check" stroke=${3} /></span>
            </button>`)}
          </div>
        </div>`}
      </div>
    </section>
  </div>`;

  const aide = () => html`<div class="page wrap-rows">
    <section class="section">
      <${List}>
        ${coach && E.rulesOf(w).assistant === "saisies" ? html`<${Row} icon="message-circle" title="Poser une question" sub=${`À ${name}`} onClick=${() => nav.go(`${base}/fil`)} />`
          : html`<${Row} icon="sparkles" title="Poser une question" sub=${coach ? `À l'assistant ${helperOf(w, name)}` : "À ton assistant"} onClick=${() => nav.go(`${base}/assistant`)} />`}
        <${Row} icon="circle-help" title="Les mots du sport" sub="Série, répétition, repos, gainage…" onClick=${() => setWordsOpen(true)} />
        ${!presenting && installWay !== "deja" && html`<${Row} icon="smartphone" title=${`Mettre ${APP_NAME} sur ton écran d'accueil`} sub=${installWhy(w.ns || "", solo || !coach ? null : name)} onClick=${() => setInstallOpen(true)} />`}
        <${Row} icon="file-text" tone="neutral" title="Confidentialité" sub="Qui voit quoi, où vont tes données." onClick=${openLegal} />
      <//>
      <${VersionLine} class="sc-version" note=${mode === "demo" ? " · démo, personnes fictives" : ""} />
    </section>
  </div>`;
  /** @type {Record<string, () => any>} */
  const pages = { suivi, donnees, affichage, aide };

  return html`<div class="scroll" ref=${page}>
    ${here && html`<${TopBar} title=${PARTS[here]} fallback=${`${base}/moi`} />`}
    ${here ? pages[here]() : list()}

    <${InstallSheet} open=${installOpen} onClose=${shut(setInstallOpen)} coach=${solo || !coach ? null : coach.firstName} />
    ${wordsOpen && html`<${WordsSheet} onClose=${() => setWordsOpen(false)} w=${w} base=${base} />`}
    ${solo && profileOpen && html`<${SoloProfileSheet} w=${w} me=${me} onClose=${shut(setProfileOpen)} />`}
    ${habitsOpen && canPickHabits(w) && html`<${MyHabits} me=${me} onClose=${() => { setHabitsOpen(false); if (nav.params.habitudes) nav.go(`${base}/moi`, { replace: true }); }} />`}
    ${solo && html`<${ProgramSheet} open=${programsOpen} onClose=${shut(setProgramsOpen)} w=${w} me=${me} current=${program} onPick=${changeProgram}
      before=${before} onBack=${(/** @type {ProgramBefore} */ x) => { setProgramsOpen(false); goBack(x); }} />`}
    ${!solo && html`<${LeaveSheet} open=${leaveOpen} onClose=${() => setLeaveOpen(false)} name=${name} program=${program}
      busy=${leaving} onExport=${exportData} onLeave=${leave} unreached=${coachUnreached(w)} own=${ownFollowUp(w)} real=${real} />`}
    ${wiping && html`<${WipeSheet} w=${w} me=${me} now=${now} onClose=${() => setWiping(false)} onWipe=${wipe}
      onBackup=${() => { setWiping(false); files.save(w, me, "sauvegarde"); }} onPhotos=${() => { setWiping(false); files.save(w, me, "photos"); }} />`}
    ${files.view}
  </div>`;
}

/**
 * Continuer sans coach (K2) : range l'espace solo tiré du suivi (`E.soloWorldFrom`), puis, si `leave`, arrête le
 * suivi dans le monde du coach (`E.leaveCoach`). « solo » : espace solo impossible à préparer, rien n'a changé ;
 * « leave » : espace solo prêt, mais suivi pas arrêté ; « garde » : arrêté, sans toucher au vrai espace solo de ce téléphone
 * (`saveSoloFrom`, élève de la démo).
 * @param {string} clientId @param {string} name prénom du coach @param {boolean} leave
 * @returns {Promise<'ok'|'solo'|'leave'|'garde'>}
 */
async function continueSolo(clientId, name, leave) {
  const t = Date.now(), from = store.ns;
  const solo = E.soloWorldFrom(store.get(), clientId, t);
  /** @type {Awaited<ReturnType<typeof saveSoloFrom>>} */
  let saved = "";
  try { if (solo) saved = await saveSoloFrom(solo, from, t); } catch (e) { logError("suivi-solo", e); }
  if (!saved) return "solo";
  if (leave) {
    const token = store.update(`Suivi avec ${name} arrêté`, x => E.leaveCoach(x, { clientId }, t), { undoable: false });
    if (!token) return "leave";
    await store.flush();
  }
  return saved === "garde" ? "garde" : "ok";
}

/**
 * L'espace solo de ce téléphone : « lecture » le temps de lire, « error » si le stockage n'a pas répondu (on ne sait pas s'il y en a
 * un : rien n'est arrêté ni créé avant d'avoir pu vérifier), null s'il n'y en a pas.
 * @param {boolean} [on] @returns {{ space: import("../shared/spaces.js").SoloKept|null|'lecture'|'error', again: () => void, set: (s: import("../shared/spaces.js").SoloKept|null) => void }}
 */
function useSoloSpace(on = true) {
  const [space, set] = useState(/** @type {import("../shared/spaces.js").SoloKept|null|'lecture'|'error'} */ ("lecture"));
  const [check, setCheck] = useState(0);
  useEffect(() => {
    if (!on) return undefined;
    let alive = true;
    set("lecture");
    soloSpace().then(v => { if (alive) set(v); }, e => { logError("suivi-solo-lecture", e); if (alive) set("error"); });
    return () => { alive = false; };
  }, [on, check]);
  return { space, again: () => setCheck(c => c + 1), set };
}

/** « Les 12 séances déjà dans ton espace solo », pour ce qui reste. @param {number} n */
const soloHeld = n => (n > 1 ? `Les ${n} séances déjà dans ton espace solo` : n === 1 ? "La séance déjà dans ton espace solo" : "Ce qui est déjà dans ton espace solo");

/**
 * Confirmation d'arrêt du suivi : ce que tu gardes, ce que le coach garde, export proposé d'abord. Un espace solo déjà là n'est jamais
 * effacé (E5-04) : ses séances et le suivi sont réunis, et c'est la première ligne ; dans la démo (`own` faux), il ne bouge pas.
 * `unreached` : rien ne part de ce téléphone vers le coach : la feuille ne dit pas qu'il garde quelque chose (ELV-11).
 * `real` : un vrai suivi ; effacer aussi chez le coach se fait dans « Mon compte ».
 * @param {{ open: boolean, onClose: () => void, name: string, program: Program|null, busy: boolean, onExport: () => void, onLeave: () => void, unreached?: boolean, own?: boolean, real?: boolean }} p
 */
function LeaveSheet({ open, onClose, name, program, busy, onExport, onLeave, unreached = false, own = false, real: linked = false }) {
  const { space, again } = useSoloSpace(open);
  const known = space !== "lecture" && space !== "error", real = known && !!space && !space.trial ? space : null;
  const apart = own ? null : real; // élève de la démo, et un vrai espace solo sur ce téléphone
  return html`<${Sheet} open=${open} onClose=${onClose} title=${`Arrêter ton suivi avec ${name}${NB}?`}
    footer=${html`<${Button} kind="ghost" onClick=${onClose}>Annuler<//><${Button} kind="danger" loading=${busy} disabled=${!known} onClick=${onLeave}>Arrêter mon suivi<//>`}>
    ${apart ? html`<div class="sc-ahead"><${Notice} tone="info" icon="lock" title="Tu es dans la démo">${`${name} verra l'arrêt dans son espace. Ton vrai espace solo${apart.sessions ? ` (${plural(apart.sessions, "séance")})` : ""} ne change pas${NB}: rien d'ici n'y est ajouté.`}<//></div>`
    : html`<p class="sub sc-sheet-lead">${`Tu continues sur ${APP_NAME}, sans coach${program ? `, avec ton programme « ${program.name} »` : ""}.`}</p>
    <div class="sc-keep">
      <div class="sc-keep-h ok"><${Icon} name="circle-check" />Tu gardes</div>
      <ul class="sc-bullets">
        ${real && own && html`<li><${Icon} name="dumbbell" /><span>${soloHeld(real.sessions)}${NB}: rien n'est effacé, tout est réuni.</span></li>`}
        <li><${Icon} name="clipboard-list" /><span>Ton programme actuel.</span></li>
        <li><${Icon} name="calendar" /><span>Tout ton historique${NB}: séances, séries, forme, pesées, repas et cycle.</span></li>
        <li><${Icon} name="heart" /><span>Tes réponses santé et tes questions à l'assistant.</span></li>
        <li><${Icon} name="message-circle" /><span>${`Tes messages avec ${name}, à relire quand tu veux.`}</span></li>
      </ul>
    </div>`}
    <div class="sc-keep">
      ${unreached ? html`<div class="sc-keep-h"><${Icon} name="smartphone" />${name} n'a rien reçu</div>
      <ul class="sc-bullets">
        <li><${Icon} name="eye-off" /><span>En démo, rien de ce que tu notes ne part de ce téléphone${NB}: il n'y a rien à effacer ailleurs.</span></li>
        <li><${Icon} name="message-circle" /><span>Préviens ${name} toi-même que tu arrêtes.</span></li>
      </ul>` : html`<div class="sc-keep-h"><${Icon} name="user" />${name} garde</div>
      <ul class="sc-bullets">
        <li><${Icon} name="message-circle" /><span>Les messages échangés, tes bilans et ce que tu as partagé jusqu'ici.</span></li>
        <li><${Icon} name="eye-off" /><span>${`Plus rien de nouveau ne lui parvient. ${linked ? "Pour tout effacer là-bas aussi, c'est dans « Mon compte »." : "Tu peux lui demander d'effacer ton dossier."}`}</span></li>
      </ul>`}
    </div>
    ${!apart && html`<${Button} kind="secondary" icon="download" block onClick=${onExport}>Exporter mes données d'abord<//>`}
    ${known && !!space && space.trial && html`<div class="mt12"><${Notice} tone="info">${TRIAL_LEAVES}<//></div>`}
    ${space === "error" && html`<div class="mt12"><${Notice} tone="warn" icon="triangle-alert" title="Le stockage du téléphone n'a pas répondu"
      action=${html`<${Button} kind="secondary" size="s" icon="rotate-ccw" onClick=${again}>Réessayer<//>`}>
      Impossible de vérifier si tu as déjà un espace solo ici. Rien n'a été effacé et ton suivi continue.<//></div>`}
  <//>`;
}

/**
 * Suivi terminé (K2, ou fin décidée par le coach) : l'app du suivi s'arrête là ; l'historique continue en solo. Les derniers mots du
 * coach se lisent ici, sans rien toucher (son au revoir, une relance écrite après) ; tout le fil est à un toucher.
 * @param {{ base: string }} p
 */
export function EndedView({ base }) {
  const w = useWorld();
  const nav = useNav();
  const toast = useToast(), confirm = useConfirm();
  // « error » : le stockage n'a pas répondu, on ne sait pas si un espace solo est déjà là (rien n'est créé par-dessus).
  const { space, again, set } = useSoloSpace();
  const [busy, setBusy] = useState(false);
  const files = useDataFiles(), sync = useSync(), now = useNow(30000);
  const me = w ? w.clients.find(c => c.id === w.me.clientId) || null : null;
  const [from] = useState(() => (w && me ? wordsFrom(w, me) : 0));
  if (!w || !me) return null;
  const name = w.coach ? w.coach.firstName : "ton coach", follow = w.ns === "suivi";
  const byMe = me.endedBy === "eleve", last = lastWords(w, me, from);
  const toThread = () => nav.go(`${base}/fil`);
  /** Arrêté sans réseau : le coach ne le sait pas encore. */
  const untold = follow && byMe && sync.phase === "off" && unsent(me.id, "client");
  const when = typeof me.endedAt === "number" ? fmtLong(E.todayOf(me, me.endedAt)) : "";
  const presenting = nav.root !== "/";
  const openSolo = () => {
    if (presenting) window.open("#/solo", "_blank", "noopener"); // mode présentation : l'espace coach garde ce monde
    else nav.go("/solo", { replace: true });
  };
  const start = async () => {
    if (busy) return;
    setBusy(true);
    const r = await continueSolo(me.id, name, false);
    setBusy(false);
    if (r === "solo" || r === "leave") { toast("Ton espace solo n'a pas pu être préparé. Réessaie.", { tone: "danger" }); return; }
    soloSpace().then(set, () => {});
    haptic("success");
    openSolo();
  };
  const exportData = () => files.save(w, me, "document");
  /** « C'était une erreur » : le suivi reprend là où il s'est arrêté (ELV-11). */
  const rejoin = async () => {
    const later = typeof me.endedAt === "number" && E.todayOf(me, me.endedAt) !== E.todayOf(me, Date.now());
    const ok = await confirm({ title: `Reprendre avec ${name}${NB}?`, confirmLabel: "Reprendre mon suivi", cancelLabel: "Non",
      text: `Tu retrouves ton suivi comme tu l'as laissé.${later ? " Ce que tu as noté en solo depuis reste dans ton espace solo." : ""} ${coachUnreached(w) ? `Préviens ${name} toi-même${NB}: rien ne part de ce téléphone.` : coachLater(w) ? `${name} le verra dès que tu as du réseau.` : `${name} le voit dans tes messages.`}` });
    if (!ok) return;
    const token = store.update(`Suivi avec ${name} repris`, x => E.rejoinCoach(x, { clientId: me.id }, Date.now()), { undoable: false });
    if (!token) { toast("Ton suivi n'a pas pu reprendre. Réessaie.", { tone: "danger" }); return; }
    haptic("success");
    toast(`Te revoilà avec ${name}.`, { tone: "ok" });
  };
  // Arrêté par l'élève : son espace solo a été préparé à ce moment-là. Sinon, il se crée ici (et retrouve ce qu'il contenait déjà).
  const known = space !== "lecture" && space !== "error", real = known && !!space && !space.trial ? space : null;
  // Élève de la démo, et un vrai espace solo sur ce téléphone : il n'y entre rien d'ici (E5-04).
  const apart = !!real && !ownFollowUp(w);
  const ready = known && !!space && (byMe || apart);
  return html`<div class="scroll"><div class="page top-safe">
    <div class="sc-ended">
      <h1 class="h2">Ton suivi avec ${name} est terminé</h1>
      <p class="sc-page-lead">${byMe ? `Tu l'as arrêté${when ? ` ${when}` : ""}. ` : ""}${apart
        ? "C'est la démo : rien n'est ajouté à ton vrai espace solo."
        : byMe ? "Ton historique continue dans ton espace solo."
        : `Tout ce que tu as noté reste à toi${NB}: tu peux continuer sans coach${E.programFor(w, me.id) ? ", avec ton programme" : ""}.`}</p>
      ${w.coach && html`<${LastWords} w=${w} me=${me} coach=${w.coach} now=${now} from=${from} onAll=${toThread} />`}
      ${last.any && html`<${Button} kind="ghost" class="sc-ended-all" icon="message-circle" onClick=${toThread}>${last.left ? `Lire ${plural(last.left, "autre message", "autres messages")}` : "Relire nos messages"}<//>`}
      <div class="stack sc-ended-actions" style="--gap:10px">
        ${untold && html`<${Notice} tone="warn" icon="wifi-off">${`Pas de réseau${NB}: ${name} ne le sait pas encore. Rouvre cette page quand il revient.`}<//>`}
        ${space === "error" && html`<${Notice} tone="warn" icon="triangle-alert" title="Le stockage du téléphone n'a pas répondu">
          Impossible de vérifier si ton espace solo est déjà là. Rien n'a été effacé.<//>`}
        ${ready
          ? html`<${Button} kind="primary" size="l" block icon="arrow-right" onClick=${openSolo}>${apart ? "Ouvrir mon vrai espace solo" : "Ouvrir mon espace solo"}<//>`
          : space === "error"
            ? html`<${Button} kind="primary" size="l" block icon="rotate-ccw" onClick=${again}>Réessayer<//>`
            : html`<${Button} kind="primary" size="l" block icon="arrow-right" loading=${busy} disabled=${space === "lecture"} onClick=${start}>Continuer en solo<//>`}
        ${byMe && html`<${Button} kind="secondary" size="l" block icon="undo-2" onClick=${rejoin}>${`Reprendre avec ${name}`}<//>`}
        <${Button} kind="ghost" size="l" block icon="download" onClick=${exportData}>Exporter mes données<//>
        ${follow && html`<${Button} kind="ghost" size="l" block icon="lock" onClick=${() => nav.go("/suivi/compte")}>Mon compte<//>`}
      </div>
      ${!ready && known && !!space && html`<p class="sc-hint">${space.trial ? TRIAL_LEAVES : `${soloHeld(space.sessions)}${NB}: rien n'est effacé, tout est réuni.`}</p>`}
    </div>
    ${files.view}
  </div></div>`;
}

/**
 * Bibliothèque de programmes (solo) : ceux quittés depuis peu, à reprendre là où ils en étaient, puis ceux de ton objectif, puis de ton niveau.
 * @param {{ open: boolean, onClose: () => void, w: World, me: Client, current: Program|null, onPick: (t: Program) => void, before: ProgramBefore[], onBack: (x: ProgramBefore) => void }} p
 */
function ProgramSheet({ open, onClose, w, me, current, onPick, before, onBack }) {
  if (!open) return null;
  const rank = { essentiel: 0, complet: 1, expert: 2, tous: 1 };
  // Grossesse ou accouchement récent : les plus doux d'abord, quel que soit l'objectif (ELV-06).
  const care = !!E.pregnancyCare(me);
  const list = E.templatesOf(w).slice().sort((a, b) => {
    if (care) return pregnancyFit(a).share - pregnancyFit(b).share || a.name.localeCompare(b.name, "fr");
    const ga = a.goal === me.goal.type ? 0 : 1, gb = b.goal === me.goal.type ? 0 : 1;
    if (ga !== gb) return ga - gb;
    const la = Math.abs((rank[a.level] ?? 1) - (rank[me.level] ?? 1)), lb = Math.abs((rank[b.level] ?? 1) - (rank[me.level] ?? 1));
    return la - lb || a.name.localeCompare(b.name, "fr");
  });
  const curTpl = current ? current.templateId || current.id : "";
  return html`<${Sheet} open=${open} onClose=${onClose} title="Mon programme" size="full">
    <p class="sub small sc-sheet-lead">Le nouveau programme commence à ta prochaine séance. Ton historique est gardé.${care ? ` Les plus doux sont en premier${NB}: tes séances restent adaptées, quel que soit ton choix.` : ""}</p>
    ${before.length > 0 && html`<div class="list wrap-rows sc-back">
      ${before.map(x => html`<${Row} key=${x.programId} icon="undo-2" title=${`Revenir à « ${x.name} »`} sub=${beforeSub(x)} onClick=${() => onBack(x)} />`)}
    </div>`}
    <div class="stack" style="--gap:10px">
      ${list.map(t => {
        const mins = E.programMinutes(w, me.id, t, Date.now()); // telles que ses séances se feront (ELV-01)
        const lo = mins.length ? Math.min(...mins) : 0, hi = mins.length ? Math.max(...mins) : 0;
        const isCur = t.id === curTpl;
        const level = LEVELS.find(l => l.id === t.level)?.label || "";
        const goal = GOALS.find(g => g.id === t.goal)?.label || "";
        return html`<button type="button" key=${t.id} class=${`sc-prop${isCur ? " selected" : ""}`} onClick=${() => onPick(t)}
            aria-current=${isCur ? "true" : undefined}>
          <span class="sc-prop-head">
            <span class="grow stack" style="--gap:4px">
              ${isCur && html`<span class="sc-prop-best"><${Icon} name="circle-check" />En cours</span>`}
              <span class="sc-prop-t">${t.name}</span>
              <span class="sc-prop-s">${programSummary(t)}${lo ? ` · ${lo === hi ? `${lo} min` : `${lo} à ${hi} min`}` : ""}</span>
            </span>
            <${Icon} name="chevron-right" class="sc-prop-chev" />
          </span>
          <span class="sc-prop-tags">
            ${goal && html`<${Badge} tone=${t.goal === me.goal.type ? "accent" : "neutral"}>${goal}<//>`}
            ${level && html`<${Badge}>${level}<//>`}
          </span>
        </button>`;
      })}
    </div>
  <//>`;
}

