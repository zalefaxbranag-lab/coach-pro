# Élan — guide des vues (à lire avant d'écrire un écran)

Ce guide fixe la façon d'écrire les écrans pour que l'espace coach et l'app élève aient la même qualité, la même
voix et le même comportement. La spécification produit est `docs/SPEC.md` ; le moteur est décrit dans
`src/engine/README.md`. **`docs/SIMPLE.md` prime sur ce guide** : un écran = une question, une seule action principale,
le reste rangé sous « ⋯ » (`More`, `src/ui/more.js`) ou derrière une ligne qui s'ouvre.

## 1. Règles qui ne se discutent pas

- **Preact + htm** uniquement, via `src/lib/html.js` (`html`, hooks). Jamais `innerHTML`, `eval`, `new Function`,
  ni HTML construit par chaînes. Tout texte venu d'ailleurs (noms, notes, messages, IA, PDF) s'affiche comme texte.
- `// @ts-check` + JSDoc en tête de chaque fichier ; `tsc -p .` doit passer sans erreur sur tes fichiers.
- **Le monde est immuable.** Lecture : `const w = useWorld()`. Écriture : uniquement
  `const token = store.update("Libellé court", w => commande(w, args, Date.now()))` avec une **commande pure du
  moteur** (`src/engine/commands.js`) ou un assistant de `src/lib/store.js`. `update` renvoie un jeton (ou `null` si
  rien n'a changé). Jamais de mutation d'un objet du monde.
- **Annuler partout où c'est utile** : `if (token) toast("Séance décalée à jeudi.", { undo: () => store.revert(token) })`.
  `store.revert` rejoue les changements suivants (le direct de la démo peut tourner pendant ce temps).
- **Confirmer avant de détruire** : `const ok = await useConfirm()({ title, text, confirmLabel, danger: true })`.
- **Sécurité physique** : tout texte libre de l'élève (douleur, note, dictée, question) passe d'abord par
  `detectDanger(text)` (`src/ai/safety.js`). Si un signal grave est détecté → `useStopScreen()(kind)` et **aucun**
  appel d'IA. L'écran d'arrêt est fixe (15, 112, 3114), jamais une réponse générée.
- **Vocabulaire interdit** dans l'interface : soigner, guérir, rééducation, diagnostic, thérapie, patient (nom),
  ordonnance, prescription médicale, « traiter » au sens médical. On dit « zone à ménager », « confort »,
  « parles-en à un professionnel de santé ». Aucune prédiction d'ovulation ou de fertilité.
- **IA étiquetée** : `<${AiBadge} />` (« Rédigé par l'IA ») ou `<${AiBadge} label="Brouillon IA" />`. Côté coach l'IA est
  « ton copilote » ; côté élève « l'assistant de {prénom du coach} » (solo : « ton assistant »). Jamais « coach IA ».
- **Statut = icône + mot**, jamais la couleur seule (`<${Status} tone="warn" icon="clock" label="En retard" />`).
- **Français, tutoiement**, phrases courtes, chiffres avec unité et contexte (« 3 séances sur 4 cette semaine »).
  Formats : `src/lib/format.js` (`kg`, `eur`, `pct`, `num`, `signed`, `plural`) et `src/lib/dates.js`
  (`fmtDayRel`, `fmtAgo`, `fmtDuration`, `fmtShort`…). Jamais de « NaN », « undefined », « null » à l'écran :
  une valeur absente s'affiche « — » ou la phrase est retirée.
- **Couleurs** : uniquement les jetons CSS (`var(--accent)`, `--text-2`, `--danger`…), en clair comme en sombre.
  N'édite pas `styles.css` (socle commun). Chaque lot de vues a **sa** feuille, déjà reliée à la page :
  `src/views/coach/coach-a.css` (classes préfixées `ca-`), `coach-b.css` (`cb-`), `coach-c.css` (`cc-`),
  `src/views/student/student-a.css` (`sa-`), `student-b.css` (`sb-`), `student-c.css` (`sc-`). N'écris que dans la tienne, avec
  ton préfixe. Le style en ligne se limite aux dimensions calculées et aux variables (`--hue`, `--gap`).
- **Une couleur par chose, partout la même** : `--rose` le cycle, `--gold` les records, `--flame` la régularité, `--sky` le sommeil,
  l'eau et les bilans, `--leaf` ce qui est fait et l'argent, l'accent (la couleur du coach) la séance. Dans l'assiette : `--nu-p` protéines, `--nu-c` glucides,
  `--nu-f` lipides, partout les mêmes, avec leur nom écrit. La vive (`--gold`) pour les
  formes, `--gold-text` pour les mots, `--gold-bg` pour les fonds ; en `tone` sur `Row`, `Badge`, `Status`, `Medal`, `Ring`. Rouge et
  orange d'alerte restent aux alertes. Un gris posé sur le halo du haut de page : `--text-3-on-soft`.
- **Le jeu, avec tenue** (`gm-`, partagé, dans `styles.css`). Élève : des points pour ce qui est fait, jamais retirés, rien pour le poids ;
  un repas noté rapporte pareil quel qu'il soit, jamais plus pour avoir moins mangé ; une séance courte, adaptée ou douce vaut une séance entière ; semaine en cours sans séance : « en attente », jamais
  perdue. Coach : ni points ni niveau, mais l'anneau du jour, la semaine de ses élèves, les bravos à envoyer (un mot prêt, rien ne part
  tout seul) et ses paliers. Aucun classement ; le niveau de l'élève ne se dit qu'à l'élève ; ce qui manque à un corps, qu'au coach.
  **Rien ne se fête à côté** d'une douleur forte, d'un signe grave ou d'une grossesse (`mustCare`, `noCheer`, `engine/team.js`).
- **Pas de `position: fixed`.** Tout vit dans l'écran courant (`.screen`) : en mode présentation, l'app tourne dans un
  cadre de téléphone et l'espace coach dans un volet. Feuilles : `<${Sheet}>` ; toasts : `useToast()`.
- Les mises en page larges utilisent les **requêtes de conteneur** déjà prévues (`.cols`, `.cols.three`,
  `.wide-only`, `.narrow-only`, `.kpis`), jamais `window.innerWidth`.
- Navigation : `const nav = useNav()` → `nav.path`, `nav.params` (paramètres `?x=1`), `nav.go(chemin)`,
  `nav.back(repli)`. Chaque vue reçoit `base` (`/coach`, `/eleve`, `/solo`) et construit ses liens avec : 
  `nav.go(\`${base}/eleve/${id}\`)`. Ne lis jamais `location`.
- Ce qu'une mise à jour ne doit pas interrompre (séance guidée en cours, note vocale, import) : `setBusy(clé, true)`
  au début, `setBusy(clé, false)` à la fin et au démontage (`src/lib/busy.js`).
- Performance : les calculs du moteur se mémorisent par monde : `useMemo(() => queue(w, now), [w, nowMinute])`.
  `useNow(30000)` donne une horloge qui avance. Rien de lourd dans un rendu de liste.

## 2. Squelettes d'écran

Coquille (fournie par `shell.js`) : `<div class="shell"><SideNav/><div class="shell-main">{vue}<TabBar/></div></div>`.
Une vue renvoie **un seul** conteneur qui défile :

```js
// Onglet racine
return html`<div class="scroll"><div class="page">
  <${PageHead} eyebrow="Lundi 21 décembre" title="À traiter" right=${html`<${IconButton} icon="search" label="Rechercher" />`} />
  <section class="section"> <${SectionHead} title="Cette semaine" /> … </section>
</div></div>`;

// Page secondaire (retour en haut à gauche)
return html`<div class="scroll">
  <${TopBar} title="Julie Morel" fallback=${base} right=${…} />
  <div class="page"> … </div>
</div>`;

// Écran large en colonnes (coach, ≥ 900 px de conteneur) : chaque colonne défile
return html`<div class="scroll"><div class="cols three">
  <div class="col">…liste…</div><div class="col">…détail…</div><div class="col">…contexte…</div>
</div></div>`;
```

**L'app tient tout l'écran, comme une app installée.** La page va jusqu'au bord ; la barre d'onglets flotte dessus
(`.shell-main.tabbed`) et prend la place `--bar-zone`, déjà réservée en bas de `.page` et dans `scroll-padding` : ne la
recalcule jamais. Un écran où l'on remplit quelque chose jusqu'au bout (séance, bilan, forme, import, programme) n'a pas
d'onglets : `task` dans son `shell.js`. Une barre à toi, collée en bas, finit par
`padding-bottom: calc(10px + max(var(--bar-zone, 0px), var(--safe-b)))`. Clavier ouvert, tout l'écran s'arrête au-dessus
(`ui/keyboard.js`) : rien à faire dans une vue. L'arrivée en cascade, le halo du haut et le rebond des onglets sont posés pour tous
(`styles.css`), et se taisent quand le téléphone demande moins de mouvement. Une feuille se tire vers le bas pour se fermer (`ui/sheet-move.js`) ; ce qui
se manipule au doigt dedans porte `data-no-drag`.

**L'ouverture.** Depuis l'icône, le téléphone montre une image à sa taille (`launch/`, écrite par `node tools/icons.mjs` avec les
icônes ; les balises d'`index.html` sont celles de `links()`), l'app garde la même image jusqu'à sa première page, puis l'efface
dessus (`theme-early.js`, `data-launch`). L'heure et la batterie y sont toujours en blanc : une bande à la couleur du coach reste
derrière elles (`.screen::after`), sauf sur un premier écran, déjà coloré. Un premier écran (l'accueil, l'invitation d'un coach)
commence par `EntryTop` (`ui/entry-top.js`) : une phrase, trois anneaux, et les gestes sous le pouce.

- `.page` (720 px max) ; `.page.wide` (1180 px) pour les tableaux du coach.
- Sections : `<section class="section">` + `<${SectionHead} title=… action=… />`.
- Grilles : `.grid2`, `.grid3`, `.kpis` (2 colonnes, 4 sur large) ; empilements : `.stack` (`--gap`), `.hstack`, `.between`.
- Texte : `.h1 .h2 .h3 .eyebrow .sub .muted .small .xs .strong .big-num .mid-num .clamp1 .clamp2 .pre`.

## 3. Composants (`src/ui/`)

`components.js` : `Button` (kind primary|secondary|soft|ghost|danger|danger-soft|ok-soft|inverse ; size s|m|l ; block ;
icon ; loading), `LinkButton` (liens externes : WhatsApp, tel:), `IconButton` (label obligatoire), `Card` (pad|'l',
tint, hero, onClick = carte cliquable), `List` + `Row` (icon+tone, avatar, title, sub, meta, right, chevron, onClick),
`Avatar` (person, size s|m|l|xl, presence 'on'|'live'), `Badge`, `Status`, `AiBadge`, `Chip`/`Chips`, `Segmented`,
`Choices` (grandes options avec sous-texte), `Toggle`, `Check`, `ToggleRow`, `Field`, `Input` (onInput reçoit la
valeur), `TextArea` (grandit avec son texte, jusqu'à 40 % de l'écran ; `fit` : part d'une seule ligne, pour une barre d'écriture), `Select`, `SearchInput`, `Stepper` (accepte « 72,5 »), `ProgressBar`, `Stat`, `Empty`,
`Skeleton`, `Notice` (tone info|warn|danger|ok|ai), `SectionHead`, `PageHead`, `TopBar`, `TabBar`,
`SideNav`, `Collapsible`, `Tabs`, `ErrorBoundary`.
`sheet.js` : `Sheet({open, onClose, title, footer, size:'auto'|'full'|'wide'})` (feuille du bas, boîte centrée sur
large). `ring.js` : `Ring({share, size, width, tone, label})`, `StepRing({done, of})` (un trait par étape). `count-up.js` : `CountUp({to})`.
`body-map.js` : `BodyMap({share, size, label})`, la silhouette ; `views/shared/muscle-card.js` : `MuscleCard`, `MuscleBody` ;
`views/shared/medal.js` : `Medal`, `Burst` (la fête). `more.js` : `More({title, items: [{icon, label, sub, onClick, href, danger}]})`, le bouton « ⋯ » d'une carte, d'une
ligne ou d'un en-tête (un geste absent : `cond && {…}`). `screen.js` : `useToast()`, `useConfirm()`, `useMenu()`, `useStopScreen()`. `charts.js` : `Sparkline`, `LineChart`
(points, moyenne, objectif, infobulle, tableau accessible), `BarChart`, `WeekDots`. `icons.js` : `Icon({name})` —
liste des noms dans `src/ui/icon-data.js` (lucide). `haptic('tap'|'tick'|'success'|'warn')` sur les gestes clés.
`lazy.js` : `lazy("nom", () => import("…"), m => m.Ecran)` pour un écran lourd ; dans un test, `await ready("nom")` avant de le rendre.
Rien de l'accueil (`entry.js`, `kept.js`, `ui/`, `lib/`) n'importe le moteur, la démo ou `src/ai/`.
`src/lib/audio.js` : `canRecord()`, `startRecording({maxSec, onTick})` → `{stop(), cancel()}` ; `putBlob`/`getBlob`
(store) pour garder le son ; `urlFor(blob)`/`release(url)` pour le lire.

## 4. Les états à soigner sur chaque écran

1. **Vide** : `<${Empty} icon title text action />` avec la prochaine action utile (jamais un écran muet).
2. **Chargement** (IA, import) : `Skeleton` ou bouton `loading` ; **annulable** si > 2 s.
3. **Erreur** : message clair en français + quoi faire ; repli local quand il existe (`src/ai/fallback.js`), libellé
   honnêtement (« résumé automatique », « modèle », « exemple »).
4. **Hors ligne** : l'app marche ; seules les fonctions d'IA disent « Hors ligne : réessaie avec Internet » et
   proposent le repli.
5. **Données absentes ou non partagées** (coach) : « {Prénom} ne partage pas {périmètre} » + icône cadenas.
6. **Textes longs** : noms de 40 caractères, notes de 2 000 caractères, 0 ou 200 éléments : rien ne déborde
   (`clamp1`, `wrap-any`, listes virtualisées inutiles jusqu'à 200 lignes).

## 5. Accessibilité et toucher

Cibles ≥ 44 px ; chaque bouton icône a un `label` ; un seul `h1` par écran (PageHead/TopBar le portent) ; ordre de
tabulation naturel ; `aria-live` seulement pour ce qui change sans geste (minuteur de repos : annonce à la fin, pas
chaque seconde) ; contrastes AA (jetons déjà conformes) ; rien ne repose sur le survol (le toucher n'en a pas), et chaque
`:hover` s'écrit dans `@media (hover: hover)`. Tout ce qui se touche réagit sous le doigt (`:active`, déjà posé pour tous).

## 6. Démo et réalisme

Les données de démo sont produites par le vrai moteur : n'invente rien à l'écran, lis le monde. Ce qui dépend de
l'heure utilise `Date.now()` passé aux fonctions du moteur (jamais une date en dur). Les noms viennent du monde
(le coach peut s'appeler autrement que Léa). Le mot pour les élèves est `w.coach.word` (« élève » par défaut).
